const statusLabels = {
  new: I18n.t("Новая"),
  in_progress: I18n.t("В работе"),
  approved: I18n.t("Согласована"),
  rejected: I18n.t("Отклонена"),
  done: I18n.t("Выполнена")
};

const typeLabels = {
  onboarding: I18n.t("Подключение"),
  offboarding: I18n.t("Увольнение"),
  permissions: I18n.t("Изменение прав")
};

const requestTypeIcons = {
  onboarding: "user-round-plus",
  offboarding: "user-round-minus",
  permissions: "shield-check"
};

const statusIcons = {
  new: "bell-ring",
  in_progress: "clock-3",
  approved: "badge-check",
  rejected: "circle-x",
  done: "circle-check-big"
};

const departmentManagerPosition = "Руководитель отдела";

const loginForm = document.querySelector("#loginForm");
const loginMessage = document.querySelector("#loginMessage");
const adminArea = document.querySelector("#adminArea");
const logoutButton = document.querySelector("#logoutButton");
const requestList = document.querySelector("#requestList");
const searchInput = document.querySelector("#searchInput");
const typeFilter = document.querySelector("#typeFilter");
const statusFilter = document.querySelector("#statusFilter");
const requestStatusButtons = [...document.querySelectorAll("[data-request-status]")];
const requestStatusCounts = [...document.querySelectorAll("[data-request-status-count]")];
const portalUserForm = document.querySelector("#portalUserForm");
const portalUserMessage = document.querySelector("#portalUserMessage");
const portalUsersList = document.querySelector("#portalUsersList");
const portalRoleDescription = document.querySelector("[data-role-description]");
const requestToastRegion = document.querySelector("#requestToastRegion");
const requestChart = document.querySelector("#requestChart");
const workforceChart = document.querySelector("#workforceChart");
const dashboardPeriodButtons = [...document.querySelectorAll("[data-dashboard-period]")];
const dashboardMetricButtons = [...document.querySelectorAll("[data-dashboard-action]")];
const tabButtons = [...document.querySelectorAll("[data-tab]")];
const tabPanels = [...document.querySelectorAll("[data-tab-panel]")];
const employeeForm = document.querySelector("#employeeForm");
const employeeSubmitButton = document.querySelector("#employeeSubmitButton");
const employeeCancelButton = document.querySelector("#employeeCancelButton");
const employeeMessage = document.querySelector("#employeeMessage");
const employeeList = document.querySelector("#employeeList");
const employeeSearchInput = document.querySelector("#employeeSearchInput");
const employeeStatusFilter = document.querySelector("#employeeStatusFilter");
const employeeStatusButtons = [...document.querySelectorAll("[data-employee-status]")];
const collapseEmployeesButton = document.querySelector("#collapseEmployeesButton");
const employeeFormHome = document.querySelector("#employeeFormHome");
const addEmployeeButton = document.querySelector("#addEmployeeButton");
const employeeDictionarySelects = [...document.querySelectorAll("[data-employee-dictionary]")];
const employeeSystemsGroup = document.querySelector("[data-employee-systems]");
const employeeManagerLabel = document.querySelector("#employeeManagerLabel");
const employeeSubdivisionLabel = document.querySelector("#employeeSubdivisionLabel");
const dictionaryForm = document.querySelector("#dictionaryForm");
const dictionarySubmitButton = document.querySelector("#dictionarySubmitButton");
const dictionaryCancelButton = document.querySelector("#dictionaryCancelButton");
const dictionaryMessage = document.querySelector("#dictionaryMessage");
const dictionaryList = document.querySelector("#dictionaryList");
const dictionaryNavigation = document.querySelector("#dictionaryNavigation");
const dependencyPanel = document.querySelector("#dependencyPanel");
const dictionariesTab = document.querySelector("#dictionariesTab");
const employeesTab = document.querySelector("#employeesTab");
const dictionarySubnav = dictionaryNavigation.closest(".dictionary-subnav");
const dictionaryDependencyMap = document.querySelector("#dictionaryDependencyMap");
const collapseDependenciesButton = document.querySelector("#collapseDependenciesButton");
const dictionaryFormHome = document.querySelector("#dictionaryFormHome");
const dictionaryValueLabel = document.querySelector("#dictionaryValueLabel");
const positionExtraFields = [...document.querySelectorAll(".position-extra")];
const systemExtraFields = [...document.querySelectorAll(".system-extra")];
const departmentExtraFields = [...document.querySelectorAll(".department-extra")];
const systemSubdivisionsGroup = document.querySelector("[data-system-subdivisions]");
const departmentBusinessUnitsGroup = document.querySelector("[data-department-business-units]");
const managerBusinessUnitsGroup = document.querySelector("[data-manager-business-units]");
const managerBusinessUnitsFields = [...document.querySelectorAll(".manager-business-units")];

dictionarySubnav.after(employeesTab);

let requests = [];
let employees = [];
let portalUsers = [];
let currentPortalUser = null;
let csrfToken = "";
let dictionaries = { departments: [], positions: [], subdivisions: [], managers: [], accessLevels: [], systems: [] };
let requestPage = 1;
let expandedRequestId = "";
const requestsPerPage = 10;
let employeePage = 1;
let expandedEmployeeId = "";
let dashboardPeriod = "day";
const requestStatusDrafts = new Map();
let requestPollBusy = false;
let requestPollFailed = false;
let requestPollingTimer = null;
let requestsInitialized = false;
let knownRequestIds = new Set();
const employeesPerPage = 10;
let dictionaryTypes = {
  departments: I18n.t("Отделы"),
  positions: I18n.t("Должности"),
  subdivisions: I18n.t("Бизнес-юниты"),
  managers: I18n.t("Руководители"),
  accessLevels: I18n.t("Уровни доступа"),
  systems: I18n.t("Системы")
};
const dictionaryIcons = {
  departments: "network",
  positions: "briefcase-business",
  subdivisions: "building-2",
  managers: "user-round-cog",
  accessLevels: "key-round",
  systems: "monitor-cog"
};
const dictionaryAddLabels = {
  departments: I18n.t("Добавить отдел"),
  positions: I18n.t("Добавить должность"),
  subdivisions: I18n.t("Добавить бизнес-юнит"),
  managers: I18n.t("Добавить руководителя"),
  accessLevels: I18n.t("Добавить уровень доступа"),
  systems: I18n.t("Добавить систему")
};
const dictionarySaveLabels = {
  departments: I18n.t("Сохранить отдел"),
  positions: I18n.t("Сохранить должность"),
  subdivisions: I18n.t("Сохранить бизнес-юнит"),
  managers: I18n.t("Сохранить руководителя"),
  accessLevels: I18n.t("Сохранить уровень доступа"),
  systems: I18n.t("Сохранить систему")
};
const dictionaryValueLabels = {
  departments: I18n.t("Название отдела *"),
  positions: I18n.t("Название должности *"),
  subdivisions: I18n.t("Название бизнес-юнита *"),
  managers: I18n.t("Руководитель"),
  accessLevels: I18n.t("Название уровня доступа *"),
  systems: I18n.t("Название системы *")
};
let dictionaryView = "directory";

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

function normalizeSearch(value) {
  return String(value || "")
    .replace(/ё/g, "е")
    .toLowerCase();
}

function matchesSearch(text, query) {
  const tokens = normalizeSearch(query).trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = normalizeSearch(text);
  const digits = haystack.replace(/\D/g, "");
  return tokens.every((token) => {
    const tokenDigits = token.replace(/\D/g, "");
    return haystack.includes(token) || (tokenDigits && digits.includes(tokenDigits));
  });
}

async function api(path, options = {}) {
  const mutation = !["GET", "HEAD", "OPTIONS"].includes((options.method || "GET").toUpperCase());
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(mutation && path !== "/api/login" ? { "X-CSRF-Token": csrfToken } : {}),
      ...(options.headers || {})
    }
  });
  const result = await response.json();
  if (!response.ok) {
    const message = result.error || result.errors?.join(". ") || I18n.t("Ошибка");
    if (message === "API route not found") {
      throw new Error(I18n.t("Сервер запущен старой версией. Перезапустите сервер и обновите страницу."));
    }
    throw new Error(result.errors?.map((error) => I18n.error(error)).join(". ") || I18n.error(message));
  }
  return result;
}

async function checkAuth() {
  const result = await api("/api/me");
  csrfToken = result.csrfToken || "";
  if (result.user) await showAdmin(result.user);
}

async function showAdmin(user) {
  if (!["admin", "viewer"].includes(user?.role)) {
    loginMessage.textContent = I18n.t("Эта роль не имеет доступа к порталу. Откройте страницу подачи заявки.");
    logoutButton.classList.remove("hidden");
    return;
  }
  currentPortalUser = user;
  document.body.classList.toggle("viewer-mode", user?.role === "viewer");
  setActiveTab("overview");
  loginForm.classList.add("hidden");
  adminArea.classList.remove("hidden");
  logoutButton.classList.remove("hidden");
  await loadDictionaries();
  await loadRequests();
  await loadEmployees();
  if (user?.role === "admin") await loadPortalUsers();
  startRequestPolling();
}

async function loadPortalUsers() {
  const result = await api("/api/admin/portal-users");
  portalUsers = result.users || [];
  renderPortalUsers();
  try {
    const audit = await api("/api/admin/audit-events");
    const actions = { "login.succeeded": I18n.t("Вход в портал"), "login.failed": I18n.t("Неудачный вход"), logout: I18n.t("Выход"), "request.created": I18n.t("Создана заявка"), "employee.created": I18n.t("Добавлен сотрудник"), "employee.updated": I18n.t("Обновлён сотрудник"), "dictionary.created": I18n.t("Добавлена запись справочника"), "dictionary.updated": I18n.t("Изменён справочник"), "portal-user.created": I18n.t("Создан пользователь"), "portal-user.updated": I18n.t("Изменены права пользователя") };
    document.querySelector("#auditEventsList").innerHTML = (audit.events || []).map((event) => {
      const label = actions[event.action] || (event.action.startsWith("request.") ? I18n.html`Статус заявки: ${statusLabels[event.action.slice(8)] || event.action}` : event.action);
      const actor = event.actor.includes(":") ? event.actor.split(":").slice(1).join(":") : event.actor;
      return `<li><time>${escapeHtml(new Date(event.at).toLocaleString(I18n.locale))}</time><strong>${escapeHtml(label)}</strong><span>${escapeHtml(actor)}</span></li>`;
    }).join("") || I18n.html("<li>Событий пока нет</li>");
  } catch (error) {
    document.querySelector("#auditEventsList").textContent = error.message;
  }
}

