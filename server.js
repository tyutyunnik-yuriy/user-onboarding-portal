const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const storage = require("./storage/postgresStorage");
const { validateStatusTransition } = require("./services/statusWorkflow");
const { validDate, referenceErrors, completionError } = require("./services/businessRules");
const { agentAuthorized, agentPayload } = require("./services/adAgent");
const { hashPassword, verifyPassword, RateLimiter, sameOrigin, PASSWORD_MAX_LENGTH, validateNewPassword } = require("./services/security");

const PORT = Number(process.env.PORT || 3002);
const HOST = process.env.HOST || "127.0.0.1";
const PUBLIC_DIR = path.join(__dirname, "public");

const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123";
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const TELEGRAM_ADMIN_CHAT_ID = process.env.TELEGRAM_ADMIN_CHAT_ID || "";
const AD_AGENT_TOKEN = process.env.AD_AGENT_TOKEN || "";
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const UNSAFE_ADMIN_PASSWORDS = new Set(["admin123", "change-me-before-publication", "change-this"]);
const DEPARTMENT_MANAGER_POSITION = "Руководитель отдела";
const MAX_JSON_BODY_BYTES = 1_000_000;
const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
const TRUST_PROXY = process.env.TRUST_PROXY === "true";
const REQUIRE_HTTPS = process.env.REQUIRE_HTTPS === "true";
const loginLimiter = new RateLimiter(100, LOGIN_WINDOW_MS);
const accountLoginLimiter = new RateLimiter(LOGIN_MAX_FAILURES, LOGIN_WINDOW_MS);
const submissionLimiter = new RateLimiter(20, 60 * 60 * 1000);
const apiLimiter = new RateLimiter(600, 60 * 1000);
const SESSION_IDLE_MS = 30 * 60 * 1000;

const requestTypes = {
  onboarding: "Подключение",
  offboarding: "Увольнение",
  permissions: "Изменение прав"
};

const requiredFieldsByType = {
  onboarding: ["lastName", "firstName", "email", "phone", "department", "subdivision", "position", "manager", "startDate", "accessLevel", "systems"],
  offboarding: ["employeeId", "terminationDate", "disableTime"],
  permissions: ["employeeId"]
};

const fieldLabels = {
  requestType: "Тип заявки",
  fullName: "ФИО",
  lastName: "Фамилия",
  firstName: "Имя",
  middleName: "Отчество",
  email: "Рабочая почта",
  phone: "Телефон",
  department: "Отдел",
  subdivision: "Бизнес-юнит",
  position: "Должность",
  manager: "Руководитель",
  startDate: "Дата начала работы",
  accessLevel: "Уровень доступа",
  systems: "Необходимые системы",
  employeeId: "Сотрудник из базы",
  employeeName: "ФИО увольняемого сотрудника",
  employeeEmail: "Почта увольняемого сотрудника",
  terminationDate: "Дата увольнения",
  disableTime: "Когда отключить доступы",
  handoverTo: "Кому передать данные",
  offboardingActions: "Что отключить или передать",
  currentSystems: "Текущие системы",
  systemsToAdd: "Системы для добавления",
  systemsToRemove: "Системы для удаления",
  requestedSystems: "Итоговый список систем",
  requestedAccessLevel: "Новый уровень доступа",
  comment: "Комментарий"
};

const sessions = new Map();
let telegramOffset = 0;

function isTrustedProxy(req) {
  const remote = req.socket.remoteAddress || "unknown";
  const trustedAddresses = String(process.env.TRUSTED_PROXY_IPS || "127.0.0.1,::1,::ffff:127.0.0.1").split(",");
  return TRUST_PROXY && trustedAddresses.includes(remote);
}

