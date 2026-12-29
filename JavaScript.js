
/* =========================================================
   MOA DR ACCOMPLISHMENT
   COMPLETE FRONTEND JAVASCRIPT
   ========================================================= */

const API_URL = 'https://script.google.com/macros/s/AKfycbwqaq1uOLqwUKjYbS4d58VWn__QzkRpUP2INBUyxzxmdSOpknv63jNOf2bVHXk3VT0G/exec';

const APP_ID = 'MOA-DR-ACCOMPLISHMENT';

const $ = id => document.getElementById(id);

const state = {
  token: localStorage.getItem('moa_token') || '',
  user: JSON.parse(localStorage.getItem('moa_user') || 'null'),
  deviceId: localStorage.getItem('moa_device_id') || '',
  doctors: [],
  users: [],
  codes: [],
  devices: [],
  records: [],
  report: null,
  editingDoctor: null
};

let activeRequest = null;

/* =========================================================
   GENERAL HELPERS
   ========================================================= */

function setText(id, value) {
  const el = $(id);
  if (el) el.textContent = value == null ? '' : String(value);
}

function setHTML(id, value) {
  const el = $(id);
  if (el) el.innerHTML = value == null ? '' : String(value);
}

function setValue(id, value) {
  const el = $(id);
  if (el) el.value = value == null ? '' : value;
}

function show(id) {
  const el = $(id);
  if (el) el.hidden = false;
}

function hide(id) {
  const el = $(id);
  if (el) el.hidden = true;
}

function message(text, type = 'info') {
  const el = $('message') || $('toast') || $('statusMessage');

  if (el) {
    el.textContent = text;
    el.dataset.type = type;
    el.hidden = false;
  } else {
    alert(text);
  }
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  })[char]);
}

function today() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());

  const data = {};
  parts.forEach(p => data[p.type] = p.value);

  return `${data.year}-${data.month}-${data.day}`;
}

function currentMonth() {
  return today().slice(0, 7);
}

function deviceName() {
  return navigator.userAgent.includes('Android')
    ? 'Android Device'
    : navigator.userAgent.includes('iPhone')
      ? 'iPhone'
      : 'Computer';
}

function createDeviceId() {
  if (window.crypto && crypto.randomUUID) {
    return crypto.randomUUID();
  }

  return 'MOA-' + Date.now() + '-' +
    Math.random().toString(36).slice(2, 12);
}

if (!state.deviceId) {
  state.deviceId = createDeviceId();
  localStorage.setItem('moa_device_id', state.deviceId);
}

/* =========================================================
   APPS SCRIPT API COMMUNICATION
   ========================================================= */

function api(data) {
  return new Promise((resolve, reject) => {

    if (!API_URL.startsWith('https://script.google.com/')) {
      reject(new Error('Invalid Apps Script Web App URL.'));
      return;
    }

    const frame = $('apiFrame');
    const form = $('apiForm');
    const payload = $('apiPayload');

    if (!frame || !form || !payload) {
      reject(new Error(
        'Missing apiFrame, apiForm, or apiPayload in index.html.'
      ));
      return;
    }

    if (activeRequest) {
      activeRequest.reject(
        new Error('Request replaced by another request.')
      );
    }

    const requestId = window.crypto?.randomUUID
      ? crypto.randomUUID()
      : 'REQ-' + Date.now() + '-' + Math.random();

    let finished = false;

    function cleanup() {
      window.removeEventListener('message', handler);
      clearTimeout(timeout);

      if (activeRequest?.requestId === requestId) {
        activeRequest = null;
      }
    }

    function finish(callback, value) {
      if (finished) return;

      finished = true;
      cleanup();
      callback(value);
    }

    function handler(event) {
      const response = event.data;

      if (!response || response.type !== 'MOA_API_RESULT') return;
      if (response.requestId !== requestId) return;

      finish(resolve, response.data);
    }

    const timeout = setTimeout(() => {
      finish(
        reject,
        new Error(
          'Server did not respond. Check Apps Script deployment access and executions.'
        )
      );
    }, 30000);

    activeRequest = {
      requestId,
      reject: error => finish(reject, error)
    };

    window.addEventListener('message', handler);

    payload.value = JSON.stringify({
      ...data,
      requestId,
      token: state.token,
      deviceId: state.deviceId,
      deviceName: deviceName()
    });

    form.action = API_URL;
    form.method = 'POST';
    form.target = 'apiFrame';

    try {
      form.submit();
    } catch (error) {
      finish(reject, error);
    }
  });
}

