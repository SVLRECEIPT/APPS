/* ================================================================
   SVL RECEIPT ARCHIVES — JAVASCRIPT
   100% client-side. No cloud. No AI costs.
   OCR: Tesseract.js (free, local, browser-native)
   Storage: localStorage only
   Compatible with CodePen and any static host.
================================================================ */

'use strict';

/* ================================================================
   CONSTANTS
================================================================ */
const CATEGORIES = [
  'Materials',
  'Rental / Miscellaneous',
  'Overhead',
  'Overhead / Admin',
  'Fuel',
  'Tools / Equipment',
  'Subcontractor',
  'Review Required',
];

const STATUS_CONFIG = {
  pending:   { label: 'Needs Review',    color: '#b9822e', bg: '#fff8ee' },
  approved:  { label: 'Approved',        color: '#1d6b4f', bg: '#edf7f2' },
  question:  { label: 'Waiting on Crew', color: '#316d96', bg: '#eef5fb' },
  mystery:   { label: 'Mystery Pile',    color: '#7c5cbf', bg: '#f3eeff' },
  rejected:  { label: 'Rejected',        color: '#a9463d', bg: '#fff0ef' },
  cancelled: { label: 'Cancelled',       color: '#65717a', bg: '#f3f5f7' },
};

const CATEGORY_COLORS = {
  'Materials':             '#1d6b4f',
  'Rental / Miscellaneous':'#316d96',
  'Overhead':              '#65717a',
  'Overhead / Admin':      '#65717a',
  'Fuel':                  '#b9822e',
  'Tools / Equipment':     '#7c5cbf',
  'Subcontractor':         '#a9463d',
  'Review Required':       '#b9822e',
};

const SUGGESTED_ACTIONS = {
  'Materials':              'Route to job cost ledger.',
  'Fuel':                   'Log under vehicle / equipment expenses.',
  'Rental / Miscellaneous': 'Verify rental period and return date with crew.',
  'Subcontractor':          'Confirm invoice amount matches signed contract.',
  'Tools / Equipment':      'Cross-check with equipment inventory register.',
  'Overhead':               'Allocate proportionally across active jobs.',
  'Overhead / Admin':       'Review for potential tax deductibility.',
  'Review Required':        'Hold in queue — requires accountant review.',
};

const MONTH_NAMES = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
];

// localStorage keys
const KEYS = {
  receipts: 'svl_receipts_v6',
  users:    'svl_users_v4',
  jobs:     'svl_jobs_v4',
  settings: 'svl_settings_v4',
  schedule: 'svl_schedule_v3',
  session:  'svl_session_v4',
  claudeKey: 'svl_claude_api_key_v1',
};

/* ================================================================
   APPLICATION STATE
================================================================ */
let currentUser   = null;
let receipts      = [];
let users         = [];
let JOBS          = [];
let schedule      = [];   // [{ date: 'YYYY-MM-DD', job: 'JobName' }]
let settings      = {};
let lineItems     = [];   // manual line items on submit form
let selectedJob   = null;
let selectedReceiptId = null;
let cameraStream  = null;
let torchActive   = false;
let photoDataUrl  = null;
let ocrRunning    = false; // guard against OCR loops
let isProcessing  = false; // anti-loop: true while any async OCR/API call is running
let claudeApiKey  = '';    // loaded from localStorage on boot

// Filter states
let queueFilter   = 'all';
let queueSearch   = '';
let myFilter      = 'all';
let mySearch      = '';
let approvedSearch = '';

// Schedule pagination
let schedYear  = new Date().getFullYear();
let schedMonth = new Date().getMonth();

/* ================================================================
   UTILITY HELPERS
================================================================ */
const el  = id  => document.getElementById(id);
const qs  = sel => document.querySelector(sel);
const qsa = sel => Array.from(document.querySelectorAll(sel));

function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function todayISO() {
  return new Date().toISOString().split('T')[0];
}

function nowString() {
  return new Date().toLocaleString('en-US', {
    month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit',
  });
}

function formatMoney(v) {
  if (v === null || v === undefined || v === '') return '\u2014';
  return '$' + Number(v).toFixed(2);
}

function formatDate(d) {
  if (!d) return '\u2014';
  try {
    return new Date(d + 'T12:00:00').toLocaleDateString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric',
    });
  } catch {
    return d;
  }
}

function escapeHTML(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ================================================================
   TOAST NOTIFICATIONS
================================================================ */
function toast(message, type = 'info', duration = 3200) {
  const container = el('toast-container');
  const div = document.createElement('div');
  const typeClass = {
    success: 'toast-success',
    error:   'toast-error',
    info:    'toast-info',
    warning: 'toast-warning',
  }[type] || 'toast-info';
  div.className = 'toast ' + typeClass;
  div.textContent = message;
  container.appendChild(div);
  setTimeout(() => {
    div.style.opacity = '0';
    div.style.transform = 'translateY(8px)';
    div.style.transition = 'all 0.25s';
    setTimeout(() => div.remove(), 260);
  }, duration);
}

/* ================================================================
   LOADING OVERLAY
================================================================ */
function showLoading(text = 'Processing...') {
  el('loading-label').textContent = text;
  el('loading-overlay').classList.add('active');
}
function hideLoading() {
  el('loading-overlay').classList.remove('active');
}

/* ================================================================
   BROWSER NOTIFICATIONS
================================================================ */
function sendPushNotification(title, body) {
  if (Notification.permission === 'granted') {
    try {
      new Notification(title, {
        body,
        icon: 'https://media.base44.com/images/public/6a3e87d32ac1d9e061783c66/8178ded63_image.png',
      });
    } catch (e) { /* silently ignore if blocked */ }
  }
}

/* ================================================================
   LOCAL STORAGE HELPERS
================================================================ */
const storage = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem(key);
      return v !== null ? JSON.parse(v) : fallback;
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full */ }
  },
  del(key) {
    try { localStorage.removeItem(key); } catch {}
  },
};

function saveReceipts() { storage.set(KEYS.receipts, receipts); }
function saveUsers()    { storage.set(KEYS.users,    users);    }
function saveSettings() { storage.set(KEYS.settings, settings); }
function saveSchedule() { storage.set(KEYS.schedule, schedule); }
function saveJobs()     { storage.set(KEYS.jobs,     JOBS);     }

/* ================================================================
   DEFAULT DATA
================================================================ */
function buildDefaultUsers() {
  return [
    { id: 'u1', name: 'Owner',    username: 'owner',    password: 'svlowner', role: 'owner'      },
    { id: 'u2', name: 'Marcy',    username: 'marcy',    password: 'svl2024',  role: 'accountant' },
    { id: 'u3', name: 'TJ',       username: 'tj',       password: 'crew123',  role: 'worker'     },
    { id: 'u4', name: 'Sammy',    username: 'sammy',    password: 'crew123',  role: 'worker'     },
    { id: 'u5', name: 'Gretchen', username: 'gretchen', password: 'crew123',  role: 'worker'     },
    { id: 'u6', name: 'Mike',     username: 'mike',     password: 'crew123',  role: 'worker'     },
  ];
}

function buildDefaultReceipts() {
  return [
    {
      id: genId(), sub: 'TJ', vendor: "Lowe's", date: '2026-06-23',
      total: 184.22, tax: 16.10, job: 'Beeman', category: 'Materials',
      confidence: 88, notes: 'Mulch, paver sand, work gloves.',
      status: 'pending', createdAt: 'Jun 23, 9:11 AM',
      approvedBy: '', approvedAt: '', editedBy: '', editedAt: '',
      cancelledBy: '', cancelledAt: '', dupFlag: false, photo: '',
      desc: 'Hardware purchase for Beeman landscaping site.',
      items: [
        { name: 'Mulch 2cu ft', qty: 4, price: 35.96 },
        { name: 'Paver Sand 50lb', qty: 2, price: 18.98 },
        { name: 'Work Gloves', qty: 2, price: 22.00 },
        { name: 'Miscellaneous', qty: 1, price: 107.28 },
      ],
      events: ['Submitted by TJ \u2014 Jun 23, 9:11 AM'],
    },
    {
      id: genId(), sub: 'Sammy', vendor: 'Sunbelt Rentals', date: '2026-06-22',
      total: 62.10, tax: 0, job: 'Sopko', category: 'Rental / Miscellaneous',
      confidence: 62, notes: 'Paper receipt from truck.',
      status: 'question', createdAt: 'Jun 22, 4:38 PM',
      approvedBy: '', approvedAt: '', editedBy: '', editedAt: '',
      cancelledBy: '', cancelledAt: '', dupFlag: false, photo: '',
      desc: 'Equipment rental for Sopko site.',
      items: [{ name: 'Equipment Rental', qty: 1, price: 62.10 }],
      events: [
        'Submitted by Sammy \u2014 Jun 22, 4:38 PM',
        'Flagged \u2014 Waiting on Crew',
      ],
    },
    {
      id: genId(), sub: 'Gretchen', vendor: 'Home Depot', date: '2026-06-21',
      total: 312.40, tax: 27.85, job: 'OFC', category: 'Materials',
      confidence: 90, notes: 'Concrete, rebar, fasteners.',
      status: 'approved', createdAt: 'Jun 21, 2:05 PM',
      approvedBy: 'Marcy', approvedAt: 'Jun 21, 4:30 PM',
      editedBy: '', editedAt: '', cancelledBy: '', cancelledAt: '',
      dupFlag: false, photo: '',
      desc: 'Building materials for OFC construction site.',
      items: [
        { name: 'Concrete 60lb', qty: 8, price: 64.00 },
        { name: 'Rebar 10ft',    qty: 6, price: 48.00 },
        { name: 'Fasteners',     qty: 1, price: 89.40 },
        { name: 'Adhesive',      qty: 2, price: 32.00 },
        { name: 'Miscellaneous', qty: 1, price: 79.00 },
      ],
      events: [
        'Submitted by Gretchen \u2014 Jun 21, 2:05 PM',
        'Approved by Marcy \u2014 Jun 21, 4:30 PM',
      ],
    },
    {
      id: genId(), sub: 'Mike', vendor: 'Menards', date: '2026-06-20',
      total: 74.36, tax: 5.20, job: 'Karolyi', category: 'Materials',
      confidence: 80, notes: 'Landscape adhesive.',
      status: 'pending', createdAt: 'Jun 20, 11:22 AM',
      approvedBy: '', approvedAt: '', editedBy: '', editedAt: '',
      cancelledBy: '', cancelledAt: '', dupFlag: false, photo: '',
      desc: 'Landscaping supplies for Karolyi site.',
      items: [
        { name: 'Landscape Adhesive', qty: 2, price: 29.98 },
        { name: 'Shop Supplies',      qty: 1, price: 44.38 },
      ],
      events: ['Submitted by Mike \u2014 Jun 20, 11:22 AM'],
    },
  ];
}

/* ================================================================
   INITIALISE APPLICATION DATA
================================================================ */
function loadAllData() {
  users      = storage.get(KEYS.users,    buildDefaultUsers());
  receipts   = storage.get(KEYS.receipts, buildDefaultReceipts());
  JOBS       = storage.get(KEYS.jobs,     ['Beeman','Sopko','Dunn','Karolyi','Johnson','Pacheco','OFC','Not sure']);
  schedule   = storage.get(KEYS.schedule, []);
  settings   = storage.get(KEYS.settings, { autoOCR: true, useClaude: false });
  claudeApiKey = storage.get(KEYS.claudeKey, '') || '';
}

/* ================================================================
   AUTHENTICATION
================================================================ */
function handleLogin(event) {
  event.preventDefault();

  const username = el('login-username').value.toLowerCase().trim();
  const password = el('login-password').value;
  const errEl    = el('login-error');

  const user = users.find(u => u.username === username && u.password === password);

  if (!user) {
    errEl.textContent = 'Username or password is incorrect.';
    errEl.style.display = 'block';
    return;
  }

  errEl.style.display = 'none';

  const sessionData = { uid: user.id, username: user.username, password: user.password };
  if (el('remember-me').checked) {
    storage.set(KEYS.session, sessionData);
  } else {
    try { sessionStorage.setItem(KEYS.session, JSON.stringify(sessionData)); } catch {}
  }

  startApplication(user);
}

function handleLogout() {
  storage.del(KEYS.session);
  try { sessionStorage.removeItem(KEYS.session); } catch {}
  currentUser = null;
  stopCamera();
  el('screen-login').classList.remove('active');
  el('screen-app').classList.remove('active');
  el('screen-login').classList.add('active');
}

function tryAutoLogin() {
  let sessionData = storage.get(KEYS.session);
  if (!sessionData) {
    try { sessionData = JSON.parse(sessionStorage.getItem(KEYS.session)); } catch {}
  }
  if (!sessionData) return false;

  const user = users.find(
    u => u.id === sessionData.uid &&
         u.username === sessionData.username &&
         u.password === sessionData.password
  );
  if (user) { startApplication(user); return true; }
  return false;
}

function togglePasswordVisibility() {
  const input  = el('login-password');
  const button = el('pw-toggle');
  if (input.type === 'password') {
    input.type = 'text';
    button.textContent = 'Hide';
  } else {
    input.type = 'password';
    button.textContent = 'Show';
  }
}

/* ================================================================
   APPLICATION STARTUP
================================================================ */
function isAdmin() { return currentUser && (currentUser.role === 'accountant' || currentUser.role === 'owner'); }
function isOwner() { return currentUser && currentUser.role === 'owner'; }

function startApplication(user) {
  currentUser = user;

  el('screen-login').classList.remove('active');
  el('screen-app').classList.add('active');

  el('header-role-badge').textContent =
    user.role === 'owner'      ? 'Owner'      :
    user.role === 'accountant' ? 'Accountant' : 'Worker';

  el('header-username').textContent = user.name;

  buildTabNavigation();
  updatePendingBadge();
  switchTab(isAdmin() ? 'dashboard' : 'submit');
}

/* ================================================================
   TAB NAVIGATION
================================================================ */
function buildTabNavigation() {
  const nav  = el('tab-nav');
  nav.innerHTML = '';

  const adminTabs = [
    { id: 'dashboard',  label: 'Dashboard'     },
    { id: 'queue',      label: 'Review Queue'  },
    { id: 'approved',   label: 'Approved'      },
    { id: 'schedule',   label: 'Schedule'      },
    { id: 'submit',     label: 'Submit'        },
    { id: 'settings',   label: 'Settings'      },
  ];

  const workerTabs = [
    { id: 'submit',       label: 'Submit Receipt' },
    { id: 'my-receipts',  label: 'My Receipts'    },
    { id: 'schedule',     label: 'Schedule'       },
  ];

  const tabs = isAdmin() ? adminTabs : workerTabs;

  tabs.forEach(tab => {
    const btn = document.createElement('button');
    btn.className    = 'tab-btn';
    btn.dataset.tab  = tab.id;
    btn.onclick      = () => switchTab(tab.id);

    if (tab.id === 'queue') {
      btn.innerHTML = `${escapeHTML(tab.label)}<span class="tab-count-badge" id="queue-count-badge">0</span>`;
    } else {
      btn.textContent = tab.label;
    }
    nav.appendChild(btn);
  });

  updatePendingBadge();
}

