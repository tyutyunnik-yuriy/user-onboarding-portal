const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { RateLimiter, hashPassword, verifyPassword } = require("../services/security");

async function main() {
  const limiter = new RateLimiter(2, 100, 2);
  assert.equal(limiter.take("one", 0), true);
  assert.equal(limiter.take("one", 0), true);
  assert.equal(limiter.take("one", 0), false);
  assert.equal(limiter.take("one", 100), true);
  const credentials = await hashPassword("Security-unit-password-2026");
  assert.equal(await verifyPassword("Security-unit-password-2026", credentials.salt, credentials.hash), true);
  assert.equal(await verifyPassword("wrong", credentials.salt, credentials.hash), false);
  assert.equal(await verifyPassword("x".repeat(129), credentials.salt, credentials.hash), false);

  const root = path.join(__dirname, "..");
  let writes = 0;
  let httpHandler;
  const request = { id: "unit-request", status: "new", managerEmployeeId: "unit-manager", managerTelegramChatId: "-100", managerTelegramUserId: "123" };
  const manager = { id: "unit-manager", isDepartmentManager: true, telegramUserId: "123" };
  const storage = {
    listRequests: async () => [request],
    listUsers: async () => [manager],
    withTransaction: async (callback) => callback(),
    findRequestById: async () => request,
    updateRequestStatus: async (_id, status) => { writes += 1; request.status = status; return request; },
    writeAuditEvent: async () => {}
  };
  const sandbox = {
    require: (name) => name === "./storage/postgresStorage" ? storage
      : name === "node:http" ? { createServer: (handler) => { httpHandler = handler; return { on() {} }; } }
      : name.startsWith("./") ? require(path.join(root, name)) : require(name),
    __dirname: root, process: { env: {} }, console, Buffer, URL, AbortSignal, setTimeout,
    fetch: async () => ({ ok: true, json: async () => ({ ok: true }) })
  };
  vm.createContext(sandbox);
  const source = fs.readFileSync(path.join(root, "server.js"), "utf8");
  vm.runInContext(source.slice(0, source.indexOf("\nstorage.init()")), sandbox);
  const normalized = sandbox.normalizeRequest({ managerTelegramChatId: "evil", managerTelegramUserId: "evil", managerEmployeeId: "evil" }, "web");
  assert.equal(normalized.managerTelegramChatId, "");
  assert.equal(normalized.managerTelegramUserId, "");
  assert.equal(normalized.managerEmployeeId, "");
  const callback = (userId, chatId = "-100") => ({ id: "unit", data: "request:unit-request:approved", from: { id: userId }, message: { chat: { id: chatId }, message_id: 1 } });
  await sandbox.handleApprovalCallback(callback("999"));
  assert.equal(writes, 0, "A group participant cannot approve for the manager");
  await sandbox.handleApprovalCallback(callback("123", "-200"));
  assert.equal(writes, 0, "The manager must use the assigned chat");
  manager.isDepartmentManager = false;
  await sandbox.handleApprovalCallback(callback("123"));
  assert.equal(writes, 0, "A former manager cannot approve");
  manager.isDepartmentManager = true;
  await sandbox.handleApprovalCallback(callback("123"));
  assert.equal(writes, 1, "The assigned manager can approve");
  await sandbox.handleApprovalCallback(callback("123"));
  assert.equal(writes, 1, "A repeated callback cannot repeat the change");
  let status;
  await httpHandler({ url: "/", headers: { host: "[" }, socket: {} }, { setHeader() {}, writeHead(value) { status = value; }, end() {} });
  assert.equal(status, 400, "An invalid host is contained by the HTTP error handler");
  console.log("Security unit checks passed: passwords, quotas, trusted approval identity and malformed HTTP.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
