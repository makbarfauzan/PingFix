import { cloneTopology, generateCase } from "./generator.js";
import {
  buildArenaRoundCase,
  buildOfflineDuelPlan,
  checkLiveServer,
  createLiveRoom,
  endLiveRoomRound,
  finishLiveRoom,
  joinLiveRoom,
  startLiveRoomRound,
  submitLiveRoundResult,
  subscribeLiveRoom,
} from "./multiplayer.js";
import { getNode, runConnectionTest } from "./simulator.js";
import {
  FREE_STAGE_LIMIT,
  STAGES,
  buildCaseForStage,
  computeStageStars,
  getPracticeDifficultyStatus,
  getStageLockStatus,
  isFullAccessEnabled,
  loadStageProgress,
  saveStageProgress,
} from "./stages.js";
import { playPacketAnimation, renderTopologySvg } from "./svgBoard.js";

const BEST_SCORE_KEY = "pingfix_best_score_v1";
const THEME_KEY = "pingfix_theme_v1";
let fieldSeq = 0;
const BASE_POINTS = { easy: 100, medium: 150, hard: 200 };
const COMMON_MASKS = [
  ["255.255.255.0", "/24"],
  ["255.255.255.128", "/25"],
  ["255.255.255.192", "/26"],
  ["255.255.255.224", "/27"],
  ["255.255.255.240", "/28"],
  ["255.255.0.0", "/16"],
];

const state = {
  // practice | stage | mp_live | mp_duel
  gameMode: "practice",
  difficulty: "easy",
  playMode: "exhibition",
  score: 0,
  streak: 0,
  round: 1,
  solvedCount: 0,
  attemptsInRound: 0,
  lives: 3,
  soundEnabled: true,
  currentCase: null,
  workingTopology: null,
  selected: null,
  hintsShown: 0,
  roundFinished: false,
  highlightLinkIds: [],

  // Stage mode
  stageProgress: loadStageProgress(),
  currentStageNumber: 1,

  // Multiplayer state
  liveServerAvailable: false,
  mpRoomCode: "",
  mpHostToken: null,
  mpPlayerId: null,
  mpPlayerToken: null,
  mpPlayerName: "",
  mpUnsubscribe: null,
  mpLastRoom: null,
  mpSubmittedRound: 0,
  mpRoundStartMs: 0,
  mpTimerInterval: null,
  mpRoomCountdownInterval: null,
  duelPlan: [],
  duelCode: "",
  duelTotalElapsedMs: 0,
};

const $ = (id) => document.getElementById(id);
const el = {
  screenStart: $("screen-start"),
  screenStages: $("screen-stages"),
  screenMp: $("screen-mp"),
  screenGame: $("screen-game"),
  screenGameover: $("screen-gameover"),

  btnToggleDemo: $("btn-toggle-demo"),
  hubStageProgress: $("hub-stage-progress"),
  hubStageBar: $("hub-stage-bar"),
  hubStageNext: $("hub-stage-next"),
  btnOpenStages: $("btn-open-stages"),
  hubPracticeSync: $("hub-practice-sync"),
  lockEasyNote: $("lock-easy-note"),
  lockMediumNote: $("lock-medium-note"),
  lockHardNote: $("lock-hard-note"),
  btnStartPractice: $("btn-start-practice"),
  hubMpDot: $("hub-mp-dot"),
  hubMpStatus: $("hub-mp-status"),
  btnOpenMp: $("btn-open-mp"),
  bestScore: $("best-score"),
  btnOpenHelpStart: $("btn-open-help-start"),

  stagesSummaryBadge: $("stages-summary-badge"),
  stagesProgressBar: $("stages-progress-bar"),
  stagesProgressNote: $("stages-progress-note"),
  btnStagesDemo: $("btn-stages-demo"),
  btnStagesBack: $("btn-stages-back"),
  stagesGrid: $("stages-grid"),

  mpServerBadge: $("mp-server-badge"),
  btnMpBack: $("btn-mp-back"),
  mpSetupView: $("mp-setup-view"),
  mpLiveTag: $("mp-live-tag"),
  mpLiveDesc: $("mp-live-desc"),
  mpLiveOfflineBanner: $("mp-live-offline-banner"),
  mpLiveForms: $("mp-live-forms"),
  mpHostName: $("mp-host-name"),
  mpHostRounds: $("mp-host-rounds"),
  mpHostTime: $("mp-host-time"),
  mpHostMix: $("mp-host-mix"),
  btnMpCreate: $("btn-mp-create"),
  mpJoinCode: $("mp-join-code"),
  mpJoinName: $("mp-join-name"),
  btnMpJoin: $("btn-mp-join"),
  mpErrorMsg: $("mp-error-msg"),
  duelCode: $("duel-code"),
  duelRounds: $("duel-rounds"),
  duelMix: $("duel-mix"),
  btnDuelStart: $("btn-duel-start"),

  mpRoomView: $("mp-room-view"),
  mpRoomCodeBig: $("mp-room-code-big"),
  btnMpCopyCode: $("btn-mp-copy-code"),
  mpRoomSubtitle: $("mp-room-subtitle"),
  mpRoomCountdown: $("mp-room-countdown"),
  btnMpHostStart: $("btn-mp-host-start"),
  btnMpHostEndRound: $("btn-mp-host-end-round"),
  btnMpHostFinish: $("btn-mp-host-finish"),
  btnMpLeave: $("btn-mp-leave"),
  mpPodium: $("mp-podium"),
  mpPlayerCount: $("mp-player-count"),
  mpLeaderboard: $("mp-leaderboard"),

  hudScore: $("hud-score"),
  hudStreak: $("hud-streak"),
  hudRound: $("hud-round"),
  hudTimerWrap: $("hud-timer-wrap"),
  hudTimer: $("hud-timer"),
  hudLives: $("hud-lives"),
  btnOpenHelp: $("btn-open-help"),
  btnSound: $("btn-sound"),
  btnExit: $("btn-exit"),

  caseDiffTag: $("case-diff-tag"),
  caseModeTag: $("case-mode-tag"),
  caseIdTag: $("case-id-tag"),
  caseTitle: $("case-title"),
  caseStory: $("case-story"),
  caseTarget: $("case-target"),
  svg: $("topology-svg"),
  quickBar: $("device-quick-bar"),

  inspectorTitle: $("inspector-title"),
  inspectorKind: $("inspector-kind"),
  inspectorBody: $("inspector-body"),
  roundStatusBadge: $("round-status-badge"),
  btnPing: $("btn-ping"),
  btnHint: $("btn-hint"),
  btnReset: $("btn-reset"),
  btnGiveup: $("btn-giveup"),
  btnNext: $("btn-next"),
  pingInline: $("ping-inline-summary"),
  terminal: $("terminal-output"),
  hintBox: $("hint-box"),
  solutionBox: $("solution-box"),

  goTitle: $("go-title"),
  goSubtitle: $("go-subtitle"),
  goReason: $("gameover-reason"),
  goSolution: $("gameover-solution"),
  goScore: $("go-score"),
  goSolved: $("go-solved"),
  goBest: $("go-best"),
  goThirdLabel: $("go-third-label"),
  btnPlayAgain: $("btn-play-again"),
  btnGoHome: $("btn-go-home"),

  modalHelp: $("modal-help"),
  btnCloseHelp: $("btn-close-help"),
};

let audioCtx = null;
function playTone(type) {
  if (!state.soundEnabled) return;
  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    if (!audioCtx) audioCtx = new AudioCtor();
    if (audioCtx.state === "suspended") audioCtx.resume();

    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    if (type === "ok") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.08);
      osc.frequency.setValueAtTime(783.99, now + 0.16);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.start(now);
      osc.stop(now + 0.35);
    } else if (type === "fail") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.linearRampToValueAtTime(140, now + 0.22);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.start(now);
      osc.stop(now + 0.25);
    } else {
      osc.type = "sine";
      osc.frequency.setValueAtTime(440, now);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.start(now);
      osc.stop(now + 0.07);
    }
  } catch {
    // Ignore audio restrictions
  }
}

function getBestScore() {
  try {
    return Number(localStorage.getItem(BEST_SCORE_KEY) || 0) || 0;
  } catch {
    return 0;
  }
}

function saveBestScore(score) {
  try {
    if (score > getBestScore()) {
      localStorage.setItem(BEST_SCORE_KEY, String(score));
    }
  } catch {
    // Ignore storage issues
  }
}

function showScreen(name) {
  el.screenStart.hidden = name !== "start";
  el.screenStages.hidden = name !== "stages";
  el.screenMp.hidden = name !== "mp";
  el.screenGame.hidden = name !== "game";
  el.screenGameover.hidden = name !== "gameover";
}

