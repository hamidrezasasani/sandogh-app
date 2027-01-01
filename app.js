// ====================== پیکربندی ======================
const API_URL = 'https://script.google.com/macros/s/AKfycby0J79HRpremTTbwb9JWFOW60UP-kInfNpvDSn_k6HRjT15uKPE4wQ8IJxm32mhIlmO/exec';

// ====================== IndexedDB ======================
const DB_NAME = 'sandoghDB';
const DB_VERSION = 1;
let db = null;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = e => {
      const d = e.target.result;
      if (!d.objectStoreNames.contains('syncQueue')) d.createObjectStore('syncQueue', { keyPath: 'id', autoIncrement: true });
      if (!d.objectStoreNames.contains('cache')) d.createObjectStore('cache', { keyPath: 'key' });
    };
    req.onsuccess = e => { db = e.target.result; resolve(db); };
    req.onerror = e => reject(e.target.error);
  });
}
function idbPut(store, data) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const req = tx.objectStore(store).put(data);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function idbGetAll(store) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function idbDelete(store, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const req = tx.objectStore(store).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

// ====================== فراخوانی API ======================
async function callAPI(action, payload, options = {}) {
  const { retry = true, timeout = 15000 } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, payload }),
      signal: controller.signal
    });
    clearTimeout(timer);
    const text = await res.text();
    return JSON.parse(text);
  } catch (err) {
    clearTimeout(timer);
    if (retry) return callAPI(action, payload, { retry: false, timeout });
    return { success: false, message: 'خطای ارتباط: ' + err.message, offline: true };
  }
}

// ====================== صف همگام‌سازی ======================
async function enqueueSync(action, payload, localId) {
  await idbPut('syncQueue', { action, payload, localId, createdAt: Date.now(), status: 'pending' });
  updateSyncBadge();
  tryBackgroundSync();
}
async function processSyncQueue() {
  if (!navigator.onLine) { updateSyncBadge(); return; }
  const queue = await idbGetAll('syncQueue');
  if (queue.length === 0) { updateSyncBadge(); return; }
  updateSyncBadge('syncing');
  for (const item of queue) {
    const res = await callAPI(item.action, item.payload, { retry: false });
    if (res.success) {
      await idbDelete('syncQueue', item.id);
      await idbPut('cache', { key: 'lastSync_' + item.action, value: { at: Date.now(), result: res } });
    } else if (res.offline) { break; }
    else { console.error('Sync failed:', item, res); await idbDelete('syncQueue', item.id); }
  }
  updateSyncBadge();
  if (typeof refreshCurrentTab === 'function') refreshCurrentTab();
}
function tryBackgroundSync() {
  if ('serviceWorker' in navigator && 'SyncManager' in window) {
    navigator.serviceWorker.ready.then(reg => {
      reg.sync.register('sandogh-sync').catch(() => processSyncQueue());
    });
  } else { processSyncQueue(); }
}
function updateSyncBadge(state) {
  const els = [document.getElementById('syncBadge'), document.getElementById('syncBadgeMember')].filter(Boolean);
  if (els.length === 0) return;
  const set = (text, cls) => els.forEach(el => { el.textContent = text; el.className = 'sync-badge ' + cls; });
  if (state === 'syncing') { set('🔄 در حال همگام‌سازی...', 'syncing'); return; }
  if (!navigator.onLine) { set('📴 آفلاین', 'offline'); return; }
  idbGetAll('syncQueue').then(q => {
    if (q.length > 0) set(`⏳ ${q.length} در انتظار همگام‌سازی`, 'syncing');
    else set('✅ همگام', 'online');
  });
}
window.addEventListener('online', () => { updateSyncBadge(); processSyncQueue(); });
window.addEventListener('offline', () => updateSyncBadge());
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(reg => {
      navigator.serviceWorker.addEventListener('message', e => { if (e.data.type === 'SYNC_NOW') processSyncQueue(); });
    }).catch(err => console.warn('SW registration failed:', err));
  });
}

// ====================== متغیرهای全局ی ======================
let currentUser = null;
let fundsCache = [];
let membersCache = [];
let allocCounter = 0;

