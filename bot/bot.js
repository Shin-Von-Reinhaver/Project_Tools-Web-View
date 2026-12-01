'use strict';
/* WhatsApp Bot (satu berkas). Modul-modul di bawah dimuat malas lewat makeLoader(), perilakunya sama seperti berkas terpisah.
 * Jalankan: node bot.js   |   Tes memakai: require('./bot').makeLoader()('nama-modul')
 * Isi: config, db, tools, media, reminders, menu, commands, handler, whatsapp, server, pair, tunnel, index */
const nodeRequire = require;
const defs = {};
function makeLoader() {
  const cache = {};
  function load(name) {
    if (cache[name]) return cache[name].exports;
    if (!defs[name]) throw new Error('modul bot tidak ada: ' + name);
    const module = cache[name] = { exports: {} };
    defs[name](module, module.exports, (id) => (/^\.\//.test(id) ? load(id.slice(2)) : nodeRequire(id)));
    return module.exports;
  }
  return load;
}

/* ======================= config ======================= */
defs.config = function (module, exports, require) {const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

(function loadEnv() {
  const f = path.join(__dirname, '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
})();

const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
const digits = (s) => String(s || '').replace(/\D/g, '');
const dataDir = env('DATA_DIR', path.join(__dirname, 'data'));

/** Kunci API: dari .env, atau dibuat otomatis sekali lalu disimpan di data/config.json. */
function loadKey() {
  const given = env('OWNER_TOKEN', '');
  if (given) return given;
  const f = path.join(dataDir, 'config.json');
  try {
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (j.token && j.token.length >= 16) return j.token;
  } catch (_) { /* belum ada */ }
  const token = crypto.randomBytes(18).toString('base64url');
  try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(f, JSON.stringify({ token })); } catch (_) { /* tetap dipakai di memori */ }
  return token;
}

const ownerNumbers = env('OWNER_NUMBER', '').split(',').map(digits).filter(Boolean);
const port = parseInt(env('PORT', '3000'), 10);

module.exports = {
  botName: env('BOT_NAME', 'Shin Bot'),
  prefix: env('PREFIX', '.'),
  ownerNumbers,
  // Tanpa OWNER_NUMBER, nomor yang ditautkan ke bot otomatis menjadi pemilik.
  autoOwner: ownerNumbers.length === 0,
  ownerName: env('OWNER_NAME', 'Creator'),
  ownerToken: loadKey(),
  port,
  publicUrl: env('PUBLIC_URL', '').replace(/\/+$/, ''),
  panelUrl: env('PANEL_URL', '').replace(/\/+$/, ''),
  // API situs (worker.mjs): unggah berkas, pemendek tautan, kurs. Tanpa pairing/panel; ganti WEB_API bila situsmu beda alamat.
  webApi: env('WEB_API', 'https://tools-web-view.shin-von-reinhaver.workers.dev').replace(/\/+$/, ''),
  webApiKey: env('WEB_API_KEY', ''),
  tunnel: env('TUNNEL', '0') === '1',
  pairNumber: digits(env('PAIR_NUMBER', '')),
  isTermux: !!process.env.TERMUX_VERSION || /com\.termux/.test(process.env.PREFIX || ''),
  openBrowser: env('OPEN_BROWSER', '1') === '1',
  allowedOrigin: env('ALLOWED_ORIGIN', '*').split(',').map((s) => s.trim()).filter(Boolean),
  allowSelf: env('ALLOW_SELF', '0') === '1',
  serveStatic: env('SERVE_STATIC', '1') === '1',
  stickerPack: env('STICKER_PACK', 'Shin Bot'),
  stickerAuthor: env('STICKER_AUTHOR', 'Shin Von Reinhaver'),
  authDir: path.join(__dirname, 'auth'),
  dataDir,
  rootDir: path.join(__dirname, '..'),
  cooldownMs: 3000,
  digits,
};
};

/* ======================= webapi ======================= */
defs.webapi = function (module, exports, require) {
/* Klien API situs (worker.mjs). Alamat dari WEB_API; tidak perlu kunci, pairing, panel, atau tunnel. */
const cfg = require('./config');
async function call(path, init = {}, ms = 30000) {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms);
  let res;
  try {
    res = await fetch(cfg.webApi + path, { ...init, signal: ctl.signal, headers: { ...(cfg.webApiKey ? { Authorization: 'Bearer ' + cfg.webApiKey } : {}), ...(init.headers || {}) } });
  } catch (e) {
    throw new Error(e && e.name === 'AbortError' ? 'API web tidak merespons (waktu habis)' : 'API web tidak bisa dihubungi');
  } finally { clearTimeout(tm); }
  let j = null; try { j = await res.json(); } catch (e) { /* bukan JSON */ }
  if (!res.ok || !j || j.ok === false) throw new Error((j && j.error) || 'API web gagal (' + res.status + ')');
  return j;
}
async function upload(buffer, name, mime, temp) {
  const fd = new FormData(); fd.append('file', new Blob([buffer], { type: mime || 'application/octet-stream' }), name || 'file');
  return (await call('/api/upload' + (temp ? '?temp=' + encodeURIComponent(temp) : ''), { method: 'POST', body: fd }, 60000)).url;
}
const short = async (url) => (await call('/api/short?url=' + encodeURIComponent(url))).short;
const rates = async (base) => (await call('/api/kurs?base=' + encodeURIComponent(base || 'USD'), {}, 6000)).rates;
module.exports = { call, upload, short, rates };
};

/* ======================= db ======================= */
defs.db = function (module, exports, require) {const fs = require('fs');
const path = require('path');
const cfg = require('./config');

const file = path.join(cfg.dataDir, 'db.json');
const base = { mode: 'public', banned: [], users: {}, reminders: [], stats: { commands: 0, byCommand: {} } };
let data = JSON.parse(JSON.stringify(base));
let timer = null;

function load() {
  try {
    fs.mkdirSync(cfg.dataDir, { recursive: true });
    if (fs.existsSync(file)) data = Object.assign({}, base, JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (e) {
    console.error('[db] gagal memuat, memakai data kosong:', e.message);
  }
  return data;
}
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      fs.mkdirSync(cfg.dataDir, { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(data));
      fs.renameSync(file + '.tmp', file);
    } catch (e) { console.error('[db] gagal menyimpan:', e.message); }
  }, 400);
}
const get = () => data;
function touchUser(num, name) {
  const u = data.users[num] || (data.users[num] = { first: Date.now(), count: 0 });
  u.last = Date.now(); u.count++; if (name) u.name = name;
  save();
}
function countCommand(name) {
  data.stats.commands++;
  data.stats.byCommand[name] = (data.stats.byCommand[name] || 0) + 1;
  save();
}
module.exports = { load, save, get, touchUser, countCommand, _reset: () => { data = JSON.parse(JSON.stringify(base)); } };
};

