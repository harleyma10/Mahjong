// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const { Room } = require('../../game/freedom/room.js');
const { botMove } = require('../../game/freedom/engine.js');

function table(options) {
  const t = { now: 1000, timer: null, got: [null, null, null, null], all: [], saved: 0 };
  t.io = { send: (seat, m) => { t.got[seat] = JSON.parse(JSON.stringify(m)); t.all.push([seat, t.got[seat]]); }, now: () => t.now, setTimer: (ms) => { t.timer = ms === null ? null : t.now + ms; }, save: () => { t.saved++; } };
  t.room = new Room(t.io, options);
  t.pass = (ms) => { const end = t.now + ms; while (t.timer !== null && t.timer <= end) { t.now = t.timer; t.room.tick(); } t.now = end; };
  t.next = () => { assert.ok(t.timer !== null, 'nothing scheduled'); t.now = t.timer; t.room.tick(); };
  return t;
}
function four() {
  const t = table({ code: 'K7QM' });
  t.seats = ['Harley', 'Bea', 'Cy', 'Dee'].map((n) => t.room.join(n));
  return t;
}

test('seats fill in order, a fifth person is turned away, and only the host starts', () => {
  const t = four();
  assert.deepEqual(t.seats.map((s) => s.seat), [0, 1, 2, 3]);
  assert.match(t.room.join('Eve').error, /full/);
  t.room.handle(1, { t: 'start' });
  assert.equal(t.got[0].phase, 'lobby');
  t.room.handle(0, { t: 'start' });
  assert.equal(t.got[3].phase, 'play');
  assert.ok(!JSON.stringify(t.got).includes(t.seats[0].token));
});

test('four people play whole games, and nobody is ever sent a hidden tile', () => {
  const t = four();
  t.room.handle(0, { t: 'start' });
  let hands = 0;
  let over = false;
  for (let i = 0; i < 60000 && hands < 40; i++) {
    const g = t.room.game;
    let acted = false;
    for (let s = 0; s < 4; s++) {
      const { view } = t.got[s];
      // Only their own tiles: no hands, wall or other options anywhere in the message.
      assert.deepEqual([...view.hand].sort(), [...g.hands[s]].sort());
      for (const p of view.seats) assert.deepEqual(Object.keys(p).sort(), ['count', 'hasDrawn', 'lock', 'melds', 'name', 'pond', 'score', 'wind']);
      if (view.drawn !== null) assert.equal(g.turn, s);
      if (view.phase !== 'over') assert.equal(view.result, null);
      assert.equal(t.got[s].view.cheats, undefined);
      if (view.finished) { over = true; break; }
      if (view.phase === 'over') { if (!t.got[s].ready.includes(s)) { t.room.handle(s, { t: 'next' }); acted = true; } continue; }
      if (view.options.length) { const o = botMove(view); t.room.handle(s, { t: 'act', action: o }); if (t.room.game !== g || g.phase !== view.phase || g.turn !== view.turn) { acted = true; break; } }
    }
    if (over) { hands = 99; break; }
    if (!acted) t.next();
  }
  assert.ok(over, 'the 16 rounds should finish');
  t.room.handle(1, { t: 'again' });
  assert.equal(t.got[0].phase, 'play');
  t.room.handle(0, { t: 'again' });
  assert.equal(t.got[0].phase, 'lobby');
});