// ====================== ورود ======================
async function handleLogin() {
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;
  const btn = document.getElementById('loginBtn');
  const loading = document.getElementById('loginLoading');
  const error = document.getElementById('loginError');
  if (!username || !password) { error.textContent = 'نام کاربری و رمز عبور را وارد کنید'; error.classList.remove('hidden'); return; }
  btn.disabled = true; loading.classList.remove('hidden'); error.classList.add('hidden');
  const res = await callAPI('login', { username, password });
  btn.disabled = false; loading.classList.add('hidden');
  if (res.success) {
    currentUser = res.user;
    localStorage.setItem('sandogh_user', JSON.stringify(currentUser));
    if (currentUser.role === 'Admin') { showPage('adminPage'); loadAdminDashboard(); }
    else { showPage('memberPage'); loadMemberDashboard(); }
  } else {
    error.textContent = res.message || 'ورود ناموفق'; error.classList.remove('hidden');
  }
}
function showPage(pageId) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById(pageId).classList.add('active');
}
function logout() {
  currentUser = null; localStorage.removeItem('sandogh_user');
  document.getElementById('username').value = ''; document.getElementById('password').value = '';
  showPage('loginPage');
}

// ====================== تب‌ها ======================
function showAdminTab(tabId, ev) {
  document.querySelectorAll('#adminPage .tab-content').forEach(t => t.classList.remove('active'));
  document.getElementById(tabId).classList.add('active');
  document.querySelectorAll('#adminPage .tab-btn').forEach(b => b.classList.remove('active'));
  if (ev && ev.target) ev.target.classList.add('active');
  if (tabId === 'tabPending') loadPending();
  if (tabId === 'tabMembers') loadMembers();
  if (tabId === 'tabFunds') loadFundsFull();
  if (tabId === 'tabLoans') loadLoans();
  if (tabId === 'tabAssets') loadAssets();
  if (tabId === 'tabReports') loadConsolidatedReport();
}
function showMemberTab(tabId, ev) {
  document.querySelectorAll('#memberPage .tab-content').forEach(t => t.classList.remove('active'));
  document.getElementById(tabId).classList.add('active');
  document.querySelectorAll('#memberPage .tab-btn-member').forEach(b => b.classList.remove('active'));
  if (ev && ev.target) ev.target.classList.add('active');
  if (tabId === 'mtabPay') initHybridForm();
  if (tabId === 'mtabDebts') loadMemberDebts();
  if (tabId === 'mtabLoans') loadMemberLoans();
}
function refreshCurrentTab() {
  if (!currentUser) return;
  if (currentUser.role === 'Admin') {
    const active = document.querySelector('#adminPage .tab-content.active');
    if (active) showAdminTab(active.id, null);
  } else {
    const active = document.querySelector('#memberPage .tab-content.active');
    if (active) showMemberTab(active.id, null);
  }
}

// ====================== داشبورد مدیر ======================
async function loadAdminDashboard() {
  document.getElementById('adminName').textContent = currentUser.fullName;
  const res = await callAPI('getAdminDashboard', {});
  if (!res.success) return;
  document.getElementById('totalBalance').textContent = Number(res.data.totalBalance).toLocaleString('fa-IR');
  document.getElementById('pendingCount').textContent = res.data.pendingCount;
  const fundsHtml = res.data.funds.map(f => `
    <div class="p-4 flex justify-between items-center">
      <div><p class="font-medium">${f.name}</p><p class="text-sm text-slate-500">${f.description || ''}</p></div>
      <p class="font-bold text-slate-800">${Number(f.balance).toLocaleString('fa-IR')}</p>
    </div>`).join('');
  document.getElementById('fundsList').innerHTML = fundsHtml || '<p class="p-4 text-slate-500">صندوقی تعریف نشده</p>';
}