function renderPortalUsers() {
  portalUsersList.innerHTML = portalUsers.length
    ? portalUsers
        .map(
          (user) => `
            <article class="portal-user-row">
              <span class="portal-user-icon"><i data-lucide="${user.role === "admin" ? "shield-check" : "eye"}" aria-hidden="true"></i></span>
              <div><strong>${escapeHtml(user.username)}</strong><span>${escapeHtml(portalRoleLabel(user.role))} · ${user.status === "disabled" ? I18n.t("Отключён") : I18n.t("Активен")}</span></div>
              ${user.source === "environment" ? I18n.html('<span class="portal-user-role role-admin">Полный доступ</span>') : I18n.html`<details><summary aria-label="Редактировать ${escapeHtml(user.username)}">Редактировать</summary>
                <form data-portal-edit="${escapeHtml(user.id)}">
                  <label>Права<select name="role">${["viewer", "requester", "admin"].map((role) => `<option value="${role}" ${user.role === role ? "selected" : ""}>${portalRoleLabel(role)}</option>`).join("")}</select></label>
                  <label>Telegram User ID<input name="telegramUserId" inputmode="numeric" pattern="[1-9][0-9]*" value="${escapeHtml(user.telegramUserId || "")}" /></label>
                  <label>Статус<select name="status"><option value="active">Активен</option><option value="disabled" ${user.status === "disabled" ? "selected" : ""}>Отключён</option></select></label>
                  <div class="portal-user-actions">
                    <button type="submit"><i data-lucide="check" aria-hidden="true"></i>Сохранить</button>
                    <button class="secondary" type="button" data-portal-toggle="${escapeHtml(user.id)}"><i data-lucide="${user.status === "disabled" ? "rotate-ccw" : "user-round-x"}" aria-hidden="true"></i>${user.status === "disabled" ? I18n.t("Восстановить") : I18n.t("Отключить")}</button>
                  </div>
                </form>
              </details>`}
              ${user.source === "environment" ? I18n.html('<small>Системная учётная запись</small>') : ""}
            </article>
          `
        )
        .join("")
    : I18n.html('<p class="meta">Дополнительных пользователей пока нет</p>');
  window.lucide?.createIcons();
}

function portalRoleLabel(role) {
  return { admin: I18n.t("Администратор"), requester: I18n.t("Подача заявок"), viewer: I18n.t("Только просмотр") }[role] || I18n.t("Неизвестная роль");
}

async function savePortalUser(editForm, toggle = false) {
  if (!editForm.reportValidity()) return;
  const payload = Object.fromEntries(new FormData(editForm));
  if (toggle) {
    const user = portalUsers.find((item) => String(item.id) === editForm.dataset.portalEdit);
    payload.status = user?.status === "disabled" ? "active" : "disabled";
  }
  try {
    await api(`/api/admin/portal-users/${encodeURIComponent(editForm.dataset.portalEdit)}`, { method: "PATCH", body: JSON.stringify(payload) });
    await loadPortalUsers();
    portalUserMessage.textContent = I18n.t("Пользователь сохранён");
  } catch (error) {
    portalUserMessage.textContent = error.message;
  }
}

portalUsersList.addEventListener("submit", (event) => {
  const editForm = event.target.closest("[data-portal-edit]");
  if (!editForm) return;
  event.preventDefault();
  savePortalUser(editForm);
});
portalUsersList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-portal-toggle]");
  if (button) savePortalUser(button.closest("form"), true);
});

function syncPortalRoleDescription() {
  const admin = portalUserForm.elements.role.value === "admin";
  portalRoleDescription.innerHTML = admin
    ? I18n.html('<i data-lucide="shield-check" aria-hidden="true"></i><span>Полный доступ, включая изменение данных и создание пользователей портала.</span>')
    : portalUserForm.elements.role.value === "requester"
    ? I18n.html('<i data-lucide="file-plus-2" aria-hidden="true"></i><span>Подача заявок без доступа к административному порталу.</span>')
    : I18n.html('<i data-lucide="eye" aria-hidden="true"></i><span>Может просматривать заявки, сотрудников и справочники без права изменения.</span>');
  window.lucide?.createIcons();
}

function requestTitle(item) {
  return item.fullName || item.employeeName || item.employeeEmail || I18n.t("Без имени");
}

function showRequestToast(newRequests) {
  const toast = document.createElement("div");
  toast.className = "request-toast";
  const message =
    newRequests.length === 1
      ? I18n.html`Новая заявка: ${typeLabels[newRequests[0].requestType] || I18n.t("Заявка")} — ${requestTitle(newRequests[0])}`
      : I18n.html`Добавлено новых заявок: ${newRequests.length}`;
  toast.innerHTML = I18n.html`
    <span class="toast-icon"><i data-lucide="bell-ring" aria-hidden="true"></i></span>
    <div><strong>Список обновлён</strong><span>${escapeHtml(message)}</span></div>
    <button type="button" aria-label="Закрыть уведомление"><i data-lucide="x" aria-hidden="true"></i></button>
  `;
  const close = () => toast.remove();
  toast.querySelector("button").addEventListener("click", close);
  requestToastRegion.append(toast);
  window.lucide?.createIcons();
  window.setTimeout(close, 6000);
}

function showStatusToast(title, message, tone = "success") {
  const toast = document.createElement("div");
  toast.className = `request-toast ${tone}`;
  toast.innerHTML = I18n.html`
    <span class="toast-icon"><i data-lucide="${tone === "error" ? "circle-alert" : "circle-check-big"}" aria-hidden="true"></i></span>
    <div><strong>${escapeHtml(title)}</strong><span>${escapeHtml(message)}</span></div>
    <button type="button" aria-label="Закрыть уведомление"><i data-lucide="x" aria-hidden="true"></i></button>
  `;
  const close = () => toast.remove();
  toast.querySelector("button").addEventListener("click", close);
  requestToastRegion.append(toast);
  window.lucide?.createIcons();
  window.setTimeout(close, 6000);
}

function startRequestPolling() {
  if (requestPollingTimer) window.clearInterval(requestPollingTimer);
  requestPollingTimer = window.setInterval(() => {
    if (requestPollBusy || document.hidden) return;
    requestPollBusy = true;
    loadRequests({ notifyNew: true }).then(() => { requestPollFailed = false; }).catch((error) => {
      document.querySelector("#dashboardUpdated").textContent = I18n.t("Нет связи · данные могут быть устаревшими");
      if (!requestPollFailed) showStatusToast(I18n.t("Автообновление недоступно"), error.message, "error");
      requestPollFailed = true;
    }).finally(() => { requestPollBusy = false; });
  }, 5000);
}

function stopRequestPolling() {
  if (requestPollingTimer) window.clearInterval(requestPollingTimer);
  requestPollingTimer = null;
}

async function loadRequests({ notifyNew = false } = {}) {
  const [result, employeeResult] = await Promise.all([api("/api/requests"), api("/api/admin/users")]);
  employees = employeeResult.users;
  const newRequests = requestsInitialized ? result.requests.filter((item) => !knownRequestIds.has(item.id)) : [];
  requests = result.requests;
  knownRequestIds = new Set(requests.map((item) => item.id));
  requestsInitialized = true;
  syncRequestStatusNavigation();
  renderDashboard();
  // Do not replace the controls while an administrator is choosing a status.
  // The fresh data is already stored and will be rendered after save or cancel.
  renderRequests({ preserveEditing: notifyNew });
  if (notifyNew && newRequests.length) showRequestToast(newRequests);
}

