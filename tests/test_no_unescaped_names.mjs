// T-06 Pemeriksaan statis: nama pemain tidak boleh masuk innerHTML tanpa escape (cegah XSS tersimpan).
import assert from "node:assert/strict";
import fs from "node:fs";

const src = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
const bad = src
  .split("\n")
  .map((l, i) => ({ l, n: i + 1 }))
  .filter(({ l }) => /innerHTML/.test(l) && /\$\{p\.name\}/.test(l));

assert.equal(bad.length, 0, "innerHTML memuat ${p.name} tanpa escapeHtml pada baris: " + bad.map((b) => b.n).join(", "));
assert.match(src, /function escapeHtml\(/);
console.log("T-06 Nama pemain di-escape sebelum innerHTML: PASS");