// ====================== تراکنش‌های در انتظار ======================
async function loadPending() {
  const res = await callAPI('getPendingTransactions', {});
  if (!res.success) return;
  const queue = await idbGetAll('syncQueue');
  const localPending = queue.filter(q => q.action === 'confirmTransaction' || q.action === 'rejectTransaction');
  const localIds = localPending.map(q => q.payload.transId);
  const serverData = res.data.filter(t => !localIds.includes(t.id));
  const html = serverData.map(t => `
    <div class="p-4" id="pending-${t.id}">
      <div class="flex justify-between items-start">
        <div>
          <p class="font-medium">${t.type} - ${Number(t.amount).toLocaleString('fa-IR')} تومان</p>
          <p class="text-sm text-slate-500 mt-1">${t.description || ''}</p>
          <p class="text-xs text-slate-400 mt-1">عضو: ${t.memberId}</p>
        </div>
        <div class="flex gap-2">
          <button onclick="confirmTrans('${t.id}', this)" class="bg-green-600 text-white text-xs px-3 py-1.5 rounded-lg">تأیید</button>
          <button onclick="rejectTrans('${t.id}', this)" class="bg-red-600 text-white text-xs px-3 py-1.5 rounded-lg">رد</button>
        </div>
      </div>
      ${t.receiptUrl ? `<a href="${t.receiptUrl}" target="_blank" class="text-blue-600 text-xs mt-2 inline-block">مشاهده رسید</a>` : ''}
    </div>`).join('');
  document.getElementById('pendingList').innerHTML = html || '<p class="p-4 text-slate-500 text-sm">موردی در انتظار نیست</p>';
}
async function confirmTrans(transId, btn) {
  if (!confirm('آیا از تأیید این تراکنش مطمئن هستید؟')) return;
  if (btn) { btn.disabled = true; btn.textContent = '...'; }
  const payload = { transId, adminId: currentUser.id };
  const row = document.getElementById('pending-' + transId);
  if (row) row.classList.add('pending-sync');
  if (navigator.onLine) {
    const res = await callAPI('confirmTransaction', payload);
    if (res.success) { alert(res.message); loadPending(); loadAdminDashboard(); }
    else { alert(res.message); if (btn) { btn.disabled = false; btn.textContent = 'تأیید'; } if (row) row.classList.remove('pending-sync'); }
  } else {
    await enqueueSync('confirmTransaction', payload, transId);
    alert('⏳ آفلاین - در صف همگام‌سازی قرار گرفت'); loadPending();
  }
}
async function rejectTrans(transId, btn) {
  const reason = prompt('دلیل رد تراکنش را بنویسید:');
  if (reason === null) return;
  if (btn) { btn.disabled = true; btn.textContent = '...'; }
  const payload = { transId, adminId: currentUser.id, reason };
  const row = document.getElementById('pending-' + transId);
  if (row) row.classList.add('pending-sync');
  if (navigator.onLine) {
    const res = await callAPI('rejectTransaction', payload);
    alert(res.message); loadPending();
  } else {
    await enqueueSync('rejectTransaction', payload, transId);
    alert('⏳ آفلاین - در صف همگام‌سازی قرار گرفت'); loadPending();
  }
}

