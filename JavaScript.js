
/* =========================================================
   MOA DR ACCOMPLISHMENT
   FRONTEND - MATCHED TO index.html
   ========================================================= */

const API_URL = 'https://script.google.com/macros/s/AKfycbwqaq1uOLqwUKjYbS4d58VWn__QzkRpUP2INBUyxzxmdSOpknv63jNOf2bVHXk3VT0G/exec';

const $ = id => document.getElementById(id);

const state = {
  token: localStorage.getItem('moa_token') || '',
  user: JSON.parse(localStorage.getItem('moa_user') || 'null'),
  deviceId: localStorage.getItem('moa_device_id') || '',
  doctors: [],
  records: [],
  users: [],
  codes: [],
  devices: [],
  report: null
};

if (!state.deviceId) {
  state.deviceId = crypto.randomUUID
    ? crypto.randomUUID()
    : 'MOA-' + Date.now() + '-' + Math.random().toString(36).slice(2);

  localStorage.setItem('moa_device_id', state.deviceId);
}

/* =========================================================
   HELPERS
   ========================================================= */

function text(id, value) {
  if ($(id)) $(id).textContent = value ?? '';
}

function value(id, val) {
  if ($(id)) $(id).value = val ?? '';
}

function show(id) {
  if ($(id)) $(id).classList.remove('hidden');
}

function hide(id) {
  if ($(id)) $(id).classList.add('hidden');
}

function notify(msg, type = 'info') {
  const el = $('toast');

  if (!el) {
    alert(msg);
    return;
  }

  el.textContent = msg;
  el.dataset.type = type;
  el.classList.add('show');

  setTimeout(() => el.classList.remove('show'), 4500);
}

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  })[c]);
}

function today() {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());

  const d = {};
  p.forEach(x => d[x.type] = x.value);

  return `${d.year}-${d.month}-${d.day}`;
}

function currentMonth() {
  return today().slice(0, 7);
}

function deviceName() {
  const ua = navigator.userAgent;

  if (/Android/i.test(ua)) return 'Android Device';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone/iPad';

  return 'Computer';
}

/* =========================================================
   API COMMUNICATION
   Requests are queued to prevent overlapping iframe posts.
   ========================================================= */

const requestQueue = [];
let activeRequest = null;

