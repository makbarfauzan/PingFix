import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cloneTopology, generateCase } from "./js/generator.js";
import { runConnectionTest } from "./js/simulator.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const DIFF_MIX_POOLS = {
  easy: ["easy"],
  medium: ["medium"],
  hard: ["hard"],
  mixed: ["easy", "easy", "medium", "medium", "hard"],
};

function makeRoomCode() {
  const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const bytes = crypto.randomBytes(5);
  let code = "";
  for (let i = 0; i < 5; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 65536) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

function safeTokenEquals(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || a.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

/**
 * Merges ONLY player-editable configuration fields from clientTopology onto a fresh clone
 * of the server's initialTopology so clients cannot tamper with targets, DNS records, or QoS minimums.
 */
function buildSanitizedTopology(serverInitialTopology, clientTopology) {
  const topo = cloneTopology(serverInitialTopology);
  if (!clientTopology || typeof clientTopology !== "object") return topo;

  const clientNodes = Array.isArray(clientTopology.nodes) ? clientTopology.nodes : [];
  const clientLinks = Array.isArray(clientTopology.links) ? clientTopology.links : [];

  for (const sNode of topo.nodes) {
    const cNode = clientNodes.find((n) => n && n.id === sNode.id);
    if (!cNode || typeof cNode !== "object") continue;

    if (sNode.type === "pc" || sNode.type === "server") {
      if (typeof cNode.ip === "string") sNode.ip = cNode.ip.slice(0, 32);
      if (typeof cNode.mask === "string") sNode.mask = cNode.mask.slice(0, 32);
      if (typeof cNode.gateway === "string") sNode.gateway = cNode.gateway.slice(0, 32);
      if (typeof cNode.dns === "string") sNode.dns = cNode.dns.slice(0, 32);
      if (typeof cNode.portUp === "boolean") sNode.portUp = cNode.portUp;
    } else if (sNode.type === "switch") {
      if (cNode.ports && typeof cNode.ports === "object") {
        for (const portKey of Object.keys(sNode.ports)) {
          if (typeof cNode.ports[portKey] === "boolean") {
            sNode.ports[portKey] = cNode.ports[portKey];
          }
        }
      }
    } else if (sNode.type === "router") {
      const cIfaces = Array.isArray(cNode.interfaces) ? cNode.interfaces : [];
      for (const sIface of sNode.interfaces ?? []) {
        const cIface = cIfaces.find((i) => i && i.id === sIface.id);
        if (!cIface || typeof cIface !== "object") continue;
        if (typeof cIface.ip === "string") sIface.ip = cIface.ip.slice(0, 32);
        if (typeof cIface.mask === "string") sIface.mask = cIface.mask.slice(0, 32);
        if (typeof cIface.up === "boolean") sIface.up = cIface.up;
      }

      if (sNode.nat && cNode.nat && typeof cNode.nat === "object") {
        if (typeof cNode.nat.enabled === "boolean") sNode.nat.enabled = cNode.nat.enabled;
        if (typeof cNode.nat.wanInterface === "string") {
          sNode.nat.wanInterface = cNode.nat.wanInterface.slice(0, 24);
        }
        if (typeof cNode.nat.sourceSubnet === "string") {
          sNode.nat.sourceSubnet = cNode.nat.sourceSubnet.slice(0, 32);
        }
        if (typeof cNode.nat.sourceMask === "string") {
          sNode.nat.sourceMask = cNode.nat.sourceMask.slice(0, 32);
        }
      }

      if (sNode.qos?.enabled && cNode.qos && Array.isArray(cNode.qos.allocations)) {
        for (const sAlloc of sNode.qos.allocations ?? []) {
          const cAlloc = cNode.qos.allocations.find((a) => a && a.nodeId === sAlloc.nodeId);
          if (cAlloc && Number.isFinite(Number(cAlloc.limitMbps))) {
            sAlloc.limitMbps = Number(cAlloc.limitMbps);
          }
        }
      }
    }
  }

  for (const sLink of topo.links) {
    const cLink = clientLinks.find((l) => l && l.id === sLink.id);
    if (cLink && typeof cLink.cableOk === "boolean") {
      sLink.cableOk = cLink.cableOk;
    }
  }

  return topo;
}

function buildPublicRoundCase(roundCase, roundNumber) {
  if (!roundCase) return null;
  return {
    id: roundCase.id,
    difficulty: roundCase.difficulty,
    difficultyLabel: roundCase.difficultyLabel,
    layoutName: roundCase.layoutName,
    title: `[Ronde ${roundNumber}] ${roundCase.layoutName}`,
    story: roundCase.story,
    testSpec: roundCase.testSpec,
    initialTopology: roundCase.initialTopology,
  };
}

function sanitizeRoom(room) {
  const players = Array.from(room.players.values())
    .map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      solvedCount: p.solvedCount,
      lastRoundPoints: p.lastRoundPoints,
      finishedRound: p.finishedRound,
      totalElapsedMs: p.totalElapsedMs,
    }))
    .sort((a, b) => b.score - a.score || a.totalElapsedMs - b.totalElapsedMs);

  const idx = Math.max(0, room.currentRound - 1);
  return {
    code: room.code,
    hostName: room.hostName,
    status: room.status,
    totalRounds: room.totalRounds,
    currentRound: room.currentRound,
    difficultyMix: room.difficultyMix,
    timeLimitSec: room.timeLimitSec,
    roundStartedAt: room.roundStartedAt,
    roundEndsAt: room.roundEndsAt,
    nextRoundAt: room.nextRoundAt,
    roundDifficulty: room.currentRound > 0 ? room.roundDifficulties[idx] : null,
    roundCase: room.status === "playing" ? buildPublicRoundCase(room.currentCase, room.currentRound) : null,
    players,
  };
}

