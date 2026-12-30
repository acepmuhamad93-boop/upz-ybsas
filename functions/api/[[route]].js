/* ==========================================================================
   UPZ YBSAS — Cloudflare Pages Functions API (D1 SQLite)
   Base Path: /api/*
   Requires D1 binding named: DB
   ========================================================================== */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS
    }
  });
}

async function ensureSchema(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      upz_name TEXT NOT NULL DEFAULT 'UPZ YBSAS',
      sk_number TEXT NOT NULL DEFAULT 'Yayasan Bina Sejahtera Alumni Sukahideng',
      address TEXT NOT NULL DEFAULT 'Komplek Pesantren Sukahideng, Tasikmalaya',
      ketua TEXT NOT NULL DEFAULT 'H. Muhammad Ridwan, S.Ag',
      bendahara TEXT NOT NULL DEFAULT 'Ahmad Syafi''i, S.E',
      kota TEXT NOT NULL DEFAULT 'Tasikmalaya',
      updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK (type IN ('in', 'out')),
      name TEXT NOT NULL,
      meta TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS incomes (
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
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS expenses (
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
    )`)
  ]);

  await db.prepare(`INSERT OR IGNORE INTO settings (id, upz_name, sk_number, address, ketua, bendahara, kota)
    VALUES (1, 'UPZ YBSAS', 'Yayasan Bina Sejahtera Alumni Sukahideng', 'Komplek Pesantren Sukahideng, Tasikmalaya', 'H. Muhammad Ridwan, S.Ag', 'Ahmad Syafi''i, S.E', 'Tasikmalaya')`).run();

  const catCount = await db.prepare('SELECT COUNT(*) AS cnt FROM categories').first();
  if (!catCount || Number(catCount.cnt) === 0) {
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES ('cat_in_1', 'in', 'Zakat Fitrah', 'Dana Zakat')`),
      db.prepare(`INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES ('cat_in_2', 'in', 'Zakat Mal / Penghasilan', 'Dana Zakat')`),
      db.prepare(`INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES ('cat_in_3', 'in', 'Infak Masjid', 'Infak Terikat (Muqayyad)')`),
      db.prepare(`INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES ('cat_in_4', 'in', 'Infak untuk Guru', 'Infak Terikat (Muqayyad)')`),
      db.prepare(`INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES ('cat_in_5', 'in', 'Infak / Sedekah Umum', 'Infak Tidak Terikat')`),
      db.prepare(`INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES ('cat_in_6', 'in', 'Fidyah / DSKL', 'DSKL (Fidyah/Kafarat)')`),
      db.prepare(`INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES ('cat_out_1', 'out', 'Santunan Fakir & Miskin', 'Fakir & Miskin')`),
      db.prepare(`INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES ('cat_out_2', 'out', 'Honor / Bantuan Guru Ngaji', 'Fisabilillah')`),
      db.prepare(`INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES ('cat_out_3', 'out', 'Operasional & Pemeliharaan Masjid', 'Penyaluran Infak Terikat')`),
      db.prepare(`INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES ('cat_out_4', 'out', 'Beasiswa Anak Yatim & Dhuafa', 'Fisabilillah')`),
      db.prepare(`INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES ('cat_out_5', 'out', 'Operasional Amil UPZ', 'Amil (Maks 12,5%)')`),
      db.prepare(`INSERT OR IGNORE INTO categories (id, type, name, meta) VALUES ('cat_out_6', 'out', 'Setoran ke BAZNAS Kab/Kota', 'Setoran BAZNAS Induk')`)
    ]);
  }
}

