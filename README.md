# Cek Saham

Aplikasi React dan Vite untuk melihat level Buy dan Sell Trigger, OHLCV, serta cek volume dan harga pantauan. Netlify Function mengambil data dari Yahoo Finance.

Dashboard merangkum Pantauan, Trade Setup aktif, dan pencarian terakhir. Tombol **Cari saham** di menu utama membuka panel pilihan bursa dan ticker.

## Jalankan lokal

Gunakan Node.js 22.13 atau lebih baru.

```sh
npm install
cp .env.example .env.local
npx netlify-cli dev
```

Buka [localhost:8888](http://localhost:8888). Jika Netlify CLI sudah terpasang global, jalankan `netlify dev`. Tambahkan `--offline` untuk simulasi lokal tanpa koneksi ke akun Netlify. Fungsi tetap membutuhkan internet untuk mengambil data Yahoo Finance.

## Firebase dan akun pengguna

Login menggunakan Firebase Authentication dengan email dan password. Pendaftaran, reset password, pemulihan sesi login, dan keluar akun tersedia di aplikasi.

1. Isi `.env.local` dengan konfigurasi Web App dari **Project settings → Your apps** untuk proyek `seticker`. Variabel yang diperlukan tersedia di `.env.example`. Mulai ulang Vite setelah mengubah konfigurasi.
2. Aktifkan **Authentication → Sign-in method → Email/Password** di Firebase Console.
3. Gunakan database Cloud Firestore `(default)`. Publikasikan isi `firestore.rules` lewat tab **Firestore → Rules**, atau jalankan perintah di bawah setelah login Firebase CLI.

```sh
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules --project seticker
```

Dokumen `users/{uid}` menyimpan `watchlist`, `history`, dan waktu pembaruan `updatedAt`. Aturan membatasi akses dokumen ke akun dengan UID yang sama. Password dikelola Firebase Authentication. Konfigurasi Web App merupakan konfigurasi publik yang disertakan dalam bundle frontend. Hak akses data ditegakkan oleh Firestore Rules. [Dokumentasi Firebase](https://firebase.google.com/docs/firestore/security/rules-conditions)

Wallet jurnal mencatat saldo USD dan mutasinya pada akun. Saat membuka posisi, nilai posisi awal dipindahkan dari saldo tersedia ke dana di posisi. Pada FUTURES, dana awal menjadi margin. Nilai posisi untuk menghitung PnL adalah margin × leverage, dan PnL persen dihitung terhadap margin awal. Penutupan menambahkan dana awal dan PnL terealisasi ke saldo tersedia. Pembatalan posisi mengembalikan dana awal. Publikasikan versi terbaru `firestore.rules` sebelum merilis frontend yang memakai field `wallet` atau leverage di Trade Setup.

Watchlist dan lima pencarian terakhir disinkronkan antarperangkat melalui listener Firestore. Pembaruan menggunakan transaksi agar perubahan bersamaan tetap tergabung. Penyimpanan membutuhkan koneksi internet. Aplikasi menampilkan kegagalan baca atau simpan dan mengembalikan input harga jika penyimpanan ditolak.

Jika browser memiliki data dari versi sebelumnya, tombol **Impor ke akun** memindahkan watchlist dan riwayat lokal ke akun yang sedang masuk. Impor mempertahankan harga pantauan yang sudah tersimpan di akun dan bisa diulang dengan aman. Data lokal lama dibersihkan setelah transaksi berhasil.

### Gambar di Jurnal dan Pantauan

Setiap posisi bisa memiliki satu screenshot dalam format PNG, JPG, atau WebP hingga 4 MB. Netlify Blobs menyimpan file dan Firestore menyimpan penanda lampiran pada posisi. Netlify Function memverifikasi token login Firebase dan memakai UID dari hasil verifikasi untuk membaca, menulis, atau menghapus file pemilik.

Setiap ticker di Pantauan bisa memiliki catatan dan satu gambar dengan format serta batas ukuran yang sama. Firestore menyimpan catatan dan referensi gambar pada entri pantauan.

Sebelum upload dari Jurnal atau Pantauan, browser mengompresi PNG dan JPG ke WebP. Jika sisi terpanjang melebihi 2.048 piksel, browser mengecilkan gambar sesuai proporsinya. File WebP diunggah langsung.

Untuk mengaktifkan unggahan di Netlify, sediakan `VITE_FIREBASE_API_KEY` dan `VITE_FIREBASE_PROJECT_ID` pada scope **Builds** dan **Functions**. Netlify menyediakan akses Blobs untuk Function pada situs tersebut.

### Trade Setup / Pending Order Jurnal

Simpan setup dengan market, ticker, tanggal, arah, timeframe, alasan masuk, nilai posisi, serta Limit Price, SL, dan TP. Jurnal menentukan arah pemicu dari kuotasi saat penyimpanan. Setup yang lebih tinggi menunggu harga mencapai atau melampaui limit, sedangkan setup yang lebih rendah menunggu harga turun ke limit atau lebih rendah.

Scheduled Function `journal-setup-monitor` berjalan setiap menit pada deploy produksi, termasuk saat pengguna menutup Jurnal. Pemantau membaca kuotasi terbaru dari Yahoo Finance dan memeriksa hingga 16 setup per putaran secara bergiliran. Sentuhan harga singkat di antara kuotasi yang terbaca bisa terlewat. Harga masuk mengikuti kuotasi pemicu, sedangkan SL dan TP mengikuti level yang disimpan. Jika saldo kurang saat harga memenuhi pemicu, setup menunggu hingga saldo dan kuotasi sama-sama memenuhi syarat. Pembukaan posisi dan mutasi wallet memakai satu transaksi Firestore.

Sebelum merilis frontend, publikasikan `firestore.rules` untuk koleksi `journalSetups`. Gunakan service account dari proyek Firebase yang sama dengan peran **Cloud Datastore User**. Simpan JSON kredensialnya pada variabel rahasia `JOURNAL_FIRESTORE_CREDENTIALS` di Netlify dengan scope **Functions** untuk produksi. `VITE_FIREBASE_PROJECT_ID` pada scope yang sama menentukan proyek tujuan pemantau.

Untuk menguji pemantauan lokal, jalankan Firebase Emulator Suite dengan proyek `demo-seticker`. Set `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080` saat menjalankan `netlify dev --offline`, lalu panggil `/.netlify/functions/journal-setup-monitor` di Netlify Dev untuk satu kali pemeriksaan.

## Pengujian Firebase lokal

Gunakan Java 21 atau lebih baru dan Firebase Emulator Suite.

```sh
npx firebase-tools emulators:exec --only auth,firestore --project demo-seticker "node --test"
```

Pengujian mencakup isolasi akun, penolakan akses tamu, validasi dokumen dan lampiran, perubahan serentak, impor data lama, dan login ulang. Untuk mencoba unggahan secara lokal, jalankan emulator dengan `emulators:start --only auth,firestore --project demo-seticker`, lalu tambahkan `VITE_FIREBASE_USE_EMULATORS=true` ke `.env.local` dan jalankan `netlify dev --offline`. Mode ini memakai proyek `demo-seticker` dan penyimpanan Blobs lokal.

## Build dan deploy

### WhatsApp Scanner Myoui

Pengguna yang sudah masuk membuka **Profil > Pengaturan**, membuat kode `ST-…`, lalu mengirim kodenya ke nomor Myoui. Kode berlaku 10 menit. Setelah terhubung, pengguna bisa mengaktifkan ringkasan harian dan peringatan stop-loss secara terpisah. Balas `STOP` untuk menghentikan ringkasan atau `STOP SL` untuk menghentikan peringatan stop-loss.

Timer `myoui-scanner-daily.timer` memulai lima mode Scanner untuk semua bursa saham pada 07.30 WIB. Scan matematis juga menyimpan data Stage 2 untuk Myoui. Kenari menggunakan `KENARI_API_KEY` milik SETicker dan model `kenari-free`, dengan opsi `KENARI_MODEL` atau `KENARI_FALLBACK_MODEL`.

Myoui tersedia di Pengaturan dan WhatsApp. Kedua kanal memakai analisis yang sama untuk Dashboard, detail saham, Pantauan, Scanner, Trade Setup, Wallet, posisi aktif, dan riwayat trading. Konteks percakapan berlaku per akun dan sesi sampai pukul 00.00 WIB. Kirim `/reset` di web atau WhatsApp untuk memulai sesi aktif dengan konteks kosong. Tombol **Percakapan baru** di web menjalankan reset yang sama. Nilai portofolio Jurnal memakai mata uang pencatatan USD. Hasil Scanner kripto dan periode nonharian tersedia bagi Myoui setelah pemindaian terkait selesai dan tersimpan.

Pemantau Jurnal memeriksa stop-loss dari kuotasi Yahoo Finance setiap menit untuk pelanggan yang mengaktifkannya. Saat kuotasi memenuhi level SL posisi terbuka, konektor mengirim satu pemberitahuan untuk posisi dan level tersebut. Status indikator Stage 2 membedakan lolos, gagal, dan data belum tersedia. Sesi WhatsApp, titik lanjut job, dan catatan pengiriman berada di `/var/lib/myoui-scanner`.

Untuk deploy, tempatkan `whatsapp-service/` dan `src/scannerDaily.js` di `/opt/myoui/app`, pasang dependensi Node dari lockfile, dan salin unit dari `whatsapp-service/deploy/` ke systemd. Simpan `SCANNER_WA_CONNECTOR_KEY` acak 32 byte dalam format hex di `/etc/myoui/scanner.env` dengan izin `0600`. Isi `SCANNER_WA_CONNECTOR_DIGEST` di Netlify dengan SHA-256 dari string hex tersebut. Netlify Functions memakai kredensial Firestore yang sudah digunakan pemantau Jurnal.

Untuk menautkan sesi lewat QR, jalankan perintah berikut dari SSH interaktif setelah layanan dihentikan, lalu jalankan lagi `myoui-scanner.service` setelah WhatsApp terhubung.

```sh
sudo -u myoui-scanner -H env SCANNER_WA_STATE_DIR=/var/lib/myoui-scanner /opt/myoui/node/bin/node /opt/myoui/app/whatsapp-service/src/index.js --pair
```

### Frontend

```sh
npm run build
```

Buat repo kosong di GitHub, ganti URL berikut dengan URL repo tersebut, lalu jalankan dari folder proyek.

```sh
git remote add origin https://github.com/akun-kamu/cek-saham.git
git push -u origin main
```

Impor repo GitHub di Netlify, pilih branch `main`, lalu jalankan deploy. Netlify membaca perintah build, direktori `dist`, dan direktori Functions dari `netlify.toml`. Isi variabel login `VITE_FIREBASE_*` dari `.env.example` pada environment Netlify sebelum build. Tambahkan domain aplikasi di **Authentication → Settings → Authorized domains**. Konfigurasi Vite dimasukkan saat build, sehingga perubahan variabel memerlukan deploy ulang.

### Dukungan USDC

Isi `VITE_SUPPORT_WALLET_ADDRESS` dengan alamat publik penerima USDC di jaringan Base. Saat alamat valid, tombol **Dukung Dev** tampil di sebelah pilihan bahasa di header ruang kerja. QR dan tombol salin memakai alamat yang sama. Gunakan `.env.local` untuk pengembangan lokal atau scope **Builds** di Netlify untuk menayangkan tombol ke pengguna.

## Cara kerja

- Pilih **AS** untuk ticker seperti `NVDA`, `MSFT`, dan `AAPL`. Pilih **Indonesia** untuk `BBCA` atau **Jepang** untuk `7203`. Mode **Otomatis** mengarahkan kode 3–4 digit ke Tokyo dan kode 2–5 huruf ke Indonesia, dengan `AAPL` sebagai pengecualian. Ticker yang sudah bersufiks dikirim langsung.
- Pilih bursa untuk ticker Hong Kong (`.HK`), Korea Selatan (KOSPI `.KS` atau KOSDAQ `.KQ`), dan China (Shanghai `.SS` atau Shenzhen `.SZ`). Kode numerik dilengkapi nol di depan jika diperlukan. Contoh `700` menjadi `0700.HK` di Hong Kong.
- Kartu menampilkan OHLCV dari sesi terakhir yang sudah tutup dalam data Yahoo Finance. Bar hari ini dipakai setelah jadwal tutup terlewati dan waktu kuotasi Yahoo sudah mencapai penutupan. Tanggal sesi mengikuti zona waktu bursa.
- Lima pencarian sukses terakhir tersimpan di akun dan bisa dijalankan ulang dari tombol riwayat.

## Rumus Buy Trigger

Kartu menempatkan Long di kiri dan Short di kanan. Badge Long memakai level Buy Trigger ≥ Close acuan, sedangkan Short memakai level Sell Trigger ≤ Close acuan. OHLCV, rata-rata volume 50 sesi, dan Close 2 sesi lalu tampil di bawahnya. Close 2 sesi lalu adalah harga tutup satu sesi sebelum acuan, dihitung relatif terhadap sesi berikutnya.

- **True Range** = MAX(High acuan − Low acuan, |High acuan − Close sebelumnya|, |Low acuan − Close sebelumnya|).
- **Level Buy Trigger sesi berikutnya** = Close acuan + 0,4 × True Range.
- **Ambang volume** = 1,4 × rata-rata volume 50 sesi yang mendahului kedua sesi yang dicek. Ambang minimum dibulatkan ke atas ke satuan lembar. Volume sesi acuan dan volume sesi sebelumnya masing-masing memenuhi syarat jika mencapai ambang itu.
- **Level Sell Trigger sesi berikutnya** = Close acuan − 0,4 × True Range.

Rumus memakai nilai asli Yahoo Finance. Pembulatan harga mengikuti format mata uang saat hasil ditampilkan.

## Cek volume dan harga pantauan

- **N dan M** masing-masing YES jika volume sesi acuan atau sesi sebelumnya mencapai ambang. Kedua sesi dicek secara terpisah.
- **A** YES jika Close yang ditampilkan lebih tinggi dari harga pantauan yang diisi pengguna. Isi angka tanpa pemisah ribuan dalam mata uang ticker.

Grafik candlestick menampilkan OHLC dari hingga 20 sesi perdagangan yang sudah tutup sampai tanggal acuan.
