# Panduan Deploy Passnet NMS (NMS OLT) ke VM Lokal via Dokploy + GitHub

Dokumen ini menjelaskan langkah lengkap mempublikasikan project monorepo **NMS OLT** (Backend Fastify + Frontend React + Driver OLT ZTE/Huawei) ke **VM lokal (Ubuntu/Debian)** menggunakan **Dokploy** yang mengambil source code langsung dari repository GitHub.

---

## Arsitektur Produksi di VM

```text
GitHub (wisnushaputra/NMS-OLT, branch: main)
   |  (webhook auto-deploy / manual deploy)
   v
Dokploy di VM Lokal
   |-- Application: nms-olt-app (Dockerfile multi-stage, port 3001)
   |      |-- Menyajikan Web UI (React dist) + REST API (/api/*) + Scheduler
   |-- Database: PostgreSQL 16 (Service Database internal Dokploy)
   v
Jaringan OLT Lokal (TCP 23 Telnet + UDP 161 SNMPv2c RO ke OLT ZTE & Huawei)
```

---

> **Sebelum dipakai:** aplikasi belum punya login. Pastikan hanya jaringan NOC yang bisa membukanya. Lihat [Keamanan](./keamanan.md).

---

## Prasyarat VM Lokal & Jaringan

1. **Spesifikasi Minimum VM (untuk 18 OLT / 10.000+ ONU):**
   - OS: Ubuntu 22.04 / 24.04 LTS atau Debian 12 (64-bit) dengan Docker aktif.
   - CPU: minimal 2 vCPU (disarankan 4 vCPU).
   - RAM: minimal 4 GB.
   - Storage: minimal 30 GB SSD.
2. **Akses Jaringan ke OLT:**
   - VM harus memiliki route ke IP manajemen semua OLT ZTE & Huawei.
   - Pastikan firewall/ACL mengizinkan VM membuka koneksi keluar ke:
     - **UDP 161** (SNMPv2c Read-Only)
     - **TCP 23** (Telnet akun pribadi operator OLT)
   - Pastikan subnet Docker bridge bawaan (`172.17.0.0/16` atau subnet custom Dokploy `dokploy-network`) **tidak bentrok** dengan subnet IP OLT Anda (`10.x.x.x`).
3. **Dokploy Sudah Terpasang di VM:**
   Jika Dokploy belum terpasang di VM Ubuntu/Debian baru, jalankan sebagai `root` atau `sudo`:
   ```bash
   curl -sSL https://dokploy.com/install.sh | sh
   ```
   Setelah selesai, buka panel Dokploy di `http://<IP_VM_LOKAL>:3000` dan buat akun admin Dokploy.

---

## Langkah 1: Push Source Code ke GitHub

Project ini memakai remote GitHub `https://github.com/wisnushaputra/NMS-OLT.git` pada branch `main`.
Sebelum push, pastikan file rahasia dan database lokal (`.env`, `data/`, `node_modules/`, `dist/`) **tidak** ikut ter-commit (sudah diatur di `.gitignore`).

Jalankan di komputer lokal, di folder project:

```powershell
git status
```

Pastikan tidak ada file `.env` atau folder `data/` di daftar perubahan, lalu commit dan push ke GitHub:

```powershell
git add .
git commit -m "<ringkasan perubahan>"
git push origin main
```

> Catatan: Repository sudah menyertakan [Dockerfile](../Dockerfile) dan [.dockerignore](../.dockerignore) di root agar Dokploy langsung bisa mem-build seluruh monorepo (`@nms-olt/shared`, `@nms-olt/olt-drivers`, `@nms-olt/api`, `@nms-olt/web`) menjadi satu container ringan.

---

## Langkah 2: Siapkan Database PostgreSQL di Dokploy (Direkomendasikan)

Untuk skala 10.000+ ONU dan akses beberapa staf NOC bersamaan, gunakan **PostgreSQL** native daripada PGlite embedded.

1. Masuk ke dashboard **Dokploy** (`http://<IP_VM_LOKAL>:3000`).
2. Buat **Project** baru, misalnya nama: `passnet-nms`.
3. Di dalam project tersebut, klik **Create Service** -> pilih **Database** -> pilih **PostgreSQL**.
4. Isi konfigurasi database:
   - **Name:** `nms-olt-db`
   - **Database Name:** `nms_olt`
   - **Username:** `nms`
   - **Password:** buat password kuat (simpan baik-baik)
   - **Docker Image:** `postgres:16-alpine`