function requestIp(req) {
  if (isTrustedProxy(req)) {
    const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    if (forwarded) return forwarded;
  }
  return req.socket.remoteAddress || "unknown";
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function publicUser(user) {
  return {
    id: user.id,
    lastName: user.lastName,
    firstName: user.firstName,
    middleName: user.middleName,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    department: user.department,
    subdivision: user.subdivision,
    position: user.position,
    manager: user.manager,
    isDepartmentManager: user.isDepartmentManager,
    managedSubdivisions: user.managedSubdivisions,
    accessLevel: user.accessLevel,
    systems: user.systems,
    status: user.status
  };
}

function publicDictionaries(dictionaries) {
  return {
    ...dictionaries,
    managers: (dictionaries.managers || []).map((manager) => ({
      ...manager,
      metadata: {
        employeeId: manager.metadata?.employeeId || "",
        department: manager.metadata?.department || "",
        subdivisions: normalizeMetadataSubdivisions(manager.metadata),
        subdivision: manager.metadata?.subdivision || ""
      }
    }))
  };
}

const dictionaryTypes = {
  departments: "Отделы",
  positions: "Должности",
  subdivisions: "Бизнес-юниты",
  managers: "Руководители",
  accessLevels: "Уровни доступа",
  systems: "Системы"
};

const editableDictionaryTypes = {
  departments: dictionaryTypes.departments,
  positions: dictionaryTypes.positions,
  subdivisions: dictionaryTypes.subdivisions,
  accessLevels: dictionaryTypes.accessLevels,
  systems: dictionaryTypes.systems
};

function splitFullName(fullName = "") {
  const parts = String(fullName).trim().split(/\s+/).filter(Boolean);
  return {
    lastName: parts[0] || "",
    firstName: parts[1] || "",
    middleName: parts.slice(2).join(" ")
  };
}

function buildFullName({ lastName = "", firstName = "", middleName = "", fullName = "" }) {
  const structured = [lastName, firstName, middleName].map((part) => String(part || "").trim()).filter(Boolean).join(" ");
  return structured || String(fullName || "").trim();
}

function normalizeEmail(value = "") {
  return String(value || "").trim().toLowerCase();
}

function normalizePhone(value = "") {
  return String(value || "").replace(/\D/g, "");
}

function normalizeText(value = "") {
  return String(value || "")
    .trim()
    .replace(/ё/g, "е")
    .toLowerCase();
}

function isValidUkrainianPhone(value = "") {
  return /^380\d{9}$/.test(normalizePhone(value));
}

function normalizeMetadataSubdivisions(metadata = {}) {
  const raw = Array.isArray(metadata.subdivisions)
    ? metadata.subdivisions
    : String(metadata.subdivisions || metadata.subdivision || "")
        .split(",")
        .map((item) => item.trim());
  return raw.map((item) => String(item).trim()).filter(Boolean);
}

function sameSubdivisions(leftMetadata = {}, rightMetadata = {}) {
  const left = normalizeMetadataSubdivisions(leftMetadata).map((item) => item.toLowerCase()).sort();
  const right = normalizeMetadataSubdivisions(rightMetadata).map((item) => item.toLowerCase()).sort();
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

function hasSubdivisionOverlap(leftMetadata = {}, rightMetadata = {}) {
  const left = normalizeMetadataSubdivisions(leftMetadata).map((item) => item.toLowerCase());
  const right = normalizeMetadataSubdivisions(rightMetadata).map((item) => item.toLowerCase());
  if (left.length === 0 || right.length === 0) return true;
  const rightSet = new Set(right);
  return left.some((item) => rightSet.has(item));
}

function normalizeDictionaryItem(payload, existing = {}) {
  const type = Object.hasOwn(editableDictionaryTypes, payload.type) ? payload.type : existing.type;
  const subdivisions = Array.isArray(payload.subdivisions)
    ? payload.subdivisions.map((item) => String(item).trim()).filter(Boolean)
    : String(payload.subdivisions || payload.subdivision || payload.metadata?.subdivisions || payload.metadata?.subdivision || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
  const metadata =
    type === "positions"
      ? {
          ...(existing.metadata || {}),
          department: String(payload.department || payload.metadata?.department || "").trim()
        }
      : type === "systems" || type === "departments"
        ? {
            ...(existing.metadata || {}),
            subdivisions,
            subdivision: subdivisions[0] || ""
          }
        : {};

  return {
    id: existing.id || crypto.randomUUID(),
    type,
    value: String(payload.value || "").trim(),
    metadata,
    status: payload.status === "archived" ? "archived" : "active"
  };
}

function validateDictionaryItem(item, allItems, currentId = "") {
  const errors = [];
  if (!editableDictionaryTypes[item.type]) errors.push("Этот справочник редактируется в другом разделе");
  if (!item.value) errors.push("Значение справочника обязательно");
  if (item.type === "positions" && !item.metadata.department) {
    errors.push('Для должности нужно выбрать отдел');
  }
  if (item.type === "systems" && !normalizeMetadataSubdivisions(item.metadata).length) {
    errors.push('Для системы нужно выбрать хотя бы один бизнес-юнит');
  }
  if (item.type === "departments" && !normalizeMetadataSubdivisions(item.metadata).length) {
    errors.push('Для отдела нужно выбрать хотя бы один бизнес-юнит');
  }
  const exists = (type, value) => allItems.some((entry) => entry.type === type && entry.status !== "archived" && entry.value === value);
  if (item.status !== "archived") {
    if (item.type === "positions" && item.metadata.department && !exists("departments", item.metadata.department)) errors.push("Выбран несуществующий или скрытый отдел");
    if (["systems", "departments"].includes(item.type) && normalizeMetadataSubdivisions(item.metadata).some((value) => !exists("subdivisions", value))) errors.push("Выбран несуществующий или скрытый бизнес-юнит");
  }

  const duplicate = allItems.find(
    (existing) =>
      existing.id !== currentId &&
      existing.type === item.type &&
      existing.value.toLowerCase() === item.value.toLowerCase() &&
      (item.type !== "positions" ||
        String(existing.metadata?.department || "").toLowerCase() === String(item.metadata?.department || "").toLowerCase()) &&
      (item.type !== "systems" ||
        sameSubdivisions(existing.metadata, item.metadata) ||
        hasSubdivisionOverlap(existing.metadata, item.metadata)) &&
      (item.type !== "departments" ||
        sameSubdivisions(existing.metadata, item.metadata) ||
        hasSubdivisionOverlap(existing.metadata, item.metadata))
  );
  if (duplicate) errors.push("Такое значение уже есть в справочнике");

  return errors;
}

function normalizeUser(payload, existing = {}) {
  const systems = Array.isArray(payload.systems)
    ? payload.systems.map((item) => String(item).trim()).filter(Boolean)
    : String(payload.systems || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
  const managedSubdivisions = Array.isArray(payload.managedSubdivisions)
    ? payload.managedSubdivisions.map((item) => String(item).trim()).filter(Boolean)
    : Array.isArray(payload.subdivisions)
      ? payload.subdivisions.map((item) => String(item).trim()).filter(Boolean)
      : String(payload.managedSubdivisions || payload.subdivisions || existing.managedSubdivisions || "")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);

  const fallbackName = splitFullName(payload.fullName || existing.fullName || "");
  const lastName = String(payload.lastName ?? existing.lastName ?? fallbackName.lastName).trim();
  const firstName = String(payload.firstName ?? existing.firstName ?? fallbackName.firstName).trim();
  const middleName = String(payload.middleName ?? existing.middleName ?? fallbackName.middleName).trim();

  const isDepartmentManager = payload.isDepartmentManager === "on" || payload.isDepartmentManager === true;

  return {
    id: existing.id || crypto.randomUUID(),
    lastName,
    firstName,
    middleName,
    fullName: buildFullName({ lastName, firstName, middleName, fullName: payload.fullName || existing.fullName }),
    email: String(payload.email || "").trim(),
    phone: String(payload.phone || "").trim(),
    telegramChatId: String(payload.telegramChatId || "").trim(),
    telegramUserId: String(payload.telegramUserId ?? existing.telegramUserId ?? "").trim(),
    department: String(payload.department || "").trim(),
    subdivision: String(payload.subdivision || existing.subdivision || payload.department || "").trim(),
    position: isDepartmentManager ? DEPARTMENT_MANAGER_POSITION : String(payload.position || "").trim(),
    manager: String(payload.manager || "").trim(),
    isDepartmentManager,
    managedSubdivisions,
    accessLevel: String(payload.accessLevel || "").trim(),
    systems,
    status: payload.status === "dismissed" ? "dismissed" : "active"
  };
}

function validateUser(user, users, currentId = "", existingUser = null) {
  const required = ["lastName", "firstName", "email", "department", "position"];
  const labels = {
    lastName: "Фамилия",
    firstName: "Имя",
    email: "Почта",
    department: "Отдел",
    position: "Должность",
    manager: "Руководитель"
  };
  const errors = required.filter((field) => !user[field]).map((field) => `Поле "${labels[field]}" обязательно`);
  if (!user.isDepartmentManager && !user.manager) {
    errors.push('Поле "Руководитель" обязательно');
  }
  if (user.isDepartmentManager && user.managedSubdivisions.length === 0) {
    errors.push('Для руководителя нужно выбрать хотя бы один бизнес-юнит');
  }

  if (user.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email)) {
    errors.push("Укажите корректную почту сотрудника");
  }

  if (user.phone && !isValidUkrainianPhone(user.phone)) {
    errors.push("Укажите телефон в полном формате +38 (0XX) XXX-XX-XX");
  }
  if (user.telegramUserId && !/^[1-9]\d{0,19}$/.test(user.telegramUserId)) errors.push("Некорректный Telegram user ID");
  if (user.telegramChatId && !/^-?[1-9]\d{0,19}$/.test(user.telegramChatId)) errors.push("Некорректный Telegram chat ID");
  if (user.telegramUserId && users.some((item) => item.id !== currentId && item.telegramUserId === user.telegramUserId)) {
    errors.push("Telegram user ID уже назначен другому сотруднику");
  }

  const normalizedEmail = normalizeEmail(user.email);
  const existingEmail = normalizeEmail(existingUser?.email || "");
  const emailChanged = !existingUser || normalizedEmail !== existingEmail;
  const isCurrentUser = (item) => String(item.id || "") === String(currentId || "");
  const duplicateEmail = emailChanged ? users.find((item) => !isCurrentUser(item) && normalizeEmail(item.email) === normalizedEmail) : null;
  if (duplicateEmail) {
    errors.push("Сотрудник с такой почтой уже есть в базе");
  }

  const normalizedPhone = normalizePhone(user.phone);
  const existingPhone = normalizePhone(existingUser?.phone || "");
  const phoneChanged = !existingUser || normalizedPhone !== existingPhone;
  const duplicatePhone = normalizedPhone && phoneChanged
    ? users.find((item) => !isCurrentUser(item) && normalizePhone(item.phone) === normalizedPhone)
    : null;
  if (duplicatePhone) {
    errors.push("Сотрудник с таким телефоном уже есть в базе");
  }

  return errors;
}

async function applyCompletedRequestEffects(item) {
  if (item.status !== "done") return [];

  if (item.requestType === "onboarding") {
    const existing = item.email ? await storage.findUserByEmail(item.email) : null;
    if (existing && existing.status !== "dismissed") throw httpError(409, "Сотрудник уже активен. Нужна сверка внешнего выполнения, повторный приём не применён");
    const user = {
      id: existing?.id || crypto.randomUUID(),
      lastName: item.lastName,
      firstName: item.firstName,
      middleName: item.middleName,
      fullName: item.fullName,
      email: item.email,
      phone: item.phone || "",
      department: item.department,
      subdivision: item.subdivision || item.department || "",
      position: item.position,
      manager: item.manager,
      isDepartmentManager: Boolean(item.isDepartmentManager),
      managedSubdivisions: existing?.managedSubdivisions || [],
      accessLevel: item.accessLevel,
      systems: item.systems || [],
      status: "active"
    };

    const users = await storage.listUsers({ includeDismissed: true });
    const errors = validateUser(user, users, existing?.id || "", existing);
    if (errors.length) throw httpError(409, `Сотрудник не создан: ${errors.join(". ")}`);

    if (existing) {
      await storage.updateUser(existing.id, user);
      return ["Сотрудник обновлен в базе"];
    }

    await storage.createUser(user);
    return ["Сотрудник добавлен в базу"];
  }

  if (item.requestType === "offboarding") {
    const existing = await storage.findUserById(item.employeeId, { forUpdate: true });

    if (!existing) throw httpError(409, "Сотрудник для увольнения не найден в базе");
    if (existing.status === "dismissed") return ["Сотрудник уже отмечен уволенным"];

    await storage.updateUser(existing.id, { ...existing, status: "dismissed" });
    return ["Сотрудник отмечен уволенным"];
  }

  if (item.requestType === "permissions") {
    const existing = await storage.findUserById(item.employeeId, { forUpdate: true });
    if (!existing) throw httpError(409, "Сотрудник для изменения прав не найден в базе");

    const currentSystems = new Set(existing.systems || []);
    for (const system of item.systemsToRemove || []) currentSystems.delete(system);
    for (const system of item.systemsToAdd || []) currentSystems.add(system);

    await storage.updateUser(existing.id, {
      ...existing,
      accessLevel: item.requestedAccessLevel || existing.accessLevel,
      systems: [...currentSystems],
      status: "active"
    });
    return ["Права сотрудника обновлены"];
  }

  return [];
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function sendText(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function assertVersion(payload, existing) {
  const expected = payload.expectedUpdatedAt || payload.updatedAt;
  if (!expected) throw httpError(428, "Для изменения нужна версия записи. Откройте редактирование заново");
  if (expected !== existing.updatedAt) throw httpError(409, "Запись уже изменена. Обновите данные перед сохранением");
}

async function validateEmployeeReferences(user, existing = {}) {
  const dictionaries = await storage.listDictionaries();
  const errors = referenceErrors(user, dictionaries, existing);
  const units = new Set((dictionaries.subdivisions || []).map((entry) => entry.value));
  if (user.managedSubdivisions.some((unit) => !units.has(unit) && !(existing.managedSubdivisions || []).includes(unit))) errors.push("Неизвестный бизнес-юнит руководителя");
  if (!user.isDepartmentManager && (user.manager !== existing.manager || user.department !== existing.department || user.subdivision !== existing.subdivision)) {
    const manager = await findDepartmentManager({ subdivision: user.subdivision, department: user.department, managerName: user.manager });
    if (!manager || manager.fullName !== user.manager) errors.push("Не найден действующий руководитель отдела");
  }
  return errors;
}

function parseCookies(req) {
  return Object.fromEntries(
    (req.headers.cookie || "")
      .split(";")
      .filter(Boolean)
      .map((part) => {
        const [key, ...value] = part.trim().split("=");
        try {
          return [key, decodeURIComponent(value.join("="))];
        } catch {
          return [key, value.join("=")];
        }
      })
  );
}

async function getSession(req) {
  const token = parseCookies(req).session;
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() - session.createdAt > SESSION_MAX_AGE_MS || Date.now() - session.lastSeenAt > SESSION_IDLE_MS) {
    sessions.delete(token);
    return null;
  }
  if (session.userId !== "environment-admin") {
    const user = await storage.findPortalUserById(session.userId);
    if (!user || user.role !== session.role || user.updatedAt !== session.userVersion) {
      sessions.delete(token);
      return null;
    }
  }
  session.lastSeenAt = Date.now();
  return session;
}

function requirePortalUser(req, res) {
  const session = req.session;
  if (session && ["admin", "viewer"].includes(session.role)) return session;
  if (session) {
    sendJson(res, 403, { error: "Эта учётная запись предназначена для подачи заявок" });
    return null;
  }
  sendJson(res, 401, { error: "Требуется вход администратора" });
  return null;
}

function requireRequestAuthor(req, res) {
  if (req.session && ["admin", "requester"].includes(req.session.role)) return req.session;
  sendJson(res, req.session ? 403 : 401, { error: req.session ? "Учётная запись доступна только для просмотра" : "Войдите для подачи заявки" });
  return null;
}

function requireSignedIn(req, res) {
  if (req.session) return req.session;
  sendJson(res, 401, { error: "Требуется вход" });
  return null;
}

async function auditMutation(req, action, entity, mutation) {
  return storage.withTransaction(async () => {
    await storage.lockBusinessData();
    const result = await mutation();
    if (!result?.errors) await storage.writeAuditEvent({ actor: `${req.session.userId}:${req.session.username}`, action, entity: result?.item?.id || entity });
    return result;
  });
}

function requireAdministrator(req, res) {
  const session = requirePortalUser(req, res);
  if (!session) return null;
  if (session.role === "admin") return session;
  sendJson(res, 403, { error: "Недостаточно прав. Доступно только администратору" });
  return null;
}

function cookieFlags(req) {
  const forwardedProto = isTrustedProxy(req)
    ? String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim()
    : "";
  const isSecure = req.socket.encrypted || forwardedProto === "https";
  return `HttpOnly; SameSite=Lax; Path=/${isSecure ? "; Secure" : ""}`;
}

async function readBody(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] || "")) {
    throw httpError(415, "Ожидается application/json");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_JSON_BODY_BYTES) {
      throw httpError(413, "Слишком большой запрос");
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    const payload = JSON.parse(raw);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw httpError(400, "Ожидается JSON-объект");
    const inspect = (value, depth = 0) => {
      if (depth > 5) throw httpError(400, "Слишком сложный запрос");
      if (typeof value === "string" && value.length > 4096) throw httpError(422, "Значение поля слишком длинное");
      if (Array.isArray(value) && value.length > 100) throw httpError(422, "Слишком много значений в поле");
      if (value && typeof value === "object") {
        if (Object.keys(value).length > 100) throw httpError(400, "Слишком много полей");
        for (const child of Object.values(value)) inspect(child, depth + 1);
      }
    };
    inspect(payload);
    return payload;
  } catch (error) {
    if (error.statusCode) throw error;
    throw httpError(400, "Некорректный JSON в запросе");
  }
}

