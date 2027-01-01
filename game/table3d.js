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
    scene.background = color('#5e0d0a');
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
    const floor = new T.Mesh(new T.PlaneGeometry(160, 160), new T.MeshStandardMaterial({ color: color('#8a1611'), roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -7;
    scene.add(floor);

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
        const seat = (view.me + side) % 4, on = view.turn === seat && view.phase !== 'over';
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

    // A soft ring of light around a tile. It is drawn on whichever face you can see.
    const ringTex = texture(146, 180, (g) => {
      g.strokeStyle = '#ffe9ad'; g.lineWidth = 8; g.shadowColor = '#ffcf4d'; g.shadowBlur = 20;
      for (let i = 0; i < 2; i++) { g.beginPath(); g.roundRect ? g.roundRect(25, 25, 96, 130, 12) : g.rect(25, 25, 96, 130); g.stroke(); }
    });
    const ringGeo = new T.PlaneGeometry(W + 0.5, H + 0.5);
    const ring = (opacity) => {
      const m = new T.Mesh(ringGeo, new T.MeshBasicMaterial({ map: ringTex, transparent: true, opacity, depthWrite: false, depthTest: false, side: T.DoubleSide }));
      m.visible = false;
      m.renderOrder = 2;
      scene.add(m);
      return m;
    };
    const out = new T.Vector3(), toCamera = new T.Vector3();
    function around(glow, t) {
      glow.visible = !!t;
      if (!t) return;
      const { position, quaternion, scale } = t.mesh;
      out.set(0, 0, 1).applyQuaternion(quaternion);
      const side = out.dot(toCamera.copy(camera.position).sub(position)) > 0 ? 1 : -1;
      glow.position.copy(position).addScaledVector(out, side * ((D / 2) * scale.x + 0.02));
      glow.quaternion.copy(quaternion);
      glow.scale.setScalar(scale.x);
    }
    const pickGlow = ring(0.7);
    // A thrown tile, or the winning one, lights up whole for a moment and then fades.
    const flashMat = tileMat.clone();
    flashMat.emissive = color('#ffb300');
    const white = color('#ffffff'), gold = color('#ffc21a');
    let flash = null; // the mesh that is lit
    let flashed = '', flashFrom = 0;
    const drawGlow = ring(1); // the tile to draw, with an arrow over it
    const matches = [0, 1, 2, 3].map(() => ring(0.38)); // thrown tiles like the one you point at
    const arrow = new T.Mesh(new T.ConeGeometry(0.44, 0.95, 24), new T.MeshBasicMaterial({ color: color(YELLOW), transparent: true, opacity: 0.85 }));
    arrow.rotation.x = Math.PI;
    arrow.visible = false;
    scene.add(arrow);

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
    function rollDice(values, side) {
      dice.forEach((d, i) => {
        const turn = new T.Quaternion().setFromAxisAngle(Y, 0.35 - i * 0.8);
        d.end = { pos: place(side, i ? 0.95 : -0.85, 0.5, i ? 4.3 : 4.8, STAND).pos, quat: turn.multiply(new T.Quaternion().setFromEuler(new T.Euler(...UP[values[i]]))) };
        d.from = place(side, i ? 2.6 : 1.2, 3, 10, STAND).pos;
        d.axis = new T.Vector3(1, 0.4 + i, 0.7 - i).normalize();
        d.mesh.visible = true;
        d.roll = calm.matches || document.hidden || handlers.instant ? null : performance.now() + i * 70;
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
    function wallSlots(view) {
      const back = [];
      for (let i = 0; i < view.backTaken; i++) back.push(134 - 2 * Math.floor(i / 2) + (i % 2));
      const gone = new Set(back), left = [];
      for (let s = 0; s < 136; s++) if (!gone.has(s)) left.push(s);
      const slots = left.slice(left.length - view.wallCount);
      const last = slots[slots.length - 1];
      // From the back you take the top tile of the last stack first.
      return { slots, front: slots[0], back: last % 2 && slots.includes(last - 1) ? last - 1 : last };
    }

    // Your hand stands on the felt, leaning back a little so you can read it.
    const handScale = 1.2;
    const HAND_Y = (H / 2) * handScale, HAND_V = 10.7;
    const handPose = tilt(-0.65);
    let slots0 = { x: 0, step: 1 }; // where your first tile stands, and the distance to the next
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
          const key = `p${s}:${i}`;
          if (showcase && view.last && view.last.from === s && i === seat.pond.length - 1) return out.set(key, { pos: showSpot.clone(), quat: camera.quaternion.clone(), scale: showScale, kind, show: true });
          // Rows of 6, 8 and 10, each wider as it gets farther out, so the four sides never overlap.
          const line = i < 6 ? 0 : i < 14 ? 1 : 2, long = [6, 8, 10][line];
          out.set(key, { ...place(side, (i - [0, 6, 14][line] - (long - 1) / 2) * (W + 0.03), D / 2, 3.7 + line * (H + 0.04), FACE_UP), kind });
        });
        if (side === 0) return;
        const open = view.result && view.result.winner === s ? view.result : null;
        const total = seat.count + (seat.hasDrawn ? 1.3 : 0);
        const meldWidth = seat.melds.length * (3 * W + 0.25);
        let u = -(total * STEP + meldWidth + 0.3) / 2 + STEP / 2;
        for (let i = 0; i < seat.count + (seat.hasDrawn ? 1 : 0); i++) {
          if (i === seat.count) u += 0.3 * STEP;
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
      // Your own hand, standing on the table, with your pongs and kongs laid face up beside it.
      const mine = view.seats[view.me], n = view.mine.length, small = 0.78;
      const width = n * STEP + (view.gap ? 0.4 : 0) + mine.melds.reduce((x, m) => x + (m.tiles.length * W + 0.3) * small, 0);
      const k = Math.min(handScale, 22.5 / width);
      let u = (-width / 2 + STEP / 2) * k;
      slots0 = { x: u, step: STEP * k };
      view.mine.forEach(({ id, kind }, i) => {
        if (view.gap && i === n - 1) u += 0.4 * k;
        out.set('me:' + id, { ...place(0, u, HAND_Y, HAND_V, handPose, k), kind, mine: true });
        u += STEP * k;
      });
      mine.melds.forEach((m, mi) => {
        u += 0.3 * small * k;
        m.tiles.forEach((kind, ti) => { out.set(`m${view.me}:${mi}:${ti}`, { ...place(0, u - 0.1 * k, (D / 2) * k * small, HAND_V, FACE_UP, k * small), kind }); u += W * small * k; });
      });
      return out;
    }

    // ---------- moving tiles ----------
    let lastWin = null, lastView = null, frame = 0, picked = null, hovered = null, drag = null;
    let ends = {}; // the two wall tiles you could take: { front, back }
    let glowKey = null; // the one you should take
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
      if (view.last || fresh) dice.forEach((d) => { d.mesh.visible = false; d.roll = null; });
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
      const myDraw = view.options.some((o) => o.type === 'draw');
      const w = wallSlots(view);
      const end = view.fromBack ? 'back' : 'front';
      ends = myDraw ? { [end]: 'w' + w[end] } : {};
      glowKey = myDraw ? ends[end] : null;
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
      const next = glowKey && byKey(glowKey);
      around(drawGlow, next);
      arrow.visible = !!next && !drag;
      if (next) {
        const beat = calm.matches ? 0.5 : (Math.sin(now / 260) + 1) / 2;
        drawGlow.material.opacity = 0.7 + beat * 0.3;
        arrow.position.copy(next.to.pos).add(new T.Vector3(0, 1.7 + beat * 0.3, 0));
        busy = busy || !calm.matches;
      }
      const v = lastView, thrown = v && v.last && byKey(`p${v.last.from}:${v.seats[v.last.from].pond.length - 1}`);
      const winning = lastWin === 'zoom' && tiles.find((t) => t.key && t.to && t.to.win);
      const lit = winning || thrown;
      const name = lit ? (winning ? 'win' : lit.key) + ':' + v.handNo : '';
      if (name !== flashed) { flashed = name; flashFrom = 0; }
      // The clock starts once the tile has arrived where it is shown.
      if (lit && !lit.move && !flashFrom) flashFrom = now;
      const left = flashFrom ? Math.min(1, (1800 - (now - flashFrom)) / 800) : 0;
      if (flash) flash.material = tileMat;
      flash = left > 0 ? lit.mesh : null;
      if (flash) {
        flash.material = flashMat;
        flashMat.color.copy(white).lerp(gold, left);
        flashMat.emissiveIntensity = 0.3 * left;
        busy = true;
      }
      around(pickGlow, picked);
      const eyed = hovered || picked || (drag && drag.t);
      const same = eyed && eyed.to && eyed.to.mine ? tiles.filter((t) => t.key && t.key[0] === 'p' && t.kind === eyed.kind && !(t.to && t.to.show)) : [];
      matches.forEach((m, i) => around(m, same[i] || null));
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
      const r = canvas.getBoundingClientRect();
      let near = Math.max(26, canvas.clientHeight * 0.04), end = null;
      for (const key of Object.values(ends)) {
        const t = byKey(key), p = screenOf(t.mesh.position), d = Math.hypot(e.clientX - r.left - p.x, e.clientY - r.top - p.y);
        if (d < near) { near = d; end = t; }
      }
      if (end) return end;
      if (!lastView || lastView.phase === 'over') return null;
      const mine = tiles.filter((t) => t.key && t.key.startsWith('me:'));
      const found = ray.intersectObjects(mine.map((t) => t.mesh))[0];
      return found ? mine.find((t) => t.mesh === found.object) : null;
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

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      const t = hit(e);
      if (!t) return;
      canvas.setPointerCapture(e.pointerId);
      drag = { t, x: e.clientX, y: e.clientY, moved: false, wall: t.key === ends.front ? 'front' : t.key === ends.back ? 'back' : null, offset: new T.Vector3() };
      camera.getWorldDirection(centerDir);
      plane.setFromNormalAndCoplanarPoint(centerDir, t.mesh.position);
      const p = ray.ray.intersectPlane(plane, new T.Vector3());
      if (p) drag.offset.copy(t.mesh.position).sub(p);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) {
        const t = e.pointerType === 'mouse' ? hit(e) : null;
        setHover(t);
        canvas.style.cursor = t ? 'grab' : '';
        return;
      }
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
      drag.moved = true;
      canvas.style.cursor = 'grabbing';
      aim(e);
      const p = ray.ray.intersectPlane(plane, new T.Vector3());
      if (!p) return;
      drag.t.move = null;
      drag.t.mesh.position.copy(p.add(drag.offset));
      drag.t.mesh.position.y = Math.max(drag.t.mesh.position.y, 0.9);
      if (!drag.wall && e.clientY - canvas.getBoundingClientRect().top > handTop()) makeRoom(drag.t);
      wake();
    });
    const canThrow = () => lastView.options.some((o) => o.type === 'discard');
    // Slide the other tiles over so the one you hold fits where you are pointing.
    function makeRoom(t) {
      const mine = lastView.mine, from = mine.findIndex((m) => 'me:' + m.id === t.key);
      const to = Math.max(0, Math.min(mine.length - 1, Math.round((t.mesh.position.x - slots0.x) / slots0.step)));
      if (from < 0 || from === to) return;
      mine.splice(to, 0, mine.splice(from, 1)[0]);
      lastView.gap = false;
      for (const [key, spot] of layout(lastView, false)) {
        if (!key.startsWith('me:')) continue;
        const x = byKey(key);
        if (x === t) x.to = spot; else send(x, spot, 0, true);
      }
    }
    const handTop = () => screenOf(new T.Vector3(0, HAND_Y, HAND_V)).y - canvas.clientHeight * 0.11;
    canvas.addEventListener('pointerup', (e) => {
      if (!drag) return;
      const { t, moved, wall } = drag;
      drag = null;
      canvas.style.cursor = '';
      const y = e.clientY - canvas.getBoundingClientRect().top;
      if (wall) {
        if (!moved || y > handTop() - canvas.clientHeight * 0.06) return handlers.draw(wall);
      } else if (!moved) {
        if (canThrow()) return picked === t ? handlers.discard(t.key) : handlers.pick(t.key);
      } else if (y < handTop() && canThrow()) return handlers.discard(t.key);
      else handlers.arranged();
      send(t, t.to, 0);
      wake();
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
    const handEdge = () => screenOf(new T.Vector3(0, (H / 2) * handScale, 0).applyQuaternion(handPose).add(new T.Vector3(0, HAND_Y, HAND_V))).y;
    const endPoint = (end) => (ends[end] ? screenOf(byKey(ends[end]).to.pos) : null);
    return { sync, pick, rollDice, screenOf, showSpot, handEdge, endPoint };
  };
})();
