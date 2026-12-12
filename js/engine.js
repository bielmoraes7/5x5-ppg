/* ============================================================
   3x0 · CONTRA SQUAD — ENGINE
   Sorteio, química, gauntlet de 7 squads e simulação dos confrontos.
   Não precisa editar este arquivo para trocar o elenco.
   ============================================================ */

const Engine = (() => {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const round1 = (v) => Math.round(v * 10) / 10;

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];

  function shuffle(rng, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function weightedPick(rng, arr, weight) {
    let total = 0;
    for (const item of arr) total += Math.max(1, weight(item));
    let r = rng() * total;
    for (const item of arr) {
      r -= Math.max(1, weight(item));
      if (r <= 0) return item;
    }
    return arr[arr.length - 1];
  }

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function formatDate(key) {
    const [y, m, d] = key.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(date);
  }

  const getEra = (id) => ERAS.find((e) => e.id === id);
  const getScenario = (id) => SCENARIOS.find((s) => s.id === id);
  const getPlayer = (id) => PLAYERS.find((p) => p.id === id);
  const playersOfEra = (eraId) => PLAYERS.filter((p) => p.eras.includes(eraId));

  /* ---------------- atributos ---------------- */

  const ATTR_CACHE = new Map();
  const ROLE_BIAS = {
    Entry:   { aim: 4, gamesense: -2, clutch: 2, utility: -4, aggression: 8 },
    AWP:     { aim: 7, gamesense: 2, clutch: 3, utility: -2, aggression: -3 },
    IGL:     { aim: -2, gamesense: 8, clutch: 0, utility: 5, aggression: -4 },
    Suporte: { aim: -3, gamesense: 3, clutch: 2, utility: 8, aggression: 0 },
    Flex:    { aim: 2, gamesense: 2, clutch: 2, utility: 1, aggression: 2 }
  };

  function getAttrs(player) {
    if (ATTR_CACHE.has(player.id)) return ATTR_CACHE.get(player.id);
    const rng = mulberry32(hash("attrs|" + player.id));
    const bias = ROLE_BIAS[player.role] || ROLE_BIAS.Flex;
    const out = {};
    for (const key of ["aim", "gamesense", "clutch", "utility", "aggression"]) {
      out[key] = Math.round(clamp(player.ovr + (bias[key] || 0) + (rng() * 10 - 5), 35, 99));
    }
    ATTR_CACHE.set(player.id, out);
    return out;
  }

  function rarity(ovr) {
    if (ovr >= 88) return { id: "icon", label: "ÍCONE" };
    if (ovr >= 85) return { id: "legend", label: "LENDÁRIO" };
    if (ovr >= 80) return { id: "epic", label: "ÉPICO" };
    if (ovr >= 75) return { id: "rare", label: "RARO" };
    return { id: "common", label: "COMUM" };
  }

  /* ---------------- sorteio ---------------- */

  function createRoll(mode) {
    const date = todayKey();
    const seed = mode === "daily"
      ? hash(`daily|${date}|${COMMUNITY.name}`)
      : hash(`free|${Date.now()}|${Math.random()}|${COMMUNITY.name}`);
    const rng = mulberry32(seed);
    const scenario = SCENARIOS[Math.floor(rng() * SCENARIOS.length)];
    const roll = {
      mode,
      date,
      seed,
      code: seed.toString(16).slice(-4).toUpperCase(),
      scenarioId: scenario.id
    };
    // Plano determinístico das eras: a UI ainda revela uma vaga por vez,
    // mas o resultado do dia não depende da ordem em que o jogador rola.
    roll.eraPlan = buildEraPlan(roll);
    return roll;
  }

  function buildEraPlan(roll) {
    const plan = [];
    for (let i = 0; i < SQUAD_SIZE; i++) {
      plan.push(rollEra(roll, i, plan).id);
    }
    return plan;
  }

  // Cada vaga tem sua própria era. O seed do roll garante o mesmo resultado
  // no desafio diário e permite revanche com as mesmas eras.
  // `assigned` evita sortear mais vagas de uma era do que jogadores ela tem.
  function rollEra(roll, slotIndex, assigned = []) {
    if (roll.eraPlan && roll.eraPlan[slotIndex]) {
      return getEra(roll.eraPlan[slotIndex]);
    }
    const counts = {};
    for (const id of assigned) {
      if (id) counts[id] = (counts[id] || 0) + 1;
    }
    // Metade do elenco da era no máximo por plano: garante que o desafio PvP
    // ainda tenha jogadores livres para o squad desafiado montar o 5x5.
    const eraCap = (era) => Math.max(1, Math.floor(playersOfEra(era.id).length / 2));
    const candidates = ERAS.filter((era) => (counts[era.id] || 0) < eraCap(era));
    const pool = candidates.length ? candidates : ERAS;
    const rng = mulberry32(hash(`${roll.seed}|my-era|${slotIndex}`));
    return pool[Math.floor(rng() * pool.length)];
  }

  function scenarioBoost(player, scenario) {
    return (scenario.boost && scenario.boost[player.role]) || 0;
  }

  /* ---------------- química ---------------- */

  function chemistry(players) {
    let score = 0;
    const notes = [];
    const roles = players.map((p) => p.role);
    const ids = players.map((p) => p.id);

    if (roles.includes("IGL")) { score += 3; notes.push(["Call na mesa (IGL)", 3]); }
    if (roles.includes("AWP")) { score += 2; notes.push(["Sniper na hold (AWP)", 2]); }
    if (roles.includes("Suporte")) { score += 2; notes.push(["Trade garantido (Suporte)", 2]); }
    if (roles.some((r) => r === "Entry" || r === "Flex")) {
      score += 1; notes.push(["Alguém abre o round", 1]);
    }

    const distinct = new Set(roles).size;
    if (distinct >= 4) { score += 3; notes.push(["4+ funções diferentes", 3]); }
    else if (distinct === 3) { score += 2; notes.push(["3 funções diferentes", 2]); }
    else if (distinct === 1) { score -= 3; notes.push(["Sem variação de função", -3]); }

    for (const duo of DUOS) {
      if (ids.includes(duo.ids[0]) && ids.includes(duo.ids[1])) {
        score += duo.value;
        notes.push([duo.label, duo.value]);
      }
    }

    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        const shared = players[i].eras.filter((e) => players[j].eras.includes(e));
        if (shared.length >= 2) {
          score += 2;
          notes.push([`${players[i].nick} + ${players[j].nick}: história juntos`, 2]);
        }
      }
    }

    score = clamp(score, -5, 14);
    return { score, notes };
  }

  function buildTeam(players, scenario) {
    const chem = chemistry(players);
    if (!players.length) return { players: [], chemistry: chem, power: 0 };
    const avg = players.reduce((sum, p) => sum + p.ovr + scenarioBoost(p, scenario), 0) / players.length;
    return {
      players,
      chemistry: chem,
      power: round1(avg + chem.score)
    };
  }

  /* ---------------- contra-squads ---------------- */

  // Monta um squad adversário: cada uma das vagas rola uma era e um player
  // daquela era. `used` acumula os picks do jogador e os squads anteriores,
  // para os 7 times serem diferentes entre si.
  function buildEnemyTeam(roll, teamIndex, used, scenario, name, taunt) {
    const players = [];
    const eras = [];
    const teamUsed = new Set();

    for (let slot = 0; slot < SQUAD_SIZE; slot++) {
      let chosen = null;
      let era = null;

      for (let attempt = 0; attempt < 60 && !chosen; attempt++) {
        const rng = mulberry32(hash(`${roll.seed}|enemy|${teamIndex}|${slot}|${attempt}`));
        const candidateEra = ERAS[Math.floor(rng() * ERAS.length)];
        const pool = playersOfEra(candidateEra.id).filter((p) => !used.has(p.id) && !teamUsed.has(p.id));
        if (pool.length) {
          era = candidateEra;
          chosen = pool[Math.floor(rng() * pool.length)];
        }
      }

      if (!chosen) {
        const rng = mulberry32(hash(`${roll.seed}|enemy|fallback|${teamIndex}|${slot}`));
        let pool = PLAYERS.filter((p) => !used.has(p.id) && !teamUsed.has(p.id));
        if (!pool.length) pool = PLAYERS.filter((p) => !teamUsed.has(p.id));
        if (!pool.length) pool = PLAYERS.slice();
        chosen = pool[Math.floor(rng() * pool.length)];
        era = getEra(chosen.eras[0]);
      }

      used.add(chosen.id);
      teamUsed.add(chosen.id);
      players.push(chosen);
      eras.push(era);
    }

    const team = buildTeam(players, scenario);
    return {
      name,
      players,
      power: team.power,
      chemistry: team.chemistry,
      taunt,
      seed: roll.seed,
      eras: [...new Set(eras.map((e) => e.id))]
    };
  }

  function enemyNames(roll, count) {
    const names = shuffle(mulberry32(hash(`${roll.seed}|enemy-names`)), RIVAL_SQUADS);
    const taunts = shuffle(mulberry32(hash(`${roll.seed}|enemy-taunts`)), ENEMY_TAUNTS);
    return Array.from({ length: count }, (_, i) => ({
      name: names[i % names.length],
      taunt: taunts[i % taunts.length]
    }));
  }

  // Os 7 confrontos da partida. Times e players são sorteados do elenco
  // inteiro (todas as eras), sem repetir o seu squad.
  function buildEnemies(roll, myPlayerIds = [], count = CONFRONTATIONS) {
    const scenario = getScenario(roll.scenarioId);
    const used = new Set(myPlayerIds);
    const meta = enemyNames(roll, count);
    return meta.map((entry, index) => buildEnemyTeam(roll, index, used, scenario, entry.name, entry.taunt));
  }

  // Compatibilidade: um único contra-squad.
  function buildEnemy(roll, myPlayerIds = []) {
    const scenario = getScenario(roll.scenarioId);
    const used = new Set(myPlayerIds);
    const meta = enemyNames(roll, 1)[0];
    return buildEnemyTeam(roll, 0, used, scenario, meta.name, meta.taunt);
  }

  /* ---------------- textos do kill feed ---------------- */

  const LINES = {
    opening: [
      "{K} abre o round e pega {V} de {W}.",
      "{K} entra primeiro e derruba {V}.",
      "Primeiro contato: {K} acerta {V} com {W}.",
      "{K} pega {V} no primeiro peek do round.",
      "{K} não espera e abre {V} na entrada."
    ],
    pick: [
      "{K} aparece do nada e pega {V}.",
      "{K} lê o movimento e acerta {V} de {W}.",
      "{V} whiffa; {K} castiga na hora.",
      "{K} usa {U} e finaliza {V}.",
      "{K} pega {V} pelas costas. Sem voice, sem perdão.",
      "{K} corta a rotação e derruba {V}."
    ],
    trade: [
      "{K} pega o trade em {V} imediatamente.",
      "{K} vinga o companheiro e derruba {V}.",
      "{V} tenta segurar e {K} troca de {W}.",
      "{K} entra no prefire e acerta {V}."
    ],
    close: [
      "{K} fecha o round em cima de {V}.",
      "{K} não deixa barato e finaliza {V}.",
      "Último kill: {K} pega {V} e o round acaba.",
      "{K} segura a pressão e derruba {V} de {W}."
    ],
    clutch: [
      "{K} clutcha 1v{N} e vira o round.",
      "Só sobrou {K}. Ele segura {N} e fecha o round.",
      "{K} faz a jogada impossível: {N} kills seguidos.",
      "1v{N}: {K} não erra. Round dele."
    ],
    ace: [
      "ACE! {K} passa o rodo e fecha o round sozinho.",
      "{K} pega os cinco. Alguém chama o anti-cheat.",
      "{K} faz 5 kills no round. Aula.",
      "5 kills, 0 dúvidas: ACE de {K}."
    ]
  };

  const UTILITIES = ["flash", "smoke", "molotov", "HE"];

  /* ---------------- simulação ---------------- */

  function makeStats(players, side) {
    const map = {};
    for (const p of players) {
      const key = p.uid || p.id;
      map[key] = {
        id: key, playerId: p.id, nick: p.nick, role: p.role, side,
        kills: 0, deaths: 0, assists: 0, damage: 0,
        clutches: 0, mvps: 0, rounds: 0, rating: 0
      };
    }
    return map;
  }

  // No duelo da sala os dois squads podem ter o mesmo player. O uid separa
  // as estatísticas das duas cópias sem mexer no id original do arquivo.
  const uidOf = (p) => p.uid || p.id;

  function simulateRound(myTeam, enemyTeam, scenario, rng, n, stats) {
    const diff = myTeam.power - enemyTeam.power;
    let p = 1 / (1 + Math.exp(-diff / 7));
    p = clamp(p, 0.1, 0.9);
    p = clamp(p + (rng() - 0.5) * 0.16, 0.04, 0.96);
    const myWins = rng() < p;

    const winTeam = myWins ? myTeam : enemyTeam;
    const loseTeam = myWins ? enemyTeam : myTeam;
    const winSide = myWins ? "my" : "enemy";
    const loseSide = myWins ? "enemy" : "my";

    const squadSize = winTeam.players.length;
    const closeness = clamp(1 - Math.abs(diff) / 25, 0.2, 1);

    // Quantos jogadores do time vencedor caem antes de fechar o round.
    const roll = rng();
    const loseKills = roll < 0.05 * closeness ? 4
      : roll < 0.20 * closeness ? 3
        : roll < 0.50 * closeness ? 2
          : roll < 0.85 * closeness ? 1
            : 0;

    const schedule = [];
    for (let i = 0; i < squadSize - 1; i++) schedule.push("L");
    for (let i = 0; i < loseKills; i++) schedule.push("W");
    const ordered = [...shuffle(rng, schedule), "L"];

    const alive = {
      win: winTeam.players.slice(),
      lose: loseTeam.players.slice()
    };
    const events = [];
    const roundKills = {};
    let lastKiller = null;

    for (let idx = 0; idx < ordered.length; idx++) {
      const isLoserDeath = ordered[idx] === "L";
      const killers = isLoserDeath ? alive.win : alive.lose;
      const victims = isLoserDeath ? alive.lose : alive.win;
      if (!killers.length || !victims.length) continue;

      const victim = victims.splice(Math.floor(rng() * victims.length), 1)[0];
      const killer = weightedPick(rng, killers, (pl) => {
        const a = getAttrs(pl);
        return pl.ovr + a.aim * 0.4 + a.aggression * 0.2;
      });

      const killerSide = winSide === "my"
        ? (isLoserDeath ? "my" : "enemy")
        : (isLoserDeath ? "enemy" : "my");
      const victimSide = killerSide === "my" ? "enemy" : "my";

      const bowler = getAttrs(killer);
      let weapon = pick(rng, scenario.weapons);
      if (killer.role === "AWP" && scenario.weapons.includes("AWP") && rng() < 0.62) {
        weapon = "AWP";
      } else if (rng() < 0.22) {
        weapon = pick(rng, scenario.weapons);
      }
      const utility = pick(rng, UTILITIES);

      const killerStats = stats[uidOf(killer)];
      const victimStats = stats[uidOf(victim)];
      killerStats.kills += 1;
      victimStats.deaths += 1;
      killerStats.damage += 100 + Math.floor(rng() * 30);

      roundKills[uidOf(killer)] = (roundKills[uidOf(killer)] || 0) + 1;

      if (rng() < 0.38) {
        const mates = (isLoserDeath ? winTeam.players : loseTeam.players).filter((t) => uidOf(t) !== uidOf(killer));
        if (mates.length) stats[uidOf(pick(rng, mates))].assists += 1;
      }

      let kind = "pick";
      if (idx === 0) kind = "opening";
      else if (!isLoserDeath) kind = "trade";
      if (idx === ordered.length - 1) kind = "close";

      events.push({
        kind,
        killerId: uidOf(killer),
        killerNick: killer.nick,
        killerRole: killer.role,
        killerSide,
        victimId: uidOf(victim),
        victimNick: victim.nick,
        victimSide,
        weapon,
        utility,
        template: pick(rng, LINES[kind])
      });
      lastKiller = killer;
    }

    const winKillMap = {};
    for (const ev of events) {
      if (ev.killerSide === winSide) {
        winKillMap[ev.killerId] = (winKillMap[ev.killerId] || 0) + 1;
      }
    }
    let mvpId = null;
    let mvpKills = -1;
    for (const pl of winTeam.players) {
      const k = winKillMap[uidOf(pl)] || 0;
      if (k > mvpKills) { mvpKills = k; mvpId = uidOf(pl); }
    }

    const aceId = Object.keys(winKillMap).find((id) => winKillMap[id] === squadSize) || null;
    const clutch = loseKills === squadSize - 1 && lastKiller ? lastKiller : null;

    if (events.length) {
      const lastEvent = events[events.length - 1];
      if (aceId) {
        lastEvent.kind = "ace";
        lastEvent.template = pick(rng, LINES.ace);
      } else if (clutch) {
        lastEvent.kind = "clutch";
        lastEvent.template = pick(rng, LINES.clutch);
        lastEvent.clutchN = loseKills;
      }
    }

    if (aceId) stats[aceId].mvps += 1;
    else if (mvpId) stats[mvpId].mvps += 1;
    if (clutch) stats[uidOf(clutch)].clutches += 1;

    for (const pl of winTeam.players) stats[uidOf(pl)].rounds += 1;
    for (const pl of loseTeam.players) stats[uidOf(pl)].rounds += 1;

    const mvpPlayer = winTeam.players.find((pl) => uidOf(pl) === mvpId) || winTeam.players[0];
    const acePlayer = aceId ? winTeam.players.find((pl) => uidOf(pl) === aceId) : null;

    return {
      n,
      winner: winSide,
      myWins: myWins ? 1 : 0,
      enemyWins: myWins ? 0 : 1,
      loseKills,
      events,
      mvp: { id: uidOf(mvpPlayer), nick: mvpPlayer.nick, side: winSide, kills: mvpKills },
      ace: acePlayer ? { id: uidOf(acePlayer), nick: acePlayer.nick } : null,
      clutch: clutch ? { id: uidOf(clutch), nick: clutch.nick, n: loseKills } : null,
      note: acePlayer
        ? `ACE de ${acePlayer.nick}`
        : clutch
          ? `Clutch 1v${loseKills} de ${clutch.nick}`
          : loseKills === 0
            ? "Atropelo"
            : "Round controlado"
    };
  }

  function statsWithRatings(stats) {
    return Object.values(stats).map((s) => {
      const raw = 0.35 + (
        s.kills * 0.72 +
        s.assists * 0.35 +
        s.mvps * 0.55 +
        s.clutches * 0.6 +
        s.damage * 0.0025
      ) / Math.max(1, s.deaths * 0.85 + s.rounds * 0.55);
      return { ...s, rating: Math.round(clamp(raw, 0.2, 2.2) * 100) / 100 };
    });
  }

  // Aceita um squad só (compatibilidade) ou a lista dos 7 confrontos.
  function simulateMatch(myTeam, enemyTeams, scenario, roll) {
    const teams = Array.isArray(enemyTeams) ? enemyTeams : [enemyTeams];
    const gauntlet = Array.from({ length: CONFRONTATIONS }, (_, i) => teams[i % teams.length]);
    const ids = myTeam.players.map((p) => p.id).join(",");
    const eras = myTeam.players.map((p) => p.eras[0]).join(",");
    const enemyIds = gauntlet.map((t) => t.players.map((p) => p.id).join(",")).join("|");
    const seed = hash(`${roll.seed}|match|${eras}|${roll.scenarioId}|${ids}|${enemyIds}`);
    const rng = mulberry32(seed);
    const stats = { ...makeStats(myTeam.players, "my") };
    for (const team of gauntlet) {
      for (const pl of team.players) {
        if (!stats[pl.id]) stats[pl.id] = makeStats([pl], "enemy")[pl.id];
      }
    }

    const confrontations = [];
    let confrontosWon = 0;
    let confrontosLost = 0;
    let roundWins = 0;
    let roundLosses = 0;

    for (let c = 1; c <= CONFRONTATIONS; c++) {
      const enemyTeam = gauntlet[c - 1];
      const rounds = [];
      let myWins = 0;
      let enemyWins = 0;

      // Melhor de 7: para assim que um lado chega a 4 rounds.
      for (let r = 1; r <= ROUNDS_PER_CONFRONTATION; r++) {
        const round = simulateRound(myTeam, enemyTeam, scenario, rng, r, stats);
        round.confrontation = c;
        round.enemyTeam = enemyTeam;
        rounds.push(round);
        myWins += round.myWins;
        enemyWins += round.enemyWins;
        if (myWins >= ROUNDS_TO_WIN || enemyWins >= ROUNDS_TO_WIN) break;
      }

      const win = myWins >= ROUNDS_TO_WIN;
      confrontations.push({ n: c, enemyTeam, rounds, myWins, enemyWins, win });
      if (win) confrontosWon += 1;
      else confrontosLost += 1;
      roundWins += myWins;
      roundLosses += enemyWins;
    }

    const statsArr = statsWithRatings(stats);

    const mvp = statsArr.slice().sort((a, b) => b.rating - a.rating || b.kills - a.kills)[0];

    return {
      confrontations,
      myWins: confrontosWon,
      enemyWins: confrontosLost,
      perfect: confrontosWon === CONFRONTATIONS,
      win: confrontosWon >= Math.floor(CONFRONTATIONS / 2) + 1,
      roundWins,
      roundLosses,
      stats: statsArr,
      mvp,
      myTeam,
      enemyTeams: gauntlet,
      scenario,
      seed
    };
  }

  // Duelo PvP direto: duas squads, melhor de 7 rounds; para quando alguém chega a 4.
  // Reaproveita a simulação de round do gauntlet, mas sem os 7 confrontos.
  function duelCore(myTeam, enemyTeam, scenario, roll, seed) {
    const rng = mulberry32(seed);
    const stats = {};
    for (const pl of myTeam.players) stats[uidOf(pl)] = makeStats([pl], "my")[uidOf(pl)];
    for (const pl of enemyTeam.players) {
      if (!stats[uidOf(pl)]) stats[uidOf(pl)] = makeStats([pl], "enemy")[uidOf(pl)];
    }

    const rounds = [];
    let myWins = 0;
    let enemyWins = 0;

    for (let r = 1; r <= ROUNDS_PER_CONFRONTATION; r++) {
      const round = simulateRound(myTeam, enemyTeam, scenario, rng, r, stats);
      round.duel = true;
      round.enemyTeam = enemyTeam;
      rounds.push(round);
      myWins += round.myWins;
      enemyWins += round.enemyWins;
      if (myWins >= ROUNDS_TO_WIN || enemyWins >= ROUNDS_TO_WIN) break;
    }

    const statsArr = statsWithRatings(stats);
    const mvp = statsArr.slice().sort((a, b) => b.rating - a.rating || b.kills - a.kills)[0];

    return {
      duel: true,
      rounds,
      myWins,
      enemyWins,
      win: myWins >= ROUNDS_TO_WIN,
      perfect: myWins === ROUNDS_TO_WIN && enemyWins === 0,
      stats: statsArr,
      mvp,
      myTeam,
      enemyTeam,
      scenario,
      seed
    };
  }

  function flipSide(side) {
    return side === "my" ? "enemy" : "my";
  }

  function flipDuel(result) {
    const rounds = result.rounds.map((round) => ({
      ...round,
      winner: flipSide(round.winner),
      myWins: round.enemyWins,
      enemyWins: round.myWins,
      mvp: { ...round.mvp, side: flipSide(round.mvp.side) },
      events: round.events.map((ev) => ({
        ...ev,
        killerSide: flipSide(ev.killerSide),
        victimSide: flipSide(ev.victimSide)
      }))
    }));

    return {
      ...result,
      rounds,
      myWins: result.enemyWins,
      enemyWins: result.myWins,
      win: result.enemyWins >= ROUNDS_TO_WIN,
      perfect: result.enemyWins === ROUNDS_TO_WIN && result.myWins === 0,
      stats: result.stats.map((s) => ({ ...s, side: flipSide(s.side) })),
      mvp: { ...result.mvp, side: flipSide(result.mvp.side) },
      myTeam: result.enemyTeam,
      enemyTeam: result.myTeam
    };
  }

  // A simulação é canônica: os dois lados do PvP recebem o mesmo resultado,
  // só espelhado para a perspectiva de quem está vendo.
  function simulateDuel(myTeam, enemyTeam, scenario, roll) {
    const sortPlayers = (team) => ({
      ...team,
      players: team.players.slice().sort((a, b) => a.id.localeCompare(b.id))
    });
    const keyOf = (team) => team.players.map((p) => p.id).sort().join(",");
    const myKey = keyOf(myTeam);
    const enemyKey = keyOf(enemyTeam);
    const tieSide = roll && roll.duelSide != null ? Number(roll.duelSide) : 0;
    // Squads com os mesmos players têm a mesma chave. Nesse caso o desempate
    // vem do lado estável da sala (host/guest ou assento), para os dois
    // navegadores continuarem espelhados.
    const swapped = myKey === enemyKey ? tieSide !== 0 : myKey > enemyKey;

    // Sala com roll independente pode ter o mesmo player nos dois squads.
    const myIds = new Set(myTeam.players.map((p) => p.id));
    const overlap = enemyTeam.players.some((p) => myIds.has(p.id));
    const tag = (team, prefix) => (overlap
      ? {
        ...team,
        players: team.players.map((p) => ({ ...p, uid: `${prefix}:${p.id}` }))
      }
      : team);
    const taggedMy = tag(myTeam, "my");
    const taggedEnemy = tag(enemyTeam, "enemy");

    const first = sortPlayers(swapped ? taggedEnemy : taggedMy);
    const second = sortPlayers(swapped ? taggedMy : taggedEnemy);
    const seed = hash(`${roll.seed}|duel|${[myKey, enemyKey].sort().join("|")}|${roll.scenarioId}`);
    const result = duelCore(first, second, scenario, roll, seed);

    if (!swapped) {
      result.myTeam = taggedMy;
      result.enemyTeam = taggedEnemy;
      result.rounds.forEach((round) => { round.enemyTeam = taggedEnemy; });
      return result;
    }

    const flipped = flipDuel(result);
    flipped.myTeam = taggedMy;
    flipped.enemyTeam = taggedEnemy;
    flipped.rounds.forEach((round) => { round.enemyTeam = taggedEnemy; });
    return flipped;
  }

  return {
    clamp, round1, hash, mulberry32, pick, shuffle, weightedPick,
    todayKey, formatDate,
    getEra, getScenario, getPlayer, playersOfEra,
    getAttrs, rarity,
    createRoll, rollEra, buildTeam, buildEnemy, buildEnemies, chemistry,
    simulateMatch, simulateDuel
  };
})();
