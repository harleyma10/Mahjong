// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const { Game, botMove, winInfo } = require('../../game/freedom/engine.js');

const HON = { E: 27, S: 28, W: 29, N: 30, R: 31, G: 32, Wh: 33 };
const T = (s) => s.split(' ').map((x) => (x in HON ? HON[x] : 'mps'.indexOf(x[1]) * 9 + Number(x[0]) - 1));
const names = ['A', 'B', 'C', 'D'];
function rng(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// A game where seat 0 is about to throw `k`, and `seat` holds `hand`.
function setup(seat, hand, k, melds = []) {
  const g = new Game(names, rng(1));
  g.act(0, { type: 'roll' });
  g.hands = [0, 1, 2, 3].map(() => T('1m 4m 7m 1p 4p 7p 1s 4s 7s E S W N'));
  g.hands[seat] = T(hand);
  g.melds[seat] = melds;
  g.drawn = T(k)[0];
  return { g, throwIt: () => g.discard(0, T(k)[0]), types: () => g.options(seat).map((o) => o.type) };
}

const flags = (hand, melds = []) => {
  const w = winInfo(T(hand), melds);
  return w && ['pairs', 'allPongs', 'oneSuit', 'orphans'].filter((k) => w[k]).join();
};
test('winning shapes', () => {
  assert.equal(flags('6m 7m 8m 2p 3p 4p 9p 9p 5s 6s 7s 7s 8s 9s'), null); // mixed suits with runs
  assert.equal(flags('2m 3m 4m 5m 6m 7m 3m 4m 5m R R R E E'), '');
  assert.equal(flags('2m 3m 4m 5m 5m 5m 3p 3p 3p 7s 7s 7s E E'), null); // one run spoils a mixed hand
  assert.equal(flags('2m 2m 2m 5p 5p 5p 7s 7s 7s E E E 9m 9m'), 'allPongs');
  assert.equal(flags('2m 2m 2m 7s 7s 7s 9m 9m', [{ type: 'pong', tiles: T('5p 5p 5p') }, { type: 'kong', tiles: T('E E E E') }]), 'allPongs');
  assert.equal(flags('2m 2m 2m 5m 5m', [{ type: 'pong', tiles: T('5p 5p 5p') }, { type: 'pong', tiles: T('E E E') }, { type: 'chow', tiles: T('1m 2m 3m') }]), null);
  assert.equal(flags('1m 1m 4m 4m 9p 9p 2s 2s E E R R G G'), 'pairs');
  assert.equal(flags('1m 1m 1m 1m 9p 9p 2s 2s E E R R G G'), 'pairs');
  assert.equal(flags('1m 1m 1m 2m 3m 4m 5m 6m 7m 8m 8m 8m 9m 9m'), 'oneSuit');
  assert.equal(flags('1m 1m 2m 2m 4m 4m 5m 5m 7m 7m 8m 8m 9m 9m'), 'pairs,oneSuit');
  assert.equal(flags('1m 1m 1m 2m 3m 4m 5m 6m 7m E E E 9m 9m'), '');
  assert.equal(flags('1m 2m 4m 5m 6m 7m 3m 4m 5m 7m 8m 9m E E'), null);
  assert.equal(flags('1m 9m 1p 9p 1s 9s E S W N R G Wh 9s'), 'orphans');
  assert.equal(flags('1m 9m 1p 9p 1s 9s E S W N R G G 9s'), null); // one missing
  assert.equal(flags('1m 9m 1p 9p 1s 9s E S W N R G Wh 5s'), null); // the extra tile must be one of them too
});

test('only the next player can eat; anyone can pong', () => {
  for (const seat of [1, 2, 3]) {
    const s = setup(seat, '3m 4m 5m 5m 9p 9p 1s 2s 8s E S W N', '5m');
    s.throwIt();
    assert.deepEqual(s.types(), seat === 1 ? ['pong', 'chow'] : ['pong']);
  }
});

test('eating locks the suit, winds and dragons stay open', () => {
  const s = setup(1, '3m 4m 6p 6p E E R R 1s 2s 8s 9s 9s', '5m');
  s.throwIt();
  s.g.act(1, { type: 'chow', use: T('3m 4m') });
  assert.equal(s.g.locks[1], 0);
  assert.deepEqual(s.g.claimOptions(1, 0, T('6p')[0]), []);
  assert.deepEqual(s.g.claimOptions(1, 0, T('3s')[0]), []);
  assert.deepEqual(s.g.claimOptions(1, 2, T('E')[0]), [{ type: 'pong' }]);
  assert.deepEqual(s.g.claimOptions(1, 2, T('R')[0]), [{ type: 'pong' }]);
});

test('after a pong in one suit you cannot eat another', () => {
  const s = setup(1, '3m 4m 6p 7p E E R R 1s 2s', '5m', [{ type: 'pong', tiles: T('9p 9p 9p'), from: 2 }]);
  assert.deepEqual(s.g.claimOptions(1, 0, T('5m')[0]), []);
  assert.equal(s.g.claimOptions(1, 0, T('8p')[0])[0].type, 'chow');
});

test('after eating, the whole winning hand must be that suit plus winds and dragons', () => {
  const eaten = [{ type: 'chow', tiles: T('1m 2m 3m'), from: 0 }];
  const mixed = setup(1, '3p 4p 7s 8s 9s 2m 3m 4m E E', '5p', eaten);
  mixed.g.locks[1] = 0;
  assert.deepEqual(mixed.g.claimOptions(1, 0, T('5p')[0]), []);
  const leftover = setup(1, '3m 4m 7s 8s 9s 2m 3m 4m E E', '5m', eaten);
  leftover.g.locks[1] = 0;
  assert.ok(!leftover.g.claimOptions(1, 0, T('5m')[0]).some((o) => o.type === 'win'));
  const clean = setup(1, '3m 4m 7m 8m 9m R R R E E', '5m', eaten);
  clean.g.locks[1] = 0;
  clean.throwIt();
  assert.ok(clean.types().includes('win'));
});

function pay(g, bonus) { g.wall = [...T('1m 1m'), ...T(bonus).reverse()]; }

test('discard win: 15 plus bonus, thrower pays', () => {
  const s = setup(1, '2m 3m 4m 5m 6m 7m 3m 4m 7m 8m 9m E E', '5m');
  s.throwIt();
  pay(s.g, '2m 6s 1p S'); // seat 1 is South: 2 and 6 hit, the South tile does not
  s.g.act(1, { type: 'win' });
  assert.equal(s.g.result.total, 21);
  assert.deepEqual(s.g.scores, [-21, 21, 0, 0]);
});

test('self draw 7 pairs as East: 15 + 9 + 9 + bonus, all pay', () => {
  const s = setup(0, '1m 1m 4m 4m 9p 9p 2s 2s E E R R G', 'G');
  pay(s.g, '1m 5p 9s 2m');
  s.g.act(0, { type: 'win' });
  assert.equal(s.g.result.total, 42);
  assert.deepEqual(s.g.scores, [126, -42, -42, -42]);
});

test('qing yi se is 15 + 21, and each kong adds 3', () => {
  const kong = (t, from) => ({ type: 'kong', tiles: T([t, t, t, t].join(' ')), from });
  const none = 'E S W N';
  const plain = setup(1, '1m 1m 1m 2m 3m 4m 5m 6m 7m 8m 8m 8m 9m', '9m');
  plain.throwIt();
  pay(plain.g, none);
  plain.g.act(1, { type: 'win' });
  assert.equal(plain.g.result.total, 36);
  const two = setup(1, '2m 3m 4m 5m 6m 7m 8m', '8m', [kong('1m', null), kong('9m', 2)]);
  two.throwIt();
  pay(two.g, none);
  two.g.act(1, { type: 'win' });
  assert.equal(two.g.result.total, 42);
  const wind = setup(1, '2m 3m 4m 5m 6m 7m 2m 3m 4m 8m', '8m', [kong('E', 2)]);
  wind.throwIt();
  pay(wind.g, none);
  wind.g.act(1, { type: 'win' });
  assert.equal(wind.g.result.total, 18);
});

test('you grab from the front of the wall, and from the back after a kong', () => {
  const s = setup(1, 'E E E 1m 4m 7m 1p 4p 7p 1s 4s 7s S', 'E');
  s.throwIt();
  s.g.act(1, { type: 'kong', kind: T('E')[0] });
  const wall = [...s.g.wall];
  s.g.act(1, { type: 'draw', end: 'back' });
  assert.equal(s.g.drawn, wall[1]); // top of the last stack
  assert.equal(s.g.view(1).wallSlots.includes(134), false);
  s.g.discard(1, s.g.drawn);
  while (s.g.phase === 'claim') { const p = [0, 2, 3].find((x) => s.g.options(x).length); s.g.act(p, { type: 'pass' }); }
  assert.equal(s.g.phase, 'draw');
  s.g.act(2, { type: 'draw', end: 'front' });
  assert.deepEqual(s.g.cheats, []);
  assert.equal(s.g.drawn, wall[wall.length - 1]);
});

test('with 3 in hand you can pong or kong, and after a pong you can kong later', () => {
  const s = setup(1, '5m 5m 5m 1p 4p 7p 1s 4s 7s E S W N', '5m');
  s.throwIt();
  assert.deepEqual(s.types(), ['kong', 'pong']);
  s.g.act(1, { type: 'pong' });
  assert.ok(!s.types().includes('kong')); // throw first
  s.g.act(1, { type: 'discard', kind: T('N')[0] });
  for (let i = 0; i < 40 && !(s.g.turn === 1 && s.g.phase === 'discard'); i++) {
    const p = [0, 1, 2, 3].find((x) => s.g.options(x).length);
    const o = s.g.options(p);
    s.g.act(p, s.g.phase === 'claim' ? { type: 'pass' } : o.find((x) => x.type === 'draw') || o[o.length - 1]);
  }
  assert.ok(s.g.options(1).some((o) => o.type === 'kong' && o.kind === T('5m')[0]));
  s.g.act(1, { type: 'kong', kind: T('5m')[0] });
  assert.equal(s.g.melds[1][0].tiles.length, 4);
  assert.deepEqual([s.g.phase, s.g.fromBack], ['draw', true]);
});

test('xiao xiang gong: wrong end or no draw means that hand cannot win', () => {
  const ready = () => {
    const s = setup(1, 'E E E 1m 1m 1m 2m 3m 4m 5m 5m 5m 9m', 'E');
    s.throwIt();
    s.g.act(1, { type: 'kong', kind: T('E')[0] });
    s.g.wall[0] = s.g.wall[1] = s.g.wall[s.g.wall.length - 1] = T('9m')[0]; // both ends would complete the hand
    return s;
  };
  const right = ready();
  right.g.act(1, { type: 'draw', end: 'back' });
  assert.deepEqual(right.g.cheats, []);
  const wrong = ready();
  wrong.g.act(1, { type: 'draw', end: 'front' });
  assert.deepEqual(wrong.g.cheats.map((c) => c.what), ['end']);
  assert.ok(wrong.types().includes('win')); // cheating only costs you if you are called out
  const forgot = ready();
  forgot.g.act(1, { type: 'discard', kind: T('5m')[0] });
  assert.deepEqual(forgot.g.cheats.map((c) => c.what), ['nodraw']);
});

test('shi san yao is 150, and self draw adds 9', () => {
  const s = setup(0, '1m 9m 1p 9p 1s 9s E S W N R G Wh', 'E');
  pay(s.g, 'S S W W');
  s.g.act(0, { type: 'win' });
  assert.equal(s.g.result.total, 159);
});

test('East rolls: a 6 breaks the wall on the right, after 6 stacks', () => {
  const g = new Game(names, rng(1));
  assert.deepEqual(g.options(1), []);
  g.rng = () => 0.4; // 3 and 3
  g.act(0, { type: 'roll' });
  assert.deepEqual(g.dice, [3, 3]);
  assert.equal(g.breakAt, 3 * 17 + 6); // stacks 51 to 67 are the right-hand wall
  assert.deepEqual(g.hands.map((h) => h.length), [13, 13, 13, 13]);
  assert.equal(g.wall.length, 83);
});

test('East stays on a win or tie, else moves right; 16 rounds; ties add 3', () => {
  const g = new Game(names, rng(1));
  const end = (winner) => { g.phase = 'over'; g.result = { winner }; };
  end(0); g.nextHand(); assert.deepEqual([g.dealer, g.round], [0, 1]);
  end(null); g.nextHand(); end(null); g.nextHand();
  assert.deepEqual([g.dealer, g.round, g.ties], [0, 1, 2]);
  end(3); g.nextHand(); assert.deepEqual([g.dealer, g.round, g.ties], [1, 2, 0]);
  while (g.round < 16) { end((g.dealer + 2) % 4); g.nextHand(); }
  assert.equal(g.dealer, 3);
  end(3); assert.equal(g.finished(), false);
  end(0); assert.equal(g.finished(), true);
  assert.throws(() => g.nextHand());
  const s = setup(0, '1m 9m 1p 9p 1s 9s E S W N R G Wh', 'E');
  pay(s.g, 'S S W W');
  s.g.ties = 2;
  s.g.act(0, { type: 'win' });
  assert.equal(s.g.result.total, 165);
});

test('edited points count from the next win', () => {
  const s = setup(0, '1m 1m 4m 4m 9p 9p 2s 2s E E R R G', 'G');
  pay(s.g, '1m 5p S S');
  Object.assign(s.g.points, { base: 20, selfDraw: 0, sevenPairs: 10, bonusEach: 5 });
  s.g.act(0, { type: 'win' });
  assert.equal(s.g.result.total, 40);
  assert.equal(new Game(names, rng(1)).points.base, 15); // other games keep their own
});

test('a pong does not wait for someone deciding to eat', () => {
  const s = setup(1, '3m 4m 6p 6p E E R R 1s 2s 8s 9s 9s', '5m');
  s.g.hands[2] = T('5m 5m 1p 4p 7p 1s 4s 7s E S W N R');
  s.throwIt();
  s.g.act(2, { type: 'pong' });
  assert.deepEqual([s.g.turn, s.g.phase, s.g.melds[2].length], [2, 'discard', 1]);
  assert.deepEqual(s.types(), []);
});

test('the hand ends with 4 tiles left, and no kong then', () => {
  const s = setup(1, 'E E E 1m 4m 7m 1p 4p 7p 1s 4s 7s S', 'E');
  s.g.wall = s.g.wall.slice(0, 4);
  assert.deepEqual(s.g.claimOptions(1, 0, T('E')[0]).map((o) => o.type), ['pong']);
  s.throwIt();
  s.g.act(1, { type: 'pass' });
  assert.deepEqual([s.g.phase, s.g.result.winner, s.g.wall.length], ['over', null, 4]);
});

test('the winning hand is grouped into sets with the pair last', () => {
  const s = setup(1, '2m 3m 3m 4m 4m 5m 5m 6m 7m N W W W', 'N');
  s.throwIt();
  s.g.act(1, { type: 'win' });
  assert.deepEqual(s.g.result.groups, [T('2m 3m 4m'), T('3m 4m 5m'), T('5m 6m 7m'), T('W W W'), T('N N')]);
});

test('anyone can take a tile any time, and it is remembered', () => {
  const g = new Game(names, rng(1));
  g.act(0, { type: 'roll' });
  const front = g.wall[g.wall.length - 1];
  g.act(2, { type: 'draw', end: 'front' });
  assert.deepEqual([g.hands[2].length, g.hands[2][13], g.cheats.map((c) => c.what), g.turn], [14, front, ['turn'], 0]);
  g.act(0, { type: 'draw', end: 'back' }); // again on your own turn
  assert.equal(g.slots.length, 81);
  assert.throws(() => g.act(1, { type: 'draw', end: 'middle' }));
});

test('throw out of turn, take from the middle of the wall, take from a hand', () => {
  const g = new Game(names, rng(1));
  g.act(0, { type: 'roll' });
  const k = g.hands[2][0];
  g.act(2, { type: 'discard', kind: k });
  assert.deepEqual([g.hands[2].length, g.ponds[2], g.cheats.map((c) => c.what), g.turn, g.phase], [12, [k], ['throw'], 0, 'discard']);
  const slot = g.slots[20], kind = g.wall[20];
  g.act(1, { type: 'draw', end: 'any', slot });
  assert.deepEqual([g.hands[1][13], g.slots.includes(slot), g.wall.length], [kind, false, 82]);
  const want = g.hands[3][4];
  assert.equal(g.takeFrom(1, 3, 4), true);
  assert.deepEqual([g.hands[1][14], g.hands[3].length], [want, 12]);
  assert.equal(g.takeFrom(1, 1, 0), false);
});

test('a sneaked tile can be put back where it came from', () => {
  const g = new Game(names, rng(1));
  g.act(0, { type: 'roll' });
  const before = JSON.stringify([g.wall, g.slots, g.hands]);
  g.act(1, { type: 'draw', end: 'any', slot: g.slots[20] });
  assert.equal(g.takeFrom(1, 3, 4), true);
  assert.equal(g.putBack(1), true);
  assert.equal(g.putBack(1), true);
  assert.equal(g.putBack(1), false);
  assert.equal(JSON.stringify([g.wall, g.slots, g.hands]), before);
  assert.deepEqual(g.cheats.map((c) => c.what), ['turn', 'middle', 'hand:3']); // putting it back does not undo the cheat
  // Your own turn: put back a middle tile and you still have to draw.
  g.phase = 'draw'; g.turn = 2; g.drawn = null;
  g.act(2, { type: 'draw', end: 'any', slot: g.slots[30] });
  assert.equal(g.putBack(2), true);
  assert.deepEqual([g.phase, g.drawn, g.wall.length], ['draw', null, 83]);
});

test('calling out a cheater: right and they pay you, wrong and you pay them', () => {
  const g = new Game(names, rng(1));
  g.act(0, { type: 'roll' });
  const took = g.hands[3][0];
  g.takeFrom(1, 3, 0);
  assert.equal(g.accuse(2, 1, 'hand:3'), null); // not until the hand is over
  g.phase = 'over';
  g.result = { winner: 0, total: 24 };
  assert.deepEqual(g.accuse(2, 1, 'hand:3'), { by: 2, who: 1, what: 'hand:3', right: true, amount: 24, review: [{ took, gave: null }] });
  assert.deepEqual(g.scores, [0, -24, 24, 0]);
  assert.equal(g.accuse(3, 0, 'middle').right, false);
  assert.deepEqual(g.scores, [24, -24, 24, -24]);
});

test('give back a different tile, and get caught', () => {
  const g = new Game(names, rng(1));
  g.act(0, { type: 'roll' });
  const count = (seat) => JSON.stringify([...g.hands[seat]].sort((a, b) => a - b));
  const before = [count(1), count(3)];
  const took = g.hands[3][0];
  g.takeFrom(1, 3, 0);
  const decoy = g.hands[1].find((k) => k !== took);
  assert.equal(g.giveBack(1, { to: 2 }, decoy), false); // never took from them
  assert.equal(g.giveBack(1, { to: 3 }, decoy), true);
  assert.equal(g.hands[3][0], decoy);
  assert.equal(g.catchThief(2, 1).right, false);
  assert.deepEqual(g.scores, [0, 5, -5, 0]);
  assert.equal(g.catchThief(3, 1).right, true);
  assert.deepEqual([count(1), count(3)], before);
  assert.deepEqual([g.scores, g.cheats], [[0, 0, -5, 5], []]);
  assert.equal(g.catchThief(3, 1).right, false); // already paid for
});

test('win beats pong, pong beats eating', () => {
  const s = setup(1, '3m 4m 6p 6p E E R R 1s 2s 8s 9s 9s', '5m');
  s.g.hands[2] = T('5m 5m 1p 4p 7p 1s 4s 7s E S W N R');
  s.g.hands[3] = T('6m 7m 1m 2m 3m 1m 2m 3m 7m 8m 9m G G');
  s.throwIt();
  s.g.act(1, { type: 'chow', use: T('3m 4m') });
  s.g.act(2, { type: 'pong' });
  s.g.act(3, { type: 'win' });
  assert.equal(s.g.result.winner, 3);
});

for (const seed of [7, 8, 9]) test('100 full bot hands stay legal, seed ' + seed, () => {
  const random = rng(seed);
  let g = new Game(names, random);
  const seen = { win: 0, draw: 0, self: 0, pairs: 0, suit: 0, chow: 0, pong: 0, kong: 0 };
  for (let h = 0; h < 100; h++) {
    let guard = 0;
    while (g.phase !== 'over') {
      assert.ok(guard++ < 1000);
      const seat = [0, 1, 2, 3].find((s) => g.options(s).length);
      g.act(seat, botMove(g.view(seat)));
      const all = [...g.wall, ...g.hands.flat(), ...g.ponds.flat(), ...g.melds.flat().flatMap((m) => m.tiles), ...(g.drawn !== null ? [g.drawn] : []), ...(g.result && g.result.bonus ? g.result.bonus.map((b) => b.kind) : [])];
      assert.equal(all.length, 136);
      g.melds.forEach((ms, s) => {
        ms.forEach((m) => { if (m.type === 'chow') assert.equal(Math.floor(m.tiles[0] / 9), g.locks[s]); });
        if (g.phase !== 'roll') assert.equal(g.hands[s].length + ms.length * 3, g.phase === 'discard' && s === g.turn && g.drawn === null ? 14 : 13);
      });
    }
    g.melds.flat().forEach((m) => seen[m.type]++);
    const r = g.result;
    if (r.winner === null) seen.draw++;
    else {
      const lock = g.locks[r.winner];
      if (lock !== null) {
        seen.lockedWin = (seen.lockedWin || 0) + 1;
        for (const k of [...r.hand, r.winTile, ...r.melds.flatMap((m) => m.tiles)]) assert.ok(k >= 27 || Math.floor(k / 9) === lock);
      }
      const every = [...r.hand, r.winTile, ...r.melds.flatMap((m) => m.tiles)].filter((k) => k < 27).map((k) => Math.floor(k / 9));
      const allPongs = r.lines[0].label.includes('pong');
      if (allPongs) seen.allPongs = (seen.allPongs || 0) + 1;
      if (new Set(every).size > 1) assert.ok(allPongs || r.lines.some((l) => l.label === '7 pairs' || l.label === 'Shi san yao'));
      seen.win++;
      if (r.selfDraw) seen.self++; if (r.lines.some((l) => l.label === '7 pairs')) seen.pairs++; if (r.lines.some((l) => l.label.startsWith('Qing'))) seen.suit++; }
    assert.equal(g.scores.reduce((a, b) => a + b), 0);
    const winner = r.winner, dealer = g.dealer;
    if (g.finished()) { seen.games = (seen.games || 0) + 1; g = new Game(names, random); continue; }
    g.nextHand();
    assert.equal(g.dealer, winner === null || winner === dealer ? dealer : (dealer + 1) % 4);
  }
  console.log(JSON.stringify(seen));
});

test('every score change is recorded', () => {
  const s = setup(1, '2m 3m 3m 4m 4m 5m 5m 6m 7m N W W W', 'N');
  s.throwIt();
  s.g.act(1, { type: 'win' });
  assert.deepEqual(s.g.history, [{ round: 1, what: 'B won', change: s.g.result.change }]);
  assert.deepEqual(s.g.view(0).history, s.g.history);
});

test('take a thrown tile or a wall tile and put a different one in the same spot', () => {
  const g = new Game(names, rng(1));
  g.act(0, { type: 'roll' });
  const thrown = g.hands[0][0];
  g.act(0, { type: 'discard', kind: thrown });
  while (g.phase === 'claim') g.act([1, 2, 3].find((x) => g.options(x).length), { type: 'pass' });
  assert.equal(g.takeThrown(1, 0, 0), true);
  assert.deepEqual(g.ponds[0], [null]);
  const decoy = g.hands[1].find((k) => k !== thrown);
  assert.equal(g.giveBack(1, { pond: 0, index: 1 }, decoy), false);
  assert.equal(g.giveBack(1, { pond: 0, index: 0 }, decoy), true);
  assert.deepEqual([g.ponds[0], g.hands[1].length], [[decoy], 13]);
  const slot = g.slots[20];
  g.act(2, { type: 'draw', end: 'any', slot });
  const other = g.hands[2][0];
  assert.equal(g.giveBack(2, { slot }, other), true);
  assert.deepEqual([g.wall[g.slots.indexOf(slot)], g.hands[2].length], [other, 13]);
  g.phase = 'over';
  g.result = { winner: null };
  assert.deepEqual(g.accuse(3, 1, 'pond').review, [{ took: thrown, gave: decoy }]);
});

test('tiles can be grabbed while a thrown tile is up for claim, and claims follow the hands', () => {
  const s = setup(1, '5m 5m 1p 4p 7p 1s 4s 7s E S W N N', '5m');
  s.throwIt();
  assert.equal(s.g.phase, 'claim');
  assert.equal(s.g.takeThrown(3, 0, 0), false); // the one being claimed
  assert.equal(s.g.takeFrom(3, 1, s.g.hands[1].indexOf(T('5m')[0])), true);
  assert.ok(!s.g.options(1).some((o) => o.type === 'pong'));
  assert.deepEqual([s.g.phase, s.g.turn], ['draw', 1]); // nothing left to claim with, so play moves on
  assert.equal(s.g.putBack(3), true);
});

test('gang shang kai hua: winning on the tile after a kong adds 3 on top of self draw', () => {
  const s = setup(1, 'E E E 1m 1m 1m 2m 3m 4m 5m 5m 5m 9m', 'E');
  s.throwIt();
  s.g.act(1, { type: 'kong', kind: T('E')[0] });
  s.g.wall[0] = s.g.wall[1] = T('9m')[0];
  s.g.act(1, { type: 'draw', end: 'back' });
  s.g.act(1, { type: 'win' });
  const points = Object.fromEntries(s.g.result.lines.map((l) => [l.label, l.points]));
  assert.deepEqual([points['Self draw'], points.Kong, points['Gang shang kai hua']], [9, 3, 3]);
});
