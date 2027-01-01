"use strict";
(() => {
  const VERSION = new URL(document.currentScript.src).search; // "?v=..." from index.html, so no old copy of a file is mixed in
  const DATA_FILES = ["nur-al-idah-tahara.json", "nur-al-idah-part2.json"]; // Part 1, Part 2
  const SETTINGS_KEY = "nur-tahara.settings";
  const FLAGS_KEY = "nur-tahara.flags";
  const PROGRESS_KEY = "nur-tahara.progress";
  const LEDGER_KEY = "nur-tahara.sync";
  const REDS_KEY = "nur-tahara.reds";
  const FLAGS_VERSION = 2;
  // Version 1 flags were made before missing words were added inside these two sentences.
  // Flags from that position onward move along by the number of words added.
  const MOVED_SINCE_V1 = { n4: { from: 11, by: 2 }, un2: { from: 28, by: 1 } };
  const PART_NAMES = ["Part 1: Taharah", "Part 2: Zakah, Fitr, Hajj"];
  const SIZES = [1.35, 1.6, 1.9, 2.25, 2.7, 3.2]; // rem

  const $ = (id) => document.getElementById(id);
  const main = $("main"), bar = $("bar"), nav = $("nav"), tip = $("tip");

  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k in n && k !== "lang" && k !== "dir") n[k] = v;
      else n.setAttribute(k, v);
    }
    n.append(...kids);
    return n;
  }
  const en = (tag, text, cls = "") => el(tag, { className: cls, lang: "en", dir: "ltr" }, text);

  let noticeTimer;
  function notice(text) {
    $("notice").textContent = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { $("notice").textContent = ""; }, 8000);
  }

  /* ---------- storage ---------- */

  const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch { notice("This browser would not save that. Export your flags before closing."); return false; }
  }

  const CHOICES = {
    harakat: ["on", "off"], translation: ["off", "click", "always"],
    wordclick: ["listen", "flag", "both"], theme: ["auto", "light", "dark"],
  };
  const settings = { harakat: "on", translation: "click", wordclick: "both", size: 2, theme: "auto" };

  function loadSettings() {
    let s;
    try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY)); } catch { /* use defaults */ }
    if (!isObject(s)) return;
    for (const [name, allowed] of Object.entries(CHOICES)) if (allowed.includes(s[name])) settings[name] = s[name];
    if (Number.isInteger(s.size) && SIZES[s.size]) settings.size = s.size;
  }

  // Stored and exported as { version: 2, flags: { "b3:5": { at: <ms> } } }
  let flags = new Map();
  let flagsWritable = true, flagsMissing = false;

  function parseFlags(obj) {
    if (!isObject(obj) || ![1, FLAGS_VERSION].includes(obj.version) || !isObject(obj.flags)) return null;
    const out = new Map();
    for (const [key, f] of Object.entries(obj.flags)) {
      if (!/^[^:]+:\d+$/.test(key)) continue;
      const [id, index] = key.split(":");
      const moved = obj.version === 1 && Object.hasOwn(MOVED_SINCE_V1, id) ? MOVED_SINCE_V1[id] : null;
      const place = moved && Number(index) >= moved.from ? `${id}:${Number(index) + moved.by}` : key;
      out.set(place, { at: isObject(f) && Number.isFinite(f.at) ? f.at : 0 });
    }
    return out;
  }
  const packFlags = () => ({ version: FLAGS_VERSION, flags: Object.fromEntries(flags) });

  function loadFlags() {
    let raw = null;
    try { raw = localStorage.getItem(FLAGS_KEY); }
    catch { notice("Storage is blocked in this browser, so flags will not be kept."); }
    flagsMissing = raw === null;
    if (raw === null) { flags = new Map(); return; }
    let parsed = null;
    try { parsed = parseFlags(JSON.parse(raw)); } catch { /* handled below */ }
    if (parsed) { flags = parsed; return; }
    // Unknown version or damaged: keep the original under another key, never overwrite it.
    flags = new Map();
    flagsMissing = true;
    const backup = `${FLAGS_KEY}.backup-${Date.now()}`;
    try {
      localStorage.setItem(backup, raw);
      localStorage.removeItem(FLAGS_KEY);
      notice(`Saved flags are in a format this version cannot read. They are kept in localStorage as ${backup}.`);
    } catch {
      flagsWritable = false;
      notice("Saved flags are in a format this version cannot read. New flags will not be saved, so the old ones stay safe.");
    }
  }

  function saveFlags() {
    if (flagsWritable) write(FLAGS_KEY, packFlags());
    $("count").textContent = knownFlags().length;
    track();
  }

  // Words written with wrong harakat in the test. They stay until the reader clears them.
  // Stored as { version: 1, reds: { "b3:5": "<the word as it was written>" } }
  let reds = new Map();
  let redsMissing = false;
  const validRed = (key, v) => /^[^:]+:\d+$/.test(key) && typeof v === "string" && v.length < 100;

  function loadReds() {
    let r = null;
    try { r = JSON.parse(localStorage.getItem(REDS_KEY)); } catch { /* start fresh */ }
    redsMissing = !isObject(r) || r.version !== 1 || !isObject(r.reds);
    reds = new Map(redsMissing ? [] : Object.entries(r.reds).filter(([key, v]) => validRed(key, v)));
  }
  const writeReds = () => write(REDS_KEY, { version: 1, reds: Object.fromEntries(reds) });
  function saveReds() {
    writeReds();
    refreshReds();
    track();
  }

  // Where the reader stopped, and which sections are finished.
  // Stored as { version: 1, spot: "<sentence id>", done: { "<section id>": <ms> } }
  let spot = null;
  let done = new Map();

  function loadProgress() {
    let p;
    try { p = JSON.parse(localStorage.getItem(PROGRESS_KEY)); } catch { /* start fresh */ }
    if (!isObject(p) || p.version !== 1) p = {};
    spot = sentenceById.has(p.spot) ? p.spot : null;
    done = new Map(Object.entries(isObject(p.done) ? p.done : {}));
  }
  const packProgress = () => ({ version: 1, spot, done: Object.fromEntries(done) });

  let spotTimer = null;
  function writeSpot() {
    if (spotTimer === null) return;
    clearTimeout(spotTimer);
    spotTimer = null;
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(packProgress())); } catch { /* not worth interrupting reading */ }
    track();
  }
  function saveSpot(sid) {
    if (sid === spot) return;
    spot = sid;
    clearTimeout(spotTimer);
    spotTimer = setTimeout(writeSpot, 400);
  }
  addEventListener("pagehide", writeSpot);

  /* ---------- data ---------- */

  let sections = []; // of both parts, in the order of the book
  const inPart = (part) => sections.filter((s) => s.part === part);
  const sentenceById = new Map(); // id -> { sentence, section }

  async function loadData() {
    try {
      return { parts: await Promise.all(DATA_FILES.map(async (file) => {
        const r = await fetch(file, { cache: "no-cache" });
        if (!r.ok) throw new Error(r.status);
        return r.json();
      })) };
    } catch {
      await new Promise((ok, fail) => {
        document.head.append(el("script", { src: "data.js" + VERSION, onload: ok, onerror: fail }));
      });
      if (!window.NUR_DATA) throw new Error("data.js is empty");
      return window.NUR_DATA;
    }
  }

  let bookParts = [];
  function prepare(data) {
    bookParts = data.parts;
    const bareTitles = window.NUR_TITLES_BARE || {};
    const all = data.parts.flatMap((p, part) => p.sections.map((s, n) => ({ ...s, part, n })));
    sections = all.map((s, i) => {
      // A sentence can sit on a page that its section's own list leaves out. Page numbers may be missing (null).
      const pages = [...new Set([...s.pages, ...s.sentences.map((x) => x.page)])].filter((p) => p != null).sort((a, b) => a - b);
      const section = { ...s, i, pages, title_bare: s.title_ar_bare || bareTitles[s.id] || s.title_ar };
      s.sentences.forEach((sentence, j) => {
        // Pages after this one that no later sentence starts on must be the tail of this sentence.
        const next = s.sentences[j + 1];
        const last = pages.filter((p) => p > sentence.page && (!next || p < next.page)).pop();
        sentenceById.set(sentence.id, { sentence, section, last: last || sentence.page });
      });
      return section;
    });
  }

  const pageLabel = (a, b) => (a == null ? "" : a === b ? `p. ${a}` : `pp. ${a}-${b}`);
  const sectionPages = (s) => pageLabel(s.pages[0], s.pages[s.pages.length - 1]);

  function lookup(key) {
    const cut = key.lastIndexOf(":");
    const hit = sentenceById.get(key.slice(0, cut));
    const index = Number(key.slice(cut + 1));
    const token = hit && hit.sentence.words[index];
    return token && token.word ? { ...hit, index, token } : null;
  }
  const knownFlags = () => [...flags].map(([key, f]) => ({ key, at: f.at, ...lookup(key) })).filter((f) => f.token);

  /* ---------- Arabic text that follows the harakat toggle ---------- */

  const variants = new WeakMap();
  function arText(node, ar, bare) {
    variants.set(node, { ar, bare });
    node.classList.add("h");
    node.textContent = settings.harakat === "on" ? ar : bare;
    return node;
  }
  function refreshHarakat() {
    for (const n of document.querySelectorAll(".h")) {
      const v = variants.get(n);
      if (v) n.textContent = settings.harakat === "on" ? v.ar : v.bare;
    }
  }
  const title = (tag, s, cls = "ar") => arText(el(tag, { className: cls, lang: "ar", dir: "rtl" }), s.title_ar, s.title_bare);

  // Builds one line of tokens. makeWord(token, index) supplies the element for real words.
  function tokenLine(words, makeWord) {
    const p = el("p", { className: "text", lang: "ar", dir: "rtl" });
    words.forEach((t, i) => {
      if (i) p.append(" ");
      p.append(t.pre, t.word ? makeWord(t, i) : arText(el("span"), t.ar, t.bare), t.post);
    });
    return p;
  }

  /* ---------- reading view ---------- */

  let route = { view: "read", section: null };
  const revealed = new Set();

  function renderReading(s) {
    const body = [
      title("h1", s),
      en("p", [s.title_en, sectionPages(s)].filter(Boolean).join(", "), "sub"),
    ];
    let page = null;
    for (const sentence of s.sentences) {
      const key = `${sentence.id}:`;
      const box = el("article", { className: "sentence", "data-sid": sentence.id });
      if (sentence.page !== page) {
        page = sentence.page;
        box.append(en("div", `p. ${page}`, "pagemark"));
      }
      const line = tokenLine(sentence.words, (t, i) => arText(el("span", {
        className: "w", role: "button", tabIndex: 0,
        "data-key": key + i, "aria-pressed": String(flags.has(key + i)),
      }), t.ar, t.bare));
      line.append(el("button", {
        type: "button", className: "more", lang: "en", dir: "ltr",
        "aria-controls": `en-${sentence.id}`, "aria-label": "Translation",
      }, "EN"));
      const trans = en("p", sentence.en, "en");
      trans.id = `en-${sentence.id}`;
      box.append(line, trans);
      body.push(box);
    }
    const pager = el("nav", { className: "pager", "aria-label": "Previous and next section" });
    for (const [n, label] of [[sections[s.i - 1], "Previous"], [sections[s.i + 1], "Next"]]) {
      pager.append(n ? el("a", { href: `#/s/${encodeURIComponent(n.id)}` }, en("small", label), title("span", n)) : el("span"));
    }
    const doneButton = el("button", {
      type: "button", className: "plain done", lang: "en", dir: "ltr",
      onclick: () => {
        if (!done.delete(s.id)) done.set(s.id, Date.now());
        write(PROGRESS_KEY, packProgress());
        track();
        refreshDone();
      },
    });
    body.push(el("div", { className: "donerow" }, doneButton, en("span", "", "donecount")), pager);
    main.replaceChildren(...body);
    refreshTranslations();
    refreshDone();
    refreshReds();
  }

  function refreshTranslations() {
    document.documentElement.dataset.translation = settings.translation;
    for (const box of main.querySelectorAll(".sentence")) {
      const open = settings.translation === "always" || (settings.translation === "click" && revealed.has(box.dataset.sid));
      box.querySelector(".en").hidden = !open;
      const more = box.querySelector(".more");
      more.hidden = settings.translation !== "click";
      more.setAttribute("aria-expanded", String(open));
    }
  }

  // Red words in the order of the book, as { key, section }.
  function redWords() {
    const out = [];
    if (reds.size) for (const section of sections) for (const s of section.sentences) s.words.forEach((t, i) => {
      if (t.word && reds.has(`${s.id}:${i}`)) out.push({ key: `${s.id}:${i}`, section });
    });
    return out;
  }
  function refreshReds() {
    const list = redWords();
    for (const w of main.querySelectorAll(".w")) w.classList.toggle("red", reds.has(w.dataset.key));
    $("next-red").hidden = !list.length;
    $("red-count").textContent = list.length;
    for (const a of nav.querySelectorAll("a")) {
      const n = list.filter((x) => x.section.id === a.dataset.id).length;
      a.querySelector(".reds").textContent = n ? `${n} red` : "";
    }
  }
  // Goes to the next red word after the last one visited, or after the place on screen.
  let lastRed = null;
  function nextRed() {
    const list = redWords();
    if (!list.length) return;
    let at = list.findIndex((x) => x.key === lastRed) + 1;
    if (!at) {
      const here = new Map([...main.querySelectorAll(".w.red")].map((w) => [w.dataset.key, w.getBoundingClientRect().top]));
      at = list.findIndex((x) => (x.section === route.section ? (here.get(x.key) ?? -1) > bar.offsetHeight : x.section.i > route.section.i));
    }
    const { key, section } = list[at] || list[0];
    lastRed = key;
    const hash = `#/s/${encodeURIComponent(section.id)}/${encodeURIComponent(key)}`;
    if (location.hash === hash) go(false); else location.hash = hash;
  }

  const wordCount = (s) => s.sentences.reduce((n, x) => n + x.words.filter((t) => t.word).length, 0);
  function refreshDone() {
    const part = route.section ? route.section.part : 0, list = inPart(part);
    const finished = list.filter((s) => done.has(s.id));
    const share = finished.reduce((n, s) => n + wordCount(s), 0) / list.reduce((n, s) => n + wordCount(s), 0);
    const percent = finished.length === list.length ? 100 : Math.min(99, Math.round(share * 100));
    const summary = `Part ${part + 1}: ${finished.length} of ${list.length} sections done, ${percent}% of the text`;
    for (const n of document.querySelectorAll(".donecount")) n.textContent = summary;
    for (const a of nav.querySelectorAll("a")) {
      a.querySelector(".tick").textContent = done.has(a.dataset.id) ? "✓ Done" : "";
    }
    const button = main.querySelector(".done");
    if (!button) return;
    const isDone = done.has(route.section.id);
    button.setAttribute("aria-pressed", String(isDone));
    button.textContent = isDone ? "✓ Section done" : "Mark section as done";
  }

  function toggleFlag(key) {
    if (flags.has(key)) flags.delete(key);
    else flags.set(key, { at: Date.now() });
    saveFlags();
  }
  function refreshFlagMarks() {
    for (const w of main.querySelectorAll(".w")) w.setAttribute("aria-pressed", String(flags.has(w.dataset.key)));
  }

  let pressed = [0, 0];
  main.addEventListener("pointerdown", (e) => { pressed = [e.clientX, e.clientY]; }, { passive: true });
  main.addEventListener("click", (e) => {
    const w = e.target.closest(".w");
    if (w) {
      // Dragging over part of a word highlights it; that is not a click.
      if (!getSelection().isCollapsed && e.detail && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > 6) return;
      if (settings.wordclick !== "flag") say(lookup(w.dataset.key).token.ar);
      if (reds.has(w.dataset.key)) { openRed(w); return; }
      if (settings.wordclick !== "listen") {
        toggleFlag(w.dataset.key);
        w.setAttribute("aria-pressed", String(flags.has(w.dataset.key)));
      }
      return;
    }
    const box = e.target.closest(".sentence");
    if (!box || settings.translation !== "click" || e.target.closest(".en")) return;
    if (!getSelection().isCollapsed) return; // the user was selecting text
    const id = box.dataset.sid;
    if (!revealed.delete(id)) revealed.add(id);
    refreshTranslations();
  });
  // A red word shows the mistake instead of changing its orange flag, which gets a button there.
  function openRed(w) {
    const key = w.dataset.key;
    hideTip();
    test.showWrong(w, key, reds.get(key), "Clear red", () => { reds.delete(key); saveReds(); }, {
      label: flags.has(key) ? "Remove orange" : "Mark orange",
      onclick: () => { toggleFlag(key); refreshFlagMarks(); },
    });
  }
  main.addEventListener("keydown", (e) => {
    if (!e.target.matches(".w") || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    if (!e.repeat) e.target.click();
  });

  /* ---------- word audio: one recording per distinct word, made by make-audio/make-audio.py ---------- */

  // FNV-1a of the word with its harakat, same as name() in make-audio.py
  function audioName(word) {
    let h = 0x811c9dc5;
    for (const b of new TextEncoder().encode(word)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
    return h.toString(16).padStart(8, "0");
  }
  const player = new Audio();
  function say(word) {
    player.src = `audio/${audioName(word)}.mp3`;
    player.play().catch((err) => {
      if (err.name !== "AbortError") console.info("No sound for this word yet."); // AbortError: another word was clicked
    });
  }

  /* ---------- word tooltip: word.en only, nothing when it is null ---------- */

  let tipFor = null;
  function showTip(w) {
    hideTip();
    const gloss = lookup(w.dataset.key)?.token.en;
    if (!gloss) return;
    tipFor = w;
    tip.textContent = gloss;
    tip.hidden = false;
    w.setAttribute("aria-describedby", "tip");
    const r = w.getClientRects()[0], t = tip.getBoundingClientRect();
    const left = r.left + r.width / 2 - t.width / 2;
    tip.style.left = `${Math.max(8, Math.min(left, document.documentElement.clientWidth - t.width - 8))}px`;
    const above = r.top - t.height - 6;
    tip.style.top = `${above > bar.offsetHeight ? above : r.bottom + 6}px`;
  }
  function hideTip() {
    if (tipFor) tipFor.removeAttribute("aria-describedby");
    tipFor = null;
    tip.hidden = true;
  }
  for (const type of ["mouseover", "focusin"]) {
    main.addEventListener(type, (e) => { const w = e.target.closest(".w"); if (w) showTip(w); else hideTip(); });
  }
  main.addEventListener("mouseleave", hideTip);
  main.addEventListener("focusout", hideTip);

  /* ---------- review view ---------- */

  function renderReview() {
    const list = knownFlags().sort((a, b) => b.at - a.at);
    const importer = el("input", { type: "file", accept: ".json,application/json", hidden: true });
    importer.addEventListener("change", () => importFlags(importer.files[0]));
    const button = (label, onclick, disabled = false) =>
      el("button", { type: "button", className: "plain", lang: "en", dir: "ltr", onclick, disabled }, label);

    const h1 = en("h1", "Review");
    h1.style.textAlign = "left";
    const tools = el("div", { className: "tools", dir: "rtl" },
      button("Clear all", clearAll, !flags.size), button("Import", () => importer.click()),
      button("Export", exportFlags, !flags.size), importer);
    const body = [h1, tools];

    if (!list.length) body.push(en("p", "No flagged words yet. While reading, click any word you misread and it will be listed here.", "msg"));
    const missing = flags.size - list.length;
    if (missing) body.push(en("p", `${missing} saved flag(s) point to words that are not in this copy of the text. They are kept, and included in exports.`, "msg"));

    // Newest first throughout: a section's place is set by its newest flag.
    const groups = new Map();
    for (const f of list) {
      if (!groups.has(f.section)) groups.set(f.section, []);
      groups.get(f.section).push(f);
    }
    const both = new Set([...groups.keys()].map((s) => s.part)).size > 1;
    let part = null;
    for (const [s, items] of [...groups].sort((a, b) => a[0].part - b[0].part)) {
      if (both && s.part !== part) body.push(en("h2", PART_NAMES[part = s.part], "parthead"));
      const g = el("section", { className: "group" }, title("h2", s), en("p", s.title_en, "sub"));
      for (const f of items) {
        g.append(el("article", { className: "flagrow" },
          el("div", { className: "flaghead" },
            el("button", { type: "button", className: "flagword", lang: "ar", dir: "rtl", title: "Listen", onclick: () => say(f.token.ar) }, f.token.ar),
            el("a", { href: `#/s/${encodeURIComponent(s.id)}/${encodeURIComponent(f.key)}`, lang: "en", dir: "ltr", title: "Open in the text" }, pageLabel(f.sentence.page, f.last) || "Open in the text"),
            button("Unflag", (e) => unflagRow(f.key, e.currentTarget))),
          tokenLine(f.sentence.words, (t, i) => arText(el("span", { className: i === f.index ? "hit" : "" }), t.ar, t.bare)),
          en("p", f.sentence.en, "en")));
      }
      body.push(g);
    }
    main.replaceChildren(...body);
  }

  function unflagRow(key, btn) {
    const at = [...main.querySelectorAll(".flagrow .plain")].indexOf(btn);
    const y = scrollY;
    flags.delete(key);
    saveFlags();
    renderReview();
    scrollTo({ top: y, behavior: "instant" });
    const left = main.querySelectorAll(".flagrow .plain");
    (left[Math.min(at, left.length - 1)] || main.querySelector("h1")).focus({ preventScroll: true });
  }

  function clearAll() {
    if (!confirm(`Remove all ${flags.size} flags${cloudUser ? " on all your synced devices" : ""}? This cannot be undone unless you have exported them.`)) return;
    flags.clear();
    saveFlags();
    renderReview();
  }

  function exportFlags() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(packFlags(), null, 2)], { type: "application/json" }));
    const d = new Date(), two = (n) => String(n).padStart(2, "0");
    const a = el("a", { href: url, download: `nur-tahara-flags-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // Import adds to what is already flagged and never removes anything.
  async function importFlags(file) {
    if (!file) return;
    let incoming = null;
    try { incoming = parseFlags(JSON.parse(await file.text())); } catch { /* handled below */ }
    if (!incoming) { notice("That is not a flag file this site can read. Nothing was changed."); return; }
    let added = 0, skipped = 0;
    for (const [key, f] of incoming) {
      if (!lookup(key)) { skipped++; continue; }
      if (!flags.has(key)) added++;
      flags.set(key, { at: Math.max(f.at, flags.get(key)?.at || 0) });
    }
    saveFlags();
    if (route.view === "review") renderReview(); else refreshFlagMarks();
    notice(`Import done. New flags: ${added}.` + (skipped ? ` Skipped, not in the text: ${skipped}.` : ""));
  }

  /* ---------- bar ---------- */

  function buildNav() {
    nav.replaceChildren(en("p", "", "donecount"), ...PART_NAMES.map((_, part) => el("ol", { "data-part": part }, ...inPart(part).map((s) => el("li", {},
      el("a", { href: `#/s/${encodeURIComponent(s.id)}`, "data-id": s.id },
        title("span", s), en("span", s.title_en, "t-en"), el("span", { className: "pg", lang: "en", dir: "ltr" }, en("span", "", "reds"), en("span", "", "tick"), sectionPages(s))))))));
    refreshDone();
    refreshReds();
  }
  function openNav(open) {
    nav.hidden = !open;
    $("nav-toggle").setAttribute("aria-expanded", String(open));
    if (open) nav.querySelector("[aria-current]")?.scrollIntoView({ block: "center" });
  }
  // The tabs: each part opens at the section last read in it on this visit, or at its first unfinished one.
  const lastIn = [];
  function refreshTabs() {
    const { section, view } = route;
    lastIn[section.part] = section;
    for (const b of $("parts").querySelectorAll("button")) {
      if (view !== "review" && Number(b.dataset.part) === section.part) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    }
    for (const ol of nav.querySelectorAll("ol")) ol.hidden = Number(ol.dataset.part) !== section.part;
    refreshDone();
  }
  $("parts").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || !sections.length) return;
    const part = Number(b.dataset.part);
    if (route.view !== "review" && route.section.part === part) { openNav(nav.hidden); return; }
    const list = inPart(part), to = lastIn[part] || list.find((s) => !done.has(s.id)) || list[0];
    location.hash = `#/s/${encodeURIComponent(to.id)}`;
  });
  $("nav-toggle").addEventListener("click", () => openNav(nav.hidden));
  nav.addEventListener("click", (e) => { if (e.target.closest("a")) openNav(false); });
  document.addEventListener("click", (e) => { if (!nav.hidden && !bar.contains(e.target)) openNav(false); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    hideTip();
    if (!nav.hidden) { openNav(false); $("nav-toggle").focus(); }
  });
  $("review-toggle").addEventListener("click", () => {
    location.hash = route.view === "review" ? `#/s/${encodeURIComponent(route.section.id)}` : "#/review";
  });

  $("test").addEventListener("click", () => {
    location.hash = `#/${route.view === "test" ? "s" : "t"}/${encodeURIComponent(route.section.id)}`;
  });
  $("next-red").addEventListener("click", nextRed);

  function refreshPage() {
    if (route.view !== "read") return;
    // The current sentence is the last one whose top has passed under the bar.
    const line = bar.offsetHeight + 60;
    let current = null;
    for (const box of main.querySelectorAll(".sentence")) {
      if (current && box.getBoundingClientRect().top > line) break;
      current = box;
    }
    if (!current) return;
    const { sentence, last } = sentenceById.get(current.dataset.sid);
    $("where-page").textContent = pageLabel(sentence.page, last);
    if (moved) saveSpot(sentence.id);
  }

  // The saved spot changes only once the reader moves, not because a page was opened.
  let moved = false, resumed = null;
  function toSpot() {
    resumed?.scrollIntoView({ block: "start", behavior: "instant" });
    refreshPage();
  }
  for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    addEventListener(type, () => { moved = true; resumed = null; }, { passive: true, capture: true });
  }
  // The Arabic font can arrive after the text is placed and push it down.
  document.fonts?.addEventListener("loadingdone", () => { if (resumed) toSpot(); });
  let ticking = false;
  addEventListener("scroll", () => {
    hideTip();
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { ticking = false; refreshPage(); });
  }, { passive: true });
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--bar", `${bar.offsetHeight}px`);
    refreshPage();
  }).observe(bar);

  function applySettings() {
    const root = document.documentElement;
    root.style.setProperty("--ar-size", `${SIZES[settings.size]}rem`);
    if (settings.theme === "auto") delete root.dataset.theme; else root.dataset.theme = settings.theme;
    for (const group of ["harakat", "translation", "wordclick", "theme"]) {
      for (const b of $(group).querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === settings[group]));
    }
    $("smaller").disabled = settings.size === 0;
    $("larger").disabled = settings.size === SIZES.length - 1;
    refreshHarakat();
    refreshTranslations();
  }

  // Changing harakat, size or translation reflows the text, so hold the reader's place.
  function change(name, value) {
    const top = bar.offsetHeight;
    const anchor = scrollY > 0 && [...main.querySelectorAll(".w, .tw, .flagrow")].find((n) => n.getBoundingClientRect().top >= top);
    const before = anchor && anchor.getBoundingClientRect().top;
    settings[name] = value;
    write(SETTINGS_KEY, settings);
    track();
    hideTip();
    applySettings();
    if (anchor) scrollBy({ top: anchor.getBoundingClientRect().top - before, behavior: "instant" });
    refreshPage();
  }
  for (const group of ["harakat", "translation", "wordclick", "theme"]) {
    $(group).addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) change(group, b.dataset.v); });
  }
  $("smaller").addEventListener("click", () => change("size", Math.max(0, settings.size - 1)));
  $("larger").addEventListener("click", () => change("size", Math.min(SIZES.length - 1, settings.size + 1)));

  /* ---------- routing: #/s/<section>[/<word key>], #/t/<section> for the harakat test, and #/review ---------- */

  const test = window.NurTest({
    el, en, title, tokenLine, notice, write, lookup, say, main,
    reds: { get: (k) => reds.get(k), set: (k, v) => reds.set(k, v), delete: (k) => reds.delete(k), save: saveReds },
  });

  const ask = window.NurAsk({
    el, en, main, sentenceById,
    sections: () => sections, parts: () => bookParts,
    commentary: async () => {
      if (!window.NUR_COMMENTARY) await new Promise((ok, fail) => document.head.append(el("script", { src: "commentary.js" + VERSION, onload: ok, onerror: fail })));
      return window.NUR_COMMENTARY;
    },
    reading: () => route.view === "read",
    allowed: () => Boolean(cloudUser),
    generate: (request) => cloud.generate(request),
  });

  function go(first) {
    hideTip();
    test.close();
    ask.close();
    openNav(false);
    const [, view, id, key] = location.hash.split("/").map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
    const saved = sentenceById.get(spot);
    const section = sections.find((s) => s.id === id) || route.section || (saved && saved.section) || sections[0];
    const resume = first || route.view !== "read"; // opening the site, or coming back from Review or a test
    if (!first) { moved = true; resumed = null; }
    route = { view: view === "review" ? "review" : view === "t" ? "test" : "read", section };
    const review = route.view === "review";

    if (review) {
      $("where-ar").classList.remove("h");
      $("where-ar").textContent = "المراجعة";
      $("where-en").textContent = "Flagged words";
      $("where-page").textContent = "";
      $("review-toggle").setAttribute("aria-current", "page");
      renderReview();
    } else {
      arText($("where-ar"), section.title_ar, section.title_bare);
      $("where-en").textContent = `${section.n + 1} of ${inPart(section.part).length}: ${section.title_en}`;
      $("review-toggle").removeAttribute("aria-current");
      if (route.view === "test") { $("where-page").textContent = ""; test.open(section); }
      else renderReading(section);
    }
    if (route.view === "test") $("test").setAttribute("aria-current", "page"); else $("test").removeAttribute("aria-current");
    refreshTabs();
    for (const a of nav.querySelectorAll("a")) {
      if (!review && a.dataset.id === section.id) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    const target = key && [...main.querySelectorAll(".w")].find((w) => w.dataset.key === key);
    if (target) {
      target.scrollIntoView({ block: "center", behavior: "instant" });
      target.focus({ preventScroll: true });
    } else if (resume && route.view === "read" && saved && saved.section === section && saved.sentence !== section.sentences[0]) {
      resumed = [...main.querySelectorAll(".sentence")].find((b) => b.dataset.sid === spot);
      toSpot();
      if (first) notice(`Back where you left off: ${pageLabel(saved.sentence.page, saved.last) || section.title_en}`);
    } else if (!first) {
      scrollTo({ top: 0, behavior: "instant" });
      const h = main.querySelector("h1");
      h.tabIndex = -1;
      h.focus({ preventScroll: true });
    }
    refreshPage();
  }

  /* ---------- sync between devices ---------- */

  // The ledger holds every synced item with the time it last changed: { v: value or null if removed, t: <ms> }.
  // Merging two devices keeps the newer change of each item. It is kept while signed out too, so that
  // changes made before signing in, or offline, carry the right time.
  // Font size and theme stay separate on each device.
  const SYNCED_SETTINGS = ["harakat", "translation", "wordclick"];

  function loadLedger() {
    try {
      const l = JSON.parse(localStorage.getItem(LEDGER_KEY));
      if (isObject(l) && l.version === 1 && isObject(l.items)) return l;
    } catch { /* start fresh */ }
    return { version: 1, uid: null, on: false, items: {}, fresh: true };
  }
  function saveLedger(l) {
    delete l.fresh;
    return write(LEDGER_KEY, l);
  }

  function validItem(key, x) {
    if (!isObject(x) || !Number.isFinite(x.t)) return false;
    const [kind, name] = [key.slice(0, key.indexOf("/")), key.slice(key.indexOf("/") + 1)];
    if (kind === "flag") return /^[^:]+:\d+$/.test(name) && (x.v === null || Number.isFinite(x.v));
    if (kind === "red") return x.v === null || validRed(name, x.v);
    if (kind === "done") return name !== "" && (x.v === null || Number.isFinite(x.v));
    if (kind === "set") return SYNCED_SETTINGS.includes(name) && CHOICES[name].includes(x.v);
    return key === "spot" && typeof x.v === "string";
  }

  function localValues() {
    const m = new Map();
    for (const [key, f] of flags) m.set(`flag/${key}`, f.at);
    for (const [key, v] of reds) m.set(`red/${key}`, v);
    for (const [id, at] of done) m.set(`done/${id}`, Number.isFinite(at) ? at : 0);
    if (spot) m.set("spot", spot);
    for (const name of SYNCED_SETTINGS) m.set(`set/${name}`, settings[name]);
    return m;
  }

  // Notes in the ledger whatever differs from it, then sends it if signed in.
  function track() {
    const l = loadLedger(), now = Date.now(), local = localValues();
    let changed = Boolean(l.fresh);
    const put = (key, v) => {
      const old = l.items[key];
      // On the very first run the real time is known only for flags and finished sections.
      const t = l.fresh ? Math.max(1, typeof v === "number" ? v : 1) : Math.max(now, old ? old.t + 1 : 0);
      l.items[key] = { v, t };
      changed = true;
    };
    for (const [key, v] of local) if (!l.items[key] || l.items[key].v !== v) put(key, v);
    for (const [key, x] of Object.entries(l.items)) {
      if (x.v !== null && /^(flag|red|done)\//.test(key) && !local.has(key)) put(key, null);
    }
    if (!changed) return;
    saveLedger(l);
    if (cloudUser) schedulePush(3000);
  }

  // Puts ledger items into the page's own state. Returns what kinds changed.
  function adopt(entries) {
    const kinds = new Set();
    for (const [key, { v }] of entries) {
      const cut = key.indexOf("/"), kind = cut < 0 ? key : key.slice(0, cut), name = key.slice(cut + 1);
      if (kind === "flag") { if (v === null) flags.delete(name); else flags.set(name, { at: v }); }
      else if (kind === "red") { if (v === null) reds.delete(name); else reds.set(name, v); }
      else if (kind === "done") { if (v === null) done.delete(name); else done.set(name, v); }
      else if (kind === "set") settings[name] = v;
      else if (sentenceById.has(v)) spot = v;
      else continue;
      kinds.add(kind);
    }
    if (kinds.has("flag") && flagsWritable) write(FLAGS_KEY, packFlags());
    if (kinds.has("red")) writeReds();
    if (kinds.has("done") || kinds.has("spot")) write(PROGRESS_KEY, packProgress());
    if (kinds.has("set")) write(SETTINGS_KEY, settings);
    return kinds;
  }

  function startLedger() {
    const l = loadLedger();
    // Flags that vanished from storage or cannot be read were not removed by the reader.
    if (flagsMissing) adopt(Object.entries(l.items).filter(([key, x]) => key.startsWith("flag/") && x.v !== null && validItem(key, x)));
    if (redsMissing) adopt(Object.entries(l.items).filter(([key, x]) => key.startsWith("red/") && x.v !== null && validItem(key, x)));
    track();
  }

  // On equal times both devices must pick the same winner, so compare the values.
  const beats = (x, y) => x.t > y.t || (x.t === y.t && x.v !== y.v && String(x.v) > String(y.v));
  const newer = (from, than) => Object.entries(from).filter(([key, x]) => validItem(key, x) && !(validItem(key, than[key]) && !beats(x, than[key])));

  function receive(saved) {
    if (saved && saved.flagsVersion !== FLAGS_VERSION) {
      stopListening();
      cloudState("Refresh the page to keep syncing");
      return;
    }
    writeSpot();
    const l = loadLedger(), items = saved && isObject(saved.items) ? saved.items : {};
    const incoming = newer(items, l.items);
    if (incoming.length) {
      const before = spot;
      for (const [key, x] of incoming) l.items[key] = { v: x.v, t: x.t };
      saveLedger(l);
      const kinds = adopt(incoming);
      $("count").textContent = knownFlags().length;
      const deep = location.hash.split("/").length > 3;
      if (kinds.has("set")) applySettings();
      if (kinds.has("spot") && spot !== before && route.view === "read" && !deep && (!moved || document.hidden)) {
        // Nobody is reading here right now, so go to where the other device stopped.
        moved = false;
        route.section = sentenceById.get(spot).section;
        history.replaceState(null, "", `#/s/${encodeURIComponent(route.section.id)}`);
        go(true);
      } else if (route.view === "review") {
        const y = scrollY;
        renderReview();
        scrollTo({ top: y, behavior: "instant" });
      } else refreshFlagMarks();
      refreshReds();
      refreshDone();
    }
    if (newer(l.items, items).length) schedulePush(300); else cloudState("Synced");
  }

  let cloud = null, cloudUser = null, unlisten = null, pushTimer = null;

  function cloudState(text) {
    // The button has room for one word; the box gives the full message.
    $("sync").textContent = !cloudUser ? "Sync" : ["Synced", "Saving", "Syncing", "Offline"].includes(text) ? text : "Sync !";
    $("sync-state").textContent = cloudUser ? `${text}. Signed in as ${cloudUser.email}.` : text;
    $("sync-in").hidden = Boolean(cloudUser);
    $("sync-out").hidden = !cloudUser;
    $("sync-in").disabled = !cloud;
  }
  function stopListening() {
    if (unlisten) unlisten();
    unlisten = null;
    clearTimeout(pushTimer);
    pushTimer = null;
  }

  function schedulePush(ms) {
    if (!unlisten) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, ms);
    cloudState(navigator.onLine ? "Saving" : "Offline");
  }
  async function push() {
    clearTimeout(pushTimer);
    pushTimer = null;
    if (!unlisten) return;
    try {
      await cloud.push(cloudUser.uid, (saved) => {
        if (saved && saved.flagsVersion !== FLAGS_VERSION) return null;
        const send = newer(loadLedger().items, saved && isObject(saved.items) ? saved.items : {});
        return send.length ? { flagsVersion: FLAGS_VERSION, items: Object.fromEntries(send) } : null;
      });
      if (cloudUser && unlisten && !pushTimer) cloudState("Synced");
    } catch (err) {
      console.warn("Sync:", err.code || err);
      if (!unlisten) return;
      schedulePush(30000);
      cloudState(navigator.onLine ? "Not saved yet" : "Offline");
    }
  }
  addEventListener("online", () => { if (unlisten) schedulePush(300); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { writeSpot(); if (pushTimer) push(); }
    else if (unlisten) moved = false; // coming back to this device: follow the other one until the reader moves
  });

  async function connectCloud() {
    if (cloud) return;
    cloudState("Connecting");
    try {
      if (!window.NurCloud) await new Promise((ok, fail) => document.head.append(el("script", { src: "sync.js" + VERSION, onload: ok, onerror: fail })));
      cloud = await window.NurCloud;
    } catch (err) {
      console.warn("Sync:", err);
      window.NurCloud = undefined;
      cloudState("Could not reach the sync service. Check your connection, then close and open this box to retry.");
      return;
    }
    cloud.onUser((user) => {
      stopListening();
      cloudUser = null;
      const l = loadLedger();
      if (!user) { cloudState(l.on ? "You have been signed out. Sign in again to keep syncing." : "Not signed in."); return; }
      if (l.uid && l.uid !== user.uid && !confirm("The progress on this device was synced with a different account. Add it to this account?")) {
        cloud.signOut();
        return;
      }
      cloudUser = user;
      l.uid = user.uid;
      l.on = true;
      saveLedger(l);
      cloudState("Syncing");
      const failed = (err) => {
        console.warn("Sync:", err.code || err);
        stopListening();
        cloudState("Sync stopped. Refresh the page to try again");
      };
      unlisten = cloud.listen(user.uid, receive, failed);
    });
  }

  $("sync").addEventListener("click", () => {
    $("sync-box").showModal();
    if (location.protocol === "file:") $("sync-state").textContent = "Syncing works on the website, not on this offline copy.";
    else connectCloud();
  });
  $("sync-close").addEventListener("click", () => $("sync-box").close());
  $("sync-in").addEventListener("click", () => cloud.signIn().catch((err) => {
    if (["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(err.code)) return;
    console.warn("Sync:", err.code || err);
    $("sync-state").textContent = err.code === "auth/admin-restricted-operation" ? "This site is not taking new accounts."
      : err.code === "auth/popup-blocked"
      ? "The browser blocked the sign-in window. Allow pop-ups for this site and try again."
      : "Sign-in did not work. Please try again.";
  }));
  $("sync-out").addEventListener("click", async () => {
    await push();
    const l = loadLedger();
    l.on = false;
    saveLedger(l);
    cloud.signOut();
  });

  /* ---------- start ---------- */

  loadSettings();
  applySettings();
  loadData().then((data) => {
    prepare(data);
    loadFlags();
    loadReds();
    loadProgress();
    startLedger();
    history.scrollRestoration = "manual"; // go() puts the reader back at the saved spot
    $("count").textContent = knownFlags().length;
    buildNav();
    go(true);
    addEventListener("hashchange", () => go(false));
    if (loadLedger().on && location.protocol !== "file:") connectCloud();
    // Keep two open tabs from overwriting each other's flags and progress.
    addEventListener("storage", (e) => {
      if (e.key === PROGRESS_KEY || e.key === null) { loadProgress(); refreshDone(); }
      if (e.key === REDS_KEY || e.key === null) { loadReds(); refreshReds(); }
      if (e.key !== FLAGS_KEY && e.key !== null) return;
      loadFlags();
      $("count").textContent = knownFlags().length;
      if (route.view === "review") renderReview(); else refreshFlagMarks();
    });
  }).catch((err) => {
    console.error(err);
    main.replaceChildren(en("p", `Could not load the text. ${DATA_FILES.join(" and ")}, or data.js, must sit beside index.html.`, "msg"));
  });
})();
