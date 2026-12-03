const form = document.querySelector("#requestForm");
const message = document.querySelector("#formMessage");
const typeInputs = [...document.querySelectorAll('input[name="requestType"]')];
const sections = [...document.querySelectorAll("[data-section]")];
const employeeSearchInputs = {
  offboarding: document.querySelector('[data-employee-search-input="offboarding"]'),
  permissions: document.querySelector('[data-employee-search-input="permissions"]')
};
const employeeSearchResults = {
  offboarding: document.querySelector('[data-employee-search-results="offboarding"]'),
  permissions: document.querySelector('[data-employee-search-results="permissions"]')
};
const selectedEmployeeSummaries = {
  offboarding: document.querySelector('[data-selected-employee-summary="offboarding"]'),
  permissions: document.querySelector('[data-selected-employee-summary="permissions"]')
};
const dictionarySelects = [...document.querySelectorAll("[data-dictionary]")];
const dictionaryCheckboxGroups = [...document.querySelectorAll("[data-checkbox-dictionary]")];
const offboardingSystemsGroup = document.querySelector("[data-employee-offboarding-systems]");
const permissionSystemsGroup = document.querySelector("[data-permission-systems]");
const onboardingSystemsFieldset = document.querySelector("#onboardingSystemsFieldset");
const confirmationDialog = document.querySelector("#requestConfirmationDialog");
const confirmationSummary = document.querySelector("#requestConfirmationSummary");
const confirmationMessage = document.querySelector("#requestConfirmationMessage");
const confirmationSubmitButton = document.querySelector("[data-confirmation-submit]");
const confirmationCancelButtons = [...document.querySelectorAll("[data-confirmation-cancel]")];

let employees = [];
let dictionaries = { departments: [], positions: [], subdivisions: [], managers: [], accessLevels: [], systems: [] };
let pendingPayload = null;
let csrfToken = "";
const requestLoginForm = document.querySelector("#requestLoginForm");
const requestWorkspace = document.querySelector("#requestWorkspace");
const requestLoginMessage = document.querySelector("#requestLoginMessage");
const requestAccount = document.querySelector(".request-account");

async function sessionApi(path, options = {}) {
  const mutation = !["GET", "HEAD", "OPTIONS"].includes((options.method || "GET").toUpperCase());
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(mutation && path !== "/api/login" ? { "X-CSRF-Token": csrfToken } : {}), ...options.headers }
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.errors?.map((error) => I18n.error(error)).join(". ") || I18n.error(result.error || "Ошибка запроса"));
  return result;
}

async function showRequestSession(result) {
  csrfToken = result.csrfToken || "";
  const user = result.user;
  const allowed = user && ["admin", "requester"].includes(user.role);
  requestWorkspace.classList.toggle("hidden", !allowed);
  requestLoginForm.classList.toggle("hidden", Boolean(user));
  requestAccount.classList.toggle("hidden", !user);
  document.querySelector("#requestUsername").textContent = user?.username || "";
  requestLoginMessage.textContent = user && !allowed ? I18n.t("Недостаточно прав для подачи заявок. Доступ только для администратора или роли «Подача заявок».") : "";
  if (allowed) {
    await loadEmployees();
    await loadDictionaries();
  }
}

requestLoginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = requestLoginForm.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await showRequestSession(await sessionApi("/api/login", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(requestLoginForm))) }));
    requestLoginForm.reset();
  } catch (error) {
    requestLoginMessage.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#requestLogout").addEventListener("click", async () => {
  try {
    await sessionApi("/api/logout", { method: "POST", body: "{}" });
    window.location.reload();
  } catch (error) {
    requestLoginMessage.textContent = error.message;
  }
});

function initTelegramWebApp() {
  const webApp = window.Telegram?.WebApp;
  if (!webApp) return;
  webApp.ready();
  webApp.expand();
  document.body.classList.add("telegram-webapp");
}

