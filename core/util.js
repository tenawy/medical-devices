// أدوات مشتركة بين السيرفر والمتصفح (بدون أي اعتماد على Node): SHA-256 / HMAC / Base64.
(function (root, f) { const u = f(); if (typeof module === 'object' && module.exports) module.exports = u; else root.TMUtil = u; })(typeof self !== 'undefined' ? self : this, function () {
  const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
  const utf8 = (s) => new TextEncoder().encode(s);
  function sha256bytes(data) {
    const l = data.length, nb = ((l + 9 + 63) >> 6) << 6, m = new Uint8Array(nb); m.set(data); m[l] = 0x80;
    const dv = new DataView(m.buffer); dv.setUint32(nb - 4, (l * 8) >>> 0); dv.setUint32(nb - 8, Math.floor(l / 0x20000000));
    let h0=0x6a09e667,h1=0xbb67ae85,h2=0x3c6ef372,h3=0xa54ff53a,h4=0x510e527f,h5=0x9b05688c,h6=0x1f83d9ab,h7=0x5be0cd19; const w = new Uint32Array(64);
    for (let o = 0; o < nb; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) { const a = w[i-15], b = w[i-2]; const s0 = ((a>>>7)|(a<<25))^((a>>>18)|(a<<14))^(a>>>3), s1 = ((b>>>17)|(b<<15))^((b>>>19)|(b<<13))^(b>>>10); w[i] = (w[i-16] + s0 + w[i-7] + s1) | 0; }
      let a=h0,b=h1,c=h2,d=h3,e=h4,f=h5,g=h6,h=h7;
      for (let i = 0; i < 64; i++) { const S1=((e>>>6)|(e<<26))^((e>>>11)|(e<<21))^((e>>>25)|(e<<7)), ch=(e&f)^(~e&g), t1=(h+S1+ch+K[i]+w[i])|0, S0=((a>>>2)|(a<<30))^((a>>>13)|(a<<19))^((a>>>22)|(a<<10)), mj=(a&b)^(a&c)^(b&c), t2=(S0+mj)|0; h=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0; }
      h0=(h0+a)|0;h1=(h1+b)|0;h2=(h2+c)|0;h3=(h3+d)|0;h4=(h4+e)|0;h5=(h5+f)|0;h6=(h6+g)|0;h7=(h7+h)|0;
    }
    const out = new Uint8Array(32), ov = new DataView(out.buffer); [h0,h1,h2,h3,h4,h5,h6,h7].forEach((x, i) => ov.setUint32(i * 4, x >>> 0)); return out;
  }
  const hex = (u8) => Array.from(u8, x => x.toString(16).padStart(2, '0')).join('');
  const sha256 = (s) => hex(sha256bytes(typeof s === 'string' ? utf8(s) : s));
  function hmacBytes(key, msg) { let k = typeof key === 'string' ? utf8(key) : key; if (k.length > 64) k = sha256bytes(k); const ip = new Uint8Array(64 + msg.length), op = new Uint8Array(96); for (let i = 0; i < 64; i++) { const x = k[i] || 0; ip[i] = x ^ 0x36; op[i] = x ^ 0x5c; } ip.set(msg, 64); op.set(sha256bytes(ip), 64); return sha256bytes(op); }
  const hmac = (key, s) => hex(hmacBytes(key, utf8(s)));
  // اشتقاق PIN: HMAC متكرر 4000 مرة مع salt (كافي لـ PIN قصير على جهاز محلي؛ مش بديل لقفل الجهاز نفسه)
  function pbkdf(pin, salt, n = 4000) { let u = hmacBytes(salt, utf8(pin)); let acc = Uint8Array.from(u); for (let i = 1; i < n; i++) { u = hmacBytes(pin, u); for (let j = 0; j < 32; j++) acc[j] ^= u[j]; } return hex(acc); }
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function toB64(u8) { let s = ''; const n = u8.length; for (let i = 0; i < n; i += 3) { const a = u8[i], b = u8[i+1], c = u8[i+2]; s += B64[a >> 2] + B64[((a & 3) << 4) | ((b ?? 0) >> 4)] + (i + 1 < n ? B64[((b & 15) << 2) | ((c ?? 0) >> 6)] : '=') + (i + 2 < n ? B64[c & 63] : '='); } return s; }
  function fromB64(s) { s = s.replace(/[^A-Za-z0-9+/]/g, ''); const out = new Uint8Array(Math.floor(s.length * 3 / 4)); let o = 0; for (let i = 0; i < s.length; i += 4) { const a = B64.indexOf(s[i]), b = B64.indexOf(s[i+1]), c = i + 2 < s.length ? B64.indexOf(s[i+2]) : -1, d = i + 3 < s.length ? B64.indexOf(s[i+3]) : -1; out[o++] = (a << 2) | (b >> 4); if (c >= 0) out[o++] = ((b & 15) << 4) | (c >> 2); if (d >= 0) out[o++] = ((c & 3) << 6) | d; } return out.slice(0, o); }
  const b64u = { enc: (str) => toB64(utf8(str)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), dec: (s) => new TextDecoder().decode(fromB64(s.replace(/-/g, '+').replace(/_/g, '/'))) };
  return { sha256, sha256bytes, hmac, pbkdf, toB64, fromB64, b64u, hex, utf8 };
});
