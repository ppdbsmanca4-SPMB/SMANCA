/**
 * SISTEM DAFTAR ULANG SPMB 2026 - SMAN 4 MATARAM
 * Google Apps Script Backend v2.0
 * Features: Auth, Admin Dashboard, User Management, Stats
 */

// ===== KONFIGURASI =====
const SPREADSHEET_ID = '1gZsOm3AJn_V7FtKjogT71csotAYDX_vrLwkdC5HJ0u0';
const SHEET_DAFTAR = 'Daftar Ulang';
const SHEET_USERS = 'Users';
const FOLDER_ID = '1nzSH3UObinBnb-0DxHFn9TmBOpUI7ZwU';

const KUOTA = {
  'Domisili': 200,
  'Afirmasi': 50,
  'Prestasi': 80,
  'Perpindahan Tugas Orang Tua': 20
};

const HEADERS_DAFTAR = [
  'No','Timestamp','Nomor Kartu Keluarga','Nama Ayah/Wali','Pekerjaan Ayah/Wali',
  'Pendidikan Terakhir Ayah/Wali','Nama Ibu/Wali','Pekerjaan Ibu/Wali',
  'Pendidikan Terakhir Ibu/Wali','No HP/WA Orang Tua/Wali','Nama Calon Peserta Didik',
  'Jenis Kelamin','NISN','Alamat Rumah','Tempat Lahir','Tanggal Lahir','Anak Ke-',
  'No HP/WA','Alamat Email Aktif','Nama Sekolah Asal','Tahun Lulus',
  'Tanggal Daftar Ulang','Jalur Daftar','Link Foto','Status'
];

const HEADERS_USERS = ['Username','Password','Role','Nama','NISN','CreatedAt','Jalur','StatusDaftar'];

// ===== SETUP =====
function setupSheet() {
  const ss = getSpreadsheet();

  // Setup Daftar Ulang sheet
  let sheetD = ss.getSheetByName(SHEET_DAFTAR);
  if (!sheetD) sheetD = ss.insertSheet(SHEET_DAFTAR);
  const hdrD = sheetD.getRange(1, 1, 1, HEADERS_DAFTAR.length);
  hdrD.setValues([HEADERS_DAFTAR]);
  hdrD.setFontWeight('bold').setBackground('#1a237e').setFontColor('#fff').setHorizontalAlignment('center').setWrap(true);
  sheetD.setFrozenRows(1);

  // Setup Users sheet
  let sheetU = ss.getSheetByName(SHEET_USERS);
  if (!sheetU) sheetU = ss.insertSheet(SHEET_USERS);
  const hdrU = sheetU.getRange(1, 1, 1, HEADERS_USERS.length);
  hdrU.setValues([HEADERS_USERS]);
  hdrU.setFontWeight('bold').setBackground('#1a237e').setFontColor('#fff').setHorizontalAlignment('center');
  sheetU.setFrozenRows(1);

  // Create default admin account if not exists
  if (!findUser('admin')) {
    sheetU.appendRow(['admin', hashPw('admin2026'), 'admin', 'Administrator', '', new Date().toISOString(), '', '']);
  }

  Logger.log('Setup complete!');
}

function getSpreadsheet() {
  return SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

// ===== HTTP HANDLERS =====
function doGet(e) {
  return jsonResponse(true, 'SPMB SMAN 4 Mataram API v2.0 Active');
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    const action = data.action || 'register';

    switch (action) {
      case 'login': return handleLogin(data);
      case 'register': return handleRegister(data);
      case 'changePassword': return handleChangePassword(data);
      case 'getStats': return handleGetStats(data);
      case 'getDataByJalur': return handleGetDataByJalur(data);
      case 'getAllUsers': return handleGetAllUsers(data);
      case 'editUser': return handleEditUser(data);
      case 'deleteUser': return handleDeleteUser(data);
      case 'resetPassword': return handleResetPassword(data);
      case 'getMyData': return handleGetMyData(data);
      case 'updateMyData': return handleUpdateMyData(data);
      case 'addStudent': return handleAddStudent(data);
      case 'importStudents': return handleImportStudents(data);
      default: return jsonResponse(false, 'Unknown action: ' + action);
    }
  } catch (error) {
    Logger.log('Error: ' + error.toString());
    return jsonResponse(false, 'Terjadi kesalahan server. Silakan coba lagi.');
  }
}