// ====================== اعضا ======================
async function loadMembers() {
  const res = await callAPI('getAllMembers', {});
  if (!res.success) return;
  membersCache = res.data;
  const html = res.data.map(m => `
    <div class="p-4 flex justify-between items-center">
      <div>
        <p class="font-medium">${m.fullName} <span class="text-xs text-slate-400">(${m.username})</span></p>
        <p class="text-xs text-slate-500">${m.role} | سهم ماهانه: ${Number(m.monthlyContribution).toLocaleString('fa-IR')}</p>
      </div>
      <div class="flex gap-2 items-center">
        <span class="text-xs px-2 py-1 rounded ${m.isActive ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}">${m.isActive ? 'فعال' : 'غیرفعال'}</span>
        <button onclick="showEditMember('${m.id}')" class="text-xs bg-amber-100 text-amber-700 px-2 py-1 rounded-lg">ویرایش</button>
        <button onclick="deleteMemberUI('${m.id}')" class="text-xs bg-red-100 text-red-700 px-2 py-1 rounded-lg">حذف</button>
      </div>
    </div>`).join('');
  document.getElementById('membersList').innerHTML = html || '<p class="p-4 text-slate-500">عضوی یافت نشد</p>';
}
async function showMemberForm() {
  document.getElementById('mUsername').disabled = false;
  document.getElementById('mUsername').value = '';
  document.getElementById('mPassword').value = '';
  document.getElementById('mPassword').placeholder = 'رمز عبور';
  document.getElementById('mFullName').value = '';
  document.getElementById('mRole').value = 'Member';
  document.getElementById('mContribution').value = '';
  document.getElementById('mPhone').value = '';
  delete document.getElementById('memberModal').dataset.editId;
  document.querySelector('#memberModal h2').textContent = 'عضو جدید';
  const fRes = await callAPI('getFunds', {});
  if (fRes.success) {
    fundsCache = fRes.data;
    document.getElementById('mMemberships').innerHTML = fRes.data.map(f => `
      <label class="flex items-center gap-2 text-sm">
        <input type="checkbox" class="m-membership" value="${f.id}">
        <span>${f.name}</span>
      </label>`).join('');
  }
  document.getElementById('memberModal').classList.remove('hidden');
}
async function showEditMember(memberId) {
  const m = membersCache.find(x => x.id === memberId);
  if (!m) return;
  document.getElementById('mUsername').value = m.username;
  document.getElementById('mUsername').disabled = true;
  document.getElementById('mPassword').value = '';
  document.getElementById('mPassword').placeholder = 'برای تغییر رمز وارد کنید (اختیاری)';
  document.getElementById('mFullName').value = m.fullName;
  document.getElementById('mRole').value = m.role;
  document.getElementById('mContribution').value = m.monthlyContribution;
  document.getElementById('mPhone').value = m.phone || '';
  document.getElementById('memberModal').dataset.editId = memberId;
  document.querySelector('#memberModal h2').textContent = 'ویرایش عضو';
  const fRes = await callAPI('getFunds', {});
  if (fRes.success) {
    fundsCache = fRes.data;
    const selected = m.memberships || [];
    document.getElementById('mMemberships').innerHTML = fRes.data.map(f => `
      <label class="flex items-center gap-2 text-sm">
        <input type="checkbox" class="m-membership" value="${f.id}" ${selected.includes(f.id) ? 'checked' : ''}>
        <span>${f.name}</span>
      </label>`).join('');
  }
  document.getElementById('memberModal').classList.remove('hidden');
}
function hideMemberForm() { document.getElementById('memberModal').classList.add('hidden'); }
async function createMember() {
  const editId = document.getElementById('memberModal').dataset.editId;
  const memberships = Array.from(document.querySelectorAll('.m-membership:checked')).map(c => c.value);
  const data = {
    username: document.getElementById('mUsername').value.trim(),
    password: document.getElementById('mPassword').value,
    fullName: document.getElementById('mFullName').value.trim(),
    role: document.getElementById('mRole').value,
    monthlyContribution: Number(document.getElementById('mContribution').value) || 0,
    phone: document.getElementById('mPhone').value.trim(),
    memberships: memberships
  };
  if (!data.fullName) { alert('نام کامل الزامی است'); return; }
  if (editId) {
    if (!data.password) delete data.password;
    delete data.username;
    const res = await callAPI('updateMember', { memberId: editId, data });
    alert(res.message);
    if (res.success) { hideMemberForm(); loadMembers(); }
  } else {
    if (!data.username || !data.password) { alert('نام کاربری و رمز الزامی است'); return; }
    const res = await callAPI('createMember', data);
    alert(res.message);
    if (res.success) { hideMemberForm(); loadMembers(); }
  }
}
async function deleteMemberUI(memberId) {
  if (!confirm('آیا از حذف این عضو مطمئن هستید؟')) return;
  const res = await callAPI('deleteMember', { memberId });
  alert(res.message);
  if (res.success) loadMembers();
}
async function registerYearlyDebts() {
  if (!confirm('بدهی سال جاری برای همه اعضا (بر اساس سهم ماهانه × ماه‌های سپری‌شده) ثبت شود؟')) return;
  const res = await callAPI('registerYearlyDebts', {});
  alert(res.message);
  if (res.success) loadConsolidatedReport();
}

// ====================== صندوق‌ها ======================
async function loadFundsFull() {
  const res = await callAPI('getFunds', {});
  if (!res.success) return;
  const html = res.data.map(f => `
    <div class="p-4 flex justify-between items-center">
      <div><p class="font-medium">${f.name}</p><p class="text-sm text-slate-500">${f.description || ''}</p></div>
      <p class="font-bold">${Number(f.balance).toLocaleString('fa-IR')}</p>
    </div>`).join('');
  document.getElementById('fundsFullList').innerHTML = html || '<p class="p-4 text-slate-500">صندوقی تعریف نشده</p>';
}

