const API = 'https://script.google.com/macros/s/AKfycbyMNwoUgezWWIe-pI4ULlql5o7x6gYgyPgE-vikqTFfOJ8fvGRVHnWy7B7Kp_21RoBvZQ/exec';
let currentUser = null, photoBase64 = null, confirmCb = null, sessionTimer = null;
const SESSION_TIMEOUT = 30 * 60 * 1000; // 30 menit

// === SECURITY: Rate Limiter ===
const rateLimiter = {
  calls: [], limit: 10, window: 60000,
  check() { const now = Date.now(); this.calls = this.calls.filter(t => now - t < this.window); if (this.calls.length >= this.limit) { showToast('Terlalu banyak permintaan. Tunggu sebentar.', 'error'); return false; } this.calls.push(now); return true; }
};

// === SECURITY: XSS Sanitizer ===
function esc(str) { if (!str) return ''; return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;'); }

// === SECURITY: Input Validators ===
const validators = {
  nisn: v => /^\d{10}$/.test(v),
  phone: v => /^\d{8,15}$/.test(v.replace(/[\s\-\+]/g, '')),
  email: v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
  kk: v => /^\d{16}$/.test(v),
  required: v => !!v && v.trim().length > 0
};

// === SESSION PERSISTENCE ===
window.addEventListener('DOMContentLoaded', () => {
  // Init dark mode
  const dm = localStorage.getItem('darkMode');
  if (dm === 'true') {
    document.body.classList.add('dark-mode');
    document.querySelectorAll('.dark-mode-switch input').forEach(t => { t.checked = true; });
    document.querySelectorAll('.switch-thumb').forEach(t => { t.textContent = '☀️'; });
  }
  // Restore session
  try {
    const saved = sessionStorage.getItem('currentUser');
    if (saved) {
      currentUser = JSON.parse(saved);
      resetSession();
      document.getElementById('loginScreen').style.display = 'none';
      if (currentUser.role === 'admin') showAdmin();
      else showStudent();
    }
  } catch (e) { sessionStorage.removeItem('currentUser'); }
  // Restore remembered username only (no password for security)
  try {
    const rem = localStorage.getItem('rememberedLogin');
    if (rem) {
      const cred = JSON.parse(rem);
      document.getElementById('loginUser').value = cred.username || '';
      document.getElementById('rememberMe').checked = true;
    }
  } catch (e) { localStorage.removeItem('rememberedLogin'); }
  // Keyboard shortcut: Escape to close modals
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeModal(); closeConfirm(); }
  });
});

function resetSession() {
  clearTimeout(sessionTimer);
  sessionTimer = setTimeout(() => {
    showToast('Sesi habis. Silakan login kembali.', 'error');
    setTimeout(handleLogout, 1500);
  }, SESSION_TIMEOUT);
}

// === PROGRESS BAR ===
function showProgress() { const b = document.getElementById('progressBar'); if (!b) return; b.style.width = '0'; b.style.transition = 'none'; requestAnimationFrame(() => { b.style.transition = 'width .5s ease'; b.style.width = '60%'; }); }
function hideProgress() { const b = document.getElementById('progressBar'); if (!b) return; b.style.transition = 'width .3s ease'; b.style.width = '100%'; setTimeout(() => { b.style.transition = 'none'; b.style.width = '0'; }, 350); }

// === API (with rate limiting & error handling) ===
async function api(data, timeoutMs) {
  if (!rateLimiter.check()) throw new Error('Rate limited');
  resetSession(); showProgress();
  const ms = timeoutMs || 30000;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), ms);
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(data), signal: controller.signal });
    clearTimeout(timeout);
    const j = await r.json(); hideProgress(); return j;
  } catch (e) {
    hideProgress();
    if (e.name === 'AbortError') throw new Error('Koneksi timeout. Coba lagi.');
    throw e;
  }
}

// === DARK MODE ===
function toggleDarkMode() {
  document.body.classList.toggle('dark-mode');
  const isDark = document.body.classList.contains('dark-mode');
  localStorage.setItem('darkMode', isDark);
  // Sync all dark mode toggles
  document.querySelectorAll('.dark-mode-switch input').forEach(t => { t.checked = isDark; });
  document.querySelectorAll('.switch-thumb').forEach(t => { t.textContent = isDark ? '☀️' : '🌙'; });
}

// === LOGIN ===
async function handleLogin(e) {
  e.preventDefault();
  const u = document.getElementById('loginUser'), p = document.getElementById('loginPass');
  const ue = document.getElementById('loginUserError'), pe = document.getElementById('loginPassError');
  ue.textContent = ''; pe.textContent = ''; u.classList.remove('error'); p.classList.remove('error');
  let ok = true;
  if (!u.value.trim()) { ue.textContent = 'Username / NISN wajib diisi'; u.classList.add('error'); ok = false; }
  if (!p.value.trim()) { pe.textContent = 'Password wajib diisi'; p.classList.add('error'); ok = false; }
  if (!ok) return;
  const btn = document.getElementById('btnLogin');
  btn.classList.add('loading'); btn.disabled = true;
  try {
    const res = await api({ action: 'login', username: u.value.trim(), password: p.value.trim() });
    if (res.status === 'success') {
      currentUser = res.data;
      sessionStorage.setItem('currentUser', JSON.stringify(currentUser));
      const rmCb = document.getElementById('rememberMe');
      if (rmCb && rmCb.checked) {
        localStorage.setItem('rememberedLogin', JSON.stringify({ username: u.value.trim() }));
      } else {
        localStorage.removeItem('rememberedLogin');
      }
      resetSession();
      document.getElementById('loginScreen').classList.add('hiding');
      setTimeout(() => {
        document.getElementById('loginScreen').style.display = 'none';
        if (currentUser.role === 'admin') showAdmin();
        else showStudent();
      }, 400);
    } else { pe.textContent = res.message; p.classList.add('error'); }
  } catch (err) { pe.textContent = 'Gagal koneksi ke server. Coba lagi.'; }
  finally { btn.classList.remove('loading'); btn.disabled = false; }
}

function handleLogout() {
  confirmCb = () => {
    clearTimeout(sessionTimer);
    sessionStorage.removeItem('currentUser');
    currentUser = null; photoBase64 = null;
    document.getElementById('adminDashboard').style.display = 'none';
    document.getElementById('studentDashboard').style.display = 'none';
    const ls = document.getElementById('loginScreen');
    ls.style.display = ''; ls.classList.remove('hiding');
    const rem = localStorage.getItem('rememberedLogin');
    if (rem) {
      try {
        const cred = JSON.parse(rem);
        document.getElementById('loginUser').value = cred.username || '';
        document.getElementById('loginPass').value = '';
        document.getElementById('rememberMe').checked = true;
      } catch (e) { document.getElementById('loginUser').value = ''; document.getElementById('loginPass').value = ''; }
    } else {
      document.getElementById('loginUser').value = '';
      document.getElementById('loginPass').value = '';
      document.getElementById('rememberMe').checked = false;
    }
  };
  document.getElementById('confirmTitle').textContent = 'Konfirmasi Logout';
  document.getElementById('confirmTitle').style.color = '#e65100';
  document.getElementById('confirmMsg').textContent = 'Apakah Anda yakin ingin keluar dari sistem?';
  document.getElementById('confirmModal').classList.add('show');
}

// === COUNT UP ANIMATION ===
function animateCount(el, target, duration = 1200) {
  const start = 0; const startTime = performance.now();
  function update(currentTime) {
    const elapsed = currentTime - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // easeOutCubic
    el.textContent = Math.floor(eased * target);
    if (progress < 1) requestAnimationFrame(update);
    else el.textContent = target;
  }
  requestAnimationFrame(update);
}

// === ADMIN ===
function showAdmin() {
  document.getElementById('adminDashboard').style.display = 'flex';
  document.getElementById('adminName').textContent = currentUser.nama;
  if (!window.XLSX) { const s = document.createElement('script'); s.src = 'https://cdn.sheetjs.com/xlsx-0.20.0/package/dist/xlsx.full.min.js'; document.head.appendChild(s); }
  showAdminPage('stats', document.querySelector('[data-page="stats"]'));
}

function showAdminPage(page, el) {
  document.querySelectorAll('#adminSidebar .nav-item').forEach(n => n.classList.remove('active'));
  if (el) el.classList.add('active');
  const c = document.getElementById('adminContent');
  const t = document.getElementById('adminPageTitle');
  c.classList.remove('page-transition');
  void c.offsetWidth;
  c.classList.add('page-transition');
  if (page === 'stats') { t.textContent = '📊 Statistik Daftar Ulang'; loadStats(c); }
  else if (page.startsWith('jalur-')) { const j = page.replace('jalur-', ''); t.textContent = '📋 Data Jalur ' + j; loadJalur(c, j); }
  else if (page === 'cetak') { t.textContent = '🖨️ Cetak Daftar Ulang Per Jalur'; loadCetakPage(c); }
  else if (page === 'users') { t.textContent = '👥 Kelola User'; loadUsers(c); }
  else if (page === 'password') { t.textContent = '🔐 Ubah Password'; showPasswordForm(c, 'admin'); }
  if (window.innerWidth <= 768) closeSidebar('adminSidebar', 'adminOverlay');
}

