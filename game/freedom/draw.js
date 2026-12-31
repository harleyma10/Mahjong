// Draws tile faces. Knows nothing about the rules.
(function () {
  'use strict';
  const CREAM = '#f4eed6', RED = '#b51f24', GREEN = '#14603a', INK = '#161a1d';
  const NUMBERS = '一二三四伍六七八九';
  const WINDS = ['東', '南', '西', '北'];
  const HONORS = [['東', INK, 'East'], ['南', INK, 'South'], ['西', INK, 'West'], ['北', INK, 'North'], ['中', RED, 'Red dragon'], ['發', GREEN, 'Green dragon'], ['', GREEN, 'White dragon']];
  const BRUSH = "'LXGW WenKai TC', 'KaiTi', 'Kaiti TC', 'STKaiti', 'Noto Sans SC', serif";
  const SUITS = ['characters', 'circles', 'bamboo'];
  const nameOf = (k) => (k < 27 ? (k % 9) + 1 + ' of ' + SUITS[Math.floor(k / 9)] : HONORS[k - 27][2]);

  // Faces are laid out on a 40 by 54 grid.
  function word(ctx, text, x, y, size, color) {
    ctx.font = `700 ${size}px ${BRUSH}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }
  function disc(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // A circle tile's dot: a coloured ring, a cream ring and a small centre.
  function ringDot(ctx, x, y, r, color) {
    disc(ctx, x, y, r, color);
    disc(ctx, x, y, r * 0.7, CREAM);
    disc(ctx, x, y, r * 0.48, color);
    disc(ctx, x, y, r * 0.18, CREAM);
  }
  // One stick of bamboo, pinched in the middle like a real joint.
  function stick(ctx, x, y, len, color, lean = 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(lean);
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(0, -len / 2 + 2); ctx.lineTo(0, len / 2 - 2); ctx.stroke();
    ctx.lineWidth = 5.4;
    for (const end of [-len / 2 + 2.4, 0, len / 2 - 2.4]) {
      ctx.beginPath(); ctx.moveTo(0, end - 0.4); ctx.lineTo(0, end + 0.4); ctx.stroke();
    }
    ctx.strokeStyle = CREAM;
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(0, -len / 2 + 2.6); ctx.lineTo(0, -1.6); ctx.moveTo(0, 1.6); ctx.lineTo(0, len / 2 - 2.6); ctx.stroke();
    ctx.restore();
  }
  // The bird that stands for 1 of bamboo.
  function bird(ctx) {
    const shape = (color, ...points) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(points[0], points[1]);
      for (let i = 2; i < points.length; i += 4) ctx.quadraticCurveTo(points[i], points[i + 1], points[i + 2], points[i + 3]);
      ctx.fill();
    };
    shape(GREEN, 17, 28, 8, 36, 7, 49, 15, 42, 23, 31);
    shape(RED, 19, 30, 15, 40, 13, 51, 22, 41, 25, 31);
    shape(GREEN, 15, 29, 11, 17, 24, 16, 33, 22, 29, 31, 23, 38, 15, 29);
    shape(RED, 18, 24, 27, 21, 31, 31, 23, 32, 18, 24);
    disc(ctx, 25, 14, 6, GREEN);
    disc(ctx, 26.5, 13, 2, CREAM);
    disc(ctx, 27, 13, 1, INK);
    shape(RED, 30, 12, 35, 13, 37, 17, 33, 16, 30, 16);
    shape(RED, 22, 9, 19, 2, 25, 6, 27, 1, 28, 9);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(24, 36); ctx.lineTo(26, 45); ctx.moveTo(29, 33); ctx.lineTo(33, 42); ctx.moveTo(22, 45); ctx.lineTo(30, 45); ctx.moveTo(30, 42); ctx.lineTo(37, 42); ctx.stroke();
  }
  const G = GREEN, R = RED, B = INK;
  const CIRCLES = {
    2: [[20, 15, 8.6, G], [20, 39, 8.6, B]],
    3: [[11, 11, 7, G], [20, 27, 7, R], [29, 43, 7, B]],
    4: [[12, 15, 7.4, B], [28, 15, 7.4, G], [12, 39, 7.4, G], [28, 39, 7.4, B]],
    5: [[11, 13, 6.6, G], [29, 13, 6.6, B], [20, 27, 6.6, R], [11, 41, 6.6, B], [29, 41, 6.6, G]],
    6: [[12, 12, 6.2, G], [28, 12, 6.2, G], [12, 30, 6.2, R], [28, 30, 6.2, R], [12, 44, 6.2, R], [28, 44, 6.2, R]],
    7: [[9, 9, 5.2, G], [20, 14, 5.2, G], [31, 19, 5.2, G], [12, 32, 5.8, R], [28, 32, 5.8, R], [12, 45, 5.8, R], [28, 45, 5.8, R]],
    8: [9, 21, 33, 45].flatMap((y) => [[13, y, 5.6, B], [27, y, 5.6, B]]),
    9: [[13, G], [27, R], [41, B]].flatMap(([y, c]) => [9, 20, 31].map((x) => [x, y, 5.3, c])),
  };
  // Bamboo: x, y, length, colour, lean.
  const BAMBOO = {
    2: [[20, 15, 19, G], [20, 39, 19, G]],
    3: [[20, 15, 19, G], [12, 39, 19, G], [28, 39, 19, G]],
    4: [[12, 15, 19, G], [28, 15, 19, G], [12, 39, 19, G], [28, 39, 19, G]],
    5: [[9, 15, 19, G], [31, 15, 19, G], [20, 27, 19, R], [9, 39, 19, G], [31, 39, 19, G]],
    6: [15, 39].flatMap((y) => [10, 20, 30].map((x) => [x, y, 19, G])),
    7: [[20, 9, 13, R], ...[27, 43].flatMap((y) => [10, 20, 30].map((x) => [x, y, 14, G]))],
    8: [[7, 15, 20, G], [15, 15, 19, G, 0.62], [25, 15, 19, G, -0.62], [33, 15, 20, G], [7, 39, 20, G], [15, 39, 19, G, -0.62], [25, 39, 19, G, 0.62], [33, 39, 20, G]],
    9: [10, 20, 30].flatMap((x) => [10, 27, 44].map((y) => [x, y, 15, x === 20 ? R : G])),
  };

  function face(k, ctx) {
    const n = (k % 9) + 1, suit = Math.floor(k / 9);
    if (k === 33) {
      // White dragon: a double frame with cut corners.
      for (const [inset, color, width] of [[0, GREEN, 2.6], [3.6, RED, 1.2]]) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.strokeRect(6 + inset, 7 + inset, 28 - 2 * inset, 40 - 2 * inset);
      }
    } else if (k >= 27) word(ctx, HONORS[k - 27][0], 20, 28, 34, HONORS[k - 27][1]);
    else if (suit === 0) {
      word(ctx, NUMBERS[n - 1], 20, 15, 23, INK);
      word(ctx, '萬', 20, 39, 25, RED);
    } else if (suit === 1) {
      if (n > 1) return CIRCLES[n].forEach(([x, y, r, c]) => ringDot(ctx, x, y, r, c));
      disc(ctx, 20, 27, 17, GREEN);
      disc(ctx, 20, 27, 14.6, CREAM);
      for (let i = 0; i < 12; i++) disc(ctx, 20 + 11.4 * Math.cos((i * Math.PI) / 6), 27 + 11.4 * Math.sin((i * Math.PI) / 6), 2.1, GREEN);
      disc(ctx, 20, 27, 8, RED);
      disc(ctx, 20, 27, 5.4, CREAM);
      for (let i = 0; i < 6; i++) disc(ctx, 20 + 2.9 * Math.cos((i * Math.PI) / 3), 27 + 2.9 * Math.sin((i * Math.PI) / 3), 1.3, RED);
    } else if (n === 1) bird(ctx);
    else BAMBOO[n].forEach(([x, y, len, c, lean]) => stick(ctx, x, y, len, c, lean));
  }

  // The face alone, for the 3D tiles.
  function paint(k, ctx, w, h) {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.scale(w / 40, h / 54);
    face(k, ctx);
    ctx.restore();
  }

  // A whole flat tile as a picture, for the screens around the table.
  const pictures = [];
  function picture(k) {
    if (pictures[k]) return pictures[k];
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 216;
    const ctx = canvas.getContext('2d');
    ctx.scale(4, 4);
    const slab = (y, h, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(0, y, 40, h, 5);
      else ctx.rect(0, y, 40, h);
      ctx.fill();
    };
    slab(0, 54, '#3f8f23');
    slab(3, 51, '#d3ccac');
    slab(5, 49, CREAM);
    ctx.translate(1.4, 6);
    ctx.scale(0.93, 0.88);
    face(k, ctx);
    return (pictures[k] = canvas.toDataURL());
  }
  function tile(k, width) {
    return `<img class="tile" data-k="${k}" alt="${nameOf(k)}" draggable="false" src="${picture(k)}" style="width:${width / 16}rem;height:${(width * 1.35) / 16}rem">`;
  }

  // Draw everything again once the brush font has arrived.
  const ready = document.fonts ? document.fonts.load("700 40px 'LXGW WenKai TC'", '東南西北中發萬一二三四伍六七八九').catch(() => {}) : Promise.resolve();
  ready.then(() => {
    pictures.length = 0;
    document.querySelectorAll('img.tile').forEach((img) => { img.src = picture(Number(img.dataset.k)); });
  });

  window.Draw = { tile, paint, ready, nameOf, SUITS, WINDS };
})();