function normalizeRequest(payload, source) {
  const requestType = Object.hasOwn(requestTypes, payload.requestType) ? payload.requestType : "onboarding";
  const systems = Array.isArray(payload.systems)
    ? payload.systems.map((item) => String(item).trim()).filter(Boolean)
    : String(payload.systems || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);

  const offboardingActions = Array.isArray(payload.offboardingActions)
    ? payload.offboardingActions.map((item) => String(item).trim()).filter(Boolean)
    : String(payload.offboardingActions || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
  const systemsToAdd = Array.isArray(payload.systemsToAdd)
    ? payload.systemsToAdd.map((item) => String(item).trim()).filter(Boolean)
    : String(payload.systemsToAdd || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
  const systemsToRemove = Array.isArray(payload.systemsToRemove)
    ? payload.systemsToRemove.map((item) => String(item).trim()).filter(Boolean)
    : String(payload.systemsToRemove || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
  const requestedSystems = Array.isArray(payload.requestedSystems)
    ? payload.requestedSystems.map((item) => String(item).trim()).filter(Boolean)
    : String(payload.requestedSystems || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);

  const fallbackName = splitFullName(payload.fullName || "");
  const lastName = String(payload.lastName || fallbackName.lastName || "").trim();
  const firstName = String(payload.firstName || fallbackName.firstName || "").trim();
  const middleName = String(payload.middleName || fallbackName.middleName || "").trim();

  return {
    requestType,
    lastName,
    firstName,
    middleName,
    fullName: buildFullName({ lastName, firstName, middleName, fullName: payload.fullName }),
    email: String(payload.email || "").trim(),
    phone: String(payload.phone || "").trim(),
    department: String(payload.department || "").trim(),
    subdivision: String(payload.subdivision || payload.department || "").trim(),
    position: String(payload.position || "").trim(),
    manager: String(payload.manager || "").trim(),
    managerEmployeeId: "",
    managerTelegramChatId: "",
    managerTelegramUserId: "",
    startDate: String(payload.startDate || "").trim(),
    accessLevel: String(payload.accessLevel || "").trim(),
    currentAccessLevel: String(payload.currentAccessLevel || "").trim(),
    requestedAccessLevel: String(payload.requestedAccessLevel || "").trim(),
    systems,
    currentSystems: Array.isArray(payload.currentSystems) ? payload.currentSystems : [],
    requestedSystems,
    systemsToAdd,
    systemsToRemove,
    employeeId: String(payload.employeeId || "").trim(),
    employeeName: String(payload.employeeName || "").trim(),
    employeeEmail: String(payload.employeeEmail || "").trim(),
    terminationDate: String(payload.terminationDate || "").trim(),
    disableTime: String(payload.disableTime || "").trim(),
    handoverTo: String(payload.handoverTo || "").trim(),
    offboardingActions,
    comment: String(payload.comment || "").trim(),
    source
  };
}

async function findDepartmentManager({ subdivision = "", department = "", managerName = "" } = {}) {
  const normalizedSubdivision = String(subdivision || "").trim().toLowerCase();
  const normalizedDepartment = String(department || "").trim().toLowerCase();
  const normalizedManager = String(managerName || "").trim().toLowerCase();
  if (!normalizedSubdivision || !normalizedDepartment) return null;

  const users = await storage.listUsers();
  const managers = users.filter((user) => user.isDepartmentManager);
  const matchesBusinessUnit = (user) => {
    const managed = (user.managedSubdivisions || []).map((item) => String(item).trim().toLowerCase()).filter(Boolean);
    return (managed.length ? managed : [String(user.subdivision || "").toLowerCase()]).includes(normalizedSubdivision);
  };
  const matchesDepartment = (user) => (user.department || "").toLowerCase() === normalizedDepartment;

  return (
    managers.find((user) => normalizedManager && user.fullName.toLowerCase() === normalizedManager && matchesBusinessUnit(user) && matchesDepartment(user)) ||
    managers.find((user) => matchesBusinessUnit(user) && matchesDepartment(user)) ||
    null
  );
}

async function validatePositionForDepartment(item) {
  if (!item.department || !item.position) return "";
  const dictionaries = await storage.listDictionaries();
  const normalizedDepartment = item.department.toLowerCase();
  const positions = (dictionaries.positions || []).filter((entry) => entry.value.toLowerCase() === item.position.toLowerCase());
  if (positions.length === 0) return "";

  const allowed = positions.some((position) => {
    const positionDepartment = String(position.metadata?.department || "").trim().toLowerCase();
    return !positionDepartment || positionDepartment === normalizedDepartment;
  });
  if (!allowed) {
    return `Должность "${item.position}" не относится к отделу "${item.department}"`;
  }
  return "";
}

function systemsForSubdivision(dictionaries, subdivision) {
  const normalizedSubdivision = String(subdivision || "").trim().toLowerCase();
  return (dictionaries.systems || []).filter((entry) => {
    if (entry.status === "archived") return false;
    const systemSubdivisions = normalizeMetadataSubdivisions(entry.metadata).map((item) => item.toLowerCase());
    return systemSubdivisions.length === 0 || !normalizedSubdivision || systemSubdivisions.includes(normalizedSubdivision);
  });
}

async function validateSystemsForSubdivision(item) {
  const selectedSystems =
    item.requestType === "onboarding"
      ? item.systems || []
      : item.requestType === "permissions"
        ? item.systemsToAdd || []
        : [];
  if (selectedSystems.length === 0) return [];

  const subdivision = item.subdivision || item.department;
  const dictionaries = await storage.listDictionaries();
  const allowed = new Set(systemsForSubdivision(dictionaries, subdivision).map((entry) => entry.value));
  const unavailable = selectedSystems.filter((system) => !allowed.has(system));

  return unavailable.length
    ? [`Для бизнес-юнита "${subdivision || "не выбрано"}" недоступны системы: ${unavailable.join(", ")}`]
    : [];
}

async function validateNewEmployeeUniqueness(item) {
  if (item.requestType !== "onboarding") return [];
  const users = await storage.listUsers({ includeDismissed: true });
  const requests = await storage.listRequests();
  const errors = [];
  const normalizedEmail = normalizeEmail(item.email);
  const normalizedPhone = normalizePhone(item.phone);

  if (normalizedEmail && users.some((user) => user.status !== "dismissed" && normalizeEmail(user.email) === normalizedEmail)) {
    errors.push("Сотрудник с такой почтой уже есть в базе");
  }

  if (normalizedPhone && users.some((user) => normalizePhone(user.phone) === normalizedPhone && !(user.status === "dismissed" && normalizeEmail(user.email) === normalizedEmail))) {
    errors.push("Сотрудник с таким телефоном уже есть в базе");
  }

  const activeOnboardingRequests = requests.filter(
    (request) => request.requestType === "onboarding" && !["rejected", "done"].includes(request.status)
  );

  if (normalizedEmail && activeOnboardingRequests.some((request) => normalizeEmail(request.email) === normalizedEmail)) {
    errors.push("Заявка с такой почтой уже есть в работе");
  }

  if (normalizedPhone && activeOnboardingRequests.some((request) => normalizePhone(request.phone) === normalizedPhone)) {
    errors.push("Заявка с таким телефоном уже есть в работе");
  }

  return errors;
}

async function resolveActiveEmployee(item) {
  const users = await storage.listUsers({ includeDismissed: true });
  const query = normalizeText(item.employeeName || item.fullName);
  const email = normalizeEmail(item.employeeEmail || item.email);
  const matchesQuery = (user) => {
    if (!query) return true;
    const text = normalizeText([
      user.fullName,
      user.lastName,
      user.firstName,
      user.middleName,
      user.email,
      user.phone,
      user.department,
      user.subdivision,
      user.position
    ].join(" "));
    return query.split(/\s+/).every((token) => text.includes(token));
  };

  const validateProvidedIdentifiers = (employee) => {
    if (email && normalizeEmail(employee.email) !== email) {
      return ["ФИО и почта указывают на разных сотрудников. Выберите сотрудника из базы или уточните почту"];
    }
    if (query && !matchesQuery(employee)) {
      return ["ФИО и почта указывают на разных сотрудников. Выберите сотрудника из базы или уточните ФИО"];
    }
    return [];
  };

  if (item.employeeId) {
    const employee = await storage.findUserById(item.employeeId);
    if (!employee) return { errors: ["Сотрудник не найден в базе"] };
    const identifierErrors = validateProvidedIdentifiers(employee);
    return identifierErrors.length ? { errors: identifierErrors } : { employee };
  }

  if (email) {
    const employee = users.find((user) => normalizeEmail(user.email) === email);
    if (!employee) return { errors: ["Активный сотрудник с такой почтой не найден"] };
    const identifierErrors = validateProvidedIdentifiers(employee);
    return identifierErrors.length ? { errors: identifierErrors } : { employee };
  }

  if (!query) return { employee: null };

  const matches = users.filter(matchesQuery);

  if (matches.length === 1) return { employee: matches[0] };
  if (matches.length > 1) {
    return { errors: ["Найдено несколько сотрудников. Уточните ФИО или почту сотрудника"] };
  }
  return { errors: ["Сотрудник не найден в базе"] };
}

function applyEmployeeSnapshot(item, employee) {
  item.fullName = "";
  item.email = "";
  item.phone = "";
  item.employeeId = employee.id;
  item.employeeName = employee.fullName;
  item.employeeEmail = employee.email;
  item.department = employee.department;
  item.subdivision = employee.subdivision || employee.department;
  item.position = employee.position || "";
  item.manager = employee.manager;
  item.currentAccessLevel = employee.accessLevel || "";
  item.currentSystems = employee.systems || [];
  item.employeePreviouslyDismissed = employee.status === "dismissed";
  item.employeeVersion = employee.updatedAt;
}

function validateRequest(item) {
  const requiredFields = requiredFieldsByType[item.requestType] || requiredFieldsByType.onboarding;
  const missing = requiredFields.filter((field) => {
    const value = item[field];
    return Array.isArray(value) ? value.length === 0 : !value;
  });

  const errors = missing.map((field) => `Поле "${fieldLabels[field]}" обязательно`);

  if (item.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email)) {
    errors.push("Укажите корректную рабочую почту");
  }

  if (item.employeeEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.employeeEmail)) {
    errors.push("Укажите корректную почту увольняемого сотрудника");
  }

  if (item.requestType === "onboarding" && item.phone && !isValidUkrainianPhone(item.phone)) {
    errors.push("Укажите телефон в полном формате +38 (0XX) XXX-XX-XX");
  }

  if (item.startDate && !validDate(item.startDate)) {
    errors.push("Укажите корректную дату начала работы");
  }

  if (item.terminationDate && !validDate(item.terminationDate)) {
    errors.push("Укажите корректную дату увольнения");
  }

  return errors;
}

async function createRequest(payload, source = "web") {
  return storage.withTransaction(async () => {
    await storage.lockBusinessData();
    return createValidatedRequest(payload, source);
  });
}

async function createValidatedRequest(payload, source = "web") {
  const normalized = normalizeRequest(payload, source);
  if (normalized.requestType === "offboarding") {
    const { employee, errors } = await resolveActiveEmployee(normalized);
    if (errors) return { errors };
    if (employee) applyEmployeeSnapshot(normalized, employee);
  }
  if (normalized.requestType === "permissions") {
    const { employee, errors } = await resolveActiveEmployee(normalized);
    if (errors) return { errors };
    if (employee) {
      applyEmployeeSnapshot(normalized, employee);
    }
    if (Object.hasOwn(payload, "requestedSystems")) {
      normalized.systemsToAdd = normalized.requestedSystems.filter((system) => !normalized.currentSystems.includes(system));
      normalized.systemsToRemove = normalized.currentSystems.filter((system) => !normalized.requestedSystems.includes(system));
    }
  }

  const manager = await findDepartmentManager({
    subdivision: normalized.subdivision,
    department: normalized.department,
    managerName: normalized.manager
  });
  if (manager) {
    normalized.manager = manager.fullName;
    normalized.managerEmployeeId = manager.id;
    normalized.managerTelegramChatId = manager.telegramChatId || "";
    normalized.managerTelegramUserId = manager.telegramUserId || "";
  }

  const errors = validateRequest(normalized);
  const currentDictionaries = await storage.listDictionaries();
  if (normalized.requestType === "onboarding") {
    const returning = normalized.email ? await storage.findUserByEmail(normalized.email) : null;
    normalized.employeePreviouslyDismissed = returning?.status === "dismissed";
    errors.push(...referenceErrors(normalized, currentDictionaries, returning?.status === "dismissed" ? returning : {}));
    if (!manager) errors.push("Для выбранного отдела и бизнес-юнита не назначен действующий руководитель");
  } else if (normalized.requestedAccessLevel && !(currentDictionaries.accessLevels || []).some((entry) => entry.value === normalized.requestedAccessLevel && entry.status !== "archived")) {
    errors.push("Выбран недоступный уровень доступа");
  }
  errors.push(...(await validateNewEmployeeUniqueness(normalized)));
  if (normalized.requestType === "onboarding") {
    const positionError = await validatePositionForDepartment(normalized);
    if (positionError) errors.push(positionError);
  }
  errors.push(...(await validateSystemsForSubdivision(normalized)));
  if (normalized.requestType === "permissions") {
    const accessChanged = normalized.requestedAccessLevel && normalized.requestedAccessLevel !== normalized.currentAccessLevel;
    if (!accessChanged && normalized.systemsToAdd.length === 0 && normalized.systemsToRemove.length === 0) {
      errors.push("Выберите, какие права нужно изменить");
    }
  }
  if (errors.length) return { errors };

  const now = new Date().toISOString();
  const item = {
    id: crypto.randomUUID(),
    status: "new",
    createdAt: now,
    updatedAt: now,
    history: [{ at: now, status: "new", note: "Заявка создана" }],
    ...normalized
  };

  await storage.createRequest(item);
  await storage.enqueueNotification(item.id);
  return { item };
}

function notifyRequest(item) {
  if (TELEGRAM_BOT_TOKEN) deliverNotifications().catch(() => console.error("Notification queue unavailable"));
}

let notificationWorkerBusy = false;
async function deliverNotifications() {
  if (!TELEGRAM_BOT_TOKEN || notificationWorkerBusy) return;
  notificationWorkerBusy = true;
  try {
    await storage.withTransaction(async () => {
      const job = await storage.nextNotification();
      if (!job) return;
      const item = await storage.findRequestById(job.request_id);
      let error = "";
      try {
        if (!job.manager_sent) { await notifyManagerForApproval(item); job.manager_sent = true; }
        if (!job.admin_sent) { await notifyAdmin(item); job.admin_sent = true; }
      } catch { error = "delivery failed"; }
      await storage.updateNotification(job, error);
    });
  } finally { notificationWorkerBusy = false; }
}

async function listDictionariesWithManagers(options = {}) {
  const dictionaries = await storage.listDictionaries(options);
  const users = await storage.listUsers();
  dictionaries.managers = users
    .filter((user) => user.isDepartmentManager)
    .map((user) => ({
      id: `employee-manager-${user.id}`,
      type: "managers",
      value: user.fullName,
      metadata: {
        employeeId: user.id,
        phone: user.phone || "",
        department: user.department || "",
        subdivisions: user.managedSubdivisions?.length ? user.managedSubdivisions : [user.subdivision || user.department || ""].filter(Boolean),
        subdivision: user.subdivision || user.department || "",
        telegramChatId: user.telegramChatId || ""
      },
      status: "active"
    }));
  return dictionaries;
}

function requestApprovalText(item) {
  if (item.requestType === "offboarding") {
    return [
      "Заявка на согласование: увольнение",
      `Номер: ${item.id.slice(0, 8)}`,
      `Сотрудник: ${item.employeeName}`,
      `Почта: ${item.employeeEmail}`,
      `Отдел: ${item.department}`,
      `Дата увольнения: ${item.terminationDate}`,
      `Текущие системы: ${item.currentSystems?.join(", ") || item.offboardingActions?.join(", ") || "—"}`
    ].join("\n");
  }

  if (item.requestType === "permissions") {
    return [
      "Заявка на согласование: изменение прав",
      `Номер: ${item.id.slice(0, 8)}`,
      `Сотрудник: ${item.employeeName}`,
      `Почта: ${item.employeeEmail}`,
      `Отдел: ${item.department}`,
      `Новый доступ: ${item.requestedAccessLevel || "не менять"}`,
      `Добавить: ${item.systemsToAdd.join(", ") || "—"}`,
      `Убрать: ${item.systemsToRemove.join(", ") || "—"}`
    ].join("\n");
  }

  return [
    "Заявка на согласование: подключение",
    `Номер: ${item.id.slice(0, 8)}`,
    `Сотрудник: ${item.fullName}`,
    `Почта: ${item.email}`,
    `Отдел: ${item.department}`,
    `Должность: ${item.position}`,
    `Доступ: ${item.accessLevel}`,
    `Системы: ${item.systems.join(", ") || "—"}`
  ].join("\n");
}

async function notifyManagerForApproval(item) {
  if (!TELEGRAM_BOT_TOKEN || !item.managerTelegramChatId || !item.managerTelegramUserId) return;
  await telegramCall("sendMessage", {
    chat_id: item.managerTelegramChatId,
    text: requestApprovalText(item),
    reply_markup: {
      inline_keyboard: [
        [
          { text: "Согласовать", callback_data: `request:${item.id}:approved` },
          { text: "Отклонить", callback_data: `request:${item.id}:rejected` }
        ]
      ]
    }
  });
}

async function notifyAdmin(item) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_ADMIN_CHAT_ID) return;
  const text =
    item.requestType === "offboarding"
      ? [
          "Новая заявка на увольнение",
          `Сотрудник: ${item.employeeName}`,
          `Почта: ${item.employeeEmail}`,
          `Отдел: ${item.department}`,
          `Дата увольнения: ${item.terminationDate}`,
          `Текущие системы: ${item.currentSystems?.join(", ") || item.offboardingActions?.join(", ") || "—"}`,
          `Источник: ${item.source}`
        ].join("\n")
      : item.requestType === "permissions"
        ? [
            "Новая заявка на изменение прав",
            `Сотрудник: ${item.employeeName}`,
            `Почта: ${item.employeeEmail}`,
            `Текущий доступ: ${item.currentAccessLevel || "—"}`,
            `Новый доступ: ${item.requestedAccessLevel || "не менять"}`,
            `Добавить: ${item.systemsToAdd.join(", ") || "—"}`,
            `Убрать: ${item.systemsToRemove.join(", ") || "—"}`,
            `Источник: ${item.source}`
          ].join("\n")
      : [
          "Новая заявка на подключение",
          `ФИО: ${item.fullName}`,
          `Почта: ${item.email}`,
          `Отдел: ${item.department}`,
          `Должность: ${item.position}`,
          `Системы: ${item.systems.join(", ")}`,
          `Источник: ${item.source}`
        ].join("\n");

  await telegramCall("sendMessage", {
    chat_id: TELEGRAM_ADMIN_CHAT_ID,
    text
  });
}

