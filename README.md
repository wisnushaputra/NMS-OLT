# Passnet NMS OLT

Aplikasi web untuk memantau OLT GPON **ZTE** dan **Huawei** dari satu tempat. Tim NOC bisa mencari pelanggan, melihat status dan redaman modem, menemukan port PON yang bermasalah, dan me-restart modem pelanggan tanpa Telnet manual ke setiap OLT.

![Halaman Data ONU](docs/images/data-onu.png)

> Semua screenshot memakai data simulator, bukan data pelanggan.

## Fitur

| Fitur | Kegunaan |
|---|---|
| **Data ONU** | Cari pelanggan dari semua OLT lewat nama, SN, ID ONU, atau IP. Saring LOS, DyingGasp, Offline, dan redaman kritis. |
| **Cek Live** | Baca kondisi satu modem langsung dari OLT saat itu juga. |
| **Restart modem** | Restart modem satu pelanggan, dengan pengaman agar OLT tidak ikut restart. |
| **Riwayat ONU** | Grafik redaman dan catatan putus 7, 14, atau 30 hari, lengkap dengan kesimpulan seperti "Sering Putus". |
| **Status PON dan Topologi** | Lihat port PON yang mati atau terganggu, beserta dugaan penyebabnya. |
| **Modem Baru** | Modem yang sudah terpasang tetapi belum dikonfigurasi, dan di OLT serta port mana terdeteksi. |
| **Duplikat** | SN, username PPPoE, atau nama yang terdaftar lebih dari sekali. |
| **Riwayat sync** | Setiap command yang dikirim aplikasi ke OLT, bisa dicari. |

## Tampilan

| Detail ONU | Restart modem |
|---|---|
| ![Detail ONU](docs/images/detail-onu.png) | ![Konfirmasi restart modem](docs/images/restart-modem.png) |

| Status PON | Topologi |
|---|---|
| ![Status PON](docs/images/status-pon.png) | ![Topologi OLT](docs/images/topologi.png) |

| Modem Baru | Duplikat |
|---|---|
| ![Modem Baru](docs/images/modem-baru.png) | ![Duplikat](docs/images/duplikat.png) |

| Daftar OLT | Riwayat sync |
|---|---|
| ![Daftar OLT](docs/images/daftar-olt.png) | ![Riwayat sync](docs/images/riwayat-sync.png) |

| Mode terang | Di HP |
|---|---|
| ![Mode terang](docs/images/mode-terang.png) | <img src="docs/images/tampilan-hp.png" alt="Tampilan di HP" width="260"> |

## Mulai cepat

Perlu Node.js 22 atau lebih baru. Database tidak perlu disiapkan untuk mencoba di laptop.

```bash
git clone https://github.com/wisnushaputra/NMS-OLT.git
cd NMS-OLT
npm install
npm run build
npm run dev
```

Buka <http://localhost:5173>. Belum punya OLT untuk dicoba? Isi dengan tiga OLT simulator:

```bash
curl -X POST http://localhost:3001/api/olts/seed-mock
```

Pengaturan lengkap ada di [Instalasi](docs/instalasi.md).

## OLT yang didukung

| Merek | Profil di aplikasi | Status pengujian |
|---|---|---|
| ZTE C300/C320 | `zte_c3xx` | Sync, Cek Live, dan pemindaian modem baru dicoba di C320 asli |
| ZTE C600/C620/C650 | `zte_c6xx` | Baru dicoba lewat simulator dan tes otomatis |
| Huawei MA5800/MA5801 | `huawei_ma5800` | Sync, Cek Live, dan pemindaian modem baru dicoba di MA5800 asli |
| Huawei MA5600 | `huawei_ma5600` | Belum dicoba di perangkat asli |

Restart modem sudah dicoba di C320 dan MA5800 sampai tepat sebelum perintah terakhir. Perintah restart itu sendiri belum pernah dikirim ke modem asli.

## Keamanan

**Aplikasi belum punya login.** Siapa pun yang bisa membuka alamatnya bisa melihat data pelanggan, termasuk password PPPoE, dan me-restart modem. Jalankan hanya di jaringan NOC yang tertutup, dan baca [Keamanan](docs/keamanan.md) sebelum dipakai di production.

## Teknologi

TypeScript di semua bagian: React 19, Vite, dan Tailwind CSS 4 untuk web, Fastify 5 dan Drizzle ORM untuk API, PostgreSQL 16 untuk production, dan PGlite untuk laptop. OLT dihubungi lewat SNMPv2c dan Telnet.

```text
apps/web              Tampilan web
apps/api              REST API, penjadwal sync, dan database
packages/olt-drivers  Komunikasi dengan OLT ZTE, Huawei, dan simulator
packages/shared       Tipe data, validasi, dan aturan status bersama
docs                  Dokumentasi
```

## Dokumentasi

| Dokumen | Untuk |
|---|---|
| [Panduan pengguna](docs/panduan-pengguna.md) | Operator NOC dan teknisi |
| [Instalasi](docs/instalasi.md) | Menjalankan di laptop dan daftar pengaturan |
| [Deployment](docs/deployment.md) | Memasang di VM lewat Dokploy |
| [Keamanan](docs/keamanan.md) | Risiko yang ada dan cara membatasinya |
| [Perangkat OLT](docs/perangkat-olt.md) | Hak akun, command, dan OID yang dipakai |
| [Pemecahan masalah](docs/pemecahan-masalah.md) | Arti pesan error dan cara mengatasinya |
| [Arsitektur](docs/arsitektur.md) | Cara kerja sync, antrean, dan database |
| [API](docs/api.md) | Daftar endpoint |
| [Pengembangan](docs/pengembangan.md) | Mengubah kode dan menjalankan tes |
