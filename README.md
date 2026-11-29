# Shin Tools

Alat web (PDF, gambar, video, audio, QR, teks, utilitas, dev) yang berjalan di browser, plus bot WhatsApp di `bot/`.

```
index.html  sw.js  manifest.webmanifest   beranda + PWA offline
tools/                                    8 halaman alat
assets/                                   ikon dan gambar
build/    build.py data.json src.js src.css vendor.js (sumber + perakit), test.py + sample.webm (semua tes)
bot/      bot.js (bot, satu berkas), test.js (tes bot)
```

## Jalankan situs
Sajikan foldernya: `python3 -m http.server 8080` (service worker butuh `http(s)`, bukan `file://`).

## Bot di Termux
Paket: `git`, `nodejs-lts`, `ffmpeg` (opsional `tmux` agar tetap jalan saat layar mati).
```
pkg update -y && pkg upgrade -y
pkg install -y git nodejs-lts ffmpeg tmux
git clone https://github.com/Shin-Von-Reinhaver/Project_Tools-Web-View.git
cd Project_Tools-Web-View/bot && npm install --no-audit --no-fund
termux-wake-lock && npm start
```
Pertama kali, masukkan nomor WhatsApp bot di terminal lalu pakai kode tautan: WhatsApp → Perangkat tertaut → Tautkan dengan nomor telepon. Berikutnya cukup `npm start`. Di PC/server: Node.js 20+ dan ffmpeg, lalu `cd bot && npm install && npm start`.

API situs (`worker.mjs`, tanpa login): `GET /api` menampilkan semua endpoint. Daftar perintah: ketik `.menu` di WhatsApp. Kirim pesan lewat API (maks. 30/menit): `GET /api/send?key=KUNCI&to=6281234567890&message=Halo`.

Pengaturan bot (semua opsional, taruh di `bot/.env` sebagai `NAMA=nilai`):

| Nama | Fungsi |
|---|---|
| `OWNER_NUMBER` | nomor pemilik (internasional tanpa +, pisah koma); kosong = nomor yang ditautkan |
| `OWNER_TOKEN` | kunci API / login panel, minimal 16 karakter; kosong = dibuat otomatis di `bot/data/config.json` |
| `PORT` (3000), `PREFIX` (.), `BOT_NAME`, `OWNER_NAME`, `STICKER_PACK`, `STICKER_AUTHOR` | dasar |
| `PAIR_NUMBER` | nomor bot untuk kode tautan otomatis (kosong = ditanya di terminal) |
| `OPEN_BROWSER` | `0` = jangan buka panel otomatis (Termux) |
| `TUNNEL` | `1` = alamat HTTPS gratis lewat Cloudflare (butuh `cloudflared`) |
| `ALLOWED_ORIGIN` | situs yang boleh memanggil API (`*` = semua; sebaiknya alamat situsmu) |
| `PANEL_URL`, `PUBLIC_URL` | alamat situs / alamat publik bot bila di belakang domain atau proxy |
| `SERVE_STATIC` | `1` = bot juga menyajikan `index.html` dan `tools/` |
| `WEB_API`, `WEB_API_KEY` | alamat API situs (bawaan: situs ini) untuk `.tourl`, `.pendek`, `.kurs`; kunci hanya bila `API_KEY` diset di Worker |

