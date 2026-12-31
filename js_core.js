function safeStorageGet(key, fallbackVal = '') {
try { const v = window.localStorage.getItem(key); return v === null ? fallbackVal : v; } catch (e) { return fallbackVal; }
}
function safeStorageSet(key, val) {
try { window.localStorage.setItem(key, val); } catch (e) {}
}
const SOMBREROS_STORAGE_KEY = 'sombreros_app_v32_state';
const SOMBREROS_CLOUD_URL_KEY = 'sombreros_cloud_webapp_url';
let cloudWebAppUrl = safeStorageGet(SOMBREROS_CLOUD_URL_KEY, null) || '';
let isCloudSyncInProgress = false;
let lastCloudSyncTimestamp = 0;
let cloudSyncDebounceTimer = null;
/* =========================================================================
 * ZERO-TRUST AUTH, DEVICE PAIRING, 12-HOUR SHIFT SESSIONS & SECURE API FETCH
 * ========================================================================= */
const SOMBREROS_SETUP_KEY_STORAGE = 'sombreros_store_setup_key_v1';
const SOMBREROS_SESSION_STORAGE = 'sombreros_auth_session_v1';
const SOMBREROS_DEVICE_ID_STORAGE = 'sombreros_device_id_v1';
const SOMBREROS_PIN_HINT_STORAGE = 'sombreros_pin_hint_cache_v1';
let _pinVerifyInFlight = false;

function computeSaltedPinHintHash_(pinStr) {
  const raw = getStoreSetupKey() + '::smbr_v1::' + String(pinStr || '').trim();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + i * 31);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return ((h1 >>> 0).toString(36) + '_' + (h2 >>> 0).toString(36));
}

function getCachedPinHintMap_() {
  try {
    const raw = safeStorageGet(SOMBREROS_PIN_HINT_STORAGE, '');
    if (raw) {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === 'object') return obj;
    }
  } catch (e) {}
  return {};
}

function saveCachedPinHint_(pinStr, user, role) {
  if (!pinStr || !user || role === 'temp_stock_count') return;
  try {
    const map = getCachedPinHintMap_();
    const h = computeSaltedPinHintHash_(pinStr);
    // Remove any older hash belonging to this same user so PIN changes don't leave stale entries
    Object.keys(map).forEach(k => {
      if (map[k] && map[k].user === user && k !== h) delete map[k];
    });
    map[h] = { user: String(user), role: String(role || 'cashier'), cachedAt: Date.now() };
    safeStorageSet(SOMBREROS_PIN_HINT_STORAGE, JSON.stringify(map));
  } catch (e) {}
}

function removeCachedPinHint_(pinStr) {
  if (!pinStr) return;
  try {
    const map = getCachedPinHintMap_();
    const h = computeSaltedPinHintHash_(pinStr);
    if (map[h]) {
      delete map[h];
      safeStorageSet(SOMBREROS_PIN_HINT_STORAGE, JSON.stringify(map));
    }
  } catch (e) {}
}

function clearAllCachedPinHints_() {
  try { window.localStorage.removeItem(SOMBREROS_PIN_HINT_STORAGE); } catch (e) {
    safeStorageSet(SOMBREROS_PIN_HINT_STORAGE, '');
  }
}

function lookupCachedPinHint_(pinStr) {
  try {
    const map = getCachedPinHintMap_();
    const hit = map[computeSaltedPinHintHash_(pinStr)];
    if (hit && hit.user && hit.role !== 'temp_stock_count') return hit;
  } catch (e) {}
  return null;
}

function setPinKeypadBusyUI_(isBusy) {
  const kp = document.querySelector('#pin-keypad-wrap .pin-keypad');
  if (kp) {
    kp.style.opacity = isBusy ? '0.52' : '';
    kp.style.pointerEvents = isBusy ? 'none' : '';
  }
}

function getOrCreateSombrerosDeviceId() {
  let id = safeStorageGet(SOMBREROS_DEVICE_ID_STORAGE, '');
  if (!id) {
    id = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
    safeStorageSet(SOMBREROS_DEVICE_ID_STORAGE, id);
  }
  return id;
}

function getStoreSetupKey() {
  return String(safeStorageGet(SOMBREROS_SETUP_KEY_STORAGE, '') || '').trim();
}

function setStoreSetupKey(k) {
  safeStorageSet(SOMBREROS_SETUP_KEY_STORAGE, String(k || '').trim());
}

function getStoredAuthSession() {
  try {
    const raw = safeStorageGet(SOMBREROS_SESSION_STORAGE, '');
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !obj.token || !obj.user) return null;
    if (Number(obj.expiresAt || 0) <= Date.now()) {
      clearStoredAuthSession();
      return null;
    }
    return obj;
  } catch (e) {
    return null;
  }
}

function saveStoredAuthSession(sessObj) {
  try {
    const isTemp = Boolean(sessObj && (sessObj.isTempAdminPin || sessObj.role === 'temp_stock_count'));
    safeStorageSet(SOMBREROS_SESSION_STORAGE, JSON.stringify({
      token: String(sessObj.token || ''),
      user: String(sessObj.user || ''),
      role: isTemp ? 'temp_stock_count' : String(sessObj.role || 'cashier'),
      isTempAdminPin: isTemp,
      allowedView: isTemp ? 'store-stock-count' : '*',
      issuedAt: Number(sessObj.issuedAt || Date.now()),
      expiresAt: Number(sessObj.expiresAt || (Date.now() + 12 * 3600 * 1000))
    }));
  } catch (e) {}
}

function isTempStockCountUser() {
  try {
    const s = getStoredAuthSession();
    if (s && (s.role === 'temp_stock_count' || s.isTempAdminPin || s.allowedView === 'store-stock-count')) return true;
  } catch (e) {}
  const cur = String(currentLoggedInUser || '').trim();
  if (!cur) return false;
  if (employeeRoles && employeeRoles[cur] === 'temp_stock_count') return true;
  return cur.indexOf('Temp Admin') === 0 || cur.indexOf('Temp Stock') === 0;
}

function getEffectiveStockCounterDisplayName_() {
  const prev = String(window._sscPreviousCashierName || '').trim();
  const cur = String(currentLoggedInUser || '').trim();
  if (isTempStockCountUser()) {
    return prev ? (prev + ' (Temp Count)') : 'Temp Stock Counter';
  }
  return cur || prev || 'Staff';
}

function applyTempStockScopeUI() {
  const isTemp = isTempStockCountUser();
  const adminCmd = document.getElementById('admin-command-center-wrap');
  const adminPanels = document.getElementById('admin-overview-panels');
  const showAdminCmd = !isTemp && typeof isAdminUser === 'function' && isAdminUser(currentLoggedInUser);
  const showAdminPanels = showAdminCmd && (typeof currentAdminWorkspaceMode === 'undefined' || currentAdminWorkspaceMode === 'admin');
  if (adminCmd) adminCmd.style.display = showAdminCmd ? 'block' : 'none';
  if (adminPanels) adminPanels.style.display = showAdminPanels ? 'block' : 'none';
  const admCtrl = document.getElementById('ssc-admin-controls');
  if (admCtrl) admCtrl.style.display = isTemp ? 'none' : 'flex';
  const counterLabel = getEffectiveStockCounterDisplayName_();
  const rolePill = document.getElementById('ssc-role-pill');
  if (rolePill) {
    rolePill.textContent = isTemp ? (counterLabel + ' · 24h Scoped') : (isAdminUser(currentLoggedInUser) ? 'Admin (Direct Access)' : 'Staff');
  }
  if (isTemp) {
    const hName = document.getElementById('header-user-name');
    const sName = document.getElementById('studio-user-name');
    if (hName) hName.innerText = counterLabel;
    if (sName) sName.innerText = counterLabel;
  }
  document.querySelectorAll('.menu-item, .rail-nav-btn, .menu-quick-pill-btn').forEach(el => {
    const id = el.id || '';
    if (isTemp) {
      const keep = (id === 'nav-store-stock-count' || id === 'rail-store-stock-count');
      if (!keep) el.style.display = 'none';
      else el.style.display = '';
    } else {
      if (el.style.display === 'none') {
        el.style.display = '';
      }
    }
  });
  const sysDet = document.getElementById('menu-admin-system-details');
  if (sysDet) sysDet.style.display = isTemp ? 'none' : '';
}

function clearStoredAuthSession() {
  try { window.localStorage.removeItem(SOMBREROS_SESSION_STORAGE); } catch (e) {
    safeStorageSet(SOMBREROS_SESSION_STORAGE, '');
  }
}

function isDevicePairedForWebHub() {
  return Boolean(cloudWebAppUrl && cloudWebAppUrl.startsWith('http') && getStoreSetupKey().length >= 8);
}

function hasValidWebAuthSession() {
  if (typeof isRunningInsideGoogleAppsScript === 'function' && isRunningInsideGoogleAppsScript()) return true;
  const s = getStoredAuthSession();
  return Boolean(isDevicePairedForWebHub() && s && s.token && Number(s.expiresAt || 0) > Date.now());
}

// Intercept ONLY requests to our own `cloudWebAppUrl` so EVERY call across js_core, js_ops, and js_modules
// automatically carries setupKey + sessionToken inside a CORS-safe POST body (never leaking credentials in URLs)!
(function installSombrerosSecureFetchInterceptor() {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function' || window._sombrerosSecureFetchInstalled) return;
  const _nativeFetch = window.fetch.bind(window);
  window._sombrerosNativeFetch = _nativeFetch;
  window._sombrerosSecureFetchInstalled = true;

  window.fetch = function(resource, init) {
    try {
      const urlStr = typeof resource === 'string' ? resource : (resource && resource.url ? String(resource.url) : '');
      const baseHub = String(cloudWebAppUrl || (window.SOMBREROS_WEBAPP_URL || '') || '').trim();
      const baseClean = baseHub ? baseHub.split('?')[0] : '';

      if (baseClean && urlStr && urlStr.indexOf(baseClean) === 0) {
        const opts = Object.assign({}, init || {});
        const method = String(opts.method || 'GET').toUpperCase();
        const setupKey = getStoreSetupKey();
        const sess = getStoredAuthSession();
        const sessionToken = sess ? sess.token : '';
        let payload = {};

        if (method === 'GET') {
          const parsedUrl = new URL(urlStr, window.location.href);
          parsedUrl.searchParams.forEach((v, k) => { payload[k] = v; });
          if (!payload.action) payload.action = 'getState';
        } else if (typeof opts.body === 'string' && opts.body.trim().startsWith('{')) {
          try { payload = JSON.parse(opts.body); } catch (e) { payload = {}; }
        }

        const isPublicCateringAction = (payload.action === 'getCateringPricing' || payload.action === 'getCateringMatrix' || payload.action === 'cateringMatrix') ||
          (payload.action === 'submitCateringQuote' && typeof isCateringPublicPortalMode !== 'undefined' && isCateringPublicPortalMode);

        if (!isPublicCateringAction) {
          if (setupKey && !payload.setupKey) payload.setupKey = setupKey;
          if (sessionToken && !payload.sessionToken) payload.sessionToken = sessionToken;
        }

        const sentToken = payload.sessionToken || '';
        const secureInit = {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload)
        };

        return _nativeFetch(baseClean, secureInit).then(resp => {
          const origJson = resp.json.bind(resp);
          resp.json = function() {
            return origJson().then(data => {
              if (data && data.authError && !isPublicCateringAction && payload.action !== 'verifyPin' && payload.action !== 'pingDevice' && payload.action !== 'validateSession') {
                if (data.authError === 'SESSION_EXPIRED') {
                  const activeSess = getStoredAuthSession();
                  const activeToken = activeSess ? activeSess.token : '';
                  if (_pinVerifyInFlight || (activeToken && activeToken !== sentToken)) {
                    return data;
                  }
                }
                handleServerAuthRejection(data.authError, data.error);
              }
              return data;
            });
          };
          return resp;
        });
      }
    } catch (wrapErr) {}
    return _nativeFetch(resource, init);
  };
})();

function handleServerAuthRejection(authError, msg) {
  if (authError === 'INVALID_SETUP_KEY') {
    clearStoredAuthSession();
    clearAllCachedPinHints_();
    isUserAuthenticated = false;
    currentLoggedInUser = '';
    if (typeof stopInlineGroceryCamera === 'function') stopInlineGroceryCamera();
    openDevicePairingPanel(msg || 'Store Setup Key changed or invalid. Re-enter Setup Key.');
  } else if (authError === 'SESSION_EXPIRED') {
    if (_pinVerifyInFlight) return;
    clearStoredAuthSession();
    isUserAuthenticated = false;
    currentLoggedInUser = '';
    if (typeof stopInlineGroceryCamera === 'function') stopInlineGroceryCamera();
    openPinLoginOverlay();
    const mEl = document.getElementById('pin-status-msg');
    if (mEl) {
      mEl.style.color = 'var(--amber-zone)';
      mEl.innerText = msg || 'Shift session expired — please enter your 4-digit PIN.';
    }
  } else if (authError === 'FORBIDDEN_TEMP_SCOPE') {
    showInfo(msg || 'This temporary 24-hour PIN is scoped strictly to Store Stock Count.');
    if (typeof openStoreStockCountView === 'function') openStoreStockCountView();
  } else if (authError === 'FORBIDDEN_ADMIN_ONLY') {
    showInfo(msg || 'Admin role required for this action.');
  }
}

function openDevicePairingPanel(statusMsg) {
  const overlay = document.getElementById('pin-login-overlay');
  const pairPanel = document.getElementById('device-pairing-panel');
  const kpWrap = document.getElementById('pin-keypad-wrap');
  const urlInp = document.getElementById('pair-webapp-url-input');
  const keyInp = document.getElementById('pair-setup-key-input');
  const stEl = document.getElementById('pair-status-msg');
  const cancelBtn = document.getElementById('pair-cancel-btn');
  if (overlay) overlay.style.display = 'flex';
  if (pairPanel) pairPanel.style.display = 'block';
  if (kpWrap) kpWrap.style.display = 'none';
  if (urlInp && !urlInp.value) urlInp.value = cloudWebAppUrl || '';
  if (keyInp && !keyInp.value) keyInp.value = getStoreSetupKey() || '';
  if (cancelBtn) cancelBtn.style.display = isDevicePairedForWebHub() ? 'inline-block' : 'none';
  if (stEl) {
    stEl.style.color = statusMsg ? 'var(--amber-zone)' : 'var(--text-muted)';
    stEl.innerText = statusMsg || '';
  }
}

function closeDevicePairingPanelToKeypad() {
  const pairPanel = document.getElementById('device-pairing-panel');
  const kpWrap = document.getElementById('pin-keypad-wrap');
  if (pairPanel) pairPanel.style.display = 'none';
  if (kpWrap) kpWrap.style.display = 'block';
}

async function submitDevicePairingForm() {
  const urlInp = document.getElementById('pair-webapp-url-input');
  const keyInp = document.getElementById('pair-setup-key-input');
  const stEl = document.getElementById('pair-status-msg');
  const btn = document.getElementById('pair-submit-btn');
  const url = String(urlInp ? urlInp.value : '').trim();
  const key = String(keyInp ? keyInp.value : '').trim();

  if (!url || !url.startsWith('http')) {
    if (stEl) { stEl.style.color = 'var(--red-zone)'; stEl.innerText = 'Paste the full Apps Script Web App URL (ends in /exec).'; }
    return;
  }
  if (key.length < 8) {
    if (stEl) { stEl.style.color = 'var(--red-zone)'; stEl.innerText = 'Enter your private Store Setup Key (e.g. SMBR-XXXX-XXXX-XXXX).'; }
    return;
  }
  if (btn) { btn.disabled = true; btn.innerText = 'Verifying Store Key…'; }
  if (stEl) { stEl.style.color = '#38BDF8'; stEl.innerText = 'Connecting securely to Sombreros database…'; }

  try {
    const fn = window._sombrerosNativeFetch || window.fetch;
    const resp = await fn(url.split('?')[0], {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'pingDevice', setupKey: key })
    });
    const res = await resp.json();
    if (res && res.ok) {
      cloudWebAppUrl = url.split('?')[0];
      safeStorageSet(SOMBREROS_CLOUD_URL_KEY, cloudWebAppUrl);
      setStoreSetupKey(key);
      const setUrlInp = document.getElementById('cloud-webapp-url-input');
      if (setUrlInp) setUrlInp.value = cloudWebAppUrl;
      closeDevicePairingPanelToKeypad();
      updatePinCloudSyncPillUI('✓ Device paired · Enter 4-digit PIN', 'ok');
      const mEl = document.getElementById('pin-status-msg');
      if (mEl) { mEl.style.color = 'var(--green-zone)'; mEl.innerText = 'Device paired securely! Enter your 4-digit POS PIN.'; }
    } else {
      if (stEl) {
        stEl.style.color = 'var(--red-zone)';
        stEl.innerText = (res && res.error) ? res.error : 'Setup Key rejected. Run showStorePairingInfo() in Apps Script to check your key.';
      }
    }
  } catch (err) {
    if (stEl) { stEl.style.color = 'var(--red-zone)'; stEl.innerText = 'Could not reach Apps Script URL. Verify deployment is live ("Anyone").'; }
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = 'Connect Store Device ✓'; }
  }
}

async function verifyPinAgainstServer(pinStr, extraOpts) {
  const url = String(cloudWebAppUrl || '').split('?')[0];
  const setupKey = getStoreSetupKey();
  if (!url || !setupKey) {
    return { ok: false, authError: 'INVALID_SETUP_KEY', error: 'Device not paired yet.' };
  }
  try {
    const fn = window._sombrerosNativeFetch || window.fetch;
    const body = Object.assign({
      action: 'verifyPin',
      setupKey: setupKey,
      pin: String(pinStr || '').trim(),
      deviceId: getOrCreateSombrerosDeviceId()
    }, extraOpts || {});
    const resp = await fn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    });
    return await resp.json();
  } catch (err) {
    return { ok: false, error: 'Network error contacting server. Check Wi-Fi and try again.' };
  }
}

function processAutoPairingFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search || '');
    const pHub = (params.get('hub') || '').trim();
    const pKey = (params.get('key') || params.get('setupKey') || '').trim();
    if (pHub && pHub.startsWith('http')) {
      cloudWebAppUrl = pHub.split('?')[0];
      safeStorageSet(SOMBREROS_CLOUD_URL_KEY, cloudWebAppUrl);
    }
    if (pKey && pKey.length >= 8) {
      setStoreSetupKey(pKey);
    }
    if (pHub || pKey) {
      const cleanUrl = window.location.pathname + (params.get('mode') ? ('?mode=' + encodeURIComponent(params.get('mode'))) : '');
      window.history.replaceState({}, document.title, cleanUrl);
    }
  } catch (e) {}
}

setInterval(function() {
  if (typeof isRunningInsideGoogleAppsScript === 'function' && isRunningInsideGoogleAppsScript()) return;
  if (!isUserAuthenticated || _pinVerifyInFlight) return;
  const sess = getStoredAuthSession();
  if (!sess || Number(sess.expiresAt || 0) <= Date.now()) {
    handleServerAuthRejection('SESSION_EXPIRED', 'Your shift session has ended. Enter your 4-digit PIN to continue.');
  }
}, 60000);


let currentLang = 'en';
const i18nDict = {
en: {
nav_home: 'Home Dashboard',
sec_boh: 'Kitchen & Back of House',
nav_count: 'Daily Inventory Count',
nav_order: 'Kitchen Order Form',
sec_foh: 'Front of House / Cashier',
nav_foh_veggies: 'Cashier Veggie Order',
sec_single: 'Single-Use & Supplies Count',
nav_foh_single: 'FOH Supplies (Order / Count)',
nav_cashout: 'End-of-Day Cash-Out',
rail_cashout: 'Cash-Out',
nav_expiration: 'Expiration Control',
rail_expiration: 'Expiry',
nav_boh_single: 'BOH Supplies (Order / Count)',
nav_recipes: 'House Recipes',
rail_recipes: 'Recipes',
sec_team: 'Team & Operations',
nav_training: 'Shift Checklists',
nav_video_guides: 'Video Training Guides',
nav_feedback: 'Team Feedback & Bottlenecks',
nav_schedule: 'Staff Schedule',
nav_checklist_history: 'Checklist History & Audit',
rail_chk_history: 'Chk Log',
nav_history: 'Orders & Receiving Hub',
nav_settings: 'App Settings',
btn_start_daily_count: 'Start Daily Count',
btn_manual_supplier_order: 'Manual Supplier Order',
home_live_stew_status: 'Live Kitchen Production Status (Proteins | Beans | Rice | Tamales)',
count_meats_header: 'Count Prepared Proteins, Beans, Rice & Tamales',
sauces_ref_title: 'House Production Sauces Reference (Tap to View)',
sauces_ref_sub: 'View Only • Not Counted',
btn_switch_staff_pin: 'Switch Staff PIN (Shared Tablet)',
training_header: 'SHIFT TO-DO LISTS & CHECKLISTS',
video_guides_header: 'VIDEO TRAINING GUIDES',
video_guides_sub: 'Step-by-step training videos and chapter timestamps for kitchen and cashier procedures.',
training_sub: 'Separated Kitchen (Weekly & Daily) and Front-of-House Cashier (Morning, Midday, Evening & Weekly) checklists.',
btn_add_video: '+ Add Checklist',
btn_cashier_checklists: 'Cashier Shift Checklists',
foh_hub_badge: 'Front of House • Cashier Hub',
lbl_kitchen_checklists: 'Kitchen:',
tab_kitchen_weekly: 'Kitchen Weekly',
tab_kitchen_daily: 'Kitchen Daily',
lbl_cashier_checklists: 'Cashier:',
tab_caja_morning: 'Cashier Morning',
tab_caja_midday: 'Cashier Midday & Handover',
tab_caja_evening: 'Cashier Evening',
tab_caja_weekly: 'Cashier Weekly Cleaning',
tab_all_sops: 'All Checklists',
tab_logs: 'Submitted Logs',
submitted_checklists_log: 'Submitted Shift Checklists Log',
feedback_header: 'TEAM FEEDBACK & BOTTLENECKS',
feedback_sub: 'Share recurring issues that slow you down or ideas to improve the kitchen & store. Vote on teammates\' suggestions so we fix the biggest bottlenecks first!',
feedback_add_title: 'Post a Bottleneck or Improvement Idea',
fb_cat_slowdown: 'Slows Us Down',
fb_cat_equipment: 'Equipment',
fb_cat_supplies: 'Supplies / Prep',
fb_cat_idea: 'Workflow Idea',
btn_post_feedback: 'Post Suggestion & Add My Vote ▲',
feedback_list_title: 'Ranked by Team Votes (Tap ▲ to Vote)',
settings_theme_lang: 'Language / Idioma & Display Theme',
settings_language_label: 'App Language / Idioma de la App',
settings_language_sub: 'Switch all checklists, items & menus between English and Español',
settings_corporate_theme: 'Sleek Tech & Modern Studio UI',
settings_corporate_sub: 'Modern geometric typography (Plus Jakarta Sans & Inter), refined indigo/slate palette, snap-to-grid layout, and pill icon containers (works with Light & Dark)',
settings_light_theme: 'Light Mode (Works with Standard & Corporate UI)',
settings_triggers_title: 'Traffic Light Triggers (Amber / Restock Liters)'
},
es: {
nav_home: 'Panel Principal',
sec_boh: 'Cocina y Back of House (COC)',
nav_count: 'Conteo Diario (Proteínas, Frijol y Arroz)',
nav_order: 'Pedido de Cocina y Proveedores',
sec_foh: 'Frente / Cajero (CAJA - FOH)',
nav_foh_veggies: 'Pedido de Verduras (Cajero)',
sec_single: 'Conteo Contenedores e Insumos',
nav_foh_single: 'Insumos FOH (Pedir / Contar)',
nav_cashout: 'Corte de Caja (Cierre)',
rail_cashout: 'Corte',
nav_expiration: 'Control de Caducidades',
rail_expiration: 'Caducidades',
nav_boh_single: 'Insumos BOH Cocina (Pedir / Contar)',
nav_recipes: 'Recetas de Cocina',
rail_recipes: 'Recetas',
sec_team: 'Equipo y Operaciones',
nav_training: 'Checklists de Turno',
nav_video_guides: 'Videos de Capacitación',
nav_feedback: 'Buzón de Mejoras y Votos',
nav_schedule: 'Horario del Personal',
nav_checklist_history: 'Historial de Checklists',
rail_chk_history: 'Historial',
nav_history: 'Pedidos y Recepción',
nav_settings: 'Configuración (Settings)',
btn_start_daily_count: 'Iniciar Conteo Diario',
btn_manual_supplier_order: 'Pedido Manual a Proveedores',
home_live_stew_status: 'Nivel Actual de Producción (Proteínas | Frijoles | Arroz | Tamales)',
count_meats_header: 'Contar Proteínas, Frijoles, Arroz y Tamales',
sauces_ref_title: 'Referencia de Salsas de Producción (Toca para Ver)',
sauces_ref_sub: 'Solo Vista • Sin Conteo',
btn_switch_staff_pin: 'Cambiar PIN de Usuario (Tablet)',
training_header: 'LISTAS DE TAREAS Y CHECKLISTS',
video_guides_header: 'VIDEOS DE CAPACITACIÓN',
video_guides_sub: 'Videos paso a paso y capítulos para procedimientos de cocina y caja.',
training_sub: 'Checklists separados para Cocina (COC: Semanal y Diario) y Cajero (CAJA: Apertura, Durante Turno/Cambio, Cierre/Corte y Semanal).',
btn_add_video: '+ Agregar Lista',
lbl_kitchen_checklists: 'Cocina (COC):',
tab_kitchen_weekly: 'Cocina Semanal (COC)',
tab_kitchen_daily: 'Cocina Diario (Secciones)',
lbl_cashier_checklists: 'Cajero (CAJA - FOH):',
tab_caja_morning: 'Cajero Apertura (Mañana)',
tab_caja_midday: 'Cajero Turno Intermedio y Cambio',
tab_caja_evening: 'Cajero Cierre y Corte',
tab_caja_weekly: 'Cajero Limpieza Semanal',
tab_all_sops: 'Todos',
tab_logs: 'Enviados',
submitted_checklists_log: 'Registro de Checklists Enviados',
feedback_header: 'BUZÓN DE MEJORAS Y CUELLOS DE BOTELLA',
feedback_sub: 'Comparte cosas que te atrasan en el turno o ideas para mejorar. ¡Vota por las sugerencias de tus compañeros para resolver lo más urgente primero!',
feedback_add_title: 'Publicar Problema o Idea de Mejora',
fb_cat_slowdown: 'Nos Atrasa',
fb_cat_equipment: 'Equipo / Maquinaria',
fb_cat_supplies: 'Insumos / Prep',
fb_cat_idea: 'Idea de Mejora',
btn_post_feedback: 'Publicar Sugerencia y Votar ▲',
feedback_list_title: 'Ordenado por Votos del Equipo (Toca ▲ para Votar)',
settings_theme_lang: 'Idioma / Language y Diseño Visual',
settings_language_label: 'Idioma de la App / App Language',
settings_language_sub: 'Cambia todos los checklists, contenedores y menús entre Español e Inglés',
settings_corporate_theme: 'Diseño Moderno Sleek Tech (Interfaz de Estudio)',
settings_corporate_sub: 'Tipografía geométrica moderna (Plus Jakarta Sans e Inter), paleta índigo/pizarra refinada y cuadrícula alineada (compatible con Claro y Oscuro)',
settings_light_theme: 'Modo Claro (Compatible con Estándar y Corporativo)',
settings_triggers_title: 'Alertas de Nivel Mínimo (Litros para Reordenar)'
}
};
const itemTranslationsEs = {
'Birria Stew': 'Birria (Guiso)',
'Pork Carnitas': 'Carnitas de Cerdo',
'Pork Cochinita': 'Cochinita Pibil',
'Chicken Tinga': 'Tinga de Pollo',
'Chicken Plain': 'Pollo Deshebrado Natural',
'Beef Tinga': 'Tinga de Res',
'Rajas Champiñones': 'Rajas con Champiñones',
'Refried Beans': 'Frijoles Refritos',
'Spicy Refried Beans': 'Frijoles Refritos Picantes',
'Mexican Rice': 'Arroz Mexicano',
'Red Tamales': 'Tamales Rojos de Res',
'Green Tamales': 'Tamales Verdes de Pollo',
'Red Beef Tamales': 'Tamales Rojos de Res',
'Green Chicken Tamales': 'Tamales Verdes de Pollo',
'Banana Leaves [Freshpoint]': 'Hojas de Plátano',
'Banana Leaves': 'Hojas de Plátano',
'Baking Powder [Other]': 'Polvo para Hornear',
'Baking Powder': 'Polvo para Hornear',
'Cilantro': 'Cilantro',
'White Onion': 'Cebolla Blanca',
'Red Onion': 'Cebolla Morada',
'Limes': 'Limones',
'Jalapeño': 'Chile Jalapeño',
'Serrano': 'Chile Serrano',
'Red Tomato': 'Tomate Rojo (Jitomate)',
'Tomatillo': 'Tomatillo Verde',
'Avocado': 'Aguacate',
'Poblano Pepper': 'Chile Poblano',
'Poblano Pepper (5lb)': 'Chile Poblano (5 lb)',
'Poblano Pepper - 5lbs [Freshpoint]': 'Chile Poblano (5 lb)',
'Mushrooms (Fresh)': 'Champiñones Frescos',
'Garlic (Peeled - Persia Foods)': 'Ajo Pelado (Persia Foods)',
'Pinto Beans (Dry Sack)': 'Frijol Pinto (Costal 25lb - Don Chendo)',
'Long Grain Rice (Dry Sack)': 'Arroz Parboiled (Costal 25lb - Don Chendo)',
'Fresh Corn Tortillas (Fridge)': 'Tortillas de Maíz Frescas (Refri)',
'Chorizo Rojo 650g Pack': 'Chorizo Rojo Paquete 650g',
'Retail Salsa Jars (Restock Fridge)': 'Frascos de Salsa (Restock Tienda)',
'550g Ready-to-Heat Stew Tubs': 'Contenedores Guisos 550g (Tienda)',
'Tacos x4 Containers': 'Contenedores Tacos x4',
'Tacos x3 Containers': 'Contenedores Tacos x3',
'Tacos x2 Containers': 'Contenedores Tacos x2',
'Tacos x1 Containers': 'Contenedores Tacos x1',
'Enchiladas Containers': 'Contenedores para Enchiladas',
'Chilaquiles Containers + Lids': 'Contenedores y Tapas Chilaquiles',
'Plates': 'Platos Desechables',
'Salsa Containers 1oz + Lids': 'Vasitos de Salsa 1oz + Tapas',
'Horchata Cups + Lids': 'Vasos para Horchata + Tapas',
'Deli Containers + Lids (To-Go Options)': 'Contenedores Deli y Tapas Para Llevar',
'Ziploc Bags (Kitchen)': 'Bolsas Ziploc Cocina',
'Forks': 'Tenedores',
'Knives': 'Cuchillos',
'Spoons': 'Cucharas',
'White Napkins': 'Servilletas Blancas',
'Side Containers + Lids (Rice & Beans) [Sunrise]': 'Contenedores y Tapas para Arroz y Frijoles [Sunrise]',
'Jars Salsas 250ml [Canadian Tire]': 'Frascos para Salsas 250ml [Canadian Tire]',
'Jars Salsas 500ml [Canadian Tire]': 'Frascos para Salsas 500ml [Canadian Tire]',
'Nitrile Gloves Box [Sunrise]': 'Caja de Guantes de Nitrilo [Sunrise]',
'Green Labeling Tape [Dollarama]': 'Cinta Verde para Etiquetar [Dollarama]',
'Paper Bags Large': 'Bolsas Papel LGR',
'Paper Bags Medium': 'Bolsas Papel Med',
'POS Printer Roll': 'Rollo Impresora POS System',
'Card Terminal Roll': 'Rollo Terminal Tarjetas',
'Veggie Roll Bags': 'Rollo Bolsas Veggies',
'Chili Packaging Bags LGR': 'Bolsas Empaque Chiles LGR',
'Chili Packaging Bags SM': 'Bolsas Empaque Chiles SM',
'Sombreros 100g Plastic Bags': 'Bolsas de Plástico (Línea Sombreros 100gr)',
'Cheese Price Labels': 'Etiquetas Chicas para Precios Quesos',
'Yellow Discount Stickers': 'Stickers Amarillos (Productos en Descuento)',
'Cashier Cutout Envelopes': 'Sobres para Cortes de Caja',
'Glossy Printing Paper': 'Paper Glossy para Imprimir',
'White Paper Sheets': 'Hojas Blancas',
'Pens & Markers': 'Plumas y Marcadores',
'Protein To Go Containers 500ml': 'Contenedores Cilíndricos para Proteína 500ml',
'Cleaning Cloths': 'Trapos de Limpieza',
'Bleach & Fabuloso': 'Cloro y Fabuloso',
'Brown Hand Paper Towels': 'Toallas Cafés para Secar Manos',
'Toilet Paper & Hand Soap': 'Papel de Baño y Jabón para Manos',
'Black Garbage Bags': 'Bolsas Negras para Basura',
'Harpic Toilet & Glass Cleaner': 'Harpic Toilet Cleaner y Limpiavidrios'
};
function stripSupplierTagsForStaff(label) {
if (!label) return '';
return label
.replace(/\s*\[[^\]]+\]/g, '')
.replace(/\s*\((?:FE|Effy\/FE|Freshpoint|Persia(?:\s*Foods?)?|Don Chendo|Molienda(?:\s*-\s*Mon ONLY)?|Horizonte(?:\s*-\s*Tue ONLY)?|Santa Rosa|Sunrise|Canadian Tire|Dollarama|Trimpac(?:\s*-\s*Mon-Fri)?|Other)\)/gi, '')
.replace(/\s{2,}/g, ' ')
.trim();
}
function tItem(englishName) {
let base = englishName;
if (currentLang === 'es' && itemTranslationsEs[englishName]) {
base = itemTranslationsEs[englishName];
}
return stripSupplierTagsForStaff(base);
}
function singularizeUnitWord(word) {
const map = {
'Boxes': 'Box', 'boxes': 'box',
'Bunches': 'Bunch', 'bunches': 'bunch',
'Cases': 'Case', 'cases': 'case',
'Bags': 'Bag', 'bags': 'bag',
'Sacks': 'Sack', 'sacks': 'sack',
'Packs': 'Pack', 'packs': 'pack',
'Tubs': 'Tub', 'tubs': 'tub',
'Bottles': 'Bottle', 'bottles': 'bottle',
'Rolls': 'Roll', 'rolls': 'roll',
'Jugs': 'Jug', 'jugs': 'jug',
'Bundles': 'Bundle', 'bundles': 'bundle',
'Sleeves': 'Sleeve', 'sleeves': 'sleeve',
'Packets': 'Packet', 'packets': 'packet',
'Reams': 'Ream', 'reams': 'ream'
};
return map[word] || word;
}
function pluralizeUnitWord(word) {
const map = {
'Box': 'Boxes', 'box': 'boxes',
'Bunch': 'Bunches', 'bunch': 'bunches',
'Case': 'Cases', 'case': 'cases',
'Bag': 'Bags', 'bag': 'bags',
'Sack': 'Sacks', 'sack': 'sacks',
'Pack': 'Packs', 'pack': 'packs',
'Tub': 'Tubs', 'tub': 'tubs',
'Bottle': 'Bottles', 'bottle': 'bottles',
'Roll': 'Rolls', 'roll': 'rolls',
'Jug': 'Jugs', 'jug': 'jugs',
'Bundle': 'Bundles', 'bundle': 'bundles',
'Sleeve': 'Sleeves', 'sleeve': 'sleeves',
'Packet': 'Packets', 'packet': 'packets',
'Ream': 'Reams', 'ream': 'reams'
};
return map[word] || word;
}
function formatOrderQtyTotalLabel(qty, unitStr) {
const q = Math.max(0, Number(qty) || 0);
const u = String(unitStr || '').trim();
if (!u) return String(q);
const mDirect = u.match(/^(\d+(?:\.\d+)?)\s*(lb|lbs|kg|g|oz|ct)$/i);
if (mDirect) {
const perUnit = parseFloat(mDirect[1]);
const unitLabel = mDirect[2].toLowerCase() === 'lbs' ? 'lb' : mDirect[2].toLowerCase();
const total = Math.round(q * perUnit * 100) / 100;
return `${total} ${unitLabel}`;
}
const mContainer = u.match(/^([A-Za-z\/]+)\s*\((\d+(?:\.\d+)?)\s*(lb|lbs|kg|g|oz|ct)?\)$/i);
if (mContainer) {
const contWord = q === 1 ? singularizeUnitWord(mContainer[1]) : pluralizeUnitWord(mContainer[1]);
const perUnit = parseFloat(mContainer[2]);
const subUnitRaw = (mContainer[3] || '').toLowerCase();
const total = Math.round(q * perUnit * 100) / 100;
if (subUnitRaw) {
const subUnit = subUnitRaw === 'lbs' ? 'lb' : subUnitRaw;
return `${q} ${contWord} · ${total} ${subUnit}`;
}
return `${q} ${contWord} · ${total} total`;
}
const normWord = q === 1 ? singularizeUnitWord(u) : pluralizeUnitWord(u);
return `${q} ${normWord}`;
}
function cleanQueuedItemLabel(englishName) {
const base = tItem(englishName);
return base
.replace(/\s*\((?:\d+(?:\.\d+)?\s*(?:lb|lbs|kg|g|oz|ct)\s*[A-Za-z]*|kg|lb|lbs|Bunch|Bunches|Case|Cases|Bag|Bags|Pack|Packs|Box|Boxes|Tub|Tubs)\)\s*$/i, '')
.replace(/\s*-\s*(?:\d+(?:\.\d+)?\s*(?:lb|lbs|kg|g)|Bunch)\s*$/i, '')
.trim();
}
function formatOutgoingOrderItemLine(rawItemName, qty, unit, boldQty = false) {
const vendorTagMatch = String(rawItemName || '').match(/\s*\[[^\]]+\]/);
const vendorTag = vendorTagMatch ? vendorTagMatch[0] : '';
const cleanName = String(rawItemName || '')
.replace(/\s*\[[^\]]+\]/g, '')
.replace(/\s*\((?:\d+(?:\.\d+)?\s*(?:lb|lbs|kg|g|oz|ct)\s*[A-Za-z]*|kg|lb|lbs|Bunch|Bunches|Case|Cases|Bag|Bags|Pack|Packs|Box|Boxes|Tub|Tubs)\)\s*$/i, '')
.replace(/\s*-\s*(?:\d+(?:\.\d+)?\s*(?:lb|lbs|kg|g)|Bunch)\s*$/i, '')
.trim() + vendorTag;
const calcQty = formatOrderQtyTotalLabel(qty, unit);
return boldQty ? `• ${cleanName}: *${calcQty}*` : `• ${cleanName}: ${calcQty}`;
}
let activeProcedureAlert = null;
let dismissedProcedureIds = {};
function showTopToast({ title, message, variant = 'amber', durationMs = 4500, sticky = false, alertId = null, requireDismissBtn = false, onDismiss = null }) {
const container = document.getElementById('top-toast-container');
if (!container) return;
if (alertId && container.querySelector(`[data-alert-id="${alertId}"]`)) return;
const card = document.createElement('div');
const variantClass = variant === 'ordered' ? 'toast-ordered' : (variant === 'procedure' ? 'toast-procedure' : 'toast-amber');
const titleAccentColor = variant === 'ordered' ? '#38BDF8' : (variant === 'procedure' ? 'var(--brand-red)' : 'var(--amber-zone)');
card.className = `top-toast-card ${variantClass}`;
if (alertId) card.setAttribute('data-alert-id', alertId);
const dismissHint = sticky
? (currentLang === 'es' ? 'Toca Cerrar para confirmar' : 'Tap Dismiss to confirm')
: (currentLang === 'es' ? 'Desliza o se oculta solo' : 'Swipe away or auto-hides');
const closeControlHtml = requireDismissBtn
? `<button type="button" class="top-toast-close" style="width: auto; height: auto; padding: 8px 14px; background: #FFFFFF; color: #0F172A; border: 1.5px solid #CBD5E1; font-size: 12px; font-weight: 900; border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,0.25); white-space: nowrap;" aria-label="Dismiss notification">${currentLang === 'es' ? 'Cerrar ✓' : 'Dismiss ✓'}</button>`
: `<button type="button" class="top-toast-close" aria-label="Dismiss notification">✕</button>`;
card.innerHTML = `
<div style="flex: 1; min-width: 0;">
<div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
<span style="font-size: 14px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.05em; color: ${titleAccentColor};">
${title}
</span>
</div>
<div style="font-size: 15.5px; font-weight: 600; color: var(--text-main); line-height: 1.45;">
${message}
</div>
<div style="font-size: 12px; font-weight: 600; color: var(--text-muted); margin-top: 7px;">
${dismissHint}
</div>
</div>
${closeControlHtml}
${!sticky && durationMs > 0 ? `<div class="top-toast-progress" style="animation-duration: ${durationMs}ms; ${variant === 'ordered' ? 'background: #38BDF8;' : ''}"></div>` : ''}
`;
let isDismissed = false;
let autoTimer = null;
function dismissToast(customTransform) {
if (isDismissed) return;
isDismissed = true;
if (autoTimer) clearTimeout(autoTimer);
if (alertId) dismissedProcedureIds[alertId] = true;
if (typeof onDismiss === 'function') {
try { onDismiss(); } catch (err) {}
}
if (customTransform) {
card.style.transform = customTransform;
card.style.opacity = '0';
} else {
card.classList.remove('show');
card.classList.add('dismissing');
}
setTimeout(() => {
if (card.parentNode) card.parentNode.removeChild(card);
}, 320);
}
const closeBtn = card.querySelector('.top-toast-close');
if (closeBtn) {
closeBtn.onclick = (e) => {
e.stopPropagation();
dismissToast();
};
}
let startX = 0;
let startY = 0;
let deltaX = 0;
let deltaY = 0;
let dragging = false;
card.addEventListener('touchstart', (e) => {
if (!e.touches || e.touches.length === 0) return;
startX = e.touches[0].clientX;
startY = e.touches[0].clientY;
deltaX = 0;
deltaY = 0;
dragging = true;
card.style.transition = 'none';
}, { passive: true });
card.addEventListener('touchmove', (e) => {
if (!dragging || !e.touches || e.touches.length === 0) return;
deltaX = e.touches[0].clientX - startX;
deltaY = e.touches[0].clientY - startY;
const clampedY = Math.min(18, deltaY);
card.style.transform = `translate(${deltaX}px, ${clampedY}px)`;
card.style.opacity = String(Math.max(0.25, 1 - (Math.abs(deltaX) / 220) - (Math.max(0, -deltaY) / 120)));
}, { passive: true });
card.addEventListener('touchend', () => {
if (!dragging) return;
dragging = false;
card.style.transition = 'transform 0.3s ease, opacity 0.25s ease';
if (deltaY < -35) {
dismissToast('translateY(-140%)');
} else if (Math.abs(deltaX) > 75) {
dismissToast(`translateX(${deltaX > 0 ? '130%' : '-130%'})`);
} else {
card.style.transform = 'translate(0, 0)';
card.style.opacity = '1';
}
});
container.appendChild(card);
requestAnimationFrame(() => {
requestAnimationFrame(() => {
card.classList.add('show');
});
});
if (!sticky && durationMs > 0) {
autoTimer = setTimeout(() => dismissToast(), durationMs);
}
}
function getLocalDateKey(dateObj) {
const d = dateObj || new Date();
const y = d.getFullYear();
const m = String(d.getMonth() + 1).padStart(2, '0');
const day = String(d.getDate()).padStart(2, '0');
return `${y}-${m}-${day}`;
}
function dismissProcedureToastById(alertId) {
const container = document.getElementById('top-toast-container');
if (!container) return;
if (alertId) {
const el = container.querySelector(`[data-alert-id="${alertId}"]`);
if (el) el.remove();
} else {
container.querySelectorAll('.toast-procedure').forEach(el => el.remove());
}
}
function purgeCompletedAdminRequestsPastMidnight() {
const todayKey = getLocalDateKey();
const beforeLen = (managerDailyRequests || []).length;
managerDailyRequests = (managerDailyRequests || []).filter(req => {
if (!req) return false;
if (req.doneBy) {
const doneDay = req.completedDate || req.requestDate || todayKey;
if (doneDay < todayKey) return false;
}
return true;
});
if (activeProcedureAlert && activeProcedureAlert.id) {
const matchingReq = managerDailyRequests.find(r => r.id === activeProcedureAlert.id);
if (matchingReq && matchingReq.doneBy) {
dismissProcedureToastById(activeProcedureAlert.id);
activeProcedureAlert = null;
} else if (activeProcedureAlert.completedBy) {
dismissProcedureToastById(activeProcedureAlert.id);
activeProcedureAlert = null;
}
}
return managerDailyRequests.length !== beforeLen;
}
function showProcedureUpdateToastIfUnread() {
if (isAdminUser(currentLoggedInUser)) return;
purgeCompletedAdminRequestsPastMidnight();
if (!activeProcedureAlert) return;
const matchingReq = (managerDailyRequests || []).find(r => r.id === activeProcedureAlert.id);
if (matchingReq && matchingReq.doneBy) {
dismissProcedureToastById(activeProcedureAlert.id);
activeProcedureAlert = null;
return;
}
if (dismissedProcedureIds[activeProcedureAlert.id]) return;
const title = currentLang === 'es' && activeProcedureAlert.titleEs ? activeProcedureAlert.titleEs : activeProcedureAlert.titleEn;
const body = currentLang === 'es' && activeProcedureAlert.bodyEs ? activeProcedureAlert.bodyEs : activeProcedureAlert.bodyEn;
showTopToast({
title: title,
message: body,
variant: 'procedure',
sticky: true,
alertId: activeProcedureAlert.id
});
}
function publishProcedureUpdateFromSettings() {
requireManagerPIN(() => {
const tEl = document.getElementById('settings-proc-title');
const bEl = document.getElementById('settings-proc-body');
const newTitle = (tEl && tEl.value.trim()) ? tEl.value.trim() : 'Manager Notice';
const newBody = (bEl && bEl.value.trim()) ? bEl.value.trim() : '';
if (!newBody) {
showInfo('Please enter the procedure update details before publishing.');
return;
}
const newId = 'proc-' + Date.now();
const todayKey = getLocalDateKey();
activeProcedureAlert = {
id: newId,
titleEn: newTitle,
bodyEn: newBody,
titleEs: newTitle,
bodyEs: newBody,
requestDate: todayKey
};
dismissedProcedureIds = {};
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
managerDailyRequests.unshift({
id: newId,
textEn: `${newTitle} — ${newBody}`,
textEs: `${newTitle} — ${newBody}`,
author: currentLoggedInUser,
time: timeStr,
requestDate: todayKey,
doneBy: null,
completedAt: null,
completedDate: null
});
if (tEl) tEl.value = '';
if (bEl) bEl.value = '';
saveSombrerosState();
showProcedureUpdateToastIfUnread();
renderManagerDailyRequestsBox();
});
}
function clearProcedureUpdateBanner() {
requireManagerPIN(() => {
activeProcedureAlert = null;
const container = document.getElementById('top-toast-container');
if (container) container.innerHTML = '';
showTopToast({
title: 'Cleared',
message: 'Active procedure notification cleared.',
variant: 'amber',
durationMs: 2500,
sticky: false
});
});
}
function toggleTechTheme(forceState) {
const isSleek = typeof forceState === 'boolean'
? forceState
: !document.body.classList.contains('studio-shell');
document.body.classList.remove('tech-theme');
document.body.classList.toggle('studio-shell', isSleek);
if (isSleek) {
const isDarkStudio = document.body.classList.contains('dark-studio');
document.body.classList.toggle('light-theme', !isDarkStudio);
const darkBtn = document.getElementById('studio-dark-btn');
if (darkBtn) darkBtn.innerText = isDarkStudio ? '◐ Dark' : '☀ Light';
} else {
const lightToggle = document.getElementById('settings-light-toggle');
const keepLight = lightToggle ? lightToggle.checked : false;
document.body.classList.toggle('light-theme', keepLight);
}
const corpToggle = document.getElementById('settings-corp-toggle');
if (corpToggle) corpToggle.checked = isSleek;
const headerCorpBtn = document.getElementById('header-corp-btn');
if (headerCorpBtn) {
headerCorpBtn.style.background = isSleek ? '#2563EB' : 'var(--card-bg)';
headerCorpBtn.style.borderColor = isSleek ? '#2563EB' : 'var(--card-border)';
headerCorpBtn.style.color = isSleek ? '#FFFFFF' : 'var(--text-main)';
headerCorpBtn.innerText = isSleek ? '✦ Sleek: ON' : '✦ Sleek';
}
const lowCount = proteins.filter(p => countState[p.id] !== null && countState[p.id] <= p.thresholdAmber).length;
const kpi2Val = document.getElementById('kpi-home-2-val');
const kpi3Val = document.getElementById('kpi-home-3-val');
const classicLowBtn = document.getElementById('classic-low-prep-btn-label');
if (kpi2Val) kpi2Val.innerText = currentLang === 'es' ? `${lowCount} Bajos` : `${lowCount} Low Items`;
const _activeCookCount = (typeof getActiveCookingList === 'function') ? getActiveCookingList().length : 0;
if (kpi3Val) kpi3Val.innerText = _activeCookCount > 0
  ? (currentLang === 'es' ? `${_activeCookCount} En Estufa` : `${_activeCookCount} Batch${_activeCookCount === 1 ? '' : 'es'}`)
  : (currentLang === 'es' ? 'Ninguno' : 'None Active');
if (classicLowBtn) classicLowBtn.innerText = currentLang === 'es' ? `Alertas de Bajo Prep (${lowCount} Ítems)` : `Low Prep Alerts (${lowCount} Items)`;
syncSleekModeStaticIcons(isSleek);
if (document.getElementById('view-order').classList.contains('active')) {
renderMeatList();
renderAutoVeggieList();
renderVeggieList();
}
if (document.getElementById('view-foh-veggies').classList.contains('active')) renderDepartmentOrderView('foh-veggies');
if (document.getElementById('view-foh-single').classList.contains('active')) renderDepartmentOrderView('foh-single');
if (document.getElementById('view-boh-single').classList.contains('active')) renderDepartmentOrderView('boh-single');
if (document.getElementById('view-single-use-review').classList.contains('active')) renderSingleUseReviewScreen();
setTimeout(renderInventoryChart, 40);
}
function toggleStudioDarkMode() {
const isDark = document.body.classList.toggle('dark-studio');
const isLight = !isDark;
document.body.classList.toggle('light-theme', isLight);
const btn = document.getElementById('studio-dark-btn');
if (btn) btn.innerText = isDark ? '◐ Dark' : '☀ Light';
const lightToggle = document.getElementById('settings-light-toggle');
if (lightToggle) lightToggle.checked = isLight;
const headerModeBtn = document.getElementById('header-mode-btn');
if (headerModeBtn) headerModeBtn.innerText = isLight ? '☀ Light' : '◐ Dark';
setTimeout(renderInventoryChart, 40);
}
function toggleLightDarkMode(forceState) {
const isLight = typeof forceState === 'boolean'
? forceState
: !document.body.classList.contains('light-theme');
document.body.classList.toggle('light-theme', isLight);
document.body.classList.toggle('dark-studio', !isLight);
const lightToggle = document.getElementById('settings-light-toggle');
if (lightToggle) lightToggle.checked = isLight;
const headerModeBtn = document.getElementById('header-mode-btn');
if (headerModeBtn) {
headerModeBtn.innerText = isLight ? '☀ Light' : '◐ Dark';
}
const studioDarkBtn = document.getElementById('studio-dark-btn');
if (studioDarkBtn) {
studioDarkBtn.innerText = isLight ? '☀ Light' : '◐ Dark';
}
setTimeout(renderInventoryChart, 40);
}
function toggleLanguage() {
setLanguage(currentLang === 'en' ? 'es' : 'en');
}
function setLanguage(lang) {
currentLang = lang === 'es' ? 'es' : 'en';
const dict = i18nDict[currentLang];
document.querySelectorAll('[data-i18n]').forEach(el => {
const key = el.getAttribute('data-i18n');
if (dict[key]) el.innerText = dict[key];
});
const headerBtn = document.getElementById('header-lang-btn');
if (headerBtn) {
headerBtn.innerText = currentLang === 'es' ? 'ES|EN' : 'EN|ES';
}
const loggedLbl = document.getElementById('menu-logged-in-label');
const switchPinBtn = document.getElementById('menu-switch-pin-btn');
if (loggedLbl) loggedLbl.innerText = currentLang === 'es' ? 'Usuario Activo' : 'Logged In As';
if (switchPinBtn) switchPinBtn.innerText = currentLang === 'es' ? 'Cambiar PIN' : 'Switch PIN';
const fbInput = document.getElementById('feedback-input-text');
if (fbInput) {
fbInput.placeholder = currentLang === 'es'
? "Escribe qué te atrasa en el turno o cómo mejorar (ej. 'Falta otro cucharón para el consomé de birria en hora pico')..."
: "Describe what slows you down or could work better (e.g., 'Need a second ladle for Birria consomé during lunch rush')...";
}
const btnEn = document.getElementById('settings-lang-en');
const btnEs = document.getElementById('settings-lang-es');
if (btnEn && btnEs) {
if (currentLang === 'en') {
btnEn.style.background = 'var(--brand-teal)';
btnEn.style.color = '#121212';
btnEn.style.borderColor = 'var(--brand-teal)';
btnEs.style.background = 'var(--bg-dark)';
btnEs.style.color = 'var(--text-main)';
btnEs.style.borderColor = 'var(--card-border)';
} else {
btnEs.style.background = 'var(--brand-teal)';
btnEs.style.color = '#121212';
btnEs.style.borderColor = 'var(--brand-teal)';
btnEn.style.background = 'var(--bg-dark)';
btnEn.style.color = 'var(--text-main)';
btnEn.style.borderColor = 'var(--card-border)';
}
}
renderHomeDashboard();
if (document.getElementById('view-training').classList.contains('active')) renderTrainingGuides();
if (document.getElementById('view-feedback').classList.contains('active')) renderFeedbackView();
if (document.getElementById('view-foh-veggies').classList.contains('active')) renderDepartmentOrderView('foh-veggies');
if (document.getElementById('view-foh-single').classList.contains('active')) {
renderSingleUseAuditList('foh-single');
renderDepartmentOrderView('foh-single');
}
if (document.getElementById('view-boh-single').classList.contains('active')) {
renderSingleUseAuditList('boh-single');
renderDepartmentOrderView('boh-single');
}
if (document.getElementById('view-count').classList.contains('active')) initCount();
if (document.getElementById('view-cashout') && document.getElementById('view-cashout').classList.contains('active')) renderCashOutView();
if (isAdminUser(currentLoggedInUser) && typeof renderAdminCashOutReconciliation === 'function') {
try { renderAdminCashOutReconciliation(); } catch (e) {}
}
if (typeof renderCashierRecentCashOuts === 'function') {
try { renderCashierRecentCashOuts(); } catch (e) {}
}
if (document.getElementById('view-expiration') && document.getElementById('view-expiration').classList.contains('active')) renderExpirationView();
}
const CHEF_PAR_SCHEMA_VERSION = 2;
const proteins = [
{ id: 'birria', group: 'protein', name: 'Birria Stew', thresholdRed: 2, thresholdAmber: 5, defaultOrder: { item: 'Beef - 1 Pack [Trimpac - Mon-Fri]', qty: 15, unit: 'kg' }, defaultVeggies: {'White Onion - 50lbs [Freshpoint]': {qty: 1, unit: 'Sacks'}, 'Cilantro - Bunch [Freshpoint]': {qty: 2, unit: 'Bunches'}, 'Peeled Garlic Bags [Persia Food]': {qty: 1, unit: 'Bags'}} },
{ id: 'carnitas', group: 'protein', name: 'Pork Carnitas', thresholdRed: 2, thresholdAmber: 4, defaultOrder: { item: 'Pork - 1 Pack [Trimpac - Mon-Fri]', qty: 15, unit: 'kg' }, defaultVeggies: {'White Onion - 50lbs [Freshpoint]': {qty: 1, unit: 'Sacks'}, 'Limes': {qty: 3, unit: 'kg'}} },
{ id: 'cochinita', group: 'protein', name: 'Pork Cochinita', thresholdRed: 2, thresholdAmber: 4, defaultOrder: { item: 'Pork - 1 Pack [Trimpac - Mon-Fri]', qty: 10, unit: 'kg' }, defaultVeggies: {'Red Onion - 5lbs [Freshpoint]': {qty: 1, unit: 'Bags'}} },
{ id: 'tinga_c', group: 'protein', name: 'Chicken Tinga', thresholdRed: 1, thresholdAmber: 3, defaultOrder: { item: 'Chicken - Kilos [Other - Mon-Fri]', qty: 10, unit: 'kg' }, defaultVeggies: {'White Onion - 50lbs [Freshpoint]': {qty: 1, unit: 'Sacks'}, 'Roma Tomato - 25lbs [Freshpoint]': {qty: 1, unit: 'Cases'}} },
{ id: 'chicken_plain', group: 'protein', name: 'Chicken Plain', thresholdRed: 2, thresholdAmber: 4, defaultOrder: { item: 'Chicken - Kilos [Other - Mon-Fri]', qty: 8, unit: 'kg' }, defaultVeggies: {'White Onion - 50lbs [Freshpoint]': {qty: 1, unit: 'Sacks'}} },
{ id: 'tinga_b', group: 'protein', name: 'Beef Tinga', thresholdRed: 1, thresholdAmber: 3, defaultOrder: { item: 'Beef - 1 Pack [Trimpac - Mon-Fri]', qty: 10, unit: 'kg' }, defaultVeggies: {'White Onion - 50lbs [Freshpoint]': {qty: 1, unit: 'Sacks'}} },
{ id: 'rajas', group: 'protein', name: 'Rajas Champiñones', thresholdRed: 2, thresholdAmber: 4, defaultOrder: { item: 'Poblano Pepper', qty: 1, unit: 'Cases' }, defaultVeggies: {'Mushrooms 500g [Other]': {qty: 2, unit: 'Packs'}, 'White Onion - 50lbs [Freshpoint]': {qty: 1, unit: 'Sacks'}, 'Frozen Corn [Other]': {qty: 1, unit: 'Bags'}, 'Sour Cream [Other]': {qty: 1, unit: 'Tubs'}} },
{ id: 'beans_refried', group: 'beans', name: 'Refried Beans', thresholdRed: 1, thresholdAmber: 2, defaultOrder: { item: 'Pinto Bean 25lbs [Don Chendo]', qty: 1, unit: 'Sacks (25lb)' }, defaultVeggies: {'White Onion - 50lbs [Freshpoint]': {qty: 1, unit: 'Sacks'}, 'Peeled Garlic Bags [Persia Food]': {qty: 1, unit: 'Bags'}} },
{ id: 'beans_spicy', group: 'beans', name: 'Spicy Refried Beans', thresholdRed: 1, thresholdAmber: 2, defaultOrder: { item: 'Pinto Bean 25lbs [Don Chendo]', qty: 1, unit: 'Sacks (25lb)' }, defaultVeggies: {'Jalapeño': {qty: 2, unit: 'kg'}} },
{ id: 'mexican_rice', group: 'rice', name: 'Mexican Rice', thresholdRed: 1, thresholdAmber: 2, defaultOrder: { item: 'Parboiled Rice 25lbs [Don Chendo]', qty: 1, unit: 'Sacks (25lb)' }, defaultVeggies: {'Del Fuerte Pure Tomate Case 24 [Horizonte - Tue ONLY]': {qty: 1, unit: 'Cases'}, 'White Onion - 50lbs [Freshpoint]': {qty: 1, unit: 'Sacks'}, 'Peeled Garlic Bags [Persia Food]': {qty: 1, unit: 'Bags'}} },
{ id: 'tamales_red', group: 'tamales', maxCount: 20, unitLabel: 'pcs', name: 'Red Beef Tamales', thresholdRed: 4, thresholdAmber: 8, defaultOrder: { item: 'Beef - 1 Pack [Trimpac - Mon-Fri]', qty: 10, unit: 'kg' }, defaultVeggies: {} },
{ id: 'tamales_green', group: 'tamales', maxCount: 20, unitLabel: 'pcs', name: 'Green Chicken Tamales', thresholdRed: 4, thresholdAmber: 8, defaultOrder: { item: 'Chicken - Kilos [Other - Mon-Fri]', qty: 10, unit: 'kg' }, defaultVeggies: {} }
];
const bundles = {
verde_cruda: { 'Peeled Tomatillo - 35lbs [Freshpoint]': {qty: 1, unit:'Cases (35lb)'}, 'Avocado': {qty: 1, unit:'Cases'}, 'Serrano': {qty: 2, unit:'kg'}, 'Cilantro - Bunch [Freshpoint]': {qty: 5, unit:'Bunches'} },
verde_classica: { 'Peeled Tomatillo - 35lbs [Freshpoint]': {qty: 1, unit:'Cases (35lb)'}, 'Serrano': {qty: 2, unit:'kg'}, 'Cilantro - Bunch [Freshpoint]': {qty: 5, unit:'Bunches'} },
roja_picosa: { 'Roma Tomato - 25lbs [Freshpoint]': {qty: 1, unit:'Cases (25lb)'}, 'Jalapeño': {qty: 2, unit:'kg'}, 'Peeled Garlic Bags [Persia Food]': {qty: 1, unit:'Bags'} },
salsa_roja: { 'Roma Tomato - 25lbs [Freshpoint]': {qty: 1, unit:'Cases (25lb)'}, 'White Onion - 50lbs [Freshpoint]': {qty: 1, unit:'Sacks (50lb)'}, 'Jalapeño': {qty: 2, unit:'kg'} }
};
const departmentCatalogs = {
'foh-veggies': [
{ id: 'fv-cilantro', name: 'Cilantro (Bunch)', unit: 'Bunches', emoji: '🌿' },
{ id: 'fv-white-onion', name: 'White Onion (50lb Box)', unit: 'Box (50lb)', emoji: '🧅' },
{ id: 'fv-red-onion', name: 'Red Onion (5lb Bag)', unit: 'Bags (5lb)', emoji: '🟣' },
{ id: 'fv-limes', name: 'Limes (kg)', unit: 'kg', emoji: '🍋‍🟩' },
{ id: 'fv-jalapeno', name: 'Jalapeño (kg)', unit: 'kg', emoji: '🌶️' },
{ id: 'fv-serrano', name: 'Serrano (kg)', unit: 'kg', emoji: '🫑' },
{ id: 'fv-poblano', name: 'Poblano Pepper (5lb)', unit: '5 lb', emoji: '🫑' },
{ id: 'fv-red-tomato', name: 'Red Tomato (25lb Case)', unit: 'Cases (25lb)', emoji: '🍅' },
{ id: 'fv-tomatillo', name: 'Tomatillo (35lb Case)', unit: 'Cases (35lb)', emoji: '🍏' },
{ id: 'fv-avocado', name: 'Avocado (Case)', unit: 'Cases', emoji: '🥑' },
{ id: 'fv-garlic', name: 'Peeled Garlic (Bag)', unit: 'Bags', emoji: '🧄' },
{ id: 'fv-tortillas', name: 'Fresh Corn Tortillas (Pack)', unit: 'Packs', emoji: '🫓' }
],
'foh-single': [
{ id: 'fs-bags-lg', group: 'Bags & Packaging', name: 'Paper Bags Large', unit: 'Bundles', countUnit: 'Bundles', orderUnit: 'Cases', emoji: '👜', par: 1, defaultOrderQty: 1, stock: null },
{ id: 'fs-bags-med', group: 'Bags & Packaging', name: 'Paper Bags Medium', unit: 'Bundles', countUnit: 'Bundles', orderUnit: 'Cases', emoji: '🛍️', par: 1, defaultOrderQty: 1, stock: null },
{ id: 'fs-veggie-bags', group: 'Bags & Packaging', name: 'Veggie Roll Bags', unit: 'Box', countUnit: 'Box', orderUnit: 'Box', stepMode: 'quarters', emoji: '🥬', par: 0.25, defaultOrderQty: 1, stock: null },
{ id: 'fs-chile-lgr', group: 'Bags & Packaging', name: 'Chili Packaging Bags LGR', unit: 'Packs', countUnit: 'Packs', orderUnit: 'Packs', emoji: '🌶️', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'fs-chile-sm', group: 'Bags & Packaging', name: 'Chili Packaging Bags SM', unit: 'Packs', countUnit: 'Packs', orderUnit: 'Packs', emoji: '🌶️', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'fs-pos-rolls', group: 'Register, Labels & Office', name: 'POS Printer Roll (50/Box)', unit: 'Rolls', countUnit: 'Rolls', orderUnit: 'Box', emoji: '🧾', par: 50, defaultOrderQty: 1, stock: null },
{ id: 'fs-card-rolls', group: 'Register, Labels & Office', name: 'Card Terminal Roll (50/Box)', unit: 'Rolls', countUnit: 'Rolls', orderUnit: 'Box', emoji: '💳', par: 50, defaultOrderQty: 1, stock: null },
{ id: 'fs-cheese-lbl', group: 'Register, Labels & Office', name: 'Cheese Price Labels', unit: 'Rolls', countUnit: 'Rolls', orderUnit: 'Rolls', emoji: '🧀', par: 1, defaultOrderQty: 2, stock: null },
{ id: 'fs-yellow-stk', group: 'Register, Labels & Office', name: 'Yellow Discount Stickers', unit: 'Rolls', countUnit: 'Rolls', orderUnit: 'Rolls', emoji: '🟡', par: 1, defaultOrderQty: 2, stock: null },
{ id: 'fs-corte-env', group: 'Register, Labels & Office', name: 'Cashier Cutout Envelopes', unit: 'Boxes', countUnit: 'Boxes', orderUnit: 'Boxes', emoji: '✉️', par: 1, defaultOrderQty: 2, stock: null },
{ id: 'fs-glossy', group: 'Register, Labels & Office', name: 'Glossy Printing Paper', unit: 'Packs', countUnit: 'Packs', orderUnit: 'Packs', emoji: '📄', par: 1, defaultOrderQty: 2, stock: null },
{ id: 'fs-white-paper', group: 'Register, Labels & Office', name: 'White Paper Sheets', unit: 'Reams', countUnit: 'Reams', orderUnit: 'Reams', emoji: '📃', par: 1, defaultOrderQty: 2, stock: null },
{ id: 'fs-pens-mark', group: 'Register, Labels & Office', name: 'Pens & Markers', unit: 'Packs', countUnit: 'Packs', orderUnit: 'Packs', emoji: '🖊️', par: 1, defaultOrderQty: 2, stock: null },
{ id: 'fs-cloro-fab', group: 'Cleaning Supplies', name: 'Bleach & Fabuloso', unit: 'Bottles', countUnit: 'Bottles', orderUnit: 'Bottles', emoji: '🧴', par: 2, defaultOrderQty: 4, stock: null },
{ id: 'fs-harpic-glass', group: 'Cleaning Supplies', name: 'Harpic Toilet & Glass Cleaner', unit: 'Bottle', countUnit: 'Bottle', orderUnit: 'Bottle', stepMode: 'quarters', emoji: '✨', par: 0.25, defaultOrderQty: 1, stock: null }
],
'boh-single': [
{ id: 'bs-tacos-x4', group: 'Food & To-Go Containers', name: 'Tacos x4 Containers', unit: 'Cases', countUnit: 'Cases', orderUnit: 'Cases', emoji: '🌮', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'bs-tacos-x3', group: 'Food & To-Go Containers', name: 'Tacos x3 Containers', unit: 'Cases', countUnit: 'Cases', orderUnit: 'Cases', emoji: '🌮', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'bs-tacos-x2', group: 'Food & To-Go Containers', name: 'Tacos x2 Containers', unit: 'Cases', countUnit: 'Cases', orderUnit: 'Cases', emoji: '🌮', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'bs-tacos-x1', group: 'Food & To-Go Containers', name: 'Tacos x1 Containers', unit: 'Cases', countUnit: 'Cases', orderUnit: 'Cases', emoji: '🌮', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'bs-enchiladas', group: 'Food & To-Go Containers', name: 'Enchiladas Containers', unit: 'Cases', countUnit: 'Cases', orderUnit: 'Cases', emoji: '🍱', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'bs-chilaquiles', group: 'Food & To-Go Containers', name: 'Chilaquiles Containers + Lids', unit: 'Cases', countUnit: 'Cases', orderUnit: 'Cases', emoji: '🍲', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'bs-plates', group: 'Food & To-Go Containers', name: 'Plates', unit: 'Cases', countUnit: 'Cases', orderUnit: 'Cases', emoji: '🍽️', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'bs-salsa-1oz', group: 'Food & To-Go Containers', name: 'Salsa Containers 1oz + Lids', unit: 'Sleeves', countUnit: 'Sleeves', orderUnit: 'Box', emoji: '🥣', par: 3, defaultOrderQty: 1, stock: null },
{ id: 'bs-horchata', group: 'Food & To-Go Containers', name: 'Horchata Cups + Lids', unit: 'Sleeves', countUnit: 'Sleeves', orderUnit: 'Box', emoji: '🥤', par: 2, defaultOrderQty: 1, stock: null },
{ id: 'bs-deli-togo', group: 'Food & To-Go Containers', name: 'Protein To Go Containers 500ml', unit: 'Cases', countUnit: 'Cases', orderUnit: 'Cases', emoji: 'cyl-deli', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'bs-side-containers', group: 'Food & To-Go Containers', name: 'Side Containers + Lids (Rice & Beans) [Sunrise]', unit: 'Cases', countUnit: 'Cases', orderUnit: 'Cases', emoji: '🍚', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'bs-jars-250', group: 'Food & To-Go Containers', name: 'Jars Salsas 250ml [Canadian Tire]', unit: 'Cases', countUnit: 'Cases', orderUnit: 'Cases', emoji: '🫙', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'bs-jars-500', group: 'Food & To-Go Containers', name: 'Jars Salsas 500ml [Canadian Tire]', unit: 'Cases', countUnit: 'Cases', orderUnit: 'Cases', emoji: '🫙', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'bs-forks', group: 'Cutlery & Napkins', name: 'Forks', unit: 'Box', countUnit: 'Box', orderUnit: 'Box', stepMode: 'quarters', emoji: '🍴', par: 0.25, defaultOrderQty: 1, stock: null },
{ id: 'bs-knives', group: 'Cutlery & Napkins', name: 'Knives', unit: 'Box', countUnit: 'Box', orderUnit: 'Box', stepMode: 'quarters', emoji: '🔪', par: 0.25, defaultOrderQty: 1, stock: null },
{ id: 'bs-spoons', group: 'Cutlery & Napkins', name: 'Spoons', unit: 'Box', countUnit: 'Box', orderUnit: 'Box', stepMode: 'quarters', emoji: '🥄', par: 0.25, defaultOrderQty: 1, stock: null },
{ id: 'bs-napkins', group: 'Cutlery & Napkins', name: 'White Napkins (24/Case)', unit: 'Packets', countUnit: 'Packets', orderUnit: 'Case', emoji: '🧻', par: 6, defaultOrderQty: 1, stock: null },
{ id: 'bs-gloves', group: 'Kitchen Gloves & Prep', name: 'Nitrile Gloves Box [Sunrise]', unit: 'Boxes', countUnit: 'Boxes', orderUnit: 'Case', emoji: '🧤', par: 2, defaultOrderQty: 1, stock: null },
{ id: 'bs-ziploc', group: 'Kitchen Gloves & Prep', name: 'Ziploc Bags (Kitchen)', unit: 'Boxes', countUnit: 'Boxes', orderUnit: 'Boxes', emoji: '🛍️', par: 2, defaultOrderQty: 2, stock: null },
{ id: 'bs-green-tape', group: 'Kitchen Gloves & Prep', name: 'Green Labeling Tape [Dollarama]', unit: 'Rolls', countUnit: 'Rolls', orderUnit: 'Rolls', emoji: '🟢', par: 2, defaultOrderQty: 4, stock: null },
{ id: 'fs-trapos', group: 'Cleaning & Washroom Supplies', name: 'Cleaning Cloths', unit: 'Pack', countUnit: 'Pack', orderUnit: 'Pack', stepMode: 'quarters', emoji: '🧽', par: 0.25, defaultOrderQty: 1, stock: null },
{ id: 'fs-hand-soap', group: 'Cleaning & Washroom Supplies', name: 'Hand Soap', unit: 'Bottle', countUnit: 'Bottle', orderUnit: 'Bottle', stepMode: 'quarters', emoji: '🧼', par: 0.25, defaultOrderQty: 1, stock: null },
{ id: 'fs-tp-rolls', group: 'Cleaning & Washroom Supplies', name: 'Toilet Paper (12/Pack)', unit: 'Rolls', countUnit: 'Rolls', orderUnit: 'Pack (12)', emoji: '🧻', par: 6, defaultOrderQty: 1, stock: null },
{ id: 'fs-hand-towels', group: 'Cleaning & Washroom Supplies', name: 'Brown Hand Paper Towels', unit: 'Packs', countUnit: 'Packs', orderUnit: 'Case', emoji: '🧻', par: 4, defaultOrderQty: 1, stock: null },
{ id: 'fs-trash-bags', group: 'Cleaning & Washroom Supplies', name: 'Black Garbage Bags', unit: 'Case', countUnit: 'Case', orderUnit: 'Case', stepMode: 'quarters', emoji: '🗑️', par: 0.25, defaultOrderQty: 1, stock: null }
]
};
let deptOrdersState = {
'foh-veggies': {},
'foh-single': {},
'boh-single': {}
};
let deptIconTally = {
'foh-veggies': {},
'foh-single': {},
'boh-single': {}
};
let singleUsePageMode = {
'foh-single': 'order',
'boh-single': 'order'
};
let singleUseShelfOrder = {
'foh-single': [],
'boh-single': []
};
let singleUseShelfEditMode = {
'foh-single': false,
'boh-single': false
};
function getOrderedSingleUseItems(deptKey) {
const items = departmentCatalogs[deptKey] || [];
const orderIds = Array.isArray(singleUseShelfOrder[deptKey]) ? singleUseShelfOrder[deptKey] : [];
if (orderIds.length === 0) return items.map((item, origIdx) => ({ item, origIdx }));
const rank = new Map();
orderIds.forEach((id, i) => rank.set(id, i));
return items
.map((item, origIdx) => ({ item, origIdx, r: rank.has(item.id) ? rank.get(item.id) : (10000 + origIdx) }))
.sort((a, b) => a.r - b.r);
}
function toggleSingleUseShelfEditMode(deptKey) {
singleUseShelfEditMode[deptKey] = !singleUseShelfEditMode[deptKey];
const btn = document.getElementById(`shelf-sort-btn-${deptKey}`);
if (btn) {
const on = singleUseShelfEditMode[deptKey];
btn.innerText = on ? '✓ Done Sorting' : '↕ Shelf Order';
btn.style.background = on ? 'var(--brand-teal)' : 'var(--card-bg)';
btn.style.color = on ? '#FFFFFF' : 'var(--text-main)';
btn.style.borderColor = on ? 'var(--brand-teal)' : 'var(--card-border)';
}
renderSingleUseAuditList(deptKey);
}
function moveSingleUseShelfItem(deptKey, itemId, dir) {
const ordered = getOrderedSingleUseItems(deptKey).map(x => x.item.id);
const idx = ordered.indexOf(itemId);
const targetIdx = idx + dir;
if (idx < 0 || targetIdx < 0 || targetIdx >= ordered.length) return;
const tmp = ordered[idx];
ordered[idx] = ordered[targetIdx];
ordered[targetIdx] = tmp;
singleUseShelfOrder[deptKey] = ordered;
saveSombrerosState();
renderSingleUseAuditList(deptKey);
}
function isSingleUseTracked(item) {
return Boolean(item && item.stock !== null && item.stock !== undefined && item.stock !== '' && !isNaN(Number(item.stock)));
}
function isSingleUseLow(item) {
return isSingleUseTracked(item) && Number(item.stock) <= Number(item.par);
}
function openSuppliesOrderView(deptKey, mode = 'order') {
const dKey = deptKey === 'boh-single' ? 'boh-single' : 'foh-single';
singleUsePageMode[dKey] = mode === 'count' ? 'count' : 'order';
switchView(dKey);
}
function resetSingleUseCountsForDept(deptKey) {
const dKey = deptKey === 'boh-single' ? 'boh-single' : 'foh-single';
const deptLabel = dKey === 'boh-single' ? 'BOH Kitchen Supplies' : 'FOH Store Supplies';
requireManagerPIN(() => {
showModal({
title: `Reset ${deptLabel} Counts?`,
text: `Clears all shelf stock numbers for ${deptLabel} back to untracked (—). Items will automatically begin tracking again as deliveries are received in Auphan POS or counted manually.`,
confirmLabel: 'Reset to Untracked',
onConfirm: () => {
(departmentCatalogs[dKey] || []).forEach(it => { it.stock = null; });
saveSombrerosState(true);
renderSingleUseAuditList(dKey);
if (typeof renderHomeDashboard === 'function') renderHomeDashboard();
showTopToast({
title: 'Supply Counts Reset',
message: `${deptLabel} counts reset to untracked (—).`,
variant: 'procedure',
durationMs: 3200
});
}
});
});
}
let singleUseAutoOrderToggles = {};
let singleUseOrderedTracker = {};
let currentReviewingSingleUseDept = 'foh-single';
let activeSingleUseReviewOrder = {};
let trainingModules = [
{
id: 'kitchen-weekly-coc',
title: 'Kitchen Weekly Checklist & Production Prep (Oscar)',
titleEs: 'Actividades y Checklist Semanal de Cocina (Oscar)',
category: 'kitchen_weekly',
youtubeId: 'dQw4w9WgXcQ',
description: 'Complete weekly kitchen checklist: Before Production (2 days prior), After Production packaging & deep cleaning, Weekly Kitchen Minimums, and Supplier Checks.',
descriptionEs: 'Checklist semanal completo de cocina: Antes de Producción (2 días), Después de Producción (empaque y limpieza profunda), Mínimos de Cocina y Pedidos.',
chapters: [
{ time: '0:00', label: 'Before Production (2 Days Prior)' },
{ time: '1:40', label: 'After Production: Packaging & Fridge/Grill Deep Clean' },
{ time: '3:15', label: 'Weekly Kitchen Restock Minimums & Weekend Preps' },
{ time: '4:45', label: 'Containers & Raw Material Orders (Mon/Tue/Thu)' }
],
steps: [
'--- BEFORE PRODUCTION (2 DAYS PRIOR — SUNDAYS) ---',
'1. Cook: Beans x2',
'2. Cook: Beef',
'3. Cook: Chicken',
'4. Peel tomatillos',
'5. Check old production and freeze — CRITICAL',
'6. Empty old food into small containers and leave large ones ready for Alexis',
'7. Check food and throw away anything that is no good',
'--- AFTER PRODUCTION (2 DAYS — PACKAGING & DEEP CLEANING) ---',
'8. Pack new production — CRITICAL',
'9. Pack retail sauces (maximum 8 jars) and 550g proteins, rice, beans (maximum 4 each)',
'10. Clean refrigerators and organize — discard anything unusable',
'11. Clean pressure cookers / Instant Pots',
'12. Clean and organize metal shelves, including microwave area',
'13. Move long refrigerator and metal table and clean floors behind/underneath',
'14. Clean kitchen walls in long refrigerator and kitchen area',
'15. Deep clean the grill & clean black and metal carts',
'--- WEEKLY KITCHEN RESTOCK MINIMUMS & SUPPLIER ORDERS ---',
'16. Restock Weekly Kitchen Minimums: Horchata, Evaporated Milk, Condensed Milk (Min 2) | Vanilla (Min 1) | Mole (Min 2) | Chile Ancho, Guajillo, Pasilla (2 lbs each) | Tortilla Taquera (Min 7) | Tortilla Enchiladas 90ct (Min 1)',
'17. Check Containers: Tacos x4/x3/x2/x1, Enchiladas, Chilaquiles, Plates, 1oz Salsa, Horchata cups, Deli tubs, Side containers — [Mon or Thu / Deliveries Tue & Fri]',
'18. Check Raw Materials (Veggies Sat, Tamales & Store Restock Sun, Garlic / Beans & Rice / Meats Tue) & Submit iPad Food Levels [Monday]'
],
stepsEs: [
'--- ANTES DE PRODUCCIÓN (2 DÍAS — DOMINGOS) ---',
'1. Cocer: Frijoles x2',
'2. Cocer: Carne de Res',
'3. Cocer: Pollo',
'4. Pelar tomatillo',
'5. Revisar producción vieja y congelar (CRÍTICO)',
'6. Vaciar comida vieja a contenedores pequeños y dejar grandes listos para Alexis',
'7. Revisar comida y tirar lo que no sirva',
'--- DESPUÉS DE PRODUCCIÓN (2 DÍAS — EMPAQUE Y LIMPIEZA PROFUNDA) ---',
'8. Empacar producción nueva (CRÍTICO)',
'9. Empacar salsas (máximo 8 jars) y proteína, arroz, frijoles (máximo 4)',
'10. Limpiar refris y organizar (desechar si algo no sirve)',
'11. Limpiar ollas express / Instant Pots',
'12. Limpiar y organizar repisas de metal (incluyendo área de microondas)',
'13. Mover refri largo y mesa de metal y limpiar pisos',
'14. Limpiar paredes cocina (área refri largo y de cocina)',
'15. Limpieza profunda parrilla y limpiar carritos (negro y de metal)',
'--- RESTOCK SEMANAL DE COCINA Y PEDIDOS A PROVEEDORES ---',
'16. Restock Productos Cocina Semanales (Mínimos): Horchata, Leche Evaporada, Condensada (2) | Vainilla (1) | Mole (2) | Chile Ancho, Guajillo, Pasilla (2 lbs c/u) | Tortilla Taquera (7) | Tortilla Enchiladas 90ct (1)',
'17. Revisar Contenedores (Tacos x4/x3/x2/x1, Enchiladas, Chilaquiles, Platos, Salsa 1oz, Vasos Horchata, Deli, Arroz/Frijol) — [Lunes o Jueves]',
'18. Revisar Materia Prima (Verdura Sábado, Tamales y Restock Tienda Domingo, Ajo / Frijol y Arroz / Carnes Martes) y Enviar Niveles en iPad [Lunes]'
]
},
{
id: 'kitchen-daily-coc',
title: 'Kitchen Daily Checklist (Opening, Service & Close)',
titleEs: 'Checklist Diario de Cocina (Apertura, Servicio y Cierre)',
category: 'kitchen_daily',
youtubeId: 'dQw4w9WgXcQ',
description: 'Unified single-person daily kitchen checklist for the chef, separated into Morning Prep & Heating, Midday Service & 4 PM Inventory Count, and Kitchen Closing.',
descriptionEs: 'Checklist diario unificado para el chef con secciones para Preparación de Mañana, Servicio de 12–4 PM y Conteo Diario, y Cierre de Cocina.',
chapters: [
{ time: '0:00', label: 'Section 1: Morning Line Setup & Heating (11:30 AM)' },
{ time: '1:45', label: 'Section 2: 12–4 PM Service, Tamales & 4 PM Count' },
{ time: '3:30', label: 'Section 3: Kitchen Closure, Cooling & Sanitizing' }
],
steps: [
'--- SECTION 1: MORNING PREP & HEATING (11:30 AM – 12:00 PM) ---',
'1. Turn on Instant Pots, warmers, and flat-top grill; verify kitchen refrigerator temperatures.',
'2. Heat all 7 Main Proteins for service: Birria Stew, Pork Carnitas, Pork Cochinita, Chicken Tinga, Chicken Plain, Beef Tinga, and Rajas Champiñones.',
'3. Heat Daily Sides: Refried Beans, Spicy Refried Beans, and Mexican Rice.',
'4. Prep Weekend / Daily Line Garnishes: Chopped Cilantro, White Onion, Pickled Red Onion, Chiles, Limes, and 1oz Taco Salsa Cups.',
'5. Check house production salsas on the line: Roja Tatemada, Roja Picosa, Verde Cruda, Verde Clásica, Verde Tatemada, Mole, and Birria Consomé.',
'--- SECTION 2: MIDDAY SERVICE & 4:00 PM INVENTORY COUNT (12:00 PM – 4:00 PM) ---',
'6. Maintain hot line temperatures and portion standards across Enchiladas x3, Chilaquiles, Quesabirria, Tacos (x4, x3, x2, x1), and steamed Tamales.',
'7. Replenish Mexican Rice, Refried Beans, Spicy Beans, Tortilla Taquera, and Tortilla Enchiladas during rush.',
'8. At 4:00 PM (end of kitchen hours), log the Daily Inventory Count of all 7 Proteins, 2 Beans, and Rice in this iPad app.',
'--- SECTION 3: KITCHEN CLOSING & SANITIZING ---',
'9. Cool and transfer remaining proteins, Refried Beans, Spicy Beans, and Mexican Rice into labeled containers (use green tape with date) and refrigerate.',
'10. Seal and refrigerate all salsas, sour cream, queso fresco, and prepped vegetables.',
'11. Wash and sanitize pressure cookers / Instant Pots, grill surface, ladles, cutting boards, and stainless steel prep tables.',
'12. Sweep and mop kitchen floor, empty kitchen trash/compost, and leave kitchen ready for next shift.'
],
stepsEs: [
'--- SECCIÓN 1: PREPARACIÓN Y CALENTAMIENTO DE LÍNEA (11:30 AM – 12:00 PM) ---',
'1. Encender Instant Pots, calentadores y parrilla; verificar temperaturas de refrigeradores de cocina.',
'2. Calentar las 7 Proteínas Principales: Birria, Carnitas, Cochinita, Tinga de Pollo, Pollo Natural, Tinga de Res y Rajas con Champiñones.',
'3. Calentar Guarniciones: Frijoles Refritos, Frijoles Refritos Picantes y Arroz Mexicano.',
'4. Preparar Preps de Línea: Cilantro picado, Cebolla blanca, Cebolla morada, Chiles, Limones y Salsitas para tacos (vasitos 1oz).',
'5. Verificar salsas de producción en línea: Roja Tatemada, Roja Picosa, Verde Cruda, Verde Clásica, Verde Tatemada, Mole y Consomé de Birria.',
'--- SECCIÓN 2: SERVICIO DE COCINA Y CONTEO 4:00 PM (12:00 PM – 4:00 PM) ---',
'6. Mantener temperaturas y porciones en Enchiladas x3, Chilaquiles, Quesabirria, Tacos (x4, x3, x2, x1) y Tamales.',
'7. Rellenar Arroz Mexicano, Frijoles Refritos, Frijoles Picantes, Tortilla Taquera y Tortilla Enchiladas durante el turno.',
'8. A las 4:00 PM (cierre de cocina caliente), registrar el Conteo Diario de las 7 Proteínas, 2 Frijoles y Arroz en el iPad.',
'--- SECCIÓN 3: CIERRE DE COCINA Y LIMPIEZA ---',
'9. Enfriar y guardar proteínas, Frijoles Refritos, Frijoles Picantes y Arroz en contenedores etiquetados (cinta verde con fecha) en refrigeración.',
'10. Tapar y refrigerar todas las salsas, crema, queso fresco y verduras picadas.',
'11. Lavar y desinfectar Instant Pots / ollas express, parrilla, cucharones, tablas de picar y mesas de acero inoxidable.',
'12. Barrer y trapear piso de cocina, sacar basura orgánica/cocina y dejar área limpia.'
]
},
{
id: 'caja-morning-opening',
title: 'Cashier Morning Shift Checklist — Opening',
titleEs: 'Checklist Cajero Turno Mañana — Apertura',
category: 'caja_morning',
youtubeId: 'dQw4w9WgXcQ',
description: 'Official Front-of-House Cashier opening tasks (Items 1–8). Strictly for cashiers — no kitchen cooking tasks.',
descriptionEs: 'Tareas oficiales de Apertura para Cajero (Items 1–8). Exclusivo para Front of House / Caja.',
chapters: [
{ time: '0:00', label: 'Clock In & Count Cash Register ($300)' },
{ time: '1:15', label: 'Send All 9 Refrigerator Temperatures (Photo)' },
{ time: '2:30', label: 'Open Sign, TV Menu, Sandwich Board & Plants' }
],
steps: [
'--- CASHIER OPENING (ITEMS 1–8) ---',
'0. Clock In on the POS system upon arrival.',
'1. Count cash register — $300 float (mandatory when starting shift).',
'2. Send refrigerator temperatures — all 9 refrigerators via photo.',
'3. Turn on "Open" sign and open blinds / fridge lights.',
'4. Turn on TV Menu.',
'5. Take out sandwich board and check that the writing is active.',
'6. Ensure the display refrigerator is full and notify if items are running low.',
'7. Water the plants.',
'8. Sweep outside storefront with the large black broom.'
],
stepsEs: [
'--- APERTURA DE CAJA (ITEMS 1–8) ---',
'0. Realizar Clock In en el sistema al llegar al turno.',
'1. Contar Caja ($300) — obligatorio contar al ingresar a caja.',
'2. Enviar temperatura de refrigeradores (todos - 9) — enviar fotografías de los termómetros de piso.',
'3. Prender letrero de "Open", abrir persianas y prender luces de refrigeradores.',
'4. Prender TV Menu.',
'5. Sacar sandwich board y checar que lo escrito esté activo.',
'6. Asegurar que el refri está lleno y avisar si están por faltar cosas.',
'7. Regar las plantas.',
'8. Barrer afuera con escoba grande (black).'
]
},
{
id: 'caja-midday-shift',
title: 'Cashier Midday / During Shift & Shift Handover',
titleEs: 'Checklist Cajero Durante Turno y Entrega de Turno',
category: 'caja_midday',
youtubeId: 'dQw4w9WgXcQ',
description: 'Official Front-of-House Cashier duties during the shift and before handing over to the evening cashier (Items 9–15).',
descriptionEs: 'Tareas oficiales de Cajero Durante el Turno y antes de entregar al turno de la tarde (Items 9–15).',
chapters: [
{ time: '0:00', label: 'During Shift: Veggies Waste, Fronting & Open Box' },
{ time: '1:50', label: 'Repackaging Chilies/Spices & Expiration Dates' },
{ time: '3:10', label: 'Change of Shift: Outgoing Cashier Handover' }
],
steps: [
'--- DURING SHIFT (ITEMS 9–12) ---',
'9. Check vegetables, remove any damaged ones, and discard/log them as Waste.',
'10. Front and organize store shelves & verify prices are updated.',
'11. Do Open Box products if necessary — one invoice per shift.',
'12. Check if chilies/spices need to be repackaged.',
'12b. Check expiration dates on fresh food — HIGH IMPORTANCE.',
'--- CHANGE OF SHIFTS: OUTGOING STAFF (ITEMS 13–15) ---',
'13. Clean customer dining tables.',
'14. Sweep floor if necessary.',
'15. Tidy up, front, and organize the store before leaving.'
],
stepsEs: [
'--- DURANTE EL TURNO (ITEMS 9–12) ---',
'9. Checar verduras, sacar lo dañado y darlo de baja como Waste.',
'10. Frontear y organizar tienda (obligatorio durante el turno y verificar precios actualizados).',
'11. Hacer Open Box productos si es necesario (una sola factura por turno).',
'12. Checar si hace falta empacar Chiles/Especies.',
'12b. Verificar caducidades en comida fresca (ALTA IMPORTANCIA).',
'--- CAMBIO DE TURNO: PERSONAL SALIDA (ITEMS 13–15) ---',
'13. Limpiar mesas.',
'14. Barrer si es necesario.',
'15. Frontear y organizar tienda antes de entregar turno.'
]
},
{
id: 'caja-evening-closing',
title: 'Cashier Evening Shift, Closing & POS Cash-Out',
titleEs: 'Checklist Cajero Turno Tarde, Cierre y Corte de Caja',
category: 'caja_evening',
youtubeId: 'dQw4w9WgXcQ',
description: 'Official Front-of-House Evening Cashier tasks: starting shift register count, store closing, and POS cash-out (Items 16–30).',
descriptionEs: 'Tareas oficiales del Cajero de Tarde: conteo inicial de caja, cierre de tienda y corte de caja (Items 16–30).',
chapters: [
{ time: '0:00', label: 'Shift Start: Clock In & Count $300 Register Float' },
{ time: '0:45', label: 'Store Closing: Counter, Scale, Tables, Sweep & Mop' },
{ time: '1:45', label: 'Red Bucket, Open Fridge Water, Trash & TV' },
{ time: '3:10', label: 'Cash Out: Receipts, $300 Float & Envelope' }
],
steps: [
'--- SHIFT START / HANDOVER (ITEM 16) ---',
'16. Incoming Cashier: Clock in and count cash register — $300 float (verify handover before starting).',
'--- STORE CLOSING (ITEMS 17–24) ---',
'17. Front desk and store organization — leave shelves fully fronted.',
'18. Clean counter (EVERYTHING: scale, computers, card machine, and sales desk).',
'19. Clean restaurant dining tables.',
'20. Sweep and mop — be sure to clean the floor where the tables, storage, and office are located.',
'21. Clean mop and leave it in the bathroom sink.',
'22. Empty red bucket AND open-fridge water bucket.',
'23. Take out trash from all bins.',
'24. Turn off TV Menu and display lights.',
'--- POS CASH OUT (ITEMS 25–30) ---',
'25. Check that there are no suspended invoices in POS.',
'26. Include card-machine printed batch receipt (8:15 PM) or reports printed at the cash register.',
'27. Count cash register — $300 float.',
'28. Secure cash register float in drawer.',
'29. Leave cash-out envelope in drawer — write the date on the envelope.',
'30. Check and notify immediately if change/coins are needed — CRITICAL & Clock Out.'
],
stepsEs: [
'--- INICIO DE TURNO / CAMBIO DE CAJA (ITEM 16) ---',
'16. Personal Ingreso: Realizar Clock In y Contar Caja ($300) para confirmar el cambio de turno.',
'--- CIERRE DE TIENDA (ITEMS 17–24) ---',
'17. Frontear y organizar tienda al cierre.',
'18. Limpiar counter (TODO: incluir báscula, computadoras, máquina de tarjetas y área de ventas).',
'19. Limpiar mesas restaurante.',
'20. Barrer y trapear (asegúrense de limpiar el piso donde están las mesas, storage y oficina).',
'21. Limpiar trapeador y dejarlo en sink baño.',
'22. Tirar agua de cubeta roja Y de open fridge.',
'23. Sacar basura.',
'24. Apagar TV.',
'--- CORTE DE CAJA (ITEMS 25–30) ---',
'25. Revisar que no haya facturas suspendidas.',
'26. Incluir recibo impreso por máquina de tarjetas (8:15) si es posible o reportes ya impresos en caja registradora.',
'27. Contar Caja ($300).',
'28. Resguardar caja dinero en cajón.',
'29. Dejar corte en cajón (escribir en sobre la fecha).',
'30. Revisar y avisar si hace falta cambio (CRÍTICO) y realizar Clock Out en el sistema.'
]
},
{
id: 'caja-weekly-cleaning',
title: 'Cashier Weekly Cleaning & Price/Expiry Audit',
titleEs: 'Limpieza Semanal de Tienda, Precios y Refris',
category: 'caja_weekly',
youtubeId: 'dQw4w9WgXcQ',
description: 'Weekly Front-of-House store cleaning, shelf price verification, refrigerator cleaning, and FOH supplies check (Tasks 1–11).',
descriptionEs: 'Tareas semanales de limpieza de tienda, revisión de precios por área, limpieza de refrigeradores de piso y revisión de supplies (Tareas 1–11).',
chapters: [
{ time: '0:00', label: 'Storage & Shelf Price Verification (Sabritas, Chiles, Salsas, Candy)' },
{ time: '1:45', label: 'Office, Mats, Baskets, Scale, Windows & Supplies Check' },
{ time: '3:15', label: 'Store Refrigerators Cleaning & Expiration Date Audit' }
],
steps: [
'--- STORAGE & SHELF PRICE / CLEANING AUDIT (TASKS 1 & 2) ---',
'1. Review and organize product storage (Elena).',
'2a. Clean & verify prices: Sabritas Area & Chilies and Beans Area.',
'2b. Clean & verify prices: Cosmetics Area, Salsas Area & Central Area.',
'2c. Clean and organize Blue Candy Shelf & move blue shelf to clean floor underneath.',
'--- STORE DEEP CLEANING & SUPPLIES (TASKS 3–8 & 11) ---',
'3. Organize and clean office and storage.',
'4. Vacuum floor mats — Mondays/Sundays.',
'5. Clean shopping baskets — scrub with scouring pad if very dirty.',
'6. Clean cash register area, floors, and scale — Tuesdays.',
'7. Clean store windows and glass — Saturdays.',
'8. Check FOH Store Supplies (Bags, POS rolls, cleaning items) — Wednesdays/Thursdays.',
'11. Clean bathroom thoroughly.',
'--- FRONT OF HOUSE REFRIGERATORS & EXPIRATION DATES (TASKS 9 & 10) ---',
'9a. Clean Vegetables Refrigerator (Paloma/Idhana).',
'9b. Clean Soft Drinks, Tortillas, and Cheese Refrigerators.',
'9c. Clean Open Fridge (Prepared Food) and Store Freezer.',
'10. Check expiration dates across all store products (Elena/Idhana).'
],
stepsEs: [
'--- STORAGE Y LIMPIEZA / PRECIOS DE ESTANTES (TAREAS 1 Y 2) ---',
'1. REVISAR y organizar Storage de productos (Elena).',
'2a. Limpiar y revisar PRECIOS: Área Sabritas y Área Chiles y Frijoles (Elena, Karen, Rosa).',
'2b. Limpiar y revisar PRECIOS: Área Cosméticos, Área Salsas y Área Central.',
'2c. Limpiar y organizar Estante Azul Dulces y mover estante azul para limpiar pisos (Irasema).',
'--- LIMPIEZA GENERAL DE TIENDA Y SUPPLIES (TAREAS 3–8 Y 11) ---',
'3. Organizar y limpiar oficina y storage.',
'4. Aspirar tapetes (Lunes / Domingo).',
'5. Limpiar canastas (usar estropajo si está muy sucia — Miércoles).',
'6. Limpiar área de caja, pisos y báscula (Martes).',
'7. Limpiar ventanas y vidrios (Sábado).',
'8. Revisar SUPPLIES de tienda y caja (Miércoles / Jueves — Karen/Rosa).',
'11. Limpiar baño.',
'--- LIMPIEZA DE REFRIGERADORES DE TIENDA Y CADUCIDADES (TAREAS 9 Y 10) ---',
'9a. Limpiar refrigerador de Verduras (Paloma / Idhana).',
'9b. Limpiar refrigeradores de Refrescos, Tortillas y Quesos.',
'9c. Limpiar Open Fridge (comida) y Congelador.',
'10. Revisar Caducidades de productos en tienda (Elena / Idhana).'
]
}
];
let currentTrainingCategory = 'all';
let checklistProgressState = {};
let weeklyChecklistMeta = {}; // { [modId]: { [stepIdx]: { staff, day } } }
let weeklyChecklistWeekKey = ''; // ISO Monday date string (YYYY-MM-DD) so weekly tasks persist Mon-Sun!
let checklistStepAssignees = {}; // { [modId]: { [stepIdx]: "StaffName" } }
let customChecklistSteps = {}; // { [modId]: { steps: [...], stepsEs: [...] } }
let editingChecklistModId = null;
let _checklistEditDraft = null;
let _chkDragSrcIdx = null;
let _weeklyOverviewStaffFilter = 'all';

function applyCustomChecklistStepsToModules_() {
if (!customChecklistSteps || typeof customChecklistSteps !== 'object') return;
(trainingModules || []).forEach(mod => {
const saved = customChecklistSteps[mod.id];
if (!saved) return;
if (Array.isArray(saved.steps) && saved.steps.length > 0) mod.steps = saved.steps.slice();
if (Array.isArray(saved.stepsEs) && saved.stepsEs.length > 0) mod.stepsEs = saved.stepsEs.slice();
});
}

function getAssignableStaffNames_() {
const list = (Array.isArray(employees) ? employees : []).filter(n => n && n !== 'Open Shift');
return Array.from(new Set(list));
}
function getCurrentWeekMondayKey(dateObj) {
const d = new Date(dateObj || Date.now());
const day = d.getDay(); // 0=Sun, 1=Mon, ...
const diff = (day === 0 ? -6 : 1 - day);
d.setDate(d.getDate() + diff);
return getLocalDateKey(d);
}
let checklistNotesState = {};
let checklistSubmissionsLog = [];
let checklistHistoryArchive = []; // Persistent multi-day database of checklist completions & missed tasks (90 days)
const CHECKLIST_HISTORY_VAULT_KEY = 'sombreros_checklist_history_vault_v1';
let chkHistActiveTab = 'log';      // 'log' | 'missed' | 'staff'
let chkHistDaysRange = 7;          // 7 | 14 | 30 | 999
let chkHistDeptFilter = 'all';     // 'all' | 'daily' | 'weekly' | 'kitchen' | 'cashier'
let chkHistStaffFilter = 'all';
let chkHistExpandedIds = {};
let completedChecklistsToday = {}; // { [modId]: { time, staff, completedCount, totalCount, notes, expanded } }
let completedSectionsCollapseState = {}; // { [modId_secIdx]: false (collapsed) | true (expanded) }
let adminRequestsForceExpanded = false;
let selectedCashierHomeChecklistCat = null;
let selectedChefHomeChecklistCat = null;
let selectedChefDailySectionFilter = 'auto'; // 'auto', 'all', 'morning', 'service', 'closing'
let monthlyStockCountDay = 1;
let overdueAlertDays = 2; // Day of the month (1-28) when the Monthly FOH Stock Count card appears below the checklist
let previewMonthlyStockCard = false;
let countState = {
birria: 5,
carnitas: 4,
cochinita: 3,
tinga_c: 8,
chicken_plain: 5,
tinga_b: 4,
rajas: 2,
beans_refried: 3,
beans_spicy: 2,
mexican_rice: 4,
tamales_red: 3,
tamales_green: 2
};
let activeOrderMeats = {};
let activeAutoVeggies = {};
let activeManualVeggies = {};
let orderToggles = {};
let bundleTally = { verde_cruda: 0, verde_classica: 0, roja_picosa: 0, salsa_roja: 0 };
let singleTally = {};
let sessionHistory = [];
let hasOrderedToday = false;
let meatOrderedInSession = {};
let recentlyOrderedItems = {};
let lastLevelTimestamp = "Loaded Live Defaults";
let lastFormattedWhatsAppText = "";
let lastGeneratedDistributorDrafts = [];
let adminNotifyConfig = {
enabled: true,
alertEmails: '',
pushWebhookUrl: '',
notifyOrders: true,
notifyCashOuts: true,
notifyDiscountRequests: true,
notifyStockRed: false,
notifyStockEmpty: true,
notifyChecklistMissed: false,
notifyWeeklyOverdue: false,
notifyExpiryUrgent: false,
notifyCostSpike: false,
repeatMissThreshold: 2,
weeklyOverdueWeeks: 4,
pushOrders: true,
pushCashOuts: true,
pushDiscounts: true,
pushStockRed: true,
pushStockEmpty: true,
pushChecklistMissed: true,
pushWeeklyOverdue: true,
pushExpiryUrgent: true,
pushCostSpike: true
};
let distributorConfig = {
butcher: {
label: 'Butcher / Meat Distributor (Delivers Mon–Sat)',
vendorName: 'Meat Supplier (Delivery Mon–Sat)',
email: '',
cc: ''
},
produce: {
label: 'Produce & Persia Foods (Veggies & Peeled Garlic)',
vendorName: 'Produce Wholesale & Persia Foods',
email: '',
cc: ''
},
packaging: {
label: 'FE — Containers & Single-Use Supplier (Delivers Tue & Fri)',
vendorName: 'FE Packaging & Containers',
email: '',
cc: ''
}
};
let employees = ['Open Shift'];
const colorPalette = ['#EF4444', '#6366F1', '#F59E0B', '#22C55E', '#10B981', '#A855F7', '#EC4899', '#3B82F6', '#14B8A6', '#8B5CF6'];
let employeeColors = { 'Open Shift': '#FF5A5F' };
let employeePins = {};
let employeeRoles = {};
let selectedFeedbackCategory = 'slowdown';
let teamFeedbackItems = [
{
id: 'fb-1',
category: 'slowdown',
textEn: 'Filling 2oz salsa cups during the 12:30 PM lunch rush slows down the taco line — pre-portioning 40 cups at 11:30 AM would save 15 mins.',
textEs: 'Llenar vasitos de salsa de 2oz en plena hora pico (12:30 PM) atrasa la línea — llenar 40 vasitos a las 11:30 AM nos ahorraría 15 min.',
author: 'Oscar',
time: 'Yesterday',
votedBy: ['Oscar', 'Maria', 'Ana'],
resolved: false
},
{
id: 'fb-2',
category: 'equipment',
textEn: 'Heavy refrigerators are hard to pull out for the weekly deep clean — adding lockable caster wheels would make cleaning behind them much faster.',
textEs: 'Los refrigeradores son pesados de mover para la limpieza semanal — ponerles llantas con freno haría mucho más rápido limpiar atrás.',
author: 'Oscar',
time: '2 days ago',
votedBy: ['Oscar', 'Carlos'],
resolved: false
},
{
id: 'fb-3',
category: 'supplies',
textEn: 'Label the small fridge containers with masking tape + day of the week when emptying refrigerators so morning shift grabs the oldest batch first.',
textEs: 'Etiquetar los contenedores pequeños con cinta y fecha al vaciar los refrigeradores para que el turno de la mañana use primero lo más antiguo.',
author: 'Maria',
time: '3 days ago',
votedBy: ['Maria', 'Sofia'],
resolved: false
}
];
let currentLoggedInUser = '';
let isUserAuthenticated = false;
let hasCompletedInitialCloudSync = false;
let countStateUpdatedAt = 0;
let countItemUpdatedAt = {};
let cookingInProgress = {};
let proteinPrepMeta = {};
let kitchenStockHistory = [];
let stockTrendsSelectedId = 'rajas';
let stockTrendsRangeDays = 7;
let stockTrendsSelectedDateKey = null;
let stockTrendsChartInstance = null;
let historyActiveSectionTab = 'all';
let adminNotificationFeed = [];
let countUpdatedByRole = '';
let rosterUpdatedAt = 0;
let scheduleUpdatedAt = 0;
let enteredPinBuffer = '';
const defaultSchedule = [
{ day: 'Monday', am_cashier: 'Open Shift', pm_cashier: 'Open Shift', extra_shifts: [] },
{ day: 'Tuesday', am_cashier: 'Open Shift', pm_cashier: 'Open Shift', extra_shifts: [] },
{ day: 'Wednesday', am_cashier: 'Open Shift', pm_cashier: 'Open Shift', extra_shifts: [] },
{ day: 'Thursday', am_cashier: 'Open Shift', pm_cashier: 'Open Shift', extra_shifts: [] },
{ day: 'Friday', am_cashier: 'Open Shift', pm_cashier: 'Open Shift', extra_shifts: [] },
{ day: 'Saturday', am_cashier: 'Open Shift', pm_cashier: 'Open Shift', extra_shifts: [] },
{ day: 'Sunday', am_cashier: 'Open Shift', pm_cashier: 'Open Shift', extra_shifts: [] }
];
let currentSchedule = JSON.parse(JSON.stringify(defaultSchedule));
let editingSchedule = [];
let inventoryChartInstance = null;
let tamalesChartInstance = null;
function getEmployeeColor(name) {
if (!name) return '#FF5A5F';
if (!employeeColors[name]) {
const idx = Object.keys(employeeColors).length % colorPalette.length;
employeeColors[name] = colorPalette[idx];
}
return employeeColors[name];
}
function hexToRgba(hex, alpha) {
if (!hex || hex[0] !== '#') return `rgba(255, 90, 95, ${alpha})`;
const r = parseInt(hex.slice(1, 3), 16) || 255;
const g = parseInt(hex.slice(3, 5), 16) || 90;
const b = parseInt(hex.slice(5, 7), 16) || 95;
return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
const defaultAdminUsers = ['Patricia', 'Benedict', 'Management', 'Owner', 'Admin'];
const kitchenAndManagementUsers = ['Patricia', 'Benedict', 'Oscar', 'Management', 'Owner', 'Admin'];
function getUserRoleType(name) {
if (!name) return 'cashier';
if (employeeRoles && employeeRoles[name]) return employeeRoles[name];
if (defaultAdminUsers.includes(name)) return 'admin';
if (name === 'Oscar') return 'kitchen';
return 'cashier';
}
function isAdminUser(name) {
return getUserRoleType(name) === 'admin';
}
function isKitchenOrManagementRole(name) {
const r = getUserRoleType(name);
return r === 'admin' || r === 'kitchen' || kitchenAndManagementUsers.includes(name);
}
function applyRoleVisibility(name) {
const roleType = getUserRoleType(name);
const isAdmin = roleType === 'admin';
const isKitchen = isAdmin || roleType === 'kitchen';
const isCashier = isAdmin || roleType === 'cashier';
const chefCardEl = document.getElementById('chef-home-checklist-card');
const cashierCardEl = document.getElementById('cashier-home-checklist-card');
if (chefCardEl) chefCardEl.style.display = isAdmin ? 'none' : '';
if (cashierCardEl) cashierCardEl.style.display = isAdmin ? 'none' : '';
document.querySelectorAll('.role-kitchen-only').forEach(el => {
if (el.closest('#view-home')) {
el.classList.toggle('role-hidden', !isKitchen);
} else {
el.classList.toggle('role-hidden', !(isKitchen || isAdmin));
}
});
document.querySelectorAll('.role-cashier-only').forEach(el => {
if (el.closest('#view-home')) {
el.classList.toggle('role-hidden', isKitchen);
} else {
el.classList.toggle('role-hidden', !(isCashier || isAdmin));
}
});
document.querySelectorAll('.role-admin-only').forEach(el => {
el.classList.toggle('role-hidden', !isAdmin);
});
const roleBanner = document.getElementById('menu-role-banner');
if (roleBanner) {
roleBanner.style.background = isAdmin ? 'rgba(99, 102, 241, 0.14)' : 'var(--bg-layer-2)';
roleBanner.style.color = isAdmin ? 'var(--brand-red)' : 'var(--text-secondary)';
roleBanner.style.borderColor = isAdmin ? 'var(--brand-red)' : 'var(--card-border)';
if (typeof isTempStockCountUser === 'function' && isTempStockCountUser()) {
roleBanner.innerText = currentLang === 'es'
? 'Rol: Conteo de Tienda Temporal (24h)'
: 'Role: Temp Stock Counter (Store Stock Count Only)';
} else if (isAdmin) {
roleBanner.innerText = currentLang === 'es'
? `Rol: Administrador (${name} • Acceso Total)`
: `Role: Admin (${name} • Full Store & Roster Access)`;
} else if (isKitchen) {
roleBanner.innerText = currentLang === 'es'
? 'Rol: Cocina y Producción (COC)'
: 'Role: Kitchen & Production';
} else {
roleBanner.innerText = currentLang === 'es'
? 'Rol: Cajero / Tienda (CAJA - FOH)'
: 'Role: Front-of-House Cashier';
}
}
const fohTitle = document.getElementById('foh-welcome-title');
if (fohTitle) {
fohTitle.innerText = currentLang === 'es'
? `Hola, ${name} — Panel de Cajero (CAJA)`
: `Welcome, ${name} — Cashier Shift Workspace`;
}
applySmartChecklistCategoryForUser(name);
}
function getSmartDefaultChecklistCategory(name) {
const isKitchen = isKitchenOrManagementRole(name);
const now = new Date();
const mins = now.getHours() * 60 + now.getMinutes();
const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const todayName = dayNames[now.getDay()];
if (isKitchen) {
return now.getDay() === 0 ? 'kitchen_weekly' : 'kitchen_daily';
}
const todaySched = (currentSchedule || []).find(s => s.day === todayName);
if (mins < 240) {
return 'caja_evening';
}
if (todaySched && todaySched.pm_cashier === name && mins >= 930) {
return 'caja_evening';
}
if (mins < 810) {
return 'caja_morning';
} else if (mins < 975) {
return 'caja_midday';
} else {
if (todaySched && todaySched.am_cashier === name && mins < 1005) {
return 'caja_midday';
}
return 'caja_evening';
}
}
function applySmartChecklistCategoryForUser(name) {
const smartCat = getSmartDefaultChecklistCategory(name || currentLoggedInUser);
currentTrainingCategory = smartCat;
if (smartCat.startsWith('caja_')) {
selectedCashierHomeChecklistCat = smartCat;
} else if (smartCat.startsWith('kitchen_')) {
selectedChefHomeChecklistCat = smartCat;
}
document.querySelectorAll('#view-training .training-filter-btn').forEach(b => {
const oc = b.getAttribute('onclick') || '';
b.classList.toggle('active', oc.includes(`'${smartCat}'`));
});
}
function setLoggedInUser(name) {
currentLoggedInUser = name;
const col = getEmployeeColor(name);
const headerName = document.getElementById('header-user-name');
const headerDot = document.getElementById('header-user-dot');
const menuName = document.getElementById('menu-user-name');
const menuDot = document.getElementById('menu-user-dot');
const splashStay = document.getElementById('splash-stay-user-label');
if (headerName) headerName.innerText = name;
if (headerDot) headerDot.style.background = col;
if (menuName) menuName.innerText = name;
if (menuDot) menuDot.style.background = col;
if (splashStay) splashStay.innerText = `Return to Home (Stay as ${name})`;
const studioName = document.getElementById('studio-user-name');
const studioDot = document.getElementById('studio-user-dot');
const railInitials = document.getElementById('rail-user-initials');
const railDot = document.getElementById('rail-user-dot');
if (studioName) studioName.innerText = name;
if (studioDot) studioDot.style.background = col;
if (railInitials) railInitials.innerText = (name || 'OS').slice(0, 2).toUpperCase();
if (railDot) railDot.style.background = col;
const kpi1Val = document.getElementById('kpi-home-1-val');
if (kpi1Val) {
const roleLabel = isKitchenOrManagementRole(name)
? (currentLang === 'es' ? 'Cocina' : 'Kitchen')
: (currentLang === 'es' ? 'Caja (FOH)' : 'Cashier');
kpi1Val.innerText = `${name} • ${roleLabel}`;
}
if (typeof cashRegisterCountMode !== 'undefined') {
cashRegisterCountMode = null;
}
if (typeof cashierHomeCashOutExpanded !== 'undefined') {
cashierHomeCashOutExpanded = null;
cashierHomeCashOutUserToggled = false;
cashierHomeChecklistCollapsed = false;
cashierHomeVeggiesExpanded = false;
cashierHomeScheduleExpanded = false;
}
if (typeof mountCashOutFormIn === 'function') mountCashOutFormIn('view');
applyRoleVisibility(name);
}
function updatePinCloudSyncPillUI(text, stateType) {
const pill = document.getElementById('pin-cloud-sync-pill');
if (!pill) return;
pill.innerText = text;
if (stateType === 'ok') {
pill.style.color = 'var(--green-zone)';
pill.style.background = 'rgba(16,185,129,0.12)';
pill.style.borderColor = 'rgba(16,185,129,0.40)';
} else if (stateType === 'warn') {
pill.style.color = 'var(--amber-zone)';
pill.style.background = 'rgba(245,158,11,0.12)';
pill.style.borderColor = 'rgba(245,158,11,0.40)';
} else {
pill.style.color = '#38BDF8';
pill.style.background = 'rgba(56,189,248,0.10)';
pill.style.borderColor = 'rgba(56,189,248,0.35)';
}
}
function openPinLoginOverlay(customMsg) {
enteredPinBuffer = '';
setPinKeypadBusyUI_(false);
updatePinDotsUI();
const msg = document.getElementById('pin-status-msg');
if (msg) {
msg.style.color = customMsg ? 'var(--amber-zone)' : 'var(--text-muted)';
msg.innerText = customMsg || (currentLang === 'es'
? 'Ingresa tu PIN personal de 4 dígitos'
: 'Enter your personal 4-digit POS PIN');
}
const authActions = document.getElementById('pin-authenticated-actions');
const stayBtn = document.getElementById('pin-stay-btn');
if (authActions) {
if (isUserAuthenticated && currentLoggedInUser) {
authActions.style.display = 'flex';
if (stayBtn) {
stayBtn.innerText = currentLang === 'es'
? `Cancelar (${currentLoggedInUser})`
: `Cancel (Stay as ${currentLoggedInUser})`;
}
} else {
authActions.style.display = 'none';
}
}
const overlay = document.getElementById('pin-login-overlay');
if (overlay) overlay.style.display = 'flex';
}
function closePinLoginOverlay() {
// SECURITY LOCK: Never allow dismissing the PIN overlay when not authenticated!
if (!isUserAuthenticated || !currentLoggedInUser) {
const msg = document.getElementById('pin-status-msg');
if (msg) {
msg.style.color = 'var(--brand-red)';
msg.innerText = currentLang === 'es'
? 'Debes ingresar tu PIN de 4 dígitos para continuar.'
: 'Please enter your 4-digit POS PIN to sign in.';
}
return;
}
window._pendingStockCountAfterPin = false;
window._pendingStockCountAfterPin = false;
const overlay = document.getElementById('pin-login-overlay');
if (overlay) overlay.style.display = 'none';
}
function lockSombrerosApp() {
const prevSess = getStoredAuthSession();
clearStoredAuthSession();
if (prevSess && prevSess.token && cloudWebAppUrl && !(typeof isRunningInsideGoogleAppsScript === 'function' && isRunningInsideGoogleAppsScript())) {
try {
const fn = window._sombrerosNativeFetch || window.fetch;
fn(cloudWebAppUrl.split('?')[0], {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify({ action: 'logoutSession', setupKey: getStoreSetupKey(), sessionToken: prevSess.token })
}).catch(() => {});
} catch (e) {}
}
if (typeof stopInlineGroceryCamera === 'function') stopInlineGroceryCamera();
isUserAuthenticated = false;
currentLoggedInUser = '';
enteredPinBuffer = '';
try {
employeePins = {};
if (typeof businessBaseline !== 'undefined') businessBaseline = null;
window.localStorage.removeItem(SOMBREROS_STORAGE_KEY);
} catch (e) {}
const headerName = document.getElementById('header-user-name');
const studioName = document.getElementById('studio-user-name');
if (headerName) headerName.innerText = 'Locked';
if (studioName) studioName.innerText = 'Locked';
openPinLoginOverlay();
}
function renderQuickStaffPinButtons() {
}
function quickSelectStaffPin(empName) {
// Disabled for security — PIN required
openPinLoginOverlay();
}
function findEmployeeByPin(pinStr) {
const target = String(pinStr || '').trim();
if (target.length !== 4) return null;
// Check active roster employees first, then any remaining keys in employeePins
const orderedNames = [...(employees || []).filter(e => e && e !== 'Open Shift'), ...Object.keys(employeePins || {})];
const seen = {};
for (let i = 0; i < orderedNames.length; i++) {
const emp = orderedNames[i];
if (!emp || seen[emp]) continue;
seen[emp] = true;
const stored = String((employeePins && employeePins[emp]) || '').trim();
if (stored && stored === target) return emp;
}
return null;
}
function completeAuthenticatedSignIn(empName, serverRole, opts) {
const deferCloudSync = Boolean(opts && opts.deferCloudSync);
const isTempNow = (serverRole === 'temp_stock_count' || empName === 'Temp Admin' || String(empName || '').indexOf('Temp Stock') === 0);
if (isTempNow) {
  employeeRoles[empName] = 'temp_stock_count';
} else if (serverRole) {
  employeeRoles[empName] = serverRole;
  window._sscPreviousCashierName = '';
}
isUserAuthenticated = true;
setLoggedInUser(empName);
const wantStockCount = Boolean(window._pendingStockCountAfterPin);
closePinLoginOverlay();
if (isTempNow || isTempStockCountUser() || (wantStockCount && isAdminUser(empName))) {
  if (typeof applyTempStockScopeUI === 'function') applyTempStockScopeUI();
  if (typeof openStoreStockCountView === 'function') openStoreStockCountView();
  else switchView('store-stock-count');
} else {
  if (typeof applyTempStockScopeUI === 'function') applyTempStockScopeUI();
  switchView('home');
}
if (!deferCloudSync && !(typeof isRunningInsideGoogleAppsScript === 'function' && isRunningInsideGoogleAppsScript())) {
hasCompletedInitialCloudSync = false;
pullSombrerosStateFromCloud(false);
}
setTimeout(() => {
if (!isTempNow && !(typeof isTempStockCountUser === 'function' && isTempStockCountUser())) {
if (typeof triggerSideMenuBounceHint === 'function') triggerSideMenuBounceHint();
if (typeof maybeLaunchFirstTimeTour === 'function') maybeLaunchFirstTimeTour(empName);
}
showProcedureUpdateToastIfUnread();
}, 350);
}

function pressPinDigit(digit) {
if (_pinVerifyInFlight || enteredPinBuffer.length >= 4) return;
enteredPinBuffer += String(digit);
updatePinDotsUI();
if (enteredPinBuffer.length === 4) {
const attemptPin = enteredPinBuffer;

if (!(typeof isRunningInsideGoogleAppsScript === 'function' && isRunningInsideGoogleAppsScript())) {
if (!isDevicePairedForWebHub()) {
enteredPinBuffer = '';
updatePinDotsUI();
openDevicePairingPanel('Pair this device with your Store Setup Key first.');
return;
}
const rosterMatch = findEmployeeByPin(attemptPin);
const hintMatch = !rosterMatch ? lookupCachedPinHint_(attemptPin) : null;
const optimisticEmp = rosterMatch || (hintMatch ? hintMatch.user : null);
const optimisticRole = rosterMatch ? getUserRoleType(rosterMatch) : (hintMatch ? hintMatch.role : null);
const msg = document.getElementById('pin-status-msg');
const prevLoggedUser = String(currentLoggedInUser || '').trim();
if (prevLoggedUser && prevLoggedUser !== 'Temp Admin' && prevLoggedUser !== 'Locked' && !isTempStockCountUser()) {
  window._sscPreviousCashierName = prevLoggedUser;
}
_pinVerifyInFlight = true;
if (optimisticEmp) {
// Instant zero-wait unlock from local roster / salted device hint; defer cloud pulls until server mints sessionToken!
try { loadSombrerosState(); } catch (e) {}
completeAuthenticatedSignIn(optimisticEmp, optimisticRole, { deferCloudSync: true });
} else {
setPinKeypadBusyUI_(true);
if (msg) {
msg.style.color = '#38BDF8';
msg.innerText = currentLang === 'es' ? '🔐 Verificando PIN… espera un momento' : '🔐 Signing in… please wait';
}
}
verifyPinAgainstServer(attemptPin, {}).then(res => {
_pinVerifyInFlight = false;
setPinKeypadBusyUI_(false);
if (res && res.ok && res.token && res.user) {
saveStoredAuthSession(res);
const resIsTemp = Boolean(res.isTempAdminPin || res.role === 'temp_stock_count');
if (!resIsTemp) saveCachedPinHint_(attemptPin, res.user, res.role);
if (!optimisticEmp || currentLoggedInUser !== res.user || resIsTemp) {
completeAuthenticatedSignIn(res.user, resIsTemp ? 'temp_stock_count' : res.role);
} else {
if (res.role) employeeRoles[res.user] = res.role;
hasCompletedInitialCloudSync = false;
pullSombrerosStateFromCloud(false);
}
} else if (res && res.authError === 'INVALID_SETUP_KEY') {
handleServerAuthRejection('INVALID_SETUP_KEY', res.error || 'Store Setup Key invalid or rotated.');
} else {
const isNetworkErr = Boolean(res && res.error && String(res.error).toLowerCase().indexOf('network error') !== -1);
if (optimisticEmp && isNetworkErr) {
if (typeof showTopToast === 'function') {
showTopToast({ title: '☁ Connection Slow', message: 'Signed in locally — retrying server session in background…', variant: 'amber', durationMs: 3200 });
}
setTimeout(() => {
verifyPinAgainstServer(attemptPin, {}).then(retryRes => {
if (retryRes && retryRes.ok && retryRes.token && retryRes.user) {
saveStoredAuthSession(retryRes);
hasCompletedInitialCloudSync = false;
pullSombrerosStateFromCloud(false);
}
}).catch(() => {});
}, 2500);
return;
}
if (optimisticEmp) {
removeCachedPinHint_(attemptPin);
clearStoredAuthSession();
isUserAuthenticated = false;
currentLoggedInUser = '';
openPinLoginOverlay();
}
const errEl = document.getElementById('pin-status-msg');
if (errEl) {
errEl.style.color = 'var(--brand-red)';
errEl.innerText = (res && res.error) ? res.error : (currentLang === 'es' ? 'PIN no reconocido. Intenta de nuevo.' : 'PIN not recognized. Try again.');
}
setTimeout(() => {
enteredPinBuffer = '';
updatePinDotsUI();
}, 300);
}
});
return;
}

const matchedEmp = findEmployeeByPin(attemptPin);
if (matchedEmp) {
completeAuthenticatedSignIn(matchedEmp, null);
} else if (!hasCompletedInitialCloudSync && isCloudSyncInProgress) {
const msg = document.getElementById('pin-status-msg');
if (msg) {
msg.style.color = '#38BDF8';
msg.innerText = currentLang === 'es' ? 'Sincronizando PINs del equipo…' : 'Syncing staff PINs from Google Sheet…';
}
window._pendingPinAttemptAfterSync = attemptPin;
} else {
const msg = document.getElementById('pin-status-msg');
if (msg) {
msg.style.color = 'var(--brand-red)';
msg.innerText = currentLang === 'es' ? 'PIN no reconocido. Intenta de nuevo.' : 'PIN not recognized. Try again.';
}
setTimeout(() => {
enteredPinBuffer = '';
updatePinDotsUI();
}, 450);
}
}
}
function backspacePinDigit() {
if (enteredPinBuffer.length === 0) return;
enteredPinBuffer = enteredPinBuffer.slice(0, -1);
updatePinDotsUI();
}
function clearPinBuffer() {
enteredPinBuffer = '';
updatePinDotsUI();
}
function updatePinDotsUI() {
for (let i = 0; i < 4; i++) {
const dot = document.getElementById('pindot-' + i);
if (dot) {
if (i < enteredPinBuffer.length) dot.classList.add('filled');
else dot.classList.remove('filled');
}
}
}
function toggleMenu() {
const menu = document.getElementById('sideMenu');
if (menu) menu.classList.toggle('open');
}
function closeMenuDrawer() {
const menu = document.getElementById('sideMenu');
if (menu) menu.classList.remove('open');
}
function switchView(viewName) {
if (typeof isTempStockCountUser === 'function' && isTempStockCountUser()) {
  viewName = 'store-stock-count';
} else if (isUserAuthenticated && currentLoggedInUser && !isAdminUser(currentLoggedInUser)) {
  const _roleNow = getUserRoleType(currentLoggedInUser);
  const _adminOnlyViews = ['audit-vault', 'margin-intel', 'store-analytics', 'checklist-history', 'store-stock-count'];
  const _kitchenOnlyViews = ['stock-trends', 'catering', 'recipes', 'order', 'count'];
  const _cashierOnlyViews = ['foh-veggies', 'foh-single', 'cashout', 'expiration'];
  if (_adminOnlyViews.includes(viewName)) {
    viewName = 'home';
  } else if (_roleNow === 'cashier' && _kitchenOnlyViews.includes(viewName)) {
    viewName = 'home';
  } else if (_roleNow === 'kitchen' && _cashierOnlyViews.includes(viewName)) {
    viewName = 'home';
  }
}
if (viewName !== 'home' && typeof stopInlineGroceryCamera === 'function') stopInlineGroceryCamera();
if (viewName !== 'margin-intel' && typeof stopPriceHistoryBarcodeScan === 'function') stopPriceHistoryBarcodeScan();
if (viewName !== 'store-stock-count' && typeof stopStoreStockCameraScanner === 'function') stopStoreStockCameraScanner();
document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
document.querySelectorAll('.menu-item').forEach(n => n.classList.remove('active'));
const targetView = document.getElementById('view-' + viewName);
if (targetView) targetView.classList.add('active');
const navEl = document.getElementById('nav-' + viewName);
if (navEl) navEl.classList.add('active');
document.querySelectorAll('.rail-nav-btn').forEach(b => b.classList.remove('active'));
const railEl = document.getElementById('rail-' + viewName);
if (railEl) railEl.classList.add('active');
document.querySelectorAll('.menu-quick-pill-btn').forEach(b => b.classList.remove('active'));
const quickTopEl = document.getElementById('nav-' + viewName);
if (quickTopEl && quickTopEl.classList.contains('menu-quick-pill-btn')) quickTopEl.classList.add('active');
const isHomeView = viewName === 'home';
const isSetView = viewName === 'settings';
const hHomeBtn = document.getElementById('header-home-btn');
const sHomeBtn = document.getElementById('studio-home-btn');
const hSetBtn = document.getElementById('header-settings-btn');
const sSetBtn = document.getElementById('studio-settings-btn');
if (hHomeBtn) hHomeBtn.classList.toggle('is-home', isHomeView);
if (sHomeBtn) sHomeBtn.classList.toggle('is-home', isHomeView);
if (hSetBtn) {
hSetBtn.classList.toggle('is-home', isSetView);
hSetBtn.style.color = isSetView ? 'var(--brand-teal)' : 'var(--text-secondary)';
hSetBtn.style.borderColor = isSetView ? 'var(--brand-teal)' : 'var(--card-border)';
}
if (sSetBtn) {
sSetBtn.classList.toggle('is-home', isSetView);
sSetBtn.style.color = isSetView ? 'var(--brand-teal)' : 'var(--text-secondary)';
sSetBtn.style.borderColor = isSetView ? 'var(--brand-teal)' : 'var(--card-border)';
}
const viewTitleMap = {
'home': { crumb: 'Sombreros Operations', titleEn: 'Kitchen & Store Dashboard', titleEs: 'Panel de Cocina y Tienda' },
'count': { crumb: 'Dashboard', titleEn: 'Daily Inventory Count', titleEs: 'Conteo Diario de Producción' },
'order': { crumb: 'Daily Count', titleEn: 'Weekly & Daily Supplies Order', titleEs: 'Pedido de Suministros y Cocina' },
'review': { crumb: 'Supplies Order', titleEn: 'Consolidated Order Review', titleEs: 'Revisión Final del Pedido' },
'foh-veggies': { crumb: 'Cashier Hub', titleEn: 'Cashier Veggie & Fridge Order', titleEs: 'Pedido de Verduras (Cajero)' },
'foh-single': { crumb: 'Supplies', titleEn: 'FOH Store Supplies', titleEs: 'Insumos de Tienda (FOH)' },
'cashout': { crumb: 'Cashier Hub', titleEn: 'End-of-Day Cash-Out & Reconciliation', titleEs: 'Corte de Caja y Conciliación' },
'expiration': { crumb: 'Cashier Hub', titleEn: 'Expiration Control (Caducidades)', titleEs: 'Control de Caducidades' },
'boh-single': { crumb: 'Supplies', titleEn: 'BOH Kitchen Supplies', titleEs: 'Insumos de Cocina (BOH)' },
'waste-log': { crumb: 'Inventory', titleEn: 'Waste & Spoilage Log', titleEs: 'Registro de Merma y Desperdicio' },
'recipes': { crumb: 'Kitchen Hub', titleEn: 'House Recipes & Prep Specs', titleEs: 'Recetas de Cocina' },
'single-use-review': { crumb: 'Stock Count', titleEn: 'Restock Order Review', titleEs: 'Revisión de Reabastecimiento' },
'training': { crumb: 'Operations', titleEn: 'Shift Checklists', titleEs: 'Checklists de Turno' },
'video-guides': { crumb: 'Training', titleEn: 'Video Training Guides', titleEs: 'Videos de Capacitación' },
'sop-guides': { crumb: 'Training', titleEn: 'Training Guides & SOP Manuals', titleEs: 'Guías de Capacitación y SOPs' },
'business-insights': { crumb: 'Finance & Reports', titleEn: 'Business Insights & Graphs', titleEs: 'Resumen y Gráficas' },
'feedback': { crumb: 'Team Hub', titleEn: 'Team Feedback & Bottlenecks', titleEs: 'Buzón de Mejoras y Votos' },
'schedule': { crumb: 'Team Hub', titleEn: 'Staff Shift Schedule', titleEs: 'Horario del Personal' },
'checklist-history': { crumb: 'Operations', titleEn: 'Checklist History & Audit', titleEs: 'Historial y Auditoría de Checklists' },
'stock-trends': { crumb: 'Kitchen Analytics', titleEn: 'Kitchen Stock Trends & Prep History', titleEs: 'Tendencias e Historial de Cocina' },
'catering': { crumb: 'Operations', titleEn: 'Catering & Client Quotes', titleEs: 'Catering y Cotizaciones' },
'history': { crumb: 'Purchasing & Stock', titleEn: 'Orders & Receiving Hub', titleEs: 'Pedidos y Recepción' },
'store-stock-count': { crumb: 'Admin Hub', titleEn: 'Full-Store Stock Count', titleEs: 'Conteo General de Tienda' },
'store-analytics': { crumb: 'Admin Hub', titleEn: 'Store Sales & Analytics', titleEs: 'Ventas y Analíticas' },
'margin-intel': { crumb: 'Admin Hub', titleEn: 'Pricing & Margin Intelligence', titleEs: 'Precios y Márgenes' },
'audit-vault': { crumb: 'Database Vault', titleEn: 'Permanent Input Log & Backups', titleEs: 'Registro Permanente y Respaldos' },
'settings': { crumb: 'Operations', titleEn: 'App & Roster Settings', titleEs: 'Configuración de la App' },
'splash': { crumb: 'Operations', titleEn: 'Order Submitted', titleEs: 'Pedido Enviado' }
};
const meta = viewTitleMap[viewName] || { crumb: 'Sombreros', titleEn: 'Operations Hub', titleEs: 'Panel Operativo' };
const crumbEl = document.getElementById('studio-breadcrumb-label');
const headingEl = document.getElementById('studio-main-heading');
if (crumbEl) crumbEl.innerText = meta.crumb;
if (headingEl) headingEl.innerText = currentLang === 'es' ? meta.titleEs : meta.titleEn;
if (viewName !== 'home' && typeof mountCashOutFormIn === 'function') {
mountCashOutFormIn('view');
}
if (viewName === 'home') {
renderHomeDashboard();
} else if (viewName === 'training') {
applySmartChecklistCategoryForUser(currentLoggedInUser);
renderTrainingGuides();
} else if (viewName === 'video-guides') {
renderVideoGuidesView();
} else if (viewName === 'sop-guides') {
if (typeof renderSopGuidesPage === 'function') renderSopGuidesPage();
} else if (viewName === 'business-insights') {
if (typeof renderBusinessInsightsPage === 'function') renderBusinessInsightsPage();
} else if (viewName === 'feedback') {
renderFeedbackView();
} else if (viewName === 'checklist-history') {
renderChecklistHistoryView();
} else if (viewName === 'stock-trends') {
renderStockTrendsView();
} else if (viewName === 'catering') {
renderCateringStaffWorkspace();
} else if (viewName === 'history') {
renderHistoryView();
} else if (viewName === 'schedule') {
renderScheduleDisplay();
} else if (viewName === 'recipes') {
renderRecipesView();
} else if (viewName === 'cashout') {
renderCashOutView();
} else if (viewName === 'expiration') {
renderExpirationView();
} else if (viewName === 'audit-vault') {
renderAuditVaultView();
} else if (viewName === 'store-stock-count') {
if (typeof refreshStoreStockCountUi === 'function') refreshStoreStockCountUi();
if (typeof applyTempStockScopeUI === 'function') applyTempStockScopeUI();
} else if (viewName === 'store-analytics') {
if (typeof renderStoreAnalyticsView === 'function') renderStoreAnalyticsView();
} else if (viewName === 'margin-intel') {
if (typeof renderMarginIntelView === 'function') renderMarginIntelView();
} else if (viewName === 'settings') {
renderSettingsView();
} else if (viewName === 'foh-veggies') {
renderDepartmentOrderView(viewName);
} else if (viewName === 'foh-single' || viewName === 'boh-single') {
renderSingleUseAuditList(viewName);
renderDepartmentOrderView(viewName);
setSingleUseMode(viewName, singleUsePageMode[viewName] || 'order', true);
} else if (viewName === 'waste-log') {
if (typeof renderWasteLogView === 'function') renderWasteLogView();
}
return viewName;
}
function showModal({ title, text, type, listItems, showCancel = true, confirmLabel = 'Confirm', wide = false, fullscreen = false, onConfirm }) {
const modal = document.getElementById('custom-modal');
modal.style.display = 'flex';
document.getElementById('modal-title').innerText = title || '';
const textEl = document.getElementById('modal-text');
if (textEl) {
textEl.innerText = text || '';
textEl.style.display = text ? 'block' : 'none';
}
const inputEl = document.getElementById('modal-input');
const videoInputsEl = document.getElementById('modal-video-inputs');
const timerangeEl = document.getElementById('modal-timerange');
const editorEl = document.getElementById('modal-editor-container');
const listEl = document.getElementById('modal-list');
const cancelBtn = document.getElementById('modal-cancel');
const confirmBtn = document.getElementById('modal-confirm');
inputEl.style.display = 'none';
videoInputsEl.style.display = 'none';
timerangeEl.style.display = 'none';
const modalCard = document.getElementById('custom-modal-card');
if (modalCard) {
if (fullscreen) {
modalCard.style.width = '96vw';
modalCard.style.maxWidth = '1120px';
modalCard.style.height = '92vh';
modalCard.style.maxHeight = '92vh';
modalCard.style.display = 'flex';
modalCard.style.flexDirection = 'column';
modalCard.style.overflowY = 'hidden';
modalCard.style.padding = '18px 22px';
} else {
modalCard.style.width = '100%';
modalCard.style.maxWidth = wide ? '620px' : '440px';
modalCard.style.height = '';
modalCard.style.maxHeight = '94vh';
modalCard.style.display = '';
modalCard.style.flexDirection = '';
modalCard.style.overflowY = 'auto';
modalCard.style.padding = wide ? '18px 20px' : '20px 22px';
}
}
if (editorEl) {
if (fullscreen) {
editorEl.style.flex = '1';
editorEl.style.minHeight = '0';
editorEl.style.display = 'flex';
editorEl.style.flexDirection = 'column';
editorEl.style.maxHeight = 'none';
editorEl.style.overflowY = 'hidden';
editorEl.style.marginBottom = '12px';
} else {
editorEl.style.flex = '';
editorEl.style.minHeight = '';
editorEl.style.flexDirection = '';
editorEl.style.maxHeight = wide ? 'none' : '300px';
editorEl.style.overflowY = wide ? 'visible' : 'auto';
editorEl.style.marginBottom = wide ? '12px' : '16px';
}
}
if (type !== 'custom-editor') editorEl.style.display = 'none';
listEl.style.display = 'none';
inputEl.value = '';
listEl.innerHTML = '';
cancelBtn.style.display = showCancel ? 'block' : 'none';
confirmBtn.innerText = confirmLabel;
if (type === 'input' || type === 'password') {
inputEl.type = type === 'password' ? 'password' : 'text';
inputEl.style.display = 'block';
setTimeout(() => inputEl.focus(), 80);
} else if (type === 'video-inputs') {
videoInputsEl.style.display = 'flex';
} else if (type === 'time-range') {
timerangeEl.style.display = 'flex';
} else if (type === 'custom-editor') {
editorEl.style.display = fullscreen ? 'flex' : 'block';
} else if (type === 'list') {
listEl.style.display = 'block';
(listItems || []).forEach((item, idx) => {
listEl.innerHTML += `<div style="display:flex; justify-content:space-between; align-items:center; padding: 10px 8px; border-bottom: 1px solid var(--separator-color); font-size: 14px;">
<span>${item}</span>
<button onclick="window.removeListItem(${idx})" style="color:var(--brand-red); background:rgba(255, 90, 95, 0.15); border:none; border-radius:6px; padding: 4px 8px; cursor:pointer;">Remove</button>
</div>`;
});
}
cancelBtn.onclick = () => {
modal.style.display = 'none';
};
confirmBtn.onclick = () => {
if (type === 'input' || type === 'password') {
const val = inputEl.value;
modal.style.display = 'none';
if (onConfirm) onConfirm(val);
} else if (type === 'video-inputs') {
const data = {
title: document.getElementById('modal-vid-title').value,
category: document.getElementById('modal-vid-cat').value,
yt: document.getElementById('modal-vid-yt').value,
steps: document.getElementById('modal-vid-checklist').value
};
modal.style.display = 'none';
if (onConfirm) onConfirm(data);
} else {
modal.style.display = 'none';
if (onConfirm) onConfirm();
}
};
}
function showInfo(msg) {
showModal({ title: 'Sombreros Notice', text: msg, type: 'info', showCancel: false, confirmLabel: 'OK' });
}
function isValidAdminPin(pinVal) {
const cleanPin = String(pinVal || '').trim();
if (!cleanPin) return false;
return Object.keys(employeePins || {}).some(emp => isAdminUser(emp) && String(employeePins[emp] || '').trim() === cleanPin);
}
function requireManagerPIN(onSuccess) {
if (isAdminUser(currentLoggedInUser)) {
onSuccess();
return;
}
showModal({
title: currentLang === 'es' ? 'Autorización de Administrador' : 'Admin PIN Authorization',
text: currentLang === 'es'
? 'Ingresa un PIN de Administrador:'
: 'Enter an Admin 4-digit PIN:',
type: 'password',
onConfirm: (pin) => {
const cleanPin = String(pin || '').trim();
if (typeof isRunningInsideGoogleAppsScript === 'function' && isRunningInsideGoogleAppsScript()) {
if (isValidAdminPin(cleanPin)) onSuccess();
else showInfo(currentLang === 'es' ? 'PIN de Administrador incorrecto.' : 'Incorrect Admin PIN.');
return;
}
verifyPinAgainstServer(cleanPin, { requireAdmin: true, dryRun: true }).then(res => {
if (res && res.ok) {
onSuccess();
} else {
showInfo((res && res.error) ? res.error : (currentLang === 'es' ? 'PIN de Administrador incorrecto.' : 'Incorrect Admin PIN.'));
}
});
}
});
}
let currentChartSortedProteins = [];
let currentChartSortedLiters = [];
let currentChartSortedTamales = [];
function getSortedProteinsByCategory() {
const groupOrder = ['protein', 'beans', 'rice', 'tamales'];
let result = [];
groupOrder.forEach(grp => {
const itemsInGroup = proteins.filter(p => (p.group || 'protein') === grp);
itemsInGroup.sort((a, b) => {
const valA = countState[a.id] !== null && countState[a.id] !== undefined ? countState[a.id] : -1;
const valB = countState[b.id] !== null && countState[b.id] !== undefined ? countState[b.id] : -1;
if (valA !== valB) return valA - valB;
return a.thresholdAmber - b.thresholdAmber;
});
result = result.concat(itemsInGroup);
});
return result;
}
function createParTargetPlugin(itemsGetter, includeCategoryDividers) {
return {
id: includeCategoryDividers ? 'parTargetLitersPlugin' : 'parTargetTamalesPlugin',
afterDatasetsDraw(chart) {
const { ctx, chartArea, scales } = chart;
const meta = chart.getDatasetMeta(0);
if (!meta || !meta.data || !scales || !scales.x) return;
const itemsList = itemsGetter();
const isLight = document.body.classList.contains('light-theme') || (document.body.classList.contains('studio-shell') && !document.body.classList.contains('dark-studio'));
const xAxis = scales.x;
ctx.save();
meta.data.forEach((bar, index) => {
const p = itemsList[index];
if (!p) return;
const parVal = p.thresholdAmber;
const parX = xAxis.getPixelForValue(parVal);
const barH = bar.height || 13;
const topY = bar.y - barH / 2;
const currentVal = countState[p.id] !== null && countState[p.id] !== undefined ? countState[p.id] : 0;
const isBelowOrAtPar = currentVal <= parVal;
ctx.beginPath();
ctx.setLineDash([]);
ctx.lineWidth = 2.5;
ctx.strokeStyle = isBelowOrAtPar
? (isLight ? '#D97706' : '#FBBF24')
: (isLight ? '#475569' : '#94A3B8');
ctx.moveTo(parX, topY - 3.5);
ctx.lineTo(parX, topY + barH + 3.5);
ctx.stroke();
});
ctx.restore();
if (!includeCategoryDividers) return;
const dividerPairs = [
{ afterIdx: 6, labelEn: 'BEANS', labelEs: 'FRIJOLES' },
{ afterIdx: 8, labelEn: 'RICE', labelEs: 'ARROZ' }
];
ctx.save();
dividerPairs.forEach(div => {
const barAbove = meta.data[div.afterIdx];
const barBelow = meta.data[div.afterIdx + 1];
if (!barAbove || !barBelow) return;
const midY = (barAbove.y + barBelow.y) / 2;
ctx.beginPath();
ctx.setLineDash([]);
ctx.lineWidth = 1;
ctx.strokeStyle = isLight ? 'rgba(148, 163, 184, 0.35)' : 'rgba(255, 255, 255, 0.10)';
ctx.moveTo(0, midY);
ctx.lineTo(chart.width, midY);
ctx.stroke();
const tagText = currentLang === 'es' ? div.labelEs : div.labelEn;
ctx.font = '700 9px Inter, -apple-system, sans-serif';
const textW = ctx.measureText(tagText).width;
const padX = 6;
const pillW = textW + padX * 2;
const pillH = 13;
const pillX = chartArea.right - pillW - 4;
const pillY = midY - pillH / 2;
ctx.fillStyle = isLight ? '#F8FAFC' : '#1B2230';
ctx.fillRect(pillX, pillY, pillW, pillH);
ctx.strokeStyle = isLight ? '#CBD5E1' : 'rgba(255, 255, 255, 0.14)';
ctx.lineWidth = 1;
ctx.strokeRect(pillX, pillY, pillW, pillH);
ctx.fillStyle = isLight ? '#475569' : 'rgba(255, 255, 255, 0.65)';
ctx.textAlign = 'left';
ctx.textBaseline = 'middle';
ctx.fillText(tagText, pillX + padX, midY);
});
ctx.restore();
}
};
}
function getBarColorsForItems(itemsArray, isLight, isSleek) {
return itemsArray.map(p => {
let val = countState[p.id];
if (val === null || val === undefined) return isLight ? 'rgba(148, 163, 184, 0.45)' : 'rgba(148, 163, 184, 0.35)';
if (isSleek) {
if (val <= p.thresholdRed) return isLight ? 'rgba(205, 72, 72, 0.78)' : 'rgba(218, 98, 98, 0.68)';
if (val <= p.thresholdAmber) return isLight ? 'rgba(204, 132, 42, 0.78)' : 'rgba(218, 158, 72, 0.68)';
return isLight ? 'rgba(54, 148, 112, 0.76)' : 'rgba(72, 168, 128, 0.66)';
}
if (val <= p.thresholdRed) return isLight ? '#DC2626' : 'rgba(229, 98, 98, 0.78)';
if (val <= p.thresholdAmber) return isLight ? '#D97706' : 'rgba(235, 168, 62, 0.78)';
return isLight ? '#059669' : 'rgba(62, 196, 138, 0.76)';
});
}
function renderInventoryChart() {
const ctxLiters = document.getElementById('inventoryChart');
if (!ctxLiters || typeof Chart === 'undefined') return;
const isLight = document.body.classList.contains('light-theme') || (document.body.classList.contains('studio-shell') && !document.body.classList.contains('dark-studio'));
const isSleek = document.body.classList.contains('studio-shell');
const subLitersEl = document.getElementById('chart-sub-liters');
const subTamalesEl = document.getElementById('chart-sub-tamales');
if (subLitersEl) {
subLitersEl.innerText = currentLang === 'es'
? 'Proteínas, Frijoles y Arroz (0 – 10 L) · Toca una barra para ver historial'
: 'Cooked Proteins, Beans & Rice (0 – 10 L) · Tap any bar for item history';
}
if (subTamalesEl) {
subTamalesEl.innerText = currentLang === 'es'
? 'Tamales Rojos y Verdes (0 – 20 pzs)'
: 'Steamed Tamales (0 – 20 pcs)';
}
currentChartSortedProteins = getSortedProteinsByCategory();
currentChartSortedLiters = currentChartSortedProteins.filter(p => (p.group || 'protein') !== 'tamales');
currentChartSortedTamales = currentChartSortedProteins.filter(p => (p.group || 'protein') === 'tamales');
const literLabels = currentChartSortedLiters.map(p => tItem(p.name));
const literVals = currentChartSortedLiters.map(p => countState[p.id] !== null && countState[p.id] !== undefined ? countState[p.id] : 0);
const literColors = getBarColorsForItems(currentChartSortedLiters, isLight, isSleek);
if (inventoryChartInstance) {
inventoryChartInstance.destroy();
}
inventoryChartInstance = new Chart(ctxLiters, {
type: 'bar',
data: {
labels: literLabels,
datasets: [
{
label: currentLang === 'es' ? 'Nivel Actual en Litros (Línea Vertical = Meta Par)' : 'Current Level in Liters (Vertical Line = Par Target)',
data: literVals,
backgroundColor: literColors,
borderWidth: 0,
borderRadius: 5,
barThickness: 13
},
{
label: currentLang === 'es' ? 'Cocinando Ahora (+L)' : 'Cooking Now (+L)',
data: currentChartSortedLiters.map(p => {
const ck = typeof getActiveCookingForProtein === 'function' ? getActiveCookingForProtein(p.id) : null;
if (!ck) return 0;
const cur = countState[p.id] !== null && countState[p.id] !== undefined ? Number(countState[p.id]) : 0;
return Math.max(0, Math.min(10 - cur, Number(ck.qty || 0)));
}),
backgroundColor: isLight ? 'rgba(14, 165, 233, 0.36)' : 'rgba(56, 189, 248, 0.34)',
borderColor: isLight ? '#0284C7' : '#38BDF8',
borderWidth: 1.5,
borderRadius: 5,
barThickness: 13
}
]
},
plugins: [createParTargetPlugin(() => currentChartSortedLiters, true)],
options: {
responsive: true,
maintainAspectRatio: false,
indexAxis: 'y',
onHover: function(evt, elements, chart) {
if (!chart || !chart.canvas) return;
const yIdx = (elements && elements.length > 0) ? elements[0].index : (chart.scales && chart.scales.y ? chart.scales.y.getValueForPixel(evt.y) : -1);
chart.canvas.style.cursor = (yIdx >= 0 && yIdx < currentChartSortedLiters.length) ? 'pointer' : 'default';
},
onClick: function(evt, elements, chart) {
let idx = (elements && elements.length > 0) ? elements[0].index : -1;
if (idx < 0 && chart && chart.scales && chart.scales.y) {
const guess = chart.scales.y.getValueForPixel(evt.y);
if (typeof guess === 'number' && guess >= 0 && guess < currentChartSortedLiters.length) idx = guess;
}
if (idx >= 0 && currentChartSortedLiters[idx]) {
openItemHistoryModal(currentChartSortedLiters[idx].id);
}
},
layout: {
padding: { top: 4, bottom: 4, left: 4, right: 8 }
},
plugins: {
legend: {
labels: {
color: isLight ? '#475569' : 'rgba(255, 255, 255, 0.65)',
font: { size: 10.5, family: 'Inter, -apple-system, sans-serif' }
}
},
tooltip: {
callbacks: {
label: function(context) {
const p = currentChartSortedLiters[context.dataIndex];
if (!p) return '';
const trueVal = countState[p.id] !== null && countState[p.id] !== undefined ? countState[p.id] : 0;
const ck = typeof getActiveCookingForProtein === 'function' ? getActiveCookingForProtein(p.id) : null;
if (context.datasetIndex === 1) {
return ck ? ` Cooking: +${ck.qty} L (${ck.staff || 'Chef'})` : '';
}
return ` ${trueVal} L (Par: ${p.thresholdAmber} L)` + (ck ? ` · Cooking +${ck.qty} L` : '');
}
}
}
},
scales: {
x: {
stacked: true,
position: 'bottom',
beginAtZero: true,
min: 0,
max: 10,
grid: { color: isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.06)' },
ticks: {
color: isLight ? '#475569' : 'rgba(255, 255, 255, 0.78)',
stepSize: 1,
autoSkip: false,
maxRotation: 0,
minRotation: 0,
font: { size: 10, weight: '700', family: 'Inter, -apple-system, sans-serif' },
callback: function(value) {
return value === 10 ? '10L' : value;
}
}
},
y: {
stacked: true,
grid: { display: false },
ticks: {
autoSkip: false,
color: isLight ? '#1E293B' : 'rgba(255, 255, 255, 0.88)',
font: { size: 11.5, weight: '600', family: 'Inter, -apple-system, sans-serif' }
}
}
}
}
});
const ctxTamales = document.getElementById('tamalesChart');
if (ctxTamales) {
const tamaleLabels = currentChartSortedTamales.map(p => tItem(p.name));
const tamaleVals = currentChartSortedTamales.map(p => countState[p.id] !== null && countState[p.id] !== undefined ? countState[p.id] : 0);
const tamaleColors = getBarColorsForItems(currentChartSortedTamales, isLight, isSleek);
if (tamalesChartInstance) {
tamalesChartInstance.destroy();
}
tamalesChartInstance = new Chart(ctxTamales, {
type: 'bar',
data: {
labels: tamaleLabels,
datasets: [
{
label: currentLang === 'es' ? 'Tamales (Piezas)' : 'Tamales (Pieces)',
data: tamaleVals,
backgroundColor: tamaleColors,
borderWidth: 0,
borderRadius: 5,
barThickness: 14
},
{
label: currentLang === 'es' ? 'Cocinando Ahora' : 'Cooking Now',
data: currentChartSortedTamales.map(p => {
const ck = typeof getActiveCookingForProtein === 'function' ? getActiveCookingForProtein(p.id) : null;
if (!ck) return 0;
const cur = countState[p.id] !== null && countState[p.id] !== undefined ? Number(countState[p.id]) : 0;
return Math.max(0, Math.min(20 - cur, Number(ck.qty || 0)));
}),
backgroundColor: isLight ? 'rgba(14, 165, 233, 0.36)' : 'rgba(56, 189, 248, 0.34)',
borderColor: isLight ? '#0284C7' : '#38BDF8',
borderWidth: 1.5,
borderRadius: 5,
barThickness: 14
}
]
},
plugins: [createParTargetPlugin(() => currentChartSortedTamales, false)],
options: {
responsive: true,
maintainAspectRatio: false,
indexAxis: 'y',
onHover: function(evt, elements, chart) {
if (!chart || !chart.canvas) return;
const yIdx = (elements && elements.length > 0) ? elements[0].index : (chart.scales && chart.scales.y ? chart.scales.y.getValueForPixel(evt.y) : -1);
chart.canvas.style.cursor = (yIdx >= 0 && yIdx < currentChartSortedTamales.length) ? 'pointer' : 'default';
},
onClick: function(evt, elements, chart) {
let idx = (elements && elements.length > 0) ? elements[0].index : -1;
if (idx < 0 && chart && chart.scales && chart.scales.y) {
const guess = chart.scales.y.getValueForPixel(evt.y);
if (typeof guess === 'number' && guess >= 0 && guess < currentChartSortedTamales.length) idx = guess;
}
if (idx >= 0 && currentChartSortedTamales[idx]) {
openItemHistoryModal(currentChartSortedTamales[idx].id);
}
},
layout: {
padding: { top: 4, bottom: 4, left: 4, right: 8 }
},
plugins: {
legend: { display: false },
tooltip: {
callbacks: {
label: function(context) {
const p = currentChartSortedTamales[context.dataIndex];
if (!p) return '';
const trueVal = countState[p.id] !== null && countState[p.id] !== undefined ? countState[p.id] : 0;
const unitLbl = p.unitLabel || 'pcs';
const ck = typeof getActiveCookingForProtein === 'function' ? getActiveCookingForProtein(p.id) : null;
if (context.datasetIndex === 1) {
return ck ? ` Cooking: +${ck.qty} ${unitLbl} (${ck.staff || 'Chef'})` : '';
}
return ` ${trueVal} ${unitLbl} (Par: ${p.thresholdAmber} ${unitLbl})` + (ck ? ` · Cooking +${ck.qty} ${unitLbl}` : '');
}
}
}
},
scales: {
x: {
stacked: true,
position: 'bottom',
beginAtZero: true,
min: 0,
max: 20,
grid: { color: isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.06)' },
ticks: {
color: isLight ? '#475569' : 'rgba(255, 255, 255, 0.78)',
stepSize: 1,
autoSkip: false,
maxRotation: 0,
minRotation: 0,
padding: 3,
font: { size: 9, weight: '700', family: 'Inter, -apple-system, sans-serif' },
callback: function(value) {
return value;
}
}
},
y: {
stacked: true,
grid: { display: false },
ticks: {
autoSkip: false,
color: isLight ? '#1E293B' : 'rgba(255, 255, 255, 0.88)',
font: { size: 11.5, weight: '600', family: 'Inter, -apple-system, sans-serif' }
}
}
}
}
});
}
}
function getProteinPrepAgeInfo_(proteinId) {
const todayK = getLocalDateKey();
const parseDaysAgo = (dateKey, ts) => {
if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
const p1 = dateKey.split('-').map(Number);
const p2 = todayK.split('-').map(Number);
const d1 = new Date(p1[0], p1[1] - 1, p1[2], 12, 0, 0);
const d2 = new Date(p2[0], p2[1] - 1, p2[2], 12, 0, 0);
return Math.max(0, Math.round((d2 - d1) / 86400000));
}
if (ts) return Math.max(0, Math.floor((Date.now() - Number(ts)) / 86400000));
return null;
};
const fmtLabel = (dateKey, fallbackLbl) => {
if (dateKey === todayK) return currentLang === 'es' ? 'Hoy' : 'Today';
if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
const parts = dateKey.split('-').map(Number);
const d = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
if (!isNaN(d.getTime())) return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
return fallbackLbl || dateKey || '';
};
const pMeta = (typeof proteinPrepMeta === 'object' && proteinPrepMeta) ? proteinPrepMeta[proteinId] : null;
if (pMeta && (pMeta.dateKey || pMeta.ts)) {
const days = parseDaysAgo(pMeta.dateKey, pMeta.ts);
return { dateKey: pMeta.dateKey || '', label: fmtLabel(pMeta.dateKey, pMeta.dateLabel), ageDays: days };
}
// Fallback: scan kitchenStockHistory for the most recent increase (batch prep)
const snaps = Array.isArray(kitchenStockHistory)
? [...kitchenStockHistory].filter(s => s && s.levels && s.levels[proteinId] !== undefined).sort((a, b) => Number(a.ts || 0) - Number(b.ts || 0))
: [];
let lastPrepSnap = null;
for (let i = 0; i < snaps.length; i++) {
const curV = Number(snaps[i].levels[proteinId]);
if (i === 0) {
if (curV > 0) lastPrepSnap = snaps[i];
} else {
const prevV = Number(snaps[i - 1].levels[proteinId]);
if (curV > prevV) lastPrepSnap = snaps[i];
}
}
if (lastPrepSnap) {
const days = parseDaysAgo(lastPrepSnap.dateKey, lastPrepSnap.ts);
return { dateKey: lastPrepSnap.dateKey || '', label: fmtLabel(lastPrepSnap.dateKey, ''), ageDays: days };
}
return null;
}

function buildKitchenLevelCardsGridHTML_() {
const groupHeaders = {
protein: currentLang === 'es' ? 'Proteínas Principales (7)' : 'Main Proteins (7)',
beans: currentLang === 'es' ? 'Frijoles (2)' : 'Beans (2)',
rice: currentLang === 'es' ? 'Arroz (1)' : 'Rice (1)',
tamales: currentLang === 'es' ? 'Tamales (2 — Máx 20 pzs c/u)' : 'Tamales (2 — Up to 20 pcs each)'
};
const sortedForGrid = getSortedProteinsByCategory();
let lastGroup = null;
let out = '';
sortedForGrid.forEach(p => {
const grp = p.group || 'protein';
const unitLbl = p.unitLabel || 'L';
if (grp !== lastGroup) {
lastGroup = grp;
out += `
<div style="grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; margin-top: ${grp === 'protein' ? '2px' : '8px'}; padding-top: ${grp === 'protein' ? '0' : '8px'}; border-top: ${grp === 'protein' ? 'none' : '1px solid var(--card-border)'};">
<span style="font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: var(--brand-teal);">${groupHeaders[grp]}</span>
</div>
`;
}
let val = countState[p.id];
let badgeClass = 'level-none';
let valText = currentLang === 'es' ? 'Sin contar' : 'Not Counted';
if (val !== null && val !== undefined) {
valText = val + ' ' + unitLbl;
if (val <= p.thresholdRed) badgeClass = 'level-red';
else if (val <= p.thresholdAmber) badgeClass = 'level-amber';
else badgeClass = 'level-green';
}
let prepSubHtml = '';
const prepInfo = getProteinPrepAgeInfo_(p.id);
if (prepInfo && prepInfo.label) {
const d = prepInfo.ageDays;
const isOld = d !== null && d >= 5;
const isAging = d !== null && d >= 3 && d < 5;
const prepCol = isOld ? 'var(--red-zone)' : (isAging ? 'var(--amber-zone)' : 'var(--green-zone)');
const ageSuffix = (d !== null && d >= 2) ? ` (${d}d)` : '';
const prefix = isOld ? '⚠ ' : '↑ ';
const prepWord = currentLang === 'es' ? 'Prep.' : 'Prepped';
prepSubHtml = `<div style="font-size:9.5px; font-weight:${isOld ? '800' : '700'}; color:${prepCol}; margin-top:2px; line-height:1.15;">${prefix}${prepWord} ${prepInfo.label}${ageSuffix}</div>`;
}
const ckActive = (typeof getActiveCookingForProtein === 'function') ? getActiveCookingForProtein(p.id) : null;
const cookSubHtml = ckActive
? `<div style="font-size:9.5px; font-weight:800; color:#38BDF8; margin-top:2px; line-height:1.1;">● ${currentLang === 'es' ? 'Cocinando' : 'Cooking'} +${ckActive.qty} ${ckActive.unit || unitLbl}</div>`
: '';
out += `
<div class="level-badge ${badgeClass}" onclick="openItemHistoryModal('${p.id}')" style="cursor:pointer;" title="Tap to view ${tItem(p.name)} stock history &amp; prep chart">
<div style="min-width:0;">
<div>${tItem(p.name)}</div>
${cookSubHtml || prepSubHtml}
</div>
<span style="white-space:nowrap; flex-shrink:0;">${valText}</span>
</div>
`;
});
return out;
}

function renderHomeDashboard() {
if (typeof pruneExpiredCookingInProgress === 'function') pruneExpiredCookingInProgress();
if (typeof renderHomeCookingStrip === 'function') renderHomeCookingStrip();
const tsEl = document.getElementById('home-levels-timestamp');
if (tsEl) tsEl.innerText = lastLevelTimestamp;
const grid = document.getElementById('home-levels-grid');
if (grid) {
grid.innerHTML = buildKitchenLevelCardsGridHTML_();
}
const lowCount = proteins.filter(p => countState[p.id] !== null && countState[p.id] <= p.thresholdAmber).length;
const kpi2Val = document.getElementById('kpi-home-2-val');
const kpi3Val = document.getElementById('kpi-home-3-val');
const classicLowBtn = document.getElementById('classic-low-prep-btn-label');
if (kpi2Val) kpi2Val.innerText = currentLang === 'es' ? `${lowCount} Bajos` : `${lowCount} Low Items`;
const _activeCookCount = (typeof getActiveCookingList === 'function') ? getActiveCookingList().length : 0;
if (kpi3Val) kpi3Val.innerText = _activeCookCount > 0
  ? (currentLang === 'es' ? `${_activeCookCount} En Estufa` : `${_activeCookCount} Batch${_activeCookCount === 1 ? '' : 'es'}`)
  : (currentLang === 'es' ? 'Ninguno' : 'None Active');
if (classicLowBtn) classicLowBtn.innerText = currentLang === 'es' ? `Alertas de Bajo Prep (${lowCount} Ítems)` : `Low Prep Alerts (${lowCount} Items)`;
const adminShiftBar = document.getElementById('admin-today-shift-bar');
if (adminShiftBar) {
  const showShiftBar = isAdminUser(currentLoggedInUser) && (typeof currentAdminWorkspaceMode === 'undefined' || currentAdminWorkspaceMode === 'admin');
  if (showShiftBar) {
    const dayNamesArr = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const todayDayName = dayNamesArr[new Date().getDay()];
    const dObj = (currentSchedule || []).find(s => s.day === todayDayName);
    let timelineInner = '';
    let workingNamesList = [];
    if (dObj && typeof parseTimeToMins === 'function') {
      const amRange = dObj.am_time || '11:30 AM - 4:30 PM';
      const pmRange = dObj.pm_time || '4:30 PM - 8:30 PM';
      const amParts = amRange.split('-');
      const pmParts = pmRange.split('-');
      const shiftsList = [
        { name: dObj.am_cashier, timeStr: amRange, startMin: parseTimeToMins(amParts[0] || '11:30 AM'), endMin: parseTimeToMins(amParts[1] || '4:30 PM') },
        { name: dObj.pm_cashier, timeStr: pmRange, startMin: parseTimeToMins(pmParts[0] || '4:30 PM'), endMin: parseTimeToMins(pmParts[1] || '8:30 PM') }
      ];
      if (Array.isArray(dObj.extra_shifts)) {
        dObj.extra_shifts.forEach(es => {
          if (!es || !es.name) return;
          const parts = String(es.time || '').split('-');
          const sMin = parts.length > 0 ? parseTimeToMins(parts[0]) : 720;
          const eMin = parts.length > 1 ? parseTimeToMins(parts[1]) : 960;
          shiftsList.push({ name: es.name, timeStr: es.time, startMin: sMin, endMin: eMin });
        });
      }
      shiftsList.sort((a, b) => a.startMin - b.startMin);
      const lanesEndMins = [];
      shiftsList.forEach(s => {
        if (s.name && !workingNamesList.includes(s.name)) workingNamesList.push(s.name);
        let assignedLane = -1;
        for (let l = 0; l < lanesEndMins.length; l++) {
          if (s.startMin >= lanesEndMins[l]) {
            assignedLane = l;
            lanesEndMins[l] = s.endMin;
            break;
          }
        }
        if (assignedLane === -1) {
          assignedLane = lanesEndMins.length;
          lanesEndMins.push(s.endMin);
        }
        s.lane = assignedLane;
      });
      const timelineStart = 660;
      const timelineEnd = 1260;
      const totalSpan = timelineEnd - timelineStart;
      let blocksHtml = '';
      shiftsList.forEach(s => {
        if (!s.name) return;
        const leftPct = Math.max(0, Math.min(100, ((s.startMin - timelineStart) / totalSpan) * 100));
        const rightPct = Math.max(0, Math.min(100, ((s.endMin - timelineStart) / totalSpan) * 100));
        const widthPct = Math.max(12, rightPct - leftPct);
        const topOffset = (s.lane * 38) + 8;
        const empColor = getEmployeeColor(s.name);
        blocksHtml += `<div style="position: absolute; left: ${leftPct}%; width: ${widthPct}%; top: ${topOffset}px; background: ${hexToRgba(empColor, 0.22)}; border: 1.5px solid ${empColor}; border-radius: 8px; padding: 4px 8px; font-size: 11px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;">
          <strong style="color: var(--text-main);">${s.name}</strong>
          <span style="color: var(--text-muted); display: block; font-size: 9px;">${s.timeStr}</span>
        </div>`;
      });
      const laneCount = Math.max(1, lanesEndMins.length);
      const containerHeight = (laneCount * 38) + 14;
      timelineInner = `<div style="display: flex; justify-content: space-between; font-size: 9px; color: var(--text-muted); border-bottom: 1px solid var(--card-border); padding-bottom: 4px; margin-bottom: 8px;">
        <span>11:00 AM</span><span>1:00 PM</span><span>3:00 PM</span><span>5:00 PM</span><span>7:00 PM</span><span>9:00 PM</span>
      </div>
      <div style="position: relative; height: ${containerHeight}px; background: var(--bg-dark); border-radius: 8px; border: 1px solid var(--card-border); overflow: hidden;">
        ${blocksHtml || '<div style="padding:10px; font-size:12px; color:var(--text-muted);">No shifts assigned yet</div>'}
      </div>`;
    } else {
      timelineInner = '<div style="font-size:12px; color:var(--text-muted);">No shifts assigned yet</div>';
    }
    const staffSummaryTxt = workingNamesList.length ? (' · ' + workingNamesList.join(', ')) : '';
    adminShiftBar.style.display = 'block';
    adminShiftBar.innerHTML = `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
      <div style="font-size:12.5px; font-weight:800; color:var(--text-main);"><span style="color:var(--brand-teal);">📅 Today (${todayDayName})</span><span style="color:var(--text-secondary); font-weight:700;">${staffSummaryTxt}</span></div>
      <div style="display:flex; align-items:center; gap:6px;">
        <button type="button" onclick="switchView('schedule')" class="co-subtle-toggle-btn" style="padding:3px 8px; font-size:10.5px;">Schedule ➔</button>
      </div>
    </div><div style="margin-top:8px;">${timelineInner}</div>`;
  } else {
    adminShiftBar.style.display = 'none';
    adminShiftBar.innerHTML = '';
  }
}
if (typeof renderAdminAskGeminiHomeCard === 'function') renderAdminAskGeminiHomeCard();
if (typeof renderHomeUpcomingCateringStrip === 'function') renderHomeUpcomingCateringStrip();
renderChefPersonalChecklistCard();
renderCashierPersonalDashboard();
setTimeout(renderInventoryChart, 40);
}
function triggerBalloonCelebration(messageText, isBigExplosion = false) {
const overlay = document.createElement('div');
overlay.className = 'celebration-burst-overlay';
const displayMsg = messageText || (currentLang === 'es' ? '¡Buen trabajo!' : 'Good job');
const pill = document.createElement('div');
pill.className = 'celebration-banner-pill';
pill.innerHTML = `<span style="font-size: 20px; color: var(--green-zone); font-weight: 900;">✓</span> <span>${displayMsg}</span>`;
overlay.appendChild(pill);
document.body.appendChild(overlay);
const palette = ['#10B981', '#34D399', '#F59E0B', '#38BDF8', '#FF5A5F', '#A855F7', '#FBBF24'];
const count = isBigExplosion ? 38 : 22;
for (let i = 0; i < count; i++) {
const p = document.createElement('div');
p.className = 'celebration-particle';
const col = palette[i % palette.length];
const isRect = i % 2 === 0;
const pw = isRect ? (8 + Math.round(Math.random() * 6)) + 'px' : (9 + Math.round(Math.random() * 5)) + 'px';
const ph = isRect ? (14 + Math.round(Math.random() * 6)) + 'px' : pw;
const prad = isRect ? '3px' : '50%';
const startX = 50 + (Math.random() * 26 - 13);
const startY = 52 + (Math.random() * 14 - 7);
const angle = (Math.PI * 2 * i) / count + (Math.random() * 0.35 - 0.175);
const dist = (isBigExplosion ? 130 : 90) + Math.random() * (isBigExplosion ? 190 : 120);
const tx = Math.cos(angle) * dist + 'px';
const ty = (Math.sin(angle) * dist - 60) + 'px';
const rot = (Math.random() * 520 - 260).toFixed(0) + 'deg';
const sc = (0.75 + Math.random() * 0.65).toFixed(2);
const dur = (1.25 + Math.random() * 0.75).toFixed(2) + 's';
p.style.left = startX + 'vw';
p.style.top = startY + 'vh';
p.style.setProperty('--pcol', col);
p.style.setProperty('--pw', pw);
p.style.setProperty('--ph', ph);
p.style.setProperty('--prad', prad);
p.style.setProperty('--tx', tx);
p.style.setProperty('--ty', ty);
p.style.setProperty('--rot', rot);
p.style.setProperty('--sc', sc);
p.style.setProperty('--dur', dur);
overlay.appendChild(p);
}
setTimeout(() => {
if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
}, 5000);
}
function toggleAdminRequestsExpand() {
adminRequestsForceExpanded = !adminRequestsForceExpanded;
renderManagerDailyRequestsBox();
if (document.getElementById('view-home').classList.contains('active')) {
renderChefPersonalChecklistCard();
renderCashierPersonalDashboard();
}
}
function toggleCompletedSectionExpand(modId, secIdx) {
const key = `${modId}_${secIdx}`;
completedSectionsCollapseState[key] = !completedSectionsCollapseState[key];
if (document.getElementById('view-training').classList.contains('active')) {
renderTrainingGuides();
}
if (document.getElementById('view-home').classList.contains('active')) {
renderChefPersonalChecklistCard();
renderCashierPersonalDashboard();
}
}
function toggleCompletedChecklistCardView(modId) {
if (!completedChecklistsToday[modId]) return;
completedChecklistsToday[modId].expanded = !completedChecklistsToday[modId].expanded;
saveSombrerosState();
if (document.getElementById('view-training').classList.contains('active')) {
renderTrainingGuides();
}
if (document.getElementById('view-home').classList.contains('active')) {
renderChefPersonalChecklistCard();
renderCashierPersonalDashboard();
}
}
function reopenCompletedChecklistCard(modId) {
delete completedChecklistsToday[modId];
saveSombrerosState();
if (document.getElementById('view-training').classList.contains('active')) {
renderTrainingGuides();
}
if (document.getElementById('view-home').classList.contains('active')) {
renderChefPersonalChecklistCard();
renderCashierPersonalDashboard();
}
}
function parseChecklistSections(mod) {
const activeStepsList = (currentLang === 'es' && mod.stepsEs && mod.stepsEs.length === mod.steps.length) ? mod.stepsEs : mod.steps;
const modState = checklistProgressState[mod.id] || {};
const sections = [];
let currentSec = null;
let secCounter = 0;
(activeStepsList || []).forEach((step, idx) => {
if (isSectionHeaderStep(step)) {
secCounter++;
currentSec = {
secIdx: secCounter,
headerIdx: idx,
title: cleanSectionHeaderStep(step),
items: []
};
sections.push(currentSec);
} else {
if (!currentSec) {
secCounter++;
currentSec = {
secIdx: secCounter,
headerIdx: -1,
title: currentLang === 'es' ? 'TAREAS DEL TURNO' : 'SHIFT TASKS',
items: []
};
sections.push(currentSec);
}
currentSec.items.push({
stepIdx: idx,
text: step,
checked: Boolean(modState[idx])
});
}
});
sections.forEach(sec => {
sec.total = sec.items.length;
sec.completed = sec.items.filter(i => i.checked).length;
sec.isComplete = sec.total > 0 && sec.completed === sec.total;
});
return sections;
}
let activeTaskListSectionByMod = {};
let checklistValidationErrors = {};
function openTaskListSection(modId, secIdx) {
activeTaskListSectionByMod[modId] = secIdx;
if (document.getElementById('view-training')?.classList.contains('active')) renderTrainingGuides();
if (document.getElementById('view-home')?.classList.contains('active')) {
renderChefPersonalChecklistCard();
renderCashierPersonalDashboard();
}
}
function renderChecklistErrorSummaryHTML(modId) {
const errs = checklistValidationErrors[modId];
if (!errs || errs.length === 0) return '';
const heading = currentLang === 'es' ? 'Hay un problema con este checklist' : 'There is a problem — critical tasks still unticked';
const subHint = currentLang === 'es'
? 'Toca una tarea pendiente abajo para saltar directo a ella, o confirma si deseas enviarlo incompleto.'
: 'Tap any missed critical task below to jump straight to it, or confirm if you still need to submit.';
return `
<div class="govuk-error-summary" id="govuk-err-sum-${modId}">
<div class="govuk-error-summary__title">⚠ ${heading}</div>
<span class="govuk-hint" style="color:var(--text-main); margin-bottom:8px;">${subHint}</span>
<ul class="govuk-error-summary__list">
${errs.map(e => `
<li>
<button type="button" class="govuk-error-summary__link" onclick="jumpToMissedChecklistStep('${modId}', ${e.secIdx}, ${e.stepIdx})">
                  • ${e.text}
</button>
</li>
            `).join('')}
</ul>
<div style="margin-top:10px; display:flex; gap:8px; flex-wrap:wrap;">
<button type="button" onclick="submitSOPChecklist('${modId}', true)" class="govuk-btn-secondary" style="padding:5px 10px; border-radius:7px; font-size:11px; cursor:pointer;">
${currentLang === 'es' ? 'Enviar de todos modos' : 'Submit anyway'}
</button>
<button type="button" onclick="delete checklistValidationErrors['${modId}']; openTaskListSection('${modId}', null);" class="govuk-btn-quiet-link" style="font-size:11px; cursor:pointer;">
${currentLang === 'es' ? 'Cerrar aviso' : 'Dismiss'}
</button>
</div>
</div>
`;
}
function jumpToMissedChecklistStep(modId, secIdx, stepIdx) {
activeTaskListSectionByMod[modId] = secIdx;
if (document.getElementById('view-training')?.classList.contains('active')) renderTrainingGuides();
if (document.getElementById('view-home')?.classList.contains('active')) {
renderChefPersonalChecklistCard();
renderCashierPersonalDashboard();
}
setTimeout(() => {
const chkEl = document.getElementById(`chk-${modId}-${stepIdx}`);
if (chkEl) {
chkEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
const rowLabel = chkEl.closest('label');
if (rowLabel) {
rowLabel.style.background = 'rgba(239, 68, 68, 0.16)';
setTimeout(() => { rowLabel.style.background = ''; }, 1800);
}
}
}, 60);
}
function renderChecklistSectionsHTML(mod, filterSectionIdx = null) {
const sections = parseChecklistSections(mod);
let htmlOut = renderChecklistErrorSummaryHTML(mod.id);
sections.forEach(sec => {
if (filterSectionIdx !== null && sec.secIdx !== filterSectionIdx) return;
const collapseKey = `${mod.id}_${sec.secIdx}`;
const isForceExpanded = Boolean(completedSectionsCollapseState[collapseKey]);
if (sec.isComplete && !isForceExpanded) {
htmlOut += `
<div class="completed-green-bar" style="margin-top: 6px; margin-bottom: 6px; padding: 7px 11px; font-size: 12px;">
<div style="display:flex; align-items:center; gap:7px; min-width:0;">
<span style="font-size:13px;">✓</span>
<span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${sec.title} (${sec.completed}/${sec.total})</span>
</div>
<button type="button" class="completed-green-bar-btn" style="padding:2px 9px; font-size:10.5px;" onclick="toggleCompletedSectionExpand('${mod.id}', ${sec.secIdx})">
${currentLang === 'es' ? 'Ver' : 'View'}
</button>
</div>
`;
} else {
const doneTag = sec.isComplete
? `<button type="button" class="completed-green-bar-btn" style="padding:2px 8px; font-size:10px;" onclick="toggleCompletedSectionExpand('${mod.id}', ${sec.secIdx})">${currentLang === 'es' ? 'Ocultar ▲' : 'Collapse ▲'}</button>`
: `<span style="font-size:10px; color:var(--text-muted); font-weight:700;">${sec.completed}/${sec.total}</span>`;
htmlOut += `
<div class="checklist-section-divider" style="display:flex; justify-content:space-between; align-items:center; ${sec.isComplete ? 'border-left-color: var(--green-zone); color: var(--green-zone); background: rgba(16,185,129,0.1);' : ''}">
<span>${sec.isComplete ? '✓ ' : ''}${sec.title}</span>
${doneTag}
</div>
`;
const isWeeklyMod = (mod.category === 'caja_weekly' || mod.category === 'kitchen_weekly');
const wkMetaMap = (isWeeklyMod && weeklyChecklistMeta && weeklyChecklistMeta[mod.id]) ? weeklyChecklistMeta[mod.id] : {};
const assignMap = (checklistStepAssignees && checklistStepAssignees[mod.id]) ? checklistStepAssignees[mod.id] : {};
sec.items.forEach(item => {
const metaInfo = (item.checked && wkMetaMap[item.stepIdx]) ? wkMetaMap[item.stepIdx] : null;
const assignedTo = String(assignMap[item.stepIdx] || '').trim();
const isMine = assignedTo && currentLoggedInUser && assignedTo.toLowerCase() === String(currentLoggedInUser).toLowerCase();
const assigneeCol = assignedTo ? (typeof getEmployeeColor === 'function' ? getEmployeeColor(assignedTo) : 'var(--brand-teal)') : '';
const assigneePill = assignedTo
? `<span style="font-size:10px; font-weight:800; padding:1px 7px; border-radius:999px; white-space:nowrap; flex-shrink:0; background:${isMine ? 'rgba(20,184,166,0.18)' : 'var(--bg-layer-2)'}; border:1px solid ${isMine ? 'var(--brand-teal)' : 'var(--card-border)'}; color:${isMine ? 'var(--brand-teal)' : assigneeCol};">${isMine ? '★ Yours' : '👤 ' + assignedTo}</span>`
: '';
const metaPill = metaInfo
? `<span style="font-size:10px; font-weight:700; color:var(--green-zone); white-space:nowrap; flex-shrink:0;">✓ ${metaInfo.staff} · ${metaInfo.day}</span>`
: '';
htmlOut += `
<label class="sop-checkbox-item" style="justify-content:space-between; gap:8px; ${isMine && !item.checked ? 'border-left:3px solid var(--brand-teal); padding-left:8px; border-radius:6px; background:rgba(20,184,166,0.05);' : ''}">
<div style="display:flex; align-items:flex-start; gap:10px; flex:1; min-width:0;">
<input type="checkbox" id="chk-${mod.id}-${item.stepIdx}" ${item.checked ? 'checked' : ''} onchange="toggleSOPCheckbox('${mod.id}', ${item.stepIdx}, this.checked)">
<span style="${item.checked ? 'text-decoration: line-through; color: var(--text-muted);' : ''}">${item.text}</span>
</div>
<div style="display:inline-flex; align-items:center; gap:5px; flex-shrink:0; margin-left:auto;">
${assigneePill}
${metaPill}
</div>
</label>
`;
});
}
});
return htmlOut;
}
function buildAdminRequestsBannerHTML() {
const doneReqCount = managerDailyRequests.filter(r => Boolean(r.doneBy)).length;
const totalReqCount = managerDailyRequests.length;
const allAdminDone = totalReqCount > 0 && doneReqCount === totalReqCount;
if (allAdminDone && !adminRequestsForceExpanded) {
return `
<div class="completed-green-bar" style="margin-bottom: 12px;">
<div style="display:flex; align-items:center; gap:8px; min-width:0;">
<span style="font-size:16px;">✓</span>
<span>${currentLang === 'es' ? `¡Buen trabajo! • Solicitudes de Admin Completadas (${doneReqCount}/${totalReqCount})` : `Good job • Admin Requests Complete (${doneReqCount}/${totalReqCount})`}</span>
</div>
<button type="button" class="completed-green-bar-btn" onclick="toggleAdminRequestsExpand()">
${currentLang === 'es' ? 'Ver' : 'View'}
</button>
</div>
`;
}
const adminRequestsHtml = totalReqCount === 0
? `<div style="font-size:11.5px; color:var(--text-muted); padding:4px 0;">${currentLang === 'es' ? 'Sin solicitudes adicionales de administración hoy.' : 'No special admin requests for today.'}</div>`
: managerDailyRequests.map((req, idx) => {
const isDone = Boolean(req.doneBy);
const text = (currentLang === 'es' && req.textEs) ? req.textEs : req.textEn;
return `
<label class="sop-checkbox-item" style="justify-content: space-between; align-items: center; padding: 6px 0;">
<div style="display: flex; align-items: flex-start; gap: 9px; flex: 1;">
<input type="checkbox" ${isDone ? 'checked' : ''} onchange="toggleManagerRequestTick(${idx}, this.checked)">
<span style="font-size: 12.5px; ${isDone ? 'text-decoration: line-through; color: var(--text-muted);' : 'color: var(--text-main); font-weight: 600;'}">${text}</span>
</div>
${isDone ? `<span style="font-size: 10px; font-weight: 700; color: var(--green-zone); flex-shrink: 0;">✓ ${req.doneBy}</span>` : `<span style="font-size: 10px; color: var(--amber-zone); font-weight: 700; flex-shrink: 0;">Admin</span>`}
</label>
`;
}).join('');
return `
<div style="background: var(--bg-layer-2); border: 1px solid ${allAdminDone ? 'var(--green-zone)' : 'var(--card-border)'}; border-left: 3.5px solid ${allAdminDone ? 'var(--green-zone)' : 'var(--brand-red)'}; border-radius: 10px; padding: 10px 12px; margin-bottom: 12px;">
<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
<span style="font-size: 10.5px; font-weight: 800; color: ${allAdminDone ? 'var(--green-zone)' : 'var(--brand-red)'}; text-transform: uppercase; letter-spacing: 0.05em;">
${currentLang === 'es' ? `Solicitudes Especiales de Administración (${doneReqCount}/${totalReqCount})` : `Admin Special Requests for Today (${doneReqCount}/${totalReqCount})`}
</span>
${allAdminDone ? `<button type="button" class="completed-green-bar-btn" style="padding:2px 8px; font-size:10px;" onclick="toggleAdminRequestsExpand()">${currentLang === 'es' ? 'Ocultar ▲' : 'Collapse ▲'}</button>` : ''}
</div>
${adminRequestsHtml}
</div>
`;
}
function selectChefHomeChecklistTab(catKey) {
selectedChefHomeChecklistCat = catKey;
renderChefPersonalChecklistCard();
}
function selectChefDailySection(secKey) {
selectedChefDailySectionFilter = secKey;
renderChefPersonalChecklistCard();
}
function getActiveChefDailySectionKey() {
if (selectedChefDailySectionFilter && selectedChefDailySectionFilter !== 'auto') {
return selectedChefDailySectionFilter;
}
const now = new Date();
const mins = now.getHours() * 60 + now.getMinutes();
if (mins < 735) return 'morning';  // Before 12:15 PM -> Section 1: Morning Prep & Heating
if (mins < 975) return 'service';  // 12:15 PM - 4:15 PM -> Section 2: Midday Service & 4 PM Count
return 'closing';                  // 4:15 PM+ -> Section 3: Kitchen Closing & Sanitizing
}
function renderChefPersonalChecklistCard() {
const chefCardEl = document.getElementById('chef-home-checklist-card');
if (!chefCardEl) return;
if (isAdminUser(currentLoggedInUser)) {
chefCardEl.style.display = 'none';
chefCardEl.innerHTML = '';
return;
}
chefCardEl.style.display = '';
const userName = currentLoggedInUser || 'Oscar';
const userCol = getEmployeeColor(userName);
if (!selectedChefHomeChecklistCat || !selectedChefHomeChecklistCat.startsWith('kitchen_')) {
selectedChefHomeChecklistCat = getSmartDefaultChecklistCategory(userName);
if (!selectedChefHomeChecklistCat.startsWith('kitchen_')) {
selectedChefHomeChecklistCat = 'kitchen_daily';
}
}
const kitchenTabs = [
{ key: 'kitchen_daily', labelEn: 'Daily Shift Checklist', labelEs: 'Checklist Diario' },
{ key: 'kitchen_weekly', labelEn: 'Weekly Production & Prep', labelEs: 'Producción Semanal' }
];
const tabsHtml = kitchenTabs.map(t => {
const isActive = selectedChefHomeChecklistCat === t.key;
const modForTab = trainingModules.find(m => m.category === t.key);
const isTabSubmitted = modForTab && completedChecklistsToday[modForTab.id];
return `<button type="button" class="training-filter-btn ${isActive ? 'active' : ''}" style="font-size:11px; padding:6px 12px; ${isTabSubmitted && !isActive ? 'border-color: var(--green-zone); color: var(--green-zone);' : ''}" onclick="selectChefHomeChecklistTab('${t.key}')">${isTabSubmitted ? '✓ ' : ''}${currentLang === 'es' ? t.labelEs : t.labelEn}</button>`;
}).join('');
const activeMod = trainingModules.find(m => m.category === selectedChefHomeChecklistCat) || trainingModules.find(m => m.category === 'kitchen_daily');
const displayTitle = activeMod ? ((currentLang === 'es' && activeMod.titleEs) ? activeMod.titleEs : activeMod.title) : 'Kitchen Checklist';
const submittedInfo = activeMod ? completedChecklistsToday[activeMod.id] : null;
if (submittedInfo && !submittedInfo.expanded) {
chefCardEl.innerHTML = `
<div class="levels-widget" style="margin-top: 0; padding: 12px 16px; border: 1.5px solid var(--green-zone); border-left: 6px solid var(--green-zone); background: rgba(16, 185, 129, 0.10);">
<div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
<div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
<span style="font-size: 20px;">✓</span>
<div>
<div style="font-size: 13.5px; font-weight: 900; color: var(--green-zone);">
${currentLang === 'es' ? `¡Buen trabajo! • ${displayTitle}` : `Good job • ${displayTitle}`}
</div>
<div style="font-size: 11px; color: var(--text-muted);">
${currentLang === 'es'
? `Enviado por ${submittedInfo.staff} a las ${submittedInfo.time} (${submittedInfo.completedCount}/${submittedInfo.totalCount} tareas)`
: `Submitted by ${submittedInfo.staff} at ${submittedInfo.time} (${submittedInfo.completedCount}/${submittedInfo.totalCount} tasks)`}
</div>
</div>
</div>
<div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
${tabsHtml}
<button type="button" class="completed-green-bar-btn" onclick="toggleCompletedChecklistCardView('${activeMod.id}')">
${currentLang === 'es' ? 'Ver / Revisar' : 'View / Double-Check'}
</button>
</div>
</div>
</div>
`;
return;
}
let contextSubBannerHtml = '';
const activeSecKey = getActiveChefDailySectionKey();
let filterSectionIdx = null;
if (selectedChefHomeChecklistCat === 'kitchen_daily') {
if (activeSecKey === 'morning') filterSectionIdx = 1;
else if (activeSecKey === 'service') filterSectionIdx = 2;
else if (activeSecKey === 'closing') filterSectionIdx = 3;
const secMeta = {
morning: {
badgeEn: 'Active Phase • Morning Line Setup & Heating (11:30 AM – 12:00 PM)',
badgeEs: 'Fase Activa • Preparación y Calentamiento de Línea (11:30 AM – 12:00 PM)'
},
service: {
badgeEn: 'Active Phase • Midday Service & 4:00 PM Count (12:00 PM – 4:00 PM)',
badgeEs: 'Fase Activa • Servicio de Cocina y Conteo 4:00 PM (12:00 PM – 4:00 PM)'
},
closing: {
badgeEn: 'Active Phase • Kitchen Closing & Sanitizing (After 4:00 PM)',
badgeEs: 'Fase Activa • Cierre de Cocina y Limpieza (Después de 4:00 PM)'
},
all: {
badgeEn: 'Showing All Daily Kitchen Sections (Morning, Service & Closing)',
badgeEs: 'Mostrando Todas las Secciones Diarias de Cocina'
}
}[activeSecKey] || { badgeEn: 'Daily Kitchen Checklist', badgeEs: 'Checklist Diario de Cocina' };
const secPills = [
{ key: 'auto', labelEn: 'Auto (Current Time)', labelEs: 'Auto (Hora Actual)' },
{ key: 'morning', labelEn: '1. Morning Prep', labelEs: '1. Mañana' },
{ key: 'service', labelEn: '2. Service & 4PM Count', labelEs: '2. Servicio y 4PM' },
{ key: 'closing', labelEn: '3. Closing', labelEs: '3. Cierre' },
{ key: 'all', labelEn: 'All Steps', labelEs: 'Todo' }
].map(sp => {
const isSel = selectedChefDailySectionFilter === sp.key;
return `<button type="button" onclick="selectChefDailySection('${sp.key}')" style="background:${isSel ? 'var(--brand-teal)' : 'var(--bg-layer-2)'}; color:${isSel ? '#121212' : 'var(--text-muted)'}; border:1px solid ${isSel ? 'var(--brand-teal)' : 'var(--card-border)'}; padding:4px 9px; border-radius:999px; font-size:10.5px; font-weight:800; cursor:pointer;">${currentLang === 'es' ? sp.labelEs : sp.labelEn}</button>`;
}).join('');
contextSubBannerHtml = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:10px; padding:8px 10px; background:var(--bg-layer-2); border:1px solid var(--card-border); border-radius:10px;">
<span style="font-size:11px; font-weight:800; color:var(--brand-teal);">
${currentLang === 'es' ? secMeta.badgeEs : secMeta.badgeEn}
</span>
<div style="display:flex; gap:4px; flex-wrap:wrap;">
${secPills}
</div>
</div>
`;
}
let modHtml = '';
if (activeMod) {
if (!checklistProgressState[activeMod.id]) checklistProgressState[activeMod.id] = {};
const sections = parseChecklistSections(activeMod);
const totalActionable = sections.reduce((acc, s) => acc + s.total, 0);
const completedActionable = sections.reduce((acc, s) => acc + s.completed, 0);
const stepsRowsHtml = renderChecklistSectionsHTML(activeMod, filterSectionIdx);
const collapseTopBarHtml = submittedInfo
? `
<div class="completed-green-bar" style="margin-bottom: 10px;">
<span>✓ ${currentLang === 'es' ? `¡Buen trabajo! • Enviado a las ${submittedInfo.time}` : `Good job • Submitted at ${submittedInfo.time}`}</span>
<button type="button" class="completed-green-bar-btn" onclick="toggleCompletedChecklistCardView('${activeMod.id}')">
${currentLang === 'es' ? 'Minimizar Tarjeta ▲' : 'Minimize Card ▲'}
</button>
</div>
          `
: '';
modHtml = `
<div style="background: var(--bg-dark); padding: 14px; border-radius: 12px; border: 1px solid var(--card-border);">
<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--card-border); flex-wrap: wrap; gap: 6px;">
<div>
<div style="font-size: 14px; font-weight: 800; color: var(--text-main);">${displayTitle}</div>
<div style="font-size: 11px; color: var(--brand-teal); font-weight: 700;">
${currentLang === 'es' ? `${completedActionable} de ${totalActionable} tareas totales completadas` : `${completedActionable} of ${totalActionable} total tasks completed`}
</div>
</div>
<button type="button" onclick="openFocusedVideoGuide('${activeMod.id}')" style="background: var(--bg-layer-2); border: 1px solid var(--card-border); color: var(--brand-teal); padding: 4px 9px; border-radius: 7px; font-size: 10.5px; font-weight: 700; cursor: pointer;">
                ▶ ${currentLang === 'es' ? 'Video Guía' : 'Video Guide'}
</button>
</div>
${stepsRowsHtml}
<div style="margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--card-border);">
<label style="display: block; font-size: 11px; font-weight: 800; color: var(--brand-teal); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 6px;">
${currentLang === 'es' ? 'Notas / Comentarios de Cocina (Opcional)' : 'Kitchen Shift Notes / Comments (Optional)'}
</label>
<textarea class="notes-box" style="min-height: 60px; margin-bottom: 10px; font-size: 12.5px; padding: 10px;" placeholder="${currentLang === 'es' ? 'Si surge algún detalle con producción, equipo o insumos, anótalo aquí...' : 'Add a note if anything came up during prep or service...'}" oninput="checklistNotesState['${activeMod.id}'] = this.value; saveSombrerosState();">${checklistNotesState[activeMod.id] || ''}</textarea>
<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
<span style="font-size: 11px; color: var(--text-muted);">
${currentLang === 'es' ? 'Enviando como' : 'Submitting as'} <strong style="color: ${userCol};">${userName}</strong>
</span>
<button type="button" onclick="submitSOPChecklist('${activeMod.id}')" class="btn-primary" style="background: var(--green-zone); color: white; border: none; padding: 9px 18px; border-radius: 8px; font-size: 12px; font-weight: 800; cursor: pointer;">
${currentLang === 'es' ? 'Enviar Checklist de Cocina ✓' : 'Submit Kitchen Checklist ✓'}
</button>
</div>
</div>
</div>
`;
}
const topCardCollapseBanner = (activeMod && submittedInfo)
? `
<div class="completed-green-bar" style="margin-bottom: 12px;">
<span>✓ ${currentLang === 'es' ? `¡Buen trabajo! • Enviado a las ${submittedInfo.time}` : `Good job • Submitted at ${submittedInfo.time}`}</span>
<button type="button" class="completed-green-bar-btn" onclick="toggleCompletedChecklistCardView('${activeMod.id}')">
${currentLang === 'es' ? 'Minimizar Tarjeta ▲' : 'Minimize Card ▲'}
</button>
</div>
        `
: '';
chefCardEl.innerHTML = `
<div class="levels-widget" style="margin-top: 0;">
${topCardCollapseBanner}
<div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 12px;">
<div>
<div style="font-size: 10.5px; font-weight: 800; color: var(--brand-teal); text-transform: uppercase; letter-spacing: 0.08em;">
${currentLang === 'es' ? 'Checklist de Cocina Contextual y Avisos' : 'Context-Aware Kitchen Checklist & Admin Requests'}
</div>
<h2 style="font-size: 18px; font-weight: 800; color: var(--text-main); margin-top: 2px;">
${currentLang === 'es' ? `Tareas de Cocina (${userName})` : `${userName}'s Kitchen Checklist`}
</h2>
</div>
<div style="display: flex; gap: 5px; flex-wrap: wrap;">
${tabsHtml}
</div>
</div>
${contextSubBannerHtml}
${buildAdminRequestsBannerHTML()}
${modHtml}
</div>
`;
}
function selectCashierHomeChecklistTab(catKey) {
if (typeof _userManuallyPickedChecklistTab !== 'undefined') {
  _userManuallyPickedChecklistTab = true;
}
selectedCashierHomeChecklistCat = catKey;
cashierHomeChecklistCollapsed = false;
renderCashierPersonalDashboard();
}
function addCashierHomeVeggieItem(itemId, itemName, unit, btnEl, forceSeparate = false) {
if (!forceSeparate && typeof showAlreadyRequestedBanner === 'function') {
const handled = showAlreadyRequestedBanner(itemName, () => addCashierHomeVeggieItem(itemId, itemName, unit, btnEl, true));
if (handled) return;
}
if (!deptIconTally['foh-veggies'][itemId]) deptIconTally['foh-veggies'][itemId] = 0;
deptIconTally['foh-veggies'][itemId]++;
if (btnEl) btnEl.classList.add('success-flash');
setTimeout(() => {
if (btnEl) btnEl.classList.remove('success-flash');
if (!deptOrdersState['foh-veggies'][itemName]) {
deptOrdersState['foh-veggies'][itemName] = { qty: 0, unit: unit };
}
deptOrdersState['foh-veggies'][itemName].qty += 1;
renderCashierPersonalDashboard();
}, 160);
}
function updateCashierHomeVeggieQty(itemName, delta) {
const entry = deptOrdersState['foh-veggies'][itemName];
if (!entry) return;
entry.qty = Math.max(1, entry.qty + delta);
renderCashierPersonalDashboard();
}
function removeCashierHomeVeggieItem(itemName) {
delete deptOrdersState['foh-veggies'][itemName];
renderCashierPersonalDashboard();
}
function submitCashierHomeVeggieOrder() {
const itemsObj = deptOrdersState['foh-veggies'];
if (!itemsObj || Object.keys(itemsObj).length === 0) {
showInfo(currentLang === 'es' ? 'Toca al menos una verdura o producto antes de enviar.' : 'Tap at least one veggie or fridge item before submitting.');
return;
}
const notesEl = document.getElementById('cashier-home-veggie-notes');
const mainNotesEl = document.getElementById('notes-foh-veggies');
if (notesEl && mainNotesEl) {
mainNotesEl.value = notesEl.value;
}
submitDepartmentOrder('foh-veggies', 'FOH Cashier Veggie Order');
}
let cashierHomeCashOutExpanded = null;
let cashierHomeChecklistCollapsed = false;
let cashierHomeVeggiesExpanded = false;
let cashierHomeScheduleExpanded = false;
let cashierHomeCashOutUserToggled = false; // Tracks if cashier manually toggled Cash-Out so 7:30 PM auto-open stays smart
let cashierHomeLastAutoCheckMin = -1;
const FOH_DOCK_SVG = {
checklist: '<svg viewBox="0 0 24 24"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
cashout:   '<svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.01M18 12h.01"/></svg>',
veggies:   '<svg viewBox="0 0 24 24"><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.4 11.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 1.9-1.4L22 7H6"/></svg>',
expiry:    '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>',
schedule:  '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
chevron:   '<svg viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>',
arrow:     '<svg viewBox="0 0 24 24" style="width:13px; height:13px; stroke:currentColor; fill:none; stroke-width:2.2; stroke-linecap:round; stroke-linejoin:round;"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>'
};
function toggleCashierHomeChecklistCollapse() {
cashierHomeChecklistCollapsed = !cashierHomeChecklistCollapsed;
renderCashierPersonalDashboard();
}
function toggleCashierHomeVeggiesExpand() {
cashierHomeVeggiesExpanded = !cashierHomeVeggiesExpanded;
renderCashierPersonalDashboard();
}
function toggleCashierHomeScheduleExpand() {
cashierHomeScheduleExpanded = !cashierHomeScheduleExpanded;
renderCashierPersonalDashboard();
}
setInterval(() => {
if (isKitchenOrManagementRole(currentLoggedInUser)) return;
const homeView = document.getElementById('view-home');
if (!homeView || !homeView.classList.contains('active')) return;
const now = new Date();
const curMins = now.getHours() * 60 + now.getMinutes();
if (curMins === cashierHomeLastAutoCheckMin) return;
cashierHomeLastAutoCheckMin = curMins;
const todayDone = (cashOutEntries || []).some(e => e.dateKey === getLocalDateKey());
if (curMins >= 1170 && !todayDone && !cashierHomeCashOutExpanded && !cashierHomeCashOutUserToggled) {
cashierHomeCashOutExpanded = true;
renderCashierPersonalDashboard();
}
}, 30000);
function isEveningChecklistReadyForCashOut(eveMod) {
if (!eveMod) return false;
const sections = parseChecklistSections(eveMod);
if (!sections || sections.length === 0) return false;
const preCashOutItems = [];
for (let i = 0; i < sections.length; i++) {
const titleUpper = String(sections[i].title || '').toUpperCase();
if (titleUpper.includes('CASH OUT') || titleUpper.includes('CORTE DE CAJA')) {
break;
}
(sections[i].items || []).forEach(it => preCashOutItems.push(it));
}
if (preCashOutItems.length > 0) {
return preCashOutItems.every(it => Boolean(it.checked));
}
const allItems = sections.reduce((acc, s) => acc.concat(s.items || []), []);
const idx24 = allItems.findIndex(it => /^24\b/.test(String(it.text || '').trim()));
if (idx24 !== -1) {
return allItems.slice(0, idx24 + 1).every(it => Boolean(it.checked));
}
return false;
}
function renderCashierPersonalDashboard() {
const chkCardEl = document.getElementById('cashier-home-checklist-card');
const monthlyCardEl = document.getElementById('cashier-home-monthly-stock-card');
const veggieCardEl = document.getElementById('cashier-home-veggie-card');
const schedCardEl = document.getElementById('cashier-home-schedule-card');
const coHomeCard = document.getElementById('cashier-home-cashout-card');
if (!chkCardEl || !veggieCardEl || !schedCardEl) return;
const userName = currentLoggedInUser || 'Staff';
const userCol = getEmployeeColor(userName);
const now = new Date();
const curMins = now.getHours() * 60 + now.getMinutes();
const todayDateNum = now.getDate();
const todayKey = getLocalDateKey();
const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dayNamesEs = {
'Monday': 'Lunes', 'Tuesday': 'Martes', 'Wednesday': 'Miércoles',
'Thursday': 'Jueves', 'Friday': 'Viernes', 'Saturday': 'Sábado', 'Sunday': 'Domingo'
};
const todayName = dayNames[now.getDay()];
const isCashOutWindow = (curMins >= 1170 || curMins < 240); // 7:30 PM (19:30) through late-night close
let shiftPhaseChip = currentLang === 'es' ? 'Apertura' : 'Opening Shift';
if (isCashOutWindow) shiftPhaseChip = currentLang === 'es' ? 'Cierre · 7:30 PM+' : 'Closing · 7:30 PM+';
else if (curMins >= 975) shiftPhaseChip = currentLang === 'es' ? 'Turno Tarde' : 'Evening Shift';
else if (curMins >= 810) shiftPhaseChip = currentLang === 'es' ? 'Turno Intermedio' : 'Midday Shift';
if (!selectedCashierHomeChecklistCat) {
selectedCashierHomeChecklistCat = getSmartDefaultChecklistCategory(userName);
if (!selectedCashierHomeChecklistCat.startsWith('caja_')) {
selectedCashierHomeChecklistCat = 'caja_morning';
}
}
const cajaTabs = [
{ key: 'caja_morning', labelEn: 'Opening', labelEs: 'Apertura', isWeekly: false },
{ key: 'caja_midday', labelEn: 'Midday', labelEs: 'Turno', isWeekly: false },
{ key: 'caja_evening', labelEn: 'Evening', labelEs: 'Cierre', isWeekly: false },
{ key: 'caja_weekly', labelEn: 'Weekly', labelEs: 'Semanal', isWeekly: true }
];
const isViewingWeekly = (selectedCashierHomeChecklistCat === 'caja_weekly');
const currentClockShiftKey = (typeof getActiveCashierShiftKeyByClock === 'function')
  ? getActiveCashierShiftKeyByClock()
  : getSmartDefaultChecklistCategory(userName);
const currentClockShiftLabel = (cajaTabs.find(x => x.key === currentClockShiftKey) || cajaTabs[0])[currentLang === 'es' ? 'labelEs' : 'labelEn'];
const tabsHtml = cajaTabs.map(t => {
const isActive = selectedCashierHomeChecklistCat === t.key;
const modForTab = trainingModules.find(m => m.category === t.key);
const isTabSubmitted = modForTab && completedChecklistsToday[modForTab.id];
const extraClass = t.isWeekly
  ? ('weekly-tab-btn' + (isActive ? ' active-weekly-chip' : ''))
  : (isActive ? 'active-chip' : '');
const dividerPrefix = t.isWeekly
  ? `<span style="width:1px; height:18px; background:var(--card-border); margin:0 2px; align-self:center;"></span>`
  : '';
const doneStyle = (isTabSubmitted && !isActive && !t.isWeekly) ? 'border-color: var(--green-zone); color: var(--green-zone);' : '';
return `${dividerPrefix}<button type="button" class="co-subtle-toggle-btn ${extraClass}" style="${doneStyle}" onclick="event.stopPropagation(); selectCashierHomeChecklistTab('${t.key}')">${isTabSubmitted ? '✓ ' : (t.isWeekly ? '📅 ' : '')}${currentLang === 'es' ? t.labelEs : t.labelEn}</button>`;
}).join('');
const activeMod = trainingModules.find(m => m.category === selectedCashierHomeChecklistCat) || trainingModules.find(m => m.category === 'caja_morning');
const displayTitle = activeMod ? ((currentLang === 'es' && activeMod.titleEs) ? activeMod.titleEs : activeMod.title) : 'Shift Checklist';
const submittedInfo = activeMod ? completedChecklistsToday[activeMod.id] : null;
if (activeMod && !checklistProgressState[activeMod.id]) checklistProgressState[activeMod.id] = {};
const sections = activeMod ? parseChecklistSections(activeMod) : [];
const totalActionable = sections.reduce((acc, s) => acc + s.total, 0);
const completedActionable = sections.reduce((acc, s) => acc + s.completed, 0);
if (submittedInfo && !submittedInfo.expanded) {
chkCardEl.innerHTML = `
<div class="foh-dock-card" style="border-left: 3.5px solid var(--green-zone);">
<div class="foh-dock-header" onclick="toggleCompletedChecklistCardView('${activeMod.id}')">
<div class="foh-dock-left">
<div class="foh-dock-icon" style="color:var(--green-zone); border-color:rgba(16,185,129,0.4); background:rgba(16,185,129,0.10);">${FOH_DOCK_SVG.checklist}</div>
<div style="min-width:0;">
<div class="foh-dock-title" style="color:var(--green-zone);">
<span>${currentLang === 'es' ? 'Checklist Completado' : 'Shift Checklist Complete'}</span>
<span class="exp-pill exp-pill-ok">${submittedInfo.completedCount}/${submittedInfo.totalCount}</span>
</div>
<div class="foh-dock-sub">${displayTitle} · ${submittedInfo.time}</div>
</div>
</div>
<div class="foh-dock-right">
<span class="foh-quiet-btn">${currentLang === 'es' ? 'Revisar' : 'Review'}</span>
</div>
</div>
</div>
`;
} else {
const isChkOpen = !cashierHomeChecklistCollapsed;
let modBodyHtml = '';
if (isChkOpen && activeMod) {
const stepsRowsHtml = renderChecklistSectionsHTML(activeMod, null);
modBodyHtml = `
<div class="foh-dock-body">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:10px;">
<div style="display:flex; gap:5px; flex-wrap:wrap;">${tabsHtml}</div>
<button type="button" onclick="openFocusedVideoGuide('${activeMod.id}')" class="foh-quiet-btn" style="height:26px; font-size:10.5px;">
                  ▶ ${currentLang === 'es' ? 'Video' : 'Video Guide'}
</button>
</div>
${buildAdminRequestsBannerHTML()}
<div class="${isViewingWeekly ? 'chk-weekly-surface' : ''}" style="background: var(--bg-dark); padding: 12px 13px; border-radius: 10px; border: 1px solid var(--card-border);">
${isViewingWeekly ? `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding-bottom:8px; margin-bottom:8px; border-bottom:1px solid rgba(168,85,247,0.32);">
<span style="font-size:11px; font-weight:900; text-transform:uppercase; letter-spacing:0.06em; color:#C084FC;">📅 ${currentLang === 'es' ? 'Limpieza Semanal (Lun–Dom)' : 'Weekly Cleaning & Audit (Mon–Sun)'}</span>
<button type="button" onclick="event.stopPropagation(); selectCashierHomeChecklistTab('${currentClockShiftKey}')" style="background:none; border:none; color:var(--brand-teal); font-size:11px; font-weight:800; cursor:pointer; text-decoration:underline;">← ${currentLang === 'es' ? 'Volver a ' + currentClockShiftLabel : 'Back to ' + currentClockShiftLabel + ' Shift'}</button>
</div>` : ''}
${stepsRowsHtml}
<div style="margin-top: 12px; padding-top: 11px; border-top: 1px solid var(--card-border);">
<textarea class="notes-box" style="min-height: 50px; margin-bottom: 9px; font-size: 12.5px; padding: 9px 10px;" placeholder="${currentLang === 'es' ? 'Nota opcional del turno...' : 'Optional shift note...'}" oninput="checklistNotesState['${activeMod.id}'] = this.value; saveSombrerosState();">${checklistNotesState[activeMod.id] || ''}</textarea>
<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
<span style="font-size: 11px; color: var(--text-muted);">
${currentLang === 'es' ? 'Turno:' : 'Cashier:'} <strong style="color: ${userCol};">${userName}</strong>
</span>
<button type="button" onclick="submitSOPChecklist('${activeMod.id}')" class="btn btn-green" style="flex:none; padding: 8px 16px; font-size: 12px; border-radius: 9px; text-transform:none; letter-spacing:0;">
${currentLang === 'es' ? 'Enviar Checklist ✓' : 'Submit Checklist ✓'}
</button>
</div>
</div>
</div>
</div>
`;
}
const chkAccentColor = isViewingWeekly ? '#A855F7' : 'var(--brand-teal)';
const chkHeaderBadge = isViewingWeekly
  ? `<span class="foh-shift-chip" style="color:#C084FC; border-color:rgba(168,85,247,0.55); background:rgba(168,85,247,0.12);">${currentLang === 'es' ? 'Semanal · Lun–Dom' : 'Weekly · Mon–Sun'}</span>`
  : `<span class="foh-shift-chip">${shiftPhaseChip}</span>`;
chkCardEl.innerHTML = `
<div class="foh-dock-card ${isChkOpen ? 'is-open' : ''}" style="border-left: 3.5px solid ${chkAccentColor};">
<button type="button" class="foh-dock-header" onclick="toggleCashierHomeChecklistCollapse()">
<div class="foh-dock-left">
<div class="foh-dock-icon" style="color:${chkAccentColor};">${FOH_DOCK_SVG.checklist}</div>
<div style="min-width:0;">
<div class="foh-dock-title">
<span>${isViewingWeekly ? (currentLang === 'es' ? 'Checklist Semanal' : 'Weekly Checklist') : (currentLang === 'es' ? 'Checklist de Turno' : 'Shift Checklist')}</span>
${chkHeaderBadge}
</div>
<div class="foh-dock-sub">${displayTitle} · ${completedActionable}/${totalActionable} ${currentLang === 'es' ? 'listas' : 'done'}</div>
</div>
</div>
<div class="foh-dock-right">
<span class="foh-dock-chevron">${FOH_DOCK_SVG.chevron}</span>
</div>
</button>
${modBodyHtml}
</div>
`;
}
const isMonthlyStockDay = (todayDateNum === Number(monthlyStockCountDay)) || previewMonthlyStockCard;
if (monthlyCardEl) {
if (isMonthlyStockDay) {
monthlyCardEl.style.display = 'block';
const fohLowSupplies = (departmentCatalogs['foh-single'] || []).filter(it => isSingleUseLow(it));
monthlyCardEl.innerHTML = `
<div class="foh-dock-card" style="border-left: 3.5px solid var(--amber-zone);">
<div class="foh-dock-header" onclick="switchView('foh-single')">
<div class="foh-dock-left">
<div class="foh-dock-icon" style="color:var(--amber-zone);">${FOH_DOCK_SVG.checklist}</div>
<div style="min-width:0;">
<div class="foh-dock-title">
<span>${currentLang === 'es' ? 'Conteo Mensual de Insumos' : 'Monthly Store Supplies Count'}</span>
<span class="exp-pill exp-pill-urgent">${fohLowSupplies.length} ${currentLang === 'es' ? 'bajos' : 'low'}</span>
</div>
<div class="foh-dock-sub">${currentLang === 'es' ? `Programado para el día ${monthlyStockCountDay} de cada mes` : `Scheduled for day ${monthlyStockCountDay} of the month`}</div>
</div>
</div>
<div class="foh-dock-right">
<span class="foh-quiet-btn">${currentLang === 'es' ? 'Abrir' : 'Open'} ${FOH_DOCK_SVG.arrow}</span>
</div>
</div>
</div>
`;
} else {
monthlyCardEl.style.display = 'none';
monthlyCardEl.innerHTML = '';
}
}
const eveMod = trainingModules.find(m => m.category === 'caja_evening');
const evePreCashOutDone = isEveningChecklistReadyForCashOut(eveMod);
const todayDone = (cashOutEntries || []).find(e => e.dateKey === todayKey);
if (coHomeCard) {
if (typeof mountCashOutFormIn === 'function') mountCashOutFormIn('view');
if (typeof cashierHomeCashOutExpanded === 'undefined' || cashierHomeCashOutExpanded === null) {
cashierHomeCashOutExpanded = Boolean(!todayDone && (isCashOutWindow || evePreCashOutDone));
}
const isCoOpen = Boolean(cashierHomeCashOutExpanded);
const isClosingReady = Boolean(!todayDone && (isCashOutWindow || evePreCashOutDone));
const coBorder = todayDone ? 'var(--green-zone)' : (isClosingReady ? 'var(--amber-zone)' : 'var(--card-border)');
const coBadge = todayDone
? `<span class="exp-pill exp-pill-ok">✓ ${currentLang === 'es' ? 'Listo' : 'Done'}</span>`
: (isClosingReady
? `<span class="exp-pill exp-pill-urgent">${currentLang === 'es' ? 'Hora de Corte' : 'Ready Now'}</span>`
: '');
const coSubText = todayDone
? (currentLang === 'es' ? `Enviado hoy (${todayDone.submittedTime}) · Sobre $${Number(todayDone.envelopeCash || 0).toFixed(2)}` : `Submitted at ${todayDone.submittedTime} · Envelope $${Number(todayDone.envelopeCash || 0).toFixed(2)}`)
: (isClosingReady
? (currentLang === 'es' ? '1. Retira Net Cash · 2. Cuenta fondo $300 · 3. Envía' : '1. Pull Net Cash · 2. Count $300 float · 3. Submit')
: (currentLang === 'es' ? 'Conteo de Apertura ($300), Cambio de Turno (POS) y Corte de Cierre · Toca para abrir' : 'Morning Float ($300), Shift Handover (POS) & Closing Cash-Out · Tap to open'));
coHomeCard.innerHTML = `
<div class="foh-dock-card ${isCoOpen ? 'is-open' : ''}" style="border-left: 3.5px solid ${coBorder};">
<button type="button" class="foh-dock-header" onclick="toggleInlineCashierHomeCashOut()">
<div class="foh-dock-left">
<div class="foh-dock-icon" style="${todayDone ? 'color:var(--green-zone);' : (isClosingReady ? 'color:var(--amber-zone);' : '')}">${FOH_DOCK_SVG.cashout}</div>
<div style="min-width:0;">
<div class="foh-dock-title">
<span>${currentLang === 'es' ? 'Corte de Caja Fácil' : 'Easy Cash-Out'}</span>
${coBadge}
</div>
<div class="foh-dock-sub">${coSubText}</div>
</div>
</div>
<div class="foh-dock-right">
<span class="foh-dock-chevron">${FOH_DOCK_SVG.chevron}</span>
</div>
</button>
<div id="cashier-home-cashout-inline-mount" class="foh-dock-body" style="display:${isCoOpen ? 'block' : 'none'};"></div>
</div>
`;
if (isCoOpen && typeof mountCashOutFormIn === 'function') {
mountCashOutFormIn('home');
}
}
const veggieCatalog = departmentCatalogs['foh-veggies'] || [];
const currentVeggieOrder = deptOrdersState['foh-veggies'] || {};
const veggieOrderKeys = Object.keys(currentVeggieOrder);
const isVeggiesOpen = Boolean(cashierHomeVeggiesExpanded || veggieOrderKeys.length > 0);
let veggieBodyHtml = '';
if (isVeggiesOpen) {
const veggieGridHtml = veggieCatalog.map(item => {
const recent = (typeof findActiveOpenOrderForItem === 'function') ? findActiveOpenOrderForItem(item.name) : recentlyOrderedItems[item.name];
const isConfirmedOrd = recent && (recent.status === 'ordered' || recent.status === 'partial_ordered');
const recentPill = recent
? `<span class="${isConfirmedOrd ? 'ordered-confirmed-pill-flag' : 'requested-pill-flag'}">${isConfirmedOrd ? (currentLang === 'es' ? 'Pedido' : 'Ordered') : (currentLang === 'es' ? 'Solicitado' : 'Requested')}</span>`
: '';
const inCartQty = currentVeggieOrder[item.name] ? currentVeggieOrder[item.name].qty : 0;
const countDisplay = inCartQty > 0 ? 'inline-block' : 'none';
return `
<div class="icon-btn" onclick="addCashierHomeVeggieItem('${item.id}', '${item.name.replace(/'/g, "\'")}', '${item.unit}', this)" style="min-height: 58px; padding: 9px 6px;">
${recentPill}
<span class="icon-emoji" style="font-size:19px;">${getCatalogIconDisplay(item)}</span>
<span class="icon-label" style="font-size:11px;">${tItem(item.name)}</span>
<span class="btn-counter" style="position:absolute; top:-5px; right:-5px; display:${countDisplay};">+${inCartQty}</span>
</div>
`;
}).join('');
let veggieQueuedRowsHtml = '';
if (veggieOrderKeys.length > 0) {
const rowsList = veggieOrderKeys.map(name => {
const entry = currentVeggieOrder[name];
const escaped = name.replace(/'/g, "\'");
return `
<div style="display:flex; justify-content:space-between; align-items:center; padding:7px 10px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; margin-bottom:6px;">
<div>
<span style="font-size:13px; font-weight:700; color:var(--text-main);">${cleanQueuedItemLabel(name)}</span>
<span style="font-size:11.5px; font-weight:700; color:var(--text-muted); margin-left:6px; font-variant-numeric:tabular-nums;">(${formatOrderQtyTotalLabel(entry.qty, entry.unit)})</span>
</div>
<div style="display:flex; align-items:center; gap:6px;">
<div class="stepper" style="height:28px; margin-right:0;">
<button type="button" class="step-btn" style="width:28px; height:28px; font-size:15px;" onclick="updateCashierHomeVeggieQty('${escaped}', -1)">-</button>
<div class="step-val" style="width:24px; font-size:13px;">${entry.qty}</div>
<button type="button" class="step-btn" style="width:28px; height:28px; font-size:15px;" onclick="updateCashierHomeVeggieQty('${escaped}', 1)">+</button>
</div>
<button type="button" class="trash-btn" style="width:28px; height:28px; font-size:13px;" onclick="removeCashierHomeVeggieItem('${escaped}')">✕</button>
</div>
</div>
`;
}).join('');
veggieQueuedRowsHtml = `
<div style="margin-top: 11px; padding-top: 11px; border-top: 1px solid var(--card-border);">
<div style="font-size: 10.5px; font-weight: 800; color: var(--brand-teal); text-transform: uppercase; margin-bottom: 6px;">
${currentLang === 'es' ? `Lista para Enviar (${veggieOrderKeys.length})` : `Queued Request (${veggieOrderKeys.length})`}
</div>
${rowsList}
<textarea id="cashier-home-veggie-notes" class="notes-box" style="min-height: 48px; margin-top: 6px; margin-bottom: 9px; font-size: 12.5px; padding: 8px 10px;" placeholder="${currentLang === 'es' ? 'Nota opcional (ej. falta cilantro en refri)...' : 'Optional note (e.g. low on retail cilantro)...'}"></textarea>
<button type="button" onclick="submitCashierHomeVeggieOrder()" class="btn btn-green" style="width: 100%; padding: 10px; border-radius: 9px; font-size: 12.5px; text-transform:none; letter-spacing:0;">
${currentLang === 'es' ? 'Enviar Pedido de Verduras / Refri ✓' : 'Submit Veggie & Fridge Request ✓'}
</button>
</div>
`;
}
veggieBodyHtml = `
<div class="foh-dock-body">
<div class="icon-grid" style="margin-bottom: 2px;">${veggieGridHtml}</div>
${veggieQueuedRowsHtml}
</div>
`;
}
veggieCardEl.innerHTML = `
<div class="foh-dock-card ${isVeggiesOpen ? 'is-open' : ''}" style="border-left: 3.5px solid ${veggieOrderKeys.length > 0 ? 'var(--brand-teal)' : 'var(--card-border)'};">
<button type="button" class="foh-dock-header" onclick="toggleCashierHomeVeggiesExpand()">
<div class="foh-dock-left">
<div class="foh-dock-icon" style="${veggieOrderKeys.length > 0 ? 'color:var(--brand-teal);' : ''}">${FOH_DOCK_SVG.veggies}</div>
<div style="min-width:0;">
<div class="foh-dock-title">
<span>${currentLang === 'es' ? 'Pedido de Verduras y Refri' : 'Veggie & Fridge Order'}</span>
${veggieOrderKeys.length > 0 ? `<span class="exp-pill exp-pill-soon">${veggieOrderKeys.length} ${currentLang === 'es' ? 'en lista' : 'queued'}</span>` : ''}
</div>
<div class="foh-dock-sub">${currentLang === 'es' ? 'Toca para pedir verduras frescas, poblanos y tortillas' : 'Tap to request fresh produce, poblanos & tortillas'}</div>
</div>
</div>
<div class="foh-dock-right">
<span class="foh-dock-chevron">${FOH_DOCK_SVG.chevron}</span>
</div>
</button>
${veggieBodyHtml}
</div>
`;
const suppliesCardEl = document.getElementById('cashier-home-supplies-card');
if (suppliesCardEl) {
const fohQueuedCnt = Object.keys(deptOrdersState['foh-single'] || {}).length;
const bohQueuedCnt = Object.keys(deptOrdersState['boh-single'] || {}).length;
const totalSupQueued = fohQueuedCnt + bohQueuedCnt;
suppliesCardEl.innerHTML = `
<div class="foh-dock-card" style="border-left: 3.5px solid ${totalSupQueued > 0 ? 'var(--brand-teal)' : 'var(--card-border)'};">
<div class="foh-dock-header" style="cursor:default;">
<div class="foh-dock-left">
<div class="foh-dock-icon" style="${totalSupQueued > 0 ? 'color:var(--brand-teal);' : ''}">
<svg viewBox="0 0 24 24"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 12l10 5 10-5"/><path d="M2 17l10 5 10-5"/></svg>
</div>
<div style="min-width:0;">
<div class="foh-dock-title">
<span>${currentLang === 'es' ? 'Pedir Insumos (FOH y BOH)' : 'Order Supplies (FOH & BOH)'}</span>
${totalSupQueued > 0 ? `<span class="exp-pill exp-pill-soon">${totalSupQueued} ${currentLang === 'es' ? 'en lista' : 'queued'}</span>` : ''}
</div>
<div class="foh-dock-sub">${currentLang === 'es' ? 'Bolsas, rollos POS, contenedores de cocina y desechables' : 'Store bags, POS rolls, kitchen containers & disposables'}</div>
</div>
</div>
<div class="foh-dock-right" style="gap:6px;">
<button type="button" onclick="openSuppliesOrderView('foh-single', 'order')" style="padding:6px 11px; border-radius:8px; border:1px solid var(--card-border); background:var(--bg-layer-2); color:var(--text-main); font-size:11.5px; font-weight:800; cursor:pointer; white-space:nowrap;">${currentLang === 'es' ? 'FOH Tienda' : 'FOH Supplies'}${fohQueuedCnt > 0 ? ' (' + fohQueuedCnt + ')' : ''}</button>
<button type="button" onclick="openSuppliesOrderView('boh-single', 'order')" style="padding:6px 11px; border-radius:8px; border:1px solid rgba(235,76,75,0.35); background:rgba(235,76,75,0.10); color:var(--brand-red); font-size:11.5px; font-weight:800; cursor:pointer; white-space:nowrap;">${currentLang === 'es' ? 'BOH Cocina' : 'BOH Supplies'}${bohQueuedCnt > 0 ? ' (' + bohQueuedCnt + ')' : ''}</button>
</div>
</div>
</div>
`;
}
if (typeof renderCashierHomeExpirationCard === 'function') renderCashierHomeExpirationCard();
let myShiftsCount = 0;
let todayShiftBadge = currentLang === 'es' ? 'Hoy: Libre' : 'Today: Off';
const personalRowsHtml = (currentSchedule || []).map(dayObj => {
const isToday = dayObj.day === todayName;
let myTimes = [];
const amTimeDisp = (dayObj.am_time || '11:30 AM - 4:30 PM').replace(' - ', ' – ');
const pmTimeDisp = (dayObj.pm_time || '4:30 PM - 8:30 PM').replace(' - ', ' – ');
if (dayObj.am_cashier === userName) {
myTimes.push({ role: currentLang === 'es' ? 'Mañana' : 'Opening', time: amTimeDisp });
}
if (dayObj.pm_cashier === userName) {
myTimes.push({ role: currentLang === 'es' ? 'Tarde' : 'Closing', time: pmTimeDisp });
}
if (Array.isArray(dayObj.extra_shifts)) {
dayObj.extra_shifts.forEach(es => {
if (es.name === userName) {
myTimes.push({ role: currentLang === 'es' ? 'Apoyo' : 'Support', time: es.time });
}
});
}
if (myTimes.length > 0) myShiftsCount += myTimes.length;
if (isToday && myTimes.length > 0) {
todayShiftBadge = `${currentLang === 'es' ? 'Hoy:' : 'Today:'} ${myTimes.map(m => m.time).join(', ')}`;
}
const dayLabel = currentLang === 'es' ? (dayNamesEs[dayObj.day] || dayObj.day) : dayObj.day;
const todayTag = isToday
? `<span style="font-size:9.5px; font-weight:800; background:${hexToRgba(userCol, 0.16)}; color:${userCol}; border:1px solid ${userCol}; padding:1px 6px; border-radius:999px; margin-left:6px; text-transform:uppercase;">${currentLang === 'es' ? 'Hoy' : 'Today'}</span>`
: '';
const shiftPills = myTimes.length > 0
? myTimes.map(m => `
<div style="display:inline-flex; align-items:center; gap:6px; background:${hexToRgba(userCol, 0.12)}; border:1px solid ${hexToRgba(userCol, 0.55)}; padding:3px 9px; border-radius:7px; font-size:11.5px; font-weight:700; color:var(--text-main);">
<span>${m.time}</span>
<span style="font-size:10px; color:var(--text-muted); font-weight:600;">· ${m.role}</span>
</div>
            `).join(' ')
: `<span style="font-size:11.5px; color:var(--text-muted);">${currentLang === 'es' ? 'Libre' : 'Off'}</span>`;
return `
<div style="display:flex; justify-content:space-between; align-items:center; padding:8px 11px; border-radius:9px; margin-bottom:5px; background:${isToday ? 'var(--bg-layer-2)' : 'var(--bg-dark)'}; border:1px solid ${isToday ? userCol : 'var(--card-border)'}; gap:8px; flex-wrap:wrap;">
<div style="font-size:12.5px; font-weight:${isToday ? '800' : '600'}; color:var(--text-main); display:flex; align-items:center;">
<span>${dayLabel}</span>
${todayTag}
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
${shiftPills}
</div>
</div>
`;
}).join('');
const isSchedOpen = Boolean(cashierHomeScheduleExpanded);
const schedBodyHtml = isSchedOpen ? `
<div class="foh-dock-body">
${personalRowsHtml}
<div style="margin-top:8px; text-align:right;">
<button type="button" onclick="switchView('schedule')" style="background:none; border:none; color:var(--brand-teal); font-size:11.5px; font-weight:700; cursor:pointer;">
${currentLang === 'es' ? 'Ver horario completo del equipo ➔' : 'View full team schedule ➔'}
</button>
</div>
</div>
      ` : '';
schedCardEl.innerHTML = `
<div class="foh-dock-card ${isSchedOpen ? 'is-open' : ''}" style="border-left: 3.5px solid var(--card-border);">
<button type="button" class="foh-dock-header" onclick="toggleCashierHomeScheduleExpand()">
<div class="foh-dock-left">
<div class="foh-dock-icon">${FOH_DOCK_SVG.schedule}</div>
<div style="min-width:0;">
<div class="foh-dock-title">
<span>${currentLang === 'es' ? 'Mis Turnos' : 'My Shift Schedule'}</span>
<span class="foh-shift-chip" style="color:${userCol}; border-color:${hexToRgba(userCol, 0.5)};">${todayShiftBadge}</span>
</div>
<div class="foh-dock-sub">${currentLang === 'es' ? `${myShiftsCount} turnos esta semana · Toca para ver fechas` : `${myShiftsCount} shifts this week · Tap to view dates`}</div>
</div>
</div>
<div class="foh-dock-right">
<span class="foh-dock-chevron">${FOH_DOCK_SVG.chevron}</span>
</div>
</button>
${schedBodyHtml}
</div>
`;
}
function startNewSession() {
activeOrderMeats = {};
activeAutoVeggies = {};
activeManualVeggies = {};
bundleTally = { verde_cruda: 0, verde_classica: 0, roja_picosa: 0, salsa_roja: 0 };
singleTally = {};
['verde_cruda', 'verde_classica', 'roja_picosa', 'salsa_roja'].forEach(id => {
const el = document.getElementById('counter-' + id);
if (el) el.style.display = 'none';
});
document.querySelectorAll('[id^="counter-single-"], [id^="counter-meat-"]').forEach(el => el.style.display = 'none');
meatQuickTally = {};
const qmBody = document.getElementById('quick-add-meats-body');
const qmCard = document.getElementById('quick-add-meats-card');
if (qmBody) qmBody.style.display = 'none';
if (qmCard) qmCard.classList.remove('is-open');
initCount();
switchView('count');
}
function goToManualOrder() {
activeOrderMeats = {};
activeAutoVeggies = {};
activeManualVeggies = {};
renderMeatList();
renderAutoVeggieList();
renderVeggieList();
switchView('order');
}
function initCount() {
const container = document.getElementById('proteins-container');
if (!container) return;
container.innerHTML = '';
const sessionContainer = document.getElementById('session-history');
if (sessionContainer) {
const timeStr = new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
sessionContainer.innerHTML = `<span class="session-badge active-session">Count #${sessionHistory.length + 1} • ${timeStr} (${currentLoggedInUser})</span>`;
}
if (hasOrderedToday) {
showTopToast({
title: currentLang === 'es' ? 'Aviso de Pedido' : 'Order Notice',
message: currentLang === 'es'
? 'Ya se envió un pedido durante un conteo anterior hoy.'
: 'An order has already been sent during a previous count today.',
variant: 'amber',
durationMs: 4200,
sticky: false
});
}
let lastGroup = null;
const groupSectionTitles = {
protein: currentLang === 'es' ? '1. Proteínas Principales (7 Guisos — Litros)' : '1. Main Proteins (7 Stews — Liters)',
beans: currentLang === 'es' ? '2. Frijoles (Refritos y Picantes — Litros)' : '2. Beans (Refried & Spicy Beans — Liters)',
rice: currentLang === 'es' ? '3. Arroz Mexicano (Litros)' : '3. Mexican Rice (Liters)',
tamales: currentLang === 'es' ? '4. Tamales Rojos de Res y Verdes de Pollo (1 – 20 Piezas c/u)' : '4. Red Beef & Green Chicken Tamales (1 – 20 Pieces Each)'
};
proteins.forEach(p => {
const grp = p.group || 'protein';
const maxVal = p.maxCount || 10;
const unitLbl = p.unitLabel || 'L';
if (grp !== lastGroup) {
lastGroup = grp;
container.innerHTML += `
<div class="count-group-divider" style="margin: ${grp === 'protein' ? '4px 0 10px 0' : '22px 0 10px 0'}; padding-top: ${grp === 'protein' ? '0' : '14px'}; border-top: ${grp === 'protein' ? 'none' : '2px solid var(--card-border)'}; display: flex; justify-content: space-between; align-items: center;">
<span style="font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: var(--brand-teal);">${groupSectionTitles[grp]}</span>
</div>
`;
}
if (countState[p.id] === undefined) countState[p.id] = null;
const openDefOrd = (p.defaultOrder && typeof findActiveOpenOrderForItem === 'function') ? findActiveOpenOrderForItem(p.defaultOrder.item) : null;
let orderedStamp = null;
let itemOrderState = 'requested';
if (openDefOrd) {
orderedStamp = `${openDefOrd.time || openDefOrd.dateKey} (${openDefOrd.staff})`;
itemOrderState = openDefOrd.status || 'requested';
}
const previouslyOrdered = Boolean(orderedStamp);
if (previouslyOrdered) {
orderToggles[p.id] = false;
} else if (countState[p.id] === null || countState[p.id] > p.thresholdAmber) {
orderToggles[p.id] = true;
} else {
orderToggles[p.id] = true;
}
const defaultToggleText = orderToggles[p.id] ? '(ON)' : '(OFF)';
const defaultToggleColor = orderToggles[p.id] ? 'var(--green-zone)' : 'var(--text-muted)';
const defaultCheckedAttr = orderToggles[p.id] ? 'checked' : '';
const isConfirmedOrdered = itemOrderState === 'ordered';
const pillColor = isConfirmedOrdered ? '#38BDF8' : 'var(--amber-zone)';
const pillBg = isConfirmedOrdered ? 'rgba(56, 189, 248, 0.18)' : 'rgba(255, 160, 0, 0.2)';
const pillLabel = isConfirmedOrdered
? (currentLang === 'es' ? 'Pedido Confirmado' : 'Ordered')
: (currentLang === 'es' ? 'Solicitado' : 'Requested');
const orderStatusText = previouslyOrdered ? `<span data-tip="${isConfirmedOrdered ? 'Admin has placed this order with the supplier' : 'Staff requested this item — awaiting Admin order confirmation'}" style="background: ${pillBg}; border: 1px solid ${pillColor}; color: ${pillColor}; font-size: 9.5px; font-weight: 700; padding: 2px 6px; border-radius: 5px; text-transform: uppercase; white-space: nowrap; display: inline-flex; align-items: center; line-height: 1.2;">${pillLabel} • ${orderedStamp}</span>` : '';
const cardOrderedStyle = '';
let html = `<div class="protein-card" id="card-${p.id}" style="${cardOrderedStyle}">
<div class="protein-header" style="display: flex; flex-direction: column; align-items: stretch; gap: 6px; margin-bottom: 12px;">
<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: nowrap;">
<div class="protein-name" style="font-size: 16px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
${tItem(p.name)}
</div>
${!previouslyOrdered ? `
<div data-tip="Auto-Generate Order when at or below Par ${p.thresholdAmber} ${unitLbl}" style="font-size: 10.5px; font-weight: 600; color: var(--text-muted); display: inline-flex; align-items: center; gap: 4px; background: var(--bg-layer-2); padding: 3px 7px; border-radius: 7px; border: 1px solid var(--card-border); white-space: nowrap; flex-shrink: 0; margin-left: auto;">
<span>Par ${p.thresholdAmber}${unitLbl}</span>
<span id="lbl-${p.id}" style="color: ${defaultToggleColor}; font-weight: 800; font-size: 10px;">${defaultToggleText}</span>
<label class="toggle-switch" style="transform: scale(0.72); margin: 0 -3px 0 0;">
<input type="checkbox" ${defaultCheckedAttr} onchange="orderToggles['${p.id}'] = this.checked; let lbl = document.getElementById('lbl-${p.id}'); lbl.innerText = this.checked ? '(ON)' : '(OFF)'; lbl.style.color = this.checked ? 'var(--green-zone)' : 'var(--text-muted)';">
<span class="slider"></span>
</label>
</div>` : ''}
</div>
${previouslyOrdered ? `
<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: nowrap;">
${orderStatusText}
<div data-tip="Auto-Generate Order when at or below Par ${p.thresholdAmber} ${unitLbl}" style="font-size: 10.5px; font-weight: 600; color: var(--text-muted); display: inline-flex; align-items: center; gap: 4px; background: var(--bg-layer-2); padding: 3px 7px; border-radius: 7px; border: 1px solid var(--card-border); white-space: nowrap; flex-shrink: 0; margin-left: auto;">
<span>Par ${p.thresholdAmber}${unitLbl}</span>
<span id="lbl-${p.id}" style="color: ${defaultToggleColor}; font-weight: 800; font-size: 10px;">${defaultToggleText}</span>
<label class="toggle-switch" style="transform: scale(0.72); margin: 0 -3px 0 0;">
<input type="checkbox" ${defaultCheckedAttr} onchange="orderToggles['${p.id}'] = this.checked; let lbl = document.getElementById('lbl-${p.id}'); lbl.innerText = this.checked ? '(ON)' : '(OFF)'; lbl.style.color = this.checked ? 'var(--green-zone)' : 'var(--text-muted)';">
<span class="slider"></span>
</label>
</div>
</div>` : ''}
</div><div class="number-grid">`;
for (let i = 1; i <= maxVal; i++) {
html += `<button class="num-btn" id="btn-${p.id}-${i}" onclick="selectNum('${p.id}', ${i})">${i}</button>`;
}
const ckInfo = (typeof getActiveCookingForProtein === 'function') ? getActiveCookingForProtein(p.id) : null;
const cookPresets = (grp === 'tamales') ? [6, 10, 15, 20] : [2, 4, 6, 8, 10];
const cookPresetBtns = cookPresets.map(q => {
const isSel = ckInfo && Number(ckInfo.qty) === q;
return `<button type="button" onclick="setProteinCookingQty('${p.id}', ${q})" style="padding:5px 9px; border-radius:7px; font-size:11.5px; font-weight:800; cursor:pointer; background:${isSel ? '#0284C7' : 'var(--bg-dark)'}; color:${isSel ? '#FFFFFF' : 'var(--text-main)'}; border:1px solid ${isSel ? '#38BDF8' : 'var(--card-border)'};">+${q}${unitLbl}</button>`;
}).join('');
const cookBarHtml = `
<div id="cook-bar-${p.id}" style="margin-top:10px; padding-top:9px; border-top:1px solid var(--separator-color);">
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
<div id="cook-status-${p.id}" style="font-size:11.5px; font-weight:700; color:${ckInfo ? '#38BDF8' : 'var(--text-muted)'};">
${ckInfo
  ? `● ${currentLang === 'es' ? 'Cocinando' : 'Cooking'} <strong>+${ckInfo.qty} ${unitLbl}</strong> <span style="font-weight:500; color:var(--text-muted);">(${currentLang === 'es' ? 'hasta mañana' : 'until tomorrow'})</span>`
  : (currentLang === 'es' ? '¿Cocinando lote nuevo?' : 'Currently cooking a batch?')}
</div>
<div style="display:flex; align-items:center; gap:5px;">
${ckInfo ? `<button type="button" onclick="clearProteinCooking('${p.id}', 'manual')" class="co-subtle-toggle-btn" style="font-size:10.5px; padding:3px 8px;">${currentLang === 'es' ? 'Listo / Quitar' : 'Clear'}</button>` : ''}
<button type="button" onclick="toggleCountCookingDrawer('${p.id}')" class="co-subtle-toggle-btn" style="font-size:11px; padding:4px 10px; ${ckInfo ? 'border-color:#38BDF8; color:#38BDF8;' : ''}">
${ckInfo ? (currentLang === 'es' ? 'Editar' : 'Edit Qty') : (currentLang === 'es' ? '+ Cocinando' : '+ Cooking')}
</button>
</div>
</div>
<div id="cook-drawer-${p.id}" style="display:none; margin-top:8px; padding:8px 10px; background:var(--bg-layer-2); border:1px solid var(--card-border); border-radius:9px;">
<div style="font-size:10.5px; color:var(--text-muted); margin-bottom:6px;">${currentLang === 'es' ? `Selecciona cuántos ${unitLbl} se están cocinando:` : `Tap how many ${unitLbl} are cooking now:`}</div>
<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
${cookPresetBtns}
<button type="button" onclick="promptCustomCookingQty('${p.id}')" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:700; cursor:pointer; background:var(--bg-dark); color:var(--text-secondary); border:1px dashed var(--card-border);">${currentLang === 'es' ? 'Otro...' : 'Custom...'}</button>
</div>
</div>
</div>`;
html += `<button class="num-btn zero-btn" id="btn-${p.id}-0" onclick="selectNum('${p.id}', 0)">0 (Empty)</button></div>${cookBarHtml}</div>`;
container.innerHTML += html;
if (countState[p.id] !== null) {
selectNum(p.id, countState[p.id], true);
}
});
}
function recordKitchenStockSnapshot(sourceTag) {
if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) return;
const now = Date.now();
const dateKey = getLocalDateKey();
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const staffName = currentLoggedInUser || 'Staff';
const levelsCopy = {};
(proteins || []).forEach(p => {
const v = countState[p.id];
if (v !== null && v !== undefined && !isNaN(Number(v))) {
levelsCopy[p.id] = Number(v);
}
});
if (Object.keys(levelsCopy).length === 0) return;
if (!Array.isArray(kitchenStockHistory)) kitchenStockHistory = [];
const lastSnap = kitchenStockHistory.length > 0 ? kitchenStockHistory[kitchenStockHistory.length - 1] : null;
const withinWindow = lastSnap && lastSnap.dateKey === dateKey && lastSnap.staff === staffName && (now - Number(lastSnap.ts || 0)) < (35 * 60 * 1000);
if (withinWindow) {
lastSnap.levels = levelsCopy;
lastSnap.time = timeStr;
lastSnap.ts = now;
lastSnap.updatedAt = now;
if (sourceTag === 'submit') lastSnap.submitted = true;
} else {
kitchenStockHistory.push({
id: 'ksh_' + dateKey + '_' + now,
dateKey: dateKey,
time: timeStr,
ts: now,
createdAt: now,
updatedAt: now,
staff: staffName,
submitted: sourceTag === 'submit',
levels: levelsCopy
});
if (kitchenStockHistory.length > 250) {
kitchenStockHistory = kitchenStockHistory.slice(-250);
}
}
}

function selectNum(pId, val, silentInit = false) {
const _prevVal = countState[pId];
countState[pId] = val;
if (!silentInit && _prevVal !== null && _prevVal !== undefined && val !== null && val !== undefined) {
const _pNum = Number(_prevVal);
const _nNum = Number(val);
if (_nNum > _pNum) {
proteinPrepMeta[pId] = {
dateKey: getLocalDateKey(),
dateLabel: new Date().toLocaleDateString([], { month: 'short', day: 'numeric' }),
fromVal: _pNum,
toVal: _nNum,
staff: currentLoggedInUser || 'Staff',
ts: Date.now()
};
} else if (_nNum < _pNum && proteinPrepMeta[pId] && _nNum < Number(proteinPrepMeta[pId].toVal || 0)) {
delete proteinPrepMeta[pId];
}
}
const p = proteins.find(x => x.id === pId);
const maxVal = (p && p.maxCount) ? p.maxCount : 10;
const unitLbl = (p && p.unitLabel) ? p.unitLabel : 'L';
const valDiv = document.getElementById(`val-${pId}`);
if (valDiv) valDiv.innerText = val + ' ' + unitLbl;
if (p && val > p.thresholdAmber) meatOrderedInSession[pId] = null;
for (let i = 0; i <= maxVal; i++) {
const btn = document.getElementById(`btn-${pId}-${i}`);
if (btn) btn.classList.remove('sel-red', 'sel-amber', 'sel-green');
}
const targetBtn = document.getElementById(`btn-${pId}-${val}`);
if (targetBtn) {
let statusClass = val <= p.thresholdRed ? 'sel-red' : (val <= p.thresholdAmber ? 'sel-amber' : 'sel-green');
if (val === 0) statusClass = 'sel-red';
targetBtn.classList.add(statusClass);
}
const card = document.getElementById(`card-${pId}`);
if (card) {
card.classList.remove('status-red', 'status-amber', 'status-green');
if (val <= p.thresholdRed) card.classList.add('status-red');
else if (val <= p.thresholdAmber) card.classList.add('status-amber');
else card.classList.add('status-green');
}
if (silentInit) return;
const _tapNow = Date.now();
countStateUpdatedAt = _tapNow;
countItemUpdatedAt[pId] = _tapNow;
countUpdatedByRole = getUserRoleType(currentLoggedInUser);
lastLevelTimestamp = `${new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})} (${currentLoggedInUser})`;
if (p && typeof triggerAdminNotificationAlert === 'function') {
  const dayTag = getLocalDateKey();
  window._notifiedStockAlerts = window._notifiedStockAlerts || {};
  const unitLbl2 = p.unitLabel || 'L';
  if (val === 0) {
    const emptyKey = `empty_${dayTag}_${p.id}`;
    if (!window._notifiedStockAlerts[emptyKey]) {
      window._notifiedStockAlerts[emptyKey] = true;
      triggerAdminNotificationAlert('stock_empty', {
        title: `${p.name} Ran Out (0 ${unitLbl2})`,
        staff: currentLoggedInUser || 'Staff',
        proteinId: p.id,
        summary: `${p.name} dropped to 0 ${unitLbl2} (Par: ${p.thresholdAmber} ${unitLbl2}).`
      });
    }
  } else if (val <= p.thresholdRed) {
    const redKey = `red_${dayTag}_${p.id}`;
    if (!window._notifiedStockAlerts[redKey]) {
      window._notifiedStockAlerts[redKey] = true;
      triggerAdminNotificationAlert('stock_red', {
        title: `${p.name} Entered Red Zone (${val} ${unitLbl2})`,
        staff: currentLoggedInUser || 'Staff',
        proteinId: p.id,
        summary: `${p.name} hit Red level (${val} ${unitLbl2}, Red ≤ ${p.thresholdRed} ${unitLbl2}).`
      });
    }
  }
}
if (typeof checkAutoClearCookingOnCountIncrease === 'function') {
checkAutoClearCookingOnCountIncrease(pId, val);
}
recordKitchenStockSnapshot('count_tap');
saveSombrerosState();
}
function appendCloudAuditLog(actionName, entryObj) {
if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) return;
if (isRunningInsideGoogleAppsScript()) {
try {
if (actionName === 'appendKitchenCountLog') {
google.script.run.appendKitchenCountLog(entryObj);
} else if (actionName === 'appendOrderLog') {
google.script.run.appendOrderLog(entryObj);
}
} catch (e) {}
} else if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify({ action: actionName, entry: entryObj })
}).catch(() => {});
}
}
function generateOrder() {
recordKitchenStockSnapshot('submit');
if (typeof recordImmutableManualEntry === 'function') {
const _cntSummary = (proteins || []).map(p => tItem(p.name) + ': ' + (countState[p.id] !== null && countState[p.id] !== undefined ? countState[p.id] + (p.unitLabel || 'L') : '-')).join(', ');
recordImmutableManualEntry('stock_counts', 'daily_count_submitted', _cntSummary, { countState: JSON.parse(JSON.stringify(countState || {})) });
}
saveSombrerosState(true);
appendCloudAuditLog('appendKitchenCountLog', {
id: 'cnt_' + Date.now(),
dateKey: getLocalDateKey(),
time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
staff: currentLoggedInUser || 'Staff',
role: getUserRoleType(currentLoggedInUser),
countState: JSON.parse(JSON.stringify(countState || {}))
});
activeOrderMeats = {};
activeAutoVeggies = {};
proteins.forEach(p => {
if (countState[p.id] !== null && countState[p.id] <= p.thresholdAmber && orderToggles[p.id]) {
if (!activeOrderMeats[p.defaultOrder.item]) {
activeOrderMeats[p.defaultOrder.item] = { qty: 0, unit: p.defaultOrder.unit };
}
activeOrderMeats[p.defaultOrder.item].qty += p.defaultOrder.qty;
if (p.defaultVeggies) {
for (const [vName, vData] of Object.entries(p.defaultVeggies)) {
if (!activeAutoVeggies[vName]) {
activeAutoVeggies[vName] = { qty: 0, unit: vData.unit };
}
activeAutoVeggies[vName].qty += vData.qty;
}
}
}
});
renderMeatList();
renderAutoVeggieList();
renderVeggieList();
switchView('order');
}
function renderMeatList() {
const list = document.getElementById('auto-meat-list');
if (!list) return;
list.innerHTML = '';
Object.keys(activeOrderMeats).forEach(key => {
const item = activeOrderMeats[key];
list.innerHTML += createRowHTML(key, item.qty, item.unit, 'activeOrderMeats');
});
if (list.innerHTML === '') list.innerHTML = '<div style="color:var(--text-muted); font-size:13px;">Stock levels optimal, no meat or dry good orders triggered.</div>';
}
function renderAutoVeggieList() {
const list = document.getElementById('auto-veggie-list');
if (!list) return;
list.innerHTML = '';
Object.keys(activeAutoVeggies).forEach(key => {
const item = activeAutoVeggies[key];
list.innerHTML += createRowHTML(key, item.qty, item.unit, 'activeAutoVeggies');
});
if (list.innerHTML === '') list.innerHTML = '<div style="color:var(--text-muted); font-size:13px;">No automated veggies required.</div>';
}
function highlightKitchenOrderedButtons() {
document.querySelectorAll('#view-order .icon-btn[onclick*="addSingleExtraWithAnim"]').forEach(btn => {
const onclickAttr = btn.getAttribute('onclick') || '';
const m = onclickAttr.match(/addSingleExtraWithAnim\('([^']+)'/);
if (!m) return;
const itemName = m[1];
const existingFlag = btn.querySelector('.ordered-pill-flag, .requested-pill-flag, .ordered-confirmed-pill-flag');
const rec = (typeof findActiveOpenOrderForItem === 'function') ? findActiveOpenOrderForItem(itemName) : recentlyOrderedItems[itemName];
if (rec) {
const isConfirmed = rec.status === 'ordered';
btn.style.borderColor = '';
const flagText = isConfirmed ? (currentLang === 'es' ? 'Pedido' : 'Ordered') : (currentLang === 'es' ? 'Solicitado' : 'Requested');
const flagClass = isConfirmed ? 'ordered-confirmed-pill-flag' : 'requested-pill-flag';
if (!existingFlag) {
const flag = document.createElement('span');
flag.className = flagClass;
flag.innerText = flagText;
btn.prepend(flag);
} else {
existingFlag.className = flagClass;
existingFlag.innerText = flagText;
}
} else {
btn.style.borderColor = '';
if (existingFlag) existingFlag.remove();
}
});
}
function renderVeggieList() {
highlightKitchenOrderedButtons();
const list = document.getElementById('manual-veggie-list');
if (!list) return;
list.innerHTML = '';
Object.keys(activeManualVeggies).forEach(key => {
const item = activeManualVeggies[key];
list.innerHTML += createRowHTML(key, item.qty, item.unit, 'activeManualVeggies');
});
if (list.innerHTML === '') list.innerHTML = '<div style="color:var(--text-muted); font-size:13px;">No extra veggies added yet.</div>';
}
const sleekOutlineIcons = {
box: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
produce: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/></svg>',
meat: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="10" rx="8" ry="5"/><path d="M4 10v4c0 2.76 3.58 5 8 5s8-2.24 8-5v-4"/><circle cx="15" cy="9.5" r="1.5"/></svg>',
bag: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>',
receipt: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M8 10h8"/><path d="M8 14h4"/></svg>',
utensils: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>',
jar: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="15" rx="2"/><path d="M8 3h8"/><path d="M6 11h12"/></svg>',
grain: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1Z"/><path d="M8 8V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v3"/></svg>',
cleaning: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/></svg>',
plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
deliCylinder: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:inline-block; vertical-align:middle;"><path d="M5.5 7.5L6.8 18.8C6.95 20.1 9.2 21 12 21C14.8 21 17.05 20.1 17.2 18.8L18.5 7.5" fill="rgba(186,230,253,0.22)" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><ellipse cx="12" cy="6.2" rx="7.2" ry="2.5" fill="rgba(224,242,254,0.30)" stroke="currentColor" stroke-width="1.6"/><path d="M4.8 6.2V7.6C4.8 9 8 10.1 12 10.1C16 10.1 19.2 9 19.2 7.6V6.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M8.6 11.4L9.2 18.2" stroke="rgba(255,255,255,0.55)" stroke-width="1.3" stroke-linecap="round"/></svg>'
};
function getSleekOutlineSvgForName(name) {
const lower = (name || '').toLowerCase();
if (lower.includes('add extra') || lower.includes('➕')) return sleekOutlineIcons.plus;
if (lower.includes('protein to go') || lower.includes('deli container') || (lower.includes('500ml') && lower.includes('container'))) return sleekOutlineIcons.deliCylinder;
if (lower.includes('beef') || lower.includes('pork') || lower.includes('chicken') || lower.includes('birria') || lower.includes('carnitas') || lower.includes('chorizo')) return sleekOutlineIcons.meat;
if (lower.includes('bag') || lower.includes('bolsa') || lower.includes('ziploc')) return sleekOutlineIcons.bag;
if (lower.includes('roll') || lower.includes('label') || lower.includes('sticker') || lower.includes('paper') || lower.includes('envelope') || lower.includes('tape') || lower.includes('pen') || lower.includes('marker')) return sleekOutlineIcons.receipt;
if (lower.includes('fork') || lower.includes('knife') || lower.includes('knives') || lower.includes('spoon') || lower.includes('plate') || lower.includes('napkin')) return sleekOutlineIcons.utensils;
if (lower.includes('jar') || lower.includes('cup') || lower.includes('horchata') || lower.includes('salsa') || lower.includes('oil') || lower.includes('aceite') || lower.includes('knorr') || lower.includes('pure') || lower.includes('cream') || lower.includes('mole')) return sleekOutlineIcons.jar;
if (lower.includes('baking') || lower.includes('powder') || lower.includes('bean') || lower.includes('rice') || lower.includes('salt') || lower.includes('chip') || lower.includes('tortilla') || lower.includes('corn')) return sleekOutlineIcons.grain;
if (lower.includes('cloth') || lower.includes('trapo') || lower.includes('bleach') || lower.includes('cloro') || lower.includes('fabuloso') || lower.includes('towel') || lower.includes('soap') || lower.includes('toilet') || lower.includes('harpic') || lower.includes('glove')) return sleekOutlineIcons.cleaning;
if (lower.includes('banana') || lower.includes('leaf') || lower.includes('leaves') || lower.includes('onion') || lower.includes('tomato') || lower.includes('tomatillo') || lower.includes('cilantro') || lower.includes('lime') || lower.includes('jalape') || lower.includes('serrano') || lower.includes('chile') || lower.includes('poblano') || lower.includes('garlic') || lower.includes('avocado') || lower.includes('mushroom')) return sleekOutlineIcons.produce;
return sleekOutlineIcons.box;
}
function getCatalogIconDisplay(item) {
const lowerName = String((item && item.name) || '').toLowerCase();
if (item && (item.id === 'bs-deli-togo' || item.emoji === 'cyl-deli' || lowerName.includes('protein to go') || (lowerName.includes('500ml') && lowerName.includes('container')))) {
return sleekOutlineIcons.deliCylinder;
}
if (document.body.classList.contains('studio-shell')) {
return getSleekOutlineSvgForName(item.name);
}
return item.emoji;
}
function getItemEmojiForRow(name) {
if (document.body.classList.contains('studio-shell')) {
return getSleekOutlineSvgForName(name);
}
const lower = (name || '').toLowerCase();
if (lower.includes('beef') || lower.includes('pork') || lower.includes('chicken') || lower.includes('birria') || lower.includes('carnitas')) return '🥩';
if (lower.includes('onion')) return '🧅';
if (lower.includes('tomato') || lower.includes('tomate')) return '🍅';
if (lower.includes('tomatillo')) return '🍏';
if (lower.includes('cilantro')) return '🌿';
if (lower.includes('lime')) return '🍋‍🟩';
if (lower.includes('jalape') || lower.includes('serrano') || lower.includes('chile') || lower.includes('poblano')) return '🌶️';
if (lower.includes('garlic')) return '🧄';
if (lower.includes('bean')) return '🫘';
if (lower.includes('rice')) return '🍚';
if (lower.includes('avocado')) return '🥑';
if (lower.includes('tortilla')) return '🫓';
if (lower.includes('bag')) return '🛍️';
if (lower.includes('taco') || lower.includes('container') || lower.includes('plate') || lower.includes('deli')) return '📦';
if (lower.includes('cup') || lower.includes('horchata')) return '🥤';
if (lower.includes('jar')) return '🫙';
return '📋';
}
function syncSleekModeStaticIcons(isSleek) {
document.querySelectorAll('#view-order .icon-btn').forEach(btn => {
const iconSpan = btn.querySelector('.icon-emoji');
const labelSpan = btn.querySelector('.icon-label');
if (!iconSpan) return;
if (!iconSpan.getAttribute('data-orig-emoji')) {
iconSpan.setAttribute('data-orig-emoji', iconSpan.innerHTML);
}
if (isSleek) {
const itemLabel = labelSpan ? labelSpan.innerText : '';
iconSpan.innerHTML = getSleekOutlineSvgForName(itemLabel);
} else {
iconSpan.innerHTML = iconSpan.getAttribute('data-orig-emoji');
}
});
const emojiStripRegex = /^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]+\s*/u;
document.querySelectorAll('.section-title, .mode-switch-btn, #view-foh-veggies h2, #view-foh-single h2, #view-boh-single h2, #view-feedback h2, #su-review-header').forEach(el => {
if (el.children.length > 0) return;
if (!el.getAttribute('data-orig-text')) {
el.setAttribute('data-orig-text', el.innerText);
}
if (isSleek) {
el.innerText = el.getAttribute('data-orig-text').replace(emojiStripRegex, '');
} else {
el.innerText = el.getAttribute('data-orig-text');
}
});
}
function createRowHTML(name, qty, unit, targetObjName) {
const safeKey = name.replace(/[^a-zA-Z0-9]/g, '_');
const rowId = `row-${targetObjName}-${safeKey}`;
const escapedName = name.replace(/'/g, "\\'");
const isSleek = document.body.classList.contains('studio-shell');
if (!isSleek) {
return `
<div class="item-row" id="${rowId}">
<div class="item-info">
<span class="item-name">${cleanQueuedItemLabel(name)}</span>
<span class="item-unit" id="total-${rowId}" style="font-weight:700;">${formatOrderQtyTotalLabel(qty, unit)}</span>
</div>
<div style="display:flex; align-items:center; gap:8px;">
<div class="stepper">
<button class="step-btn" onclick="updateQty('${rowId}', '${escapedName}', -1, ${targetObjName})">-</button>
<div class="step-val" id="qty-${rowId}">${qty}</div>
<button class="step-btn" onclick="updateQty('${rowId}', '${escapedName}', 1, ${targetObjName})">+</button>
</div>
<button class="trash-btn" onclick="deleteRow('${rowId}', '${escapedName}', ${targetObjName})">✕</button>
</div>
</div>`;
}
const emoji = getItemEmojiForRow(name);
return `
<div class="studio-table-row" id="${rowId}" style="border: 1px solid var(--card-border); border-radius: 10px; margin-bottom: 8px;">
<input type="checkbox" class="studio-checkbox" checked aria-label="Include item">
<div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
<span class="studio-item-thumb">${emoji}</span>
<span style="font-weight: 600; font-size: 13.5px; color: var(--text-main); overflow: hidden; text-overflow: ellipsis;">${cleanQueuedItemLabel(name)}</span>
</div>
<span class="studio-hide-mobile" id="total-${rowId}" style="font-size: 12.5px; font-weight: 700; color: var(--text-muted); font-variant-numeric:tabular-nums;">${formatOrderQtyTotalLabel(qty, unit)}</span>
<div class="studio-stepper">
<button type="button" onclick="updateQty('${rowId}', '${escapedName}', -1, ${targetObjName})">−</button>
<span id="qty-${rowId}">${qty}</span>
<button type="button" onclick="updateQty('${rowId}', '${escapedName}', 1, ${targetObjName})">+</button>
</div>
<span class="studio-hide-mobile" style="font-size: 12px; font-weight: 600; color: var(--brand-teal);">Ready</span>
<button type="button" onclick="deleteRow('${rowId}', '${escapedName}', ${targetObjName})" style="background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 14px;" title="Remove">✕</button>
</div>`;
}
function updateQty(rowId, name, change, targetObj) {
if (!targetObj[name]) return;
targetObj[name].qty += change;
if (targetObj[name].qty < 1) targetObj[name].qty = 1;
const valDiv = document.getElementById(`qty-${rowId}`);
if (valDiv) valDiv.innerText = targetObj[name].qty;
const totDiv = document.getElementById(`total-${rowId}`);
if (totDiv) totDiv.innerText = formatOrderQtyTotalLabel(targetObj[name].qty, targetObj[name].unit);
}
function deleteRow(rowId, name, targetObj) {
const row = document.getElementById(rowId);
if (row) row.classList.add('deleting');
setTimeout(() => {
delete targetObj[name];
if (targetObj === activeOrderMeats) renderMeatList();
if (targetObj === activeAutoVeggies) renderAutoVeggieList();
if (targetObj === activeManualVeggies) renderVeggieList();
}, 260);
}
function addBundle(bundleId, btnElement) {
bundleTally[bundleId]++;
const counterSpan = document.getElementById('counter-' + bundleId);
if (counterSpan) {
counterSpan.style.display = 'inline-block';
counterSpan.innerText = '+' + bundleTally[bundleId];
}
btnElement.classList.add('success-flash');
const bundle = bundles[bundleId];
setTimeout(() => {
btnElement.classList.remove('success-flash');
for (const [key, data] of Object.entries(bundle)) {
if (!activeManualVeggies[key]) {
activeManualVeggies[key] = { qty: 0, unit: data.unit };
}
activeManualVeggies[key].qty += data.qty;
}
renderVeggieList();
}, 250);
}
function addSingleExtraWithAnim(itemName, unitType, btnElement, forceSeparate = false) {
if (!forceSeparate && typeof showAlreadyRequestedBanner === 'function') {
const handled = showAlreadyRequestedBanner(itemName, () => addSingleExtraWithAnim(itemName, unitType, btnElement, true));
if (handled) return;
}
const internalId = btnElement.id.replace('btn-', '');
if (!singleTally[internalId]) singleTally[internalId] = 0;
singleTally[internalId]++;
const counterSpan = document.getElementById('counter-' + internalId);
if (counterSpan) {
counterSpan.style.display = 'inline-block';
counterSpan.innerText = '+' + singleTally[internalId];
}
btnElement.classList.add('success-flash');
setTimeout(() => {
btnElement.classList.remove('success-flash');
if (!activeManualVeggies[itemName]) {
activeManualVeggies[itemName] = { qty: 0, unit: unitType };
}
activeManualVeggies[itemName].qty += 1;
renderVeggieList();
}, 220);
}
let meatQuickTally = {};
function toggleQuickAddMeatsDrawer() {
const card = document.getElementById('quick-add-meats-card');
const body = document.getElementById('quick-add-meats-body');
if (!card || !body) return;
const isOpen = body.style.display !== 'none';
body.style.display = isOpen ? 'none' : 'block';
card.classList.toggle('is-open', !isOpen);
}
function addQuickMeatWithAnim(itemName, qtyStep, unitType, btnElement, forceSeparate = false) {
if (!forceSeparate && typeof showAlreadyRequestedBanner === 'function') {
const handled = showAlreadyRequestedBanner(itemName, () => addQuickMeatWithAnim(itemName, qtyStep, unitType, btnElement, true));
if (handled) return;
}
const internalId = btnElement.id.replace('btn-', '');
if (!meatQuickTally[internalId]) meatQuickTally[internalId] = 0;
meatQuickTally[internalId] += qtyStep;
const counterSpan = document.getElementById('counter-' + internalId);
if (counterSpan) {
counterSpan.style.display = 'inline-block';
counterSpan.innerText = '+' + meatQuickTally[internalId] + unitType;
}
btnElement.classList.add('success-flash');
setTimeout(() => {
btnElement.classList.remove('success-flash');
if (!activeOrderMeats[itemName]) {
activeOrderMeats[itemName] = { qty: 0, unit: unitType };
}
activeOrderMeats[itemName].qty += qtyStep;
renderMeatList();
}, 220);
}
function promptCustomExtra() {
showModal({
title: 'Add Extra Pantry Item',
text: 'Enter custom ingredient name (e.g. Queso Fresco, Masa, Chipotle):',
type: 'input',
onConfirm: (item) => {
if (item && item.trim() !== '') {
activeManualVeggies[item.trim()] = { qty: 1, unit: 'Units' };
renderVeggieList();
}
}
});
}
function getCombinedOrder() {
const combined = {};
[activeOrderMeats, activeAutoVeggies, activeManualVeggies].forEach(source => {
Object.keys(source).forEach(key => {
if (!combined[key]) combined[key] = { qty: 0, unit: source[key].unit };
combined[key].qty += source[key].qty;
});
});
return combined;
}
function adjustReviewItemQty(mode, itemKey, delta) {
if (mode === 'kitchen') {
const combined = getCombinedOrder();
if (!combined[itemKey]) return;
const nextQty = Math.max(0, Number(combined[itemKey].qty || 0) + delta);
const unitLabel = combined[itemKey].unit;
delete activeOrderMeats[itemKey];
delete activeAutoVeggies[itemKey];
if (nextQty === 0) {
delete activeManualVeggies[itemKey];
} else {
activeManualVeggies[itemKey] = { qty: nextQty, unit: unitLabel };
}
renderFinalConsolidationListOnly();
} else if (mode === 'single-use') {
const entry = activeSingleUseReviewOrder[itemKey];
if (!entry) return;
const nextQty = Math.max(0, Number(entry.qty || 0) + delta);
if (nextQty === 0) {
delete activeSingleUseReviewOrder[itemKey];
} else {
entry.qty = nextQty;
}
renderSingleUseReviewScreen();
}
}
function setReviewItemQtyDirect(mode, itemKey, rawVal) {
const nextQty = Math.max(0, Math.floor(Number(rawVal) || 0));
if (mode === 'kitchen') {
const combined = getCombinedOrder();
if (!combined[itemKey]) return;
const unitLabel = combined[itemKey].unit;
delete activeOrderMeats[itemKey];
delete activeAutoVeggies[itemKey];
if (nextQty === 0) {
delete activeManualVeggies[itemKey];
} else {
activeManualVeggies[itemKey] = { qty: nextQty, unit: unitLabel };
}
renderFinalConsolidationListOnly();
} else if (mode === 'single-use') {
if (!activeSingleUseReviewOrder[itemKey]) return;
if (nextQty === 0) {
delete activeSingleUseReviewOrder[itemKey];
} else {
activeSingleUseReviewOrder[itemKey].qty = nextQty;
}
renderSingleUseReviewScreen();
}
}
function renderFinalConsolidationListOnly() {
const list = document.getElementById('final-consolidation-list');
if (!list) return;
const combined = getCombinedOrder();
const keys = Object.keys(combined);
if (keys.length === 0) {
list.innerHTML = `<div style="color:var(--text-muted); font-size:13px;">No items in order yet.</div>`;
return;
}
list.innerHTML = `
<span class="govuk-hint" style="margin-bottom:8px;">Use − / + or tap a number directly to edit quantities right here before sending (0 removes an item).</span>
<div class="govuk-summary-list">
${keys.map(key => {
const esc = key.replace(/'/g, "\\'");
return `
<div class="govuk-summary-list__row">
<div class="govuk-summary-list__key">${tItem(key)}</div>
<div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
<div class="stepper" style="margin-right:0; height:30px;">
<button type="button" class="step-btn" style="width:30px; height:30px; font-size:16px;" onclick="adjustReviewItemQty('kitchen', '${esc}', -1)">−</button>
<input type="number" min="0" value="${combined[key].qty}" onchange="setReviewItemQtyDirect('kitchen', '${esc}', this.value)" style="width:44px; text-align:center; background:transparent; border:none; color:var(--brand-teal); font-weight:800; font-size:14px;" aria-label="Quantity for ${tItem(key)}">
<button type="button" class="step-btn" style="width:30px; height:30px; font-size:16px;" onclick="adjustReviewItemQty('kitchen', '${esc}', 1)">+</button>
</div>
<span style="font-size:11.5px; color:var(--text-muted); font-weight:600; min-width:44px;">${combined[key].unit}</span>
</div>
</div>
`;
}).join('')}
</div>
`;
}
function compileFinalList() {
renderFinalConsolidationListOnly();
switchView('review');
}
function classifyDistributorForItem(itemName, orderType) {
const lower = (itemName || '').toLowerCase();
const oType = (orderType || '').toLowerCase();
if (
lower.includes('beef') || lower.includes('pork') || lower.includes('chicken') ||
lower.includes('chorizo') || lower.includes('meat') || lower.includes('trimpac') ||
lower.includes('adobo')
) {
return 'butcher';
}
const inSupplyCatalog = (departmentCatalogs['foh-single'] || []).some(it => it.name === itemName) ||
(departmentCatalogs['boh-single'] || []).some(it => it.name === itemName);
if (
inSupplyCatalog ||
oType.includes('single-use') || oType.includes('supplies') || oType.includes('containers') ||
lower.includes('[fe]') || lower.includes('[effy/fe]') || lower.includes('canadian tire') ||
lower.includes('dollarama') || lower.includes('containers') ||
lower.includes('bag') || lower.includes('napkin') || lower.includes('fork') ||
lower.includes('knife') || lower.includes('knives') || lower.includes('spoon') ||
lower.includes('cup') || lower.includes('straw') || lower.includes('roll') ||
lower.includes('clamshell') || lower.includes('plate') || lower.includes('bowl') ||
lower.includes('tub') || lower.includes('jar') || lower.includes('glove') ||
lower.includes('foil') || lower.includes('tape') || lower.includes('sticker') ||
lower.includes('envelope') || lower.includes('sobres') || lower.includes('trapos') ||
lower.includes('cloro') || lower.includes('fabuloso') || lower.includes('towel') ||
lower.includes('toilet') || lower.includes('harpic') || lower.includes('cleaning') ||
lower.includes('cloth') || lower.includes('paper') || lower.includes('glossy') ||
lower.includes('printer') || lower.includes('soap') || lower.includes('bleach') ||
lower.includes('pen') || lower.includes('marker') || lower.includes('label') ||
lower.includes('ziploc') || lower.includes('garbage')
) {
return 'packaging';
}
return 'produce';
}
function generateDistributorDrafts(itemsObj, staffName, timeStr, notes, orderType, deliveryDueDate) {
const grouped = { butcher: {}, produce: {}, packaging: {} };
Object.keys(itemsObj || {}).forEach(itemName => {
const distKey = classifyDistributorForItem(itemName, orderType || '');
grouped[distKey][itemName] = itemsObj[itemName];
});
const dateStr = new Date().toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
const cleanDue = String(deliveryDueDate || '').trim();
const drafts = [];
['butcher', 'produce', 'packaging'].forEach(distKey => {
const groupItems = grouped[distKey];
const keys = Object.keys(groupItems);
if (keys.length === 0) return;
const cfg = distributorConfig[distKey] || {};
const toEmails = (cfg.email || '').trim();
const ccEmails = (cfg.cc || '').trim();
const isProduce = (distKey === 'produce');
const dueTag = (isProduce && cleanDue) ? ` (Delivery: ${cleanDue})` : '';
const subject = `Sombreros Order (${cfg.vendorName || distKey}) - ${dateStr}${dueTag}`;
let bodyLines = [
`Hello ${cfg.vendorName || 'Supplier'},`,
``,
isProduce
  ? `Please confirm the exact quantity and delivery date for our Sombreros produce order below (delivery to 1151 Homer St, Vancouver):`
  : `Please find our Sombreros order below for delivery to 1151 Homer St, Vancouver:`,
``
];
if (cleanDue) {
bodyLines.push(`Requested Delivery Date: ${cleanDue}`, ``);
}
keys.forEach(k => {
bodyLines.push(formatOutgoingOrderItemLine(k, groupItems[k].qty, groupItems[k].unit, false));
});
if (notes) {
bodyLines.push(``, `Notes: ${notes}`);
}
if (isProduce) {
bodyLines.push(``, `Please reply to confirm the exact quantities available and the delivery date.`);
}
bodyLines.push(
``,
`Logged by: ${staffName} (${timeStr})`,
`Sombreros Mexican Products & Kitchen`,
`1151 Homer St, Vancouver • (604) 879-3089`
);
const bodyText = bodyLines.join('\r\n');
const ccQueryGmail = ccEmails ? `&cc=${encodeURIComponent(ccEmails)}` : '';
const ccQueryMailto = ccEmails ? `&cc=${encodeURIComponent(ccEmails)}` : '';
const gmailUrl = 'ht' + 'tps://mail.google.com/mail/u/0/?fs=1&tf=cm&source=mailto&to=' + encodeURIComponent(toEmails) + ccQueryGmail + '&su=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(bodyText);
const mailtoUrl = 'mail' + 'to:' + toEmails + '?subject=' + encodeURIComponent(subject) + ccQueryMailto + '&body=' + encodeURIComponent(bodyText);
drafts.push({
distKey,
label: cfg.label || distKey,
vendorName: cfg.vendorName || distKey,
recipientEmail: toEmails,
ccEmail: ccEmails,
subject,
bodyText,
gmailUrl,
mailtoUrl,
itemCount: keys.length
});
});
return drafts;
}
function formatOrderTextForWhatsApp(title, itemsObj, staffName, timeStr, notes) {
const dateStr = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
let lines = [
`*SOMBREROS — ${title.toUpperCase()}*`,
`📅 ${dateStr} • ${timeStr} | 👤 ${staffName}`,
`--------------------------`
];
const keys = Object.keys(itemsObj || {});
if (keys.length === 0) {
lines.push(`(No items ordered — Stock count synced)`);
} else {
keys.forEach(k => {
lines.push(formatOutgoingOrderItemLine(k, itemsObj[k].qty, itemsObj[k].unit, true));
});
}
if (notes) {
lines.push(`--------------------------`, `📝 *Notes:* ${notes}`);
}
return lines.join('\n');
}
function showConfirmationSplash(title, itemsObj, notes, deliveryDueDate) {
if (itemsObj && Object.keys(itemsObj).length > 0) {
if (typeof recordImmutableManualEntry === 'function') {
const _ordKeys = Object.keys(itemsObj);
const _ordSum = (title || 'Order') + ': ' + _ordKeys.map(k => tItem(k) + ' (' + (itemsObj[k] && itemsObj[k].qty ? itemsObj[k].qty : 1) + ' ' + ((itemsObj[k] && itemsObj[k].unit) || '') + ')').join(', ');
recordImmutableManualEntry('orders', 'order_submitted', _ordSum, { title: title || 'Order', items: itemsObj, notes: notes || '' });
}
const _latestSessForLog = (sessionHistory && sessionHistory.length > 0) ? sessionHistory[sessionHistory.length - 1] : null;
appendCloudAuditLog('appendOrderLog', {
id: (_latestSessForLog && _latestSessForLog.id) ? _latestSessForLog.id : ('ord_' + Date.now()),
dateKey: getLocalDateKey(),
time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
staff: currentLoggedInUser || 'Staff',
type: title || 'Order',
orderStatus: 'requested',
createdAt: (_latestSessForLog && _latestSessForLog.createdAt) ? _latestSessForLog.createdAt : Date.now(),
updatedAt: Date.now(),
items: itemsObj,
notes: notes || ''
});
}
triggerBalloonCelebration(
currentLang === 'es' ? `¡Buen trabajo, ${currentLoggedInUser}!` : `Good job, ${currentLoggedInUser}!`,
true
);
const timeStr = new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
const dateStr = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
Object.keys(itemsObj || {}).forEach(k => {
recentlyOrderedItems[k] = {
time: `${dateStr}, ${timeStr}`,
staff: currentLoggedInUser,
status: 'requested',
qty: itemsObj[k] && itemsObj[k].qty ? itemsObj[k].qty : 1,
unit: itemsObj[k] && itemsObj[k].unit ? itemsObj[k].unit : 'Units'
};
});
saveSombrerosState(true);
const confirmMsg = document.getElementById('splash-confirm-msg');
if (confirmMsg) {
confirmMsg.innerText = `${title} logged by ${currentLoggedInUser} at ${timeStr}.`;
}
const drafts = generateDistributorDrafts(itemsObj, currentLoggedInUser, timeStr, notes, title, deliveryDueDate || "");
renderSplashDistributorDrafts(drafts);
triggerCloudGmailDraftsCreation(drafts, title, currentLoggedInUser);
const itemSummaryList = Object.keys(itemsObj || {}).map(k => {
const ent = itemsObj[k];
return formatOutgoingOrderItemLine(k, ent && ent.qty ? ent.qty : 1, ent && ent.unit ? ent.unit : '', false).replace(/^•\s*/, '');
});
if (itemSummaryList.length > 0 && typeof triggerAdminNotificationAlert === 'function') {
const isVeggieReq = String(title || '').toLowerCase().indexOf('veggie') !== -1;
const clearOrderLabel = isVeggieReq ? 'Veggie Request' : title;
triggerAdminNotificationAlert('order', {
title: `${clearOrderLabel} (${itemSummaryList.length} item${itemSummaryList.length === 1 ? '' : 's'})`,
staff: currentLoggedInUser,
summary: itemSummaryList.slice(0, 6).join(', ') + (itemSummaryList.length > 6 ? ` (+${itemSummaryList.length - 6} more)` : ''),
bodyText: itemSummaryList.map(line => '• ' + line).join('\n') + (notes ? '\n\nNotes: ' + notes : ''),
notes: notes || ''
});
}
lastFormattedWhatsAppText = formatOrderTextForWhatsApp(title, itemsObj, currentLoggedInUser, timeStr, notes);
const waBox = document.getElementById('splash-whatsapp-box');
const waPre = document.getElementById('splash-whatsapp-preview');
if (waBox && waPre) {
waBox.style.display = 'block';
waPre.innerText = lastFormattedWhatsAppText;
}
switchView('splash');
}
function renderSplashDistributorDrafts(drafts) {
lastGeneratedDistributorDrafts = drafts || [];
const wrap = document.getElementById('splash-distributor-drafts');
const cardsEl = document.getElementById('splash-distributor-cards');
const titleEl = document.getElementById('splash-silent-draft-title');
const descEl = document.getElementById('splash-silent-draft-desc');
if (!wrap || !cardsEl) return;
if (!drafts || drafts.length === 0) {
wrap.style.display = 'none';
cardsEl.innerHTML = '';
return;
}
if (titleEl) {
titleEl.innerText = currentLang === 'es'
? 'Borradores Guardados en Gmail de Administración'
: 'Auto-Saved to Management Gmail Drafts';
}
if (descEl) {
descEl.innerHTML = currentLang === 'es'
? 'Tu pedido se dividió automáticamente por proveedor (Carnicería Lun–Sáb, Verduras / Persia Foods, Contenedores FE) y se guardó en el Gmail de <strong>info@sombreros</strong>. ¡No necesitas enviar ningún correo!'
: 'Your request has been automatically split by distributor (Butcher Mon–Sat, Produce / Persia Foods, FE Containers) and saved as ready-to-send drafts in Management\'s <strong>info@sombreros</strong> Gmail account.';
}
wrap.style.display = 'block';
cardsEl.innerHTML = drafts.map(d => {
const accentColor = d.distKey === 'butcher' ? 'var(--brand-red)' : (d.distKey === 'produce' ? 'var(--brand-teal)' : 'var(--amber-zone)');
return `
<div style="background: var(--bg-dark); border: 1px solid var(--card-border); border-left: 3px solid ${accentColor}; border-radius: 8px; padding: 8px 10px; display: flex; justify-content: space-between; align-items: center;">
<div>
<div style="font-size: 12px; font-weight: 800; color: var(--text-main);">${d.label}</div>
<div style="font-size: 10px; color: var(--text-muted);">${d.vendorName} • ${d.itemCount} item${d.itemCount === 1 ? '' : 's'}</div>
<div style="font-size: 9.5px; color: var(--brand-teal); margin-top: 2px;">To: ${d.recipientEmail}${d.ccEmail ? ' | CC: ' + d.ccEmail : ''}</div>
</div>
<span style="font-size: 10px; font-weight: 800; color: var(--green-zone); background: rgba(34, 197, 94, 0.14); border: 1px solid var(--green-zone); padding: 2px 8px; border-radius: 999px;">
              ✓ Queued in Gmail
</span>
</div>
`;
}).join('');
}
function copyLastOrderToClipboard() {
if (!lastFormattedWhatsAppText) return;
navigator.clipboard.writeText(lastFormattedWhatsAppText).then(() => {
const fb = document.getElementById('splash-copy-feedback');
if (fb) {
fb.style.display = 'inline';
setTimeout(() => fb.style.display = 'none', 2000);
}
});
}
let _lastOrderSubmitGuardTs = 0;
function submitFinalOrder() {
if (Date.now() - _lastOrderSubmitGuardTs < 2000) return;
_lastOrderSubmitGuardTs = Date.now();
hasOrderedToday = true;
const timeStr = new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
const combinedOrder = getCombinedOrder();
const notesEl = document.getElementById('kitchen-order-notes');
const notesValue = notesEl ? notesEl.value : '';
const _ordNow = Date.now();
const _localBuyEl = document.getElementById('review-local-buy-toggle');
const _isLocalBuy = Boolean(_localBuyEl && _localBuyEl.checked);
const _vegDueEl = document.getElementById('kitchen-veggie-delivery-date');
const _deliveryDueDate = _vegDueEl ? String(_vegDueEl.value || '').trim() : '';
const _hasCombinedItems = combinedOrder && Object.keys(combinedOrder).length > 0;
if (_deliveryDueDate && _hasCombinedItems) {
Object.keys(combinedOrder).forEach(k => {
if (combinedOrder[k] && typeof combinedOrder[k] === 'object' && !combinedOrder[k].requestedDeliveryDate) {
combinedOrder[k].requestedDeliveryDate = _deliveryDueDate;
}
});
}
sessionHistory.push({
id: 'ord_' + _ordNow + '_' + Math.random().toString(36).slice(2, 6),
dateKey: getLocalDateKey(),
type: !_hasCombinedItems ? 'Kitchen Stock Count' : (_isLocalBuy ? 'Kitchen Local Buy' : 'Kitchen Order'),
staff: currentLoggedInUser,
time: timeStr,
ordered: _hasCombinedItems,
localBuy: _hasCombinedItems && _isLocalBuy,
orderStatus: _hasCombinedItems ? 'requested' : 'synced',
deliveryDueDate: _deliveryDueDate,
createdAt: _ordNow,
updatedAt: _ordNow,
items: combinedOrder,
notes: notesValue
});
if (_localBuyEl) _localBuyEl.checked = false;
if (_vegDueEl) _vegDueEl.value = '';
proteins.forEach(p => {
const defItem = p.defaultOrder && p.defaultOrder.item;
if ((countState[p.id] !== null && countState[p.id] <= p.thresholdAmber && orderToggles[p.id]) || (defItem && combinedOrder[defItem])) {
meatOrderedInSession[p.id] = { time: timeStr, staff: currentLoggedInUser, status: 'requested' };
orderToggles[p.id] = false;
}
});
activeOrderMeats = {};
activeAutoVeggies = {};
activeManualVeggies = {};
if (notesEl) notesEl.value = '';
showConfirmationSplash('Kitchen Order', combinedOrder, notesValue, _deliveryDueDate);
}
function setSingleUseMode(deptKey, mode, skipWarning = false) {
singleUsePageMode[deptKey] = mode === 'count' ? 'count' : 'order';
applySingleUseModeUI(deptKey, singleUsePageMode[deptKey]);
}
function applySingleUseModeUI(deptKey, mode) {
const tabCount = document.getElementById(`tab-count-${deptKey}`);
const tabOrder = document.getElementById(`tab-order-${deptKey}`);
const panelCount = document.getElementById(`panel-count-${deptKey}`);
const panelOrder = document.getElementById(`panel-order-${deptKey}`);
if (tabCount && tabOrder) {
tabCount.className = 'mode-switch-btn ' + (mode === 'count' ? 'active-count' : '');
tabOrder.className = 'mode-switch-btn ' + (mode === 'order' ? 'active-order' : '');
}
if (panelCount && panelOrder) {
panelCount.style.display = mode === 'count' ? 'block' : 'none';
panelOrder.style.display = mode === 'order' ? 'block' : 'none';
}
}
function renderSingleUseAuditList(deptKey) {
const container = document.getElementById(`audit-list-${deptKey}`);
if (!container) return;
const orderedEntries = getOrderedSingleUseItems(deptKey);
const isSorting = Boolean(singleUseShelfEditMode[deptKey]);
let html = '';
orderedEntries.forEach(({ item, origIdx }, dispIdx) => {
const idx = origIdx;
const isTracked = isSingleUseTracked(item);
const isLow = isTracked && Number(item.stock) <= Number(item.par);
const isZero = isTracked && Number(item.stock) === 0;
const rowClass = !isTracked ? '' : (isZero ? 'status-red' : (isLow ? 'status-amber' : 'status-green'));
const orderedInfo = singleUseOrderedTracker[item.name] || (recentlyOrderedItems[item.name] ? {
qty: recentlyOrderedItems[item.name].qty || 1,
date: recentlyOrderedItems[item.name].time,
staff: recentlyOrderedItems[item.name].staff,
status: recentlyOrderedItems[item.name].status || 'requested',
stockAtOrder: isTracked ? Number(item.stock) : 0
} : null);
if (orderedInfo) {
if (singleUseAutoOrderToggles[item.id] === undefined) {
singleUseAutoOrderToggles[item.id] = false;
}
} else if (singleUseAutoOrderToggles[item.id] === undefined) {
singleUseAutoOrderToggles[item.id] = true;
}
let subBadgesHtml = '';
const cUnit = item.countUnit || item.unit;
const oUnit = item.orderUnit || item.unit;
const parDisp = formatSupplyQty(item.par, item);
if (!isTracked) {
subBadgesHtml += `<span class="govuk-hint" style="margin-top:0;">Not tracked yet — starts when received in POS or tap + (Par: ${parDisp} ${cUnit})</span>`;
} else if (isLow) {
subBadgesHtml += `<span class="govuk-hint" style="color:var(--amber-zone); font-weight:700; margin-top:0;">Count shelf in ${cUnit} (Min Par: ${parDisp}) — triggers +${item.defaultOrderQty} ${oUnit} order</span>`;
} else {
subBadgesHtml += `<span class="govuk-hint" style="margin-top:0;">Count shelf in ${cUnit} (Min Par: ${parDisp} • Orders in ${oUnit})</span>`;
}
if (item.lastUnitCost) {
subBadgesHtml += `<span data-tip="Latest unit price synced from Auphan POS" style="font-size:10px; font-weight:700; color:var(--brand-teal); background:rgba(16,185,129,0.12); padding:1px 5px; border-radius:4px;">$${Number(item.lastUnitCost).toFixed(2)}/${item.unit}</span>`;
}
if (orderedInfo) {
const isConfirmedOrdered = orderedInfo.status === 'ordered';
const statusColor = isConfirmedOrdered ? '#38BDF8' : 'var(--amber-zone)';
const statusBg = isConfirmedOrdered ? 'rgba(56, 189, 248, 0.16)' : 'rgba(255, 160, 0, 0.2)';
const statusWord = isConfirmedOrdered
? (currentLang === 'es' ? 'Pedido' : 'Ordered')
: (currentLang === 'es' ? 'Solicitado' : 'Requested');
const statusTip = isConfirmedOrdered
? 'Confirmed ordered by Admin from supplier — awaiting delivery'
: 'Requested by staff — awaiting Admin order confirmation';
subBadgesHtml += `
<span data-tip="${statusTip}" style="font-size:10px; font-weight:800; color:${statusColor}; background:${statusBg}; border:1px solid ${statusColor}; padding:1px 6px; border-radius:5px; text-transform:uppercase;">
${statusWord}${orderedInfo.qty ? ' +' + orderedInfo.qty : ''} (${orderedInfo.staff || 'Staff'} • ${orderedInfo.date})
</span>
${!isConfirmedOrdered ? `
<button type="button" data-tip="Admin: Confirm this item has been officially ordered from the supplier" onclick="markSingleUseItemOrderedByAdmin('${deptKey}', ${idx})" style="background:rgba(56,189,248,0.16); border:1px solid #38BDF8; color:#38BDF8; font-size:10px; font-weight:800; padding:1px 6px; border-radius:5px; cursor:pointer;">
                ✓ Mark Ordered
</button>
            ` : ''}
<button type="button" data-tip="Log full or partial delivery received and update shelf stock" onclick="markSingleUseReceived('${deptKey}', ${idx})" style="background:rgba(34,197,94,0.16); border:1px solid var(--green-zone); color:var(--green-zone); font-size:10px; font-weight:800; padding:1px 6px; border-radius:5px; cursor:pointer;">
              +Receive
</button>
`;
}
let sideAutoToggleHtml = '';
if (isLow || orderedInfo) {
const isAutoOn = Boolean(singleUseAutoOrderToggles[item.id]);
const toggleChecked = isAutoOn ? 'checked' : '';
sideAutoToggleHtml = `
<div data-tip="When ON, Analyze Needs automatically includes this item. Automatically turns OFF when already Requested or Ordered." style="display:flex; align-items:center; gap:4px; font-size:10px; color:${isAutoOn ? 'var(--green-zone)' : 'var(--text-muted)'}; font-weight:${isAutoOn ? '700' : '500'}; white-space:nowrap;">
<span>Auto ${isAutoOn ? 'ON' : 'OFF'}</span>
<label class="toggle-switch" style="transform: scale(0.7); margin:0;">
<input type="checkbox" ${toggleChecked} onchange="singleUseAutoOrderToggles['${item.id}'] = this.checked; saveSombrerosState(); renderSingleUseAuditList('${deptKey}');">
<span class="slider"></span>
</label>
</div>
`;
}
const orderedOutlineStyle = '';
const shelfBtnsHtml = isSorting ? `
<div class="mm-shelf-controls">
<button type="button" class="mm-shelf-btn" ${dispIdx === 0 ? 'disabled' : ''} onclick="moveSingleUseShelfItem('${deptKey}', '${item.id}', -1)" title="Move up in shelf order">▲</button>
<button type="button" class="mm-shelf-btn" ${dispIdx === orderedEntries.length - 1 ? 'disabled' : ''} onclick="moveSingleUseShelfItem('${deptKey}', '${item.id}', 1)" title="Move down in shelf order">▼</button>
</div>
` : '';
html += `
<div class="count-Audit-row ${rowClass}" id="audit-row-${deptKey}-${idx}" style="${orderedOutlineStyle}">
${shelfBtnsHtml}
<div style="display:flex; flex-direction:column; min-width:0; flex:1; gap:2px;">
<div style="font-size:13.5px; font-weight:700; color:var(--text-main); line-height:1.2; overflow:hidden; text-overflow:ellipsis;">${tItem(item.name)}</div>
<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
${subBadgesHtml}
</div>
</div>
<div style="display:flex; align-items:center; gap:10px; flex-shrink:0;">
${sideAutoToggleHtml}
<div style="display:flex; align-items:center; gap:6px;" data-tip="Adjust physical count currently on the shelf">
<div class="stepper" style="margin-right:0; height:28px;">
<button type="button" class="step-btn" style="width:28px; height:28px; font-size:15px;" onclick="adjustSingleUseStock('${deptKey}', ${idx}, -1)">-</button>
<div class="step-val" style="width:28px; font-size:13px;">${formatSupplyQty(item.stock, item)}</div>
<button type="button" class="step-btn" style="width:28px; height:28px; font-size:15px;" onclick="adjustSingleUseStock('${deptKey}', ${idx}, 1)">+</button>
</div>
<span style="font-size:10px; color:var(--text-muted); min-width:44px;">${cUnit}</span>
</div>
</div>
</div>
`;
});
container.innerHTML = html;
}
function markSingleUseItemOrderedByAdmin(deptKey, itemIdx) {
requireManagerPIN(() => {
const item = departmentCatalogs[deptKey][itemIdx];
if (!item) return;
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dateStr = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
if (!singleUseOrderedTracker[item.name]) {
const rec = recentlyOrderedItems[item.name];
singleUseOrderedTracker[item.name] = {
qty: rec && rec.qty ? rec.qty : item.defaultOrderQty,
date: `${dateStr}, ${timeStr}`,
staff: currentLoggedInUser,
status: 'ordered',
stockAtOrder: item.stock
};
} else {
singleUseOrderedTracker[item.name].status = 'ordered';
singleUseOrderedTracker[item.name].orderedBy = currentLoggedInUser;
}
if (recentlyOrderedItems[item.name]) {
recentlyOrderedItems[item.name].status = 'ordered';
}
saveSombrerosState();
renderSingleUseAuditList(deptKey);
showTopToast({
title: currentLang === 'es' ? '✓ Estado Cambiado: Marcado como Pedido' : '✓ Status Changed: Marked as Ordered',
message: `${tItem(item.name)} confirmed as officially ORDERED with the supplier.`,
variant: 'ordered',
sticky: true,
requireDismissBtn: true
});
});
}
function formatSupplyQty(val, item) {
if (val === null || val === undefined || val === '' || isNaN(Number(val))) return '—';
if (item && item.stepMode === 'quarters') {
const rounded = Math.round(Number(val) * 4) / 4;
if (rounded === 0) return '0';
if (rounded === 0.25) return '¼';
if (rounded === 0.5) return '½';
if (rounded === 0.75) return '¾';
if (rounded === 1) return '1';
return String(rounded);
}
return String(val);
}
function adjustSingleUseStock(deptKey, itemIdx, delta) {
const item = departmentCatalogs[deptKey][itemIdx];
if (!item) return;
const wasTracked = isSingleUseTracked(item);
const oldStock = wasTracked ? Number(item.stock) : 0;
const step = item.stepMode === 'quarters' ? 0.25 : 1;
if (!wasTracked) {
if (delta < 0) return;
item.stock = step;
} else {
const nextVal = Math.max(0, Math.round((oldStock + (delta * step)) * 100) / 100);
item.stock = item.stepMode === 'quarters' ? Math.min(1, nextVal) : nextVal;
}
const orderedInfo = singleUseOrderedTracker[item.name];
if (orderedInfo && item.stock > orderedInfo.stockAtOrder) {
delete singleUseOrderedTracker[item.name];
delete recentlyOrderedItems[item.name];
singleUseAutoOrderToggles[item.id] = true;
} else if (item.stock <= item.par && (!wasTracked || oldStock > item.par) && !orderedInfo) {
singleUseAutoOrderToggles[item.id] = true;
}
saveSombrerosState();
renderSingleUseAuditList(deptKey);
}
function markSingleUseReceived(deptKey, itemIdx) {
const item = departmentCatalogs[deptKey][itemIdx];
if (!item) return;
const orderedInfo = singleUseOrderedTracker[item.name] || (recentlyOrderedItems[item.name] ? {
qty: recentlyOrderedItems[item.name].qty || item.defaultOrderQty,
date: recentlyOrderedItems[item.name].time,
staff: recentlyOrderedItems[item.name].staff,
status: recentlyOrderedItems[item.name].status || 'requested',
stockAtOrder: item.stock
} : null);
if (!orderedInfo) return;
const expectedQty = orderedInfo.qty || item.defaultOrderQty || 1;
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:12px; padding:14px;">
<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
<div>
<div style="font-size:14px; font-weight:800; color:var(--text-main);">${tItem(item.name)}</div>
<div style="font-size:11px; color:var(--text-muted);">Expected Delivery: <strong>${expectedQty} ${item.unit}</strong> • Current Shelf: <strong>${item.stock} ${item.unit}</strong></div>
</div>
</div>
<label style="font-size:11px; font-weight:800; color:var(--brand-teal); text-transform:uppercase; display:block; margin-bottom:6px;">
              Quantity Received Now (${item.unit}):
</label>
<div style="display:flex; align-items:center; gap:10px;">
<input type="number" id="partial-receive-qty-input" min="0" max="${expectedQty * 3}" value="${expectedQty}" class="notes-box" style="min-height:42px; margin-bottom:0; font-size:18px; font-weight:900; text-align:center; width:110px;">
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="document.getElementById('partial-receive-qty-input').value = ${expectedQty};" style="background:rgba(34,197,94,0.16); border:1px solid var(--green-zone); color:var(--green-zone); padding:6px 10px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer;">Full (${expectedQty})</button>
${expectedQty > 1 ? `<button type="button" onclick="document.getElementById('partial-receive-qty-input').value = ${Math.max(1, Math.floor(expectedQty / 2))};" style="background:rgba(255,160,0,0.16); border:1px solid var(--amber-zone); color:var(--amber-zone); padding:6px 10px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer;">Partial (${Math.max(1, Math.floor(expectedQty / 2))})</button>` : ''}
</div>
</div>
<p style="font-size:11px; color:var(--text-muted); margin-top:8px; line-height:1.35;">
              If you receive less than ${expectedQty} ${item.unit} (partial delivery), the remaining balance will stay flagged as backordered so you don't lose track of it.
</p>
</div>
`;
}
showModal({
title: currentLang === 'es' ? 'Recibir Entrega (Completa o Parcial)' : 'Receive Delivery (Full or Partial)',
text: currentLang === 'es' ? 'Confirma la cantidad recibida para actualizar el inventario:' : 'Confirm the quantity delivered to update shelf stock:',
type: 'custom-editor',
showCancel: true,
confirmLabel: currentLang === 'es' ? 'Confirmar Recepción ✓' : 'Confirm Received ✓',
onConfirm: () => {
const inp = document.getElementById('partial-receive-qty-input');
const recQty = Math.max(0, Number(inp ? inp.value : expectedQty));
if (recQty <= 0) return;
item.stock += recQty;
const remaining = expectedQty - recQty;
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dateStr = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
if (remaining > 0) {
singleUseOrderedTracker[item.name] = {
qty: remaining,
date: `${dateStr}, ${timeStr} (Partial - ${remaining} left)`,
staff: orderedInfo.staff || currentLoggedInUser,
status: 'ordered',
stockAtOrder: item.stock
};
if (recentlyOrderedItems[item.name]) {
recentlyOrderedItems[item.name].qty = remaining;
recentlyOrderedItems[item.name].status = 'ordered';
}
singleUseAutoOrderToggles[item.id] = false;
showTopToast({
title: currentLang === 'es' ? 'Recepción Parcial Registrada' : 'Partial Delivery Logged',
message: `Added +${recQty} ${item.unit} to ${tItem(item.name)}. ${remaining} ${item.unit} still pending delivery.`,
variant: 'amber',
durationMs: 4200
});
} else {
delete singleUseOrderedTracker[item.name];
delete recentlyOrderedItems[item.name];
singleUseAutoOrderToggles[item.id] = true;
showTopToast({
title: currentLang === 'es' ? '✓ Entrega Completa Recibida' : '✓ Full Delivery Received',
message: `Added +${recQty} ${item.unit} to ${tItem(item.name)} (New Shelf Stock: ${item.stock} ${item.unit}).`,
variant: 'procedure',
durationMs: 3600
});
}
saveSombrerosState();
renderSingleUseAuditList(deptKey);
}
});
}
function analyzeSingleUseCount(deptKey) {
currentReviewingSingleUseDept = deptKey;
activeSingleUseReviewOrder = {};
const items = departmentCatalogs[deptKey] || [];
items.forEach(item => {
if (isSingleUseLow(item) && singleUseAutoOrderToggles[item.id]) {
activeSingleUseReviewOrder[item.name] = {
qty: item.defaultOrderQty,
unit: item.orderUnit || item.unit,
stockAtOrder: item.stock
};
}
});
renderSingleUseReviewScreen();
switchView('single-use-review');
}
function renderSingleUseReviewScreen() {
const deptKey = currentReviewingSingleUseDept;
const items = departmentCatalogs[deptKey] || [];
const orderListEl = document.getElementById('su-review-order-list');
const extraGridEl = document.getElementById('su-review-extra-grid');
const snapshotEl = document.getElementById('su-review-snapshot-box');
if (orderListEl) {
const suKeys = Object.keys(activeSingleUseReviewOrder);
if (suKeys.length === 0) {
orderListEl.innerHTML = `<div style="color:var(--text-muted); font-size:13px;">All items above par — no restock order needed.</div>`;
} else {
orderListEl.innerHTML = `
<span class="govuk-hint" style="margin-bottom:8px;">Use − / + or tap a number directly to edit restock quantities right here before sending (0 removes an item).</span>
<div class="govuk-summary-list">
${suKeys.map(name => {
const entry = activeSingleUseReviewOrder[name];
const esc = name.replace(/'/g, "\\'");
return `
<div class="govuk-summary-list__row">
<div class="govuk-summary-list__key">${tItem(name)}</div>
<div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
<div class="stepper" style="margin-right:0; height:30px;">
<button type="button" class="step-btn" style="width:30px; height:30px; font-size:16px;" onclick="adjustReviewItemQty('single-use', '${esc}', -1)">−</button>
<input type="number" min="0" value="${entry.qty}" onchange="setReviewItemQtyDirect('single-use', '${esc}', this.value)" style="width:44px; text-align:center; background:transparent; border:none; color:var(--brand-teal); font-weight:800; font-size:14px;" aria-label="Quantity for ${tItem(name)}">
<button type="button" class="step-btn" style="width:30px; height:30px; font-size:16px;" onclick="adjustReviewItemQty('single-use', '${esc}', 1)">+</button>
</div>
<span style="font-size:11.5px; color:var(--text-muted); font-weight:600; min-width:44px;">${entry.unit}</span>
</div>
</div>
`;
}).join('')}
</div>
`;
}
}
if (extraGridEl) {
extraGridEl.innerHTML = items.map(item => `
<div class="icon-btn" onclick="addSingleUseReviewExtra('${item.name.replace(/'/g, "\\'")}', '${item.unit}', ${item.stock})">
<span class="icon-emoji">${getCatalogIconDisplay(item)}</span>
<span class="icon-label">${tItem(item.name)}</span>
</div>
        `).join('');
}
if (snapshotEl) {
snapshotEl.innerHTML = items.map(item => {
const tracked = isSingleUseTracked(item);
const col = !tracked ? 'var(--text-muted)' : (Number(item.stock) <= Number(item.par) ? 'var(--amber-zone)' : 'var(--green-zone)');
const valTxt = tracked ? `${formatSupplyQty(item.stock, item)} ${item.unit}` : 'Untracked (—)';
return `
<div style="display:flex; justify-content:space-between; font-size:12px; padding:4px 0; border-bottom:1px solid var(--separator-color);">
<span>${tItem(item.name)}</span>
<strong style="color:${col};">${valTxt}</strong>
</div>
`;
}).join('');
}
}
function addSingleUseReviewExtra(name, unit, currentStock) {
if (!activeSingleUseReviewOrder[name]) {
activeSingleUseReviewOrder[name] = { qty: 0, unit: unit, stockAtOrder: currentStock || 0 };
}
activeSingleUseReviewOrder[name].qty += 1;
renderSingleUseReviewScreen();
}
function backFromSingleUseReview() {
switchView(currentReviewingSingleUseDept);
}
function submitSingleUseCountAndOrder() {
if (Date.now() - _lastOrderSubmitGuardTs < 2000) return;
_lastOrderSubmitGuardTs = Date.now();
const deptKey = currentReviewingSingleUseDept;
const label = deptKey === 'foh-single' ? 'FOH Single-Use Stock Count & Order' : 'BOH Single-Use Stock Count & Order';
const timeStr = new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
const dateStr = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
const notesEl = document.getElementById('su-review-notes');
const notes = notesEl ? notesEl.value : '';
const catalogList = departmentCatalogs[deptKey] || [];
Object.keys(activeSingleUseReviewOrder).forEach(itemName => {
const entry = activeSingleUseReviewOrder[itemName];
singleUseOrderedTracker[itemName] = {
qty: entry.qty,
date: `${dateStr}, ${timeStr}`,
staff: currentLoggedInUser,
status: 'requested',
requestedAt: Date.now(),
stockAtOrder: entry.stockAtOrder !== undefined ? entry.stockAtOrder : 0
};
const catItem = catalogList.find(x => x.name === itemName);
if (catItem && catItem.id) {
singleUseAutoOrderToggles[catItem.id] = false;
}
});
const _suNow = Date.now();
sessionHistory.push({
id: 'ord_' + _suNow + '_' + Math.random().toString(36).slice(2, 6),
dateKey: getLocalDateKey(),
type: label,
staff: currentLoggedInUser,
time: timeStr,
createdAt: _suNow,
updatedAt: _suNow,
ordered: Object.keys(activeSingleUseReviewOrder).length > 0,
orderStatus: Object.keys(activeSingleUseReviewOrder).length > 0 ? 'requested' : 'synced',
items: JSON.parse(JSON.stringify(activeSingleUseReviewOrder)),
notes: notes
});
if (notesEl) notesEl.value = '';
showConfirmationSplash(label, activeSingleUseReviewOrder, notes);
}
function renderDepartmentOrderView(deptKey) {
const gridEl = document.getElementById(`grid-${deptKey}`);
const listEl = document.getElementById(`list-${deptKey}`);
if (!gridEl || !listEl) return;
const items = departmentCatalogs[deptKey] || [];
const buildItemBtnHtml = (item) => {
const recent = (typeof findActiveOpenOrderForItem === 'function') ? findActiveOpenOrderForItem(item.name) : recentlyOrderedItems[item.name];
const isConfirmedOrd = recent && (recent.status === 'ordered' || recent.status === 'partial_ordered');
const recentPill = recent
? `<span class="${isConfirmedOrd ? 'ordered-confirmed-pill-flag' : 'requested-pill-flag'}">${isConfirmedOrd ? (currentLang === 'es' ? 'Pedido' : 'Ordered') : (currentLang === 'es' ? 'Solicitado' : 'Requested')}</span>`
: '';
const countVal = (deptIconTally[deptKey] && deptIconTally[deptKey][item.id]) ? deptIconTally[deptKey][item.id] : 0;
const countDisplay = countVal > 0 ? 'inline-block' : 'none';
return `
<div class="icon-btn" id="btn-${deptKey}-${item.id}" onclick="addDeptItemWithAnim('${deptKey}', '${item.id}', '${item.name.replace(/'/g, "\\'")}', '${item.unit}', this)">
${recentPill}
<span class="icon-emoji">${getCatalogIconDisplay(item)}</span>
<span class="icon-label">${tItem(item.name)}</span>
<span class="btn-counter" id="counter-${deptKey}-${item.id}" style="position:absolute; top:-5px; right:-5px; display:${countDisplay};">+${countVal}</span>
</div>
`;
};
const hasGroups = items.some(it => it && it.group);
if (hasGroups) {
const groupOrder = [];
const groupMap = {};
items.forEach(item => {
const gName = (item && item.group) ? item.group : 'Other Supplies';
if (!groupMap[gName]) {
groupMap[gName] = [];
groupOrder.push(gName);
}
groupMap[gName].push(item);
});
gridEl.className = 'supply-section-wrap';
gridEl.innerHTML = groupOrder.map(gName => `
<div class="supply-section-block">
<div class="supply-section-heading">${gName} <span style="opacity:0.65; font-weight:700;">(${groupMap[gName].length})</span></div>
<div class="icon-grid">${groupMap[gName].map(buildItemBtnHtml).join('')}</div>
</div>
`).join('');
} else {
gridEl.className = 'icon-grid';
gridEl.innerHTML = items.map(buildItemBtnHtml).join('');
}
renderDepartmentOrderRows(deptKey);
}
function addDeptItemWithAnim(deptKey, itemId, itemName, unit, btnEl, forceSeparate = false) {
if (!forceSeparate && typeof showAlreadyRequestedBanner === 'function') {
const handled = showAlreadyRequestedBanner(itemName, () => addDeptItemWithAnim(deptKey, itemId, itemName, unit, btnEl, true));
if (handled) return;
}
if (!deptIconTally[deptKey][itemId]) deptIconTally[deptKey][itemId] = 0;
deptIconTally[deptKey][itemId]++;
const counterEl = document.getElementById(`counter-${deptKey}-${itemId}`);
if (counterEl) {
counterEl.style.display = 'inline-block';
counterEl.innerText = '+' + deptIconTally[deptKey][itemId];
}
btnEl.classList.add('success-flash');
setTimeout(() => {
btnEl.classList.remove('success-flash');
if (!deptOrdersState[deptKey][itemName]) {
deptOrdersState[deptKey][itemName] = { qty: 0, unit: unit };
}
deptOrdersState[deptKey][itemName].qty += 1;
renderDepartmentOrderRows(deptKey);
}, 200);
}
function renderDepartmentOrderRows(deptKey) {
const listEl = document.getElementById(`list-${deptKey}`);
if (!listEl) return;
const stateObj = deptOrdersState[deptKey];
const keys = Object.keys(stateObj);
if (keys.length === 0) {
listEl.innerHTML = `<div style="color:var(--text-muted); font-size:13px;">Tap items above to add to order.</div>`;
return;
}
const isSleek = document.body.classList.contains('studio-shell');
if (!isSleek) {
listEl.innerHTML = keys.map(name => {
const entry = stateObj[name];
const escaped = name.replace(/'/g, "\\'");
return `
<div class="item-row">
<div class="item-info">
<span class="item-name">${cleanQueuedItemLabel(name)}</span>
<span class="item-unit" style="font-weight:700;">${formatOrderQtyTotalLabel(entry.qty, entry.unit)}</span>
</div>
<div style="display:flex; align-items:center; gap:8px;">
<div class="stepper">
<button class="step-btn" onclick="updateDeptItemQty('${deptKey}', '${escaped}', -1)">-</button>
<div class="step-val">${entry.qty}</div>
<button class="step-btn" onclick="updateDeptItemQty('${deptKey}', '${escaped}', 1)">+</button>
</div>
<button class="trash-btn" onclick="deleteDeptItem('${deptKey}', '${escaped}')">✕</button>
</div>
</div>
`;
}).join('');
return;
}
const headerHtml = `
<div class="studio-table-header" style="border: 1px solid var(--card-border); border-bottom: none; border-radius: 10px 10px 0 0;">
<input type="checkbox" class="studio-checkbox" checked disabled>
<span>Products Name</span>
<span class="studio-hide-mobile">Unit</span>
<span>Quantity</span>
<span class="studio-hide-mobile">Status</span>
<span></span>
</div>
`;
const rowsHtml = keys.map((name, rIdx) => {
const entry = stateObj[name];
const escaped = name.replace(/'/g, "\\'");
const emoji = getItemEmojiForRow(name);
const radiusStyle = rIdx === keys.length - 1 ? 'border-radius: 0 0 10px 10px;' : 'border-radius: 0;';
return `
<div class="studio-table-row" style="border: 1px solid var(--card-border); border-top: none; ${radiusStyle}">
<input type="checkbox" class="studio-checkbox" checked>
<div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
<span class="studio-item-thumb">${emoji}</span>
<span style="font-weight: 600; font-size: 13.5px; color: var(--text-main);">${cleanQueuedItemLabel(name)}</span>
</div>
<span class="studio-hide-mobile" style="font-size: 12.5px; font-weight: 700; color: var(--text-muted); font-variant-numeric:tabular-nums;">${formatOrderQtyTotalLabel(entry.qty, entry.unit)}</span>
<div class="studio-stepper">
<button type="button" onclick="updateDeptItemQty('${deptKey}', '${escaped}', -1)">−</button>
<span>${entry.qty}</span>
<button type="button" onclick="updateDeptItemQty('${deptKey}', '${escaped}', 1)">+</button>
</div>
<span class="studio-hide-mobile" style="font-size: 12px; font-weight: 600; color: var(--brand-teal);">Queued</span>
<button type="button" onclick="deleteDeptItem('${deptKey}', '${escaped}')" style="background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 14px;" title="Remove">✕</button>
</div>
`;
}).join('');
listEl.innerHTML = headerHtml + rowsHtml;
}
function updateDeptItemQty(deptKey, name, delta) {
const entry = deptOrdersState[deptKey][name];
if (!entry) return;
entry.qty = Math.max(1, entry.qty + delta);
renderDepartmentOrderRows(deptKey);
}
function deleteDeptItem(deptKey, name) {
delete deptOrdersState[deptKey][name];
renderDepartmentOrderRows(deptKey);
}
function submitDepartmentOrder(deptKey, orderTitle) {
if (Date.now() - _lastOrderSubmitGuardTs < 2000) return;
const itemsObj = deptOrdersState[deptKey];
if (!itemsObj || Object.keys(itemsObj).length === 0) {
showInfo('Please add at least one item before submitting.');
return;
}
_lastOrderSubmitGuardTs = Date.now();
const notesEl = document.getElementById(`notes-${deptKey}`);
const notes = notesEl ? notesEl.value : '';
const timeStr = new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
const dateStr = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
const catalogList = departmentCatalogs[deptKey] || [];
Object.keys(itemsObj).forEach(itemName => {
const entry = itemsObj[itemName];
const catItem = catalogList.find(x => x.name === itemName);
singleUseOrderedTracker[itemName] = {
qty: entry.qty,
date: `${dateStr}, ${timeStr}`,
staff: currentLoggedInUser,
status: 'requested',
stockAtOrder: catItem && catItem.stock !== undefined ? catItem.stock : 0
};
if (catItem && catItem.id) {
singleUseAutoOrderToggles[catItem.id] = false;
}
});
const _dpNow = Date.now();
const _dueDateEl = document.getElementById(`delivery-date-${deptKey}`);
const _deptDueDate = _dueDateEl ? String(_dueDateEl.value || '').trim() : '';
const _deptItemsPayload = JSON.parse(JSON.stringify(itemsObj));
if (_deptDueDate && _deptItemsPayload && typeof _deptItemsPayload === 'object') {
Object.keys(_deptItemsPayload).forEach(k => {
if (_deptItemsPayload[k] && typeof _deptItemsPayload[k] === 'object' && !_deptItemsPayload[k].requestedDeliveryDate) {
_deptItemsPayload[k].requestedDeliveryDate = _deptDueDate;
}
});
}
sessionHistory.push({
id: 'ord_' + _dpNow + '_' + Math.random().toString(36).slice(2, 6),
dateKey: getLocalDateKey(),
type: orderTitle,
staff: currentLoggedInUser,
time: timeStr,
ordered: true,
orderStatus: 'requested',
deliveryDueDate: _deptDueDate,
createdAt: _dpNow,
updatedAt: _dpNow,
items: _deptItemsPayload,
notes: notes
});
const submittedCopy = JSON.parse(JSON.stringify(itemsObj));
deptOrdersState[deptKey] = {};
deptIconTally[deptKey] = {};
if (notesEl) notesEl.value = '';
if (_dueDateEl) _dueDateEl.value = '';
showConfirmationSplash(orderTitle, submittedCopy, notes, _deptDueDate);
}
function extractYouTubeId(input) {
if (!input) return 'dQw4w9WgXcQ';
let clean = input.trim();
if (clean.includes('v=')) return clean.split('v=')[1].split('&')[0];
if (clean.includes('youtu.be/')) return clean.split('youtu.be/')[1].split('?')[0];
return clean;
}
function parseTimestampToSeconds(timeStr) {
if (!timeStr) return 0;
const parts = timeStr.trim().split(':').map(Number);
if (parts.length === 2) return (parts[0] * 60) + (parts[1] || 0);
if (parts.length === 3) return (parts[0] * 3600) + (parts[1] * 60) + (parts[2] || 0);
return Number(timeStr) || 0;
}
function filterTrainingCategory(cat, btnElement) {
currentTrainingCategory = cat;
document.querySelectorAll('#view-training .training-filter-btn').forEach(b => b.classList.remove('active'));
if (btnElement) btnElement.classList.add('active');
renderTrainingGuides();
}
function playEmbeddedVideo(modId, ytId, startSeconds = 0) {
const container = document.getElementById('video-box-' + modId);
if (!container) return;
const cleanYt = extractYouTubeId(ytId);
container.innerHTML = '<iframe src="ht' + 'tps://www.youtube.com/embed/' + cleanYt + '?autoplay=1&rel=0&start=' + startSeconds + '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>';
}
function jumpToChapter(modId, ytId, timeStr, chipEl) {
const secs = parseTimestampToSeconds(timeStr);
playEmbeddedVideo(modId, ytId, secs);
const card = document.getElementById('video-box-' + modId)?.parentElement;
if (card) {
card.querySelectorAll('.chapter-chip').forEach(c => c.classList.remove('active-chapter'));
}
if (chipEl) chipEl.classList.add('active-chapter');
}
function isSectionHeaderStep(stepText) {
if (!stepText) return false;
const trimmed = stepText.trim();
return trimmed.startsWith('---') && trimmed.endsWith('---');
}
function cleanSectionHeaderStep(stepText) {
return stepText.trim().replace(/^---+\s*/, '').replace(/\s*---+$/, '');
}
let managerDailyRequests = [
{
id: 'mreq-1',
textEn: 'Pre-portion 40 cups of Salsa Verde & Roja (2oz) at 11:30 AM before lunch service',
textEs: 'Porcionar 40 vasitos de Salsa Verde y Roja (2oz) a las 11:30 AM antes del servicio',
author: 'Management',
time: '11:30 AM',
doneBy: null
},
{
id: 'mreq-2',
textEn: 'Verify all 550g retail stew tubs in the front display fridge have updated date labels',
textEs: 'Verificar que todos los contenedores de guiso de 550g en el refri tengan etiqueta de fecha',
author: 'Management',
time: 'Today',
doneBy: null
}
];
function renderManagerDailyRequestsBox() {
const box = document.getElementById('manager-daily-requests-box');
if (!box) return;
const doneCount = managerDailyRequests.filter(r => Boolean(r.doneBy)).length;
const totalCount = managerDailyRequests.length;
const allDone = totalCount > 0 && doneCount === totalCount;
if (allDone && !adminRequestsForceExpanded) {
box.style.padding = '0';
box.style.border = 'none';
box.style.background = 'transparent';
box.innerHTML = `
<div class="completed-green-bar">
<div style="display:flex; align-items:center; gap:8px; min-width:0;">
<span style="font-size:16px;">✓</span>
<span>${currentLang === 'es' ? `¡Buen trabajo! • Solicitudes del Gerente Completadas (${doneCount}/${totalCount})` : `Good job • Manager Daily Requests Complete (${doneCount}/${totalCount})`}</span>
</div>
<div style="display:flex; gap:6px; align-items:center;">
<button type="button" class="completed-green-bar-btn" onclick="toggleAdminRequestsExpand()">
${currentLang === 'es' ? 'Ver' : 'View'}
</button>
<button type="button" class="completed-green-bar-btn" onclick="promptAddManagerDailyRequest()">
                +
</button>
</div>
</div>
`;
return;
}
box.style.padding = '16px';
box.style.border = '1px solid oklch(52% 0.12 22 / 45%)';
box.style.borderLeft = '4px solid var(--brand-red)';
box.style.background = 'var(--card-bg)';
const itemsHtml = managerDailyRequests.length === 0
? `<div style="font-size: 12px; color: var(--text-muted); padding: 6px 0;">${currentLang === 'es' ? 'No hay solicitudes especiales del gerente hoy.' : 'No special manager requests posted for today.'}</div>`
: managerDailyRequests.map((req, idx) => {
const isDone = Boolean(req.doneBy);
const text = (currentLang === 'es' && req.textEs) ? req.textEs : req.textEn;
return `
<label class="sop-checkbox-item" style="justify-content: space-between; align-items: center;">
<div style="display: flex; align-items: flex-start; gap: 10px; flex: 1;">
<input type="checkbox" ${isDone ? 'checked' : ''} onchange="toggleManagerRequestTick(${idx}, this.checked)">
<span style="${isDone ? 'text-decoration: line-through; color: var(--text-muted);' : 'color: var(--text-main); font-weight: 600;'}">${text}</span>
</div>
<div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
${isDone
? `<span style="font-size: 10px; font-weight: 700; color: var(--green-zone);">✓ ${req.doneBy}</span>`
: `<span style="font-size: 10px; color: var(--text-muted);">${req.time || ''}</span>`}
${(isAdminUser(currentLoggedInUser) || (req.author && req.author === currentLoggedInUser)) ? `
<button type="button" onclick="event.preventDefault(); editManagerDailyRequest(${idx});" style="background: none; border: none; color: var(--brand-teal); font-size: 13px; cursor: pointer; padding: 2px 4px;" title="Edit">✎</button>
<button type="button" onclick="event.preventDefault(); removeManagerDailyRequest(${idx});" style="background: rgba(239,68,68,0.12); border: 1px solid rgba(239,68,68,0.35); border-radius: 6px; color: var(--red-zone); font-size: 12px; font-weight: 900; cursor: pointer; padding: 2px 7px;" title="Delete">✕</button>
                  ` : '' }
</div>
</label>
`;
}).join('');
box.innerHTML = `
<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--card-border); flex-wrap: wrap; gap: 8px;">
<div>
<span style="font-size: 11px; font-weight: 800; color: ${allDone ? 'var(--green-zone)' : 'var(--brand-red)'}; text-transform: uppercase; letter-spacing: 0.06em;">
${currentLang === 'es' ? `Solicitudes Diarias del Gerente (${doneCount}/${totalCount})` : `Manager Daily Requests & Notices (${doneCount}/${totalCount})`}
</span>
<div style="font-size: 11px; color: var(--text-muted);">
${currentLang === 'es' ? 'Marca cada solicitud del gerente al completarla durante tu turno' : 'Tick off special manager requests and daily notices as you complete them'}
</div>
</div>
<div style="display:flex; gap:6px; align-items:center;">
${allDone ? `<button type="button" class="completed-green-bar-btn" onclick="toggleAdminRequestsExpand()">${currentLang === 'es' ? 'Ocultar ▲' : 'Collapse ▲'}</button>` : ''}
<button type="button" onclick="promptAddManagerDailyRequest()" style="background: var(--bg-layer-2); border: 1px solid var(--card-border); color: var(--text-main); padding: 5px 10px; border-radius: 8px; font-size: 11px; font-weight: 700; cursor: pointer;">
${currentLang === 'es' ? '+ Agregar Solicitud' : '+ Add Request'}
</button>
</div>
</div>
<div>${itemsHtml}</div>
`;
}
function toggleManagerRequestTick(idx, isChecked) {
if (!managerDailyRequests[idx]) return;
const req = managerDailyRequests[idx];
const todayKey = getLocalDateKey();
req.requestDate = req.requestDate || todayKey;
req.doneBy = isChecked ? currentLoggedInUser : null;
req.completedAt = isChecked ? new Date().toISOString() : null;
req.completedDate = isChecked ? todayKey : null;
if (isChecked && activeProcedureAlert && activeProcedureAlert.id === req.id) {
dismissProcedureToastById(activeProcedureAlert.id);
activeProcedureAlert = null;
}
const totalReq = managerDailyRequests.length;
const doneReq = managerDailyRequests.filter(r => Boolean(r.doneBy)).length;
if (isChecked && totalReq > 0 && doneReq === totalReq) {
adminRequestsForceExpanded = false;
if (activeProcedureAlert) {
dismissProcedureToastById(activeProcedureAlert.id);
activeProcedureAlert = null;
}
triggerBalloonCelebration(
currentLang === 'es' ? '¡Buen trabajo! Solicitudes de Admin completas' : 'Good job • Admin requests complete',
false
);
}
saveSombrerosState();
refreshAllAdminRequestViews();
}
function promptAddManagerDailyRequest() {
requireManagerPIN(() => {
showModal({
title: currentLang === 'es' ? 'Nueva Solicitud Diaria del Gerente' : 'Add Manager Daily Request',
text: currentLang === 'es' ? 'Escribe la tarea o aviso para que el equipo la marque en su checklist:' : 'Enter a daily request or special task for staff to tick off in their checklist:',
type: 'input',
onConfirm: (val) => {
if (val && val.trim() !== '') {
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const todayKey = getLocalDateKey();
const newId = 'mreq-' + Date.now();
managerDailyRequests.unshift({
id: newId,
textEn: val.trim(),
textEs: val.trim(),
author: currentLoggedInUser,
time: timeStr,
requestDate: todayKey,
doneBy: null,
completedAt: null,
completedDate: null
});
adminRequestsForceExpanded = false;
saveSombrerosState();
refreshAllAdminRequestViews();
}
}
});
});
}
function refreshAllAdminRequestViews() {
renderManagerDailyRequestsBox();
if (typeof renderAdminCommandCenter === 'function') {
try { renderAdminCommandCenter(); } catch (e) {}
}
if (document.getElementById('view-home') && document.getElementById('view-home').classList.contains('active')) {
renderChefPersonalChecklistCard();
renderCashierPersonalDashboard();
}
if (document.getElementById('view-feedback') && document.getElementById('view-feedback').classList.contains('active')) {
renderFeedbackView();
}
}
function removeManagerDailyRequest(idx) {
requireManagerPIN(() => {
managerDailyRequests.splice(idx, 1);
saveSombrerosState();
refreshAllAdminRequestViews();
});
}
function editManagerDailyRequest(idx) {
requireManagerPIN(() => {
const req = managerDailyRequests[idx];
if (!req) return;
const currentText = (currentLang === 'es' && req.textEs) ? req.textEs : req.textEn;
showModal({
title: currentLang === 'es' ? 'Editar Solicitud de Admin' : 'Edit Admin Request',
text: currentLang === 'es' ? 'Actualiza el texto de la solicitud:' : 'Update the admin request text:',
type: 'input',
confirmLabel: currentLang === 'es' ? 'Guardar ✓' : 'Save ✓',
onConfirm: (val) => {
if (val && val.trim() !== '') {
const trimmed = val.trim();
req.textEn = trimmed;
req.textEs = trimmed;
saveSombrerosState();
refreshAllAdminRequestViews();
}
}
});
const inp = document.getElementById('modal-input');
if (inp) inp.value = currentText;
});
}
function renderTrainingGuides() {
renderManagerDailyRequestsBox();
if (typeof renderWeeklyAssignmentsOverviewCard === 'function') renderWeeklyAssignmentsOverviewCard();
const container = document.getElementById('training-cards-grid');
if (!container) return;
container.innerHTML = '';
if (currentTrainingCategory === 'logs') {
renderSubmissionsLog();
return;
}
const isKitchenUser = isKitchenOrManagementRole(currentLoggedInUser);
const roleScopedModules = trainingModules.filter(m => {
if (isKitchenUser) return m.category.startsWith('kitchen_');
return m.category.startsWith('caja_');
});
const filtered = roleScopedModules.filter(m => currentTrainingCategory === 'all' || m.category === currentTrainingCategory);
const activeUserCol = getEmployeeColor(currentLoggedInUser);
const categoryBadgeMap = {
kitchen_weekly: { labelEn: 'KITCHEN WEEKLY', labelEs: 'COCINA SEMANAL', color: 'var(--brand-teal)' },
kitchen_daily: { labelEn: 'KITCHEN DAILY', labelEs: 'COCINA DIARIO', color: 'var(--brand-teal)' },
caja_morning: { labelEn: 'CASHIER MORNING', labelEs: 'CAJERO APERTURA', color: 'var(--amber-zone)' },
caja_midday: { labelEn: 'CASHIER MIDDAY & HANDOVER', labelEs: 'CAJERO TURNO Y CAMBIO', color: 'var(--amber-zone)' },
caja_evening: { labelEn: 'CASHIER EVENING & CLOSING', labelEs: 'CAJERO CIERRE Y CORTE', color: 'var(--amber-zone)' },
caja_weekly: { labelEn: 'CASHIER WEEKLY CLEANING', labelEs: 'CAJERO LIMPIEZA SEMANAL', color: 'var(--amber-zone)' }
};
filtered.forEach(mod => {
if (!checklistProgressState[mod.id]) checklistProgressState[mod.id] = {};
const displayTitle = (currentLang === 'es' && mod.titleEs) ? mod.titleEs : mod.title;
const submittedInfo = completedChecklistsToday[mod.id];
if (submittedInfo && !submittedInfo.expanded) {
container.innerHTML += `
<div class="training-card" style="border: 1.5px solid var(--green-zone); border-left: 6px solid var(--green-zone); background: rgba(16, 185, 129, 0.10); margin-bottom: 12px;">
<div style="padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
<div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
<span style="font-size: 20px;">✓</span>
<div>
<div style="font-size: 14px; font-weight: 900; color: var(--green-zone);">
${currentLang === 'es' ? `¡Buen trabajo! • ${displayTitle}` : `Good job • ${displayTitle}`}
</div>
<div style="font-size: 11px; color: var(--text-muted);">
${currentLang === 'es'
? `Enviado por ${submittedInfo.staff} a las ${submittedInfo.time} (${submittedInfo.completedCount}/${submittedInfo.totalCount} tareas)`
: `Submitted by ${submittedInfo.staff} at ${submittedInfo.time} (${submittedInfo.completedCount}/${submittedInfo.totalCount} tasks)`}
</div>
</div>
</div>
<button type="button" class="completed-green-bar-btn" onclick="toggleCompletedChecklistCardView('${mod.id}')">
${currentLang === 'es' ? 'Ver / Revisar' : 'View / Double-Check'}
</button>
</div>
</div>
`;
return;
}
const sections = parseChecklistSections(mod);
const totalActionableSteps = sections.reduce((acc, s) => acc + s.total, 0);
const completedCount = sections.reduce((acc, s) => acc + s.completed, 0);
const isEditingThis = (editingChecklistModId === mod.id && _checklistEditDraft && _checklistEditDraft.modId === mod.id);
const stepsHtml = isEditingThis ? renderInlineChecklistEditorHTML(mod) : renderChecklistSectionsHTML(mod, null);
const editBtnHtml = isEditingThis
? `<button type="button" onclick="saveInlineChecklistEditor()" style="background:var(--green-zone); border:none; color:#0F172A; padding:4px 11px; border-radius:6px; font-size:10.5px; font-weight:900; cursor:pointer;">✓ Save</button>
<button type="button" onclick="cancelInlineChecklistEditor()" style="background:none; border:1px solid var(--card-border); color:var(--text-muted); padding:4px 9px; border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer;">Cancel</button>`
: `<button type="button" onclick="promptEditChecklist('${mod.id}')" style="background:none; border:1px solid var(--card-border); color:var(--text-secondary); padding:3px 9px; border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer;">✎ Edit Tasks</button>`;
const catMeta = categoryBadgeMap[mod.category] || { labelEn: 'CHECKLIST', labelEs: 'CHECKLIST', color: 'var(--brand-teal)' };
const badgeText = currentLang === 'es' ? catMeta.labelEs : catMeta.labelEn;
const collapseTopBarHtml = submittedInfo
? `
<div class="completed-green-bar" style="margin-bottom: 10px;">
<span>✓ ${currentLang === 'es' ? `¡Buen trabajo! • Enviado a las ${submittedInfo.time}` : `Good job • Submitted at ${submittedInfo.time}`}</span>
<button type="button" class="completed-green-bar-btn" onclick="toggleCompletedChecklistCardView('${mod.id}')">
${currentLang === 'es' ? 'Minimizar Tarjeta ▲' : 'Minimize Card ▲'}
</button>
</div>
          `
: '';
container.innerHTML += `
<div class="training-card">
<div style="padding: 16px;">
${collapseTopBarHtml}
<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; flex-wrap:wrap;">
<span style="font-size: 10px; font-weight: 800; letter-spacing: 0.08em; color: ${catMeta.color}; text-transform: uppercase;">${badgeText}</span>
<div style="display: flex; gap: 6px; align-items:center;">
<button type="button" onclick="openFocusedVideoGuide('${mod.id}')" style="background:none; border:1px solid var(--card-border); color:var(--brand-teal); padding:3px 8px; border-radius:6px; font-size:10px; font-weight:700; cursor:pointer;">▶ Video Guide</button>
${editBtnHtml}
</div>
</div>
<h3 style="font-size: 16px; font-weight: 800; color: var(--text-main); margin-bottom: 12px;">${displayTitle}</h3>
<div style="background: var(--bg-dark); padding: 14px; border-radius: 12px; border: 1px solid var(--card-border);">
<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; padding-bottom: 8px; border-bottom: 1px solid var(--card-border);">
<span style="font-size: 11px; font-weight: 800; color: var(--brand-teal); text-transform: uppercase; letter-spacing: 0.05em;">
${currentLang === 'es' ? `Lista de Tareas (${completedCount} / ${totalActionableSteps} Completadas)` : `Shift Checklist (${completedCount} / ${totalActionableSteps} Completed)`}
</span>
<span style="font-size: 11px; color: var(--text-muted);">
${currentLang === 'es' ? 'Usuario:' : 'Staff:'} <strong style="color: ${activeUserCol};">${currentLoggedInUser}</strong>
</span>
</div>
${stepsHtml}
<div style="margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--card-border);">
<label style="display: block; font-size: 11px; font-weight: 800; color: var(--brand-teal); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 6px;">
${currentLang === 'es' ? 'Notas / Comentarios del Turno (Opcional)' : 'Shift Notes / Comments (Optional)'}
</label>
<textarea id="chk-notes-${mod.id}" class="notes-box" style="min-height: 62px; margin-bottom: 10px; font-size: 12.5px; padding: 10px;" placeholder="${currentLang === 'es' ? 'Escribe cualquier nota o eventualidad del turno aquí...' : 'Add a note if something came up during your shift...'}" oninput="checklistNotesState['${mod.id}'] = this.value; saveSombrerosState();">${checklistNotesState[mod.id] || ''}</textarea>
<div style="display: flex; justify-content: flex-end; align-items: center;">
<button type="button" onclick="submitSOPChecklist('${mod.id}')" class="btn-primary" style="background: var(--green-zone); color: white; border: none; padding: 9px 18px; border-radius: 8px; font-size: 12px; font-weight: 800; cursor: pointer;">
${currentLang === 'es' ? 'Enviar Checklist ✓' : 'Submit Checklist ✓'}
</button>
</div>
</div>
</div>
</div>
</div>
`;
});
renderSubmissionsLog();
}
let focusedVideoModuleId = null;
function openFocusedVideoGuide(modId) {
focusedVideoModuleId = modId || null;
switchView('video-guides');
}
function openFocusedVideoGuideForCurrentTab() {
if (currentTrainingCategory && currentTrainingCategory !== 'all' && currentTrainingCategory !== 'logs') {
const match = trainingModules.find(m => m.category === currentTrainingCategory);
if (match) {
openFocusedVideoGuide(match.id);
return;
}
}
openFocusedVideoGuide(null);
}
function renderVideoGuidesView() {
const grid = document.getElementById('video-guides-cards-grid');
if (!grid) return;
const isKitchenUser = isKitchenOrManagementRole(currentLoggedInUser);
const roleScopedModules = trainingModules.filter(m => {
if (isKitchenUser) return m.category.startsWith('kitchen_');
return m.category.startsWith('caja_');
});
const modulesToShow = focusedVideoModuleId
? trainingModules.filter(m => m.id === focusedVideoModuleId)
: roleScopedModules;
grid.style.display = 'grid';
grid.style.gridTemplateColumns = focusedVideoModuleId ? '1fr' : 'repeat(auto-fit, minmax(340px, 1fr))';
grid.style.gap = '16px';
const filterBannerHtml = focusedVideoModuleId && roleScopedModules.length > 1
? `
<div style="grid-column: 1 / -1; display: flex; justify-content: space-between; align-items: center; background: var(--bg-layer-2); border: 1px solid var(--card-border); padding: 10px 14px; border-radius: 10px; margin-bottom: 4px;">
<span style="font-size: 12px; color: var(--text-secondary); font-weight: 600;">
${currentLang === 'es' ? 'Mostrando solo el video de este checklist' : 'Showing video guide for your selected shift checklist only'}
</span>
<button type="button" onclick="openFocusedVideoGuide(null)" style="background: var(--card-bg); border: 1px solid var(--card-border); color: var(--brand-teal); padding: 5px 10px; border-radius: 8px; font-size: 11px; font-weight: 700; cursor: pointer;">
${currentLang === 'es' ? 'Ver Todos los Videos' : 'Show All Videos'}
</button>
</div>
        `
: '';
grid.innerHTML = filterBannerHtml + modulesToShow.map(mod => {
const displayTitle = (currentLang === 'es' && mod.titleEs) ? mod.titleEs : mod.title;
const displayDesc = (currentLang === 'es' && mod.descriptionEs) ? mod.descriptionEs : mod.description;
const vidBoxId = 'vidguide-' + mod.id;
const chaptersHtml = (mod.chapters || []).map(ch => `
<button type="button" class="chapter-chip" onclick="jumpToChapter('${vidBoxId}', '${mod.youtubeId}', '${ch.time}', this)">
<span class="chapter-time-badge">▶ ${ch.time}</span>
<span>${ch.label}</span>
</button>
        `).join('');
return `
<div class="training-card" style="padding: 16px; width: 100%; max-width: 100%;">
<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
<span style="font-size: 10px; font-weight: 800; color: var(--brand-teal); text-transform: uppercase; letter-spacing: 0.06em;">
${currentLang === 'es' ? 'Video Guía y Capítulos' : 'How-To Training Video & Chapters'}
</span>
<div style="display: flex; gap: 6px;">
<button type="button" onclick="promptEditVideoLink('${mod.id}')" style="background:none; border:1px solid var(--card-border); color:var(--text-muted); padding:2px 8px; border-radius:6px; font-size:10px; cursor:pointer;">Edit Link</button>
<button type="button" onclick="promptEditChapters('${mod.id}')" style="background:none; border:1px solid var(--card-border); color:var(--text-muted); padding:2px 8px; border-radius:6px; font-size:10px; cursor:pointer;">Edit Chapters</button>
</div>
</div>
<h3 style="font-size: 16px; font-weight: 800; color: var(--text-main); margin-bottom: 10px;">${displayTitle}</h3>
<div class="video-container-box" id="video-box-${vidBoxId}" style="border-radius: 10px; overflow: hidden; margin-bottom: 10px;">
<div class="video-placeholder-overlay" onclick="playEmbeddedVideo('${vidBoxId}', '${mod.youtubeId}', 0)">
<div class="play-btn-circle">▶</div>
<div style="font-weight: 700; font-size: 14px; margin-bottom: 4px; max-width: 90%;">${displayTitle}</div>
<div style="font-size: 11px; color: var(--brand-teal);">${currentLang === 'es' ? 'Toca para ver el video de capacitación' : 'Tap to Watch Training Video'}</div>
</div>
</div>
<p style="font-size: 12px; color: var(--text-muted); margin-bottom: 10px; line-height: 1.5;">${displayDesc}</p>
<div style="display:flex; flex-wrap:wrap; gap:6px;">${chaptersHtml}</div>
</div>
`;
}).join('');
}
function toggleSOPCheckbox(modId, stepIdx, isChecked) {
if (!checklistProgressState[modId]) checklistProgressState[modId] = {};
checklistProgressState[modId][stepIdx] = isChecked;
if (modId === 'caja-weekly-cleaning' || modId === 'kitchen-weekly-coc') {
weeklyChecklistWeekKey = getCurrentWeekMondayKey();
if (!weeklyChecklistMeta[modId]) weeklyChecklistMeta[modId] = {};
if (isChecked) {
const shortDays = currentLang === 'es' ? ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'] : ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
weeklyChecklistMeta[modId][stepIdx] = {
staff: currentLoggedInUser || 'Staff',
day: shortDays[new Date().getDay()]
};
} else {
delete weeklyChecklistMeta[modId][stepIdx];
}
}
if (isChecked && modId === 'caja-evening-closing') {
const eveMod = trainingModules.find(m => m.id === 'caja-evening-closing');
const todayCashOutDone = (cashOutEntries || []).some(e => e.dateKey === getLocalDateKey());
if (!todayCashOutDone && !cashierHomeCashOutExpanded && isEveningChecklistReadyForCashOut(eveMod)) {
cashierHomeCashOutExpanded = true;
cashierHomeCashOutUserToggled = false;
}
}
saveSombrerosState();
if (document.getElementById('view-training').classList.contains('active')) {
renderTrainingGuides();
}
if (document.getElementById('view-home').classList.contains('active')) {
renderChefPersonalChecklistCard();
renderCashierPersonalDashboard();
}
}
function submitSOPChecklist(modId, bypassCriticalCheck = false) {
const mod = trainingModules.find(m => m.id === modId);
if (!mod) return;
const modState = checklistProgressState[modId] || {};
const sections = parseChecklistSections(mod);
const total = sections.reduce((acc, s) => acc + s.total, 0);
const completed = sections.reduce((acc, s) => acc + s.completed, 0);
if (!bypassCriticalCheck) {
const missedCritical = [];
sections.forEach(sec => {
sec.items.forEach(item => {
const upper = (item.text || '').toUpperCase();
const isCritical = upper.includes('CRITICAL') || upper.includes('CRÍTICO') || upper.includes('HIGH IMPORTANCE') || upper.includes('ALTA IMPORTANCIA') || upper.includes('$300');
if (isCritical && !item.checked) {
missedCritical.push({ secIdx: sec.secIdx, stepIdx: item.stepIdx, text: item.text });
}
});
});
if (missedCritical.length > 0) {
checklistValidationErrors[modId] = missedCritical;
if (document.getElementById('view-training')?.classList.contains('active')) renderTrainingGuides();
if (document.getElementById('view-home')?.classList.contains('active')) {
renderChefPersonalChecklistCard();
renderCashierPersonalDashboard();
}
setTimeout(() => {
document.getElementById(`govuk-err-sum-${modId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}, 50);
return;
}
}
delete checklistValidationErrors[modId];
activeTaskListSectionByMod[modId] = null;
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const noteText = (checklistNotesState[modId] || '').trim();
const todayDateKey = getLocalDateKey();
const shortDayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const missedTasksList = [];
const completedTasksList = [];
sections.forEach(s => {
s.items.forEach(it => {
if (it.checked) completedTasksList.push(it.text);
else missedTasksList.push(it.text);
});
});
const pctVal = total > 0 ? Math.round((completed / total) * 100) : 100;
const isWeeklyMod = (mod.category === 'caja_weekly' || mod.category === 'kitchen_weekly');
const deptKey = mod.category.startsWith('kitchen_') ? 'kitchen' : 'cashier';
if (missedTasksList.length > 0 && typeof triggerAdminNotificationAlert === 'function') {
  const repeatReq = Math.max(2, Number(adminNotifyConfig.repeatMissThreshold || 2));
  const priorLogs = (checklistSubmissionsLog || []).filter(entry =>
    entry && entry.modId === mod.id && (!currentLoggedInUser || entry.staff === currentLoggedInUser)
  );
  const repeatedTasks = [];
  missedTasksList.forEach(taskTxt => {
    let streak = 1;
    for (let i = 0; i < priorLogs.length; i++) {
      const prevMissed = Array.isArray(priorLogs[i].missedTasks) ? priorLogs[i].missedTasks : [];
      if (prevMissed.indexOf(taskTxt) !== -1) {
        streak++;
      } else {
        break;
      }
    }
    if (streak >= repeatReq) {
      repeatedTasks.push(`${taskTxt} (${streak}x in a row)`);
    }
  });
  if (repeatedTasks.length > 0) {
    const modLabel = (currentLang === 'es' && mod.titleEs) ? mod.titleEs : mod.title;
    triggerAdminNotificationAlert('checklist_missed', {
      title: `${modLabel} — ${repeatedTasks.length} task(s) missed ${repeatReq}+ times`,
      staff: currentLoggedInUser || 'Staff',
      summary: `Repeatedly missed: ${repeatedTasks.slice(0, 4).join('; ')}${repeatedTasks.length > 4 ? '...' : ''}`
    });
  }
  if (isWeeklyMod) {
    const wkThreshold = Math.max(2, Number(adminNotifyConfig.weeklyOverdueWeeks || 4));
    const cutoffDate = new Date(Date.now() - wkThreshold * 7 * 24 * 60 * 60 * 1000);
    const cutoffKey = getLocalDateKey(cutoffDate);
    const overdueWeekly = [];
    sections.forEach(sec => {
      sec.items.forEach(it => {
        if (!it.checked) {
          const seenCompletedRecently = (checklistHistoryArchive || []).some(rec =>
            rec && rec.modId === mod.id && rec.dateKey >= cutoffKey &&
            Array.isArray(rec.completedTasks) && rec.completedTasks.indexOf(it.text) !== -1
          );
          if (!seenCompletedRecently) {
            overdueWeekly.push(it.text);
          }
        }
      });
    });
    if (overdueWeekly.length > 0) {
      triggerAdminNotificationAlert('weekly_overdue', {
        title: `${overdueWeekly.length} weekly task(s) not done in ${wkThreshold}+ wks`,
        staff: currentLoggedInUser || 'Staff',
        summary: `Overdue (${wkThreshold}+ weeks): ${overdueWeekly.slice(0, 4).join('; ')}${overdueWeekly.length > 4 ? '...' : ''}`
      });
    }
  }
}
if (typeof recordImmutableManualEntry === 'function') {
const _mTit = (currentLang === 'es' && mod.titleEs) ? mod.titleEs : mod.title;
recordImmutableManualEntry('checklists', 'checklist_submitted', _mTit + ' (' + completed + '/' + total + ', ' + pctVal + '%)' + (noteText ? ' — ' + noteText : ''), { modId: mod.id, modTitle: _mTit, completed: completed, total: total, missedTasks: missedTasksList, notes: noteText });
}
checklistSubmissionsLog.unshift({
modId: mod.id,
modTitle: (currentLang === 'es' && mod.titleEs) ? mod.titleEs : mod.title,
staff: currentLoggedInUser,
time: timeStr,
dateKey: todayDateKey,
completedCount: completed,
totalCount: total,
pct: pctVal,
notes: noteText,
missedTasks: missedTasksList
});
if (typeof recordChecklistHistoryEntry === 'function') {
recordChecklistHistoryEntry({
id: `${todayDateKey}_${mod.id}`,
dateKey: todayDateKey,
dayName: shortDayNames[new Date().getDay()],
time: timeStr,
modId: mod.id,
modTitle: mod.title,
category: mod.category,
dept: deptKey,
isWeekly: isWeeklyMod,
staff: currentLoggedInUser || 'Staff',
completedCount: completed,
totalCount: total,
pct: pctVal,
notes: noteText,
missedTasks: missedTasksList,
completedTasks: completedTasksList,
autoArchived: false
});
}
completedChecklistsToday[modId] = {
time: timeStr,
staff: currentLoggedInUser,
completedCount: completed,
totalCount: total,
notes: noteText,
expanded: false
};
triggerBalloonCelebration(
currentLang === 'es'
? `¡Buen trabajo, ${currentLoggedInUser}! Checklist enviado`
: `Good job, ${currentLoggedInUser}! Checklist complete`,
true
);
saveSombrerosState();
if (document.getElementById('view-training').classList.contains('active')) {
renderTrainingGuides();
}
if (document.getElementById('view-home').classList.contains('active')) {
renderChefPersonalChecklistCard();
renderCashierPersonalDashboard();
}
}
function renderSubmissionsLog() {
const logEl = document.getElementById('training-submissions-log');
const countEl = document.getElementById('submission-total-count');
if (!logEl) return;
if (countEl) countEl.innerText = `${checklistSubmissionsLog.length} Submissions Today`;
if (checklistSubmissionsLog.length === 0) {
logEl.innerHTML = `<div style="color:var(--text-muted); font-size:12px; padding:12px; background:var(--card-bg); border-radius:10px; border:1px solid var(--card-border);">No checklists submitted yet today.</div>`;
return;
}
logEl.innerHTML = checklistSubmissionsLog.map(entry => {
const col = getEmployeeColor(entry.staff);
const noteHtml = entry.notes
? `<div style="margin-top:6px; font-size:11.5px; color:var(--amber-zone); background:rgba(245,158,11,0.1); border-left:2.5px solid var(--amber-zone); padding:4px 8px; border-radius:4px;"><strong>${currentLang === 'es' ? 'Nota:' : 'Note:'}</strong> ${entry.notes}</div>`
: '';
return `
<div style="background:var(--card-bg); border:1px solid var(--card-border); border-left:4px solid ${col}; border-radius:10px; padding:10px 14px; margin-bottom:8px;">
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
<div>
<div style="font-size:13px; font-weight:800; color:var(--text-main);">${entry.modTitle}</div>
<div style="font-size:11px; color:var(--text-muted);">Submitted by <strong style="color:${col};">${entry.staff}</strong> at ${entry.time}</div>
</div>
<span style="font-size:11px; font-weight:800; color:var(--green-zone); background:rgba(34,197,94,0.14); border:1px solid var(--green-zone); padding:3px 8px; border-radius:999px; flex-shrink:0;">
                ✓ ${entry.completedCount}/${entry.totalCount}
</span>
</div>
${noteHtml}
</div>
`;
}).join('');
}
function promptAddTrainingVideo() {
requireManagerPIN(() => {
showModal({
title: 'Add New Shift Checklist / Video',
text: 'Fill out details for the new training guide or shift checklist:',
type: 'video-inputs',
onConfirm: (data) => {
if (data.title && data.title.trim() !== '') {
const stepsArray = data.steps ? data.steps.split(',').map(s => s.trim()).filter(Boolean) : ['Complete module steps.'];
trainingModules.unshift({
id: 'vid-' + Date.now(),
title: data.title.trim(),
category: data.category,
youtubeId: extractYouTubeId(data.yt),
description: 'Custom shift checklist added by Sombreros Management.',
chapters: [{ time: '0:00', label: 'Introduction' }],
steps: stepsArray
});
renderTrainingGuides();
}
}
});
});
}
function promptEditVideoLink(modId) {
requireManagerPIN(() => {
const mod = trainingModules.find(m => m.id === modId);
if (!mod) return;
showModal({
title: 'Update YouTube Link / ID',
text: `Enter new YouTube URL or ID for "${mod.title}":`,
type: 'input',
onConfirm: (newUrl) => {
if (newUrl && newUrl.trim() !== '') {
mod.youtubeId = extractYouTubeId(newUrl);
renderTrainingGuides();
}
}
});
});
}
function promptEditChapters(modId) {
requireManagerPIN(() => {
const mod = trainingModules.find(m => m.id === modId);
if (!mod) return;
const editorEl = document.getElementById('modal-editor-container');
const currentText = (mod.chapters || []).map(c => `${c.time} | ${c.label}`).join('\n');
editorEl.innerHTML = `
<p style="font-size:11px; color:var(--text-muted); margin-bottom:6px;">One chapter per line in format <code>MM:SS | Chapter Title</code>:</p>
<textarea id="chapter-bulk-editor" class="notes-box" style="min-height:130px; margin-bottom:0; font-family:monospace; font-size:12px;">${currentText}</textarea>
`;
showModal({
title: 'Edit Video Chapters',
text: mod.title,
type: 'custom-editor',
onConfirm: () => {
const raw = document.getElementById('chapter-bulk-editor').value;
mod.chapters = raw.split('\n').map(line => {
const parts = line.split('|');
return {
time: (parts[0] || '0:00').trim(),
label: (parts[1] || 'Section').trim()
};
}).filter(c => c.label);
renderTrainingGuides();
}
});
});
}
function promptEditChecklist(modId) {
requireManagerPIN(() => {
const mod = trainingModules.find(m => m.id === modId);
if (!mod) return;
const isEs = Boolean(currentLang === 'es' && Array.isArray(mod.stepsEs) && mod.stepsEs.length === mod.steps.length);
const srcSteps = (isEs ? mod.stepsEs : mod.steps) || [];
const otherSteps = (isEs ? mod.steps : (mod.stepsEs || mod.steps)) || [];
const assignMap = (checklistStepAssignees && checklistStepAssignees[mod.id]) ? checklistStepAssignees[mod.id] : {};
editingChecklistModId = mod.id;
_checklistEditDraft = {
modId: mod.id,
isEs: isEs,
rows: srcSteps.map((txt, i) => ({
text: String(txt || ''),
otherText: String(otherSteps[i] !== undefined ? otherSteps[i] : txt || ''),
isHeader: isSectionHeaderStep(txt),
assignee: String(assignMap[i] || '')
}))
};
renderTrainingGuides();
});
}

function cancelInlineChecklistEditor() {
editingChecklistModId = null;
_checklistEditDraft = null;
renderTrainingGuides();
}

function updateInlineDraftText(rowIdx, val) {
if (!_checklistEditDraft || !_checklistEditDraft.rows[rowIdx]) return;
const r = _checklistEditDraft.rows[rowIdx];
r.text = val;
r.isHeader = isSectionHeaderStep(val);
}

function updateInlineDraftAssignee(rowIdx, staffName) {
if (!_checklistEditDraft || !_checklistEditDraft.rows[rowIdx]) return;
_checklistEditDraft.rows[rowIdx].assignee = staffName || '';
}

function addInlineDraftRowAt(insertIdx) {
if (!_checklistEditDraft) return;
_checklistEditDraft.rows.splice(insertIdx, 0, {
text: '',
otherText: '',
isHeader: false,
assignee: ''
});
renderTrainingGuides();
setTimeout(() => {
const inp = document.getElementById('chk-edit-inp-' + insertIdx);
if (inp) inp.focus();
}, 30);
}

function deleteInlineDraftRow(rowIdx) {
if (!_checklistEditDraft) return;
_checklistEditDraft.rows.splice(rowIdx, 1);
renderTrainingGuides();
}

function moveInlineDraftRow(fromIdx, toIdx) {
if (!_checklistEditDraft) return;
const rows = _checklistEditDraft.rows;
if (fromIdx < 0 || fromIdx >= rows.length || toIdx < 0 || toIdx >= rows.length || fromIdx === toIdx) return;
const [moved] = rows.splice(fromIdx, 1);
rows.splice(toIdx, 0, moved);
renderTrainingGuides();
}

function onChkRowDragStart(e, idx) {
_chkDragSrcIdx = idx;
if (e.dataTransfer) {
e.dataTransfer.effectAllowed = 'move';
e.dataTransfer.setData('text/plain', String(idx));
}
if (e.currentTarget) e.currentTarget.style.opacity = '0.45';
}

function onChkRowDragOver(e) {
e.preventDefault();
if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
}

function onChkRowDrop(e, targetIdx) {
e.preventDefault();
if (_chkDragSrcIdx !== null && _chkDragSrcIdx !== targetIdx) {
moveInlineDraftRow(_chkDragSrcIdx, targetIdx);
}
_chkDragSrcIdx = null;
}

function onChkRowDragEnd(e) {
if (e.currentTarget) e.currentTarget.style.opacity = '1';
_chkDragSrcIdx = null;
}

function moveInlineDraftRowToOtherChecklist(rowIdx, targetModId) {
if (!_checklistEditDraft || !targetModId || targetModId === _checklistEditDraft.modId) return;
const row = _checklistEditDraft.rows[rowIdx];
const targetMod = trainingModules.find(m => m.id === targetModId);
if (!row || !targetMod) return;
const taskTxt = String(row.text || '').trim();
if (!taskTxt) return;
const otherTxt = String(row.otherText || taskTxt).trim();

// Append to target checklist
if (!Array.isArray(targetMod.steps)) targetMod.steps = [];
if (!Array.isArray(targetMod.stepsEs)) targetMod.stepsEs = targetMod.steps.slice();
const newTargetIdx = targetMod.steps.length;
if (_checklistEditDraft.isEs) {
targetMod.steps.push(otherTxt);
targetMod.stepsEs.push(taskTxt);
} else {
targetMod.steps.push(taskTxt);
targetMod.stepsEs.push(otherTxt);
}
if (row.assignee) {
if (!checklistStepAssignees[targetMod.id]) checklistStepAssignees[targetMod.id] = {};
checklistStepAssignees[targetMod.id][newTargetIdx] = row.assignee;
}
customChecklistSteps[targetMod.id] = { steps: targetMod.steps.slice(), stepsEs: targetMod.stepsEs.slice() };

// Remove from current draft
_checklistEditDraft.rows.splice(rowIdx, 1);
saveInlineChecklistEditor(true);
if (typeof showTopToast === 'function') {
showTopToast({
title: '↪ Task Moved',
message: `Moved "${taskTxt.slice(0, 42)}" to ${targetMod.title}.`,
variant: 'ordered',
durationMs: 2600
});
}
}

function saveInlineChecklistEditor(keepEditing = false) {
if (!_checklistEditDraft) return;
const mod = trainingModules.find(m => m.id === _checklistEditDraft.modId);
if (!mod) return;
const cleanRows = _checklistEditDraft.rows.filter(r => String(r.text || '').trim() !== '');
const nextPrimary = cleanRows.map(r => String(r.text || '').trim());
const nextOther = cleanRows.map(r => String(r.otherText || r.text || '').trim());
if (_checklistEditDraft.isEs) {
mod.stepsEs = nextPrimary;
mod.steps = nextOther;
} else {
mod.steps = nextPrimary;
mod.stepsEs = nextOther;
}
const nextAssign = {};
cleanRows.forEach((r, idx) => {
if (!r.isHeader && r.assignee) nextAssign[idx] = r.assignee;
});
checklistStepAssignees[mod.id] = nextAssign;
customChecklistSteps[mod.id] = { steps: mod.steps.slice(), stepsEs: mod.stepsEs.slice() };

if (!keepEditing) {
editingChecklistModId = null;
_checklistEditDraft = null;
}
if (typeof saveSombrerosState === 'function') saveSombrerosState(true);
renderTrainingGuides();
if (!keepEditing && typeof showTopToast === 'function') {
showTopToast({
title: '✓ Checklist Saved',
message: `Updated tasks & assignments for ${mod.title}.`,
variant: 'ordered',
durationMs: 2400
});
}
}

function renderInlineChecklistEditorHTML(mod) {
if (!_checklistEditDraft || _checklistEditDraft.modId !== mod.id) return '';
const rows = _checklistEditDraft.rows || [];
const staffList = getAssignableStaffNames_();
const otherMods = (trainingModules || []).filter(m => m.id !== mod.id);
const moveOptionsHtml = `<option value="">↪ Move to…</option>` + otherMods.map(m => {
const shortT = String(m.title || m.id).replace(/\s*\([^)]*\)/g, '').slice(0, 26);
return `<option value="${m.id}">${shortT}</option>`;
}).join('');

let html = `<div class="chk-inline-editor-banner" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:8px 10px; border-radius:8px; background:rgba(20,184,166,0.10); border:1px solid rgba(20,184,166,0.35); margin-bottom:10px;">
<span style="font-size:11.5px; font-weight:800; color:var(--brand-teal);">✎ Visual Edit Mode — Drag ☰ to reorder, assign staff, or move tasks across shifts</span>
<button type="button" onclick="addInlineDraftRowAt(${rows.length})" style="padding:3px 9px; border-radius:6px; font-size:11px; font-weight:800; cursor:pointer; background:var(--brand-teal); border:none; color:#0F172A;">+ Add Task</button>
</div>`;

rows.forEach((r, idx) => {
const safeVal = String(r.text || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
if (r.isHeader) {
html += `
<div class="chk-edit-row chk-edit-header-row" draggable="true" ondragstart="onChkRowDragStart(event, ${idx})" ondragover="onChkRowDragOver(event)" ondrop="onChkRowDrop(event, ${idx})" ondragend="onChkRowDragEnd(event)">
<span class="chk-drag-handle" title="Drag section">☰</span>
<input type="text" id="chk-edit-inp-${idx}" value="${safeVal}" oninput="updateInlineDraftText(${idx}, this.value)" class="chk-edit-text-inp chk-edit-sec-inp" placeholder="Section header...">
<button type="button" onclick="addInlineDraftRowAt(${idx + 1})" title="Add task under this section" class="chk-edit-mini-btn" style="color:var(--brand-teal); border-color:rgba(20,184,166,0.45);">+ Task</button>
<button type="button" onclick="deleteInlineDraftRow(${idx})" title="Remove header" class="chk-edit-mini-btn" style="color:var(--red-zone);">✕</button>
</div>`;
} else {
const staffOpts = `<option value="">👤 Anyone</option>` + staffList.map(st => `<option value="${st}" ${r.assignee === st ? 'selected' : ''}>👤 ${st}</option>`).join('');
html += `
<div class="chk-edit-row" draggable="true" ondragstart="onChkRowDragStart(event, ${idx})" ondragover="onChkRowDragOver(event)" ondrop="onChkRowDrop(event, ${idx})" ondragend="onChkRowDragEnd(event)">
<span class="chk-drag-handle" title="Drag up or down to reorder">☰</span>
<div class="chk-edit-updown">
<button type="button" onclick="moveInlineDraftRow(${idx}, ${idx - 1})" ${idx === 0 ? 'disabled' : ''} title="Move up">▲</button>
<button type="button" onclick="moveInlineDraftRow(${idx}, ${idx + 1})" ${idx === rows.length - 1 ? 'disabled' : ''} title="Move down">▼</button>
</div>
<span class="chk-edit-box-preview" aria-hidden="true">☐</span>
<input type="text" id="chk-edit-inp-${idx}" value="${safeVal}" oninput="updateInlineDraftText(${idx}, this.value)" class="chk-edit-text-inp" placeholder="Checklist duty...">
<select onchange="updateInlineDraftAssignee(${idx}, this.value)" title="Assign this chore to a specific staff member" class="chk-edit-select">${staffOpts}</select>
<select onchange="if(this.value) moveInlineDraftRowToOtherChecklist(${idx}, this.value); this.value='';" title="Move this task to Morning / Midday / Evening / Weekly" class="chk-edit-select chk-edit-move-sel">${moveOptionsHtml}</select>
<button type="button" onclick="deleteInlineDraftRow(${idx})" title="Delete task" class="chk-edit-mini-btn" style="color:var(--red-zone);">✕</button>
</div>`;
}
});

html += `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:12px; padding-top:10px; border-top:1px solid var(--card-border);">
<button type="button" onclick="addInlineDraftRowAt(${rows.length})" style="padding:6px 12px; border-radius:7px; font-size:11.5px; font-weight:800; cursor:pointer; background:var(--bg-layer-2); border:1px dashed var(--brand-teal); color:var(--brand-teal);">+ Add New Task</button>
<div style="display:flex; gap:7px;">
<button type="button" onclick="cancelInlineChecklistEditor()" style="padding:7px 13px; border-radius:7px; font-size:12px; font-weight:700; cursor:pointer; background:none; border:1px solid var(--card-border); color:var(--text-secondary);">Cancel</button>
<button type="button" onclick="saveInlineChecklistEditor()" style="padding:7px 16px; border-radius:7px; font-size:12px; font-weight:900; cursor:pointer; background:var(--green-zone); border:none; color:#0F172A;">✓ Save Checklist</button>
</div>
</div>`;
return html;
}

function quickAssignWeeklyChecklistTask(modId, stepIdx, staffName) {
if (!checklistStepAssignees[modId]) checklistStepAssignees[modId] = {};
if (staffName) checklistStepAssignees[modId][stepIdx] = staffName;
else delete checklistStepAssignees[modId][stepIdx];
if (typeof saveSombrerosState === 'function') saveSombrerosState(true);
renderTrainingGuides();
}

function setWeeklyOverviewStaffFilter(val) {
_weeklyOverviewStaffFilter = val || 'all';
renderWeeklyAssignmentsOverviewCard();
}

function renderWeeklyAssignmentsOverviewCard() {
const slot = document.getElementById('weekly-assignments-overview-slot');
if (!slot) return;
const weeklyMods = (trainingModules || []).filter(m => m.category === 'caja_weekly' || m.category === 'kitchen_weekly');
const allWeeklyTasks = [];
weeklyMods.forEach(mod => {
const sections = parseChecklistSections(mod);
const assignMap = (checklistStepAssignees && checklistStepAssignees[mod.id]) ? checklistStepAssignees[mod.id] : {};
const wkMetaMap = (weeklyChecklistMeta && weeklyChecklistMeta[mod.id]) ? weeklyChecklistMeta[mod.id] : {};
sections.forEach(sec => {
sec.items.forEach(item => {
allWeeklyTasks.push({
modId: mod.id,
modLabel: mod.category === 'kitchen_weekly' ? 'Kitchen Weekly' : 'Cashier Weekly',
stepIdx: item.stepIdx,
text: item.text,
checked: item.checked,
assignee: String(assignMap[item.stepIdx] || '').trim(),
meta: wkMetaMap[item.stepIdx] || null
});
});
});
});

const isAdmin = (typeof isAdminUser === 'function') && isAdminUser(currentLoggedInUser);

// Non-Admin Staff View: "Your Weekly Routine" (only their assigned weekly chores!)
if (!isAdmin) {
const myTasks = allWeeklyTasks.filter(t => t.assignee && currentLoggedInUser && t.assignee.toLowerCase() === String(currentLoggedInUser).toLowerCase());
if (myTasks.length === 0) {
slot.innerHTML = '';
return;
}
const doneCnt = myTasks.filter(t => t.checked).length;
const rowsHtml = myTasks.map(t => `
<label class="sop-checkbox-item" style="justify-content:space-between; gap:8px; padding:7px 10px; background:var(--bg-dark); border:1px solid ${t.checked ? 'rgba(16,185,129,0.4)' : 'var(--card-border)'}; border-radius:8px; margin-bottom:5px;">
<div style="display:flex; align-items:flex-start; gap:9px; flex:1; min-width:0;">
<input type="checkbox" ${t.checked ? 'checked' : ''} onchange="toggleSOPCheckbox('${t.modId}', ${t.stepIdx}, this.checked)">
<span style="${t.checked ? 'text-decoration:line-through; color:var(--text-muted);' : 'color:var(--text-main); font-weight:600;'}">${t.text}</span>
</div>
<span style="font-size:10px; font-weight:800; color:${t.checked ? 'var(--green-zone)' : 'var(--text-muted)'}; white-space:nowrap;">${t.checked && t.meta ? ('✓ ' + t.meta.day) : t.modLabel}</span>
</label>`).join('');
slot.innerHTML = `
<div class="training-card" style="padding:14px 16px; border-left:4px solid var(--brand-teal);">
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">
<div>
<div style="font-size:10px; font-weight:800; letter-spacing:0.08em; text-transform:uppercase; color:var(--brand-teal);">Your Weekly Routine</div>
<div style="font-size:15px; font-weight:900; color:var(--text-main);">Assigned to ${currentLoggedInUser} (${doneCnt}/${myTasks.length} Done)</div>
</div>
<span style="font-size:11px; font-weight:900; padding:3px 9px; border-radius:999px; background:${doneCnt === myTasks.length ? 'rgba(16,185,129,0.16)' : 'rgba(20,184,166,0.14)'}; color:${doneCnt === myTasks.length ? 'var(--green-zone)' : 'var(--brand-teal)'};">${doneCnt === myTasks.length ? '✓ All Done!' : (myTasks.length - doneCnt) + ' Left This Week'}</span>
</div>
${rowsHtml}
</div>`;
return;
}

// Admin View: Weekly Chores Assignment Overview & Quick-Assign
const staffList = getAssignableStaffNames_();
const statsByStaff = {};
let unassignedCount = 0;
let unassignedDone = 0;
allWeeklyTasks.forEach(t => {
if (!t.assignee) {
unassignedCount++;
if (t.checked) unassignedDone++;
} else {
if (!statsByStaff[t.assignee]) statsByStaff[t.assignee] = { total: 0, done: 0 };
statsByStaff[t.assignee].total++;
if (t.checked) statsByStaff[t.assignee].done++;
}
});
const totalDone = allWeeklyTasks.filter(t => t.checked).length;

const pillsHtml = [
`<button type="button" onclick="setWeeklyOverviewStaffFilter('all')" class="co-subtle-toggle-btn ${_weeklyOverviewStaffFilter === 'all' ? 'active-chip' : ''}" style="padding:4px 9px; font-size:11px;">All (${totalDone}/${allWeeklyTasks.length})</button>`,
...Object.keys(statsByStaff).sort().map(st => {
const s = statsByStaff[st];
const act = _weeklyOverviewStaffFilter === st;
const allOk = s.done === s.total && s.total > 0;
return `<button type="button" onclick="setWeeklyOverviewStaffFilter('${st.replace(/'/g, "\\'")}')" class="co-subtle-toggle-btn ${act ? 'active-chip' : ''}" style="padding:4px 9px; font-size:11px; ${allOk ? 'border-color:var(--green-zone); color:var(--green-zone);' : ''}">👤 ${st} (${s.done}/${s.total})</button>`;
}),
unassignedCount > 0 ? `<button type="button" onclick="setWeeklyOverviewStaffFilter('__unassigned__')" class="co-subtle-toggle-btn ${_weeklyOverviewStaffFilter === '__unassigned__' ? 'active-chip' : ''}" style="padding:4px 9px; font-size:11px;">Unassigned (${unassignedCount})</button>` : ''
].filter(Boolean).join('');

const visibleTasks = allWeeklyTasks.filter(t => {
if (_weeklyOverviewStaffFilter === 'all') return true;
if (_weeklyOverviewStaffFilter === '__unassigned__') return !t.assignee;
return t.assignee === _weeklyOverviewStaffFilter;
});

const listHtml = visibleTasks.map(t => {
const staffOpts = `<option value="">Unassigned</option>` + staffList.map(st => `<option value="${st}" ${t.assignee === st ? 'selected' : ''}>${st}</option>`).join('');
const statusPill = t.checked
? `<span style="font-size:10px; font-weight:800; color:var(--green-zone); white-space:nowrap;">✓ ${t.meta ? (t.meta.staff + ' · ' + t.meta.day) : 'Done'}</span>`
: `<span style="font-size:10px; font-weight:800; color:var(--amber-zone); white-space:nowrap;">○ Pending</span>`;
return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:6px 9px; background:var(--bg-dark); border:1px solid var(--card-border); border-left:3px solid ${t.checked ? 'var(--green-zone)' : (t.assignee ? 'var(--brand-teal)' : 'var(--amber-zone)')}; border-radius:7px; margin-bottom:5px; font-size:12px;">
<div style="min-width:180px; flex:1;">
<span style="${t.checked ? 'text-decoration:line-through; color:var(--text-muted);' : 'color:var(--text-main); font-weight:600;'}">${t.text}</span>
<span style="font-size:10px; color:var(--text-muted); margin-left:6px;">(${t.modLabel})</span>
</div>
<div style="display:inline-flex; align-items:center; gap:7px; flex-shrink:0;">
${statusPill}
<select onchange="quickAssignWeeklyChecklistTask('${t.modId}', ${t.stepIdx}, this.value)" title="Assign this weekly task" class="chk-edit-select" style="padding:3px 6px; font-size:11px;">${staffOpts}</select>
</div>
</div>`;
}).join('');

slot.innerHTML = `
<details class="training-card" style="padding:12px 15px; border-left:4px solid var(--brand-teal);" open>
<summary style="list-style:none; cursor:pointer; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
<div>
<div style="font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.08em; color:var(--brand-teal);">Admin Weekly Overview</div>
<div style="font-size:14.5px; font-weight:900; color:var(--text-main);">Weekly Tasks by Staff (${totalDone}/${allWeeklyTasks.length} Completed)</div>
</div>
<span style="font-size:11px; color:var(--text-muted); font-weight:700;">Assign chores below ▾</span>
</summary>
<div style="display:flex; flex-wrap:wrap; gap:5px; margin:10px 0;">${pillsHtml}</div>
<div style="max-height:310px; overflow-y:auto; padding-right:2px;">${listHtml || '<div style="font-size:12px; color:var(--text-muted); padding:8px;">No weekly tasks match this filter.</div>'}</div>
</details>`;
}
function selectFeedbackCategory(catKey, btnEl) {
selectedFeedbackCategory = catKey;
const container = document.getElementById('feedback-cat-pills');
if (container) {
container.querySelectorAll('.training-filter-btn').forEach(b => b.classList.remove('active'));
}
if (btnEl) btnEl.classList.add('active');
}
function getFeedbackCategoryMeta(catKey) {
const map = {
slowdown: { label: currentLang === 'es' ? 'Nos Atrasa' : 'Slows Us Down', color: '#FFA000', bg: 'rgba(255, 160, 0, 0.15)' },
equipment: { label: currentLang === 'es' ? 'Equipo' : 'Equipment', color: '#38BDF8', bg: 'rgba(56, 189, 248, 0.15)' },
supplies: { label: currentLang === 'es' ? 'Insumos / Prep' : 'Supplies / Prep', color: '#A855F7', bg: 'rgba(168, 85, 247, 0.15)' },
idea: { label: currentLang === 'es' ? 'Idea de Mejora' : 'Workflow Idea', color: '#10B981', bg: 'rgba(16, 185, 129, 0.15)' }
};
return map[catKey] || map.slowdown;
}
function renderFeedbackView() {
const fbReqCard = document.getElementById('feedback-admin-requests-full-card');
if (fbReqCard) {
const doneCount = managerDailyRequests.filter(r => Boolean(r.doneBy)).length;
const totalCount = managerDailyRequests.length;
const rowsHtml = totalCount === 0
? `<div style="font-size:12px; color:var(--text-muted); padding:4px 0;">${currentLang === 'es' ? 'Sin solicitudes de admin hoy.' : 'No admin requests for today.'}</div>`
: managerDailyRequests.map((req, idx) => {
const isDone = Boolean(req.doneBy);
const text = (currentLang === 'es' && req.textEs) ? req.textEs : req.textEn;
return `
<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:8px 0; border-bottom:1px solid var(--separator-color);">
<label class="sop-checkbox-item" style="border-bottom:none; padding:0; flex:1; margin:0;">
<input type="checkbox" ${isDone ? 'checked' : ''} onchange="toggleManagerRequestTick(${idx}, this.checked)">
<span style="${isDone ? 'text-decoration:line-through; color:var(--text-muted);' : 'color:var(--text-main); font-weight:600;'}">${text}</span>
</label>
<div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
${isDone ? `<span style="font-size:10px; font-weight:700; color:var(--green-zone);">✓ ${req.doneBy}</span>` : ''}
<button type="button" onclick="editManagerDailyRequest(${idx});" style="background:none; border:1px solid var(--card-border); color:var(--brand-teal); border-radius:6px; font-size:11px; cursor:pointer; padding:2px 7px;" title="Edit">✎</button>
<button type="button" onclick="removeManagerDailyRequest(${idx});" style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.35); color:var(--red-zone); border-radius:6px; font-size:11px; font-weight:900; cursor:pointer; padding:2px 7px;" title="Delete">✕</button>
</div>
</div>
`;
}).join('');
fbReqCard.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px; padding-bottom:8px; border-bottom:1px solid var(--card-border);">
<span style="font-size:12px; font-weight:800; color:var(--brand-red); text-transform:uppercase; letter-spacing:0.06em;">
${currentLang === 'es' ? `Solicitudes de Admin (${doneCount}/${totalCount})` : `Admin Requests (${doneCount}/${totalCount})`}
</span>
<button type="button" onclick="promptAddManagerDailyRequest()" style="background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-main); padding:5px 10px; border-radius:8px; font-size:11px; font-weight:700; cursor:pointer;">
              + ${currentLang === 'es' ? 'Agregar Solicitud' : 'Add Request'}
</button>
</div>
<div>${rowsHtml}</div>
`;
}
const postingAsEl = document.getElementById('feedback-posting-as');
if (postingAsEl) {
const col = getEmployeeColor(currentLoggedInUser);
postingAsEl.innerHTML = `<span style="display:inline-flex; align-items:center; gap:5px;"><span style="width:8px; height:8px; border-radius:50%; background:${col};"></span>${currentLoggedInUser}</span>`;
}
const listEl = document.getElementById('feedback-items-container');
const countBadge = document.getElementById('feedback-count-badge');
if (!listEl) return;
const sorted = [...teamFeedbackItems].sort((a, b) => {
if (a.resolved !== b.resolved) return a.resolved ? 1 : -1;
return (b.votedBy ? b.votedBy.length : 0) - (a.votedBy ? a.votedBy.length : 0);
});
if (countBadge) {
countBadge.innerText = currentLang === 'es'
? `${sorted.length} Sugerencia${sorted.length === 1 ? '' : 's'}`
: `${sorted.length} Suggestion${sorted.length === 1 ? '' : 's'}`;
}
listEl.innerHTML = sorted.map(item => {
const catMeta = getFeedbackCategoryMeta(item.category);
const voters = item.votedBy || [];
const hasVoted = voters.includes(currentLoggedInUser);
const displayText = (currentLang === 'es' && item.textEs) ? item.textEs : item.textEn;
const authorCol = getEmployeeColor(item.author);
const voterChipsHtml = voters.map(v => {
const vCol = getEmployeeColor(v);
return `<span style="display:inline-flex; align-items:center; gap:4px; font-size:10px; font-weight:700; padding:2px 7px; border-radius:999px; background:${hexToRgba(vCol, 0.15)}; border:1px solid ${vCol}; color:var(--text-main);">
<span style="width:6px; height:6px; border-radius:50%; background:${vCol};"></span>${v}
</span>`;
}).join('');
const voteBtnBg = hasVoted ? 'var(--brand-red)' : 'var(--bg-dark)';
const voteBtnBorder = hasVoted ? 'var(--brand-red)' : 'var(--card-border)';
const voteBtnColor = hasVoted ? '#FFFFFF' : 'var(--text-main)';
return `
<div class="history-card" style="padding: 14px; margin-bottom: 12px; display: flex; gap: 12px; align-items: flex-start; opacity: ${item.resolved ? '0.65' : '1'}; border-left: 4px solid ${item.resolved ? 'var(--green-zone)' : catMeta.color};">
<button type="button" onclick="toggleFeedbackVote('${item.id}')" style="background: ${voteBtnBg}; border: 1.5px solid ${voteBtnBorder}; color: ${voteBtnColor}; border-radius: 12px; min-width: 54px; padding: 10px 6px; display: flex; flex-direction: column; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0;">
<span style="font-size: 14px; line-height: 1;">▲</span>
<span style="font-size: 16px; font-weight: 900; line-height: 1.2;">${voters.length}</span>
<span style="font-size: 9px; text-transform: uppercase; font-weight: 700;">${hasVoted ? (currentLang === 'es' ? 'Votado' : 'Voted') : (currentLang === 'es' ? 'Votar' : 'Vote')}</span>
</button>
<div style="flex: 1; min-width: 0;">
<div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 6px;">
<span style="font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: ${catMeta.bg}; color: ${catMeta.color}; border: 1px solid ${catMeta.color};">
${catMeta.label}
</span>
<span style="font-size: 10px; color: var(--text-muted);">
<strong style="color: ${authorCol};">${item.author}</strong> • ${item.time}
</span>
</div>
<p style="font-size: 13px; color: var(--text-main); line-height: 1.45; margin-bottom: 10px;">
${displayText}
</p>
<div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px;">
<div style="display: flex; align-items: center; gap: 4px; flex-wrap: wrap;">
<span style="font-size: 10px; color: var(--text-muted); margin-right: 2px;">${currentLang === 'es' ? 'Votos:' : 'Voted by:'}</span>
${voterChipsHtml}
</div>
<div style="display: flex; align-items: center; gap: 6px;">
${(isAdminUser(currentLoggedInUser) || item.author === currentLoggedInUser) ? `
<button type="button" onclick="editFeedbackItem('${item.id}')" style="background: none; border: 1px solid var(--card-border); color: var(--brand-teal); padding: 2px 8px; border-radius: 6px; font-size: 11px; cursor: pointer;" title="Edit Idea">✎ ${currentLang === 'es' ? 'Editar' : 'Edit'}</button>
<button type="button" onclick="deleteFeedbackItem('${item.id}')" style="background: none; border: 1px solid var(--card-border); color: var(--red-zone); padding: 2px 8px; border-radius: 6px; font-size: 11px; cursor: pointer;" title="Delete Idea">🗑 ${currentLang === 'es' ? 'Borrar' : 'Delete'}</button>
                  ` : ''}
<button type="button" onclick="toggleResolveFeedbackItem('${item.id}')" style="background: none; border: 1px solid var(--card-border); color: var(--text-muted); padding: 2px 8px; border-radius: 6px; font-size: 10px; cursor: pointer;">
${item.resolved ? (currentLang === 'es' ? 'Reabrir' : 'Reopen') : (currentLang === 'es' ? '✓ Marcar Resuelto' : '✓ Mark Resolved')}
</button>
</div>
</div>
</div>
</div>
`;
}).join('');
}
function editFeedbackItem(itemId) {
const item = teamFeedbackItems.find(x => x.id === itemId);
if (!item) return;
if (!isAdminUser(currentLoggedInUser) && item.author !== currentLoggedInUser) return;
const currentText = (currentLang === 'es' && item.textEs) ? item.textEs : item.textEn;
showModal({
title: currentLang === 'es' ? 'Editar Idea / Sugerencia' : 'Edit Team Idea',
text: currentLang === 'es' ? 'Actualiza el texto de esta sugerencia:' : 'Update the text for this suggestion:',
type: 'input',
confirmLabel: currentLang === 'es' ? 'Guardar ✓' : 'Save ✓',
onConfirm: (val) => {
if (val && val.trim() !== '') {
const trimmed = val.trim();
item.textEn = trimmed;
item.textEs = trimmed;
saveSombrerosState();
renderFeedbackView();
}
}
});
const inp = document.getElementById('modal-input');
if (inp) inp.value = currentText;
}
function deleteFeedbackItem(itemId) {
const idx = teamFeedbackItems.findIndex(x => x.id === itemId);
if (idx === -1) return;
if (!isAdminUser(currentLoggedInUser) && teamFeedbackItems[idx].author !== currentLoggedInUser) return;
teamFeedbackItems.splice(idx, 1);
saveSombrerosState();
renderFeedbackView();
}
function toggleFeedbackVote(itemId) {
const item = teamFeedbackItems.find(x => x.id === itemId);
if (!item) return;
if (!item.votedBy) item.votedBy = [];
const user = currentLoggedInUser || 'Staff';
const idx = item.votedBy.indexOf(user);
if (idx === -1) item.votedBy.push(user);
else item.votedBy.splice(idx, 1);
saveSombrerosState();
renderFeedbackView();
}
function submitTeamFeedbackItem() {
const inputEl = document.getElementById('feedback-input-text');
if (!inputEl || !inputEl.value.trim()) {
showInfo(currentLang === 'es' ? 'Escribe tu sugerencia antes de publicar.' : 'Please type your suggestion before posting.');
return;
}
const cleanText = inputEl.value.trim();
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dateStr = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('team', 'feedback_posted', '[' + selectedFeedbackCategory + '] ' + cleanText, { category: selectedFeedbackCategory, text: cleanText });
}
teamFeedbackItems.unshift({
id: 'fb-' + Date.now(),
category: selectedFeedbackCategory,
textEn: cleanText,
textEs: cleanText,
author: currentLoggedInUser || 'Staff',
time: `${dateStr} • ${timeStr}`,
votedBy: [currentLoggedInUser || 'Staff'],
resolved: false
});
inputEl.value = '';
saveSombrerosState();
renderFeedbackView();
}
function toggleResolveFeedbackItem(itemId) {
requireManagerPIN(() => {
const item = teamFeedbackItems.find(x => x.id === itemId);
if (item) {
item.resolved = !item.resolved;
saveSombrerosState();
renderFeedbackView();
}
});
}
function saveChecklistHistoryVault() {
try {
if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) return;
safeStorageSet(CHECKLIST_HISTORY_VAULT_KEY, JSON.stringify(checklistHistoryArchive || []));
} catch (e) {}
}
function loadChecklistHistoryVault() {
try {
const raw = safeStorageGet(CHECKLIST_HISTORY_VAULT_KEY, null);
if (raw) {
const parsed = JSON.parse(raw);
if (Array.isArray(parsed) && parsed.length > 0) {
mergeChecklistHistoryRecords(parsed);
}
}
} catch (e) {}
}
function mergeChecklistHistoryRecords(incomingList) {
if (!Array.isArray(incomingList)) return;
const byId = {};
(checklistHistoryArchive || []).forEach(r => { if (r && r.id) byId[r.id] = r; });
incomingList.forEach(r => {
if (!r || !r.id) return;
const existing = byId[r.id];
if (!existing || (existing.autoArchived && !r.autoArchived) || (Number(r.completedCount || 0) > Number(existing.completedCount || 0))) {
byId[r.id] = r;
}
});
checklistHistoryArchive = Object.values(byId)
.sort((a, b) => String(b.dateKey || '').localeCompare(String(a.dateKey || '')) || String(b.time || '').localeCompare(String(a.time || '')))
.slice(0, 450); // ~90 days of all shifts
}
function recordChecklistHistoryEntry(entry) {
if (!entry || !entry.id) return;
const idx = checklistHistoryArchive.findIndex(r => r.id === entry.id);
if (idx !== -1) {
checklistHistoryArchive[idx] = entry;
} else {
checklistHistoryArchive.unshift(entry);
}
checklistHistoryArchive.sort((a, b) => String(b.dateKey || '').localeCompare(String(a.dateKey || '')) || String(b.time || '').localeCompare(String(a.time || '')));
if (checklistHistoryArchive.length > 450) checklistHistoryArchive = checklistHistoryArchive.slice(0, 450);
saveChecklistHistoryVault();
}
function autoArchivePreviousDayChecklists(prevDateStr) {
try {
const prevDateObj = prevDateStr ? new Date(prevDateStr) : new Date(Date.now() - 86400000);
if (isNaN(prevDateObj.getTime())) return;
const prevDateKey = getLocalDateKey(prevDateObj);
const shortDayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const prevDayName = shortDayNames[prevDateObj.getDay()];
const dailyMods = trainingModules.filter(m => !m.category.includes('weekly'));
dailyMods.forEach(mod => {
const recId = `${prevDateKey}_${mod.id}`;
if (checklistHistoryArchive.some(r => r.id === recId)) return; // Already submitted & logged!
const sections = parseChecklistSections(mod);
const total = sections.reduce((acc, s) => acc + s.total, 0);
const completed = sections.reduce((acc, s) => acc + s.completed, 0);
const missed = [];
const doneList = [];
sections.forEach(s => s.items.forEach(it => {
if (it.checked) doneList.push(it.text);
else missed.push(it.text);
}));
const sub = completedChecklistsToday && completedChecklistsToday[mod.id];
const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
recordChecklistHistoryEntry({
id: recId,
dateKey: prevDateKey,
dayName: prevDayName,
time: sub ? sub.time : 'End of Day',
modId: mod.id,
modTitle: mod.title,
category: mod.category,
dept: mod.category.startsWith('kitchen_') ? 'kitchen' : 'cashier',
isWeekly: false,
staff: sub ? sub.staff : (completed > 0 ? 'Unsubmitted (In Progress)' : 'Not Submitted'),
completedCount: completed,
totalCount: total,
pct: pct,
notes: (checklistNotesState && checklistNotesState[mod.id]) || (sub && sub.notes) || '',
missedTasks: missed,
completedTasks: doneList,
autoArchived: !sub
});
});
} catch (err) {
console.warn('autoArchivePreviousDayChecklists notice:', err);
}
}
function autoArchivePreviousWeekChecklists(prevWeekKeyOrStr) {
try {
const dObj = prevWeekKeyOrStr ? new Date(prevWeekKeyOrStr) : new Date(Date.now() - 86400000);
const dateKey = isNaN(dObj.getTime()) ? getLocalDateKey(new Date(Date.now() - 86400000)) : getLocalDateKey(dObj);
const weeklyMods = trainingModules.filter(m => m.category.includes('weekly'));
weeklyMods.forEach(mod => {
const recId = `${dateKey}_${mod.id}_wk`;
if (checklistHistoryArchive.some(r => r.id === recId)) return;
const sections = parseChecklistSections(mod);
const total = sections.reduce((acc, s) => acc + s.total, 0);
const completed = sections.reduce((acc, s) => acc + s.completed, 0);
const missed = [];
const doneList = [];
sections.forEach(s => s.items.forEach(it => {
if (it.checked) doneList.push(it.text);
else missed.push(it.text);
}));
const contributors = new Set();
const metaMap = (weeklyChecklistMeta && weeklyChecklistMeta[mod.id]) || {};
Object.values(metaMap).forEach(m => { if (m && m.staff) contributors.add(m.staff); });
const staffLabel = contributors.size > 0 ? Array.from(contributors).join(', ') : 'Team (Weekly)';
recordChecklistHistoryEntry({
id: recId,
dateKey: dateKey,
dayName: 'Week',
time: 'Weekly Rollover',
modId: mod.id,
modTitle: mod.title,
category: mod.category,
dept: mod.category.startsWith('kitchen_') ? 'kitchen' : 'cashier',
isWeekly: true,
staff: staffLabel,
completedCount: completed,
totalCount: total,
pct: total > 0 ? Math.round((completed / total) * 100) : 0,
notes: (checklistNotesState && checklistNotesState[mod.id]) || '',
missedTasks: missed,
completedTasks: doneList,
autoArchived: true
});
});
} catch (err) {
console.warn('autoArchivePreviousWeekChecklists notice:', err);
}
}
function buildLiveModuleMiniDocketBodyHTML(mod, sections, note, isWeekly) {
const wkMetaMap = (isWeekly && weeklyChecklistMeta && weeklyChecklistMeta[mod.id]) ? weeklyChecklistMeta[mod.id] : {};
let htmlOut = '';
(sections || []).forEach(sec => {
const secDoneCol = sec.isComplete ? 'var(--green-zone)' : 'var(--brand-teal)';
htmlOut += `
<div class="chk-docket-sec-lbl" style="color:${secDoneCol};">
<span>${sec.title}</span>
<span>${sec.completed}/${sec.total}</span>
</div>
`;
sec.items.forEach(it => {
const metaInfo = (it.checked && wkMetaMap[it.stepIdx]) ? wkMetaMap[it.stepIdx] : null;
const whoStamp = metaInfo
? `<span style="font-size:9.5px; color:var(--green-zone); font-weight:700; white-space:nowrap; flex-shrink:0;">${metaInfo.staff} · ${metaInfo.day}</span>`
: '';
htmlOut += `
<div class="chk-docket-row">
<span class="${it.checked ? 'chk-docket-mark-done' : 'chk-docket-mark-miss'}">${it.checked ? '✓' : '○'}</span>
<span class="${it.checked ? 'chk-docket-txt-done' : 'chk-docket-txt-miss'}">${it.text}</span>
${whoStamp}
</div>
`;
});
});
if (note) {
htmlOut += `<div style="margin-top:7px; padding:5px 8px; border-radius:6px; background:rgba(245,158,11,0.10); border-left:2.5px solid var(--amber-zone); color:var(--amber-zone); font-size:11px;"><strong>Note:</strong> ${note}</div>`;
}
return htmlOut || `<div style="color:var(--text-muted); font-size:11px;">No tasks configured.</div>`;
}
function buildArchivedRecordMiniDocketBodyHTML(rec) {
const mod = trainingModules.find(m => m.id === rec.modId || m.title === rec.modTitle);
const completedSet = new Set(rec.completedTasks || []);
const missedSet = new Set(rec.missedTasks || []);
const isClosedShift = !rec.isLivePreview;
let htmlOut = '';
if (rec.isLivePreview && mod) {
return buildLiveModuleMiniDocketBodyHTML(mod, parseChecklistSections(mod), rec.notes || '', Boolean(rec.isWeekly));
}
if (mod && (completedSet.size > 0 || missedSet.size > 0)) {
const sections = parseChecklistSections(mod);
sections.forEach(sec => {
let secDone = 0;
const rows = sec.items.map(it => {
const isDone = completedSet.has(it.text) || (!missedSet.has(it.text) && rec.pct === 100);
if (isDone) secDone++;
const missMarkClass = isClosedShift ? 'chk-docket-mark-fail' : 'chk-docket-mark-miss';
const missGlyph = isClosedShift ? '✗' : '○';
return `
<div class="chk-docket-row">
<span class="${isDone ? 'chk-docket-mark-done' : missMarkClass}">${isDone ? '✓' : missGlyph}</span>
<span class="${isDone ? 'chk-docket-txt-done' : 'chk-docket-txt-miss'}">${it.text}</span>
</div>
`;
}).join('');
const secCol = secDone === sec.total ? 'var(--green-zone)' : 'var(--brand-teal)';
htmlOut += `
<div class="chk-docket-sec-lbl" style="color:${secCol};">
<span>${sec.title}</span>
<span>${secDone}/${sec.total}</span>
</div>
${rows}
`;
});
} else {
if (rec.missedTasks && rec.missedTasks.length > 0) {
htmlOut += `<div class="chk-docket-sec-lbl" style="color:var(--red-zone);"><span>Missed (${rec.missedTasks.length})</span></div>`;
htmlOut += rec.missedTasks.map(t => `<div class="chk-docket-row"><span class="chk-docket-mark-fail">✗</span><span class="chk-docket-txt-miss">${t}</span></div>`).join('');
}
if (rec.completedTasks && rec.completedTasks.length > 0) {
htmlOut += `<div class="chk-docket-sec-lbl" style="color:var(--green-zone);"><span>Completed (${rec.completedTasks.length})</span></div>`;
htmlOut += rec.completedTasks.map(t => `<div class="chk-docket-row"><span class="chk-docket-mark-done">✓</span><span class="chk-docket-txt-done">${t}</span></div>`).join('');
}
}
if (rec.notes) {
htmlOut += `<div style="margin-top:7px; padding:5px 8px; border-radius:6px; background:rgba(245,158,11,0.10); border-left:2.5px solid var(--amber-zone); color:var(--amber-zone); font-size:11px;"><strong>Note:</strong> ${rec.notes}</div>`;
}
return htmlOut || `<div style="color:var(--text-muted); font-size:11px;">No task details recorded for this ticket.</div>`;
}
function getScheduledStaffForChecklistTicket(r) {
if (!r || !r.dateKey || !Array.isArray(currentSchedule)) return [];
const parts = String(r.dateKey).slice(0, 10).split('-').map(Number);
if (parts.length !== 3) return [];
const dt = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
if (isNaN(dt.getTime())) return [];
const dayName = dt.toLocaleDateString('en-US', { weekday: 'long' });
const schedDay = currentSchedule.find(d => d && d.day === dayName);
if (!schedDay) return [];
const valid = (n) => {
const s = String(n || '').trim();
return (s && s !== 'Open Shift' && s !== 'Off' && s !== 'Closed') ? s : '';
};
const cat = String(r.category || r.modId || r.modTitle || '').toLowerCase();
const out = [];
if (r.dept === 'kitchen' || cat.includes('kitchen')) {
(Array.isArray(schedDay.extra_shifts) ? schedDay.extra_shifts : []).forEach(ex => {
const nm = valid(ex && (ex.staff || ex.employee || ex.name));
const roleTxt = String((ex && (ex.role || ex.label || ex.shift)) || '').toLowerCase();
if (nm && (roleTxt.includes('kitchen') || roleTxt.includes('cook') || roleTxt.includes('chef') || nm.toLowerCase() === 'oscar')) {
out.push(nm);
}
});
if (out.length === 0 && valid(schedDay.kitchen_staff)) out.push(valid(schedDay.kitchen_staff));
if (out.length === 0) {
// Fallback to kitchen staff from roster if Mon-Sat
const dow = dt.getDay();
if (dow !== 0) {
const kStaff = (Array.isArray(employees) ? employees : []).filter(n => n && n !== 'Open Shift' && typeof employeeRoles === 'object' && employeeRoles && String(employeeRoles[n] || '').toLowerCase() === 'kitchen');
if (kStaff.length > 0) out.push(kStaff[0]);
}
}
} else if (cat.includes('morning') || cat.includes('opening')) {
const am = valid(schedDay.am_cashier);
if (am) out.push(am);
} else if (cat.includes('evening') || cat.includes('closing')) {
const pm = valid(schedDay.pm_cashier);
if (pm) out.push(pm);
} else {
const am = valid(schedDay.am_cashier);
const pm = valid(schedDay.pm_cashier);
if (am) out.push(am);
if (pm && !out.includes(pm)) out.push(pm);
}
return Array.from(new Set(out));
}

function isUnsubmittedStaffLabel_(staffStr) {
const s = String(staffStr || '').trim();
if (!s) return true;
return s === 'Not Submitted' || s === 'Unsubmitted (In Progress)' || s === 'In Progress' || s === 'Team (Weekly)' || s.includes('Not Submitted') || s.includes('Unsubmitted');
}

function renderCompactHistoryDocketTicket(r, showDatePrefix = false) {
const isSpecialStaff = isUnsubmittedStaffLabel_(r.staff);
const scheduledPeople = isSpecialStaff && !r.isWeekly ? getScheduledStaffForChecklistTicket(r) : [];
const staffCol = isSpecialStaff ? 'var(--red-zone)' : getEmployeeColor(String(r.staff || '').split(',')[0].trim());
const staffDisplayHtml = (isSpecialStaff && scheduledPeople.length > 0)
? `<strong style="color:var(--red-zone);">${r.staff}</strong> · <span style="color:var(--amber-zone); font-weight:800;">On Shift: ${scheduledPeople.join(', ')}</span>`
: `<strong style="color:${staffCol};">${r.staff}</strong>`;
const barCol = r.pct >= 90 ? 'var(--green-zone)' : (r.pct >= 60 ? 'var(--amber-zone)' : 'var(--red-zone)');
const shortTitle = String(r.modTitle || '')
.replace(/^Cashier\s+/i, '')
.replace(/^Kitchen\s+/i, '')
.replace(/\s*\(Oscar\)$/i, '')
.trim();
const dateBit = showDatePrefix ? `<span style="color:var(--text-muted);">${r.dateKey.slice(5)} · </span>` : '';
const autoTag = r.isLivePreview
? `<span style="font-size:9.5px; color:var(--amber-zone); font-weight:800; margin-left:5px;">LIVE</span>`
: (r.autoArchived ? `<span style="font-size:9.5px; color:var(--red-zone); font-weight:800; margin-left:5px;">UNSUBMITTED</span>` : '');
const noteDot = r.notes ? `<span title="Has shift note" style="color:var(--amber-zone); font-size:10px; margin-left:4px;">📝</span>` : '';
return `
<div class="chk-docket-ticket" style="border-left:3.5px solid ${barCol};">
<button type="button" class="chk-docket-head" onclick="this.parentElement.classList.toggle('is-open')">
<div style="min-width:0; flex:1;">
<div style="font-size:12.5px; font-weight:800; color:var(--text-main); line-height:1.2;">
${dateBit}${shortTitle}${autoTag}${noteDot}
</div>
<div style="font-size:11px; color:var(--text-muted); margin-top:1px;">
${staffDisplayHtml} · ${r.time}
</div>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-shrink:0; font-variant-numeric:tabular-nums;">
<span style="font-size:11px; color:var(--text-muted);">${r.completedCount}/${r.totalCount}</span>
<span style="font-size:12px; font-weight:900; color:${barCol}; min-width:34px; text-align:right;">${r.pct}%</span>
<span class="chk-docket-chev">▾</span>
</div>
</button>
<div class="chk-docket-body">
${buildArchivedRecordMiniDocketBodyHTML(r)}
</div>
</div>
`;
}
function setChecklistHistoryRange(days) {
chkHistDaysRange = Number(days) || 7;
document.querySelectorAll('#chk-hist-range-pills button[data-days]').forEach(btn => {
btn.classList.toggle('active-chip', Number(btn.getAttribute('data-days')) === chkHistDaysRange);
});
renderChecklistHistoryView();
}
function setChecklistHistoryDept(val) {
chkHistDeptFilter = val || 'all';
document.querySelectorAll('#chk-hist-dept-pills button[data-dept]').forEach(btn => {
btn.classList.toggle('active-chip', btn.getAttribute('data-dept') === chkHistDeptFilter);
});
renderChecklistHistoryView();
}
function setChecklistHistoryStaff(val) {
chkHistStaffFilter = val || 'all';
renderChecklistHistoryView();
}
function setChecklistHistoryTab(tab) {
chkHistActiveTab = tab || 'log';
['log', 'missed', 'staff'].forEach(t => {
const el = document.getElementById(`chk-hist-tab-${t}`);
if (el) el.classList.toggle('active-count', t === chkHistActiveTab);
});
renderChecklistHistoryView();
}
function getLiveAndArchivedChecklistRecords() {
const nowObj = new Date();
const isPast9Pm = nowObj.getHours() >= 21;
const todayKey = getLocalDateKey(nowObj);
const shortDayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const todayDayName = shortDayNames[nowObj.getDay()];
const mapById = {};
(checklistHistoryArchive || []).forEach(r => {
if (r && r.id) mapById[r.id] = r;
});
trainingModules.forEach(mod => {
const recId = `${todayKey}_${mod.id}`;
const sub = completedChecklistsToday && completedChecklistsToday[mod.id];
const sections = parseChecklistSections(mod);
const total = sections.reduce((acc, s) => acc + s.total, 0);
const completed = sections.reduce((acc, s) => acc + s.completed, 0);
const isWeeklyMod = mod.category.includes('weekly');
if (!sub && completed === 0 && !mapById[recId] && !(isPast9Pm && !isWeeklyMod)) return;
if (mapById[recId] && !mapById[recId].isLivePreview && !sub) return;
const missed = [];
const doneList = [];
sections.forEach(s => s.items.forEach(it => {
if (it.checked) doneList.push(it.text);
else missed.push(it.text);
}));
let staffLbl = sub ? sub.staff : (isPast9Pm && !isWeeklyMod ? (completed > 0 ? '⚠ Unsubmitted (Partial)' : '⚠ Not Submitted (9PM)') : 'In Progress');
if (isWeeklyMod && !sub) {
const contributors = new Set();
const metaMap = (weeklyChecklistMeta && weeklyChecklistMeta[mod.id]) || {};
Object.values(metaMap).forEach(m => { if (m && m.staff) contributors.add(m.staff); });
if (contributors.size > 0) staffLbl = Array.from(contributors).join(', ');
}
mapById[recId] = {
id: recId,
dateKey: todayKey,
dayName: todayDayName,
time: sub ? sub.time : 'Live Today',
modId: mod.id,
modTitle: mod.title,
category: mod.category,
dept: mod.category.startsWith('kitchen_') ? 'kitchen' : 'cashier',
isWeekly: isWeeklyMod,
staff: staffLbl,
completedCount: completed,
totalCount: total,
pct: total > 0 ? Math.round((completed / total) * 100) : 0,
notes: (checklistNotesState && checklistNotesState[mod.id]) || (sub && sub.notes) || '',
missedTasks: missed,
completedTasks: doneList,
autoArchived: !sub,
isLivePreview: !sub
};
});
return Object.values(mapById).sort((a, b) => String(b.dateKey || '').localeCompare(String(a.dateKey || '')) || String(b.time || '').localeCompare(String(a.time || '')));
}
function getFilteredChecklistHistoryRecords() {
const all = getLiveAndArchivedChecklistRecords();
const cutoffDate = new Date();
cutoffDate.setDate(cutoffDate.getDate() - (chkHistDaysRange - 1));
const cutoffKey = chkHistDaysRange >= 900 ? '0000-00-00' : getLocalDateKey(cutoffDate);
return all.filter(r => {
if (String(r.dateKey || '') < cutoffKey) return false;
if (chkHistDeptFilter === 'weekly') return Boolean(r.isWeekly);
if (chkHistDeptFilter === 'cashier') return r.dept === 'cashier' && !r.isWeekly;
if (chkHistDeptFilter === 'kitchen') return r.dept === 'kitchen' && !r.isWeekly;
return true;
});
}
function formatFriendlyHistoryDate(dateKey) {
const todayKey = getLocalDateKey();
const yest = new Date(); yest.setDate(yest.getDate() - 1);
const yestKey = getLocalDateKey(yest);
const parts = String(dateKey || '').split('-');
if (parts.length !== 3) return dateKey;
const dObj = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
const nice = dObj.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
if (dateKey === todayKey) return `Today · ${nice}`;
if (dateKey === yestKey) return `Yesterday · ${nice}`;
return nice;
}
function renderChecklistHistoryView() {
const contentEl = document.getElementById('chk-hist-content');
const miniSumEl = document.getElementById('chk-hist-mini-summary');
if (!contentEl) return;
const records = getFilteredChecklistHistoryRecords();
const dailyRecs = records.filter(r => !r.isWeekly);
const avgPct = dailyRecs.length ? Math.round(dailyRecs.reduce((s, r) => s + Number(r.pct || 0), 0) / dailyRecs.length) : null;
if (miniSumEl) {
miniSumEl.innerText = records.length > 0
? `${records.length} ticket${records.length === 1 ? '' : 's'}${avgPct !== null ? ' · ' + avgPct + '% avg' : ''}`
: 'No tickets yet';
}
if (chkHistActiveTab === 'log') {
if (records.length === 0) {
contentEl.innerHTML = `
<div class="foh-dock-card" style="padding:22px; text-align:center;">
<div style="font-size:13.5px; font-weight:800; color:var(--text-main); margin-bottom:4px;">No checklist tickets in this filter yet</div>
<div style="font-size:11.5px; color:var(--text-muted);">Submitted shifts (and midnight auto-archives) will appear here as clickable tickets.</div>
</div>
`;
return;
}
const byDate = {};
records.forEach(r => {
const dk = r.dateKey || 'Unknown';
if (!byDate[dk]) byDate[dk] = [];
byDate[dk].push(r);
});
contentEl.innerHTML = Object.keys(byDate).sort().reverse().map(dateKey => {
const dayRecs = byDate[dateKey];
const fohDaily = dayRecs.filter(r => r.dept === 'cashier' && !r.isWeekly);
const bohDaily = dayRecs.filter(r => r.dept === 'kitchen' && !r.isWeekly);
const wkRecs = dayRecs.filter(r => r.isWeekly);
let sectionsHtml = '';
if (fohDaily.length > 0) {
sectionsHtml += `<div class="chk-docket-sec-title" style="color:var(--amber-zone);"><span>Cashier (FOH)</span><span>${fohDaily.length}</span></div>`;
sectionsHtml += fohDaily.map(r => renderCompactHistoryDocketTicket(r, false)).join('');
}
if (bohDaily.length > 0) {
sectionsHtml += `<div class="chk-docket-sec-title" style="color:var(--brand-teal);"><span>Kitchen (BOH)</span><span>${bohDaily.length}</span></div>`;
sectionsHtml += bohDaily.map(r => renderCompactHistoryDocketTicket(r, false)).join('');
}
if (wkRecs.length > 0) {
sectionsHtml += `<div class="chk-docket-sec-title" style="color:#38BDF8;"><span>Weekly</span><span>${wkRecs.length}</span></div>`;
sectionsHtml += wkRecs.map(r => renderCompactHistoryDocketTicket(r, false)).join('');
}
return `
<div class="foh-dock-card" style="padding:11px 13px; margin-bottom:11px;">
<div style="font-size:11.5px; font-weight:900; color:var(--text-main); padding-bottom:7px; margin-bottom:7px; border-bottom:1px solid var(--card-border); display:flex; justify-content:space-between; align-items:center;">
<span>${formatFriendlyHistoryDate(dateKey)}</span>
<span style="font-size:10.5px; color:var(--text-muted); font-weight:700;">${dayRecs.length} ticket${dayRecs.length === 1 ? '' : 's'}</span>
</div>
${sectionsHtml}
</div>
`;
}).join('');
return;
}
if (chkHistActiveTab === 'staff') {
const staffMap = {};
const ensureStaffBucket = (person) => {
if (!staffMap[person]) {
staffMap[person] = { name: person, records: [], pctSum: 0, totalMissed: 0, unsubmittedCount: 0, taskMissMap: {} };
}
return staffMap[person];
};
records.forEach(r => {
const isUnsub = isUnsubmittedStaffLabel_(r.staff);
let people = [];
if (isUnsub) {
if (r.isWeekly) return;
people = getScheduledStaffForChecklistTicket(r);
if (people.length === 0) return;
} else {
people = String(r.staff || '').split(',').map(s => s.trim()).filter(Boolean);
}
people.forEach(person => {
const bucket = ensureStaffBucket(person);
bucket.records.push(r);
bucket.pctSum += isUnsub ? 0 : Number(r.pct || 0);
if (isUnsub) bucket.unsubmittedCount += 1;
bucket.totalMissed += (r.missedTasks || []).length;
(r.missedTasks || []).forEach(mt => {
bucket.taskMissMap[mt] = (bucket.taskMissMap[mt] || 0) + 1;
});
});
});
// Also include any scheduled non-admin staff who had 0 submissions in this range
(Array.isArray(currentSchedule) ? currentSchedule : []).forEach(dayObj => {
if (!dayObj) return;
[dayObj.am_cashier, dayObj.pm_cashier, dayObj.kitchen_staff].forEach(n => {
const nm = String(n || '').trim();
if (nm && nm !== 'Open Shift' && nm !== 'Off' && nm !== 'Closed' && !isAdminUser(nm)) {
ensureStaffBucket(nm);
}
});
(Array.isArray(dayObj.extra_shifts) ? dayObj.extra_shifts : []).forEach(ex => {
const nm = String((ex && (ex.staff || ex.employee || ex.name)) || '').trim();
if (nm && nm !== 'Open Shift' && !isAdminUser(nm)) ensureStaffBucket(nm);
});
});
const staffArr = Object.values(staffMap).sort((a, b) => {
const avgA = a.records.length > 0 ? (a.pctSum / a.records.length) : 0;
const avgB = b.records.length > 0 ? (b.pctSum / b.records.length) : 0;
return avgA - avgB;
});
if (staffArr.length === 0) {
contentEl.innerHTML = `
<div class="foh-dock-card" style="padding:22px; text-align:center;">
<div style="font-size:13.5px; font-weight:800; color:var(--text-main); margin-bottom:4px;">No staff tickets in this range yet</div>
<div style="font-size:11.5px; color:var(--text-muted);">Once staff submit checklists, tap any name here to inspect their shift tickets and missed tasks.</div>
</div>
`;
return;
}
contentEl.innerHTML = staffArr.map(st => {
const avg = st.records.length > 0 ? Math.round(st.pctSum / st.records.length) : 0;
const col = getEmployeeColor(st.name);
const scoreCol = avg >= 90 ? 'var(--green-zone)' : (avg >= 70 ? 'var(--amber-zone)' : 'var(--red-zone)');
const unsubBadge = st.unsubmittedCount > 0
? `<span class="exp-pill exp-pill-expired" style="font-size:9.5px; margin-left:6px;">⚠ ${st.unsubmittedCount} not submitted</span>`
: (st.records.length === 0 ? `<span class="exp-pill exp-pill-expired" style="font-size:9.5px; margin-left:6px;">0 submitted</span>` : '');
const repeatedTasks = Object.entries(st.taskMissMap).filter(([, cnt]) => cnt >= 2).sort((a, b) => b[1] - a[1]);
const flagBadge = repeatedTasks.length > 0
? `<span class="exp-pill exp-pill-expired" style="font-size:9.5px; margin-left:6px;">⚠ ${repeatedTasks.length} repeat miss${repeatedTasks.length === 1 ? '' : 'es'}</span>`
: '';
const repeatBox = repeatedTasks.length > 0
? `<div style="margin-bottom:8px; padding:6px 9px; background:rgba(239,68,68,0.10); border:1px solid rgba(239,68,68,0.35); border-radius:8px; font-size:11px; color:var(--red-zone);">
<strong>⚠ Repeatedly skipped:</strong> ${repeatedTasks.map(([t, c]) => `${t} (${c}×)`).join(' · ')}
</div>`
: '';
const ticketsHtml = st.records.length > 0
? st.records.map(r => renderCompactHistoryDocketTicket(r, true)).join('')
: `<div style="font-size:11.5px; color:var(--text-muted); padding:6px 2px;">No submitted checklists logged for ${st.name} in this date range.</div>`;
return `
<div class="chk-staff-accordion" style="border-left:3.5px solid ${col};">
<button type="button" class="chk-staff-head" onclick="this.parentElement.classList.toggle('is-open')">
<div style="min-width:0; flex:1;">
<div style="font-size:14px; font-weight:800; color:${col}; display:flex; align-items:center; flex-wrap:wrap;">
<span>${st.name}</span>${unsubBadge}${flagBadge}
</div>
<div style="font-size:11px; color:var(--text-muted); margin-top:1px;">
${st.records.length} ticket${st.records.length === 1 ? '' : 's'} · ${st.totalMissed} missed task${st.totalMissed === 1 ? '' : 's'}
</div>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
<span style="font-size:16px; font-weight:900; color:${scoreCol}; font-variant-numeric:tabular-nums;">${avg}%</span>
<span class="chk-docket-chev">▾</span>
</div>
</button>
<div class="chk-staff-body">
${repeatBox}
${ticketsHtml}
</div>
</div>
`;
}).join('');
return;
}
const missedCounts = {};
records.forEach(r => {
(r.missedTasks || []).forEach(taskTxt => {
const key = `${r.modTitle}|||${taskTxt}`;
if (!missedCounts[key]) missedCounts[key] = { modTitle: r.modTitle, dept: r.dept, isWeekly: r.isWeekly, task: taskTxt, missedCount: 0, totalSeen: 0, staffList: [] };
missedCounts[key].missedCount++;
if (r.staff) missedCounts[key].staffList.push(`${r.staff} (${r.dateKey.slice(5)})`);
});
[...(r.missedTasks || []), ...(r.completedTasks || [])].forEach(taskTxt => {
const key = `${r.modTitle}|||${taskTxt}`;
if (missedCounts[key]) missedCounts[key].totalSeen++;
});
});
const allMissed = Object.values(missedCounts).sort((a, b) => b.missedCount - a.missedCount);
if (allMissed.length === 0) {
contentEl.innerHTML = `
<div class="foh-dock-card" style="padding:22px; text-align:center;">
<div style="font-size:13.5px; font-weight:800; color:var(--green-zone); margin-bottom:4px;">✓ Zero missed tasks in this period</div>
<div style="font-size:11.5px; color:var(--text-muted);">Every logged checklist ticket in this filter was 100% completed.</div>
</div>
`;
return;
}
contentEl.innerHTML = allMissed.map(item => {
const missRate = item.totalSeen > 0 ? Math.round((item.missedCount / item.totalSeen) * 100) : 100;
const isChronic = item.missedCount >= 2;
const borderCol = isChronic ? 'var(--red-zone)' : 'var(--amber-zone)';
const deptTag = item.isWeekly ? 'Weekly' : (item.dept === 'kitchen' ? 'Kitchen' : 'Cashier');
return `
<div class="chk-docket-ticket" style="border-left:3.5px solid ${borderCol}; padding:9px 12px;">
<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
<div style="min-width:0; flex:1;">
<div style="font-size:12.5px; font-weight:700; color:var(--text-main); line-height:1.3;">${item.task}</div>
<div style="font-size:10.5px; color:var(--text-muted); margin-top:3px;">
<strong>${deptTag}</strong> · ${item.staffList.slice(0, 4).join(' · ')}
</div>
</div>
<span class="exp-pill ${isChronic ? 'exp-pill-expired' : 'exp-pill-urgent'}" style="flex-shrink:0;">
${isChronic ? '⚠ ' : ''}${item.missedCount}× (${missRate}%)
</span>
</div>
</div>
`;
}).join('');
}
function exportChecklistHistoryCsv() {
const records = getFilteredChecklistHistoryRecords();
if (records.length === 0) {
showInfo('No checklist history records in the current filter to export.');
return;
}
const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
const header = ['Date', 'Day', 'Time', 'Department', 'Type', 'Checklist', 'Staff', 'Completed', 'Total', 'Percent', 'AutoArchived', 'Notes', 'Missed Tasks'];
const rows = records.map(r => [
r.dateKey,
r.dayName || '',
r.time || '',
r.dept || '',
r.isWeekly ? 'Weekly' : 'Daily',
r.modTitle || '',
r.staff || '',
r.completedCount || 0,
r.totalCount || 0,
(r.pct || 0) + '%',
r.autoArchived ? 'Yes' : 'No',
r.notes || '',
(r.missedTasks || []).join(' | ')
].map(esc).join(','));
const csv = [header.map(esc).join(','), ...rows].join('\r\n');
const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = `sombreros_checklist_history_${getLocalDateKey()}.csv`;
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
URL.revokeObjectURL(url);
}
function normalizeOrderItemKeyForDup(rawName) {
let s = String(rawName || '')
.replace(/\s*\[[^\]]+\]/g, '')
.replace(/\s*\([^)]*\)/g, '')
.replace(/\s*-\s*\d+(?:\.\d+)?\s*(?:lb|lbs|kg|g|oz|ct)?/gi, '')
.replace(/\s*-\s*(?:bunch|bunches|pack|packs|case|cases|bag|bags|box|boxes|kilos|sack|sacks)\b/gi, '')
.replace(/[^a-z0-9\s]/gi, ' ')
.replace(/\s+/g, ' ')
.trim()
.toLowerCase();
if (s === 'roma tomato' || s === 'red tomato') return 'tomato';
if (s === 'peeled tomatillo' || s === 'tomatillo') return 'tomatillo';
if (s === 'peeled garlic bags' || s === 'peeled garlic' || s === 'garlic') return 'garlic';
return s;
}

function getSessionTimestampMs(s) {
if (!s) return 0;
if (s.createdAt && !isNaN(Number(s.createdAt))) return Number(s.createdAt);
if (s.dateKey) {
const parsed = Date.parse(s.dateKey + 'T12:00:00');
if (!isNaN(parsed)) return parsed;
}
return Date.now();
}

function classifyHistorySessionBucket(session) {
const hasItems = Boolean(session && session.items && Object.keys(session.items).length > 0);
const st = (session && session.orderStatus) || (hasItems ? 'requested' : 'synced');
if (!hasItems || st === 'synced') return 'stock_take';
const typeLower = String((session && session.type) || '').toLowerCase();
if (typeLower.indexOf('foh') !== -1 || typeLower.indexOf('cashier') !== -1) return 'foh';
return 'boh';
}

function getRecentThreeDayDuplicateInfo() {
const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
const now = Date.now();
const byNorm = {};
(sessionHistory || []).forEach((s, idx) => {
if (!s || !s.items) return;
const st = s.orderStatus || 'requested';
if (st === 'cancelled') return;
const keys = Object.keys(s.items);
if (keys.length === 0) return;
const ts = getSessionTimestampMs(s);
if ((now - ts) > threeDaysMs) return;
const dept = classifyHistorySessionBucket(s);
keys.forEach(rawKey => {
const norm = normalizeOrderItemKeyForDup(rawKey);
if (!norm) return;
if (!byNorm[norm]) {
byNorm[norm] = { displayName: cleanQueuedItemLabel(rawKey), normKey: norm, entries: [] };
}
const it = s.items[rawKey];
byNorm[norm].entries.push({
sessionIdx: idx,
rawKey: rawKey,
qty: Number(it && it.qty ? it.qty : 1),
unit: (it && it.unit) || '',
dept: dept,
type: s.type || 'Order',
staff: s.staff || 'Staff',
dateKey: s.dateKey || getLocalDateKey(new Date(ts)),
time: s.time || '',
ts: ts,
status: st
});
});
});
const dupMap = {};
const allCombined = [];
Object.keys(byNorm).forEach(norm => {
const grp = byNorm[norm];
const distinctSessions = new Set(grp.entries.map(e => e.sessionIdx));
const hasOpenEntry = grp.entries.some(e => e.status !== 'received' && e.status !== 'cancelled');
const dateSessionCounts = {};
grp.entries.forEach(e => {
if (!dateSessionCounts[e.dateKey]) dateSessionCounts[e.dateKey] = new Set();
dateSessionCounts[e.dateKey].add(e.sessionIdx);
});
const sameDayDates = Object.keys(dateSessionCounts).filter(dk => dateSessionCounts[dk].size >= 2);
const isDup = distinctSessions.size >= 2 && (hasOpenEntry || sameDayDates.length > 0);
grp.orderCount = distinctSessions.size;
grp.hasOpenEntry = hasOpenEntry;
grp.sameDayDates = sameDayDates;
grp.isDup = isDup;
allCombined.push(grp);
if (distinctSessions.size >= 2) dupMap[norm] = grp;
});
allCombined.sort((a, b) => {
if (a.isDup !== b.isDup) return a.isDup ? -1 : 1;
return b.entries.length - a.entries.length;
});
return { dupMap: dupMap, allCombined: allCombined };
}

function getChefStockTakeStatusLast7Days() {
const loggedByDate = {};
(kitchenStockHistory || []).forEach(snap => {
if (!snap || !snap.dateKey) return;
if (!loggedByDate[snap.dateKey]) loggedByDate[snap.dateKey] = [];
loggedByDate[snap.dateKey].push(snap);
});
(sessionHistory || []).forEach(s => {
if (!s) return;
const typeLower = String(s.type || '').toLowerCase();
const isKitchenCount = typeLower.indexOf('kitchen') !== -1 || typeLower.indexOf('count') !== -1;
if (!isKitchenCount) return;
const dk = s.dateKey || getLocalDateKey(new Date(getSessionTimestampMs(s)));
if (!loggedByDate[dk]) loggedByDate[dk] = [];
loggedByDate[dk].push({
id: s.id || ('sh_' + dk),
dateKey: dk,
time: s.time || '',
ts: getSessionTimestampMs(s),
staff: s.staff || 'Chef',
fromSession: true
});
});
const days = [];
const todayKey = getLocalDateKey();
for (let offset = 6; offset >= 0; offset--) {
const d = new Date();
d.setHours(12, 0, 0, 0);
d.setDate(d.getDate() - offset);
const dk = getLocalDateKey(d);
const shortLbl = offset === 0 ? 'Today' : d.toLocaleDateString([], { weekday: 'short', day: 'numeric' });
const entries = loggedByDate[dk] || [];
days.push({
dateKey: dk,
label: shortLbl,
isToday: dk === todayKey,
done: entries.length > 0,
count: entries.length,
lastStaff: entries.length > 0 ? (entries[entries.length - 1].staff || 'Chef') : '',
lastTime: entries.length > 0 ? (entries[entries.length - 1].time || '') : ''
});
}
const missingDays = days.filter(d => !d.done);
const todayObj = days[days.length - 1];
return {
days: days,
missingDays: missingDays,
doneToday: Boolean(todayObj && todayObj.done),
loggedByDate: loggedByDate
};
}

function buildChefStockTakeAlertStripHTML(activeDateKey, isOnTrendsPage) {
const stInfo = getChefStockTakeStatusLast7Days();
const pillsHtml = stInfo.days.map(d => {
const isSelected = Boolean(activeDateKey && activeDateKey === d.dateKey);
const bg = isSelected ? 'var(--bg-layer-3)' : 'var(--bg-dark)';
const bdr = isSelected ? 'var(--text-main)' : (d.done ? 'var(--card-border)' : (d.isToday ? 'var(--amber-zone)' : 'rgba(239,68,68,0.45)'));
const col = isSelected ? 'var(--text-main)' : (d.done ? 'var(--text-secondary)' : (d.isToday ? 'var(--amber-zone)' : 'var(--red-zone)'));
const markCol = d.done ? 'var(--green-zone)' : (d.isToday ? 'var(--amber-zone)' : 'var(--red-zone)');
const mark = d.done ? '✓' : '!';
const tip = (d.done ? ('Logged by ' + d.lastStaff + (d.lastTime ? ' at ' + d.lastTime : '')) : 'No chef stock take logged') + ' — Tap to view this day';
return '<button type="button" onclick="selectStockTrendsDay(\'' + d.dateKey + '\')" title="' + escapeCashOutHtml(tip) + '" style="cursor:pointer; display:inline-flex; align-items:center; gap:5px; padding:5px 10px; border-radius:999px; font-size:11px; font-weight:' + (isSelected ? '800' : '600') + '; background:' + bg + '; border:' + (isSelected ? '1.5px' : '1px') + ' solid ' + bdr + '; color:' + col + ';">'
+ '<span style="color:' + markCol + '; font-weight:900;">' + mark + '</span><span>' + escapeCashOutHtml(d.label) + '</span></button>';
}).join('');

const overallPill = isOnTrendsPage
? '<button type="button" onclick="selectStockTrendsDay(null)" style="cursor:pointer; display:inline-flex; align-items:center; padding:5px 10px; border-radius:999px; font-size:11px; font-weight:' + (!activeDateKey ? '800' : '600') + '; background:' + (!activeDateKey ? 'var(--bg-layer-3)' : 'var(--bg-dark)') + '; border:' + (!activeDateKey ? '1.5px solid var(--text-main)' : '1px solid var(--card-border)') + '; color:' + (!activeDateKey ? 'var(--text-main)' : 'var(--text-muted)') + ';">Overall</button>'
: '';

const headline = !stInfo.doneToday
? '<span style="color:var(--amber-zone); font-weight:800;">! Chef stock take not logged today</span>'
: '<span style="color:var(--text-main); font-weight:700;"><span style="color:var(--green-zone); font-weight:900;">✓</span> Chef stock take logged today</span>';
const missedPast = stInfo.missingDays.filter(d => !d.isToday);
const missedNote = missedPast.length > 0
? (' · <span style="color:var(--red-zone); font-weight:700;">Missed ' + missedPast.length + ' (' + missedPast.map(x => x.label).join(', ') + ')</span>')
: ' · <span style="color:var(--text-muted);">Past 6 days complete</span>';

const rightBtn = isOnTrendsPage
? (activeDateKey ? '<button type="button" onclick="selectStockTrendsDay(null)" class="co-subtle-toggle-btn">← Overall Trends</button>' : '<span style="font-size:10.5px; color:var(--text-muted);">Tap a date to inspect</span>')
: '<button type="button" onclick="selectStockTrendsDay(null); switchView(\'stock-trends\');" class="co-subtle-toggle-btn">Stock Trends ➔</button>';

const leftAccent = !stInfo.doneToday ? 'border-left:3px solid var(--amber-zone);' : '';
return '<div class="history-card" style="padding:12px 14px; margin-bottom:12px; ' + leftAccent + '">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:9px;">'
+ '<div style="font-size:12px;">' + headline + missedNote + '</div>'
+ rightBtn
+ '</div>'
+ '<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">' + overallPill + pillsHtml + '</div>'
+ '</div>';
}

function setHistorySectionTab(tabKey) {
historyActiveSectionTab = tabKey || 'all';
renderHistoryView();
}

function formatSessionDateAndTime(session) {
if (!session) return '';
let dKey = String(session.dateKey || '').trim();
if (!dKey && session.createdAt) {
try { dKey = getLocalDateKey(new Date(Number(session.createdAt))); } catch (e) {}
}
let dateLabel = '';
if (dKey) {
const todayKey = getLocalDateKey();
const yest = new Date(); yest.setDate(yest.getDate() - 1);
const yestKey = getLocalDateKey(yest);
if (dKey === todayKey) {
dateLabel = 'Today';
} else if (dKey === yestKey) {
dateLabel = 'Yesterday';
} else {
const parts = dKey.split('-');
if (parts.length === 3) {
const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
dateLabel = isNaN(dt.getTime()) ? dKey : dt.toLocaleDateString([], { month: 'short', day: 'numeric' });
} else {
dateLabel = dKey;
}
}
}
const timeLabel = String(session.time || '').trim();
if (dateLabel && timeLabel) return `${dateLabel}, ${timeLabel}`;
return dateLabel || timeLabel || 'No date';
}

function buildSingleSessionOrderCardHTML(session, realIdx, dupMap) {
const hasItems = session.items && Object.keys(session.items).length > 0;
const st = session.orderStatus || (hasItems ? 'requested' : 'synced');
const waitDays = typeof getOrderWaitingDays === 'function' ? getOrderWaitingDays(session) : 0;
const isOverdue = hasItems && (st === 'ordered' || st === 'partial') && waitDays >= (Number(overdueAlertDays) || 2);
const overdueBadge = isOverdue
? '<span style="font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px; background:rgba(239,68,68,0.14); color:var(--red-zone); border:1px solid rgba(239,68,68,0.45);">Overdue ' + waitDays + 'd</span>'
: '';
let statusBadgeHtml = '';
if (!hasItems || st === 'synced') {
statusBadgeHtml = '<span style="font-size:10px; font-weight:700; padding:2px 8px; border-radius:999px; background:var(--bg-layer-2); color:var(--text-muted); border:1px solid var(--card-border);">Count Synced</span>';
} else if (st === 'received') {
statusBadgeHtml = '<span style="font-size:10px; font-weight:700; padding:2px 8px; border-radius:999px; background:var(--bg-layer-2); color:var(--green-zone); border:1px solid var(--card-border);">✓ Delivered (' + escapeCashOutHtml(session.receivedBy || 'Staff') + ')</span>';
} else if (st === 'partial') {
statusBadgeHtml = '<span style="font-size:10px; font-weight:800; padding:2px 8px; border-radius:999px; background:rgba(245,158,11,0.14); color:var(--amber-zone); border:1px solid rgba(245,158,11,0.45);">Partial Delivery</span> ' + overdueBadge;
} else if (st === 'ordered') {
statusBadgeHtml = '<span style="font-size:10px; font-weight:700; padding:2px 8px; border-radius:999px; background:var(--bg-layer-2); color:var(--text-secondary); border:1px solid var(--card-border);">Ordered' + (session.orderedBy ? ' (' + escapeCashOutHtml(session.orderedBy) + ')' : '') + '</span> ' + overdueBadge;
} else if (st === 'cancelled') {
statusBadgeHtml = '<span style="font-size:10px; font-weight:700; padding:2px 8px; border-radius:999px; background:var(--bg-layer-2); color:var(--text-muted); border:1px solid var(--card-border); text-decoration:line-through;">Cancelled</span>';
} else {
statusBadgeHtml = '<span style="font-size:10px; font-weight:800; padding:2px 8px; border-radius:999px; background:rgba(245,158,11,0.14); color:var(--amber-zone); border:1px solid rgba(245,158,11,0.45);">Pending Request</span>';
}
let itemsHtml = '';
if (hasItems) {
Object.keys(session.items).forEach(key => {
const it = session.items[key];
const recDone = it.receivedQty || 0;
const rem = it.qty - recDone;
let recTag = '';
if (st === 'received' || recDone >= it.qty) {
recTag = '<span style="font-size:11px; color:var(--green-zone); margin-left:6px;">✓ ' + it.qty + '/' + it.qty + '</span>';
} else if (st === 'partial' || session.receivingAttempted || it.missingAfterDelivery) {
recTag = recDone > 0
? '<span style="font-size:11px; font-weight:700; color:var(--red-zone); margin-left:6px;">✕ Shorted (' + recDone + '/' + it.qty + ', ' + rem + ' missing)</span>'
: '<span style="font-size:11px; font-weight:700; color:var(--red-zone); margin-left:6px;">✕ Not Received (0/' + it.qty + ')</span>';
}
const _isPartialItem = (st === 'partial' || session.receivingAttempted || it.missingAfterDelivery) && recDone < it.qty;
const _itemRowStyle = _isPartialItem
? 'style="border-left:2.5px solid var(--red-zone); padding:4px 8px; background:var(--bg-dark); border-radius:6px;"'
: 'style="padding:3px 2px;"';
const _localBadge = (session.localBuy || it.localBuy)
? ' <span style="font-size:9.5px; font-weight:700; color:var(--text-secondary); background:var(--bg-layer-2); border:1px solid var(--card-border); padding:1px 6px; border-radius:999px; margin-left:4px;">Local Buy</span>'
: '';
const normK = normalizeOrderItemKeyForDup(key);
const dupInfo = (dupMap && st !== 'cancelled') ? dupMap[normK] : null;
let dupPill = '';
if (dupInfo && dupInfo.orderCount >= 2) {
if (st !== 'received') {
const otherWho = dupInfo.entries.filter(e => e.sessionIdx !== realIdx).map(e => (e.dept === 'foh' ? 'FOH' : 'BOH') + ' ' + e.staff + ' (' + e.dateKey + ')').join(', ');
dupPill = ' <span title="Ordered ' + dupInfo.orderCount + ' times within 3 days — also in: ' + escapeCashOutHtml(otherWho) + '" style="display:inline-flex; align-items:center; gap:3px; font-size:9.5px; font-weight:800; color:var(--amber-zone); background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.45); padding:1px 6px; border-radius:999px; margin-left:5px;">! ' + dupInfo.orderCount + '× in 3d</span>';
} else if (Array.isArray(dupInfo.sameDayDates) && dupInfo.sameDayDates.includes(session.dateKey)) {
const sameDayOthers = dupInfo.entries.filter(e => e.sessionIdx !== realIdx && e.dateKey === session.dateKey).map(e => (e.dept === 'foh' ? 'FOH' : 'BOH') + ' ' + e.staff).join(', ');
dupPill = ' <span title="Reordered again on the same day (' + escapeCashOutHtml(session.dateKey) + ') — also in: ' + escapeCashOutHtml(sameDayOthers) + '" style="display:inline-flex; align-items:center; gap:3px; font-size:9.5px; font-weight:700; color:var(--text-muted); background:var(--bg-layer-2); border:1px solid var(--card-border); padding:1px 6px; border-radius:999px; margin-left:5px;">↻ Same-day repeat</span>';
}
}
itemsHtml += '<div class="history-item" ' + _itemRowStyle + '><span>' + escapeCashOutHtml(tItem(key)) + _localBadge + dupPill + ' ' + recTag + '</span><span style="font-weight:700; color:var(--text-secondary);">' + it.qty + ' ' + escapeCashOutHtml(it.unit || '') + '</span></div>';
});
} else {
itemsHtml = '<div class="history-item"><span style="color:var(--text-muted)">Stock count synced (No restock items triggered)</span></div>';
}
if (session.notes) {
itemsHtml += '<div style="margin-top: 8px; font-size: 12px; color: var(--text-secondary);"><strong>Notes:</strong> ' + escapeCashOutHtml(session.notes) + '</div>';
}
let adminActionBtns = '';
if (hasItems && st !== 'received' && st !== 'cancelled') {
adminActionBtns += '<button type="button" onclick="markSessionOrderAsOrdered(' + realIdx + ')" class="co-subtle-toggle-btn" style="color:var(--text-main); border-color:var(--border-strong);">✓ Mark Ordered</button>';
adminActionBtns += '<button type="button" onclick="markSessionOrderAsCancelled(' + realIdx + ')" class="co-subtle-toggle-btn" style="color:var(--text-muted);">✕ Cancel</button>';
}
if (hasItems && st !== 'received' && st !== 'cancelled') {
adminActionBtns += '<button type="button" onclick="openSessionOrderReceivingModal(' + realIdx + ')" class="co-subtle-toggle-btn" style="color:var(--green-zone); border-color:rgba(16,185,129,0.45);">+ Receive</button>';
}
const ownerDraftTopRightBtn = hasItems
? '<button type="button" onclick="openHistoryDistributorDraftsModal(' + realIdx + ')" class="co-subtle-toggle-btn" style="color:var(--text-main); border-color:var(--border-strong);">Email Draft</button>'
: '';
const dateTimeLabel = formatSessionDateAndTime(session);
const accentLeft = '';

return '<div class="history-card" style="padding:13px 15px; ' + accentLeft + '">'
+ '<div class="history-time" style="color:var(--text-main); font-size:13.5px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">'
+ '<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">'
+ '<span>' + escapeCashOutHtml(session.type || 'Order') + ' #' + (realIdx + 1) + '</span>'
+ '<span style="font-size:11.5px; font-weight:600; color:var(--text-secondary);">' + escapeCashOutHtml(dateTimeLabel) + ' · ' + escapeCashOutHtml(session.staff || 'Staff') + '</span>'
+ statusBadgeHtml
+ (session.deliveryDueDate ? ' <span style="font-size:10px; font-weight:800; padding:2px 8px; border-radius:999px; background:rgba(16,185,129,0.14); color:var(--green-zone); border:1px solid rgba(16,185,129,0.45);">Delivery Due: ' + escapeCashOutHtml(session.deliveryDueDate) + '</span>' : '')
+ '</div>'
+ ownerDraftTopRightBtn
+ '</div>'
+ itemsHtml
+ (adminActionBtns ? '<div style="margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--separator-color); display: flex; flex-wrap: wrap; gap: 6px;">' + adminActionBtns + '</div>' : '')
+ '</div>';
}

function buildCombined3DayOrdersSectionHTML(dupResult) {
const list = (dupResult && dupResult.allCombined) || [];
const dupCount = Object.keys((dupResult && dupResult.dupMap) || {}).length;
if (list.length === 0) {
return '<div class="history-card" style="padding:14px; font-size:12.5px; color:var(--text-muted);">No FOH or BOH orders in the last 3 days to combine.</div>';
}
const rowsHtml = list.map(grp => {
const totalByUnit = {};
grp.entries.forEach(e => {
const u = e.unit || 'units';
totalByUnit[u] = (totalByUnit[u] || 0) + Number(e.qty || 0);
});
const totSummary = Object.keys(totalByUnit).map(u => totalByUnit[u] + ' ' + u).join(' + ');
const breakdownHtml = grp.entries.map(e => {
const deptTag = e.dept === 'foh' ? 'FOH' : 'BOH';
return '<span style="display:inline-flex; align-items:center; gap:4px; font-size:10.5px; background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-secondary); padding:2px 7px; border-radius:6px;">'
+ '<strong style="color:var(--text-main);">' + deptTag + '</strong> '
+ escapeCashOutHtml(e.staff) + ' · ' + e.qty + ' ' + escapeCashOutHtml(e.unit || '')
+ ' (' + escapeCashOutHtml(e.dateKey) + (e.time ? ' ' + escapeCashOutHtml(e.time) : '') + ')'
+ '</span>';
}).join(' ');
const rowBorderLeft = grp.isDup ? 'border-left:3px solid var(--amber-zone);' : '';
const alertTag = grp.isDup
? '<span style="display:inline-flex; align-items:center; gap:4px; font-size:10px; font-weight:800; color:var(--amber-zone); background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.45); padding:1px 7px; border-radius:999px;">! Ordered ' + grp.orderCount + '× in 3d</span>'
: '';
return '<div style="padding:9px 12px; background:var(--bg-dark); border:1px solid var(--card-border); ' + rowBorderLeft + ' border-radius:9px; margin-bottom:6px;">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:5px;">'
+ '<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;"><strong style="font-size:13px; color:var(--text-main);">' + escapeCashOutHtml(grp.displayName) + '</strong>' + alertTag + '</div>'
+ '<strong style="font-size:12px; color:var(--text-secondary);">Total: ' + escapeCashOutHtml(totSummary) + '</strong>'
+ '</div>'
+ '<div style="display:flex; flex-wrap:wrap; gap:5px;">' + breakdownHtml + '</div>'
+ '</div>';
}).join('');

return '<div class="history-card" style="padding:14px; ' + (dupCount > 0 ? 'border-left:3px solid var(--amber-zone);' : '') + '">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">'
+ '<div><div style="font-size:13px; font-weight:800; color:var(--text-main);">Combined FOH + BOH Orders (Last 3 Days)</div>'
+ '<div style="font-size:11px; color:var(--text-muted);">Flags items ordered more than once within 3 days to prevent double-ordering.</div></div>'
+ (dupCount > 0 ? '<span style="font-size:10.5px; font-weight:800; color:var(--amber-zone); background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.45); padding:2px 9px; border-radius:999px;">! ' + dupCount + ' Repeated</span>' : '<span style="font-size:11px; color:var(--text-muted);">No 3-day overlaps</span>')
+ '</div>'
+ rowsHtml
+ '</div>';
}

function buildStockTakesListHTML() {
const snaps = [...(kitchenStockHistory || [])].sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0)).slice(0, 14);
const countOnlySessions = (sessionHistory || []).map((s, idx) => ({ s, idx })).filter(({ s }) => classifyHistorySessionBucket(s) === 'stock_take').reverse();
let html = buildChefStockTakeAlertStripHTML(null, false);
if (snaps.length === 0 && countOnlySessions.length === 0) {
html += '<div class="history-card" style="padding:14px; font-size:12.5px; color:var(--text-muted);">No kitchen stock takes logged yet.</div>';
return html;
}
if (snaps.length > 0) {
html += snaps.map(snap => {
const lv = snap.levels || {};
const lowItems = (proteins || []).filter(p => lv[p.id] !== undefined && lv[p.id] <= p.thresholdAmber);
const pills = (proteins || []).filter(p => lv[p.id] !== undefined).map(p => {
const v = lv[p.id];
const u = p.unitLabel || 'L';
const isRed = v <= p.thresholdRed;
const isLow = v <= p.thresholdAmber;
const valCol = isRed ? 'var(--red-zone)' : (isLow ? 'var(--amber-zone)' : 'var(--text-main)');
return '<span onclick="openItemHistoryModal(\'' + p.id + '\')" style="cursor:pointer; display:inline-flex; align-items:center; gap:5px; font-size:11px; padding:3px 8px; border-radius:7px; background:var(--bg-dark); border:1px solid var(--card-border);">'
+ '<span style="color:var(--text-secondary);">' + escapeCashOutHtml(tItem(p.name)) + '</span><strong style="color:' + valCol + ';">' + v + u + '</strong></span>';
}).join(' ');
return '<div class="history-card" style="padding:13px 15px;">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">'
+ '<div><strong style="font-size:13px; color:var(--text-main);">Chef Stock Take · ' + escapeCashOutHtml(snap.dateKey || '') + '</strong>'
+ '<span style="font-size:11px; color:var(--text-muted); margin-left:6px;">' + escapeCashOutHtml(snap.time || '') + ' · ' + escapeCashOutHtml(snap.staff || 'Chef') + '</span></div>'
+ '<span style="font-size:11px; font-weight:700; color:' + (lowItems.length > 0 ? 'var(--amber-zone)' : 'var(--text-muted)') + ';">' + lowItems.length + ' at/below Par</span>'
+ '</div>'
+ '<div style="display:flex; flex-wrap:wrap; gap:5px;">' + pills + '</div>'
+ '</div>';
}).join('');
}
if (countOnlySessions.length > 0 && snaps.length === 0) {
html += countOnlySessions.map(({ s, idx }) => buildSingleSessionOrderCardHTML(s, idx, {})).join('');
}
return html;
}

function buildStreamlinedOrdersSectionHTML(entries, dupMap, emptyMsg) {
if (!entries || entries.length === 0) {
return '<div class="history-card" style="padding:14px; color:var(--text-muted); font-size:12.5px;">' + emptyMsg + '</div>';
}
const rev = [...entries].reverse();
const needsAction = rev.filter(({ s }) => {
const st = s.orderStatus || 'requested';
return st === 'requested' || st === 'partial' || st === 'partial_ordered';
});
const alreadyOrdered = rev.filter(({ s }) => (s.orderStatus || 'requested') === 'ordered');
const completed = rev.filter(({ s }) => {
const st = s.orderStatus || 'requested';
return st === 'received' || st === 'cancelled' || st === 'synced';
});
let out = '';
if (needsAction.length > 0) {
out += '<div class="section-title" style="margin-top:4px; color:var(--text-main);">Needs Action (' + needsAction.length + ')</div>';
out += needsAction.map(({ s, idx }) => buildSingleSessionOrderCardHTML(s, idx, dupMap)).join('');
} else {
out += '<div class="history-card" style="padding:12px 14px; font-size:12.5px; color:var(--text-muted); margin-bottom:10px;">No pending requests right now — all active orders are placed.</div>';
}
if (alreadyOrdered.length > 0) {
out += '<div class="section-title" style="margin-top:14px; color:var(--text-muted);">Already Ordered — Awaiting Delivery (' + alreadyOrdered.length + ')</div>';
out += '<div class="history-card" style="padding:8px 12px;">';
out += alreadyOrdered.map(({ s, idx }) => {
const itemSummary = Object.keys(s.items || {}).map(k => escapeCashOutHtml(tItem(k)) + ' (' + s.items[k].qty + ')').join(', ');
return '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 2px; border-bottom:1px solid var(--separator-color);">'
+ '<div style="min-width:0; flex:1;">'
+ '<div style="font-size:12.5px; font-weight:700; color:var(--text-main);">' + escapeCashOutHtml(s.type || 'Order') + ' #' + (idx + 1)
+ ' <span style="font-weight:500; color:var(--text-muted); font-size:11.5px;">· ' + escapeCashOutHtml(formatSessionDateAndTime(s)) + ' · ' + escapeCashOutHtml(s.staff || 'Staff') + '</span></div>'
+ '<div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px; overflow:hidden; text-overflow:ellipsis;">' + itemSummary + '</div>'
+ '</div>'
+ '<div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">'
+ '<button type="button" onclick="openSessionOrderReceivingModal(' + idx + ')" class="sombreros-btn-solid-sm" style="padding:4px 11px; font-size:11px;">+ Receive</button>'
+ '<button type="button" onclick="openHistoryDistributorDraftsModal(' + idx + ')" class="sombreros-btn-link-sm" style="font-size:11px;">Email</button>'
+ '</div></div>';
}).join('');
out += '</div>';
}
if (completed.length > 0) {
out += '<details class="mm-more-reports-drawer" style="margin-top:12px;">'
+ '<summary><span>Completed &amp; Cancelled Orders (' + completed.length + ')</span><span class="mm-nav-chev-box" aria-hidden="true"><svg viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg></span></summary>'
+ '<div style="margin-top:10px;">' + completed.slice(0, 30).map(({ s, idx }) => buildSingleSessionOrderCardHTML(s, idx, dupMap)).join('') + '</div>'
+ '</details>';
}
return out;
}

function renderHistoryView() {
const container = document.getElementById('history-list-container');
if (!container) return;

const dupResult = getRecentThreeDayDuplicateInfo();
const dupMap = dupResult.dupMap;
const dupCount = Object.keys(dupMap).length;
const fohSessions = [];
const bohSessions = [];

(sessionHistory || []).forEach((s, idx) => {
const hasItems = s && s.items && Object.keys(s.items).length > 0;
if (!hasItems || (s.orderStatus || '') === 'synced') return;
const b = classifyHistorySessionBucket(s);
if (b === 'foh') fohSessions.push({ s, idx });
else if (b === 'boh') bohSessions.push({ s, idx });
});
const allOrderSessions = fohSessions.concat(bohSessions).sort((a, b) => a.idx - b.idx);

const stInfo = getChefStockTakeStatusLast7Days();
const tabs = [
{ key: 'all', label: 'Active Orders (' + allOrderSessions.filter(({ s }) => !['received','cancelled','synced'].includes(s.orderStatus || 'requested')).length + ')' },
{ key: 'foh', label: 'FOH Orders (' + fohSessions.length + ')' },
{ key: 'boh', label: 'BOH / Kitchen (' + bohSessions.length + ')' },
{ key: 'stock_takes', label: 'Stock Count Log' + (!stInfo.doneToday ? ' (!)' : '') },
{ key: 'combined', label: '3-Day Overlap' + (dupCount > 0 ? ' (! ' + dupCount + ')' : '') }
];

const tabBarHtml = '<div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px;">'
+ tabs.map(t => {
const active = historyActiveSectionTab === t.key;
const warn = !active && ((t.key === 'combined' && dupCount > 0) || (t.key === 'stock_takes' && !stInfo.doneToday));
const styleStr = active
? 'background:var(--bg-layer-3); border-color:var(--text-main); color:var(--text-main); font-weight:800;'
: (warn ? 'border-color:rgba(161,98,7,0.45); color:var(--amber-zone);' : '');
return '<button type="button" class="co-subtle-toggle-btn" style="' + styleStr + '" onclick="setHistorySectionTab(\'' + t.key + '\')">' + escapeCashOutHtml(t.label) + '</button>';
}).join('')
+ '</div>';

let bodyHtml = '';
if (historyActiveSectionTab === 'stock_takes') {
bodyHtml = buildStockTakesListHTML();
} else if (historyActiveSectionTab === 'foh') {
bodyHtml = buildStreamlinedOrdersSectionHTML(fohSessions, dupMap, 'No Front of House orders logged yet.');
} else if (historyActiveSectionTab === 'boh') {
bodyHtml = buildStreamlinedOrdersSectionHTML(bohSessions, dupMap, 'No Back of House / Kitchen orders logged yet.');
} else if (historyActiveSectionTab === 'combined') {
bodyHtml = buildCombined3DayOrdersSectionHTML(dupResult);
} else {
bodyHtml = buildStreamlinedOrdersSectionHTML(allOrderSessions, dupMap, 'No orders logged yet.');
}

container.innerHTML = tabBarHtml + bodyHtml;
}

// =========================================================================
// KITCHEN STOCK TRENDS & SINGLE-ITEM HISTORY POP-UP (SLEEK MINIMAL PALETTE)
// =========================================================================
let itemHistoryModalProteinId = null;
let itemHistoryModalRangeDays = 7;
let itemHistoryModalChartInstance = null;

function formatShortDateAxisLabel(dateKey) {
if (!dateKey) return '';
const todayKey = getLocalDateKey();
if (dateKey === todayKey) return 'Today';
const parts = String(dateKey).split('-');
if (parts.length !== 3) return dateKey;
const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
if (isNaN(d.getTime())) return dateKey;
return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function getAllKitchenSnapshotsMerged() {
const list = [...(kitchenStockHistory || [])].filter(s => s && s.levels && Object.keys(s.levels).length > 0);
const todayKey = getLocalDateKey();
const hasToday = list.some(s => s.dateKey === todayKey);
if (!hasToday) {
const liveLevels = {};
(proteins || []).forEach(p => {
const v = countState[p.id];
if (v !== null && v !== undefined && !isNaN(Number(v))) liveLevels[p.id] = Number(v);
});
if (Object.keys(liveLevels).length > 0) {
list.push({
id: 'live_now',
dateKey: todayKey,
time: 'Live Now',
ts: Date.now(),
staff: currentLoggedInUser || 'Current',
levels: liveLevels
});
}
}
list.sort((a, b) => Number(a.ts || 0) - Number(b.ts || 0));
return list;
}

function getFilteredKitchenSnapshots(rangeDays) {
const list = getAllKitchenSnapshotsMerged();
if (!rangeDays || rangeDays >= 999) return list;
const dStart = new Date();
dStart.setHours(0, 0, 0, 0);
dStart.setDate(dStart.getDate() - (Number(rangeDays) - 1));
const cutoffKey = getLocalDateKey(dStart);
return list.filter(s => String(s.dateKey || '') >= cutoffKey);
}

function buildDailySeriesForProtein(selProtein, rangeDays) {
const allSnaps = getAllKitchenSnapshotsMerged();
const latestByDate = {};
allSnaps.forEach(s => {
if (!s || !s.dateKey || !s.levels) return;
const v = s.levels[selProtein.id];
if (v === undefined || v === null || isNaN(Number(v))) return;
const prev = latestByDate[s.dateKey];
if (!prev || Number(s.ts || 0) >= Number(prev.ts || 0)) {
latestByDate[s.dateKey] = {
dateKey: s.dateKey,
time: s.time || '',
ts: Number(s.ts || 0),
staff: s.staff || 'Staff',
val: Number(v)
};
}
});

let axisDates = [];
if (!rangeDays || Number(rangeDays) >= 999) {
axisDates = Object.keys(latestByDate).sort();
if (axisDates.length === 0) axisDates = [getLocalDateKey()];
} else {
const countDays = Math.max(2, Number(rangeDays) || 7);
for (let offset = countDays - 1; offset >= 0; offset--) {
const d = new Date();
d.setHours(12, 0, 0, 0);
d.setDate(d.getDate() - offset);
axisDates.push(getLocalDateKey(d));
}
}

const axisPoints = [];
const loggedPoints = [];
let prevLoggedVal = null;

axisDates.forEach(dk => {
const rec = latestByDate[dk];
if (rec) {
const delta = prevLoggedVal !== null ? (rec.val - prevLoggedVal) : 0;
const isPrepSpike = prevLoggedVal !== null && rec.val > prevLoggedVal;
const pt = {
dateKey: dk,
label: formatShortDateAxisLabel(dk),
time: rec.time,
ts: rec.ts,
staff: rec.staff,
val: rec.val,
delta: delta,
isPrepSpike: isPrepSpike,
isLow: rec.val <= selProtein.thresholdAmber,
isRed: rec.val <= selProtein.thresholdRed,
hasData: true
};
axisPoints.push(pt);
loggedPoints.push(pt);
prevLoggedVal = rec.val;
} else {
axisPoints.push({
dateKey: dk,
label: formatShortDateAxisLabel(dk),
time: '',
ts: 0,
staff: '',
val: null,
delta: 0,
isPrepSpike: false,
isLow: false,
isRed: false,
hasData: false
});
}
});

return { axisPoints: axisPoints, loggedPoints: loggedPoints };
}

function buildSleekTrendChartConfig(selProtein, axisPoints, onPointClick) {
const isLight = document.body.classList.contains('light-theme') || (document.body.classList.contains('studio-shell') && !document.body.classList.contains('dark-studio'));
const uLbl = selProtein.unitLabel || 'L';
const maxY = selProtein.maxCount || 10;
const lineCol = isLight ? '#334155' : '#CBD5E1';
const fillCol = isLight ? 'rgba(51, 65, 85, 0.08)' : 'rgba(203, 213, 225, 0.08)';
const ptColors = axisPoints.map(pt => !pt.hasData ? 'transparent' : (pt.isPrepSpike ? '#10B981' : (pt.isRed ? '#EF4444' : (pt.isLow ? '#F59E0B' : lineCol))));
const ptRadii = axisPoints.map(pt => !pt.hasData ? 0 : (pt.isPrepSpike ? 6.5 : 4.5));

return {
type: 'line',
data: {
labels: axisPoints.map(pt => pt.label),
datasets: [
{
label: tItem(selProtein.name) + ' (' + uLbl + ')',
data: axisPoints.map(pt => pt.val),
borderColor: lineCol,
backgroundColor: fillCol,
fill: true,
spanGaps: true,
tension: 0.25,
borderWidth: 2,
pointBackgroundColor: ptColors,
pointBorderColor: isLight ? '#FFFFFF' : '#0B0E14',
pointBorderWidth: 1.5,
pointRadius: ptRadii
},
{
label: 'Par (' + selProtein.thresholdAmber + ' ' + uLbl + ')',
data: axisPoints.map(() => selProtein.thresholdAmber),
borderColor: 'rgba(245, 158, 11, 0.55)',
borderDash: [5, 5],
borderWidth: 1.4,
pointRadius: 0,
fill: false
}
]
},
options: {
responsive: true,
maintainAspectRatio: false,
onHover: function(evt, elements, chart) {
if (!chart || !chart.canvas) return;
chart.canvas.style.cursor = (onPointClick && elements && elements.length > 0) ? 'pointer' : 'default';
},
onClick: function(evt, elements) {
if (onPointClick && elements && elements.length > 0) {
const pt = axisPoints[elements[0].index];
if (pt && pt.dateKey) onPointClick(pt.dateKey);
}
},
plugins: {
legend: {
labels: {
color: isLight ? '#475569' : 'rgba(255,255,255,0.68)',
font: { size: 11 }
}
},
tooltip: {
callbacks: {
afterLabel: function(ctx) {
if (ctx.datasetIndex !== 0) return '';
const pt = axisPoints[ctx.dataIndex];
if (!pt || !pt.hasData) return 'No count logged this day';
if (pt.isPrepSpike) return '↑ Prepared (+' + pt.delta + ' ' + uLbl + ') by ' + pt.staff;
return 'Logged by ' + pt.staff + (pt.time ? ' (' + pt.time + ')' : '');
}
}
}
},
scales: {
y: {
beginAtZero: true,
max: maxY,
grid: { color: isLight ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.06)' },
ticks: { color: isLight ? '#64748B' : 'rgba(255,255,255,0.58)', stepSize: maxY > 12 ? 2 : 1 }
},
x: {
grid: { display: false },
ticks: { color: isLight ? '#64748B' : 'rgba(255,255,255,0.58)', maxRotation: 35, autoSkip: axisPoints.length > 14, font: { size: 10 } }
}
}
}
};
}

function setItemHistoryModalRange(days) {
itemHistoryModalRangeDays = Number(days) || 7;
renderItemHistoryModalContent();
}

function renderItemHistoryModalContent() {
const editorEl = document.getElementById('modal-editor-container');
if (!editorEl) return;
const selProtein = (proteins || []).find(p => p.id === itemHistoryModalProteinId) || (proteins || [])[0];
if (!selProtein) return;
itemHistoryModalProteinId = selProtein.id;

editorEl.style.display = 'flex';
editorEl.style.flexDirection = 'column';

const series = buildDailySeriesForProtein(selProtein, itemHistoryModalRangeDays);
const axisPoints = series.axisPoints;
const points = series.loggedPoints;

const uLbl = selProtein.unitLabel || 'L';
const curVal = countState[selProtein.id];
const lowCount = points.filter(pt => pt.isLow).length;
const lowPct = points.length > 0 ? Math.round((lowCount / points.length) * 100) : 0;
const prepSpikes = points.filter(pt => pt.isPrepSpike);
const lastPrepPt = prepSpikes.length > 0 ? prepSpikes[prepSpikes.length - 1] : null;
const pMeta = proteinPrepMeta && proteinPrepMeta[selProtein.id];
const lastPrepStr = lastPrepPt
? (lastPrepPt.dateKey + ' (+' + lastPrepPt.delta + ' ' + uLbl + ')')
: (pMeta ? ((pMeta.dateLabel || pMeta.dateKey) + ' (' + pMeta.fromVal + '→' + pMeta.toVal + ' ' + uLbl + ')') : 'None logged yet');

const curCol = (curVal === null || curVal === undefined) ? 'var(--text-muted)' : (curVal <= selProtein.thresholdRed ? 'var(--red-zone)' : (curVal <= selProtein.thresholdAmber ? 'var(--amber-zone)' : 'var(--text-main)'));

const ranges = [
{ days: 7, label: '7 Days' },
{ days: 14, label: '14 Days' },
{ days: 30, label: '30 Days' },
{ days: 999, label: 'All Time' }
];
const rangeBtnsHtml = ranges.map(r => {
const active = Number(itemHistoryModalRangeDays) === r.days;
const st = active ? 'background:var(--bg-layer-3); border-color:var(--text-main); color:var(--text-main); font-weight:800;' : '';
return '<button type="button" class="co-subtle-toggle-btn" style="' + st + '" onclick="setItemHistoryModalRange(' + r.days + ')">' + r.label + '</button>';
}).join('');

const logRowsHtml = points.length === 0
? '<div style="padding:14px; font-size:12px; color:var(--text-muted); text-align:center;">No historical readings recorded yet for this range.</div>'
: [...points].reverse().map(pt => {
const deltaBadge = pt.isPrepSpike
? '<span style="font-size:10.5px; font-weight:700; color:var(--green-zone);">↑ +' + pt.delta + ' ' + uLbl + ' Prepared</span>'
: (pt.delta < 0 ? '<span style="font-size:10.5px; color:var(--text-muted);">' + pt.delta + ' ' + uLbl + '</span>' : '<span style="font-size:10.5px; color:var(--text-muted);">—</span>');
const valCol = pt.isRed ? 'var(--red-zone)' : (pt.isLow ? 'var(--amber-zone)' : 'var(--text-main)');
return '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 12px; border-bottom:1px solid var(--separator-color); font-size:12.5px;">'
+ '<div><strong>' + escapeCashOutHtml(pt.dateKey) + '</strong> <span style="color:var(--text-muted);">' + escapeCashOutHtml(pt.time) + ' · ' + escapeCashOutHtml(pt.staff) + '</span></div>'
+ '<div style="display:flex; align-items:center; gap:10px;">' + deltaBadge + '<strong style="color:' + valCol + '; min-width:44px; text-align:right;">' + pt.val + ' ' + uLbl + '</strong></div>'
+ '</div>';
}).join('');

editorEl.innerHTML = ''
+ '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; flex-shrink:0;">'
+ '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' + rangeBtnsHtml + '</div>'
+ '<button type="button" id="item-hist-modal-full-btn" class="co-subtle-toggle-btn">Full Trends Page ➔</button>'
+ '</div>'
+ '<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-bottom:10px; flex-shrink:0;">'
+ '<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px; padding:10px 12px;">'
+ '<div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Current Level</div>'
+ '<div style="font-size:19px; font-weight:800; color:' + curCol + '; margin-top:2px;">' + (curVal !== null && curVal !== undefined ? (curVal + ' ' + uLbl) : '—') + '</div>'
+ '<div style="font-size:10.5px; color:var(--text-muted);">Par ' + selProtein.thresholdAmber + ' ' + uLbl + ' · Red ≤ ' + selProtein.thresholdRed + ' ' + uLbl + '</div>'
+ '</div>'
+ '<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px; padding:10px 12px;">'
+ '<div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Days At / Below Par</div>'
+ '<div style="font-size:19px; font-weight:800; color:' + (lowPct >= 50 ? 'var(--red-zone)' : (lowPct > 0 ? 'var(--amber-zone)' : 'var(--text-main)')) + '; margin-top:2px;">' + lowCount + ' / ' + points.length + ' (' + lowPct + '%)</div>'
+ '<div style="font-size:10.5px; color:var(--text-muted);">Logged days in range</div>'
+ '</div>'
+ '<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px; padding:10px 12px;">'
+ '<div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Prepared / Refills</div>'
+ '<div style="font-size:19px; font-weight:800; color:var(--text-main); margin-top:2px;">' + prepSpikes.length + '× Made</div>'
+ '<div style="font-size:10.5px; color:var(--text-muted);">Last: ' + escapeCashOutHtml(lastPrepStr) + '</div>'
+ '</div>'
+ '</div>'
+ '<div style="position:relative; width:100%; height:240px; min-height:200px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px; padding:10px; margin-bottom:10px; flex-shrink:0;">'
+ '<canvas id="itemHistoryModalChart"></canvas>'
+ '</div>'
+ '<div style="flex:1; min-height:0; display:flex; flex-direction:column;">'
+ '<div style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:5px; flex-shrink:0;">History (' + points.length + ' logged day' + (points.length === 1 ? '' : 's') + ')</div>'
+ '<div style="flex:1; min-height:0; overflow-y:auto; -webkit-overflow-scrolling:touch; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;">' + logRowsHtml + '</div>'
+ '</div>';

const fullBtn = document.getElementById('item-hist-modal-full-btn');
if (fullBtn) {
fullBtn.onclick = function() {
const m = document.getElementById('custom-modal');
if (m) m.style.display = 'none';
if (itemHistoryModalChartInstance) {
itemHistoryModalChartInstance.destroy();
itemHistoryModalChartInstance = null;
}
stockTrendsRangeDays = itemHistoryModalRangeDays;
stockTrendsSelectedDateKey = null;
openStockTrendsForItem(selProtein.id);
};
}

const canvas = document.getElementById('itemHistoryModalChart');
if (canvas && typeof Chart !== 'undefined') {
if (itemHistoryModalChartInstance) {
itemHistoryModalChartInstance.destroy();
itemHistoryModalChartInstance = null;
}
itemHistoryModalChartInstance = new Chart(canvas, buildSleekTrendChartConfig(selProtein, axisPoints, null));
}
}

function openItemHistoryModal(proteinId, defaultDays) {
const selProtein = (proteins || []).find(p => p.id === proteinId) || (proteins || [])[0];
if (!selProtein) return;
itemHistoryModalProteinId = selProtein.id;
if (defaultDays) itemHistoryModalRangeDays = Number(defaultDays);
showModal({
title: tItem(selProtein.name) + ' — History',
text: '',
type: 'custom-editor',
wide: true,
fullscreen: true,
showCancel: false,
confirmLabel: 'Close',
onConfirm: function() {
if (itemHistoryModalChartInstance) {
itemHistoryModalChartInstance.destroy();
itemHistoryModalChartInstance = null;
}
}
});
renderItemHistoryModalContent();
}

function openStockTrendsForItem(proteinId) {
if (proteinId) stockTrendsSelectedId = proteinId;
stockTrendsSelectedDateKey = null;
switchView('stock-trends');
}

function selectStockTrendsDay(dateKey) {
stockTrendsSelectedDateKey = dateKey || null;
const viewEl = document.getElementById('view-stock-trends');
if (!viewEl || !viewEl.classList.contains('active')) {
switchView('stock-trends');
} else {
renderStockTrendsView();
}
}

function setStockTrendsRange(days) {
stockTrendsRangeDays = Number(days) || 7;
stockTrendsSelectedDateKey = null;
document.querySelectorAll('#stock-trends-range-pills [data-days]').forEach(btn => {
btn.classList.toggle('active-chip', Number(btn.getAttribute('data-days')) === stockTrendsRangeDays);
});
renderStockTrendsView();
}

function selectStockTrendsItem(proteinId) {
stockTrendsSelectedId = proteinId;
stockTrendsSelectedDateKey = null;
renderStockTrendsView();
}

function renderStockTrendsDayPanel(dateKey) {
const panel = document.getElementById('stock-trends-day-panel');
if (!panel) return;
const allSnaps = getAllKitchenSnapshotsMerged();
const daySnaps = allSnaps.filter(s => s && s.dateKey === dateKey);
const prettyDate = formatShortDateAxisLabel(dateKey) + ' (' + dateKey + ')';

if (daySnaps.length === 0) {
panel.innerHTML = '<div class="history-card" style="padding:18px;">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">'
+ '<div style="font-size:15.5px; font-weight:800; color:var(--text-main);">Stock Take — ' + escapeCashOutHtml(prettyDate) + '</div>'
+ '<button type="button" onclick="selectStockTrendsDay(null)" class="co-subtle-toggle-btn">← Overall Trends</button>'
+ '</div>'
+ '<div style="font-size:13px; color:var(--text-muted); padding:8px 0;">No kitchen stock levels were logged on <strong>' + escapeCashOutHtml(dateKey) + '</strong>.</div>'
+ '</div>';
return;
}

const latestSnap = daySnaps[daySnaps.length - 1];
const lv = latestSnap.levels || {};
const groupOrder = [
{ key: 'protein', label: 'Main Proteins (Liters)' },
{ key: 'beans', label: 'Beans (Liters)' },
{ key: 'rice', label: 'Rice (Liters)' },
{ key: 'tamales', label: 'Tamales (Pieces)' }
];

let groupsHtml = '';
groupOrder.forEach(grp => {
const items = (proteins || []).filter(p => (p.group || 'protein') === grp.key);
if (items.length === 0) return;
groupsHtml += '<div style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.07em; margin:12px 0 6px 0;">' + grp.label + '</div>';
groupsHtml += '<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(210px, 1fr)); gap:8px;">';
items.forEach(p => {
const v = lv[p.id];
const hasV = v !== undefined && v !== null && !isNaN(Number(v));
const numV = hasV ? Number(v) : 0;
const maxV = p.maxCount || 10;
const u = p.unitLabel || 'L';
const pct = hasV ? Math.min(100, Math.round((numV / maxV) * 100)) : 0;
const isRed = hasV && numV <= p.thresholdRed;
const isAmber = hasV && !isRed && numV <= p.thresholdAmber;
const valCol = !hasV ? 'var(--text-muted)' : (isRed ? 'var(--red-zone)' : (isAmber ? 'var(--amber-zone)' : 'var(--text-main)'));
const barCol = !hasV ? 'var(--text-muted)' : (isRed ? 'var(--red-zone)' : (isAmber ? 'var(--amber-zone)' : 'var(--text-secondary)'));
const leftAccent = isRed ? 'border-left:3px solid var(--red-zone);' : (isAmber ? 'border-left:3px solid var(--amber-zone);' : '');
groupsHtml += '<div onclick="openItemHistoryModal(\'' + p.id + '\')" style="cursor:pointer; background:var(--bg-dark); border:1px solid var(--card-border); ' + leftAccent + ' border-radius:10px; padding:9px 11px;">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:5px;">'
+ '<span style="font-size:12.5px; font-weight:600; color:var(--text-main);">' + escapeCashOutHtml(tItem(p.name)) + '</span>'
+ '<strong style="font-size:13.5px; color:' + valCol + ';">' + (hasV ? (numV + ' ' + u) : '—') + '</strong>'
+ '</div>'
+ '<div style="width:100%; height:4px; background:var(--bg-layer-2); border-radius:999px; overflow:hidden; margin-bottom:4px;">'
+ '<div style="width:' + pct + '%; height:100%; background:' + barCol + '; border-radius:999px;"></div>'
+ '</div>'
+ '<div style="font-size:10px; color:var(--text-muted);">Par ' + p.thresholdAmber + ' ' + u + ' · Red ≤ ' + p.thresholdRed + ' ' + u + '</div>'
+ '</div>';
});
groupsHtml += '</div>';
});

const lowCount = (proteins || []).filter(p => lv[p.id] !== undefined && Number(lv[p.id]) <= p.thresholdAmber).length;

panel.innerHTML = '<div class="history-card" style="padding:15px 16px;">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:6px;">'
+ '<div>'
+ '<div style="font-size:15.5px; font-weight:800; color:var(--text-main);">Stock Levels — ' + escapeCashOutHtml(prettyDate) + '</div>'
+ '<div style="font-size:11.5px; color:var(--text-muted);">Logged by <strong>' + escapeCashOutHtml(latestSnap.staff || 'Chef') + '</strong> at ' + escapeCashOutHtml(latestSnap.time || '') + (daySnaps.length > 1 ? (' (' + daySnaps.length + ' counts — latest)') : '') + ' · <span style="color:' + (lowCount > 0 ? 'var(--amber-zone)' : 'var(--text-secondary)') + '; font-weight:700;">' + lowCount + ' at/below Par</span></div>'
+ '</div>'
+ '<button type="button" onclick="selectStockTrendsDay(null)" class="co-subtle-toggle-btn">← Overall Trends</button>'
+ '</div>'
+ groupsHtml
+ '</div>';
}

function renderStockTrendsView() {
const missingBannerEl = document.getElementById('stock-trends-missing-banner');
if (missingBannerEl) {
missingBannerEl.innerHTML = buildChefStockTakeAlertStripHTML(stockTrendsSelectedDateKey, true);
}
document.querySelectorAll('#stock-trends-range-pills [data-days]').forEach(btn => {
const isAct = !stockTrendsSelectedDateKey && Number(btn.getAttribute('data-days')) === stockTrendsRangeDays;
btn.classList.remove('active-chip');
btn.style.background = isAct ? 'var(--bg-layer-3)' : '';
btn.style.borderColor = isAct ? 'var(--text-main)' : '';
btn.style.color = isAct ? 'var(--text-main)' : '';
});

const dayPanelEl = document.getElementById('stock-trends-day-panel');
const overallWrapEl = document.getElementById('stock-trends-overall-wrap');
if (stockTrendsSelectedDateKey) {
if (dayPanelEl) {
dayPanelEl.style.display = 'block';
renderStockTrendsDayPanel(stockTrendsSelectedDateKey);
}
if (overallWrapEl) overallWrapEl.style.display = 'none';
return;
} else {
if (dayPanelEl) dayPanelEl.style.display = 'none';
if (overallWrapEl) overallWrapEl.style.display = 'block';
}

const pillsEl = document.getElementById('stock-trends-item-pills');
const kpisEl = document.getElementById('stock-trends-kpis');
const titleEl = document.getElementById('stock-trends-chart-title');
const parBadgeEl = document.getElementById('stock-trends-par-badge');
const logEl = document.getElementById('stock-trends-item-log');
const overviewEl = document.getElementById('stock-trends-overview-table');
if (!pillsEl || !kpisEl) return;

const selProtein = (proteins || []).find(p => p.id === stockTrendsSelectedId) || (proteins || [])[0];
if (!selProtein) return;
stockTrendsSelectedId = selProtein.id;

pillsEl.innerHTML = (proteins || []).map(p => {
const val = countState[p.id];
const u = p.unitLabel || 'L';
const isSel = p.id === selProtein.id;
const isRed = val !== null && val !== undefined && val <= p.thresholdRed;
const isLow = val !== null && val !== undefined && !isRed && val <= p.thresholdAmber;
const dotHtml = isRed
? '<span style="width:6px; height:6px; border-radius:50%; background:var(--red-zone); display:inline-block;"></span>'
: (isLow ? '<span style="width:6px; height:6px; border-radius:50%; background:var(--amber-zone); display:inline-block;"></span>' : '');
const bg = isSel ? 'var(--bg-layer-3)' : 'var(--bg-dark)';
const bdr = isSel ? 'var(--text-main)' : 'var(--card-border)';
const txtCol = isSel ? 'var(--text-main)' : 'var(--text-secondary)';
return '<button type="button" onclick="selectStockTrendsItem(\'' + p.id + '\')" style="display:inline-flex; align-items:center; gap:6px; padding:5px 10px; border-radius:999px; font-size:11.5px; font-weight:' + (isSel ? '800' : '600') + '; background:' + bg + '; border:' + (isSel ? '1.5px' : '1px') + ' solid ' + bdr + '; color:' + txtCol + '; cursor:pointer;">'
+ dotHtml
+ '<span>' + escapeCashOutHtml(tItem(p.name)) + '</span>'
+ '<span style="opacity:0.65; font-size:10.5px;">' + (val !== null && val !== undefined ? val + u : '—') + '</span>'
+ '</button>';
}).join('');

const series = buildDailySeriesForProtein(selProtein, stockTrendsRangeDays);
const axisPoints = series.axisPoints;
const points = series.loggedPoints;

const uLbl = selProtein.unitLabel || 'L';
const curVal = countState[selProtein.id];
const lowCount = points.filter(pt => pt.isLow).length;
const prepSpikes = points.filter(pt => pt.isPrepSpike);
const lastPrepPt = prepSpikes.length > 0 ? prepSpikes[prepSpikes.length - 1] : null;
const pMeta = proteinPrepMeta && proteinPrepMeta[selProtein.id];
const lastPrepStr = lastPrepPt
? (lastPrepPt.dateKey + ' (+' + lastPrepPt.delta + ' ' + uLbl + ')')
: (pMeta ? ((pMeta.dateLabel || pMeta.dateKey) + ' (' + pMeta.fromVal + '→' + pMeta.toVal + ' ' + uLbl + ')') : 'None logged yet');

const rangeTitleLbl = stockTrendsRangeDays >= 999 ? 'All Time' : ('Last ' + stockTrendsRangeDays + ' Days');
if (titleEl) titleEl.innerText = tItem(selProtein.name) + ' — ' + rangeTitleLbl;
if (parBadgeEl) parBadgeEl.innerText = 'Par ' + selProtein.thresholdAmber + ' ' + uLbl + ' · Red ≤ ' + selProtein.thresholdRed + ' ' + uLbl;

const curCol = (curVal === null || curVal === undefined) ? 'var(--text-muted)' : (curVal <= selProtein.thresholdRed ? 'var(--red-zone)' : (curVal <= selProtein.thresholdAmber ? 'var(--amber-zone)' : 'var(--text-main)'));
const lowPct = points.length > 0 ? Math.round((lowCount / points.length) * 100) : 0;

kpisEl.innerHTML = ''
+ '<div class="history-card" style="margin-bottom:0; padding:11px 14px;">'
+ '<div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Current Level</div>'
+ '<div style="font-size:20px; font-weight:800; color:' + curCol + '; margin-top:2px;">' + (curVal !== null && curVal !== undefined ? (curVal + ' ' + uLbl) : '—') + '</div>'
+ '<div style="font-size:10.5px; color:var(--text-muted);">Par ' + selProtein.thresholdAmber + ' ' + uLbl + '</div>'
+ '</div>'
+ '<div class="history-card" style="margin-bottom:0; padding:11px 14px;">'
+ '<div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Days At / Below Par</div>'
+ '<div style="font-size:20px; font-weight:800; color:' + (lowPct >= 50 ? 'var(--red-zone)' : (lowPct > 0 ? 'var(--amber-zone)' : 'var(--text-main)')) + '; margin-top:2px;">' + lowCount + ' / ' + points.length + ' (' + lowPct + '%)</div>'
+ '<div style="font-size:10.5px; color:var(--text-muted);">Logged days in window</div>'
+ '</div>'
+ '<div class="history-card" style="margin-bottom:0; padding:11px 14px;">'
+ '<div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Prepared / Refills</div>'
+ '<div style="font-size:20px; font-weight:800; color:var(--text-main); margin-top:2px;">' + prepSpikes.length + '× Made</div>'
+ '<div style="font-size:10.5px; color:var(--text-muted);">Last: ' + escapeCashOutHtml(lastPrepStr) + '</div>'
+ '</div>';

const canvas = document.getElementById('stockTrendsChart');
if (canvas && typeof Chart !== 'undefined') {
if (stockTrendsChartInstance) {
stockTrendsChartInstance.destroy();
stockTrendsChartInstance = null;
}
stockTrendsChartInstance = new Chart(canvas, buildSleekTrendChartConfig(selProtein, axisPoints, selectStockTrendsDay));
}

if (logEl) {
if (points.length === 0) {
logEl.innerHTML = '<div style="font-size:12px; color:var(--text-muted); padding:8px;">No historical readings recorded yet for this range.</div>';
} else {
logEl.innerHTML = [...points].reverse().map(pt => {
const deltaBadge = pt.isPrepSpike
? '<span style="font-size:10.5px; font-weight:700; color:var(--green-zone);">↑ +' + pt.delta + ' ' + uLbl + ' Prepared</span>'
: (pt.delta < 0 ? '<span style="font-size:10.5px; color:var(--text-muted);">' + pt.delta + ' ' + uLbl + '</span>' : '<span style="font-size:10.5px; color:var(--text-muted);">—</span>');
const valCol = pt.isRed ? 'var(--red-zone)' : (pt.isLow ? 'var(--amber-zone)' : 'var(--text-main)');
return '<div onclick="selectStockTrendsDay(\'' + pt.dateKey + '\')" style="cursor:pointer; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:7px 10px; border-bottom:1px solid var(--separator-color); font-size:12px;">'
+ '<div><strong>' + escapeCashOutHtml(pt.dateKey) + '</strong> <span style="color:var(--text-muted);">' + escapeCashOutHtml(pt.time) + ' · ' + escapeCashOutHtml(pt.staff) + '</span></div>'
+ '<div style="display:flex; align-items:center; gap:10px;">' + deltaBadge + '<strong style="color:' + valCol + '; min-width:44px; text-align:right;">' + pt.val + ' ' + uLbl + '</strong></div>'
+ '</div>';
}).join('');
}
}

if (overviewEl) {
const summaryRows = (proteins || []).map(p => {
const sData = buildDailySeriesForProtein(p, stockTrendsRangeDays).loggedPoints;
const tot = sData.length;
const low = sData.filter(pt => pt.isLow).length;
const preps = sData.filter(pt => pt.isPrepSpike).length;
const pct = tot > 0 ? Math.round((low / tot) * 100) : 0;
return { p, tot, low, preps, pct, cur: countState[p.id] };
}).sort((a, b) => b.pct - a.pct || b.low - a.low);

overviewEl.innerHTML = summaryRows.map(r => {
const u = r.p.unitLabel || 'L';
const pctCol = r.pct >= 60 ? 'var(--red-zone)' : (r.pct >= 30 ? 'var(--amber-zone)' : 'var(--text-muted)');
const isCurSel = r.p.id === selProtein.id;
return '<div onclick="selectStockTrendsItem(\'' + r.p.id + '\')" style="cursor:pointer; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 10px; border-radius:8px; margin-bottom:4px; background:' + (isCurSel ? 'var(--bg-layer-2)' : 'var(--bg-dark)') + '; border:1px solid ' + (isCurSel ? 'var(--border-strong)' : 'var(--card-border)') + '; font-size:12px;">'
+ '<div style="min-width:140px; flex:1;"><strong style="color:var(--text-main);">' + escapeCashOutHtml(tItem(r.p.name)) + '</strong> <span style="font-size:11px; color:var(--text-muted);">Par ' + r.p.thresholdAmber + u + '</span></div>'
+ '<div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">'
+ '<span style="font-size:11px; color:var(--text-secondary);">Now <strong>' + (r.cur !== null && r.cur !== undefined ? r.cur + u : '—') + '</strong></span>'
+ '<span style="font-size:11px; font-weight:700; color:' + pctCol + ';">Low ' + r.low + '/' + r.tot + ' (' + r.pct + '%)</span>'
+ '<span style="font-size:11px; color:var(--text-muted);">Made ' + r.preps + '×</span>'
+ '</div>'
+ '</div>';
}).join('');
}
}
function markSessionOrderAsCancelled(sessionIdx) {
requireManagerPIN(() => {
const session = sessionHistory[sessionIdx];
if (!session) return;
session.orderStatus = 'cancelled';
session.cancelledBy = currentLoggedInUser;
session.updatedAt = Date.now();
if (typeof reconcileActiveOrderTrackersFromSessions === 'function') reconcileActiveOrderTrackersFromSessions();
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('orders', 'order_cancelled', 'Cancelled ' + (session.type || 'Order') + ' #' + (sessionIdx + 1), { sessionId: session.id, items: session.items });
}
saveSombrerosState(true);
if (typeof refreshAllOrderingViewsUI === 'function') refreshAllOrderingViewsUI();
showTopToast({
title: currentLang === 'es' ? 'Pedido Cancelado' : 'Order Status Changed: Cancelled',
message: `Order #${sessionIdx + 1} has been marked as CANCELLED.`,
variant: 'amber',
sticky: true,
requireDismissBtn: true
});
});
}
function markSessionOrderAsOrdered(sessionIdx) {
requireManagerPIN(() => {
const session = sessionHistory[sessionIdx];
if (!session) return;
session.orderStatus = 'ordered';
session.orderedBy = currentLoggedInUser;
session.updatedAt = Date.now();
if (!session.orderedAt) session.orderedAt = Date.now();
session.draftToastShown = true;
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
Object.keys(session.items || {}).forEach(itemName => {
if (recentlyOrderedItems[itemName]) {
recentlyOrderedItems[itemName].status = 'ordered';
}
if (singleUseOrderedTracker[itemName]) {
singleUseOrderedTracker[itemName].status = 'ordered';
}
proteins.forEach(p => {
if (p.defaultOrder && p.defaultOrder.item === itemName) {
meatOrderedInSession[p.id] = { time: timeStr, staff: currentLoggedInUser, status: 'ordered' };
}
});
});
saveSombrerosState();
renderHistoryView();
renderHomeDashboard();
showTopToast({
title: currentLang === 'es' ? '✓ Estado Cambiado: Pedido Confirmado' : '✓ Status Changed: Marked as Ordered',
message: `${session.type || 'Order'} #${sessionIdx + 1} is now officially marked as ORDERED across all screens.`,
variant: 'ordered',
sticky: true,
requireDismissBtn: true,
alertId: `ord-status-${sessionIdx}`
});
});
}
function setReceiveRowQty(kIdx, qtyVal, orderedQty) {
const inp = document.getElementById(`sess-rec-${kIdx}`);
if (inp) inp.value = qtyVal;
updateReceiveRowVisualState(kIdx, orderedQty);
}

function setAllReceiveRows(mode, totalRows) {
for (let i = 0; i < totalRows; i++) {
const inp = document.getElementById(`sess-rec-${i}`);
if (!inp) continue;
const ordQty = Number(inp.getAttribute('data-ordered-qty') || 0);
inp.value = mode === 'full' ? ordQty : 0;
updateReceiveRowVisualState(i, ordQty);
}
}

function updateReceiveRowVisualState(kIdx, orderedQty) {
const inp = document.getElementById(`sess-rec-${kIdx}`);
const row = document.getElementById(`sess-rec-row-${kIdx}`);
const fullBtn = document.getElementById(`sess-rec-full-${kIdx}`);
const zeroBtn = document.getElementById(`sess-rec-zero-${kIdx}`);
if (!inp || !row) return;
const val = Math.max(0, Number(inp.value || 0));
const isFull = val >= orderedQty && orderedQty > 0;
const isZero = val === 0;
if (isFull) {
row.style.borderLeft = '4px solid var(--green-zone)';
row.style.background = 'rgba(16,185,129,0.06)';
} else if (isZero) {
row.style.borderLeft = '4px solid var(--red-zone)';
row.style.background = 'rgba(239,68,68,0.07)';
} else {
row.style.borderLeft = '4px solid var(--amber-zone)';
row.style.background = 'rgba(245,158,11,0.08)';
}
if (fullBtn) {
fullBtn.style.background = isFull ? 'var(--green-zone)' : 'transparent';
fullBtn.style.color = isFull ? '#FFFFFF' : 'var(--green-zone)';
}
if (zeroBtn) {
zeroBtn.style.background = isZero ? 'var(--red-zone)' : 'transparent';
zeroBtn.style.color = isZero ? '#FFFFFF' : 'var(--red-zone)';
}
}

function openSessionOrderReceivingModal(sessionIdx) {
const session = sessionHistory[sessionIdx];
if (!session || !session.items) return;
const keys = Object.keys(session.items);
if (keys.length === 0) return;
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'flex';
editorEl.style.flexDirection = 'column';
const hasPriorReceiving = Boolean(session.receivingAttempted || session.orderStatus === 'partial' || session.orderStatus === 'received');
const rowsHtml = keys.map((k, kIdx) => {
const it = session.items[k];
const ordQty = Number(it.qty || 0);
// On first receive, pre-fill full ordered qty; on subsequent edits, show the exact saved receivedQty so you can fix/update anything directly!
const initialVal = hasPriorReceiving ? Number(it.receivedQty || 0) : ordQty;
return `
<div id="sess-rec-row-${kIdx}" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; padding:10px 14px; background:var(--bg-dark); border:1px solid var(--card-border); border-left:4px solid var(--green-zone); border-radius:10px; margin-bottom:7px; gap:10px;">
<div style="flex:1; min-width:180px;">
<div style="font-size:14px; font-weight:800; color:var(--text-main);">${tItem(k)}</div>
<div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">Ordered: <strong>${ordQty} ${escapeCashOutHtml(it.unit || '')}</strong>${hasPriorReceiving ? ` · Saved so far: ${Number(it.receivedQty || 0)}` : ''}</div>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
<button type="button" id="sess-rec-zero-${kIdx}" onclick="setReceiveRowQty(${kIdx}, 0, ${ordQty})" style="background:transparent; border:1.5px solid var(--red-zone); color:var(--red-zone); padding:6px 10px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer; white-space:nowrap;">
✕ Didn't Arrive
</button>
<button type="button" id="sess-rec-full-${kIdx}" onclick="setReceiveRowQty(${kIdx}, ${ordQty}, ${ordQty})" style="background:transparent; border:1.5px solid var(--green-zone); color:var(--green-zone); padding:6px 10px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer; white-space:nowrap;">
✓ Full (${ordQty})
</button>
<input type="number" id="sess-rec-${kIdx}" data-ordered-qty="${ordQty}" min="0" max="${Math.max(10, ordQty * 3)}" step="any" value="${initialVal}" oninput="updateReceiveRowVisualState(${kIdx}, ${ordQty})" class="settings-input" style="width:70px; padding:6px; font-size:13.5px;">
<span style="font-size:11.5px; color:var(--text-muted); min-width:44px;">${escapeCashOutHtml(it.unit || '')}</span>
</div>
</div>
`;
}).join('');
editorEl.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; flex-shrink:0;">
<span style="font-size:12px; color:var(--text-muted);">Tap <strong>✕ Didn't Arrive</strong> for missing items, <strong>✓ Full</strong> for items that arrived, or type the exact quantity received. Works whether the order was marked Ordered or not.</span>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="setAllReceiveRows('full', ${keys.length})" style="background:rgba(16,185,129,0.14); border:1px solid var(--green-zone); color:var(--green-zone); padding:6px 11px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">✓ All Arrived</button>
<button type="button" onclick="setAllReceiveRows('zero', ${keys.length})" style="background:rgba(239,68,68,0.12); border:1px solid var(--red-zone); color:var(--red-zone); padding:6px 11px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">✕ Set All to 0</button>
</div>
</div>
<div style="flex:1; min-height:0; overflow-y:auto; -webkit-overflow-scrolling:touch; padding-right:4px;">
${rowsHtml}
</div>
`;
}
showModal({
title: currentLang === 'es' ? `Recibir Pedido #${sessionIdx + 1}` : `Receive Order #${sessionIdx + 1} (Full or Partial)`,
text: `${session.type || 'Order'} • ${session.time}`,
type: 'custom-editor',
wide: true,
fullscreen: true,
showCancel: true,
confirmLabel: currentLang === 'es' ? 'Guardar Cantidades Recibidas ✓' : 'Save Received Quantities ✓',
onConfirm: () => {
let allComplete = true;
const nowTs = Date.now();
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dateStr = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
session.receivingAttempted = true;
session.lastReceivingAt = nowTs;
session.updatedAt = nowTs;
keys.forEach((k, kIdx) => {
const inp = document.getElementById(`sess-rec-${kIdx}`);
const newTotalRec = Math.max(0, Number(inp ? inp.value : 0));
const it = session.items[k];
const ordQty = Number(it.qty || 0);
const prevRec = Number(it.receivedQty || 0);
const deltaAdded = Math.max(0, newTotalRec - prevRec);
it.receivedQty = newTotalRec;
const rem = Math.max(0, ordQty - newTotalRec);
['foh-single', 'boh-single'].forEach(dKey => {
const catMatch = (departmentCatalogs[dKey] || []).find(c => c.name === k);
if (catMatch) {
if (deltaAdded > 0) catMatch.stock += deltaAdded;
if (rem <= 0) {
delete singleUseOrderedTracker[k];
delete recentlyOrderedItems[k];
singleUseAutoOrderToggles[catMatch.id] = true;
} else {
singleUseOrderedTracker[k] = {
qty: rem,
date: `${dateStr}, ${timeStr} (Partial - ${rem} missing)`,
staff: session.staff || currentLoggedInUser,
status: 'missing',
missingSince: (singleUseOrderedTracker[k] && singleUseOrderedTracker[k].missingSince) || nowTs,
stockAtOrder: catMatch.stock
};
singleUseAutoOrderToggles[catMatch.id] = false;
}
}
});
if (rem > 0) {
allComplete = false;
it.missingAfterDelivery = true;
if (!it.missingSince) it.missingSince = nowTs;
recentlyOrderedItems[k] = Object.assign({}, recentlyOrderedItems[k] || {}, {
qty: rem,
unit: it.unit,
time: timeStr,
date: dateStr,
staff: session.staff || currentLoggedInUser,
status: 'partial'
});
} else {
it.missingAfterDelivery = false;
delete recentlyOrderedItems[k];
}
});
if (allComplete) {
session.orderStatus = 'received';
session.receivedBy = currentLoggedInUser;
session.receivedAt = timeStr;
session.receivedDate = getLocalDateKey();
} else {
session.orderStatus = 'partial';
if (!session.missingSince) session.missingSince = nowTs;
}
if (typeof reconcileActiveOrderTrackersFromSessions === 'function') reconcileActiveOrderTrackersFromSessions();
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('orders', allComplete ? 'order_received_full' : 'order_received_partial', (allComplete ? 'Received ' : 'Partial receive ') + (session.type || 'Order') + ' #' + (sessionIdx + 1), { sessionId: session.id, status: session.orderStatus, items: session.items });
}
saveSombrerosState(true);
if (typeof refreshAllOrderingViewsUI === 'function') refreshAllOrderingViewsUI();
if (typeof renderAdminCommandCenter === 'function') {
try { renderAdminCommandCenter(); } catch (e) {}
}
showTopToast({
title: allComplete
  ? (currentLang === 'es' ? '✓ Entrega Completa Guardada' : '✓ Full Delivery Saved')
  : (currentLang === 'es' ? '● Entrega Parcial Guardada' : '● Partial Delivery Saved'),
message: allComplete
  ? (currentLang === 'es' ? `Todas las cantidades del Pedido #${sessionIdx + 1} se guardaron como recibidas.` : `All items in Order #${sessionIdx + 1} saved as received.`)
  : (currentLang === 'es' ? `Cantidades recibidas y faltantes guardadas en el Pedido #${sessionIdx + 1}.` : `Saved exact received & missing quantities on Order #${sessionIdx + 1}.`),
variant: allComplete ? 'ordered' : 'amber',
durationMs: 3600
});
}
});
setTimeout(() => {
keys.forEach((k, kIdx) => updateReceiveRowVisualState(kIdx, Number(session.items[k].qty || 0)));
}, 20);
}
function markSessionOrderAsOrderedSilent(sessionIdx, fromSubmitBtn = false) {
const session = sessionHistory[sessionIdx];
if (!session) return;
const alreadyNotified = Boolean(session.draftToastShown);
session.orderStatus = 'ordered';
session.orderedBy = currentLoggedInUser;
if (!session.orderedAt) session.orderedAt = Date.now();
session.draftToastShown = true;
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
Object.keys(session.items || {}).forEach(itemName => {
if (recentlyOrderedItems[itemName]) {
recentlyOrderedItems[itemName].status = 'ordered';
}
if (singleUseOrderedTracker[itemName]) {
singleUseOrderedTracker[itemName].status = 'ordered';
}
proteins.forEach(p => {
if (p.defaultOrder && p.defaultOrder.item === itemName) {
meatOrderedInSession[p.id] = { time: timeStr, staff: currentLoggedInUser, status: 'ordered' };
}
});
});
saveSombrerosState();
renderHistoryView();
renderHomeDashboard();
if (fromSubmitBtn && alreadyNotified) {
return;
}
showTopToast({
title: currentLang === 'es' ? '✓ Estado Cambiado: Marcado como Pedido' : '✓ Status Changed: Marked as Ordered',
message: `${session.type || 'Order'} #${sessionIdx + 1} is now officially marked as ORDERED.`,
variant: 'ordered',
sticky: true,
requireDismissBtn: true,
alertId: `ord-status-${sessionIdx}`,
onDismiss: () => {
const modalEl = document.getElementById('custom-modal');
if (modalEl && modalEl.style.display !== 'none') {
modalEl.style.display = 'none';
}
renderHistoryView();
renderHomeDashboard();
}
});
}
function getVendorShortLabel(distKey) {
if (distKey === 'butcher') return 'Butcher';
if (distKey === 'produce') return 'Veggies / Produce';
if (distKey === 'packaging') return 'Containers / Supplies';
return distKey;
}
function getSessionVendorSummary(session) {
const items = session && session.items ? session.items : {};
const allVendorsSet = new Set();
Object.keys(items).forEach(itemName => {
allVendorsSet.add(classifyDistributorForItem(itemName, session.type || ''));
});
const allVendors = Array.from(allVendorsSet);
const sentMap = session.sentVendors || {};
const sentVendors = allVendors.filter(v => Boolean(sentMap[v]) || session.orderStatus === 'ordered' || session.orderStatus === 'received');
const pendingVendors = allVendors.filter(v => !sentVendors.includes(v));
return { allVendors, sentVendors, pendingVendors };
}
function markSessionVendorAsOrdered(sessionIdx, distKey) {
const session = sessionHistory[sessionIdx];
if (!session) return;
if (!session.sentVendors) session.sentVendors = {};
session.sentVendors[distKey] = true;
session.orderedBy = currentLoggedInUser;
if (!session.orderedAt) session.orderedAt = Date.now();
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
Object.keys(session.items || {}).forEach(itemName => {
const itemVendor = classifyDistributorForItem(itemName, session.type || '');
if (itemVendor !== distKey) return;
if (recentlyOrderedItems[itemName]) {
recentlyOrderedItems[itemName].status = 'ordered';
}
if (singleUseOrderedTracker[itemName]) {
singleUseOrderedTracker[itemName].status = 'ordered';
}
proteins.forEach(p => {
if (p.defaultOrder && p.defaultOrder.item === itemName) {
meatOrderedInSession[p.id] = { time: timeStr, staff: currentLoggedInUser, status: 'ordered' };
}
});
});
const { pendingVendors } = getSessionVendorSummary(session);
if (pendingVendors.length === 0) {
session.orderStatus = 'ordered';
} else {
session.orderStatus = 'partial_ordered';
}
saveSombrerosState();
renderHistoryView();
renderHomeDashboard();
setTimeout(() => {
const modalEl = document.getElementById('custom-modal');
if (modalEl && modalEl.style.display === 'flex') {
openHistoryDistributorDraftsModal(sessionIdx);
}
}, 150);
const pendingText = pendingVendors.length > 0
? ` Still pending: ${pendingVendors.map(getVendorShortLabel).join(', ')}.`
: ' All parts of this order are now marked ORDERED.';
showTopToast({
title: `✓ ${getVendorShortLabel(distKey)} Marked Ordered`,
message: `${session.type || 'Order'} #${sessionIdx + 1}: ${getVendorShortLabel(distKey)} sent.${pendingText}`,
variant: 'ordered',
durationMs: 4200,
sticky: false
});
}
function copyVendorDraftText(draftIdx, btnEl) {
const d = (lastGeneratedDistributorDrafts || [])[draftIdx];
if (!d) return;
const textToCopy = d.bodyText || '';
const finishCopy = () => {
if (btnEl) {
const orig = btnEl.getAttribute('data-orig-lbl') || btnEl.innerText;
btnEl.setAttribute('data-orig-lbl', orig);
btnEl.style.background = 'var(--green-zone)';
btnEl.style.color = '#FFFFFF';
btnEl.style.borderColor = 'var(--green-zone)';
btnEl.innerText = 'Copied ✓';
setTimeout(() => {
btnEl.style.background = 'var(--bg-layer-2)';
btnEl.style.color = 'var(--text-main)';
btnEl.style.borderColor = 'var(--card-border)';
btnEl.innerText = orig;
}, 1800);
}
showTopToast({
title: '✓ Order Copied',
message: `${d.vendorName || 'Vendor'} order copied — ready to paste into WhatsApp, text, or email.`,
variant: 'ordered',
durationMs: 2600
});
};
if (navigator.clipboard && navigator.clipboard.writeText) {
navigator.clipboard.writeText(textToCopy).then(finishCopy).catch(() => {
const ta = document.createElement('textarea');
ta.value = textToCopy;
document.body.appendChild(ta);
ta.select();
try { document.execCommand('copy'); } catch (e) {}
document.body.removeChild(ta);
finishCopy();
});
} else {
const ta = document.createElement('textarea');
ta.value = textToCopy;
document.body.appendChild(ta);
ta.select();
try { document.execCommand('copy'); } catch (e) {}
document.body.removeChild(ta);
finishCopy();
}
}

function copyAllVendorDraftsText(btnEl) {
const drafts = lastGeneratedDistributorDrafts || [];
if (drafts.length === 0) return;
const combined = drafts.map(d => `=== ${d.vendorName} ===\n${d.bodyText}`).join('\n\n');
const finishCopy = () => {
if (btnEl) {
const orig = btnEl.getAttribute('data-orig-lbl') || btnEl.innerText;
btnEl.setAttribute('data-orig-lbl', orig);
btnEl.innerText = 'Copied All ✓';
setTimeout(() => { btnEl.innerText = orig; }, 1800);
}
showTopToast({
title: '✓ Full Order Copied',
message: 'All vendor sections copied to clipboard.',
variant: 'ordered',
durationMs: 2500
});
};
if (navigator.clipboard && navigator.clipboard.writeText) {
navigator.clipboard.writeText(combined).then(finishCopy).catch(() => {
const ta = document.createElement('textarea');
ta.value = combined;
document.body.appendChild(ta);
ta.select();
try { document.execCommand('copy'); } catch (e) {}
document.body.removeChild(ta);
finishCopy();
});
} else {
const ta = document.createElement('textarea');
ta.value = combined;
document.body.appendChild(ta);
ta.select();
try { document.execCommand('copy'); } catch (e) {}
document.body.removeChild(ta);
finishCopy();
}
}

function openHistoryDistributorDraftsModal(realSessionIdx) {
requireManagerPIN(() => {
const session = sessionHistory[realSessionIdx];
if (!session || !session.items) return;
const drafts = generateDistributorDrafts(
session.items,
session.staff || 'Staff',
session.time,
session.notes || '',
session.type || '',
session.deliveryDueDate || ''
);
lastGeneratedDistributorDrafts = drafts;
const editorEl = document.getElementById('modal-editor-container');
if (!editorEl) return;
editorEl.style.display = 'flex';
editorEl.style.flexDirection = 'column';
const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const sentMap = session.sentVendors || {};
if (drafts.length === 0) {
editorEl.innerHTML = `<div style="font-size:13px; color:var(--text-muted); padding:16px;">No distributor items found in this log.</div>`;
} else {
const cardsHtml = drafts.map((d, dIdx) => {
const isVendorSent = Boolean(sentMap[d.distKey]) || session.orderStatus === 'ordered' || session.orderStatus === 'received';
const statusPill = isVendorSent
? `<span style="font-size:10px; font-weight:800; color:#38BDF8; background:rgba(56,189,248,0.16); border:1px solid #38BDF8; padding:2px 8px; border-radius:6px;">✓ ORDERED</span>`
: `<span style="font-size:10px; font-weight:800; color:var(--amber-zone); background:rgba(245,158,11,0.16); border:1px solid var(--amber-zone); padding:2px 8px; border-radius:6px;">PENDING</span>`;
return `
<div style="background: var(--bg-dark); border: 1px solid ${isVendorSent ? '#38BDF8' : 'var(--card-border)'}; border-radius: 12px; padding: 14px; margin-bottom: 12px;">
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px; flex-wrap:wrap;">
<div style="font-size: 14px; font-weight: 800; color: var(--text-main);">${d.label} (${d.vendorName})</div>
${statusPill}
</div>
<div style="font-size: 11px; color: var(--brand-teal); margin-bottom: 8px;"><strong>To:</strong> ${d.recipientEmail}${d.ccEmail ? ` &nbsp;•&nbsp; <strong>CC:</strong> ${d.ccEmail}` : ''}</div>
<pre style="font-size: 12px; color: var(--text-main); white-space: pre-wrap; font-family: monospace; max-height: 220px; overflow-y: auto; margin-bottom: 10px; background: var(--card-bg); padding: 10px 12px; border-radius: 8px; border: 1px solid var(--card-border);">${d.bodyText}</pre>
<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
<a href="${isMobile ? d.mailtoUrl : d.gmailUrl}" ${isMobile ? '' : 'target="_blank" rel="noopener noreferrer"'} onclick="markSessionVendorAsOrdered(${realSessionIdx}, '${d.distKey}')" style="display: block; flex: 1; min-width: 160px; background: #FFFFFF; color: #0F172A; border: 1.5px solid #CBD5E1; text-decoration: none; padding: 9px 12px; border-radius: 8px; font-size: 12px; font-weight: 800; text-align: center; box-shadow: 0 2px 6px rgba(0,0,0,0.2);">
${isMobile ? `✉ Email ${getVendorShortLabel(d.distKey)}` : `✉ Open Gmail (${getVendorShortLabel(d.distKey)})`}
</a>
<button type="button" onclick="copyVendorDraftText(${dIdx}, this)" style="background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-main); padding:9px 13px; border-radius:8px; font-size:12px; font-weight:800; cursor:pointer; white-space:nowrap;">
📋 Copy Order
</button>
${!isVendorSent ? `
<button type="button" onclick="markSessionVendorAsOrdered(${realSessionIdx}, '${d.distKey}')" style="background:rgba(56,189,248,0.16); border:1px solid #38BDF8; color:#38BDF8; padding:9px 12px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer; white-space:nowrap;">
✓ Mark Sent
</button>
` : ''}
</div>
</div>
`;
}).join('');
editorEl.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; flex-shrink:0;">
<span style="font-size:12px; color:var(--text-muted);">Email each vendor directly or copy the order text to send via WhatsApp / SMS.</span>
<button type="button" onclick="copyAllVendorDraftsText(this)" style="background:var(--bg-layer-2); border:1px solid var(--brand-teal); color:var(--brand-teal); padding:6px 12px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">
📋 Copy Full Order
</button>
</div>
<div style="flex:1; min-height:0; overflow-y:auto; -webkit-overflow-scrolling:touch; padding-right:4px;">
${cardsHtml}
</div>
`;
}
showModal({
title: 'Owner Vendor Orders & Email Drafts',
text: '',
type: 'custom-editor',
wide: true,
fullscreen: true,
showCancel: false,
confirmLabel: currentLang === 'es' ? 'Cerrar' : 'Close'
});
});
}
function parseTimeToMins(timeStr) {
if (!timeStr) return 0;
let parts = timeStr.trim().toUpperCase();
let isPM = parts.includes('PM');
let isAM = parts.includes('AM');
let cleanTime = parts.replace('AM', '').replace('PM', '').trim();
let [hours, mins] = cleanTime.split(':').map(Number);
if (isNaN(hours)) return 0;
if (isNaN(mins)) mins = 0;
if (isPM && hours < 12) hours += 12;
if (isAM && hours === 12) hours = 0;
return hours * 60 + mins;
}
function format24hTo12h(time24) {
if (!time24) return '12:00 PM';
let [h, m] = time24.split(':').map(Number);
const ampm = h >= 12 ? 'PM' : 'AM';
h = h % 12 || 12;
return `${h}:${String(m || 0).padStart(2, '0')} ${ampm}`;
}
function timesOverlap(timeStr1, timeStr2) {
if (!timeStr1 || !timeStr2) return false;
let parts1 = timeStr1.split('-');
let parts2 = timeStr2.split('-');
if (parts1.length < 2 || parts2.length < 2) return false;
let start1 = parseTimeToMins(parts1[0]);
let end1 = parseTimeToMins(parts1[1]);
let start2 = parseTimeToMins(parts2[0]);
let end2 = parseTimeToMins(parts2[1]);
if (end1 <= start1) end1 += 24 * 60;
if (end2 <= start2) end2 += 24 * 60;
return Math.max(start1, start2) < Math.min(end1, end2);
}
function renderScheduleColorLegend() {
const legendEl = document.getElementById('schedule-color-legend');
if (!legendEl) return;
legendEl.innerHTML = employees.map(emp => {
const col = getEmployeeColor(emp);
return `
<label style="display:inline-flex; align-items:center; gap:6px; background:var(--card-bg); border:1px solid ${col}; padding:4px 10px; border-radius:999px; font-size:11px; font-weight:700; cursor:pointer;">
<span style="width:9px; height:9px; border-radius:50%; background:${col};"></span>
<span>${emp}</span>
<input type="color" value="${col}" style="opacity:0; width:1px; height:1px; position:absolute;" onchange="employeeColors['${emp.replace(/'/g, "\\'")}'] = this.value; setLoggedInUser(currentLoggedInUser); renderScheduleDisplay();">
</label>
`;
}).join('');
}
function renderScheduleDisplay() {
renderScheduleColorLegend();
const container = document.getElementById('schedule-display-container');
if (!container) return;
let html = '';
currentSchedule.forEach(shift => {
const amRange = shift.am_time || '11:30 AM - 4:30 PM';
const pmRange = shift.pm_time || '4:30 PM - 8:30 PM';
const amParts = amRange.split('-');
const pmParts = pmRange.split('-');
let shiftsList = [
{ name: shift.am_cashier, timeStr: amRange, startMin: parseTimeToMins(amParts[0] || '11:30 AM'), endMin: parseTimeToMins(amParts[1] || '4:30 PM') },
{ name: shift.pm_cashier, timeStr: pmRange, startMin: parseTimeToMins(pmParts[0] || '4:30 PM'), endMin: parseTimeToMins(pmParts[1] || '8:30 PM') }
];
if (shift.extra_shifts) {
shift.extra_shifts.forEach(es => {
let parts = es.time.split('-');
let sMin = parts.length > 0 ? parseTimeToMins(parts[0]) : 720;
let eMin = parts.length > 1 ? parseTimeToMins(parts[1]) : 960;
shiftsList.push({ name: es.name, timeStr: es.time, startMin: sMin, endMin: eMin });
});
}
shiftsList.sort((a, b) => a.startMin - b.startMin);
let lanesEndMins = [];
shiftsList.forEach(s => {
let assignedLane = -1;
for (let l = 0; l < lanesEndMins.length; l++) {
if (s.startMin >= lanesEndMins[l]) {
assignedLane = l;
lanesEndMins[l] = s.endMin;
break;
}
}
if (assignedLane === -1) {
assignedLane = lanesEndMins.length;
lanesEndMins.push(s.endMin);
}
s.lane = assignedLane;
});
const timelineStart = 660; // 11:00 AM
const timelineEnd = 1260;  // 9:00 PM
const totalSpan = timelineEnd - timelineStart;
let blocksHtml = '';
shiftsList.forEach((s) => {
let leftPct = Math.max(0, Math.min(100, ((s.startMin - timelineStart) / totalSpan) * 100));
let rightPct = Math.max(0, Math.min(100, ((s.endMin - timelineStart) / totalSpan) * 100));
let widthPct = Math.max(12, rightPct - leftPct);
let topOffset = (s.lane * 38) + 8;
const empColor = getEmployeeColor(s.name);
blocksHtml += `
<div style="position: absolute; left: ${leftPct}%; width: ${widthPct}%; top: ${topOffset}px; background: ${hexToRgba(empColor, 0.22)}; border: 1.5px solid ${empColor}; border-radius: 8px; padding: 4px 8px; font-size: 11px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;">
<strong style="color: var(--text-main);">${s.name}</strong>
<span style="color: var(--text-muted); display: block; font-size: 9px;">${s.timeStr}</span>
</div>`;
});
let laneCount = Math.max(1, lanesEndMins.length);
let containerHeight = (laneCount * 38) + 14;
html += `
<div class="history-card" style="padding: 16px; margin-bottom: 14px;">
<div style="font-size: 15px; font-weight: bold; color: var(--brand-red); margin-bottom: 8px;">${shift.day}</div>
<div style="display: flex; justify-content: space-between; font-size: 9px; color: var(--text-muted); border-bottom: 1px solid var(--card-border); padding-bottom: 4px; margin-bottom: 8px;">
<span>11:00 AM</span>
<span>1:00 PM</span>
<span>3:00 PM</span>
<span>5:00 PM</span>
<span>7:00 PM</span>
<span>9:00 PM</span>
</div>
<div style="position: relative; height: ${containerHeight}px; background: var(--bg-dark); border-radius: 8px; border: 1px solid var(--card-border); overflow: hidden;">
${blocksHtml}
</div>
</div>`;
});
container.innerHTML = html;
}
function applyShiftPreset(start24, end24) {
const sEl = document.getElementById('modal-time-start');
const eEl = document.getElementById('modal-time-end');
if (sEl) sEl.value = start24;
if (eEl) eEl.value = end24;
}
function promptEditSchedule() {
requireManagerPIN(() => {
editingSchedule = JSON.parse(JSON.stringify(currentSchedule));
renderScheduleEdit();
document.getElementById('schedule-display-container').style.display = 'none';
document.getElementById('schedule-edit-container').style.display = 'block';
});
}
function getEmployeeOptions(selectedName, dayShiftAssignments, currentShiftTime) {
let options = '';
employees.forEach(emp => {
let isOverlapping = false;
if (emp !== 'Open Shift' && dayShiftAssignments) {
dayShiftAssignments.forEach(assignment => {
if (assignment.name === emp && assignment.time !== currentShiftTime) {
if (timesOverlap(assignment.time, currentShiftTime)) isOverlapping = true;
}
});
}
const disabledAttr = isOverlapping ? 'disabled style="color: #666;"' : '';
const labelSuffix = isOverlapping ? ' (Overlapping Shift)' : '';
const selected = (emp === selectedName) ? 'selected' : '';
options += `<option value="${emp}" ${selected} ${disabledAttr}>${emp}${labelSuffix}</option>`;
});
return options;
}
function saveCurrentEditState() {
editingSchedule.forEach((shift, idx) => {
const amEl = document.getElementById(`edit-am-c-${idx}`);
const pmEl = document.getElementById(`edit-pm-c-${idx}`);
if (amEl) shift.am_cashier = amEl.value;
if (pmEl) shift.pm_cashier = pmEl.value;
if (shift.extra_shifts) {
shift.extra_shifts.forEach((es, eIdx) => {
const extraEl = document.getElementById(`edit-extra-${idx}-${eIdx}`);
if (extraEl) es.name = extraEl.value;
});
}
});
}
window.promptAddExtraShift = function(dayIdx) {
const staffSelect = document.getElementById('modal-shift-staff');
if (staffSelect) {
staffSelect.innerHTML = employees.map(e => `<option value="${e}">${e}</option>`).join('');
}
showModal({
title: 'Add Support Shift',
text: 'Select a preset shift or custom time range:',
type: 'time-range',
onConfirm: () => {
const startTime = document.getElementById('modal-time-start').value;
const endTime = document.getElementById('modal-time-end').value;
const chosenStaff = document.getElementById('modal-shift-staff').value || 'Open Shift';
if (startTime && endTime) {
let timeStr = `${format24hTo12h(startTime)} - ${format24hTo12h(endTime)}`;
if (!editingSchedule[dayIdx].extra_shifts) editingSchedule[dayIdx].extra_shifts = [];
editingSchedule[dayIdx].extra_shifts.push({ name: chosenStaff, time: timeStr });
saveCurrentEditState();
renderScheduleEdit();
}
}
});
};
window.removeExtraShift = function(dayIdx, extraIdx) {
editingSchedule[dayIdx].extra_shifts.splice(extraIdx, 1);
saveCurrentEditState();
renderScheduleEdit();
};
function formatMinsTo12h(totalMins) {
const clamped = Math.max(360, Math.min(1410, totalMins));
let h = Math.floor(clamped / 60);
const m = clamped % 60;
const ampm = h >= 12 ? 'PM' : 'AM';
h = h % 12 || 12;
return `${h}:${String(m).padStart(2, '0')} ${ampm}`;
}
window.nudgePresetShiftTime = function(dayIdx, slot /* 'am' | 'pm' */, endPoint /* 'start' | 'end' */, deltaMins) {
saveCurrentEditState();
const shift = editingSchedule[dayIdx];
if (!shift) return;
const fieldKey = slot === 'am' ? 'am_time' : 'pm_time';
const defaultRange = slot === 'am' ? '11:30 AM - 4:30 PM' : '4:30 PM - 8:30 PM';
const currentRange = shift[fieldKey] || defaultRange;
const parts = currentRange.split('-');
let sMin = parseTimeToMins(parts[0] || (slot === 'am' ? '11:30 AM' : '4:30 PM'));
let eMin = parseTimeToMins(parts[1] || (slot === 'am' ? '4:30 PM' : '8:30 PM'));
if (endPoint === 'start') {
sMin = Math.max(480, Math.min(eMin - 30, sMin + deltaMins));
} else {
eMin = Math.max(sMin + 30, Math.min(1380, eMin + deltaMins));
}
shift[fieldKey] = `${formatMinsTo12h(sMin)} - ${formatMinsTo12h(eMin)}`;
renderScheduleEdit();
};
function renderScheduleEdit() {
const container = document.getElementById('schedule-edit-grid');
if (!container) return;
let html = '';
const stepBtnStyle = 'background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-main); border-radius:6px; padding:2px 7px; font-size:12px; font-weight:800; cursor:pointer; line-height:1.2;';
editingSchedule.forEach((shift, idx) => {
const amRange = shift.am_time || '11:30 AM - 4:30 PM';
const pmRange = shift.pm_time || '4:30 PM - 8:30 PM';
const amParts = amRange.split('-').map(s => s.trim());
const pmParts = pmRange.split('-').map(s => s.trim());
let dayAssignments = [
{ name: shift.am_cashier, time: amRange },
{ name: shift.pm_cashier, time: pmRange }
];
if (shift.extra_shifts) {
shift.extra_shifts.forEach(es => dayAssignments.push({ name: es.name, time: es.time }));
}
let extraHtml = '';
if (shift.extra_shifts && shift.extra_shifts.length > 0) {
shift.extra_shifts.forEach((es, eIdx) => {
extraHtml += `
<div style="background: var(--bg-dark); padding: 10px; border-radius: 8px; margin-top: 8px; border: 1px solid var(--card-border); display: flex; gap: 8px; align-items: center;">
<div style="flex: 1;">
<span style="color: var(--amber-zone); font-size: 11px; font-weight: bold; display: block; margin-bottom: 2px;">Support (${es.time})</span>
<select id="edit-extra-${idx}-${eIdx}" class="notes-box" style="width: 100%; min-height: 32px; padding: 4px 8px; margin-bottom: 0; font-size: 13px;" onchange="saveCurrentEditState(); renderScheduleEdit();">
${getEmployeeOptions(es.name, dayAssignments, es.time)}
</select>
</div>
<button onclick="removeExtraShift(${idx}, ${eIdx})" style="color:var(--brand-red); background:rgba(255, 90, 95, 0.15); border:none; padding:8px; border-radius:8px; font-size:16px; cursor:pointer; margin-top: 14px;">✕</button>
</div>
`;
});
}
html += `
<div class="history-card" style="padding: 16px; margin-bottom: 14px;">
<div style="font-weight: bold; color: var(--brand-red); margin-bottom: 12px; font-size: 16px;">${shift.day}</div>
<div style="display: flex; flex-direction: column; gap: 12px;">
<div>
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
<span style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Morning</span>
<div style="display:inline-flex; align-items:center; gap:4px; flex-wrap:wrap; font-size:11.5px;">
<button type="button" style="${stepBtnStyle}" title="-30 min" onclick="nudgePresetShiftTime(${idx}, 'am', 'start', -30)">−</button>
<span style="font-weight:800; color:var(--brand-teal); min-width:58px; text-align:center;">${amParts[0]}</span>
<button type="button" style="${stepBtnStyle}" title="+30 min" onclick="nudgePresetShiftTime(${idx}, 'am', 'start', 30)">+</button>
<span style="color:var(--text-muted); font-size:10px; padding:0 2px;">to</span>
<button type="button" style="${stepBtnStyle}" title="-30 min" onclick="nudgePresetShiftTime(${idx}, 'am', 'end', -30)">−</button>
<span style="font-weight:800; color:var(--brand-teal); min-width:58px; text-align:center;">${amParts[1]}</span>
<button type="button" style="${stepBtnStyle}" title="+30 min" onclick="nudgePresetShiftTime(${idx}, 'am', 'end', 30)">+</button>
</div>
</div>
<select id="edit-am-c-${idx}" class="notes-box" style="width: 100%; min-height: 32px; padding: 4px 8px; margin-bottom: 0; font-size: 13px;" onchange="saveCurrentEditState(); renderScheduleEdit();">
${getEmployeeOptions(shift.am_cashier, dayAssignments, amRange)}
</select>
</div>
<div>
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
<span style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Evening</span>
<div style="display:inline-flex; align-items:center; gap:4px; flex-wrap:wrap; font-size:11.5px;">
<button type="button" style="${stepBtnStyle}" title="-30 min" onclick="nudgePresetShiftTime(${idx}, 'pm', 'start', -30)">−</button>
<span style="font-weight:800; color:var(--brand-teal); min-width:58px; text-align:center;">${pmParts[0]}</span>
<button type="button" style="${stepBtnStyle}" title="+30 min" onclick="nudgePresetShiftTime(${idx}, 'pm', 'start', 30)">+</button>
<span style="color:var(--text-muted); font-size:10px; padding:0 2px;">to</span>
<button type="button" style="${stepBtnStyle}" title="-30 min" onclick="nudgePresetShiftTime(${idx}, 'pm', 'end', -30)">−</button>
<span style="font-weight:800; color:var(--brand-teal); min-width:58px; text-align:center;">${pmParts[1]}</span>
<button type="button" style="${stepBtnStyle}" title="+30 min" onclick="nudgePresetShiftTime(${idx}, 'pm', 'end', 30)">+</button>
</div>
</div>
<select id="edit-pm-c-${idx}" class="notes-box" style="width: 100%; min-height: 32px; padding: 4px 8px; margin-bottom: 0; font-size: 13px;" onchange="saveCurrentEditState(); renderScheduleEdit();">
${getEmployeeOptions(shift.pm_cashier, dayAssignments, pmRange)}
</select>
</div>
${extraHtml}
<button onclick="promptAddExtraShift(${idx})" style="background:rgba(255, 90, 95, 0.15); color:var(--brand-red); border:1px dashed var(--brand-red); padding: 8px; border-radius: 8px; font-size: 13px; font-weight: bold; margin-top: 4px; cursor: pointer; width: 100%;">+ Add Support Shift</button>
</div>
</div>`;
});
container.innerHTML = html;
}
function cancelEditSchedule() {
document.getElementById('schedule-display-container').style.display = 'block';
document.getElementById('schedule-edit-container').style.display = 'none';
}
function saveSchedule() {
saveCurrentEditState();
currentSchedule = JSON.parse(JSON.stringify(editingSchedule));
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('schedule', 'schedule_saved', 'Updated 7-day staff schedule', { schedule: currentSchedule });
}
scheduleUpdatedAt = Date.now();
saveSombrerosState(true);
cancelEditSchedule();
renderScheduleDisplay();
}
function renderSettingsView() {
const pContainer = document.getElementById('settings-proteins-container');
if (pContainer) {
pContainer.innerHTML = proteins.map((p, idx) => `
<div class="item-row">
<div class="item-info">
<span class="item-name">${tItem(p.name)}</span>
<span class="item-unit">Auto-Order: ${p.defaultOrder.qty} ${p.defaultOrder.unit} ${p.defaultOrder.item}</span>
</div>
<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
<span style="font-size:11px; color:var(--amber-zone); font-weight:700;">Amber (${p.unitLabel || 'L'}):</span>
<input type="number" min="0" class="settings-input" style="width:58px;" value="${p.thresholdAmber}" onchange="proteins[${idx}].thresholdAmber = Number(this.value) || 0; saveSombrerosState(); renderHomeDashboard();">
<span style="font-size:11px; color:var(--red-zone); font-weight:700;">Red:</span>
<input type="number" min="0" class="settings-input" style="width:54px;" value="${p.thresholdRed}" onchange="proteins[${idx}].thresholdRed = Number(this.value) || 0; saveSombrerosState(); renderHomeDashboard();">
</div>
</div>
        `).join('');
}
const dContainer = document.getElementById('settings-distributors-container');
if (dContainer) {
dContainer.innerHTML = ['butcher', 'produce', 'packaging'].map(key => {
const d = distributorConfig[key] || {};
return `
<div class="history-card" style="padding:14px; margin-bottom:12px; border-left: 4px solid var(--brand-teal);">
<div style="font-size:13px; font-weight:800; color:var(--brand-teal); margin-bottom:8px;">${d.label || key}</div>
<div style="display:flex; flex-direction:column; gap:8px;">
<div>
<label style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:3px;">Supplier / Vendor Display Name</label>
<input type="text" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:12.5px;" value="${d.vendorName || ''}" placeholder="Vendor Name" onchange="updateDistributorField('${key}', 'vendorName', this.value)">
</div>
<div>
<label style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:3px;">To: Email Address(es) (comma-separated for multiple)</label>
<input type="text" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:12.5px;" value="${d.email || ''}" placeholder="e.g. vendor@example.com, cc@example.com" onchange="updateDistributorField('${key}', 'email', this.value)">
</div>
<div>
<label style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:3px;">CC: Email Address(es) (optional, comma-separated)</label>
<input type="text" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:12.5px;" value="${d.cc || ''}" placeholder="e.g. cc@example.com, manager@example.com" onchange="updateDistributorField('${key}', 'cc', this.value)">
</div>
</div>
</div>
`;
}).join('');
}
if (typeof renderExpirationDiscountRulesInSettings === 'function') renderExpirationDiscountRulesInSettings();
if (typeof renderAdminNotifySettingsUI === 'function') renderAdminNotifySettingsUI();
renderInlineRosterSettings();
if (typeof renderStoreStockCountSettingsUI === 'function') renderStoreStockCountSettingsUI();
if (typeof renderBusinessBaselineTabSection === 'function') renderBusinessBaselineTabSection();
}
