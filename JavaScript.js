
/* =========================================================
   MOA DR ACCOMPLISHMENT MONITORING SYSTEM
   COMPLETE FRONTEND JAVASCRIPT
   ========================================================= */

// APPS SCRIPT WEB APP URL
const API_URL = 'https://script.google.com/macros/s/AKfycbwqaq1uOLqwUKjYbS4d58VWn__QzkRpUP2INBUyxzxmdSOpknv63jNOf2bVHXk3VT0G/exec';

const $ = id => document.getElementById(id);

let state = {
  token: '',
  user: null,
  deviceId: localStorage.getItem('moaDeviceId') || crypto.randomUUID(),
  doctors: [],
  pendingAction: null
};

localStorage.setItem('moaDeviceId', state.deviceId);


/* =========================================================
   GENERAL FUNCTIONS
   ========================================================= */

function deviceName() {
  const ua = navigator.userAgent;

  if (ua.includes('Android')) return 'Android device';
  if (ua.includes('iPhone')) return 'iPhone';
  if (ua.includes('Windows')) return 'Windows PC';
  if (ua.includes('Mac')) return 'Mac computer';

  return 'Web device';
}

function toast(message) {
  const el = $('toast');

  if (!el) {
    alert(message);
    return;
  }

  el.textContent = message;
  el.classList.add('show');

  setTimeout(() => {
    el.classList.remove('show');
  }, 3500);
}

function show(id) {
  ['loginView', 'activationView', 'appView'].forEach(x => {
    const el = $(x);
    if (el) el.classList.toggle('hidden', x !== id);
  });
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[c]);
}


/* =========================================================
   APPS SCRIPT API COMMUNICATION
   CORRECTED REQUEST ID RESPONSE HANDLING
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

    const requestId = crypto.randomUUID();
    let finished = false;

    function cleanup() {
      window.removeEventListener('message', handler);
      clearTimeout(timeout);
    }

    function finish(callback, value) {
      if (finished) return;

      finished = true;
      cleanup();
      callback(value);
    }

    function handler(event) {
      const response = event.data;

      if (!response || response.type !== 'MOA_API_RESULT') {
        return;
      }

      // Match the exact request.
      // Apps Script can return its HTML through a nested iframe.
      if (response.requestId !== requestId) {
        return;
      }

      finish(resolve, response.data);
    }

    const timeout = setTimeout(() => {
      finish(
        reject,
        new Error(
          'Server did not respond after 25 seconds. Check Apps Script Executions and deployment access.'
        )
      );
    }, 25000);

    window.addEventListener('message', handler);

    const request = {
      ...data,
      requestId: requestId,
      token: state.token,
      deviceId: state.deviceId,
      deviceName: deviceName()
    };

    payload.value = JSON.stringify(request);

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


/* =========================================================
   AUTHENTICATED API CALLS
   ========================================================= */

async function call(action, extra = {}) {

  const response = await api({
    action,
    ...extra
  });

  if (!response || typeof response !== 'object') {
    throw new Error('Invalid response received from server.');
  }

  if (response.auth === false) {
    state.token = '';
    state.user = null;

    localStorage.removeItem('moaSession');

    show('loginView');

    throw new Error(
      response.message || 'Session expired. Please sign in again.'
    );
  }

  if (!response.success) {
    if (response.activationRequired) {
      show('activationView');
    }

    throw new Error(
      response.message || 'Request failed.'
    );
  }

  return response;
}


/* =========================================================
   INITIALIZATION
   ========================================================= */

async function init() {
  try {
    const response = await api({
      action: 'bootstrapStatus'
    });

    if (response && response.success && response.needsAdmin) {
      $('firstAdmin').classList.remove('hidden');
    }

  } catch (error) {
    toast(error.message);
  }
}


/* =========================================================
   FIRST ADMINISTRATOR SETUP
   ========================================================= */

$('setupAdminBtn').onclick = async () => {

  try {
    const response = await api({
      action: 'setupAdmin',
      username: $('newAdminUser').value,
      password: $('newAdminPass').value
    });

    if (!response.success) {
      throw new Error(response.message);
    }

    toast(response.message);

    $('firstAdmin').classList.add('hidden');

    $('newAdminUser').value = '';
    $('newAdminPass').value = '';

  } catch (error) {
    toast(error.message);
  }
};


/* =========================================================
   LOGIN
   ========================================================= */

