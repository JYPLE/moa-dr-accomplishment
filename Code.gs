/**
 * MOA DR ACCOMPLISHMENT - Complete Apps Script backend
 * Spreadsheet: 1h41bO_1BEXOFnu9OUxbJJfQpcY2AkDcMSlKbueWd9Ic
 * Time zone: Asia/Manila
 *
 * Deploy: Execute as Me; Who has access: Anyone (if permitted).
 * Run setupSystem() once. If no admin exists, use the app's Create Admin screen.
 */
const CFG = {
  SPREADSHEET_ID: '1h41bO_1BEXOFnu9OUxbJJfQpcY2AkDcMSlKbueWd9Ic',
  TIMEZONE: 'Asia/Manila',
  APP_NAME: 'MOA DR ACCOMPLISHMENT',
  SESSION_HOURS: 12,
  APP_ID: 'MOA-DR-ACCOMPLISHMENT',
  SHEETS: {
    DOCTORS: ['DOCTOR ID','DOCTOR NAME','SPECIALIZATION','STATUS','CREATED AT','UPDATED AT'],
    ACCOMPLISHMENTS: ['RECORD ID','DATE','DOCTOR ID','DOCTOR NAME','SPECIALIZATION','NUMBER OF PATIENTS','SUBMITTED BY','DEVICE ID','CREATED AT','UPDATED AT'],
    USERS: ['USER ID','USERNAME','PASSWORD HASH','ROLE','STATUS','CREATED AT','LAST LOGIN'],
    ACTIVATION_CODES: ['CODE ID','ACTIVATION CODE','APP ID','MAX USES','USES','EXPIRES AT','STATUS','CREATED AT','CREATED BY'],
    DEVICES: ['DEVICE ID','USER ID','USERNAME','DEVICE NAME','STATUS','FIRST SEEN','LAST SEEN','LAST SYNC'],
    ACTIVITY_LOG: ['TIMESTAMP','USER ID','USERNAME','ACTION','DETAILS','DEVICE ID'],
    DAILY_REPORT: ['DATE','DOCTOR NAME','SPECIALIZATION','PATIENTS'],
    MONTHLY_REPORT: ['MONTH','DOCTOR NAME','SPECIALIZATION','PATIENTS'],
    SETTINGS: ['SETTING','VALUE']
  }
};

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action === 'ping') {
    return jsonp_(p.callback, {
      success: true,
      app: CFG.APP_NAME,
      serverTime: new Date().toISOString()
    });
  }
  return HtmlService.createHtmlOutput(
    '<!doctype html><html><head><meta name="viewport" content="width=device-width"></head>' +
    '<body style="font-family:Arial;padding:24px"><h2>MOA DR ACCOMPLISHMENT API is running.</h2>' +
    '<p>The API endpoint is available.</p></body></html>'
  );
}

/**
 * Form POST bridge. The browser page listens for MOA_API_RESULT and matches
 * requestId. Do not change the payload field name in Index.html.
 */
function doPost(e) {
  let req = {};
  try {
    const raw = e && e.parameter && e.parameter.payload;
    if (!raw) {
      return postResult_({success:false, message:'No request payload received.'}, '');
    }
    req = JSON.parse(raw);
    const result = route_(req);
    return postResult_(result, req.requestId || '');
  } catch (err) {
    return postResult_({
      success:false,
      message:String(err && err.message || err)
    }, req.requestId || '');
  }
}

