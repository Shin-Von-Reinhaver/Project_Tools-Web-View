# Changelog

## 2026-12-05
- Profil: suara kini mati secara default. Animasi tetap mulai (senyap) saat profil dibuka lewat ketukan, dan suara hanya menyala setelah pengguna menekan tombol "Nyalakan suara" (menjadi "Bisukan"; label ID/EN). Pilihan disimpan (`sv-pf-sound`) dan konsisten setelah panel ditutup atau halaman dimuat ulang. Pilihan bisu lama (`sv-pf-mute`) tidak dipakai lagi. Animasi tetap berfungsi bila suara mati, audio ditolak browser, atau API audio tidak ada; video tidak diputar berulang dan tidak ada audio otomatis saat halaman dimuat.
- Dokumentasi: status hak distribusi aset animasi profil (video, musik, ilustrasi) dicatat sebagai belum terverifikasi di README (ID/EN); aset tidak diubah dan tidak tercakup lisensi MIT.

## 2026-12-04
- Tampilan lebih lega dan konsisten (skala jarak 6/10/14/18/24/32 px): margin halaman 18 px, jarak kartu 16 sampai 18 px, kartu alat lebih tinggi, jarak antarbagian dan chip lebih longgar, kontrol utama minimal 44 px, bilah alat editor foto/video tidak lagi menempel, dialog dan panel dengan padding 24 px. Angka hasil (mis. cicilan) tidak lagi terpecah di tengah dan statistik menumpuk di layar sempit. "Impor pengaturan" di profil rata kiri seperti tombol lain. Tes "Tata letak" menjaga nilai ini di 320, 360, dan 1280 px.
- Profil: animasi dan suara di dasar panel profil (video lokal 480x270 H.264/AAC, 6 MB dari sumber 238 MB, di `assets/profile-anim.mp4`). Dimuat hanya saat profil dibuka lewat ketukan, diputar sekali, volume rendah. Kontrol berlabel ID/EN: Jeda/Lanjut, Berhenti, Putar ulang, Bisukan (disimpan). Menutup profil menghentikan dan membuang sumber video. Menghormati `prefers-reduced-motion`; bila audio ditolak, API tidak ada, atau video gagal dimuat, profil tetap berfungsi. `sw.js` melewati permintaan `Range` dan `.mp4` (tidak dipra-cache).
- Perbaikan: pembantu penyisip CSS sempat menaruh gaya di dalam string JavaScript templat cetak PDF (merusak halaman); sudah dipindah ke stylesheet yang benar dan tertangkap tes "semua alat terbuka tanpa galat".
- Tes: harness kini melaporkan tes yang dilewati secara terpisah (`SKIP`); tes profil (termasuk video nyata lewat klip WebM pengganti, karena Chromium Playwright tidak memutar H.264), tes tata letak, dan axe pada panel profil terbuka (terang dan gelap).

## 2026-12-03
- Aksesibilitas: tombol (?) dan bintang favorit di PDF dan Gambar Tools tidak lagi bersarang di dalam tombol (`nested-interactive`): kartu beranda, laci pemilih alat dan bilah alat editor PDF, serta bilah alat editor foto. Tiap kartu punya tombol utama sendiri dan (?) berupa tombol asli di sebelahnya, jadi bisa dipakai dengan keyboard tanpa saling memicu. Pengecualian axe di tes dihapus dan axe kini juga dijalankan pada keadaan dipakai (PDF/foto dibuka).
- Aksesibilitas (ditemukan saat memeriksa keadaan dipakai): tombol ikon Bagikan, Perkecil, dan Perbesar di penampil PDF diberi nama, kotak centang pemilih halaman diberi label, dan kontras teks deskripsi di laci alat PDF dinaikkan di atas 4,5:1.
- Perbaikan: kartu Video Tools menyempit di layar kecil setelah (?) ditambahkan; tata letak kartu dipulihkan dan dijaga tes.
- Tes bot: fixture gambar dan video dibuat otomatis lewat ffmpeg di direktori sementara (override `TEST_IMG`, `TEST_VID`, `TEST_VID_NOISY`, `TEST_VID_AUDIO` tetap berlaku), sehingga 7 tes media yang dulu dilewati kini berjalan. Ditambah tes jalur tanpa sharp (seperti Termux). README Termux: `npm install --omit=optional`.
- Kode sumber dipecah: `build/src.js`, `src.css`, dan `vendor.js` kini berkas per bagian di `build/src/js`, `build/src/css`, dan `build/vendor`. Hasil build identik byte-per-byte dengan sebelumnya.
- Aksesibilitas: tombol bantuan (?) di PDF, Gambar, dan Video Tools diperbesar ke 24 px (sebelumnya 19-22 px, di bawah batas WCAG 2.2) dan memakai cincin fokus keyboard yang sama dengan halaman lain.
- Perbaikan: contoh cicilan di bantuan Utilitas tidak lagi terpotong di tengah kata.
- Dokumentasi: README berbahasa Inggris (`README.en.md`) setara dengan README Indonesia, dengan tautan pergantian bahasa dan tangkapan layar ID/EN di `docs/img/`.

## 2026-12-02
- Tombol bantuan (?) kini ada di setiap alat: dialog berisi ilustrasi contoh masukan → hasil, fungsi, dan langkah pakai. Ditambah ke 19 kartu Video Tools (sebelumnya tanpa (?)), 8 kartu aplikasi di beranda, serta dialog Audio, Dev, QR, Teks, dan Utilitas (64 alat). Contoh angka sudah dicocokkan dengan hasil alat sebenarnya.
- Video Tools: (?) di panel alat kini membuka dialog bantuan yang sama; bantuan Rekam layar ditambahkan.
- Perbaikan: warna per-alat (`--cc`) tidak pernah terpasang karena `style` objek tidak bisa menulis variabel CSS; kini memakai `setProperty`.
- README disederhanakan dan diberi tangkapan layar asli (`docs/`, tidak ikut deploy).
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
