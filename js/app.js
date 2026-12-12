/* ============================================================
   3x0 · CONTRA SQUAD — APP
   ============================================================ */

const STORAGE_KEY = "tresazero.progress.v1";

const state = {
  screen: "home",
  roll: null,
  slots: Array(SQUAD_SIZE).fill(null), // uma era sorteada por vaga (ids de ERAS)
  activeSlot: 0,    // vaga que está escolhendo agora
  picked: Array(SQUAD_SIZE).fill(null),
  enemyTeams: [],
  match: null,
  finished: false,
  running: false,
  rolling: false,
  speed: 4,
  runToken: 0,
  albumFilter: "all",
  newUnlocks: [],
  rollTimer: null,
  challenge: null,
  onlineRoom: null,
  roomBusy: false,
  roomTimer: null,
  roomSignature: "",
  matchContext: null,
  pendingCupMatchId: null,
  cupMatchId: null,
  roomResultPosted: false
};

/* ---------------- persistência ---------------- */

function defaultProgress() {
  return {
    album: {},
    stats: { matches: 0, wins: 0, perfects: 0, roundsWon: 0, roundsLost: 0, streak: 0, bestStreak: 0 },
    daily: {},
    history: [],
    settings: { sound: true }
  };
}

function loadProgress() {
  const base = defaultProgress();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw);
    return {
      ...base,
      ...saved,
      stats: { ...base.stats, ...(saved.stats || {}) },
      settings: { ...base.settings, ...(saved.settings || {}) },
      album: saved.album || {},
      daily: saved.daily || {},
      history: Array.isArray(saved.history) ? saved.history : []
    };
  } catch (err) {
    return base;
  }
}

function saveProgress() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); } catch (err) { /* modo privado */ }
}

const progress = loadProgress();

/* ---------------- helpers ---------------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function hueOf(id) { return Engine.hash("hue|" + id) % 360; }

function initialsOf(nick) {
  const parts = String(nick).trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return String(nick).slice(0, 2).toUpperCase();
}

const roleOf = (role) => ROLES[role] || ROLES.Flex;
const eraOf = (id) => Engine.getEra(id);
const unlockedCount = () => PLAYERS.filter((p) => progress.album[p.id] && progress.album[p.id].used).length;

function isUnlocked(id) {
  return Boolean(progress.album[id] && progress.album[id].used);
}

function pickedPlayers() {
  return state.picked.map((id) => (id ? Engine.getPlayer(id) : null));
}

function filledCount() {
  return state.picked.filter(Boolean).length;
}

function slotEra(index) {
  return state.slots[index] ? Engine.getEra(state.slots[index]) : null;
}

function nextEmptySlot(from) {
  for (let step = 1; step <= state.picked.length; step++) {
    const index = (from + step) % state.picked.length;
    if (!state.picked[index]) return index;
  }
  return from;
}

/* ---------------- DESAFIO PVP ---------------- */

function base64UrlEncode(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(text) {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function challengePayload() {
  if (!state.roll || filledCount() !== SQUAD_SIZE) return null;
  return {
    v: 1,
    s: state.roll.seed,
    m: state.roll.mode === "daily" ? "daily" : "free",
    d: state.roll.date,
    c: state.roll.scenarioId,
    e: state.slots.slice(),
    p: state.picked.slice()
  };
}

function createChallengeUrl() {
  const payload = challengePayload();
  if (!payload) return null;
  const base = location.protocol === "file:"
    ? location.href.replace(/[?#].*$/, "")
    : `${location.origin}${location.pathname}`;
  return `${base}?d=${base64UrlEncode(JSON.stringify(payload))}`;
}

function parseChallenge(raw) {
  const data = JSON.parse(base64UrlDecode(raw));
  if (!data || data.v !== 1) throw new Error("versão do desafio");
  const seed = Number(data.s);
  if (!Number.isFinite(seed)) throw new Error("seed do desafio");
  const scenario = Engine.getScenario(data.c);
  if (!scenario) throw new Error("cenário do desafio");

  const eras = Array.isArray(data.e) && data.e.length === SQUAD_SIZE
    ? data.e.map((id) => Engine.getEra(id))
    : [];
  if (eras.length !== SQUAD_SIZE || eras.some((era) => !era)) throw new Error("eras do desafio");

  const picks = Array.isArray(data.p) && data.p.length === SQUAD_SIZE
    ? data.p.map((id) => Engine.getPlayer(id))
    : [];
  if (picks.length !== SQUAD_SIZE || picks.some((player) => !player)) throw new Error("players do desafio");
  if (new Set(picks.map((player) => player.id)).size !== SQUAD_SIZE) throw new Error("players repetidos");

  for (let i = 0; i < SQUAD_SIZE; i++) {
    if (!picks[i].eras.includes(eras[i].id)) throw new Error("era incompatível");
  }

  // O desafiado precisa conseguir montar um squad com as mesmas eras sem
  // repetir ninguém do squad desafiante.
  const takenIds = new Set(picks.map((player) => player.id));
  const slotsPerEra = {};
  for (const era of eras) slotsPerEra[era.id] = (slotsPerEra[era.id] || 0) + 1;
  for (const [eraId, slots] of Object.entries(slotsPerEra)) {
    const free = Engine.playersOfEra(eraId).filter((player) => !takenIds.has(player.id)).length;
    if (free < slots) throw new Error("eras sem jogadores livres");
  }

  const roll = {
    mode: data.m === "daily" ? "daily" : "free",
    date: typeof data.d === "string" ? data.d : Engine.todayKey(),
    seed,
    code: (seed >>> 0).toString(16).slice(-4).toUpperCase(),
    scenarioId: scenario.id,
    eraPlan: eras.map((era) => era.id)
  };
  const team = Engine.buildTeam(picks, scenario);
  team.name = "Squad desafiante";
  return { roll, enemyTeam: team };
}

function readChallengeFromUrl() {
  const raw = new URLSearchParams(location.search).get("d");
  if (!raw) return null;
  try {
    return parseChallenge(raw);
  } catch (err) {
    return { error: "Link de desafio inválido ou incompleto." };
  }
}

function startChallenge(challenge) {
  state.challenge = challenge;
  state.roll = challenge.roll;
  state.slots = challenge.roll.eraPlan.slice();
  state.picked = Array(SQUAD_SIZE).fill(null);
  state.activeSlot = 0;
  state.enemyTeams = [];
  state.match = null;
  state.finished = false;
  state.running = false;
  state.newUnlocks = [];
  state.albumFilter = "all";
  renderDraft();
  showScreen("draft");
}

function clearChallengeParam() {
  if (!location.search || !new URLSearchParams(location.search).has("d")) return;
  const url = new URL(location.href);
  url.search = "";
  try {
    history.replaceState(null, "", url.href);
  } catch (err) {
    // Alguns navegadores bloqueiam history API em file://; o jogo segue sem o parâmetro.
  }
}

function copyText(text, done) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
}

function openChallengeModal(url) {
  const local = location.protocol === "file:";
  openModal(`
    <button class="modal-close" data-action="close-modal" aria-label="Fechar">✕</button>
    <h3>Desafio PvP pronto</h3>
    <p class="modal-sub">Manda o link. A pessoa abre, recebe o mesmo roll e monta o squad dela. O duelo é melhor de ${ROUNDS_PER_CONFRONTATION} rounds.</p>
    ${local ? '<p class="challenge-warn">Você está abrindo o arquivo local: o link só funciona nesta máquina. Publique o site (GitHub Pages, Netlify...) pra desafiar alguém de verdade.</p>' : ""}
    <input class="challenge-input" id="challenge-url" readonly value="${esc(url)}" />
    <div class="modal-actions">
      <button class="btn btn-primary" data-action="copy-url">Copiar link</button>
      <button class="btn btn-ghost" data-action="close-modal">Fechar</button>
    </div>
  `);
  const input = $("#challenge-url");
  if (input) {
    input.focus();
    input.select();
  }
}

function copyChallenge() {
  const url = createChallengeUrl();
  if (!url) {
    toast("Feche o squad antes de criar o desafio.");
    return;
  }
  openChallengeModal(url);
  copyText(url, () => toast("Link do desafio copiado."));
}

function challengeTeam() {
  return state.challenge ? state.challenge.enemyTeam : null;
}

/* ---------------- SALAS PVP POR CÓDIGO ---------------- */

function roomSession() {
  return state.onlineRoom;
}

function roomFormat(format) {
  const session = state.onlineRoom;
  if (!session) return null;
  if (session.kind === "duel") return "duel";
  return session.format || Rooms.formatOf(session.room);
}

function roomFormatLabel(format) {
  if (format === "race") return "Corrida no gauntlet";
  if (format === "cup") return "Torneio mata-mata";
  return "Duelo 1v1";
}

function isMultiRoom() {
  return Boolean(state.onlineRoom && state.onlineRoom.kind === "multi");
}

function roomMembers() {
  const session = state.onlineRoom;
  if (!session || session.kind !== "multi") return [];
  return (session.members || []).slice().sort((a, b) => a.seat - b.seat);
}

function myRoomMember() {
  const session = state.onlineRoom;
  if (!session || session.kind !== "multi") return null;
  return session.member || null;
}

function myRoomSeat() {
  const member = myRoomMember();
  return member ? Number(member.seat) : -1;
}

function roomMemberBySeat(seat) {
  return roomMembers().find((member) => Number(member.seat) === Number(seat)) || null;
}

function memberPicks(member) {
  return Rooms.normalizePicks(member && member.picks);
}

function memberPicksFull(member) {
  return memberPicks(member).filter(Boolean).length === SQUAD_SIZE;
}

function roomReadyMembers() {
  return roomMembers().filter(memberPicksFull);
}

function roomAllReady() {
  const members = roomMembers();
  return members.length > 0 && members.every(memberPicksFull);
}

function roomIsHost() {
  return isMultiRoom() && myRoomSeat() === 0;
}

function isCupAndRoomStarted() {
  const session = state.onlineRoom;
  return Boolean(session && session.kind === "multi" && session.format === "cup"
    && session.room && (session.room.status === "running" || session.room.bracket));
}

function roomCupMatch() {
  const session = state.onlineRoom;
  if (!session || session.kind !== "multi" || session.format !== "cup") return null;
  const bracket = session.room && session.room.bracket;
  if (!bracket) return null;
  const found = Bracket.myMatch(bracket, myRoomSeat());
  const match = found ? found.match : null;
  if (!match || match.winner != null || match.a == null || match.b == null) return null;
  return match;
}

function roomRaceEnemies() {
  if (!state.roll) return [];
  const roomRoll = roomDuelRoll();
  return Engine.buildEnemies(roomRoll, [], CONFRONTATIONS);
}

function roomCupOpponent(match) {
  const session = state.onlineRoom;
  if (!session || session.kind !== "multi" || !match || !state.roll) return null;
  const mySeat = myRoomSeat();
  const opponentSeat = match.a === mySeat ? match.b : match.a;
  const member = roomMemberBySeat(opponentSeat);
  if (!member) return null;
  const players = memberPicks(member).map((id) => Engine.getPlayer(id)).filter(Boolean);
  if (players.length !== SQUAD_SIZE) return null;
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const team = Engine.buildTeam(players, scenario);
  team.name = member.nickname || "Adversário";
  team.memberSeat = member.seat;
  return team;
}

function roomOpponentPicks() {
  const session = state.onlineRoom;
  if (!session || session.kind !== "duel") return [];
  return session.picks.filter((pick) => pick.side !== session.side);
}

function roomBothFull() {
  return Boolean(state.onlineRoom)
    && state.onlineRoom.kind === "duel"
    && filledCount() === SQUAD_SIZE
    && roomOpponentPicks().length === SQUAD_SIZE;
}

function roomEnemyTeam() {
  if (!state.onlineRoom || state.onlineRoom.kind !== "duel" || !state.roll) return null;
  const picks = roomOpponentPicks().slice().sort((a, b) => a.slot - b.slot);
  if (picks.length !== SQUAD_SIZE) return null;
  const players = picks.map((pick) => Engine.getPlayer(pick.player_id)).filter(Boolean);
  if (players.length !== SQUAD_SIZE) return null;
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const team = Engine.buildTeam(players, scenario);
  team.name = "Squad adversário";
  return team;
}

// O duelo da sala é ancorado no seed/cenário da sala, não no roll individual,
// para host e guest chegarem exatamente ao mesmo resultado espelhado.
function roomDuelRoll(duelSide) {
  const session = state.onlineRoom;
  if (!session) return state.roll;
  return {
    ...state.roll,
    seed: Number(session.room.seed),
    scenarioId: session.room.scenario_id,
    duelSide: duelSide == null ? 0 : duelSide
  };
}

function duelEnemyTeam() {
  return state.onlineRoom ? roomEnemyTeam() : challengeTeam();
}

function stopRoomPolling() {
  if (state.roomTimer) {
    clearInterval(state.roomTimer);
    state.roomTimer = null;
  }
}

function startRoomPolling() {
  stopRoomPolling();
  state.roomTimer = setInterval(() => {
    syncRoomState().catch(() => {});
  }, 1500);
}

async function syncRoomState(options = {}) {
  const session = state.onlineRoom;
  if (!session || !window.Rooms) return;
  if (session.kind === "multi") return syncMultiRoom(session, options);
  if (session.syncing) return;
  session.syncing = true;
  const force = Boolean(options.force);
  try {
    const room = await Rooms.fetchRoom(session.room.code);
    if (state.onlineRoom !== session) return;
    if (!room) {
      leaveRoom({ goHome: true });
      toast("A sala foi encerrada.");
      return;
    }
    const picks = await Rooms.fetchPicks(room.id);
    if (state.onlineRoom !== session) return;
    const side = Rooms.sideOf(room);
    if (!side) {
      leaveRoom({ goHome: true });
      toast("Você não está mais nesta sala.");
      return;
    }

    session.room = room;
    session.side = side;
    session.picks = picks;
    session.syncError = false;

    if (!state.roomBusy) {
      const next = Array(SQUAD_SIZE).fill(null);
      picks.filter((pick) => pick.side === side).forEach((pick) => {
        if (pick.slot >= 0 && pick.slot < SQUAD_SIZE) next[pick.slot] = pick.player_id;
      });
      if (JSON.stringify(next) !== JSON.stringify(state.picked)) state.picked = next;
    }

    const signature = [
      room.guest_token ? "guest" : "waiting",
      picks.map((pick) => `${pick.side}:${pick.slot}:${pick.player_id}`).sort().join("|")
    ].join("#");

    if (force || signature !== state.roomSignature) {
      state.roomSignature = signature;
      if (options.render !== false && state.screen === "draft") renderDraft();
    }
  } catch (err) {
    if (state.onlineRoom !== session) return;
    const now = Date.now();
    if (!session.lastErrorAt || now - session.lastErrorAt > 8000) {
      session.lastErrorAt = now;
      toast(err.message || "Não consegui sincronizar a sala.");
    }
  } finally {
    session.syncing = false;
  }
}

function multiRoomSignature(room, members) {
  const bracket = room && room.bracket;
  const bracketKey = bracket && Array.isArray(bracket.rounds)
    ? `${bracket.createdAt || 0}:${bracket.updatedAt || 0}:${bracket.champion}:${bracket.rounds.map((round) => round.matches.map((match) => `${match.a ?? "-"}:${match.b ?? "-"}:${match.winner ?? "-"}:${match.score || "-"}`).join(",")).join("|")}`
    : "";
  return [
    room ? (room.status || "open") : "",
    bracketKey,
    members.map((member) => [
      member.seat,
      member.nickname,
      memberPicks(member).join(","),
      member.result ? `${member.result.wins}:${member.result.roundsWon}:${member.result.perfect ? 1 : 0}` : ""
    ].join(":")).join("|")
  ].join("#");
}

async function syncMultiRoom(session, options = {}) {
  if (!session || session.syncing) return;
  session.syncing = true;
  const force = Boolean(options.force);
  try {
    const room = await Rooms.fetchRoom(session.room.code);
    if (state.onlineRoom !== session) return;
    if (!room) {
      leaveRoom({ goHome: true });
      toast("A sala foi encerrada.");
      return;
    }
    const members = await Rooms.fetchMembers(room.id);
    if (state.onlineRoom !== session) return;
    const member = Rooms.memberOf(members, session.member.token);
    if (!member) {
      leaveRoom({ goHome: true });
      toast("Você não está mais nesta sala.");
      return;
    }

    session.room = room;
    session.members = members;
    session.member = member;
    session.format = Rooms.formatOf(room);
    session.syncError = false;

    if (!state.roomBusy) {
      const next = memberPicks(member);
      if (JSON.stringify(next) !== JSON.stringify(state.picked)) state.picked = next;
    }

    const signature = multiRoomSignature(room, members);
    if (force || signature !== state.roomSignature) {
      state.roomSignature = signature;
      if (options.render !== false && !state.running) {
        if (state.screen === "room") renderRoom();
        else if (state.screen === "draft") renderDraft();
      }
    }
  } catch (err) {
    if (state.onlineRoom !== session) return;
    const now = Date.now();
    if (!session.lastErrorAt || now - session.lastErrorAt > 8000) {
      session.lastErrorAt = now;
      toast(err.message || "Não consegui sincronizar a sala.");
    }
  } finally {
    session.syncing = false;
  }
}

async function enterMultiRoom(room, member) {
  const members = await Rooms.fetchMembers(room.id);
  const mine = member || Rooms.memberOf(members);
  if (!mine) throw new Error("Você não está nessa sala.");
  stopRoomPolling();
  state.onlineRoom = {
    kind: "multi",
    format: Rooms.formatOf(room),
    room,
    member: mine,
    members,
    lastErrorAt: 0
  };
  state.challenge = null;
  state.roomSignature = "";
  state.roomBusy = false;
  state.roll = Rooms.rollFromMember(mine, room);
  state.slots = state.roll.eraPlan.slice();
  state.picked = memberPicks(mine);
  state.activeSlot = 0;
  state.enemyTeams = [];
  state.match = null;
  state.matchContext = null;
  state.pendingCupMatchId = null;
  state.cupMatchId = null;
  state.roomResultPosted = false;
  state.finished = false;
  state.running = false;
  state.newUnlocks = [];
  state.albumFilter = "all";
  clearChallengeParam();
  await syncRoomState({ render: false, force: true });
  renderRoom();
  showScreen("room");
  startRoomPolling();
}

async function enterRoom(payload) {
  const room = payload && payload.room ? payload.room : payload;
  if (!room) throw new Error("Sala inválida.");
  if (Rooms.formatOf(room) !== "duel") {
    await enterMultiRoom(room, payload && payload.member ? payload.member : null);
    return;
  }
  const side = Rooms.sideOf(room);
  if (!side) throw new Error("Essa sala é de outra pessoa.");
  stopRoomPolling();
  state.onlineRoom = { kind: "duel", format: "duel", room, side, picks: [], members: [], member: null, lastErrorAt: 0 };
  state.challenge = null;
  state.roomSignature = "";
  state.roomBusy = false;
  state.roll = Rooms.rollFromRoom(room, side);
  state.slots = state.roll.eraPlan.slice();
  state.picked = Array(SQUAD_SIZE).fill(null);
  state.activeSlot = 0;
  state.enemyTeams = [];
  state.match = null;
  state.matchContext = "room-duel";
  state.pendingCupMatchId = null;
  state.cupMatchId = null;
  state.roomResultPosted = false;
  state.finished = false;
  state.running = false;
  state.newUnlocks = [];
  state.albumFilter = "all";
  clearChallengeParam();
  await syncRoomState({ render: false, force: true });
  renderDraft();
  showScreen("draft");
  startRoomPolling();
}

function leaveRoom(options = {}) {
  stopRoomPolling();
  const hadRoom = Boolean(state.onlineRoom);
  state.onlineRoom = null;
  state.roomSignature = "";
  state.roomBusy = false;
  state.matchContext = null;
  state.pendingCupMatchId = null;
  state.cupMatchId = null;
  state.roomResultPosted = false;
  if (options.goHome) {
    state.challenge = null;
    state.match = null;
    state.finished = false;
    renderHome();
    showScreen("home");
    if (options.silent !== true && hadRoom) toast("Você saiu da sala.");
  }
}

async function createRoomFlow(options = {}) {
  if (!window.Rooms || !Rooms.configured()) {
    openRoomSetupModal();
    return;
  }
  if (state.onlineRoom) leaveRoom();
  try {
    toast("Criando sala...");
    const result = await Rooms.createRoom(options);
    await enterRoom(result);
    const room = result.room || result;
    const format = Rooms.formatOf(room);
    const suffix = format === "duel" ? "Mande o código pro adversário." : "Mande o código pra galera entrar.";
    toast(`Sala ${room.code} criada. ${suffix}`);
    sfx("click");
  } catch (err) {
    toast(err.message || "Não consegui criar a sala.");
  }
}

async function joinRoomFlow(code, nicknameValue) {
  if (!window.Rooms || !Rooms.configured()) {
    openRoomSetupModal();
    return;
  }
  try {
    toast("Entrando na sala...");
    const joined = await Rooms.joinRoom(code, nicknameValue);
    await enterRoom(joined);
    toast(`Você entrou na sala ${joined.room.code}.`);
    sfx("click");
  } catch (err) {
    if (window.Rooms && /não encontrada/i.test(err.message || "")) Rooms.rememberCode("");
    toast(err.message || "Não consegui entrar na sala.");
  }
}

function formatOptionHTML(id, icon, title, description, selected) {
  return `
    <button type="button" class="format-option${selected ? " selected" : ""}" data-action="room-format"
      data-format="${id}" role="radio" aria-checked="${selected}">
      <span class="fo-icon">${icon}</span>
      <span class="fo-main"><b>${title}</b><small>${description}</small></span>
    </button>`;
}

function maxPlayersOptions(selected) {
  return [2, 3, 4, 5, 6, 7, 8].map((value) =>
    `<option value="${value}"${value === selected ? " selected" : ""}>${value} jogadores</option>`).join("");
}

function selectRoomFormatUI(format) {
  $$(".format-option").forEach((el) => {
    const active = el.dataset.format === format;
    el.classList.toggle("selected", active);
    el.setAttribute("aria-checked", active ? "true" : "false");
  });
  const max = $("#room-max-players");
  if (max) {
    max.disabled = format === "duel";
    if (format === "duel") max.value = "2";
    else if (max.value === "2") max.value = format === "cup" ? "4" : "8";
  }
  const note = $("#room-format-note");
  if (note) {
    note.textContent = format === "duel"
      ? "Duelo 1v1: dois jogadores, cada um com o próprio roll, squad vs squad em melhor de 7 rounds."
      : format === "cup"
        ? "Torneio: o host inicia a chave quando pelo menos 2 squads estiverem prontos. Quem não draftou fica de fora."
        : "Corrida: todos encaram os mesmos 7 squads. Ganha quem vencer mais confrontos (perfect e rounds desempatam).";
  }
}

function openRoomCreateModal() {
  if (!window.Rooms || !Rooms.configured()) {
    openRoomSetupModal();
    return;
  }
  const previous = Rooms.nickname();
  openModal(`
    <button class="modal-close" data-action="close-modal" aria-label="Fechar">✕</button>
    <h3>Criar sala</h3>
    <p class="modal-sub">Escolha o formato, coloque seu nome e mande o código pra galera. Sem cadastro.</p>
    <label class="field-label" for="room-nickname">Seu nome na sala</label>
    <input class="challenge-input room-nick-input" id="room-nickname" maxlength="18"
      autocomplete="nickname" spellcheck="false" placeholder="Ex.: Biel" value="${esc(previous)}" />
    <div class="format-picker" role="radiogroup" aria-label="Formato da sala">
      ${formatOptionHTML("duel", "🤝", "Duelo 1v1", "Dois jogadores, cada um com o próprio roll. Squad vs squad em melhor de 7 rounds.", true)}
      ${formatOptionHTML("race", "🏁", "Corrida no gauntlet", "Até 8 jogadores encaram os mesmos 7 confrontos. O ranking soma vitórias, perfects e rounds.", false)}
      ${formatOptionHTML("cup", "🏆", "Torneio mata-mata", "Até 8 jogadores draftam e se enfrentam em chave eliminatória até sair um campeão.", false)}
    </div>
    <label class="field-label" for="room-max-players">Máximo de jogadores</label>
    <select class="challenge-input room-max-select" id="room-max-players" disabled>${maxPlayersOptions(2)}</select>
    <p class="modal-sub" id="room-format-note">Duelo 1v1: dois jogadores, cada um com o próprio roll, squad vs squad em melhor de 7 rounds.</p>
    <div class="modal-actions">
      <button class="btn btn-primary" data-action="room-create-submit">Criar sala</button>
      <button class="btn btn-ghost" data-action="close-modal">Cancelar</button>
    </div>
  `);
  selectRoomFormatUI("duel");
}

function createRoomFromModal() {
  const selected = $(".format-option.selected");
  const format = selected ? selected.dataset.format : "duel";
  const nicknameInput = $("#room-nickname");
  const maxInput = $("#room-max-players");
  const nicknameValue = nicknameInput ? nicknameInput.value : "";
  const maxPlayers = format === "duel" ? 2 : Number(maxInput ? maxInput.value : 8);
  Rooms.rememberNickname(nicknameValue);
  closeModal();
  createRoomFlow({ format, nickname: nicknameValue, maxPlayers });
}

function openRoomSetupModal() {
  openModal(`
    <button class="modal-close" data-action="close-modal" aria-label="Fechar">✕</button>
    <h3>Configure o Supabase</h3>
    <p class="modal-sub">As salas por código precisam de um projeto Supabase. É grátis e o jogo continua estático.</p>
    <ol class="challenge-steps">
      <li>Crie um projeto em <b>supabase.com</b>.</li>
      <li>No SQL Editor, rode o arquivo <b>supabase/schema.sql</b>.</li>
      <li>Copie a <b>Project URL</b> e a chave <b>anon public</b>.</li>
      <li>Cole as duas em <b>js/config.js</b> e recarregue o site.</li>
    </ol>
    <div class="modal-actions">
      <button class="btn btn-primary" data-action="close-modal">Entendi</button>
    </div>
  `);
}

function openRoomJoinModal() {
  if (!window.Rooms || !Rooms.configured()) {
    openRoomSetupModal();
    return;
  }
  const previous = Rooms.nickname();
  openModal(`
    <button class="modal-close" data-action="close-modal" aria-label="Fechar">✕</button>
    <h3>Entrar na sala</h3>
    <p class="modal-sub">Digite o código de 6 caracteres que o host mandou. O formato da sala vem junto.</p>
    <label class="field-label" for="room-join-nickname">Seu nome na sala</label>
    <input class="challenge-input room-nick-input" id="room-join-nickname" maxlength="18"
      autocomplete="nickname" spellcheck="false" placeholder="Ex.: Biel" value="${esc(previous)}" />
    <label class="field-label" for="room-code-input">Código da sala</label>
    <input class="challenge-input room-code-input" id="room-code-input" maxlength="6" inputmode="text"
      autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABC123" />
    <div class="modal-actions">
      <button class="btn btn-primary" data-action="room-join-submit">Entrar</button>
      <button class="btn btn-ghost" data-action="close-modal">Fechar</button>
    </div>
  `);
  const input = $("#room-code-input");
  if (input) {
    input.focus();
    input.addEventListener("input", () => {
      input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        joinRoomFromModal();
      }
    });
  }
}

function joinRoomFromModal() {
  const input = $("#room-code-input");
  const nicknameInput = $("#room-join-nickname");
  const code = input ? input.value.trim().toUpperCase() : "";
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    toast("Digite o código de 6 caracteres.");
    return;
  }
  const nicknameValue = nicknameInput ? nicknameInput.value : "";
  Rooms.rememberNickname(nicknameValue);
  closeModal();
  joinRoomFlow(code, nicknameValue);
}

function copyRoomCode() {
  const session = state.onlineRoom;
  if (!session) return;
  copyText(session.room.code, () => toast("Código da sala copiado."));
}


function playerCardHTML(player, options = {}) {
  const r = Engine.rarity(player.ovr);
  const role = roleOf(player.role);
  const dots = player.eras.map((eraId) => {
    const era = eraOf(eraId);
    return `<i style="--dot:${era ? era.color : "#888"}"></i>`;
  }).join("");
  const locked = options.locked ? " locked" : "";
  const gold = options.gold ? " gold" : "";
  const selected = options.selected ? " selected" : "";
  const dim = options.dim ? " dim" : "";
  const action = options.locked ? "player" : (options.action || "pick");
  const badge = options.order ? `<span class="pick-badge">${options.order}</span>` : `<span class="pick-badge"></span>`;
  return `
    <button class="sticker${locked}${gold}${selected}${dim}" data-rarity="${r.id}" data-action="${action}" data-id="${esc(player.id)}"
      style="--hue:${hueOf(player.id)}; --role:${role.color}"
      aria-label="${esc(player.nick)}${options.locked ? " (bloqueado)" : ""}" ${options.locked ? 'aria-disabled="true"' : ""}>
      <div class="art">
        <span class="initials">${options.locked ? "?" : esc(initialsOf(player.nick))}</span>
        <span class="ovr">${options.hideOvr ? "??" : player.ovr}</span>
        <span class="role-chip">${esc(player.role)}</span>
        ${badge}
      </div>
      <div class="info">
        <span class="nick">${options.locked ? "???" : esc(player.nick)}</span>
        <div class="meta">
          <span class="rarity">${options.locked ? "BLOQUEADO" : r.label}</span>
          <span class="eras-dots">${dots}</span>
        </div>
      </div>
      ${options.gold ? '<span class="gold-flag">★</span>' : ""}
    </button>`;
}

function showScreen(name) {
  if (name !== "match" && state.running) {
    state.runToken += 1;
    state.running = false;
  }
  state.screen = name;
  $$(".screen").forEach((el) => el.classList.toggle("active", el.id === "screen-" + name));
  $$(".nav-link").forEach((btn) => {
    const target = btn.dataset.action;
    const active = (name === "home" && target === "home") || (name === "album" && target === "album") || (name === "how" && target === "how");
    btn.style.color = active ? "var(--text)" : "";
  });
  window.scrollTo(0, 0);
}

function updateTopbar() {
  const el = $("#perfect-count");
  if (el) el.textContent = progress.stats.perfects;
}

function toast(message) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), 2600);
}

