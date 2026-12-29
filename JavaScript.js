
/* =========================================================
   MOA DR ACCOMPLISHMENT MONITORING SYSTEM
   Frontend JavaScript
   Backend: Google Apps Script
   Hosting: GitHub Pages
   Timezone: Asia/Manila
   ========================================================= */

/* =========================
   1. CONFIGURATION
   ========================= */

const API_URL =
  'https://script.google.com/macros/s/AKfycbwqaq1uOLqwUKjYbS4d58VWn__QzkRpUP2INBUyxzxmdSOpknv63jNOf2bVHXk3VT0G/exec';

const APP_ID = 'MOA-DR-ACCOMPLISHMENT';
const REQUEST_TIMEOUT = 30000;

const STORAGE = {
  token: 'moa_dr_token',
  deviceId: 'moa_dr_device_id',
  deviceName: 'moa_dr_device_name',
  username: 'moa_dr_username',
  role: 'moa_dr_role'
};

/* =========================
   2. APPLICATION STATE
   ========================= */

let sessionToken = localStorage.getItem(STORAGE.token) || '';
let currentUser = {
  username: localStorage.getItem(STORAGE.username) || '',
  role: localStorage.getItem(STORAGE.role) || ''
};

let activeRequest = null;
let requestQueue = [];
let requestRunning = false;
let requestCounter = 0;
let doctorsLoaded = false;
let currentTab = 'entry';
let installPromptEvent = null;

/* =========================
   3. DEVICE IDENTIFICATION
   ========================= */

function createDeviceId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }

  return 'MOA-' + Date.now() + '-' +
    Math.random().toString(36).substring(2, 12);
}

function getDeviceId() {
  let id = localStorage.getItem(STORAGE.deviceId);

  if (!id) {
    id = createDeviceId();
    localStorage.setItem(STORAGE.deviceId, id);
  }

  return id;
}

function getDeviceName() {
  let name = localStorage.getItem(STORAGE.deviceName);

  if (!name) {
    const ua = navigator.userAgent || '';
    let browser = 'Browser';

    if (ua.includes('Edg/')) browser = 'Microsoft Edge';
    else if (ua.includes('Chrome/')) browser = 'Google Chrome';
    else if (ua.includes('Firefox/')) browser = 'Firefox';
    else if (ua.includes('Safari/')) browser = 'Safari';

    name = browser + ' - ' + (navigator.platform || 'Device');
    localStorage.setItem(STORAGE.deviceName, name);
  }

  return name;
}

/* =========================
   4. HTML HELPERS
   ========================= */

function byId(id) {
  return document.getElementById(id);
}

function setText(id, value) {
  const el = byId(id);
  if (el) el.textContent = value == null ? '' : String(value);
}

function setValue(id, value) {
  const el = byId(id);
  if (el) el.value = value == null ? '' : value;
}

function getValue(id) {
  const el = byId(id);
  return el ? String(el.value || '').trim() : '';
}

function showElement(id, display = '') {
  const el = byId(id);
  if (el) {
    el.hidden = false;
    el.style.display = display;
  }
}

function hideElement(id) {
  const el = byId(id);
  if (el) {
    el.hidden = true;
    el.style.display = 'none';
  }
}

function setButtonLoading(id, loading, loadingText = 'Please wait...') {
  const button = byId(id);
  if (!button) return;

  if (loading) {
    if (!button.dataset.originalText) {
      button.dataset.originalText = button.textContent;
    }
    button.disabled = true;
    button.textContent = loadingText;
  } else {
    button.disabled = false;

    if (button.dataset.originalText) {
      button.textContent = button.dataset.originalText;
      delete button.dataset.originalText;
    }
  }
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString('en-PH');
}

function todayString() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());

  const obj = {};
  parts.forEach(p => obj[p.type] = p.value);

  return `${obj.year}-${obj.month}-${obj.day}`;
}

function currentMonthString() {
  return todayString().substring(0, 7);
}

/* =========================
   5. NOTIFICATIONS
   ========================= */

function notify(message, type = 'info') {
  const toast = byId('toast');

  if (!toast) {
    alert(message);
    return;
  }

  toast.textContent = message;
  toast.className = 'toast show ' + type;

  clearTimeout(notify.timer);

  notify.timer = setTimeout(() => {
    toast.classList.remove('show');
  }, 3500);
}

/* =========================
   6. API REQUEST QUEUE
   ========================= */

/*
  Requests are queued and processed one at a time.
  This prevents iframe requests from replacing each other.
*/

function api(data) {
  return new Promise((resolve, reject) => {
    requestQueue.push({
      data,
      resolve,
      reject
    });

    processRequestQueue();
  });
}

async function processRequestQueue() {
  if (requestRunning) return;
  if (!requestQueue.length) return;

  requestRunning = true;

  const request = requestQueue.shift();

  try {
    const result = await sendApiRequest(request.data);
    request.resolve(result);
  } catch (error) {
    request.reject(error);
  } finally {
    requestRunning = false;

    if (requestQueue.length) {
      setTimeout(processRequestQueue, 0);
    }
  }
}