test('after a throw everyone else sees the same thing whether or not someone can take it', () => {
  const look = (canTake) => {
    const t = four();
    t.room.handle(0, { t: 'start' });
    t.room.handle(0, { t: 'act', action: { type: 'roll' } });
    t.pass(5000);
    const g = t.room.game;
    g.hands = [[0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 28, 29, 30], [1, 4, 7, 10, 13, 16, 19, 22, 25, 27, 28, 29, 30], [2, 5, 8, 11, 14, 17, 20, 23, 26, 28, 29, 30, 31], canTake ? [33, 33, 6, 9, 12, 15, 18, 21, 24, 27, 28, 29, 30] : [32, 32, 6, 9, 12, 15, 18, 21, 24, 27, 28, 29, 30]];
    g.drawn = 33;
    g.wall = g.wall.map(() => 1);
    t.all.length = 0;
    t.room.handle(0, { t: 'act', action: { type: 'discard', kind: 33 } });
    t.pass(1900);
    if (canTake) assert.equal(t.got[3].view.options[0].type, 'pong');
    const during = t.all.filter(([s]) => s === 1).map(([, m]) => m);
    t.pass(canTake ? 3200 : 200);
    assert.deepEqual([t.got[1].view.phase, t.got[1].view.turn], ['draw', 1]);
    return during.map((m) => ({ ...m, view: { ...m.view, breakAt: 0, dice: 0 } }));
  };
  const a = look(true), b = look(false);
  assert.deepEqual(a[a.length - 1].view.options, b[b.length - 1].view.options);
  assert.deepEqual(a[0].view, b[0].view);
});

test('turns have no time limit, 5 seconds to take a tile, and Wait gives 30', () => {
  const t = four();
  t.room.handle(0, { t: 'start' });
  t.pass(600000);
  assert.equal(t.room.game.phase, 'roll');
  t.room.handle(0, { t: 'act', action: { type: 'roll' } });
  assert.equal(t.got[0].view.hand.length, 13);
  assert.ok(t.got[0].msLeft === null && t.got[1].msLeft === null);
  t.pass(600000);
  assert.equal(t.room.s.throws, 0);
  const g = t.room.game;
  g.hands[2] = [33, 33, 0, 3, 6, 9, 12, 15, 18, 21, 24, 28, 29];
  g.hands[1] = [1, 4, 7, 10, 13, 16, 19, 22, 25, 27, 28, 29, 30];
  g.hands[3] = [1, 4, 7, 10, 13, 16, 19, 22, 25, 27, 28, 29, 30];
  g.drawn = 33;
  t.room.handle(0, { t: 'act', action: { type: 'discard', kind: 33 } });
  assert.equal(t.room.s.throws, 1);
  assert.equal(t.got[2].msLeft, 5000);
  t.room.handle(2, { t: 'wait' });
  assert.deepEqual(t.got[0].waiting, [2]);
  assert.equal(t.got[2].msLeft, 30000);
  t.pass(29000);
  assert.equal(g.phase, 'claim');
  t.room.handle(2, { t: 'act', action: { type: 'pong' } });
  assert.deepEqual([t.got[0].view.turn, t.got[0].view.phase, t.got[0].view.event.type], [2, 'discard', 'pong']);
});

test('a doctored eat message cannot change which tiles are used', () => {
  for (const use of [['3', '4'], '3,4', [3, 4]]) {
    const t = four();
    t.room.handle(0, { t: 'start' });
    t.room.handle(0, { t: 'act', action: { type: 'roll' } });
    t.pass(5000);
    const g = t.room.game;
    g.hands = [g.hands[0], [3, 4, 9, 12, 15, 18, 21, 24, 27, 28, 29, 30, 31], g.hands[2].map(() => 33), g.hands[3].map(() => 32)];
    g.drawn = 5;
    t.room.handle(0, { t: 'act', action: { type: 'discard', kind: 5 } });
    t.room.handle(1, { t: 'act', action: { type: 'chow', use } });
    assert.deepEqual(g.hands[1], [9, 12, 15, 18, 21, 24, 27, 28, 29, 30, 31]);
    assert.deepEqual(g.melds[1][0].tiles, [3, 4, 5]);
  }
});