export function createPingFixServer(options = {}) {
  const defaultBreakMs = Number.isFinite(options.defaultBreakMs) ? options.defaultBreakMs : 5000;
  const rooms = new Map();
  const sseClients = new Map(); // code -> Set<res>

  function clearRoomTimers(room) {
    if (room.roundTimer) {
      clearTimeout(room.roundTimer);
      room.roundTimer = null;
    }
    if (room.breakTimer) {
      clearTimeout(room.breakTimer);
      room.breakTimer = null;
    }
  }

  function broadcastRoom(room) {
    const payload = `data: ${JSON.stringify(sanitizeRoom(room))}\n\n`;
    const listeners = sseClients.get(room.code);
    if (!listeners) return;
    for (const res of listeners) {
      try {
        res.write(payload);
      } catch {
        listeners.delete(res);
      }
    }
  }

  function finishCurrentRound(room) {
    if (room.status !== "playing") return;
    clearRoomTimers(room);

    for (const p of room.players.values()) {
      if (p.finishedRound < room.currentRound) {
        p.lastRoundPoints = 0;
        p.finishedRound = room.currentRound;
        p.totalElapsedMs += room.timeLimitMs;
      }
    }

    room.roundEndsAt = 0;
    if (room.currentRound >= room.totalRounds) {
      room.status = "finished";
      room.nextRoundAt = 0;
      broadcastRoom(room);
      return;
    }

    room.status = "round_end";
    room.nextRoundAt = Date.now() + room.breakMs;
    room.breakTimer = setTimeout(() => beginNextRound(room), room.breakMs);
    broadcastRoom(room);
  }

  function beginNextRound(room) {
    clearRoomTimers(room);
    if (room.currentRound >= room.totalRounds) {
      room.status = "finished";
      room.roundEndsAt = 0;
      room.nextRoundAt = 0;
      broadcastRoom(room);
      return;
    }

    room.currentRound += 1;
    const idx = room.currentRound - 1;
    room.currentCase = generateCase(room.roundDifficulties[idx], { seed: room.roundSeeds[idx] });
    room.status = "playing";
    room.roundStartedAt = Date.now();
    room.roundEndsAt = room.roundStartedAt + room.timeLimitMs;
    room.nextRoundAt = 0;

    for (const p of room.players.values()) {
      p.lastRoundPoints = 0;
      p.roundAttempts = 0;
    }

    room.roundTimer = setTimeout(() => finishCurrentRound(room), room.timeLimitMs);
    broadcastRoom(room);
  }

  function serveStatic(reqPath, res) {
    const cleanPath = reqPath === "/" ? "/index.html" : reqPath.split("?")[0];
    const resolved = path.resolve(__dirname, "." + cleanPath);
    if (!resolved.startsWith(__dirname + path.sep) || resolved.includes(`${path.sep}tests${path.sep}`)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    fs.readFile(resolved, (err, content) => {
      if (err) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream" });
      res.end(content);
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname;

    if (req.method === "GET" && pathname === "/api/health") {
      return sendJson(res, 200, { ok: true, multiplayer: true });
    }

    if (req.method === "POST" && pathname === "/api/rooms") {
      try {
        const body = await readJsonBody(req);
        const totalRounds = Number(body.totalRounds) === 10 ? 10 : 5;
        const difficultyMix = Object.hasOwn(DIFF_MIX_POOLS, body.difficultyMix)
          ? body.difficultyMix
          : "mixed";
        const hostName = String(body.hostName ?? "Host").trim().slice(0, 24) || "Host";

        const timeLimitMs = Number.isFinite(body.timeLimitMs)
          ? Math.max(50, Number(body.timeLimitMs))
          : Math.max(15, Math.min(600, Number(body.timeLimitSec || 60))) * 1000;
        const timeLimitSec = Math.max(1, Math.round(timeLimitMs / 1000));
        const breakMs = Number.isFinite(body.roundBreakMs)
          ? Math.max(20, Number(body.roundBreakMs))
          : defaultBreakMs;

        let code = makeRoomCode();
        while (rooms.has(code)) code = makeRoomCode();

        const pool = DIFF_MIX_POOLS[difficultyMix];
        const roundSeeds = [];
        const roundDifficulties = [];
        for (let i = 0; i < totalRounds; i++) {
          roundSeeds.push(crypto.randomInt(100000, 99999999));
          roundDifficulties.push(pool[i % pool.length]);
        }

        const hostToken = crypto.randomBytes(12).toString("hex");
        const room = {
          code,
          hostName,
          hostToken,
          status: "lobby",
          totalRounds,
          currentRound: 0,
          difficultyMix,
          timeLimitSec,
          timeLimitMs,
          breakMs,
          roundStartedAt: 0,
          roundEndsAt: 0,
          nextRoundAt: 0,
          roundTimer: null,
          breakTimer: null,
          roundSeeds,
          roundDifficulties,
          currentCase: null,
          players: new Map(),
          createdAt: Date.now(),
        };
        rooms.set(code, room);

        return sendJson(res, 201, { code, hostToken, room: sanitizeRoom(room) });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    const roomMatch = pathname.match(/^\/api\/rooms\/([A-Z0-9]{4,8})(?:\/(join|start|submit|end-round|finish|stream))?$/i);
    if (roomMatch) {
      const code = roomMatch[1].toUpperCase();
      const action = roomMatch[2] ?? "";
      const room = rooms.get(code);

      if (!room) {
        return sendJson(res, 404, { error: `Room ${code} tidak ditemukan.` });
      }

      if (req.method === "GET" && action === "") {
        return sendJson(res, 200, { room: sanitizeRoom(room) });
      }

      if (req.method === "GET" && action === "stream") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        res.write(`data: ${JSON.stringify(sanitizeRoom(room))}\n\n`);
        if (!sseClients.has(code)) sseClients.set(code, new Set());
        sseClients.get(code).add(res);
        req.on("close", () => {
          sseClients.get(code)?.delete(res);
        });
        return;
      }

      if (req.method === "POST" && action === "join") {
        try {
          const body = await readJsonBody(req);
          const rawName = String(body.playerName ?? "").replace(/[<>]/g, "").trim().slice(0, 20);
          if (!rawName) return sendJson(res, 400, { error: "Nama pemain wajib diisi." });
          if (room.status === "finished") {
            return sendJson(res, 400, { error: "Pertandingan di room ini sudah selesai." });
          }

          const playerId = `p_${crypto.randomBytes(4).toString("hex")}`;
          const playerToken = crypto.randomBytes(12).toString("hex");
          room.players.set(playerId, {
            id: playerId,
            token: playerToken, // secret, never broadcast in sanitizeRoom()
            name: rawName,
            score: 0,
            solvedCount: 0,
            lastRoundPoints: 0,
            roundAttempts: 0,
            finishedRound: 0,
            totalElapsedMs: 0,
          });
          broadcastRoom(room);
          return sendJson(res, 200, { playerId, playerToken, room: sanitizeRoom(room) });
        } catch (err) {
          return sendJson(res, 400, { error: err.message });
        }
      }

      if (req.method === "POST" && action === "start") {
        try {
          const body = await readJsonBody(req);
          if (!safeTokenEquals(body.hostToken, room.hostToken)) {
            return sendJson(res, 403, { error: "Hanya host yang dapat memulai ronde." });
          }
          beginNextRound(room);
          return sendJson(res, 200, { room: sanitizeRoom(room) });
        } catch (err) {
          return sendJson(res, 400, { error: err.message });
        }
      }

      if (req.method === "POST" && action === "end-round") {
        try {
          const body = await readJsonBody(req);
          if (!safeTokenEquals(body.hostToken, room.hostToken)) {
            return sendJson(res, 403, { error: "Hanya host yang dapat mengakhiri ronde." });
          }
          finishCurrentRound(room);
          return sendJson(res, 200, { room: sanitizeRoom(room) });
        } catch (err) {
          return sendJson(res, 400, { error: err.message });
        }
      }

      if (req.method === "POST" && action === "finish") {
        try {
          const body = await readJsonBody(req);
          if (!safeTokenEquals(body.hostToken, room.hostToken)) {
            return sendJson(res, 403, { error: "Hanya host yang dapat mengakhiri pertandingan." });
          }
          clearRoomTimers(room);
          if (room.status === "playing") {
            for (const p of room.players.values()) {
              if (p.finishedRound < room.currentRound) {
                p.lastRoundPoints = 0;
                p.finishedRound = room.currentRound;
              }
            }
          }
          room.roundEndsAt = 0;
          room.nextRoundAt = 0;
          room.status = "finished";
          broadcastRoom(room);
          return sendJson(res, 200, { room: sanitizeRoom(room) });
        } catch (err) {
          return sendJson(res, 400, { error: err.message });
        }
      }

      if (req.method === "POST" && action === "submit") {
        try {
          const body = await readJsonBody(req);
          const player = room.players.get(body.playerId);
          if (!player) return sendJson(res, 404, { error: "Pemain tidak terdaftar di room ini." });
          if (!safeTokenEquals(body.playerToken, player.token)) {
            return sendJson(res, 403, { error: "Token pemain tidak sah." });
          }
          if (room.status !== "playing" || Number(body.round) !== room.currentRound || !room.currentCase) {
            return sendJson(res, 400, { error: "Ronde ini sudah ditutup." });
          }
          if (player.finishedRound >= room.currentRound) {
            return sendJson(res, 200, {
              solved: player.lastRoundPoints > 0,
              pointsEarned: player.lastRoundPoints,
              attempts: player.roundAttempts,
              room: sanitizeRoom(room),
            });
          }

          // Server measures elapsed time directly (never trust client elapsedMs)
          const elapsedMs = Math.max(100, Date.now() - room.roundStartedAt);

          if (body.skip === true) {
            player.lastRoundPoints = 0;
            player.finishedRound = room.currentRound;
            player.totalElapsedMs += elapsedMs;

            const allFinished =
              room.players.size > 0 &&
              Array.from(room.players.values()).every((p) => p.finishedRound >= room.currentRound);
            if (allFinished) finishCurrentRound(room);
            else broadcastRoom(room);

            return sendJson(res, 200, {
              solved: false,
              pointsEarned: 0,
              attempts: player.roundAttempts,
              room: sanitizeRoom(room),
            });
          }

          if (!body.topology || typeof body.topology !== "object") {
            return sendJson(res, 400, { error: "Payload topologi perbaikan wajib dikirim." });
          }

          player.roundAttempts += 1;
          const sanitizedTopo = buildSanitizedTopology(room.currentCase.initialTopology, body.topology);
          const simResult = runConnectionTest(sanitizedTopo, room.currentCase.testSpec, {
            terseErrors: room.currentCase.difficulty === "hard",
          });

          if (!simResult.ok) {
            broadcastRoom(room);
            return sendJson(res, 200, {
              solved: false,
              pointsEarned: 0,
              attempts: player.roundAttempts,
              result: simResult,
              room: sanitizeRoom(room),
            });
          }

          // Verified solved by server!
          const speedFactor = Math.max(0, 1 - elapsedMs / room.timeLimitMs);
          const raw = 600 + Math.round(400 * speedFactor) - Math.max(0, player.roundAttempts - 1) * 50;
          const pts = Math.max(400, Math.min(1000, raw));

          player.score += pts;
          player.solvedCount += 1;
          player.lastRoundPoints = pts;
          player.finishedRound = room.currentRound;
          player.totalElapsedMs += elapsedMs;

          const allFinished =
            room.players.size > 0 &&
            Array.from(room.players.values()).every((p) => p.finishedRound >= room.currentRound);
          if (allFinished) {
            finishCurrentRound(room);
          } else {
            broadcastRoom(room);
          }

          return sendJson(res, 200, {
            solved: true,
            pointsEarned: pts,
            attempts: player.roundAttempts,
            result: simResult,
            room: sanitizeRoom(room),
          });
        } catch (err) {
          return sendJson(res, 400, { error: err.message });
        }
      }
    }

    if (req.method === "GET") {
      return serveStatic(pathname, res);
    }

    sendJson(res, 404, { error: "Endpoint tidak ditemukan." });
  });

  server.on("close", () => {
    for (const room of rooms.values()) {
      clearRoomTimers(room);
    }
    for (const listeners of sseClients.values()) {
      for (const res of listeners) {
        try {
          res.end();
        } catch {
          // Ignore closed streams
        }
      }
    }
    sseClients.clear();
  });

  return server;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const port = Number.parseInt(process.env.PORT ?? "3000", 10) || 3000;
  const server = createPingFixServer();
  server.listen(port, "0.0.0.0", () => {
    console.log(`PingFix server berjalan di http://localhost:${port}`);
    console.log(`Mode Multiplayer Live LAN aktif! Bagikan IP laptop pada port ${port} ke HP pengunjung.`);
  });
}
