# Panduan pengguna

Aplikasi punya lima menu: **Data ONU**, **Status PON**, **Modem Baru**, **Duplikat**, dan **Daftar OLT**. Di HP, menu ada di bagian bawah layar. Angka di samping menu menandai hal yang perlu ditangani, yaitu port PON mati dan modem yang belum dikonfigurasi.

## Arti status dan redaman

| Status | Arti | Dugaan umum |
|---|---|---|
| Online | Modem terhubung | |
| LOS | OLT tidak menerima cahaya dari modem | Kabel fiber putus atau konektor lepas |
| DyingGasp | Modem mengirim sinyal terakhir sebelum mati | Listrik padam atau adaptor dicabut |
| Offline | Tidak terhubung tanpa sebab yang jelas | Perlu dicek |

| Redaman (Rx modem) | Tanda |
|---|---|
| Di atas -25 sampai -8 dBm | Normal |
| Di atas -28 sampai -25 dBm, atau lebih kuat dari -8 dBm | Lemah / perlu perhatian |
| -28 dBm atau lebih rendah | Kritis |

Redaman dan IP modem yang tidak online dikosongkan, karena sebagian OLT masih melaporkan nilai lama.

## Data ONU

![Data ONU](images/data-onu.png)

Ketik nama, SN, ID ONU, atau IP di kotak pencarian, lalu saring dengan tab status. Klik satu baris untuk membuka detailnya.

![Detail ONU](images/detail-onu.png)

- **Cek Live** membaca modem itu langsung dari OLT. Hasilnya bisa menunggu beberapa detik bila OLT sedang mengerjakan tugas lain.
- **Buka web modem** membuka halaman modem lewat IP remote. Komputer harus punya akses jaringan ke IP itu.
- **Salin ringkasan** menyalin data pelanggan untuk ditempel di chat atau tiket.
- **Riwayat redaman dan gangguan** menampilkan grafik dan daftar putus. Kesimpulannya:
  - **Stabil**: tidak ada pola gangguan.
  - **Redaman Melemah**: redaman turun 2 dB atau lebih dalam rentang yang dipilih.
  - **Sering Putus (Flapping)**: putus minimal 3 kali dalam 7 hari, 4 kali dalam 14 hari, atau 5 kali dalam 30 hari.

### Restart modem

![Konfirmasi restart](images/restart-modem.png)

1. Tekan **Restart** di tabel, atau **Restart modem** di panel detail.
2. Cocokkan nama, ID ONU, dan SN, lalu tekan **Restart modem**.
3. Tunggu beberapa menit, lalu tekan **Cek Live** untuk memastikan modem kembali online.

Internet pelanggan terputus selama modem menyala ulang. OLT dan pelanggan lain tidak ikut di-restart.

Tombol tidak aktif bila modem sedang tidak online atau OLT memakai mode SNMP saja. Modem yang sama baru bisa di-restart lagi setelah 3 menit.

## Status PON

![Status PON](images/status-pon.png)

| Kondisi | Arti |
|---|---|
| Mati | Tidak ada satu pun modem yang online di port itu |
| Gangguan | Separuh modem atau lebih tidak online, atau ada minimal 3 LOS, atau minimal 3 redaman kritis |
| Normal | Selain di atas |

Bila satu port mati dan mayoritas LOS, dugaan utamanya fiber putus atau SFP rusak. Bila mayoritas DyingGasp, dugaan utamanya listrik di area itu padam.

Tekan **Topologi** untuk melihat susunan OLT, slot, dan port sebagai diagram.

![Topologi](images/topologi.png)

## Modem Baru

![Modem Baru](images/modem-baru.png)

Daftar modem yang terpasang di port PON tetapi belum didaftarkan di OLT, lengkap dengan OLT dan port tempatnya terdeteksi. Kolom **Sudah terdaftar di** terisi bila SN yang sama masih terdaftar di tempat lain, biasanya karena modem dipindah.

Daftar **tidak** diperbarui otomatis. Tekan **Pindai sekarang** setelah teknisi memasang modem, atau **Sync** pada OLT-nya. Konfigurasi modemnya tetap dilakukan di OLT, bukan dari aplikasi ini.

## Duplikat

![Duplikat](images/duplikat.png)

- **SN modem** yang sama biasanya sisa data modem yang dipindah.
- **Username PPPoE** yang sama bisa membuat pelanggan saling memutus.
- **Nama** yang sama bisa jadi memang pelanggan berbeda.

## Daftar OLT

![Daftar OLT](images/daftar-olt.png)

### Menambah OLT

![Tambah OLT](images/tambah-olt.png)

1. Tekan **Tambah OLT**, isi nama, IP, merek, dan seri.
2. Isi akun Telnet dan SNMP community. Hak yang diperlukan ada di [Perangkat OLT](perangkat-olt.md).
3. Simpan, lalu tekan **Uji koneksi**.
4. Bila berhasil, tekan **Sync**.

Pengaturan bawaan sudah cocok untuk kebanyakan OLT. **Pengaturan lanjutan** berisi cara mengambil data, port, jeda cek status, dan perintah pembaca IP remote. Untuk menghapus OLT, buka **Edit**. Semua data ONU dan riwayatnya ikut terhapus dari aplikasi, sedangkan konfigurasi di OLT tidak berubah.

### Riwayat sync

![Riwayat sync](images/riwayat-sync.png)

Setiap kegiatan aplikasi di OLT tercatat dengan keterangan dan daftar command yang dikirim. Klik **"... command ke OLT"** untuk membukanya. OLT simulator tidak punya daftar command. Contoh Cek Live di ZTE:

```text
(login Telnet, username dan password tidak dicatat)
OLT-CONTOH# terminal length 0
OLT-CONTOH# show gpon onu detail-info gpon-onu_1/1/1:1
OLT-CONTOH# show pon power onu-rx gpon-onu_1/1/1:1
OLT-CONTOH# show gpon remote-onu wan-ip gpon-onu_1/1/1:1
OLT-CONTOH# quit
```

Untuk melacak command yang dicurigai, ketik misalnya `reboot` atau ID ONU di kotak pencarian. Yang tercatat hanya command dari aplikasi ini. Command yang diketik orang langsung di OLT harus dilihat di log OLT. Catatan disimpan 30 hari.
