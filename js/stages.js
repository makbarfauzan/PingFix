import { generateTargetedCase } from "./generator.js";

export const FREE_STAGE_LIMIT = 3; // Stage 1–3 gratis; Stage 4–8 paket lanjutan/kelas
const STORAGE_KEY = "pingfix_stage_progress_v1";

export const STAGES = [
  {
    number: 1,
    title: "Hari Pertama: Ruang Staf",
    chapter: "Bab 1 • Fondasi LAN",
    summary: "Pasang koneksi awal 2 PC dan 1 Server lokal lewat Switch. Pastikan jalur fisik aktif.",
    topicTag: "Kabel & Port Switch",
    layoutId: "easy_star",
    faultPlan: ["cable_or_port_down"],
    difficulty: "easy",
    useHostname: false,
    storyPrefix: "[Stage 1: Instalasi Awal]",
    free: true,
    baseSeed: 10100,
  },
  {
    number: 2,
    title: "Tambah Perangkat Baru",
    chapter: "Bab 1 • Pengalamatan IP",
    summary: "PC baru bergabung ke jaringan lokal, namun salah subnet IP sehingga gagal terhubung.",
    topicTag: "IP & Subnetting",
    layoutId: "easy_triangle",
    faultPlan: ["wrong_subnet_ip"],
    difficulty: "easy",
    useHostname: false,
    storyPrefix: "[Stage 2: Perluasan LAN]",
    free: true,
    baseSeed: 20200,
  },
  {
    number: 3,
    title: "Kantor Dibagi 2 Segmen",
    chapter: "Bab 2 • Routing Antar-LAN",
    summary: "Jaringan dipisah menjadi LAN A dan LAN B memakai Router. Pastikan Default Gateway tepat.",
    topicTag: "Default Gateway",
    layoutId: "medium_dual_lan",
    faultPlan: ["wrong_gateway"],
    difficulty: "medium",
    useHostname: false,
    storyPrefix: "[Stage 3: Segmen Router]",
    free: true,
    baseSeed: 30300,
  },
  {
    number: 4,
    title: "Kantor Go Online (NAT)",
    chapter: "Bab 3 • Akses Internet",
    summary: "Router dihubungkan ke Server Publik di Internet. IP privat harus diterjemahkan lewat NAT.",
    topicTag: "Setting NAT",
    layoutId: "medium_nat_wan",
    faultPlan: ["nat_disabled"],
    difficulty: "medium",
    useHostname: false,
    storyPrefix: "[Stage 4: Go Online]",
    free: false,
    baseSeed: 40400,
  },
  {
    number: 5,
    title: "Jam Sibuk & Bandwidth Penuh",
    chapter: "Bab 3 • Manajemen Trafik",
    summary: "Banyak PC mengakses Internet bersamaan. Atur pembagian Mbps (QoS) agar PC utama lancar.",
    topicTag: "Manajemen Bandwidth (QoS)",
    layoutId: "medium_qos_bus",
    faultPlan: ["bandwidth_insufficient"],
    difficulty: "medium",
    useHostname: true,
    storyPrefix: "[Stage 5: QoS Kantor]",
    free: false,
    baseSeed: 50500,
  },
  {
    number: 6,
    title: "Buka Kantor Cabang (2 Router)",
    chapter: "Bab 4 • Multi-Router",
    summary: "Cabang baru terhubung melalui link Backbone /30. Tangani dua kerusakan sekaligus.",
    topicTag: "Backbone + NAT",
    layoutId: "hard_dual_router",
    faultPlan: ["cable_or_port_down", "nat_wrong_subnet"],
    difficulty: "hard",
    useHostname: false,
    storyPrefix: "[Stage 6: 2 Router Backbone]",
    free: false,
    baseSeed: 60600,
  },
  {
    number: 7,
    title: "Gedung Kampus 3-Jalur",
    chapter: "Bab 4 • Routing & QoS",
    summary: "Dua segmen LAN bertemu di satu Router Pusat menuju Internet dengan gangguan ganda.",
    topicTag: "Gateway + QoS Overload",
    layoutId: "hard_three_arm",
    faultPlan: ["wrong_gateway", "bandwidth_overload"],
    difficulty: "hard",
    useHostname: true,
    storyPrefix: "[Stage 7: Kampus 3-Interface]",
    free: false,
    baseSeed: 70700,
  },
  {
    number: 8,
    title: "Final: Infrastruktur 5-Router",
    chapter: "Bab 5 • Arsitektur Enterprise",
    summary: "3 Router cabang kiri → Router Tengah → Router Kanan menuju Cloud Publik dengan 2 bug ganda.",
    topicTag: "5-Router + NAT + DNS",
    layoutId: "hard_five_router_tree",
    faultPlan: ["nat_disabled", "wrong_dns"],
    difficulty: "hard",
    useHostname: true,
    storyPrefix: "[Stage 8: Final 5-Router]",
    free: false,
    baseSeed: 80800,
  },
];

