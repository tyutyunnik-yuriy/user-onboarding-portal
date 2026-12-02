const assert = require("node:assert/strict");

const baseUrl = process.env.TEST_BASE_URL || "http://127.0.0.1:3014";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(baseUrl).hostname) && new URL(baseUrl).port === "3014", "Tests require isolated localhost:3014");
const adminUser = process.env.TEST_ADMIN_USER || "security-admin";
const adminPassword = process.env.TEST_ADMIN_PASSWORD || "Security-test-password-2026";
const tokens = new Map();
let assertions = 0;

async function request(path, options = {}, cookie = "") {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
      ...(tokens.has(cookie) ? { "X-CSRF-Token": tokens.get(cookie) } : {}),
      ...(options.headers || {})
    }
  });
  const body = await response.json();
  return {
    status: response.status,
    body,
    cookie: response.headers.get("set-cookie")?.split(";", 1)[0] || cookie
  };
}

async function login(username, password) {
  const result = await request("/api/login", {
    method: "POST",
    body: JSON.stringify({ username, password })
  });
  assert.equal(result.status, 200, `Не удалось войти как ${username}`);
  assertions += 1;
  assert.ok(result.cookie && result.body.csrfToken);
  tokens.set(result.cookie, result.body.csrfToken);
  return result.cookie;
}

async function main() {
  const bootstrapCookie = await login(adminUser, adminPassword);
  const suffix = Date.now().toString().slice(-8);
  const viewer = `viewer-${suffix}`;
  const administrator = `administrator-${suffix}`;
  const password = `Portal-${suffix}-password`;

  for (const [username, role] of [[viewer, "viewer"], [administrator, "admin"]]) {
    const result = await request(
      "/api/admin/portal-users",
      { method: "POST", body: JSON.stringify({ username, password, role }) },
      bootstrapCookie
    );
    assert.equal(result.status, 201, `Не удалось создать роль ${role}`);
    assertions += 1;
  }

  const viewerCookie = await login(viewer, password);
  const viewerRead = await request("/api/requests", {}, viewerCookie);
  assert.equal(viewerRead.status, 200, "Пользователь просмотра должен видеть заявки");
  assertions += 1;

  const viewerWrite = await request(
    "/api/admin/dictionaries",
    { method: "POST", body: JSON.stringify({ type: "subdivisions", value: `Запрещено ${suffix}` }) },
    viewerCookie
  );
  assert.equal(viewerWrite.status, 403, "Пользователь просмотра не должен изменять данные");
  assertions += 1;

  const viewerUsers = await request("/api/admin/portal-users", {}, viewerCookie);
  assert.equal(viewerUsers.status, 403, "Пользователь просмотра не должен управлять учетными записями");
  assertions += 1;

  const administratorCookie = await login(administrator, password);
  const users = await request("/api/admin/portal-users", {}, administratorCookie);
  assert.equal(users.status, 200, "Администратор должен видеть учетные записи");
  assert.ok(users.body.users.some((user) => user.username === viewer && user.role === "viewer"));
  assertions += 2;

  console.log(`Проверка ролей пройдена: ${assertions} утверждений.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