function formatPhone(value) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("380")) digits = digits.slice(3);
  if (digits.startsWith("38")) digits = digits.slice(2);
  if (digits.startsWith("8") && digits.length > 10) digits = digits.slice(1);
  if (digits.startsWith("0")) digits = digits.slice(1);
  digits = digits.slice(0, 9);

  const operator = digits.slice(0, 2);
  const first = digits.slice(2, 5);
  const second = digits.slice(5, 7);
  const third = digits.slice(7, 9);
  let result = "+38";
  if (operator) result += ` (0${operator}`;
  if (operator.length === 2) result += ")";
  if (first) result += ` ${first}`;
  if (second) result += `-${second}`;
  if (third) result += `-${third}`;
  return result;
}

function setupPhoneMasks(scope = document) {
  scope.querySelectorAll("[data-phone-mask]").forEach((input) => {
    input.addEventListener("input", () => {
      input.value = formatPhone(input.value);
    });
    input.addEventListener("blur", () => {
      input.value = formatPhone(input.value);
    });
  });
}

function selectedType() {
  return form.elements.requestType.value;
}

function syncRequestType() {
  const type = selectedType();

  sections.forEach((section) => {
    const active = section.dataset.section === type;
    section.classList.toggle("hidden", !active);
    section.querySelectorAll("input, select, textarea").forEach((field) => {
      if (field.name === "requestType") return;
      field.disabled = !active;
      field.required = field.type !== "checkbox" && active && field.dataset.requiredFor?.split(" ").includes(type);
    });
  });
}

typeInputs.forEach((input) => input.addEventListener("change", syncRequestType));
syncRequestType();
window.lucide?.createIcons();

function fillEmployeeFields(employee) {
  renderSelectedEmployeeSummary("offboarding", employee);
  fillOffboardingSystems(employee);
}

function fillPermissionFields(employee) {
  if (employee?.accessLevel && !form.elements.requestedAccessLevel.value) {
    form.elements.requestedAccessLevel.value = "";
  }
  renderSelectedEmployeeSummary("permissions", employee);
  fillPermissionSystems(employee);
}

function optionHtml(item) {
  const value = typeof item === "string" ? item : item.value;
  return `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`;
}

function setSelectOptions(select, items) {
  const first = select.querySelector("option")?.outerHTML || I18n.html('<option value="">Выберите</option>');
  const current = select.value;
  select.innerHTML = first + items.map(optionHtml).join("");
  if ([...select.options].some((option) => option.value === current)) {
    select.value = current;
  }
}

function mergeManagersFromEmployees() {
  const employeeManagers = employees
    .filter((employee) => employee.isDepartmentManager && employee.status !== "dismissed")
    .map((employee) => ({
      id: `employee-manager-${employee.id}`,
      type: "managers",
      value: employee.fullName,
      metadata: {
        employeeId: employee.id,
        phone: employee.phone || "",
        subdivisions: employee.managedSubdivisions?.length ? employee.managedSubdivisions : [employee.subdivision || employee.department || ""].filter(Boolean),
        subdivision: employee.subdivision || employee.department || "",
        telegramChatId: employee.telegramChatId || ""
      },
      status: "active"
    }));

  const employeeManagerKeys = new Set(employeeManagers.map((item) => String(item.value || "").trim().toLowerCase()));
  const manualManagers = (dictionaries.managers || []).filter((item) => !employeeManagerKeys.has(String(item.value || "").trim().toLowerCase()));
  dictionaries.managers = [...manualManagers, ...employeeManagers];
}

function fillDictionarySelects() {
  dictionarySelects.forEach((select) => {
    if (select.dataset.dictionary === "positions") return;
    setSelectOptions(select, dictionaries[select.dataset.dictionary] || []);
  });
}

function positionsForDepartment(department) {
  const normalizedDepartment = String(department || "").trim().toLowerCase();
  return (dictionaries.positions || []).filter((item) => {
    if (item.status === "archived") return false;
    const positionDepartment = String(item.metadata?.department || "").trim().toLowerCase();
    return !positionDepartment || !normalizedDepartment || positionDepartment === normalizedDepartment;
  });
}