function postResult_(obj, requestId) {
  const message = JSON.stringify({
    type: 'MOA_API_RESULT',
    requestId: String(requestId || ''),
    data: obj
  }).replace(/</g, '\\u003c');

  const html = '<!doctype html><html><head><meta name="viewport" content="width=device-width"></head>' +
    '<body><script>window.top.postMessage(' + message + ', "*");</script></body></html>';

  return HtmlService.createHtmlOutput(html)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function jsonp_(callback, obj) {
  callback = String(callback || '').replace(/[^\w.$]/g, '');
  if (!callback) {
    return ContentService.createTextOutput(JSON.stringify(obj))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return ContentService.createTextOutput(callback + '(' + JSON.stringify(obj) + ');')
    .setMimeType(ContentService.MimeType.JAVASCRIPT);
}

function route_(r) {
  ensureSchema_();
  const action = String(r.action || '');
  if (action === 'ping') return {success:true, app:CFG.APP_NAME};
  if (action === 'bootstrapStatus') {
    return {success:true, needsAdmin:!getUsers_().some(x => x.role === 'ADMIN' && x.status === 'ACTIVE')};
  }
  if (action === 'setupAdmin') return setupAdmin_(r);
  if (action === 'login') return login_(r);
  if (action === 'activate') return activate_(r);

  const session = validateSession_(r.token);
  if (!session) return {success:false, auth:false, message:'Session expired. Please sign in again.'};
  touchDevice_(session, r.deviceId || '', r.deviceName || '');

  switch (action) {
    case 'dashboard': return dashboard_(session);
    case 'listDoctors': return {success:true, doctors:listDoctors_()};
    case 'saveDoctor': requireAdmin_(session); return saveDoctor_(r, session);
    case 'deleteDoctor': requireAdmin_(session); return deleteDoctor_(r, session);
    case 'saveAccomplishment': return saveAccomplishment_(r, session);
    case 'listAccomplishments': return listAccomplishments_(r, session);
    case 'reports': return reports_(r, session);
    case 'listUsers': requireAdmin_(session); return {success:true, users:listUsers_()};
    case 'createUser': requireAdmin_(session); return createUser_(r, session);
    case 'setUserStatus': requireAdmin_(session); return setUserStatus_(r, session);
    case 'createActivation': requireAdmin_(session); return createActivation_(r, session);
    case 'listActivations': requireAdmin_(session); return {success:true, codes:listActivations_()};
    case 'listDevices': requireAdmin_(session); return {success:true, devices:listDevices_()};
    case 'logout':
      PropertiesService.getScriptProperties().deleteProperty('SESS_' + r.token);
      return {success:true};
    default: return {success:false, message:'Unknown action: ' + action};
  }
}

function setupSystem() {
  ensureSchema_();
  PropertiesService.getScriptProperties().setProperty('APP_ID', CFG.APP_ID);
  Logger.log('Setup complete. Open the PWA and create the first administrator.');
}

function ensureSchema_() {
  const ss = SpreadsheetApp.openById(CFG.SPREADSHEET_ID);
  Object.keys(CFG.SHEETS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const headers = CFG.SHEETS[name];
    if (sh.getLastRow() === 0) {
      sh.getRange(1,1,1,headers.length).setValues([headers]);
    } else {
      const existing = sh.getRange(1,1,1,Math.max(sh.getLastColumn(),1)).getDisplayValues()[0];
      headers.forEach(h => {
        if (existing.indexOf(h) < 0) {
          const nextCol = sh.getLastColumn() + 1;
          sh.getRange(1,nextCol).setValue(h);
          existing.push(h);
        }
      });
    }
    sh.setFrozenRows(1);
  });
}

function sheet_(name) {
  const sh = SpreadsheetApp.openById(CFG.SPREADSHEET_ID).getSheetByName(name);
  if (!sh) throw new Error('Missing sheet: ' + name);
  return sh;
}

function rows_(name) {
  const values = sheet_(name).getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(String);
  return values.slice(1).filter(row => row.some(v => v !== '')).map(row => {
    const obj = {};
    headers.forEach((h,i) => obj[h] = row[i]);
    return obj;
  });
}

function appendObj_(name, obj) {
  const sh = sheet_(name);
  const headers = sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0];
  sh.appendRow(headers.map(h => obj[h] === undefined ? '' : obj[h]));
}