test('the next player has no countdown to eat', () => {
  const t = four();
  t.room.handle(0, { t: 'start' });
  t.room.handle(0, { t: 'act', action: { type: 'roll' } });
  t.pass(5000);
  const g = t.room.game;
  g.hands = [g.hands[0], [3, 4, 9, 12, 15, 18, 21, 24, 27, 28, 29, 30, 31], g.hands[2].map(() => 33), g.hands[3].map(() => 32)];
  g.drawn = 5;
  t.room.handle(0, { t: 'act', action: { type: 'discard', kind: 5 } });
  assert.equal(t.got[1].msLeft, null);
  t.pass(600000);
  assert.equal(g.phase, 'claim');
  t.room.handle(1, { t: 'act', action: { type: 'pass' } });
  assert.equal(g.phase, 'draw');
});

test('taking a bot seat mid-game is announced to everyone', () => {
  const t = table({ code: 'K7QM' });
  t.room.join('Harley');
  t.room.handle(0, { t: 'start' });
  t.room.join('Ana');
  assert.equal(t.got[0].notice.text, "Ana joined and took Ana's seat from the bot");
});

test('cheating messages are ignored', () => {
  const t = four();
  t.room.handle(0, { t: 'start' });
  t.room.handle(0, { t: 'act', action: { type: 'roll' } });
  t.pass(5000);
  const before = JSON.stringify(t.room.game.hands);
  for (const m of [null, 5, {}, { t: 'act' }, { t: 'act', action: { type: 'win' } }, { t: 'act', action: { type: 'discard', kind: 'x' } }, { t: 'accuse', who: 0, what: 'middle' }, { t: 'pause', on: true }, { t: 'points', points: { base: 9999 } }, { t: 'points', scores: [0, 500, 0, 0] }]) t.room.handle(1, m);
  assert.equal(JSON.stringify(t.room.game.hands), before);
  assert.equal(t.room.s.points.base, 15);
  assert.deepEqual(t.room.game.scores, [0, 0, 0, 0]);
  assert.equal(t.room.s.pausedAt, null);
});

test('host changes are announced and wait for the next hand', () => {
  const t = four();
  t.room.handle(0, { t: 'start' });
  t.room.handle(0, { t: 'points', points: { base: 20 }, scores: [0, -5, 0, 0] });
  assert.equal(t.room.game.points.base, 15);
  assert.equal(t.got[2].notice.text, 'Harley changed the point values from the next hand, Bea -5');
  assert.equal(t.room.game.scores[1], -5);
});

test('the game stops while someone is gone, and only they get the seat back', () => {
  const t = four();
  t.room.handle(0, { t: 'start' });
  t.room.leave(0);
  assert.equal(t.room.s.host, 1);
  t.pass(600000);
  assert.equal(t.room.game.dice, null, 'no bot rolled for them');
  assert.match(t.room.join('Harley').error, /full/);
  assert.equal(t.room.join('Harley', null, t.seats[0].token).seat, 0);
  t.room.handle(0, { t: 'act', action: { type: 'roll' } });
  assert.equal(t.got[0].view.hand.length, 13);
});

test('a saved seat does not take over someone who is still sitting there', () => {
  const t = table({ code: 'K7QM' });
  const a = t.room.join('A');
  assert.equal(t.room.join('A2', null, a.token).seat, 1);
});

test('the host can end a game when someone never comes back', () => {
  const t = four();
  t.room.handle(0, { t: 'start' });
  t.room.handle(0, { t: 'end' });
  assert.equal(t.got[0].phase, 'play');
  t.room.drop(3);
  t.room.handle(0, { t: 'end' });
  assert.equal(t.got[0].phase, 'lobby');
  assert.equal(t.got[0].paused, false);
});

test('you can pick a free seat before the game, and the host stays the host', () => {
  const t = table({ code: 'K7QM' });
  t.room.join('Harley');
  t.room.join('Bea');
  t.room.handle(0, { t: 'sit', seat: 1 });
  assert.equal(t.room.s.seats[0].name, 'Harley');
  t.room.handle(0, { t: 'sit', seat: 2 });
  assert.deepEqual(t.room.s.seats.map((p) => p && p.name), [null, 'Bea', 'Harley', null]);
  assert.equal(t.room.s.host, 2);
});

