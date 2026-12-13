// URL Web App Google Apps Script (backend: apps-script/Code.gs).
// Kalau deployment diperbarui lewat "Kelola deployment → Versi baru", URL ini tidak berubah.
const API_URL = 'https://script.google.com/macros/s/AKfycbyoOnWJRRGucScndEhvEQAoKEB9Xp9Oz0CcFBWRk7-86gOQqUyy3BbMX-EsmgTgKBWj/exec';

// Daftar kategori buku. Dipakai halaman admin (pilihan kategori) dan katalog index (tombol filter).
//   nama  : teks yang disimpan di Google Sheets
//   kelas : class CSS di kartu buku
//   label : teks tombol/tag di katalog (opsional, default = nama)
// Kalau menambah/mengganti kategori, samakan juga KATEGORI_LIST di apps-script/Code.gs
// (server menolak kategori yang tidak ada di sana), lalu jalankan setupSheet() sekali.
const KATEGORI = [
  { nama: 'Fiksi', kelas: 'fiksi' },
  { nama: 'Nonfiksi', kelas: 'nonfiksi' },
  { nama: 'Sastra', kelas: 'sastra' },
  { nama: 'Bahasa', kelas: 'bahasa' },
  { nama: 'Sejarah', kelas: 'sejarah' },
  { nama: 'Agama & Studi Islam', kelas: 'agama' },
  { nama: 'Filsafat', kelas: 'filsafat' },
  { nama: 'Politik', kelas: 'politik' },
  { nama: 'Sosial & Budaya', kelas: 'sosial' },
  { nama: 'Sains', kelas: 'sains' },
  { nama: 'Pengembangan Diri', kelas: 'diri', label: 'Pengembangan diri' },
  { nama: 'Referensi', kelas: 'referensi' },
  { nama: 'Umum', kelas: 'umum' }
];