// ===== AUTH =====
function handleLogin(data) {
  const { username, password } = data;
  if (!username || !password) return jsonResponse(false, 'Username dan password wajib diisi');

  const user = findUser(username.toString().trim());
  if (!user) return jsonResponse(false, 'Akun tidak ditemukan');

  const hashed = hashPw(password.toString());
  let passwordMatch = false;

  if (user.password.toString() === hashed) {
    // Password sudah di-hash dan cocok
    passwordMatch = true;
  } else if (user.password.toString() === password.toString()) {
    // Password masih plain text (akun lama) — auto-migrate ke hash
    passwordMatch = true;
    const sheet = getSpreadsheet().getSheetByName(SHEET_USERS);
    const allData = sheet.getDataRange().getValues();
    for (let i = 1; i < allData.length; i++) {
      if (allData[i][0].toString().trim() === username.toString().trim()) {
        sheet.getRange(i + 1, 2).setValue(hashed);
        break;
      }
    }
  }

  if (!passwordMatch) return jsonResponse(false, 'Password salah');

  return jsonResponse(true, 'Login berhasil', {
    username: user.username,
    role: user.role,
    nama: user.nama,
    nisn: user.nisn,
    jalur: user.jalur || '',
    statusDaftar: user.statusDaftar || ''
  });
}

function handleChangePassword(data) {
  const { username, oldPassword, newPassword } = data;
  if (!username || !oldPassword || !newPassword) return jsonResponse(false, 'Data tidak lengkap');
  if (newPassword.length < 4) return jsonResponse(false, 'Password minimal 4 karakter');

  const sheet = getSpreadsheet().getSheetByName(SHEET_USERS);
  const allData = sheet.getDataRange().getValues();

  for (let i = 1; i < allData.length; i++) {
    if (allData[i][0].toString().trim() === username.toString().trim()) {
      const stored = allData[i][1].toString();
      const oldHashed = hashPw(oldPassword.toString());
      if (stored !== oldHashed && stored !== oldPassword.toString()) return jsonResponse(false, 'Password lama salah');
      sheet.getRange(i + 1, 2).setValue(hashPw(newPassword));
      return jsonResponse(true, 'Password berhasil diubah');
    }
  }
  return jsonResponse(false, 'User tidak ditemukan');
}

// ===== REGISTRATION =====
function handleRegister(data) {
  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_DAFTAR);
  if (!sheet) return jsonResponse(false, 'Sheet Daftar Ulang tidak ditemukan');

  // Auth check: siswa harus login
  if (!data.nisn || !findUser(data.nisn.toString().trim())) {
    return jsonResponse(false, 'Anda harus login terlebih dahulu');
  }

  // Check duplicate NISN
  if (checkDuplicate(data.nisn)) {
    return jsonResponse(false, 'NISN ini sudah terdaftar. Anda sudah melakukan daftar ulang.');
  }

  const lastRow = sheet.getLastRow();
  const nextNo = lastRow > 0 ? lastRow : 1;
  const now = new Date();
  const timestamp = Utilities.formatDate(now, 'Asia/Makassar', 'dd/MM/yyyy HH:mm:ss');

  // Handle photo
  let photoUrl = '';
  if (data.foto) photoUrl = savePhoto(data.foto, data.namaCalon);

  const rowData = [
    nextNo, timestamp, data.noKK || '', data.namaAyah || '', data.pekerjaanAyah || '',
    data.pendidikanAyah || '', data.namaIbu || '', data.pekerjaanIbu || '',
    data.pendidikanIbu || '', data.hpOrtu || '', data.namaCalon || '',
    data.jenisKelamin || '', data.nisn || '', data.alamat || '', data.tempatLahir || '',
    data.tanggalLahir || '', data.anakKe || '', data.hpSiswa || '', data.email || '',
    data.sekolahAsal || '', data.tahunLulus || '',
    data.tanggalDaftarUlang || Utilities.formatDate(now, 'Asia/Makassar', 'dd/MM/yyyy'),
    data.jalurDaftar || '', photoUrl, 'Terdaftar'
  ];

  sheet.appendRow(rowData);

  // Auto-create student account if not exists, then update status
  createStudentAccount(data.nisn, data.namaCalon, data.jalurDaftar);
  updateUserStatus(data.nisn, 'Sudah Daftar Ulang');

  return jsonResponse(true, 'Pendaftaran ulang berhasil!', {
    noPendaftaran: nextNo, nama: data.namaCalon, timestamp: timestamp
  });
}

