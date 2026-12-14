# Desain Fitur: Riwayat Redaman & Kejadian Down per ONU (7-30 Hari)

**Tanggal:** 2026-12-15
**Status:** Disetujui user

## 1. Tujuan
Memberikan visibilitas historis (rentang 7, 14, dan 30 hari) pada panel Detail ONU agar tim NOC dapat membedakan gangguan baru, kabel/sambungan yang redamannya melemah bertahap, serta ONU yang sering putus-nyambung (flapping), tanpa membebani database pada skala 10.000+ ONU.

## 2. Aturan Smart Sampling & Event-Driven Transition
1. **Sampling Redaman (`onu_optical_samples`):**
   - Tidak merekam setiap siklus 5 menit secara mentah.
   - Baris baru direkam hanya jika salah satu terpenuhi: (a) sampel pertama ONU, (b) jarak waktu dari sampel terakhir `>= 60 menit`, (c) perubahan `|rx_power_dbm - last_rx| >= 1.5 dBm`, atau (d) berasal dari aksi **Cek Live ke OLT** (`force = true`).
2. **Kejadian Perubahan Status (`onu_status_events`):**
   - Baris baru direkam **hanya saat status berubah** (`previous_status !== new_status`) pada ONU yang sudah terdaftar.
   - Saat transisi terjadi, durasi sejak perubahan sebelumnya (`duration_sec`) dihitung untuk menampilkan berapa lama kondisi down/online berlangsung.
3. **Retensi Otomatis 30 Hari:**
   - Scheduler menjalankan pembersihan otomatis (`pruneOldHistory(30)`) sekali setiap 24 jam untuk menghapus sampel dan kejadian lebih tua dari 30 hari.

## 3. API & Antarmuka
- **Endpoint:** `GET /api/onus/:id/history?days=7|14|30` (default `7`) mengembalikan ringkasan (`minRxDbm`, `maxRxDbm`, `avgRxDbm`, `trendDbm`, `downCount`, diagnosis `STABLE` / `DEGRADING` / `FLAPPING` / `NO_DATA`), array `opticalSamples` urut naik untuk grafik, dan `statusEvents` urut turun untuk timeline.
- **UI di `OnuDetailDrawer`:** tombol rentang `7 Hari` / `14 Hari` / `30 Hari`, badge diagnosis + metrik ringkas, grafik garis SVG dengan garis referensi `-25 dBm` & `-28 dBm` serta inspeksi titik via klik/keyboard, dan timeline kejadian down/up.