export async function onRequest(context) {
  const { request, env, params } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const db = env.DB;
  if (!db) {
    return json({ error: 'Cloudflare D1 binding "DB" belum dikonfigurasi.' }, 503);
  }

  const routeParts = Array.isArray(params.route)
    ? params.route
    : params.route
      ? [params.route]
      : [];
  const path = '/' + routeParts.join('/');
  const method = request.method.toUpperCase();

  try {
    await ensureSchema(db);

    // Health check
    if (path === '/health' && method === 'GET') {
      return json({ ok: true, database: 'cloudflare-d1', app: 'UPZ YBSAS' });
    }

    // Bootstrap all data
    if (path === '/bootstrap' && method === 'GET') {
      const settingsRow = await db.prepare('SELECT * FROM settings WHERE id = 1').first();
      const catRes = await db.prepare('SELECT id, type, name, meta FROM categories ORDER BY created_at ASC').all();
      const inRes = await db.prepare('SELECT id, no_bukti AS noBukti, tanggal, nama, alamat, kategori, grp AS "group", nominal, metode, keterangan, created_at AS createdAt FROM incomes ORDER BY tanggal DESC, created_at DESC').all();
      const outRes = await db.prepare('SELECT id, no_bukti AS noBukti, tanggal, nama, alamat, kategori, asnaf, nominal, keterangan, created_at AS createdAt FROM expenses ORDER BY tanggal DESC, created_at DESC').all();

      const cats = catRes.results || [];
      return json({
        settings: settingsRow ? {
          upzName: settingsRow.upz_name,
          skNumber: settingsRow.sk_number,
          address: settingsRow.address,
          ketua: settingsRow.ketua,
          bendahara: settingsRow.bendahara,
          kota: settingsRow.kota
        } : null,
        inCategories: cats.filter(c => c.type === 'in').map(c => ({ id: c.id, name: c.name, group: c.meta })),
        outCategories: cats.filter(c => c.type === 'out').map(c => ({ id: c.id, name: c.name, asnaf: c.meta })),
        incomes: inRes.results || [],
        expenses: outRes.results || []
      });
    }

    // Update settings
    if (path === '/settings' && method === 'PUT') {
      const b = await request.json();
      await db.prepare(`UPDATE settings SET
        upz_name = ?, sk_number = ?, address = ?, ketua = ?, bendahara = ?, kota = ?, updated_at = ?
        WHERE id = 1`).bind(
        String(b.upzName || 'UPZ YBSAS'),
        String(b.skNumber || ''),
        String(b.address || ''),
        String(b.ketua || ''),
        String(b.bendahara || ''),
        String(b.kota || ''),
        Date.now()
      ).run();
      return json({ ok: true });
    }

    // Categories
    if (path === '/categories' && method === 'POST') {
      const b = await request.json();
      if (!b.name || !['in', 'out'].includes(b.type)) return json({ error: 'Invalid category' }, 400);
      const id = b.id || `cat_${b.type}_${Date.now()}`;
      await db.prepare('INSERT OR REPLACE INTO categories (id, type, name, meta, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(id, b.type, String(b.name).trim(), String(b.meta || ''), Date.now()).run();
      return json({ ok: true, id }, 201);
    }

    if (routeParts[0] === 'categories' && routeParts[1] && method === 'DELETE') {
      const id = decodeURIComponent(routeParts[1]);
      await db.prepare('DELETE FROM categories WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }

    // Incomes CRUD
    if (path === '/incomes' && method === 'POST') {
      const b = await request.json();
      await db.prepare(`INSERT OR REPLACE INTO incomes
        (id, no_bukti, tanggal, nama, alamat, kategori, grp, nominal, metode, keterangan, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
        b.id, b.noBukti, b.tanggal, b.nama, b.alamat, b.kategori,
        b.group || 'Dana ZIS', Number(b.nominal) || 0, b.metode || 'Tunai', b.keterangan || '', b.createdAt || Date.now()
      ).run();
      return json({ ok: true, id: b.id }, 201);
    }

    if (routeParts[0] === 'incomes' && routeParts[1] && method === 'PUT') {
      const id = decodeURIComponent(routeParts[1]);
      const b = await request.json();
      await db.prepare(`UPDATE incomes SET
        no_bukti=?, tanggal=?, nama=?, alamat=?, kategori=?, grp=?, nominal=?, metode=?, keterangan=?
        WHERE id=?`).bind(
        b.noBukti, b.tanggal, b.nama, b.alamat, b.kategori,
        b.group || 'Dana ZIS', Number(b.nominal) || 0, b.metode || 'Tunai', b.keterangan || '', id
      ).run();
      return json({ ok: true });
    }

    if (routeParts[0] === 'incomes' && routeParts[1] && method === 'DELETE') {
      const id = decodeURIComponent(routeParts[1]);
      await db.prepare('DELETE FROM incomes WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }

    // Expenses CRUD
    if (path === '/expenses' && method === 'POST') {
      const b = await request.json();
      await db.prepare(`INSERT OR REPLACE INTO expenses
        (id, no_bukti, tanggal, nama, alamat, kategori, asnaf, nominal, keterangan, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
        b.id, b.noBukti, b.tanggal, b.nama, b.alamat, b.kategori,
        b.asnaf || 'Penyaluran UPZ', Number(b.nominal) || 0, b.keterangan || '', b.createdAt || Date.now()
      ).run();
      return json({ ok: true, id: b.id }, 201);
    }

    if (routeParts[0] === 'expenses' && routeParts[1] && method === 'PUT') {
      const id = decodeURIComponent(routeParts[1]);
      const b = await request.json();
      await db.prepare(`UPDATE expenses SET
        no_bukti=?, tanggal=?, nama=?, alamat=?, kategori=?, asnaf=?, nominal=?, keterangan=?
        WHERE id=?`).bind(
        b.noBukti, b.tanggal, b.nama, b.alamat, b.kategori,
        b.asnaf || 'Penyaluran UPZ', Number(b.nominal) || 0, b.keterangan || '', id
      ).run();
      return json({ ok: true });
    }

    if (routeParts[0] === 'expenses' && routeParts[1] && method === 'DELETE') {
      const id = decodeURIComponent(routeParts[1]);
      await db.prepare('DELETE FROM expenses WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }

    // Clear all transactions
    if (path === '/clear-transactions' && method === 'POST') {
      await db.batch([
        db.prepare('DELETE FROM incomes'),
        db.prepare('DELETE FROM expenses')
      ]);
      return json({ ok: true });
    }

    // Bulk restore / upload local data to D1
    if (path === '/restore' && method === 'POST') {
      const b = await request.json();
      const stmts = [
        db.prepare('DELETE FROM categories'),
        db.prepare('DELETE FROM incomes'),
        db.prepare('DELETE FROM expenses')
      ];

      if (b.settings) {
        stmts.push(db.prepare(`UPDATE settings SET upz_name=?, sk_number=?, address=?, ketua=?, bendahara=?, kota=?, updated_at=? WHERE id=1`)
          .bind(b.settings.upzName || 'UPZ YBSAS', b.settings.skNumber || '', b.settings.address || '', b.settings.ketua || '', b.settings.bendahara || '', b.settings.kota || '', Date.now()));
      }

      for (const c of (b.inCategories || [])) {
        stmts.push(db.prepare('INSERT OR REPLACE INTO categories (id, type, name, meta, created_at) VALUES (?, ?, ?, ?, ?)')
          .bind(c.id, 'in', c.name, c.group || 'Dana ZIS', Date.now()));
      }
      for (const c of (b.outCategories || [])) {
        stmts.push(db.prepare('INSERT OR REPLACE INTO categories (id, type, name, meta, created_at) VALUES (?, ?, ?, ?, ?)')
          .bind(c.id, 'out', c.name, c.asnaf || 'Penyaluran UPZ', Date.now()));
      }
      for (const x of (b.incomes || [])) {
        stmts.push(db.prepare('INSERT OR REPLACE INTO incomes (id, no_bukti, tanggal, nama, alamat, kategori, grp, nominal, metode, keterangan, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(x.id, x.noBukti, x.tanggal, x.nama, x.alamat, x.kategori, x.group || 'Dana ZIS', Number(x.nominal) || 0, x.metode || 'Tunai', x.keterangan || '', x.createdAt || Date.now()));
      }
      for (const x of (b.expenses || [])) {
        stmts.push(db.prepare('INSERT OR REPLACE INTO expenses (id, no_bukti, tanggal, nama, alamat, kategori, asnaf, nominal, keterangan, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(x.id, x.noBukti, x.tanggal, x.nama, x.alamat, x.kategori, x.asnaf || 'Penyaluran UPZ', Number(x.nominal) || 0, x.keterangan || '', x.createdAt || Date.now()));
      }

      await db.batch(stmts);
      return json({ ok: true });
    }

    return json({ error: 'Endpoint tidak ditemukan' }, 404);
  } catch (err) {
    return json({ error: String(err && err.message ? err.message : err) }, 500);
  }
}