/* ---------------- som ---------------- */

let audioCtx = null;

function beep(freq, dur, type = "sine", gain = 0.035, when = 0) {
  if (!progress.settings.sound) return;
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = new Ctx();
    }
    const now = audioCtx.currentTime + when;
    const osc = audioCtx.createOscillator();
    const vol = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    vol.gain.setValueAtTime(0.0001, now);
    vol.gain.linearRampToValueAtTime(gain, now + 0.008);
    vol.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(vol);
    vol.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  } catch (err) { /* sem áudio */ }
}

function sfx(name) {
  if (!progress.settings.sound) return;
  switch (name) {
    case "click": beep(320, 0.04, "square", 0.02); break;
    case "kill": beep(150, 0.055, "triangle", 0.03); break;
    case "death": beep(85, 0.09, "sine", 0.028); break;
    case "roundWin": beep(520, 0.08, "triangle", 0.035); beep(780, 0.12, "triangle", 0.03, 0.07); break;
    case "roundLoss": beep(220, 0.1, "sawtooth", 0.025); beep(140, 0.17, "sawtooth", 0.02, 0.08); break;
    case "perfect": [523, 659, 784, 1046].forEach((f, i) => beep(f, 0.16, "triangle", 0.035, i * 0.11)); break;
    case "unlock": beep(880, 0.08, "sine", 0.03); beep(1320, 0.13, "sine", 0.026, 0.06); break;
    case "roll": beep(240, 0.05, "square", 0.018); beep(360, 0.05, "square", 0.018, 0.06); beep(480, 0.07, "square", 0.018, 0.12); break;
    default: break;
  }
}

/* ---------------- HOME ---------------- */

function renderHome() {
  const el = $("#screen-home");
  if (!el) return;
  const perfects = progress.stats.perfects;
  const matches = progress.stats.matches;
  const unlocked = unlockedCount();
  const total = PLAYERS.length;
  const pct = Math.round((unlocked / total) * 100);
  const today = Engine.todayKey();
  const daily = progress.daily[today];
  const dailyDate = Engine.formatDate(today);

  const modeDailyBadge = daily
    ? `<span class="mode-badge done">${daily.perfect ? "7–0 hoje" : "feito hoje"}</span>`
    : `<span class="mode-badge">${dailyDate}</span>`;

  const dailyMeta = daily
    ? `<small>Seu melhor: <b style="color:var(--lime)">${daily.myWins}–${daily.enemyWins}</b>${daily.perfect ? " · PERFECT" : ""}${daily.roundWins != null ? ` · ${daily.roundWins}–${daily.roundLosses} rounds` : ""}</small>`
    : `<small>O mesmo roll pra todo mundo.</small>`;

  const savedRoom = window.Rooms && Rooms.configured() ? Rooms.lastCode() : "";

  const mini = PLAYERS.slice().sort((a, b) => {
    const ua = isUnlocked(a.id) ? 1 : 0;
    const ub = isUnlocked(b.id) ? 1 : 0;
    if (ua !== ub) return ub - ua;
    return b.ovr - a.ovr;
  }).slice(0, 8).map((p) => {
    const gold = progress.album[p.id] && progress.album[p.id].perfects > 0;
    if (!isUnlocked(p.id)) return `<div class="mini-sticker locked"><b>?</b></div>`;
    return `<div class="mini-sticker${gold ? " gold" : ""}"><b>${esc(initialsOf(p.nick))}</b><small>${p.ovr}</small></div>`;
  }).join("");

  el.innerHTML = `
    <div class="wrap home">
      <section class="hero">
        <div class="hero-copy">
          <span class="eyebrow"><span class="dot"></span>Comunidade ${esc(COMMUNITY.name)}${COMMUNITY.since ? ` · desde ${esc(COMMUNITY.since)}` : ""}</span>
          <h1 class="hero-title">
            <span class="line">Monte o squad.</span>
            <span class="line">Amasse o <em>contra-squad</em>.</span>
          </h1>
          <p class="hero-sub">
            Role os dados: o sorteio é <strong>vaga por vaga</strong> — cada vaga revela uma era, e você escolhe um nome daquela era.
            Sete confrontos, cada um em melhor de 7 rounds. <strong>7–0 é perfect.</strong>
          </p>
          <div class="hero-cta">
            <button class="btn btn-primary btn-lg" data-action="roll" data-mode="free">🎲 Rolar os dados</button>
            <button class="btn btn-ghost btn-lg" data-action="roll" data-mode="daily">Desafio diário</button>
          </div>
          <div class="stat-strip">
            <div class="stat"><b>${perfects}</b><span>Perfect runs</span></div>
            <div class="stat"><b>${matches}</b><span>Partidas</span></div>
            <div class="stat"><b>${progress.stats.bestStreak}</b><span>Melhor sequência</span></div>
            <div class="stat"><b>${unlocked}/${total}</b><span>Álbum</span></div>
          </div>
        </div>

        <aside class="perfect-card" aria-label="Placar perfeito">
          <div class="perfect-card-top">
            <span class="perfect-card-label">Placar <b>perfeito</b></span>
            <div class="tiny-dice" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
          </div>
          <div class="perfect-score"><span>7</span><span class="dash">–</span><span>0</span></div>
          <div class="perfect-dots" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
          <div class="perfect-card-foot">
            <p>Sete confrontos. Sete vitórias. Zero desculpa.</p>
            <span class="mono">REC ${String(perfects).padStart(2, "0")}</span>
          </div>
        </aside>
      </section>

      <section class="mode-grid" aria-label="Modos de jogo">
        <article class="mode-card">
          <div class="mode-top">
            <div class="mode-icon">🎲</div>
            <span class="mode-badge">Modo livre</span>
          </div>
          <h3>Roll livre</h3>
          <p>Role uma era por vaga e um cenário. Escolha um player de cada era, teste químicas e encare sete confrontos em melhor de 7.</p>
          <div class="mode-meta">
            <small>Roll novo a cada partida</small>
            <button class="btn btn-primary btn-sm" data-action="roll" data-mode="free">Jogar agora</button>
          </div>
        </article>

        <article class="mode-card daily">
          <div class="mode-top">
            <div class="mode-icon">📅</div>
            ${modeDailyBadge}
          </div>
          <h3>Desafio diário</h3>
          <p>O mesmo sorteio por vaga pra comunidade inteira, todo dia. Compare o placar com o grupo: 7–0 em sete confrontos vale mais que print.</p>
          <div class="mode-meta">
            ${dailyMeta}
            <button class="btn btn-ghost btn-sm" data-action="roll" data-mode="daily">${daily ? "Tentar de novo" : "Aceitar desafio"}</button>
          </div>
        </article>

        <article class="mode-card pvp">
          <div class="mode-top">
            <div class="mode-icon">⚔️</div>
            <span class="mode-badge">PvP</span>
          </div>
          <h3>Salas por código</h3>
          <p>Crie uma sala e escolha o formato: duelo 1v1, corrida no mesmo gauntlet ou torneio mata-mata. Cada jogador drafta o próprio 5x5 com roll aleatório.</p>
          <div class="mode-meta">
            <button class="mode-link" data-action="pvp-help">Sem cadastro · como funciona</button>
            ${savedRoom ? `<button class="mode-link" data-action="room-resume">↻ Continuar sala ${esc(savedRoom)}</button>` : ""}
            <button class="btn btn-ghost btn-sm" data-action="room-join">Entrar com código</button>
            <button class="btn btn-primary btn-sm" data-action="room-create">Criar sala</button>
          </div>
        </article>
      </section>

      <section aria-label="Eras da comunidade">
        <div class="section-head">
          <h2 class="section-title">O arquivo da comunidade</h2>
          <p>${ERAS.length} eras. Todo mundo que apareceu em uma delas pode ser escalado quando ela é sorteada.</p>
        </div>
        <div class="era-strip">
          ${ERAS.map((era) => {
            const count = Engine.playersOfEra(era.id).length;
            return `
              <article class="era-item" style="--era:${era.color}">
                <span class="years">${era.years}</span>
                <h4>${esc(era.name)}</h4>
                <p>${esc(era.tagline)}</p>
                <div class="count">${count} players</div>
              </article>`;
          }).join("")}
        </div>
      </section>

      <section class="album-teaser" aria-label="Álbum de stickers">
        <div>
          <span class="eyebrow"><span class="dot"></span>Coleção</span>
          <h3>Álbum de stickers</h3>
          <p>Cada player que entra em um squad vira sticker. Um 7–0 deixa o sticker dourado pra sempre.</p>
          <div class="progress"><i style="width:${pct}%"></i></div>
          <div class="progress-meta"><span>${unlocked} de ${total} revelados</span><span>${pct}%</span></div>
          <div style="margin-top:18px"><button class="btn btn-ghost btn-sm" data-action="album">Abrir álbum →</button></div>
        </div>
        <div class="mini-grid">${mini}</div>
      </section>
    </div>`;
}

/* ---------------- SORTEIO ---------------- */