function syncRequestStatusNavigation() {
  const selectedStatus = statusFilter.value;
  requestStatusButtons.forEach((button) => {
    const active = button.dataset.requestStatus === selectedStatus;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  requestStatusCounts.forEach((counter) => {
    const status = counter.dataset.requestStatusCount;
    counter.textContent = status === "all" ? requests.length : requests.filter((item) => item.status === status).length;
  });
}

function startOfDay(date) {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  return result;
}

function chartBuckets(period) {
  const now = new Date();
  if (period === "year") {
    return Array.from({ length: 12 }, (_, index) => ({
      start: new Date(now.getFullYear(), index, 1),
      end: new Date(now.getFullYear(), index + 1, 1),
      label: new Date(now.getFullYear(), index, 1).toLocaleDateString(I18n.locale, { month: "short" })
    }));
  }

  if (period === "week") {
    const first = startOfDay(now);
    first.setDate(first.getDate() - 6);
    return Array.from({ length: 7 }, (_, index) => {
      const start = new Date(first);
      start.setDate(first.getDate() + index);
      const end = new Date(start);
      end.setDate(start.getDate() + 1);
      return { start, end, label: start.toLocaleDateString(I18n.locale, { weekday: "short" }) };
    });
  }

  if (period === "month") {
    const first = startOfDay(now);
    first.setDate(first.getDate() - 29);
    return Array.from({ length: 6 }, (_, index) => {
      const start = new Date(first);
      start.setDate(first.getDate() + index * 5);
      const end = new Date(start);
      end.setDate(start.getDate() + 5);
      const last = new Date(end);
      last.setDate(last.getDate() - 1);
      return {
        start,
        end,
        label: `${start.toLocaleDateString(I18n.locale, { day: "2-digit", month: "2-digit" })}-${last.toLocaleDateString(I18n.locale, { day: "2-digit", month: "2-digit" })}`
      };
    });
  }

  const first = startOfDay(now);
  return Array.from({ length: 6 }, (_, index) => {
    const start = new Date(first);
    start.setHours(index * 4);
    const end = new Date(start);
    end.setHours(start.getHours() + 4);
    return { start, end, label: `${String(index * 4).padStart(2, "0")}:00` };
  });
}

function renderDashboard() {
  renderOperationsSummary();
  document.querySelector("#metricTotal").textContent = requests.length;
  document.querySelector("#allTimeHired").textContent = requests.filter(
    (item) => item.requestType === "onboarding" && window.DashboardModel.effectiveEvent(item)
  ).length;
  document.querySelector("#allTimeDismissed").textContent = requests.filter(
    (item) => item.requestType === "offboarding" && window.DashboardModel.effectiveEvent(item)
  ).length;
  document.querySelector("#metricNew").textContent = requests.filter((item) => item.status === "new").length;
  document.querySelector("#metricProgress").textContent = requests.filter((item) => item.status === "in_progress").length;
  document.querySelector("#metricDone").textContent = requests.filter((item) => item.status === "done").length;
  document.querySelector("#metricRejected").textContent = requests.filter((item) => item.status === "rejected").length;
  document.querySelector("#metricEmployees").textContent = employees.filter((employee) => employee.status !== "dismissed").length;

  const buckets = chartBuckets(dashboardPeriod).map((bucket) => {
    const completed = requests.filter((item) => {
      const eventAt = dashboardPeriod === "day" ? window.DashboardModel.completionDate(item) : window.DashboardModel.eventDate(item);
      return window.DashboardModel.effectiveEvent(item) && !Number.isNaN(eventAt.getTime()) && eventAt >= bucket.start && eventAt < bucket.end;
    });
    return {
      ...bucket,
      hired: completed.filter((item) => item.requestType === "onboarding").length,
      dismissed: completed.filter((item) => item.requestType === "offboarding").length
    };
  });
  const maximum = Math.max(1, ...buckets.flatMap((bucket) => [bucket.hired, bucket.dismissed]));
  requestChart.style.gridTemplateColumns = `repeat(${buckets.length}, minmax(0, 1fr))`;
  requestChart.innerHTML = buckets
    .map(
      (bucket) => I18n.html`
        <div class="chart-column" aria-label="${escapeHtml(bucket.label)}: принято ${bucket.hired}, уволено ${bucket.dismissed}">
          <span class="chart-values"><b class="hired">${bucket.hired}</b><b class="dismissed">${bucket.dismissed}</b></span>
          <span class="chart-bar-track grouped">
            <span class="chart-bar hired" data-chart-height="${bucket.hired ? Math.max(4, (bucket.hired / maximum) * 100) : 0}"></span>
            <span class="chart-bar dismissed" data-chart-height="${bucket.dismissed ? Math.max(4, (bucket.dismissed / maximum) * 100) : 0}"></span>
          </span>
          <span class="chart-label">${escapeHtml(bucket.label)}</span>
        </div>
      `
    )
    .join("");
  applyChartDimensions(requestChart);
  const hiredInPeriod = buckets.reduce((sum, bucket) => sum + bucket.hired, 0);
  const dismissedInPeriod = buckets.reduce((sum, bucket) => sum + bucket.dismissed, 0);
  requestChart.setAttribute("aria-label", I18n.html`За выбранный период принято: ${hiredInPeriod}. Уволено: ${dismissedInPeriod}`);
  document.querySelector("#requestChartBasis").textContent = dashboardPeriod === "day" ? I18n.t("Сегодня · по времени подтверждения выполнения") : I18n.t("Выполненные заявки · по дате приёма / увольнения");
  renderWorkforceCharts();
}

function renderOperationsSummary() {
  const summary = window.DashboardModel.summarize(requests);
  const rows = (entries, counts) => entries.map(([key, label]) => `<div class="report-count-row report-${key}"><span>${label}</span><strong>${counts[key]}</strong><span class="report-count-track"><i data-chart-width="${requests.length ? counts[key] / requests.length * 100 : 0}"></i></span></div>`).join("");
  const types = document.querySelector("#requestTypeBreakdown");
  types.innerHTML = rows([["onboarding", I18n.t("Подключение")], ["offboarding", I18n.t("Увольнение")], ["permissions", I18n.t("Изменение прав")]], summary.types);
  const statuses = document.querySelector("#requestStatusBreakdown");
  statuses.innerHTML = rows([["new", I18n.t("Новые")], ["in_progress", I18n.t("В работе")], ["approved", I18n.t("Согласованы")], ["done", I18n.t("Выполнены")], ["rejected", I18n.t("Отклонены")]], summary.statuses);
  applyChartDimensions(types);
  applyChartDimensions(statuses);
  document.querySelector("#requestQueueSummary").innerHTML = [
    [I18n.t("Всего открытых"), summary.open],
    [I18n.t("Выполнены ранее без отчёта"), summary.legacyDone],
    [I18n.t("Открыты 7 дней и дольше"), summary.olderThan7Days],
    [I18n.t("Возраст старейшей"), summary.oldestDays === null ? "—" : I18n.html`${summary.oldestDays} дн.`],
    [I18n.t("Медиана выполнения"), summary.medianHours === null ? "—" : I18n.html`${summary.medianHours.toLocaleString(I18n.locale, { maximumFractionDigits: 1 })} ч`]
  ].map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("");
  document.querySelector("#dashboardUpdated").textContent = I18n.html`Обновлено ${new Date().toLocaleTimeString(I18n.locale, { hour: "2-digit", minute: "2-digit" })}`;
}

function completedByBusinessUnit(requestType) {
  const totals = new Map();
  requests
    .filter((item) => item.requestType === requestType && window.DashboardModel.effectiveEvent(item))
    .forEach((item) => {
      const businessUnit = String(item.subdivision || item.department || I18n.t("Не указан")).trim() || I18n.t("Не указан");
      totals.set(businessUnit, (totals.get(businessUnit) || 0) + 1);
    });
  return [...totals.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label, I18n.locale));
}

function renderWorkforceCharts() {
  const hired = completedByBusinessUnit("onboarding");
  const dismissed = completedByBusinessUnit("offboarding");
  const hiredTotal = hired.reduce((sum, item) => sum + item.count, 0);
  const dismissedTotal = dismissed.reduce((sum, item) => sum + item.count, 0);
  document.querySelector("#hiredTotal").textContent = hiredTotal;
  document.querySelector("#dismissedTotal").textContent = dismissedTotal;

  const hiredMap = new Map(hired.map((item) => [item.label, item.count]));
  const dismissedMap = new Map(dismissed.map((item) => [item.label, item.count]));
  const businessUnits = [...new Set([...hiredMap.keys(), ...dismissedMap.keys()])].sort((left, right) => left.localeCompare(right, I18n.locale));
  if (businessUnits.length === 0) {
    workforceChart.innerHTML = I18n.html('<p class="chart-empty">Подтверждённых выполнений с отчётом пока нет</p>');
    return;
  }

  const maximum = Math.max(1, ...hiredMap.values(), ...dismissedMap.values());
  const organizationMaximum = Math.max(hiredTotal, dismissedTotal, maximum, 1);
  const organizationBalance = hiredTotal - dismissedTotal;
  const organizationRow = I18n.html`
    <div class="comparison-row organization-total">
      <strong class="comparison-label">Вся организация</strong>
      <div class="comparison-bars">
        <div class="comparison-bar-line">
          <span class="comparison-kind">Принято</span>
          <span class="horizontal-chart-track"><span class="horizontal-chart-bar hired" data-chart-width="${hiredTotal ? Math.max(4, (hiredTotal / organizationMaximum) * 100) : 0}"></span></span>
          <strong>${hiredTotal}</strong>
        </div>
        <div class="comparison-bar-line">
          <span class="comparison-kind">Уволено</span>
          <span class="horizontal-chart-track"><span class="horizontal-chart-bar dismissed" data-chart-width="${dismissedTotal ? Math.max(4, (dismissedTotal / organizationMaximum) * 100) : 0}"></span></span>
          <strong>${dismissedTotal}</strong>
        </div>
      </div>
      <span class="balance ${organizationBalance > 0 ? "positive" : organizationBalance < 0 ? "negative" : "neutral"}">${organizationBalance > 0 ? "+" : ""}${organizationBalance}</span>
    </div>
  `;
  const businessUnitRows = businessUnits
    .map((businessUnit) => {
      const hiredCount = hiredMap.get(businessUnit) || 0;
      const dismissedCount = dismissedMap.get(businessUnit) || 0;
      const balance = hiredCount - dismissedCount;
      return I18n.html`
        <div class="comparison-row">
          <strong class="comparison-label" title="${escapeHtml(businessUnit)}">${escapeHtml(businessUnit)}</strong>
          <div class="comparison-bars">
            <div class="comparison-bar-line">
              <span class="comparison-kind">Принято</span>
              <span class="horizontal-chart-track"><span class="horizontal-chart-bar hired" data-chart-width="${hiredCount ? Math.max(4, (hiredCount / maximum) * 100) : 0}"></span></span>
              <strong>${hiredCount}</strong>
            </div>
            <div class="comparison-bar-line">
              <span class="comparison-kind">Уволено</span>
              <span class="horizontal-chart-track"><span class="horizontal-chart-bar dismissed" data-chart-width="${dismissedCount ? Math.max(4, (dismissedCount / maximum) * 100) : 0}"></span></span>
              <strong>${dismissedCount}</strong>
            </div>
          </div>
          <span class="balance ${balance > 0 ? "positive" : balance < 0 ? "negative" : "neutral"}">${balance > 0 ? "+" : ""}${balance}</span>
        </div>
      `;
    })
    .join("");
  workforceChart.innerHTML = organizationRow + businessUnitRows;
  applyChartDimensions(workforceChart);
  workforceChart.setAttribute("aria-label", I18n.html`Принято сотрудников: ${hiredTotal}. Уволено сотрудников: ${dismissedTotal}`);
}

function applyChartDimensions(root) {
  root.querySelectorAll("[data-chart-height], [data-chart-width]").forEach((bar) => {
    const dimension = bar.hasAttribute("data-chart-height") ? "height" : "width";
    const value = Number(dimension === "height" ? bar.dataset.chartHeight : bar.dataset.chartWidth);
    bar.style[dimension] = `${Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0))}%`;
  });
}

function renderRequests({ preserveEditing = false } = {}) {
  const query = searchInput.value;
  const type = typeFilter.value;
  const status = statusFilter.value;
  const filtered = requests.filter((item) => {
    const text = [
      item.fullName,
      item.employeeName,
      item.department,
      item.position,
      item.email,
      item.employeeEmail,
      item.systems?.join(", "),
      item.currentSystems?.join(", "),
      item.offboardingActions?.join(", ")
    ].join(" ");
    return matchesSearch(text, query) && (!type || item.requestType === type) && (!status || item.status === status);
  });

  if (filtered.length === 0) {
    if (preserveEditing && requestList.querySelector(`[data-request-id="${expandedRequestId}"]`)) return;
    requestList.innerHTML = I18n.html('<div class="panel">Заявок пока нет</div>');
    return;
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / requestsPerPage));
  requestPage = Math.min(Math.max(requestPage, 1), totalPages);
  const start = (requestPage - 1) * requestsPerPage;
  const pageItems = filtered.slice(start, start + requestsPerPage);

  const html = `
    <div class="request-compact-list">
      ${pageItems.map(renderCard).join("")}
    </div>
    ${renderRequestPagination(filtered.length, totalPages)}
  `;
  const protectedCard = preserveEditing && requestList.querySelector(`[data-request-id="${expandedRequestId}"]`);
  if (protectedCard) {
    const template = document.createElement("template");
    template.innerHTML = html;
    const live = requestList.querySelector(".request-compact-list");
    for (const child of [...live.children]) if (child !== protectedCard) child.remove();
    let passed = false;
    for (const child of [...template.content.querySelector(".request-compact-list").children]) {
      if (child.dataset.requestId === expandedRequestId) {
        protectedCard.querySelector(".request-summary")?.replaceWith(child.querySelector(".request-summary"));
        protectedCard.querySelector(".details")?.replaceWith(child.querySelector(".details"));
        passed = true;
        continue;
      }
      if (passed) live.append(child); else live.insertBefore(child, protectedCard);
    }
    requestList.querySelector(".pagination")?.replaceWith(template.content.querySelector(".pagination"));
  } else requestList.innerHTML = html;
  window.lucide?.createIcons();
}

async function loadEmployees() {
  const result = await api("/api/admin/users");
  employees = result.users;
  renderDashboard();
  renderEmployees();
  renderDictionaryDependencyMap();
}

async function loadDictionaries() {
  const result = await api("/api/admin/dictionaries");
  dictionaries = result.dictionaries;
  dictionaryTypes = result.types ? Object.fromEntries(Object.entries(result.types).map(([key, label]) => [key, I18n.t(label)])) : dictionaryTypes;
  renderDictionaries();
  renderDictionaryDependencyMap();
  fillEmployeeDictionarySelects();
  fillSubdivisionSelect();
  fillDictionaryDepartmentSelect();
  fillSystemSubdivisionCheckboxes();
  fillBusinessUnitCheckboxes(departmentBusinessUnitsGroup);
  fillManagerBusinessUnitCheckboxes();
}