function departmentsForSubdivision(subdivision) {
  const normalizedSubdivision = String(subdivision || "").trim().toLowerCase();
  return (dictionaries.departments || []).filter((item) => {
    if (item.status === "archived") return false;
    const departmentSubdivisions = metadataSubdivisions(item.metadata).map((entry) => entry.toLowerCase());
    return departmentSubdivisions.length === 0 || !normalizedSubdivision || departmentSubdivisions.includes(normalizedSubdivision);
  });
}

function systemsForSubdivision(subdivision) {
  const normalizedSubdivision = String(subdivision || "").trim().toLowerCase();
  return (dictionaries.systems || []).filter((item) => {
    if (item.status === "archived") return false;
    const systemSubdivisions = metadataSubdivisions(item.metadata).map((entry) => entry.toLowerCase());
    return systemSubdivisions.length === 0 || !normalizedSubdivision || systemSubdivisions.includes(normalizedSubdivision);
  });
}

function metadataSubdivisions(metadata = {}) {
  const raw = Array.isArray(metadata.subdivisions)
    ? metadata.subdivisions
    : String(metadata.subdivisions || metadata.subdivision || "")
        .split(",")
        .map((item) => item.trim());
  return raw.map((item) => String(item).trim()).filter(Boolean);
}

function fillDepartmentSelect(selected = form.elements.department.value) {
  const select = form.elements.department;
  const first = I18n.html('<option value="">Выберите отдел</option>');
  const values = departmentsForSubdivision(form.elements.subdivision.value);
  select.innerHTML = first + values.map(optionHtml).join("");
  if ([...select.options].some((option) => option.value === selected)) {
    select.value = selected;
  }
}

function fillPositionSelect(selected = form.elements.position.value) {
  const select = form.elements.position;
  const first = select.querySelector("option")?.outerHTML || I18n.html('<option value="">Выберите должность</option>');
  const values = positionsForDepartment(form.elements.department.value);
  select.innerHTML = first + values.map(optionHtml).join("");
  if ([...select.options].some((option) => option.value === selected)) {
    select.value = selected;
  }
}

function fillOnboardingSystems() {
  const departmentSelected = Boolean(form.elements.department.value);
  onboardingSystemsFieldset.classList.toggle("hidden", !departmentSelected);
  if (!departmentSelected) {
    dictionaryCheckboxGroups.forEach((group) => {
      if (group.dataset.checkboxDictionary === "systems") group.innerHTML = "";
    });
    return;
  }

  const targetSubdivision = form.elements.subdivision.value;
  dictionaryCheckboxGroups.forEach((group) => {
    const items =
      group.dataset.checkboxDictionary === "systems"
        ? systemsForSubdivision(targetSubdivision)
        : dictionaries[group.dataset.checkboxDictionary] || [];
    setCheckboxOptions(group, items);
  });
}

function checkboxHtml(item, name, requiredFor, checked = false) {
  const value = typeof item === "string" ? item : item.value;
  return `
    <label>
      <input type="checkbox" name="${escapeHtml(name)}" value="${escapeHtml(value)}" data-required-for="${escapeHtml(requiredFor)}" ${
        checked ? "checked" : ""
      } />
      ${escapeHtml(value)}
    </label>
  `;
}

function setCheckboxOptions(group, items) {
  const name = group.dataset.checkboxName;
  const requiredFor = group.dataset.requiredFor || "";
  group.innerHTML = items.length
    ? items.map((item) => checkboxHtml(item, name, requiredFor)).join("")
    : I18n.html('<p class="meta">В справочнике пока нет активных значений</p>');
}

