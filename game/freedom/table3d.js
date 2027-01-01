// The 3D table. It gets a view of the game and moves tiles to match it.
// Each side is laid out from its owner's chair: u = right, h = up, v = toward the chair. Side 0 is you, then right, across, left.
(function () {
  'use strict';
  const W = 0.96, H = 1.3, D = 0.8, STEP = 0.98;
  const LAYER = 0.81;
  const YELLOW = 0xf2c14e;

  window.Table3D = function (canvas, handlers) {
    const T = THREE;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const renderer = new T.WebGLRenderer({ canvas, antialias: true });
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    const scene = new T.Scene();
    const color = (c) => new T.Color(c).convertSRGBToLinear();
    scene.background = color('#1c070b');
    const camera = new T.PerspectiveCamera(36, 1, 1, 200);

    // ---------- room and table ----------
    scene.add(new T.HemisphereLight(0xffffff, 0x55604a, 0.6));
    const sun = new T.DirectionalLight(0xfff1dc, 0.5);
    sun.position.set(-9, 26, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 5, far: 50 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    scene.add(sun);

    const texture = (w, h, draw) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      draw(c.getContext('2d'), w, h);
      const t = new T.CanvasTexture(c);
      t.encoding = T.sRGBEncoding;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      return t;
    };
    const speckle = (base, light, dark, n) => (g, w, h) => {
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? light : dark; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    };
    const felt = texture(512, 512, speckle('#1f7a39', 'rgba(255,255,255,.05)', 'rgba(0,0,0,.07)', 26000));
    felt.wrapS = felt.wrapT = T.RepeatWrapping;
    felt.repeat.set(4, 4);
    const wood = texture(512, 64, (g, w, h) => {
      g.fillStyle = '#5a2c16'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 90; i++) { g.fillStyle = i % 2 ? 'rgba(255,190,120,.06)' : 'rgba(0,0,0,.1)'; g.fillRect(0, Math.random() * h, w, 1 + Math.random() * 2); }
    });
    const box = (w, h, d, mat, x, y, z) => {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      scene.add(m);
      return m;
    };
    const EDGE = 12.3;
    box(EDGE * 2, 1, EDGE * 2, new T.MeshStandardMaterial({ map: felt, roughness: 1 }), 0, -0.5, 0);
    const woodMat = new T.MeshStandardMaterial({ map: wood, roughness: 0.45 });
    for (const s of [-1, 1]) {
      box(EDGE * 2 + 1.8, 1.5, 0.9, woodMat, 0, -0.45, s * (EDGE + 0.45)).castShadow = true;
      const side = box(EDGE * 2, 1.5, 0.9, woodMat, s * (EDGE + 0.45), -0.45, 0);
      side.rotation.y = Math.PI / 2;
      side.castShadow = true;
    }
    const floor = new T.Mesh(new T.PlaneGeometry(160, 160), new T.MeshStandardMaterial({ color: color('#33090c'), roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -7;
    scene.add(floor);

    // ---------- dragons ----------
    // Gold rings and the character for dragon, woven into the felt.
    const motif = texture(1024, 1024, (g) => {
      g.strokeStyle = g.fillStyle = 'rgba(242,193,78,.3)';
      for (const [r, w] of [[500, 10], [470, 3], [250, 5]]) { g.lineWidth = w; g.beginPath(); g.arc(512, 512, r, 0, 7); g.stroke(); }
      g.lineWidth = 4;
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2;
        g.beginPath(); g.arc(512 + Math.cos(a) * 435, 512 + Math.sin(a) * 435, 32, a - 1.6, a + 1.6); g.stroke();
      }
      g.font = "700 120px 'Noto Sans SC', 'Microsoft YaHei', sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let i = 0; i < 4; i++) { g.save(); g.translate(512, 512); g.rotate(i * Math.PI / 2 + Math.PI / 4); g.fillText('龍', 0, 340); g.restore(); }
    });
    const woven = new T.Mesh(new T.PlaneGeometry(15, 15), new T.MeshStandardMaterial({ map: motif, transparent: true, roughness: 1, depthWrite: false }));
    woven.rotation.x = -Math.PI / 2;
    woven.position.y = 0.01;
    woven.receiveShadow = true;
    scene.add(woven);
    // One dragon coils along each side of the table, chasing a pearl at the far end.
    for (const [side, look] of [[-1, Dragons.RED], [1, Dragons.JADE]]) {
      const points = [[14.6, 0.6, 12], [13.6, 1.2, 8.5], [15, 0.7, 5.5], [13.7, 2, 2.8], [15, 0.8, 0], [13.7, 1.8, -2.5], [14.6, 1.4, -4.8], [13.9, 2.4, -6.5]];
      scene.add(Dragons.makeDragon(T, { ...look, points: points.map(([x, y, z]) => [x * side, y, z]), facing: [side * 5, 6, 2] }));
    }
    const pearl = Dragons.makePearl(T);
    pearl.position.set(0, 2.2, -14);
    scene.add(pearl);

    // ---------- center console ----------
    const dial = document.createElement('canvas');
    dial.width = dial.height = 512;
    const dialTex = new T.CanvasTexture(dial);
    dialTex.encoding = T.sRGBEncoding;
    const shell = new T.MeshStandardMaterial({ color: color('#171c14'), roughness: 0.5 });
    const console3 = box(4.3, 0.4, 4.3, [shell, shell, new T.MeshStandardMaterial({ map: dialTex, roughness: 0.6 }), shell, shell, shell], 0, 0.2, 0);
    console3.castShadow = true;
    function drawDial(view) {
      const g = dial.getContext('2d');
      g.fillStyle = '#23291f'; g.fillRect(0, 0, 512, 512);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let side = 0; side < 4; side++) {
        const seat = (view.me + side) % 4, on = false; // nothing on the table says whose turn it is
        g.save();
        g.translate(256, 256); g.rotate(-side * Math.PI / 2);
        g.fillStyle = on ? '#f2c14e' : '#39422f'; g.fillRect(-130, 158, 260, 82);
        g.fillStyle = on ? '#16242b' : '#f8f8f3'; g.font = "700 62px 'Noto Sans SC', 'Microsoft YaHei', sans-serif";
        g.fillText(Draw.WINDS[view.seats[seat].wind], 0, 201);
        g.restore();
      }
      g.fillStyle = '#f8f8f3'; g.font = '700 130px Outfit, sans-serif'; g.fillText(view.wallCount, 256, 242);
      g.fillStyle = '#d3e6d3'; g.font = '500 38px Outfit, sans-serif'; g.fillText('tiles left', 256, 326);
      dialTex.needsUpdate = true;
    }

    // ---------- tiles ----------
    function slab(z0, z1, hex) {
      const b = 0.06, r = 0.1, w = W / 2 - b, h = H / 2 - b;
      const s = new T.Shape();
      s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r); s.lineTo(w, h - r); s.quadraticCurveTo(w, h, w - r, h);
      s.lineTo(-w + r, h); s.quadraticCurveTo(-w, h, -w, h - r); s.lineTo(-w, -h + r); s.quadraticCurveTo(-w, -h, -w + r, -h);
      const g = new T.ExtrudeGeometry(s, { depth: z1 - z0 - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 4 });
      g.translate(0, 0, z0 + b);
      const c = color(hex);
      const n = g.attributes.position.count, colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
      return { position: g.attributes.position.array, normal: g.attributes.normal.array, color: colors };
    }
    const halves = [slab(-D / 2, -D / 2 + 0.3, '#4b9a24'), slab(-D / 2 + 0.28, D / 2, '#f4eed6')];
    const tileGeo = new T.BufferGeometry();
    for (const name of ['position', 'normal', 'color']) {
      const a = new Float32Array(halves[0][name].length + halves[1][name].length);
      a.set(halves[0][name]); a.set(halves[1][name], halves[0][name].length);
      tileGeo.setAttribute(name, new T.BufferAttribute(a, 3));
    }
    const tileMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.32 });
    const faceGeo = new T.PlaneGeometry(W * 0.9, H * 0.92);
    const faceTex = Array.from({ length: 34 }, (_, k) => texture(240, 324, (g, w, h) => Draw.paint(k, g, w, h)));
    const faceMat = faceTex.map((map) => new T.MeshStandardMaterial({ map, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 }));
    Draw.ready.then(() => {
      faceTex.forEach((t, k) => { Draw.paint(k, t.image.getContext('2d'), t.image.width, t.image.height); t.needsUpdate = true; });
      if (lastView) drawDial(lastView);
      wake();
    });
    const tiles = Array.from({ length: 136 }, () => {
      const mesh = new T.Mesh(tileGeo, tileMat);
      mesh.castShadow = mesh.receiveShadow = true;
      const face = new T.Mesh(faceGeo, faceMat[0]);
      face.position.z = D / 2 + 0.004;
      face.visible = false;
      mesh.add(face);
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, face, key: null, kind: null, move: null };
    });

    // ---------- dice ----------
    const pips = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]] };
    const dieFace = (n) => new T.MeshStandardMaterial({ roughness: 0.35, map: texture(128, 128, (g) => {
      g.fillStyle = '#f8f8f3'; g.fillRect(0, 0, 128, 128);
      g.fillStyle = n === 1 || n === 4 ? '#b3201a' : '#16242b';
      for (const [x, y] of pips[n]) { g.beginPath(); g.arc(64 + x * 32, 64 + y * 32, n === 1 ? 20 : 13, 0, 7); g.fill(); }
    }) });
    const dieMats = [3, 4, 1, 6, 2, 5].map(dieFace);
    const UP = { 1: [0, 0, 0], 6: [Math.PI, 0, 0], 2: [-Math.PI / 2, 0, 0], 5: [Math.PI / 2, 0, 0], 3: [0, 0, Math.PI / 2], 4: [0, 0, -Math.PI / 2] };
    const dice = [0, 1].map(() => {
      const mesh = new T.Mesh(new T.BoxGeometry(1, 1, 1), dieMats);
      mesh.castShadow = true;
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, roll: null };
    });
    // Thrown from East's side, landing in front of the center.
    function rollDice(values, side, still) {
      dice.forEach((d, i) => {
        const turn = new T.Quaternion().setFromAxisAngle(Y, 0.35 - i * 0.8);
        d.end = { pos: place(side, i ? 0.95 : -0.85, 0.5, i ? 4.3 : 4.8, STAND).pos, quat: turn.multiply(new T.Quaternion().setFromEuler(new T.Euler(...UP[values[i]]))) };
        d.from = place(side, i ? 2.6 : 1.2, 3, 10, STAND).pos;
        d.axis = new T.Vector3(1, 0.4 + i, 0.7 - i).normalize();
        d.mesh.visible = true;
        d.roll = still || calm.matches || document.hidden || handlers.instant ? null : performance.now() + i * 70;
        d.mesh.position.copy(d.end.pos); d.mesh.quaternion.copy(d.end.quat);
      });
      wake();
    }

    // ---------- where everything goes ----------
    const Y = new T.Vector3(0, 1, 0), X = new T.Vector3(1, 0, 0);
    const turnTo = [0, 1, 2, 3].map((s) => new T.Quaternion().setFromAxisAngle(Y, s * Math.PI / 2));
    const tilt = (a) => new T.Quaternion().setFromAxisAngle(X, a);
    const FACE_UP = tilt(-Math.PI / 2), FACE_DOWN = tilt(Math.PI / 2), STAND = tilt(0);
    const place = (side, u, h, v, pose, scale = 1) => ({ pos: new T.Vector3(u, h, v).applyQuaternion(turnTo[side]), quat: turnTo[side].clone().multiply(pose), scale });

    // The four walls form one ring of 68 stacks. Slot 0 is the first tile taken in the deal.
    function wallSpot(slot, breakAt) {
      const stack = (Math.floor(slot / 2) + breakAt) % 68, seat = (4 - Math.floor(stack / 17)) % 4;
      const side = (seat - (lastView ? lastView.me : 0) + 4) % 4;
      return place(side, 6.72 - (stack % 17) * STEP, slot % 2 ? LAYER / 2 : LAYER * 1.5, 8, FACE_DOWN);
    }
    // Thrown tiles: rows of 6, 8 and 10, each row wider as it gets farther out, so the four sides never overlap.
    function pondSpot(side, i) {
      const line = i < 6 ? 0 : i < 14 ? 1 : 2, long = [6, 8, 10][line];
      return place(side, (i - [0, 6, 14][line] - (long - 1) / 2) * (W + 0.03), D / 2, 3.7 + line * (H + 0.04), FACE_UP);
    }
    function wallSlots(view) {
      const slots = view.wallSlots, last = slots[slots.length - 1];
      // From the back you take the top tile of the last stack first.
      return { slots, front: slots[0], back: last % 2 && slots[slots.length - 2] === last - 1 ? last - 1 : last };
    }

    // Your hand stands on the table, wherever you put each tile. The game never tidies it.
    const SIZE = 1.2, ROW_Z = 10.7, MIDDLE = 6.2; // drop further from you than MIDDLE to throw
    const HAND_POSE = tilt(-0.65);
    const spots = new Map(); // tile id -> { x, z, level, flat }
    const TILE_UP = new T.Vector3(0, 1, 0).applyQuaternion(HAND_POSE);
    // ---------- stacking ----------
    const WIDE = W * SIZE, TALL = H * SIZE;
    const REACH = 0.38 * WIDE; // how far off the middle of its support a tile can sit before it tips
    const sameRow = (a, b) => Math.abs(a.z - b.z) < 0.4;
    const GAP = WIDE + 0.01, DEEP = 1.45; // room each tile takes up along a row, and between rows
    const LEFT = -11.4, NEAR = 9.2, FAR = 11.4;
    let rightEnd = 11.2; // your pongs and chows take up the space past this
    // Tiles are solid. Putting one down nudges its neighbours along until nothing overlaps.
    function nudge(p) {
      const row = [...spots.values()].filter((q) => q !== p && q.level === p.level && Math.abs(q.z - p.z) < DEEP);
      if (row.length) p.z = row.reduce((a, b) => (Math.abs(b.x - p.x) < Math.abs(a.x - p.x) ? b : a)).z;
      let edge = p.x;
      for (const q of row.filter((q) => q.x >= p.x).sort((a, b) => a.x - b.x)) edge = q.x = Math.max(q.x, edge + GAP);
      edge = p.x;
      for (const q of row.filter((q) => q.x < p.x).sort((a, b) => b.x - a.x)) edge = q.x = Math.min(q.x, edge - GAP);
      const all = [...row, p].sort((a, b) => b.x - a.x);
      edge = rightEnd + GAP;
      for (const q of all) edge = q.x = Math.min(q.x, edge - GAP);
      edge = LEFT - GAP;
      for (const q of all.reverse()) edge = q.x = Math.max(q.x, edge + GAP);
    }
    // Where your tiles are, in the order the table keeps your hand, so the others can see them too.
    function arrangement(hand, drawn) {
      const left = [...lastView.mine];
      const order = (drawn === null ? hand : [...hand, drawn]).map((kind) => left.splice(left.findIndex((m) => m.kind === kind), 1)[0]);
      const list = order.map((m) => m && spots.get(m.id));
      if (!list.every(Boolean) || !list.some((p) => p.level || p.flat)) return null; // a plain row needs no telling
      const r = (n) => Math.round(n * 100) / 100;
      return list.map((p) => [r(p.x), r(p.z), p.level, p.flat ? 1 : 0]);
    }

    // Anything that is no longer balanced topples onto the table, along with whatever was resting on it.
    function settle() {
      for (let again = true; again;) {
        again = false;
        const up = [...spots.values()].filter((p) => !p.flat).sort((a, b) => b.level - a.level);
        const load = new Map(up.map((p) => [p, { mass: 1, moment: p.x }]));
        for (const p of up) {
          if (!p.level) continue;
          const under = up.filter((q) => q.level === p.level - 1 && sameRow(p, q) && Math.abs(q.x - p.x) < WIDE);
          const { mass, moment } = load.get(p);
          const middle = moment / mass; // where the weight of this tile and everything on it sits
          const lo = Math.min(...under.map((q) => q.x)), hi = Math.max(...under.map((q) => q.x));
          if (!under.length || middle < lo - REACH || middle > hi + REACH) {
            const side = under.length && middle < lo ? -1 : 1;
            Object.assign(p, { flat: true, level: 0, x: p.x + side * WIDE * 0.7, z: Math.max(NEAR, p.z - 1.5) });
            nudge(p);
            again = true;
            break;
          }
          for (const q of under) {
            const l = load.get(q);
            l.mass += mass / under.length;
            l.moment += (mass / under.length) * Math.max(q.x - REACH, Math.min(q.x + REACH, middle));
          }
        }
      }
    }
    // The standing tile you let go over, if any, and where along the row you let go.
    function supportAt(id) {
      let best = null;
      for (const [other, q] of spots) {
        if (other === id || q.flat) continue;
        const face = new T.Plane().setFromNormalAndCoplanarPoint(new T.Vector3(0, 0, 1).applyQuaternion(HAND_POSE), new T.Vector3(q.x, TALL / 2, q.z));
        const p = ray.ray.intersectPlane(face, new T.Vector3());
        if (!p) continue;
        const dx = p.x - q.x, up = p.sub(new T.Vector3(q.x, TALL / 2, q.z)).dot(TILE_UP) + TALL / 2;
        const top = (q.level + 1) * TALL;
        const on = Math.abs(dx) <= WIDE / 2 && up > q.level * TALL + 0.3 * TALL && up < top + TALL;
        const edge = Math.abs(dx) < WIDE && up >= top && up < top + TALL; // just above, hanging over a side
        if ((on || edge) && (!best || q.level > best.q.level || (q.level === best.q.level && Math.abs(dx) < Math.abs(best.x - best.q.x)))) best = { q, x: q.x + dx };
      }
      return best;
    }

    // The winner's whole hand, lifted up in front of the camera.
    function zoomWin(out, view) {
      const r = view.result, w = r.winner;
      let keys, winKey;
      if (w === view.me) {
        const mine = view.mine.map((m) => 'me:' + m.id);
        if (r.selfDraw) {
          const i = view.gap ? mine.length - 1 : view.mine.findIndex((m) => m.kind === r.winTile);
          winKey = mine.splice(i, 1)[0];
        }
        keys = mine;
      } else {
        keys = r.hand.map((_, i) => `h${w}:${i}`);
        if (r.selfDraw) winKey = `h${w}:${r.hand.length}`;
      }
      if (!r.selfDraw) winKey = `p${r.from}:${view.seats[r.from].pond.length - 1}`;
      // Lay the tiles out set by set: concealed sets, then pongs and kongs, then the pair.
      const free = [...keys, winKey].map((key) => out.get(key)).filter(Boolean);
      if (out.get(winKey)) out.get(winKey).win = true;
      const sets = r.groups.map((g) => g.map((kind) => {
        const i = free.findIndex((to) => to.kind === kind);
        return i < 0 ? null : free.splice(i, 1)[0];
      }).filter(Boolean));
      const melds = view.seats[w].melds.map((m, mi) => m.tiles.map((_, ti) => out.get(`m${w}:${mi}:${ti}`)).filter(Boolean));
      const pair = r.groups[r.groups.length - 1].length === 2 ? sets.pop() : [];
      const row = [];
      let u = 0;
      [...sets, ...melds, pair, free].filter((g) => g.length).forEach((g, gi) => {
        if (gi) u += 0.3;
        for (const to of g) { row.push([to, u]); u += STEP; }
      });
      const width = u - STEP + W;
      camera.getWorldDirection(centerDir);
      const up = new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion), right = new T.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      const centre = new T.Vector3(0, 0.4, 0).addScaledVector(centerDir, -10).addScaledVector(up, 3);
      const visible = 2 * camera.position.distanceTo(centre) * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
      const s = Math.min(1.9, (visible * 0.9) / width);
      row.forEach(([to, x], i) => Object.assign(to, { pos: centre.clone().addScaledVector(right, (x - (width - W) / 2) * s), quat: camera.quaternion.clone(), scale: s, show: true, delay: i * 45 }));
    }

    // win: null, 'flip' (turned face up where they are) or 'zoom'
    function layout(view, showcase, win) {
      const out = new Map();
      const { slots } = wallSlots(view);
      slots.forEach((s, i) => {
        if (!view.wallTiles) return out.set('w' + s, { ...wallSpot(s, view.breakAt), kind: null });
        // Revealed: each stack is laid out flat, the top tile outside and the bottom one inside, both face up.
        const stack = (Math.floor(s / 2) + view.breakAt) % 68, seat = (4 - Math.floor(stack / 17)) % 4;
        out.set('w' + s, { ...place((seat - view.me + 4) % 4, (6.72 - (stack % 17) * STEP) * 0.88, D * 0.43, s % 2 ? 7.0 : 8.25, FACE_UP, 0.86), kind: view.wallTiles[i], flip: true, delay: i * 7 });
      });
      view.seats.forEach((seat, s) => {
        const side = (s - view.me + 4) % 4;
        seat.pond.forEach((kind, i) => {
          if (kind === null) return; // someone took it
          const key = `p${s}:${i}`;
          if (showcase && view.last && view.last.from === s && i === seat.pond.length - 1) return out.set(key, { pos: showSpot.clone(), quat: camera.quaternion.clone(), scale: showScale, kind, show: true });
          out.set(key, { ...pondSpot(side, i), kind });
        });
        if (side === 0) return;
        const open = view.result && view.result.winner === s ? view.result : null;
        const total = seat.count + (seat.hasDrawn ? 1.3 : 0);
        const meldWidth = seat.melds.length * (3 * W + 0.25);
        let u = -(total * STEP + meldWidth + 0.3) / 2 + STEP / 2;
        const told = !open && view.layouts && view.layouts[s];
        const shape = told && told.length === seat.count + (seat.hasDrawn ? 1 : 0) ? told : null;
        for (let i = 0; i < seat.count + (seat.hasDrawn ? 1 : 0); i++) {
          if (i === seat.count) u += 0.3 * STEP;
          if (shape) {
            // Stacked or fallen, just as its owner left it, but never showing the face.
            const [x, z, level, flat] = shape[i], v = 10.5 + (z - ROW_Z) / SIZE;
            out.set(`h${s}:${i}`, flat ? { ...place(side, x / SIZE, D / 2, v, FACE_DOWN), kind: null, flip: true } : { ...place(side, x / SIZE, H / 2 + level * H, v, STAND), kind: null });
            u += STEP;
            continue;
          }
          const kind = open ? (i < seat.count ? open.hand[i] : open.winTile) : null;
          out.set(`h${s}:${i}`, open ? { ...place(side, u, D / 2, 10.4, FACE_UP), kind } : { ...place(side, u, H / 2, 10.5, STAND), kind });
          u += STEP;
        }
        u += 0.3;
        seat.melds.forEach((m, mi) => {
          m.tiles.forEach((kind, ti) => out.set(`m${s}:${mi}:${ti}`, { ...place(side, u + (ti === 3 ? 1 : ti) * W, ti === 3 ? D * 1.5 : D / 2, 10.4, FACE_UP), kind }));
          u += 3 * W + 0.25;
        });
      });
      // Your own hand.
      const mine = view.seats[view.me], ids = new Set(view.mine.map((m) => m.id));
      for (const id of spots.keys()) if (!ids.has(id)) spots.delete(id);
      const step = STEP * SIZE, fresh = !spots.size, n = view.mine.length;
      // Your pongs, chows and kongs sit at the right end of your side, out of the way of your hand.
      const small = 0.8, wide = mine.melds.reduce((x, m) => x + (m.tiles.length * W + 0.3) * small, 0);
      const edge = 11.8 - wide;
      rightEnd = Math.min(11.2, edge - step / 2);
      view.mine.forEach(({ id }, i) => {
        if (spots.has(id)) return;
        let x = (i - (n - 1) / 2) * step + (view.gap && i === n - 1 ? 0.4 : 0), z = ROW_Z;
        if (!fresh) {
          // A new tile goes to the right of your front row.
          const row = [...spots.values()].filter((p) => !p.flat && Math.abs(p.z - ROW_Z) < 0.8);
          x = row.length ? Math.max(...row.map((p) => p.x)) + step : 0;
          const limit = Math.min(11.2, edge - step / 2);
          if (x > limit) {
            // No room on the right, so slot it into the nearest gap in your row before starting a second one.
            for (x = limit; x > LEFT && row.some((p) => Math.abs(p.x - x) < GAP); x -= 0.05);
            if (x <= LEFT) { x = limit; z = ROW_Z - 1.6; }
          }
        }
        const at = { x, z, level: 0, flat: false };
        spots.set(id, at);
        nudge(at);
      });
      settle();
      view.mine.forEach(({ id, kind }) => {
        const at = spots.get(id);
        if (at.flat) return out.set('me:' + id, { pos: new T.Vector3(at.x, (D / 2) * SIZE, at.z), quat: FACE_UP.clone(), scale: SIZE, kind, mine: true, flip: true });
        const pos = new T.Vector3(at.x, TALL / 2, at.z).addScaledVector(TILE_UP, at.level * TALL);
        out.set('me:' + id, { pos, quat: HAND_POSE.clone(), scale: SIZE, kind, mine: true });
      });
      let u = edge + (W * small) / 2 + 0.3 * small;
      mine.melds.forEach((m, mi) => {
        m.tiles.forEach((kind, ti) => { out.set(`m${view.me}:${mi}:${ti}`, { ...place(0, u, D * 0.4, ROW_Z, FACE_UP, small), kind }); u += W * small; });
        u += 0.3 * small;
      });
      return out;
    }

    // ---------- moving tiles ----------
    let lastWin = null, lastView = null, frame = 0, picked = null, hovered = null, drag = null;
    const showSpot = new T.Vector3(), centerDir = new T.Vector3();
    let showScale = 2.4;

    function send(tile, to, delay, quick) {
      const { mesh } = tile;
      tile.to = to;
      if (calm.matches || document.hidden || handlers.instant) {
        mesh.position.copy(to.pos); mesh.quaternion.copy(to.quat); mesh.scale.setScalar(to.scale);
        tile.move = null;
        return;
      }
      const from = { pos: mesh.position.clone(), quat: mesh.quaternion.clone(), scale: mesh.scale.x };
      const far = from.pos.distanceTo(to.pos);
      if (far < 0.001 && from.quat.angleTo(to.quat) < 0.001 && Math.abs(from.scale - to.scale) < 0.001) { tile.move = null; return; }
      tile.move = { from, to, start: performance.now() + delay, time: quick ? 130 : to.show && to.delay !== undefined ? 800 : Math.min(480, 220 + far * 22), lift: quick || to.show ? 0 : to.flip ? 1 : Math.min(2.4, far * 0.16) };
    }
    function show(tile, kind) {
      tile.kind = kind;
      tile.face.visible = kind !== null;
      if (kind !== null) tile.face.material = faceMat[kind];
    }

    // Tiles that keep their place keep their mesh. Whatever left one spot flies to the spot that opened up.
    function sync(view, { showcase = false, deal = false, fresh = false, win = null } = {}) {
      lastView = view;
      lastWin = win;
      if (fresh || deal) spots.clear();
      const east = (view.dealer - view.me + 4) % 4;
      if (view.phase === 'roll') rollDice([1, 6], east, true); // waiting on the table to be thrown
      else if (view.diceCleared || view.seats.some((p) => p.pond.length)) dice.forEach((d) => { d.mesh.visible = false; d.roll = null; });
      else if (view.dice && !dice[0].mesh.visible) rollDice(view.dice, east, true);
      if (fresh) {
        // Everything goes back into four full walls.
        tiles.forEach((t, i) => {
          const spot = wallSpot(i, view.breakAt);
          if (!t.mesh.visible) { t.mesh.position.copy(spot.pos); t.mesh.quaternion.copy(spot.quat); t.mesh.scale.setScalar(1); t.mesh.visible = true; }
          t.key = 'w' + i;
        });
      }
      if (deal) {
        tiles.forEach((t, i) => {
          t.key = 'w' + i;
          show(t, null);
          const spot = wallSpot(i, view.breakAt);
          t.mesh.position.copy(spot.pos); t.mesh.quaternion.copy(spot.quat); t.mesh.scale.setScalar(1);
          t.mesh.visible = true; t.move = null; t.to = spot;
        });
      }
      const target = layout(view, showcase, win);
      // Your own winning hand lays down on the table first, then rises with the others.
      if (win === 'flip' && view.result && view.result.winner === view.me) {
        const mine = [...target].filter(([key]) => key.startsWith('me:'));
        mine.forEach(([, to], i) => Object.assign(to, place(0, (i - (mine.length - 1) / 2) * STEP, D / 2, 10.4, FACE_UP)));
      }
      if (win === 'zoom') zoomWin(target, view);
      const free = [];
      const waiting = new Map(target);
      const dealt = new Map();
      if (deal) {
        // Four at a time, starting with East, then one each and East's extra tile.
        for (let i = 0; i < 4; i++) {
          const seat = (view.dealer + i) % 4;
          const spots = [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((j) => r * 16 + i * 4 + j)).concat(48 + i, i ? [] : 52);
          const keys = seat === view.me ? view.mine.map((m) => 'me:' + m.id) : spots.map((_, j) => `h${seat}:${j}`);
          spots.forEach((slot, j) => dealt.set('w' + slot, { key: keys[j], delay: (slot < 48 ? Math.floor(slot / 4) : slot - 36) * 115 }));
        }
      }
      for (const t of tiles) {
        const d = dealt.get(t.key);
        if (d) { t.next = d.key; t.delay = d.delay; waiting.delete(d.key); } else if (t.key !== null && waiting.has(t.key)) { t.next = t.key; waiting.delete(t.key); } else free.push(t);
      }
      for (const exact of [true, false]) {
        for (const [key, to] of waiting) {
          const i = free.findIndex((t) => t.mesh.visible && (!exact || (to.kind !== null && t.kind === to.kind)));
          if (i < 0) continue;
          free.splice(i, 1)[0].next = key;
          waiting.delete(key);
        }
      }
      for (const key of waiting.keys()) if (free.length) { const t = free.pop(); t.next = key; t.mesh.visible = true; }
      free.forEach((t) => { t.key = null; t.mesh.visible = false; });
      for (const t of tiles) {
        if (free.includes(t)) continue;
        const to = target.get(t.next), moved = t.key !== t.next;
        t.key = t.next;
        show(t, to.kind);
        // A tile you are holding stays in your fingers while the others play on.
        if (drag && drag.t === t && !moved) t.to = to;
        else {
          if (drag && drag.t === t) drag = null;
          send(t, to, deal && moved ? t.delay || 0 : to.delay || 0);
        }
      }
      if (drag && !drag.t.key) drag = null;
      picked = hovered = null;
      drawDial(view);
      wake();
    }

    const byKey = (key) => tiles.find((t) => t.key === key);
    const ease = (x) => 1 - (1 - x) ** 3;
    function tick(now) {
      frame = 0;
      let busy = false;
      for (const t of tiles) {
        const m = t.move;
        if (!m) continue;
        const x = Math.max(0, Math.min(1, (now - m.start) / m.time)), e = ease(x);
        t.mesh.position.lerpVectors(m.from.pos, m.to.pos, e);
        t.mesh.position.y += Math.sin(Math.PI * e) * m.lift;
        T.Quaternion.slerp(m.from.quat, m.to.quat, t.mesh.quaternion, e);
        t.mesh.scale.setScalar(m.from.scale + (m.to.scale - m.from.scale) * e);
        if (x >= 1) t.move = null; else busy = true;
      }
      for (const d of dice) {
        if (!d.roll) continue;
        const x = Math.max(0, Math.min(1, (now - d.roll) / 950)), e = ease(x);
        d.mesh.position.lerpVectors(d.from, d.end.pos, e);
        d.mesh.position.y += Math.abs(Math.cos(x * Math.PI * 2.5)) * 1.8 * (1 - x);
        d.mesh.quaternion.copy(d.end.quat).premultiply(new T.Quaternion().setFromAxisAngle(d.axis, (1 - e) * 13));
        if (x >= 1) d.roll = null; else busy = true;
      }
      renderer.render(scene, camera);
      if (busy) wake();
    }
    function wake() { if (!frame) frame = requestAnimationFrame(tick); }

    // ---------- mouse and touch ----------
    const ray = new T.Raycaster(), mouse = new T.Vector2(), plane = new T.Plane();
    const aim = (e) => {
      const r = canvas.getBoundingClientRect();
      mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
      ray.setFromCamera(mouse, camera);
    };
    const screenOf = (pos) => {
      const p = pos.clone().project(camera);
      return { x: ((p.x + 1) / 2) * canvas.clientWidth, y: ((1 - p.y) / 2) * canvas.clientHeight };
    };
    function hit(e) {
      aim(e);
      const box = canvas.getBoundingClientRect();
      if (dice.some((d) => d.mesh.visible && Math.hypot(e.clientX - box.left - screenOf(d.mesh.position).x, e.clientY - box.top - screenOf(d.mesh.position).y) < canvas.clientHeight * 0.045)) return { die: true };
      if (!lastView || lastView.phase === 'over') return null;
      const found = ray.intersectObjects(tiles.filter((t) => t.mesh.visible && t.key).map((t) => t.mesh))[0];
      const t = found && tiles.find((x) => x.mesh === found.object);
      if (!t) return null;
      const live = lastView.phase === 'draw' || lastView.phase === 'discard';
      if (t.key.startsWith('me:')) return t;
      if (live && t.key[0] === 'w' && lastView.wallCount > 4) return t;
      if ((live || lastView.phase === 'claim') && (t.key[0] === 'h' || t.key[0] === 'p')) return t; // someone else's or a thrown tile: you can sneak it
      return null;
    }
    const raise = (t, up) => send(t, { ...t.to, pos: t.to.home || t.to.pos }, 0, true) || (up && lift(t));
    function lift(t) {
      const home = t.to.home || t.to.pos;
      const upDir = new T.Vector3(0, 1, 0).applyQuaternion(t.to.quat).multiplyScalar(0.34);
      send(t, { ...t.to, home, pos: home.clone().add(upDir) }, 0, true);
    }
    function setHover(t) {
      if (hovered === t) return;
      if (hovered && hovered !== picked) raise(hovered, false);
      hovered = t;
      if (t && t !== picked && t.to.mine) lift(t);
      wake();
    }
    function pick(key) {
      const t = key ? byKey(key) : null;
      if (picked === t) return;
      if (picked) raise(picked, false);
      picked = t;
      if (t) lift(t);
      wake();
    }

    const canThrow = () => lastView.phase === 'draw' || lastView.phase === 'discard';
    const level = new T.Plane(new T.Vector3(0, 1, 0), -(H / 2) * SIZE);
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      const t = hit(e);
      if (!t) return;
      if (t.die) return handlers.dice();
      canvas.setPointerCapture(e.pointerId);
      // Someone else's tile stays face down while you drag it. It is only yours once you let go on your side.
      const their = t.key[0] === 'h' || t.key[0] === 'p' ? t.key.slice(1).split(':').map(Number) : null;
      drag = { t, their, x: e.clientX, y: e.clientY, moved: false, wall: t.key[0] === 'w' ? Number(t.key.slice(1)) : null };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) {
        const t = e.pointerType === 'mouse' ? hit(e) : null;
        setHover(t && !t.die && t.to.mine ? t : null);
        canvas.style.cursor = !t ? '' : t.die ? 'pointer' : 'grab';
        return;
      }
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
      drag.moved = true;
      canvas.style.cursor = 'grabbing';
      aim(e);
      const p = ray.ray.intersectPlane(level, new T.Vector3());
      if (!p) return;
      drag.t.move = null;
      drag.t.mesh.position.set(p.x, p.y + 0.5, p.z);
      wake();
    });
    function relayout() {
      for (const [key, spot] of layout(lastView, false)) if (key.startsWith('me:')) send(byKey(key), spot, 0, true);
      wake();
    }
    // Let go of one of your tiles: on top of another to stack it (too near the side and it falls), into the middle to throw, anywhere else to leave it there.
    function putDown(e, t) {
      const id = lastView.mine.find((m) => 'me:' + m.id === t.key)?.id;
      if (id === undefined) return;
      // Dropped onto an empty spot you took from, or a row you took from: put it there.
      const r = canvas.getBoundingClientRect(), near = canvas.clientHeight * 0.05;
      const close = (pos) => { const p = screenOf(pos); return Math.hypot(e.clientX - r.left - p.x, e.clientY - r.top - p.y) < near; };
      const side = (s) => (s - lastView.me + 4) % 4;
      const into = lastView.owes.find((o) => (o.to !== undefined ? tiles.some((x) => x.key && x.key.startsWith(`h${o.to}:`) && close(x.to.pos))
        : close(o.pond !== undefined ? pondSpot(side(o.pond), o.index).pos : wallSpot(o.slot, lastView.breakAt).pos)));
      if (into) {
        send(t, t.to, 0);
        wake();
        return handlers.give(into, t.key);
      }
      aim(e);
      const base = supportAt(id);
      let at;
      if (base) at = { x: base.x, z: base.q.z, level: base.q.level + 1, flat: false };
      else {
        const p = ray.ray.intersectPlane(level, new T.Vector3());
        if (!p) return send(t, t.to, 0);
        if (p.z < MIDDLE) return canThrow() ? handlers.discard(t.key) : (send(t, t.to, 0), wake());
        at = { x: p.x, z: Math.max(NEAR, Math.min(FAR, p.z)), level: 0, flat: false };
      }
      spots.set(id, at);
      nudge(at);
      relayout();
      handlers.arranged();
    }
    canvas.addEventListener('pointerup', (e) => {
      if (!drag) return;
      const { t, their, moved, wall } = drag;
      drag = null;
      canvas.style.cursor = '';
      if (their) {
        aim(e);
        const p = ray.ray.intersectPlane(level, new T.Vector3());
        send(t, t.to, 0);
        wake();
        if (moved && p && p.z >= MIDDLE && Math.abs(p.x) < 9.5) (t.key[0] === 'p' ? handlers.takeThrown : handlers.take)(their[0], their[1]);
        return;
      }
      if (wall !== null) {
        const w = wallSlots(lastView), next = lastView.fromBack ? 'back' : 'front';
        aim(e);
        const p = ray.ray.intersectPlane(level, new T.Vector3());
        send(t, t.to, 0);
        wake();
        // A tap only ever takes the next tile, even if it lands just beside it. Anything else must be dragged to your side.
        if (!moved) {
          const r = canvas.getBoundingClientRect(), at = screenOf(byKey('w' + w[next]).to.pos);
          return wall === w[next] || Math.hypot(e.clientX - r.left - at.x, e.clientY - r.top - at.y) < canvas.clientHeight * 0.04 ? handlers.draw(next, w[next]) : undefined;
        }
        if (!p || p.z < MIDDLE || Math.abs(p.x) >= 9.5) return;
        return handlers.draw(wall === w.front ? 'front' : wall === w.back ? 'back' : 'any', wall);
      }
      if (moved) return putDown(e, t);
      if (canThrow()) return picked === t ? handlers.discard(t.key) : handlers.pick(t.key);
    });
    canvas.addEventListener('pointercancel', () => { if (drag) { send(drag.t, drag.t.to, 0); drag = null; wake(); } });
    canvas.addEventListener('pointerleave', () => { if (!drag) setHover(null); });

    // ---------- fit the window ----------
    function resize() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // Narrow windows step back so the whole table still fits.
      const back = Math.max(1, 1.62 / camera.aspect);
      camera.position.set(0, 36 * back, 19.7 * back);
      camera.lookAt(0, 0, 1.2);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      camera.getWorldDirection(centerDir);
      showSpot.set(0, 0.4, 0).addScaledVector(centerDir, -9);
      if (lastView) sync(lastView, { win: lastWin, showcase: !lastWin && tiles.some((t) => t.to && t.to.show && t.key) });
      if (handlers.moved) handlers.moved();
    }
    new ResizeObserver(resize).observe(canvas);
    resize();

    // Screen height of the top edge of your hand, so the buttons can sit just above it.
    const handEdge = () => screenOf(new T.Vector3(0, H * SIZE, ROW_Z)).y; // top of your front row, for the buttons
    const endPoint = (end) => screenOf(byKey('w' + wallSlots(lastView)[end]).to.pos);
    const tidy = () => spots.clear();
    return { arrangement, tidy, sync, pick, rollDice, screenOf, showSpot, handEdge, endPoint };
  };
})();
