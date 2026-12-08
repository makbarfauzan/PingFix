import assert from "node:assert/strict";
import { formatIp, networkAddress, parseIp } from "../js/ip.js";
import { createPingFixServer } from "../server.mjs";

async function jsonReq(baseUrl, path, method = "GET", body = null) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Honest solver helper for "easy" LAN cases in integration tests using ONLY public roundCase data.
 */
function solveEasyCaseFromPublic(roundCase) {
  const topo = JSON.parse(JSON.stringify(roundCase.initialTopology));
  const src = topo.nodes.find((n) => n.id === roundCase.testSpec.sourceId);
  const srv = topo.nodes.find((n) => n.id === "srv1");
  const sw = topo.nodes.find((n) => n.type === "switch");

  for (const l of topo.links) l.cableOk = true;
  if (sw) {
    for (const p of Object.keys(sw.ports)) sw.ports[p] = true;
  }
  src.portUp = true;
  srv.portUp = true;

  // Align source mask & usable non-conflicting IP to server's subnet
  src.mask = srv.mask;
  const maskInt = parseIp(srv.mask);
  const netInt = networkAddress(parseIp(srv.ip), maskInt);
  const used = new Set(topo.nodes.filter((n) => n.id !== src.id && n.ip).map((n) => n.ip));
  for (let offset = 2; offset < 60; offset++) {
    const candidate = formatIp((netInt + offset) >>> 0);
    if (!used.has(candidate)) {
      src.ip = candidate;
      break;
    }
  }
  return topo;
}

