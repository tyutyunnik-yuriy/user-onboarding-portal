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
  const legacyHash = require("node:crypto").scryptSync("Legacy-unit-password-2026", "legacy-unit-salt", 64).toString("hex");
  assert.equal(await verifyPassword("Legacy-unit-password-2026", "legacy-unit-salt", legacyHash), true);
  const unicode = await hashPassword("Unicode passphrase e\u0301 2026");
  assert.equal(await verifyPassword("Unicode passphrase \u00e9 2026", unicode.salt, unicode.hash), true);

  const root = path.join(__dirname, "..");
  let writes = 0;
  let failDelivery = false;
  let deliveryCalls = 0;
  let notificationComplete = false;
  let notificationErrors = 0;
  const notification = { request_id: "unit-request", manager_sent: false, admin_sent: false, attempts: 0 };
  let httpHandler;
  const request = { id: "unit-request", status: "new", department: "Test", subdivision: "Test", managerEmployeeId: "unit-manager", managerTelegramChatId: "-100", managerTelegramUserId: "123" };
  const manager = { id: "unit-manager", department: "Test", managedSubdivisions: ["Test"], isDepartmentManager: true, telegramUserId: "123" };
  const storage = {
    listRequests: async () => [request],
    listUsers: async () => [manager],
    withTransaction: async (callback) => callback(),
    lockBusinessData: async () => {},
    findRequestById: async () => request,
    updateRequestStatus: async (_id, status) => { writes += 1; request.status = status; return request; },
    writeAuditEvent: async () => {},
    nextNotification: async () => notificationComplete ? null : notification,
    updateNotification: async (job, error) => { notificationComplete = job.manager_sent && job.admin_sent; notificationErrors += error ? 1 : 0; }
  };
  const sandbox = {
    require: (name) => name === "./storage/postgresStorage" ? storage
      : name === "node:http" ? { createServer: (handler) => { httpHandler = handler; return { on() {} }; } }
      : name.startsWith("./") ? require(path.join(root, name)) : require(name),
    __dirname: root, process: { env: { TELEGRAM_BOT_TOKEN: "unit-fake-token", TELEGRAM_ADMIN_CHAT_ID: "-200" } }, console, Buffer, URL, AbortSignal, setTimeout,
    fetch: async () => { deliveryCalls++; if (failDelivery) throw new Error("Unit transport failure"); return { ok: true, json: async () => ({ ok: true }) }; }
  };
  vm.createContext(sandbox);
  const source = fs.readFileSync(path.join(root, "server.js"), "utf8");
  vm.runInContext(source.slice(0, source.indexOf("\nstorage.init()")), sandbox);
  const normalized = sandbox.normalizeRequest({ managerTelegramChatId: "evil", managerTelegramUserId: "evil", managerEmployeeId: "evil" }, "web");
  const telegram = sandbox.parseTelegramRequest("Тип: изменение прав\nСотрудник: Example User\nБизнес-юнит: Unit A\nНовый доступ: Базовый\nДобавить системы: CRM\nУбрать системы: VPN");
  assert.equal(telegram.requestType, "permissions");
  assert.equal(telegram.subdivision, "Unit A");
  assert.equal(telegram.requestedAccessLevel, "Базовый");
  assert.equal(telegram.systemsToAdd, "CRM");
  assert.equal(telegram.systemsToRemove, "VPN");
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
  manager.department = "Another department";
  await sandbox.handleApprovalCallback(callback("123"));
  assert.equal(writes, 0, "A manager moved to another department cannot approve the old assignment");
  manager.department = "Test";
  await sandbox.handleApprovalCallback(callback("123"));
  assert.equal(writes, 1, "The assigned manager can approve");
  await sandbox.handleApprovalCallback(callback("123"));
  assert.equal(writes, 1, "A repeated callback cannot repeat the change");
  request.requestType = "onboarding";
  request.systems = [];
  failDelivery = true;
  deliveryCalls = 0;
  await sandbox.deliverNotifications();
  assert.equal(notificationComplete, false);
  assert.equal(notificationErrors, 1);
  failDelivery = false;
  await sandbox.deliverNotifications();
  assert.equal(notificationComplete, true);
  assert.equal(deliveryCalls, 3);
  await sandbox.deliverNotifications();
  assert.equal(deliveryCalls, 3, "Acknowledged delivery must not repeat");
  let status;
  await httpHandler({ url: "/", headers: { host: "[" }, socket: {} }, { setHeader() {}, writeHead(value) { status = value; }, end() {} });
  assert.equal(status, 400, "An invalid host is contained by the HTTP error handler");
  console.log("Security unit checks passed: passwords and legacy migration, quotas, approval identity, delivery retry and malformed HTTP.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