function showRollOverlay(roll, slotIndex = 0, finalEra = null) {
  const overlay = $("#roll-overlay");
  const eraEl = $("#roll-era");
  const scenarioEl = $("#roll-scenario");
  const kickerEl = $("#roll-kicker");
  if (!overlay) return;
  overlay.classList.add("show");
  overlay.style.visibility = "visible";
  overlay.setAttribute("aria-hidden", "false");
  const scenario = Engine.getScenario(roll.scenarioId);
  if (kickerEl) kickerEl.textContent = `Sorteando vaga ${slotIndex + 1}`;
  eraEl.textContent = "···";
  scenarioEl.textContent = `Cenário · ${scenario.name} · ${scenario.mode}`;
  sfx("roll");

  let tick = 0;
  clearInterval(state.rollTimer);
  state.rollTimer = setInterval(() => {
    tick++;
    if (tick >= 15) {
      clearInterval(state.rollTimer);
      if (kickerEl) kickerEl.textContent = `Vaga ${slotIndex + 1} sorteada`;
      eraEl.textContent = finalEra ? finalEra.name : "—";
      scenarioEl.textContent = finalEra
        ? `${finalEra.years} · cenário: ${scenario.name}`
        : `${scenario.name} · ${scenario.mode}`;
      return;
    }
    const randomEra = ERAS[Math.floor(Math.random() * ERAS.length)];
    eraEl.textContent = randomEra.name;
  }, 82);
}

function hideRollOverlay() {
  clearInterval(state.rollTimer);
  const overlay = $("#roll-overlay");
  if (!overlay) return;
  overlay.classList.remove("show");
  overlay.setAttribute("aria-hidden", "true");
  clearTimeout(hideRollOverlay._t);
  hideRollOverlay._t = setTimeout(() => {
    if (!overlay.classList.contains("show")) overlay.style.visibility = "hidden";
  }, 300);
}

async function startRoll(mode) {
  if (state.running || state.rolling) return;
  if (state.onlineRoom) leaveRoom({ silent: true });
  state.rolling = true;
  try {
    state.challenge = null;
    clearChallengeParam();
    state.roll = Engine.createRoll(mode);
    state.slots = Array(SQUAD_SIZE).fill(null);
    state.picked = Array(SQUAD_SIZE).fill(null);
    state.activeSlot = 0;
    state.enemyTeams = [];
    state.match = null;
    state.finished = false;
    state.newUnlocks = [];
    state.albumFilter = "all";

    // O sorteio é vaga por vaga: o roll inicial revela apenas a era da vaga 1.
    const firstEra = Engine.rollEra(state.roll, 0, state.slots);
    showRollOverlay(state.roll, 0, firstEra);
    await wait(1750);
    hideRollOverlay();
    state.slots[0] = firstEra.id;
    renderDraft();
    showScreen("draft");
  } finally {
    state.rolling = false;
  }
}

async function rollSlotEra(index) {
  if (!state.roll) return;
  if (index < 0 || index >= state.slots.length) return;
  if (state.onlineRoom) return;
  if (state.slots[index]) { selectSlot(index); return; }
  if (state.rolling) return;
  state.rolling = true;
  try {
    const era = Engine.rollEra(state.roll, index, state.slots);
    showRollOverlay(state.roll, index, era);
    await wait(1750);
    hideRollOverlay();
    state.slots[index] = era.id;
    state.activeSlot = index;
    state.enemyTeams = [];
    renderDraft();
    showScreen("draft");
  } finally {
    state.rolling = false;
  }
}

/* ---------------- DRAFT ---------------- */

function renderDraft() {
  const el = $("#screen-draft");
  if (!el || !state.roll || !state.slots.length) return;
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const picked = pickedPlayers();
  const filled = picked.filter(Boolean);
  const chem = Engine.chemistry(filled);
  const team = filled.length ? Engine.buildTeam(filled, scenario) : null;
  const power = team ? team.power : null;
  const powerPct = power ? clamp(((power - 60) / 50) * 100, 4, 100) : 0;
  const full = filled.length === SQUAD_SIZE;
  const isDaily = state.roll.mode === "daily";
  const isRoom = Boolean(state.onlineRoom);
  const isMulti = isMultiRoom();
  const isChallenge = Boolean(state.challenge) && !isRoom;
  const room = isRoom ? state.onlineRoom.room : null;
  const roomFormatValue = isRoom ? roomFormat() : null;
  const roomSide = isRoom ? state.onlineRoom.side : null;
  const roomOpponentPicks = isRoom && !isMulti
    ? state.onlineRoom.picks.filter((pick) => pick.side !== roomSide)
    : [];
  const enemyTeam = isRoom && !isMulti ? roomEnemyTeam() : (!isRoom ? challengeTeam() : null);
  const enemyTaken = new Set(isRoom
    ? []
    : enemyTeam ? enemyTeam.players.map((p) => p.id) : []);
  const roomReady = isMulti ? full : (isRoom && full && roomOpponentPicks.length === SQUAD_SIZE);
  const roomLocked = isMulti
    ? (roomFormatValue === "cup" && room && (room.status === "running" || Boolean(room.bracket)))
    : roomReady;
  const roomOpponentCount = isMulti ? Math.max(0, roomMembers().length - 1) : roomOpponentPicks.length;
  const roomCode = room ? room.code : "";
  const roomWaiting = isRoom && !isMulti && room && !room.guest_token;
  const roomMemberList = isMulti ? roomMembers() : [];
  const roomReadyCount = isMulti ? roomReadyMembers().length : 0;
  const roomPrimaryAction = isMulti ? "room-back" : "to-versus";
  const roomPrimaryDisabled = isMulti ? false : !(full && (!isRoom || roomReady));
  const roomPrimaryLabel = isMulti
    ? (full ? "Squad pronto · voltar à sala" : "Voltar à sala")
    : isRoom
      ? roomReady
        ? "Entrar no duelo →"
        : full
          ? "Aguardando o adversário..."
          : "Complete o 5x5"
      : isChallenge
        ? "Ver o duelo →"
        : "Entrar no servidor →";
  const activeSlot = clamp(state.activeSlot, 0, SQUAD_SIZE - 1);
  const activeEra = slotEra(activeSlot);
  const roster = activeEra ? Engine.playersOfEra(activeEra.id).slice().sort((a, b) => b.ovr - a.ovr) : [];

  const takenElsewhere = new Map();
  state.picked.forEach((id, index) => {
    if (id && index !== activeSlot) takenElsewhere.set(id, index);
  });

  const slotCards = Array.from({ length: SQUAD_SIZE }, (_, index) => {
    const era = slotEra(index);
    const player = picked[index];
    const isActive = index === activeSlot;

    if (!era) {
      return `
        <div class="roll-slot unrolled${isActive ? " active" : ""}"
          style="--era:#6f7684" data-action="select-slot" data-slot="${index}"
          role="button" tabindex="0" aria-pressed="${isActive}"
          aria-label="Vaga ${index + 1}: era ainda não sorteada. Clique para rolar.">
          <div class="rs-head">
            <span class="rs-n">Vaga ${index + 1}</span>
            <span class="rs-state">${isActive ? "rolar era" : "não sorteada"}</span>
          </div>
          <div class="rs-era">Era não sorteada</div>
          <div class="rs-meta">Toque para rolar a era desta vaga</div>
          <div class="rs-cta">🎲 Rolar era da vaga ${index + 1}</div>
        </div>`;
    }

    return `
      <div class="roll-slot${isActive ? " active" : ""}${player ? " filled" : ""}"
        style="--era:${era.color}" data-action="select-slot" data-slot="${index}"
        role="button" tabindex="0" aria-pressed="${isActive}"
        aria-label="Vaga ${index + 1}: ${esc(era.name)}${player ? " — " + esc(player.nick) : ""}">
        <div class="rs-head">
          <span class="rs-n">Vaga ${index + 1}</span>
          <span class="rs-state">${player ? "definida" : isActive ? "escolhendo" : isChallenge ? "pronta" : "aguardando"}</span>
        </div>
        <div class="rs-era">${esc(era.name)}</div>
        <div class="rs-meta">${esc(era.years)} · ${Engine.playersOfEra(era.id).length} players</div>
        ${player ? `
          <div class="rs-picked">
            <span class="rs-av" style="--hue:${hueOf(player.id)}">${esc(initialsOf(player.nick))}</span>
            <div class="rs-pick-main"><b>${esc(player.nick)}</b><small>${esc(player.role)} · ${player.ovr}</small></div>
            ${roomLocked ? "" : `<button class="rs-remove" data-action="clear-slot" data-slot="${index}" aria-label="Remover ${esc(player.nick)} da vaga ${index + 1}">×</button>`}
          </div>` : `
          <div class="rs-cta">${isActive ? "Escolha no arquivo →" : "Clique para escolher"}</div>`}
      </div>`;
  }).join("");

  const chemRows = chem.notes.length
    ? chem.notes.map(([label, value]) => `
        <div class="chem-row"><span>${esc(label)}</span><b class="${value >= 0 ? "plus" : "minus"}">${value > 0 ? "+" : ""}${value}</b></div>`).join("")
    : `<div class="chem-empty">Sem bônus ainda. O squad ideal cobre Entry, AWP, IGL e Suporte.</div>`;

  const boosts = Object.entries(scenario.boost)
    .filter(([, value]) => value !== 0)
    .map(([role, value]) => `<span class="boost ${value > 0 ? "plus" : "minus"}">${role} ${value > 0 ? "+" : ""}${value}</span>`)
    .join("");

  el.innerHTML = `
    <div class="wrap draft">
      <div class="draft-head">
        <div>
          <span class="eyebrow"><span class="dot"></span>${isRoom ? `Sala ${esc(roomCode)} · ${isMulti ? roomFormatLabel(roomFormatValue) : roomSide === "host" ? "você criou" : "você entrou pelo código"}` : isChallenge ? "Desafio PvP · squad vs squad" : isDaily ? "Desafio diário · " + Engine.formatDate(state.roll.date) : "Modo livre · roll #" + state.roll.code}</span>
          <h2>Monte o 5x5</h2>
          <p>${isMulti
            ? roomFormatValue === "cup"
              ? `Cada jogador tem eras e picks próprios no mesmo cenário. Feche o 5x5 e volte à sala; o host inicia o chaveamento quando pelo menos 2 squads estiverem prontos.`
              : `Cada jogador tem eras e picks próprios no mesmo cenário. Feche o 5x5 e volte à sala para encarar o gauntlet compartilhado — todo mundo enfrenta os mesmos 7 squads.`
            : isRoom
              ? `Cada jogador recebe um roll aleatório, com as próprias eras por vaga. Os dois draftam ao vivo e, quando ambos fecharem, o duelo é melhor de ${ROUNDS_PER_CONFRONTATION} rounds.`
              : isChallenge
                ? `Mesmo roll, mesmas eras por vaga. Monte seu squad e encare o squad desafiante em melhor de ${ROUNDS_PER_CONFRONTATION} rounds.`
                : "O sorteio é vaga por vaga. Role a era da vaga ativa e escolha um player dela — depois vá para a próxima vaga."}</p>
        </div>
        <div class="draft-head-actions">
          ${isRoom
            ? `<button class="btn btn-ghost btn-sm" data-action="room-copy">Copiar código</button>
               <button class="btn btn-ghost btn-sm" data-action="room-leave">Sair da sala</button>`
            : isChallenge
              ? `<button class="btn btn-ghost btn-sm" data-action="home">Sair do desafio</button>`
              : isDaily
                ? `<span class="mode-badge done">eras e cenário fixos</span>`
                : `<button class="btn btn-ghost btn-sm" data-action="reroll">↻ Trocar roll</button>`}
          <button class="btn btn-ghost btn-sm" data-action="album">Álbum</button>
        </div>
      </div>

      ${isMulti ? `
        <div class="room-banner multi">
          <div class="room-code-box">
            <span class="rb-kicker">Código da sala</span>
            <b>${esc(roomCode)}</b>
            <button class="btn btn-ghost btn-sm" data-action="room-copy">Copiar</button>
          </div>
          <div class="room-status-box">
            <span class="rb-kicker">${roomFormatLabel(roomFormatValue)} · ${roomMemberList.length}/${Rooms.maxPlayersOf(room)} jogadores</span>
            <b>${roomLocked ? "Torneio em andamento" : full ? "Seu squad está pronto" : `Seu 5x5 ${filled.length}/${SQUAD_SIZE}`}</b>
            <small>${roomLocked
              ? "O chaveamento já foi gerado; seu squad está travado."
              : full
                ? "Volte à sala para jogar ou editar antes da largada."
                : "Cada jogador drafta o próprio squad. O adversário não bloqueia seus players."}</small>
          </div>
          <div class="room-members-line">
            ${roomMemberList.map((member) => `
              <span class="room-member-chip${member.seat === myRoomSeat() ? " me" : ""}${memberPicksFull(member) ? " ready" : ""}" style="--hue:${hueOf(member.token || member.nickname)}">
                <i>${esc(initialsOf(member.nickname))}</i>
                <b>${esc(member.nickname)}</b>
                <small>${memberPicksFull(member) ? "pronto" : `${memberPicks(member).filter(Boolean).length}/5`}</small>
              </span>`).join("")}
            <span class="room-members-count">${roomReadyCount} pronto${roomReadyCount === 1 ? "" : "s"}</span>
          </div>
        </div>` : isRoom ? `
        <div class="room-banner">
          <div class="room-code-box">
            <span class="rb-kicker">Código da sala</span>
            <b>${esc(roomCode)}</b>
            <button class="btn btn-ghost btn-sm" data-action="room-copy">Copiar</button>
          </div>
          <div class="room-status-box">
            <span class="rb-kicker">${roomWaiting ? "Aguardando" : roomReady ? "Duelo liberado" : "Draft ao vivo"}</span>
            <b>${roomWaiting ? "Manda o código pro adversário" : roomReady ? "Os dois squads estão prontos" : `Adversário ${roomOpponentCount}/${SQUAD_SIZE}`}</b>
            <small>${roomWaiting ? "Ele entra pelo código e recebe um roll aleatório." : roomReady ? "Qualquer um dos dois pode iniciar o duelo." : "Cada um tem o próprio roll; pode repetir players do outro squad."}</small>
          </div>
        </div>` : isChallenge ? `
        <div class="challenge-banner">
          <div class="cb-main">
            <span class="cb-kicker">Desafio PvP recebido</span>
            <b>O squad desafiante já está pronto.</b>
            <small>Você não pode repetir os players dele. Melhor de ${ROUNDS_PER_CONFRONTATION} rounds, squad vs squad.</small>
          </div>
          <div class="cb-badge">${enemyTeam.players.length} nomes · ${enemyTeam.power.toFixed(1)} de poder</div>
        </div>` : ""}

      <div class="roll-slots">${slotCards}</div>

      <article class="scenario-card scenario-strip" style="--sc:${scenario.color}">
        <div class="scenario-strip-main">
          <span class="roll-tag">▣ Cenário</span>
          <h3>${esc(scenario.name)}</h3>
          <div class="mode">${esc(scenario.mode)}</div>
        </div>
        <p class="blurb">${esc(scenario.blurb)}</p>
        <div class="boost-row">${boosts}</div>
      </article>

      <div class="draft-grid">
        <section aria-label="Players da era da vaga ativa">
          ${activeEra ? `
            <div class="roster-panel-head">
              <h3>Arquivo · vaga ${activeSlot + 1} · ${esc(activeEra.name)}</h3>
              <span>${roster.length} players · ordenado por overall</span>
            </div>
            <div class="roster-grid">
              ${roster.map((player) => {
                const inActive = state.picked[activeSlot] === player.id;
                const taken = takenElsewhere.has(player.id) || enemyTaken.has(player.id);
                return playerCardHTML(player, {
                  selected: inActive,
                  order: inActive ? activeSlot + 1 : 0,
                  dim: taken || (roomLocked && !inActive),
                  action: "pick"
                });
              }).join("")}
            </div>` : `
            <div class="roll-cta-panel">
              <span class="rcp-tag">Vaga ${activeSlot + 1}</span>
              <h3>Essa vaga ainda não tem era</h3>
              <p>O sorteio é vaga por vaga: role a era desta vaga para abrir o arquivo de players. Cada uma das outras vagas tem o próprio sorteio.</p>
              <button class="btn btn-primary" data-action="roll-slot" data-slot="${activeSlot}">🎲 Rolar era da vaga ${activeSlot + 1}</button>
            </div>`}
        </section>

        <aside class="squad-panel" aria-label="Seu squad">
          <div class="squad-panel-head">
            <h3>Seu squad</h3>
            <span>${filled.length}/${SQUAD_SIZE}</span>
          </div>

          <div class="squad-active" style="--era:${activeEra ? activeEra.color : "#6f7684"}">
            <b>Vaga ${activeSlot + 1} · ${activeEra ? esc(activeEra.name) : "era não sorteada"}</b>
            <small>${!activeEra
              ? "Role a era desta vaga para poder escolher um player."
              : roomLocked
                ? isMulti
                  ? "O torneio já começou. Seu squad está travado."
                  : "Os dois squads estão completos. O duelo está liberado."
                : isMulti && full
                  ? "Seu squad está pronto. Volte à sala para jogar ou editar."
                  : isRoom && full
                    ? "Seu squad está fechado. Aguardando o adversário terminar."
                    : full
                      ? "Squad fechado. Clique em outra vaga para trocar."
                      : "Escolha um player no arquivo ao lado."}</small>
          </div>

          <div class="chem-head">
            <b>Química</b>
            <strong class="${chem.score > 0 ? "plus" : chem.score < 0 ? "minus" : ""}">${chem.score > 0 ? "+" : ""}${chem.score}</strong>
          </div>
          <div class="chem-list">${chemRows}</div>

          <div class="power-block">
            <div class="power-top"><span>Poder do squad</span><b>${power ? power.toFixed(1) : "—"}</b></div>
            <div class="power-meter"><i style="width:${powerPct}%"></i></div>
            <div class="power-hint">${full
              ? isMulti
                ? isCupAndRoomStarted()
                  ? "Seu squad está travado no chaveamento do torneio."
                  : "Seu squad está pronto. Volte à sala para entrar na disputa."
                : isRoom
                  ? enemyTeam
                    ? `Seu poder ${power ? power.toFixed(1) : "—"} contra ${enemyTeam.power.toFixed(1)} do squad adversário.`
                    : "Seu squad está pronto. O adversário ainda está draftando."
                  : isChallenge
                    ? `Seu poder ${power ? power.toFixed(1) : "—"} contra ${enemyTeam.power.toFixed(1)} do squad desafiante.`
                    : "Poder = overall médio + química. O contra-squad usa a mesma conta."
              : "Complete as cinco vagas para calcular o poder."}</div>
          </div>

          <div class="squad-actions">
            <button class="btn btn-primary" data-action="${roomPrimaryAction}" ${roomPrimaryDisabled ? "disabled" : ""}>${roomPrimaryLabel}</button>
            <button class="btn btn-ghost btn-sm" data-action="clear-squad" ${filled.length && !roomLocked ? "" : "disabled"}>Limpar squad</button>
          </div>
        </aside>
      </div>
    </div>`;
}

/* ---------------- SALA MULTIJOGADOR ---------------- */

function raceSortMembers(a, b) {
  if (a.result && !b.result) return -1;
  if (!a.result && b.result) return 1;
  if (a.result && b.result) {
    if (a.result.wins !== b.result.wins) return b.result.wins - a.result.wins;
    const ap = a.result.perfect ? 1 : 0;
    const bp = b.result.perfect ? 1 : 0;
    if (ap !== bp) return bp - ap;
    if (a.result.roundsWon !== b.result.roundsWon) return b.result.roundsWon - a.result.roundsWon;
    if (a.result.roundsLost !== b.result.roundsLost) return a.result.roundsLost - b.result.roundsLost;
  }
  return a.seat - b.seat;
}

