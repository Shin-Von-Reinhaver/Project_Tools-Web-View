# Shin Tools

Alat web (PDF, gambar, video, audio, QR, teks, utilitas, dev) yang berjalan di browser, plus bot WhatsApp di `bot/`.

## Jalankan situs
```
python3 -m http.server 8080
```
Buka `http://localhost:8080` (service worker butuh `http(s)`, bukan `file://`).

## Bot di Termux
```
pkg update -y && pkg upgrade -y
pkg install -y git nodejs-lts ffmpeg tmux
git clone https://github.com/Shin-Von-Reinhaver/Project_Tools-Web-View.git
cd Project_Tools-Web-View/bot && npm install --no-audit --no-fund
termux-wake-lock && npm start
```
Pertama kali, masukkan nomor WhatsApp bot di terminal, lalu tautkan lewat WhatsApp → Perangkat tertaut → Tautkan dengan nomor telepon. Berikutnya cukup `npm start`. Daftar perintah: ketik `.menu`. Di PC/server: Node.js 20+ dan ffmpeg.

Pengaturan opsional, taruh di `bot/.env` sebagai `NAMA=nilai`:

| Nama | Fungsi |
|---|---|
| `OWNER_NUMBER` | nomor pemilik (format internasional tanpa +); kosong = nomor yang ditautkan |
| `OWNER_TOKEN` | kunci API/login panel (min. 16 karakter); kosong = dibuat otomatis |
| `PORT`, `PREFIX`, `BOT_NAME` | port (3000), awalan perintah (.), nama bot |
| `PAIR_NUMBER` | nomor bot untuk kode tautan otomatis |
| `OPEN_BROWSER` | `0` = jangan buka panel otomatis (Termux) |
| `TUNNEL` | `1` = alamat HTTPS gratis lewat Cloudflare (butuh `cloudflared`) |
| `ALLOWED_ORIGIN` | situs yang boleh memanggil API (sebaiknya alamat situsmu) |
| `WEB_API`, `WEB_API_KEY` | alamat API situs untuk `.tourl`, `.pendek`, `.kurs` |

## Rahasia & pembatasan API situs
Kunci di sini **bukan** API Token Cloudflare (My Profile → API Tokens); itu hanya untuk CI/`wrangler` dan tidak dibutuhkan karena deploy lewat Workers Builds. Buat sendiri kunci acak panjang (mis. `openssl rand -hex 24`), lalu:
1. Cloudflare → Workers & Pages → `tools-web-view` → Settings → Variables and Secrets → Add → Type **Secret**, nama `API_KEY`, isi kunci tadi → Deploy.
2. Di `bot/.env`: `WEB_API_KEY=<kunci yang sama>`.

`ALLOWED_ORIGIN` sudah diisi di `wrangler.jsonc` (alamat situs, tanpa garis miring akhir). Untuk bot, isi `ALLOWED_ORIGIN` di `bot/.env` dengan alamat situs yang sama.

## Mengubah situs
Ubah sumber di `build/` (`src.js`, `src.css`, `data.json`), bukan hasil build, lalu:
```
python3 build/build.py          # rakit
python3 build/build.py --check  # harus lulus sebelum commit
```
Kerja langsung di `main`. Tambah baris di `CHANGELOG.md` (judul `## YYYY-MM-DD`).

## Keamanan
- Jangan commit atau tempel `bot/.env`, `bot/data/`, token, atau kunci API di chat/issue. Bila bocor: ganti `OWNER_TOKEN`, cabut token GitHub/Cloudflare, dan keluarkan perangkat bot di WhatsApp → Perangkat tertaut.
- Laporkan kerentanan lewat GitHub: Security → Report a vulnerability.
- WhatsApp tidak mendukung bot tidak resmi; pakai nomor cadangan.

## Lisensi
MIT (`LICENSE`) hanya untuk kode buatan proyek ini. `assets/` hak ciptanya tetap pada pemiliknya. Pustaka pihak ketiga (JsBarcode, Terser, jsQR, qrcode-generator, js-beautify, pdf.js, pdf-lib, dll.) memakai lisensi masing-masing; `lamejs` berlisensi LGPL-3.0.
