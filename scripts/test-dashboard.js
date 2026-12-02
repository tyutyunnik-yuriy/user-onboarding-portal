const assert = require("node:assert/strict");
const { eventDate, summarize } = require("../public/dashboard-model");
const { validateNewPassword } = require("../services/security");

const now = new Date("2026-12-03T12:00:00Z");
const items = [
  { requestType: "onboarding", status: "done", startDate: "2026-12-01", createdAt: "2026-11-01T00:00:00Z", history: [{ status: "done", at: "2026-11-02T00:00:00Z" }] },
  { requestType: "offboarding", status: "done", terminationDate: "2026-12-02", createdAt: "2026-12-01T00:00:00Z", history: [{ status: "done", at: "2026-12-03T00:00:00Z" }] },
  { requestType: "permissions", status: "approved", createdAt: "2026-11-20T12:00:00Z" },
  { requestType: "onboarding", status: "rejected", createdAt: "2026-11-01T00:00:00Z" },
  { requestType: "offboarding", status: "new", createdAt: "2026-12-03T00:00:00Z" },
  { requestType: "permissions", status: "in_progress", createdAt: "invalid" }
];
const result = summarize(items, now);
assert.deepEqual(result.statuses, { new: 1, in_progress: 1, approved: 1, done: 2, rejected: 1 });
assert.deepEqual(result.types, { onboarding: 2, offboarding: 2, permissions: 2 });
assert.equal(result.open, 3);
assert.equal(result.olderThan7Days, 1);
assert.equal(result.oldestDays, 13);
assert.equal(result.medianHours, 36);
assert.equal(eventDate(items[0]).getMonth(), 11);
assert.equal(eventDate(items[0]).getDate(), 1);
assert.equal(eventDate(items[1]).getDate(), 2);
assert.equal(eventDate({ history: [{ status: "done", at: "2026-12-02T12:00:00Z" }] }).toISOString(), "2026-12-02T12:00:00.000Z");
assert.equal(summarize([], now).medianHours, null);
assert.equal(summarize([], now).oldestDays, null);
assert.equal(summarize([{ status: "done", createdAt: "invalid" }], now).medianHours, null);
assert.ok(validateNewPassword("x".repeat(15)));
assert.ok(validateNewPassword("123456789012345"));
assert.ok(validateNewPassword("passwordpassword"));
assert.ok(validateNewPassword("same-user-name-123", "same-user-name-123"));
assert.equal(validateNewPassword("A memorable phrase with spaces"), "");
assert.equal(validateNewPassword("Qr7!m2-z9.V4pL8x"), "");
console.log("Dashboard and password policy: 19 assertions passed");