async function telegramCall(method, body) {
  const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(35000)
  });
  if (!response.ok) throw new Error(`Telegram ${method}: ${response.status}`);
  return response.json();
}

async function handleApprovalCallback(callbackQuery) {
  const data = String(callbackQuery.data || "");
  const [, requestId, status] = data.split(":");
  if (!requestId || !["approved", "rejected"].includes(status)) return;

  const requests = await storage.listRequests();
  const request = requests.find((item) => item.id === requestId);
  if (!request) {
    await telegramCall("answerCallbackQuery", {
      callback_query_id: callbackQuery.id,
      text: "Заявка не найдена"
    });
    return;
  }

  const approverChatId = String(callbackQuery.message?.chat?.id || "");
  const approverUserId = String(callbackQuery.from?.id || "");
  const currentManager = (await storage.listUsers()).find((user) => user.id === request.managerEmployeeId);
  if (!request.managerTelegramUserId || !currentManager?.isDepartmentManager ||
      currentManager.department !== request.department ||
      !(currentManager.managedSubdivisions?.length ? currentManager.managedSubdivisions : [currentManager.subdivision]).includes(request.subdivision) ||
      currentManager.telegramUserId !== approverUserId ||
      approverUserId !== String(request.managerTelegramUserId) ||
      approverChatId !== String(request.managerTelegramChatId)) {
    await telegramCall("answerCallbackQuery", {
      callback_query_id: callbackQuery.id,
      text: "Эта заявка назначена другому руководителю"
    });
    return;
  }

  if (["approved", "rejected", "done"].includes(request.status)) {
    await telegramCall("answerCallbackQuery", {
      callback_query_id: callbackQuery.id,
      text: "По этой заявке решение уже принято"
    });
    return;
  }

  const now = new Date().toISOString();
  const statusLabel = status === "approved" ? "согласована" : "отклонена";
  const updated = await storage.withTransaction(async () => {
    await storage.lockBusinessData();
    const locked = await storage.findRequestById(request.id, { forUpdate: true });
    const stillAssigned = (await storage.listUsers()).find((user) => user.id === request.managerEmployeeId);
    if (!stillAssigned?.isDepartmentManager || stillAssigned.telegramUserId !== approverUserId || stillAssigned.department !== request.department || !(stillAssigned.managedSubdivisions?.length ? stillAssigned.managedSubdivisions : [stillAssigned.subdivision]).includes(request.subdivision)) return null;
    if (!locked || validateStatusTransition(locked.status, status)) return null;
    const result = await storage.updateRequestStatus(request.id, status, `${statusLabel} руководителем ${request.manager || ""}`.trim(), now);
    await storage.writeAuditEvent({ actor: `telegram:${approverUserId}`, action: `request.${status}`, entity: request.id });
    return result;
  });
  if (!updated) return;

  await telegramCall("answerCallbackQuery", {
    callback_query_id: callbackQuery.id,
    text: status === "approved" ? "Заявка согласована" : "Заявка отклонена"
  });

  if (callbackQuery.message) {
    await telegramCall("editMessageReplyMarkup", {
      chat_id: callbackQuery.message.chat.id,
      message_id: callbackQuery.message.message_id,
      reply_markup: { inline_keyboard: [] }
    });
  }

  if (TELEGRAM_ADMIN_CHAT_ID) {
    await telegramCall("sendMessage", {
      chat_id: TELEGRAM_ADMIN_CHAT_ID,
      text: [
        `Руководитель ${request.manager || "—"}: ${statusLabel}`,
        `Заявка: ${request.id.slice(0, 8)}`,
        `Тип: ${requestTypes[request.requestType] || request.requestType}`,
        `Сотрудник: ${request.fullName || request.employeeName || "—"}`
      ].join("\n")
    });
  }

  return updated;
}

