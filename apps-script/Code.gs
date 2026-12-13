/**
 * ============================================
 *  BACKEND PERPUSTAKAAN - Google Apps Script
 *  Perpustakaan FAH UIN Sunan Gunung Djati
 * ============================================
 * SATU FILE SAJA. Kalau di project masih ada Setup.gs, HAPUS (isinya sudah digabung ke sini;
 * kalau dua-duanya ada, muncul error "Identifier has already been declared").
 *
 * Cara pakai:
 * 1. setupSheet()  → jalankan sekali dari editor (aman diulang, data tidak dobel).
 * 2. tesApi()      → jalankan dari editor untuk mengecek daftar buku sebelum deploy.
 * 3. Terapkan sebagai Aplikasi web (Jalankan sebagai: Saya, Akses: Siapa saja).
 *
 * Publik:
 *   GET  ?action=list                         → { status, data: [buku...] }
 *
 * Admin (POST, body JSON, Content-Type: text/plain, wajib "pin"):
 *   login   { pin }
 *   create  { pin, buku: {...}, sampul: { fileName, mimeType, base64 } }   sampul wajib
 *   update  { pin, id, buku: {...}, sampul?: {...} }                       sampul opsional (ganti sampul)
 *   delete  { pin, id }
 *
 * Isi "buku": judul, penulis, penerbit, tahun, isbn, kategori, sinopsis, status.
 * Semua respons: { status: 'success' | 'error' | 'unauthorized', message?, data? }
 *
 * Kolom sheet "Buku":
 * A ID | B Judul | C Penulis | D Penerbit | E Tahun | F ISBN | G Kategori | H Sinopsis
 * I Sampul URL | J Sampul File ID | K Status | L Dibuat | M Diubah
 * - ID: uuid, bukan nomor baris (nomor baris bergeser saat ada yang dihapus).
 * - Sampul URL: link gambar untuk <img> (thumbnail Drive, atau path lokal "assets/buku/..." untuk buku awal).
 * - Sampul File ID: ID file Drive, dipakai untuk membuang sampul lama. Kosong = bukan dari Drive.
 *
 * Script Properties:
 *   ADMIN_PIN        (wajib, isi manual)  PIN halaman admin.
 *   COVER_FOLDER_ID  (otomatis dari setupSheet) folder Drive untuk sampul.
 *   SPREADSHEET_ID   (otomatis dari setupSheet) cadangan kalau spreadsheet aktif tidak terbaca.
 */

// ========== KONFIGURASI & SETUP SHEET ==========

const BOOK_SHEET = 'Buku';
const BOOK_HEADERS = [
  'ID', 'Judul', 'Penulis', 'Penerbit', 'Tahun', 'ISBN', 'Kategori', 'Sinopsis',
  'Sampul URL', 'Sampul File ID', 'Status', 'Dibuat', 'Diubah'
];
// Harus sama dengan KATEGORI di js/config.js. Setelah diubah: tempel ulang, jalankan setupSheet()
// (memperbarui dropdown di sheet), lalu deploy versi baru.
const KATEGORI_LIST = [
  'Fiksi', 'Nonfiksi', 'Sastra', 'Bahasa', 'Sejarah', 'Agama & Studi Islam', 'Filsafat',
  'Politik', 'Sosial & Budaya', 'Sains', 'Pengembangan Diri', 'Referensi', 'Umum'
];
const STATUS_LIST = ['Tersedia', 'Dipinjam'];
const COVER_FOLDER_NAME = 'Sampul Buku - Perpustakaan FAH';