function roomMemberRowHTML(member, mySeat) {
  const picks = memberPicks(member);
  const count = picks.filter(Boolean).length;
  const full = count === SQUAD_SIZE;
  const result = member.result;
  return `
    <div class="room-member${member.seat === mySeat ? " me" : ""}${full ? " ready" : ""}">
      <span class="rm-av" style="--hue:${hueOf(member.token || member.nickname)}">${esc(initialsOf(member.nickname))}</span>
      <div class="rm-main">
        <b>${esc(member.nickname)}${member.seat === mySeat ? " <em>você</em>" : ""}</b>
        <small>${result
          ? `${result.wins}V · ${result.roundsWon}-${result.roundsLost}`
          : `${count}/${SQUAD_SIZE} picks`}</small>
      </div>
      ${member.seat === 0 ? '<span class="rm-tag host">host</span>' : ""}
      <span class="rm-tag ${full ? "ok" : ""}">${result ? "jogou" : full ? "pronto" : `${count}/5`}</span>
    </div>`;
}

function raceStandingRow(member, index, mySeat) {
  const result = member.result;
  return `
    <tr class="${member.seat === mySeat ? "mvp" : ""}">
      <td>${result ? index + 1 : "—"}</td>
      <td>${esc(member.nickname)}${member.seat === mySeat ? '<span class="role-mini">você</span>' : ""}</td>
      <td>${result ? `${result.wins}–${result.losses}` : "—"}</td>
      <td>${result ? `${result.roundsWon}–${result.roundsLost}` : "—"}</td>
      <td>${result && result.perfect ? "★" : "—"}</td>
      <td>${result ? "jogou" : memberPicksFull(member) ? "pronto" : "draftando"}</td>
    </tr>`;
}

function bracketSideHTML(match, member, slot) {
  const won = match.winner != null && member && match.winner === member.seat;
  const score = match.score && match.score !== "bye" ? String(match.score).split("-") : null;
  return `
    <div class="bm-side${won ? " winner" : ""}${!member ? " empty" : ""}">
      <b>${member ? esc(member.nickname) : "—"}</b>
      <span>${match.score === "bye" && won ? "bye" : score ? score[slot] || "" : ""}</span>
    </div>`;
}

function bracketMatchHTML(match, members, mySeat) {
  const a = members.find((member) => member.seat === match.a) || null;
  const b = members.find((member) => member.seat === match.b) || null;
  const mine = match.a === mySeat || match.b === mySeat;
  const ready = match.a != null && match.b != null && match.winner == null;
  return `
    <div class="bracket-match${mine ? " mine" : ""}${ready ? " ready" : ""}" data-match-id="${match.id}">
      ${bracketSideHTML(match, a, 0)}
      ${bracketSideHTML(match, b, 1)}
      ${ready && mine ? `<button class="btn btn-primary btn-xs" data-action="room-cup-play" data-match="${match.id}">Jogar</button>` : ""}
      ${ready && !mine ? '<span class="bm-wait">aguardando</span>' : ""}
    </div>`;
}

function bracketHTML(bracket, members, mySeat) {
  return `
    <div class="bracket-scroll">
      <div class="bracket">
        ${bracket.rounds.map((round) => `
          <div class="bracket-round">
            <div class="bracket-round-head">
              <span>${esc(round.name)}</span>
              <b>${round.matches.length} jogo${round.matches.length === 1 ? "" : "s"}</b>
            </div>
            <div class="bracket-matches">
              ${round.matches.map((match) => bracketMatchHTML(match, members, mySeat)).join("")}
            </div>
          </div>`).join("")}
      </div>
    </div>`;
}

function renderRoom() {
  const el = $("#screen-room");
  const session = state.onlineRoom;
  if (!el || !session || session.kind !== "multi") return;
  const room = session.room;
  const format = roomFormat();
  const scenario = Engine.getScenario(room.scenario_id);
  const members = roomMembers();
  const me = myRoomMember();
  const mySeat = myRoomSeat();
  const myFull = filledCount() === SQUAD_SIZE;
  const readyMembers = roomReadyMembers();
  const bracket = room.bracket || null;
  const champion = bracket ? bracket.champion : null;
  const championMember = champion != null ? roomMemberBySeat(champion) : null;
  const myMatch = format === "cup" && bracket ? roomCupMatch() : null;
  const myResult = me ? me.result : null;
  const maxPlayers = Rooms.maxPlayersOf(room);
  const isHost = mySeat === 0;
  const memberRows = members.map((member) => roomMemberRowHTML(member, mySeat)).join("");

  let main = "";
  if (format === "race") {
    const enemies = roomRaceEnemies();
    const ranking = members.slice().sort(raceSortMembers);
    const played = ranking.filter((member) => member.result).length;
    main = `
      <section class="room-panel">
        <div class="result-panel-head"><span>Sua campanha</span><b>${myResult ? "resultado salvo" : myFull ? "pronto pra largar" : "draftando"}</b></div>
        <div class="room-race-main">
          <div class="room-race-copy">
            <h3>${myResult ? `${myResult.wins}–${myResult.losses} confrontos` : "O mesmo gauntlet pra todo mundo"}</h3>
            <p>${myResult
              ? `Sua melhor campanha: ${myResult.wins} confrontos vencidos, ${myResult.roundsWon}–${myResult.roundsLost} rounds${myResult.perfect ? " e um perfect 7–0" : ""}. Edite o squad e tente outra campanha; só a melhor fica no ranking.`
              : myFull
                ? "Seu squad está pronto. Encare os 7 squads compartilhados da sala e poste sua campanha."
                : `Complete o 5x5 para liberar a corrida. Todo mundo enfrenta exatamente os mesmos ${CONFRONTATIONS} squads.`}</p>
            <div class="room-race-actions">
              <button class="btn btn-ghost" data-action="room-draft">${myFull ? "Editar meu squad" : "Draftar meu squad"}</button>
              <button class="btn btn-primary" data-action="room-race-play" ${myFull ? "" : "disabled"}>${myResult ? "Jogar de novo" : "Jogar gauntlet"} →</button>
            </div>
          </div>
          <div class="room-gauntlet-mini">
            ${enemies.map((team, index) => `
              <div class="rgm-row">
                <span>C${String(index + 1).padStart(2, "0")}</span>
                <b>${esc(team.name)}</b>
                <small>${team.power.toFixed(1)}</small>
              </div>`).join("")}
          </div>
        </div>
      </section>
      <section class="room-panel">
        <div class="result-panel-head"><span>Classificação da sala</span><b>${played}/${members.length} campanhas</b></div>
        <div class="table-scroll">
          <table class="stats-table standings-table">
            <thead><tr><th>#</th><th>Jogador</th><th>Campanha</th><th>Rounds</th><th>Perfect</th><th>Status</th></tr></thead>
            <tbody>${ranking.map((member, index) => raceStandingRow(member, index, mySeat)).join("")}</tbody>
          </table>
        </div>
      </section>`;
  } else if (!bracket) {
    main = `
      <section class="room-panel">
        <div class="result-panel-head"><span>Chaveamento</span><b>${readyMembers.length}/${members.length} prontos</b></div>
        <div class="room-cup-wait">
          <h3>${isHost ? "Pronto pra gerar a chave?" : "Aguardando o host iniciar"}</h3>
          <p>${isHost
            ? "A chave é gerada só com quem já fechou o 5x5. Quem não draftou fica de fora. Depois de gerar, os squads ficam travados."
            : "O host gera a chave quando pelo menos 2 squads estiverem prontos. Complete o seu 5x5 para entrar."}</p>
          <div class="room-cup-actions">
            <button class="btn btn-ghost" data-action="room-draft">${myFull ? "Editar meu squad" : "Draftar meu squad"}</button>
            ${isHost
              ? `<button class="btn btn-primary" data-action="room-cup-start" ${readyMembers.length >= 2 ? "" : "disabled"}>Gerar chaveamento →</button>`
              : `<span class="room-tag">${readyMembers.length} pronto${readyMembers.length === 1 ? "" : "s"}</span>`}
          </div>
        </div>
      </section>`;
  } else {
    const opponent = myMatch ? roomMemberBySeat(myMatch.a === mySeat ? myMatch.b : myMatch.a) : null;
    main = `
      <section class="room-panel">
        <div class="result-panel-head"><span>Chaveamento</span><b>${championMember ? "campeão definido" : "em andamento"}</b></div>
        ${championMember ? `
          <div class="room-champion">
            <span class="rb-kicker">Campeão da sala</span>
            <h3>${esc(championMember.nickname)}</h3>
            <p>Levou o torneio da sala ${esc(room.code)}. Fim de linha.</p>
          </div>` : ""}
        ${bracketHTML(bracket, members, mySeat)}
        ${myMatch ? `
          <div class="room-match-cta">
            <div>
              <span class="rb-kicker">Sua partida</span>
              <b>${esc(opponent ? opponent.nickname : "Adversário")} vs você</b>
              <small>Squad vs squad · melhor de ${ROUNDS_PER_CONFRONTATION} rounds. Quem chegar a ${ROUNDS_TO_WIN} avança.</small>
            </div>
            <button class="btn btn-primary" data-action="room-cup-play" data-match="${myMatch.id}">Jogar partida →</button>
          </div>` : championMember ? "" : `<p class="room-note">Aguardando as partidas da rodada.</p>`}
      </section>`;
  }

  el.innerHTML = `
    <div class="wrap room">
      <div class="draft-head">
        <div>
          <span class="eyebrow"><span class="dot"></span>Sala ${esc(room.code)} · ${roomFormatLabel(format)}</span>
          <h2>${format === "race" ? "Corrida no gauntlet" : "Torneio da sala"}</h2>
          <p>${format === "race"
            ? `Todo mundo drafta o próprio 5x5 e encara exatamente os mesmos ${CONFRONTATIONS} squads. O ranking soma confrontos vencidos; perfect e rounds desempatam.`
            : `Cada jogador drafta o próprio 5x5. O host gera uma chave eliminatória e cada partida é squad vs squad em melhor de ${ROUNDS_PER_CONFRONTATION} rounds.`}</p>
        </div>
        <div class="draft-head-actions">
          <button class="btn btn-ghost btn-sm" data-action="room-copy">Copiar código</button>
          <button class="btn btn-ghost btn-sm" data-action="room-leave">Sair da sala</button>
          <button class="btn btn-ghost btn-sm" data-action="album">Álbum</button>
        </div>
      </div>

      <div class="room-banner multi">
        <div class="room-code-box">
          <span class="rb-kicker">Código da sala</span>
          <b>${esc(room.code)}</b>
          <button class="btn btn-ghost btn-sm" data-action="room-copy">Copiar</button>
        </div>
        <div class="room-status-box">
          <span class="rb-kicker">${roomFormatLabel(format)} · ${members.length}/${maxPlayers} jogadores</span>
          <b>${format === "cup" && bracket ? (championMember ? "Torneio encerrado" : "Torneio em andamento") : myFull ? "Seu squad está pronto" : `Seu 5x5 ${filledCount()}/${SQUAD_SIZE}`}</b>
          <small>${format === "cup" && bracket
            ? "O chaveamento está travado. Jogue sua partida quando ela aparecer."
            : myFull
              ? "Volte ao draft se quiser editar antes de começar."
              : "Complete as cinco vagas para entrar na disputa."}</small>
        </div>
      </div>

      <div class="room-layout">
        <aside class="room-members-panel">
          <div class="result-panel-head"><span>Jogadores</span><b>${members.length}/${maxPlayers}</b></div>
          <div class="room-member-list">${memberRows}</div>
        </aside>
        <div class="room-main">${main}</div>
      </div>
      <p class="room-scenario-note">▣ Cenário da sala: <b>${esc(scenario.name)}</b> · ${esc(scenario.mode)} · todos draftam e jogam nele.</p>
    </div>`;
  showScreen("room");
}

/* ---------------- VS ---------------- */

function threatInfo(diff) {
  if (diff <= -6) return { level: 1, label: "Ameaça baixa", color: "#D8FF3E" };
  if (diff <= -2) return { level: 2, label: "Ameaça média", color: "#D8FF3E" };
  if (diff <= 2) return { level: 3, label: "Equilibrado", color: "#FF8A3D" };
  if (diff <= 6) return { level: 4, label: "Ameaça alta", color: "#FF3E7F" };
  return { level: 5, label: "Perigo extremo", color: "#FF3E7F" };
}

function vsRowHTML(player, side, reveal = false) {
  const hue = side === "my" || reveal ? hueOf(player.id) : 345;
  return `
    <div class="vs-row">
      <span class="av" style="--hue:${hue}">${esc(initialsOf(player.nick))}</span>
      <div class="row-main"><b>${esc(player.nick)}</b><small>${esc(player.role)}</small></div>
      <span class="row-ovr">${side === "my" || reveal ? player.ovr : "???"}</span>
    </div>`;
}

function eraTagsHTML(eras, side) {
  return `<div class="vs-era-tags ${side}">${eras.map((era) => `<span style="--era:${era.color}">${esc(era.name)}</span>`).join("")}</div>`;
}

function gauntletCardHTML(team, index, myPower) {
  const threat = threatInfo(team.power - myPower);
  const eras = (team.eras || team.players.map((p) => p.eras[0]))
    .map((id) => Engine.getEra(id)).filter(Boolean);
  return `
    <article class="gauntlet-card" style="--threat:${threat.color}">
      <div class="gc-head">
        <span class="gc-n">C${String(index + 1).padStart(2, "0")}</span>
        <b>${esc(team.name)}</b>
      </div>
      ${eraTagsHTML(eras, "enemy")}
      <div class="gc-squad">
        ${team.players.map((p) => `<span class="gc-av" style="--hue:345" title="${esc(p.nick)}">${esc(initialsOf(p.nick))}</span>`).join("")}
      </div>
      <div class="gc-foot">
        <span class="gc-threat">${threat.label}</span>
        <span>química +${team.chemistry.score}</span>
      </div>
    </article>`;
}

function renderVs() {
  if (state.onlineRoom && state.onlineRoom.kind === "multi") {
    if (roomFormat() === "race") { renderRaceVs(); return; }
    if (roomFormat() === "cup") { renderCupVs(); return; }
  }
  if (state.onlineRoom) { renderDuelVs(); return; }
  if (state.challenge) { renderDuelVs(); return; }
  const el = $("#screen-vs");
  if (!el || !state.roll) return;
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const picked = pickedPlayers().filter(Boolean);
  if (picked.length !== SQUAD_SIZE) { renderDraft(); showScreen("draft"); return; }
  const myTeam = Engine.buildTeam(picked, scenario);
  const enemies = state.enemyTeams.length
    ? state.enemyTeams
    : Engine.buildEnemies(state.roll, state.picked.filter(Boolean));
  state.enemyTeams = enemies;
  const myEras = [...new Set(state.slots.map((id) => Engine.getEra(id)).filter(Boolean))];
  const avgPower = enemies.reduce((sum, team) => sum + team.power, 0) / enemies.length;
  const hardest = enemies.slice().sort((a, b) => b.power - a.power)[0];
  const hardestThreat = threatInfo(hardest.power - myTeam.power);

  el.innerHTML = `
    <div class="wrap vs gauntlet">
      <div class="vs-header">
        <span class="eyebrow"><span class="dot" style="background:var(--pink);box-shadow:0 0 12px var(--pink)"></span>Gauntlet sorteado · ${CONFRONTATIONS} confrontos</span>
        <h2>Sete squads.<br />Sete confrontos.</h2>
        <p>Sua squad de ${SQUAD_SIZE} encara ${CONFRONTATIONS} times sorteados do elenco inteiro, todas as eras. Cada confronto é melhor de ${ROUNDS_PER_CONFRONTATION} rounds. Vença 4 confrontos; fechar 7–0 é perfect.</p>
      </div>

      <div class="gauntlet-top">
        <article class="vs-team">
          <div class="vs-team-head"><span>Sua squad</span><b>PODER ${myTeam.power.toFixed(1)}</b></div>
          ${eraTagsHTML(myEras, "my")}
          <div class="vs-team-list">${myTeam.players.map((p) => vsRowHTML(p, "my")).join("")}</div>
        </article>

        <div class="gauntlet-summary">
          <div class="gs-row"><span>Seu poder</span><b>${myTeam.power.toFixed(1)}</b></div>
          <div class="gs-row"><span>Média da fila</span><b>${avgPower.toFixed(1)}</b></div>
          <div class="gs-row"><span>Mais forte</span><b>${esc(hardest.name)}</b></div>
          <div class="gs-note gs-threat" style="--threat:${hardestThreat.color}">${hardestThreat.label} · ${hardest.power.toFixed(1)} de poder</div>
          <div class="gs-note">Melhor de ${ROUNDS_PER_CONFRONTATION} rounds por confronto</div>
          <div class="gs-note">${esc(scenario.name)} · ${esc(scenario.mode)}</div>
        </div>
      </div>

      <div class="gauntlet-head"><span>A fila do server</span><b>${CONFRONTATIONS} squads · todas as eras</b></div>
      <div class="gauntlet-list">
        ${enemies.map((team, index) => gauntletCardHTML(team, index, myTeam.power)).join("")}
      </div>

      <div class="vs-actions">
        <button class="btn btn-primary btn-lg" data-action="start-match">Iniciar gauntlet →</button>
        <button class="btn btn-ghost btn-lg" data-action="copy-challenge">🔗 Desafiar amigo</button>
        <button class="btn btn-ghost btn-lg" data-action="back-draft">← Voltar ao draft</button>
      </div>
    </div>`;
  showScreen("vs");
}

function renderDuelVs() {
  const el = $("#screen-vs");
  if (!el || !state.roll) return;
  const enemyTeam = duelEnemyTeam();
  if (!enemyTeam) { renderDraft(); showScreen("draft"); return; }
  const isRoom = Boolean(state.onlineRoom);
  const room = isRoom ? state.onlineRoom.room : null;
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const picked = pickedPlayers().filter(Boolean);
  if (picked.length !== SQUAD_SIZE) { renderDraft(); showScreen("draft"); return; }
  const myTeam = Engine.buildTeam(picked, scenario);
  const myEras = [...new Set(state.slots.map((id) => Engine.getEra(id)).filter(Boolean))];
  const enemyEras = [...new Set(enemyTeam.players.map((p) => p.eras[0]))]
    .map((id) => Engine.getEra(id)).filter(Boolean);
  const threat = threatInfo(enemyTeam.power - myTeam.power);

  el.innerHTML = `
    <div class="wrap vs duel">
      <div class="vs-header">
        <span class="eyebrow"><span class="dot" style="background:var(--pink);box-shadow:0 0 12px var(--pink)"></span>${isRoom ? `Sala ${esc(room.code)} · ` : ""}Duelo PvP · melhor de ${ROUNDS_PER_CONFRONTATION}</span>
        <h2>Squad vs squad.</h2>
        <p>${isRoom
          ? "Cada jogador draftou o próprio roll aleatório, no mesmo cenário. Quem chegar a " + ROUNDS_TO_WIN + " rounds leva."
          : "Mesmo roll, mesmo cenário. Quem chegar a " + ROUNDS_TO_WIN + " rounds leva. O squad desafiante já está escalado."}</p>
      </div>

      <div class="duel-top">
        <article class="vs-team">
          <div class="vs-team-head"><span>Sua squad</span><b>PODER ${myTeam.power.toFixed(1)}</b></div>
          ${eraTagsHTML(myEras, "my")}
          <div class="vs-team-list">${myTeam.players.map((p) => vsRowHTML(p, "my")).join("")}</div>
        </article>

        <div class="duel-mid">
          <span class="duel-vs">VS</span>
          <div class="gs-note gs-threat" style="--threat:${threat.color}">${threat.label}</div>
          <div class="gs-note">${esc(scenario.name)} · ${esc(scenario.mode)}</div>
          <div class="gs-note">${ROUNDS_TO_WIN} rounds levam</div>
        </div>

        <article class="vs-team enemy">
          <div class="vs-team-head"><span>Squad adversário</span><b>PODER ${enemyTeam.power.toFixed(1)}</b></div>
          ${eraTagsHTML(enemyEras, "enemy")}
          <div class="vs-team-list">${enemyTeam.players.map((p) => vsRowHTML(p, "enemy", true)).join("")}</div>
        </article>
      </div>

      <div class="vs-actions">
        <button class="btn btn-primary btn-lg" data-action="start-match">Iniciar duelo →</button>
        ${isRoom
          ? `<button class="btn btn-ghost btn-lg" data-action="room-copy">Copiar código</button>
             <button class="btn btn-ghost btn-lg" data-action="back-draft">← Voltar à sala</button>`
          : `<button class="btn btn-ghost btn-lg" data-action="copy-challenge">🔗 Desafiar de volta</button>
             <button class="btn btn-ghost btn-lg" data-action="back-draft">← Voltar ao draft</button>`}
      </div>
    </div>`;
  showScreen("vs");
}