function stopMpTimer() {
  if (state.mpTimerInterval) {
    clearInterval(state.mpTimerInterval);
    state.mpTimerInterval = null;
  }
}

function fullAccess() {
  return isFullAccessEnabled(state.stageProgress);
}

function toggleDemoMode() {
  playTone("click");
  state.stageProgress.demoUnlocked = !state.stageProgress.demoUnlocked;
  saveStageProgress(state.stageProgress);
  syncStartHub();
  if (!el.screenStages.hidden) renderStagesGrid();
}

function getTheme() {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Ignore storage issues
  }
  const isDark = next === "dark";
  document.querySelectorAll(".js-theme-toggle").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(isDark));
    btn.setAttribute("aria-label", isDark ? "Ubah ke mode terang" : "Ubah ke mode gelap");
    const label = btn.querySelector(".js-theme-label");
    if (label) label.textContent = isDark ? "Mode Terang" : "Mode Gelap";
    const useEl = btn.querySelector("use");
    if (useEl) useEl.setAttribute("href", isDark ? "#icon-sun" : "#icon-moon");
  });
}

function toggleTheme() {
  playTone("click");
  applyTheme(getTheme() === "dark" ? "light" : "dark");
}

function syncStartHub() {
  const full = fullAccess();
  const demoLabel = `Mode Demo Penguji: ${full ? "AKTIF" : "OFF"}`;
  el.btnToggleDemo.textContent = demoLabel;
  el.btnToggleDemo.setAttribute("aria-pressed", String(full));
  el.btnToggleDemo.className = full ? "btn btn--sm btn--success" : "btn btn--sm";
  el.btnStagesDemo.textContent = demoLabel;
  el.btnStagesDemo.setAttribute("aria-pressed", String(full));
  el.btnStagesDemo.className = full ? "btn btn--sm btn--success" : "btn btn--sm";

  const cleared = state.stageProgress.highestCleared;
  const totalStars = Object.values(state.stageProgress.stars).reduce((s, v) => s + Number(v || 0), 0);
  const pct = Math.round((cleared / STAGES.length) * 100);
  el.hubStageProgress.textContent = `${cleared}/${STAGES.length} Stage (${totalStars}/${STAGES.length * 3} Bintang)`;
  el.stagesSummaryBadge.textContent = `${cleared}/${STAGES.length} Selesai (${totalStars}/${STAGES.length * 3} Bintang)`;
  if (el.hubStageBar) el.hubStageBar.style.width = `${pct}%`;
  if (el.stagesProgressBar) el.stagesProgressBar.style.width = `${pct}%`;

  if (el.hubStageNext) {
    if (cleared >= STAGES.length) {
      el.hubStageNext.textContent = "Semua 8 Stage telah diselesaikan";
    } else {
      const nextStage = STAGES[Math.min(cleared, STAGES.length - 1)];
      el.hubStageNext.textContent = `Berikutnya: Stage ${nextStage.number} (${nextStage.title})`;
    }
  }

  const easyStat = getPracticeDifficultyStatus("easy", state.stageProgress, full);
  const medStat = getPracticeDifficultyStatus("medium", state.stageProgress, full);
  const hardStat = getPracticeDifficultyStatus("hard", state.stageProgress, full);

  el.lockEasyNote.textContent = easyStat.unlocked ? "Terbuka" : "Terkunci";
  el.lockMediumNote.textContent = medStat.unlocked ? "Terbuka" : "Buka di Stage 5";
  el.lockHardNote.textContent = hardStat.unlocked ? "Terbuka" : "Buka di Stage 8";

  const updateDiffInput = (val, unlocked) => {
    const input = document.querySelector(`input[name="difficulty"][value="${val}"]`);
    if (!input) return;
    input.disabled = !unlocked;
    const pill = input.closest(".seg-option");
    if (pill) pill.classList.toggle("is-locked", !unlocked);
    if (!unlocked && input.checked) {
      const easyIn = document.querySelector('input[name="difficulty"][value="easy"]');
      if (easyIn) easyIn.checked = true;
    }
  };
  updateDiffInput("easy", easyStat.unlocked);
  updateDiffInput("medium", medStat.unlocked);
  updateDiffInput("hard", hardStat.unlocked);

  el.hubPracticeSync.textContent = full ? "Mode Demo: Semua Terbuka" : "Ikut Progres Stage";
  const best = getBestScore();
  el.bestScore.textContent = best > 0 ? `Skor terbaik tersimpan: ${best}` : "Belum ada skor tersimpan.";
}

function buildStarRow(stars) {
  const wrap = document.createElement("div");
  wrap.className = "stage-stars";
  wrap.setAttribute("aria-label", `${stars} dari 3 bintang`);
  for (let i = 1; i <= 3; i++) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "15");
    svg.setAttribute("height", "15");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", `star-svg${i <= stars ? " is-filled" : ""}`);
    const poly = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
    poly.setAttribute("points", "10,2 12.6,7.2 18.3,8 14.1,12 15.1,17.7 10,15 4.9,17.7 5.9,12 1.7,8 7.4,7.2");
    poly.setAttribute("fill", i <= stars ? "currentColor" : "none");
    poly.setAttribute("stroke", "currentColor");
    poly.setAttribute("stroke-width", "1.6");
    poly.setAttribute("stroke-linejoin", "round");
    svg.appendChild(poly);
    wrap.appendChild(svg);
  }
  return wrap;
}

// ============================================================
// STAGE MAP SCREEN
// ============================================================

function renderStagesGrid() {
  const full = fullAccess();
  const clearedCount = state.stageProgress.highestCleared;
  const pct = Math.round((clearedCount / STAGES.length) * 100);
  if (el.stagesProgressBar) el.stagesProgressBar.style.width = `${pct}%`;

  el.stagesGrid.innerHTML = "";
  let markedNext = false;

  for (const s of STAGES) {
    const lock = getStageLockStatus(s.number, state.stageProgress, full);
    const stars = Number(state.stageProgress.stars[String(s.number)] || 0);
    const cleared = stars > 0;
    const isNext = lock.unlocked && !cleared && !markedNext;
    if (isNext) markedNext = true;

    const card = document.createElement("article");
    card.className = `stage-card${lock.unlocked ? "" : " is-locked"}${cleared ? " is-cleared" : ""}${isNext ? " is-next" : ""}`;

    const head = document.createElement("div");
    head.className = "stage-card-head";

    const leftHead = document.createElement("div");
    leftHead.style.cssText = "display:flex;align-items:center;gap:8px;";
    const numSpan = document.createElement("span");
    numSpan.className = "stage-num";
    numSpan.textContent = String(s.number).padStart(2, "0");
    const diffTag = document.createElement("span");
    diffTag.className = `tag tag--${s.difficulty}`;
    diffTag.textContent = s.difficulty === "easy" ? "Dasar" : s.difficulty === "medium" ? "Menengah" : "Lanjutan";
    leftHead.appendChild(numSpan);
    leftHead.appendChild(diffTag);

    const badge = document.createElement("span");
    badge.className = cleared ? "spec-tag spec-tag--ok" : "spec-tag";
    badge.textContent = cleared ? "Lulus" : s.number <= FREE_STAGE_LIMIT ? "Gratis" : "Paket Lanjutan";

    head.appendChild(leftHead);
    head.appendChild(badge);
    card.appendChild(head);

    const chap = document.createElement("span");
    chap.className = "spec-label";
    chap.textContent = s.chapter;
    card.appendChild(chap);

    const h2 = document.createElement("h2");
    h2.textContent = s.title;
    card.appendChild(h2);

    const desc = document.createElement("p");
    desc.className = "stage-desc";
    desc.textContent = s.summary;
    card.appendChild(desc);

    const topic = document.createElement("div");
    topic.className = "route-note";
    topic.textContent = `Topik: ${s.topicTag}`;
    card.appendChild(topic);

    const foot = document.createElement("div");
    foot.className = "stage-foot";
    foot.appendChild(buildStarRow(stars));

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = lock.unlocked ? (isNext ? "btn btn--sm btn--primary" : "btn btn--sm") : "btn btn--sm";
    btn.disabled = !lock.unlocked;
    btn.textContent = lock.unlocked ? (cleared ? "Main Ulang" : "Mainkan") : lock.reason;
    btn.addEventListener("click", () => startStage(s.number));
    foot.appendChild(btn);

    card.appendChild(foot);
    el.stagesGrid.appendChild(card);
  }
}

function startStage(stageNumber) {
  playTone("click");
  state.gameMode = "stage";
  state.currentStageNumber = stageNumber;
  state.playMode = "exhibition"; // Stage Mode lets learners retry freely with stars tracking
  state.score = 0;
  state.streak = 0;
  state.round = stageNumber;
  state.solvedCount = 0;
  state.lives = 3;

  const c = buildCaseForStage(stageNumber, 0);
  state.difficulty = c.difficulty;
  showScreen("game");
  loadCaseIntoGame(c);
}