// ===== ADMIN: STATS =====
function handleGetStats(data) {
  if (!verifyAdmin(data.username)) return jsonResponse(false, 'Akses ditolak');

  const sheet = getSpreadsheet().getSheetByName(SHEET_DAFTAR);
  if (!sheet || sheet.getLastRow() <= 1) {
    return jsonResponse(true, 'OK', {
      total: 0, laki: 0, perempuan: 0,
      jalurStats: Object.keys(KUOTA).map(j => ({ jalur: j, terdaftar: 0, kuota: KUOTA[j] })),
      kuota: KUOTA
    });
  }

  const allData = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS_DAFTAR.length).getValues();
  let laki = 0, perempuan = 0;
  const jalurCount = {};

  allData.forEach(row => {
    const jk = row[11].toString().trim();
    if (jk === 'Laki-laki') laki++;
    else if (jk === 'Perempuan') perempuan++;
    const jalur = row[22].toString().trim() || 'Lainnya';
    jalurCount[jalur] = (jalurCount[jalur] || 0) + 1;
  });

  const jalurStats = Object.keys(KUOTA).map(j => ({
    jalur: j, terdaftar: jalurCount[j] || 0, kuota: KUOTA[j]
  }));

  return jsonResponse(true, 'OK', {
    total: allData.length, laki, perempuan, jalurStats, kuota: KUOTA
  });
}

// ===== ADMIN: DATA BY JALUR =====
function handleGetDataByJalur(data) {
  if (!verifyAdmin(data.username)) return jsonResponse(false, 'Akses ditolak');

  const sheet = getSpreadsheet().getSheetByName(SHEET_DAFTAR);
  if (!sheet || sheet.getLastRow() <= 1) return jsonResponse(true, 'OK', { rows: [] });

  const allData = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS_DAFTAR.length).getValues();
  let filtered = allData;

  if (data.jalur && data.jalur !== 'Semua') {
    filtered = allData.filter(row => row[22].toString().trim() === data.jalur.toString().trim());
  }

  const rows = filtered.map(row => ({
    no: row[0], timestamp: row[1], noKK: row[2], namaAyah: row[3],
    namaCalon: row[10], jenisKelamin: row[11], nisn: row[12],
    alamat: row[13], tempatLahir: row[14], tanggalLahir: row[15],
    hpSiswa: row[17], email: row[18], sekolahAsal: row[19],
    tahunLulus: row[20], tanggalDaftarUlang: row[21], jalurDaftar: row[22],
    linkFoto: row[23], status: row[24]
  }));

  return jsonResponse(true, 'OK', { rows, total: rows.length });
}

// ===== ADMIN: ALL USERS =====
function handleGetAllUsers(data) {
  if (!verifyAdmin(data.username)) return jsonResponse(false, 'Akses ditolak');

  const sheet = getSpreadsheet().getSheetByName(SHEET_USERS);
  if (!sheet || sheet.getLastRow() <= 1) return jsonResponse(true, 'OK', { users: [] });

  const allData = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS_USERS.length).getValues();
  const users = allData.map(row => ({
    username: row[0], role: row[2], nama: row[3], nisn: row[4], createdAt: row[5], jalur: row[6]||'', statusDaftar: row[7]||''
  }));

  return jsonResponse(true, 'OK', { users });
}

// ===== ADMIN: EDIT USER =====
function handleEditUser(data) {
  if (!verifyAdmin(data.username)) return jsonResponse(false, 'Akses ditolak');

  const sheet = getSpreadsheet().getSheetByName(SHEET_USERS);
  const allData = sheet.getDataRange().getValues();

  for (let i = 1; i < allData.length; i++) {
    if (allData[i][0].toString().trim() === data.targetUsername.toString().trim()) {
      if (data.newNama) sheet.getRange(i + 1, 4).setValue(data.newNama);
      if (data.newRole) sheet.getRange(i + 1, 3).setValue(data.newRole);
      return jsonResponse(true, 'User berhasil diupdate');
    }
  }
  return jsonResponse(false, 'User tidak ditemukan');
}

// ===== ADMIN: DELETE USER =====
function handleDeleteUser(data) {
  if (!verifyAdmin(data.username)) return jsonResponse(false, 'Akses ditolak');
  if (data.targetUsername === 'admin') return jsonResponse(false, 'Tidak bisa menghapus akun admin utama');

  const sheet = getSpreadsheet().getSheetByName(SHEET_USERS);
  const allData = sheet.getDataRange().getValues();

  for (let i = 1; i < allData.length; i++) {
    if (allData[i][0].toString().trim() === data.targetUsername.toString().trim()) {
      sheet.deleteRow(i + 1);
      return jsonResponse(true, 'User berhasil dihapus');
    }
  }
  return jsonResponse(false, 'User tidak ditemukan');
}

