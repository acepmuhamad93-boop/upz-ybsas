-- ============================================================================
-- UPZ YBSAS — Cloudflare D1 (SQLite) Database Schema
-- Yayasan Bina Sejahtera Alumni Sukahideng
-- ============================================================================

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  upz_name TEXT NOT NULL DEFAULT 'UPZ YBSAS',
  sk_number TEXT NOT NULL DEFAULT 'Yayasan Bina Sejahtera Alumni Sukahideng',
  address TEXT NOT NULL DEFAULT 'Komplek Pesantren Sukahideng, Tasikmalaya',
  ketua TEXT NOT NULL DEFAULT 'H. Muhammad Ridwan, S.Ag',
  bendahara TEXT NOT NULL DEFAULT 'Ahmad Syafi''i, S.E',
  kota TEXT NOT NULL DEFAULT 'Tasikmalaya',
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('in', 'out')),
  name TEXT NOT NULL,
  meta TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_type_name ON categories (type, lower(name));

CREATE TABLE IF NOT EXISTS incomes (
  id TEXT PRIMARY KEY,
  no_bukti TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  nama TEXT NOT NULL,
  alamat TEXT NOT NULL,
  kategori TEXT NOT NULL,
  grp TEXT NOT NULL DEFAULT 'Dana ZIS',
  nominal INTEGER NOT NULL,
  metode TEXT NOT NULL DEFAULT 'Tunai',
  keterangan TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_incomes_tanggal ON incomes (tanggal DESC);
CREATE INDEX IF NOT EXISTS idx_incomes_nama ON incomes (lower(nama));

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  no_bukti TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  nama TEXT NOT NULL,
  alamat TEXT NOT NULL,
  kategori TEXT NOT NULL,
  asnaf TEXT NOT NULL DEFAULT 'Penyaluran UPZ',
  nominal INTEGER NOT NULL,
  keterangan TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_expenses_tanggal ON expenses (tanggal DESC);

-- Default Identity
INSERT OR IGNORE INTO settings (id, upz_name, sk_number, address, ketua, bendahara, kota)
VALUES (
  1,
  'UPZ YBSAS',
  'Yayasan Bina Sejahtera Alumni Sukahideng',
  'Komplek Pesantren Sukahideng, Tasikmalaya',
  'H. Muhammad Ridwan, S.Ag',
  'Ahmad Syafi''i, S.E',
  'Tasikmalaya'
);

-- Default Pemasukan Categories
INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES
  ('cat_in_1', 'in', 'Zakat Fitrah', 'Dana Zakat'),
  ('cat_in_2', 'in', 'Zakat Mal / Penghasilan', 'Dana Zakat'),
  ('cat_in_3', 'in', 'Infak Masjid', 'Infak Terikat (Muqayyad)'),
  ('cat_in_4', 'in', 'Infak untuk Guru', 'Infak Terikat (Muqayyad)'),
  ('cat_in_5', 'in', 'Infak / Sedekah Umum', 'Infak Tidak Terikat'),
  ('cat_in_6', 'in', 'Fidyah / DSKL', 'DSKL (Fidyah/Kafarat)');

-- Default Pengeluaran Categories
INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES
  ('cat_out_1', 'out', 'Santunan Fakir & Miskin', 'Fakir & Miskin'),
  ('cat_out_2', 'out', 'Honor / Bantuan Guru Ngaji', 'Fisabilillah'),
  ('cat_out_3', 'out', 'Operasional & Pemeliharaan Masjid', 'Penyaluran Infak Terikat'),
  ('cat_out_4', 'out', 'Beasiswa Anak Yatim & Dhuafa', 'Fisabilillah'),
  ('cat_out_5', 'out', 'Operasional Amil UPZ', 'Amil (Maks 12,5%)'),
  ('cat_out_6', 'out', 'Setoran ke BAZNAS Kab/Kota', 'Setoran BAZNAS Induk');