function sendApiRequest(data) {
  return new Promise((resolve, reject) => {
    const frame = byId('apiFrame');
    const form = byId('apiForm');
    const payloadInput = byId('apiPayload');

    if (!frame || !form || !payloadInput) {
      reject(new Error(
        'API connection elements are missing. Check apiFrame, apiForm and apiPayload in index.html.'
      ));
      return;
    }

    const requestId =
      'req-' + Date.now() + '-' + (++requestCounter);

    const payload = {
      ...data,
      appId: APP_ID,
      token: sessionToken,
      deviceId: getDeviceId(),
      deviceName: getDeviceName(),
      requestId
    };

    let finished = false;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timeout);
      activeRequest = null;
    };

    const finish = (callback, value) => {
      if (finished) return;
      finished = true;
      cleanup();
      callback(value);
    };

    const onMessage = event => {
      const message = event.data;

      if (!message || typeof message !== 'object') return;
      if (message.type !== 'MOA_API_RESULT') return;
      if (String(message.requestId || '') !== requestId) return;

      finish(resolve, message.data || {});
    };

    const timeout = setTimeout(() => {
      finish(
        reject,
        new Error('The server did not respond within 30 seconds. Please try again.')
      );
    }, REQUEST_TIMEOUT);

    activeRequest = { requestId, reject: error => finish(reject, error) };

    window.addEventListener('message', onMessage);

    try {
      payloadInput.value = JSON.stringify(payload);
      form.action = API_URL;
      form.method = 'POST';
      form.target = 'apiFrame';
      form.submit();
    } catch (error) {
      finish(reject, error);
    }
  });
}

/* =========================
   7. API RESPONSE HELPERS
   ========================= */

function isSuccess(result) {
  return !!(
    result &&
    (
      result.success === true ||
      result.status === 'success'
    )
  );
}

function responseMessage(result, fallback = 'Request failed.') {
  if (!result) return fallback;

  return result.message ||
    result.error ||
    result.msg ||
    fallback;
}

async function call(action, fields = {}) {
  const result = await api({
    action,
    ...fields
  });

  if (result && result.success === false) {
    throw new Error(responseMessage(result));
  }

  return result || {};
}

/* =========================
   8. SCREEN NAVIGATION
   ========================= */

function showScreen(screen) {
  const screens = [
    'loginView',
    'firstAdmin',
    'activationView',
    'appView'
  ];

  screens.forEach(id => hideElement(id));

  if (screen === 'login') showElement('loginView');
  if (screen === 'setup') showElement('firstAdmin');
  if (screen === 'activation') showElement('activationView');
  if (screen === 'app') showElement('appView');
}

function showTab(tabName) {
  currentTab = tabName;

  document.querySelectorAll('[data-tab]').forEach(button => {
    button.classList.toggle(
      'active',
      button.dataset.tab === tabName
    );
  });

  ['entry', 'records', 'reports', 'settings'].forEach(tab => {
    const section = byId('tab-' + tab);

    if (section) {
      section.hidden = tab !== tabName;
      section.style.display = tab === tabName ? '' : 'none';
    }
  });

  if (tabName === 'records') {
    loadAccomplishments();
  }

  if (tabName === 'reports') {
    loadReports();
  }

  if (tabName === 'settings' && isAdmin()) {
    loadAdminData();
  }
}

/* =========================
   9. ROLE HELPERS
   ========================= */

