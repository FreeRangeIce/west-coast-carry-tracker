#!/usr/bin/env node
/**
 * Focused checks for the 3x3 chip grid and first-load scroll fix.
 * Run from the repo root: node tests/check.cjs
 *
 * Optional env:
 *   PLAYWRIGHT_CORE  path to playwright-core (default: /workspace/pw-tools/node_modules/playwright-core)
 *   CHROME_PATH      chrome executable (default: /usr/bin/google-chrome)
 *   PORT             local static server port (default: 8860)
 */
"use strict";

const fs = require("fs");
const http = require("http");
const path = require("path");
const { pathToFileURL } = require("url");

const root = path.resolve(__dirname, "..");
const pwPath =
  process.env.PLAYWRIGHT_CORE ||
  "/workspace/pw-tools/node_modules/playwright-core";
const chromePath = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const PORT = Number(process.env.PORT || 8860);

const expectedSourceTitles = {
  "https://cdn.ca9.uscourts.gov/datastore/opinions/2026/12/08/24-565.pdf": "Baird v. Bonta, 9th Cir. en banc opinion (Dec 8, 2026)",
  "https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=PEN&sectionNum=26150": "California Penal Code § 26150",
  "https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=PEN&sectionNum=32310": "California Penal Code § 32310",
  "https://www.azleg.gov/arsDetail/?title=13": "Arizona Revised Statutes, Title 13",
  "https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=PEN&sectionNum=26185": "California Penal Code § 26185",
  "https://www.sacsheriff.com/pages/ccw_gun_permit.php": "Sacramento County Sheriff — CCW",
  "https://www.ocsheriff.gov/commands-divisions/professional-services-command/professional-standards/ccw-licensing/fee-schedule": "Orange County Sheriff — CCW Fee Schedule",
  "https://riversideca.permitium.com/ccw/start": "Riverside County Sheriff — CCW Portal",
  "https://sbcsd.permitium.com/ccw/start": "San Bernardino County Sheriff — CCW Portal",
  "https://scso.permitium.com/ccw/start": "Santa Clara County Sheriff — CCW Portal",
  "https://alamedaca.permitium.com/ccw/start": "Alameda County Sheriff — CCW Portal",
  "https://www.supremecourt.gov/docket/docketfiles/html/public/26-769.html": "Yukutake v. Dvonch, SCOTUS docket No. 26-769",
};

let fails = 0;
const ok = (cond, msg) => {
  console.log((cond ? "PASS " : "FAIL ") + msg);
  if (!cond) fails++;
};

