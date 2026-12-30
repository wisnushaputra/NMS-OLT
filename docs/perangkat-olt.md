# Perangkat OLT

## Cara mengambil data

| Mode | Yang didapat | Batasan |
|---|---|---|
| **SNMP dan Telnet** (`hybrid`, disarankan) | Semua fitur | Perlu keduanya aktif |
| **SNMP saja** (`snmp_only`) | Status, nama, SN, redaman | Tanpa Modem Baru, IP remote saat Sync, dan Restart |
| **Telnet saja** (`telnet_only`) | Semua fitur, lebih lambat | Tanpa sync otomatis. Di ZTE, sync hanya mendapat status dan redaman. Nama dan SN terisi setelah Cek Live. |
| **Simulator** (`mock`) | Data contoh | Tidak menghubungi OLT |

Cek Live tetap memakai Telnet, jadi akun Telnet diperlukan untuk memakainya.

## Hak akun

- **SNMP:** community read-only, versi 2c. Aplikasi tidak pernah menulis lewat SNMP.
- **Telnet, membaca data:** hak untuk command `show` (ZTE) atau `display` (Huawei).
- **Telnet, Huawei:** hak masuk `config` dan `interface gpon`, untuk redaman langsung dan WAN.
- **Telnet, restart modem:** ZTE perlu `configure terminal`, `pon-onu-mng`, dan `reboot`. Huawei perlu `ont reset`.

Buat akun khusus untuk aplikasi ini di setiap OLT. Banyak OLT membatasi jumlah sesi per akun, jadi akun yang dipakai bersama bisa saling menolak. Akun khusus juga membuat log OLT lebih mudah dilacak.

Bila fitur restart tidak akan dipakai, beri akun tanpa hak perintah di atas. OLT akan menolaknya, walaupun ada yang menekan tombolnya.

## Command ZTE

| Kegiatan | Command |
|---|---|
| Persiapan | `terminal length 0` |
| Cek Live | `show gpon onu detail-info <onu>`, `show pon power onu-rx <onu>`, `show gpon remote-onu wan-ip <onu>` |
| IP remote | `show gpon remote-onu wan-ip <onu>` |
| Modem baru | `show gpon onu uncfg` (C3xx) atau `show pon onu uncfg` (C6xx) |
| Sync Telnet saja | `show gpon onu state`, `show pon power onu-rx` |
| Restart modem | `show gpon onu detail-info <onu>`, `configure terminal`, `pon-onu-mng <onu>`, `reboot`, lalu jawaban konfirmasi |

`<onu>` ditulis `gpon-onu_1/1/1:1` di C3xx dan `gpon_onu-1/1/1:1` di C6xx. Bila satu format ditolak, driver mencoba yang lain, kecuali untuk command IP remote yang mengikuti pengaturan.

## Command Huawei

| Kegiatan | Command |
|---|---|
| Persiapan | `enable`, `scroll 512`, `config` |
| Cek Live | `display ont info <f> <s> <p> <id>`, `interface gpon <f>/<s>`, `display ont optical-info <p> <id>`, `display ont wan-info <p> <id>` |
| IP remote | `interface gpon <f>/<s>`, `display ont wan-info <p> <id>` |
| Modem baru | `display ont autofind all` |
| Sync Telnet saja | `display board 0`, `display ont info summary 0/<slot>` |
| Restart modem | `display ont info ...`, `interface gpon <f>/<s>`, `ont reset <p> <id>`, lalu jawaban konfirmasi |

## Perintah pembaca IP remote

Bisa diubah per OLT di **Pengaturan lanjutan**. Isian yang tersedia: `{pon}` (contoh `1/2/3`), `{f}`, `{s}`, `{p}`, dan `{onu}`.

| Merek | Bawaan |
|---|---|
| ZTE | `show gpon remote-onu wan-ip gpon-onu_{pon}:{onu}` |
| Huawei | `display ont info {f} {s} {p} {onu}` |

Untuk C6xx yang menolak format bawaan, ubah menjadi `show gpon remote-onu wan-ip gpon_onu-{pon}:{onu}`.

Perintah ini dijalankan apa adanya untuk setiap ONU. Isi hanya dengan perintah `show` atau `display`.

## OID SNMP

| Data | ZTE C3xx<br>`1.3.6.1.4.1.3902.1012` | ZTE C6xx<br>`1.3.6.1.4.1.3902.1082` | Huawei<br>`1.3.6.1.4.1.2011.6.128.1.1.2` |
|---|---|---|---|
| Nama | `.3.28.1.1.2` | `.500.10.2.3.3.1.2` | |
| Deskripsi | `.3.28.1.1.3` | `.500.10.2.3.3.1.3` | `.43.1.9` |
| SN | `.3.28.1.1.5` | `.500.10.2.3.3.1.18` | `.43.1.3` |
| Status | `.3.28.2.1.4` | `.500.10.2.3.8.1.4` | `.46.1.15` |
| Sebab putus | `.3.28.2.1.7` | `.500.10.2.3.8.1.7` | `.46.1.24` |
| Rx modem | `.3.50.12.1.1.10` | `.500.20.2.2.2.1.10` | `.51.1.4` |

## Yang belum terverifikasi

- ZTE C6xx dan Huawei MA5600 belum dicoba di perangkat asli.
- Teks konfirmasi `reboot` dan `ont reset` dari OLT asli belum pernah dilihat. Bila formatnya tidak dikenali, aplikasi menampilkan error dan tidak mencoba lagi.
- Daftar modem baru di OLT asli selalu kosong saat diuji, jadi pembacaan barisnya baru diuji lewat contoh.
