(function () {
  'use strict';
  const { RULES, POINTS } = Mahjong;
  const { Room } = MahjongRoom;
  const { tile, nameOf, SUITS } = Draw;
  const $ = (id) => document.getElementById(id);
  const DIRECTIONS = ['East', 'South', 'West', 'North'];
  // Where each player's name goes, as you see the table: you, right, across, left.
  const SPOTS = ['left:.75rem;bottom:.75rem', 'right:.75rem;top:38%', 'left:50%;top:.4rem;transform:translateX(-50%);flex-direction:row;width:max-content', 'left:.75rem;top:38%'];
  const COLORS = ['#b3201a', '#8a4b9c', '#1f5aa6', '#5a5f57'];
  const ICONS = ['🐼', '🐯', '🐰', '🐲', '🐵', '🦊', '🐸', '🐨', '🐷', '🐱', '🐶', '🐔', '🦝', '🐙', '🦄', '🐺', '🦁', '🐮', '🐧', '🦉', '😈', '🥷', '👻', '🤠'];
  const pictureOf = (p, i) => (p.bot ? '🤖' : ICONS[p.icon ?? i]);
  const SHOUTS = { pong: 'Pong!', chow: 'Chow!', kong: 'Kong!', win: 'Win!' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const signed = (n) => (n > 0 ? '+' + n : String(n));

  // For testing: ?seed=5 deals the same tiles every time, ?fast=1 skips all waiting.
  const params = new URLSearchParams(location.search);
  const FAST = params.has('fast');
  const RESULT_WAIT = FAST ? 0 : 1800;
  const ROLL_STEP = FAST ? 0 : 1050;
  const ZOOM_AT = 900;
  let winHand = null, winAt = 0, winTimer = 0;
  let peek = false; // looking at the winning hand again after the wall was revealed
  function seeded(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Your own point values are remembered on this computer.
  let myPoints = { ...POINTS };
  try { Object.assign(myPoints, JSON.parse(localStorage.getItem('mahjong-points') || '{}')); } catch { /* start from the usual values */ }

  let link = null; // how messages reach the table: { send(message), close() }
  let state = null; // the last thing the table told us
  let stage = null; // the 3D table
  let picked = null; // the tile you lifted: { kind, key }
  let seenHand = null; // hand number on screen
  let dealtHand = null; // hand number whose dice have been rolled on screen
  let rolling = false; // dice are in the air
  let resultAt = 0;
  let resultTimer = 0;
  let clockEnds = null;
  const canDo = (type) => !!state && !!state.view && state.view.options.some((o) => o.type === type);
  const act = (action) => { picked = null; link.send({ t: 'act', action }); };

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

  // ---------- alone, against bots ----------
  function playAlone() {
    let timer = 0;
    const room = new Room({
      send: (seat, m) => { const copy = JSON.stringify(m); queueMicrotask(() => { if (link === me) receive(JSON.parse(copy)); }); },
      now: () => performance.now(),
      setTimer: (ms) => { clearTimeout(timer); if (ms !== null) timer = setTimeout(() => room.tick(), ms); },
      save: () => {},
    }, { alone: true, instant: FAST, ...(params.has('seed') ? { rng: seeded(Number(params.get('seed'))) } : {}) });
    const me = { send: (m) => room.handle(0, m), close: () => clearTimeout(timer) };
    link = me;
    room.join($('name').value.trim() || 'You', null, null, myIcon);
    room.handle(0, { t: 'points', points: myPoints });
    room.handle(0, { t: 'start' });
  }
  // The clock stops while you read or look away, but only when you play alone.
  function checkPause() {
    if (state && state.alone && link) link.send({ t: 'pause', on: document.hidden || $('rules').open || $('points').open });
  }

  // ---------- online rooms ----------
  const tokenKey = (code) => 'mahjong-freedom-seat-' + code;
  async function makeRoom() {
    trouble('');
    try {
      const answer = await fetch('api/rooms', { method: 'POST' });
      if (!answer.ok) throw new Error(answer.status);
      const { code } = await answer.json();
      enterRoom(code, true);
    } catch { trouble('Online rooms only work on the online version of the game. Check your connection and try again.'); }
  }
  function enterRoom(code, mine = false) {
    trouble('');
    let done = false, ws = null, tries = 0, beat = 0;
    const me = {
      send: (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); },
      close: () => { done = true; clearInterval(beat); if (ws) ws.close(); },
    };
    link = me;
    const connect = () => {
      ws = new WebSocket(new URL(`api/rooms/${code}/ws`, location.href.split('?')[0]).href.replace(/^http/, 'ws'));
      ws.onopen = () => {
        tries = 0;
        me.send({ t: 'join', name: $('name').value, token: sessionStorage.getItem(tokenKey(code)), saved: localStorage.getItem(tokenKey(code)), icon: myIcon });
        if (mine) { me.send({ t: 'points', points: myPoints }); mine = false; }
      };
      ws.onmessage = (e) => {
        if (link !== me) return;
        const m = JSON.parse(e.data);
        if (m.t === 'state') { $('offline').hidden = true; receive(m); }
        if (m.t === 'seat') { sessionStorage.setItem(tokenKey(code), m.token); localStorage.setItem(tokenKey(code), m.token); sessionStorage.setItem('mahjong-freedom-room', code); }
        if (m.t === 'error') { sessionStorage.removeItem('mahjong-freedom-room'); goHome(); trouble(m.text); }
      };
      ws.onclose = (e) => {
        if (done || link !== me) return;
        if (e.code === 4001) { sessionStorage.removeItem('mahjong-freedom-room'); goHome(); return trouble('You opened this seat in another tab.'); }
        if (!state && ++tries > 3) { goHome(); return trouble('Could not reach that room. Check the code and your connection.'); }
        $('offline').hidden = !state;
        setTimeout(() => { if (!done) connect(); }, Math.min(5000, 700 * ++tries));
      };
    };
    // Keeps the connection from going quiet and being closed.
    beat = setInterval(() => me.send({ t: 'ping' }), 15000);
    connect();
  }
  function trouble(text) { $('trouble').textContent = text; $('trouble').hidden = !text; }

  function goHome() {
    if (link) link.close();
    link = state = picked = seenHand = dealtHand = clockEnds = winHand = null;
    clearTimeout(winTimer);
    rolling = false;
    clearTimeout(resultTimer);
    if (window.speechSynthesis) speechSynthesis.cancel();
    $('offline').hidden = $('game').hidden = $('lobby').hidden = $('result').hidden = true;
    $('home').hidden = false;
  }

  function renderLobby() {
    const { people, me, host, code } = state;
    const count = people.filter(Boolean).length;
    $('code').textContent = code;
    const mine = (i) => (i === me ? ' (you)' : '');
    $('seats').innerHTML = `<h2>${count} of 4 seats taken</h2><p>Pick where you sit. East goes first.</p>` + people.map((p, i) => `<div class="seat ${p ? '' : 'empty'}">${tile(27 + i, 48)}${p ? `<i class="face" style="background:${COLORS[i]}">${pictureOf(p, i)}</i>` : ''}<div><b>${p ? esc(p.name) + mine(i) : 'Empty seat'}</b><span>${DIRECTIONS[i]}${!p ? '' : !p.online ? ' · Lost connection' : i === host ? ' · Host' : ''}</span></div>${!p || !p.online ? `<button type="button" class="btn" data-sit="${i}">Sit here</button>` : ''}</div>`).join('')
      + (me === host ? `<button class="btn yellow" type="button" id="begin">${count === 4 ? 'Start the game' : `Start with ${4 - count} bot${count === 3 ? '' : 's'}`}</button>` : `<p>Waiting for ${esc(people[host] ? people[host].name : 'the host')} to start</p>`);
  }

  // ---------- news from the table ----------
  let noticeSeen = null, noticeTimer = 0;
  function receive(next) {
    const before = state;
    state = next;
    if (next.notice && noticeSeen !== null && next.notice.id !== noticeSeen) {
      $('notice').textContent = next.notice.text;
      $('notice').hidden = false;
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 6000);
    }
    noticeSeen = next.notice ? next.notice.id : 0;
    clockEnds = next.msLeft === null || next.paused ? null : performance.now() + next.msLeft;
    showClock();
    $('home').hidden = true;
    $('lobby').hidden = next.phase !== 'lobby';
    $('game').hidden = next.phase !== 'play';
    if (next.phase === 'lobby') { seenHand = dealtHand = winHand = null; $('result').hidden = true; return renderLobby(); }
    if (!stage) {
      try {
        stage = Table3D($('table'), {
          pick, discard, dice: useDice, arranged: () => { renderKeys(state.view); tellShape(); }, draw: (end, slot) => act(end === 'any' ? { type: 'draw', end, slot } : { type: 'draw', end }),
          take: (from, index) => link.send({ t: 'take', from, index }),
          takeThrown: (from, index) => link.send({ t: 'takethrown', from, index }),
          give: (spot, key) => { const t = tileOf(key); if (!t) return; thrownId = t.id; link.send({ t: 'give', spot, kind: t.kind }); }, instant: FAST, moved: () => stage && placeLabels(),
        });
      } catch (err) {
        console.error(err);
        goHome();
        return trouble('The 3D table could not load. Check your internet connection, then reload the page.');
      }
    }
    const { view } = next;
    const old = before && before.view;
    if (old && next.calls !== before.calls && view.event) say(CALLS[view.event.type]);
    if (rolling) return;
    const fresh = view.handNo !== seenHand;
    if (fresh) { seenHand = view.handNo; myTiles = []; drawnId = null; picks.who = picks.what = ''; }
    if (view.dice && dealtHand !== view.handNo) {
      dealtHand = view.handNo;
      if (old && !fresh && old.phase === 'roll') return rollDice(view);
    }
    update(false, fresh);
  }

  function rollDice({ dice, dealer, seats, me }) {
    rolling = true;
    showClock();
    $('bar').innerHTML = '';
    stage.rollDice(dice, (dealer - me + 4) % 4);
    const still = link;
    setTimeout(() => {
      if (link !== still) return;
      setTimeout(() => {
        if (link !== still) return;
        rolling = false;
        if (state.phase !== 'play') return;
        showClock();
        update(state.view.handNo === dealtHand && !state.view.last);
      }, ROLL_STEP);
    }, ROLL_STEP);
  }

  function update(deal = false, fresh = false) {
    if (rolling || !state || !state.view) return;
    const { view } = state;
    const showcase = false; // thrown tiles go straight to the table, nothing calls them out
    // A win: the hand turns face up, then rises toward you. Revealing the wall puts it back down.
    const won = view.phase === 'over' && view.result.winner !== null;
    let win = null;
    clearTimeout(winTimer);
    if (won) {
      if (winHand !== view.handNo) { winHand = view.handNo; winAt = performance.now() + (FAST ? 0 : ZOOM_AT); peek = false; }
      const wait = winAt - performance.now();
      win = wait <= 0 && (!state.revealed || peek) ? 'zoom' : 'flip';
      if (wait > 0) winTimer = setTimeout(() => update(), wait);
    } else winHand = null;
    picked = null;
    arrange(view);
    view.layouts = state.layouts;
    stage.sync(view, { showcase, deal, fresh, win });
    tellShape();
    render(view, showcase);
    if (view.phase !== 'over') { resultAt = 0; return; }
    if (!resultAt) resultAt = performance.now() + RESULT_WAIT;
    clearTimeout(resultTimer);
    if ($('again')) return renderFinal();
    resultTimer = setTimeout(() => { if (state && state.view && state.view.phase === 'over' && !$('again')) renderResult(state.view); }, Math.max(0, resultAt - performance.now()));
  }

  // Let the others see your stacks and fallen tiles.
  let toldShape = 'null';
  function tellShape() {
    const { view } = state;
    if (view.phase === 'over' || view.phase === 'roll') { toldShape = 'null'; return; }
    const spots = stage.arrangement(view.hand, view.drawn);
    if (JSON.stringify(spots) === toldShape) return;
    toldShape = JSON.stringify(spots);
    link.send({ t: 'layout', spots });
  }

  // Keep the labels next to the 3D things they belong to.
  function placeLabels() {
    const height = $('table').clientHeight;
    const at = stage.screenOf(stage.showSpot);
    $('call').style.left = at.x + 'px';
    if (!rolling) $('call').style.top = at.y + height * 0.115 + 'px';
    $('bar').style.bottom = `calc(${height - stage.handEdge()}px + .7rem)`;
  }

  function render(view, showcase) {
    placeLabels();
    if (view.phase !== 'over') { $('result').hidden = true; $('result').innerHTML = ''; }
    $('call').hidden = !showcase;
    if (showcase) {
      const html = `${esc(view.seats[view.last.from].name)} threw<b>${nameOf(view.last.kind)}</b>`;
      if ($('call').innerHTML !== html) $('call').innerHTML = html;
    }
    const gone = state.alone ? [] : state.people.filter((p) => p && !p.bot && !p.online).map((p) => p.name);
    $('paused').hidden = !gone.length;
    if (gone.length) {
      $('paused').innerHTML = `<b>Game paused</b><span>Waiting for ${esc(gone.join(' and '))} to come back</span><span>They can rejoin with room code ${esc(state.code)}</span>`
        + (state.me === state.host ? '<button type="button" class="btn" id="end">End game</button>' : '');
    }
    $('info').innerHTML = `<b>Round ${view.round} of ${RULES.rounds}</b>East: ${esc(view.seats[view.dealer].name)}${state.alone ? '' : `<br>Room ${esc(state.code)}`}`;
    $('players').innerHTML = view.seats.map((s, i) => {
      const person = state.people[i];
      const shout = view.phase === 'claim' && state.waiting.includes(i) ? 'Wait!' : view.event && view.event.seat === i ? SHOUTS[view.event.type] : '';
      const away = person.bot ? (state.alone ? '' : '<div class="lock">Bot</div>') : person.online ? '' : '<div class="lock">Away</div>';
      return `<div class="player" style="${SPOTS[(i - view.me + 4) % 4]}"><div class="face" style="background:${COLORS[i]}">${pictureOf(person, i)}</div><div class="plate">${esc(s.name)} · ${DIRECTIONS[s.wind]}<span>${s.score} points</span></div>${s.lock === null ? '' : `<div class="lock">Only ${SUITS[s.lock]}</div>`}${away}${shout ? `<div class="shout">${shout}</div>` : ''}</div>`;
    }).join('');
    renderKeys(view);
    renderBar(view);
    if (gone.length) $('bar').innerHTML = '';
  }

  // ---------- calling out cheaters ----------
  const picks = { who: '', what: '' };
  function cheatText(what, view) {
    if (what.startsWith('hand:')) return `took a tile from ${esc(view.seats[what.slice(5)].name)}'s hand`;
    return { pond: 'took a thrown tile off the table', middle: 'took from the middle of the wall', end: 'took from the wrong end of the wall', turn: 'took from the wall out of turn', nodraw: 'threw without taking a tile', throw: 'threw out of turn' }[what];
  }
  // The video review of a good call.
  const replay = (a) => 'Review: ' + a.review.map((r) => (r.gave === undefined ? `took ${nameOf(r.took)}`
    : r.gave === null ? `took ${nameOf(r.took)} and kept it` : r.gave === r.took ? `took ${nameOf(r.took)} and put it back`
      : `took ${nameOf(r.took)} and gave back ${nameOf(r.gave)}`)).join(', ') + '.';
  function cheatBox(view) {
    const said = state.accusations.map((a) => `<p>${esc(view.seats[a.by].name)} said ${esc(view.seats[a.who].name)} ${cheatText(a.what, view)}. ${a.right ? `<b>Caught!</b> ${replay(a)} ${esc(view.seats[a.who].name)} pays ${a.amount}.` : `<b>Wrong.</b> ${esc(view.seats[a.by].name)} ${a.by === view.me ? 'pay' : 'pays'} ${a.amount}.`}</p>`).join('');
    if (state.accusations.some((a) => a.by === view.me)) return `<div class="cheat">${said}</div>`;
    const who = view.seats.map((s, i) => (i === view.me ? '' : `<option value="${i}" ${picks.who === String(i) ? 'selected' : ''}>${esc(s.name)}</option>`)).join('');
    const whats = ['pond', 'middle', 'end', 'turn', 'nodraw', 'throw', ...[0, 1, 2, 3].map((i) => 'hand:' + i)];
    const what = whats.map((w) => `<option value="${w}" ${picks.what === w ? 'selected' : ''}>${cheatText(w, view)}</option>`).join('');
    return `<div class="cheat">${said}<h3>Did anyone cheat?</h3><select id="cheat-who" aria-label="Who cheated"><option value="">Who?</option>${who}</select> <select id="cheat-what" aria-label="What they did"><option value="">Did what?</option>${what}</select> <button class="btn" type="button" id="accuse">You cheated!</button><p>Right: they pay you the winning amount. Wrong: you pay them.</p></div>`;
  }

  // ---------- tidy up ----------
  $('sort').addEventListener('click', () => {
    if (!state || !state.view || rolling || !live(state.view)) return;
    myTiles.sort((a, b) => a.kind - b.kind);
    drawnId = null;
    stage.tidy();
    update();
  });
  // "You messed with my tiles!"
  $('catch').addEventListener('click', () => {
    if (!state || !state.view || !live(state.view)) return;
    const { seats, me } = state.view;
    $('caught').innerHTML = `<form method="dialog"><h2 id="caught-title">Who messed with your tiles?</h2><p>Right: they give it back and pay you ${RULES.caught}. Wrong: you pay them ${RULES.caught}.</p><div class="go">${seats.map((s, i) => (i === me ? '' : `<button class="btn red" value="${i}">${esc(s.name)}</button>`)).join('')}<button class="btn" value="cancel">Never mind</button></div></form>`;
    $('caught').returnValue = 'cancel';
    $('caught').showModal();
  });
  $('caught').addEventListener('close', () => {
    const who = $('caught').returnValue;
    if (link && who !== 'cancel' && who !== '') link.send({ t: 'catch', who: Number(who) });
  });

  // ---------- the clock ----------
  function showClock() {
    const left = clockEnds === null || rolling ? null : Math.max(0, clockEnds - performance.now());
    $('clock').hidden = left === null;
    if (left === null) return;
    const s = Math.ceil(left / 1000);
    if ($('clock').textContent !== String(s)) $('clock').textContent = s;
    $('clock').classList.toggle('low', s <= 3);
  }
  setInterval(showClock, 100);

  // Your hand in the order you put it. The game never sorts it. New tiles go on the right.
  let myTiles = []; // { id, kind }
  let nextId = 0;
  let drawnId = null;
  let thrownId = null; // the exact tile you threw, in case you hold two of them
  function arrange(view) {
    const need = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])];
    const thrown = myTiles.find((t) => t.id === thrownId);
    if (thrown && need.filter((k) => k === thrown.kind).length < myTiles.filter((t) => t.kind === thrown.kind).length) {
      myTiles = myTiles.filter((t) => t !== thrown);
      thrownId = null;
    }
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
    let html = inPlay(view) && view.wallCount > RULES.bonusTiles ? '<button type="button" data-draw="front">Take from the front of the wall</button><button type="button" data-draw="back">Take from the back of the wall</button>' : '';
    if (view.phase !== 'over') {
      html += myTiles.map((t) => `<button type="button" data-key="me:${t.id}" aria-disabled="${!inPlay(view)}">${nameOf(t.kind)}</button>`).join('');
    }
    if (canDo('roll')) html = '<button type="button" data-dice>Throw the dice</button>' + html;
    else if (view.dice && !view.diceCleared) html += '<button type="button" data-dice>Remove the dice</button>';
    $('keys').innerHTML = html;
    const back = had && ($('keys').querySelector(`[data-key="${had}"]`) || $('keys').firstElementChild);
    if (back) back.focus({ preventScroll: true });
  }
  // East throws the dice. Anyone can sweep them off the table afterwards.
  function useDice() {
    if (rolling) return;
    if (canDo('roll')) act({ type: 'roll' });
    else if (state.view.phase !== 'roll') link.send({ t: 'clear' });
  }
  const inPlay = (view) => view.phase === 'draw' || view.phase === 'discard';
  const live = (view) => inPlay(view) || view.phase === 'claim'; // sorting and calling out work at any point in a hand
  const tileOf = (key) => myTiles.find((t) => 'me:' + t.id === key);
  function pick(key) {
    picked = { kind: tileOf(key).kind, key };
    stage.pick(key);
    renderBar(state.view);
  }
  function discard(key) {
    const t = tileOf(key);
    if (!t || !inPlay(state.view)) return;
    thrownId = t.id;
    act({ type: 'discard', kind: t.kind });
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
        if (o.type === 'win') html += button('Sik! 胡', o, 'yellow');
        if (o.type === 'pong') html += button('Pong', o, 'red');
        if (o.type === 'kong') html += button('Kong', o, 'red');
        if (o.type === 'chow') {
          const set = [...o.use, view.last.kind].sort((a, b) => a - b);
          html += button(`Chow <span>${set.map((k) => tile(k, 19)).join('')}</span>`, o, 'eat');
        }
      }
      if (!state.waiting.includes(view.me) && state.msLeft !== null) html += '<button type="button" class="btn yellow" id="wait">Wait</button>';
      html += button('Pass', { type: 'pass' });
      html = `<div>${html}</div>`;
    } else if (opts.length) {
      html = '';
      for (const o of opts) {
        if (o.type === 'win') html += button('Sik! 胡', o, 'yellow');
        if (o.type === 'kong') html += button('Kong ' + nameOf(o.kind), o, 'red');
      }
      if (picked !== null && inPlay(view)) html = `<span>${nameOf(picked.kind)}</span>` + html + button('Discard', { type: 'discard' }, 'yellow');
      if (view.canPutBack) html += '<button type="button" class="btn" id="putback">Put it back</button>';
      if (html) html = `<div class="${barActions.length || view.canPutBack ? '' : 'plain'}">${html}</div>`;
    }
    if (view.canPutBack && !html) html = '<div><button type="button" class="btn" id="putback">Put it back</button></div>';
    $('bar').innerHTML = html;
  }

  function renderResult(view) {
    const r = view.result;
    const won = r.winner !== null;
    $('result').hidden = false;
    $('result').classList.toggle('win', won || !!state.revealed);
    const waitingFor = state.people.map((p, i) => i).filter((i) => !state.people[i].bot && state.people[i].online && !state.ready.includes(i));
    const next = view.finished ? '<button class="btn yellow" type="button" id="next">Final scores</button>'
      : state.ready.includes(view.me) ? `<p>Waiting for ${waitingFor.map((i) => esc(state.people[i].name)).join(', ') || 'the next hand'}</p>`
        : '<button class="btn yellow" type="button" id="next">Next hand</button>';
    const reveal = !state.revealed && view.wallCount ? '<button class="btn" type="button" id="reveal">Reveal tiles</button>' : '';
    if (!won) {
      $('result').innerHTML = state.revealed ? `<div class="card mini"><h2>No winner</h2>${next}</div>`
        : `<div class="card"><h2>No winner</h2><p>Only ${RULES.bonusTiles} tiles left. Nobody pays, East stays the same, and the next win is worth ${state.points.tie} more.</p>${cheatBox(view)}<div class="go">${next}${reveal}</div></div>`;
      return;
    }
    const name = (s) => esc(view.seats[s].name);
    const who = r.winner === view.me ? 'You win' : name(r.winner) + ' wins';
    if (state.revealed && !peek) {
      $('result').innerHTML = `<div class="card mini"><h2>${who} · ${r.total}</h2><button class="btn" type="button" id="peek">Show winning hand</button>${next}</div>`;
      return;
    }
    const how = r.selfDraw ? `Drew the winning tile. Everyone pays ${r.total}.` : `${r.from === view.me ? 'You' : name(r.from)} threw the winning tile and ${r.from === view.me ? 'pay' : 'pays'} ${r.total}.`;
    $('result').innerHTML = `<div class="card"><h2>${who}</h2><p>${how}</p>
      <div class="cols">
        <div><h3>Bonus tiles</h3><div class="bonus">${r.bonus.map((b) => `<div class="${b.hit ? 'hit' : ''}">${tile(b.kind, 40)}</div>`).join('') || 'No tiles left to draw'}</div><p>${DIRECTIONS[r.wind]} scores on ${r.numbers.join(', ').replace(/, (\d)$/, ' and $1')}</p></div>
        <div><h3>Points</h3><dl>${r.lines.map((l) => `<dt>${l.label}</dt><dd>+${l.points}</dd>`).join('')}<dt class="total">Total</dt><dd class="total">${r.total}</dd></dl></div>
        <div><h3>Scores</h3><dl>${view.seats.map((s, i) => `<dt>${esc(s.name)}${r.change[i] ? ` (${signed(r.change[i])})` : ''}</dt><dd>${s.score}</dd>`).join('')}</dl></div>
      </div>${cheatBox(view)}<div class="go">${next}${reveal}${state.revealed ? '<button class="btn" type="button" id="peek">Back to the table</button>' : ''}</div></div>`;
  }

  function renderFinal() {
    const { seats, me } = state.view;
    const order = seats.map((s, i) => ({ ...s, i })).sort((a, b) => b.score - a.score);
    const top = order.filter((s) => s.score === order[0].score);
    const title = top.length > 1 ? top.map((s) => esc(s.name)).join(' and ') + ' tie for first' : top[0].i === me ? 'You win the game' : esc(top[0].name) + ' wins the game';
    const again = me === state.host ? '<button class="btn yellow" type="button" id="again">New game</button>' : `<p id="again">Waiting for ${esc(state.people[state.host].name)} to start a new game</p>`;
    $('result').innerHTML = `<div class="card final"><h2>${title}</h2><p>Final scores after ${RULES.rounds} rounds</p><dl>${order.map((s) => `<dt>${esc(s.name)}</dt><dd>${signed(s.score)}</dd>`).join('')}</dl><div class="go">${again}</div></div>`;
  }

  // ---------- buttons ----------
  $('keys').addEventListener('focusin', (e) => { if (e.target.dataset.key) pick(e.target.dataset.key); });
  $('keys').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.dice !== undefined) useDice();
    else if (b.dataset.key) discard(b.dataset.key);
    else act({ type: 'draw', end: b.dataset.draw });
  });
  $('bar').addEventListener('click', (e) => {
    if (e.target.id === 'wait') return link.send({ t: 'wait' });
    if (e.target.id === 'putback') return link.send({ t: 'putback' });
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const action = barActions[b.dataset.act];
    if (action.type === 'discard') discard(picked.key);
    else act(action);
  });
  $('result').addEventListener('click', (e) => {
    if (e.target.id === 'again' && e.target.tagName === 'BUTTON') {
      if (!state.alone) return link.send({ t: 'again' });
      goHome();
      return playAlone();
    }
    if (e.target.id === 'accuse') {
      if (picks.who === '' || picks.what === '') return;
      return link.send({ t: 'accuse', who: Number(picks.who), what: picks.what });
    }
    if (e.target.id === 'reveal') { peek = false; return link.send({ t: 'reveal' }); }
    if (e.target.id === 'peek') { peek = !peek; return update(); }
    if (e.target.id !== 'next') return;
    if (state.view.finished) return renderFinal();
    link.send({ t: 'next' });
  });
  $('result').addEventListener('change', (e) => {
    if (e.target.id === 'cheat-who') picks.who = e.target.value;
    if (e.target.id === 'cheat-what') picks.what = e.target.value;
  });
  $('lobby').addEventListener('click', async (e) => {
    const seat = e.target.closest('[data-sit]');
    if (seat) link.send({ t: 'sit', seat: Number(seat.dataset.sit) });
    if (e.target.id === 'begin') link.send({ t: 'start' });
    if (e.target.id === 'copy') {
      const url = location.href.split(/[?#]/)[0] + '?room=' + state.code;
      try { await navigator.clipboard.writeText(url); e.target.textContent = 'Copied'; } catch { prompt('Copy this link:', url); }
      setTimeout(() => { e.target.textContent = 'Copy invite link'; }, 2000);
    }
    if (e.target.id === 'quit') leaveTable();
  });
  function leaveTable() {
    link.send({ t: 'leave' });
    const { code, phase } = state;
    if (code) {
      sessionStorage.removeItem('mahjong-freedom-room');
      if (phase === 'lobby') { sessionStorage.removeItem(tokenKey(code)); localStorage.removeItem(tokenKey(code)); }
    }
    goHome();
    if (code && phase !== 'lobby') $('room-code').value = code; // your seat is still there
  }
  $('paused').addEventListener('click', (e) => { if (e.target.id === 'end' && confirm('End this game for everyone? Scores will be lost.')) link.send({ t: 'end' }); });
  $('leave').addEventListener('click', () => {
    if (confirm(state.alone ? 'Leave this game? Scores will be lost.' : 'Leave for now? The game pauses until you come back with the same room code.')) leaveTable();
  });

  let myIcon = Number(localStorage.getItem('sticky-icon') || Math.floor(Math.random() * ICONS.length));
  function showIcons() {
    $('icons').innerHTML = '<legend>Your picture</legend>' + ICONS.map((x, i) => `<button type="button" data-icon="${i}" aria-pressed="${i === myIcon}" aria-label="Picture ${i + 1}">${x}</button>`).join('');
  }
  $('icons').addEventListener('click', (e) => {
    const b = e.target.closest('[data-icon]');
    if (!b) return;
    myIcon = Number(b.dataset.icon);
    localStorage.setItem('sticky-icon', myIcon);
    showIcons();
    $('icons').querySelector(`[data-icon="${myIcon}"]`).focus();
  });
  showIcons();
  $('name').value = localStorage.getItem('mahjong-name') || '';
  $('room-code').value = (params.get('room') || '').toUpperCase().slice(0, 4);
  const remember = () => localStorage.setItem('mahjong-name', $('name').value.trim());
  $('start').addEventListener('submit', (e) => {
    e.preventDefault();
    remember();
    const how = e.submitter ? e.submitter.value : 'alone';
    if (how === 'make') return makeRoom();
    if (how !== 'join') { trouble(''); return playAlone(); }
    const code = $('room-code').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(code)) return trouble('Type the 4-character room code your friend sent you.');
    enterRoom(code);
  });
  // Enter in the code box joins that room instead of starting a game alone.
  $('room-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('start').requestSubmit($('join')); } });

  function showRules() {
    const points = state ? state.points : myPoints;
    const claimSeconds = state ? state.claimSeconds : 5;
    $('rules').innerHTML = `<h2 id="rules-title">Rules and points</h2>
    <h3>Ways to win</h3><ul><li>4 sets and a pair in one suit. Winds and dragons can be mixed in.</li><li>Pong pong hu: 4 pongs or kongs and a pair, in any suits</li><li>7 pairs, in any suits. Four of the same tile counts as 2 pairs.</li><li>Qing yi se: every tile in one suit, no winds or dragons</li><li>Shi san yao (13 orphans): every 1 and 9, every wind and every dragon, plus one more of any of them</li></ul>
    <h3>Taking tiles</h3><ul><li>Your tiles stand on the table and are never sorted for you. Put them anywhere in front of you, or drop one on top of another to stack. Set it too near the side, or pull out what is under it, and it falls. Drag into the middle to throw.</li><li>You can throw at any time and take any tile from the wall.</li><li>Drag another player's tile to your side to sneak it. It only flips once you let go there. Press Put it back to return it, or drag any of your tiles onto their row to slip them a different one.</li><li>You can drag a thrown tile or any wall tile to your side too. Put a different tile back by dragging it onto the exact empty spot.</li><li>Tapping only takes the next tile in the wall. Any other wall tile has to be dragged, so you don't cheat by accident.</li><li>Think someone messed with your tiles? Press My tiles! and name them. Right: the tile comes back and they pay you ${RULES.caught}. Wrong: you pay them ${RULES.caught}.</li><li>Press Sort to tidy your tiles.</li><li>After each hand you can call out one cheater. Name who and exactly what they did. Right: they pay you the winning amount (${points.base} if nobody won). Wrong: you pay them that amount.</li><li>Nothing says whose turn it is or what was thrown. Keep track yourselves.</li><li>On your turn, take the next tile from the wall, where the last player took theirs. After a kong, take from the other end.</li><li>Nothing stops you or warns you. Taking from the wrong end, taking or throwing out of turn, and throwing without taking a tile are all cheating, if someone calls it out.</li><li>Turns have no time limit.</li><li>When you can take a thrown tile, you have ${claimSeconds} seconds. Press Wait to get 30 seconds to think.</li><li>If you are next to draw, there is no countdown. Take your time, then take the tile or press Pass.</li><li>A win, pong or kong still goes ahead of someone who is waiting to eat.</li><li>Pong: 3 of the same, from anyone</li><li>Chow (eat): only from the player before you</li><li>Once you eat a suit, you can't eat or pong other suits. Winds and dragons are still fine.</li><li>To win after eating, your whole hand must be that suit, plus any winds and dragons.</li><li>If you already ponged a suit, you can't eat a different one.</li></ul>
    <h3>Points</h3><ul><li>Any win: ${points.base}</li><li>Self draw: +${points.selfDraw}, and all 3 players pay</li><li>7 pairs: +${points.sevenPairs}</li><li>Qing yi se: +${points.oneSuit}</li><li>Shi san yao: +${points.orphans}</li><li>Each kong in the winning hand: +${points.kong}</li><li>Gang shang kai hua (win on the tile you take after a kong): +${points.kongDraw ?? POINTS.kongDraw}, on top of self draw</li><li>These all stack. On a discard win, only the thrower pays.</li></ul>
    <h3>East and rounds</h3><ul><li>East throws the dice by clicking them. Click them again to clear them away. East rolls two dice. Count that many players to the right, starting with East, to find the wall. Then count that many stacks in and deal from there.</li><li>A hand ends when ${RULES.bonusTiles} tiles are left. Those are never drawn.</li><li>If East wins or nobody does, East stays. If anyone else wins, East moves to the player on the right.</li><li>Each time East moves, a round ends. A game is ${RULES.rounds} rounds.</li><li>If nobody wins, the next win is worth +${points.tie}. More ties in a row add up.</li></ul>
    <h3>Bonus tiles</h3><ul><li>The winner draws ${RULES.bonusTiles} more tiles. Each match is +${points.bonusEach}.</li><li>${bonusText}</li><li>Any suit counts. Winds and dragons don't.</li><li>Directions go around to the right from whoever is East that hand.</li></ul>
    <form method="dialog"><button class="btn yellow">Close</button></form>`;
    $('rules').showModal();
    checkPause();
  }
  document.querySelectorAll('[data-rules]').forEach((b) => b.addEventListener('click', showRules));

  // ---------- editing points ----------
  const POINT_LABELS = {
    base: 'Any win', selfDraw: 'Self draw', sevenPairs: '7 pairs', oneSuit: 'Qing yi se', orphans: 'Shi san yao',
    kong: 'Each kong', kongDraw: 'Gang shang kai hua', bonusEach: 'Each matching bonus tile', tie: 'After a tie',
  };
  let shownScores = null;
  // Every win, tie and penalty so far, one line each.
  function historyTable() {
    const view = state && state.view;
    if (!view || !view.history.length) return '';
    const rows = view.history.map((h) => `<tr><td>${h.round}</td><th scope="row">${esc(h.what)}</th>${h.change.map((n) => `<td>${n ? signed(n) : ''}</td>`).join('')}</tr>`).join('');
    return `<h3>Score history</h3><table class="history"><thead><tr><th>Round</th><th></th>${view.seats.map((s) => `<th>${esc(s.name)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody><tfoot><tr><td></td><th scope="row">Total</th>${view.seats.map((s) => `<td>${signed(s.score)}</td>`).join('')}</tr></tfoot></table>`;
  }
  function showPoints() {
    const now = state ? state.points : myPoints;
    const locked = !!state && state.me !== state.host;
    shownScores = state && state.view ? state.view.seats.map((s) => s.score) : null;
    const field = (id, label, value, min, note = '') => `<label for="${id}">${label}${note}</label><input id="${id}" name="${id}" type="number" inputmode="numeric" required step="1" min="${min}" max="99999" value="${value}">`;
    $('points').innerHTML = `<form method="dialog"><h2 id="points-title">Points</h2>
      <p>The first number is for any win. The rest are added on top. ${locked ? `Only the host, ${esc(state.people[state.host].name)}, can change them.` : state && !state.alone ? 'Everyone sees what you change. New values start with the next hand.' : 'Changes count from the next win.'}</p>
      <div class="fields">${Object.keys(POINT_LABELS).map((k) => field('p-' + k, POINT_LABELS[k], now[k] ?? POINTS[k], 0, ['oneSuit', 'orphans'].includes(k) ? ` <small data-total="${k}"></small>` : '')).join('')}</div>
      ${shownScores ? `<h3>Players' scores</h3><div class="fields">${shownScores.map((n, i) => field('s-' + i, esc(state.view.seats[i].name), n, -99999)).join('')}</div>` : ''}
      ${historyTable()}
      <div class="go">${locked ? '' : '<button class="btn yellow" value="save">Save</button>'}<button class="btn" value="cancel" formnovalidate>${locked ? 'Close' : 'Cancel'}</button>${locked ? '' : '<button class="btn" type="button" id="usual">Usual points</button>'}</div></form>`;
    if (locked) document.querySelectorAll('#points input').forEach((x) => { x.disabled = true; });
    showTotals();
    $('points').returnValue = 'cancel';
    $('points').showModal();
    checkPause();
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
    checkPause();
    if ($('points').returnValue !== 'save') return;
    for (const k of Object.keys(POINT_LABELS)) myPoints[k] = Number($('p-' + k).value);
    localStorage.setItem('mahjong-points', JSON.stringify(myPoints));
    // Scores are sent as differences, in case someone won while this window was open.
    if (link && state) link.send({ t: 'points', points: myPoints, scores: shownScores && state.view ? shownScores.map((n, i) => Number($('s-' + i).value) - n) : undefined });
  });
  $('rules').addEventListener('close', checkPause);
  document.addEventListener('visibilitychange', checkPause);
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

  if (window.THREE) {
    try { Dragons.portrait(THREE, $('dragon-art')); } catch (err) { console.error(err); }
  }

  // Text and buttons grow with the window. The 3D table fits itself.
  function fit() {
    document.documentElement.style.fontSize = Math.max(7, 16 * Math.min(innerWidth / 1280, innerHeight / 720)) + 'px';
    if (stage) update();
  }
  addEventListener('resize', fit);
  fit();

  // Closing or leaving the page: tell the table straight away. Coming back with the Back button starts clean.
  addEventListener('pagehide', () => { if (link) link.close(); });
  addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

  // Refreshed the page in the middle of an online game: go straight back to your seat.
  const lastRoom = sessionStorage.getItem('mahjong-freedom-room');
  if (lastRoom && (!params.get('room') || params.get('room').toUpperCase() === lastRoom)) enterRoom(lastRoom);
})();