$('loginBtn').onclick = async () => {

  const username = $('loginUser').value.trim();
  const password = $('loginPass').value;

  if (!username || !password) {
    toast('Enter your username and password.');
    return;
  }

  const button = $('loginBtn');

  button.disabled = true;
  button.textContent = 'Signing in...';

  try {

    const response = await api({
      action: 'login',
      username,
      password,
      deviceId: state.deviceId,
      deviceName: deviceName()
    });

    if (!response.success) {
      throw new Error(response.message || 'Login failed.');
    }

    state.token = response.token;
    state.user = response.user;

    localStorage.setItem(
      'moaSession',
      JSON.stringify({
        token: response.token,
        user: response.user
      })
    );

    if (response.needsActivation) {
      show('activationView');
      toast('Please activate this device.');
    } else {
      await enterApp();
    }

  } catch (error) {
    toast(error.message);

  } finally {
    button.disabled = false;
    button.textContent = 'Sign in';
  }
};


/* =========================================================
   DEVICE ACTIVATION
   ========================================================= */

$('activateBtn').onclick = async () => {

  const code = $('activationCode').value.trim();

  if (!code) {
    toast('Enter your activation code.');
    return;
  }

  try {

    const response = await api({
      action: 'activate',
      code
    });

    if (!response.success) {
      throw new Error(response.message);
    }

    toast(response.message);

    $('activationCode').value = '';

    await enterApp();

  } catch (error) {
    toast(error.message);
  }
};

$('backLogin').onclick = () => {

  state.token = '';
  state.user = null;

  localStorage.removeItem('moaSession');

  show('loginView');
};


/* =========================================================
   LOGOUT
   ========================================================= */

$('logoutBtn').onclick = async () => {

  try {
    await call('logout');
  } catch (error) {
    console.warn('Logout request:', error.message);
  }

  state.token = '';
  state.user = null;

  localStorage.removeItem('moaSession');

  show('loginView');
};


/* =========================================================
   ENTER APPLICATION
   ========================================================= */

async function enterApp() {

  if (!state.user || !state.token) {
    show('loginView');
    return;
  }

  show('appView');

  $('hello').textContent =
    'Good day, ' + state.user.username;

  $('todayLabel').textContent =
    new Date().toLocaleDateString(undefined, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });

  document.querySelectorAll('.admin-only').forEach(el => {
    el.classList.toggle(
      'hidden',
      state.user.role !== 'ADMIN'
    );
  });

  $('entryDate').value =
    new Date().toLocaleDateString('en-CA');

  $('reportMonth').value =
    $('entryDate').value.slice(0, 7);

  await refreshAll();

  if (state.user.role === 'ADMIN') {
    await loadAdmin();
  }
}


/* =========================================================
   DASHBOARD AND RECENT RECORDS
   ========================================================= */

async function refreshAll() {

  try {

    const dashboard = await call('dashboard');

    $('todayPatients').textContent =
      dashboard.todayPatients ?? 0;

    $('monthPatients').textContent =
      dashboard.monthPatients ?? 0;

    $('doctorCount').textContent =
      dashboard.doctorCount ?? 0;

    $('totalRecords').textContent =
      dashboard.totalRecords ?? 0;

    const records = await call('listAccomplishments');

    $('recentRows').innerHTML =
      records.records.slice(0, 12).map(x => `
        <tr>
          <td>${esc(x.date)}</td>
          <td>${esc(x.doctor)}</td>
          <td>${esc(x.specialization)}</td>
          <td>${Number(x.patients) || 0}</td>
        </tr>
      `).join('') ||
      '<tr><td colspan="4">No records yet.</td></tr>';

    await loadDoctors();

    $('syncStatus').textContent =
      'Synced ' + new Date().toLocaleTimeString();

  } catch (error) {
    toast(error.message);
  }
}


/* =========================================================
   DOCTOR LIST
   ========================================================= */

async function loadDoctors() {

  const response = await call('listDoctors');

  state.doctors = response.doctors || [];

  $('doctorSelect').innerHTML =
    '<option value="">Select doctor</option>' +
    state.doctors.map(doctor => `
      <option value="${esc(doctor.id)}">
        ${esc(doctor.name)}
      </option>
    `).join('');
}

$('doctorSelect').onchange = () => {

  const doctor = state.doctors.find(
    x => x.id === $('doctorSelect').value
  );

  $('specialization').value =
    doctor ? doctor.specialization : '';
};


