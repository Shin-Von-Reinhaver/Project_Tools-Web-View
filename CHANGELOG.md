# Changelog

Format: tanggal (WIB) · ringkasan. Versi di kaki beranda = judul `## YYYY-MM-DD` teratas. Versi cache PWA otomatis berubah setiap `python3 build/build.py` (hash isi situs dan logika `sw.js`). Entri lama menyebut jalur/berkas sebelum penggabungan.

## 2026-11-29
### Ditambah
- **API situs** (`worker.mjs`, Cloudflare Workers; `wrangler.jsonc` + `.assetsignore`): `GET /api` (daftar endpoint), `POST /api/upload` (unggah ke Catbox, `?temp=1h|12h|24h|72h` lewat Litterbox, maks. 25 MB), `GET /api/short?url=` (is.gd), `GET /api/kurs?base=USD[&to=IDR&amount=1]`. Hanya `/api/*` yang menjalankan Worker (`run_worker_first`), halaman statis tetap disajikan langsung. `bot/`, `build/`, dan berkas Worker tidak ikut dipublikasikan sebagai aset. Opsional: rahasia `API_KEY` di Cloudflare membuat upload meminta `Authorization: Bearer`.
- **Bot memakai API situs tanpa koneksi/pairing ke web**: `WEB_API` (bawaan alamat situs ini) dan `WEB_API_KEY` opsional. Perintah baru `.tourl [24h]` (alias `.upload`, `.catbox`) dan `.pendek` (alias `.short`); `.kurs` memakai API situs lebih dulu, lalu langsung ke penyedia kurs, lalu perkiraan offline. Tes bot: 44 (termasuk Worker, dengan `fetch` ditiru).
### Diperbaiki
- **Alat (mis. PDF Tools) hanya menampilkan ikon halaman rusak di penampil.** Hosting Cloudflare Workers mengalihkan `/tools/x.html` ke `/tools/x`; service worker meneruskan respons hasil pengalihan itu ke navigasi iframe, yang ditolak browser. `sw.js` kini membuat ulang respons tanpa tanda pengalihan (juga untuk pra-cache dan cache offline). Tes lokal tidak menangkapnya karena server uji tidak mengalihkan; `tests/pwa_update.py` kini meniru pengalihan itu dan memeriksa iframe.
- Versi cache PWA kini ikut berubah saat logika `sw.js` berubah (sebelumnya hanya saat halaman/aset berubah).
### Dirapikan
- Jumlah berkas dan folder dipangkas, perilaku tidak berubah (hasil build identik; tes `ui`, `pwa`, `panel`, `a11y` dan tes bot lulus):
  - `icons/` + `media/` → `assets/`.
  - `build/`: 26 berkas → `build.py` (sudah memuat skins dan katalog; `build.py catalog`), `data.json`, `src.js`, `src.css`, `vendor.js`.
  - `tests/` → `build/test.py` (satu berkas: `python3 build/test.py [ui|pwa|panel|a11y]`) + `build/sample.webm`; `axe-core` pindah ke devDependencies `bot/`.
  - `bot/src/*` + `bot/test/*` → `bot/bot.js` dan `bot/test.js`; `Dockerfile`, `termux.sh`, `.env.example`, `bot/.gitignore` dihapus (isinya masuk README / `.gitignore`).
  - `README.md` memuat panduan, Termux, pengaturan, build/tes, keamanan, dan pihak ketiga; `CONTRIBUTING.md`, `SECURITY.md`, `THIRD_PARTY_NOTICES.md`, `docs/` dihapus. Templat CI (`docs/ci.yml`) dihapus; perintah tesnya ada di README.
### Ditambah
- `LICENSE` (MIT untuk kode), `THIRD_PARTY_NOTICES.md`, `SECURITY.md`, `CONTRIBUTING.md`.
- Indikator versi di kaki beranda (tautan ke changelog; tooltip menampilkan versi cache).
- `build.py --check` kini membangun ulang di salinan sementara dan membandingkan semua hasil (`index.html`, `sw.js`, `tools/*.html`) dengan isi repo.