// Buku yang sekarang sudah tampil di katalog index.html. Penerbit & ISBN sengaja dikosongkan
// (belum ada datanya), bisa dilengkapi nanti lewat halaman admin.
const SEED_BOOKS = [
  { judul: 'Laut Bercerita', penulis: 'Leila S. Chudori', tahun: 2017, kategori: 'Fiksi',
    sinopsis: 'Novel tentang para aktivis mahasiswa yang hilang pada akhir masa Orde Baru dan keluarga yang ditinggalkan.',
    sampul: 'assets/buku/laut-bercerita.jpg' },
  { judul: 'Sapiens', penulis: 'Yuval Noah Harari', tahun: 2014, kategori: 'Sains',
    sinopsis: 'Riwayat singkat umat manusia, dari revolusi kognitif hingga dunia modern.',
    sampul: 'assets/buku/sapiens.jpg' },
  { judul: 'Sejarah Indonesia Modern', penulis: 'M. C. Ricklefs', tahun: 2008, kategori: 'Sejarah',
    sinopsis: 'Rujukan sejarah Indonesia sejak kedatangan Islam hingga masa kini.',
    sampul: 'assets/buku/sejarah-indonesia.jpg' },
  { judul: 'Atomic Habits', penulis: 'James Clear', tahun: 2018, kategori: 'Pengembangan Diri',
    sinopsis: 'Panduan membangun kebiasaan baik dan menghentikan kebiasaan buruk lewat perubahan kecil.',
    sampul: 'assets/buku/atomic-habits.jpg' }
];

function setupSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Script ini harus dibuka dari spreadsheet: Extensions → Apps Script.');
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());
  let sheet = ss.getSheetByName(BOOK_SHEET);
  if (!sheet) sheet = ss.insertSheet(BOOK_SHEET);

  // Header
  const width = BOOK_HEADERS.length;
  sheet.getRange(1, 1, 1, width).setValues([BOOK_HEADERS])
    .setFontWeight('bold').setBackground('#1f3a2e').setFontColor('#ffffff');
  sheet.setFrozenRows(1);

  // Format kolom (baris 2 sampai bawah)
  const rows = sheet.getMaxRows() - 1;
  sheet.getRange(2, 5, rows, 1).setNumberFormat('0');             // Tahun
  sheet.getRange(2, 6, rows, 1).setNumberFormat('@');             // ISBN sebagai teks (nol di depan tidak hilang)
  sheet.getRange(2, 12, rows, 2).setNumberFormat('dd/mm/yyyy hh:mm'); // Dibuat, Diubah
  sheet.getRange(2, 8, rows, 1).setWrap(true);                    // Sinopsis

  // Dropdown Kategori & Status
  sheet.getRange(2, 7, rows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(KATEGORI_LIST, true).setAllowInvalid(false).build());
  sheet.getRange(2, 11, rows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(STATUS_LIST, true).setAllowInvalid(false).build());

  // Lebar kolom biar enak dibaca
  const widths = [90, 220, 160, 150, 60, 140, 130, 320, 220, 140, 90, 130, 130];
  widths.forEach(function (w, i) { sheet.setColumnWidth(i + 1, w); });

  // Isi awal hanya kalau sheet masih kosong
  let seeded = 0;
  if (sheet.getLastRow() < 2) {
    const now = new Date();
    const data = SEED_BOOKS.map(function (b) {
      return [Utilities.getUuid(), b.judul, b.penulis, '', b.tahun, '', b.kategori, b.sinopsis,
        b.sampul, '', 'Tersedia', now, now];
    });
    sheet.getRange(2, 1, data.length, width).setValues(data);
    seeded = data.length;
  }

  const folderId = setupCoverFolder_();

  // Hapus "Sheet1" bawaan kalau masih kosong
  const def = ss.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);

  const pinSet = !!PropertiesService.getScriptProperties().getProperty('ADMIN_PIN');
  Logger.log('Sheet "' + BOOK_SHEET + '" siap. ' + (seeded
    ? 'Buku awal ditambahkan: ' + seeded + '.'
    : 'Sheet sudah berisi data, buku awal tidak ditambahkan lagi.'));
  Logger.log('Folder sampul: https://drive.google.com/drive/folders/%s', folderId);
  Logger.log(pinSet ? 'ADMIN_PIN sudah diatur.' :
    'ADMIN_PIN BELUM diatur: Project Settings → Script Properties → tambah ADMIN_PIN.');
}

