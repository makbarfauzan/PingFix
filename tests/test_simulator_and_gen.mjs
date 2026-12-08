import assert from "node:assert/strict";
import {
  broadcastAddress,
  formatIp,
  getPrefixFromMaskInt,
  isUsableHostIp,
  isValidSubnetMask,
  networkAddress,
  parseIp,
  prefixToMask,
  sameSubnetInt,
} from "../js/ip.js";
import { cloneTopology, generateCase } from "../js/generator.js";
import { buildArenaRoundCase, buildOfflineDuelPlan } from "../js/multiplayer.js";
import { runConnectionTest } from "../js/simulator.js";
import {
  STAGES,
  buildCaseForStage,
  getPracticeDifficultyStatus,
  getStageLockStatus,
  isFullAccessEnabled,
} from "../js/stages.js";

function testIpUtilities() {
  assert.equal(parseIp("192.168.1.1"), 0xc0a80101);
  assert.equal(formatIp(0xc0a80101), "192.168.1.1");
  assert.equal(parseIp("256.0.0.1"), null);
  assert.equal(parseIp("192.168.01.1"), null);
  assert.equal(parseIp("abc"), null);

  assert.equal(prefixToMask(24), "255.255.255.0");
  assert.equal(prefixToMask(25), "255.255.255.128");
  assert.equal(prefixToMask(26), "255.255.255.192");

  assert.equal(isValidSubnetMask("255.255.255.0"), true);
  assert.equal(isValidSubnetMask("255.255.0.255"), false);
  assert.equal(isValidSubnetMask("255.255.255.255"), false);
  assert.equal(isValidSubnetMask("0.0.0.0"), false);

  const ip = parseIp("192.168.10.130");
  const mask25 = parseIp("255.255.255.128");
  assert.equal(getPrefixFromMaskInt(mask25), 25);
  assert.equal(formatIp(networkAddress(ip, mask25)), "192.168.10.128");
  assert.equal(formatIp(broadcastAddress(ip, mask25)), "192.168.10.255");
  assert.equal(isUsableHostIp(parseIp("192.168.10.128"), mask25), false);
  assert.equal(isUsableHostIp(parseIp("192.168.10.255"), mask25), false);
  assert.equal(isUsableHostIp(parseIp("192.168.10.129"), mask25), true);
  assert.equal(sameSubnetInt(parseIp("192.168.10.10"), parseIp("192.168.10.130"), mask25), false);
  assert.equal(sameSubnetInt(parseIp("192.168.10.130"), parseIp("192.168.10.200"), mask25), true);
}

