const assert = require("node:assert/strict");

const baseUrl = process.env.TEST_BASE_URL || "http://127.0.0.1:3014";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(baseUrl).hostname) && new URL(baseUrl).port === "3014", "Tests require isolated localhost:3014");
const adminUser = process.env.TEST_ADMIN_USER || "security-admin";
const adminPassword = process.env.TEST_ADMIN_PASSWORD || "Security-test-password-2026";
let cookie = "";
let csrfToken = "";

async function api(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
      ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
      ...(options.headers || {})
    }
  });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";", 1)[0];
  const result = await response.json();
  if (result.csrfToken) csrfToken = result.csrfToken;
  if (!response.ok) throw new Error(`${response.status} ${path}: ${result.error || result.errors?.join(". ") || "Ошибка"}`);
  return result;
}

function requestMetrics(requests) {
  return {
    total: requests.length,
    new: requests.filter((item) => item.status === "new").length,
    inProgress: requests.filter((item) => item.status === "in_progress").length,
    done: requests.filter((item) => item.status === "done").length
  };
}

function activeEmployees(users) {
  return users.filter((user) => user.status !== "dismissed").length;
}

function completedFor(requests, type, subdivision) {
  return requests.filter(
    (item) => item.requestType === type && item.status === "done" && (item.subdivision || item.department) === subdivision
  ).length;
}

async function requests() {
  return (await api("/api/requests")).requests;
}

async function users() {
  return (await api("/api/admin/users")).users;
}

async function setStatus(id, status) {
  return api(`/api/requests/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status, ...(status === "done" ? { executionReport: { summary: "Regression: external operation completed and verified", reference: "test-workflow" } } : {}) })
  });
}

async function main() {
  await api("/api/login", {
    method: "POST",
    body: JSON.stringify({ username: adminUser, password: adminPassword })
  });

  const baselineRequests = await requests();
  const baselineUsers = await users();
  const baselineMetrics = requestMetrics(baselineRequests);
  const baselineActiveEmployees = activeEmployees(baselineUsers);
  const baselineHiredSales = completedFor(baselineRequests, "onboarding", "Продажи");
  const baselineDismissedSales = completedFor(baselineRequests, "offboarding", "Продажи");
  const unique = Date.now();

  const onboarding = await api("/api/requests", {
    method: "POST",
    body: JSON.stringify({
      requestType: "onboarding",
      lastName: "Интеграционный",
      firstName: "Тест",
      middleName: "Сценарий",
      email: `workflow.${unique}@example.com`,
      phone: `+38 (067) ${String(unique).slice(-3)}-12-34`,
      subdivision: "Продажи",
      department: "Продажи",
      position: "Менеджер",
      manager: "Иванов Петр",
      startDate: "2026-10-23",
      accessLevel: "Базовый",
      systems: ["Корпоративная почта", "CRM"]
    })
  });

  let currentRequests = await requests();
  let metrics = requestMetrics(currentRequests);
  assert.equal(metrics.total, baselineMetrics.total + 1, "Новая заявка должна увеличить общее количество");
  assert.equal(metrics.new, baselineMetrics.new + 1, "Новая заявка должна увеличить плитку «Новые»");

  await setStatus(onboarding.item.id, "in_progress");
  currentRequests = await requests();
  metrics = requestMetrics(currentRequests);
  assert.equal(metrics.new, baselineMetrics.new, "После взятия в работу заявка должна уйти из новых");
  assert.equal(metrics.inProgress, baselineMetrics.inProgress + 1, "Статус «В работе» должен увеличить соответствующую плитку");

  await setStatus(onboarding.item.id, "approved");
  const completedOnboarding = await setStatus(onboarding.item.id, "done");
  assert.ok(completedOnboarding.effects.includes("Сотрудник добавлен в базу"), "Выполненное подключение должно создать сотрудника");
  currentRequests = await requests();
  metrics = requestMetrics(currentRequests);
  assert.equal(metrics.inProgress, baselineMetrics.inProgress, "Выполненная заявка должна уйти из работы");
  assert.equal(metrics.done, baselineMetrics.done + 1, "Выполненное подключение должно увеличить выполненные заявки");
  let currentUsers = await users();
  assert.equal(activeEmployees(currentUsers), baselineActiveEmployees + 1, "Подключение должно увеличить число активных сотрудников");
  assert.equal(completedFor(currentRequests, "onboarding", "Продажи"), baselineHiredSales + 1, "График приёма должен увеличиться для бизнес-юнита");

  const employee = currentUsers.find((user) => user.email === `workflow.${unique}@example.com`);
  assert.ok(employee, "Созданный сотрудник должен находиться в справочнике");

  const offboarding = await api("/api/requests", {
    method: "POST",
    body: JSON.stringify({
      requestType: "offboarding",
      employeeId: employee.id,
      terminationDate: "2026-10-23",
      disableTime: "В день увольнения в 18:00"
    })
  });

  currentRequests = await requests();
  metrics = requestMetrics(currentRequests);
  assert.equal(metrics.total, baselineMetrics.total + 2, "Увольнение должно увеличить общее количество заявок");
  assert.equal(metrics.new, baselineMetrics.new + 1, "Новая заявка на увольнение должна попасть в новые");

  await setStatus(offboarding.item.id, "in_progress");
  await setStatus(offboarding.item.id, "approved");
  const completedOffboarding = await setStatus(offboarding.item.id, "done");
  assert.ok(completedOffboarding.effects.includes("Сотрудник отмечен уволенным"), "Выполненное увольнение должно отключить сотрудника");
  currentRequests = await requests();
  metrics = requestMetrics(currentRequests);
  currentUsers = await users();
  assert.equal(metrics.new, baselineMetrics.new, "Выполненное увольнение должно уйти из новых");
  assert.equal(metrics.done, baselineMetrics.done + 2, "Оба выполненных сценария должны учитываться в выполненных");
  assert.equal(activeEmployees(currentUsers), baselineActiveEmployees, "Увольнение должно вернуть активную численность к исходной");
  assert.equal(completedFor(currentRequests, "offboarding", "Продажи"), baselineDismissedSales + 1, "График увольнений должен увеличиться для бизнес-юнита");

  console.log("Workflow integration tests passed");
  console.log(JSON.stringify({ baselineMetrics, finalMetrics: metrics, baselineActiveEmployees, finalActiveEmployees: activeEmployees(currentUsers) }, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