function loadCetakPage(c) {
  const jalurList = ['Domisili', 'Afirmasi', 'Prestasi', 'Perpindahan Tugas Orang Tua'];
  let html = `<div class="password-card" style="max-width:100%">
    <h3>🖨️ Cetak Daftar Ulang Per Jalur</h3>
    <p style="font-size:.85rem;color:var(--text2);margin-bottom:20px">Pilih jalur untuk melihat dan mencetak data siswa yang sudah daftar ulang.</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px">`;
  jalurList.forEach(j => {
    html += `<div class="cetak-card" onclick="printJalur('${j}')">
      <div style="font-size:1.6rem;margin-bottom:8px">🖨️</div>
      <div style="font-weight:700;color:var(--primary);font-size:1rem">${esc(j)}</div>
      <div style="font-size:.78rem;color:var(--text2);margin-top:4px">Klik untuk cetak</div>
    </div>`;
  });
  html += '</div></div>';
  c.innerHTML = html;
}

async function printJalur(jalur) {
  showToast('Memuat data ' + jalur + '...', 'success');
  try {
    const res = await api({ action: 'getDataByJalur', username: currentUser.username, jalur });
    if (res.status !== 'success') { showToast(res.message, 'error'); return; }
    const rows = res.data.rows;
    if (!rows || rows.length === 0) { showToast('Belum ada data untuk jalur ' + jalur, 'error'); return; }
    const pw = window.open('', '_blank', 'width=900,height=700');
    pw.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Cetak Daftar Ulang - ${esc(jalur)}</title>
    <style>
      @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
      *{margin:0;padding:0;box-sizing:border-box}
      body{font-family:'Inter',sans-serif;padding:20px;color:#1a1a2e}
      .header{text-align:center;margin-bottom:24px;border-bottom:3px solid #1a237e;padding-bottom:16px}
      .header h1{font-size:1.2rem;color:#1a237e}
      .header h2{font-size:1rem;font-weight:600;margin-top:4px}
      .header p{font-size:.85rem;color:#546e7a;margin-top:4px}
      .meta{display:flex;justify-content:space-between;margin-bottom:16px;font-size:.82rem;color:#546e7a}
      table{width:100%;border-collapse:collapse;font-size:.78rem}
      th{background:#1a237e;color:#fff;padding:8px 6px;text-align:left;font-weight:600}
      td{padding:7px 6px;border-bottom:1px solid #e0e6ed}
      tr:nth-child(even){background:#f8f9ff}
      .footer{margin-top:30px;display:flex;justify-content:space-between;font-size:.82rem;color:#546e7a;border-top:2px solid #1a237e;padding-top:16px}
      .sign{text-align:center;margin-top:60px}
      .sign-line{border-bottom:1px solid #333;width:200px;margin:60px auto 6px}
      @media print{body{padding:10px}.no-print{display:none!important}}
    </style></head><body>
    <div class="no-print" style="text-align:center;margin-bottom:20px">
      <button onclick="window.print()" style="padding:10px 30px;background:#1a237e;color:#fff;border:none;border-radius:8px;font-size:.95rem;font-weight:600;cursor:pointer">🖨️ Cetak Sekarang</button>
      <button onclick="window.close()" style="padding:10px 20px;background:#e0e6ed;color:#333;border:none;border-radius:8px;font-size:.95rem;cursor:pointer;margin-left:10px">✖ Tutup</button>
    </div>
    <div class="header">
      <h1>DAFTAR PESERTA DIDIK BARU YANG TELAH DAFTAR ULANG</h1>
      <h2>SMA NEGERI 4 MATARAM - TAHUN PELAJARAN 2026/2027</h2>
      <p>Jalur: <strong>${esc(jalur)}</strong></p>
    </div>
    <div class="meta">
      <span>Total: <strong>${rows.length}</strong> siswa</span>
      <span>Dicetak: ${new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })} ${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span>
    </div>
    <table>
      <thead><tr><th>No</th><th>NISN</th><th>Nama</th><th>L/P</th><th>Sekolah Asal</th><th>HP</th><th>Tgl Daftar Ulang</th></tr></thead>
      <tbody>`);
    rows.forEach((r, i) => {
      pw.document.write(`<tr><td>${i + 1}</td><td>${esc(r.nisn)}</td><td>${esc(r.namaCalon)}</td><td>${esc(r.jenisKelamin) === 'Laki-laki' ? 'L' : 'P'}</td><td>${esc(r.sekolahAsal)}</td><td>${esc(r.hpSiswa)}</td><td>${esc(r.tanggalDaftarUlang)}</td></tr>`);
    });
    pw.document.write(`</tbody></table>
    <div class="footer">
      <span>Dokumen ini dicetak dari Sistem SPMB 2026 SMAN 4 Mataram</span>
    </div>
    <div class="sign">
      <p>Mataram, ${new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}</p>
      <p style="font-weight:600">Panitia SPMB</p>
      <div class="sign-line"></div>
      <p style="font-weight:600">(...............................)</p>
    </div>
    </body></html>`);
    pw.document.close();
  } catch (err) { showToast('Gagal memuat data', 'error'); }
}

async function loadStats(c) {
  // Show skeleton loading
  c.innerHTML = `<div class="stats-grid">
    <div class="stat-card"><div class="skeleton" style="height:20px;width:60%;margin-bottom:12px"></div><div class="skeleton" style="height:36px;width:40%"></div></div>
    <div class="stat-card green"><div class="skeleton" style="height:20px;width:60%;margin-bottom:12px"></div><div class="skeleton" style="height:36px;width:40%"></div></div>
    <div class="stat-card orange"><div class="skeleton" style="height:20px;width:60%;margin-bottom:12px"></div><div class="skeleton" style="height:36px;width:40%"></div></div>
  </div><div class="password-card" style="max-width:100%;margin-top:20px"><div class="skeleton" style="height:240px;width:100%"></div></div>`;
  try {
    const res = await api({ action: 'getStats', username: currentUser.username });
    if (res.status !== 'success') { c.innerHTML = '<p>Error: ' + esc(res.message) + '</p>'; return; }
    const d = res.data;
    const colors = ['#4361ee', '#f72585', '#4cc9f0', '#f77f00', '#7209b7'];
    let html = `<div class="stats-grid">
      <div class="stat-card"><div class="stat-label">Total Daftar Ulang</div><div class="stat-value" id="countTotal">0</div><div class="stat-sub">siswa terdaftar</div></div>
      <div class="stat-card green"><div class="stat-label">Laki-laki</div><div class="stat-value" id="countLaki">0</div><div class="stat-sub">siswa</div></div>
      <div class="stat-card orange"><div class="stat-label">Perempuan</div><div class="stat-value" id="countPerempuan">0</div><div class="stat-sub">siswa</div></div>
    </div>
    <div class="stats-grid" style="margin-top:8px">`;
    // Quota progress bars per jalur
    d.jalurStats.forEach((j, i) => {
      const pct = j.kuota > 0 ? Math.round(j.terdaftar / j.kuota * 100) : 0;
      const fillClass = pct < 50 ? 'low' : pct < 80 ? 'mid' : 'high';
      html += `<div class="stat-card" style="border-left-color:${colors[i % colors.length]}">
        <div class="stat-label">${esc(j.jalur)}</div>
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin:8px 0 4px">
          <div class="stat-value" style="font-size:1.4rem">${j.terdaftar}</div>
          <span style="font-size:.78rem;color:var(--text3);font-weight:600">/ ${j.kuota} kuota</span>
        </div>
        <div class="quota-bar"><div class="quota-fill ${fillClass}" style="width:${pct}%"></div></div>
        <div class="quota-percent">${pct}% terisi</div>
      </div>`;
    });
    html += `</div>
    <div class="password-card" style="max-width:100%;margin-top:20px">
      <h3>📊 Diagram Daftar Ulang Per Jalur</h3>
      <div style="display:flex;gap:40px;flex-wrap:wrap;align-items:center;justify-content:center;margin-top:20px">
        <div id="donutChart" style="position:relative;width:220px;height:220px;border-radius:50%"></div>
        <div id="chartLegend" style="display:flex;flex-direction:column;gap:10px"></div>
      </div>
    </div>`;
    c.innerHTML = html;
    // Count-up animations
    setTimeout(() => {
      const ct = document.getElementById('countTotal'); if (ct) animateCount(ct, d.total);
      const cl = document.getElementById('countLaki'); if (cl) animateCount(cl, d.laki);
      const cp = document.getElementById('countPerempuan'); if (cp) animateCount(cp, d.perempuan);
    }, 100);
    // Build donut chart
    const chart = document.getElementById('donutChart');
    const legend = document.getElementById('chartLegend');
    let segments = [];
    d.jalurStats.forEach((j, i) => { segments.push({ label: j.jalur, value: j.terdaftar, color: colors[i % colors.length] }); });
    const total = segments.reduce((s, x) => s + x.value, 0);
    if (total === 0) {
      chart.style.background = 'var(--border)';
      chart.innerHTML = '<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:120px;height:120px;border-radius:50%;background:var(--card);display:flex;align-items:center;justify-content:center;font-size:.8rem;color:var(--text3);text-align:center">Belum ada<br>data</div>';
      legend.innerHTML = '<p style="color:var(--text3);font-size:.85rem">Belum ada siswa yang daftar ulang</p>';
    } else {
      let grad = '', cum = 0;
      segments.forEach(s => {
        const pct = (s.value / total) * 100;
        grad += `${s.color} ${cum}% ${cum + pct}%, `;
        cum += pct;
      });
      chart.style.background = `conic-gradient(${grad.slice(0, -2)})`;
      chart.innerHTML = `<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:120px;height:120px;border-radius:50%;background:var(--card);display:flex;flex-direction:column;align-items:center;justify-content:center"><div style="font-size:1.8rem;font-weight:800;color:var(--primary)">${total}</div><div style="font-size:.75rem;color:var(--text2)">Total</div></div>`;
      segments.forEach(s => {
        const pct = total > 0 ? Math.round(s.value / total * 100) : 0;
        legend.innerHTML += `<div style="display:flex;align-items:center;gap:10px"><div style="width:16px;height:16px;border-radius:4px;background:${s.color};flex-shrink:0"></div><div><strong style="font-size:.88rem">${esc(s.label)}</strong><div style="font-size:.78rem;color:var(--text2)">${s.value} siswa (${pct}%)</div></div></div>`;
      });
    }
  } catch (err) { c.innerHTML = '<p>Gagal memuat data</p>'; }
}

async function loadJalur(c, jalur) {
  c.innerHTML = '<div class="loading-box"><div class="spinner-lg"></div><p>Memuat data...</p></div>';
  try {
    const res = await api({ action: 'getDataByJalur', username: currentUser.username, jalur });
    if (res.status !== 'success') { c.innerHTML = '<p>Error: ' + esc(res.message) + '</p>'; return; }
    const rows = res.data.rows;
    let html = `<div class="table-card"><div class="table-header">
      <span class="table-title">Data Peserta Didik — Jalur ${esc(jalur)}</span>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <span class="table-count">${rows.length} siswa</span>
        ${rows.length > 0 ? `<button class="btn-export" onclick="exportJalur('${esc(jalur)}')">📥 Export Excel</button>` : ''}
      </div>
    </div>`;
    if (rows.length === 0) { html += '<div style="padding:40px;text-align:center;color:var(--text3)">Belum ada data</div>'; }
    else {
      html += '<div class="table-wrap"><table><thead><tr><th>No</th><th>Nama</th><th>NISN</th><th>JK</th><th>Sekolah Asal</th><th>HP</th><th>Tgl Daftar</th><th>Status</th></tr></thead><tbody>';
      rows.forEach((r, i) => {
        html += `<tr><td>${i + 1}</td><td><strong>${esc(r.namaCalon)}</strong></td><td>${esc(r.nisn)}</td><td>${esc(r.jenisKelamin)}</td><td>${esc(r.sekolahAsal)}</td><td>${esc(r.hpSiswa)}</td><td>${esc(r.tanggalDaftarUlang)}</td><td><span class="badge badge-success">${esc(r.status) || 'Terdaftar'}</span></td></tr>`;
      });
      html += '</tbody></table></div>';
    }
    html += '</div>'; c.innerHTML = html;
    addTableSearch('adminContent');
  } catch (err) { c.innerHTML = '<p>Gagal memuat</p>'; }
}

// === EXPORT TO EXCEL ===
async function exportJalur(jalur) {
  if (!window.XLSX) { showToast('Library Excel belum dimuat. Tunggu sebentar...', 'error'); return; }
  showToast('Mengekspor data ' + jalur + '...', 'success');
  try {
    const res = await api({ action: 'getDataByJalur', username: currentUser.username, jalur });
    if (res.status !== 'success') { showToast(res.message, 'error'); return; }
    const rows = res.data.rows;
    if (!rows || !rows.length) { showToast('Tidak ada data', 'error'); return; }
    const wsData = [['No', 'NISN', 'Nama', 'Jenis Kelamin', 'Sekolah Asal', 'HP Siswa', 'Tgl Daftar Ulang', 'Status']];
    rows.forEach((r, i) => { wsData.push([i + 1, r.nisn, r.namaCalon, r.jenisKelamin, r.sekolahAsal, r.hpSiswa, r.tanggalDaftarUlang, r.status || 'Terdaftar']); });
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    // Style header widths
    ws['!cols'] = [{ wch: 5 }, { wch: 14 }, { wch: 30 }, { wch: 14 }, { wch: 25 }, { wch: 16 }, { wch: 18 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Jalur ' + jalur);
    XLSX.writeFile(wb, `SPMB2026_Jalur_${jalur.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('Export berhasil!', 'success');
  } catch (err) { showToast('Gagal export', 'error'); }
}

async function exportAllData() {
  if (!window.XLSX) { showToast('Library Excel belum dimuat', 'error'); return; }
  showToast('Mengekspor semua data...', 'success');
  try {
    const res = await api({ action: 'getDataByJalur', username: currentUser.username, jalur: 'Semua' });
    if (res.status !== 'success') { showToast(res.message, 'error'); return; }
    const rows = res.data.rows;
    if (!rows || !rows.length) { showToast('Tidak ada data', 'error'); return; }
    const wsData = [['No', 'NISN', 'Nama', 'Jenis Kelamin', 'Sekolah Asal', 'HP Siswa', 'Email', 'Alamat', 'Tgl Daftar Ulang', 'Jalur', 'Status']];
    rows.forEach((r, i) => { wsData.push([i + 1, r.nisn, r.namaCalon, r.jenisKelamin, r.sekolahAsal, r.hpSiswa, r.email, r.alamat, r.tanggalDaftarUlang, r.jalurDaftar, r.status || 'Terdaftar']); });
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    ws['!cols'] = [{ wch: 5 }, { wch: 14 }, { wch: 30 }, { wch: 14 }, { wch: 25 }, { wch: 16 }, { wch: 22 }, { wch: 30 }, { wch: 18 }, { wch: 22 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Semua Data');
    XLSX.writeFile(wb, `SPMB2026_Semua_Data_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('Export berhasil!', 'success');
  } catch (err) { showToast('Gagal export', 'error'); }
}

async function loadUsers(c) {
  c.innerHTML = '<div class="loading-box"><div class="spinner-lg"></div><p>Memuat user...</p></div>';
  const jo = '<option value="">-- Pilih Jalur --</option><option>Domisili</option><option>Afirmasi</option><option>Prestasi</option><option>Perpindahan Tugas Orang Tua</option>';
  try {
    const res = await api({ action: 'getAllUsers', username: currentUser.username });
    if (res.status !== 'success') { c.innerHTML = '<p>Error</p>'; return; }
    const users = res.data.users;
    let html = `<div class="password-card" style="max-width:100%;margin-bottom:20px">
      <h3>➕ Tambah Siswa Lolos</h3>
      <p style="font-size:.82rem;color:var(--text2);margin-bottom:16px">Tambah siswa lolos seleksi per jalur. Password default = NISN.</p>
      <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end">
        <div class="password-field" style="flex:1;min-width:140px;margin-bottom:0"><label>NISN</label><input type="text" id="addNisn" maxlength="10" placeholder="10 digit" oninput="validateFieldLive(this,'nisn')"><div class="field-hint" id="addNisnHint"></div></div>
        <div class="password-field" style="flex:1;min-width:140px;margin-bottom:0"><label>Nama</label><input type="text" id="addNama" placeholder="Nama lengkap"></div>
        <div class="password-field" style="flex:1;min-width:140px;margin-bottom:0"><label>Jalur</label><select id="addJalur" style="width:100%;padding:11px 14px;border:2px solid var(--border);border-radius:8px;font-size:.88rem">${jo}</select></div>
        <button class="btn-password" onclick="addStudent()">+ Tambah</button>
      </div></div>
    <div class="password-card" style="max-width:100%;margin-bottom:20px">
      <h3>📥 Import Siswa dari File</h3>
      <p style="font-size:.82rem;color:var(--text2);margin-bottom:12px">Upload <strong>Excel/CSV</strong> (Kolom A: NISN, Kolom B: Nama). Pilih jalur lalu import.</p>
      <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end">
        <div class="password-field" style="flex:1;min-width:180px;margin-bottom:0"><label>Jalur</label><select id="importJalur" style="width:100%;padding:11px 14px;border:2px solid var(--border);border-radius:8px;font-size:.88rem">${jo}</select></div>
        <input type="file" id="csvFile" accept=".csv,.txt,.xls,.xlsx" style="font-size:.85rem" onchange="previewFile(this)">
        <button class="btn-password" onclick="importCSV()" id="btnImport" disabled style="background:var(--text3)">📥 Import</button>
      </div>
      <div id="csvPreview" style="margin-top:14px"></div></div>`;
    html += `<div class="table-card"><div class="table-header">
      <span class="table-title">Daftar Siswa Lolos</span>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <span class="table-count">${users.length} user</span>
        <button class="btn-export" onclick="exportAllData()">📥 Export Semua</button>
      </div>
    </div><div class="table-wrap"><table><thead><tr><th>No</th><th>Nama</th><th>NISN</th><th>Jalur</th><th>Status</th><th>Role</th><th>Aksi</th></tr></thead><tbody>`;
    users.forEach((u, i) => {
      const isAdmin = u.role === 'admin';
      const stCls = u.statusDaftar === 'Sudah Daftar Ulang' ? 'badge-success' : 'badge-warning';
      html += `<tr><td>${i + 1}</td><td><strong>${esc(u.nama)}</strong></td><td>${esc(u.nisn) || '-'}</td><td>${esc(u.jalur) || '-'}</td><td><span class="badge ${isAdmin ? '' : stCls}">${isAdmin ? '-' : esc(u.statusDaftar) || '-'}</span></td><td><span class="badge ${isAdmin ? 'badge-warning' : 'badge-info'}">${esc(u.role)}</span></td><td>${isAdmin ? '-' : `<div class="btn-actions"><button class="btn-sm btn-reset" onclick="resetPw('${esc(u.username)}')">Reset PW</button><button class="btn-sm btn-delete" onclick="delUser('${esc(u.username)}')">Hapus</button></div>`}</td></tr>`;
    });
    html += '</tbody></table></div></div>'; c.innerHTML = html;
    addTableSearch('adminContent');
  } catch (err) { c.innerHTML = '<p>Gagal memuat</p>'; }
}

// === LIVE FIELD VALIDATION ===
function validateFieldLive(input, type) {
  const hint = document.getElementById(input.id + 'Hint');
  if (!hint) return;
  const v = input.value.trim();
  if (!v) { hint.textContent = ''; input.classList.remove('error', 'valid'); return; }
  let valid = false;
  switch (type) {
    case 'nisn': valid = validators.nisn(v); hint.textContent = valid ? '✓ Format valid' : '✗ Harus 10 digit angka'; break;
    case 'phone': valid = validators.phone(v); hint.textContent = valid ? '✓ Format valid' : '✗ Minimal 8 digit angka'; break;
    case 'email': valid = validators.email(v); hint.textContent = valid ? '✓ Format valid' : '✗ Format email tidak valid'; break;
    case 'kk': valid = validators.kk(v); hint.textContent = valid ? '✓ Format valid' : '✗ Harus 16 digit angka'; break;
  }
  hint.className = 'field-hint ' + (valid ? 'valid' : 'error');
  input.classList.toggle('error', !valid);
  input.classList.toggle('valid', valid);
}

async function addStudent() {
  const nisn = document.getElementById('addNisn').value.trim();
  const nama = document.getElementById('addNama').value.trim();
  const jalur = document.getElementById('addJalur').value;
  if (!nisn || !nama) { showToast('NISN dan Nama wajib diisi', 'error'); return; }
  if (!jalur) { showToast('Pilih jalur pendaftaran', 'error'); return; }
  if (!validators.nisn(nisn)) { showToast('NISN harus 10 digit angka', 'error'); return; }
  try {
    const res = await api({ action: 'addStudent', username: currentUser.username, nisn, nama, jalur });
    showToast(res.message, res.status === 'success' ? 'success' : 'error');
    if (res.status === 'success') { document.getElementById('addNisn').value = ''; document.getElementById('addNama').value = ''; loadUsers(document.getElementById('adminContent')); }
  } catch (err) { showToast('Gagal menambah siswa', 'error'); }
}

let csvData = [];
function previewFile(input) {
  const pv = document.getElementById('csvPreview');
  const btn = document.getElementById('btnImport');
  csvData = [];
  if (!input.files.length) { pv.innerHTML = ''; btn.disabled = true; btn.style.background = 'var(--text3)'; return; }
  const file = input.files[0];
  const ext = file.name.split('.').pop().toLowerCase();
  const reader = new FileReader();
  reader.onload = function (e) {
    try {
      if (ext === 'csv' || ext === 'txt') {
        const lines = e.target.result.split(/\r?\n/).filter(l => l.trim());
        lines.forEach(line => { const p = line.split(/[,;\t]/); if (p.length >= 2) csvData.push({ nisn: p[0].trim().padStart(10, '0'), nama: p[1].trim() }); });
      } else {
        if (!window.XLSX) { showToast('Library Excel belum dimuat', 'error'); return; }
        const data = new Uint8Array(e.target.result);
        const wb = XLSX.read(data, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
        rows.forEach(r => { if (r.length >= 2 && r[0]) csvData.push({ nisn: r[0].toString().trim().padStart(10, '0'), nama: r[1].toString().trim() }); });
      }
      if (csvData.length && (csvData[0].nisn.toLowerCase() === 'nisn' || csvData[0].nisn.toLowerCase() === 'no')) csvData.shift();
      if (!csvData.length) { pv.innerHTML = '<p style="color:var(--error);font-size:.82rem">Tidak ada data valid</p>'; btn.disabled = true; return; }
      let t = '<p style="font-size:.82rem;font-weight:600;margin-bottom:8px">✅ ' + csvData.length + ' siswa ditemukan</p><div class="table-wrap" style="max-height:200px;overflow-y:auto"><table><thead><tr><th>No</th><th>NISN</th><th>Nama</th></tr></thead><tbody>';
      csvData.forEach((s, i) => { t += `<tr><td>${i + 1}</td><td>${esc(s.nisn)}</td><td>${esc(s.nama)}</td></tr>`; });
      t += '</tbody></table></div>';
      pv.innerHTML = t; btn.disabled = false; btn.style.background = '';
    } catch (err) { pv.innerHTML = '<p style="color:var(--error);font-size:.82rem">Gagal membaca file: ' + esc(err.message) + '</p>'; }
  };
  if (ext === 'csv' || ext === 'txt') reader.readAsText(file);
  else reader.readAsArrayBuffer(file);
}

async function importCSV() {
  if (!csvData.length) { showToast('Pilih file terlebih dahulu', 'error'); return; }
  const jalur = document.getElementById('importJalur').value;
  if (!jalur) { showToast('Pilih jalur pendaftaran dulu', 'error'); return; }
  const btn = document.getElementById('btnImport');
  btn.disabled = true; btn.textContent = '⏳ Mengimpor...';
  try {
    const res = await api({ action: 'importStudents', username: currentUser.username, students: csvData, jalur });
    showToast(res.message, res.status === 'success' ? 'success' : 'error');
    if (res.status === 'success') { csvData = []; document.getElementById('csvFile').value = ''; document.getElementById('csvPreview').innerHTML = ''; loadUsers(document.getElementById('adminContent')); }
  } catch (err) { showToast('Gagal import', 'error'); }
  finally { btn.disabled = false; btn.textContent = '📥 Import'; }
}

function resetPw(uname) {
  confirmCb = async () => {
    const res = await api({ action: 'resetPassword', username: currentUser.username, targetUsername: uname });
    showToast(res.message, res.status === 'success' ? 'success' : 'error');
    if (res.status === 'success') loadUsers(document.getElementById('adminContent'));
  };
  document.getElementById('confirmMsg').textContent = 'Reset password user "' + uname + '" ke default (NISN)?';
  document.getElementById('confirmModal').classList.add('show');
}

function delUser(uname) {
  confirmCb = async () => {
    const res = await api({ action: 'deleteUser', username: currentUser.username, targetUsername: uname });
    showToast(res.message, res.status === 'success' ? 'success' : 'error');
    if (res.status === 'success') loadUsers(document.getElementById('adminContent'));
  };
  document.getElementById('confirmMsg').textContent = 'Hapus user "' + uname + '"? Aksi ini tidak dapat dibatalkan.';
  document.getElementById('confirmModal').classList.add('show');
}

function confirmAction() { document.getElementById('confirmModal').classList.remove('show'); if (confirmCb) confirmCb(); confirmCb = null; }
function closeConfirm() { document.getElementById('confirmModal').classList.remove('show'); confirmCb = null; }

// === STUDENT ===
function showStudent() {
  document.getElementById('studentDashboard').style.display = 'flex';
  document.getElementById('studentName').textContent = currentUser.nama || currentUser.username;
  api({ action: 'getMyData', nisn: currentUser.nisn || currentUser.username }).then(res => {
    if (res.status === 'success' && res.data.registered) {
      const jk = res.data.data.jenisKelamin;
      document.getElementById('studentAvatar').src = jk === 'Perempuan' ? 'avatar_female.png' : 'avatar_male.png';
    }
  }).catch(() => { });
  showStudentPage('register', document.querySelector('#studentSidebar .nav-item'));
}

function showStudentPage(page, el) {
  document.querySelectorAll('#studentSidebar .nav-item').forEach(n => n.classList.remove('active'));
  if (el) el.classList.add('active');
  const c = document.getElementById('studentContent');
  const t = document.getElementById('studentPageTitle');
  c.classList.remove('page-transition');
  void c.offsetWidth;
  c.classList.add('page-transition');
  if (page === 'register') { t.textContent = '📝 Form Daftar Ulang'; renderRegForm(c); }
  else if (page === 'mydata') { t.textContent = '📄 Data Saya'; loadMyData(c); }
  else if (page === 'editdata') { t.textContent = '✏️ Edit Data'; loadEditData(c); }
  else if (page === 'cetak') { t.textContent = '🎫 Bukti Daftar Ulang'; loadCetakKartu(c); }
  else if (page === 'password') { t.textContent = '🔐 Ubah Password'; showPasswordForm(c, 'siswa'); }
  if (window.innerWidth <= 768) closeSidebar('studentSidebar', 'studentOverlay');
}

function renderRegForm(c) {
  const pekerjaanOpts = '<option value="">-- Pilih --</option><option>PNS/ASN</option><option>TNI/Polri</option><option>Pegawai Swasta</option><option>Wiraswasta</option><option>Petani</option><option>Nelayan</option><option>Buruh</option><option>Pedagang</option><option>Pensiunan</option><option>Tidak Bekerja</option><option>Lainnya</option>';
  const pekerjaanIbuOpts = '<option value="">-- Pilih --</option><option>PNS/ASN</option><option>TNI/Polri</option><option>Pegawai Swasta</option><option>Wiraswasta</option><option>Ibu Rumah Tangga</option><option>Petani</option><option>Pedagang</option><option>Buruh</option><option>Pensiunan</option><option>Tidak Bekerja</option><option>Lainnya</option>';
  const pendidikanOpts = '<option value="">-- Pilih --</option><option>SD/Sederajat</option><option>SMP/Sederajat</option><option>SMA/Sederajat</option><option>D1</option><option>D2</option><option>D3</option><option>D4/S1</option><option>S2</option><option>S3</option><option>Tidak Sekolah</option>';
  c.innerHTML = `<div class="form-card"><form id="regForm" onsubmit="submitReg(event)">
  <div class="form-section"><div class="section-header"><div class="section-icon blue">👨‍👩‍👧</div><div><div class="section-title">Data Orang Tua / Wali</div><div class="section-subtitle">Informasi ayah/wali dan ibu/wali</div></div></div>
  <div class="form-grid">
    <div class="form-group full-width"><label>Nomor KK <span class="required">*</span></label><input type="text" id="noKK" maxlength="16" placeholder="16 digit" required oninput="validateFieldLive(this,'kk')"><div class="field-hint" id="noKKHint"></div></div>
    <div class="form-group"><label>Nama Ayah/Wali <span class="required">*</span></label><input type="text" id="namaAyah" required></div>
    <div class="form-group"><label>Pekerjaan Ayah <span class="required">*</span></label><select id="pekerjaanAyah" required>${pekerjaanOpts}</select></div>
    <div class="form-group"><label>Pendidikan Ayah <span class="required">*</span></label><select id="pendidikanAyah" required>${pendidikanOpts}</select></div>
    <div class="form-group"><label>Nama Ibu/Wali <span class="required">*</span></label><input type="text" id="namaIbu" required></div>
    <div class="form-group"><label>Pekerjaan Ibu <span class="required">*</span></label><select id="pekerjaanIbu" required>${pekerjaanIbuOpts}</select></div>
    <div class="form-group"><label>Pendidikan Ibu <span class="required">*</span></label><select id="pendidikanIbu" required>${pendidikanOpts}</select></div>
    <div class="form-group"><label>No HP Orang Tua <span class="required">*</span></label><input type="tel" id="hpOrtu" placeholder="08xxx" required oninput="validateFieldLive(this,'phone')"><div class="field-hint" id="hpOrtuHint"></div></div>
  </div></div>
  <div class="form-section"><div class="section-header"><div class="section-icon green">🎓</div><div><div class="section-title">Data Calon Peserta Didik</div><div class="section-subtitle">Informasi pribadi siswa</div></div></div>
  <div class="form-grid">
    <div class="form-group full-width"><label>Nama Lengkap <span class="required">*</span></label><input type="text" id="namaCalon" value="${esc(currentUser.nama || '')}" required></div>
    <div class="form-group"><label>Jenis Kelamin <span class="required">*</span></label><select id="jenisKelamin" required><option value="">-- Pilih --</option><option>Laki-laki</option><option>Perempuan</option></select></div>
    <div class="form-group"><label>NISN <span class="required">*</span></label><input type="text" id="nisn" value="${esc(currentUser.nisn || '')}" maxlength="10" required readonly style="background:var(--section)"></div>
    <div class="form-group"><label>Tempat Lahir <span class="required">*</span></label><input type="text" id="tempatLahir" required></div>
    <div class="form-group"><label>Tanggal Lahir <span class="required">*</span></label><input type="date" id="tanggalLahir" required></div>
    <div class="form-group"><label>Anak Ke- <span class="required">*</span></label><input type="number" id="anakKe" min="1" max="20" required></div>
    <div class="form-group full-width"><label>Alamat Rumah <span class="required">*</span></label><textarea id="alamat" rows="3" required></textarea></div>
    <div class="form-group"><label>No HP Siswa <span class="required">*</span></label><input type="tel" id="hpSiswa" placeholder="08xxx" required oninput="validateFieldLive(this,'phone')"><div class="field-hint" id="hpSiswaHint"></div></div>
    <div class="form-group"><label>Email Aktif <span class="required">*</span></label><input type="email" id="email" required oninput="validateFieldLive(this,'email')"><div class="field-hint" id="emailHint"></div></div>
  </div></div>
  <div class="form-section"><div class="section-header"><div class="section-icon orange">🏫</div><div><div class="section-title">Data Sekolah & Jalur</div></div></div>
  <div class="form-grid">
    <div class="form-group"><label>Sekolah Asal <span class="required">*</span></label><input type="text" id="sekolahAsal" required></div>
    <div class="form-group"><label>Tahun Lulus <span class="required">*</span></label><input type="number" id="tahunLulus" value="2026" required></div>
    <div class="form-group"><label>Jalur Daftar <span class="required">*</span></label><select id="jalurDaftar" required ${currentUser.jalur ? 'disabled' : ''}><option value="">-- Pilih --</option><option ${currentUser.jalur === 'Domisili' ? 'selected' : ''}>Domisili</option><option ${currentUser.jalur === 'Afirmasi' ? 'selected' : ''}>Afirmasi</option><option ${currentUser.jalur === 'Prestasi' ? 'selected' : ''}>Prestasi</option><option ${currentUser.jalur === 'Perpindahan Tugas Orang Tua' ? 'selected' : ''}>Perpindahan Tugas Orang Tua</option></select>${currentUser.jalur ? '<input type="hidden" id="jalurDaftarHidden" value="' + esc(currentUser.jalur) + '">' : ''}</div>
    <div class="form-group"><label>Tanggal Daftar Ulang</label><input type="date" id="tanggalDaftarUlang"></div>
  </div></div>
  <div class="form-section"><div class="section-header"><div class="section-icon purple">📷</div><div><div class="section-title">Pas Foto 3x4</div><div class="section-subtitle">Latar belakang merah, maks 500KB</div></div></div>
    <div class="photo-upload-area" id="photoUploadArea" onclick="document.getElementById('photoInput').click()">
      <input type="file" id="photoInput" accept="image/*" hidden onchange="handlePhoto(this)">
      <div id="photoPlaceholder"><div class="photo-upload-icon">📸</div><div class="photo-upload-text"><h4>Klik untuk upload foto</h4><p>JPG/PNG • Maks 500KB (otomatis dikompresi)</p></div></div>
      <div class="photo-preview" id="photoPreview"><img id="previewImg" src=""><span class="photo-info" id="photoInfo"></span><button type="button" class="photo-remove" onclick="event.stopPropagation();rmPhoto()">✕ Hapus</button></div>
    </div>
  </div>
  <div class="submit-section">
    <div class="agreement"><input type="checkbox" id="agreement"><label for="agreement">Saya menyatakan data yang diisi adalah <strong>benar</strong> dan dapat dipertanggungjawabkan.</label></div>
    <button type="submit" class="btn-submit" id="btnSubmit"><span class="btn-icon">📤</span><span class="btn-text">Kirim Daftar Ulang</span><div class="spinner"></div></button>
  </div></form></div>`;
  const d = new Date(), dd = String(d.getDate()).padStart(2, '0'), mm = String(d.getMonth() + 1).padStart(2, '0');
  const tdu = document.getElementById('tanggalDaftarUlang');
  if (tdu) tdu.value = d.getFullYear() + '-' + mm + '-' + dd;
}

function handlePhoto(inp) {
  if (!inp.files.length) return;
  const f = inp.files[0];
  if (!f.type.startsWith('image/')) { showToast('File harus berupa gambar', 'error'); return; }
  // Compress foto otomatis agar hasil akhir ≤ 500KB
  showToast('Mengompresi foto...', 'success');
  compressImage(f, 500, function(compressedBase64, sizeKB) {
    if (sizeKB > 500) {
      showToast('Foto gagal dikompresi ke bawah 500KB (' + sizeKB + 'KB). Gunakan foto yang lebih kecil.', 'error');
      return;
    }
    photoBase64 = compressedBase64;
    document.getElementById('photoUploadArea').classList.add('has-photo');
    document.getElementById('photoPlaceholder').style.display = 'none';
    document.getElementById('photoPreview').style.display = 'flex';
    document.getElementById('previewImg').src = photoBase64;
    document.getElementById('photoInfo').textContent = f.name + ' (' + sizeKB + 'KB)';
    showToast('Foto berhasil dikompresi: ' + sizeKB + 'KB', 'success');
  });
}

function compressImage(file, maxKB, callback) {
  const reader = new FileReader();
  reader.onload = function(e) {
    const img = new Image();
    img.onload = function() {
      const canvas = document.createElement('canvas');
      // Mulai dari max 600px, turunkan jika perlu
      var maxDim = 600;
      var quality = 0.7;
      var attempts = 0;
      
      function tryCompress() {
        let w = img.width, h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
          else { w = Math.round(w * maxDim / h); h = maxDim; }
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', quality);
        const sizeKB = Math.round(compressed.length * 3 / 4 / 1024);
        
        if (sizeKB > maxKB && attempts < 5) {
          // Turunkan quality dan/atau dimensi
          attempts++;
          quality = Math.max(0.2, quality - 0.15);
          maxDim = Math.max(300, maxDim - 80);
          tryCompress();
        } else {
          callback(compressed, sizeKB);
        }
      }
      tryCompress();
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function rmPhoto() {
  photoBase64 = null;
  document.getElementById('photoUploadArea').classList.remove('has-photo');
  document.getElementById('photoPlaceholder').style.display = '';
  document.getElementById('photoPreview').style.display = 'none';
  document.getElementById('photoInput').value = '';
}

async function submitReg(e) {
  e.preventDefault();
  const ag = document.getElementById('agreement');
  if (!ag.checked) { showToast('Centang pernyataan kebenaran data', 'error'); return; }
  if (!photoBase64) { showToast('Upload foto terlebih dahulu', 'error'); return; }
  // Validate phone, email & KK
  const hp = document.getElementById('hpSiswa').value.trim();
  const hpOrtu = document.getElementById('hpOrtu').value.trim();
  const em = document.getElementById('email').value.trim();
  const kk = document.getElementById('noKK').value.trim();
  if (!validators.kk(kk)) { showToast('Nomor KK harus 16 digit', 'error'); return; }
  if (!validators.phone(hpOrtu)) { showToast('No HP Orang Tua tidak valid (minimal 8 digit angka)', 'error'); return; }
  if (!validators.phone(hp)) { showToast('No HP Siswa tidak valid (minimal 8 digit angka)', 'error'); return; }
  if (!validators.email(em)) { showToast('Format email tidak valid', 'error'); return; }
  const btn = document.getElementById('btnSubmit');
  if (btn.disabled) return; // Prevent double submit
  btn.classList.add('loading'); btn.disabled = true;
  const ids = ['noKK', 'namaAyah', 'pekerjaanAyah', 'pendidikanAyah', 'namaIbu', 'pekerjaanIbu', 'pendidikanIbu', 'hpOrtu', 'namaCalon', 'jenisKelamin', 'nisn', 'alamat', 'tempatLahir', 'tanggalLahir', 'anakKe', 'hpSiswa', 'email', 'sekolahAsal', 'tahunLulus', 'tanggalDaftarUlang', 'jalurDaftar'];
  const fd = { action: 'register', foto: photoBase64 };
  ids.forEach(id => { const el = document.getElementById(id); if (el) fd[id] = el.value.trim(); });
  const hid = document.getElementById('jalurDaftarHidden');
  if (hid) fd.jalurDaftar = hid.value;
  try {
    const res = await api(fd, 120000); // 120 detik timeout untuk upload foto
    if (res.status === 'success') {
      document.getElementById('modalNo').textContent = res.data.noPendaftaran;
      document.getElementById('modalNama').textContent = res.data.nama;
      document.getElementById('modalTime').textContent = res.data.timestamp;
      document.getElementById('successModal').classList.add('show');
    } else { showToast(res.message, 'error'); }
  } catch (err) { showToast('Gagal mengirim data. ' + err.message, 'error'); }
  finally { btn.classList.remove('loading'); btn.disabled = false; }
}

function closeModal() { document.getElementById('successModal').classList.remove('show'); }

async function loadMyData(c) {
  c.innerHTML = '<div class="loading-box"><div class="spinner-lg"></div><p>Memuat data...</p></div>';
  try {
    const res = await api({ action: 'getMyData', nisn: currentUser.nisn || currentUser.username });
    if (res.status !== 'success' || !res.data.registered) {
      c.innerHTML = '<div class="mydata-empty"><div class="empty-icon">📋</div><h3>Belum Ada Data</h3><p>Anda belum melakukan daftar ulang. Silakan isi form di menu "Daftar Ulang".</p></div>';
      return;
    }
    const d = res.data.data;
    const fields = [['No. Urut', d.no], ['Waktu Daftar', d.timestamp], ['No. KK', d.noKK], ['Nama Ayah/Wali', d.namaAyah], ['Pekerjaan Ayah', d.pekerjaanAyah], ['Pendidikan Ayah', d.pendidikanAyah], ['Nama Ibu/Wali', d.namaIbu], ['Pekerjaan Ibu', d.pekerjaanIbu], ['Pendidikan Ibu', d.pendidikanIbu], ['HP Orang Tua', d.hpOrtu], ['Nama Peserta Didik', d.namaCalon], ['Jenis Kelamin', d.jenisKelamin], ['NISN', d.nisn], ['Alamat', d.alamat], ['Tempat Lahir', d.tempatLahir], ['Tanggal Lahir', d.tanggalLahir], ['Anak Ke-', d.anakKe], ['HP Siswa', d.hpSiswa], ['Email', d.email], ['Sekolah Asal', d.sekolahAsal], ['Tahun Lulus', d.tahunLulus], ['Tgl Daftar Ulang', d.tanggalDaftarUlang], ['Jalur', d.jalurDaftar], ['Status', d.status]];
    let html = '<div class="mydata-card"><div class="mydata-header"><h3>✅ Data Daftar Ulang Anda</h3></div><div class="mydata-body">';
    fields.forEach(([l, v]) => { html += `<div class="mydata-row"><span class="mydata-label">${esc(l)}</span><span class="mydata-value">${esc(v) || '-'}</span></div>`; });
    html += '</div></div>'; c.innerHTML = html;
  } catch (err) { c.innerHTML = '<p>Gagal memuat data</p>'; }
}

// === CETAK KARTU BUKTI DAFTAR ULANG ===
async function loadCetakKartu(c) {
  c.innerHTML = '<div class="loading-box"><div class="spinner-lg"></div><p>Memuat data...</p></div>';
  try {
    const res = await api({ action: 'getMyData', nisn: currentUser.nisn || currentUser.username });
    if (res.status !== 'success' || !res.data.registered) {
      c.innerHTML = '<div class="mydata-empty"><div class="empty-icon">🎫</div><h3>Belum Ada Data</h3><p>Anda belum melakukan daftar ulang. Cetak bukti setelah mengisi form daftar ulang.</p></div>';
      return;
    }
    const d = res.data.data;
    const verCode = 'SPMB-' + String(d.nisn).slice(-4) + '-' + String(d.no).padStart(4, '0');
    c.innerHTML = `<div class="password-card" style="max-width:100%">
      <h3>🎫 Bukti Daftar Ulang</h3>
      <p style="font-size:.85rem;color:var(--text2);margin-bottom:20px">Klik tombol di bawah untuk mencetak kartu bukti daftar ulang Anda.</p>
      <div class="kartu-preview">
        <div class="kartu-header-preview">
          <div style="font-weight:800;font-size:1.1rem;color:#1a237e">KARTU BUKTI DAFTAR ULANG</div>
          <div style="font-size:.85rem;font-weight:600;color:#334155">SMA Negeri 4 Mataram — TP 2026/2027</div>
        </div>
        <div class="kartu-body-preview">
          <div class="kartu-row"><span>No. Urut</span><strong>${esc(d.no)}</strong></div>
          <div class="kartu-row"><span>Nama</span><strong>${esc(d.namaCalon)}</strong></div>
          <div class="kartu-row"><span>NISN</span><strong>${esc(d.nisn)}</strong></div>
          <div class="kartu-row"><span>Jenis Kelamin</span><strong>${esc(d.jenisKelamin)}</strong></div>
          <div class="kartu-row"><span>Sekolah Asal</span><strong>${esc(d.sekolahAsal)}</strong></div>
          <div class="kartu-row"><span>Jalur</span><strong>${esc(d.jalurDaftar)}</strong></div>
          <div class="kartu-row"><span>Tgl Daftar Ulang</span><strong>${esc(d.tanggalDaftarUlang)}</strong></div>
          <div class="kartu-row"><span>Kode Verifikasi</span><strong style="color:#1a237e;font-family:monospace">${verCode}</strong></div>
        </div>
      </div>
      <div style="display:flex;gap:12px;margin-top:20px;flex-wrap:wrap">
        <button class="btn-submit" style="flex:1;min-width:200px" onclick="cetakKartu()"><span class="btn-icon">🖨️</span><span class="btn-text">Cetak Kartu</span></button>
      </div>
    </div>`;
  } catch (err) { c.innerHTML = '<p>Gagal memuat data</p>'; }
}

async function cetakKartu() {
  try {
    const res = await api({ action: 'getMyData', nisn: currentUser.nisn || currentUser.username });
    if (res.status !== 'success' || !res.data.registered) { showToast('Data belum tersedia', 'error'); return; }
    const d = res.data.data;
    const verCode = 'SPMB-' + String(d.nisn).slice(-4) + '-' + String(d.no).padStart(4, '0');
    const pw = window.open('', '_blank', 'width=650,height=500');
    pw.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Kartu Bukti Daftar Ulang</title>
    <style>
      @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap');
      *{margin:0;padding:0;box-sizing:border-box}
      body{font-family:'Inter',sans-serif;display:flex;justify-content:center;align-items:center;min-height:100vh;background:#f1f5f9;padding:20px}
      .card{width:550px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 8px 32px rgba(0,0,0,.12)}
      .card-head{background:linear-gradient(135deg,#0f1b4d,#1e3a8a,#2563eb);color:#fff;padding:24px;text-align:center;position:relative}
      .card-head::after{content:'';position:absolute;bottom:-1px;left:0;right:0;height:12px;background:#fff;border-radius:12px 12px 0 0}
      .card-head h1{font-size:1.1rem;font-weight:800;letter-spacing:.5px}
      .card-head h2{font-size:.88rem;font-weight:600;opacity:.85;margin-top:4px}
      .card-body{padding:24px 28px}
      .row{display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid #f1f5f9;font-size:.85rem}
      .row:last-child{border-bottom:none}
      .row span{color:#64748b;font-weight:500}
      .row strong{color:#0f172a;text-align:right;max-width:60%}
      .card-footer{background:#f8fafc;padding:16px 28px;text-align:center;border-top:1px solid #e2e8f0}
      .ver{font-family:monospace;font-size:1.1rem;font-weight:800;color:#1a237e;letter-spacing:2px;background:#eff6ff;padding:8px 16px;border-radius:8px;display:inline-block;border:2px dashed #93c5fd}
      .stamp{margin-top:16px;font-size:.72rem;color:#94a3b8}
      .no-print{text-align:center;margin-bottom:20px}
      @media print{.no-print{display:none!important}body{background:#fff}@page{margin:10mm}}
    </style></head><body>
    <div>
      <div class="no-print">
        <button onclick="window.print()" style="padding:10px 30px;background:#1a237e;color:#fff;border:none;border-radius:8px;font-size:.9rem;font-weight:600;cursor:pointer;margin-right:10px">🖨️ Cetak</button>
        <button onclick="window.close()" style="padding:10px 20px;background:#e2e8f0;color:#333;border:none;border-radius:8px;font-size:.9rem;cursor:pointer">✖ Tutup</button>
      </div>
      <div class="card">
        <div class="card-head">
          <h1>KARTU BUKTI DAFTAR ULANG</h1>
          <h2>SMA NEGERI 4 MATARAM — TP 2026/2027</h2>
        </div>
        <div class="card-body">
          <div class="row"><span>No. Urut Pendaftaran</span><strong>${esc(d.no)}</strong></div>
          <div class="row"><span>Nama Lengkap</span><strong>${esc(d.namaCalon)}</strong></div>
          <div class="row"><span>NISN</span><strong>${esc(d.nisn)}</strong></div>
          <div class="row"><span>Jenis Kelamin</span><strong>${esc(d.jenisKelamin)}</strong></div>
          <div class="row"><span>Tempat, Tanggal Lahir</span><strong>${esc(d.tempatLahir)}, ${esc(d.tanggalLahir)}</strong></div>
          <div class="row"><span>Sekolah Asal</span><strong>${esc(d.sekolahAsal)}</strong></div>
          <div class="row"><span>Jalur Pendaftaran</span><strong>${esc(d.jalurDaftar)}</strong></div>
          <div class="row"><span>Tanggal Daftar Ulang</span><strong>${esc(d.tanggalDaftarUlang)}</strong></div>
          <div class="row"><span>Status</span><strong style="color:#059669">✅ ${esc(d.status) || 'Terdaftar'}</strong></div>
        </div>
        <div class="card-footer">
          <div style="font-size:.78rem;color:#64748b;margin-bottom:8px">Kode Verifikasi</div>
          <div class="ver">${verCode}</div>
          <div class="stamp">Dicetak pada ${new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })} ${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WITA<br>Sistem SPMB 2026 — SMAN 4 Mataram</div>
        </div>
      </div>
    </div>
    </body></html>`);
    pw.document.close();
  } catch (err) { showToast('Gagal memuat', 'error'); }
}

async function loadEditData(c) {
  c.innerHTML = '<div class="loading-box"><div class="spinner-lg"></div><p>Memuat data...</p></div>';
  try {
    const res = await api({ action: 'getMyData', nisn: currentUser.nisn || currentUser.username });
    if (res.status !== 'success' || !res.data.registered) {
      c.innerHTML = '<div class="mydata-empty"><div class="empty-icon">📋</div><h3>Belum Ada Data</h3><p>Anda belum melakukan daftar ulang.</p></div>';
      return;
    }
    const d = res.data.data;
    // Helper: generate select with selected value
    const selOpt = (opts, val) => opts.map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('');
    const pekerjaanAyahList = ['', 'PNS/ASN', 'TNI/Polri', 'Pegawai Swasta', 'Wiraswasta', 'Petani', 'Nelayan', 'Buruh', 'Pedagang', 'Pensiunan', 'Tidak Bekerja', 'Lainnya'];
    const pekerjaanIbuList = ['', 'PNS/ASN', 'TNI/Polri', 'Pegawai Swasta', 'Wiraswasta', 'Ibu Rumah Tangga', 'Petani', 'Pedagang', 'Buruh', 'Pensiunan', 'Tidak Bekerja', 'Lainnya'];
    const pendidikanList = ['', 'SD/Sederajat', 'SMP/Sederajat', 'SMA/Sederajat', 'D1', 'D2', 'D3', 'D4/S1', 'S2', 'S3', 'Tidak Sekolah'];
    const selJK = v => `<option value="">-- Pilih --</option><option ${v === 'Laki-laki' ? 'selected' : ''}>Laki-laki</option><option ${v === 'Perempuan' ? 'selected' : ''}>Perempuan</option>`;
    // Fix date format: convert dd/MM/yyyy to yyyy-MM-dd for input[type=date]
    let tglLahir = d.tanggalLahir || '';
    if (tglLahir && /^\d{2}\/\d{2}\/\d{4}$/.test(tglLahir)) {
      const parts = tglLahir.split('/');
      tglLahir = parts[2] + '-' + parts[1] + '-' + parts[0];
    }
    c.innerHTML = `<div class="form-card"><form onsubmit="saveMyData(event)">
    <div class="form-section"><div class="section-header"><div class="section-icon blue">👨‍👩‍👧</div><div><div class="section-title">Data Orang Tua</div></div></div>
    <div class="form-grid">
      <div class="form-group full-width"><label>No. KK</label><input type="text" id="eNoKK" value="${esc(d.noKK || '')}" oninput="validateFieldLive(this,'kk')"><div class="field-hint" id="eNoKKHint"></div></div>
      <div class="form-group"><label>Nama Ayah/Wali</label><input type="text" id="eNamaAyah" value="${esc(d.namaAyah || '')}"></div>
      <div class="form-group"><label>Pekerjaan Ayah</label><select id="ePekerjaanAyah"><option value="">-- Pilih --</option>${selOpt(pekerjaanAyahList.filter(x => x), d.pekerjaanAyah || '')}</select></div>
      <div class="form-group"><label>Pendidikan Ayah</label><select id="ePendidikanAyah"><option value="">-- Pilih --</option>${selOpt(pendidikanList.filter(x => x), d.pendidikanAyah || '')}</select></div>
      <div class="form-group"><label>Nama Ibu/Wali</label><input type="text" id="eNamaIbu" value="${esc(d.namaIbu || '')}"></div>
      <div class="form-group"><label>Pekerjaan Ibu</label><select id="ePekerjaanIbu"><option value="">-- Pilih --</option>${selOpt(pekerjaanIbuList.filter(x => x), d.pekerjaanIbu || '')}</select></div>
      <div class="form-group"><label>Pendidikan Ibu</label><select id="ePendidikanIbu"><option value="">-- Pilih --</option>${selOpt(pendidikanList.filter(x => x), d.pendidikanIbu || '')}</select></div>
      <div class="form-group"><label>HP Orang Tua</label><input type="tel" id="eHpOrtu" value="${esc(d.hpOrtu || '')}" oninput="validateFieldLive(this,'phone')"><div class="field-hint" id="eHpOrtuHint"></div></div>
    </div></div>
    <div class="form-section"><div class="section-header"><div class="section-icon green">🎓</div><div><div class="section-title">Data Peserta Didik</div></div></div>
    <div class="form-grid">
      <div class="form-group full-width"><label>Nama Lengkap</label><input type="text" id="eNamaCalon" value="${esc(d.namaCalon || '')}"></div>
      <div class="form-group"><label>Jenis Kelamin</label><select id="eJenisKelamin">${selJK(d.jenisKelamin)}</select></div>
      <div class="form-group"><label>NISN</label><input type="text" value="${esc(d.nisn || '')}" readonly style="background:var(--section)"></div>
      <div class="form-group"><label>Tempat Lahir</label><input type="text" id="eTempatLahir" value="${esc(d.tempatLahir || '')}"></div>
      <div class="form-group"><label>Tanggal Lahir</label><input type="date" id="eTanggalLahir" value="${esc(tglLahir)}"></div>
      <div class="form-group"><label>Anak Ke-</label><input type="number" id="eAnakKe" value="${esc(d.anakKe || '')}"></div>
      <div class="form-group full-width"><label>Alamat</label><textarea id="eAlamat" rows="3">${esc(d.alamat || '')}</textarea></div>
      <div class="form-group"><label>HP Siswa</label><input type="tel" id="eHpSiswa" value="${esc(d.hpSiswa || '')}" oninput="validateFieldLive(this,'phone')"><div class="field-hint" id="eHpSiswaHint"></div></div>
      <div class="form-group"><label>Email</label><input type="email" id="eEmail" value="${esc(d.email || '')}" oninput="validateFieldLive(this,'email')"><div class="field-hint" id="eEmailHint"></div></div>
      <div class="form-group"><label>Sekolah Asal</label><input type="text" id="eSekolahAsal" value="${esc(d.sekolahAsal || '')}"></div>
    </div></div>
    <div class="submit-section"><button type="submit" class="btn-submit" id="btnSaveEdit"><span class="btn-icon">💾</span><span class="btn-text">Simpan Perubahan</span><div class="spinner"></div></button></div>
    </form></div>`;
  } catch (err) { c.innerHTML = '<p>Gagal memuat data</p>'; }
}

async function saveMyData(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSaveEdit');
  if (btn.disabled) return;
  btn.classList.add('loading'); btn.disabled = true;
  const fd = {
    action: 'updateMyData', nisn: currentUser.nisn || currentUser.username,
    noKK: document.getElementById('eNoKK').value,
    namaAyah: document.getElementById('eNamaAyah').value,
    pekerjaanAyah: document.getElementById('ePekerjaanAyah').value,
    pendidikanAyah: document.getElementById('ePendidikanAyah').value,
    namaIbu: document.getElementById('eNamaIbu').value,
    pekerjaanIbu: document.getElementById('ePekerjaanIbu').value,
    pendidikanIbu: document.getElementById('ePendidikanIbu').value,
    hpOrtu: document.getElementById('eHpOrtu').value,
    namaCalon: document.getElementById('eNamaCalon').value,
    jenisKelamin: document.getElementById('eJenisKelamin').value,
    alamat: document.getElementById('eAlamat').value,
    tempatLahir: document.getElementById('eTempatLahir').value,
    tanggalLahir: document.getElementById('eTanggalLahir').value,
    anakKe: document.getElementById('eAnakKe').value,
    hpSiswa: document.getElementById('eHpSiswa').value,
    email: document.getElementById('eEmail').value,
    sekolahAsal: document.getElementById('eSekolahAsal').value
  };
  try {
    const res = await api(fd);
    showToast(res.message, res.status === 'success' ? 'success' : 'error');
  } catch (err) { showToast('Gagal menyimpan', 'error'); }
  finally { btn.classList.remove('loading'); btn.disabled = false; }
}

// === PASSWORD ===
function showPasswordForm(c, role) {
  c.innerHTML = `<div class="password-card"><h3>🔐 Ubah Password</h3>
    <div class="password-field"><label>Password Lama</label><div class="pw-input-wrap"><input type="password" id="oldPw"><button type="button" class="pw-toggle" onclick="togglePwVis(this)">👁️</button></div></div>
    <div class="password-field"><label>Password Baru</label><div class="pw-input-wrap"><input type="password" id="newPw" oninput="checkPwStrength(this.value)"><button type="button" class="pw-toggle" onclick="togglePwVis(this)">👁️</button></div><div class="pw-strength" id="pwStrength"></div></div>
    <div class="password-field"><label>Konfirmasi Password Baru</label><div class="pw-input-wrap"><input type="password" id="newPw2"><button type="button" class="pw-toggle" onclick="togglePwVis(this)">👁️</button></div></div>
    <button class="btn-password" onclick="changePw()">Simpan Password</button></div>`;
}

function togglePwVis(btn) {
  const input = btn.previousElementSibling;
  if (input.type === 'password') { input.type = 'text'; btn.textContent = '🙈'; }
  else { input.type = 'password'; btn.textContent = '👁️'; }
}

function checkPwStrength(pw) {
  const el = document.getElementById('pwStrength');
  if (!el) return;
  if (!pw) { el.innerHTML = ''; return; }
  let score = 0;
  if (pw.length >= 4) score++;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^a-zA-Z0-9]/.test(pw)) score++;
  const labels = ['', 'Lemah', 'Cukup', 'Baik', 'Kuat', 'Sangat Kuat'];
  const colors = ['', '#dc2626', '#f59e0b', '#059669', '#059669', '#059669'];
  const widths = ['', '20%', '40%', '60%', '80%', '100%'];
  el.innerHTML = `<div class="pw-bar"><div class="pw-fill" style="width:${widths[score]};background:${colors[score]}"></div></div><span style="font-size:.72rem;color:${colors[score]};font-weight:600">${labels[score]}</span>`;
}

async function changePw() {
  const o = document.getElementById('oldPw').value, n = document.getElementById('newPw').value, n2 = document.getElementById('newPw2').value;
  if (!o || !n || !n2) { showToast('Semua kolom wajib diisi', 'error'); return; }
  if (n !== n2) { showToast('Password baru tidak cocok', 'error'); return; }
  if (n.length < 4) { showToast('Password minimal 4 karakter', 'error'); return; }
  try {
    const res = await api({ action: 'changePassword', username: currentUser.username, oldPassword: o, newPassword: n });
    showToast(res.message, res.status === 'success' ? 'success' : 'error');
    if (res.status === 'success') { document.getElementById('oldPw').value = ''; document.getElementById('newPw').value = ''; document.getElementById('newPw2').value = ''; const ps = document.getElementById('pwStrength'); if (ps) ps.innerHTML = ''; }
  } catch (err) { showToast('Gagal mengubah password', 'error'); }
}

// === UTILS ===
function toggleSidebar(id) {
  const sidebar = document.getElementById(id);
  const overlayId = id === 'adminSidebar' ? 'adminOverlay' : 'studentOverlay';
  const overlay = document.getElementById(overlayId);
  if (window.innerWidth <= 768) {
    const isOpen = sidebar.classList.contains('show');
    if (isOpen) { closeSidebar(id, overlayId); }
    else { sidebar.classList.add('show'); if (overlay) { overlay.style.display = 'block'; requestAnimationFrame(() => overlay.classList.add('active')); } }
  } else {
    sidebar.classList.toggle('collapsed');
  }
}
function closeSidebar(sidebarId, overlayId) {
  const sidebar = document.getElementById(sidebarId);
  const overlay = document.getElementById(overlayId);
  sidebar.classList.remove('show');
  if (overlay) { overlay.classList.remove('active'); setTimeout(() => { if (!overlay.classList.contains('active')) overlay.style.display = 'none'; }, 350); }
}

function showToast(msg, type = 'error') {
  const ex = document.querySelector('.toast'); if (ex) ex.remove();
  const t = document.createElement('div'); t.className = 'toast ' + type; t.textContent = msg; document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 4000);
}

// === SCROLL TO TOP ===
(function () {
  const btn = document.createElement('button');
  btn.className = 'scroll-top';
  btn.innerHTML = '↑';
  btn.setAttribute('aria-label', 'Kembali ke atas');
  document.body.appendChild(btn);
  window.addEventListener('scroll', () => {
    if (window.scrollY > 300) btn.classList.add('visible');
    else btn.classList.remove('visible');
  }, { passive: true });
  btn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
})();

// === TABLE SEARCH FILTER ===
function addTableSearch(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const tableCard = container.querySelector('.table-card');
  if (!tableCard) return;
  const header = tableCard.querySelector('.table-header');
  if (!header || header.querySelector('.search-bar')) return;
  const search = document.createElement('div');
  search.className = 'search-bar';
  search.innerHTML = '<span class="search-icon">🔍</span><input type="text" placeholder="Cari siswa..." oninput="filterTable(this)"><button class="search-clear" onclick="this.previousElementSibling.value=\'\';filterTable(this.previousElementSibling);this.classList.remove(\'visible\')">✕</button>';
  header.appendChild(search);
}
function filterTable(input) {
  const val = input.value.toLowerCase();
  const clearBtn = input.nextElementSibling;
  if (clearBtn) clearBtn.classList.toggle('visible', val.length > 0);
  const table = input.closest('.table-card').querySelector('table');
  if (!table) return;
  const rows = table.querySelectorAll('tbody tr');
  let count = 0;
  rows.forEach(row => {
    const text = row.textContent.toLowerCase();
    const match = text.includes(val);
    row.style.display = match ? '' : 'none';
    if (match) count++;
  });
}
