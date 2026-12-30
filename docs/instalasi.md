# Instalasi

Panduan ini untuk menjalankan aplikasi di laptop. Untuk server, lihat [Deployment](deployment.md).

## Kebutuhan

- Node.js 22 atau lebih baru, beserta npm
- Akses jaringan ke OLT di UDP 161 (SNMP) dan TCP 23 (Telnet), bila memakai OLT asli
- Docker, hanya bila ingin memakai PostgreSQL di laptop

## Menjalankan

```bash
npm install
npm run build
npm run dev
```

`npm run build` wajib dijalankan sekali di awal, karena API dan web memakai hasil build dari `packages/`.

| Alamat | Isi |
|---|---|
| <http://localhost:5173> | Web untuk pengembangan |
| <http://localhost:3001/api/health> | API |

Agar API hanya bisa dibuka dari laptop sendiri, jalankan `HOST=127.0.0.1 npm run dev`. Tanpa itu, API bisa diakses dari jaringan yang sama.

Untuk menjalankan seperti di production, API sekaligus menyajikan web di port 3001:

```bash
npm run build
npm start
```

## Mencoba tanpa OLT

```bash
curl -X POST http://localhost:3001/api/olts/seed-mock
```

Perintah ini menambahkan tiga OLT simulator berisi 360 ONU. Jangan jalankan di database production.

## Pengaturan

Salin contohnya ke folder API, lalu ubah seperlunya:

```bash
cp .env.example apps/api/.env
```

File `.env` di folder utama **tidak dibaca**, karena API berjalan dari `apps/api`. Di Docker, isi lewat environment variable.

| Variabel | Bawaan | Keterangan |
|---|---|---|
| `PORT` | `3001` | Port API |
| `HOST` | `0.0.0.0` | Alamat yang didengarkan. `127.0.0.1` berarti hanya komputer ini. |
| `DATABASE_URL` | kosong | Alamat PostgreSQL. Bila kosong, memakai PGlite. |
| `PGLITE_DATA_DIR` | `./data/pgdata` | Folder data PGlite, dihitung dari `apps/api` |
| `APP_SECRET` | nilai khusus pengembangan | Kunci enkripsi akun OLT. **Wajib diganti di production.** |
| `DISABLE_SCHEDULER` | `false` | `true` mematikan sync otomatis |
| `SYNC_CONCURRENCY` | `4` | Jumlah OLT yang di-sync bersamaan, 1 sampai 10 |
| `FULL_SYNC_INTERVAL_SEC` | `900` | Jeda sync penuh dalam detik, 300 sampai 86400 |
| `DB_POOL_MAX` | `20` | Koneksi PostgreSQL maksimal, 2 sampai 50 |

Jangan mengganti `APP_SECRET` setelah OLT didaftarkan. Akun OLT yang tersimpan tidak akan bisa dibuka lagi dan harus diisi ulang.

## Memakai PostgreSQL di laptop

```bash
docker compose up -d postgres
```

Lalu isi di `apps/api/.env`:

```env
DATABASE_URL=postgresql://nms:nms_olt_secret@127.0.0.1:5432/nms_olt
```

Tabel dibuat dan diperbarui otomatis saat API menyala. Data PGlite tidak ikut pindah, jadi OLT perlu didaftarkan ulang.