function findManagerForDepartment(subdivision, department) {
  const normalizedSubdivision = String(subdivision || "").trim().toLowerCase();
  const normalizedDepartment = String(department || "").trim().toLowerCase();
  if (!normalizedSubdivision || !normalizedDepartment) return null;
  const employeeManagers = employees
    .filter((employee) => employee.isDepartmentManager && employee.status !== "dismissed")
    .map((employee) => ({
      id: `employee-manager-${employee.id}`,
      type: "managers",
      value: employee.fullName,
      metadata: {
        employeeId: employee.id,
        department: employee.department || "",
        subdivisions: employee.managedSubdivisions?.length ? employee.managedSubdivisions : [employee.subdivision || employee.department || ""].filter(Boolean),
        subdivision: employee.subdivision || employee.department || ""
      },
      status: "active"
    }));
  const managers = (dictionaries.managers || []).filter((item) => item.status !== "archived");
  const allManagers = [...employeeManagers, ...managers];
  const managerMatchesBusinessUnit = (item) => {
    const managerSubdivisions = metadataSubdivisions(item.metadata).map((entry) => entry.toLowerCase());
    return (
      managerSubdivisions.includes(normalizedSubdivision) ||
      String(item.metadata?.subdivision || "").trim().toLowerCase() === normalizedSubdivision
    );
  };
  const managerMatchesDepartment = (item) => {
    const employee = employees.find((entry) => entry.id === item.metadata?.employeeId);
    const managerDepartment = String(employee?.department || item.metadata?.department || "").trim().toLowerCase();
    return managerDepartment === normalizedDepartment;
  };

  return allManagers.find((item) => managerMatchesBusinessUnit(item) && managerMatchesDepartment(item)) || null;
}

function syncManagerByDepartment() {
  if (selectedType() !== "onboarding") return;
  const manager = findManagerForDepartment(form.elements.subdivision.value, form.elements.department.value);
  form.elements.manager.value = manager ? manager.value : "";
}

function fillOffboardingSystems(employee) {
  const systems = employee?.systems || [];
  offboardingSystemsGroup.innerHTML = systems.length
    ? I18n.html`
        <p class="meta full-row">Эти сервисы будут переданы администратору как справка для отключения доступов.</p>
        ${systems.map((system) => `<span class="info-chip">${escapeHtml(system)}</span>`).join("")}
      `
    : I18n.html('<p class="meta full-row">Выберите сотрудника, чтобы увидеть его текущие системы</p>');
}

function fillPermissionSystems(employee) {
  const currentSystems = employee?.systems || [];
  const current = new Set(currentSystems);
  const allSystems = systemsForSubdivision(employee?.subdivision || employee?.department || "");
  const allowed = new Set(allSystems.map((item) => item.value));
  const currentOutsideSubdivision = currentSystems
    .filter((value) => !allowed.has(value))
    .map((value) => ({ value, metadata: { subdivision: I18n.t("уже назначено") }, status: "active" }));
  const visibleSystems = [...allSystems, ...currentOutsideSubdivision];

  if (!employee) {
    permissionSystemsGroup.innerHTML = I18n.html('<p class="meta">Выберите сотрудника, чтобы увидеть доступные системы</p>');
    return;
  }

  permissionSystemsGroup.innerHTML = visibleSystems.length
    ? visibleSystems.map((system) => checkboxHtml(system, "requestedSystems", "permissions", current.has(system.value))).join("")
    : I18n.html('<p class="meta">В справочнике систем пока нет активных значений</p>');
}

async function loadDictionaries() {
  try {
    const result = await sessionApi("/api/dictionaries");
    dictionaries = result.dictionaries || dictionaries;
    mergeManagersFromEmployees();
    fillDictionarySelects();
    fillDepartmentSelect();
    fillPositionSelect();
    fillOnboardingSystems();
    syncManagerByDepartment();
    syncRequestType();
  } catch {
    message.textContent = I18n.t("Не удалось загрузить справочники");
  }
}

async function loadEmployees() {
  try {
    const result = await sessionApi("/api/users");
    employees = result.users || [];
    renderEmployeeSearchResults("offboarding");
    renderEmployeeSearchResults("permissions");
    mergeManagersFromEmployees();
    fillDictionarySelects();
    syncManagerByDepartment();
  } catch {
    message.textContent = I18n.t("Не удалось загрузить список сотрудников");
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char];
  });
}

function normalizeSearch(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ё/g, "е");
}

