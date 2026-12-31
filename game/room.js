// One mahjong table: seats, turn clocks, bots and what each player is allowed to see.
// The online server runs this. Playing alone against bots runs the same file in the browser.
(function (root) {
  'use strict';
  const { Game, botMove, POINTS } = typeof module !== 'undefined' ? require('./engine.js') : root.Mahjong;

  const TURN = 10000; // time for a turn, and for thinking after Wait
  const BOT_NAMES = ['Ana', 'Leo', 'Ming', 'Jun'];
  const ONLINE = { claim: 3000, pause: 3000, bot: 800, botClaim: 1300, deal: 4700, next: 30000 };
  const ALONE = { claim: 4000, pause: 1300, bot: 750, botClaim: 1300, deal: 4700, next: Infinity };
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
      this.turnTime = instant ? Infinity : TURN;
      this.s = {
        code, alone, phase: 'lobby', seats: [null, null, null, null], host: null, points: { ...POINTS },
        throws: 0, calls: 0, thrownAt: 0, readyAt: 0, turnKey: '', turnAt: 0, waits: {}, overAt: 0, ready: [], pausedAt: null, notice: null,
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
      this.s.seats.forEach((p) => { if (p) p.online = false; });
      if (this.s.pausedAt === null) this.s.pausedAt = this.io.now();
    }

    // ---------- people ----------
    isBot(seat) { const p = this.s.seats[seat]; return p.bot || !p.online; }
    anyoneHere() { return this.s.seats.some((p) => p && !p.bot && p.online); }
    fixHost() {
      const h = this.s.seats[this.s.host];
      if (h && !h.bot && h.online) return;
      const next = this.s.seats.findIndex((p) => p && !p.bot && p.online);
      if (next >= 0) this.s.host = next;
    }

    join(name, token) {
      const { seats } = this.s;
      let seat = token ? seats.findIndex((p) => p && p.token === token) : -1;
      if (seat < 0) {
        seat = this.s.phase === 'lobby' ? seats.findIndex((p) => !p) : seats.findIndex((p) => p && p.bot);
        if (seat < 0) return { error: 'This room is full.' };
        const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
        seats[seat] = { name: cleanName(name) || 'Player ' + (seat + 1), token: id, bot: false, online: true };
        if (this.game) this.game.names[seat] = seats[seat].name;
      }
      seats[seat].online = true;
      this.fixHost();
      this.resume();
      this.changed();
      return { seat, token: seats[seat].token };
    }

    // The connection dropped. A bot plays for them until they come back.
    drop(seat) {
      const p = this.s.seats[seat];
      if (!p || p.bot) return;
      p.online = false;
      this.fixHost();
      if (!this.anyoneHere()) this.pause();
      this.changed();
    }

    leave(seat) {
      if (this.s.phase === 'lobby') this.s.seats[seat] = null;
      else Object.assign(this.s.seats[seat], { bot: true, online: true, token: null });
      this.fixHost();
      if (!this.anyoneHere()) this.pause();
      this.changed();
    }

    pause() { if (this.s.pausedAt === null) this.s.pausedAt = this.io.now(); }
    resume() {
      const { s } = this;
      if (s.pausedAt === null) return;
      const gap = this.io.now() - s.pausedAt;
      for (const k of ['thrownAt', 'readyAt', 'turnAt', 'overAt']) if (s[k]) s[k] += gap;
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
      else if (m.t === 'act') this.playerAct(seat, m.action);
      else if (m.t === 'wait') this.wait(seat);
      else if (m.t === 'next' && this.overShown() && !this.game.finished()) { if (!s.ready.includes(seat)) s.ready.push(seat); }
      else if (m.t === 'points' && host) this.setPoints(seat, m);
      else if (m.t === 'pause' && s.alone) { if (m.on) this.pause(); else this.resume(); }
      else if (m.t !== 'hello') return;
      this.changed();
    }

    toLobby() {
      const { s } = this;
      s.phase = 'lobby';
      s.seats = s.seats.map((p) => (p && !p.bot && p.online ? p : null));
      this.game = null;
    }

    start() {
      const { s } = this;
      const spare = BOT_NAMES.filter((n) => !s.seats.some((p) => p && p.name === n));
      s.seats = s.seats.map((p) => p || { name: spare.shift(), token: null, bot: true, online: true });
      this.game = new Game(s.seats.map((p) => p.name), this.rng, s.points);
      s.phase = 'play';
      this.newHand();
    }

    newHand() {
      Object.assign(this.s, { ready: [], overAt: 0, thrownAt: 0, readyAt: 0, waits: {}, turnKey: '' });
      Object.assign(this.game.points, this.s.points);
    }

    // Everyone is told about every change. Online, new values start with the next hand.
    setPoints(seat, { points, scores }) {
      const { s, game } = this;
      const whole = (n, min) => Number.isInteger(n) && n >= min && n <= 99999;
      const said = [];
      for (const k of Object.keys(POINTS)) {
        if (points && whole(points[k], 0) && points[k] !== s.points[k]) { s.points[k] = points[k]; said.push('points'); }
      }
      if (game && Array.isArray(scores)) {
        scores.slice(0, 4).forEach((n, i) => { if (whole(n, -99999) && n) { game.scores[i] += n; said.push(`${game.names[i]} ${n > 0 ? '+' : ''}${n}`); } });
      }
      if (game && s.alone) Object.assign(game.points, s.points);
      if (!said.length) return;
      const what = [...new Set(said)].map((x) => (x === 'points' ? 'the point values' + (game && !s.alone ? ' from the next hand' : '') : x)).join(', ');
      s.notice = { id: (s.notice ? s.notice.id : 0) + 1, text: `${s.seats[seat].name} changed ${what}` };
    }

    wait(seat) {
      if (!this.game || this.game.phase !== 'claim' || this.s.waits[seat]) return;
      if (this.game.options(seat).length) this.s.waits[seat] = this.io.now() + this.turnTime;
    }

    playerAct(seat, a) {
      if (!this.game || !a || typeof a !== 'object' || this.s.pausedAt !== null) return;
      // Nobody can move while a thrown tile is still up for grabs, or while the tiles are being dealt.
      if (this.game.phase !== 'claim' && (this.tileUp() || this.io.now() < this.s.readyAt)) return;
      const action = { type: a.type };
      for (const k of ['kind', 'end', 'use']) if (a[k] !== undefined) action[k] = a[k];
      try { this.act(seat, action); } catch { /* too late or not allowed: they get the current state back */ }
    }

    act(seat, action) {
      const { s, game } = this;
      const event = game.event;
      const handBefore = game.last;
      game.act(seat, action);
      const now = this.io.now();
      if (action.type === 'roll') s.readyAt = now + this.speed.deal;
      if (action.type === 'discard') { s.throws++; s.thrownAt = now; s.waits = {}; }
      if (game.event && game.event !== event) s.calls++;
      // Somebody took the tile, so there is nothing left to wait for.
      if (handBefore && game.phase !== 'claim' && (game.last === null || (game.result && game.result.winner !== null))) s.thrownAt = 0;
    }

    // ---------- the clock ----------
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
          } else if (this.reached(s.waits[seat] || s.thrownAt + speed.claim)) { this.act(seat, { type: 'pass' }); return true; }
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
      if (key !== s.turnKey) { s.turnKey = key; s.turnAt = this.io.now(); s.botAt = 0; }
      if (this.isBot(seat)) {
        const stage = key + game.phase;
        if (s.botStage !== stage) { s.botStage = stage; s.botAt = this.io.now() + speed.bot * (game.phase === 'draw' ? 0.4 : 1); }
        if (!this.reached(s.botAt)) return false;
        this.act(seat, botMove(game.view(seat)));
        return true;
      }
      if (!this.reached(s.turnAt + this.turnTime)) return false;
      this.timeUp(seat);
      return true;
    }

    timeUp(seat) {
      const { game } = this;
      if (game.phase === 'roll') return this.act(seat, { type: 'roll' });
      const hand = game.hands[seat];
      // A normal turn: take a tile and throw it back. After a kong nobody takes the extra tile for you.
      if (game.phase === 'draw' && (!game.fromBack || !hand.length)) this.act(seat, { type: 'draw', end: game.fromBack ? 'back' : 'front' });
      this.act(seat, { type: 'discard', kind: game.drawn !== null ? game.drawn : hand[hand.length - 1] });
    }

    // ---------- what each player gets to see ----------
    viewFor(seat) {
      const view = this.game.view(seat);
      if (this.game.phase !== 'claim' && this.tileUp()) {
        // Everyone sees the same thing during the pause, whether or not somebody could take the tile.
        Object.assign(view, { phase: 'claim', options: [], result: null, finished: false });
      }
      if (view.phase === 'claim') Object.assign(view, { turn: this.game.last.from, drawn: null, fromBack: false });
      return view;
    }

    msLeft(seat) {
      const { s, game } = this;
      if (this.turnTime === Infinity) return null;
      const now = s.pausedAt === null ? this.io.now() : s.pausedAt;
      if (game.phase === 'claim') return game.options(seat).length && !this.isBot(seat) ? (s.waits[seat] || s.thrownAt + this.speed.claim) - now : null;
      if (this.tileUp() || game.phase === 'over' || game.turn !== seat) return null;
      return Math.max(s.turnAt, s.readyAt) + this.turnTime - now;
    }

    broadcast() {
      const { s, game } = this;
      s.seats.forEach((p, seat) => {
        if (!p || p.bot || !p.online) return;
        this.io.send(seat, {
          t: 'state', code: s.code, alone: s.alone, phase: s.phase, me: seat, host: s.host, points: s.points, notice: s.notice,
          people: s.seats.map((q) => q && { name: q.name, bot: q.bot, online: q.online }),
          view: game ? this.viewFor(seat) : null,
          msLeft: game ? this.msLeft(seat) : null,
          waiting: Object.keys(s.waits).map(Number), throws: s.throws, calls: s.calls,
          ready: s.ready, paused: s.pausedAt !== null, claimSeconds: this.speed.claim / 1000,
        });
      });
    }
  }

  const api = { Room };
  if (typeof module !== 'undefined') module.exports = api;
  else root.MahjongRoom = api;
})(typeof self !== 'undefined' ? self : this);
