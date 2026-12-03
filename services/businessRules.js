function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function referenceErrors(item, dictionaries, existing = {}) {
  const errors = [];
  const active = (type, value, predicate = () => true) => (dictionaries[type] || []).find((entry) => entry.status !== "archived" && entry.value === value && predicate(entry));
  for (const [field, type] of [["subdivision", "subdivisions"], ["department", "departments"], ["position", "positions"], ["accessLevel", "accessLevels"], ["requestedAccessLevel", "accessLevels"]]) {
    if (item[field] && item[field] !== existing[field] && !active(type, item[field])) errors.push(`Недопустимое значение ${field}: ${item[field]}`);
  }
  const department = active("departments", item.department, (entry) => !(entry.metadata?.subdivisions || []).length || entry.metadata.subdivisions.includes(item.subdivision)) || active("departments", item.department);
  const units = department?.metadata?.subdivisions || (department?.metadata?.subdivision ? [department.metadata.subdivision] : []);
  if (department && units.length && !units.includes(item.subdivision) && (item.subdivision !== existing.subdivision || item.department !== existing.department)) errors.push("Отдел не относится к выбранному бизнес-юниту");
  const position = active("positions", item.position, (entry) => !entry.metadata?.department || entry.metadata.department === item.department) || active("positions", item.position);
  if (position?.metadata?.department && position.metadata.department !== item.department && item.position !== "Руководитель отдела" && (item.department !== existing.department || item.position !== existing.position)) errors.push("Должность не относится к выбранному отделу");
  for (const system of item.systems || []) {
    if ((existing.systems || []).includes(system)) continue;
    const entry = active("systems", system, (entry) => !(entry.metadata?.subdivisions || []).length || entry.metadata.subdivisions.includes(item.subdivision));
    const allowed = entry?.metadata?.subdivisions || [];
    if (!entry || (allowed.length && !allowed.includes(item.subdivision))) errors.push(`Система недоступна: ${system}`);
  }
  return errors;
}

function completionError(item, report, now = new Date()) {
  const date = item.requestType === "onboarding" ? item.startDate : item.requestType === "offboarding" ? item.terminationDate : "";
  if (date && new Date(`${date}T00:00:00`) > now) return "Дата выполнения ещё не наступила";
  if (item.requestType === "offboarding") {
    const time = String(item.disableTime || "").match(/(\d{1,2}):(\d{2})/);
    if (time && new Date(`${date}T${time[1].padStart(2, "0")}:${time[2]}:00`) > now) return "Время отключения доступов ещё не наступило";
  }
  if (!report || typeof report.summary !== "string" || report.summary.trim().length < 20 || report.summary.length > 5000 || typeof report.reference !== "string" || report.reference.trim().length < 3 || report.reference.length > 500) return "Нужны отчёт о выполнении (от 20 символов) и ссылка или номер операции во внешней системе";
  return "";
}

module.exports = { validDate, referenceErrors, completionError };
