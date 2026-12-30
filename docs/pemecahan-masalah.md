# Pemecahan masalah

Mulai dari **Daftar OLT**, lalu tekan **Uji koneksi** pada OLT yang bermasalah. Setelah itu buka **Riwayat sync** dan centang **Hanya yang gagal**.

## Koneksi dan akun

| Pesan atau gejala | Sebab | Yang dilakukan |
|---|---|---|
| `Telnet connection timeout` | OLT tidak terjangkau | Periksa IP, port 23, firewall, dan rute dari server |
| `Telnet authentication failed` atau `Username Telnet ditolak` | Akun salah | Perbarui di **Edit**, lalu Uji koneksi |
| `Telnet otomatis dijeda` | OLT menolak login, jadi aplikasi berhenti mencoba | Perbaiki akun, lalu Uji koneksi sampai berhasil |
| `Akun Telnet sedang dikunci oleh OLT` | Terlalu banyak login gagal | Buka kuncinya di OLT, lalu Uji koneksi |
| `Akun Telnet ini sedang dipakai sesi lain` atau `Sesi Telnet OLT penuh` | OLT membatasi sesi per akun | Tutup sesi lain, atau pakai akun khusus untuk NMS |
| `Telnet enable password required` | OLT meminta password enable | Isi di **Pengaturan lanjutan** |
| `SNMP community wajib diisi` | Community kosong | Isi, atau pilih mode Telnet saja |
| `Status ONU gagal dibaca via SNMP` | SNMP mati, community salah, atau ACL menolak | Periksa SNMP di OLT dan izin IP server |
| `Status ONU tidak tersedia via SNMP` | Seri OLT salah | Pilih seri yang benar di **Edit** |

## Data

| Gejala | Penjelasan |
|---|---|
| IP remote kosong | IP dibaca bertahap, 10 ONU per putaran. Tekan Cek Live untuk satu pelanggan. Modem bridge memang tidak punya IP. |
| Redaman kosong padahal online | Redaman dibaca saat sync penuh, bawaan tiap 15 menit. Tekan Cek Live. |
| ONU baru belum muncul | ONU baru masuk saat sync penuh. Tekan **Sync**. |
| Nama di ZTE tampil sebagai `ONU-1/1/1:1` | OLT memakai mode Telnet saja, yang tidak membaca nama. Gunakan SNMP dan Telnet. |
| Modem Baru kosong | Tekan **Pindai sekarang**. OLT dengan mode SNMP saja tidak bisa dipindai. |

## Kecepatan

**Cek Live lama.** Tugas otomatis yang sedang berjalan di OLT itu diselesaikan dulu. Biasanya perlu beberapa detik, tetapi bisa mencapai satu menit bila banyak modem lambat menjawab.

**Telnet manual ke OLT terasa lambat saat aplikasi bekerja.** Sebagian command membuat OLT menunggu jawaban modem. Naikkan jeda cek status, atau matikan **Baca IP remote ONU secara bertahap** untuk OLT itu di **Pengaturan lanjutan**.

## Restart modem

| Pesan | Arti |
|---|---|
| `Modem sedang tidak online` | Modem mati tidak bisa menerima perintah. Periksa listrik atau fiber. |
| `Modem ini baru saja di-restart` | Tunggu 3 menit |
| `SN di ... sekarang ..., bukan ...` | Modem di posisi itu sudah diganti. Tekan **Sync**, lalu cari lagi. |
| `OLT tidak masuk ke mode ONU` atau `mode GPON` | Akun tidak punya hak konfigurasi. Perintah restart **tidak** dikirim. |
| `OLT menolak perintah restart` | Akun tidak punya hak restart, atau OLT sedang sibuk |
| `Telnet timeout` setelah `reboot` tercatat | Perintah mungkin sudah terkirim. Tekan Cek Live sebelum mencoba lagi. |

## Setelah pindah server

**Semua OLT gagal setelah `APP_SECRET` diganti.** Akun yang tersimpan tidak bisa dibuka dengan kunci baru. Kembalikan nilai lama, atau isi ulang akun setiap OLT.

**Pengaturan `.env` tidak berpengaruh di laptop.** File harus ada di `apps/api/.env`, bukan di folder utama.

Masalah khusus Dokploy dan Docker ada di [Deployment](deployment.md#backup--pemecahan-masalah-umum).