// ===== ADMIN: RESET PASSWORD =====
function handleResetPassword(data) {
  if (!verifyAdmin(data.username)) return jsonResponse(false, 'Akses ditolak');

  const sheet = getSpreadsheet().getSheetByName(SHEET_USERS);
  const allData = sheet.getDataRange().getValues();

  for (let i = 1; i < allData.length; i++) {
    if (allData[i][0].toString().trim() === data.targetUsername.toString().trim()) {
      const newPw = allData[i][4].toString() || data.targetUsername.toString();
      sheet.getRange(i + 1, 2).setValue(hashPw(newPw));
      return jsonResponse(true, 'Password berhasil direset');
    }
  }
  return jsonResponse(false, 'User tidak ditemukan');
}

// ===== STUDENT: GET MY DATA =====
function handleGetMyData(data) {
  const sheet = getSpreadsheet().getSheetByName(SHEET_DAFTAR);
  if (!sheet || sheet.getLastRow() <= 1) return jsonResponse(true, 'OK', { registered: false });

  const allData = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS_DAFTAR.length).getValues();
  const row = allData.find(r => r[12].toString() === data.nisn.toString());

  if (!row) return jsonResponse(true, 'OK', { registered: false });

  return jsonResponse(true, 'OK', {
    registered: true,
    data: {
      no: row[0], timestamp: row[1], noKK: row[2], namaAyah: row[3],
      pekerjaanAyah: row[4], pendidikanAyah: row[5], namaIbu: row[6],
      pekerjaanIbu: row[7], pendidikanIbu: row[8], hpOrtu: row[9],
      namaCalon: row[10], jenisKelamin: row[11], nisn: row[12],
      alamat: row[13], tempatLahir: row[14], tanggalLahir: row[15],
      anakKe: row[16], hpSiswa: row[17], email: row[18],
      sekolahAsal: row[19], tahunLulus: row[20], tanggalDaftarUlang: row[21],
      jalurDaftar: row[22], linkFoto: row[23], status: row[24]
    }
  });
}

// ===== STUDENT: UPDATE MY DATA =====
function handleUpdateMyData(data) {
  if (!data.nisn) return jsonResponse(false, 'NISN wajib');
  var sheet = getSpreadsheet().getSheetByName(SHEET_DAFTAR);
  if (!sheet || sheet.getLastRow() <= 1) return jsonResponse(false, 'Data tidak ditemukan');
  var allData = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS_DAFTAR.length).getValues();
  for (var i = 0; i < allData.length; i++) {
    if (allData[i][12].toString().trim() === data.nisn.toString().trim()) {
      var r = i + 2;
      if (data.noKK !== undefined) sheet.getRange(r, 3).setValue(data.noKK);
      if (data.namaAyah !== undefined) sheet.getRange(r, 4).setValue(data.namaAyah);
      if (data.pekerjaanAyah !== undefined) sheet.getRange(r, 5).setValue(data.pekerjaanAyah);
      if (data.pendidikanAyah !== undefined) sheet.getRange(r, 6).setValue(data.pendidikanAyah);
      if (data.namaIbu !== undefined) sheet.getRange(r, 7).setValue(data.namaIbu);
      if (data.pekerjaanIbu !== undefined) sheet.getRange(r, 8).setValue(data.pekerjaanIbu);
      if (data.pendidikanIbu !== undefined) sheet.getRange(r, 9).setValue(data.pendidikanIbu);
      if (data.hpOrtu !== undefined) sheet.getRange(r, 10).setValue(data.hpOrtu);
      if (data.namaCalon !== undefined) sheet.getRange(r, 11).setValue(data.namaCalon);
      if (data.jenisKelamin !== undefined) sheet.getRange(r, 12).setValue(data.jenisKelamin);
      if (data.alamat !== undefined) sheet.getRange(r, 14).setValue(data.alamat);
      if (data.tempatLahir !== undefined) sheet.getRange(r, 15).setValue(data.tempatLahir);
      if (data.tanggalLahir !== undefined) sheet.getRange(r, 16).setValue(data.tanggalLahir);
      if (data.anakKe !== undefined) sheet.getRange(r, 17).setValue(data.anakKe);
      if (data.hpSiswa !== undefined) sheet.getRange(r, 18).setValue(data.hpSiswa);
      if (data.email !== undefined) sheet.getRange(r, 19).setValue(data.email);
      if (data.sekolahAsal !== undefined) sheet.getRange(r, 20).setValue(data.sekolahAsal);
      return jsonResponse(true, 'Data berhasil diperbarui');
    }
  }
  return jsonResponse(false, 'Data tidak ditemukan');
}