function parseTelegramRequest(text) {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const payload = {};

  for (const line of lines) {
    const [rawKey, ...rest] = line.split(":");
    if (!rawKey || rest.length === 0) continue;
    const key = rawKey.trim().toLowerCase();
    const value = rest.join(":").trim();
    const map = {
      "тип": "requestType",
      "фио": "fullName",
      "сотрудник": "employeeName",
      "почта": "email",
      "email": "email",
      "почта сотрудника": "employeeEmail",
      "телефон": "phone",
      "отдел": "department",
      "бизнес-юнит": "subdivision",
      "бизнес юнит": "subdivision",
      "должность": "position",
      "руководитель": "manager",
      "дата": "startDate",
      "старт": "startDate",
      "дата увольнения": "terminationDate",
      "отключить": "disableTime",
      "передать": "handoverTo",
      "доступ": "accessLevel",
      "новый доступ": "requestedAccessLevel",
      "добавить системы": "systemsToAdd",
      "убрать системы": "systemsToRemove",
      "итоговые системы": "requestedSystems",
      "системы": "systems",
      "действия": "offboardingActions",
      "комментарий": "comment"
    };
    if (map[key]) payload[map[key]] = value;
  }

  if (payload.requestType) {
    const value = String(payload.requestType).toLowerCase();
    payload.requestType =
      value.includes("прав") || value.includes("доступ")
        ? "permissions"
        : value.includes("увол") || value.includes("отключ")
          ? "offboarding"
          : "onboarding";
  }
  if (payload.requestType === "permissions") {
    if (!payload.requestedAccessLevel && payload.accessLevel) payload.requestedAccessLevel = payload.accessLevel;
    if (!Object.hasOwn(payload, "requestedSystems") && Object.hasOwn(payload, "systems")) payload.requestedSystems = payload.systems;
  }

  return payload;
}

