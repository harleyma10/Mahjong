// Chinese dragons, built from simple shapes. Used beside the table and on the home screen.
(function () {
  'use strict';

  // points: the path of the body from tail to neck. facing: where the head looks.
  function makeDragon(T, { points, facing, body, edge, mane }) {
    const color = (c) => new T.Color(c).convertSRGBToLinear();
    const mat = (c, more) => new T.MeshStandardMaterial({ color: color(c), roughness: 0.4, metalness: 0.15, ...more });
    const gold = mat('#f2c14e', { metalness: 0.45, roughness: 0.3 }), hair = mat(mane), skin = mat(body);
    const ivory = mat('#fff6dc'), black = mat('#120b08'), mouth = mat('#7a0d0d');
    const dragon = new T.Group();
    const add = (parent, geo, m, [x, y, z] = [0, 0, 0]) => {
      const mesh = new T.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const ball = (parent, r, m, at, scale) => {
      const mesh = add(parent, new T.SphereGeometry(r, 18, 14), m, at);
      if (scale) mesh.scale.set(...scale);
      return mesh;
    };
    const UP = new T.Vector3(0, 1, 0);
    // A spike or limb from one point to another.
    const rod = (parent, a, b, r1, r2, m) => {
      const from = new T.Vector3(...a), to = new T.Vector3(...b), along = to.clone().sub(from);
      const mesh = add(parent, new T.CylinderGeometry(r2, r1, along.length(), 10), m);
      mesh.position.copy(from.addScaledVector(along, 0.5));
      mesh.quaternion.setFromUnitVectors(UP, along.normalize());
      return mesh;
    };

    // ---------- body, covered in scales ----------
    const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
    const thick = (t) => 0.06 + 0.56 * Math.min(1, t * 2.2) - 0.14 * Math.max(0, t - 0.75) * 4;
    const RINGS = 220, AROUND = 18;
    const tube = new T.TubeGeometry(curve, RINGS, 1, AROUND, false);
    const pos = tube.attributes.position, v = new T.Vector3();
    for (let i = 0; i <= RINGS; i++) {
      const centre = curve.getPointAt(i / RINGS), r = thick(i / RINGS);
      for (let j = 0; j <= AROUND; j++) {
        const n = i * (AROUND + 1) + j;
        v.fromBufferAttribute(pos, n).sub(centre).multiplyScalar(r).add(centre);
        pos.setXYZ(n, v.x, v.y, v.z);
      }
    }
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = body; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = edge; g.lineWidth = 7;
    for (let col = 0; col <= 4; col++) {
      for (let row = 0; row <= 4; row++) {
        g.beginPath(); g.arc(col * 32, row * 32 + (col % 2) * 16, 19, -Math.PI / 2, Math.PI / 2); g.stroke();
      }
    }
    const scales = new T.CanvasTexture(c);
    scales.encoding = T.sRGBEncoding;
    scales.wrapS = scales.wrapT = T.RepeatWrapping;
    scales.repeat.set(curve.getLength() / 1.4, 3);
    add(dragon, tube, new T.MeshStandardMaterial({ map: scales, roughness: 0.35, metalness: 0.2 }));

    // Fins down the back, and a flame at the tip of the tail.
    for (let t = 0.04; t < 0.98; t += 0.75 / curve.getLength()) {
      const p = curve.getPointAt(t), back = curve.getTangentAt(t).multiplyScalar(-0.35), r = thick(t);
      rod(dragon, [p.x, p.y + r * 0.7, p.z], [p.x + back.x, p.y + r + 0.42 + back.y, p.z + back.z], r * 0.34, 0, hair);
    }
    const tip = curve.getPointAt(0), away = curve.getTangentAt(0).multiplyScalar(-1);
    for (const [side, up, long] of [[0, 0.5, 1.5], [0.6, 0.1, 1.1], [-0.6, 0.1, 1.1], [0, -0.3, 0.9]]) {
      const end = tip.clone().addScaledVector(away, long).add(new T.Vector3(side, up, 0));
      rod(dragon, tip.toArray(), end.toArray(), 0.16, 0, hair);
    }

    // Four legs with gold claws.
    for (const [t, side] of [[0.3, 1], [0.38, -1], [0.72, 1], [0.8, -1]]) {
      const p = curve.getPointAt(t), along = curve.getTangentAt(t), out = along.clone().cross(UP).normalize().multiplyScalar(side);
      const knee = p.clone().addScaledVector(out, 0.85).add(new T.Vector3(0, -0.1, 0));
      const foot = knee.clone().addScaledVector(along, 0.55).add(new T.Vector3(0, -0.6, 0));
      rod(dragon, p.toArray(), knee.toArray(), 0.24, 0.17, skin);
      rod(dragon, knee.toArray(), foot.toArray(), 0.17, 0.11, skin);
      ball(dragon, 0.17, skin, foot.toArray());
      for (const spread of [-0.35, 0, 0.35]) {
        const claw = foot.clone().addScaledVector(along, 0.38).addScaledVector(out, spread).add(new T.Vector3(0, -0.16, 0));
        rod(dragon, foot.toArray(), claw.toArray(), 0.08, 0, gold);
      }
    }

    // ---------- head, built looking along +z ----------
    const head = new T.Group();
    ball(head, 0.72, skin, [0, 0, 0], [1, 0.85, 1.05]);
    ball(head, 0.46, skin, [0, 0.02, 0.85], [1, 0.68, 1.4]); // snout
    ball(head, 0.5, gold, [0, -0.06, 0.78], [0.92, 0.22, 1.35]); // lip
    const jaw = new T.Group();
    jaw.position.set(0, -0.35, 0.2);
    jaw.rotation.x = 0.4;
    ball(jaw, 0.4, skin, [0, -0.08, 0.55], [0.95, 0.4, 1.5]);
    ball(jaw, 0.32, mouth, [0, 0.03, 0.55], [0.95, 0.25, 1.5]);
    head.add(jaw);
    for (const s of [-1, 1]) {
      for (const z of [0.9, 1.2]) rod(head, [s * 0.28, -0.1, z], [s * 0.28, -0.42, z], 0.07, 0, ivory);
      rod(jaw, [s * 0.24, 0, 0.95], [s * 0.24, 0.28, 0.95], 0.06, 0, ivory);
      ball(head, 0.16, skin, [s * 0.2, 0.3, 1.3]); // nostril
      ball(head, 0.07, black, [s * 0.2, 0.34, 1.43]);
      ball(head, 0.23, ivory, [s * 0.38, 0.38, 0.5]);
      ball(head, 0.11, black, [s * 0.41, 0.4, 0.69]);
      rod(head, [s * 0.12, 0.55, 0.65], [s * 0.72, 0.85, 0.25], 0.14, 0.03, gold); // brow
      // antlers
      rod(head, [s * 0.3, 0.5, -0.1], [s * 0.62, 1.35, -0.75], 0.14, 0.09, gold);
      rod(head, [s * 0.62, 1.35, -0.75], [s * 0.75, 1.75, -1.45], 0.09, 0.02, gold);
      rod(head, [s * 0.55, 1.15, -0.6], [s * 1.05, 1.65, -0.55], 0.08, 0.02, gold);
      rod(head, [s * 0.6, 0.25, -0.15], [s * 1.15, 0.65, -0.65], 0.2, 0, skin); // ear
      // mane
      for (const [y, x, reach] of [[0.45, 0.4, 1.2], [0.1, 0.55, 1.45], [-0.25, 0.5, 1.3], [-0.5, 0.3, 1]]) {
        rod(head, [s * x, y, -0.25], [s * (x + 0.35), y + 0.15, -0.25 - reach], 0.22, 0, hair);
      }
      const whisker = new T.CatmullRomCurve3([[0.28, 0.08, 1.35], [0.95, 0.35, 1.55], [1.45, 0.05, 0.95], [1.7, 0.4, 0.2]].map(([x, y, z]) => new T.Vector3(s * x, y, z)));
      add(head, new T.TubeGeometry(whisker, 30, 0.045, 6, false), gold);
    }
    for (const [x, long] of [[-0.18, 0.7], [0, 0.95], [0.18, 0.7]]) rod(jaw, [x, -0.2, 0.75], [x, -0.2 - long, 0.35], 0.12, 0, hair); // beard
    const neck = curve.getPointAt(1);
    head.position.copy(neck);
    head.lookAt(new T.Vector3(...facing));
    head.scale.setScalar(1.15);
    dragon.add(head);
    return dragon;
  }

  // The flaming pearl dragons chase.
  function makePearl(T) {
    const pearl = new T.Group();
    const glow = (c, opacity) => new T.MeshBasicMaterial({ color: new T.Color(c).convertSRGBToLinear(), transparent: opacity < 1, opacity });
    pearl.add(new T.Mesh(new T.SphereGeometry(0.55, 24, 18), glow('#fff3c4', 1)));
    pearl.add(new T.Mesh(new T.SphereGeometry(0.85, 24, 18), glow('#ffb52e', 0.28)));
    for (let i = 0; i < 7; i++) {
      const a = (i - 3) * 0.42, flame = new T.Mesh(new T.ConeGeometry(0.16, 0.9 - Math.abs(i - 3) * 0.13, 8), glow('#ff7a1a', 0.85));
      flame.position.set(Math.sin(a) * 0.85, Math.cos(a) * 0.85, 0);
      flame.rotation.z = -a;
      pearl.add(flame);
    }
    return pearl;
  }

  const RED = { body: '#b3160f', edge: '#f2b53a', mane: '#f08a1c' };
  const JADE = { body: '#0f8a6a', edge: '#e8d06a', mane: '#d8321f' };

  // Draws one still picture of a dragon and its pearl for the home screen.
  function portrait(T, canvas) {
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(canvas.width, canvas.height, false);
    const scene = new T.Scene();
    scene.add(new T.HemisphereLight(0xffffff, 0x6b2a20, 0.85));
    const sun = new T.DirectionalLight(0xfff1dc, 0.8);
    sun.position.set(-6, 10, 8);
    scene.add(sun);
    scene.add(makeDragon(T, { ...RED, facing: [-1.5, 3, 12], points: [[5.5, -4.6, -1], [1, -5.4, 0], [-3.8, -3.2, 0.5], [-2, -0.4, -0.5], [3, -0.6, 0], [4.4, 2, 0.4], [1.6, 3, 0.8], [-0.6, 2.8, 2]] }));
    const pearl = makePearl(T);
    pearl.position.set(-4.4, 1.4, 2);
    scene.add(pearl);
    const camera = new T.PerspectiveCamera(34, canvas.width / canvas.height, 1, 100);
    camera.position.set(0, 0, 23);
    renderer.render(scene, camera);
  }

  window.Dragons = { makeDragon, makePearl, portrait, RED, JADE };
})();
