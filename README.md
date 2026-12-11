# Catatan Pergerakan Janin

Web sederhana untuk mencatat pergerakan janin berdasarkan **tanggal dan jam**, dirancang untuk dijalankan secara publik di **Vercel** dengan **GitHub** sebagai penyimpanan data (`data/movements.json`).

## Fitur
- **Pilihan Tanggal & Jam**: Pilih tanggal dan jam secara manual, atau klik **Hari ini** / **Sekarang**.
- **Catat Cepat (+ Catat Sekarang)**: Simpan 1 gerakan pada tanggal & jam saat ini hanya dengan satu klik.
- **Jumlah Gerakan, Intensitas & Catatan**: Catat jumlah gerakan, tingkat intensitas (`Lembut`, `Sedang`, `Kuat`), dan catatan singkat.
- **Ringkasan Harian**: Pantau total gerakan hari ini dengan progres target harian (10 gerakan) dan jam gerakan terakhir.
- **Riwayat & Filter Tanggal**: Riwayat dikelompokkan per tanggal, bisa difilter per tanggal tertentu, dan bisa dihapus.
- **Unduh CSV**: Ekspor catatan ke file `.csv` untuk dibagikan ke dokter atau bidan.
- **Penyimpanan GitHub Aman**: Data dibaca dan ditulis ke file JSON di repository GitHub melalui Vercel Serverless Function (`api/movements.js`) sehingga GitHub Token tidak pernah terekspos ke browser.

## Struktur Folder
```text
pencatat-gerakan-janin/
├── api/
│   └── movements.js      # Vercel Serverless API (GET, POST, DELETE) ke GitHub API
├── data/
│   └── movements.json    # File penyimpanan catatan di GitHub
├── public/
│   ├── index.html        # Halaman utama
│   ├── styles.css        # Tampilan responsif (mobile & desktop)
│   └── app.js            # Logika frontend
├── .env.example          # Contoh konfigurasi environment variables
├── server.js             # Server lokal untuk pengujian di komputer
├── vercel.json           # Konfigurasi header Vercel
└── package.json
```

## Cara Menjalankan di Vercel + Penyimpanan GitHub

### 1. Upload Proyek ke GitHub
1. Buat repository baru di GitHub (boleh **Public** atau **Private**), misalnya bernama `pencatat-gerakan-janin`.
2. Push folder proyek ini ke repository tersebut:
   ```bash
   git add .
   git commit -m "Initial commit: catatan pergerakan janin"
   git remote add origin https://github.com/<USERNAME_ANDA>/pencatat-gerakan-janin.git
   git push -u origin main
   ```

### 2. Buat GitHub Token (untuk izin simpan data)
1. Buka **GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens**.
2. Klik **Generate new token**.
3. Isi nama token (misalnya `vercel-gerakan-janin`).
4. Pada **Repository access**, pilih **Only select repositories** → pilih repository `pencatat-gerakan-janin`.
5. Pada **Permissions → Repository permissions**, ubah **Contents** menjadi **Read and write**.
6. Klik **Generate token** dan salin token tersebut (dimulai dengan `github_pat_...`).

### 3. Deploy ke Vercel
1. Buka [vercel.com](https://vercel.com), login (bisa dengan akun GitHub), lalu klik **Add New → Project**.
2. Pilih repository `pencatat-gerakan-janin` dan klik **Import**.
3. Buka bagian **Environment Variables**, lalu tambahkan:
   - `GITHUB_TOKEN` = token yang baru saja dibuat (`github_pat_...`)
   - `GITHUB_OWNER` = username GitHub Anda
   - `GITHUB_REPO` = `pencatat-gerakan-janin`
   - `GITHUB_BRANCH` = `main` *(opsional, default `main`)*
   - `GITHUB_FILE_PATH` = `data/movements.json` *(opsional, default `data/movements.json`)*
4. Klik **Deploy**.
5. Setelah selesai, buka URL publik dari Vercel. Badge di pojok kanan atas akan menampilkan status **GitHub: username/pencatat-gerakan-janin** yang menandakan semua catatan langsung tersimpan ke GitHub.

## Pengujian Lokal (Opsional)
Jika Node.js (v18+) terpasang di komputer Anda:
```bash
npm start
```
Lalu buka `http://localhost:3000`. Tanpa file `.env`, aplikasi otomatis berjalan dalam **Mode Lokal** dan menyimpan data ke `data/movements.json` di komputer Anda.
