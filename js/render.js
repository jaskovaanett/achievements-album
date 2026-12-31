// Vzhled jednotlivých zápisů a celé stránky. Rozvržení se počítá jednou (layout)
// a kreslí se dvakrát stejně: do stránky (domItem) a do obrázku pro export (drawItem).
{
  // Barva každého autora: [kolečko, písmo v kolečku]
  const INKS = [['#111111', '#ffffff'], ['#f6d94c', '#111111'], ['#9cc3e6', '#111111'], ['#f0a59b', '#111111'], ['#a9c48f', '#111111'], ['#c3aee6', '#111111'],
    ['#f5b26b', '#111111'], ['#8fcfc4', '#111111'], ['#e88fb4', '#111111'], ['#b9b4a7', '#111111'], ['#5a78c8', '#ffffff'], ['#a8543f', '#ffffff']];
  // Barevné sety. Text se k papíru dobere sám ze stejného setu (viz inkFor).
  const SETS = [
    ['album', [['butter', '#f8eda6'], ['sky', '#d5e4f1'], ['blush', '#f8dcd6'], ['white', '#ffffff'], ['black', '#111111']]],
    ['orchid', [['citrus', '#f2ecaf'], ['ceramic blue', '#acc6d2'], ['slime', '#d7d07a'], ['deep plum', '#430626']]],
    ['wild berry', [['light butter', '#faf1d0'], ['pastel blue', '#c4dae8'], ['wild berry', '#432f2e']]],
    ['merlot', [['dusty pink', '#d1b0af'], ['butter yellow', '#ead8ae'], ['merlot', '#59242a']]],
    ['green field', [['dawn', '#efebda'], ['rose haze', '#e3cdc1'], ['mist', '#b7b1b1'], ['grass', '#457647'], ['forest', '#2e402f']]],
    ['trend 2026', [['cool blue', '#d7efff'], ['wasabi', '#e9f056'], ['jade', '#aeb8a0'], ['persimmon', '#ff5c34'], ['plum noir', '#351e28']]],
    ['aqua 2027', [['aqua splash', '#85ced1'], ['foam', '#e4f3f1'], ['sand', '#f3e6d0'], ['coral', '#ff8f7a'], ['deep sea', '#123c44']]],
    ['strawberry matcha', [['matcha', '#b9c88b'], ['strawberry milk', '#f7c9cf'], ['oat', '#f1e8d8'], ['strawberry', '#d9455f'], ['espresso', '#33241d']]],
    ['cherry', [['ballet pink', '#f8d9de'], ['vanilla', '#fff6e0'], ['baby blue', '#c3dcf3'], ['cherry red', '#a3142a']]],
    ['mocha', [['latte', '#dcc6b0'], ['cream', '#f7efe3'], ['mocha', '#a47864'], ['dark roast', '#3b2a22']]],
    ['lilac', [['lilac', '#d3c6ee'], ['lemon ice', '#f9f3c0'], ['periwinkle', '#a9b4ec'], ['grape', '#3f2b56']]]
  ];
  const OLD_TINTS = ['#f8eda6', '#d5e4f1', '#f8dcd6', '#ffffff'];
  // Barvy chodí i od ostatních lidí, proto se do stylů pustí jen čistý zápis #rrggbb.
  const hex = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null;
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const lum = c => { const [r, g, b] = rgb(c).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  const mix = (a, b, k) => { const p = rgb(a), q = rgb(b); return '#' + p.map((v, i) => Math.round(v * k + q[i] * (1 - k)).toString(16).padStart(2, '0')).join(''); };
  function inkFor(paper) {
    const best = list => list.reduce((a, b) => contrast(b, paper) > contrast(a, paper) ? b : a);
    const set = SETS.find(([, cs]) => cs.some(c => c[1] === paper));
    const own = set && best(set[1].map(c => c[1]));
    return own && contrast(own, paper) >= 4.5 ? own : best(['#111111', '#ffffff']);
  }
  const paperOf = e => hex(e.paper) || (e.photo ? '#ffffff' : OLD_TINTS[e.tint] || OLD_TINTS[0]);
  // Text ve stejné barvě jako papír by zmizel, proto se v tom případě vezme automatická
  const inkOf = e => { const p = paperOf(e), i = hex(e.ink); return i && contrast(i, p) >= 1.25 ? i : inkFor(p); };
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const W = 2000, H = 1200, IW = 220, PH = { x: 13, y: 13, w: 194, h: 258 };
  const SERIF = '"Instrument Serif", "Times New Roman", serif', SANS = '"Instrument Sans", system-ui, sans-serif';
  const meter = document.createElement('canvas').getContext('2d');
  const fnt = (size, fam, w = 400) => `${w} ${size}px ${fam}`;

  function wrap(str, font, max) {
    meter.font = font;
    const lines = [], fits = s => meter.measureText(s).width <= max;
    for (const para of str.split('\n')) {
      let line = '';
      for (let word of para.split(/\s+/)) {
        const next = line ? line + ' ' + word : word;
        if (fits(next)) { line = next; continue; }
        if (line) lines.push(line);
        while (!fits(word)) {
          const ch = [...word]; let n = ch.length - 1;
          while (n > 1 && !fits(ch.slice(0, n).join(''))) n--;
          lines.push(ch.slice(0, n).join('')); word = ch.slice(n).join('');
        }
        line = word;
      }
      lines.push(line);
    }
    return lines;
  }

  // Místní datum bez posunu časového pásma: "2026-03-14" -> "14 March"
  const niceDate = d => { const [, m, day] = d.split('-'); return `${+day} ${MONTHS[m - 1]}`; };
  const heartPath = 'M0 5C-9-1-7-9-3-8.500Q-.8-8 0-5.500Q.8-8 3-8.500C7-9 9-1 0 5Z';

  function layout(e, members) {
    const ops = [], many = members.length > 1, inkNo = id => (members.find(m => m.id === id)?.ink ?? 0) % 12;
    const paper = paperOf(e), ink = inkOf(e), soft = mix(ink, paper, .74), f = Math.max(.7, Math.min(2, +e.textSize || 1));
    // Tečka autora, která by na papíru splynula, dostane obrys
    const dot = id => { const color = INKS[inkNo(id)][0]; return { color, ring: contrast(color, paper) < 1.7 ? soft : null }; };
    const text = (str, x, y, max, size, lh, o = {}) => {
      const { fam = SANS, w = 400, fill = ink } = o;
      for (const line of wrap(str, fnt(size, fam, w), max)) { if (line) ops.push({ t: 'text', str: line, x, y, size, fam, w, color: fill, lh }); y += lh; }
      return y;
    };
    const widest = (str, size, fam, w) => { meter.font = fnt(size, fam, w); return Math.max(...str.split(/\s+/).map(x => meter.measureText(x).width)); };
    const small = 13 * f, line = 18 * f, body = 14 * f, bodyLine = 19 * f;
    const meta = [e.date && niceDate(e.date), many && members.find(m => m.id === e.member)?.name].filter(Boolean).join(', ');
    let wide = IW, bottom;
    const metaLine = y => {
      if (!meta) return y;
      if (many) ops.push({ t: 'dot', x: 17, y: y + line / 2, r: 4, ...dot(e.member) });
      return text(meta, many ? 27 : 13, y, wide - (many ? 40 : 26), small, line, { fill: soft });
    };
    if (e.photo) {
      const card = { t: 'rect', x: 0, y: 0, w: IW, h: 352, fill: paper }; ops.push(card, { t: 'img', ...PH, src: e.photo });
      // Popisek se vejde do okraje polaroidu; větší písmo okraj protáhne
      let size = 17 * f;
      const fits = () => wrap(e.title, fnt(size, SANS, 500), IW - 26).length * size * 1.18 <= 66 - (meta ? line : 0);
      if (f <= 1) while (size > 13 * f && !fits()) size--;
      else while (size > 15 && widest(e.title, size, SANS, 500) > IW - 26) size--;
      const end = metaLine(text(e.title, 13, 280, IW - 26, size, size * 1.18, { w: 500 }) + 1);
      card.h = bottom = Math.max(352, Math.ceil(end + 10));
    } else {
      // Větší písmo lístek rozšíří tak, aby se nejdelší slovo nedělilo
      wide = Math.ceil(Math.max(IW, Math.min(IW * f, widest(e.title, 31 * f, SERIF, 400) + 27)));
      const card = { t: 'rect', x: 0, y: 0, w: wide, h: 0, fill: paper }; ops.push(card);
      let y = metaLine(text(e.title, 13, 11, wide - 26, 31 * f, 31 * f, { fam: SERIF }) + 9);
      if (e.comment) y = text(e.comment, 13, y + 5, wide - 26, body, bodyLine);
      card.h = bottom = Math.max(96, y + 13);
    }
    // Komentář k fotce a vzkazy jsou na vlastním lístku, aby polaroid zůstal polaroidem
    if ((e.photo && e.comment) || e.notes?.length) {
      const slip = { t: 'rect', x: 0, y: bottom - 6, w: wide, h: 0, fill: paper };
      ops.unshift(slip); // pod kartou, aby mezi nimi neprosvítal nadpis
      let y = bottom + 9;
      if (e.photo && e.comment) y = text(e.comment, 13, y, wide - 26, body, bodyLine) + 3;
      for (const n of e.notes || []) {
        ops.push({ t: 'dot', x: 17, y: y + bodyLine / 2, r: 4, ...dot(n.member) });
        y = text(`${members.find(m => m.id === n.member)?.name ?? ''}: ${n.text}`, 27, y, wide - 40, body, bodyLine, { fill: soft }) + 3;
      }
      slip.h = y + 7 - slip.y; bottom = y + 7;
    }
    if (e.hearts?.length) ops.push({ t: 'heart', x: wide - 10, y: 4, n: e.hearts.length });
    // Pořadí nejdůležitějších momentů; ve více lidech má každý číslo ve své barvě
    let bx = -2;
    for (const m of members) {
      const i = (m.top || []).indexOf(e.id); if (i < 0) continue;
      const [bg, fg] = INKS[inkNo(m.id)]; ops.push({ t: 'rank', x: bx, y: -4, n: i + 1, bg, fg }); bx += 30;
    }
    return { ops, w: wide, h: bottom };
  }

  const svgEl = (tag, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  };

  function domItem(e, members) {
    const { ops, w, h } = layout(e, members), root = document.createElement('div');
    root.className = 'item';
    Object.assign(root.style, { width: w + 'px', height: h + 'px' });
    for (const o of ops) {
      let el;
      if (o.t === 'text') {
        el = document.createElement('span'); el.textContent = o.str;
        el.style.cssText = `left:${o.x}px;top:${o.y}px;color:${o.color}`;
        el.style.font = `${o.w} ${o.size}px/${o.lh}px ${o.fam}`;
      } else if (o.t === 'dot') {
        el = document.createElement('i');
        el.style.cssText = `left:${o.x - o.r}px;top:${o.y - o.r}px;width:${o.r * 2}px;height:${o.r * 2}px;border-radius:50%;background:${o.color}` + (o.ring ? `;box-shadow:0 0 0 1px ${o.ring}` : '');
      } else if (o.t === 'heart') {
        const hw = o.n > 1 ? 22 : 14;
        el = svgEl('svg', { width: 48, height: 32, viewBox: '-24 -16 48 32' });
        el.style.cssText = `left:${o.x - 24}px;top:${o.y - 16}px`;
        el.append(svgEl('rect', { x: -hw, y: -14, width: hw * 2, height: 28, rx: 14, fill: '#111' }),
          svgEl('path', { d: heartPath, fill: '#fff', transform: `translate(${o.n > 1 ? -8 : 0} 2)` }));
        if (o.n > 1) { const t = svgEl('text', { x: 9, y: 5, 'text-anchor': 'middle', fill: '#fff', style: `font:500 14px ${SANS}` }); t.textContent = o.n; el.append(t); }
      } else if (o.t === 'rank') {
        el = svgEl('svg', { width: 40, height: 40, viewBox: '-20 -20 40 40' });
        el.style.cssText = `left:${o.x - 20}px;top:${o.y - 20}px`;
        const t = svgEl('text', { x: 0, y: 8, 'text-anchor': 'middle', fill: o.fg, style: `font:400 25px ${SERIF}` }); t.textContent = o.n;
        el.append(svgEl('circle', { r: 17, fill: o.bg, stroke: '#ffffff', 'stroke-width': 2 }), t);
      } else {
        el = document.createElement(o.t === 'img' ? 'img' : 'i');
        el.style.cssText = `left:${o.x}px;top:${o.y}px;width:${o.w}px;height:${o.h}px;` +
          (o.fill ? `background:${o.fill};box-shadow:0 1px 2px #0000001f,0 10px 30px #00000014` : 'object-fit:cover');
        if (o.t === 'img') { el.src = o.src; el.alt = ''; el.draggable = false; }
      }
      el.setAttribute('aria-hidden', 'true');
      root.append(el);
    }
    return root;
  }

  const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

  async function drawItem(c, e, members) {
    const { ops } = layout(e, members);
    c.save(); c.translate(e.x, e.y); c.scale(e.scale, e.scale);
    const px = c.getTransform().a;
    for (const o of ops) {
      if (o.t === 'rect') {
        c.save(); c.shadowColor = '#00000024'; c.shadowBlur = 26 * px; c.shadowOffsetY = 9 * px;
        c.fillStyle = o.fill; c.fillRect(o.x, o.y, o.w, o.h); c.restore();
      } else if (o.t === 'img') {
        const i = await loadImg(o.src).catch(() => null); if (!i) continue; // jedna vadná fotka nezkazí celý výsledek
        const r = Math.max(o.w / i.width, o.h / i.height), sw = o.w / r, sh = o.h / r;
        c.drawImage(i, (i.width - sw) / 2, (i.height - sh) / 2, sw, sh, o.x, o.y, o.w, o.h);
      } else if (o.t === 'text') {
        c.font = fnt(o.size, o.fam, o.w); c.fillStyle = o.color; c.textAlign = 'left';
        const m = c.measureText(o.str), a = m.fontBoundingBoxAscent, d = m.fontBoundingBoxDescent;
        c.fillText(o.str, o.x, o.y + (o.lh - a - d) / 2 + a);
      } else if (o.t === 'dot') {
        c.fillStyle = o.color; c.beginPath(); c.arc(o.x, o.y, o.r, 0, 7); c.fill();
        if (o.ring) { c.beginPath(); c.arc(o.x, o.y, o.r + .5, 0, 7); c.strokeStyle = o.ring; c.lineWidth = 1; c.stroke(); }
      } else if (o.t === 'rank') {
        c.beginPath(); c.arc(o.x, o.y, 17, 0, 7); c.fillStyle = o.bg; c.fill(); c.strokeStyle = '#ffffff'; c.lineWidth = 2; c.stroke();
        c.font = fnt(25, SERIF); c.textAlign = 'center'; c.fillStyle = o.fg; c.fillText(o.n, o.x, o.y + 8);
      } else {
        const hw = o.n > 1 ? 22 : 14;
        c.save(); c.translate(o.x, o.y); c.fillStyle = '#111';
        c.beginPath(); c.roundRect(-hw, -14, hw * 2, 28, 14); c.fill(); c.fillStyle = '#fff';
        if (o.n > 1) { c.font = fnt(14, SANS, 500); c.textAlign = 'center'; c.fillText(o.n, 9, 5); c.translate(-8, 0); }
        c.translate(0, 2); c.fill(new Path2D(heartPath)); c.restore();
      }
    }
    c.restore();
  }

  // Písmena těsně u sebe. Kreslí se po jednom, protože letterSpacing na plátně neumí každý prohlížeč.
  function tight(c, str, size, style, spacing) {
    c.font = `${style} 400 ${size}px ${SERIF}`;
    const at = []; let x = 0;
    for (let i = 0; i < str.length; i++) {
      at.push(x);
      x += (i + 1 < str.length ? c.measureText(str.slice(i, i + 2)).width - c.measureText(str[i + 1]).width : c.measureText(str[i]).width) + spacing * size;
    }
    return { w: x, draw: (x0, y) => { for (let i = 0; i < str.length; i++) c.fillText(str[i], x0 + at[i], y); } };
  }

  // Nastavení stránky, společné pro celé album: kalendář, místo, velikost a barva nadpisu, barva stránky
  const PLACES = ['above', 'below', 'beside', 'front', 'behind', 'off'];
  const between = (v, a, b, d) => Math.max(a, Math.min(b, +v || d));
  function setup(s) {
    s = s || {};
    return { calendar: s.calendar === true, place: PLACES.includes(s.place) ? s.place : 'above', size: between(s.size, .4, 1, 1),
      year: between(s.year, .5, 6, 1), names: between(s.names, .5, 6, 1), ink: hex(s.ink), page: hex(s.page) || '#ffffff', tall: s.calendar === true ? 0 : between(s.tall, 0, 60000, 0) };
  }
  // Výška řádku s rokem a jmény
  const capOf = s => Math.round(21 * Math.max(s.year, s.names));
  // Rozměr stránky. Nadpis nad, pod nebo vedle kalendáře stránku prodlouží, takže se zápisy
  // na svých dnech nepohnou. Souřadnice zápisů začínají vždy v rohu původní plochy.
  function page(s) {
    const o = setup(s), { calendar, place, size } = o, cap = capOf(o), p = { x: 0, y: 0, w: W, h: H };
    if (!calendar) { if (o.tall) { p.y = place === 'off' ? 0 : 230; p.h = o.tall - p.y; } return p; }
    const up = Math.round(99 + cap + 200 * size), side = Math.round(89 + cap + 122 * size);
    if (place === 'above') { p.y = -up; p.h += up; } else if (place === 'below') p.h += up; else if (place === 'beside') { p.x = -side; p.w += side; }
    else if (place !== 'off') p.h += cap + 40; // rok a jména pod kalendářem, aby se nepletly do čísel
    return p;
  }

  function drawPaper(c, settings, members = []) {
    const o = setup(settings), { calendar, place, size: k, ink, page: bg } = o, P = page(settings), on = inkFor(bg), cap = capOf(o);
    c.fillStyle = bg; c.fillRect(P.x, P.y, P.w, P.h); c.textBaseline = 'alphabetic';
    const fill = ink || on;
    // Rok a jména vedle sebe, každé ve své velikosti, zarovnané doprava
    const caption = (right, y, max) => {
      c.fillStyle = ink && contrast(ink, bg) >= 1.6 ? ink : mix(on, bg, .85); c.textAlign = 'right';
      const who = members.map(m => m.name).join(', '), a = 30 * o.year, gap = who ? .24 * Math.max(a, 30 * o.names) : 0, yearFont = fnt(a, SERIF);
      c.font = yearFont; const room = max - c.measureText('2026').width - gap;
      let b = 30 * o.names; c.font = 'italic ' + fnt(b, SERIF);
      const w = c.measureText(who).width; if (w > room) { b *= room / w; c.font = 'italic ' + fnt(b, SERIF); }
      c.fillText(who, right, y); const used = who ? c.measureText(who).width : 0;
      c.font = yearFont; c.fillText('2026', right - used - gap, y);
    };
    if (place !== 'off' && (!calendar || place === 'front' || place === 'behind')) {
      c.save(); c.translate(W / 2, 620); c.scale(k, k); c.translate(-W / 2, -620);
      c.textAlign = 'left'; c.fillStyle = calendar && place === 'behind' && !ink ? mix(on, bg, .07) : fill;
      const size = 100 * 1930 / tight(c, 'achievements', 100, 'normal', -.045).w;
      const big = tight(c, 'achievements', size, 'normal', -.045); big.draw((W - big.w) / 2 + size * .015, 640);
      const small = tight(c, 'album', 262, 'italic', -.03); small.draw(W - 130 - small.w, 860);
      c.restore();
      if (calendar) caption(W - 50, H + cap, W - 100); else caption(W / 2 + (W / 2 - 140) * k, 620 + 240 * k + 30 + cap, W - 300);
    } else if (place !== 'off') {
      // Jeden řádek: nad kalendářem, pod ním, nebo svisle vedle něj
      const one = (len, y) => {
        c.textAlign = 'left'; c.fillStyle = fill;
        const a = tight(c, 'achievements', 100, 'normal', -.045), b = tight(c, 'album', 100, 'italic', -.03), size = 100 * len / (a.w + b.w + 16) * k;
        const first = tight(c, 'achievements', size, 'normal', -.045); first.draw(0, y);
        tight(c, 'album', size, 'italic', -.03).draw(first.w + size * .16, y);
      };
      c.save();
      if (place === 'above') { c.translate(50, 0); one(W - 100, -57 - cap); caption(W - 100, -24, W - 100); }
      else if (place === 'below') { c.translate(50, H); one(W - 100, 26 + 205 * k); caption(W - 100, 26 + 205 * k + 33 + cap, W - 100); }
      else { c.translate(0, H - 50); c.rotate(-Math.PI / 2); one(H - 100, -42 - cap); caption(H - 100, -16, H - 100); }
      c.restore();
    }
    if (!calendar) return;
    for (let m = 0; m < 12; m++) {
      const b = monthBox(m), cw = (b.w - 60) / 7, first = (new Date(2026, m, 1).getDay() + 6) % 7, days = new Date(2026, m + 1, 0).getDate();
      c.fillStyle = mix(on, bg, .72); c.textAlign = 'left'; c.font = `400 44px ${SERIF}`; c.fillText(MONTHS[m].toLowerCase(), b.x + 30, b.y + 56);
      c.fillStyle = mix(on, bg, .5); c.textAlign = 'center'; c.font = fnt(18, SANS);
      if (!settings.bare?.includes(m)) for (let d = 1; d <= days; d++) {
        const i = first + d - 1;
        c.fillText(d, b.x + 30 + (i % 7 + .5) * cw, b.y + 104 + (i / 7 | 0) * 44);
      }
    }
  }
  const monthBox = m => ({ x: 20 + (m % 4) * 490, y: 20 + (m / 4 | 0) * 390, w: 490, h: 390 });

  // Uspořádání skupiny zápisů do plochy w x h: stejně široké sloupce, co největší lístky.
  // list: [{ id, w, h }]. Když se nevejdou ani při nejmenším měřítku, plocha se protáhne dolů.
  function pack(list, w, h, max, min = .03) {
    for (let s = max; ; s *= .97) {
      const last = s * .97 < min, cw = IW * s, gap = cw * .07 + 3, cols = Math.min(list.length, Math.floor((w + gap) / (cw + gap)));
      if (cols < 1 && !last) continue;
      const ends = Array(Math.max(1, cols)).fill(0), out = new Map();
      for (const i of list) {
        const c = ends.indexOf(Math.min(...ends)), k = cw / i.w;
        out.set(i.id, { x: c * (cw + gap), y: ends[c], scale: k }); ends[c] += i.h * k + gap;
      }
      const high = Math.max(...ends) - gap;
      if (high <= h || last) return { at: out, h: high, s };
    }
  }
  // Skupina uvnitř jednoho měsíce v kalendáři (pod jeho názvem)
  function packMonth(m, list) {
    const b = monthBox(m), { at } = pack(list, 430, 306, .85);
    for (const [id, q] of at) at.set(id, { x: Math.round((b.x + 30 + q.x) * 10) / 10, y: Math.round((b.y + 72 + q.y) * 10) / 10, scale: Math.floor(q.scale * 1e4) / 1e4 });
    return at;
  }
  // Všechny zápisy pohromadě na stránce bez kalendáře. Začnou pod nadpisem a stránka se prodlouží, kolik je potřeba.
  function packPage(s, list) {
    const top = setup(s).place === 'off' ? 60 : 960 + Math.max(0, capOf(setup(s)) - 21), { at, h } = pack(list, W - 140, Math.max(420, Math.ceil(list.length / 8) * 330), 1.25, .95);
    for (const [id, q] of at) at.set(id, { x: Math.round((q.x + 70) * 10) / 10, y: Math.round((top + q.y) * 10) / 10, scale: Math.floor(q.scale * 1e4) / 1e4 });
    return { at, tall: Math.max(H, Math.ceil(top + h + 60)) };
  }
  // Plný měsíc jako samostatná stránka PDF, aby se z něj dalo číst
  async function drawMonth(m, entries, members, settings) {
    const pad = 70, top = 250, bg = setup(settings).page, on = inkFor(bg), ink = setup(settings).ink;
    const p = pack(entries.map(e => { const { w, h } = layout(e, members); return { id: e.id, w, h }; }), W - pad * 2, 1000, 1.7, .8);
    const h = Math.max(1200, Math.ceil(p.h) + top + pad), k = Math.min(1.25, Math.sqrt(12e6 / (W * h))), cv = document.createElement('canvas');
    cv.width = Math.floor(W * k); cv.height = Math.floor(h * k);
    const c = cv.getContext('2d'); c.scale(k, k); c.fillStyle = bg; c.fillRect(0, 0, W, h); c.textBaseline = 'alphabetic';
    c.fillStyle = ink && contrast(ink, bg) >= 1.6 ? ink : on; c.textAlign = 'left'; tight(c, MONTHS[m].toLowerCase(), 190, 'normal', -.045).draw(pad - 6, 180);
    for (const e of entries) { const q = p.at.get(e.id); await drawItem(c, { ...e, x: pad + q.x, y: top + q.y, scale: q.scale }, members); }
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .9)), page = { width: cv.width, height: cv.height, blob };
    cv.width = cv.height = 0; if (!blob) throw new Error('no image');
    return page;
  }

  async function fonts() {
    await Promise.all(['400 20px "Instrument Serif"', 'italic 400 20px "Instrument Serif"', '400 20px "Instrument Sans"', '500 20px "Instrument Sans"']
      .map(f => document.fonts.load(f, 'Aačř'))).catch(() => {});
  }

  // Celý výsledek jako jeden obrázek
  async function drawAlbum(entries, members, settings, names = members) {
    await fonts();
    const pad = 70, cv = document.createElement('canvas'), P = page(settings), w = P.w + pad * 2, h = P.h + pad * 2;
    const k = Math.min(2, Math.sqrt(16e6 / (w * h))); // limit plátna na iPhonu
    cv.width = Math.floor(w * k); cv.height = Math.floor(h * k);
    const c = cv.getContext('2d'); c.fillStyle = setup(settings).page; c.fillRect(0, 0, cv.width, cv.height);
    c.scale(cv.width / w, cv.height / h); c.translate(pad - P.x, pad - P.y);
    drawPaper(c, settings, names);
    for (const e of [...entries].sort((a, b) => a.z - b.z)) await drawItem(c, e, members);
    return cv;
  }

  // PDF, kde je každá stránka jeden obrázek, bez knihovny. pages: [{ width, height, blob }]
  async function pdf(pages) {
    const enc = new TextEncoder(), parts = [], at = []; let len = 0;
    const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, s) => { at[n] = len; put(`${n} 0 obj\n${s}`); };
    put('%PDF-1.4\n');
    obj(1, '<</Type/Catalog/Pages 2 0 R>>\nendobj\n');
    obj(2, `<</Type/Pages/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]/Count ${pages.length}>>\nendobj\n`);
    for (const [i, p] of pages.entries()) {
      const n = 3 + i * 3, w = 1191, h = Math.round(w * p.height / p.width), draw = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`, jpg = new Uint8Array(await p.blob.arrayBuffer());
      obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</I ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>\nendobj\n`);
      obj(n + 1, `<</Length ${draw.length}>>stream\n${draw}\nendstream\nendobj\n`);
      obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${p.width}/Height ${p.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>stream\n`);
      put(jpg); put('\nendstream\nendobj\n');
    }
    const x = len, size = at.length;
    put(`xref\n0 ${size}\n0000000000 65535 f \n${at.slice(1).map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${size}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  window.draw = { INKS, SETS, MONTHS, W, H, IW, PH, PLACES, setup, page, inkFor, contrast, paperOf, inkOf, hex, layout, domItem, drawPaper, monthBox, packMonth, packPage, drawMonth, drawAlbum, pdf, fonts, loadImg };
}
