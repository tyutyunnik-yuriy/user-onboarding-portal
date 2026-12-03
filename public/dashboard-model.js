(function (root) {
  function eventDate(item) {
    const value = item.requestType === "onboarding" ? item.startDate : item.terminationDate;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return new Date(`${value}T00:00:00`);
    const completed = (item.history || []).filter((event) => event.status === "done").at(-1);
    return new Date(completed?.at || item.updatedAt || item.createdAt);
  }

  function effectiveEvent(item) {
    return item.status === "done" && Boolean(item.executionReport) && item.executionReport.effectApplied !== false;
  }

  function completionDate(item) {
    return new Date(item.executionReport?.at || (item.history || []).filter((event) => event.status === "done").at(-1)?.at || item.updatedAt || item.createdAt);
  }

  function summarize(items, now = new Date()) {
    const statuses = Object.fromEntries(["new", "in_progress", "approved", "done", "rejected"].map((status) => [status, 0]));
    const types = { onboarding: 0, offboarding: 0, permissions: 0 };
    const open = [];
    const durations = [];
    for (const item of items) {
      if (item.status in statuses) statuses[item.status]++;
      if (item.requestType in types) types[item.requestType]++;
      if (["new", "in_progress", "approved"].includes(item.status)) open.push(item);
      if (item.status === "done") {
        const completed = (item.history || []).filter((event) => event.status === "done").at(-1);
        const duration = new Date(completed?.at || item.updatedAt) - new Date(item.createdAt);
        if (Number.isFinite(duration) && duration >= 0) durations.push(duration / 3600000);
      }
    }
    durations.sort((a, b) => a - b);
    const middle = Math.floor(durations.length / 2);
    const medianHours = durations.length ? (durations.length % 2 ? durations[middle] : (durations[middle - 1] + durations[middle]) / 2) : null;
    const ages = open.map((item) => (now - new Date(item.createdAt)) / 86400000).filter((age) => Number.isFinite(age) && age >= 0);
    return { statuses, types, legacyDone: items.filter((item) => item.status === "done" && !item.executionReport).length, open: open.length, olderThan7Days: ages.filter((age) => age >= 7).length, oldestDays: ages.length ? Math.floor(Math.max(...ages)) : null, medianHours };
  }

  const model = { eventDate, completionDate, effectiveEvent, summarize };
  if (typeof module !== "undefined" && module.exports) module.exports = model;
  else root.DashboardModel = model;
})(typeof window === "undefined" ? globalThis : window);