/* ======================= tools ======================= */
defs.tools = function (module, exports, require) {/**
 * Padanan alat web (utilitas, teks, dev) untuk bot WhatsApp.
 * Semua fungsi murni (tanpa I/O) supaya mudah diuji. Galat dilempar sebagai Error berpesan Indonesia.
 */
const crypto = require('crypto');

const nf = (n, d = 2) => (Number.isFinite(n) ? new Intl.NumberFormat('id-ID', { maximumFractionDigits: d }).format(n) : '—');
const rp = (n) => 'Rp ' + nf(Math.round(n), 0);
const fail = (m) => { throw new Error(m); };

/** "300jt", "2,5 juta", "150rb", "1.5m" -> angka. Titik/koma dianggap desimal bila ada sufiks. */
function parseAmount(s) {
  const t = String(s ?? '').trim().toLowerCase().replace(/^rp\.?\s*/, '').replace(/\s+/g, '');
  const m = /^([\d.,]+)(rb|ribu|k|jt|juta|m|miliar|b|t|triliun)?$/.exec(t);
  if (!m) fail(`"${s}" bukan angka. Contoh: 250000, 250rb, 3jt, 1,5m`);
  const mult = { rb: 1e3, ribu: 1e3, k: 1e3, jt: 1e6, juta: 1e6, m: 1e9, miliar: 1e9, b: 1e9, t: 1e12, triliun: 1e12 }[m[2]] || 1;
  let num = m[1];
  if (mult === 1) {
    // tanpa sufiks: "250.000" = ribuan, "2,5" = desimal
    num = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(num) ? num.replace(/\./g, '').replace(',', '.') : num.replace(/,/g, '.');
  } else num = num.replace(',', '.');
  const v = parseFloat(num);
  if (!Number.isFinite(v)) fail(`"${s}" bukan angka.`);
  return v * mult;
}
const parseNum = (s) => { const v = parseFloat(String(s ?? '').replace('%', '').replace(',', '.')); if (!Number.isFinite(v)) fail(`"${s}" bukan angka.`); return v; };

/* ======================= Kalkulator ilmiah ======================= */
function calc(expr, deg = true) {
  let src = String(expr).toLowerCase().replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/\s+/g, ' ').trim();
  if (!src || src.length > 120) fail('Ekspresi kosong atau terlalu panjang');
  src = src.replace(/(\d),(\d)/g, '$1.$2').replace(/(\d) mod (\d)/g, '$1 mod $2');
  const toks = [];
  const re = /\s*(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[a-z]+|\*\*|[-+*/^%!()])/gy;
  let m, last = 0;
  while ((m = re.exec(src))) { toks.push(m[1]); last = re.lastIndex; }
  if (src.slice(last).trim()) fail('Karakter tidak dikenal: ' + src.slice(last).trim()[0]);
  let p = 0;
  const pk = () => toks[p], nx = () => toks[p++];
  const rad = (x) => (deg ? x * Math.PI / 180 : x), back = (x) => (deg ? x * 180 / Math.PI : x);
  const fact = (n) => { if (n < 0 || n !== Math.floor(n) || n > 170) fail('Faktorial hanya untuk bilangan bulat 0–170'); let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
  const F = { sin: (x) => Math.sin(rad(x)), cos: (x) => Math.cos(rad(x)), tan: (x) => Math.tan(rad(x)), asin: (x) => back(Math.asin(x)), acos: (x) => back(Math.acos(x)), atan: (x) => back(Math.atan(x)),
    sqrt: Math.sqrt, ln: Math.log, log: Math.log10, abs: Math.abs, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, round: Math.round, fact };
  const C = { pi: Math.PI, e: Math.E };
  const isVal = (t) => t !== undefined && (/^[\d.]/.test(t) || /^[a-z]/.test(t) && t !== 'mod' || t === '(');
  function ex() { let v = tm(); while (pk() === '+' || pk() === '-') { const o = nx(), r = tm(); v = o === '+' ? v + r : v - r; } return v; }
  function tm() {
    let v = un();
    while (pk() === '*' || pk() === '/' || pk() === 'mod' || isVal(pk())) {
      if (pk() === '*' || pk() === '/') { const o = nx(), r = un(); v = o === '*' ? v * r : v / r; }
      else if (pk() === 'mod') { nx(); v = v % un(); } else v *= un();
    }
    return v;
  }
  function un() { if (pk() === '-') { nx(); return -un(); } if (pk() === '+') { nx(); return un(); } return pw(); }
  function pw() { const b = po(); if (pk() === '^' || pk() === '**') { nx(); return Math.pow(b, un()); } return b; }
  function po() { let v = pr(); while (pk() === '!' || pk() === '%') { v = nx() === '!' ? fact(v) : v / 100; } return v; }
  function pr() {
    const t = nx();
    if (t === undefined) fail('Ekspresi belum lengkap');
    if (t === '(') { const v = ex(); if (nx() !== ')') fail('Kurung tidak seimbang'); return v; }
    if (/^[\d.]/.test(t)) { const v = parseFloat(t); if (!Number.isFinite(v)) fail('Angka tidak valid'); return v; }
    if (t in C) return C[t];
    if (t in F) { const a = pr(); return F[t](a); }
    return fail('Tidak dikenal: ' + t);
  }
  const v = ex();
  if (p < toks.length) fail('Ekspresi tidak lengkap di dekat "' + toks[p] + '"');
  if (!Number.isFinite(v)) fail('Hasil tidak terdefinisi');
  return Math.abs(v) < 1e-12 ? 0 : v;
}
const fmtCalc = (v) => { const r = Number(v.toPrecision(12)); return Math.abs(r) >= 1e15 || (Math.abs(r) < 1e-6 && r !== 0) ? r.toExponential(6) : nf(r, 10); };

/* ======================= Satuan ======================= */
const U = { panjang: [['mm', .001], ['cm', .01], ['m', 1], ['km', 1000], ['inch', .0254], ['ft', .3048], ['yard', .9144], ['mile', 1609.344]],
  massa: [['mg', 1e-6], ['g', .001], ['kg', 1], ['ton', 1000], ['oz', .028349523], ['lb', .45359237]],
  volume: [['ml', .001], ['l', 1], ['m³', 1000], ['tsp', .00492892], ['tbsp', .0147868], ['cup', .2365882], ['gal', 3.785411784]],
  luas: [['cm²', 1e-4], ['m²', 1], ['ha', 1e4], ['km²', 1e6], ['ft²', .09290304], ['acre', 4046.8564]],
  kecepatan: [['m/s', 1], ['km/h', 1 / 3.6], ['mph', .44704], ['knot', .514444]],
  data: [['bit', .125], ['b', 1], ['kb', 1024], ['mb', 1048576], ['gb', 1073741824], ['tb', 1099511627776]],
  waktu: [['ms', .001], ['s', 1], ['min', 60], ['jam', 3600], ['hari', 86400], ['minggu', 604800], ['tahun', 31557600]],
  tekanan: [['pa', 1], ['kpa', 1000], ['bar', 1e5], ['psi', 6894.757], ['atm', 101325]],
  suhu: [['°c', 0], ['°f', 0], ['k', 0]] };
const UALIAS = { milimeter: 'mm', centimeter: 'cm', meter: 'm', kilometer: 'km', inci: 'inch', in: 'inch', feet: 'ft', kaki: 'ft', yd: 'yard', mil: 'mile', miles: 'mile', miligram: 'mg', gram: 'g', gr: 'g', kilogram: 'kg', ons: 'ton', pound: 'lb', lbs: 'lb',
  liter: 'l', mililiter: 'ml', m3: 'm³', galon: 'gal', cm2: 'cm²', m2: 'm²', km2: 'km²', hektar: 'ha', ft2: 'ft²', kmh: 'km/h', 'km/jam': 'km/h', kph: 'km/h', ms: 'ms', mps: 'm/s', knots: 'knot', byte: 'b', kib: 'kb', mib: 'mb', gib: 'gb', tib: 'tb',
  detik: 's', sec: 's', menit: 'min', hour: 'jam', hr: 'jam', day: 'hari', week: 'minggu', year: 'tahun', thn: 'tahun', c: '°c', celsius: '°c', celcius: '°c', '°': '°c', f: '°f', fahrenheit: '°f', kelvin: 'k', kpa: 'kpa', mbar: 'bar' };
const TC = { '°c': [(x) => x, (x) => x], '°f': [(x) => (x - 32) * 5 / 9, (x) => x * 9 / 5 + 32], k: [(x) => x - 273.15, (x) => x + 273.15] };
const normU = (u) => { const k = String(u).toLowerCase().replace(/^°?/, (m) => m); return UALIAS[k] || k; };
function convert(value, from, to) {
  const f = normU(from), t = normU(to);
  for (const [cat, list] of Object.entries(U)) {
    const a = list.find((x) => x[0] === f), b = list.find((x) => x[0] === t);
    if (a && b) {
      const r = cat === 'suhu' ? TC[t][1](TC[f][0](value)) : value * a[1] / b[1];
      return { cat, result: r, from: f, to: t };
    }
  }
  const known = Object.values(U).flat().map((x) => x[0]).join(', ');
  return fail(`Satuan "${from}" ke "${to}" tidak cocok. Satuan tersedia: ${known}`);
}

/* ======================= Persen, diskon, margin ======================= */
function persen(args) {
  const t = args.join(' ').toLowerCase();
  let m;
  if ((m = /^([\d.,]+)\s*%\s*(?:dari|of)\s*([\d.,]+[a-z]*)$/.exec(t))) { const x = parseNum(m[1]), y = parseAmount(m[2]); return `${nf(x)}% dari ${nf(y)} = *${nf(x / 100 * y, 4)}*`; }
  if ((m = /^([\d.,]+)\s*(?:dari|of)\s*([\d.,]+[a-z]*)$/.exec(t))) { const x = parseNum(m[1]), y = parseAmount(m[2]); if (!y) fail('Pembagi tidak boleh nol'); return `${nf(x)} adalah *${nf(x / y * 100, 4)}%* dari ${nf(y)}`; }
  if ((m = /^([\d.,]+[a-z]*)\s*(?:ke|->|→|jadi|menjadi)\s*([\d.,]+[a-z]*)$/.exec(t))) {
    const a = parseAmount(m[1]), b = parseAmount(m[2]); if (!a) fail('Nilai awal tidak boleh nol');
    const c = (b - a) / a * 100; return `${nf(a)} → ${nf(b)}: ${c >= 0 ? 'naik' : 'turun'} *${nf(Math.abs(c), 4)}%* (selisih ${nf(b - a, 4)})`;
  }
  return fail('Contoh:\n• persen 15% dari 200\n• persen 25 dari 200\n• persen 80 ke 100');
}
function diskon(args) {
  if (args.length < 2) fail('Contoh: diskon 250000 30 10 11\n(harga, diskon %, diskon tambahan % [opsional], PPN % [opsional])');
  const p = parseAmount(args[0]), d1 = parseNum(args[1]), d2 = args[2] ? parseNum(args[2]) : 0, tax = args[3] ? parseNum(args[3]) : 0;
  const after = p * (1 - d1 / 100) * (1 - d2 / 100), fin = after * (1 + tax / 100);
  return [`💰 Harga awal: ${rp(p)}`, `🏷️ Setelah diskon: ${rp(after)}`, tax ? `🧾 PPN ${nf(tax)}%: ${rp(fin - after)}` : null, `✅ *Harga akhir: ${rp(fin)}*`,
    `💸 Hemat: ${rp(p - after)} (diskon efektif ${nf(p ? (1 - after / p) * 100 : 0)}%)`].filter(Boolean).join('\n');
}
function margin(args) {
  if (args.length < 2) fail('Contoh: margin 70000 100000 (modal, harga jual)');
  const c = parseAmount(args[0]), s = parseAmount(args[1]);
  return `Laba: *${rp(s - c)}*\nMargin: ${s ? nf((s - c) / s * 100) : '—'}%\nMarkup: ${c ? nf((s - c) / c * 100) : '—'}%`;
}

/* ======================= Cicilan, tabungan, tagihan, BMI ======================= */
function cicilan(args) {
  if (args.length < 3) fail('Contoh: cicilan 300jt 9 120 (pinjaman, bunga %/tahun, bulan). Tambah "flat" untuk bunga flat.');
  const p = parseAmount(args[0]), rt = parseNum(args[1]) / 100, m = Math.round(parseNum(args[2]));
  if (m < 1 || m > 600) fail('Tenor 1–600 bulan');
  const flat = /flat/i.test(args.slice(3).join(' '));
  let pay, tot;
  if (flat) { const intr = p * rt * m / 12; pay = (p + intr) / m; tot = p + intr; }
  else { const i = rt / 12; pay = i ? p * i / (1 - Math.pow(1 + i, -m)) : p / m; tot = pay * m; }
  return `🏦 *Cicilan ${flat ? 'flat' : 'anuitas'}*\nPinjaman: ${rp(p)} · ${nf(rt * 100)}%/thn · ${m} bulan\n\n📅 Per bulan: *${rp(pay)}*\n💵 Total bayar: ${rp(tot)}\n📈 Total bunga: ${rp(tot - p)}`;
}
function tabungan(args) {
  if (args.length < 4) fail('Contoh: tabungan 10jt 1jt 6 10 (setoran awal, setoran bulanan, bunga %/tahun, tahun)');
  const P = parseAmount(args[0]), M = parseAmount(args[1]), i = parseNum(args[2]) / 100 / 12, y = Math.round(parseNum(args[3]));
  if (y < 1 || y > 80) fail('Jangka waktu 1–80 tahun');
  let bal = P, dep = P;
  for (let k = 1; k <= y * 12; k++) { bal = bal * (1 + i) + M; dep += M; }
  return `🐖 *Tabungan ${y} tahun*\nNilai akhir: *${rp(bal)}*\nTotal setoran: ${rp(dep)}\nHasil bunga: ${rp(bal - dep)}`;
}
function bagi(args) {
  if (args.length < 2) fail('Contoh: bagi 450rb 4 5 10 (subtotal, jumlah orang, service %, pajak %, tip % opsional)');
  const s = parseAmount(args[0]), n = Math.max(1, Math.round(parseNum(args[1]))), svc = args[2] ? parseNum(args[2]) : 0, tax = args[3] ? parseNum(args[3]) : 0, tip = args[4] ? parseNum(args[4]) : 0;
  const tot = s * (1 + svc / 100) * (1 + tax / 100) + s * tip / 100, per = Math.ceil(tot / n / 500) * 500;
  return `🍽️ *Patungan ${n} orang*\nTotal tagihan: ${rp(tot)}\n👤 *Per orang: ${rp(per)}* (dibulatkan 500)\nDibayar semua: ${rp(per * n)} (lebih ${rp(per * n - tot)})`;
}
function bmi(args) {
  if (args.length < 2) fail('Contoh: bmi 165 60 25 p (tinggi cm, berat kg, umur, p=pria / w=wanita)');
  const H = parseNum(args[0]), W = parseNum(args[1]), A = args[2] ? parseNum(args[2]) : 25, male = !/^(w|wanita|f|perempuan|cewek)/i.test(args[3] || 'p');
  if (H < 50 || H > 260 || W < 10 || W > 500) fail('Tinggi 50–260 cm dan berat 10–500 kg');
  const m = H / 100, v = W / (m * m), cat = v < 18.5 ? 'Kurus' : v < 23 ? 'Normal' : v < 25 ? 'Berat badan lebih' : 'Obesitas';
  const bmr = 10 * W + 6.25 * H - 5 * A + (male ? 5 : -161);
  return `❤️ *BMI ${nf(v, 1)}* · ${cat}\nBerat sehat: ${nf(18.5 * m * m, 1)}–${nf(22.9 * m * m, 1)} kg\nBMR: ${nf(bmr, 0)} kkal\nKalori/hari: ${nf(bmr * 1.2, 0)} (jarang olahraga) · ${nf(bmr * 1.375, 0)} (ringan) · ${nf(bmr * 1.55, 0)} (sedang)\nAir minum: ${nf(W * .035, 1)} L/hari\n_Standar Asia-Pasifik, bukan diagnosis medis._`;
}

/* ======================= Kata sandi ======================= */
const WORDS = 'angin awan batu bulan cahaya danau elang fajar gunung hujan ikan jalan kabut laut madu nasi ombak padi pelangi pohon pulau rumah sawah senja sungai tanah timur udara'.split(' ');
const rint = (n) => crypto.randomInt(n);
function sandi(args) {
  const mode = (args.find((a) => /^(pin|frasa|kata)$/i.test(a)) || 'sandi').toLowerCase();
  const len = parseInt(args.find((a) => /^\d+$/.test(a)), 10);
  const out = [];
  for (let k = 0; k < 3; k++) {
    if (mode === 'pin') { const n = Math.min(12, Math.max(4, len || 6)); out.push(Array.from({ length: n }, () => rint(10)).join('')); }
    else if (mode === 'frasa' || mode === 'kata') { const n = Math.min(12, Math.max(4, len || 5)); out.push(Array.from({ length: n }, () => WORDS[rint(WORDS.length)]).join('-')); }
    else {
      const n = Math.min(64, Math.max(8, len || 16)), pools = ['abcdefghjkmnpqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!@#$%^&*-_+='];
      const chars = pools.map((p) => p[rint(p.length)]), all = pools.join('');
      while (chars.length < n) chars.push(all[rint(all.length)]);
      for (let i = chars.length - 1; i > 0; i--) { const j = rint(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
      out.push(chars.join(''));
    }
  }
  return `🔐 *${mode === 'pin' ? 'PIN' : mode === 'sandi' ? 'Kata sandi' : 'Frasa sandi'}* (dibuat acak aman)\n` + out.map((x) => '`' + x + '`').join('\n') + '\n_Salin salah satu, lalu hapus pesan ini._';
}

/* ======================= Tanggal ======================= */
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'], PASARAN = ['Legi', 'Pahing', 'Pon', 'Wage', 'Kliwon'];
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const wibNow = () => new Date(Date.now() + 7 * 3600000);
function parseDate(s) {
  const t = String(s || '').trim().toLowerCase();
  if (t === 'hari' || t === 'sekarang' || t === 'today' || t === 'hariini') { const n = wibNow(); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate())); }
  let y, mo, d, m;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t))) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t))) [d, mo, y] = [+m[1], +m[2], +m[3]];
  else return fail(`Tanggal "${s}" tidak dikenali. Pakai 2000-01-31 atau 31-01-2000 (atau "hari").`);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) fail(`Tanggal ${s} tidak ada di kalender.`);
  return dt;
}
const fmtDate = (d) => `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
const dayN = (d) => Math.round(d.getTime() / 86400000);
const weton = (d) => `${DAYS[d.getUTCDay()]} ${PASARAN[(((dayN(d) + 3) % 5) + 5) % 5]}`;
function ymd(a, b) { // selisih tahun, bulan, hari (a <= b)
  let y = b.getUTCFullYear() - a.getUTCFullYear(), m = b.getUTCMonth() - a.getUTCMonth(), d = b.getUTCDate() - a.getUTCDate();
  if (d < 0) { m--; d += new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), 0)).getUTCDate(); }
  if (m < 0) { y--; m += 12; }
  return { y, m, d };
}
function selisih(args) {
  if (args.length < 2) fail('Contoh: selisih 2024-01-01 2024-12-31');
  let a = parseDate(args[0]), b = parseDate(args[1]); if (a > b) [a, b] = [b, a];
  const r = ymd(a, b), days = dayN(b) - dayN(a);
  return `📆 ${fmtDate(a)} → ${fmtDate(b)}\n*${days} hari* (${nf(days / 7, 1)} minggu)\n= ${r.y} tahun ${r.m} bulan ${r.d} hari`;
}
function umur(args) {
  const b = parseDate(args[0] || fail('Contoh: umur 2000-01-31')), n = parseDate('hari');
  if (b > n) fail('Tanggal lahir di masa depan.');
  const r = ymd(b, n);
  let nxt = new Date(Date.UTC(n.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate())); if (nxt < n) nxt = new Date(Date.UTC(n.getUTCFullYear() + 1, b.getUTCMonth(), b.getUTCDate()));
  return `🎂 Lahir ${fmtDate(b)}\nUmur: *${r.y} tahun ${r.m} bulan ${r.d} hari*\nTotal ${dayN(n) - dayN(b)} hari · ulang tahun berikutnya ${dayN(nxt) - dayN(n)} hari lagi\nWeton: ${weton(b)}`;
}
function tanggalTambah(args) {
  if (args.length < 2) fail('Contoh: tambahhari 2024-01-01 30 (boleh negatif)');
  const d = parseDate(args[0]), n = Math.round(parseNum(args[1]));
  if (Math.abs(n) > 365000) fail('Terlalu jauh.');
  const r = new Date(d.getTime() + n * 86400000);
  return `${fmtDate(d)} ${n >= 0 ? '+' : '−'} ${Math.abs(n)} hari = *${fmtDate(r)}*`;
}
const wetonCmd = (args) => { const d = parseDate(args[0] || 'hari'); return `🌙 ${fmtDate(d)}\nWeton: *${weton(d)}*`; };

/* ======================= Acak & tim ======================= */
function shuffle(a) { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = rint(i + 1); [r[i], r[j]] = [r[j], r[i]]; } return r; }
const splitList = (s) => String(s).split(/\n|,|;|\|/).map((x) => x.trim()).filter(Boolean);
function tim(args, text) {
  const n = parseInt(args[0], 10);
  const names = splitList(text.replace(/^\s*\d+\s*/, ''));
  if (!n || n < 2 || names.length < n) fail('Contoh: tim 2 Ani, Budi, Cici, Dedi (jumlah tim lalu daftar nama)');
  const teams = Array.from({ length: n }, () => []);
  shuffle(names).forEach((x, i) => teams[i % n].push(x));
  return teams.map((t, i) => `*Tim ${i + 1}* (${t.length})\n` + t.map((x) => '• ' + x).join('\n')).join('\n\n');
}
const acak = (text) => { const l = splitList(text); if (l.length < 2) fail('Contoh: acak a, b, c, d'); return '🔀 ' + shuffle(l).map((x, i) => `${i + 1}. ${x}`).join('\n'); };

/* ======================= Teks ======================= */
function terbilangID(n) {
  const sat = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
  const f = (x) => {
    if (x < 12) return sat[x];
    if (x < 20) return f(x - 10) + ' belas';
    if (x < 100) return f(Math.floor(x / 10)) + ' puluh' + (x % 10 ? ' ' + f(x % 10) : '');
    if (x < 200) return 'seratus' + (x > 100 ? ' ' + f(x - 100) : '');
    if (x < 1000) return f(Math.floor(x / 100)) + ' ratus' + (x % 100 ? ' ' + f(x % 100) : '');
    if (x < 2000) return 'seribu' + (x > 1000 ? ' ' + f(x - 1000) : '');
    if (x < 1e6) return f(Math.floor(x / 1000)) + ' ribu' + (x % 1000 ? ' ' + f(x % 1000) : '');
    if (x < 1e9) return f(Math.floor(x / 1e6)) + ' juta' + (x % 1e6 ? ' ' + f(x % 1e6) : '');
    if (x < 1e12) return f(Math.floor(x / 1e9)) + ' miliar' + (x % 1e9 ? ' ' + f(x % 1e9) : '');
    return f(Math.floor(x / 1e12)) + ' triliun' + (x % 1e12 ? ' ' + f(x % 1e12) : '');
  };
  return n === 0 ? 'nol' : f(n);
}
function numEN(n) {
  const a = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'], b = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const f = (x) => (x < 20 ? a[x] : x < 100 ? b[Math.floor(x / 10)] + (x % 10 ? '-' + a[x % 10] : '') : x < 1000 ? a[Math.floor(x / 100)] + ' hundred' + (x % 100 ? ' ' + f(x % 100) : '')
    : x < 1e6 ? f(Math.floor(x / 1000)) + ' thousand' + (x % 1000 ? ' ' + f(x % 1000) : '') : x < 1e9 ? f(Math.floor(x / 1e6)) + ' million' + (x % 1e6 ? ' ' + f(x % 1e6) : '')
      : x < 1e12 ? f(Math.floor(x / 1e9)) + ' billion' + (x % 1e9 ? ' ' + f(x % 1e9) : '') : f(Math.floor(x / 1e12)) + ' trillion' + (x % 1e12 ? ' ' + f(x % 1e12) : ''));
  return n === 0 ? 'zero' : f(n);
}
const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
const toRoman = (n) => { let r = ''; for (const [v, s] of ROMAN) while (n >= v) { r += s; n -= v; } return r; };
function fromRoman(s) {
  const t = s.toUpperCase(); if (!/^[MDCLXVI]+$/.test(t)) return null;
  const v = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }; let n = 0;
  for (let i = 0; i < t.length; i++) n += v[t[i]] < (v[t[i + 1]] || 0) ? -v[t[i]] : v[t[i]];
  return toRoman(n) === t ? n : null;
}
function terbilang(args) {
  const raw = args.join('').replace(/[.\s]/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(raw)) fail('Contoh: terbilang 1234567');
  const neg = raw.startsWith('-'), [ip, fp] = raw.replace('-', '').split('.'), n = Number(ip);
  if (n > 999999999999999) fail('Maksimal 999 triliun');
  let id = (neg ? 'minus ' : '') + terbilangID(n), en = (neg ? 'minus ' : '') + numEN(n);
  if (fp) { const dg = fp.split('').map((c) => terbilangID(+c)); id += ' koma ' + dg.join(' '); en += ' point ' + fp.split('').map((c) => numEN(+c)).join(' '); }
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  return `🔢 *${nf(Number(raw), 6)}*\n🇮🇩 ${cap(id)}\n💵 ${cap(id)} rupiah\n🇬🇧 ${cap(en)}\n🏛️ Romawi: ${n >= 1 && n <= 3999 && !fp ? toRoman(n) : '—'}`;
}
function romawi(args) {
  const t = args.join('').trim(); if (!t) fail('Contoh: romawi 1994 atau romawi MCMXCIV');
  if (/^\d+$/.test(t)) { const n = +t; if (n < 1 || n > 3999) fail('Rentang 1–3999'); return `🏛️ ${n} = *${toRoman(n)}*`; }
  const n = fromRoman(t); if (n === null) fail('Angka Romawi tidak valid'); return `🏛️ ${t.toUpperCase()} = *${n}*`;
}
const words = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-.]+/g, ' ').trim().split(/\s+/).filter(Boolean);
const cap1 = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
const CASES = {
  besar: (s) => s.toUpperCase(), kecil: (s) => s.toLowerCase(), judul: (s) => s.toLowerCase().replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase()),
  kalimat: (s) => s.toLowerCase().replace(/(^\s*|[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase()),
  camel: (s) => words(s).map((w, i) => (i ? cap1(w) : w.toLowerCase())).join(''), pascal: (s) => words(s).map(cap1).join(''),
  snake: (s) => words(s).map((w) => w.toLowerCase()).join('_'), kebab: (s) => words(s).map((w) => w.toLowerCase()).join('-'),
  slug: (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''),
  balik: (s) => [...s].reverse().join(''), tukar: (s) => [...s].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join(''),
};
function huruf(args, text) {
  const kind = (args[0] || '').toLowerCase(), body = text.slice(args[0] ? text.indexOf(args[0]) + args[0].length : 0).trim();
  if (!CASES[kind] || !body) fail('Contoh: huruf besar halo dunia\nGaya: ' + Object.keys(CASES).join(', '));
  return CASES[kind](body);
}
function hitungKata(text) {
  const t = text.trim(); if (!t) fail('Contoh: hitungkata <teks> (atau balas pesan dengan perintah ini)');
  const w = t.split(/\s+/).filter(Boolean).length, c = [...t].length, cs = [...t.replace(/\s/g, '')].length;
  const sent = (t.match(/[^.!?]+[.!?]*/g) || []).filter((x) => x.trim()).length, para = t.split(/\n\s*\n/).filter((x) => x.trim()).length, lines = t.split('\n').length;
  const mins = w / 200;
  return `📝 *Statistik teks*\nKata: *${nf(w, 0)}*\nKarakter: ${nf(c, 0)} (tanpa spasi ${nf(cs, 0)})\nKalimat: ${sent} · Paragraf: ${para} · Baris: ${lines}\n⏱️ Waktu baca ± ${mins < 1 ? Math.max(1, Math.round(mins * 60)) + ' detik' : nf(mins, 1) + ' menit'}`;
}
const mapRange = (s, ranges) => [...s].map((ch) => { const c = ch.codePointAt(0); for (const [lo, hi, base] of ranges) if (c >= lo && c <= hi) return String.fromCodePoint(base + c - lo); return ch; }).join('');
const STYLES = [
  ['Tebal', (s) => mapRange(s, [[65, 90, 0x1D400], [97, 122, 0x1D41A], [48, 57, 0x1D7CE]])],
  ['Miring', (s) => mapRange(s, [[65, 90, 0x1D434], [97, 122, 0x1D44E]]).replace(/h/g, 'ℎ')],
  ['Tebal miring', (s) => mapRange(s, [[65, 90, 0x1D468], [97, 122, 0x1D482]])],
  ['Sans tebal', (s) => mapRange(s, [[65, 90, 0x1D5D4], [97, 122, 0x1D5EE], [48, 57, 0x1D7EC]])],
  ['Tulisan tangan', (s) => mapRange(s, [[65, 90, 0x1D4D0], [97, 122, 0x1D4EA]])],
  ['Monospasi', (s) => mapRange(s, [[65, 90, 0x1D670], [97, 122, 0x1D68A], [48, 57, 0x1D7F6]])],
  ['Gothic', (s) => mapRange(s, [[65, 90, 0x1D56C], [97, 122, 0x1D586]])],
  ['Lebar penuh', (s) => mapRange(s, [[33, 126, 0xFF01]]).replace(/ /g, '　')],
  ['Lingkaran', (s) => mapRange(s, [[65, 90, 0x24B6], [97, 122, 0x24D0], [49, 57, 0x2460]]).replace(/0/g, '⓪')],
  ['Kotak', (s) => mapRange(s.toUpperCase(), [[65, 90, 0x1F130]])],
  ['Kapital kecil', (s) => [...s.toLowerCase()].map((c) => ({ a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ' }[c] || c)).join('')],
  ['Coret', (s) => [...s].map((c) => c + '\u0336').join('')],
  ['Garis bawah', (s) => [...s].map((c) => c + '\u0332').join('')],
];
function gaya(text) {
  const t = text.trim().slice(0, 200); if (!t) fail('Contoh: gaya Halo Dunia');
  return '✨ *Gaya teks*\n\n' + STYLES.map(([n, f]) => `*${n}*\n${f(t)}`).join('\n\n');
}
function rapikan(args, text) {
  const op = (args[0] || '').toLowerCase(), OPS = ['urut', 'unik', 'nomor', 'acak', 'balik', 'bersih', 'urutbalik'];
  if (!OPS.includes(op)) fail('Contoh: rapikan urut (lalu daftar, satu per baris)\nPilihan: ' + OPS.join(', '));
  const body = text.slice(text.indexOf(args[0]) + args[0].length).replace(/^\s*\n/, '').trim();
  let l = body.split('\n').map((x) => x.trim()).filter(Boolean);
  if (l.length < 2) fail('Tulis daftar minimal 2 baris di bawah perintah.');
  if (op === 'urut') l.sort((a, b) => a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' }));
  if (op === 'urutbalik') l.sort((a, b) => b.localeCompare(a, 'id', { numeric: true, sensitivity: 'base' }));
  if (op === 'unik') l = l.filter((x, i) => l.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
  if (op === 'acak') l = shuffle(l);
  if (op === 'balik') l.reverse();
  if (op === 'nomor') return l.map((x, i) => `${i + 1}. ${x}`).join('\n');
  return l.join('\n');
}

/* ======================= Developer ======================= */
function json(args, text) {
  const mode = /^(min|mini|minify|cek|valid|urut)$/i.test(args[0] || '') ? args[0].toLowerCase() : 'format';
  const body = mode === 'format' ? text : text.slice(text.indexOf(args[0]) + args[0].length).trim();
  if (!body) fail('Contoh: json {"a":1,"b":[1,2]}\nOpsi: json min …, json cek …, json urut …');
  let o; try { o = JSON.parse(body); } catch (e) { const pos = /position (\d+)/.exec(e.message); const before = pos ? body.slice(0, +pos[1]).split('\n') : null; fail('JSON tidak valid: ' + e.message.replace(/^JSON\.parse: /, '') + (before ? ` (baris ${before.length}, kolom ${before[before.length - 1].length + 1})` : '')); }
  const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
  if (/^(cek|valid)$/.test(mode)) return '✅ JSON valid · ' + (Array.isArray(o) ? `array (${o.length} item)` : typeof o === 'object' && o ? `objek (${Object.keys(o).length} kunci)` : typeof o);
  if (/^min/.test(mode)) return JSON.stringify(o);
  return JSON.stringify(mode === 'urut' ? sortKeys(o) : o, null, 2);
}
function base64(args, text) {
  const op = (args[0] || '').toLowerCase(), body = text.slice(text.indexOf(args[0] || '') + (args[0] || '').length).trim();
  if (!['enc', 'encode', 'dec', 'decode'].includes(op) || !body) fail('Contoh: base64 enc Halo\nbase64 dec SGFsbw==');
  if (op.startsWith('enc')) return Buffer.from(body, 'utf8').toString('base64');
  const clean = body.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) fail('Bukan Base64 yang valid');
  return Buffer.from(clean, 'base64').toString('utf8');
}
function hash(args, text) {
  const algs = ['md5', 'sha1', 'sha256', 'sha512'], a = (args[0] || '').toLowerCase().replace('-', '');
  const useAlg = algs.includes(a), body = useAlg ? text.slice(text.indexOf(args[0]) + args[0].length).trim() : text;
  if (!body) fail('Contoh: hash Halo (semua) atau hash sha256 Halo');
  return '#️⃣ *Hash*\n' + (useAlg ? [a] : algs.slice(0, 3)).map((x) => `*${x.toUpperCase()}*\n\`${crypto.createHash(x).update(body).digest('hex')}\``).join('\n');
}
const CROCK = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function ulid() { let t = Date.now(), ts = ''; for (let i = 0; i < 10; i++) { ts = CROCK[t % 32] + ts; t = Math.floor(t / 32); } return ts + Array.from({ length: 16 }, () => CROCK[rint(32)]).join(''); }
function uuid7() { const b = crypto.randomBytes(16), t = BigInt(Date.now()); for (let i = 0; i < 6; i++) b[i] = Number((t >> BigInt(8 * (5 - i))) & 0xffn); b[6] = (b[6] & 0x0f) | 0x70; b[8] = (b[8] & 0x3f) | 0x80; const h = b.toString('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; }
function uuid(args) {
  const n = Math.min(10, Math.max(1, parseInt(args.find((a) => /^\d+$/.test(a)), 10) || 3)), kind = (args.find((a) => /^(v4|v7|ulid)$/i.test(a)) || 'v4').toLowerCase();
  const gen = kind === 'ulid' ? ulid : kind === 'v7' ? uuid7 : () => crypto.randomUUID();
  return `🆔 *${kind === 'ulid' ? 'ULID' : 'UUID ' + kind}*\n` + Array.from({ length: n }, () => '`' + gen() + '`').join('\n');
}
const b64u = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
function jwt(args) {
  const t = (args[0] || '').trim(); const p = t.split('.');
  if (p.length !== 3) fail('Contoh: jwt eyJhbGciOi… (token berisi 3 bagian dipisah titik)');
  let h, b; try { h = JSON.parse(b64u(p[0])); b = JSON.parse(b64u(p[1])); } catch (e) { fail('Token tidak valid: bagian token bukan Base64/JSON yang benar.'); }
  let out = `🔑 *JWT*\nAlgoritma: ${h.alg || '?'}\n\n*Header*\n${JSON.stringify(h, null, 2)}\n\n*Payload*\n${JSON.stringify(b, null, 2)}`;
  const fmt = (s) => new Date(s * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  if (b.iat) out += `\n\nDiterbitkan: ${fmt(b.iat)}`;
  if (b.exp) out += `\nKedaluwarsa: ${fmt(b.exp)} ${b.exp * 1000 < Date.now() ? '⚠️ *sudah kedaluwarsa*' : '✅ masih berlaku'}`;
  if (args[1] && h.alg === 'HS256') { const sig = crypto.createHmac('sha256', args[1]).update(p[0] + '.' + p[1]).digest('base64url'); out += `\nTanda tangan: ${sig === p[2] ? '✅ valid' : '❌ TIDAK cocok'}`; }
  return out;
}
function waktu(args) {
  const t = args.join(' ').trim();
  const zone = (d) => `🕒 UTC: ${d.toISOString().replace('T', ' ').slice(0, 19)}\n🇮🇩 WIB: ${new Date(d.getTime() + 7 * 3600000).toISOString().replace('T', ' ').slice(0, 19)}\n🇮🇩 WITA: ${new Date(d.getTime() + 8 * 3600000).toISOString().replace('T', ' ').slice(0, 19)}\n🇮🇩 WIT: ${new Date(d.getTime() + 9 * 3600000).toISOString().replace('T', ' ').slice(0, 19)}`;
  if (!t || t === 'now') { const d = new Date(); return zone(d) + `\n⏱️ Unix: ${Math.floor(d / 1000)} (ms ${d.getTime()})`; }
  if (/^-?\d{9,13}$/.test(t)) { const n = Number(t), d = new Date(t.length >= 13 ? n : n * 1000); if (isNaN(d)) fail('Timestamp tidak valid'); return `Unix ${t}\n` + zone(d); }
  const d = new Date(/z|[+-]\d\d:?\d\d$/i.test(t) ? t : t.replace(' ', 'T') + 'Z'); if (isNaN(d)) fail('Contoh: waktu 1735689600 atau waktu 2025-01-01 07:00 (dianggap UTC)');
  return `${t}\n` + zone(d) + `\n⏱️ Unix: ${Math.floor(d / 1000)}`;
}
function url(args, text) {
  const op = (args[0] || '').toLowerCase(), body = text.slice(text.indexOf(args[0] || '') + (args[0] || '').length).trim();
  if (!body) fail('Contoh: url enc a b&c\nurl dec a%20b\nurl parse https://x.com/a?b=1');
  if (op.startsWith('enc')) return encodeURIComponent(body);
  if (op.startsWith('dec')) { try { return decodeURIComponent(body.replace(/\+/g, ' ')); } catch (e) { return fail('Bukan URL-encoding yang valid'); } }
  let u; try { u = new URL(op === 'parse' ? body : args.join(' ')); } catch (e) { return fail('Bukan URL lengkap (awali dengan https://)'); }
  const q = [...u.searchParams].map(([k, v]) => `  ${k} = ${v}`).join('\n');
  return `🔗 *URL*\nProtokol: ${u.protocol}\nHost: ${u.hostname}${u.port ? '\nPort: ' + u.port : ''}\nPath: ${u.pathname}${u.hash ? '\nHash: ' + u.hash : ''}${q ? '\nParameter:\n' + q : ''}`;
}
function parseColor(s) {
  const t = s.trim().toLowerCase(); let m;
  if ((m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(t))) { let x = m[1]; if (x.length === 3) x = x.replace(/./g, '$&$&'); return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)); }
  if ((m = /^(?:rgb\()?\s*(\d{1,3})\s*[ ,]\s*(\d{1,3})\s*[ ,]\s*(\d{1,3})\s*\)?$/.exec(t))) { const c = [+m[1], +m[2], +m[3]]; if (c.every((x) => x <= 255)) return c; }
  if ((m = /^hsl\(\s*(\d+)[ ,]+(\d+)%?[ ,]+(\d+)%?\s*\)$/.exec(t))) {
    const h = +m[1] % 360, s2 = +m[2] / 100, l = +m[3] / 100, k = (n) => (n + h / 30) % 12, a = s2 * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [f(0), f(8), f(4)].map((x) => Math.round(x * 255));
  }
  return fail('Warna tidak dikenali. Contoh: warna #14b8a6 | warna rgb(20,184,166) | warna hsl(173,80%,40%)');
}
function warna(args) {
  const [r, g, b] = parseColor(args.join(' ')), mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, l = (mx + mn) / 2, d = mx - mn;
  let h = 0, s = 0;
  if (d) { s = d / (1 - Math.abs(2 * l - 1)); const R = r / 255, G = g / 255, B = b / 255; h = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4; h = (h * 60 + 360) % 360; }
  const k = 1 - mx, c = k < 1 ? (1 - r / 255 - k) / (1 - k) : 0, m = k < 1 ? (1 - g / 255 - k) / (1 - k) : 0, y = k < 1 ? (1 - b / 255 - k) / (1 - k) : 0;
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }, L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const ratio = (a) => (Math.max(L, a) + 0.05) / (Math.min(L, a) + 0.05), cw = ratio(1), cb = ratio(0);
  const hex = '#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `🎨 *${hex}*\nRGB: rgb(${r}, ${g}, ${b})\nHSL: hsl(${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)\nCMYK: ${Math.round(c * 100)}, ${Math.round(m * 100)}, ${Math.round(y * 100)}, ${Math.round(k * 100)}\nKontras vs putih ${nf(cw, 2)}:1 ${cw >= 4.5 ? '✅' : '❌'} · vs hitam ${nf(cb, 2)}:1 ${cb >= 4.5 ? '✅' : '❌'}`;
}
const MORSE = { a: '.-', b: '-...', c: '-.-.', d: '-..', e: '.', f: '..-.', g: '--.', h: '....', i: '..', j: '.---', k: '-.-', l: '.-..', m: '--', n: '-.', o: '---', p: '.--.', q: '--.-', r: '.-.', s: '...', t: '-', u: '..-', v: '...-', w: '.--', x: '-..-', y: '-.--', z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.' };
const MORSE_R = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));
const caesar = (s, n) => s.replace(/[a-z]/gi, (c) => { const b = c <= 'Z' ? 65 : 97; return String.fromCharCode(((c.charCodeAt(0) - b + n) % 26 + 26) % 26 + b); });
function encode(dir, args, text) {
  const kind = (args[0] || '').toLowerCase(), body = text.slice(text.indexOf(args[0] || '') + (args[0] || '').length).trim();
  const KINDS = ['morse', 'biner', 'hex', 'rot13', 'caesar'];
  if (!KINDS.includes(kind) || !body) fail(`Contoh: ${dir === 'enc' ? 'encode' : 'decode'} morse Halo\nJenis: ${KINDS.join(', ')} (caesar: tambah angka geser, mis. caesar 3 Halo)`);
  if (kind === 'rot13') return caesar(body, 13);
  if (kind === 'caesar') { const m = /^(-?\d+)\s+([\s\S]+)$/.exec(body); if (!m) fail('Contoh: encode caesar 3 Halo'); return caesar(m[2], dir === 'enc' ? +m[1] : -m[1]); }
  if (kind === 'hex') return dir === 'enc' ? Buffer.from(body).toString('hex').replace(/(..)/g, '$1 ').trim() : Buffer.from(body.replace(/\s|0x/g, ''), 'hex').toString('utf8');
  if (kind === 'biner') return dir === 'enc' ? [...Buffer.from(body)].map((x) => x.toString(2).padStart(8, '0')).join(' ') : Buffer.from(body.split(/\s+/).map((x) => parseInt(x, 2))).toString('utf8');
  if (dir === 'enc') return body.toLowerCase().split('').map((c) => (c === ' ' ? '/' : MORSE[c] || '')).filter(Boolean).join(' ');
  return body.split(/\s*\/\s*/).map((w) => w.trim().split(/\s+/).map((c) => MORSE_R[c] || '?').join('')).join(' ');
}
function regex(text) {
  const parts = text.split('\n'), first = parts[0] || '';
  const m = /^\/(.+)\/([gimsuy]*)\s*(?:\||$)\s*([\s\S]*)$/.exec(first + (parts.length > 1 ? '\n' + parts.slice(1).join('\n') : ''));
  const m2 = !m && text.includes('|') ? /^(.+?)\s*\|\s*([\s\S]+)$/.exec(text) : null;
  if (!m && !m2) fail('Contoh: regex /\\d+/g | tahun 2024 dan 2025\n(pola, lalu | dan teks uji)');
  const src = m ? m[1] : m2[1], flags = (m ? m[2] : 'g') || '', body = m ? m[3] : m2[2];
  let re; try { re = new RegExp(src, flags.includes('g') ? flags : flags + 'g'); } catch (e) { return fail('Pola tidak valid: ' + e.message); }
  const found = []; let r, guard = 0;
  while ((r = re.exec(body)) && guard++ < 50) { found.push(r); if (!r[0]) re.lastIndex++; }
  if (!found.length) return `🔍 /${src}/${flags}\nTidak ada kecocokan.`;
  return `🔍 /${src}/${flags}\n*${found.length} kecocokan*${found.length === 50 ? '+' : ''}\n` + found.slice(0, 15).map((x, i) => `${i + 1}. "${x[0]}" (posisi ${x.index})` + (x.length > 1 ? ' ' + x.slice(1).map((g, j) => `$${j + 1}="${g}"`).join(' ') : '')).join('\n');
}
function cron(args) {
  const f = args.slice(0, 5); if (f.length !== 5) fail('Contoh: cron */15 9-17 * * 1-5 (menit jam tanggal bulan hari-minggu)');
  const rng = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 6]];
  const parse = (s, [lo, hi], i) => {
    const set = new Set();
    for (const part of s.split(',')) {
      const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part); if (!m) fail(`Bagian cron "${s}" tidak valid`);
      let a, b; if (m[1] === '*') [a, b] = [lo, hi]; else if (m[1].includes('-')) [a, b] = m[1].split('-').map(Number); else [a, b] = m[2] ? [+m[1], hi] : [+m[1], +m[1]];
      if (i === 4 && b === 7) b = 6; if (a < lo || b > hi || a > b) fail(`Nilai "${s}" di luar rentang ${lo}–${hi}`);
      for (let v = a; v <= b; v += m[2] ? +m[2] : 1) set.add(v);
    }
    return set;
  };
  const S = f.map((x, i) => parse(x, rng[i], i)), domStar = f[2] === '*', dowStar = f[4] === '*', out = [];
  let d = new Date(Date.now() + 7 * 3600000); d.setUTCSeconds(0, 0); d = new Date(d.getTime() + 60000);
  for (let guard = 0; guard < 600000 && out.length < 5; guard++, d = new Date(d.getTime() + 60000)) {
    const dom = S[2].has(d.getUTCDate()), dow = S[4].has(d.getUTCDay()), dayOk = domStar && dowStar ? true : domStar ? dow : dowStar ? dom : dom || dow;
    if (S[3].has(d.getUTCMonth() + 1) && dayOk && S[1].has(d.getUTCHours()) && S[0].has(d.getUTCMinutes())) out.push(new Date(d));
  }
  if (!out.length) fail('Tidak ada jadwal dalam setahun ke depan.');
  return `⏰ \`${f.join(' ')}\`\nJadwal berikutnya (WIB):\n` + out.map((x) => `• ${DAYS[x.getUTCDay()]} ${String(x.getUTCDate()).padStart(2, '0')} ${MONTHS[x.getUTCMonth()].slice(0, 3)} ${x.getUTCFullYear()} ${String(x.getUTCHours()).padStart(2, '0')}:${String(x.getUTCMinutes()).padStart(2, '0')}`).join('\n');
}

