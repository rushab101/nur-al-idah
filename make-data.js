// Run after editing any file of the site:  node make-data.js
// It also stamps index.html with a version, so browsers never mix new files with old saved ones.
// Copies the JSON of both parts into data.js, which the site needs when opened from file://.
// The JSON itself is only read, never changed.
const fs = require("fs"), path = require("path");
const FILES = ["nur-al-idah-tahara.json", "nur-al-idah-part2.json"];
const strip = (s) => s.replace(/[\u064b-\u0652\u0670\u0640]/g, "");
const problems = [], seen = new Map(), counts = [];

const parts = FILES.map((file) => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, file), "utf8").replace(/^\uFEFF/, ""));
  const claim = (kind, id) => {
    const key = `${kind} ${id}`;
    if (seen.has(key)) problems.push(`${kind} id "${id}" is used twice (${seen.get(key)} and ${file})`);
    seen.set(key, file);
  };
  let words = 0, glossed = 0, sentences = 0;
  for (const section of data.sections) {
    claim("section", section.id);
    for (const s of section.sentences) {
      claim("sentence", s.id);
      sentences++;
      const join = (k) => s.words.map((w) => w.pre + w[k] + w.post).join(" ");
      if (join("ar") !== s.ar || join("bare") !== s.ar_bare) problems.push(`${file}: tokens no longer match sentence ${s.id}`);
      if (file !== FILES[0] && strip(s.ar) !== s.ar_bare) problems.push(`${file}: ar_bare is not ar without harakat in ${s.id}`);
      for (const w of s.words) if (w.word) { words++; if (w.en) glossed++; }
    }
  }
  const st = data.stats;
  if (st.sections !== data.sections.length || st.sentences !== sentences || st.words !== words) problems.push(`${file}: stats do not match the content`);
  counts.push(`${file}: ${data.sections.length} sections, ${sentences} sentences, ${glossed} of ${words} words have a gloss`);
  return data;
});
console.log(counts.join("\n"));
if (problems.length) {
  console.error("data.js NOT written.\n" + problems.join("\n"));
  process.exit(1);
}
fs.writeFileSync(path.join(__dirname, "data.js"), "window.NUR_DATA = " + JSON.stringify({ parts }) + ";\n");
console.log("data.js written with both parts.");

const ASSETS = ["style.css", "titles-bare.js", "harakat.js", "test.js", "ask.js", "app.js", "sync.js", "data.js", "commentary.js"];
const hash = require("crypto").createHash("sha1");
for (const f of ASSETS) hash.update(fs.readFileSync(path.join(__dirname, f), "utf8").replace(/\r\n/g, "\n"));
const version = hash.digest("hex").slice(0, 8), page = path.join(__dirname, "index.html");
fs.writeFileSync(page, fs.readFileSync(page, "utf8").replace(/((?:src|href)="(?:style\.css|[\w-]+\.js))(?:\?v=\w+)?"/g, `$1?v=${version}"`));
console.log("index.html stamped with version " + version);