function renderRaceVs() {
  const el = $("#screen-vs");
  if (!el || !state.roll || !state.onlineRoom) return;
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const picked = pickedPlayers().filter(Boolean);
  if (picked.length !== SQUAD_SIZE) { renderDraft(); showScreen("draft"); return; }
  const myTeam = Engine.buildTeam(picked, scenario);
  const enemies = state.enemyTeams && state.enemyTeams.length ? state.enemyTeams : roomRaceEnemies();
  state.enemyTeams = enemies;
  const myEras = [...new Set(state.slots.map((id) => Engine.getEra(id)).filter(Boolean))];
  const room = state.onlineRoom.room;
  const avgPower = enemies.reduce((sum, team) => sum + team.power, 0) / Math.max(1, enemies.length);
  const hardest = enemies.slice().sort((a, b) => b.power - a.power)[0];
  const hardestThreat = threatInfo(hardest.power - myTeam.power);

  el.innerHTML = `
    <div class="wrap vs gauntlet">
      <div class="vs-header">
        <span class="eyebrow"><span class="dot" style="background:var(--pink);box-shadow:0 0 12px var(--pink)"></span>Sala ${esc(room.code)} · corrida no gauntlet</span>
        <h2>Mesmos squads.<br />Sua campanha.</h2>
        <p>Todo mundo da sala encara exatamente estes ${CONFRONTATIONS} squads. Cada confronto é melhor de ${ROUNDS_PER_CONFRONTATION} rounds. Vença o máximo possível; perfect e rounds desempatam o ranking.</p>
      </div>

      <div class="gauntlet-top">
        <article class="vs-team">
          <div class="vs-team-head"><span>Sua squad</span><b>PODER ${myTeam.power.toFixed(1)}</b></div>
          ${eraTagsHTML(myEras, "my")}
          <div class="vs-team-list">${myTeam.players.map((p) => vsRowHTML(p, "my")).join("")}</div>
        </article>

        <div class="gauntlet-summary">
          <div class="gs-row"><span>Seu poder</span><b>${myTeam.power.toFixed(1)}</b></div>
          <div class="gs-row"><span>Média da fila</span><b>${avgPower.toFixed(1)}</b></div>
          <div class="gs-row"><span>Mais forte</span><b>${esc(hardest.name)}</b></div>
          <div class="gs-note gs-threat" style="--threat:${hardestThreat.color}">${hardestThreat.label} · ${hardest.power.toFixed(1)} de poder</div>
          <div class="gs-note">Mesma fila para todos os jogadores da sala</div>
          <div class="gs-note">${esc(scenario.name)} · ${esc(scenario.mode)}</div>
        </div>
      </div>

      <div class="gauntlet-head"><span>A fila compartilhada</span><b>${CONFRONTATIONS} squads · iguais para todos</b></div>
      <div class="gauntlet-list">
        ${enemies.map((team, index) => gauntletCardHTML(team, index, myTeam.power)).join("")}
      </div>

      <div class="vs-actions">
        <button class="btn btn-primary btn-lg" data-action="start-match">Iniciar minha corrida →</button>
        <button class="btn btn-ghost btn-lg" data-action="room-back">← Voltar à sala</button>
        <button class="btn btn-ghost btn-lg" data-action="room-copy">Copiar código</button>
      </div>
    </div>`;
  showScreen("vs");
}

function renderCupVs() {
  const el = $("#screen-vs");
  const session = state.onlineRoom;
  if (!el || !state.roll || !session) return;
  const bracket = session.room.bracket;
  const matchId = state.pendingCupMatchId;
  const found = matchId ? Bracket.findMatch(bracket, matchId) : Bracket.myMatch(bracket, myRoomSeat());
  const match = found ? found.match : null;
  if (!match) { renderRoom(); showScreen("room"); return; }
  const enemyTeam = roomCupOpponent(match);
  const picked = pickedPlayers().filter(Boolean);
  if (!enemyTeam || picked.length !== SQUAD_SIZE) { renderDraft(); showScreen("draft"); return; }
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const myTeam = Engine.buildTeam(picked, scenario);
  const myEras = [...new Set(state.slots.map((id) => Engine.getEra(id)).filter(Boolean))];
  const enemyEras = [...new Set(enemyTeam.players.map((p) => p.eras[0]))]
    .map((id) => Engine.getEra(id)).filter(Boolean);
  const threat = threatInfo(enemyTeam.power - myTeam.power);

  el.innerHTML = `
    <div class="wrap vs duel">
      <div class="vs-header">
        <span class="eyebrow"><span class="dot" style="background:var(--pink);box-shadow:0 0 12px var(--pink)"></span>Sala ${esc(session.room.code)} · torneio · ${esc(found.round.name)}</span>
        <h2>Partida do torneio.</h2>
        <p>Squad vs squad em melhor de ${ROUNDS_PER_CONFRONTATION} rounds. Quem chegar a ${ROUNDS_TO_WIN} rounds avança no chaveamento. O resultado é o mesmo nos dois navegadores.</p>
      </div>

      <div class="duel-top">
        <article class="vs-team">
          <div class="vs-team-head"><span>Sua squad</span><b>PODER ${myTeam.power.toFixed(1)}</b></div>
          ${eraTagsHTML(myEras, "my")}
          <div class="vs-team-list">${myTeam.players.map((p) => vsRowHTML(p, "my")).join("")}</div>
        </article>

        <div class="duel-mid">
          <span class="duel-vs">VS</span>
          <div class="gs-note gs-threat" style="--threat:${threat.color}">${threat.label}</div>
          <div class="gs-note">${esc(scenario.name)} · ${esc(scenario.mode)}</div>
          <div class="gs-note">${ROUNDS_TO_WIN} rounds levam</div>
        </div>

        <article class="vs-team enemy">
          <div class="vs-team-head"><span>${esc(enemyTeam.name)}</span><b>PODER ${enemyTeam.power.toFixed(1)}</b></div>
          ${eraTagsHTML(enemyEras, "enemy")}
          <div class="vs-team-list">${enemyTeam.players.map((p) => vsRowHTML(p, "enemy", true)).join("")}</div>
        </article>
      </div>

      <div class="vs-actions">
        <button class="btn btn-primary btn-lg" data-action="start-match">Iniciar partida →</button>
        <button class="btn btn-ghost btn-lg" data-action="room-back">← Voltar ao chaveamento</button>
        <button class="btn btn-ghost btn-lg" data-action="room-copy">Copiar código</button>
      </div>
    </div>`;
  showScreen("vs");
}

/* ---------------- MATCH ---------------- */

function livePlayersHTML(players, side) {
  return players.map((p) => `
    <div class="live-player" data-live-pid="${esc(p.uid || p.id)}">
      <span class="mini-av" style="--hue:${side === "my" ? hueOf(p.id) : 345}">${esc(initialsOf(p.nick))}</span>
      <div class="lp-main">
        <div class="lp-top"><b>${esc(p.nick)}</b><span data-kills>0</span></div>
        <div class="hp"><i style="width:100%"></i></div>
      </div>
    </div>`).join("");
}

function liveTeamHTML(players, side, label, power) {
  const title = label || (side === "my" ? "Sua squad" : "Contra-squad");
  const powerText = side === "my" ? "PODER" : power != null ? `PODER ${power.toFixed(1)}` : "??";
  return `
    <div class="live-team ${side === "my" ? "me" : "them"}">
      <div class="live-team-title"><span>${esc(title)}</span><b>${powerText}</b></div>
      ${livePlayersHTML(players, side)}
    </div>`;
}

function setLiveEnemy(team) {
  const root = $(".live-team.them");
  if (!root || !team) return;
  root.innerHTML = `
    <div class="live-team-title"><span>${esc(team.name)}</span><b>??</b></div>
    ${livePlayersHTML(team.players, "enemy")}`;
  root.classList.remove("team-swap");
  void root.offsetWidth;
  root.classList.add("team-swap");
}

function renderMatch() {
  const el = $("#screen-match");
  if (!el || !state.match) return;
  const m = state.match;
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const isDuel = Boolean(m.duel);
  const opponent = isDuel ? m.enemyTeam : m.enemyTeams[0];
  state.liveKills = {};

  el.innerHTML = `
    <div class="wrap match">
      <div class="match-top">
        <div class="match-meta">
          <span class="eyebrow"><span class="dot"></span>${isDuel ? `Duelo PvP · melhor de ${ROUNDS_PER_CONFRONTATION}` : `Gauntlet · ${CONFRONTATIONS} confrontos · melhor de ${ROUNDS_PER_CONFRONTATION}`}</span>
          <h2>${esc(scenario.name)}</h2>
          <p class="match-opponent" id="match-opponent">${isDuel ? `Squad vs squad · ${esc(opponent.name)}` : `Confronto 1/${CONFRONTATIONS} · ${esc(opponent.name)}`}</p>
          <p class="match-round-status" id="round-status">Round 1 · 0–0</p>
        </div>
        <div class="scoreboard-wrap">
          <div class="scoreboard" id="scoreboard" aria-live="polite">
            <span class="me" id="score-me">0</span><span class="colon">:</span><span class="them" id="score-them">0</span>
          </div>
          <small class="scoreboard-label">${isDuel ? "rounds" : "confrontos"}</small>
        </div>
        <div class="match-controls">
          <div class="pip-stack">
            ${isDuel ? "" : `
            <div class="pips" id="confronto-pips" aria-label="Confrontos">
              ${Array.from({ length: CONFRONTATIONS }, (_, i) => `<i class="pip${i === 0 ? " current" : ""}"></i>`).join("")}
            </div>`}
            <div class="pips ${isDuel ? "" : "pips-sm"}" id="round-pips" aria-label="Rounds">
              ${Array.from({ length: ROUNDS_PER_CONFRONTATION }, (_, i) => `<i class="pip${i === 0 ? " current" : ""}"></i>`).join("")}
            </div>
          </div>
          <div class="speed-group" aria-label="Velocidade">
            ${[1, 2, 4, 8].map((speed) => `<button class="speed-btn ${state.speed === speed ? "active" : ""}" data-action="speed" data-speed="${speed}">${speed}x</button>`).join("")}
          </div>
        </div>
      </div>

      <div class="match-grid">
        ${liveTeamHTML(m.myTeam.players, "my", "Sua squad")}
        <div class="feed-panel" id="feed" aria-live="polite">
          <div class="feed-empty"><div><b>O server tá cheio.</b>Primeiro contato em instantes...</div></div>
        </div>
        ${liveTeamHTML(opponent.players, "them", opponent.name, isDuel ? opponent.power : null)}
      </div>
    </div>
    <button class="btn btn-primary btn-sm skip-btn" data-action="skip">Pular pro resultado ⏭</button>`;

  showScreen("match");
}

function findLiveRow(id) {
  return $$(".live-player").find((row) => row.dataset.livePid === id) || null;
}

function resetLiveRound() {
  $$(".live-player").forEach((row) => {
    row.classList.remove("dead");
    const hp = $(".hp i", row);
    if (hp) hp.style.width = "100%";
  });
}

function applyEvent(ev) {
  state.liveKills[ev.killerId] = (state.liveKills[ev.killerId] || 0) + 1;
  const killerRow = findLiveRow(ev.killerId);
  if (killerRow) {
    const k = $("[data-kills]", killerRow);
    if (k) k.textContent = state.liveKills[ev.killerId];
  }
  const victimRow = findLiveRow(ev.victimId);
  if (victimRow) {
    victimRow.classList.add("dead");
    const hp = $(".hp i", victimRow);
    if (hp) hp.style.width = "0%";
  }
}

function chipSurvivors() {
  $$(".live-player").forEach((row) => {
    if (row.classList.contains("dead")) return;
    const hp = $(".hp i", row);
    if (hp) hp.style.width = `${20 + Math.floor(Math.random() * 55)}%`;
  });
}

function eventHTML(ev) {
  const killerClass = ev.killerSide === "my" ? "me" : "them";
  const victimClass = ev.victimSide === "my" ? "me" : "them";
  let text = ev.template
    .replace("{K}", `<b class="${killerClass}">${esc(ev.killerNick)}</b>`)
    .replace("{V}", `<b class="${victimClass}">${esc(ev.victimNick)}</b>`)
    .replace("{W}", `<em>${esc(ev.weapon)}</em>`)
    .replace("{U}", `<em>${esc(ev.utility)}</em>`)
    .replace("{N}", String(ev.clutchN || 2));
  let tag = "";
  if (ev.kind === "ace") tag = '<span class="ace-tag">ACE</span>';
  if (ev.kind === "clutch") tag = '<span class="clutch-tag">CLUTCH</span>';
  return `<div class="feed-item ${ev.killerSide === "my" ? "win" : "loss"}"><span class="fi-dot"></span><span>${text}${tag}</span></div>`;
}

function roundHeaderHTML(round) {
  const won = round.winner === "my";
  const conf = round.confrontation || 1;
  const name = round.enemyTeam ? round.enemyTeam.name : "Contra-squad";
  const label = round.duel
    ? `<span>Duelo · Round ${String(round.n).padStart(2, "0")}</span>`
    : `<span>Confronto ${conf} · Round ${String(round.n).padStart(2, "0")}</span>`;
  return `
    <div class="feed-round ${won ? "win" : "loss"}">
      ${label}
      <b>${won ? "SUA SQUAD" : esc(name)}</b>
    </div>`;
}

function duelIntroHTML(m) {
  return `
    <div class="feed-confronto">
      <span class="fc-kicker">Duelo PvP · melhor de ${ROUNDS_PER_CONFRONTATION}</span>
      <b>${esc(m.enemyTeam.name)}</b>
      <small>${m.enemyTeam.power.toFixed(1)} de poder · primeiro a ${ROUNDS_TO_WIN} rounds</small>
    </div>`;
}

function confrontationIntroHTML(conf) {
  return `
    <div class="feed-confronto">
      <span class="fc-kicker">Confronto ${String(conf.n).padStart(2, "0")}</span>
      <b>${esc(conf.enemyTeam.name)}</b>
      <small>melhor de ${ROUNDS_PER_CONFRONTATION} · ${esc(conf.enemyTeam.taunt || "")}</small>
    </div>`;
}

function confrontationResultHTML(conf) {
  return `
    <div class="feed-confronto-result ${conf.win ? "win" : "loss"}">
      <span>${conf.win ? "Confronto vencido" : "Confronto perdido"}</span>
      <b>${conf.myWins}–${conf.enemyWins}</b>
      <small>${esc(conf.enemyTeam.name)}</small>
    </div>`;
}

function updateScoreUI(my, enemy) {
  const me = $("#score-me");
  const them = $("#score-them");
  if (me) me.textContent = my;
  if (them) them.textContent = enemy;
  const board = $("#scoreboard");
  if (board) {
    board.classList.remove("pop");
    void board.offsetWidth;
    board.classList.add("pop");
  }
}

function updateRoundStatus(confNumber, roundNumber, my, enemy) {
  const el = $("#round-status");
  if (el) el.textContent = `Confronto ${confNumber}/${CONFRONTATIONS} · Round ${roundNumber} · ${my}–${enemy}`;
}

function updateDuelStatus(roundNumber, my, enemy) {
  const el = $("#round-status");
  if (el) el.textContent = `Round ${roundNumber}/${ROUNDS_PER_CONFRONTATION} · ${my}–${enemy}`;
}

function resetRoundPips() {
  const pips = $$("#round-pips .pip");
  pips.forEach((pip) => pip.classList.remove("win", "loss", "current"));
  if (pips[0]) pips[0].classList.add("current");
}

function markRoundPip(n, result) {
  const pips = $$("#round-pips .pip");
  const pip = pips[n - 1];
  if (!pip) return;
  pip.classList.remove("current");
  pip.classList.add(result);
  const next = pips[n];
  if (next && !next.classList.contains("win") && !next.classList.contains("loss")) next.classList.add("current");
}

function markConfrontoPip(n, win) {
  const pips = $$("#confronto-pips .pip");
  const pip = pips[n - 1];
  if (!pip) return;
  pip.classList.remove("current");
  pip.classList.add(win ? "win" : "loss");
  const next = pips[n];
  if (next) next.classList.add("current");
}

async function playMatch() {
  const token = ++state.runToken;
  const m = state.match;
  if (!m) return;
  state.running = true;
  if (m.duel) { await playDuel(token); return; }
  const feed = $("#feed");
  if (feed) feed.innerHTML = "";
  let confrontosWon = 0;
  let confrontosLost = 0;

  for (const conf of m.confrontations) {
    if (token !== state.runToken) return;
    setLiveEnemy(conf.enemyTeam);
    const opp = $("#match-opponent");
    if (opp) opp.textContent = `Confronto ${conf.n}/${CONFRONTATIONS} · ${conf.enemyTeam.name}`;
    resetRoundPips();
    if (feed) {
      feed.insertAdjacentHTML("beforeend", confrontationIntroHTML(conf));
      feed.scrollTop = feed.scrollHeight;
    }
    updateRoundStatus(conf.n, 1, 0, 0);
    await wait(520 / state.speed);
    if (token !== state.runToken) return;

    let rw = 0;
    let rl = 0;
    for (const round of conf.rounds) {
      if (token !== state.runToken) return;
      resetLiveRound();
      if (feed) {
        feed.insertAdjacentHTML("beforeend", roundHeaderHTML(round));
        feed.scrollTop = feed.scrollHeight;
      }
      updateRoundStatus(conf.n, round.n, rw, rl);
      await wait(380 / state.speed);
      if (token !== state.runToken) return;

      for (const ev of round.events) {
        applyEvent(ev);
        if (feed) {
          feed.insertAdjacentHTML("beforeend", eventHTML(ev));
          feed.scrollTop = feed.scrollHeight;
        }
        sfx(ev.killerSide === "my" ? "kill" : "death");
        await wait(470 / state.speed);
        if (token !== state.runToken) return;
      }

      chipSurvivors();
      rw += round.myWins;
      rl += round.enemyWins;
      markRoundPip(round.n, round.winner === "my" ? "win" : "loss");
      updateRoundStatus(conf.n, round.n, rw, rl);
      sfx(round.winner === "my" ? "roundWin" : "roundLoss");
      await wait(520 / state.speed);
    }

    if (conf.win) confrontosWon += 1;
    else confrontosLost += 1;
    updateScoreUI(confrontosWon, confrontosLost);
    markConfrontoPip(conf.n, conf.win);
    if (feed) {
      feed.insertAdjacentHTML("beforeend", confrontationResultHTML(conf));
      feed.scrollTop = feed.scrollHeight;
    }
    sfx(conf.win ? "roundWin" : "roundLoss");
    await wait(760 / state.speed);
  }

  if (token !== state.runToken) return;
  finishMatch();
}

