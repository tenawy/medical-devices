// ===== الواجهة (Front-End) — كل الاتصال بالـ Back-End عن طريق /api فقط =====
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { token: localStorage.getItem('mds_token'), user: null, company: null, settings: {}, cache: {}, prefs: {} };
const ICONS = {
  home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2 .7 3.5 2.6 3.5 6"/>', cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16"/>', box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>', coin: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.5 9.5c0-1 1-1.7 2.5-1.7s2.5.7 2.5 1.8c0 2.4-5 1.2-5 3.8 0 1.1 1.1 1.9 2.5 1.9s2.5-.8 2.5-1.8"/>', more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>', back: '<path d="M9 5l7 7-7 7"/>', plus: '<path d="M12 5v14M5 12h14"/>', print: '<path d="M7 9V3h10v6M6 18H4v-7h16v7h-2M7 14h10v7H7z"/>', wa: '<path d="M4 20l1.3-4.2A8 8 0 1 1 8.4 19z"/>', pin: '<path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>', phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 11l7.6-4M8.2 13l7.6 4"/>', file: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/>', cam: '<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="14" r="3.5"/>', chart: '<path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-8"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>' };
const ic = (n) => `<svg class="ic" viewBox="0 0 24 24">${ICONS[n] || ''}</svg>`;
const money = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US') + ' ج.م';
const num = (n) => Number(n) || 0;
const pad = (n) => String(n).padStart(2, '0');
const localISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localDT = (d) => `${localISO(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayOf = (s) => (s || '').slice(0, 10);
const fdate = (s) => { if (!s) return '—'; const d = new Date(s.length <= 10 ? s + 'T00:00' : s); return isNaN(d) ? s : d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' }); };
const ftime = (s) => { if (!s || s.length < 16) return ''; return s.slice(11, 16); };
const fdt = (s) => s ? fdate(s) + (s.length > 10 ? ' ' + ftime(s) : '') : '—';
const initials = (n) => String(n || '?').trim().slice(0, 1);
const KIND_AR = { sale: 'بيع', maintenance: 'صيانة', inspection: 'معاينة', free_maintenance: 'صيانة دورية مجانية', followup: 'متابعة' };
const DEVICE_KIND_AR = { device: 'أجهزة', supply: 'مستلزمات', part: 'قطع غيار' };
const ATT_KINDS = ['فيديو', 'Manual', 'صورة', 'كتالوج', 'ملف آخر'];
function toast(m, err) { const t = $('#toast'); const d = document.createElement('div'); d.textContent = m; if (err) d.className = 'err'; t.appendChild(d); setTimeout(() => d.remove(), err ? 5000 : 2600); }
// ---- API ----
let LOCAL = false; const xfetch = (u, o) => LOCAL ? window.localFetch(u, o) : fetch(u, o);
const loadScript = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('تعذّر تحميل ' + src)); document.head.appendChild(s); });
// يحدد الوضع: Hub (سيرفر Node على ويندوز/شبكة) أو محلي (local-first على الجهاز نفسه، من غير سيرفر)
async function initMode() {
  const forced = new URLSearchParams(location.search).get('mode') || localStorage.getItem('tm_mode_force'); let hub = false;
  if (forced !== 'local') { try { const r = await fetch('api/version', { cache: 'no-store' }); if (r.ok) { const j = await r.json(); hub = !!j.version; } } catch { hub = localStorage.getItem('tm_mode') === 'hub'; } }
  if (hub) { localStorage.setItem('tm_mode', 'hub'); return; }
  LOCAL = true; localStorage.setItem('tm_mode', 'local');
  for (const s of ['vendor/sql-wasm.js', 'vendor/qrcode.js', 'core/util.js', 'core/page.js', 'core/publish.js', 'core/api.js', 'local.js']) await loadScript(s);
  await window.initLocal();
}
async function api(method, url, body, raw) {
  const opt = { method, headers: {} };
  if (S.token) opt.headers.Authorization = 'Bearer ' + S.token;
  if (body !== undefined && !raw) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  if (raw) opt.body = body;
  let r; try { r = await xfetch(url, opt); } catch { throw new Error('مفيش اتصال بالسيرفر'); }
  let j = null; try { j = await r.json(); } catch {}
  if (r.status === 401 && S.token && !url.includes('/login')) { logout(true); throw new Error('سجّل دخول تاني'); }
  if (!r.ok) throw new Error(j?.error || 'حصل خطأ (' + r.status + ')');
  return j;
}
const GET = (u) => api('GET', u), POST = (u, b) => api('POST', u, b || {}), PUT = (u, b) => api('PUT', u, b || {}), DEL = (u) => api('DELETE', u);
async function ref(t, force) { if (!S.cache[t] || force) S.cache[t] = await GET('/api/t/' + t); return S.cache[t]; }
const inv = (...t) => t.forEach(x => delete S.cache[x]);
const byId = (list, id) => list.find(x => x.uuid === id);
const nameOf = (list, id) => byId(list, id)?.name || '';
async function upload(file, maxDim) {
  let blob = file, name = file.name || 'file';
  if (maxDim && /^image\//.test(file.type) && !/gif|svg/.test(file.type)) {
    try { const bm = await createImageBitmap(file); const sc = Math.min(1, maxDim / Math.max(bm.width, bm.height)); const c = document.createElement('canvas'); c.width = Math.round(bm.width * sc); c.height = Math.round(bm.height * sc); c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .85)); name = name.replace(/\.\w+$/, '') + '.jpg'; } catch {}
  }
  const r = await api('POST', '/api/upload?name=' + encodeURIComponent(name), blob, true); return r;
}
const fileKind = (p, mime) => { const x = (p || '').toLowerCase(); if (/\.(mp4|webm|mov|m4v)$/.test(x) || /^video/.test(mime || '')) return 'video'; if (/\.(jpg|jpeg|png|webp|gif)$/.test(x) || /^image/.test(mime || '')) return 'image'; if (/\.pdf$/.test(x)) return 'pdf'; return 'file'; };
// ---- روابط خارجية ----
const waPhone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = '20' + d.slice(1); return d; };
const waLink = (phone, text) => `https://wa.me/${waPhone(phone)}?text=${encodeURIComponent(text)}`;
const mapsLink = (loc, addr, name) => loc && /^https?:/.test(loc) ? loc : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loc || [name, addr].filter(Boolean).join(' '))}`;
function fillTpl(t, o) { return String(t || '').replace(/\{(\w+)\}/g, (_, k) => o[k] ?? ''); }
const coName = () => S.company?.trade_name || '';
// ---- Modal / Forms ----
function sheet(html, onMount) { const bg = document.createElement('div'); bg.className = 'sheetbg'; bg.innerHTML = `<div class="sheet">${html}</div>`; document.body.appendChild(bg); bg.addEventListener('mousedown', e => { if (e.target === bg) close(); }); const close = () => bg.remove(); onMount && onMount(bg.firstChild, close); return close; }
function optsOf(o) { return (o || []).map(x => typeof x === 'string' ? { v: x, l: x } : x); }
function fieldHtml(f, v) {
  const id = 'f_' + f.k; const val = v ?? '';
  if (f.type === 'textarea') return `<label class="f">${esc(f.label)}<textarea id="${id}">${esc(val)}</textarea></label>`;
  if (f.type === 'select') return `<label class="f">${esc(f.label)}<select id="${id}">${f.blank !== false ? '<option value="">—</option>' : ''}${optsOf(f.options).map(o => `<option value="${esc(o.v)}" ${String(o.v) === String(val) ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select></label>`;
  if (f.type === 'check') return `<label class="chk"><input type="checkbox" id="${id}" ${val ? 'checked' : ''}> ${esc(f.label)}</label>`;
  if (f.type === 'photo' || f.type === 'file') return `<label class="f">${esc(f.label)}${val && f.type === 'photo' ? `<div style="margin:6px 0"><img src="${esc(val)}" style="max-height:80px;border-radius:8px"></div>` : val ? `<div class="note">مرفق حاليًا: ${esc(String(val).split('/').pop())}</div>` : ''}<input type="file" id="${id}" ${f.type === 'photo' ? 'accept="image/*"' : f.accept ? `accept="${f.accept}"` : ''}></label>${f.camera ? `<label class="f">أو صوّر بالكاميرا<input type="file" id="${id}_cam" accept="image/*" capture="environment"></label>` : ''}`;
  const t = f.type === 'datetime' ? 'datetime-local' : f.type || 'text';
  return `<label class="f">${esc(f.label)}<input id="${id}" type="${t}" ${t === 'number' ? 'step="any" inputmode="decimal"' : ''} value="${esc(val)}" ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}></label>`;
}
function askForm({ title, fields, values = {}, submit = 'حفظ', extra = '', extraBind, danger }) {
  return new Promise(res => {
    let done = false; const fin = (v) => { if (!done) { done = true; res(v); } };
    const close = sheet(`<h3>${esc(title)}</h3><form id="frm">${fields.map(f => fieldHtml(f, values[f.k])).join('')}${extra}<div class="actions"><button class="btn pri" type="submit">${esc(submit)}</button><button class="btn" type="button" data-x>إلغاء</button>${danger ? `<button class="btn bad" type="button" data-del>${esc(danger)}</button>` : ''}</div></form>`, (el, cl) => {
      extraBind && extraBind(el);
      el.querySelector('[data-x]').onclick = () => { cl(); fin(null); };
      const dl = el.querySelector('[data-del]'); if (dl) dl.onclick = () => { cl(); fin({ __delete: true }); };
      el.querySelector('#frm').onsubmit = async (e) => {
        e.preventDefault(); const out = {}; const btn = el.querySelector('button[type=submit]'); btn.disabled = true;
        try {
          for (const f of fields) { const n = el.querySelector('#f_' + f.k); if (!n) continue;
            if (f.type === 'check') out[f.k] = n.checked ? 1 : 0;
            else if (f.type === 'photo' || f.type === 'file') { const fl = n.files[0] || el.querySelector('#f_' + f.k + '_cam')?.files[0]; if (fl) { const r = await upload(fl, f.type === 'photo' || /^image/.test(fl.type) ? 1400 : 0); out[f.k] = r.path; out[f.k + '__name'] = r.name; out[f.k + '__mime'] = fl.type; } else out[f.k] = values[f.k] ?? null; }
            else if (f.type === 'number') out[f.k] = n.value === '' ? null : Number(n.value);
            else out[f.k] = n.value === '' ? null : n.value;
            if (f.req && (out[f.k] === null || out[f.k] === '')) { toast('«' + f.label + '» مطلوب', true); btn.disabled = false; return; } }
          out.__el = el; cl(); fin(out);
        } catch (er) { toast(er.message, true); btn.disabled = false; }
      };
    });
    const bg = document.querySelector('.sheetbg:last-child'); const obs = new MutationObserver(() => { if (!document.body.contains(bg)) { obs.disconnect(); fin(null); } }); obs.observe(document.body, { childList: true });
  });
}
const confirmBox = (msg, ok = 'تأكيد') => new Promise(res => { let d = false; const f = (v) => { if (!d) { d = true; res(v); } }; sheet(`<h3>${esc(msg)}</h3><div class="actions"><button class="btn pri" data-y>${esc(ok)}</button><button class="btn" data-n>إلغاء</button></div>`, (el, cl) => { el.querySelector('[data-y]').onclick = () => { cl(); f(true); }; el.querySelector('[data-n]').onclick = () => { cl(); f(false); }; }); });
// ---- Router ----
const ROUTES = []; const ACT = {};
const route = (pat, fn, opt = {}) => ROUTES.push({ parts: pat.split('/').filter(Boolean), fn, ...opt });
let current = { hash: '', nav: '' };
async function render() {
  const h = location.hash || '#/home'; const parts = h.replace(/^#\//, '').split('/').filter(Boolean).map(decodeURIComponent);
  for (const r of ROUTES) { if (r.parts.length !== parts.length) continue; const p = []; let ok = true; r.parts.forEach((x, i) => { if (x.startsWith(':')) p.push(parts[i]); else if (x !== parts[i]) ok = false; }); if (!ok) continue;
    if (!S.user && !r.pub) { showLogin(); return; }
    try { const out = await r.fn(...p); if (out) draw(out, r); } catch (e) { draw({ title: 'خطأ', body: `<div class="empty">${esc(e.message)}</div>` }, r); } return; }
  location.hash = '#/home';
}
const TABS = [['home', 'الرئيسية', 'home'], ['clients', 'العملاء', 'users'], ['visits', 'الزيارات', 'cal'], ['scan', 'مسح', 'scan'], ['devices', 'الأجهزة', 'box'], ['money', 'الحسابات', 'coin'], ['more', 'المزيد', 'more']];
function draw(o, r) {
  const app = $('#app'); const pub = r.pub && !S.user; const top = !o.back;
  const logo = S.company?.logo_path ? `<img src="${esc(S.company.logo_path)}" alt="">` : '';
  app.innerHTML = `<div class="shell"><header class="top">${o.back ? `<button class="back" data-back>${ic('back')} رجوع</button>` : logo}<div class="tt"><b>${esc(o.title || S.settings.app_name || 'نظام الأجهزة الطبية')}</b><small>${esc(o.sub || (top ? coName() : ''))}</small></div>${o.right || ''}</header><main>${o.crumb ? `<div class="crumb">${o.crumb}</div>` : ''}${o.body || ''}</main>${pub ? '' : `<nav class="bottom noprint"><div class="in">${TABS.map(([k, l, i]) => k === 'scan' ? `<button class="scanbtn" data-go="#/scan" aria-label="${l}">${ic(i)}</button>` : `<button class="${(o.nav || 'home') === k ? 'on' : ''}" data-go="#/${k}">${ic(i)}<span>${l}</span></button>`).join('')}</div></nav>`}</div>`;
  window.scrollTo(0, 0); o.after && o.after($('main'));
}
document.addEventListener('click', async (e) => {
  const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); location.hash = g.dataset.go; return; }
  if (e.target.closest('[data-back]')) { history.length > 1 ? history.back() : (location.hash = '#/home'); return; }
  const a = e.target.closest('[data-act]'); if (a && ACT[a.dataset.act]) { e.preventDefault(); try { await ACT[a.dataset.act](a, a.dataset); } catch (er) { toast(er.message || 'حصل خطأ', true); } }
});
window.addEventListener('hashchange', render);
const refresh = () => render();
function tabsHtml(list, cur, act) { return `<div class="tabs">${list.map(([k, l]) => `<button class="${k === cur ? 'on' : ''}" data-act="${act}" data-k="${esc(k)}">${esc(l)}</button>`).join('')}</div>`; }
// ---- Login / theme ----
function setTheme(t) { document.documentElement.dataset.theme = t === 'dark' ? 'dark' : 'pastel'; localStorage.setItem('mds_theme', t); const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'dark' ? '#17181a' : '#a85d68'; }
function logout(silent) { localStorage.removeItem('mds_token'); S.token = null; S.user = null; S.cache = {}; if (!silent) location.hash = '#/home'; showLogin(); }
async function loadSession() {
  S.settings = await GET('/api/settings'); S.prefs = await GET('/api/preferences'); S.company = await GET('/api/company'); if (S.prefs.theme) setTheme(S.prefs.theme); document.title = S.settings.app_name || 'نظام الأجهزة الطبية';
}
async function showLogin() {
  const st = await GET('/api/state'); S.company = st.company; let sel = st.users[0]?.uuid;
  const logo = st.company?.logo_path ? `<img src="${esc(st.company.logo_path)}" alt="">` : '';
  const draw2 = () => { $('#app').innerHTML = `<div class="login">${logo}<h2 style="text-align:center;margin:0 0 4px">${esc(st.company?.trade_name || 'نظام الأجهزة الطبية')}</h2><p class="note" style="text-align:center">${st.has_users ? 'اختار المستخدم واكتب الـ PIN' : 'أول تشغيل: اعمل حساب المدير'}</p>
    ${st.has_users ? `<div class="userpick">${st.users.map(u => `<button class="${u.uuid === sel ? 'on' : ''}" data-u="${u.uuid}">${esc(u.name)} <small style="color:var(--ink3)">(${esc({ admin: 'مدير', accountant: 'محاسب', rep: 'مندوب', tech: 'فني' }[u.role] || u.role)})</small></button>`).join('')}</div>` : `<label class="f">اسم المدير<input id="lname" autocomplete="off"></label>`}
    <label class="f">${st.has_users ? 'PIN' : 'اختار PIN من 4 لـ 8 أرقام'}<input id="lpin" type="password" inputmode="numeric" autocomplete="off"></label><button class="btn pri" style="width:100%" id="lgo">${st.has_users ? 'دخول' : 'إنشاء الحساب'}</button></div>`;
    $('#app').querySelectorAll('[data-u]').forEach(b => b.onclick = () => { sel = b.dataset.u; draw2(); }); $('#lpin').onkeydown = (e) => e.key === 'Enter' && $('#lgo').click();
    $('#lgo').onclick = async () => { try { const r = st.has_users ? await POST('/api/login', { user_uuid: sel, pin: $('#lpin').value }) : await POST('/api/setup', { name: $('#lname').value, pin: $('#lpin').value }); S.token = r.token; localStorage.setItem('mds_token', r.token); await boot(); } catch (e) { toast(e.message, true); } }; };
  draw2();
}
async function boot() {
  if (S.token) { try { S.user = await GET('/api/me'); await loadSession(); } catch { S.user = null; } }
  if (!S.user) { const h = location.hash; if (/^#\/q\//.test(h)) { S.settings = {}; S.company = await GET('/api/company'); return render(); } return showLogin(); }
  render();
}
const isAdmin = () => S.user?.role === 'admin';
const canEdit = (t) => isAdmin() || ({ accountant: ['payments', 'installments', 'expenses', 'documents', 'quotations', 'followups', 'centers', 'contacts', 'branches'], rep: ['visits', 'visit_items', 'quotations', 'followups', 'centers', 'contacts', 'branches', 'attachments'], tech: ['visits', 'visit_items', 'maintenances', 'maintenance_parts', 'followups'] }[S.user?.role] || []).includes(t);
// قوائم اختيار جاهزة
const opt = (list, f = (x) => x.name) => list.map(x => ({ v: x.uuid, l: f(x) }));
function printNow() { setTimeout(() => window.print(), 100); }
function shareOrOpen(url, text) { if (navigator.share) { navigator.share({ title: text, url: location.origin + url }).catch(() => {}); } else window.open(waLink('', text + ' ' + location.origin + url), '_blank'); }