// ====================== وام‌ها ======================
async function loadLoans() {
  const res = await callAPI('getAllMembers', {});
  if (!res.success) return;
  membersCache = res.data;
  const html = res.data.map(m => `
    <div class="p-4 flex justify-between items-center">
      <div><p class="font-medium">${m.fullName}</p></div>
      <button onclick="viewMemberLoans('${m.id}')" class="text-xs bg-blue-100 text-blue-700 px-3 py-1.5 rounded-lg">وام‌ها</button>
    </div>`).join('');
  document.getElementById('loansList').innerHTML = html || '<p class="p-4 text-slate-500">عضوی یافت نشد</p>';
}
async function viewMemberLoans(memberId) {
  const res = await callAPI('getMemberLoans', { memberId });
  if (!res.success) return;
  const text = res.data.map(l => `${l.id}: مانده ${Number(l.remaining).toLocaleString('fa-IR')}`).join('\n') || 'هیچ وامی ندارد';
  alert('وام‌های عضو:\n' + text);
}
async function showLoanForm() {
  document.getElementById('loanModal').classList.remove('hidden');
  const mRes = await callAPI('getAllMembers', {});
  if (mRes.success) { membersCache = mRes.data; document.getElementById('lMember').innerHTML = mRes.data.map(m => `<option value="${m.id}">${m.fullName}</option>`).join(''); }
  const fRes = await callAPI('getFunds', {});
  if (fRes.success) { fundsCache = fRes.data; document.getElementById('lFund').innerHTML = fRes.data.map(f => `<option value="${f.id}">${f.name}</option>`).join(''); }
}
function hideLoanForm() { document.getElementById('loanModal').classList.add('hidden'); }
async function issueLoan() {
  const data = {
    memberId: document.getElementById('lMember').value,
    fundId: document.getElementById('lFund').value,
    principal: Number(document.getElementById('lPrincipal').value),
    interestRate: Number(document.getElementById('lRate').value) || 0,
    installmentsCount: Number(document.getElementById('lCount').value) || 1,
    startDate: document.getElementById('lStart').value || null
  };
  if (!data.principal || data.principal <= 0) { alert('مبلغ اصل وام را وارد کنید'); return; }
  const res = await callAPI('issueLoan', data);
  alert(res.message);
  if (res.success) { hideLoanForm(); loadLoans(); }
}

// ====================== دارایی‌ها ======================
async function loadAssets() {
  const res = await callAPI('getAssets', {});
  if (!res.success) return;
  const html = res.data.map(a => `
    <div class="p-4">
      <div class="flex justify-between">
        <div>
          <p class="font-medium">${a.itemName}</p>
          <p class="text-xs text-slate-500">هزینه: ${Number(a.totalCost).toLocaleString('fa-IR')} | نوع: ${a.treatment === 'Group_Expense' ? 'هزینه گروه' : 'بدهی عضو'} | استهلاک: ${a.depreciationMonths} ماه</p>
        </div>
        <div class="text-left"><p class="font-bold">${Number(a.remainingValue).toLocaleString('fa-IR')}</p><p class="text-xs text-slate-500">ارزش باقیمانده</p></div>
      </div>
    </div>`).join('');
  document.getElementById('assetsList').innerHTML = html || '<p class="p-4 text-slate-500">دارایی ثبت نشده</p>';
}
async function showAssetForm() {
  document.getElementById('assetModal').classList.remove('hidden');
  const mRes = await callAPI('getAllMembers', {});
  if (mRes.success) { membersCache = mRes.data; document.getElementById('aBuyer').innerHTML = mRes.data.map(m => `<option value="${m.id}">${m.fullName}</option>`).join(''); }
  const fRes = await callAPI('getFunds', {});
  if (fRes.success) { fundsCache = fRes.data; document.getElementById('aFund').innerHTML = fRes.data.map(f => `<option value="${f.id}">${f.name}</option>`).join(''); }
}
function hideAssetForm() { document.getElementById('assetModal').classList.add('hidden'); }
async function addAsset() {
  const data = {
    itemName: document.getElementById('aName').value.trim(),
    totalCost: Number(document.getElementById('aCost').value),
    buyerId: document.getElementById('aBuyer').value,
    fundId: document.getElementById('aFund').value,
    treatment: document.getElementById('aTreatment').value,
    depreciationMonths: Number(document.getElementById('aMonths').value) || 0
  };
  if (!data.itemName || !data.totalCost) { alert('نام کالا و هزینه الزامی است'); return; }
  const res = await callAPI('addAsset', data);
  alert(res.message);
  if (res.success) { hideAssetForm(); loadAssets(); }
}
async function runDepreciation() {
  const res = await callAPI('calculateDepreciation', {});
  alert(res.message); loadAssets();
}

