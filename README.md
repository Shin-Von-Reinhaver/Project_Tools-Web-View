# Shin Tools

Kumpulan alat web (PDF, gambar, video, audio, QR, teks, utilitas, dev) yang berjalan di browser, plus WhatsApp Bot di folder `bot/`.

## Jalankan situs
Situs statis. Sajikan foldernya, mis. `python3 -m http.server 8080` (service worker butuh `http(s)`, bukan `file://`).

## Termux (bot WhatsApp)
Paket yang dibutuhkan: `git`, `nodejs-lts`, `ffmpeg` (opsional `tmux` agar bot tetap jalan saat layar mati).

```
pkg update -y && pkg upgrade -y
pkg install -y git nodejs-lts ffmpeg tmux
git clone https://github.com/Shin-Von-Reinhaver/Project_Tools-Web-View.git
cd Project_Tools-Web-View/bot && bash termux.sh
```
Terminal meminta nomor WhatsApp bot, lalu menampilkan kode tautan. Masukkan di WhatsApp → Perangkat tertaut → Tautkan dengan nomor telepon. Berikutnya cukup `cd Project_Tools-Web-View/bot && npm start`.
Di PC/server: Node.js 20+ dan ffmpeg, lalu `cd bot && npm install && npm start`. Pengaturan opsional ada di `bot/.env.example`.

API kirim pesan (maks. 30 per menit): `GET /api/send?key=KUNCI&to=6281234567890&message=Halo`. Daftar perintah: ketik `.menu` di WhatsApp.

## Mengubah & menguji
Aturan kontribusi, build, tes, dan daftar uji manual ada di `CONTRIBUTING.md`. Keamanan: `SECURITY.md`. Lisensi: `LICENSE` dan `THIRD_PARTY_NOTICES.md`. Riwayat: `CHANGELOG.md`.