function startNextRequest() {
  if (activeRequest || !requestQueue.length) return;

  const req = requestQueue.shift();
  activeRequest = req;

  const frame = $('apiFrame');
  const form = $('apiForm');
  const payload = $('apiPayload');

  if (!frame || !form || !payload) {
    activeRequest = null;
    req.reject(new Error('API iframe or form is missing from index.html.'));
    startNextRequest();
    return;
  }

  const requestId = crypto.randomUUID
    ? crypto.randomUUID()
    : 'REQ-' + Date.now() + '-' + Math.random();

  req.requestId = requestId;

  const timeout = setTimeout(() => {
    if (activeRequest !== req) return;

    activeRequest = null;
    req.reject(new Error(
      'Server did not respond. Check Apps Script deployment and Executions.'
    ));

    startNextRequest();
  }, 30000);

  req.timeout = timeout;

  payload.value = JSON.stringify({
    ...req.data,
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
  } catch (err) {
    clearTimeout(timeout);
    activeRequest = null;
    req.reject(err);
    startNextRequest();
  }
}

window.addEventListener('message', event => {
  const response = event.data;

  if (!response || response.type !== 'MOA_API_RESULT') return;
  if (!activeRequest) return;
  if (response.requestId !== activeRequest.requestId) return;

  const req = activeRequest;

  clearTimeout(req.timeout);
  activeRequest = null;

  req.resolve(response.data);

  startNextRequest();
});

function api(data) {
  return new Promise((resolve, reject) => {
    requestQueue.push({ data, resolve, reject });
    startNextRequest();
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

function screen(name) {
  hide('loginView');
  hide('activationView');
  hide('appView');

  show(name);
}

function showTab(name) {
  document.querySelectorAll('.tabpane').forEach(el => {
    el.classList.toggle('hidden', el.id !== 'tab-' + name);
  });

  document.querySelectorAll('.tab').forEach(el => {
    el.classList.toggle('active', el.dataset.tab === name);
  });

  if (name === 'dashboard') loadDashboard();
  if (name === 'entry') loadDoctors();
  if (name === 'records') loadAccomplishments();
  if (name === 'reports') loadReports();
  if (name === 'settings') loadAdminData();
}

/* =========================================================
   INITIALIZATION
   ========================================================= */

async function init() {
  value('entryDate', today());
  value('reportMonth', currentMonth());

  try {
    if (state.token) {
      const result = await call('dashboard');

      if (result.success) {
        await enterApp();
        return;
      }
    }

    logoutLocal();

    const result = await api({
      action: 'bootstrapStatus',
      deviceId: state.deviceId,
      deviceName: deviceName()
    });

    screen('loginView');

    if (result.success && result.needsAdmin) {
      show('firstAdmin');
    } else {
      hide('firstAdmin');
    }

  } catch (err) {
    console.error('INITIALIZATION ERROR:', err);
    screen('loginView');
    notify(err.message, 'error');
  }
}

/* =========================================================
   FIRST ADMIN SETUP
   ========================================================= */

async function setupAdmin() {
  const username = $('newAdminUser')?.value.trim() || '';
  const password = $('newAdminPass')?.value || '';

  if (username.length < 4) {
    notify('Username must be at least 4 characters.', 'error');
    return;
  }

  if (password.length < 12) {
    notify('Password must be at least 12 characters.', 'error');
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
      notify(result.message || 'Administrator setup failed.', 'error');
      return;
    }

    value('loginUser', username);
    value('loginPass', '');

    hide('firstAdmin');

    notify('Administrator created. Please sign in.', 'success');

  } catch (err) {
    notify(err.message, 'error');
  }
}

/* =========================================================
   LOGIN
   ========================================================= */

async function login() {
  const username = $('loginUser')?.value.trim() || '';
  const password = $('loginPass')?.value || '';

  if (!username || !password) {
    notify('Enter your username and password.', 'error');
    return;
  }

  const button = $('loginBtn');

  if (button) {
    button.disabled = true;
    button.textContent = 'Signing in...';
  }

  try {
    const result = await api({
      action: 'login',
      username,
      password,
      deviceId: state.deviceId,
      deviceName: deviceName()
    });

    if (!result.success) {
      notify(result.message || 'Invalid username or password.', 'error');
      return;
    }

    state.token = result.token;
    state.user = result.user;

    localStorage.setItem('moa_token', state.token);
    localStorage.setItem('moa_user', JSON.stringify(state.user));

    if (result.needsActivation) {
      screen('activationView');
      notify('Activate this device to continue.');
      return;
    }

    await enterApp();

  } catch (err) {
    console.error('LOGIN ERROR:', err);
    notify(err.message, 'error');

  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Sign in';
    }
  }
}

/* =========================================================
   DEVICE ACTIVATION
   ========================================================= */

async function activateDevice() {
  const code = $('activationCode')?.value.trim().toUpperCase() || '';

  if (!code) {
    notify('Enter your activation code.', 'error');
    return;
  }

  try {
    const result = await call('activate', { code });

    if (!result.success) {
      notify(result.message || 'Activation failed.', 'error');
      return;
    }

    notify('Device activated successfully.', 'success');
    await enterApp();

  } catch (err) {
    notify(err.message, 'error');
  }
}

/* =========================================================
   ENTER APP
   ========================================================= */

async function enterApp() {
  screen('appView');

  text('hello', 'Welcome, ' + (state.user?.username || ''));

  const isAdmin = state.user?.role === 'ADMIN';

  document.querySelectorAll('.admin-only').forEach(el => {
    el.classList.toggle('hidden', !isAdmin);
  });

  await Promise.all([
    loadDashboard(),
    loadDoctors(),
    loadAccomplishments()
  ]);

  if (isAdmin) {
    await loadAdminData();
  }

  showTab('entry');
}

/* =========================================================
   DASHBOARD
   ========================================================= */

async function loadDashboard() {
  try {
    const result = await call('dashboard');

    if (!result.success) {
      notify(result.message || 'Dashboard loading failed.', 'error');
      return;
    }

    text('todayPatients', result.todayPatients || 0);
    text('monthPatients', result.monthPatients || 0);
    text('doctorCount', result.doctorCount || 0);
    text('totalRecords', result.totalRecords || 0);

  } catch (err) {
    console.error('DASHBOARD:', err);
  }
}

/* =========================================================
   DOCTORS
   ========================================================= */

async function loadDoctors() {
  try {
    const result = await call('listDoctors');

    if (!result.success) return;

    state.doctors = result.doctors || [];

    const select = $('doctorSelect');

    if (select) {
      const current = select.value;

      select.innerHTML =
        '<option value="">Select doctor</option>' +
        state.doctors.map(d => `
          <option value="${esc(d.id)}"
            data-specialization="${esc(d.specialization)}">
            ${esc(d.name)} - ${esc(d.specialization)}
          </option>
        `).join('');

      select.value = current;
      updateSpecialization();
    }

    renderDoctors();

  } catch (err) {
    console.error('DOCTORS:', err);
  }
}

function updateSpecialization() {
  const select = $('doctorSelect');
  const option = select?.selectedOptions?.[0];

  value('specialization', option?.dataset.specialization || '');
}

function renderDoctors() {
  const container = $('doctorList');
  if (!container) return;

  if (!state.doctors.length) {
    container.innerHTML = '<p>No doctors registered.</p>';
    return;
  }

  container.innerHTML = state.doctors.map(d => `
    <div class="doctor-item">
      <strong>${esc(d.name)}</strong>
      <span>${esc(d.specialization)}</span>
      <button type="button" onclick="deleteDoctor('${esc(d.id)}')">
        Delete
      </button>
    </div>
  `).join('');
}

async function saveDoctor() {
  const name = $('doctorName')?.value.trim() || '';
  const specialization = $('doctorSpec')?.value.trim() || '';

  if (!name || !specialization) {
    notify('Enter doctor name and specialization.', 'error');
    return;
  }

  try {
    const result = await call('saveDoctor', {
      name,
      specialization
    });

    if (!result.success) {
      notify(result.message || 'Unable to save doctor.', 'error');
      return;
    }

    value('doctorName', '');
    value('doctorSpec', '');

    await loadDoctors();
    await loadDashboard();

    notify('Doctor saved successfully.', 'success');

  } catch (err) {
    notify(err.message, 'error');
  }
}

async function deleteDoctor(id) {
  if (!confirm('Are you sure you want to disable this doctor?')) return;

  try {
    const result = await call('deleteDoctor', { id });

    if (!result.success) {
      notify(result.message, 'error');
      return;
    }

    await loadDoctors();
    await loadDashboard();

    notify('Doctor disabled.', 'success');

  } catch (err) {
    notify(err.message, 'error');
  }
}

/* =========================================================
   ACCOMPLISHMENT ENTRY
   ========================================================= */

async function saveAccomplishment() {
  const date = $('entryDate')?.value || today();
  const doctorId = $('doctorSelect')?.value || '';
  const patients = Number($('patientCount')?.value);

  if (!doctorId) {
    notify('Please select a doctor.', 'error');
    return;
  }

  if (!Number.isInteger(patients) || patients < 0) {
    notify('Enter a valid number of patients.', 'error');
    return;
  }

  try {
    const result = await call('saveAccomplishment', {
      date,
      doctorId,
      patients
    });

    if (!result.success) {
      if (result.activationRequired) screen('activationView');
      notify(result.message || 'Unable to save accomplishment.', 'error');
      return;
    }

    value('patientCount', '0');
    text('syncStatus', 'Successfully synced');

    notify('Accomplishment saved successfully.', 'success');

    await Promise.all([
      loadDashboard(),
      loadAccomplishments()
    ]);

  } catch (err) {
    notify(err.message, 'error');
  }
}

/* =========================================================
   RECORDS
   ========================================================= */

async function loadAccomplishments() {
  try {
    const result = await call('listAccomplishments', {
      month: currentMonth()
    });

    if (!result.success) return;

    state.records = result.records || [];
    renderAccomplishments();

  } catch (err) {
    console.error('RECORDS:', err);
  }
}

function renderAccomplishments() {
  const container = $('recentRows');
  if (!container) return;

  if (!state.records.length) {
    container.innerHTML =
      '<tr><td colspan="4">No accomplishment records found.</td></tr>';
    return;
  }

  container.innerHTML = state.records.map(r => `
    <tr>
      <td>${esc(r.date)}</td>
      <td>${esc(r.doctor)}</td>
      <td>${esc(r.specialization)}</td>
      <td>${Number(r.patients || 0)}</td>
    </tr>
  `).join('');
}

/* =========================================================
   REPORTS
   ========================================================= */

async function loadReports() {
  const month = $('reportMonth')?.value || currentMonth();

  try {
    const result = await call('reports', { month });

    if (!result.success) {
      notify(result.message || 'Report loading failed.', 'error');
      return;
    }

    state.report = result;

    text('reportTotal', result.totalPatients || 0);

    const doctors = $('doctorReportRows');
    if (doctors) {
      doctors.innerHTML = (result.byDoctor || []).map(r => `
        <tr>
          <td>${esc(r.doctor)}</td>
          <td>${esc(r.specialization)}</td>
          <td>${Number(r.patients || 0)}</td>
          <td>${Number(r.entries || 0)}</td>
        </tr>
      `).join('');
    }

    const days = $('dayReportRows');
    if (days) {
      days.innerHTML = (result.byDay || []).map(r => `
        <tr>
          <td>${esc(r.date)}</td>
          <td>${Number(r.patients || 0)}</td>
        </tr>
      `).join('');
    }

  } catch (err) {
    notify(err.message, 'error');
  }
}

/* =========================================================
   ADMIN DATA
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
   USERS
   ========================================================= */

async function loadUsers() {
  try {
    const result = await call('listUsers');

    if (!result.success) return;

    state.users = result.users || [];

    const container = $('userList');
    if (!container) return;

    container.innerHTML = state.users.map(u => `
      <div class="user-item">
        <strong>${esc(u.username)}</strong>
        <span>${esc(u.role)} - ${esc(u.status)}</span>
        <button type="button"
          onclick="toggleUserStatus('${esc(u.id)}','${u.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE'}')">
          ${u.status === 'ACTIVE' ? 'Disable' : 'Enable'}
        </button>
      </div>
    `).join('');

  } catch (err) {
    console.error('USERS:', err);
  }
}

async function createUser() {
  const username = $('createUsername')?.value.trim() || '';
  const password = $('createPassword')?.value || '';
  const role = $('createRole')?.value || 'USER';

  if (!username || !password) {
    notify('Enter username and password.', 'error');
    return;
  }

  try {
    const result = await call('createUser', {
      username,
      password,
      role
    });

    if (!result.success) {
      notify(result.message, 'error');
      return;
    }

    value('createUsername', '');
    value('createPassword', '');

    await loadUsers();

    notify('User created successfully.', 'success');

  } catch (err) {
    notify(err.message, 'error');
  }
}

async function toggleUserStatus(id, status) {
  if (!confirm('Set user status to ' + status + '?')) return;

  try {
    const result = await call('setUserStatus', { id, status });

    if (!result.success) {
      notify(result.message, 'error');
      return;
    }

    await loadUsers();
    notify('User status updated.', 'success');

  } catch (err) {
    notify(err.message, 'error');
  }
}

/* =========================================================
   ACTIVATION CODES
   ========================================================= */

async function loadActivations() {
  try {
    const result = await call('listActivations');

    if (!result.success) return;

    state.codes = result.codes || [];

    const container = $('codeList');
    if (!container) return;

    container.innerHTML = state.codes.map(c => `
      <div class="code-item">
        <strong>${esc(c.code)}</strong>
        <span>Uses: ${Number(c.uses || 0)} / ${Number(c.maxUses || 0)}</span>
        <span>${esc(c.status)}</span>
      </div>
    `).join('');

  } catch (err) {
    console.error('ACTIVATIONS:', err);
  }
}

async function createActivation() {
  const code = $('newCode')?.value.trim().toUpperCase() || '';
  const maxUses = Number($('maxUses')?.value || 1);
  const expiresAt = $('codeExpiry')?.value || '';

  if (!Number.isInteger(maxUses) || maxUses < 1) {
    notify('Maximum uses must be at least 1.', 'error');
    return;
  }

  try {
    const result = await call('createActivation', {
      code,
      maxUses,
      expiresAt
    });

    if (!result.success) {
      notify(result.message || 'Unable to create code.', 'error');
      return;
    }

    value('newCode', '');
    value('maxUses', '1');
    value('codeExpiry', '');

    await loadActivations();

    notify(
      result.createdCode
        ? 'Activation code: ' + result.createdCode
        : 'Activation code created.',
      'success'
    );

  } catch (err) {
    notify(err.message, 'error');
  }
}

/* =========================================================
   DEVICES
   ========================================================= */

async function loadDevices() {
  try {
    const result = await call('listDevices');

    if (!result.success) return;

    state.devices = result.devices || [];

    const container = $('deviceList');
    if (!container) return;

    container.innerHTML = state.devices.map(d => `
      <div class="device-item">
        <strong>${esc(d.username)}</strong>
        <span>${esc(d.name)}</span>
        <span>${esc(d.status)}</span>
        <small>${esc(d.lastSeen || '')}</small>
      </div>
    `).join('');

  } catch (err) {
    console.error('DEVICES:', err);
  }
}

/* =========================================================
   LOGOUT
   ========================================================= */

function logoutLocal() {
  state.token = '';
  state.user = null;

  localStorage.removeItem('moa_token');
  localStorage.removeItem('moa_user');

  screen('loginView');
}

async function logout() {
  try {
    if (state.token) await call('logout');
  } catch (err) {
    console.error(err);
  }

  logoutLocal();
}

/* =========================================================
   EVENT BINDING - MATCHES YOUR ACTUAL HTML
   ========================================================= */

function on(id, event, callback) {
  const el = $(id);
  if (el) el.addEventListener(event, callback);
}

function bindEvents() {
  on('loginBtn', 'click', login);
  on('setupAdminBtn', 'click', setupAdmin);
  on('activateBtn', 'click', activateDevice);
  on('backLogin', 'click', () => screen('loginView'));

  on('saveEntryBtn', 'click', saveAccomplishment);
  on('addDoctorBtn', 'click', saveDoctor);
  on('createUserBtn', 'click', createUser);
  on('createCodeBtn', 'click', createActivation);

  on('logoutBtn', 'click', logout);

  on('doctorSelect', 'change', updateSpecialization);
  on('refreshBtn', 'click', loadAccomplishments);
  on('loadReportBtn', 'click', loadReports);
  on('loadDevicesBtn', 'click', loadDevices);

  document.querySelectorAll('[data-tab]').forEach(el => {
    el.addEventListener('click', () => showTab(el.dataset.tab));
  });

  // Enter key also submits the login.
  on('loginUser', 'keydown', e => {
    if (e.key === 'Enter') login();
  });

  on('loginPass', 'keydown', e => {
    if (e.key === 'Enter') login();
  });
}

/* =========================================================
   START APPLICATION
   ========================================================= */

document.addEventListener('DOMContentLoaded', () => {
  bindEvents();
  init();
});