// ====================== گزارش جامع ======================
async function loadConsolidatedReport() {
  const res = await callAPI('getConsolidatedReport', {});
  if (!res.success) return;
  const d = res.data;
  document.getElementById('reportSummary').innerHTML = `
    <div class="bg-white rounded-xl p-4 shadow-sm"><p class="text-slate-500 text-sm">مانده کل صندوق‌ها</p><p class="text-xl font-bold mt-1">${Number(d.totalBalance).toLocaleString('fa-IR')}</p></div>
    <div class="bg-white rounded-xl p-4 shadow-sm"><p class="text-slate-500 text-sm">جمع بدهی‌های اعضا</p><p class="text-xl font-bold text-red-600 mt-1">${Number(d.totalDebts).toLocaleString('fa-IR')}</p></div>
    <div class="bg-white rounded-xl p-4 shadow-sm"><p class="text-slate-500 text-sm">مانده وام‌ها</p><p class="text-xl font-bold text-amber-600 mt-1">${Number(d.totalLoansRemaining).toLocaleString('fa-IR')}</p></div>
    <div class="bg-white rounded-xl p-4 shadow-sm"><p class="text-slate-500 text-sm">ارزش دارایی‌ها</p><p class="text-xl font-bold text-emerald-600 mt-1">${Number(d.totalAssetValue).toLocaleString('fa-IR')}</p></div>`;
  const mRes = await callAPI('getAllMembers', {});
  if (mRes.success) {
    document.getElementById('drillMember').innerHTML = '<option value="">انتخاب عضو...</option>' + mRes.data.map(m => `<option value="${m.id}">${m.fullName}</option>`).join('');
  }
}
async function loadDrillDown() {
  const memberId = document.getElementById('drillMember').value;
  if (!memberId) { alert('عضو را انتخاب کنید'); return; }
  const res = await callAPI('getMemberDrillDown', { memberId });
  if (!res.success) return;
  const d = res.data;
  let html = `<div class="space-y-3"><p class="font-bold">${d.member.fullName}</p>`;
  html += `<div><p class="text-sm font-medium text-slate-700 mb-1">تراکنش‌ها (${d.transactions.length})</p>`;
  html += d.transactions.map(t => `<div class="text-xs border-b py-1 flex justify-between"><span>${t.type} - ${Number(t.amount).toLocaleString('fa-IR')}</span><span class="${t.status === 'Confirmed' ? 'text-green-600' : t.status === 'Pending' ? 'text-amber-600' : 'text-red-600'}">${t.status}</span></div>`).join('') || '<p class="text-xs text-slate-400">ندارد</p>';
  html += `</div><div><p class="text-sm font-medium text-slate-700 mb-1">بدهی‌ها (${d.debts.length})</p>`;
  html += d.debts.map(x => `<div class="text-xs border-b py-1 flex justify-between"><span>${x.description}</span><span>${Number(x.amount).toLocaleString('fa-IR')}</span></div>`).join('') || '<p class="text-xs text-slate-400">ندارد</p>';
  html += `</div><div><p class="text-sm font-medium text-slate-700 mb-1">وام‌ها (${d.loans.length})</p>`;
  html += d.loans.map(l => `<div class="text-xs border-b py-1"><div class="flex justify-between"><span>وام ${l.id}</span><span>مانده: ${Number(l.remaining).toLocaleString('fa-IR')}</span></div><div class="text-slate-400">اقساط: ${l.installments.map(i => `${i.number}:${i.status}`).join(', ')}</div></div>`).join('') || '<p class="text-xs text-slate-400">ندارد</p>';
  html += `</div></div>`;
  document.getElementById('drillDownResult').innerHTML = html;
}

