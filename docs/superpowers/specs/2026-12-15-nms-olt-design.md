# Desain Sistem: NMS OLT (ZTE & Huawei, Read-Only)

**Tanggal:** 2026-12-15
**Status:** Disetujui user (Tech Stack: Opsi 1 TypeScript Modular + PostgreSQL)

## 1. Tujuan & Ruang Lingkup
Membangun web aplikasi **NMS OLT (read-only)** terpusat untuk menggantikan pengecekan manual via Telnet, mencakup **~10 unit OLT ZTE** dan **~8 unit OLT Huawei** (**100% GPON**, total **10.000+ ONU**), diakses lewat jaringan lokal dengan kredensial OLT yang diinput lewat halaman manajemen OLT di web.

### Data Wajib per ONU
1. **OLT** (nama OLT & brand ZTE/Huawei)
2. **ID ONU** (`1/1/1:16` di ZTE, `0/1/1:3` di Huawei)
3. **Nama** *(pada Huawei yang hanya punya `Description`, otomatis diisi dari `Description`)*
4. **Deskripsi**
5. **SN Modem** (format vendor seperti `HWTC-B7998DB4` / `ZTEG...` dan raw hex `48575443B7998DB4`)
6. **Redaman** (ONT Rx Power dBm dengan indikator warna Normal/Warning/Kritis; plus OLT Rx & ONT Tx di panel detail bila tersedia)
7. **IP Remote ONU**:
   - **ZTE:** field `Current IP` dari `show gpon remote-onu wan-ip gpon-onu_{f}/{s}/{p}:{onu}` (memprioritaskan WAN berstatus `connected`; field `Password:` **diabaikan dan tidak pernah disimpan**).
   - **Huawei:** field `ONT IP 0 address/mask` (mis. `10.253.6.101/32` -> `10.253.6.101`) dari `display ont info {f} {s} {p} {id}`.
8. **Status ONU:** dinormalisasi menjadi `ONLINE`, `LOS`, `DYING_GASP`, `OFFLINE` (plus `raw_status` & `last_down_cause`).

### Non-Goals & Anti-Goals
- **Non-Goals (v1):** Tidak ada aksi write/provisioning/reboot ke OLT (100% read-only), tidak ada integrasi Mikrotik/RADIUS/ACS/billing, tidak ada notifikasi Telegram/WA atau grafik histori time-series, dan tanpa halaman login di v1 (internal LAN NOC).
- **Anti-Goals:** Tidak boleh membuka >1 sesi Telnet bersamaan ke satu OLT (menjaga slot VTY), tidak boleh melakukan live Telnet massal saat dashboard dibuka, tidak boleh memakai SNMP `rw` atau menyimpan kredensial plaintext.

## 2. Arsitektur & Tech Stack
- **Monorepo TypeScript (npm workspaces):** `packages/shared`, `packages/olt-drivers`, `apps/api`, `apps/web`.
- **Backend (`apps/api`):** Fastify + TypeScript + Zod + Drizzle ORM (`drizzle-orm/pg-core`).
  - **PostgreSQL Dual-Mode:** Terhubung ke PostgreSQL server (`pg`) bila `DATABASE_URL` diisi `postgres://...`, dan otomatis memakai embedded PostgreSQL (`@electric-sql/pglite`) di `./data/pgdata` saat `DATABASE_URL` kosong agar langsung jalan lokal tanpa setup DB eksternal.
- **OLT Drivers (`packages/olt-drivers`):**
  - `ZteDriver`: SNMPv2c RO (`zte_c6xx` OID `.1082`, `zte_c3xx` OID `.1012`) + Telnet CLI.
  - `HuaweiDriver`: SNMPv2c RO (`huawei_ma5800` / `huawei_ma5600` OID `.2011.6.128`) + Telnet CLI (`display ont info summary`, `display ont info {f} {s} {p} {onu}`, `display ont optical-info`).
  - `MockDriver`: Simulator lokal ZTE & Huawei (diberi label `SIMULATOR`).
- **Sync 3 Tingkat & Antrean Per-OLT (`OltPriorityQueue`):**
  - **Maksimal 1 sesi Telnet aktif per OLT**.
  - **Tier 1:** Fast Inventory & Status Sync terjadwal.
  - **Tier 2 (`LOW` priority):** Background WAN IP enrichment bertahap hanya untuk ONU `ONLINE`.
  - **Tier 3 (`HIGH` priority):** Live Refresh 1 ONU yang langsung memotong antrean `LOW` priority di jeda antar-command.
- **Keamanan:** Enkripsi AES-256-GCM (`APP_SECRET`) untuk seluruh kredensial OLT di DB; API tidak pernah mengembalikan secret; validasi ketat `onuKey` (`^\d{1,2}\/\d{1,2}\/\d{1,2}:\d{1,3}$`) sebelum dikirim ke Telnet.