5. Klik **Create**, lalu klik **Deploy** agar database berjalan.
6. Buka tab **Environment / Connection** pada service `nms-olt-db`, lalu salin **Internal Connection URL** (biasanya berformat):
   ```text
   postgresql://nms:<PASSWORD_ANDA>@<NAMA_SERVICE_DB_INTERNAL>:5432/nms_olt
   ```
   > Penting: Gunakan **Internal Connection URL** (antar-container di jaringan Dokploy), bukan host `127.0.0.1`.

*(Alternatif bila ingin tetap tanpa PostgreSQL terpisah: kosongkan `DATABASE_URL` dan pasang Volume Mount ke `/app/data` di container aplikasi agar PGlite tersimpan permanen. Namun untuk 10.000+ ONU, PostgreSQL sangat disarankan.)*

---

## Langkah 3: Hubungkan GitHub & Buat Application di Dokploy

1. **Pilih metode sumber repository di Dokploy:**
   - **Cara A (Provider `Git` - paling cepat untuk VM lokal):**
     - Di `nms-olt-app` -> tab **General** -> **Provider**, pilih tab **Git**.
     - **Repository URL:** `https://github.com/wisnushaputra/NMS-OLT.git` (bila repo *Private*, gunakan `https://<GITHUB_PAT>@github.com/wisnushaputra/NMS-OLT.git`).
     - **Branch:** `main`
     - **Build Path:** `/`
   - **Cara B (Provider `GitHub` App):**
     - Di sidebar Dokploy, buka **Settings** -> **Git** -> **GitHub** dan install GitHub App Dokploy (pastikan di `https://github.com/settings/installations` akses repository `wisnushaputra/NMS-OLT` dicentang).
     - Pilih **Repository:** `wisnushaputra/NMS-OLT`, **Branch:** `main`.
2. Kembali ke project `passnet-nms`, klik **Create Service** -> pilih **Application**, beri nama `nms-olt-app`.
3. Pada tab **General** bagian **Build Type**, pilih **Dockerfile**:
   - **Dockerfile Path:** `./Dockerfile`
   - **Docker Context Path:** `.`
   - **Docker Build Stage:** *(kosongkan)*
   - **Watch Paths:** *(kosongkan)*
4. Klik **Save**.

---

## Langkah 4: Atur Environment Variables

Sebelum menekan Deploy, buat dulu secret acak 64 karakter hex untuk `APP_SECRET` (dipakai untuk enkripsi AES-256-GCM username & password Telnet/SNMP OLT di database). Jalankan di terminal Linux/VM atau PowerShell:

- Di VM Linux:
  ```bash
  openssl rand -hex 32
  ```
- Di Windows PowerShell:
  ```powershell
  -join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })
  ```

Buka tab **Environment** di `nms-olt-app` pada Dokploy, lalu masukkan variabel berikut:

```env
PORT=3001
HOST=0.0.0.0
NODE_ENV=production
DATABASE_URL=postgresql://nms:<PASSWORD_ANDA>@<NAMA_SERVICE_DB_INTERNAL>:5432/nms_olt
APP_SECRET=<HASIL_64_KARAKTER_HEX_ACAK>
DISABLE_SCHEDULER=false
SYNC_CONCURRENCY=4
FULL_SYNC_INTERVAL_SEC=900
DB_POOL_MAX=20
```

> **PERINGATAN KRUSIAL:** Jangan pernah mengganti nilai `APP_SECRET` setelah OLT didaftarkan di web! Jika `APP_SECRET` berubah, kredensial Telnet/SNMP OLT yang tersimpan di database tidak bisa didekripsi dan harus diinput ulang satu per satu.

*(Catatan opsional: jika memilih memakai PGlite tanpa service PostgreSQL, hapus baris `DATABASE_URL`, lalu buka tab **Advanced -> Volumes** di `nms-olt-app` dan tambahkan Mount Type **Volume Mount**: Volume Name `nms-olt-pgdata`, Mount Path `/app/data`.)*

---

## Langkah 5: Atur Akses Port / Domain Lokal

Ada dua cara mengakses dashboard NMS dari jaringan kantor/NOC:

### Opsi 1: Akses via Domain Internal / Reverse Proxy Traefik Dokploy (Direkomendasikan)
1. Buka tab **Domains** pada `nms-olt-app`.
2. Klik **Add Domain**:
   - **Host:** isi domain lokal Anda (mis. `nms.kantor.local` / DNS lokal MikroTik) atau domain wildcard seperti `nms.<IP_VM_ANDA>.nip.io` (contoh: `nms.192.168.10.50.nip.io`).
   - **Container Port:** `3001`
   - **HTTPS:** `Off` (jika memakai DNS internal/HTTP LAN) atau `On` / Custom Cert jika memakai domain publik valid.
