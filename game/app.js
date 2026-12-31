(function () {
  'use strict';
  const { Game, botMove, RULES, POINTS } = Mahjong;
  const { tile, nameOf, SUITS } = Draw;
  const $ = (id) => document.getElementById(id);
  const ME = 0;
  const WINDS = ['East', 'South', 'West', 'North'];
  const SPOTS = ['left:.75rem;bottom:9.5rem', 'right:.75rem;top:32%', 'left:15rem;top:.6rem', 'left:.75rem;top:32%'];
  const COLORS = ['#b3201a', '#8a4b9c', '#1f5aa6', '#5a5f57'];
  const SHOUTS = { pong: 'Pong!', chow: 'Chow!', kong: 'Kong!', win: 'Win!' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const signed = (n) => (n > 0 ? '+' + n : String(n));

  // ?seed=5 deals the same tiles every time, ?fast=1 skips the bots' thinking pause. Both are for testing.
  const params = new URLSearchParams(location.search);
  const BOT_WAIT = params.has('fast') ? 0 : 750;
  function seeded(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const SHOW = params.has('fast') ? 0 : 1300; // how long a thrown tile stays in the middle
  const RESULT_WAIT = params.has('fast') ? 0 : 1800;

  // Your own point values are remembered on this computer.
  let points = { ...POINTS };
  try { Object.assign(points, JSON.parse(localStorage.getItem('mahjong-points') || '{}')); } catch { /* start from the usual values */ }

  let game = null;
  let stage = null; // the 3D table
  let picked = null; // the tile you lifted: { kind, key }
  let timer = 0;
  let thrownAt = 0;
  let rolling = false; // dice are in the air
  let readyAt = 0; // when the deal has finished moving
  let endedAt = 0;

  // ---------- spoken names ----------
  let voiceOn = localStorage.getItem('mahjong-voice') !== 'off';
  const CALLS = { pong: '碰', chow: '吃', kong: '杠', win: '胡了' };
  const spoken = (k) => (k < 27 ? '一二三四五六七八九'[k % 9] + '万筒条'[Math.floor(k / 9)] : ['东风', '南风', '西风', '北风', '红中', '发财', '白板'][k - 27]);
  // Female Mandarin voices on Windows, Edge, Mac and Chrome, best first.
  const FEMALE = ['Xiaoxiao', 'Xiaoyi', 'Huihui', 'Yaoyao', 'Tingting', 'Ting-Ting', 'Google 普通话'];
  function chineseVoice() {
    const all = speechSynthesis.getVoices().filter((v) => /^(zh|cmn)[-_](CN|Hans)/i.test(v.lang));
    for (const name of FEMALE) {
      const found = all.find((v) => v.name.includes(name));
      if (found) return found;
    }
    return all.find((v) => !/Kangkang|Yunxi|Yunyang|Yunjian/.test(v.name)) || null;
  }
  if (window.speechSynthesis) speechSynthesis.getVoices(); // the list loads in the background
  function say(text) {
    if (!voiceOn || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN';
    u.voice = chineseVoice();
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  function roll(seat) {
    game.act(seat, { type: 'roll' });
    const { dice, seats } = game.view(ME);
    rolling = true;
    clockFor = null;
    showClock();
    $('bar').innerHTML = '';
    stage.rollDice(dice, (seat - ME + 4) % 4);
    const step = params.has('fast') ? 0 : 1050;
    clearTimeout(timer);
    timer = setTimeout(() => {
      $('call').innerHTML = `${esc(seats[seat].name)} rolled<b>${dice[0] + dice[1]}</b>`;
      $('call').style.top = '21%'; // above the dice
      $('call').hidden = false;
      timer = setTimeout(() => { rolling = false; update(true); }, step);
    }, step);
  }

  function move(seat, action) {
    if (action.type === 'roll') return roll(seat);
    const before = game.event;
    game.act(seat, action);
    picked = null;
    if (action.type === 'discard') {
      thrownAt = performance.now();
      say(spoken(action.kind));
    }
    if (game.event && game.event !== before) say(CALLS[game.event.type]);
    if (game.phase === 'over') endedAt = performance.now();
    update();
  }

  function update(deal = false, fresh = false) {
    if (rolling) return;
    clearTimeout(timer);
    const now = performance.now();
    if (deal) readyAt = now + (params.has('fast') ? 0 : 2500);
    const view = game.view(ME);
    const showLeft = view.last ? thrownAt + SHOW - now : 0;
    const showcase = !!view.last && (view.phase === 'claim' || showLeft > 0 || (view.phase === 'over' && view.result.winner !== null && !view.result.selfDraw));
    if (deal) myTiles = [];
    picked = null;
    arrange(view);
    stage.sync(view, { showcase, deal, fresh });
    setClock(view, Math.max(0, readyAt - now));
    render(view, showcase);
    const again = (ms, fn) => { timer = setTimeout(fn, Math.max(0, ms)); };
    if (view.phase === 'over') return again(endedAt + RESULT_WAIT - now, () => renderResult(view));
    const bot = [1, 2, 3].find((s) => game.options(s).length);
    if (bot === undefined) {
      if (view.phase === 'draw' && showLeft > 0) again(showLeft, () => update());
      return;
    }
    const wait = view.phase === 'roll' ? BOT_WAIT * 1.4 : view.phase === 'discard' ? BOT_WAIT : Math.max(showLeft, BOT_WAIT / 3);
    again(Math.max(wait, readyAt - now), () => move(bot, botMove(game.view(bot))));
  }

  // Keep the labels next to the 3D things they belong to.
  function placeLabels() {
    const height = $('table').clientHeight;
    const at = stage.screenOf(stage.showSpot);
    $('call').style.left = at.x + 'px';
    $('call').style.top = at.y + height * 0.115 + 'px';
    $('bar').style.bottom = `calc(${height - stage.handEdge()}px + .7rem)`;
  }

  function render(view, showcase) {
    placeLabels();
    if (view.phase !== 'over') $('result').hidden = true;
    $('call').hidden = !showcase;
    if (showcase) {
      const html = `${esc(view.seats[view.last.from].name)} threw<b>${nameOf(view.last.kind)}</b>`;
      if ($('call').innerHTML !== html) $('call').innerHTML = html;
    }
    $('info').innerHTML = `<b>Round ${view.round} of ${RULES.rounds}</b>East: ${esc(view.seats[view.dealer].name)}`;
    $('players').innerHTML = view.seats.map((s, i) => {
      const on = view.turn === i && view.phase !== 'over';
      const shout = view.event && view.event.seat === i ? `<div class="shout">${SHOUTS[view.event.type]}</div>` : '';
      return `<div class="player ${on ? 'on' : ''}" style="${SPOTS[i]}"><div class="face" style="background:${COLORS[i]}">${esc([...s.name][0].toUpperCase())}</div><div class="plate">${esc(s.name)} · ${WINDS[s.wind]}<span>${s.score} points</span></div>${s.lock === null ? '' : `<div class="lock">Only ${SUITS[s.lock]}</div>`}${shout}</div>`;
    }).join('');
    renderKeys(view);
    renderBar(view);
  }

  // ---------- the 10-second clock ----------
  const TURN_SECONDS = 10;
  const CLAIM_SECONDS = 4; // to take a thrown tile, unless you press Wait
  let clockFor = null; // which decision the clock is counting for
  let waited = false; // pressed Wait for the tile on the table
  let msLeft = 0;
  let lastTick = 0;
  function setClock(view, extra) {
    const kongs = view.seats[ME].melds.filter((m) => m.type === 'kong').length;
    let what = null;
    if (view.phase === 'claim' && view.options.length) what = 'claim ' + thrownAt;
    else if (view.phase !== 'over' && view.turn === ME && view.options.length) what = `turn ${view.handNo} ${view.phase === 'roll'} ${thrownAt} ${kongs}`;
    if (params.has('fast')) what = null;
    if (what !== clockFor) {
      clockFor = what;
      waited = false;
      msLeft = (view.phase === 'claim' ? CLAIM_SECONDS : TURN_SECONDS) * 1000 + extra;
      lastTick = performance.now();
    }
    showClock();
  }
  function showClock() {
    const s = Math.min(TURN_SECONDS, Math.ceil(msLeft / 1000));
    $('clock').hidden = clockFor === null;
    $('clock').textContent = s;
    $('clock').classList.toggle('low', s <= 3);
  }
  setInterval(() => {
    const now = performance.now(), passed = now - lastTick;
    lastTick = now;
    if (clockFor === null || !game || $('rules').open || $('points').open || document.hidden) return; // an open window pauses it
    msLeft -= passed;
    if (msLeft > 0) return showClock();
    timeUp();
  }, 100);
  function timeUp() {
    if (game.phase === 'claim') return move(ME, { type: 'pass' });
    if (game.phase === 'roll') return move(ME, { type: 'roll' });
    // A normal turn: the game takes a tile and throws it back. After a kong nobody takes the extra tile for you.
    if (game.phase === 'draw' && (!game.fromBack || !myTiles.length)) move(ME, { type: 'draw', end: game.fromBack ? 'back' : 'front' });
    if (game.phase === 'over') return;
    discard('me:' + (drawnId !== null ? drawnId : myTiles[myTiles.length - 1].id));
  }

  // Your hand in the order you put it. The game never sorts it. New tiles go on the right.
  let myTiles = []; // { id, kind }
  let nextId = 0;
  let drawnId = null;
  function arrange(view) {
    const need = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])];
    const kept = [];
    for (const t of myTiles) {
      const i = need.indexOf(t.kind);
      if (i >= 0) { need.splice(i, 1); kept.push(t); }
    }
    myTiles = kept;
    for (const kind of need) myTiles.push({ id: nextId++, kind });
    if (view.drawn === null) drawnId = null;
    else if (need.length) drawnId = myTiles[myTiles.length - 1].id;
    view.mine = myTiles;
    view.gap = drawnId !== null && myTiles[myTiles.length - 1].id === drawnId;
  }

  // Hidden buttons so the game also works from the keyboard: Tab lifts a tile, arrows move it, Enter throws it.
  function renderKeys(view) {
    const had = $('keys').contains(document.activeElement) ? document.activeElement.dataset.key || 'draw' : null;
    const can = (t) => view.options.some((o) => o.type === t);
    let html = can('draw') ? '<button type="button" data-draw="front">Take from the front of the wall</button><button type="button" data-draw="back">Take from the back of the wall</button>' : '';
    if (view.phase !== 'over') {
      html += myTiles.map((t) => `<button type="button" data-key="me:${t.id}" aria-disabled="${!can('discard')}">${nameOf(t.kind)}</button>`).join('');
    }
    $('keys').innerHTML = html;
    const back = had && ($('keys').querySelector(`[data-key="${had}"]`) || $('keys').firstElementChild);
    if (back) back.focus({ preventScroll: true });
  }
  const tileOf = (key) => myTiles.find((t) => 'me:' + t.id === key);
  function pick(key) {
    picked = { kind: tileOf(key).kind, key };
    stage.pick(key);
    renderBar(game.view(ME));
  }
  function discard(key) {
    const { kind } = tileOf(key);
    if (!game.options(ME).some((o) => o.type === 'discard' && o.kind === kind)) return;
    myTiles = myTiles.filter((t) => 'me:' + t.id !== key);
    move(ME, { type: 'discard', kind });
  }

  let barActions = [];
  function renderBar(view) {
    barActions = [];
    const button = (label, action, cls = '') => {
      barActions.push(action);
      return `<button type="button" class="btn ${cls}" data-act="${barActions.length - 1}">${label}</button>`;
    };
    const opts = view.options;
    let html = '';
    if (view.phase === 'claim' && opts.length) {
      html = '<span>Do you want it?</span>';
      for (const o of opts) {
        if (o.type === 'win') html += button('Win', o, 'yellow');
        if (o.type === 'pong') html += button('Pong', o, 'red');
        if (o.type === 'kong') html += button('Kong', o, 'red');
        if (o.type === 'chow') {
          const set = [...o.use, view.last.kind].sort((a, b) => a - b);
          html += button(`Chow <span>${set.map((k) => tile(k, 26)).join('')}</span>`, o, 'eat');
        }
      }
      if (!waited && clockFor) html += '<button type="button" class="btn yellow" id="wait">Wait</button>';
      html += button('Pass', { type: 'pass' });
      html = `<div>${html}</div>`;
    } else if (opts.length) {
      html = picked === null ? '<span>Your turn</span>' : '';
      for (const o of opts) {
        if (o.type === 'roll') html = '<span>You are East</span>' + button('Roll the dice', o, 'yellow');
        if (o.type === 'win') html += button('Win', o, 'yellow');
        if (o.type === 'kong') html += button('Kong ' + nameOf(o.kind), o, 'red');
      }
      if (picked !== null) {
        const { kind } = picked;
        html = `<span>${nameOf(kind)}</span>` + html + button('Discard', { type: 'discard', kind }, 'yellow');
      }
      html = `<div class="${barActions.length ? '' : 'plain'}">${html}</div>`;
    }
    $('bar').innerHTML = html;
  }

  function renderResult(view) {
    const r = view.result;
    $('result').hidden = !r;
    if (!r) return;
    const dead = view.seats.filter((_, i) => r.broken[i]).map((s) => esc(s.name)).join(', ');
    const buttons = (dead ? `<p>Xiao xiang gong this hand: ${dead}</p>` : '') + '<div class="go"><button class="btn yellow" type="button" id="next">' + (view.finished ? 'Final scores' : 'Next hand') + '</button></div>';
    if (r.winner === null) {
      $('result').innerHTML = `<div class="card"><h2>No winner</h2><p>The tiles ran out. Nobody pays, East stays the same, and the next win is worth ${game.points.tie} more.</p>${buttons}</div>`;
      return;
    }
    const name = (s) => esc(view.seats[s].name);
    const who = r.winner === ME ? 'You win' : name(r.winner) + ' wins';
    const how = r.selfDraw ? `Drew the winning tile. Everyone pays ${r.total}.` : `${r.from === ME ? 'You' : name(r.from)} threw the winning tile and ${r.from === ME ? 'pay' : 'pays'} ${r.total}.`;
    $('result').innerHTML = `<div class="card"><h2>${who}</h2><p>${how}</p>
      <div class="tiles"><div>${r.hand.map((k) => tile(k, 48)).join('')}</div><div>${tile(r.winTile, 48)}</div>${r.melds.map((m) => `<div>${m.tiles.map((k) => tile(k, 40)).join('')}</div>`).join('')}</div>
      <div class="cols">
        <div><h3>Bonus tiles</h3><div class="bonus">${r.bonus.map((b) => `<div class="${b.hit ? 'hit' : ''}">${tile(b.kind, 52)}</div>`).join('') || 'No tiles left to draw'}</div><p>${WINDS[r.wind]} scores on ${r.numbers.join(', ').replace(/, (\d)$/, ' and $1')}</p></div>
        <div><h3>Points</h3><dl>${r.lines.map((l) => `<dt>${l.label}</dt><dd>+${l.points}</dd>`).join('')}<dt class="total">Total</dt><dd class="total">${r.total}</dd></dl></div>
        <div><h3>Scores</h3><dl>${view.seats.map((s, i) => `<dt>${esc(s.name)}${r.change[i] ? ` (${signed(r.change[i])})` : ''}</dt><dd>${s.score}</dd>`).join('')}</dl></div>
      </div>${buttons}</div>`;
  }

  function renderFinal(view) {
    const order = view.seats.map((s, i) => ({ ...s, i })).sort((a, b) => b.score - a.score);
    const top = order.filter((s) => s.score === order[0].score);
    const title = top.length > 1 ? top.map((s) => esc(s.name)).join(' and ') + ' tie for first' : top[0].i === ME ? 'You win the game' : esc(top[0].name) + ' wins the game';
    $('result').innerHTML = `<div class="card final"><h2>${title}</h2><p>Final scores after ${RULES.rounds} rounds</p><dl>${order.map((s) => `<dt>${esc(s.name)}</dt><dd>${signed(s.score)}</dd>`).join('')}</dl><div class="go"><button class="btn yellow" type="button" id="again">New game</button></div></div>`;
  }

  $('keys').addEventListener('focusin', (e) => { if (e.target.dataset.key) pick(e.target.dataset.key); });
  $('keys').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.key) discard(b.dataset.key);
    else move(ME, { type: 'draw', end: b.dataset.draw });
  });
  $('keys').addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step || !e.target.dataset.key) return;
    const i = myTiles.indexOf(tileOf(e.target.dataset.key));
    if (!myTiles[i + step]) return;
    [myTiles[i], myTiles[i + step]] = [myTiles[i + step], myTiles[i]];
    drawnId = null;
    update();
  });
  $('bar').addEventListener('click', (e) => {
    if (e.target.id === 'wait') {
      waited = true;
      msLeft = TURN_SECONDS * 1000;
      showClock();
      return renderBar(game.view(ME));
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const action = barActions[b.dataset.act];
    if (action.type === 'discard') discard(picked.key);
    else move(ME, action);
  });
  $('result').addEventListener('click', (e) => {
    if (e.target.id === 'again') return newGame();
    if (e.target.id !== 'next') return;
    if (game.finished()) return renderFinal(game.view(ME));
    game.nextHand();
    picked = null;
    update(false, true);
  });

  $('name').value = localStorage.getItem('mahjong-name') || '';
  $('start').addEventListener('submit', (e) => {
    e.preventDefault();
    localStorage.setItem('mahjong-name', $('name').value.trim());
    newGame();
  });
  function newGame() {
    const name = $('name').value.trim();
    game = new Game([name || 'You', 'Ana', 'Leo', 'Ming'], params.has('seed') ? seeded(Number(params.get('seed'))) : Math.random, points);
    $('home').hidden = true;
    $('game').hidden = false;
    picked = null;
    try {
      if (!stage) stage = Table3D($('table'), { pick, discard, arranged: () => renderKeys(game.view(ME)), draw: (end) => move(ME, { type: 'draw', end }), instant: params.has('fast'), moved: () => stage && placeLabels() });
    } catch (err) {
      console.error(err);
      $('home').hidden = false;
      $('game').hidden = true;
      $('trouble').hidden = false;
      return;
    }
    rolling = false;
    update(false, true);
  }
  $('leave').addEventListener('click', () => {
    if (!confirm('Leave this game? Scores will be lost.')) return;
    clearTimeout(timer);
    rolling = false;
    clockFor = null;
    game = null;
    $('game').hidden = true;
    $('home').hidden = false;
  });

  const bonusText = RULES.bonusNumbers.map((n, i) => `${WINDS[i]} ${n.join(', ')}`).join('; ');
  function showRules() {
    $('rules').innerHTML = `<h2 id="rules-title">Rules and points</h2>
    <h3>Ways to win</h3><ul><li>4 sets and a pair in one suit. Winds and dragons can be mixed in.</li><li>Pong pong hu: 4 pongs or kongs and a pair, in any suits</li><li>7 pairs, in any suits. Four of the same tile counts as 2 pairs.</li><li>Qing yi se: every tile in one suit, no winds or dragons</li><li>Shi san yao (13 orphans): every 1 and 9, every wind and every dragon, plus one more of any of them</li></ul>
    <h3>Taking tiles</h3><ul><li>Drag tiles left or right in your hand to put them in any order, at any time.</li><li>On your turn, take the next tile from the wall, where the last player took theirs. After a kong, take from the other end.</li><li>Xiao xiang gong: if you take from the wrong end, or throw without taking a tile, you can't win that hand. The game won't warn you.</li><li>When you can take a thrown tile, you have ${CLAIM_SECONDS} seconds. Press Wait to get ${TURN_SECONDS} seconds to think.</li><li>You have ${TURN_SECONDS} seconds for each turn. If time runs out, the game takes a tile and throws it. After a kong it only throws, so your hand is short.</li><li>Pong: 3 of the same, from anyone</li><li>Chow (eat): only from the player before you</li><li>Once you eat a suit, you can't eat or pong other suits. Winds and dragons are still fine.</li><li>To win after eating, your whole hand must be that suit, plus any winds and dragons.</li><li>If you already ponged a suit, you can't eat a different one.</li></ul>
    <h3>Points</h3><ul><li>Any win: ${points.base}</li><li>Self draw: +${points.selfDraw}, and all 3 players pay</li><li>7 pairs: +${points.sevenPairs}</li><li>Qing yi se: +${points.oneSuit}</li><li>Shi san yao: +${points.orphans}</li><li>Each kong in the winning hand: +${points.kong}</li><li>These all stack. On a discard win, only the thrower pays.</li></ul>
    <h3>East and rounds</h3><ul><li>East rolls two dice. Count that many players to the right, starting with East, to find the wall. Then count that many stacks in and deal from there.</li><li>If East wins or the tiles run out, East stays. If anyone else wins, East moves to the player on the right.</li><li>Each time East moves, a round ends. A game is ${RULES.rounds} rounds.</li><li>If the tiles run out, the next win is worth +${points.tie}. More ties in a row add up.</li></ul>
    <h3>Bonus tiles</h3><ul><li>The winner draws ${RULES.bonusTiles} more tiles. Each match is +${points.bonusEach}.</li><li>${bonusText}</li><li>Any suit counts. Winds and dragons don't.</li><li>Directions go around to the right from whoever is East that hand.</li></ul>
    <form method="dialog"><button class="btn yellow">Close</button></form>`;
    $('rules').showModal();
  }
  document.querySelectorAll('[data-rules]').forEach((b) => b.addEventListener('click', showRules));

  // ---------- editing points ----------
  const POINT_LABELS = {
    base: 'Any win', selfDraw: 'Self draw', sevenPairs: '7 pairs', oneSuit: 'Qing yi se', orphans: 'Shi san yao',
    kong: 'Each kong', bonusEach: 'Each matching bonus tile', tie: 'After a tie',
  };
  let shownScores = null;
  function showPoints() {
    shownScores = game ? [...game.scores] : null;
    const field = (id, label, value, min, note = '') => `<label for="${id}">${label}${note}</label><input id="${id}" name="${id}" type="number" inputmode="numeric" required step="1" min="${min}" max="99999" value="${value}">`;
    $('points').innerHTML = `<form method="dialog"><h2 id="points-title">Points</h2>
      <p>The first number is for any win. The rest are added on top. Changes count from the next win.</p>
      <div class="fields">${Object.keys(POINT_LABELS).map((k) => field('p-' + k, POINT_LABELS[k], points[k], 0, ['oneSuit', 'orphans'].includes(k) ? ` <small data-total="${k}"></small>` : '')).join('')}</div>
      ${shownScores ? `<h3>Players' scores</h3><div class="fields">${shownScores.map((n, i) => field('s-' + i, esc(game.names[i]), n, -99999)).join('')}</div>` : ''}
      <div class="go"><button class="btn yellow" value="save">Save</button><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn" type="button" id="usual">Usual points</button></div></form>`;
    showTotals();
    $('points').returnValue = 'cancel';
    $('points').showModal();
  }
  function showTotals() {
    document.querySelectorAll('[data-total]').forEach((el) => { el.textContent = `(${Number($('p-base').value) + Number($('p-' + el.dataset.total).value)} in total)`; });
  }
  $('points').addEventListener('input', showTotals);
  $('points').addEventListener('click', (e) => {
    if (e.target.id !== 'usual') return;
    for (const k of Object.keys(POINT_LABELS)) $('p-' + k).value = POINTS[k];
    showTotals();
  });
  $('points').addEventListener('close', () => {
    if ($('points').returnValue !== 'save') return;
    for (const k of Object.keys(POINT_LABELS)) points[k] = Number($('p-' + k).value);
    localStorage.setItem('mahjong-points', JSON.stringify(points));
    if (!game) return;
    Object.assign(game.points, points);
    // Add the difference, in case someone won while this window was open.
    if (shownScores) shownScores.forEach((n, i) => { game.scores[i] += Number($('s-' + i).value) - n; });
    if ($('again')) renderFinal(game.view(ME));
    else update();
  });
  document.querySelectorAll('[data-points]').forEach((b) => b.addEventListener('click', showPoints));

  const art = [[9, 27, 2, 24, 33], [31, 22, 17, 1, 28], [7, 12, 32, 29, 23], [30, 20, 14, 0, 13], [10, 31, 26, 27, 6]];
  $('home-art').innerHTML = art.map((r) => `<div>${r.map((k) => tile(k, 132)).join('')}</div>`).join('');

  const showVoice = () => { $('voice').textContent = voiceOn ? 'Voice: on' : 'Voice: off'; };
  $('voice').addEventListener('click', () => {
    voiceOn = !voiceOn;
    localStorage.setItem('mahjong-voice', voiceOn ? 'on' : 'off');
    showVoice();
    if (voiceOn) say('一条');
    else if (window.speechSynthesis) speechSynthesis.cancel();
  });
  showVoice();
  $('full').hidden = !document.fullscreenEnabled;
  $('full').addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()));
  document.addEventListener('fullscreenchange', () => { $('full').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen'; });

  // Text and buttons grow with the window. The 3D table fits itself.
  function fit() {
    document.documentElement.style.fontSize = Math.max(7, 16 * Math.min(innerWidth / 1280, innerHeight / 720)) + 'px';
    if (game && stage) update();
  }
  addEventListener('resize', fit);
  fit();
})();
