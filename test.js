"use strict";
// The harakat test: write the marks with a pen, or tap a letter and pick one, then Verify.
window.NurTest = (ctx) => {
  const { el, en, title, tokenLine, notice, write, lookup, say, main, reds } = ctx;
  const M = window.NurMarks;
  const HAND_KEY = "nur-tahara.hand", ONLY_KEY = "nur-tahara.endings";
  const draftKey = () => `nur-tahara.draft.${test.section.id}`;
  const SVG = "http://www.w3.org/2000/svg";
  const readJson = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
  const button = (label, onclick, cls = "plain") => el("button", { type: "button", className: cls, lang: "en", dir: "ltr", onclick }, label);
  const arabic = (text, cls) => el("div", { className: cls, lang: "ar", dir: "rtl" }, text);

  let samples = readJson(HAND_KEY)?.samples || {};
  let known = M.reader(samples);
  let test = null; // { section, only, words: Map key -> word, order: [word], undo: [], erase }

  /* ---------- pen, mouse and finger ---------- */

  // iPad browsers are built on WebKit, whose touch events say whether a touch is the Pencil. They are used there
  // instead of pointer events, and are cancelled so that Scribble and scrolling do not take the stroke.
  const saysStylus = typeof Touch !== "undefined" && "touchType" in Touch.prototype;

  function attachPen(area, { draw, stroke, tap, fingers = false }) {
    let pts = null, id = null, pen = false;
    const begin = (n, x, y, isPen) => { id = n; pen = isPen; pts = [[x, y]]; draw(pts); };
    const add = (x, y) => {
      const last = pts[pts.length - 1];
      if (Math.hypot(x - last[0], y - last[1]) < 0.5) return;
      pts.push([x, y]);
      draw(pts);
    };
    const end = () => {
      const done = pts;
      pts = id = null;
      draw(null);
      if (M.pathLength(done) < 4) tap(done[0][0], done[0][1], pen); else stroke(done);
      pen = false;
    };
    const mine = (e) => [...e.changedTouches].find((t) => t.identifier === id);
    const wanted = (t) => fingers || t.touchType === "stylus";
    area.addEventListener("touchstart", (e) => {
      if (!saysStylus) { if (pen || fingers) e.preventDefault(); return; }
      const t = [...e.changedTouches].find(wanted);
      if (!t) { if (pts) e.preventDefault(); return; } // a palm landing while writing
      e.preventDefault();
      if (pts) return;
      begin(t.identifier, t.clientX, t.clientY, true);
    }, { passive: false });
    area.addEventListener("touchmove", (e) => {
      if (pts) e.preventDefault();
      if (!saysStylus || !pts) return;
      const t = mine(e);
      if (t) add(t.clientX, t.clientY);
    }, { passive: false });
    for (const type of ["touchend", "touchcancel"]) {
      area.addEventListener(type, (e) => { if (saysStylus && pts && mine(e)) { e.preventDefault(); end(); } }, { passive: false });
    }
    area.addEventListener("pointerdown", (e) => {
      if (pts || e.button !== 0 || e.target.closest("button, a")) return;
      if (e.pointerType === "touch" ? !fingers || saysStylus : e.pointerType === "pen" && saysStylus) return;
      if (e.pointerType === "mouse") e.preventDefault();
      try { area.setPointerCapture(e.pointerId); } catch { /* still drawn while over the area */ }
      begin(e.pointerId, e.clientX, e.clientY, e.pointerType === "pen");
    });
    area.addEventListener("pointermove", (e) => {
      if (!pts || e.pointerId !== id) return;
      const all = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const p of all.length ? all : [e]) add(p.clientX, p.clientY);
    });
    for (const type of ["pointerup", "pointercancel"]) area.addEventListener(type, (e) => { if (pts && e.pointerId === id) end(); });
    // Finger taps come as clicks, so that a finger can still scroll.
    area.addEventListener("click", (e) => {
      if (fingers || e.target.closest("button, a") || e.pointerType === "mouse" || e.pointerType === "pen") return;
      tap(e.clientX, e.clientY, false);
    });
  }

  const inkPath = (pts) => {
    const line = document.createElementNS(SVG, "polyline");
    line.setAttribute("points", pts.map((p) => p.map((n) => n.toFixed(3)).join()).join(" "));
    return line;
  };
  function liveInk() {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", "live-ink");
    let line = null;
    return {
      svg,
      draw(pts) {
        if (!pts) { svg.replaceChildren(); line = null; return; }
        if (!line) svg.append(line = inkPath(pts));
        else line.setAttribute("points", pts.map((p) => p.join()).join(" "));
      },
    };
  }

  /* ---------- the small box beside a word ---------- */

  const card = el("div", { id: "card", hidden: true });
  document.body.append(card);
  let cardFor = null;
  function openCard(anchor, ...kids) {
    closeCard();
    cardFor = anchor;
    anchor.classList.add("picked");
    card.replaceChildren(...kids);
    card.hidden = false;
    const r = anchor.getBoundingClientRect(), w = card.offsetWidth, h = card.offsetHeight;
    const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, document.documentElement.clientWidth - w - 8));
    const below = r.bottom + 6, room = innerHeight - (test ? 70 : 0);
    const top = below + h < room || r.top - h - 6 < 0 ? below : r.top - h - 6;
    card.style.left = `${left + scrollX}px`;
    card.style.top = `${top + scrollY}px`;
  }
  function closeCard() {
    card.hidden = true;
    if (cardFor) cardFor.classList.remove("picked");
    cardFor = null;
    main.querySelectorAll(".spot").forEach((n) => n.remove());
  }
  document.addEventListener("pointerdown", (e) => {
    if (!card.hidden && !card.contains(e.target) && !e.target.closest(".tw, .w")) closeCard();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCard(); });

  function showWrong(anchor, key, wrote, label, onclick, extra) {
    const { token } = lookup(key);
    openCard(anchor,
      en("small", "You wrote"), arabic(wrote, "ar yours"),
      en("small", "Correct"), arabic(token.ar, "ar"),
      en("p", token.en || "", "gloss"),
      el("div", { className: "tools" }, button("Listen", () => say(token.ar)), button(label, () => { closeCard(); onclick(); }),
        ...(extra ? [button(extra.label, () => { closeCard(); extra.onclick(); })] : []), button("Close", closeCard)));
  }

  /* ---------- words on the page ---------- */

  const codesOf = (w) => w.ls.map((_, i) => w.ans[i] || "");
  const done = (w) => Boolean(w.result);
  const wrong = (w) => done(w) && w.result.bad.length + w.result.missed.length > 0;

  // The text of each letter as it should look now.
  function parts(w) {
    return w.ls.map((l, i) => {
      if (done(w) || (test.only && i !== w.end)) return l.base + l.raw;
      return l.base + M.showCode(w.ans[i] || "");
    });
  }
  function paint(w) {
    w.text.textContent = parts(w).join("");
    w.ink.replaceChildren(...(done(w) ? [] : w.strokes.map(inkPath)));
    w.el.classList.toggle("wrong", wrong(w));
    w.el.classList.toggle("right", done(w) && !wrong(w));
    w.el.querySelectorAll(".mark, .yours").forEach((n) => n.remove());
    if (!wrong(w)) return;
    for (const i of [...w.result.bad, ...w.result.missed]) w.el.append(box(w, i, "mark"));
    w.el.append(el("span", { className: "yours", lang: "ar", dir: "rtl" }, w.wrote));
  }

  // Where each letter sits, in letter sizes from the top left of the word.
  function measure(w) {
    const r = w.el.getBoundingClientRect(), size = parseFloat(getComputedStyle(w.el).fontSize);
    const node = w.text.firstChild, range = document.createRange();
    let at = 0;
    const boxes = parts(w).map((p) => {
      range.setStart(node, at);
      range.setEnd(node, at += p.length);
      const q = range.getBoundingClientRect();
      return [(q.left - r.left) / size, (q.right - r.left) / size];
    });
    return { r, size, boxes, base: (w.base.getBoundingClientRect().bottom - r.top) / size };
  }
  function box(w, i, cls) {
    const { boxes, base } = measure(w), [l, r] = boxes[i];
    const n = el("i", { className: cls });
    n.style.cssText = `left:${l - 0.03}em;width:${r - l + 0.06}em;top:${base - 1.15}em;height:1.75em`;
    return n;
  }

  function wordAt(x, y) {
    let best = null, min = Infinity;
    for (const w of test.order) {
      const r = w.el.getBoundingClientRect();
      const d = Math.max(r.left - x, 0, x - r.right) + 4 * Math.max(r.top - y, 0, y - r.bottom);
      if (d < min) { min = d; best = w; }
    }
    return best && min < parseFloat(getComputedStyle(best.el).fontSize) ? best : null;
  }

  /* ---------- writing ---------- */

  function changed(w, back) {
    test.undo.push(() => { back(); paint(w); });
    paint(w);
    saveDraftSoon();
  }
  function onStroke(pts) {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    if (test.erase) {
      for (const w of test.order) {
        if (done(w) || !w.strokes.length) continue;
        const { r, size } = measure(w);
        if (Math.max(...xs) < r.left - size || Math.min(...xs) > r.right + size || Math.max(...ys) < r.top || Math.min(...ys) > r.bottom) continue;
        const rub = pts.map(([x, y]) => [(x - r.left) / size, (y - r.top) / size]);
        const old = w.strokes, keep = old.filter((s) => !s.some((p) => rub.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.14)));
        if (keep.length < old.length) { w.strokes = keep; changed(w, () => { w.strokes = old; }); }
      }
      return;
    }
    const w = wordAt((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
    if (!w || done(w)) return;
    closeCard();
    const { r, size } = measure(w), old = w.strokes;
    w.strokes = [...old, M.slim(pts.map(([x, y]) => [(x - r.left) / size, (y - r.top) / size]))];
    changed(w, () => { w.strokes = old; });
  }
  function onTap(x, y, pen) {
    const w = wordAt(x, y);
    if (!w) { closeCard(); return; }
    if (done(w)) { if (wrong(w)) explain(w); else say(lookup(w.key).token.ar); return; }
    if (test.erase) {
      if (!w.strokes.length && !w.ans.some(Boolean)) return;
      const s = w.strokes, a = w.ans;
      w.strokes = []; w.ans = [];
      changed(w, () => { w.strokes = s; w.ans = a; });
      return;
    }
    if (pen) return; // resting the pen is not an answer
    const { r, size, boxes } = measure(w), at = (x - r.left) / size;
    const near = boxes.map(([a, b], i) => [i, Math.abs(at - (a + b) / 2)]).sort((a, b) => a[1] - b[1])[0][0];
    pick(w, test.only ? w.end : near);
  }

  const NAMES = [["a", "Fatha"], ["i", "Kasra"], ["u", "Damma"], ["o", "Sukun"], ["A", "Fathatan"], ["I", "Kasratan"], ["U", "Dammatan"], ["~", "Shadda"]];
  function pick(w, i) {
    const now = w.ans[i] || "";
    const set = (code) => {
      const old = w.ans;
      w.ans = codesOf(w);
      w.ans[i] = code;
      changed(w, () => { w.ans = old; });
    };
    const grid = el("div", { className: "marks" }, ...NAMES.map(([code, name]) => el("button", {
      type: "button", className: "ar", title: name, "aria-label": name, "aria-pressed": String(now.includes(code)),
      onclick: () => {
        const vowel = now.replace("~", ""), shadda = now.includes("~") ? "~" : "";
        if (code === "~") { set((shadda ? "" : "~") + vowel); pick(w, i); return; }
        set(shadda + code);
        const next = after(w, i);
        if (next) pick(...next); else closeCard();
      },
    }, `\u25cc${M.showCode(code)}`)));
    openCard(w.el, grid, el("div", { className: "tools" }, button("Clear", () => { set(""); pick(w, i); }), button("Close", closeCard)));
    w.el.append(box(w, i, "spot"));
  }
  // The next letter that could take a mark.
  function after(w, i) {
    if (!test.only) for (let n = i + 1; n < w.ls.length; n++) if (!w.ls[n].free && !/[اآى]/.test(w.ls[n].base)) return [w, n];
    const next = test.order.slice(test.order.indexOf(w) + 1).find((x) => !done(x));
    if (!next) return null;
    const r = next.el.getBoundingClientRect();
    if (r.bottom > innerHeight - 220) scrollBy({ top: r.height, behavior: "instant" });
    return [next, test.only ? next.end : Math.max(0, next.ls.findIndex((l) => !l.free && !/[اآى]/.test(l.base)))];
  }

  /* ---------- verify ---------- */

  function answer(w) {
    const out = codesOf(w);
    if (w.strokes.length) {
      const { boxes, base } = measure(w);
      const ink = M.read(w.strokes, w.ls, boxes, base, known, test.only ? w.end : -1);
      ink.forEach((code, i) => { if (!out[i]) out[i] = code; });
    }
    return out;
  }
  function settle(w, codes) {
    w.result = M.grade(w.ls, codes, test.only ? w.end : -1);
    const shown = w.ls.map((l, i) => (test.only && i !== w.end ? l.base + l.raw : l.base + M.showCode(w.result.codes[i])));
    w.wrote = shown.join("");
  }
  function verify() {
    closeCard();
    const tried = (w) => w.strokes.length || w.ans.some(Boolean);
    const last = test.order.reduce((n, w, i) => (!done(w) && tried(w) ? i : n), -1);
    if (last < 0) { notice("Write some harakat first, or tap a letter to pick one."); return; }
    const batch = test.order.slice(0, last + 1).filter((w) => !done(w));
    const codes = batch.map(answer); // read everything before the text changes
    batch.forEach((w, i) => settle(w, codes[i]));
    batch.forEach(paint);
    const bad = batch.filter(wrong);
    for (const w of bad) { w.before = reds.get(w.key); reds.set(w.key, w.wrote); }
    reds.save();
    test.undo = [];
    saveDraft();
    score();
    notice(bad.length ? `${batch.length - bad.length} right, ${bad.length} wrong. Tap a red word to see why.` : `All ${batch.length} right.`);
    if (bad.length) bad[0].el.scrollIntoView({ block: "center", behavior: "instant" });
  }
  function explain(w) {
    showWrong(w.el, w.key, w.wrote, "I wrote it right", () => {
      learn(w);
      w.result = { bad: [], missed: [], codes: w.ls.map((l) => l.code) };
      if (w.before) reds.set(w.key, w.before); else reds.delete(w.key);
      reds.save();
      paint(w);
      saveDraft();
      score();
    });
  }
  // A misread word with a single curl in it shows how this reader writes that curl.
  function learn(w) {
    const curls = w.strokes.filter((s) => { const seen = M.look(s, known); return seen && !seen.line; });
    const should = (test.only ? [w.ls[w.end]] : w.ls).flatMap((l) => (l.free ? [] : [...l.code].filter((c) => "uo~U".includes(c))));
    if (curls.length !== 1 || should.length !== 1 || should[0] === "U" || !samples[should[0]]) return;
    samples[should[0]] = [...samples[should[0]], curls[0]].slice(-8);
    keepHand();
  }
  function score() {
    const n = test.order.filter(done).length, bad = test.order.filter(wrong).length;
    toolbar.querySelector(".score").textContent = n ? `${n - bad} right, ${bad} wrong, ${test.order.length - n} left` : "";
  }

  /* ---------- keeping an unfinished page ---------- */

  let draftTimer = null;
  function saveDraftSoon() { clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 1200); }
  function saveDraft() {
    clearTimeout(draftTimer);
    draftTimer = null;
    if (!test) return;
    const words = {};
    for (const w of test.order) {
      if (done(w)) words[w.key] = { g: wrong(w) ? w.result.codes : 1, b: w.before };
      else if (w.strokes.length || w.ans.some(Boolean)) words[w.key] = { a: codesOf(w), s: w.strokes };
    }
    try {
      if (Object.keys(words).length) localStorage.setItem(draftKey(), JSON.stringify({ version: 1, only: test.only, words }));
      else localStorage.removeItem(draftKey());
    } catch { /* storage full: the page still works, it just will not survive a reload */ }
  }
  addEventListener("pagehide", () => { if (draftTimer) saveDraft(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden && draftTimer) saveDraft(); });

  function restoreDraft() {
    const d = readJson(draftKey());
    if (!d || d.version !== 1 || d.only !== test.only) return;
    for (const [key, x] of Object.entries(d.words)) {
      const w = test.words.get(key);
      if (!w) continue;
      if (x.g) { settle(w, x.g === 1 ? w.ls.map((l) => l.code) : x.g); w.before = x.b; }
      else { w.ans = x.a; w.strokes = x.s; }
    }
  }

  /* ---------- the page ---------- */

  const onlyBox = el("input", { type: "checkbox", id: "endings-only" });
  const eraseButton = button("Erase", () => setErase(!test.erase));
  const toolbar = el("div", { id: "test-tools", hidden: true, lang: "en", dir: "ltr" },
    button("Back", () => { location.hash = `#/s/${encodeURIComponent(test.section.id)}`; }),
    button("Undo", () => { closeCard(); const back = test.undo.pop(); if (back) { back(); saveDraftSoon(); } }),
    eraseButton,
    button("Start over", () => {
      if (!confirm("Clear everything written on this page and start again? Red words stay red.")) return;
      localStorage.removeItem(draftKey());
      open(test.section);
    }),
    button("My handwriting", () => teach()),
    el("label", {}, onlyBox, " Endings only"),
    en("span", "", "score"),
    button("Verify", verify, "plain go"));
  document.body.append(toolbar);
  onlyBox.addEventListener("change", () => {
    const started = test.order.some((w) => done(w) || w.strokes.length || w.ans.some(Boolean));
    if (started && !confirm("Changing this clears what is written on this page. Red words stay red.")) { onlyBox.checked = !onlyBox.checked; return; }
    localStorage.removeItem(draftKey());
    write(ONLY_KEY, onlyBox.checked);
    open(test.section);
  });
  function setErase(on) {
    test.erase = on;
    eraseButton.setAttribute("aria-pressed", String(on));
    closeCard();
  }

  function open(section) {
    close();
    test = { section, only: readJson(ONLY_KEY) === true, words: new Map(), order: [], undo: [], erase: false };
    onlyBox.checked = test.only;
    setErase(false);
    const area = el("div", { id: "test-area" });
    let page = null;
    for (const s of section.sentences) {
      const row = el("div", { className: "tline" });
      if (s.page !== page) { page = s.page; row.append(en("div", `p. ${page}`, "pagemark")); }
      row.append(tokenLine(s.words, (t, i) => {
        const ls = M.letters(t.ar), end = M.ending(ls);
        const text = el("span", { className: "tx" }), base = el("i", { className: "base" });
        const ink = document.createElementNS(SVG, "svg");
        ink.setAttribute("viewBox", "0 0 1 1");
        const node = el("span", { className: "tw", "data-key": `${s.id}:${i}` }, text, base, ink);
        const w = { key: `${s.id}:${i}`, el: node, text, base, ink, ls, end, ans: [], strokes: [], result: null, wrote: "" };
        // Nothing to test: a symbol, or a word whose ending has no mark.
        if (ls.every((l) => l.free) || (test.only && end < 0)) { text.textContent = t.ar; node.className = "tw plainword"; return node; }
        node.tabIndex = 0;
        node.setAttribute("role", "button");
        test.words.set(w.key, w);
        test.order.push(w);
        return node;
      }));
      // Keep the punctuation around a word on the same line as the word.
      for (const n of row.querySelectorAll(".tw")) {
        const keep = el("span", { className: "keep" }), pre = n.previousSibling, post = n.nextSibling;
        n.before(keep);
        keep.append(pre, n, post);
      }
      area.append(row);
    }
    const live = liveInk();
    area.append(live.svg);
    attachPen(area, { draw: live.draw, stroke: onStroke, tap: onTap });
    // Pencil users are asked for samples of their writing once, before the first stroke counts.
    let asked = Object.keys(samples).length > 0 || localStorage.getItem(HAND_KEY) !== null;
    area.addEventListener(saysStylus ? "touchstart" : "pointerdown", (e) => {
      const isPen = saysStylus ? e.changedTouches[0].touchType === "stylus" : e.pointerType === "pen";
      if (asked || !isPen) return;
      asked = true;
      teach();
    });
    area.addEventListener("keydown", (e) => {
      const w = (e.key === "Enter" || e.key === " ") && test.words.get(e.target.dataset?.key);
      if (!w) return;
      e.preventDefault();
      if (done(w)) { if (wrong(w)) explain(w); } else pick(w, test.only ? w.end : Math.max(0, w.ls.findIndex((l) => !l.free)));
    });
    main.replaceChildren(title("h1", section),
      en("p", `Harakat test: ${section.title_en}`, "sub"),
      en("p", "Write the marks with your pen, or tap a letter to pick one. Press Verify whenever you like: it checks everything up to the last word you wrote on, and counts blanks before that as missed.", "msg"),
      area);
    toolbar.hidden = false;
    document.body.classList.add("testing");
    restoreDraft();
    test.order.forEach(paint);
    score();
  }
  function close() {
    if (!test) { closeCard(); return; }
    if (draftTimer) saveDraft();
    closeCard();
    test = null;
    toolbar.hidden = true;
    document.body.classList.remove("testing");
  }
  // The red boxes are placed from the text's measurements, which move when the font arrives.
  document.fonts?.addEventListener("loadingdone", () => { if (test) test.order.filter(done).forEach(paint); });

  /* ---------- learning the reader's handwriting ---------- */

  const TEACH = [["u", "damma"], ["o", "sukun"], ["~", "shadda"]], TIMES = 3;
  const hand = el("dialog", { id: "hand-box", lang: "en", dir: "ltr" });
  document.body.append(hand);
  const keepHand = () => { write(HAND_KEY, { version: 1, samples }); known = M.reader(samples); };
  function teach() {
    const fresh = {};
    let step = 0;
    const ask = en("p", ""), sign = el("div", { className: "ar sign", lang: "ar", dir: "rtl" }), said = en("p", "", "msg");
    const live = liveInk(), pad = el("div", { id: "hand-pad" }, live.svg);
    const show = () => {
      const [code, name] = TEACH[step], n = (fresh[code] || []).length;
      ask.textContent = `Write a ${name} the way you normally do, in one stroke. ${n + 1} of ${TIMES}`;
      sign.textContent = `\u25cc${M.showCode(code)}`;
    };
    attachPen(pad, {
      fingers: true, draw: live.draw, tap: () => {},
      stroke: (pts) => {
        if (step >= TEACH.length) return;
        const [code] = TEACH[step];
        const seen = M.look(pts.map(([x, y]) => [x / 60, y / 60]), known);
        if (!seen || seen.line) { said.textContent = "That looked like a straight line. Please try again."; return; }
        said.textContent = "";
        (fresh[code] ||= []).push(M.slim(pts.map(([x, y]) => [x / 60, y / 60])));
        if (fresh[code].length === TIMES) step++;
        if (step < TEACH.length) { show(); return; }
        samples = fresh;
        keepHand();
        hand.close();
        notice("Saved. The test now reads your handwriting.");
      },
    });
    hand.replaceChildren(en("h2", "Teach it your handwriting"),
      en("p", "This helps tell damma, sukun and shadda apart. It takes nine quick marks and stays on this device."),
      ask, sign, pad, said,
      el("div", { className: "tools" }, button("Skip", () => {
        if (!localStorage.getItem(HAND_KEY)) write(HAND_KEY, { version: 1, samples });
        hand.close();
      })));
    show();
    if (!hand.open) hand.showModal();
  }

  return { open, close, showWrong, closeCard, isOpen: () => Boolean(test) };
};