// ====================== داشبورد عضو ======================
async function loadMemberDashboard() {
  document.getElementById('memberName').textContent = currentUser.fullName;
  const res = await callAPI('getMemberDashboard', { memberId: currentUser.id });
  if (!res.success) return;
  const d = res.data;
  document.getElementById('memberTotalPaid').textContent = Number(d.totalPaid).toLocaleString('fa-IR');
  document.getElementById('memberPending').textContent = d.pendingCount;
  const statusText = document.getElementById('monthStatusText');
  const statusDetail = document.getElementById('monthStatusDetail');
  if (d.monthStatus === 'Paid') {
    statusText.textContent = '✅ پرداخت شده';
    statusText.className = 'text-lg font-bold mt-1 text-green-600';
  } else {
    statusText.textContent = '❌ پرداخت نشده';
    statusText.className = 'text-lg font-bold mt-1 text-red-600';
  }
  statusDetail.textContent = `پرداخت این ماه: ${Number(d.paidThisMonth).toLocaleString('fa-IR')} از ${Number(d.requiredThisMonth).toLocaleString('fa-IR')} تومان`;
  const html = d.recentTransactions.map(t => `
    <div class="p-4 flex justify-between items-center">
      <div><p class="font-medium">${t.type}</p><p class="text-xs text-slate-500">${new Date(t.date).toLocaleDateString('fa-IR')}</p></div>
      <div class="text-left"><p class="font-bold">${Number(t.amount).toLocaleString('fa-IR')}</p><p class="text-xs ${t.status === 'Confirmed' ? 'text-green-600' : t.status === 'Pending' ? 'text-amber-600' : 'text-red-600'}">${t.status === 'Confirmed' ? 'تأیید شده' : t.status === 'Pending' ? 'در انتظار' : 'رد شده'}</p></div>
    </div>`).join('');
  document.getElementById('memberTransactions').innerHTML = html || '<p class="p-4 text-slate-500 text-sm">هنوز تراکنشی ثبت نشده</p>';
}

// ====================== پرداخت ترکیبی ======================
async function initHybridForm() {
  document.getElementById('allocationsList').innerHTML = '';
  allocCounter = 0;
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('hyDate').value = today;
  const res = await callAPI('getFundsForMember', { memberId: currentUser.id });
  if (res.success) fundsCache = res.data;
  addAllocationRow();
  updateHybridTotal();
}
function addAllocationRow() {
  allocCounter++;
  const id = 'alloc_' + allocCounter;
  const div = document.createElement('div');
  div.id = id;
  div.className = 'border rounded-lg p-3 space-y-2 bg-slate-50';
  const fundOptions = fundsCache.map(f => `<option value="${f.id}">${f.name}</option>`).join('');
  div.innerHTML = `
    <div class="flex justify-between items-center">
      <span class="text-xs font-medium text-slate-600">تخصیص ${allocCounter}</span>
      <button onclick="removeAllocation('${id}')" class="text-red-600 text-xs">حذف</button>
    </div>
    <select class="alloc-fund w-full border rounded-lg px-2 py-1.5 text-sm">${fundOptions}</select>
    <select class="alloc-type w-full border rounded-lg px-2 py-1.5 text-sm">
      <option value="Contribution">سهم ماهانه</option>
      <option value="Extra">مبلغ اضافی</option>
      <option value="Debt_Settlement">تسویه بدهی</option>
      <option value="Loan_Repayment">بازپرداخت وام</option>
    </select>
    <input type="number" class="alloc-amount w-full border rounded-lg px-2 py-1.5 text-sm" placeholder="مبلغ" oninput="updateHybridTotal()">
    <input type="text" class="alloc-desc w-full border rounded-lg px-2 py-1.5 text-sm" placeholder="توضیح (اختیاری)">
  `;
  document.getElementById('allocationsList').appendChild(div);
}
function removeAllocation(id) {
  const el = document.getElementById(id);
  if (el) el.remove();
  updateHybridTotal();
}
function updateHybridTotal() {
  let total = 0;
  document.querySelectorAll('.alloc-amount').forEach(i => total += Number(i.value) || 0);
  document.getElementById('hyTotal').textContent = total.toLocaleString('fa-IR');
}
async function submitHybrid() {
  const totalAmount = Number(document.getElementById('hyTotalAmount').value) || 0;
  const date = document.getElementById('hyDate').value;
  const description = document.getElementById('hyDesc').value;
  const rows = document.querySelectorAll('#allocationsList > div');
  const allocations = [];
  let sum = 0;
  rows.forEach(r => {
    const fundId = r.querySelector('.alloc-fund').value;
    const type = r.querySelector('.alloc-type').value;
    const amount = Number(r.querySelector('.alloc-amount').value) || 0;
    const desc = r.querySelector('.alloc-desc').value;
    if (amount > 0) { allocations.push({ fundId, type, amount, description: desc }); sum += amount; }
  });
  if (allocations.length === 0) { alert('حداقل یک تخصیص با مبلغ معتبر وارد کنید'); return; }
  if (Math.abs(sum - totalAmount) > 1) { alert('جمع تخصیص‌ها (' + sum.toLocaleString('fa-IR') + ') با مبلغ کل (' + totalAmount.toLocaleString('fa-IR') + ') مطابقت ندارد'); return; }
  const btn = document.getElementById('hySubmitBtn');
  const loading = document.getElementById('hyLoading');
  const msg = document.getElementById('hyMessage');
  btn.disabled = true; loading.classList.remove('hidden');
  const fileInput = document.getElementById('hyReceipt');
  let receiptUrl = '';
  if (fileInput.files.length > 0) {
    const file = fileInput.files[0];
    const reader = new FileReader();
    const base64 = await new Promise(resolve => { reader.onload = e => resolve(e.target.result); reader.readAsDataURL(file); });
    const uploadRes = await callAPI('uploadReceipt', { base64, fileName: file.name, memberId: currentUser.id });
    if (!uploadRes.success) {
      btn.disabled = false; loading.classList.add('hidden');
      msg.textContent = uploadRes.message; msg.classList.remove('hidden'); msg.classList.add('text-red-600');
      return;
    }
    receiptUrl = uploadRes.url;
  }
  await sendHybrid(date, description, allocations, totalAmount, receiptUrl);
}
async function sendHybrid(date, description, allocations, totalAmount, receiptUrl) {
  const btn = document.getElementById('hySubmitBtn');
  const loading = document.getElementById('hyLoading');
  const msg = document.getElementById('hyMessage');
  const payload = { memberId: currentUser.id, date, description, allocations, totalAmount, receiptUrl };
  if (navigator.onLine) {
    const res = await callAPI('submitHybridPayment', payload);
    btn.disabled = false; loading.classList.add('hidden');
    msg.textContent = res.message; msg.classList.remove('hidden');
    msg.classList.toggle('text-green-600', res.success);
    msg.classList.toggle('text-red-600', !res.success);
    if (res.success) setTimeout(() => { initHybridForm(); document.getElementById('hyDesc').value = ''; document.getElementById('hyReceipt').value = ''; document.getElementById('hyTotalAmount').value = ''; loadMemberDashboard(); }, 1200);
  } else {
    await enqueueSync('submitHybridPayment', payload, Date.now());
    btn.disabled = false; loading.classList.add('hidden');
    msg.textContent = '⏳ آفلاین - در صف همگام‌سازی قرار گرفت'; msg.classList.remove('hidden'); msg.classList.add('text-amber-600');
    setTimeout(() => { initHybridForm(); document.getElementById('hyDesc').value = ''; document.getElementById('hyReceipt').value = ''; document.getElementById('hyTotalAmount').value = ''; }, 1500);
  }
}

