/* API situs Shin Tools (Cloudflare Workers). Hanya /api/* yang sampai ke sini; halaman statis dilayani langsung oleh assets (lihat wrangler.jsonc).
 * Bot dan klien lain cukup memanggil API ini: tanpa pairing, tanpa panel, tanpa tunnel. Semua balasan JSON: {ok:true,...} atau {ok:false,error}.
 * Opsional: rahasia API_KEY di Cloudflare membuat /api/upload meminta header "Authorization: Bearer <kunci>". */
const MAX_UPLOAD = 25 * 1024 * 1024;
const TEMP = ['1h', '12h', '24h', '72h'];
const CATBOX = 'https://catbox.moe/user/api.php';
const LITTERBOX = 'https://litterbox.catbox.moe/resources/internals/api.php';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'authorization, content-type' };

const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS, ...extra } });
const fail = (status, error) => json({ ok: false, error }, status);
const upstream = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(25000) });
const safeName = (n) => String(n || 'file').replace(/[^\w.\-]+/g, '_').slice(-80) || 'file';

const ENDPOINTS = [
  { method: 'GET', path: '/api', desc: 'Daftar endpoint ini' },
  { method: 'POST', path: '/api/upload', desc: 'Unggah berkas (multipart kolom "file", maks. 25 MB) ke Catbox, balasan {url}. ?temp=1h|12h|24h|72h = tautan sementara (Litterbox)' },
  { method: 'GET', path: '/api/short?url=', desc: 'Pendekkan tautan http(s) (is.gd), balasan {short}' },
  { method: 'GET', path: '/api/kurs?base=USD[&to=IDR&amount=1]', desc: 'Kurs terbaru (open.er-api.com), balasan {rates} dan {result} bila to diisi' },
];

async function upload(request, url, env) {
  if (env.API_KEY && request.headers.get('authorization') !== 'Bearer ' + env.API_KEY) return fail(401, 'Kunci API salah atau tidak ada');
  if (Number(request.headers.get('content-length') || 0) > MAX_UPLOAD + 1048576) return fail(413, 'Berkas terlalu besar (maks. 25 MB)');
  const ct = request.headers.get('content-type') || '';
  let file, name;
  if (ct.includes('multipart/form-data')) {
    const f = (await request.formData()).get('file');
    if (!f || typeof f === 'string') return fail(400, 'Kirim berkas pada kolom "file"');
    file = f; name = f.name;
  } else {
    file = new Blob([await request.arrayBuffer()], { type: ct || 'application/octet-stream' }); name = url.searchParams.get('name');
  }
  if (!file.size) return fail(400, 'Berkas kosong');
  if (file.size > MAX_UPLOAD) return fail(413, 'Berkas terlalu besar (maks. 25 MB)');
  const temp = url.searchParams.get('temp');
  if (temp && !TEMP.includes(temp)) return fail(400, 'temp harus salah satu dari ' + TEMP.join(', '));
  const fd = new FormData(); fd.append('reqtype', 'fileupload'); if (temp) fd.append('time', temp);
  fd.append('fileToUpload', file, safeName(name));
  const res = await upstream(temp ? LITTERBOX : CATBOX, { method: 'POST', body: fd });
  const text = (await res.text()).trim();
  if (!res.ok || !/^https?:\/\/\S+$/.test(text)) return fail(502, 'Catbox menolak: ' + text.slice(0, 120));
  return json({ ok: true, url: text, host: temp ? 'litterbox' : 'catbox', size: file.size, expires: temp || null });
}

async function short(request, url) {
  const u = url.searchParams.get('url') || '';
  try { if (!/^https?:$/.test(new URL(u).protocol)) throw 0; } catch (e) { return fail(400, 'Parameter url harus tautan http(s) lengkap'); }
  const j = await (await upstream('https://is.gd/create.php?format=json&url=' + encodeURIComponent(u))).json().catch(() => null);
  if (!j || !j.shorturl) return fail(502, (j && j.errormessage) || 'Layanan pemendek tautan gagal');
  return json({ ok: true, short: j.shorturl, url: u });
}

async function kurs(request, url) {
  const base = (url.searchParams.get('base') || 'USD').toUpperCase(), to = (url.searchParams.get('to') || '').toUpperCase();
  const amount = Number(url.searchParams.get('amount') || '1');
  if (!/^[A-Z]{3}$/.test(base) || (to && !/^[A-Z]{3}$/.test(to)) || !Number.isFinite(amount)) return fail(400, 'base/to harus kode 3 huruf dan amount berupa angka');
  const j = await (await upstream('https://open.er-api.com/v6/latest/' + base)).json().catch(() => null);
  if (!j || j.result !== 'success' || !j.rates) return fail(502, 'Layanan kurs gagal atau mata uang tidak dikenal');
  const out = { ok: true, base, updated: j.time_last_update_utc, rates: j.rates };
  if (to) { if (!(to in j.rates)) return fail(400, 'Mata uang tujuan tidak dikenal'); out.rates = { [to]: j.rates[to] }; out.result = amount * j.rates[to]; }
  return json(out, 200, { 'cache-control': 'public, max-age=300' });
}

const ROUTES = { 'GET /api': () => json({ ok: true, name: 'Shin Tools API', endpoints: ENDPOINTS }), 'POST /api/upload': upload, 'GET /api/short': short, 'GET /api/kurs': kurs };

// ALLOWED_ORIGIN (variabel Worker, boleh beberapa dipisah koma, tanpa garis miring akhir): bila diisi, hanya situs itu yang boleh memanggil API dari browser. Kosong = semua (*).
// Ini membatasi browser saja; perlindungan sebenarnya untuk /api/upload adalah rahasia API_KEY.
function withOrigin(res, request, env) {
  const list = String(env.ALLOWED_ORIGIN || '').split(',').map((x) => x.trim().replace(/\/+$/, '')).filter(Boolean);
  if (!list.length || list.includes('*')) return res;
  const o = request.headers.get('origin');
  res.headers.delete('access-control-allow-origin');
  if (o && list.includes(o)) res.headers.set('access-control-allow-origin', o);
  res.headers.append('vary', 'Origin');
  return res;
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url), path = url.pathname.replace(/\/+$/, '') || '/';
    if (path !== '/api' && !path.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(request) : fail(404, 'Tidak ditemukan');
    if (request.method === 'OPTIONS') return withOrigin(new Response(null, { status: 204, headers: CORS }), request, env);
    const handler = ROUTES[request.method + ' ' + path];
    if (!handler) return withOrigin(fail(path === '/api' || ROUTES['GET ' + path] || ROUTES['POST ' + path] ? 405 : 404, 'Endpoint tidak ada. Lihat GET /api'), request, env);
    try { return withOrigin(await handler(request, url, env), request, env); } catch (e) { return withOrigin(fail(502, 'Layanan luar tidak merespons: ' + (e && e.name === 'TimeoutError' ? 'waktu habis' : 'gagal')), request, env); }
  },
};
