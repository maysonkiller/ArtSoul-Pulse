"use strict";

const api = globalThis.browser ?? globalThis.chrome;
const byId = id => document.getElementById(id);
const message = key => api.i18n.getMessage(key);
document.documentElement.lang = message("uiLang");
for (const node of document.querySelectorAll("[data-msg]")) {
  node.textContent = message(node.dataset.msg);
}
byId("payload").placeholder = message("example");

const allowed = new Set([
  "Имя", "Фамилия", "Город", "Тема", "Сообщение", "Название", "Организация",
  "Name", "City", "Subject", "Message", "First name", "Last name", "Organization",
  "Ім’я", "Прізвище", "Місто", "Тема", "Повідомлення", "Організація",
  "Imię", "Nazwisko", "Miasto", "Temat", "Wiadomość", "Organizacja"
]);

function readDraft(text) {
  const request = JSON.parse(text);
  if (!request || Object.keys(request).sort().join() !== "fields,site"
      || typeof request.site !== "string" || !request.fields
      || typeof request.fields !== "object" || Array.isArray(request.fields))
    throw new Error();
  const url = new URL(request.site);
  if (!/^https:\/\/[a-z\d.-]+(?:\/[^\\?#\s]*)?$/i.test(request.site)
      || !/^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/.test(url.hostname)
      || /(?:^|\.)(?:local|internal|localhost|home|lan|onion|test|invalid)$|(?:^|\.)xn--/.test(url.hostname)
      || url.hostname !== request.site.split("/")[2].toLowerCase()
      || url.href !== url.origin + url.pathname || url.href.length > 512
      || /%2f|%5c/i.test(url.pathname) || /[\p{Cc}\p{Cf}]/u.test(decodeURIComponent(url.href)))
    throw new Error();
  const labels = Object.keys(request.fields);
  if (!labels.length || labels.length > 10) throw new Error();
  const values = labels.map(label => request.fields[label]);
  const secret = /(?:\d[ -]?){4}|парол|секрет|password|token|secret|iban|cv[cv]|пин.?код|pin.?code|otp/i;
  if (labels.some(label => !allowed.has(label))
      || values.some(value => typeof value !== "string" || !value.trim() || value.length > 300
        || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(value) || secret.test(value)))
    throw new Error();
  return {site: url.href, labels, values};
}

// Injected in the extension's isolated world, in the top frame only.
// During review only label names and the address cross into the tab.
function visitForm(site, labels, nonce, values) {
  const prior = globalThis.galaDraft;
  delete globalThis.galaDraft;
  // Firefox Android opens the popup in a separate tab covering this one.
  if (window !== window.top || location.protocol !== "https:" || location.href !== site) return false;

  const sensitive = /pass(?:word|code|wd)?|login|user.?name|credential|sign.?in|auth|token|secret|otp|one.?time|pin|cvc|cvv|card|cc-|ccnum|iban|swift|routing|transfer|pay|billing|bank|account|wallet|credit|debit|checkout|security|логин|парол|банк|плат[её]ж|карт|перевод|код|сч[её]т|секрет|пин|оплат|гаман|hasło|karta|płat/i;
  if (sensitive.test(decodeURIComponent(site)) || sensitive.test(document.title)) return false;
  const controls = Array.from(document.querySelectorAll("input,textarea,select"));
  for (const control of controls) {
    if (control.type === "hidden") continue;
    const metadata = ["name", "id", "autocomplete", "placeholder", "aria-label", "title"]
      .map(attribute => control.getAttribute(attribute) || "");
    for (const label of control.labels || []) metadata.push(label.textContent);
    if (control.type === "password" || metadata.some(text => sensitive.test(text))) return false;
  }

  function visible(element) {
    if (!element.checkVisibility?.({opacityProperty: true, visibilityProperty: true})
        || element.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    const {x, y, width, height} = element.getBoundingClientRect();
    const cx = x + width / 2, cy = y + height / 2;
    return width >= 8 && height >= 8 && cx >= 0 && cy >= 0
      && cx < innerWidth && cy < innerHeight
      && element.contains(document.elementFromPoint(cx, cy));
  }

  const allLabels = Array.from(document.querySelectorAll("label"));
  const targets = [];
  for (const name of labels) {
    const matches = allLabels.filter(item => item.textContent.trim() === name);
    if (matches.length !== 1) return false;
    const label = matches[0], control = label.control;
    if (!control || !visible(label) || label.innerText.trim() !== name
        || control.labels?.length !== 1 || !visible(control)
        || !control.matches('input:not([type]),input[type="text" i],textarea')
        || control.matches(':disabled,[readonly],[role],[aria-label],[aria-labelledby],[aria-readonly],[aria-disabled],[list],[pattern],[inputmode]')
        || ![undefined, "none"].includes(getComputedStyle(control).webkitTextSecurity)
        || !["", "on", "off", "name", "given-name", "family-name", "address-level2", "organization"].includes(control.autocomplete)
        || control.value !== "" || targets.includes(control)) return false;
    targets.push(control);
  }

  const form = targets[0].form;
  if (!(form instanceof HTMLFormElement) || targets.some(field => field.form !== form)
      || new URL(form.action).origin !== location.origin || sensitive.test(decodeURIComponent(form.action)))
    return false;

  if (!values) {
    globalThis.galaDraft = {nonce, form, targets, action: form.action, time: performance.now()};
    return true;
  }
  if (!prior || prior.nonce !== nonce || prior.form !== form || prior.action !== form.action
      || performance.now() - prior.time > 60000 || values.length !== targets.length
      || targets.some((field, i) => field !== prior.targets[i]
        || (field.maxLength >= 0 && values[i].length > field.maxLength))) return false;

  // Avoid input/change events. A page may still poll values after filling.
  try {
    targets.forEach((field, i) => { field.value = values[i]; });
    if (targets.every((field, i) => field.value === values[i])) return true;
  } catch { /* Restore the empty fields on failure. */ }
  for (const field of targets) field.value = "";
  return false;
}

let pending;
async function activeTab() {
  const [tab] = await api.tabs.query({active: true, currentWindow: true});
  if (!Number.isInteger(tab?.id)) throw new Error();
  return tab.id;
}

async function checkForm(draft, fill) {
  const {tabId, site, labels, nonce, values} = draft;
  if (await activeTab() !== tabId) throw new Error();
  const results = await api.scripting.executeScript({
    target: {tabId}, func: visitForm, args: [site, labels, nonce, fill ? values : null]
  });
  if (results.length !== 1 || results[0].frameId !== 0 || results[0].result !== true)
    throw new Error();
}

function reset(message) {
  pending = undefined;
  byId("url").textContent = "";
  byId("items").replaceChildren();
  byId("preview").hidden = true;
  byId("draft").hidden = false;
  byId("status").textContent = message;
}

byId("review").onclick = async event => {
  if (!event.isTrusted) return;
  let draft;
  try {
    draft = readDraft(byId("payload").value);
  } catch {
    return reset(message("invalid"));
  }
  byId("review").disabled = byId("payload").disabled = true;
  try {
    draft.tabId = await activeTab();
    draft.nonce = crypto.randomUUID();
    await checkForm(draft, false);
    reset("");
    pending = draft;
    byId("url").textContent = draft.site;
    draft.labels.forEach((label, i) => {
      const dt = document.createElement("dt"), dd = document.createElement("dd");
      dt.textContent = label;
      dd.textContent = draft.values[i];
      byId("items").append(dt, dd);
    });
    byId("payload").value = "";
    byId("draft").hidden = true;
    byId("preview").hidden = false;
  } catch {
    reset(message("denied"));
  } finally {
    byId("review").disabled = byId("payload").disabled = false;
  }
};

byId("cancel").onclick = () => reset(message("cancelled"));
byId("confirm").onclick = async event => {
  if (!event.isTrusted || event.detail > 1 || !pending) return;
  const draft = pending;
  pending = undefined;
  byId("confirm").disabled = byId("cancel").disabled = true;
  try {
    await checkForm(draft, true);
    reset(message("done"));
    byId("draft").hidden = true;
  } catch {
    reset(message("failed"));
  } finally {
    byId("confirm").disabled = byId("cancel").disabled = false;
  }
};
