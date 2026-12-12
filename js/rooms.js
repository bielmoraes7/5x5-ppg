/* ============================================================
   3x0 · CONTRA SQUAD — SALAS POR CÓDIGO (SUPABASE REST)
   Sem SDK: usa o PostgREST público do Supabase com fetch.
   Tabelas esperadas: contra_rooms e contra_room_picks (supabase/schema.sql).
   ============================================================ */

var Rooms = (function () {
  const CONFIG = window.CONTRA_CONFIG || {};
  const TOKEN_KEY = "3x0.room.token";
  const ROOM_KEY = "3x0.room.code";
  const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const TABLES = {
    rooms: "contra_rooms",
    picks: "contra_room_picks"
  };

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

  function rollFromRoom(room, side = "host") {
    const own = side === "guest" ? room.guest_roll : room.host_roll;
    const source = own && typeof own === "object" ? own : null;
    const seed = Number(source && source.seed != null ? source.seed : room.seed);
    return {
      mode: room.mode === "daily" ? "daily" : "free",
      date: (source && source.date) || room.date_key,
      seed,
      code: (seed >>> 0).toString(16).slice(-4).toUpperCase(),
      // Cenário único da sala: os dois duelam no mesmo cenário.
      scenarioId: room.scenario_id,
      eraPlan: Array.isArray(source && source.eraPlan)
        ? source.eraPlan.slice()
        : (Array.isArray(room.era_plan) ? room.era_plan.slice() : [])
    };
  }

  function sideOf(room, who = token()) {
    if (!room) return null;
    if (room.host_token === who) return "host";
    if (room.guest_token === who) return "guest";
    return null;
  }

  async function createRoom() {
    if (!configured()) throw new Error("Supabase não configurado.");
    const roll = Engine.createRoll("free");
    const me = token();
    const base = {
      seed: roll.seed,
      mode: roll.mode,
      date_key: roll.date,
      scenario_id: roll.scenarioId,
      era_plan: roll.eraPlan,
      host_token: me,
      host_roll: roll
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
        return room;
      } catch (err) {
        if (err.code === "23505" || err.status === 409) continue;
        throw err;
      }
    }
    throw new Error("Não consegui gerar um código livre. Tente de novo.");
  }

  async function fetchRoom(code) {
    const clean = String(code || "").trim().toUpperCase();
    if (!clean) return null;
    const rows = await api(`${TABLES.rooms}?code=eq.${encodeURIComponent(clean)}&select=*`);
    return Array.isArray(rows) ? rows[0] || null : rows || null;
  }

  async function joinRoom(code) {
    if (!configured()) throw new Error("Supabase não configurado.");
    const clean = String(code || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(clean)) throw new Error("O código tem 6 caracteres.");
    const me = token();
    let room = await fetchRoom(clean);
    if (!room) throw new Error("Sala não encontrada. Confira o código.");

    const mine = sideOf(room, me);
    if (mine) {
      rememberCode(clean);
      return { room, side: mine };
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
      return { room: updated, side: "guest" };
    }

    // Corrida: outra pessoa entrou entre o select e o update.
    room = await fetchRoom(clean);
    const raced = sideOf(room, me);
    if (raced) {
      rememberCode(clean);
      return { room, side: raced };
    }
    throw new Error("Essa sala já está cheia.");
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

  async function deleteRoom(roomId) {
    await api(`${TABLES.rooms}?id=eq.${encodeURIComponent(roomId)}`, {
      method: "DELETE",
      prefer: "return=minimal"
    });
  }

  return {
    configured, token, lastCode, rememberCode,
    rollFromRoom, sideOf,
    createRoom, fetchRoom, joinRoom,
    fetchPicks, setPick, releasePick, releaseSide, deleteRoom
  };
})();

window.Rooms = Rooms;