/* =========================================================
   SAVE ACCOMPLISHMENT
   ========================================================= */

$('saveEntryBtn').onclick = async () => {

  try {

    const doctorId = $('doctorSelect').value;
    const patients = $('patientCount').value;
    const date = $('entryDate').value;

    if (!date) {
      toast('Select the accomplishment date.');
      return;
    }

    if (!doctorId) {
      toast('Select a doctor.');
      return;
    }

    if (
      patients === '' ||
      !Number.isInteger(Number(patients)) ||
      Number(patients) < 0
    ) {
      toast('Enter a valid whole number of patients.');
      return;
    }

    const response = await call('saveAccomplishment', {
      date,
      doctorId,
      patients
    });

    toast(response.message);

    $('doctorSelect').value = '';
    $('specialization').value = '';
    $('patientCount').value = '0';

    await refreshAll();

  } catch (error) {
    toast(error.message);
  }
};


/* =========================================================
   NAVIGATION TABS
   ========================================================= */

document.querySelectorAll('.tab').forEach(button => {

  button.onclick = () => {

    document.querySelectorAll('.tab').forEach(tab => {
      tab.classList.toggle('active', tab === button);
    });

    document.querySelectorAll('.tabpane').forEach(pane => {
      pane.classList.toggle(
        'hidden',
        pane.id !== 'tab-' + button.dataset.tab
      );
    });

    if (button.dataset.tab === 'reports') {
      loadReport();
    }

    if (
      button.dataset.tab === 'settings' &&
      state.user &&
      state.user.role === 'ADMIN'
    ) {
      loadAdmin();
    }
  };
});


/* =========================================================
   REPORTS
   ========================================================= */

$('refreshBtn').onclick = refreshAll;
$('loadReportBtn').onclick = loadReport;

async function loadReport() {

  try {

    const response = await call('reports', {
      month: $('reportMonth').value
    });

    $('reportTotal').textContent =
      response.totalPatients ?? 0;

    $('doctorReportRows').innerHTML =
      response.byDoctor.map(x => `
        <tr>
          <td>${esc(x.doctor)}</td>
          <td>${esc(x.specialization)}</td>
          <td>${Number(x.patients) || 0}</td>
          <td>${Number(x.entries) || 0}</td>
        </tr>
      `).join('') ||
      '<tr><td colspan="4">No data for this month.</td></tr>';

    $('dayReportRows').innerHTML =
      response.byDay.map(x => `
        <tr>
          <td>${esc(x.date)}</td>
          <td>${Number(x.patients) || 0}</td>
        </tr>
      `).join('') ||
      '<tr><td colspan="2">No daily data.</td></tr>';

  } catch (error) {
    toast(error.message);
  }
}


/* =========================================================
   ADMINISTRATION
   ========================================================= */

async function loadAdmin() {

  try {

    await loadDoctors();

    $('doctorList').innerHTML =
      state.doctors.map(doctor => `
        <div class="item">
          <div>
            <b>${esc(doctor.name)}</b>
            <small>${esc(doctor.specialization)}</small>
          </div>
          <button data-id="${esc(doctor.id)}">Disable</button>
        </div>
      `).join('') ||
      '<small>No doctors configured.</small>';

    $('doctorList')
      .querySelectorAll('button')
      .forEach(button => {

        button.onclick = async () => {

          if (!confirm('Disable this doctor?')) return;

          try {
            await call('deleteDoctor', {
              id: button.dataset.id
            });

            toast('Doctor disabled.');

            await loadAdmin();

          } catch (error) {
            toast(error.message);
          }
        };
      });


    /* USERS */

    const users = await call('listUsers');

    $('userList').innerHTML =
      users.users.map(user => `
        <div class="item">
          <div>
            <b>${esc(user.username)}</b>
            <small>
              ${esc(user.role)} · ${esc(user.status)}
            </small>
          </div>
          ${
            user.status === 'ACTIVE'
              ? `<button data-id="${esc(user.id)}">Disable</button>`
              : ''
          }
        </div>
      `).join('') ||
      '<small>No users registered.</small>';

    $('userList')
      .querySelectorAll('button')
      .forEach(button => {

        button.onclick = async () => {

          try {

            await call('setUserStatus', {
              id: button.dataset.id,
              status: 'DISABLED'
            });

            toast('User disabled.');

            await loadAdmin();

          } catch (error) {
            toast(error.message);
          }
        };
      });


    /* ACTIVATION CODES */

    const codes = await call('listActivations');

    $('codeList').innerHTML =
      codes.codes.map(code => `
        <div class="item">
          <div>
            <b>${esc(code.code)}</b>
            <small>
              ${Number(code.uses) || 0}/${Number(code.maxUses) || 0}
              uses · ${esc(code.status)}
              · ${esc(code.expires || 'No expiry')}
            </small>
          </div>
        </div>
      `).join('') ||
      '<small>No activation codes yet.</small>';

    await loadDevices();

  } catch (error) {
    toast(error.message);
  }
}