function testSimulatorFeatures() {
  // 1. Hard dual-router / 3-arm masked faults
  const hardCase = generateCase("hard", { seed: 4242 });
  assert.equal(runConnectionTest(hardCase.initialTopology, hardCase.testSpec).ok, false);
  assert.equal(runConnectionTest(hardCase.solutionTopology, hardCase.testSpec).ok, true);

  // 2. IP conflict resolution by picking another unused IP in subnet
  const easyCase = generateCase("easy", { seed: 777 });
  const topoConflict = cloneTopology(easyCase.solutionTopology);
  const srv = topoConflict.nodes.find((n) => n.id === "srv1");
  topoConflict.nodes[0].ip = topoConflict.nodes[1].ip;
  const conflictRes = runConnectionTest(topoConflict, { sourceId: "pc1", targetIp: srv.ip });
  assert.equal(conflictRes.ok, false);
  assert.equal(conflictRes.code, "IP_CONFLICT");

  const parts = topoConflict.nodes[1].ip.split(".");
  parts[3] = String(Number(parts[3]) + 5);
  topoConflict.nodes[0].ip = parts.join(".");
  assert.equal(runConnectionTest(topoConflict, { sourceId: "pc1", targetIp: srv.ip }).ok, true);

  // 3. NAT checks on a public WAN topology
  const hardNat = generateCase("hard", { seed: 9001 });
  const topoNat = cloneTopology(hardNat.solutionTopology);
  const natRouter = topoNat.nodes.find((n) => n.type === "router" && n.nat);
  assert.ok(natRouter, "Expected a NAT router in hard topology");
  natRouter.nat.enabled = false;
  const natOffRes = runConnectionTest(topoNat, hardNat.testSpec);
  assert.equal(natOffRes.ok, false);
  assert.equal(natOffRes.code, "NAT_DISABLED");

  natRouter.nat.enabled = true;
  natRouter.nat.sourceSubnet = "192.168.250.0";
  const natSubRes = runConnectionTest(topoNat, hardNat.testSpec);
  assert.equal(natSubRes.ok, false);
  assert.equal(natSubRes.code, "NAT_SUBNET_MISMATCH");

  // 4. QoS Bandwidth checks
  const topoQos = cloneTopology(hardNat.solutionTopology);
  const qosRouter = topoQos.nodes.find((n) => n.type === "router" && n.qos?.enabled);
  assert.ok(qosRouter, "Expected a QoS router in hard topology");
  qosRouter.qos.allocations[0].limitMbps = qosRouter.qos.totalMbps + 10;
  const qosOverRes = runConnectionTest(topoQos, hardNat.testSpec);
  assert.equal(qosOverRes.ok, false);
  assert.equal(qosOverRes.code, "BANDWIDTH_OVERLOAD");

  qosRouter.qos.allocations[0].limitMbps = 1;
  const qosLowRes = runConnectionTest(topoQos, hardNat.testSpec);
  assert.equal(qosLowRes.ok, false);
  assert.equal(qosLowRes.code, "BANDWIDTH_INSUFFICIENT");

  // 5. Regression: Broken cable to server in flat LAN must report CABLE_OR_PORT_DOWN, NOT SUBNET_MISMATCH
  const topoCableSrv = cloneTopology(easyCase.solutionTopology);
  const srvLink = topoCableSrv.links.find((l) => l.a === "srv1" || l.b === "srv1");
  srvLink.cableOk = false;
  const cableSrvRes = runConnectionTest(topoCableSrv, easyCase.testSpec);
  assert.equal(cableSrvRes.ok, false);
  assert.equal(cableSrvRes.code, "CABLE_OR_PORT_DOWN");
  assert.equal(cableSrvRes.lines.join(" ").includes("Subnet Mask"), false);

  // 6. Regression: Terse hard-mode diagnostics must not spoil exact router/interface fixes
  const terseNatOff = runConnectionTest(topoNat, hardNat.testSpec, { terseErrors: true });
  assert.equal(terseNatOff.ok, false);
  assert.equal(terseNatOff.lines.join(" ").includes("Aktifkan NAT pada"), false);
  assert.equal(terseNatOff.lines.join(" ").includes("seharusnya"), false);

  // 7. All 8 Stages must generate valid broken -> fail and solution -> pass topologies
  for (const st of STAGES) {
    const sc = buildCaseForStage(st.number);
    assert.equal(runConnectionTest(sc.initialTopology, sc.testSpec).ok, false, `Stage ${st.number} initial must fail`);
    assert.equal(runConnectionTest(sc.solutionTopology, sc.testSpec).ok, true, `Stage ${st.number} solution must pass`);
  }

  // 8. Stage lock & Practice unlock-sync rules
  const freshProg = { highestCleared: 0, stars: {}, demoUnlocked: false, premiumUnlocked: false };
  assert.equal(getStageLockStatus(1, freshProg, false).unlocked, true);
  assert.equal(getStageLockStatus(2, freshProg, false).unlocked, false);
  assert.equal(getStageLockStatus(4, { ...freshProg, highestCleared: 3 }, false).unlocked, false);
  assert.equal(getStageLockStatus(4, { ...freshProg, highestCleared: 3 }, false).paywalled, true);
  assert.equal(getPracticeDifficultyStatus("easy", freshProg, false).unlocked, true);
  assert.equal(getPracticeDifficultyStatus("medium", freshProg, false).unlocked, false);
  assert.equal(getPracticeDifficultyStatus("medium", { ...freshProg, highestCleared: 5 }, false).unlocked, true);
  assert.equal(getPracticeDifficultyStatus("hard", { ...freshProg, highestCleared: 5 }, false).unlocked, false);
  assert.equal(getPracticeDifficultyStatus("hard", { ...freshProg, highestCleared: 8 }, false).unlocked, true);
  assert.equal(isFullAccessEnabled(freshProg, "?demo=1"), true);
  assert.equal(getStageLockStatus(8, freshProg, true).unlocked, true);

  // 9. Deterministic offline Duel Code parity
  const planA = buildOfflineDuelPlan("UNP-2026", 5, "mixed");
  const planB = buildOfflineDuelPlan("UNP-2026", 5, "mixed");
  assert.deepEqual(planA, planB);
  const roundA = buildArenaRoundCase(planA[0].seed, planA[0].difficulty, 1);
  const roundB = buildArenaRoundCase(planB[0].seed, planB[0].difficulty, 1);
  assert.deepEqual(roundA.initialTopology, roundB.initialTopology);
}

function testThousandGeneratedCases() {
  const counts = { easy: 334, medium: 333, hard: 333 };
  const stats = { total: 0, byFault: {}, layoutsByDiff: { easy: new Set(), medium: new Set(), hard: new Set() } };
  let seed = 5000;

  for (const [diff, count] of Object.entries(counts)) {
    for (let i = 0; i < count; i++) {
      seed += 1;
      const c = generateCase(diff, { seed });
      const broken = runConnectionTest(c.initialTopology, c.testSpec);
      const fixed = runConnectionTest(c.solutionTopology, c.testSpec);

      assert.equal(broken.ok, false, `Case ${c.id} (${diff}, seed=${seed}) should fail before fix`);
      assert.equal(fixed.ok, true, `Case ${c.id} (${diff}, seed=${seed}) should pass after fix`);

      stats.total += 1;
      stats.layoutsByDiff[diff].add(c.layoutName);
      for (const f of c.faults) {
        stats.byFault[f.type] = (stats.byFault[f.type] ?? 0) + 1;
      }
    }
  }

  assert.ok(stats.layoutsByDiff.easy.size >= 2, "Easy should have >=2 distinct layouts");
  assert.ok(stats.layoutsByDiff.medium.size >= 4, "Medium should have >=4 distinct layouts");
  assert.ok(stats.layoutsByDiff.hard.size >= 3, "Hard should have >=3 distinct layouts");

  console.log("T-01 & T-02 Unit, NAT, QoS & Simulator Checks: PASS");
  console.log(`T-03 1,000 Generated Cases Check: ${stats.total}/${stats.total} PASS`);
  console.log("Layouts:", {
    easy: [...stats.layoutsByDiff.easy],
    medium: [...stats.layoutsByDiff.medium],
    hard: [...stats.layoutsByDiff.hard],
  });
  console.log("Distribusi kerusakan:", JSON.stringify(stats.byFault));
}

testIpUtilities();
testSimulatorFeatures();
testThousandGeneratedCases();
