/* ==================================================
   ADMIN KOLEKSI BUKU
   Backend: Google Apps Script (apps-script/Code.gs), URL di js/config.js.
   Semua data dari server ditampilkan lewat textContent (anti XSS).
   ================================================== */
(function () {
  'use strict';

  const PIN_KEY = 'perpus_admin_pin';
  const MAX_FILE_BYTES = 10 * 1024 * 1024; // file asli; setelah dikecilkan jauh di bawah batas server (5MB)
  const MAX_COVER_SIDE = 900;              // sisi terpanjang sampul setelah dikecilkan (px)

  const $ = function (id) { return document.getElementById(id); };

  const el = {
    layarLogin: $('layarLogin'), layarDashboard: $('layarDashboard'),
    formLogin: $('formLogin'), pin: $('pin'), tombolLogin: $('tombolLogin'), errorLogin: $('errorLogin'),
    tombolKeluar: $('tombolKeluar'), tombolTambah: $('tombolTambah'), tombolMuat: $('tombolMuat'),
    cari: $('cari'), filterKategori: $('filterKategori'), filterStatus: $('filterStatus'),
    infoHasil: $('infoHasil'), isiTabel: $('isiTabel'), pesanKosong: $('pesanKosong'),
    statTotal: $('statTotal'), statTersedia: $('statTersedia'), statDipinjam: $('statDipinjam'),
    dialogForm: $('dialogForm'), formBuku: $('formBuku'), judulForm: $('judulForm'),
    fJudul: $('fJudul'), fPenulis: $('fPenulis'), fPenerbit: $('fPenerbit'), fTahun: $('fTahun'),
    fIsbn: $('fIsbn'), fKategori: $('fKategori'), fStatus: $('fStatus'), fSinopsis: $('fSinopsis'),
    fSampul: $('fSampul'), labelSampul: $('labelSampul'), catatanSampul: $('catatanSampul'),
    pratinjau: $('pratinjau'), tombolSimpan: $('tombolSimpan'), errorForm: $('errorForm'),
    dialogHapus: $('dialogHapus'), hapusJudul: $('hapusJudul'), tombolHapusYa: $('tombolHapusYa'), errorHapus: $('errorHapus'),
    toast: $('toast')
  };

  let pin = sessionStorage.getItem(PIN_KEY) || '';
  let books = [];
  let editingId = null;   // null = mode tambah
  let deletingId = null;
  let loading = false;
  let previewUrl = null;

  // Pilihan kategori (filter & form) dari KATEGORI di js/config.js
  KATEGORI.forEach(function (k) {
    el.filterKategori.append(new Option(k.nama, k.nama));
    el.fKategori.append(new Option(k.nama, k.nama));
  });

  // ---------- API ----------

  async function apiPost(action, body) {
    const res = await fetch(API_URL, {
      method: 'POST',
      // text/plain supaya tidak ada preflight CORS di Apps Script
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action: action, pin: pin }, body || {}))
    });
    const json = await res.json();
    if (json.status === 'unauthorized') {
      if (action !== 'login') logout('Sesi berakhir. Silakan masukkan PIN lagi.');
      throw new Error(json.message || 'PIN salah');
    }
    if (json.status !== 'success') throw new Error(json.message || 'Terjadi kesalahan di server');
    return json;
  }

  async function apiList() {
    const res = await fetch(API_URL + '?action=list', { cache: 'no-store' });
    const json = await res.json();
    if (json.status !== 'success') throw new Error(json.message || 'Gagal memuat data buku');
    return json.data || [];
  }

  // ---------- LOGIN ----------

  el.formLogin.addEventListener('submit', async function (e) {
    e.preventDefault();
    const value = el.pin.value.trim();
    if (!value) return;
    pin = value;
    el.errorLogin.textContent = '';
    setBusy(el.tombolLogin, true, 'Memeriksa...');
    try {
      await apiPost('login');
      sessionStorage.setItem(PIN_KEY, pin);
      el.pin.value = '';
      showDashboard();
    } catch (err) {
      pin = '';
      el.errorLogin.textContent = err.message === 'PIN salah' ? 'PIN salah, coba lagi.' : pesanJaringan(err);
      el.pin.select();
    } finally {
      setBusy(el.tombolLogin, false);
    }
  });

  el.tombolKeluar.addEventListener('click', function () { logout(); });

  function logout(message) {
    pin = '';
    sessionStorage.removeItem(PIN_KEY);
    closeDialog(el.dialogForm);
    closeDialog(el.dialogHapus);
    el.layarDashboard.hidden = true;
    el.layarLogin.hidden = false;
    el.errorLogin.textContent = message || '';
    el.pin.focus();
  }

  function showDashboard() {
    el.layarLogin.hidden = true;
    el.layarDashboard.hidden = false;
    loadBooks();
  }

  // ---------- DAFTAR BUKU ----------

  async function loadBooks() {
    if (loading) return;
    loading = true;
    setBusy(el.tombolMuat, true, 'Memuat...');
    el.infoHasil.textContent = 'Memuat data buku...';
    try {
      books = await apiList();
      render();
    } catch (err) {
      el.infoHasil.textContent = '';
      showToast('Gagal memuat data: ' + pesanJaringan(err), true);
    } finally {
      loading = false;
      setBusy(el.tombolMuat, false);
    }
  }

  el.tombolMuat.addEventListener('click', loadBooks);
  el.cari.addEventListener('input', render);
  el.filterKategori.addEventListener('change', render);
  el.filterStatus.addEventListener('change', render);

  function render() {
    const q = el.cari.value.trim().toLowerCase();
    const kat = el.filterKategori.value;
    const st = el.filterStatus.value;

    const shown = books.filter(function (b) {
      if (kat && b.kategori !== kat) return false;
      if (st && b.status !== st) return false;
      if (!q) return true;
      return [b.judul, b.penulis, b.penerbit, b.isbn].join(' ').toLowerCase().indexOf(q) !== -1;
    }).slice().reverse(); // buku terbaru (baris paling bawah di sheet) tampil paling atas

    el.statTotal.textContent = books.length;
    el.statTersedia.textContent = books.filter(function (b) { return b.status === 'Tersedia'; }).length;
    el.statDipinjam.textContent = books.filter(function (b) { return b.status === 'Dipinjam'; }).length;

    el.isiTabel.replaceChildren.apply(el.isiTabel, shown.map(buildRow));
    el.infoHasil.textContent = (q || kat || st)
      ? shown.length + ' dari ' + books.length + ' buku ditampilkan'
      : books.length + ' buku';

    el.pesanKosong.hidden = shown.length > 0;
    el.pesanKosong.textContent = books.length === 0
      ? 'Belum ada buku. Klik "Tambah buku" untuk mulai.'
      : 'Tidak ada buku yang cocok dengan pencarian.';
  }

  function buildRow(b) {
    const tr = document.createElement('tr');

    const tdSampul = cell('kol-sampul');
    const src = safeImageSrc(b.sampul);
    if (src) {
      const img = document.createElement('img');
      img.className = 'sampul-kecil';
      // referrerPolicy harus SEBELUM src. Tanpa no-referrer, thumbnail Drive diblokir Chrome (ORB).
      img.referrerPolicy = 'no-referrer';
      img.loading = 'lazy';
      img.alt = 'Sampul ' + b.judul;
      img.width = 48;
      img.height = 66;
      img.src = src;
      tdSampul.append(img);
    } else {
      const span = document.createElement('span');
      span.className = 'sampul-kosong';
      span.textContent = 'Tanpa sampul';
      tdSampul.append(span);
    }

    const tdBuku = cell('kol-buku');
    const judul = document.createElement('div');
    judul.className = 'buku-judul';
    judul.textContent = b.judul;
    const meta = document.createElement('div');
    meta.className = 'buku-meta';
    meta.append(metaPart(b.penerbit, 'Penerbit belum diisi'), document.createTextNode(' · '), metaPart(b.isbn ? 'ISBN ' + b.isbn : '', 'ISBN belum diisi'));
    tdBuku.append(judul, meta);

    const tdPenulis = cell('kol-penulis', b.penulis);
    const tdTahun = cell('kol-tahun', String(b.tahun || '-'));

    const tdKategori = cell('kol-kategori');
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = b.kategori || '-';
    tdKategori.append(tag);

    const tdStatus = cell('kol-status');
    const status = document.createElement('span');
    status.className = 'status ' + (b.status === 'Dipinjam' ? 'status-dipinjam' : 'status-tersedia');
    status.textContent = b.status;
    tdStatus.append(status);

    const tdAksi = cell('kol-aksi');
    const aksi = document.createElement('div');
    aksi.className = 'aksi';
    const tEdit = document.createElement('button');
    tEdit.type = 'button';
    tEdit.textContent = 'Edit';
    tEdit.setAttribute('aria-label', 'Edit ' + b.judul);
    tEdit.addEventListener('click', function () { openForm(b.id); });
    const tHapus = document.createElement('button');
    tHapus.type = 'button';
    tHapus.className = 'hapus';
    tHapus.textContent = 'Hapus';
    tHapus.setAttribute('aria-label', 'Hapus ' + b.judul);
    tHapus.addEventListener('click', function () { openDelete(b.id); });
    aksi.append(tEdit, tHapus);
    tdAksi.append(aksi);

    tr.append(tdSampul, tdBuku, tdPenulis, tdTahun, tdKategori, tdStatus, tdAksi);
    return tr;
  }

  function cell(className, text) {
    const td = document.createElement('td');
    td.className = className;
    if (text !== undefined) td.textContent = text;
    return td;
  }

  function metaPart(value, emptyText) {
    const span = document.createElement('span');
    if (value) {
      span.textContent = value;
    } else {
      span.className = 'kurang';
      span.textContent = emptyText;
    }
    return span;
  }

  /** Hanya link https atau file lokal di assets/ yang boleh jadi src gambar. */
  function safeImageSrc(src) {
    src = String(src || '');
    return /^https:\/\//.test(src) || /^assets\/[\w\-./]+$/.test(src) ? src : '';
  }

  // ---------- FORM TAMBAH / EDIT ----------

  el.tombolTambah.addEventListener('click', function () { openForm(null); });

  function openForm(id) {
    const b = id ? books.find(function (x) { return x.id === id; }) : null;
    if (id && !b) return;
    editingId = id;

    el.formBuku.reset();
    el.errorForm.textContent = '';
    clearPreview();

    el.judulForm.textContent = b ? 'Edit buku' : 'Tambah buku';
    el.tombolSimpan.textContent = b ? 'Simpan perubahan' : 'Simpan buku';
    el.labelSampul.textContent = b ? 'Ganti sampul (opsional)' : 'Sampul buku *';
    el.catatanSampul.textContent = b
      ? 'Biarkan kosong kalau sampul tidak diganti. Gambar otomatis dikecilkan sebelum diunggah.'
      : 'JPG, PNG, WEBP, atau GIF. Gambar otomatis dikecilkan sebelum diunggah.';
    el.fTahun.max = new Date().getFullYear() + 1;

    if (b) {
      el.fJudul.value = b.judul;
      el.fPenulis.value = b.penulis;
      el.fPenerbit.value = b.penerbit;
      el.fTahun.value = b.tahun;
      el.fIsbn.value = b.isbn;
      el.fKategori.value = b.kategori;
      el.fStatus.value = b.status || 'Tersedia';
      el.fSinopsis.value = b.sinopsis;
      const src = safeImageSrc(b.sampul);
      if (src) {
        el.pratinjau.referrerPolicy = 'no-referrer';
        el.pratinjau.src = src;
        el.pratinjau.hidden = false;
      }
    }

    el.dialogForm.showModal();
    el.fJudul.focus();
  }

  el.fSampul.addEventListener('change', function () {
    const file = el.fSampul.files[0];
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    el.pratinjau.src = previewUrl;
    el.pratinjau.hidden = false;
  });

  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    el.pratinjau.removeAttribute('src');
    el.pratinjau.hidden = true;
  }

  el.formBuku.addEventListener('input', function () { el.errorForm.textContent = ''; });

  el.formBuku.addEventListener('submit', async function (e) {
    e.preventDefault();
    el.errorForm.textContent = '';

    const buku = {
      judul: el.fJudul.value.trim(),
      penulis: el.fPenulis.value.trim(),
      penerbit: el.fPenerbit.value.trim(),
      tahun: el.fTahun.value.trim(),
      isbn: el.fIsbn.value.trim(),
      kategori: el.fKategori.value,
      status: el.fStatus.value,
      sinopsis: el.fSinopsis.value.trim()
    };
    const file = el.fSampul.files[0];

    const invalid = validateForm(buku, file);
    if (invalid) {
      el.errorForm.textContent = invalid.message;
      invalid.field.focus();
      return;
    }

    setBusy(el.tombolSimpan, true, file ? 'Mengunggah sampul...' : 'Menyimpan...');
    try {
      const body = { buku: buku };
      if (file) body.sampul = await prepareCover(file);
      if (editingId) body.id = editingId;

      const res = await apiPost(editingId ? 'update' : 'create', body);
      if (editingId) {
        books = books.map(function (x) { return x.id === editingId ? res.data : x; });
      } else {
        books.push(res.data);
      }
      render();
      setBusy(el.tombolSimpan, false); // lepas status sibuk dulu, kalau tidak dialog menolak ditutup
      closeDialog(el.dialogForm);
      showToast(res.message || 'Tersimpan');
    } catch (err) {
      el.errorForm.textContent = 'Gagal menyimpan: ' + pesanJaringan(err);
    } finally {
      setBusy(el.tombolSimpan, false);
    }
  });

  function validateForm(b, file) {
    const maxTahun = new Date().getFullYear() + 1;
    if (!b.judul) return { field: el.fJudul, message: 'Judul buku wajib diisi.' };
    if (!b.penulis) return { field: el.fPenulis, message: 'Penulis wajib diisi.' };
    if (!b.penerbit) return { field: el.fPenerbit, message: 'Penerbit wajib diisi.' };
    if (!/^\d{4}$/.test(b.tahun) || Number(b.tahun) < 1000 || Number(b.tahun) > maxTahun) {
      return { field: el.fTahun, message: 'Tahun terbit harus 4 digit, antara 1000 dan ' + maxTahun + '.' };
    }
    if (b.isbn) {
      const digits = b.isbn.toUpperCase().replace(/[^0-9X]/g, '');
      if (!/^[0-9Xx\- ]+$/.test(b.isbn) || (digits.length !== 10 && digits.length !== 13)) {
        return { field: el.fIsbn, message: 'ISBN harus 10 atau 13 digit (boleh pakai tanda hubung).' };
      }
    }
    if (!b.kategori) return { field: el.fKategori, message: 'Pilih kategori buku.' };
    if (!editingId && !file) return { field: el.fSampul, message: 'Sampul buku wajib diunggah.' };
    if (file) {
      if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) return { field: el.fSampul, message: 'Sampul harus gambar JPG, PNG, WEBP, atau GIF.' };
      if (file.size > MAX_FILE_BYTES) return { field: el.fSampul, message: 'Ukuran gambar maksimal 10MB.' };
    }
    return null;
  }

  /** Mengecilkan gambar (sisi terpanjang maks 900px) dan mengubahnya ke JPEG base64. */
  function prepareCover(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, MAX_COVER_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; // latar putih untuk PNG transparan
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        resolve({ fileName: file.name, mimeType: 'image/jpeg', base64: dataUrl.split(',')[1] });
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('Gambar tidak bisa dibaca, coba file lain'));
      };
      img.src = url;
    });
  }

  // ---------- HAPUS ----------

  function openDelete(id) {
    const b = books.find(function (x) { return x.id === id; });
    if (!b) return;
    deletingId = id;
    el.hapusJudul.textContent = '"' + b.judul + '"';
    el.errorHapus.textContent = '';
    el.dialogHapus.showModal();
  }

  el.tombolHapusYa.addEventListener('click', async function () {
    if (!deletingId) return;
    el.errorHapus.textContent = '';
    setBusy(el.tombolHapusYa, true, 'Menghapus...');
    try {
      const id = deletingId;
      const res = await apiPost('delete', { id: id });
      books = books.filter(function (x) { return x.id !== id; });
      render();
      setBusy(el.tombolHapusYa, false);
      closeDialog(el.dialogHapus);
      showToast(res.message || 'Buku dihapus');
    } catch (err) {
      el.errorHapus.textContent = 'Gagal menghapus: ' + pesanJaringan(err);
    } finally {
      setBusy(el.tombolHapusYa, false);
    }
  });

  // ---------- DIALOG & UTIL ----------

  document.querySelectorAll('[data-tutup]').forEach(function (btn) {
    btn.addEventListener('click', function () { closeDialog(btn.closest('dialog')); });
  });

  // Jangan tutup dialog saat masih menyimpan (tombol Esc).
  [el.dialogForm, el.dialogHapus].forEach(function (d) {
    d.addEventListener('cancel', function (e) {
      if (d.querySelector('button[aria-busy="true"]')) e.preventDefault();
    });
  });
  el.dialogForm.addEventListener('close', function () { editingId = null; clearPreview(); });
  el.dialogHapus.addEventListener('close', function () { deletingId = null; });

  function closeDialog(d) {
    if (!d || !d.open) return;
    if (d.querySelector('button[aria-busy="true"]')) return;
    d.close();
  }

  function setBusy(btn, busy, text) {
    if (busy) {
      btn.dataset.teks = btn.textContent;
      btn.textContent = text || 'Memproses...';
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
    } else {
      if (btn.dataset.teks) btn.textContent = btn.dataset.teks;
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
    }
  }

  let toastTimer = null;
  function showToast(message, isError) {
    el.toast.textContent = message;
    el.toast.classList.toggle('error', !!isError);
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.hidden = true; }, isError ? 6000 : 3500);
  }

  function pesanJaringan(err) {
    if (err instanceof TypeError) return 'tidak bisa terhubung ke server. Periksa koneksi internet.';
    if (err instanceof SyntaxError) return 'respons server tidak valid. Coba lagi sebentar.';
    return err.message;
  }

  // ---------- MULAI ----------

  if (pin) {
    // PIN tersimpan di tab ini: cek dulu masih valid, baru tampilkan dashboard.
    el.layarLogin.hidden = true;
    apiPost('login').then(showDashboard).catch(function (err) {
      logout(err.message === 'PIN salah' ? 'PIN sudah tidak berlaku, silakan masuk lagi.' : 'Gagal masuk: ' + pesanJaringan(err));
    });
  } else {
    el.pin.focus();
  }
})();