/* =========================================================
   ADD DOCTOR
   ========================================================= */

$('addDoctorBtn').onclick = async () => {

  try {

    const name = $('doctorName').value.trim();
    const specialization = $('doctorSpec').value.trim();

    if (!name || !specialization) {
      toast('Enter doctor name and specialization.');
      return;
    }

    await call('saveDoctor', {
      name,
      specialization
    });

    $('doctorName').value = '';
    $('doctorSpec').value = '';

    toast('Doctor added successfully.');

    await loadAdmin();

  } catch (error) {
    toast(error.message);
  }
};


/* =========================================================
   CREATE USER
   ========================================================= */

$('createUserBtn').onclick = async () => {

  try {

    await call('createUser', {
      username: $('createUsername').value,
      password: $('createPassword').value,
      role: $('createRole').value
    });

    $('createUsername').value = '';
    $('createPassword').value = '';

    toast('User created successfully.');

    await loadAdmin();

  } catch (error) {
    toast(error.message);
  }
};


/* =========================================================
   CREATE ACTIVATION CODE
   ========================================================= */

$('createCodeBtn').onclick = async () => {

  try {

    const response = await call('createActivation', {
      code: $('newCode').value,
      maxUses: $('maxUses').value,
      expiresAt: $('codeExpiry').value
    });

    toast('New activation code: ' + response.createdCode);

    $('newCode').value = '';

    await loadAdmin();

  } catch (error) {
    toast(error.message);
  }
};


/* =========================================================
   DEVICE MONITORING
   ========================================================= */

$('loadDevicesBtn').onclick = loadDevices;

async function loadDevices() {

  const response = await call('listDevices');

  $('deviceList').innerHTML =
    response.devices.map(device => `
      <div class="item">
        <div>
          <b>
            ${esc(device.username)} · ${esc(device.name)}
          </b>
          <small>
            ${esc(device.status)}
            · Last seen ${esc(device.lastSeen || 'unknown')}
          </small>
        </div>
      </div>
    `).join('') ||
    '<small>No registered devices.</small>';
}


/* =========================================================
   ONLINE CONNECTION
   ========================================================= */

window.addEventListener('online', () => {
  if (state.token) {
    refreshAll();
  }
});


/* =========================================================
   PWA INSTALLATION
   ========================================================= */

let installPrompt = null;

$('installBtn').onclick = async () => {

  if (installPrompt) {

    await installPrompt.prompt();

    installPrompt = null;

  } else {

    toast(
      'Use your browser menu and choose Install app or Add to Home Screen.'
    );
  }
};

window.addEventListener('beforeinstallprompt', event => {

  event.preventDefault();

  installPrompt = event;

  $('installBtn').classList.remove('hidden');
});


/* =========================================================
   SERVICE WORKER
   ========================================================= */

if ('serviceWorker' in navigator) {

  window.addEventListener('load', () => {

    navigator.serviceWorker
      .register('./sw.js')
      .catch(error => {
        console.error('Service worker registration failed:', error);
      });

  });
}


/* =========================================================
   RESTORE EXISTING LOGIN SESSION
   ========================================================= */

(async function restoreSession() {

  try {

    const saved = JSON.parse(
      localStorage.getItem('moaSession') || 'null'
    );

    if (!saved || !saved.token || !saved.user) {
      show('loginView');
      await init();
      return;
    }

    state.token = saved.token;
    state.user = saved.user;

    try {

      const response = await call('dashboard');

      if (response.success) {
        await enterApp();
      }

    } catch (error) {

      console.warn('Saved session could not be restored:', error);

      state.token = '';
      state.user = null;

      localStorage.removeItem('moaSession');

      show('loginView');

      await init();
    }

  } catch (error) {

    console.error('Session restoration error:', error);

    localStorage.removeItem('moaSession');

    show('loginView');

    await init();
  }

})();