function employeeSearchText(employee) {
  return [
    employee.fullName,
    employee.lastName,
    employee.firstName,
    employee.middleName,
    employee.email,
    employee.phone,
    employee.department,
    employee.subdivision
  ]
    .filter(Boolean)
    .join(" ")
    .concat(" ", String(employee.phone || "").replace(/\D/g, ""))
    .toLowerCase()
    .replace(/ё/g, "е");
}

function employeeSearchRank(employee, tokens) {
  const fields = {
    fullName: normalizeSearch(employee.fullName),
    lastName: normalizeSearch(employee.lastName),
    firstName: normalizeSearch(employee.firstName),
    middleName: normalizeSearch(employee.middleName),
    email: normalizeSearch(employee.email),
    phoneDigits: String(employee.phone || "").replace(/\D/g, ""),
    department: normalizeSearch(employee.department),
    subdivision: normalizeSearch(employee.subdivision)
  };
  const allText = employeeSearchText(employee);

  return tokens.reduce((score, token) => {
    const digits = /^[+\d()-]+$/.test(token) ? token.replace(/\D/g, "") : "";
    if (fields.lastName.startsWith(token)) return score + 1200;
    if (fields.fullName.startsWith(token)) return score + 1100;
    if (fields.fullName.split(/\s+/).some((part) => part.startsWith(token))) return score + 1000;
    if (fields.email.startsWith(token)) return score + 900;
    if (digits && fields.phoneDigits.startsWith(digits)) return score + 850;
    if (fields.email.includes(token)) return score + 650;
    if (fields.department.startsWith(token) || fields.subdivision.startsWith(token)) return score + 450;
    if (allText.includes(token)) return score + 150;
    if (digits && allText.includes(digits)) return score + 120;
    return score;
  }, 0);
}

function employeeSearchLabel(employee) {
  return `${employee.fullName} · ${employee.email || I18n.t("без почты")}`;
}

function renderSelectedEmployeeSummary(kind, employee) {
  const summary = selectedEmployeeSummaries[kind];
  if (!summary) return;
  summary.classList.toggle("hidden", !employee);
  summary.innerHTML = employee
    ? I18n.html`
        <strong>${escapeHtml(employee.fullName)}</strong>
        ${employee.status === "dismissed" ? I18n.html('<span class="employee-warning">Сотрудник ранее уволен. Проверьте необходимость изменения доступов.</span>') : ''}
        ${employee.status === "dismissed" ? I18n.html`<button type="button" class="secondary" data-reuse-dismissed="${escapeHtml(employee.id)}"><i data-lucide="user-round-plus" aria-hidden="true"></i>Использовать для подключения</button>` : ""}
        <span>${escapeHtml(employee.email || I18n.t("почта не указана"))}</span>
        <span>${escapeHtml(employee.department || I18n.t("отдел не указан"))} · ${escapeHtml(employee.subdivision || I18n.t("бизнес-юнит не указан"))}</span>
        <span>Руководитель: ${escapeHtml(employee.manager || I18n.t("не указан"))}</span>
        ${kind === "permissions" ? I18n.html`<span>Текущий доступ: ${escapeHtml(employee.accessLevel || I18n.t("не назначен"))}</span>` : ""}
      `
    : "";
  window.lucide?.createIcons();
}