/* ======================= Mata uang ======================= */
const FX0 = { USD: 1, IDR: 16300, EUR: .92, GBP: .78, JPY: 150, SGD: 1.34, MYR: 4.5, AUD: 1.52, CNY: 7.2, SAR: 3.75, KRW: 1380, THB: 35, INR: 84, AED: 3.67, CAD: 1.38, CHF: .88, HKD: 7.8, PHP: 58, VND: 25000, NZD: 1.66 };
function kursHitung(amount, from, to, rates) {
  const f = from.toUpperCase(), t = to.toUpperCase();
  if (!(f in rates) || !(t in rates)) fail(`Mata uang tidak dikenal. Tersedia: ${Object.keys(FX0).join(', ')}`);
  return amount / rates[f] * rates[t];
}
async function kurs(args) {
  if (args.length < 3) fail('Contoh: kurs 100 usd idr');
  const amount = parseAmount(args[0]); let rates = FX0, note = '_Kurs perkiraan (offline)_';
  try {
    let live;
    try { live = await require('./webapi').rates('USD'); } catch (e) {   // API situs dulu; bila gagal, langsung ke penyedia kurs
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 6000);
      try { live = (await (await fetch('https://open.er-api.com/v6/latest/USD', { signal: ctl.signal })).json()).rates; } finally { clearTimeout(tm); }
    }
    if (live && live.IDR) { rates = Object.fromEntries(Object.keys(FX0).map((c) => [c, live[c] || FX0[c]])); note = '_Kurs terbaru_'; }
  } catch (e) { /* pakai perkiraan */ }
  const r = kursHitung(amount, args[1], args[2], rates), t = args[2].toUpperCase();
  return `💱 ${nf(amount, 2)} ${args[1].toUpperCase()} = *${nf(r, t === 'IDR' || t === 'VND' || t === 'KRW' ? 0 : r < 1 ? 6 : 2)} ${t}*\n${note}`;
}

