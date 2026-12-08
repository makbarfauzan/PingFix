// T-05 Audit kualitas generator (kebutuhan tiap perubahan & progres pesan error)
// Audit independen generator PingFix: apakah SETIAP perubahan antara kasus rusak dan kunci jawaban benar-benar perlu?
import assert from "node:assert/strict";
import { cloneTopology, generateCase } from "../js/generator.js";
import { runConnectionTest } from "../js/simulator.js";

function flatten(o, p = "", out = {}) {
  for (const [k, v] of Object.entries(o)) {
    const path = p ? `${p}.${k}` : k;
    if (v !== null && typeof v === "object") flatten(v, path, out);
    else out[path] = v;
  }
  return out;
}

function setPath(obj, path, val) {
  const keys = path.split(".");
  const last = keys.pop();
  let cur = obj;
  for (const k of keys) cur = cur[k];
  if (val === undefined) delete cur[last];
  else cur[last] = val;
}

const N = { easy: 300, medium: 300, hard: 300 };
let seed = 90000;
const report = {};

for (const [diff, count] of Object.entries(N)) {
  const r = {
    cases: 0,
    totalChanges: 0,
    redundantChanges: 0,
    casesWithRedundant: 0,
    multiChange: 0,
    progressive: 0,
    faultCountHist: {},
    changeHist: {},
  };
  for (let i = 0; i < count; i++) {
    seed++;
    const c = generateCase(diff, { seed });
    const fi = flatten(c.initialTopology);
    const fs = flatten(c.solutionTopology);
    const paths = [...new Set([...Object.keys(fi), ...Object.keys(fs)])].filter((p) => fi[p] !== fs[p]);
    r.cases++;
    r.totalChanges += paths.length;
    r.changeHist[paths.length] = (r.changeHist[paths.length] ?? 0) + 1;
    r.faultCountHist[c.faults.length] = (r.faultCountHist[c.faults.length] ?? 0) + 1;
    let redundant = 0;
    for (const p of paths) {
      const t = cloneTopology(c.solutionTopology);
      setPath(t, p, fi[p]);
      if (runConnectionTest(t, c.testSpec).ok) redundant++;
    }
    r.redundantChanges += redundant;
    if (redundant) r.casesWithRedundant++;
    if (paths.length >= 2) {
      r.multiChange++;
      const codes = new Set();
      const t = cloneTopology(c.initialTopology);
      codes.add(runConnectionTest(t, c.testSpec).code);
      for (const p of paths) {
        setPath(t, p, fs[p]);
        const res = runConnectionTest(t, c.testSpec);
        codes.add(res.ok ? "OK" : res.code);
      }
      if (codes.size >= 3) r.progressive++;
    }
  }
  report[diff] = r;
}

for (const [d, r] of Object.entries(report)) {
  console.log(`\n[${d}] kasus=${r.cases}  rata-rata perubahan/kasus=${(r.totalChanges / r.cases).toFixed(2)}`);
  console.log(`  histogram jumlah kerusakan(faults): ${JSON.stringify(r.faultCountHist)}`);
  console.log(`  histogram jumlah field berubah   : ${JSON.stringify(r.changeHist)}`);
  console.log(`  perubahan TIDAK perlu (redundan) : ${r.redundantChanges} dari ${r.totalChanges}  | kasus terdampak: ${r.casesWithRedundant}/${r.cases}`);
  console.log(`  kasus >=2 perubahan dengan pesan error berubah-ubah (>=3 kode berbeda): ${r.progressive}/${r.multiChange}`);
}

for (const [d, r] of Object.entries(report)) {
  assert.equal(r.redundantChanges, 0, `[${d}] ada perubahan kunci jawaban yang sebenarnya tidak diperlukan`);
}
assert.ok(report.hard.progressive / report.hard.multiChange >= 0.8, "[hard] kasus 'saling menutupi' kurang memberi progres pesan error");
console.log("\nT-05 Audit generator (900 kasus): PASS");