function switchTab(tabId) {
  qsa('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
  qsa('.page').forEach(p => p.classList.remove('active'));

  const page = el('page-' + tabId.replace(/-/g, '-'));
  if (page) page.classList.add('active');

  // Render page content
  if (tabId === 'dashboard')   renderDashboard();
  if (tabId === 'queue')       renderQueue();
  if (tabId === 'approved')    renderApproved();
  if (tabId === 'my-receipts') renderMyReceipts();
  if (tabId === 'submit')      renderSubmitPage();
  if (tabId === 'schedule')    renderSchedule();
  if (tabId === 'settings')    renderSettings();
}

function updatePendingBadge() {
  const count    = receipts.filter(r => r.status === 'pending').length;
  const indicator = el('pending-indicator');
  const queueBadge = el('queue-count-badge');

  if (count > 0) {
    indicator.textContent = count + ' pending';
    indicator.classList.add('active');
  } else {
    indicator.classList.remove('active');
  }

  if (queueBadge) queueBadge.textContent = count;
}

/* ================================================================
   DASHBOARD
================================================================ */
function renderDashboard() {
  const approved = receipts.filter(r => r.status === 'approved');
  const pending  = receipts.filter(r => r.status === 'pending');
  const totalAmt = approved.reduce((sum, r) => sum + (+r.total || 0), 0);
  const totalTax = approved.reduce((sum, r) => sum + (+r.tax   || 0), 0);
  const sevenDaysAgo = Date.now() - 7 * 86400000;
  const weekAmt  = receipts
    .filter(r => { try { return +new Date(r.date + 'T12:00') > sevenDaysAgo; } catch { return false; } })
    .reduce((sum, r) => sum + (+r.total || 0), 0);

  // Stat tiles
  el('stats-grid').innerHTML = `
    <div class="stat-tile green">
      <div class="stat-label">Total Approved</div>
      <div class="stat-value">${formatMoney(totalAmt)}</div>
      <div class="stat-sub">${approved.length} receipt${approved.length !== 1 ? 's' : ''}</div>
    </div>
    <div class="stat-tile gold">
      <div class="stat-label">Pending Review</div>
      <div class="stat-value">${pending.length}</div>
      <div class="stat-sub">Needs attention</div>
    </div>
    <div class="stat-tile blue">
      <div class="stat-label">All Receipts</div>
      <div class="stat-value">${receipts.length}</div>
      <div class="stat-sub">Total submitted</div>
    </div>
    <div class="stat-tile red">
      <div class="stat-label">This Week</div>
      <div class="stat-value">${formatMoney(weekAmt)}</div>
      <div class="stat-sub">Last 7 days</div>
    </div>
    <div class="stat-tile purple">
      <div class="stat-label">Total Tax</div>
      <div class="stat-value">${formatMoney(totalTax)}</div>
      <div class="stat-sub">Approved only</div>
    </div>
  `;

  // Expenses by job (bar chart)
  const byJob = {};
  approved.forEach(r => { byJob[r.job] = (byJob[r.job] || 0) + (+r.total || 0); });
  const jobMax = Math.max(...Object.values(byJob), 1);
  el('chart-by-job').innerHTML = Object.entries(byJob)
    .sort((a, b) => b[1] - a[1])
    .map(([job, amt]) => `
      <div class="bar-row">
        <div class="bar-label">${escapeHTML(job)}</div>
        <div class="bar-track">
          <div class="bar-fill" style="width:${(amt / jobMax * 100).toFixed(1)}%;background:#1d6b4f;"></div>
        </div>
        <div class="bar-value">${formatMoney(amt)}</div>
      </div>
    `).join('') || '<p class="no-data">No approved data yet.</p>';

  // Expenses by category (bar chart)
  const byCat = {};
  approved.forEach(r => { byCat[r.category] = (byCat[r.category] || 0) + (+r.total || 0); });
  const catMax = Math.max(...Object.values(byCat), 1);
  el('chart-by-category').innerHTML = Object.entries(byCat)
    .sort((a, b) => b[1] - a[1])
    .map(([cat, amt]) => `
      <div class="bar-row">
        <div class="bar-label">${escapeHTML(cat)}</div>
        <div class="bar-track">
          <div class="bar-fill" style="width:${(amt / catMax * 100).toFixed(1)}%;background:${CATEGORY_COLORS[cat] || '#253038'};"></div>
        </div>
        <div class="bar-value">${formatMoney(amt)}</div>
      </div>
    `).join('') || '<p class="no-data">No data.</p>';

  // Tax by job — NUMBERS ONLY, no bar
  const byJobTax = {};
  approved.forEach(r => { byJobTax[r.job] = (byJobTax[r.job] || 0) + (+r.tax || 0); });
  const taxEntries = Object.entries(byJobTax).sort((a, b) => b[1] - a[1]);
  el('chart-tax-by-job').innerHTML = taxEntries.length
    ? `
      <div style="margin-bottom:12px;display:flex;gap:20px;flex-wrap:wrap;">
        <div>
          <div class="stat-label">Total Tax Paid</div>
          <div style="font-size:20px;font-weight:700;color:var(--ink);">${formatMoney(totalTax)}</div>
        </div>
        <div>
          <div class="stat-label">Average Per Receipt</div>
          <div style="font-size:20px;font-weight:700;color:var(--ink);">
            ${approved.length ? formatMoney(totalTax / approved.length) : '\u2014'}
          </div>
        </div>
      </div>
      <table class="tax-summary-table">
        <tbody>
          ${taxEntries.map(([job, tax]) => `
            <tr>
              <td class="tax-job-cell">${escapeHTML(job)}</td>
              <td class="tax-amount-cell">${formatMoney(tax)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `
    : '<p class="no-data">No tax data yet.</p>';

  // Worker submission counts — names and numbers only, no bar
  const byWorker = {};
  receipts.forEach(r => {
    if (!byWorker[r.sub]) byWorker[r.sub] = { count: 0, total: 0 };
    byWorker[r.sub].count++;
    byWorker[r.sub].total += (+r.total || 0);
  });
  el('chart-workers').innerHTML = Object.keys(byWorker).length
    ? `
      <table class="worker-summary-table">
        <thead>
          <tr>
            <td style="font-size:10px;font-weight:700;color:var(--muted);letter-spacing:.06em;text-transform:uppercase;padding-bottom:8px;">Worker</td>
            <td style="font-size:10px;font-weight:700;color:var(--muted);letter-spacing:.06em;text-transform:uppercase;padding-bottom:8px;text-align:right;">Receipts</td>
            <td style="font-size:10px;font-weight:700;color:var(--muted);letter-spacing:.06em;text-transform:uppercase;padding-bottom:8px;text-align:right;">Total Value</td>
          </tr>
        </thead>
        <tbody>
          ${Object.entries(byWorker)
            .sort((a, b) => b[1].count - a[1].count)
            .map(([name, data]) => `
              <tr>
                <td class="worker-name-cell">${escapeHTML(name)}</td>
                <td class="worker-count-cell">${data.count}</td>
                <td class="worker-total-cell">${formatMoney(data.total)}</td>
              </tr>
            `).join('')}
        </tbody>
      </table>
    `
    : '<p class="no-data">No submissions yet.</p>';

  // Recent activity
  const recent = [...receipts]
    .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))
    .slice(0, 5);

  el('recent-activity').innerHTML = recent.map(r => {
    const s = STATUS_CONFIG[r.status] || STATUS_CONFIG.pending;
    return `
      <div class="activity-item">
        <div class="activity-dot" style="background:${s.color};"></div>
        <div class="activity-text">
          <strong>${escapeHTML(r.vendor || 'Receipt')}</strong>
          &nbsp;&middot;&nbsp;${escapeHTML(r.job)}
          &nbsp;&middot;&nbsp;${formatMoney(r.total)}
          &nbsp;&middot;&nbsp;
          <span style="background:${s.bg};color:${s.color};padding:1px 7px;border-radius:10px;font-size:10px;font-weight:700;">
            ${s.label}
          </span>
        </div>
      </div>
    `;
  }).join('') || '<p class="no-data">No activity yet.</p>';
}

/* ================================================================
   REVIEW QUEUE
================================================================ */
function renderQueue() {
  // Build filter chips
  const counts = { all: receipts.length };
  receipts.forEach(r => { counts[r.status] = (counts[r.status] || 0) + 1; });

  const statuses = ['all', 'pending', 'question', 'mystery', 'rejected', 'approved', 'cancelled'];
  el('queue-filter-row').innerHTML = statuses.map(s => `
    <button
      class="filter-chip ${queueFilter === s ? 'active' : ''}"
      onclick="setQueueFilter('${s}')"
    >${s === 'all' ? 'All' : (STATUS_CONFIG[s]?.label || s)} (${counts[s] || 0})</button>
  `).join('');

  // Filter receipts
  let list = receipts.filter(r => queueFilter === 'all' || r.status === queueFilter);
  if (queueSearch) {
    const q = queueSearch.toLowerCase();
    list = list.filter(r => searchMatch(r, q));
  }

  // Build list
  el('queue-list').innerHTML = list.length
    ? list.map(r => buildReceiptItemHTML(r, r.id === selectedReceiptId)).join('')
    : '<div class="empty-state"><h3>Nothing here</h3><p>No receipts match this filter.</p></div>';

  // Attach click handlers
  el('queue-list').querySelectorAll('.receipt-item').forEach(item => {
    item.addEventListener('click', () => {
      selectedReceiptId = item.dataset.id;
      renderQueue();
      openDetailPanel(item.dataset.id);
    });
  });

  if (selectedReceiptId) openDetailPanel(selectedReceiptId);
}

function setQueueFilter(f) { queueFilter = f; renderQueue(); }
function filterQueue(value) { queueSearch = value; renderQueue(); }

/* ================================================================
   DETAIL PANEL
================================================================ */
function openDetailPanel(id) {
  const receipt = receipts.find(r => r.id === id);
  if (!receipt) return;

  const detailContent = buildDetailHTML(receipt);

  // On desktop: render inside the static column
  const desktopCol = el('detail-col');
  if (desktopCol) {
    // Build or reuse a panel inside the column
    let panel = desktopCol.querySelector('.detail-panel-mobile');
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'detail-panel-mobile';
      desktopCol.appendChild(panel);
    }
    panel.innerHTML = detailContent;
  }

  // On mobile: show a slide-up overlay
  if (window.innerWidth < 760) {
    let overlay = el('mobile-detail-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'mobile-detail-overlay';
      overlay.className = 'detail-panel-overlay';
      overlay.addEventListener('click', e => {
        if (e.target === overlay) closeDetailPanel();
      });
      document.body.appendChild(overlay);
    }
    overlay.innerHTML = `
      <div class="detail-panel-mobile">
        <div class="detail-handle"></div>
        ${detailContent}
      </div>
    `;
    overlay.classList.add('active');
  }
}

function closeDetailPanel() {
  selectedReceiptId = null;
  const overlay = el('mobile-detail-overlay');
  if (overlay) overlay.classList.remove('active');
  renderQueue();
}

function buildDetailHTML(r) {
  const s    = STATUS_CONFIG[r.status] || STATUS_CONFIG.pending;
  const conf = r.confidence || 0;
  const confClass = conf >= 80 ? 'conf-high' : conf >= 60 ? 'conf-med' : 'conf-low';
  const confLabel = conf >= 80 ? 'High confidence' : conf >= 60 ? 'Medium confidence' : 'Low confidence';
  const adminActions = isAdmin() ? buildAdminActionsHTML(r) : '';

  const itemsHTML = r.items && r.items.length
    ? `
      <div class="line-items-section">
        <div class="line-items-title">Line Items</div>
        ${r.items.map(item => `
          <div class="line-item-row">
            <span class="line-item-name">${escapeHTML(item.name)}</span>
            <span class="line-item-qty">x${item.qty || 1}</span>
            <span class="line-item-price">${formatMoney(item.price)}</span>
          </div>
        `).join('')}
        <div class="line-items-total">
          <span style="font-size:12px;font-weight:700;color:var(--ink);">Total</span>
          <span style="font-size:13px;font-weight:700;color:var(--ink);">${formatMoney(r.total)}</span>
        </div>
      </div>
    ` : '';

  const sugAction = SUGGESTED_ACTIONS[r.category] || '';

  const eventLog = (r.events || []).map(ev => {
    const isApproval   = ev.includes('Approved');
    const isRejection  = ev.includes('Reject') || ev.includes('Cancel');
    const isEdit       = ev.includes('Edit');
    const dotClass     = isApproval ? 'green' : isRejection ? 'red' : isEdit ? 'gold' : '';
    return `
      <div class="activity-item">
        <div class="activity-dot ${dotClass}"></div>
        <div class="activity-text">${escapeHTML(ev)}</div>
      </div>
    `;
  }).join('') || '<p class="no-data">No activity recorded.</p>';

  return `
    <div class="detail-header">
      <div class="detail-title">${escapeHTML(r.vendor || 'Receipt')}</div>
      <button class="detail-close-btn" onclick="closeDetailPanel()">X</button>
    </div>
    <div class="detail-body">

      ${r.photo
        ? `<div class="receipt-photo-viewer" onclick="openPhotoZoom('${r.id}')">
             <img src="${r.photo}" alt="Receipt photograph" loading="lazy" />
             <div class="photo-zoom-hint">Tap to expand</div>
           </div>`
        : `<div class="no-photo-placeholder">No photo attached</div>`
      }

      <div class="ocr-data-panel">
        <div class="ocr-panel-header">
          <div class="ocr-panel-dot"></div>
          <div class="ocr-panel-title">Extracted Data &nbsp;&middot;&nbsp; ${escapeHTML(confLabel)}</div>
          <div class="ocr-confidence ${confClass}">${conf}%</div>
        </div>
        <div class="ocr-fields-grid">
          <div class="ocr-field"><div class="ocr-field-label">Vendor</div><div class="ocr-field-value">${escapeHTML(r.vendor || '\u2014')}</div></div>
          <div class="ocr-field"><div class="ocr-field-label">Total</div><div class="ocr-field-value">${formatMoney(r.total)}</div></div>
          <div class="ocr-field"><div class="ocr-field-label">Tax</div><div class="ocr-field-value">${r.tax ? formatMoney(r.tax) : '\u2014'}</div></div>
          <div class="ocr-field"><div class="ocr-field-label">Date</div><div class="ocr-field-value">${formatDate(r.date)}</div></div>
          <div class="ocr-field"><div class="ocr-field-label">Category</div><div class="ocr-field-value">${escapeHTML(r.category || '\u2014')}</div></div>
          <div class="ocr-field"><div class="ocr-field-label">Job</div><div class="ocr-field-value">${escapeHTML(r.job || '\u2014')}</div></div>
          <div class="ocr-field"><div class="ocr-field-label">Submitted by</div><div class="ocr-field-value">${escapeHTML(r.sub || '\u2014')}</div></div>
          <div class="ocr-field"><div class="ocr-field-label">Submitted at</div><div class="ocr-field-value">${escapeHTML(r.createdAt || '\u2014')}</div></div>
        </div>
        ${r.desc ? `<div class="ocr-description">${escapeHTML(r.desc)}</div>` : ''}
        ${itemsHTML}
        ${sugAction ? `
          <div style="margin-top:10px;padding:8px 11px;background:rgba(255,255,255,.62);border-radius:7px;">
            <div style="font-size:9px;font-weight:700;color:var(--muted);letter-spacing:.07em;text-transform:uppercase;margin-bottom:2px;">Suggested Action</div>
            <div style="font-size:12px;font-weight:600;color:var(--ink);">${escapeHTML(sugAction)}</div>
          </div>
        ` : ''}
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;flex-wrap:wrap;gap:7px;">
        <span class="status-badge" style="background:${s.bg};color:${s.color};font-size:12px;padding:5px 13px;">${s.label}</span>
        ${r.approvedBy ? `<span style="font-size:11px;color:var(--green);font-weight:600;">Approved by ${escapeHTML(r.approvedBy)}</span>` : ''}
        ${r.cancelledBy ? `<span style="font-size:11px;color:var(--muted);">Cancelled by ${escapeHTML(r.cancelledBy)}</span>` : ''}
      </div>

      ${r.dupFlag ? `<div class="duplicate-warning">Possible duplicate receipt \u2014 verify before approving.</div>` : ''}
      ${r.notes ? `<div style="padding:9px 12px;background:var(--cream);border-radius:8px;font-size:12px;color:var(--ink);margin-bottom:12px;line-height:1.5;"><strong>Notes:</strong> ${escapeHTML(r.notes)}</div>` : ''}

      ${adminActions}

      <div class="event-log">
        <div class="event-log-title">Activity Log</div>
        ${eventLog}
      </div>

    </div>
  `;
}

function buildAdminActionsHTML(r) {
  return `
    <div class="action-row">
      ${r.status !== 'approved' && r.status !== 'cancelled'
        ? `<button class="btn btn-success btn-sm" onclick="approveReceipt('${r.id}')">Approve</button>` : ''}
      ${r.status === 'approved'
        ? `<button class="btn btn-warning btn-sm" onclick="reverseApprove('${r.id}')">Reverse Approve</button>` : ''}
      ${r.status !== 'cancelled'
        ? `<button class="btn btn-info btn-sm"    onclick="flagReceipt('${r.id}','question')">Waiting on Crew</button>` : ''}
      ${r.status !== 'cancelled'
        ? `<button class="btn btn-purple btn-sm"  onclick="flagReceipt('${r.id}','mystery')">Mystery Pile</button>` : ''}
      ${r.status !== 'cancelled'
        ? `<button class="btn btn-danger btn-sm"  onclick="flagReceipt('${r.id}','rejected')">Reject</button>` : ''}
      ${r.status !== 'cancelled'
        ? `<button class="btn btn-danger btn-sm"  onclick="cancelReceipt('${r.id}')">Cancel</button>` : ''}
      <button class="btn btn-outline btn-sm" onclick="toggleInlineEdit('${r.id}')">Edit Details</button>
    </div>

    <div class="inline-edit-form" id="edit-form-${r.id}">
      <div class="inline-edit-title">Edit Receipt Details</div>
      <div class="field-group"><label class="field-label">Vendor</label>
        <input class="field-input" id="edit-vendor-${r.id}" value="${escapeHTML(r.vendor)}" /></div>
      <div class="field-row-two">
        <div class="field-group"><label class="field-label">Total ($)</label>
          <input class="field-input" type="number" step="0.01" id="edit-total-${r.id}" value="${r.total || ''}" /></div>
        <div class="field-group"><label class="field-label">Tax ($)</label>
          <input class="field-input" type="number" step="0.01" id="edit-tax-${r.id}" value="${r.tax || ''}" /></div>
      </div>
      <div class="field-group"><label class="field-label">Date</label>
        <input class="field-input" type="date" id="edit-date-${r.id}" value="${escapeHTML(r.date)}" /></div>
      <div class="field-group"><label class="field-label">Job</label>
        <select class="field-input field-select" id="edit-job-${r.id}">
          ${JOBS.map(j => `<option ${j === r.job ? 'selected' : ''}>${escapeHTML(j)}</option>`).join('')}
        </select>
      </div>
      <div class="field-group"><label class="field-label">Category</label>
        <select class="field-input field-select" id="edit-cat-${r.id}">
          ${CATEGORIES.map(c => `<option ${c === r.category ? 'selected' : ''}>${escapeHTML(c)}</option>`).join('')}
        </select>
      </div>
      <div class="field-group"><label class="field-label">Notes</label>
        <textarea class="field-input" id="edit-notes-${r.id}" rows="2">${escapeHTML(r.notes)}</textarea></div>
      <div style="display:flex;gap:7px;margin-top:7px;">
        <button class="btn btn-success btn-sm" onclick="saveReceiptEdit('${r.id}')">Save Changes</button>
        <button class="btn btn-outline btn-sm" onclick="toggleInlineEdit('${r.id}')">Cancel</button>
      </div>
    </div>
  `;
}

function toggleInlineEdit(id) {
  const form = el('edit-form-' + id);
  if (form) form.style.display = form.style.display === 'none' ? 'block' : 'none';
}

function approveReceipt(id) {
  updateReceipt(id, { status: 'approved', approvedBy: currentUser.name, approvedAt: nowString() }, 'Approved');
  sendPushNotification('Receipt Approved', receipts.find(r => r.id === id)?.vendor + ' has been approved.');
  toast('Receipt approved.', 'success');
  refreshAfterUpdate();
}

function reverseApprove(id) {
  updateReceipt(id, { status: 'pending', approvedBy: '', approvedAt: '' }, 'Approval reversed');
  toast('Approval reversed. Receipt returned to review queue.', 'warning');
  refreshAfterUpdate();
}

function flagReceipt(id, status) {
  updateReceipt(id, { status }, STATUS_CONFIG[status]?.label || status);
  if (status === 'question') sendPushNotification('Receipt Flagged', 'A receipt is waiting on crew response.');
  if (status === 'rejected') sendPushNotification('Receipt Rejected', 'A receipt has been rejected.');
  toast('Marked: ' + (STATUS_CONFIG[status]?.label || status), 'info');
  refreshAfterUpdate();
}

function cancelReceipt(id) {
  if (!confirm('Cancel this receipt? This marks it as cancelled.')) return;
  updateReceipt(id, { status: 'cancelled', cancelledBy: currentUser.name, cancelledAt: nowString() }, 'Cancelled');
  toast('Receipt cancelled.', 'warning');
  refreshAfterUpdate();
}

function saveReceiptEdit(id) {
  const updates = {
    vendor:   el('edit-vendor-' + id).value.trim(),
    total:    parseFloat(el('edit-total-' + id).value) || 0,
    tax:      parseFloat(el('edit-tax-'   + id).value) || 0,
    date:     el('edit-date-'   + id).value,
    job:      el('edit-job-'    + id).value,
    category: el('edit-cat-'    + id).value,
    notes:    el('edit-notes-'  + id).value.trim(),
    editedBy: currentUser.name,
    editedAt: nowString(),
  };
  updateReceipt(id, updates, 'Edited');
  toast('Changes saved.', 'success');
  openDetailPanel(id);
}

function updateReceipt(id, updates, eventNote) {
  receipts = receipts.map(r => {
    if (r.id !== id) return r;
    return {
      ...r,
      ...updates,
      events: [...(r.events || []), `${eventNote} by ${currentUser.name} \u2014 ${nowString()}`],
    };
  });
  saveReceipts();
}

function refreshAfterUpdate() {
  renderQueue();
  updatePendingBadge();
  if (selectedReceiptId) openDetailPanel(selectedReceiptId);
}

/* ================================================================
   PHOTO ZOOM
================================================================ */
function openPhotoZoom(receiptId) {
  const r = receipts.find(r => r.id === receiptId);
  if (!r || !r.photo) return;
  el('zoom-img').src = r.photo;
  el('zoom-overlay').classList.add('active');
  document.body.style.overflow = 'hidden';
}

function closeZoomOverlay() {
  el('zoom-overlay').classList.remove('active');
  document.body.style.overflow = '';
}

// Attach zoom close handler
document.addEventListener('DOMContentLoaded', () => {
  const zoomOverlay = el('zoom-overlay');
  if (zoomOverlay) {
    zoomOverlay.addEventListener('click', e => { if (e.target === zoomOverlay) closeZoomOverlay(); });
    el('zoom-close-btn').addEventListener('click', closeZoomOverlay);
  }
});

/* ================================================================
   MY RECEIPTS (worker view)
================================================================ */
function renderMyReceipts() {
  let list = receipts.filter(r => r.sub === currentUser.name);

  const counts = { all: list.length };
  list.forEach(r => { counts[r.status] = (counts[r.status] || 0) + 1; });

  const statuses = ['all', ...new Set(list.map(r => r.status))];
  el('my-filter-row').innerHTML = statuses.map(s => `
    <button class="filter-chip ${myFilter === s ? 'active' : ''}" onclick="setMyFilter('${s}')">
      ${s === 'all' ? 'All' : (STATUS_CONFIG[s]?.label || s)} (${counts[s] || 0})
    </button>
  `).join('');

  if (myFilter !== 'all') list = list.filter(r => r.status === myFilter);
  if (mySearch) list = list.filter(r => searchMatch(r, mySearch.toLowerCase()));

  el('my-receipt-list').innerHTML = list.length
    ? list.map(r => buildReceiptItemHTML(r, false)).join('')
    : '<div class="empty-state"><h3>No receipts yet</h3><p>Submit your first receipt.</p></div>';

  el('my-receipt-list').querySelectorAll('.receipt-item').forEach(item => {
    item.addEventListener('click', () => openDetailPanel(item.dataset.id));
  });
}
function setMyFilter(f) { myFilter = f; renderMyReceipts(); }
function filterMyReceipts(value) { mySearch = value; renderMyReceipts(); }

/* ================================================================
   APPROVED PAGE
================================================================ */
function renderApproved() {
  let list = receipts.filter(r => r.status === 'approved');
  if (approvedSearch) list = list.filter(r => searchMatch(r, approvedSearch.toLowerCase()));

  el('approved-list').innerHTML = list.length
    ? list.map(r => buildReceiptItemHTML(r, false, true)).join('')
    : '<div class="empty-state"><h3>No approved receipts yet.</h3></div>';

  el('approved-list').querySelectorAll('.receipt-item').forEach(item => {
    item.addEventListener('click', () => {
      selectedReceiptId = item.dataset.id;
      switchTab('queue');
      openDetailPanel(item.dataset.id);
    });
  });
}
function filterApproved(value) { approvedSearch = value; renderApproved(); }

/* ================================================================
   SHARED RECEIPT ITEM HTML
================================================================ */
function buildReceiptItemHTML(r, isSelected = false, showApprover = false) {
  const s = STATUS_CONFIG[r.status] || STATUS_CONFIG.pending;
  const thumbContent = r.photo
    ? `<img src="${r.photo}" alt="Receipt thumbnail" loading="lazy" />`
    : '<span>RCP</span>';

  return `
    <div class="receipt-item ${isSelected ? 'selected' : ''}" data-id="${r.id}">
      <div class="receipt-thumb">${thumbContent}</div>
      <div class="receipt-info">
        <div class="receipt-vendor">${escapeHTML(r.vendor || 'Pending extraction')}</div>
        <div class="receipt-meta">${escapeHTML(r.job || '\u2014')} &middot; ${formatDate(r.date)} &middot; ${escapeHTML(r.sub || '\u2014')}</div>
        ${r.category ? `<span class="receipt-category-badge">${escapeHTML(r.category)}</span>` : ''}
        ${showApprover && r.approvedBy
          ? `<div style="font-size:10px;color:var(--green);font-weight:600;margin-top:2px;">Approved by ${escapeHTML(r.approvedBy)}</div>`
          : ''}
      </div>
      <div class="receipt-right">
        <div class="receipt-amount">${formatMoney(r.total)}</div>
        <span class="status-badge" style="background:${s.bg};color:${s.color};">${s.label}</span>
      </div>
    </div>
  `;
}

function searchMatch(r, q) {
  return ['vendor', 'job', 'sub', 'notes', 'category'].some(k => (r[k] || '').toLowerCase().includes(q));
}

/* ================================================================
   SUBMIT PAGE
================================================================ */
function renderSubmitPage() {
  // Job chips
  el('job-chip-grid').innerHTML = JOBS.map(j => `
    <button
      class="job-chip ${selectedJob === j ? 'active' : ''}"
      onclick="selectJob('${escapeHTML(j)}')"
      type="button"
    >${escapeHTML(j)}</button>
  `).join('');

  // Default date
  if (!el('f-date').value) el('f-date').value = todayISO();

  renderLineItemInputs();
  checkSubmitReady();
}

function selectJob(jobName) {
  selectedJob = jobName;
  el('job-chip-grid').querySelectorAll('.job-chip').forEach(chip => {
    chip.classList.toggle('active', chip.textContent.trim() === jobName);
  });
  checkSubmitReady();
}

function checkSubmitReady() {
  const btn = el('submit-btn');
  if (btn) btn.disabled = !selectedJob;
}

/* ── Line item inputs ── */
function renderLineItemInputs() {
  const container = el('line-items-list');
  if (!container) return;
  container.innerHTML = lineItems.map((item, i) => `
    <div class="line-item-input-row">
      <input
        class="line-item-input-name"
        type="text"
        placeholder="Item description"
        value="${escapeHTML(item.name)}"
        oninput="updateLineItem(${i}, 'name', this.value)"
      />
      <input
        class="line-item-input-qty"
        type="number"
        min="1"
        placeholder="Qty"
        value="${item.qty || 1}"
        oninput="updateLineItem(${i}, 'qty', this.value)"
        inputmode="numeric"
      />
      <input
        class="line-item-input-price"
        type="number"
        step="0.01"
        placeholder="Price"
        value="${item.price || ''}"
        oninput="updateLineItem(${i}, 'price', this.value)"
        inputmode="decimal"
      />
      <button class="line-item-remove-btn" onclick="removeLineItem(${i})" type="button" aria-label="Remove item">x</button>
    </div>
  `).join('');
}

function addLineItem() {
  lineItems.push({ name: '', qty: 1, price: '' });
  renderLineItemInputs();
}
function removeLineItem(i) {
  lineItems.splice(i, 1);
  renderLineItemInputs();
}
function updateLineItem(i, key, value) {
  if (!lineItems[i]) return;
  if (key === 'qty')   lineItems[i][key] = parseInt(value)   || 1;
  else if (key === 'price') lineItems[i][key] = value;
  else lineItems[i][key] = value;
}

/* ================================================================
   CAMERA & FILE HANDLING
================================================================ */
function triggerFileInput() {
  el('file-input').click();
}

function handleFileInputChange(event) {
  const file = event.target.files[0];
  if (file) loadPhotoFile(file);
}

function handleDragOver(event) {
  event.preventDefault();
  el('photo-drop-zone').classList.add('drag-over');
}
function handleDragLeave() {
  el('photo-drop-zone').classList.remove('drag-over');
}
function handleFileDrop(event) {
  event.preventDefault();
  el('photo-drop-zone').classList.remove('drag-over');
  const file = event.dataTransfer.files[0];
  if (file && (file.type.startsWith('image/') || file.type === 'application/pdf')) {
    loadPhotoFile(file);
  }
}

function loadPhotoFile(file) {
  // Prevent a second image from loading while OCR/API is running
  if (isProcessing) {
    toast('A receipt is already being processed. Please wait.', 'warning');
    return;
  }
  const reader = new FileReader();
  reader.onload = evt => {
    compressImage(evt.target.result, file.type, compressed => {
      photoDataUrl = compressed;
      el('photo-preview-img').src = compressed;
      el('photo-preview-wrap').style.display = 'block';
      el('drop-zone-idle').style.display = 'none';
      checkSubmitReady();

      if (settings.autoOCR !== false && file.type.startsWith('image/') && !ocrRunning) {
        runTesseractOCR(compressed);
      }
    });
  };
  reader.readAsDataURL(file);
}

/* Compress image to max 800px wide, quality 0.72 to save storage */
function compressImage(dataUrl, mimeType, callback) {
  if (mimeType === 'application/pdf' || !mimeType.startsWith('image/')) {
    callback(dataUrl);
    return;
  }
  const img = new Image();
  img.onload = () => {
    const maxW = 800, maxH = 900;
    let w = img.width, h = img.height;
    if (w > maxW) { h = Math.round(h * maxW / w); w = maxW; }
    if (h > maxH) { w = Math.round(w * maxH / h); h = maxH; }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    callback(canvas.toDataURL('image/jpeg', 0.72));
  };
  img.onerror = () => callback(dataUrl);
  img.src = dataUrl;
}

function removePhoto(event) {
  event.stopPropagation();
  photoDataUrl = null;
  el('photo-preview-wrap').style.display = 'none';
  el('drop-zone-idle').style.display = 'block';
  el('file-input').value = '';
  el('ocr-result-panel').innerHTML = '';
  el('suggested-action-box').style.display = 'none';
}

/* ── Camera ── */
async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    triggerFileInput();
    return;
  }
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    const feed = el('camera-feed');
    feed.srcObject = cameraStream;
    feed.classList.add('active');
    el('camera-controls').classList.add('active');
    el('photo-drop-zone').style.display = 'none';
  } catch {
    toast('Camera is not available. Please use the file upload option.', 'warning');
    triggerFileInput();
  }
}

function stopCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach(t => t.stop());
    cameraStream = null;
  }
  el('camera-feed').classList.remove('active');
  el('camera-controls').classList.remove('active');
  el('photo-drop-zone').style.display = 'block';
  torchActive = false;
  const torchBtn = el('torch-btn');
  if (torchBtn) { torchBtn.textContent = 'Flashlight'; torchBtn.classList.remove('on'); }
}

function captureFromCamera() {
  const video  = el('camera-feed');
  const canvas = el('capture-canvas');
  canvas.width  = video.videoWidth  || 640;
  canvas.height = video.videoHeight || 480;
  canvas.getContext('2d').drawImage(video, 0, 0);
  canvas.toBlob(blob => {
    loadPhotoFile(new File([blob], 'camera_capture.jpg', { type: 'image/jpeg' }));
  }, 'image/jpeg', 0.88);
  stopCamera();
}

async function toggleTorch() {
  if (!cameraStream) return;
  const track = cameraStream.getVideoTracks()[0];
  if (!track) return;
  try {
    torchActive = !torchActive;
    await track.applyConstraints({ advanced: [{ torch: torchActive }] });
    const btn = el('torch-btn');
    btn.textContent = torchActive ? 'Light: ON' : 'Flashlight';
    btn.classList.toggle('on', torchActive);
  } catch {
    toast('Flashlight is not supported on this device.', 'warning');
  }
}

/* ================================================================
   HYBRID OCR + CLAUDE AI PIPELINE
   ─────────────────────────────────────────────────────────────
   STEP 1 (always runs, free):
     Tesseract.js runs 100% locally in the browser using the CDN
     script loaded in the HTML. Extracts raw text from the image.
     Costs $0.00 per call. No rate limits. No network dependency.

   STEP 2 (optional, only when Claude key is saved and toggle ON):
     The raw OCR text is sent to Anthropic's Claude Messages API
     via a CORS proxy (cors-anywhere.herokuapp.com) to bypass
     browser CORS restrictions on CodePen.
     A strict system prompt requests minified JSON only — no prose,
     no markdown, no wrapping — to minimise token consumption.

   ANTI-LOOP PROTECTION:
     `isProcessing` is set to true the instant the pipeline starts.
     All upload controls are physically disabled.
     The pipeline runs exactly once per image. No automatic retries.
     Any error (network, API, parse) releases the lock immediately
     and displays a message — the user must click again to retry.
     This is the only re-entry point: the explicit "Re-read Photo"
     button calls rerunOCR(), which checks isProcessing first.
================================================================ */

/* ── UI lock/unlock helpers — prevent duplicate calls ── */
function lockUploadUI() {
  isProcessing = true;
  const ids = ['file-input', 'submit-btn'];
  ids.forEach(id => { const e = el(id); if (e) e.disabled = true; });
  // Visual disabled state on tap targets
  ['photo-drop-zone', 'camera-controls'].forEach(id => {
    const e = el(id);
    if (e) e.classList.add('upload-locked');
  });
}

function unlockUploadUI() {
  isProcessing = false;
  ocrRunning   = false;
  const ids = ['file-input'];
  ids.forEach(id => { const e = el(id); if (e) e.disabled = false; });
  ['photo-drop-zone', 'camera-controls'].forEach(id => {
    const e = el(id);
    if (e) e.classList.remove('upload-locked');
  });
  checkSubmitReady();
}

async function runTesseractOCR(imageDataUrl) {
  // Double-guard: ocrRunning (Tesseract) AND isProcessing (full pipeline)
  if (ocrRunning || isProcessing) {
    toast('A receipt is already being processed. Please wait.', 'warning');
    return;
  }

  ocrRunning = true;
  lockUploadUI();

  const ocrStatus = el('ocr-status');
  ocrStatus.classList.add('active');
  el('ocr-label').textContent = 'Step 1 — Reading receipt text (Tesseract OCR)...';

  let rawText = '';
  let ocrConfidence = 0;

  // ── STEP 1: Tesseract OCR (free, always runs first) ──────────────
  try {
    const result = await Tesseract.recognize(imageDataUrl, 'eng', {
      logger: m => {
        if (m.status === 'recognizing text') {
          const pct = Math.round((m.progress || 0) * 100);
          el('ocr-label').textContent = 'Step 1 — Reading text... ' + pct + '%';
        }
      },
    });
    rawText       = result.data.text || '';
    ocrConfidence = Math.round(result.data.confidence || 0);

  } catch (tesseractErr) {
    console.error('Tesseract error:', tesseractErr);
    toast('OCR could not read this image. Please fill in fields manually.', 'warning', 6000);
    ocrStatus.classList.remove('active');
    unlockUploadUI();
    return; // strict stop — no retry, no loop
  }

  // ── Parse raw text with our heuristic engine ──────────────────────
  const localParsed = parseReceiptText(rawText);

  // ── STEP 2: Claude AI cleanup (optional) ─────────────────────────
  // Only runs if: (a) user has enabled it in settings, (b) a key is saved,
  // (c) rawText is non-empty, (d) pipeline is not already running.
  const useClaudeEnabled = settings.useClaude === true;
  const hasKey           = claudeApiKey && claudeApiKey.trim().length > 10;

  if (useClaudeEnabled && hasKey && rawText.trim().length > 0) {
    el('ocr-label').textContent = 'Step 2 — Sending to Claude AI for cleanup...';
    ocrStatus.classList.add('active');

    try {
      const claudeParsed = await fetchClaudeStructuredData(rawText, claudeApiKey.trim());

      // Merge Claude results over local results — Claude wins on every field
      // where it returned a non-empty value; local values are the fallback.
      const merged = mergeOCRResults(localParsed, claudeParsed);
      fillFormFromOCR(merged);
      showOCRResultPanel(merged, ocrConfidence, rawText);

      if (lineItems.length === 0 && merged.items.length > 0) {
        lineItems = merged.items.map(it => ({
          name:  it.name,
          qty:   it.qty,
          price: it.price,
        }));
        renderLineItemInputs();
      }

    } catch (claudeErr) {
      // Claude failed — fall back to local parse silently, no retry
      console.error('Claude API error:', claudeErr);
      toast('Claude AI unavailable — using local OCR results only.', 'warning', 5000);
      fillFormFromOCR(localParsed);
      showOCRResultPanel(localParsed, ocrConfidence, rawText);

      if (lineItems.length === 0 && localParsed.items.length > 0) {
        lineItems = localParsed.items.map(it => ({ name: it.name, qty: it.qty, price: it.price }));
        renderLineItemInputs();
      }
    }

  } else {
    // No Claude — use local heuristic results directly
    fillFormFromOCR(localParsed);
    showOCRResultPanel(localParsed, ocrConfidence, rawText);

    if (lineItems.length === 0 && localParsed.items.length > 0) {
      lineItems = localParsed.items.map(it => ({ name: it.name, qty: it.qty, price: it.price }));
      renderLineItemInputs();
    }
  }

  ocrStatus.classList.remove('active');
  unlockUploadUI();
}

/* ── Re-read Photo button — one explicit user-triggered retry ── */
function rerunOCR() {
  if (!photoDataUrl) { toast('No photo loaded.', 'warning'); return; }
  if (isProcessing)  { toast('Already processing. Please wait.', 'warning'); return; }
  el('ocr-result-panel').innerHTML = '';
  runTesseractOCR(photoDataUrl);
}

/* ================================================================
   CLAUDE API FETCH — STEP 2 OF THE HYBRID PIPELINE
   Sends the raw Tesseract OCR text to Anthropic's Claude API.
   Uses a CORS proxy to bypass browser origin restrictions on CodePen.

   STRICT TOKEN SAFETY:
   - Called exactly once per image. No retries, no loops.
   - Try/catch propagates errors to the caller — the caller decides
     whether to fall back or alert the user. Never auto-retries.
   - System prompt is maximally restrictive: JSON only, no prose,
     no markdown, minimised token output per receipt.

   CORS PROXY NOTE:
   cors-anywhere.herokuapp.com is a free open proxy for development.
   For production, replace with your own proxy or a server-side function.
================================================================ */

const CLAUDE_SYSTEM_PROMPT = (
  'You are a receipt data extractor. Analyze the OCR text from a retail receipt. ' +
  'Correct obvious OCR typos (e.g. "0" vs "O", "1" vs "l"). ' +
  'Output data STRICTLY as a single minified JSON object with EXACTLY these keys: ' +
  '{"vendor":"string","total":"string","tax":"string","line_items":[{"name":"string","quantity":number,"price":"string"}]}. ' +
  'Rules: ' +
  '(1) All monetary values must be formatted as "X.XX" strings (e.g. "8.68", "0.62"). ' +
  '(2) If a field cannot be found, use "" for strings, 0 for numbers, [] for arrays. ' +
  '(3) Do NOT wrap in markdown code blocks. Output raw JSON string only. ' +
  '(4) Do NOT include any conversational text, explanation, or commentary. ' +
  '(5) line_items must ONLY contain actual purchased products — exclude tax, subtotal, payment, change, and discount lines.'
);

const CORS_PROXY     = 'https://cors-anywhere.herokuapp.com/';
const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';
const CLAUDE_MODEL   = 'claude-3-haiku-20240307';

async function fetchClaudeStructuredData(rawOCRText, apiKey) {
  // This function is called at most once per image, inside a try/catch.
  // The caller must handle any thrown error — we never retry internally.

  const payload = {
    model:      CLAUDE_MODEL,
    max_tokens: 512,   // strict cap — receipt JSON is always < 512 tokens
    system:     CLAUDE_SYSTEM_PROMPT,
    messages: [
      {
        role:    'user',
        content: 'Receipt OCR text:\n\n' + rawOCRText.slice(0, 6000), // cap input length
      },
    ],
  };

  const response = await fetch(CORS_PROXY + CLAUDE_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type':            'application/json',
      'x-api-key':               apiKey,
      'anthropic-version':       '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => response.statusText);
    throw new Error('Claude API ' + response.status + ': ' + errText.slice(0, 200));
  }

  const data = await response.json();

  // Extract content text from Claude's response envelope
  const rawJSON = (data?.content?.[0]?.text || '').trim();
  if (!rawJSON) throw new Error('Claude returned an empty response.');

  // Parse the JSON Claude returned
  let parsed;
  try {
    // Claude sometimes wraps in backticks despite instructions — strip them
    const cleaned = rawJSON.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('Claude response was not valid JSON: ' + rawJSON.slice(0, 100));
  }

  // Normalise into our internal format (same shape as parseReceiptText output)
  const vendor = String(parsed.vendor || '').trim();
  const total  = parseFloat(String(parsed.total  || '0').replace(/[^\d.]/g, '')) || null;
  const tax    = parseFloat(String(parsed.tax    || '0').replace(/[^\d.]/g, ''));

  const items = Array.isArray(parsed.line_items)
    ? parsed.line_items.map(it => ({
        name:  String(it.name  || '').trim().slice(0, 60),
        qty:   Number(it.quantity) || 1,
        price: parseFloat(String(it.price || '0').replace(/[^\d.]/g, '')) || 0,
      })).filter(it => it.name.length >= 2 && it.price > 0)
    : [];

  return { vendor, total, tax: isNaN(tax) ? 0 : tax, items, date: null, category: '' };
}

/* ── Merge local heuristic results with Claude results ──────────
   Claude wins on every field where it returned a non-empty value.
   Local results are the fallback. Category is always from local
   (Claude does not infer landscaping categories).
────────────────────────────────────────────────────────────────── */
function mergeOCRResults(local, claude) {
  return {
    vendor:   (claude.vendor && claude.vendor.length > 0) ? claude.vendor : local.vendor,
    total:    claude.total   !== null  ? claude.total   : local.total,
    tax:      claude.tax     !== null  ? claude.tax     : local.tax,
    date:     local.date,           // Claude is not asked for dates
    items:    claude.items && claude.items.length > 0 ? claude.items : local.items,
    category: local.category,       // always from local keyword rules
    rawText:  local.rawText,
    debugScores: local.debugScores || [],
  };
}

/* ================================================================
   RECEIPT HEURISTIC PARSING ENGINE
   ─────────────────────────────────────────────────────────────
   Handles highly variable receipt layouts from different vendors.
   No rigid column positions. No fixed line assumptions.

   Architecture:
     1. tokenizeLine()       — clean every raw line into typed tokens
     2. extractAllAmounts()  — find every currency value in the doc
     3. scoreTotalAmount()   — Dynamic Heuristic Scoring Matrix for total
     4. scoreTaxAmount()     — Tax-specific heuristic with 0.00 fallback
     5. extractVendorName()  — multi-strategy vendor detection
     6. extractDate()        — multi-format date detection
     7. extractLineItems()   — proximity-cluster item + price pairing
     8. guessCategoryFromText() — keyword-based category inference
     9. parseReceiptText()   — orchestrates all of the above
    10. fillFormFromOCR()    — safe field injection (blank = leave empty)
    11. showOCRResultPanel() — renders the UI extraction result card
================================================================ */

/* ================================================================
   SECTION 1 — LINE TOKENIZER
   Cleans raw OCR lines and classifies them into typed token objects.
   This gives every downstream function clean, structured input
   instead of working against raw noisy character streams.
================================================================ */

/**
 * Token types produced by tokenizeLine().
 * Each token carries its string value, numeric value (if applicable),
 * and the position of the currency value within the original line.
 */
const TOKEN_TYPE = {
  AMOUNT:     'amount',     // a standalone monetary value  e.g. "14.99"
  LABEL:      'label',      // pure text, no number         e.g. "Paver Sand"
  LABEL_AMT:  'label_amt',  // text + trailing amount       e.g. "Mulch  3.99"
  NOISE:      'noise',      // barcode, return policy, URL, phone, junk
  EMPTY:      'empty',      // blank line
};

/** Noise patterns — lines matching these are discarded from item extraction */
const NOISE_PATTERNS = [
  /^\d{6,}$/,                        // barcodes / long numeric strings
  /www\.|\.com|\.net|\.org/i,        // web addresses
  /\(\d{3}\)[\s\-]\d{3}[\s\-]\d{4}/, // phone numbers
  /thank\s*you|have\s*a\s*(nice|great|good)/i,
  /return\s*policy|no\s*refund|exchange/i,
  /survey|feedback|receipt\s*#|trans\s*#|ref\s*#/i,
  /^\*+$/,                           // lines of asterisks
  /^[-=]{3,}$/,                      // divider lines
  /member\s*(savings?|id|card)/i,
  /^\s*$/,                           // purely whitespace
];

/** Currency pattern — matches values like 1.99, 14.99, 1,234.56 */
const CURRENCY_RE = /\$?\s*([\d]{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+\.\d{2})/g;

/**
 * tokenizeLine(rawLine)
 * Returns a token object:
 * {
 *   type:       TOKEN_TYPE.*
 *   raw:        original string
 *   clean:      stripped / normalised string
 *   amounts:    array of { value: float, posRatio: float (0–1 across the line) }
 *   label:      text portion left of the rightmost amount (or entire clean if no amount)
 * }
 */
function tokenizeLine(rawLine) {
  const raw   = rawLine;
  const clean = rawLine.trim();

  // Empty
  if (!clean) return { type: TOKEN_TYPE.EMPTY, raw, clean, amounts: [], label: '' };

  // Noise
  if (NOISE_PATTERNS.some(p => p.test(clean))) {
    return { type: TOKEN_TYPE.NOISE, raw, clean, amounts: [], label: '' };
  }

  // Find all currency amounts and their horizontal positions
  const amounts = [];
  let match;
  const re = new RegExp(CURRENCY_RE.source, 'g');
  while ((match = re.exec(raw)) !== null) {
    const val = parseFloat(match[1].replace(/,/g, ''));
    if (!isNaN(val) && val > 0) {
      amounts.push({
        value:    val,
        posRatio: raw.length > 0 ? match.index / raw.length : 0,
        matchStr: match[0],
        index:    match.index,
      });
    }
  }

  if (amounts.length === 0) {
    return { type: TOKEN_TYPE.LABEL, raw, clean, amounts: [], label: clean };
  }

  // Derive the label (text to the LEFT of the rightmost amount)
  const rightmostAmt = amounts[amounts.length - 1];
  const label = raw.slice(0, rightmostAmt.index)
    .replace(/[\$\*]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // A line that is ONLY an amount (no meaningful label text)
  if (!label || label.length < 2) {
    return { type: TOKEN_TYPE.AMOUNT, raw, clean, amounts, label: '' };
  }

  return { type: TOKEN_TYPE.LABEL_AMT, raw, clean, amounts, label };
}

/* ================================================================
   SECTION 2 — AMOUNT EXTRACTOR
   Pulls every monetary value from the full document and records
   its line index, vertical position ratio (0=top, 1=bottom),
   and the surrounding context text (left + right of the value).
================================================================ */

/**
 * extractAllAmounts(lines)
 * Returns array of:
 * {
 *   value:       float
 *   lineIndex:   int
 *   lineCount:   int  (total lines — used for vertical ratio)
 *   vertRatio:   float (0=top, 1=bottom)
 *   contextLeft: string (text left of the amount on same line)
 *   contextRight:string (text right of the amount on same line)
 *   lineFull:    string (entire cleaned line)
 *   token:       the token object for this line
 * }
 */
function extractAllAmounts(lines, tokens) {
  const results = [];
  const total   = lines.length;

  lines.forEach((line, i) => {
    const tok  = tokens[i];
    if (tok.type === TOKEN_TYPE.NOISE || tok.type === TOKEN_TYPE.EMPTY) return;

    tok.amounts.forEach(amt => {
      const before = line.slice(0, amt.index).trim();
      const after  = line.slice(amt.index + amt.matchStr.length).trim();

      results.push({
        value:        amt.value,
        lineIndex:    i,
        lineCount:    total,
        vertRatio:    total > 1 ? i / (total - 1) : 1,
        contextLeft:  before,
        contextRight: after,
        lineFull:     line.trim(),
        token:        tok,
      });
    });
  });

  return results;
}

/* ================================================================
   SECTION 3 — TOTAL HEURISTIC SCORING MATRIX
   Every monetary value in the document is scored. The candidate
   with the highest cumulative score becomes the Grand Total.

   Scoring rules (points are additive):
     +40  value is in the bottom 25% of the document
     +20  value is in the bottom 50% of the document (partial overlap)
     +35  value is the single largest amount found
     +10  second-largest value
     +30  "total" keyword on same line (left or right context)
     +25  "amount due" / "balance due" / "net amount" on same line
     +20  "visa" / "mastercard" / "amex" / "payment" on same line
     +15  line contains "sale" without "tax"
     +10  value is preceded by a colon or equals sign
      -5  value is very small (< 0.50) — likely a unit price or discount
     -10  "subtotal" on same line without "total" alone (avoid sub-totals)
     -15  line contains "each" / "per" / "lb" / "oz" / "ft" (unit prices)
     -20  value appears in the top 15% of document (header area — likely qty)

   Minimum score threshold: any candidate must score >= 20 to be accepted.
   If no candidate meets the threshold, total is left null (blank).
================================================================ */

/* ================================================================
   SECTION 3 — TOTAL HEURISTIC SCORING MATRIX (UPDATED)
   Scans every monetary value on the receipt using additive scoring.
   Walmart-specific and retail-generic rules combined.

   HARD EXCLUSIONS (applied before any scoring):
   Lines matching TOTAL_EXCLUDE_LINE_RE can never become the grand total:
     - SUBTOTAL / SUB TOTAL          (intermediate sum, not final)
     - MCARD TEND / VISA TEND / TEND (payment method line)
     - CHANGE DUE / CASH TEND        (change-back line)
     - DISCOUNT GIVEN / ITEMS SOLD   (summary metadata)

   SCORING RULES (additive, highest cumulative score wins):
     +50  line contains "TOTAL" without "SUB" AND no tender keyword
     +40  value is in the bottom 25% of the document
     +20  value is in the bottom 50%
     +35  value is the largest monetary value on the receipt
     +10  value is the second-largest monetary value
     +25  "amount due" / "balance due" / "net amount" / "grand total"
     +20  card brand ("visa", "mastercard", "amex") on same line
     +15  "sale" on line without "tax"
     +10  line ends with colon/equals immediately before value
      -5  value is less than $0.50 (likely discount or rounding)
     -10  "subtotal" on the line
     -15  unit-price words ("each", "per", "lb", "oz", "ft")
     -20  value in the top 15% of document (header zone)
     -50  payment-tender line (MCARD, TEND, CHANGE DUE) — strong penalty

   Minimum acceptance threshold: score >= 20.
   If no candidate clears the threshold, returns null (field left blank).
================================================================ */

// Lines matching this pattern can NEVER be the grand total
const TOTAL_EXCLUDE_LINE_RE = /\b(subtotal|sub[\s\-]*total|mcard|visa[\s]*tend|mc[\s]*tend|change[\s]*due|cash[\s]*tend|debit[\s]*tend|ebt[\s]*tend|\btend\b|items[\s]*sold|discount[\s]*given|savings)\b/i;

// Primary positive signal: line contains "TOTAL" without "SUB" before it
const GRAND_TOTAL_LINE_RE = /(?<!(sub[\s\-]*))\btotal\b/i;

function scoreTotalAmount(amounts) {
  if (!amounts.length) return null;

  const allValues  = amounts.map(a => a.value);
  const maxVal     = Math.max(...allValues);
  const sortedVals = [...allValues].sort((a, b) => b - a);
  const secondMax  = sortedVals[1] ?? -Infinity;

  let winner   = null;
  let topScore = -Infinity;

  amounts.forEach(candidate => {
    const { value, vertRatio, contextLeft, contextRight, lineFull } = candidate;
    const lineStr = lineFull || '';
    const ctx     = (contextLeft + ' ' + contextRight + ' ' + lineStr).toLowerCase();
    let score = 0;

    // Hard exclude: tender/subtotal lines always take a severe penalty
    if (TOTAL_EXCLUDE_LINE_RE.test(lineStr)) {
      score -= 50;
    }

    // Primary keyword signal: "TOTAL" (not subtotal, not tender)
    if (
      GRAND_TOTAL_LINE_RE.test(lineStr) &&
      !/sub[\s\-]*total/i.test(lineStr) &&
      !TOTAL_EXCLUDE_LINE_RE.test(lineStr)
    ) {
      score += 50;
    }

    // Vertical position scoring
    if (vertRatio >= 0.75)      score += 40;  // bottom 25% of receipt
    else if (vertRatio >= 0.50) score += 20;  // bottom half
    else if (vertRatio <= 0.15) score -= 20;  // header/logo area

    // Magnitude scoring
    if (value === maxVal)         score += 35;
    else if (value === secondMax) score += 10;

    // Supplementary keyword scoring
    if (/amount\s*due|balance\s*due|net\s*amount|grand\s*total/.test(ctx))  score += 25;
    if (/visa|mastercard|master\s*card|amex|american\s*express|discover/.test(ctx)) score += 20;
    if (/\bsale\b/.test(ctx) && !/tax/.test(ctx)) score += 15;
    if (/[:\=]\s*$/.test(contextLeft.trim()))      score += 10;

    // Penalty scoring
    if (/sub[\s\-]*total/.test(ctx))                               score -= 10;
    if (/\beach\b|\bper\b|\blb\b|\boz\b|\bft\b|\bqty\b/.test(ctx)) score -= 15;
    if (value < 0.50)                                              score -=  5;

    if (score > topScore) {
      topScore = score;
      winner   = candidate;
    }
  });

  // If no candidate cleared the threshold, leave the field blank
  if (topScore < 20) return null;
  return winner ? parseFloat(winner.value.toFixed(2)) : null;
}

/* ================================================================
   SECTION 4 — TAX HEURISTIC
   Focused keyword scan. If no tax keyword is found, defaults to
   0.00 rather than accidentally pulling an item price into the field.
   Handles formats: "Tax 1.23", "Sales Tax: 1.23", "STAX 0.87",
   "HST $2.45", "TX  3.20", "State Tax 0.99", etc.
================================================================ */

/* ================================================================
   SECTION 4 — TAX HEURISTIC (UPDATED)
   Handles the exact Walmart format: "TAX 1   7.750 %  0.62"

   THE WALMART TAX PROBLEM:
   The OCR output for a Walmart tax line looks like:
       "TAX 1   7.750 %  0.62"
   A naive regex grabs the FIRST number after "TAX" which is "1"
   (the tax-rate index). The ACTUAL tax dollar amount is the LAST
   currency value on that line: "0.62".

   FIX:
   When a line contains a tax keyword, ignore:
     (a) Single or two-digit integers that appear to be rate indices
         (1, 2, 3... or rate prefixes like "7.750" followed by "%").
     (b) Percentage values (any number immediately followed by "%").
   Instead, extract the RIGHTMOST valid currency value on the line
   that is NOT a rate index and NOT a percentage.

   ALGORITHM:
   1. Confirm the line contains a tax keyword.
   2. Strip all percentage-adjacent numbers from the line.
   3. Strip standalone single/double-digit integers (rate indices).
   4. From the cleaned set of amounts, take the LAST (rightmost) value.
   5. If that value is 0.00-499.99 and passes plausibility checks,
      accept it as the tax amount.
   6. Also check the line immediately below in case the value
      wraps to the next line.
   7. If no tax keyword found anywhere, return 0.00 (safe default).
================================================================ */

function scoreTaxAmount(lines, tokens) {
  // Broad tax keyword match — catches TAX, SALES TAX, STAX, HST, GST, PST, VAT
  const TAX_LINE_RE   = /\b(sales?\s*tax|state\s*tax|local\s*tax|s\.?\s*tax|stax|hst|gst|pst|vat|\btax\b|\btx\b)\b/i;

  // Pattern for a percentage value — numbers immediately followed by %
  // e.g. "7.750%" or "7.750 %" or "8%" 
  const PCT_VALUE_RE  = /[\d,]+\.?\d*\s*%/g;

  // Pattern for standalone rate-index integers that appear right after TAX keyword
  // e.g. "TAX 1 " — the "1" here is a tax-rate slot index, not a dollar amount
  // We identify these as 1–2 digit integers (0–99) that stand alone on the line
  // before any decimal currency value.
  const RATE_INDEX_RE = /\b([0-9]{1,2})\b(?!\s*\.)/g;  // integer not followed by decimal

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const tok  = tokens[i];

    if (!TAX_LINE_RE.test(line)) continue;  // not a tax line — skip

    // ── Step 1: Remove all percentage-adjacent numbers from the line
    //    "7.750 %" becomes empty, keeping only the true dollar amounts
    const stripped = line.replace(PCT_VALUE_RE, ' ');

    // ── Step 2: Find all currency-format values in the stripped line
    //    Currency means: digits, optional comma, decimal point, 1–2 digits
    //    e.g. "0.62", "14.99", "1,234.56"
    const CURRENCY_VALUE_RE = /\$?\s*([\d]{1,3}(?:,\d{3})*\.\d{2})/g;
    const candidates = [];
    let m;
    while ((m = CURRENCY_VALUE_RE.exec(stripped)) !== null) {
      const val = parseFloat(m[1].replace(/,/g, ''));
      if (!isNaN(val) && val >= 0 && val < 500) {
        candidates.push({ val, index: m.index });
      }
    }

    // ── Step 3: If we found currency values, take the RIGHTMOST one.
    //    On a Walmart-style line like "TAX 1   7.750 %  0.62",
    //    after stripping "7.750 %", only "0.62" remains — and it's rightmost.
    if (candidates.length > 0) {
      const rightmost = candidates[candidates.length - 1];
      return parseFloat(rightmost.val.toFixed(2));
    }

    // ── Step 4: Fallback — check if any token amounts survive after
    //    excluding rate-index integers. If the token already parsed values,
    //    filter out single-digit (index) values and pick the last remainder.
    if (tok.amounts && tok.amounts.length > 0) {
      // Filter: keep only values with a decimal component (true currency)
      // A value like "1" (integer only) is a rate index, not a dollar amount.
      const decimalOnly = tok.amounts.filter(a => {
        // Must contain a decimal in original match, and be plausible tax range
        const str = String(a.value);
        return str.includes('.') && a.value >= 0 && a.value < 500;
      });

      if (decimalOnly.length > 0) {
        // Sort by original character position — take the rightmost
        const sorted = [...decimalOnly].sort((a, b) => (a.posRatio || 0) - (b.posRatio || 0));
        const last   = sorted[sorted.length - 1];
        return parseFloat(last.value.toFixed(2));
      }
    }

    // ── Step 5: Amount may be on the NEXT line (split format)
    if (i + 1 < lines.length) {
      const nextTok = tokens[i + 1];
      if (nextTok && nextTok.type === TOKEN_TYPE.AMOUNT && nextTok.amounts.length > 0) {
        const val = nextTok.amounts[0].value;
        if (val >= 0 && val < 500) return parseFloat(val.toFixed(2));
      }
    }
  }

  // No tax keyword anywhere — safe default is 0.00 (not null, not an item price)
  return 0.00;
}

/* ================================================================
   SECTION 5 — VENDOR NAME EXTRACTOR
   Multi-strategy: tries header clusters first, then falls back to
   known vendor keyword detection, then first clean text line.
   Returns empty string if no confident match (graceful fallback).
================================================================ */

/* ================================================================
   SECTION 5 — VENDOR NAME EXTRACTOR (UPDATED)
   Multi-strategy detection. Handles logo-first receipts where
   Tesseract skips the graphic logo and only reads text below it.

   LOGO-FIRST RECEIPTS (Walmart, Target, CVS, etc.):
   When a store uses a graphic logo at the top, OCR skips it.
   The store identity appears instead in receipt-specific identifiers
   lower in the text:
     - Walmart: "WM SUPERCENTER", "WALMART", "WALMART PAY",
                "TC#" (transaction code), "WALMART.COM"
     - Target:  "TARGET STORE", "TEAM MEMBER"
     - CVS:     "CVS PHARMACY", "CVS/PHARMACY"
     - Walgreens: "WALGREENS", "WAG #"
     - Kroger:  "KROGER", "KR #"
     - etc.
   Strategy 1 scans the ENTIRE text block for these identifiers,
   so it works whether the store name appears top, middle, or bottom.

   TRUNCATION GUARD:
   Strategy 2 (top-of-receipt text clustering) now requires at least
   4 characters AND at least 2 distinct alpha characters to avoid
   accepting OCR noise fragments like "I P A", "WM", "* *", etc.

   STRATEGIES (in order):
   1. Known vendor fingerprint — full-text scan including aliases
   2. Top-6-line clean text cluster (with stricter validation)
   3. Return '' — accountant types it manually
================================================================ */

const KNOWN_VENDORS = [
  // ── Walmart (many fingerprints due to logo-first receipts)
  { pattern: /walmart|wal[\s\-]*mart|wm\s*supercenter|wm\s*neighborhood|walmart\s*pay|walmart\.com|walmart\s*store/i,
    name: 'Walmart' },

  // ── Sam's Club (Walmart subsidiary)
  { pattern: /sam'?s\s*club|samsclub/i, name: "Sam's Club" },

  // ── Home improvement
  { pattern: /lowe'?s|lowes/i,              name: "Lowe's"          },
  { pattern: /home\s*depot/i,               name: "Home Depot"      },
  { pattern: /menards/i,                    name: "Menards"         },
  { pattern: /ace\s*hardware/i,             name: "Ace Hardware"    },
  { pattern: /true\s*value/i,               name: "True Value"      },
  { pattern: /harbor\s*freight/i,           name: "Harbor Freight"  },
  { pattern: /fastenal/i,                   name: "Fastenal"        },
  { pattern: /grainger/i,                   name: "Grainger"        },
  { pattern: /northern\s*tool/i,            name: "Northern Tool"   },

  // ── Equipment rental
  { pattern: /sunbelt\s*rentals?/i,         name: "Sunbelt Rentals" },
  { pattern: /united\s*rentals?/i,          name: "United Rentals"  },

  // ── General retail
  { pattern: /target\b/i,                   name: "Target"          },
  { pattern: /costco/i,                     name: "Costco"          },
  { pattern: /amazon/i,                     name: "Amazon"          },

  // ── Grocery / pharmacy
  { pattern: /kroger/i,                     name: "Kroger"          },
  { pattern: /publix/i,                     name: "Publix"          },
  { pattern: /whole\s*foods/i,              name: "Whole Foods"     },
  { pattern: /cvs\s*pharmacy|cvs\b/i,       name: "CVS Pharmacy"    },
  { pattern: /walgreens|wag\s*#/i,          name: "Walgreens"       },
  { pattern: /rite\s*aid/i,                 name: "Rite Aid"        },
  { pattern: /7[\-\s]?eleven/i,             name: "7-Eleven"        },

  // ── Fuel / gas
  { pattern: /shell\b/i,                    name: "Shell"           },
  { pattern: /bp\b/i,                       name: "BP"              },
  { pattern: /chevron/i,                    name: "Chevron"         },
  { pattern: /exxon|mobil/i,               name: "ExxonMobil"      },
  { pattern: /circle\s*k/i,                 name: "Circle K"        },
  { pattern: /speedway/i,                   name: "Speedway"        },
  { pattern: /wawa\b/i,                     name: "Wawa"            },
  { pattern: /sheetz/i,                     name: "Sheetz"          },

  // ── Fast food / coffee (receipts sometimes mixed in)
  { pattern: /mcdonald'?s|mcd\b/i,          name: "McDonald's"      },
  { pattern: /starbucks/i,                  name: "Starbucks"       },
  { pattern: /dunkin/i,                     name: "Dunkin'"         },
];

/* Receipt-specific transaction code identifiers.
   If these strings appear, we can infer the store even without
   seeing the store name itself (logo-first problem). */
const FINGERPRINT_VENDORS = [
  { pattern: /\bTC#/,                       name: 'Walmart' },
  { pattern: /WALMART\s*PAY/i,              name: 'Walmart' },
  { pattern: /WM\s*SUPERCENTER/i,           name: 'Walmart' },
  { pattern: /walmart\.com/i,               name: 'Walmart' },
];

function extractVendorName(lines, tokens) {
  const fullText = lines.join(' ');

  // Strategy 0: receipt fingerprints — TC#, WALMART PAY, etc.
  // These appear on Walmart receipts even when the logo is skipped.
  for (const fp of FINGERPRINT_VENDORS) {
    if (fp.pattern.test(fullText)) return fp.name;
  }

  // Strategy 1: known vendor pattern list — full-text scan
  for (const vendor of KNOWN_VENDORS) {
    if (vendor.pattern.test(fullText)) return vendor.name;
  }

  // Strategy 2: top-of-receipt clean text cluster
  // Look for the first non-noise, non-numeric, non-price line near the top.
  // Stricter validation than before to avoid accepting OCR fragments.
  for (let i = 0; i < Math.min(6, lines.length); i++) {
    const tok = tokens[i];
    if (tok.type === TOKEN_TYPE.NOISE || tok.type === TOKEN_TYPE.EMPTY) continue;
    if (tok.type === TOKEN_TYPE.AMOUNT)   continue; // pure number — skip
    if (tok.amounts.length > 0)           continue; // has prices — likely an item line

    const raw   = lines[i].trim();
    const clean = raw.replace(/[^a-zA-Z0-9\s'&\-\.\,]/g, '').trim();

    // Validation guards:
    if (clean.length < 4)                          continue; // too short
    if (/^\d+$/.test(clean))                       continue; // purely numeric
    if (/^\d{1,5}\s+\w/.test(clean))              continue; // street address
    if (/www\.|\.com/i.test(clean))               continue; // URL
    if (/\(\d{3}\)/.test(clean))                  continue; // phone number

    // Require at least 2 distinct alphabetic characters (filters "I P A", "* *")
    const alphaChars = clean.replace(/[^a-zA-Z]/g, '');
    if (alphaChars.length < 4)                    continue; // not enough letters

    // Reject if it looks like a Tesseract noise fragment
    // (short words separated by spaces: "I P A", "W M", etc.)
    const words = clean.split(/\s+/).filter(w => w.length > 0);
    const allSingleChar = words.every(w => w.length <= 1);
    if (allSingleChar)                            continue;

    return clean.slice(0, 60);
  }

  // Strategy 3: no confident match — return empty string
  // The accountant will type it manually. Better blank than wrong.
  return '';
}

/* ================================================================
   SECTION 6 — DATE EXTRACTOR
   Handles multiple real-world date formats:
   MM/DD/YYYY, DD-MM-YYYY, YYYY-MM-DD (ISO), Month DD YYYY,
   DD Month YYYY, MM/DD/YY, and abbreviated month forms.
   Returns null if no valid date found (graceful fallback).
================================================================ */

const DATE_PATTERNS = [
  // MM/DD/YYYY or MM-DD-YYYY (most common US receipt format)
  { re: /\b(0?[1-9]|1[0-2])[\/\-](0?[1-9]|[12]\d|3[01])[\/\-](20\d{2}|\d{2})\b/,
    parse: m => normaliseDate(m[3], m[1], m[2]) },

  // YYYY-MM-DD (ISO)
  { re: /\b(20\d{2})[\-\/](0?[1-9]|1[0-2])[\-\/](0?[1-9]|[12]\d|3[01])\b/,
    parse: m => normaliseDate(m[1], m[2], m[3]) },

  // Month DD, YYYY or Month DD YYYY — e.g. "Jun 15, 2026"
  { re: /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[,\.\s]+(\d{1,2})[,\.\s]+(20\d{2})\b/i,
    parse: m => {
      const months = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
      const mi = months.findIndex(mn => m[1].toLowerCase().startsWith(mn));
      return mi >= 0 ? normaliseDate(m[3], String(mi + 1), m[2]) : null;
    }
  },

  // DD Month YYYY — e.g. "15 Jun 2026"
  { re: /\b(\d{1,2})[,\s]+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[,\s]+(20\d{2})\b/i,
    parse: m => {
      const months = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
      const mi = months.findIndex(mn => m[2].toLowerCase().startsWith(mn));
      return mi >= 0 ? normaliseDate(m[3], String(mi + 1), m[1]) : null;
    }
  },
];

function normaliseDate(yearRaw, monthRaw, dayRaw) {
  let year = parseInt(yearRaw, 10);
  if (year < 100) year += 2000;   // handle 2-digit years
  const month = String(parseInt(monthRaw, 10)).padStart(2, '0');
  const day   = String(parseInt(dayRaw,   10)).padStart(2, '0');
  if (isNaN(year) || isNaN(parseInt(month)) || isNaN(parseInt(day))) return null;
  if (parseInt(month) < 1 || parseInt(month) > 12) return null;
  if (parseInt(day)   < 1 || parseInt(day)   > 31) return null;
  return `${year}-${month}-${day}`;
}

function extractDate(lines) {
  for (const line of lines) {
    for (const { re, parse } of DATE_PATTERNS) {
      const m = line.match(re);
      if (m) {
        const result = parse(m);
        if (result) return result;
      }
    }
  }
  return null; // graceful — leave blank for accountant
}

/* ================================================================
   SECTION 7 — LINE ITEM EXTRACTOR (PROXIMITY CLUSTERING)
   Handles both single-line items (name + price on same line)
   and split-line items (name on one line, price indented on next).

   Algorithm:
     Pass 1 — Collect candidate item lines (LABEL_AMT tokens that
               are not total/tax/subtotal/payment lines).
     Pass 2 — For LABEL tokens with no price, check if the VERY NEXT
               token is an AMOUNT token (split-line pattern).
     Pass 3 — Filter: price must be plausible (> 0, < $2,000),
               label must be meaningful text (>= 2 chars, not noise).
     Pass 4 — Deduplicate by name+price combination.

   The total/tax candidates are excluded here — those are handled
   by the dedicated scoring functions.
================================================================ */

// Keywords whose presence marks a line as NOT a product line item
/* ================================================================
   SECTION 7 — LINE ITEM EXTRACTOR (UPDATED)
   Proximity-cluster algorithm for variable receipt layouts.

   TRANSACTION-SUMMARY EXCLUSIONS (Walmart + generic retail):
   The following line types MUST be completely blocked from becoming
   line items — they are receipt metadata, not purchased products:
     - SUBTOTAL / SUB TOTAL         (intermediate sum)
     - TOTAL (alone)                (grand total line)
     - DISCOUNT GIVEN               (promotional discount)
     - MCARD TEND / MC TEND         (Mastercard payment line)
     - VISA TEND / VISA              (Visa payment line)
     - CHANGE DUE                   (change returned to customer)
     - ITEMS SOLD                   (count metadata)
     - TAX / SALES TAX              (tax summary line)
     - CASH TEND                    (cash payment)
     - SAVINGS                      (loyalty savings summary)
     - EBT TEND / DEBIT TEND        (payment variants)
     - BALANCE                      (remaining balance)
     - CASHIER / OPERATOR           (staff identifier)

   TRUE ITEM DETECTION:
   A product line item must pass ALL of these tests:
   1. NOT match ITEM_EXCLUDE_RE (the hard exclusion list above)
   2. Have a label with >= 2 clean alphabetic characters
   3. Have a price > 0 and < $10,000
   4. Price must not equal (within $0.015) the detected grand total
   5. Price must not equal (within $0.015) the detected tax amount
   6. Name must not be pure numbers, barcodes, or policy text

   ALGORITHM (two passes):
   Pass 1 — LABEL_AMT tokens: label + price found on the same line.
   Pass 2 — Orphaned labels: LABEL token (text only), paired with
             an AMOUNT token on the next 1–2 lines via proximity.

   Deduplication: name+price combos already seen are silently dropped.
================================================================ */

// Hard exclusion list — lines matching this CANNOT be line items
// Covers Walmart-specific strings plus generic retail terminology
const ITEM_EXCLUDE_RE = /\b(subtotal|sub[\s\-]*total|total|discount[\s]*given|mcard[\s]*tend|mc[\s]*tend|visa[\s]*tend|change[\s]*due|cash[\s]*tend|debit[\s]*tend|ebt[\s]*tend|items[\s]*sold|savings|tax|sales[\s]*tax|balance|cashier|operator|store[\s]*#|register|terminal|trans[\s]*#|invoice|order[\s]*#|receipt|ref[\s]*#|approved|auth[\s]*#|seq[\s]*#|thank|visit|survey|phone|www\.|\.com|return[\s]*policy|exchange|refund|loyalty|points|reward|coupon|member|cash[\s]*back|credit|debit|payment|paid|tend\b)\b/i;

// A valid product name must contain at least this many alphabetic characters
const MIN_ALPHA_CHARS = 2;

function extractLineItems(lines, tokens, detectedTotal, detectedTax) {
  const items = [];
  const seen  = new Set(); // deduplication: "name_lower_30|price_2dp"

  /**
   * addItem — validates and adds a single item to the result list.
   * All validation happens here in one place.
   */
  function addItem(rawName, price) {
    // ── Basic type/value guards
    if (!rawName)                              return;
    if (typeof price !== 'number' || isNaN(price)) return;
    if (price <= 0 || price >= 10000)         return;

    // ── Hard exclusion: transaction-summary terms
    if (ITEM_EXCLUDE_RE.test(rawName))        return;

    // ── Do not re-add the grand total or tax as an item
    if (detectedTotal !== null && Math.abs(price - detectedTotal) < 0.015) return;
    if (detectedTax   !== null && Math.abs(price - detectedTax)   < 0.015) return;

    // ── Clean the name
    const cleanName = rawName
      .replace(/^\W+/, '')               // strip leading non-word chars
      .replace(/\d{5,}/g, '')            // remove embedded barcodes (5+ digits)
      .replace(/\s{2,}/g, ' ')           // collapse multiple spaces
      .trim()
      .slice(0, 60);                      // cap at 60 chars

    // ── Require meaningful alphabetic content
    const alphaOnly = cleanName.replace(/[^a-zA-Z]/g, '');
    if (alphaOnly.length < MIN_ALPHA_CHARS) return;

    // ── Final exclusion check on cleaned name
    if (ITEM_EXCLUDE_RE.test(cleanName))  return;

    // ── Deduplication
    const dedupeKey = `${cleanName.toLowerCase().slice(0, 30)}|${price.toFixed(2)}`;
    if (seen.has(dedupeKey))              return;
    seen.add(dedupeKey);

    items.push({ name: cleanName, qty: 1, price: parseFloat(price.toFixed(2)) });
  }

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];

    // ── Pass 1: Single-line item — label and price on the same line
    if (tok.type === TOKEN_TYPE.LABEL_AMT) {
      // Reject the entire line if it matches any exclusion keyword
      if (ITEM_EXCLUDE_RE.test(tok.lineFull || tok.clean || '')) continue;

      // Take the rightmost amount as the item price (handles "$  2 F 7.99" patterns)
      const rightmost = tok.amounts[tok.amounts.length - 1];
      addItem(tok.label, rightmost.value);
      continue;
    }

    // ── Pass 2: Split-line item — label on this line, price on the next 1–2 lines
    if (tok.type === TOKEN_TYPE.LABEL && tok.label && tok.label.length >= 2) {
      if (ITEM_EXCLUDE_RE.test(tok.label)) continue;

      for (let j = i + 1; j <= Math.min(i + 2, tokens.length - 1); j++) {
        const nextTok = tokens[j];
        if (nextTok.type === TOKEN_TYPE.EMPTY) continue; // skip blank lines
        if (nextTok.type === TOKEN_TYPE.NOISE) break;    // noise = stop clustering

        if (nextTok.type === TOKEN_TYPE.AMOUNT && nextTok.amounts.length > 0) {
          addItem(tok.label, nextTok.amounts[0].value);
          break;
        }
        // Another label/label+amount line = stop clustering (new item started)
        if (nextTok.type === TOKEN_TYPE.LABEL ||
            nextTok.type === TOKEN_TYPE.LABEL_AMT) break;
      }
    }
  }

  return items;
}

/* ================================================================
   SECTION 8 — CATEGORY INFERENCE
   Keyword scoring against vendor name + full OCR text.
   Returns the most specific matching category or 'Materials'
   as the default for landscaping supply receipts.
================================================================ */

function guessCategoryFromText(vendor, fullText) {
  const combined = ((vendor || '') + ' ' + (fullText || '')).toLowerCase();

  const rules = [
    { pattern: /sunbelt|united\s*rental|rent[- ]a|equipment\s*rent|tool\s*rent/,   cat: 'Rental / Miscellaneous' },
    { pattern: /shell|bp\b|chevron|exxon|mobil|fuel|gasoline|diesel|petrol|pump/,  cat: 'Fuel' },
    { pattern: /subcontract|sub-contract|labor\s*only|labour/,                     cat: 'Subcontractor' },
    { pattern: /office\s*depot|staples|fedex|ups\s*store|postage|stamps|admin/,    cat: 'Overhead / Admin' },
    { pattern: /insurance|utility|utilities|electric|water\s*bill|phone\s*bill/,   cat: 'Overhead' },
    { pattern: /lumber|concrete|cement|rebar|paver|mulch|stone|gravel|sand|pipe|fencing|wire|fence|sod|topsoil|irrigation|drywall|plywood|fastener|screw|nail|bolt|adhesive|sealant|caulk/, cat: 'Materials' },
    { pattern: /home\s*depot|lowes|lowe'?s|menards|ace\s*hardware|true\s*value|harbor\s*freight|grainger|fastenal|northern\s*tool/, cat: 'Materials' },
    { pattern: /tool|drill|saw|blade|level|wrench|hammer|shovel|rake|blower|mower|trimmer|equipment/, cat: 'Tools / Equipment' },
  ];

  for (const { pattern, cat } of rules) {
    if (pattern.test(combined)) return cat;
  }

  return 'Materials'; // Default for a landscaping company
}

/* ================================================================
   SECTION 9 — MASTER ORCHESTRATOR
   Calls all the above functions in order and assembles the result.
   Every field uses its dedicated strategy. Uncertain fields remain
   null/empty so the accountant can fill them manually.
================================================================ */

function parseReceiptText(rawText) {
  // ── Tokenize every line
  const rawLines = rawText.split('\n');
  const tokens   = rawLines.map(tokenizeLine);
  const lines    = rawLines.map(l => l); // preserve originals for context

  const result = {
    vendor:   '',
    total:    null,
    tax:      null,
    date:     null,
    items:    [],
    category: '',
    rawText,
    debugScores: [],   // for the UI debug panel
  };

  // ── 5: Vendor
  result.vendor = extractVendorName(lines, tokens);

  // ── 6: Date
  result.date = extractDate(lines);

  // ── 2: Collect all amounts (with vertical + context metadata)
  const allAmounts = extractAllAmounts(lines, tokens);

  // ── 3: Score for Grand Total
  result.total = scoreTotalAmount(allAmounts);

  // Store debug info for UI display
  result.debugScores = allAmounts.map(a => ({
    value:    a.value,
    line:     a.lineFull.trim().slice(0, 50),
    vertPct:  Math.round(a.vertRatio * 100),
  }));

  // ── 4: Tax (keyword-driven, defaults to 0.00 on miss)
  result.tax = scoreTaxAmount(lines, tokens);

  // ── 7: Line items (proximity clustering, excludes total + tax)
  result.items = extractLineItems(lines, tokens, result.total, result.tax);

  // ── 8: Category
  result.category = guessCategoryFromText(result.vendor, rawText);

  return result;
}

/* ================================================================
   SECTION 10 — SAFE FORM FIELD INJECTION
   Only writes to a field when there is a confident extracted value.
   Null / empty values are left as-is so the accountant can type
   without fighting an incorrect pre-fill.
================================================================ */

function fillFormFromOCR(parsed) {
  // Vendor — only write if non-empty
  if (parsed.vendor && parsed.vendor.length > 0) {
    el('f-vendor').value = parsed.vendor;
  }

  // Total — only write if a confident value was found
  if (parsed.total !== null) {
    el('f-total').value = parsed.total.toFixed(2);
  }

  // Tax — always write (0.00 is the safe fallback from scoreTaxAmount)
  if (parsed.tax !== null) {
    el('f-tax').value = parsed.tax.toFixed(2);
  }

  // Date — only write if detected
  if (parsed.date) {
    el('f-date').value = parsed.date;
  }

  // Category — only write if inferred
  if (parsed.category) {
    const sel = el('f-category');
    for (let i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === parsed.category) {
        sel.selectedIndex = i;
        break;
      }
    }
    // Show suggested action
    const sug = SUGGESTED_ACTIONS[parsed.category];
    if (sug) {
      el('suggested-action-value').textContent = sug;
      el('suggested-action-box').style.display = 'block';
    }
  }
}

/* ================================================================
   SECTION 11 — OCR RESULT UI PANEL
   Renders the extraction result card below the photo drop zone.
   Shows what was extracted, confidence level, and any line items.
   A "Re-read Photo" button triggers one additional OCR pass.
================================================================ */

function showOCRResultPanel(parsed, ocrConfidence, rawText) {
  const confClass = ocrConfidence >= 80 ? 'conf-high'
                  : ocrConfidence >= 50 ? 'conf-med'
                  :                       'conf-low';

  // Compute an internal extraction confidence from how many
  // key fields were successfully found
  const fieldsFound  = [parsed.vendor, parsed.total, parsed.date].filter(Boolean).length;
  const extractScore = Math.round((fieldsFound / 3) * 100);
  const extractClass = extractScore >= 80 ? 'conf-high'
                     : extractScore >= 50 ? 'conf-med'
                     :                      'conf-low';

  const itemsHTML = parsed.items.length
    ? `
      <div class="line-items-section">
        <div class="line-items-title">Detected Line Items</div>
        ${parsed.items.map(it => `
          <div class="line-item-row">
            <span class="line-item-name">${escapeHTML(it.name)}</span>
            <span class="line-item-qty">x${it.qty}</span>
            <span class="line-item-price">${formatMoney(it.price)}</span>
          </div>
        `).join('')}
      </div>
    ` : `<div style="margin-top:8px;font-size:12px;color:var(--muted);">No line items detected. Add them manually below.</div>`;

  const fieldRows = [
    parsed.vendor               ? ['Vendor',   escapeHTML(parsed.vendor)]           : null,
    parsed.total !== null        ? ['Total',    formatMoney(parsed.total)]            : null,
    parsed.tax   !== null        ? ['Tax',      formatMoney(parsed.tax)]              : null,
    parsed.date                 ? ['Date',     formatDate(parsed.date)]              : null,
    parsed.category             ? ['Category', escapeHTML(parsed.category)]          : null,
  ].filter(Boolean);

  // Warning if extraction confidence is low
  const warningHTML = extractScore < 50
    ? `<div style="margin-top:10px;padding:8px 11px;background:#fff8ee;border:1px solid #e0c888;border-radius:7px;font-size:11px;color:#b9822e;font-weight:600;">
         Low extraction confidence. Please verify all fields manually before submitting.
       </div>`
    : '';

  el('ocr-result-panel').innerHTML = `
    <div class="ocr-data-panel" style="margin-bottom:14px;">
      <div class="ocr-panel-header">
        <div class="ocr-panel-dot"></div>
        <div class="ocr-panel-title">OCR Extraction Result</div>
        <div class="ocr-confidence ${confClass}">OCR ${ocrConfidence}%</div>
      </div>

      <div class="ocr-fields-grid">
        ${fieldRows.map(([label, val]) => `
          <div class="ocr-field">
            <div class="ocr-field-label">${label}</div>
            <div class="ocr-field-value">${val}</div>
          </div>
        `).join('')}
        <div class="ocr-field">
          <div class="ocr-field-label">Extraction Quality</div>
          <div class="ocr-field-value">
            <span class="ocr-confidence ${extractClass}" style="font-size:11px;">
              ${extractScore}% (${fieldsFound}/3 fields)
            </span>
          </div>
        </div>
      </div>

      ${itemsHTML}
      ${warningHTML}

      <div style="margin-top:10px;display:flex;gap:7px;flex-wrap:wrap;">
        <button class="btn btn-outline btn-sm" type="button" onclick="rerunOCR()">Re-read Photo</button>
      </div>
    </div>
  `;
}
/* ================================================================
   SUBMIT RECEIPT
================================================================ */
function submitReceipt() {
  if (!selectedJob) { toast('Please select a job first.', 'warning'); return; }

  const vendor   = el('f-vendor').value.trim();
  const total    = parseFloat(el('f-total').value) || 0;
  const tax      = parseFloat(el('f-tax').value)   || 0;
  const date     = el('f-date').value || todayISO();
  const category = el('f-category').value || guessCategoryFromText(vendor, '') || 'Materials';
  const notes    = el('f-notes').value.trim();

  if (!vendor && !photoDataUrl) {
    toast('Please add a photo or enter a vendor name.', 'warning');
    return;
  }

  // Collect line items from manual inputs + any not-yet-saved values
  const finalItems = lineItems
    .filter(it => it.name)
    .map(it => ({ name: it.name, qty: +it.qty || 1, price: parseFloat(it.price) || 0 }));

  // Duplicate check (silent — flag only, does not block)
  const isDuplicate = receipts.some(r =>
    r.vendor === vendor &&
    Math.abs((+r.total || 0) - total) < 0.02 &&
    r.date === date
  );

  const newReceipt = {
    id:          genId(),
    sub:         currentUser.name,
    vendor:      vendor || 'Pending',
    date,
    total,
    tax,
    job:         selectedJob,
    category,
    confidence:  photoDataUrl ? 72 : 50,
    notes,
    status:      'pending',
    createdAt:   nowString(),
    approvedBy:  '',  approvedAt:  '',
    editedBy:    '',  editedAt:    '',
    cancelledBy: '',  cancelledAt: '',
    dupFlag:     isDuplicate,
    photo:       photoDataUrl || '',
    desc:        `${category} receipt from ${vendor || 'unknown vendor'} for the ${selectedJob} job.`,
    items:       finalItems,
    events:      [`Submitted by ${currentUser.name} \u2014 ${nowString()}`],
  };

  receipts.unshift(newReceipt);
  saveReceipts();
  updatePendingBadge();

  sendPushNotification(
    'New Receipt Submitted',
    `${newReceipt.vendor} \u2014 ${formatMoney(total)} is ready for review.`
  );

  showSubmitSuccessScreen(newReceipt);
}

function showSubmitSuccessScreen(r) {
  el('submit-form-card').style.display = 'none';
  const ss = el('submit-success');
  ss.classList.add('active');

  el('success-subtitle').textContent = `Submitted under "${r.job}" and sent for accountant review.`;

  el('success-detail-box').innerHTML = [
    ['Vendor',    r.vendor],
    ['Total',     formatMoney(r.total)],
    ['Tax',       r.tax ? formatMoney(r.tax) : '\u2014'],
    ['Date',      formatDate(r.date)],
    ['Job',       r.job],
    ['Category',  r.category],
    ['Line Items', r.items.length ? r.items.length + ' item(s)' : 'None entered'],
  ].map(([k, v]) => `
    <div class="success-row">
      <span class="success-key">${k}</span>
      <span class="success-val">${escapeHTML(String(v))}</span>
    </div>
  `).join('');

  // Scroll back to top so user sees the success screen
  window.scrollTo(0, 0);
  el('pg-submit') && el('pg-submit').scrollTo(0, 0);
}

function resetSubmitForm() {
  // Reset all state
  photoDataUrl = null;
  selectedJob  = null;
  lineItems    = [];

  // Reset photo UI
  el('photo-preview-wrap').style.display = 'none';
  el('drop-zone-idle').style.display = 'block';
  el('file-input').value = '';
  el('ocr-result-panel').innerHTML = '';
  el('suggested-action-box').style.display = 'none';

  // Reset form fields
  el('f-vendor').value = '';
  el('f-total').value  = '';
  el('f-tax').value    = '';
  el('f-notes').value  = '';
  el('f-category').selectedIndex = 0;
  el('f-date').value   = todayISO();

  // Show form, hide success
  el('submit-form-card').style.display = 'block';
  el('submit-success').classList.remove('active');

  renderSubmitPage();
}

/* ================================================================
   SCHEDULE
================================================================ */
function renderSchedule() {
  const isAdminUser = isAdmin();
  const todayStr = todayISO();

  // Admin panel visibility
  const adminCard = el('schedule-admin-card');
  if (adminCard) adminCard.style.display = isAdminUser ? 'block' : 'none';

  // Populate job select for admin
  if (isAdminUser) {
    el('sched-job-select').innerHTML = JOBS.map(j => `<option>${escapeHTML(j)}</option>`).join('');
    if (!el('sched-date').value) el('sched-date').value = todayStr;
  }

  // Today's jobs card — visible to all
  const todayJobs = schedule.filter(s => s.date === todayStr);
  el('today-date-label').textContent = formatDate(todayStr);
  el('today-jobs-body').innerHTML = todayJobs.length
    ? todayJobs.map(s => `
        <div style="padding:10px 12px;background:var(--cream);border-radius:8px;margin-bottom:6px;font-weight:700;font-size:15px;color:var(--ink);">
          ${escapeHTML(s.job)}
        </div>
      `).join('')
    : '<p style="font-size:13px;color:var(--muted);">No jobs scheduled for today.</p>';

  // Month label
  el('month-label').textContent = `${MONTH_NAMES[schedMonth]} ${schedYear}`;

  // Build calendar rows for each day in this month
  const daysInMonth = new Date(schedYear, schedMonth + 1, 0).getDate();
  const calEl = el('schedule-calendar');
  calEl.innerHTML = '';

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${schedYear}-${String(schedMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dayJobs = schedule.filter(s => s.date === dateStr);
    const isToday = dateStr === todayStr;
    const dayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(dateStr + 'T12:00:00').getDay()];

    const row = document.createElement('div');
    row.className = 'schedule-day-row' + (isToday ? ' is-today' : '');
    row.innerHTML = `
      <div class="sched-date-cell">
        <div class="sched-date-main">${MONTH_NAMES[schedMonth].slice(0, 3)} ${d}</div>
        <div class="sched-date-day">${dayName}</div>
      </div>
      <div class="sched-jobs-cell">
        ${dayJobs.length
          ? dayJobs.map(s => `<span class="sched-job-tag">${escapeHTML(s.job)}</span>`).join('')
          : '<span class="sched-empty-label">--</span>'
        }
      </div>
      ${isToday ? '<span class="sched-today-badge">Today</span>' : ''}
      ${isAdminUser && dayJobs.length
        ? `<button class="btn btn-danger btn-sm sched-clear-btn" onclick="clearScheduleDay('${dateStr}')">Clear</button>`
        : ''
      }
    `;
    calEl.appendChild(row);
  }
}

function schedMonthPrev() {
  if (schedMonth === 0) { schedMonth = 11; schedYear--; }
  else schedMonth--;
  renderSchedule();
}
function schedMonthNext() {
  if (schedMonth === 11) { schedMonth = 0; schedYear++; }
  else schedMonth++;
  renderSchedule();
}

function addScheduleEntry() {
  const date = el('sched-date').value;
  const job  = el('sched-job-select').value;
  if (!date) { toast('Please select a date.', 'warning'); return; }
  if (!job)  { toast('Please select a job.', 'warning');  return; }
  if (schedule.find(s => s.date === date && s.job === job)) {
    toast('This job is already scheduled for that date.', 'warning');
    return;
  }
  schedule.push({ date, job });
  saveSchedule();
  const d = new Date(date + 'T12:00:00');
  schedYear  = d.getFullYear();
  schedMonth = d.getMonth();
  renderSchedule();
  toast(`${job} added to ${formatDate(date)}.`, 'success');
}

function clearScheduleDay(date) {
  if (!confirm(`Remove all jobs from ${formatDate(date)}?`)) return;
  schedule = schedule.filter(s => s.date !== date);
  saveSchedule();
  renderSchedule();
  toast('Day cleared.', 'info');
}

/* ================================================================
   SETTINGS
================================================================ */
function renderSettings() {
  // OCR toggle
  applyToggleState('toggle-auto-ocr', settings.autoOCR !== false);
  applyToggleState('toggle-notifs', Notification.permission === 'granted');
  applyToggleState('toggle-use-claude', settings.useClaude === true);

  // Load Claude key into the input (masked — type=password hides it)
  const keyInput = el('claude-api-key-input');
  if (keyInput && claudeApiKey) {
    keyInput.value = claudeApiKey;
    showApiKeyStatus('saved', 'Key loaded');
  }

  // Jobs list
  renderJobsList();

  // Account admin (owner and accountant only)
  const adminCard = el('account-admin-card');
  const schedCard = el('schedule-settings-card');
  if (adminCard) adminCard.style.display = isAdmin() ? 'block' : 'none';
  if (schedCard) schedCard.style.display = isAdmin() ? 'block' : 'none';

  if (isAdmin()) {
    renderUsersTable();
    renderScheduleSummary();
  }
}

/* ── Claude API key management ── */
function saveClaudeApiKey() {
  const input = el('claude-api-key-input');
  if (!input) return;
  const key = input.value.trim();

  if (!key) {
    showApiKeyStatus('error', 'Enter a key first');
    return;
  }
  if (!key.startsWith('sk-ant-') && key.length < 20) {
    showApiKeyStatus('error', 'Key format appears invalid');
    return;
  }

  claudeApiKey = key;
  storage.set(KEYS.claudeKey, key);
  showApiKeyStatus('saved', 'Key saved');
  toast('Claude API key saved to localStorage.', 'success');
}

function clearClaudeApiKey() {
  claudeApiKey = '';
  storage.del(KEYS.claudeKey);
  const input = el('claude-api-key-input');
  if (input) input.value = '';
  // Disable Claude toggle too
  settings.useClaude = false;
  saveSettings();
  applyToggleState('toggle-use-claude', false);
  showApiKeyStatus('cleared', 'Key removed');
  toast('Claude API key cleared.', 'info');
}

function showApiKeyStatus(type, message) {
  const badge = el('api-key-status');
  if (!badge) return;
  badge.textContent = message;
  badge.className = 'api-key-status ' + type;
  // Auto-hide after 4 seconds
  clearTimeout(badge._timer);
  badge._timer = setTimeout(() => { badge.className = 'api-key-status'; }, 4000);
}

function toggleClaudeKeyVisibility() {
  const input  = el('claude-api-key-input');
  const button = el('claude-key-toggle');
  if (!input || !button) return;
  if (input.type === 'password') {
    input.type = 'text';
    button.textContent = 'Hide';
  } else {
    input.type = 'password';
    button.textContent = 'Show';
  }
}

function renderJobsList() {
  const container = el('jobs-list-settings');
  if (!container) return;
  container.innerHTML = JOBS.map((job, i) => `
    <div style="display:flex;align-items:center;gap:7px;padding:6px 10px;background:var(--cream);border-radius:7px;font-size:13px;font-weight:500;">
      <span style="flex:1;">${escapeHTML(job)}</span>
      <button class="btn btn-danger btn-sm" style="padding:3px 9px;font-size:11px;" onclick="removeJob(${i})">Remove</button>
    </div>
  `).join('');
}

function addJob() {
  const input = el('new-job-input');
  const name  = input.value.trim();
  if (!name) return;
  if (JOBS.includes(name)) { toast('Job already exists.', 'warning'); return; }
  JOBS.push(name);
  saveJobs();
  input.value = '';
  renderJobsList();
  toast(`"${name}" added to jobs.`, 'success');
}

function removeJob(i) {
  if (!confirm(`Remove job "${JOBS[i]}"?`)) return;
  JOBS.splice(i, 1);
  saveJobs();
  renderJobsList();
}

/* ── User management ── */
function renderUsersTable() {
  const tbody = el('users-table-body');
  if (!tbody) return;

  tbody.innerHTML = users.map(u => `
    <tr>
      <td style="font-weight:600;">${escapeHTML(u.name)}</td>
      <td>${escapeHTML(u.username)}</td>
      <td><span class="role-tag">${escapeHTML(u.role)}</span></td>
      <td>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          ${canEditUser(u)
            ? `<button class="btn btn-outline btn-sm" style="padding:4px 9px;font-size:11px;" onclick="editUser('${escapeHTML(u.id)}')">Edit</button>`
            : ''}
          ${canDeleteUser(u)
            ? `<button class="btn btn-danger btn-sm" style="padding:4px 9px;font-size:11px;" onclick="deleteUser('${escapeHTML(u.id)}')">Delete</button>`
            : ''}
        </div>
      </td>
    </tr>
  `).join('');
}

function canEditUser(u) {
  if (isOwner()) return true;
  if (currentUser.role === 'accountant') return u.role === 'worker';
  return false;
}
function canDeleteUser(u) {
  if (isOwner()) return u.id !== currentUser.id;
  if (currentUser.role === 'accountant') return u.role === 'worker';
  return false;
}

function editUser(id) {
  const u = users.find(u => u.id === id);
  if (!u) return;
  if (currentUser.role === 'accountant' && u.role === 'owner') {
    toast('Accountants cannot edit the owner account.', 'error');
    return;
  }
  const newName  = prompt('Full name:', u.name);
  if (!newName) return;
  const newUser  = prompt('Username:', u.username);
  if (!newUser) return;
  const newPass  = prompt('New password (leave blank to keep current):', '');
  let newRole    = u.role;
  if (isOwner() && u.id !== currentUser.id) {
    const r = prompt('Role (worker / accountant / owner):', u.role);
    if (r && ['worker', 'accountant', 'owner'].includes(r)) newRole = r;
  }
  users = users.map(uu => uu.id !== id ? uu : {
    ...uu,
    name:     newName.trim(),
    username: newUser.trim().toLowerCase(),
    password: newPass || uu.password,
    role:     newRole,
  });
  saveUsers();
  renderUsersTable();
  toast('User updated.', 'success');
}

function deleteUser(id) {
  const u = users.find(u => u.id === id);
  if (!u) return;
  if (!confirm(`Delete user "${u.name}"? This cannot be undone.`)) return;
  users = users.filter(u => u.id !== id);
  saveUsers();
  renderUsersTable();
  toast('User deleted.', 'info');
}

function addUser() {
  const name     = el('new-user-name').value.trim();
  const username = el('new-user-username').value.trim().toLowerCase();
  const password = el('new-user-password').value;
  const role     = el('new-user-role').value;

  if (!name || !username || !password) { toast('Please fill in all fields.', 'warning'); return; }
  if (users.find(u => u.username === username)) { toast('Username already exists.', 'error'); return; }
  if (!isOwner() && (role === 'owner' || role === 'accountant')) {
    toast('Only the Owner can assign owner or accountant roles.', 'error');
    return;
  }

  users.push({ id: genId(), name, username, password, role });
  saveUsers();

  el('new-user-name').value     = '';
  el('new-user-username').value = '';
  el('new-user-password').value = '';
  el('new-user-role').selectedIndex = 0;

  renderUsersTable();
  toast(`User "${name}" registered.`, 'success');
}

function changeOwnPassword() {
  const current = el('cp-current').value;
  const newPw   = el('cp-new').value;

  if (!current || !newPw) { toast('Please fill in both fields.', 'warning'); return; }
  if (currentUser.password !== current) { toast('Current password is incorrect.', 'error'); return; }
  if (newPw.length < 4) { toast('New password must be at least 4 characters.', 'warning'); return; }

  users = users.map(u => u.id === currentUser.id ? { ...u, password: newPw } : u);
  currentUser.password = newPw;
  saveUsers();

  // Update session
  const sd = { uid: currentUser.id, username: currentUser.username, password: newPw };
  storage.set(KEYS.session, sd);

  el('cp-current').value = '';
  el('cp-new').value     = '';
  toast('Password updated successfully.', 'success');
}

/* ── Schedule summary in settings ── */
function renderScheduleSummary() {
  const container = el('schedule-summary');
  if (!container) return;
  const upcoming = schedule
    .filter(s => s.date >= todayISO())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);

  container.innerHTML = upcoming.length
    ? upcoming.map(s => `
        <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #f0ece3;font-size:13px;">
          <span style="font-weight:600;">${escapeHTML(s.job)}</span>
          <span style="color:var(--muted);">${formatDate(s.date)}</span>
        </div>
      `).join('')
    : '<p style="font-size:12px;color:var(--muted);">No upcoming schedule entries.</p>';
}

/* ── Toggle helpers ── */
function toggleSetting(key, btn) {
  settings[key] = !settings[key];
  btn.classList.toggle('on', settings[key]);
  saveSettings();
}

function applyToggleState(id, state) {
  const btn = el(id);
  if (btn) btn.classList.toggle('on', !!state);
}

async function requestNotificationPermission(btn) {
  if (!('Notification' in window)) { toast('Notifications are not supported in this browser.', 'warning'); return; }
  if (Notification.permission === 'granted') {
    toast('Notifications are already enabled. Disable them in your browser settings.', 'info');
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm === 'granted') {
    btn.classList.add('on');
    toast('Notifications enabled.', 'success');
  } else {
    toast('Notifications were blocked by the browser.', 'warning');
  }
}

/* ================================================================
   EXPORT FUNCTIONS
================================================================ */
function exportCSV() {
  const list = receipts.filter(r => r.status === 'approved');
  if (!list.length) { toast('No approved receipts to export.', 'warning'); return; }

  const headers = ['ID','Worker','Vendor','Date','Total','Tax','Job','Category','Notes','Description','Items','Approved By','Approved At','Submitted At','Confidence %'];
  const rows = list.map(r => [
    r.id, r.sub, r.vendor, r.date, r.total, r.tax, r.job, r.category,
    r.notes, r.desc,
    (r.items || []).map(it => `${it.name} x${it.qty} @ $${it.price}`).join('; '),
    r.approvedBy, r.approvedAt, r.createdAt, r.confidence,
  ]);

  const csv = [headers, ...rows]
    .map(row => row.map(v => `"${String(v || '').replace(/"/g, '""')}"`).join(','))
    .join('\n');

  downloadFile(csv, 'text/csv', `SVL_Receipts_${todayISO()}.csv`);
  toast('CSV exported.', 'success');
}