/* ======================= Tautan WhatsApp & Wi-Fi ======================= */
function waLink(args) {
  let num = String(args[0] || '').replace(/[^\d]/g, ''); if (!num) fail('Contoh: walink 08123456789 Halo, apa kabar?');
  if (num.startsWith('0')) num = '62' + num.slice(1); else if (num.startsWith('8')) num = '62' + num;
  if (num.length < 8 || num.length > 15) fail('Nomor tidak valid');
  const msg = args.slice(1).join(' ');
  return `https://wa.me/${num}${msg ? '?text=' + encodeURIComponent(msg) : ''}`;
}
function wifiString(args) {
  if (args.length < 1) fail('Contoh: qrwifi NamaWifi sandi123 [WPA|WEP|nopass]');
  const esc = (s) => String(s).replace(/([\\;,:"])/g, '\\$1'), ssid = args[0], pass = args[1] || '', enc = (args[2] || (pass ? 'WPA' : 'nopass')).toUpperCase() === 'NOPASS' ? 'nopass' : (args[2] || 'WPA').toUpperCase();
  return `WIFI:T:${enc};S:${esc(ssid)};${enc === 'nopass' ? '' : 'P:' + esc(pass) + ';'};`;
}

/* ---- Zakat, THR, PPh 21, emas, bensin, zona waktu (padanan alat Utilitas web) ---- */
const PTKP = { 'TK/0': 54e6, 'TK/1': 58.5e6, 'TK/2': 63e6, 'TK/3': 67.5e6, 'K/0': 58.5e6, 'K/1': 63e6, 'K/2': 67.5e6, 'K/3': 72e6 };
function pph21Tahun(pkp) { let r = pkp, t = 0; for (const [w, rt] of [[60e6, .05], [190e6, .15], [250e6, .25], [4.5e9, .30], [Infinity, .35]]) { const x = Math.min(r, w); if (x <= 0) break; t += x * rt; r -= x; } return t; }
function zakat(args) {
  const usage = 'Contoh: zakat penghasilan 12jt 1,5jt · zakat maal 150jt 1,5jt · zakat emas 100 1,5jt (jenis, jumlah, harga emas per gram)';
  if (args.length < 3) fail(usage);
  const jenis = String(args[0]).toLowerCase(), harga = parseAmount(args[2]);
  if (!(harga > 0)) fail('Harga emas per gram harus lebih dari 0. ' + usage);
  const nisab = 85 * harga, head = `🕌 *Zakat ${jenis}*\nNisab 85 g emas: ${rp(nisab)}`;
  const note = '\n_Perkiraan umum (tarif 2,5%). Untuk kepastian, tanya BAZNAS atau lembaga amil zakat._';
  if (/^(penghasilan|profesi|gaji)$/.test(jenis)) {
    const t = parseAmount(args[1]), ok = t >= nisab / 12;
    return `${head} (${rp(nisab / 12)}/bulan)\nPenghasilan: ${rp(t)}/bulan\n${ok ? `✅ Wajib zakat: *${rp(t * 0.025)}*/bulan` : '❎ Belum wajib (di bawah nisab)'}${note}`;
  }
  if (/^(maal|harta|tabungan)$/.test(jenis)) {
    const t = parseAmount(args[1]), ok = t >= nisab;
    return `${head}\nHarta bersih: ${rp(t)}\n${ok ? `✅ Wajib zakat (jika sudah setahun): *${rp(t * 0.025)}*` : '❎ Belum wajib (di bawah nisab)'}${note}`;
  }
  if (/^emas$/.test(jenis)) {
    const g = parseNum(args[1]), ok = g >= 85;
    return `${head}\nEmas disimpan: ${nf(g, 2)} g (${rp(g * harga)})\n${ok ? `✅ Wajib zakat (jika sudah setahun): *${rp(g * harga * 0.025)}* (${nf(g * 0.025, 3)} g)` : '❎ Belum wajib (di bawah 85 g)'}${note}`;
  }
  fail('Jenis zakat: penghasilan, maal, atau emas. ' + usage);
}
function thr(args) {
  if (args.length < 1) fail('Contoh: thr 8jt 6 (gaji + tunjangan tetap per bulan, masa kerja dalam bulan; kosong = 12)');
  const g = parseAmount(args[0]), m = args[1] ? Math.floor(parseNum(args[1])) : 12;
  const v = m >= 12 ? g : m >= 1 ? g * m / 12 : 0;
  return `🎁 *THR*\nGaji: ${rp(g)} · masa kerja ${m} bulan\n💰 *THR: ${rp(v)}*\n${m >= 12 ? '12 bulan atau lebih: 1× gaji' : m >= 1 ? '1–11 bulan: proporsional (masa kerja ÷ 12)' : 'Kurang dari 1 bulan: belum berhak'}`;
}
function pph21(args) {
  if (args.length < 1) fail('Contoh: pph21 10jt tk0 0 0 (gaji+tunjangan/bulan, status tk0-tk3/k0-k3, bonus setahun, iuran pensiun+JHT/bulan)');
  const gaji = parseAmount(args[0]), sm = /^(tk|k)\/?([0-3])$/i.exec(String(args[1] || 'tk0'));
  if (!sm) fail('Status PTKP: tk0–tk3 atau k0–k3');
  const st = sm[1].toUpperCase() + '/' + sm[2], bonus = args[2] ? parseAmount(args[2]) : 0, iuran = args[3] ? parseAmount(args[3]) : 0;
  const bruto = gaji * 12 + bonus, bj = Math.min(bruto * 0.05, 6e6), neto = Math.max(0, bruto - bj - iuran * 12), pt = PTKP[st];
  const pkp = Math.max(0, Math.floor((neto - pt) / 1000) * 1000), pj = pph21Tahun(pkp);
  return `🧾 *PPh 21 setahun (perkiraan)* · ${st}\nBruto: ${rp(bruto)}\nBiaya jabatan: ${rp(bj)}\nNeto: ${rp(neto)} · PTKP: ${rp(pt)}\nPKP: ${rp(pkp)}\n💰 *PPh 21: ${rp(pj)}/tahun* (rata-rata ${rp(pj / 12)}/bulan)\n_Tarif progresif tahunan untuk pegawai tetap. Potongan slip gaji memakai TER, jadi bisa berbeda._`;
}
function emas(args) {
  if (args.length < 2) fail('Contoh: emas 10 1,5jt 22 (gram, harga emas 24K per gram, karat opsional)');
  const g = parseNum(args[0]), p = parseAmount(args[1]), k = args[2] ? parseNum(args[2]) : 24;
  if (!(k > 0 && k <= 24)) fail('Karat 1–24');
  const v = g * p * k / 24;
  return `🥇 *Emas ${nf(g, 2)} g · ${k}K*\nKadar murni: ${nf(k / 24 * 100, 1)}%\nSetara 24K: ${nf(g * k / 24, 3)} g\n💰 *Nilai taksiran: ${rp(v)}*\n_Harga berubah tiap hari, pakai harga terbaru._`;
}
function bensin(args) {
  if (args.length < 3) fail('Contoh: bensin 120 12 10rb pp 4 50rb (jarak km, km per liter, harga BBM/liter, pp = pulang-pergi, jumlah orang, tol/parkir)');
  const rest = args.slice(3), pp = rest.some((a) => /^(pp|pulangpergi)$/i.test(a)), nums = rest.filter((a) => !/^(pp|pulangpergi)$/i.test(a));
  const km = parseNum(args[0]) * (pp ? 2 : 1), kpl = parseNum(args[1]), harga = parseAmount(args[2]);
  if (!(kpl > 0)) fail('Konsumsi km per liter harus lebih dari 0');
  const org = nums[0] ? Math.max(1, Math.floor(parseNum(nums[0]))) : 1, ekstra = nums[1] ? parseAmount(nums[1]) : 0;
  const L = km / kpl, bbm = L * harga, tot = bbm + ekstra;
  return `⛽ *Biaya perjalanan*${pp ? ' (pulang-pergi)' : ''}\nJarak: ${nf(km, 1)} km · BBM: ${nf(L, 2)} L\nBiaya BBM: ${rp(bbm)}${ekstra ? `\nTol/parkir: ${rp(ekstra)}` : ''}\n💰 *Total: ${rp(tot)}*${org > 1 ? `\n👤 Per orang (${org}): ${rp(tot / org)}` : ''}`;
}
const ZONA = { wib: ['Asia/Jakarta', 'WIB · Jakarta'], wita: ['Asia/Makassar', 'WITA · Makassar'], wit: ['Asia/Jayapura', 'WIT · Jayapura'], mekah: ['Asia/Riyadh', 'Mekah / Riyadh'], dubai: ['Asia/Dubai', 'Dubai'], singapura: ['Asia/Singapore', 'Singapura'], tokyo: ['Asia/Tokyo', 'Tokyo'], seoul: ['Asia/Seoul', 'Seoul'], beijing: ['Asia/Shanghai', 'Beijing'], sydney: ['Australia/Sydney', 'Sydney'], istanbul: ['Europe/Istanbul', 'Istanbul'], paris: ['Europe/Paris', 'Paris / Berlin'], london: ['Europe/London', 'London'], newyork: ['America/New_York', 'New York'], la: ['America/Los_Angeles', 'Los Angeles'], utc: ['UTC', 'UTC'] };
function zonaOff(tz, ms) { const g = {}; new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms)).forEach((q) => { g[q.type] = +q.value; }); return Date.UTC(g.year, g.month - 1, g.day, g.hour, g.minute, g.second) - Math.floor(ms / 1000) * 1000; }
function zona(args) {
  const usage = 'Contoh: zona 12:00 wib · zona 19:30 london 2026-12-25 (jam, zona asal, tanggal opsional). Zona: ' + Object.keys(ZONA).join(', ');
  const tm = /^(\d{1,2})[:.](\d{2})$/.exec(String(args[0] || ''));
  if (!tm || +tm[1] > 23 || +tm[2] > 59) fail(usage);
  const from = ZONA[String(args[1] || 'wib').toLowerCase().replace(/[^a-z]/g, '')];
  if (!from) fail('Zona tidak dikenal. ' + usage);
  let y, mo, d;
  if (args[2]) { const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(args[2]); if (!dm) fail('Tanggal format 2026-12-25'); [y, mo, d] = [+dm[1], +dm[2], +dm[3]]; }
  else { const g = {}; new Intl.DateTimeFormat('en-CA', { timeZone: from[0], year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).forEach((q) => { g[q.type] = +q.value; }); [y, mo, d] = [g.year, g.month, g.day]; }
  const base = Date.UTC(y, mo - 1, d, +tm[1], +tm[2]); let u = base; for (let i = 0; i < 3; i++) u = base - zonaOff(from[0], u);
  const lines = Object.values(ZONA).map(([tz, nama]) => {
    const t = new Intl.DateTimeFormat('id-ID', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(u));
    const m = Math.round(zonaOff(tz, u) / 6e4), a = Math.abs(m);
    return `${tz === from[0] ? '👉' : '•'} ${nama}: ${t} (UTC${m < 0 ? '−' : '+'}${Math.floor(a / 60)}${a % 60 ? ':' + String(a % 60).padStart(2, '0') : ''})`;
  });
  return `🌍 *Zona waktu*\n${lines.join('\n')}`;
}
module.exports = { nf, rp, parseAmount, calc, fmtCalc, convert, persen, diskon, margin, cicilan, tabungan, bagi, bmi, sandi, parseDate, selisih, umur, tanggalTambah, wetonCmd, weton, tim, acak, terbilang, terbilangID, romawi, toRoman, fromRoman,
  zakat, thr, pph21, emas, bensin, zona, huruf, CASES, hitungKata, gaya, STYLES, rapikan, json, base64, hash, uuid, ulid, uuid7, jwt, waktu, url, warna, parseColor, encode, regex, cron, kurs, kursHitung, waLink, wifiString, splitList, FX0, U };
};

/* ======================= media ======================= */
defs.media = function (module, exports, require) {const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const cfg = require('./config');

const MAX_STICKER_BYTES = 480 * 1024; // batas WhatsApp 500 KB, sisakan ruang untuk EXIF
const MAX_STICKER_SECONDS = 10; // batas resmi stiker animasi WhatsApp: 512x512, WebP, maks 500 KB, maks 10 detik

let _sharp = null;
let _noSharp = process.env.NO_SHARP === '1';
function sharp() {
  if (_noSharp) throw new Error('sharp tidak tersedia');
  if (!_sharp) _sharp = require('sharp');
  return _sharp;
}

/** true bila sharp bisa dipakai. Di Termux/Android sharp tidak ada, maka gambar diolah dengan ffmpeg. */
function hasSharp() {
  if (_noSharp) return false;
  try { sharp(); return true; } catch (_) { _noSharp = true; return false; }
}

function run(cmd, args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('Proses terlalu lama (timeout)')); }, timeoutMs);
    p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    p.on('error', (e) => { clearTimeout(t); reject(e.code === 'ENOENT' ? new Error('ffmpeg belum terpasang di server') : e); });
    p.on('close', (c) => { clearTimeout(t); c === 0 ? resolve() : reject(new Error('ffmpeg gagal: ' + err.split('\n').slice(-3).join(' ').trim())); });
  });
}