async function call(action, data = {}) {
  const result = await api({
    action,
    ...data
  });

  if (!result || typeof result !== 'object') {
    throw new Error('Invalid server response.');
  }

  if (result.auth === false) {
    logoutLocal();
    throw new Error(result.message || 'Session expired.');
  }

  return result;
}

/* =========================================================
   SCREEN MANAGEMENT
   ========================================================= */

function showScreen(screenId) {
  const screens = [
    'loginScreen',
    'setupScreen',
    'activationScreen',
    'appScreen'
  ];

  screens.forEach(id => {
    const el = $(id);
    if (el) el.hidden = id !== screenId;
  });
}

function showPage(pageId) {
  document.querySelectorAll('[data-page]').forEach(el => {
    el.hidden = el.dataset.page !== pageId;
  });

  document.querySelectorAll('[data-nav]').forEach(el => {
    el.classList.toggle('active', el.dataset.nav === pageId);
  });
}

/* =========================================================
   STARTUP
   ========================================================= */

async function init() {
  setValue('date', today());
  setValue('reportMonth', currentMonth());
  setValue('monthFilter', currentMonth());

  try {
    if (state.token) {
      const result = await call('dashboard');

      if (result.success) {
        await enterApp();
        return;
      }
    }

    state.token = '';
    state.user = null;
    localStorage.removeItem('moa_token');
    localStorage.removeItem('moa_user');

    const result = await api({
      action: 'bootstrapStatus',
      deviceId: state.deviceId,
      deviceName: deviceName()
    });

    if (result.success && result.needsAdmin) {
      showScreen('setupScreen');
    } else {
      showScreen('loginScreen');
    }

  } catch (error) {
    console.error(error);
    showScreen('loginScreen');
    message(error.message, 'error');
  }
}

/* =========================================================
   ADMINISTRATOR SETUP
   ========================================================= */

async function setupAdmin(event) {
  if (event) event.preventDefault();

  const username = $('setupUsername')?.value.trim() || '';
  const password = $('setupPassword')?.value || '';

  if (username.length < 4) {
    message('Username must be at least 4 characters.');
    return;
  }

  if (password.length < 12) {
    message('Password must be at least 12 characters.');
    return;
  }

  try {
    const result = await api({
      action: 'setupAdmin',
      username,
      password,
      deviceId: state.deviceId,
      deviceName: deviceName()
    });

    if (!result.success) {
      message(result.message, 'error');
      return;
    }

    message('Administrator created. Please sign in.', 'success');
    showScreen('loginScreen');

    setValue('loginUsername', username);
    setValue('loginPassword', '');

  } catch (error) {
    message(error.message, 'error');
  }
}

/* =========================================================
   LOGIN
   ========================================================= */

async function login(event) {
  if (event) event.preventDefault();

  const username = $('loginUsername')?.value.trim() || '';
  const password = $('loginPassword')?.value || '';

  if (!username || !password) {
    message('Enter your username and password.');
    return;
  }

  try {
    const result = await api({
      action: 'login',
      username,
      password
    });

    if (!result.success) {
      message(result.message || 'Login failed.', 'error');
      return;
    }

    state.token = result.token;
    state.user = result.user;

    localStorage.setItem('moa_token', state.token);
    localStorage.setItem('moa_user', JSON.stringify(state.user));

    if (result.needsActivation) {
      showScreen('activationScreen');
      message('Activate this device to continue.');
      return;
    }

    await enterApp();

  } catch (error) {
    console.error(error);
    message(error.message, 'error');
  }
}