function renderEmployeeSearchResults(kind) {
  const input = employeeSearchInputs[kind];
  const results = employeeSearchResults[kind];
  if (!input || !results) return;

  const query = normalizeSearch(input.value.trim());
  const selectedId = kind === "offboarding" ? form.elements.employeeId.value : form.elements.permissionEmployeeId.value;
  if (selectedId) {
    results.innerHTML = "";
    return;
  }
  if (!employees.length) {
    results.innerHTML = I18n.html('<p class="meta">Сотрудников в базе пока нет</p>');
    return;
  }
  if (!query) {
    results.innerHTML = I18n.html('<p class="meta">Начните вводить ФИО, почту, отдел или бизнес-юнит</p>');
    return;
  }

  const tokens = query.split(/\s+/).filter(Boolean);
  const matches = employees
    .filter((employee) => {
      const text = employeeSearchText(employee);
      return tokens.every((token) => {
        const digits = /^[+\d()-]+$/.test(token) ? token.replace(/\D/g, "") : "";
        return text.includes(token) || (digits && String(employee.phone || "").replace(/\D/g, "").includes(digits));
      });
    })
    .sort((left, right) => employeeSearchRank(right, tokens) - employeeSearchRank(left, tokens))
    .slice(0, 10);
  results.innerHTML = matches.length
    ? matches
        .map(
          (employee) => `
            <button class="employee-search-result ${employee.id === selectedId ? "active" : ""}" type="button" data-select-employee="${escapeHtml(employee.id)}" data-employee-search-kind="${escapeHtml(kind)}">
              <strong>${escapeHtml(employee.fullName)}</strong>
              ${employee.status === "dismissed" ? I18n.html('<span class="employee-warning">Ранее уволен · данные доступны для выбора</span>') : ''}
              <span>${escapeHtml(employee.email || I18n.t("без почты"))} · ${escapeHtml(employee.department || I18n.t("без отдела"))} · ${escapeHtml(employee.subdivision || I18n.t("без бизнес-юнита"))}${employee.phone ? ` · ${escapeHtml(employee.phone)}` : ""}</span>
            </button>
          `
        )
        .join("")
    : I18n.html('<p class="meta">Ничего не найдено. Уточните ФИО, почту или отдел.</p>');
}

function selectEmployeeForRequest(kind, employee) {
  if (kind === "offboarding") {
    form.elements.employeeId.value = employee?.id || "";
    employeeSearchInputs.offboarding.value = employee ? employeeSearchLabel(employee) : "";
    fillEmployeeFields(employee);
  } else {
    form.elements.permissionEmployeeId.value = employee?.id || "";
    employeeSearchInputs.permissions.value = employee ? employeeSearchLabel(employee) : "";
    fillPermissionFields(employee);
  }
  if (employeeSearchResults[kind]) employeeSearchResults[kind].innerHTML = "";
}

Object.entries(employeeSearchInputs).forEach(([kind, input]) => {
  if (!input) return;
  input.addEventListener("input", () => {
    if (kind === "offboarding") {
      form.elements.employeeId.value = "";
      fillEmployeeFields(null);
    } else {
      form.elements.permissionEmployeeId.value = "";
      fillPermissionFields(null);
    }
    renderEmployeeSearchResults(kind);
  });
  input.addEventListener("focus", () => renderEmployeeSearchResults(kind));
});

Object.values(selectedEmployeeSummaries).forEach((summary) => summary?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-reuse-dismissed]");
  if (!button) return;
  const employee = employees.find((entry) => entry.id === button.dataset.reuseDismissed);
  if (!employee) return;
  form.querySelector('[name="requestType"][value="onboarding"]').checked = true;
  syncRequestType();
  for (const key of ["lastName", "firstName", "middleName", "email", "phone", "subdivision"]) form.elements[key].value = employee[key] || "";
  fillDepartmentSelect(employee.department);
  fillPositionSelect(employee.position);
  form.elements.accessLevel.value = employee.accessLevel || "";
  fillOnboardingSystems();
  syncManagerByDepartment();
  message.textContent = I18n.t("Данные ранее уволенного сотрудника подставлены. Проверьте отдел, руководителя, дату и необходимые доступы.");
  form.querySelectorAll('[name="systems"]').forEach((input) => { input.checked = (employee.systems || []).includes(input.value); });
}));

Object.values(employeeSearchResults).forEach((results) => {
  if (!results) return;
  results.addEventListener("click", (event) => {
    const button = event.target.closest("[data-select-employee]");
    if (!button) return;
    const employee = employees.find((item) => item.id === button.dataset.selectEmployee);
    selectEmployeeForRequest(button.dataset.employeeSearchKind, employee);
  });
});

form.elements.department.addEventListener("change", () => {
  fillPositionSelect("");
  syncManagerByDepartment();
  fillOnboardingSystems();
});

form.elements.subdivision.addEventListener("change", () => {
  fillDepartmentSelect("");
  fillPositionSelect("");
  syncManagerByDepartment();
  fillOnboardingSystems();
});