function fillEmployeeDictionarySelects() {
  employeeDictionarySelects.forEach((select) => {
    if (select.dataset.employeeDictionary === "positions" || select.dataset.employeeDictionary === "departments") return;
    const first = select.querySelector("option")?.outerHTML || I18n.html('<option value="">Выберите</option>');
    const current = select.value;
    const values = dictionaries[select.dataset.employeeDictionary] || [];
    select.innerHTML = first + values.filter((item) => item.status !== "archived").map(optionHtml).join("");
    if ([...select.options].some((option) => option.value === current)) {
      select.value = current;
    }
  });
  fillEmployeeDepartmentSelect();
  fillEmployeePositionSelect();
  fillEmployeeSystemCheckboxes();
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

function fillEmployeePositionSelect(selected = employeeForm.elements.position.value) {
  const select = employeeForm.elements.position;
  const first = select.querySelector("option")?.outerHTML || I18n.html('<option value="">Выберите должность</option>');
  const values = positionsForDepartment(employeeForm.elements.department.value);
  const selectedExists = values.some((item) => item.value === selected);
  const fallbackOption =
    selected && !selectedExists ? `<option value="${escapeHtml(selected)}">${escapeHtml(selected)}</option>` : "";
  select.innerHTML = first + values.map(optionHtml).join("") + fallbackOption;
  if ([...select.options].some((option) => option.value === selected)) {
    select.value = selected;
  }
}

function fillEmployeeDepartmentSelect(selected = employeeForm.elements.department.value) {
  const select = employeeForm.elements.department;
  const first = I18n.html('<option value="">Выберите отдел</option>');
  const values = departmentsForSubdivision(employeeForm.elements.subdivision.value);
  select.innerHTML = first + values.map(optionHtml).join("");
  if ([...select.options].some((option) => option.value === selected)) {
    select.value = selected;
  }
}

function optionHtml(item) {
  return `<option value="${escapeHtml(item.value)}">${escapeHtml(item.value)}</option>`;
}

function fillEmployeeSystemCheckboxes(selected = []) {
  const selectedSet = new Set(selected);
  const systems = systemsForSubdivision(employeeForm.elements.subdivision.value || employeeForm.elements.department.value);
  const existing = new Set(systems.map((item) => item.value));
  const selectedOutsideSubdivision = selected
    .filter((value) => !existing.has(value))
    .map((value) => ({ value, metadata: { subdivision: I18n.t("уже назначено") }, status: "active" }));
  const visibleSystems = [...systems, ...selectedOutsideSubdivision];
  employeeSystemsGroup.innerHTML = visibleSystems.length
    ? visibleSystems
        .map(
          (item) => `
            <label>
              <input type="checkbox" name="systems" value="${escapeHtml(item.value)}" ${
                selectedSet.has(item.value) ? "checked" : ""
              } />
              ${escapeHtml(item.value)}
              ${
                selectedOutsideSubdivision.some((system) => system.value === item.value)
                  ? I18n.html('<span class="meta"> уже назначено вне набора бизнес-юнита</span>')
                  : ""
              }
            </label>
          `
        )
        .join("")
    : I18n.html('<p class="meta">В справочнике систем пока нет активных значений</p>');
}

function fillSubdivisionSelect() {
  const select = dictionaryForm.elements.subdivision;
  if (!select) return;
  const first = I18n.html('<option value="">Выберите бизнес-юнит</option>');
  const current = select.value;
  const values = dictionaries.subdivisions || [];
  select.innerHTML = first + values.filter((item) => item.status !== "archived").map(optionHtml).join("");
  if ([...select.options].some((option) => option.value === current)) {
    select.value = current;
  }
}

function fillSystemSubdivisionCheckboxes(selected = []) {
  const selectedSet = new Set(selected);
  const subdivisions = (dictionaries.subdivisions || []).filter((item) => item.status !== "archived");
  systemSubdivisionsGroup.innerHTML = subdivisions.length
    ? subdivisions
        .map(
          (item) => `
            <label>
              <input type="checkbox" name="subdivisions" value="${escapeHtml(item.value)}" ${
                selectedSet.has(item.value) ? "checked" : ""
              } />
              ${escapeHtml(item.value)}
            </label>
          `
        )
        .join("")
    : I18n.html('<p class="meta">Сначала добавьте бизнес-юниты</p>');
}

function fillBusinessUnitCheckboxes(group, selected = []) {
  const selectedSet = new Set(selected);
  const subdivisions = (dictionaries.subdivisions || []).filter((item) => item.status !== "archived");
  group.innerHTML = subdivisions.length
    ? subdivisions
        .map(
          (item) => `
            <label>
              <input type="checkbox" name="subdivisions" value="${escapeHtml(item.value)}" ${
                selectedSet.has(item.value) ? "checked" : ""
              } />
              ${escapeHtml(item.value)}
            </label>
          `
        )
        .join("")
    : I18n.html('<p class="meta">Сначала добавьте бизнес-юниты</p>');
}

function fillManagerBusinessUnitCheckboxes(selected = []) {
  const ownBusinessUnit = employeeForm.elements.subdivision.value;
  const selectedSet = new Set(selected.filter((value) => value !== ownBusinessUnit));
  const subdivisions = (dictionaries.subdivisions || []).filter(
    (item) => item.status !== "archived" && item.value !== ownBusinessUnit
  );
  managerBusinessUnitsGroup.innerHTML = subdivisions.length
    ? subdivisions
        .map(
          (item) => `
            <label>
              <input type="checkbox" name="subdivisions" value="${escapeHtml(item.value)}" ${
                selectedSet.has(item.value) ? "checked" : ""
              } />
              ${escapeHtml(item.value)}
            </label>
          `
        )
        .join("")
    : I18n.html('<p class="meta">Основной бизнес-юнит уже входит в зону ответственности</p>');
}

function fillDictionaryDepartmentSelect() {
  const select = dictionaryForm.elements.department;
  const first = I18n.html('<option value="">Выберите отдел</option>');
  const current = select.value;
  const values = dictionaries.departments || [];
  select.innerHTML = first + values.filter((item) => item.status !== "archived").map(optionHtml).join("");
  if ([...select.options].some((option) => option.value === current)) {
    select.value = current;
  }
}

function renderEmployees() {
  moveEmployeeFormHome();
  const query = employeeSearchInput.value;
  const status = employeeStatusFilter.value;
  employeeStatusButtons.forEach((button) => {
    const active = button.dataset.employeeStatus === status;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  const filtered = employees.filter((employee) => {
    const text = [
      employee.fullName,
      employee.lastName,
      employee.firstName,
      employee.middleName,
      employee.email,
      employee.phone,
      employee.telegramChatId,
      employee.department,
      employee.subdivision,
      employee.position,
      employee.manager,
      employee.isDepartmentManager ? I18n.t("руководитель отдела") : "",
      employee.accessLevel,
      employee.systems?.join(", ")
    ].join(" ");
    return matchesSearch(text, query) && (!status || employee.status === status);
  });

  if (filtered.length === 0) {
    employeeList.innerHTML = I18n.html('<div class="panel">Сотрудников пока нет</div>');
    return;
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / employeesPerPage));
  employeePage = Math.min(Math.max(employeePage, 1), totalPages);
  const start = (employeePage - 1) * employeesPerPage;
  const pageItems = filtered.slice(start, start + employeesPerPage);

  employeeList.innerHTML = `
    ${renderEmployeeHierarchy(pageItems)}
    ${renderEmployeePagination(filtered.length, totalPages)}
  `;
  window.lucide?.createIcons();
}

function renderEmployeeHierarchy(items) {
  const businessUnits = new Map();
  items.forEach((employee) => {
    const businessUnit = employee.subdivision || I18n.t("Без бизнес-юнита");
    const department = employee.department || I18n.t("Без отдела");
    if (!businessUnits.has(businessUnit)) businessUnits.set(businessUnit, new Map());
    const departments = businessUnits.get(businessUnit);
    if (!departments.has(department)) departments.set(department, []);
    departments.get(department).push(employee);
  });

  return `<div class="employee-hierarchy">
    ${[...businessUnits.entries()]
      .map(
        ([businessUnit, departments]) => I18n.html`
          <details class="employee-business-unit" open>
            <summary class="employee-business-unit-heading">
              <span class="hierarchy-icon"><i data-lucide="building-2" aria-hidden="true"></i></span>
              <div><span>Бизнес-юнит</span><strong>${escapeHtml(businessUnit)}</strong></div>
              <span class="hierarchy-count">${[...departments.values()].flat().length}</span>
              <i class="hierarchy-chevron" data-lucide="chevron-down" aria-hidden="true"></i>
            </summary>
            <div class="employee-departments">
              ${[...departments.entries()]
                .map(
                  ([department, employeesInDepartment]) => `
                    <details class="employee-department" open>
                      <summary class="employee-department-heading">
                        <i data-lucide="network" aria-hidden="true"></i>
                        <strong>${escapeHtml(department)}</strong>
                        <span>${employeesInDepartment.length}</span>
                        <i class="hierarchy-chevron" data-lucide="chevron-down" aria-hidden="true"></i>
                      </summary>
                      <div class="employee-compact-list">
                        ${employeesInDepartment.map(renderEmployeeCard).join("")}
                      </div>
                    </details>
                  `
                )
                .join("")}
            </div>
          </details>
        `
      )
      .join("")}
  </div>`;
}

function moveEmployeeFormHome() {
  if (employeeForm.parentElement !== employeeFormHome) {
    employeeFormHome.append(employeeForm);
  }
  employeeForm.classList.remove("inline-edit");
  document.querySelectorAll(".employee-card.editing").forEach((card) => card.classList.remove("editing"));
}

function moveEmployeeFormToCard(card) {
  if (!card) return;
  card.classList.add("editing");
  card.after(employeeForm);
  employeeForm.classList.add("inline-edit");
  employeeForm.scrollIntoView({ behavior: "smooth", block: "center" });
}

function renderEmployeeCard(employee) {
  const statusLabel = employee.status === "dismissed" ? I18n.t("Отключен") : I18n.t("Активен");
  const statusIcon = employee.status === "dismissed" ? "user-round-x" : "circle-check";
  const expanded = expandedEmployeeId === employee.id;
  return `
    <article class="request-card employee-card compact employee-${employee.status} ${expanded ? "expanded" : ""}">
      <button class="employee-summary" type="button" data-toggle-employee-details="${employee.id}" aria-expanded="${expanded}">
        <div>
          <p class="employee-state"><i data-lucide="${employee.status === "dismissed" ? "user-round-minus" : "user-round-check"}" aria-hidden="true"></i>${statusLabel}</p>
          <span class="employee-name-line">
            <strong>${escapeHtml(employee.fullName)}</strong>
            ${employee.isDepartmentManager ? I18n.html('<span class="manager-badge"><i data-lucide="crown" aria-hidden="true"></i>Руководитель</span>') : ""}
          </span>
          <span class="meta">${escapeHtml(employee.position)} · ${escapeHtml(employee.department)} · ${escapeHtml(employee.subdivision || "—")}</span>
        </div>
        <span class="employee-summary-meta">${escapeHtml(employee.email)}</span>
        <span class="status ${employee.status === "dismissed" ? "rejected" : "approved"}"><i data-lucide="${statusIcon}" aria-hidden="true"></i>${statusLabel}</span>
      </button>
      ${
        expanded
          ? I18n.html`
            <div class="employee-expanded">
              <div class="details">
                ${detail(I18n.t("Телефон"), employee.phone || "—")}
                ${detail("Telegram", employee.telegramChatId || "—")}
                ${detail(I18n.t("Бизнес-юнит"), employee.subdivision || "—")}
                ${detail(I18n.t("Руководитель"), employee.manager)}
                ${detail(I18n.t("Роль"), employee.isDepartmentManager ? I18n.t("Руководитель отдела") : I18n.t("Сотрудник"))}
                ${employee.isDepartmentManager ? detail(I18n.t("Отвечает за бизнес-юниты"), employee.managedSubdivisions?.join(", ") || "—") : ""}
                ${detail(I18n.t("Уровень доступа"), employee.accessLevel || "—")}
                ${detail(I18n.t("Системы"), employee.systems?.join(", ") || "—")}
                ${detail("ID", employee.id)}
              </div>
              <div class="status-controls">
                <button type="button" data-edit-employee="${employee.id}">Редактировать</button>
                <button class="secondary" type="button" data-toggle-employee="${employee.id}">
                  ${employee.status === "dismissed" ? I18n.t("Восстановить сотрудника") : I18n.t("Отключить учетку")}
                </button>
              </div>
            </div>
          `
          : ""
      }
    </article>
  `;
}

function renderEmployeePagination(total, totalPages) {
  const first = (employeePage - 1) * employeesPerPage + 1;
  const last = Math.min(employeePage * employeesPerPage, total);
  return I18n.html`
    <div class="pagination">
      <span class="meta">Показаны ${first}-${last} из ${total}</span>
      <div>
        <button class="secondary" type="button" data-employee-page="${employeePage - 1}" ${employeePage <= 1 ? "disabled" : ""}>
          Назад
        </button>
        <span>${employeePage} / ${totalPages}</span>
        <button class="secondary" type="button" data-employee-page="${employeePage + 1}" ${employeePage >= totalPages ? "disabled" : ""}>
          Вперед
        </button>
      </div>
    </div>
  `;
}

function renderDictionaries() {
  moveDictionaryFormHome();
  const selectedType = dictionaryForm.elements.type.value;
  const selectedLabel = dictionaryTypes[selectedType] || I18n.t("Справочник");
  const isManagerDirectory = selectedType === "managers";
  const items = dictionaries[selectedType] || [];
  const activeCount = items.filter((item) => item.status !== "archived").length;
  const archivedCount = items.length - activeCount;
  const rows =
    items.length === 0
      ? I18n.html('<p class="meta">В этом справочнике пока пусто</p>')
      : items.map((item) => renderDictionaryItem(item)).join("");

  dictionaryNavigation.innerHTML = I18n.html`
    <button class="dictionary-filter" type="button" data-employee-directory>
      <span class="dictionary-filter-icon"><i data-lucide="users" aria-hidden="true"></i></span>
      <strong>Сотрудники</strong>
      <span class="dictionary-filter-count">${employees.length}</span>
    </button>
    ${Object.entries(dictionaryTypes)
      .map(([type, label]) => {
        const total = dictionaries[type]?.length || 0;
        return `
          <button class="dictionary-filter ${dictionaryView === "directory" && type === selectedType ? "active" : ""}" type="button" data-dictionary-type="${type}">
            <span class="dictionary-filter-icon"><i data-lucide="${dictionaryIcons[type]}" aria-hidden="true"></i></span>
            <strong>${escapeHtml(label)}</strong>
            <span class="dictionary-filter-count">${total}</span>
          </button>
        `;
      })
      .join("")}
    <button class="dictionary-filter dependency-filter ${dictionaryView === "dependencies" ? "active" : ""}" type="button" data-dictionary-dependencies>
      <span class="dictionary-filter-icon"><i data-lucide="workflow" aria-hidden="true"></i></span>
      <strong>Зависимости</strong>
      <span class="dictionary-filter-count"><i data-lucide="arrow-right" aria-hidden="true"></i></span>
    </button>
  `;

  const showingDependencies = dictionaryView === "dependencies";
  dependencyPanel.classList.toggle("hidden", !showingDependencies);
  if (showingDependencies) dictionaryFormHome.classList.add("hidden");
  dictionaryList.classList.toggle("hidden", showingDependencies);

  dictionaryList.innerHTML = `
    <section class="panel dictionary-column">
      <div class="dictionary-heading">
        <div>
          <h2>${escapeHtml(selectedLabel)}</h2>
          <p class="meta">${
            isManagerDirectory
              ? I18n.t("Руководители формируются из сотрудников с признаком руководителя отдела.")
              : I18n.html`Активных: ${activeCount} · скрытых: ${archivedCount}. Для редактирования нажмите на строку.`
          }</p>
        </div>
        <button class="dictionary-add-button" type="button" data-add-dictionary="${selectedType}">
          <i data-lucide="circle-plus" aria-hidden="true"></i>${escapeHtml(dictionaryAddLabels[selectedType])}
        </button>
      </div>
      <div class="dictionary-items compact">${rows}</div>
    </section>
  `;
  window.lucide?.createIcons();
}

function dependencyList(items, emptyText) {
  return items.length
    ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
    : `<p class="dependency-empty">${escapeHtml(emptyText)}</p>`;
}

function renderDictionaryDependencyMap() {
  if (!dictionaryDependencyMap) return;
  const businessUnits = (dictionaries.subdivisions || []).filter((item) => item.status !== "archived");
  const activeDepartments = (dictionaries.departments || []).filter((item) => item.status !== "archived");
  const activePositions = (dictionaries.positions || []).filter((item) => item.status !== "archived");
  const activeSystems = (dictionaries.systems || []).filter((item) => item.status !== "archived");
  const activeManagers = employees.filter((employee) => employee.status !== "dismissed" && employee.isDepartmentManager);

  const overview = I18n.html`
    <div class="dependency-overview" aria-label="Схема зависимостей справочников">
      <button type="button" data-open-dictionary="subdivisions" aria-label="Открыть справочник Бизнес-юниты"><i data-lucide="building-2" aria-hidden="true"></i><span><strong>${businessUnits.length}</strong> бизнес-юнитов</span><i class="dependency-open-icon" data-lucide="arrow-up-right" aria-hidden="true"></i></button>
      <i data-lucide="arrow-right" aria-hidden="true"></i>
      <button type="button" data-open-dictionary="departments" aria-label="Открыть справочник Отделы"><i data-lucide="network" aria-hidden="true"></i><span><strong>${activeDepartments.length}</strong> отделов</span><i class="dependency-open-icon" data-lucide="arrow-up-right" aria-hidden="true"></i></button>
      <i data-lucide="arrow-right" aria-hidden="true"></i>
      <button type="button" data-open-dictionary="positions" aria-label="Открыть справочник Должности"><i data-lucide="briefcase-business" aria-hidden="true"></i><span><strong>${activePositions.length}</strong> должностей</span><i class="dependency-open-icon" data-lucide="arrow-up-right" aria-hidden="true"></i></button>
      <button class="dependency-branch" type="button" data-open-dictionary="managers" aria-label="Открыть справочник Руководители"><i data-lucide="user-round-cog" aria-hidden="true"></i><span><strong>${activeManagers.length}</strong> руководителей</span><i class="dependency-open-icon" data-lucide="arrow-up-right" aria-hidden="true"></i></button>
      <button class="dependency-branch" type="button" data-open-dictionary="systems" aria-label="Открыть справочник Системы"><i data-lucide="monitor-cog" aria-hidden="true"></i><span><strong>${activeSystems.length}</strong> систем</span><i class="dependency-open-icon" data-lucide="arrow-up-right" aria-hidden="true"></i></button>
    </div>
  `;

  if (businessUnits.length === 0) {
    dictionaryDependencyMap.innerHTML = I18n.html`${overview}<p class="dependency-empty">Добавьте бизнес-юниты, чтобы построить карту связей.</p>`;
    window.lucide?.createIcons();
    return;
  }

  const units = businessUnits
    .map((businessUnit) => {
      const departments = departmentsForSubdivision(businessUnit.value);
      const systems = systemsForSubdivision(businessUnit.value).map((item) => item.value);
      const managers = activeManagers.filter((manager) => {
        const managed = manager.managedSubdivisions || [];
        return (managed.length ? managed : [manager.subdivision]).includes(businessUnit.value);
      });
      const departmentRows = departments
        .map((department) => {
          const positions = activePositions
            .filter((position) => String(position.metadata?.department || "") === department.value)
            .map((position) => position.value);
          const departmentManagers = managers
            .filter((manager) => manager.department === department.value)
            .map((manager) => manager.fullName);
          return I18n.html`
            <details class="dependency-department">
              <summary>
                <span><i data-lucide="network" aria-hidden="true"></i>${escapeHtml(department.value)}</span>
                <small>${positions.length} должн. · ${departmentManagers.length} рук.</small>
              </summary>
              <div class="dependency-department-details">
                <div><strong>Должности</strong>${dependencyList(positions, I18n.t("Должности не назначены"))}</div>
                <div><strong>Руководители</strong>${dependencyList(departmentManagers, I18n.t("Руководитель не назначен"))}</div>
              </div>
            </details>
          `;
        })
        .join("");

      return I18n.html`
        <details class="dependency-unit">
          <summary>
            <span><i data-lucide="building-2" aria-hidden="true"></i><strong>${escapeHtml(businessUnit.value)}</strong></span>
            <span class="dependency-counts">${departments.length} отделов · ${systems.length} систем · ${managers.length} руководителей</span>
          </summary>
          <div class="dependency-unit-details">
            <div class="dependency-departments">
              <h3>Отделы</h3>
              ${departmentRows || I18n.html('<p class="dependency-empty">Отделы не привязаны</p>')}
            </div>
            <div class="dependency-systems">
              <h3>Системы бизнес-юнита</h3>
              ${dependencyList(systems, I18n.t("Системы не назначены"))}
            </div>
          </div>
        </details>
      `;
    })
    .join("");

  dictionaryDependencyMap.innerHTML = overview + `<div class="dependency-units">${units}</div>`;
  window.lucide?.createIcons();
}

function renderDictionaryItem(item) {
  if (item.type === "managers") {
    return I18n.html`
      <div class="dictionary-item compact-row readonly dictionary-active">
        <div>
          <strong>${escapeHtml(item.value)}</strong>
          <span class="meta">${escapeHtml(item.metadata?.phone || I18n.t("телефон не указан"))} · ${escapeHtml(
            metadataSubdivisions(item.metadata).join(", ") || item.metadata?.subdivision || I18n.t("бизнес-юнит не указан")
          )} · Telegram: ${escapeHtml(item.metadata?.telegramChatId || I18n.t("не указан"))}</span>
        </div>
        <span class="status approved"><i data-lucide="user-round-check" aria-hidden="true"></i>Из сотрудника</span>
      </div>
    `;
  }

  const statusLabel = item.status === "archived" ? I18n.t("Скрыт") : I18n.t("Активен");
  const positionMeta =
    item.type === "positions" ? I18n.html`<span class="meta">Отдел: ${escapeHtml(item.metadata?.department || I18n.t("не указан"))}</span>` : "";
  const departmentMeta =
    item.type === "departments"
      ? I18n.html`<span class="meta">Бизнес-юниты: ${escapeHtml(metadataSubdivisions(item.metadata).join(", ") || I18n.t("для всех"))}</span>`
      : "";
  const systemMeta =
    item.type === "systems"
      ? I18n.html`<span class="meta">Бизнес-юниты: ${escapeHtml(metadataSubdivisions(item.metadata).join(", ") || I18n.t("для всех"))}</span>`
      : "";
  const statusIcon = item.status === "archived" ? "eye-off" : "circle-check";
  return I18n.html`
    <article class="dictionary-item compact-row dictionary-${item.status === "archived" ? "archived" : "active"} ${item.status === "archived" ? "archived" : ""}" data-dictionary-row="${item.id}">
      <div>
        <strong>${escapeHtml(item.value)}</strong>
        ${departmentMeta}
        ${positionMeta}
        ${systemMeta}
      </div>
      <span class="status ${item.status === "archived" ? "rejected" : "approved"}"><i data-lucide="${statusIcon}" aria-hidden="true"></i>${statusLabel}</span>
      <div class="dictionary-actions">
        <button class="secondary" type="button" data-edit-dictionary="${item.id}">Редактировать</button>
      </div>
    </article>
  `;
}

function renderCard(item) {
  const createdAt = new Date(item.createdAt).toLocaleString(I18n.locale);
  const requestType = item.requestType || "onboarding";
  const title = requestType === "onboarding" ? item.fullName : item.employeeName;
  const subtitle =
    requestType === "onboarding"
      ? `${item.email} · ${item.department} · ${createdAt}`
      : `${item.employeeEmail} · ${item.department} · ${createdAt}`;
  const expanded = expandedRequestId === item.id;
  const selectedStatus = requestStatusDrafts.get(item.id) || item.status;

  return `
    <article data-request-id="${item.id}" class="request-card request-compact request-${requestType} ${expanded ? "expanded" : ""}">
      <button class="request-summary" type="button" data-toggle-request-details="${item.id}" aria-expanded="${expanded}">
        <div>
          <p class="request-type"><i data-lucide="${requestTypeIcons[requestType]}" aria-hidden="true"></i>${typeLabels[requestType]}</p>
          <strong>${escapeHtml(title || I18n.t("Без имени"))}</strong>
          <span class="meta">${escapeHtml(subtitle)}</span>
        </div>
        <span class="request-summary-meta">${escapeHtml(item.id.slice(0, 8))}</span>
        <span class="status ${item.status}"><i data-lucide="${statusIcons[item.status]}" aria-hidden="true"></i>${statusLabels[item.status]}</span>
      </button>
      ${
        expanded
          ? I18n.html`
            <div class="request-expanded">
              <div class="details">
                ${renderDetails(item)}
                ${detail(I18n.t("Источник"), item.source)}
                ${detail(I18n.t("Комментарий"), item.comment || "—")}
                ${item.employeePreviouslyDismissed ? detail(I18n.t("Предупреждение"), I18n.t("Сотрудник ранее был уволен")) : ""}
                ${item.adExecution ? detail(I18n.t("Выполнение AD"), `${({ queued: I18n.t("В очереди"), running: I18n.t("Агент выполняет; при потере связи требуется сверка"), succeeded: I18n.t("Успешно"), failed: I18n.t("Ошибка — статус заявки не изменён") })[item.adExecution.status]} · ${item.adExecution.report?.summary || I18n.t("Ожидается отчёт")}`) : ""}
                ${item.executionReport ? detail(I18n.t("Отчёт внешнего выполнения"), `${item.executionReport.summary} · ${item.executionReport.reference} · ${item.executionReport.actor} · ${item.executionReport.verification === "powershell-agent" ? I18n.t("Подтверждено PS-агентом") : I18n.t("Подтверждено администратором вручную")}`) : item.status === "done" ? detail(I18n.t("Отчёт выполнения"), I18n.t("Историческая запись без отчёта внешней системы")) : ""}
              </div>
              <div class="status-controls">
                <select data-status-for="${item.id}" data-expected-status="${item.status}">
                  ${Object.entries(statusLabels)
                    .map(([value, label]) => `<option value="${value}" ${value === selectedStatus ? "selected" : ""}>${label}</option>`)
                    .join("")}
                </select>
                <button type="button" data-save-status="${item.id}">Сохранить статус</button>
                ${item.status === "approved" && ["onboarding", "offboarding"].includes(item.requestType) ? I18n.html`<button type="button" class="secondary" data-execute-ad="${item.id}" ${["queued", "running"].includes(item.adExecution?.status) ? "disabled" : ""}><i data-lucide="server-cog" aria-hidden="true"></i>Выполнить в AD</button>` : ""}
                ${item.adExecution?.status === "queued" ? I18n.html`<button type="button" class="secondary" data-cancel-ad="${item.id}"><i data-lucide="circle-stop" aria-hidden="true"></i>Отменить задание AD</button>` : ""}
              </div>
              ${item.status !== "done" ? I18n.html`<div class="execution-report-fields"><label>Отчёт о выполнении<textarea data-execution-summary="${item.id}" maxlength="5000" placeholder="Какие изменения выполнены во внешней системе"></textarea></label><label>Номер или ссылка на операцию<input data-execution-reference="${item.id}" maxlength="500" /></label></div>` : ""}
            </div>
          `
          : ""
      }
    </article>
  `;
}

function renderRequestPagination(total, totalPages) {
  const first = (requestPage - 1) * requestsPerPage + 1;
  const last = Math.min(requestPage * requestsPerPage, total);
  return I18n.html`
    <div class="pagination">
      <span class="meta">Показаны ${first}-${last} из ${total}</span>
      <div>
        <button class="secondary" type="button" data-request-page="${requestPage - 1}" ${requestPage <= 1 ? "disabled" : ""}>
          Назад
        </button>
        <span>${requestPage} / ${totalPages}</span>
        <button class="secondary" type="button" data-request-page="${requestPage + 1}" ${requestPage >= totalPages ? "disabled" : ""}>
          Вперед
        </button>
      </div>
    </div>
  `;
}

function renderDetails(item) {
  const requestType = item.requestType || "onboarding";
  if (requestType === "offboarding") {
    return [
      detail(I18n.t("Почта"), item.employeeEmail),
      detail(I18n.t("Отдел"), item.department),
      detail(I18n.t("Руководитель"), item.manager),
      detail(I18n.t("Дата увольнения"), item.terminationDate),
      detail(I18n.t("Отключение"), I18n.t(item.disableTime || "")),
      ...(item.handoverTo ? [detail(I18n.t("Передать данные"), item.handoverTo)] : []),
      detail(I18n.t("Текущие системы"), item.currentSystems?.join(", ") || item.offboardingActions?.join(", ") || "—")
    ].join("");
  }

  if (requestType === "permissions") {
    return [
      detail(I18n.t("Почта"), item.employeeEmail),
      detail(I18n.t("Отдел"), item.department),
      detail(I18n.t("Руководитель"), item.manager),
      detail(I18n.t("Текущий доступ"), item.currentAccessLevel || "—"),
      detail(I18n.t("Новый доступ"), item.requestedAccessLevel || I18n.t("Не менять")),
      detail(I18n.t("Сейчас есть"), item.currentSystems?.join(", ") || "—"),
      detail(I18n.t("После изменения"), item.requestedSystems?.join(", ") || "—"),
      detail(I18n.t("Добавить"), item.systemsToAdd?.join(", ") || "—"),
      detail(I18n.t("Убрать"), item.systemsToRemove?.join(", ") || "—")
    ].join("");
  }

  return [
    detail(I18n.t("Телефон"), item.phone),
    detail(I18n.t("Должность"), item.position),
    detail(I18n.t("Руководитель"), item.manager),
    detail(I18n.t("Старт"), item.startDate),
    detail(I18n.t("Доступ"), item.accessLevel),
    detail(I18n.t("Системы"), item.systems?.join(", ") || "—")
  ].join("");
}

function detail(label, value) {
  return `<div><strong>${label}</strong>${escapeHtml(String(value))}</div>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char];
  });
}

function setActiveTab(name) {
  const primaryTab = name === "employees" ? "dictionaries" : name;
  document.querySelector("#adminSectionCaption").textContent = {
    overview: I18n.t("Обзор"), requests: I18n.t("Заявки"), dictionaries: I18n.t("Справочники"), employees: I18n.t("Справочники / Сотрудники"), "portal-users": I18n.t("Система / Пользователи")
  }[name] || I18n.t("Обзор");
  tabButtons.forEach((button) => button.classList.toggle("active", button.dataset.tab === primaryTab));
  tabPanels.forEach((panel) => {
    if (panel === dictionariesTab) {
      panel.classList.toggle("hidden", !["dictionaries", "employees"].includes(name));
    } else if (panel === employeesTab) {
      panel.classList.toggle("hidden", name !== "employees");
    } else {
      panel.classList.toggle("hidden", panel.dataset.tabPanel !== name);
    }
  });

  const showingEmployees = name === "employees";
  if (showingEmployees) {
    dictionaryNavigation.querySelectorAll(".dictionary-filter").forEach((button) => {
      button.classList.toggle("active", button.matches("[data-employee-directory]"));
    });
  } else {
    dictionaryNavigation.querySelector("[data-employee-directory]")?.classList.remove("active");
  }
  if (showingEmployees) {
    dependencyPanel.classList.add("hidden");
    dictionaryFormHome.classList.add("hidden");
    dictionaryList.classList.add("hidden");
  } else if (name === "dictionaries") {
    renderDictionaries();
  }
  window.requestAnimationFrame(positionSubmenuConnector);
}

function positionSubmenuConnector() {
  const parent = document.querySelector(".tabs .tab.active");
  if (!parent || !["requests", "dictionaries"].includes(parent.dataset.tab)) return;
  const submenu = document.querySelector(`#${parent.dataset.tab}Tab .dictionary-subnav`);
  if (!submenu) return;
  const parentBounds = parent.getBoundingClientRect();
  const submenuBounds = submenu.getBoundingClientRect();
  submenu.style.setProperty("--submenu-x", `${parentBounds.left + parentBounds.width / 2 - submenuBounds.left}px`);
}

window.addEventListener("resize", positionSubmenuConnector);

function resetEmployeeForm() {
  moveEmployeeFormHome();
  employeeForm.reset();
  employeeForm.elements.id.value = "";
  fillManagerBusinessUnitCheckboxes();
  syncEmployeeManagerField();
  fillEmployeeSystemCheckboxes();
  employeeSubmitButton.textContent = I18n.t("Добавить сотрудника");
  employeeCancelButton.classList.add("hidden");
  employeeMessage.textContent = "";
  employeeFormHome.classList.add("hidden");
}

function fillEmployeeForm(employee) {
  employeeForm.dataset.expectedUpdatedAt = employee.updatedAt;
  employeeForm.elements.id.value = employee.id;
  employeeForm.elements.lastName.value = employee.lastName || "";
  employeeForm.elements.firstName.value = employee.firstName || "";
  employeeForm.elements.middleName.value = employee.middleName || "";
  employeeForm.elements.email.value = employee.email;
  employeeForm.elements.phone.value = employee.phone || "";
  employeeForm.elements.telegramChatId.value = employee.telegramChatId || "";
  employeeForm.elements.telegramUserId.value = employee.telegramUserId || "";
  employeeForm.elements.subdivision.value = employee.subdivision || employee.department || "";
  fillEmployeeDepartmentSelect(employee.department);
  fillEmployeePositionSelect(employee.position);
  employeeForm.elements.manager.value = employee.manager;
  employeeForm.elements.isDepartmentManager.checked = Boolean(employee.isDepartmentManager);
  fillManagerBusinessUnitCheckboxes(employee.managedSubdivisions || []);
  syncEmployeeManagerField();
  employeeForm.elements.accessLevel.value = employee.accessLevel || "";
  employeeForm.elements.status.value = employee.status;
  fillEmployeeSystemCheckboxes(employee.systems || []);
  employeeSubmitButton.textContent = I18n.t("Сохранить сотрудника");
  employeeCancelButton.classList.remove("hidden");
  employeeMessage.textContent = "";
  employeeFormHome.classList.remove("hidden");
}

function syncManagerBusinessUnits() {
  const selected = new FormData(employeeForm).getAll("subdivisions");
  fillManagerBusinessUnitCheckboxes(selected);
}

function syncEmployeeManagerField() {
  const isDepartmentManager = employeeForm.elements.isDepartmentManager.checked;
  const positionSelect = employeeForm.elements.position;
  employeeForm.elements.manager.required = !isDepartmentManager;
  employeeForm.elements.subdivision.required = true;
  positionSelect.disabled = isDepartmentManager;
  positionSelect.required = !isDepartmentManager;
  if (isDepartmentManager) {
    fillEmployeePositionSelect(departmentManagerPosition);
    positionSelect.value = departmentManagerPosition;
  } else if (positionSelect.value === departmentManagerPosition) {
    positionSelect.value = "";
  }
  managerBusinessUnitsFields.forEach((field) => field.classList.toggle("hidden", !isDepartmentManager));
  employeeManagerLabel.textContent = isDepartmentManager ? I18n.t("Руководитель") : I18n.t("Руководитель *");
  employeeSubdivisionLabel.textContent = isDepartmentManager ? I18n.t("Бизнес-юнит *") : I18n.t("Бизнес-юнит");
  syncManagerBusinessUnits();
}

function moveDictionaryFormHome() {
  if (dictionaryForm.parentElement !== dictionaryFormHome) {
    dictionaryFormHome.append(dictionaryForm);
  }
  dictionaryForm.classList.remove("inline-edit");
  document.querySelectorAll(".dictionary-item.editing").forEach((item) => item.classList.remove("editing"));
}

function moveDictionaryFormToItem(item) {
  if (!item) return;
  item.classList.add("editing");
  item.after(dictionaryForm);
  dictionaryForm.classList.add("inline-edit");
  dictionaryForm.scrollIntoView({ behavior: "smooth", block: "center" });
}

function resetDictionaryForm(options = {}) {
  const selectedType = options.type || dictionaryForm.elements.type.value || "departments";
  moveDictionaryFormHome();
  dictionaryForm.reset();
  dictionaryForm.elements.id.value = "";
  dictionaryForm.elements.type.value = selectedType;
  fillBusinessUnitCheckboxes(departmentBusinessUnitsGroup);
  fillSystemSubdivisionCheckboxes();
  syncDictionaryForm();
  dictionaryCancelButton.classList.add("hidden");
  dictionaryMessage.textContent = "";
  dictionaryFormHome.classList.add("hidden");
}

function allDictionaryItems() {
  return Object.values(dictionaries).flat();
}

function fillDictionaryForm(item) {
  dictionaryForm.dataset.expectedUpdatedAt = item.updatedAt;
  dictionaryForm.elements.id.value = item.id;
  dictionaryForm.elements.type.value = item.type;
  dictionaryForm.elements.value.value = item.value;
  dictionaryForm.elements.department.value = item.metadata?.department || "";
  fillBusinessUnitCheckboxes(departmentBusinessUnitsGroup, metadataSubdivisions(item.metadata));
  fillSystemSubdivisionCheckboxes(metadataSubdivisions(item.metadata));
  dictionaryForm.elements.status.value = item.status;
  syncDictionaryForm({ render: false });
  dictionaryCancelButton.classList.remove("hidden");
  dictionaryMessage.textContent = "";
  dictionaryFormHome.classList.remove("hidden");
  renderDictionaries();
  moveDictionaryFormToItem(document.querySelector(`[data-dictionary-row="${item.id}"]`));
}

function syncDictionaryForm(options = {}) {
  const shouldRender = options.render !== false;
  const isManager = dictionaryForm.elements.type.value === "managers";
  const isPosition = dictionaryForm.elements.type.value === "positions";
  const isSystem = dictionaryForm.elements.type.value === "systems";
  const isDepartment = dictionaryForm.elements.type.value === "departments";
  dictionaryValueLabel.textContent = isManager ? I18n.t("Редактируется в сотрудниках") : dictionaryValueLabels[dictionaryForm.elements.type.value];
  positionExtraFields.forEach((field) => field.classList.toggle("hidden", !isPosition));
  systemExtraFields.forEach((field) => field.classList.toggle("hidden", !isSystem));
  departmentExtraFields.forEach((field) => field.classList.toggle("hidden", !isDepartment));
  dictionaryForm.elements.value.disabled = isManager;
  dictionaryForm.elements.value.required = !isManager;
  dictionaryForm.elements.department.disabled = isManager || !isPosition;
  dictionaryForm.elements.department.required = isPosition && !isManager;
  systemSubdivisionsGroup.querySelectorAll("input").forEach((input) => {
    input.disabled = isManager || !isSystem;
  });
  departmentBusinessUnitsGroup.querySelectorAll("input").forEach((input) => {
    input.disabled = isManager || !isDepartment;
  });
  dictionaryForm.elements.status.disabled = isManager;
  dictionarySubmitButton.disabled = isManager;
  dictionarySubmitButton.textContent = isManager
    ? I18n.t("Недоступно здесь")
    : dictionaryForm.elements.id.value
      ? dictionarySaveLabels[dictionaryForm.elements.type.value]
      : dictionaryAddLabels[dictionaryForm.elements.type.value];
  if (isManager) {
    dictionaryForm.elements.value.value = "";
    dictionaryForm.elements.id.value = "";
    dictionaryCancelButton.classList.add("hidden");
    dictionaryMessage.textContent = I18n.t("Чтобы добавить руководителя, откройте вкладку «Сотрудники» и поставьте галку «Руководитель отдела».");
  }
  if (shouldRender) renderDictionaries();
}

function employeePayloadFromForm() {
  const formData = new FormData(employeeForm);
  const payload = Object.fromEntries(formData.entries());
  payload.systems = formData.getAll("systems");
  const managedSubdivisions = employeeForm.elements.isDepartmentManager.checked ? formData.getAll("subdivisions") : [];
  if (employeeForm.elements.isDepartmentManager.checked) {
    payload.position = departmentManagerPosition;
  }
  if (employeeForm.elements.isDepartmentManager.checked && payload.subdivision && !managedSubdivisions.includes(payload.subdivision)) {
    managedSubdivisions.push(payload.subdivision);
  }
  payload.managedSubdivisions = managedSubdivisions;
  return payload;
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginMessage.textContent = I18n.t("Проверяем...");
  const payload = Object.fromEntries(new FormData(loginForm).entries());

  try {
    const result = await api("/api/login", { method: "POST", body: JSON.stringify(payload) });
    csrfToken = result.csrfToken || "";
    loginMessage.textContent = "";
    await showAdmin(result.user);
  } catch (error) {
    loginMessage.textContent = error.message;
  }
});

logoutButton.addEventListener("click", async () => {
  try {
    await api("/api/logout", { method: "POST", body: "{}" });
  } catch (error) {
    showStatusToast(I18n.t("Не удалось выйти"), error.message, "error");
    return;
  }
  csrfToken = "";
  stopRequestPolling();
  requestsInitialized = false;
  knownRequestIds = new Set();
  loginForm.classList.remove("hidden");
  adminArea.classList.add("hidden");
  logoutButton.classList.add("hidden");
  currentPortalUser = null;
  document.body.classList.remove("viewer-mode");
});

portalUserForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  portalUserMessage.textContent = I18n.t("Создаём пользователя...");
  const payload = Object.fromEntries(new FormData(portalUserForm).entries());
  try {
    await api("/api/admin/portal-users", { method: "POST", body: JSON.stringify(payload) });
    portalUserForm.reset();
    syncPortalRoleDescription();
    await loadPortalUsers();
    portalUserMessage.textContent = I18n.t("Пользователь создан");
  } catch (error) {
    portalUserMessage.textContent = error.message;
  }
});

