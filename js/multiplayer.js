import { generateCase } from "./generator.js";

const DIFF_MIX_POOLS = {
  easy: ["easy"],
  medium: ["medium"],
  hard: ["hard"],
  mixed: ["easy", "easy", "medium", "medium", "hard"],
};

/**
 * Deterministic 32-bit hash from arena code + round index for offline Duel Mode parity.
 */
export function hashArenaSeed(arenaCode, roundIndex) {
  const str = `${String(arenaCode).trim().toUpperCase()}#${roundIndex}`;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1234567;
}

export function buildArenaRoundCase(seed, difficulty, roundNumber) {
  const c = generateCase(difficulty, { seed });
  c.title = `[Ronde ${roundNumber}] ${c.layoutName}`;
  return c;
}

export function buildOfflineDuelPlan(arenaCode, totalRounds = 5, difficultyMix = "mixed") {
  const pool = DIFF_MIX_POOLS[difficultyMix] ?? DIFF_MIX_POOLS.mixed;
  const rounds = [];
  for (let i = 1; i <= totalRounds; i++) {
    rounds.push({
      round: i,
      seed: hashArenaSeed(arenaCode, i),
      difficulty: pool[(i - 1) % pool.length],
    });
  }
  return rounds;
}

export async function checkLiveServer() {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.ok && data?.multiplayer);
  } catch {
    return false;
  }
}

async function apiJson(url, method = "GET", body = null) {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Server error (${res.status})`);
  }
  return data;
}

export function createLiveRoom({ hostName, totalRounds, difficultyMix, timeLimitSec = 60 }) {
  return apiJson("/api/rooms", "POST", { hostName, totalRounds, difficultyMix, timeLimitSec });
}

export function joinLiveRoom(code, playerName) {
  return apiJson(`/api/rooms/${encodeURIComponent(code.trim().toUpperCase())}/join`, "POST", { playerName });
}

export function startLiveRoomRound(code, hostToken) {
  return apiJson(`/api/rooms/${encodeURIComponent(code)}/start`, "POST", { hostToken });
}

export function endLiveRoomRound(code, hostToken) {
  return apiJson(`/api/rooms/${encodeURIComponent(code)}/end-round`, "POST", { hostToken });
}

export function finishLiveRoom(code, hostToken) {
  return apiJson(`/api/rooms/${encodeURIComponent(code)}/finish`, "POST", { hostToken });
}

export function submitLiveRoundResult(code, payload) {
  return apiJson(`/api/rooms/${encodeURIComponent(code)}/submit`, "POST", payload);
}

export function subscribeLiveRoom(code, onUpdate) {
  const cleanCode = encodeURIComponent(code.trim().toUpperCase());
  let es = null;
  let pollTimer = null;
  let closed = false;

  const pollOnce = async () => {
    if (closed) return;
    try {
      const data = await apiJson(`/api/rooms/${cleanCode}`, "GET");
      if (data.room && !closed) onUpdate(data.room);
    } catch {
      // Ignore transient poll errors
    }
  };

  if (typeof EventSource !== "undefined") {
    try {
      es = new EventSource(`/api/rooms/${cleanCode}/stream`);
      es.onmessage = (evt) => {
        if (closed) return;
        try {
          onUpdate(JSON.parse(evt.data));
        } catch {
          // Ignore malformed event
        }
      };
    } catch {
      // Fallback to polling
    }
  }

  pollTimer = setInterval(pollOnce, 1800);

  return () => {
    closed = true;
    if (es) es.close();
    if (pollTimer) clearInterval(pollTimer);
  };
}
