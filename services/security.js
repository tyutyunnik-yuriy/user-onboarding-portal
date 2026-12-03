const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");

const scrypt = promisify(crypto.scrypt);
const PASSWORD_MAX_LENGTH = 128;
let passwordJobs = 0;
const blockedPasswords = new Set([
  "passwordpassword", "password123456789", "123456789012345", "12345678901234567890",
  "qwertyuiopasdfgh", "adminadminadmin", "administrator123", "change-me-before-publication",
  "letmeinletmeinletmein", "welcome123456789", "iloveyouiloveyou", "password12345678", "qwerty1234567890", "123456789abcdef", "changeme123456789", "administrator12345", "admin12345678901", "qwertyuiop123456", "correcthorsebatterystaple"
]);
for (const value of fs.readFileSync(path.join(__dirname, "compromised-passwords.txt"), "utf8").split(/\r?\n/)) if (value) blockedPasswords.add(value.normalize("NFKC").toLowerCase());
if (process.env.PASSWORD_BLOCKLIST_FILE) {
  for (const value of fs.readFileSync(process.env.PASSWORD_BLOCKLIST_FILE, "utf8").split(/\r?\n/)) if (value.trim()) blockedPasswords.add(value.normalize("NFKC").toLowerCase());
}

function validateNewPassword(password, username = "") {
  if (typeof password !== "string" || [...password].length < 15 || password.length > PASSWORD_MAX_LENGTH) {
    return "Пароль должен содержать от 15 до 128 символов";
  }
  const normalized = password.normalize("NFKC").toLowerCase();
  if (blockedPasswords.has(normalized) || /^(.)\1+$/u.test(normalized) || /^(\d{1,10})\1+$/u.test(normalized) || normalized === String(username).toLowerCase()) {
    return "Этот пароль слишком предсказуем. Выберите уникальную парольную фразу";
  }
  return "";
}

async function derivePassword(password, salt, legacy = false) {
  if (typeof password !== "string" || password.length > PASSWORD_MAX_LENGTH) return null;
  if (passwordJobs >= 4) {
    const error = new Error("Сервер занят. Повторите вход позже");
    error.statusCode = 429;
    throw error;
  }
  passwordJobs += 1;
  try {
    return await scrypt(legacy ? password : password.normalize("NFKC"), salt, 64, legacy ? { N: 16384, r: 8, p: 1 } : { N: 16384, r: 8, p: 5, maxmem: 64 * 1024 * 1024 });
  } finally {
    passwordJobs -= 1;
  }
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = await derivePassword(password, salt);
  if (!hash) throw new Error("Некорректный пароль");
  return { salt, hash: `scrypt-v2$${hash.toString("hex")}` };
}

async function verifyPassword(password, salt, expectedHash) {
  const current = String(expectedHash).startsWith("scrypt-v2$");
  const actual = await derivePassword(password, salt, !current);
  const expected = Buffer.from(current ? expectedHash.slice(10) : String(expectedHash), "hex");
  return Boolean(actual && actual.length === expected.length && crypto.timingSafeEqual(actual, expected));
}

class RateLimiter {
  constructor(limit, windowMs, maxEntries = 5000) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.maxEntries = maxEntries;
    this.entries = new Map();
  }

  take(key, now = Date.now()) {
    for (const [id, entry] of this.entries) {
      if (now >= entry.expiresAt) this.entries.delete(id);
    }
    let entry = this.entries.get(key);
    if (!entry) {
      if (this.entries.size >= this.maxEntries) return false;
      entry = { count: 0, expiresAt: now + this.windowMs };
      this.entries.set(key, entry);
    }
    entry.count += 1;
    return entry.count <= this.limit;
  }
}

function sameOrigin(req) {
  if (!req.headers.origin) return true;
  try {
    const origin = new URL(req.headers.origin);
    return ["http:", "https:"].includes(origin.protocol) && origin.host === req.headers.host;
  } catch {
    return false;
  }
}

module.exports = { hashPassword, verifyPassword, RateLimiter, sameOrigin, PASSWORD_MAX_LENGTH, validateNewPassword };
