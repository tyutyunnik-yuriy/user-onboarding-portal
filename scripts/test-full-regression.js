const assert = require("node:assert/strict");

const baseUrl = process.env.TEST_BASE_URL || "http://127.0.0.1:3014";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(baseUrl).hostname) && new URL(baseUrl).port === "3014", "Tests require isolated localhost:3014");
const adminUser = process.env.TEST_ADMIN_USER || "security-admin";
const adminPassword = process.env.TEST_ADMIN_PASSWORD || "Security-test-password-2026";
let cookie = "";
let csrfToken = "";
let assertions = 0;

async function request(path, options = {}) {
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
  const body = await response.json();
  if (body.csrfToken) csrfToken = body.csrfToken;
  return { status: response.status, body };
}

async function api(path, options = {}) {
  const result = await request(path, options);
  if (result.status >= 400) {
    throw new Error(`${result.status} ${path}: ${result.body.error || result.body.errors?.join(". ") || "Ошибка"}`);
  }
  return result.body;
}

async function expectStatus(path, options, expectedStatus, messagePart = "") {
  const result = await request(path, options);
  assert.equal(result.status, expectedStatus, `${path} должен вернуть ${expectedStatus}`);
  assertions += 1;
  if (messagePart) {
    const message = result.body.error || result.body.errors?.join(". ") || "";
    assert.match(message, new RegExp(messagePart, "i"));
    assertions += 1;
  }
  return result.body;
}

async function post(path, body) {
  return api(path, { method: "POST", body: JSON.stringify(body) });
}

async function patch(path, body) {
  if (path.startsWith("/api/admin/dictionaries/")) body.expectedUpdatedAt = Object.values(await dictionaries()).flat().find((entry) => entry.id === path.split("/").at(-1))?.updatedAt;
  if (path.startsWith("/api/admin/users/")) body.expectedUpdatedAt = (await users()).find((entry) => entry.id === path.split("/").at(-1))?.updatedAt;
  if (body.status === "done") body.executionReport = { summary: "Regression: external operation completed and verified", reference: "test-only-operation" };
  return api(path, { method: "PATCH", body: JSON.stringify(body) });
}

async function setStatus(id, status) {
  return patch(`/api/requests/${id}/status`, { status });
}

async function complete(id) {
  await setStatus(id, "in_progress");
  await setStatus(id, "approved");
  return setStatus(id, "done");
}

async function dictionaries() {
  return (await api("/api/admin/dictionaries")).dictionaries;
}

async function users() {
  return (await api("/api/admin/users")).users;
}

async function requests() {
  return (await api("/api/requests")).requests;
}

function check(value, message) {
  assert.ok(value, message);
  assertions += 1;
}

