// الوضع المحلي (local-first): نفس طبقة البيانات/الـ API (core/api.js) بتشتغل جوّه المتصفح على SQLite (sql.js)،
// والداتا محفوظة على الجهاز (IndexedDB) والملفات في Cache Storage. مفيش سيرفر مطلوب.
(function () {
  const U = window.TMUtil; let core = null, sdb = null, saveT = null, savedAt = 0;
  const BASE = new URL('.', document.baseURI).href;
  // ---- IndexedDB بسيط ----
  const idb = () => new Promise((ok, no) => { const r = indexedDB.open('tm-local', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const idbGet = async (k) => { const d = await idb(); return new Promise((ok, no) => { const r = d.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
  const idbPut = async (k, v) => { const d = await idb(); return new Promise((ok, no) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => ok(); t.onerror = () => no(t.error); }); };
  const norm = (a) => a.map(x => x === undefined ? null : typeof x === 'boolean' ? +x : x);
  function adapter() {
    const rows = (sql, a) => { const st = sdb.prepare(sql); try { st.bind(norm(a)); const out = []; while (st.step()) out.push(st.getAsObject()); return out; } finally { st.free(); } };
    return { exec: (s) => { sdb.exec(s); }, prepare: (sql) => ({ all: (...a) => rows(sql, a), get: (...a) => rows(sql, a)[0], run: (...a) => { sdb.run(sql, norm(a)); return {}; } }) };
  }
  async function save() { clearTimeout(saveT); saveT = null; try { await idbPut('db', sdb.export()); savedAt = Date.now(); } catch (e) { console.warn('save failed', e); } }
  const scheduleSave = () => { if (!saveT) saveT = setTimeout(save, 400); };
  const FILES = 'tm-files', fkey = (n) => location.origin + '/__files/' + n;
  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', pdf: 'application/pdf', json: 'application/json' };
  const files = {
    async write(name, bytes) { const ext = name.split('.').pop().toLowerCase(); const c = await caches.open(FILES); await c.put(fkey(name), new Response(bytes, { headers: { 'Content-Type': MIME[ext] || 'application/octet-stream' } })); },
    async read(name) { const c = await caches.open(FILES); let r = await c.match(fkey(name)); if (!r) { r = await fetch(BASE + 'seed/files/' + name).catch(() => null); if (!r || !r.ok) return null; } return new Uint8Array(await r.arrayBuffer()); },
    async exists(name) { const c = await caches.open(FILES); if (await c.match(fkey(name))) return true; const r = await fetch(BASE + 'seed/files/' + name, { method: 'HEAD' }).catch(() => null); return !!(r && r.ok); }
  };
  const rb = (n) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; };
  const uuid = () => crypto.randomUUID ? crypto.randomUUID() : (() => { const b = rb(16); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; const h = U.hex(b); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; })();
  async function initLocal() {
    const meta = await (await fetch(BASE + 'seed/meta.json')).json();
    const SQL = await window.initSqlJs({ locateFile: (f) => BASE + 'vendor/' + f });
    let bytes = await idbGet('db'), fresh = false; if (!bytes) { fresh = true; bytes = new Uint8Array(await (await fetch(BASE + 'seed/seed.db')).arrayBuffer()); }
    sdb = new SQL.Database(bytes); const schema = await (await fetch(BASE + 'seed/schema.sql')).text(); sdb.exec(schema);
    let dev = localStorage.getItem('tm_device'); if (!dev) { dev = 'phone-' + U.hex(rb(3)); localStorage.setItem('tm_device', dev); }
    const P = { db: adapter(), DEVICE: dev, VERSION: meta.version, uuid, rand: (n) => U.hex(rb(n)), randBytes: rb, sha: { pbkdf: U.pbkdf, hmac: U.hmac, sha256: U.sha256 }, b64u: U.b64u, toB64: U.toB64, fromB64: U.fromB64, QRCode: window.QRCode, publicBase: (req) => req.base.replace(/\/$/, ''), files, Page: window.TMPage, U, Publish: window.TMPublish, publishDelay: 8000 };
    core = window.createCore(P);
    // نسخ احتياطي محلي (Cache Storage) — آخر 14
    const R = (m, p, fn, o = {}) => core.routes.push({ m, parts: p.split('/').filter(Boolean), fn, pub: !!o.pub, admin: !!o.admin, raw: !!o.raw });
    // نسخة من غير التوكن: ملف النسخة الاحتياطية بيتحمّل وبيتشال من الجهاز، فمش لازم يشيل سر
    const cleanExport = () => { const cp = new SQL.Database(sdb.export()); try { cp.run("UPDATE app_settings SET value='' WHERE key='gh_token'"); cp.run('VACUUM'); return cp.export(); } finally { cp.close(); } };
    const send = (res, c, o) => { res.writeHead(c, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); };
    R('POST', '/api/backup/now', async (c) => { await save(); const n = `backup-${new Date().toISOString().replace(/[:.]/g, '-')}.db`; const ca = await caches.open('tm-backups'); await ca.put(location.origin + '/__bk/' + n, new Response(cleanExport())); const ks = (await ca.keys()).map(k => k.url).sort(); while (ks.length > 14) await ca.delete(ks.shift()); send(c.res, 200, { file: n }); }, { admin: true });
    R('GET', '/api/backup/list', async (c) => { const ca = await caches.open('tm-backups'); const out = []; for (const k of await ca.keys()) { const r = await ca.match(k); out.push({ name: k.url.split('/').pop(), size: +(r.headers.get('content-length') || (await r.clone().arrayBuffer()).byteLength) }); } send(c.res, 200, out.sort((a, b) => b.name.localeCompare(a.name))); }, { admin: true });
    R('GET', '/api/backup/download/:name', async (c, n) => { const ca = await caches.open('tm-backups'); const r = await ca.match(location.origin + '/__bk/' + n); if (!r) return send(c.res, 404, { error: 'مش موجود' }); c.res.writeHead(200, { 'Content-Type': 'application/octet-stream' }); c.res.end(new Uint8Array(await r.arrayBuffer())); }, { admin: true });
    if (fresh) await save();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); }); addEventListener('pagehide', () => { save(); });
    addEventListener('online', () => { try { core.publisher && core.publisher.kick(1500); } catch {} });
    setTimeout(() => { try { core.publisher && core.publisher.kick(500); } catch {} }, 3000); setInterval(() => { try { core.publisher && core.publisher.kick(500); } catch {} }, 10 * 6e4);
    window.TM_LOCAL = { version: meta.version, device: dev, save, core };
  }
  async function localFetch(url, opt = {}) {
    const u = new URL(url, 'http://x'); const headers = {}; for (const [k, v] of Object.entries(opt.headers || {})) headers[k.toLowerCase()] = v;
    const body = opt.body;
    const req = { method: (opt.method || 'GET').toUpperCase(), url: u.pathname + u.search, headers, ip: 'local', base: location.origin + location.pathname.replace(/[^/]*$/, ''),
      json: async () => { if (typeof body === 'string') return body ? JSON.parse(body) : {}; if (body instanceof Blob) return JSON.parse(await body.text() || '{}'); return {}; },
      bytes: async () => body instanceof Blob ? new Uint8Array(await body.arrayBuffer()) : body instanceof Uint8Array ? body : U.utf8(String(body || '')) };
    let code = 200, hdr = {}, out = ''; const res = { headersSent: false, writeHead(c, h) { code = c; hdr = h || {}; }, end(b) { out = b === undefined ? '' : b; this.headersSent = true; } };
    await core.handle(req, res); if (req.method !== 'GET') scheduleSave();
    return new Response(out, { status: code, headers: hdr });
  }
  window.initLocal = initLocal; window.localFetch = localFetch;
})();
