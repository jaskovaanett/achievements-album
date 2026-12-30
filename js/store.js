// Ukládání alba. Dvě verze se stejnými funkcemi:
//   localStore  - jen v tomto prohlížeči (IndexedDB)
//   cloudStore  - společná databáze v Supabase
{
  const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  const err = c => Object.assign(new Error(c), { code: c });
  const same = (a, b) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

  const newCode = () => {
    let out = '';
    while (out.length < 12) {
      const b = crypto.getRandomValues(new Uint8Array(1))[0];
      if (b < 248) out += ABC[b % 31];
    }
    return out;
  };

  function localStore() {
    const mem = new Map(); // náhrada, když prohlížeč úložiště nepovolí
    let dbp, volatile = false;
    const open = () => dbp ||= new Promise(res => {
      try {
        const q = indexedDB.open('achievements-album', 1);
        q.onupgradeneeded = () => q.result.createObjectStore('albums', { keyPath: 'code' });
        q.onsuccess = () => res(q.result);
        q.onerror = q.onblocked = () => { volatile = true; res(null); };
      } catch { volatile = true; res(null); }
    });
    const channel = 'BroadcastChannel' in window ? new BroadcastChannel('achievements-album') : null;

    // Čtení i zápis v jedné transakci, takže se dvě okna navzájem nepřepíšou.
    async function change(code, fn) {
      const db = await open();
      const run = a => {
        if (!a) throw err('ALBUM_NOT_FOUND');
        a.rev++;
        return fn(a);
      };
      if (!db) { const r = run(mem.get(code)); return r; }
      return new Promise((res, rej) => {
        const tx = db.transaction('albums', 'readwrite'), os = tx.objectStore('albums');
        let out, fail;
        const q = os.get(code);
        q.onsuccess = () => {
          try { out = run(q.result); os.put(q.result); } catch (e) { fail = e; tx.abort(); }
        };
        tx.oncomplete = () => { channel?.postMessage(code); res(out); };
        tx.onabort = tx.onerror = () => rej(fail || tx.error || err('SAVE_FAILED'));
      });
    }
    async function read(code) {
      const db = await open();
      if (!db) return mem.get(code);
      return new Promise((res, rej) => {
        const q = db.transaction('albums').objectStore('albums').get(code);
        q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
      });
    }
    const entry = (a, id) => a.entries.find(e => e.id === id);
    const touch = (a, id, fn) => { const e = entry(a, id); if (e) { fn(e); e.rev = a.rev; } };

    return {
      mode: 'local', every: 4000,
      get volatile() { return volatile; },
      onChange: fn => channel?.addEventListener('message', e => fn(e.data)),
      async create(name) {
        const db = await open(), member = crypto.randomUUID();
        const a = { code: newCode(), rev: 1, finished: false, members: [{ id: member, name: name.trim(), ink: 0 }], entries: [] };
        if (!db) mem.set(a.code, a);
        else await new Promise((res, rej) => {
          const tx = db.transaction('albums', 'readwrite'); tx.objectStore('albums').add(a);
          tx.oncomplete = res; tx.onabort = tx.onerror = () => rej(tx.error);
        });
        return { code: a.code, member };
      },
      join: (code, name) => change(code, a => {
        let m = a.members.find(m => same(m.name, name));
        if (!m) {
          if (a.members.length >= 12) throw err('ALBUM_FULL');
          a.members.push(m = { id: crypto.randomUUID(), name: name.trim(), ink: a.members.length });
        }
        return { code, member: m.id };
      }),
      async sync(code, since) {
        const a = await read(code);
        if (!a) throw err('ALBUM_NOT_FOUND');
        if (a.rev <= since) return null;
        return { rev: a.rev, finished: a.finished, settings: a.settings || {}, members: a.members,
          entries: a.entries.filter(e => e.rev > since).map(e => e.deleted ? { id: e.id, deleted: true } : structuredClone(e)) };
      },
      save: (code, member, d) => change(code, a => {
        const e = entry(a, d.id);
        if (e) Object.assign(e, d, { rev: a.rev });
        else a.entries.push({ photo: null, hearts: [], notes: [], ...d, member, rev: a.rev });
      }),
      remove: (code, member, id, deleted) => change(code, a => touch(a, id, e => { e.deleted = deleted; })),
      heart: (code, member, id) => change(code, a => touch(a, id, e => {
        e.hearts = e.hearts.includes(member) ? e.hearts.filter(h => h !== member) : [...e.hearts, member];
      })),
      note: (code, member, id, text) => change(code, a => touch(a, id, e => {
        if (e.notes.length < 20) e.notes.push({ id: crypto.randomUUID(), member, text: text.trim() });
      })),
      unnote: (code, member, id, note) => change(code, a => touch(a, id, e => {
        e.notes = e.notes.filter(n => !(n.id === note && n.member === member));
      })),
      finish: (code, member, finished) => change(code, a => { a.finished = finished; }),
      settings: (code, member, patch) => change(code, a => { a.settings = { ...a.settings, ...patch }; }),
      top: (code, member, ids) => change(code, a => { a.members.find(m => m.id === member).top = ids; })
    };
  }

  function cloudStore(url, key) {
    const base = url.replace(/\/+$/, '') + '/rest/v1/rpc/album_';
    const rpc = async (fn, body) => {
      const r = await fetch(base + fn, {
        method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      if (!r.ok) {
        const e = await r.json().catch(() => ({}));
        throw err(e.message || 'SAVE_FAILED');
      }
      return r.status === 204 ? null : r.json();
    };
    return {
      mode: 'cloud', every: 4000, volatile: false, onChange() {},
      create: n => rpc('create', { p_name: n }),
      join: (c, n) => rpc('join', { p_code: c, p_name: n }),
      sync: (c, since) => rpc('sync', { p_code: c, p_since: since }),
      save: (c, m, e) => rpc('save', { p_code: c, p_member: m, p_entry: e }),
      remove: (c, m, id, d) => rpc('remove', { p_code: c, p_member: m, p_id: id, p_deleted: d }),
      heart: (c, m, id) => rpc('heart', { p_code: c, p_member: m, p_id: id }),
      note: (c, m, id, t) => rpc('note', { p_code: c, p_member: m, p_id: id, p_text: t }),
      unnote: (c, m, id, n) => rpc('unnote', { p_code: c, p_member: m, p_id: id, p_note: n }),
      finish: (c, m, f) => rpc('finish', { p_code: c, p_member: m, p_finished: f }),
      settings: (c, m, s) => rpc('settings', { p_code: c, p_member: m, p_settings: s }),
      top: (c, m, ids) => rpc('top', { p_code: c, p_member: m, p_top: ids })
    };
  }

  const cfg = window.ALBUM_CONFIG || {};
  window.store = cfg.supabaseUrl && cfg.supabaseKey ? cloudStore(cfg.supabaseUrl, cfg.supabaseKey) : localStore();
}
