/* ==========================================================================
   UPZ YBSAS — Application Logic + Cloudflare D1 Sync + ExcelJS Export
   Yayasan Bina Sejahtera Alumni Sukahideng
   ========================================================================== */

const STORAGE_KEY = 'upz_ybsas_data_v1';

const DEFAULT_SETTINGS = {
  upzName: 'UPZ YBSAS',
  skNumber: 'Yayasan Bina Sejahtera Alumni Sukahideng',
  address: 'Komplek Pesantren Sukahideng, Tasikmalaya',
  ketua: 'H. Muhammad Ridwan, S.Ag',
  bendahara: 'Ahmad Syafi\'i, S.E',
  kota: 'Tasikmalaya'
};

const DEFAULT_IN_CATEGORIES = [
  { id: 'cat_in_1', name: 'Zakat Fitrah', group: 'Dana Zakat' },
  { id: 'cat_in_2', name: 'Zakat Mal / Penghasilan', group: 'Dana Zakat' },
  { id: 'cat_in_3', name: 'Infak Masjid', group: 'Infak Terikat (Muqayyad)' },
  { id: 'cat_in_4', name: 'Infak untuk Guru', group: 'Infak Terikat (Muqayyad)' },
  { id: 'cat_in_5', name: 'Infak / Sedekah Umum', group: 'Infak Tidak Terikat' },
  { id: 'cat_in_6', name: 'Fidyah / DSKL', group: 'DSKL (Fidyah/Kafarat)' }
];

const DEFAULT_OUT_CATEGORIES = [
  { id: 'cat_out_1', name: 'Santunan Fakir & Miskin', asnaf: 'Fakir & Miskin' },
  { id: 'cat_out_2', name: 'Honor / Bantuan Guru Ngaji', asnaf: 'Fisabilillah' },
  { id: 'cat_out_3', name: 'Operasional & Pemeliharaan Masjid', asnaf: 'Penyaluran Infak Terikat' },
  { id: 'cat_out_4', name: 'Beasiswa Anak Yatim & Dhuafa', asnaf: 'Fisabilillah' },
  { id: 'cat_out_5', name: 'Operasional Amil UPZ', asnaf: 'Amil (Maks 12,5%)' },
  { id: 'cat_out_6', name: 'Setoran ke BAZNAS Kab/Kota', asnaf: 'Setoran BAZNAS Induk' }
];

let appData = {
  settings: { ...DEFAULT_SETTINGS },
  inCategories: [],
  outCategories: [],
  incomes: [],
  expenses: []
};

let dbConnected = false; // true when Cloudflare D1 Pages Functions API responds
let pendingConfirmAction = null;

// ==================== UTILITIES ====================
function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatRp(num) {
  return 'Rp ' + (Number(num) || 0).toLocaleString('id-ID');
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function currentMonthISO() {
  return todayISO().slice(0, 7);
}

function formatDateIndo(iso) {
  if (!iso) return '-';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const [y, m, d] = iso.split('-');
  return `${d} ${months[parseInt(m, 10) - 1] || m} ${y}`;
}

function formatMonthName(ym) {
  if (!ym || ym === 'ALL') return 'Semua Periode';
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const [y, m] = ym.split('-');
  return `${months[parseInt(m, 10) - 1] || m} ${y}`;
}

function formatMonthShort(ym) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const m = parseInt((ym || '').split('-')[1], 10);
  return months[m - 1] || ym;
}

