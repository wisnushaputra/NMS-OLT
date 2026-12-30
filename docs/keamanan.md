# Keamanan

## Risiko saat ini

| Risiko | Akibat | Yang harus dilakukan sekarang |
|---|---|---|
| **Belum ada login** | Siapa pun yang bisa membuka alamat aplikasi bisa melihat data, mengubah daftar OLT, dan me-restart modem | Batasi akses ke jaringan NOC lewat firewall atau VPN. Jangan buka ke internet. |
| **Password PPPoE pelanggan tidak terenkripsi** | Tersimpan sebagai teks biasa di `onus.wan_interfaces_json` dan ikut dikirim oleh `/api/onus`. Tanda titik di layar hanya menyembunyikan tampilan. | Lindungi database, backup, dan akses ke API |
| **API bisa dibaca dari situs lain** (CORS terbuka) | Situs lain yang dibuka di browser operator bisa membaca data pelanggan dari API. Restart sudah menolak permintaan seperti ini, endpoint lain belum. | Batasi browsing dari komputer NOC sampai CORS ditutup |
| **Telnet dan SNMPv2c tidak terenkripsi** | Akun OLT bisa disadap di jaringan | Pakai jaringan manajemen terpisah |
| **Belum ada catatan pelaku** | Riwayat sync mencatat command, tetapi bukan siapa yang menekan tombol | Lihat log akses proxy bila perlu |

Urutan perbaikan yang disarankan: tutup CORS, berhenti mengirim password PPPoE di daftar ONU, lalu tambahkan login dengan hak berbeda untuk melihat dan me-restart.

## Yang sudah dilindungi

- Akun Telnet, password enable, dan SNMP community dienkripsi dengan AES-256-GCM memakai `APP_SECRET`, dan tidak pernah dikirim ke browser.
- Riwayat command tidak mencatat username dan password Telnet.
- Restart modem memeriksa SN, status, dan mode OLT sebelum perintah dikirim. Lihat [Arsitektur](arsitektur.md#restart-modem).
- Login Telnet yang ditolak menghentikan percobaan otomatis, agar akun tidak dikunci.
- `.env`, folder data, dan hasil build tidak masuk Git.

## Sebelum production

- [ ] Isi `APP_SECRET` dengan nilai acak (`openssl rand -hex 32`) dan simpan salinannya di tempat aman. Tanpa itu, aplikasi memakai nilai bawaan yang tertulis di kode sumber.
- [ ] Ganti password PostgreSQL. Nilai di `docker-compose.yml` hanya untuk laptop.
- [ ] Batasi port 3001 dan domain aplikasi ke jaringan NOC.
- [ ] Pakai akun OLT khusus dengan hak seperlunya. Lihat [Perangkat OLT](perangkat-olt.md#hak-akun).
- [ ] Aktifkan backup database, dan lindungi filenya karena berisi data pelanggan.
