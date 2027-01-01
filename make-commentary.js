// Builds commentary.js, the explanations that Ask AI reads, from the two OpenITI text files:
//   node make-commentary.js <maraqi file> <tahtawi file>
// Only needed again if the cutting below changes. Afterwards run make-data.js.
// The explanation is kept word for word. Left out: the matn printed above it, page and editor's marks.
const fs = require("fs"), path = require("path");
const [maraqiFile, tahtawiFile] = process.argv.slice(2);
const read = (f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const from = (t, a, b) => { const i = t.indexOf(a); if (i < 0) throw Error("missing " + a); const j = b ? t.indexOf(b, i) : t.length; if (j < 0) throw Error("missing " + b); return t.slice(i, j); };

// Running text as [page, letters]; a page's number stands at its end.
function pages(text) {
  const out = [];
  let matn = false, buf = "";
  const t = text.replace(/\n~~/g, " ").replace(/<span (?:ms\d+ )?class="matn">/g, "\u0001").replace(/<span (?:ms\d+ )?class="matn-hr">\s*<\/span>/g, "").replace(/<\/span>/g, "\u0002").replace(/\s*\bms\d+\b\s*/g, " ");
  for (const piece of t.split(/(PageV\d+P\d+|\u0001|\u0002)/)) {
    if (piece === "\u0001") matn = true;
    else if (piece === "\u0002") matn = false;
    else if (/^PageV/.test(piece)) { out.push([+piece.match(/P(\d+)$/)[1], buf]); buf = ""; }
    else if (!matn) buf += piece;
  }
  if (buf.trim()) out.push([null, buf]);
  for (const [i, p] of out.entries()) if (p[0] === null) p[0] = out[i - 1][0] + 1;
  return out.map(([n, s]) => [n, s.split("\n").filter((l) => !/^### /.test(l)).map((l) => l.replace(/^# ?/, "")).join(" ")
    .replace(/\[[^\]]*:[^\]]*\]/g, "").replace(/- \d+ -|\[?\d+\]?/g, " ").replace(/\.{3,}|\u061f \u061f/g, " ").replace(/\s+/g, " ").trim()]);
}
// Cuts the running text in front of `mark`, then joins neighbours until a passage is long enough to make sense.
function passages(list, prefix, mark, size) {
  let all = "";
  const starts = [];
  for (const [n, s] of list) if (s) { starts.push([all.length, n]); all += s + " "; }
  const pageAt = (i) => starts.filter((x) => x[0] <= i).pop()[1];
  const out = [];
  let at = 0, cur = "", begin = 0;
  const flush = () => { if (cur.trim()) out.push([`${prefix}${out.length + 1}`, pageAt(begin), cur.trim()]); cur = ""; };
  for (const bit of all.split(mark)) {
    if (cur && cur.length + bit.length > size) flush();
    if (!cur) begin = at;
    cur += bit; at += bit.length;
  }
  flush();
  if (out.map((x) => x[2]).join("").replace(/\s/g, "") !== all.replace(/\s/g, "")) throw Error("text lost while cutting");
  return out;
}

const maraqi = passages(pages(from(read(maraqiFile), "### | \u0643\u062a\u0627\u0628 \u0627\u0644\u0637\u0647\u0627\u0631\u0629", "### | \u0643\u062a\u0627\u0628 \u0627\u0644\u0635\u0644\u0627\u0629").replace(/^/, '<span class="matn">')), "mf", /(?= "\u0648" )|(?<=\. )|(?= "[^" ]+ [^"]+")/, 420);
const tahtawi = passages(pages(from(read(tahtawiFile), "### | \u0643\u062a\u0627\u0628 \u0627\u0644\u0632\u0643\u0627\u0629").replace(/^/, '<span class="matn">')), "tt", /(?=\u0642\u0648\u0644\u0647 ?: ")|(?=\u0628\u0627\u0628 \u0627\u0644\u0645\u0635\u0631\u0641 \u0647\u0648)|(?=\u0643\u062a\u0627\u0628 \u0627\u0644\u062d\u062c \u0628\u0641\u062a\u062d)|(?=\u0628\u0627\u0628 \u0635\u062f\u0642\u0629 \u0627\u0644\u0641\u0637\u0631 )/, 420);
const books = [ // in the order of the parts
  { title: "Maraqi al-Falah", author: "al-Shurunbulali, the author of Nur al-Idah", passages: maraqi },
  { title: "Hashiyat al-Tahtawi", author: "al-Tahtawi, notes on Maraqi al-Falah", passages: tahtawi },
];
fs.writeFileSync(path.join(__dirname, "commentary.js"), "// Maraqi al-Falah by al-Shurunbulali (d. 1069 AH) and the Hashiya on it by al-Tahtawi (d. 1231 AH).\n// Text from the OpenITI corpus (github.com/OpenITI), typed by al-Maktaba al-Shamela (shamela.ws, books 412 and 11993).\n// Made by make-commentary.js. Only the explanation is taken; the modern editors' notes are left out.\n// OpenITI shares it under CC BY-NC-SA 4.0 (creativecommons.org/licenses/by-nc-sa/4.0), so this file is under the same licence.\n// Changed here: cut into numbered passages, with the matn, page marks and editors' numbers and references removed.\nwindow.NUR_COMMENTARY = " + JSON.stringify(books) + ";\n");
for (const b of books) {
  const len = b.passages.map((p) => p[2].length);
  console.log(b.title, b.passages.length, "passages,", len.reduce((a, c) => a + c, 0), "letters, longest", Math.max(...len), "shortest", Math.min(...len), "pages", b.passages[0][1], "to", b.passages.at(-1)[1]);
}
