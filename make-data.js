// Run after editing the JSON:  node make-data.js
// Copies nur-al-idah-tahara.json into data.js, which the site needs when opened from file://.
// The JSON itself is only read, never changed.
const fs = require("fs"), path = require("path");
const src = path.join(__dirname, "nur-al-idah-tahara.json");
const data = JSON.parse(fs.readFileSync(src, "utf8").replace(/^\uFEFF/, ""));

let words = 0, glossed = 0;
const broken = [];
for (const section of data.sections) for (const s of section.sentences) {
  const join = (k) => s.words.map((w) => w.pre + w[k] + w.post).join(" ");
  if (join("ar") !== s.ar || join("bare") !== s.ar_bare) broken.push(s.id);
  for (const w of s.words) if (w.word) { words++; if (w.en) glossed++; }
}
if (broken.length) {
  console.error("data.js NOT written. Tokens no longer match the sentence in: " + broken.join(", "));
  process.exit(1);
}
fs.writeFileSync(path.join(__dirname, "data.js"), "window.NUR_DATA = " + JSON.stringify(data) + ";\n");
console.log(`data.js written. ${glossed} of ${words} words have a gloss.`);
