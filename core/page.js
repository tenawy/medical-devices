// صفحة سجل الجهاز العامة (HTML ثابت واحد، بدون سيرفر). بتتولّد من سجل الأحداث (للإضافة فقط) وبتتحقق من سلامة كل سطر في متصفح الدكتور.
(function (root, f) { const u = f(); if (typeof module === 'object' && module.exports) module.exports = u; else root.TMPage = u; })(typeof self !== 'undefined' ? self : this, function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EVENT_FIELDS = ['uuid', 'sold_device_uuid', 'at', 'kind', 'summary', 'amount', 'details', 'by_name', 'origin_device', 'ref_uuid'];
  const canonical = (e) => JSON.stringify(EVENT_FIELDS.map(k => e[k] === undefined ? null : e[k]));
  // data: { company:{name,phone,logo_data}, device:{name,serial,sold_at,warranty_until}, center:{name}, events:[...], slug, generated_at }
  function buildPage(data) {
    const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    const title = esc((data.device?.name || 'جهاز') + ' — سجل الجهاز');
    return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer"><title>${title}</title>
<style>
:root{--bg:#fafafa;--card:#fff;--ink:#171717;--mut:#6b6b6b;--line:rgba(23,23,23,.1);--ok:#16794a;--warn:#8a5a14;--bad:#b3261e;--acc:#9c5a52}
@media (prefers-color-scheme:dark){:root{--bg:#141415;--card:#19191b;--ink:#ededed;--mut:#a1a1a6;--line:rgba(237,237,237,.1);--acc:#d08a80;--ok:#4cc38a;--warn:#e0a94e;--bad:#ee7b74}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.7 system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif}
.w{max-width:640px;margin:0 auto;padding:16px 14px 40px}
header{display:flex;align-items:center;gap:12px;padding:6px 2px 14px}header img{width:48px;height:48px;border-radius:10px;object-fit:contain;background:#fff}
header b{display:block;font-size:17px}header a{color:var(--acc);text-decoration:none;font-size:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:12px}
h1{font-size:20px;margin:0 0 4px}.mut{color:var(--mut);font-size:14px}.row{display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-bottom:1px dashed var(--line)}.row:last-child{border:0}
.pill{display:inline-block;padding:2px 8px;border-radius:6px;font-size:14px;font-weight:500}.ok{background:color-mix(in srgb,var(--ok) 15%,transparent);color:var(--ok)}.warn{background:color-mix(in srgb,var(--warn) 15%,transparent);color:var(--warn)}.bad{background:color-mix(in srgb,var(--bad) 15%,transparent);color:var(--bad)}
h2{font-size:16px;margin:18px 4px 8px}
.ev{position:relative;padding:12px 14px;margin-bottom:10px;background:var(--card);border:1px solid var(--line);border-radius:12px;border-inline-start:3px solid var(--acc)}
.ev.maintenance{border-inline-start-color:var(--warn)}.ev.payment{border-inline-start-color:var(--ok)}.ev.note,.ev.correction{border-inline-start-color:var(--mut)}
.ev .t{display:flex;justify-content:space-between;gap:8px;font-size:13px;color:var(--mut)}.ev .s{margin-top:4px;white-space:pre-wrap}.ev .a{font-weight:500;margin-top:2px}
.ev .k{font-size:13px;font-weight:500;color:var(--acc)}.ev.payment .k{color:var(--ok)}.ev.maintenance .k{color:var(--warn)}
.ft{font-size:13px;color:var(--mut);margin-top:16px}.hash{direction:ltr;unicode-bidi:plaintext;font-family:ui-monospace,Menlo,monospace;font-size:12px;word-break:break-all}
</style></head><body><div class="w">
<header id="hd"></header>
<div class="card"><h1 id="dn"></h1><div class="mut" id="cn"></div><div style="margin:10px 0" id="wr"></div><div id="meta"></div></div>
<div class="card" id="tot" hidden></div>
<h2>سجل الجهاز (الأحدث أولًا)</h2><div id="list"></div>
<div class="ft"><div id="ver"></div><p>هذا السجل للإضافة فقط: الأسطر القديمة لا تُعدَّل ولا تُحذف، وأي تصحيح يُسجَّل كسطر جديد بتاريخه. كل سطر له بصمة رقمية (SHA-256) والصفحة بتتحقق منها بنفسها.</p><div class="mut" id="gen"></div></div>
</div>
<script type="application/json" id="data">${json}</script>
<script>
(function(){
var D=JSON.parse(document.getElementById('data').textContent),$=function(i){return document.getElementById(i)};
var F=${JSON.stringify(EVENT_FIELDS)};
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
var AR=function(n){return Number(n).toLocaleString('ar-EG')};
var fmt=function(iso){try{return new Date(iso).toLocaleString('ar-EG',{year:'numeric',month:'long',day:'numeric',hour:'numeric',minute:'2-digit'})}catch(e){return iso}};
var fmtD=function(iso){try{return new Date(iso).toLocaleDateString('ar-EG',{year:'numeric',month:'long',day:'numeric'})}catch(e){return iso}};
var KIND={sale:'بيع',maintenance:'صيانة',payment:'تحصيل',note:'ملاحظة',correction:'تصحيح (سطر جديد)'};
var c=D.company||{};
$('hd').innerHTML=(c.logo_data?'<img alt="" src="'+esc(c.logo_data)+'">':'')+'<div><b>'+esc(c.name||'')+'</b>'+(c.phone?'<a href="tel:'+esc(String(c.phone).replace(/[^+\\d]/g,''))+'">'+esc(c.phone)+'</a>':'')+'</div>';
var d=D.device||{};$('dn').textContent=d.name||'جهاز';$('cn').textContent=D.center&&D.center.name?('المركز: '+D.center.name):'';
var ev=(D.events||[]).slice().sort(function(a,b){return a.at<b.at?1:a.at>b.at?-1:(a.uuid<b.uuid?1:-1)});
var sale=ev.filter(function(e){return e.kind==='sale'}).pop();var wu=d.warranty_until;
var wr=$('wr');
if(wu){var left=Math.ceil((new Date(wu).getTime()-Date.now())/864e5);wr.innerHTML=left>0?'<span class="pill '+(left<=30?'warn':'ok')+'">الضمان ساري: متبقي '+AR(left)+' يوم</span> <span class="mut">(ينتهي '+esc(fmtD(wu))+')</span>':'<span class="pill bad">انتهى الضمان</span> <span class="mut">('+esc(fmtD(wu))+')</span>'}else{wr.innerHTML='<span class="pill warn">لا يوجد ضمان مسجّل</span>'}
var meta='';if(d.serial)meta+='<div class="row"><span>السيريال</span><b class="hash">'+esc(d.serial)+'</b></div>';if(d.sold_at)meta+='<div class="row"><span>تاريخ البيع</span><b>'+esc(fmtD(d.sold_at))+'</b></div>';
var docs={};ev.forEach(function(e){if(e.kind==='sale'&&e.details){try{var x=JSON.parse(e.details);if(x.document)meta+='<div class="row"><span>مستند البيع</span><b class="hash">'+esc(x.document)+'</b></div>'}catch(_){}}});
$('meta').innerHTML=meta;
var pay=ev.filter(function(e){return e.kind==='payment'&&e.amount}).reduce(function(s,e){return s+Number(e.amount)},0);
if(pay>0){$('tot').hidden=false;$('tot').innerHTML='<div class="row"><span>إجمالي المبالغ المحصّلة (على مستند البيع)</span><b>'+AR(pay)+' ج.م</b></div>'}
var html='';ev.forEach(function(e){var det={};try{det=e.details?JSON.parse(e.details):{}}catch(_){}
 html+='<div class="ev '+esc(e.kind)+'"><div class="t"><span>'+esc(fmt(e.at))+'</span><span class="k">'+esc(KIND[e.kind]||e.kind)+'</span></div><div class="s">'+esc(e.summary||'')+'</div>'+(e.amount?'<div class="a">'+AR(e.amount)+' ج.م</div>':'')+(det.document?'<div class="mut">مستند '+esc(det.document)+'</div>':'')+(det.parts&&det.parts.length?'<div class="mut">قطع غيار: '+esc(det.parts.join('، '))+'</div>':'')+(e.by_name?'<div class="mut">بواسطة: '+esc(e.by_name)+'</div>':'')+'</div>'});
$('list').innerHTML=html||'<div class="mut">لا توجد أحداث بعد.</div>';
$('gen').textContent='آخر تحديث للصفحة: '+fmt(D.generated_at);
// تحقق البصمات
function hex(buf){return Array.from(new Uint8Array(buf)).map(function(x){return ('0'+x.toString(16)).slice(-2)}).join('')}
async function sha(s){return hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))}
(async function(){var v=$('ver');if(!(window.crypto&&crypto.subtle)){v.textContent='التحقق التلقائي غير متاح في هذا المتصفح.';return}
 try{var bad=0,all=[];for(var i=0;i<ev.length;i++){var e=ev[i];var h=await sha(JSON.stringify(F.map(function(k){return e[k]===undefined?null:e[k]})));if(h!==e.hash)bad++;all.push(e.hash)}
  all.sort();var fp=(await sha(all.join('|'))).slice(0,16);
  v.innerHTML=bad?'<span class="pill bad">تحذير: '+AR(bad)+' سطر بصمته لا تطابق</span>':'<span class="pill ok">تم التحقق من سلامة '+AR(ev.length)+' سطر</span>';
  v.innerHTML+=' <span class="mut">بصمة السجل: </span><span class="hash">'+fp+'</span>'}catch(_){v.textContent='تعذّر التحقق.'}})();
})();
</script></body></html>`;
  }
  return { buildPage, canonical, EVENT_FIELDS };
});
