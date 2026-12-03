const assert = require("node:assert/strict");
const http = require("node:http");

const baseUrl = process.env.TEST_BASE_URL || "http://127.0.0.1:3014";
const target = new URL(baseUrl);
assert.ok(["127.0.0.1", "localhost"].includes(target.hostname) && target.port === "3014", "Tests require isolated localhost:3014");
const adminUser = process.env.TEST_ADMIN_USER || "security-admin";
const adminPassword = process.env.TEST_ADMIN_PASSWORD || "Security-test-password-2026";
const suffix = `${Date.now()}-${process.pid}`;
const password = `Security-${suffix}-password`;
let assertions = 0;

async function request(path, session = {}, method = "GET", body, headers = {}) {
  if (body && typeof body === "object" && body.status === "done") body.executionReport = { summary: "Security regression external operation verified", reference: "test-security" };
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(session.cookie ? { Cookie: session.cookie, "X-CSRF-Token": session.csrfToken } : {}), ...headers },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) })
  });
  return { status: response.status, body: await response.json(), cookie: response.headers.get("set-cookie")?.split(";", 1)[0], headers: response.headers };
}

async function expect(path, session, method, body, status, headers) {
  const result = await request(path, session, method, body, headers);
  assert.equal(result.status, status, `${method} ${path}: ${JSON.stringify(result.body)}`);
  assertions++;
  return result.body;
}

async function login(username, secret) {
  const result = await request("/api/login", {}, "POST", { username, password: secret });
  assert.equal(result.status, 200);
  assert.ok(result.cookie?.startsWith("session="));
  assert.match(result.headers.get("set-cookie"), /HttpOnly/i);
  assert.ok(result.body.csrfToken);
  const session = { cookie: result.cookie, csrfToken: result.body.csrfToken };
  const me = await expect("/api/me", session, "GET", undefined, 200);
  assert.equal(me.authenticated, true);
  assert.equal(me.csrfToken, session.csrfToken);
  assertions += 5;
  return session;
}