portalUserForm.elements.role.addEventListener("change", syncPortalRoleDescription);

requestList.addEventListener("click", async (event) => {
  const cancelAd = event.target.closest("[data-cancel-ad]");
  if (cancelAd) {
    try {
      await api(`/api/requests/${cancelAd.dataset.cancelAd}/execution/cancel`, { method: "POST", body: "{}" });
      await loadRequests();
      showStatusToast(I18n.t("Задание отменено"), I18n.t("Операция не была выдана агенту"));
    } catch (error) { showStatusToast(I18n.t("Отмена недоступна"), error.message, "error"); }
    return;
  }
  const execute = event.target.closest("[data-execute-ad]");
  if (execute) {
    execute.disabled = true;
    try {
      await api(`/api/requests/${execute.dataset.executeAd}/execute`, { method: "POST", body: JSON.stringify({}) });
      await loadRequests();
      showStatusToast(I18n.t("Задание отправлено"), I18n.t("Ожидается отчёт PowerShell-агента. Статус пока не изменён"));
    } catch (error) { showStatusToast(I18n.t("Не удалось запустить AD"), error.message, "error"); }
    finally { execute.disabled = false; }
    return;
  }
  const pageButton = event.target.closest("[data-request-page]");
  if (pageButton) {
    requestPage = Number(pageButton.dataset.requestPage) || 1;
    expandedRequestId = "";
    renderRequests();
    return;
  }

  const summaryButton = event.target.closest("[data-toggle-request-details]");
  if (summaryButton) {
    const id = summaryButton.dataset.toggleRequestDetails;
    if (expandedRequestId === id) requestStatusDrafts.delete(id);
    expandedRequestId = expandedRequestId === id ? "" : id;
    renderRequests();
    return;
  }

  const button = event.target.closest("[data-save-status]");
  if (!button) return;
  const id = button.dataset.saveStatus;
  const select = document.querySelector(`[data-status-for="${id}"]`);
  try {
    const result = await api(`/api/requests/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status: select.value, expectedStatus: select.dataset.expectedStatus, executionReport: { summary: requestList.querySelector(`[data-execution-summary="${id}"]`)?.value || "", reference: requestList.querySelector(`[data-execution-reference="${id}"]`)?.value || "" } })
    });
    requestStatusDrafts.delete(id);
    await loadRequests();
    await loadEmployees();
    const effects = result.effects?.length ? ` ${result.effects.map((effect) => I18n.error(effect)).join(". ")}` : "";
    showStatusToast(I18n.t("Статус сохранён"), I18n.html`Заявка переведена в статус «${statusLabels[select.value]}».${effects}`);
  } catch (error) {
    showStatusToast(I18n.t("Не удалось сохранить статус"), error.message, "error");
    await loadRequests({ notifyNew: true });
  }
});

requestList.addEventListener("change", (event) => {
  const select = event.target.closest("[data-status-for]");
  if (!select) return;
  requestStatusDrafts.set(select.dataset.statusFor, select.value);
});

employeeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  employeeMessage.textContent = I18n.t("Сохраняем...");
  const payload = employeePayloadFromForm();
  payload.expectedUpdatedAt = employeeForm.dataset.expectedUpdatedAt;
  const id = payload.id;
  delete payload.id;

  try {
    await api(id ? `/api/admin/users/${id}` : "/api/admin/users", {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(payload)
    });
    resetEmployeeForm();
    await loadEmployees();
    employeeMessage.textContent = I18n.t("Сотрудник сохранен");
  } catch (error) {
    employeeMessage.textContent = error.message;
  }
});

employeeCancelButton.addEventListener("click", resetEmployeeForm);
addEmployeeButton.addEventListener("click", () => {
  resetEmployeeForm();
  employeeCancelButton.classList.remove("hidden");
  employeeFormHome.classList.remove("hidden");
  employeeForm.scrollIntoView({ behavior: "smooth", block: "start" });
});
employeeForm.elements.isDepartmentManager.addEventListener("change", syncEmployeeManagerField);
employeeForm.elements.department.addEventListener("change", () => {
  fillEmployeePositionSelect("");
  syncEmployeeManagerField();
  fillEmployeeSystemCheckboxes(new FormData(employeeForm).getAll("systems"));
});
employeeForm.elements.subdivision.addEventListener("change", () => {
  fillEmployeeDepartmentSelect("");
  fillEmployeePositionSelect("");
  syncEmployeeManagerField();
  syncManagerBusinessUnits();
  fillEmployeeSystemCheckboxes(new FormData(employeeForm).getAll("systems"));
});

employeeList.addEventListener("click", async (event) => {
  const pageButton = event.target.closest("[data-employee-page]");
  if (pageButton) {
    employeePage = Number(pageButton.dataset.employeePage) || 1;
    expandedEmployeeId = "";
    renderEmployees();
    return;
  }

  const summaryButton = event.target.closest("[data-toggle-employee-details]");
  if (summaryButton) {
    const id = summaryButton.dataset.toggleEmployeeDetails;
    expandedEmployeeId = expandedEmployeeId === id ? "" : id;
    renderEmployees();
    return;
  }

  const editButton = event.target.closest("[data-edit-employee]");
  if (editButton) {
    const employee = employees.find((item) => item.id === editButton.dataset.editEmployee);
    if (employee) {
      fillEmployeeForm(employee);
      moveEmployeeFormToCard(editButton.closest(".employee-card"));
    }
    return;
  }

  const toggleButton = event.target.closest("[data-toggle-employee]");
  if (!toggleButton) return;
  const employee = employees.find((item) => item.id === toggleButton.dataset.toggleEmployee);
  if (!employee) return;

  const payload = {
    ...employee,
    status: employee.status === "dismissed" ? "active" : "dismissed"
  };
  employeeMessage.textContent = employee.status === "dismissed" ? I18n.t("Восстанавливаем сотрудника...") : I18n.t("Отключаем учетку...");
  try {
    await api(`/api/admin/users/${employee.id}`, {
      method: "PATCH",
      body: JSON.stringify(payload)
    });
    await loadEmployees();
    employeeMessage.textContent = employee.status === "dismissed" ? I18n.t("Сотрудник восстановлен") : I18n.t("Учетка отключена");
  } catch (error) {
    employeeMessage.textContent = error.message;
  }
});

dictionaryForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(dictionaryForm);
  const payload = Object.fromEntries(formData.entries());
  payload.subdivisions = formData.getAll("subdivisions");
  payload.expectedUpdatedAt = dictionaryForm.dataset.expectedUpdatedAt;
  const selectedType = payload.type || dictionaryForm.elements.type.value;
  if (payload.type === "managers") {
    dictionaryMessage.textContent = I18n.t("Руководители редактируются во вкладке «Сотрудники».");
    return;
  }
  dictionaryMessage.textContent = I18n.t("Сохраняем...");
  const id = payload.id;
  delete payload.id;

  try {
    await api(id ? `/api/admin/dictionaries/${id}` : "/api/admin/dictionaries", {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(payload)
    });
    resetDictionaryForm({ type: selectedType });
    await loadDictionaries();
    dictionaryForm.elements.type.value = selectedType;
    renderDictionaries();
    dictionaryMessage.textContent = I18n.t("Справочник сохранен");
  } catch (error) {
    dictionaryMessage.textContent = error.message;
  }
});

dictionaryCancelButton.addEventListener("click", () => resetDictionaryForm());
dictionaryForm.elements.type.addEventListener("change", () => {
  resetDictionaryForm({ type: dictionaryForm.elements.type.value });
});

dictionaryNavigation.addEventListener("click", (event) => {
  const employeeButton = event.target.closest("[data-employee-directory]");
  if (employeeButton) {
    setActiveTab("employees");
    return;
  }

  const dependencyButton = event.target.closest("[data-dictionary-dependencies]");
  if (dependencyButton) {
    setActiveTab("dictionaries");
    dictionaryView = "dependencies";
    renderDictionaries();
    return;
  }

  const typeButton = event.target.closest("[data-dictionary-type]");
  if (typeButton) {
    setActiveTab("dictionaries");
    dictionaryView = "directory";
    resetDictionaryForm({ type: typeButton.dataset.dictionaryType });
  }
});

dictionaryList.addEventListener("click", (event) => {

  const addButton = event.target.closest("[data-add-dictionary]");
  if (addButton) {
    const type = addButton.dataset.addDictionary;
    if (type === "managers") {
      setActiveTab("employees");
      resetEmployeeForm();
      employeeForm.elements.isDepartmentManager.checked = true;
      syncEmployeeManagerField();
      employeeCancelButton.classList.remove("hidden");
      employeeFormHome.classList.remove("hidden");
      employeeForm.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    resetDictionaryForm({ type });
    dictionaryCancelButton.classList.remove("hidden");
    dictionaryFormHome.classList.remove("hidden");
    dictionaryForm.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const editButton = event.target.closest("[data-edit-dictionary]");
  if (editButton) {
    const item = allDictionaryItems().find((entry) => entry.id === editButton.dataset.editDictionary);
    if (item) fillDictionaryForm(item);
    return;
  }

});

collapseDependenciesButton.addEventListener("click", () => {
  dictionaryDependencyMap.querySelectorAll("details[open]").forEach((details) => {
    details.open = false;
  });
});

dependencyPanel.addEventListener("click", (event) => {
  const directoryButton = event.target.closest("[data-open-dictionary]");
  if (!directoryButton) return;
  dictionaryView = "directory";
  resetDictionaryForm({ type: directoryButton.dataset.openDictionary });
});

function resetRequestList() {
  requestStatusDrafts.clear();
  requestPage = 1;
  expandedRequestId = "";
  syncRequestStatusNavigation();
  renderRequests();
}

searchInput.addEventListener("input", resetRequestList);
typeFilter.addEventListener("change", resetRequestList);
statusFilter.addEventListener("change", resetRequestList);
requestStatusButtons.forEach((button) =>
  button.addEventListener("click", () => {
    statusFilter.value = button.dataset.requestStatus;
    resetRequestList();
  })
);
employeeSearchInput.addEventListener("input", () => {
  employeePage = 1;
  expandedEmployeeId = "";
  renderEmployees();
});
employeeStatusFilter.addEventListener("change", () => {
  employeePage = 1;
  expandedEmployeeId = "";
  renderEmployees();
});
employeeStatusButtons.forEach((button) =>
  button.addEventListener("click", () => {
    employeeStatusFilter.value = button.dataset.employeeStatus;
    employeePage = 1;
    expandedEmployeeId = "";
    renderEmployees();
  })
);
collapseEmployeesButton.addEventListener("click", () => {
  employeeList.querySelectorAll(".employee-business-unit[open], .employee-department[open]").forEach((group) => {
    group.open = false;
  });
});
tabButtons.forEach((button) =>
  button.addEventListener("click", () => {
    if (button.dataset.tab === "requests") {
      searchInput.value = "";
      typeFilter.value = "";
      statusFilter.value = "";
      resetRequestList();
    }
    if (button.dataset.tab === "portal-users" && currentPortalUser?.role === "admin") {
      loadPortalUsers().catch((error) => (portalUserMessage.textContent = error.message));
    }
    setActiveTab(button.dataset.tab);
  })
);
dashboardPeriodButtons.forEach((button) =>
  button.addEventListener("click", () => {
    dashboardPeriod = button.dataset.dashboardPeriod;
    dashboardPeriodButtons.forEach((item) => item.classList.toggle("active", item === button));
    renderDashboard();
  })
);
dashboardMetricButtons.forEach((button) =>
  button.addEventListener("click", () => {
    if (button.dataset.dashboardAction === "employees") {
      employeeStatusFilter.value = "active";
      employeePage = 1;
      expandedEmployeeId = "";
      renderEmployees();
      setActiveTab("employees");
      return;
    }

    searchInput.value = "";
    typeFilter.value = "";
    statusFilter.value = button.dataset.dashboardStatus || "";
    resetRequestList();
    setActiveTab("requests");
  })
);
setupPhoneMasks();
syncPortalRoleDescription();
window.lucide?.createIcons();
syncDictionaryForm();
checkAuth().catch((error) => { loginMessage.textContent = error.message; });
