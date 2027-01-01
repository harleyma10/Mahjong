// Mahjong rules. No screen code in here, so a server can run the same file later.
// Tile kinds: 0-8 characters, 9-17 circles, 18-26 bamboo, 27-30 E S W N, 31 red, 32 green, 33 white.
(function (root) {
  'use strict';

  // The starting point values. Each game has its own copy that players can edit.
  const POINTS = {
    base: 15,
    selfDraw: 9,
    sevenPairs: 9,
    oneSuit: 21, // qing yi se: 15 + 21 = 36
    orphans: 135, // shi san yao: 15 + 135 = 150
    kong: 3, // for each kong in the winning hand
    kongDraw: 3, // gang shang kai hua: winning on the tile taken after a kong
    bonusEach: 3, // for each matching bonus tile
    tie: 3, // added to the next win for each tied hand before it
  };
  const RULES = {
    caught: 5, // points for a call-out while the hand is still going
    rounds: 16, // a round ends when East moves on
    bonusTiles: 4,
    bonusNumbers: [[1, 5, 9], [2, 6], [3, 7], [4, 8]], // East, South, West, North
  };

  // Who wins a thrown tile when two players want it.
  const RANK = { win: 3, kong: 2, pong: 2, chow: 1, pass: 0 };

  const suitOf = (k) => (k < 27 ? Math.floor(k / 9) : null);
  const numberOf = (k) => (k < 27 ? (k % 9) + 1 : null);
  const countsOf = (tiles) => {
    const c = new Array(34).fill(0);
    for (const k of tiles) c[k]++;
    return c;
  };

  // Tiles away from winning with 4 sets and a pair. -1 means complete.
  function setsDistance(c, meldCount) {
    const need = 4 - meldCount;
    let best = 2 * need;
    (function walk(i, sets, parts, pair) {
      while (i < 34 && !c[i]) i++;
      const now = 2 * (need - sets) - Math.min(parts, need - sets) - (pair ? 1 : 0);
      if (now < best) best = now;
      if (i >= 34 || best === -1) return;
      const run = i < 27 ? i % 9 : 9;
      if (sets < need) {
        if (c[i] >= 3) { c[i] -= 3; walk(i, sets + 1, parts, pair); c[i] += 3; }
        if (run < 7 && c[i + 1] && c[i + 2]) {
          c[i]--; c[i + 1]--; c[i + 2]--;
          walk(i, sets + 1, parts, pair);
          c[i]++; c[i + 1]++; c[i + 2]++;
        }
      }
      if (c[i] >= 2 && !pair) { c[i] -= 2; walk(i, sets, parts, true); c[i] += 2; }
      if (sets + parts < need) {
        if (c[i] >= 2) { c[i] -= 2; walk(i, sets, parts + 1, pair); c[i] += 2; }
        if (run < 8 && c[i + 1]) { c[i]--; c[i + 1]--; walk(i, sets, parts + 1, pair); c[i]++; c[i + 1]++; }
        if (run < 7 && c[i + 2]) { c[i]--; c[i + 2]--; walk(i, sets, parts + 1, pair); c[i]++; c[i + 2]++; }
      }
      c[i]--; walk(i, sets, parts, pair); c[i]++;
    })(0, 0, 0, false);
    return best;
  }
  // Four of the same tile counts as two pairs.
  const pairsDistance = (c) => 6 - c.reduce((n, x) => n + (x >> 1), 0);
  // Shi san yao: every 1, 9, wind and dragon, plus one more of any of them.
  const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
  const orphansDistance = (c) => 13 - ORPHANS.filter((k) => c[k]).length - (ORPHANS.some((k) => c[k] > 1) ? 1 : 0);

  // Pong pong hu: only pongs, gongs and a pair.
  function pongsDistance(c, meldCount) {
    const need = 4 - meldCount;
    const threes = c.filter((n) => n >= 3).length;
    const twos = c.filter((n) => n === 2).length;
    const pair = twos ? 1 : 0;
    return 2 * (need - threes) - Math.min(twos - pair, need - threes) - pair;
  }

  // Tiles away from the closest hand that is allowed to win:
  //   one suit plus winds and dragons (4 sets and a pair), pong pong hu, 7 pairs in any suits, or shi san yao.
  function distance(c, melds) {
    const suits = new Set(melds.map((m) => suitOf(m.tiles[0])).filter((s) => s !== null));
    let best = 99;
    if (suits.size < 2) {
      for (const s of suits.size ? suits : [0, 1, 2]) {
        best = Math.min(best, setsDistance(c.map((n, k) => (suitOf(k) === null || suitOf(k) === s ? n : 0)), melds.length));
      }
    }
    if (!melds.some((m) => m.type === 'chow')) best = Math.min(best, pongsDistance(c, melds.length));
    if (!melds.length) best = Math.min(best, pairsDistance(c), orphansDistance(c));
    return best;
  }

  function winInfo(tiles, melds) {
    if (tiles.length + melds.length * 3 !== 14) return null;
    const c = countsOf(tiles);
    if (distance(c, melds) !== -1) return null;
    const suits = new Set([...tiles, ...melds.flatMap((m) => m.tiles)].map(suitOf));
    return {
      pairs: !melds.length && pairsDistance(c) === -1,
      orphans: !melds.length && orphansDistance(c) === -1,
      allPongs: !melds.some((m) => m.type === 'chow') && pongsDistance(c, melds.length) === -1,
      oneSuit: suits.size === 1 && !suits.has(null),
    };
  }

  // The concealed part of a winning hand, split the way you would lay it down: sets first, the pair last.
  function groupTiles(tiles, info) {
    const sorted = [...tiles].sort((a, b) => a - b);
    const pairUp = () => sorted.reduce((out, k, i) => (i % 2 ? (out[out.length - 1].push(k), out) : [...out, [k]]), []);
    if (info.pairs) return pairUp();
    if (info.orphans) return sorted.map((k) => [k]);
    const c = countsOf(sorted);
    const sets = (found) => {
      const k = c.findIndex((n) => n > 0);
      if (k < 0) return found;
      const shapes = [[k, k, k]];
      if (k < 27 && k % 9 < 7) shapes.push([k, k + 1, k + 2]);
      for (const shape of shapes) {
        const need = countsOf(shape);
        if (need.some((n, i) => n > c[i])) continue;
        shape.forEach((x) => c[x]--);
        const done = sets([...found, shape]);
        shape.forEach((x) => c[x]++);
        if (done) return done;
      }
      return null;
    };
    for (let p = 0; p < 34; p++) {
      if (c[p] < 2) continue;
      c[p] -= 2;
      const done = sets([]);
      c[p] += 2;
      if (done) return [...done, [p, p]];
    }
    return [sorted];
  }

  class Game {
    constructor(names, rng, points) {
      this.points = { ...POINTS, ...points };
      this.names = names;
      this.rng = rng || Math.random;
      this.scores = [0, 0, 0, 0];
      this.dealer = 0; // the dealer is East
      this.round = 1;
      this.ties = 0;
      this.handNo = 0;
      this.history = []; // every change to the scores, in order
      this.startHand();
    }

    startHand(wall) {
      if (!wall) {
        wall = [];
        for (let k = 0; k < 34; k++) wall.push(k, k, k, k);
        for (let i = wall.length - 1; i > 0; i--) {
          const j = Math.floor(this.rng() * (i + 1));
          [wall[i], wall[j]] = [wall[j], wall[i]];
        }
      }
      this.handNo++;
      this.wall = wall;
      // Which place in the four walls each tile sits, so any of them can be picked up. 0 is taken first.
      this.slots = wall.map((_, i) => wall.length - 1 - i);
      this.hands = [[], [], [], []];
      this.melds = [[], [], [], []];
      this.ponds = [[], [], [], []];
      this.locks = [null, null, null, null];
      // Every cheat this hand, kept secret until somebody calls it out. taken: tiles that can still be put back.
      this.cheats = [];
      this.taken = [[], [], [], []];
      this.thefts = []; // every tile sneaked out of a hand, and what was given back
      this.drawn = null;
      this.last = null;
      this.claims = null;
      this.result = null;
      this.event = null;
      this.breakAt = 0;
      this.fromBack = false;
      this.dice = null;
      this.turn = this.dealer;
      this.phase = 'roll';
    }

    // East rolls two dice. Count that many players to the right, starting with East, to find the wall.
    // Then count the same number of stacks from that wall's right end and deal from there: 4, 4, 4 and 1 each.
    roll() {
      this.dice = [0, 1].map(() => 1 + Math.floor(this.rng() * 6));
      const n = this.dice[0] + this.dice[1];
      const wallSeat = (this.dealer + n - 1) % 4;
      this.breakAt = ((4 - wallSeat) % 4) * 17 + n;
      for (const take of [4, 4, 4, 1]) {
        for (let i = 0; i < 4; i++) {
          for (let j = 0; j < take; j++) this.hands[(this.dealer + i) % 4].push(this.takeWall(this.wall.length - 1));
        }
      }
      this.startDraw(false);
      this.grab('front'); // East's 14th tile is part of the deal
    }

    wind(seat) { return (seat - this.dealer + 4) % 4; }
    record(what, change) { (this.history || (this.history = [])).push({ round: this.round, what, change }); }

    // The player whose turn it is must now take a tile. After a kong it comes from the back end of the wall.
    startDraw(fromBack) {
      this.drawn = null;
      this.fromBack = fromBack;
      this.afterKong = false; // true once the replacement tile for a kong is in hand
      // The last tiles are never drawn. They are the winner's bonus tiles.
      if (this.wall.length <= RULES.bonusTiles) {
        this.phase = 'over';
        this.result = { winner: null };
        this.record('Tie', [0, 0, 0, 0]);
        return;
      }
      this.phase = 'draw';
    }

    grab(end) {
      const back = end === 'back';
      this.drawn = this.takeWall(back ? this.backIndex() : this.wall.length - 1);
      this.afterKong = back && this.fromBack;
      this.phase = 'discard';
    }

    allTiles(seat) {
      return seat === this.turn && this.drawn !== null ? [...this.hands[seat], this.drawn] : [...this.hands[seat]];
    }

    // Suits already laid down in a pong or kong.
    takenSuits(seat) {
      return this.melds[seat].filter((m) => m.type !== 'chow').map((m) => suitOf(m.tiles[0])).filter((s) => s !== null);
    }

    // What a player may do now. Each entry can be passed straight to act().
    options(seat) {
      if (this.phase === 'claim') {
        const claim = this.claims[seat];
        return claim && !claim.answer ? claim.options : [];
      }
      if (seat !== this.turn) return [];
      if (this.phase === 'roll') return [{ type: 'roll' }];
      if (this.phase === 'draw') {
        // Nothing stops you from taking the wrong end or forgetting to take a tile. That is cheating if called out.
        return [{ type: 'draw', end: 'front' }, { type: 'draw', end: 'back' }, ...[...new Set(this.hands[seat])].map((kind) => ({ type: 'discard', kind }))];
      }
      if (this.phase !== 'discard') return [];
      const out = [];
      const tiles = this.allTiles(seat);
      if (this.drawn !== null) {
        if (winInfo(tiles, this.melds[seat])) out.push({ type: 'win' });
        if (this.wall.length > RULES.bonusTiles) {
          const lock = this.locks[seat];
          countsOf(tiles).forEach((n, k) => {
            if (lock !== null && suitOf(k) !== null && suitOf(k) !== lock) return;
            if (n === 4 || (n && this.melds[seat].some((m) => m.type === 'pong' && m.tiles[0] === k))) out.push({ type: 'kong', kind: k });
          });
        }
      }
      for (const k of new Set(tiles)) out.push({ type: 'discard', kind: k });
      return out;
    }

    claimOptions(seat, from, k) {
      const out = [];
      const hand = this.hands[seat];
      const c = countsOf(hand);
      const s = suitOf(k);
      if (winInfo([...hand, k], this.melds[seat])) out.push({ type: 'win' });
      const lock = this.locks[seat];
      if (s !== null && lock !== null && lock !== s) return out;
      if (c[k] >= 3 && this.wall.length > RULES.bonusTiles) out.push({ type: 'kong', kind: k });
      if (c[k] >= 2) out.push({ type: 'pong' });
      if (s !== null && seat === (from + 1) % 4 && this.takenSuits(seat).every((x) => x === s)) {
        for (let first = k - 2; first <= k; first++) {
          if (first < s * 9 || first + 2 >= (s + 1) * 9) continue;
          const use = [first, first + 1, first + 2].filter((x) => x !== k);
          if (use.every((x) => c[x])) out.push({ type: 'chow', use });
        }
      }
      return out;
    }

    takeWall(i) {
      this.slots.splice(i, 1);
      return this.wall.splice(i, 1)[0];
    }
    // From the back you take the top tile of the last stack first.
    backIndex() {
      return this.slots[1] === this.slots[0] - 1 && this.slots[1] % 2 === 0 ? 1 : 0;
    }

    // Moves that break the rules of play. Nothing stops you, but each one is remembered in case you are called out.
    note(seat, what, more) { this.cheats.push({ by: seat, what, ...more }); }
    strayMove(seat, action) {
      if (this.phase !== 'draw' && this.phase !== 'discard') return false;
      const myDraw = this.phase === 'draw' && seat === this.turn;
      if (action.type === 'discard') {
        // Throwing out of turn. (On your own turn the usual rules apply.)
        const i = this.hands[seat].indexOf(action.kind);
        if (seat === this.turn || i < 0) return false;
        this.hands[seat].splice(i, 1);
        this.ponds[seat].push(action.kind);
        this.note(seat, 'throw', { kind: action.kind });
        return true;
      }
      if (action.type !== 'draw' || this.wall.length <= RULES.bonusTiles) return false;
      let i = -1;
      if (action.end === 'front') i = this.wall.length - 1;
      else if (action.end === 'back') i = this.backIndex();
      else if (action.end === 'any') i = this.slots.indexOf(action.slot);
      if (i < 0 || i >= this.wall.length) return false;
      const middle = i !== this.wall.length - 1 && i !== this.backIndex();
      const proper = i === (this.fromBack ? this.backIndex() : this.wall.length - 1);
      if (myDraw && proper && action.end !== 'any') return false;
      const slot = this.slots[i];
      const kind = this.takeWall(i);
      if (!myDraw || !proper) {
        const id = this.thefts.push({ by: seat, from: -1, took: kind, gave: null, caught: false }) - 1;
        if (!myDraw) this.note(seat, 'turn', { id });
        if (middle) this.note(seat, 'middle', { id });
        else if (myDraw && !proper) this.note(seat, 'end', { id });
        this.taken[seat].push({ kind, slot, id });
      }
      if (myDraw) {
        this.afterKong = this.fromBack && proper;
        this.drawn = kind;
        this.phase = 'discard';
      } else {
        this.hands[seat].push(kind);
        if (this.phase === 'draw') this.startDraw(this.fromBack); // that may have been the last tile
      }
      return true;
    }

    // Sneaking a tile out of someone's hand. No permission needed.
    takeFrom(by, from, index) {
      if (!this.live() || by === from || !this.canTake(from, index)) return false;
      const kind = this.hands[from].splice(index, 1)[0];
      this.hands[by].push(kind);
      const id = this.thefts.push({ by, from, took: kind, gave: null, caught: false }) - 1;
      this.note(by, 'hand:' + from, { id });
      this.taken[by].push({ kind, from, index, id });
      this.refreshClaims();
      return true;
    }
    // Taking a tile back out of the thrown tiles. Its spot stays empty.
    takeThrown(by, from, index) {
      if (!this.live() || ![0, 1, 2, 3].includes(from) || !Number.isInteger(index)) return false;
      // The tile being claimed right now stays put until that is settled.
      if (this.phase === 'claim' && from === this.last.from && index === this.ponds[from].length - 1) return false;
      const kind = this.ponds[from][index];
      if (typeof kind !== 'number') return false;
      this.ponds[from][index] = null;
      this.hands[by].push(kind);
      const id = this.thefts.push({ by, from: -1, took: kind, gave: null, caught: false }) - 1;
      this.note(by, 'pond', { id });
      this.taken[by].push({ kind, pond: from, index, id });
      this.refreshClaims();
      return true;
    }
    // A hand is being played, so tiles can be sneaked and swapped.
    live() { return this.phase === 'draw' || this.phase === 'discard' || this.phase === 'claim'; }
    // Hands changed while a thrown tile was up for grabs: work out again who can have it.
    refreshClaims() {
      if (this.phase !== 'claim') return;
      const { from, kind } = this.last;
      for (let i = 1; i < 4; i++) {
        const seat = (from + i) % 4, had = this.claims[seat];
        const options = this.claimOptions(seat, from, kind);
        if (!options.length) { delete this.claims[seat]; continue; }
        const a = had && had.answer;
        const answer = a && (a.type === 'pass' ? a : options.find((o) => o.type === a.type && String(o.use) === String(a.use))) || null;
        this.claims[seat] = { options, answer };
      }
      if (!Object.keys(this.claims).length) this.nextTurn();
      else if (this.decided()) this.settleClaims();
    }
    canTake(from, index) {
      return [0, 1, 2, 3].includes(from) && Number.isInteger(index) && index >= 0 && index < this.hands[from].length && this.hands[from].length > 1;
    }

    holds(seat, kind) { return this.allTiles(seat).includes(kind); }
    remove(seat, kind) {
      if (seat === this.turn && this.drawn === kind) this.drawn = null;
      else this.take(seat, kind);
    }

    // The last tile you sneaked, if you still hold it.
    borrowed(seat) {
      const t = this.taken[seat][this.taken[seat].length - 1];
      if (!t || !this.live()) return null;
      return this.holds(seat, t.kind) ? t : null;
    }
    // Back where it came from. It still counts as cheating.
    putBack(seat) {
      const t = this.borrowed(seat);
      return !!t && this.returnTile(seat, this.taken[seat].length - 1, t.kind);
    }
    // Put a tile into the exact spot you took one from. It doesn't have to be the same tile.
    // spot: { to: seat } for a hand, { pond: seat, index } for a thrown tile, { slot } for the wall.
    giveBack(by, spot, kind) {
      if (!spot || typeof spot !== 'object') return false;
      const n = this.taken[by].map((t) => (spot.to !== undefined ? t.from === spot.to
        : spot.pond !== undefined ? t.pond === spot.pond && t.index === spot.index : t.slot !== undefined && t.slot === spot.slot)).lastIndexOf(true);
      return n >= 0 && this.returnTile(by, n, kind);
    }
    returnTile(by, n, kind) {
      if (!this.live() || !this.holds(by, kind)) return false;
      const [t] = this.taken[by].splice(n, 1);
      const instead = by === this.turn && this.drawn === t.kind && t.slot !== undefined; // it was standing in for your draw
      this.remove(by, kind);
      if (t.from !== undefined) this.hands[t.from].splice(t.index, 0, kind);
      else if (t.pond !== undefined) this.ponds[t.pond][t.index] = kind;
      else {
        const i = this.slots.findIndex((s) => s < t.slot);
        const at = i < 0 ? this.slots.length : i;
        this.wall.splice(at, 0, kind);
        this.slots.splice(at, 0, t.slot);
        if (instead) { this.keepDrawn(by); this.phase = 'draw'; }
      }
      this.thefts[t.id].gave = kind;
      this.refreshClaims();
      return true;
    }

    // Called out while the hand is still going: "you messed with my tiles!"
    // Right: they give the tile back and pay you. Wrong: you pay them.
    catchThief(victim, who) {
      if (!this.live() || victim === who || ![0, 1, 2, 3].includes(who)) return null;
      const id = this.thefts.map((t) => t.by === who && t.from === victim && !t.caught && t.gave !== t.took).lastIndexOf(true);
      const right = id >= 0;
      if (right) {
        const t = this.thefts[id];
        t.caught = true;
        if (this.holds(who, t.took)) {
          this.remove(who, t.took);
          this.hands[victim].push(t.took);
          if (t.gave !== null && this.holds(victim, t.gave)) {
            this.remove(victim, t.gave);
            this.hands[who].push(t.gave);
          }
        }
        this.taken[who] = this.taken[who].filter((x) => x.id !== id);
        this.cheats = this.cheats.filter((c) => c.id !== id); // paid for, so it can't be called again
      }
      this.refreshClaims();
      const [payer, payee] = right ? [who, victim] : [victim, who];
      this.scores[payer] -= RULES.caught;
      this.scores[payee] += RULES.caught;
      this.record(right ? `${this.names[victim]} caught ${this.names[who]}` : `Wrong call: ${this.names[victim]} on ${this.names[who]}`, [0, 1, 2, 3].map((s) => (s === payee ? RULES.caught : s === payer ? -RULES.caught : 0)));
      return { by: victim, who, right, amount: RULES.caught };
    }

    // "You cheated!" Right: they pay you. Wrong: you pay them. The amount is this hand's winning total.
    accuse(by, who, what) {
      if (this.phase !== 'over' || by === who || ![0, 1, 2, 3].includes(who) || typeof what !== 'string') return null;
      // The video review: exactly what the log shows for the thing you named.
      const review = this.cheats.filter((c) => c.by === who && c.what === what)
        .map((c) => (c.id === undefined ? { took: c.kind } : { took: this.thefts[c.id].took, gave: this.thefts[c.id].gave }));
      const right = review.length > 0;
      const amount = this.result.total || this.points.base;
      const [payer, payee] = right ? [who, by] : [by, who];
      this.scores[payer] -= amount;
      this.scores[payee] += amount;
      this.record(right ? `${this.names[by]} caught ${this.names[who]}` : `Wrong call: ${this.names[by]} on ${this.names[who]}`, [0, 1, 2, 3].map((s) => (s === payee ? amount : s === payer ? -amount : 0)));
      return { by, who, what, right, amount, review };
    }

    act(seat, action) {
      if (this.strayMove(seat, action)) return true;
      const same = (o) => o.type === action.type && o.kind === action.kind && o.end === action.end && String(o.use) === String(action.use);
      const options = this.options(seat);
      const passing = this.phase === 'claim' && action.type === 'pass' && options.length > 0;
      const legal = passing ? { type: 'pass' } : options.find(same);
      if (!legal) throw new Error('Not allowed: seat ' + seat + ' ' + JSON.stringify(action));
      action = legal; // from here on use our own copy of the move, never what the player sent
      if (this.phase === 'claim') {
        this.claims[seat].answer = action;
        if (this.decided()) this.settleClaims();
        return;
      }
      if (action.type === 'roll') this.roll();
      else if (action.type === 'draw') this.grab(action.end);
      else if (action.type === 'win') this.finish(seat, null);
      else if (action.type === 'kong') this.ownKong(seat, action.kind);
      else this.discard(seat, action.kind);
    }

    take(seat, k) {
      const i = this.hands[seat].indexOf(k);
      this.hands[seat].splice(i, 1);
    }

    keepDrawn(seat) {
      if (this.drawn !== null) this.hands[seat].push(this.drawn);
      this.drawn = null;
    }

    discard(seat, k) {
      if (this.phase === 'draw') this.note(seat, 'nodraw');
      this.keepDrawn(seat);
      this.take(seat, k);
      this.ponds[seat].push(k);
      this.last = { kind: k, from: seat };
      this.event = null;
      this.claims = {};
      for (let i = 1; i < 4; i++) {
        const other = (seat + i) % 4;
        const options = this.claimOptions(other, seat, k);
        if (options.length) this.claims[other] = { options, answer: null };
      }
      this.phase = 'claim';
      if (!Object.keys(this.claims).length) this.nextTurn();
    }

    nextTurn() {
      this.claims = null;
      this.turn = (this.last.from + 1) % 4;
      this.startDraw(false);
    }

    // True once nobody still thinking could beat the best answer so far, so a pong never waits for someone deciding to eat.
    decided() {
      let best = 0;
      let bestAt = 4;
      const open = [];
      for (let i = 1; i < 4; i++) {
        const claim = this.claims[(this.last.from + i) % 4];
        if (!claim) continue;
        if (!claim.answer) open.push([Math.max(...claim.options.map((o) => RANK[o.type])), i]);
        else if (RANK[claim.answer.type] > best) { best = RANK[claim.answer.type]; bestAt = i; }
      }
      return open.every(([rank, i]) => rank < best || (rank === best && i > bestAt));
    }

    // Win beats pong and kong, which beat eating. Ties go to the next player in turn order.
    settleClaims() {
      const { from, kind } = this.last;
      let best = null;
      for (let i = 1; i < 4; i++) {
        const seat = (from + i) % 4;
        const answer = this.claims[seat] && this.claims[seat].answer;
        if (answer && RANK[answer.type] > (best ? RANK[best.answer.type] : 0)) best = { seat, answer };
      }
      if (!best) return this.nextTurn();
      const { seat, answer } = best;
      this.claims = null;
      if (answer.type === 'win') return this.finish(seat, from);
      this.ponds[from].pop();
      this.last = null;
      const use = answer.type === 'chow' ? answer.use : new Array(answer.type === 'kong' ? 3 : 2).fill(kind);
      use.forEach((k) => this.take(seat, k));
      this.melds[seat].push({ type: answer.type, tiles: [...use, kind].sort((a, b) => a - b), from });
      if (answer.type === 'chow') this.locks[seat] = suitOf(kind);
      this.event = { seat, type: answer.type };
      this.turn = seat;
      this.drawn = null;
      this.phase = 'discard';
      if (answer.type === 'kong') this.startDraw(true);
    }

    ownKong(seat, k) {
      this.keepDrawn(seat);
      const pong = this.melds[seat].find((m) => m.type === 'pong' && m.tiles[0] === k);
      if (pong) {
        this.take(seat, k);
        pong.type = 'kong';
        pong.tiles.push(k);
      } else {
        for (let i = 0; i < 4; i++) this.take(seat, k);
        this.melds[seat].push({ type: 'kong', tiles: [k, k, k, k], from: null });
      }
      this.event = { seat, type: 'kong' };
      this.startDraw(true);
    }

    finish(seat, from) {
      const selfDraw = from === null;
      const winTile = selfDraw ? this.drawn : this.last.kind;
      const info = winInfo([...this.hands[seat], winTile], this.melds[seat]);
      const lines = [{ label: info.allPongs ? 'Win, pong pong hu' : 'Win', points: this.points.base }];
      if (info.oneSuit) lines.push({ label: 'Qing yi se (one suit)', points: this.points.oneSuit });
      if (info.orphans) lines.push({ label: 'Shi san yao', points: this.points.orphans });
      if (info.pairs) lines.push({ label: '7 pairs', points: this.points.sevenPairs });
      if (selfDraw) lines.push({ label: 'Self draw', points: this.points.selfDraw });
      if (selfDraw && this.afterKong) lines.push({ label: 'Gang shang kai hua', points: this.points.kongDraw });
      const kongs = this.melds[seat].filter((m) => m.type === 'kong').length;
      if (kongs) lines.push({ label: 'Kong' + (kongs > 1 ? ', ' + kongs + ' x ' + this.points.kong : ''), points: kongs * this.points.kong });
      if (this.ties) lines.push({ label: 'After ' + (this.ties > 1 ? this.ties + ' ties' : 'a tie'), points: this.ties * this.points.tie });
      const wind = this.wind(seat);
      const numbers = RULES.bonusNumbers[wind];
      const bonus = [];
      while (bonus.length < RULES.bonusTiles && this.wall.length) {
        const kind = this.takeWall(this.wall.length - 1);
        bonus.push({ kind, hit: numbers.includes(numberOf(kind)) });
      }
      const hits = bonus.filter((b) => b.hit).length;
      if (hits) lines.push({ label: 'Bonus tiles, ' + hits + ' x ' + this.points.bonusEach, points: hits * this.points.bonusEach });
      const total = lines.reduce((n, l) => n + l.points, 0);
      const change = [0, 0, 0, 0];
      for (let s = 0; s < 4; s++) {
        if (s !== seat && (selfDraw || s === from)) { change[s] -= total; change[seat] += total; }
      }
      change.forEach((n, s) => { this.scores[s] += n; });
      this.record(`${this.names[seat]} won${selfDraw ? ' (self draw)' : ''}`, change);
      this.phase = 'over';
      this.event = { seat, type: 'win' };
      this.result = { winner: seat, from, selfDraw, winTile, groups: groupTiles([...this.hands[seat], winTile], info), hand: [...this.hands[seat]].sort((a, b) => a - b), melds: this.melds[seat], wind, numbers, bonus, lines, total, change };
    }

    // East stays after winning or after a tie. Otherwise it goes to the player on East's right.
    eastMoves() { return this.phase === 'over' && this.result.winner !== null && this.result.winner !== this.dealer; }
    finished() { return this.round === RULES.rounds && this.eastMoves(); }

    nextHand() {
      if (this.phase !== 'over') throw new Error('Hand is still going');
      if (this.finished()) throw new Error('The game is over');
      const { winner } = this.result;
      this.ties = winner === null ? this.ties + 1 : 0;
      if (this.eastMoves()) {
        this.dealer = (this.dealer + 1) % 4;
        this.round++;
      }
      this.startHand();
    }

    // Only what this player is allowed to see. The screen and the bots use this.
    view(me) {
      return {
        me,
        phase: this.phase,
        turn: this.turn,
        dealer: this.dealer,
        handNo: this.handNo,
        round: this.round,
        dice: this.dice,
        finished: this.finished(),
        history: this.history || [],
        wallCount: this.wall.length,
        wallSlots: [...(this.slots || [])].reverse().slice(0, this.wall.length),
        breakAt: this.breakAt,
        fromBack: this.fromBack,
        last: this.last,
        event: this.event,
        result: this.result,
        hand: [...this.hands[me]],
        drawn: this.turn === me ? this.drawn : null,
        options: this.options(me),
        canPutBack: !!this.borrowed(me),
        owes: this.taken[me].map((t) => (t.from !== undefined ? { to: t.from } : t.pond !== undefined ? { pond: t.pond, index: t.index } : { slot: t.slot })), // empty spots you can fill
        seats: [0, 1, 2, 3].map((s) => ({
          name: this.names[s],
          wind: this.wind(s),
          score: this.scores[s],
          lock: this.locks[s],
          count: this.hands[s].length,
          hasDrawn: this.turn === s && this.drawn !== null,
          melds: this.melds[s],
          pond: this.ponds[s],
        })),
      };
    }
  }

  // A bot picks from its own view, so it can't peek at other hands.
  function botMove(view) {
    const { options, hand, drawn, me } = view;
    const find = (t) => options.find((o) => o.type === t);
    if (find('win')) return find('win');
    if (find('roll')) return find('roll');
    if (view.phase === 'draw') return { type: 'draw', end: view.fromBack ? 'back' : 'front' };
    const melds = view.seats[me].melds;
    const tiles = drawn !== null ? [...hand, drawn] : hand;
    const c = countsOf(tiles);
    const afterBestDiscard = (m) => {
      let best = 99;
      for (let k = 0; k < 34; k++) if (c[k]) { c[k]--; best = Math.min(best, distance(c, m)); c[k]++; }
      return best;
    };

    if (view.phase === 'claim') {
      const now = distance(c, melds);
      let pick = { type: 'pass' };
      let best = now;
      for (const o of options) {
        const k = view.last.kind;
        const use = o.type === 'chow' ? o.use : new Array(o.type === 'kong' ? 3 : 2).fill(k);
        use.forEach((x) => c[x]--);
        const after = [...melds, { type: o.type, tiles: [...use, k] }];
        const d = o.type === 'kong' ? distance(c, after) - 0.5 : afterBestDiscard(after);
        use.forEach((x) => c[x]++);
        if (d < best) { best = d; pick = o; }
      }
      return pick;
    }

    const now = afterBestDiscard(melds);
    for (const o of options.filter((x) => x.type === 'kong')) {
      const n = c[o.kind];
      c[o.kind] = 0;
      const d = distance(c, n === 4 ? [...melds, { type: 'kong', tiles: [o.kind] }] : melds);
      c[o.kind] = n;
      if (d <= now) return o;
    }
    const seen = countsOf([...tiles, ...view.seats.flatMap((s) => [...s.pond, ...s.melds.flatMap((m) => m.tiles)])]);
    let pick = null;
    let bestScore = -1;
    for (const o of options.filter((x) => x.type === 'discard')) {
      c[o.kind]--;
      if (distance(c, melds) === now) {
        let useful = 0;
        for (let k = 0; k < 34; k++) {
          if (seen[k] >= 4) continue;
          c[k]++;
          if (distance(c, melds) < now) useful += 4 - seen[k];
          c[k]--;
        }
        if (useful > bestScore) { bestScore = useful; pick = o; }
      }
      c[o.kind]++;
    }
    return pick;
  }

  const api = { RULES, POINTS, Game, botMove, winInfo, distance, countsOf, suitOf, numberOf };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Mahjong = api;
})(typeof self !== 'undefined' ? self : this);