## Mengubah & menguji
Kerja langsung di `main`. Ubah **sumbernya**, bukan hasil build: `build/src.js` (kit, hub, `app/<alat>`), `build/src.css`, `build/data.json` (kamus EN, katalog), `build/vendor.js`. `tools/audio|dev|qr|text|utility-tools.html` adalah hasil build; `index.html` dan `tools/pdf|image|video-tools.html` ditulis tangan (build hanya menyuntikkan kit dan kamus).
```
python3 build/build.py            # rakit; versi cache sw.js ikut diperbarui otomatis
python3 build/build.py --check    # harus lulus sebelum commit
python3 build/build.py catalog    # setelah alat berubah: buat ulang katalog pencarian (butuh playwright), lalu build lagi
pip install playwright==1.63.0 && python3 -m playwright install chromium && (cd bot && npm ci)
python3 build/test.py             # ui, pwa, panel, a11y (atau sebut satu: python3 build/test.py pwa)
(cd bot && npm test)              # TEST_IMG=gambar.jpg TEST_VID=build/sample.webm untuk tes media
```
Tambah baris di `CHANGELOG.md` (judul `## YYYY-MM-DD`); angka versi di kaki beranda mengikuti judul teratas.
Uji manual (perlu perangkat nyata): pasang ke Layar Utama dan buka offline; Safari iOS (unggah, Tempel, unduh ZIP/PDF); panel bot dari situs HTTPS lewat tunnel; pairing dengan nomor cadangan; VoiceOver/TalkBack.

## Keamanan
Laporkan kerentanan lewat GitHub: **Security → Report a vulnerability** (bukan issue publik). Sertakan komponen, langkah mengulang, dampak, versi; jangan sertakan kunci, token, `bot/data/`, atau nomor pribadi. Uji hanya pada instance milikmu.

- Rahasia: kunci API/`OWNER_TOKEN` (`bot/data/config.json` atau `.env`) dan sesi WhatsApp (`bot/data/`; siapa pun yang memegangnya bisa mengambil alih akun). `.env`, `bot/data/`, `bot/auth/` sudah di `.gitignore`: jangan di-commit atau ditempel di chat/issue.
- Bila kunci bocor: hentikan bot, ganti `OWNER_TOKEN` (atau hapus `ownerToken` di `bot/data/config.json`) dengan acak ≥ 32 karakter (`openssl rand -hex 32`), jalankan ulang. Bila `bot/data/` bocor: keluarkan perangkat bot di WhatsApp → Perangkat tertaut, hapus `bot/data/`, pairing ulang. Bila token GitHub/Cloudflare pernah ditempel di tempat tidak aman: cabut dan buat baru.
- Pakai header `Authorization: Bearer <kunci>` untuk `/api/send` (`?key=` tercatat di log dan Referer). Batasi `ALLOWED_ORIGIN`. Pasang bot di belakang HTTPS (`TUNNEL=1`): situs HTTPS tidak boleh memanggil bot HTTP non-localhost (mixed content).
- Di belakang tunnel/proxy semua klien terlihat sama, jadi batas login (5 gagal → kunci 10 menit) bersifat global: penebak asing bisa mengunci login pemilik 10 menit (terkonfirmasi tes `panel`). Pakai kunci panjang dan jangan bagikan alamat bot.
- WhatsApp tidak mendukung bot tidak resmi; akun bisa dibatasi, pakai nomor cadangan.

## Lisensi dan pihak ketiga
MIT (`LICENSE`) hanya untuk **kode buatan proyek ini**. Tidak tercakup:
- `assets/` (foto profil dan ikon): hak cipta tetap pada pemiliknya, jangan pakai ulang tanpa izin.
- Pustaka di `build/vendor.js` (ikut tertanam di halaman hasil build; periksa ulang versi/lisensi sebelum rilis publik): JsBarcode 3.12.3 (MIT), Terser (BSD-2), jsQR (Apache-2.0), qrcode-generator (MIT), js-beautify (MIT), lamejs (**LGPL-3.0**: bagian terpisah yang bisa diganti; sertakan pemberitahuan ini dan tautan sumbernya bila mendistribusikan situs).
- Di dalam halaman PDF/Image/Video: pdf.js, pdf-lib, UpscalerJS (umumnya Apache-2.0/MIT).
- Dimuat dari CDN saat dipakai: Prettier 3.6.2 (MIT), tesseract.js 5.1.0 (Apache-2.0), Google Fonts (SIL OFL).
- Dependensi bot: baileys, node-webpmux, pdf-lib, pino, qrcode (MIT), sharp (Apache-2.0, opsional).