function exportDOC() {
  const list = receipts.filter(r => r.status === 'approved');
  if (!list.length) { toast('No approved receipts to export.', 'warning'); return; }

  const byJob = {};
  list.forEach(r => { if (!byJob[r.job]) byJob[r.job] = []; byJob[r.job].push(r); });

  let grand = 0;
  let html = `
    <html><head><meta charset="utf-8"/>
    <title>SVL Receipt Report</title>
    <style>
      body { font-family: Calibri, Arial, sans-serif; margin: 36px; color: #172025; font-size: 13px; }
      h1   { font-size: 22px; font-family: Georgia, serif; margin-bottom: 4px; }
      h2   { font-size: 15px; font-family: Georgia, serif; margin: 22px 0 8px; border-bottom: 2px solid #253038; padding-bottom: 4px; }
      .meta { color: #65717a; font-size: 11px; margin-bottom: 20px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 12px; }
      th  { background: #253038; color: #fff; padding: 6px 8px; text-align: left; }
      td  { padding: 5px 8px; border-bottom: 1px solid #e0d8c8; }
      tr:nth-child(even) td { background: #f7f5f0; }
      .total td { font-weight: 700; border-top: 2px solid #253038; }
      .grand { text-align: right; font-size: 16px; font-weight: 700; border-top: 2px solid #253038; padding-top: 10px; margin-top: 8px; }
    </style>
    </head><body>
    <h1>SVL Receipt Archives</h1>
    <div class="meta">Sammy's Visionary Landscape &nbsp;&middot;&nbsp; Approved Receipts Report &nbsp;&middot;&nbsp; ${new Date().toLocaleDateString('en-US', { dateStyle: 'long' })}</div>
  `;

  Object.entries(byJob).sort(([a], [b]) => a.localeCompare(b)).forEach(([job, rows]) => {
    const jobTotal = rows.reduce((s, r) => s + (+r.total || 0), 0);
    const jobTax   = rows.reduce((s, r) => s + (+r.tax   || 0), 0);
    grand += jobTotal;
    html += `<h2>${escapeHTML(job)} &mdash; ${formatMoney(jobTotal)}</h2>
    <table><thead><tr><th>Date</th><th>Vendor</th><th>Category</th><th>Worker</th><th>Tax</th><th>Total</th><th>Notes</th></tr></thead><tbody>`;
    rows.forEach(r => {
      html += `<tr>
        <td>${formatDate(r.date)}</td>
        <td>${escapeHTML(r.vendor)}</td>
        <td>${escapeHTML(r.category)}</td>
        <td>${escapeHTML(r.sub)}</td>
        <td>${formatMoney(r.tax)}</td>
        <td>${formatMoney(r.total)}</td>
        <td>${escapeHTML(r.notes)}</td>
      </tr>`;
      if (r.items && r.items.length) {
        html += `<tr><td colspan="7" style="padding:2px 8px 6px 20px;font-size:11px;color:#65717a;">
          Items: ${r.items.map(it => `${escapeHTML(it.name)} x${it.qty} @ ${formatMoney(it.price)}`).join(' &middot; ')}
        </td></tr>`;
      }
    });
    html += `<tr class="total"><td colspan="4">Job Total</td><td>${formatMoney(jobTax)}</td><td>${formatMoney(jobTotal)}</td><td></td></tr>`;
    html += '</tbody></table>';
  });

  html += `<div class="grand">Grand Total: ${formatMoney(grand)}</div></body></html>`;
  downloadFile(html, 'application/vnd.ms-word;charset=utf-8', `SVL_Report_${todayISO()}.doc`);
  toast('DOC report exported.', 'success');
}

