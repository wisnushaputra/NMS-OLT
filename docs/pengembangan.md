# Pengembangan

Siapkan project lebih dulu lewat [Instalasi](instalasi.md).

## Perintah

| Perintah | Kegunaan |
|---|---|
| `npm run dev` | API dan web dengan muat ulang otomatis |
| `npm test` | Semua tes |
| `npm run typecheck` | Pemeriksaan tipe |
| `npm run build` | Build semua bagian |

API dan web memakai hasil build dari `packages/`. Setelah mengubah kode di sana, build ulang:

```bash
npm run build -w @nms-olt/shared
npm run build -w @nms-olt/olt-drivers
```

Sebelum push, jalankan `npm run typecheck`, `npm test`, dan `npm run build`. Push ke `main` bisa langsung memicu deploy, tergantung pengaturan Dokploy.

## Letak kode

| Ingin mengubah | Buka |
|---|---|
| Batas redaman, aturan status dan kondisi PON | `packages/shared/src/optical.ts` |
| Pembacaan keluaran OLT, OID | `packages/olt-drivers/src/parsers/` |
| Command ke OLT | `packages/olt-drivers/src/drivers/` |
| Alur sync dan restart | `apps/api/src/services/sync-service.ts` |
| Jadwal | `apps/api/src/services/scheduler.ts` |
| Endpoint | `apps/api/src/routes/` |
| Halaman | `apps/web/src/pages/` |
| Komponen dan gaya bersama | `apps/web/src/components/ui.tsx`, `apps/web/src/styles/index.css` |

Aturan tampilan ada di [DESIGN.md](../DESIGN.md).

## Aturan saat mengubah driver

1. **Jangan mengirim perintah tulis tanpa memeriksa prompt.** `reboot` di mode yang salah me-restart OLT. Ikuti pola `restartOnu`.
2. **Jalankan akses Telnet lewat antrean** (`queue.enqueue`), agar satu OLT hanya melayani satu tugas.
3. **Bungkus dengan `traceCommands` di dalam fungsi antrean**, bukan di luarnya, agar command tercatat pada kegiatan yang benar.
4. **Jangan mengirim kredensial ke `recordCommand`.**
5. **Bila data tidak terbaca, hasilkan error.** Jangan mengembalikan daftar kosong, karena bisa dianggap semua ONU hilang.

## Menambah kolom database

1. Tambahkan `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ...` di `apps/api/src/db/migrate.ts`. Skrip ini dijalankan setiap API menyala, jadi harus aman diulang.
2. Tambahkan kolom yang sama di `apps/api/src/db/schema.ts`.

## Tes

Tes memakai Vitest dan tidak memerlukan OLT. Database memakai PGlite di memori. `packages/olt-drivers/src/__tests__/restart-onu.test.ts` menjalankan server Telnet tiruan, sehingga bisa memastikan `reboot` tidak pernah terkirim di mode yang salah.

Untuk mencoba tampilan tanpa mengganggu database utama, jalankan API kedua dengan simulator:

```bash
npm run build
PORT=3055 HOST=127.0.0.1 DISABLE_SCHEDULER=true PGLITE_DATA_DIR=/tmp/nms-simulator npm start
curl -X POST http://127.0.0.1:3055/api/olts/seed-mock
```

## Memperbarui screenshot

Ambil gambar dari simulator di atas dan simpan di `docs/images/`. **Jangan memakai data asli**, karena berisi nama, IP, dan username pelanggan.
