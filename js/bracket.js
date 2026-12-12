/* ============================================================
   3x0 · CONTRA SQUAD — CHAVEAMENTO DO TORNEIO
   Funções puras: recebem o seed da sala e os assentos e devolvem
   a árvore mata-mata. O mesmo seed gera o mesmo chaveamento em
   todos os navegadores.
   ============================================================ */

var Bracket = (function () {
  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function sizeFor(count) {
    let size = 2;
    while (size < count) size *= 2;
    return size;
  }

  function roundLabel(count) {
    if (count === 1) return "Final";
    if (count === 2) return "Semifinal";
    if (count === 4) return "Quartas";
    return `Rodada de ${count * 2}`;
  }

  // Distribui os jogadores para que as folgas (byes) fiquem espalhadas:
  // nenhuma partida da primeira rodada fica sem participante.
  function firstRoundPairs(seed, seats) {
    const count = seats.length;
    const size = sizeFor(count);
    const byes = size - count;
    const pairCount = size / 2;
    const doublePairs = (count - byes) / 2;
    const rng = Engine.mulberry32(Engine.hash(`${seed}|bracket|${seats.join(",")}`));
    const kinds = [];
    for (let i = 0; i < doublePairs; i++) kinds.push("match");
    for (let i = 0; i < byes; i++) kinds.push("bye");
    const shuffledKinds = Engine.shuffle(rng, kinds);
    const shuffledSeats = Engine.shuffle(rng, seats.slice());
    let cursor = 0;
    return shuffledKinds.map((kind) => {
      if (kind === "match") {
        return [shuffledSeats[cursor++], shuffledSeats[cursor++]];
      }
      return [shuffledSeats[cursor++], null];
    });
  }

  function propagate(bracket) {
    let changed = true;
    while (changed) {
      changed = false;

      // Vencedores sobem para a próxima rodada.
      for (let r = 0; r < bracket.rounds.length - 1; r++) {
        const current = bracket.rounds[r];
        const next = bracket.rounds[r + 1];
        current.matches.forEach((match, index) => {
          const target = next.matches[Math.floor(index / 2)];
          const slot = index % 2 === 0 ? "a" : "b";
          if (target && target[slot] !== match.winner) {
            target[slot] = match.winner;
            changed = true;
          }
        });
      }

      // Só a primeira rodada pode ter byes de verdade. Nas rodadas
      // seguintes, um lado nulo significa "aguardando o vencedor da
      // partida anterior" — nunca avanço automático.
      const firstRound = bracket.rounds[0];
      for (const match of firstRound.matches) {
        if (match.winner == null && match.a != null && match.b == null) {
          match.winner = match.a;
          match.score = "bye";
          match.bye = true;
          changed = true;
        }
      }
    }

    const final = bracket.rounds[bracket.rounds.length - 1];
    const finalMatch = final && final.matches[0];
    bracket.champion = finalMatch && finalMatch.winner != null ? finalMatch.winner : null;
    return bracket;
  }

  function build(seed, seats) {
    const clean = seats.slice().sort((a, b) => a - b);
    if (clean.length < 2) return null;
    const pairs = firstRoundPairs(seed, clean);
    const rounds = [];
    let matches = pairs.length;
    let n = 1;
    while (matches >= 1) {
      rounds.push({
        n,
        name: roundLabel(matches),
        matches: Array.from({ length: matches }, (_, index) => ({
          id: `r${n}m${index}`,
          a: null,
          b: null,
          winner: null,
          score: null,
          bye: false
        }))
      });
      if (matches === 1) break;
      matches = Math.floor(matches / 2);
      n += 1;
    }

    rounds[0].matches.forEach((match, index) => {
      match.a = pairs[index][0];
      match.b = pairs[index][1];
      if (match.a == null && match.b != null) {
        match.a = match.b;
        match.b = null;
      }
    });

    const bracket = {
      size: sizeFor(clean.length),
      seats: clean,
      rounds,
      champion: null,
      createdAt: Date.now()
    };
    return propagate(bracket);
  }

  function findMatch(bracket, matchId) {
    if (!bracket) return null;
    for (const round of bracket.rounds) {
      const match = round.matches.find((item) => item.id === matchId);
      if (match) return { round, match };
    }
    return null;
  }

  function applyResult(bracket, matchId, winnerSeat, score) {
    const found = findMatch(bracket, matchId);
    if (!found) return null;
    const { match } = found;
    if (match.a == null || match.b == null || match.winner != null) return null;
    if (winnerSeat !== match.a && winnerSeat !== match.b) return null;
    const out = clone(bracket);
    const target = findMatch(out, matchId).match;
    target.winner = winnerSeat;
    target.score = score || null;
    out.updatedAt = Date.now();
    return propagate(out);
  }

  function matchOfSeat(bracket, seat) {
    if (!bracket) return null;
    for (const round of bracket.rounds) {
      const match = round.matches.find((item) =>
        item.winner == null && item.a != null && item.b != null
        && (item.a === seat || item.b === seat));
      if (match) return match;
    }
    return null;
  }

  function myMatch(bracket, seat) {
    const found = matchOfSeat(bracket, seat);
    if (!found) return null;
    return findMatch(bracket, found.id);
  }

  return {
    build,
    applyResult,
    findMatch,
    matchOfSeat,
    myMatch,
    clone
  };
})();

window.Bracket = Bracket;