// ============================================================
// HUD / BOARD / INSPECTOR / TERMINAL
// ============================================================

function renderHud() {
  el.hudScore.textContent = String(state.score);
  el.hudStreak.textContent = String(state.streak);
  el.hudRound.textContent =
    state.gameMode === "stage"
      ? `Stage ${state.currentStageNumber}/8`
      : state.gameMode === "mp_live" && state.mpLastRoom
      ? `${state.mpLastRoom.currentRound}/${state.mpLastRoom.totalRounds}`
      : state.gameMode === "mp_duel"
      ? `${state.round}/${state.duelPlan.length}`
      : String(state.round);

  el.hudLives.innerHTML = "";
  if (state.playMode === "exhibition" || state.gameMode !== "practice") {
    const inf = document.createElement("span");
    inf.className = "life-inf";
    inf.textContent = "∞";
    inf.setAttribute("aria-label", "Tak terbatas");
    el.hudLives.appendChild(inf);
    return;
  }

  for (let i = 0; i < 3; i++) {
    const span = document.createElement("span");
    span.className = `life-heart${i < state.lives ? "" : " is-lost"}`;
    span.setAttribute("aria-hidden", "true");
    span.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 20 20"><path d="M10 17.5 3.4 11.2A4.3 4.3 0 0 1 9.5 5.1L10 5.6l.5-.5a4.3 4.3 0 0 1 6.1 6.1L10 17.5Z" fill="currentColor"/></svg>';
    el.hudLives.appendChild(span);
  }
  el.hudLives.setAttribute("aria-label", `${state.lives} dari 3 nyawa`);
}

function renderQuickBar() {
  if (!el.quickBar || !state.workingTopology) return;
  el.quickBar.innerHTML = "";

  for (const node of state.workingTopology.nodes) {
    const btn = document.createElement("button");
    btn.type = "button";
    const isSel = state.selected?.kind === "node" && state.selected.id === node.id;
    btn.className = `quick-chip${isSel ? " is-selected" : ""}`;
    btn.textContent = node.label;
    btn.addEventListener("click", () => {
      playTone("click");
      state.selected = { kind: "node", id: node.id };
      renderBoard();
      renderInspector();
    });
    el.quickBar.appendChild(btn);
  }

  for (const link of state.workingTopology.links) {
    if (link.cableOk !== false) continue;
    const nodeA = getNode(state.workingTopology, link.a);
    const nodeB = getNode(state.workingTopology, link.b);
    const btn = document.createElement("button");
    btn.type = "button";
    const isSel = state.selected?.kind === "link" && state.selected.id === link.id;
    btn.className = `quick-chip is-fault${isSel ? " is-selected" : ""}`;
    btn.textContent = `× Kabel ${nodeA?.label ?? link.a} ↔ ${nodeB?.label ?? link.b}`;
    btn.addEventListener("click", () => {
      playTone("click");
      state.selected = { kind: "link", id: link.id };
      renderBoard();
      renderInspector();
    });
    el.quickBar.appendChild(btn);
  }
}

function renderBoard() {
  if (!state.workingTopology || !state.currentCase) return;
  renderTopologySvg(el.svg, state.workingTopology, {
    selected: state.selected,
    sourceId: state.currentCase.testSpec.sourceId,
    targetId: "srv1",
    highlightLinkIds: state.highlightLinkIds,
    onSelectNode: (nodeId) => {
      playTone("click");
      state.selected = { kind: "node", id: nodeId };
      renderBoard();
      renderInspector();
    },
    onSelectLink: (linkId) => {
      playTone("click");
      state.selected = { kind: "link", id: linkId };
      renderBoard();
      renderInspector();
    },
  });
  renderQuickBar();
}

function createField(labelText, inputEl) {
  const wrap = document.createElement("div");
  wrap.className = "field";
  const lbl = document.createElement("label");
  lbl.textContent = labelText;
  const targetInput = inputEl.matches?.("input, select") ? inputEl : inputEl.querySelector("input, select");
  if (targetInput) {
    if (!targetInput.id) {
      fieldSeq += 1;
      targetInput.id = `insp-field-${fieldSeq}`;
    }
    lbl.htmlFor = targetInput.id;
  }
  wrap.appendChild(lbl);
  wrap.appendChild(inputEl);
  return wrap;
}

function createMaskEditor(currentMask, onChange) {
  const row = document.createElement("div");
  row.className = "mask-row";

  const input = document.createElement("input");
  input.type = "text";
  input.value = currentMask;
  input.placeholder = "255.255.255.0";
  input.disabled = state.roundFinished;
  input.addEventListener("input", () => onChange(input.value));

  const select = document.createElement("select");
  select.ariaLabel = "Pilih cepat subnet mask";
  select.disabled = state.roundFinished;
  const blankOpt = document.createElement("option");
  blankOpt.value = "";
  blankOpt.textContent = "CIDR";
  select.appendChild(blankOpt);
  for (const [val, label] of COMMON_MASKS) {
    const opt = document.createElement("option");
    opt.value = val;
    opt.textContent = label;
    if (val === currentMask) opt.selected = true;
    select.appendChild(opt);
  }
  select.addEventListener("change", () => {
    if (select.value) {
      input.value = select.value;
      onChange(select.value);
    }
  });

  row.appendChild(input);
  row.appendChild(select);
  return row;
}

