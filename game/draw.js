// Draws tile faces. Knows nothing about the rules.
(function () {
  'use strict';
  const IVORY = '#f8f8f3', RED = '#b3201a', YELLOW = '#f2c14e', BLUE = '#1f5aa6', INK = '#16242b', BAMBOO = '#14703f';
  const NUMBERS = '一二三四五六七八九';
  const WINDS = ['東', '南', '西', '北'];
  const HONORS = [
    ['東', INK, 'East', 'E'], ['南', INK, 'South', 'S'], ['西', INK, 'West', 'W'], ['北', INK, 'North', 'N'],
    ['中', RED, 'Red dragon', 'R'], ['發', BAMBOO, 'Green dragon', 'G'], ['', BLUE, 'White dragon', 'Wh'],
  ];
  const DOTS = {
    1: [[20, 25]], 2: [[20, 14], [20, 36]], 3: [[10, 12], [20, 25], [30, 38]], 4: [[12, 14], [28, 14], [12, 36], [28, 36]],
    5: [[11, 12], [29, 12], [20, 25], [11, 38], [29, 38]], 6: [[12, 11], [28, 11], [12, 25], [28, 25], [12, 39], [28, 39]],
    7: [[9, 8], [20, 12], [31, 16], [12, 28], [28, 28], [12, 40], [28, 40]],
    8: [[12, 8], [28, 8], [12, 19], [28, 19], [12, 30], [28, 30], [12, 41], [28, 41]],
    9: [[9, 11], [20, 11], [31, 11], [9, 25], [20, 25], [31, 25], [9, 39], [20, 39], [31, 39]],
  };
  const SUITS = ['characters', 'circles', 'bamboo'];
  const nameOf = (k) => (k < 27 ? (k % 9) + 1 + ' of ' + SUITS[Math.floor(k / 9)] : HONORS[k - 27][2]);

  const FACES = Array.from({ length: 34 }, (_, k) => {
    let g, corner;
    const word = (y, size, fill, t) => `<text x="20" y="${y}" font-size="${size}" font-weight="700" text-anchor="middle" fill="${fill}">${t}</text>`;
    if (k >= 27) {
      const [ch, color, , c] = HONORS[k - 27];
      corner = c;
      g = ch ? word(35, 27, color, ch) : `<rect x="9" y="9" width="22" height="32" rx="2" fill="none" stroke="${BLUE}" stroke-width="3"/>`;
    } else {
      const n = (k % 9) + 1, suit = Math.floor(k / 9);
      corner = n;
      if (suit === 0) g = word(22, 18, INK, NUMBERS[n - 1]) + word(43, 19, RED, '萬');
      else if (suit === 1) {
        const r = n === 1 ? 11 : n < 5 ? 6.5 : 5;
        g = DOTS[n].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${i % 3 === 1 ? RED : BLUE}"/><circle cx="${x}" cy="${y}" r="${r * 0.4}" fill="${IVORY}"/>`).join('');
      } else {
        const h = n === 1 ? 26 : n < 7 ? 14 : 9;
        g = DOTS[n].map(([x, y], i) => `<rect x="${x - 2.5}" y="${y - h / 2}" width="5" height="${h}" rx="2.5" fill="${[5, 7, 9].includes(n) && i === n >> 1 ? RED : BAMBOO}"/>`).join('');
      }
    }
    return `<g transform="translate(2,8.5) scale(.82)">${g}</g><text x="37" y="14" font-size="9" font-weight="700" text-anchor="end" fill="${RED}">${corner}</text>`;
  });

  function tile(k, width) {
    return `<svg class="tile" role="img" aria-label="${nameOf(k)}" style="width:${width / 16}rem;height:${(width * 1.35) / 16}rem" viewBox="0 0 40 54"><rect width="40" height="54" rx="5" fill="#4b9a24"/><rect y="3" width="40" height="51" rx="5" fill="#c9cbbf"/><rect y="5.5" width="40" height="48.5" rx="4.5" fill="${IVORY}"/>${FACES[k]}</svg>`;
  }

  // The same face painted on a canvas, for the 3D tiles.
  function paint(k, ctx, w, h) {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.scale(w / 40, h / 54);
    ctx.textAlign = 'center';
    const word = (t, x, y, size, fill) => { ctx.fillStyle = fill; ctx.font = `700 ${size}px 'Noto Sans SC', 'Microsoft YaHei', 'PingFang SC', sans-serif`; ctx.fillText(t, x, y); };
    const n = (k % 9) + 1, suit = Math.floor(k / 9);
    ctx.fillStyle = RED;
    ctx.font = "700 9px Outfit, sans-serif";
    ctx.fillText(k >= 27 ? HONORS[k - 27][3] : n, k === 33 ? 32 : 34.5, 10.5);
    ctx.translate(1.5, 6);
    ctx.scale(0.88, 0.88);
    if (k === 33) { ctx.strokeStyle = BLUE; ctx.lineWidth = 3; ctx.strokeRect(9, 9, 22, 32); }
    else if (k >= 27) word(HONORS[k - 27][0], 20, 37, 30, HONORS[k - 27][1]);
    else if (suit === 0) { word(NUMBERS[n - 1], 20, 23, 19, INK); word('萬', 20, 45, 20, RED); }
    else {
      DOTS[n].forEach(([x, y], i) => {
        if (suit === 1) {
          const r = n === 1 ? 11 : n < 5 ? 6.5 : 5;
          for (const [size, fill] of [[r, i % 3 === 1 ? RED : BLUE], [r * 0.4, IVORY]]) { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, size, 0, 7); ctx.fill(); }
        } else {
          const len = n === 1 ? 26 : n < 7 ? 14 : 9;
          ctx.strokeStyle = [5, 7, 9].includes(n) && i === n >> 1 ? RED : BAMBOO;
          ctx.lineWidth = 5; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(x, y - len / 2 + 2.5); ctx.lineTo(x, y + len / 2 - 2.5); ctx.stroke();
        }
      });
    }
    ctx.restore();
  }

  window.Draw = { tile, paint, nameOf, SUITS, WINDS };
})();
