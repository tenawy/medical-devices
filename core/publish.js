// النشر على GitHub Pages: بيولّد صفحة سجل لكل جهاز وبيرفعها بـ commit واحد لكل دفعة (عشان حد الـ builds على Pages).
(function (root, f) { const u = f(); if (typeof module === 'object' && module.exports) module.exports = u; else root.TMPublish = u; })(typeof self !== 'undefined' ? self : this, function () {
  function createPublisher(E) { // E: { q,q1,run,now,setting,P,Page,U }
    const { q, q1, run, now, setting, P, Page, U } = E; let timer = null, busy = false, last = { at: null, ok: null, error: null, commit: null };
    const cfg = () => ({ owner: setting('gh_owner', ''), repo: setting('gh_repo', ''), branch: setting('gh_branch', 'main') || 'main', token: setting('gh_token', ''), api: (setting('gh_api', '') || 'https://api.github.com').replace(/\/$/, ''), pages: (setting('pages_url', '') || '').replace(/\/$/, '') });
    const configured = () => { const c = cfg(); return !!(c.owner && c.repo && c.token); };
    const pagesBase = () => { const c = cfg(); if (c.pages) return c.pages; if (!c.owner || !c.repo) return ''; return c.repo.toLowerCase() === (c.owner + '.github.io').toLowerCase() ? `https://${c.owner}.github.io` : `https://${c.owner}.github.io/${c.repo}`; };
    const pageUrl = (slug) => { const b = pagesBase(); return b ? `${b}/d/${slug}/` : null; };
    async function gh(c, method, path, body) {
      const r = await fetch(`${c.api}/repos/${c.owner}/${c.repo}${path}`, { method, headers: { Authorization: 'Bearer ' + c.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch {}
      if (!r.ok && !(r.status === 404 && method === 'GET')) { const e = new Error(r.status === 401 ? 'التوكن مرفوض (401). اتأكد منه أو جدّده' : r.status === 403 || r.status === 429 ? 'GitHub رفض/حدّ الطلبات (' + r.status + '). جرّب بعد شوية' + (j?.message ? '' : '') : 'GitHub رد بخطأ ' + r.status + (j?.message ? ': ' + String(j.message).slice(0, 120) : '')); e.status = r.status; throw e; }
      return { status: r.status, json: j };
    }
    const dec = (b64) => new TextDecoder().decode(U.fromB64(String(b64).replace(/\n/g, '')));
    function remoteEvents(html) { const m = /<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html); if (!m) throw new Error('صفحة موجودة على GitHub بصيغة غير معروفة'); return JSON.parse(m[1]).events || []; }
    async function logoData() { try { const co = q1('SELECT logo_path FROM company_profile WHERE id=1'); const p = co?.logo_path; if (!p || !p.startsWith('/files/')) return null; const b = await P.files.read(p.slice(7)); if (!b || b.length > 60000) return null; const ext = p.split('.').pop().toLowerCase(); const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' }[ext]; return mime ? `data:${mime};base64,${U.toB64(b)}` : null; } catch { return null; } }
    function localEvents(sold) { return q('SELECT * FROM device_events WHERE sold_device_uuid=? ORDER BY at, uuid', sold); }
    const clean = (e) => Object.fromEntries(Page.EVENT_FIELDS.concat(['hash']).map(k => [k, e[k] === undefined ? null : e[k]]));
    async function buildOne(c, soldUuid, slug, logo) {
      const sd = q1('SELECT * FROM sold_devices WHERE uuid=?', soldUuid); if (!sd) throw new Error('الجهاز مش موجود');
      const dev = q1('SELECT name FROM devices WHERE uuid=?', sd.device_uuid), center = q1('SELECT name FROM centers WHERE uuid=?', sd.center_uuid), co = q1('SELECT trade_name, mobile FROM company_profile WHERE id=1');
      const path = `d/${slug}/index.html`; const ref = await gh(c, 'GET', `/contents/${path}?ref=${encodeURIComponent(c.branch)}`);
      const map = new Map();
      if (ref.status === 200 && ref.json?.content) { for (const e of remoteEvents(dec(ref.json.content))) { if (U.sha256(Page.canonical(e)) !== e.hash) throw new Error('سطر على الصفحة المنشورة بصمته غلط. اتوقف النشر للمراجعة'); map.set(e.uuid, clean(e)); } }
      const before = map.size;
      for (const e of localEvents(soldUuid)) { if (U.sha256(Page.canonical(e)) !== e.hash) throw new Error('سطر محلي بصمته غلط. اتوقف النشر'); const ex = map.get(e.uuid); if (ex && ex.hash !== e.hash) throw new Error('نفس السطر ببصمتين مختلفتين. اتوقف النشر'); if (!ex) map.set(e.uuid, clean(e)); }
      const events = [...map.values()].sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.uuid < b.uuid ? -1 : 1);
      const sale = events.filter(e => e.kind === 'sale').pop(); let wu = sd.warranty_until; try { if (sale?.details) { const d = JSON.parse(sale.details); if (d.warranty_until !== undefined) wu = d.warranty_until; } } catch {}
      const html = Page.buildPage({ company: { name: co?.trade_name || '', phone: co?.mobile || '', logo_data: logo }, device: { name: dev?.name || '', serial: sd.serial, sold_at: sd.sold_at, warranty_until: wu }, center: { name: center?.name || '' }, events, slug, generated_at: now() });
      return { path, html, count: events.length, added: events.length - before, same: ref.status === 200 && before === events.length };
    }
    async function flush() {
      if (busy) return { busy: true }; if (!configured()) return { skipped: 'not_configured' };
      const pend = q('SELECT sold_device_uuid u FROM publish_state WHERE pending=1'); if (!pend.length) return { pushed: 0 };
      busy = true; const c = cfg();
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const logo = await logoData(); const files = [], done = [], errs = [];
            for (const { u } of pend) { const pg = q1('SELECT slug FROM device_pages WHERE sold_device_uuid=?', u); if (!pg) continue; try { const b = await buildOne(c, u, pg.slug, logo); if (!b.same) files.push({ path: b.path, content: b.html }); done.push({ u, count: b.count }); } catch (e) { if (e.status) throw e; errs.push({ u, msg: e.message }); } }
            for (const e of errs) run('UPDATE publish_state SET last_error=? WHERE sold_device_uuid=?', e.msg, e.u);
            let commit = null;
            if (files.length) {
              const ref = await gh(c, 'GET', `/git/ref/heads/${encodeURIComponent(c.branch)}`); if (ref.status === 404) throw new Error('الفرع ' + c.branch + ' مش موجود في الريبو. ارفع التطبيق الأول');
              const head = ref.json.object.sha; const hc = await gh(c, 'GET', `/git/commits/${head}`);
              const tree = await gh(c, 'POST', '/git/trees', { base_tree: hc.json.tree.sha, tree: files.map(f => ({ path: f.path, mode: '100644', type: 'blob', content: f.content })) });
              const cm = await gh(c, 'POST', '/git/commits', { message: `سجل الأجهزة: تحديث ${files.length} صفحة`, tree: tree.json.sha, parents: [head] });
              await gh(c, 'PATCH', `/git/refs/heads/${encodeURIComponent(c.branch)}`, { sha: cm.json.sha, force: false }); commit = cm.json.sha;
            }
            for (const d of done) run('UPDATE publish_state SET pending=0, pushed_at=?, pushed_count=?, last_error=NULL WHERE sold_device_uuid=?', now(), d.count, d.u);
            last = { at: now(), ok: errs.length === 0, error: errs[0]?.msg || null, commit }; return { pushed: files.length, unchanged: done.length - files.length, errors: errs.length, commit };
          } catch (e) { if (attempt === 0 && e.status === 422) continue; throw e; }
        }
      } catch (e) { last = { at: now(), ok: false, error: e.message, commit: null }; for (const { u } of pend) run('UPDATE publish_state SET last_error=? WHERE sold_device_uuid=?', e.message, u); return { error: e.message }; }
      finally { busy = false; }
    }
    function kick(delay) { if (!configured()) return; if (!q1('SELECT 1 x FROM publish_state WHERE pending=1')) return; clearTimeout(timer); timer = setTimeout(() => { flush().catch(() => {}); }, delay ?? (P.publishDelay ?? 8000)); }
    async function test() { const c = cfg(); if (!configured()) throw new Error('كمّل بيانات GitHub (المستخدم، الريبو، التوكن)'); const r = await gh(c, 'GET', ''); if (r.status === 404) throw new Error('الريبو مش موجود أو التوكن مالوش صلاحية عليه'); const perm = r.json?.permissions; return { repo: r.json.full_name, private: r.json.private, push: perm ? !!perm.push : null, pages_url: pagesBase() }; }
    return { flush, kick, test, configured, pagesBase, pageUrl, status: () => ({ configured: configured(), pending: q1('SELECT COUNT(*) c FROM publish_state WHERE pending=1').c, with_error: q1("SELECT COUNT(*) c FROM publish_state WHERE pending=1 AND last_error IS NOT NULL").c, last, pages_base: pagesBase() }) };
  }
  return { createPublisher };
});
