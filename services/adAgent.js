const crypto = require("node:crypto");

function agentAuthorized(header, token) {
  if (!token || token.length < 32 || typeof header !== "string") return false;
  const supplied = Buffer.from(header);
  const expected = Buffer.from(`Bearer ${token}`);
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

function agentPayload(item) {
  if (!["onboarding", "offboarding"].includes(item.requestType)) throw new Error("PowerShell-агент поддерживает только создание и удаление");
  return {
    operation: item.requestType === "onboarding" ? "create" : "delete",
    email: item.email || item.employeeEmail,
    firstName: item.firstName || "", lastName: item.lastName || "",
    displayName: item.fullName || item.employeeName,
    department: item.department, subdivision: item.subdivision
  };
}

module.exports = { agentAuthorized, agentPayload };