/* =========================================================
   DEVICE ACTIVATION
   ========================================================= */

async function activateDevice(event) {
  if (event) event.preventDefault();

  const code = (
    $('activationCode')?.value ||
    $('activationInput')?.value ||
    $('code')?.value ||
    ''
  ).trim().toUpperCase();

  if (!code) {
    message('Enter your activation code.');
    return;
  }

  try {
    const result = await call('activate', { code });

    if (!result.success) {
      message(result.message || 'Activation failed.', 'error');
      return;
    }

    message('Device activated successfully.', 'success');

    await enterApp();

  } catch (error) {
    message(error.message, 'error');
  }
}

/* =========================================================
   ENTER APPLICATION
   ========================================================= */

async function enterApp() {
  showScreen('appScreen');

  setText('userName', state.user?.username || '');
  setText('usernameDisplay', state.user?.username || '');
  setText('userRole', state.user?.role || '');

  // FIX: Do not assign textContent to missing elements.
  setText('todayLabel', today());
  setText('currentDate', today());

  await Promise.all([
    loadDashboard(),
    loadDoctors(),
    loadAccomplishments()
  ]);

  if (state.user?.role === 'ADMIN') {
    show('adminNavigation');
    show('adminPanel');
    await loadAdminData();
  } else {
    hide('adminNavigation');
    hide('adminPanel');
  }

  showPage('dashboard');
}

/* =========================================================
   DASHBOARD
   ========================================================= */

async function loadDashboard() {
  try {
    const result = await call('dashboard');

    if (!result.success) throw new Error(result.message);

    setText('todayPatients', result.todayPatients || 0);
    setText('monthPatients', result.monthPatients || 0);
    setText('totalRecords', result.totalRecords || 0);
    setText('doctorCount', result.doctorCount || 0);

    setText('dashboardToday', result.today || today());
    setText('dashboardMonth', result.month || currentMonth());

  } catch (error) {
    console.error(error);
    message(error.message, 'error');
  }
}

/* =========================================================
   DOCTOR MANAGEMENT
   ========================================================= */

async function loadDoctors() {
  try {
    const result = await call('listDoctors');

    if (!result.success) return;

    state.doctors = result.doctors || [];

    renderDoctors();
    populateDoctorSelect();

  } catch (error) {
    console.error(error);
  }
}

function populateDoctorSelect() {
  const select = $('doctorId');

  if (!select) return;

  const current = select.value;

  select.innerHTML =
    '<option value="">Select doctor</option>' +
    state.doctors.map(d =>
      `<option value="${escapeHTML(d.id)}">
        ${escapeHTML(d.name)} - ${escapeHTML(d.specialization)}
      </option>`
    ).join('');

  if (current) select.value = current;
}

function renderDoctors() {
  const container = $('doctorList') || $('doctorsTable');

  if (!container) return;

  if (!state.doctors.length) {
    container.innerHTML = '<p>No doctors registered.</p>';
    return;
  }

  container.innerHTML = state.doctors.map(d => `
    <div class="doctor-item">
      <div>
        <strong>${escapeHTML(d.name)}</strong>
        <small>${escapeHTML(d.specialization)}</small>
      </div>
      <button type="button"
        onclick="editDoctor('${escapeHTML(d.id)}')">
        Edit
      </button>
      <button type="button"
        onclick="deleteDoctor('${escapeHTML(d.id)}')">
        Delete
      </button>
    </div>
  `).join('');
}

function editDoctor(id) {
  const doctor = state.doctors.find(x => String(x.id) === String(id));
  if (!doctor) return;

  state.editingDoctor = id;

  setValue('doctorName', doctor.name);
  setValue('doctorSpecialization', doctor.specialization);

  show('doctorForm');
}