function exportJSON() {
  const backup = {
    exportedAt: new Date().toISOString(),
    version:    'svl_v6',
    receipts,
    schedule,
    // Exclude passwords from export for privacy
    users: users.map(u => ({ ...u, password: '[redacted]' })),
  };
  downloadFile(JSON.stringify(backup, null, 2), 'application/json', `SVL_Backup_${todayISO()}.json`);
  toast('JSON backup exported.', 'success');
}

function printReport() {
  const list = receipts.filter(r => r.status === 'approved');
  if (!list.length) { toast('No approved receipts to print.', 'warning'); return; }

  const byJob = {};
  list.forEach(r => { if (!byJob[r.job]) byJob[r.job] = []; byJob[r.job].push(r); });
  let grand = 0;

  let html = `
    <html><head><meta charset="utf-8"/><title>SVL Print Report</title>
    <style>
      * { box-sizing: border-box; }
      body { font-family: Georgia, serif; margin: 32px; color: #172025; font-size: 12px; }
      h1 { font-size: 20px; margin-bottom: 3px; }
      h2 { font-size: 14px; margin: 20px 0 7px; border-bottom: 1.5px solid #253038; padding-bottom: 3px; }
      .meta { color: #65717a; font-size: 11px; margin-bottom: 16px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
      th { text-align: left; font-size: 10px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; border-bottom: 1.5px solid #253038; padding: 4px 6px; }
      td { padding: 4px 6px; border-bottom: 1px solid #e0d8c8; font-size: 11px; }
      .total td { font-weight: 700; }
      .grand { text-align: right; font-size: 15px; font-weight: 700; border-top: 2px solid #253038; padding-top: 9px; margin-top: 8px; }
    </style></head><body>
    <h1>SVL Receipt Archives &mdash; Approved Report</h1>
    <div class="meta">Sammy's Visionary Landscape &nbsp;&middot;&nbsp; ${new Date().toLocaleDateString('en-US', { dateStyle: 'long' })}</div>
  `;

  Object.entries(byJob).sort(([a], [b]) => a.localeCompare(b)).forEach(([job, rows]) => {
    const jt = rows.reduce((s, r) => s + (+r.total || 0), 0);
    const jx = rows.reduce((s, r) => s + (+r.tax   || 0), 0);
    grand += jt;
    html += `<h2>${escapeHTML(job)} &mdash; ${formatMoney(jt)}</h2>
    <table><thead><tr><th>Date</th><th>Vendor</th><th>Category</th><th>Worker</th><th>Tax</th><th>Amount</th></tr></thead><tbody>`;
    rows.forEach(r => {
      html += `<tr>
        <td>${formatDate(r.date)}</td><td>${escapeHTML(r.vendor)}</td>
        <td>${escapeHTML(r.category)}</td><td>${escapeHTML(r.sub)}</td>
        <td>${formatMoney(r.tax)}</td><td>${formatMoney(r.total)}</td>
      </tr>`;
    });
    html += `<tr class="total"><td colspan="4">Total</td><td>${formatMoney(jx)}</td><td>${formatMoney(jt)}</td></tr>`;
    html += '</tbody></table>';
  });

  html += `<div class="grand">Grand Total: ${formatMoney(grand)}</div></body></html>`;

  const pw = window.open('', '_blank');
  if (!pw) { toast('Please allow pop-ups to print.', 'warning'); return; }
  pw.document.write(html);
  pw.document.close();
  setTimeout(() => pw.print(), 500);
}

function importJSON() { el('json-import-input').click(); }

function handleJSONImport(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const data = JSON.parse(ev.target.result);
      if (data.receipts && Array.isArray(data.receipts)) {
        receipts = data.receipts;
        saveReceipts();
        updatePendingBadge();
        toast(`Imported ${receipts.length} receipts.`, 'success');
        renderDashboard();
      } else {
        toast('Invalid backup file — no receipts array found.', 'error');
      }
    } catch {
      toast('Could not parse the file. Make sure it is a valid JSON backup.', 'error');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

function clearAllData() {
  if (!confirm('Delete ALL receipts from this device? This cannot be undone.')) return;
  receipts = [];
  saveReceipts();
  updatePendingBadge();
  toast('All receipt data cleared.', 'info');
  renderDashboard();
}

function downloadFile(data, mimeType, filename) {
  const blob = new Blob([data], { type: mimeType });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/* ================================================================
   APPLICATION BOOT
================================================================ */
document.addEventListener('DOMContentLoaded', () => {
  loadAllData();

  if (!tryAutoLogin()) {
    el('screen-login').classList.add('active');
  }
});