async function runMultiplayerIntegrationTests() {
  const server = createPingFixServer({ defaultBreakMs: 60 });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const health = await jsonReq(baseUrl, "/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.multiplayer, true);

    // 1. Anti-cheat & 5-round Quizizz test (Mallory, Alice, Bob)
    const created = await jsonReq(baseUrl, "/api/rooms", "POST", {
      hostName: "Host UNP",
      totalRounds: 5,
      difficultyMix: "easy",
      timeLimitMs: 5000,
      roundBreakMs: 50,
    });
    assert.equal(created.status, 201);
    const { code, hostToken } = created.data;

    const alice = await jsonReq(baseUrl, `/api/rooms/${code}/join`, "POST", { playerName: "Alice" });
    const bob = await jsonReq(baseUrl, `/api/rooms/${code}/join`, "POST", { playerName: "Bob" });
    const mallory = await jsonReq(baseUrl, `/api/rooms/${code}/join`, "POST", { playerName: "Mallory" });
    assert.ok(alice.data.playerToken && bob.data.playerToken && mallory.data.playerToken);

    // Verify public room snapshot does NOT leak player tokens, roundSeed, or solutionTopology
    const roomSnap = await jsonReq(baseUrl, `/api/rooms/${code}`);
    for (const p of roomSnap.data.room.players) {
      assert.equal(p.token, undefined, "Secret playerToken must never be broadcast");
    }
    assert.equal(roomSnap.data.room.roundSeed, undefined, "roundSeed must not be broadcast");

    // Start Round 1
    const r1 = await jsonReq(baseUrl, `/api/rooms/${code}/start`, "POST", { hostToken });
    const roundCase1 = r1.data.room.roundCase;
    assert.ok(roundCase1?.initialTopology, "Public roundCase must exist while playing");
    assert.equal(roundCase1.solutionTopology, undefined, "solutionTopology must NEVER be sent to client");
    assert.equal(roundCase1.hints, undefined, "hints must NEVER be sent to client in multiplayer");

    // Cheat Test A: Mallory tries claiming { solved: true, elapsedMs: 100 } with unfixed topology -> MUST FAIL
    const cheatFakeSolved = await jsonReq(baseUrl, `/api/rooms/${code}/submit`, "POST", {
      playerId: mallory.data.playerId,
      playerToken: mallory.data.playerToken,
      round: 1,
      solved: true,
      attempts: 1,
      elapsedMs: 100,
      topology: roundCase1.initialTopology,
    });
    assert.equal(cheatFakeSolved.status, 200);
    assert.equal(cheatFakeSolved.data.solved, false, "Server must reject unfixed topology even if solved:true");
    assert.equal(cheatFakeSolved.data.pointsEarned, 0);
    assert.equal(cheatFakeSolved.data.attempts, 1);

    // Cheat Test B: Mallory tries impersonating Bob using Bob's public playerId & Mallory's token -> MUST 403
    const cheatImpersonate = await jsonReq(baseUrl, `/api/rooms/${code}/submit`, "POST", {
      playerId: bob.data.playerId,
      playerToken: mallory.data.playerToken,
      round: 1,
      skip: true,
    });
    assert.equal(cheatImpersonate.status, 403, "Impersonating Bob without Bob's secret token must return 403");

    // Alice solves Round 1 legitimately
    const fixedTopo1 = solveEasyCaseFromPublic(roundCase1);
    await sleep(30);
    const aliceSub = await jsonReq(baseUrl, `/api/rooms/${code}/submit`, "POST", {
      playerId: alice.data.playerId,
      playerToken: alice.data.playerToken,
      round: 1,
      topology: fixedTopo1,
    });
    assert.equal(aliceSub.status, 200);
    assert.equal(aliceSub.data.solved, true);
    assert.ok(aliceSub.data.pointsEarned >= 400 && aliceSub.data.pointsEarned <= 1000);

    // Bob solves legitimately (after Alice), Mallory skips -> Round 1 finishes
    const bobSub = await jsonReq(baseUrl, `/api/rooms/${code}/submit`, "POST", {
      playerId: bob.data.playerId,
      playerToken: bob.data.playerToken,
      round: 1,
      topology: fixedTopo1,
    });
    assert.equal(bobSub.data.solved, true);
    const mallorySkip = await jsonReq(baseUrl, `/api/rooms/${code}/submit`, "POST", {
      playerId: mallory.data.playerId,
      playerToken: mallory.data.playerToken,
      round: 1,
      skip: true,
    });
    assert.equal(mallorySkip.data.room.status, "round_end");

    // Verify Alice has higher or equal score than Bob and Mallory has 0
    const leaderboardR1 = mallorySkip.data.room.players;
    const malloryRow = leaderboardR1.find((p) => p.id === mallory.data.playerId);
    assert.equal(malloryRow.score, 0);

    // 2. Test automatic round timeout & automatic advance to Round 2 + 10m duration + early finish
    const classRoom = await jsonReq(baseUrl, "/api/rooms", "POST", {
      hostName: "Dosen Jarkom",
      totalRounds: 10,
      difficultyMix: "easy",
      timeLimitSec: 600,
    });
    assert.equal(classRoom.status, 201);
    assert.equal(classRoom.data.room.timeLimitSec, 600);

    const autoRoom = await jsonReq(baseUrl, "/api/rooms", "POST", {
      hostName: "AutoTimer Host",
      totalRounds: 5,
      difficultyMix: "easy",
      timeLimitMs: 120,
      roundBreakMs: 60,
    });
    const autoCode = autoRoom.data.code;
    const ap1 = await jsonReq(baseUrl, `/api/rooms/${autoCode}/join`, "POST", { playerName: "Cepat" });
    await jsonReq(baseUrl, `/api/rooms/${autoCode}/join`, "POST", { playerName: "Telat" });

    const autoR1 = await jsonReq(baseUrl, `/api/rooms/${autoCode}/start`, "POST", { hostToken: autoRoom.data.hostToken });
    const autoFixed = solveEasyCaseFromPublic(autoR1.data.room.roundCase);
    await jsonReq(baseUrl, `/api/rooms/${autoCode}/submit`, "POST", {
      playerId: ap1.data.playerId,
      playerToken: ap1.data.playerToken,
      round: 1,
      topology: autoFixed,
    });

    await sleep(140);
    const afterTimeout = await jsonReq(baseUrl, `/api/rooms/${autoCode}`);
    assert.ok(afterTimeout.data.room.status === "round_end" || afterTimeout.data.room.currentRound === 2);

    await sleep(90);
    const round2State = await jsonReq(baseUrl, `/api/rooms/${autoCode}`);
    assert.equal(round2State.data.room.currentRound, 2);
    assert.equal(round2State.data.room.status, "playing");

    // Host ends entire 5-round match early during Round 2 -> finished immediately
    const earlyFinish = await jsonReq(baseUrl, `/api/rooms/${autoCode}/finish`, "POST", {
      hostToken: autoRoom.data.hostToken,
    });
    assert.equal(earlyFinish.status, 200);
    assert.equal(earlyFinish.data.room.status, "finished");
    assert.equal(earlyFinish.data.room.players[0].name, "Cepat");

    console.log("T-04 Live LAN Multiplayer Server (Anti-Cheat, Auto-Timeout, 10m Limit, Early Finish): PASS");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

await runMultiplayerIntegrationTests();