function sourceChecks() {
  const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");

  ok(sw.includes('const CACHE = "carry-tracker-v25"'), "sw.js cache is carry-tracker-v25");
  ok(!sw.includes("carry-tracker-v24"), "sw.js no longer references v24");

  // Source titles live in data/laws.json sourceTitles, not hard-coded in app.js
  const laws = JSON.parse(fs.readFileSync(path.join(root, "data", "laws.json"), "utf8"));
  const st = laws.sourceTitles;
  ok(st && typeof st === "object" && !Array.isArray(st), "data/laws.json has a top-level sourceTitles object");
  for (const [u, t] of Object.entries(expectedSourceTitles)) {
    ok(st && st[u] === t, "sourceTitles[" + u + "] is \"" + t + "\" (got " + JSON.stringify(st && st[u]) + ")");
  }
  ok(st && Object.keys(st).length === Object.keys(expectedSourceTitles).length, "sourceTitles has exactly the " + Object.keys(expectedSourceTitles).length + " expected URLs (got " + (st ? Object.keys(st).length : "none") + ")");
  ok(!app.includes("sourceTitleOverrides"), "app.js no longer hardcodes sourceTitleOverrides");
  ok(!app.includes("cdn.ca9.uscourts.gov/datastore/opinions/2026/12/08/24-565.pdf"), "app.js no longer hardcodes the Baird opinion PDF URL");
  ok(/const sourceTitles = data\.sourceTitles \|\| \{\};/.test(app), "resolveSourceLinks reads data.sourceTitles || {}");

  ok(
    /if \(fromUser\) \{\s*jumpToViewTop\(\);\s*revealTab\(activeTab\);\s*\}/.test(app),
    "revealTab and jumpToViewTop run only on fromUser"
  );
  ok(
    /if \(!fromUser\) pinPageToTop\(\);/.test(app),
    "initial showView pins the page to the top"
  );
  ok(!/tab\.scrollIntoView\(/.test(app), "scrollIntoView is not used on tabs");
  ok(/history\.scrollRestoration = "manual"/.test(app), "scrollRestoration is manual on init");
  ok(/requestAnimationFrame\(\(\) => \{\s*pinPageToTop\(\);/.test(app), "rAF pin after first showView");

  ok(
    /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/.test(css),
    "tabs use a 3-column grid"
  );
  ok(/min-height:\s*44px/.test(css), "chips are at least 44px tall");
  ok(/background:\s*#e8c547/.test(css) && /color:\s*#111/.test(css), "active chip is gold with dark text");
  ok(!/\.tabs\s*\{[^}]*overflow-x:\s*auto/.test(css), "tab bar is not a horizontal scroller");
  ok(!/flex-wrap:\s*nowrap/.test(css), "tabs no longer force a single non-wrapping row");

  const labels = ["Ask", "California", "Oregon", "Nevada", "Washington", "Arizona", "Compare", "Litigation", "Updates"];
  for (const label of labels) {
    ok(html.includes(`>${label}</button>`), `HTML has ${label} tab`);
  }
  ok(/role="tablist"/.test(html) && (html.match(/role="tab"/g) || []).length === 9, "tablist with nine role=tab buttons");
  ok(/aria-selected="true"/.test(html) && /aria-selected="false"/.test(html), "aria-selected present on tabs");
}

function startServer() {
  const types = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json",
    ".png": "image/png",
  };
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = urlPath === "/" ? "/index.html" : urlPath;
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root)) {
      res.writeHead(403);
      return res.end();
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        return res.end("not found");
      }
      res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(PORT, "127.0.0.1", () => resolve(server)));
}