// ====================== بدهی‌های عضو ======================
async function loadMemberDebts() {
  const res = await callAPI('getMemberDebts', { memberId: currentUser.id });
  if (!res.success) return;
  const html = res.data.map(d => `
    <div class="p-4 flex justify-between items-center">
      <div><p class="font-medium">${d.description || 'بدهی'}</p><p class="text-xs text-slate-500">${new Date(d.createdAt).toLocaleDateString('fa-IR')}</p></div>
      <p class="font-bold text-red-600">${Number(d.amount).toLocaleString('fa-IR')}</p>
    </div>`).join('');
  document.getElementById('memberDebtsList').innerHTML = html || '<p class="p-4 text-slate-500 text-sm">بدهی فعالی ندارید</p>';
}

// ====================== وام‌های عضو ======================
async function loadMemberLoans() {
  const res = await callAPI('getMemberLoans', { memberId: currentUser.id });
  if (!res.success) return;
  const html = res.data.map(l => `
    <div class="p-4">
      <div class="flex justify-between">
        <div><p class="font-medium">وام ${l.id}</p><p class="text-xs text-slate-500">اصل: ${Number(l.principal).toLocaleString('fa-IR')} | سود: ${l.interestRate}%</p></div>
        <div class="text-left"><p class="font-bold">${Number(l.remaining).toLocaleString('fa-IR')}</p><p class="text-xs text-slate-500">مانده</p></div>
      </div>
    </div>`).join('');
  document.getElementById('memberLoansList').innerHTML = html || '<p class="p-4 text-slate-500 text-sm">وام فعالی ندارید</p>';
}

// ====================== بارگذاری اولیه ======================
window.onload = async function() {
  await openDB();
  updateSyncBadge();
  const saved = localStorage.getItem('sandogh_user');
  if (saved) {
    currentUser = JSON.parse(saved);
    if (currentUser.role === 'Admin') { showPage('adminPage'); loadAdminDashboard(); }
    else { showPage('memberPage'); loadMemberDashboard(); }
  }
  if (navigator.onLine) processSyncQueue();
};