function renderInspector() {
  const container = el.inspectorBody;
  container.innerHTML = "";
  if (!state.workingTopology || !state.selected) {
    el.inspectorTitle.textContent = "Inspektur Perangkat";
    el.inspectorKind.textContent = "Belum dipilih";
    container.innerHTML = `<p class="muted-note">Belum ada perangkat dipilih. Klik salah satu PC, Switch, Router, Server, atau kabel pada diagram untuk memeriksa dan mengubah konfigurasinya.</p>`;
    return;
  }

  if (state.selected.kind === "link") {
    const link = state.workingTopology.links.find((l) => l.id === state.selected.id);
    if (!link) return;
    const nodeA = getNode(state.workingTopology, link.a);
    const nodeB = getNode(state.workingTopology, link.b);

    el.inspectorTitle.textContent = `${nodeA?.label ?? link.a} ↔ ${nodeB?.label ?? link.b}`;
    el.inspectorKind.textContent = "Kabel LAN";

    const row = document.createElement("div");
    row.className = "toggle-row";
    const statusText = document.createElement("span");
    statusText.innerHTML = `Kondisi Kabel: <strong>${link.cableOk ? "TERSAMBUNG" : "TERPUTUS"}</strong>`;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = link.cableOk ? "btn btn--sm" : "btn btn--sm btn--primary";
    btn.textContent = link.cableOk ? "Putuskan" : "Sambungkan Kabel";
    btn.disabled = state.roundFinished;
    btn.addEventListener("click", () => {
      link.cableOk = !link.cableOk;
      playTone("click");
      renderBoard();
      renderInspector();
    });

    row.appendChild(statusText);
    row.appendChild(btn);
    container.appendChild(row);

    const note = document.createElement("p");
    note.style.cssText = "margin:0;color:var(--ink-dim);font-size:0.8rem;";
    note.textContent = `Menghubungkan port ${link.aPort} ke ${link.bPort}.`;
    container.appendChild(note);
    return;
  }

  const node = getNode(state.workingTopology, state.selected.id);
  if (!node) return;
  el.inspectorTitle.textContent = node.label;
  el.inspectorKind.textContent = node.type.toUpperCase();

  if (node.type === "pc" || node.type === "server") {
    const ipInput = document.createElement("input");
    ipInput.type = "text";
    ipInput.value = node.ip ?? "";
    ipInput.disabled = state.roundFinished;
    ipInput.addEventListener("input", () => {
      node.ip = ipInput.value;
      renderBoard();
    });
    container.appendChild(createField("Alamat IP (IPv4)", ipInput));

    const maskEditor = createMaskEditor(node.mask ?? "", (val) => {
      node.mask = val;
      renderBoard();
    });
    container.appendChild(createField("Subnet Mask", maskEditor));

    const gwInput = document.createElement("input");
    gwInput.type = "text";
    gwInput.value = node.gateway ?? "";
    gwInput.placeholder = "Contoh: 192.168.10.1";
    gwInput.disabled = state.roundFinished;
    gwInput.addEventListener("input", () => {
      node.gateway = gwInput.value;
    });
    container.appendChild(createField("Default Gateway", gwInput));

    const dnsInput = document.createElement("input");
    dnsInput.type = "text";
    dnsInput.value = node.dns ?? "";
    dnsInput.placeholder = "Contoh: 203.0.10.10";
    dnsInput.disabled = state.roundFinished;
    dnsInput.addEventListener("input", () => {
      node.dns = dnsInput.value;
    });
    container.appendChild(createField("DNS Server", dnsInput));

    const nicRow = document.createElement("div");
    nicRow.className = "toggle-row";
    nicRow.innerHTML = `<span>Port NIC (eth0): <strong>${node.portUp ? "UP" : "DOWN"}</strong></span>`;
    const nicBtn = document.createElement("button");
    nicBtn.type = "button";
    nicBtn.className = node.portUp ? "btn btn--sm" : "btn btn--sm btn--primary";
    nicBtn.textContent = node.portUp ? "Matikan" : "Nyalakan";
    nicBtn.disabled = state.roundFinished;
    nicBtn.addEventListener("click", () => {
      node.portUp = !node.portUp;
      playTone("click");
      renderBoard();
      renderInspector();
    });
    nicRow.appendChild(nicBtn);
    container.appendChild(nicRow);
    return;
  }

  if (node.type === "switch") {
    for (const [portName, isUp] of Object.entries(node.ports ?? {})) {
      const row = document.createElement("div");
      row.className = "toggle-row";
      row.innerHTML = `<span>Port <code>${portName}</code>: <strong>${isUp ? "UP" : "DOWN"}</strong></span>`;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = isUp ? "btn btn--sm" : "btn btn--sm btn--primary";
      btn.textContent = isUp ? "Matikan" : "Aktifkan Port";
      btn.disabled = state.roundFinished;
      btn.addEventListener("click", () => {
        node.ports[portName] = !isUp;
        playTone("click");
        renderBoard();
        renderInspector();
      });
      row.appendChild(btn);
      container.appendChild(row);
    }
    return;
  }

  if (node.type === "router") {
    for (const iface of node.interfaces ?? []) {
      const box = document.createElement("div");
      box.className = "iface-box";

      const head = document.createElement("div");
      head.className = "toggle-row";
      head.style.padding = "0";
      head.style.border = "none";
      head.style.background = "transparent";
      head.innerHTML = `<span><strong>${iface.id}</strong> (${iface.label}): ${iface.up ? "UP" : "DOWN"}</span>`;

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = iface.up ? "btn btn--sm" : "btn btn--sm btn--primary";
      toggleBtn.textContent = iface.up ? "Matikan" : "Aktifkan";
      toggleBtn.disabled = state.roundFinished;
      toggleBtn.addEventListener("click", () => {
        iface.up = !iface.up;
        playTone("click");
        renderBoard();
        renderInspector();
      });
      head.appendChild(toggleBtn);
      box.appendChild(head);

      const ipIn = document.createElement("input");
      ipIn.type = "text";
      ipIn.value = iface.ip;
      ipIn.disabled = state.roundFinished;
      ipIn.addEventListener("input", () => {
        iface.ip = ipIn.value;
        renderBoard();
      });
      box.appendChild(createField("IP Interface", ipIn));

      const maskEd = createMaskEditor(iface.mask, (val) => {
        iface.mask = val;
        renderBoard();
      });
      box.appendChild(createField("Subnet Mask", maskEd));

      container.appendChild(box);
    }

    if (node.routes && node.routes.length > 0) {
      const rBox = document.createElement("div");
      rBox.className = "iface-box";
      rBox.innerHTML = `<strong style="font-size:0.84rem;">Tabel Routing</strong>`;
      for (const r of node.routes) {
        const p = document.createElement("p");
        p.className = "route-note";
        p.textContent = `${r.dest}/${r.mask} → via ${r.nextHop} (${r.iface})`;
        rBox.appendChild(p);
      }
      container.appendChild(rBox);
    }

    if (node.nat) {
      const natBox = document.createElement("div");
      natBox.className = "iface-box";

      const natHead = document.createElement("div");
      natHead.className = "toggle-row";
      natHead.style.padding = "0";
      natHead.style.border = "none";
      natHead.style.background = "transparent";
      natHead.innerHTML = `<span><strong>NAT (Masquerade)</strong>: ${node.nat.enabled ? "ON" : "OFF"}</span>`;

      const natBtn = document.createElement("button");
      natBtn.type = "button";
      natBtn.className = node.nat.enabled ? "btn btn--sm" : "btn btn--sm btn--primary";
      natBtn.textContent = node.nat.enabled ? "Matikan NAT" : "Aktifkan NAT";
      natBtn.disabled = state.roundFinished;
      natBtn.addEventListener("click", () => {
        node.nat.enabled = !node.nat.enabled;
        playTone("click");
        renderBoard();
        renderInspector();
      });
      natHead.appendChild(natBtn);
      natBox.appendChild(natHead);

      const wanSelect = document.createElement("select");
      wanSelect.disabled = state.roundFinished;
      for (const iface of node.interfaces ?? []) {
        const opt = document.createElement("option");
        opt.value = iface.id;
        opt.textContent = `${iface.id} (${iface.label})`;
        if (iface.id === node.nat.wanInterface) opt.selected = true;
        wanSelect.appendChild(opt);
      }
      wanSelect.addEventListener("change", () => {
        node.nat.wanInterface = wanSelect.value;
        playTone("click");
        renderBoard();
      });
      natBox.appendChild(createField("Interface WAN Keluar", wanSelect));

      const srcNetIn = document.createElement("input");
      srcNetIn.type = "text";
      srcNetIn.value = node.nat.sourceSubnet ?? "";
      srcNetIn.placeholder = "192.168.10.0";
      srcNetIn.disabled = state.roundFinished;
      srcNetIn.addEventListener("input", () => {
        node.nat.sourceSubnet = srcNetIn.value;
      });
      natBox.appendChild(createField("Source Subnet (LAN)", srcNetIn));

      const natMaskEd = createMaskEditor(node.nat.sourceMask ?? "255.255.255.0", (val) => {
        node.nat.sourceMask = val;
      });
      natBox.appendChild(createField("Source Mask NAT", natMaskEd));

      container.appendChild(natBox);
    }

    if (node.qos?.enabled) {
      const qosBox = document.createElement("div");
      qosBox.className = "iface-box";
      qosBox.innerHTML = `<strong style="font-size:0.86rem;">Manajemen Bandwidth (QoS)</strong>`;

      const meter = document.createElement("div");
      const updateMeter = () => {
        const used = (node.qos.allocations ?? []).reduce((s, a) => s + Number(a.limitMbps || 0), 0);
        const cap = Number(node.qos.totalMbps);
        meter.className = `qos-meter ${used > cap ? "is-over" : "is-ok"}`;
        meter.innerHTML = `<span>Terpakai: <strong>${used} Mbps</strong></span><span>Kapasitas: <strong>${cap} Mbps</strong></span>`;
      };
      updateMeter();
      qosBox.appendChild(meter);

      for (const rule of node.qos.allocations ?? []) {
        const row = document.createElement("div");
        row.className = "qos-row";

        const lbl = document.createElement("div");
        lbl.innerHTML = `<span style="font-size:0.84rem;">${rule.label}</span><small>Min butuh: ${rule.minRequiredMbps} Mbps</small>`;

        const numIn = document.createElement("input");
        numIn.type = "number";
        numIn.min = "1";
        numIn.max = String(node.qos.totalMbps * 2);
        numIn.value = String(rule.limitMbps);
        numIn.disabled = state.roundFinished;
        numIn.className = "qos-input";
        numIn.setAttribute("aria-label", `Limit bandwidth ${rule.label} dalam Mbps`);
        numIn.addEventListener("input", () => {
          rule.limitMbps = Number(numIn.value || 0);
          updateMeter();
          renderBoard();
        });

        row.appendChild(lbl);
        row.appendChild(numIn);
        qosBox.appendChild(row);
      }

      container.appendChild(qosBox);
    }
  }
}

function setTerminal(lines, tone = "neutral", inlineText = "") {
  el.terminal.textContent = lines.join("\n");
  el.terminal.classList.remove("is-ok", "is-fail");
  if (tone === "ok") el.terminal.classList.add("is-ok");
  if (tone === "fail") el.terminal.classList.add("is-fail");

  if (el.pingInline) {
    el.pingInline.textContent = inlineText || lines[lines.length - 1] || "";
    el.pingInline.classList.remove("is-ok", "is-fail");
    if (tone === "ok") el.pingInline.classList.add("is-ok");
    if (tone === "fail") el.pingInline.classList.add("is-fail");
  }
}

function getSimOptions() {
  return { terseErrors: state.currentCase?.difficulty === "hard" };
}