async function main() {
  for (const path of ["/api/users", "/api/dictionaries", "/api/requests", "/api/admin/users", "/api/admin/portal-users", "/api/admin/audit-events"]) {
    await expect(path, {}, "GET", undefined, 401);
  }
  await expect("/api/requests", {}, "POST", {}, 401);
  const hostStatus = await new Promise((resolve, reject) => {
    const req = http.get(`${baseUrl}/api/health`, { headers: { Host: "bad/host" } }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error("Host test timed out")));
  });
  assert.equal(hostStatus, 400);
  await expect("/api/health", {}, "GET", undefined, 200);
  const admin = await login(adminUser, adminPassword);
  await expect("/api/login", {}, "POST", {}, 415, { "Content-Type": "text/plain" });
  await expect("/api/login", {}, "POST", "{", 400);
  await expect("/api/admin/portal-users", admin, "POST", {}, 403, { Origin: "https://attacker.example" });
  for (const token of ["", "incorrect-token"]) {
    await expect("/api/admin/portal-users", admin, "POST", {}, 403, { "X-CSRF-Token": token });
    await expect("/api/logout", admin, "POST", {}, 403, { "X-CSRF-Token": token });
  }
  await expect("/api/admin/portal-users", admin, "POST", {}, 415, { "Content-Type": "text/plain" });
  for (const length of [14, 129]) {
    await expect("/api/admin/portal-users", admin, "POST", { username: `invalid-${length}-${suffix}`, password: "x".repeat(length), role: "viewer" }, 422);
  }
  for (const length of [15, 128]) {
    const username = `boundary-${length}-${suffix}`;
    const boundaryPassword = "Qr7!m2-z9.V4pL8x".repeat(9).slice(0, length);
    await expect("/api/admin/portal-users", admin, "POST", { username, password: boundaryPassword, role: "viewer" }, 201);
    await login(username, boundaryPassword);
  }
  for (const weakPassword of ["x".repeat(15), "123456789012345", "passwordpassword"]) {
    await expect("/api/admin/portal-users", admin, "POST", { username: `weak-${suffix}`, password: weakPassword, role: "viewer" }, 422);
  }
  const accounts = {};
  for (const role of ["requester", "viewer", "admin"]) {
    const username = `${role}-${suffix}`;
    const created = await expect("/api/admin/portal-users", admin, "POST", { username, password, role }, 201);
    accounts[role] = { id: created.user.id, username, session: await login(username, password) };
  }
  for (const role of ["requester", "viewer"]) {
    const session = accounts[role].session;
    for (const path of ["/api/users", "/api/dictionaries"]) await expect(path, session, "GET", undefined, 200);
    for (const path of ["/api/admin/portal-users", "/api/admin/audit-events"]) await expect(path, session, "GET", undefined, 403);
    for (const path of ["/api/admin/users", "/api/admin/dictionaries", "/api/admin/portal-users"]) await expect(path, session, "POST", {}, 403);
    await expect(`/api/admin/portal-users/${accounts[role].id}`, session, "PATCH", { role: "admin" }, 403);
    await expect("/api/requests/nonexistent/status", session, "PATCH", { status: "done" }, 403);
  }
  await expect("/api/requests", accounts.viewer.session, "POST", {}, 403);
  await expect("/api/requests", accounts.requester.session, "GET", undefined, 403);
  await expect("/api/requests", accounts.viewer.session, "GET", undefined, 200);
  await expect(`/api/admin/portal-users/${accounts.admin.id}`, accounts.admin.session, "PATCH", { role: "viewer" }, 422);
  await expect(`/api/admin/portal-users/${accounts.admin.id}`, accounts.admin.session, "PATCH", { status: "disabled" }, 422);
  await expect("/api/admin/portal-users", accounts.admin.session, "GET", undefined, 200);

  const payload = {
    requestType: "onboarding", lastName: "Security", firstName: "Regression",
    email: `security.${suffix}@example.com`, phone: `+380${String(Date.now()).slice(-9)}`,
    subdivision: "Продажи", department: "Продажи", position: "Менеджер",
    startDate: "2026-12-03", accessLevel: "Базовый", systems: ["Корпоративная почта", "CRM"],
    managerTelegramChatId: "fake-chat-secret", managerTelegramUserId: "fake-user-secret"
  };
  const minimal = (await expect("/api/requests", accounts.requester.session, "POST", payload, 201)).item;
  assert.deepEqual(Object.keys(minimal).sort(), ["createdAt", "id", "status"]);
  const item = (await expect("/api/requests", admin, "GET", undefined, 200)).requests.find((entry) => entry.id === minimal.id);
  assert.ok(item);
  assert.equal(item.managerTelegramChatId, "");
  assert.equal(item.managerTelegramUserId, "");
  const statusPath = `/api/requests/${item.id}/status`;
  await expect(statusPath, admin, "PATCH", { status: "done", force: true }, 422);
  await expect(statusPath, admin, "PATCH", { status: "in_progress", expectedStatus: "approved" }, 409);
  await expect(statusPath, admin, "PATCH", { status: "in_progress", expectedStatus: "new" }, 200);
  await expect(statusPath, admin, "PATCH", { status: "approved" }, 200);
  const completed = await Promise.all(Array.from({ length: 5 }, () => expect(statusPath, admin, "PATCH", { status: "done" }, 200)));
  assert.equal(completed.filter((entry) => entry.effects.length > 0).length, 1);
  const history = completed.find((entry) => entry.effects.length).item.history;
  assert.equal(history.filter((entry) => entry.status === "done").length, 1);
  const repeated = await expect(statusPath, admin, "PATCH", { status: "done" }, 200);
  assert.deepEqual(repeated.effects, []);
  assert.deepEqual(repeated.item.history, history);
  const employees = (await expect("/api/admin/users", admin, "GET", undefined, 200)).users;
  assert.equal(employees.filter((entry) => entry.email === payload.email).length, 1);
  const searchableEmployees = (await expect("/api/users", admin, "GET", undefined, 200)).users;
  assert.equal(searchableEmployees.find((entry) => entry.email === payload.email).phone.replace(/\D/g, ""), payload.phone.replace(/\D/g, ""));
  assert.ok(searchableEmployees.some((entry) => entry.status === "dismissed"));
  assert.doesNotMatch(JSON.stringify(searchableEmployees), /passwordHash|passwordSalt|telegramChatId|telegramUserId/);

  await expect(`/api/admin/portal-users/${accounts.viewer.id}`, admin, "PATCH", { status: "disabled" }, 200);
  await expect("/api/requests", accounts.viewer.session, "GET", undefined, 401);
  await expect("/api/login", {}, "POST", { username: accounts.viewer.username, password }, 401);
  await expect(`/api/admin/portal-users/${accounts.requester.id}`, admin, "PATCH", { role: "viewer", telegramUserId: `${Date.now()}${process.pid}` }, 200);
  await expect("/api/users", accounts.requester.session, "GET", undefined, 401);
  const changed = await login(accounts.requester.username, password);
  await expect("/api/requests", changed, "POST", {}, 403);
  const events = (await expect("/api/admin/audit-events", admin, "GET", undefined, 200)).events;
  for (const action of ["portal-user.created", "portal-user.updated", "request.created", "request.done", "login.succeeded"]) {
    assert.ok(events.some((event) => event.action === action), `Missing audit action ${action}`);
  }
  assert.equal(events.filter((event) => event.action === "request.done" && event.entity === item.id).length, 1);
  const audit = JSON.stringify(events);
  for (const secret of [password, adminPassword, admin.csrfToken, admin.cookie.split("=")[1], "fake-chat-secret", "fake-user-secret"]) assert.ok(!audit.includes(secret), "Audit leaked secret");
  assert.doesNotMatch(audit, /passwordHash|passwordSalt|csrfToken/i);
  console.log(`Security integration passed (${assertions} HTTP assertions plus session, history, effect, and audit checks).`);
}

main().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