async function saveDoctor(event) {
  if (event) event.preventDefault();

  const name = $('doctorName')?.value.trim() || '';
  const specialization =
    $('doctorSpecialization')?.value.trim() || '';

  if (!name || !specialization) {
    message('Enter doctor name and specialization.');
    return;
  }

  try {
    const result = await call('saveDoctor', {
      id: state.editingDoctor || '',
      name,
      specialization
    });

    if (!result.success) {
      message(result.message, 'error');
      return;
    }

    state.editingDoctor = null;

    setValue('doctorName', '');
    setValue('doctorSpecialization', '');

    hide('doctorForm');

    await loadDoctors();
    await loadDashboard();

    message('Doctor saved successfully.', 'success');

  } catch (error) {
    message(error.message, 'error');
  }
}

async function deleteDoctor(id) {
  if (!confirm('Are you sure you want to disable this doctor?')) return;

  try {
    const result = await call('deleteDoctor', { id });

    if (!result.success) {
      message(result.message, 'error');
      return;
    }

    await loadDoctors();
    await loadDashboard();

    message('Doctor disabled.', 'success');

  } catch (error) {
    message(error.message, 'error');
  }
}

/* =========================================================
   ACCOMPLISHMENT SUBMISSION
   ========================================================= */

async function saveAccomplishment(event) {
  if (event) event.preventDefault();

  const date = $('date')?.value || today();
  const doctorId = $('doctorId')?.value || '';
  const patients = Number($('patients')?.value);

  if (!doctorId) {
    message('Please select a doctor.');
    return;
  }

  if (!Number.isInteger(patients) || patients < 0) {
    message('Enter a valid whole number of patients.');
    return;
  }

  try {
    const result = await call('saveAccomplishment', {
      date,
      doctorId,
      patients
    });

    if (!result.success) {
      if (result.activationRequired) {
        showScreen('activationScreen');
      }

      message(result.message, 'error');
      return;
    }

    setValue('patients', '');

    message('Accomplishment saved successfully.', 'success');

    await Promise.all([
      loadDashboard(),
      loadAccomplishments()
    ]);

  } catch (error) {
    message(error.message, 'error');
  }
}

/* =========================================================
   ACCOMPLISHMENT RECORDS
   ========================================================= */

async function loadAccomplishments() {
  try {
    const month = $('monthFilter')?.value || currentMonth();
    const date = $('recordDateFilter')?.value || '';

    const result = await call('listAccomplishments', {
      month,
      date
    });

    if (!result.success) return;

    state.records = result.records || [];

    renderAccomplishments();

  } catch (error) {
    console.error(error);
  }
}