/** Membuat (atau memakai ulang) folder Drive untuk sampul, ID-nya disimpan di Script Properties. */
function setupCoverFolder_() {
  const props = PropertiesService.getScriptProperties();
  let folder = null;
  const savedId = props.getProperty('COVER_FOLDER_ID');
  if (savedId) {
    try { folder = DriveApp.getFolderById(savedId); } catch (e) { folder = null; }
  }
  if (!folder || folder.isTrashed()) {
    folder = DriveApp.createFolder(COVER_FOLDER_NAME);
    props.setProperty('COVER_FOLDER_ID', folder.getId());
  }
  // Sampul harus bisa dilihat publik supaya tampil di katalog.
  try {
    folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    Logger.log('Gagal membuat folder publik (akun kampus kadang memblokir): %s', e.message);
  }
  return folder.getId();
}

/** Jalankan dari editor untuk mengecek API tanpa deploy. Error asli langsung tampil di log. */
function tesApi() {
  const props = PropertiesService.getScriptProperties();
  Logger.log('ADMIN_PIN: ' + (props.getProperty('ADMIN_PIN') ? 'ada' : 'BELUM diatur'));
  Logger.log('COVER_FOLDER_ID: ' + (props.getProperty('COVER_FOLDER_ID') || 'BELUM ada, jalankan setupSheet()'));
  Logger.log('SPREADSHEET_ID: ' + (props.getProperty('SPREADSHEET_ID') || 'BELUM ada, jalankan setupSheet()'));
  const books = listBooks_();
  Logger.log('Jumlah buku: ' + books.length);
  books.forEach(function (b) { Logger.log('- ' + b.judul + ' (' + b.kategori + ', ' + b.tahun + ')'); });
}

// ========== API ==========

const MAX_COVER_BYTES = 5 * 1024 * 1024;
const COVER_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_LEN = { judul: 200, penulis: 150, penerbit: 150, sinopsis: 3000 };

// ---------- ROUTER ----------

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = params.action || 'list';
    if (action === 'list') return json_({ status: 'success', data: listBooks_() });
    return json_({ status: 'error', message: 'Aksi tidak dikenal' });
  } catch (err) {
    console.error(err);
    return json_({ status: 'error', message: 'Terjadi kesalahan di server' });
  }
}

function doPost(e) {
  try {
    let data;
    try {
      data = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return json_({ status: 'error', message: 'Format data tidak valid' });
    }

    if (!isPinValid_(data.pin)) {
      Utilities.sleep(1000); // memperlambat percobaan menebak PIN
      return json_({ status: 'unauthorized', message: 'PIN salah' });
    }

    switch (data.action) {
      case 'login': return json_({ status: 'success' });
      case 'create': return json_(createBook_(data));
      case 'update': return json_(updateBook_(data));
      case 'delete': return json_(deleteBook_(data));
      default: return json_({ status: 'error', message: 'Aksi tidak dikenal' });
    }
  } catch (err) {
    if (err instanceof UserError_) return json_({ status: 'error', message: err.message });
    console.error(err);
    return json_({ status: 'error', message: 'Terjadi kesalahan di server' });
  }
}

// ---------- READ ----------

function listBooks_() {
  const rows = getBookSheet_().getDataRange().getValues();
  const c = col_();
  const list = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r[c.ID]) continue; // baris kosong / tanpa ID dilewati
    list.push(rowToBook_(r, c));
  }
  return list;
}

function rowToBook_(r, c) {
  return {
    id: String(r[c.ID]),
    judul: String(r[c.JUDUL]),
    penulis: String(r[c.PENULIS]),
    penerbit: String(r[c.PENERBIT]),
    tahun: r[c.TAHUN] === '' ? '' : Number(r[c.TAHUN]),
    isbn: String(r[c.ISBN]),
    kategori: String(r[c.KATEGORI]),
    sinopsis: String(r[c.SINOPSIS]),
    sampul: String(r[c.SAMPUL_URL]),
    status: String(r[c.STATUS] || 'Tersedia'),
    dibuat: toIso_(r[c.DIBUAT]),
    diubah: toIso_(r[c.DIUBAH])
  };
}

// ---------- CREATE ----------