async function playDuel(token) {
  const m = state.match;
  const feed = $("#feed");
  if (feed) feed.innerHTML = "";
  let my = 0;
  let enemy = 0;

  if (feed) {
    feed.insertAdjacentHTML("beforeend", duelIntroHTML(m));
    feed.scrollTop = feed.scrollHeight;
  }
  updateScoreUI(0, 0);
  updateDuelStatus(1, 0, 0);
  await wait(520 / state.speed);
  if (token !== state.runToken) return;

  for (const round of m.rounds) {
    if (token !== state.runToken) return;
    resetLiveRound();
    if (feed) {
      feed.insertAdjacentHTML("beforeend", roundHeaderHTML(round));
      feed.scrollTop = feed.scrollHeight;
    }
    updateDuelStatus(round.n, my, enemy);
    await wait(380 / state.speed);
    if (token !== state.runToken) return;

    for (const ev of round.events) {
      applyEvent(ev);
      if (feed) {
        feed.insertAdjacentHTML("beforeend", eventHTML(ev));
        feed.scrollTop = feed.scrollHeight;
      }
      sfx(ev.killerSide === "my" ? "kill" : "death");
      await wait(470 / state.speed);
      if (token !== state.runToken) return;
    }

    chipSurvivors();
    my += round.myWins;
    enemy += round.enemyWins;
    markRoundPip(round.n, round.winner === "my" ? "win" : "loss");
    updateScoreUI(my, enemy);
    updateDuelStatus(round.n, my, enemy);
    sfx(round.winner === "my" ? "roundWin" : "roundLoss");
    await wait(520 / state.speed);
  }

  if (token !== state.runToken) return;
  finishMatch();
}

function playRaceFromRoom() {
  const session = state.onlineRoom;
  if (!session || session.kind !== "multi" || roomFormat() !== "race") return;
  if (filledCount() !== SQUAD_SIZE) {
    toast("Complete o 5x5 primeiro.");
    return;
  }
  state.enemyTeams = roomRaceEnemies();
  renderRaceVs();
  sfx("click");
}

async function startCupBracket() {
  const session = state.onlineRoom;
  if (!session || session.kind !== "multi" || roomFormat() !== "cup" || !roomIsHost()) return;
  if (session.room.bracket) return;
  try {
    const members = await Rooms.fetchMembers(session.room.id);
    if (state.onlineRoom !== session) return;
    session.members = members;
    const ready = members.filter(memberPicksFull);
    if (ready.length < 2) {
      toast("Pelo menos 2 squads precisam estar prontos.");
      return;
    }
    const seats = ready.map((member) => Number(member.seat)).sort((a, b) => a - b);
    const bracket = Bracket.build(Number(session.room.seed), seats);
    if (!bracket) {
      toast("Não consegui gerar o chaveamento.");
      return;
    }
    state.roomBusy = true;
    const room = await Rooms.saveBracket(session.room.id, bracket, "running");
    if (state.onlineRoom !== session) return;
    if (room) session.room = room;
    state.roomSignature = "";
    renderRoom();
    toast("Chaveamento gerado. Boa sorte.");
    sfx("click");
  } catch (err) {
    toast(err.message || "Não consegui gerar o chaveamento.");
  } finally {
    if (state.onlineRoom === session) state.roomBusy = false;
  }
}

function playCupFromRoom(matchId) {
  const session = state.onlineRoom;
  if (!session || session.kind !== "multi" || roomFormat() !== "cup") return;
  const bracket = session.room.bracket;
  if (!bracket) {
    toast("O chaveamento ainda não foi gerado.");
    return;
  }
  const found = Bracket.findMatch(bracket, matchId);
  if (!found) return;
  const match = found.match;
  const mySeat = myRoomSeat();
  if (match.a !== mySeat && match.b !== mySeat) {
    toast("Essa partida não é sua.");
    return;
  }
  if (match.a == null || match.b == null) {
    toast("Essa partida ainda não tem os dois lados.");
    return;
  }
  if (match.winner != null) {
    toast("Essa partida já foi decidida.");
    return;
  }
  if (filledCount() !== SQUAD_SIZE) {
    toast("Complete o 5x5 primeiro.");
    return;
  }
  state.pendingCupMatchId = matchId;
  state.cupMatchId = matchId;
  renderCupVs();
  sfx("click");
}

function startRaceMatch() {
  if (!state.roll || !state.onlineRoom) return;
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const picked = state.picked.map((id) => Engine.getPlayer(id)).filter(Boolean);
  if (picked.length !== SQUAD_SIZE) return;
  const myTeam = Engine.buildTeam(picked, scenario);
  const roomRoll = roomDuelRoll();
  const enemies = Engine.buildEnemies(roomRoll, [], CONFRONTATIONS);
  state.enemyTeams = enemies;
  state.match = Engine.simulateMatch(myTeam, enemies, scenario, roomRoll);
  state.matchContext = "race";
  state.pendingCupMatchId = null;
  state.cupMatchId = null;
  state.roomResultPosted = false;
  state.finished = false;
  renderMatch();
  setTimeout(() => { playMatch(); }, 500);
}

function startCupMatch() {
  const session = state.onlineRoom;
  if (!state.roll || !session) return;
  const bracket = session.room.bracket;
  if (!bracket) return;
  const found = state.pendingCupMatchId
    ? Bracket.findMatch(bracket, state.pendingCupMatchId)
    : Bracket.myMatch(bracket, myRoomSeat());
  const match = found ? found.match : null;
  if (!match || match.winner != null) return;
  const enemyTeam = roomCupOpponent(match);
  const picked = state.picked.map((id) => Engine.getPlayer(id)).filter(Boolean);
  if (!enemyTeam || picked.length !== SQUAD_SIZE) return;
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const myTeam = Engine.buildTeam(picked, scenario);
  const mySeat = myRoomSeat();
  const oppSeat = match.a === mySeat ? match.b : match.a;
  const duelSide = mySeat < oppSeat ? 0 : 1;
  state.match = Engine.simulateDuel(myTeam, enemyTeam, scenario, roomDuelRoll(duelSide));
  state.matchContext = "cup";
  state.cupMatchId = match.id;
  state.pendingCupMatchId = match.id;
  state.roomResultPosted = false;
  state.finished = false;
  renderMatch();
  setTimeout(() => { playMatch(); }, 500);
}

function startMatch() {
  if (!state.roll) return;
  const session = state.onlineRoom;
  if (session && session.kind === "multi") {
    if (roomFormat() === "race") { startRaceMatch(); return; }
    if (roomFormat() === "cup") { startCupMatch(); return; }
  }
  const duelTeam = duelEnemyTeam();
  if (!state.challenge && !state.onlineRoom && !state.enemyTeams.length) return;
  if (state.onlineRoom && !duelTeam) return;
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const picked = state.picked.map((id) => Engine.getPlayer(id)).filter(Boolean);
  if (picked.length !== SQUAD_SIZE) return;
  const myTeam = Engine.buildTeam(picked, scenario);
  const duelSide = session && session.kind === "duel" ? (session.side === "host" ? 0 : 1) : 0;
  state.match = duelTeam
    ? Engine.simulateDuel(myTeam, duelTeam, scenario, roomDuelRoll(duelSide))
    : Engine.simulateMatch(myTeam, state.enemyTeams, scenario, state.roll);
  state.matchContext = state.onlineRoom ? "room-duel" : state.challenge ? "challenge" : "solo";
  state.pendingCupMatchId = null;
  state.cupMatchId = null;
  state.roomResultPosted = false;
  state.finished = false;
  renderMatch();
  setTimeout(() => { playMatch(); }, 500);
}

/* ---------------- RESULTADO ---------------- */

function finishMatch() {
  if (!state.match || state.finished) return;
  state.finished = true;
  state.running = false;

  const m = state.match;
  const isDuel = Boolean(m.duel);
  const perfect = isDuel ? false : m.perfect;
  const win = m.win;
  const roundWins = isDuel ? m.myWins : m.roundWins;
  const roundLosses = isDuel ? m.enemyWins : m.roundLosses;
  const beforeUnlocked = new Set(Object.keys(progress.album).filter((id) => progress.album[id].used));

  progress.stats.matches += 1;
  if (win) progress.stats.wins += 1;
  if (!isDuel) {
    if (perfect) {
      progress.stats.perfects += 1;
      progress.stats.streak += 1;
      progress.stats.bestStreak = Math.max(progress.stats.bestStreak, progress.stats.streak);
    } else {
      progress.stats.streak = 0;
    }
  }
  progress.stats.roundsWon += roundWins;
  progress.stats.roundsLost += roundLosses;

  for (const player of m.myTeam.players) {
    const entry = progress.album[player.id] || { used: false, matches: 0, perfects: 0 };
    entry.used = true;
    entry.matches += 1;
    if (perfect) entry.perfects += 1;
    progress.album[player.id] = entry;
  }

  state.newUnlocks = m.myTeam.players.filter((p) => !beforeUnlocked.has(p.id)).map((p) => p.id);

  if (!isDuel && state.roll.mode === "daily") {
    const key = state.roll.date;
    const current = progress.daily[key];
    const better = !current
      || m.myWins > current.myWins
      || (m.myWins === current.myWins && perfect && !current.perfect);
    if (better) {
      progress.daily[key] = {
        myWins: m.myWins,
        enemyWins: m.enemyWins,
        roundWins: m.roundWins,
        roundLosses: m.roundLosses,
        perfect,
        squad: m.myTeam.players.map((p) => p.id)
      };
    }
  }

  const historyMode = state.matchContext === "race"
    ? "race"
    : state.matchContext === "cup"
      ? "cup"
      : isDuel ? "duel" : state.roll.mode;

  progress.history.unshift({
    date: Engine.todayKey(),
    mode: historyMode,
    eras: state.slots.slice(),
    scenario: state.roll.scenarioId,
    score: `${m.myWins}-${m.enemyWins}`,
    rounds: isDuel ? `${m.myWins}-${m.enemyWins}` : `${m.roundWins}-${m.roundLosses}`,
    perfect,
    enemies: isDuel ? [m.enemyTeam.name] : m.enemyTeams.map((t) => t.name),
    squad: m.myTeam.players.map((p) => p.id)
  });
  progress.history = progress.history.slice(0, 12);
  saveProgress();
  updateTopbar();

  if (state.onlineRoom && state.onlineRoom.kind === "multi") {
    if (state.matchContext === "race") postRaceResult(m);
    else if (state.matchContext === "cup") postCupResult(m);
  }

  renderResult();
  showScreen("result");
  const celebrate = isDuel ? (m.perfect && win) : perfect;
  if (celebrate) {
    sfx("perfect");
    spawnConfetti();
  }
  if (state.newUnlocks.length) setTimeout(() => sfx("unlock"), 600);
}

function raceResultBetter(next, prev) {
  if (!prev) return true;
  if (next.wins !== prev.wins) return next.wins > prev.wins;
  if (Boolean(next.perfect) !== Boolean(prev.perfect)) return Boolean(next.perfect);
  if (next.roundsWon !== prev.roundsWon) return next.roundsWon > prev.roundsWon;
  if (next.roundsLost !== prev.roundsLost) return next.roundsLost < prev.roundsLost;
  return false;
}

async function postRaceResult(m) {
  const session = state.onlineRoom;
  if (!session || session.kind !== "multi" || state.roomResultPosted) return;
  state.roomResultPosted = true;
  const previous = session.member ? session.member.result : null;
  const candidate = {
    wins: m.myWins,
    losses: m.enemyWins,
    roundsWon: m.roundWins,
    roundsLost: m.roundLosses,
    perfect: Boolean(m.perfect),
    squad: m.myTeam.players.map((player) => player.id),
    at: Date.now()
  };
  if (!raceResultBetter(candidate, previous)) {
    state.roomResultPosted = false;
    return;
  }

  try {
    const updated = await Rooms.saveMemberResult(session.room.id, session.member.token, candidate);
    if (state.onlineRoom !== session) return;
    if (updated) {
      session.member = { ...session.member, ...updated, picks: memberPicks(session.member) };
      session.members = session.members.map((member) =>
        member.token === updated.token ? { ...member, ...updated, picks: memberPicks(member) } : member);
    }
  } catch (err) {
    state.roomResultPosted = false;
    toast("Não consegui salvar sua campanha na sala.");
  }
}

async function postCupResult(m) {
  const session = state.onlineRoom;
  if (!session || session.kind !== "multi" || state.roomResultPosted) return;
  const matchId = state.cupMatchId;
  if (!matchId) return;
  state.roomResultPosted = true;
  const mySeat = myRoomSeat();

  try {
    const latest = await Rooms.fetchRoom(session.room.code);
    if (state.onlineRoom !== session) return;
    const bracket = latest && latest.bracket ? latest.bracket : session.room.bracket;
    const found = Bracket.findMatch(bracket, matchId);
    if (!found) return;
    const match = found.match;
    if (match.winner != null) return;
    if (mySeat !== match.a && mySeat !== match.b) return;

    const winnerSeat = m.win ? mySeat : (mySeat === match.a ? match.b : match.a);
    const score = mySeat === match.a
      ? `${m.myWins}-${m.enemyWins}`
      : `${m.enemyWins}-${m.myWins}`;
    const updated = Bracket.applyResult(bracket, matchId, winnerSeat, score);
    if (!updated) return;
    const status = updated.champion != null ? "finished" : "running";
    const room = await Rooms.saveBracket(session.room.id, updated, status);
    if (state.onlineRoom === session && room) {
      session.room = room;
    }
  } catch (err) {
    state.roomResultPosted = false;
    toast("Não consegui enviar o resultado do torneio.");
  }
}

function findMatchPlayer(id) {
  if (!state.match) return null;
  const mine = state.match.myTeam.players.find((p) => p.uid === id || p.id === id);
  if (mine) return mine;
  const teams = state.match.enemyTeams || (state.match.enemyTeam ? [state.match.enemyTeam] : []);
  for (const team of teams) {
    const found = team.players.find((p) => p.uid === id || p.id === id);
    if (found) return found;
  }
  return null;
}

function statsTableHTML(stats, mvpId) {
  const rows = stats.slice().sort((a, b) => b.rating - a.rating || b.kills - a.kills);
  return `
    <div class="table-scroll">
      <table class="stats-table">
        <thead><tr><th>Player</th><th>K</th><th>D</th><th>A</th><th>CL</th><th>MVP</th><th>Rating</th></tr></thead>
        <tbody>
          ${rows.map((s) => `
            <tr class="${s.id === mvpId ? "mvp" : ""}">
              <td>${esc(s.nick)}<span class="role-mini">${esc(s.role)}</span>${s.id === mvpId ? '<span class="tag-mvp">MVP</span>' : ""}</td>
              <td>${s.kills}</td><td>${s.deaths}</td><td>${s.assists}</td><td>${s.clutches}</td><td>${s.mvps}</td>
              <td class="${s.rating >= 1.15 ? "rating-hi" : s.rating < 0.85 ? "rating-lo" : ""}">${s.rating.toFixed(2)}</td>
            </tr>`).join("")}
        </tbody>
      </table>
    </div>`;
}

function awardHTML(label, player, sub, fallback = "—") {
  if (!player) {
    return `<div class="award"><span class="aw-av" style="--hue:200">?</span><div><small>${label}</small><b>${fallback}</b><span>sem destaque</span></div></div>`;
  }
  return `
    <div class="award">
      <span class="aw-av" style="--hue:${hueOf(player.id)}">${esc(initialsOf(player.nick))}</span>
      <div><small>${label}</small><b>${esc(player.nick)}</b><span>${sub}</span></div>
    </div>`;
}

function confrontationRowHTML(conf) {
  const won = conf.win;
  const team = conf.enemyTeam;
  const eras = (team.eras || team.players.map((p) => p.eras[0]))
    .map((id) => Engine.getEra(id)).filter(Boolean);
  return `
    <div class="confronto-row ${won ? "win" : "loss"}">
      <span class="cf-n">${String(conf.n).padStart(2, "0")}</span>
      <div class="cf-main">
        <b>${esc(team.name)}</b>
        <div class="cf-eras">${eras.map((era) => `<i style="--era:${era.color}">${esc(era.name)}</i>`).join("")}</div>
      </div>
      <span class="cf-score">${conf.myWins}–${conf.enemyWins}</span>
      <span class="cf-tag">${won ? "V" : "D"}</span>
    </div>`;
}

function renderResult() {
  if (state.match && state.match.duel) { renderDuelResult(); return; }
  const el = $("#screen-result");
  const m = state.match;
  if (!el || !m) return;
  const myEras = [...new Set(state.slots.map((id) => Engine.getEra(id)).filter(Boolean))];
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const myStats = m.stats.filter((s) => s.side === "my");
  const enemyStats = m.stats.filter((s) => s.side === "enemy");
  const bestMine = myStats
    .slice()
    .sort((a, b) => b.rating - a.rating || b.kills - a.kills)
    .find((s) => s.id !== m.mvp.id) || myStats.slice().sort((a, b) => b.rating - a.rating)[0];
  const clutchKing = m.stats.slice().sort((a, b) => b.clutches - a.clutches || b.kills - a.kills)[0];
  const mvpPlayer = findMatchPlayer(m.mvp.id);
  const bestPlayer = bestMine ? findMatchPlayer(bestMine.id) : null;
  const clutchPlayer = clutchKing && clutchKing.clutches > 0 ? findMatchPlayer(clutchKing.id) : null;
  const topEnemies = enemyStats.slice().sort((a, b) => b.rating - a.rating || b.kills - a.kills).slice(0, 5);
  const stateClass = m.perfect ? "perfect" : m.win ? "win" : "loss";
  const isRaceRoom = Boolean(state.onlineRoom && state.onlineRoom.kind === "multi" && state.onlineRoom.format === "race");
  const roomCode = state.onlineRoom ? state.onlineRoom.room.code : "";
  const title = m.perfect ? "Gauntlet perfeito" : m.win ? "Série vencida no late game" : "O server levou";
  const sub = m.perfect
    ? "Sete confrontos vencidos, com rounds de sobra. Ninguém passou."
    : m.win
      ? "Série vencida. O 7–0 ficou na mesa."
      : "Não foi dessa vez. Reorganiza o squad e volta pro late game.";

  const newChips = m.myTeam.players.map((p) => {
    const isNew = state.newUnlocks.includes(p.id);
    if (isNew) {
      return `<span class="unlock-chip new">★ Novo sticker${m.perfect ? " dourado" : ""}: ${esc(p.nick)}</span>`;
    }
    if (m.perfect) {
      return `<span class="unlock-chip">★ Dourado: ${esc(p.nick)}</span>`;
    }
    return "";
  }).join("");

  el.innerHTML = `
    <div class="wrap result">
      <div class="result-kicker"><span class="eyebrow"><span class="dot"></span>${isRaceRoom ? `Corrida da sala ${esc(roomCode)}` : state.roll.mode === "daily" ? "Desafio diário" : "Modo livre"} · ${Engine.formatDate(Engine.todayKey())}</span></div>
      <div class="result-score ${stateClass}"><span>${m.myWins}</span><span class="dash">–</span><span>${m.enemyWins}</span></div>
      <h2 class="result-title">${title}</h2>
      <p class="result-sub">${sub}</p>
      ${m.perfect ? '<div class="perfect-stamp">7–0 · perfect run</div>' : ""}

      <div class="result-badges">
        ${myEras.map((era) => `<span class="result-badge">◆ ${esc(era.name)}</span>`).join("")}
        <span class="result-badge">▣ ${esc(scenario.name)}</span>
        <span class="result-badge">${esc(scenario.mode)}</span>
        <span class="result-badge ${m.perfect ? "gold" : m.win ? "lime" : ""}">${m.win ? "vitória" : "derrota"} · ${m.myWins}/${CONFRONTATIONS} confrontos</span>
        <span class="result-badge">${m.roundWins}–${m.roundLosses} rounds</span>
      </div>

      ${newChips ? `<div class="unlock-row">${newChips}</div>` : ""}

      <div class="award-row">
        ${awardHTML("MVP do gauntlet", mvpPlayer, `${m.mvp.kills} kills · rating ${m.stats.find((s) => s.id === m.mvp.id).rating.toFixed(2)}`)}
        ${awardHTML("Seu destaque", bestPlayer, bestMine ? `${bestMine.kills} kills · ${bestMine.rating.toFixed(2)} rating` : "", "Sem stats")}
        ${awardHTML("Maior clutch", clutchPlayer, clutchPlayer ? `${clutchKing.clutches} clutch${clutchKing.clutches > 1 ? "es" : ""} no gauntlet` : "", "Nenhum clutch")}
      </div>

      <section class="confronto-panel">
        <div class="result-panel-head"><span>Os 7 confrontos</span><b>${m.myWins} vitórias</b></div>
        <div class="confronto-list">${m.confrontations.map(confrontationRowHTML).join("")}</div>
      </section>

      <div class="result-grid">
        <section class="result-panel">
          <div class="result-panel-head"><span>Sua squad</span><b>${m.myWins}/${CONFRONTATIONS} confrontos</b></div>
          ${statsTableHTML(myStats, m.mvp.side === "my" ? m.mvp.id : null)}
        </section>
        <section class="result-panel enemy">
          <div class="result-panel-head"><span>Melhores adversários</span><b>${enemyStats.length} nomes</b></div>
          ${statsTableHTML(topEnemies, m.mvp.side === "enemy" ? m.mvp.id : null)}
        </section>
      </div>

      <div class="result-actions">
        ${isRaceRoom
          ? `<button class="btn btn-primary" data-action="room-back">Voltar à sala</button>
             <button class="btn btn-ghost" data-action="room-draft">Trocar o squad</button>
             <button class="btn btn-ghost" data-action="room-copy">Copiar código da sala</button>`
          : `<button class="btn btn-primary" data-action="replay">Revanche com esse roll</button>
             <button class="btn btn-ghost" data-action="copy-challenge">🔗 Desafiar amigo</button>
             <button class="btn btn-ghost" data-action="roll" data-mode="free">Novo roll</button>`}
        <button class="btn btn-ghost" data-action="share">Compartilhar</button>
        <button class="btn btn-ghost" data-action="album">Ver álbum</button>
      </div>
    </div>`;
}