function updateBy_(name, key, value, patch) {
  const sh = sheet_(name);
  const data = sh.getDataRange().getValues();
  if (!data.length) return false;
  const headers = data[0].map(String);
  const keyIndex = headers.indexOf(key);
  if (keyIndex < 0) throw new Error('Column not found: ' + key);
  for (let i=1; i<data.length; i++) {
    if (String(data[i][keyIndex]) === String(value)) {
      Object.keys(patch).forEach(k => {
        const j = headers.indexOf(k);
        if (j >= 0) sh.getRange(i+1,j+1).setValue(patch[k]);
      });
      return true;
    }
  }
  return false;
}

function hash_(value) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, String(value), Utilities.Charset.UTF_8
  );
  return bytes.map(b => ('0' + ((b+256)%256).toString(16)).slice(-2)).join('');
}

function login_(r) {
  const username = String(r.username || '').trim().toLowerCase();
  const password = String(r.password || '');
  const user = getUsers_().find(x =>
    String(x.username).toLowerCase() === username &&
    String(x.status).toUpperCase() === 'ACTIVE'
  );
  if (!user || user.passwordHash !== hash_(password)) {
    return {success:false, message:'Invalid username or password.'};
  }

  const token = Utilities.getUuid() + Utilities.getUuid();
  const expires = Date.now() + CFG.SESSION_HOURS * 3600000;
  PropertiesService.getScriptProperties().setProperty(
    'SESS_' + token,
    JSON.stringify({userId:user.id, username:user.username, role:user.role, expires:expires})
  );
  updateBy_('USERS','USER ID',user.id,{'LAST LOGIN':new Date()});
  log_({userId:user.id,username:user.username},'LOGIN','Successful login',r.deviceId || '');
  return {
    success:true,
    token:token,
    user:{username:user.username,role:user.role},
    needsActivation:!isDeviceActivated_(user.id,r.deviceId)
  };
}

function setupAdmin_(r) {
  if (getUsers_().some(x => x.role === 'ADMIN')) {
    return {success:false, message:'Administrator setup is already completed.'};
  }
  const username = String(r.username || '').trim().toLowerCase();
  const password = String(r.password || '');
  if (username.length < 4 || password.length < 12) {
    return {success:false, message:'Use a username of at least 4 characters and password of at least 12 characters.'};
  }
  appendObj_('USERS', {
    'USER ID':Utilities.getUuid(),
    'USERNAME':username,
    'PASSWORD HASH':hash_(password),
    'ROLE':'ADMIN',
    'STATUS':'ACTIVE',
    'CREATED AT':new Date()
  });
  return {success:true, message:'Administrator account created. You can now sign in.'};
}