sessionApi("/api/me").then(showRequestSession).catch((error) => {
  requestLoginMessage.textContent = error.message;
});
fillOffboardingSystems(null);
fillPermissionSystems(null);
setupPhoneMasks();
initTelegramWebApp();

function validateChoiceGroups(payload) {
  if (payload.requestType === "onboarding" && payload.systems.length === 0) {
    return I18n.t("Выберите хотя бы одну необходимую систему");
  }

  if (
    payload.requestType === "permissions" &&
    !payload.permissionsSystemsChanged &&
    !payload.requestedAccessLevel
  ) {
    return I18n.t("Выберите, какие права нужно изменить");
  }

  return "";
}

function buildRequestPayload() {
  const formData = new FormData(form);
  const payload = Object.fromEntries(formData.entries());
  payload.systems = formData.getAll("systems");
  payload.offboardingActions = formData.getAll("offboardingActions");
  payload.systemsToAdd = formData.getAll("systemsToAdd");
  payload.systemsToRemove = formData.getAll("systemsToRemove");
  payload.requestedSystems = formData.getAll("requestedSystems");

  if (payload.requestType === "permissions") {
    const employee = employees.find((item) => item.id === payload.permissionEmployeeId);
    if (!employee) {
      return { error: I18n.t("Выберите сотрудника из найденных результатов") };
    }
    const currentSystems = employee?.systems || [];
    const requestedSystems = payload.requestedSystems || [];
    payload.employeeId = payload.permissionEmployeeId;
    payload.systemsToAdd = requestedSystems.filter((system) => !currentSystems.includes(system));
    payload.systemsToRemove = currentSystems.filter((system) => !requestedSystems.includes(system));
    payload.permissionsSystemsChanged = payload.systemsToAdd.length > 0 || payload.systemsToRemove.length > 0;
  }

  if (payload.requestType === "offboarding") {
    const employee = employees.find((item) => item.id === payload.employeeId);
    if (!employee) {
      return { error: I18n.t("Выберите сотрудника из найденных результатов") };
    }
    payload.offboardingActions = [];
  }

  const choiceError = validateChoiceGroups(payload);
  if (choiceError) {
    return { error: choiceError };
  }

  form.querySelectorAll("[data-mirror-to]:not(:disabled)").forEach((field) => {
    payload[field.dataset.mirrorTo] = field.value;
  });

  return { payload };
}

function confirmationRows(payload) {
  const typeNames = {
    onboarding: I18n.t("Подключение нового пользователя"),
    offboarding: I18n.t("Увольнение и отключение доступов"),
    permissions: I18n.t("Изменение прав сотрудника")
  };
  const rows = [[I18n.t("Тип заявки"), typeNames[payload.requestType]]];
  if (payload.requestType === "onboarding") {
    rows.push(
      [I18n.t("Сотрудник"), [payload.lastName, payload.firstName, payload.middleName].filter(Boolean).join(" ")],
      [I18n.t("Рабочая почта"), payload.email],
      [I18n.t("Телефон"), payload.phone],
      [I18n.t("Бизнес-юнит"), payload.subdivision],
      [I18n.t("Отдел"), payload.department],
      [I18n.t("Должность"), payload.position],
      [I18n.t("Руководитель"), payload.manager],
      [I18n.t("Дата начала работы"), payload.startDate],
      [I18n.t("Уровень доступа"), payload.accessLevel],
      [I18n.t("Системы"), payload.systems.join(", ")]
    );
    if (employees.some((employee) => employee.status === "dismissed" && employee.email?.toLowerCase() === payload.email?.toLowerCase())) rows.push([I18n.t("Предупреждение"), I18n.t("Используются данные ранее уволенного сотрудника")]);
  } else {
    const employee = employees.find((item) => item.id === payload.employeeId);
    rows.push(
      [I18n.t("Сотрудник"), employee?.fullName || "—"],
      [I18n.t("Рабочая почта"), employee?.email || "—"],
      [I18n.t("Бизнес-юнит"), employee?.subdivision || "—"],
      [I18n.t("Отдел"), employee?.department || "—"]
    );
    if (employee?.status === "dismissed") rows.push([I18n.t("Предупреждение"), I18n.t("Сотрудник ранее уволен. Заявка использует сохранённые данные; изменение прав может восстановить доступы.")]);
    if (payload.requestType === "offboarding") {
      rows.push([I18n.t("Дата увольнения"), payload.terminationDate], [I18n.t("Отключение доступов"), I18n.t(payload.disableTime)]);
    } else {
      rows.push(
        [I18n.t("Новый уровень доступа"), payload.requestedAccessLevel || I18n.t("Без изменений")],
        [I18n.t("Добавить системы"), payload.systemsToAdd.join(", ") || I18n.t("Нет")],
        [I18n.t("Удалить системы"), payload.systemsToRemove.join(", ") || I18n.t("Нет")]
      );
    }
  }
  if (payload.comment) rows.push([I18n.t("Комментарий"), payload.comment]);
  return rows;
}