function createBook_(data) {
  const v = validateBook_(data.buku);
  if (v.error) return { status: 'error', message: v.error };

  const cover = validateCover_(data.sampul);
  if (!cover) return { status: 'error', message: 'Sampul buku wajib diunggah' };
  if (cover.error) return { status: 'error', message: cover.error };

  // Upload di luar lock (lambat), lalu tulis ke sheet di dalam lock.
  const file = uploadCover_(cover);
  try {
    return withLock_(function () {
      const sheet = getBookSheet_();
      const rows = sheet.getDataRange().getValues();
      const c = col_();
      if (v.book.isbn && findIsbn_(rows, c, v.book.isbn, null) !== -1) {
        throw new UserError_('ISBN ' + v.book.isbn + ' sudah terdaftar');
      }

      const now = new Date();
      const row = new Array(BOOK_HEADERS.length).fill('');
      row[c.ID] = Utilities.getUuid();
      fillRow_(row, c, v.book);
      row[c.SAMPUL_URL] = file.url;
      row[c.SAMPUL_ID] = file.id;
      row[c.DIBUAT] = now;
      row[c.DIUBAH] = now;
      sheet.appendRow(row);
      return { status: 'success', message: 'Buku berhasil ditambahkan', data: rowToBook_(row, c) };
    });
  } catch (err) {
    trashFile_(file.id); // sheet gagal ditulis → jangan tinggalkan file yatim di Drive
    if (err instanceof UserError_) return { status: 'error', message: err.message };
    throw err;
  }
}

// ---------- UPDATE ----------

function updateBook_(data) {
  const id = String(data.id || '').trim();
  if (!id) return { status: 'error', message: 'ID buku tidak ada' };

  const v = validateBook_(data.buku);
  if (v.error) return { status: 'error', message: v.error };

  const cover = validateCover_(data.sampul); // opsional
  if (cover && cover.error) return { status: 'error', message: cover.error };

  const file = cover ? uploadCover_(cover) : null;
  let oldFileId = '';
  try {
    const result = withLock_(function () {
      const sheet = getBookSheet_();
      const rows = sheet.getDataRange().getValues();
      const c = col_();
      const index = findById_(rows, c, id);
      if (index === -1) throw new UserError_('Buku tidak ditemukan (mungkin sudah dihapus)');
      if (v.book.isbn && findIsbn_(rows, c, v.book.isbn, index) !== -1) {
        throw new UserError_('ISBN ' + v.book.isbn + ' sudah dipakai buku lain');
      }

      const row = rows[index].slice();
      fillRow_(row, c, v.book);
      if (file) {
        oldFileId = String(row[c.SAMPUL_ID] || '');
        row[c.SAMPUL_URL] = file.url;
        row[c.SAMPUL_ID] = file.id;
      }
      row[c.DIUBAH] = new Date();
      sheet.getRange(index + 1, 1, 1, row.length).setValues([row]);
      return { status: 'success', message: 'Data buku berhasil diperbarui', data: rowToBook_(row, c) };
    });
    if (oldFileId) trashFile_(oldFileId); // sampul lama dibuang setelah data baru tersimpan
    return result;
  } catch (err) {
    if (file) trashFile_(file.id);
    if (err instanceof UserError_) return { status: 'error', message: err.message };
    throw err;
  }
}

// ---------- DELETE ----------

function deleteBook_(data) {
  const id = String(data.id || '').trim();
  if (!id) return { status: 'error', message: 'ID buku tidak ada' };

  let fileId = '';
  let judul = '';
  const found = withLock_(function () {
    const sheet = getBookSheet_();
    const rows = sheet.getDataRange().getValues();
    const c = col_();
    const index = findById_(rows, c, id);
    if (index === -1) return false;
    fileId = String(rows[index][c.SAMPUL_ID] || '');
    judul = String(rows[index][c.JUDUL]);
    sheet.deleteRow(index + 1);
    return true;
  });
  if (!found) return { status: 'error', message: 'Buku tidak ditemukan (mungkin sudah dihapus)' };

  if (fileId) trashFile_(fileId);
  return { status: 'success', message: '"' + judul + '" berhasil dihapus' };
}