function showToast(msg, type = 'success') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast no-print ${type === 'error' ? 'error' : type === 'warn' ? 'warn' : ''}`;
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

function setDbStatus(state, label) {
  const dots = [document.getElementById('dbStatusDotSide'), document.getElementById('dbStatusDotHero')];
  const texts = [document.getElementById('dbStatusTextSide'), document.getElementById('dbStatusTextHero')];
  const badge = document.getElementById('settingsDbBadge');
  const desc = document.getElementById('settingsDbDesc');

  dots.forEach(d => {
    if (!d) return;
    d.className = 'status-dot' + (state === 'offline' ? ' offline' : state === 'syncing' ? ' syncing' : '');
  });
  texts.forEach(t => { if (t) t.textContent = label; });

  if (badge) {
    badge.textContent = label;
    badge.className = 'badge ' + (state === 'online' ? 'badge-green' : state === 'syncing' ? 'badge-sky' : 'badge-gold');
  }
  if (desc && state === 'online') {
    desc.innerHTML = 'Terhubung langsung ke <strong>Cloudflare D1 Database</strong>. Setiap perubahan tersimpan aman di cloud dan disinkronkan lokal.';
  } else if (desc && state === 'offline') {
    desc.innerHTML = 'Mode lokal aktif (<code>localStorage</code>). Saat repo GitHub dihubungkan ke <strong>Cloudflare Pages + D1 (binding: DB)</strong>, sinkronisasi otomatis aktif.';
  }
}

function openModal(id) {
  const m = document.getElementById(id);
  if (m) m.classList.add('open');
}

function closeModal(id) {
  const m = document.getElementById(id);
  if (m) m.classList.remove('open');
}

function openConfirmModal(title, message, okLabel, onConfirm) {
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmMessage').textContent = message;
  document.getElementById('confirmOkBtn').textContent = okLabel || 'Ya, Lanjutkan';
  pendingConfirmAction = onConfirm;
  openModal('modalConfirm');
}

document.getElementById('confirmOkBtn').addEventListener('click', () => {
  const fn = pendingConfirmAction;
  pendingConfirmAction = null;
  closeModal('modalConfirm');
  if (typeof fn === 'function') fn();
});

// ==================== CLOUDFLARE D1 API CLIENT ====================
async function apiFetch(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function syncWithCloudflare(showFeedback = false) {
  setDbStatus('syncing', 'Sinkron...');
  try {
    const data = await apiFetch('/api/bootstrap', { method: 'GET' });
    if (data && data.settings) {
      dbConnected = true;
      appData = {
        settings: { ...DEFAULT_SETTINGS, ...data.settings },
        inCategories: Array.isArray(data.inCategories) && data.inCategories.length ? data.inCategories : [...DEFAULT_IN_CATEGORIES],
        outCategories: Array.isArray(data.outCategories) && data.outCategories.length ? data.outCategories : [...DEFAULT_OUT_CATEGORIES],
        incomes: Array.isArray(data.incomes) ? data.incomes : [],
        expenses: Array.isArray(data.expenses) ? data.expenses : []
      };
      persistLocalOnly();
      refreshAllViews();
      setDbStatus('online', 'D1 Aktif');
      if (showFeedback) showToast('Data tersinkron dengan Cloudflare D1!');
      return true;
    }
  } catch {
    dbConnected = false;
    setDbStatus('offline', 'Mode Lokal');
    if (showFeedback) showToast('API D1 belum tersedia — menggunakan mode lokal.', 'warn');
  }
  return false;
}

async function pushLocalToCloudflare() {
  setDbStatus('syncing', 'Mengunggah...');
  try {
    await apiFetch('/api/restore', {
      method: 'POST',
      body: JSON.stringify(appData)
    });
    dbConnected = true;
    setDbStatus('online', 'D1 Aktif');
    showToast('Data lokal berhasil diunggah ke Cloudflare D1!');
  } catch {
    dbConnected = false;
    setDbStatus('offline', 'Mode Lokal');
    showToast('Gagal terhubung ke API Cloudflare D1.', 'error');
  }
}

function persistLocalOnly() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
  } catch { /* ignore quota errors */ }
}

function saveDataLocal() {
  persistLocalOnly();
  refreshAllViews();
}

function generateCode(prefix, list) {
  const ym = currentMonthISO().replace('-', '');
  return `${prefix}-${ym}-${String(list.length + 1).padStart(3, '0')}`;
}

function createDemoTransactions() {
  const ym = currentMonthISO();
  const prevDate = new Date();
  prevDate.setMonth(prevDate.getMonth() - 1);
  const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  return {
    incomes: [
      { id: 'in_1', noBukti: `IN-${prevYm.replace('-', '')}-001`, tanggal: `${prevYm}-10`, nama: 'H. Abdullah Karim', alamat: 'Jl. Sukahideng No. 5 RT 01/02', kategori: 'Zakat Mal / Penghasilan', group: 'Dana Zakat', nominal: 2500000, metode: 'Transfer Bank', keterangan: 'Zakat penghasilan bulanan', createdAt: Date.now() - 864000000 },
      { id: 'in_2', noBukti: `IN-${prevYm.replace('-', '')}-002`, tanggal: `${prevYm}-18`, nama: 'Ibu Hj. Fatimah', alamat: 'Komplek Griya Asri Blok B4', kategori: 'Infak Masjid', group: 'Infak Terikat (Muqayyad)', nominal: 750000, metode: 'Tunai', keterangan: 'Infak karpet & operasional masjid', createdAt: Date.now() - 764000000 },
      { id: 'in_3', noBukti: `IN-${ym.replace('-', '')}-001`, tanggal: `${ym}-03`, nama: 'H. Abdullah Karim', alamat: 'Jl. Sukahideng No. 5 RT 01/02', kategori: 'Infak untuk Guru', group: 'Infak Terikat (Muqayyad)', nominal: 500000, metode: 'Transfer Bank', keterangan: 'Apresiasi guru ngaji TPQ', createdAt: Date.now() - 400000000 },
      { id: 'in_4', noBukti: `IN-${ym.replace('-', '')}-002`, tanggal: `${ym}-08`, nama: 'Bpk. Budi Santoso', alamat: 'Jl. Cempaka No. 14', kategori: 'Infak Masjid', group: 'Infak Terikat (Muqayyad)', nominal: 300000, metode: 'QRIS UPZ', keterangan: 'Infak Jumat', createdAt: Date.now() - 300000000 },
      { id: 'in_5', noBukti: `IN-${ym.replace('-', '')}-003`, tanggal: `${ym}-14`, nama: 'Siti Nurhaliza', alamat: 'Perum Sejahtera No. 21', kategori: 'Zakat Mal / Penghasilan', group: 'Dana Zakat', nominal: 1200000, metode: 'Transfer Bank', keterangan: 'Zakat profesi', createdAt: Date.now() - 200000000 },
      { id: 'in_6', noBukti: `IN-${ym.replace('-', '')}-004`, tanggal: `${ym}-20`, nama: 'Bpk. Budi Santoso', alamat: 'Jl. Cempaka No. 14', kategori: 'Infak untuk Guru', group: 'Infak Terikat (Muqayyad)', nominal: 250000, metode: 'Tunai', keterangan: 'Bantuan guru madrasah', createdAt: Date.now() - 100000000 }
    ],
    expenses: [
      { id: 'out_1', noBukti: `OUT-${prevYm.replace('-', '')}-001`, tanggal: `${prevYm}-25`, nama: 'Keluarga Dhuafa (5 KK)', alamat: 'RW 02 Sukahideng', kategori: 'Santunan Fakir & Miskin', asnaf: 'Fakir & Miskin', nominal: 1500000, keterangan: 'Paket sembako & tunai bulanan', createdAt: Date.now() - 700000000 },
      { id: 'out_2', noBukti: `OUT-${ym.replace('-', '')}-001`, tanggal: `${ym}-12`, nama: 'Ustadz Hamzah & 2 Guru TPQ', alamat: 'TPQ YBSAS', kategori: 'Honor / Bantuan Guru Ngaji', asnaf: 'Fisabilillah', nominal: 750000, keterangan: 'Penyaluran infak untuk guru', createdAt: Date.now() - 250000000 },
      { id: 'out_3', noBukti: `OUT-${ym.replace('-', '')}-002`, tanggal: `${ym}-19`, nama: 'Takmir Masjid YBSAS', alamat: 'Komplek Pesantren Sukahideng', kategori: 'Operasional & Pemeliharaan Masjid', asnaf: 'Penyaluran Infak Terikat', nominal: 400000, keterangan: 'Listrik & kebersihan masjid', createdAt: Date.now() - 150000000 }
    ]
  };
}

function initLocalData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      appData = {
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
        inCategories: parsed.inCategories?.length ? parsed.inCategories : [...DEFAULT_IN_CATEGORIES],
        outCategories: parsed.outCategories?.length ? parsed.outCategories : [...DEFAULT_OUT_CATEGORIES],
        incomes: Array.isArray(parsed.incomes) ? parsed.incomes : [],
        expenses: Array.isArray(parsed.expenses) ? parsed.expenses : []
      };
      return;
    }
  } catch { /* fallback to defaults */ }

  const demo = createDemoTransactions();
  appData = {
    settings: { ...DEFAULT_SETTINGS },
    inCategories: [...DEFAULT_IN_CATEGORIES],
    outCategories: [...DEFAULT_OUT_CATEGORIES],
    incomes: demo.incomes,
    expenses: demo.expenses
  };
  persistLocalOnly();
}

// ==================== NAVIGATION & CLOCK ====================
const TAB_META = {
  dashboard: ['Dashboard UPZ YBSAS', 'Ringkasan penerimaan, penyaluran, dan saldo dana ZIS'],
  pemasukan: ['Pemasukan (ZIS Masuk)', 'Input setoran zakat, infak masjid, infak guru & sedekah'],
  pengeluaran: ['Pengeluaran (Penyaluran)', 'Catat pendistribusian dana kepada Mustahik sesuai 8 Asnaf'],
  perorang: ['Rekapan Per Orang', 'Akumulasi kontribusi berdasarkan Muzakki / Donatur'],
  rekapbulan: ['Rekap Bulanan & Ekspor Excel', 'Laporan bulanan standar BAZNAS siap ekspor ke .xlsx (4 sheet)'],
  kategori: ['Kelola Kategori', 'Tambah atau hapus kategori pemasukan & pengeluaran'],
  pengaturan: ['Identitas UPZ & Cloudflare D1', 'Atur kop resmi UPZ YBSAS, sinkronisasi cloud & backup JSON']
};

function switchTab(tabId) {
  document.querySelectorAll('.tab-section').forEach(s => s.classList.add('hidden'));
  const target = document.getElementById(`tab-${tabId}`);
  if (target) target.classList.remove('hidden');

  const subHeader = document.getElementById('subHeader');
  if (tabId === 'dashboard') {
    subHeader.classList.add('hidden');
  } else {
    subHeader.classList.remove('hidden');
  }

  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });

  document.querySelectorAll('.mob-nav-btn').forEach(btn => {
    const isMoreActive = btn.dataset.tab === 'more' && ['perorang', 'kategori', 'pengaturan'].includes(tabId);
    btn.classList.toggle('active', btn.dataset.tab === tabId || isMoreActive);
  });

  const [title, sub] = TAB_META[tabId] || ['UPZ YBSAS', ''];
  document.getElementById('pageTitle').textContent = title;
  document.getElementById('pageSubtitle').textContent = sub;
  window.scrollTo({ top: 0, behavior: 'smooth' });
  refreshAllViews();
}

function updateClock() {
  const t = new Date().toLocaleTimeString('id-ID', { hour12: false });
  const side = document.getElementById('liveClockSide');
  const hero = document.getElementById('liveClockHero');
  const top = document.getElementById('liveClockTop');
  if (side) side.textContent = t;
  if (hero) hero.textContent = t;
  if (top) top.textContent = t;
}
setInterval(updateClock, 1000);

// ==================== FORM HELPERS ====================
function updateNominalPreview(inputId, previewId) {
  document.getElementById(previewId).textContent = formatRp(document.getElementById(inputId).value);
}

function setQuickNominal(inputId, previewId, amount) {
  document.getElementById(inputId).value = amount;
  updateNominalPreview(inputId, previewId);
}

function normalizePersonKey(name) {
  return (name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function autoFillAlamatMuzakki() {
  const nama = normalizePersonKey(document.getElementById('inNama').value);
  if (!nama) return;
  const found = [...appData.incomes].reverse().find(i => normalizePersonKey(i.nama) === nama);
  if (found && !document.getElementById('inEditId').value) {
    document.getElementById('inAlamat').value = found.alamat;
  }
}

function populateCategorySelects() {
  const inSel = document.getElementById('inKategori');
  const filterInSel = document.getElementById('filterInCategory');
  const prevIn = inSel.value;
  const prevFIn = filterInSel.value;
  inSel.innerHTML = appData.inCategories.map(c => `<option value="${esc(c.name)}">${esc(c.name)} (${esc(c.group)})</option>`).join('');
  if (prevIn && appData.inCategories.some(c => c.name === prevIn)) inSel.value = prevIn;
  filterInSel.innerHTML = `<option value="ALL">Semua Kategori</option>` + appData.inCategories.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
  if (prevFIn) filterInSel.value = prevFIn;

  const outSel = document.getElementById('outKategori');
  const filterOutSel = document.getElementById('filterOutCategory');
  const prevOut = outSel.value;
  const prevFOut = filterOutSel.value;
  outSel.innerHTML = appData.outCategories.map(c => `<option value="${esc(c.name)}">${esc(c.name)} (${esc(c.asnaf)})</option>`).join('');
  if (prevOut && appData.outCategories.some(c => c.name === prevOut)) outSel.value = prevOut;
  filterOutSel.innerHTML = `<option value="ALL">Semua Kategori</option>` + appData.outCategories.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
  if (prevFOut) filterOutSel.value = prevFOut;

  const uniqueNames = [...new Set(appData.incomes.map(i => (i.nama || '').trim()).filter(Boolean))].sort();
  document.getElementById('muzakkiDatalist').innerHTML = uniqueNames.map(n => `<option value="${esc(n)}">`).join('');
}

function resetInFilters() {
  document.getElementById('filterInMonth').value = '';
  document.getElementById('filterInSearch').value = '';
  document.getElementById('filterInCategory').value = 'ALL';
  renderInTable();
}

function resetOutFilters() {
  document.getElementById('filterOutMonth').value = '';
  document.getElementById('filterOutSearch').value = '';
  document.getElementById('filterOutCategory').value = 'ALL';
  renderOutTable();
}

function resetPersonFilters() {
  document.getElementById('filterPersonMonth').value = '';
  document.getElementById('filterPersonSearch').value = '';
  renderPerOrang();
}

// ==================== CRUD PEMASUKAN ====================
function resetFormIn() {
  document.getElementById('inEditId').value = '';
  document.getElementById('formInTitle').textContent = 'Input Pemasukan';
  document.getElementById('btnSubmitIn').textContent = 'Simpan Pemasukan';
  document.getElementById('btnCancelEditIn').classList.add('hidden');
  document.getElementById('inNoBukti').value = generateCode('IN', appData.incomes);
  document.getElementById('inTanggal').value = todayISO();
  document.getElementById('inNama').value = '';
  document.getElementById('inAlamat').value = '';
  document.getElementById('inNominal').value = '';
  document.getElementById('inNominalPreview').textContent = 'Rp 0';
  document.getElementById('inKeterangan').value = '';
}

document.getElementById('formPemasukan').addEventListener('submit', async function (e) {
  e.preventDefault();
  const editId = document.getElementById('inEditId').value;
  const catName = document.getElementById('inKategori').value;
  const catObj = appData.inCategories.find(c => c.name === catName);
  const existing = editId ? appData.incomes.find(x => x.id === editId) : null;
  const record = {
    id: editId || 'in_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    noBukti: document.getElementById('inNoBukti').value.trim(),
    tanggal: document.getElementById('inTanggal').value,
    nama: document.getElementById('inNama').value.trim(),
    alamat: document.getElementById('inAlamat').value.trim(),
    kategori: catName,
    group: catObj ? catObj.group : 'Dana ZIS',
    nominal: Number(document.getElementById('inNominal').value) || 0,
    metode: document.getElementById('inMetode').value,
    keterangan: document.getElementById('inKeterangan').value.trim(),
    createdAt: existing ? existing.createdAt : Date.now()
  };
  if (record.nominal <= 0) return showToast('Nominal harus lebih dari 0', 'error');

  if (editId) {
    const idx = appData.incomes.findIndex(x => x.id === editId);
    if (idx !== -1) appData.incomes[idx] = record;
    showToast('Data pemasukan diperbarui!');
  } else {
    appData.incomes.push(record);
    showToast('Pemasukan berhasil dicatat!');
  }
  saveDataLocal();
  resetFormIn();

  if (dbConnected) {
    try {
      await apiFetch(editId ? `/api/incomes/${encodeURIComponent(editId)}` : '/api/incomes', {
        method: editId ? 'PUT' : 'POST',
        body: JSON.stringify(record)
      });
    } catch {
      showToast('Tersimpan lokal; gagal sinkron D1.', 'warn');
    }
  }
});

function editIncome(id) {
  const item = appData.incomes.find(x => x.id === id);
  if (!item) return;
  document.getElementById('inEditId').value = item.id;
  document.getElementById('inNoBukti').value = item.noBukti;
  document.getElementById('inTanggal').value = item.tanggal;
  document.getElementById('inNama').value = item.nama;
  document.getElementById('inAlamat').value = item.alamat;
  document.getElementById('inKategori').value = item.kategori;
  document.getElementById('inNominal').value = item.nominal;
  updateNominalPreview('inNominal', 'inNominalPreview');
  document.getElementById('inMetode').value = item.metode || 'Tunai';
  document.getElementById('inKeterangan').value = item.keterangan || '';
  document.getElementById('formInTitle').textContent = 'Edit Pemasukan';
  document.getElementById('btnSubmitIn').textContent = 'Perbarui Data';
  document.getElementById('btnCancelEditIn').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function deleteIncome(id) {
  openConfirmModal('Hapus Pemasukan', 'Yakin ingin menghapus transaksi pemasukan ini?', 'Hapus', async () => {
    appData.incomes = appData.incomes.filter(x => x.id !== id);
    saveDataLocal();
    showToast('Pemasukan dihapus', 'warn');
    if (dbConnected) {
      try { await apiFetch(`/api/incomes/${encodeURIComponent(id)}`, { method: 'DELETE' }); } catch { /* ignore */ }
    }
  });
}

// ==================== CRUD PENGELUARAN ====================
function resetFormOut() {
  document.getElementById('outEditId').value = '';
  document.getElementById('formOutTitle').textContent = 'Input Pengeluaran';
  document.getElementById('btnSubmitOut').textContent = 'Simpan Pengeluaran';
  document.getElementById('btnCancelEditOut').classList.add('hidden');
  document.getElementById('outNoBukti').value = generateCode('OUT', appData.expenses);
  document.getElementById('outTanggal').value = todayISO();
  document.getElementById('outNama').value = '';
  document.getElementById('outAlamat').value = '';
  document.getElementById('outNominal').value = '';
  document.getElementById('outNominalPreview').textContent = 'Rp 0';
  document.getElementById('outKeterangan').value = '';
}

document.getElementById('formPengeluaran').addEventListener('submit', async function (e) {
  e.preventDefault();
  const editId = document.getElementById('outEditId').value;
  const catName = document.getElementById('outKategori').value;
  const catObj = appData.outCategories.find(c => c.name === catName);
  const existing = editId ? appData.expenses.find(x => x.id === editId) : null;
  const record = {
    id: editId || 'out_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    noBukti: document.getElementById('outNoBukti').value.trim(),
    tanggal: document.getElementById('outTanggal').value,
    nama: document.getElementById('outNama').value.trim(),
    alamat: document.getElementById('outAlamat').value.trim(),
    kategori: catName,
    asnaf: catObj ? catObj.asnaf : 'Penyaluran UPZ',
    nominal: Number(document.getElementById('outNominal').value) || 0,
    keterangan: document.getElementById('outKeterangan').value.trim(),
    createdAt: existing ? existing.createdAt : Date.now()
  };
  if (record.nominal <= 0) return showToast('Nominal harus lebih dari 0', 'error');

  if (editId) {
    const idx = appData.expenses.findIndex(x => x.id === editId);
    if (idx !== -1) appData.expenses[idx] = record;
    showToast('Data pengeluaran diperbarui!');
  } else {
    appData.expenses.push(record);
    showToast('Pengeluaran berhasil dicatat!');
  }
  saveDataLocal();
  resetFormOut();

  if (dbConnected) {
    try {
      await apiFetch(editId ? `/api/expenses/${encodeURIComponent(editId)}` : '/api/expenses', {
        method: editId ? 'PUT' : 'POST',
        body: JSON.stringify(record)
      });
    } catch {
      showToast('Tersimpan lokal; gagal sinkron D1.', 'warn');
    }
  }
});

function editExpense(id) {
  const item = appData.expenses.find(x => x.id === id);
  if (!item) return;
  document.getElementById('outEditId').value = item.id;
  document.getElementById('outNoBukti').value = item.noBukti;
  document.getElementById('outTanggal').value = item.tanggal;
  document.getElementById('outNama').value = item.nama;
  document.getElementById('outAlamat').value = item.alamat;
  document.getElementById('outKategori').value = item.kategori;
  document.getElementById('outNominal').value = item.nominal;
  updateNominalPreview('outNominal', 'outNominalPreview');
  document.getElementById('outKeterangan').value = item.keterangan || '';
  document.getElementById('formOutTitle').textContent = 'Edit Pengeluaran';
  document.getElementById('btnSubmitOut').textContent = 'Perbarui Data';
  document.getElementById('btnCancelEditOut').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function deleteExpense(id) {
  openConfirmModal('Hapus Pengeluaran', 'Yakin ingin menghapus transaksi pengeluaran ini?', 'Hapus', async () => {
    appData.expenses = appData.expenses.filter(x => x.id !== id);
    saveDataLocal();
    showToast('Pengeluaran dihapus', 'warn');
    if (dbConnected) {
      try { await apiFetch(`/api/expenses/${encodeURIComponent(id)}`, { method: 'DELETE' }); } catch { /* ignore */ }
    }
  });
}

// ==================== DYNAMIC CATEGORIES ====================
function openQuickCatModal(type) {
  document.getElementById('quickCatType').value = type;
  document.getElementById('quickCatName').value = '';
  const header = document.getElementById('quickCatHeader');
  const sel = document.getElementById('quickCatGroupSelect');
  if (type === 'in') {
    document.getElementById('quickCatTitle').textContent = 'Tambah Kategori Pemasukan';
    document.getElementById('quickCatGroupLabel').textContent = 'Kelompok Dana BAZNAS';
    header.className = 'card-header-bar green';
    sel.innerHTML = `<option value="Dana Zakat">Dana Zakat</option><option value="Infak Terikat (Muqayyad)">Infak Terikat (Muqayyad)</option><option value="Infak Tidak Terikat">Infak Tidak Terikat</option><option value="DSKL (Fidyah/Kafarat)">DSKL (Fidyah/Kafarat)</option>`;
  } else {
    document.getElementById('quickCatTitle').textContent = 'Tambah Kategori Pengeluaran';
    document.getElementById('quickCatGroupLabel').textContent = 'Asnaf / Klasifikasi';
    header.className = 'card-header-bar rose';
    sel.innerHTML = `<option value="Fakir & Miskin">Fakir &amp; Miskin</option><option value="Fisabilillah">Fisabilillah</option><option value="Amil (Maks 12,5%)">Amil (Maks 12,5%)</option><option value="Muallaf">Muallaf</option><option value="Gharimin">Gharimin</option><option value="Ibnu Sabil">Ibnu Sabil</option><option value="Riqab">Riqab</option><option value="Penyaluran Infak Terikat">Penyaluran Infak Terikat</option><option value="Setoran BAZNAS Induk">Setoran BAZNAS Induk</option>`;
  }
  openModal('modalQuickCategory');
  setTimeout(() => document.getElementById('quickCatName').focus(), 80);
}

async function addCategoryRecord(type, name, meta) {
  const id = `cat_${type}_${Date.now()}`;
  if (type === 'in') {
    if (appData.inCategories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
      showToast('Kategori sudah ada!', 'error');
      return false;
    }
    appData.inCategories.push({ id, name, group: meta });
  } else {
    if (appData.outCategories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
      showToast('Kategori sudah ada!', 'error');
      return false;
    }
    appData.outCategories.push({ id, name, asnaf: meta });
  }
  saveDataLocal();
  if (dbConnected) {
    try {
      await apiFetch('/api/categories', {
        method: 'POST',
        body: JSON.stringify({ id, type, name, meta })
      });
    } catch { /* ignore */ }
  }
  return true;
}

document.getElementById('formQuickCategory').addEventListener('submit', async function (e) {
  e.preventDefault();
  const type = document.getElementById('quickCatType').value;
  const name = document.getElementById('quickCatName').value.trim();
  const val = document.getElementById('quickCatGroupSelect').value;
  if (!name) return;
  const ok = await addCategoryRecord(type, name, val);
  if (!ok) return;
  document.getElementById(type === 'in' ? 'inKategori' : 'outKategori').value = name;
  closeModal('modalQuickCategory');
  showToast(`Kategori "${name}" ditambahkan!`);
});

document.getElementById('formAddCatIn').addEventListener('submit', async function (e) {
  e.preventDefault();
  const name = document.getElementById('newCatInName').value.trim();
  const group = document.getElementById('newCatInGroup').value;
  if (!name) return;
  if (await addCategoryRecord('in', name, group)) {
    document.getElementById('newCatInName').value = '';
    showToast('Kategori pemasukan ditambahkan!');
  }
});

document.getElementById('formAddCatOut').addEventListener('submit', async function (e) {
  e.preventDefault();
  const name = document.getElementById('newCatOutName').value.trim();
  const asnaf = document.getElementById('newCatOutAsnaf').value;
  if (!name) return;
  if (await addCategoryRecord('out', name, asnaf)) {
    document.getElementById('newCatOutName').value = '';
    showToast('Kategori pengeluaran ditambahkan!');
  }
});

async function deleteCategory(type, id) {
  if (type === 'in') {
    if (appData.inCategories.length <= 1) return showToast('Minimal 1 kategori', 'error');
    appData.inCategories = appData.inCategories.filter(c => c.id !== id);
  } else {
    if (appData.outCategories.length <= 1) return showToast('Minimal 1 kategori', 'error');
    appData.outCategories = appData.outCategories.filter(c => c.id !== id);
  }
  saveDataLocal();
  showToast('Kategori dihapus', 'warn');
  if (dbConnected) {
    try { await apiFetch(`/api/categories/${encodeURIComponent(id)}`, { method: 'DELETE' }); } catch { /* ignore */ }
  }
}

// ==================== AGGREGATION & RENDERING ====================
function buildPersonAggregation(monthFilter = '') {
  const map = new Map();
  appData.incomes.filter(i => !monthFilter || i.tanggal.startsWith(monthFilter)).forEach(item => {
    const key = normalizePersonKey(item.nama);
    if (!key) return;
    if (!map.has(key)) {
      map.set(key, { key, nama: item.nama.trim(), alamat: item.alamat.trim(), count: 0, total: 0, lastDate: item.tanggal, categories: {}, transactions: [] });
    }
    const entry = map.get(key);
    entry.count += 1;
    entry.total += Number(item.nominal) || 0;
    if (item.tanggal >= entry.lastDate) {
      entry.lastDate = item.tanggal;
      entry.nama = item.nama.trim();
      if (item.alamat.trim()) entry.alamat = item.alamat.trim();
    }
    entry.categories[item.kategori] = (entry.categories[item.kategori] || 0) + (Number(item.nominal) || 0);
    entry.transactions.push(item);
  });
  return Array.from(map.values()).sort((a, b) => b.total - a.total);
}

function renderCashflowChart() {
  const el = document.getElementById('cashflowChart');
  if (!el) return;

  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const totalIn = appData.incomes.filter(x => x.tanggal.startsWith(ym)).reduce((s, x) => s + Number(x.nominal), 0);
    const totalOut = appData.expenses.filter(x => x.tanggal.startsWith(ym)).reduce((s, x) => s + Number(x.nominal), 0);
    months.push({ ym, label: formatMonthShort(ym), totalIn, totalOut });
  }

  const maxVal = Math.max(100000, ...months.map(m => Math.max(m.totalIn, m.totalOut)));
  const W = 680;
  const H = 175;
  const padL = 18;
  const padR = 18;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const stepX = plotW / (months.length - 1);

  const pts = key => months.map((m, i) => ({
    x: padL + i * stepX,
    y: padT + plotH - (m[key] / maxVal) * plotH,
    v: m[key]
  }));

  const smoothPath = arr => arr.reduce((acc, p, i) => {
    if (i === 0) return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    const prev = arr[i - 1];
    const cx = (prev.x + p.x) / 2;
    return `${acc} C ${cx.toFixed(1)} ${prev.y.toFixed(1)}, ${cx.toFixed(1)} ${p.y.toFixed(1)}, ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }, '');

  const inPts = pts('totalIn');
  const outPts = pts('totalOut');
  const inLine = smoothPath(inPts);
  const outLine = smoothPath(outPts);
  const inArea = `${inLine} L ${inPts[inPts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${inPts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  el.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Grafik arus kas 6 bulan">
      <defs>
        <linearGradient id="inFillGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#10b981" stop-opacity="0.34" />
          <stop offset="100%" stop-color="#10b981" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      ${[0, 0.5, 1].map(t => {
        const y = (padT + plotH * t).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(15,23,42,0.07)" stroke-dasharray="4 4" />`;
      }).join('')}
      <path d="${inArea}" fill="url(#inFillGrad)" />
      <path d="${inLine}" fill="none" stroke="#0b663a" stroke-width="2.8" stroke-linecap="round" />
      <path d="${outLine}" fill="none" stroke="#be123c" stroke-width="2.2" stroke-dasharray="5 4" stroke-linecap="round" />
      ${inPts.map((p, i) => `
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="#ffffff" stroke="#0b663a" stroke-width="2.2">
          <title>${months[i].label}: Masuk ${formatRp(p.v)}</title>
        </circle>
        <text x="${p.x.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#64748b" font-size="11" font-weight="700">${months[i].label}</text>
      `).join('')}
      ${outPts.map((p, i) => `
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.2" fill="#be123c">
          <title>${months[i].label}: Keluar ${formatRp(p.v)}</title>
        </circle>
      `).join('')}
    </svg>
  `;
}

function renderDashboard() {
  const totalIn = appData.incomes.reduce((s, x) => s + Number(x.nominal), 0);
  const totalOut = appData.expenses.reduce((s, x) => s + Number(x.nominal), 0);
  const saldo = totalIn - totalOut;
  const curM = currentMonthISO();
  const inThisMonth = appData.incomes.filter(x => x.tanggal.startsWith(curM)).reduce((s, x) => s + Number(x.nominal), 0);
  const outThisMonth = appData.expenses.filter(x => x.tanggal.startsWith(curM)).reduce((s, x) => s + Number(x.nominal), 0);
  const totalZakat = appData.incomes.filter(x => (x.group || '').includes('Zakat')).reduce((s, x) => s + Number(x.nominal), 0);
  const hakAmilMax = Math.round(totalZakat * 0.125);
  const persons = buildPersonAggregation();

  document.getElementById('heroUpzName').textContent = appData.settings.upzName;
  document.getElementById('heroUpzSub').textContent = appData.settings.skNumber || 'Yayasan Bina Sejahtera Alumni Sukahideng';
  document.getElementById('sidebarUpzName').textContent = appData.settings.upzName;
  document.getElementById('kpiSaldo').textContent = formatRp(saldo);
  document.getElementById('kpiTotalIn').textContent = formatRp(totalIn);
  document.getElementById('kpiInMonth').textContent = `Bulan ini: ${formatRp(inThisMonth)}`;
  document.getElementById('kpiTotalOut').textContent = formatRp(totalOut);
  document.getElementById('kpiOutMonth').textContent = `Bulan ini: ${formatRp(outThisMonth)}`;
  document.getElementById('kpiMuzakki').textContent = `${persons.length} Orang`;
  document.getElementById('kpiTxCount').textContent = `${appData.incomes.length + appData.expenses.length} transaksi tercatat`;
  document.getElementById('kpiHakAmil').textContent = formatRp(hakAmilMax);
  document.getElementById('kpiTotalZakatInfo').textContent = `Dari Zakat: ${formatRp(totalZakat)}`;
  document.getElementById('sideMuzakkiCount').textContent = `${persons.length} Orang`;
  document.getElementById('sideSaldoTotal').textContent = formatRp(saldo);
  document.getElementById('quickPeriodBadge').textContent = formatMonthName(curM);

  renderCashflowChart();

  const catCards = [];
  const inStats = {};
  appData.incomes.forEach(x => {
    if (!inStats[x.kategori]) inStats[x.kategori] = { name: x.kategori, meta: x.group || 'Dana ZIS', type: 'Pemasukan', count: 0, total: 0 };
    inStats[x.kategori].count += 1;
    inStats[x.kategori].total += Number(x.nominal);
  });
  Object.values(inStats).forEach(st => catCards.push({ ...st, pct: totalIn > 0 ? Math.round((st.total / totalIn) * 100) : 0 }));

  const outStats = {};
  appData.expenses.forEach(x => {
    if (!outStats[x.kategori]) outStats[x.kategori] = { name: x.kategori, meta: x.asnaf || 'Penyaluran UPZ', type: 'Pengeluaran', count: 0, total: 0 };
    outStats[x.kategori].count += 1;
    outStats[x.kategori].total += Number(x.nominal);
  });
  Object.values(outStats).forEach(st => catCards.push({ ...st, pct: totalOut > 0 ? Math.round((st.total / totalOut) * 100) : 0 }));

  const cardsEl = document.getElementById('dashCategoryCards');
  if (!catCards.length) {
    cardsEl.innerHTML = `<div class="card glass" style="grid-column:1/-1;text-align:center;font-size:12.5px;color:var(--ink-muted);">Belum ada transaksi untuk ditampilkan.</div>`;
  } else {
    cardsEl.innerHTML = catCards.map(c => `
      <div class="cat-card glass">
        <div class="cat-card-top">
          <div style="min-width:0;">
            <h4 class="card-title truncate">${esc(c.name)}</h4>
            <p class="card-sub truncate">${esc(c.type)} &bull; ${esc(c.meta)}</p>
          </div>
          <button type="button" class="btn-icon" onclick="switchTab('${c.type === 'Pemasukan' ? 'pemasukan' : 'pengeluaran'}')" title="Lihat detail">
            <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M7 17L17 7m0 0H8m9 0v9"/></svg>
          </button>
        </div>
        <div class="cat-card-stats">
          <div>
            <p class="cat-stat-lbl">Nominal</p>
            <p class="cat-stat-val tabular truncate">${formatRp(c.total)}</p>
          </div>
          <div>
            <p class="cat-stat-lbl">Transaksi</p>
            <p class="cat-stat-val">${c.count}x</p>
          </div>
          <div class="text-right">
            <p class="cat-stat-lbl">Porsi</p>
            <p class="cat-stat-val" style="color:${c.type === 'Pemasukan' ? 'var(--upz-green-dark)' : 'var(--upz-rose)'};">${c.pct}%</p>
          </div>
        </div>
        <div class="progress-track">
          <div class="progress-fill ${c.type === 'Pengeluaran' ? 'out' : ''}" style="width:${Math.max(4, c.pct)}%"></div>
        </div>
      </div>
    `).join('');
  }

  const recentIn = [...appData.incomes].sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.createdAt - a.createdAt).slice(0, 5);
  document.getElementById('dashRecentIn').innerHTML = recentIn.length ? recentIn.map(x => `
    <div class="list-item">
      <div style="min-width:0;">
        <div style="font-size:12.5px;font-weight:700;" class="truncate">${esc(x.nama)}</div>
        <div style="font-size:11px;color:var(--ink-muted);" class="truncate">${esc(x.kategori)} &bull; ${formatDateIndo(x.tanggal)}</div>
      </div>
      <div class="tabular nowrap" style="font-size:12.5px;font-weight:800;color:var(--upz-green-dark);">+ ${formatRp(x.nominal)}</div>
    </div>
  `).join('') : `<p style="padding:26px;text-align:center;font-size:12px;color:var(--ink-muted);margin:0;">Belum ada pemasukan</p>`;

  const recentOut = [...appData.expenses].sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.createdAt - a.createdAt).slice(0, 5);
  document.getElementById('dashRecentOut').innerHTML = recentOut.length ? recentOut.map(x => `
    <div class="list-item">
      <div style="min-width:0;">
        <div style="font-size:12.5px;font-weight:700;" class="truncate">${esc(x.nama)}</div>
        <div style="font-size:11px;color:var(--ink-muted);" class="truncate">${esc(x.kategori)} &bull; ${formatDateIndo(x.tanggal)}</div>
      </div>
      <div class="tabular nowrap" style="font-size:12.5px;font-weight:800;color:var(--upz-rose);">- ${formatRp(x.nominal)}</div>
    </div>
  `).join('') : `<p style="padding:26px;text-align:center;font-size:12px;color:var(--ink-muted);margin:0;">Belum ada pengeluaran</p>`;
}

function renderInTable() {
  const q = (document.getElementById('filterInSearch').value || '').toLowerCase();
  const cat = document.getElementById('filterInCategory').value;
  const m = document.getElementById('filterInMonth').value;
  const list = [...appData.incomes].filter(x => {
    if (cat && cat !== 'ALL' && x.kategori !== cat) return false;
    if (m && !x.tanggal.startsWith(m)) return false;
    if (q && !(x.nama.toLowerCase().includes(q) || x.alamat.toLowerCase().includes(q) || x.noBukti.toLowerCase().includes(q))) return false;
    return true;
  }).sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.createdAt - a.createdAt);

  document.getElementById('inTableSummary').textContent = `${list.length} transaksi pemasukan`;
  document.getElementById('tablePemasukanTotal').textContent = formatRp(list.reduce((s, x) => s + Number(x.nominal), 0));
  const tbody = document.getElementById('tablePemasukanBody');
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center" style="padding:28px;color:var(--ink-muted);">Tidak ada transaksi</td></tr>`;
    return;
  }
  tbody.innerHTML = list.map((x, idx) => `
    <tr>
      <td class="text-center" style="color:var(--ink-muted);font-weight:700;">${idx + 1}</td>
      <td class="nowrap">
        <div style="font-weight:700;">${formatDateIndo(x.tanggal)}</div>
        <div class="mono" style="font-size:10px;color:var(--ink-muted);">${esc(x.noBukti)}</div>
      </td>
      <td>
        <div style="font-weight:700;">${esc(x.nama)}</div>
        <div style="font-size:11px;color:var(--ink-muted);">${esc(x.alamat)}</div>
      </td>
      <td>
        <span class="badge badge-green">${esc(x.kategori)}</span>
        <div style="font-size:10px;color:var(--ink-muted);margin-top:3px;">${esc(x.metode || 'Tunai')}</div>
      </td>
      <td class="text-right tabular nowrap" style="font-weight:800;color:var(--upz-green-dark);">${formatRp(x.nominal)}</td>
      <td class="text-center nowrap">
        <div style="display:inline-flex;gap:4px;">
          <button type="button" class="btn btn-soft btn-xs" onclick="openReceipt('${esc(x.id)}')" title="Kwitansi">Struk</button>
          <button type="button" class="btn btn-soft btn-xs" onclick="editIncome('${esc(x.id)}')">Edit</button>
          <button type="button" class="btn btn-xs" style="background:var(--upz-rose-tint);color:var(--upz-rose-dark);" onclick="deleteIncome('${esc(x.id)}')">Hapus</button>
        </div>
      </td>
    </tr>
  `).join('');
}

