# Changelog

## 2026-12-02
- API situs: variabel `ALLOWED_ORIGIN` membatasi CORS ke alamat situs (diisi di `wrangler.jsonc`); README menjelaskan cara membuat `API_KEY`.
- Perbaikan keamanan (Teks → Markdown): tanda kutip pada teks gambar/tautan Markdown kini di-escape sehingga tidak bisa menyuntik atribut HTML (mis. `onerror`) di pratinjau dan berkas .html hasil unduhan.
- Perbaikan: Worker hanya menangani `/api` dan `/api/*` (sebelumnya `/apixyz` ikut dianggap API).

## 2026-12-01
- Ditambah: tampilan profil. Ketuk foto profil di beranda untuk melihat statistik, alat terakhir dibuka, pintasan tema dan bahasa, ekspor/impor/hapus data tersimpan, dan tautan GitHub.
- Ditambah (Utilitas): Zakat, THR & PPh 21, Kalkulator emas, Biaya perjalanan, Catatan cepat, Kompas & waterpass, Zona waktu.
- Ditambah (PDF Tools): Kunci PDF dengan kata sandi (AES), bisa melarang salin, ubah, atau cetak.
- Katalog pencarian: 139 → 150 alat.
- Bot WhatsApp: 6 perintah baru padanan alat Utilitas (`.zakat`, `.thr`, `.pph21`, `.emas`, `.bensin`, `.zona`).
- Ditambah (Audio Tools): Teks ke suara dan Suara ke teks (memakai Web Speech API bawaan browser).
- Ditambah (Video Tools): Rekam layar. Hasil bisa disimpan (WebM/MP4) atau langsung diedit dengan alat video lain.

## 2026-11-29
- API situs (`worker.mjs`, Cloudflare Workers): `/api`, `/api/upload`, `/api/short`, `/api/kurs`. Bot memakainya untuk `.tourl`, `.pendek`, `.kurs`.
- Perbaikan: alat (mis. PDF Tools) yang hanya menampilkan ikon halaman rusak di penampil; pembaruan PWA yang tertahan cache.
- Perbaikan: kontras warna skin, tombol bantuan (?), dan beberapa bug kalkulator.
- UI: ikon kartu beranda sejajar di semua kartu; judul kartu Utilitas/QR/Teks mengikuti bahasa; efek hover kartu alat; lebar PDF Tools sama dengan halaman alat lain; teks tidak membesar sendiri di mobile.
- Dirapikan: file digabung (75 → 32 berkas) dan dokumentasi disatukan di README.

## 2026-11-28
- Perbaikan: beranda mati bila preferensi tersimpan rusak; tombol (?) di dalam tombol kartu; kotak "Cara pakai" Video Tools.
- Ditambah: tombol bantuan (?), unggah/tempel di semua kotak teks, bot WhatsApp 71 perintah dengan menu berkategori.