test('the leftover wall shows only after the hand is over and someone reveals it', () => {
  const t = four();
  t.room.handle(0, { t: 'start' });
  t.room.handle(0, { t: 'act', action: { type: 'roll' } });
  t.pass(5000);
  t.room.handle(1, { t: 'reveal' });
  assert.equal(t.got[1].view.wallTiles, undefined);
  t.room.game.phase = 'over';
  t.room.game.last = null;
  t.room.game.result = { winner: null };
  t.room.handle(1, { t: 'reveal' });
  assert.equal(t.got[3].view.wallTiles.length, 83);
});

test('the game pauses when everyone is gone, and survives a restart', () => {
  const t = four();
  t.room.handle(0, { t: 'start' });
  t.room.handle(0, { t: 'act', action: { type: 'roll' } });
  t.pass(5000);
  for (let s = 0; s < 4; s++) t.room.drop(s);
  assert.equal(t.timer, null);
  const data = JSON.parse(JSON.stringify(t.room));
  const u = table({ code: 'K7QM' });
  u.now = t.now + 3600000;
  u.room.restore(data);
  assert.equal(u.room.join('Bea', t.seats[1].token).seat, 1);
  assert.equal(u.got[1].paused, true);
  for (const s of [0, 2, 3]) u.room.join('x', t.seats[s].token);
  assert.equal(u.got[1].paused, false);
  assert.deepEqual(u.got[1].view.hand, t.room.game.hands[1]);
});

test('anyone can clear the dice off the table once they are thrown', () => {
  const t = four();
  t.room.handle(0, { t: 'start' });
  t.room.handle(2, { t: 'clear' });
  assert.equal(t.got[2].view.diceCleared, false);
  t.room.handle(0, { t: 'act', action: { type: 'roll' } });
  t.room.handle(2, { t: 'clear' });
  assert.equal(t.got[0].view.diceCleared, true);
});

test('sneaking is silent, and each player can call out once after the hand', () => {
  const t = four();
  t.room.handle(0, { t: 'start' });
  t.room.handle(0, { t: 'act', action: { type: 'roll' } });
  t.pass(5000);
  const g = t.room.game;
  t.room.handle(1, { t: 'take', from: 2, index: 0 });
  assert.deepEqual([g.hands[1].length, g.hands[2].length, t.got[2].notice], [14, 12, null]);
  assert.equal(t.got[1].view.canPutBack, true);
  g.phase = 'over';
  g.last = null;
  g.result = { winner: null };
  t.room.handle(3, { t: 'accuse', who: 1, what: 'hand:2' });
  t.room.handle(3, { t: 'accuse', who: 0, what: 'middle' }); // only one each
  t.room.handle(0, { t: 'accuse', who: 1, what: 'hand:2' }); // already paid out
  assert.deepEqual([t.got[0].accusations.length, g.scores], [1, [0, -15, 0, 15]]);
});

test('alone: three bots join, and the clock can pause', () => {
  const t = table({ alone: true });
  t.room.join('Me');
  t.room.handle(0, { t: 'start' });
  assert.deepEqual(t.got[0].people.map((p) => p.name), ['Me', 'Ana', 'Leo', 'Ming']);
  t.pass(5000);
  t.room.handle(0, { t: 'pause', on: true });
  t.pass(60000);
  assert.equal(t.room.game.phase, 'roll');
  t.room.handle(0, { t: 'pause', on: false });
  assert.equal(t.got[0].msLeft, null);
});

test('others are told how your tiles stand, and bad shapes are ignored', () => {
  const t = four();
  t.room.handle(0, { t: 'start' });
  t.room.handle(1, { t: 'layout', spots: [[0, 10.7, 1, 0]] });
  assert.deepEqual(t.got[2].layouts, { 1: [[0, 10.7, 1, 0]] });
  t.room.handle(1, { t: 'layout', spots: [[999, 10.7, 1, 0]] });
  assert.deepEqual(t.got[2].layouts, {});
});