function activate_(r) {
  const session = validateSession_(String(r.token || ''));
  if (!session) return {success:false, message:'Sign in first before activation.'};

  const code = String(r.code || '').trim().toUpperCase();
  const allCodes = rows_('ACTIVATION_CODES');
  const item = allCodes.find(x =>
    String(x['ACTIVATION CODE']).toUpperCase() === code &&
    String(x.STATUS).toUpperCase() === 'ACTIVE'
  );
  if (!item) return {success:false, message:'Invalid or inactive activation code.'};

  const appId = PropertiesService.getScriptProperties().getProperty('APP_ID') || CFG.APP_ID;
  if (String(item['APP ID']) !== appId) return {success:false, message:'This activation code is for another application.'};
  if (item['EXPIRES AT'] && new Date(item['EXPIRES AT']).getTime() < Date.now()) {
    return {success:false, message:'Activation code expired.'};
  }
  if (Number(item.USES || 0) >= Number(item['MAX USES'] || 0)) {
    return {success:false, message:'Activation code has reached its use limit.'};
  }

  const deviceId = String(r.deviceId || '');
  if (!deviceId) return {success:false, message:'Device ID is missing.'};

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const fresh = rows_('ACTIVATION_CODES').find(x => String(x['CODE ID']) === String(item['CODE ID']));
    if (!fresh || Number(fresh.USES || 0) >= Number(fresh['MAX USES'] || 0)) {
      return {success:false, message:'Activation code has reached its use limit.'};
    }
    updateBy_('ACTIVATION_CODES','CODE ID',item['CODE ID'],{USES:Number(fresh.USES || 0)+1});
  } finally {
    lock.releaseLock();
  }

  const existing = rows_('DEVICES').find(x => String(x['DEVICE ID']) === deviceId);
  const now = new Date();
  if (existing) {
    updateBy_('DEVICES','DEVICE ID',deviceId,{
      STATUS:'ACTIVE','USER ID':session.userId,USERNAME:session.username,
      'DEVICE NAME':r.deviceName || existing['DEVICE NAME'] || 'Unknown device',
      'LAST SEEN':now,'LAST SYNC':now
    });
  } else {
    appendObj_('DEVICES',{
      'DEVICE ID':deviceId,'USER ID':session.userId,USERNAME:session.username,
      'DEVICE NAME':r.deviceName || 'Unknown device',STATUS:'ACTIVE',
      'FIRST SEEN':now,'LAST SEEN':now,'LAST SYNC':now
    });
  }
  log_(session,'ACTIVATION','Device activated',deviceId);
  return {success:true,message:'Device activated successfully.'};
}

function validateSession_(token) {
  if (!token) return null;
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty('SESS_' + token);
  if (!raw) return null;
  const session = JSON.parse(raw);
  if (session.expires < Date.now()) {
    props.deleteProperty('SESS_' + token);
    return null;
  }
  return session;
}

function requireAdmin_(session) {
  if (session.role !== 'ADMIN') throw new Error('Administrator permission required.');
}

function isDeviceActivated_(userId, deviceId) {
  return rows_('DEVICES').some(x =>
    String(x['USER ID']) === String(userId) &&
    String(x['DEVICE ID']) === String(deviceId) &&
    String(x.STATUS).toUpperCase() === 'ACTIVE'
  );
}

function touchDevice_(session, deviceId, deviceName) {
  if (!deviceId) return;
  const found = rows_('DEVICES').find(x => String(x['DEVICE ID']) === String(deviceId));
  const now = new Date();
  if (found) {
    updateBy_('DEVICES','DEVICE ID',deviceId,{'LAST SEEN':now,'LAST SYNC':now});
  } else {
    appendObj_('DEVICES',{
      'DEVICE ID':deviceId,'USER ID':session.userId,USERNAME:session.username,
      'DEVICE NAME':deviceName || 'Unknown device',STATUS:'PENDING',
      'FIRST SEEN':now,'LAST SEEN':now,'LAST SYNC':now
    });
  }
}

function log_(session, action, detail, deviceId) {
  appendObj_('ACTIVITY_LOG',{
    TIMESTAMP:new Date(),'USER ID':session.userId,'USERNAME':session.username,
    ACTION:action,DETAILS:detail,'DEVICE ID':deviceId || ''
  });
}

function listDoctors_() {
  return rows_('DOCTORS')
    .filter(x => String(x.STATUS || 'ACTIVE').toUpperCase() === 'ACTIVE')
    .map(x => ({id:x['DOCTOR ID'],name:x['DOCTOR NAME'],specialization:x.SPECIALIZATION}));
}

function saveDoctor_(r, session) {
  const name = String(r.name || '').trim();
  const specialization = String(r.specialization || '').trim();
  if (!name || !specialization) return {success:false,message:'Doctor name and specialization are required.'};
  const id = r.id || Utilities.getUuid();
  const exists = rows_('DOCTORS').some(x => String(x['DOCTOR ID']) === String(id));
  const obj = {
    'DOCTOR ID':id,'DOCTOR NAME':name,'SPECIALIZATION':specialization,
    STATUS:'ACTIVE','UPDATED AT':new Date()
  };
  if (exists) updateBy_('DOCTORS','DOCTOR ID',id,obj);
  else {
    obj['CREATED AT'] = new Date();
    appendObj_('DOCTORS',obj);
  }
  log_(session,'DOCTOR_SAVED',name,'');
  return {success:true,doctors:listDoctors_()};
}

