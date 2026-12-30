# Arsitektur

```mermaid
flowchart LR
  B[Browser] -->|HTTP| A[API Fastify]
  A --> D[(PostgreSQL atau PGlite)]
  S[Penjadwal, tiap 30 detik] --> Y[SyncService]
  A --> Y
  Y --> D
  Y --> Q[Antrean per OLT]
  Q --> R[Driver ZTE / Huawei / simulator]
  Y -->|sync SNMP| R
  R -->|SNMP UDP 161| O[OLT]
  R -->|Telnet TCP 23| O
```

Browser hanya membaca database. OLT dihubungi oleh penjadwal, atau saat operator menekan Sync, Cek Live, Restart, Uji koneksi, atau Pindai sekarang.

## Bagian project

| Folder | Tugas |
|---|---|
| `packages/shared` | Tipe data, validasi Zod, dan aturan status, redaman, serta kesehatan PON |
| `packages/olt-drivers` | Klien SNMP dan Telnet, pembaca keluaran OLT, driver ZTE, Huawei, dan simulator |
| `apps/api` | Endpoint, sync, antrean, penjadwal, riwayat, dan database |
| `apps/web` | Tampilan React |

## Jadwal sync

| Kegiatan | Kapan | Cara |
|---|---|---|
| Status ONU | Setiap jeda cek status OLT (disarankan 180 detik) | SNMP |
| Sync penuh: nama, SN, status, redaman | Setiap `FULL_SYNC_INTERVAL_SEC`, bawaan 15 menit | SNMP |
| Modem baru | Hanya saat tombol Sync atau Pindai sekarang ditekan | Telnet |
| IP remote | Hanya saat Cek Live (satu ONU) atau Sync (10 ONU yang belum punya IP) | Telnet |
| Hapus riwayat lama | Sekali sehari, data di atas 30 hari | |

Penjadwal tidak pernah memakai Telnet. Karena itu OLT dengan mode Telnet saja tidak punya sync otomatis, dan datanya hanya diperbarui lewat tombol Sync atau Cek Live. ONU tanpa IP, misalnya mode bridge, ditanya ulang paling cepat setiap satu jam.

## Agar OLT tidak terbebani

- **Telnet hanya lewat tombol.** Login Telnet memakai sesi OLT yang jumlahnya terbatas dan memperlambat login operator, jadi tugas otomatis hanya memakai SNMP.
- **Satu tugas Telnet per OLT.** Semua tugas Telnet masuk antrean per OLT. Cek Live dan Restart didahulukan dari pembacaan IP remote, tetapi tidak menghentikan tugas yang sedang berjalan.
- **Status dan redaman dipisah.** Status cepat dibaca dan sering. Redaman lambat karena OLT menanyai setiap modem, jadi lebih jarang. ONU yang baru kembali online langsung dibaca redamannya.
- **Jadwal disebar.** Sync penuh tiap OLT punya waktu berbeda, sehingga tidak menumpuk.
- **Memberi jalan ke operator.** Tugas otomatis menunda diri setelah Cek Live, paling lama satu jeda tambahan.
- **Akun yang ditolak tidak dicoba terus.** Pembacaan IP remote dijeda sampai kredensial diperbarui atau login berhasil, agar akun tidak dikunci OLT.

## Perlindungan data

- Sync gagal bila status tidak terbaca. Kalau tidak, semua ONU akan salah tercatat offline.
- ONU yang hilang dari OLT dihapus dari database hanya bila sync penuh membaca semua data tanpa catatan masalah.
- Redaman dan IP dikosongkan saat ONU tidak online.

## Restart modem

Di ZTE, perintah `reboot` me-restart modem bila diketik di mode ONU, tetapi me-restart **OLT** bila diketik di mode lain. Karena itu urutannya ketat:

1. API menolak bila modem tidak online, OLT memakai SNMP saja, modem baru di-restart kurang dari 3 menit lalu, atau permintaan datang dari situs lain.
2. Driver membaca modem langsung dari OLT, lalu membatalkan bila SN berbeda, kosong, atau modem tidak online.
3. Driver masuk ke mode ONU (ZTE) atau mode GPON (Huawei), lalu memeriksa prompt.
4. Perintah dikirim hanya bila prompt tepat menunjukkan ONU atau slot yang dituju.
5. Perintah tidak pernah diulang otomatis. Hasil dan semua command dicatat di riwayat sync.

Kode utamanya ada di `restartOnu` pada kedua driver, `packages/olt-drivers/src/telnet/restart-guard.ts`, dan `SyncService.restartOnu`.

## Database

| Tabel | Isi |
|---|---|
| `olts` | OLT dan akunnya (terenkripsi) |
| `onus` | Kondisi terakhir setiap ONU, unik per OLT dan ID ONU |
| `onu_optical_samples` | Riwayat redaman, dicatat tiap satu jam atau saat berubah 1,5 dB |
| `onu_status_events` | Setiap perubahan status |
| `sync_logs` | Kegiatan di OLT beserta command-nya |
| `unconfigured_onus` | Modem yang belum dikonfigurasi |
| `unconfigured_scans` | Waktu dan error pemindaian terakhir per OLT |

Menghapus OLT menghapus semua data terkait. Skema dibuat saat API menyala oleh `apps/api/src/db/migrate.ts`, dan tipenya ada di `apps/api/src/db/schema.ts`.