async function withTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wabot-'));
  try { return await fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Olah satu gambar dengan ffmpeg (cadangan tanpa sharp). */
function ffImage(buf, vf, outArgs, ext, timeoutMs = 60000) {
  return withTmp(async (dir) => {
    const inp = path.join(dir, 'in.bin'), out = path.join(dir, 'out.' + ext);
    fs.writeFileSync(inp, buf);
    await run('ffmpeg', ['-y', '-v', 'error', '-i', inp, ...(vf ? ['-vf', vf] : []), '-frames:v', '1', ...outArgs, out], timeoutMs);
    return fs.readFileSync(out);
  });
}
const ffScaleMax = (w, h) => `scale='min(${w},iw)':'min(${h},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`;

/** Menempelkan metadata paket stiker (nama dan pembuat) pada WebP. */
async function addExif(webp, pack, author) {
  try {
    const { Image } = require('node-webpmux');
    const json = { 'sticker-pack-id': crypto.randomBytes(16).toString('hex'), 'sticker-pack-name': pack || cfg.stickerPack, 'sticker-pack-publisher': author || cfg.stickerAuthor };
    const head = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    const body = Buffer.from(JSON.stringify(json), 'utf8');
    const exif = Buffer.concat([head, body]);
    exif.writeUIntLE(body.length, 14, 4);
    const img = new Image();
    await img.load(webp);
    img.exif = exif;
    return await img.save(null);
  } catch (e) {
    return webp; // tanpa metadata tetap valid sebagai stiker
  }
}

/** Gambar -> stiker statis 512x512 bening. mode: 'contain' (utuh) atau 'cover' (potong). */
async function imageToSticker(buf, opt = {}) {
  const fit = opt.mode === 'cover' ? 'cover' : 'contain';
  let q = 80, out;
  if (!hasSharp()) {
    const vf = fit === 'cover'
      ? 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba'
      : 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba';
    for (; q >= 30; q -= 15) {
      out = await ffImage(buf, vf, ['-c:v', 'libwebp', '-lossless', '0', '-quality', String(q)], 'webp');
      if (out.length <= MAX_STICKER_BYTES) break;
    }
    return addExif(out, opt.pack, opt.author);
  }
  for (; q >= 30; q -= 15) {
    out = await sharp()(buf, { animated: false }).rotate()
      .resize(512, 512, { fit, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: q }).toBuffer();
    if (out.length <= MAX_STICKER_BYTES) break;
  }
  return addExif(out, opt.pack, opt.author);
}

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** Durasi (detik) dan ukuran sebuah WebP animasi, dibaca dari headernya. */
async function webpInfo(buf) {
  try {
    const { Image } = require('node-webpmux');
    const im = new Image(); await im.load(buf);
    const sec = im.hasAnim ? im.frames.reduce((a, f) => a + (f.delay || 0), 0) / 1000 : 0;
    return { width: im.width, height: im.height, seconds: sec };
  } catch (_) { return { width: 0, height: 0, seconds: 0 }; }
}

/**
 * Video/GIF -> stiker animasi WhatsApp (maks 10 detik, di bawah 500 KB). Butuh ffmpeg.
 * opt.seconds (1-10) dan opt.scale (0.3-1) diatur pengguna. Tanpa keduanya (auto), durasi/resolusi
 * dikurangi bertahap bila perlu. Dengan pengaturan sendiri, yang terlalu besar ditolak disertai saran angka.
 */
async function videoToStickerInfo(buf, opt = {}) {
  const auto = !opt.seconds && !opt.scale;
  const S = Math.min(MAX_STICKER_SECONDS, Math.max(1, opt.seconds || MAX_STICKER_SECONDS));
  const K = Math.min(1, Math.max(0.3, opt.scale || 1));
  const plans = auto ? [[S, 1], [S * 0.8, 1], [S * 0.65, 0.9], [S * 0.5, 0.8], [S * 0.4, 0.7]] : [[S, K]];
  const tries = [[12, 50], [10, 40], [8, 30], [8, 20], [6, 15]];
  return withTmp(async (dir) => {
    const inp = path.join(dir, 'in.bin'), outp = path.join(dir, 'out.webp');
    fs.writeFileSync(inp, buf);
    let last, lastPlan;
    for (const [sec, k] of plans) {
      const side = even(512 * k);
      const scale = opt.mode === 'cover'
        ? `scale=${side}:${side}:force_original_aspect_ratio=increase,crop=${side}:${side}`
        : `scale=${side}:${side}:force_original_aspect_ratio=decrease,pad=${side}:${side}:-1:-1:color=0x00000000`;
      lastPlan = [sec, k];
      for (const [fps, q] of tries) {
        await run('ffmpeg', ['-y', '-v', 'error', '-t', sec.toFixed(2), '-i', inp, '-an', '-vf', `fps=${fps},${scale},format=rgba`,
          '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(q), '-compression_level', '6', '-loop', '0', '-preset', 'default', '-fps_mode', 'vfr', outp]);
        last = fs.readFileSync(outp);
        if (last.length <= MAX_STICKER_BYTES) break;
      }
      if (last.length <= MAX_STICKER_BYTES) break;
    }
    if (last.length > MAX_STICKER_BYTES) {
      const kb = Math.round(last.length / 1024), ratio = MAX_STICKER_BYTES / last.length;
      const sugSec = Math.max(1, Math.floor(lastPlan[0] * ratio * 0.9)), sugPct = Math.max(30, Math.floor(100 * lastPlan[1] * Math.sqrt(ratio) * 0.95));
      throw new Error(`Hasil ${kb} KB, melebihi batas 500 KB. Coba durasi ${sugSec} detik atau resolusi ${sugPct}%.`);
    }
    const out = await addExif(last, opt.pack, opt.author), info = await webpInfo(out);
    return { buffer: out, bytes: out.length, width: info.width, height: info.height, seconds: info.seconds,
      reduced: auto && (lastPlan[0] < S || lastPlan[1] < 1) };
  });
}
const videoToSticker = async (buf, opt) => (await videoToStickerInfo(buf, opt)).buffer;

/** Video/suara -> MP3. */
function toAudio(buf) {
  return withTmp(async (dir) => {
    const inp = path.join(dir, 'in.bin'), out = path.join(dir, 'out.mp3');
    fs.writeFileSync(inp, buf);
    await run('ffmpeg', ['-y', '-v', 'error', '-i', inp, '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', out], 120000);
    return fs.readFileSync(out);
  });
}

function probeDuration(file) {
  return new Promise((resolve) => {
    require('child_process').execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { timeout: 20000 },
      (e, out) => resolve(e ? 0 : parseFloat(out) || 0));
  });
}

/** Kecilkan video agar muat di targetMb (WhatsApp membatasi 16 MB). Mengembalikan MP4. */
function compressVideo(buf, targetMb = 15) {
  return withTmp(async (dir) => {
    const inp = path.join(dir, 'in.bin'), out = path.join(dir, 'out.mp4');
    fs.writeFileSync(inp, buf);
    const dur = await probeDuration(inp);
    if (!dur) throw new Error('Durasi video tidak terbaca');
    const limit = targetMb * 1024 * 1024;
    let vb = Math.floor((limit * 0.9 * 8) / dur - 64000);
    if (vb < 120000) throw new Error(`Video ${Math.round(dur)} detik terlalu panjang untuk ${targetMb} MB. Naikkan targetnya atau potong dulu.`);
    for (let i = 0; i < 3; i++) {
      const h = vb < 400000 ? 360 : vb < 900000 ? 480 : vb < 2000000 ? 720 : 1080;
      await run('ffmpeg', ['-y', '-v', 'error', '-i', inp, '-vf', `scale=-2:'min(${h},ih)'`, '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', String(vb),
        '-maxrate', String(Math.floor(vb * 1.3)), '-bufsize', String(vb * 2), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', out], 600000);
      const r = fs.readFileSync(out);
      if (r.length <= limit) return r;
      vb = Math.floor(vb * 0.75);
    }
    throw new Error('Tidak bisa dikecilkan sampai ' + targetMb + ' MB. Coba target lebih besar.');
  });
}

/** Potong video dari detik `from` sampai `to`. */
function trimVideo(buf, from, to) {
  return withTmp(async (dir) => {
    const inp = path.join(dir, 'in.bin'), out = path.join(dir, 'out.mp4');
    fs.writeFileSync(inp, buf);
    await run('ffmpeg', ['-y', '-v', 'error', '-i', inp, '-ss', String(from), '-to', String(to), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26',
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out], 300000);
    return fs.readFileSync(out);
  });
}

/** WebP animasi -> GIF tanpa sharp: frame diambil node-webpmux, dirakit ffmpeg. */
async function animToGif(buf) {
  const { Image } = require('node-webpmux');
  const im = new Image(); await im.load(buf);
  const frames = await im.demux({ buffers: true });
  const avg = im.frames.reduce((a, f) => a + (f.delay || 80), 0) / im.frames.length;
  const fps = Math.max(1, Math.min(50, 1000 / avg)).toFixed(2);
  return withTmp(async (dir) => {
    frames.forEach((b, i) => fs.writeFileSync(path.join(dir, 'f' + String(i).padStart(4, '0') + '.webp'), b));
    const out = path.join(dir, 'o.gif');
    await run('ffmpeg', ['-y', '-v', 'error', '-framerate', fps, '-i', path.join(dir, 'f%04d.webp'), '-vf', 'split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse', '-loop', '0', out], 120000);
    return fs.readFileSync(out);
  });
}

/** Stiker -> PNG (statis) atau GIF (animasi). */
async function stickerToImage(buf) {
  if (!hasSharp()) {
    if (buf.includes('ANIM')) {
      try { return { type: 'gif', buffer: await animToGif(buf) }; }
      catch (e) { throw new Error('Stiker animasi ini tidak bisa diubah ke GIF (' + e.message + ')'); }
    }
    return { type: 'png', buffer: await ffImage(buf, null, [], 'png') };
  }
  const meta = await sharp()(buf, { animated: true }).metadata();
  if (meta.pages && meta.pages > 1) return { type: 'gif', buffer: await sharp()(buf, { animated: true }).gif().toBuffer() };
  return { type: 'png', buffer: await sharp()(buf).png().toBuffer() };
}

async function resizeImage(buf, maxSide) {
  if (!hasSharp()) {
    const m = Math.round(maxSide);
    return ffImage(buf, `scale=w='if(gte(iw,ih),${m},-2)':h='if(gte(iw,ih),-2,${m})'`, ['-q:v', '2'], 'jpg');
  }
  return sharp()(buf).rotate().resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: false }).jpeg({ quality: 90 }).toBuffer();
}

/** Kompres JPEG mendekati target KB (cari kualitas, lalu perkecil piksel bila perlu). */
async function compressImage(buf, targetKb) {
  const target = targetKb * 1024;
  if (!hasSharp()) {
    let w = 2560;
    for (let round = 0; round < 8; round++) {
      let lo = 2, hi = 31, best = null; // skala kualitas mjpeg: kecil = bagus
      for (let i = 0; i < 5; i++) {
        const q = Math.round((lo + hi) / 2);
        const b = await ffImage(buf, `scale='min(${Math.round(w)},iw)':-2`, ['-q:v', String(q)], 'jpg');
        if (b.length <= target) { best = b; hi = q - 1; } else lo = q + 1;
      }
      if (best) return best;
      w *= 0.8;
    }
    throw new Error('Target terlalu kecil untuk foto ini');
  }
  let w = (await sharp()(buf).metadata()).width || 2000;
  for (let round = 0; round < 8; round++) {
    const base = sharp()(buf).rotate().flatten({ background: '#ffffff' }).resize({ width: Math.round(w), withoutEnlargement: true });
    let lo = 20, hi = 95, best = null;
    for (let i = 0; i < 7; i++) {
      const q = Math.round((lo + hi) / 2);
      const b = await base.clone().jpeg({ quality: q, mozjpeg: true }).toBuffer();
      if (b.length <= target) { best = b; lo = q + 1; } else hi = q - 1;
    }
    if (best) return best;
    w *= 0.8;
  }
  throw new Error('Target terlalu kecil untuk foto ini');
}

/** Beberapa gambar -> satu PDF (A4, gambar dimuat utuh di tengah). */
async function imagesToPdf(buffers) {
  const { PDFDocument } = require('pdf-lib');
  const pdf = await PDFDocument.create();
  for (const b of buffers) {
    const jpg = !hasSharp() ? await ffImage(b, ffScaleMax(1800, 1800), ['-q:v', '3'], 'jpg') : await sharp()(b).rotate().flatten({ background: '#ffffff' }).resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    const im = await pdf.embedJpg(jpg);
    const W = 595.28, H = 841.89, m = 24;
    const s = Math.min((W - 2 * m) / im.width, (H - 2 * m) / im.height);
    const w = im.width * s, h = im.height * s;
    pdf.addPage([W, H]).drawImage(im, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
  }
  return Buffer.from(await pdf.save());
}

async function makeQr(text) {
  return require('qrcode').toBuffer(String(text).slice(0, 1000), { margin: 2, width: 512 });
}


/* ---------- Efek audio, video, dan filter gambar (ffmpeg) ---------- */
const AUDIO_FX = {
  nightcore: 'asetrate=55125,aresample=44100',
  slowed: 'asetrate=37400,aresample=44100,aecho=0.8:0.88:60:0.4',
  bass: 'bass=g=14,alimiter=limit=0.95',
  '8d': 'apulsator=hz=0.125',
  reverse: 'areverse',
  echo: 'aecho=0.8:0.9:500:0.3',
  jernih: 'highpass=f=80,lowpass=f=12000,loudnorm',
};
const tempoChain = (x) => { const f = []; while (x > 2) { f.push('atempo=2'); x /= 2; } while (x < 0.5) { f.push('atempo=0.5'); x /= 0.5; } f.push('atempo=' + x.toFixed(3)); return f.join(','); };
/** Efek audio -> MP3. kind: nightcore|slowed|bass|8d|reverse|echo|jernih|volume|cepat. arg: angka untuk volume/cepat. */
async function audioFx(buf, kind, arg) {
  let af;
  if (kind === 'volume') { const v = Math.min(5, Math.max(0.1, +arg || 2)); af = `volume=${v},alimiter=limit=0.97`; }
  else if (kind === 'cepat') { const v = Math.min(4, Math.max(0.25, +arg || 1.5)); af = tempoChain(v); }
  else if (AUDIO_FX[kind]) af = AUDIO_FX[kind];
  else throw new Error('Efek tidak dikenal. Pilihan: ' + Object.keys(AUDIO_FX).join(', ') + ', volume <0.1-5>, cepat <0.25-4>');
  return withTmp(async (dir) => {
    const inp = path.join(dir, 'in.bin'), out = path.join(dir, 'out.mp3');
    fs.writeFileSync(inp, buf);
    await run('ffmpeg', ['-y', '-v', 'error', '-i', inp, '-vn', '-af', af, '-c:a', 'libmp3lame', '-b:a', '128k', out], 180000);
    return fs.readFileSync(out);
  });
}
const vEnc = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
function ffVideo(buf, args, timeoutMs = 300000) {
  return withTmp(async (dir) => {
    const inp = path.join(dir, 'in.bin'), out = path.join(dir, 'out.mp4');
    fs.writeFileSync(inp, buf);
    await run('ffmpeg', ['-y', '-v', 'error', '-i', inp, ...args, out], timeoutMs);
    return fs.readFileSync(out);
  });
}
/** Ubah kecepatan video (0.25x–4x), suara ikut. */
const videoSpeed = (buf, x) => {
  const v = Math.min(4, Math.max(0.25, +x || 2));
  return ffVideo(buf, ['-filter_complex', `[0:v]setpts=PTS/${v}[v];[0:a]${tempoChain(v)}[a]`, '-map', '[v]', '-map', '[a]', ...vEnc, '-c:a', 'aac', '-b:a', '96k'])
    .catch(() => ffVideo(buf, ['-vf', `setpts=PTS/${v}`, '-an', ...vEnc])); // video tanpa suara
};
const muteVideo = (buf) => ffVideo(buf, ['-an', ...vEnc]);
const reverseVideo = (buf) => ffVideo(buf, ['-t', '20', '-vf', 'reverse', '-af', 'areverse', ...vEnc, '-c:a', 'aac']).catch(() => ffVideo(buf, ['-t', '20', '-vf', 'reverse', '-an', ...vEnc]));
const ROT = { kanan: 'transpose=1', kiri: 'transpose=2', balik: 'transpose=2,transpose=2', cermin: 'hflip', terbalik: 'vflip' };
const rotateVideo = async (buf, how) => { if (!ROT[how]) throw new Error('Pilihan: ' + Object.keys(ROT).join(', ')); return ffVideo(buf, ['-vf', ROT[how], ...vEnc, '-c:a', 'aac', '-b:a', '96k']).catch(() => ffVideo(buf, ['-vf', ROT[how], ...vEnc, '-an'])); };
/** Video -> GIF (maks 8 detik, lebar 480, 12 fps). */
function videoToGif(buf) {
  return withTmp(async (dir) => {
    const inp = path.join(dir, 'in.bin'), out = path.join(dir, 'out.gif');
    fs.writeFileSync(inp, buf);
    await run('ffmpeg', ['-y', '-v', 'error', '-t', '8', '-i', inp, '-vf', "fps=12,scale='min(480,iw)':-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer", out], 180000);
    return fs.readFileSync(out);
  });
}
/** Ambil satu frame video sebagai JPG pada detik tertentu. */
function frameAt(buf, sec) {
  return withTmp(async (dir) => {
    const inp = path.join(dir, 'in.bin'), out = path.join(dir, 'out.jpg');
    fs.writeFileSync(inp, buf);
    await run('ffmpeg', ['-y', '-v', 'error', '-ss', String(Math.max(0, sec || 0)), '-i', inp, '-frames:v', '1', '-q:v', '2', out], 60000);
    return fs.readFileSync(out);
  });
}
const IMG_FX = {
  hitamputih: 'hue=s=0', sepia: 'colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131', negatif: 'negate', blur: 'gblur=sigma=8',
  tajam: 'unsharp=5:5:1.2', terang: 'eq=brightness=0.12:contrast=1.05', gelap: 'eq=brightness=-0.12', kontras: 'eq=contrast=1.35', pixel: 'scale=iw/16:-2,scale=iw*16:-2:flags=neighbor',
  cermin: 'hflip', terbalik: 'vflip', kanan: 'transpose=1', kiri: 'transpose=2', vintage: 'curves=vintage,noise=alls=12:allf=t',
};
const imageFilter = async (buf, kind) => {
  if (!IMG_FX[kind]) throw new Error('Filter tidak dikenal. Pilihan: ' + Object.keys(IMG_FX).join(', '));
  return ffImage(buf, IMG_FX[kind], ['-q:v', '2'], 'jpg');
};

module.exports = { imageToSticker, videoToSticker, videoToStickerInfo, toAudio, compressVideo, trimVideo, stickerToImage, resizeImage, compressImage, imagesToPdf, makeQr, addExif, MAX_STICKER_SECONDS, audioFx, AUDIO_FX, videoSpeed, muteVideo, reverseVideo, rotateVideo, ROT, videoToGif, frameAt, imageFilter, IMG_FX };
};

/* ======================= reminders ======================= */
defs.reminders = function (module, exports, require) {const db = require('./db');

const MAX_PER_USER = 10, MAX_MS = 30 * 24 * 3600 * 1000;

/** "10m", "2j", "1j30m", "45d", "1h" (d=detik, m=menit, j=jam, h=hari) atau jam "14:30" (waktu server). */
function parseWhen(tok, now = Date.now()) {
  tok = String(tok || '').toLowerCase().trim();
  let m = /^(?:(\d+)h)?(?:(\d+)j)?(?:(\d+)m)?(?:(\d+)d)?$/.exec(tok);
  if (m && tok) {
    const ms = ((+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0)) * 1000;
    return ms >= 1000 && ms <= MAX_MS ? now + ms : null;
  }
  m = /^(\d{1,2})[:.](\d{2})$/.exec(tok);
  if (m && +m[1] < 24 && +m[2] < 60) {
    const d = new Date(now); d.setHours(+m[1], +m[2], 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  return null;
}

function add({ chat, sender, at, text }) {
  const d = db.get();
  if (d.reminders.filter((r) => r.sender === sender).length >= MAX_PER_USER) throw new Error(`Maksimal ${MAX_PER_USER} pengingat aktif per orang`);
  d.remSeq = (d.remSeq || 0) + 1;
  const r = { id: d.remSeq, chat, sender, at, text: String(text).slice(0, 500), tries: 0 };
  d.reminders.push(r); db.save();
  return r;
}
const list = (sender) => db.get().reminders.filter((r) => r.sender === sender).sort((a, b) => a.at - b.at);
function remove(id, sender, isOwner) {
  const d = db.get(), i = d.reminders.findIndex((r) => r.id === id && (isOwner || r.sender === sender));
  if (i < 0) return false;
  d.reminders.splice(i, 1); db.save();
  return true;
}

let ticking = false;
/** Kirim pengingat yang sudah jatuh tempo. send(chat, teks) dipanggil per pengingat; gagal = dicoba lagi (maks 5x). */
async function tick(send, now = Date.now()) {
  if (ticking) return 0;
  ticking = true;
  let sent = 0;
  try {
    const d = db.get();
    for (const r of d.reminders.filter((x) => x.at <= now)) {
      const late = now - r.at > 120000 ? ' (terlambat karena bot sempat mati)' : '';
      try { await send(r.chat, `⏰ Pengingat: ${r.text}${late}`); sent++; r.done = true; }
      catch (_) { if (++r.tries >= 5 || now - r.at > 7 * 86400000) r.done = true; }
    }
    if (d.reminders.some((r) => r.done)) { d.reminders = d.reminders.filter((r) => !r.done); db.save(); }
  } finally { ticking = false; }
  return sent;
}

module.exports = { parseWhen, add, list, remove, tick };
};

/* ======================= menu ======================= */
defs.menu = function (module, exports, require) {/** Tampilan menu WhatsApp: kartu info, kategori bernomor, halaman detail per kategori. */

const CATS = [
  ['Umum', '🏠', 'Info & bantuan'],
  ['Stiker & Gambar', '🖼️', 'Stiker, ukuran, filter, PDF'],
  ['Video & Audio', '🎬', 'Kompres, potong, efek, GIF'],
  ['Utilitas', '🧮', 'Hitung, satuan, kurs, tanggal'],
  ['Teks', '✍️', 'Huruf, gaya, terbilang, daftar'],
  ['Developer', '💻', 'JSON, hash, JWT, regex, cron'],
  ['QR & Link', '🔳', 'QR, Wi-Fi, tautan WhatsApp'],
  ['Pengingat', '⏰', 'Pengingat terjadwal'],
  ['Pemilik', '👑', 'Khusus pemilik bot'],
];
const META = Object.fromEntries(CATS.map(([n, e, d]) => [n, { emoji: e, desc: d }]));

const bold = (s) => [...s].map((c) => { const k = c.codePointAt(0); return k >= 65 && k <= 90 ? String.fromCodePoint(0x1D5D4 + k - 65) : k >= 97 && k <= 122 ? String.fromCodePoint(0x1D5EE + k - 97) : c; }).join('');

function greeting(now = new Date()) {
  const h = new Date(now.getTime() + 7 * 3600000).getUTCHours();
  return h < 4 ? ['🌙', 'Selamat malam'] : h < 11 ? ['🌅', 'Selamat pagi'] : h < 15 ? ['☀️', 'Selamat siang'] : h < 18 ? ['🌇', 'Selamat sore'] : ['🌃', 'Selamat malam'];
}

/** Kelompokkan perintah yang tampil untuk pengguna ini, urut sesuai CATS. */
function group(registry, isOwner) {
  const map = new Map();
  for (const c of registry) {
    if (c.hidden || (c.ownerOnly && !isOwner)) continue;
    if (!map.has(c.category)) map.set(c.category, []);
    map.get(c.category).push(c);
  }
  const order = CATS.map((x) => x[0]);
  return [...map.entries()].sort((a, b) => (order.indexOf(a[0]) + 99) % 99 - (order.indexOf(b[0]) + 99) % 99 || a[0].localeCompare(b[0]));
}

const RULE = '┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈';

function header(info) {
  const [em, hi] = greeting(info.now);
  return [
    '╭━━━━━━━━━━━━━━━━━━━╮',
    `┃   ✦ ${bold(info.botName.toUpperCase())} ✦`,
    '╰━━━━━━━━━━━━━━━━━━━╯',
    `${em} ${hi}, *${info.userName || 'kawan'}*!`,
    '',
    '┏━━━━━━━━━━━━━━━━━━━┓',
    `┃ 👑 Pemilik  : ${info.ownerName}`,
    `┃ ⚡ Mode     : ${info.mode}`,
    `┃ ⏳ Aktif    : ${info.uptime}`,
    `┃ 🧰 Perintah : ${info.total}`,
    '┗━━━━━━━━━━━━━━━━━━━┛',
  ].join('\n');
}

const wrapNames = (names, width = 34) => {
  const lines = []; let cur = '';
  for (const n of names) { if ((cur + ' ' + n).trim().length > width && cur) { lines.push(cur); cur = n; } else cur = (cur + ' ' + n).trim(); }
  if (cur) lines.push(cur);
  return lines;
};

/** Menu utama: kartu info + tiap kategori dengan daftar nama perintah ringkas. */
function overview(registry, info) {
  const groups = group(registry, info.isOwner), p = info.prefix;
  const total = groups.reduce((a, [, l]) => a + l.length, 0);
  let t = header({ ...info, total });
  groups.forEach(([cat, list], i) => {
    const m = META[cat] || { emoji: '📌', desc: '' };
    t += `\n\n╭─❮ ${m.emoji} *${cat.toUpperCase()}* ❯ ${i + 1}\n`;
    t += wrapNames(list.map((c) => '`' + p + c.name + '`')).map((l) => '│ ' + l).join('\n');
    t += '\n╰' + RULE;
  });
  t += `\n\n💡 *Detail & contoh:*\n• ${p}menu <nomor/nama> — mis. ${p}menu 4 atau ${p}menu utilitas\n• ${p}menu semua — semua perintah beserta fungsinya\n📎 Perintah media: kirim atau *balas* gambar/video/audio dengan perintahnya.\n\n_Sumber alat: Shin Tools — sama dengan versi web._`;
  return [t];
}

/** Halaman satu kategori: perintah, fungsi, dan cara pakai. */
function page(cat, list, info) {
  const m = META[cat] || { emoji: '📌', desc: '' }, p = info.prefix;
  let t = `╭━━━━━━━━━━━━━━━━━━━╮\n┃ ${m.emoji} *${cat.toUpperCase()}*\n┃ ${m.desc}\n╰━━━━━━━━━━━━━━━━━━━╯\n`;
  for (const c of list) {
    t += `\n➤ *${p}${c.usage}*\n   ╰ ${c.desc}` + (c.aliases && c.aliases.length ? `\n   ╰ alias: ${c.aliases.map((a) => p + a).join(' ')}` : '');
  }
  t += `\n\n┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈\n↩️ ${p}menu — kembali ke daftar kategori`;
  return t;
}

/** Semua perintah, dipecah jadi beberapa pesan agar tidak terpotong batas WhatsApp. */
function full(registry, info) {
  const groups = group(registry, info.isOwner), p = info.prefix, out = [];
  let cur = header({ ...info, total: groups.reduce((a, [, l]) => a + l.length, 0) });
  for (const [cat, list] of groups) {
    const m = META[cat] || { emoji: '📌' };
    const blk = `\n\n╭─❮ ${m.emoji} *${cat.toUpperCase()}* ❯\n` + list.map((c) => `│ ➤ ${p}${c.usage}\n│    ${c.desc}`).join('\n') + '\n╰' + RULE;
    if ((cur + blk).length > 3600) { out.push(cur); cur = blk.trim(); } else cur += blk;
  }
  out.push(cur);
  return out;
}

/** Cari kategori dari nomor atau nama (awalan, tanpa huruf besar/kecil). */
function findCategory(groups, q) {
  const s = String(q || '').trim().toLowerCase(); if (!s) return null;
  if (/^\d+$/.test(s)) return groups[+s - 1] || null;
  return groups.find(([n]) => n.toLowerCase() === s) || groups.find(([n]) => n.toLowerCase().startsWith(s)) || groups.find(([n]) => n.toLowerCase().includes(s)) || null;
}

function build(registry, info, arg) {
  const a = String(arg || '').trim().toLowerCase();
  if (!a) return overview(registry, info);
  if (['semua', 'all', 'full', 'lengkap'].includes(a)) return full(registry, info);
  const groups = group(registry, info.isOwner), hit = findCategory(groups, a);
  if (hit) return [page(hit[0], hit[1], info)];
  const cmd = registry.find((c) => !c.hidden && (!c.ownerOnly || info.isOwner) && (c.name === a || (c.aliases || []).includes(a)));
  if (cmd) return [`➤ *${info.prefix}${cmd.usage}*\n   ╰ ${cmd.desc}\n   ╰ kategori: ${cmd.category}` + (cmd.aliases && cmd.aliases.length ? `\n   ╰ alias: ${cmd.aliases.map((x) => info.prefix + x).join(' ')}` : '')];
  return [`Kategori atau perintah "${arg}" tidak ditemukan.\nKetik *${info.prefix}menu* untuk daftar kategori.`];
}

module.exports = { build, overview, page, full, group, findCategory, greeting, CATS, META };
};

/* ======================= commands ======================= */
defs.commands = function (module, exports, require) {const cfg = require('./config');
const db = require('./db');
const media = require('./media');
const reminders = require('./reminders');
const tools = require('./tools');
const menu = require('./menu');
const webapi = require('./webapi');

const pdfQueue = new Map(); // nomor -> { items: Buffer[], at }
const PDF_MAX = 15;
const startedAt = Date.now();

const fmtUp = (ms) => {
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return (d ? d + 'h ' : '') + (h ? h + 'j ' : '') + m + 'm ' + (s % 60) + 'd';
};

/** Kalkulator aman: hanya angka dan operator, tanpa eval variabel. */
function safeCalc(expr) {
  const e = String(expr).replace(/\s+/g, '').replace(/,/g, '.').replace(/x/gi, '*').replace(/\^/g, '**').replace(/:/g, '/');
  if (!e || e.length > 80) throw new Error('Ekspresi kosong atau terlalu panjang');
  if (!/^[0-9+\-*/().%]+$/.test(e)) throw new Error('Hanya angka dan + - * / ^ % ( ) yang diizinkan');
  if (/\*\*\d{3,}/.test(e)) throw new Error('Pangkat terlalu besar');
  const v = Function('"use strict";return (' + e + ')')();
  if (typeof v !== 'number' || !isFinite(v)) throw new Error('Hasil tidak valid');
  return v;
}

const fmtWhen = (t) => new Date(t).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

const need = (ctx, kinds) => async () => {
  const m = await ctx.getMedia();
  if (!m || !kinds.includes(m.kind)) return null;
  return m;
};


/** Teks perintah; bila kosong, pakai teks pesan yang dibalas. */
const bodyOf = (ctx) => (ctx.text || ctx.quotedText || '').trim();
/** Untuk perintah berpola "<sub> <isi>": bila isi kosong, ambil dari pesan yang dibalas. */
const withQuoted = (ctx) => {
  const sub = ctx.args[0] || '';
  const rest = ctx.text.slice(ctx.text.indexOf(sub) + sub.length).trim();
  return [ctx.args, !rest && ctx.quotedText ? (ctx.text + '\n' + ctx.quotedText).trim() : ctx.text];
};
/** Ubah "Contoh: diskon 1 2" menjadi "Contoh: .diskon 1 2" agar sesuai awalan bot. */
const addPrefix = (prefix, msg) => {
  const names = [...new Set(registry.flatMap((c) => [c.name, ...(c.aliases || []).filter((a) => a.length > 2)]))].sort((a, b) => b.length - a.length);
  const re = new RegExp('(^|\\n)((?:Contoh: |• )?)(' + names.join('|') + ')(?=[ \\n]|$)', 'g');
  return msg.replace(re, (m, a, b, c) => a + b + prefix + c);
};
/** Bungkus perintah teks: galat validasi tampil ramah, bukan "Terjadi kesalahan". */
const T = (fn) => async (ctx) => {
  let r;
  try { r = await fn(ctx); } catch (e) { return ctx.reply('⚠️ ' + addPrefix(ctx.prefix, e.message || 'Gagal diproses')); }
  if (r) return ctx.reply(r);
};
const sub = (ctx, kinds, hint) => async () => {
  const m = await ctx.getMedia();
  if (!m || !kinds.includes(m.kind)) throw new Error(hint);
  return m;
};
function parseSatuan(args) {
  const a = args.slice(); const m = /^(-?[\d.,]+)(.*)$/.exec(a[0] || '');
  if (!m) throw new Error('Contoh: satuan 5 km m\nsatuan 100 c f\nsatuan 2 gb mb');
  a[0] = m[1]; if (m[2]) a.splice(1, 0, m[2]);
  const rest = a.slice(1).filter((x) => !/^(ke|to|->|→)$/i.test(x));
  if (rest.length < 2) throw new Error('Contoh: satuan 5 km m\nsatuan 100 c f\nsatuan 2 gb mb');
  const v = parseFloat(a[0].replace(',', '.')); if (!Number.isFinite(v)) throw new Error('Nilai harus angka');
  const r = tools.convert(v, rest[0], rest[1]);
  return `📏 ${tools.nf(v, 6)} ${r.from} = *${tools.nf(r.result, 8)} ${r.to}*  _(${r.cat})_`;
}

const registry = [
  // ---------- Umum ----------
  { name: 'menu', aliases: ['help', 'bantuan', 'start'], category: 'Umum', desc: 'Daftar perintah. Detail: menu <nomor/nama>, semua: menu semua', usage: 'menu [kategori]',
    run: async (ctx) => {
      const info = { botName: cfg.botName, ownerName: cfg.ownerName, mode: db.get().mode, uptime: fmtUp(Date.now() - startedAt), userName: ctx.name, prefix: ctx.prefix, isOwner: !!ctx.isOwner, now: new Date() };
      for (const part of menu.build(registry, info, ctx.text)) await ctx.reply(part);
    } },
  { name: 'ping', category: 'Umum', desc: 'Cek kecepatan respons', usage: 'ping',
    run: async (ctx) => { const t = Date.now(); await ctx.reply('Pong! 🏓'); return ctx.reply(`Respons ${Date.now() - t} ms · aktif ${fmtUp(Date.now() - startedAt)}`); } },
  { name: 'info', aliases: ['botinfo'], category: 'Umum', desc: 'Info bot dan statistik', usage: 'info',
    run: async (ctx) => {
      const d = db.get();
      return ctx.reply(`*${cfg.botName}*\nPemilik: ${cfg.ownerName}\nMode: ${d.mode}\nPengguna: ${Object.keys(d.users).length}\nPerintah dijalankan: ${d.stats.commands}\nAktif: ${fmtUp(Date.now() - startedAt)}\nNode ${process.version}`);
    } },
  { name: 'owner', aliases: ['creator'], category: 'Umum', desc: 'Kontak pemilik bot', usage: 'owner',
    run: async (ctx) => ctx.reply(`Pemilik bot: *${cfg.ownerName}*` + (cfg.ownerNumbers[0] ? `\nwa.me/${cfg.ownerNumbers[0]}` : '')) },

  // ---------- Media ----------
  { name: 'sticker', aliases: ['s', 'stiker'], category: 'Stiker & Gambar', desc: 'Gambar/video/GIF jadi stiker. Video maks 10 dtk & 500 KB. Opsi: crop, angka = durasi dtk, 70% = resolusi', usage: 'sticker [crop] [6] [70%]', heavy: true,
    run: async (ctx) => {
      const m = await need(ctx, ['image', 'video', 'sticker'])();
      if (!m) return ctx.reply(`Kirim atau balas gambar/video dengan *${ctx.prefix}sticker*.\nVideo: atur sendiri bila hasil terlalu besar, mis. *${ctx.prefix}sticker 6* (durasi 6 detik) atau *${ctx.prefix}sticker 70%* (resolusi 70%).`);
      const opt = { mode: /crop|penuh|cover/i.test(ctx.text) ? 'cover' : 'contain', pack: cfg.stickerPack, author: cfg.stickerAuthor };
      for (const t of ctx.args) {
        let x;
        if ((x = /^(\d{2,3})%$/.exec(t))) opt.scale = Math.min(100, Math.max(30, +x[1])) / 100;
        else if ((x = /^(\d{1,2})(?:s|dtk|detik)?$/i.exec(t)) && +x[1] > 0) opt.seconds = Math.min(media.MAX_STICKER_SECONDS, +x[1]);
      }
      if (m.kind === 'sticker') return ctx.sendSticker(m.buffer);
      if (m.kind === 'video') {
        if (!opt.seconds && m.seconds > media.MAX_STICKER_SECONDS) await ctx.reply(`Video ${m.seconds} detik. Hanya ${media.MAX_STICKER_SECONDS} detik pertama yang dipakai (batas stiker WhatsApp).`);
        const r = await media.videoToStickerInfo(m.buffer, opt);
        await ctx.sendSticker(r.buffer);
        return ctx.reply(`Stiker ${r.width}×${r.height} · ${r.seconds.toFixed(1)} dtk · ${Math.round(r.bytes / 1024)} KB`
          + (r.reduced ? `\nDiperpendek/diperkecil otomatis agar ≤ 500 KB. Atur sendiri: ${ctx.prefix}sticker 6 atau ${ctx.prefix}sticker 70%` : ''));
      }
      return ctx.sendSticker(await media.imageToSticker(m.buffer, opt));
    } },
  { name: 'tomp3', aliases: ['mp3'], category: 'Video & Audio', desc: 'Balas video/pesan suara untuk jadi MP3', usage: 'tomp3', heavy: true,
    run: async (ctx) => {
      const m = await need(ctx, ['video', 'audio'])();
      if (!m) return ctx.reply(`Kirim atau balas video/pesan suara dengan *${ctx.prefix}tomp3*.`);
      return ctx.sendAudio(await media.toAudio(m.buffer));
    } },
  { name: 'kompresvideo', aliases: ['kvideo'], category: 'Video & Audio', desc: 'Kecilkan video ke ukuran tertentu (MB, default 15, batas kirim WhatsApp 16)', usage: 'kompresvideo [MB]', heavy: true,
    run: async (ctx) => {
      const m = await need(ctx, ['video'])();
      if (!m) return ctx.reply(`Kirim atau balas video dengan *${ctx.prefix}kompresvideo 10* (target 10 MB).`);
      const mb = Math.min(64, Math.max(1, parseFloat(String(ctx.args[0] || '15').replace(',', '.')) || 15));
      await ctx.reply('Memproses video, mohon tunggu…');
      const out = await media.compressVideo(m.buffer, mb);
      return ctx.sendVideo(out, `${(m.buffer.length / 1048576).toFixed(1)} MB → ${(out.length / 1048576).toFixed(1)} MB`);
    } },
  { name: 'potong', aliases: ['trim'], category: 'Video & Audio', desc: 'Potong video: potong <mulai> <selesai> (detik atau mm:ss)', usage: 'potong 5 15', heavy: true,
    run: async (ctx) => {
      const m = await need(ctx, ['video'])();
      const sec = (t) => { const p = String(t || '').split(':').map(Number); return p.some(isNaN) ? NaN : p.reduce((a, v) => a * 60 + v, 0); };
      const [from, to] = [sec(ctx.args[0]), sec(ctx.args[1])];
      if (!m || isNaN(from) || isNaN(to)) return ctx.reply(`Kirim atau balas video dengan *${ctx.prefix}potong 5 15* (dari detik 5 sampai 15) atau *${ctx.prefix}potong 0:30 1:10*.`);
      if (to <= from) return ctx.reply('Waktu selesai harus lebih besar dari waktu mulai.');
      if (m.seconds && from >= m.seconds) return ctx.reply(`Video hanya ${m.seconds} detik.`);
      return ctx.sendVideo(await media.trimVideo(m.buffer, from, to), `Potongan ${from}–${to} detik`);
    } },
  { name: 'toimg', aliases: ['toimage'], category: 'Stiker & Gambar', desc: 'Balas stiker untuk jadi gambar (GIF bila animasi)', usage: 'toimg', heavy: true,
    run: async (ctx) => {
      const m = await need(ctx, ['sticker'])();
      if (!m) return ctx.reply(`Balas sebuah stiker dengan *${ctx.prefix}toimg*.`);
      const r = await media.stickerToImage(m.buffer);
      return r.type === 'gif' ? ctx.sendDoc(r.buffer, 'stiker.gif', 'image/gif') : ctx.sendImage(r.buffer, 'Selesai');
    } },
  { name: 'resize', category: 'Stiker & Gambar', desc: 'Ubah ukuran gambar (sisi terpanjang, px)', usage: 'resize <px>', heavy: true,
    run: async (ctx) => {
      const px = parseInt(ctx.args[0], 10);
      if (!px || px < 32 || px > 6000) return ctx.reply(`Contoh: balas gambar dengan *${ctx.prefix}resize 800* (32 sampai 6000).`);
      const m = await need(ctx, ['image'])();
      if (!m) return ctx.reply('Kirim atau balas sebuah gambar.');
      return ctx.sendDoc(await media.resizeImage(m.buffer, px), `resize-${px}.jpg`, 'image/jpeg');
    } },
  { name: 'kompres', aliases: ['compress'], category: 'Stiker & Gambar', desc: 'Kompres gambar ke target KB', usage: 'kompres <kb>', heavy: true,
    run: async (ctx) => {
      const kb = parseInt(ctx.args[0], 10);
      if (!kb || kb < 10 || kb > 20000) return ctx.reply(`Contoh: balas gambar dengan *${ctx.prefix}kompres 200* (10 sampai 20000 KB).`);
      const m = await need(ctx, ['image'])();
      if (!m) return ctx.reply('Kirim atau balas sebuah gambar.');
      const out = await media.compressImage(m.buffer, kb);
      return ctx.sendDoc(out, `kompres-${Math.round(out.length / 1024)}kb.jpg`, 'image/jpeg');
    } },
  { name: 'topdf', category: 'Stiker & Gambar', desc: 'Satu gambar jadi PDF', usage: 'topdf', heavy: true,
    run: async (ctx) => {
      const m = await need(ctx, ['image'])();
      if (!m) return ctx.reply(`Kirim atau balas gambar dengan *${ctx.prefix}topdf*. Untuk banyak gambar pakai *${ctx.prefix}pdfadd* lalu *${ctx.prefix}pdfdone*.`);
      return ctx.sendDoc(await media.imagesToPdf([m.buffer]), 'dokumen.pdf', 'application/pdf');
    } },
  { name: 'pdfadd', category: 'Stiker & Gambar', desc: 'Tambah gambar ke antrean PDF (maks 15)', usage: 'pdfadd', heavy: true,
    run: async (ctx) => {
      const m = await need(ctx, ['image'])();
      if (!m) return ctx.reply('Kirim atau balas gambar yang ingin ditambahkan.');
      const q = pdfQueue.get(ctx.sender) || { items: [], at: 0 };
      if (q.items.length >= PDF_MAX) return ctx.reply(`Antrean penuh (${PDF_MAX}). Ketik *${ctx.prefix}pdfdone*.`);
      q.items.push(m.buffer); q.at = Date.now(); pdfQueue.set(ctx.sender, q);
      return ctx.reply(`Ditambahkan. Antrean: ${q.items.length} gambar. Ketik *${ctx.prefix}pdfdone* bila sudah selesai.`);
    } },
  { name: 'pdfdone', category: 'Stiker & Gambar', desc: 'Buat PDF dari antrean gambar', usage: 'pdfdone', heavy: true,
    run: async (ctx) => {
      const q = pdfQueue.get(ctx.sender);
      if (!q || !q.items.length) return ctx.reply(`Antrean kosong. Tambahkan gambar dengan *${ctx.prefix}pdfadd*.`);
      pdfQueue.delete(ctx.sender);
      return ctx.sendDoc(await media.imagesToPdf(q.items), 'dokumen.pdf', 'application/pdf');
    } },
  { name: 'pdfbatal', category: 'Stiker & Gambar', desc: 'Kosongkan antrean PDF', usage: 'pdfbatal',
    run: async (ctx) => { pdfQueue.delete(ctx.sender); return ctx.reply('Antrean PDF dikosongkan.'); } },

  // ---------- Alat ----------
  { name: 'qr', category: 'QR & Link', desc: 'Buat kode QR dari teks/tautan', usage: 'qr <teks>',
    run: async (ctx) => {
      if (!ctx.text) return ctx.reply(`Contoh: *${ctx.prefix}qr https://contoh.com*`);
      return ctx.sendImage(await media.makeQr(ctx.text), 'Kode QR');
    } },
  // Memakai API situs (worker.mjs), tanpa koneksi/pairing ke web: bot hanya memanggil WEB_API.
  { name: 'tourl', aliases: ['upload', 'catbox'], category: 'QR & Link', desc: 'Unggah gambar/video/audio/dokumen jadi tautan (Catbox). Tambah 1h/12h/24h/72h untuk tautan sementara', usage: 'tourl [24h]', heavy: true,
    run: async (ctx) => {
      const m = await ctx.getMedia();
      if (!m) return ctx.reply(`Kirim atau balas gambar/video/audio/dokumen dengan *${ctx.prefix}tourl* (atau *${ctx.prefix}tourl 24h* untuk tautan sementara).`);
      const temp = (ctx.args.find((a) => /^(1|12|24|72)h$/i.test(a)) || '').toLowerCase();
      const ext = ({ 'image/jpeg': 'jpg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'video/mp4': 'mp4', 'application/pdf': 'pdf' })[m.mimetype]
        || String(m.mimetype || '').split('/')[1].replace(/[^a-z0-9].*$/i, '') || 'bin';
      try {
        const url = await webapi.upload(m.buffer, 'file.' + ext, m.mimetype, temp);
        return ctx.reply(`🔗 ${url}${temp ? `\n_Berlaku ${temp}_` : ''}`);
      } catch (e) { return ctx.reply('⚠️ ' + e.message); }
    } },
  { name: 'pendek', aliases: ['short', 'shorten'], category: 'QR & Link', desc: 'Pendekkan tautan panjang', usage: 'pendek https://contoh.com/halaman-panjang',
    run: async (ctx) => {
      const u = bodyOf(ctx).split(/\s+/)[0];
      if (!/^https?:\/\/\S+$/i.test(u)) return ctx.reply(`Contoh: *${ctx.prefix}pendek https://contoh.com/halaman-panjang*`);
      try { return ctx.reply('🔗 ' + await webapi.short(u)); } catch (e) { return ctx.reply('⚠️ ' + e.message); }
    } },
  { name: 'hitung', aliases: ['calc', 'kalkulator'], category: 'Utilitas', desc: 'Kalkulator ilmiah: + − × ÷ ^ % ! √ sin cos tan log ln π. Tambah "rad" untuk radian', usage: 'hitung <ekspresi>',
    run: T((ctx) => {
      let e = bodyOf(ctx); if (!e) throw new Error('Contoh: hitung (12+8)*3/4\nhitung sin(30) + 2^10\nhitung 5! + √81');
      const rad = /^rad\b/i.test(e); if (rad) e = e.slice(3).trim();
      return `${e} = *${tools.fmtCalc(tools.calc(e, !rad))}*${rad ? ' _(radian)_' : ''}`;
    }) },
  { name: 'pilih', category: 'Utilitas', desc: 'Pilih acak dari beberapa opsi (pisah |)', usage: 'pilih a | b | c',
    run: async (ctx) => {
      const o = ctx.text.split('|').map((s) => s.trim()).filter(Boolean);
      if (o.length < 2) return ctx.reply(`Contoh: *${ctx.prefix}pilih makan | tidur | main*`);
      return ctx.reply('Pilihanku: *' + o[Math.floor(Math.random() * o.length)] + '*');
    } },
  { name: 'dadu', category: 'Utilitas', desc: 'Lempar dadu (opsional jumlah sisi)', usage: 'dadu [sisi]',
    run: async (ctx) => { const n = Math.min(1000, Math.max(2, parseInt(ctx.args[0], 10) || 6)); return ctx.reply(`🎲 d${n}: *${1 + Math.floor(Math.random() * n)}*`); } },

  // ---------- Utilitas (padanan alat web) ----------
  { name: 'persen', category: 'Utilitas', desc: 'Persen: 15% dari 200 · 25 dari 200 · 80 ke 100 (naik/turun)', usage: 'persen 15% dari 200', run: T((ctx) => tools.persen(ctx.args)) },
  { name: 'diskon', aliases: ['promo'], category: 'Utilitas', desc: 'Diskon bertingkat + PPN: harga, diskon %, diskon 2 %, PPN %', usage: 'diskon 250000 30 10 11', run: T((ctx) => tools.diskon(ctx.args)) },
  { name: 'margin', aliases: ['untung'], category: 'Utilitas', desc: 'Laba, margin, dan markup dari modal dan harga jual', usage: 'margin 70rb 100rb', run: T((ctx) => tools.margin(ctx.args)) },
  { name: 'satuan', aliases: ['konversi', 'unit'], category: 'Utilitas', desc: 'Konversi satuan: panjang, massa, volume, suhu, data, waktu, dll.', usage: 'satuan 5 km m', run: T((ctx) => parseSatuan(ctx.args)) },
  { name: 'kurs', aliases: ['currency'], category: 'Utilitas', desc: 'Konversi mata uang (kurs terbaru, cadangan offline)', usage: 'kurs 100 usd idr', run: T((ctx) => tools.kurs(ctx.args)) },
  { name: 'cicilan', aliases: ['kpr'], category: 'Utilitas', desc: 'Cicilan KPR/kredit: pinjaman, bunga %/thn, bulan [flat]', usage: 'cicilan 300jt 9 120', run: T((ctx) => tools.cicilan(ctx.args)) },
  { name: 'tabungan', category: 'Utilitas', desc: 'Hasil tabungan berbunga: awal, bulanan, bunga %/thn, tahun', usage: 'tabungan 10jt 1jt 6 10', run: T((ctx) => tools.tabungan(ctx.args)) },
  { name: 'bagi', aliases: ['patungan', 'split'], category: 'Utilitas', desc: 'Bagi tagihan: subtotal, orang, service %, pajak %, tip %', usage: 'bagi 450rb 4 5 10', run: T((ctx) => tools.bagi(ctx.args)) },
  { name: 'zakat', category: 'Utilitas', desc: 'Zakat penghasilan / maal / emas dengan nisab 85 g emas', usage: 'zakat penghasilan 12jt 1,5jt', run: T((ctx) => tools.zakat(ctx.args)) },
  { name: 'thr', category: 'Utilitas', desc: 'THR menurut gaji dan masa kerja (proporsional bila < 12 bulan)', usage: 'thr 8jt 6', run: T((ctx) => tools.thr(ctx.args)) },
  { name: 'pph21', aliases: ['pajakgaji'], category: 'Utilitas', desc: 'Perkiraan PPh 21 setahun: gaji/bulan, status PTKP, bonus, iuran', usage: 'pph21 10jt tk0', run: T((ctx) => tools.pph21(ctx.args)) },
  { name: 'emas', category: 'Utilitas', desc: 'Nilai emas dari gram, harga 24K, dan karat', usage: 'emas 10 1,5jt 22', run: T((ctx) => tools.emas(ctx.args)) },
  { name: 'bensin', aliases: ['bbm', 'perjalanan'], category: 'Utilitas', desc: 'Biaya BBM dan patungan perjalanan: km, km/L, harga, pp, orang, tol', usage: 'bensin 120 12 10rb pp 4 50rb', run: T((ctx) => tools.bensin(ctx.args)) },
  { name: 'zona', aliases: ['timezone', 'jam'], category: 'Utilitas', desc: 'Ubah jam antar zona waktu (WIB, WITA, WIT, London, dll.)', usage: 'zona 12:00 wib', run: T((ctx) => tools.zona(ctx.args)) },
  { name: 'bmi', category: 'Utilitas', desc: 'BMI, berat sehat, BMR, kalori: tinggi cm, berat kg, umur, p/w', usage: 'bmi 165 60 25 p', run: T((ctx) => tools.bmi(ctx.args)) },
  { name: 'sandi', aliases: ['password', 'pass'], category: 'Utilitas', desc: 'Buat kata sandi / PIN / frasa acak yang aman', usage: 'sandi [panjang] [pin|frasa]', run: T((ctx) => tools.sandi(ctx.args)) },
  { name: 'umur', aliases: ['usia'], category: 'Utilitas', desc: 'Hitung umur, hari ke ulang tahun, dan weton', usage: 'umur 2000-01-31', run: T((ctx) => tools.umur(ctx.args)) },
  { name: 'selisih', category: 'Utilitas', desc: 'Selisih dua tanggal (hari, minggu, tahun-bulan-hari)', usage: 'selisih 2024-01-01 2024-12-31', run: T((ctx) => tools.selisih(ctx.args)) },
  { name: 'tambahhari', aliases: ['tanggal'], category: 'Utilitas', desc: 'Tambah/kurangi hari dari sebuah tanggal', usage: 'tambahhari 2024-01-01 30', run: T((ctx) => tools.tanggalTambah(ctx.args)) },
  { name: 'weton', category: 'Utilitas', desc: 'Hari dan pasaran Jawa (weton) suatu tanggal', usage: 'weton 2000-01-31', run: T((ctx) => tools.wetonCmd(ctx.args)) },
  { name: 'acak', aliases: ['shuffle'], category: 'Utilitas', desc: 'Acak urutan daftar (pisah koma atau baris baru)', usage: 'acak a, b, c, d', run: T((ctx) => tools.acak(bodyOf(ctx))) },
  { name: 'tim', category: 'Utilitas', desc: 'Bagi nama menjadi beberapa tim acak', usage: 'tim 2 Ani, Budi, Cici, Dedi', run: T((ctx) => tools.tim(ctx.args, ctx.text || ctx.quotedText || '')) },

  // ---------- Teks ----------
  { name: 'huruf', aliases: ['case'], category: 'Teks', desc: 'Ubah huruf: besar, kecil, judul, kalimat, camel, pascal, snake, kebab, slug, balik, tukar', usage: 'huruf besar halo dunia', run: T((ctx) => { const [a, t] = withQuoted(ctx); return tools.huruf(a, t); }) },
  { name: 'hitungkata', aliases: ['kata', 'wc'], category: 'Teks', desc: 'Hitung kata, karakter, kalimat, dan waktu baca (bisa balas pesan)', usage: 'hitungkata <teks>', run: T((ctx) => tools.hitungKata(bodyOf(ctx))) },
  { name: 'gaya', aliases: ['font', 'fancy'], category: 'Teks', desc: 'Ubah teks ke 12 gaya unik: tebal, miring, bulat, kotak, dll.', usage: 'gaya Halo Dunia', run: T((ctx) => tools.gaya(bodyOf(ctx))) },
  { name: 'terbilang', category: 'Teks', desc: 'Angka jadi kata (Indonesia, rupiah, Inggris) + Romawi', usage: 'terbilang 1234567', run: T((ctx) => tools.terbilang(ctx.args)) },
  { name: 'romawi', aliases: ['roman'], category: 'Teks', desc: 'Angka ⇄ angka Romawi (1–3999)', usage: 'romawi 1994', run: T((ctx) => tools.romawi(ctx.args)) },
  { name: 'rapikan', aliases: ['list'], category: 'Teks', desc: 'Rapikan daftar: urut, urutbalik, unik, nomor, acak, balik (daftar di baris bawah)', usage: 'rapikan urut', run: T((ctx) => { const [a, t] = withQuoted(ctx); return tools.rapikan(a, t); }) },

  // ---------- Developer ----------
  { name: 'json', category: 'Developer', desc: 'Rapikan / perkecil / cek / urutkan kunci JSON dengan lokasi galat', usage: 'json {"a":1}', run: T((ctx) => { const [a, t] = withQuoted(ctx); return tools.json(a, t); }) },
  { name: 'base64', aliases: ['b64'], category: 'Developer', desc: 'Encode / decode Base64 (aman untuk Unicode)', usage: 'base64 enc Halo', run: T((ctx) => { const [a, t] = withQuoted(ctx); return tools.base64(a, t); }) },
  { name: 'hash', aliases: ['md5', 'sha256'], category: 'Developer', desc: 'Hash MD5 / SHA-1 / SHA-256 / SHA-512 dari teks', usage: 'hash Halo', run: T((ctx) => { const [a, t] = withQuoted(ctx); return /^(md5|sha256)$/.test(ctx.cmdName) ? tools.hash([ctx.cmdName, ...a], ctx.cmdName + ' ' + t) : tools.hash(a, t); }) },
  { name: 'uuid', aliases: ['ulid'], category: 'Developer', desc: 'ID unik acak: UUID v4, UUID v7, ULID', usage: 'uuid [v4|v7|ulid] [jumlah]', run: T((ctx) => tools.uuid(/ulid/i.test(ctx.cmdName || '') ? [...ctx.args, 'ulid'] : ctx.args)) },
  { name: 'jwt', category: 'Developer', desc: 'Baca isi token JWT; beri kunci untuk cek tanda tangan HS256', usage: 'jwt <token> [kunci]', run: T((ctx) => tools.jwt(ctx.args.length ? ctx.args : bodyOf(ctx).split(/\s+/))) },
  { name: 'waktu', aliases: ['epoch', 'timestamp'], category: 'Developer', desc: 'Unix timestamp ⇄ tanggal (WIB/WITA/WIT/UTC)', usage: 'waktu 1735689600', run: T((ctx) => tools.waktu(ctx.args)) },
  { name: 'url', category: 'Developer', desc: 'Encode / decode URL, atau bedah bagian-bagiannya', usage: 'url parse https://x.com/a?b=1', run: T((ctx) => { const [a, t] = withQuoted(ctx); return tools.url(a, t); }) },
  { name: 'warna', aliases: ['color'], category: 'Developer', desc: 'Warna HEX/RGB/HSL → semua format + cek kontras WCAG', usage: 'warna #14b8a6', run: T((ctx) => tools.warna(ctx.args)) },
  { name: 'encode', category: 'Developer', desc: 'Encode: morse, biner, hex, rot13, caesar', usage: 'encode morse Halo', run: T((ctx) => { const [a, t] = withQuoted(ctx); return tools.encode('enc', a, t); }) },
  { name: 'decode', category: 'Developer', desc: 'Decode: morse, biner, hex, rot13, caesar', usage: 'decode morse .... .- .-.. ---', run: T((ctx) => { const [a, t] = withQuoted(ctx); return tools.encode('dec', a, t); }) },
  { name: 'regex', category: 'Developer', desc: 'Uji pola regex pada teks: /pola/flag | teks', usage: 'regex /\\d+/g | tahun 2024', run: T((ctx) => tools.regex(ctx.text)) },
  { name: 'cron', category: 'Developer', desc: 'Jadwal berikutnya dari ekspresi cron 5 bagian', usage: 'cron */15 9-17 * * 1-5', run: T((ctx) => tools.cron(ctx.args)) },

  // ---------- QR & Link ----------
  { name: 'qrwifi', aliases: ['wifi'], category: 'QR & Link', desc: 'QR untuk masuk Wi-Fi: nama, sandi, [WPA|WEP|nopass]', usage: 'qrwifi NamaWifi sandi123',
    run: T(async (ctx) => { const str = tools.wifiString(ctx.args); await ctx.sendImage(await media.makeQr(str), `📶 Wi-Fi: ${ctx.args[0]}\nPindai untuk tersambung.`); }) },
  { name: 'walink', aliases: ['wa'], category: 'QR & Link', desc: 'Buat tautan wa.me (+ QR) dengan pesan awal', usage: 'walink 08123456789 Halo!',
    run: T(async (ctx) => { const link = tools.waLink(ctx.args); await ctx.sendImage(await media.makeQr(link), link); }) },

  // ---------- Stiker & Gambar: filter ----------
  { name: 'filter', aliases: ['efek'], category: 'Stiker & Gambar', desc: 'Filter gambar: ' + Object.keys(media.IMG_FX).join(', '), usage: 'filter sepia', heavy: true,
    run: T(async (ctx) => {
      const k = (ctx.args[0] || '').toLowerCase();
      if (!media.IMG_FX[k]) throw new Error('Balas gambar dengan: filter <efek>\nEfek: ' + Object.keys(media.IMG_FX).join(', '));
      const m = await sub(ctx, ['image'], 'Kirim atau balas sebuah gambar dengan perintah ini.')();
      await ctx.sendImage(await media.imageFilter(m.buffer, k), `Filter: ${k}`);
    }) },

  // ---------- Video & Audio: efek ----------
  { name: 'audio', aliases: ['efekaudio'], category: 'Video & Audio', desc: 'Efek audio: ' + Object.keys(media.AUDIO_FX).join(', ') + ', volume <n>, cepat <n>', usage: 'audio nightcore', heavy: true,
    run: T(async (ctx) => {
      const k = (ctx.args[0] || '').toLowerCase();
      if (!k) throw new Error('Balas audio/video dengan: audio <efek>\nEfek: ' + Object.keys(media.AUDIO_FX).join(', ') + ', volume 2, cepat 1.5');
      const m = await sub(ctx, ['audio', 'video'], 'Kirim atau balas audio/video dengan perintah ini.')();
      await ctx.reply('Memproses audio, mohon tunggu…');
      await ctx.sendAudio(await media.audioFx(m.buffer, k, ctx.args[1]));
    }) },
  { name: 'kecepatan', aliases: ['speed'], category: 'Video & Audio', desc: 'Ubah kecepatan video 0,25×–4× (suara ikut)', usage: 'kecepatan 2', heavy: true,
    run: T(async (ctx) => {
      const x = parseFloat(String(ctx.args[0] || '').replace(',', '.'));
      if (!x || x < 0.25 || x > 4) throw new Error('Contoh: balas video dengan kecepatan 2 (0,25 sampai 4)');
      const m = await sub(ctx, ['video'], 'Kirim atau balas sebuah video.')();
      await ctx.reply('Memproses video, mohon tunggu…');
      await ctx.sendVideo(await media.videoSpeed(m.buffer, x), `Kecepatan ${x}×`);
    }) },
  { name: 'bisu', aliases: ['mute'], category: 'Video & Audio', desc: 'Hapus suara dari video', usage: 'bisu', heavy: true,
    run: T(async (ctx) => { const m = await sub(ctx, ['video'], 'Kirim atau balas sebuah video.')(); await ctx.sendVideo(await media.muteVideo(m.buffer), 'Tanpa suara'); }) },
  { name: 'mundur', aliases: ['reverse'], category: 'Video & Audio', desc: 'Putar video terbalik (maks 20 detik pertama)', usage: 'mundur', heavy: true,
    run: T(async (ctx) => { const m = await sub(ctx, ['video'], 'Kirim atau balas sebuah video.')(); await ctx.reply('Memproses video, mohon tunggu…'); await ctx.sendVideo(await media.reverseVideo(m.buffer), 'Video terbalik'); }) },
  { name: 'putar', aliases: ['rotate'], category: 'Video & Audio', desc: 'Putar/cermin video: ' + Object.keys(media.ROT).join(', '), usage: 'putar kanan', heavy: true,
    run: T(async (ctx) => {
      const k = (ctx.args[0] || '').toLowerCase(); if (!media.ROT[k]) throw new Error('Contoh: balas video dengan putar kanan\nPilihan: ' + Object.keys(media.ROT).join(', '));
      const m = await sub(ctx, ['video'], 'Kirim atau balas sebuah video.')(); await ctx.sendVideo(await media.rotateVideo(m.buffer, k), `Putar: ${k}`);
    }) },
  { name: 'togif', aliases: ['gif'], category: 'Video & Audio', desc: 'Video jadi GIF (maks 8 detik, lebar 480)', usage: 'togif', heavy: true,
    run: T(async (ctx) => { const m = await sub(ctx, ['video'], 'Kirim atau balas sebuah video.')(); await ctx.reply('Membuat GIF, mohon tunggu…'); await ctx.sendDoc(await media.videoToGif(m.buffer), 'video.gif', 'image/gif'); }) },
  { name: 'frame', aliases: ['cuplik'], category: 'Video & Audio', desc: 'Ambil satu gambar dari video pada detik tertentu', usage: 'frame 5', heavy: true,
    run: T(async (ctx) => {
      const t = ctx.args[0] ? parseFloat(String(ctx.args[0]).replace(',', '.')) : 0; if (!Number.isFinite(t) || t < 0) throw new Error('Contoh: balas video dengan frame 5 (detik ke-5)');
      const m = await sub(ctx, ['video'], 'Kirim atau balas sebuah video.')(); await ctx.sendImage(await media.frameAt(m.buffer, t), `Detik ke-${t}`);
    }) },

  // ---------- Pemilik ----------
  { name: 'mode', category: 'Pemilik', ownerOnly: true, desc: 'Atur mode: public atau self', usage: 'mode public|self',
    run: async (ctx) => {
      const v = (ctx.args[0] || '').toLowerCase();
      if (!['public', 'self'].includes(v)) return ctx.reply(`Mode sekarang: *${db.get().mode}*. Pakai: ${ctx.prefix}mode public atau ${ctx.prefix}mode self`);
      db.get().mode = v; db.save();
      return ctx.reply(`Mode diubah ke *${v}*.` + (v === 'self' ? ' Hanya pemilik yang dilayani.' : ''));
    } },
  { name: 'ban', category: 'Pemilik', ownerOnly: true, desc: 'Blokir pengguna dari bot', usage: 'ban <nomor>',
    run: async (ctx) => {
      const n = cfg.digits(ctx.args[0] || ctx.mentioned[0] || '');
      if (!n) return ctx.reply(`Contoh: ${ctx.prefix}ban 6281234567890 (atau tag orangnya)`);
      if (cfg.ownerNumbers.includes(n)) return ctx.reply('Pemilik tidak bisa diblokir.');
      const d = db.get(); if (!d.banned.includes(n)) d.banned.push(n); db.save();
      return ctx.reply(`${n} diblokir dari bot.`);
    } },
  { name: 'unban', category: 'Pemilik', ownerOnly: true, desc: 'Buka blokir pengguna', usage: 'unban <nomor>',
    run: async (ctx) => {
      const n = cfg.digits(ctx.args[0] || ctx.mentioned[0] || '');
      const d = db.get(); d.banned = d.banned.filter((x) => x !== n); db.save();
      return ctx.reply(`${n || 'Nomor'} dibuka blokirnya.`);
    } },
  { name: 'bc', aliases: ['broadcast'], category: 'Pemilik', ownerOnly: true, desc: 'Kirim pesan ke semua pengguna bot', usage: 'bc <pesan>',
    run: async (ctx) => {
      if (!ctx.text) return ctx.reply(`Contoh: ${ctx.prefix}bc Halo semua!`);
      const list = Object.keys(db.get().users).filter((n) => !db.get().banned.includes(n));
      await ctx.reply(`Mengirim ke ${list.length} pengguna (jeda 2 detik per pesan)…`);
      let ok = 0;
      for (const n of list) { try { await ctx.sendTo(n + '@s.whatsapp.net', `📢 *Pengumuman*\n${ctx.text}`); ok++; } catch (e) { /* lewati */ } await new Promise((r) => setTimeout(r, 2000)); }
      return ctx.reply(`Selesai: ${ok}/${list.length} terkirim.`);
    } },
  { name: 'stats', category: 'Pemilik', ownerOnly: true, desc: 'Statistik penggunaan perintah', usage: 'stats',
    run: async (ctx) => {
      const d = db.get(), top = Object.entries(d.stats.byCommand).sort((a, b) => b[1] - a[1]).slice(0, 8);
      return ctx.reply(`Pengguna: ${Object.keys(d.users).length}\nDiblokir: ${d.banned.length}\nTotal perintah: ${d.stats.commands}\n\n` + (top.map(([k, v]) => `${k}: ${v}`).join('\n') || 'Belum ada data'));
    } },
  // ---------- Pengingat ----------
  { name: 'ingatkan', aliases: ['remind', 'pengingat'], category: 'Pengingat', desc: 'Pengingat: ingatkan 10m minum obat | 1j30m | 14:30 rapat', usage: 'ingatkan 10m <pesan>',
    run: async (ctx) => {
      const [when, ...rest] = ctx.args, text = rest.join(' ').trim(), at = reminders.parseWhen(when);
      if (!at || !text) return ctx.reply(`Format: *${ctx.prefix}ingatkan 10m minum obat*\nWaktu: d=detik, m=menit, j=jam, h=hari (mis. 1j30m, 2h) atau jam 14:30 (waktu server). Maks 30 hari.`);
      const r = reminders.add({ chat: ctx.chat || ctx.sender + '@s.whatsapp.net', sender: ctx.sender, at, text });
      return ctx.reply(`⏰ Siap. Pengingat #${r.id} pada ${fmtWhen(at)}:\n${text}`);
    } },
  { name: 'pengingatku', aliases: ['ingatan'], category: 'Pengingat', desc: 'Daftar pengingat aktif; batalkan dengan batalingat <no>', usage: 'pengingatku',
    run: async (ctx) => {
      const l = reminders.list(ctx.sender);
      return ctx.reply(l.length ? l.map((r) => `#${r.id} · ${fmtWhen(r.at)} · ${r.text}`).join('\n') + `\n\nBatalkan: ${ctx.prefix}batalingat <no>` : 'Belum ada pengingat aktif.');
    } },
  { name: 'batalingat', aliases: ['hapusingat'], category: 'Pengingat', desc: 'Batalkan pengingat berdasarkan nomor', usage: 'batalingat <no>',
    run: async (ctx) => {
      const id = parseInt(String(ctx.args[0] || '').replace('#', ''), 10);
      if (!id) return ctx.reply(`Contoh: *${ctx.prefix}batalingat 3* (lihat nomor lewat ${ctx.prefix}pengingatku)`);
      return ctx.reply(reminders.remove(id, ctx.sender, ctx.isOwner) ? `Pengingat #${id} dibatalkan.` : 'Pengingat tidak ditemukan.');
    } },
];

const index = new Map();
for (const c of registry) { index.set(c.name, c); (c.aliases || []).forEach((a) => index.set(a, c)); }
const find = (n) => index.get(String(n).toLowerCase());

/** Daftar perintah untuk panel web (tanpa fungsi). */
const publicList = () => registry.filter((c) => !c.hidden).map((c) => ({ name: c.name, aliases: c.aliases || [], category: c.category, desc: c.desc, usage: c.usage, ownerOnly: !!c.ownerOnly }));

module.exports = { registry, find, publicList, safeCalc, fmtUp, pdfQueue, addPrefix };
};

/* ======================= handler ======================= */
defs.handler = function (module, exports, require) {const cfg = require('./config');
const db = require('./db');
const commands = require('./commands');

const lastUse = new Map(); // nomor -> timestamp
const busy = new Set();    // nomor yang sedang memproses perintah berat

/**
 * Memproses satu pesan teks. Mengembalikan 'ignored' | 'blocked' | 'cooldown' | 'busy' | 'unknown' | 'ok' | 'error'.
 * ctx wajib punya: sender, isOwner, reply(), plus fungsi media yang dipakai perintah.
 */
async function dispatch(ctx, raw) {
  const text = String(raw || '').trim();
  if (!text.startsWith(cfg.prefix)) return 'ignored';
  const body = text.slice(cfg.prefix.length).trim();
  if (!body) return 'ignored';
  const [name, ...args] = body.split(/\s+/);
  const cmd = commands.find(name);
  if (!cmd) return 'unknown'; // diam saja, tidak membalas perintah yang tidak dikenal

  const d = db.get();
  if (!ctx.isOwner && d.banned.includes(ctx.sender)) return 'blocked';
  if (!ctx.isOwner && d.mode === 'self') return 'blocked';
  if (cmd.ownerOnly && !ctx.isOwner) { await ctx.reply('Perintah ini hanya untuk pemilik bot.'); return 'blocked'; }

  const now = Date.now();
  if (!ctx.isOwner && now - (lastUse.get(ctx.sender) || 0) < cfg.cooldownMs) return 'cooldown';
  lastUse.set(ctx.sender, now);

  if (cmd.heavy) {
    if (busy.has(ctx.sender)) { await ctx.reply('Tunggu, permintaan sebelumnya masih diproses.'); return 'busy'; }
    busy.add(ctx.sender);
  }
  ctx.prefix = cfg.prefix;
  ctx.cmdName = name.toLowerCase();
  ctx.args = args;
  ctx.text = body.slice(name.length).trim();
  ctx.mentioned = ctx.mentioned || [];
  try {
    db.touchUser(ctx.sender, ctx.name);
    db.countCommand(cmd.name);
    await cmd.run(ctx);
    return 'ok';
  } catch (e) {
    console.error(`[cmd:${cmd.name}]`, e && e.message);
    try { await ctx.reply('Terjadi kesalahan: ' + (e && e.message ? e.message : 'tidak diketahui')); } catch (_) { /* abaikan */ }
    return 'error';
  } finally {
    busy.delete(ctx.sender);
  }
}

module.exports = { dispatch, _lastUse: lastUse };
};

/* ======================= whatsapp ======================= */
defs.whatsapp = function (module, exports, require) {const fs = require('fs');
const pino = require('pino');
const QRCode = require('qrcode');
const cfg = require('./config');
const db = require('./db');
const { dispatch } = require('./handler');

const logger = pino({ level: process.env.LOG_LEVEL || 'silent' });

const state = { status: 'idle', qr: null, pairingCode: null, me: null, since: Date.now(), lastError: null };
let sock = null, starting = false, retry = 0, stopped = false;
const sentIds = new Set();
let qrShown = 0;
const track = (r) => { if (r?.key?.id) { sentIds.add(r.key.id); if (sentIds.size > 500) sentIds.delete(sentIds.values().next().value); } return r; };

const baileys = () => require('@whiskeysockets/baileys');
const numOf = (jid) => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');

/** Membuka lapisan pesan (ephemeral, view-once, dll.) sampai isi sebenarnya. */
function unwrap(m) {
  let x = m;
  for (let i = 0; i < 6 && x; i++) {
    const n = x.ephemeralMessage?.message || x.viewOnceMessage?.message || x.viewOnceMessageV2?.message || x.viewOnceMessageV2Extension?.message || x.documentWithCaptionMessage?.message || x.editedMessage?.message?.protocolMessage?.editedMessage;
    if (!n) break; x = n;
  }
  return x || {};
}
const textOf = (m) => m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || m.documentMessage?.caption || '';
const ctxInfoOf = (m) => m.extendedTextMessage?.contextInfo || m.imageMessage?.contextInfo || m.videoMessage?.contextInfo || m.stickerMessage?.contextInfo || m.documentMessage?.contextInfo || {};

function mediaKind(m) {
  if (m.imageMessage) return 'image';
  if (m.videoMessage) return 'video';
  if (m.stickerMessage) return 'sticker';
  if (m.audioMessage) return 'audio';
  if (m.documentMessage && /^image\//.test(m.documentMessage.mimetype || '')) return 'image';
  return null;
}

async function buildCtx(msg) {
  const { downloadMediaMessage } = baileys();
  const jid = msg.key.remoteJid;
  const isGroup = jid.endsWith('@g.us');
  const senderJid = isGroup ? (msg.key.participant || '') : jid;
  const sender = numOf(msg.key.fromMe ? (sock.user && sock.user.id) : senderJid);
  const inner = unwrap(msg.message);
  const info = ctxInfoOf(inner);
  const quotedRaw = info.quotedMessage ? unwrap(info.quotedMessage) : null;

  const send = async (to, content, opt) => track(await sock.sendMessage(to, content, opt));
  const q = { quoted: msg };

  return {
    chat: jid, sender, isGroup, name: msg.pushName || '',
    isOwner: cfg.ownerNumbers.includes(sender) || (msg.key.fromMe && (cfg.allowSelf || cfg.autoOwner)),
    mentioned: (info.mentionedJid || []).map(numOf),
    reply: (t) => send(jid, { text: String(t).slice(0, 4000) }, q),
    sendImage: (buffer, caption) => send(jid, { image: buffer, caption }, q),
    sendSticker: (buffer) => send(jid, { sticker: buffer }, q),
    sendVideo: (buffer, caption) => send(jid, { video: buffer, caption, mimetype: 'video/mp4' }, q),
    sendAudio: (buffer) => send(jid, { audio: buffer, mimetype: 'audio/mpeg' }, q),
    sendDoc: (buffer, fileName, mimetype) => send(jid, { document: buffer, fileName, mimetype }, q),
    sendTo: (to, text) => send(to, { text }),
    getMedia: async () => {
      // Prioritas: media pada pesan itu sendiri, lalu pesan yang dibalas.
      const candidates = [[inner, msg], quotedRaw && [quotedRaw, { key: { remoteJid: jid, id: info.stanzaId, participant: info.participant, fromMe: false }, message: info.quotedMessage }]].filter(Boolean);
      for (const [m, full] of candidates) {
        const kind = mediaKind(m); if (!kind) continue;
        const node = m.imageMessage || m.videoMessage || m.stickerMessage || m.audioMessage || m.documentMessage;
        const size = Number(node.fileLength || 0);
        if (size > 25 * 1024 * 1024) throw new Error('Berkas terlalu besar (maks 25 MB)');
        const buffer = await downloadMediaMessage(full, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage });
        return { kind, buffer, mimetype: node.mimetype, seconds: node.seconds || 0 };
      }
      return null;
    },
    quotedText: quotedRaw ? textOf(quotedRaw) : '',
    _raw: textOf(inner),
  };
}

async function onMessages({ messages, type }) {
  if (type !== 'notify') return;
  for (const msg of messages) {
    try {
      if (!msg.message || msg.key.remoteJid === 'status@broadcast' || msg.key.remoteJid?.endsWith('@newsletter')) continue;
      if (sentIds.has(msg.key.id)) continue;
      if (msg.key.fromMe && !(cfg.allowSelf || cfg.autoOwner)) continue;
      const ctx = await buildCtx(msg);
      if (!ctx._raw) continue;
      await dispatch(ctx, ctx._raw);
    } catch (e) { console.error('[wa] gagal memproses pesan:', e.message); }
  }
}

async function start() {
  if (starting || stopped || sock) return;
  starting = true;
  try {
    const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } = baileys();
    fs.mkdirSync(cfg.authDir, { recursive: true });
    const { state: auth, saveCreds } = await useMultiFileAuthState(cfg.authDir);
    let version; try { version = (await fetchLatestBaileysVersion()).version; } catch (_) { /* pakai bawaan */ }
    state.status = 'connecting'; state.qr = null; state.lastError = null;
    const me = makeWASocket({ version, auth, logger, browser: Browsers.ubuntu('Chrome'), printQRInTerminal: false, markOnlineOnConnect: false, syncFullHistory: false });
    sock = me;
    me.ev.on('creds.update', saveCreds);
    me.ev.on('messages.upsert', onMessages);
    me.ev.on('connection.update', async (u) => {
      if (sock !== me) return; // soket lama (sudah diganti) diabaikan
      if (u.qr) {
        state.status = 'qr';
        try { state.qr = await QRCode.toDataURL(u.qr, { margin: 1, width: 320 }); } catch (_) { /* abaikan */ }
        if (!cfg.isTermux && qrShown++ < 2) QRCode.toString(u.qr, { type: 'terminal', small: true }).then((t) => console.log('\n[wa] Pindai QR ini (WhatsApp > Perangkat tertaut), atau pakai panel web:\n' + t)).catch(() => {});
      }
      if (u.connection === 'open') { state.status = 'open'; state.qr = null; state.pairingCode = null; state.me = numOf(me.user?.id); state.since = Date.now(); retry = 0; qrShown = 0; console.log('[wa] terhubung sebagai', state.me); }
      if (u.connection === 'close') {
        const code = u.lastDisconnect?.error?.output?.statusCode;
        state.me = null; state.qr = null;
        if (code === DisconnectReason.loggedOut) {
          state.status = 'logged_out'; console.log('[wa] sesi keluar, hapus auth dan minta QR baru');
          fs.rmSync(cfg.authDir, { recursive: true, force: true });
        } else { state.status = 'closed'; state.lastError = 'Terputus (kode ' + code + ')'; }
        sock = null; starting = false;
        if (!stopped) setTimeout(start, Math.min(30000, 2000 * ++retry));
      }
    });
  } catch (e) {
    state.status = 'closed'; state.lastError = e.message; console.error('[wa] gagal memulai:', e.message);
    sock = null; starting = false; if (!stopped) setTimeout(start, Math.min(30000, 3000 * ++retry));
    return;
  }
  starting = false;
}

/** Kirim pesan teks ke nomor (format internasional) atau ID grup. Dipakai API /api/send. */
async function sendText(to, text) {
  if (!sock || state.status !== 'open') throw new Error('WhatsApp belum tersambung');
  const jid = String(to).includes('@') ? String(to) : cfg.digits(to) + '@s.whatsapp.net';
  if (jid.endsWith('@s.whatsapp.net')) {
    try { const [r] = await sock.onWhatsApp(jid); if (r && !r.exists) throw new Error('Nomor tidak terdaftar di WhatsApp'); }
    catch (e) { if (/terdaftar/.test(e.message)) throw e; }
  }
  const r = await sock.sendMessage(jid, { text: String(text).slice(0, 4000) });
  return track(r)?.key?.id || null;
}

async function requestPair(number) {
  const n = cfg.digits(number);
  if (n.length < 8) throw new Error('Nomor tidak valid (pakai format internasional, contoh 6281234567890)');
  if (!sock) throw new Error('Bot belum siap, coba lagi beberapa detik');
  if (sock.authState.creds.registered) throw new Error('Perangkat sudah tertaut');
  const code = await sock.requestPairingCode(n);
  state.pairingCode = code; return code;
}

async function logout() {
  try { if (sock) await sock.logout(); } catch (_) { /* sudah putus */ }
  fs.rmSync(cfg.authDir, { recursive: true, force: true });
  state.status = 'logged_out'; state.me = null; state.qr = null;
  if (sock) { try { sock.end(undefined); } catch (_) { /* abaikan */ } sock = null; }
  starting = false; setTimeout(start, 800);
}
function restart() { try { sock && sock.end(undefined); } catch (_) { /* abaikan */ } sock = null; starting = false; retry = 0; setTimeout(start, 500); }
function stop() { stopped = true; try { sock && sock.end(undefined); } catch (_) { /* abaikan */ } }

module.exports = { start, stop, restart, logout, requestPair, sendText, state, _internals: { unwrap, textOf, mediaKind } };
};

/* ======================= server ======================= */
defs.server = function (module, exports, require) {const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = require('./config');
const db = require('./db');
const commands = require('./commands');
const wa = require('./whatsapp');

const sessions = new Map(); // token sesi -> kedaluwarsa
const fails = new Map();    // ip -> { n, until }
const SESSION_MS = 12 * 3600 * 1000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const tokenOk = (given) => cfg.ownerToken.length >= 16 && crypto.timingSafeEqual(sha(given), sha(cfg.ownerToken));

const hits = new Map(); // ip -> [waktu, ...]
function rate(ip, max, ms) {
  const now = Date.now(), list = (hits.get(ip) || []).filter((t) => now - t < ms);
  list.push(now); hits.set(ip, list);
  return list.length <= max;
}

function cors(req, res) {
  const o = req.headers.origin;
  if (cfg.allowedOrigin.includes('*')) res.setHeader('Access-Control-Allow-Origin', '*');
  else if (o && cfg.allowedOrigin.includes(o)) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
}
function send(res, code, obj) {
  const b = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(b);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', (c) => { n += c.length; if (n > 10000) { reject(new Error('Body terlalu besar')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(new Error('JSON tidak valid')); } });
    req.on('error', reject);
  });
}
function authed(req) {
  const m = /^Bearer\s+([a-f0-9]{64})$/.exec(req.headers.authorization || '');
  if (!m) return false;
  const exp = sessions.get(m[1]);
  if (!exp) return false;
  if (exp < Date.now()) { sessions.delete(m[1]); return false; }
  return true;
}

async function api(req, res, url) {
  const p = url.pathname;
  const d = db.get();

  if (req.method === 'GET' && p === '/api/status') {
    return send(res, 200, { name: cfg.botName, owner: cfg.ownerName, status: wa.state.status, online: wa.state.status === 'open',
      uptime: Math.floor((Date.now() - wa.state.since) / 1000), mode: d.mode, commands: commands.publicList().filter((c) => !c.ownerOnly).length,
      users: Object.keys(d.users).length, prefix: cfg.prefix, me: wa.state.me, total: d.stats.commands });
  }
  if (req.method === 'GET' && p === '/api/commands') return send(res, 200, { prefix: cfg.prefix, list: commands.publicList().filter((c) => !c.ownerOnly) });

  // API kirim pesan (gratis): kunci API lewat header "Authorization: Bearer <kunci>" atau parameter ?key=
  if (p === '/api/send' && (req.method === 'GET' || req.method === 'POST')) {
    const body = req.method === 'POST' ? await readBody(req) : {};
    const q = (k) => body[k] ?? url.searchParams.get(k);
    const bearer = /^Bearer\s+(\S+)$/.exec(req.headers.authorization || '');
    const key = (bearer && bearer[1]) || q('key');
    if (!key || !tokenOk(key)) return send(res, 401, { error: 'Kunci API salah atau belum dikirim' });
    if (!rate(req.socket.remoteAddress, 30, 60000)) return send(res, 429, { error: 'Terlalu banyak permintaan (maks 30 per menit)' });
    const to = String(q('to') || '').trim(), text = String(q('message') ?? q('text') ?? '').trim();
    if (!/^\d{8,15}$/.test(to.replace(/\D/g, '')) && !/^\d{10,25}@g\.us$/.test(to)) return send(res, 400, { error: 'Parameter "to" harus nomor internasional, contoh 6281234567890' });
    if (!text) return send(res, 400, { error: 'Parameter "message" kosong' });
    try { return send(res, 200, { ok: true, id: await wa.sendText(to, text) }); }
    catch (e) { return send(res, e.message.includes('belum tersambung') ? 503 : 400, { error: e.message }); }
  }

  if (req.method === 'POST' && p === '/api/login') {
    const ip = req.socket.remoteAddress || '?';
    const f = fails.get(ip);
    if (f && f.until > Date.now() && f.n >= 5) return send(res, 429, { error: 'Terlalu banyak percobaan. Coba lagi nanti.' });
        const body = await readBody(req);
    if (!body.token || !tokenOk(body.token)) {
      const n = (f && f.until > Date.now() ? f.n : 0) + 1; fails.set(ip, { n, until: Date.now() + 10 * 60 * 1000 });
      return send(res, 401, { error: 'Token salah' });
    }
    fails.delete(ip);
    const s = crypto.randomBytes(32).toString('hex'); sessions.set(s, Date.now() + SESSION_MS);
    return send(res, 200, { ok: true, session: s, owner: cfg.ownerName, expiresIn: SESSION_MS / 1000 });
  }

  if (!p.startsWith('/api/owner/')) return send(res, 404, { error: 'Tidak ditemukan' });
  if (!authed(req)) return send(res, 401, { error: 'Belum masuk sebagai pemilik' });

  if (req.method === 'POST' && p === '/api/owner/logout-panel') { const m = /Bearer\s+(\S+)/.exec(req.headers.authorization); sessions.delete(m[1]); return send(res, 200, { ok: true }); }
  if (req.method === 'GET' && p === '/api/owner/state') {
    const top = Object.entries(d.stats.byCommand).sort((a, b) => b[1] - a[1]).slice(0, 5);
    return send(res, 200, { status: wa.state.status, qr: wa.state.qr, pairingCode: wa.state.pairingCode, me: wa.state.me, lastError: wa.state.lastError,
      mode: d.mode, banned: d.banned.length, users: Object.keys(d.users).length, totalCommands: d.stats.commands, top });
  }
  if (req.method === 'POST' && p === '/api/owner/pair') {
    try { const b = await readBody(req); return send(res, 200, { code: await wa.requestPair(b.number) }); }
    catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && p === '/api/owner/mode') {
    const b = await readBody(req);
    if (!['public', 'self'].includes(b.mode)) return send(res, 400, { error: 'Mode harus public atau self' });
    d.mode = b.mode; db.save(); return send(res, 200, { ok: true, mode: d.mode });
  }
  if (req.method === 'POST' && p === '/api/owner/restart') { wa.restart(); return send(res, 200, { ok: true }); }
  if (req.method === 'POST' && p === '/api/owner/logout') { await wa.logout(); return send(res, 200, { ok: true }); }
  return send(res, 404, { error: 'Tidak ditemukan' });
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname); if (rel === '/') rel = '/index.html';
  const full = path.resolve(cfg.rootDir, '.' + rel);
  const botDir = path.resolve(cfg.rootDir, 'bot');
  const ok = full.startsWith(path.resolve(cfg.rootDir) + path.sep) && !full.startsWith(botDir) && !rel.split('/').some((s) => s.startsWith('.'));
  if (!ok || !TYPES[path.extname(full).toLowerCase()] || !fs.existsSync(full) || !fs.statSync(full).isFile()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(full).toLowerCase()], 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(full).pipe(res);
}

function create() {
  return http.createServer(async (req, res) => {
    try {
      cors(req, res);
      if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (cfg.serveStatic && req.method === 'GET') return serveStatic(req, res, url);
      res.writeHead(404); res.end('Not found');
    } catch (e) { if (!res.headersSent) send(res, 400, { error: e.message }); else res.end(); }
  });
}
module.exports = { create, _sessions: sessions, _hits: hits };
};

/* ======================= pair ======================= */
defs.pair = function (module, exports, require) {const readline = require('readline');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Tanya satu baris di terminal. */
function askTty(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(q, (a) => { rl.close(); resolve(String(a).trim()); });
  });
}

/**
 * Tautkan WhatsApp lewat KODE (tanpa QR): cara termudah di HP/Termux karena QR tidak bisa dipindai di layar yang sama.
 * Berjalan hanya bila belum tertaut (status "qr"). number kosong + ask tersedia = tanya nomor di terminal.
 */
async function pairFlow({ state, request, number = '', ask = null, log = console.log, wait = 500, tries = 120 }) {
  for (let i = 0; i < tries && state.status !== 'qr'; i++) {
    if (state.status === 'open') return false;
    await sleep(wait);
  }
  if (state.status !== 'qr') return false;
  let n = number;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!n) {
      if (!ask) return false;
      n = await ask('\nNomor WhatsApp untuk bot (contoh 6281234567890), atau Enter untuk pakai QR/panel: ');
      if (!n) return false;
    }
    try {
      const code = await request(n);
      log(`\n  KODE TAUTAN:  ${String(code).replace(/^(.{4})/, '$1-')}\n  Buka WhatsApp > Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon, lalu masukkan kode itu.\n`);
      return true;
    } catch (e) {
      log('  ' + e.message);
      if (/sudah tertaut/.test(e.message)) return false;
      n = '';
      if (!ask) return false;
    }
  }
  return false;
}