function deleteDoctor_(r, session) {
  updateBy_('DOCTORS','DOCTOR ID',r.id,{STATUS:'INACTIVE','UPDATED AT':new Date()});
  log_(session,'DOCTOR_DISABLED',String(r.id || ''),'');
  return {success:true,doctors:listDoctors_()};
}

function saveAccomplishment_(r, session) {
  if (!isDeviceActivated_(session.userId,r.deviceId)) {
    return {success:false,activationRequired:true,message:'Activate this device before submitting.'};
  }
  const doctor = listDoctors_().find(x => String(x.id) === String(r.doctorId));
  if (!doctor) return {success:false,message:'Please select an active doctor.'};
  const date = String(r.date || '');
  const patients = Number(r.patients);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(patients) || patients < 0 || patients > 100000) {
    return {success:false,message:'Enter a valid date and whole number of patients.'};
  }
  const id = Utilities.getUuid();
  const now = new Date();
  appendObj_('ACCOMPLISHMENTS',{
    'RECORD ID':id,DATE:date,'DOCTOR ID':doctor.id,'DOCTOR NAME':doctor.name,
    SPECIALIZATION:doctor.specialization,'NUMBER OF PATIENTS':patients,
    'SUBMITTED BY':session.username,'DEVICE ID':r.deviceId,
    'CREATED AT':now,'UPDATED AT':now
  });
  log_(session,'ACCOMPLISHMENT_SAVED',date+' / '+doctor.name+' / '+patients,r.deviceId);
  return {success:true,message:'Accomplishment saved.',id:id};
}

function listAccomplishments_(r, session) {
  const all = rows_('ACCOMPLISHMENTS').map(x => ({
    id:x['RECORD ID'],date:dateStr_(x.DATE),doctor:x['DOCTOR NAME'],
    specialization:x.SPECIALIZATION,patients:Number(x['NUMBER OF PATIENTS'] || 0),
    submittedBy:x['SUBMITTED BY']
  }));
  const filtered = all.filter(x =>
    (!r.month || x.date.slice(0,7) === r.month) &&
    (!r.date || x.date === r.date)
  );
  return {success:true,records:filtered.reverse().slice(0,500)};
}

function dashboard_(session) {
  const today = Utilities.formatDate(new Date(),CFG.TIMEZONE,'yyyy-MM-dd');
  const month = today.slice(0,7);
  const all = rows_('ACCOMPLISHMENTS');
  const sum = fn => all.filter(fn).reduce((total,x) => total + Number(x['NUMBER OF PATIENTS'] || 0),0);
  return {
    success:true,today:today,month:month,
    todayPatients:sum(x => dateStr_(x.DATE) === today),
    monthPatients:sum(x => dateStr_(x.DATE).slice(0,7) === month),
    totalRecords:all.length,doctorCount:listDoctors_().length
  };
}

function reports_(r, session) {
  const all = rows_('ACCOMPLISHMENTS');
  const month = String(r.month || Utilities.formatDate(new Date(),CFG.TIMEZONE,'yyyy-MM'));
  const filtered = all.filter(x => dateStr_(x.DATE).slice(0,7) === month);
  const map = {};
  filtered.forEach(x => {
    const key = x['DOCTOR NAME'] + '||' + x.SPECIALIZATION;
    if (!map[key]) map[key] = {doctor:x['DOCTOR NAME'],specialization:x.SPECIALIZATION,patients:0,entries:0};
    map[key].patients += Number(x['NUMBER OF PATIENTS'] || 0);
    map[key].entries++;
  });
  const days = {};
  filtered.forEach(x => {
    const date = dateStr_(x.DATE);
    days[date] = (days[date] || 0) + Number(x['NUMBER OF PATIENTS'] || 0);
  });
  return {
    success:true,month:month,
    byDoctor:Object.keys(map).map(k => map[k]).sort((a,b) => b.patients-a.patients),
    byDay:Object.keys(days).sort().map(date => ({date:date,patients:days[date]})),
    totalPatients:filtered.reduce((n,x) => n + Number(x['NUMBER OF PATIENTS'] || 0),0)
  };
}