function openConfirmation(payload) {
  const confirmationIcons = {
    onboarding: "user-round-plus",
    offboarding: "user-round-minus",
    permissions: "shield-check"
  };
  pendingPayload = payload;
  confirmationDialog.dataset.requestType = payload.requestType;
  confirmationDialog.querySelector("[data-confirmation-icon]").innerHTML = `<i data-lucide="${confirmationIcons[payload.requestType]}" aria-hidden="true"></i>`;
  confirmationMessage.textContent = "";
  confirmationSummary.innerHTML = confirmationRows(payload)
    .map(([label, value]) => `<div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value || "—")}</strong></div>`)
    .join("");
  confirmationDialog.showModal();
  confirmationSubmitButton.focus();
  window.lucide?.createIcons();
}

function closeConfirmation() {
  if (confirmationSubmitButton.disabled) return;
  pendingPayload = null;
  confirmationMessage.textContent = "";
  confirmationDialog.close();
}

async function submitConfirmedRequest() {
  if (!pendingPayload || confirmationSubmitButton.disabled) return;
  confirmationSubmitButton.disabled = true;
  confirmationCancelButtons.forEach((button) => (button.disabled = true));
  confirmationMessage.textContent = I18n.t("Создаём заявку...");

  let response;
  let result;
  try {
    response = await fetch("/api/requests", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify(pendingPayload)
    });
    result = await response.json();
  } catch {
    confirmationMessage.textContent = I18n.t("Сервер не отвечает. Проверьте, что приложение запущено.");
    confirmationSubmitButton.disabled = false;
    confirmationCancelButtons.forEach((button) => (button.disabled = false));
    return;
  }

  if (!response.ok) {
    confirmationMessage.textContent = result.errors?.map((error) => I18n.error(error)).join(". ") || I18n.error(result.error || "Не удалось отправить заявку");
    confirmationSubmitButton.disabled = false;
    confirmationCancelButtons.forEach((button) => (button.disabled = false));
    return;
  }

  const requestNumber = result.item.id.slice(0, 8);
  pendingPayload = null;
  confirmationDialog.close();
  confirmationSubmitButton.disabled = false;
  confirmationCancelButtons.forEach((button) => (button.disabled = false));
  form.reset();
  fillEmployeeFields(null);
  fillPermissionFields(null);
  renderEmployeeSearchResults("offboarding");
  renderEmployeeSearchResults("permissions");
  fillDepartmentSelect("");
  fillPositionSelect("");
  fillOnboardingSystems();
  syncManagerByDepartment();
  syncRequestType();
  message.textContent = I18n.html`Заявка создана. Номер: ${requestNumber}`;
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  message.textContent = "";
  const { payload, error } = buildRequestPayload();
  if (error) {
    message.textContent = error;
    return;
  }
  openConfirmation(payload);
});

confirmationSubmitButton.addEventListener("click", submitConfirmedRequest);
confirmationCancelButtons.forEach((button) => button.addEventListener("click", closeConfirmation));
confirmationDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeConfirmation();
});
