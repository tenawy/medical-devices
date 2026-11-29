// Medical Devices System — الطبقة المحلية (Data/API layer). بتشتغل زي ما هي على السيرفر (Node) وجوّه المتصفح (local-first).
// مفيش فيها أي اعتماد على Node أو المتصفح: كل حاجة بتيجي من P (قاعدة البيانات، الملفات، التشفير، QR).
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory; else root.createCore = factory; })(typeof self !== 'undefined' ? self : this, function createCore(P) {
const { db, DEVICE, VERSION } = P;
const now = () => new Date().toISOString();
const uid = () => P.uuid();
const q = (sql, ...a) => db.prepare(sql).all(...a);
const q1 = (sql, ...a) => db.prepare(sql).get(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
const num = (x) => Number(x) || 0;
// ---------- أدوات ----------
const TABLES = new Set(q("SELECT name FROM sqlite_master WHERE type='table'").map(r => r.name));
const colsOf = {}; for (const t of TABLES) colsOf[t] = q(`PRAGMA table_info(${t})`).map(c => c.name);
const NO_GENERIC = new Set(['device_events', 'device_pages', 'publish_state', 'users', 'sessions', 'sync_log', 'sync_conflicts', 'activity_log', 'company_profile', 'app_settings', 'user_preferences', 'stock']);
const SYNC_TABLES = ['centers','branches','contacts','device_categories','devices','attachments','supply_categories','supplies','spare_parts','stock_moves','visit_statuses','employees','visits','visit_items','visit_reassignments','maintenances','maintenance_parts','sold_devices','device_events','device_pages','documents','payments','installments','expenses','quotations','followups'];
function log(user, action, entity, ref) { try { run('INSERT INTO activity_log VALUES (?,?,?,?,?,?)', uid(), user?.name || '-', action, entity, ref || null, now()); } catch {} }
const readBody = (req) => req.json();
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const fail = (res, code, msg) => send(res, code, { error: msg });
function pick(table, o) { const out = {}; for (const c of colsOf[table]) if (o[c] !== undefined) out[c] = (typeof o[c] === 'object' && o[c] !== null) ? JSON.stringify(o[c]) : o[c]; return out; }
function insert(table, o) { const r = pick(table, o); if (colsOf[table].includes('uuid') && !r.uuid) r.uuid = uid(); if (colsOf[table].includes('updated_at')) r.updated_at = now(); if (colsOf[table].includes('origin_device')) r.origin_device = DEVICE; const k = Object.keys(r); run(`INSERT INTO ${table} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`, ...k.map(c => r[c])); return r; }
function update(table, id, o) { const r = pick(table, o); delete r.uuid; if (colsOf[table].includes('updated_at')) r.updated_at = now(); if (colsOf[table].includes('origin_device')) r.origin_device = DEVICE; const k = Object.keys(r); if (!k.length) return; run(`UPDATE ${table} SET ${k.map(c => c + '=?').join(',')} WHERE uuid=?`, ...k.map(c => r[c]), id); }
const tx = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
function stockAdd(kind, item, delta, reason, ref) {
  if (!item) return;
  run('INSERT INTO stock (item_kind,item_uuid,qty) VALUES (?,?,0) ON CONFLICT DO NOTHING', kind, item);
  run('UPDATE stock SET qty=qty+? WHERE item_kind=? AND item_uuid=?', delta, kind, item);
  insert('stock_moves', { item_kind: kind, item_uuid: item, delta, reason, ref_uuid: ref, at: now() });
}
const stockQty = (k, i) => num(q1('SELECT qty FROM stock WHERE item_kind=? AND item_uuid=?', k, i)?.qty);
const qrCode = () => { const A = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; let s = ''; const b = P.randBytes(12); for (const x of b) s += A[x % A.length]; return s; };
function makeQR(kind, owner) {
  const ex = q1('SELECT * FROM qr_codes WHERE owner_kind=? AND owner_uuid=? AND active=1', kind, owner); if (ex) return ex;
  for (let i = 0; i < 10; i++) { const code = qrCode(); try { const r = { uuid: uid(), code, owner_kind: kind, owner_uuid: owner, active: 1, created_at: now() }; run('INSERT INTO qr_codes VALUES (?,?,?,?,?,?)', r.uuid, r.code, r.owner_kind, r.owner_uuid, r.active, r.created_at); return r; } catch (e) { if (!/UNIQUE/.test(e.message)) throw e; } }
  throw new Error('qr');
}
const nextDocNumber = () => { const y = new Date().getFullYear(); const n = num(q1("SELECT COUNT(*) c FROM documents WHERE number LIKE ?", `T-${y}-%`).c) + 1; return `T-${y}-${String(n).padStart(4, '0')}`; };
const setting = (k, d) => q1('SELECT value FROM app_settings WHERE key=?', k)?.value ?? d;

// ---------- سجل الجهاز (للإضافة فقط) + النشر ----------
const Page = P.Page, U = P.U;
const publisher = P.Publish ? P.Publish.createPublisher({ q, q1, run, now, setting, P, Page, U }) : null;
const SLUG_A = 'abcdefghijkmnpqrstuvwxyz23456789';
function ensurePage(sold) { let r = q1('SELECT slug FROM device_pages WHERE sold_device_uuid=?', sold); if (r) return r.slug; for (let t = 0; t < 10; t++) { let s = ''; for (const x of P.randBytes(20)) s += SLUG_A[x % SLUG_A.length]; try { run('INSERT INTO device_pages (uuid,sold_device_uuid,slug,created_at,origin_device) VALUES (?,?,?,?,?)', sold, sold, s, now(), DEVICE); return s; } catch (e) { if (!/UNIQUE|PRIMARY/.test(e.message)) throw e; } } throw new Error('slug'); }
function addEvent(sold, kind, summary, amount, details, by, ref) {
  if (!sold) return null; const e = { uuid: uid(), sold_device_uuid: sold, at: now(), kind, summary: summary || '', amount: amount == null ? null : num(amount), details: details ? JSON.stringify(details) : null, by_name: by || null, origin_device: DEVICE, ref_uuid: ref || null };
  e.hash = U.sha256(Page.canonical(e)); run('INSERT INTO device_events (uuid,sold_device_uuid,at,kind,summary,amount,details,by_name,origin_device,ref_uuid,hash) VALUES (?,?,?,?,?,?,?,?,?,?,?)', e.uuid, e.sold_device_uuid, e.at, e.kind, e.summary, e.amount, e.details, e.by_name, e.origin_device, e.ref_uuid, e.hash);
  ensurePage(sold); run('INSERT INTO publish_state (sold_device_uuid,pending) VALUES (?,1) ON CONFLICT(sold_device_uuid) DO UPDATE SET pending=1', sold); return e;
}
const partName = (id) => q1('SELECT name FROM spare_parts WHERE uuid=?', id)?.name || 'قطعة غيار';
// تحصيل → أحداث على الأجهزة اللي على نفس المستند (المبلغ على مستوى المستند، مش على جهاز بعينه)
function payEvents(p, byName, docAmounts) {
  for (const [docId, amt] of docAmounts) { const d = q1('SELECT number,total FROM documents WHERE uuid=?', docId); if (!d || !(amt > 0)) continue;
    for (const sd of q('SELECT uuid FROM sold_devices WHERE document_uuid=?', docId)) addEvent(sd.uuid, 'payment', 'تحصيل ' + (p.method || 'cash') + ' على مستند ' + d.number, amt, { document: d.number, document_total: d.total, method: p.method || null }, byName, p.uuid); }
}
const addMonths = (iso, m) => { const d = new Date(iso); d.setMonth(d.getMonth() + m); return d.toISOString(); };

// ---------- المصادقة والصلاحيات ----------
const SECRET = (() => { let s = q1("SELECT value FROM app_settings WHERE key='secret'")?.value; if (!s) { s = P.rand(32); run("INSERT INTO app_settings VALUES ('secret',?)", s); } return s; })();
const hashPin = (pin, salt) => P.sha.pbkdf(String(pin), salt);
const sign = (p) => p + '.' + P.sha.hmac(SECRET, p).slice(0, 32);
const makeToken = (u) => sign(P.b64u.enc(JSON.stringify({ u: u.uuid, e: Date.now() + 30 * 864e5 })));
function authUser(req) { const t = (req.headers.authorization || '').replace('Bearer ', ''); const [p, s] = t.split('.'); if (!p || sign(p) !== t) return null; try { const o = JSON.parse(P.b64u.dec(p)); if (o.e < Date.now()) return null; const u = q1('SELECT * FROM users WHERE uuid=? AND active=1', o.u); return u || null; } catch { return null; } }
const WRITE = { // مين يكتب في إيه (القراءة لأي مستخدم مسجّل)
  admin: '*',
  accountant: ['payments','installments','expenses','documents','quotations','followups','centers','contacts','branches'],
  rep: ['visits','visit_items','quotations','followups','centers','contacts','branches','attachments'],
  tech: ['visits','visit_items','maintenances','maintenance_parts','followups']
};
const can = (u, table) => u.role === 'admin' || (WRITE[u.role] || []).includes(table);
const ROLE_AR = { admin: 'مدير', accountant: 'محاسب', rep: 'مندوب', tech: 'فني' };

// ---------- الراوتر ----------
const routes = [];
const R = (m, p, fn, opt = {}) => routes.push({ m, parts: p.split('/').filter(Boolean), fn, pub: !!opt.pub, admin: !!opt.admin, raw: !!opt.raw });
const publicBase = (req) => (P.publicBase(req)).replace(/\/$/, '');

R('GET', '/api/version', (c) => send(c.res, 200, { version: VERSION, device: DEVICE }), { pub: true });
R('GET', '/api/state', (c) => send(c.res, 200, { has_users: !!q1('SELECT 1 x FROM users'), company: q1('SELECT * FROM company_profile WHERE id=1'), users: q('SELECT uuid,name,role FROM users WHERE active=1'), version: VERSION }), { pub: true });
R('POST', '/api/setup', async (c) => { if (q1('SELECT 1 x FROM users')) return fail(c.res, 403, 'تم الإعداد قبل كده'); const b = await readBody(c.req); if (!b.name || !/^\d{4,8}$/.test(String(b.pin))) return fail(c.res, 400, 'الاسم وPIN من 4 لـ 8 أرقام'); const salt = P.rand(8); const u = insert('users', { name: b.name, role: 'admin', pin_hash: hashPin(b.pin, salt), pin_salt: salt }); send(c.res, 200, { token: makeToken(u), user: { uuid: u.uuid, name: u.name, role: 'admin' } }); }, { pub: true });
const attempts = {};
R('POST', '/api/login', async (c) => { const b = await readBody(c.req); const k = c.req.ip || 'x'; const a = attempts[k] || (attempts[k] = { n: 0, t: 0 }); if (a.n >= 8 && Date.now() - a.t < 60000) return fail(c.res, 429, 'محاولات كتير، استنى دقيقة');
  const u = q1('SELECT * FROM users WHERE uuid=? AND active=1', b.user_uuid); if (!u || hashPin(b.pin || '', u.pin_salt) !== u.pin_hash) { a.n++; a.t = Date.now(); return fail(c.res, 401, 'PIN غلط'); } a.n = 0; log(u, 'login', 'users', u.uuid); send(c.res, 200, { token: makeToken(u), user: { uuid: u.uuid, name: u.name, role: u.role, employee_uuid: u.employee_uuid } }); }, { pub: true });
R('GET', '/api/me', (c) => send(c.res, 200, { uuid: c.user.uuid, name: c.user.name, role: c.user.role, role_ar: ROLE_AR[c.user.role], employee_uuid: c.user.employee_uuid }));
R('GET', '/api/users', (c) => send(c.res, 200, q('SELECT uuid,name,role,employee_uuid,active FROM users')), { admin: true });
R('POST', '/api/users', async (c) => { const b = await readBody(c.req); if (!b.name || !/^\d{4,8}$/.test(String(b.pin))) return fail(c.res, 400, 'الاسم وPIN من 4 لـ 8 أرقام'); const salt = P.rand(8); const u = insert('users', { name: b.name, role: b.role || 'rep', employee_uuid: b.employee_uuid || null, pin_hash: hashPin(b.pin, salt), pin_salt: salt }); log(c.user, 'create', 'users', u.uuid); send(c.res, 201, { uuid: u.uuid }); }, { admin: true });
R('PUT', '/api/users/:id', async (c, id) => { const b = await readBody(c.req); const o = { name: b.name, role: b.role, employee_uuid: b.employee_uuid, active: b.active }; if (b.pin) { if (!/^\d{4,8}$/.test(String(b.pin))) return fail(c.res, 400, 'PIN من 4 لـ 8 أرقام'); const salt = P.rand(8); o.pin_salt = salt; o.pin_hash = hashPin(b.pin, salt); } Object.keys(o).forEach(k => o[k] === undefined && delete o[k]); update('users', id, o); log(c.user, 'update', 'users', id); send(c.res, 200, { ok: true }); }, { admin: true });
R('PUT', '/api/me/pin', async (c) => { const b = await readBody(c.req); if (hashPin(b.old || '', c.user.pin_salt) !== c.user.pin_hash) return fail(c.res, 400, 'PIN الحالي غلط'); if (!/^\d{4,8}$/.test(String(b.pin))) return fail(c.res, 400, 'PIN من 4 لـ 8 أرقام'); const salt = P.rand(8); update('users', c.user.uuid, { pin_salt: salt, pin_hash: hashPin(b.pin, salt) }); send(c.res, 200, { ok: true }); });

// تفضيلات + إعدادات + بيانات الشركة
R('GET', '/api/preferences', (c) => send(c.res, 200, Object.fromEntries(q('SELECT key,value FROM user_preferences WHERE user_uuid=?', c.user.uuid).map(r => [r.key, r.value]))));
R('PUT', '/api/preferences', async (c) => { const b = await readBody(c.req); for (const [k, v] of Object.entries(b)) run('INSERT INTO user_preferences VALUES (?,?,?) ON CONFLICT(user_uuid,key) DO UPDATE SET value=excluded.value', c.user.uuid, k, String(v)); send(c.res, 200, { ok: true }); });
R('GET', '/api/settings', (c) => { const o = Object.fromEntries(q("SELECT key,value FROM app_settings WHERE key NOT IN ('secret','gh_token')").map(r => [r.key, r.value])); o.gh_token_set = setting('gh_token', '') ? '1' : ''; if (c.user.role !== 'admin') { delete o.gh_token_set; } send(c.res, 200, o); });
R('PUT', '/api/settings', async (c) => { const b = await readBody(c.req); for (const [k, v] of Object.entries(b)) if (k !== 'secret' && k !== 'gh_token_set' && !(k === 'gh_token' && !String(v).trim())) run('INSERT INTO app_settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v)); log(c.user, 'settings', 'app_settings'); if (publisher) publisher.kick(); send(c.res, 200, { ok: true }); }, { admin: true });
R('GET', '/api/company', (c) => send(c.res, 200, q1('SELECT * FROM company_profile WHERE id=1')), { pub: true });
R('PUT', '/api/company', async (c) => { const o = await readBody(c.req); const cols = ['trade_name', 'logo_path', 'address', 'mobile', 'landline'].filter(k => o[k] !== undefined); if (cols.length) run(`UPDATE company_profile SET ${cols.map(k => k + '=?').join(',')}, updated_at=? WHERE id=1`, ...cols.map(k => o[k]), now()); log(c.user, 'update', 'company'); send(c.res, 200, q1('SELECT * FROM company_profile WHERE id=1')); }, { admin: true });

// رفع الملفات (بايتات خام)
R('POST', '/api/upload', async (c) => { const name = (c.url.searchParams.get('name') || 'file').replace(/[^\w.\-\u0600-\u06FF]/g, '_').slice(-60); const ext = ((name.match(/\.[^.]*$/) || [''])[0]).slice(0, 8).toLowerCase(); const fn = P.uuid() + ext; const bytes = await c.req.bytes(); if (bytes.length > 250e6) return fail(c.res, 413, 'الملف كبير'); await P.files.write(fn, bytes); send(c.res, 201, { path: '/files/' + fn, name, size: bytes.length }); }, { raw: true });

// CRUD عام
R('GET', '/api/t/:table', (c, t) => { if (!TABLES.has(t) || NO_GENERIC.has(t)) return fail(c.res, 404, 'جدول غير معروف'); const where = [], args = []; for (const [k, v] of c.url.searchParams) if (colsOf[t].includes(k)) { where.push(`${k}=?`); args.push(v); }
  if (t === 'visits' && ['rep', 'tech'].includes(c.user.role) && c.user.employee_uuid && !c.url.searchParams.get('all')) { where.push('(assigned_employee_uuid=? OR actual_employee_uuid=?)'); args.push(c.user.employee_uuid, c.user.employee_uuid); }
  send(c.res, 200, q(`SELECT * FROM ${t}${where.length ? ' WHERE ' + where.join(' AND ') : ''}`, ...args)); });
R('GET', '/api/t/:table/:id', (c, t, id) => { if (!TABLES.has(t) || NO_GENERIC.has(t)) return fail(c.res, 404, 'جدول غير معروف'); const r = q1(`SELECT * FROM ${t} WHERE uuid=?`, id); r ? send(c.res, 200, r) : fail(c.res, 404, 'مش موجود'); });
R('POST', '/api/t/:table', async (c, t) => { if (!TABLES.has(t) || NO_GENERIC.has(t)) return fail(c.res, 404, 'جدول غير معروف'); if (!can(c.user, t)) return fail(c.res, 403, 'مفيش صلاحية'); const b = await readBody(c.req); const r = tx(() => insert(t, b)); log(c.user, 'create', t, r.uuid); send(c.res, 201, r); });
R('PUT', '/api/t/:table/:id', async (c, t, id) => { if (!TABLES.has(t) || NO_GENERIC.has(t)) return fail(c.res, 404, 'جدول غير معروف'); if (!can(c.user, t)) return fail(c.res, 403, 'مفيش صلاحية'); const b = await readBody(c.req); update(t, id, b); log(c.user, 'update', t, id); send(c.res, 200, q1(`SELECT * FROM ${t} WHERE uuid=?`, id)); });
R('DELETE', '/api/t/:table/:id', (c, t, id) => { if (!TABLES.has(t) || NO_GENERIC.has(t) || ['visit_reassignments', 'documents', 'payments', 'stock_moves', 'sold_devices'].includes(t)) return fail(c.res, 403, 'الحذف مش متاح'); run(`DELETE FROM ${t} WHERE uuid=?`, id); log(c.user, 'delete', t, id); send(c.res, 200, { ok: true }); }, { admin: true });

// المخزون
R('GET', '/api/stock', (c) => { const out = []; const sets = [['device', 'devices'], ['supply', 'supplies'], ['part', 'spare_parts']]; for (const [k, t] of sets) for (const r of q(`SELECT x.uuid,x.name,x.photo_path,${k === 'device' ? 'x.category_uuid' : k === 'supply' ? 'x.category_uuid' : 'NULL'} category_uuid, COALESCE(s.qty,0) qty, s.min_qty FROM ${t} x LEFT JOIN stock s ON s.item_kind=? AND s.item_uuid=x.uuid ORDER BY x.name`, k)) out.push({ kind: k, ...r, low: r.min_qty != null && r.qty <= r.min_qty }); send(c.res, 200, out); });
R('POST', '/api/stock/adjust', async (c) => { const b = await readBody(c.req); if (!can(c.user, 'stock_moves') && c.user.role !== 'admin') return fail(c.res, 403, 'مفيش صلاحية'); if (!['device', 'supply', 'part'].includes(b.kind)) return fail(c.res, 400, 'قسم غلط'); tx(() => { if (b.set_qty !== undefined) { stockAdd(b.kind, b.item_uuid, num(b.set_qty) - stockQty(b.kind, b.item_uuid), b.reason || 'جرد'); } else stockAdd(b.kind, b.item_uuid, num(b.delta), b.reason || 'تعديل يدوي'); if (b.min_qty !== undefined) { run('INSERT INTO stock (item_kind,item_uuid,qty) VALUES (?,?,0) ON CONFLICT DO NOTHING', b.kind, b.item_uuid); run('UPDATE stock SET min_qty=? WHERE item_kind=? AND item_uuid=?', b.min_qty === '' || b.min_qty === null ? null : num(b.min_qty), b.kind, b.item_uuid); } }); log(c.user, 'stock', b.kind, b.item_uuid); send(c.res, 200, { qty: stockQty(b.kind, b.item_uuid) }); }, { admin: true });
R('GET', '/api/stock/moves/:kind/:id', (c, k, id) => send(c.res, 200, q('SELECT * FROM stock_moves WHERE item_kind=? AND item_uuid=? ORDER BY at DESC LIMIT 200', k, id)));

// إعادة تنسيب
R('POST', '/api/visits/:id/reassign', async (c, id) => { const o = await readBody(c.req); const v = q1('SELECT * FROM visits WHERE uuid=?', id); if (!v) return fail(c.res, 404, 'الزيارة مش موجودة'); if (v.completed_at) return fail(c.res, 400, 'الزيارة اتمّت'); if (!can(c.user, 'visits')) return fail(c.res, 403, 'مفيش صلاحية');
  tx(() => { run('INSERT INTO visit_reassignments VALUES (?,?,?,?,?,?,?)', uid(), id, v.assigned_employee_uuid, o.to_employee_uuid, now(), c.user.name, o.reason || null); update('visits', id, { assigned_employee_uuid: o.to_employee_uuid }); }); log(c.user, 'reassign', 'visits', id); send(c.res, 200, q1('SELECT * FROM visits WHERE uuid=?', id)); });
R('GET', '/api/visits/:id/full', (c, id) => { const v = q1('SELECT * FROM visits WHERE uuid=?', id); if (!v) return fail(c.res, 404, 'مش موجودة'); send(c.res, 200, { visit: v, items: q('SELECT * FROM visit_items WHERE visit_uuid=?', id), reassignments: q('SELECT * FROM visit_reassignments WHERE visit_uuid=? ORDER BY changed_at', id), maintenances: q('SELECT * FROM maintenances WHERE visit_uuid=?', id), document: q1('SELECT * FROM documents WHERE visit_uuid=?', id) }); });
R('PUT', '/api/visits/:id/items', async (c, id) => { const b = await readBody(c.req); const v = q1('SELECT * FROM visits WHERE uuid=?', id); if (!v) return fail(c.res, 404, 'مش موجودة'); if (v.completed_at) return fail(c.res, 400, 'الزيارة اتمّت'); if (!can(c.user, 'visits')) return fail(c.res, 403, 'مفيش صلاحية');
  tx(() => { run('DELETE FROM visit_items WHERE visit_uuid=?', id); for (const it of b.items || []) insert('visit_items', { ...it, uuid: undefined, visit_uuid: id }); update('visits', id, {}); }); send(c.res, 200, q('SELECT * FROM visit_items WHERE visit_uuid=?', id)); });

// إتمام الزيارة: مستند + خصم مخزون + QR + أقساط + متابعة
function finishFinancials({ center_uuid, visit_uuid, maintenance_uuid, items, installments, kind }) {
  const lines = items.map(i => ({ ...i, total: num(i.qty || 1) * num(i.price) })); const total = lines.reduce((s, l) => s + l.total, 0);
  if (total <= 0) return { total: 0, document: null };
  const doc = insert('documents', { number: nextDocNumber(), kind: kind || 'visit', visit_uuid, maintenance_uuid, center_uuid, lines, total, issued_at: now() });
  for (const ins of installments || []) insert('installments', { center_uuid, document_uuid: doc.uuid, due_at: ins.due_at, amount: num(ins.amount), paid: 0 });
  return { total, document: doc };
}
R('POST', '/api/visits/:id/complete', async (c, id) => { const b = await readBody(c.req); const v = q1('SELECT * FROM visits WHERE uuid=?', id); if (!v) return fail(c.res, 404, 'الزيارة مش موجودة'); if (v.completed_at) return fail(c.res, 400, 'الزيارة اتمّت قبل كده'); if (!can(c.user, 'visits')) return fail(c.res, 403, 'مفيش صلاحية');
  const items = b.items || q('SELECT * FROM visit_items WHERE visit_uuid=?', id); const warnings = []; const sold = []; let doc = null, total = 0; const empName = q1('SELECT name FROM employees WHERE uuid=?', b.actual_employee_uuid || v.assigned_employee_uuid)?.name || c.user.name;
  tx(() => {
    run('DELETE FROM visit_items WHERE visit_uuid=?', id); const billing = [];
    for (const it of items) {
      const saved = insert('visit_items', { ...it, uuid: undefined, visit_uuid: id }); const qty = num(it.qty || 1);
      if (it.kind === 'sale') {
        const k = it.item_kind || 'device'; const name = q1(`SELECT name FROM ${k === 'device' ? 'devices' : 'supplies'} WHERE uuid=?`, it.item_uuid)?.name || '';
        if (stockQty(k, it.item_uuid) < qty) warnings.push(`المخزون أقل من الكمية: ${name}`);
        stockAdd(k, it.item_uuid, -qty, 'بيع في زيارة', id);
        if (k === 'device') { const serials = String(it.serial || '').split(/[,،\n]/).map(s => s.trim()).filter(Boolean);
          for (let i = 0; i < qty; i++) { const sd = insert('sold_devices', { device_uuid: it.item_uuid, center_uuid: v.center_uuid, serial: serials[i] || null, sold_at: now(), warranty_until: it.warranty_months ? addMonths(now(), num(it.warranty_months)) : null }); const qr = makeQR('sold_device', sd.uuid); sold.push({ price: num(it.price), warranty_until: sd.warranty_until, sold_device_uuid: sd.uuid, device_name: name, serial: sd.serial, qr_code: qr.code }); } }
        billing.push({ desc: name, qty, price: num(it.price), kind: 'بيع', item_kind: k, item_uuid: it.item_uuid });
      } else if (it.kind === 'maintenance') {
        const parts = (typeof it.parts === 'string' ? JSON.parse(it.parts || '[]') : it.parts) || []; const m = insert('maintenances', { visit_uuid: id, center_uuid: v.center_uuid, sold_device_uuid: it.sold_device_uuid, device_uuid: it.item_uuid, mode: 'visit', description: it.notes, cost: num(it.price), used_parts: parts.length ? 1 : 0, status: 'done', at: now() });
        for (const p of parts) { insert('maintenance_parts', { maintenance_uuid: m.uuid, part_uuid: p.part_uuid, qty: num(p.qty || 1) }); if (stockQty('part', p.part_uuid) < num(p.qty || 1)) warnings.push('المخزون أقل من الكمية في قطعة غيار'); stockAdd('part', p.part_uuid, -num(p.qty || 1), 'استخدام في صيانة', m.uuid); }
        if (it.sold_device_uuid) addEvent(it.sold_device_uuid, 'maintenance', it.notes || 'صيانة', num(it.price) || null, { mode: 'visit', parts: parts.map(p => partName(p.part_uuid)) }, empName, m.uuid);
        if (num(it.price) > 0) billing.push({ desc: 'صيانة' + (it.notes ? ': ' + it.notes : ''), qty: 1, price: num(it.price), kind: 'صيانة' });
      } else if (num(it.price) > 0) billing.push({ desc: it.notes || it.kind, qty: qty, price: num(it.price), kind: it.kind });
    }
    const f = finishFinancials({ center_uuid: v.center_uuid, visit_uuid: id, items: billing, installments: b.installments }); doc = f.document; total = f.total; if (doc) for (const sd of sold) run('UPDATE sold_devices SET document_uuid=? WHERE uuid=?', doc.uuid, sd.sold_device_uuid);
    for (const s of sold) addEvent(s.sold_device_uuid, 'sale', 'بيع ' + s.device_name + (s.serial ? ' (سيريال ' + s.serial + ')' : ''), s.price || null, { document: doc?.number || null, warranty_until: s.warranty_until || null, serial: s.serial || null }, empName, id);
    update('visits', id, { completed_at: now(), actual_employee_uuid: b.actual_employee_uuid || v.assigned_employee_uuid, completion_notes: b.notes, status_uuid: b.status_uuid || q1("SELECT uuid FROM visit_statuses WHERE kind='done'")?.uuid || v.status_uuid });
    if (items.some(i => i.kind === 'sale')) insert('followups', { center_uuid: v.center_uuid, kind: 'after_sale', due_at: new Date(Date.now() + num(setting('followup_days', 7)) * 864e5).toISOString(), note: 'متابعة بعد البيع', ref_uuid: id, done: 0 });
    if (b.payment && num(b.payment.amount) > 0) { const pm = insert('payments', { center_uuid: v.center_uuid, document_uuid: doc?.uuid, amount: num(b.payment.amount), method: b.payment.method || 'cash', at: now() }); if (doc) payEvents(pm, empName, [[doc.uuid, num(b.payment.amount)]]); }
  });
  log(c.user, 'complete', 'visits', id); send(c.res, 200, { total, document: doc, sold_devices: sold, warnings }); });

// صيانة بالشركة (بدون زيارة)
R('POST', '/api/maintenances/workshop', async (c) => { const b = await readBody(c.req); if (!can(c.user, 'maintenances')) return fail(c.res, 403, 'مفيش صلاحية'); let out;
  tx(() => { const m = insert('maintenances', { center_uuid: b.center_uuid, sold_device_uuid: b.sold_device_uuid, device_uuid: b.device_uuid, mode: 'workshop', description: b.description, cost: num(b.cost), used_parts: (b.parts || []).length ? 1 : 0, return_method: b.return_method, status: 'done', at: now() }); const warnings = [];
    for (const p of b.parts || []) { insert('maintenance_parts', { maintenance_uuid: m.uuid, part_uuid: p.part_uuid, qty: num(p.qty || 1) }); if (stockQty('part', p.part_uuid) < num(p.qty || 1)) warnings.push('المخزون أقل من الكمية في قطعة غيار'); stockAdd('part', p.part_uuid, -num(p.qty || 1), 'استخدام في صيانة', m.uuid); }
    const f = finishFinancials({ center_uuid: b.center_uuid, maintenance_uuid: m.uuid, kind: 'maintenance', items: num(b.cost) > 0 ? [{ desc: 'صيانة بالشركة' + (b.description ? ': ' + b.description : ''), qty: 1, price: num(b.cost), kind: 'صيانة' }] : [] });
    if (f.document) update('maintenances', m.uuid, { document_uuid: f.document.uuid });
    if (b.sold_device_uuid) addEvent(b.sold_device_uuid, 'maintenance', 'صيانة بالشركة' + (b.description ? ': ' + b.description : ''), num(b.cost) || null, { mode: 'workshop', parts: (b.parts || []).map(p => partName(p.part_uuid)), document: f.document?.number || null, return_method: b.return_method || null }, c.user.name, m.uuid); out = { maintenance: m, document: f.document, warnings }; });
  log(c.user, 'create', 'maintenances', out.maintenance.uuid); send(c.res, 201, out); });

// تحصيل
R('POST', '/api/payments', async (c) => { const b = await readBody(c.req); if (!can(c.user, 'payments')) return fail(c.res, 403, 'مفيش صلاحية'); if (!(num(b.amount) > 0)) return fail(c.res, 400, 'المبلغ لازم أكبر من صفر'); if (!b.center_uuid) return fail(c.res, 400, 'اختار المركز'); let p; const touched = new Map();
  tx(() => { p = insert('payments', { ...b, uuid: undefined, amount: num(b.amount), at: b.at || now() }); let rest = num(b.amount);
    if (b.installment_uuid) { const i = q1('SELECT * FROM installments WHERE uuid=?', b.installment_uuid); if (i) { const take = Math.min(rest, i.amount - i.paid); if (i.document_uuid) touched.set(i.document_uuid, (touched.get(i.document_uuid) || 0) + take); run('UPDATE installments SET paid=paid+?, updated_at=? WHERE uuid=?', take, now(), i.uuid); } }
    else for (const i of q('SELECT * FROM installments WHERE center_uuid=? AND paid<amount ORDER BY due_at', b.center_uuid)) { if (rest <= 0) break; const take = Math.min(rest, i.amount - i.paid); if (i.document_uuid) touched.set(i.document_uuid, (touched.get(i.document_uuid) || 0) + take); run('UPDATE installments SET paid=paid+?, updated_at=? WHERE uuid=?', take, now(), i.uuid); rest -= take; } });
  payEvents(p, c.user.name, b.document_uuid ? [[b.document_uuid, num(b.amount)]] : [...touched]); log(c.user, 'payment', 'payments', p.uuid); send(c.res, 201, p); });
const balanceOf = (center) => num(q1('SELECT COALESCE(SUM(total),0) s FROM documents WHERE center_uuid=?', center).s) - num(q1('SELECT COALESCE(SUM(amount),0) s FROM payments WHERE center_uuid=?', center).s);
R('GET', '/api/centers/:id/statement', (c, id) => { const from = c.url.searchParams.get('from') || '0000', to = c.url.searchParams.get('to') || '9999'; const center = q1('SELECT * FROM centers WHERE uuid=?', id); if (!center) return fail(c.res, 404, 'مركز مش موجود');
  const opening = q1('SELECT (SELECT COALESCE(SUM(total),0) FROM documents WHERE center_uuid=? AND issued_at<?) - (SELECT COALESCE(SUM(amount),0) FROM payments WHERE center_uuid=? AND at<?) b', id, from, id, from).b;
  const rows = [...q('SELECT issued_at at, number ref, kind, total debit, 0 credit, uuid FROM documents WHERE center_uuid=? AND issued_at>=? AND issued_at<=?', id, from, to + 'z').map(r => ({ ...r, label: 'مستند ' + r.ref })), ...q('SELECT at, method, 0 debit, amount credit, uuid, notes FROM payments WHERE center_uuid=? AND at>=? AND at<=?', id, from, to + 'z').map(r => ({ ...r, label: 'تحصيل (' + r.method + ')' }))].sort((a, b) => a.at.localeCompare(b.at));
  let bal = num(opening); for (const r of rows) { bal += num(r.debit) - num(r.credit); r.balance = bal; } send(c.res, 200, { center, from, to, opening: num(opening), rows, closing: bal, balance: balanceOf(id), installments: q('SELECT * FROM installments WHERE center_uuid=? ORDER BY due_at', id) }); });
R('GET', '/api/debts', (c) => { const today = now(); const out = q('SELECT uuid,name,phone FROM centers').map(x => { const bal = balanceOf(x.uuid); const od = q1('SELECT COALESCE(SUM(amount-paid),0) s, MIN(due_at) d FROM installments WHERE center_uuid=? AND paid<amount AND due_at<?', x.uuid, today); return { ...x, balance: bal, overdue: num(od.s), oldest_due: od.d }; }).filter(x => x.balance > 0.5).sort((a, b) => b.balance - a.balance); send(c.res, 200, out); });

// QR
R('POST', '/api/qr', async (c) => { const b = await readBody(c.req); if (c.user.role !== 'admin') return fail(c.res, 403, 'الـ QR للمدير بس'); if (!['sold_device', 'center'].includes(b.owner_kind)) return fail(c.res, 400, 'نوع غلط'); const t = b.owner_kind === 'center' ? 'centers' : 'sold_devices'; if (!q1(`SELECT 1 x FROM ${t} WHERE uuid=?`, b.owner_uuid)) return fail(c.res, 404, 'مش موجود'); const r = makeQR(b.owner_kind, b.owner_uuid); send(c.res, 200, r); });
R('GET', '/api/qr/for/:kind/:id', (c, k, id) => { const r = q1('SELECT * FROM qr_codes WHERE owner_kind=? AND owner_uuid=? AND active=1', k, id); if (r && k === 'sold_device') r.public_url = publicDeviceUrl(id); send(c.res, 200, r || null); });
R('GET', '/api/qr/:code/svg', async (c, code) => { const r = q1('SELECT * FROM qr_codes WHERE code=? AND active=1', code); if (!r) return fail(c.res, 404, 'QR مش موجود'); const target = (r.owner_kind === 'sold_device' && publicDeviceUrl(r.owner_uuid)) || (publicBase(c.req) + '/#/q/' + code); const svg = await P.QRCode.toString(target, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }); c.res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); c.res.end(svg); }, { pub: true });
R('GET', '/api/card/:code', (c, code) => { const r = q1('SELECT * FROM qr_codes WHERE code=? AND active=1', code.toUpperCase()); if (!r) return fail(c.res, 404, 'الكارتة مش موجودة'); const co = q1('SELECT trade_name, mobile FROM company_profile WHERE id=1');
  if (r.owner_kind === 'sold_device') { const sd = q1('SELECT * FROM sold_devices WHERE uuid=?', r.owner_uuid); const dev = q1('SELECT uuid,name,purpose,functions,photo_path FROM devices WHERE uuid=?', sd.device_uuid); const center = q1('SELECT uuid,name,phone,address FROM centers WHERE uuid=?', sd.center_uuid);
    return send(c.res, 200, { kind: 'device', company: co, code, sold: sd, device: dev, center, maintenances: q('SELECT at,mode,description,cost,status FROM maintenances WHERE sold_device_uuid=? ORDER BY at DESC', sd.uuid), document: sd.document_uuid ? q1('SELECT number,issued_at FROM documents WHERE uuid=?', sd.document_uuid) : null, warranty_active: sd.warranty_until ? sd.warranty_until > now() : null }); }
  const center = q1('SELECT * FROM centers WHERE uuid=?', r.owner_uuid); send(c.res, 200, { kind: 'center', company: co, code, center, contacts: q('SELECT name,kind,phone FROM contacts WHERE center_uuid=?', center.uuid), devices: q('SELECT s.uuid,s.serial,s.sold_at,s.warranty_until,d.name FROM sold_devices s LEFT JOIN devices d ON d.uuid=s.device_uuid WHERE s.center_uuid=?', center.uuid), documents: q('SELECT number,issued_at,total FROM documents WHERE center_uuid=? ORDER BY issued_at DESC', center.uuid), payments: q('SELECT at,amount,method FROM payments WHERE center_uuid=? ORDER BY at DESC', center.uuid), balance: balanceOf(center.uuid) }); }, { pub: true });
R('GET', '/api/sold-devices', (c) => send(c.res, 200, q('SELECT s.*, (SELECT slug FROM device_pages WHERE sold_device_uuid=s.uuid) page_slug, (SELECT pending FROM publish_state WHERE sold_device_uuid=s.uuid) page_pending, d.name device_name, c.name center_name, (SELECT code FROM qr_codes WHERE owner_kind=\'sold_device\' AND owner_uuid=s.uuid AND active=1) qr_code FROM sold_devices s LEFT JOIN devices d ON d.uuid=s.device_uuid LEFT JOIN centers c ON c.uuid=s.center_uuid ORDER BY s.sold_at DESC')));

// لوحة + تنبيهات
R('GET', '/api/dashboard', (c) => { const d = new Date(); const ms = new Date(d.getFullYear(), d.getMonth(), 1).toISOString(); const today = d.toISOString().slice(0, 10); const in3 = new Date(Date.now() + 3 * 864e5).toISOString(); const in30 = new Date(Date.now() + 30 * 864e5).toISOString();
  const pm = num(setting('periodic_months', 6)); const cut = addMonths(now(), -pm); const noVisit = num(setting('no_visit_days', 60)); const vcut = new Date(Date.now() - noVisit * 864e5).toISOString();
  send(c.res, 200, {
    month_sales: num(q1('SELECT COALESCE(SUM(total),0) s FROM documents WHERE issued_at>=?', ms).s), month_collected: num(q1('SELECT COALESCE(SUM(amount),0) s FROM payments WHERE at>=?', ms).s),
    total_debts: q('SELECT uuid FROM centers').reduce((s, x) => s + Math.max(0, balanceOf(x.uuid)), 0),
    visits_today: num(q1("SELECT COUNT(*) c FROM visits WHERE substr(scheduled_at,1,10)=?", today).c), visits_pending: num(q1('SELECT COUNT(*) c FROM visits WHERE completed_at IS NULL').c),
    alerts: {
      installments: q('SELECT i.*, c.name center_name FROM installments i LEFT JOIN centers c ON c.uuid=i.center_uuid WHERE i.paid<i.amount AND i.due_at<? ORDER BY i.due_at LIMIT 30', in3),
      warranty: q('SELECT s.uuid,s.warranty_until,s.serial,d.name device_name,c.name center_name FROM sold_devices s LEFT JOIN devices d ON d.uuid=s.device_uuid LEFT JOIN centers c ON c.uuid=s.center_uuid WHERE s.warranty_until BETWEEN ? AND ? ORDER BY s.warranty_until', now(), in30),
      low_stock: q("SELECT s.item_kind kind, s.item_uuid, s.qty, s.min_qty, COALESCE((SELECT name FROM devices WHERE uuid=s.item_uuid),(SELECT name FROM supplies WHERE uuid=s.item_uuid),(SELECT name FROM spare_parts WHERE uuid=s.item_uuid)) name FROM stock s WHERE s.min_qty IS NOT NULL AND s.qty<=s.min_qty"),
      periodic: q('SELECT s.uuid,s.serial,d.name device_name,c.name center_name, COALESCE((SELECT MAX(at) FROM maintenances m WHERE m.sold_device_uuid=s.uuid), s.sold_at) last FROM sold_devices s LEFT JOIN devices d ON d.uuid=s.device_uuid LEFT JOIN centers c ON c.uuid=s.center_uuid WHERE COALESCE((SELECT MAX(at) FROM maintenances m WHERE m.sold_device_uuid=s.uuid), s.sold_at) < ? ORDER BY last LIMIT 30', cut),
      followups: q('SELECT f.*, c.name center_name FROM followups f LEFT JOIN centers c ON c.uuid=f.center_uuid WHERE f.done=0 AND f.due_at<=? ORDER BY f.due_at', now()),
      no_visit: q('SELECT c.uuid,c.name, (SELECT MAX(scheduled_at) FROM visits v WHERE v.center_uuid=c.uuid AND v.completed_at IS NOT NULL) last FROM centers c WHERE COALESCE((SELECT MAX(scheduled_at) FROM visits v WHERE v.center_uuid=c.uuid AND v.completed_at IS NOT NULL),\'0\') < ? AND EXISTS (SELECT 1 FROM sold_devices s WHERE s.center_uuid=c.uuid) LIMIT 20', vcut)
    } }); });

// تقارير (Reports Hub) — كلها بمحددات
R('GET', '/api/reports/:name', (c, name) => { const p = Object.fromEntries(c.url.searchParams); const from = p.from || '0000', to = (p.to || '9999') + 'z'; const cf = p.center_from, ct = p.center_to; const cw = (col) => (p.center ? ` AND ${col}='${p.center.replace(/'/g, '')}'` : '');
  let cols, rows, title;
  if (name === 'sales') { title = 'المبيعات'; cols = ['التاريخ', 'رقم المستند', 'المركز', 'الإجمالي']; rows = q(`SELECT d.issued_at, d.number, c.name, d.total FROM documents d LEFT JOIN centers c ON c.uuid=d.center_uuid WHERE d.issued_at>=? AND d.issued_at<=?${cw('d.center_uuid')} ORDER BY d.issued_at`, from, to).map(r => [r.issued_at.slice(0, 10), r.number, r.name, r.total]); }
  else if (name === 'collections') { title = 'التحصيلات'; cols = ['التاريخ', 'المركز', 'الطريقة', 'المبلغ']; rows = q(`SELECT p.at, c.name, p.method, p.amount FROM payments p LEFT JOIN centers c ON c.uuid=p.center_uuid WHERE p.at>=? AND p.at<=?${cw('p.center_uuid')} ORDER BY p.at`, from, to).map(r => [r.at.slice(0, 10), r.name, r.method, r.amount]); }
  else if (name === 'top-devices') { title = 'أكتر الأجهزة مبيعًا'; cols = ['الجهاز', 'عدد المبيعات']; rows = q('SELECT d.name, COUNT(*) n FROM sold_devices s LEFT JOIN devices d ON d.uuid=s.device_uuid WHERE s.sold_at>=? AND s.sold_at<=? GROUP BY d.uuid ORDER BY n DESC', from, to).map(r => [r.name, r.n]); }
  else if (name === 'top-centers') { title = 'أكتر المراكز تعاملًا'; cols = ['المركز', 'عدد المستندات', 'الإجمالي']; rows = q('SELECT c.name, COUNT(d.uuid) n, COALESCE(SUM(d.total),0) t FROM centers c JOIN documents d ON d.center_uuid=c.uuid WHERE d.issued_at>=? AND d.issued_at<=? GROUP BY c.uuid ORDER BY t DESC', from, to).map(r => [r.name, r.n, r.t]); }
  else if (name === 'profit') { title = 'الربح (صافي)'; const sales = num(q1('SELECT COALESCE(SUM(total),0) s FROM documents WHERE issued_at>=? AND issued_at<=?', from, to).s); const mnt = num(q1("SELECT COALESCE(SUM(total),0) s FROM documents WHERE kind='maintenance' AND issued_at>=? AND issued_at<=?", from, to).s); const ex = num(q1('SELECT COALESCE(SUM(amount),0) s FROM expenses WHERE at>=? AND at<=?', from, to).s); cols = ['البند', 'القيمة']; rows = [['إجمالي المستندات', sales], ['منها صيانة', mnt], ['منها مبيعات وزيارات', sales - mnt], ['المصروفات', ex], ['الصافي (قبل تكلفة البضاعة)', sales - ex]]; }
  else if (name === 'expenses') { title = 'المصروفات'; cols = ['التاريخ', 'النوع', 'المبلغ', 'ملاحظات']; rows = q('SELECT at,kind,amount,notes FROM expenses WHERE at>=? AND at<=? ORDER BY at', from, to).map(r => [String(r.at).slice(0, 10), r.kind, r.amount, r.notes]); }
  else if (name === 'debts') { title = 'مديونيات المراكز'; cols = ['المركز', 'المديونية', 'المتأخر', 'أقدم استحقاق']; rows = q('SELECT uuid,name FROM centers ORDER BY name').map(x => { const o = q1('SELECT COALESCE(SUM(amount-paid),0) s, MIN(due_at) d FROM installments WHERE center_uuid=? AND paid<amount AND due_at<?', x.uuid, now()); return [x.name, balanceOf(x.uuid), num(o.s), o.d ? o.d.slice(0, 10) : '']; }).filter(r => r[1] > 0.5); }
  else if (name === 'installments') { title = 'الأقساط المستحقة'; cols = ['المركز', 'الاستحقاق', 'القسط', 'المدفوع', 'المتبقي']; rows = q('SELECT c.name,i.due_at,i.amount,i.paid FROM installments i LEFT JOIN centers c ON c.uuid=i.center_uuid WHERE i.paid<i.amount AND i.due_at>=? AND i.due_at<=? ORDER BY i.due_at', from, to).map(r => [r.name, r.due_at.slice(0, 10), r.amount, r.paid, r.amount - r.paid]); }
  else if (name === 'visits') { title = 'الزيارات'; cols = ['الموعد', 'المركز', 'الموظف', 'الحالة']; rows = q(`SELECT v.scheduled_at, c.name cn, COALESCE(a.name,'') en, COALESCE(s.name,'') sn FROM visits v LEFT JOIN centers c ON c.uuid=v.center_uuid LEFT JOIN employees a ON a.uuid=COALESCE(v.actual_employee_uuid,v.assigned_employee_uuid) LEFT JOIN visit_statuses s ON s.uuid=v.status_uuid WHERE v.scheduled_at>=? AND v.scheduled_at<=?${p.employee ? ` AND COALESCE(v.actual_employee_uuid,v.assigned_employee_uuid)='${p.employee.replace(/'/g, '')}'` : ''}${cw('v.center_uuid')} ORDER BY v.scheduled_at`, from, to).map(r => [r.scheduled_at.replace('T', ' ').slice(0, 16), r.cn, r.en, r.sn]); }
  else if (name === 'stock') { title = 'المخزون'; cols = ['القسم', 'الصنف', 'الكمية', 'الحد الأدنى']; const KA = { device: 'أجهزة', supply: 'مستلزمات', part: 'قطع غيار' }; rows = q("SELECT s.item_kind k, s.qty, s.min_qty, COALESCE((SELECT name FROM devices WHERE uuid=s.item_uuid),(SELECT name FROM supplies WHERE uuid=s.item_uuid),(SELECT name FROM spare_parts WHERE uuid=s.item_uuid)) n FROM stock s ORDER BY k,n").map(r => [KA[r.k], r.n, r.qty, r.min_qty ?? '']); }
  else if (name === 'warranty') { title = 'الضمانات'; cols = ['الجهاز', 'المركز', 'السيريال', 'ينتهي']; rows = q('SELECT d.name dn, c.name cn, s.serial, s.warranty_until w FROM sold_devices s LEFT JOIN devices d ON d.uuid=s.device_uuid LEFT JOIN centers c ON c.uuid=s.center_uuid WHERE s.warranty_until IS NOT NULL ORDER BY s.warranty_until').map(r => [r.dn, r.cn, r.serial || '', r.w.slice(0, 10)]); }
  else if (name === 'statements') { title = 'كشوف الحساب'; cols = ['المركز', 'المبيعات', 'التحصيلات', 'الرصيد']; let cs = q('SELECT uuid,name FROM centers ORDER BY name'); if (cf) cs = cs.filter(x => x.name >= cf); if (ct) cs = cs.filter(x => x.name <= ct + '\uffff'); rows = cs.map(x => [x.name, num(q1('SELECT COALESCE(SUM(total),0) s FROM documents WHERE center_uuid=? AND issued_at>=? AND issued_at<=?', x.uuid, from, to).s), num(q1('SELECT COALESCE(SUM(amount),0) s FROM payments WHERE center_uuid=? AND at>=? AND at<=?', x.uuid, from, to).s), balanceOf(x.uuid)]); }
  else return fail(c.res, 404, 'تقرير غير معروف');
  send(c.res, 200, { name, title, cols, rows, params: p, generated_at: now() }); });

// مزامنة
const FILE_FIELDS = [['centers', 'photo_path'], ['contacts', 'photo_path'], ['devices', 'photo_path'], ['supplies', 'photo_path'], ['spare_parts', 'photo_path'], ['employees', 'photo_path'], ['attachments', 'file_path'], ['payments', 'proof_path']];
R('GET', '/api/sync/export', async (c) => { const since = c.url.searchParams.get('since') || '1970-01-01'; const data = {}; for (const t of SYNC_TABLES) data[t] = q(colsOf[t].includes('updated_at') ? `SELECT * FROM ${t} WHERE updated_at>?` : `SELECT * FROM ${t}`, ...(colsOf[t].includes('updated_at') ? [since] : []));
  data.qr_codes = q('SELECT * FROM qr_codes'); data.stock = q('SELECT * FROM stock'); const files = {}; let total = 0;
  for (const [t, f] of FILE_FIELDS) for (const r of data[t] || []) { const p = r[f]; if (p && p.startsWith('/files/') && !files[p]) { const bytes = await P.files.read(p.slice(7)); if (bytes && total + bytes.length < 150e6) { files[p] = P.toB64(bytes); total += bytes.length; } } }
  const body = JSON.stringify({ format: 'tenawy-sync-2', exported_at: now(), origin_device: DEVICE, company: q1('SELECT * FROM company_profile WHERE id=1'), data, files }); c.res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="sync-${DEVICE}-${now().slice(0, 10)}.json"` }); c.res.end(body); log(c.user, 'sync-export', 'sync'); }, { admin: true });
R('POST', '/api/sync/import', async (c) => { const pkg = await readBody(c.req); if (pkg.format !== 'tenawy-sync-2') return fail(c.res, 400, 'ملف مزامنة مش صالح'); const dry = c.url.searchParams.get('dry') === '1'; let added = 0, updated = 0; const conflicts = [], byTable = {}; const logId = uid();
  db.exec('BEGIN'); try {
    for (const t of SYNC_TABLES) for (const row of pkg.data?.[t] || []) { const cur = q1(`SELECT * FROM ${t} WHERE uuid=?`, row.uuid); const r = pick(t, row); byTable[t] = byTable[t] || { added: 0, updated: 0 };
      if (!cur) { const k = Object.keys(r); run(`INSERT INTO ${t} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`, ...k.map(x => r[x])); added++; byTable[t].added++; }
      else if (colsOf[t].includes('updated_at') && (row.updated_at || '') > (cur.updated_at || '')) { const k = Object.keys(r).filter(x => x !== 'uuid'); run(`UPDATE ${t} SET ${k.map(x => x + '=?').join(',')} WHERE uuid=?`, ...k.map(x => r[x]), row.uuid); updated++; byTable[t].updated++; if (cur.origin_device && row.origin_device && cur.origin_device !== row.origin_device && cur.updated_at > (pkg.exported_since || '')) { conflicts.push({ entity: t, entity_uuid: row.uuid }); run('INSERT INTO sync_conflicts VALUES (?,?,?,?,?,0)', uid(), logId, t, row.uuid, 'اتعدّلت من الجهازين — الأحدث كسب'); } } }
    for (const r of pkg.data?.qr_codes || []) { const ex = q1('SELECT * FROM qr_codes WHERE code=?', r.code); if (!ex) { run('INSERT OR IGNORE INTO qr_codes VALUES (?,?,?,?,?,?)', r.uuid, r.code, r.owner_kind, r.owner_uuid, r.active, r.created_at); } }
    for (const s of pkg.data?.stock || []) run('INSERT INTO stock VALUES (?,?,?,?) ON CONFLICT(item_kind,item_uuid) DO UPDATE SET min_qty=excluded.min_qty', s.item_kind, s.item_uuid, 0, s.min_qty);
    // الكميات تتحسب من حركات المخزون (مفيش حاجة بتتمسح)
    for (const s of q('SELECT item_kind k, item_uuid i, SUM(delta) d FROM stock_moves GROUP BY item_kind,item_uuid')) { run('INSERT INTO stock (item_kind,item_uuid,qty) VALUES (?,?,?) ON CONFLICT(item_kind,item_uuid) DO UPDATE SET qty=excluded.qty', s.k, s.i, s.d); }
    if (!dry) { run('INSERT INTO sync_log VALUES (?,?,?,?,?,?,?)', logId, 'import', now(), pkg.origin_device || '?', added, updated, null); for (const [p, b64] of Object.entries(pkg.files || {})) { const nm = String(p).split('/').pop(); if (nm && !(await P.files.exists(nm))) await P.files.write(nm, P.fromB64(b64)); } }
    db.exec(dry ? 'ROLLBACK' : 'COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  log(c.user, dry ? 'sync-preview' : 'sync-import', 'sync'); send(c.res, 200, { dry, added, updated, conflicts: conflicts.length, by_table: byTable }); }, { admin: true });
R('GET', '/api/sync/log', (c) => send(c.res, 200, { log: q('SELECT * FROM sync_log ORDER BY at DESC LIMIT 30'), conflicts: q('SELECT * FROM sync_conflicts WHERE resolved=0') }), { admin: true });
R('POST', '/api/sync/conflicts/:id/resolve', (c, id) => { run('UPDATE sync_conflicts SET resolved=1 WHERE uuid=?', id); send(c.res, 200, { ok: true }); }, { admin: true });
R('GET', '/api/activity', (c) => send(c.res, 200, q('SELECT * FROM activity_log ORDER BY at DESC LIMIT 200')), { admin: true });

// ---------- سجل الجهاز العام ----------
const publicDeviceUrl = (sold) => { const pg = q1('SELECT slug FROM device_pages WHERE sold_device_uuid=?', sold); return pg && publisher ? publisher.pageUrl(pg.slug) : null; };
R('GET', '/api/device-events/:id', (c, id) => { const sd = q1('SELECT * FROM sold_devices WHERE uuid=?', id); if (!sd) return fail(c.res, 404, 'الجهاز مش موجود'); const pg = q1('SELECT slug FROM device_pages WHERE sold_device_uuid=?', id); const st = q1('SELECT * FROM publish_state WHERE sold_device_uuid=?', id);
  send(c.res, 200, { events: q('SELECT * FROM device_events WHERE sold_device_uuid=? ORDER BY at DESC, uuid', id), page: pg ? { slug: pg.slug, url: publicDeviceUrl(id), pending: st?.pending ?? 0, pushed_at: st?.pushed_at || null, error: st?.last_error || null } : null }); });
R('POST', '/api/device-events', async (c) => { const b = await readBody(c.req); if (c.user.role === 'accountant') return fail(c.res, 403, 'مفيش صلاحية'); if (!['note', 'correction'].includes(b.kind || 'note')) return fail(c.res, 400, 'النوع لازم ملاحظة أو تصحيح'); if (!String(b.summary || '').trim()) return fail(c.res, 400, 'اكتب نص السطر');
  if (!q1('SELECT 1 x FROM sold_devices WHERE uuid=?', b.sold_device_uuid)) return fail(c.res, 404, 'الجهاز مش موجود'); if (b.ref_uuid && !q1('SELECT 1 x FROM device_events WHERE uuid=? AND sold_device_uuid=?', b.ref_uuid, b.sold_device_uuid)) return fail(c.res, 400, 'السطر المشار إليه مش موجود');
  const e = addEvent(b.sold_device_uuid, b.kind || 'note', String(b.summary).trim().slice(0, 1000), b.amount ?? null, null, c.user.name, b.ref_uuid || null); log(c.user, 'device-event', 'device_events', e.uuid); send(c.res, 201, e); });
R('GET', '/api/publish/status', (c) => send(c.res, 200, publisher ? publisher.status() : { configured: false, pending: 0, last: {} }));
R('POST', '/api/publish/now', async (c) => { if (!publisher) return fail(c.res, 400, 'النشر غير متاح'); for (const r of q('SELECT sold_device_uuid u FROM device_pages WHERE sold_device_uuid NOT IN (SELECT sold_device_uuid FROM publish_state)')) run('INSERT INTO publish_state (sold_device_uuid,pending) VALUES (?,1)', r.u); if (c.url.searchParams.get('all') === '1') run('UPDATE publish_state SET pending=1'); send(c.res, 200, await publisher.flush()); }, { admin: true });
R('POST', '/api/publish/test', async (c) => { if (!publisher) return fail(c.res, 400, 'النشر غير متاح'); try { send(c.res, 200, await publisher.test()); } catch (e) { fail(c.res, 400, e.message); } }, { admin: true });

// ---------- المُوزّع (Dispatcher) ----------
// req: { method, url (path?query), headers (lowercase), ip, base, json(), bytes() }  —  res: { writeHead(code, headers), end(body) }
let chain = Promise.resolve();
function handle(req, res) { const p = chain.then(() => dispatch(req, res)).then((r) => { if (req.method !== 'GET' && publisher) { try { publisher.kick(); } catch {} } return r; }); chain = p.catch(() => {}); return p; }
async function dispatch(req, res) {
  try {
    const url = new URL(req.url, 'http://x'); const parts = url.pathname.split('/').filter(Boolean);
    for (const r of routes) { if (r.m !== req.method || r.parts.length !== parts.length) continue; const params = []; let ok = true; r.parts.forEach((p, i) => { if (p.startsWith(':')) params.push(decodeURIComponent(parts[i])); else if (p !== parts[i]) ok = false; }); if (!ok) continue;
      let user = null; if (!r.pub) { user = authUser(req); if (!user) return fail(res, 401, 'سجّل دخول الأول'); if (r.admin && user.role !== 'admin') return fail(res, 403, 'للمدير بس'); }
      return await r.fn({ req, res, url, user }, ...params); }
    return fail(res, 404, 'no route');
  } catch (e) { console.error(e); if (!res.headersSent) fail(res, 500, String(e.message || e)); }
}
return { handle, db, routes, q, q1, run, now, uid, setting, publisher };
});