// ---------- VALIDASI ----------

function validateBook_(b) {
  if (!b || typeof b !== 'object') return { error: 'Data buku tidak ada' };

  const judul = cleanText_(b.judul);
  const penulis = cleanText_(b.penulis);
  const penerbit = cleanText_(b.penerbit);
  const sinopsis = cleanMultiline_(b.sinopsis);
  const kategori = cleanText_(b.kategori);
  const status = cleanText_(b.status) || 'Tersedia';
  const isbn = cleanText_(b.isbn).toUpperCase();
  const tahunStr = cleanText_(b.tahun);
  const maxTahun = new Date().getFullYear() + 1;

  if (!judul) return { error: 'Judul buku wajib diisi' };
  if (!penulis) return { error: 'Penulis wajib diisi' };
  if (!penerbit) return { error: 'Penerbit wajib diisi' };
  if (judul.length > MAX_LEN.judul) return { error: 'Judul terlalu panjang (maks ' + MAX_LEN.judul + ' karakter)' };
  if (penulis.length > MAX_LEN.penulis) return { error: 'Nama penulis terlalu panjang' };
  if (penerbit.length > MAX_LEN.penerbit) return { error: 'Nama penerbit terlalu panjang' };
  if (sinopsis.length > MAX_LEN.sinopsis) return { error: 'Sinopsis terlalu panjang (maks ' + MAX_LEN.sinopsis + ' karakter)' };

  if (!/^\d{4}$/.test(tahunStr)) return { error: 'Tahun terbit harus 4 digit angka' };
  const tahun = Number(tahunStr);
  if (tahun < 1000 || tahun > maxTahun) return { error: 'Tahun terbit harus antara 1000 dan ' + maxTahun };

  if (KATEGORI_LIST.indexOf(kategori) === -1) return { error: 'Kategori harus salah satu dari: ' + KATEGORI_LIST.join(', ') };
  if (STATUS_LIST.indexOf(status) === -1) return { error: 'Status harus Tersedia atau Dipinjam' };

  // ISBN opsional (4 buku awal belum punya), tapi kalau diisi harus 10 atau 13 digit.
  if (isbn) {
    if (!/^[0-9X\- ]+$/.test(isbn)) return { error: 'ISBN hanya boleh berisi angka, tanda hubung, dan X' };
    const digits = isbnDigits_(isbn);
    if (digits.length !== 10 && digits.length !== 13) return { error: 'ISBN harus 10 atau 13 digit' };
  }

  return {
    book: {
      judul: safeText_(judul), penulis: safeText_(penulis), penerbit: safeText_(penerbit),
      tahun: tahun, isbn: isbn, kategori: kategori, sinopsis: safeText_(sinopsis), status: status
    }
  };
}

/** null = tidak ada sampul dikirim; { error } = sampul tidak valid; selain itu data siap diunggah. */
function validateCover_(s) {
  if (!s || !s.base64) return null;
  const mime = String(s.mimeType || '').toLowerCase();
  if (COVER_MIME.indexOf(mime) === -1) return { error: 'Sampul harus berupa gambar JPG, PNG, WEBP, atau GIF' };

  let b64 = String(s.base64);
  if (b64.indexOf(',') !== -1) b64 = b64.split(',')[1]; // buang prefix "data:image/...;base64,"
  if (Math.floor(b64.length * 3 / 4) > MAX_COVER_BYTES) return { error: 'Ukuran sampul maksimal 5MB' };

  let bytes;
  try {
    bytes = Utilities.base64Decode(b64);
  } catch (e) {
    return { error: 'Data gambar rusak' };
  }
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[mime];
  const base = String(s.fileName || 'sampul').replace(/\.[^.]*$/, '').replace(/[^\w\-]+/g, '_').slice(0, 60) || 'sampul';
  return { bytes: bytes, mime: mime, name: Date.now() + '_' + base + '.' + ext };
}

// ---------- DRIVE ----------

