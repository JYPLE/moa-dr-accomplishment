/**
 * MOA DR ACCOMPLISHMENT - Apps Script backend
 * Spreadsheet: 1h41bO_1BEXOFnu9OUxbJJfQpcY2AkDcMSlKbueWd9Ic
 * Time zone: Asia/Manila
 *
 * Deploy as Web app: Execute as Me; Who has access: Anyone.
 * IMPORTANT: Change the initial admin password immediately after first login.
 */
const CFG = {
  SPREADSHEET_ID: '1h41bO_1BEXOFnu9OUxbJJfQpcY2AkDcMSlKbueWd9Ic',
  TIMEZONE: 'Asia/Manila',
  APP_NAME: 'MOA DR ACCOMPLISHMENT',
  SESSION_HOURS: 12,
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
  // JSONP read endpoint; never use JSONP for passwords or privileged writes.
  const p = (e && e.parameter) || {};
  if (p.action === 'ping') return jsonp_(p.callback, {success:true, app:CFG.APP_NAME, serverTime:new Date().toISOString()});
  return HtmlService.createHtmlOutput('<!doctype html><meta name="viewport" content="width=device-width"><title>MOA DR API</title><p>MOA DR ACCOMPLISHMENT API is running.</p>');
}

function doPost(e) {
  try {
    const raw = e && e.parameter && e.parameter.payload;
    if (!raw) return postResult_({success:false,message:'No request payload received.'});
    const req = JSON.parse(raw);
    const result = route_(req);
    return postResult_(result);
  } catch (err) {
    return postResult_({success:false,message:String(err && err.message || err)});
  }
}