function loadCaseIntoGame(c) {
  state.currentCase = c;
  state.workingTopology = cloneTopology(c.initialTopology);
  state.selected = { kind: "node", id: c.testSpec.sourceId };
  state.hintsShown = 0;
  state.attemptsInRound = 0;
  state.roundFinished = false;
  state.highlightLinkIds = [];

  el.caseDiffTag.textContent = c.difficultyLabel;
  el.caseDiffTag.className = `tag tag--${c.difficulty}`;
  el.caseModeTag.textContent =
    state.gameMode === "stage"
      ? `Mode Stage`
      : state.gameMode === "mp_live"
      ? `Live Room ${state.mpRoomCode}`
      : state.gameMode === "mp_duel"
      ? `Duel ${state.duelCode}`
      : state.playMode === "exhibition"
      ? "Latihan • Pameran"
      : "Latihan • Tantangan";
  el.caseIdTag.textContent = c.id;
  el.caseTitle.textContent = c.title;
  el.caseStory.textContent = c.story;
  el.caseTarget.textContent = c.testSpec.targetHostname
    ? `ping ${c.testSpec.targetHostname} (${c.testSpec.targetIp})`
    : `ping ${c.testSpec.targetIp}`;

  const isMp = state.gameMode === "mp_live" || state.gameMode === "mp_duel";
  el.hudTimerWrap.hidden = !isMp;
  el.btnHint.hidden = isMp; // Quizizz-style speed duel has no hints
  el.btnHint.textContent = "Hint (0/3)";
  el.btnHint.disabled = false;
  el.btnPing.disabled = false;
  el.btnReset.disabled = false;
  el.btnGiveup.disabled = false;
  el.btnGiveup.textContent = isMp ? "Lewati Ronde" : "Nyerah";
  el.btnNext.hidden = true;
  el.hintBox.hidden = true;
  el.hintBox.textContent = "";
  el.solutionBox.hidden = true;
  el.solutionBox.textContent = "";
  el.roundStatusBadge.textContent = "Siap Uji";

  const initialSymptom = runConnectionTest(state.workingTopology, c.testSpec, getSimOptions());
  setTerminal(
    ["[Gejala awal terdeteksi]", ...initialSymptom.lines],
    "fail",
    initialSymptom.lines[initialSymptom.lines.length - 1]
  );

  renderHud();
  renderBoard();
  renderInspector();
}

// ============================================================
// GAMEPLAY ACTIONS (Practice, Stage, Multiplayer)
// ============================================================

function startPracticeGame() {
  const pickedDiff = document.querySelector('input[name="difficulty"]:checked');
  const pickedMode = document.querySelector('input[name="playmode"]:checked');
  const diff = pickedDiff ? pickedDiff.value : "easy";
  const status = getPracticeDifficultyStatus(diff, state.stageProgress, fullAccess());
  if (!status.unlocked) return;

  playTone("click");
  state.gameMode = "practice";
  state.difficulty = diff;
  state.playMode = pickedMode ? pickedMode.value : "exhibition";
  state.score = 0;
  state.streak = 0;
  state.round = 1;
  state.solvedCount = 0;
  state.lives = 3;

  showScreen("game");
  loadCaseIntoGame(generateCase(state.difficulty, { round: state.round }));
}

async function finishMultiplayerRound(solved) {
  stopMpTimer();
  const elapsedMs = Math.max(200, Date.now() - state.mpRoundStartMs);

  if (state.gameMode === "mp_duel") {
    state.duelTotalElapsedMs += elapsedMs;
    const limitMs = 90000;
    let pts = 0;
    if (solved) {
      const speed = Math.max(0, 1 - elapsedMs / limitMs);
      pts = Math.max(400, Math.min(1000, 600 + Math.round(400 * speed) - Math.max(0, state.attemptsInRound - 1) * 50));
      state.score += pts;
      state.solvedCount += 1;
    }

    el.btnNext.hidden = false;
    el.btnNext.textContent = state.round >= state.duelPlan.length ? "Lihat Hasil Duel" : "Ronde Berikutnya";
    return pts;
  }

  if (state.gameMode === "mp_live") {
    try {
      const res = await submitLiveRoundResult(state.mpRoomCode, {
        playerId: state.mpPlayerId,
        playerToken: state.mpPlayerToken,
        round: state.mpLastRoom.currentRound,
        skip: true,
      });
      state.mpSubmittedRound = state.mpLastRoom.currentRound;
      state.score = res.room.players.find((p) => p.id === state.mpPlayerId)?.score ?? state.score;
      el.btnNext.hidden = false;
      el.btnNext.textContent = "Lihat Leaderboard Room";
      return 0;
    } catch {
      el.btnNext.hidden = false;
      el.btnNext.textContent = "Kembali ke Room";
      return 0;
    }
  }
  return 0;
}