3. Simpan, dan setelah deploy selesai dashboard bisa dibuka lewat domain tersebut tanpa mengetik `:3001`.

### Opsi 2: Akses Langsung via IP VM + Port `3001`
1. Buka tab **Advanced -> Ports** pada `nms-olt-app`.
2. Tambahkan port mapping:
   - **Published Port:** `3001`
   - **Target Port:** `3001`
   - **Protocol:** `TCP`
3. Buka firewall VM jika memakai `ufw`:
   ```bash
   sudo ufw allow 3001/tcp
   ```
4. Nantinya dashboard dapat dibuka di `http://<IP_VM_LOKAL>:3001`.

---

## Langkah 6: Deploy & Verifikasi

1. Klik tombol **Deploy** pada `nms-olt-app` di Dokploy.
2. Pantau tab **Deployments / Logs**:
   - Tahap `builder` akan menjalankan `npm ci` dan `npm run build` di keempat workspace.
   - Tahap `runner` akan menyalin hasil compile `dist/`, menyiapkan schema tabel + index database otomatis saat startup (`ensureSchema`), dan mencetak:
     ```text
     NMS OLT API listening on http://0.0.0.0:3001 (db: postgres)
     ```
3. Cek endpoint kesehatan API dari VM:
   ```bash
   curl http://127.0.0.1:3001/api/health
   ```
   Pastikan output JSON menunjukkan `"ok":true` dan `"dbDriver":"postgres"`.
4. **Uji konektivitas ke OLT dari dalam container:**
   Dari terminal VM, cek apakah container bisa menjangkau IP OLT:
   ```bash
   docker ps --format "table {{.Names}}\t{{.Status}}"
   docker exec -it <NAMA_CONTAINER_NMS_OLT> sh -c "nc -zv -w 3 <IP_OLT_ZTE> 23"
   ```
   Jika `open` / berhasil tersambung, berarti jaringan container ke OLT sudah lancar.
5. Buka URL dashboard di browser -> masuk ke menu **Daftar OLT** -> tambahkan unit OLT ZTE & Huawei -> klik **Uji Koneksi** -> lalu **Sync Sekarang**.

---

## Langkah 7: Aktifkan Auto-Deploy Menggunakan Provider Git

Pada Dokploy, **Provider `Git`** memicu auto-deploy melalui **Webhook URL**. Pilih cara sesuai kondisi jaringan VM Anda:

### Kondisi 1: Dokploy Punya Domain / URL Publik (atau Cloudflare Tunnel)
Jika panel Dokploy bisa diakses dari internet:

1. Di `nms-olt-app` pada Dokploy -> buka tab **General** (atau **Deployments**), aktifkan **Auto Deploy**, lalu salin **Webhook URL** (contoh: `https://dokploy.domainanda.com/api/deploy/<TOKEN>`).
2. Buka GitHub repository `https://github.com/wisnushaputra/NMS-OLT` -> **Settings** -> **Webhooks** -> **Add webhook**:
   - **Payload URL:** tempel Webhook URL dari Dokploy.
   - **Content type:** `application/json`.
   - **Which events would you like to trigger this webhook?:** pilih **Just the push event**.
   - Centang **Active** -> klik **Add webhook**.
3. Setiap kali Anda menjalankan `git push origin main`, GitHub otomatis mengirim webhook dan Dokploy langsung men-deploy versi terbaru.

### Kondisi 2: VM Hanya Menggunakan IP Lokal LAN (Tidak Dibuka ke Internet)
GitHub tidak dapat menembak webhook ke IP privat (`192.168.x.x` / `10.x.x.x`). Agar VM tetap aman tanpa membuka port ke internet, gunakan **cron polling** di VM yang memantau commit baru di GitHub lalu memanggil webhook Dokploy secara lokal:

