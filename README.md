# Shin Tools

**Bahasa Indonesia** | [English](README.en.md)

Kumpulan alat web yang berjalan langsung di browser: PDF, gambar, video, audio, QR, teks, utilitas, dan developer (150 alat di 8 aplikasi), plus bot WhatsApp di `bot/`. Berkas yang kamu pilih tidak diunggah ke server. Situs bisa dipasang sebagai PWA dan dipakai offline, dalam bahasa Indonesia atau Inggris.

| Beranda | Daftar alat | Bantuan (?) | Contoh pakai |
|---|---|---|---|
| ![Beranda](docs/img/id/home.png) | ![Daftar alat](docs/img/id/tool-list.png) | ![Bantuan alat](docs/img/id/help-dialog.png) | ![Contoh pakai](docs/img/id/usage.png) |

Gambar di atas adalah tangkapan layar asli dari aplikasi (tampilan mobile, tema bawaan).

## Cara pakai situs
1. Buka beranda, pilih aplikasi (mis. **Utilitas Harian**) lalu ketuk **Buka**.
2. Pilih alat dari kartu. Cari lewat kolom pencarian atau filter kategori.
3. Isi data atau pilih berkas, lihat hasilnya, lalu salin atau unduh.
4. Bingung? Ketuk tombol bulat **(?)** di kartu atau di bagian atas alat. Dialog bantuan memuat fungsi alat, ilustrasi contoh masukan dan hasil, serta langkah pemakaian. Bisa dibuka dengan mouse, sentuhan, atau keyboard (Tab lalu Enter) dan ditutup dengan Esc.

Ganti tema dan bahasa (ID/EN) lewat tombol di pojok atas.

## Jalankan di komputer
```
python3 -m http.server 8080
```
Buka `http://localhost:8080` (service worker butuh `http(s)`, bukan `file://`).

## Struktur proyek
```
index.html          beranda (kartu aplikasi, pencarian, profil)
tools/              8 halaman aplikasi (hasil build / diedit langsung, lihat di bawah)
assets/  sw.js  manifest.webmanifest    ikon, service worker (offline), PWA
worker.mjs  wrangler.jsonc              API situs + konfigurasi Cloudflare
bot/                bot WhatsApp + panel kendali (Node.js)
build/
  build.py          perakit halaman (python3 build/build.py)
  src/js/           kit.js (bersama), hub.js (komponen alat), apps/<alat>.js
  src/css/          kit.css, hub.css
  vendor/           pustaka pihak ketiga yang disematkan
  data.json         kamus EN dan katalog pencarian
  test.py           tes UI/PWA/panel/a11y
docs/img/{id,en}/   tangkapan layar README
```

## Mengembangkan
Ubah **sumber**, bukan hasil build, lalu rakit ulang:
```
python3 build/build.py          # rakit ulang halaman, kit, katalog, versi cache
python3 build/build.py --check  # harus lulus sebelum commit
```
- Lima aplikasi hub (Utilitas, Teks, Dev, QR, Audio) dirakit dari `build/src/js/hub.js`, `build/src/js/apps/<alat>.js`, dan `build/src/css/hub.css`. Jangan edit `tools/<alat>.html` untuk kelimanya.
- `index.html` serta halaman PDF, Gambar, dan Video diedit langsung; `build.py` hanya menyuntikkan blok kit (`kit.js`, `kit.css`) ke dalamnya.
- Perubahan kamus EN atau katalog pencarian ada di `build/data.json` (`python3 build/build.py catalog` membuat ulang katalog; butuh Playwright).
- Setiap perubahan yang terlihat pengguna dicatat di `CHANGELOG.md` dengan judul `## YYYY-MM-DD`. Judul teratas menjadi versi yang tampil di beranda.
- Kerja langsung di `main`.

## Tes
Pasang sekali: `pip install playwright==1.63.0 && python3 -m playwright install chromium && (cd bot && npm ci)`
```
python3 build/build.py --check                     # hasil build sesuai sumber
python3 build/test.py [ui] [pwa] [panel] [a11y]    # tanpa nama = semua
cd bot && npm test                                 # tes bot
```
Tes bot membuat sendiri fixture gambar dan video kecil lewat ffmpeg di direktori sementara (dihapus setelah tes), jadi tidak perlu berkas pribadi. Isi `TEST_IMG`, `TEST_VID`, `TEST_VID_NOISY`, atau `TEST_VID_AUDIO` untuk memakai berkas sendiri. Tanpa ffmpeg, hanya tes media yang dilewati (alasannya ditampilkan); tanpa `sharp`, hanya tes khusus `sharp` yang dilewati, dan jalur cadangan ffmpeg tetap diuji.

`ui`: semua alat terbuka tanpa galat, tombol bantuan dan keyboard, tanpa elemen interaktif bersarang, tanpa luapan di 320 sampai 1280 px, offline. `pwa`: service worker dan pembaruan. `panel`: panel bot (tanpa menyambung ke WhatsApp). `a11y`: kontras semua tema, axe WCAG A/AA, keyboard, fokus.

## Deploy
Situs berjalan di Cloudflare Workers dan otomatis ter-deploy dari `main` lewat Workers Builds (`npx wrangler deploy`). Folder `build/`, `bot/`, dan `docs/` tidak ikut di-deploy (`.assetsignore`).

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
cd Project_Tools-Web-View/bot && npm install --omit=optional --no-audit --no-fund
termux-wake-lock && npm start
```
`git` wajib (satu dependensi bot diambil dari GitHub). `--omit=optional` melewati `sharp`: di Termux/Android `sharp` tidak tersedia, dan bot otomatis memakai ffmpeg untuk stiker, resize, kompres, dan PDF gambar. Tanpa sudo, systemd, atau Docker; semua berkas sementara memakai `$TMPDIR` Termux.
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

## Catatan
- Jangan commit atau tempel `bot/.env`, `bot/data/`, token, atau kunci API di chat/issue. Bila bocor: ganti `OWNER_TOKEN`, cabut token GitHub/Cloudflare, dan keluarkan perangkat bot di WhatsApp → Perangkat tertaut. Laporkan kerentanan lewat GitHub: Security → Report a vulnerability.
- WhatsApp tidak mendukung bot tidak resmi; pakai nomor cadangan.

## Lisensi
MIT (`LICENSE`) hanya untuk kode buatan proyek ini. `assets/` hak ciptanya tetap pada pemiliknya. Pustaka pihak ketiga (JsBarcode, Terser, jsQR, qrcode-generator, js-beautify, pdf.js, pdf-lib, dll.) memakai lisensi masing-masing; `lamejs` berlisensi LGPL-3.0.