// ===== HELPERS =====
function findUser(username) {
  const sheet = getSpreadsheet().getSheetByName(SHEET_USERS);
  if (!sheet || sheet.getLastRow() <= 1) return null;
  const allData = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS_USERS.length).getValues();
  var uname = username.toString().trim();
  for (const row of allData) {
    if (row[0].toString().trim() === uname) {
      return { username: row[0].toString(), password: row[1].toString(), role: row[2].toString(), nama: row[3].toString(), nisn: row[4].toString(), jalur: (row[6]||'').toString(), statusDaftar: (row[7]||'').toString() };
    }
  }
  return null;
}

function verifyAdmin(username) {
  const user = findUser(username);
  return user && user.role === 'admin';
}

function checkDuplicate(nisn) {
  const sheet = getSpreadsheet().getSheetByName(SHEET_DAFTAR);
  if (!sheet || sheet.getLastRow() <= 1) return false;
  const col = sheet.getRange(2, 13, sheet.getLastRow() - 1, 1).getValues();
  return col.some(r => r[0].toString() === nisn.toString());
}

function savePhoto(base64Data, studentName) {
  try {
    if (!FOLDER_ID) return 'Folder belum dikonfigurasi';
    const folder = DriveApp.getFolderById(FOLDER_ID);
    const base64Clean = base64Data.replace(/^data:image\/\w+;base64,/, '');
    const blob = Utilities.newBlob(Utilities.base64Decode(base64Clean), 'image/jpeg',
      (studentName || 'foto').replace(/[^a-zA-Z0-9\s]/g, '').replace(/\s+/g, '_').substring(0, 50) + '_' + Date.now() + '.jpg');
    const file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return file.getUrl();
  } catch (e) {
    Logger.log('Photo error: ' + e); return 'Error upload';
  }
}

function createStudentAccount(nisn, nama, jalur) {
  const sheet = getSpreadsheet().getSheetByName(SHEET_USERS);
  if (findUser(nisn)) return;
  sheet.appendRow([nisn, hashPw(nisn), 'siswa', nama, nisn, new Date().toISOString(), jalur||'', 'Belum Daftar Ulang']);
}

function updateUserStatus(nisn, status) {
  const sheet = getSpreadsheet().getSheetByName(SHEET_USERS);
  const allData = sheet.getDataRange().getValues();
  var target = nisn.toString().trim();
  for (var i=1;i<allData.length;i++) {
    if (allData[i][4].toString().trim()===target) { sheet.getRange(i+1,8).setValue(status); return; }
  }
}

function jsonResponse(success, message, data) {
  const res = { status: success ? 'success' : 'error', message };
  if (data) res.data = data;
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

// ===== SECURITY: Password Hashing =====
function hashPw(pw) {
  return Utilities.base64Encode(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, pw.toString())
  );
}

// ===== ADMIN: ADD STUDENT =====
function handleAddStudent(data) {
  if (!verifyAdmin(data.username)) return jsonResponse(false, 'Akses ditolak');
  if (!data.nisn || !data.nama) return jsonResponse(false, 'NISN dan Nama wajib diisi');
  if (!/^\d{10}$/.test(data.nisn)) return jsonResponse(false, 'NISN harus 10 digit angka');
  if (findUser(data.nisn)) return jsonResponse(false, 'NISN sudah terdaftar sebagai user');
  createStudentAccount(data.nisn, data.nama, data.jalur||'');
  return jsonResponse(true, 'Akun siswa berhasil ditambahkan — Jalur: ' + (data.jalur||'-'));
}

// ===== ADMIN: IMPORT STUDENTS =====
function handleImportStudents(data) {
  if (!verifyAdmin(data.username)) return jsonResponse(false, 'Akses ditolak');
  if (!data.students || !data.students.length) return jsonResponse(false, 'Data kosong');
  var jalur = data.jalur || '';
  var added = 0, skipped = 0, errors = [];
  data.students.forEach(function(s) {
    if (!s.nisn || !s.nama) { skipped++; return; }
    var nisn = s.nisn.toString().trim();
    // Pad leading zeros for NISN that lost them (e.g. Excel treats as number)
    if (/^\d+$/.test(nisn) && nisn.length < 10) nisn = nisn.padStart(10, '0');
    if (!/^\d{10}$/.test(nisn)) { errors.push(nisn + ' (format salah)'); return; }
    if (findUser(nisn)) { skipped++; return; }
    createStudentAccount(nisn, s.nama.trim(), jalur);
    added++;
  });
  return jsonResponse(true, 'Import selesai (' + jalur + '): ' + added + ' ditambahkan, ' + skipped + ' dilewati', {added: added, skipped: skipped, errors: errors});
}