function renderAccomplishments() {
  const container =
    $('accomplishmentList') ||
    $('recordsTable') ||
    $('accomplishmentsTable');

  if (!container) return;

  if (!state.records.length) {
    container.innerHTML = '<p>No accomplishment records found.</p>';
    return;
  }

  container.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Doctor</th>
          <th>Specialization</th>
          <th>Patients</th>
          <th>Submitted By</th>
        </tr>
      </thead>
      <tbody>
        ${state.records.map(r => `
          <tr>
            <td>${escapeHTML(r.date)}</td>
            <td>${escapeHTML(r.doctor)}</td>
            <td>${escapeHTML(r.specialization)}</td>
            <td>${Number(r.patients || 0)}</td>
            <td>${escapeHTML(r.submittedBy)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

/* =========================================================
   MONTHLY REPORTS
   ========================================================= */

async function loadReports(event) {
  if (event) event.preventDefault();

  const month = $('reportMonth')?.value || currentMonth();

  try {
    const result = await call('reports', { month });

    if (!result.success) {
      message(result.message, 'error');
      return;
    }

    state.report = result;

    setText('reportTotal', result.totalPatients || 0);
    setText('reportMonthLabel', month);

    renderDoctorReport(result.byDoctor || []);
    renderDailyReport(result.byDay || []);

  } catch (error) {
    message(error.message, 'error');
  }
}

function renderDoctorReport(rows) {
  const container =
    $('doctorReport') ||
    $('doctorReportTable');

  if (!container) return;

  container.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Doctor</th>
          <th>Specialization</th>
          <th>Entries</th>
          <th>Total Patients</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map(r => `
          <tr>
            <td>${escapeHTML(r.doctor)}</td>
            <td>${escapeHTML(r.specialization)}</td>
            <td>${Number(r.entries || 0)}</td>
            <td>${Number(r.patients || 0)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function renderDailyReport(rows) {
  const container =
    $('dailyReport') ||
    $('dailyReportTable');

  if (!container) return;

  container.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Total Patients</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map(r => `
          <tr>
            <td>${escapeHTML(r.date)}</td>
            <td>${Number(r.patients || 0)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

/* =========================================================
   ADMINISTRATION
   ========================================================= */

async function loadAdminData() {
  if (state.user?.role !== 'ADMIN') return;

  await Promise.all([
    loadUsers(),
    loadActivations(),
    loadDevices()
  ]);
}

/* =========================================================
   USER MANAGEMENT
   ========================================================= */

async function loadUsers() {
  try {
    const result = await call('listUsers');

    if (!result.success) return;

    state.users = result.users || [];

    renderUsers();

  } catch (error) {
    console.error(error);
  }
}

function renderUsers() {
  const container = $('userList') || $('usersTable');

  if (!container) return;

  container.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Username</th>
          <th>Role</th>
          <th>Status</th>
          <th>Last Login</th>
          <th>Action</th>
        </tr>
      </thead>
      <tbody>
        ${state.users.map(u => `
          <tr>
            <td>${escapeHTML(u.username)}</td>
            <td>${escapeHTML(u.role)}</td>
            <td>${escapeHTML(u.status)}</td>
            <td>${escapeHTML(u.lastLogin || '')}</td>
            <td>
              <button type="button"
                onclick="toggleUserStatus('${escapeHTML(u.id)}','${u.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE'}')">
                ${u.status === 'ACTIVE' ? 'Disable' : 'Enable'}
              </button>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

async function createUser(event) {
  if (event) event.preventDefault();

  const username = $('newUsername')?.value.trim() || '';
  const password = $('newPassword')?.value || '';
  const role = $('newUserRole')?.value || 'USER';

  try {
    const result = await call('createUser', {
      username,
      password,
      role
    });

    if (!result.success) {
      message(result.message, 'error');
      return;
    }

    setValue('newUsername', '');
    setValue('newPassword', '');

    await loadUsers();

    message('User created successfully.', 'success');

  } catch (error) {
    message(error.message, 'error');
  }
}

async function toggleUserStatus(id, status) {
  if (!confirm(`Set user status to ${status}?`)) return;

  try {
    const result = await call('setUserStatus', { id, status });

    if (!result.success) {
      message(result.message, 'error');
      return;
    }

    await loadUsers();

    message('User status updated.', 'success');

  } catch (error) {
    message(error.message, 'error');
  }
}

/* =========================================================
   ACTIVATION CODE MANAGEMENT
   ========================================================= */

async function loadActivations() {
  try {
    const result = await call('listActivations');

    if (!result.success) return;

    state.codes = result.codes || [];

    renderActivations();

  } catch (error) {
    console.error(error);
  }
}

function renderActivations() {
  const container = $('codeList') || $('activationList');

  if (!container) return;

  container.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Activation Code</th>
          <th>Maximum Uses</th>
          <th>Used</th>
          <th>Expires</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        ${state.codes.map(c => `
          <tr>
            <td><strong>${escapeHTML(c.code)}</strong></td>
            <td>${Number(c.maxUses || 0)}</td>
            <td>${Number(c.uses || 0)}</td>
            <td>${escapeHTML(c.expires || 'Never')}</td>
            <td>${escapeHTML(c.status)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

async function createActivation(event) {
  if (event) event.preventDefault();

  const code = $('newCode')?.value.trim().toUpperCase() || '';
  const maxUses = Number($('maxUses')?.value || 1);
  const expiresAt = $('codeExpiry')?.value || '';

  if (!Number.isInteger(maxUses) || maxUses < 1) {
    message('Maximum uses must be at least 1.');
    return;
  }

  try {
    const result = await call('createActivation', {
      code,
      maxUses,
      expiresAt
    });

    if (!result.success) {
      message(result.message, 'error');
      return;
    }

    setValue('newCode', '');
    setValue('maxUses', '1');
    setValue('codeExpiry', '');

    await loadActivations();

    if (result.createdCode) {
      message(
        'New activation code: ' + result.createdCode,
        'success'
      );
    }

  } catch (error) {
    message(error.message, 'error');
  }
}

/* =========================================================
   DEVICE MANAGEMENT
   ========================================================= */

async function loadDevices() {
  try {
    const result = await call('listDevices');

    if (!result.success) return;

    state.devices = result.devices || [];

    renderDevices();

  } catch (error) {
    console.error(error);
  }
}

function renderDevices() {
  const container = $('deviceList') || $('devicesTable');

  if (!container) return;

  container.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Username</th>
          <th>Device</th>
          <th>Status</th>
          <th>Last Seen</th>
        </tr>
      </thead>
      <tbody>
        ${state.devices.map(d => `
          <tr>
            <td>${escapeHTML(d.username)}</td>
            <td>${escapeHTML(d.name)}</td>
            <td>${escapeHTML(d.status)}</td>
            <td>${escapeHTML(d.lastSeen || '')}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

/* =========================================================
   LOGOUT
   ========================================================= */

function logoutLocal() {
  state.token = '';
  state.user = null;

  localStorage.removeItem('moa_token');
  localStorage.removeItem('moa_user');

  showScreen('loginScreen');
}

async function logout() {
  try {
    if (state.token) {
      await call('logout');
    }
  } catch (error) {
    console.error(error);
  }

  logoutLocal();
}

/* =========================================================
   NAVIGATION AND EVENT BINDING
   ========================================================= */

function bind(id, event, callback) {
  const el = $(id);

  if (el) {
    el.addEventListener(event, callback);
  }
}

function bindNavigation() {
  document.querySelectorAll('[data-nav]').forEach(el => {
    el.addEventListener('click', () => {
      showPage(el.dataset.nav);

      if (el.dataset.nav === 'dashboard') loadDashboard();
      if (el.dataset.nav === 'doctors') loadDoctors();
      if (el.dataset.nav === 'records') loadAccomplishments();
      if (el.dataset.nav === 'reports') loadReports();
      if (el.dataset.nav === 'admin') loadAdminData();
    });
  });
}

function bindEvents() {
  bind('loginForm', 'submit', login);
  bind('setupForm', 'submit', setupAdmin);
  bind('activationForm', 'submit', activateDevice);
  bind('accomplishmentForm', 'submit', saveAccomplishment);
  bind('doctorForm', 'submit', saveDoctor);
  bind('userForm', 'submit', createUser);
  bind('activationCreateForm', 'submit', createActivation);
  bind('reportForm', 'submit', loadReports);

  bind('refreshDashboard', 'click', loadDashboard);
  bind('refreshRecords', 'click', loadAccomplishments);
  bind('refreshDoctors', 'click', loadDoctors);
  bind('refreshUsers', 'click', loadUsers);
  bind('refreshDevices', 'click', loadDevices);
  bind('refreshActivations', 'click', loadActivations);

  bind('logoutBtn', 'click', logout);
  bind('logoutButton', 'click', logout);

  bind('monthFilter', 'change', loadAccomplishments);
  bind('recordDateFilter', 'change', loadAccomplishments);

  bind('reportMonth', 'change', loadReports);
}

/* =========================================================
   APPLICATION START
   ========================================================= */

document.addEventListener('DOMContentLoaded', () => {
  bindEvents();
  bindNavigation();
  init();
});