function renderOutTable() {
  const q = (document.getElementById('filterOutSearch').value || '').toLowerCase();
  const cat = document.getElementById('filterOutCategory').value;
  const m = document.getElementById('filterOutMonth').value;
  const list = [...appData.expenses].filter(x => {
    if (cat && cat !== 'ALL' && x.kategori !== cat) return false;
    if (m && !x.tanggal.startsWith(m)) return false;
    if (q && !(x.nama.toLowerCase().includes(q) || x.alamat.toLowerCase().includes(q) || x.noBukti.toLowerCase().includes(q))) return false;
    return true;
  }).sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.createdAt - a.createdAt);

  document.getElementById('outTableSummary').textContent = `${list.length} transaksi pengeluaran`;
  document.getElementById('tablePengeluaranTotal').textContent = formatRp(list.reduce((s, x) => s + Number(x.nominal), 0));
  const tbody = document.getElementById('tablePengeluaranBody');
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center" style="padding:28px;color:var(--ink-muted);">Tidak ada transaksi</td></tr>`;
    return;
  }
  tbody.innerHTML = list.map((x, idx) => `
    <tr>
      <td class="text-center" style="color:var(--ink-muted);font-weight:700;">${idx + 1}</td>
      <td class="nowrap">
        <div style="font-weight:700;">${formatDateIndo(x.tanggal)}</div>
        <div class="mono" style="font-size:10px;color:var(--ink-muted);">${esc(x.noBukti)}</div>
      </td>
      <td>
        <div style="font-weight:700;">${esc(x.nama)}</div>
        <div style="font-size:11px;color:var(--ink-muted);">${esc(x.alamat)}</div>
      </td>
      <td>
        <span class="badge badge-rose">${esc(x.kategori)}</span>
        <div style="font-size:10px;color:var(--ink-muted);margin-top:3px;">${esc(x.asnaf || '')}</div>
      </td>
      <td class="text-right tabular nowrap" style="font-weight:800;color:var(--upz-rose);">${formatRp(x.nominal)}</td>
      <td class="text-center nowrap">
        <div style="display:inline-flex;gap:4px;">
          <button type="button" class="btn btn-soft btn-xs" onclick="editExpense('${esc(x.id)}')">Edit</button>
          <button type="button" class="btn btn-xs" style="background:var(--upz-rose-tint);color:var(--upz-rose-dark);" onclick="deleteExpense('${esc(x.id)}')">Hapus</button>
        </div>
      </td>
    </tr>
  `).join('');
}