export function loadStageProgress(storage = typeof localStorage !== "undefined" ? localStorage : null) {
  const defaults = {
    highestCleared: 0,
    stars: {}, // { "1": 3, "2": 2, ... }
    demoUnlocked: false,
    premiumUnlocked: false,
  };
  if (!storage) return defaults;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      highestCleared: Number(parsed.highestCleared || 0),
      stars: parsed.stars && typeof parsed.stars === "object" ? parsed.stars : {},
      demoUnlocked: Boolean(parsed.demoUnlocked),
      premiumUnlocked: Boolean(parsed.premiumUnlocked),
    };
  } catch {
    return defaults;
  }
}

export function saveStageProgress(progress, storage = typeof localStorage !== "undefined" ? localStorage : null) {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage issues
  }
}

export function isFullAccessEnabled(progress, urlSearch = typeof location !== "undefined" ? location.search : "") {
  const params = new URLSearchParams(urlSearch);
  if (params.get("demo") === "1") return true;
  return Boolean(progress.demoUnlocked || progress.premiumUnlocked);
}

/**
 * Checks whether a given stage (1..8) can be played right now.
 */
export function getStageLockStatus(stageNumber, progress, fullAccess = false) {
  const stage = STAGES.find((s) => s.number === stageNumber);
  if (!stage) return { unlocked: false, reason: "Stage tidak ditemukan" };

  if (fullAccess) return { unlocked: true, reason: "Mode Demo / Akses Penuh aktif" };

  if (stageNumber > FREE_STAGE_LIMIT) {
    return {
      unlocked: false,
      paywalled: true,
      reason: `Gratis s.d. Stage ${FREE_STAGE_LIMIT}`,
    };
  }

  if (stageNumber === 1 || progress.highestCleared >= stageNumber - 1) {
    return { unlocked: true, reason: "" };
  }

  return {
    unlocked: false,
    paywalled: false,
    reason: `Butuh Stage ${stageNumber - 1}`,
  };
}

/**
 * Unlock-synced Practice Mode rules:
 * - "easy": always unlocked
 * - "medium": unlocked after Stage 5 OR fullAccess
 * - "hard": unlocked after Stage 8 OR fullAccess
 */
export function getPracticeDifficultyStatus(difficulty, progress, fullAccess = false) {
  if (difficulty === "easy") {
    return { unlocked: true, reason: "Terbuka gratis untuk pemanasan" };
  }
  if (fullAccess) {
    return { unlocked: true, reason: "Terbuka lewat Mode Demo / Paket Penuh" };
  }
  if (difficulty === "medium") {
    const ok = progress.highestCleared >= 5;
    return ok
      ? { unlocked: true, reason: "Terbuka (Stage 5 selesai)" }
      : { unlocked: false, reason: "Tamat Stage 5 untuk membuka latihan Sedang" };
  }
  if (difficulty === "hard") {
    const ok = progress.highestCleared >= 8;
    return ok
      ? { unlocked: true, reason: "Terbuka (Stage 8 selesai)" }
      : { unlocked: false, reason: "Tamat Stage 8 untuk membuka latihan Sulit" };
  }
  return { unlocked: false, reason: "Tidak dikenal" };
}

export function computeStageStars(attempts, hintsShown) {
  if (attempts <= 2 && hintsShown === 0) return 3;
  if (attempts <= 4 && hintsShown <= 1) return 2;
  return 1;
}

export function buildCaseForStage(stageNumber, seedOffset = 0) {
  const stage = STAGES.find((s) => s.number === stageNumber);
  if (!stage) throw new Error(`Unknown stage: ${stageNumber}`);

  const c = generateTargetedCase({
    layoutId: stage.layoutId,
    faultPlan: stage.faultPlan,
    difficulty: stage.difficulty,
    useHostname: stage.useHostname,
    title: `Stage ${stage.number}: ${stage.title}`,
    storyPrefix: stage.storyPrefix,
    seed: stage.baseSeed + seedOffset,
  });
  c.stageNumber = stage.number;
  return c;
}