1. Di `nms-olt-app` pada Dokploy -> aktifkan **Auto Deploy** lalu salin **Webhook URL** lokalnya (mis. `http://127.0.0.1:3000/api/deploy/<TOKEN>`).
2. Buat skrip `/usr/local/bin/nms-auto-deploy.sh` di VM Linux:
   ```bash
   sudo tee /usr/local/bin/nms-auto-deploy.sh > /dev/null <<'EOF'
   #!/usr/bin/env bash
   set -euo pipefail

   REPO_URL="https://github.com/wisnushaputra/NMS-OLT.git"
   BRANCH="main"
   WEBHOOK_URL="http://127.0.0.1:3000/api/deploy/<GANTI_TOKEN_DOKPLOY>"
   STATE_FILE="/var/tmp/nms-olt-last-sha"

   # Jika repo private, gunakan:
   # REPO_URL="https://<GITHUB_PAT>@github.com/wisnushaputra/NMS-OLT.git"

   LATEST_SHA=$(git ls-remote "$REPO_URL" "refs/heads/$BRANCH" | awk '{print $1}')
   [ -z "$LATEST_SHA" ] && exit 0

   LAST_SHA=""
   [ -f "$STATE_FILE" ] && LAST_SHA=$(cat "$STATE_FILE")

   if [ "$LATEST_SHA" != "$LAST_SHA" ]; then
     echo "$LATEST_SHA" > "$STATE_FILE"
     curl -fsS -X POST "$WEBHOOK_URL" > /dev/null
     logger -t nms-auto-deploy "Triggered Dokploy deploy for commit $LATEST_SHA"
   fi
   EOF

   sudo chmod +x /usr/local/bin/nms-auto-deploy.sh
   ```
3. Uji jalankan manual sekali untuk memastikan webhook terpicu:
   ```bash
   /usr/local/bin/nms-auto-deploy.sh
   ```
4. Jadwalkan otomatis tiap 2 menit lewat `crontab -e`:
   ```cron
   */2 * * * * /usr/local/bin/nms-auto-deploy.sh
   ```
   Setiap kali ada `git push origin main` baru, maksimal 2 menit kemudian Dokploy otomatis rebuild dan deploy aplikasi.

---

## Backup & Pemecahan Masalah Umum

### 1. Jadwalkan Backup Database
Di Dokploy pada service `nms-olt-db` -> buka tab **Backups** -> tambahkan jadwal backup otomatis harian (misalnya `0 2 * * *` jam 02:00 pagi) ke storage VM atau S3/MinIO lokal.

### 2. Container Tidak Bisa Telnet/SNMP ke OLT
- Cek apakah IP container bentrok dengan IP OLT: jalankan `ip route` di VM dan `docker network inspect dokploy-network`.
- Pastikan tidak ada firewall di VM (`ufw` / `iptables`) atau ACL di switch/OLT yang memblokir IP VM baru.
- Ingat: akses OLT hanya membutuhkan koneksi **keluar** dari container menuju OLT pada **TCP 23** (Telnet) dan **UDP 161** (SNMP).

### 3. Data OLT dari Laptop Tidak Muncul di VM
Database PGlite di laptop tersimpan lokal di `apps/api/data/pgdata` dan sengaja tidak di-push ke GitHub demi keamanan kredensial. Setelah aplikasi live di VM PostgreSQL, cukup daftarkan kembali OLT di menu **Daftar OLT** (otomatis terenkripsi dengan `APP_SECRET` baru milik VM) dan klik **Sync Sekarang** untuk menarik ulang seluruh ONU langsung dari OLT.

### 4. Tuning Kinerja 18 OLT / 10.000+ ONU
- Default `SYNC_CONCURRENCY=4` mem-poll 4 OLT secara paralel tiap siklus scheduler agar CPU/network VM tidak melonjak sekaligus. Jika VM memakai 4+ vCPU dan jaringan lokal cepat, angka ini bisa dinaikkan ke `6` di tab **Environment**.
- **Restart modem** adalah satu-satunya perintah tulis yang dikirim aplikasi ke OLT (`pon-onu-mng` + `reboot` di ZTE, `ont reset` di Huawei). Akun Telnet perlu hak untuk perintah itu. Selama aplikasi belum punya login, batasi akses jaringannya karena siapa pun yang bisa membuka halaman bisa me-restart modem.
- **Riwayat sync** (Daftar OLT) mencatat setiap command Telnet dan SNMP yang dikirim aplikasi ke OLT, tanpa username dan password, selama 30 hari.
- Pada mode Hybrid/SNMP, **Interval Sync** tiap OLT hanya membaca status ONU (disarankan `180` detik). Nama, SN, dan redaman dibaca lewat sync penuh tiap `FULL_SYNC_INTERVAL_SEC` (default `900` detik).
- Jika ada OLT yang SNMP-nya aktif (seperti ZTE dengan community RO), gunakan `Sync Mode: Hybrid (SNMP + Telnet)` agar polling status & redaman cepat via SNMP dan Telnet hanya dipakai saat tombol Cek Live, Sync, Pindai sekarang, Uji koneksi, atau Restart ditekan.