- GitHub Actions (siap pasang di `docs/ci.yml`; token yang dipakai tidak punya scope `workflow` sehingga belum bisa ditaruh di `.github/workflows/` — lihat `CONTRIBUTING.md`): `build-consistency`, `bot-tests` (Node 20/22), `ui-tests` (Chromium wajib; Firefox/WebKit informatif) dan `ci-gate` untuk branch protection.
- Tes baru: `tests/pwa_update.py`, `tests/panel_e2e.py`, `tests/a11y.py`, `tests/bot_server.js` (bot tanpa WhatsApp); daftar uji manual ada di `CONTRIBUTING.md`.

### Diperbaiki
- **Pembaruan PWA tertahan cache HTTP hosting.** Dengan `Cache-Control: max-age=600` (seperti GitHub Pages), service worker baru terpasang dan cache lama dihapus, tetapi isinya tetap versi lama karena pra-cache dan `fetch` HTML memakai cache HTTP browser. `sw.js` kini memakai `cache:'reload'` saat pra-cache dan `no-cache` untuk HTML (reproduksi + tes di `tests/pwa_update.py`).
- Kontras warna skin: Mint (aksen), Mawar (aksen), Pasir dan Langit (teks redup), Mint (teks redup); chip aktif Video Tools (teks putih di atas aksen terang pada skin gelap); `.fhint` PDF Tools. Kini 0 pelanggaran `color-contrast` di 11 tampilan.
- `build.py` tidak idempoten: setiap build menambah satu baris kosong di `index.html`, sehingga hash versi cache ikut berubah.

### Dicabut
- `.github/dependabot.yml` dihapus: Dependabot otomatis membuka PR + branch (`dependabot/...`) untuk pembaruan dependensi, padahal alur kerja repo ini langsung ke `main`. Pembaruan dependensi dikerjakan manual.

### Terkonfirmasi, belum diubah (keputusan pemilik)
- Batas percobaan login bot (5 gagal → kunci 10 menit) dan batas kirim berbasis alamat soket: di belakang tunnel/proxy semua klien tampak satu alamat, sehingga orang asing dapat mengunci login pemilik 10 menit. Terbukti di `tests/panel_e2e.py`; lihat `SECURITY.md`.
- Kartu PDF/Image Tools memuat tombol di dalam tombol (`nested-interactive`, 66 node). Perlu perombakan markup kartu; tercatat di `KNOWN` pada `tests/a11y.py`.

## 2026-11-28
### Diperbaiki
- **Beranda mati bila preferensi tersimpan rusak.** `postMessage` dari halaman mana pun bisa menyimpan tema/bahasa sembarang ke `localStorage`, dan setelah dimuat ulang `index.html` error `Cannot read properties of undefined (reading 'bio')`. Kini pesan hanya diterima dari iframe/parent sendiri, nilai divalidasi (`build/kit.js`), dan `index.html` memulihkan nilai rusak.
- **Tombol (?) bersarang di dalam tombol kartu** pada Audio/Dev/QR/Teks/Utilitas (pelanggaran `nested-interactive` axe, 228 node). Kini tombol bantuan adalah saudara dari tombol kartu.
- **Kotak "Cara pakai" di Video Tools** mengecil jadi lingkaran 22×22 px karena bentrok kelas `.hq`.
- Kontras tombol "Connect" panel bot (4,09 → ≥ 4,5) dan teks `.tag` di PDF Tools.
- Halaman alat memakai landmark `<main>`.
- Terjemahan English Video/Image Tools yang masih bercampur Indonesia.
- Kalkulator: `-2^2` = −4; hasil sangat kecil seperti `1.2e-16` jadi 0; tautan `javascript:` di pratinjau Markdown dinetralkan; panah roda undian tidak terpotong; pesan galat JWT.

### Ditambah
- Tombol bantuan (?) dan unggah berkas / tempel di semua kotak teks; input warna dan QR manual.
- Bot WhatsApp: 71 perintah (padanan alat web) dan menu berkategori baru.
- `tests/ui_smoke.py` (tes UI Playwright), `build/build.py --check`, versi cache otomatis.
