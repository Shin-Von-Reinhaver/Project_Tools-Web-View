# Shin Tools

Kumpulan alat web yang berjalan langsung di browser (PDF, gambar, video, audio, QR, teks, utilitas, dan developer), plus bot WhatsApp di `bot/`. Berkas yang kamu pilih tidak diunggah ke server.

| Beranda | Daftar alat | Bantuan (?) | Contoh pakai |
|---|---|---|---|
| ![Beranda](docs/beranda.png) | ![Daftar alat](docs/daftar-alat.png) | ![Bantuan alat](docs/bantuan-alat.png) | ![Contoh pakai](docs/contoh-pakai.png) |

Gambar di atas adalah tangkapan layar asli dari aplikasi ini (tampilan mobile, tema bawaan).

## Cara pakai situs
1. Buka beranda, pilih aplikasi (mis. **Utilitas Harian**) lalu ketuk **Buka**.
2. Pilih alat dari kartu. Cari lewat kolom pencarian atau filter kategori.
3. Isi data atau pilih berkas, lihat hasilnya, lalu salin atau unduh.
4. Bingung? Ketuk tombol bulat **(?)** di kartu atau di bagian atas alat. Dialog bantuan menampilkan fungsi alat, ilustrasi contoh masukan dan hasil, serta langkah pemakaian. Bisa dibuka dengan mouse, sentuhan, atau keyboard (Tab lalu Enter), dan ditutup dengan Esc.

Ganti tema dan bahasa (ID/EN) lewat tombol tampilan di pojok atas.

## Jalankan di komputer
```
python3 -m http.server 8080
```
Buka `http://localhost:8080` (service worker butuh `http(s)`, bukan `file://`).

## Mengubah situs
Ubah sumber di `build/` (`src.js`, `src.css`, `data.json`), bukan hasil build, lalu:
```
python3 build/build.py          # rakit ulang halaman
python3 build/build.py --check  # harus lulus sebelum commit
```
Halaman PDF, Gambar, dan Video Tools diedit langsung di `tools/` (bagian kit dirakit otomatis). Tes UI (opsional): `pip install playwright && python3 -m playwright install chromium && (cd bot && npm ci)`, lalu `python3 build/test.py`. Tes bot: `cd bot && npm test`.
Kerja langsung di `main` dan tambah baris di `CHANGELOG.md` (judul `## YYYY-MM-DD`).

## Deploy
Situs berjalan di Cloudflare Workers dan otomatis ter-deploy dari `main` lewat Workers Builds (`npx wrangler deploy`). Folder `docs/` (gambar README) tidak ikut di-deploy.

Untuk membatasi API situs (`/api/*`):
1. Buat kunci acak panjang (mis. `openssl rand -hex 24`).
2. Cloudflare → Workers & Pages → `tools-web-view` → Settings → Variables and Secrets → tambah **Secret** bernama `API_KEY`, isi kunci tadi → Deploy.
3. Di `bot/.env` isi `WEB_API_KEY=<kunci yang sama>`.

`ALLOWED_ORIGIN` sudah diisi di `wrangler.jsonc` (alamat situs tanpa garis miring akhir); isi nilai yang sama di `bot/.env` untuk bot. Kunci ini bukan API Token Cloudflare.

## Bot WhatsApp di Termux
```
pkg update -y && pkg upgrade -y
pkg install -y git nodejs-lts ffmpeg tmux
git clone https://github.com/Shin-Von-Reinhaver/Project_Tools-Web-View.git
cd Project_Tools-Web-View/bot && npm install --no-audit --no-fund
termux-wake-lock && npm start
```
Pertama kali, masukkan nomor WhatsApp bot di terminal, lalu tautkan lewat WhatsApp → Perangkat tertaut → Tautkan dengan nomor telepon. Berikutnya cukup `npm start`. Daftar perintah: ketik `.menu`. Di PC/server: Node.js 20+ dan ffmpeg.

Pengaturan opsional di `bot/.env` (format `NAMA=nilai`):

| Nama | Fungsi |
|---|---|
| `OWNER_NUMBER` | nomor pemilik (format internasional tanpa +); kosong = nomor yang ditautkan |
| `OWNER_TOKEN` | kunci API/login panel (min. 16 karakter); kosong = dibuat otomatis |
| `PORT`, `PREFIX`, `BOT_NAME` | port (3000), awalan perintah (.), nama bot |
| `PAIR_NUMBER` | nomor bot untuk kode tautan otomatis |
| `OPEN_BROWSER` | `0` = jangan buka panel otomatis (Termux) |
| `TUNNEL` | `1` = alamat HTTPS gratis lewat Cloudflare (butuh `cloudflared`) |
| `ALLOWED_ORIGIN` | situs yang boleh memanggil API (isi alamat situsmu) |
| `WEB_API`, `WEB_API_KEY` | alamat API situs untuk `.tourl`, `.pendek`, `.kurs` |

## Keamanan
- Jangan commit atau tempel `bot/.env`, `bot/data/`, token, atau kunci API di chat/issue. Bila bocor: ganti `OWNER_TOKEN`, cabut token GitHub/Cloudflare, dan keluarkan perangkat bot di WhatsApp → Perangkat tertaut.
- Laporkan kerentanan lewat GitHub: Security → Report a vulnerability.
- WhatsApp tidak mendukung bot tidak resmi; pakai nomor cadangan.

## Lisensi
MIT (`LICENSE`) hanya untuk kode buatan proyek ini. `assets/` hak ciptanya tetap pada pemiliknya. Pustaka pihak ketiga (JsBarcode, Terser, jsQR, qrcode-generator, js-beautify, pdf.js, pdf-lib, dll.) memakai lisensi masing-masing; `lamejs` berlisensi LGPL-3.0.
