"use strict";
// Reading and grading harakat. No page code here, so it can be tested on its own with node.
// A mark is written as a short code: "~" for shadda, then one vowel letter:
// a fatha, i kasra, u damma, o sukun, A fathatan, I kasratan, U dammatan. "" is no mark.
(function (root) {
  const TO_CODE = { "\u064e": "a", "\u0650": "i", "\u064f": "u", "\u0652": "o", "\u064b": "A", "\u064d": "I", "\u064c": "U", "\u0651": "~" };
  const FROM_CODE = Object.fromEntries(Object.entries(TO_CODE).map(([k, v]) => [v, k]));
  const IS_MARK = /[\u064b-\u0652\u0670]/;

  // "رَبِّ" -> [{ base, code, free }]. A free letter is never graded.
  function letters(word) {
    const out = [];
    for (const ch of word) {
      if (!IS_MARK.test(ch)) { out.push({ base: ch, raw: "" }); continue; }
      out[out.length - 1].raw += ch;
    }
    out.forEach((l, i) => {
      const has = (c) => l.raw.includes(c);
      const vowel = [...l.raw].map((c) => TO_CODE[c]).find((c) => c && c !== "~") || "";
      l.code = (has("\u0651") ? "~" : "") + vowel;
      l.free = has("\u0670") // small alif: written differently from book to book
        || !/[\u0621-\u064a]/.test(l.base)
        || (i === 0 && l.base === "ا" && !l.code); // joining alif: the vowel is said but not written
    });
    // The name Allah is printed without marks in places.
    const bare = out.map((l) => l.base).join(""), at = bare.indexOf("لله");
    if (at >= 0) for (const l of out.slice(at, at + 2)) if (!l.code || l.raw.includes("\u0670")) l.free = true;
    return out;
  }
  const showCode = (code) => [...code].filter((c) => c !== "~").map((c) => FROM_CODE[c]).join("") + (code.includes("~") ? FROM_CODE["~"] : "");
  const showWord = (ls, codes) => ls.map((l, i) => l.base + showCode(codes[i] || "")).join("");

  // The letter that carries the ending, or -1.
  function ending(ls) {
    for (let i = ls.length - 1; i >= 0; i--) if (ls[i].code && !ls[i].free) return i;
    return -1;
  }

  // wrote: array of codes. only: grade just this letter. Returns { bad: [letter numbers], missed: [..], codes }.
  function grade(ls, wrote, only = -1) {
    const w = ls.map((_, i) => wrote[i] || "");
    if (only < 0) {
      // A mark that landed on the letter next door, which has none in the book, belongs to its neighbour.
      ls.forEach((l, i) => {
        if (l.code || !w[i]) return;
        for (const n of [i - 1, i + 1]) {
          if (!ls[n] || !ls[n].code) continue;
          if (!w[n] && w[i] === ls[n].code) { w[n] = w[i]; w[i] = ""; return; }
          // The shadda on the letter and its vowel next door, or the other way round.
          const both = (w[n] + w[i]).includes("~") ? "~" + (w[n] + w[i]).replace("~", "") : "";
          if (w[n] && both === ls[n].code) { w[n] = both; w[i] = ""; return; }
        }
      });
    }
    const bad = [], missed = [];
    ls.forEach((l, i) => {
      if (l.free || (only >= 0 && i !== only) || w[i] === l.code) return;
      if (!l.code && w[i] === "o") return; // a sukun on a long vowel is not a mistake
      (w[i] ? bad : missed).push(i);
    });
    return { bad, missed, codes: w };
  }

  /* ---------- reading pen strokes ---------- */

  const N = 24;
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const pathLength = (pts) => pts.reduce((s, p, i) => (i ? s + dist(p, pts[i - 1]) : 0), 0);

  function resample(pts, n = N) {
    const step = pathLength(pts) / (n - 1), out = [pts[0]];
    if (!(step > 0)) return Array.from({ length: n }, () => pts[0]);
    let gone = 0, prev = pts[0];
    for (let i = 1; i < pts.length;) {
      const d = dist(prev, pts[i]);
      if (gone + d >= step && d > 0) {
        const t = (step - gone) / d;
        prev = [prev[0] + t * (pts[i][0] - prev[0]), prev[1] + t * (pts[i][1] - prev[1])];
        out.push(prev);
        gone = 0;
      } else { gone += d; prev = pts[i]; i++; }
    }
    while (out.length < n) out.push(pts[pts.length - 1]);
    return out.slice(0, n);
  }
  function shape(pts) {
    const p = resample(pts), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
    const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
    const cx = xs.reduce((a, b) => a + b) / N, cy = ys.reduce((a, b) => a + b) / N;
    return p.map((q) => [(q[0] - cx) / size, (q[1] - cy) / size]);
  }
  // Point-cloud matching ($P): the direction the pen moved does not matter, only the shape.
  function cloud(a, b, start) {
    const used = new Array(N).fill(false);
    let sum = 0, i = start;
    do {
      let min = Infinity, at = 0;
      for (let j = 0; j < N; j++) if (!used[j]) { const d = dist(a[i], b[j]); if (d < min) { min = d; at = j; } }
      used[at] = true;
      sum += (1 - ((i - start + N) % N) / N) * min;
      i = (i + 1) % N;
    } while (i !== start);
    return sum;
  }
  function difference(a, b) {
    let min = Infinity;
    for (let i = 0; i < N; i += 5) min = Math.min(min, cloud(a, b, i), cloud(b, a, i));
    return min;
  }

  const arc = (cx, cy, rx, ry, from, to, n = 16) => Array.from({ length: n + 1 }, (_, i) => {
    const t = (from + ((to - from) * i) / n) * Math.PI / 180;
    return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)];
  });
  const comma = (r, tail, lean) => [...arc(0, 0, r, r, 60, -300), [r * 0.7, r * 1.2], [r * 0.1 - lean / 2, r + tail / 2], [-lean, r + tail]];
  // y grows downwards, as on the page
  const BUILT_IN = {
    o: [arc(0, 0, 1, 1, -90, 270), arc(0, 0, 1.2, 0.9, -90, 250), arc(0, 0, 0.8, 1, -60, 240)],
    u: [comma(0.5, 1, 0.8), comma(0.4, 1.2, 1), comma(0.45, 0.7, 1.2), comma(0.35, 0.8, 0.5),
      [...arc(0, 0, 0.5, 0.5, 30, -230), [0.3, 0.1], [0.45, 0.5], [0, 1], [-0.7, 1.3]]],
    "~": [
      [[1, -0.5], [0.85, 0.2], [0.5, 0.4], [0.15, 0.2], [0.05, -0.4], [-0.1, 0.2], [-0.45, 0.4], [-0.85, 0.2], [-1, -0.5]],
      [[1, -0.5], [0.55, 0.5], [0.05, -0.4], [-0.5, 0.5], [-1, -0.5]],
      [[1, -0.3], [0.8, 0.3], [0.45, 0.3], [0.3, -0.2], [0.15, 0.3], [-0.2, 0.35], [-0.4, -0.2], [-0.6, 0.35], [-1, 0.2]],
    ],
    U: [[...comma(0.4, 0.8, 0.7), [-0.9, 0.7], [-1.1, 0.4], [-1.3, 0.9], [-1.7, 1.2]],
      [...comma(0.4, 0.6, 0.6), ...comma(0.4, 0.8, 0.7).map(([x, y]) => [x - 1.2, y])]],
  };

  // samples: { o: [strokes], u: [...], "~": [...], U: [...] } from the reader's own hand. They replace the built-in shapes.
  function reader(samples = {}) {
    const known = [];
    for (const code of Object.keys(BUILT_IN)) {
      const own = samples[code] || [];
      for (const s of own.length ? own : BUILT_IN[code]) known.push({ code, points: shape(s) });
    }
    return known;
  }

  const TINY = 0.03; // of the letter size: a touch, not a stroke
  // What one stroke looks like: { line } or scores for each curl, best first.
  function look(pts, known) {
    const len = pathLength(pts);
    if (len < TINY) return null;
    if (dist(pts[0], pts[pts.length - 1]) / len > 0.86) return { line: true };
    const p = shape(pts), best = {};
    for (const k of known) best[k.code] = Math.min(best[k.code] ?? Infinity, difference(p, k.points));
    return { line: false, scores: Object.entries(best).sort((a, b) => a[1] - b[1]) };
  }

  const kinds = (code) => [...code].map((c) => (c === "A" ? "a" : c === "I" ? "i" : c === "U" ? "u" : c));

  // strokes: arrays of [x, y] in the same units as boxes ([left, right] for each letter) and base (height of the
  // baseline), where 1 is the letter size. Returns the code read for each letter.
  // When a stroke is between two letters or two shapes, the reading that fits the book is preferred,
  // so that untidy writing is not counted as a wrong answer.
  function read(strokes, ls, boxes, base, known, only = -1) {
    const got = ls.map(() => []);
    for (const pts of strokes) {
      const seen = look(pts, known);
      if (!seen) continue;
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
      let options = seen.line ? [y < base - 0.12 ? "a" : "i"]
        : seen.scores.filter(([, d]) => d <= seen.scores[0][1] * 1.12).map(([c]) => c);
      let at = only;
      if (only < 0) {
        const far = boxes.map(([l, r], i) => [i, Math.max(l - x, 0, x - r) + 0.3 * Math.abs(x - (l + r) / 2)]).sort((a, b) => a[1] - b[1]);
        const near = far.filter(([, d]) => d - far[0][1] < 0.12).map(([i]) => i);
        const fits = (i) => options.some((o) => {
          const need = kinds(ls[i].code), k = kinds(o)[0];
          const have = got[i].filter((s) => kinds(s.code)[0] === k).length;
          return need.includes(k) && have < (/[AIU]/.test(ls[i].code) && k !== "~" ? 2 : 1);
        });
        at = near.find(fits) ?? far[0][0];
      }
      const code = options.find((o) => ls[at].code.includes(o) || (o === "u" && ls[at].code.includes("U"))) || options[0];
      got[at].push({ code, x, y });
    }
    // Letters stacked on each other (the kha and mim of khumus): both marks can land on one letter.
    // Hand the extra one to the letter touching it, if that one still has nothing of its kind.
    if (only < 0) ls.forEach((l, i) => {
      for (const k of kinds(l.code)) {
        if (got[i].some((m) => kinds(m.code)[0] === k)) continue;
        for (const j of [i - 1, i + 1]) {
          if (!ls[j] || ls[j].free) continue;
          const same = got[j].filter((m) => kinds(m.code)[0] === k);
          if (same.length <= (k !== "~" && /[AIU]/.test(ls[j].code) ? 2 : 1)) continue;
          const mark = same.sort((a, b) => (j > i ? b.x - a.x : a.x - b.x))[0]; // right to left: the earlier letter is further right
          if (Math.max(boxes[i][0] - mark.x, mark.x - boxes[i][1], 0) > 0.25) continue;
          got[j].splice(got[j].indexOf(mark), 1);
          got[i].push(mark);
          break;
        }
      }
    });
    return got.map((marks, i) => {
      if (!marks.length) return "";
      const shadda = marks.find((m) => m.code === "~");
      const vowels = marks.filter((m) => m.code !== "~");
      // Many people write the kasra just under the shadda instead of under the letter.
      if (shadda) for (const m of vowels) if (m.code === "a" && m.y > shadda.y) m.code = "i";
      const last = vowels[vowels.length - 1];
      if (!last) return "~";
      const twice = vowels.filter((m) => m.code === last.code).length > 1;
      // Tanwin comes only at the end of a word, so elsewhere two lines are one line written twice.
      const end = i === ls.length - 1 || (i === ls.length - 2 && /[اى]/.test(ls[i + 1].base));
      let v = last.code;
      if (twice && end) v = { a: "A", i: "I", u: "U" }[v] || v;
      if (v === "U" && !end) v = "u";
      return (shadda ? "~" : "") + v;
    });
  }

  // Fewer points, rounded, for keeping an unfinished page.
  const slim = (pts) => (pts.length > N ? resample(pts) : pts).map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);

  root.NurMarks = { letters, showCode, showWord, ending, grade, reader, read, look, slim, pathLength };
})(typeof window === "undefined" ? globalThis : window);