function renderPerOrang() {
  const q = (document.getElementById('filterPersonSearch').value || '').toLowerCase();
  const m = document.getElementById('filterPersonMonth').value;
  const persons = buildPersonAggregation(m).filter(p => !q || p.nama.toLowerCase().includes(q) || p.alamat.toLowerCase().includes(q));
  document.getElementById('tablePerOrangTotal').textContent = formatRp(persons.reduce((s, p) => s + p.total, 0));
  const tbody = document.getElementById('tablePerOrangBody');
  if (!persons.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center" style="padding:28px;color:var(--ink-muted);">Belum ada data muzakki</td></tr>`;
    return;
  }
  tbody.innerHTML = persons.map((p, idx) => `
    <tr>
      <td class="text-center" style="color:var(--ink-muted);font-weight:700;">${idx + 1}</td>
      <td style="font-weight:700;">${esc(p.nama)}</td>
      <td style="color:var(--ink-secondary);">${esc(p.alamat)}</td>
      <td class="text-center"><span class="badge badge-slate">${p.count}x</span></td>
      <td>${Object.entries(p.categories).map(([c, v]) => `<span class="badge badge-green" style="margin:2px 3px 2px 0;">${esc(c)}: <b>${formatRp(v)}</b></span>`).join('')}</td>
      <td class="text-right tabular nowrap" style="font-weight:800;color:var(--upz-green-dark);">${formatRp(p.total)}</td>
      <td class="text-center"><button type="button" class="btn btn-primary btn-xs" onclick="openPersonDetail('${encodeURIComponent(p.key)}', '${esc(m)}')">Detail</button></td>
    </tr>
  `).join('');
}