function duelRoundHTML(round) {
  const won = round.winner === "my";
  return `
    <div class="duel-round ${won ? "win" : "loss"}">
      <span class="dr-n">R${String(round.n).padStart(2, "0")}</span>
      <div class="dr-main"><b>${won ? "Sua squad" : state.onlineRoom ? "Squad adversário" : "Squad desafiante"}</b><small>${esc(round.note)}</small></div>
      <span class="dr-tag">${won ? "V" : "D"}</span>
    </div>`;
}

function renderDuelResult() {
  const el = $("#screen-result");
  const m = state.match;
  if (!el || !m) return;
  const myEras = [...new Set(state.slots.map((id) => Engine.getEra(id)).filter(Boolean))];
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const myStats = m.stats.filter((s) => s.side === "my");
  const enemyStats = m.stats.filter((s) => s.side === "enemy");
  const bestMine = myStats
    .slice()
    .sort((a, b) => b.rating - a.rating || b.kills - a.kills)
    .find((s) => s.id !== m.mvp.id) || myStats.slice().sort((a, b) => b.rating - a.rating)[0];
  const clutchKing = m.stats.slice().sort((a, b) => b.clutches - a.clutches || b.kills - a.kills)[0];
  const mvpPlayer = findMatchPlayer(m.mvp.id);
  const bestPlayer = bestMine ? findMatchPlayer(bestMine.id) : null;
  const clutchPlayer = clutchKing && clutchKing.clutches > 0 ? findMatchPlayer(clutchKing.id) : null;
  const stateClass = m.perfect ? "perfect" : m.win ? "win" : "loss";
  const title = m.perfect ? "Duelo perfeito" : m.win ? "Duelo vencido" : "O duelo escapou";
  const isRoom = Boolean(state.onlineRoom);
  const isCup = Boolean(state.onlineRoom && state.matchContext === "cup");
  const sub = isCup
    ? m.win
      ? `Vitória por ${m.myWins}–${m.enemyWins}. Você avança no chaveamento da sala.`
      : `${m.enemyWins}–${m.myWins} para o adversário. Você está fora do torneio.`
    : m.perfect
      ? "4–0. Sem dar um round pro squad adversário."
      : m.win
        ? `Série fechada em ${m.myWins}–${m.enemyWins}. Bora revanche?`
        : `O squad adversário fechou em ${m.enemyWins}–${m.myWins}. Reorganiza e chama de volta.`;

  const newChips = m.myTeam.players.map((p) => {
    if (!state.newUnlocks.includes(p.id)) return "";
    return `<span class="unlock-chip new">★ Novo sticker: ${esc(p.nick)}</span>`;
  }).join("");

  el.innerHTML = `
    <div class="wrap result">
      <div class="result-kicker"><span class="eyebrow"><span class="dot"></span>${isCup ? `Torneio da sala ${esc(state.onlineRoom.room.code)}` : isRoom ? "Duelo PvP" : "Duelo PvP"} · ${Engine.formatDate(Engine.todayKey())}</span></div>
      <div class="result-score ${stateClass}"><span>${m.myWins}</span><span class="dash">–</span><span>${m.enemyWins}</span></div>
      <h2 class="result-title">${title}</h2>
      <p class="result-sub">${sub}</p>
      ${m.perfect ? '<div class="perfect-stamp">4–0 · clean sweep</div>' : ""}

      <div class="result-badges">
        ${myEras.map((era) => `<span class="result-badge">◆ ${esc(era.name)}</span>`).join("")}
        <span class="result-badge">▣ ${esc(scenario.name)}</span>
        <span class="result-badge">PvP · melhor de ${ROUNDS_PER_CONFRONTATION}</span>
        <span class="result-badge ${m.perfect ? "gold" : m.win ? "lime" : ""}">${m.win ? "vitória" : "derrota"} · ${m.myWins}–${m.enemyWins} rounds</span>
      </div>

      ${newChips ? `<div class="unlock-row">${newChips}</div>` : ""}

      <div class="award-row">
        ${awardHTML("MVP do duelo", mvpPlayer, `${m.mvp.kills} kills · rating ${m.stats.find((s) => s.id === m.mvp.id).rating.toFixed(2)}`)}
        ${awardHTML("Seu destaque", bestPlayer, bestMine ? `${bestMine.kills} kills · ${bestMine.rating.toFixed(2)} rating` : "", "Sem stats")}
        ${awardHTML("Maior clutch", clutchPlayer, clutchPlayer ? `${clutchKing.clutches} clutch${clutchKing.clutches > 1 ? "es" : ""} no duelo` : "", "Nenhum clutch")}
      </div>

      <section class="confronto-panel">
        <div class="result-panel-head"><span>Os rounds do duelo</span><b>${m.myWins}–${m.enemyWins}</b></div>
        <div class="duel-rounds">${m.rounds.map(duelRoundHTML).join("")}</div>
      </section>

      <div class="result-grid">
        <section class="result-panel">
          <div class="result-panel-head"><span>Sua squad</span><b>${m.myWins} rounds</b></div>
          ${statsTableHTML(myStats, m.mvp.side === "my" ? m.mvp.id : null)}
        </section>
        <section class="result-panel enemy">
          <div class="result-panel-head"><span>${isRoom ? "Squad adversário" : "Squad desafiante"}</span><b>${m.enemyWins} rounds</b></div>
          ${statsTableHTML(enemyStats, m.mvp.side === "enemy" ? m.mvp.id : null)}
        </section>
      </div>

      <div class="result-actions">
        ${isCup
          ? `<button class="btn btn-primary" data-action="room-back">Voltar ao chaveamento</button>
             <button class="btn btn-ghost" data-action="room-copy">Copiar código da sala</button>`
          : isRoom
            ? `<button class="btn btn-primary" data-action="back-draft">Voltar à sala</button>
               <button class="btn btn-ghost" data-action="room-copy">Copiar código da sala</button>`
            : `<button class="btn btn-primary" data-action="replay">Revanche no mesmo roll</button>
               <button class="btn btn-ghost" data-action="copy-challenge">🔗 Desafiar de volta</button>
               <button class="btn btn-ghost" data-action="roll" data-mode="free">Novo roll</button>`}
        <button class="btn btn-ghost" data-action="share">Compartilhar</button>
        <button class="btn btn-ghost" data-action="album">Ver álbum</button>
      </div>
    </div>`;
}

function shareResult() {
  const m = state.match;
  if (!m) return;
  const scenario = Engine.getScenario(state.roll.scenarioId);
  const squad = m.myTeam.players.map((p) => p.nick).join(", ");
  const eras = [...new Set(state.slots.map((id) => Engine.getEra(id)).filter(Boolean))]
    .map((era) => era.name).join(" · ");
  const text = m.duel
    ? [
        `3x0 · Contra Squad — ${COMMUNITY.name}`,
        `Duelo PvP vs ${m.enemyTeam.name} · melhor de ${ROUNDS_PER_CONFRONTATION}`,
        `Squad: ${squad}`,
        `${m.myWins}–${m.enemyWins} rounds`,
        `${eras} · ${scenario.name}`,
        "Bora revanche?"
      ].join("\n")
    : [
        `3x0 · Contra Squad — ${COMMUNITY.name}`,
        `Squad: ${squad}`,
        `${m.myWins}–${m.enemyWins}${m.perfect ? " PERFECT" : ""} em ${CONFRONTATIONS} confrontos`,
        `${m.roundWins}–${m.roundLosses} rounds no total`,
        `${eras} · ${scenario.name}`,
        "Bora tentar o 7–0?"
      ].join("\n");

  const done = () => toast("Resultado copiado. Cola no grupo.");
  copyText(text, done);
}

function fallbackCopy(text, done) {
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    document.body.removeChild(area);
    done();
  } catch (err) {
    toast("Não deu pra copiar. Tira print do resultado 😅");
  }
}

/* ---------------- ÁLBUM ---------------- */

function renderAlbum() {
  const el = $("#screen-album");
  if (!el) return;
  const total = PLAYERS.length;
  const unlocked = unlockedCount();
  const pct = Math.round((unlocked / total) * 100);
  const filters = [{ id: "all", name: "Todas" }, ...ERAS.map((era) => ({ id: era.id, name: era.name }))];

  const list = PLAYERS
    .filter((p) => state.albumFilter === "all" || p.eras.includes(state.albumFilter))
    .slice()
    .sort((a, b) => {
      const ua = isUnlocked(a.id) ? 1 : 0;
      const ub = isUnlocked(b.id) ? 1 : 0;
      if (ua !== ub) return ub - ua;
      return b.ovr - a.ovr;
    });

  const cards = list.map((p) => {
    const record = progress.album[p.id];
    return playerCardHTML(p, {
      locked: !isUnlocked(p.id),
      hideOvr: !isUnlocked(p.id),
      gold: Boolean(record && record.perfects > 0),
      action: "player"
    });
  }).join("");

  el.innerHTML = `
    <div class="wrap album">
      <div class="album-head">
        <div>
          <span class="eyebrow"><span class="dot"></span>Coleção da comunidade</span>
          <h2>Álbum de<br />stickers</h2>
          <p>Escalar um player revela o sticker. Fechar um 7–0 com ele deixa o sticker dourado. Simples assim.</p>
        </div>
        <div class="album-progress">
          <div class="big">${unlocked}<small>/ ${total}</small></div>
          <div class="progress"><i style="width:${pct}%"></i></div>
          <div class="progress-meta"><span>${pct}% completo</span><span>${Object.values(progress.album).filter((r) => r.perfects > 0).length} dourados</span></div>
        </div>
      </div>

      <div class="album-tabs" role="tablist" aria-label="Filtrar por era">
        ${filters.map((f) => `<button class="tab ${state.albumFilter === f.id ? "active" : ""}" data-action="album-filter" data-era="${f.id}">${esc(f.name)}</button>`).join("")}
      </div>

      <div class="album-grid">${cards}</div>

      <p class="album-note">
        <b>Dica:</b> stickers bloqueados mostram só a era e a função. A lore e os atributos aparecem depois da primeira partida com o player.
      </p>
    </div>`;
}

/* ---------------- MODAIS ---------------- */

function openModal(html) {
  const root = $("#modal-root");
  if (!root) return;
  root.innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  document.body.style.overflow = "hidden";
}

function closeModal() {
  const root = $("#modal-root");
  if (!root) return;
  root.innerHTML = "";
  document.body.style.overflow = "";
}

function openPlayerModal(id) {
  const player = Engine.getPlayer(id);
  if (!player) return;
  const unlocked = isUnlocked(id);
  const record = progress.album[id] || { matches: 0, perfects: 0 };

  if (!unlocked) {
    openModal(`
      <button class="modal-close" data-action="close-modal" aria-label="Fechar">✕</button>
      <h3>Sticker bloqueado</h3>
      <p class="modal-sub">${esc(player.eras.map((e) => (Engine.getEra(e) || {}).name).filter(Boolean).join(" · "))}</p>
      <div class="player-modal-top">
        <div class="player-modal-av" style="--hue:${hueOf(player.id)}"><span>?</span></div>
        <div class="pm-meta">
          <h3>???</h3>
          <div class="pm-tags">
            <span class="pm-tag">${esc(player.role)}</span>
            <span class="pm-tag">overall ???</span>
          </div>
        </div>
      </div>
      <p class="pm-lore">Ainda não revelado. Jogue uma partida com esse player para colocar o sticker no álbum — e tente o 7–0 para deixar ele dourado.</p>
      <div class="pm-foot"><span>sticker bloqueado</span><span>${esc(player.eras.map((e) => (Engine.getEra(e) || {}).years).filter(Boolean).join(" · "))}</span></div>
    `);
    return;
  }

  const attrs = Engine.getAttrs(player);
  const rarity = Engine.rarity(player.ovr);
  const attrRows = ["aim", "gamesense", "clutch", "utility", "aggression"].map((key) => {
    const labels = { aim: "Mira", gamesense: "Game sense", clutch: "Clutch", utility: "Utility", aggression: "Agressão" };
    return `
      <div class="attr-row">
        <span>${labels[key]}</span>
        <div class="bar"><i style="width:${attrs[key]}%"></i></div>
        <b>${attrs[key]}</b>
      </div>`;
  }).join("");

  openModal(`
    <button class="modal-close" data-action="close-modal" aria-label="Fechar">✕</button>
    <div class="player-modal-top">
      <div class="player-modal-av" style="--hue:${hueOf(player.id)}"><span>${esc(initialsOf(player.nick))}</span></div>
      <div class="pm-meta">
        <h3>${esc(player.nick)}</h3>
        <p class="modal-sub">${esc(player.eras.map((e) => (Engine.getEra(e) || {}).name).filter(Boolean).join(" · "))}</p>
        <div class="pm-tags">
          <span class="pm-tag" style="color:${roleOf(player.role).color}">${esc(player.role)}</span>
          <span class="pm-tag">${player.ovr} OVR</span>
          <span class="pm-tag">${rarity.label}</span>
          ${(player.traits || []).map((t) => `<span class="pm-tag">${esc(t)}</span>`).join("")}
        </div>
      </div>
    </div>
    ${player.quote ? `<p class="pm-quote">“${esc(player.quote)}”</p>` : ""}
    <p class="pm-lore">${esc(player.lore || "")}</p>
    <div class="pm-attrs">${attrRows}</div>
    <div class="pm-foot">
      <span>${record.matches} partida${record.matches === 1 ? "" : "s"} · ${record.perfects} perfect${record.perfects === 1 ? "" : "s"}</span>
      <span>${record.perfects > 0 ? "★ sticker dourado" : "sticker revelado"}</span>
    </div>
  `);
}

function openSettingsModal() {
  openModal(`
    <button class="modal-close" data-action="close-modal" aria-label="Fechar">✕</button>
    <h3>Ajustes</h3>
    <p class="modal-sub">Tudo fica salvo neste navegador. Sem login, sem servidor.</p>

    <div class="settings-row">
      <div><b>Som</b><small>Cliques, kills e round win.</small></div>
      <button class="switch ${progress.settings.sound ? "on" : ""}" data-action="toggle-sound" aria-label="Ligar/desligar som" aria-pressed="${progress.settings.sound}"></button>
    </div>

    <div class="settings-row">
      <div><b>Progresso</b><small>${progress.stats.matches} partidas · ${progress.stats.perfects} perfect runs · ${unlockedCount()}/${PLAYERS.length} stickers</small></div>
      <button class="btn btn-ghost btn-sm" data-action="reset-progress">Resetar</button>
    </div>

    <div style="margin-top:18px">
      <span class="eyebrow">Personalizar</span>
      <p class="modal-sub" style="margin-top:8px">Troque o elenco, a comunidade e as eras em <code>js/data.js</code>. Depois só recarregar a página.</p>
      <pre class="settings-code">COMMUNITY.name = <b>"PPG"</b>

PLAYERS.push({
  id: <b>"novo-player"</b>,
  nick: <b>"Novo Player"</b>,
  role: <b>"Flex"</b>,        <span style="color:#6f7684">// Entry, AWP, IGL, Suporte, Flex</span>
  ovr: <b>84</b>,
  eras: [<b>"prime"</b>],
  lore: <b>"A história dele na comunidade."</b>
});</pre>
    </div>
  `);
}

function toggleSound() {
  progress.settings.sound = !progress.settings.sound;
  saveProgress();
  const sw = $(".switch");
  if (sw) {
    sw.classList.toggle("on", progress.settings.sound);
    sw.setAttribute("aria-pressed", String(progress.settings.sound));
  }
  if (progress.settings.sound) sfx("unlock");
}

function resetProgress() {
  if (!window.confirm("Resetar TODO o progresso? Álbum, perfect runs e histórico serão apagados.")) return;
  const sound = progress.settings.sound;
  progress.album = {};
  progress.stats = defaultProgress().stats;
  progress.daily = {};
  progress.history = [];
  progress.settings = { sound };
  saveProgress();
  state.albumFilter = "all";
  closeModal();
  updateTopbar();
  renderHome();
  showScreen("home");
  toast("Progresso resetado. Bora reconstruir o álbum.");
}

/* ---------------- COMO JOGAR ---------------- */