async function main() {
  await expectStatus("/api/admin/users", {}, 401);
  await expectStatus(
    "/api/login",
    { method: "POST", body: JSON.stringify({ username: adminUser, password: "wrong" }) },
    401,
    "Неверный"
  );
  await post("/api/login", { username: adminUser, password: adminPassword });

  const suffix = Date.now().toString().slice(-8);
  const businessUnit = `Тестовый юнит ${suffix}`;
  const secondBusinessUnit = `Второй юнит ${suffix}`;
  const department = `Тестовый отдел ${suffix}`;
  const position = `Тестовая должность ${suffix}`;
  const system = `Тестовая система ${suffix}`;
  const accessLevel = `Тестовый доступ ${suffix}`;

  const subdivisionItem = (await post("/api/admin/dictionaries", { type: "subdivisions", value: businessUnit })).item;
  await post("/api/admin/dictionaries", { type: "subdivisions", value: secondBusinessUnit });
  const departmentItem = (
    await post("/api/admin/dictionaries", { type: "departments", value: department, subdivisions: [businessUnit, secondBusinessUnit] })
  ).item;
  const positionItem = (await post("/api/admin/dictionaries", { type: "positions", value: position, department })).item;
  const systemItem = (
    await post("/api/admin/dictionaries", { type: "systems", value: system, subdivisions: [businessUnit, secondBusinessUnit] })
  ).item;
  const accessItem = (await post("/api/admin/dictionaries", { type: "accessLevels", value: accessLevel })).item;

  let currentDictionaries = await dictionaries();
  check(currentDictionaries.subdivisions.some((item) => item.value === businessUnit), "Бизнес-юнит должен добавиться");
  check(
    currentDictionaries.departments.some(
      (item) => item.value === department && item.metadata.subdivisions.includes(businessUnit) && item.metadata.subdivisions.includes(secondBusinessUnit)
    ),
    "Отдел должен быть связан с двумя бизнес-юнитами"
  );
  check(
    currentDictionaries.positions.some((item) => item.value === position && item.metadata.department === department),
    "Должность должна быть связана с отделом"
  );
  check(
    currentDictionaries.systems.some((item) => item.value === system && item.metadata.subdivisions.length === 2),
    "Система должна быть доступна в двух бизнес-юнитах"
  );

  await expectStatus(
    "/api/admin/dictionaries",
    { method: "POST", body: JSON.stringify({ type: "subdivisions", value: businessUnit }) },
    422,
    "уже есть"
  );
  await expectStatus(
    "/api/admin/dictionaries",
    { method: "POST", body: JSON.stringify({ type: "positions", value: `Без отдела ${suffix}` }) },
    422,
    "выбрать отдел"
  );

  const renamedAccessLevel = `${accessLevel} обновлён`;
  await patch(`/api/admin/dictionaries/${accessItem.id}`, {
    type: "accessLevels",
    value: renamedAccessLevel,
    status: "active"
  });
  await patch(`/api/admin/dictionaries/${systemItem.id}`, {
    type: "systems",
    value: system,
    subdivisions: [businessUnit, secondBusinessUnit],
    status: "archived"
  });
  currentDictionaries = await dictionaries();
  check(currentDictionaries.accessLevels.some((item) => item.value === renamedAccessLevel), "Элемент справочника должен редактироваться");
  check(currentDictionaries.systems.some((item) => item.id === systemItem.id && item.status === "archived"), "Элемент справочника должен архивироваться");
  await patch(`/api/admin/dictionaries/${systemItem.id}`, {
    type: "systems",
    value: system,
    subdivisions: [businessUnit, secondBusinessUnit],
    status: "active"
  });

  const managerEmail = `manager.${suffix}@example.com`;
  const managerPhone = `+38067${suffix.slice(-7)}`;
  const manager = (
    await post("/api/admin/users", {
      lastName: "Регресс",
      firstName: "Руководитель",
      middleName: "Тестовый",
      email: managerEmail,
      phone: managerPhone,
      department,
      subdivision: businessUnit,
      isDepartmentManager: true,
      managedSubdivisions: [businessUnit, secondBusinessUnit],
      accessLevel: renamedAccessLevel,
      systems: [system],
      status: "active"
    })
  ).user;
  assert.equal(manager.position, "Руководитель отдела");
  assertions += 1;
  assert.deepEqual(manager.managedSubdivisions.sort(), [businessUnit, secondBusinessUnit].sort());
  assertions += 1;

  const manualEmail = `manual.${suffix}@example.com`;
  const manualPhone = `+38068${suffix.slice(-7)}`;
  const manualEmployee = (
    await post("/api/admin/users", {
      lastName: "Ручной",
      firstName: "Сотрудник",
      middleName: "Тестовый",
      email: manualEmail,
      phone: manualPhone,
      department,
      subdivision: businessUnit,
      position,
      manager: manager.fullName,
      accessLevel: renamedAccessLevel,
      systems: [system],
      status: "active"
    })
  ).user;

  await expectStatus(
    "/api/admin/users",
    {
      method: "POST",
      body: JSON.stringify({
        lastName: "Дубль",
        firstName: "Почты",
        email: manualEmail.toUpperCase(),
        phone: `+38069${suffix.slice(-7)}`,
        department,
        subdivision: businessUnit,
        position,
        manager: manager.fullName
      })
    },
    422,
    "такой почтой"
  );
  await expectStatus(
    "/api/admin/users",
    {
      method: "POST",
      body: JSON.stringify({
        lastName: "Дубль",
        firstName: "Телефона",
        email: `phone.duplicate.${suffix}@example.com`,
        phone: manualPhone.replace(/(\d{3})(\d{3})(\d{3})(\d{3})$/, "+$1 ($2) $3-$4"),
        department,
        subdivision: businessUnit,
        position,
        manager: manager.fullName
      })
    },
    422,
    "таким телефоном"
  );

  const editedEmployee = (
    await patch(`/api/admin/users/${manualEmployee.id}`, {
      ...manualEmployee,
      middleName: "Отредактирован",
      status: "dismissed"
    })
  ).user;
  assert.equal(editedEmployee.status, "dismissed");
  assertions += 1;
  const restoredEmployee = (
    await patch(`/api/admin/users/${manualEmployee.id}`, {
      ...editedEmployee,
      status: "active"
    })
  ).user;
  assert.equal(restoredEmployee.status, "active");
  assert.equal(restoredEmployee.middleName, "Отредактирован");
  assertions += 2;

  const onboardEmail = `onboard.${suffix}@example.com`;
  const onboardPhone = `+38066${suffix.slice(-7)}`;
  const onboardingPayload = {
    requestType: "onboarding",
    lastName: "Заявочный",
    firstName: "Сотрудник",
    middleName: "Тестовый",
    email: onboardEmail,
    phone: onboardPhone,
    subdivision: businessUnit,
    department,
    position,
    manager: "Подменённое имя",
    startDate: "2026-10-23",
    accessLevel: renamedAccessLevel,
    systems: [system]
  };
  const onboarding = (await post("/api/requests", onboardingPayload)).item;
  assert.equal(onboarding.managerEmployeeId, manager.id, "Руководитель должен подставиться по юниту и отделу");
  assert.equal(onboarding.manager, manager.fullName);
  assertions += 2;

  await expectStatus(
    "/api/requests",
    { method: "POST", body: JSON.stringify({ ...onboardingPayload, email: `second.${suffix}@example.com` }) },
    422,
    "телефоном уже есть в работе"
  );
  await expectStatus(
    "/api/requests",
    { method: "POST", body: JSON.stringify({ ...onboardingPayload, phone: `+38065${suffix.slice(-7)}` }) },
    422,
    "почтой уже есть в работе"
  );
  await expectStatus(
    "/api/requests",
    {
      method: "POST",
      body: JSON.stringify({ ...onboardingPayload, email: `bad.position.${suffix}@example.com`, phone: `+38064${suffix.slice(-7)}`, position: "Бухгалтер" })
    },
    422,
    "не относится к отделу"
  );
  await expectStatus(
    "/api/requests",
    {
      method: "POST",
      body: JSON.stringify({ ...onboardingPayload, email: `bad.system.${suffix}@example.com`, phone: `+38063${suffix.slice(-7)}`, systems: ["VPN"] })
    },
    422,
    "недоступны системы"
  );
  await expectStatus(
    `/api/requests/${onboarding.id}/status`,
    { method: "PATCH", body: JSON.stringify({ status: "done" }) },
    422,
    "сначала переведите"
  );

  const completedOnboarding = await complete(onboarding.id);
  check(completedOnboarding.effects.includes("Сотрудник добавлен в базу"), "Выполненный приём должен создать сотрудника");
  let currentUsers = await users();
  let onboardedEmployee = currentUsers.find((user) => user.email === onboardEmail);
  check(onboardedEmployee, "Принятый сотрудник должен появиться в справочнике");
  assert.deepEqual(onboardedEmployee.systems, [system]);
  assertions += 1;

  const permissions = (
    await post("/api/requests", {
      requestType: "permissions",
      employeeId: onboardedEmployee.id,
      requestedAccessLevel: "Административный",
      requestedSystems: []
    })
  ).item;
  assert.deepEqual(permissions.systemsToRemove, [system]);
  assertions += 1;
  const completedPermissions = await complete(permissions.id);
  check(completedPermissions.effects.includes("Права сотрудника обновлены"), "Выполненное изменение прав должно обновить сотрудника");
  onboardedEmployee = (await users()).find((user) => user.id === onboardedEmployee.id);
  assert.equal(onboardedEmployee.accessLevel, "Административный");
  assert.deepEqual(onboardedEmployee.systems, []);
  assertions += 2;

  await expectStatus(
    "/api/requests",
    {
      method: "POST",
      body: JSON.stringify({ requestType: "permissions", employeeId: onboardedEmployee.id, requestedAccessLevel: "Административный", requestedSystems: [] })
    },
    422,
    "какие права"
  );
  await expectStatus(
    "/api/requests",
    {
      method: "POST",
      body: JSON.stringify({ requestType: "offboarding", employeeId: onboardedEmployee.id, employeeEmail: manualEmail, terminationDate: "2026-10-23", disableTime: "Немедленно" })
    },
    422,
    "разных сотрудников"
  );

  const offboarding = (
    await post("/api/requests", {
      requestType: "offboarding",
      employeeId: onboardedEmployee.id,
      terminationDate: "2026-10-23",
      disableTime: "В день увольнения в 18:00"
    })
  ).item;
  assert.equal(offboarding.employeeEmail, onboardEmail);
  assert.equal(offboarding.department, department);
  assertions += 2;
  const completedOffboarding = await complete(offboarding.id);
  check(completedOffboarding.effects.includes("Сотрудник отмечен уволенным"), "Выполненное увольнение должно отключить сотрудника");
  onboardedEmployee = (await users()).find((user) => user.id === onboardedEmployee.id);
  assert.equal(onboardedEmployee.status, "dismissed");
  assertions += 1;

  const repeatedOffboarding = await expectStatus(
    "/api/requests",
    {
      method: "POST",
      body: JSON.stringify({ requestType: "offboarding", employeeId: onboardedEmployee.id, terminationDate: "2026-10-23", disableTime: "Немедленно" })
    },
    201
  );
  assert.equal(repeatedOffboarding.item.employeePreviouslyDismissed, true);
  const repeatedDone = await complete(repeatedOffboarding.item.id);
  assert.equal(repeatedDone.item.executionReport.effectApplied, false);
  assertions += 2;

  const restoredAfterOffboarding = (
    await patch(`/api/admin/users/${onboardedEmployee.id}`, { ...onboardedEmployee, status: "active" })
  ).user;
  assert.equal(restoredAfterOffboarding.status, "active");
  assertions += 1;

  const rejected = (await post("/api/requests", { ...onboardingPayload, email: `rejected.${suffix}@example.com`, phone: `+38062${suffix.slice(-7)}` })).item;
  await setStatus(rejected.id, "rejected");
  check(!(await users()).some((user) => user.email === `rejected.${suffix}@example.com`), "Отклонённая заявка не должна создавать сотрудника");

  const allRequests = await requests();
  const testRequests = allRequests.filter((item) => [onboarding.id, permissions.id, offboarding.id, rejected.id].includes(item.id));
  assert.equal(testRequests.length, 4);
  assert.equal(testRequests.filter((item) => item.status === "done").length, 3);
  assert.equal(testRequests.filter((item) => item.status === "rejected").length, 1);
  assert.equal(testRequests.filter((item) => item.requestType === "onboarding" && item.status === "done").length, 1);
  assert.equal(testRequests.filter((item) => item.requestType === "offboarding" && item.status === "done").length, 1);
  assertions += 5;

  console.log("Full regression tests passed");
  console.log(
    JSON.stringify(
      {
        assertions,
        dictionaries: { subdivisions: 2, departments: 1, positions: 1, systems: 1, accessLevels: 1 },
        employees: { managerCreated: true, manualEmployeeEditedAndRestored: true, requestEmployeeRestored: true },
        requests: { onboarding: "done", permissions: "done", offboarding: "done", rejectedOnboarding: "rejected" }
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