function openPersonDetail(encodedKey, monthFilter) {
  const person = buildPersonAggregation(monthFilter).find(p => p.key === decodeURIComponent(encodedKey));
  if (!person) return;
  document.getElementById('modalPersonTitle').textContent = person.nama;
  document.getElementById('modalPersonSub').textContent = `${person.alamat} • ${formatMonthName(monthFilter || 'ALL')}`;
  document.getElementById('modalPersonCount').textContent = `${person.count} Transaksi`;
  document.getElementById('modalPersonTotal').textContent = formatRp(person.total);
  document.getElementById('modalPersonTxBody').innerHTML = [...person.transactions].sort((a, b) => b.tanggal.localeCompare(a.tanggal)).map((t, i) => `
    <tr>
      <td style="color:var(--ink-muted);">${i + 1}</td>
      <td class="nowrap">${formatDateIndo(t.tanggal)}</td>
      <td class="mono" style="font-size:11px;">${esc(t.noBukti)}</td>
      <td style="font-weight:700;color:var(--upz-green-dark);">${esc(t.kategori)}</td>
      <td>${esc(t.metode || 'Tunai')}</td>
      <td class="text-right tabular nowrap" style="font-weight:800;color:var(--upz-green-dark);">${formatRp(t.nominal)}</td>
    </tr>
  `).join('');
  document.getElementById('btnExportSinglePerson').onclick = () => exportSinglePersonExcel(person);
  openModal('modalPersonDetail');
}

function setRekapAllTime() {
  document.getElementById('rekapMonthPicker').value = '';
  renderRekapBulanan();
}

function getMonthlySummary(ym) {
  const isAll = !ym;
  const saldoAwal = isAll ? 0 : appData.incomes.filter(x => x.tanggal < `${ym}-01`).reduce((s, x) => s + Number(x.nominal), 0) - appData.expenses.filter(x => x.tanggal < `${ym}-01`).reduce((s, x) => s + Number(x.nominal), 0);
  const incomes = appData.incomes.filter(x => isAll || x.tanggal.startsWith(ym)).sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  const expenses = appData.expenses.filter(x => isAll || x.tanggal.startsWith(ym)).sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  const totalIn = incomes.reduce((s, x) => s + Number(x.nominal), 0);
  const totalOut = expenses.reduce((s, x) => s + Number(x.nominal), 0);
  const inByCat = {};
  const outByCat = {};
  incomes.forEach(x => {
    if (!inByCat[x.kategori]) inByCat[x.kategori] = { name: x.kategori, group: x.group || 'Dana ZIS', count: 0, total: 0 };
    inByCat[x.kategori].count++;
    inByCat[x.kategori].total += Number(x.nominal);
  });
  expenses.forEach(x => {
    if (!outByCat[x.kategori]) outByCat[x.kategori] = { name: x.kategori, asnaf: x.asnaf || 'Penyaluran UPZ', count: 0, total: 0 };
    outByCat[x.kategori].count++;
    outByCat[x.kategori].total += Number(x.nominal);
  });
  return {
    periodLabel: formatMonthName(ym || 'ALL'), ym: ym || 'ALL',
    saldoAwal, incomes, expenses, totalIn, totalOut, saldoAkhir: saldoAwal + totalIn - totalOut,
    inCats: Object.values(inByCat).sort((a, b) => b.total - a.total),
    outCats: Object.values(outByCat).sort((a, b) => b.total - a.total),
    persons: buildPersonAggregation(ym || '')
  };
}

