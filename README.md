# UPZ YBSAS

**Unit Pengumpul Zakat — Yayasan Bina Sejahtera Alumni Sukahideng**  
*"Bersihkan Jiwa, Bahagiakan Sesama"*

Aplikasi web manajemen zakat, infak, dan sedekah berbasis **iOS Liquid Glass UI** dengan:
- Banner hero masjid responsif untuk HP & laptop
- Logo resmi **UPZ YBSAS** pada sidebar, header, favicon, dan kwitansi
- Pencatatan **Pemasukan**, **Pengeluaran**, **Rekap Per Orang**, **Rekap Bulanan**, **Kategori Dinamis**, dan **Kwitansi Bukti Setor**
- Grafik arus kas 6 bulan terakhir & progress bar per kategori
- **Ekspor Excel Profesional 4 Sheet (`.xlsx`)** menggunakan ExcelJS
- Database **Cloudflare D1 (SQLite)** melalui Cloudflare Pages Functions (`/api/*`) + fallback `localStorage` otomatis saat offline/lokal
- Otomatisasi deploy via **GitHub Actions**

## Struktur Folder

```text
upz-ybsas/
├── public/                     # Frontend siap deploy (Cloudflare Pages)
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   └── assets/
│       ├── hero-mosque.jpg
│       └── logo-upz-ybsas.jpg
├── functions/
│   └── api/[[route]].js        # Backend API Cloudflare D1 (/api/*)
├── schema.sql                  # Skema database Cloudflare D1 (SQLite)
├── wrangler.toml               # Konfigurasi Cloudflare Pages + binding D1
└── .github/workflows/
    └── deploy-cloudflare.yml   # CI/CD GitHub → Cloudflare Pages
```

## Cara Menghubungkan ke Cloudflare D1 & Pages

1. **Buat database D1 di Cloudflare**
   - Masuk ke [Cloudflare Dashboard](https://dash.cloudflare.com) → **Storage & Databases → D1 SQL Database → Create**
   - Beri nama: `upz-ybsas-db`
   - Salin **Database ID**, lalu ganti nilai `database_id` di `wrangler.toml`.
   - Atau via CLI:
     ```bash
     npx wrangler d1 create upz-ybsas-db
     npx wrangler d1 execute upz-ybsas-db --remote --file=./schema.sql
     ```

2. **Hubungkan Repository GitHub ke Cloudflare Pages**
   - Di Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**
   - Pilih repository GitHub `upz-ybsas`
   - **Build output directory**: `public`
   - **Build command**: *(kosongkan)*

3. **Bind Database D1 ke Pages Project**
   - Di project Pages `upz-ybsas` → **Settings → Bindings → Add → D1 Database**
   - **Variable name**: `DB`
   - **D1 database**: `upz-ybsas-db`
   - Redeploy sekali agar API `/api/bootstrap` aktif.

4. *(Opsional)* **Auto-deploy via GitHub Actions**
   - Tambahkan secrets berikut di GitHub → **Settings → Secrets and variables → Actions**:
     - `CLOUDFLARE_API_TOKEN`
     - `CLOUDFLARE_ACCOUNT_ID`
