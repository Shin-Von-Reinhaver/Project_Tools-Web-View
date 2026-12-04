'use strict';
/* Tes bot. Dua blok di bawah dulunya dua berkas; masing-masing memakai loader sendiri sehingga db/config terpisah. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { makeLoader } = require('./bot');
const { pathToFileURL } = require('url');

/* ---------- fixture media otomatis ----------
 * Dibuat sekali dengan ffmpeg (sumber lavfi: tanpa jaringan, tanpa berkas pribadi, hasil sama setiap kali) di direktori sementara
 * milik OS (os.tmpdir(): di Termux = $PREFIX/tmp) dan dihapus saat proses tes selesai. Variabel TEST_IMG, TEST_VID, TEST_VID_NOISY,
 * dan TEST_VID_AUDIO tetap berlaku sebagai override bila ingin memakai berkas sendiri. Tanpa ffmpeg, hanya tes media yang dilewati. */
const HAS_FF = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;
const FF_WHY = 'fixture media tidak tersedia: ffmpeg/ffprobe tidak terpasang atau gagal membuat fixture (pasang ffmpeg atau isi TEST_IMG/TEST_VID)';
const FX_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wabot-fixture-'));
process.on('exit', () => { try { fs.rmSync(FX_DIR, { recursive: true, force: true }); } catch (_) {} });
const ENC = HAS_FF ? String(spawnSync('ffmpeg', ['-hide_banner', '-encoders']).stdout) : '';
const VENC = /libx264/.test(ENC) ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '35', '-pix_fmt', 'yuv420p'] : ['-c:v', 'mpeg4', '-q:v', '8', '-pix_fmt', 'yuv420p'];
function fixture(name, env, args) {
  if (process.env[env]) return process.env[env];
  if (!HAS_FF) return null;
  const f = path.join(FX_DIR, name);
  try { execFileSync('ffmpeg', ['-y', '-v', 'error', ...args, f], { stdio: 'ignore' }); return f; } catch (_) { return null; }
}
const FX = {
  IMG: fixture('foto.png', 'TEST_IMG', ['-f', 'lavfi', '-i', 'testsrc2=size=800x600', '-frames:v', '1']),
  VID: fixture('video.mp4', 'TEST_VID', ['-f', 'lavfi', '-i', 'testsrc2=size=256x192:rate=12:duration=12', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12', ...VENC, '-c:a', 'aac', '-b:a', '48k', '-shortest']),
  NOISY: fixture('derau.mp4', 'TEST_VID_NOISY', ['-f', 'lavfi', '-i', 'color=c=gray:size=320x320:rate=15:duration=10,noise=alls=26:allf=t+u:all_seed=1', ...VENC]),
};
FX.AUD = process.env.TEST_VID_AUDIO || FX.VID;
const SKIP = (f) => f ? false : FF_WHY;
let HAS_SHARP = false; try { require('sharp'); HAS_SHARP = true; } catch (_) {}
const SHARP_WHY = 'sharp tidak terpasang (dependensi opsional; bot memakai ffmpeg sebagai cadangan)';
/* pembaca hasil tanpa sharp: WebP lewat node-webpmux, gambar biasa dan durasi lewat ffprobe */
const webpInfo = async (buf) => { const { Image } = require('node-webpmux'); const im = new Image(); await im.load(buf);
  const fr = im.frames || []; return { width: im.width, height: im.height, anim: !!im.hasAnim, frames: fr.length, seconds: fr.reduce((a, f) => a + (f.delay || 0), 0) / 1000 }; };
const imgInfo = (buf) => { const f = path.join(FX_DIR, 'probe-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.bin'); fs.writeFileSync(f, buf);
  const [w, h] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', f]).toString().trim().split('x').map(Number);
  fs.rmSync(f, { force: true }); return { width: w, height: h }; };

/* ---------- blok 1: perintah, server, media, pairing, pengingat ---------- */
{
const load = makeLoader();
process.env.OWNER_NUMBER = '6281111111111';
process.env.OWNER_TOKEN = 'token-uji-yang-cukup-panjang-123';
process.env.PREFIX = '.';
process.env.DATA_DIR = require('os').tmpdir() + '/wabot-test-data-' + process.pid;
const cfg = load('config');
const db = load('db');
const media = load('media');
const commands = load('commands');
const { dispatch, _lastUse } = load('handler');
const { create, _sessions } = load('server');

const IMG = FX.IMG, VID = FX.VID;
function mkctx(over = {}) {
  const out = { texts: [], images: [], stickers: [], docs: [], videos: [], audios: [] };
  return Object.assign({ out, sender: '6282222222222', isOwner: false, name: 'Tester', mentioned: [],
    reply: async (t) => { out.texts.push(t); }, sendImage: async (b) => out.images.push(b), sendSticker: async (b) => out.stickers.push(b),
    sendVideo: async (b, c) => out.videos.push({ b, c }), sendAudio: async (b) => out.audios.push(b), chat: '6282222222222@s.whatsapp.net',
    sendDoc: async (b, f, m) => out.docs.push({ b, f, m }), sendTo: async () => {}, getMedia: async () => null }, over);
}
test.beforeEach(() => { db._reset(); _lastUse.clear(); });

test('menu, prefix, perintah tak dikenal', async () => {
  const c = mkctx();
  assert.equal(await dispatch(c, '.menu'), 'ok');
  assert.match(c.out.texts[0], /sticker/);
  assert.doesNotMatch(c.out.texts[0], /broadcast|\.ban /, 'menu publik tak boleh menampilkan perintah pemilik');
  assert.equal(await dispatch(mkctx(), 'halo biasa'), 'ignored');
  assert.equal(await dispatch(mkctx({ sender: '6283' }), '.tidakada'), 'unknown');
});
test('menu pemilik menampilkan perintah pemilik', async () => {
  const c = mkctx({ isOwner: true }); await dispatch(c, '.menu'); assert.match(c.out.texts[0], /ban/);
});
test('cooldown dan blokir', async () => {
  const a = mkctx(); assert.equal(await dispatch(a, '.ping'), 'ok');
  assert.equal(await dispatch(mkctx(), '.ping'), 'cooldown');
  db.get().banned.push('6282222222222'); _lastUse.clear();
  assert.equal(await dispatch(mkctx(), '.ping'), 'blocked');
});
test('perintah pemilik ditolak untuk pengguna biasa', async () => {
  const c = mkctx(); assert.equal(await dispatch(c, '.mode self'), 'blocked'); assert.match(c.out.texts[0], /hanya untuk pemilik/);
  assert.equal(db.get().mode, 'public');
  const o = mkctx({ isOwner: true }); await dispatch(o, '.mode self'); assert.equal(db.get().mode, 'self');
  assert.equal(await dispatch(mkctx({ sender: '6285' }), '.ping'), 'blocked', 'mode self memblokir non-pemilik');
});
test('ban tidak bisa menyasar pemilik', async () => {
  const o = mkctx({ isOwner: true }); await dispatch(o, '.ban 6281111111111'); assert.match(o.out.texts[0], /tidak bisa diblokir/);
  assert.equal(db.get().banned.length, 0);
});
test('kalkulator aman', () => {
  assert.equal(commands.safeCalc('(12+8)*3/4'), 15);
  assert.equal(commands.safeCalc('2^10'), 1024);
  for (const bad of ['process.exit()', 'a+1', '1;2', '2**999999', 'require("fs")']) assert.throws(() => commands.safeCalc(bad), bad);
});
test('hitung, pilih, dadu, qr', async () => {
  let c = mkctx(); await dispatch(c, '.hitung 7*6'); assert.match(c.out.texts[0], /42/);
  c = mkctx({ sender: '1' }); await dispatch(c, '.pilih a | b'); assert.match(c.out.texts[0], /a|b/);
  c = mkctx({ sender: '2' }); await dispatch(c, '.dadu 20'); assert.match(c.out.texts[0], /d20/);
  c = mkctx({ sender: '3' }); await dispatch(c, '.qr halo'); assert.ok(c.out.images[0].length > 500);
});
test('perintah media tanpa media memberi petunjuk, bukan error', async () => {
  for (const cmd of ['.sticker', '.toimg', '.resize 500', '.kompres 100', '.topdf']) {
    const c = mkctx({ sender: 'u' + cmd }); assert.equal(await dispatch(c, cmd), 'ok'); assert.ok(c.out.texts.length >= 1, cmd);
  }
});
test('stiker dari gambar: 512x512, WebP, di bawah 500 KB', { skip: SKIP(IMG) }, async () => {
  const buf = fs.readFileSync(IMG);
  const c = mkctx({ getMedia: async () => ({ kind: 'image', buffer: buf }) });
  assert.equal(await dispatch(c, '.sticker'), 'ok');
  const st = c.out.stickers[0]; assert.ok(st && st.length < 500 * 1024);
  const m = await webpInfo(st); assert.equal(st.slice(8, 12).toString(), 'WEBP'); assert.equal(m.width, 512); assert.equal(m.height, 512); assert.equal(m.anim, false);
  assert.ok(st.includes(Buffer.from('sticker-pack-name')), 'EXIF paket stiker harus ada');
});
test('jalur sharp: stiker, resize, dan kompres lewat sharp', { skip: SKIP(IMG) || (!HAS_SHARP && SHARP_WHY) }, async () => {
  const buf = fs.readFileSync(IMG), sharp = require('sharp');
  const st = await media.imageToSticker(buf); const m = await sharp(st).metadata(); assert.equal(m.format, 'webp'); assert.equal(m.width, 512); assert.equal(m.height, 512);
  const r = await sharp(await media.resizeImage(buf, 300)).metadata(); assert.equal(Math.max(r.width, r.height), 300);
});
test('jalur tanpa sharp (seperti Termux): stiker, toimg, resize, kompres, dan topdf lewat ffmpeg', { skip: SKIP(IMG) }, async () => {
  const prev = process.env.NO_SHARP; process.env.NO_SHARP = '1';
  let m; try { m = makeLoader()('media'); } finally { if (prev === undefined) delete process.env.NO_SHARP; else process.env.NO_SHARP = prev; }
  const buf = fs.readFileSync(IMG);
  const st = await m.imageToSticker(buf); const w = await webpInfo(st);
  assert.ok(st.length < 500 * 1024 && w.width === 512 && w.height === 512 && !w.anim, 'stiker tanpa sharp');
  const png = await m.stickerToImage(st); assert.equal(png.type, 'png'); assert.deepEqual(imgInfo(png.buffer), { width: 512, height: 512 });
  const r = imgInfo(await m.resizeImage(buf, 300)); assert.equal(Math.max(r.width, r.height), 300);
  const k = await m.compressImage(buf, 20); assert.ok(k.length <= 20 * 1024, 'kompres ' + k.length);
  const pdf = await m.imagesToPdf([buf]); assert.equal(pdf.slice(0, 5).toString(), '%PDF-');
});
test('stiker dari video: animasi, maks 10 detik, di bawah 500 KB', { skip: SKIP(VID) }, async () => {
  const buf = fs.readFileSync(VID);
  const c = mkctx({ getMedia: async () => ({ kind: 'video', buffer: buf, seconds: 12 }) });
  assert.equal(await dispatch(c, '.sticker'), 'ok');
  const st = c.out.stickers[0]; assert.ok(st && st.length <= 500 * 1024, 'ukuran ' + (st && st.length));
  const m = await webpInfo(st);
  assert.ok(m.anim && m.frames > 10, 'harus animasi, frame=' + m.frames);
  assert.ok(m.seconds <= 10.5, 'durasi ' + m.seconds);
  assert.match(c.out.texts[0], /10 detik/);
  assert.match(c.out.texts[1], /Stiker 512×512/);
});
test('toimg: stiker animasi jadi GIF, statis jadi PNG', { skip: SKIP(IMG) }, async () => {
  const st = await media.imageToSticker(fs.readFileSync(IMG));
  let c = mkctx({ getMedia: async () => ({ kind: 'sticker', buffer: st }) }); await dispatch(c, '.toimg'); assert.equal(c.out.images.length, 1);
  if (VID) {
    const an = await media.videoToSticker(fs.readFileSync(VID));
    c = mkctx({ sender: 'x', getMedia: async () => ({ kind: 'sticker', buffer: an }) }); await dispatch(c, '.toimg');
    assert.equal(c.out.docs[0].m, 'image/gif');
  }
});
test('resize, kompres, topdf, antrean pdf', { skip: SKIP(IMG) }, async () => {
  const buf = fs.readFileSync(IMG), gm = async () => ({ kind: 'image', buffer: buf });
  let c = mkctx({ getMedia: gm }); await dispatch(c, '.resize 300');
  const m = imgInfo(c.out.docs[0].b); assert.equal(Math.max(m.width, m.height), 300);
  c = mkctx({ sender: 'k', getMedia: gm }); await dispatch(c, '.kompres 20'); assert.ok(c.out.docs[0].b.length <= 20 * 1024, 'ukuran ' + c.out.docs[0].b.length);
  c = mkctx({ sender: 'p', getMedia: gm }); await dispatch(c, '.topdf'); assert.equal(c.out.docs[0].b.slice(0, 4).toString(), '%PDF');
  const u = { sender: 'q', isOwner: true, getMedia: gm };
  await dispatch(mkctx(u), '.pdfadd'); await dispatch(mkctx(u), '.pdfadd');
  c = mkctx(u); await dispatch(c, '.pdfdone');
  const { PDFDocument } = require('pdf-lib'); assert.equal((await PDFDocument.load(c.out.docs[0].b)).getPageCount(), 2);
  c = mkctx(u); await dispatch(c, '.pdfdone'); assert.match(c.out.texts[0], /kosong/);
});
test('perintah yang error dilaporkan dengan sopan', async () => {
  const c = mkctx({ getMedia: async () => ({ kind: 'image', buffer: Buffer.from('bukan gambar') }) });
  assert.equal(await dispatch(c, '.sticker'), 'error'); assert.match(c.out.texts[0], /kesalahan/);
});

// ---------- API ----------
function req(port, method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({ port, method, path: p, headers: Object.assign({ 'Content-Type': 'application/json' }, headers) }, (res) => {
      let s = ''; res.on('data', (d) => (s += d)); res.on('end', () => { let j; try { j = JSON.parse(s); } catch (_) { j = s; } resolve({ code: res.statusCode, body: j, headers: res.headers }); });
    });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}
test('API: publik, login, sesi, batas percobaan, statis aman', async () => {
  const srv = create(); await new Promise((r) => srv.listen(0, r)); const port = srv.address().port;
  try {
    let r = await req(port, 'GET', '/api/status'); assert.equal(r.code, 200); assert.equal(r.body.name, cfg.botName); assert.ok(!('qr' in r.body));
    assert.equal(r.headers['access-control-allow-origin'], '*');
    r = await req(port, 'GET', '/api/commands'); assert.ok(r.body.list.length > 10); assert.ok(r.body.list.every((c) => !c.ownerOnly));
    assert.equal((await req(port, 'GET', '/api/owner/state')).code, 401, 'owner endpoint tanpa sesi');
    assert.equal((await req(port, 'GET', '/api/owner/state', null, { Authorization: 'Bearer ' + 'a'.repeat(64) })).code, 401);
    r = await req(port, 'POST', '/api/login', { token: 'salah' }); assert.equal(r.code, 401);
    r = await req(port, 'POST', '/api/login', { token: cfg.ownerToken }); assert.equal(r.code, 200); assert.match(r.body.session, /^[a-f0-9]{64}$/);
    const H = { Authorization: 'Bearer ' + r.body.session };
    r = await req(port, 'GET', '/api/owner/state', null, H); assert.equal(r.code, 200); assert.ok('status' in r.body);
    r = await req(port, 'POST', '/api/owner/mode', { mode: 'self' }, H); assert.equal(r.body.mode, 'self');
    r = await req(port, 'POST', '/api/owner/mode', { mode: 'x' }, H); assert.equal(r.code, 400);
    r = await req(port, 'POST', '/api/owner/pair', { number: '12' }, H); assert.equal(r.code, 400);
    // statis: index.html ada, traversal dan folder bot/.env ditolak
    assert.equal((await req(port, 'GET', '/')).code, 200);
    for (const bad of ['/bot/.env', '/bot/bot.js', '/../bot/.env', '/%2e%2e/bot/package.json', '/.env', '/bot/data/db.json']) assert.equal((await req(port, 'GET', bad)).code, 404, bad);
    for (let i = 0; i < 6; i++) r = await req(port, 'POST', '/api/login', { token: 'salah' + i });
    assert.equal(r.code, 429, 'pembatasan percobaan login');
    r = await req(port, 'POST', '/api/login', { token: cfg.ownerToken }); assert.equal(r.code, 429, 'token benar pun ditahan saat terblokir');
  } finally { srv.close(); }
});

test('API /api/send: kunci, validasi, pengiriman (soket tiruan)', async () => {
  const wa = load('whatsapp'), sent = [];
  const orig = wa.sendText; wa.sendText = async (to, text) => { sent.push([to, text]); return 'ID1'; };
  const srv = create(); await new Promise((r) => srv.listen(0, r)); const port = srv.address().port;
  try {
    const k = cfg.ownerToken;
    assert.equal((await req(port, 'GET', '/api/send?to=6281234567890&message=hai')).code, 401, 'tanpa kunci');
    assert.equal((await req(port, 'GET', '/api/send?key=salah&to=6281234567890&message=hai')).code, 401);
    assert.equal((await req(port, 'GET', `/api/send?key=${k}&to=12&message=hai`)).code, 400, 'nomor pendek');
    assert.equal((await req(port, 'GET', `/api/send?key=${k}&to=6281234567890`)).code, 400, 'pesan kosong');
    let r = await req(port, 'GET', `/api/send?key=${k}&to=6281234567890&message=Halo%20dunia`);
    assert.equal(r.code, 200); assert.equal(r.body.ok, true);
    r = await req(port, 'POST', '/api/send', { to: '+62 812-3456-7891', message: 'via post' }, { Authorization: 'Bearer ' + k });
    assert.equal(r.code, 200);
    assert.deepEqual(sent.map((x) => x[1]), ['Halo dunia', 'via post']);
    wa.sendText = async () => { throw new Error('WhatsApp belum tersambung'); };
    assert.equal((await req(port, 'GET', `/api/send?key=${k}&to=6281234567890&message=x`)).code, 503);
    load('server')._hits.clear();
    wa.sendText = async () => 'x';
    let last; for (let i = 0; i < 31; i++) last = await req(port, 'GET', `/api/send?key=${k}&to=6281234567890&message=x`);
    assert.equal(last.code, 429, 'batas 30 per menit');
  } finally { wa.sendText = orig; srv.close(); }
});

test('config: kunci dibuat otomatis dan stabil di data/config.json', () => {
  const dir = require('os').tmpdir() + '/wabot-cfg-' + process.pid;
  const run = () => execFileSync(process.execPath, ['-e', "const c=require('./bot').makeLoader()('config');console.log(c.ownerToken+' '+c.autoOwner)"],
    { cwd: __dirname, env: { PATH: process.env.PATH, DATA_DIR: dir } }).toString().trim();
  const a = run(), b = run();
  assert.equal(a, b); assert.match(a, /^[\w-]{24} true$/);
});

test('pairFlow: tanya nomor lalu tampilkan kode, hanya saat belum tertaut', async () => {
  const { pairFlow } = load('pair'), logs = [];
  const log = (t) => logs.push(t);
  // belum tertaut, nomor diketik di terminal (percobaan pertama salah)
  const nums = ['123', '6281234567890'], st = { status: 'qr' };
  const ok = await pairFlow({ state: st, ask: async () => nums.shift(), log, wait: 5,
    request: async (n) => { if (n.length < 8) throw new Error('Nomor tidak valid'); return 'ABCD1234'; } });
  assert.equal(ok, true); assert.ok(logs.some((l) => l.includes('ABCD-1234')));
  // sudah tertaut: tidak bertanya apa pun
  let asked = false;
  assert.equal(await pairFlow({ state: { status: 'open' }, ask: async () => { asked = true; return '1'; }, request: async () => 'X', wait: 5 }), false);
  assert.equal(asked, false);
  // Enter kosong = pakai QR/panel
  assert.equal(await pairFlow({ state: { status: 'qr' }, ask: async () => '', request: async () => 'X', log, wait: 5 }), false);
  // PAIR_NUMBER dari .env tanpa terminal
  assert.equal(await pairFlow({ state: { status: 'qr' }, number: '6281234567890', request: async () => 'WXYZ9876', log, wait: 5 }), true);
});

const NOISY = FX.NOISY, AUD = FX.AUD;
const probe = (b) => { const f = path.join(FX_DIR, 'probe-' + process.pid + '.bin'); fs.writeFileSync(f, b);
  return parseFloat(require('child_process').execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString()); };

test('stiker video: atur durasi dan resolusi sendiri', { skip: SKIP(VID) }, async () => {
  const buf = fs.readFileSync(VID);
  let c = mkctx({ getMedia: async () => ({ kind: 'video', buffer: buf, seconds: 3 }) });
  assert.equal(await dispatch(c, '.sticker 2'), 'ok');
  let m = await webpInfo(c.out.stickers[0]);
  assert.ok(m.seconds <= 2.3, 'durasi harus ~2 dtk, dapat ' + m.seconds);
  _lastUse.clear(); c = mkctx({ getMedia: async () => ({ kind: 'video', buffer: buf, seconds: 3 }) });
  assert.equal(await dispatch(c, '.sticker 50%'), 'ok');
  m = await webpInfo(c.out.stickers[0]);
  assert.equal(m.width, 256); assert.match(c.out.texts.at(-1), /256×256/);
});
test('stiker video berat (derau 10 dtk): tetap di bawah 500 KB, durasi penuh terjaga', { skip: SKIP(NOISY) }, async () => {
  const buf = fs.readFileSync(NOISY);
  for (const opt of [{}, { seconds: 10, scale: 1 }, { seconds: 4, scale: 0.6 }]) {
    const r = await media.videoToStickerInfo(buf, opt);
    assert.ok(r.bytes <= 500 * 1024, JSON.stringify(opt) + ' ukuran ' + r.bytes);
    assert.ok(r.seconds <= (opt.seconds || 10) + 0.3, JSON.stringify(opt) + ' durasi ' + r.seconds);
  }
});
test('tomp3, kompresvideo, potong', { skip: SKIP(AUD) }, async () => {
  const buf = fs.readFileSync(AUD), get = async () => ({ kind: 'video', buffer: buf, seconds: 4 });
  let c = mkctx({ getMedia: get }); assert.equal(await dispatch(c, '.tomp3'), 'ok');
  const mp3 = c.out.audios[0]; assert.ok(mp3 && mp3.length > 1000 && (mp3.slice(0, 3).toString() === 'ID3' || mp3[0] === 0xff), 'harus MP3');
  _lastUse.clear(); c = mkctx({ getMedia: get }); assert.equal(await dispatch(c, '.kompresvideo 1'), 'ok');
  const v = c.out.videos[0].b; assert.ok(v.length <= 1048576 && v.slice(4, 8).toString() === 'ftyp', 'mp4 <= 1 MB, ukuran ' + v.length);
  _lastUse.clear(); c = mkctx({ getMedia: get }); assert.equal(await dispatch(c, '.potong 1 3'), 'ok');
  const d = probe(c.out.videos[0].b); assert.ok(d > 1.5 && d < 2.6, 'durasi potongan ' + d);
  _lastUse.clear(); c = mkctx({ getMedia: get }); await dispatch(c, '.potong 3 1'); assert.match(c.out.texts[0], /lebih besar/);
});

test('pengingat: format waktu, simpan, daftar, batal, kirim saat jatuh tempo', async () => {
  const R = load('reminders'), now = 1_700_000_000_000;
  assert.equal(R.parseWhen('10m', now), now + 600000); assert.equal(R.parseWhen('1j30m', now), now + 5400000);
  assert.equal(R.parseWhen('2h', now), now + 172800000); assert.equal(R.parseWhen('45d', now), now + 45000);
  assert.equal(R.parseWhen('0m', now), null); assert.equal(R.parseWhen('abc', now), null); assert.equal(R.parseWhen('99h', now), null);
  const t = R.parseWhen('14:30', now); assert.ok(t > now && t - now <= 86400000 && new Date(t).getHours() === 14);
  let c = mkctx(); assert.equal(await dispatch(c, '.ingatkan 10m minum obat'), 'ok'); assert.match(c.out.texts[0], /#1/);
  _lastUse.clear(); c = mkctx(); await dispatch(c, '.pengingatku'); assert.match(c.out.texts[0], /minum obat/);
  _lastUse.clear(); c = mkctx(); await dispatch(c, '.ingatkan besok'); assert.match(c.out.texts[0], /Format/);
  _lastUse.clear(); c = mkctx({ sender: '6283333333333' }); await dispatch(c, '.batalingat 1'); assert.match(c.out.texts[0], /tidak ditemukan/, 'orang lain tak boleh membatalkan');
  const sent = []; db.get().reminders[0].at = Date.now() - 1000;
  assert.equal(await R.tick(async (to, t) => { sent.push([to, t]); }), 1);
  assert.match(sent[0][1], /⏰ Pengingat: minum obat/); assert.equal(sent[0][0], '6282222222222@s.whatsapp.net'); assert.equal(db.get().reminders.length, 0);
  // gagal kirim dicoba lagi, lalu dibuang setelah 5x
  R.add({ chat: 'x@s.whatsapp.net', sender: '1', at: Date.now() - 1, text: 'gagal' });
  for (let i = 0; i < 4; i++) { await R.tick(async () => { throw new Error('offline'); }); assert.equal(db.get().reminders.length, 1); }
  await R.tick(async () => { throw new Error('offline'); }); assert.equal(db.get().reminders.length, 0);
  for (let i = 0; i < 10; i++) R.add({ chat: 'x', sender: '9', at: Date.now() + 1e6, text: 'a' });
  assert.throws(() => R.add({ chat: 'x', sender: '9', at: Date.now() + 1e6, text: 'a' }), /Maksimal 10/);
});
}

/* ---------- blok 2: alat sinkron dengan web, menu, media ---------- */
{
const load = makeLoader();
process.env.OWNER_NUMBER = '6281111111111';
process.env.OWNER_TOKEN = 'token-uji-yang-cukup-panjang-123';
process.env.PREFIX = '.';
process.env.DATA_DIR = os.tmpdir() + '/wabot-tools-data-' + process.pid;
const db = load('db');
const tools = load('tools');
test('perintah zakat, thr, pph21, emas, bensin, zona', async () => {
  assert.match(tools.zakat(['penghasilan', '12jt', '1,5jt']), /Wajib zakat: \*Rp 300\.000\*/);
  assert.match(tools.zakat(['penghasilan', '10jt', '1,5jt']), /Belum wajib/);
  assert.match(tools.zakat(['maal', '150jt', '1,5jt']), /Rp 3\.750\.000/);
  assert.match(tools.zakat(['emas', '100', '1,5jt']), /Wajib zakat/);
  assert.throws(() => tools.zakat(['penghasilan', '12jt']), /Contoh: zakat/);
  assert.throws(() => tools.zakat(['x', '1', '1jt']), /Jenis zakat/);
  assert.match(tools.thr(['8jt']), /THR: Rp 8\.000\.000/);
  assert.match(tools.thr(['8jt', '6']), /THR: Rp 4\.000\.000/);
  assert.match(tools.thr(['8jt', '0']), /Rp 0/);
  const p = tools.pph21(['10jt', 'tk0']);
  assert.match(p, /PPh 21: Rp 3\.000\.000\/tahun/); assert.match(p, /Rp 250\.000\/bulan/);
  assert.throws(() => tools.pph21(['10jt', 'zz']), /Status PTKP/);
  assert.match(tools.emas(['10', '1,5jt']), /Rp 15\.000\.000/); assert.match(tools.emas(['10', '1,5jt', '18']), /Rp 11\.250\.000/);
  assert.throws(() => tools.emas(['10', '1,5jt', '30']), /Karat/);
  assert.match(tools.bensin(['120', '12', '10rb']), /Total: Rp 100\.000/);
  const b = tools.bensin(['120', '12', '10rb', 'pp', '4', '50rb']); assert.match(b, /Total: Rp 250\.000/); assert.match(b, /Per orang \(4\): Rp 62\.500/);
  assert.throws(() => tools.bensin(['120', '0', '10rb']), /lebih dari 0/);
  const z = tools.zona(['12:00', 'wib', '2026-12-01']);
  assert.match(z, /WITA · Makassar: .*13\.00/); assert.match(z, /WIT · Jayapura: .*14\.00/); assert.match(z, /London: .*05\.00/); assert.match(z, /New York: .*00\.00/); assert.match(z, /UTC\+7/);
  assert.match(tools.zona(['19:30', 'london', '2026-07-01']), /WIB · Jakarta: .*01\.30/);
  assert.throws(() => tools.zona(['25:00', 'wib']), /Contoh: zona/); assert.throws(() => tools.zona(['12:00', 'mars']), /Zona tidak dikenal/);
});
const media = load('media');
const commands = load('commands');
const menu = load('menu');
const { dispatch, _lastUse } = load('handler');

function mkctx(over = {}) {
  const out = { texts: [], images: [], docs: [], videos: [], audios: [] };
  return Object.assign({ out, sender: '628' + Math.random().toString().slice(2, 10), isOwner: false, name: 'Tester', mentioned: [], quotedText: '',
    reply: async (t) => { out.texts.push(t); }, sendImage: async (b, c) => out.images.push({ b, c }), sendSticker: async () => {},
    sendVideo: async (b, c) => out.videos.push({ b, c }), sendAudio: async (b) => out.audios.push(b), chat: 'x@s.whatsapp.net',
    sendDoc: async (b, f, m) => out.docs.push({ b, f, m }), sendTo: async () => {}, getMedia: async () => null }, over);
}
const run = async (cmd, over) => { _lastUse.clear(); const c = mkctx(over); const r = await dispatch(c, cmd); return { r, c, t: c.out.texts.join('\n') }; };
test.beforeEach(() => { db._reset(); _lastUse.clear(); });

test('kalkulator ilmiah: prioritas operator, fungsi, dan galat', () => {
  const v = (e, d = true) => Number(tools.calc(e, d).toPrecision(10));
  assert.equal(v('12×(3+4)^2'), 588); assert.equal(v('-2^2'), -4); assert.equal(v('2^3^2'), 512); assert.equal(v('2^-1'), 0.5);
  assert.equal(v('5!'), 120); assert.equal(v('sin(30)'), 0.5); assert.equal(v('sin(180)'), 0); assert.equal(v('sin(pi/2)', false), 1);
  assert.equal(v('7 mod 3'), 1); assert.equal(v('2(3+4)'), 14); assert.equal(v('√(81)'), 9); assert.equal(v('log(1000)'), 3); assert.equal(v('10%'), 0.1);
  for (const bad of ['1/0', '2+', '(1', 'abc', 'process.exit()', '1;2', 'require("fs")', '2**9999999']) assert.throws(() => { const r = tools.calc(bad); if (!Number.isFinite(r)) throw new Error('x'); }, bad);
});
test('angka berformat Indonesia', () => {
  assert.equal(tools.parseAmount('250.000'), 250000); assert.equal(tools.parseAmount('2,5jt'), 2500000); assert.equal(tools.parseAmount('150rb'), 150000);
  assert.equal(tools.parseAmount('Rp 1.500.000'), 1500000); assert.equal(tools.parseAmount('1,5m'), 1.5e9); assert.throws(() => tools.parseAmount('abc'));
});
test('satuan, persen, diskon, cicilan, tagihan, BMI sesuai hitungan web', async () => {
  assert.equal(tools.convert(1, 'km', 'm').result, 1000); assert.equal(tools.convert(100, 'c', 'f').result, 212); assert.equal(tools.convert(1, 'gb', 'mb').result, 1024);
  assert.throws(() => tools.convert(1, 'kg', 'm'), /tidak cocok/);
  assert.match((await run('.satuan 5 km m')).t, /5\.000 m/); assert.match((await run('.satuan 100c f')).t, /212 °f/);
  assert.match(tools.persen(['15%', 'dari', '200']), /\*30\*/); assert.match(tools.persen(['25', 'dari', '200']), /12,5%/); assert.match(tools.persen(['80', 'ke', '100']), /naik \*25%\*/);
  assert.match(tools.diskon(['250000', '30', '10', '11']), /174\.825/);
  assert.match(tools.cicilan(['300jt', '9', '120']), /3\.800\.273/); assert.match(tools.cicilan(['120jt', '12', '12', 'flat']), /flat/);
  assert.match(tools.bagi(['450rb', '4', '5', '10']), /130\.000/); assert.match(tools.bmi(['165', '60', '25', 'p']), /BMI 22/);
  assert.match(tools.tabungan(['10jt', '1jt', '6', '10']), /Nilai akhir/); assert.match(tools.margin(['70rb', '100rb']), /30\.000/);
});
test('tanggal: umur, selisih, weton (acuan 17 Agustus 1945 = Jumat Legi)', () => {
  assert.equal(tools.weton(tools.parseDate('1945-08-17')), 'Jumat Legi'); assert.equal(tools.weton(tools.parseDate('1970-01-01')), 'Kamis Wage');
  assert.match(tools.selisih(['2024-01-01', '2024-12-31']), /365 hari/); assert.match(tools.tanggalTambah(['2024-01-31', '30']), /Jumat, 1 Maret 2024|Maret 2024/);
  assert.throws(() => tools.parseDate('2023-02-30'), /tidak ada/); assert.match(tools.umur(['2000-01-31']), /Weton/); assert.throws(() => tools.umur(['2999-01-01']), /masa depan/);
});
test('teks: terbilang, romawi, huruf, gaya, hitungkata, rapikan', () => {
  assert.match(tools.terbilang(['1234']), /Seribu dua ratus tiga puluh empat/); assert.match(tools.terbilang(['1.000.000']), /Satu juta/); assert.match(tools.terbilang(['0']), /Nol/); assert.match(tools.terbilang(['-5']), /Minus lima/);
  assert.match(tools.romawi(['1994']), /MCMXCIV/); assert.match(tools.romawi(['MCMXCIV']), /1994/); assert.throws(() => tools.romawi(['IIII']), /tidak valid/);
  const h = (k, s) => tools.huruf([k, ...s.split(' ')], `${k} ${s}`);
  assert.equal(h('besar', 'halo dunia'), 'HALO DUNIA'); assert.equal(h('camel', 'hello big_world'), 'helloBigWorld'); assert.equal(h('snake', 'Hello Big World'), 'hello_big_world'); assert.equal(h('slug', 'Halo Dünia!'), 'halo-dunia');
  assert.match(tools.gaya('Halo'), /𝐇𝐚𝐥𝐨/); assert.match(tools.hitungKata('Halo dunia. Ini tes.'), /Kata: \*4\*/);
  assert.equal(tools.rapikan(['unik'], 'unik\na\nB\nb\nA\nc'), 'a\nB\nc'); assert.equal(tools.rapikan(['nomor'], 'nomor\nx\ny'), '1. x\n2. y');
});
test('developer: json, base64, hash, jwt, uuid, warna, encode, regex, cron', () => {
  assert.match(tools.json([], '{"b":1}'), /"b": 1/); assert.equal(tools.json(['min'], 'min {"a": 1}'), '{"a":1}'); assert.match(tools.json(['cek'], 'cek [1,2]'), /array \(2 item\)/); assert.throws(() => tools.json([], '{a:1}'), /JSON tidak valid/);
  assert.equal(tools.base64(['enc'], 'enc Halo 🌍'), Buffer.from('Halo 🌍').toString('base64')); assert.equal(tools.base64(['dec'], 'dec SGFsbw=='), 'Halo'); assert.throws(() => tools.base64(['dec'], 'dec ###'), /Base64/);
  assert.match(tools.hash([], 'abc'), /900150983cd24fb0d6963f7d28e17f72/); assert.match(tools.hash(['sha256'], 'sha256 abc'), /ba7816bf8f01cfea/);
  const tok = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
  assert.match(tools.jwt([tok, 'your-256-bit-secret']), /✅ valid/); assert.match(tools.jwt([tok, 'salah']), /TIDAK cocok/); assert.throws(() => tools.jwt(['a.b.c']), /Base64\/JSON/);
  assert.match(tools.uuid(['v4']), /[0-9a-f]{8}-[0-9a-f]{4}-4/); assert.match(tools.uuid(['v7']), /[0-9a-f]{8}-[0-9a-f]{4}-7/); assert.equal(tools.ulid().length, 26);
  assert.match(tools.warna(['#ff0000']), /hsl\(0, 100%, 50%\)/); assert.deepEqual(tools.parseColor('hsl(120,100%,50%)'), [0, 255, 0]); assert.throws(() => tools.warna(['zzz']));
  assert.equal(tools.encode('enc', ['morse'], 'morse sos'), '... --- ...'); assert.equal(tools.encode('dec', ['morse'], 'morse ... --- ...'), 'sos');
  assert.equal(tools.encode('enc', ['rot13'], 'rot13 Halo'), 'Unyb'); assert.equal(tools.encode('dec', ['caesar'], 'caesar 3 Kdor'), 'Halo'); assert.equal(tools.encode('dec', ['biner'], 'biner ' + tools.encode('enc', ['biner'], 'biner Hi')), 'Hi');
  assert.match(tools.regex('/\\d+/g | tahun 2024 dan 2025'), /2 kecocokan/); assert.throws(() => tools.regex('/(/ | x'), /tidak valid/);
  assert.match(tools.cron(['*/15', '9-17', '*', '*', '1-5']), /Jadwal berikutnya/); assert.throws(() => tools.cron(['99', '*', '*', '*', '*']), /rentang/);
});
test('link & Wi-Fi', () => {
  assert.equal(tools.waLink(['08123456789', 'Halo', 'apa']), 'https://wa.me/628123456789?text=Halo%20apa'); assert.equal(tools.wifiString(['Rumah', 'rahasia']), 'WIFI:T:WPA;S:Rumah;P:rahasia;;');
  assert.match(tools.wifiString(['Cafe']), /T:nopass/);
});
test('perintah baru lewat handler: awalan ikut, galat ramah, balas pesan', async () => {
  assert.match((await run('.hitung 2+3*4')).t, /= \*14\*/);
  const bad = await run('.diskon'); assert.match(bad.t, /^⚠️/); assert.match(bad.t, /Contoh: \.diskon 250000/, 'contoh memakai awalan bot');
  assert.match((await run('.base64')).t, /\.base64 dec SGFsbw==/);
  assert.match((await run('.huruf besar', { quotedText: 'halo dunia' })).t, /HALO DUNIA/, 'memakai pesan yang dibalas');
  assert.match((await run('.hitungkata', { quotedText: 'satu dua tiga' })).t, /Kata: \*3\*/);
  assert.match((await run('.md5 abc')).t, /900150983cd24fb0d6963f7d28e17f72/); assert.match((await run('.ulid 2')).t, /ULID/);
  assert.match((await run('.rapikan urut\nc\na\nb')).t, /^a\nb\nc$/);
  assert.match((await run('.tim 2 Ani, Budi, Cici, Dedi')).t, /Tim 1[\s\S]*Tim 2/);
  assert.match((await run('.json {"a":[1,2]}')).t, /"a": \[/);
  const w = await run('.walink 0812345 Halo'); assert.equal(w.c.out.images.length, 1); assert.match(w.c.out.images[0].c, /wa\.me\/62812345/);
  const q = await run('.qrwifi Rumah sandi123'); assert.equal(q.c.out.images.length, 1);
});
test('menu: kartu info, kategori bernomor, halaman kategori, semua, pemilik', async () => {
  const m = (await run('.menu')).t;
  assert.match(m, /Selamat (pagi|siang|sore|malam), \*Tester\*/); assert.match(m, /❮ 🧮 \*UTILITAS\* ❯ 4/); assert.match(m, /`\.hitung`/); assert.doesNotMatch(m, /`\.ban`|`\.bc`|PEMILIK/);
  assert.match((await run('.menu 4')).t, /➤ \*\.diskon 250000 30 10 11\*/); assert.match((await run('.menu developer')).t, /\.jwt/); assert.match((await run('.menu util')).t, /UTILITAS/);
  assert.match((await run('.menu diskon')).t, /kategori: Utilitas/); assert.match((await run('.menu zzz')).t, /tidak ditemukan/);
  const all = await run('.menu semua'); assert.ok(all.c.out.texts.length >= 2 && all.c.out.texts.every((x) => x.length < 4000), 'dipecah agar muat batas WhatsApp');
  assert.match((await run('.menu', { isOwner: true })).t, /PEMILIK/); assert.match((await run('.menu pemilik')).t, /tidak ditemukan|UTILITAS|Kategori/);
  assert.match((await run('.menu pemilik', { isOwner: true })).t, /\.ban/);
  const g = menu.group(commands.registry, false); assert.ok(g.every(([, l]) => l.every((c) => !c.ownerOnly)));
});
test('setiap perintah punya kategori, deskripsi, usage; tidak ada nama ganda', () => {
  const seen = new Map();
  for (const c of commands.registry) {
    assert.ok(c.category && menu.META[c.category], `${c.name}: kategori ${c.category} belum ada di menu`); assert.ok(c.desc && c.usage, c.name);
    for (const n of [c.name, ...(c.aliases || [])]) { assert.ok(!seen.has(n), `nama ganda: ${n}`); seen.set(n, 1); }
  }
  assert.ok(commands.registry.length >= 65);
  const api = commands.publicList(); assert.ok(api.every((x) => x.name && x.category));
});
test('mode self dan cooldown tetap berlaku untuk perintah baru', async () => {
  const a = mkctx(); assert.equal(await dispatch(a, '.hitung 1+1'), 'ok'); assert.equal(await dispatch(mkctx({ sender: a.sender }), '.hitung 2+2'), 'cooldown');
});

/* ---- media ffmpeg (dilewati bila ffmpeg tidak ada) ---- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wabot-fx-'));
const mk = (name, args) => { const f = path.join(tmp, name); execFileSync('ffmpeg', ['-y', '-v', 'error', ...args, f]); return fs.readFileSync(f); };
const OPT = { skip: !HAS_FF && 'ffmpeg tidak terpasang' };
test('efek audio, video, dan filter gambar menghasilkan berkas valid', OPT, async () => {
  const wav = mk('a.wav', ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2']);
  const vid = mk('v.mp4', ['-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']);
  const img = mk('i.png', ['-f', 'lavfi', '-i', 'testsrc=size=200x100', '-frames:v', '1']);
  for (const k of Object.keys(media.AUDIO_FX)) { const o = await media.audioFx(wav, k); assert.ok(o.length > 1000, 'audio ' + k); }
  assert.ok((await media.audioFx(wav, 'volume', 3)).length > 1000); assert.ok((await media.audioFx(wav, 'cepat', 1.5)).length > 1000); await assert.rejects(() => media.audioFx(wav, 'xx'), /tidak dikenal/);
  const dur = (b) => { const f = path.join(tmp, 'p.mp4'); fs.writeFileSync(f, b); return parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString()); };
  assert.ok(Math.abs(dur(await media.videoSpeed(vid, 2)) - 1) < 0.4, 'kecepatan 2x memendekkan durasi');
  assert.ok(dur(await media.muteVideo(vid)) > 1.5); assert.ok(dur(await media.reverseVideo(vid)) > 1.5); assert.ok(dur(await media.rotateVideo(vid, 'kanan')) > 1.5);
  assert.equal((await media.videoToGif(vid)).slice(0, 3).toString(), 'GIF'); assert.equal((await media.frameAt(vid, 1))[0], 0xff);
  for (const k of Object.keys(media.IMG_FX)) { const o = await media.imageFilter(img, k); assert.equal(o[0], 0xff, 'filter ' + k); }
  // lewat perintah
  const a = await run('.audio nightcore', { getMedia: async () => ({ kind: 'audio', buffer: wav }) }); assert.equal(a.c.out.audios.length, 1);
  const s = await run('.kecepatan 2', { getMedia: async () => ({ kind: 'video', buffer: vid, seconds: 2 }) }); assert.equal(s.c.out.videos.length, 1);
  const f = await run('.filter sepia', { getMedia: async () => ({ kind: 'image', buffer: img }) }); assert.equal(f.c.out.images.length, 1);
  const g = await run('.togif', { getMedia: async () => ({ kind: 'video', buffer: vid }) }); assert.equal(g.c.out.docs[0].f, 'video.gif');
  const fr = await run('.frame 1', { getMedia: async () => ({ kind: 'video', buffer: vid }) }); assert.equal(fr.c.out.images.length, 1);
  assert.match((await run('.filter sepia')).t, /Kirim atau balas/); assert.match((await run('.kecepatan 9')).t, /0,25 sampai 4/); assert.match((await run('.putar')).t, /Pilihan/);
});
}

/* ---------- blok 3: API situs (worker.mjs) dan perintah bot yang memakainya (tanpa jaringan: fetch ditiru) ---------- */
{
const load = makeLoader();
process.env.WEB_API = 'https://api.uji.test/'; process.env.WEB_API_KEY = '';
process.env.DATA_DIR = require('os').tmpdir() + '/wabot-test-data3-' + process.pid;
const webapi = load('webapi');
const { dispatch, _lastUse } = load('handler');
const workerUrl = pathToFileURL(path.join(__dirname, '..', 'worker.mjs')).href;
const origFetch = global.fetch;
/** Jalankan fn dengan fetch palsu: handler(url, init) -> Response; semua panggilan dicatat di calls. */
async function withFetch(handler, fn) {
  const calls = []; global.fetch = async (url, init = {}) => { calls.push({ url: String(url), init }); return handler(String(url), init); };
  try { return await fn(calls); } finally { global.fetch = origFetch; }
}
const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const T = (s, status = 200) => new Response(s, { status });
function mkctx(over = {}) {
  const out = { texts: [] };
  return Object.assign({ out, sender: '628' + Math.random().toString().slice(2, 10), isOwner: false, name: 'Tester', mentioned: [], quotedText: '',
    reply: async (t) => { out.texts.push(t); }, chat: 'x@s.whatsapp.net', getMedia: async () => null }, over);
}
const run = async (cmd, over) => { _lastUse.clear(); const c = mkctx(over); await dispatch(c, cmd); return c.out.texts.join('\n'); };
const form = (name, bytes, type = 'image/jpeg') => { const fd = new FormData(); fd.append('file', new File([bytes], name, { type })); return fd; };

test('webapi: unggah berkas ke API situs, alamat dari WEB_API (garis miring akhir dibuang)', async () => {
  await withFetch(() => J({ ok: true, url: 'https://files.catbox.moe/a.jpg' }), async (calls) => {
    assert.equal(await webapi.upload(Buffer.from('halo'), 'file.jpg', 'image/jpeg', '24h'), 'https://files.catbox.moe/a.jpg');
    assert.equal(calls[0].url, 'https://api.uji.test/api/upload?temp=24h'); assert.equal(calls[0].init.method, 'POST');
    const f = calls[0].init.body.get('file'); assert.equal(f.name, 'file.jpg'); assert.equal(f.size, 4);
  });
});
test('webapi: galat dari API, jaringan putus, dan waktu habis menjadi pesan yang jelas', async () => {
  await withFetch(() => J({ ok: false, error: 'Berkas terlalu besar' }, 413), async () => { await assert.rejects(webapi.short('https://a.id'), /Berkas terlalu besar/); });
  await withFetch(() => T('<html>', 502), async () => { await assert.rejects(webapi.short('https://a.id'), /API web gagal \(502\)/); });
  await withFetch(() => { throw new TypeError('fetch failed'); }, async () => { await assert.rejects(webapi.rates(), /tidak bisa dihubungi/); });
  await withFetch(() => { const e = new Error('x'); e.name = 'AbortError'; throw e; }, async () => { await assert.rejects(webapi.rates(), /waktu habis/); });
});
test('perintah bot zakat, thr, pph21, emas, bensin, zona terdaftar', async () => {
  assert.match(await run('.zakat penghasilan 12jt 1,5jt'), /Zakat penghasilan/); assert.match(await run('.thr 8jt 6'), /4\.000\.000/);
  assert.match(await run('.pph21 10jt tk0'), /3\.000\.000/); assert.match(await run('.emas 10 1,5jt'), /15\.000\.000/);
  assert.match(await run('.bensin 120 12 10rb'), /100\.000/); assert.match(await run('.zona 12:00 wib 2026-12-01'), /WITA/);
});
test('perintah tourl: unggah media, tautan sementara, dan tanpa media', async () => {
  await withFetch(() => J({ ok: true, url: 'https://litter.catbox.moe/x.png' }), async (calls) => {
    const t = await run('.tourl 24h', { getMedia: async () => ({ kind: 'image', buffer: Buffer.from('png'), mimetype: 'image/png' }) });
    assert.match(t, /https:\/\/litter\.catbox\.moe\/x\.png/); assert.match(t, /Berlaku 24h/);
    assert.equal(calls[0].url, 'https://api.uji.test/api/upload?temp=24h'); assert.equal(calls[0].init.body.get('file').name, 'file.png');
    assert.match(await run('.upload', { getMedia: async () => ({ kind: 'image', buffer: Buffer.from('x'), mimetype: 'image/jpeg' }) }), /catbox/);
    assert.equal(calls[1].url, 'https://api.uji.test/api/upload');
  });
  assert.match(await run('.tourl'), /Kirim atau balas/);
  await withFetch(() => J({ ok: false, error: 'Catbox menolak: x' }, 502), async () => {
    assert.match(await run('.tourl', { getMedia: async () => ({ kind: 'image', buffer: Buffer.from('x'), mimetype: 'image/jpeg' }) }), /⚠️ Catbox menolak/);
  });
});
test('perintah pendek: tautan dipendekkan, contoh bila salah, galat API', async () => {
  await withFetch(() => J({ ok: true, short: 'https://is.gd/abc' }), async (calls) => {
    assert.match(await run('.pendek https://contoh.com/halaman-panjang'), /https:\/\/is\.gd\/abc/);
    assert.equal(calls[0].url, 'https://api.uji.test/api/short?url=' + encodeURIComponent('https://contoh.com/halaman-panjang'));
  });
  assert.match(await run('.short ngawur'), /Contoh/);
  await withFetch(() => J({ ok: false, error: 'Layanan pemendek tautan gagal' }, 502), async () => { assert.match(await run('.pendek https://a.id'), /⚠️ Layanan pemendek/); });
});
test('kurs: pakai API situs; bila gagal, langsung ke penyedia kurs; bila keduanya gagal, perkiraan offline', async () => {
  const rates = { USD: 1, IDR: 16000, EUR: 0.9 };
  await withFetch(() => J({ ok: true, rates }), async (calls) => {
    const t = await run('.kurs 1 usd idr'); assert.match(t, /Kurs terbaru/); assert.match(t, /16\.000/); assert.equal(calls.length, 1); assert.match(calls[0].url, /^https:\/\/api\.uji\.test\/api\/kurs/);
  });
  await withFetch((url) => (url.startsWith('https://api.uji.test') ? J({ ok: false, error: 'x' }, 502) : J({ rates })), async (calls) => {
    assert.match(await run('.kurs 1 usd idr'), /Kurs terbaru/); assert.match(calls[1].url, /open\.er-api\.com/);
  });
  await withFetch(() => { throw new TypeError('offline'); }, async () => { assert.match(await run('.kurs 1 usd idr'), /perkiraan \(offline\)/); });
});

const call = async (urlPath, init = {}, env = {}) => (await import(workerUrl)).default.fetch(new Request('https://situs.test' + urlPath, init), env);
test('worker: daftar endpoint, CORS, 404 dan 405', async () => {
  const r = await call('/api'); assert.equal(r.status, 200); assert.equal(r.headers.get('access-control-allow-origin'), '*');
  const j = await r.json(); assert.equal(j.ok, true); assert.ok(j.endpoints.some((e) => e.path === '/api/upload'));
  assert.equal((await call('/api/', {})).status, 200);
  const o = await call('/api/upload', { method: 'OPTIONS' }); assert.equal(o.status, 204); assert.match(o.headers.get('access-control-allow-headers'), /authorization/);
  assert.equal((await call('/api/tidak-ada')).status, 404); assert.equal((await call('/api/upload')).status, 405); assert.equal((await call('/api', { method: 'POST' })).status, 405);
});
test('worker: ALLOWED_ORIGIN membatasi CORS ke situs sendiri', async () => {
  const env = { ALLOWED_ORIGIN: 'https://situs.test/, https://lain.test' };
  const ok = await call('/api', { headers: { origin: 'https://situs.test' } }, env);
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://situs.test'); assert.match(ok.headers.get('vary'), /Origin/);
  assert.equal((await call('/api', { headers: { origin: 'https://jahat.test' } }, env)).headers.get('access-control-allow-origin'), null);
  assert.equal((await call('/api', {}, env)).headers.get('access-control-allow-origin'), null);
  assert.equal((await call('/api/upload', { method: 'OPTIONS', headers: { origin: 'https://jahat.test' } }, env)).headers.get('access-control-allow-origin'), null);
  assert.equal((await call('/api', { headers: { origin: 'https://apa.saja' } }, {})).headers.get('access-control-allow-origin'), '*');
});
test('worker: halaman selain /api diteruskan ke assets', async () => {
  const env = { ASSETS: { fetch: async (req) => new Response('statis ' + new URL(req.url).pathname) } };
  assert.equal(await (await call('/tools/pdf-tools', {}, env)).text(), 'statis /tools/pdf-tools');
  assert.equal((await call('/halaman')).status, 404);
  assert.equal(await (await call('/apixyz', {}, env)).text(), 'statis /apixyz');
});
test('worker: upload ke Catbox (permanen) dan Litterbox (sementara)', async () => {
  await withFetch(() => T('https://files.catbox.moe/abc.jpg\n'), async (calls) => {
    const r = await call('/api/upload', { method: 'POST', body: form('foto saya (1).jpg', 'isi') }); const j = await r.json();
    assert.deepEqual([r.status, j.ok, j.url, j.host, j.size, j.expires], [200, true, 'https://files.catbox.moe/abc.jpg', 'catbox', 3, null]);
    assert.equal(calls[0].url, 'https://catbox.moe/user/api.php'); const fd = calls[0].init.body;
    assert.equal(fd.get('reqtype'), 'fileupload'); assert.equal(fd.get('fileToUpload').name, 'foto_saya_1_.jpg'); assert.equal(fd.get('time'), null);
  });
  await withFetch(() => T('https://litter.catbox.moe/q.png'), async (calls) => {
    const j = await (await call('/api/upload?temp=72h', { method: 'POST', body: form('a.png', 'x', 'image/png') })).json();
    assert.deepEqual([j.ok, j.host, j.expires], [true, 'litterbox', '72h']); assert.match(calls[0].url, /litterbox\.catbox\.moe/); assert.equal(calls[0].init.body.get('time'), '72h');
  });
  await withFetch(() => T('https://files.catbox.moe/raw.bin'), async (calls) => {   // badan mentah + ?name=
    const j = await (await call('/api/upload?name=data.bin', { method: 'POST', body: new Uint8Array([1, 2, 3]), headers: { 'content-type': 'application/octet-stream' } })).json();
    assert.equal(j.ok, true); assert.equal(calls[0].init.body.get('fileToUpload').name, 'data.bin'); assert.equal(calls[0].init.body.get('fileToUpload').size, 3);
  });
});
test('worker: upload menolak masukan salah tanpa menghubungi Catbox', async () => {
  await withFetch(() => { throw new Error('tidak boleh dipanggil'); }, async (calls) => {
    assert.equal((await call('/api/upload', { method: 'POST', body: form('a.jpg', '') })).status, 400);                       // kosong
    assert.equal((await call('/api/upload', { method: 'POST', body: new FormData() })).status, 400);                         // tanpa kolom file
    assert.equal((await call('/api/upload?temp=5h', { method: 'POST', body: form('a.jpg', 'x') })).status, 400);              // temp tidak dikenal
    assert.equal((await call('/api/upload', { method: 'POST', body: form('a.jpg', Buffer.alloc(26 * 1024 * 1024)) })).status, 413); // > 25 MB
    assert.equal(calls.length, 0);
  });
});
test('worker: API_KEY opsional melindungi upload; galat Catbox/jaringan jadi 502', async () => {
  const env = { API_KEY: 'rahasia' };
  assert.equal((await call('/api/upload', { method: 'POST', body: form('a.jpg', 'x') }, env)).status, 401);
  assert.equal((await call('/api/upload', { method: 'POST', body: form('a.jpg', 'x'), headers: { authorization: 'Bearer salah' } }, env)).status, 401);
  await withFetch(() => T('https://files.catbox.moe/ok.jpg'), async () => {
    assert.equal((await call('/api/upload', { method: 'POST', body: form('a.jpg', 'x'), headers: { authorization: 'Bearer rahasia' } }, env)).status, 200);
  });
  await withFetch(() => T('Lanjut: dilarang', 412), async () => { const r = await call('/api/upload', { method: 'POST', body: form('a.jpg', 'x') }); assert.equal(r.status, 502); assert.match((await r.json()).error, /Catbox menolak: Lanjut/); });
  await withFetch(() => { const e = new Error('t'); e.name = 'TimeoutError'; throw e; }, async () => { const r = await call('/api/upload', { method: 'POST', body: form('a.jpg', 'x') }); assert.equal(r.status, 502); assert.match((await r.json()).error, /waktu habis/); });
});
test('worker: short dan kurs', async () => {
  await withFetch(() => J({ shorturl: 'https://is.gd/xyz' }), async (calls) => {
    const j = await (await call('/api/short?url=' + encodeURIComponent('https://contoh.com/a?b=1'))).json();
    assert.deepEqual([j.ok, j.short], [true, 'https://is.gd/xyz']); assert.equal(calls[0].url, 'https://is.gd/create.php?format=json&url=' + encodeURIComponent('https://contoh.com/a?b=1'));
  });
  await withFetch(() => J({ errorcode: 1, errormessage: 'URL tidak valid' }), async () => { const r = await call('/api/short?url=https://x.id'); assert.equal(r.status, 502); assert.match((await r.json()).error, /URL tidak valid/); });
  assert.equal((await call('/api/short?url=ftp://x.id')).status, 400); assert.equal((await call('/api/short')).status, 400);
  await withFetch(() => J({ result: 'success', time_last_update_utc: 'hari ini', rates: { USD: 1, IDR: 16000 } }), async (calls) => {
    const r = await call('/api/kurs?base=usd&to=idr&amount=2'); const j = await r.json();
    assert.deepEqual([r.status, j.base, j.rates, j.result], [200, 'USD', { IDR: 16000 }, 32000]); assert.equal(r.headers.get('cache-control'), 'public, max-age=300'); assert.equal(calls[0].url, 'https://open.er-api.com/v6/latest/USD');
    assert.equal((await (await call('/api/kurs')).json()).rates.IDR, 16000);
    assert.equal((await call('/api/kurs?to=XXX')).status, 400);
  });
  assert.equal((await call('/api/kurs?base=dolar')).status, 400); assert.equal((await call('/api/kurs?amount=abc')).status, 400);
  await withFetch(() => J({ result: 'error' }), async () => { assert.equal((await call('/api/kurs?base=ZZZ')).status, 502); });
});
}