function renderRekapBulanan() {
  const data = getMonthlySummary(document.getElementById('rekapMonthPicker').value);
  document.getElementById('rekapSaldoAwal').textContent = formatRp(data.saldoAwal);
  document.getElementById('rekapTotalIn').textContent = formatRp(data.totalIn);
  document.getElementById('rekapTotalOut').textContent = formatRp(data.totalOut);
  document.getElementById('rekapSaldoAkhir').textContent = formatRp(data.saldoAkhir);
  document.getElementById('rekapBadgePeriodIn').textContent = data.periodLabel;
  document.getElementById('rekapBadgePeriodOut').textContent = data.periodLabel;
  document.getElementById('rekapInCatTotal').textContent = formatRp(data.totalIn);
  document.getElementById('rekapOutCatTotal').textContent = formatRp(data.totalOut);
  document.getElementById('rekapInCatBody').innerHTML = data.inCats.length ? data.inCats.map((c, i) => `
    <tr><td class="text-center" style="color:var(--ink-muted);">${i + 1}</td><td style="font-weight:700;">${esc(c.name)}</td><td class="text-center">${c.count}</td><td class="text-right tabular" style="font-weight:800;color:var(--upz-green-dark);">${formatRp(c.total)}</td></tr>
  `).join('') : `<tr><td colspan="4" class="text-center" style="padding:20px;color:var(--ink-muted);">Tidak ada data</td></tr>`;
  document.getElementById('rekapOutCatBody').innerHTML = data.outCats.length ? data.outCats.map((c, i) => `
    <tr><td class="text-center" style="color:var(--ink-muted);">${i + 1}</td><td style="font-weight:700;">${esc(c.name)}</td><td class="text-center">${c.count}</td><td class="text-right tabular" style="font-weight:800;color:var(--upz-rose);">${formatRp(c.total)}</td></tr>
  `).join('') : `<tr><td colspan="4" class="text-center" style="padding:20px;color:var(--ink-muted);">Tidak ada data</td></tr>`;
}

function renderCategoriesTab() {
  document.getElementById('listCatIn').innerHTML = appData.inCategories.map(c => `
    <div class="list-item">
      <div><div style="font-size:13px;font-weight:700;">${esc(c.name)}</div><div style="font-size:11px;color:var(--upz-green);font-weight:600;">${esc(c.group)}</div></div>
      <button type="button" class="btn btn-xs" style="background:var(--upz-rose-tint);color:var(--upz-rose-dark);" onclick="deleteCategory('in','${esc(c.id)}')">Hapus</button>
    </div>
  `).join('');
  document.getElementById('listCatOut').innerHTML = appData.outCategories.map(c => `
    <div class="list-item">
      <div><div style="font-size:13px;font-weight:700;">${esc(c.name)}</div><div style="font-size:11px;color:var(--upz-rose);font-weight:600;">${esc(c.asnaf)}</div></div>
      <button type="button" class="btn btn-xs" style="background:var(--upz-rose-tint);color:var(--upz-rose-dark);" onclick="deleteCategory('out','${esc(c.id)}')">Hapus</button>
    </div>
  `).join('');
}

function renderSettingsForm() {
  const s = appData.settings;
  document.getElementById('setUpzName').value = s.upzName;
  document.getElementById('setSkNumber').value = s.skNumber;
  document.getElementById('setAddress').value = s.address;
  document.getElementById('setKetua').value = s.ketua;
  document.getElementById('setBendahara').value = s.bendahara;
  document.getElementById('setKota').value = s.kota;
}

document.getElementById('formSettings').addEventListener('submit', async function (e) {
  e.preventDefault();
  appData.settings = {
    upzName: document.getElementById('setUpzName').value.trim() || 'UPZ YBSAS',
    skNumber: document.getElementById('setSkNumber').value.trim(),
    address: document.getElementById('setAddress').value.trim(),
    ketua: document.getElementById('setKetua').value.trim(),
    bendahara: document.getElementById('setBendahara').value.trim(),
    kota: document.getElementById('setKota').value.trim()
  };
  saveDataLocal();
  showToast('Identitas UPZ YBSAS disimpan!');
  if (dbConnected) {
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(appData.settings)
      });
    } catch { /* ignore */ }
  }
});

function refreshAllViews() {
  populateCategorySelects();
  renderDashboard();
  renderInTable();
  renderOutTable();
  renderPerOrang();
  renderRekapBulanan();
  renderCategoriesTab();
  renderSettingsForm();
}

// ==================== KWITANSI BUKTI SETOR ====================
function openLatestReceipt() {
  if (!appData.incomes.length) return showToast('Belum ada transaksi pemasukan untuk dicetak.', 'warn');
  const latest = [...appData.incomes].sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.createdAt - a.createdAt)[0];
  openReceipt(latest.id);
}

function openReceipt(id) {
  const item = appData.incomes.find(x => x.id === id);
  if (!item) return;
  const s = appData.settings;
  const html = `
    <div class="receipt-box">
      <div class="receipt-head">
        <div style="display:flex;align-items:center;gap:12px;">
          <img src="assets/logo-upz-ybsas.jpg" alt="Logo UPZ YBSAS" style="width:52px;height:52px;border-radius:12px;object-fit:contain;border:1px solid #e2e8f0;padding:2px;" />
          <div>
            <h4 style="margin:0;font-size:15px;font-weight:800;color:var(--upz-green-dark);">${esc(s.upzName)}</h4>
            <p style="margin:2px 0 0;font-size:11px;color:#475569;">${esc(s.skNumber)}</p>
            <p style="margin:1px 0 0;font-size:10.5px;color:#64748b;">${esc(s.address)}</p>
          </div>
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <span class="badge" style="background:var(--upz-green);color:#fff;">BUKTI SETOR ZIS</span>
          <p class="mono" style="margin:5px 0 0;font-size:11px;font-weight:700;color:#334155;">${esc(item.noBukti)}</p>
        </div>
      </div>
      <table style="width:100%;font-size:12.5px;border-collapse:collapse;">
        <tr><td style="padding:4px 0;color:#64748b;width:110px;">Tanggal</td><td style="padding:4px 0;font-weight:700;">: ${formatDateIndo(item.tanggal)}</td></tr>
        <tr><td style="padding:4px 0;color:#64748b;">Muzakki</td><td style="padding:4px 0;font-weight:700;">: ${esc(item.nama)}</td></tr>
        <tr><td style="padding:4px 0;color:#64748b;">Alamat</td><td style="padding:4px 0;">: ${esc(item.alamat)}</td></tr>
        <tr><td style="padding:4px 0;color:#64748b;">Kategori</td><td style="padding:4px 0;font-weight:700;color:var(--upz-green-dark);">: ${esc(item.kategori)}</td></tr>
        <tr><td style="padding:4px 0;color:#64748b;">Metode</td><td style="padding:4px 0;">: ${esc(item.metode || 'Tunai')}</td></tr>
        <tr><td style="padding:4px 0;color:#64748b;">Keterangan</td><td style="padding:4px 0;">: ${esc(item.keterangan || '-')}</td></tr>
      </table>
      <div style="margin-top:14px;padding:12px 14px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:11.5px;font-weight:800;color:var(--upz-green-dark);">JUMLAH DITERIMA:</span>
        <span class="tabular" style="font-size:19px;font-weight:800;color:var(--upz-green-dark);">${formatRp(item.nominal)}</span>
      </div>
      <div style="margin-top:20px;display:flex;justify-content:space-between;font-size:11.5px;text-align:center;">
        <div style="width:140px;"><p style="margin:0;color:#64748b;">Muzakki,</p><div style="height:44px;"></div><p style="margin:0;font-weight:700;border-top:1px solid #cbd5e1;padding-top:4px;">${esc(item.nama)}</p></div>
        <div style="width:140px;"><p style="margin:0;color:#64748b;">Amil UPZ YBSAS,</p><div style="height:44px;"></div><p style="margin:0;font-weight:700;border-top:1px solid #cbd5e1;padding-top:4px;">${esc(s.bendahara)}</p></div>
      </div>
    </div>
  `;
  document.getElementById('receiptPreviewArea').innerHTML = html;
  document.getElementById('printReceiptArea').innerHTML = html;
  openModal('modalReceipt');
}

// ==================== EKSPOR EXCEL 4 SHEET (EXCELJS) ====================
function applyThinBorder(cell, colorArgb = 'FFCBD5E1') {
  cell.border = {
    top: { style: 'thin', color: { argb: colorArgb } },
    left: { style: 'thin', color: { argb: colorArgb } },
    bottom: { style: 'thin', color: { argb: colorArgb } },
    right: { style: 'thin', color: { argb: colorArgb } }
  };
}

function autoFitColumns(ws, minW = 10, maxW = 42) {
  ws.columns.forEach(col => {
    let maxLen = minW;
    col.eachCell({ includeEmpty: false }, cell => {
      if (cell.row <= 3) return;
      if (cell.value && typeof cell.value === 'object' && cell.value.formula) { maxLen = Math.max(maxLen, 16); return; }
      maxLen = Math.max(maxLen, (cell.value ? String(cell.value).length : 0) + 4);
    });
    col.width = Math.min(maxW, maxLen);
  });
}

