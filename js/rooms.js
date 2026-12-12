/* ============================================================
   3x0 · CONTRA SQUAD — SALAS POR CÓDIGO (SUPABASE REST)
   Sem SDK: usa o PostgREST público do Supabase com fetch.
   Tabelas: contra_rooms, contra_room_picks e contra_room_members.
   ============================================================ */

var Rooms = (function () {
  const CONFIG = window.CONTRA_CONFIG || {};
  const TOKEN_KEY = "3x0.room.token";
  const ROOM_KEY = "3x0.room.code";
  const NICK_KEY = "3x0.nickname";
  const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const TABLES = {
    rooms: "contra_rooms",
    picks: "contra_room_picks",
    members: "contra_room_members"
  };
  const FORMATS = ["duel", "race", "cup"];

  function configured() {
    const url = String(CONFIG.SUPABASE_URL || "").trim();
    const key = String(CONFIG.SUPABASE_ANON_KEY || "").trim();
    if (!url || !key) return false;
    if (/COLE_/i.test(url) || /COLE_/i.test(key)) return false;
    return /^https?:\/\//i.test(url);
  }

  function apiBase() {
    return String(CONFIG.SUPABASE_URL || "")
      .trim()
      .replace(/\/+$/, "")
      .replace(/\/rest\/v1$/i, "");
  }

  function token() {
    try {
      let value = localStorage.getItem(TOKEN_KEY);
      if (!value) {
        value = randomId();
        localStorage.setItem(TOKEN_KEY, value);
      }
      return value;
    } catch (err) {
      if (!token._fallback) token._fallback = randomId();
      return token._fallback;
    }
  }

  function lastCode() {
    try {
      return localStorage.getItem(ROOM_KEY) || "";
    } catch (err) {
      return "";
    }
  }

  function rememberCode(code) {
    try {
      if (code) localStorage.setItem(ROOM_KEY, code);
      else localStorage.removeItem(ROOM_KEY);
    } catch (err) {
      // sem localStorage, segue sem persistir
    }
  }

  function nickname() {
    try {
      return localStorage.getItem(NICK_KEY) || "";
    } catch (err) {
      return "";
    }
  }

  function rememberNickname(name) {
    const clean = sanitizeNickname(name);
    try {
      if (clean) localStorage.setItem(NICK_KEY, clean);
    } catch (err) {
      // sem localStorage, segue sem persistir
    }
    return clean;
  }

  function sanitizeNickname(name) {
    return String(name || "")
      .replace(/[\u0000-\u001f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 18);
  }

  function randomId() {
    if (window.crypto && crypto.getRandomValues) {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    }
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  }

  function randomCode() {
    if (window.crypto && crypto.getRandomValues) {
      const bytes = new Uint8Array(6);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
    }
    let out = "";
    for (let i = 0; i < 6; i++) {
      out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    return out;
  }

  async function api(path, options = {}) {
    if (!configured()) throw new Error("Supabase não configurado.");
    const headers = {
      apikey: String(CONFIG.SUPABASE_ANON_KEY).trim(),
      Authorization: `Bearer ${String(CONFIG.SUPABASE_ANON_KEY).trim()}`,
      "Content-Type": "application/json"
    };
    if (options.prefer) headers.Prefer = options.prefer;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(`${apiBase()}/rest/v1/${path}`, {
        method: options.method || "GET",
        headers,
        signal: controller.signal,
        body: options.body == null ? undefined : JSON.stringify(options.body)
      });
      const text = await response.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch (err) {
          data = text;
        }
      }
      if (!response.ok) {
        const error = new Error(
          (data && (data.message || data.hint || data.details)) ||
          `Erro ${response.status} no Supabase.`
        );
        error.status = response.status;
        error.code = data && data.code;
        throw error;
      }
      return data;
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new Error("O Supabase demorou demais. Tente de novo.");
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  function formatOf(room) {
    const format = room && room.format;
    return FORMATS.includes(format) ? format : "duel";
  }

  function maxPlayersOf(room) {
    const value = Number(room && room.max_players);
    if (!Number.isFinite(value)) return formatOf(room) === "duel" ? 2 : 8;
    return Math.max(2, Math.min(8, Math.round(value)));
  }

  function normalizePicks(picks) {
    const out = Array(5).fill(null);
    if (Array.isArray(picks)) {
      picks.slice(0, 5).forEach((id, index) => {
        if (id) out[index] = String(id);
      });
    }
    return out;
  }

  function withRoomScenario(roll, room) {
    return {
      ...roll,
      scenarioId: room.scenario_id
    };
  }

  function rollFromRoom(room, side = "host") {
    const own = side === "guest" ? room.guest_roll : room.host_roll;
    const source = own && typeof own === "object" ? own : null;
    const seed = Number(source && source.seed != null ? source.seed : room.seed);
    return {
      mode: room.mode === "daily" ? "daily" : "free",
      date: (source && source.date) || room.date_key,
      seed,
      code: (seed >>> 0).toString(16).slice(-4).toUpperCase(),
      // Cenário único da sala: todos draftam e duelam no mesmo cenário.
      scenarioId: room.scenario_id,
      eraPlan: Array.isArray(source && source.eraPlan)
        ? source.eraPlan.slice()
        : (Array.isArray(room.era_plan) ? room.era_plan.slice() : [])
    };
  }

  function rollFromMember(member, room) {
    const own = member && member.roll;
    const source = own && typeof own === "object" ? own : {};
    const seed = Number(source.seed != null ? source.seed : Engine.hash(`member|${member ? member.token : ""}`));
    return {
      mode: "free",
      date: source.date || room.date_key,
      seed,
      code: (seed >>> 0).toString(16).slice(-4).toUpperCase(),
      scenarioId: room.scenario_id,
      eraPlan: Array.isArray(source.eraPlan) ? source.eraPlan.slice() : []
    };
  }

  function sideOf(room, who = token()) {
    if (!room) return null;
    if (room.host_token === who) return "host";
    if (room.guest_token === who) return "guest";
    return null;
  }

  function memberOf(members, who = token()) {
    return (members || []).find((member) => member.token === who) || null;
  }

  function firstFreeSeat(usedSeats, maxPlayers) {
    const used = new Set(usedSeats || []);
    for (let seat = 0; seat < maxPlayers; seat++) {
      if (!used.has(seat)) return seat;
    }
    return -1;
  }

  async function fetchMembers(roomId) {
    if (!roomId) return [];
    const rows = await api(
      `${TABLES.members}?room_id=eq.${encodeURIComponent(roomId)}&select=*&order=seat.asc`
    );
    return Array.isArray(rows) ? rows.map((member) => ({
      ...member,
      picks: normalizePicks(member.picks)
    })) : [];
  }

  async function createDuelRoom() {
    const roll = Engine.createRoll("free");
    const me = token();
    const base = {
      seed: roll.seed,
      mode: roll.mode,
      date_key: roll.date,
      scenario_id: roll.scenarioId,
      era_plan: roll.eraPlan,
      host_token: me,
      host_roll: roll,
      format: "duel",
      max_players: 2,
      status: "open"
    };

    for (let attempt = 0; attempt < 6; attempt++) {
      const code = randomCode();
      try {
        const rows = await api(`${TABLES.rooms}?select=*`, {
          method: "POST",
          body: { ...base, code },
          prefer: "return=representation"
        });
        const room = Array.isArray(rows) ? rows[0] : rows;
        if (!room) throw new Error("Sala não criada.");
        rememberCode(code);
        return { room, member: null, format: "duel" };
      } catch (err) {
        if (err.code === "23505" || err.status === 409) continue;
        throw err;
      }
    }
    throw new Error("Não consegui gerar um código livre. Tente de novo.");
  }

  async function createMultiRoom(format, options) {
    const maxPlayers = Math.max(2, Math.min(8, Math.round(Number(options.maxPlayers) || 8)));
    const roll = Engine.createRoll("free");
    const me = token();
    const nicknameValue = rememberNickname(options.nickname) || "Host";
    const base = {
      seed: roll.seed,
      mode: "free",
      date_key: roll.date,
      scenario_id: roll.scenarioId,
      era_plan: roll.eraPlan,
      host_token: me,
      host_roll: roll,
      format,
      max_players: maxPlayers,
      status: "open"
    };

    for (let attempt = 0; attempt < 6; attempt++) {
      const code = randomCode();
      let room = null;
      try {
        const rows = await api(`${TABLES.rooms}?select=*`, {
          method: "POST",
          body: { ...base, code },
          prefer: "return=representation"
        });
        room = Array.isArray(rows) ? rows[0] : rows;
        if (!room) throw new Error("Sala não criada.");
        try {
          const memberRows = await api(`${TABLES.members}?select=*`, {
            method: "POST",
            body: {
              room_id: room.id,
              token: me,
              seat: 0,
              nickname: nicknameValue,
              roll: withRoomScenario(roll, room),
              picks: []
            },
            prefer: "return=representation"
          });
          const member = Array.isArray(memberRows) ? memberRows[0] : memberRows;
          rememberCode(code);
          return { room, member, format };
        } catch (memberError) {
          await deleteRoom(room.id).catch(() => {});
          throw memberError;
        }
      } catch (err) {
        if (err.code === "23505" || err.status === 409) continue;
        throw err;
      }
    }
    throw new Error("Não consegui gerar um código livre. Tente de novo.");
  }

  async function createRoom(options = {}) {
    if (!configured()) throw new Error("Supabase não configurado.");
    const format = FORMATS.includes(options.format) ? options.format : "duel";
    if (format === "duel") return createDuelRoom();
    return createMultiRoom(format, options);
  }

  async function fetchRoom(code) {
    const clean = String(code || "").trim().toUpperCase();
    if (!clean) return null;
    const rows = await api(`${TABLES.rooms}?code=eq.${encodeURIComponent(clean)}&select=*`);
    return Array.isArray(rows) ? rows[0] || null : rows || null;
  }

  async function joinDuelRoom(room, clean) {
    const me = token();
    const mine = sideOf(room, me);
    if (mine) {
      rememberCode(clean);
      return { room, side: mine, member: null, format: "duel" };
    }
    if (room.guest_token) throw new Error("Essa sala já está cheia.");

    // Cada convidado gera o próprio roll ao entrar.
    const guestRoll = Engine.createRoll("free");
    const rows = await api(
      `${TABLES.rooms}?id=eq.${encodeURIComponent(room.id)}&guest_token=is.null&select=*`,
      {
        method: "PATCH",
        body: { guest_token: me, guest_roll: guestRoll },
        prefer: "return=representation"
      }
    );
    const updated = Array.isArray(rows) ? rows[0] : rows;
    if (updated) {
      rememberCode(clean);
      return { room: updated, side: "guest", member: null, format: "duel" };
    }

    // Corrida: outra pessoa entrou entre o select e o update.
    const latest = await fetchRoom(clean);
    const raced = sideOf(latest, me);
    if (raced) {
      rememberCode(clean);
      return { room: latest, side: raced, member: null, format: "duel" };
    }
    throw new Error("Essa sala já está cheia.");
  }

  async function joinMultiRoom(room, clean, nicknameValue) {
    const me = token();
    let members = await fetchMembers(room.id);
    let mine = memberOf(members, me);
    if (mine) {
      rememberCode(clean);
      return { room, side: null, member: mine, members, format: formatOf(room) };
    }

    if (formatOf(room) === "cup" && room.status !== "open") {
      throw new Error("O torneio dessa sala já começou.");
    }
    if (room.status === "finished") throw new Error("Essa sala já terminou.");

    const maxPlayers = maxPlayersOf(room);
    if (members.length >= maxPlayers) throw new Error("Essa sala já está cheia.");

    const name = rememberNickname(nicknameValue) || `Jogador ${members.length + 1}`;
    const roll = Engine.createRoll("free");

    for (let attempt = 0; attempt < 8; attempt++) {
      const seat = firstFreeSeat(members.map((member) => member.seat), maxPlayers);
      if (seat < 0) throw new Error("Essa sala já está cheia.");
      try {
        const rows = await api(`${TABLES.members}?select=*`, {
          method: "POST",
          body: {
            room_id: room.id,
            token: me,
            seat,
            nickname: name,
            roll: withRoomScenario(roll, room),
            picks: []
          },
          prefer: "return=representation"
        });
        const member = Array.isArray(rows) ? rows[0] : rows;
        members = members.concat([{ ...member, picks: normalizePicks(member.picks) }]);
        rememberCode(clean);
        return { room, side: null, member, members, format: formatOf(room) };
      } catch (err) {
        if (err.code !== "23505" && err.status !== 409) throw err;
        members = await fetchMembers(room.id);
        const raced = memberOf(members, me);
        if (raced) {
          rememberCode(clean);
          return { room, side: null, member: raced, members, format: formatOf(room) };
        }
      }
    }
    throw new Error("Não consegui entrar na sala. Tente de novo.");
  }

  async function joinRoom(code, nicknameValue) {
    if (!configured()) throw new Error("Supabase não configurado.");
    const clean = String(code || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(clean)) throw new Error("O código tem 6 caracteres.");
    const room = await fetchRoom(clean);
    if (!room) throw new Error("Sala não encontrada. Confira o código.");
    if (formatOf(room) === "duel") return joinDuelRoom(room, clean);
    return joinMultiRoom(room, clean, nicknameValue);
  }

  async function fetchPicks(roomId) {
    if (!roomId) return [];
    const rows = await api(
      `${TABLES.picks}?room_id=eq.${encodeURIComponent(roomId)}&select=side,slot,player_id`
    );
    return Array.isArray(rows) ? rows : [];
  }

  async function releasePick(roomId, side, slot) {
    await api(
      `${TABLES.picks}?room_id=eq.${encodeURIComponent(roomId)}&side=eq.${encodeURIComponent(side)}&slot=eq.${slot}`,
      { method: "DELETE", prefer: "return=minimal" }
    );
  }

  async function releaseSide(roomId, side) {
    await api(
      `${TABLES.picks}?room_id=eq.${encodeURIComponent(roomId)}&side=eq.${encodeURIComponent(side)}`,
      { method: "DELETE", prefer: "return=minimal" }
    );
  }

  async function setPick(roomId, side, slot, playerId) {
    await releasePick(roomId, side, slot);
    try {
      await api(TABLES.picks, {
        method: "POST",
        body: {
          room_id: roomId,
          side,
          slot,
          player_id: playerId
        },
        prefer: "return=representation"
      });
    } catch (err) {
      if (err.code === "23505" || err.status === 409) {
        throw new Error("Esse player já está no seu squad.");
      }
      throw err;
    }
  }

  async function saveMemberPicks(roomId, memberToken, picks) {
    const rows = await api(
      `${TABLES.members}?room_id=eq.${encodeURIComponent(roomId)}&token=eq.${encodeURIComponent(memberToken)}&select=*`,
      {
        method: "PATCH",
        body: {
          picks: normalizePicks(picks),
          updated_at: new Date().toISOString()
        },
        prefer: "return=representation"
      }
    );
    return Array.isArray(rows) ? rows[0] || null : rows || null;
  }

  async function saveMemberResult(roomId, memberToken, result) {
    const rows = await api(
      `${TABLES.members}?room_id=eq.${encodeURIComponent(roomId)}&token=eq.${encodeURIComponent(memberToken)}&select=*`,
      {
        method: "PATCH",
        body: {
          result,
          updated_at: new Date().toISOString()
        },
        prefer: "return=representation"
      }
    );
    return Array.isArray(rows) ? rows[0] || null : rows || null;
  }

  async function saveBracket(roomId, bracket, status) {
    const body = {
      bracket,
      updated_at: new Date().toISOString()
    };
    if (status) body.status = status;
    const rows = await api(
      `${TABLES.rooms}?id=eq.${encodeURIComponent(roomId)}&select=*`,
      {
        method: "PATCH",
        body,
        prefer: "return=representation"
      }
    );
    return Array.isArray(rows) ? rows[0] || null : rows || null;
  }

  async function deleteRoom(roomId) {
    await api(`${TABLES.rooms}?id=eq.${encodeURIComponent(roomId)}`, {
      method: "DELETE",
      prefer: "return=minimal"
    });
  }

  return {
    configured, token, lastCode, rememberCode,
    nickname, rememberNickname, sanitizeNickname,
    formatOf, maxPlayersOf, normalizePicks,
    rollFromRoom, rollFromMember, sideOf, memberOf,
    createRoom, fetchRoom, joinRoom,
    fetchMembers, saveMemberPicks, saveMemberResult, saveBracket,
    fetchPicks, setPick, releasePick, releaseSide, deleteRoom
  };
})();

window.Rooms = Rooms;