async function handleTestPing() {
  if (!state.workingTopology || !state.currentCase || state.roundFinished) return;

  // Authoritative server-side verification for Live LAN Multiplayer
  if (state.gameMode === "mp_live") {
    el.btnPing.disabled = true;
    setTerminal(["Mengirim topologi ke server untuk diverifikasi..."], "neutral", "Memverifikasi di server...");
    try {
      const res = await submitLiveRoundResult(state.mpRoomCode, {
        playerId: state.mpPlayerId,
        playerToken: state.mpPlayerToken,
        round: state.mpLastRoom.currentRound,
        topology: state.workingTopology,
      });
      const simRes = res.result ?? { ok: res.solved, lines: [], pathLinkIds: [] };
      state.attemptsInRound = res.attempts ?? state.attemptsInRound + 1;
      state.highlightLinkIds = simRes.pathLinkIds ?? [];
      renderBoard();
      playPacketAnimation(el.svg, state.workingTopology, state.highlightLinkIds, Boolean(res.solved));

      if (res.solved) {
        stopMpTimer();
        playTone("ok");
        state.roundFinished = true;
        state.mpSubmittedRound = state.mpLastRoom.currentRound;
        state.solvedCount += 1;
        state.score = res.room.players.find((p) => p.id === state.mpPlayerId)?.score ?? state.score;

        el.btnReset.disabled = true;
        el.btnGiveup.disabled = true;
        el.btnHint.disabled = true;
        el.btnNext.hidden = false;
        el.btnNext.textContent = "Lihat Leaderboard Room";

        const pts = res.pointsEarned ?? 0;
        el.roundStatusBadge.textContent = `Selesai (+${pts} pts)`;
        setTerminal(
          [...(simRes.lines ?? []), `\n[OK] Diverifikasi server dalam ${state.attemptsInRound} percobaan (+${pts} poin).`],
          "ok",
          `Berhasil (+${pts} poin)`
        );
        renderHud();
        renderInspector();
        el.terminal.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }

      el.btnPing.disabled = false;
      playTone("fail");
      state.streak = 0;
      el.roundStatusBadge.textContent = `Percobaan #${state.attemptsInRound} Gagal`;
      setTerminal(simRes.lines ?? ["Koneksi masih gagal."], "fail", `Gagal: ${(simRes.lines ?? [])[simRes.lines?.length - 1] ?? "Periksa kembali"}`);
      renderHud();
      el.terminal.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (err) {
      el.btnPing.disabled = false;
      setTerminal([`Gagal terhubung ke server verifikasi: ${err.message}`], "fail", `Error: ${err.message}`);
    }
    return;
  }

  state.attemptsInRound += 1;
  const result = runConnectionTest(state.workingTopology, state.currentCase.testSpec, getSimOptions());
  state.highlightLinkIds = result.pathLinkIds;
  renderBoard();
  playPacketAnimation(el.svg, state.workingTopology, result.pathLinkIds, result.ok);

  if (result.ok) {
    playTone("ok");
    state.roundFinished = true;
    el.btnPing.disabled = true;
    el.btnReset.disabled = true;
    el.btnGiveup.disabled = true;
    el.btnHint.disabled = true;

    if (state.gameMode === "mp_duel") {
      const pts = await finishMultiplayerRound(true);
      el.roundStatusBadge.textContent = `Selesai (+${pts} pts)`;
      setTerminal(
        [...result.lines, `\n[OK] Berhasil dalam ${state.attemptsInRound} percobaan (+${pts} poin kecepatan).`],
        "ok",
        `Berhasil (+${pts} poin)`
      );
      el.solutionBox.hidden = false;
      el.solutionBox.innerHTML = `<strong>Perbaikan:</strong> ${state.currentCase.faults.map((f) => f.fixText).join(" ")}`;
      renderHud();
      renderInspector();
      el.terminal.scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }

    const base = BASE_POINTS[state.currentCase.difficulty] ?? 100;
    const streakBonus = Math.round(base * (1 + 0.1 * Math.min(state.streak, 5)));
    const earned = Math.max(Math.round(base * 0.5), streakBonus - state.hintsShown * 15);
    state.score += earned;
    state.streak += 1;
    state.solvedCount += 1;
    saveBestScore(state.score);

    if (state.gameMode === "stage") {
      const stars = computeStageStars(state.attemptsInRound, state.hintsShown);
      const prevStars = Number(state.stageProgress.stars[String(state.currentStageNumber)] || 0);
      state.stageProgress.stars[String(state.currentStageNumber)] = Math.max(prevStars, stars);
      if (state.currentStageNumber > state.stageProgress.highestCleared) {
        state.stageProgress.highestCleared = state.currentStageNumber;
      }
      saveStageProgress(state.stageProgress);

      el.roundStatusBadge.textContent = `Stage Lulus (${stars}/3 Bintang)`;
      setTerminal(
        [...result.lines, `\n[OK] Stage ${state.currentStageNumber} selesai (${stars}/3 bintang) dalam ${state.attemptsInRound} percobaan.`],
        "ok",
        `Stage ${state.currentStageNumber} Lulus (${stars}/3 Bintang)`
      );

      const nextNum = state.currentStageNumber + 1;
      const nextLock = getStageLockStatus(nextNum, state.stageProgress, fullAccess());
      el.btnNext.hidden = false;
      if (nextNum <= STAGES.length && nextLock.unlocked) {
        el.btnNext.textContent = `Lanjut Stage ${nextNum}`;
      } else if (nextNum <= STAGES.length && nextLock.paywalled) {
        el.btnNext.textContent = "Kembali ke Peta Stage";
        el.solutionBox.hidden = false;
        el.solutionBox.innerHTML = `<strong>Stage Gratis Selesai.</strong> Stage 4 sampai 8 (NAT, QoS, Multi-Router) termasuk paket lanjutan. Aktifkan <em>Mode Demo Penguji</em> di Peta Stage jika ingin mencoba semuanya.`;
      } else {
        el.btnNext.textContent = "Semua Stage Selesai (Peta Stage)";
      }

      if (el.solutionBox.hidden) {
        el.solutionBox.hidden = false;
        el.solutionBox.innerHTML = `<strong>Ringkasan Perbaikan:</strong> ${state.currentCase.faults.map((f) => f.fixText).join(" ")}`;
      }
    } else {
      el.roundStatusBadge.textContent = `Berhasil (+${earned})`;
      setTerminal(
        [...result.lines, `\n[OK] Kasus selesai dalam ${state.attemptsInRound} percobaan (+${earned} poin).`],
        "ok",
        `Berhasil (+${earned} poin)`
      );
      el.solutionBox.hidden = false;
      el.solutionBox.innerHTML = `<strong>Ringkasan Perbaikan:</strong> ${state.currentCase.faults.map((f) => f.fixText).join(" ")}`;
      el.btnNext.hidden = false;
      el.btnNext.textContent = "Kasus Berikutnya";
    }

    renderHud();
    renderInspector();
    el.terminal.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return;
  }

  // Failed ping
  playTone("fail");
  state.streak = 0;
  if (state.gameMode === "practice" && state.playMode === "challenge") {
    state.lives -= 1;
  }
  el.roundStatusBadge.textContent = `Percobaan #${state.attemptsInRound} Gagal`;
  setTerminal(result.lines, "fail", `Gagal: ${result.lines[result.lines.length - 1]}`);
  renderHud();
  el.terminal.scrollIntoView({ behavior: "smooth", block: "nearest" });

  if (state.gameMode === "practice" && state.playMode === "challenge" && state.lives <= 0) {
    saveBestScore(state.score);
    showSummaryScreen({
      title: "Sesi Selesai",
      subtitle: "Nyawa Teknisi Habis",
      reason: `Gagal pada ronde ${state.round} (${state.currentCase.title}).`,
      solutionHtml: `<strong>Kunci Perbaikan:</strong> ${state.currentCase.faults.map((f) => f.fixText).join(" ")}`,
      thirdValue: String(getBestScore()),
      thirdLabel: "Skor Terbaik",
      playAgainText: "Main Lagi",
    });
  }
}

function showSummaryScreen({ title, subtitle, reason, solutionHtml, thirdValue, thirdLabel, playAgainText }) {
  el.goTitle.textContent = title;
  el.goSubtitle.textContent = subtitle;
  el.goReason.textContent = reason;
  el.goSolution.innerHTML = solutionHtml;
  el.goScore.textContent = String(state.score);
  el.goSolved.textContent = String(state.solvedCount);
  el.goBest.textContent = thirdValue;
  el.goThirdLabel.textContent = thirdLabel;
  el.btnPlayAgain.textContent = playAgainText;
  showScreen("gameover");
}

function handleHint() {
  if (!state.currentCase || state.roundFinished) return;
  if (state.hintsShown >= 3) return;
  playTone("click");
  state.hintsShown += 1;
  el.btnHint.textContent = `Hint (${state.hintsShown}/3)`;
  if (state.hintsShown >= 3) el.btnHint.disabled = true;

  const lines = state.currentCase.hints
    .slice(0, state.hintsShown)
    .map((h, i) => `Petunjuk ${i + 1}: ${h}`);
  el.hintBox.hidden = false;
  el.hintBox.textContent = lines.join("\n\n");
  el.hintBox.style.whiteSpace = "pre-line";
}

function handleReset() {
  if (!state.currentCase || state.roundFinished) return;
  playTone("click");
  state.workingTopology = cloneTopology(state.currentCase.initialTopology);
  state.highlightLinkIds = [];
  const res = runConnectionTest(state.workingTopology, state.currentCase.testSpec, getSimOptions());
  setTerminal(["[Rangkaian di-reset ke kondisi awal kasus]", ...res.lines], "fail", res.lines[res.lines.length - 1]);
  renderBoard();
  renderInspector();
}

async function handleGiveUp() {
  if (!state.currentCase || state.roundFinished) return;
  playTone("click");
  state.roundFinished = true;
  state.streak = 0;

  el.btnPing.disabled = true;
  el.btnReset.disabled = true;
  el.btnGiveup.disabled = true;
  el.btnHint.disabled = true;

  if (state.gameMode === "mp_live") {
    await finishMultiplayerRound(false);
    el.roundStatusBadge.textContent = "Ronde Dilewati (0 poin)";
    setTerminal(["[Ronde dilewati: 0 poin. Menunggu pemain lain atau ronde berikutnya...]"], "fail", "Ronde dilewati (0 poin)");
    renderHud();
    renderInspector();
    return;
  }

  state.workingTopology = cloneTopology(state.currentCase.solutionTopology);
  const res = runConnectionTest(state.workingTopology, state.currentCase.testSpec, getSimOptions());
  state.highlightLinkIds = res.pathLinkIds;

  if (state.gameMode === "mp_duel") {
    await finishMultiplayerRound(false);
    el.roundStatusBadge.textContent = "Ronde Dilewati (0 poin)";
    setTerminal(["[Ronde dilewati: 0 poin]", ...res.lines], "ok", "Ronde dilewati (0 poin)");
    el.solutionBox.hidden = false;
    el.solutionBox.innerHTML = `<strong>Solusi:</strong> ${state.currentCase.faults.map((f) => f.fixText).join(" ")}`;
    renderHud();
    renderBoard();
    renderInspector();
    return;
  }

  el.roundStatusBadge.textContent = "Nyerah (0 poin)";
  setTerminal(["[Menampilkan kondisi jaringan setelah diperbaiki]", ...res.lines], "ok", "Solusi ditampilkan (0 poin)");
  el.solutionBox.hidden = false;
  el.solutionBox.innerHTML = `<strong>Solusi Kasus:</strong> ${state.currentCase.faults.map((f) => f.fixText).join(" ")}`;
  el.btnNext.hidden = false;
  el.btnNext.textContent = state.gameMode === "stage" ? "Kembali ke Peta Stage" : "Kasus Berikutnya";

  renderHud();
  renderBoard();
  renderInspector();
}

function handleNext() {
  playTone("click");
  if (state.gameMode === "stage") {
    const nextNum = state.currentStageNumber + 1;
    const nextLock = getStageLockStatus(nextNum, state.stageProgress, fullAccess());
    if (nextNum <= STAGES.length && nextLock.unlocked && el.btnNext.textContent.startsWith("Lanjut Stage")) {
      startStage(nextNum);
    } else {
      renderStagesGrid();
      showScreen("stages");
    }
    return;
  }

  if (state.gameMode === "mp_duel") {
    if (state.round >= state.duelPlan.length) {
      const sec = (state.duelTotalElapsedMs / 1000).toFixed(1);
      showSummaryScreen({
        title: "Duel Kode Selesai!",
        subtitle: `Arena ${state.duelCode} (${state.duelPlan.length} Ronde)`,
        reason: `Bandingkan skor akhir dan total waktu Anda dengan lawan main yang memakai kode ${state.duelCode}.`,
        solutionHtml: `<strong>Kode Arena:</strong> <code>${state.duelCode}</code> • Semua ronde memakai topologi dan seed yang sama persis.`,
        thirdValue: `${sec}s`,
        thirdLabel: "Total Waktu",
        playAgainText: "Duel Lagi",
      });
      return;
    }
    state.round += 1;
    startDuelRound();
    return;
  }

  if (state.gameMode === "mp_live") {
    showScreen("mp");
    if (state.mpLastRoom) renderLiveRoom(state.mpLastRoom);
    return;
  }

  state.round += 1;
  loadCaseIntoGame(generateCase(state.difficulty, { round: state.round }));
}

// ============================================================
// MULTIPLAYER (LIVE LAN ROOM & OFFLINE DUEL CODE)
// ============================================================

async function refreshMpHubStatus() {
  el.hubMpStatus.textContent = "Memeriksa server...";
  if (el.hubMpDot) el.hubMpDot.className = "status-led";
  const online = await checkLiveServer();
  state.liveServerAvailable = online;
  el.hubMpStatus.textContent = online ? "Server LAN Aktif" : "Mode Statis (Duel)";
  if (el.hubMpDot) {
    el.hubMpDot.className = `status-led ${online ? "is-online" : "is-static"}`;
  }
  el.mpServerBadge.textContent = online ? "Live LAN + Duel Kode" : "Duel Kode Offline";
  el.mpLiveTag.textContent = online ? "Online" : "Server Nonaktif";
  el.mpLiveTag.className = online ? "spec-tag spec-tag--ok" : "tag tag--hard";

  if (el.mpLiveOfflineBanner) el.mpLiveOfflineBanner.hidden = online;
  const liveInputs = el.mpLiveForms.querySelectorAll("input, select");
  liveInputs.forEach((ctrl) => {
    ctrl.disabled = !online;
  });

  if (online) {
    el.mpLiveDesc.textContent = "Server Live LAN terdeteksi. Buat room di laptop host dan bagikan Kode Room ke HP peserta.";
    el.btnMpCreate.disabled = false;
    el.btnMpJoin.disabled = false;
  } else {
    el.mpLiveDesc.textContent = "Halaman dibuka tanpa server Node.js. Gunakan Duel Kode Arena di sebelah kanan atau jalankan server LAN lokal.";
    el.btnMpCreate.disabled = true;
    el.btnMpJoin.disabled = true;
  }
}

function showMpError(msg) {
  el.mpErrorMsg.hidden = !msg;
  el.mpErrorMsg.textContent = msg || "";
}

function stopMpRoomCountdown() {
  if (state.mpRoomCountdownInterval) {
    clearInterval(state.mpRoomCountdownInterval);
    state.mpRoomCountdownInterval = null;
  }
}

function startRoundTimer(limitSec, endsAtMs = 0) {
  stopMpTimer();
  state.mpRoundStartMs = Date.now();
  const targetEnd = endsAtMs > 0 ? endsAtMs : state.mpRoundStartMs + limitSec * 1000;
  const update = () => {
    const left = Math.max(0, Math.ceil((targetEnd - Date.now()) / 1000));
    el.hudTimer.textContent = `${left}s`;
    if (left <= 0) {
      stopMpTimer();
      if (!state.roundFinished && state.gameMode === "mp_duel") {
        handleGiveUp();
      }
    }
  };
  update();
  state.mpTimerInterval = setInterval(update, 500);
}

function startDuelRound() {
  const item = state.duelPlan[state.round - 1];
  const c = buildArenaRoundCase(item.seed, item.difficulty, item.round);
  showScreen("game");
  loadCaseIntoGame(c);
  startRoundTimer(90);
}

function startOfflineDuel() {
  playTone("click");
  const code = (el.duelCode.value || "ARENA-01").trim().toUpperCase();
  const rounds = Number(el.duelRounds.value) === 10 ? 10 : 5;
  const mix = el.duelMix.value || "mixed";

  state.gameMode = "mp_duel";
  state.duelCode = code;
  state.duelPlan = buildOfflineDuelPlan(code, rounds, mix);
  state.score = 0;
  state.streak = 0;
  state.round = 1;
  state.solvedCount = 0;
  state.duelTotalElapsedMs = 0;

  startDuelRound();
}

function leaveLiveRoom() {
  stopMpTimer();
  stopMpRoomCountdown();
  if (state.mpUnsubscribe) {
    state.mpUnsubscribe();
    state.mpUnsubscribe = null;
  }
  state.mpRoomCode = "";
  state.mpHostToken = null;
  state.mpPlayerId = null;
  state.mpPlayerToken = null;
  state.mpLastRoom = null;
  state.mpSubmittedRound = 0;
  el.mpRoomCountdown.hidden = true;
  el.mpRoomView.hidden = true;
  el.mpSetupView.hidden = false;
}

function updateRoomCountdownDisplay(room) {
  stopMpRoomCountdown();
  if (!room) {
    el.mpRoomCountdown.hidden = true;
    return;
  }
  const renderTick = () => {
    const cur = state.mpLastRoom;
    if (!cur) return;
    if (cur.status === "playing" && cur.roundEndsAt > 0) {
      const left = Math.max(0, Math.ceil((cur.roundEndsAt - Date.now()) / 1000));
      el.mpRoomCountdown.hidden = false;
      el.mpRoomCountdown.textContent = `Ronde ${cur.currentRound}/${cur.totalRounds} sedang berjalan: sisa waktu ${left} detik`;
      return;
    }
    if (cur.status === "round_end" && cur.nextRoundAt > 0) {
      const left = Math.max(0, Math.ceil((cur.nextRoundAt - Date.now()) / 1000));
      el.mpRoomCountdown.hidden = false;
      el.mpRoomCountdown.textContent = `Ronde ${cur.currentRound + 1} otomatis dimulai dalam ${left} detik...`;
      return;
    }
    el.mpRoomCountdown.hidden = true;
  };
  renderTick();
  if (room.status === "playing" || room.status === "round_end") {
    state.mpRoomCountdownInterval = setInterval(renderTick, 500);
  }
}

function formatDurationLabel(sec) {
  if (sec < 60) return `${sec} detik`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s === 0 ? `${m} menit` : `${m}m ${s}d`;
}

function renderLiveRoom(room) {
  const prevRound = state.mpLastRoom?.currentRound ?? 0;
  const prevStatus = state.mpLastRoom?.status ?? "";
  state.mpLastRoom = room;

  el.mpSetupView.hidden = true;
  el.mpRoomView.hidden = false;
  el.mpRoomCodeBig.textContent = room.code;
  el.mpPlayerCount.textContent = `${room.players.length} Pemain`;

  const isHost = Boolean(state.mpHostToken);
  el.btnMpHostStart.hidden = !isHost || room.status === "playing" || room.status === "finished";
  el.btnMpHostEndRound.hidden = !isHost || room.status !== "playing";
  el.btnMpHostFinish.hidden = !isHost || (room.status !== "playing" && room.status !== "round_end");

  if (room.status === "lobby") {
    el.mpRoomSubtitle.textContent = `Host: ${room.hostName} • ${room.totalRounds} Ronde (${formatDurationLabel(room.timeLimitSec)}/ronde, ${room.difficultyMix}). Menunggu pemain bergabung...`;
    el.btnMpHostStart.textContent = "Mulai Ronde 1";
  } else if (room.status === "playing") {
    el.mpRoomSubtitle.textContent = `Ronde ${room.currentRound} dari ${room.totalRounds} sedang berlangsung (${formatDurationLabel(room.timeLimitSec)})!`;
  } else if (room.status === "round_end") {
    el.mpRoomSubtitle.textContent = `Ronde ${room.currentRound} dari ${room.totalRounds} selesai!`;
    el.btnMpHostStart.textContent = `Lanjut Ronde ${room.currentRound + 1} Sekarang`;
  } else {
    el.mpRoomSubtitle.textContent = `Pertandingan Selesai (${room.currentRound}/${room.totalRounds} Ronde)! Pemenang ditentukan oleh total poin tertinggi.`;
  }

  updateRoomCountdownDisplay(room);

  // Podium when finished
  el.mpPodium.innerHTML = "";
  if (room.status === "finished" && room.players.length > 0) {
    el.mpPodium.hidden = false;
    room.players.slice(0, 3).forEach((p, idx) => {
      const tile = document.createElement("div");
      tile.className = `podium-tile${idx === 0 ? " rank-1" : ""}`;
      tile.innerHTML = `<div class="podium-rank">Peringkat #${idx + 1}</div><strong class="podium-name">${escapeHtml(p.name)}</strong><div class="podium-score">${p.score} pts</div>`;
      el.mpPodium.appendChild(tile);
    });
  } else {
    el.mpPodium.hidden = true;
  }

  // Leaderboard rows
  el.mpLeaderboard.innerHTML = "";
  if (room.players.length === 0) {
    el.mpLeaderboard.innerHTML = `<p class="muted-note">Belum ada peserta bergabung. Bagikan kode <code>${escapeHtml(room.code)}</code> ke peserta lalu mulai Ronde 1.</p>`;
  } else {
    room.players.forEach((p, idx) => {
      const row = document.createElement("div");
      row.className = `lb-row${p.id === state.mpPlayerId ? " is-me" : ""}`;
      const statusBadge =
        room.status === "playing"
          ? p.finishedRound >= room.currentRound
            ? `Selesai (+${p.lastRoundPoints} pts)`
            : "Sedang mengerjakan"
          : room.status === "round_end"
          ? `+${p.lastRoundPoints} pts ronde ini`
          : `${p.solvedCount}/${room.totalRounds} selesai`;
      row.innerHTML = `<span><strong>#${idx + 1} ${escapeHtml(p.name)}</strong> <small style="color:var(--ink-dim);">(${statusBadge})</small></span><span style="font-family:var(--mono);"><strong>${p.score}</strong> pts</span>`;
      el.mpLeaderboard.appendChild(row);
    });
  }

  // Participant auto-transition: enter game screen automatically when a new round starts
  if (
    state.mpPlayerId &&
    room.status === "playing" &&
    room.roundCase &&
    room.currentRound > state.mpSubmittedRound &&
    (prevRound !== room.currentRound || prevStatus !== "playing")
  ) {
    state.gameMode = "mp_live";
    state.round = room.currentRound;
    showScreen("game");
    loadCaseIntoGame(room.roundCase);
    startRoundTimer(room.timeLimitSec || 60, room.roundEndsAt);
  }

  // Auto-return from game screen to leaderboard/podium when round timer expires or round finishes
  if (
    state.mpPlayerId &&
    (room.status === "round_end" || room.status === "finished") &&
    !el.screenGame.hidden
  ) {
    stopMpTimer();
    state.roundFinished = true;
    showScreen("mp");
  }
}

async function handleCreateRoom() {
  showMpError("");
  const origText = el.btnMpCreate.textContent;
  el.btnMpCreate.disabled = true;
  el.btnMpCreate.textContent = "Membuat room...";
  try {
    const data = await createLiveRoom({
      hostName: el.mpHostName.value || "Host",
      totalRounds: Number(el.mpHostRounds.value),
      difficultyMix: el.mpHostMix.value,
      timeLimitSec: Number(el.mpHostTime?.value || 60),
    });
    state.mpRoomCode = data.code;
    state.mpHostToken = data.hostToken;
    state.mpPlayerId = null;
    state.mpPlayerToken = null;
    state.mpSubmittedRound = 0;
    state.mpUnsubscribe = subscribeLiveRoom(data.code, renderLiveRoom);
    renderLiveRoom(data.room);
  } catch (err) {
    showMpError(err.message);
  } finally {
    el.btnMpCreate.disabled = !state.liveServerAvailable;
    el.btnMpCreate.textContent = origText;
  }
}

async function handleJoinRoom() {
  showMpError("");
  const origText = el.btnMpJoin.textContent;
  el.btnMpJoin.disabled = true;
  el.btnMpJoin.textContent = "Bergabung...";
  try {
    const code = el.mpJoinCode.value.trim().toUpperCase();
    const playerName = el.mpJoinName.value.trim();
    const data = await joinLiveRoom(code, playerName);
    state.mpRoomCode = data.room.code;
    state.mpHostToken = null;
    state.mpPlayerId = data.playerId;
    state.mpPlayerToken = data.playerToken;
    state.mpPlayerName = playerName;
    state.mpSubmittedRound = 0;
    state.mpUnsubscribe = subscribeLiveRoom(data.room.code, renderLiveRoom);
    renderLiveRoom(data.room);
  } catch (err) {
    showMpError(err.message);
  } finally {
    el.btnMpJoin.disabled = !state.liveServerAvailable;
    el.btnMpJoin.textContent = origText;
  }
}

// ============================================================
// EVENT WIRING
// ============================================================

document.querySelectorAll(".js-theme-toggle").forEach((btn) => {
  btn.addEventListener("click", toggleTheme);
});

if (el.btnMpCopyCode) {
  el.btnMpCopyCode.addEventListener("click", async () => {
    const code = el.mpRoomCodeBig.textContent.trim();
    if (!code || code === "-----") return;
    try {
      await navigator.clipboard?.writeText(code);
      el.btnMpCopyCode.textContent = "Tersalin";
      setTimeout(() => {
        el.btnMpCopyCode.textContent = "Salin Kode";
      }, 1800);
    } catch {
      el.btnMpCopyCode.textContent = code;
    }
  });
}

el.btnToggleDemo.addEventListener("click", toggleDemoMode);
el.btnStagesDemo.addEventListener("click", toggleDemoMode);

el.btnOpenStages.addEventListener("click", () => {
  playTone("click");
  renderStagesGrid();
  showScreen("stages");
});
el.btnStagesBack.addEventListener("click", () => {
  syncStartHub();
  showScreen("start");
});

el.btnStartPractice.addEventListener("click", startPracticeGame);

el.btnOpenMp.addEventListener("click", () => {
  playTone("click");
  showMpError("");
  refreshMpHubStatus();
  showScreen("mp");
});
el.btnMpBack.addEventListener("click", () => {
  leaveLiveRoom();
  syncStartHub();
  showScreen("start");
});

el.btnMpCreate.addEventListener("click", handleCreateRoom);
el.btnMpJoin.addEventListener("click", handleJoinRoom);
el.btnMpHostStart.addEventListener("click", async () => {
  try {
    const data = await startLiveRoomRound(state.mpRoomCode, state.mpHostToken);
    renderLiveRoom(data.room);
  } catch (err) {
    showMpError(err.message);
  }
});
el.btnMpHostEndRound.addEventListener("click", async () => {
  try {
    const data = await endLiveRoomRound(state.mpRoomCode, state.mpHostToken);
    renderLiveRoom(data.room);
  } catch (err) {
    showMpError(err.message);
  }
});
el.btnMpHostFinish.addEventListener("click", async () => {
  try {
    const data = await finishLiveRoom(state.mpRoomCode, state.mpHostToken);
    renderLiveRoom(data.room);
  } catch (err) {
    showMpError(err.message);
  }
});
el.btnMpLeave.addEventListener("click", leaveLiveRoom);
el.btnDuelStart.addEventListener("click", startOfflineDuel);

el.btnPing.addEventListener("click", handleTestPing);
el.btnHint.addEventListener("click", handleHint);
el.btnReset.addEventListener("click", handleReset);
el.btnGiveup.addEventListener("click", handleGiveUp);
el.btnNext.addEventListener("click", handleNext);

el.btnExit.addEventListener("click", () => {
  stopMpTimer();
  if (state.gameMode === "stage") {
    renderStagesGrid();
    showScreen("stages");
  } else if (state.gameMode === "mp_live" || state.gameMode === "mp_duel") {
    showScreen("mp");
    if (state.mpLastRoom) renderLiveRoom(state.mpLastRoom);
  } else {
    syncStartHub();
    showScreen("start");
  }
});

el.btnPlayAgain.addEventListener("click", () => {
  if (state.gameMode === "mp_duel") {
    startOfflineDuel();
  } else {
    startPracticeGame();
  }
});

el.btnGoHome.addEventListener("click", () => {
  stopMpTimer();
  syncStartHub();
  showScreen("start");
});

el.btnSound.addEventListener("click", () => {
  state.soundEnabled = !state.soundEnabled;
  el.btnSound.textContent = `Suara: ${state.soundEnabled ? "ON" : "OFF"}`;
  el.btnSound.setAttribute("aria-pressed", String(state.soundEnabled));
});

let lastFocusedBeforeHelp = null;
const openHelp = () => {
  lastFocusedBeforeHelp = document.activeElement;
  el.modalHelp.hidden = false;
  el.btnCloseHelp.focus();
};
const closeHelp = () => {
  el.modalHelp.hidden = true;
  if (lastFocusedBeforeHelp && typeof lastFocusedBeforeHelp.focus === "function") {
    lastFocusedBeforeHelp.focus();
  }
};
el.btnOpenHelpStart.addEventListener("click", openHelp);
el.btnOpenHelp.addEventListener("click", openHelp);
el.btnCloseHelp.addEventListener("click", closeHelp);
el.modalHelp.addEventListener("click", (e) => {
  if (e.target === el.modalHelp) closeHelp();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !el.modalHelp.hidden) {
    closeHelp();
  }
});

// Initialize
applyTheme(getTheme());
syncStartHub();
refreshMpHubStatus();
showScreen("start");

/** Escape teks yang berasal dari pengguna sebelum disisipkan lewat innerHTML (cegah XSS tersimpan). */
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
