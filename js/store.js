// Ukládání alba: jen v tomto prohlížeči (IndexedDB).
{
  const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  const err = c => Object.assign(new Error(c), { code: c });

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
    async function add(a) {
      const db = await open();
      if (!db) { mem.set(a.code, a); return; }
      await new Promise((res, rej) => {
        const tx = db.transaction('albums', 'readwrite'); tx.objectStore('albums').add(a);
        tx.oncomplete = res; tx.onabort = tx.onerror = () => rej(tx.error || err('SAVE_FAILED'));
      });
    }
    const entry = (a, id) => a.entries.find(e => e.id === id);
    const touch = (a, id, fn) => { const e = entry(a, id); if (e) { fn(e); e.rev = a.rev; } };

    return {
      every: 4000,
      get volatile() { return volatile; },
      onChange: fn => channel?.addEventListener('message', e => fn(e.data)),
      async create(name) {
        const member = crypto.randomUUID();
        const a = { code: newCode(), rev: 1, finished: false, members: [{ id: member, name: name.trim(), ink: 0 }], entries: [] };
        await add(a);
        return { code: a.code, member };
      },
      async sync(code, since) {
        let a = await read(code);
        if (!a) {
          a = await bringHome(code); if (!a) throw err('ALBUM_NOT_FOUND');
          await add(a).catch(async e => { if (!await read(code)) throw e; }); // jiné okno mohlo být rychlejší
        }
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

  /* Dočasné: alba založená, dokud appka používala společnou databázi, si prohlížeč stáhne k sobě.
     Až bude databáze zrušená, smaž tuhle funkci i js/config.js. */
  async function bringHome(code) {
    const c = window.ALBUM_CONFIG || {};
    if (!c.oldUrl) return null;
    const r = await fetch(c.oldUrl + '/rest/v1/rpc/album_sync', {
      method: 'POST', headers: { apikey: c.oldKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_code: code, p_since: 0 })
    });
    if (!r.ok) { const e = await r.json().catch(() => ({})); if (e.message === 'ALBUM_NOT_FOUND') return null; throw err('OFFLINE'); }
    const a = await r.json();
    return { code, rev: a.rev, finished: a.finished, settings: a.settings, members: a.members, entries: a.entries.filter(e => !e.deleted).map(e => ({ ...e, rev: a.rev })) };
  }

  window.store = localStore();
}
