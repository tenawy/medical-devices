(async function () {
  const t = localStorage.getItem('mds_theme'); if (t) setTheme(t);
  try { await initMode(); } catch (e) { document.getElementById('app').innerHTML = '<div style="padding:24px;text-align:center"><h3>تعذّر تشغيل النظام</h3><p>' + esc(e.message || '') + '</p></div>'; return; }
  if ('serviceWorker' in navigator) { try { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; if (LOCAL && !navigator.serviceWorker.controller) await new Promise(r => { navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }); setTimeout(r, 2500); }); } catch {} }
  boot();
})();