function renderHow() {
  const el = $("#screen-how");
  if (!el) return;
  el.innerHTML = `
    <div class="wrap how">
      <div class="how-head">
        <span class="eyebrow"><span class="dot"></span>Manual do late game</span>
        <h2>5 jogadores.<br />7 confrontos.<br />0 desculpas.</h2>
        <p>O 3x0 é um jogo de draft da história da comunidade. O sorteio é vaga por vaga: cada uma revela a própria era, e você escolhe um player dela antes de partir para a próxima. Depois vêm sete confrontos contra sete squads sorteados. Cada confronto é <b>melhor de 7 rounds</b>: ganhar 4 rounds leva o confronto, ganhar 4 confrontos leva o gauntlet. Ganhar os 7 é <b>perfect</b>.</p>
      </div>

      <div class="steps">
        <article class="step"><span class="step-icon">🎲</span><span class="step-n">01</span><h3>Role os dados</h3><p>O sorteio revela uma era por vaga, uma de cada vez, e define o cenário de jogo. No desafio diário, esse roll é o mesmo pra todo mundo.</p></article>
        <article class="step"><span class="step-icon">🧩</span><span class="step-n">02</span><h3>Escale 5 nomes</h3><p>Cada vaga só aceita players da era sorteada pra ela. Overall importa, mas função e química decidem.</p></article>
        <article class="step"><span class="step-icon">⚔️</span><span class="step-n">03</span><h3>Enfrente sete squads</h3><p>Cada confronto traz um squad sorteado e é melhor de 7 rounds. Kill feed, clutch e ace em cada round.</p></article>
        <article class="step"><span class="step-icon">★</span><span class="step-n">04</span><h3>Feche o 7–0</h3><p>Vencer os sete confrontos deixa os stickers dos cinco dourados no álbum. É o seu perfect run.</p></article>
      </div>

      <div class="how-grid">
        <article class="how-card">
          <h3>Funções</h3>
          <p>Cada squad ganha química por cobrir funções diferentes. Duas peças da mesma função já custam pontos.</p>
          <div class="role-list">
            ${Object.entries(ROLES).map(([key, role]) => `
              <div class="role-row" style="--role:${role.color}">
                <span class="dot"></span><b>${esc(key)}</b><span>${esc(role.desc)}</span>
              </div>`).join("")}
          </div>
        </article>

        <article class="how-card">
          <h3>Química &amp; poder</h3>
          <ul>
            <li><b>Poder</b> = média dos overalls (com ajuste do cenário) + química.</li>
            <li><b>IGL</b> dá +3, <b>AWP</b> +2, <b>Suporte</b> +2, alguém pra abrir +1.</li>
            <li>Quatro ou mais funções diferentes rendem +3; três rendem +2. Time sem variação, −3.</li>
            <li>Duplas históricas ganham bônus de química. Certas duplas se odeiam e perdem pontos.</li>
          </ul>
        </article>

        <article class="how-card">
          <h3>O gauntlet</h3>
          <p>Os sete adversários também são sorteados: cada squad tem 5 vagas com era e player próprios, sem repetir ninguém do seu squad nem dos outros times. Todas as eras entram no sorteio.</p>
          <p style="margin-top:8px">Cada confronto é melhor de 7 rounds: o primeiro a chegar a 4 leva. O placar grande conta confrontos; o placar de rounds aparece embaixo.</p>
          <p style="margin-top:8px">O mesmo squad contra o mesmo roll sempre gera o mesmo resultado. É draft, não rolagem infinita: troque as peças, não a sorte.</p>
        </article>

        <article class="how-card">
          <h3>Desafio diário</h3>
          <p>Todo dia a comunidade recebe o mesmo sorteio de eras por vaga e o mesmo cenário. Compare o placar com o grupo: 7–0 nos sete confrontos vale mais que qualquer print de kill.</p>
          <p style="margin-top:8px">Seu melhor resultado do dia fica salvo no card da home.</p>
        </article>

        <article class="how-card">
          <h3>Salas PvP por código</h3>
          <p>Escolha o formato na criação: <b>duelo 1v1</b>, <b>corrida no mesmo gauntlet</b> ou <b>torneio mata-mata</b> (2 a 8 jogadores). Cada jogador recebe um roll aleatório, com as próprias eras por vaga, e drafta no mesmo cenário.</p>
          <p style="margin-top:8px">No duelo, os dois 5x5 se enfrentam em melhor de ${ROUNDS_PER_CONFRONTATION} rounds. Na corrida, todos encaram os mesmos ${CONFRONTATIONS} squads e o ranking soma vitórias, perfects e rounds. No torneio, o host gera uma chave com byes quando necessário até sair o campeão.</p>
          <p style="margin-top:8px">As salas usam um projeto Supabase gratuito. Sem configurar, o jogo solo e o desafio por link seguem normais.</p>
        </article>
      </div>

      <div class="how-card" style="margin-bottom:14px">
        <h3>Perguntas rápidas</h3>
        <div class="faq">
          <details><summary>Como conta o placar?</summary><p>São 7 confrontos em melhor de 7 rounds. O placar grande conta confrontos vencidos; cada round aparece no feed e no resultado. Perfect é vencer os 7 confrontos.</p></details>
          <details><summary>Como funcionam as salas por código?</summary><p>Quem cria a sala escolhe o formato e manda o código de 6 caracteres. Cada jogador recebe um roll aleatório, com as próprias eras por vaga, e drafta ao vivo no mesmo cenário. No duelo, é squad vs squad em melhor de ${ROUNDS_PER_CONFRONTATION} rounds. Na corrida, todos enfrentam os mesmos ${CONFRONTATIONS} squads e o ranking soma vitórias, perfects e rounds. No torneio, a chave é eliminatória, com byes quando o número de jogadores não é potência de 2. As salas usam um projeto Supabase gratuito configurado em <code>js/config.js</code>.</p></details>
          <details><summary>Como funciona o PvP por link?</summary><p>Quem cria o desafio monta o squad e gera um link com o roll + o squad dele. Quem recebe abre o link, joga o mesmo sorteio e duela em melhor de ${ROUNDS_PER_CONFRONTATION} rounds. O resultado fica no navegador de cada um.</p></details>
          <details><summary>Preciso criar conta?</summary><p>Não. O progresso fica no localStorage do seu navegador. Trocou de navegador ou limpou cache, começa do zero.</p></details>
          <details><summary>Posso usar players de outra era?</summary><p>Não. Cada vaga sorteia uma era e só mostra o arquivo dela. A graça é montar com quem realmente estava lá.</p></details>
          <details><summary>Como personalizo a comunidade?</summary><p>Abra <code>js/data.js</code> no VS Code. Troque <code>COMMUNITY.name</code>, os players, as eras e as duplas. O resto se ajusta sozinho.</p></details>
          <details><summary>Como publico isso?</summary><p>Arraste a pasta pra Netlify Drop, suba no GitHub Pages ou rode com a extensão Live Server no VS Code. É um site estático, sem build.</p></details>
        </div>
      </div>

      <div class="vs-actions" style="margin-top:24px">
        <button class="btn btn-primary btn-lg" data-action="roll" data-mode="free">🎲 Rolar os dados</button>
        <button class="btn btn-ghost btn-lg" data-action="album">Ver álbum</button>
      </div>
    </div>`;
}

/* ---------------- efeitos ---------------- */

function spawnConfetti() {
  const root = $("#confetti");
  if (!root) return;
  const colors = ["#D8FF3E", "#FF3E7F", "#8B5CF6", "#FFFFFF", "#FFC93C"];
  root.innerHTML = "";
  for (let i = 0; i < 80; i++) {
    const piece = document.createElement("i");
    piece.style.left = Math.random() * 100 + "%";
    piece.style.background = colors[i % colors.length];
    piece.style.width = 5 + Math.random() * 8 + "px";
    piece.style.height = 8 + Math.random() * 10 + "px";
    piece.style.setProperty("--x", (Math.random() * 2 - 1) * 180 + "px");
    piece.style.setProperty("--r", Math.random() * 900 + "deg");
    piece.style.animationDelay = Math.random() * 0.35 + "s";
    root.appendChild(piece);
  }
  setTimeout(() => { root.innerHTML = ""; }, 3600);
}

/* ---------------- ações ---------------- */

function selectSlot(index) {
  if (!state.roll) return;
  if (index < 0 || index >= state.picked.length) return;
  if (!state.slots[index]) {
    rollSlotEra(index);
    return;
  }
  state.activeSlot = index;
  sfx("click");
  renderDraft();
}

async function clearSlot(index) {
  if (!state.roll) return;
  if (index < 0 || index >= state.picked.length) return;
  const session = state.onlineRoom;
  if (session && session.kind === "duel" && roomBothFull()) {
    toast("Os dois squads estão completos. Volte ao duelo.");
    return;
  }
  if (session && session.kind === "multi") {
    if (isCupAndRoomStarted()) {
      toast("O torneio já começou. Seu squad está travado.");
      return;
    }
    state.roomBusy = true;
    state.picked[index] = null;
    state.activeSlot = index;
    state.enemyTeams = [];
    sfx("click");
    renderDraft();
    try {
      await Rooms.saveMemberPicks(session.room.id, session.member.token, state.picked);
    } catch (err) {
      toast(err.message || "Não consegui remover o pick.");
    } finally {
      if (state.onlineRoom === session) {
        state.roomBusy = false;
        await syncRoomState({ force: true });
      }
    }
    return;
  }
  if (session) {
    state.roomBusy = true;
    state.picked[index] = null;
    state.activeSlot = index;
    state.enemyTeams = [];
    sfx("click");
    renderDraft();
    try {
      await Rooms.releasePick(session.room.id, session.side, index);
    } catch (err) {
      toast(err.message || "Não consegui remover o pick.");
    } finally {
      if (state.onlineRoom === session) {
        state.roomBusy = false;
        await syncRoomState({ force: true });
      }
    }
    return;
  }
  state.picked[index] = null;
  state.activeSlot = index;
  state.enemyTeams = [];
  sfx("click");
  renderDraft();
}

async function clearSquad() {
  const session = state.onlineRoom;
  if (session && session.kind === "multi") {
    if (isCupAndRoomStarted()) {
      toast("O torneio já começou. Seu squad está travado.");
      return;
    }
    state.roomBusy = true;
    state.picked = Array(SQUAD_SIZE).fill(null);
    state.activeSlot = 0;
    state.enemyTeams = [];
    renderDraft();
    sfx("click");
    try {
      await Rooms.saveMemberPicks(session.room.id, session.member.token, state.picked);
    } catch (err) {
      toast(err.message || "Não consegui limpar o squad.");
    } finally {
      if (state.onlineRoom === session) {
        state.roomBusy = false;
        await syncRoomState({ force: true });
      }
    }
    return;
  }
  if (session) {
    if (roomBothFull()) {
      toast("Os dois squads estão completos. Volte ao duelo.");
      return;
    }
    state.roomBusy = true;
    state.picked = Array(SQUAD_SIZE).fill(null);
    state.activeSlot = 0;
    state.enemyTeams = [];
    renderDraft();
    sfx("click");
    try {
      await Rooms.releaseSide(session.room.id, session.side);
    } catch (err) {
      toast(err.message || "Não consegui limpar o squad.");
    } finally {
      if (state.onlineRoom === session) {
        state.roomBusy = false;
        await syncRoomState({ force: true });
      }
    }
    return;
  }
  state.picked = Array(SQUAD_SIZE).fill(null);
  state.activeSlot = 0;
  state.enemyTeams = [];
  renderDraft();
  sfx("click");
}

async function pickForActive(playerId) {
  if (!state.roll) return;
  const player = Engine.getPlayer(playerId);
  if (!player) return;
  const active = clamp(state.activeSlot, 0, SQUAD_SIZE - 1);
  const session = state.onlineRoom;

  if (session && session.kind === "duel" && roomBothFull()) {
    toast("Os dois squads estão completos. Volte ao duelo.");
    return;
  }
  if (session && session.kind === "multi" && isCupAndRoomStarted()) {
    toast("O torneio já começou. Seu squad está travado.");
    return;
  }
  if (!session && state.challenge && state.challenge.enemyTeam.players.some((p) => p.id === playerId)) {
    toast(`${player.nick} já está no squad desafiante. Escolha outro.`);
    return;
  }

  const isSame = state.picked[active] === playerId;
  if (!isSame) {
    const otherSlot = state.picked.findIndex((id, index) => id === playerId && index !== active);
    if (otherSlot >= 0) {
      toast(`${player.nick} já está na vaga ${otherSlot + 1}. Remova de lá primeiro.`);
      return;
    }

    const era = slotEra(active);
    if (era && !player.eras.includes(era.id)) {
      toast(`${player.nick} não jogou na era ${era.name}.`);
      return;
    }
  }

  state.picked[active] = isSame ? null : playerId;
  state.activeSlot = isSame ? active : nextEmptySlot(active);
  state.enemyTeams = [];
  sfx("click");
  renderDraft();

  if (!session) return;

  state.roomBusy = true;
  try {
    if (session.kind === "multi") {
      await Rooms.saveMemberPicks(session.room.id, session.member.token, state.picked);
    } else if (isSame) {
      await Rooms.releasePick(session.room.id, session.side, active);
    } else {
      await Rooms.setPick(session.room.id, session.side, active, playerId);
    }
  } catch (err) {
    toast(err.message || "Não consegui salvar o pick.");
  } finally {
    if (state.onlineRoom === session) {
      state.roomBusy = false;
      await syncRoomState({ force: true });
    }
  }
}

function setSpeed(speed) {
  state.speed = speed;
  $$(".speed-btn").forEach((btn) => btn.classList.toggle("active", Number(btn.dataset.speed) === speed));
  sfx("click");
}

function skipMatch() {
  if (!state.match || state.finished) return;
  state.runToken += 1;
  finishMatch();
}

function replay() {
  if (!state.roll) return;
  if (isMultiRoom()) {
    state.match = null;
    state.finished = false;
    state.running = false;
    state.newUnlocks = [];
    state.pendingCupMatchId = null;
    state.cupMatchId = null;
    renderRoom();
    return;
  }
  if (state.onlineRoom) {
    state.match = null;
    state.finished = false;
    state.running = false;
    state.newUnlocks = [];
    renderDraft();
    showScreen("draft");
    return;
  }
  state.picked = Array(SQUAD_SIZE).fill(null);
  state.activeSlot = 0;
  state.enemyTeams = [];
  state.match = null;
  state.finished = false;
  state.newUnlocks = [];
  renderDraft();
  showScreen("draft");
}

function init() {
  const footer = $("#footer-community");
  if (footer) footer.textContent = COMMUNITY.name;
  updateTopbar();
  const challenge = readChallengeFromUrl();
  if (challenge && challenge.error) {
    clearChallengeParam();
    renderHome();
    showScreen("home");
    toast(challenge.error);
    return;
  }
  if (challenge) {
    startChallenge(challenge);
    return;
  }
  renderHome();
  showScreen("home");
}

document.addEventListener("click", (event) => {
  if (event.target.classList && event.target.classList.contains("modal-backdrop")) {
    closeModal();
    return;
  }
  const el = event.target.closest("[data-action]");
  if (!el) return;
  const action = el.dataset.action;

  switch (action) {
    case "home":
      if (state.onlineRoom) leaveRoom({ silent: true });
      if (state.challenge) {
        state.challenge = null;
        clearChallengeParam();
      }
      renderHome();
      showScreen("home");
      sfx("click");
      break;
    case "room-create":
      openRoomCreateModal();
      break;
    case "room-format":
      selectRoomFormatUI(el.dataset.format || "duel");
      sfx("click");
      break;
    case "room-create-submit":
      createRoomFromModal();
      break;
    case "room-join":
      openRoomJoinModal();
      break;
    case "room-resume":
      joinRoomFlow(Rooms.lastCode());
      break;
    case "room-join-submit":
      joinRoomFromModal();
      break;
    case "room-copy":
      copyRoomCode();
      break;
    case "room-leave":
      leaveRoom({ goHome: true });
      sfx("click");
      break;
    case "room-back":
      if (isMultiRoom()) {
        renderRoom();
        sfx("click");
      }
      break;
    case "room-draft":
      if (isMultiRoom()) {
        renderDraft();
        showScreen("draft");
        sfx("click");
      }
      break;
    case "room-race-play":
      playRaceFromRoom();
      break;
    case "room-cup-start":
      startCupBracket();
      break;
    case "room-cup-play":
      playCupFromRoom(el.dataset.match);
      break;
    case "album":
      renderAlbum();
      showScreen("album");
      sfx("click");
      break;
    case "how":
      renderHow();
      showScreen("how");
      sfx("click");
      break;
    case "settings":
      openSettingsModal();
      sfx("click");
      break;
    case "roll":
      startRoll(el.dataset.mode || "free");
      break;
    case "reroll":
      startRoll(state.roll ? state.roll.mode : "free");
      break;
    case "pick":
      pickForActive(el.dataset.id);
      break;
    case "select-slot":
      selectSlot(Number(el.dataset.slot));
      break;
    case "roll-slot":
      rollSlotEra(Number(el.dataset.slot));
      break;
    case "clear-slot":
      clearSlot(Number(el.dataset.slot));
      break;
    case "clear-squad":
      clearSquad();
      break;
    case "to-versus":
      if (filledCount() === SQUAD_SIZE) { renderVs(); sfx("click"); }
      break;
    case "back-draft":
      if (isMultiRoom()) {
        renderRoom();
        sfx("click");
      } else {
        renderDraft();
        showScreen("draft");
      }
      break;
    case "start-match":
      sfx("click");
      startMatch();
      break;
    case "speed":
      setSpeed(Number(el.dataset.speed));
      break;
    case "skip":
      skipMatch();
      break;
    case "replay":
      replay();
      break;
    case "share":
      shareResult();
      break;
    case "copy-challenge":
      copyChallenge();
      break;
    case "copy-url": {
      const input = $("#challenge-url");
      if (input) {
        input.focus();
        input.select();
        copyText(input.value, () => toast("Link copiado."));
      }
      break;
    }
    case "pvp-help":
      openModal(`
        <button class="modal-close" data-action="close-modal" aria-label="Fechar">✕</button>
        <h3>Salas PvP por código</h3>
        <p class="modal-sub">Três formatos, cada jogador com o próprio roll e o próprio 5x5. Sem cadastro.</p>
        <ol class="challenge-steps">
          <li><b>Duelo 1v1:</b> dois jogadores, melhor de ${ROUNDS_PER_CONFRONTATION} rounds, squad vs squad.</li>
          <li><b>Corrida no gauntlet:</b> até 8 jogadores encaram exatamente os mesmos ${CONFRONTATIONS} squads. O ranking soma vitórias; perfect e rounds desempatam.</li>
          <li><b>Torneio mata-mata:</b> até 8 jogadores draftam e entram numa chave eliminatória com byes quando necessário, até sair o campeão.</li>
          <li><b>Como entrar:</b> o host cria a sala e manda o código de 6 caracteres. Cada um coloca o apelido, recebe o próprio roll e drafta no mesmo cenário.</li>
        </ol>
        <p class="modal-sub">As salas usam um projeto Supabase gratuito configurado em <b>js/config.js</b>. O jogo solo e o desafio por link continuam funcionando sem ele.</p>
        <div class="modal-actions">
          <button class="btn btn-primary" data-action="room-create">Criar sala</button>
          <button class="btn btn-ghost" data-action="room-join">Entrar com código</button>
          <button class="btn btn-ghost" data-action="close-modal">Fechar</button>
        </div>
      `);
      sfx("click");
      break;
    case "player":
      openPlayerModal(el.dataset.id);
      break;
    case "album-filter":
      state.albumFilter = el.dataset.era || "all";
      renderAlbum();
      sfx("click");
      break;
    case "close-modal":
      closeModal();
      break;
    case "toggle-sound":
      toggleSound();
      break;
    case "reset-progress":
      resetProgress();
      break;
    default:
      break;
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeModal();
  const slot = event.target.closest && event.target.closest(".roll-slot[data-action='select-slot']");
  if (slot && event.target === slot && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    selectSlot(Number(slot.dataset.slot));
  }
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.onlineRoom) syncRoomState({ force: true });
});

// Atalhos de debug no console (não afetam o jogo).
window.__3x0 = {
  Engine, Bracket, Rooms, state, progress, finishMatch,
  createChallengeUrl, readChallengeFromUrl, startChallenge,
  syncRoomState, renderRoom, renderDraft, startCupBracket, startMatch, skipMatch
};

init();
