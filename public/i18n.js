(function (root) {
  "use strict";
  const catalog = typeof module === "object" && module.exports ? require("./locales.js") : root.PortalLocales;
  const supported = ["uk", "en"];
  let language = "uk";
  if (typeof document !== "undefined") {
    try { language = supported.includes(localStorage.getItem("portal.language")) ? localStorage.getItem("portal.language") : "uk"; } catch {}
    if (typeof location !== "undefined") {
      const requested = new URLSearchParams(location.search).get("lang");
      if (supported.includes(requested)) language = requested;
    }
  }
  const interpolate = (text, values) => text.replace(/\{(\d+)\}/g, (match, index) => index in values ? String(values[index]) : match);
  function t(source, values = [], lang = language) {
    const key = String(source);
    const trimmed = key.trim();
    const translated = catalog[trimmed]?.[lang];
    return interpolate(translated === undefined ? key : key.replace(trimmed, () => translated), values);
  }
  function markup(source, values = [], lang = language) {
    const translated = source.split(/(<[^>]*>)/g).map((part) => part.startsWith("<")
      ? part.replace(/((?:title|placeholder|aria-label)=")([^"]*)(")/g, (_, start, value, end) => start + t(value, [], lang) + end)
      : t(part, [], lang)).join("");
    return interpolate(translated, values);
  }
  function html(strings, ...values) {
    const source = typeof strings === "string" ? strings : strings.reduce((result, part, index) => result + part + (index < values.length ? `{${index}}` : ""), "");
    return markup(source, values);
  }
  function error(source, lang = language) {
    if (catalog[source]) return t(source, [], lang);
    for (const [key, translations] of Object.entries(catalog)) {
      if (!/\{\d+\}/.test(key)) continue;
      const parts = key.split(/(\{\d+\})/);
      const slots = [];
      const pattern = parts.map((part) => {
        const slot = /^\{(\d+)\}$/.exec(part);
        if (slot) { slots.push(Number(slot[1])); return "([\\s\\S]*?)"; }
        return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      }).join("");
      const match = new RegExp(`^${pattern}$`).exec(String(source));
      if (match) {
        const values = [];
        slots.forEach((slot, index) => { values[slot] = key === "Сотрудник не создан: {0}" ? error(match[index + 1], lang) : t(match[index + 1], [], lang); });
        return interpolate(translations[lang], values);
      }
    }
    if (String(source).includes(". ")) return String(source).split(". ").map((part) => error(part, lang)).join(". ");
    return source;
  }
  function init() {
    document.documentElement.lang = language;
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      if (node.parentElement?.closest("script,style,code,[translate=no]")) continue;
      const option = node.parentElement;
      if (option?.tagName === "OPTION" && !option.hasAttribute("value")) option.value = option.textContent;
      node.nodeValue = t(node.nodeValue);
    }
    for (const element of document.querySelectorAll("[title],[placeholder],[aria-label]")) {
      for (const attr of ["title", "placeholder", "aria-label"]) if (element.hasAttribute(attr)) element.setAttribute(attr, t(element.getAttribute(attr)));
    }
    for (const host of document.querySelectorAll("#loginForm,#requestLoginForm,.portal-navigation")) {
      const group = document.createElement("div");
      group.className = "language-picker";
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", language === "uk" ? "Мова інтерфейсу" : "Interface language");
      for (const [code, label] of [["uk", "Українська"], ["en", "English"]]) {
        const button = document.createElement("button");
        button.type = "button";
        button.lang = code;
        button.setAttribute("aria-label", label);
        button.title = label;
        const flag = document.createElement("img");
        flag.src = `/icons/flag-${code}.svg`;
        flag.alt = "";
        flag.width = 24;
        flag.height = 16;
        button.append(flag);
        button.setAttribute("aria-pressed", String(code === language));
        button.addEventListener("click", () => {
          if (code === language) return;
          try { localStorage.setItem("portal.language", code); } catch {}
          const url = new URL(location.href);
          url.searchParams.set("lang", code);
          location.assign(url.toString());
        });
        group.append(button);
      }
      host.prepend(group);
    }
    document.addEventListener("invalid", (event) => {
      const field = event.target;
      if (!field.validity || field.validity.customError) return;
      const messages = language === "uk"
        ? { required: "Заповніть це поле.", email: "Укажіть коректну адресу електронної пошти.", invalid: "Перевірте значення поля." }
        : { required: "Complete this field.", email: "Enter a valid email address.", invalid: "Check this field's value." };
      field.setCustomValidity(field.validity.valueMissing ? messages.required : field.validity.typeMismatch && field.type === "email" ? messages.email : messages.invalid);
    }, true);
    for (const event of ["input", "change"]) document.addEventListener(event, (event) => event.target.setCustomValidity?.(""));
  }
  const api = { t, html, markup, error, get language() { return language; }, get locale() { return language === "en" ? "en-GB" : "uk-UA"; } };
  if (typeof module === "object" && module.exports) module.exports = api;
  else { root.I18n = api; init(); }
})(typeof globalThis === "object" ? globalThis : this);
