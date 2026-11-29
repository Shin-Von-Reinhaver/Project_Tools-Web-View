# Berkontribusi

Kerja langsung di cabang `main` (tanpa branch/PR). Jangan menempelkan token atau kunci di chat, issue, atau commit (lihat `SECURITY.md`).

## Alur
1. Ubah **sumber**: `build/apps/*.js`, `build/hub.js|css`, `build/kit.js|css`, `build/i18n-en.json`.
   `tools/audio|dev|qr|text|utility-tools.html` adalah hasil build. `index.html`, `tools/pdf|image|video-tools.html` ditulis tangan; build hanya menyuntikkan kit dan kamus bahasa.
2. `python3 build/build.py` lalu `python3 build/build.py --check` (harus lulus). Commit hasil build bersama sumbernya. Versi cache PWA di `sw.js` ikut diperbarui otomatis (hash isi situs + logika `sw.js`).
3. Tambah baris di `CHANGELOG.md` (judul `## YYYY-MM-DD`); angka versi di kaki beranda mengikuti judul teratas.
4. Setelah mengubah alat: `build.py` → `python3 build/catalog.py` (butuh playwright) → `python3 build/build.py index`.

## Tes
```
(cd bot && npm ci && npm test)    # TEST_IMG=gambar.jpg TEST_VID=video.webm untuk tes media
pip install -r tests/requirements.txt && python3 -m playwright install chromium && (cd tests && npm ci)
python3 tests/ui_smoke.py && python3 tests/pwa_update.py && python3 tests/panel_e2e.py && python3 tests/a11y.py
```
- `ui_smoke.py`: semua alat terbuka tanpa galat, tanpa overflow 320–1280 px, offline, versi cache.
- `pwa_update.py`: service worker, rilis baru, cache, offline, dan alat di iframe walau hosting mengalihkan `.html` (seperti Cloudflare Workers).
- `panel_e2e.py`: panel bot (login, kunci salah, kunci terkunci, pairing stub, mixed-content). Tidak menyambung ke WhatsApp.
- `a11y.py`: kontras 11 tampilan, axe WCAG A/AA, keyboard, fokus. Masalah yang diketahui ada di `KNOWN`.

CI siap di `docs/ci.yml`. Pasang dengan kredensial ber-scope `workflow`: `mkdir -p .github/workflows && git mv docs/ci.yml .github/workflows/ci.yml`.

## Uji manual (butuh perangkat nyata)
- Safari/Chrome: pasang ke Layar Utama, mode pesawat (beranda dan alat tetap terbuka), rilis baru muncul setelah buka dua kali.
- Safari iOS: unggah berkas, tombol Tempel, unduhan ZIP/PDF.
- Panel bot dari situs HTTPS: lewat Cloudflare Tunnel tersambung; ke `http://192.168.x.x` tampil petunjuk mixed-content.
- Pairing dengan nomor cadangan milik sendiri (satu-satunya langkah yang menyambung ke WhatsApp nyata).
- VoiceOver/TalkBack: tombol ?, dialog bantuan, kartu alat terbaca jelas.