function postResult_(obj) {
  const json = JSON.stringify(obj).replace(/</g,'\\u003c');
  const html = '<!doctype html><html><body><script>try{parent.postMessage({type:"MOA_API_RESULT",data:'+json+'},"*");}catch(e){}</script></body></html>';
  return HtmlService.createHtmlOutput(html).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
function jsonp_(callback,obj) {
  callback = String(callback || '').replace(/[^\w.$]/g,'');
  if (!callback) return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
  return ContentService.createTextOutput(callback+'('+JSON.stringify(obj)+');').setMimeType(ContentService.MimeType.JAVASCRIPT);
}

function route_(r) {
  ensureSchema_();
  const action = String(r.action || '');
  if (action === 'login') return login_(r);
  if (action === 'activate') return activate_(r);
  if (action === 'bootstrapStatus') return {success:true,needsAdmin:!getUsers_().some(x=>x.role==='ADMIN')};
  if (action === 'setupAdmin') return setupAdmin_(r);
  const session = validateSession_(r.token);
  if (!session) return {success:false,auth:false,message:'Session expired. Please sign in again.'};
  touchDevice_(session, r.deviceId || '', r.deviceName || '');
  switch(action) {
    case 'dashboard': return dashboard_(session);
    case 'listDoctors': return {success:true,doctors:listDoctors_()};
    case 'saveDoctor': requireAdmin_(session); return saveDoctor_(r,session);
    case 'deleteDoctor': requireAdmin_(session); return deleteDoctor_(r,session);
    case 'saveAccomplishment': return saveAccomplishment_(r,session);
    case 'listAccomplishments': return listAccomplishments_(r,session);
    case 'reports': return reports_(r,session);
    case 'listUsers': requireAdmin_(session); return {success:true,users:listUsers_()};
    case 'createUser': requireAdmin_(session); return createUser_(r,session);
    case 'setUserStatus': requireAdmin_(session); return setUserStatus_(r,session);
    case 'createActivation': requireAdmin_(session); return createActivation_(r,session);
    case 'listActivations': requireAdmin_(session); return {success:true,codes:listActivations_()};
    case 'listDevices': requireAdmin_(session); return {success:true,devices:listDevices_()};
    case 'logout': PropertiesService.getScriptProperties().deleteProperty('SESS_'+r.token); return {success:true};
    default: return {success:false,message:'Unknown action: '+action};
  }
}

function setupSystem() {
  ensureSchema_();
  const props=PropertiesService.getScriptProperties();
  if (!props.getProperty('APP_ID')) props.setProperty('APP_ID','MOA-DR-ACCOMPLISHMENT');
  Logger.log('Setup complete. Run setupInitialAdmin() once.');
}
function setupInitialAdmin() {
  ensureSchema_();
  if (getUsers_().some(x=>x.role==='ADMIN')) throw new Error('An administrator already exists.');
  const username='admin', password='ChangeMe-2026!';
  const sh=sheet_('USERS');
  sh.appendRow([Utilities.getUuid(),username,hash_(password),'ADMIN','ACTIVE',new Date(),'']);
  Logger.log('Initial admin created. Username: admin | Temporary password: ChangeMe-2026! CHANGE IT after login by creating a new admin account and disabling this account.');
}
function ensureSchema_() {
  const ss=SpreadsheetApp.openById(CFG.SPREADSHEET_ID);
  Object.keys(CFG.SHEETS).forEach(name=>{
    let sh=ss.getSheetByName(name);
    if (!sh) sh=ss.insertSheet(name);
    const headers=CFG.SHEETS[name];
    if (sh.getLastRow()===0) sh.getRange(1,1,1,headers.length).setValues([headers]);
    else {
      const existing=sh.getRange(1,1,1,Math.max(sh.getLastColumn(),1)).getDisplayValues()[0];
      // Do not overwrite existing data or headers. Newly required columns are appended.
      headers.forEach(h=>{if(existing.indexOf(h)<0){sh.getRange(1,sh.getLastColumn()+1).setValue(h);existing.push(h);}});
    }
    sh.setFrozenRows(1);
  });
}
function sheet_(n){const s=SpreadsheetApp.openById(CFG.SPREADSHEET_ID).getSheetByName(n);if(!s)throw new Error('Missing sheet '+n);return s;}
function rows_(name){const s=sheet_(name),v=s.getDataRange().getValues();if(v.length<2)return [];const h=v[0].map(String);return v.slice(1).filter(r=>r.some(x=>x!=='')).map(r=>{const o={};h.forEach((k,i)=>o[k]=r[i]);return o;});}
function col_(name,key){const h=sheet_(name).getRange(1,1,1,sheet_(name).getLastColumn()).getValues()[0];const i=h.indexOf(key);if(i<0)throw new Error('Column not found: '+key);return i+1;}
function appendObj_(name,obj){const s=sheet_(name),h=s.getRange(1,1,1,s.getLastColumn()).getValues()[0];s.appendRow(h.map(k=>obj[k]===undefined?'':obj[k]));}
function updateBy_(name,key,value,patch){const s=sheet_(name),data=s.getDataRange().getValues(),h=data[0].map(String),ki=h.indexOf(key);for(let i=1;i<data.length;i++){if(String(data[i][ki])===String(value)){Object.keys(patch).forEach(k=>{const j=h.indexOf(k);if(j>=0)s.getRange(i+1,j+1).setValue(patch[k]);});return true;}}return false;}
function hash_(s){const b=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(s),Utilities.Charset.UTF_8);return b.map(x=>('0'+((x+256)%256).toString(16)).slice(-2)).join('');}
function login_(r){
  const u=String(r.username||'').trim().toLowerCase(), p=String(r.password||'');
  const user=getUsers_().find(x=>String(x.username).toLowerCase()===u && x.status==='ACTIVE');
  if(!user || user.passwordHash!==hash_(p)) return {success:false,message:'Invalid username or password.'};
  const token=Utilities.getUuid()+Utilities.getUuid(), expires=Date.now()+CFG.SESSION_HOURS*3600000;
  PropertiesService.getScriptProperties().setProperty('SESS_'+token,JSON.stringify({userId:user.id,username:user.username,role:user.role,expires}));
  updateBy_('USERS','USER ID',user.id,{'LAST LOGIN':new Date()});
  log_(user,'LOGIN','Successful login',r.deviceId);
  return {success:true,token,user:{username:user.username,role:user.role},needsActivation:!isDeviceActivated_(user.id,r.deviceId)};
}
function activate_(r){
  const token=String(r.token||''),s=validateSession_(token);
  if(!s)return {success:false,message:'Sign in first before activation.'};
  const code=String(r.code||'').trim().toUpperCase(), rows=rows_('ACTIVATION_CODES');
  const item=rows.find(x=>String(x['ACTIVATION CODE']).toUpperCase()===code && x.STATUS==='ACTIVE');
  if(!item)return {success:false,message:'Invalid or inactive activation code.'};
  const appId=PropertiesService.getScriptProperties().getProperty('APP_ID')||'MOA-DR-ACCOMPLISHMENT';
  if(String(item['APP ID'])!==appId)return {success:false,message:'This activation code is for another application.'};
  if(item['EXPIRES AT'] && new Date(item['EXPIRES AT']).getTime()<Date.now())return {success:false,message:'Activation code expired.'};
  if(Number(item.USES)>=Number(item['MAX USES']))return {success:false,message:'Activation code has reached its use limit.'};
  const deviceId=String(r.deviceId||'');
  if(!deviceId)return {success:false,message:'Device ID is missing.'};
  updateBy_('ACTIVATION_CODES','CODE ID',item['CODE ID'],{USES:Number(item.USES||0)+1});
  const existing=rows_('DEVICES').find(x=>String(x['DEVICE ID'])===deviceId);
  const now=new Date();
  if(existing) updateBy_('DEVICES','DEVICE ID',deviceId,{STATUS:'ACTIVE','USER ID':s.userId,USERNAME:s.username,'LAST SEEN':now,'LAST SYNC':now});
  else appendObj_('DEVICES',{'DEVICE ID':deviceId,'USER ID':s.userId,USERNAME:s.username,'DEVICE NAME':r.deviceName||'Unknown device',STATUS:'ACTIVE','FIRST SEEN':now,'LAST SEEN':now,'LAST SYNC':now});
  log_(s,'ACTIVATION','Device activated',deviceId);
  return {success:true,message:'Device activated successfully.'};
}
function setupAdmin_(r){
  if(getUsers_().length) return {success:false,message:'Admin setup is already completed.'};
  const username=String(r.username||'').trim().toLowerCase(),password=String(r.password||'');
  if(username.length<4||password.length<12)return {success:false,message:'Use a username of at least 4 characters and password of at least 12 characters.'};
  appendObj_('USERS',{'USER ID':Utilities.getUuid(),USERNAME:username,'PASSWORD HASH':hash_(password),ROLE:'ADMIN',STATUS:'ACTIVE','CREATED AT':new Date()});
  return {success:true,message:'Administrator account created. Sign in now.'};
}
function getUsers_(){return rows_('USERS').map(x=>({id:x['USER ID'],username:x.USERNAME,passwordHash:x['PASSWORD HASH'],role:x.ROLE,status:x.STATUS}));}
function validateSession_(token){if(!token)return null;const p=PropertiesService.getScriptProperties(),v=p.getProperty('SESS_'+token);if(!v)return null;const s=JSON.parse(v);if(s.expires<Date.now()){p.deleteProperty('SESS_'+token);return null;}return s;}
function requireAdmin_(s){if(s.role!=='ADMIN')throw new Error('Administrator permission required.');}
function isDeviceActivated_(uid,did){return rows_('DEVICES').some(x=>String(x['USER ID'])===uid&&String(x['DEVICE ID'])===String(did)&&x.STATUS==='ACTIVE');}
function touchDevice_(s,did,name){if(!did)return;const found=rows_('DEVICES').find(x=>String(x['DEVICE ID'])===did);const now=new Date();if(found)updateBy_('DEVICES','DEVICE ID',did,{'LAST SEEN':now,'LAST SYNC':now});else appendObj_('DEVICES',{'DEVICE ID':did,'USER ID':s.userId,USERNAME:s.username,'DEVICE NAME':name||'Unknown device',STATUS:'PENDING','FIRST SEEN':now,'LAST SEEN':now,'LAST SYNC':now});}
function log_(s,action,detail,did){appendObj_('ACTIVITY_LOG',{TIMESTAMP:new Date(),'USER ID':s.userId,USERNAME:s.username,ACTION:action,DETAILS:detail,'DEVICE ID':did||''});}
function listDoctors_(){return rows_('DOCTORS').filter(x=>String(x.STATUS||'ACTIVE')==='ACTIVE').map(x=>({id:x['DOCTOR ID'],name:x['DOCTOR NAME'],specialization:x.SPECIALIZATION}));}
function saveDoctor_(r,s){const name=String(r.name||'').trim(),spec=String(r.specialization||'').trim();if(!name||!spec)return {success:false,message:'Doctor name and specialization are required.'};const id=r.id||Utilities.getUuid();const exists=rows_('DOCTORS').some(x=>x['DOCTOR ID']===id);const o={'DOCTOR ID':id,'DOCTOR NAME':name,'SPECIALIZATION':spec,STATUS:'ACTIVE','UPDATED AT':new Date()};if(exists)updateBy_('DOCTORS','DOCTOR ID',id,o);else{o['CREATED AT']=new Date();appendObj_('DOCTORS',o);}log_(s,'DOCTOR_SAVED',name,'');return {success:true,doctors:listDoctors_()};}
function deleteDoctor_(r,s){updateBy_('DOCTORS','DOCTOR ID',r.id,{STATUS:'INACTIVE','UPDATED AT':new Date()});log_(s,'DOCTOR_DISABLED',r.id,'');return {success:true,doctors:listDoctors_()};}
function saveAccomplishment_(r,s){
  if(!isDeviceActivated_(s.userId,r.deviceId))return {success:false,activationRequired:true,message:'Activate this device before submitting.'};
  const d=listDoctors_().find(x=>x.id===r.doctorId);if(!d)return {success:false,message:'Please select an active doctor.'};
  const date=String(r.date||'');const n=Number(r.patients);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isInteger(n)||n<0||n>100000)return {success:false,message:'Enter a valid date and whole number of patients.'};
  const id=Utilities.getUuid(),now=new Date();
  appendObj_('ACCOMPLISHMENTS',{'RECORD ID':id,DATE:date,'DOCTOR ID':d.id,'DOCTOR NAME':d.name,SPECIALIZATION:d.specialization,'NUMBER OF PATIENTS':n,'SUBMITTED BY':s.username,'DEVICE ID':r.deviceId,'CREATED AT':now,'UPDATED AT':now});
  log_(s,'ACCOMPLISHMENT_SAVED',date+' / '+d.name+' / '+n,r.deviceId);
  return {success:true,message:'Accomplishment saved.',id};
}
function listAccomplishments_(r,s){
  const all=rows_('ACCOMPLISHMENTS').map(x=>({id:x['RECORD ID'],date:dateStr_(x.DATE),doctor:x['DOCTOR NAME'],specialization:x.SPECIALIZATION,patients:Number(x['NUMBER OF PATIENTS']||0),submittedBy:x['SUBMITTED BY']}));
  const filtered=all.filter(x=>(!r.month||x.date.slice(0,7)===r.month)&&(!r.date||x.date===r.date));
  return {success:true,records:filtered.reverse().slice(0,500)};
}
function dashboard_(s){
  const today=Utilities.formatDate(new Date(),CFG.TIMEZONE,'yyyy-MM-dd'),month=today.slice(0,7),a=rows_('ACCOMPLISHMENTS');
  const sum=(fn)=>a.filter(fn).reduce((v,x)=>v+Number(x['NUMBER OF PATIENTS']||0),0);
  return {success:true,today,month,todayPatients:sum(x=>dateStr_(x.DATE)===today),monthPatients:sum(x=>dateStr_(x.DATE).slice(0,7)===month),totalRecords:a.length,doctorCount:listDoctors_().length};
}
function reports_(r,s){
  const a=rows_('ACCOMPLISHMENTS'),month=String(r.month||Utilities.formatDate(new Date(),CFG.TIMEZONE,'yyyy-MM'));
  const filtered=a.filter(x=>dateStr_(x.DATE).slice(0,7)===month),map={};
  filtered.forEach(x=>{const k=x['DOCTOR NAME']+'||'+x.SPECIALIZATION;if(!map[k])map[k]={doctor:x['DOCTOR NAME'],specialization:x.SPECIALIZATION,patients:0,entries:0};map[k].patients+=Number(x['NUMBER OF PATIENTS']||0);map[k].entries++;});
  const days={};filtered.forEach(x=>{const d=dateStr_(x.DATE);days[d]=(days[d]||0)+Number(x['NUMBER OF PATIENTS']||0);});
  return {success:true,month,byDoctor:Object.values(map).sort((a,b)=>b.patients-a.patients),byDay:Object.keys(days).sort().map(date=>({date,patients:days[date]})),totalPatients:filtered.reduce((n,x)=>n+Number(x['NUMBER OF PATIENTS']||0),0)};
}
function createUser_(r,s){const username=String(r.username||'').trim().toLowerCase(),password=String(r.password||''),role=r.role==='ADMIN'?'ADMIN':'USER';if(username.length<4||password.length<12)return {success:false,message:'Username must be 4+ characters and password 12+ characters.'};if(getUsers_().some(x=>x.username===username))return {success:false,message:'Username already exists.'};appendObj_('USERS',{'USER ID':Utilities.getUuid(),USERNAME:username,'PASSWORD HASH':hash_(password),ROLE:role,STATUS:'ACTIVE','CREATED AT':new Date()});log_(s,'USER_CREATED',username,'');return {success:true,users:listUsers_()};}
function listUsers_(){return rows_('USERS').map(x=>({id:x['USER ID'],username:x.USERNAME,role:x.ROLE,status:x.STATUS,lastLogin:dateStr_(x['LAST LOGIN'])}));}
function setUserStatus_(r,s){updateBy_('USERS','USER ID',r.id,{STATUS:r.status==='ACTIVE'?'ACTIVE':'DISABLED'});return {success:true,users:listUsers_()};}
function createActivation_(r,s){const code=String(r.code||('MOA-'+Utilities.getUuid().slice(0,8))).toUpperCase(),max=Math.max(1,Number(r.maxUses||1)),expiry=r.expiresAt?new Date(r.expiresAt):'';if(rows_('ACTIVATION_CODES').some(x=>x['ACTIVATION CODE']===code))return {success:false,message:'Code already exists.'};appendObj_('ACTIVATION_CODES',{'CODE ID':Utilities.getUuid(),'ACTIVATION CODE':code,'APP ID':PropertiesService.getScriptProperties().getProperty('APP_ID')||'MOA-DR-ACCOMPLISHMENT','MAX USES':max,USES:0,'EXPIRES AT':expiry,STATUS:'ACTIVE','CREATED AT':new Date(),'CREATED BY':s.username});return {success:true,codes:listActivations_(),createdCode:code};}
function listActivations_(){return rows_('ACTIVATION_CODES').map(x=>({code:x['ACTIVATION CODE'],maxUses:x['MAX USES'],uses:x.USES,expires:dateStr_(x['EXPIRES AT']),status:x.STATUS}));}
function listDevices_(){return rows_('DEVICES').map(x=>({id:x['DEVICE ID'],username:x.USERNAME,name:x['DEVICE NAME'],status:x.STATUS,lastSeen:dateStr_(x['LAST SEEN']),lastSync:dateStr_(x['LAST SYNC'])}));}
function dateStr_(v){if(!v)return '';if(Object.prototype.toString.call(v)==='[object Date]')return Utilities.formatDate(v,CFG.TIMEZONE,'yyyy-MM-dd');const s=String(v);return s.slice(0,10);}
