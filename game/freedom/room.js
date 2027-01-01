// One mahjong table: seats, turn clocks, bots and what each player is allowed to see.
// The online server runs this. Playing alone against bots runs the same file in the browser.
(function (root) {
  'use strict';
  const { Game, botMove, POINTS } = typeof module !== 'undefined' ? require('./engine.js') : root.Mahjong;

  const WAIT = 30000; // thinking time after pressing Wait. Turns themselves have no time limit.
  const BOT_NAMES = ['Ana', 'Leo', 'Ming', 'Jun'];
  const ONLINE = { claim: 5000, pause: 2000, bot: 800, botClaim: 1300, deal: 4700, next: Infinity };
  const ALONE = { claim: 5000, pause: 1300, bot: 750, botClaim: 1300, deal: 4700, next: Infinity };
  const INSTANT = { claim: Infinity, pause: 0, bot: 0, botClaim: 0, deal: 0, next: Infinity };

  function secureRandom() {
    return crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
  }
  const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, '').trim().slice(0, 12);

  class Room {
    // io: send(seat, message), now(), setTimer(ms or null), save()
    constructor(io, { code = null, alone = false, instant = false, rng = secureRandom } = {}) {
      this.io = io;
      this.rng = rng;
      this.speed = instant ? INSTANT : alone ? ALONE : ONLINE;
      this.waitTime = instant ? Infinity : WAIT;
      this.s = {
        code, alone, phase: 'lobby', seats: [null, null, null, null], host: null, points: { ...POINTS },
        throws: 0, calls: 0, thrownAt: 0, readyAt: 0, turnKey: '', waits: {}, overAt: 0, ready: [], pausedAt: null, notice: null,
      };
      this.game = null;
    }

    // ---------- saving, so a server restart doesn't lose the game ----------
    toJSON() {
      const { rng, ...game } = this.game || {};
      return { s: this.s, game: this.game ? game : null };
    }
    restore(data) {
      this.s = data.s;
      if (data.game) this.game = Object.assign(Object.create(Game.prototype), data.game, { rng: this.rng });
      this.s.seats.forEach((p) => { if (p && !p.bot) p.online = false; });
      if (this.s.pausedAt === null) this.s.pausedAt = this.io.now();
    }

    // ---------- people ----------
    isBot(seat) { return this.s.seats[seat].bot; }
    anyoneHere() { return this.s.seats.some((p) => p && !p.bot && p.online); }
    // Somebody is gone in the middle of a game. Nothing moves until they are back.
    missing() { return this.s.phase === 'play' && this.s.seats.some((p) => p && !p.bot && !p.online); }
    fixHost() {
      const h = this.s.seats[this.s.host];
      if (h && !h.bot && h.online) return;
      const next = this.s.seats.findIndex((p) => p && !p.bot && p.online);
      if (next >= 0) this.s.host = next;
    }

    // token: the seat this tab had. saved: the last seat this browser had, which only counts while nobody is using it.
    join(name, token, saved, icon) {
      const { seats, phase } = this.s;
      let seat = token ? seats.findIndex((p) => p && p.token === token) : -1;
      if (seat < 0 && saved) seat = seats.findIndex((p) => p && !p.online && p.token === saved);
      if (seat < 0) {
        if (phase === 'lobby') {
          seat = seats.findIndex((p) => !p);
          if (seat < 0) seat = seats.findIndex((p) => !p.online);
        } else seat = seats.findIndex((p) => p && p.bot);
        if (seat < 0) return { error: 'This room is full.' };
        const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
        const before = seats[seat];
        seats[seat] = { name: cleanName(name) || 'Player ' + (seat + 1), token: id, bot: false, online: true };
        if (this.game) {
          this.game.names[seat] = seats[seat].name;
          this.announce(`${seats[seat].name} joined and took ${before.name}'s seat from the bot`);
        }
      }
      seats[seat].online = true;
      // Profile picture, chosen on the home screen.
      if (Number.isInteger(icon) && icon >= 0 && icon < 24) seats[seat].icon = icon;
      this.fixHost();
      this.resume();
      this.changed();
      return { seat, token: seats[seat].token };
    }

    // The connection dropped. Their seat waits for them.
    drop(seat) {
      const p = this.s.seats[seat];
      if (!p || p.bot) return;
      p.online = false;
      this.fixHost();
      if (this.missing() || !this.anyoneHere()) this.pause();
      this.changed();
    }

    leave(seat) {
      if (this.s.phase !== 'lobby') return this.drop(seat);
      this.s.seats[seat] = null;
      this.fixHost();
      if (!this.anyoneHere()) this.pause();
      this.changed();
    }

    // In the waiting room you can move to any free seat. Seat 0 is East.
    sit(seat, to) {
      const { s } = this;
      if (s.phase !== 'lobby' || ![0, 1, 2, 3].includes(to) || to === seat || (s.seats[to] && s.seats[to].online)) return;
      s.seats[to] = s.seats[seat];
      s.seats[seat] = null;
      if (s.host === seat) s.host = to;
      if (this.io.moved) this.io.moved(seat, to);
    }

    pause() { if (this.s.pausedAt === null) this.s.pausedAt = this.io.now(); }
    resume() {
      const { s } = this;
      if (s.pausedAt === null || this.missing()) return;
      const gap = this.io.now() - s.pausedAt;
      for (const k of ['thrownAt', 'readyAt', 'overAt']) if (s[k]) s[k] += gap;
      for (const k of Object.keys(s.waits)) s.waits[k] += gap;
      s.pausedAt = null;
    }

    // ---------- messages from a player ----------
    handle(seat, m) {
      const { s } = this;
      const host = seat === s.host;
      if (!m || typeof m !== 'object') return;
      if (m.t === 'start' && host && s.phase === 'lobby') this.start();
      else if (m.t === 'again' && host && s.phase === 'play' && this.game.finished()) this.toLobby();
      else if (m.t === 'sit') this.sit(seat, m.seat);
      else if (m.t === 'end' && host && this.missing()) { this.toLobby(); this.resume(); }
      else if (m.t === 'reveal' && this.overShown()) s.revealed = true;
      else if (m.t === 'clear' && this.game && this.game.phase !== 'roll') s.diceCleared = true;
      else if (m.t === 'act') this.playerAct(seat, m.action);
      else if (m.t === 'take') { if (this.canSneak()) this.game.takeFrom(seat, m.from, m.index); }
      else if (m.t === 'putback') { if (this.canSneak()) this.game.putBack(seat); }
      else if (m.t === 'accuse') this.accuse(seat, m.who, m.what);
      else if (m.t === 'give') { if (this.canSneak()) this.game.giveBack(seat, m.spot, m.kind); }
      else if (m.t === 'takethrown') { if (this.canSneak()) this.game.takeThrown(seat, m.from, m.index); }
      else if (m.t === 'catch') this.catchThief(seat, m.who);
      else if (m.t === 'wait') this.wait(seat);
      else if (m.t === 'layout' && this.game) this.setLayout(seat, m.spots);
      else if (m.t === 'next' && this.overShown() && !this.game.finished()) { if (!s.ready.includes(seat)) s.ready.push(seat); }
      else if (m.t === 'points' && host) this.setPoints(seat, m);
      else if (m.t === 'pause' && s.alone) { if (m.on) this.pause(); else this.resume(); }
      else if (m.t !== 'hello') return;
      this.changed();
    }

    toLobby() {
      const { s } = this;
      s.phase = 'lobby';
      s.notice = null;
      s.seats = s.seats.map((p) => (p && !p.bot && p.online ? p : null));
      this.game = null;
    }

    start() {
      const { s } = this;
      s.seats = s.seats.map((p) => (p && p.online ? p : null));
      const spare = BOT_NAMES.filter((n) => !s.seats.some((p) => p && p.name === n));
      s.seats = s.seats.map((p) => p || { name: spare.shift(), token: null, bot: true, online: true });
      this.game = new Game(s.seats.map((p) => p.name), this.rng, s.points);
      s.phase = 'play';
      this.newHand();
    }

    newHand() {
      Object.assign(this.s, { ready: [], accusations: [], layouts: {}, revealed: false, diceCleared: false, overAt: 0, thrownAt: 0, readyAt: 0, waits: {}, turnKey: '' });
      Object.assign(this.game.points, this.s.points);
    }

    // Everyone is told about every change. Online, new values start with the next hand.
    setPoints(seat, { points, scores }) {
      const { s, game } = this;
      const whole = (n, min) => Number.isInteger(n) && n >= min && n <= 99999;
      const said = [];
      const edited = [0, 0, 0, 0];
      for (const k of Object.keys(POINTS)) {
        if (points && whole(points[k], 0) && points[k] !== s.points[k]) { s.points[k] = points[k]; said.push('points'); }
      }
      if (game && Array.isArray(scores)) {
        scores.slice(0, 4).forEach((n, i) => { if (whole(n, -99999) && n) { game.scores[i] += n; edited[i] = n; said.push(`${game.names[i]} ${n > 0 ? '+' : ''}${n}`); } });
      }
      if (edited.some(Boolean)) game.record(`Edited by ${s.seats[seat].name}`, edited);
      if (game && s.alone) Object.assign(game.points, s.points);
      if (!said.length) return;
      const what = [...new Set(said)].map((x) => (x === 'points' ? 'the point values' + (game && !s.alone ? ' from the next hand' : '') : x)).join(', ');
      this.announce(`${s.seats[seat].name} changed ${what}`);
    }
    announce(text) { this.s.notice = { id: (this.s.notice ? this.s.notice.id : 0) + 1, text }; }

    // Sneaking is silent: nothing is announced.
    canSneak() { return !!this.game && this.s.pausedAt === null && this.io.now() >= this.s.readyAt; }
    catchThief(by, who) {
      if (!this.canSneak()) return;
      const result = this.game.catchThief(by, who);
      if (!result) return;
      const { names } = this.game;
      this.announce(result.right ? `${names[by]} caught ${names[who]} messing with their tiles! ${result.amount} points to ${names[by]}`
        : `Wrong call by ${names[by]} on ${names[who]}. ${result.amount} points to ${names[who]}`);
    }

    // One call-out each per hand, and each cheat only pays out once.
    accuse(by, who, what) {
      const { s, game } = this;
      if (!this.overShown()) return;
      const said = s.accusations || (s.accusations = []);
      if (said.some((a) => a.by === by || (a.right && a.who === who && a.what === what))) return;
      const result = game.accuse(by, who, what);
      if (!result) return;
      said.push(result);
      this.announce(`${game.names[by]} called out ${game.names[who]}: ${result.right ? 'caught!' : 'wrong!'}`);
    }

    // How a player's tiles are standing. Only positions, never which tile is which face.
    setLayout(seat, spots) {
      const fine = (p) => Array.isArray(p) && p.length === 4 && p.every(Number.isFinite) && Math.abs(p[0]) <= 12 && p[1] >= 0 && p[1] <= 13 && Number.isInteger(p[2]) && p[2] >= 0 && p[2] <= 20;
      const layouts = this.s.layouts || (this.s.layouts = {});
      if (Array.isArray(spots) && spots.length <= 24 && spots.every(fine)) layouts[seat] = spots.map((p) => [...p]);
      else delete layouts[seat];
    }

    wait(seat) {
      if (!this.game || this.game.phase !== 'claim' || this.s.waits[seat]) return;
      if (this.game.options(seat).length && !this.nextUp(seat)) this.s.waits[seat] = this.io.now() + this.waitTime;
    }

    playerAct(seat, a) {
      if (!this.game || !a || typeof a !== 'object' || this.s.pausedAt !== null) return;
      // Nobody can move while a thrown tile is still up for grabs, or while the tiles are being dealt.
      if (this.game.phase !== 'claim' && (this.tileUp() || this.io.now() < this.s.readyAt)) return;
      const action = { type: a.type };
      for (const k of ['kind', 'end', 'use', 'slot']) if (a[k] !== undefined) action[k] = a[k];
      try { this.act(seat, action); } catch { /* too late or not allowed: they get the current state back */ }
    }

    act(seat, action) {
      const { s, game } = this;
      const event = game.event;
      const handBefore = game.last;
      if (game.act(seat, action)) return; // an out-of-turn move: the game carries on as it was
      const now = this.io.now();
      if (action.type === 'roll') s.readyAt = now + this.speed.deal;
      if (action.type === 'discard') { s.throws++; s.thrownAt = now; s.waits = {}; }
      if (game.event && game.event !== event) s.calls++;
      // Somebody took the tile, so there is nothing left to wait for.
      if (handBefore && game.phase !== 'claim' && (game.last === null || (game.result && game.result.winner !== null))) s.thrownAt = 0;
    }

    // ---------- the clock ----------
    // The player who draws next has no countdown: nobody can go on until they decide anyway.
    nextUp(seat) { return seat === (this.game.last.from + 1) % 4; }
    // True while a thrown tile is in the middle. It lasts the same for every throw, so a pause gives nothing away.
    tileUp() {
      const { game, s } = this;
      return !!game.last && (game.phase === 'claim' || (s.thrownAt > 0 && this.io.now() < s.thrownAt + this.speed.pause));
    }
    overShown() { return !!this.game && this.game.phase === 'over' && !this.tileUp(); }

    changed() {
      this.run();
      this.broadcast();
      this.io.save();
    }
    tick() { this.changed(); }

    run() {
      this.due = Infinity;
      if (this.s.phase === 'play' && this.s.pausedAt === null) {
        for (let i = 0; i < 2000 && this.step(); i++) this.due = Infinity;
      }
      this.io.setTimer(this.due === Infinity ? null : Math.max(0, this.due - this.io.now()));
    }
    // True once that moment has come. Until then the timer is set for it.
    reached(time) {
      if (this.io.now() >= time) return true;
      this.due = Math.min(this.due, time);
      return false;
    }

    // Does the next thing that is due. Returns false when there is nothing to do yet.
    step() {
      const { s, game, speed } = this;
      if (game.phase === 'claim') {
        for (const seat of Object.keys(game.claims).map(Number)) {
          if (game.claims[seat].answer) continue;
          if (this.isBot(seat)) {
            if (this.reached(s.thrownAt + speed.botClaim)) { this.act(seat, botMove(game.view(seat))); return true; }
          } else if (!this.nextUp(seat) && this.reached(s.waits[seat] || s.thrownAt + speed.claim)) { this.act(seat, { type: 'pass' }); return true; }
        }
        return false;
      }
      if (this.tileUp()) { this.reached(s.thrownAt + speed.pause); return false; }
      if (game.phase === 'over') {
        if (!s.overAt) s.overAt = this.io.now();
        if (game.finished()) return false;
        const people = s.seats.map((p, i) => i).filter((i) => !this.isBot(i));
        if (!people.every((i) => s.ready.includes(i)) && !this.reached(s.overAt + speed.next)) return false;
        game.nextHand();
        this.newHand();
        return true;
      }
      if (!this.reached(s.readyAt)) return false;
      const seat = game.turn;
      const key = [game.handNo, seat, game.phase === 'roll', s.throws, s.calls].join();
      if (key !== s.turnKey) { s.turnKey = key; s.botAt = 0; }
      if (this.isBot(seat)) {
        const stage = key + game.phase;
        if (s.botStage !== stage) { s.botStage = stage; s.botAt = this.io.now() + speed.bot * (game.phase === 'draw' ? 0.4 : 1); }
        if (!this.reached(s.botAt)) return false;
        this.act(seat, botMove(game.view(seat)));
        return true;
      }
      return false; // a person's turn waits for them
    }

    // ---------- what each player gets to see ----------
    viewFor(seat) {
      const view = this.game.view(seat);
      if (this.game.phase !== 'claim' && this.tileUp()) {
        // Everyone sees the same thing during the pause, whether or not somebody could take the tile.
        Object.assign(view, { phase: 'claim', options: [], result: null, finished: false });
      }
      if (view.phase === 'claim') Object.assign(view, { turn: this.game.last.from, drawn: null, fromBack: false });
      view.diceCleared = !!this.s.diceCleared;
      // Once a hand is over anyone can turn the leftover wall face up. Front of the wall first.
      if (this.s.revealed && view.phase === 'over') view.wallTiles = [...this.game.wall].reverse();
      return view;
    }

    // Only deciding about a thrown tile is timed.
    msLeft(seat) {
      const { s, game } = this;
      if (this.speed.claim === Infinity || game.phase !== 'claim' || !game.options(seat).length || this.isBot(seat) || this.nextUp(seat)) return null;
      return (s.waits[seat] || s.thrownAt + this.speed.claim) - (s.pausedAt === null ? this.io.now() : s.pausedAt);
    }

    broadcast() {
      const { s, game } = this;
      s.seats.forEach((p, seat) => {
        if (!p || p.bot || !p.online) return;
        this.io.send(seat, {
          t: 'state', code: s.code, alone: s.alone, phase: s.phase, me: seat, host: s.host, points: s.points, notice: s.notice,
          people: s.seats.map((q) => q && { name: q.name, bot: q.bot, online: q.online, icon: q.icon }),
          view: game ? this.viewFor(seat) : null,
          msLeft: game ? this.msLeft(seat) : null,
          waiting: Object.keys(s.waits).map(Number), throws: s.throws, calls: s.calls,
          accusations: s.accusations || [],
          layouts: s.layouts || {},
          revealed: !!s.revealed, ready: s.ready, paused: s.pausedAt !== null, claimSeconds: this.speed.claim / 1000,
        });
      });
    }
  }

  const api = { Room };
  if (typeof module !== 'undefined') module.exports = api;
  else root.MahjongRoom = api;
})(typeof self !== 'undefined' ? self : this);