async function startTelegramPolling() {
  if (!TELEGRAM_BOT_TOKEN) return;
  console.log("Telegram bot polling is enabled");

  while (true) {
    try {
      const result = await telegramCall("getUpdates", {
        offset: telegramOffset + 1,
        timeout: 25,
        allowed_updates: ["message", "callback_query"]
      });

      for (const update of result.result || []) {
        telegramOffset = update.update_id;
        if (update.callback_query?.data?.startsWith("request:")) {
          await handleApprovalCallback(update.callback_query);
          continue;
        }

        const message = update.message;
        if (!message?.text) continue;

        const chatId = message.chat.id;
        if (message.chat.type !== "private") continue;
        if (message.text === "/start" || message.text === "/help") {
          await telegramCall("sendMessage", {
            chat_id: chatId,
            text:
              `Ваш Telegram user ID: ${message.from.id}\nВаш Telegram chat ID: ${chatId}\n\nАдминистратор должен привязать user ID к вашей учётной записи портала. После привязки отправьте заявку текстом.`
          });
          continue;
        }

        const author = await storage.findPortalUserByTelegramId(String(message.from?.id || ""));
        if (!author || !["admin", "requester"].includes(author.role)) {
          await telegramCall("sendMessage", { chat_id: chatId, text: "Нет доступа к подаче заявок. Обратитесь к администратору портала." });
          continue;
        }
        if (!submissionLimiter.take(`telegram:${author.id}`)) {
          await telegramCall("sendMessage", { chat_id: chatId, text: "Превышен лимит заявок. Повторите позже." });
          continue;
        }
        const parsed = parseTelegramRequest(message.text);
        const { item, errors } = await storage.withTransaction(async () => {
          const result = await createRequest(parsed, "telegram");
          if (result.item) await storage.writeAuditEvent({ actor: author.id, action: "request.created", entity: result.item.id });
          return result;
        });
        if (item) notifyRequest(item);
        await telegramCall("sendMessage", {
          chat_id: chatId,
          text: item
            ? `Заявка создана. Номер: ${item.id.slice(0, 8)}`
            : `Не удалось создать заявку:\n${errors.join("\n")}`
        });
      }
    } catch (error) {
      console.error("Telegram polling error:", error.message);
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

async function serveStatic(req, res, pathname) {
  const requestedPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const resolved = path.resolve(PUBLIC_DIR, requestedPath);
  const publicRoot = path.resolve(PUBLIC_DIR);
  if (resolved !== publicRoot && !resolved.startsWith(`${publicRoot}${path.sep}`)) {
    sendText(res, 403, "Forbidden");
    return;
  }

  try {
    const data = await fs.readFile(resolved);
    const ext = path.extname(resolved);
    const types = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".svg": "image/svg+xml"
    };
    res.writeHead(200, {
      "Content-Type": types[ext] || "application/octet-stream",
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600"
    });
    res.end(data);
  } catch {
    sendText(res, 404, "Not found");
  }
}

async function completeExternalRequest(requestId, report, actor, verification, expectedStatus) {
  return storage.withTransaction(async () => {
    await storage.lockBusinessData();
    const existing = await storage.findRequestById(requestId, { forUpdate: true });
    if (!existing) throw httpError(404, "Заявка не найдена");
    if (existing.status === "done") return { item: existing, effects: [] };
    if (verification !== "powershell-agent" && await storage.hasActiveAdJob(requestId)) throw httpError(409, "Задание AD уже выдано агенту. Дождитесь отчёта, чтобы избежать конфликтующих изменений");
    if (expectedStatus && expectedStatus !== existing.status) throw httpError(409, "Заявка уже изменена");
    const transition = validateStatusTransition(existing.status, "done");
    if (transition) throw httpError(422, transition);
    const error = completionError(existing, report);
    if (error) throw httpError(422, error);
    let employeeId = existing.employeeId || "";
    const employee = employeeId ? await storage.findUserById(employeeId, { forUpdate: true }) : null;
    if (employee && existing.employeeVersion && employee.updatedAt !== existing.employeeVersion) throw httpError(409, "Данные сотрудника изменились после создания заявки. Требуется актуальная заявка или сверка выполнения");
    if (existing.requestType === "onboarding") {
      const errors = referenceErrors(existing, await storage.listDictionaries());
      if (errors.length) throw httpError(409, errors.join(". "));
    }
    if (existing.requestType === "permissions") {
      const errors = referenceErrors({ requestedAccessLevel: existing.requestedAccessLevel }, await storage.listDictionaries());
      errors.push(...await validateSystemsForSubdivision({ ...existing, subdivision: employee?.subdivision }));
      if (errors.length) throw httpError(409, errors.join(". "));
    }
    const executionReport = {
      summary: report.summary.trim(), reference: report.reference.trim(), system: "AD", verification, actor,
      at: new Date().toISOString(), effectApplied: verification === "powershell-agent" ? report.changed === true : !(existing.requestType === "offboarding" && employee?.status === "dismissed")
    };
    const item = await storage.updateRequestStatus(existing.id, "done", "Внешнее выполнение подтверждено отчётом", executionReport.at);
    const effects = await applyCompletedRequestEffects(item);
    if (!employeeId && existing.email) employeeId = (await storage.findUserByEmail(existing.email))?.id || "";
    await storage.saveExecution(item.id, executionReport, employeeId);
    item.executionReport = executionReport;
    item.effectEmployeeId = employeeId;
    await storage.writeAuditEvent({ actor, action: "request.done", entity: item.id, details: { verification, reference: executionReport.reference } });
    return { item, effects };
  });
}

async function handleAdAgent(req, res, pathname) {
  if (!agentAuthorized(req.headers.authorization, AD_AGENT_TOKEN)) throw httpError(401, "Требуется ключ AD-агента");
  if (req.method !== "POST") throw httpError(405, "Только POST");
  if (pathname === "/api/integrations/ad/claim") {
    const result = await storage.withTransaction(async () => {
      await storage.lockBusinessData();
      const token = crypto.randomBytes(32).toString("hex");
      const job = await storage.claimAdJob(token);
      if (!job) return null;
      const item = await storage.findRequestById(job.request_id);
      if (!item || item.status !== "approved") { await storage.finishAdJob(job.id, false, { summary: "Заявка больше не согласована" }); return null; }
      return { id: job.id, requestId: item.id, claimToken: token, ...agentPayload(item) };
    });
    sendJson(res, 200, { job: result });
    return;
  }
  const match = pathname.match(/^\/api\/integrations\/ad\/jobs\/([^/]+)\/result$/);
  if (!match) throw httpError(404, "Маршрут агента не найден");
  const payload = await readBody(req);
  const result = await storage.withTransaction(async () => {
    await storage.lockBusinessData();
    const job = await storage.findAdJob(match[1]);
    if (!job || !safeEqual(job.claim_token, payload.claimToken || "")) throw httpError(403, "Неверное назначение задания");
    if (["succeeded", "failed"].includes(job.status)) return { status: job.status };
    if (payload.success !== true) {
      const summary = String(payload.summary || "Ошибка AD").slice(0, 5000);
      await storage.finishAdJob(job.id, false, { summary });
      await storage.writeAuditEvent({ actor: "ad-agent", action: "ad.failed", entity: job.request_id });
      return { status: "failed" };
    }
    await completeExternalRequest(job.request_id, { summary: payload.summary, reference: payload.reference, changed: payload.changed }, "ad-agent", "powershell-agent", "approved");
    await storage.finishAdJob(job.id, true, { summary: payload.summary, reference: payload.reference });
    return { status: "succeeded" };
  });
  sendJson(res, 200, result);
}

async function handleApi(req, res, pathname) {
  if (req.method === "GET" && pathname === "/api/health") {
    await storage.health();
    sendJson(res, 200, { status: "ok" });
    return;
  }

  if (req.method === "POST" && pathname === "/api/requests") {
    if (!requireRequestAuthor(req, res)) return;
    if (!submissionLimiter.take(`web:${req.session.userId}`)) throw httpError(429, "Превышен лимит заявок. Повторите позже");
    const payload = await readBody(req);
    const { item, errors } = await auditMutation(req, "request.created", "request", () => createRequest(payload, "web"));
    if (item) notifyRequest(item);
    const publicItem = item && (req.session.role === "admin" ? item : { id: item.id, status: item.status, createdAt: item.createdAt });
    sendJson(res, item ? 201 : 422, item ? { item: publicItem } : { errors });
    return;
  }

  if (req.method === "POST" && pathname === "/api/login") {
    if (!loginLimiter.take(requestIp(req))) {
      sendJson(res, 429, { error: "Слишком много попыток входа. Повторите позже" });
      return;
    }
    const payload = await readBody(req);
    const username = String(payload.username || "").trim();
    if (!accountLoginLimiter.take(username.toLowerCase())) throw httpError(429, "Слишком много попыток входа. Повторите позже");
    if (typeof payload.password !== "string" || payload.password.length > PASSWORD_MAX_LENGTH || username.length > 64) {
      throw httpError(401, "Неверный логин или пароль");
    }
    let authenticatedUser = null;
    if (safeEqual(username, ADMIN_USER) && safeEqual(payload.password, ADMIN_PASSWORD)) {
      authenticatedUser = { id: "environment-admin", username: ADMIN_USER, role: "admin" };
    } else {
      const portalUser = await storage.findPortalUserByUsername(username);
      const verified = await verifyPassword(payload.password, portalUser?.passwordSalt || "portal-dummy-salt", portalUser?.passwordHash || "00".repeat(64));
      if (portalUser && verified) {
        authenticatedUser = portalUser;
        if (!portalUser.passwordHash.startsWith("scrypt-v2$")) {
          const credentials = await hashPassword(payload.password);
          authenticatedUser = await storage.upgradePortalPassword(portalUser.id, credentials);
        }
      }
    }
    if (!authenticatedUser) {
      await storage.writeAuditEvent({ actor: "anonymous", action: "login.failed", entity: "session", details: { ip: requestIp(req) } });
      sendJson(res, 401, { error: "Неверный логин или пароль" });
      return;
    }
    accountLoginLimiter.entries.delete(username.toLowerCase());
    for (const [id, session] of sessions) {
      if (Date.now() - session.createdAt >= SESSION_MAX_AGE_MS) sessions.delete(id);
    }
    const userSessions = [...sessions.entries()].filter(([, session]) => session.userId === authenticatedUser.id);
    while (userSessions.length >= 5) sessions.delete(userSessions.shift()[0]);
    if (sessions.size >= 1000) throw httpError(503, "Слишком много активных сеансов");
    const previous = parseCookies(req).session;
    if (previous) sessions.delete(previous);
    const token = crypto.randomBytes(32).toString("hex");
    const csrfToken = crypto.randomBytes(32).toString("hex");
    await storage.writeAuditEvent({ actor: authenticatedUser.id, action: "login.succeeded", entity: "session" });
    sessions.set(token, {
      userId: authenticatedUser.id,
      username: authenticatedUser.username,
      role: authenticatedUser.role,
      userVersion: authenticatedUser.updatedAt,
      csrfToken,
      createdAt: Date.now(),
      lastSeenAt: Date.now()
    });
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Set-Cookie": `session=${encodeURIComponent(token)}; ${cookieFlags(req)}; Max-Age=28800`
    });
    res.end(JSON.stringify({ ok: true, csrfToken, user: { username: authenticatedUser.username, role: authenticatedUser.role } }));
    return;
  }

  if (req.method === "POST" && pathname === "/api/logout") {
    if (!requireSignedIn(req, res)) return;
    await storage.writeAuditEvent({ actor: req.session.userId, action: "logout", entity: "session" });
    const token = parseCookies(req).session;
    if (token) sessions.delete(token);
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Set-Cookie": `session=; ${cookieFlags(req)}; Max-Age=0`
    });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (req.method === "GET" && pathname === "/api/me") {
    const session = req.session;
    sendJson(res, 200, {
      authenticated: Boolean(session),
      csrfToken: session?.csrfToken || null,
      user: session ? { username: session.username, role: session.role } : null
    });
    return;
  }

  if (req.method === "GET" && pathname === "/api/admin/portal-users") {
    if (!requireAdministrator(req, res)) return;
    const users = await storage.listPortalUsers();
    sendJson(res, 200, {
      users: [
        { id: "environment-admin", username: ADMIN_USER, role: "admin", status: "active", source: "environment" },
        ...users.map((user) => ({ ...user, source: "database" }))
      ]
    });
    return;
  }

  if (req.method === "GET" && pathname === "/api/admin/audit-events") {
    if (!requireAdministrator(req, res)) return;
    sendJson(res, 200, { events: await storage.listAuditEvents({ limit: 100 }) });
    return;
  }

  const portalUserMatch = pathname.match(/^\/api\/admin\/portal-users\/([^/]+)$/);
  if (req.method === "PATCH" && portalUserMatch) {
    if (!requireAdministrator(req, res)) return;
    const payload = await readBody(req);
    const user = await storage.withTransaction(async () => {
      await storage.lockPortalUsers();
      const users = await storage.listPortalUsers();
      const existing = users.find((entry) => entry.id === portalUserMatch[1]);
      if (!existing) throw httpError(404, "Пользователь не найден");
      const role = payload.role ?? existing.role;
      const status = payload.status ?? existing.status;
      const telegramUserId = String(payload.telegramUserId ?? existing.telegramUserId ?? "").trim();
      if (!["admin", "viewer", "requester"].includes(role) || !["active", "disabled"].includes(status)) throw httpError(422, "Некорректная роль или статус");
      if (existing.id === req.session.userId && (role !== "admin" || status !== "active")) throw httpError(422, "Нельзя отключить или понизить права собственной учётной записи");
      if (telegramUserId && !/^[1-9]\d{0,19}$/.test(telegramUserId)) throw httpError(422, "Некорректный Telegram user ID");
      if (telegramUserId && users.some((entry) => entry.id !== existing.id && entry.telegramUserId === telegramUserId)) throw httpError(409, "Telegram user ID уже назначен");
      const updated = await storage.updatePortalUser(existing.id, { role, status, telegramUserId });
      await storage.writeAuditEvent({ actor: `${req.session.userId}:${req.session.username}`, action: "portal-user.updated", entity: existing.id, details: { previousRole: existing.role, role, status } });
      return updated;
    });
    for (const [token, session] of sessions) if (session.userId === user.id) sessions.delete(token);
    sendJson(res, 200, { user });
    return;
  }

  if (req.method === "POST" && pathname === "/api/admin/portal-users") {
    if (!requireAdministrator(req, res)) return;
    const payload = await readBody(req);
    const username = String(payload.username || "").trim();
    const password = String(payload.password || "");
    const role = String(payload.role || "viewer");
    const telegramUserId = String(payload.telegramUserId || "").trim();
    const errors = [];
    if (!/^[a-zA-Z0-9._-]{3,64}$/.test(username)) {
      errors.push("Логин должен содержать от 3 до 64 латинских букв, цифр или символов . _ -");
    }
    const passwordError = validateNewPassword(password, username);
    if (passwordError) errors.push(passwordError);
    if (!["admin", "viewer", "requester"].includes(role)) errors.push("Некорректная роль пользователя");
    if (telegramUserId && !/^[1-9]\d{0,19}$/.test(telegramUserId)) errors.push("Некорректный Telegram user ID");
    const existingUsers = await storage.listPortalUsers();
    if (telegramUserId && existingUsers.some((user) => user.telegramUserId === telegramUserId)) errors.push("Telegram user ID уже назначен");
    if (
      username.toLowerCase() === ADMIN_USER.toLowerCase() ||
      existingUsers.some((user) => user.username.toLowerCase() === username.toLowerCase())
    ) {
      errors.push("Пользователь с таким логином уже существует");
    }
    if (errors.length) {
      sendJson(res, 422, { errors });
      return;
    }
    const credentials = await hashPassword(password);
    const user = await auditMutation(req, "portal-user.created", username, () => storage.createPortalUser({
      id: crypto.randomUUID(),
      username,
      role,
      telegramUserId,
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt
    }));
    sendJson(res, 201, { user });
    return;
  }

  if (req.method === "GET" && pathname === "/api/users") {
    if (!requireSignedIn(req, res)) return;
    const users = await storage.listUsers({ includeDismissed: true });
    sendJson(res, 200, { users: users.map(publicUser) });
    return;
  }

  if (req.method === "GET" && pathname === "/api/dictionaries") {
    if (!requireSignedIn(req, res)) return;
    const dictionaries = await listDictionariesWithManagers();
    sendJson(res, 200, { dictionaries: publicDictionaries(dictionaries) });
    return;
  }

  if (req.method === "GET" && pathname === "/api/admin/dictionaries") {
    if (!requirePortalUser(req, res)) return;
    const dictionaries = await listDictionariesWithManagers({ includeArchived: true });
    sendJson(res, 200, { dictionaries, types: dictionaryTypes });
    return;
  }

  if (req.method === "POST" && pathname === "/api/admin/dictionaries") {
    if (!requireAdministrator(req, res)) return;
    const payload = await readBody(req);
    if (!Object.hasOwn(editableDictionaryTypes, payload.type)) {
      sendJson(res, 422, { error: "Руководители редактируются в разделе «Сотрудники»: отметьте сотрудника как руководителя отдела." });
      return;
    }
    const items = await storage.listDictionaryItems({ includeArchived: true });
    const item = normalizeDictionaryItem(payload);
    const errors = validateDictionaryItem(item, items);
    if (errors.length) {
      sendJson(res, 422, { errors });
      return;
    }

    await auditMutation(req, "dictionary.created", item.id, async () => {
      const errors = validateDictionaryItem(item, await storage.listDictionaryItems({ includeArchived: true }));
      if (errors.length) throw httpError(422, errors.join(". "));
      return storage.createDictionaryItem(item);
    });
    sendJson(res, 201, { item });
    return;
  }

  const dictionaryMatch = pathname.match(/^\/api\/admin\/dictionaries\/([^/]+)$/);
  if (dictionaryMatch && req.method === "PATCH") {
    if (!requireAdministrator(req, res)) return;
    if (dictionaryMatch[1].startsWith("employee-manager-")) {
      sendJson(res, 422, { error: "Руководители редактируются в разделе «Сотрудники»: откройте карточку сотрудника и измените признак руководителя." });
      return;
    }
    const payload = await readBody(req);
    const items = await storage.listDictionaryItems({ includeArchived: true });
    const existing = items.find((item) => item.id === dictionaryMatch[1]);
    if (!existing) {
      sendJson(res, 404, { error: "Элемент справочника не найден" });
      return;
    }

    const item = normalizeDictionaryItem(payload, existing);
    const errors = validateDictionaryItem(item, items, item.id);
    if (errors.length) {
      sendJson(res, 422, { errors });
      return;
    }

    await auditMutation(req, "dictionary.updated", item.id, async () => {
      const currentItems = await storage.listDictionaryItems({ includeArchived: true });
      const current = currentItems.find((entry) => entry.id === item.id);
      assertVersion(payload, current);
      if (item.type !== current.type) throw httpError(422, "Нельзя менять тип элемента справочника");
      if (item.value !== current.value) {
        if (currentItems.some((entry) => entry.id !== item.id && entry.type === item.type && entry.value === current.value)) throw httpError(422, "Неоднозначное название: переименование невозможно без разделения связей по идентификаторам");
        const fields = { departments: ["department"], subdivisions: ["subdivision"], positions: ["position"], accessLevels: ["accessLevel", "requestedAccessLevel"], systems: ["systems", "currentSystems", "systemsToAdd", "systemsToRemove"] }[item.type] || [];
        const pending = (await storage.listRequests()).some((request) => !["done", "rejected"].includes(request.status) && fields.some((field) => Array.isArray(request[field]) ? request[field].includes(current.value) : request[field] === current.value));
        if (pending) throw httpError(409, "Сначала завершите открытые заявки, использующие это значение; их снимок данных нельзя менять задним числом");
      }
      const errors = validateDictionaryItem(item, currentItems, item.id);
      if (errors.length) throw httpError(422, errors.join(". "));
      return storage.updateDictionaryItem(item.id, item);
    });
    sendJson(res, 200, { item });
    return;
  }

  if (req.method === "GET" && pathname === "/api/admin/users") {
    if (!requirePortalUser(req, res)) return;
    const users = await storage.listUsers({ includeDismissed: true });
    sendJson(res, 200, { users });
    return;
  }

  if (req.method === "POST" && pathname === "/api/admin/users") {
    if (!requireAdministrator(req, res)) return;
    const payload = await readBody(req);
    const users = await storage.listUsers({ includeDismissed: true });
    const user = normalizeUser(payload);
    const errors = validateUser(user, users);
    if (errors.length) {
      sendJson(res, 422, { errors });
      return;
    }

    await auditMutation(req, "employee.created", user.id, async () => {
      const errors = [...validateUser(user, await storage.listUsers({ includeDismissed: true })), ...await validateEmployeeReferences(user)];
      if (errors.length) throw httpError(422, errors.join(". "));
      return storage.createUser(user);
    });
    sendJson(res, 201, { user });
    return;
  }

  const userMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (userMatch && req.method === "PATCH") {
    if (!requireAdministrator(req, res)) return;
    const payload = await readBody(req);
    const users = await storage.listUsers({ includeDismissed: true });
    const existing = users.find((user) => user.id === userMatch[1]);
    if (!existing) {
      sendJson(res, 404, { error: "Сотрудник не найден" });
      return;
    }

    const user = normalizeUser(payload, existing);
    const errors = validateUser(user, users, user.id, existing);
    if (errors.length) {
      sendJson(res, 422, { errors });
      return;
    }

    await auditMutation(req, "employee.updated", user.id, async () => {
      const current = await storage.findUserById(user.id, { forUpdate: true });
      assertVersion(payload, current);
      if (await storage.employeeHasActiveAdJob(user.id, current.email)) throw httpError(409, "Карточка занята выполняющейся операцией AD");
      const errors = [...validateUser(user, await storage.listUsers({ includeDismissed: true }), user.id, current), ...await validateEmployeeReferences(user, current)];
      if (errors.length) throw httpError(422, errors.join(". "));
      return storage.updateUser(user.id, user);
    });
    sendJson(res, 200, { user });
    return;
  }

  if (req.method === "GET" && pathname === "/api/requests") {
    if (!requirePortalUser(req, res)) return;
    const requests = await storage.listRequests();
    sendJson(res, 200, { requests });
    return;
  }

  const cancelExecution = pathname.match(/^\/api\/requests\/([^/]+)\/execution\/cancel$/);
  if (cancelExecution && req.method === "POST") {
    if (!requireAdministrator(req, res)) return;
    await storage.withTransaction(async () => {
      await storage.lockBusinessData();
      if (!await storage.cancelQueuedAdJob(cancelExecution[1])) throw httpError(409, "Можно отменить только задание, ещё не выданное агенту");
      await storage.writeAuditEvent({ actor: req.session.username, action: "ad.cancelled", entity: cancelExecution[1] });
    });
    sendJson(res, 200, { ok: true });
    return;
  }

  const executeMatch = pathname.match(/^\/api\/requests\/([^/]+)\/execute$/);
  if (executeMatch && req.method === "POST") {
    if (!requireAdministrator(req, res)) return;
    if (!AD_AGENT_TOKEN || AD_AGENT_TOKEN.length < 32) throw httpError(503, "AD-агент не настроен");
    const result = await storage.withTransaction(async () => {
      await storage.lockBusinessData();
      const item = await storage.findRequestById(executeMatch[1], { forUpdate: true });
      if (!item || item.status !== "approved") throw httpError(422, "Сначала согласуйте заявку");
      if (!["onboarding", "offboarding"].includes(item.requestType)) throw httpError(422, "Агент поддерживает создание и удаление. Изменение групп пока выполняется вручную с отчётом");
      const error = completionError(item, { summary: "Проверка доступности выполнения", reference: "preflight" });
      if (error) throw httpError(422, error);
      if (item.employeeId && item.employeeVersion && (await storage.findUserById(item.employeeId))?.updatedAt !== item.employeeVersion) throw httpError(409, "Данные сотрудника изменились. Создайте актуальную заявку");
      if (item.requestType === "onboarding") {
        const employee = await storage.findUserByEmail(item.email);
        if (employee?.status === "active") throw httpError(409, "Сотрудник уже активен");
        const errors = referenceErrors(item, await storage.listDictionaries());
        if (errors.length) throw httpError(409, errors.join(". "));
      }
      const job = await storage.createAdJob(crypto.randomUUID(), item.id);
      await storage.writeAuditEvent({ actor: req.session.username, action: "ad.queued", entity: item.id });
      return job;
    });
    sendJson(res, 202, { job: result });
    return;
  }

  const statusMatch = pathname.match(/^\/api\/requests\/([^/]+)\/status$/);
  if (req.method === "PATCH" && statusMatch) {
    if (!requireAdministrator(req, res)) return;
    const payload = await readBody(req);
    const allowed = ["new", "in_progress", "approved", "rejected", "done"];
    if (!allowed.includes(payload.status)) {
      sendJson(res, 422, { error: "Некорректный статус" });
      return;
    }
    if (payload.status === "done") {
      const result = await completeExternalRequest(statusMatch[1], payload.executionReport, `${req.session.userId}:${req.session.username}`, "administrator-attestation", payload.expectedStatus);
      sendJson(res, 200, result);
      return;
    }

    const { item, effects } = await storage.withTransaction(async () => {
      await storage.lockBusinessData();
      const existing = await storage.findRequestById(statusMatch[1], { forUpdate: true });
      if (!existing) throw httpError(404, "Заявка не найдена");
      if (payload.expectedStatus && payload.expectedStatus !== existing.status) throw httpError(409, "Заявка уже изменена. Обновите список");
      if (existing.status === payload.status) return { item: existing, effects: [] };
      if (await storage.hasActiveAdJob(existing.id)) throw httpError(409, "Статус нельзя менять, пока выполняется задание AD");
      const transitionError = validateStatusTransition(existing.status, payload.status);
      if (transitionError) throw httpError(422, transitionError);
      const item = await storage.updateRequestStatus(existing.id, payload.status, String(payload.note || "").trim(), new Date().toISOString());
      const effects = await applyCompletedRequestEffects(item);
      await storage.writeAuditEvent({ actor: `${req.session.userId}:${req.session.username}`, action: `request.${payload.status}`, entity: item.id, details: { previousStatus: existing.status } });
      return { item, effects };
    });
    sendJson(res, 200, { item, effects });
    return;
  }

  sendJson(res, 404, { error: "API route not found" });
}

