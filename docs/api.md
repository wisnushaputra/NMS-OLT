# API

Alamat dasar: `http://<server>:3001`. Semua isi berbentuk JSON. Belum ada autentikasi, lihat [Keamanan](keamanan.md).

Bila gagal, jawabannya `{ "error": "..." }`. Kesalahan isian (400) biasanya juga membawa `issues` dari Zod. Tipe lengkap setiap jawaban ada di `packages/shared/src/types.ts`, dan aturan isiannya di `packages/shared/src/validation.ts`.

## Kesehatan

| Metode | Alamat | Keterangan |
|---|---|---|
| GET | `/api/health` | Status, jenis database, jumlah OLT dan ONU |

## OLT

| Metode | Alamat | Keterangan |
|---|---|---|
| GET | `/api/olts` | Daftar OLT dan ringkasan ONU |
| POST | `/api/olts` | Tambah OLT, menjawab 201 |
| PATCH | `/api/olts/:id` | Ubah sebagian data OLT |
| DELETE | `/api/olts/:id` | Hapus OLT beserta data ONU-nya |
| POST | `/api/olts/:id/test` | Uji SNMP dan Telnet |
| POST | `/api/olts/:id/sync` | Sync penuh, lalu membaca modem baru dan IP remote lewat Telnet. Menunggu sampai semuanya selesai, bisa 1 sampai 3 menit untuk OLT besar. |
| GET | `/api/olts/pon-status` | Kesehatan port PON. Filter: `oltId`, `brand`, `ponHealth` (`PON_DOWN`, `DEGRADED`, `HEALTHY`) |
| POST | `/api/olts/seed-mock` | Tambah tiga OLT simulator. Jangan dipakai di production. |

`/test` dan `/sync` tetap menjawab 200 bila OLT gagal dihubungi. Periksa nilai `ok`.

```bash
curl -X POST http://localhost:3001/api/olts \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "OLT-CONTOH",
    "brand": "zte",
    "modelProfile": "zte_c3xx",
    "host": "192.0.2.10",
    "syncMode": "hybrid",
    "snmpCommunity": "<community>",
    "telnetUsername": "<username>",
    "telnetPassword": "<password>",
    "pollIntervalSec": 180
  }'
```

## ONU

| Metode | Alamat | Keterangan |
|---|---|---|
| GET | `/api/onus` | Daftar ONU per halaman, beserta jumlah per status |
| GET | `/api/onus/:id` | Satu ONU |
| GET | `/api/onus/:id/history` | Riwayat redaman dan status. `days`: 7, 14, atau 30 |
| POST | `/api/onus/:id/refresh` | Cek Live |
| POST | `/api/onus/:id/restart` | Restart modem |

Filter `/api/onus`:

| Parameter | Nilai |
|---|---|
| `search` | Nama, SN, ID ONU, IP, dan lainnya |
| `oltId`, `brand` | OLT tertentu, atau `zte` / `huawei` |
| `status` | `ONLINE`, `LOS`, `DYING_GASP`, `OFFLINE` |
| `opticalHealth` | `normal`, `warning`, `critical`, `unknown` |
| `sortBy`, `sortDir` | `onuKey` (bawaan), `name`, `status`, `rxPowerDbm`, `updatedAt`, dengan `asc` atau `desc` |
| `page`, `pageSize` | Bawaan 1 dan 50. `pageSize` antara 10 dan 200. |

### Restart modem

Isi `onuKey` harus sama dengan ID ONU yang tersimpan, sebagai konfirmasi bahwa modemnya benar.

```json
{ "onuKey": "1/1/1:1" }
```

| Kode | Arti |
|---|---|
| 200 | Perintah diterima OLT. Modem perlu beberapa menit untuk online. |
| 400 | Isian salah |
| 403 | Permintaan datang dari situs lain |
| 404 | ONU tidak ada |
| 409 | Ditolak sebelum menghubungi OLT, misalnya modem tidak online atau baru saja di-restart |
| 502 | Dibatalkan oleh pengaman, atau gagal di OLT |

Jangan mengulang otomatis setelah 502. Cek dulu riwayat sync, karena perintahnya mungkin sudah terkirim.

## Modem baru

| Metode | Alamat | Keterangan |
|---|---|---|
| GET | `/api/unconfigured-onus` | Hasil pemindaian terakhir |
| POST | `/api/unconfigured-onus/scan` | Pindai sekarang. Isi `{ "oltId": 1 }` untuk satu OLT, atau `{}` untuk semua |

## Lainnya

| Metode | Alamat | Keterangan |
|---|---|---|
| GET | `/api/duplicates` | Data duplikat. Filter: `type` (`serial_number`, `pppoe_username`, `name`), `search`, `crossOltOnly`, `page`, `pageSize` |
| GET | `/api/sync-logs` | Riwayat kegiatan dan command. Filter: `oltId`, `syncType`, `status=failed`, `search`, `limit` (maksimal 200) |

Nilai `syncType`: `full`, `status`, `wan_ip_batch`, `single_onu`, `onu_restart`, `unconfigured_scan`, `connection_test`.
