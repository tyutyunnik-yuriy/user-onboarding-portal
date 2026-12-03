const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const catalog = require("../public/locales.js");
const i18n = require("../public/i18n.js");

let checks = 0;
const check = (condition, message) => { assert.ok(condition, message); checks++; };
const slots = (text) => [...text.matchAll(/\{\d+\}/g)].map((match) => match[0]).sort();
for (const [source, translations] of Object.entries(catalog)) {
  for (const language of ["uk", "en"]) {
    check(typeof translations[language] === "string" && translations[language].length > 0, `${language}: ${source}`);
    assert.deepEqual(slots(translations[language]), slots(source), `Placeholders: ${language}: ${source}`);
    checks++;
    check(!/[<>]/.test(translations[language]), `Translation must not add markup: ${source}`);
  }
}
assert.equal(i18n.language, "uk");
assert.equal(i18n.t("Сохранить"), "Зберегти");
assert.equal(i18n.t("Сохранить", [], "en"), "Save");
assert.equal(i18n.t("  Отдел *\n"), "  Відділ *\n");
assert.equal(i18n.error('Поле "Фамилия" обязательно', "en"), "The Last name field is required");
assert.equal(i18n.error('Переход из статуса "Новая" в "Выполнена" недоступен', "en"), "Transition from New to Completed is unavailable");
const employeeName = "Системы {1} <script>";
assert.equal(i18n.html`<strong>${employeeName}</strong>`, `<strong>${employeeName}</strong>`);
assert.equal(i18n.html`Новая заявка: ${"Отдел"} — ${employeeName}`, `Нова заявка: Отдел — ${employeeName}`);
assert.equal(i18n.html`<button aria-label="Редактировать ${"Иванов"}">Редактировать</button>`, '<button aria-label="Редагувати Иванов">Редагувати</button>');
assert.equal(i18n.html('<option value="В день увольнения в 18:00">В день увольнения в 18:00</option>'), '<option value="В день увольнения в 18:00">У день звільнення о 18:00</option>');
checks += 10;

for (const language of ["uk", "en", "invalid", null]) {
  const context = {
    PortalLocales: catalog,
    localStorage: { getItem: () => language },
    document: { documentElement: {}, createTreeWalker: () => ({ nextNode: () => false }), querySelectorAll: () => [], addEventListener: () => {} },
    NodeFilter: { SHOW_TEXT: 4 }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../public/i18n.js"), "utf8"), context);
  assert.equal(context.I18n.language, language === "en" ? "en" : "uk");
  assert.equal(context.document.documentElement.lang, language === "en" ? "en" : "uk");
  checks += 2;
}

for (const page of ["index.html", "admin.html", "telegram.html"]) {
  const html = fs.readFileSync(path.join(__dirname, "../public", page), "utf8");
  check(html.includes('<html lang="uk">'), `${page}: Ukrainian default`);
  check(html.indexOf('/locales.js?') < html.indexOf('/i18n.js?'), `${page}: catalog loaded first`);
  const staticContent = html.replace(/<code>[\s\S]*?<\/code>/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
  for (const part of staticContent.split(/(<[^>]*>)/g)) {
    const texts = part.startsWith("<") ? [...part.matchAll(/(?:title|placeholder|aria-label)="([^"]*)"/g)].map((m) => m[1]) : [part];
    for (const text of texts) if (/[А-Яа-яЁё]/.test(text)) check(Boolean(catalog[text.trim()]), `${page}: missing translation: ${text.trim()}`);
  }
}
console.log(`Interface localisation: ${checks} checks passed`);