function isAdmin() {
  // Accept the role names used by older and newer account records.
  // The Apps Script backend must still authorize every admin action.
  const role = String(currentUser.role || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

  return [
    'ADMIN',
    'SUPER_ADMIN',
    'SUPERADMIN'
  ].includes(role);
}

function applyRolePermissions() {
  const settingsTab = document.querySelector('[data-tab="settings"]');

  if (settingsTab) {
    settingsTab.style.display = isAdmin() ? '' : 'none';
  }

  if (!isAdmin() && currentTab === 'settings') {
    showTab('entry');
  }
}

/* =========================
   10. INITIALIZATION
   ========================= */

async function init() {
  const dateInput = byId('entryDate');

  if (dateInput && !dateInput.value) {
    dateInput.value = todayString();
  }

  const monthInput = byId('reportMonth');

  if (monthInput && !monthInput.value) {
    monthInput.value = currentMonthString();
  }

  const wordMonthInput = byId('wordReportMonth');
  if (wordMonthInput && !wordMonthInput.value) wordMonthInput.value = currentMonthString();

  bindEvents();

  try {
    const result = await call('bootstrapStatus');

    if (result.needsSetup || result.adminExists === false) {
      showScreen('setup');
      return;
    }

    if (sessionToken) {
      try {
        const loginResult = await call('bootstrapStatus');

        if (loginResult.authenticated || loginResult.loggedIn) {
          currentUser = {
            username: loginResult.username || currentUser.username,
            role: loginResult.role || currentUser.role
          };

          enterApp();
          return;
        }
      } catch (error) {
        console.warn('Session restore failed:', error);
      }
    }

    clearSession();
    showScreen('login');

  } catch (error) {
    console.error(error);
    showScreen('login');
    notify('Unable to connect to the server. Check your internet connection.', 'error');
  }
}

/* =========================
   11. EVENT LISTENERS
   ========================= */

function bindEvents() {
  const bindClick = (id, callback) => {
    const el = byId(id);
    if (el) el.addEventListener('click', callback);
  };

  bindClick('loginBtn', login);
  bindClick('installBtn', installApp);
  bindClick('setupAdminBtn', setupFirstAdmin);
  bindClick('activateBtn', activateDevice);
  bindClick('backLogin', () => showScreen('login'));
  bindClick('logoutBtn', logout);

  bindClick('saveEntryBtn', saveAccomplishment);
  bindClick('loadReportBtn', loadReports);

  bindClick('addDoctorBtn', saveDoctor);
  bindClick('createUserBtn', createUser);
  bindClick('createCodeBtn', createActivationCode);
  bindClick('loadDevicesBtn', loadDevices);
  bindClick('saveReportSettingsBtn', saveReportSettings);
  bindClick('downloadWordReportBtn', downloadWordReport);

  document.querySelectorAll('[data-tab]').forEach(button => {
    button.addEventListener('click', () => {
      showTab(button.dataset.tab);
    });
  });

  const doctorSelect = byId('doctorSelect');

  if (doctorSelect) {
    doctorSelect.addEventListener('change', updateSelectedDoctor);
  }

  const reportMonth = byId('reportMonth');

  if (reportMonth) {
    reportMonth.addEventListener('change', () => {
      // Report loads only when the user presses Load Report.
    });
  }
}

/* =========================
   12. FIRST ADMIN SETUP
   ========================= */

async function setupFirstAdmin() {
  const username = getValue('newAdminUser');
  const password = getValue('newAdminPass');

  if (username.length < 4) {
    notify('Username must be at least 4 characters.', 'error');
    return;
  }

  if (password.length < 12) {
    notify('Password must be at least 12 characters.', 'error');
    return;
  }

  setButtonLoading('setupAdminBtn', true, 'Creating admin...');

  try {
    const result = await call('setupAdmin', {
      username,
      password
    });

    if (!isSuccess(result)) {
      throw new Error(responseMessage(result, 'Admin setup failed.'));
    }

    notify('Administrator account created successfully.', 'success');

    setValue('loginUser', username);
    setValue('loginPass', '');

    showScreen('login');

  } catch (error) {
    notify(error.message, 'error');
  } finally {
    setButtonLoading('setupAdminBtn', false);
  }
}

/* =========================
   13. LOGIN
   ========================= */

async function login() {
  const username = getValue('loginUser');
  const password = getValue('loginPass');

  if (!username || !password) {
    notify('Enter your username and password.', 'error');
    return;
  }

  setButtonLoading('loginBtn', true, 'Signing in...');

  try {
    const result = await call('login', {
      username,
      password
    });

    if (!isSuccess(result)) {
      throw new Error(responseMessage(result, 'Login failed.'));
    }

    sessionToken =
      result.token ||
      result.sessionToken ||
      '';

    if (!sessionToken) {
      throw new Error('Login response did not contain a session token.');
    }

    // Apps Script login_() returns the account details inside result.user.
    // Keep compatibility with older responses that returned top-level fields.
    const loginUser = result.user || {};
    currentUser = {
      username: loginUser.username || result.username || username,
      role: String(loginUser.role || result.role || 'USER').trim().toUpperCase()
    };

    localStorage.setItem(STORAGE.token, sessionToken);
    localStorage.setItem(STORAGE.username, currentUser.username);
    localStorage.setItem(STORAGE.role, currentUser.role);

    if (result.needsActivation === true) {
      showScreen('activation');
      notify('Please activate this device.', 'info');
      return;
    }

    enterApp();

  } catch (error) {
    notify(error.message, 'error');
  } finally {
    setButtonLoading('loginBtn', false);
  }
}

/* =========================
   14. DEVICE ACTIVATION
   ========================= */

async function activateDevice() {
  const code = getValue('activationCode');

  if (!code) {
    notify('Enter your activation code.', 'error');
    return;
  }

  setButtonLoading('activateBtn', true, 'Activating...');

  try {
    const result = await call('activate', {
      code
    });

    if (!isSuccess(result)) {
      throw new Error(responseMessage(result, 'Activation failed.'));
    }

    notify('Device activated successfully.', 'success');
    enterApp();

  } catch (error) {
    notify(error.message, 'error');
  } finally {
    setButtonLoading('activateBtn', false);
  }
}

/* =========================
   15. ENTER APPLICATION
   ========================= */

/*
  Load doctors first because the entry form needs the doctor list.
  Dashboard and records are refreshed in the background.
*/

async function enterApp() {
  showScreen('app');

  setText('hello', 'Hello, ' + (currentUser.username || 'User'));

  applyRolePermissions();

  const dateInput = byId('entryDate');

  if (dateInput && !dateInput.value) {
    dateInput.value = todayString();
  }

  try {
    await loadDoctors();

    showTab('entry');

    // Do not make the entry screen wait for these requests.
    loadDashboard().catch(error => {
      console.warn('Dashboard refresh:', error);
    });

    loadAccomplishments().catch(error => {
      console.warn('Records refresh:', error);
    });

    if (isAdmin()) {
      loadAdminData().catch(error => {
        console.warn('Admin data refresh:', error);
      });
    }

  } catch (error) {
    notify('Unable to load doctors: ' + error.message, 'error');
  }
}

/* =========================
   16. SESSION MANAGEMENT
   ========================= */

function clearSession() {
  sessionToken = '';

  currentUser = {
    username: '',
    role: ''
  };

  localStorage.removeItem(STORAGE.token);
  localStorage.removeItem(STORAGE.username);
  localStorage.removeItem(STORAGE.role);
}

async function logout() {
  try {
    if (sessionToken) {
      await call('logout');
    }
  } catch (error) {
    console.warn('Logout request:', error);
  }

  clearSession();
  showScreen('login');
  notify('You have been logged out.', 'success');
}

/* =========================
   17. DASHBOARD
   ========================= */

async function loadDashboard() {
  const result = await call('dashboard');

  const data = result.dashboard || result.data || result;

  setText('todayPatients',
    formatNumber(data.todayPatients || 0));

  setText('monthPatients',
    formatNumber(data.monthPatients || 0));

  setText('totalRecords',
    formatNumber(data.totalRecords || 0));

  setText('doctorCount',
    formatNumber(data.doctorCount || 0));

  return result;
}

/* =========================
   18. DOCTORS
   ========================= */

async function loadDoctors() {
  const result = await call('listDoctors');

  const doctors = Array.isArray(result)
    ? result
    : (result.doctors || result.records || result.data || []);

  const select = byId('doctorSelect');

  if (select) {
    const previousValue = select.value;

    select.innerHTML =
      '<option value="">Select doctor</option>';

    doctors.forEach(doctor => {
      if (doctor.status && String(doctor.status).toUpperCase() !== 'ACTIVE') {
        return;
      }

      const id = doctor.doctorId || doctor.id || doctor.doctor_id || '';
      const name = doctor.name || doctor.doctorName || doctor.doctor || '';
      const specialization =
        doctor.specialization || doctor.specialty || '';

      if (!name) return;

      const option = document.createElement('option');
      option.value = id || name;
      option.textContent = name;
      option.dataset.name = name;
      option.dataset.specialization = specialization;

      select.appendChild(option);
    });

    if (previousValue) select.value = previousValue;
  }

  renderDoctorList(doctors);
  populateWordReportDoctors(doctors);
  doctorsLoaded = true;
  updateSelectedDoctor();

  return doctors;
}

function updateSelectedDoctor() {
  const select = byId('doctorSelect');
  const specialization = byId('specialization');

  if (!select || !specialization) return;

  const option = select.options[select.selectedIndex];

  if (option && option.dataset) {
    specialization.value = option.dataset.specialization || '';
  }
}

function renderDoctorList(doctors) {
  const container = byId('doctorList');
  if (!container) return;

  if (!doctors || !doctors.length) {
    container.innerHTML = '<p>No doctors found.</p>';
    return;
  }

  container.innerHTML = doctors.map(doctor => {
    const id = doctor.doctorId || doctor.id || '';
    const name = doctor.name || doctor.doctorName || '';
    const spec = doctor.specialization || '';
    const status = doctor.status || 'ACTIVE';

    return `
      <div class="list-item">
        <div>
          <strong>${esc(name)}</strong>
          <small>${esc(spec)}</small>
          <small>${esc(status)}</small>
        </div>
        <button type="button"
          class="danger"
          onclick="deleteDoctor('${esc(id)}')">
          Delete
        </button>
      </div>
    `;
  }).join('');
}

async function saveDoctor() {
  const name = getValue('doctorName');
  const specialization = getValue('doctorSpec');

  if (!name || !specialization) {
    notify('Enter the doctor name and specialization.', 'error');
    return;
  }

  setButtonLoading('addDoctorBtn', true, 'Saving...');

  try {
    const result = await call('saveDoctor', {
      name,
      specialization
    });

    if (!isSuccess(result)) {
      throw new Error(responseMessage(result, 'Unable to save doctor.'));
    }

    setValue('doctorName', '');
    setValue('doctorSpec', '');

    await loadDoctors();

    notify('Doctor saved successfully.', 'success');

  } catch (error) {
    notify(error.message, 'error');
  } finally {
    setButtonLoading('addDoctorBtn', false);
  }
}

async function deleteDoctor(doctorId) {
  if (!doctorId) {
    notify('Doctor ID is missing.', 'error');
    return;
  }

  if (!confirm('Are you sure you want to delete this doctor?')) return;

  try {
    const result = await call('deleteDoctor', {
      doctorId
    });

    if (!isSuccess(result)) {
      throw new Error(responseMessage(result, 'Unable to delete doctor.'));
    }

    await loadDoctors();
    notify('Doctor deleted.', 'success');

  } catch (error) {
    notify(error.message, 'error');
  }
}

/* =========================
   19. SAVE ACCOMPLISHMENT
   ========================= */

/*
  The save request is sent first.
  Success is displayed only after the backend confirms it.
  Dashboard and records refresh afterward without blocking the user.
*/

async function saveAccomplishment() {
  const date = getValue('entryDate');
  const doctorSelect = byId('doctorSelect');
  const doctorValue = getValue('doctorSelect');
  const specialization = getValue('specialization');
  const patientCount = Number(getValue('patientCount'));

  if (!date) {
    notify('Select the accomplishment date.', 'error');
    return;
  }

  if (!doctorValue) {
    notify('Select a doctor.', 'error');
    return;
  }

  if (!Number.isInteger(patientCount) || patientCount < 0) {
    notify('Enter a valid patient count.', 'error');
    return;
  }

  const selectedOption = doctorSelect
    ? doctorSelect.options[doctorSelect.selectedIndex]
    : null;

  const doctorName = selectedOption
    ? (selectedOption.dataset.name || selectedOption.textContent)
    : doctorValue;

  const doctorId = selectedOption
    ? (selectedOption.value || doctorValue)
    : doctorValue;

  const button = byId('saveEntryBtn');

  if (button && button.disabled) return;

  setButtonLoading('saveEntryBtn', true, 'Saving...');

  setText('syncStatus', 'Saving accomplishment...');

  try {
    const result = await call('saveAccomplishment', {
      date,
      doctorId,
      doctorName,
      specialization,
      patientCount,
      patients: patientCount
    });

    if (!isSuccess(result)) {
      throw new Error(responseMessage(result, 'Unable to save accomplishment.'));
    }

    setText('syncStatus', 'Saved successfully');

    setValue('patientCount', '');

    notify('Accomplishment saved successfully.', 'success');

    // Refresh in the background. Do not delay the save confirmation.
    loadDashboard().catch(error => {
      console.warn('Dashboard refresh failed:', error);
    });

    loadAccomplishments().catch(error => {
      console.warn('Records refresh failed:', error);
    });

  } catch (error) {
    setText('syncStatus', 'Save failed');
    notify(error.message, 'error');

  } finally {
    setButtonLoading('saveEntryBtn', false);
  }
}

/* =========================
   20. ACCOMPLISHMENT RECORDS
   ========================= */

async function loadAccomplishments() {
  const result = await call('listAccomplishments');

  const records = Array.isArray(result)
    ? result
    : (result.records || result.accomplishments || result.data || []);

  renderAccomplishments(records);

  return records;
}

function renderAccomplishments(records) {
  const tbody = byId('recentRows');
  if (!tbody) return;

  if (!records || !records.length) {
    tbody.innerHTML =
      '<tr><td colspan="5">No accomplishment records found.</td></tr>';
    return;
  }

  tbody.innerHTML = records.map(record => {
    const date = record.date || record.accomplishmentDate || '';
    const doctor = record.doctorName || record.doctor || '';
    const specialization = record.specialization || '';
    const patients = record.patientCount ?? record.patients ?? 0;

    return `
      <tr>
        <td>${esc(date)}</td>
        <td>${esc(doctor)}</td>
        <td>${esc(specialization)}</td>
        <td>${esc(formatNumber(patients))}</td>
      </tr>
    `;
  }).join('');
}

/* =========================
   21. REPORTS
   ========================= */

async function loadReports() {
  const month = getValue('reportMonth') || currentMonthString();

  setButtonLoading('loadReportBtn', true, 'Loading...');

  try {
    const result = await call('reports', {
      month
    });

    const data = result.report || result.data || result;

    setText('reportTotal',
      formatNumber(data.totalPatients || data.total || 0));

    renderDoctorReports(
      data.doctorReports ||
      data.byDoctor ||
      data.doctors ||
      []
    );

    renderDayReports(
      data.dayReports ||
      data.byDay ||
      data.days ||
      []
    );

  } catch (error) {
    notify(error.message, 'error');
  } finally {
    setButtonLoading('loadReportBtn', false);
  }
}

function renderDoctorReports(rows) {
  const tbody = byId('doctorReportRows');
  if (!tbody) return;

  if (!rows.length) {
    tbody.innerHTML =
      '<tr><td colspan="3">No report data found.</td></tr>';
    return;
  }

  tbody.innerHTML = rows.map(row => {
    const name = row.doctorName || row.doctor || row.name || '';
    const specialization = row.specialization || '';
    const total = row.totalPatients || row.patients || row.total || 0;

    return `
      <tr>
        <td>${esc(name)}</td>
        <td>${esc(specialization)}</td>
        <td>${esc(formatNumber(total))}</td>
      </tr>
    `;
  }).join('');
}

function renderDayReports(rows) {
  const tbody = byId('dayReportRows');
  if (!tbody) return;

  if (!rows.length) {
    tbody.innerHTML =
      '<tr><td colspan="3">No daily report data found.</td></tr>';
    return;
  }

  tbody.innerHTML = rows.map(row => {
    const date = row.date || row.day || '';
    const total = row.totalPatients || row.patients || row.total || 0;

    return `
      <tr>
        <td>${esc(date)}</td>
        <td>${esc(formatNumber(total))}</td>
      </tr>
    `;
  }).join('');
}

/* =========================
   22. ADMIN DATA
   ========================= */

async function loadAdminData() {
  if (!isAdmin()) return;

  await Promise.allSettled([
    loadUsers(),
    loadActivationCodes(),
    loadDevices(),
    loadReportSettings()
  ]);
  populateWordReportDoctors();
}

/* =========================
   ACCOMPLISHMENT REPORT WORD GENERATOR + SIGNATORIES
   ========================= */

function populateWordReportDoctors(doctors) {
  const select = byId('wordReportDoctor');
  if (!select || !Array.isArray(doctors)) return;
  const list = doctors;
  const previous = select.value;
  select.innerHTML = '<option value="">Select doctor</option>';
  list.forEach(doctor => {
    const id = doctor.id || doctor.doctorId || '';
    const name = doctor.name || doctor.doctorName || '';
    if (!id || !name) return;
    const option = document.createElement('option');
    option.value = id;
    option.textContent = name;
    option.dataset.name = name;
    option.dataset.specialization = doctor.specialization || '';
    select.appendChild(option);
  });
  if (previous) select.value = previous;
}

async function loadReportSettings() {
  const result = await call('getReportSettings');
  const s = result.settings || {};
  setValue('reportCohName', s.cohName || 'GRACEIL JAN D. GO, RN, MD');
  setValue('reportCohTitle', s.cohTitle || 'Chief of Hospital II');
  setValue('reportPhoName', s.phoName || 'DR. BEBINA T. CASIÑO');
  setValue('reportPhoTitle', s.phoTitle || 'Provincial Health Officer II');
}

async function saveReportSettings() {
  const fields = {
    cohName: getValue('reportCohName'),
    cohTitle: getValue('reportCohTitle'),
    phoName: getValue('reportPhoName'),
    phoTitle: getValue('reportPhoTitle')
  };
  if (Object.values(fields).some(v => !v)) {
    notify('Complete all signatory names and positions.', 'error');
    return;
  }
  setButtonLoading('saveReportSettingsBtn', true, 'Saving...');
  try {
    await call('saveReportSettings', fields);
    notify('Report signatories saved.', 'success');
  } catch (error) {
    notify(error.message, 'error');
  } finally {
    setButtonLoading('saveReportSettingsBtn', false);
  }
}

function reportMonthLabel(month) {
  const parts = month.split('-').map(Number);
  const days = new Date(parts[0], parts[1], 0).getDate();
  const monthName = new Date(parts[0], parts[1]-1, 1).toLocaleDateString('en-US', {month:'long'});
  return `${monthName} 1-${days}, ${parts[0]}`;
}

function escapeWordText(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}

async function downloadWordReport() {
  if (!isAdmin()) {
    notify('Administrator permission required.', 'error');
    return;
  }

  const doctorSelect = byId('wordReportDoctor');
  const doctorId = getValue('wordReportDoctor');
  const month = getValue('wordReportMonth');

  if (!doctorId || !month) {
    notify('Select a doctor and reporting month.', 'error');
    return;
  }

  if (!doctorSelect || doctorSelect.selectedIndex < 0) {
    notify('Please select a valid doctor.', 'error');
    return;
  }

  const opt = doctorSelect.options[doctorSelect.selectedIndex];
  if (!opt || !opt.value) {
    notify('Please select a valid doctor.', 'error');
    return;
  }

  const doctorName = opt.dataset.name || opt.textContent;
  const specialization = opt.dataset.specialization || '';
  const status = byId('wordReportStatus');

  if (status) status.textContent = 'Preparing report...';
  setButtonLoading('downloadWordReportBtn', true, 'GENERATING WORD REPORT...');

  try {
    // Dedicated server aggregation avoids the 500-record display limit.
    // It also combines multiple entries for the same doctor on the same day.
    const result = await call('doctorMonthlyReport', {
      doctorId:doctorId,
      month:month
    });

    const days = Array.isArray(result.days) ? result.days : [];
    const grandTotal = Number(result.grandTotalPatients || 0);
    const daysInMonth = new Date(
      Number(month.slice(0, 4)),
      Number(month.slice(5, 7)),
      0
    ).getDate();

    // Two balanced columns: left half first, right half second.
    const leftCount = Math.ceil(daysInMonth / 2);
    const rowCount = leftCount;
    const rows = [];

    for (let i = 0; i < rowCount; i++) {
      const leftDay = i + 1;
      const rightDay = leftDay + leftCount;
      const leftRecord = days[leftDay - 1];
      const rightRecord = rightDay <= daysInMonth ? days[rightDay - 1] : null;

      const leftPatients = leftRecord && leftRecord.hasEntry
        ? Number(leftRecord.patients).toLocaleString('en-US')
        : '';
      const rightPatients = rightRecord && rightRecord.hasEntry
        ? Number(rightRecord.patients).toLocaleString('en-US')
        : '';

      rows.push(`
        <tr>
          <td class="day">${leftDay}</td>
          <td class="patient-count">${escapeWordText(leftPatients)}</td>
          <td class="day">${rightDay <= daysInMonth ? rightDay : ''}</td>
          <td class="patient-count">${escapeWordText(rightPatients)}</td>
        </tr>
      `);
    }

    const settings = await call('getReportSettings');
    const s = settings.settings || {};
    const designation = /^MOA\s*-/i.test(specialization)
      ? specialization
      : (specialization ? 'MOA- ' + specialization : 'MOA');

    const fileSafe = doctorName
      .replace(/[^a-z0-9]+/gi, '_')
      .replace(/^_|_$/g, '');

    const htmlDoc = `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Accomplishment Report</title>
<style>
@page { size:A4; margin:0.65in; }
body { font-family:"Times New Roman",serif; font-size:12pt; color:#000; }
h2 { text-align:center; font-size:15pt; margin:0 0 22px; text-decoration:underline; }
p { margin:8px 0; }
.period { text-align:center; margin:0 0 24px; }
.section { margin:20px 0 8px; font-weight:bold; }
.days { width:100%; border-collapse:collapse; }
.days td { padding:6px 5px; vertical-align:bottom; }
.days .day { width:7%; font-weight:bold; }
.days .patient-count { width:43%; border-bottom:1px solid #000; text-align:left; padding-left:8px; }
.grand-total { margin-top:24px; font-weight:bold; }
.signatures { width:100%; margin-top:28px; border-collapse:collapse; }
.signatures td { width:50%; vertical-align:top; padding:8px 12px 8px 0; }
.signature-name { font-weight:bold; text-transform:uppercase; margin-top:32px; }
.conformed { margin-top:26px; }
</style>
</head>
<body>
<h2>ACCOMPLISHMENT REPORT</h2>
<p class="period">${escapeWordText(reportMonthLabel(month))}</p>
<p class="section">Number of patients attended:</p>
<table class="days">${rows.join('')}</table>
<p class="grand-total">Grand Total Patients: ${grandTotal.toLocaleString('en-US')}</p>
<p style="margin-top:24px">May you find my accomplishment report adequate.</p>
<table class="signatures">
<tr><td>Prepared by:<div class="signature-name">${escapeWordText(doctorName)}</div><div>${escapeWordText(designation)}</div></td><td></td></tr>
</table>
<div class="conformed">Conformed by:<div class="signature-name">${escapeWordText(s.cohName || 'GRACEIL JAN D. GO, RN, MD')}</div><div>${escapeWordText(s.cohTitle || 'Chief of Hospital II')}</div></div>
<div class="conformed">Approved by:<div class="signature-name">${escapeWordText(s.phoName || 'DR. BEBINA T. CASIÑO')}</div><div>${escapeWordText(s.phoTitle || 'Provincial Health Officer II')}</div></div>
</body>
</html>`;

    const blob = new Blob(['\ufeff', htmlDoc], {type:'application/msword'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ACCOMPLISHMENT_REPORT_${fileSafe}_${month}.doc`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);

    if (status) status.textContent = 'Word report generated successfully. Check Downloads.';
    notify('Word accomplishment report downloaded.', 'success');
  } catch (error) {
    if (status) status.textContent = 'Unable to generate report.';
    notify(error.message, 'error');
  } finally {
    setButtonLoading('downloadWordReportBtn', false);
  }
}

/* =========================
   23. USERS
   ========================= */

async function loadUsers() {
  const result = await call('listUsers');

  const users = Array.isArray(result)
    ? result
    : (result.users || result.records || result.data || []);

  renderUsers(users);
}

function renderUsers(users) {
  const container = byId('userList');
  if (!container) return;

  if (!users.length) {
    container.innerHTML = '<p>No users found.</p>';
    return;
  }

  container.innerHTML = users.map(user => {
    const id = user.userId || user.id || '';
    const username = user.username || '';
    const role = user.role || '';
    const status = user.status || '';

    return `
      <div class="list-item">
        <div>
          <strong>${esc(username)}</strong>
          <small>${esc(role)} · ${esc(status)}</small>
        </div>
        <button type="button"
          onclick="changeUserStatus('${esc(id)}','${esc(status)}')">
          ${String(status).toUpperCase() === 'ACTIVE' ? 'Deactivate' : 'Activate'}
        </button>
      </div>
    `;
  }).join('');
}

async function createUser() {
  const username = getValue('createUsername');
  const password = getValue('createPassword');
  const role = getValue('createRole') || 'USER';

  if (username.length < 4) {
    notify('Username must be at least 4 characters.', 'error');
    return;
  }

  if (password.length < 12) {
    notify('Password must be at least 12 characters.', 'error');
    return;
  }

  setButtonLoading('createUserBtn', true, 'Creating...');

  try {
    const result = await call('createUser', {
      username,
      password,
      role
    });

    if (!isSuccess(result)) {
      throw new Error(responseMessage(result, 'Unable to create user.'));
    }

    setValue('createUsername', '');
    setValue('createPassword', '');

    await loadUsers();

    notify('User created successfully.', 'success');

  } catch (error) {
    notify(error.message, 'error');
  } finally {
    setButtonLoading('createUserBtn', false);
  }
}

async function changeUserStatus(userId, currentStatus) {
  if (!userId) return;

  const newStatus =
    String(currentStatus).toUpperCase() === 'ACTIVE'
      ? 'INACTIVE'
      : 'ACTIVE';

  if (!confirm('Change this user status to ' + newStatus + '?')) return;

  try {
    const result = await call('setUserStatus', {
      userId,
      status: newStatus
    });

    if (!isSuccess(result)) {
      throw new Error(responseMessage(result, 'Unable to update user.'));
    }

    await loadUsers();
    notify('User status updated.', 'success');

  } catch (error) {
    notify(error.message, 'error');
  }
}

/* =========================
   24. ACTIVATION CODES
   ========================= */

async function loadActivationCodes() {
  const result = await call('listActivations');

  const codes = Array.isArray(result)
    ? result
    : (result.activations || result.codes || result.records || result.data || []);

  renderActivationCodes(codes);
}

function renderActivationCodes(codes) {
  const container = byId('codeList');
  if (!container) return;

  if (!codes.length) {
    container.innerHTML = '<p>No activation codes found.</p>';
    return;
  }

  container.innerHTML = codes.map(code => {
    const value = code.code || code.activationCode || '';
    const status = code.status || '';
    const uses = code.uses ?? 0;
    const maxUses = code.maxUses ?? code.max_uses ?? 1;
    const expiry = code.expiresAt || code.expiry || '';

    return `
      <div class="list-item">
        <div>
          <strong>${esc(value)}</strong>
          <small>${esc(status)}</small>
          <small>Uses: ${esc(uses)} / ${esc(maxUses)}</small>
          <small>Expiry: ${esc(expiry || 'No expiry')}</small>
        </div>
        <button type="button"
          onclick="copyActivationCode('${esc(value)}')">
          Copy
        </button>
      </div>
    `;
  }).join('');
}

async function createActivationCode() {
  const code = getValue('newCode');
  const maxUses = Number(getValue('maxUses') || 1);
  const expiry = getValue('codeExpiry');

  if (!Number.isInteger(maxUses) || maxUses < 1) {
    notify('Maximum uses must be at least 1.', 'error');
    return;
  }

  setButtonLoading('createCodeBtn', true, 'Creating...');

  try {
    const result = await call('createActivation', {
      code,
      maxUses,
      expiresAt: expiry
    });

    if (!isSuccess(result)) {
      throw new Error(responseMessage(result, 'Unable to create activation code.'));
    }

    setValue('newCode', '');
    setValue('maxUses', '1');
    setValue('codeExpiry', '');

    await loadActivationCodes();

    notify('Activation code created successfully.', 'success');

  } catch (error) {
    notify(error.message, 'error');
  } finally {
    setButtonLoading('createCodeBtn', false);
  }
}

async function copyActivationCode(code) {
  try {
    await navigator.clipboard.writeText(code);
    notify('Activation code copied.', 'success');
  } catch (error) {
    prompt('Copy activation code:', code);
  }
}

/* =========================
   25. DEVICES
   ========================= */

async function loadDevices() {
  const result = await call('listDevices');

  const devices = Array.isArray(result)
    ? result
    : (result.devices || result.records || result.data || []);

  renderDevices(devices);
}

function renderDevices(devices) {
  const container = byId('deviceList');
  if (!container) return;

  if (!devices.length) {
    container.innerHTML = '<p>No registered devices found.</p>';
    return;
  }

  container.innerHTML = devices.map(device => {
    const name = device.deviceName || device.name || 'Unknown device';
    const status = device.status || '';
    const user = device.username || '';
    const lastSeen = device.lastSeen || '';

    return `
      <div class="list-item">
        <div>
          <strong>${esc(name)}</strong>
          <small>${esc(user)}</small>
          <small>Status: ${esc(status)}</small>
          <small>Last seen: ${esc(lastSeen)}</small>
        </div>
      </div>
    `;
  }).join('');
}

/* =========================
   26. REFRESH ALL
   ========================= */

async function refreshAll() {
  await loadDoctors();

  await Promise.allSettled([
    loadDashboard(),
    loadAccomplishments()
  ]);

  if (isAdmin()) {
    await loadAdminData();
  }
}

/* =========================
   27. PWA INSTALLATION
   ========================= */

window.addEventListener('beforeinstallprompt', event => {
  // Chrome/Edge: keep the browser's native install prompt for the button.
  event.preventDefault();
  installPromptEvent = event;

  const installButton = byId('installBtn');
  if (installButton) {
    installButton.hidden = false;
    installButton.style.display = '';
    installButton.textContent = '📲 INSTALL MOA DR APP';
  }
});

async function installApp() {
  // Native install prompt is available on supported browsers (usually Android Chrome).
  if (installPromptEvent) {
    const promptEvent = installPromptEvent;
    installPromptEvent = null;

    promptEvent.prompt();
    try {
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === 'accepted') {
        notify('MOA DR installation accepted.', 'success');
      } else {
        notify('Installation was cancelled.', 'info');
      }
    } catch (error) {
      console.warn('Install prompt result unavailable:', error);
      notify('Please use your browser menu to install the app.', 'info');
    }
    return;
  }

  // iPhone/iPad Safari does not support beforeinstallprompt.
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (isIOS) {
    notify('On iPhone/iPad: tap Share, then choose “Add to Home Screen”.', 'info');
  } else {
    notify('Open your browser menu (⋮) and choose “Install app” or “Add to Home screen”.', 'info');
  }
}

window.addEventListener('appinstalled', () => {
  installPromptEvent = null;
  const installButton = byId('installBtn');
  if (installButton) {
    installButton.textContent = '✓ APP INSTALLED';
    installButton.disabled = true;
  }
  notify('MOA DR has been installed.', 'success');
});

/* =========================
   28. SERVICE WORKER
   ========================= */

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  try {
    await navigator.serviceWorker.register('./sw.js');
    console.log('Service worker registered.');
  } catch (error) {
    console.warn('Service worker registration failed:', error);
  }
}

/* =========================
   29. START APPLICATION
   ========================= */

document.addEventListener('DOMContentLoaded', async () => {
  await registerServiceWorker();
  await init();
});
