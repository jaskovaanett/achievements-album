{
  const $ = id => document.getElementById(id), D = window.draw, store = window.store;
  const QUESTIONS = [
    'What did you try for the first time?', 'What can you do now that you could not do in January?',
    'What were you scared of, but did anyway?', 'Which problem did you finally solve?',
    'What did you finish, even though it took ages?', 'Who did you help this year?',
    'When did you say no and feel good about it?', 'What made you laugh until you cried?',
    'Which small habit did you keep?', 'What did somebody thank you for?',
    'Where did you go that you had never been before?', 'What did you make with your own hands?',
    'Which hard day did you get through?', 'What did you let go of?',
    'Which conversation are you glad you had?', 'What would you tell yourself from last January?',
    'What did you do just for yourself?', 'What are you proud of that nobody noticed?'
  ];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const mem = {
    get(k, s = 'localStorage') { try { return JSON.parse(window[s].getItem('achievements.' + k)); } catch { return null; } },
    set(k, v, s = 'localStorage') { try { window[s].setItem('achievements.' + k, JSON.stringify(v)); } catch { /* bez úložiště to jde dál */ } }
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

  let me = null;            // { code, member, name }
  let album = null;         // { rev, finished, settings, members, entries: Map }
  let view = { x: 0, y: 0, k: 1 }, selected = null, placing = null, dragId = null;
  let timer = 0, crew = [], crewKey = '';
  const nodes = new Map();

  /* ---------- skupiny v měsících ---------- */
  // Měsíc může být „neat": jeho zápisy se pak skládají samy do úhledné skupiny a uložená místa
  // zůstávají beze změny. Seznam takových měsíců je v settings.neat. Kliknutím se měsíc otevře (open).
  let open = null, auto = new Map(), groups = [], loose = null;
  // Stejně funguje celá stránka: settings.tidy srovná všechny měsíce, bez kalendáře všechny zápisy ('all').
  const cal = () => D.setup(album.settings).calendar, tidy = () => album.settings.tidy === true;
  const name = m => D.MONTHS[m] || 'the page';
  const isNeat = m => tidy() ? (m === 'all') !== cal() : neat().includes(m);
  const setNeat = m => m === 'all' ? { tidy: true } : { neat: [...without(m), m] };
  const setFree = m => m === 'all' ? { tidy: false, tall } : { tidy: false, neat: tidy() ? D.MONTHS.map((_, i) => i).filter(i => i !== m) : without(m) };
  let tall = 0; // jak dlouhá je srovnaná stránka
  const pageSet = () => {
    if (tidy() && !cal()) return { ...album.settings, tall };
    const bare = groups.flatMap((g, m) => g.length > 2 && g.every(e => auto.has(e.id)) ? [m] : []); // mezi lístky by čísla dnů rušila
    return bare.length ? { ...album.settings, bare } : album.settings;
  };
  const neat = () => Array.isArray(album.settings.neat) ? album.settings.neat : [];
  const sizes = new WeakMap();
  const size = e => { let s = sizes.get(e); if (s?.key !== crewKey) { const { w, h } = D.layout(e, crew.length ? crew : album.members); sizes.set(e, s = { key: crewKey, w, h }); } return s; };
  const monthAt = p => { const i = Math.floor((p.x - 20) / 490), j = Math.floor((p.y - 20) / 390); return i >= 0 && i < 4 && j >= 0 && j < 3 ? j * 4 + i : null; };
  // Zápis patří do měsíce podle data; bez data podle toho, kde leží
  const monthOf = e => { if (e.date) return +e.date.split('-')[1] - 1; const { w, h } = size(e), p = { x: e.x + w * e.scale / 2, y: Math.min(1180, e.y + h * e.scale / 2) }; return monthAt(tidy() ? { x: clamp(p.x, 25, 1975), y: Math.max(25, p.y) } : p); };
  const inBox = (e, m) => { const b = D.monthBox(m), { w, h } = size(e); return e.x >= b.x + 4 && e.y >= b.y + 4 && e.x + w * e.scale <= b.x + b.w - 4 && e.y + h * e.scale <= b.y + b.h - 4; };
  function regroup() {
    const all = [...album.entries.values()], order = (a, b) => (a.date || '9').localeCompare(b.date || '9') || a.z - b.z || (a.id < b.id ? -1 : 1), dims = list => list.sort(order).map(e => { const { w, h } = size(e); return { id: e.id, w, h }; });
    if (placing) all.push(placing.e);
    groups = D.MONTHS.map(() => []); auto = new Map(); tall = 0;
    for (const e of all) { const j = placing?.e === e ? placing.join : null, m = j != null && j !== 'all' ? j : monthOf(e); if (m != null) groups[m].push(e); }
    groups.all = [];
    if (tidy() && !cal()) {
      groups.all = placing && placing.join == null ? all.filter(e => e !== placing.e) : all;
      const r = D.packPage(album.settings, dims(groups.all)); auto = r.at; tall = r.tall; return;
    }
    for (const [m, list] of groups.entries()) {
      // Otevřený měsíc ukáže hezky pohromadě i zápisy, které na celé stránce leží jinde
      if (!list.length || !(isNeat(m) || placing?.join === m || (open === m && !list.every(e => inBox(e, m))))) continue;
      for (const [id, q] of D.packMonth(m, dims(list))) auto.set(id, q);
    }
  }
  // Na celé stránce drží skupina pohromadě: kliknutí ji otevře, neposouvá se po jednom
  const fixed = e => open == null && !placing && auto.has(e.id) && cal();
  const groupOf = e => groups.all.length ? 'all' : monthOf(e);
  const without = m => neat().filter(x => x !== m);
  // Ruční posun ve skupině: zápisy dostanou místa, na kterých právě jsou, a měsíc se přestane skládat sám
  function loosen(m) {
    if (loose || m == null) return;
    const list = groups[m].filter(e => e !== placing?.e && auto.has(e.id));
    const free = setFree(m);
    loose = { m, free, settings: album.settings, before: list.map(({ id, x, y, scale }) => ({ id, x, y, scale })), patches: list.map(e => ({ id: e.id, ...auto.get(e.id) })) };
    pageTrial = loose.settings; album.settings = { ...album.settings, ...free };
    for (const p of loose.patches) album.entries.set(p.id, { ...album.entries.get(p.id), ...p });
    if (placing) { Object.assign(placing.e, auto.get(placing.e.id)); placing.join = null; }
    regroup();
  }
  function tighten() { // vrátí loosen() zpět
    if (!loose) return;
    for (const p of loose.before) if (album.entries.has(p.id)) album.entries.set(p.id, { ...album.entries.get(p.id), ...p });
    album.settings = loose.settings; loose = pageTrial = null;
  }
  async function commit(id, patch) {
    const l = loose, code = me.code, who = me.member, list = l.patches.map(p => p.id === id ? { ...p, ...patch } : p);
    album.entries.set(id, { ...album.entries.get(id), ...patch });
    try { await store.batch(code, who, list, l.free); }
    catch (e) { if (loose === l) { tighten(); render(); } toast(say(e, 'This change was not saved. Try again.')); return; }
    if (loose === l) loose = pageTrial = null;
    render(); sync();
    toast(`You can now arrange ${name(l.m)} freely.`, 'Undo', async () => {
      if (me?.code !== code) return;
      try { await store.batch(code, who, l.before.filter(p => album.entries.has(p.id)), { neat: l.settings.neat || [], tidy: l.settings.tidy === true, tall: l.settings.tall || 0 }); await sync(); } catch { toast('Undo did not work. Try again.'); }
    });
  }
  const gather = m => setPage(setNeat(m), true);

  function openMonth(m) {
    if (placing) return;
    open = m; selected = null; panel(null); render(); focusMonth();
  }
  const closeMonth = () => { open = null; selected = null; panel(null); render(); fit(); };
  // Otevřený měsíc začne tak velký, aby se lístky daly číst; zbytek se posune
  function focusMonth() {
    const b = P(), small = Math.min(...groups[open].map(e => size(e).w * shown(e).scale)), k = Math.min(8, Math.min(170, board.clientWidth * .43) / small);
    fit(); if (!groups[open].length || k <= view.k * 1.05) return;
    fitted = false; view = { k, x: b.w * k > board.clientWidth ? 16 - (b.x + 26) * k : (board.clientWidth - b.w * k) / 2 - b.x * k, y: room().top - (b.y + 16) * k }; look();
  }

  /* ---------- hlášky ---------- */
  const MESSAGES = {
    ALBUM_NOT_FOUND: 'This album is no longer saved in this browser.',
    TOO_MANY_ENTRIES: 'This album is full (300 achievements).'
  };
  const say = (e, other) => MESSAGES[e?.code] || other;
  let toastTimer;
  function toast(text, label, fn) {
    clearTimeout(toastTimer);
    $('toast').replaceChildren(text);
    if (label) $('toast').append(el('button', { textContent: label, className: 'link', onclick: () => { $('toast').replaceChildren(); fn(); } }));
    toastTimer = setTimeout(() => $('toast').replaceChildren(), label ? 8000 : 4500);
  }
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

  /* ---------- uvítací stránka ---------- */
  function show(id) {
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
    clearInterval(timer);
    if (id === 'album') { timer = setInterval(sync, store.every); }
  }
  function welcome() {
    stopParty(); me = album = null; selected = placing = open = loose = pageTrial = null; panel(null); $('toast').replaceChildren();
    show('welcome');
    if (!$('nameInput').value) $('nameInput').value = mem.get('name') || '';
    const list = mem.get('recent') || [];
    $('recent').replaceChildren(...list.map(r => el('button', {
      type: 'button', className: 'link', textContent: `Open the album of ${r.name}${r.at ? ', started ' + new Date(r.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) : ''}`, onclick: () => enter(r)
    })));
  }
  $('startForm').onsubmit = async ev => {
    ev.preventDefault();
    const name = $('nameInput').value.trim(); $('startError').textContent = '';
    if (!name) { $('startError').textContent = 'Please enter your name.'; return; }
    $('startBtn').disabled = true;
    try {
      const session = { ...await store.create(name), name, at: Date.now() }; mem.set('name', name);
      navigator.storage?.persist?.().catch(() => {}); // prohlížeč pak album sám neuklidí
      await enter(session);
    } catch (e) {
      $('startError').textContent = say(e, 'That did not work. Try again.');
    }
    $('startBtn').disabled = false;
  };
  const remember = s => mem.set('recent', [s, ...(mem.get('recent') || []).filter(r => r.code !== s.code || r.member !== s.member)].slice(0, 50));
  const forget = s => mem.set('recent', (mem.get('recent') || []).filter(r => r.code !== s.code));

  async function enter(session) {
    me = session; album = { rev: 0, finished: false, settings: {}, members: [], entries: new Map() };
    open = loose = pageTrial = null; auto = new Map(); panel(null); nodes.clear(); $('items').replaceChildren();
    try { await pull(); } catch (e) {
      if (e?.code === 'ALBUM_NOT_FOUND') forget(session);
      welcome(); $('startError').textContent = say(e, 'The album could not be opened. Check your connection and try again.');
      return;
    }
    remember(session); show('album'); await D.fonts(); render(); home();
    if (store.volatile) toast('This browser does not allow saving, so the album disappears when you close the page.');
  }
  $('homeBtn').onclick = welcome;

  /* ---------- synchronizace ---------- */
  async function pull() {
    const code = me.code, r = await store.sync(code, album.rev);
    if (!r || me?.code !== code) return false;
    if (r.rev <= album.rev) return false;
    const first = album.rev === 0, was = album.finished;
    album.rev = r.rev; album.finished = r.finished;
    if (!pageTrial) album.settings = r.settings || {};
    const mine = topBusy && myTop(); album.members = r.members; if (mine) member().top = mine;
    for (const e of r.entries) {
      if (e.deleted) { album.entries.delete(e.id); if (selected === e.id) selected = null; continue; }
      const old = album.entries.get(e.id);
      if (old && dragId === e.id) { e.x = old.x; e.y = old.y; e.z = old.z; e.scale = old.scale; }
      album.entries.set(e.id, { photo: null, ...old, ...e });
    }
    if (!first && !was && r.finished && !$('album').hidden) toast('The album is finished!', 'See the result', result);
    return true;
  }
  let busy = null, offline = false;
  async function sync() {
    if (!me) return;
    if (busy) return busy;
    busy = pull().then(ch => { if (offline) { offline = false; toast('You are back online.'); } if (ch && me) render(); }, () => {
      if (!offline && me) { offline = true; toast('No connection right now. We keep trying.'); }
    });
    await busy; busy = null;
  }
  store.onChange(code => { if (me?.code === code) sync(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

  // Změnu ukážeme hned a uložíme; když se to nepovede, vrátíme původní stav.
  async function change(id, patch, call) {
    const old = album.entries.get(id), mine = album;
    if (patch && old) album.entries.set(id, { ...old, ...patch });
    render();
    try { await call(); if (busy) await busy; await sync(); return true; }
    catch (e) {
      if (album === mine && old) { album.entries.set(id, old); render(); }
      toast(say(e, 'This change was not saved. Check your connection and try again.'));
      return false;
    }
  }
  const save = (id, patch) => change(id, patch, () => store.save(me.code, me.member, { id, ...patch }));

  /* ---------- plocha ---------- */
  const board = $('board'), sheet = $('sheet');
  let paperFor = '', fitted = false, pageTrial = null;
  const pageKey = () => JSON.stringify([open, pageSet(), album.members.map(m => m.name)]);
  const P = () => open == null ? D.page(pageSet()) : D.monthBox(open);
  function paper() {
    const c = $('paper'), p = P(), s = D.setup(album.settings), on = D.inkFor(s.page); q = open == null ? 1.5 : 4; c.width = p.w * q; c.height = p.h * q;
    Object.assign(c.style, { left: p.x + 'px', top: p.y + 'px', width: p.w + 'px', height: p.h + 'px' });
    const x = c.getContext('2d'); x.scale(q, q); x.translate(-p.x, -p.y); D.drawPaper(x, open == null ? pageSet() : { ...pageSet(), place: 'off' }, album.members); paperFor = pageKey();
    $('album').style.setProperty('--on', on); board.style.background = s.page;
    $('calBtn').setAttribute('aria-pressed', s.calendar); $('monthLinks').hidden = !s.calendar || open != null;
  }
  // Místo, které na ploše zbývá vedle otevřeného panelu (na mobilu nad ním)
  function room() {
    const r = { w: board.clientWidth, h: board.clientHeight }, b = $('panel');
    if (!b.hidden) { if (r.w > 760) r.w -= b.offsetWidth + 20; else r.h -= b.offsetHeight; }
    // nahoře je lišta (na mobilu dvě), dole tlačítko, které by u delší stránky zakrylo nadpis
    const wide = board.clientWidth > 760;
    r.top = wide ? 62 : 104; r.free = r.h - r.top - ((open != null || P().h > D.H) && (wide || b.hidden) ? 78 : 14);
    return r;
  }
  const fitK = () => { const p = P(), r = room(); return Math.min((r.w - 24) / p.w, r.free / p.h); };
  function look() {
    const p = P(), bw = board.clientWidth, bh = board.clientHeight, w = p.w * view.k, h = p.h * view.k, m = 90;
    let x = view.x + p.x * view.k, y = view.y + p.y * view.k;
    const low = $('panel').hidden || bw > 760 ? 0 : $('panel').offsetHeight; // ať jde stránka vytáhnout nad panel
    x = w <= bw ? clamp(x, 0, bw - w) : clamp(x, bw - w - m, m);
    y = h <= bh ? clamp(y, -m - low, bh - h + m) : clamp(y, bh - h - m - low, m + 50);
    view.x = x - p.x * view.k; view.y = y - p.y * view.k;
    sheet.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`; grips();
  }
  function zoom(f, cx = board.clientWidth / 2, cy = board.clientHeight / 2) {
    const k = clamp(view.k * f, fitK() * .8, open == null ? 2.5 : 10), r = k / view.k; fitted = false;
    view = { k, x: cx - (cx - view.x) * r, y: cy - (cy - view.y) * r }; look();
  }
  function fit() {
    const p = P(), r = room(), k = fitK(); fitted = true;
    view = { k, x: (r.w - p.w * k) / 2 - p.x * k, y: r.top + Math.max(0, (r.free - p.h * k) / (board.clientWidth < 760 ? 4 : 2)) - p.y * k }; look();
  }
  function home() {
    fit(); const q = P(), k = Math.min(.62, Math.max(.42, (board.clientWidth - 24) / q.w)); // dlouhá stránka začne nahoře a čitelná
    if (q.h > 1700 && !cal() && view.k < k) { fitted = false; view = { k, x: Math.max(0, (board.clientWidth - q.w * k) / 2) - q.x * k, y: room().top - q.y * k }; look(); return; }
    if (view.k < .36 && album.entries.size) { const p = P(); fitted = false; view = { k: .42, x: -p.x * .42, y: 106 - p.y * .42 }; look(); } }
  function center(e, k) {
    const { w, h } = D.layout(e, album.members), r = room(), q = shown(e); fitted = false;
    view.k = Math.max(view.k, k);
    view.x = r.w / 2 - (q.x + w * q.scale / 2) * view.k;
    view.y = (r.h + 30) / 2 - (q.y + h * q.scale / 2) * view.k; look();
  }
  $('zoomIn').onclick = () => zoom(1.3); $('zoomOut').onclick = () => zoom(1 / 1.3); $('fitBtn').onclick = fit;
  new ResizeObserver(() => { if (me && !$('album').hidden) look(); }).observe(board);
  board.addEventListener('wheel', ev => {
    if (ev.target.closest('#empty')) return;
    ev.preventDefault();
    const r = board.getBoundingClientRect(), u = ev.deltaMode ? 24 : 1;
    if (ev.ctrlKey || ev.metaKey) zoom(Math.exp(-ev.deltaY * u * .008), ev.clientX - r.left, ev.clientY - r.top);
    else { fitted = false; view.x -= ev.deltaX * u; view.y -= ev.deltaY * u; look(); }
  }, { passive: false });

  const edge = () => open == null ? [28, 18] : [8, 8];
  const within = (e, w, h) => { // zápis zůstane na stránce
    const p = P(), fitTo = (v, a, len, size) => clamp(v, a, Math.max(a, a + len - size));
    const [mx, my] = edge(), r = v => Math.round(v * 10) / 10;
    return { x: r(fitTo(e.x, p.x + mx, p.w - mx * 2, w * e.scale)), y: r(fitTo(e.y, p.y + my, p.h - my * 2, h * e.scale)) };
  };
  const keep = e => { const { w, h } = D.layout(e, album.members); return Object.assign(e, within(e, w, h)); };
  const shown = e => auto.has(e.id) ? { ...e, ...auto.get(e.id) } : keep({ ...e }); // kde je vidět, i když se stránka mezitím zmenšila
  const topZ = () => Math.max(0, ...[...album.entries.values()].map(e => e.z < 9e7 ? e.z : 0)) + 1;

  /* Rohy vybraného zápisu: tažením se zvětší nebo zmenší, protější roh zůstane na místě */
  const gripBox = $('grips');
  gripBox.append(...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => { const i = el('i'); i.dataset.x = x; i.dataset.y = y; return i; }));
  function grips() {
    const e = placing ? placing.e : selected && album?.entries.get(selected), n = e && nodes.get(e.id);
    gripBox.hidden = !n || fixed(e); if (gripBox.hidden) return;
    const q = shown(e), k = view.k;
    Object.assign(gripBox.style, { left: view.x + q.x * k + 'px', top: view.y + q.y * k + 'px', width: n.w * q.scale * k + 'px', height: n.h * q.scale * k + 'px' });
    gripBox.classList.toggle('dashed', !!placing);
  }
  function stretch(g, p) {
    const e = placing ? placing.e : album.entries.get(g.id); if (!e) return;
    const { sx, sy, w, h, ax, ay } = g, b = P(), k = view.k;
    const dx = (p.x - view.x) / k - g.ox - ax, dy = (p.y - view.y) / k - g.oy - ay, W0 = w * g.es, H0 = h * g.es;
    const [mx, my] = edge(), wide = sx > 0 ? b.x + b.w - mx - ax : ax - b.x - mx, high = sy > 0 ? b.y + b.h - my - ay : ay - b.y - my;
    const s = Math.max(Math.min(open == null ? .4 : .1, g.es), Math.min(3, wide / w, high / h, g.es * (dx * sx * W0 + dy * sy * H0) / (W0 * W0 + H0 * H0)));
    Object.assign(e, { scale: Math.round(s * 1000) / 1000, x: sx > 0 ? ax : ax - w * s, y: sy > 0 ? ay : ay - h * s });
    if (!placing) e.z = 9e7;
    place(e);
  }

  const touches = new Map(); let grab = null, pinch = null;
  const at = ev => { const r = board.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  board.addEventListener('pointerdown', ev => {
    if (ev.target.closest('#empty') || ev.button > 0) return;
    const p = at(ev); touches.set(ev.pointerId, p);
    try { board.setPointerCapture(ev.pointerId); } catch { /* nevadí */ }
    if (touches.size === 2) {
      if (grab?.e && grab.moved) drop();
      grab = null; dragId = null;
      const [a, b] = [...touches.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      return;
    }
    if (touches.size > 2) return;
    const grip = ev.target.closest('#grips i');
    if (grip) {
      const e = placing ? placing.e : album.entries.get(selected), n = nodes.get(e.id), q = shown(e), sx = +grip.dataset.x, sy = +grip.dataset.y, W0 = n.w * q.scale, H0 = n.h * q.scale;
      const ax = q.x + (sx < 0 ? W0 : 0), ay = q.y + (sy < 0 ? H0 : 0);
      grab = { p, e, id: e.id, moved: false, ex: q.x, ey: q.y, es: q.scale, sx, sy, w: n.w, h: n.h, ax, ay, ox: (p.x - view.x) / view.k - ax - sx * W0, oy: (p.y - view.y) / view.k - ay - sy * H0 };
      return;
    }
    const id = ev.target.closest('.item')?.dataset.id, link = ev.target.closest('#monthLinks button');
    let e = placing ? (id === placing.e.id ? placing.e : null) : id && album.entries.get(id);
    if (e && !placing && auto.has(id) && (fixed(e) || selected !== id)) e = null; // ve skupině se posouvá stránka, lístek až po vybrání
    const s = e && shown(e);
    grab = { p, e, id, open: link ? +link.dataset.m : null, moved: false, ex: s?.x, ey: s?.y, vx: view.x, vy: view.y };
    if (!e) board.classList.add('pan');
  });
  board.addEventListener('pointermove', ev => {
    if (!touches.has(ev.pointerId)) return;
    const p = at(ev); touches.set(ev.pointerId, p);
    if (pinch && touches.size === 2) {
      const [a, b] = [...touches.values()], d = Math.hypot(a.x - b.x, a.y - b.y), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      view.x += x - pinch.x; view.y += y - pinch.y; zoom(d / (pinch.d || 1), x, y); pinch = { d, x, y }; return;
    }
    if (!grab) return;
    const dx = p.x - grab.p.x, dy = p.y - grab.p.y;
    if (!grab.moved && Math.hypot(dx, dy) < 5) return;
    if (!grab.moved) {
      grab.moved = true;
      if (grab.e && auto.has(grab.e.id)) loosen(placing ? placing.join : groupOf(grab.e));
      if (grab.e && !placing) { dragId = grab.id; grab.z = grab.e.z; }
    }
    if (grab.sx) stretch(grab, p);
    else if (grab.e) {
      const e = placing ? placing.e : album.entries.get(grab.id);
      if (!e) { grab = null; dragId = null; return; }
      e.x = grab.ex + dx / view.k; e.y = grab.ey + dy / view.k; keep(e);
      if (!placing) e.z = 9e7;
      place(e);
    } else { fitted = false; view.x = grab.vx + dx; view.y = grab.vy + dy; look(); }
  });
  function drop() {
    if (placing || !grab.id) return;
    const e = album.entries.get(grab.id), g = grab; dragId = null;
    if (!e) return;
    if (loose) { commit(e.id, { x: e.x, y: e.y, scale: e.scale, z: topZ() }); return; }
    const patch = { x: e.x, y: e.y }; e.x = g.ex; e.y = g.ey; e.z = g.z;
    if (g.sx) { patch.scale = e.scale; e.scale = g.es; }
    patch.z = topZ();
    save(e.id, patch);
  }
  let opened = 0;
  const up = ev => {
    if (!touches.delete(ev.pointerId)) return;
    board.classList.remove('pan');
    if (touches.size < 2) pinch = null;
    if (!grab) return;
    if (grab.moved) { if (grab.e) drop(); }
    else if (ev.type === 'pointerup' && !grab.sx) {
      if (placing) {
        if (!grab.e) { // klepnutí na papír = sem
          if (placing.join != null) loosen(placing.join);
          const { w, h } = D.layout(placing.e, album.members), p = at(ev);
          placing.e.x = (p.x - view.x) / view.k - w * placing.e.scale / 2; placing.e.y = (p.y - view.y) / view.k - h * placing.e.scale / 2; place(keep(placing.e));
        }
      } else if (D.setup(album.settings).calendar && open == null && (grab.open != null || (grab.id ? fixed(album.entries.get(grab.id) || {}) : !selected))) {
        const p = at(ev), m = grab.open ?? (grab.id ? monthOf(album.entries.get(grab.id)) : monthAt({ x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k }));
        grab = null; if (m != null) { opened = Date.now(); openMonth(m); } return;
      } else { selected = grab.id || null; render(); if (selected) nodes.get(selected)?.el.focus({ preventScroll: true }); }
    }
    grab = null;
  };
  board.addEventListener('pointerup', up); board.addEventListener('pointercancel', up);
  board.addEventListener('dblclick', ev => { const id = ev.target.closest('.item')?.dataset.id; if (id && !placing && Date.now() - opened > 700) edit(id); });
  board.addEventListener('focusin', ev => {
    const id = ev.target.closest('.item')?.dataset.id;
    if (id && !placing && !grab && selected !== id) { selected = id; render(); }
  });
  let nudge;
  document.addEventListener('keydown', ev => {
    if (!me || $('album').hidden || document.querySelector('dialog[open]')) return;
    if (ev.key === 'Escape') { if (placing) back(); else if (open != null && !selected && !panelFor) closeMonth(); else { panel(null); selected = null; render(); } return; }
    const id = placing ? placing.e.id : document.activeElement?.closest?.('.item')?.dataset.id;
    if (!id) return;
    const cur = placing ? placing.e : album.entries.get(id), geometry = /^(Arrow|\+$|-$)/.test(ev.key);
    if (geometry && fixed(cur)) return;
    if (geometry && auto.has(id)) loosen(placing ? placing.join : groupOf(cur));
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
    if (step) {
      ev.preventDefault();
      const e = placing ? placing.e : album.entries.get(id), n = (ev.shiftKey ? 60 : 12) * (open == null ? 1 : .2);
      e.x += step[0] * n; e.y += step[1] * n; place(keep(e));
      if (!placing) { dragId = id; clearTimeout(nudge); nudge = setTimeout(() => { dragId = null; if (album?.entries.has(id)) { const patch = { x: e.x, y: e.y }; if (loose) commit(id, patch); else save(id, patch); } }, 500); }
    } else if (!placing && ev.key === 'Enter' && ev.target.closest('.item')) { ev.preventDefault(); edit(id); }
    else if (!placing && (ev.key === '+' || ev.key === '-')) { ev.preventDefault(); const now = album.entries.get(id).scale, patch = { scale: +clamp(now * (ev.key === '+' ? 1.1 : 1 / 1.1), Math.min(now, open == null ? .4 : .1), 3).toFixed(3) }; if (loose) commit(id, patch); else save(id, patch); }
    else if (!placing && (ev.key === 'Delete' || ev.key === 'Backspace')) { ev.preventDefault(); remove(id); }
  });

  function place(e) {
    const n = nodes.get(e.id); if (!n) return;
    const { x, y, scale } = auto.get(e.id) || { ...within(e, n.w, n.h), scale: e.scale };
    n.el.style.transform = `translate(${x}px,${y}px) scale(${scale})`; n.el.style.zIndex = e.z;
    n.el.hidden = open != null && !groups[open].some(g => g.id === e.id);
    if (e.id === (placing ? placing.e.id : selected)) grips();
  }
  function draw(e, extra) {
    const key = JSON.stringify([e.title, e.comment, e.date, e.tint, e.paper, e.ink, e.textSize, e.photo?.length, e.photo?.slice(-60), e.hearts, e.notes, e.member, crewKey]);
    let n = nodes.get(e.id);
    if (!n || n.key !== key) {
      const focus = n && document.activeElement === n.el, node = D.domItem(e, crew), best = (crew.find(m => m.id === me.member)?.top || []).indexOf(e.id);
      node.dataset.id = e.id; node.tabIndex = 0; node.setAttribute('role', 'button');
      node.setAttribute('aria-label', [e.title, e.date, e.comment, album.members.find(m => m.id === e.member)?.name, best >= 0 && `your number ${best + 1}`].filter(Boolean).join(', '));
      if (n) n.el.replaceWith(node); else $('items').append(node);
      nodes.set(e.id, n = { el: node, key, w: parseFloat(node.style.width), h: parseFloat(node.style.height) });
      if (focus) node.focus({ preventScroll: true });
    }
    n.el.classList.toggle('sel', extra === 'sel'); n.el.classList.toggle('placing', extra === 'placing');
    place(e);
  }
  function render() {
    if (!me || !album) return;
    // Pořadí bez smazaných zápisů, aby po smazání prvního zůstala čísla od jedničky
    crew = album.members.map(m => ({ ...m, top: (m.top || []).filter(id => album.entries.has(id)) })); crewKey = JSON.stringify(crew);
    regroup();
    if (paperFor !== pageKey()) { paper(); if (fitted) fit(); else look(); }
    for (const [id, n] of nodes) if (!album.entries.has(id) && placing?.e.id !== id) { n.el.remove(); nodes.delete(id); }
    for (const e of album.entries.values()) draw(e, selected === e.id ? 'sel' : '');
    if (placing) draw(placing.e, 'placing');
    grips();
    $('people').replaceChildren(...album.members.map(m => {
      const i = el('i', { textContent: [...m.name][0].toUpperCase(), title: m.name });
      [i.style.background, i.style.color] = D.INKS[m.ink % 12]; i.setAttribute('role', 'img'); i.setAttribute('aria-label', m.name); return i;
    }));
    const none = !album.entries.size;
    if (none && !placing && $('empty').hidden !== false) cards($('emptyCards'), pick(3), q => compose(null, q));
    $('empty').hidden = !none || !!placing || open != null;
    $('doneBtn').disabled = none || !!placing;
    $('doneBtn').textContent = album.finished ? 'See result' : 'Finish';
    $('topBtn').disabled = $('tidyBtn').disabled = album.entries.size < 2; $('tidyBtn').setAttribute('aria-pressed', tidy());
    for (const id of ['tidyBtn', 'calBtn', 'pageBtn', 'topBtn']) $(id).hidden = open != null;
    for (const id of ['yearBtn', 'prevBtn', 'nextBtn']) { $(id).hidden = open == null; $(id).disabled = !!placing; }
    if (open != null) for (const [id, m] of [['prevBtn', open - 1], ['nextBtn', open + 1]]) { const name = D.MONTHS[m]; $(id).disabled ||= !name; $(id).textContent = id === 'prevBtn' ? `‹ ${name?.slice(0, 3) || ''}` : `${name?.slice(0, 3) || ''} ›`; $(id).setAttribute('aria-label', name ? `Open ${name}` : 'No other month'); }
    if (panelFor?.mode === 'style' && panelFor.id !== selected) panel(selected && !placing ? 'style' : null);
    panelFor?.update();
    bar();
  }
  $('empty').hidden = true;

  let barKey = '';
  function bar() {
    const e = selected && album.entries.get(selected), liked = e?.hearts.includes(me.member);
    const messy = open != null && groups[open].length && !isNeat(open), apart = messy && groups[open].some(x => auto.has(x.id));
    const key = placing ? 'p' : e ? e.id + liked : open != null ? 'm' + open + messy + apart : '';
    if (key === barKey && $('bar').childElementCount) return;
    barKey = key;
    const b = (textContent, onclick, className = '') => el('button', { textContent, onclick, className });
    $('bar').replaceChildren(...placing
      ? [el('p', { textContent: 'Drag it, or tap where it should go.' }), b('Back', back), b('Place it here', confirmPlace, 'primary')]
      : e ? [b('Edit', () => edit(e.id)), b('Colours & size', () => panel(panelFor?.mode === 'style' ? null : 'style')),
        b('Delete', () => remove(e.id), 'danger')]
      : open != null ? [b(`Add to ${D.MONTHS[open]}`, () => compose(null, `What went well in ${D.MONTHS[open]}?`), 'primary'), ...(messy ? [b(apart ? 'Group on the page' : 'Arrange neatly', () => {
        const m = open; gather(m); toast(apart ? `${D.MONTHS[m]} is now one group on the page.` : `${D.MONTHS[m]} is arranged.`, 'Undo', () => setPage(setFree(m), true));
      })] : [])]
      : [b('Add an achievement', () => compose(), 'primary')]);
  }
  const heart = id => {
    const h = album.entries.get(id).hearts, m = me.member;
    change(id, { hearts: h.includes(m) ? h.filter(x => x !== m) : [...h, m] }, () => store.heart(me.code, m, id));
  };

  /* ---------- barvy a velikosti ---------- */
  // Vzorník barevných setů. Stejný se používá v okně pro psaní, u zápisu na ploše i pro stránku.
  // targets: [klíč, popisek, popisek automatické volby], get(klíč) => barva nebo null, set(klíč, barva, hotovo, set)
  function picker(targets, get, set) {
    let on = targets[0];
    const swatches = [], choose = (v, done, no) => { set(on[0], v, done, no); update(); };
    const tabs = targets.map(t => el('button', { type: 'button', textContent: t[1], onclick: () => { on = t; update(); } }));
    const auto = el('button', { type: 'button', className: 'auto', onclick: () => choose(null, true) });
    const own = el('input', { type: 'color', oninput: () => choose(own.value, false), onchange: () => choose(own.value, true) });
    own.setAttribute('aria-label', 'Your own colour');
    const sets = D.SETS.map(([name, colors], no) => el('div', { className: 'set', role: 'group', ariaLabel: name }, el('span', { textContent: name }),
      el('div', { className: 'strip' }, ...colors.map(([label, value]) => {
        const b = el('button', { type: 'button', title: label, onclick: () => choose(value, true, no) });
        b.setAttribute('aria-label', label); b.style.background = value; b.style.color = D.inkFor(value); swatches.push([b, value]); return b;
      }))));
    function update() {
      const v = get(on[0]);
      tabs.forEach((b, i) => b.setAttribute('aria-pressed', targets[i] === on));
      auto.hidden = !on[2]; auto.textContent = on[2] || ''; auto.setAttribute('aria-pressed', !v);
      for (const [b, value] of swatches) b.setAttribute('aria-pressed', value === v);
      if (v && document.activeElement !== own) own.value = v;
      own.parentElement.classList.toggle('on', !!v && !swatches.some(x => x[1] === v));
    }
    const node = el('div', { className: 'pick' }, el('div', { className: 'tabs', role: 'group', ariaLabel: 'What to colour' }, ...tabs, auto),
      el('div', { className: 'sets' }, ...sets, el('label', { className: 'set own' }, el('span', { textContent: 'your own' }), own)));
    update();
    return { node, update, reset: () => { on = targets[0]; update(); } };
  }
  function slider(label, min, max, get, set) {
    const input = el('input', { type: 'range', min, max, step: .05, oninput: () => set(+input.value, false), onchange: () => set(+input.value, true) });
    const update = () => { if (document.activeElement !== input || !input.matches(':active')) input.value = get(); };
    update();
    return { node: el('label', { className: 'slide' }, el('span', { textContent: label }), input), update };
  }
  // Text, který by na novém papíru nebyl čitelný, se vrátí na automatickou barvu.
  const recolor = (cur, key, v) => key === 'paper' && cur.ink && v && D.contrast(cur.ink, v) < 3 ? { paper: v, ink: null } : { [key]: v };

  // Posuvník ukazuje změnu hned, uloží se až po puštění.
  let trial = null;
  function tryOut(id, patch, done) {
    const cur = album.entries.get(id); if (!cur) return;
    if (trial?.id !== id) trial = { id, old: cur };
    if (!done) { album.entries.set(id, { ...cur, ...patch }); render(); return; }
    album.entries.set(id, trial.old); trial = null; save(id, patch);
  }
  let frame = 0;
  async function setPage(patch, done) {
    const mine = album; pageTrial ||= { ...album.settings };
    album.settings = { ...album.settings, ...patch };
    if (!done) { frame ||= requestAnimationFrame(() => { frame = 0; if (album) render(); }); return; }
    render();
    try { await store.settings(me.code, me.member, patch); pageTrial = null; await sync(); }
    catch (e) { if (album === mine) { album.settings = pageTrial || {}; render(); } pageTrial = null; toast(say(e, 'This change was not saved. Check your connection and try again.')); }
  }

  // Obrázek, kde bude nadpis vůči kalendáři
  const PLACE = { above: ['above', 'M8 5h32v5H8z'], below: ['below', 'M8 26h32v5H8z'], beside: ['beside', 'M6 6h5v24H6z'], front: ['in front', 'M5 14h38v8H5z'], behind: ['behind', 'M5 14h38v8H5z'], off: ['hidden', ''] };
  function placeIcon(k) {
    const [x, y, w, h] = { above: [8, 14, 32, 17], below: [8, 5, 32, 17], beside: [15, 6, 27, 24] }[k] || [8, 5, 32, 26];
    let dots = '';
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) dots += `<rect x="${x + c * w / 4 + 1}" y="${y + r * h / 3 + 1}" width="${w / 4 - 2}" height="${h / 3 - 2}" fill="#c9c9c9"/>`;
    return `<svg viewBox="0 0 48 36" width="48" height="36" aria-hidden="true">${k === 'behind' ? `<path d="${PLACE[k][1]}" fill="#111" opacity=".35"/>` : ''}<g${k === 'behind' ? ' opacity=".9"' : ''}>${dots}</g>${k === 'behind' ? '' : `<path d="${PLACE[k][1]}" fill="#111"/>`}</svg>`;
  }

  let panelFor = null;
  function panel(mode) {
    const box = $('panel'), was = panelFor?.mode; panelFor = null;
    $('pageBtn').setAttribute('aria-pressed', mode === 'page');
    if (!mode) { box.hidden = true; box.replaceChildren(); $('album').classList.remove('paneled'); if (was && album && fitted) fit(); return; }
    const parts = [], id = selected, head = t => el('div', { className: 'panelHead' }, el('h2', { textContent: t }), el('button', { type: 'button', className: 'link', textContent: 'Done', onclick: () => panel(null) }));
    if (mode === 'style') {
      const e = () => album.entries.get(id);
      parts.push(picker([['paper', 'paper'], ['ink', 'text', 'automatic']], k => k === 'paper' ? D.paperOf(e()) : D.hex(e().ink), (k, v, done) => tryOut(id, recolor(e(), k, v), done)),
        slider('Text size', .7, 2, () => e().textSize || 1, (v, done) => tryOut(id, { textSize: v }, done)),
        ...(auto.has(id) ? [] : [slider('Card size', open == null ? .4 : .1, open == null ? 3 : 1, () => e().scale, (v, done) => tryOut(id, { scale: v }, done))]));
      box.replaceChildren(head('colours & size'), ...parts.slice(1).map(p => p.node), parts[0].node);
    } else {
      const s = () => D.setup(album.settings), full = s().calendar;
      const spots = (full ? D.PLACES : ['above', 'off']).map(k => {
        const b = el('button', { type: 'button', onclick: () => { setPage({ place: k }, true); fit(); } });
        if (full) b.innerHTML = placeIcon(k);
        b.append(el('span', { textContent: full ? PLACE[k][0] : k === 'off' ? 'hidden' : 'visible' })); return [k, b];
      });
      parts.push({ update: () => { if (s().calendar !== full) return panel('page'); const now = s().place; for (const [k, b] of spots) b.setAttribute('aria-pressed', full ? k === now : (k === 'off') === (now === 'off')); } },
        slider('Title size', .4, 1, () => s().size, (v, done) => setPage({ size: v }, done)),
        slider('2026 size', .5, 6, () => s().year, (v, done) => setPage({ year: v }, done)),
        slider(album.members.length > 1 ? 'Names size' : 'Name size', .5, 6, () => s().names, (v, done) => setPage({ names: v }, done)),
        picker([['ink', 'title', 'automatic'], ['page', 'page']], k => k === 'page' ? s().page : s().ink, (k, v, done) => setPage(k === 'page' && s().ink && v && D.contrast(s().ink, v) < 1.5 ? { page: v, ink: null } : { [k]: v }, done)));
      box.replaceChildren(head('title & page'), el('h3', { textContent: full ? 'Where the title goes' : 'Title' }), el('div', { className: 'spots' + (full ? '' : ' few') }, ...spots.map(x => x[1])), ...parts.slice(1).map(p => p.node));
    }
    panelFor = { mode, id, update: () => { if (mode === 'style' && !album.entries.has(id)) return; for (const p of parts) p.update(); } };
    box.hidden = false; box.scrollTop = 0; $('album').classList.add('paneled'); panelFor.update();
    if (mode === 'page' || fitted) fit();
    if (mode === 'style') {
      const n = nodes.get(id).el.getBoundingClientRect(), b = board.getBoundingClientRect(), r = room();
      if (n.left < b.left || n.right > b.left + r.w || n.top < b.top + 50 || n.bottom > b.top + r.h) center(album.entries.get(id), 0);
    }
  }
  $('pageBtn').onclick = () => { if (panelFor?.mode === 'page') panel(null); else { selected = null; panel('page'); render(); } };
  function tidyUp() {
    if (!me || placing) return; const on = !tidy(); selected = null; panel(null); setPage({ tidy: on }, true); home();
    if (on) toast('Everything is arranged. Tap Tidy up again to go back.');
  }
  $('tidyBtn').onclick = tidyUp;
  $('calBtn').onclick = () => {
    const calendar = !D.setup(album.settings).calendar; selected = null;
    // Prodloužená stránka kalendář nemá, zápisy z ní se proto rozdělí do měsíců
    setPage({ calendar, ...(calendar && album.settings.tall ? { tidy: true } : {}) }, true); fit(); if (calendar && panelFor?.mode !== 'page') panel('page');
    if (calendar) toast('Click a month to open it and add as many moments as you like.');
  };

  $('monthLinks').append(...D.MONTHS.map((name, m) => {
    const p = D.monthBox(m), b = el('button', { type: 'button', textContent: 'open', onclick: () => { if (open == null) openMonth(m); } });
    b.dataset.m = m; b.setAttribute('aria-label', `Open ${name}`); Object.assign(b.style, { left: p.x + p.w - 110 + 'px', top: p.y + 18 + 'px' }); return b;
  }));
  $('yearBtn').onclick = closeMonth; $('prevBtn').onclick = () => openMonth(open - 1); $('nextBtn').onclick = () => openMonth(open + 1);

  /* ---------- tři nejdůležitější momenty ---------- */
  const member = () => album.members.find(m => m.id === me.member);
  const myTop = () => (member()?.top || []).filter(id => album.entries.has(id));
  let topBusy = 0, topQueue = Promise.resolve();
  function setTop(ids) {
    const code = me.code, who = me.member, old = member().top; member().top = ids; topBusy++; render(); topLists();
    topQueue = topQueue.then(() => store.top(code, who, ids)).then(() => { topBusy--; }, e => {
      topBusy--; if (me?.code === code) { member().top = old; render(); topLists(); toast(say(e, 'This change was not saved. Check your connection and try again.')); }
    });
  }
  function topLists() {
    const top = myTop(), list = [...album.entries.values()].sort((a, b) => (a.date || '9').localeCompare(b.date || '9') || a.z - b.z);
    for (const box of document.querySelectorAll('.topList')) {
      const focus = box.contains(document.activeElement) && document.activeElement.dataset.id;
      box.replaceChildren(...list.map(e => {
        const i = top.indexOf(e.id), pic = el('i'), b = el('button', { type: 'button', disabled: i < 0 && top.length > 2, onclick: () => setTop(i < 0 ? [...top, e.id] : top.filter(x => x !== e.id)) },
          pic, el('span', { textContent: e.title }), el('b', { textContent: i < 0 ? '' : i + 1 }));
        if (e.photo) pic.style.backgroundImage = `url("${e.photo}")`; else pic.style.backgroundColor = D.paperOf(e);
        b.dataset.id = e.id; b.setAttribute('aria-pressed', i >= 0); return b;
      }));
      if (focus) [...box.children].find(b => b.dataset.id === focus)?.focus();
    }
  }
  $('topBtn').onclick = () => { topLists(); $('tops').showModal(); };

  async function remove(id) {
    const e = album.entries.get(id), code = me.code; if (!e) return;
    selected = null; album.entries.delete(id); render();
    try { await store.remove(code, me.member, id, true); await sync(); }
    catch { album.entries.set(id, e); render(); toast('It was not deleted. Check your connection and try again.'); return; }
    toast('Achievement deleted.', 'Undo', async () => {
      if (me?.code !== code) return;
      try { await store.remove(code, me.member, id, false); if (busy) await busy; await sync(); } catch { toast('Undo did not work. Try again.', 'Undo', () => {}); }
    });
  }

  /* ---------- nový zápis ---------- */
  let draft = null, crop = null, month = null;
  const pick = n => { const a = [...QUESTIONS]; for (let i = a.length - 1; i; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
  const cards = (box, list, fn) => box.replaceChildren(...list.map(q => el('button', { type: 'button', textContent: q, onclick: () => fn(q) })));
  function ask(q) {
    $('askLabel').textContent = q || 'Write it in a sentence';
    for (const b of $('ideas').children) b.setAttribute('aria-pressed', b.textContent === q);
    for (const [i, b] of [...$('months').children].entries()) b.setAttribute('aria-pressed', i === month);
  }
  const chooseIdea = q => { month = null; ask(q); $('titleInput').focus(); };
  $('shuffleBtn').onclick = () => cards($('ideas'), pick(3), chooseIdea);
  $('months').replaceChildren(...D.MONTHS.map((m, i) => el('button', {
    type: 'button', textContent: m.slice(0, 3), ariaLabel: m,
    onclick: () => { month = i; ask(`What went well in ${m}?`); $('titleInput').focus(); }
  })));
  let stepNo = 1;
  function step(n) {
    stepNo = n; $('composer').dataset.step = n; $('pane').scrollTop = 0;
    [1, 2, 3].forEach(i => { $('step' + i).hidden = i !== n; $('steps').children[i - 1].setAttribute('aria-pressed', i === n); });
    $('compBack').textContent = n === 1 || !draft.isNew ? 'Cancel' : 'Back';
    $('compNext').textContent = !draft.isNew ? 'Save' : n < 3 ? 'Next' : 'Choose a place';
    preview(); if (n === 3) looks.update();
  }
  [...$('steps').children].forEach((b, i) => { b.onclick = () => { if (i && !worded()) return; step(i + 1); }; });
  const worded = () => {
    if (draft.title.trim()) return true;
    if (stepNo !== 1) step(1);
    $('titleCount').textContent = 'Write a few words first.'; $('titleInput').focus(); return false;
  };
  // Nový lístek si bere další barvu z naposledy použitého setu, dokud si člověk nevybere sám.
  const dressed = () => ({ ...draft, paper: draft.paper || (draft.photo ? null : draft.hint) });
  const looks = picker([['paper', 'paper'], ['ink', 'text', 'automatic']], k => !draft ? null : k === 'paper' ? D.paperOf(dressed()) : D.hex(draft.ink), (k, v, done, no) => {
    Object.assign(draft, recolor(draft, k, v)); if (no != null) mem.set('set', no); preview();
  });
  const textSize = slider('Text size', .7, 2, () => draft?.textSize || 1, v => { draft.textSize = v; preview(); });
  $('looks').append(textSize.node, looks.node);

  function compose(entry, question) {
    crop = null; month = entry ? null : open; selected = null;
    const saved = !entry && mem.get('draft', 'sessionStorage');
    draft = entry ? { ...entry } : { id: crypto.randomUUID(), member: me.member, title: '', comment: '', date: null, photo: null, x: 0, y: 0, scale: album.entries.size < 12 ? 1.25 : album.entries.size < 26 ? 1 : .8, z: 0, hearts: [], notes: [], paper: null, ink: null, textSize: 1, ...saved };
    draft.isNew = !entry;
    if (!entry) { const c = (D.SETS[mem.get('set')] || D.SETS[0])[1]; draft.hint = c[album.entries.size % c.length][1]; }
    panel(null); fill(question); $('composer').showModal(); step(1); $('titleInput').focus();
  }
  function fill(question) {
    $('titleInput').value = draft.title; $('commentInput').value = draft.comment; $('dateInput').value = draft.date || '';
    $('compError').textContent = ''; $('photoInput').value = '';
    textSize.update(); looks.reset();
    cards($('ideas'), question ? [question, ...pick(3).filter(q => q !== question).slice(0, 2)] : pick(3), chooseIdea); ask(question); count();
  }
  const edit = id => { const e = album.entries.get(id); if (e) compose(e); };
  const count = () => { const n = $('titleInput').value.length; $('titleCount').textContent = n > 55 ? `${80 - n} characters left` : ''; };
  const stash = () => { if (draft?.isNew) mem.set('draft', { title: draft.title, comment: draft.comment, date: draft.date }, 'sessionStorage'); };
  $('titleInput').oninput = () => { draft.title = $('titleInput').value; count(); stash(); preview(); };
  $('titleInput').onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); $('compForm').requestSubmit(); } };
  $('commentInput').oninput = () => { draft.comment = $('commentInput').value; stash(); preview(); };
  $('dateInput').onchange = () => { draft.date = $('dateInput').value || null; stash(); preview(); };
  $('compBack').onclick = () => { if (stepNo === 1 || !draft.isNew) $('composer').close(); else step(stepNo - 1); };

  function preview() {
    if (!$('composer').open) return;
    const node = D.domItem({ ...dressed(), title: draft.title.trim() || 'your proud moment' }, album.members), w = parseFloat(node.style.width), h = parseFloat(node.style.height);
    const st = $('stage'), k = Math.min(1.5, (st.clientWidth - 40) / w, (st.clientHeight - 44) / h); node.style.transform = `scale(${k})`;
    $('preview').style.cssText = `width:${w * k}px;height:${h * k}px`;
    $('preview').replaceChildren(node); $('preview').classList.toggle('crop', !!crop);
    $('photoLabel').textContent = draft.photo ? 'Change photo' : 'Add a photo';
    $('photoOff').hidden = !draft.photo; $('cropRow').hidden = !crop;
    if (crop) node.querySelector('img').replaceWith(crop.canvas), Object.assign(crop.canvas.style, { left: D.PH.x + 'px', top: D.PH.y + 'px', width: D.PH.w + 'px', height: D.PH.h + 'px' });
  }
  function cropDraw() {
    const { img, canvas } = crop, cw = canvas.width, ch = canvas.height;
    const s = Math.max(cw / img.width, ch / img.height) * crop.z, w = img.width * s, h = img.height * s;
    crop.x = clamp(crop.x, cw - w, 0); crop.y = clamp(crop.y, ch - h, 0);
    const c = canvas.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cw, ch); c.drawImage(img, crop.x, crop.y, w, h);
  }
  $('photoInput').onchange = async () => {
    const f = $('photoInput').files[0]; if (!f) return;
    const url = URL.createObjectURL(f), d = draft; $('compError').textContent = '';
    try {
      const i = await D.loadImg(url), k = Math.min(1, 2000 / Math.max(i.naturalWidth, i.naturalHeight));
      const small = el('canvas', { width: Math.max(1, i.naturalWidth * k | 0), height: Math.max(1, i.naturalHeight * k | 0) });
      small.getContext('2d').drawImage(i, 0, 0, small.width, small.height);
      if (d !== draft) return;
      const canvas = el('canvas', { width: 768, height: 1024 }), s = Math.max(768 / small.width, 1024 / small.height);
      crop = { img: small, canvas, z: 1, x: (768 - small.width * s) / 2, y: (1024 - small.height * s) / 2 };
      draft.photo = 'data:,'; $('zoomInput').value = 1; cropDraw(); preview();
    } catch { $('compError').textContent = 'This photo could not be opened. Try a JPG or PNG.'; }
    URL.revokeObjectURL(url); $('photoInput').value = '';
  };
  $('photoOff').onclick = () => { draft.photo = null; crop = null; preview(); };
  $('zoomInput').oninput = () => {
    if (!crop) return;
    const z = +$('zoomInput').value, r = z / crop.z;
    crop.x = 384 - (384 - crop.x) * r; crop.y = 512 - (512 - crop.y) * r; crop.z = z; cropDraw();
  };
  let cropGrab;
  $('preview').addEventListener('pointerdown', ev => { if (crop) { cropGrab = { x: ev.clientX, y: ev.clientY, cx: crop.x, cy: crop.y }; $('preview').setPointerCapture(ev.pointerId); } });
  $('preview').addEventListener('pointermove', ev => {
    if (!cropGrab || !crop) return;
    const k = 768 / crop.canvas.getBoundingClientRect().width;
    crop.x = cropGrab.cx + (ev.clientX - cropGrab.x) * k; crop.y = cropGrab.cy + (ev.clientY - cropGrab.y) * k; cropDraw();
  });
  for (const t of ['pointerup', 'pointercancel']) $('preview').addEventListener(t, () => { cropGrab = null; });

  $('compForm').onsubmit = async ev => {
    ev.preventDefault();
    if (!worded()) return;
    if (!$('dateInput').checkValidity()) { step(2); $('compError').textContent = 'Pick a date in 2026, or leave it empty.'; return; }
    if (draft.isNew && stepNo < 3) { step(stepNo + 1); return; }
    draft.title = draft.title.trim(); draft.comment = draft.comment.trim();
    if (crop) {
      let q = .84, url; do { url = crop.canvas.toDataURL('image/jpeg', q); q -= .14; } while (url.length > 690000 && q > .2);
      draft.photo = url;
    }
    const { isNew, hint, ...e } = dressed();
    if (isNew) { $('composer').close(); startPlacing(e); return; }
    const patch = { title: e.title, comment: e.comment, date: e.date, paper: e.paper || null, ink: e.ink || null, textSize: e.textSize || 1 };
    if (crop || e.photo !== album.entries.get(e.id)?.photo) patch.photo = e.photo;
    const joined = auto.has(e.id), was = monthOf(album.entries.get(e.id));
    if (await save(e.id, patch)) {
      $('composer').close(); selected = e.id; render();
      const m = monthOf(album.entries.get(e.id));
      if (joined && m !== was && m != null) { // zápis se skupinou změnil měsíc
        if (groups[m].length === 1 && !isNeat(m) && cal()) gather(m);
        if (open != null) { selected = null; render(); toast(`Moved to ${D.MONTHS[m]}.`, `Open ${D.MONTHS[m]}`, () => { if (me) openMonth(m); }); }
      }
    }
    else $('compError').textContent = 'This was not saved. Check your connection and try again.';
  };

  /* ---------- umístění ---------- */
  function startPlacing(e) {
    const dated = e.date ? +e.date.split('-')[1] - 1 : null, on = D.setup(album.settings).calendar;
    if (open != null && dated != null && dated !== open) { open = dated; render(); }
    const all = tidy() && !on, target = open ?? (all ? 'all' : on ? dated : null);
    if (target != null) {
      const others = groups[target], b = all ? null : D.monthBox(target); e.z = topZ();
      let join = isNeat(target) || (open != null && (!others.length || others.some(o => auto.has(o.id))));
      if (!join && !others.length) { // první zápis měsíce, pokud přes něj už neleží nic jiného
        join = ![...album.entries.values()].some(o => { const q = shown(o), l = size(o); return q.x < b.x + b.w - 40 && q.x + l.w * q.scale > b.x + 40 && q.y < b.y + b.h - 40 && q.y + l.h * q.scale > b.y + 72; });
      }
      if (join) { placing = { e, join: target }; regroup(); Object.assign(e, auto.get(e.id)); }
      else if (open != null) { // ručně poskládaný měsíc: volné místo ve velikosti ostatních, případně menší
        const l = D.layout(e, album.members), rects = others.map(o => { const q = shown(o), z = size(o); return [q.x - 5, q.y - 5, q.x + z.w * q.scale + 5, q.y + z.h * q.scale + 5]; });
        const usual = others.map(o => o.scale).sort((x, y) => x - y)[others.length >> 1]; Object.assign(e, { scale: usual, x: b.x + b.w / 2 - l.w * usual / 2, y: b.y + b.h / 2 - l.h * usual / 2 });
        find: for (let s = usual; s > .06; s *= .9) for (let y = b.y + 66; y + l.h * s <= b.y + b.h - 8; y += 6) for (let x = b.x + 24; x + l.w * s <= b.x + b.w - 8; x += 6)
          if (!rects.some(r => x < r[2] && x + l.w * s > r[0] && y < r[3] && y + l.h * s > r[1])) { Object.assign(e, { x, y, scale: +s.toFixed(3) }); break find; }
        placing = { e };
      }
      if (placing) {
        selected = null; barKey = 'x'; render();
        const n = nodes.get(e.id).el.getBoundingClientRect(), r = board.getBoundingClientRect();
        if (n.left < r.left || n.right > r.right || n.top < r.top + 40 || n.bottom > r.bottom - 70) center(e, 0);
        return;
      }
    }
    const l0 = D.layout(e, album.members), w = l0.w * e.scale, h = l0.h * e.scale;
    const calendar = D.setup(album.settings).calendar, p0 = P(), box = e.date && calendar ? D.monthBox(+e.date.split('-')[1] - 1) : null;
    const mid = box ? { x: box.x + box.w / 2, y: box.y + box.h / 2 } : { x: (board.clientWidth / 2 - view.x) / view.k, y: (board.clientHeight / 2 - view.y) / view.k };
    const taken = [...album.entries.values()].map(o => { const l = D.layout(o, album.members), q = shown(o); return { x: q.x, y: q.y, w: l.w * o.scale, h: l.h * o.scale }; });
    const free = p => p.x >= p0.x + 40 && p.y >= p0.y + 30 && p.x + w <= p0.x + p0.w - 40 && p.y + h <= p0.y + p0.h - 30 && !taken.some(t => p.x < t.x + t.w + 24 && p.x + w + 24 > t.x && p.y < t.y + t.h + 24 && p.y + h + 24 > t.y);
    let best = { x: mid.x - w / 2, y: mid.y - h / 2 };
    // Nejdřív místa, kde fotky ladí s nadpisem. Každý člověk začíná jinde, aby se zápisy
    // přidané ve stejnou chvíli nepoložily na sebe.
    const spots = [[240, 90], [790, 610], [1030, 60], [1570, 90], [300, 690], [635, 100], [1180, 700], [30, 660]].map(([x, y]) => ({ x, y }));
    const from = (album.members.find(m => m.id === me.member)?.ink ?? 0) % spots.length;
    const spot = !calendar && [...spots.slice(from), ...spots.slice(0, from)].find(free);
    if (spot) best = spot;
    else search: for (let r = 0; r < 1500; r += 60) for (let a = 0; a < 16; a++) {
      const p = { x: mid.x - w / 2 + Math.cos(a * Math.PI / 8) * r, y: mid.y - h / 2 + Math.sin(a * Math.PI / 8) * r };
      if (free(p)) { best = p; break search; }
    }
    const full = !free(best); Object.assign(e, best); placing = { e: keep(e), full }; selected = null; barKey = 'x';
    render();
    const v = { x: view.x + e.x * view.k, y: view.y + e.y * view.k };
    if (view.k < .45 || v.x < 0 || v.y < 40 || v.x + w * view.k > board.clientWidth || v.y + h * view.k > board.clientHeight - 60) center(e, .5);
  }
  function back() {
    const e = placing.e; tighten(); placing = null; render();
    draft = { ...e, isNew: true }; fill();
    $('composer').showModal(); step(3);
  }
  async function confirmPlace() {
    const e = placing.e, btn = $('bar').querySelector('.primary'); btn.disabled = true;
    e.z = topZ();
    const join = placing.join, full = placing.full, moved = join != null && !isNeat(join) && groups[join].length > 1;
    if (join != null) Object.assign(e, auto.get(e.id));
    const { hearts, notes: _n, member, ...data } = e, set = join != null ? (isNeat(join) ? null : setNeat(join)) : loose ? loose.free : null;
    try { await store.batch(me.code, me.member, [...(loose?.patches || []), data], set); }
    catch (x) { btn.disabled = false; toast(say(x, 'This was not saved. Check your connection and try again.')); return; }
    if (set) album.settings = { ...album.settings, ...set }; loose = pageTrial = null;
    if (moved) toast(`${D.MONTHS[join]} is now one group on the page.`, 'Undo', () => setPage(setFree(join), true));
    else if (full) toast('The page is getting full.', 'Tidy up', tidyUp);
    album.entries.set(e.id, e); placing = null; crop = null; mem.set('draft', null, 'sessionStorage');
    render(); sync();
    const r = nodes.get(e.id).el.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2);
  }

  /* ---------- vzkazy a pozvání ---------- */
  let noteFor;
  function noteList() {
    const e = album.entries.get(noteFor);
    $('noteList').replaceChildren(...(e?.notes || []).map(n => {
      const m = album.members.find(m => m.id === n.member), li = el('li', {}, el('span', { textContent: `${m?.name}: ${n.text}` }));
      if (n.member === me.member) li.append(el('button', { type: 'button', className: 'link', textContent: 'Remove', onclick: async () => {
        const id = noteFor; await change(id, { notes: album.entries.get(id).notes.filter(x => x.id !== n.id) }, () => store.unnote(me.code, me.member, id, n.id)); noteList();
      } }));
      return li;
    }));
  }
  function notes(id) { noteFor = id; $('noteInput').value = ''; noteList(); $('notes').showModal(); $('noteInput').focus(); }
  $('noteForm').onsubmit = async ev => {
    ev.preventDefault();
    const text = $('noteInput').value.trim(), id = noteFor; if (!text) { $('noteInput').focus(); return; }
    if (await change(id, null, () => store.note(me.code, me.member, id, text))) $('notes').close();
  };

  /* ---------- dokončení a výsledek ---------- */
  const amount = () => { const n = album.entries.size; return n === 1 ? '1 achievement' : `${n} achievements`; };
  $('doneBtn').onclick = () => {
    if (album.finished) { result(); return; }
    $('finText').textContent = `You have ${amount()} on the page. You can still come back and change it later.`;
    $('finTop').hidden = album.entries.size < 2; topLists();
    $('finish').showModal();
  };
  $('finYes').onclick = async () => {
    $('finYes').disabled = true;
    try { await store.finish(me.code, me.member, true); album.finished = true; $('finish').close(); result(); }
    catch (e) { $('finish').close(); toast(say(e, 'That did not work. Try again.')); }
    $('finYes').disabled = false;
  };
  let art = null, artUrl, turn = 0, only = 'all', friends = false;
  // Co má být ve výsledku: celé album, nebo jen moje zápisy (se srdíčky a vzkazy od ostatních, nebo bez nich)
  function chosen() {
    const all = [...album.entries.values()].map(shown), mine = m => m === me.member;
    if (only === 'all') return { entries: all, members: crew, names: album.members };
    const self = album.members.filter(m => mine(m.id)), own = all.filter(e => mine(e.member));
    return friends ? { entries: own, members: crew.map(m => mine(m.id) ? m : { ...m, top: [] }), names: self }
      : { entries: own.map(e => ({ ...e, hearts: e.hearts.filter(mine), notes: e.notes.filter(n => mine(n.member)) })), members: crew.filter(m => mine(m.id)), names: self };
  }
  // Výsledek se nejdřív poskládá stejně jako na ploše, takže je vidět hned a i tam, kde se obrázek nepovede.
  function liveResult({ entries, members, names }) {
    const p = P(), pad = 70, w = p.w + pad * 2, h = p.h + pad * 2, box = $('resultLive'), c = el('canvas', { width: p.w, height: p.h }), x = c.getContext('2d');
    x.translate(-p.x, -p.y); D.drawPaper(x, pageSet(), names);
    const sheet = el('div', {}, c); Object.assign(sheet.style, { width: w + 'px', height: h + 'px' }); Object.assign(c.style, { left: pad + 'px', top: pad + 'px' });
    for (const e of [...entries].sort((a, b) => a.z - b.z)) {
      const n = D.domItem(e, members); n.style.transform = `translate(${e.x - p.x + pad}px,${e.y - p.y + pad}px) scale(${e.scale})`; sheet.append(n);
    }
    box.style.background = D.setup(album.settings).page; box.style.aspectRatio = `${w} / ${h}`; box.dataset.w = w; $('resultView').dataset.ar = w / h; box.replaceChildren(sheet); box.hidden = false; $('resultImg').hidden = true; fitLive();
  }
  // Celý výsledek se vejde do okna hned pod nadpis, kliknutím se zvětší na celou šířku.
  function fitLive() {
    const view = $('resultView'), live = $('resultLive'), page = $('result'); if (page.hidden) return;
    const free = page.clientHeight - (view.getBoundingClientRect().top + page.scrollTop - page.getBoundingClientRect().top) - 24, full = Math.min(1400, $('resultHead').clientWidth);
    view.style.width = (view.classList.contains('big') ? full : Math.min(full, Math.max(full * .55, free * view.dataset.ar))) + 'px';
    if (live.firstChild) live.firstChild.style.transform = `scale(${live.clientWidth / live.dataset.w})`;
  }
  const watch = new ResizeObserver(fitLive); for (const id of ['result', 'resultHead', 'resultLive']) watch.observe($(id));
  $('resultView').onclick = () => { $('resultView').classList.toggle('big'); fitLive(); };

  async function result() {
    await topQueue; panel(null); if (open != null) { open = null; selected = null; render(); fit(); } render(); show('result'); $('result').scrollTop = 0; $('toast').replaceChildren();
    const mine = [...album.entries.values()].filter(e => e.member === me.member).length;
    $('resultWho').hidden = !mine || mine === album.entries.size; only = 'all'; friends = false; $('resultView').classList.remove('big');
    drawResult(); party();
  }
  async function drawResult() {
    const now = ++turn, pick = chosen(), n = pick.entries.length, names = pick.names.map(m => m.name), last = names.pop();
    $('resultError').textContent = '';
    for (const b of $('resultWho').querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.who === only);
    $('friendsRow').hidden = only === 'all' || ![...album.entries.values()].some(e => e.member === me.member && [...e.hearts, ...e.notes.map(x => x.member)].some(m => m !== me.member));
    $('friendsBox').checked = friends;
    $('resultText').textContent = `${n === 1 ? '1 achievement' : n + ' achievements'} from 2026 by ${names.length ? names.join(', ') + ' and ' : ''}${last}. It is saved only in this browser, so download it to keep it.`;
    const lists = pick.names.map(m => [m, (m.top || []).map(id => album.entries.get(id)).filter(e => e && pick.entries.some(x => x.id === e.id))]).filter(x => x[1].length);
    $('resultTop').replaceChildren(...lists.map(([m, top]) => el('section', {}, el('h2', { textContent: pick.names.length > 1 ? `what mattered most to ${m.name}` : 'what mattered most' }),
      el('ol', {}, ...top.map(e => el('li', { textContent: e.title }))))));
    // Měsíc, kde jsou lístky na celé stránce malé, dostane v PDF ještě vlastní stránku
    const full = groups.map((g, m) => [m, g.filter(e => pick.entries.some(x => x.id === e.id)).map(e => pick.entries.find(x => x.id === e.id))]).filter(([m, g]) => !(tidy() && !cal()) && isNeat(m) && g.length > 3);
    $('resultMonths').textContent = full.length ? `In the PDF, ${full.length === 1 ? D.MONTHS[full[0][0]] + ' also gets a page of its own' : full.length + ' full months also get a page each'}.` : '';
    art = null; $('pdfBtn').disabled = $('pngBtn').disabled = true;
    liveResult(pick);
    try {
      const made = await D.drawAlbum(pick.entries, pick.members, pageSet(), pick.names), blob = await new Promise(r => made.toBlob(r, 'image/jpeg', .92));
      if (now !== turn) return;
      if (!blob) throw new Error('no image');
      art = made; art.blob = blob; art.pages = [art]; $('pngBtn').disabled = false;
      const img = $('resultImg'); URL.revokeObjectURL(artUrl); artUrl = URL.createObjectURL(blob);
      img.onload = () => { if (now === turn) { img.hidden = false; $('resultLive').hidden = true; $('resultLive').replaceChildren(); } };
      img.src = artUrl;
      for (const [m, list] of full) { const page = await D.drawMonth(m, list, pick.members, album.settings); if (now !== turn || !album) return; made.pages.push(page); }
      $('pdfBtn').disabled = false;
    } catch { if (now === turn) $('resultError').textContent = 'You can see the album, but the file for download could not be created. Try again on a computer.'; }
  }
  $('resultWho').onclick = ev => { const b = ev.target.closest('button'); if (b && b.dataset.who !== only) { only = b.dataset.who; drawResult(); } };
  $('friendsBox').onchange = () => { friends = $('friendsBox').checked; drawResult(); };
  const download = window.albumDownload || ((blob, name) => {
    const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  });
  const exportAs = async (make, ext) => {
    const err = $('resultError'); err.textContent = '';
    try { await download(await make(), `achievements-album-2026${only === 'all' ? '' : '-mine'}.${ext}`); }
    catch (e) {
      err.textContent = e?.code === 'declined' ? '' : e?.code === 'unavailable' ? 'This window cannot save files. Open the album in your web browser and try again.' : 'The file was not saved. Try again.';
    }
  };
  $('pdfBtn').onclick = () => exportAs(() => D.pdf(art.pages), 'pdf');
  $('pngBtn').onclick = () => exportAs(() => art.blob, 'jpg');
  $('backBtn').onclick = async () => {
    stopParty(); show('album'); look();
    if (album.finished) { try { await store.finish(me.code, me.member, false); album.finished = false; } catch { /* zkusí se příště */ } }
    render(); sync();
  };

  /* ---------- oslava ---------- */
  /* Prskavka. Po dokončení alba se na chvíli setmí a uprostřed hoří jedna velká (bílý střed, dlouhé čáry, hvězdičky na koncích),
     pak se rozední a je vidět album. Po umístění zápisu jen malá zlatá na světlé stránce. */
  const pc = $('party'), px = pc.getContext('2d'); let bits = [], sticks = [], raf = 0, clock = 0;
  const GOLD = ['#e3b21c', '#f0c530', '#cf9412', '#e9a23b', '#f6d94c'], FIRE = ['#ffb765', '#ffd08a', '#ff9f45', '#ffe2ae'], some = a => a[Math.random() * a.length | 0];
  const tipOf = s => { const l = s.len * (1 - .2 * (1 - s.life / s.full)); return [s.x + Math.sin(s.lean) * l, s.y - Math.cos(s.lean) * l]; };
  const dark = s => Math.max(0, Math.min(1, (s.full - s.life) / 12, s.life / 55)); // jak moc je zrovna tma
  function star(x, y, r, lit, c) {
    const n = lit ? 7 + (Math.random() * 8 | 0) : 4 + (Math.random() * 4 | 0), a = Math.random() * 7;
    bits.push({ star: true, x, y, r, lit, c, rays: Array.from({ length: n }, (_, i) => [a + (i + Math.random() * (lit ? .8 : .1)) * Math.PI * 2 / n, lit ? .3 + Math.random() ** 1.5 * .9 : 1]), life: 13, full: 13 });
  }
  function spark(x, y, size, lit) {
    const t = Math.random() * Math.PI * 2, far = lit && Math.random() < .13, reach = size * (far ? .8 + Math.random() * .9 : lit ? .2 + Math.random() ** 2 * .65 : .35 + Math.random() ** 1.6 * .75);
    const life = far ? 16 + Math.random() * 12 : 9 + Math.random() * 13;
    bits.push({ x, y, x0: x, y0: y, vx: Math.cos(t) * reach / life, vy: Math.sin(t) * reach / life, w: far ? 1.6 + Math.random() * 1.4 : 1 + Math.random() * .9, c: some(lit ? FIRE : GOLD), life, full: life, size, lit, far, fork: Math.random() < (far ? .6 : .5) });
  }
  function move() {
    for (const s of sticks) {
      s.life--; const [x, y] = tipOf(s), power = Math.min(1, (s.full - s.life) / 16, s.life / (s.lit ? 70 : 40));
      for (let n = s.rate * power; n > 0; n--) if (Math.random() < n) spark(x, y, s.size * (.45 + .55 * power), s.lit);
    }
    for (const b of [...bits]) {
      b.life--;
      if (b.star) { b.y += .25; continue; }
      b.vy += b.far ? .09 : .035; b.x += b.vx; b.y += b.vy;
      if (b.life <= 0 && b.fork) star(b.x, b.y, b.size * (b.far ? .1 + Math.random() * .16 : .045 + Math.random() * .06), b.lit, b.c);
    }
    bits = bits.filter(b => b.life > 0); sticks = sticks.filter(s => s.life > 0);
    pc.classList.toggle('night', sticks.some(s => s.lit && s.life > 30));
  }
  function halo(x, y, r, stops) { const g = px.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([at, c]) => g.addColorStop(at, c)); px.fillStyle = g; px.beginPath(); px.arc(x, y, r, 0, 7); px.fill(); }
  // Ve tmě má každá čára teplý okraj a bílý střed
  function line(b, alpha, width) {
    if (b.lit) { px.globalAlpha = alpha * .4; px.strokeStyle = b.c; px.lineWidth = width * 2.6; px.stroke(); px.globalAlpha = alpha; px.strokeStyle = '#fff8e6'; } else { px.globalAlpha = alpha; px.strokeStyle = b.c; }
    px.lineWidth = width; px.stroke();
  }
  function tick(now) {
    for (let due = clock ? Math.min(6, Math.round((now - clock) / 16.7)) : 1; due > 0; due--) { move(); clock = now; } // stejně rychle na každém displeji
    const r = Math.min(devicePixelRatio || 1, 2), w = innerWidth, h = innerHeight;
    if (pc.width !== Math.round(w * r) || pc.height !== Math.round(h * r)) { pc.width = Math.round(w * r); pc.height = Math.round(h * r); }
    px.setTransform(r, 0, 0, r, 0, 0); px.globalCompositeOperation = 'source-over'; px.clearRect(0, 0, w, h); px.lineCap = 'round';
    let lit = 0;
    for (const s of sticks) {
      const [x, y] = tipOf(s), fade = Math.min(1, s.life / 30), beat = .94 + Math.random() * .12;
      if (s.lit) {
        lit = dark(s); px.globalAlpha = lit; px.fillStyle = '#0d0a09'; px.fillRect(0, 0, w, h);
        halo(x, y, s.size * 1.9 * beat, [[0, '#6b5636'], [.35, '#3a2e2066'], [1, '#0d0a0900']]);
        const metal = px.createLinearGradient(x, y, s.x, s.y); metal.addColorStop(0, '#ffe9c0'); metal.addColorStop(.35, '#c2a884'); metal.addColorStop(1, '#7d6b58');
        px.strokeStyle = metal; px.lineWidth = 3.2; px.beginPath(); px.moveTo(s.x, s.y); px.lineTo(x, y); px.stroke();
        px.globalAlpha = Math.min(lit, s.life / 60); halo(x, y, s.size * .5 * beat, [[0, '#ffffff'], [.34, '#fffdf4'], [.5, '#ffeec0aa'], [1, '#ffc86a00']]);
      } else { px.globalAlpha = fade; halo(x, y, s.size * .3 * beat, [[0, '#fffbe0'], [.16, '#ffe773'], [.45, '#f6cf4055'], [1, '#f6cf4000']]); }
    }
    for (const b of bits) {
      const left = b.life / b.full; px.globalCompositeOperation = b.lit ? 'lighter' : 'source-over'; px.beginPath();
      if (b.star) {
        const r2 = b.r * (1.25 - .5 * left), a = Math.min(1, left * 1.8) * (b.lit ? lit : 1);
        for (const [t, l] of b.rays) { const from = b.lit ? 0 : r2 * .2; px.moveTo(b.x + Math.cos(t) * from, b.y + Math.sin(t) * from); px.lineTo(b.x + Math.cos(t) * r2 * l, b.y + Math.sin(t) * r2 * l); }
        line(b, a, b.lit ? .9 : 1.1);
        if (b.lit) { px.globalAlpha = a; halo(b.x, b.y, b.r * .3, [[0, '#ffffff'], [.4, '#ffedc8aa'], [1, '#ffc86a00']]); }
      } else {
        const tail = Math.max(0, (b.far ? .82 : .75) - left * (b.far ? .55 : 1)); // čára se za jiskrou postupně zkracuje
        px.moveTo(b.x0 + (b.x - b.x0) * tail, b.y0 + (b.y - b.y0) * tail); px.lineTo(b.x, b.y);
        line(b, Math.min(1, .35 + left) * (b.lit ? lit : 1), b.w);
      }
    }
    px.globalAlpha = 1;
    if (bits.length || sticks.length) raf = requestAnimationFrame(tick); else { px.clearRect(0, 0, w, h); raf = clock = 0; }
  }
  const light = s => { sticks.push({ lean: 0, len: 0, rate: 5, ...s, full: s.life }); if (!raf) raf = requestAnimationFrame(tick); };
  function burst(x, y) { if (!calm.matches) light({ x, y, size: 95, life: 48 }); }
  function party() {
    if (calm.matches) return;
    const w = innerWidth, h = innerHeight; stopParty();
    light({ lit: true, x: w * .47, y: h + 8, lean: .06, len: h * .6, size: Math.min(w * .5, h * .42, 400), rate: 15, life: 330 });
  }
  function stopParty() { bits = []; sticks = []; pc.classList.remove('night'); }
  // Kliknutím nebo klávesou se tma přeskočí
  const skip = () => { for (const s of sticks) if (s.lit) s.life = Math.min(s.life, 45); };
  pc.addEventListener('pointerdown', skip); addEventListener('keydown', skip);

  welcome();
}
