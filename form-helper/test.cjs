const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const extension = path.join(__dirname, "extension");
const manifest = JSON.parse(fs.readFileSync(path.join(extension, "manifest.json")));
const messages = Object.fromEntries(["ru","en"].map(lang => [
  lang, JSON.parse(fs.readFileSync(path.join(extension, "_locales", lang, "messages.json")))
]));
assert.deepEqual(Object.keys(messages.ru).sort(), Object.keys(messages.en).sort());
assert.deepEqual(manifest.permissions, ["activeTab", "scripting"]);
assert(!manifest.host_permissions && !manifest.content_scripts && !manifest.background);

const site = "https://example.org/form";
const draft = {site, fields: {"Имя": "Анна", "Город": "Варшава"}};
const template = `<!doctype html><meta charset="utf-8">
  <form action="/apply">
    <label for="name">Имя</label> <input id="name" name="name">
    <label for="city">Город</label> <input type="text" id="city">
    <label for="msg">Сообщение</label> <textarea id="msg"></textarea>
    <button>Отправить</button>
  </form>
  <script>
    window.events = [];
    for (const kind of ["input","change","submit"])
      document.addEventListener(kind, e => { window.events.push(kind); e.preventDefault(); });
  </script>`;

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || "/usr/bin/chromium"});
  try {
    const context = await browser.newContext();
    const target = await context.newPage();
    await target.route("**/*", route => route.request().url() === site
      ? route.fulfill({contentType: "text/html", body: template}) : route.abort());
    const popup = await context.newPage();
    popup.setDefaultTimeout(2500);
    // Simulate only the two WebExtensions methods. The popup and DOM checks
    // run unchanged in Chromium on local pages with no remote form traffic.
    const calls = [];
    await popup.exposeFunction("inject", async ({tabId, args}) => {
      assert.equal(tabId, 17);
      calls.push(args);
      const result = await target.evaluate("visitForm(..." + JSON.stringify(args) + ")");
      return [{frameId: 0, result}];
    });
    await popup.addInitScript(translations => {
      window.active = 17;
      window.browser = {
        i18n: {getMessage: id => translations[location.search === "?en" ? "en" : "ru"][id].message},
        tabs: {query: async () => [{id: window.active}]},
        scripting: {executeScript: ({target, func, args}) => {
          if (func !== visitForm) throw Error();
          return window.inject({tabId: target.tabId, args});
        }}
      };
    }, messages);
    await popup.route("**/*", route => {
      const {pathname} = new URL(route.request().url());
      if (!["/popup.html","/popup.css","/popup.js"].includes(pathname)) return route.abort();
      return route.fulfill({path: path.join(extension, pathname)});
    });
    await popup.goto("https://popup.example.org/" + manifest.action.default_popup);
    const visit = await popup.evaluate(() => visitForm.toString());
    const setup = async () => {
      await popup.reload();
      calls.length = 0;
      await target.goto(site);
      await target.addScriptTag({content: visit});
    };
    const review = async (data = draft) => {
      await popup.fill("#payload", JSON.stringify(data));
      await popup.click("#review");
    };
    const unchanged = async () => {
      assert.deepEqual(await target.evaluate(() => window.events), []);
      assert.equal(await target.inputValue("#name"), "");
    };
    const denies = async (data, mutation) => {
      await setup();
      if (mutation) await target.evaluate(mutation);
      await review(data);
      await popup.waitForSelector("#status:not(:empty)");
      assert.equal(await popup.isVisible("#confirm"), false);
      await unchanged();
    };

    await setup();
    await review();
    await popup.waitForSelector("#preview");
    assert.deepEqual(await popup.locator("dd").allTextContents(), ["Анна","Варшава"]);
    assert.equal(calls[0][3], null);
    await unchanged();
    await popup.click("#cancel");
    await unchanged();
    await review();
    await popup.click("#confirm");
    await popup.waitForSelector("#status:text('Поля заполнены')");
    assert.equal(await target.inputValue("#name"), "Анна");
    assert.equal(await target.inputValue("#city"), "Варшава");
    assert.deepEqual(await target.evaluate(() => window.events), []);

    await setup();
    await review({site, fields: {"Сообщение":"<b>Здравствуйте</b>"}});
    await popup.waitForSelector("#confirm");
    assert.equal(await popup.locator("#items b").count(), 0);
    await popup.click("#confirm");
    await popup.waitForSelector("#status:text('Поля заполнены')");
    assert.equal(await target.inputValue("#msg"), "<b>Здравствуйте</b>");

    for (const address of [site.replace("https:", "http:"), site + "/", site + "?a=1", site + "#hash",
      "https://example.org.evil/form", "https://me@example.org/form", "https://example.org:8080/form"])
      await denies({...draft, site: address});
    for (const fields of [{"Пароль":"a"}, {"Имя":"654321"}, {"Имя":23}, {"Имя":"a\u202eb"}, {}, {"Name":"A"}])
      await denies({site, fields});

    for (const mutation of [
      "city.value = 'Краков'", "city.disabled = true", "city.readOnly = true", "city.hidden = true",
      "city.style.opacity = '0'", "city.style.position='absolute';city.style.left='4000px'",
      "city.autocomplete = 'cc-number'", "city.type = 'password'", "city.name = 'cvv'", "city.name = 'username'",
      "city.placeholder = 'PIN'", "city.labels[0].textContent='город'",
      "city.labels[0].after(city.labels[0].cloneNode(true))",
      "city.form.action = 'https://other.example.org/'",
      "city.form.insertAdjacentHTML('beforeend','<input type=password>')",
      "history.pushState(null, '', '/other')"
    ]) await denies(draft, mutation);

    for (const mutation of ["city.replaceWith(city.cloneNode(true))", "city.maxLength=1",
      "city.value='Занято'", "history.pushState(null,'','/new')",
      "city.form.action='/updated'", "globalThis.galaDraft.time-=61000", "switch-tab"]) {
      await setup();
      await review();
      await popup.waitForSelector("#confirm");
      if (mutation === "switch-tab") await popup.evaluate("window.active=18");
      else await target.evaluate(mutation);
      await popup.click("#confirm");
      await popup.waitForSelector("#status:text('не удалось')");
      await unchanged();
    }
    await setup();
    await popup.goto("https://popup.example.org/" + manifest.action.default_popup + "?en");
    assert.equal(await popup.locator("html").getAttribute("lang"), "en");
    assert.equal(await popup.textContent("#review"), "Review fields");
    await target.evaluate(() => {
      document.querySelector('[for="name"]').textContent = "Name";
      document.querySelector('[for="city"]').textContent = "City";
    });
    await review({site, fields: {Name: "Anna", City: "Warsaw"}});
    await popup.click("#confirm");
    await popup.waitForSelector("#status:text('Fields filled')");
    assert.equal(await target.inputValue("#name"), "Anna");
    assert.equal(await target.inputValue("#city"), "Warsaw");
    assert.deepEqual(await target.evaluate(() => window.events), []);
    console.log("OK — English and Russian, review, cancel, fill, no submit, address, labels, sensitive fields, stale preview, tab switch");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