function uploadCover_(cover) {
  const folderId = PropertiesService.getScriptProperties().getProperty('COVER_FOLDER_ID');
  if (!folderId) throw new Error('COVER_FOLDER_ID belum diatur, jalankan setupSheet()');
  const folder = DriveApp.getFolderById(folderId);
  const file = folder.createFile(Utilities.newBlob(cover.bytes, cover.mime, cover.name));
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    console.warn('Gagal set sharing file sampul: ' + e.message);
  }
  const id = file.getId();
  // Link lh3 bisa dipasang langsung di <img> situs lain. Link drive.google.com/thumbnail
  // diblokir Chrome (ERR_BLOCKED_BY_ORB) kalau permintaannya membawa referrer.
  return { id: id, url: 'https://lh3.googleusercontent.com/d/' + id + '=w800' };
}

function trashFile_(fileId) {
  if (!fileId) return;
  try {
    DriveApp.getFileById(fileId).setTrashed(true);
  } catch (e) {
    console.warn('Gagal membuang file sampul ' + fileId + ': ' + e.message);
  }
}

// ---------- UTIL ----------

function UserError_(message) {
  this.message = message;
}

function col_() {
  // Dibangun saat dipanggil (bukan di top-level) supaya tidak bergantung urutan file Setup.gs / Code.gs.
  const h = BOOK_HEADERS;
  return {
    ID: h.indexOf('ID'), JUDUL: h.indexOf('Judul'), PENULIS: h.indexOf('Penulis'),
    PENERBIT: h.indexOf('Penerbit'), TAHUN: h.indexOf('Tahun'), ISBN: h.indexOf('ISBN'),
    KATEGORI: h.indexOf('Kategori'), SINOPSIS: h.indexOf('Sinopsis'),
    SAMPUL_URL: h.indexOf('Sampul URL'), SAMPUL_ID: h.indexOf('Sampul File ID'),
    STATUS: h.indexOf('Status'), DIBUAT: h.indexOf('Dibuat'), DIUBAH: h.indexOf('Diubah')
  };
}

function fillRow_(row, c, b) {
  row[c.JUDUL] = b.judul;
  row[c.PENULIS] = b.penulis;
  row[c.PENERBIT] = b.penerbit;
  row[c.TAHUN] = b.tahun;
  row[c.ISBN] = b.isbn;
  row[c.KATEGORI] = b.kategori;
  row[c.SINOPSIS] = b.sinopsis;
  row[c.STATUS] = b.status;
}

function getBookSheet_() {
  let ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    const ssId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
    if (!ssId) throw new Error('Spreadsheet tidak terbaca dan SPREADSHEET_ID belum ada, jalankan setupSheet()');
    ss = SpreadsheetApp.openById(ssId);
  }
  const sheet = ss.getSheetByName(BOOK_SHEET);
  if (!sheet) throw new Error('Sheet "' + BOOK_SHEET + '" tidak ada, jalankan setupSheet()');
  return sheet;
}

function findById_(rows, c, id) {
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][c.ID]) === id) return i;
  }
  return -1;
}

function findIsbn_(rows, c, isbn, exceptIndex) {
  const target = isbnDigits_(isbn);
  for (let i = 1; i < rows.length; i++) {
    if (i === exceptIndex) continue;
    if (isbnDigits_(rows[i][c.ISBN]) === target) return i;
  }
  return -1;
}

function isbnDigits_(v) {
  return String(v || '').toUpperCase().replace(/[^0-9X]/g, '');
}

function isPinValid_(pin) {
  const saved = PropertiesService.getScriptProperties().getProperty('ADMIN_PIN');
  return !!saved && String(pin || '') === saved;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new UserError_('Server sedang sibuk, coba lagi sebentar');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function cleanText_(v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
}

function cleanMultiline_(v) {
  return String(v == null ? '' : v)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Anti formula injection: teks yang diawali = + - @ diberi apostrof supaya tidak dieksekusi Sheets. */
function safeText_(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function toIso_(v) {
  return v instanceof Date ? v.toISOString() : String(v || '');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