function rgbOf(color) {
  const m = String(color).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function isGold(color) {
  const rgb = rgbOf(color);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  return r > 200 && g > 160 && g < 230 && b < 100;
}

function isDarkText(color) {
  const rgb = rgbOf(color);
  if (!rgb) return false;
  return rgb[0] < 40 && rgb[1] < 40 && rgb[2] < 40;
}

async function metrics(page) {
  return page.evaluate(() => {
    const tabs = [...document.querySelectorAll(".tab")];
    const bar = document.querySelector(".tabs");
    const header = document.querySelector(".site-header");
    const stamp = document.querySelector(".reviewed-stamp");
    const h1 = document.querySelector(".site-header h1");
    const disclaimer = document.querySelector(".disclaimer");
    const main = document.querySelector(".main");
    const active = document.querySelector(".tab.active");
    const cs = (el) => getComputedStyle(el);
    const vis = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < innerHeight && r.left < innerWidth && r.right > 0;
    };
    const fits = (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1;
    const grid = bar ? cs(bar).gridTemplateColumns : "";
    return {
      scrollY: window.scrollY,
      scrollX: window.scrollX,
      docOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      bodyOverflowX: document.body.scrollWidth > document.body.clientWidth + 1,
      barOverflowX: bar ? bar.scrollWidth > bar.clientWidth + 1 : true,
      barDisplay: bar ? cs(bar).display : "",
      gridColumns: grid,
      gridColCount: grid.trim() ? grid.split(" ").filter(Boolean).length : 0,
      tabCount: tabs.length,
      labels: tabs.map((t) => t.textContent.trim()),
      tabHeights: tabs.map((t) => Math.round(t.getBoundingClientRect().height)),
      tabFits: Object.fromEntries(tabs.map((t) => [t.textContent.trim(), fits(t)])),
      tabAria: tabs.map((t) => ({
        view: t.dataset.view,
        selected: t.getAttribute("aria-selected"),
        tabIndex: t.tabIndex,
        active: t.classList.contains("active"),
      })),
      activeLabel: active ? active.textContent.trim() : null,
      activeBg: active ? cs(active).backgroundColor : null,
      activeColor: active ? cs(active).color : null,
      activeBorder: active ? cs(active).borderTopColor : null,
      headerTop: header ? header.getBoundingClientRect().top : null,
      headerVisible: vis(header) && vis(h1),
      stampVisible: vis(stamp),
      disclaimerVisible: vis(disclaimer),
      disclaimerTop: disclaimer ? disclaimer.getBoundingClientRect().top : null,
      mainPaddingTop: main ? parseFloat(cs(main).paddingTop) : 0,
      hash: location.hash,
      titleText: h1 ? h1.textContent.trim() : "",
      heading: document.querySelector(".state-hero h2, .ask-heading, .updates-heading, #view-litigation h2, .view h2")
        ? document.querySelector(".state-hero h2, .ask-heading, .updates-heading, #view-litigation h2, .view h2").textContent.trim()
        : (document.querySelector("main h2") || {}).textContent || "",
    };
  });
}

async function waitReady(page) {
  await page.waitForFunction(() => {
    const el = document.querySelector("#global-reviewed");
    return el && el.textContent && el.textContent.trim() !== "—";
  }, { timeout: 15000 });
  await page.waitForTimeout(80);
}

async function runBrowser() {
  const { chromium } = require(pwPath);
  const origin = `http://127.0.0.1:${PORT}`;
  const browser = await chromium.launch({ executablePath: chromePath });

  async function load(width, hash) {
    const page = await browser.newPage({
      viewport: { width, height: 800 },
      deviceScaleFactor: 2,
    });
    await page.goto(origin + (hash || "/"), { waitUntil: "networkidle" });
    await waitReady(page);
    // Give the second rAF pin a beat to settle
    await page.waitForTimeout(60);
    return page;
  }

  for (const width of [344, 411]) {
    // First load, no hash
    let page = await load(width, "/");
    let m = await metrics(page);
    ok(m.scrollY === 0, `${width} no-hash first load scrollY is 0 (got ${m.scrollY})`);
    ok(m.headerVisible, `${width} title is visible on first load`);
    ok(m.stampVisible, `${width} LAST REVIEWED stamp is visible on first load`);
    ok(m.headerTop !== null && m.headerTop >= -1 && m.headerTop < 8, `${width} header is at the top (top=${m.headerTop})`);
    ok(m.disclaimerTop > m.headerTop, `${width} disclaimer sits below the header, not at the very top`);
    ok(m.tabCount === 9, `${width} shows all nine chips`);
    ok(
      m.labels.join("|") === "Ask|California|Oregon|Nevada|Washington|Arizona|Compare|Litigation|Updates",
      `${width} chip labels in order`
    );
    ok(m.barDisplay === "grid" && m.gridColCount === 3, `${width} tab bar is a 3-column grid (${m.barDisplay}, ${m.gridColCount})`);
    ok(!m.docOverflowX && !m.bodyOverflowX && !m.barOverflowX, `${width} no horizontal overflow`);
    ok(m.tabHeights.every((h) => h >= 44), `${width} every chip is at least 44px tall (${m.tabHeights.join(",")})`);
    ok(m.tabFits.Washington, `${width} Washington fits inside its chip`);
    ok(m.tabFits.Litigation, `${width} Litigation fits inside its chip`);
    ok(Object.values(m.tabFits).every(Boolean), `${width} every chip label fits (${JSON.stringify(m.tabFits)})`);
    ok(isGold(m.activeBg) && isDarkText(m.activeColor), `${width} California chip is gold with dark text (bg=${m.activeBg}, color=${m.activeColor})`);
    ok(m.activeLabel === "California", `${width} default active chip is California`);
    ok(m.hash === "#ca", `${width} first load wrote #ca without scrolling`);
    ok(m.mainPaddingTop >= 16, `${width} clear space above content (padding-top=${m.mainPaddingTop})`);
    const outlined = await page.$$eval(".tab:not(.active)", (tabs) =>
      tabs.map((t) => {
        const cs = getComputedStyle(t);
        return { label: t.textContent.trim(), bg: cs.backgroundColor, border: cs.borderTopWidth, color: cs.color };
      })
    );
    ok(
      outlined.length === 8 && outlined.every((t) => parseFloat(t.border) >= 1 && !/rgb\(\s*232,\s*197,\s*71/.test(t.bg)),
      `${width} inactive chips are outlined, not filled gold`
    );
    await page.close();

    // First load with hashes
    for (const hash of ["#ca", "#wa", "#litigation"]) {
      page = await load(width, "/" + hash);
      m = await metrics(page);
      const expectLabel = { "#ca": "California", "#wa": "Washington", "#litigation": "Litigation" }[hash];
      ok(m.scrollY === 0, `${width} ${hash} first load scrollY is 0 (got ${m.scrollY})`);
      ok(m.headerVisible && m.stampVisible, `${width} ${hash} title and LAST REVIEWED stay on screen`);
      ok(m.activeLabel === expectLabel, `${width} ${hash} active chip is ${expectLabel} (got ${m.activeLabel})`);
      ok(isGold(m.activeBg) && isDarkText(m.activeColor), `${width} ${hash} active chip is gold with dark text`);
      await page.close();
    }

    // Tab change from a first load at the top
    page = await load(width, "/");
    await page.click("#tab-litigation");
    await page.waitForFunction(() => {
      const el = document.querySelector(".tab.active");
      if (!el || el.dataset.view !== "litigation") return false;
      const bg = getComputedStyle(el).backgroundColor;
      return /rgb\(\s*232,\s*197,\s*71\s*\)/.test(bg);
    });
    m = await metrics(page);
    ok(m.activeLabel === "Litigation", `${width} clicking Litigation selects it`);
    ok(m.hash === "#litigation", `${width} hash updates to #litigation`);
    ok(isGold(m.activeBg) && isDarkText(m.activeColor), `${width} Litigation chip is gold after click`);
    ok(m.scrollY === 0, `${width} tab change from the top does not scroll the page (scrollY=${m.scrollY})`);
    const selected = m.tabAria.filter((t) => t.selected === "true");
    const tabbable = m.tabAria.filter((t) => t.tabIndex === 0);
    ok(selected.length === 1 && selected[0].view === "litigation", `${width} only Litigation has aria-selected=true`);
    ok(tabbable.length === 1 && tabbable[0].view === "litigation", `${width} only the active chip is in the tab order`);

    // Keyboard: from Litigation (index 7), ArrowRight -> Updates; ArrowUp from Updates (8) -> Nevada (5)
    await page.locator("#tab-litigation").focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => document.querySelector(".tab.active")?.dataset.view === "updates");
    m = await metrics(page);
    ok(m.activeLabel === "Updates", `${width} ArrowRight from Litigation goes to Updates`);
    await page.keyboard.press("ArrowUp");
    await page.waitForFunction(() => document.querySelector(".tab.active")?.dataset.view === "az");
    m = await metrics(page);
    ok(m.activeLabel === "Arizona", `${width} ArrowUp from Updates goes to Arizona`);
    await page.close();
  }

  // Litigation impact label: decided cards say what the ruling means; others keep the old label
  for (const width of [390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, deviceScaleFactor: 2 });
    await page.goto(origin + "/#litigation", { waitUntil: "networkidle" });
    await waitReady(page);
    await page.waitForSelector("#case-rhode-v-bonta");
    const labels = await page.$$eval("#view-litigation .case-card", (cards) =>
      cards.map((card) => {
        const dts = [...card.querySelectorAll(".case-facts dt")];
        const dt = dts.find((d) => /^what (a|the) ruling/i.test(d.textContent.trim()));
        const outcome = [...card.classList].map((c) => c.match(/^outcome-(.+)$/)).find(Boolean);
        return {
          id: card.id.replace(/^case-/, ""),
          outcome: outcome ? outcome[1] : "",
          label: dt ? dt.textContent.trim() : null,
          shown: dt ? getComputedStyle(dt).textTransform : null,
        };
      })
    );
    for (const id of ["baird-v-bonta", "arnold-v-kotek"]) {
      const c = labels.find((l) => l.id === id);
      ok(!!c && c.outcome === "decided" && c.label === "What the ruling means", width + " decided card " + id + " labels its impact \"What the ruling means\" (got " + (c ? JSON.stringify(c) : "missing") + ")");
      ok(!!c && c.shown === "uppercase", width + " decided card " + id + " label renders uppercase (" + (c ? c.shown : "missing") + ")");
    }
    const rhode = labels.find((l) => l.id === "rhode-v-bonta");
    ok(!!rhode && rhode.outcome === "pending" && rhode.label === "What a ruling would change", width + " pending card rhode-v-bonta keeps \"What a ruling would change\" (got " + (rhode ? JSON.stringify(rhode) : "missing") + ")");
    const decidedWrong = labels.filter((l) => l.outcome === "decided" && l.label !== null && l.label !== "What the ruling means");
    const otherWrong = labels.filter((l) => l.outcome !== "decided" && l.label !== null && l.label !== "What a ruling would change");
    ok(decidedWrong.length === 0, width + " every decided card with an impact uses the new label (" + (decidedWrong.map((l) => l.id).join(",") || "none wrong") + ")");
    ok(otherWrong.length === 0, width + " every non-decided card with an impact keeps the old label (" + (otherWrong.map((l) => l.id).join(",") || "none wrong") + ")");
    await page.close();
  }

  // Empty impact (Yukutake, decided) shows no impact label; Q&A source titles for the Baird opinion PDF
  for (const width of [390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, deviceScaleFactor: 2 });
    await page.goto(origin + "/#litigation", { waitUntil: "networkidle" });
    await waitReady(page);
    const yuku = await page.$eval("#case-yukutake-v-lopez", (card) => ({
      decided: card.classList.contains("outcome-decided"),
      dts: [...card.querySelectorAll(".case-facts dt")].map((d) => d.textContent.trim()),
      dds: card.querySelectorAll(".case-facts dd").length,
      rulingText: /what (a|the) ruling/i.test(card.textContent),
    }));
    ok(yuku.decided && !yuku.rulingText && yuku.dts.length === yuku.dds, width + " Yukutake (decided, empty impact) shows no impact label (" + JSON.stringify(yuku) + ")");

    const bairdTitle = "Baird v. Bonta, 9th Cir. en banc opinion (Dec 8, 2026)";
    const pdf = "https://cdn.ca9.uscourts.gov/datastore/opinions/2026/12/08/24-565.pdf";
    for (const [q, slug] of [
      ["What's the status of California's ammo background checks (Rhode) and open-carry case (Baird)?", "qa-rhode-baird"],
      ["What major court cases could change carry or gun laws in these states?", "qa-litigation-overview"],
    ]) {
      await page.goto(origin + "/?n=" + Date.now() + "#ask", { waitUntil: "networkidle" });
      await waitReady(page);
      await page.fill("#ask-input", q);
      await page.locator(".ask-submit").click();
      await page.waitForSelector("#ask-results .result-card");
      const links = await page.$$eval("#ask-results .result-card", (cards, q) => {
        const card = cards.find((c) => c.querySelector(".result-title").textContent.trim() === q);
        return card ? [...card.querySelectorAll(".result-sources a")].map((a) => ({ text: a.textContent.trim(), href: a.getAttribute("href") })) : null;
      }, q);
      const hit = links && links.find((l) => l.href === pdf);
      ok(!!hit && hit.text === bairdTitle, width + " " + slug + " shows the Baird opinion PDF as \"" + bairdTitle + "\" (got " + JSON.stringify(hit) + ")");
      if (slug === "qa-rhode-baird") {
        const rhode = links && links.find((l) => l.href === "https://www.ca9.uscourts.gov/cases/en-banc/");
        ok(!!rhode && rhode.text === "Rhode v. Bonta — 9th Circuit (en banc)", width + " qa-rhode-baird keeps the Rhode link title (" + JSON.stringify(rhode) + ")");
      }
      const raw = links ? links.filter((l) => /^cdn\.ca9\.uscourts\.gov/.test(l.text)) : [];
      ok(raw.length === 0, width + " " + slug + " has no raw-URL source title");
    }
    await page.close();
  }

  // Rendered Q&A source links resolve their titles from data/laws.json sourceTitles
  const titleChecks = [
    ["What is the minimum age for a carry permit in CA / OR / NV / WA / AZ?", "qa-min-age"],
    ["Does this tracker cover magazine, roster, or assault-weapon laws?", "qa-ca-possession-scope"],
    ["Did California CCW renewal rules change in September 2026?", "qa-ca-renewal-sept2026"],
    ["Do California CCW fees and wait times differ by county?", "qa-county-ca"],
    ["What major court cases could change carry or gun laws in these states?", "qa-litigation-overview"],
    ["What's the status of California's ammo background checks (Rhode) and open-carry case (Baird)?", "qa-rhode-baird"],
  ];
  for (const width of [390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, deviceScaleFactor: 2 });
    for (const [q, slug] of titleChecks) {
      await page.goto(origin + "/?n=" + Date.now() + "#ask", { waitUntil: "networkidle" });
      await waitReady(page);
      await page.fill("#ask-input", q);
      await page.locator(".ask-submit").click();
      await page.waitForSelector("#ask-results .result-card");
      const links = await page.$$eval("#ask-results .result-card", (cards, q) => {
        const card = cards.find((c) => c.querySelector(".result-title").textContent.trim() === q);
        return card ? [...card.querySelectorAll(".result-sources a")].map((a) => ({ text: a.textContent.trim(), href: a.getAttribute("href") })) : null;
      }, q);
      const titled = (links || []).filter((l) => Object.prototype.hasOwnProperty.call(expectedSourceTitles, l.href));
      ok(titled.length > 0, width + " " + slug + " lists at least one sourceTitles URL (" + titled.length + ")");
      for (const l of titled) {
        ok(l.text === expectedSourceTitles[l.href], width + " " + slug + " renders " + l.href + " as \"" + expectedSourceTitles[l.href] + "\" (got \"" + l.text + "\")");
      }
      const rawish = (links || []).filter((l) => /^(leginfo\.legislature\.ca\.gov|www\.azleg\.gov|www\.sacsheriff\.com|www\.ocsheriff\.gov|[a-z]+\.permitium\.com|riversideca\.permitium\.com|cdn\.ca9\.uscourts\.gov)/.test(l.text));
      ok(rawish.length === 0, width + " " + slug + " shows no raw-URL titles for migrated sources (" + (rawish.map((l) => l.text).join(", ") || "none") + ")");
    }
    await page.close();
  }

  // Ask phone-width overflow: long raw URLs in update snippets must wrap (no horizontal scroll)
  for (const width of [390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, deviceScaleFactor: 2 });
    for (const q of ["Baird", "Dvonch", "26-769"]) {
      await page.goto(origin + "/?n=" + Date.now() + "#ask", { waitUntil: "networkidle" });
      await waitReady(page);
      await page.fill("#ask-input", q);
      await page.locator(".ask-submit").click();
      await page.waitForSelector("#ask-results .result-card");
      const m = await page.evaluate(() => {
        const iw = window.innerWidth;
        const cards = [...document.querySelectorAll("#ask-results .result-card")];
        const snippets = [...document.querySelectorAll("#ask-results .result-snippet")];
        const past = (els) => els.filter((el) => {
          const r = el.getBoundingClientRect();
          return r.right > iw + 0.5 || r.left < -0.5;
        }).length;
        const wide = (els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).length;
        return {
          iw,
          sw: document.documentElement.scrollWidth,
          cards: cards.length,
          snippets: snippets.length,
          cardsPast: past(cards),
          snippetsPast: past(snippets),
          cardsWide: wide(cards),
          snippetsWide: wide(snippets),
        };
      });
      const label = width + " Ask \"" + q + "\"";
      ok(m.cards > 0, label + " renders results (" + m.cards + " cards)");
      ok(m.sw <= m.iw, label + " no horizontal page overflow (scrollWidth " + m.sw + " <= innerWidth " + m.iw + ")");
      ok(m.cardsPast === 0 && m.cardsWide === 0, label + " no result card overflows the viewport (" + m.cardsPast + " past edge, " + m.cardsWide + " wider than box)");
      ok(m.snippets > 0 && m.snippetsPast === 0 && m.snippetsWide === 0, label + " no .result-snippet overflows the viewport (" + m.snippets + " snippets, " + m.snippetsPast + " past edge, " + m.snippetsWide + " wider than box)");
    }
    await page.close();
  }

  await browser.close();
}

(async () => {
  sourceChecks();
  const server = await startServer();
  try {
    await runBrowser();
  } finally {
    server.close();
  }
  if (fails) {
    console.log(`\n${fails} check(s) failed`);
    process.exit(1);
  }
  console.log("\nAll checks passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