module.exports = { pairFlow, askTty };
};

/* ======================= tunnel ======================= */
defs.tunnel = function (module, exports, require) {const { spawn } = require('child_process');

/** Terowongan HTTPS gratis lewat Cloudflare (cloudflared). Memanggil onUrl(url) saat alamat publik siap. */
function start(port, onUrl) {
  let p;
  try { p = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', 'http://localhost:' + port], { stdio: ['ignore', 'ignore', 'pipe'] }); }
  catch (e) { return console.warn('[tunnel] gagal memulai:', e.message); }
  p.on('error', (e) => console.warn(e.code === 'ENOENT' ? '[tunnel] cloudflared belum terpasang (https://github.com/cloudflare/cloudflared/releases)' : '[tunnel] ' + e.message));
  let found = false;
  p.stderr.on('data', (d) => {
    const m = !found && /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(String(d));
    if (m) { found = true; onUrl(m[0]); }
  });
  process.on('exit', () => p.kill());
}
module.exports = { start };
};

/* ======================= index ======================= */
defs.index = function (module, exports, require) {const cfg = require('./config');
const db = require('./db');
const wa = require('./whatsapp');
const { create } = require('./server');
const { spawn } = require('child_process');
const { pairFlow, askTty } = require('./pair');

db.load();
const reminders = require('./reminders');

/** Mencetak ringkasan + link koneksi: buka link itu, panel langsung tersambung dan masuk sebagai Creator. */
function banner(base) {
  const panel = cfg.panelUrl || (cfg.serveStatic ? base : '');
  const link = panel ? `${panel}/#bot=${encodeURIComponent(base)}&key=${encodeURIComponent(cfg.ownerToken)}` : '';
  console.log([
    '', `  ${cfg.botName} siap`, '  ' + '─'.repeat(52),
    `  Alamat bot : ${base}`,
    `  Kunci API  : ${cfg.ownerToken}   (rahasia, jangan dibagikan)`,
    link ? `  Link panel : ${link}` : '  Link panel : isi PANEL_URL di .env (alamat situs index.html kamu)',
    `  Kirim pesan: ${base}/api/send?key=KUNCI&to=6281234567890&message=Halo`,
    '  ' + '─'.repeat(52), '',
  ].join('\n'));
  return link;
}

const server = create();
server.listen(cfg.port, () => {
  const base = cfg.publicUrl || `http://localhost:${cfg.port}`;
  const link = banner(base);
  // Termux: buka panel di browser HP otomatis (alamat localhost, jadi aman)
  if (cfg.isTermux && cfg.openBrowser && link && !cfg.publicUrl) spawn('termux-open-url', [link], { stdio: 'ignore' }).on('error', () => {});
  if (cfg.tunnel) require('./tunnel').start(cfg.port, (url) => { console.log('[tunnel] alamat publik HTTPS:'); banner(url); });
});
wa.start();
setInterval(() => reminders.tick((to, t) => { if (wa.state.status !== 'open') throw new Error('offline'); return wa.sendText(to, t); }).catch(() => {}), 5000).unref();
if (cfg.pairNumber || process.stdin.isTTY) pairFlow({ state: wa.state, request: wa.requestPair, number: cfg.pairNumber, ask: process.stdin.isTTY ? askTty : null }).catch(() => {});

const bye = () => { wa.stop(); db.save(); setTimeout(() => process.exit(0), 600); server.close(); };
process.on('SIGINT', bye); process.on('SIGTERM', bye);
process.on('unhandledRejection', (e) => console.error('[unhandled]', e && e.message));
};

module.exports = { makeLoader };
if (require.main === module) makeLoader()('index');
