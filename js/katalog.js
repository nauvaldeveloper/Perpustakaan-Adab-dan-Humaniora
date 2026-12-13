/* ==================================================
   KATALOG DINAMIS (bagian "Jelajahi Rak Kami")
   Mengambil daftar buku dari Google Sheets (API di js/config.js) lalu
   mengganti kartu statis di HTML. Kalau API gagal, kartu statis tetap tampil.

   Tombol filter kategori dibuat dari KATEGORI di js/config.js dan filternya
   dijalankan JS (bersama pencarian & jumlah hasil). Tampilan tombol tetap
   memakai gaya .chips milik ORANG 4. Tanpa JS, filter CSS 4 kategori di
   index.html tetap berfungsi untuk kartu cadangan.
   ================================================== */
(function () {
  'use strict';

  const CACHE_KEY = 'perpus_katalog_cache';
  const DAFTAR = typeof KATEGORI === 'undefined' ? [] : KATEGORI;
  const KATEGORI_CLASS = {};
  const KATEGORI_LABEL = {};
  DAFTAR.forEach(function (k) {
    KATEGORI_CLASS[k.nama] = k.kelas;
    KATEGORI_LABEL[k.nama] = k.label || k.nama;
  });

  const katalog = document.getElementById('katalog');
  if (!katalog) return;
  const grid = katalog.querySelector('.grid-buku');
  const cari = document.getElementById('cari');
  const chips = katalog.querySelector('.chips');
  const teksHasil = katalog.querySelectorAll('.jumlah-hasil span');
  let kategoriAktif = 'semua';

  if (chips && DAFTAR.length) buatFilter();

  // Pesan kalau tidak ada buku yang cocok
  const kosong = document.createElement('p');
  kosong.className = 'katalog-kosong';
  kosong.hidden = true;
  grid.after(kosong);

  // ---------- Ambil data ----------

  // Tampilkan data terakhir dulu (instan), lalu perbarui dari server.
  const cached = readCache();
  if (cached) render(cached);

  fetch(API_URL + '?action=list', { cache: 'no-store' })
    .then(function (res) { return res.json(); })
    .then(function (json) {
      if (json.status !== 'success' || !Array.isArray(json.data)) throw new Error(json.message || 'Data tidak valid');
      writeCache(json.data);
      render(json.data);
    })
    .catch(function (err) {
      // Kartu statis / cache tetap tampil, cukup dicatat di console.
      console.warn('Katalog: gagal memuat data dari server.', err);
      update();
    });

  // ---------- Render ----------

  function render(books) {
    const cards = books.slice().reverse().map(buildCard); // buku terbaru tampil paling depan
    grid.replaceChildren.apply(grid, cards);
    update();
  }

  function buildCard(b) {
    const article = document.createElement('article');
    article.className = 'kartu-buku ' + (KATEGORI_CLASS[b.kategori] || 'lainnya');
    // teks yang dicari (judul, penulis, penerbit, kategori, sinopsis, ISBN)
    article.dataset.cari = [b.judul, b.penulis, b.penerbit, b.kategori, b.sinopsis, b.isbn].join(' ').toLowerCase();

    const src = safeImageSrc(b.sampul);
    if (src) {
      const img = document.createElement('img');
      // referrerPolicy & loading harus dipasang SEBELUM src (request gambar mulai saat src diisi).
      // Tanpa no-referrer, link thumbnail Drive diblokir Chrome (ERR_BLOCKED_BY_ORB).
      img.referrerPolicy = 'no-referrer';
      img.loading = 'lazy';
      img.alt = 'Sampul buku ' + b.judul;
      img.width = 298;
      img.height = 191;
      img.addEventListener('error', function () { img.replaceWith(placeholder()); });
      img.src = src;
      article.append(img);
    } else {
      article.append(placeholder());
    }

    const isi = document.createElement('div');
    isi.className = 'kartu-buku-isi';

    const tag = el('span', 'tag', KATEGORI_LABEL[b.kategori] || b.kategori);
    const judul = el('h3', '', b.judul);
    const penulis = el('p', 'penulis', b.penulis);

    const info = el('div', 'info-buku');
    const dipinjam = b.status === 'Dipinjam';
    info.append(
      el('span', '', b.tahun ? 'Terbit ' + b.tahun : ''),
      el('span', dipinjam ? 'dipinjam' : 'tersedia', dipinjam ? 'Dipinjam' : 'Tersedia')
    );

    const rincian = el('details', 'rincian');
    rincian.append(el('summary', '', 'Lihat rincian'));
    rincian.append(el('p', '', b.sinopsis || 'Belum ada sinopsis untuk buku ini.'));
    const detail = [];
    if (b.penerbit) detail.push('Penerbit: ' + b.penerbit);
    if (b.isbn) detail.push('ISBN: ' + b.isbn);
    if (detail.length) rincian.append(el('p', 'rincian-meta', detail.join(' · ')));

    isi.append(tag, judul, penulis, info, rincian);
    article.append(isi);
    return article;
  }

  function placeholder() {
    return el('div', 'sampul-kosong', 'Sampul belum tersedia');
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /** Hanya link https atau file lokal di assets/ yang boleh jadi src gambar. */
  function safeImageSrc(src) {
    src = String(src || '');
    return /^https:\/\//.test(src) || /^assets\/[\w\-./]+$/.test(src) ? src : '';
  }

  // ---------- Filter kategori ----------

  /** Ganti radio + label statis (4 kategori) dengan tombol untuk semua kategori. */
  function buatFilter() {
    katalog.querySelectorAll('input.filter[name="kategori"]').forEach(function (r) { r.remove(); });

    const pilihan = [{ kelas: 'semua', label: 'Semua' }].concat(DAFTAR);
    chips.setAttribute('role', 'radiogroup');
    chips.setAttribute('aria-label', 'Filter kategori');
    chips.replaceChildren.apply(chips, pilihan.map(function (k) {
      const label = document.createElement('label');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'kategori';
      radio.value = k.kelas;
      radio.className = 'tersembunyi filter';
      radio.checked = k.kelas === 'semua';
      radio.addEventListener('change', function () {
        kategoriAktif = radio.value;
        chips.querySelectorAll('label').forEach(function (l) { l.classList.toggle('aktif', l === label); });
        update();
      });
      label.append(radio, k.label || k.nama);
      if (radio.checked) label.classList.add('aktif');
      return label;
    }));

    // Pemilih teks "x buku ditemukan" di style.css bergantung pada radio #f-semua yang sudah
    // dihapus; cukup tampilkan satu teks saja.
    teksHasil.forEach(function (span, i) { span.hidden = i > 0; });
  }

  // ---------- Pencarian & jumlah hasil ----------

  if (cari) cari.addEventListener('input', update);
  // Radio statis (kalau buatFilter tidak jalan) tetap memakai filter CSS; JS cukup menghitung.
  katalog.querySelectorAll('input.filter[id^="f-"]').forEach(function (r) {
    r.addEventListener('change', function () { kategoriAktif = r.id.replace(/^f-/, ''); update(); });
  });
  update(); // pencarian langsung jalan untuk kartu statis / cache sambil menunggu server

  function update() {
    const q = cari ? cari.value.trim().toLowerCase() : '';
    const kat = kategoriAktif;

    let jumlah = 0;
    grid.querySelectorAll('.kartu-buku').forEach(function (card) {
      // kartu statis (tanpa data-cari) dicari dari teksnya
      const teks = card.dataset.cari || card.textContent.toLowerCase();
      const cocokCari = !q || teks.indexOf(q) !== -1;
      const cocokKategori = kat === 'semua' || card.classList.contains(kat);
      card.hidden = !(cocokCari && cocokKategori);
      if (cocokCari && cocokKategori) jumlah++;
    });

    // CSS memilih span mana yang tampil; isinya disamakan.
    teksHasil.forEach(function (span) { span.textContent = jumlah + ' buku ditemukan'; });

    kosong.hidden = jumlah > 0;
    kosong.textContent = q
      ? 'Tidak ada buku yang cocok dengan "' + cari.value.trim() + '".'
      : 'Belum ada buku di kategori ini.';
  }

  // ---------- Cache ----------

  function readCache() {
    try {
      const data = JSON.parse(localStorage.getItem(CACHE_KEY));
      return Array.isArray(data) ? data : null;
    } catch (e) {
      return null;
    }
  }

  function writeCache(data) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (e) { /* penyimpanan penuh / diblokir */ }
  }
})();