async function downloadWorkbook(wb, filename) {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

async function exportMonthlyExcel() {
  if (typeof ExcelJS === 'undefined') return showToast('ExcelJS belum termuat.', 'error');
  const ym = document.getElementById('rekapMonthPicker').value;
  const summary = getMonthlySummary(ym);
  const s = appData.settings;
  const rupiahFmt = '"Rp "#,##0;-"Rp "#,##0;"-"';

  const wb = new ExcelJS.Workbook();
  wb.creator = s.upzName; wb.created = new Date();

  const ws1 = wb.addWorksheet('Rekap Bulanan');
  ws1.columns = [{ width: 6 }, { width: 34 }, { width: 26 }, { width: 12 }, { width: 22 }];
  ws1.mergeCells('A1:E1'); ws1.getCell('A1').value = s.upzName.toUpperCase();
  ws1.getCell('A1').font = { size: 15, bold: true, color: { argb: 'FF0B663A' } }; ws1.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' }; ws1.getRow(1).height = 26;
  ws1.mergeCells('A2:E2'); ws1.getCell('A2').value = `${s.skNumber} | ${s.address}`;
  ws1.getCell('A2').font = { size: 10, italic: true, color: { argb: 'FF475569' } }; ws1.getCell('A2').alignment = { horizontal: 'center' };
  ws1.mergeCells('A3:E3'); ws1.getCell('A3').value = `LAPORAN REKAPITULASI BULANAN ZIS — ${summary.periodLabel.toUpperCase()}`;
  ws1.getCell('A3').font = { size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  ws1.getCell('A3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B663A' } }; ws1.getCell('A3').alignment = { horizontal: 'center', vertical: 'middle' }; ws1.getRow(3).height = 24;

  let r = 5;
  ws1.mergeCells(`A${r}:E${r}`); ws1.getCell(`A${r}`).value = 'A. RINGKASAN ARUS KAS DANA ZIS';
  ws1.getCell(`A${r}`).font = { bold: true, color: { argb: 'FFFFFFFF' } }; ws1.getCell(`A${r}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } }; ws1.getRow(r).height = 22;
  [['1', 'Saldo Awal Periode', summary.saldoAwal, 'FF334155'], ['2', 'Total Pemasukan', summary.totalIn, 'FF065F46'], ['3', 'Total Pengeluaran', summary.totalOut, 'FF9F1239'], ['4', 'Saldo Akhir', summary.saldoAkhir, 'FF0B663A']].forEach((kr, idx) => {
    r++; ws1.mergeCells(`B${r}:D${r}`);
    ws1.getCell(`A${r}`).value = Number(kr[0]); ws1.getCell(`A${r}`).alignment = { horizontal: 'center' };
    ws1.getCell(`B${r}`).value = kr[1]; ws1.getCell(`B${r}`).font = { bold: idx === 3, color: { argb: kr[3] } };
    ws1.getCell(`E${r}`).value = kr[2]; ws1.getCell(`E${r}`).numFmt = rupiahFmt; ws1.getCell(`E${r}`).font = { bold: true, color: { argb: kr[3] } };
    for (let c = 1; c <= 5; c++) { const cell = ws1.getRow(r).getCell(c); applyThinBorder(cell); if (idx === 3) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } }; }
  });

  r += 2; ws1.mergeCells(`A${r}:E${r}`); ws1.getCell(`A${r}`).value = 'B. REKAP PEMASUKAN PER KATEGORI';
  ws1.getCell(`A${r}`).font = { bold: true, color: { argb: 'FFFFFFFF' } }; ws1.getCell(`A${r}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B663A' } }; ws1.getRow(r).height = 22;
  r++; ['No', 'Kategori Pemasukan', 'Kelompok BAZNAS', 'Jml Tx', 'Total (Rp)'].forEach((h, i) => { const c = ws1.getRow(r).getCell(i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } }; applyThinBorder(c, 'FF065F46'); });
  const inStart = r + 1;
  if (!summary.inCats.length) { r++; ws1.mergeCells(`A${r}:E${r}`); ws1.getCell(`A${r}`).value = 'Tidak ada pemasukan'; ws1.getCell(`A${r}`).alignment = { horizontal: 'center' }; for (let c = 1; c <= 5; c++) applyThinBorder(ws1.getRow(r).getCell(c)); }
  else { summary.inCats.forEach((cat, idx) => { r++; const row = ws1.getRow(r); row.values = [idx + 1, cat.name, cat.group, cat.count, cat.total]; for (let c = 1; c <= 5; c++) { applyThinBorder(row.getCell(c)); if (idx % 2 === 1) row.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0FDF4' } }; } row.getCell(1).alignment = { horizontal: 'center' }; row.getCell(4).alignment = { horizontal: 'center' }; row.getCell(5).numFmt = rupiahFmt; }); }
  const inEnd = r; r++; ws1.mergeCells(`A${r}:D${r}`); ws1.getCell(`A${r}`).value = 'TOTAL PEMASUKAN'; ws1.getCell(`A${r}`).alignment = { horizontal: 'right' }; ws1.getCell(`A${r}`).font = { bold: true }; ws1.getCell(`E${r}`).value = summary.inCats.length ? { formula: `SUM(E${inStart}:E${inEnd})` } : 0; ws1.getCell(`E${r}`).numFmt = rupiahFmt; ws1.getCell(`E${r}`).font = { bold: true };
  for (let c = 1; c <= 5; c++) { ws1.getRow(r).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } }; applyThinBorder(ws1.getRow(r).getCell(c), 'FF047857'); }

  r += 2; ws1.mergeCells(`A${r}:E${r}`); ws1.getCell(`A${r}`).value = 'C. REKAP PENGELUARAN PER KATEGORI';
  ws1.getCell(`A${r}`).font = { bold: true, color: { argb: 'FFFFFFFF' } }; ws1.getCell(`A${r}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF881337' } }; ws1.getRow(r).height = 22;
  r++; ['No', 'Kategori Pengeluaran', 'Asnaf / Jenis', 'Jml Tx', 'Total (Rp)'].forEach((h, i) => { const c = ws1.getRow(r).getCell(i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF9F1239' } }; applyThinBorder(c, 'FF881337'); });
  const outStart = r + 1;
  if (!summary.outCats.length) { r++; ws1.mergeCells(`A${r}:E${r}`); ws1.getCell(`A${r}`).value = 'Tidak ada pengeluaran'; ws1.getCell(`A${r}`).alignment = { horizontal: 'center' }; for (let c = 1; c <= 5; c++) applyThinBorder(ws1.getRow(r).getCell(c)); }
  else { summary.outCats.forEach((cat, idx) => { r++; const row = ws1.getRow(r); row.values = [idx + 1, cat.name, cat.asnaf, cat.count, cat.total]; for (let c = 1; c <= 5; c++) { applyThinBorder(row.getCell(c)); if (idx % 2 === 1) row.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF1F2' } }; } row.getCell(1).alignment = { horizontal: 'center' }; row.getCell(4).alignment = { horizontal: 'center' }; row.getCell(5).numFmt = rupiahFmt; }); }
  const outEnd = r; r++; ws1.mergeCells(`A${r}:D${r}`); ws1.getCell(`A${r}`).value = 'TOTAL PENGELUARAN'; ws1.getCell(`A${r}`).alignment = { horizontal: 'right' }; ws1.getCell(`A${r}`).font = { bold: true }; ws1.getCell(`E${r}`).value = summary.outCats.length ? { formula: `SUM(E${outStart}:E${outEnd})` } : 0; ws1.getCell(`E${r}`).numFmt = rupiahFmt; ws1.getCell(`E${r}`).font = { bold: true };
  for (let c = 1; c <= 5; c++) { ws1.getRow(r).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE4E6' } }; applyThinBorder(ws1.getRow(r).getCell(c), 'FF9F1239'); }

  r += 3; ws1.getCell(`B${r}`).value = 'Mengetahui,'; ws1.getCell(`B${r}`).alignment = { horizontal: 'center' }; ws1.mergeCells(`D${r}:E${r}`); ws1.getCell(`D${r}`).value = `${s.kota}, ${formatDateIndo(todayISO())}`; ws1.getCell(`D${r}`).alignment = { horizontal: 'center' };
  r++; ws1.getCell(`B${r}`).value = 'Ketua UPZ YBSAS'; ws1.getCell(`B${r}`).font = { bold: true }; ws1.getCell(`B${r}`).alignment = { horizontal: 'center' }; ws1.mergeCells(`D${r}:E${r}`); ws1.getCell(`D${r}`).value = 'Bendahara / Amil UPZ'; ws1.getCell(`D${r}`).font = { bold: true }; ws1.getCell(`D${r}`).alignment = { horizontal: 'center' };
  r += 4; ws1.getCell(`B${r}`).value = s.ketua; ws1.getCell(`B${r}`).font = { bold: true, underline: true }; ws1.getCell(`B${r}`).alignment = { horizontal: 'center' }; ws1.mergeCells(`D${r}:E${r}`); ws1.getCell(`D${r}`).value = s.bendahara; ws1.getCell(`D${r}`).font = { bold: true, underline: true }; ws1.getCell(`D${r}`).alignment = { horizontal: 'center' };

  const ws2 = wb.addWorksheet('Rincian Pemasukan', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws2.mergeCells('A1:J1'); ws2.getCell('A1').value = `${s.upzName.toUpperCase()} — RINCIAN PEMASUKAN`; ws2.getCell('A1').font = { size: 13, bold: true, color: { argb: 'FF064E3B' } }; ws2.getCell('A1').alignment = { horizontal: 'center' };
  const h2 = ws2.getRow(4); ['No', 'No. Bukti', 'Tanggal', 'Nama Muzakki', 'Alamat', 'Kategori', 'Kelompok BAZNAS', 'Metode', 'Nominal (Rp)', 'Keterangan'].forEach((h, i) => { const c = h2.getCell(i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } }; applyThinBorder(c, 'FF065F46'); });
  let r2 = 4; summary.incomes.forEach((it, i) => { r2++; const row = ws2.getRow(r2); row.values = [i + 1, it.noBukti, formatDateIndo(it.tanggal), it.nama, it.alamat, it.kategori, it.group || 'Dana ZIS', it.metode || 'Tunai', Number(it.nominal), it.keterangan || '-']; for (let c = 1; c <= 10; c++) { applyThinBorder(row.getCell(c)); if (i % 2 === 1) row.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }; } row.getCell(9).numFmt = rupiahFmt; });
  const r2t = r2 + 1; ws2.mergeCells(`A${r2t}:H${r2t}`); ws2.getCell(`A${r2t}`).value = 'TOTAL PEMASUKAN'; ws2.getCell(`A${r2t}`).alignment = { horizontal: 'right' }; ws2.getCell(`A${r2t}`).font = { bold: true }; ws2.getCell(`I${r2t}`).value = summary.incomes.length ? { formula: `SUM(I5:I${r2})` } : 0; ws2.getCell(`I${r2t}`).numFmt = rupiahFmt; ws2.getCell(`I${r2t}`).font = { bold: true };
  for (let c = 1; c <= 10; c++) { ws2.getRow(r2t).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } }; applyThinBorder(ws2.getRow(r2t).getCell(c)); }
  autoFitColumns(ws2, 8, 34); ws2.getColumn(1).width = 6;

  const ws3 = wb.addWorksheet('Rincian Pengeluaran', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws3.mergeCells('A1:I1'); ws3.getCell('A1').value = `${s.upzName.toUpperCase()} — RINCIAN PENGELUARAN`; ws3.getCell('A1').font = { size: 13, bold: true, color: { argb: 'FF881337' } }; ws3.getCell('A1').alignment = { horizontal: 'center' };
  const h3 = ws3.getRow(4); ['No', 'No. Bukti', 'Tanggal', 'Mustahik / Penerima', 'Alamat', 'Kategori', 'Asnaf', 'Nominal (Rp)', 'Keterangan'].forEach((h, i) => { const c = h3.getCell(i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF9F1239' } }; applyThinBorder(c, 'FF881337'); });
  let r3 = 4; summary.expenses.forEach((it, i) => { r3++; const row = ws3.getRow(r3); row.values = [i + 1, it.noBukti, formatDateIndo(it.tanggal), it.nama, it.alamat, it.kategori, it.asnaf || 'Penyaluran UPZ', Number(it.nominal), it.keterangan || '-']; for (let c = 1; c <= 9; c++) { applyThinBorder(row.getCell(c)); if (i % 2 === 1) row.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF1F2' } }; } row.getCell(8).numFmt = rupiahFmt; });
  const r3t = r3 + 1; ws3.mergeCells(`A${r3t}:G${r3t}`); ws3.getCell(`A${r3t}`).value = 'TOTAL PENGELUARAN'; ws3.getCell(`A${r3t}`).alignment = { horizontal: 'right' }; ws3.getCell(`A${r3t}`).font = { bold: true }; ws3.getCell(`H${r3t}`).value = summary.expenses.length ? { formula: `SUM(H5:H${r3})` } : 0; ws3.getCell(`H${r3t}`).numFmt = rupiahFmt; ws3.getCell(`H${r3t}`).font = { bold: true };
  for (let c = 1; c <= 9; c++) { ws3.getRow(r3t).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE4E6' } }; applyThinBorder(ws3.getRow(r3t).getCell(c)); }
  autoFitColumns(ws3, 8, 34); ws3.getColumn(1).width = 6;

  const ws4 = wb.addWorksheet('Rekap Per Orang', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws4.mergeCells('A1:G1'); ws4.getCell('A1').value = `${s.upzName.toUpperCase()} — REKAP PER ORANG`; ws4.getCell('A1').font = { size: 13, bold: true, color: { argb: 'FF134E4A' } }; ws4.getCell('A1').alignment = { horizontal: 'center' };
  const h4 = ws4.getRow(4); ['No', 'Nama Muzakki', 'Alamat', 'Jumlah Setor', 'Rincian Kategori', 'Terakhir Setor', 'Total (Rp)'].forEach((h, i) => { const c = h4.getCell(i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } }; applyThinBorder(c, 'FF115E59'); });
  let r4 = 4; summary.persons.forEach((p, i) => { r4++; const row = ws4.getRow(r4); row.values = [i + 1, p.nama, p.alamat, p.count, Object.entries(p.categories).map(([k, v]) => `${k} (${formatRp(v)})`).join(', '), formatDateIndo(p.lastDate), p.total]; for (let c = 1; c <= 7; c++) { applyThinBorder(row.getCell(c)); if (i % 2 === 1) row.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0FDFA' } }; } row.getCell(7).numFmt = rupiahFmt; });
  const r4t = r4 + 1; ws4.mergeCells(`A${r4t}:F${r4t}`); ws4.getCell(`A${r4t}`).value = 'GRAND TOTAL'; ws4.getCell(`A${r4t}`).alignment = { horizontal: 'right' }; ws4.getCell(`A${r4t}`).font = { bold: true }; ws4.getCell(`G${r4t}`).value = summary.persons.length ? { formula: `SUM(G5:G${r4})` } : 0; ws4.getCell(`G${r4t}`).numFmt = rupiahFmt; ws4.getCell(`G${r4t}`).font = { bold: true };
  for (let c = 1; c <= 7; c++) { ws4.getRow(r4t).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCCFBF1' } }; applyThinBorder(ws4.getRow(r4t).getCell(c)); }
  autoFitColumns(ws4, 10, 42); ws4.getColumn(1).width = 6;

  await downloadWorkbook(wb, `Laporan_UPZ_YBSAS_${ym || 'Semua-Periode'}.xlsx`);
  showToast('Laporan Excel 4 sheet berhasil diunduh!');
}

async function exportSinglePersonExcel(person) {
  if (typeof ExcelJS === 'undefined') return showToast('ExcelJS belum siap', 'error');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Riwayat Muzakki');
  const rupiahFmt = '"Rp "#,##0;-"Rp "#,##0;"-"';
  ws.mergeCells('A1:F1'); ws.getCell('A1').value = `${appData.settings.upzName.toUpperCase()} — RIWAYAT ${person.nama.toUpperCase()}`; ws.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF0B663A' } };
  const hRow = ws.getRow(3); ['No', 'Tanggal', 'No. Bukti', 'Kategori', 'Metode', 'Nominal (Rp)'].forEach((h, i) => { const c = hRow.getCell(i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } }; applyThinBorder(c); });
  let r = 3; person.transactions.forEach((t, i) => { r++; const row = ws.getRow(r); row.values = [i + 1, formatDateIndo(t.tanggal), t.noBukti, t.kategori, t.metode || 'Tunai', Number(t.nominal)]; for (let c = 1; c <= 6; c++) applyThinBorder(row.getCell(c)); row.getCell(6).numFmt = rupiahFmt; });
  const rt = r + 1; ws.mergeCells(`A${rt}:E${rt}`); ws.getCell(`A${rt}`).value = 'TOTAL'; ws.getCell(`A${rt}`).alignment = { horizontal: 'right' }; ws.getCell(`A${rt}`).font = { bold: true }; ws.getCell(`F${rt}`).value = { formula: `SUM(F4:F${r})` }; ws.getCell(`F${rt}`).numFmt = rupiahFmt; ws.getCell(`F${rt}`).font = { bold: true };
  autoFitColumns(ws, 8, 30); ws.getColumn(1).width = 6;
  await downloadWorkbook(wb, `Rekap_UPZ_YBSAS_${person.nama.replace(/\s+/g, '_')}.xlsx`);
  showToast(`Rekap Excel ${person.nama} diunduh!`);
}

// ==================== BACKUP, RESTORE & RESET ====================
function backupDataJSON() {
  const blob = new Blob([JSON.stringify(appData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `Backup_UPZ_YBSAS_${todayISO()}.json`; a.click();
  URL.revokeObjectURL(url);
  showToast('Backup JSON diunduh!');
}

function restoreDataJSON(event) {
  const file = event.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = async function (e) {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!Array.isArray(parsed.incomes) || !Array.isArray(parsed.expenses)) throw new Error();
      appData = {
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
        inCategories: parsed.inCategories?.length ? parsed.inCategories : [...DEFAULT_IN_CATEGORIES],
        outCategories: parsed.outCategories?.length ? parsed.outCategories : [...DEFAULT_OUT_CATEGORIES],
        incomes: parsed.incomes,
        expenses: parsed.expenses
      };
      saveDataLocal(); resetFormIn(); resetFormOut();
      if (dbConnected) {
        try { await apiFetch('/api/restore', { method: 'POST', body: JSON.stringify(appData) }); } catch { /* ignore */ }
      }
      showToast('Data berhasil dipulihkan!');
    } catch { showToast('Format JSON tidak valid.', 'error'); }
  };
  reader.readAsText(file);
  event.target.value = '';
}

function requestClearAllTransactions() {
  openConfirmModal('Kosongkan Transaksi', 'Hapus semua transaksi pemasukan & pengeluaran? (Kategori & Pengaturan tetap aman)', 'Kosongkan', async () => {
    appData.incomes = []; appData.expenses = [];
    saveDataLocal(); resetFormIn(); resetFormOut();
    if (dbConnected) {
      try { await apiFetch('/api/clear-transactions', { method: 'POST' }); } catch { /* ignore */ }
    }
    showToast('Semua transaksi dikosongkan!', 'warn');
  });
}

function requestLoadDemoData() {
  openConfirmModal('Muat Data Contoh', 'Ganti transaksi saat ini dengan data contoh UPZ YBSAS?', 'Muat Contoh', async () => {
    const demo = createDemoTransactions();
    appData.inCategories = [...DEFAULT_IN_CATEGORIES];
    appData.outCategories = [...DEFAULT_OUT_CATEGORIES];
    appData.incomes = demo.incomes;
    appData.expenses = demo.expenses;
    saveDataLocal(); resetFormIn(); resetFormOut();
    if (dbConnected) {
      try { await apiFetch('/api/restore', { method: 'POST', body: JSON.stringify(appData) }); } catch { /* ignore */ }
    }
    showToast('Data contoh dimuat!');
  });
}

// ==================== PWA INSTALL & SERVICE WORKER ====================
let deferredInstallPrompt = null;

function isStandalonePwa() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function isIosDevice() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent) && !window.MSStream;
}

function updatePwaInstallUI() {
  const heroBtn = document.getElementById('btnInstallHero');
  const settingsBtn = document.getElementById('btnInstallSettings');
  const badge = document.getElementById('pwaStatusBadge');
  const desc = document.getElementById('pwaStatusDesc');

  if (isStandalonePwa()) {
    if (heroBtn) heroBtn.classList.add('hidden');
    if (settingsBtn) settingsBtn.classList.add('hidden');
    if (badge) { badge.textContent = 'Sudah Terpasang'; badge.className = 'badge badge-green'; }
    if (desc) desc.textContent = 'UPZ YBSAS sedang berjalan sebagai aplikasi terpasang (mode standalone).';
    return;
  }

  if (deferredInstallPrompt || isIosDevice()) {
    if (heroBtn) heroBtn.classList.remove('hidden');
  }
}

async function triggerPwaInstall() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    if (outcome === 'accepted') {
      showToast('UPZ YBSAS berhasil dipasang!');
      updatePwaInstallUI();
    }
    return;
  }
  openModal('modalInstallGuide');
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  updatePwaInstallUI();
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  updatePwaInstallUI();
  showToast('Aplikasi UPZ YBSAS siap digunakan dari layar utama!');
});

function registerServiceWorker() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

// ==================== INITIALIZATION ====================
window.addEventListener('DOMContentLoaded', () => {
  initLocalData();
  document.getElementById('rekapMonthPicker').value = currentMonthISO();
  updateClock();
  populateCategorySelects();
  resetFormIn();
  resetFormOut();
  refreshAllViews();

  // Support PWA shortcut deep-link (?tab=pemasukan, ?tab=pengeluaran, ?tab=rekapbulan)
  const params = new URLSearchParams(window.location.search);
  const startTab = params.get('tab');
  if (startTab && TAB_META[startTab]) {
    switchTab(startTab);
  }

  registerServiceWorker();
  updatePwaInstallUI();

  // Attempt live sync with Cloudflare D1 API
  syncWithCloudflare(false);
});