const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'"
  );
  try {
    if (!req.headers.host || !/^[a-zA-Z0-9.\-:\[\]]+$/.test(req.headers.host) || !req.url.startsWith("/")) throw httpError(400, "Некорректный HTTP-запрос");
    let url;
    try {
      const origin = new URL(`http://${req.headers.host}`);
      url = new URL(req.url, origin);
    } catch {
      throw httpError(400, "Некорректный адрес запроса");
    }
    if (REQUIRE_HTTPS && !req.socket.encrypted && !(isTrustedProxy(req) && req.headers["x-forwarded-proto"] === "https")) {
      throw httpError(426, "Для доступа требуется HTTPS");
    }
    if (REQUIRE_HTTPS) res.setHeader("Strict-Transport-Security", "max-age=31536000");
    if (url.pathname.startsWith("/api/")) {
      res.setHeader("Cache-Control", "no-store");
      if (!apiLimiter.take(requestIp(req))) throw httpError(429, "Слишком много запросов");
      if (url.pathname.startsWith("/api/integrations/ad/")) { await handleAdAgent(req, res, url.pathname); return; }
      req.session = await getSession(req);
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
        if (!sameOrigin(req)) throw httpError(403, "Запрос с другого сайта запрещён");
        if (url.pathname !== "/api/login") {
          if (!requireSignedIn(req, res)) return;
          if (!safeEqual(req.headers["x-csrf-token"] || "", req.session.csrfToken)) throw httpError(403, "Обновите страницу и повторите действие");
        }
      }
      await handleApi(req, res, url.pathname);
      return;
    }
    await serveStatic(req, res, decodeURIComponent(url.pathname));
  } catch (error) {
    const statusCode = error.statusCode || (error.code === "23505" ? 409 : 500);
    if (statusCode >= 500) console.error("Request failed", { method: req.method, code: error.code || "internal" });
    if (res.writableEnded || res.destroyed) return;
    if (statusCode === 409) { sendJson(res, 409, { error: error.statusCode ? error.message : "Значение уже существует. Обновите список" }); return; }
    sendJson(res, statusCode, { error: error.statusCode ? error.message : "Внутренняя ошибка сервера" });
  }
});
server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.keepAliveTimeout = 5000;
server.maxRequestsPerSocket = 100;
server.on("clientError", (_error, socket) => { if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n"); });

if (IS_PRODUCTION && (UNSAFE_ADMIN_PASSWORDS.has(ADMIN_PASSWORD) || ADMIN_PASSWORD.length < 15 || ADMIN_PASSWORD.length > PASSWORD_MAX_LENGTH)) {
  console.error("");
  console.error("Для production-запуска задайте надежный ADMIN_PASSWORD.");
  console.error("Пример: ADMIN_PASSWORD='long-random-password' docker compose up -d");
  console.error("");
  process.exit(1);
}

storage.init()
  .then(() => {
    server.on("error", (error) => {
      if (error.code === "EADDRINUSE") {
        console.error("");
        console.error(`Порт ${PORT} уже занят. Скорее всего, старая версия сервера еще запущена.`);
        console.error("Остановите старый сервер через Ctrl+C в его терминале или запустите новый на другом порту:");
        console.error("   PORT=3003 ./bin/start");
        console.error("");
        process.exit(1);
      }
      console.error(error);
      process.exit(1);
    });

    server.listen(PORT, HOST, () => {
      console.log(`Portal is running: http://${HOST}:${PORT}`);
      console.log(`Admin login: ${ADMIN_USER}`);
    });
    startTelegramPolling();
    if (TELEGRAM_BOT_TOKEN) setInterval(() => deliverNotifications().catch(() => console.error("Notification queue unavailable")), 10000).unref();
  })
  .catch((error) => {
    if (error.code === "ECONNREFUSED" || error.errors) {
      console.error("");
      console.error("PostgreSQL сейчас недоступен на localhost:5432.");
      console.error("Запустите базу и повторите: ./bin/start");
      console.error("");
      process.exit(1);
    }
    console.error(error);
    process.exit(1);
  });