function createUser_(r, session) {
  const username = String(r.username || '').trim().toLowerCase();
  const password = String(r.password || '');
  const role = r.role === 'ADMIN' ? 'ADMIN' : 'USER';
  if (username.length < 4 || password.length < 12) {
    return {success:false,message:'Username must be at least 4 characters and password at least 12 characters.'};
  }
  if (getUsers_().some(x => x.username === username)) return {success:false,message:'Username already exists.'};
  appendObj_('USERS',{
    'USER ID':Utilities.getUuid(),'USERNAME':username,'PASSWORD HASH':hash_(password),
    ROLE:role,STATUS:'ACTIVE','CREATED AT':new Date()
  });
  log_(session,'USER_CREATED',username,'');
  return {success:true,users:listUsers_()};
}

function getUsers_() {
  return rows_('USERS').map(x => ({
    id:x['USER ID'],username:x.USERNAME,passwordHash:x['PASSWORD HASH'],
    role:x.ROLE,status:x.STATUS
  }));
}

function listUsers_() {
  return rows_('USERS').map(x => ({
    id:x['USER ID'],username:x.USERNAME,role:x.ROLE,status:x.STATUS,
    lastLogin:dateStr_(x['LAST LOGIN'])
  }));
}

function setUserStatus_(r, session) {
  updateBy_('USERS','USER ID',r.id,{STATUS:r.status === 'ACTIVE' ? 'ACTIVE' : 'DISABLED'});
  log_(session,'USER_STATUS_CHANGED',String(r.id || '') + ' -> ' + String(r.status || ''),'');
  return {success:true,users:listUsers_()};
}

function createActivation_(r, session) {
  const code = String(r.code || ('MOA-' + Utilities.getUuid().slice(0,8))).trim().toUpperCase();
  const maxUses = Math.max(1,Number(r.maxUses || 1));
  const expiry = r.expiresAt ? new Date(r.expiresAt) : '';
  if (rows_('ACTIVATION_CODES').some(x => String(x['ACTIVATION CODE']) === code)) {
    return {success:false,message:'Activation code already exists.'};
  }
  appendObj_('ACTIVATION_CODES',{
    'CODE ID':Utilities.getUuid(),'ACTIVATION CODE':code,'APP ID':CFG.APP_ID,
    'MAX USES':maxUses,USES:0,'EXPIRES AT':expiry,STATUS:'ACTIVE',
    'CREATED AT':new Date(),'CREATED BY':session.username
  });
  return {success:true,codes:listActivations_(),createdCode:code};
}

function listActivations_() {
  return rows_('ACTIVATION_CODES').map(x => ({
    code:x['ACTIVATION CODE'],maxUses:x['MAX USES'],uses:x.USES,
    expires:dateStr_(x['EXPIRES AT']),status:x.STATUS
  }));
}

function listDevices_() {
  return rows_('DEVICES').map(x => ({
    id:x['DEVICE ID'],username:x.USERNAME,name:x['DEVICE NAME'],
    status:x.STATUS,lastSeen:dateStr_(x['LAST SEEN']),lastSync:dateStr_(x['LAST SYNC'])
  }));
}

function dateStr_(value) {
  if (!value) return '';
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return Utilities.formatDate(value,CFG.TIMEZONE,'yyyy-MM-dd');
  }
  return String(value).slice(0,10);
}
