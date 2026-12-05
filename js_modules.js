const DEFAULT_EXPIRATION_PROFILES = {
fresh: [
{ maxDays: 7, pct: 20 },
{ maxDays: 4, pct: 35 },
{ maxDays: 2, pct: 50 }
],
standard: [
{ maxDays: 21, pct: 15 },
{ maxDays: 14, pct: 25 },
{ maxDays: 7,  pct: 35 },
{ maxDays: 3,  pct: 50 }
],
pantry: [
{ maxDays: 30, pct: 15 },
{ maxDays: 14, pct: 30 },
{ maxDays: 7,  pct: 50 }
]
};
const EXPIRATION_PCT_STEPS = [0, 15, 20, 25, 30, 35, 40, 50];
var expirationDiscountProfiles = JSON.parse(JSON.stringify(DEFAULT_EXPIRATION_PROFILES));
var expirationDiscountRules = expirationDiscountProfiles.standard; // Legacy alias
var settingsActiveExpProfile = 'standard';
const DEFAULT_EXPIRATION_SEED_ITEMS = [];
let expirationItems = JSON.parse(JSON.stringify(DEFAULT_EXPIRATION_SEED_ITEMS));
let expirationInspections = [
{ id: 'insp_seed_1', date: '2026-11-22', area: 'Area 1', staff: 'Elena', foundCount: 9, notes: 'Weekly floor check (Nov 16–22)' }
];
let expirationActiveTab = 'watchlist';
let expirationFilter = 'action';
let expirationShowAllPhotos = false;
let expirationExpandedPhotos = {};
let expirationEditingQtyId = null;
let expirationPhotoLookupState = {};
let lastPrintedLabelIds = [];
let barcodePhotoCache = {};
const EXP_SVG = {
photo: '<svg class="exp-svg" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
tag: '<svg class="exp-svg" viewBox="0 0 24 24"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>',
refresh: '<svg class="exp-svg" viewBox="0 0 24 24"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>',
check: '<svg class="exp-svg" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>',
x: '<svg class="exp-svg" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',
search: '<svg class="exp-svg" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
zoom: '<svg class="exp-svg" style="width:12px; height:12px;" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>',
camera: '<svg class="exp-svg" viewBox="0 0 24 24"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>'
};
try {
const cached = safeStorageGet(SOMBREROS_BARCODE_PHOTO_CACHE_KEY, null);
if (cached) barcodePhotoCache = JSON.parse(cached) || {};
} catch (e) {}
function saveBarcodePhotoCache() {
try { safeStorageSet(SOMBREROS_BARCODE_PHOTO_CACHE_KEY, JSON.stringify(barcodePhotoCache)); } catch (e) {}
}
function classifyProductShelfProfile(productName) {
const s = String(productName || '').toLowerCase();
const freshKw = ['queso', 'cheese', 'crema', 'tortilla', 'tostilla', 'carne', 'pastor', 'dairy', 'produce', 'veggie', 'yogurt', 'chorizo', 'tamal'];
const pantryKw = ['arroz', 'rice', 'maseca', 'condensed', 'caramel', 'empanizador', 'salsa', 'lata', 'canned', 'frijol', 'bean', 'mole', 'harina', 'aceite', 'oil', 'd gari'];
if (freshKw.some(k => s.includes(k))) return 'fresh';
if (pantryKw.some(k => s.includes(k))) return 'pantry';
return 'standard';
}
function normalizeExpirationDiscountRules(rulesArr, fallbackKey = 'standard') {
if (!Array.isArray(rulesArr) || rulesArr.length === 0) {
return JSON.parse(JSON.stringify(DEFAULT_EXPIRATION_PROFILES[fallbackKey] || DEFAULT_EXPIRATION_PROFILES.standard));
}
return rulesArr
.map(r => ({
maxDays: Math.max(0, Math.min(365, Math.round(Number(r.maxDays) || 0))),
pct: Math.max(0, Math.min(90, Math.round(Number(r.pct) || 0)))
}))
.sort((a, b) => b.maxDays - a.maxDays);
}
function normalizeExpirationProfiles(profObj) {
const base = Object.assign({}, DEFAULT_EXPIRATION_PROFILES, profObj || {});
return {
fresh: normalizeExpirationDiscountRules(base.fresh, 'fresh'),
standard: normalizeExpirationDiscountRules(base.standard, 'standard'),
pantry: normalizeExpirationDiscountRules(base.pantry, 'pantry')
};
}
function getItemShelfProfile(it) {
const p = it && it.shelfProfile;
if (p === 'fresh' || p === 'standard' || p === 'pantry') return p;
return classifyProductShelfProfile(it ? it.product : '');
}
function getAutoRecommendedDiscountPct(daysLeft, profileKey = 'standard') {
if (daysLeft < 0) return 0;
const rules = normalizeExpirationDiscountRules((expirationDiscountProfiles && expirationDiscountProfiles[profileKey]) || DEFAULT_EXPIRATION_PROFILES.standard, profileKey);
const asc = rules.slice().sort((a, b) => a.maxDays - b.maxDays);
for (let i = 0; i < asc.length; i++) {
if (daysLeft <= asc[i].maxDays) return asc[i].pct;
}
return 0;
}
function getEffectiveExpirationDiscount(it) {
const d = getDaysUntilExpiry(it.expiryDate);
if (d < 0) return { pct: 0, isAuto: false };
if (it.discountOverride !== null && it.discountOverride !== undefined) {
return { pct: Number(it.discountOverride) || 0, isAuto: false };
}
const prof = getItemShelfProfile(it);
const autoPct = getAutoRecommendedDiscountPct(d, prof);
if (autoPct > 0) return { pct: autoPct, isAuto: true };
return { pct: 0, isAuto: false };
}
function getExpirationStickerStatus(it) {
const d = getDaysUntilExpiry(it.expiryDate);
if ((it.status || 'active') !== 'active' || d < 0) return 'none';
const effPct = getEffectiveExpirationDiscount(it).pct;
if (effPct <= 0) return 'none';
const taggedPct = Number(it.taggedPct || 0);
if (it.tagged && taggedPct === effPct) return 'done';
if (it.tagged && taggedPct > 0 && taggedPct !== effPct) return 're_sticker';
return 'needs_sticker';
}
function getExpirationMaxAlertDays() {
const allMax = ['fresh', 'standard', 'pantry'].map(k => {
const arr = (expirationDiscountProfiles && expirationDiscountProfiles[k]) || [];
return arr.length > 0 ? arr[0].maxDays : 21;
});
return Math.max(...allMax, 21);
}
function mergeExpirationRecordsSafely(existingArr, incomingArr) {
const map = new Map();
(Array.isArray(existingArr) ? existingArr : []).forEach(it => {
if (it && it.id) map.set(it.id, it);
});
(Array.isArray(incomingArr) ? incomingArr : []).forEach(it => {
if (!it || !it.id) return;
const prev = map.get(it.id);
if (!prev || Number(it.updatedAt || it.createdAt || 0) >= Number(prev.updatedAt || prev.createdAt || 0)) {
map.set(it.id, Object.assign({}, prev || {}, it));
}
});
return Array.from(map.values()).sort((a, b) => String(a.expiryDate || '').localeCompare(String(b.expiryDate || '')));
}
function saveExpirationProtectedVault() {
try {
expirationDiscountProfiles = normalizeExpirationProfiles(expirationDiscountProfiles);
expirationDiscountRules = expirationDiscountProfiles.standard;
safeStorageSet(SOMBREROS_EXPIRATION_VAULT_KEY, JSON.stringify({
version: 4,
updatedAt: Date.now(),
expirationDiscountProfiles,
expirationDiscountRules,
expirationItems: expirationItems || [],
expirationInspections: expirationInspections || []
}));
} catch (e) {}
}
function loadExpirationProtectedVault() {
try {
const raw = safeStorageGet(SOMBREROS_EXPIRATION_VAULT_KEY, null);
if (!raw) return;
const v = JSON.parse(raw);
if (v && v.expirationDiscountProfiles) {
expirationDiscountProfiles = normalizeExpirationProfiles(v.expirationDiscountProfiles);
expirationDiscountRules = expirationDiscountProfiles.standard;
} else if (v && Array.isArray(v.expirationDiscountRules) && v.expirationDiscountRules.length > 0) {
expirationDiscountProfiles.standard = normalizeExpirationDiscountRules(v.expirationDiscountRules, 'standard');
expirationDiscountRules = expirationDiscountProfiles.standard;
}
if (v && Array.isArray(v.expirationItems) && v.expirationItems.length > 0) {
expirationItems = v.expirationItems;
}
if (v && Array.isArray(v.expirationInspections) && v.expirationInspections.length > 0) {
expirationInspections = v.expirationInspections;
}
} catch (e) {}
}
function getDaysUntilExpiry(expiryDateStr) {
if (!expiryDateStr) return 999;
const todayParts = getLocalDateKey().split('-').map(Number);
const expParts = String(expiryDateStr).slice(0, 10).split('-').map(Number);
if (expParts.length !== 3 || expParts.some(isNaN)) return 999;
const tMs = Date.UTC(todayParts[0], todayParts[1] - 1, todayParts[2]);
const eMs = Date.UTC(expParts[0], expParts[1] - 1, expParts[2]);
return Math.round((eMs - tMs) / 86400000);
}
function formatShortExpiryDate(isoDate) {
const parts = String(isoDate || '').slice(0, 10).split('-').map(Number);
if (parts.length !== 3 || parts.some(isNaN)) return String(isoDate || '');
const monthsEn = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const monthsEs = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
const mNames = currentLang === 'es' ? monthsEs : monthsEn;
const curYear = new Date().getFullYear();
const base = `${mNames[parts[1] - 1]} ${parts[2]}`;
return parts[0] !== curYear ? `${base}, ${parts[0]}` : base;
}
function setSettingsActiveExpProfile(profKey) {
settingsActiveExpProfile = profKey || 'standard';
renderExpirationDiscountRulesInSettings();
}
function renderExpirationDiscountRulesInSettings() {
const tabsEl = document.getElementById('settings-exp-profile-tabs');
const box = document.getElementById('settings-exp-rules-list');
if (!box) return;
expirationDiscountProfiles = normalizeExpirationProfiles(expirationDiscountProfiles);
const profKey = settingsActiveExpProfile || 'standard';
const rules = expirationDiscountProfiles[profKey] || expirationDiscountProfiles.standard;
if (tabsEl) {
tabsEl.innerHTML = ['fresh', 'standard', 'pantry'].map(k => {
const m = EXPIRATION_PROFILE_META[k];
const isAct = k === profKey;
return `<button type="button" onclick="setSettingsActiveExpProfile('${k}')" class="co-subtle-toggle-btn ${isAct ? 'active-chip' : ''}" style="padding:6px 11px; font-size:11.5px;">${m.labelEn}</button>`;
}).join('');
}
const meta = EXPIRATION_PROFILE_META[profKey] || EXPIRATION_PROFILE_META.standard;
const descHtml = `<div style="font-size:11px; color:var(--text-muted); margin-bottom:4px;">${meta.descEn}</div>`;
const rowsHtml = rules.map((r, idx) => `
<div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 11px;">
<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:12px; color:var(--text-secondary);">
<span style="font-weight:800; color:var(--brand-teal); min-width:46px;">Tier ${idx + 1}</span>
<span>≤</span>
<input type="number" min="0" max="365" value="${r.maxDays}" onchange="updateExpirationRuleField(${idx}, 'maxDays', this.value)" class="settings-input" style="width:60px; padding:5px 6px; font-size:13px;">
<span>days left →</span>
<input type="number" min="0" max="90" value="${r.pct}" onchange="updateExpirationRuleField(${idx}, 'pct', this.value)" class="settings-input" style="width:60px; padding:5px 6px; font-size:13px; color:var(--amber-zone);">
<strong style="color:var(--text-main);">% OFF</strong>
</div>
${rules.length > 1 ? `<button type="button" onclick="removeExpirationDiscountRuleRow(${idx})" style="background:rgba(239,68,68,0.14); border:1px solid rgba(239,68,68,0.4); color:var(--red-zone); width:28px; height:28px; border-radius:7px; font-weight:800; cursor:pointer;" title="Remove tier">✕</button>` : ''}
</div>
      `).join('');
box.innerHTML = descHtml + rowsHtml;
}
function updateExpirationRuleField(idx, field, val) {
const k = settingsActiveExpProfile || 'standard';
if (!expirationDiscountProfiles[k] || !expirationDiscountProfiles[k][idx]) return;
expirationDiscountProfiles[k][idx][field] = Math.max(0, Math.round(Number(val) || 0));
expirationDiscountProfiles = normalizeExpirationProfiles(expirationDiscountProfiles);
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationDiscountRulesInSettings();
if (document.getElementById('view-expiration')?.classList.contains('active')) renderExpirationView();
}
function addExpirationDiscountRuleRow() {
const k = settingsActiveExpProfile || 'standard';
const rules = normalizeExpirationDiscountRules(expirationDiscountProfiles[k], k);
const lastDays = rules.length > 0 ? rules[rules.length - 1].maxDays : 3;
const newDays = lastDays > 2 ? Math.max(1, lastDays - 2) : (rules[0] ? rules[0].maxDays + 7 : 28);
rules.push({ maxDays: newDays, pct: 20 });
expirationDiscountProfiles[k] = normalizeExpirationDiscountRules(rules, k);
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationDiscountRulesInSettings();
}
function removeExpirationDiscountRuleRow(idx) {
const k = settingsActiveExpProfile || 'standard';
if (!expirationDiscountProfiles[k] || expirationDiscountProfiles[k].length <= 1) return;
expirationDiscountProfiles[k].splice(idx, 1);
expirationDiscountProfiles[k] = normalizeExpirationDiscountRules(expirationDiscountProfiles[k], k);
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationDiscountRulesInSettings();
}
function resetExpirationDiscountRulesDefaults() {
expirationDiscountProfiles = JSON.parse(JSON.stringify(DEFAULT_EXPIRATION_PROFILES));
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationDiscountRulesInSettings();
showTopToast({ title: 'Profiles Reset', message: 'Restored default Fresh, Snacks & Pantry auto-discount schedules.', variant: 'procedure', durationMs: 2800 });
}
function setProductShelfProfileByName(productNameKey, profileKey) {
(expirationItems || []).forEach(it => {
if (String(it.product || '').trim().toLowerCase() === productNameKey) {
it.shelfProfile = profileKey;
it.updatedAt = Date.now();
}
});
saveExpirationProtectedVault();
saveSombrerosState();
renderBulkShelfProfileListInModal();
if (document.getElementById('view-expiration')?.classList.contains('active')) renderExpirationView();
}
function renderBulkShelfProfileListInModal() {
const box = document.getElementById('exp-bulk-profile-rows');
if (!box) return;
const byName = new Map();
(expirationItems || []).forEach(it => {
const key = String(it.product || '').trim().toLowerCase();
if (!key || byName.has(key)) return;
byName.set(key, { name: it.product, profile: getItemShelfProfile(it) });
});
const rows = Array.from(byName.entries()).sort((a, b) => a[1].name.localeCompare(b[1].name));
box.innerHTML = rows.map(([key, info]) => {
const escKey = key.replace(/'/g, "\\'");
return `
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:7px 9px; border-bottom:1px solid var(--separator-color); font-size:12px;">
<span style="font-weight:700; color:var(--text-main); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeCashOutHtml(info.name)}</span>
<div style="display:flex; gap:4px; flex-shrink:0;">
${['fresh', 'standard', 'pantry'].map(pk => {
const lbl = pk === 'fresh' ? 'Fresh' : (pk === 'pantry' ? 'Pantry' : 'Snacks');
const act = info.profile === pk;
return `<button type="button" onclick="setProductShelfProfileByName('${escKey}', '${pk}')" style="padding:3px 8px; border-radius:6px; font-size:10.5px; font-weight:800; cursor:pointer; border:1px solid ${act ? 'var(--brand-teal)' : 'var(--card-border)'}; background:${act ? 'rgba(32,227,178,0.16)' : 'var(--bg-layer-2)'}; color:${act ? 'var(--brand-teal)' : 'var(--text-muted)'};">${lbl}</button>`;
}).join('')}
</div>
</div>
`;
}).join('');
}
function openBulkShelfProfileReviewModal() {
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.innerHTML = `
<div style="font-size:11px; color:var(--text-muted); margin-bottom:8px;">
            Tap <strong>Fresh</strong> (fast turn: 7d→20%, 4d→35%, 2d→50%), <strong>Snacks</strong> (21d→15%, 14d→25%, 7d→35%, 3d→50%), or <strong>Pantry</strong> (30d→15%, 14d→30%, 7d→50%) for any product. Changes save instantly.
</div>
<div id="exp-bulk-profile-rows" style="max-height:360px; overflow-y:auto; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;"></div>
`;
}
showModal({
title: 'Inventory Shelf-Life Profile Once-Over',
text: 'Quickly verify which automatic discount speed each product uses.',
type: 'custom-editor',
wide: true,
showCancel: false,
confirmLabel: 'Done ✓'
});
renderBulkShelfProfileListInModal();
}
function jumpToExpirationRulesInSettings() {
switchView('settings');
openSettingsAccordionById('settings-acc-expiry');
setTimeout(() => {
const el = document.getElementById('settings-exp-rules-anchor');
if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}, 80);
}
function stepExpirationDiscount(itemId, dir) {
const it = expirationItems.find(x => x.id === itemId);
if (!it) return;
const isAdmin = isAdminUser(currentLoggedInUser);
const eff = getEffectiveExpirationDiscount(it);
const hasPendingReq = it.requestedDiscountPct !== null && it.requestedDiscountPct !== undefined;
const currentShownPct = (!isAdmin && hasPendingReq) ? Number(it.requestedDiscountPct) : eff.pct;
const steps = Array.from(new Set(EXPIRATION_PCT_STEPS.concat([currentShownPct, eff.pct]))).sort((a, b) => a - b);
const curIdx = steps.indexOf(currentShownPct);
const nextIdx = Math.max(0, Math.min(steps.length - 1, curIdx + dir));
const nextPct = steps[nextIdx];
if (nextPct === currentShownPct) return;
if (isAdmin) {
const autoRec = getAutoRecommendedDiscountPct(getDaysUntilExpiry(it.expiryDate), getItemShelfProfile(it));
it.discountOverride = (nextPct === autoRec) ? null : nextPct;
it.discountPct = nextPct;
it.discountApprovedBy = nextPct > 0 ? (currentLoggedInUser || 'Admin') : '';
it.requestedDiscountPct = null;
it.requestedBy = '';
if (nextPct === 0) {
it.tagged = false;
it.taggedPct = 0;
}
it.updatedAt = Date.now();
} else {
if (nextPct === eff.pct) {
it.requestedDiscountPct = null;
it.requestedBy = '';
} else {
it.requestedDiscountPct = nextPct;
it.requestedBy = currentLoggedInUser || 'Staff';
if (typeof triggerAdminNotificationAlert === 'function') {
triggerAdminNotificationAlert('discount', {
title: `Discount Approval Needed: ${it.product}`,
staff: currentLoggedInUser || 'Staff',
summary: `${it.product} (Exp ${formatShortExpiryDate(it.expiryDate)}) — requested ${nextPct}% OFF (auto was ${eff.pct}%).`
});
}
}
it.updatedAt = Date.now();
}
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationView();
}
function clearExpirationDiscountRequest(itemId) {
const it = expirationItems.find(x => x.id === itemId);
if (!it) return;
it.requestedDiscountPct = null;
it.requestedBy = '';
it.updatedAt = Date.now();
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationView();
}
function approveRequestedExpirationDiscount(itemId) {
const it = expirationItems.find(x => x.id === itemId);
if (!it || it.requestedDiscountPct === null || it.requestedDiscountPct === undefined) return;
const reqPct = Number(it.requestedDiscountPct);
it.discountOverride = reqPct;
it.discountPct = reqPct;
it.discountApprovedBy = currentLoggedInUser || 'Admin';
it.requestedDiscountPct = null;
it.requestedBy = '';
if (reqPct === 0) {
it.tagged = false;
it.taggedPct = 0;
}
it.updatedAt = Date.now();
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationView();
showTopToast({
title: reqPct > 0 ? `Approved ${reqPct}% OFF` : 'Approved 0% (No Discount)',
message: `${it.product} — ${reqPct > 0 ? 'queued in Print Labels for a fresh sticker.' : 'discount removed.'}`,
variant: 'procedure',
durationMs: 2600
});
}
function applyFifoSalesToExpiringBatches(productNameOrBarcode, unitsSold) {
let remainingSales = Math.max(0, Math.floor(Number(unitsSold) || 0));
if (remainingSales <= 0) return 0;
const key = String(productNameOrBarcode || '').trim().toLowerCase();
const matching = (expirationItems || [])
.filter(it => (it.status || 'active') === 'active' && (String(it.barcode || '').trim().toLowerCase() === key || String(it.product || '').trim().toLowerCase() === key))
.sort((a, b) => String(a.expiryDate || '').localeCompare(String(b.expiryDate || '')));
let clearedBatches = 0;
matching.forEach(batch => {
if (remainingSales <= 0) return;
const curQty = Math.max(0, Number(batch.qtyRemaining != null ? batch.qtyRemaining : batch.qtyOriginal) || 0);
const deduct = Math.min(curQty, remainingSales);
batch.qtyRemaining = curQty - deduct;
batch.auphanSoldCounted = Number(batch.auphanSoldCounted || 0) + deduct;
remainingSales -= deduct;
batch.updatedAt = Date.now();
if (batch.qtyRemaining <= 0) {
batch.status = 'sold';
batch.discountPct = 0;
batch.discountOverride = 0;
batch.tagged = false;
batch.taggedPct = 0;
batch.requestedDiscountPct = null;
clearedBatches++;
}
});
if (clearedBatches > 0 || remainingSales < unitsSold) {
saveExpirationProtectedVault();
saveSombrerosState();
}
return clearedBatches;
}
function getExpirationStats() {
const active = (expirationItems || []).filter(it => (it.status || 'active') === 'active');
const maxAlertDays = getExpirationMaxAlertDays();
let expiredCount = 0, expiredUnits = 0;
let urgentCount = 0, urgentUnits = 0;
let needsStickerCount = 0, reStickerCount = 0, requestsCount = 0, totalActiveUnits = 0, activeDiscountedCount = 0;
active.forEach(it => {
const d = getDaysUntilExpiry(it.expiryDate);
const q = Math.max(0, Number(it.qtyRemaining != null ? it.qtyRemaining : it.qtyOriginal) || 0);
const effDisc = getEffectiveExpirationDiscount(it).pct;
const stSticker = getExpirationStickerStatus(it);
totalActiveUnits += q;
if (it.requestedDiscountPct !== null && it.requestedDiscountPct !== undefined && d >= 0) requestsCount++;
if (d < 0) {
expiredCount++;
expiredUnits += q;
} else {
if (effDisc > 0 && q > 0) {
urgentCount++;
urgentUnits += q;
activeDiscountedCount++;
if (stSticker === 'needs_sticker') needsStickerCount++;
else if (stSticker === 're_sticker') { needsStickerCount++; reStickerCount++; }
}
}
});
return {
activeCount: active.length,
totalActiveUnits,
maxAlertDays,
expiredCount,
expiredUnits,
urgentCount,
urgentUnits,
needsStickerCount,
reStickerCount,
requestsCount,
discountedCount: activeDiscountedCount
};
}
function findActiveExpirationDuplicateGroups() {
const groups = {};
(expirationItems || []).forEach(it => {
if ((it.status || 'active') !== 'active') return;
const key = String(it.product || '').trim().toLowerCase().replace(/\s+/g, ' ') + '|' + String(it.expiryDate || '').slice(0, 10);
if (!groups[key]) groups[key] = [];
groups[key].push(it);
});
return Object.values(groups).filter(arr => arr.length > 1);
}
function mergeDuplicateExpirationItems() {
const dupGroups = findActiveExpirationDuplicateGroups();
if (dupGroups.length === 0) return;
let removedCount = 0;
dupGroups.forEach(group => {
group.sort((a, b) => (getEffectiveExpirationDiscount(b).pct - getEffectiveExpirationDiscount(a).pct) || String(b.lastReviewedDate || '').localeCompare(String(a.lastReviewedDate || '')));
const keeper = group[0];
let sumQtyOrig = Number(keeper.qtyOriginal || 0);
let sumQtyRem = Number(keeper.qtyRemaining != null ? keeper.qtyRemaining : keeper.qtyOriginal || 0);
const idsToRemove = new Set();
for (let i = 1; i < group.length; i++) {
const extra = group[i];
sumQtyOrig += Number(extra.qtyOriginal || 0);
sumQtyRem += Number(extra.qtyRemaining != null ? extra.qtyRemaining : extra.qtyOriginal || 0);
idsToRemove.add(extra.id);
removedCount++;
}
keeper.qtyOriginal = sumQtyOrig;
keeper.qtyRemaining = sumQtyRem;
keeper.updatedAt = Date.now();
expirationItems = expirationItems.filter(it => !idsToRemove.has(it.id));
});
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationView();
showTopToast({
title: currentLang === 'es' ? 'Duplicados Combinados' : 'Duplicates Merged',
message: currentLang === 'es' ? `Se combinaron ${removedCount} filas duplicadas.` : `Merged ${removedCount} duplicate row(s).`,
variant: 'procedure',
durationMs: 2800
});
}
function getResolvedPhotoForItem(it) {
if (it.photoUrl) return it.photoUrl;
const bc = String(it.barcode || '').trim();
if (bc && barcodePhotoCache[bc]) return barcodePhotoCache[bc];
const nameKey = 'name:' + String(it.product || '').trim().toLowerCase();
if (barcodePhotoCache[nameKey]) return barcodePhotoCache[nameKey];
return '';
}
function openExpirationPhotoLightbox(itemId) {
const it = expirationItems.find(x => x.id === itemId);
if (!it) return;
const url = getResolvedPhotoForItem(it);
if (!url) return;
const ov = document.getElementById('exp-photo-lightbox');
const img = document.getElementById('exp-lb-img');
const title = document.getElementById('exp-lb-title');
const sub = document.getElementById('exp-lb-sub');
if (!ov || !img) return;
img.src = url;
if (title) title.innerText = it.product || '';
const eff = getEffectiveExpirationDiscount(it);
const discTxt = eff.pct > 0 ? ` • ${eff.pct}% OFF` : '';
if (sub) sub.innerText = `Expires ${formatShortExpiryDate(it.expiryDate)}${discTxt}${it.barcode ? ' • UPC: ' + it.barcode : ''}`;
ov.style.display = 'flex';
}
function closeExpirationPhotoLightbox() {
const ov = document.getElementById('exp-photo-lightbox');
if (ov) ov.style.display = 'none';
}
function lookupProductPhotoFromOpenFoodFacts(itemId, forceBarcode) {
const it = expirationItems.find(x => x.id === itemId);
if (!it) return;
if (forceBarcode !== undefined) {
it.barcode = String(forceBarcode || '').trim();
it.updatedAt = Date.now();
saveExpirationProtectedVault();
saveSombrerosState();
}
const bc = String(it.barcode || '').trim().replace(/[^0-9]/g, '');
const existing = getResolvedPhotoForItem(it);
if (existing && !forceBarcode) return;
expirationPhotoLookupState[itemId] = 'loading';
renderExpirationWatchlist();
const applyUrl = (url) => {
if (url) {
it.photoUrl = url;
if (bc) barcodePhotoCache[bc] = url;
barcodePhotoCache['name:' + String(it.product || '').trim().toLowerCase()] = url;
saveBarcodePhotoCache();
saveExpirationProtectedVault();
saveSombrerosState();
expirationPhotoLookupState[itemId] = 'ok';
} else {
expirationPhotoLookupState[itemId] = 'not_found';
}
renderExpirationWatchlist();
};
if (bc && bc.length >= 8) {
fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(bc)}.json?fields=image_front_url,image_url,image_front_small_url`)
.then(r => r.json())
.then(data => {
const p = data && data.product;
const img = p && (p.image_front_url || p.image_url || p.image_front_small_url);
applyUrl(img || '');
})
.catch(() => applyUrl(''));
} else {
const q = encodeURIComponent(String(it.product || '').trim());
fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${q}&search_simple=1&action=process&json=1&page_size=3&fields=image_front_url,image_url,image_front_small_url,code`)
.then(r => r.json())
.then(data => {
const prods = (data && Array.isArray(data.products)) ? data.products : [];
const match = prods.find(p => p.image_front_url || p.image_url || p.image_front_small_url);
if (match && match.code && !it.barcode) it.barcode = String(match.code);
applyUrl(match ? (match.image_front_url || match.image_url || match.image_front_small_url) : '');
})
.catch(() => applyUrl(''));
}
}
function toggleExpirationItemPhoto(itemId) {
const isOpen = Boolean(expirationShowAllPhotos || expirationExpandedPhotos[itemId]);
if (expirationShowAllPhotos) {
expirationShowAllPhotos = false;
(expirationItems || []).forEach(x => { if ((x.status || 'active') === 'active' && x.id !== itemId) expirationExpandedPhotos[x.id] = true; });
delete expirationExpandedPhotos[itemId];
updateShowAllPhotosBtnUI();
renderExpirationWatchlist();
return;
}
if (isOpen) {
delete expirationExpandedPhotos[itemId];
renderExpirationWatchlist();
} else {
expirationExpandedPhotos[itemId] = true;
const it = expirationItems.find(x => x.id === itemId);
renderExpirationWatchlist();
if (it && !getResolvedPhotoForItem(it) && expirationPhotoLookupState[itemId] !== 'loading') {
lookupProductPhotoFromOpenFoodFacts(itemId);
}
}
}
function updateShowAllPhotosBtnUI() {
const btn = document.getElementById('exp-toggle-all-photos-btn');
const lbl = document.getElementById('exp-photos-btn-lbl');
if (!btn || !lbl) return;
const isEs = currentLang === 'es';
btn.style.borderColor = expirationShowAllPhotos ? 'var(--green-zone)' : 'var(--card-border)';
btn.style.color = expirationShowAllPhotos ? 'var(--green-zone)' : 'var(--text-secondary)';
lbl.innerText = expirationShowAllPhotos
? (isEs ? 'Ocultar Fotos' : 'Hide Photos')
: (isEs ? 'Fotos' : 'Photos');
}
function toggleAllExpirationPhotos() {
expirationShowAllPhotos = !expirationShowAllPhotos;
if (!expirationShowAllPhotos) expirationExpandedPhotos = {};
updateShowAllPhotosBtnUI();
renderExpirationWatchlist();
if (expirationShowAllPhotos) {
const visibleIds = Array.from(document.querySelectorAll('#exp-watchlist-container [data-exp-id]')).map(el => el.getAttribute('data-exp-id'));
let fetched = 0;
visibleIds.forEach(id => {
const it = expirationItems.find(x => x.id === id);
if (it && !getResolvedPhotoForItem(it) && fetched < 8) {
fetched++;
lookupProductPhotoFromOpenFoodFacts(id);
}
});
}
}
function handleExpirationCustomPhotoUpload(itemId, evt) {
const file = evt && evt.target && evt.target.files ? evt.target.files[0] : null;
if (!file) return;
const reader = new FileReader();
reader.onload = function(e) {
const img = new Image();
img.onload = function() {
const maxDim = 640;
let w = img.width, h = img.height;
if (w > h && w > maxDim) { h = Math.round(h * maxDim / w); w = maxDim; }
else if (h > maxDim) { w = Math.round(w * maxDim / h); h = maxDim; }
const c = document.createElement('canvas');
c.width = w; c.height = h;
c.getContext('2d').drawImage(img, 0, 0, w, h);
const dataUrl = c.toDataURL('image/jpeg', 0.78);
const it = expirationItems.find(x => x.id === itemId);
if (!it) return;
it.photoUrl = dataUrl;
const bc = String(it.barcode || '').trim();
if (bc) barcodePhotoCache[bc] = dataUrl;
barcodePhotoCache['name:' + String(it.product || '').trim().toLowerCase()] = dataUrl;
saveBarcodePhotoCache();
saveExpirationProtectedVault();
saveSombrerosState();
expirationPhotoLookupState[itemId] = 'ok';
renderExpirationWatchlist();
};
img.src = e.target.result;
};
reader.readAsDataURL(file);
}
function renderCashierHomeExpirationCard() {
const el = document.getElementById('cashier-home-expiration-card');
if (!el) return;
const st = getExpirationStats();
const hasUrgent = st.expiredCount > 0 || st.needsStickerCount > 0;
const borderCol = st.expiredCount > 0 ? 'var(--red-zone)' : (st.needsStickerCount > 0 ? 'var(--amber-zone)' : 'var(--card-border)');
const iconCol = st.expiredCount > 0 ? 'var(--red-zone)' : (st.needsStickerCount > 0 ? 'var(--amber-zone)' : 'var(--text-secondary)');
const pillsHtml = [
st.expiredCount > 0 ? `<span class="exp-pill exp-pill-expired">${st.expiredCount} ${currentLang === 'es' ? 'Caducados' : 'Expired'}</span>` : '',
st.needsStickerCount > 0 ? `<span class="exp-pill exp-pill-urgent">${st.needsStickerCount} ${currentLang === 'es' ? 'Falta Sticker' : 'Needs Sticker'}</span>` : '',
!hasUrgent ? `<span class="exp-pill exp-pill-ok">${currentLang === 'es' ? 'Al día' : 'All clear'}</span>` : ''
].filter(Boolean).join('');
el.innerHTML = `
<div class="foh-dock-card" style="border-left: 3.5px solid ${borderCol};">
<div class="foh-dock-header" onclick="switchView('expiration')">
<div class="foh-dock-left">
<div class="foh-dock-icon" style="color:${iconCol};">${FOH_DOCK_SVG.expiry}</div>
<div style="min-width:0;">
<div class="foh-dock-title">
<span>${currentLang === 'es' ? 'Control de Caducidades' : 'Expiration Control'}</span>
${pillsHtml}
</div>
<div class="foh-dock-sub">${currentLang === 'es' ? 'Imprime etiquetas amarillas y retira productos vencidos' : 'Print discount stickers & pull expired items'}</div>
</div>
</div>
<div class="foh-dock-right">
<span class="foh-quiet-btn">${currentLang === 'es' ? 'Abrir' : 'Open'} ${FOH_DOCK_SVG.arrow}</span>
</div>
</div>
</div>
`;
}
function setExpirationTab(tab) {
expirationActiveTab = (tab === 'areas') ? 'areas' : 'watchlist';
const hints = currentLang === 'es'
? { watchlist: 'Paso 1 de 2 — Imprime etiquetas, pega stickers y retira caducados', areas: 'Paso 2 de 2 — Registra inspecciones semanales Áreas 1–4' }
: { watchlist: 'Step 1 of 2 — Print labels, sticker shelf & pull expired', areas: 'Step 2 of 2 — Weekly Areas 1–4 inspections' };
const hintEl = document.getElementById('exp-stepper-active-hint');
if (hintEl) hintEl.innerText = hints[expirationActiveTab] || '';
['watchlist', 'areas'].forEach(t => {
const btn = document.getElementById('exp-tab-' + t);
const panel = document.getElementById('exp-sub-' + t);
if (btn) btn.classList.toggle('active', t === expirationActiveTab);
if (panel) panel.style.display = t === expirationActiveTab ? 'block' : 'none';
});
if (expirationActiveTab === 'watchlist') renderExpirationWatchlist();
else if (expirationActiveTab === 'areas') renderExpirationAreasWorkspace();
}
function setExpirationFilter(filterKey) {
expirationFilter = filterKey;
renderExpirationKpiStrip();
renderExpirationWatchlist();
}
function renderExpirationKpiStrip() {
const isEs = currentLang === 'es';
const st = getExpirationStats();
const kpiEl = document.getElementById('exp-kpi-strip');
if (!kpiEl) return;
const cards = [
{ id: 'expired', label: isEs ? 'Caducados (Retirar)' : 'Expired (Pull)', val: st.expiredCount, col: 'var(--red-zone)' },
{ id: 'needs_tag', label: isEs ? 'Falta Sticker' : 'Needs Sticker', val: st.needsStickerCount, col: 'var(--amber-zone)' },
{ id: 'discounted', label: isEs ? 'Con Descuento' : 'Active Discounted', val: st.discountedCount, col: '#A855F7' },
{ id: 'all_active', label: isEs ? 'Todos Activos' : 'All Upcoming', val: st.activeCount, col: 'var(--brand-teal)' }
];
kpiEl.innerHTML = cards.map(c => `
<button type="button" class="exp-kpi-card ${expirationFilter === c.id ? 'active-kpi' : ''}" style="border-left:3.5px solid ${c.col};" onclick="setExpirationTab('watchlist'); setExpirationFilter(expirationFilter === '${c.id}' ? 'action' : '${c.id}');">
<div style="font-size:10px; color:var(--text-muted); font-weight:700; text-transform:uppercase; letter-spacing:0.04em;">${c.label}</div>
<div style="font-size:21px; font-weight:800; color:${c.col}; margin-top:2px; font-variant-numeric:tabular-nums;">${c.val}</div>
</button>
      `).join('');
}
function renderExpirationPrintButtonSlot() {
const slot = document.getElementById('exp-print-btn-slot');
if (!slot) return;
const isEs = currentLang === 'es';
const st = getExpirationStats();
lastPrintedLabelIds = (lastPrintedLabelIds || []).filter(id => {
const it = expirationItems.find(x => x.id === id);
if (!it) return false;
const s = getExpirationStickerStatus(it);
return s === 'needs_sticker' || s === 're_sticker';
});
if (lastPrintedLabelIds.length > 0) {
slot.innerHTML = `
<button type="button" onclick="markLastPrintedItemsAsStickered()" class="exp-toolbar-btn" style="background:var(--green-zone); color:#0B1220; border:none; font-weight:900;">
${EXP_SVG.check}<span>${isEs ? `Confirmar ${lastPrintedLabelIds.length} Pegados` : `Mark ${lastPrintedLabelIds.length} Stickered`}</span>
</button>
<button type="button" onclick="lastPrintedLabelIds=[]; renderExpirationPrintButtonSlot();" class="exp-icon-btn" style="height:38px; width:34px;" title="${isEs ? 'Cancelar confirmación' : 'Cancel confirmation'}">${EXP_SVG.x}</button>
`;
} else if (st.needsStickerCount > 0) {
slot.innerHTML = `
<button type="button" onclick="generateDiscountLabelsSheet(false)" class="exp-toolbar-btn" style="background:var(--bg-layer-2); color:var(--text-main); border:1px solid var(--brand-teal);">
${EXP_SVG.tag}<span>${isEs ? `Imprimir Etiquetas (${st.needsStickerCount})` : `Print Labels (${st.needsStickerCount})`}</span>
</button>
`;
} else {
slot.innerHTML = `
<button type="button" disabled class="exp-toolbar-btn" style="background:rgba(16,185,129,0.10); color:var(--green-zone); border:1px solid rgba(16,185,129,0.35); cursor:default; opacity:0.9;">
${EXP_SVG.check}<span>${isEs ? 'Todo Etiquetado' : 'All Stickered'}</span>
</button>
`;
}
}
function renderExpirationView() {
const isEs = currentLang === 'es';
const st = getExpirationStats();
const h = document.getElementById('exp-view-heading');
const sub = document.getElementById('exp-view-sub');
const datePill = document.getElementById('exp-today-pill');
if (h) h.innerText = isEs ? 'CONTROL DE CADUCIDADES' : 'EXPIRATION CONTROL (CADUCIDADES)';
if (sub) sub.innerText = isEs
? 'Imprime etiquetas de descuento, pega stickers amarillos en piso y retira caducados.'
: 'Print discount labels, sticker the shelf, and pull expired items.';
if (datePill) datePill.innerText = getLocalDateKey();
const s1b = document.getElementById('exp-step1-badge');
const s2b = document.getElementById('exp-step2-badge');
if (s1b) s1b.innerText = `${st.expiredCount + st.needsStickerCount} ${isEs ? 'pendientes' : 'to do'}`;
if (s2b) s2b.innerText = `${EXPIRATION_STORE_AREAS.length} ${isEs ? 'áreas' : 'areas'}`;
updateShowAllPhotosBtnUI();
renderExpirationKpiStrip();
renderExpirationPrintButtonSlot();
setExpirationTab(expirationActiveTab || 'watchlist');
}
function toggleExpirationInlineQtyEdit(itemId) {
expirationEditingQtyId = (expirationEditingQtyId === itemId) ? null : itemId;
renderExpirationWatchlist();
}
function markLastPrintedItemsAsStickered() {
if (!lastPrintedLabelIds || lastPrintedLabelIds.length === 0) return;
const todayKey = getLocalDateKey();
let count = 0;
lastPrintedLabelIds.forEach(id => {
const it = expirationItems.find(x => x.id === id);
if (!it) return;
const effPct = getEffectiveExpirationDiscount(it).pct;
if (effPct > 0) {
it.tagged = true;
it.taggedPct = effPct;
it.taggedDate = todayKey;
it.taggedBy = currentLoggedInUser || 'Staff';
it.updatedAt = Date.now();
count++;
}
});
lastPrintedLabelIds = [];
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationView();
showTopToast({
title: currentLang === 'es' ? 'Stickers Confirmados' : 'Shelf Stickers Confirmed',
message: currentLang === 'es'
? `${count} producto(s) marcados como pegados. Volverán a aparecer solos si bajan al siguiente escalón.`
: `${count} item(s) marked as stickered. They will reappear automatically if a deeper discount tier kicks in.`,
variant: 'procedure',
durationMs: 3200
});
}
function calcDiscountedPrice(regularPrice, discountPct) {
const p = Number(regularPrice) || 0;
const pct = Math.max(0, Math.min(100, Number(discountPct) || 0));
if (p <= 0) return 0;
return Math.round(p * (1 - pct / 100) * 100) / 100;
}

function lookupAuphanRetailPriceForItem(productName, barcode) {
const bc = String(barcode || '').trim();
const prodLow = String(productName || '').trim().toLowerCase();
const prodNorm = normalizeAuphanText(productName);
if (!Array.isArray(auphanCatalogCache) || auphanCatalogCache.length === 0) return 0;

if (bc) {
const byBc = auphanCatalogCache.find(c => c && String(c.sku || '').trim() === bc && Number(c.price) > 0);
if (byBc) return Number(byBc.price);
}
if (prodLow) {
const byExact = auphanCatalogCache.find(c => c && String(c.product || '').trim().toLowerCase() === prodLow && Number(c.price) > 0);
if (byExact) return Number(byExact.price);
}
if (prodNorm) {
const byNorm = auphanCatalogCache.find(c => c && normalizeAuphanText(c.product) === prodNorm && Number(c.price) > 0);
if (byNorm) return Number(byNorm.price);
}
return 0;
}

function hydrateMissingExpirationPricesFromCache() {
let updated = false;
(expirationItems || []).forEach(it => {
if (!it || Number(it.unitPrice) > 0) return;
const foundPrice = lookupAuphanRetailPriceForItem(it.product, it.barcode);
if (foundPrice > 0) {
it.unitPrice = foundPrice;
updated = true;
}
});
if (updated) {
saveExpirationProtectedVault();
saveSombrerosState();
}
return updated;
}

function promptEditExpirationItemPrice(id) {
const it = (expirationItems || []).find(x => x.id === id);
if (!it) return;
const isEs = currentLang === 'es';
const curPrice = Number(it.unitPrice) > 0 ? Number(it.unitPrice).toFixed(2) : '';
const auphanHint = lookupAuphanRetailPriceForItem(it.product, it.barcode);
showModal({
title: isEs ? 'Precio Regular del Producto ($)' : 'Regular Retail Price ($)',
text: `${it.product}${auphanHint > 0 ? ` (Auphan POS: $${auphanHint.toFixed(2)})` : ''} — ${isEs ? 'Ingresa el precio regular antes de descuento:' : 'Enter regular retail price before discount:'}`,
type: 'input',
confirmLabel: isEs ? 'Guardar Precio ✓' : 'Save Price ✓',
onConfirm: (val) => {
const parsed = parseFloat(String(val || '').replace(/[^0-9.]/g, ''));
if (isNaN(parsed) || parsed < 0) {
showInfo(isEs ? 'Ingresa un precio válido (ej. 5.99).' : 'Please enter a valid dollar price (e.g. 5.99).');
return;
}
it.unitPrice = Math.round(parsed * 100) / 100;
it.updatedAt = Date.now();
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationWatchlist();
}
});
setTimeout(() => {
const inp = document.getElementById('modal-input');
if (inp) {
inp.type = 'number';
inp.step = '0.01';
inp.min = '0';
inp.inputMode = 'decimal';
inp.placeholder = 'e.g. 5.99';
inp.value = curPrice || (auphanHint > 0 ? auphanHint.toFixed(2) : '');
inp.select();
}
}, 90);
}

function autofillAddExpirationPriceFromAuphan() {
const prodVal = document.getElementById('exp-add-prod')?.value || '';
const bcVal = document.getElementById('exp-add-barcode')?.value || '';
const priceInp = document.getElementById('exp-add-price');
if (!priceInp || priceInp.dataset.userEdited === '1') return;
const p = lookupAuphanRetailPriceForItem(prodVal, bcVal);
if (p > 0) {
priceInp.value = p.toFixed(2);
}
}

function renderExpirationWatchlist() {
const isEs = currentLang === 'es';
const isAdmin = isAdminUser(currentLoggedInUser);
const st = getExpirationStats();
renderExpirationPrintButtonSlot();
const wfEl = document.getElementById('exp-workflow-strip');
if (wfEl) {
wfEl.innerHTML = isEs
? `<div><strong>Pasos:</strong> 1. Clic en <strong>Imprimir Etiquetas</strong> y pega los stickers amarillos · 2. Confirma <strong>Pegados</strong> (o toca cada producto) · 3. Usa <strong>− / +</strong> en el % si necesitas solicitar un cambio a Admin.</div>`
: `<div><strong>Steps:</strong> 1. Click <strong>Print Labels</strong> &amp; put yellow stickers on shelf · 2. Confirm <strong>Stickered</strong> (or toggle each row) · 3. Tap <strong>− / +</strong> on the % to adjust (turns amber when Admin approval is needed).</div>`;
}
const viewBar = document.getElementById('exp-view-bar');
if (viewBar) {
const filterNames = {
action: isEs ? 'Mostrando: Requiere Acción (Caducados + Falta Sticker + Solicitudes)' : 'Showing: Needs Action (Expired + Needs/Re-Sticker + Requests)',
expired: isEs ? 'Filtro: Solo Caducados' : 'Filter: Expired Only',
needs_tag: isEs ? 'Filtro: Falta Sticker / Re-Etiquetar' : 'Filter: Needs Sticker / Re-Sticker',
discounted: isEs ? 'Filtro: Todos con Descuento Activo' : 'Filter: All Active Discounted',
all_active: isEs ? 'Filtro: Todos los Productos Activos' : 'Filter: All Upcoming Products',
closed: isEs ? 'Filtro: Historial (Vendidos / Retirados)' : 'Filter: Cleared & Removed History'
};
viewBar.innerHTML = `
<span>${filterNames[expirationFilter] || ''}</span>
<div style="display:flex; gap:11px; align-items:center; flex-wrap:wrap;">
${expirationFilter !== 'action' ? `<button type="button" onclick="setExpirationFilter('action')" style="background:none; border:none; color:var(--brand-teal); font-size:11.5px; font-weight:700; cursor:pointer; text-decoration:underline;">${isEs ? 'Ver Acción Requerida' : 'Back to Needs Action'}</button>` : ''}
${st.needsStickerCount === 0 && st.discountedCount > 0 ? `<button type="button" onclick="generateDiscountLabelsSheet(true)" style="background:none; border:none; color:var(--text-muted); font-size:11.5px; font-weight:700; cursor:pointer; text-decoration:underline;">${isEs ? 'Reimprimir etiquetas' : 'Reprint labels'}</button>` : ''}
${isAdmin ? `<button type="button" onclick="jumpToExpirationRulesInSettings()" style="background:none; border:none; color:var(--amber-zone); font-size:11.5px; font-weight:700; cursor:pointer; text-decoration:underline;">${isEs ? 'Reglas % y Perfiles' : 'Discount Rules & Profiles'}</button>` : ''}
${isAdmin ? `<button type="button" onclick="setExpirationFilter(expirationFilter === 'closed' ? 'action' : 'closed')" style="background:none; border:none; color:var(--text-muted); font-size:11.5px; font-weight:700; cursor:pointer; text-decoration:underline;">${expirationFilter === 'closed' ? (isEs ? 'Ocultar Historial' : 'Hide History') : (isEs ? 'Historial' : 'History')}</button>` : ''}
</div>
`;
}
const dupBanner = document.getElementById('exp-dup-banner');
const dupGroups = findActiveExpirationDuplicateGroups();
if (dupBanner) {
if (isAdmin && dupGroups.length > 0) {
dupBanner.style.display = 'block';
dupBanner.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; background:rgba(245,158,11,0.10); border:1px solid rgba(245,158,11,0.45); border-radius:10px; padding:8px 12px; font-size:11.5px;">
<div><strong style="color:var(--amber-zone);">${dupGroups.length} ${isEs ? 'grupos duplicados detectados' : 'duplicate product + date groups found'}</strong></div>
<button type="button" onclick="mergeDuplicateExpirationItems()" style="background:var(--amber-zone); color:#0B1220; border:none; padding:5px 10px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer;">${isEs ? 'Combinar' : 'Merge Duplicates'}</button>
</div>
`;
} else {
dupBanner.style.display = 'none';
}
}
const q = (document.getElementById('exp-search-input')?.value || '').trim().toLowerCase();
let list = (expirationItems || []).filter(it => {
const stItem = it.status || 'active';
const d = getDaysUntilExpiry(it.expiryDate);
const effDisc = getEffectiveExpirationDiscount(it).pct;
const stSticker = getExpirationStickerStatus(it);
const hasStaffReq = d >= 0 && it.requestedDiscountPct !== null && it.requestedDiscountPct !== undefined;
if (expirationFilter === 'closed') {
if (stItem === 'active') return false;
} else {
if (stItem !== 'active') return false;
if (expirationFilter === 'action' && !(d < 0 || stSticker === 'needs_sticker' || stSticker === 're_sticker' || hasStaffReq)) return false;
if (expirationFilter === 'expired' && !(d < 0)) return false;
if (expirationFilter === 'needs_tag' && !(stSticker === 'needs_sticker' || stSticker === 're_sticker')) return false;
if (expirationFilter === 'discounted' && !(d >= 0 && effDisc > 0)) return false;
}
if (q) {
const hay = `${it.product} ${it.barcode || ''} ${it.area || ''}`.toLowerCase();
if (!hay.includes(q)) return false;
}
return true;
});
list.sort((a, b) => String(a.expiryDate || '').localeCompare(String(b.expiryDate || '')));
const container = document.getElementById('exp-watchlist-container');
if (!container) return;
if (list.length === 0) {
container.innerHTML = `<div class="history-card" style="text-align:center; color:var(--text-muted); font-size:13px;">${isEs ? 'Todo al día — no hay productos pendientes de etiquetar o retirar.' : 'All caught up — no items need stickering or removal right now.'}</div>`;
return;
}
const headerHtml = `
<div class="exp-list-header">
<div>${isEs ? 'Producto y Lote' : 'Product & Batch'}</div>
<div style="text-align:center;">${isEs ? 'Caducidad' : 'Expires'}</div>
<div style="text-align:right;">${isEs ? 'Descuento · Foto · Sticker' : 'Discount · Photo · Sticker'}</div>
</div>
`;
const rowsHtml = list.map(it => {
const d = getDaysUntilExpiry(it.expiryDate);
const qtyRem = Number(it.qtyRemaining != null ? it.qtyRemaining : it.qtyOriginal) || 0;
const isExpired = d < 0;
const profKey = getItemShelfProfile(it);
const profLbl = EXPIRATION_PROFILE_META[profKey] ? (isEs ? EXPIRATION_PROFILE_META[profKey].labelEs.split(' ')[0] : EXPIRATION_PROFILE_META[profKey].labelEn.split(' ')[0]) : 'Snacks';
const eff = getEffectiveExpirationDiscount(it);
const discPct = isExpired ? 0 : eff.pct;
const stSticker = getExpirationStickerStatus(it);
const isClosed = (it.status || 'active') !== 'active';
const hasPendingReq = (!isClosed && !isExpired && it.requestedDiscountPct !== null && it.requestedDiscountPct !== undefined);
const shownPct = hasPendingReq ? Number(it.requestedDiscountPct) : discPct;
const photoOpen = Boolean(expirationShowAllPhotos || expirationExpandedPhotos[it.id]);
const photoUrl = getResolvedPhotoForItem(it);
const lookupSt = expirationPhotoLookupState[it.id] || '';
const editingQty = (expirationEditingQtyId === it.id);
let borderCol = 'var(--green-zone)';
let countdownColor = 'var(--green-zone)';
let countdownText = isEs ? `en ${d} días` : `${d} days left`;
if (isClosed) {
borderCol = it.status === 'sold' ? '#38BDF8' : 'var(--red-zone)';
countdownColor = borderCol;
countdownText = it.status === 'sold' ? (isEs ? 'Lote agotado' : 'Batch sold out') : (isEs ? 'Retirado' : 'Removed');
} else if (isExpired) {
borderCol = 'var(--red-zone)';
countdownColor = 'var(--red-zone)';
countdownText = isEs ? `Caducado (${Math.abs(d)}d)` : `Expired ${Math.abs(d)}d ago`;
} else if (d === 0) {
borderCol = 'var(--red-zone)';
countdownColor = 'var(--red-zone)';
countdownText = isEs ? 'Caduca HOY' : 'Expires today';
} else if (d <= 7) {
borderCol = 'var(--red-zone)';
countdownColor = 'var(--red-zone)';
countdownText = d === 1 ? (isEs ? '1 día restante' : '1 day left') : (isEs ? `${d} días restantes` : `${d} days left`);
} else if (discPct > 0) {
borderCol = 'var(--amber-zone)';
countdownColor = 'var(--amber-zone)';
countdownText = isEs ? `${d} días restantes` : `${d} days left`;
} else if (d <= 35) {
borderCol = '#38BDF8';
countdownColor = '#38BDF8';
}
const qtyControlHtml = isClosed ? '' : (editingQty
? `<span style="display:inline-flex; align-items:center; gap:5px;">
<button type="button" onclick="adjustExpirationQty('${it.id}', -1)" style="width:24px; height:24px; border-radius:6px; border:1px solid var(--card-border); background:var(--bg-layer-2); color:var(--text-main); font-weight:800; cursor:pointer;">−</button>
<strong style="color:var(--text-main); min-width:20px; text-align:center; font-size:12.5px; font-variant-numeric:tabular-nums;">${qtyRem}</strong>
<button type="button" onclick="adjustExpirationQty('${it.id}', 1)" style="width:24px; height:24px; border-radius:6px; border:1px solid var(--card-border); background:var(--bg-layer-2); color:var(--text-main); font-weight:800; cursor:pointer;">+</button>
<button type="button" onclick="toggleExpirationInlineQtyEdit('${it.id}')" style="background:none; border:none; color:var(--brand-teal); font-size:11px; font-weight:800; cursor:pointer; padding-left:2px;">Done</button>
</span>`
: `<button type="button" class="exp-batch-chip" onclick="toggleExpirationInlineQtyEdit('${it.id}')" title="${isEs ? 'Toca para editar cantidad del lote' : 'Click to edit expiring batch count'}">
<span>${isEs ? 'Lote:' : 'Batch:'} <strong style="color:var(--text-main);">${qtyRem}</strong></span>
${EXP_SVG.edit}
</button>`);
const profileTagHtml = !isClosed ? `<span class="exp-profile-tag">${profLbl}</span>` : '';
const regPrice = Number(it.unitPrice) || 0;
const discPrice = calcDiscountedPrice(regPrice, shownPct);
const priceChipHtml = !isClosed
? `<button type="button" class="exp-batch-chip" onclick="promptEditExpirationItemPrice('${it.id}')" title="${isEs ? 'Toca para editar el precio regular' : 'Tap to set or edit regular retail price'}">
${regPrice > 0
? (shownPct > 0
? `<span style="text-decoration:line-through; color:var(--text-muted);">$${regPrice.toFixed(2)}</span> <strong style="color:var(--green-zone);">$${discPrice.toFixed(2)}</strong>`
: `<strong style="color:var(--text-main);">$${regPrice.toFixed(2)}</strong>`)
: `<span style="color:var(--amber-zone);">+ ${isEs ? 'Precio' : 'Price'}</span>`}
</button>`
: '';
let discountStepperHtml = '';
if (!isClosed && !isExpired) {
const stepperStateClass = hasPendingReq ? 'needs-approval' : (shownPct > 0 ? 'has-disc' : '');
const subLabel = hasPendingReq
? (isEs ? 'Pendiente' : 'Pending')
: (eff.isAuto && shownPct > 0 ? 'Auto' : (shownPct > 0 ? (isEs ? 'Fijo' : 'Set') : ''));
discountStepperHtml = `
<div class="exp-pct-stepper ${stepperStateClass}" title="${hasPendingReq ? (isEs ? 'Esperando aprobación de Patricia/Benedict' : 'Waiting for Admin approval') : (isEs ? 'Ajustar % de descuento' : 'Adjust discount %')}">
<button type="button" class="exp-pct-btn" onclick="stepExpirationDiscount('${it.id}', -1)" aria-label="Decrease discount">−</button>
<div class="exp-pct-val">
<span class="exp-pct-num">${shownPct}%</span>
${subLabel ? `<span class="exp-pct-sub">${subLabel}</span>` : ''}
</div>
<button type="button" class="exp-pct-btn" onclick="stepExpirationDiscount('${it.id}', 1)" aria-label="Increase discount">+</button>
</div>
`;
}
let primaryActionBtnHtml = '';
if (isClosed) {
primaryActionBtnHtml = `<button type="button" onclick="reopenExpirationItem('${it.id}')" class="exp-action-btn" style="background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-secondary);">${isEs ? 'Restaurar' : 'Restore'}</button>`;
} else if (isExpired) {
primaryActionBtnHtml = `<button type="button" onclick="markExpirationRemovedFromShelf('${it.id}')" class="exp-action-btn exp-action-remove">${EXP_SVG.x}<span>${isEs ? 'Retirado' : 'Removed'}</span></button>`;
} else if (stSticker === 'done') {
primaryActionBtnHtml = `<button type="button" onclick="toggleExpirationTagged('${it.id}')" class="exp-action-btn exp-action-tag-done" title="${isEs ? 'Sticker pegado en piso (toca para desmarcar)' : 'Yellow sticker placed on shelf (tap to undo)'}">${EXP_SVG.check}<span>${isEs ? 'Pegado' : 'Stickered'}</span></button>`;
} else if (stSticker === 're_sticker') {
primaryActionBtnHtml = `<button type="button" onclick="toggleExpirationTagged('${it.id}')" class="exp-action-btn exp-action-tag-relabel" title="${isEs ? `Tenía sticker de ${it.taggedPct}% — imprime nuevo de ${discPct}% y toca aquí al pegarlo` : `Old sticker was ${it.taggedPct}% — print new ${discPct}% label and tap once placed`}">${EXP_SVG.refresh}<span>${it.taggedPct}%→${discPct}%</span></button>`;
} else if (stSticker === 'needs_sticker') {
primaryActionBtnHtml = `<button type="button" onclick="toggleExpirationTagged('${it.id}')" class="exp-action-btn exp-action-tag-pending" title="${isEs ? 'Toca aquí una vez que pegues el sticker amarillo en el producto' : 'Tap once you have placed the yellow discount sticker on the shelf'}">${EXP_SVG.tag}<span>${isEs ? 'Falta Sticker' : 'Needs Sticker'}</span></button>`;
}
const photoBtnHtml = `<button type="button" onclick="toggleExpirationItemPhoto('${it.id}')" class="exp-icon-btn ${photoOpen ? 'active' : ''}" title="${isEs ? 'Ver foto del producto' : 'Show product photo'}" aria-label="Product photo">${EXP_SVG.photo}</button>`;
const adminReqBarHtml = (isAdmin && hasPendingReq) ? `
<div class="exp-req-banner">
<div style="color:var(--text-main);">
<strong style="color:var(--amber-zone);">${escapeCashOutHtml(it.requestedBy || 'Staff')}</strong>
${isEs ? 'solicitó cambiar el descuento a' : 'requested changing discount to'}
<strong>${shownPct}% OFF</strong>
<span style="color:var(--text-muted);">(currently ${discPct}%)</span>
</div>
<div style="display:flex; gap:6px;">
<button type="button" onclick="approveRequestedExpirationDiscount('${it.id}')" class="exp-action-btn exp-action-tag-done" style="height:28px;">${EXP_SVG.check}<span>${isEs ? `Aprobar ${shownPct}%` : `Approve ${shownPct}%`}</span></button>
<button type="button" onclick="clearExpirationDiscountRequest('${it.id}')" class="exp-action-btn" style="height:28px; background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-muted);">${isEs ? 'Ignorar' : 'Decline'}</button>
</div>
</div>
        ` : '';
let photoDrawerHtml = '';
if (photoOpen) {
const thumbHtml = photoUrl
? `<div class="exp-photo-thumb-wrap" onclick="openExpirationPhotoLightbox('${it.id}')" title="${isEs ? 'Toca para ver en grande' : 'Click to enlarge'}">
<img src="${escapeCashOutHtml(photoUrl)}" alt="${escapeCashOutHtml(it.product)}" class="exp-photo-thumb-img">
<span class="exp-photo-zoom-hint">${EXP_SVG.zoom}</span>
</div>`
: `<div class="exp-photo-thumb-wrap" style="display:flex; align-items:center; justify-content:center; font-size:11px; color:var(--text-muted); text-align:center; padding:6px; cursor:default;">
${lookupSt === 'loading' ? (isEs ? 'Buscando…' : 'Loading…') : (isEs ? 'Sin foto' : 'No photo')}
</div>`;
photoDrawerHtml = `
<div class="exp-photo-drawer">
${thumbHtml}
<div style="flex:1; min-width:170px; display:flex; flex-direction:column; gap:7px;">
<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
<input type="text" id="exp-bc-${it.id}" value="${escapeCashOutHtml(it.barcode || '')}" placeholder="${isEs ? 'Código de barras (UPC)...' : 'Barcode (UPC/EAN)...'}" style="flex:1; min-width:120px; background:var(--bg-layer-2); color:var(--text-main); border:1px solid var(--card-border); border-radius:7px; padding:6px 9px; font-size:12px;">
<button type="button" onclick="lookupProductPhotoFromOpenFoodFacts('${it.id}', document.getElementById('exp-bc-${it.id}').value)" class="exp-action-btn" style="height:30px; background:var(--bg-layer-2); border:1px solid #38BDF8; color:#38BDF8;">${EXP_SVG.search}<span>${isEs ? 'Buscar' : 'Lookup'}</span></button>
<label class="exp-action-btn" style="height:30px; background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-secondary);">
${EXP_SVG.camera}<span>${isEs ? 'Tomar' : 'Snap'}</span>
<input type="file" accept="image/jpeg,image/png,image/webp,image/heic" capture="environment" style="display:none;" onchange="handleExpirationCustomPhotoUpload('${it.id}', event)">
</label>
</div>
<div style="font-size:11px; color:var(--text-muted);">
${photoUrl
? (isEs ? 'Toca la foto para verla en tamaño grande.' : 'Click or tap the photo to enlarge.')
: (lookupSt === 'not_found'
? (isEs ? 'No encontrada — escribe el código de barras o toma una foto.' : 'Not found — enter the UPC barcode or snap a quick photo.')
: (isEs ? 'Búsqueda automática por código de barras.' : 'Auto-lookup product picture via barcode.'))}
</div>
</div>
</div>
`;
}
return `
<div class="exp-item-card" data-exp-id="${it.id}" style="border-left:3.5px solid ${borderCol};">
<div class="exp-card-grid">
<div style="min-width:0;">
<div style="font-size:14px; font-weight:700; color:var(--text-main); line-height:1.25;">${escapeCashOutHtml(it.product)}</div>
<div style="margin-top:5px; display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
${qtyControlHtml}
${priceChipHtml}
${profileTagHtml}
</div>
</div>
<div class="exp-date-col">
<div class="exp-date-main">${formatShortExpiryDate(it.expiryDate)}</div>
<div class="exp-date-countdown" style="color:${countdownColor};">${countdownText}</div>
</div>
<div class="exp-actions-col">
${discountStepperHtml}
${photoBtnHtml}
${primaryActionBtnHtml}
</div>
</div>
${adminReqBarHtml}
${photoDrawerHtml}
</div>
`;
}).join('');
container.innerHTML = headerHtml + rowsHtml;
}
function adjustExpirationQty(id, delta) {
const it = expirationItems.find(x => x.id === id);
if (!it) return;
const cur = Number(it.qtyRemaining != null ? it.qtyRemaining : it.qtyOriginal) || 0;
const next = Math.max(0, cur + delta);
it.qtyRemaining = next;
it.lastReviewedBy = currentLoggedInUser || 'Staff';
it.lastReviewedDate = getLocalDateKey();
it.updatedAt = Date.now();
if (next === 0) {
it.status = 'sold';
it.discountPct = 0;
it.discountOverride = 0;
it.tagged = false;
it.taggedPct = 0;
it.requestedDiscountPct = null;
expirationEditingQtyId = null;
showTopToast({
title: currentLang === 'es' ? 'Lote Agotado' : 'Expiring Batch Cleared',
message: currentLang === 'es'
? `${it.product} llegó a 0 y se reinició su descuento.`
: `${it.product} expiring batch hit 0 — cleared & discount reset.`,
variant: 'procedure',
durationMs: 2800
});
}
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationView();
}
function toggleExpirationTagged(id) {
const it = expirationItems.find(x => x.id === id);
if (!it) return;
const effPct = getEffectiveExpirationDiscount(it).pct;
const curSt = getExpirationStickerStatus(it);
if (curSt === 'done') {
it.tagged = false;
it.taggedPct = 0;
it.taggedDate = '';
it.taggedBy = '';
} else {
it.tagged = true;
it.taggedPct = effPct;
it.taggedDate = getLocalDateKey();
it.taggedBy = currentLoggedInUser || 'Staff';
}
it.updatedAt = Date.now();
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationView();
}
function markExpirationRemovedFromShelf(id) {
const it = expirationItems.find(x => x.id === id);
if (!it) return;
const rem = Number(it.qtyRemaining != null ? it.qtyRemaining : it.qtyOriginal) || 0;
it.status = 'writeoff';
it.qtyExpired = rem;
it.qtyRemaining = 0;
it.discountPct = 0;
it.discountOverride = 0;
it.tagged = false;
it.taggedPct = 0;
it.requestedDiscountPct = null;
it.lastReviewedBy = currentLoggedInUser || 'Staff';
it.lastReviewedDate = getLocalDateKey();
it.updatedAt = Date.now();
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationView();
showTopToast({
title: currentLang === 'es' ? 'Retirado del Piso' : 'Removed from Shelf',
message: `${it.product} (${rem} u) logged to history & cleared.`,
variant: 'amber',
durationMs: 2600
});
}
function reopenExpirationItem(id) {
const it = expirationItems.find(x => x.id === id);
if (!it) return;
it.status = 'active';
it.discountOverride = null;
if (!it.qtyRemaining) it.qtyRemaining = it.qtyExpired || it.qtyOriginal || 1;
it.updatedAt = Date.now();
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationView();
}
function openAddExpirationItemModal(presetArea = 'Area 1') {
const isEs = currentLang === 'es';
const todayKey = getLocalDateKey();
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.innerHTML = `
<div style="display:flex; flex-direction:column; gap:10px;">
<div style="display:grid; grid-template-columns:1.45fr 1fr 0.85fr; gap:8px;">
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-main); margin-bottom:3px;">${isEs ? 'Nombre del Producto *' : 'Product Name *'}</label>
<input type="text" id="exp-add-prod" placeholder="e.g. Maizena Bunuelos 300gr" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13.5px;" oninput="const sel=document.getElementById('exp-add-profile'); if(sel) sel.value=classifyProductShelfProfile(this.value); autofillAddExpirationPriceFromAuphan();">
</div>
<div>
<label style="display:block; font-size:11px; font-weight:700; color:var(--text-muted); margin-bottom:3px;">${isEs ? 'Código Barras' : 'Barcode / UPC'}</label>
<input type="text" id="exp-add-barcode" placeholder="UPC / SKU" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13px;" oninput="autofillAddExpirationPriceFromAuphan();">
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--green-zone); margin-bottom:3px;">${isEs ? 'Precio ($)' : 'Regular Price ($)'}</label>
<input type="number" step="0.01" min="0" inputmode="decimal" id="exp-add-price" placeholder="5.99" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 9px; font-size:13.5px; font-weight:800;" oninput="this.dataset.userEdited='1';">
</div>
</div>
<div style="display:grid; grid-template-columns:1fr 0.8fr 1fr; gap:10px;">
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--amber-zone); margin-bottom:3px;">${isEs ? 'Fecha Caducidad *' : 'Expiration Date *'}</label>
<input type="date" id="exp-add-date" value="${todayKey}" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 9px; font-size:13px;">
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--green-zone); margin-bottom:3px;">${isEs ? 'Cantidad del Lote *' : 'Batch Qty *'}</label>
<input type="number" min="1" inputmode="numeric" id="exp-add-qty" value="1" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:14px; font-weight:800;">
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--brand-teal); margin-bottom:3px;">${isEs ? 'Perfil de Vida Útil' : 'Shelf-Life Profile'}</label>
<select id="exp-add-profile" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 8px; font-size:12.5px;">
<option value="fresh">${isEs ? 'Frescos / Lácteos (Rápido)' : 'Fresh / Dairy (Fast)'}</option>
<option value="standard" selected>${isEs ? 'Snacks / Pan (Estándar)' : 'Snacks / Bakery (Standard)'}</option>
<option value="pantry">${isEs ? 'Despensa / Latas (Largo)' : 'Pantry / Canned (Long)'}</option>
</select>
</div>
</div>
<div>
<label style="display:block; font-size:11px; font-weight:700; color:var(--text-muted); margin-bottom:3px;">${isEs ? 'Área de Tienda' : 'Store Area'}</label>
<select id="exp-add-area" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 8px; font-size:12.5px;">
${EXPIRATION_STORE_AREAS.map(a => `<option value="${a.id}" ${presetArea === a.id ? 'selected' : ''}>${a.id}</option>`).join('')}
<option value="New Delivery">${isEs ? 'Compra Nueva' : 'New Delivery'}</option>
</select>
</div>
</div>
`;
}
if (typeof fetchAuphanCatalogIfNeeded === 'function') {
fetchAuphanCatalogIfNeeded(() => { autofillAddExpirationPriceFromAuphan(); });
}
showModal({
title: isEs ? 'Registrar Lote a Caducar' : 'Log Expiring Batch',
text: isEs ? 'El perfil de vida útil ajusta automáticamente cuándo inician los descuentos.' : 'Shelf-life profile sets the right automatic discount speed for this product.',
type: 'custom-editor',
wide: true,
confirmLabel: isEs ? 'Guardar ✓' : 'Save Item ✓',
onConfirm: () => {
const prod = (document.getElementById('exp-add-prod')?.value || '').trim();
const bc = (document.getElementById('exp-add-barcode')?.value || '').trim();
const area = document.getElementById('exp-add-area')?.value || 'Area 1';
const prof = document.getElementById('exp-add-profile')?.value || classifyProductShelfProfile(prod);
const expDate = document.getElementById('exp-add-date')?.value || todayKey;
const qty = Math.max(1, Math.floor(Number(document.getElementById('exp-add-qty')?.value) || 1));
const rawPriceInp = parseFloat(String(document.getElementById('exp-add-price')?.value || '').replace(/[^0-9.]/g, ''));
const resolvedPrice = (!isNaN(rawPriceInp) && rawPriceInp > 0) ? (Math.round(rawPriceInp * 100) / 100) : lookupAuphanRetailPriceForItem(prod, bc);
if (!prod) {
showInfo(isEs ? 'Escribe el nombre del producto.' : 'Please enter a product name.');
return;
}
const normKey = prod.toLowerCase().replace(/\s+/g, ' ');
const existing = expirationItems.find(x => (x.status || 'active') === 'active' && String(x.product || '').trim().toLowerCase().replace(/\s+/g, ' ') === normKey && String(x.expiryDate || '').slice(0, 10) === expDate);
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('expiration', 'expiry_batch_logged', prod + ' · Qty ' + qty + ' · Exp ' + expDate + ' (' + area + ')', { product: prod, barcode: bc, area: area, expiryDate: expDate, qty: qty, unitPrice: resolvedPrice, profile: prof });
}
if (existing) {
existing.qtyOriginal = Number(existing.qtyOriginal || 0) + qty;
existing.qtyRemaining = Number(existing.qtyRemaining != null ? existing.qtyRemaining : existing.qtyOriginal || 0) + qty;
if (bc && !existing.barcode) existing.barcode = bc;
if (resolvedPrice > 0) existing.unitPrice = resolvedPrice;
existing.shelfProfile = prof;
existing.updatedAt = Date.now();
} else {
expirationItems.unshift({
id: 'exp_' + Date.now(),
inspectionDate: todayKey,
area,
reportedBy: currentLoggedInUser || 'Staff',
product: prod,
barcode: bc,
unitPrice: resolvedPrice,
photoUrl: '',
shelfProfile: prof,
qtyOriginal: qty,
qtyRemaining: qty,
auphanSoldCounted: 0,
expiryDate: expDate,
discountPct: 0,
discountOverride: null,
discountApprovedBy: '',
requestedDiscountPct: null,
requestedBy: '',
tagged: false,
taggedPct: 0,
taggedDate: '',
taggedBy: '',
lastReviewedBy: currentLoggedInUser || 'Staff',
lastReviewedDate: todayKey,
status: 'active',
qtyExpired: 0,
notes: '',
createdAt: Date.now(),
updatedAt: Date.now()
});
}
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationView();
showTopToast({
title: existing ? 'Merged with Existing Batch' : 'Expiring Batch Logged',
message: `${prod} (${qty} in batch • Exp ${formatShortExpiryDate(expDate)})`,
variant: 'procedure',
durationMs: 2800
});
}
});
}
function formatLabelCsvCell(val) {
const s = String(val == null ? '' : val);
if (/[",\r\n]/.test(s)) {
return `"${s.replace(/"/g, '""')}"`;
}
return s;
}

function finalizeAndDownloadDiscountLabelsCsv(discItems, reprintAll = false) {
const isEs = currentLang === 'es';
const rows = ['Product,Price,DPrice,Discount %'];
discItems.forEach(it => {
const effPct = getEffectiveExpirationDiscount(it).pct;
const regPrice = Math.max(0, Number(it.unitPrice) || 0);
const dPrice = calcDiscountedPrice(regPrice, effPct);
rows.push([
formatLabelCsvCell(it.product),
regPrice.toFixed(2),
dPrice.toFixed(2),
`${effPct}%`
].join(','));
});

const csvText = rows.join('\r\n');
const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = `LABELS - DISCOUNT - ${getLocalDateKey()}.csv`;
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
URL.revokeObjectURL(url);

if (!reprintAll) {
lastPrintedLabelIds = discItems.map(x => x.id);
renderExpirationPrintButtonSlot();
}
renderExpirationWatchlist();

const pushPayload = { action: 'saveDiscountLabelsCsv', csvText, count: discItems.length, savedBy: currentLoggedInUser || 'Staff' };
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run
.withSuccessHandler(() => showTopToast({
title: isEs ? 'Hoja LABELS Lista' : 'LABELS Sheet Ready on Store PC',
message: isEs
? `Guardado Discount_Labels_Latest.csv (${discItems.length} productos: Product, Price, DPrice, Discount %). Confirma Pegados al terminar.`
: `Saved Discount_Labels_Latest.csv (${discItems.length} items: Product, Price, DPrice, Discount %). Tap "Mark ${discItems.length} Stickered" once placed.`,
variant: 'ordered',
durationMs: 3800
}))
.saveSombrerosDiscountLabelsCsv(pushPayload);
return;
} catch (e) {}
} else if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(pushPayload) }).catch(() => {});
}
showTopToast({
title: isEs ? 'Hoja LABELS Descargada' : 'LABELS Sheet Created',
message: isEs
? `Descargado LABELS - DISCOUNT (${discItems.length} productos). Imprime y confirma pegados.`
: `Downloaded LABELS - DISCOUNT (${discItems.length} items). Print in LABELS, then tap "Mark ${discItems.length} Stickered".`,
variant: 'procedure',
durationMs: 3600
});
}

function generateDiscountLabelsSheet(reprintAll = false, skipAuphanLookup = false) {
const isEs = currentLang === 'es';
const pendingItems = (expirationItems || []).filter(it => {
const stSticker = getExpirationStickerStatus(it);
const q = Number(it.qtyRemaining != null ? it.qtyRemaining : it.qtyOriginal) || 0;
return q > 0 && (stSticker === 'needs_sticker' || stSticker === 're_sticker');
});
const allDiscItems = (expirationItems || []).filter(it => {
if ((it.status || 'active') !== 'active') return false;
const d = getDaysUntilExpiry(it.expiryDate);
const q = Number(it.qtyRemaining != null ? it.qtyRemaining : it.qtyOriginal) || 0;
return d >= 0 && q > 0 && getEffectiveExpirationDiscount(it).pct > 0;
});
const discItems = reprintAll ? allDiscItems : pendingItems;
if (discItems.length === 0) {
showInfo(isEs
? 'No hay etiquetas nuevas pendientes por imprimir.'
: 'No new or updated labels need printing right now.');
return;
}

hydrateMissingExpirationPricesFromCache();
const stillMissingPrices = discItems.filter(it => !(Number(it.unitPrice) > 0));

// If any items lack a retail Price and Auphan catalog isn't loaded yet, fetch Auphan prices first!
if (stillMissingPrices.length > 0 && !skipAuphanLookup && (!Array.isArray(auphanCatalogCache) || auphanCatalogCache.length === 0) && typeof fetchAuphanCatalogIfNeeded === 'function') {
showTopToast({
title: isEs ? 'Buscando Precios en Auphan…' : 'Checking Auphan Retail Prices…',
message: isEs ? 'Obteniendo precios regulares para calcular DPrice…' : 'Looking up regular prices so DPrice calculates automatically…',
variant: 'ordered',
durationMs: 2200
});
fetchAuphanCatalogIfNeeded(() => {
generateDiscountLabelsSheet(reprintAll, true);
});
return;
}

// If any items still need a regular retail Price, open a quick 1-step price confirmation modal
if (stillMissingPrices.length > 0) {
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `
<div style="font-size:11.5px; color:var(--text-muted); margin-bottom:9px;">
${isEs
? 'Ingresa el precio regular ($) de los productos sin precio para calcular el precio con descuento (DPrice) en el archivo LABELS:'
: 'Enter the regular retail price ($) below so DPrice is calculated accurately in your LABELS print sheet:'}
</div>
<div style="display:flex; flex-direction:column; gap:7px; max-height:290px; overflow-y:auto;">
${stillMissingPrices.map(it => {
const pct = getEffectiveExpirationDiscount(it).pct;
return `
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:7px 9px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px;">
<div style="min-width:0; flex:1;">
<div style="font-size:12.5px; font-weight:700; color:var(--text-main);">${escapeCashOutHtml(it.product)}</div>
<div style="font-size:10.5px; color:var(--amber-zone); font-weight:700;">${pct}% OFF</div>
</div>
<div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
<span style="font-size:12px; color:var(--text-muted); font-weight:800;">$</span>
<input type="number" step="0.01" min="0" inputmode="decimal" data-price-item-id="${it.id}" data-disc-pct="${pct}" placeholder="0.00" style="width:76px; background:var(--bg-layer-2); color:var(--text-main); border:1px solid var(--card-border); border-radius:7px; padding:6px 7px; font-size:13px; font-weight:800; text-align:right;" oninput="const dp=calcDiscountedPrice(this.value, ${pct}); const lbl=document.getElementById('dp-prev-${it.id}'); if(lbl) lbl.innerText = dp > 0 ? '→ $' + dp.toFixed(2) : '';">
<span id="dp-prev-${it.id}" style="font-size:11.5px; font-weight:800; color:var(--green-zone); min-width:54px;"></span>
</div>
</div>
`;
}).join('')}
</div>
`;
}
showModal({
title: isEs ? 'Confirmar Precios para Etiquetas' : 'Confirm Retail Prices for Labels',
text: '',
type: 'custom-editor',
wide: true,
showCancel: true,
confirmLabel: isEs ? 'Generar Archivo LABELS ✓' : 'Generate LABELS CSV ✓',
onConfirm: () => {
document.querySelectorAll('#modal-editor-container input[data-price-item-id]').forEach(inp => {
const id = inp.getAttribute('data-price-item-id');
const val = parseFloat(String(inp.value || '').replace(/[^0-9.]/g, ''));
const target = (expirationItems || []).find(x => x.id === id);
if (target && !isNaN(val) && val >= 0) {
target.unitPrice = Math.round(val * 100) / 100;
target.updatedAt = Date.now();
}
});
saveExpirationProtectedVault();
saveSombrerosState();
finalizeAndDownloadDiscountLabelsCsv(discItems, reprintAll);
}
});
return;
}

finalizeAndDownloadDiscountLabelsCsv(discItems, reprintAll);
}
function logAreaInspectionComplete(areaId) {
const todayKey = getLocalDateKey();
const foundInput = document.getElementById('exp-area-found-' + areaId.replace(/\s+/g, '_'));
const noteInput = document.getElementById('exp-area-note-' + areaId.replace(/\s+/g, '_'));
const foundCount = Math.max(0, Math.floor(Number(foundInput ? foundInput.value : 0) || 0));
const notes = (noteInput ? noteInput.value : '').trim();
expirationInspections.unshift({
id: 'insp_' + Date.now(),
date: todayKey,
area: areaId,
staff: currentLoggedInUser || 'Staff',
foundCount,
notes
});
if (expirationInspections.length > 80) expirationInspections = expirationInspections.slice(0, 80);
saveExpirationProtectedVault();
saveSombrerosState();
renderExpirationAreasWorkspace();
showTopToast({
title: `${areaId} Inspected`,
message: `Logged by ${currentLoggedInUser || 'Staff'} (${foundCount} expiring item(s) found).`,
variant: 'procedure',
durationMs: 2800
});
}
function renderExpirationAreasWorkspace() {
const box = document.getElementById('exp-areas-workspace');
if (!box) return;
const isEs = currentLang === 'es';
const cardsHtml = EXPIRATION_STORE_AREAS.map(a => {
const lastInsp = (expirationInspections || []).find(i => i.area === a.id);
const safeId = a.id.replace(/\s+/g, '_');
return `
<div class="exp-area-card" style="border-left:3.5px solid ${lastInsp ? 'var(--brand-teal)' : 'var(--amber-zone)'};">
<div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
<div>
<div style="font-size:14px; font-weight:800; color:var(--text-main);">${isEs ? a.nameEs : a.nameEn}</div>
<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
${isEs ? 'Frecuencia:' : 'Schedule:'} <strong>${isEs ? a.dayEs : a.dayEn}</strong> •
${lastInsp
? `${isEs ? 'Última revisión:' : 'Last checked:'} <strong style="color:var(--green-zone);">${escapeCashOutHtml(lastInsp.date)}</strong> (${escapeCashOutHtml(lastInsp.staff)})`
: `<span style="color:var(--amber-zone); font-weight:700;">${isEs ? 'Sin revisión registrada' : 'Not inspected yet'}</span>`}
</div>
</div>
<button type="button" onclick="openAddExpirationItemModal('${a.id}')" class="co-subtle-toggle-btn active-chip">＋ ${isEs ? 'Agregar' : 'Log Item'}</button>
</div>
<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
<input type="number" min="0" inputmode="numeric" id="exp-area-found-${safeId}" placeholder="# found" style="width:82px; background:var(--bg-dark); color:var(--text-main); border:1px solid var(--card-border); border-radius:8px; padding:6px 8px; font-size:12px; font-weight:700; text-align:center;">
<input type="text" id="exp-area-note-${safeId}" placeholder="${isEs ? 'Comentario (opcional)...' : 'Note (optional)...'}" style="flex:1; min-width:140px; background:var(--bg-dark); color:var(--text-main); border:1px solid var(--card-border); border-radius:8px; padding:6px 9px; font-size:12px;">
<button type="button" onclick="logAreaInspectionComplete('${a.id}')" class="btn btn-green" style="flex:none; padding:7px 13px; font-size:11.5px;">${isEs ? 'Registrar' : 'Log Check'}</button>
</div>
</div>
`;
}).join('');
const recentLogsHtml = (expirationInspections || []).slice(0, 10).map(l => `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:8px 10px; border-bottom:1px solid var(--separator-color); font-size:12px;">
<div><strong>${escapeCashOutHtml(l.date)}</strong> • <span style="color:var(--brand-teal); font-weight:800;">${escapeCashOutHtml(l.area)}</span> (${escapeCashOutHtml(l.staff)})</div>
<div style="color:var(--text-muted);">${l.foundCount} ${isEs ? 'identificados' : 'found'}${l.notes ? ' — ' + escapeCashOutHtml(l.notes) : ''}</div>
</div>
      `).join('');
box.innerHTML = `
${cardsHtml}
<div class="section-title">${isEs ? 'Historial de Inspecciones' : 'Recent Floor Inspection Log'}</div>
<div class="history-card" style="padding:6px 12px;">
${recentLogsHtml || `<div style="padding:10px; font-size:12px; color:var(--text-muted);">No inspections logged yet.</div>`}
</div>
`;
}
function exportExpirationFullCsv() {
const csvEsc = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
const headers = ['Inspection Date', 'Area', 'Product', 'Regular Price', 'DPrice', 'Discount %', 'Shelf-Life Profile', 'Barcode', 'Expiring Batch Original', 'Expiring Batch Remaining', 'Expiration Date', 'Days Left', 'Stickered At %', 'Status', 'Expired Qty', 'Last Reviewed By', 'Last Reviewed Date'];
const rows = [headers.map(csvEsc).join(',')];
(expirationItems || []).forEach(it => {
const effPct = getEffectiveExpirationDiscount(it).pct;
const regP = Number(it.unitPrice) || 0;
const discP = calcDiscountedPrice(regP, effPct);
rows.push([
it.inspectionDate, it.area, it.product, regP > 0 ? regP.toFixed(2) : '', regP > 0 ? discP.toFixed(2) : '', effPct + '%', getItemShelfProfile(it), it.barcode || '', it.qtyOriginal,
it.qtyRemaining != null ? it.qtyRemaining : it.qtyOriginal,
it.expiryDate, getDaysUntilExpiry(it.expiryDate),
it.tagged ? (it.taggedPct || effPct) + '%' : 'No',
it.status || 'active', it.qtyExpired || 0,
it.lastReviewedBy || '', it.lastReviewedDate || ''
].map(csvEsc).join(','));
});
const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = `Sombreros_Caducidades_${getLocalDateKey()}.csv`;
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
URL.revokeObjectURL(url);
}
setInterval(function() {
if (purgeCompletedAdminRequestsPastMidnight()) {
saveSombrerosState();
refreshAllAdminRequestViews();
}
}, 30000);

// =========================================================================
// DATABASE-GRADE IMMUTABLE WRITE-AHEAD LOG (WAL), OFFLINE RETRY QUEUE
// & PERMANENT AUDIT VAULT VIEW
// =========================================================================
const SOMBREROS_WAL_PENDING_KEY = 'sombreros_wal_pending_v1';
const SOMBREROS_WAL_MIRROR_KEY = 'sombreros_wal_mirror_v1';
let walFlushInFlight = false;
let auditVaultCloudItems = [];
let auditVaultTotalCloudRows = 0;
let auditVaultHealthData = null;
let auditVaultModuleFilter = 'all';

function readWalPendingQueue() {
try {
const raw = safeStorageGet(SOMBREROS_WAL_PENDING_KEY, '');
const arr = raw ? JSON.parse(raw) : [];
return Array.isArray(arr) ? arr : [];
} catch (e) { return []; }
}

function writeWalPendingQueue(arr) {
try {
safeStorageSet(SOMBREROS_WAL_PENDING_KEY, JSON.stringify((arr || []).slice(-200)));
} catch (e) {}
}

function readWalLocalMirror() {
try {
const raw = safeStorageGet(SOMBREROS_WAL_MIRROR_KEY, '');
const arr = raw ? JSON.parse(raw) : [];
return Array.isArray(arr) ? arr : [];
} catch (e) { return []; }
}

function appendToWalLocalMirror(ev) {
try {
const arr = readWalLocalMirror();
arr.unshift({
eventId: ev.eventId,
recordedIso: ev.recordedIso,
dateKey: ev.dateKey,
time: ev.time,
staff: ev.staff,
role: ev.role,
module: ev.module,
action: ev.action,
summary: ev.summary,
rawJson: JSON.stringify(ev.payload !== undefined ? ev.payload : ev),
checksum: 'local'
});
safeStorageSet(SOMBREROS_WAL_MIRROR_KEY, JSON.stringify(arr.slice(0, 200)));
} catch (e) {}
}

function recordImmutableManualEntry(moduleName, actionName, summaryText, payloadObj) {
if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) return null;
const now = new Date();
const ev = {
eventId: 'ev_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
recordedIso: now.toISOString(),
dateKey: getLocalDateKey(now),
time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
staff: currentLoggedInUser || 'Staff',
role: getUserRoleType(currentLoggedInUser),
module: String(moduleName || 'general'),
action: String(actionName || 'manual_entry'),
summary: String(summaryText || '').slice(0, 500),
payload: payloadObj !== undefined ? payloadObj : {}
};
const q = readWalPendingQueue();
q.push(ev);
writeWalPendingQueue(q);
appendToWalLocalMirror(ev);
flushWalPendingQueue(false);
return ev.eventId;
}

function flushWalPendingQueue(showToastOnDone) {
if (walFlushInFlight) return;
const pending = readWalPendingQueue();
if (pending.length === 0) {
if (showToastOnDone) {
showTopToast({ title: 'Database Synced', message: 'All manual entries are permanently saved in Google Sheets.', variant: 'ordered', durationMs: 2600 });
}
return;
}
const batch = pending.slice(0, 20);
const onBatchSuccess = (res) => {
walFlushInFlight = false;
if (res && Array.isArray(res.savedIds) && res.savedIds.length > 0) {
const savedSet = {};
res.savedIds.forEach(id => { savedSet[String(id)] = true; });
const remaining = readWalPendingQueue().filter(item => !savedSet[String(item.eventId)]);
writeWalPendingQueue(remaining);
if (document.getElementById('view-audit-vault') && document.getElementById('view-audit-vault').classList.contains('active')) {
loadAuditVaultFromCloud(false);
}
if (remaining.length > 0) {
setTimeout(() => flushWalPendingQueue(false), 600);
} else if (showToastOnDone) {
showTopToast({ title: 'Vault Synced', message: 'Synced ' + res.savedIds.length + ' queued manual entries to Immutable_Input_Log.', variant: 'ordered', durationMs: 2800 });
}
}
};
const onBatchFail = (err) => {
walFlushInFlight = false;
console.warn('WAL flush deferred (will retry automatically):', err);
};

if (isRunningInsideGoogleAppsScript()) {
walFlushInFlight = true;
try {
google.script.run
.withSuccessHandler(onBatchSuccess)
.withFailureHandler(onBatchFail)
.appendImmutableInputBatch(batch);
} catch (e) {
walFlushInFlight = false;
}
} else if (cloudWebAppUrl) {
walFlushInFlight = true;
fetch(cloudWebAppUrl, {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify({ action: 'appendImmutableBatch', events: batch })
})
.then(r => r.json())
.then(onBatchSuccess)
.catch(onBatchFail);
}
}

setInterval(() => {
if (readWalPendingQueue().length > 0) {
flushWalPendingQueue(false);
}
}, 25000);

window.addEventListener('online', () => {
flushWalPendingQueue(false);
});

function setAuditVaultModuleFilter(modKey) {
auditVaultModuleFilter = modKey || 'all';
renderAuditVaultModulePills();
renderAuditVaultListOnly();
}

function renderAuditVaultModulePills() {
const el = document.getElementById('audit-vault-module-pills');
if (!el) return;
const mods = [
{ k: 'all', lbl: 'All' },
{ k: 'stock_counts', lbl: 'Stock Counts' },
{ k: 'orders', lbl: 'Orders' },
{ k: 'cashout', lbl: 'Cash-Outs' },
{ k: 'checklists', lbl: 'Checklists' },
{ k: 'expiration', lbl: 'Expiration' },
{ k: 'schedule', lbl: 'Schedule' },
{ k: 'team', lbl: 'Team' }
];
el.innerHTML = mods.map(m => {
const act = auditVaultModuleFilter === m.k;
const st = act ? 'background:var(--bg-layer-3); border-color:var(--text-main); color:var(--text-main); font-weight:800;' : '';
return '<button type="button" class="co-subtle-toggle-btn" style="' + st + '" onclick="setAuditVaultModuleFilter(\'' + m.k + '\')">' + m.lbl + '</button>';
}).join('');
}

function renderAuditVaultHealthStrip() {
const strip = document.getElementById('audit-vault-health-strip');
if (!strip) return;
const pendingCount = readWalPendingQueue().length;
const h = auditVaultHealthData;
const counts = (h && h.counts) ? h.counts : null;
const pendingBadge = pendingCount > 0
? '<button type="button" onclick="flushWalPendingQueue(true)" class="co-subtle-toggle-btn warn-chip">! ' + pendingCount + ' Pending Offline — Retry Now</button>'
: '<span style="font-size:11px; font-weight:700; color:var(--green-zone);">✓ 0 Pending Offline</span>';

const linksHtml = (h && h.ok)
? '<div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:8px;">'
+ (h.backupsFolderUrl ? '<a href="' + escapeCashOutHtml(h.backupsFolderUrl) + '" target="_blank" rel="noopener" class="co-subtle-toggle-btn" style="text-decoration:none;">Drive Backups Folder ↗</a>' : '')
+ (h.spreadsheetUrl ? '<a href="' + escapeCashOutHtml(h.spreadsheetUrl) + '" target="_blank" rel="noopener" class="co-subtle-toggle-btn" style="text-decoration:none;">Open Master Google Sheet ↗</a>' : '')
+ (h.lastBackupUrl ? '<a href="' + escapeCashOutHtml(h.lastBackupUrl) + '" target="_blank" rel="noopener" class="co-subtle-toggle-btn" style="text-decoration:none;">Latest JSON Snapshot ↗</a>' : '')
+ '</div>'
: '';

const statsGrid = counts
? '<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:8px; margin-top:10px;">'
+ '<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px;"><div style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Immutable Log</div><div style="font-size:17px; font-weight:800; color:var(--text-main);">' + counts.immutableEvents + '</div></div>'
+ '<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px;"><div style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Kitchen Counts</div><div style="font-size:17px; font-weight:800; color:var(--text-main);">' + counts.kitchenCounts + '</div></div>'
+ '<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px;"><div style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Orders Log</div><div style="font-size:17px; font-weight:800; color:var(--text-main);">' + counts.ordersLog + '</div></div>'
+ '<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px;"><div style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Cash-Outs</div><div style="font-size:17px; font-weight:800; color:var(--text-main);">' + counts.cashOuts + '</div></div>'
+ '<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px;"><div style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Drive Backups</div><div style="font-size:17px; font-weight:800; color:var(--text-main);">' + counts.stateBackups + '</div></div>'
+ '</div>'
: '<div style="font-size:11.5px; color:var(--text-muted); margin-top:6px;">Connect to Google Apps Script (Code-v135.js) to see live sheet table counts &amp; Drive backup links.</div>';

strip.innerHTML = '<div class="history-card" style="padding:13px 15px; margin-bottom:0;">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">'
+ '<div style="font-size:12.5px; font-weight:700; color:var(--text-main);">Database Health &amp; Redundancy' + (h && h.lastBackupDate ? (' <span style="font-weight:500; color:var(--text-muted);">· Last backup: ' + escapeCashOutHtml(h.lastBackupDate) + '</span>') : '') + '</div>'
+ pendingBadge
+ '</div>'
+ statsGrid
+ linksHtml
+ '</div>';
}

function getMergedAuditVaultItems() {
const map = {};
const add = (it) => {
if (!it || !it.eventId) return;
if (!map[it.eventId] || (it.checksum && it.checksum !== 'local')) {
map[it.eventId] = it;
}
};
readWalLocalMirror().forEach(add);
(auditVaultCloudItems || []).forEach(add);
return Object.values(map).sort((a, b) => String(b.recordedIso || b.dateKey || '').localeCompare(String(a.recordedIso || a.dateKey || '')));
}

function renderAuditVaultListOnly() {
const listEl = document.getElementById('audit-vault-list');
if (!listEl) return;
const q = String((document.getElementById('audit-vault-search') && document.getElementById('audit-vault-search').value) || '').trim().toLowerCase();
const pendingSet = {};
readWalPendingQueue().forEach(p => { pendingSet[p.eventId] = true; });

const items = getMergedAuditVaultItems().filter(it => {
if (auditVaultModuleFilter !== 'all' && String(it.module || '').toLowerCase() !== auditVaultModuleFilter) return false;
if (!q) return true;
const hay = ((it.dateKey || '') + ' ' + (it.staff || '') + ' ' + (it.module || '') + ' ' + (it.action || '') + ' ' + (it.summary || '')).toLowerCase();
return hay.indexOf(q) !== -1;
});

if (items.length === 0) {
listEl.innerHTML = '<div class="history-card" style="padding:18px; text-align:center; font-size:12.5px; color:var(--text-muted);">No immutable log entries match this filter yet. Every stock count, order, cash-out, checklist, and expiration entry will be permanently recorded here.</div>';
return;
}

listEl.innerHTML = items.map((it, idx) => {
const isPend = Boolean(pendingSet[it.eventId]);
const syncTag = isPend
? '<span style="font-size:10px; font-weight:800; color:var(--amber-zone); border:1px solid rgba(245,158,11,0.45); padding:1px 7px; border-radius:999px;">Queued Offline</span>'
: '<span style="font-size:10px; font-weight:700; color:var(--text-muted); background:var(--bg-layer-2); border:1px solid var(--card-border); padding:1px 7px; border-radius:999px;">Locked · #' + escapeCashOutHtml(it.checksum || 'saved') + '</span>';
const rawPreview = String(it.rawJson || '');
const detId = 'vault-raw-' + idx;
return '<div class="history-card" style="padding:12px 14px; margin-bottom:8px;">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:4px;">'
+ '<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">'
+ '<span style="font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.05em; color:var(--text-secondary); background:var(--bg-layer-2); border:1px solid var(--card-border); padding:2px 7px; border-radius:6px;">' + escapeCashOutHtml(it.module || 'general') + '</span>'
+ '<strong style="font-size:12.5px; color:var(--text-main);">' + escapeCashOutHtml(it.staff || 'Staff') + '</strong>'
+ '<span style="font-size:11px; color:var(--text-muted);">' + escapeCashOutHtml(it.dateKey || '') + ' · ' + escapeCashOutHtml(it.time || '') + '</span>'
+ '</div>'
+ syncTag
+ '</div>'
+ '<div style="font-size:12.5px; color:var(--text-main); line-height:1.4;">' + escapeCashOutHtml(it.summary || it.action || '') + '</div>'
+ (rawPreview ? '<div style="margin-top:6px;"><button type="button" onclick="const el=document.getElementById(\'' + detId + '\'); if(el) el.style.display = el.style.display === \'none\' ? \'block\' : \'none\';" style="background:none; border:none; color:var(--text-muted); font-size:10.5px; font-weight:700; cursor:pointer; text-decoration:underline;">Inspect Raw Record ▾</button><pre id="' + detId + '" style="display:none; margin-top:6px; padding:8px 10px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:8px; font-size:10.5px; color:var(--text-secondary); white-space:pre-wrap; word-break:break-word; max-height:180px; overflow-y:auto;">' + escapeCashOutHtml(rawPreview) + '</pre></div>' : '')
+ '</div>';
}).join('');
}

function loadAuditVaultFromCloud(showToast) {
flushWalPendingQueue(false);
const handleLog = (res) => {
if (res && res.ok && Array.isArray(res.items)) {
auditVaultCloudItems = res.items;
auditVaultTotalCloudRows = Number(res.totalRows || res.items.length);
renderAuditVaultListOnly();
if (showToast) {
showTopToast({ title: 'Log Loaded', message: 'Loaded ' + res.items.length + ' permanent entries from Google Sheets.', variant: 'ordered', durationMs: 2400 });
}
}
};
const handleHealth = (res) => {
if (res && res.ok) {
auditVaultHealthData = res;
renderAuditVaultHealthStrip();
}
};
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run.withSuccessHandler(handleLog).getImmutableInputLog(250, '');
google.script.run.withSuccessHandler(handleHealth).getSombrerosDatabaseHealth();
} catch (e) {}
} else if (cloudWebAppUrl) {
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(cloudWebAppUrl + sep + 'action=getImmutableLog&limit=250&t=' + Date.now()).then(r => r.json()).then(handleLog).catch(() => {});
fetch(cloudWebAppUrl + sep + 'action=getDatabaseHealth&t=' + Date.now()).then(r => r.json()).then(handleHealth).catch(() => {});
}
}

function runManualDatabaseBackupNow() {
const onDone = (res) => {
if (res && res.ok) {
showTopToast({
title: 'Full Drive Backup Saved',
message: 'Complete ' + (res.sizeKb || '') + ' KB JSON snapshot saved to Sombreros_Database_Backups (#' + (res.checksum || 'ok') + ').',
variant: 'ordered',
durationMs: 4200
});
loadAuditVaultFromCloud(false);
} else {
showInfo('Could not create Drive backup: ' + ((res && res.error) || 'Check Code-v135.js deployment.'));
}
};
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run
.withSuccessHandler(onDone)
.withFailureHandler(err => showInfo('Backup failed: ' + err))
.runNightlyBackupAndAudit('Manual Admin Backup (' + (currentLoggedInUser || 'Admin') + ')');
} catch (e) {}
} else if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify({ action: 'runNightlyBackupNow' })
}).then(r => r.json()).then(onDone).catch(err => showInfo('Backup error: ' + err));
} else {
showInfo('Run inside the deployed Google Apps Script Web App to save full Drive JSON backups.');
}
}

function exportImmutableLogCsv() {
const items = getMergedAuditVaultItems();
if (items.length === 0) {
showInfo('No immutable log entries to export yet.');
return;
}
const esc = (v) => '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"';
const rows = [['Event ID', 'Date', 'Time', 'Staff', 'Role', 'Module', 'Action', 'Summary', 'Checksum', 'Recorded ISO'].map(esc).join(',')];
items.forEach(it => {
rows.push([it.eventId, it.dateKey, it.time, it.staff, it.role, it.module, it.action, it.summary, it.checksum, it.recordedIso].map(esc).join(','));
});
const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = 'Sombreros_Permanent_Input_Log_' + getLocalDateKey() + '.csv';
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
URL.revokeObjectURL(url);
}

function renderAuditVaultView() {
renderAuditVaultModulePills();
renderAuditVaultHealthStrip();
renderAuditVaultListOnly();
loadAuditVaultFromCloud(false);
}

(function initNotifPullGesture() {
const tab = document.getElementById('notif-pull-tab');
if (tab) {
let sy = 0;
tab.addEventListener('touchstart', (e) => { if (e.touches && e.touches[0]) sy = e.touches[0].clientY; }, { passive: true });
tab.addEventListener('touchend', (e) => {
if (e.changedTouches && e.changedTouches[0] && (e.changedTouches[0].clientY - sy) > 22) {
toggleNotificationShade(true);
}
}, { passive: true });
}
const panel = document.getElementById('notif-shade-panel');
if (panel) {
let psy = 0;
panel.addEventListener('touchstart', (e) => { if (e.touches && e.touches[0]) psy = e.touches[0].clientY; }, { passive: true });
panel.addEventListener('touchend', (e) => {
if (e.changedTouches && e.changedTouches[0] && (psy - e.changedTouches[0].clientY) > 55) {
const listEl = document.getElementById('notif-shade-list');
if (!listEl || listEl.scrollTop <= 0) toggleNotificationShade(false);
}
}, { passive: true });
}
setTimeout(() => flushWalPendingQueue(false), 2500);
})();


// =========================================================================
// AUTHORITATIVE ORDER TRACKER RECONCILIATION & DUPLICATE REQUEST PULL-DOWN
// =========================================================================
function reconcileActiveOrderTrackersFromSessions() {
const nextRecent = {};
const openNormSet = {};
const sessions = Array.isArray(sessionHistory) ? sessionHistory : [];

sessions.forEach((s, sIdx) => {
if (!s || !s.items || typeof s.items !== 'object') return;
const st = String(s.orderStatus || 'requested');
if (st === 'received' || st === 'cancelled' || st === 'synced') return;
Object.keys(s.items).forEach(k => {
const it = s.items[k];
if (!it || typeof it !== 'object') return;
const ordQty = Number(it.qty || 0);
const recQty = Number(it.receivedQty || 0);
const rem = ordQty - recQty;
if (ordQty <= 0 || rem <= 0) return;
const itemStatus = (it.itemStatus === 'ordered' || it.itemStatus === 'self_buy' || st === 'ordered') ? 'ordered' : (st === 'partial' ? 'partial' : 'requested');
nextRecent[k] = {
time: (s.dateKey ? (formatShortDateAxisLabel(s.dateKey) + ', ') : '') + (s.time || ''),
dateKey: s.dateKey || '',
rawTime: s.time || '',
staff: s.staff || 'Staff',
status: itemStatus,
qty: rem,
unit: it.unit || 'Units',
sessionIdx: sIdx,
sessionId: s.id || ''
};
const nk = normalizeOrderItemKeyForDup(k);
if (nk) openNormSet[nk] = true;
});
});

recentlyOrderedItems = nextRecent;

// Clean singleUseOrderedTracker: remove anything whose sessions are all received/cancelled
const cleanedSu = {};
Object.keys(singleUseOrderedTracker || {}).forEach(k => {
const nk = normalizeOrderItemKeyForDup(k);
if (nextRecent[k] || (nk && openNormSet[nk])) {
cleanedSu[k] = singleUseOrderedTracker[k];
if (nextRecent[k]) {
cleanedSu[k].status = nextRecent[k].status;
cleanedSu[k].qty = nextRecent[k].qty;
}
}
});
singleUseOrderedTracker = cleanedSu;

// Re-enable auto-order toggles on cleared single-use items
['foh-single', 'boh-single'].forEach(dKey => {
(departmentCatalogs[dKey] || []).forEach(catItem => {
const nk = normalizeOrderItemKeyForDup(catItem.name);
if (!nextRecent[catItem.name] && !(nk && openNormSet[nk])) {
if (singleUseAutoOrderToggles[catItem.id] === false && catItem.stock <= catItem.par) {
singleUseAutoOrderToggles[catItem.id] = true;
}
}
});
});

// Rebuild meatOrderedInSession cleanly from open sessions
const nextMeat = {};
(proteins || []).forEach(p => {
if (!p.defaultOrder || !p.defaultOrder.item) return;
const found = findActiveOpenOrderForItem(p.defaultOrder.item);
if (found) {
nextMeat[p.id] = { time: found.time || found.dateKey, staff: found.staff, status: found.status };
}
});
meatOrderedInSession = nextMeat;
}

function findActiveOpenOrderForItem(itemName) {
if (!itemName) return null;
const targetNorm = normalizeOrderItemKeyForDup(itemName);
const sessions = Array.isArray(sessionHistory) ? sessionHistory : [];
for (let i = sessions.length - 1; i >= 0; i--) {
const s = sessions[i];
if (!s || !s.items || typeof s.items !== 'object') continue;
const st = String(s.orderStatus || 'requested');
if (st === 'received' || st === 'cancelled' || st === 'synced') continue;
const keys = Object.keys(s.items);
for (let j = 0; j < keys.length; j++) {
const k = keys[j];
const it = s.items[k];
if (!it || typeof it !== 'object') continue;
const ordQty = Number(it.qty || 0);
const recQty = Number(it.receivedQty || 0);
const rem = ordQty - recQty;
if (ordQty <= 0 || rem <= 0) continue;
if (k === itemName || (targetNorm && normalizeOrderItemKeyForDup(k) === targetNorm)) {
const itemStatus = (it.itemStatus === 'ordered' || it.itemStatus === 'self_buy' || st === 'ordered') ? 'ordered' : (st === 'partial' ? 'partial' : 'requested');
return {
sessionIdx: i,
session: s,
itemKey: k,
item: it,
qty: ordQty,
remainingQty: rem,
unit: it.unit || 'Units',
status: itemStatus,
staff: s.staff || 'Staff',
dateKey: s.dateKey || '',
time: s.time || '',
createdAt: s.createdAt || 0
};
}
}
}
return null;
}

function formatFriendlyRequestDay(dateKey, timeStr) {
if (!dateKey) return timeStr || 'Today';
const todayKey = getLocalDateKey();
const yest = new Date();
yest.setDate(yest.getDate() - 1);
const yestKey = getLocalDateKey(yest);
const parts = String(dateKey).split('-');
let niceDate = dateKey;
if (parts.length === 3) {
const dObj = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
if (!isNaN(dObj.getTime())) {
niceDate = dObj.toLocaleDateString(currentLang === 'es' ? 'es-MX' : 'en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
}
let dayPrefix = niceDate;
if (dateKey === todayKey) {
dayPrefix = (currentLang === 'es' ? 'Hoy (' : 'Today (') + niceDate + ')';
} else if (dateKey === yestKey) {
dayPrefix = (currentLang === 'es' ? 'Ayer (' : 'Yesterday (') + niceDate + ')';
}
return dayPrefix + (timeStr ? (' · ' + timeStr) : '');
}

function refreshAllOrderingViewsUI() {
renderHomeDashboard();
if (document.getElementById('view-history') && document.getElementById('view-history').classList.contains('active')) renderHistoryView();
if (document.getElementById('view-foh-veggies') && document.getElementById('view-foh-veggies').classList.contains('active')) renderDepartmentOrderView('foh-veggies');
if (document.getElementById('view-foh-single') && document.getElementById('view-foh-single').classList.contains('active')) {
renderSingleUseAuditList('foh-single');
renderDepartmentOrderView('foh-single');
}
if (document.getElementById('view-boh-single') && document.getElementById('view-boh-single').classList.contains('active')) {
renderSingleUseAuditList('boh-single');
renderDepartmentOrderView('boh-single');
}
if (document.getElementById('view-order') && document.getElementById('view-order').classList.contains('active')) {
highlightKitchenOrderedButtons();
}
if (document.getElementById('view-count') && document.getElementById('view-count').classList.contains('active')) {
initCount();
}
if (typeof renderAdminCommandCenter === 'function' && isAdminUser(currentLoggedInUser)) {
try { renderAdminCommandCenter(); } catch (e) {}
}
}

window._dupReqSeparateCallback = null;

function dismissAlreadyRequestedBanner() {
const el = document.querySelector('#top-toast-container [data-alert-id="dup-item-interactive"]');
if (el && el.parentNode) el.parentNode.removeChild(el);
}

function stepDupReqBannerQty(delta) {
const inp = document.getElementById('dup-req-qty-inp');
if (!inp) return;
const cur = Math.max(1, Number(inp.value || 1));
inp.value = String(Math.max(1, cur + delta));
}

function updateOpenOrderItemQuantity(sessionIdx, encodedItemKey) {
const itemKey = decodeURIComponent(encodedItemKey);
const session = sessionHistory[sessionIdx];
if (!session || !session.items || !session.items[itemKey]) {
dismissAlreadyRequestedBanner();
return;
}
const inp = document.getElementById('dup-req-qty-inp');
const newQty = Math.max(1, Number(inp ? inp.value : session.items[itemKey].qty) || 1);
const oldQty = Number(session.items[itemKey].qty || 1);
const unitLbl = session.items[itemKey].unit || 'Units';
session.items[itemKey].qty = newQty;
session.updatedAt = Date.now();
session.lastEditedBy = currentLoggedInUser || 'Staff';
reconcileActiveOrderTrackersFromSessions();
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('orders', 'order_item_qty_edited', tItem(itemKey) + ': ' + oldQty + ' -> ' + newQty + ' ' + unitLbl + ' (Order #' + (sessionIdx + 1) + ')', {
sessionId: session.id,
itemKey: itemKey,
oldQty: oldQty,
newQty: newQty,
unit: unitLbl
});
}
saveSombrerosState(true);
dismissAlreadyRequestedBanner();
refreshAllOrderingViewsUI();
showTopToast({
title: currentLang === 'es' ? '✓ Cantidad Actualizada' : '✓ Request Updated',
message: currentLang === 'es'
? `${tItem(itemKey)} actualizado a ${formatOrderQtyTotalLabel(newQty, unitLbl)}.`
: `${tItem(itemKey)} updated to ${formatOrderQtyTotalLabel(newQty, unitLbl)}.`,
variant: 'ordered',
durationMs: 3200
});
}

function cancelOpenOrderItemRequest(sessionIdx, encodedItemKey) {
const itemKey = decodeURIComponent(encodedItemKey);
const session = sessionHistory[sessionIdx];
if (!session || !session.items || !session.items[itemKey]) {
dismissAlreadyRequestedBanner();
return;
}
const removedEntry = session.items[itemKey];
delete session.items[itemKey];
const remainingKeys = Object.keys(session.items);
if (remainingKeys.length === 0) {
session.orderStatus = 'cancelled';
session.cancelledBy = currentLoggedInUser || 'Staff';
}
session.updatedAt = Date.now();
reconcileActiveOrderTrackersFromSessions();
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('orders', 'order_item_cancelled', 'Cancelled ' + tItem(itemKey) + ' (' + (removedEntry.qty || 1) + ' ' + (removedEntry.unit || '') + ') from Order #' + (sessionIdx + 1), {
sessionId: session.id,
itemKey: itemKey,
removedEntry: removedEntry,
orderCancelledCompletely: remainingKeys.length === 0
});
}
saveSombrerosState(true);
dismissAlreadyRequestedBanner();
refreshAllOrderingViewsUI();
showTopToast({
title: currentLang === 'es' ? 'Solicitud Cancelada' : 'Request Cancelled',
message: currentLang === 'es'
? `Se canceló la solicitud de ${tItem(itemKey)}. Ya puedes pedirlo de nuevo si es necesario.`
: `Cancelled the open request for ${tItem(itemKey)}. It is now cleared.`,
variant: 'amber',
durationMs: 3200
});
}

function proceedSeparateOrderFromDupBanner() {
const cb = window._dupReqSeparateCallback;
window._dupReqSeparateCallback = null;
dismissAlreadyRequestedBanner();
if (typeof cb === 'function') cb();
}

function showAlreadyRequestedBanner(itemName, onOrderSeparateCallback) {
const info = findActiveOpenOrderForItem(itemName);
if (!info) return false;
const container = document.getElementById('top-toast-container');
if (!container) return false;
dismissAlreadyRequestedBanner();
window._dupReqSeparateCallback = onOrderSeparateCallback || null;

const isOrdered = info.status === 'ordered';
const card = document.createElement('div');
card.className = 'top-toast-card ' + (isOrdered ? 'toast-ordered' : 'toast-amber');
card.setAttribute('data-alert-id', 'dup-item-interactive');

const whenTxt = formatFriendlyRequestDay(info.dateKey, info.time);
const qtyLabel = formatOrderQtyTotalLabel(info.qty, info.unit);
const encKey = encodeURIComponent(info.itemKey);
const statusTitle = isOrdered
? (currentLang === 'es' ? 'YA PEDIDO AL PROVEEDOR' : 'ALREADY ORDERED')
: (currentLang === 'es' ? 'ALGUIEN YA SOLICITÓ ESTO' : 'ALREADY REQUESTED');
const accentCol = isOrdered ? '#38BDF8' : 'var(--amber-zone)';

card.innerHTML = ''
+ '<div style="flex:1; min-width:0;">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:4px;">'
+ '<span style="font-size:11.5px; font-weight:900; text-transform:uppercase; letter-spacing:0.06em; color:' + accentCol + ';">' + statusTitle + '</span>'
+ '<button type="button" class="top-toast-close" style="width:28px; height:28px; font-size:13px;" onclick="dismissAlreadyRequestedBanner()" aria-label="Close">✕</button>'
+ '</div>'
+ '<div style="font-size:15px; font-weight:800; color:var(--text-main); margin-bottom:3px;">' + escapeCashOutHtml(tItem(info.itemKey)) + ' — <span style="color:' + accentCol + ';">' + escapeCashOutHtml(qtyLabel) + '</span></div>'
+ '<div style="font-size:12px; color:var(--text-secondary); margin-bottom:10px; line-height:1.35;">'
+ (currentLang === 'es' ? 'Solicitado por ' : 'Requested by ') + '<strong>' + escapeCashOutHtml(info.staff) + '</strong> · ' + escapeCashOutHtml(whenTxt)
+ '</div>'
+ '<div style="display:flex; align-items:center; flex-wrap:wrap; gap:7px;">'
+ '<div style="display:inline-flex; align-items:center; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:8px; overflow:hidden;">'
+ '<button type="button" onclick="stepDupReqBannerQty(-1)" style="width:30px; height:32px; background:transparent; border:none; color:var(--text-main); font-size:16px; font-weight:800; cursor:pointer;">−</button>'
+ '<input type="number" id="dup-req-qty-inp" min="1" step="any" value="' + info.qty + '" style="width:46px; height:32px; background:transparent; border:none; border-left:1px solid var(--card-border); border-right:1px solid var(--card-border); color:var(--text-main); text-align:center; font-size:13.5px; font-weight:800;">'
+ '<button type="button" onclick="stepDupReqBannerQty(1)" style="width:30px; height:32px; background:transparent; border:none; color:var(--text-main); font-size:16px; font-weight:800; cursor:pointer;">+</button>'
+ '</div>'
+ '<button type="button" onclick="updateOpenOrderItemQuantity(' + info.sessionIdx + ', \'' + encKey + '\')" style="height:32px; padding:0 12px; border-radius:8px; background:var(--green-zone); color:#FFFFFF; border:none; font-size:11.5px; font-weight:800; cursor:pointer;">' + (currentLang === 'es' ? 'Guardar Cantidad' : 'Save New Qty') + '</button>'
+ '<button type="button" onclick="cancelOpenOrderItemRequest(' + info.sessionIdx + ', \'' + encKey + '\')" style="height:32px; padding:0 11px; border-radius:8px; background:rgba(239,68,68,0.16); color:var(--red-zone); border:1px solid rgba(239,68,68,0.5); font-size:11.5px; font-weight:800; cursor:pointer;">' + (currentLang === 'es' ? 'Cancelar Solicitud' : 'Cancel Request') + '</button>'
+ (onOrderSeparateCallback ? '<button type="button" onclick="proceedSeparateOrderFromDupBanner()" style="background:none; border:none; color:var(--text-muted); font-size:11px; font-weight:700; cursor:pointer; text-decoration:underline; padding:4px 4px;">' + (currentLang === 'es' ? '+ Pedir aparte' : '+ Order Separate') + '</button>' : '')
+ '</div>'
+ '</div>';

container.appendChild(card);
requestAnimationFrame(() => {
requestAnimationFrame(() => {
card.classList.add('show');
});
});
return true;
}

// =========================================================================
// KITCHEN "CURRENTLY COOKING" TRACKER (AUTO-CLEARS NEXT DAY OR ON STOCK RISE)
// =========================================================================
function getNextDateKeyFrom(dateKey) {
const parts = String(dateKey || getLocalDateKey()).split('-');
const d = (parts.length === 3)
? new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0)
: new Date();
d.setDate(d.getDate() + 1);
return getLocalDateKey(d);
}

function getActiveCookingForProtein(pId) {
if (!cookingInProgress || !cookingInProgress[pId]) return null;
const rec = cookingInProgress[pId];
if (rec.cleared || !rec.qty || Number(rec.qty) <= 0) return null;
const todayKey = getLocalDateKey();
if (rec.expiresAfterDateKey && todayKey > String(rec.expiresAfterDateKey)) {
return null;
}
return rec;
}

function getActiveCookingList() {
const out = [];
(proteins || []).forEach(p => {
const ck = getActiveCookingForProtein(p.id);
if (ck) out.push({ protein: p, cooking: ck });
});
return out;
}

function pruneExpiredCookingInProgress() {
if (!cookingInProgress || typeof cookingInProgress !== 'object') {
cookingInProgress = {};
return false;
}
const todayKey = getLocalDateKey();
let changed = false;
Object.keys(cookingInProgress).forEach(pid => {
const rec = cookingInProgress[pid];
if (!rec || rec.cleared) return;
const expired = rec.expiresAfterDateKey && todayKey > String(rec.expiresAfterDateKey);
const itemTs = Number((countItemUpdatedAt && countItemUpdatedAt[pid]) || 0);
const curStock = countState[pid];
const stockRose = itemTs > Number(rec.startedAt || 0) && curStock !== null && curStock !== undefined && Number(curStock) > Number(rec.baseCountAtStart || 0);
if (expired || stockRose) {
cookingInProgress[pid] = {
qty: 0,
cleared: true,
clearReason: stockRose ? 'stock_increased' : 'expired_next_day',
updatedAt: Date.now()
};
changed = true;
}
});
return changed;
}

function checkAutoClearCookingOnCountIncrease(pId, newVal) {
const ck = getActiveCookingForProtein(pId);
if (!ck) return;
if (Number(newVal) > Number(ck.baseCountAtStart || 0)) {
const p = (proteins || []).find(x => x.id === pId);
const uLbl = (p && p.unitLabel) ? p.unitLabel : 'L';
clearProteinCooking(pId, 'stock_increased', true);
showTopToast({
title: currentLang === 'es' ? '✓ Cocción Completada' : '✓ Cooking Complete',
message: currentLang === 'es'
? `${p ? tItem(p.name) : pId} subió a ${newVal} ${uLbl} — estado "Cocinando" cerrado automáticamente.`
: `${p ? tItem(p.name) : pId} increased to ${newVal} ${uLbl} — "Cooking" status cleared automatically.`,
variant: 'ordered',
durationMs: 3200
});
}
}

function toggleCountCookingDrawer(pId) {
const el = document.getElementById('cook-drawer-' + pId);
if (!el) return;
el.style.display = el.style.display === 'none' ? 'block' : 'none';
}

function setProteinCookingQty(pId, qtyVal) {
const p = (proteins || []).find(x => x.id === pId);
if (!p) return;
const cleanQty = Math.max(1, Math.round(Number(qtyVal) * 10) / 10);
if (isNaN(cleanQty) || cleanQty <= 0) return;
const now = Date.now();
const todayKey = getLocalDateKey();
const unitLbl = p.unitLabel || 'L';
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
cookingInProgress[pId] = {
qty: cleanQty,
unit: unitLbl,
startedAt: now,
startedDateKey: todayKey,
expiresAfterDateKey: getNextDateKeyFrom(todayKey),
baseCountAtStart: (countState[pId] !== null && countState[pId] !== undefined) ? Number(countState[pId]) : 0,
staff: currentLoggedInUser || 'Oscar',
time: timeStr,
cleared: false,
updatedAt: now
};
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('stock_counts', 'cooking_started', tItem(p.name) + ': Cooking +' + cleanQty + ' ' + unitLbl + ' (until end of ' + cookingInProgress[pId].expiresAfterDateKey + ')', cookingInProgress[pId]);
}
saveSombrerosState(true);
if (document.getElementById('view-count') && document.getElementById('view-count').classList.contains('active')) {
initCount();
}
renderHomeDashboard();
if (typeof renderAdminCommandCenter === 'function' && isAdminUser(currentLoggedInUser)) {
try { renderAdminCommandCenter(); } catch (e) {}
}
}

function clearProteinCooking(pId, reason, silentSave) {
const p = (proteins || []).find(x => x.id === pId);
cookingInProgress[pId] = {
qty: 0,
cleared: true,
clearReason: reason || 'manual',
clearedBy: currentLoggedInUser || 'Staff',
updatedAt: Date.now()
};
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('stock_counts', 'cooking_cleared', (p ? tItem(p.name) : pId) + ' cooking cleared (' + (reason || 'manual') + ')', cookingInProgress[pId]);
}
if (!silentSave) {
saveSombrerosState(true);
if (document.getElementById('view-count') && document.getElementById('view-count').classList.contains('active')) {
initCount();
}
renderHomeDashboard();
if (typeof renderAdminCommandCenter === 'function' && isAdminUser(currentLoggedInUser)) {
try { renderAdminCommandCenter(); } catch (e) {}
}
}
}

function promptCustomCookingQty(pId) {
const p = (proteins || []).find(x => x.id === pId);
if (!p) return;
const unitLbl = p.unitLabel || 'L';
showModal({
title: (currentLang === 'es' ? 'Cocinando — ' : 'Currently Cooking — ') + tItem(p.name),
text: currentLang === 'es'
? `Ingresa cuántos ${unitLbl} se están cocinando ahora:`
: `Enter how many ${unitLbl} are currently being cooked:`,
type: 'input',
confirmLabel: currentLang === 'es' ? 'Guardar ✓' : 'Save ✓',
onConfirm: (val) => {
const num = parseFloat(String(val || '').replace(/[^0-9.]/g, ''));
if (!isNaN(num) && num > 0) {
setProteinCookingQty(pId, num);
}
}
});
}

function renderHomeCookingStrip() {
const strip = document.getElementById('home-cooking-status-strip');
if (!strip) return;
const active = getActiveCookingList();
if (active.length === 0) {
strip.innerHTML = '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:7px 11px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;">'
+ '<span style="font-size:11.5px; color:var(--text-muted);">' + (currentLang === 'es' ? 'Sin lotes marcados como "Cocinando" ahora.' : 'No batches marked as Cooking right now.') + '</span>'
+ '<button type="button" onclick="openQuickCookingPickerModal()" class="co-subtle-toggle-btn" style="font-size:11px; padding:4px 10px;">' + (currentLang === 'es' ? '+ Marcar Cocinando' : '+ Mark Cooking') + '</button>'
+ '</div>';
return;
}
const pills = active.map(({ protein, cooking }) => {
const u = cooking.unit || protein.unitLabel || 'L';
return '<button type="button" onclick="openQuickCookingPickerModal(\'' + protein.id + '\')" style="display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:999px; background:rgba(56,189,248,0.12); border:1px solid rgba(56,189,248,0.45); color:var(--text-main); font-size:11.5px; font-weight:700; cursor:pointer;">'
+ '<span style="color:#38BDF8; font-weight:900;">●</span>'
+ '<span>' + escapeCashOutHtml(tItem(protein.name)) + '</span>'
+ '<strong style="color:#38BDF8;">+' + cooking.qty + ' ' + u + '</strong>'
+ '<span style="font-size:10px; color:var(--text-muted);">' + escapeCashOutHtml(cooking.staff || '') + '</span>'
+ '</button>';
}).join('');

strip.innerHTML = '<div style="padding:9px 11px; background:var(--bg-dark); border:1px solid rgba(56,189,248,0.35); border-left:3px solid #38BDF8; border-radius:10px;">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:7px;">'
+ '<span style="font-size:10.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.06em; color:#38BDF8;">' + (currentLang === 'es' ? 'Cocinando Ahora (' + active.length + ')' : 'Currently Cooking (' + active.length + ')') + '</span>'
+ '<button type="button" onclick="openQuickCookingPickerModal()" class="co-subtle-toggle-btn" style="font-size:10.5px; padding:3px 9px;">' + (currentLang === 'es' ? '+ Editar / Agregar' : '+ Add / Edit') + '</button>'
+ '</div>'
+ '<div style="display:flex; flex-wrap:wrap; gap:6px;">' + pills + '</div>'
+ '</div>';
}

function openQuickCookingPickerModal(focusProteinId) {
const editorEl = document.getElementById('modal-editor-container');
if (!editorEl) return;
const renderRows = () => {
editorEl.innerHTML = (proteins || []).map(p => {
const ck = getActiveCookingForProtein(p.id);
const u = p.unitLabel || 'L';
const presets = (p.group === 'tamales') ? [6, 10, 15, 20] : [2, 4, 6, 8, 10];
const curStock = countState[p.id] !== null && countState[p.id] !== undefined ? (countState[p.id] + ' ' + u) : '—';
const isFocus = focusProteinId && focusProteinId === p.id;
return '<div style="padding:9px 11px; background:var(--bg-dark); border:1px solid ' + (ck ? 'rgba(56,189,248,0.5)' : (isFocus ? 'var(--text-main)' : 'var(--card-border)')) + '; border-radius:10px; margin-bottom:7px;">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:6px;">'
+ '<div><strong style="font-size:13px; color:var(--text-main);">' + escapeCashOutHtml(tItem(p.name)) + '</strong> <span style="font-size:11px; color:var(--text-muted);">Now: ' + curStock + '</span></div>'
+ (ck ? '<span style="font-size:11px; font-weight:800; color:#38BDF8;">● Cooking +' + ck.qty + ' ' + u + '</span>' : '<span style="font-size:10.5px; color:var(--text-muted);">—</span>')
+ '</div>'
+ '<div style="display:flex; flex-wrap:wrap; gap:5px; align-items:center;">'
+ presets.map(q => {
const sel = ck && Number(ck.qty) === q;
return '<button type="button" onclick="setProteinCookingQty(\'' + p.id + '\', ' + q + '); openQuickCookingPickerModal(\'' + p.id + '\');" style="padding:4px 8px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:' + (sel ? '#0284C7' : 'var(--bg-layer-2)') + '; color:' + (sel ? '#FFFFFF' : 'var(--text-main)') + '; border:1px solid ' + (sel ? '#38BDF8' : 'var(--card-border)') + ';">+' + q + u + '</button>';
}).join('')
+ (ck ? '<button type="button" onclick="clearProteinCooking(\'' + p.id + '\', \'manual\'); openQuickCookingPickerModal(\'' + p.id + '\');" style="margin-left:auto; padding:4px 8px; border-radius:7px; font-size:10.5px; font-weight:700; cursor:pointer; background:transparent; color:var(--text-muted); border:1px solid var(--card-border);">Clear</button>' : '')
+ '</div>'
+ '</div>';
}).join('');
};
renderRows();
showModal({
title: currentLang === 'es' ? 'Cocinando Ahora (Cocina)' : 'Currently Cooking (Kitchen)',
text: currentLang === 'es'
? 'Marca los litros/piezas que se están cocinando. Se quita automáticamente al subir el stock o al final del día siguiente.'
: 'Mark liters/pcs currently cooking. Auto-clears when stock level increases or at the end of tomorrow.',
type: 'custom-editor',
wide: true,
showCancel: false,
confirmLabel: 'Done'
});
}


// =========================================================================
// LIVE AUPHAN EFFY / BOH & FOH SUPPLIES INVENTORY SCANNER & AUTO-LINKER
// =========================================================================
let _lastEffyScanResult = null;
let _lastEffySuggestions = [];

let _internalSupplyLinkerRows = [];
let _internalSupplyPool = [];
let _internalSupplyFilterTab = 'all';

function scoreAuphanSupplyMatch(hubItem, auphanItem) {
const hName = String(hubItem.cleanName || hubItem.name || '').toLowerCase();
const aName = String(auphanItem.product || '').toLowerCase();
const info = getAuphanMenuPathInfo(auphanItem.menuPath || auphanItem.category || '', auphanItem.parentCategory || '');
if (!aName) return 0;

let score = 0;
// Strongly prefer items inside Auphan's Internal Supplies folder!
if (auphanItem.isInternalSupply || info.isInternalSupply) score += 32;

// Subcategory alignment bonus based on the 5 exact Internal Supplies folders
const subLow = String(info.category || '').toLowerCase();
if (/(bag|wrap|ziploc|zipper|garbage|trash|veggie\s*roll|chili\s*pack)/i.test(hName) && subLow.includes('bag')) score += 18;
if (/(bleach|fabuloso|harpic|soap|cloth|cleaning|toilet\s*paper|hand\s*paper\s*towel|glove)/i.test(hName) && subLow.includes('clean')) score += 18;
if (/(fork|knife|knives|spoon|napkin|straw|cutlery)/i.test(hName) && subLow.includes('cutlery')) score += 18;
if (/(pos\s*printer|card\s*terminal|label|sticker|envelope|paper\s*sheet|glossy|pen|marker|tape)/i.test(hName) && subLow.includes('pos')) score += 18;
if (/(taco|enchilada|chilaquil|plate|salsa\s*container|1\s*oz|horchata|deli|side\s*container|jar)/i.test(hName) && subLow.includes('takeout')) score += 18;

const hNorm = normalizeAuphanText(hName);
const aNorm = normalizeAuphanText(aName);
if (hNorm && aNorm === hNorm) return 130;
if (hNorm && (aNorm.includes(hNorm) || hNorm.includes(aNorm))) score += 45;

const checkPair = (hubRx, aupRx, pts, penaltyIfMiss) => {
if (hubRx.test(hName)) {
if (aupRx.test(aName)) score += pts;
else if (penaltyIfMiss) score -= penaltyIfMiss;
}
};
checkPair(/\btacos?\s*x?\s*4\b/, /\b(taco.*4|4\s*taco|x4|4x)\b/, 42, 24);
checkPair(/\btacos?\s*x?\s*3\b/, /\b(taco.*3|3\s*taco|x3|3x)\b/, 42, 24);
checkPair(/\btacos?\s*x?\s*2\b/, /\b(taco.*2|2\s*taco|x2|2x)\b/, 42, 24);
checkPair(/\btacos?\s*x?\s*1\b/, /\b(taco.*1|1\s*taco|x1|1x)\b/, 42, 24);
checkPair(/enchilada/, /enchilada/, 40, 20);
checkPair(/chilaquil/, /chilaquil/, 40, 20);
checkPair(/horchata/, /horchata|16\s*oz|12\s*oz.*cup/, 36, 12);
checkPair(/1\s*oz|salsa\s*container/, /1\s*oz|2\s*oz|portion\s*cup|salsa\s*cup|sauce\s*cup|souffle/, 36, 12);
checkPair(/deli\s*container/, /deli|500\s*ml|16\s*oz.*cont|550\s*g/, 34, 10);
checkPair(/side\s*container|rice\s*&\s*beans/, /side\s*cont|8\s*oz|12\s*oz.*cont|rice|bean/, 30, 8);
checkPair(/ziploc/, /ziploc|zipper\s*bag|zip\s*lock|reclosable/, 42, 18);
checkPair(/\bforks?\b/, /\bfork/, 45, 25);
checkPair(/\bknives?\b|\bknife\b/, /\bknif|\bkniv/, 45, 25);
checkPair(/\bspoons?\b/, /\bspoon/, 45, 25);
checkPair(/napkin/, /napkin|servilleta/, 42, 20);
checkPair(/\bplates?\b/, /\bplate/, 38, 18);
checkPair(/paper\s*bags?\s*large/, /(paper\s*bag|kraft|handle\s*bag).*(l\b|lg|lgr|large|big|#\s*12|#\s*16)/i, 44, 18);
checkPair(/paper\s*bags?\s*medium/, /(paper\s*bag|kraft|handle\s*bag).*(m\b|med|medium|#\s*6|#\s*8)/i, 44, 18);
checkPair(/250\s*ml/, /250\s*ml|8\s*oz.*jar/, 40, 20);
checkPair(/500\s*ml/, /500\s*ml|16\s*oz.*jar/, 40, 20);
checkPair(/glove/, /glove|nitrile/, 42, 20);
checkPair(/pos\s*printer\s*roll/, /pos.*roll|thermal|3\s*1\/8|80\s*mm/, 36, 15);
checkPair(/card\s*terminal\s*roll/, /card.*roll|terminal.*roll|clover|2\s*1\/4|57\s*mm/, 36, 15);
checkPair(/veggie\s*roll/, /hdpe\s*roll|veggie|produce\s*bag|roll\s*bag/, 40, 15);
checkPair(/garbage\s*bag/, /garbage|trash\s*bag/, 40, 15);
checkPair(/toilet\s*paper/, /toilet\s*paper|bath\s*tissue/, 38, 15);
checkPair(/brown\s*hand\s*paper\s*towel/, /hand\s*towel|paper\s*towel|kraft\s*towel/, 38, 15);
checkPair(/green\s*labeling\s*tape/, /green\s*tape|label.*tape|masking\s*tape/, 38, 15);

const stopWords = { the:1, and:1, for:1, with:1, box:1, case:1, cases:1, pack:1, packs:1, unit:1, units:1, effy:1, fe:1, to:1, go:1, options:1, lids:1 };
const hTokens = hNorm.split(' ').filter(t => t.length >= 2 && !stopWords[t]);
const aTokens = aNorm.split(' ').filter(t => t.length >= 2 && !stopWords[t]);
let overlap = 0;
hTokens.forEach(ht => {
if (aTokens.some(at => at === ht || (ht.length >= 4 && at.startsWith(ht.slice(0, 4))))) {
overlap++;
}
});
if (hTokens.length > 0) {
score += Math.round((overlap / hTokens.length) * 38);
}
return score;
}

function scanAndAutoLinkEffySupplies() {
const badge = document.getElementById('auphan-sync-status-badge');
if (badge) badge.innerText = '↻ Scanning Internal Supplies…';
showTopToast({
title: '☁ Scanning Auphan Internal Supplies',
message: 'Loading all 5 Internal Supplies folders from Store 10937…',
variant: 'ordered',
durationMs: 2600
});

const onScanResult = (res) => {
if (!res || !res.ok) {
if (badge) badge.innerText = 'Scan Notice';
showInfo((res && res.error) ? res.error : 'Could not scan Auphan inventory. Make sure Code-v141.js is deployed in Google Apps Script.');
return;
}
const allSupplyItems = Array.isArray(res.supplyItems) ? res.supplyItems : [];
const intCount = res.internalCount != null ? res.internalCount : allSupplyItems.filter(it => getAuphanMenuPathInfo(it.menuPath || it.category || '').isInternalSupply).length;
if (badge) badge.innerText = `✓ ${intCount} Internal Supplies found`;
_lastEffyScanResult = res;
if (allSupplyItems.length > 0) {
const existingMap = {};
(auphanCatalogCache || []).forEach(c => {
existingMap[(String(c.product || '').toLowerCase() + '||' + String(c.sku || ''))] = c;
});
allSupplyItems.forEach(s => {
const info = getAuphanMenuPathInfo(s.menuPath || s.category || '', s.parentCategory || '');
const enriched = Object.assign({}, s, {
category: info.category,
parentCategory: info.parentCategory,
menuPath: info.menuPath,
isInternalSupply: s.isInternalSupply || info.isInternalSupply
});
existingMap[(String(enriched.product || '').toLowerCase() + '||' + String(enriched.sku || ''))] = enriched;
});
auphanCatalogCache = Object.values(existingMap);
}
openEffyAutoLinkReviewModal(res);
};

if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run
.withSuccessHandler(onScanResult)
.withFailureHandler(err => onScanResult({ ok: false, error: String(err) }))
.checkAuphanEffySuppliesInventory();
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(`${cloudWebAppUrl}${sep}action=checkEffySupplies&t=${Date.now()}`)
.then(r => r.json())
.then(onScanResult)
.catch(err => onScanResult({ ok: false, error: 'Network error: ' + String(err) }));
} else {
onScanResult({ ok: false, error: 'Open via your deployed Google Apps Script Web App URL to run the live Auphan scan.' });
}
}

function openEffyAutoLinkReviewModal(res) {
const rawPool = Array.isArray(res.internalSuppliesItems) && res.internalSuppliesItems.length > 0
? res.internalSuppliesItems
: (Array.isArray(res.supplyItems) ? res.supplyItems : []);
const allPoolRaw = Array.isArray(res.supplyItems) ? res.supplyItems : rawPool;

const enrichItem = (a) => {
const info = getAuphanMenuPathInfo(a.menuPath || a.category || '', a.parentCategory || '');
return Object.assign({}, a, {
category: info.category,
parentCategory: info.parentCategory,
menuPath: info.menuPath,
isInternalSupply: Boolean(a.isInternalSupply || info.isInternalSupply),
_key: String(a.product || '') + '||' + String(a.sku || '')
});
};

const enrichedAll = allPoolRaw.map(enrichItem);
const internalOnly = enrichedAll.filter(x => x.isInternalSupply);
const primaryMatchPool = internalOnly.length > 0 ? internalOnly : enrichedAll;
_internalSupplyPool = enrichedAll;

const hubSupplies = [];
(departmentCatalogs['boh-single'] || []).forEach(it => hubSupplies.push({ dept: 'BOH Containers', deptKey: 'boh-single', id: it.id, name: it.name, cleanName: tItem(it.name) }));
(departmentCatalogs['foh-single'] || []).forEach(it => hubSupplies.push({ dept: 'FOH Supplies', deptKey: 'foh-single', id: it.id, name: it.name, cleanName: tItem(it.name) }));

_internalSupplyLinkerRows = hubSupplies.map(h => {
const existingLnk = auphanItemLinks && auphanItemLinks[h.name];
if (existingLnk && existingLnk.auphanProduct) {
const matchedInPool = enrichedAll.find(a =>
String(a.product || '').toLowerCase() === String(existingLnk.auphanProduct || '').toLowerCase() &&
(!existingLnk.auphanSku || String(a.sku || '') === String(existingLnk.auphanSku || ''))
) || enrichItem({
product: existingLnk.auphanProduct,
sku: existingLnk.auphanSku || '',
productId: existingLnk.auphanProductId || '',
supplier: existingLnk.supplier || '',
category: existingLnk.category || '',
menuPath: existingLnk.menuPath || ''
});
return {
hub: h,
selectedKey: matchedInPool._key,
selectedItem: matchedInPool,
status: 'linked',
score: 120,
checked: true
};
}
let best = null;
let bestScore = 0;
primaryMatchPool.forEach(a => {
const sc = scoreAuphanSupplyMatch(h, a);
if (sc > bestScore) {
bestScore = sc;
best = a;
}
});
if (best && bestScore >= 46) {
return {
hub: h,
selectedKey: best._key,
selectedItem: best,
status: bestScore >= 72 ? 'high' : 'review',
score: bestScore,
checked: bestScore >= 72
};
}
return {
hub: h,
selectedKey: '',
selectedItem: null,
status: 'unmatched',
score: 0,
checked: false
};
});

_internalSupplyFilterTab = 'all';
renderInternalSupplyReviewModalBody();

showModal({
title: 'Link App Supplies ⇄ Auphan Internal Supplies',
text: 'Verify each FOH & BOH supply against Auphan’s Internal Supplies folders. Confirm suggested matches or use the dropdown on any row to pick the exact Auphan item.',
type: 'custom-editor',
wide: true,
fullscreen: true,
showCancel: true,
confirmLabel: 'Save Checked Links ✓',
onConfirm: () => {
applySelectedEffyAutoLinks();
}
});
}

function setInternalSupplyFilterTab(tab) {
_internalSupplyFilterTab = tab || 'all';
renderInternalSupplyReviewModalBody();
}

function onInternalSupplyDropdownChange(rowIdx, selectedKey) {
const row = _internalSupplyLinkerRows[rowIdx];
if (!row) return;
row.selectedKey = selectedKey || '';
if (!selectedKey) {
row.selectedItem = null;
row.checked = false;
if (row.status !== 'linked') row.status = 'unmatched';
} else {
const found = _internalSupplyPool.find(a => a._key === selectedKey) || null;
row.selectedItem = found;
row.checked = Boolean(found);
if (row.status === 'unmatched') row.status = 'review';
}
renderInternalSupplyReviewModalBody();
}

function onInternalSupplyRowCheck(rowIdx, isChecked) {
const row = _internalSupplyLinkerRows[rowIdx];
if (!row) return;
row.checked = Boolean(isChecked && row.selectedItem);
}

function buildInternalSupplySelectOptionsHtml(selectedKey) {
const groups = {};
AUPHAN_INTERNAL_SUBCATS_UI.forEach(sub => { groups[sub] = []; });
const otherList = [];
(_internalSupplyPool || []).forEach(it => {
if (it.isInternalSupply) {
const g = groups[it.category] ? it.category : 'Takeout Packaging & Containers';
if (!groups[g]) groups[g] = [];
groups[g].push(it);
} else {
otherList.push(it);
}
});
let html = `<option value="">— Select from Auphan Internal Supplies —</option>`;
AUPHAN_INTERNAL_SUBCATS_UI.forEach(sub => {
const items = (groups[sub] || []).slice().sort((a, b) => a.product.localeCompare(b.product));
if (items.length === 0) return;
html += `<optgroup label="Internal Supplies ↳ ${escapeCashOutHtml(sub)} (${items.length})">`;
items.forEach(it => {
const sel = it._key === selectedKey ? 'selected' : '';
const skuTxt = it.sku ? ` [${it.sku}]` : '';
html += `<option value="${escapeCashOutHtml(it._key)}" ${sel}>${escapeCashOutHtml(it.product + skuTxt)}</option>`;
});
html += `</optgroup>`;
});
if (otherList.length > 0) {
html += `<optgroup label="Other Auphan Folders (${otherList.length})">`;
otherList.slice().sort((a, b) => a.product.localeCompare(b.product)).forEach(it => {
const sel = it._key === selectedKey ? 'selected' : '';
const pathTxt = it.menuPath ? ` (${it.menuPath})` : '';
html += `<option value="${escapeCashOutHtml(it._key)}" ${sel}>${escapeCashOutHtml(it.product + pathTxt)}</option>`;
});
html += `</optgroup>`;
}
return html;
}

function renderInternalSupplyReviewModalBody() {
const editorEl = document.getElementById('modal-editor-container');
if (!editorEl) return;
const allRows = _internalSupplyLinkerRows || [];
const internalPoolCount = (_internalSupplyPool || []).filter(x => x.isInternalSupply).length;
const linkedCnt = allRows.filter(r => r.status === 'linked').length;
const reviewCnt = allRows.filter(r => r.status === 'high' || r.status === 'review').length;
const unmatchedCnt = allRows.filter(r => r.status === 'unmatched').length;

const visibleRows = allRows.map((r, idx) => ({ r, idx })).filter(({ r }) => {
if (_internalSupplyFilterTab === 'boh') return r.hub.deptKey === 'boh-single';
if (_internalSupplyFilterTab === 'foh') return r.hub.deptKey === 'foh-single';
if (_internalSupplyFilterTab === 'review') return r.status === 'high' || r.status === 'review';
if (_internalSupplyFilterTab === 'unmatched') return r.status === 'unmatched';
if (_internalSupplyFilterTab === 'linked') return r.status === 'linked';
return true;
});

const tabBtns = [
{ k: 'all', lbl: `All Supplies (${allRows.length})` },
{ k: 'boh', lbl: 'BOH Containers' },
{ k: 'foh', lbl: 'FOH Supplies' },
{ k: 'review', lbl: `Suggested (${reviewCnt})` },
{ k: 'unmatched', lbl: `Pick Manually (${unmatchedCnt})` },
{ k: 'linked', lbl: `Already Linked (${linkedCnt})` }
].map(t => `<button type="button" class="co-subtle-toggle-btn ${_internalSupplyFilterTab === t.k ? 'active-chip' : ''}" onclick="setInternalSupplyFilterTab('${t.k}')">${t.lbl}</button>`).join('');

const rowsHtml = visibleRows.map(({ r, idx }) => {
let badgeHtml = '';
if (r.status === 'linked') {
badgeHtml = '<span style="font-size:10px; font-weight:800; color:var(--green-zone); background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.4); padding:1px 7px; border-radius:999px;">✓ Linked</span>';
} else if (r.status === 'high') {
badgeHtml = '<span style="font-size:10px; font-weight:800; color:#38BDF8; background:rgba(56,189,248,0.14); border:1px solid rgba(56,189,248,0.4); padding:1px 7px; border-radius:999px;">Auto-Match — Verify?</span>';
} else if (r.status === 'review') {
badgeHtml = '<span style="font-size:10px; font-weight:800; color:var(--amber-zone); background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.4); padding:1px 7px; border-radius:999px;">Is this the one?</span>';
} else {
badgeHtml = '<span style="font-size:10px; font-weight:700; color:var(--text-muted); background:var(--bg-layer-2); border:1px solid var(--card-border); padding:1px 7px; border-radius:999px;">Not matched yet</span>';
}

const selItem = r.selectedItem;
const matchLineHtml = selItem
? `<div style="display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-top:4px; font-size:12px;">
<span style="color:var(--green-zone); font-weight:800;">↳ ${escapeCashOutHtml(selItem.product)}</span>
${selItem.sku ? `<span style="font-size:10.5px; color:var(--text-muted);">SKU: ${escapeCashOutHtml(selItem.sku)}</span>` : ''}
${buildAuphanMenuPathBadgeHtml(selItem)}
</div>`
: `<div style="font-size:11px; color:var(--text-muted); margin-top:3px;">Pick the matching item from Auphan Internal Supplies on the right.</div>`;

const selThumbHtml = (selItem && typeof buildAuphanVisualThumbButtonHtml === 'function') ? buildAuphanVisualThumbButtonHtml(selItem, false) : '';
return `<div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; padding:10px 12px; background:var(--bg-dark); border:1px solid ${r.checked && selItem ? 'rgba(16,185,129,0.45)' : 'var(--card-border)'}; border-radius:10px; margin-bottom:7px;">
<div style="display:flex; align-items:center; gap:10px; flex:1.35; min-width:250px;">
${selThumbHtml}
<label style="display:flex; align-items:flex-start; gap:9px; flex:1; min-width:0; cursor:pointer;">
<input type="checkbox" id="effy-sug-chk-${idx}" ${r.checked && selItem ? 'checked' : ''} ${!selItem ? 'disabled' : ''} onchange="onInternalSupplyRowCheck(${idx}, this.checked)" style="margin-top:3px; width:17px; height:17px; accent-color:var(--green-zone);">
<div style="min-width:0; flex:1;">
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
<strong style="font-size:13px; color:var(--text-main);">${escapeCashOutHtml(r.hub.cleanName)}</strong>
<span style="font-size:10px; font-weight:700; color:var(--text-muted);">(${escapeCashOutHtml(r.hub.dept)})</span>
${badgeHtml}
</div>
${matchLineHtml}
</div>
</label>
</div>
<div style="flex:1; min-width:230px; max-width:340px;">
<select onchange="onInternalSupplyDropdownChange(${idx}, this.value)" style="width:100%; background:var(--bg-layer-2); color:var(--text-main); border:1px solid var(--card-border); border-radius:8px; padding:7px 9px; font-size:12px;">
${buildInternalSupplySelectOptionsHtml(r.selectedKey)}
</select>
</div>
</div>`;
}).join('');

editorEl.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px; padding:9px 12px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px; flex-shrink:0;">
<div style="font-size:12px; color:var(--text-secondary);">
Found <strong style="color:var(--brand-teal);">${internalPoolCount}</strong> items inside Auphan <strong>Internal Supplies</strong> (5 folders) · <strong style="color:var(--green-zone);">${linkedCnt}</strong> already linked · <strong style="color:#38BDF8;">${reviewCnt}</strong> suggested · <strong>${unmatchedCnt}</strong> to pick.
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="openAuphanItemLinkerModal('all')" class="co-subtle-toggle-btn">Full POS Linker</button>
<button type="button" onclick="copyEffyScanReportToClipboard()" class="co-subtle-toggle-btn">Copy List</button>
</div>
</div>
<div style="display:flex; gap:5px; flex-wrap:wrap; margin-bottom:9px; flex-shrink:0;">
${tabBtns}
</div>
<div style="flex:1; min-height:0; overflow-y:auto; -webkit-overflow-scrolling:touch; padding-right:4px;">
${rowsHtml || '<div style="padding:18px; text-align:center; font-size:12.5px; color:var(--text-muted);">No items in this filter.</div>'}
</div>`;
}

function applySelectedEffyAutoLinks() {
let linkedCount = 0;
const linkedPairs = [];
(_internalSupplyLinkerRows || []).forEach((row, idx) => {
const chk = document.getElementById('effy-sug-chk-' + idx);
const isChecked = chk ? chk.checked : row.checked;
if (!isChecked || !row.selectedItem) return;
const a = row.selectedItem;
const info = getAuphanMenuPathInfo(a.menuPath || a.category || '', a.parentCategory || '');
const existing = auphanItemLinks[row.hub.name];
auphanItemLinks[row.hub.name] = {
auphanProduct: a.product || '',
auphanProductId: a.productId || '',
auphanSku: a.sku || '',
supplier: a.supplier || '',
category: info.category || '',
parentCategory: info.parentCategory || '',
menuPath: info.menuPath || '',
isInternalSupply: Boolean(a.isInternalSupply || info.isInternalSupply),
auphanPerHub: existing ? getLinkAuphanPerHub(existing) : 1,
auphanUnit: (existing && existing.auphanUnit) ? existing.auphanUnit : 'unit'
};
linkedCount++;
linkedPairs.push(row.hub.cleanName + ' -> ' + a.product + ' [' + info.menuPath + ']');
});
if (linkedCount > 0) {
updateAuphanLinkerCountBadge();
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('orders', 'auphan_internal_supply_links_saved', 'Linked ' + linkedCount + ' BOH/FOH supplies to Auphan Internal Supplies', { count: linkedCount, pairs: linkedPairs });
}
saveSombrerosState(true);
showTopToast({
title: '✓ Internal Supplies Linked',
message: 'Saved ' + linkedCount + ' Auphan Internal Supplies link(s).',
variant: 'ordered',
durationMs: 3600
});
}
}

function copyEffyScanReportToClipboard() {
if (!_lastEffyScanResult) return;
const lines = [
'AUPHAN EFFY & SUPPLIES INVENTORY CHECK (' + getLocalDateKey() + ')',
'Total Catalog: ' + (_lastEffyScanResult.totalCatalogCount || 0) + ' | Effy/FE: ' + (_lastEffyScanResult.effyCount || 0) + ' | Supply Matches: ' + ((_lastEffyScanResult.supplyItems || []).length),
''
];
(_lastEffyScanResult.supplyItems || []).forEach(a => {
lines.push([a.product, 'SKU:' + (a.sku || '-'), 'Sup:' + (a.supplier || '-'), 'Cat:' + (a.category || '-'), 'Stock:' + (a.stock !== undefined ? a.stock : 0), 'Cost:' + (a.avgCost || 0)].join(' | '));
});
const text = lines.join('\n');
if (navigator.clipboard && navigator.clipboard.writeText) {
navigator.clipboard.writeText(text).then(() => {
showTopToast({ title: 'Copied', message: 'Auphan supply list copied — paste it in chat anytime.', variant: 'ordered', durationMs: 2600 });
}).catch(() => showInfo('Select & copy from the Apps Script log if clipboard is blocked.'));
} else {
showInfo('Clipboard unavailable here — run checkAuphanEffySuppliesInventory() in Apps Script to copy the Execution Log.');
}
}

function syncLinkedSuppliesStockFromAuphan(showToast) {
fetchAuphanCatalogIfNeeded((catalog) => {
if (!Array.isArray(catalog) || catalog.length === 0) {
if (showToast) showInfo('Could not pull live stock from Auphan right now. Tap Refresh Catalog or check Code-v137.js deployment.');
return;
}
// Force fresh pull if user explicitly clicked Sync
const applyLiveCatalog = (freshCat) => {
let updatedCount = 0;
['foh-single', 'boh-single'].forEach(deptKey => {
(departmentCatalogs[deptKey] || []).forEach(catItem => {
const lnk = auphanItemLinks && auphanItemLinks[catItem.name];
if (!lnk) return;
const match = freshCat.find(c =>
(lnk.auphanProductId && c.productId && String(c.productId) === String(lnk.auphanProductId)) ||
(lnk.auphanSku && c.sku && String(c.sku) === String(lnk.auphanSku)) ||
(lnk.auphanProduct && c.product && String(c.product).toLowerCase() === String(lnk.auphanProduct).toLowerCase())
);
if (match && match.stock !== undefined && !isNaN(Number(match.stock))) {
const perHub = getLinkAuphanPerHub(lnk);
catItem.stock = Math.max(0, Math.round((Number(match.stock) / perHub) * 100) / 100);
if (Number(match.avgCost) > 0) catItem.lastUnitCost = Number(match.avgCost);
updatedCount++;
}
});
});
if (updatedCount > 0) {
saveSombrerosState(true);
refreshAllOrderingViewsUI();
if (showToast) {
showTopToast({
title: '✓ Supply Stock Synced',
message: 'Updated live Auphan stock counts for ' + updatedCount + ' linked BOH/FOH supply items.',
variant: 'ordered',
durationMs: 3200
});
}
} else if (showToast) {
showTopToast({
title: 'No Linked Supplies Yet',
message: 'Tap "Scan & Link Effy Supplies" first to link your BOH/FOH items to Auphan.',
variant: 'amber',
durationMs: 3500
});
}
};
if (showToast) {
auphanCatalogCache = [];
fetchAuphanCatalogIfNeeded(fresh => applyLiveCatalog(Array.isArray(fresh) ? fresh : catalog));
} else {
applyLiveCatalog(catalog);
}
});
}


// =========================================================================
// MULTI-DAY BATCH ENVELOPE ENTRY, COLLAPSIBLE BILLS GRID & PATTY EXCEL (.XLSX)
// =========================================================================
let cashOutBatchReturnTo = 'envelopes';
let cashOutBatchDraftRows = [];
let cashOutBatchStartDate = '';
let cashOutBatchEndDate = '';
let cashOutBatchHideExisting = false;
let cashOutQuickModalDenoms = {};
let cashOutCardDenomsMap = {};
let cashOutPileQuickAddDenoms = {};
let cashOutPileQuickAddExpenses = [];

const BATCH_GRID_DENOMS = [
{ id: '100', label: '$100', val: 100 },
{ id: '50',  label: '$50',  val: 50 },
{ id: '20',  label: '$20',  val: 20 },
{ id: '10',  label: '$10',  val: 10 },
{ id: '5',   label: '$5',   val: 5 },
{ id: '2',   label: '$2',   val: 2 },
{ id: '1',   label: '$1',   val: 1 },
{ id: '025', label: '25¢',  val: 0.25 },
{ id: '010', label: '10¢',  val: 0.10 },
{ id: '005', label: '5¢',   val: 0.05 }
];

function computeDenomMapTotal(denomsObj) {
if (!denomsObj || typeof denomsObj !== 'object') return 0;
let total = 0;
BATCH_GRID_DENOMS.forEach(d => {
total += (Math.max(0, parseInt(denomsObj[d.id], 10) || 0) * d.val);
});
total += Math.max(0, Number(denomsObj.rolls) || 0);
return Math.round(total * 100) / 100;
}

function buildReusableBillsGridHtml(prefixId, denomsObj, onChangeFnName, argKey, onDoneFnCall) {
const dObj = denomsObj || {};
const totalNow = computeDenomMapTotal(dObj);
const boxes = BATCH_GRID_DENOMS.map((d, idx) => {
const nextElId = idx + 1 < BATCH_GRID_DENOMS.length ? `${prefixId}-d-${BATCH_GRID_DENOMS[idx + 1].id}` : `${prefixId}-d-rolls`;
const qtyVal = (dObj[d.id] !== undefined && dObj[d.id] !== '' && Number(dObj[d.id]) > 0) ? dObj[d.id] : '';
const subAmt = Math.round((Math.max(0, parseInt(dObj[d.id], 10) || 0) * d.val) * 100) / 100;
return `<div class="co-denom-box" style="padding:6px 7px;">
<div class="co-denom-label" style="font-size:11px;"><span>${d.label}</span><span class="co-denom-sub" id="${prefixId}-sub-${d.id}">${fmtCad(subAmt)}</span></div>
<input type="number" min="0" inputmode="numeric" enterkeyhint="next" id="${prefixId}-d-${d.id}" value="${escapeCashOutHtml(qtyVal)}" class="co-denom-input" style="padding:5px 4px; font-size:14px;" placeholder="0" onfocus="this.select()" oninput="${onChangeFnName}('${argKey}', '${d.id}', this.value, '${nextElId}')" onkeydown="handleCashDenomKeydown(event, '${nextElId}')">
</div>`;
}).join('');
const rollsVal = (dObj.rolls !== undefined && dObj.rolls !== '' && Number(dObj.rolls) > 0) ? dObj.rolls : '';
return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:7px;">
<span style="font-size:10.5px; font-weight:800; color:#38BDF8; text-transform:uppercase;">🧮 Quick Cash Counter Grid (2 digits auto-jumps)</span>
<div style="display:flex; align-items:center; gap:6px;">
<strong id="${prefixId}-total" style="font-size:13.5px; color:var(--green-zone); font-variant-numeric:tabular-nums;">Total: ${fmtCad(totalNow)}</strong>
<button type="button" onclick="${onChangeFnName}('${argKey}', '__clear__', '', '')" class="co-subtle-toggle-btn" style="padding:2px 7px; font-size:10px;">Clear</button>
${onDoneFnCall ? `<button type="button" onclick="${onDoneFnCall}" class="co-subtle-toggle-btn active-chip" style="padding:2px 8px; font-size:10px;">Done ▲</button>` : ''}
</div>
</div>
<div class="co-denom-grid" style="margin-bottom:7px;">
${boxes}
</div>
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:5px;">
<span style="font-size:10px; font-weight:700; color:var(--text-muted);">Coin Rolls ($):</span>
<input type="number" step="0.01" min="0" inputmode="decimal" id="${prefixId}-d-rolls" value="${escapeCashOutHtml(rollsVal)}" class="co-denom-input" style="width:74px; padding:4px 6px; font-size:12.5px; color:var(--brand-teal);" placeholder="0.00" oninput="${onChangeFnName}('${argKey}', 'rolls', this.value, '')">
<button type="button" class="co-roll-chip" onclick="${onChangeFnName}('${argKey}', '__addroll__', 50, '')">+$50</button>
<button type="button" class="co-roll-chip" onclick="${onChangeFnName}('${argKey}', '__addroll__', 25, '')">+$25</button>
<button type="button" class="co-roll-chip" onclick="${onChangeFnName}('${argKey}', '__addroll__', 10, '')">+$10</button>
<button type="button" class="co-roll-chip" onclick="${onChangeFnName}('${argKey}', '__addroll__', 5, '')">+$5</button>
<button type="button" class="co-roll-chip" onclick="${onChangeFnName}('${argKey}', '__addroll__', 2, '')">+$2</button>
</div>`;
}

function updateDenomObjAndUi(denomsObj, prefixId, denomId, rawVal, nextElId) {
if (denomId === '__clear__') {
Object.keys(denomsObj).forEach(k => delete denomsObj[k]);
BATCH_GRID_DENOMS.forEach(d => {
const inp = document.getElementById(`${prefixId}-d-${d.id}`);
const sub = document.getElementById(`${prefixId}-sub-${d.id}`);
if (inp) inp.value = '';
if (sub) sub.innerText = '$0.00';
});
const rInp = document.getElementById(`${prefixId}-d-rolls`);
if (rInp) rInp.value = '';
const totEl = document.getElementById(`${prefixId}-total`);
if (totEl) totEl.innerText = 'Total: $0.00';
return 0;
}
if (denomId === '__addroll__') {
const nextR = Math.round(((Number(denomsObj.rolls) || 0) + Number(rawVal || 0)) * 100) / 100;
denomsObj.rolls = nextR;
const rInp = document.getElementById(`${prefixId}-d-rolls`);
if (rInp) rInp.value = nextR.toFixed(2);
} else if (denomId === 'rolls') {
denomsObj.rolls = rawVal === '' ? '' : Math.max(0, Number(rawVal) || 0);
} else {
const clean = String(rawVal || '').replace(/[^0-9]/g, '');
denomsObj[denomId] = clean;
const def = BATCH_GRID_DENOMS.find(x => x.id === denomId);
const sub = document.getElementById(`${prefixId}-sub-${denomId}`);
if (sub && def) sub.innerText = fmtCad((parseInt(clean, 10) || 0) * def.val);
if (clean.length >= 2 && nextElId) {
const nxt = document.getElementById(nextElId);
if (nxt) { nxt.focus(); if (nxt.select) nxt.select(); }
}
}
const total = computeDenomMapTotal(denomsObj);
const totEl = document.getElementById(`${prefixId}-total`);
if (totEl) totEl.innerText = 'Total: ' + fmtCad(total);
return total;
}

// 1) Bills Grid inside Step 1 Daily Envelope cards
function toggleEnvelopeCardBillsGrid(entryId) {
const drawer = document.getElementById('co-adm-grid-drawer-' + entryId);
const btn = document.getElementById('co-adm-grid-btn-' + entryId);
if (!drawer) return;
const isOpen = drawer.style.display !== 'none';
if (isOpen) {
drawer.style.display = 'none';
if (btn) btn.innerText = '🧮 Bills Grid ▾';
return;
}
const entry = (cashOutEntries || []).find(e => e.id === entryId);
if (!cashOutCardDenomsMap[entryId]) {
cashOutCardDenomsMap[entryId] = Object.assign({}, (entry && entry.adminDenomCounts) || {});
}
drawer.innerHTML = buildReusableBillsGridHtml('co-cardgrid-' + entryId, cashOutCardDenomsMap[entryId], 'onEnvelopeCardBillsGridInput', entryId, `toggleEnvelopeCardBillsGrid('${entryId}')`);
drawer.style.display = 'block';
if (btn) btn.innerText = '🧮 Bills Grid ▲';
}

function onEnvelopeCardBillsGridInput(entryId, denomId, rawVal, nextElId) {
if (!cashOutCardDenomsMap[entryId]) cashOutCardDenomsMap[entryId] = {};
const total = updateDenomObjAndUi(cashOutCardDenomsMap[entryId], 'co-cardgrid-' + entryId, denomId, rawVal, nextElId);
const inp = document.getElementById('co-adm-recount-' + entryId);
if (inp) {
inp.value = total > 0 ? total.toFixed(2) : (denomId === '__clear__' ? '' : '0.00');
previewAdminCashOutRowCalc(entryId);
}
const entry = (cashOutEntries || []).find(e => e.id === entryId);
if (entry) entry.adminDenomCounts = Object.assign({}, cashOutCardDenomsMap[entryId]);
}

// 2) Bills Grid inside Quick Add 1 Day modal
function toggleQuickModalBillsGrid() {
const drawer = document.getElementById('co-man-bills-grid-drawer');
if (!drawer) return;
if (drawer.style.display !== 'none') {
drawer.style.display = 'none';
return;
}
drawer.innerHTML = buildReusableBillsGridHtml('co-mangrid', cashOutQuickModalDenoms, 'onQuickModalBillsGridInput', 'modal', 'toggleQuickModalBillsGrid()');
drawer.style.display = 'block';
}

function onQuickModalBillsGridInput(_k, denomId, rawVal, nextElId) {
const total = updateDenomObjAndUi(cashOutQuickModalDenoms, 'co-mangrid', denomId, rawVal, nextElId);
const inp = document.getElementById('co-man-recount');
if (inp) {
inp.value = total > 0 ? total.toFixed(2) : (denomId === '__clear__' ? '' : '0.00');
recalcAdminModalPreview();
}
}

// 3) Inline Quick Add 1 Missing Date inside Step 2A ("Select Envelopes in This Bi-Weekly Pile")
function toggleInlinePileQuickAdd() {
const drawer = document.getElementById('co-pile-quick-add-drawer');
if (!drawer) return;
if (drawer.style.display !== 'none') {
drawer.style.display = 'none';
return;
}
cashOutPileQuickAddDenoms = {};
cashOutPileQuickAddExpenses = [{ category: 'Supplies', desc: '', amount: '' }];
const yestKey = getLocalDateKey(new Date(Date.now() - 24 * 60 * 60 * 1000));
drawer.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
<span style="font-size:11.5px; font-weight:900; color:#38BDF8; text-transform:uppercase;">＋ Add Missing Envelope Directly Into Bi-Weekly Pile</span>
<button type="button" onclick="toggleInlinePileQuickAdd()" style="background:none; border:none; color:var(--text-muted); font-size:13px; font-weight:800; cursor:pointer;">✕</button>
</div>
<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:flex-end; margin-bottom:8px;">
<div>
<label style="display:block; font-size:10px; font-weight:800; color:var(--text-muted); margin-bottom:2px;">Date</label>
<div style="display:flex; gap:4px;">
<input type="date" id="co-pqa-date" value="${yestKey}" onchange="pullAuphanForPileQuickAdd(this.value)" class="notes-box" style="width:142px; min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12px;">
<button type="button" onclick="pullAuphanForPileQuickAdd(document.getElementById('co-pqa-date').value)" class="co-subtle-toggle-btn" style="border-color:#38BDF8; color:#38BDF8;">↻</button>
</div>
</div>
<div>
<label style="display:block; font-size:10px; font-weight:800; color:var(--green-zone); margin-bottom:2px;">Expected Cash (POS $)</label>
<input type="number" step="0.01" inputmode="decimal" id="co-pqa-poscash" placeholder="0.00" oninput="recalcPileQuickAddPreview()" class="co-denom-input" style="width:112px; font-size:13.5px; padding:6px;">
</div>
<div>
<label style="display:block; font-size:10px; font-weight:800; color:#38BDF8; margin-bottom:2px;">Non-Cash Cards ($)</label>
<input type="number" step="0.01" inputmode="decimal" id="co-pqa-poscard" placeholder="0.00" class="co-denom-input" style="width:112px; font-size:13.5px; padding:6px;">
</div>
<div>
<label style="display:block; font-size:10px; font-weight:800; color:var(--text-main); margin-bottom:2px;">Counted Cash ($)</label>
<input type="number" step="0.01" inputmode="decimal" id="co-pqa-counted" placeholder="Exact" oninput="recalcPileQuickAddPreview()" class="co-denom-input" style="width:112px; font-size:13.5px; padding:6px; color:var(--green-zone); border-color:rgba(16,185,129,0.5);">
</div>
<button type="button" onclick="setPileQuickAddExact()" class="co-subtle-toggle-btn active-chip" style="height:34px;">✓ Exact</button>
<button type="button" onclick="togglePileQuickAddBillsGrid()" class="co-subtle-toggle-btn" style="height:34px; border-color:#38BDF8; color:#38BDF8;">🧮 Bills Grid ▾</button>
<button type="button" onclick="const d=document.getElementById('co-pqa-extra-drawer'); d.style.display=d.style.display==='none'?'block':'none';" class="co-subtle-toggle-btn" style="height:34px;">🧾 Receipts / Sys Err ▾</button>
</div>
<div id="co-pqa-status" style="font-size:11px; font-weight:700; color:#38BDF8; margin-bottom:6px;">☁ Pulling Auphan for ${yestKey}…</div>
<div id="co-pqa-grid-drawer" style="display:none; background:var(--bg-dark); border:1px solid rgba(56,189,248,0.35); border-radius:9px; padding:8px 10px; margin-bottom:8px;"></div>
<div id="co-pqa-extra-drawer" style="display:none; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px; margin-bottom:8px;">
<div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:8px; margin-bottom:6px;">
<div>
<label style="display:block; font-size:10px; font-weight:700; color:var(--amber-zone); margin-bottom:2px;">Receipt / Paid-Out ($)</label>
<input type="number" step="0.01" min="0" inputmode="decimal" id="co-pqa-exp-amt" placeholder="0.00" oninput="recalcPileQuickAddPreview()" class="co-denom-input" style="font-size:12.5px; padding:5px;">
</div>
<div>
<label style="display:block; font-size:10px; font-weight:700; color:var(--text-muted); margin-bottom:2px;">Category</label>
<select id="co-pqa-exp-cat" style="width:100%; background:var(--bg-layer-2); color:var(--text-main); border:1px solid var(--card-border); border-radius:8px; padding:5px; font-size:11.5px;">
${CASHOUT_EXPENSE_CATEGORIES.map(c => `<option value="${escapeCashOutHtml(c)}">${escapeCashOutHtml(c)}</option>`).join('')}
</select>
</div>
<div>
<label style="display:block; font-size:10px; font-weight:700; color:var(--amber-zone); margin-bottom:2px;">Sys Error (Card as Cash)</label>
<input type="number" step="0.01" min="0" inputmode="decimal" id="co-pqa-syserr" placeholder="0.00" oninput="recalcPileQuickAddPreview()" class="co-denom-input" style="font-size:12.5px; padding:5px;">
</div>
</div>
<input type="text" id="co-pqa-exp-desc" placeholder="Receipt description / Admin note (optional)" class="notes-box" style="min-height:34px; margin-bottom:0; padding:6px 9px; font-size:12px;">
</div>
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
<span id="co-pqa-preview" style="font-size:11.5px; font-weight:700; color:var(--text-muted);">Expected in envelope: $0.00</span>
<button type="button" onclick="saveInlinePileQuickAdd()" class="btn btn-green" style="flex:none; padding:8px 16px; font-size:12px; border-radius:9px;">＋ Add to Bi-Weekly Pile ✓</button>
</div>
`;
drawer.style.display = 'block';
pullAuphanForPileQuickAdd(yestKey);
}

function pullAuphanForPileQuickAdd(dateKey) {
const stEl = document.getElementById('co-pqa-status');
if (stEl) { stEl.innerText = '☁ Pulling Auphan Cash Out Report for ' + dateKey + '…'; stEl.style.color = '#38BDF8'; }
const onRes = (res) => {
if (res && res.ok && res.data) {
const d = res.data;
const tips = Math.abs(Number(d.nonCashTips || d.cardTips || 0));
const netCash = d.netCashExclForeign !== undefined ? Number(d.netCashExclForeign) : Number(d.netCash || 0);
const nonCash = Number(d.nonCashTotal || d.cardTotal || 0);
const cInp = document.getElementById('co-pqa-poscash');
const bInp = document.getElementById('co-pqa-poscard');
if (cInp) cInp.value = netCash.toFixed(2);
if (bInp) bInp.value = nonCash.toFixed(2);
if (stEl) {
stEl.innerText = `✓ Auphan (${dateKey}): Expected Cash ${fmtCad(netCash)} · Non-Cash ${fmtCad(nonCash)} (Tips ${fmtCad(tips)} already deducted)`;
stEl.style.color = 'var(--green-zone)';
}
recalcPileQuickAddPreview();
} else if (stEl) {
stEl.innerText = 'Auphan returned no data for ' + dateKey + ' — enter amounts manually.';
stEl.style.color = 'var(--amber-zone)';
}
};
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run.withSuccessHandler(onRes).withFailureHandler(() => onRes({ ok: false })).getAuphanEodSummary(dateKey);
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(`${cloudWebAppUrl}${sep}action=getAuphanEod&date=${encodeURIComponent(dateKey)}&t=${Date.now()}`)
.then(r => r.json()).then(onRes).catch(() => onRes({ ok: false }));
} else {
onRes({ ok: false });
}
}

function togglePileQuickAddBillsGrid() {
const drawer = document.getElementById('co-pqa-grid-drawer');
if (!drawer) return;
if (drawer.style.display !== 'none') { drawer.style.display = 'none'; return; }
drawer.innerHTML = buildReusableBillsGridHtml('co-pqagrid', cashOutPileQuickAddDenoms, 'onPileQuickAddBillsInput', 'pqa', 'togglePileQuickAddBillsGrid()');
drawer.style.display = 'block';
}

function onPileQuickAddBillsInput(_k, denomId, rawVal, nextElId) {
const total = updateDenomObjAndUi(cashOutPileQuickAddDenoms, 'co-pqagrid', denomId, rawVal, nextElId);
const inp = document.getElementById('co-pqa-counted');
if (inp) { inp.value = total > 0 ? total.toFixed(2) : (denomId === '__clear__' ? '' : '0.00'); recalcPileQuickAddPreview(); }
}

function getPileQuickAddExpected() {
const posCash = Number(document.getElementById('co-pqa-poscash')?.value) || 0;
const expAmt = Math.max(0, Number(document.getElementById('co-pqa-exp-amt')?.value) || 0);
const sysErr = Math.max(0, Number(document.getElementById('co-pqa-syserr')?.value) || 0);
return Math.round((posCash - sysErr - expAmt) * 100) / 100;
}

function setPileQuickAddExact() {
const inp = document.getElementById('co-pqa-counted');
if (inp) { inp.value = getPileQuickAddExpected().toFixed(2); recalcPileQuickAddPreview(); }
}

function recalcPileQuickAddPreview() {
const prev = document.getElementById('co-pqa-preview');
if (!prev) return;
const expNet = getPileQuickAddExpected();
const cntRaw = document.getElementById('co-pqa-counted')?.value;
if (cntRaw === '' || cntRaw === undefined) {
prev.innerHTML = `Expected in envelope: <strong style="color:var(--green-zone);">${fmtCad(expNet)}</strong> (leave Counted blank to save as exact)`;
return;
}
const cnt = Number(cntRaw) || 0;
const diff = Math.round((cnt - expNet) * 100) / 100;
const diffTxt = Math.abs(diff) <= 0.05 ? '<span style="color:var(--green-zone);">✓ Exact</span>' : `<span style="color:${diff < 0 ? 'var(--red-zone)' : 'var(--amber-zone)'};">${diff < 0 ? 'Short ' : 'Over +'}${fmtCad(diff)}</span>`;
prev.innerHTML = `Expected: <strong>${fmtCad(expNet)}</strong> · Counted: <strong style="color:var(--green-zone);">${fmtCad(cnt)}</strong> · ${diffTxt}`;
}

function saveInlinePileQuickAdd() {
const dKey = document.getElementById('co-pqa-date')?.value || getLocalDateKey();
const posCash = Math.round((Number(document.getElementById('co-pqa-poscash')?.value) || 0) * 100) / 100;
const posCard = Math.round((Number(document.getElementById('co-pqa-poscard')?.value) || 0) * 100) / 100;
const expAmt = Math.max(0, Math.round((Number(document.getElementById('co-pqa-exp-amt')?.value) || 0) * 100) / 100);
const expCat = document.getElementById('co-pqa-exp-cat')?.value || 'Supplies';
const expDesc = (document.getElementById('co-pqa-exp-desc')?.value || '').trim();
const sysErr = Math.max(0, Math.round((Number(document.getElementById('co-pqa-syserr')?.value) || 0) * 100) / 100);
const cntRaw = document.getElementById('co-pqa-counted')?.value;
const expectedNet = Math.round((posCash - sysErr - expAmt) * 100) / 100;
const actualCounted = (cntRaw !== undefined && cntRaw !== '') ? Math.round(Number(cntRaw) * 100) / 100 : expectedNet;
const cleanExp = expAmt > 0 ? [{ category: normalizeExpenseCategoryName(expCat), desc: expDesc || expCat, amount: expAmt }] : [];
const newId = 'co_' + Date.now();
const newEntry = {
id: newId,
dateKey: dKey,
submittedTime: 'Admin Pile Entry',
createdAt: Date.now(),
updatedAt: Date.now(),
cashier: currentLoggedInUser || 'Admin',
posDataSource: document.getElementById('co-pqa-status')?.innerText.includes('✓ Auphan') ? 'Auphan API' : 'Admin Manual',
denomCounts: {},
adminDenomCounts: Object.assign({}, cashOutPileQuickAddDenoms),
coinRollsTotal: 0,
remainingFloat: CASHOUT_FLOAT_AMOUNT,
floatDiff: 0,
drawerTotal: Math.round((posCash + CASHOUT_FLOAT_AMOUNT) * 100) / 100,
floatAmount: CASHOUT_FLOAT_AMOUNT,
targetCashTake: posCash,
envelopeCash: posCash,
paidOuts: [],
paidOutsTotal: expAmt,
adminExpenses: cleanExp,
systemErrorAdj: sysErr,
posGrossCash: '',
cardTipsPaidOut: 0,
totalCashAccounted: actualCounted,
cardBatchTotal: posCard,
noSuspendedInvoices: true,
changeNeeded: [],
cashierNotes: '',
photoUrl: '',
posExpectedCash: posCash,
posExpectedCard: posCard,
posTotalSales: Math.round((posCash + posCard) * 100) / 100,
adminEnvelopeRecount: actualCounted,
shortageSurplus: Math.round((expectedNet - actualCounted) * 100) / 100,
netCashForBank: actualCounted,
cashVariance: Math.round((actualCounted - expectedNet) * 100) / 100,
cardVariance: 0,
status: 'Verified',
verifiedBy: currentLoggedInUser || 'Admin',
bankDeposited: false,
adminNotes: expAmt === 0 ? expDesc : ''
};
cashOutEntries.unshift(newEntry);
cashOutEntries.sort((a, b) => String(b.dateKey || '').localeCompare(String(a.dateKey || '')));
cashOutBatchSelectedIds[newId] = true;
saveCashOutProtectedVault(true, `Pile Quick Add (${dKey})`);
saveSombrerosState();
pushCashOutBatchToSheet([newEntry]);
renderAdminCashOutReconciliation();
showTopToast({ title: '✓ Added to Bi-Weekly Pile', message: `${dKey} (${fmtCad(actualCounted)}) added & checked.`, variant: 'ordered', durationMs: 2800 });
}

// =========================================================================
// 4) DEDICATED MULTI-DAY BATCH ENVELOPE ENTRY PAGE (14-15 DAYS AT ONCE!)
// =========================================================================
function buildDateRangeKeysList(startKey, endKey) {
const out = [];
if (!startKey || !endKey) return out;
const sParts = startKey.split('-').map(Number);
const eParts = endKey.split('-').map(Number);
let cur = new Date(sParts[0], sParts[1] - 1, sParts[2]);
const end = new Date(eParts[0], eParts[1] - 1, eParts[2]);
if (cur > end) { const tmp = cur; cur = end; end = tmp; }
let guard = 0;
while (cur <= end && guard < 35) {
out.push(getLocalDateKey(cur));
cur.setDate(cur.getDate() + 1);
guard++;
}
return out;
}

function formatBatchDayPretty(dateKey) {
try {
const p = String(dateKey || '').split('-').map(Number);
const dt = new Date(p[0], p[1] - 1, p[2]);
return dt.toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
} catch (e) { return dateKey; }
}

function makeBatchDraftRowForDate(dateKey) {
const existing = (cashOutEntries || []).find(e => e.dateKey === dateKey);
if (existing) {
const c = computeAdminCashOutVariances(existing);
const exExp = getEntryExpensesList(existing).map(x => ({
category: normalizeExpenseCategoryName(x.category),
desc: String(x.desc || ''),
amount: x.amount !== '' && x.amount != null ? Number(x.amount) : ''
}));
exExp.push({ category: 'Supplies', desc: '', amount: '' });
return {
rowId: 'br_' + dateKey + '_' + Math.random().toString(36).slice(2, 6),
existingId: existing.id,
alreadyInSystem: true,
bankDeposited: Boolean(existing.bankDeposited),
selected: !existing.bankDeposited,
dateKey: dateKey,
cashier: existing.cashier || (currentLoggedInUser || 'Admin'),
posCash: c.reportCash !== 0 ? c.reportCash.toFixed(2) : (existing.posExpectedCash !== '' && existing.posExpectedCash != null ? Number(existing.posExpectedCash).toFixed(2) : ''),
posCard: c.bankPaymentsAdjusted !== 0 ? Math.max(0, c.bankPaymentsAdjusted - c.sysErr).toFixed(2) : (existing.posExpectedCard !== '' && existing.posExpectedCard != null ? Number(existing.posExpectedCard).toFixed(2) : ''),
nonCashTips: Number(existing.cardTipsPaidOut || 0) > 0 ? Number(existing.cardTipsPaidOut).toFixed(2) : '',
sysErr: c.sysErr > 0 ? c.sysErr.toFixed(2) : '',
counted: existing.adminEnvelopeRecount !== '' && existing.adminEnvelopeRecount != null ? Number(existing.adminEnvelopeRecount).toFixed(2) : '',
expenses: exExp,
denoms: Object.assign({}, existing.adminDenomCounts || {}),
note: String(existing.adminNotes || existing.cashierNotes || ''),
auphanSynced: existing.posDataSource === 'Auphan API',
gridOpen: false,
detailsOpen: false
};
}
return {
rowId: 'br_' + dateKey + '_' + Math.random().toString(36).slice(2, 6),
existingId: null,
alreadyInSystem: false,
bankDeposited: false,
selected: true,
dateKey: dateKey,
cashier: currentLoggedInUser || 'Admin',
posCash: '',
posCard: '',
nonCashTips: '',
sysErr: '',
counted: '',
expenses: [{ category: 'Supplies', desc: '', amount: '' }],
denoms: {},
note: '',
auphanSynced: false,
gridOpen: false,
detailsOpen: false
};
}

function openAdminBatchEnvelopePage(returnToTab) {
cashOutBatchReturnTo = returnToTab || 'envelopes';
const today = new Date();
const endK = getLocalDateKey(today);
const startObj = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 13);
const startK = getLocalDateKey(startObj);
if (!cashOutBatchStartDate || !cashOutBatchEndDate) {
cashOutBatchStartDate = startK;
cashOutBatchEndDate = endK;
}
if (!cashOutBatchDraftRows || cashOutBatchDraftRows.length === 0) {
loadAdminBatchDateRange(cashOutBatchStartDate, cashOutBatchEndDate, true);
}
setAdminCashOutSubTab('batch');
}

function setAdminBatchPreset(preset) {
const now = new Date();
const y = now.getFullYear();
const m = now.getMonth();
let sObj, eObj;
if (preset === '14d') {
eObj = now;
sObj = new Date(y, m, now.getDate() - 13);
} else if (preset === '7d') {
eObj = now;
sObj = new Date(y, m, now.getDate() - 6);
} else if (preset === 'first15') {
sObj = new Date(y, m, 1);
eObj = new Date(y, m, 15);
} else if (preset === 'second15') {
sObj = new Date(y, m, 16);
eObj = new Date(y, m + 1, 0);
} else {
eObj = now;
sObj = new Date(y, m, now.getDate() - 13);
}
cashOutBatchStartDate = getLocalDateKey(sObj);
cashOutBatchEndDate = getLocalDateKey(eObj);
loadAdminBatchDateRange(cashOutBatchStartDate, cashOutBatchEndDate, true);
}

function loadAdminBatchDateRange(startKey, endKey, autoPullAuphan) {
cashOutBatchStartDate = startKey;
cashOutBatchEndDate = endKey;
const dates = buildDateRangeKeysList(startKey, endKey);
cashOutBatchDraftRows = dates.map(dk => makeBatchDraftRowForDate(dk));
renderAdminBatchEnvelopeWorkspace();
if (autoPullAuphan && dates.length > 0) {
pullAuphanForAllBatchRows();
}
}

function addSingleBlankBatchRow() {
let nextDate = getLocalDateKey();
if (cashOutBatchDraftRows.length > 0) {
const lastK = cashOutBatchDraftRows[cashOutBatchDraftRows.length - 1].dateKey;
const p = String(lastK || '').split('-').map(Number);
if (p.length === 3) {
const dt = new Date(p[0], p[1] - 1, p[2] + 1);
nextDate = getLocalDateKey(dt);
}
}
const row = makeBatchDraftRowForDate(nextDate);
row.selected = true;
cashOutBatchDraftRows.push(row);
renderAdminBatchEnvelopeWorkspace();
pullAuphanForSingleBatchRow(row.rowId);
}

function computeBatchRowMetrics(row) {
const posCash = row.posCash !== '' && row.posCash != null ? (Number(row.posCash) || 0) : 0;
const posCard = row.posCard !== '' && row.posCard != null ? (Number(row.posCard) || 0) : 0;
const sysErr = Math.max(0, Number(row.sysErr) || 0);
const expTot = Math.round((row.expenses || []).reduce((s, r) => s + (Number(r.amount) || 0), 0) * 100) / 100;
const expectedNet = Math.round((posCash - sysErr - expTot) * 100) / 100;
const hasCounted = row.counted !== '' && row.counted != null && !isNaN(Number(row.counted));
const actualCounted = hasCounted ? Math.round(Number(row.counted) * 100) / 100 : expectedNet;
const variance = hasCounted ? Math.round((actualCounted - expectedNet) * 100) / 100 : 0;
const bankAdj = Math.round((posCard + sysErr) * 100) / 100;
return { posCash, posCard, sysErr, expTot, expectedNet, hasCounted, actualCounted, variance, bankAdj };
}

function pullAuphanForAllBatchRows() {
const stEl = document.getElementById('co-batch-auphan-status');
if (stEl) {
stEl.innerText = `☁ Pulling Auphan Cash Out Report (${cashOutBatchStartDate} to ${cashOutBatchEndDate})…`;
stEl.style.color = '#38BDF8';
}
const applyRangeRes = (res) => {
if (res && res.ok && res.days && typeof res.days === 'object') {
let filled = 0;
cashOutBatchDraftRows.forEach(row => {
const d = res.days[row.dateKey];
if (!d) return;
const tips = Math.abs(Number(d.nonCashTips || d.cardTips || 0));
const netCash = d.netCashExclForeign !== undefined ? Number(d.netCashExclForeign) : Number(d.netCash || 0);
const nonCash = Number(d.nonCashTotal || d.cardTotal || 0);
row.posCash = netCash.toFixed(2);
row.posCard = nonCash.toFixed(2);
if (tips > 0) row.nonCashTips = tips.toFixed(2);
row.auphanSynced = true;
filled++;
});
renderAdminBatchEnvelopeWorkspace();
const stAfter = document.getElementById('co-batch-auphan-status');
if (stAfter) {
stAfter.innerText = `✓ Pulled Auphan POS for ${filled} day(s) in range (${cashOutBatchStartDate} → ${cashOutBatchEndDate}).`;
stAfter.style.color = 'var(--green-zone)';
}
} else {
if (stEl) {
stEl.innerText = 'Pulling day-by-day from Auphan (deploy Code-v139.js for instant 1-call range pull)…';
stEl.style.color = 'var(--amber-zone)';
}
const rowsToFetch = cashOutBatchDraftRows.filter(r => !r.auphanSynced).slice(0, 16);
let idx = 0;
const fetchNext = () => {
if (idx >= rowsToFetch.length) {
renderAdminBatchEnvelopeWorkspace();
const stDone = document.getElementById('co-batch-auphan-status');
if (stDone) { stDone.innerText = '✓ Finished pulling available Auphan daily reports.'; stDone.style.color = 'var(--green-zone)'; }
return;
}
const r = rowsToFetch[idx++];
pullAuphanForSingleBatchRow(r.rowId, () => setTimeout(fetchNext, 120));
};
if (rowsToFetch.length > 0) fetchNext();
}
};

if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run
.withSuccessHandler(applyRangeRes)
.withFailureHandler(() => applyRangeRes({ ok: false }))
.getAuphanEodRange(cashOutBatchStartDate, cashOutBatchEndDate);
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(`${cloudWebAppUrl}${sep}action=getAuphanEodRange&startDate=${encodeURIComponent(cashOutBatchStartDate)}&endDate=${encodeURIComponent(cashOutBatchEndDate)}&t=${Date.now()}`)
.then(r => r.json()).then(applyRangeRes).catch(() => applyRangeRes({ ok: false }));
} else {
applyRangeRes({ ok: false });
}
}

function pullAuphanForSingleBatchRow(rowId, onDoneCb) {
const row = cashOutBatchDraftRows.find(r => r.rowId === rowId);
if (!row) { if (onDoneCb) onDoneCb(); return; }
const onRes = (res) => {
if (res && res.ok && res.data) {
const d = res.data;
const tips = Math.abs(Number(d.nonCashTips || d.cardTips || 0));
const netCash = d.netCashExclForeign !== undefined ? Number(d.netCashExclForeign) : Number(d.netCash || 0);
const nonCash = Number(d.nonCashTotal || d.cardTotal || 0);
row.posCash = netCash.toFixed(2);
row.posCard = nonCash.toFixed(2);
if (tips > 0) row.nonCashTips = tips.toFixed(2);
row.auphanSynced = true;
if (!onDoneCb) renderAdminBatchEnvelopeWorkspace();
}
if (onDoneCb) onDoneCb();
};
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run.withSuccessHandler(onRes).withFailureHandler(() => onRes({ ok: false })).getAuphanEodSummary(row.dateKey);
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(`${cloudWebAppUrl}${sep}action=getAuphanEod&date=${encodeURIComponent(row.dateKey)}&t=${Date.now()}`)
.then(r => r.json()).then(onRes).catch(() => onRes({ ok: false }));
} else {
onRes({ ok: false });
}
}

function updateBatchRowField(rowId, field, value) {
const row = cashOutBatchDraftRows.find(r => r.rowId === rowId);
if (!row) return;
row[field] = value;
if (field === 'counted' && value !== '') row.selected = true;
if (field === 'dateKey') {
const ex = (cashOutEntries || []).find(e => e.dateKey === value);
row.existingId = ex ? ex.id : null;
row.alreadyInSystem = Boolean(ex);
renderAdminBatchEnvelopeWorkspace();
return;
}
refreshBatchRowBadgeAndTotals(rowId);
}

function setBatchRowExact(rowId) {
const row = cashOutBatchDraftRows.find(r => r.rowId === rowId);
if (!row) return;
const m = computeBatchRowMetrics(row);
row.counted = m.expectedNet.toFixed(2);
row.selected = true;
const inp = document.getElementById('co-br-counted-' + rowId);
if (inp) inp.value = row.counted;
const chk = document.getElementById('co-br-chk-' + rowId);
if (chk) chk.checked = true;
refreshBatchRowBadgeAndTotals(rowId);
}

function markAllBatchUncountedExact() {
cashOutBatchDraftRows.forEach(row => {
if (!row.selected) return;
if (row.counted === '' && row.posCash !== '') {
const m = computeBatchRowMetrics(row);
row.counted = m.expectedNet.toFixed(2);
}
});
renderAdminBatchEnvelopeWorkspace();
}

function toggleBatchRowBillsGrid(rowId) {
const row = cashOutBatchDraftRows.find(r => r.rowId === rowId);
if (!row) return;
row.gridOpen = !row.gridOpen;
renderAdminBatchEnvelopeWorkspace();
}

function toggleBatchRowDetails(rowId) {
const row = cashOutBatchDraftRows.find(r => r.rowId === rowId);
if (!row) return;
row.detailsOpen = !row.detailsOpen;
renderAdminBatchEnvelopeWorkspace();
}

function onBatchRowBillsGridInput(rowId, denomId, rawVal, nextElId) {
const row = cashOutBatchDraftRows.find(r => r.rowId === rowId);
if (!row) return;
if (!row.denoms) row.denoms = {};
const total = updateDenomObjAndUi(row.denoms, 'co-brgrid-' + rowId, denomId, rawVal, nextElId);
row.counted = total > 0 ? total.toFixed(2) : (denomId === '__clear__' ? '' : '0.00');
row.selected = true;
const inp = document.getElementById('co-br-counted-' + rowId);
if (inp) inp.value = row.counted;
const chk = document.getElementById('co-br-chk-' + rowId);
if (chk) chk.checked = true;
refreshBatchRowBadgeAndTotals(rowId);
}

function updateBatchRowExpense(rowId, expIdx, field, val) {
const row = cashOutBatchDraftRows.find(r => r.rowId === rowId);
if (!row) return;
if (!Array.isArray(row.expenses)) row.expenses = [{ category: 'Supplies', desc: '', amount: '' }];
if (!row.expenses[expIdx]) row.expenses[expIdx] = { category: 'Supplies', desc: '', amount: '' };
row.expenses[expIdx][field] = val;
const last = row.expenses[row.expenses.length - 1];
if (last && (String(last.desc || '').trim() !== '' || (last.amount !== '' && Number(last.amount) !== 0))) {
row.expenses.push({ category: 'Supplies', desc: '', amount: '' });
renderAdminBatchEnvelopeWorkspace();
return;
}
refreshBatchRowBadgeAndTotals(rowId);
}

function removeBatchRowExpense(rowId, expIdx) {
const row = cashOutBatchDraftRows.find(r => r.rowId === rowId);
if (!row || !Array.isArray(row.expenses)) return;
row.expenses.splice(expIdx, 1);
if (row.expenses.length === 0) row.expenses.push({ category: 'Supplies', desc: '', amount: '' });
renderAdminBatchEnvelopeWorkspace();
}

function refreshBatchRowBadgeAndTotals(rowId) {
const row = cashOutBatchDraftRows.find(r => r.rowId === rowId);
if (row) {
const m = computeBatchRowMetrics(row);
const badgeEl = document.getElementById('co-br-var-' + rowId);
if (badgeEl) {
if (!m.hasCounted) {
badgeEl.className = 'co-var-pill co-var-muted';
badgeEl.innerText = 'Exp: ' + fmtCad(m.expectedNet);
} else if (Math.abs(m.variance) <= 0.05) {
badgeEl.className = 'co-var-pill co-var-green';
badgeEl.innerText = '✓ Exact';
} else {
badgeEl.className = 'co-var-pill ' + (Math.abs(m.variance) <= 5 ? 'co-var-amber' : 'co-var-red');
badgeEl.innerText = (m.variance < 0 ? 'Short ' : 'Over +') + fmtCad(m.variance);
}
}
const exBtn = document.getElementById('co-br-exact-' + rowId);
if (exBtn) exBtn.innerText = '✓ ' + fmtCad(m.expectedNet);
}
updateBatchSummaryTotalsUI();
}

function updateBatchSummaryTotalsUI() {
const visibleRows = cashOutBatchHideExisting
? cashOutBatchDraftRows.filter(r => !r.alreadyInSystem)
: cashOutBatchDraftRows;
const selRows = visibleRows.filter(r => r.selected);
let totExpCash = 0, totReceipts = 0, totCounted = 0, totVar = 0, totCards = 0, countedRows = 0;
selRows.forEach(r => {
const m = computeBatchRowMetrics(r);
totExpCash += m.expectedNet;
totReceipts += m.expTot;
totCounted += m.actualCounted;
totVar += m.variance;
totCards += m.bankAdj;
if (m.hasCounted) countedRows++;
});
const html = `
<div style="display:flex; flex-wrap:wrap; gap:8px 16px; align-items:center; justify-content:space-between; font-size:12px; font-variant-numeric:tabular-nums;">
<span>Selected: <strong style="color:var(--text-main);">${selRows.length} day(s)</strong> <span style="color:var(--text-muted);">(${countedRows} counted)</span></span>
<span>Expected Cash: <strong style="color:var(--text-main);">${fmtCad(totExpCash)}</strong></span>
<span>Receipts: <strong style="color:var(--amber-zone);">${fmtCad(totReceipts)}</strong></span>
<span>Counted Cash: <strong style="color:var(--green-zone); font-size:14px;">${fmtCad(totCounted)}</strong></span>
<span>Net Diff: <strong style="color:${Math.abs(totVar) <= 0.05 ? 'var(--green-zone)' : (totVar < 0 ? 'var(--red-zone)' : 'var(--amber-zone)')};">${totVar > 0 ? '+' : ''}${fmtCad(totVar)}</strong></span>
<span>Cards: <strong style="color:#38BDF8;">${fmtCad(totCards)}</strong></span>
</div>`;
const topEl = document.getElementById('co-batch-totals-top');
const botEl = document.getElementById('co-batch-totals-bottom');
if (topEl) topEl.innerHTML = html;
if (botEl) botEl.innerHTML = html;
}

function renderAdminBatchEnvelopeWorkspace() {
const box = document.getElementById('co-batch-entry-workspace');
if (!box) return;
const visibleRows = cashOutBatchHideExisting
? cashOutBatchDraftRows.filter(r => !r.alreadyInSystem)
: cashOutBatchDraftRows;
const backLabel = cashOutBatchReturnTo === 'deposit' ? '← Back to Bi-Weekly Bank Run' : '← Back to Daily Envelopes';
const staffOpts = (employees || ['Admin']).filter(e => e && e !== 'Open Shift');

const rowsHtml = visibleRows.length === 0
? `<div class="history-card" style="text-align:center; color:var(--text-muted); font-size:13px;">All dates in this range are already logged. Uncheck "Hide Already Logged" to review/edit them, or pick a different date range above.</div>`
: visibleRows.map(row => {
const m = computeBatchRowMetrics(row);
const activeExpCount = (row.expenses || []).filter(r => Number(r.amount || 0) !== 0 || String(r.desc || '').trim() !== '').length;
const detailsBadge = (activeExpCount > 0 || m.sysErr > 0 || row.note)
? ` (${activeExpCount + (m.sysErr > 0 ? 1 : 0)})`
: '';
const varClass = !m.hasCounted ? 'co-var-muted' : (Math.abs(m.variance) <= 0.05 ? 'co-var-green' : (Math.abs(m.variance) <= 5 ? 'co-var-amber' : 'co-var-red'));
const varText = !m.hasCounted ? ('Exp: ' + fmtCad(m.expectedNet)) : (Math.abs(m.variance) <= 0.05 ? '✓ Exact' : ((m.variance < 0 ? 'Short ' : 'Over +') + fmtCad(m.variance)));

const gridHtml = row.gridOpen
? `<div style="margin-top:9px; padding:9px 10px; background:var(--bg-layer-2); border:1px solid rgba(56,189,248,0.4); border-radius:10px;">
${buildReusableBillsGridHtml('co-brgrid-' + row.rowId, row.denoms || {}, 'onBatchRowBillsGridInput', row.rowId, `toggleBatchRowBillsGrid('${row.rowId}')`)}
</div>` : '';

let detailsHtml = '';
if (row.detailsOpen) {
const expRows = (row.expenses || [{ category: 'Supplies', desc: '', amount: '' }]).map((er, eIdx) => {
const catSel = CASHOUT_EXPENSE_CATEGORIES.map(c => `<option value="${escapeCashOutHtml(c)}" ${normalizeExpenseCategoryName(er.category) === c ? 'selected' : ''}>${escapeCashOutHtml(c)}</option>`).join('');
return `<div style="display:grid; grid-template-columns:130px 1fr 86px 26px; gap:6px; align-items:center; margin-bottom:5px;">
<select onchange="updateBatchRowExpense('${row.rowId}', ${eIdx}, 'category', this.value)" style="background:var(--bg-dark); color:var(--text-main); border:1px solid var(--card-border); border-radius:7px; padding:5px; font-size:11px;">${catSel}</select>
<input type="text" value="${escapeCashOutHtml(er.desc || '')}" placeholder="Receipt description..." oninput="updateBatchRowExpense('${row.rowId}', ${eIdx}, 'desc', this.value)" class="notes-box" style="min-height:30px; margin-bottom:0; padding:4px 8px; font-size:11.5px;">
<input type="number" step="0.01" inputmode="decimal" value="${escapeCashOutHtml(er.amount !== '' && er.amount != null ? er.amount : '')}" placeholder="0.00" oninput="updateBatchRowExpense('${row.rowId}', ${eIdx}, 'amount', this.value)" class="co-denom-input" style="padding:4px 6px; font-size:12px;">
<button type="button" onclick="removeBatchRowExpense('${row.rowId}', ${eIdx})" style="background:none; border:none; color:var(--text-muted); font-size:13px; cursor:pointer;">✕</button>
</div>`;
}).join('');

detailsHtml = `<div style="margin-top:9px; padding:10px 11px; background:var(--bg-layer-2); border:1px solid var(--card-border); border-radius:10px;">
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:8px; margin-bottom:9px;">
<div>
<label style="display:block; font-size:10px; font-weight:800; color:#38BDF8; margin-bottom:2px;">Non-Cash / Cards ($)</label>
<input type="number" step="0.01" inputmode="decimal" value="${escapeCashOutHtml(row.posCard)}" placeholder="0.00" oninput="updateBatchRowField('${row.rowId}', 'posCard', this.value)" class="co-denom-input" style="font-size:12.5px; padding:5px;">
</div>
<div>
<label style="display:block; font-size:10px; font-weight:800; color:var(--amber-zone); margin-bottom:2px;">Sys Error (Card as Cash $)</label>
<input type="number" step="0.01" min="0" inputmode="decimal" value="${escapeCashOutHtml(row.sysErr)}" placeholder="0.00" oninput="updateBatchRowField('${row.rowId}', 'sysErr', this.value)" class="co-denom-input" style="font-size:12.5px; padding:5px;">
</div>
<div>
<label style="display:block; font-size:10px; font-weight:700; color:var(--text-muted); margin-bottom:2px;">Non-Cash Tips ($)</label>
<input type="number" step="0.01" min="0" inputmode="decimal" value="${escapeCashOutHtml(row.nonCashTips)}" placeholder="0.00" oninput="updateBatchRowField('${row.rowId}', 'nonCashTips', this.value)" class="co-denom-input" style="font-size:12.5px; padding:5px;">
</div>
<div>
<label style="display:block; font-size:10px; font-weight:700; color:var(--text-muted); margin-bottom:2px;">Cashier</label>
<select onchange="updateBatchRowField('${row.rowId}', 'cashier', this.value)" style="width:100%; background:var(--bg-dark); color:var(--text-main); border:1px solid var(--card-border); border-radius:8px; padding:6px; font-size:12px;">
${staffOpts.map(st => `<option value="${escapeCashOutHtml(st)}" ${row.cashier === st ? 'selected' : ''}>${escapeCashOutHtml(st)}</option>`).join('')}
</select>
</div>
</div>
<div style="font-size:10px; font-weight:800; color:var(--brand-teal); text-transform:uppercase; margin-bottom:4px;">Staff Receipts / Paid-Outs Inside Envelope (All Bookkeeping Categories)</div>
${expRows}
<div style="margin-top:6px;">
<input type="text" value="${escapeCashOutHtml(row.note)}" placeholder="Optional admin note for Patty / books..." oninput="updateBatchRowField('${row.rowId}', 'note', this.value)" class="notes-box" style="min-height:32px; margin-bottom:0; padding:5px 9px; font-size:12px;">
</div>
</div>`;
}

return `<div class="history-card" style="padding:10px 12px; margin-bottom:8px; border-left:4px solid ${row.bankDeposited ? '#38BDF8' : (row.alreadyInSystem ? 'var(--brand-teal)' : (row.selected ? 'var(--green-zone)' : 'var(--card-border)'))}; opacity:${row.selected ? '1' : '0.68'};">
<div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
<div style="display:flex; align-items:center; gap:8px; min-width:175px;">
<input type="checkbox" id="co-br-chk-${row.rowId}" ${row.selected ? 'checked' : ''} onchange="updateBatchRowField('${row.rowId}', 'selected', this.checked)" style="width:17px; height:17px; accent-color:var(--green-zone);">
<div>
<div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
<strong style="font-size:13px; color:var(--text-main);">${formatBatchDayPretty(row.dateKey)}</strong>
<input type="date" value="${row.dateKey}" onchange="updateBatchRowField('${row.rowId}', 'dateKey', this.value)" style="background:transparent; border:none; color:var(--text-muted); font-size:11px; width:108px; padding:0;">
${row.alreadyInSystem ? `<span style="font-size:9.5px; font-weight:800; padding:1px 6px; border-radius:999px; background:rgba(32,227,178,0.14); color:var(--brand-teal);">${row.bankDeposited ? '🏦 Banked' : '✓ In Safe'}</span>` : ''}
${row.auphanSynced ? `<span style="font-size:9.5px; font-weight:800; color:#38BDF8;">☁</span>` : ''}
</div>
<div style="font-size:10.5px; color:var(--text-muted);">
Cards: <strong style="color:#38BDF8;">${fmtCad(m.bankAdj)}</strong>${m.expTot > 0 ? ` · Receipts: <strong style="color:var(--amber-zone);">−${fmtCad(m.expTot)}</strong>` : ''}${m.sysErr > 0 ? ` · SysErr: <strong style="color:var(--amber-zone);">−${fmtCad(m.sysErr)}</strong>` : ''}
</div>
</div>
</div>

<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-left:auto;">
<div style="display:flex; flex-direction:column;">
<span style="font-size:9px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">POS Cash ($)</span>
<div style="display:flex; align-items:center; gap:3px;">
<input type="number" step="0.01" inputmode="decimal" value="${escapeCashOutHtml(row.posCash)}" placeholder="0.00" oninput="updateBatchRowField('${row.rowId}', 'posCash', this.value)" class="co-denom-input" style="width:92px; padding:5px 6px; font-size:13px;">
<button type="button" onclick="pullAuphanForSingleBatchRow('${row.rowId}')" title="Pull Auphan for this date" style="background:var(--bg-layer-2); border:1px solid var(--card-border); color:#38BDF8; padding:5px 6px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer;">↻</button>
</div>
</div>
<div style="display:flex; flex-direction:column;">
<span style="font-size:9px; font-weight:800; color:var(--green-zone); text-transform:uppercase;">Counted ($)</span>
<input type="number" step="0.01" inputmode="decimal" id="co-br-counted-${row.rowId}" value="${escapeCashOutHtml(row.counted)}" placeholder="${m.expectedNet.toFixed(2)}" oninput="updateBatchRowField('${row.rowId}', 'counted', this.value)" class="co-denom-input" style="width:96px; padding:5px 6px; font-size:13.5px; color:var(--green-zone); border-color:rgba(16,185,129,0.5);">
</div>
<button type="button" id="co-br-exact-${row.rowId}" onclick="setBatchRowExact('${row.rowId}')" class="co-subtle-toggle-btn active-chip" style="margin-top:12px; padding:5px 8px; font-size:10.5px;">✓ ${fmtCad(m.expectedNet)}</button>
<span id="co-br-var-${row.rowId}" class="co-var-pill ${varClass}" style="margin-top:12px; font-size:10.5px;">${varText}</span>
<button type="button" onclick="toggleBatchRowBillsGrid('${row.rowId}')" class="co-subtle-toggle-btn" style="margin-top:12px; padding:5px 8px; font-size:10.5px; border-color:#38BDF8; color:#38BDF8;">🧮 Bills ${row.gridOpen ? '▲' : '▾'}</button>
<button type="button" onclick="toggleBatchRowDetails('${row.rowId}')" class="co-subtle-toggle-btn ${activeExpCount > 0 || m.sysErr > 0 ? 'warn-chip' : ''}" style="margin-top:12px; padding:5px 8px; font-size:10.5px;">🧾 Receipts${detailsBadge} ${row.detailsOpen ? '▲' : '▾'}</button>
</div>
</div>
${gridHtml}
${detailsHtml}
</div>`;
}).join('');

box.innerHTML = `
<div class="co-step-card" style="border-left:4px solid var(--green-zone);">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
<div>
<button type="button" onclick="setAdminCashOutSubTab('${cashOutBatchReturnTo}')" class="co-subtle-toggle-btn" style="margin-bottom:5px;">${backLabel}</button>
<div style="font-size:15.5px; font-weight:900; color:var(--text-main);">Multi-Day Envelope Batch Entry</div>
<div style="font-size:11px; color:var(--text-muted);">Load 14–15 days at once, auto-pull expected Auphan cash, count with the drop-down bill grid, and submit together.</div>
</div>
<button type="button" onclick="pullAuphanForAllBatchRows()" class="btn btn-primary" style="flex:none; padding:9px 14px; font-size:12px; border-radius:10px;">
☁ Pull Auphan for All Dates
</button>
</div>

<div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:space-between; padding:9px 11px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px; margin-bottom:8px;">
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
<label style="font-size:10.5px; font-weight:800; color:var(--text-muted);">From:</label>
<input type="date" id="co-batch-start-inp" value="${cashOutBatchStartDate}" onchange="loadAdminBatchDateRange(this.value, document.getElementById('co-batch-end-inp').value, true)" class="notes-box" style="width:136px; min-height:32px; margin-bottom:0; padding:4px 8px; font-size:12px;">
<label style="font-size:10.5px; font-weight:800; color:var(--text-muted);">To:</label>
<input type="date" id="co-batch-end-inp" value="${cashOutBatchEndDate}" onchange="loadAdminBatchDateRange(document.getElementById('co-batch-start-inp').value, this.value, true)" class="notes-box" style="width:136px; min-height:32px; margin-bottom:0; padding:4px 8px; font-size:12px;">
</div>
<div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">
<button type="button" class="co-subtle-toggle-btn" onclick="setAdminBatchPreset('14d')">Last 14d</button>
<button type="button" class="co-subtle-toggle-btn" onclick="setAdminBatchPreset('7d')">Last 7d</button>
<button type="button" class="co-subtle-toggle-btn" onclick="setAdminBatchPreset('first15')">1st–15th</button>
<button type="button" class="co-subtle-toggle-btn" onclick="setAdminBatchPreset('second15')">16th–End</button>
<button type="button" class="co-subtle-toggle-btn active-chip" onclick="addSingleBlankBatchRow()">＋ Add Date</button>
</div>
</div>

<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
<span id="co-batch-auphan-status" style="font-size:11px; font-weight:700; color:var(--text-muted);">Showing ${visibleRows.length} day(s) · Tap "Pull Auphan for All Dates" to refresh expected cash.</span>
<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
<label style="display:inline-flex; align-items:center; gap:5px; font-size:11px; font-weight:700; color:var(--text-secondary); cursor:pointer;">
<input type="checkbox" ${cashOutBatchHideExisting ? 'checked' : ''} onchange="cashOutBatchHideExisting = this.checked; renderAdminBatchEnvelopeWorkspace();">
<span>Hide Already Logged</span>
</label>
<button type="button" onclick="markAllBatchUncountedExact()" class="co-subtle-toggle-btn active-chip">✓ Mark Uncounted as Exact</button>
</div>
</div>

<div id="co-batch-totals-top" style="padding:9px 12px; background:var(--bg-layer-2); border:1px solid var(--card-border); border-radius:10px;"></div>
</div>

${rowsHtml}

<div class="co-step-card" style="position:sticky; bottom:10px; z-index:40; border:1.5px solid var(--green-zone); box-shadow:0 10px 28px rgba(0,0,0,0.5);">
<div id="co-batch-totals-bottom" style="margin-bottom:10px;"></div>
<div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:flex-end;">
<button type="button" onclick="setAdminCashOutSubTab('${cashOutBatchReturnTo}')" class="btn btn-secondary" style="flex:none; padding:10px 14px; font-size:12px;">Cancel</button>
<button type="button" onclick="saveAdminBatchEnvelopes(false)" class="co-subtle-toggle-btn active-chip" style="padding:10px 16px; border-radius:10px; font-size:12.5px;">✓ Save Selected Envelopes</button>
<button type="button" onclick="saveAdminBatchEnvelopes(true)" class="btn btn-green" style="flex:none; padding:10px 18px; font-size:12.5px;">✓ Save All &amp; Go to Bi-Weekly Bank Run ➔</button>
</div>
</div>
`;
updateBatchSummaryTotalsUI();
}

function pushCashOutBatchToSheet(entriesArr) {
if (!Array.isArray(entriesArr) || entriesArr.length === 0) return;
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run.withSuccessHandler(() => {}).withFailureHandler(() => {}).saveSombrerosCashOutBatch(entriesArr);
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, {
method: 'POST',
body: JSON.stringify({ action: 'saveCashOutBatch', entries: entriesArr })
}).catch(() => {});
}
}

function saveAdminBatchEnvelopes(goToBankRun) {
const visibleRows = cashOutBatchHideExisting
? cashOutBatchDraftRows.filter(r => !r.alreadyInSystem)
: cashOutBatchDraftRows;
const selRows = visibleRows.filter(r => r.selected && (r.posCash !== '' || r.counted !== '' || r.posCard !== ''));
if (selRows.length === 0) {
showInfo('Select at least one day with cash or card figures before saving.');
return;
}
const savedEntries = [];
const nowTs = Date.now();
selRows.forEach((row, idx) => {
const m = computeBatchRowMetrics(row);
const cleanExp = (row.expenses || [])
.map(x => ({ category: normalizeExpenseCategoryName(x.category), desc: String(x.desc || '').trim(), amount: Math.round((Number(x.amount) || 0) * 100) / 100 }))
.filter(x => x.amount !== 0 || x.desc !== '');
const expTot = Math.round(cleanExp.reduce((s, r) => s + r.amount, 0) * 100) / 100;
const expectedNet = Math.round((m.posCash - m.sysErr - expTot) * 100) / 100;
const actualCounted = m.hasCounted ? m.actualCounted : expectedNet;
const shortage = Math.round((expectedNet - actualCounted) * 100) / 100;
const existingIdx = row.existingId ? cashOutEntries.findIndex(e => e.id === row.existingId) : -1;

let entryObj;
if (existingIdx !== -1) {
const prev = cashOutEntries[existingIdx];
entryObj = Object.assign({}, prev, {
dateKey: row.dateKey,
cashier: row.cashier || prev.cashier || 'Admin',
posDataSource: row.auphanSynced ? 'Auphan API' : (prev.posDataSource || 'Admin Batch'),
posExpectedCash: m.posCash,
posExpectedCard: m.posCard,
cardBatchTotal: m.posCard,
cardTipsPaidOut: Number(row.nonCashTips || prev.cardTipsPaidOut || 0),
systemErrorAdj: m.sysErr,
adminExpenses: cleanExp,
paidOutsTotal: expTot,
adminDenomCounts: Object.assign({}, row.denoms || {}),
adminEnvelopeRecount: actualCounted,
totalCashAccounted: actualCounted,
shortageSurplus: shortage,
netCashForBank: actualCounted,
cashVariance: Math.round((actualCounted - expectedNet) * 100) / 100,
posTotalSales: Math.round((m.posCash + m.posCard) * 100) / 100,
status: 'Verified',
verifiedBy: currentLoggedInUser || 'Admin',
adminNotes: row.note || prev.adminNotes || '',
updatedAt: nowTs + idx
});
cashOutEntries[existingIdx] = entryObj;
} else {
entryObj = {
id: 'co_' + (nowTs + idx) + '_' + Math.random().toString(36).slice(2, 5),
dateKey: row.dateKey,
submittedTime: 'Admin Batch',
createdAt: nowTs + idx,
updatedAt: nowTs + idx,
cashier: row.cashier || currentLoggedInUser || 'Admin',
posDataSource: row.auphanSynced ? 'Auphan API' : 'Admin Batch',
denomCounts: {},
adminDenomCounts: Object.assign({}, row.denoms || {}),
coinRollsTotal: 0,
remainingFloat: CASHOUT_FLOAT_AMOUNT,
floatDiff: 0,
drawerTotal: Math.round((m.posCash + CASHOUT_FLOAT_AMOUNT) * 100) / 100,
floatAmount: CASHOUT_FLOAT_AMOUNT,
targetCashTake: m.posCash,
envelopeCash: m.posCash,
paidOuts: [],
paidOutsTotal: expTot,
adminExpenses: cleanExp,
systemErrorAdj: m.sysErr,
posGrossCash: '',
cardTipsPaidOut: Number(row.nonCashTips || 0),
totalCashAccounted: actualCounted,
cardBatchTotal: m.posCard,
noSuspendedInvoices: true,
changeNeeded: [],
cashierNotes: '',
photoUrl: '',
posExpectedCash: m.posCash,
posExpectedCard: m.posCard,
posTotalSales: Math.round((m.posCash + m.posCard) * 100) / 100,
adminEnvelopeRecount: actualCounted,
shortageSurplus: shortage,
netCashForBank: actualCounted,
cashVariance: Math.round((actualCounted - expectedNet) * 100) / 100,
cardVariance: 0,
status: 'Verified',
verifiedBy: currentLoggedInUser || 'Admin',
bankDeposited: false,
adminNotes: row.note || ''
};
cashOutEntries.unshift(entryObj);
}
if (!entryObj.bankDeposited) {
cashOutBatchSelectedIds[entryObj.id] = true;
}
savedEntries.push(entryObj);
});

cashOutEntries.sort((a, b) => String(b.dateKey || '').localeCompare(String(a.dateKey || '')));
cashOutBatchDraftRows = [];
saveCashOutProtectedVault(true, `Batch Entry (${savedEntries.length} envelopes)`);
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('cashout', 'admin_batch_envelopes_saved', `Saved ${savedEntries.length} daily cash-out envelopes in batch`, { count: savedEntries.length, dates: savedEntries.map(e => e.dateKey) });
}
saveSombrerosState(true);
pushCashOutBatchToSheet(savedEntries);

const destTab = goToBankRun ? 'deposit' : (cashOutBatchReturnTo || 'envelopes');
setAdminCashOutSubTab(destTab);
renderAdminCashOutReconciliation();
showTopToast({
title: `✓ Saved ${savedEntries.length} Daily Envelope(s)`,
message: goToBankRun ? 'All envelopes are checked in Step 2A — ready for your Bi-Weekly Bank Run.' : 'Saved to Protected Vault & Google Sheet Cash_Outs tab.',
variant: 'ordered',
durationMs: 3600
});
}

// =========================================================================
// 5) SUCCINCT, BOOKKEEPING-READY EXCEL WORKBOOK (.XLSX) EXPORT FOR PATTY
// =========================================================================
function exportCashOutBookkeepingExcel(scopeType, scopeKey) {
let entries = [];
let batches = [];
let periodLabel = '';
let fileTag = '';

if (scopeType === 'batch' && scopeKey) {
const b = (cashOutBankDeposits || []).find(x => x.id === scopeKey);
if (!b) { showInfo('Bank run record not found.'); return; }
batches = [b];
const idSet = new Set(Array.isArray(b.envelopeIds) ? b.envelopeIds : []);
entries = (cashOutEntries || []).filter(e => idSet.has(e.id)).sort((a, b2) => String(a.dateKey).localeCompare(String(b2.dateKey)));
periodLabel = `Bi-Weekly Bank Run (${b.depositDate} · Envelopes ${b.dateRange || ''})`;
fileTag = `BankRun_${b.depositDate}`;
} else if (scopeType === 'selected_pile') {
entries = getSelectedBatchEnvelopes().sort((a, b2) => String(a.dateKey).localeCompare(String(b2.dateKey)));
if (entries.length === 0) { showInfo('Select at least one envelope in the bi-weekly pile first.'); return; }
const chefAmt = Math.max(0, Math.round((Number(cashOutBatchChefPayout) || 0) * 100) / 100);
const extras = (cashOutBatchExtraPayouts || []).filter(r => Number(r.amount || 0) > 0);
const envSum = Math.round(entries.reduce((s, e) => s + computeAdminCashOutVariances(e).actualEnvelopeCash, 0) * 100) / 100;
const paySum = Math.round((chefAmt + extras.reduce((s, r) => s + Number(r.amount || 0), 0)) * 100) / 100;
batches = [{
depositDate: getLocalDateKey() + ' (Draft Pile)',
envelopeCount: entries.length,
dateRange: `${entries[0].dateKey} to ${entries[entries.length - 1].dateKey}`,
envelopesTotal: envSum,
chefPayout: chefAmt,
chefNote: cashOutBatchChefNote || '',
extraPayouts: extras,
payoutsTotal: paySum,
expectedTotal: Math.round((envSum - paySum) * 100) / 100,
countedTotal: Math.round((envSum - paySum) * 100) / 100,
variance: 0,
notes: 'Preview export before finalizing bank deposit'
}];
periodLabel = `Bi-Weekly Pile (${entries[0].dateKey} to ${entries[entries.length - 1].dateKey})`;
fileTag = `BiWeeklyPile_${entries[0].dateKey}_to_${entries[entries.length - 1].dateKey}`;
} else {
const mKey = scopeKey || cashOutLedgerMonth || getLocalDateKey().slice(0, 7);
entries = (cashOutEntries || []).filter(e => String(e.dateKey || '').startsWith(mKey)).sort((a, b2) => String(a.dateKey).localeCompare(String(b2.dateKey)));
batches = (cashOutBankDeposits || []).filter(b => String(b.depositDate || '').startsWith(mKey)).sort((a, b2) => String(a.depositDate).localeCompare(String(b2.depositDate)));
periodLabel = `Monthly Bookkeeping Report — ${mKey}`;
fileTag = mKey;
}

if (typeof XLSX === 'undefined') {
showInfo('Excel generator is offline — exporting clean CSV instead.');
exportCashOutMonthCsv(scopeKey || cashOutLedgerMonth || getLocalDateKey().slice(0, 7));
return;
}

let totPosCash = 0, totSysErr = 0, totAdjCash = 0, totCardsAdj = 0, totSales = 0;
let totDailyReceipts = 0, totExpectedEnv = 0, totActualCounted = 0, totOverShort = 0;
let totUnbankedSafe = 0;
const catTotals = {};
const itemizedReceipts = [];

entries.forEach(e => {
const c = computeAdminCashOutVariances(e);
const overShort = Math.round((c.actualEnvelopeCash - c.expectedNetCashForBank) * 100) / 100;
totPosCash += c.reportCash;
totSysErr += c.sysErr;
totAdjCash += c.cashPayments;
totCardsAdj += c.bankPaymentsAdjusted;
totSales += c.totalSalesCalc;
totDailyReceipts += c.cashExpensesTotal;
totExpectedEnv += c.expectedNetCashForBank;
totActualCounted += c.actualEnvelopeCash;
totOverShort += overShort;
if (!e.bankDeposited) totUnbankedSafe += c.actualEnvelopeCash;

getEntryExpensesList(e).forEach(r => {
const amt = Math.round((Number(r.amount) || 0) * 100) / 100;
if (amt === 0 && !String(r.desc || '').trim()) return;
const cat = normalizeExpenseCategoryName(r.category);
catTotals[cat] = Math.round(((catTotals[cat] || 0) + amt) * 100) / 100;
itemizedReceipts.push([e.dateKey, 'Daily Envelope', cat, String(r.desc || ''), amt]);
});
});

let totBatchPayouts = 0, totBankDeposited = 0, totBankVar = 0;
batches.forEach(b => {
const chefAmt = Math.round((Number(b.chefPayout) || 0) * 100) / 100;
if (chefAmt > 0) {
catTotals['CHEF Payroll (Cash)'] = Math.round(((catTotals['CHEF Payroll (Cash)'] || 0) + chefAmt) * 100) / 100;
itemizedReceipts.push([b.depositDate, 'Bi-Weekly Bank Run', 'CHEF Payroll (Cash)', b.chefNote || 'Bi-weekly Chef cash payroll', chefAmt]);
}
(b.extraPayouts || []).forEach(r => {
const amt = Math.round((Number(r.amount) || 0) * 100) / 100;
if (amt <= 0) return;
const cat = normalizeExpenseCategoryName(r.category);
catTotals[cat] = Math.round(((catTotals[cat] || 0) + amt) * 100) / 100;
itemizedReceipts.push([b.depositDate, 'Bi-Weekly Bank Run', cat, String(r.desc || ''), amt]);
});
totBatchPayouts += Number(b.payoutsTotal || chefAmt || 0);
totBankDeposited += Number(b.countedTotal || 0);
totBankVar += Number(b.variance || 0);
});

const r2 = n => Math.round(Number(n || 0) * 100) / 100;
const wb = XLSX.utils.book_new();
const CURR_FMT = '$#,##0.00;($#,##0.00);"-"';

// ---- SHEET 1: Summary (For Books) ----
const sumRows = [
['SOMBREROS MEXICAN PRODUCTS & TAQUERIA — CASH-OUT SUMMARY (FOR BOOKS)', ''],
['Period:', periodLabel],
['Generated:', new Date().toLocaleString()],
['Prepared By:', currentLoggedInUser || 'Admin'],
['', ''],
['1. SALES SUMMARY', 'Amount (CAD)'],
['Adjusted Cash Sales (Net of Tips & Sys Errors)', r2(totAdjCash)],
['Non-Cash / Bank Payments (MC, Visa, Debit + Sys Errors)', r2(totCardsAdj)],
['Total Sales', r2(totSales)],
['System Errors Reclassified (Card Rung as Cash)', r2(totSysErr)],
['', ''],
['2. CASH RECONCILIATION', 'Amount (CAD)'],
['POS Net Cash Excl. Foreign $ (Before Receipts)', r2(totPosCash)],
['Less: Daily Cash Receipts Paid Out from Till/Envelopes', -r2(totDailyReceipts)],
['Expected Cash Across Envelopes (' + entries.length + ' days)', r2(totExpectedEnv)],
['Actual Cash Counted Across Envelopes', r2(totActualCounted)],
['Cash Over / (Short) Variance', r2(totOverShort)],
['Less: Bi-Weekly Chef & Safe Cash Payouts', -r2(totBatchPayouts)],
['Net Cash Deposited to Bank (' + batches.length + ' bank run(s))', r2(totBankDeposited)],
['Cash Still Remaining in Safe (Unbanked)', r2(totUnbankedSafe)],
['', ''],
['3. CASH EXPENSES & PAYOUTS BY CATEGORY', 'Amount (CAD)']
];
const sortedCats = Object.entries(catTotals).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
if (sortedCats.length === 0) {
sumRows.push(['(No cash receipts or payouts recorded)', 0]);
} else {
sortedCats.forEach(([cat, amt]) => sumRows.push([cat, r2(amt)]));
sumRows.push(['TOTAL CASH RECEIPTS & PAYOUTS', r2(totDailyReceipts + totBatchPayouts)]);
}

const wsSum = XLSX.utils.aoa_to_sheet(sumRows);
wsSum['!cols'] = [{ wch: 52 }, { wch: 20 }];
for (let r = 6; r < sumRows.length; r++) {
const cell = wsSum[XLSX.utils.encode_cell({ r, c: 1 })];
if (cell && typeof cell.v === 'number') cell.z = CURR_FMT;
}
XLSX.utils.book_append_sheet(wb, wsSum, 'Summary (For Books)');

// ---- SHEET 2: Daily Cash-Outs ----
const dailyHeader = [
'Date', 'Cashier', 'POS Net Cash', 'Sys Error (Card as Cash)', 'Adj. Cash Sales',
'Non-Cash (Cards)', 'Total Sales', 'Cash Receipts', 'Expected in Env.',
'Actual Counted', 'Over / (Short)', 'Status', 'Banked', 'Closing Float Breakdown', 'Receipts & Notes'
];
const dailyRows = [dailyHeader];
entries.forEach(e => {
const c = computeAdminCashOutVariances(e);
const overShort = r2(c.actualEnvelopeCash - c.expectedNetCashForBank);
const expStr = getEntryExpensesList(e)
.filter(r => Number(r.amount || 0) !== 0 || String(r.desc || '').trim() !== '')
.map(r => `${normalizeExpenseCategoryName(r.category)}: $${Number(r.amount || 0).toFixed(2)}${r.desc ? ' (' + r.desc + ')' : ''}`)
.join('; ');
const notesCombined = [expStr, e.adminNotes || e.cashierNotes || ''].filter(Boolean).join(' | ');
dailyRows.push([
e.dateKey, e.cashier || '', r2(c.reportCash), r2(c.sysErr), r2(c.cashPayments),
r2(c.bankPaymentsAdjusted), r2(c.totalSalesCalc), r2(c.cashExpensesTotal),
r2(c.expectedNetCashForBank), r2(c.actualEnvelopeCash), overShort,
e.status || 'Pending', e.bankDeposited ? 'Yes' : 'No', (typeof getEntryFloatSummaryText === 'function' ? getEntryFloatSummaryText(e) : (e.floatBreakdownText || '')), notesCombined
]);
});
dailyRows.push([
'TOTAL (' + entries.length + ' days)', '', r2(totPosCash), r2(totSysErr), r2(totAdjCash),
r2(totCardsAdj), r2(totSales), r2(totDailyReceipts), r2(totExpectedEnv),
r2(totActualCounted), r2(totOverShort), '', '', '', ''
]);
const wsDaily = XLSX.utils.aoa_to_sheet(dailyRows);
wsDaily['!cols'] = [
{ wch: 12 }, { wch: 13 }, { wch: 14 }, { wch: 16 }, { wch: 14 },
{ wch: 15 }, { wch: 14 }, { wch: 13 }, { wch: 15 },
{ wch: 14 }, { wch: 13 }, { wch: 11 }, { wch: 9 }, { wch: 36 }, { wch: 42 }
];
for (let r = 1; r < dailyRows.length; r++) {
for (let c = 2; c <= 10; c++) {
const cell = wsDaily[XLSX.utils.encode_cell({ r, c })];
if (cell && typeof cell.v === 'number') cell.z = CURR_FMT;
}
}
XLSX.utils.book_append_sheet(wb, wsDaily, 'Daily Cash-Outs');

// ---- SHEET 3: Receipts & Payouts ----
const recRows = [['Date', 'Source', 'Category', 'Description', 'Amount (CAD)']];
itemizedReceipts.sort((a, b) => String(a[0]).localeCompare(String(b[0]))).forEach(r => recRows.push(r));
recRows.push(['TOTAL', '', '', itemizedReceipts.length + ' item(s)', r2(totDailyReceipts + totBatchPayouts)]);
const wsRec = XLSX.utils.aoa_to_sheet(recRows);
wsRec['!cols'] = [{ wch: 13 }, { wch: 20 }, { wch: 22 }, { wch: 38 }, { wch: 15 }];
for (let r = 1; r < recRows.length; r++) {
const cell = wsRec[XLSX.utils.encode_cell({ r, c: 4 })];
if (cell && typeof cell.v === 'number') cell.z = CURR_FMT;
}
XLSX.utils.book_append_sheet(wb, wsRec, 'Receipts & Payouts');

// ---- SHEET 4: Bank Deposits ----
const depRows = [[
'Deposit Date', 'Envelope Date Range', '# Envelopes', 'Envelopes Cash',
'Chef Payout', 'Other Payouts', 'Expected Bank Deposit', 'Actual Bank Deposit', 'Variance', 'Notes'
]];
batches.forEach(b => {
const chefP = r2(b.chefPayout || 0);
const pTot = r2(b.payoutsTotal || chefP || 0);
const otherP = r2(Math.max(0, pTot - chefP));
const envTot = r2(b.envelopesTotal != null ? b.envelopesTotal : (Number(b.expectedTotal || 0) + pTot));
depRows.push([
b.depositDate || '', b.dateRange || '', Number(b.envelopeCount || 0), envTot,
chefP, otherP, r2(b.expectedTotal || 0), r2(b.countedTotal || 0), r2(b.variance || 0),
[b.chefNote, b.notes].filter(Boolean).join(' | ')
]);
});
if (batches.length > 0) {
depRows.push([
'TOTAL', '', batches.reduce((s, b) => s + Number(b.envelopeCount || 0), 0),
r2(batches.reduce((s, b) => s + Number(b.envelopesTotal || 0), 0)),
r2(batches.reduce((s, b) => s + Number(b.chefPayout || 0), 0)),
r2(batches.reduce((s, b) => s + Math.max(0, Number(b.payoutsTotal || 0) - Number(b.chefPayout || 0)), 0)),
r2(batches.reduce((s, b) => s + Number(b.expectedTotal || 0), 0)),
r2(totBankDeposited), r2(totBankVar), ''
]);
}
const wsDep = XLSX.utils.aoa_to_sheet(depRows);
wsDep['!cols'] = [
{ wch: 16 }, { wch: 24 }, { wch: 12 }, { wch: 15 },
{ wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 12 }, { wch: 36 }
];
for (let r = 1; r < depRows.length; r++) {
for (let c = 3; c <= 8; c++) {
const cell = wsDep[XLSX.utils.encode_cell({ r, c })];
if (cell && typeof cell.v === 'number') cell.z = CURR_FMT;
}
}
XLSX.utils.book_append_sheet(wb, wsDep, 'Bank Deposits');

const filename = `Sombreros_Bookkeeping_CashOuts_${fileTag}.xlsx`;
XLSX.writeFile(wb, filename);
showTopToast({
title: '✓ Excel Workbook Downloaded',
message: `Saved ${filename} (4 tabs ready for Patty & bookkeeping).`,
variant: 'ordered',
durationMs: 3600
});
}


// =========================================================================
// APP SETTINGS ACCORDIONS & SUBSECTIONS CONTROLLER
// =========================================================================
function toggleSettingsAccordion(cardId) {
const el = document.getElementById(cardId);
if (el) el.classList.toggle('is-open');
}
function openSettingsAccordionById(cardId) {
const el = document.getElementById(cardId);
if (el) el.classList.add('is-open');
}
function toggleSettingsSubCard(subId) {
const el = document.getElementById(subId);
if (el) el.classList.toggle('is-open');
}
function toggleAllSettingsAccordions(expand) {
document.querySelectorAll('#view-settings .settings-acc-card').forEach(el => {
if (el.classList.contains('settings-hidden')) return;
el.classList.toggle('is-open', Boolean(expand));
});
document.querySelectorAll('#view-settings .settings-sub-card').forEach(el => {
if (el.classList.contains('settings-hidden')) return;
el.classList.toggle('is-open', Boolean(expand));
});
}

// =========================================================================
// CLOSING REGISTER FLOAT DENOMINATION BREAKDOWN & SMART CHANGE REQUESTS
// =========================================================================
let cashOutActiveChangeRequests = {}; // { [denomLabel]: { denomLabel, denomId, requestedAt, requestedDate, requestedBy, qtyAtRequest, status: 'requested'|'cancelled'|'restocked', updatedAt } }

const FLOAT_LOW_RULES = [
{ denomId: '5',   label: '$5 Bills',      unitWord: '$5 bills',  minQty: 5,  recommendText: 'getting more $5 bills',      recommendEs: 'conseguir más billetes de $5' },
{ denomId: '2',   label: '$2 Toonies',    unitWord: 'toonies',   minQty: 8,  recommendText: 'a new $2 roll ($50)',        recommendEs: 'un rollo de $2 ($50)' },
{ denomId: '1',   label: '$1 Loonies',    unitWord: 'loonies',   minQty: 10, recommendText: 'a new $1 roll ($25)',        recommendEs: 'un rollo de $1 ($25)' },
{ denomId: '025', label: '25¢ Quarters',  unitWord: 'quarters',  minQty: 12, recommendText: 'a new 25¢ roll ($10)',       recommendEs: 'un rollo de 25¢ ($10)' },
{ denomId: '010', label: '10¢ Dimes',     unitWord: 'dimes',     minQty: 12, recommendText: 'a new 10¢ roll ($5)',        recommendEs: 'un rollo de 10¢ ($5)' },
{ denomId: '005', label: '5¢ Nickels',    unitWord: 'nickels',   minQty: 12, recommendText: 'a new 5¢ roll ($2)',         recommendEs: 'un rollo de 5¢ ($2)' }
];

const FLOAT_DISPLAY_ORDER = [
{ id: '100', label: '$100', val: 100 },
{ id: '50',  label: '$50',  val: 50 },
{ id: '20',  label: '$20',  val: 20 },
{ id: '10',  label: '$10',  val: 10 },
{ id: '5',   label: '$5',   val: 5 },
{ id: '2',   label: '$2',   val: 2 },
{ id: '1',   label: '$1',   val: 1 },
{ id: '025', label: '25¢',  val: 0.25 },
{ id: '010', label: '10¢',  val: 0.10 },
{ id: '005', label: '5¢',   val: 0.05 }
];

function hasRecordedFloatDenoms(entry) {
if (!entry || !entry.denomCounts || typeof entry.denomCounts !== 'object') return false;
return Object.values(entry.denomCounts).some(v => Number(v || 0) > 0) || Number(entry.coinRollsTotal || 0) > 0;
}

function formatClosingFloatBreakdownText(denomCounts, coinRollsTotal, remainingFloat) {
const dc = (denomCounts && typeof denomCounts === 'object') ? denomCounts : {};
const parts = [];
FLOAT_DISPLAY_ORDER.forEach(d => {
const q = parseInt(dc[d.id], 10) || 0;
if (q > 0) parts.push(`${q}×${d.label}`);
});
const rolls = Number(coinRollsTotal || 0);
if (rolls > 0) parts.push(`Rolls ${fmtCad(rolls)}`);
if (parts.length === 0) return '';
const rem = Number(remainingFloat != null ? remainingFloat : 300);
return `Float ${fmtCad(rem)}: ${parts.join(', ')}`;
}

function getEntryFloatSummaryText(entry) {
if (!entry) return '';
if (hasRecordedFloatDenoms(entry)) {
return formatClosingFloatBreakdownText(entry.denomCounts, entry.coinRollsTotal, entry.remainingFloat != null ? entry.remainingFloat : entry.floatAmount);
}
return String(entry.floatBreakdownText || '');
}

let cashOutDismissedFloatLowFlags = {}; // { [entryId__denomId]: true }
var _adminCoinAlertQuickAddOpen = false;

function getDenomLabelForId(denomId) {
const cat = (typeof CHANGE_REQUEST_CATALOG !== 'undefined') ? CHANGE_REQUEST_CATALOG.find(x => x.denomId === denomId) : null;
if (cat) return cat.label;
const rule = FLOAT_LOW_RULES.find(r => r.denomId === denomId);
return rule ? rule.label : '';
}

function isFloatLowFlagDismissed(entryId, denomId) {
if (!entryId || !denomId) return false;
return Boolean(cashOutDismissedFloatLowFlags && cashOutDismissedFloatLowFlags[`${entryId}__${denomId}`]);
}

function dismissFloatLowFlag(entryId, denomId, silent) {
if (!entryId || !denomId) return;
if (!cashOutDismissedFloatLowFlags || typeof cashOutDismissedFloatLowFlags !== 'object') {
cashOutDismissedFloatLowFlags = {};
}
cashOutDismissedFloatLowFlags[`${entryId}__${denomId}`] = true;
saveSombrerosState();
if (typeof dismissFloatLowActionBanner === 'function') dismissFloatLowActionBanner();
if (typeof renderAdminLatestRegisterFloatPanel === 'function') renderAdminLatestRegisterFloatPanel();
if (!silent) {
const lbl = getDenomLabelForId(denomId) || denomId;
showTopToast({
title: '✓ Low Flag Dismissed',
message: `Turned off low-count highlight for ${lbl} on this closing float.`,
variant: 'ordered',
durationMs: 2200
});
}
}

function dismissAllFloatLowFlagsForEntry(entryId) {
if (!entryId) return;
if (!cashOutDismissedFloatLowFlags || typeof cashOutDismissedFloatLowFlags !== 'object') {
cashOutDismissedFloatLowFlags = {};
}
FLOAT_LOW_RULES.forEach(r => {
cashOutDismissedFloatLowFlags[`${entryId}__${r.denomId}`] = true;
});
saveSombrerosState();
if (typeof renderAdminLatestRegisterFloatPanel === 'function') renderAdminLatestRegisterFloatPanel();
showTopToast({
title: '✓ Low Float Hints Cleared',
message: 'Cleared all unrequested yellow low-count flags on the latest register float.',
variant: 'ordered',
durationMs: 2400
});
}

function restoreFloatLowFlagsForEntry(entryId) {
if (!entryId || !cashOutDismissedFloatLowFlags) return;
const prefix = `${entryId}__`;
Object.keys(cashOutDismissedFloatLowFlags).forEach(k => {
if (k.startsWith(prefix)) delete cashOutDismissedFloatLowFlags[k];
});
saveSombrerosState();
if (typeof renderAdminLatestRegisterFloatPanel === 'function') renderAdminLatestRegisterFloatPanel();
}

function dismissFloatLowActionBanner() {
const el = document.querySelector('#top-toast-container [data-alert-id="float-low-action-banner"]');
if (el && el.parentNode) el.parentNode.removeChild(el);
}

function onClickAdminFloatChip(denomId, denomLabel, qtyNow, entryId) {
const activeReq = denomLabel ? getActiveChangeRequestObj(denomLabel) : null;
if (activeReq && typeof showAlreadyRequestedChangeBanner === 'function') {
showAlreadyRequestedChangeBanner(denomLabel);
return;
}
if (!denomLabel) return;
const container = document.getElementById('top-toast-container');
if (!container) return;
dismissFloatLowActionBanner();
const rule = FLOAT_LOW_RULES.find(r => r.denomId === denomId);
const isLow = Boolean(rule && Number(qtyNow) < rule.minQty && !isFloatLowFlagDismissed(entryId, denomId));
const escLbl = denomLabel.replace(/'/g, "\\'");
const escEid = String(entryId || '').replace(/'/g, "\\'");
const def = (typeof getChangeCatalogItem === 'function') ? getChangeCatalogItem(denomLabel) : null;
const packHint = def && def.unitValue > 0 ? `1 ${def.unitWord} ($${def.unitValue})` : '1 roll/pack';

const card = document.createElement('div');
card.className = 'top-toast-card ' + (isLow ? 'toast-amber' : 'toast-ordered');
card.setAttribute('data-alert-id', 'float-low-action-banner');
card.innerHTML = ''
+ '<div style="flex:1; min-width:0;">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:4px;">'
+ '<span style="font-size:11px; font-weight:900; text-transform:uppercase; letter-spacing:0.06em; color:' + (isLow ? 'var(--amber-zone)' : 'var(--brand-teal)') + ';">'
+ (isLow ? '⚠ LOW IN CLOSING FLOAT (NOT REQUESTED YET)' : '💵 CLOSING FLOAT DENOMINATION')
+ '</span>'
+ '<button type="button" class="top-toast-close" style="width:26px; height:26px; font-size:12px;" onclick="dismissFloatLowActionBanner()" aria-label="Close">✕</button>'
+ '</div>'
+ '<div style="font-size:14.5px; font-weight:800; color:var(--text-main); margin-bottom:4px;">' + escapeCashOutHtml(denomLabel) + ' — <span style="color:' + (isLow ? 'var(--amber-zone)' : 'var(--text-secondary)') + ';">' + Number(qtyNow) + ' left at close</span></div>'
+ '<div style="font-size:11.5px; color:var(--text-muted); margin-bottom:9px;">'
+ (isLow ? 'Nobody has requested this yet — it is only highlighted because the closing count was low. Request it for your bank run, or dismiss the yellow flag.' : 'Want to add this denomination to your Bank Coin &amp; Note request list?')
+ '</div>'
+ '<div style="display:flex; align-items:center; flex-wrap:wrap; gap:7px;">'
+ '<button type="button" onclick="dismissFloatLowActionBanner(); requestChangeDenomNow(\'' + escLbl + '\', \'' + denomId + '\', ' + Number(qtyNow) + ');" style="height:31px; padding:0 12px; border-radius:8px; background:var(--amber-zone); color:#0B1220; border:none; font-size:11.5px; font-weight:900; cursor:pointer;">🪙 Request ' + escapeCashOutHtml(packHint) + '</button>'
+ (isLow && entryId ? '<button type="button" onclick="dismissFloatLowFlag(\'' + escEid + '\', \'' + denomId + '\', false)" style="height:31px; padding:0 11px; border-radius:8px; background:rgba(16,185,129,0.16); color:var(--green-zone); border:1px solid rgba(16,185,129,0.5); font-size:11.5px; font-weight:800; cursor:pointer;">✓ Dismiss Yellow Flag</button>' : '')
+ '<button type="button" onclick="dismissFloatLowActionBanner()" style="height:31px; padding:0 10px; border-radius:8px; background:var(--bg-layer-2); color:var(--text-secondary); border:1px solid var(--card-border); font-size:11px; font-weight:700; cursor:pointer;">Close</button>'
+ '</div>'
+ '</div>';

container.appendChild(card);
requestAnimationFrame(() => {
requestAnimationFrame(() => {
card.classList.add('show');
});
});
}

function buildFloatDenomChipsHtml(denomCounts, coinRollsTotal, opts) {
const dc = (denomCounts && typeof denomCounts === 'object') ? denomCounts : {};
const interactive = Boolean(opts && opts.interactive);
const entryId = (opts && opts.entryId) ? String(opts.entryId) : '';
const lowById = {};
FLOAT_LOW_RULES.forEach(r => { lowById[r.denomId] = r.minQty; });
const chips = [];
FLOAT_DISPLAY_ORDER.forEach(d => {
const q = parseInt(dc[d.id], 10) || 0;
const denomLabel = getDenomLabelForId(d.id);
const activeReq = denomLabel ? getActiveChangeRequestObj(denomLabel) : null;
if (q <= 0 && !lowById[d.id] && !activeReq) return;
const isDismissedLow = interactive && entryId && isFloatLowFlagDismissed(entryId, d.id);
const isLowUnreq = !activeReq && !isDismissedLow && lowById[d.id] !== undefined && q < lowById[d.id];
const amt = Math.round(q * d.val * 100) / 100;

if (interactive) {
const escLbl = String(denomLabel || '').replace(/'/g, "\\'");
const escEid = entryId.replace(/'/g, "\\'");
if (activeReq) {
const rq = Math.max(1, Number(activeReq.requestQty || 1));
chips.push(`<span class="co-float-chip co-float-chip-req" onclick="onClickAdminFloatChip('${d.id}', '${escLbl}', ${q}, '${escEid}')" title="Actively requested (${rq}) — tap to edit or mark restocked">
<span style="font-size:11px;">🪙</span>
<span>${d.label}: <strong>${q}</strong> <span style="opacity:0.75;">(${fmtCad(amt)})</span></span>
<span class="co-float-req-tag">REQ ×${rq}</span>
<button type="button" class="co-float-chip-x" onclick="event.stopPropagation(); cancelChangeDenomRequest('${escLbl}', true);" title="Mark Restocked &amp; Clear">✓</button>
</span>`);
} else if (isLowUnreq) {
chips.push(`<span class="co-float-chip co-float-chip-low-hint" onclick="onClickAdminFloatChip('${d.id}', '${escLbl}', ${q}, '${escEid}')" title="Low at close (not requested) — tap to request or dismiss">
<span>${d.label}: <strong>${q}</strong> <span style="opacity:0.72;">(${fmtCad(amt)})</span></span>
<span class="co-float-low-tag">Low</span>
<button type="button" class="co-float-chip-x" onclick="event.stopPropagation(); dismissFloatLowFlag('${escEid}', '${d.id}', false);" title="Dismiss yellow low hint">✕</button>
</span>`);
} else if (denomLabel) {
chips.push(`<span class="co-float-chip co-float-chip-clickable" onclick="onClickAdminFloatChip('${d.id}', '${escLbl}', ${q}, '${escEid}')" title="Tap to request ${escapeCashOutHtml(denomLabel)}">${d.label}: <strong>${q}</strong> <span style="opacity:0.7;">(${fmtCad(amt)})</span></span>`);
} else {
chips.push(`<span class="co-float-chip">${d.label}: <strong>${q}</strong> <span style="opacity:0.7;">(${fmtCad(amt)})</span></span>`);
}
} else {
chips.push(`<span class="co-float-chip ${isLowUnreq ? 'low-coin' : ''}" title="${isLowUnreq ? 'Low in closing register' : ''}">${d.label}: <strong>${q}</strong> <span style="opacity:0.7;">(${fmtCad(amt)})</span></span>`);
}
});
const rolls = Number(coinRollsTotal || 0);
if (rolls > 0) {
const escEidForRolls = String(entryId || '').replace(/'/g, "\'");
chips.push(`<button type="button" class="co-float-chip co-float-chip-rolls" onclick="event.stopPropagation(); openClosingFloatRollsBreakdownModal('${escEidForRolls}', ${rolls});" title="Tap to see which coin rolls make up ${fmtCad(rolls)}"><span>🪙 Rolls: <strong>${fmtCad(rolls)}</strong></span><span style="font-size:10px; opacity:0.85;">▾</span></button>`);
}
return `<div class="co-float-chip-grid">${chips.join('')}</div>`;
}

function buildEntryClosingFloatCollapsibleHtml(entry, scopePrefix) {
if (!hasRecordedFloatDenoms(entry)) return '';
const domId = `co-float-drawer-${scopePrefix}-${entry.id}`;
const rem = Number(entry.remainingFloat != null ? entry.remainingFloat : (entry.floatAmount || 300));
const summaryText = formatClosingFloatBreakdownText(entry.denomCounts, entry.coinRollsTotal, rem);
return `<div style="margin-top:6px; margin-bottom:8px;">
<button type="button" onclick="const d=document.getElementById('${domId}'); if(d) d.style.display=d.style.display==='none'?'block':'none';" class="co-subtle-toggle-btn" style="font-size:10.5px; padding:3px 9px; border-color:var(--brand-teal); color:var(--brand-teal);">
💵 Closing Register Float (${fmtCad(rem)}) ▾
</button>
<div id="${domId}" style="display:none; margin-top:6px; padding:8px 10px; background:var(--bg-layer-2); border:1px solid var(--card-border); border-radius:9px;">
<div style="font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Exact Notes &amp; Coins Left in Register at Close (${escapeCashOutHtml(entry.dateKey)} · ${escapeCashOutHtml(entry.cashier)})</div>
${buildFloatDenomChipsHtml(entry.denomCounts, entry.coinRollsTotal, { interactive: false, entryId: entry.id })}
<div style="font-size:10px; color:var(--text-muted); margin-top:5px;">${escapeCashOutHtml(summaryText)}</div>
</div>
</div>`;
}

function getActiveChangeRequestObj(denomLabel) {
const rec = cashOutActiveChangeRequests && cashOutActiveChangeRequests[denomLabel];
if (!rec || rec.status !== 'requested') return null;
// Expire stale requests older than 14 days automatically
if (rec.requestedAt && (Date.now() - Number(rec.requestedAt)) > (14 * 24 * 60 * 60 * 1000)) return null;
return rec;
}

function syncStep3ChangePillsFromDraft() {
const pills = document.querySelectorAll('#co-change-pills .co-pill-toggle');
pills.forEach(btn => {
const d = btn.getAttribute('data-denom');
const inDraft = cashOutChangeNeededDraft.includes(d);
const activeReq = getActiveChangeRequestObj(d);
btn.classList.toggle('selected', inDraft || Boolean(activeReq));
});
if (typeof updateCard3QuickBadges === 'function') updateCard3QuickBadges();
}

function autoResetRestockedChangeRequestsFromClosingFloat(entry, isRetroactive) {
if (!entry || !hasRecordedFloatDenoms(entry)) return [];
const dc = entry.denomCounts || {};
const explicitReqSet = new Set(Array.isArray(entry.changeNeeded) ? entry.changeNeeded : []);
const entryTs = Number(entry.createdAt || entry.updatedAt || Date.now());
const now = Date.now();
const autoCleared = [];

Object.keys(cashOutActiveChangeRequests || {}).forEach(lbl => {
const rec = cashOutActiveChangeRequests[lbl];
if (!rec || rec.status !== 'requested') return;
if (explicitReqSet.has(lbl)) return;
// Only auto-reset requests created BEFORE (or before this submission) this evening cash-out
const reqTs = Number(rec.requestedAt || 0);
if (isRetroactive && reqTs > 0 && entryTs <= reqTs) return;

const def = (typeof getChangeCatalogItem === 'function') ? getChangeCatalogItem(lbl) : null;
const denomId = rec.denomId || (def && def.denomId) || '';
const threshold = (def && Number(def.autoResetQty) > 0) ? Number(def.autoResetQty) : 0;
if (!denomId || threshold <= 0) return;

const countedQty = parseInt(dc[denomId], 10) || 0;
if (countedQty >= threshold) {
const idx = cashOutChangeNeededDraft.indexOf(lbl);
if (idx !== -1) cashOutChangeNeededDraft.splice(idx, 1);
cashOutActiveChangeRequests[lbl] = {
denomLabel: lbl,
denomId: denomId,
status: 'restocked',
autoRestocked: true,
restockedQtySeen: countedQty,
rollTargetQty: (def && def.rollCount) || threshold,
updatedAt: now,
clearedAt: now,
clearedBy: 'Auto (Closing Float)',
clearedDate: entry.dateKey || getLocalDateKey()
};
autoCleared.push({ denomLabel: lbl, qty: countedQty });
}
});

if (autoCleared.length > 0) {
if (typeof recordImmutableManualEntry === 'function') {
const summary = autoCleared.map(x => `${x.denomLabel} (${x.qty} counted)`).join(', ');
recordImmutableManualEntry('cashout', 'change_request_auto_restocked', `Auto-cleared restocked coins/notes from evening float (${entry.dateKey}): ${summary}`, { dateKey: entry.dateKey, items: autoCleared });
}
}
return autoCleared;
}

function reconcileAutoRestockedChangeRequestsFromLatestFloat(saveIfChanged) {
const latestWithFloat = (cashOutEntries || []).find(e => hasRecordedFloatDenoms(e));
if (!latestWithFloat) return [];
const cleared = autoResetRestockedChangeRequestsFromClosingFloat(latestWithFloat, true);
if (cleared.length > 0 && saveIfChanged !== false) {
saveSombrerosState();
}
return cleared;
}

function requestChangeDenomNow(denomLabel, denomId, qtyNow) {
if (!cashOutChangeNeededDraft.includes(denomLabel)) {
cashOutChangeNeededDraft.push(denomLabel);
}
const now = Date.now();
const def = (typeof getChangeCatalogItem === 'function') ? getChangeCatalogItem(denomLabel) : null;
cashOutActiveChangeRequests[denomLabel] = {
denomLabel: denomLabel,
denomId: denomId || (def && def.denomId) || '',
requestQty: 1,
requestedAt: now,
updatedAt: now,
requestedDate: getLocalDateKey(),
requestedTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
requestedBy: currentLoggedInUser || 'Staff',
qtyAtRequest: qtyNow !== undefined ? Number(qtyNow) : null,
status: 'requested'
};
saveSombrerosState(true);
syncStep3ChangePillsFromDraft();
if (document.getElementById('co-auto-change-alerts')) recalcCashOutForm();
if (typeof refreshAllChangeRequestUIs === 'function') {
refreshAllChangeRequestUIs();
} else if (isAdminUser(currentLoggedInUser) && typeof renderAdminLatestRegisterFloatPanel === 'function') {
renderAdminLatestRegisterFloatPanel();
}
showTopToast({
title: currentLang === 'es' ? '✓ Cambio Solicitado' : '✓ Change Requested',
message: currentLang === 'es' ? `Se agregó solicitud para ${denomLabel}.` : `Added bank change request for ${denomLabel}.`,
variant: 'ordered',
durationMs: 2400
});
}

function cancelChangeDenomRequest(denomLabel, markAsRestocked) {
const idx = cashOutChangeNeededDraft.indexOf(denomLabel);
if (idx !== -1) cashOutChangeNeededDraft.splice(idx, 1);
const now = Date.now();
const def = (typeof getChangeCatalogItem === 'function') ? getChangeCatalogItem(denomLabel) : null;
cashOutActiveChangeRequests[denomLabel] = {
denomLabel: denomLabel,
denomId: (def && def.denomId) || '',
status: markAsRestocked ? 'restocked' : 'cancelled',
autoRestocked: false,
updatedAt: now,
clearedAt: now,
clearedBy: currentLoggedInUser || 'Staff',
clearedDate: getLocalDateKey()
};
saveSombrerosState(true);
syncStep3ChangePillsFromDraft();
if (document.getElementById('co-auto-change-alerts')) {
recalcCashOutForm();
}
if (typeof refreshAllChangeRequestUIs === 'function') {
refreshAllChangeRequestUIs();
} else if (typeof renderAdminLatestRegisterFloatPanel === 'function') {
renderAdminLatestRegisterFloatPanel();
}
showTopToast({
title: markAsRestocked ? '✓ Marked Restocked' : 'Request Cancelled',
message: markAsRestocked ? `${denomLabel} cleared from bank run list.` : `Cancelled change request for ${denomLabel}.`,
variant: markAsRestocked ? 'ordered' : 'amber',
durationMs: 2200
});
}

function recordChangeRequestsFromSubmission(entry) {
if (!entry) return;
// 1. First, automatically reset any prior requests whose evening coin/bill count closed near a roll/pack!
const autoCleared = autoResetRestockedChangeRequestsFromClosingFloat(entry, false);
if (autoCleared.length > 0) {
showTopToast({
title: '✓ Coins Auto-Reset from Float',
message: 'Restocked automatically: ' + autoCleared.map(x => `${x.denomLabel} (${x.qty})`).join(', '),
variant: 'ordered',
durationMs: 3600
});
}
// 2. Then record any explicitly requested changeNeeded denominations from this submission
if (!Array.isArray(entry.changeNeeded)) return;
const now = Date.now();
const timeStr = entry.submittedTime || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
entry.changeNeeded.forEach(lbl => {
const def = (typeof getChangeCatalogItem === 'function') ? getChangeCatalogItem(lbl) : null;
const rule = FLOAT_LOW_RULES.find(r => r.label === lbl);
const dId = (def && def.denomId) || (rule && rule.denomId) || '';
const q = (dId && entry.denomCounts) ? (parseInt(entry.denomCounts[dId], 10) || 0) : null;
const ex = getActiveChangeRequestObj(lbl);
cashOutActiveChangeRequests[lbl] = {
denomLabel: lbl,
denomId: dId,
requestQty: ex ? Math.max(1, Number(ex.requestQty || 1)) : 1,
requestedAt: now,
updatedAt: now,
requestedDate: entry.dateKey || getLocalDateKey(),
requestedTime: timeStr,
requestedBy: entry.cashier || currentLoggedInUser || 'Staff',
qtyAtRequest: q,
source: 'cashout',
status: 'requested'
};
});
}

function renderAutoChangeRecommendations(nums) {
const box = document.getElementById('co-auto-change-alerts');
if (!box) return;
const n = nums || getCashOutFormNumbers();
// Only show low-denomination suggestions once cashier has entered at least $50 of float count
if (!n || Number(n.remainingFloat || 0) < 50) {
box.style.display = 'none';
box.innerHTML = '';
return;
}
const dc = n.denomCounts || {};
const rollsAmt = Number(n.coinRollsTotal || 0);
const hasRolls = rollsAmt > 0;
const coinDenomIds = { '2': true, '1': true, '025': true, '010': true, '005': true };
const lowItems = [];
FLOAT_LOW_RULES.forEach(rule => {
const qty = parseInt(dc[rule.denomId], 10) || 0;
// If coin rolls are present, skip automatic low-coin requests for rolled coin denominations
// so a couple of loose coins alongside a roll does not trigger an unwanted roll request.
if (hasRolls && coinDenomIds[rule.denomId]) return;
if (qty < rule.minQty) {
const activeReq = getActiveChangeRequestObj(rule.label);
const inDraft = cashOutChangeNeededDraft.includes(rule.label);
lowItems.push({ rule, qty, activeReq, inDraft });
}
});

if (lowItems.length === 0) {
box.style.display = 'none';
box.innerHTML = '';
return;
}

const rowsHtml = lowItems.map(({ rule, qty, activeReq, inDraft }) => {
const isAlreadyReq = Boolean(activeReq) || inDraft;
const escapedLbl = rule.label.replace(/'/g, "\\'");
const noticeText = currentLang === 'es'
? `Aviso: solo hay <strong>${qty}</strong> (${rule.label}) — se recomienda ${rule.recommendEs}`
: `Notice: only <strong>${qty}</strong> ${rule.unitWord} left — recommend ${rule.recommendText}`;
let actionHtml = '';
if (isAlreadyReq) {
const reqMeta = activeReq
? `${activeReq.requestedDate}${activeReq.requestedBy ? ' · ' + activeReq.requestedBy : ''}`
: (currentLang === 'es' ? 'En este corte' : 'Added to this cash-out');
actionHtml = `<div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
<span style="font-size:10px; font-weight:800; color:#38BDF8; background:rgba(56,189,248,0.14); border:1px solid rgba(56,189,248,0.45); padding:2px 7px; border-radius:999px;">✓ ${currentLang === 'es' ? 'Solicitado' : 'Requested'} (${escapeCashOutHtml(reqMeta)})</span>
<button type="button" onclick="cancelChangeDenomRequest('${escapedLbl}', false)" class="co-subtle-toggle-btn" style="padding:3px 8px; font-size:10.5px; color:var(--red-zone); border-color:rgba(239,68,68,0.45);">${currentLang === 'es' ? 'Cancelar' : 'Cancel Request'}</button>
</div>`;
} else {
actionHtml = `<button type="button" onclick="requestChangeDenomNow('${escapedLbl}', '${rule.denomId}', ${qty})" class="co-subtle-toggle-btn warn-chip" style="padding:4px 10px; font-size:11px; flex-shrink:0;">+ ${currentLang === 'es' ? 'Solicitar' : 'Request'}</button>`;
}
return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:7px 9px; background:var(--bg-dark); border:1px solid ${isAlreadyReq ? 'rgba(56,189,248,0.35)' : 'rgba(245,158,11,0.4)'}; border-radius:9px;">
<span style="font-size:11.5px; color:var(--text-main);">${noticeText}</span>
${actionHtml}
</div>`;
}).join('');

box.style.display = 'block';
box.innerHTML = `<div style="background:rgba(245,158,11,0.08); border:1px solid rgba(245,158,11,0.38); border-radius:11px; padding:10px 11px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:7px;">
<span style="font-size:11px; font-weight:900; color:var(--amber-zone); text-transform:uppercase;">🪙 ${currentLang === 'es' ? 'Cambio Bajo Detectado en Caja' : 'Low Coins / Notes Detected in Register'}</span>
${hasRolls ? `<span style="font-size:10px; color:var(--text-muted);">${currentLang === 'es' ? '(Ignora si tus rollos ya cubren esto)' : '(Skip any covered by your coin rolls)'}</span>` : ''}
</div>
<div style="display:flex; flex-direction:column; gap:6px;">
${rowsHtml}
</div>
</div>`;
}

function jumpToAdminCoinAlertSection() {
const panel = document.getElementById('co-admin-register-float-panel');
if (!panel) return;
if (!panel.innerHTML.trim()) {
renderAdminLatestRegisterFloatPanel();
}
panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
const card = panel.querySelector('.co-coin-alert-shell');
if (card) {
card.classList.remove('co-coin-panel-pulse');
void card.offsetWidth;
card.classList.add('co-coin-panel-pulse');
setTimeout(() => card.classList.remove('co-coin-panel-pulse'), 1400);
}
}

function toggleAdminCoinAlertQuickAdd() {
_adminCoinAlertQuickAddOpen = !_adminCoinAlertQuickAddOpen;
renderAdminLatestRegisterFloatPanel();
}

function renderAdminLatestRegisterFloatPanel() {
const panel = document.getElementById('co-admin-register-float-panel');
if (!panel) return;
reconcileAutoRestockedChangeRequestsFromLatestFloat(false);
const latestWithFloat = (cashOutEntries || []).find(e => hasRecordedFloatDenoms(e));
const activeReqs = (typeof getActiveChangeRequestsList === 'function')
? getActiveChangeRequestsList()
: Object.values(cashOutActiveChangeRequests || {}).filter(r => r && r.status === 'requested');
const totalBankDollars = (typeof computeActiveChangeRequestsTotalDollars === 'function')
? computeActiveChangeRequestsTotalDollars(activeReqs)
: 0;

// Recently auto-restocked items (within last 48h) so Admin sees why a coin reset automatically
const recentAutoRestocked = Object.values(cashOutActiveChangeRequests || {}).filter(r =>
r && r.status === 'restocked' && r.autoRestocked && r.clearedAt && (Date.now() - Number(r.clearedAt)) < (48 * 60 * 60 * 1000)
);

// Build generous visual spacing and clean separation from KPI strip above & Steps 1->2->3 below
panel.style.marginTop = '20px';
panel.style.marginBottom = '24px';
panel.style.paddingTop = '16px';
panel.style.paddingBottom = '16px';
panel.style.borderTop = '1.5px solid var(--separator-color)';
panel.style.borderBottom = '1.5px solid var(--separator-color)';

// 1) Quick-Add drawer for Admin manual toggles
let quickAddHtml = '';
if (_adminCoinAlertQuickAddOpen && typeof CHANGE_REQUEST_CATALOG !== 'undefined') {
const quickBtns = CHANGE_REQUEST_CATALOG.map(c => {
const act = getActiveChangeRequestObj(c.label);
const esc = c.label.replace(/'/g, "\\'");
const st = act
? 'background:rgba(245,158,11,0.18); border:1.5px solid var(--amber-zone); color:var(--amber-zone);'
: 'background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-main);';
const sub = act ? `✓ ×${Math.max(1, Number(act.requestQty || 1))}` : `$${c.unitValue}/${c.unitWord}`;
const onclk = act ? `showAlreadyRequestedChangeBanner('${esc}')` : `requestChangeDenomNow('${esc}', '${c.denomId}')`;
return `<button type="button" onclick="${onclk}" style="display:inline-flex; align-items:center; gap:5px; padding:5px 9px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer; ${st}">
<span>${escapeCashOutHtml(c.label)}</span>
<span style="font-size:10px; opacity:0.85;">${sub}</span>
</button>`;
}).join('');
quickAddHtml = `<div style="margin-top:9px; padding:9px 10px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;">
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:6px;">Tap any bill pack or coin roll to add / edit:</div>
<div style="display:flex; flex-wrap:wrap; gap:6px;">${quickBtns}</div>
</div>`;
}

// 2) Active Coin & Note Requests Zone (unified: Dashboard quick-requests + Cash-Out requests + Admin adds)
let reqsSectionHtml = '';
if (activeReqs.length > 0) {
const reqPills = activeReqs.map(r => {
const esc = String(r.denomLabel || '').replace(/'/g, "\\'");
const reqQtyText = (typeof formatChangeReqAmountLabel === 'function') ? formatChangeReqAmountLabel(r.denomLabel, r.requestQty || 1) : '';
const whenTxt = (typeof formatFriendlyRequestDay === 'function')
? formatFriendlyRequestDay(r.requestedDate || '', r.requestedTime || '')
: (r.requestedDate || '');
const def = (typeof getChangeCatalogItem === 'function') ? getChangeCatalogItem(r.denomLabel) : null;
const curFloatQty = (latestWithFloat && latestWithFloat.denomCounts && def && def.denomId)
? (parseInt(latestWithFloat.denomCounts[def.denomId], 10) || 0)
: null;
const floatSub = curFloatQty !== null ? ` · ${curFloatQty} at close` : ((r.qtyAtRequest !== null && r.qtyAtRequest !== undefined) ? ` · ${r.qtyAtRequest} left` : '');
const whoStr = r.requestedBy ? ` · ${r.requestedBy}` : '';
const noteStr = r.note ? ` · "${r.note}"` : '';
return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; background:rgba(245,158,11,0.11); border:1.5px solid rgba(245,158,11,0.52); border-left:4px solid var(--amber-zone); border-radius:10px; padding:8px 10px;">
<div style="min-width:160px; flex:1;">
<div style="font-size:13px; font-weight:900; color:var(--text-main);">
<span style="color:var(--amber-zone);">🪙 ${escapeCashOutHtml(r.denomLabel)}</span>
${reqQtyText ? `<span style="color:var(--amber-zone); font-weight:800;"> — ${escapeCashOutHtml(reqQtyText)}</span>` : ''}
</div>
<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
${escapeCashOutHtml(whenTxt)}${escapeCashOutHtml(whoStr)}${escapeCashOutHtml(floatSub)}${escapeCashOutHtml(noteStr)}
</div>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="showAlreadyRequestedChangeBanner('${esc}')" class="co-subtle-toggle-btn" style="padding:4px 9px; font-size:11px; border-color:rgba(56,189,248,0.5); color:#38BDF8;">Edit Qty</button>
<button type="button" onclick="cancelChangeDenomRequest('${esc}', true)" class="co-subtle-toggle-btn active-chip" style="padding:4px 10px; font-size:11px; font-weight:900;">✓ Restocked</button>
<button type="button" onclick="cancelChangeDenomRequest('${esc}', false)" style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.4); color:var(--red-zone); width:26px; height:26px; border-radius:7px; font-size:11px; font-weight:900; cursor:pointer;" title="Cancel request">✕</button>
</div>
</div>`;
}).join('');

reqsSectionHtml = `<div style="margin-bottom:${latestWithFloat ? '14px' : '0'};">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:9px;">
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:7px;">
<span style="font-size:11.5px; font-weight:900; color:var(--amber-zone); text-transform:uppercase; letter-spacing:0.05em;">🪙 Bank Coin &amp; Note Alerts</span>
<span style="font-size:11px; font-weight:900; color:#0B1220; background:var(--amber-zone); padding:2px 9px; border-radius:999px;">${activeReqs.length} Requested · $${totalBankDollars}</span>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="toggleAdminCoinAlertQuickAdd()" class="co-subtle-toggle-btn" style="padding:4px 9px; font-size:11px;">${_adminCoinAlertQuickAddOpen ? 'Hide Picker ▲' : '+ Add Coin / Note'}</button>
<button type="button" onclick="markAllActiveChangeRequestsRestocked()" style="padding:5px 11px; border-radius:8px; font-size:11px; font-weight:900; cursor:pointer; background:rgba(16,185,129,0.18); border:1.5px solid var(--green-zone); color:var(--green-zone);">✓ Reset All (Restocked)</button>
</div>
</div>
<div style="display:flex; flex-direction:column; gap:7px;">${reqPills}</div>
${quickAddHtml}
<div style="font-size:10.5px; color:var(--text-muted); margin-top:8px;">
Auto-resets when evening register count closes near a full roll/pack (≥20 toonies/loonies, ≥30 quarters/nickels, ≥35 dimes, ≥8 $5/$10 bills), or tap <strong>✓ Restocked</strong> anytime.
</div>
</div>`;
} else {
const autoNoteHtml = recentAutoRestocked.length > 0
? `<div style="font-size:11px; color:var(--brand-teal); margin-top:4px;">✓ Auto-reset from evening closing float: ${escapeCashOutHtml(recentAutoRestocked.map(r => `${r.denomLabel} (${r.restockedQtySeen})`).join(', '))}</div>`
: '';
reqsSectionHtml = `<div style="margin-bottom:${latestWithFloat ? '14px' : '0'};">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
<div>
<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
<span style="font-size:11.5px; font-weight:900; color:var(--green-zone); text-transform:uppercase; letter-spacing:0.05em;">✓ Bank Coin &amp; Note Alerts — All Clear</span>
<span style="font-size:10.5px; font-weight:800; color:var(--green-zone); background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.4); padding:1px 8px; border-radius:999px;">0 Pending</span>
</div>
${autoNoteHtml}
</div>
<button type="button" onclick="toggleAdminCoinAlertQuickAdd()" class="co-subtle-toggle-btn" style="padding:4px 9px; font-size:11px;">${_adminCoinAlertQuickAddOpen ? 'Hide Picker ▲' : '+ Add Coin / Note'}</button>
</div>
${quickAddHtml}
</div>`;
}

// 3) Latest Closing Cash Register Float Zone (with interactive chips + dismissable yellow low hints)
let floatHtml = '';
if (latestWithFloat) {
const rem = Number(latestWithFloat.remainingFloat != null ? latestWithFloat.remainingFloat : (latestWithFloat.floatAmount || 300));
const dc = latestWithFloat.denomCounts || {};
let unreqLowCount = 0;
let dismissedLowCount = 0;
FLOAT_LOW_RULES.forEach(r => {
const q = parseInt(dc[r.denomId], 10) || 0;
if (q < r.minQty && !getActiveChangeRequestObj(r.label)) {
if (isFloatLowFlagDismissed(latestWithFloat.id, r.denomId)) dismissedLowCount++;
else unreqLowCount++;
}
});
const escEid = String(latestWithFloat.id || '').replace(/'/g, "\\'");
const lowHintActions = unreqLowCount > 0
? `<button type="button" onclick="dismissAllFloatLowFlagsForEntry('${escEid}')" class="co-subtle-toggle-btn" style="padding:2px 8px; font-size:10px; color:var(--text-secondary);">Clear Yellow Hints (${unreqLowCount}) ✕</button>`
: (dismissedLowCount > 0
? `<button type="button" onclick="restoreFloatLowFlagsForEntry('${escEid}')" style="background:none; border:none; color:var(--text-muted); font-size:10px; font-weight:700; cursor:pointer; text-decoration:underline;">Show ${dismissedLowCount} low hint(s)</button>`
: '');

floatHtml = `<div style="padding-top:12px; border-top:1px solid var(--separator-color);">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:7px;">
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:8px;">
<span style="font-size:11px; font-weight:900; color:var(--brand-teal); text-transform:uppercase;">💵 Latest Closing Cash Register Float</span>
<span style="font-size:11.5px; font-weight:800; color:var(--text-main);">${escapeCashOutHtml(latestWithFloat.dateKey)} · ${escapeCashOutHtml(latestWithFloat.cashier)} · <strong style="color:var(--green-zone);">${fmtCad(rem)}</strong></span>
</div>
<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
${lowHintActions}
<span style="font-size:10px; color:var(--text-muted);">Tap any chip to request or clear</span>
</div>
</div>
${buildFloatDenomChipsHtml(latestWithFloat.denomCounts, latestWithFloat.coinRollsTotal, { interactive: true, entryId: latestWithFloat.id })}
</div>`;
}

const cardBorderCol = activeReqs.length > 0 ? 'var(--amber-zone)' : 'var(--green-zone)';
panel.innerHTML = `<div class="history-card co-coin-alert-shell" style="margin-bottom:0; padding:14px 16px; border-left:4px solid ${cardBorderCol};">
${reqsSectionHtml}
${floatHtml}
</div>`;
}

// A) AUPHAN PRODUCT VISUAL INDEX & CLICK-TO-EXPAND LIGHTBOX (SKU + PHOTO)
// =========================================================================
let auphanProductPhotoIndex = {}; // { 'sku:XYZ': urlOrDataUrl, 'name:cleanname': urlOrDataUrl }
let _auphanVisualLightboxItem = null;
let _auphanVisualLookupRegistry = {};
let _auphanVisualLookupSeq = 0;

function getAuphanPhotoKeysForItem(item) {
const skuClean = String((item && (item.sku || item.auphanSku)) || '').trim().toLowerCase();
const nameClean = String((item && (item.product || item.auphanProduct || item.name)) || '').trim().toLowerCase();
const digits = skuClean.replace(/[^0-9]/g, '');
return { skuKey: skuClean ? ('sku:' + skuClean) : '', nameKey: nameClean ? ('name:' + nameClean) : '', digits };
}

function getSavedPhotoForAuphanItem(item) {
if (!item) return '';
const keys = getAuphanPhotoKeysForItem(item);
if (keys.skuKey && auphanProductPhotoIndex[keys.skuKey]) return auphanProductPhotoIndex[keys.skuKey];
if (keys.nameKey && auphanProductPhotoIndex[keys.nameKey]) return auphanProductPhotoIndex[keys.nameKey];
if (typeof barcodePhotoCache === 'object' && barcodePhotoCache) {
if (keys.digits && keys.digits.length >= 8 && barcodePhotoCache[keys.digits]) return barcodePhotoCache[keys.digits];
if (keys.nameKey && barcodePhotoCache[keys.nameKey]) return barcodePhotoCache[keys.nameKey];
}
if (item.imageUrl && String(item.imageUrl).indexOf('http') === 0) return String(item.imageUrl);
return '';
}

function parseAuphanVisualDiagramSpec(item) {
const prod = String((item && (item.product || item.auphanProduct || item.name)) || '').trim();
const sku = String((item && (item.sku || item.auphanSku)) || '').trim();
const cat = String((item && (item.menuPath || item.category)) || '').trim();
const hay = (prod + ' ' + sku + ' ' + cat).toLowerCase();

// Extract size/dimension badge from product name or SKU
let sizeBadge = '';
const mOz = prod.match(/\b(\d+(?:\.\d+)?\s*(?:oz|ml|l|lb|lbs|kg|g|mm|ct))\b/i);
const mDim = prod.match(/\b(\d+(?:\.\d+)?\s*"?\s*[x×]\s*\d+(?:\.\d+)?\s*"?)/i);
const mHash = prod.match(/(#\d+)\b/);
const mSizeWord = prod.match(/\b(x[1-4]|large|medium|small|sm|med|lg|lgr|\-\s*[lms])\b/i);
if (mOz) sizeBadge = mOz[1].replace(/\s+/g, '');
else if (mDim) sizeBadge = mDim[1].replace(/\s+/g, '');
else if (mHash) sizeBadge = mHash[1];
else if (mSizeWord) sizeBadge = mSizeWord[1].replace(/^-\s{0,}/, '').toUpperCase();

let kind = 'box';
let accent = '#38BDF8';
let bg = '#0F1B2D';
let plainDesc = 'Store / Kitchen Supply Item';
let pairingHint = '';

if (/garbage|trash|bal30|bal35|30x38|35x50/.test(hay)) {
kind = 'garbage_bag'; accent = '#94A3B8'; bg = '#181C24';
plainDesc = 'Heavy-Duty Black Garbage / Trash Liner';
pairingHint = 'For kitchen & store trash bins (Cleaning & Bags).';
} else if (/zipper|ziploc|reclosable|z04|z06|z10/.test(hay)) {
kind = 'zipper_bag'; accent = '#38BDF8'; bg = '#0E2030';
plainDesc = 'Clear Reclosable Zipper Poly Bag';
pairingHint = 'Used for chiles, spices, prep storage & portioning.';
} else if (/hdpe|roll\s*bag|veggie\s*roll|produce\s*bag/.test(hay)) {
kind = 'roll_bag'; accent = '#22C55E'; bg = '#0E261C';
plainDesc = 'Clear Roll Bags (Produce / Veggie Roll)';
pairingHint = 'Dispensed on tear-off roll for customer produce & veggies.';
} else if (/handle\s*bag|kraft|paper\s*bag|sandwich\s*bag|sos|cm6|es13713/.test(hay)) {
kind = 'kraft_bag'; accent = '#D97706'; bg = '#271D10';
plainDesc = /handle/.test(hay) ? 'Kraft Paper Takeout Bag with Handles' : (/sandwich|grease/.test(hay) ? 'Greaseproof Paper Sandwich / Food Bag' : 'Flat-Bottom Kraft Paper Bag');
pairingHint = /handle.*l\b|large|royal/.test(hay) ? 'Large FOH customer takeout bag.' : (/handle.*m\b|cm6|med/.test(hay) ? 'Medium FOH customer takeout bag.' : 'Standard brown kraft bag for small/single items.');
} else if (/1\s*oz|2\s*oz|sauce\s*cup|salsa\s*cup|portion\s*cup|souffle/.test(hay)) {
kind = /lid/.test(hay) ? 'round_lid' : 'sauce_cup'; accent = '#10B981'; bg = '#0D2620';
plainDesc = /lid/.test(hay) ? 'Clear Snap-On Lid for 1oz–2oz Portion/Salsa Cups' : 'Small Clear PP Salsa / Sauce Portion Cup';
pairingHint = 'Pair 1oz/2oz cup with matching clear flat portion cup lid.';
} else if (/horchata|drink\s*cup|cold\s*cup|14\s*oz|16\s*oz.*cup|12\s*oz.*cup|clear\s*cup/.test(hay)) {
kind = /lid/.test(hay) ? 'round_lid' : 'drink_cup'; accent = '#F59E0B'; bg = '#281E0E';
plainDesc = /lid/.test(hay) ? 'Clear Cup Lid (Flat / Dome) for Cold Drinks' : 'Clear Cold Drink / Horchata Cup';
pairingHint = 'Used for fresh Horchata & aguas frescas (pair with matching rim mm lid).';
} else if (/deli|soup\s*cont|8\s*oz|12\s*oz|16\s*oz|24\s*oz|32\s*oz|500\s*ml|550\s*g/.test(hay) && !/jar/.test(hay)) {
kind = /lid/.test(hay) ? 'round_lid' : 'deli_tub'; accent = '#20E3B2'; bg = '#0D2522';
plainDesc = /lid/.test(hay) ? 'Round Deli Container Lid (Fits 8oz–32oz Standard Rim)' : 'Round Clear Deli / Stew / Side Container';
pairingHint = 'Used for rice, beans, consomé, retail stews & to-go sides.';
} else if (/taco|clamshell|hinged|container|enchilada|chilaquil|foil|aluminum|tray|bowl/.test(hay)) {
kind = /lid/.test(hay) ? 'rect_lid' : (/bowl/.test(hay) ? 'bowl' : 'clamshell'); accent = '#FB923C'; bg = '#291B12';
plainDesc = /lid/.test(hay) ? 'Rectangular Container Lid' : (/bowl/.test(hay) ? 'Round Takeout Bowl' : 'Takeout Food Box / Clamshell Container');
pairingHint = 'Check exact dimensions (e.g. 6×6, 8×8, 9×6) to match Tacos x1–x4, Enchiladas, or Chilaquiles.';
} else if (/fork|knife|knives|spoon|cutlery|straw/.test(hay)) {
kind = 'cutlery'; accent = '#A78BFA'; bg = '#1E1630';
plainDesc = 'Disposable Takeout Cutlery / Straws';
pairingHint = 'FOH/BOH single-use utensils (Cutlery, Straws & Napkins).';
} else if (/napkin|servilleta|towel|toilet\s*paper|tissue/.test(hay)) {
kind = 'napkin'; accent = '#E2E8F0'; bg = '#1C222C';
plainDesc = /toilet/.test(hay) ? 'Bathroom Toilet Paper Roll' : (/towel/.test(hay) ? 'Multifold Brown Hand Paper Towels' : 'White Dispenser / Takeout Napkins');
pairingHint = 'Check pack vs. case count when ordering.';
} else if (/thermal|pos\s*roll|receipt|clover|card.*roll|80\s*mm|57\s*mm|3\s*1\/8|2\s*1\/4/.test(hay)) {
kind = 'pos_roll'; accent = '#38BDF8'; bg = '#102132';
plainDesc = /57|2\s*1\/4|card|clover|terminal/.test(hay) ? 'Card Terminal Thermal Paper Roll (2-1/4")' : 'POS Receipt Thermal Paper Roll (3-1/8" / 80mm)';
pairingHint = 'POS & Paper Rolls — check 3-1/8" (register) vs 2-1/4" (card machine).';
} else if (/bleach|fabuloso|harpic|soap|cleaner|sanitizer|detergent|chemical|4\s*l/.test(hay)) {
kind = 'jug'; accent = '#60A5FA'; bg = '#111E33';
plainDesc = 'Liquid Cleaning Chemical / Soap Bottle or 4L Jug';
pairingHint = 'Cleaning & Chemicals supply.';
} else if (/glove|nitrile/.test(hay)) {
kind = 'glove'; accent = '#60A5FA'; bg = '#111E33';
plainDesc = 'Disposable Food-Safe Nitrile Gloves Box';
pairingHint = 'Kitchen prep & cleaning gloves.';
} else if (/jar|mason/.test(hay)) {
kind = 'jar'; accent = '#34D399'; bg = '#0E251F';
plainDesc = 'Glass Salsa Mason Jar (250ml / 500ml)';
pairingHint = 'Used for retail house salsas in display fridge.';
} else if (/plate/.test(hay)) {
kind = 'plate'; accent = '#FBBF24'; bg = '#272010';
plainDesc = 'Disposable Paper / Foam / Bagasse Plate';
pairingHint = 'Dine-in & takeout taco/enchilada plates.';
} else if (/label|sticker|tape|envelope/.test(hay)) {
kind = 'label_roll'; accent = '#FACC15'; bg = '#26210E';
plainDesc = /envelope/.test(hay) ? 'Cash-Out Paper Envelopes' : 'Labels / Stickers / Labeling Tape';
pairingHint = 'POS & Paper Rolls / Front counter admin supply.';
} else if (/onion|tomato|tomatillo|cilantro|lime|jalap|serrano|poblano|avocado|garlic|produce|mushroom/.test(hay)) {
kind = 'produce'; accent = '#22C55E'; bg = '#0F2519';
plainDesc = 'Fresh Produce / Vegetable Item';
pairingHint = 'Produce order item (Mon–Fri delivery).';
} else if (/beef|pork|chicken|chorizo|meat|birria|carnitas/.test(hay)) {
kind = 'meat'; accent = '#F87171'; bg = '#2A1416';
plainDesc = 'Raw Meat / Protein Item';
pairingHint = 'Butcher / Meat order item (Mon–Sat delivery).';
}

return { kind, accent, bg, sizeBadge, plainDesc, pairingHint };
}

function buildAuphanDiagramSvg(spec, largeMode) {
const c = spec.accent;
const bg = spec.bg;
const sz = spec.sizeBadge ? escapeCashOutHtml(spec.sizeBadge.slice(0, 7)) : '';
let shape = '';
switch (spec.kind) {
case 'kraft_bag':
shape = `<path d="M26 22c0-7 12-7 12 0" fill="none" stroke="${c}" stroke-width="2.5"/><rect x="17" y="22" width="30" height="32" rx="3" fill="${c}" fill-opacity="0.24" stroke="${c}" stroke-width="2.2"/><line x1="17" y1="30" x2="47" y2="30" stroke="${c}" stroke-width="1.4" opacity="0.6"/>`;
break;
case 'garbage_bag':
shape = `<path d="M26 14h12l-2 7h-8z" fill="${c}" fill-opacity="0.35" stroke="${c}" stroke-width="2"/><path d="M22 21h20c5 8 7 18 5 29a5 5 0 0 1-5 4H22a5 5 0 0 1-5-4c-2-11 0-21 5-29z" fill="${c}" fill-opacity="0.22" stroke="${c}" stroke-width="2.2"/>`;
break;
case 'zipper_bag':
shape = `<rect x="16" y="14" width="32" height="38" rx="3" fill="${c}" fill-opacity="0.18" stroke="${c}" stroke-width="2.2"/><line x1="16" y1="22" x2="48" y2="22" stroke="${c}" stroke-width="2.4"/><line x1="16" y1="25" x2="48" y2="25" stroke="${c}" stroke-width="1.2" stroke-dasharray="3 2"/>`;
break;
case 'roll_bag':
shape = `<ellipse cx="22" cy="32" rx="7" ry="15" fill="${c}" fill-opacity="0.28" stroke="${c}" stroke-width="2.2"/><path d="M22 17h20c4 0 7 6.7 7 15s-3 15-7 15H22" fill="${c}" fill-opacity="0.16" stroke="${c}" stroke-width="2.2"/><ellipse cx="22" cy="32" rx="2.5" ry="6" fill="${bg}" stroke="${c}" stroke-width="1.5"/>`;
break;
case 'sauce_cup':
shape = `<ellipse cx="32" cy="24" rx="16" ry="5" fill="${c}" fill-opacity="0.32" stroke="${c}" stroke-width="2.2"/><path d="M16 24l4 20c1 3 23 3 24 0l4-20" fill="${c}" fill-opacity="0.18" stroke="${c}" stroke-width="2.2"/>`;
break;
case 'drink_cup':
shape = `<ellipse cx="32" cy="16" rx="14" ry="4" fill="${c}" fill-opacity="0.3" stroke="${c}" stroke-width="2.2"/><path d="M18 16l4 35c1 3 19 3 20 0l4-35" fill="${c}" fill-opacity="0.18" stroke="${c}" stroke-width="2.2"/><line x1="36" y1="8" x2="32" y2="22" stroke="${c}" stroke-width="2.2"/>`;
break;
case 'deli_tub':
shape = `<ellipse cx="32" cy="19" rx="18" ry="5.5" fill="${c}" fill-opacity="0.3" stroke="${c}" stroke-width="2.2"/><path d="M14 19l3 27c1 4 29 4 30 0l3-27" fill="${c}" fill-opacity="0.18" stroke="${c}" stroke-width="2.2"/>`;
break;
case 'round_lid':
shape = `<ellipse cx="32" cy="32" rx="20" ry="9" fill="${c}" fill-opacity="0.25" stroke="${c}" stroke-width="2.4"/><ellipse cx="32" cy="31" rx="14" ry="5.5" fill="none" stroke="${c}" stroke-width="1.6"/>`;
break;
case 'rect_lid':
shape = `<rect x="12" y="21" width="40" height="22" rx="4" fill="${c}" fill-opacity="0.24" stroke="${c}" stroke-width="2.2"/><rect x="17" y="25" width="30" height="14" rx="2" fill="none" stroke="${c}" stroke-width="1.5"/>`;
break;
case 'clamshell':
shape = `<path d="M14 28l18-10 18 10v16l-18 10-18-10z" fill="${c}" fill-opacity="0.22" stroke="${c}" stroke-width="2.2"/><path d="M14 28l18 10 18-10M32 38v16" fill="none" stroke="${c}" stroke-width="1.8"/>`;
break;
case 'bowl':
shape = `<ellipse cx="32" cy="24" rx="20" ry="6" fill="${c}" fill-opacity="0.28" stroke="${c}" stroke-width="2.2"/><path d="M12 24c1 16 9 23 20 23s19-7 20-23" fill="${c}" fill-opacity="0.18" stroke="${c}" stroke-width="2.2"/>`;
break;
case 'cutlery':
shape = `<path d="M22 14v14m-3-14v10a3 3 0 0 0 6 0V14m-3 14v22" fill="none" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/><path d="M42 14c3 0 5 5 5 11v25h-5V14z" fill="${c}" fill-opacity="0.28" stroke="${c}" stroke-width="2.2"/>`;
break;
case 'napkin':
shape = `<rect x="14" y="18" width="36" height="28" rx="3" fill="${c}" fill-opacity="0.22" stroke="${c}" stroke-width="2.2"/><line x1="14" y1="26" x2="50" y2="26" stroke="${c}" stroke-width="1.5"/><line x1="14" y1="34" x2="50" y2="34" stroke="${c}" stroke-width="1.5"/>`;
break;
case 'pos_roll':
shape = `<circle cx="29" cy="29" r="14" fill="${c}" fill-opacity="0.22" stroke="${c}" stroke-width="2.2"/><circle cx="29" cy="29" r="4.5" fill="${bg}" stroke="${c}" stroke-width="2"/><path d="M43 29v21H28" fill="none" stroke="${c}" stroke-width="2.2"/>`;
break;
case 'jug':
shape = `<rect x="26" y="11" width="12" height="6" rx="2" fill="${c}" fill-opacity="0.4" stroke="${c}" stroke-width="2"/><path d="M20 17h24a4 4 0 0 1 4 4v29a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V21a4 4 0 0 1 4-4z" fill="${c}" fill-opacity="0.2" stroke="${c}" stroke-width="2.2"/><rect x="37" y="22" width="6" height="12" rx="3" fill="${bg}" stroke="${c}" stroke-width="1.8"/>`;
break;
case 'jar':
shape = `<rect x="22" y="13" width="20" height="6" rx="2" fill="${c}" fill-opacity="0.4" stroke="${c}" stroke-width="2"/><rect x="18" y="19" width="28" height="33" rx="6" fill="${c}" fill-opacity="0.2" stroke="${c}" stroke-width="2.2"/>`;
break;
case 'plate':
shape = `<circle cx="32" cy="32" r="20" fill="${c}" fill-opacity="0.22" stroke="${c}" stroke-width="2.2"/><circle cx="32" cy="32" r="12" fill="none" stroke="${c}" stroke-width="1.6"/>`;
break;
case 'label_roll':
shape = `<circle cx="32" cy="32" r="16" fill="${c}" fill-opacity="0.25" stroke="${c}" stroke-width="2.2"/><circle cx="32" cy="32" r="6" fill="${bg}" stroke="${c}" stroke-width="2"/>`;
break;
case 'produce':
shape = `<circle cx="32" cy="35" r="15" fill="${c}" fill-opacity="0.26" stroke="${c}" stroke-width="2.2"/><path d="M32 20c0-6 6-9 10-8-2 5-5 8-10 8z" fill="${c}"/>`;
break;
case 'meat':
shape = `<ellipse cx="32" cy="33" rx="19" ry="13" fill="${c}" fill-opacity="0.26" stroke="${c}" stroke-width="2.2"/><circle cx="24" cy="32" r="4" fill="${bg}" stroke="${c}" stroke-width="2"/>`;
break;
default:
shape = `<rect x="15" y="16" width="34" height="32" rx="5" fill="${c}" fill-opacity="0.2" stroke="${c}" stroke-width="2.2"/><line x1="15" y1="26" x2="49" y2="26" stroke="${c}" stroke-width="1.8"/>`;
}
const badgeSvg = sz
? `<rect x="4" y="45" width="56" height="15" rx="4" fill="rgba(11,14,20,0.88)" stroke="${c}" stroke-opacity="0.6" stroke-width="1"/><text x="32" y="55.5" text-anchor="middle" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="9.5" font-weight="800">${sz}</text>`
: '';
const w = largeMode ? 170 : 64;
return `<svg viewBox="0 0 64 64" width="${w}" height="${w}" xmlns="http://www.w3.org/2000/svg"><rect width="64" height="64" rx="10" fill="${bg}"/>${shape}${badgeSvg}</svg>`;
}

function buildAuphanVisualThumbButtonHtml(item, isSmall) {
if (!item) return '';
const regKey = 'av_' + (++_auphanVisualLookupSeq);
_auphanVisualLookupRegistry[regKey] = item;
const savedPhoto = getSavedPhotoForAuphanItem(item);
const spec = parseAuphanVisualDiagramSpec(item);
const inner = savedPhoto
? `<img src="${escapeCashOutHtml(savedPhoto)}" alt="${escapeCashOutHtml(item.product || '')}"><span class="auphan-vis-badge-real">IMG</span>`
: buildAuphanDiagramSvg(spec, false);
return `<button type="button" class="auphan-vis-thumb ${isSmall ? 'auphan-vis-thumb-sm' : ''}" onclick="event.stopPropagation(); openAuphanVisualLightboxByKey('${regKey}')" title="Click to preview &amp; verify product picture">${inner}</button>`;
}

function openAuphanVisualLightboxByKey(regKey) {
const item = _auphanVisualLookupRegistry[regKey];
if (!item) return;
openAuphanVisualLightbox(item);
}

function openAuphanVisualLightbox(item) {
_auphanVisualLightboxItem = item;
const ov = document.getElementById('auphan-visual-lightbox');
if (!ov) return;
renderAuphanVisualLightboxContent();
ov.style.display = 'flex';
// If it has an 8+ digit barcode SKU and no saved photo yet, try automatic OpenFoodFacts lookup!
const saved = getSavedPhotoForAuphanItem(item);
const keys = getAuphanPhotoKeysForItem(item);
if (!saved && keys.digits && keys.digits.length >= 8) {
fetchAuphanPhotoFromOpenFoodFacts(item, true);
}
}

function closeAuphanVisualLightbox() {
const ov = document.getElementById('auphan-visual-lightbox');
if (ov) ov.style.display = 'none';
_auphanVisualLightboxItem = null;
}

function renderAuphanVisualLightboxContent() {
const item = _auphanVisualLightboxItem;
if (!item) return;
const titleEl = document.getElementById('aup-lb-title');
const metaEl = document.getElementById('aup-lb-meta');
const stageEl = document.getElementById('aup-lb-visual-stage');
const specsEl = document.getElementById('aup-lb-specs');
const actionsEl = document.getElementById('aup-lb-actions');

const prod = String(item.product || item.auphanProduct || '').trim();
const sku = String(item.sku || item.auphanSku || '').trim();
const savedPhoto = getSavedPhotoForAuphanItem(item);
const spec = parseAuphanVisualDiagramSpec(item);
const pathBadge = buildAuphanMenuPathBadgeHtml(item);

if (titleEl) titleEl.innerText = prod || 'Auphan Product';
if (metaEl) {
metaEl.innerHTML = `${pathBadge}${sku ? `<span>SKU: <strong style="color:var(--text-main);">${escapeCashOutHtml(sku)}</strong></span>` : ''}${item.supplier ? `<span>Supplier: ${escapeCashOutHtml(item.supplier)}</span>` : ''}`;
}
if (stageEl) {
if (savedPhoto) {
stageEl.innerHTML = `<img src="${escapeCashOutHtml(savedPhoto)}" alt="${escapeCashOutHtml(prod)}" style="max-width:100%; max-height:42vh; border-radius:10px; object-fit:contain;">`;
} else {
stageEl.innerHTML = `<div style="display:flex; flex-direction:column; align-items:center; gap:8px; text-align:center;">
${buildAuphanDiagramSvg(spec, true)}
<div style="font-size:11px; color:var(--text-muted);">Visual type preview from SKU &amp; description — attach a real photo or check Google Images below.</div>
</div>`;
}
}
if (specsEl) {
specsEl.innerHTML = `
<div><strong style="color:var(--brand-teal);">Identified Type:</strong> ${escapeCashOutHtml(spec.plainDesc)}${spec.sizeBadge ? ` <span style="color:var(--amber-zone); font-weight:800;">(${escapeCashOutHtml(spec.sizeBadge)})</span>` : ''}</div>
${spec.pairingHint ? `<div style="margin-top:4px;"><strong style="color:var(--text-main);">Linking Tip:</strong> ${escapeCashOutHtml(spec.pairingHint)}</div>` : ''}
`;
}
if (actionsEl) {
const googleQuery = encodeURIComponent([sku, prod, item.isInternalSupply ? 'packaging restaurant supply' : ''].filter(Boolean).join(' '));
const googleImgUrl = `https://www.google.com/search?tbm=isch&q=${googleQuery}`;
actionsEl.innerHTML = `
<a href="${googleImgUrl}" target="_blank" rel="noopener" style="text-decoration:none; background:rgba(56,189,248,0.16); border:1px solid #38BDF8; color:#38BDF8; padding:7px 11px; border-radius:8px; font-size:11.5px; font-weight:800;">
🔍 Real Photo on Google Images ↗
</a>
<label style="background:rgba(16,185,129,0.15); border:1px solid var(--green-zone); color:var(--green-zone); padding:7px 11px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">
📷 Snap / Upload Photo
<input type="file" accept="image/jpeg,image/png,image/webp,image/heic" capture="environment" style="display:none;" onchange="handleAuphanCustomPhotoUpload(event)">
</label>
<button type="button" onclick="promptPasteAuphanPhotoUrl()" class="co-subtle-toggle-btn" style="padding:7px 10px;">🔗 Paste Image URL</button>
<button type="button" onclick="fetchAuphanPhotoFromOpenFoodFacts(_auphanVisualLightboxItem, false)" class="co-subtle-toggle-btn" style="padding:7px 10px;">🔎 Auto Barcode Lookup</button>
${savedPhoto ? `<button type="button" onclick="clearSavedPhotoForAuphanItem()" class="co-subtle-toggle-btn" style="padding:7px 10px; color:var(--red-zone); border-color:rgba(239,68,68,0.4);">Remove Photo</button>` : ''}
`;
}
}

function savePhotoToAuphanIndex(item, urlStr) {
if (!item || !urlStr) return;
const keys = getAuphanPhotoKeysForItem(item);
if (keys.skuKey) auphanProductPhotoIndex[keys.skuKey] = urlStr;
if (keys.nameKey) auphanProductPhotoIndex[keys.nameKey] = urlStr;
saveSombrerosState(true);
renderAuphanVisualLightboxContent();
if (document.getElementById('auphan-cat-picker-results')) renderAuphanCatalogPickerResults();
else if (document.getElementById('modal-editor-container') && document.getElementById('custom-modal')?.style.display === 'flex') {
if (_internalSupplyLinkerRows && _internalSupplyLinkerRows.length > 0 && document.getElementById('modal-title')?.innerText.includes('Internal Supplies')) {
renderInternalSupplyReviewModalBody();
} else {
renderAuphanItemLinkerModalContent();
}
}
}

function clearSavedPhotoForAuphanItem() {
const item = _auphanVisualLightboxItem;
if (!item) return;
const keys = getAuphanPhotoKeysForItem(item);
if (keys.skuKey) delete auphanProductPhotoIndex[keys.skuKey];
if (keys.nameKey) delete auphanProductPhotoIndex[keys.nameKey];
saveSombrerosState(true);
renderAuphanVisualLightboxContent();
}

function promptPasteAuphanPhotoUrl() {
const item = _auphanVisualLightboxItem;
if (!item) return;
const url = window.prompt('Paste direct image URL (https://...) for ' + (item.product || 'this product') + ':', getSavedPhotoForAuphanItem(item) || '');
if (url && url.trim().startsWith('http')) {
savePhotoToAuphanIndex(item, url.trim());
showTopToast({ title: '✓ Photo Saved to Index', message: 'Image linked to ' + (item.product || item.sku) + ' for all future syncs.', variant: 'ordered', durationMs: 2600 });
}
}

function handleAuphanCustomPhotoUpload(evt) {
const file = evt && evt.target && evt.target.files && evt.target.files[0];
const item = _auphanVisualLightboxItem;
if (!file || !item) return;
const reader = new FileReader();
reader.onload = (e) => {
const img = new Image();
img.onload = () => {
const maxSide = 320;
const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
const c = document.createElement('canvas');
c.width = Math.max(1, Math.round(img.width * scale));
c.height = Math.max(1, Math.round(img.height * scale));
const ctx = c.getContext('2d');
ctx.drawImage(img, 0, 0, c.width, c.height);
const dataUrl = c.toDataURL('image/jpeg', 0.72);
savePhotoToAuphanIndex(item, dataUrl);
showTopToast({ title: '✓ Photo Indexed', message: 'Saved thumbnail for ' + (item.product || item.sku) + '.', variant: 'ordered', durationMs: 2600 });
};
img.src = e.target.result;
};
reader.readAsDataURL(file);
}

function fetchAuphanPhotoFromOpenFoodFacts(item, silent) {
if (!item) return;
const keys = getAuphanPhotoKeysForItem(item);
const done = (url) => {
if (url) {
savePhotoToAuphanIndex(item, url);
if (!silent) showTopToast({ title: '✓ Photo Found', message: 'Loaded product photo from Open Food Facts & saved to index.', variant: 'ordered', durationMs: 2600 });
} else if (!silent) {
showTopToast({ title: 'No Barcode Photo Found', message: 'Use "Real Photo on Google Images" or "Snap / Upload Photo" to save it.', variant: 'amber', durationMs: 3200 });
}
};
if (keys.digits && keys.digits.length >= 8) {
fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(keys.digits)}.json?fields=image_front_url,image_url,image_front_small_url`)
.then(r => r.json())
.then(d => {
const p = d && d.product;
done((p && (p.image_front_url || p.image_url || p.image_front_small_url)) || '');
}).catch(() => done(''));
} else {
const q = encodeURIComponent(String(item.product || '').trim());
fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${q}&search_simple=1&action=process&json=1&page_size=3&fields=image_front_url,image_url,image_front_small_url`)
.then(r => r.json())
.then(d => {
const list = (d && Array.isArray(d.products)) ? d.products : [];
const m = list.find(p => p.image_front_url || p.image_url || p.image_front_small_url);
done(m ? (m.image_front_url || m.image_url || m.image_front_small_url) : '');
}).catch(() => done(''));
}
}

// =========================================================================
// B) CATERING HUB & LIVE PUBLIC CLIENT QUOTE BUILDER (?mode=catering)
// =========================================================================
let cateringEvents = [];
let cateringPricingConfig = {
tacoPrice: 4.50,
quesabirriaPrice: 4.50,
tamaleDozenPrice: 82.00,
ricePerGuest: 1.99,
beansPerGuest: 1.99,
salsaJarPrice: 8.99,
horchataPerGuest: 4.00,
tresLechesPerGuest: 4.75,
aluminumTraysFee: 20.00,
chafingKitFee: 45.00,
deliveryFee: 40.00,
staff1Fee: 120.00,
staff2Fee: 225.00,
gstRate: 0.05,
depositRate: 0.50,
sendCustomerCopyEmail: true
};

const CATERING_PROTEIN_OPTIONS = [
{ key: 'Carnitas', label: 'Pork Carnitas', hubMeat: 'Pork - 1 Pack [Trimpac - Mon-Fri]' },
{ key: 'Chicken Tinga', label: 'Chicken Tinga', hubMeat: 'Chicken - Kilos [Other - Mon-Fri]' },
{ key: 'Birria', label: 'Beef Birria Stew', hubMeat: 'Beef - 1 Pack [Trimpac - Mon-Fri]' },
{ key: 'Beef Tinga', label: 'Beef Tinga', hubMeat: 'Beef - 1 Pack [Trimpac - Mon-Fri]' },
{ key: 'Cochinita', label: 'Pork Cochinita', hubMeat: 'Pork - 1 Pack [Trimpac - Mon-Fri]' },
{ key: 'Rajas', label: 'Rajas Champiñones (Veg)', hubMeat: 'Poblano Pepper - 5lbs [Freshpoint]' }
];

const CATERING_STATUS_LIST = [
{ key: 'new_quote', label: 'New Quote', color: '#38BDF8' },
{ key: 'quote_sent', label: 'Quote Sent', color: 'var(--amber-zone)' },
{ key: 'confirmed', label: 'Deposit Paid ✓', color: 'var(--green-zone)' },
{ key: 'in_prep', label: 'In Prep', color: '#A855F7' },
{ key: 'completed', label: 'Completed', color: 'var(--brand-teal)' },
{ key: 'cancelled', label: 'Cancelled', color: 'var(--red-zone)' }
];

let cateringStaffFilter = 'upcoming';
let cateringQuoteDraft = null;
let cateringPublicSubmittedReceipt = null;
let isCateringPublicPortalMode = false;

function getEffectiveCateringPricing() {
if (window.SOMBREROS_PUBLIC_CATERING_PRICING && typeof window.SOMBREROS_PUBLIC_CATERING_PRICING === 'object') {
return Object.assign({}, cateringPricingConfig, window.SOMBREROS_PUBLIC_CATERING_PRICING);
}
return Object.assign({}, cateringPricingConfig);
}

function getPublicCateringPortalUrl() {
const base = String(window.SOMBREROS_WEBAPP_URL || cloudWebAppUrl || (window.location.href.split('?')[0]) || '').trim();
if (!base) return '';
const sep = base.includes('?') ? '&' : '?';
return `${base}${sep}mode=catering`;
}

function createDefaultCateringDraft(preset) {
const guests = 50;
const tpg = preset === 'feast' ? 2.5 : 3;
const totalTacos = Math.round(guests * tpg);
const draft = {
id: '',
source: isCateringPublicPortalMode ? 'Client Web Quote' : ('In-Store (' + (currentLoggedInUser || 'Admin') + ')'),
status: 'new_quote',
customerName: '',
customerEmail: '',
customerPhone: '',
eventDate: getLocalDateKey(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)),
eventTime: '12:30',
guests: guests,
serviceType: 'delivery',
deliveryAddress: '',
tacosPerGuest: tpg,
totalTacos: totalTacos,
proteinSplit: { 'Carnitas': 0, 'Chicken Tinga': 0, 'Birria': 0, 'Beef Tinga': 0, 'Cochinita': 0, 'Rajas': 0 },
selectedProteins: ['Carnitas', 'Chicken Tinga', 'Birria', 'Beef Tinga'],
includeQuesabirria: preset === 'quesabirria',
quesabirriaQty: preset === 'quesabirria' ? guests : 0,
tamalesDozens: preset === 'feast' ? 2 : 0,
tamalesRoja: preset === 'feast' ? 12 : 0,
tamalesVerde: preset === 'feast' ? 12 : 0,
includeRice: preset === 'feast',
includeBeans: preset === 'feast',
extraSalsaJars: 0,
includeHorchata: preset === 'quesabirria',
includeTresLeches: false,
includeAluminumTrays: true,
includeChafingKit: preset === 'quesabirria',
staffCount: 0,
notes: ''
};
autoDistributeCateringTacos(draft);
return draft;
}

function autoDistributeCateringTacos(draft) {
if (!draft) return;
const total = Math.max(0, Math.round(Number(draft.guests || 0) * Number(draft.tacosPerGuest || 0)));
draft.totalTacos = total;
const active = (Array.isArray(draft.selectedProteins) && draft.selectedProteins.length > 0)
? draft.selectedProteins
: ['Carnitas', 'Chicken Tinga', 'Birria'];
draft.selectedProteins = active;
const split = {};
CATERING_PROTEIN_OPTIONS.forEach(p => { split[p.key] = 0; });
if (total > 0 && active.length > 0) {
const base = Math.floor(total / active.length);
let rem = total - (base * active.length);
active.forEach(k => {
split[k] = base + (rem > 0 ? 1 : 0);
if (rem > 0) rem--;
});
}
draft.proteinSplit = split;
}

function computeCateringQuoteTotals(draft) {
const p = getEffectiveCateringPricing();
const g = Math.max(1, Number(draft.guests || 1));
const tacosCount = Object.values(draft.proteinSplit || {}).reduce((s, v) => s + Math.max(0, Number(v || 0)), 0);
const tacosSub = Math.round(tacosCount * Number(p.tacoPrice || 4.5) * 100) / 100;
const qbQty = draft.includeQuesabirria ? Math.max(0, Number(draft.quesabirriaQty || 0)) : 0;
const qbSub = Math.round(qbQty * Number(p.quesabirriaPrice || 4.5) * 100) / 100;
const tamDoz = Math.max(0, Number(draft.tamalesDozens || 0));
const tamSub = Math.round(tamDoz * Number(p.tamaleDozenPrice || 82) * 100) / 100;
const riceSub = draft.includeRice ? Math.round(g * Number(p.ricePerGuest || 1.99) * 100) / 100 : 0;
const beansSub = draft.includeBeans ? Math.round(g * Number(p.beansPerGuest || 1.99) * 100) / 100 : 0;
const salsaSub = Math.round(Math.max(0, Number(draft.extraSalsaJars || 0)) * Number(p.salsaJarPrice || 8.99) * 100) / 100;
const horchataSub = draft.includeHorchata ? Math.round(g * Number(p.horchataPerGuest || 4.0) * 100) / 100 : 0;
const cakeSub = draft.includeTresLeches ? Math.round(g * Number(p.tresLechesPerGuest || 4.75) * 100) / 100 : 0;
const traysSub = draft.includeAluminumTrays ? Number(p.aluminumTraysFee || 20) : 0;
const chafingSub = draft.includeChafingKit ? Number(p.chafingKitFee || 45) : 0;
const deliverySub = draft.serviceType === 'delivery' ? Number(p.deliveryFee || 40) : 0;
const staffSub = Number(draft.staffCount || 0) === 1 ? Number(p.staff1Fee || 120) : (Number(draft.staffCount || 0) >= 2 ? Number(p.staff2Fee || 225) : 0);

const subtotal = Math.round((tacosSub + qbSub + tamSub + riceSub + beansSub + salsaSub + horchataSub + cakeSub + traysSub + chafingSub + deliverySub + staffSub) * 100) / 100;
const gst = Math.round(subtotal * Number(p.gstRate || 0.05) * 100) / 100;
const total = Math.round((subtotal + gst) * 100) / 100;
const deposit = Math.round(total * Number(p.depositRate || 0.5) * 100) / 100;
const perGuest = Math.round((total / g) * 100) / 100;

return {
tacosCount, tacosSub, qbQty, qbSub, tamDoz, tamSub,
riceSub, beansSub, salsaSub, horchataSub, cakeSub,
traysSub, chafingSub, deliverySub, staffSub,
subtotal, gst, total, deposit, perGuest
};
}

function buildCateringPrepBreakdown(ev) {
const split = ev.proteinSplit || {};
const lines = [];
let minTotalG = 0, maxTotalG = 0;
Object.keys(split).forEach(k => {
const qty = Math.max(0, Number(split[k] || 0));
if (qty <= 0) return;
const minG = qty * 60;
const maxG = qty * 70;
minTotalG += minG;
maxTotalG += maxG;
lines.push({ name: k, qty, minG, maxG });
});
const qbQty = ev.includeQuesabirria ? Math.max(0, Number(ev.quesabirriaQty || 0)) : 0;
if (qbQty > 0) {
const minG = qbQty * 65;
const maxG = qbQty * 75;
minTotalG += minG;
maxTotalG += maxG;
lines.push({ name: 'Birria (for Mini Quesabirrias)', qty: qbQty, minG, maxG });
}
const totalTacos = lines.reduce((s, l) => s + l.qty, 0);
const tortillasNeeded = Math.ceil(totalTacos * 1.1);
const fmtW = (g) => g >= 1000 ? ((g / 1000).toFixed(2) + ' kg') : (g + ' g');
return { lines, minTotalG, maxTotalG, totalTacos, tortillasNeeded, fmtW };
}

function bootPublicCateringPortal() {
isCateringPublicPortalMode = true;
document.body.classList.add('public-catering-mode');
if (window.SOMBREROS_PUBLIC_CATERING_PRICING) {
cateringPricingConfig = Object.assign({}, cateringPricingConfig, window.SOMBREROS_PUBLIC_CATERING_PRICING);
}
if (!cateringQuoteDraft) cateringQuoteDraft = createDefaultCateringDraft('classic');
const root = document.getElementById('public-catering-portal');
if (root) {
root.style.display = 'block';
renderCateringQuoteBuilderInto('public-catering-portal', true);
}
}

function applyCateringPreset(presetKey, targetId, isPublic) {
const prev = cateringQuoteDraft || createDefaultCateringDraft(presetKey);
const next = createDefaultCateringDraft(presetKey);
next.customerName = prev.customerName;
next.customerEmail = prev.customerEmail;
next.customerPhone = prev.customerPhone;
next.eventDate = prev.eventDate;
next.eventTime = prev.eventTime;
next.guests = prev.guests;
next.serviceType = prev.serviceType;
next.deliveryAddress = prev.deliveryAddress;
next.notes = prev.notes;
if (next.includeQuesabirria) next.quesabirriaQty = next.guests;
autoDistributeCateringTacos(next);
cateringQuoteDraft = next;
renderCateringQuoteBuilderInto(targetId, isPublic);
}

function updateCateringDraftField(field, value, targetId, isPublic, rerender) {
if (!cateringQuoteDraft) cateringQuoteDraft = createDefaultCateringDraft('classic');
cateringQuoteDraft[field] = value;
if (field === 'guests') {
const g = Math.max(1, parseInt(value, 10) || 1);
cateringQuoteDraft.guests = g;
autoDistributeCateringTacos(cateringQuoteDraft);
if (cateringQuoteDraft.includeQuesabirria) cateringQuoteDraft.quesabirriaQty = g;
} else if (field === 'tacosPerGuest') {
cateringQuoteDraft.tacosPerGuest = Number(value) || 0;
autoDistributeCateringTacos(cateringQuoteDraft);
} else if (field === 'includeQuesabirria') {
cateringQuoteDraft.includeQuesabirria = Boolean(value);
cateringQuoteDraft.quesabirriaQty = value ? cateringQuoteDraft.guests : 0;
} else if (field === 'tamalesDozens') {
const doz = Math.max(0, parseInt(value, 10) || 0);
cateringQuoteDraft.tamalesDozens = doz;
const tot = doz * 12;
cateringQuoteDraft.tamalesRoja = Math.ceil(tot / 2);
cateringQuoteDraft.tamalesVerde = tot - cateringQuoteDraft.tamalesRoja;
}
if (rerender) {
renderCateringQuoteBuilderInto(targetId, isPublic);
} else {
updateCateringQuoteTotalsBarUI();
}
}

function toggleCateringProteinSelection(proteinKey, targetId, isPublic) {
if (!cateringQuoteDraft) return;
const list = Array.isArray(cateringQuoteDraft.selectedProteins) ? [...cateringQuoteDraft.selectedProteins] : [];
const idx = list.indexOf(proteinKey);
if (idx === -1) list.push(proteinKey);
else if (list.length > 1) list.splice(idx, 1);
cateringQuoteDraft.selectedProteins = list;
autoDistributeCateringTacos(cateringQuoteDraft);
renderCateringQuoteBuilderInto(targetId, isPublic);
}

function stepCateringProteinCount(proteinKey, delta, targetId, isPublic) {
if (!cateringQuoteDraft) return;
if (!cateringQuoteDraft.proteinSplit) cateringQuoteDraft.proteinSplit = {};
const nextVal = Math.max(0, (Number(cateringQuoteDraft.proteinSplit[proteinKey]) || 0) + delta);
cateringQuoteDraft.proteinSplit[proteinKey] = nextVal;
if (nextVal > 0 && !cateringQuoteDraft.selectedProteins.includes(proteinKey)) {
cateringQuoteDraft.selectedProteins.push(proteinKey);
}
cateringQuoteDraft.totalTacos = Object.values(cateringQuoteDraft.proteinSplit).reduce((s, v) => s + Math.max(0, Number(v || 0)), 0);
renderCateringQuoteBuilderInto(targetId, isPublic);
}

function updateCateringQuoteTotalsBarUI() {
const bar = document.getElementById('cat-live-totals-readout');
if (!bar || !cateringQuoteDraft) return;
const t = computeCateringQuoteTotals(cateringQuoteDraft);
bar.innerHTML = `
<div style="display:flex; flex-wrap:wrap; gap:6px 16px; align-items:baseline; justify-content:space-between; font-variant-numeric:tabular-nums;">
<div>
<span style="font-size:11px; color:var(--text-muted);">Subtotal: <strong>${fmtCad(t.subtotal)}</strong> · GST (5%): <strong>${fmtCad(t.gst)}</strong></span>
<div style="font-size:19px; font-weight:900; color:var(--green-zone);">Est. Total: ${fmtCad(t.total)} CAD <span style="font-size:12px; color:var(--text-secondary); font-weight:700;">(${fmtCad(t.perGuest)} / guest)</span></div>
</div>
<div style="text-align:right;">
<div style="font-size:11px; color:var(--text-muted);">50% Confirmation Deposit</div>
<strong style="font-size:15px; color:var(--brand-teal);">${fmtCad(t.deposit)} CAD</strong>
</div>
</div>`;
}

function renderCateringQuoteBuilderInto(containerId, isPublic) {
const el = document.getElementById(containerId);
if (!el) return;
if (!cateringQuoteDraft) cateringQuoteDraft = createDefaultCateringDraft('classic');
const d = cateringQuoteDraft;
const p = getEffectiveCateringPricing();
const t = computeCateringQuoteTotals(d);
const escCid = containerId.replace(/'/g, "\\'");

if (isPublic && cateringPublicSubmittedReceipt) {
const r = cateringPublicSubmittedReceipt;
const pSplit = Object.keys(r.proteinSplit || {}).filter(k => Number(r.proteinSplit[k] || 0) > 0).map(k => `${k}: ${r.proteinSplit[k]}`).join(' · ');
el.innerHTML = `
<div class="catering-public-shell">
<div class="cat-card" style="border-left:5px solid var(--green-zone); text-align:center; padding:26px 20px;">
<div style="font-size:48px; color:var(--green-zone); line-height:1; margin-bottom:10px;">✓</div>
<div class="logo-text" style="font-size:26px;">SOMBREROS CATERING</div>
<div style="font-size:12px; color:var(--brand-teal); font-weight:800; margin:4px 0 14px 0;">Quote Request Received · Ref #${escapeCashOutHtml(r.id)}</div>
<p style="font-size:13.5px; color:var(--text-secondary); max-width:520px; margin:0 auto 18px auto; line-height:1.5;">
Thank you, <strong>${escapeCashOutHtml(r.customerName)}</strong>! Our leadership team at <strong>1151 Homer St, Vancouver</strong> has received your catering quote request and will confirm availability shortly.${r.customerEmail ? ' A copy has been sent to <strong>' + escapeCashOutHtml(r.customerEmail) + '</strong>.' : ''}
</p>
<div style="text-align:left; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:12px; padding:14px 16px; max-width:520px; margin:0 auto 18px auto; font-size:13px; line-height:1.6;">
<div><strong>Event:</strong> ${escapeCashOutHtml(r.eventDate || 'TBD')} ${escapeCashOutHtml(r.eventTime || '')} · <strong>${r.guests} Guests</strong></div>
<div><strong>Service:</strong> ${r.serviceType === 'delivery' ? ('Delivery' + (r.deliveryAddress ? ' (' + escapeCashOutHtml(r.deliveryAddress) + ')' : '')) : 'In-Store Pickup (1151 Homer St)'}</div>
${r.totalTacos > 0 ? `<div><strong>Street Tacos (${r.totalTacos}):</strong> ${escapeCashOutHtml(pSplit)}</div>` : ''}
${r.includeQuesabirria && r.quesabirriaQty > 0 ? `<div><strong>Mini Quesabirrias (4" w/ Consomé):</strong> ${r.quesabirriaQty}</div>` : ''}
${r.tamalesDozens > 0 ? `<div><strong>Tamales:</strong> ${r.tamalesDozens} dozen (Roja ${r.tamalesRoja}, Verde ${r.tamalesVerde})</div>` : ''}
${(r.includeRice || r.includeBeans) ? `<div><strong>Sides:</strong> ${[r.includeRice ? 'Mexican Rice' : '', r.includeBeans ? 'Refried Beans' : ''].filter(Boolean).join(' & ')} (${r.guests} guests)</div>` : ''}
${r.includeHorchata ? `<div><strong>Fresh Horchata (14oz):</strong> ${r.guests} guests</div>` : ''}
${r.includeTresLeches ? `<div><strong>Tres Leches Cake:</strong> ${r.guests} guests</div>` : ''}
<div style="margin-top:8px; padding-top:8px; border-top:1px solid var(--card-border);">
<div>Subtotal: <strong>${fmtCad(r.subtotal)}</strong> · GST (5%): <strong>${fmtCad(r.gst)}</strong></div>
<div style="font-size:16px; font-weight:900; color:var(--green-zone);">Estimated Total: ${fmtCad(r.total)} CAD</div>
<div style="font-size:12px; color:var(--brand-teal);">50% Confirmation Deposit: ${fmtCad(r.deposit)} CAD</div>
</div>
</div>
<div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
<button type="button" onclick="window.print()" class="co-subtle-toggle-btn active-chip" style="padding:10px 16px; font-size:12.5px;">🖨 Print / Save Quote PDF</button>
<button type="button" onclick="cateringPublicSubmittedReceipt = null; cateringQuoteDraft = createDefaultCateringDraft('classic'); renderCateringQuoteBuilderInto('${escCid}', true);" class="co-subtle-toggle-btn" style="padding:10px 16px; font-size:12.5px;">Build Another Quote</button>
</div>
</div>
</div>`;
return;
}

const guestPills = [20, 30, 50, 60, 80, 100].map(g =>
`<button type="button" class="cat-pill-btn ${Number(d.guests) === g ? 'active' : ''}" onclick="updateCateringDraftField('guests', ${g}, '${escCid}', ${isPublic}, true)">${g}</button>`
).join('');

const tpgPills = [
{ v: 0, lbl: 'None' },
{ v: 2, lbl: '2 / guest' },
{ v: 2.5, lbl: '2.5 / guest' },
{ v: 3, lbl: '3 / guest' },
{ v: 4, lbl: '4 / guest' }
].map(o => `<button type="button" class="cat-pill-btn ${Number(d.tacosPerGuest) === o.v ? 'active' : ''}" onclick="updateCateringDraftField('tacosPerGuest', ${o.v}, '${escCid}', ${isPublic}, true)">${o.lbl}</button>`).join('');

const proteinRowsHtml = CATERING_PROTEIN_OPTIONS.map(pr => {
const isSel = (d.selectedProteins || []).includes(pr.key);
const qty = Math.max(0, Number((d.proteinSplit && d.proteinSplit[pr.key]) || 0));
const escK = pr.key.replace(/'/g, "\\'");
return `<div class="cat-protein-row" style="border-left:3px solid ${qty > 0 ? 'var(--green-zone)' : 'var(--card-border)'};">
<label style="display:flex; align-items:center; gap:8px; cursor:pointer; flex:1; min-width:0;">
<input type="checkbox" ${isSel ? 'checked' : ''} onchange="toggleCateringProteinSelection('${escK}', '${escCid}', ${isPublic})" style="width:16px; height:16px; accent-color:var(--green-zone);">
<span style="font-size:13px; font-weight:700; color:var(--text-main);">${escapeCashOutHtml(pr.label)}</span>
</label>
<div style="display:flex; align-items:center; gap:6px;">
<button type="button" class="co-roll-chip" onclick="stepCateringProteinCount('${escK}', -5, '${escCid}', ${isPublic})">-5</button>
<button type="button" class="co-roll-chip" onclick="stepCateringProteinCount('${escK}', -1, '${escCid}', ${isPublic})">-</button>
<strong style="min-width:34px; text-align:center; font-size:13.5px; color:${qty > 0 ? 'var(--green-zone)' : 'var(--text-muted)'}; font-variant-numeric:tabular-nums;">${qty}</strong>
<button type="button" class="co-roll-chip" onclick="stepCateringProteinCount('${escK}', 1, '${escCid}', ${isPublic})">+</button>
<button type="button" class="co-roll-chip" onclick="stepCateringProteinCount('${escK}', 5, '${escCid}', ${isPublic})">+5</button>
</div>
</div>`;
}).join('');

const headerHtml = isPublic
? `<div style="text-align:center; padding:12px 6px 16px 6px; border-bottom:1px solid var(--card-border); margin-bottom:14px;">
<div class="logo-text" style="font-size:28px;">SOMBREROS</div>
<div class="logo-sub" style="margin-bottom:6px;">Mexican Products &amp; Taqueria · 1151 Homer St, Vancouver</div>
<h1 style="font-size:20px; font-weight:900; color:var(--text-main); margin-top:6px;">Interactive Catering Quote Builder</h1>
<p style="font-size:12.5px; color:var(--text-muted); margin-top:4px;">Pick your guest count &amp; dishes for an instant estimate — submit directly to our catering team.</p>
</div>`
: `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
<div>
<div style="font-size:15px; font-weight:900; color:var(--brand-teal);">${d.id ? ('Editing Quote ' + escapeCashOutHtml(d.id)) : 'New Catering Quote Builder'}</div>
<div style="font-size:11px; color:var(--text-muted);">Same live pricing matrix your customers see online.</div>
</div>
<button type="button" onclick="cateringQuoteDraft = null; renderCateringStaffWorkspace();" class="co-subtle-toggle-btn">← Back to Catering Events</button>
</div>`;

el.innerHTML = `<div class="${isPublic ? 'catering-public-shell' : ''}">
${headerHtml}

<div class="cat-card">
<div class="cat-section-hdr"><span>Quick-Start Catering Packages (Optional)</span></div>
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(195px, 1fr)); gap:8px;">
<button type="button" onclick="applyCateringPreset('classic', '${escCid}', ${isPublic})" class="qs-btn" style="padding:10px 12px;">
<span class="qs-title" style="font-size:13px;">🌮 Classic Street Taco Bar</span>
<span class="qs-desc">3 street tacos/guest + fresh cilantro, onions, limes &amp; house salsas</span>
</button>
<button type="button" onclick="applyCateringPreset('quesabirria', '${escCid}', ${isPublic})" class="qs-btn" style="padding:10px 12px;">
<span class="qs-title" style="font-size:13px;">🔥 Taco &amp; Mini Quesabirria</span>
<span class="qs-desc">3 tacos + 1 mini quesabirria w/ consomé + horchata + chafing kit</span>
</button>
<button type="button" onclick="applyCateringPreset('feast', '${escCid}', ${isPublic})" class="qs-btn" style="padding:10px 12px;">
<span class="qs-title" style="font-size:13px;">🫔 Tacos, Tamales &amp; Sides</span>
<span class="qs-desc">2.5 tacos/guest + 2 doz tamales + Mexican rice &amp; refried beans</span>
</button>
</div>
</div>

<div class="cat-card" style="border-left:4px solid var(--brand-teal);">
<div class="cat-section-hdr"><span>1. Event Details &amp; Guest Count</span></div>
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
<label style="font-size:12px; font-weight:800; color:var(--text-main);">Number of Guests:</label>
<input type="number" min="10" max="500" value="${d.guests}" onchange="updateCateringDraftField('guests', this.value, '${escCid}', ${isPublic}, true)" class="co-denom-input" style="width:82px; font-size:16px; color:var(--green-zone); padding:6px;">
<div style="display:flex; gap:5px; flex-wrap:wrap;">${guestPills}</div>
</div>
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(175px, 1fr)); gap:9px; margin-bottom:9px;">
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Your Name *</label>
<input type="text" value="${escapeCashOutHtml(d.customerName)}" placeholder="Full Name / Company" oninput="updateCateringDraftField('customerName', this.value, '${escCid}', ${isPublic}, false)" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13px;">
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Email (for Quote Copy) *</label>
<input type="email" value="${escapeCashOutHtml(d.customerEmail)}" placeholder="you@email.com" oninput="updateCateringDraftField('customerEmail', this.value, '${escCid}', ${isPublic}, false)" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13px;">
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Phone Number</label>
<input type="tel" value="${escapeCashOutHtml(d.customerPhone)}" placeholder="(604) 555-0123" oninput="updateCateringDraftField('customerPhone', this.value, '${escCid}', ${isPublic}, false)" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13px;">
</div>
</div>
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:9px;">
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Event Date *</label>
<input type="date" value="${escapeCashOutHtml(d.eventDate)}" onchange="updateCateringDraftField('eventDate', this.value, '${escCid}', ${isPublic}, false)" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13px;">
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Pickup / Delivery Time</label>
<input type="time" value="${escapeCashOutHtml(d.eventTime)}" onchange="updateCateringDraftField('eventTime', this.value, '${escCid}', ${isPublic}, false)" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13px;">
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Pickup or Delivery</label>
<select onchange="updateCateringDraftField('serviceType', this.value, '${escCid}', ${isPublic}, true)" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13px;">
<option value="delivery" ${d.serviceType === 'delivery' ? 'selected' : ''}>Delivery — Vancouver Core (${fmtCad(p.deliveryFee)})</option>
<option value="pickup" ${d.serviceType === 'pickup' ? 'selected' : ''}>Pickup at 1151 Homer St ($0.00)</option>
</select>
</div>
</div>
${d.serviceType === 'delivery' ? `<div style="margin-top:9px;">
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Delivery Address</label>
<input type="text" value="${escapeCashOutHtml(d.deliveryAddress)}" placeholder="Venue / street address in Vancouver..." oninput="updateCateringDraftField('deliveryAddress', this.value, '${escCid}', ${isPublic}, false)" class="notes-box" style="min-height:36px; margin-bottom:0; padding:7px 10px; font-size:13px;">
</div>` : ''}
</div>

<div class="cat-card" style="border-left:4px solid var(--brand-red);">
<div class="cat-section-hdr">
<span>2. Street Taco Station (${fmtCad(p.tacoPrice)} / taco)</span>
<strong style="color:var(--green-zone); font-size:13px;">${t.tacosCount} Tacos · ${fmtCad(t.tacosSub)}</strong>
</div>
<div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
<div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">
<span style="font-size:11.5px; color:var(--text-muted); font-weight:700;">Tacos per guest:</span>
${tpgPills}
</div>
<button type="button" onclick="autoDistributeCateringTacos(cateringQuoteDraft); renderCateringQuoteBuilderInto('${escCid}', ${isPublic});" class="co-subtle-toggle-btn active-chip">⚖ Auto-Split Evenly</button>
</div>
${proteinRowsHtml}
<div style="font-size:11.5px; color:var(--green-zone); background:rgba(16,185,129,0.09); border:1px solid rgba(16,185,129,0.3); border-radius:8px; padding:7px 10px; margin-top:8px; font-weight:700;">
✓ Complimentary with every taco bar: Fresh chopped cilantro, diced white onions, lime wedges &amp; house-made salsas (Verde Clásica &amp; Roja Picosa).
</div>
<div style="margin-top:12px; padding-top:12px; border-top:1px solid var(--card-border); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
<label style="display:flex; align-items:center; gap:9px; cursor:pointer;">
<input type="checkbox" ${d.includeQuesabirria ? 'checked' : ''} onchange="updateCateringDraftField('includeQuesabirria', this.checked, '${escCid}', ${isPublic}, true)" style="width:17px; height:17px; accent-color:var(--green-zone);">
<div>
<div style="font-size:13px; font-weight:800; color:var(--text-main);">Add Mini Quesabirrias (4" w/ Oaxaca Cheese &amp; Warm Consomé)</div>
<div style="font-size:11px; color:var(--text-muted);">${fmtCad(p.quesabirriaPrice)} each · Default 1 per guest</div>
</div>
</label>
${d.includeQuesabirria ? `<div style="display:flex; align-items:center; gap:7px;">
<input type="number" min="0" value="${d.quesabirriaQty}" onchange="updateCateringDraftField('quesabirriaQty', Math.max(0, parseInt(this.value,10)||0), '${escCid}', ${isPublic}, true)" class="co-denom-input" style="width:70px; padding:5px; font-size:13.5px;">
<strong style="color:var(--green-zone); font-size:13px;">${fmtCad(t.qbSub)}</strong>
</div>` : ''}
</div>
</div>

<div class="cat-card" style="border-left:4px solid var(--amber-zone);">
<div class="cat-section-hdr"><span>3. Tamales, Sides, Drinks &amp; Desserts</span></div>
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding-bottom:10px; margin-bottom:10px; border-bottom:1px solid var(--separator-color);">
<div>
<div style="font-size:13px; font-weight:800; color:var(--text-main);">Steamed Tamales (${fmtCad(p.tamaleDozenPrice)} / dozen)</div>
<div style="font-size:11px; color:var(--text-muted);">Split between Red Beef (Roja) &amp; Green Chicken (Verde)</div>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
<select onchange="updateCateringDraftField('tamalesDozens', this.value, '${escCid}', ${isPublic}, true)" class="notes-box" style="width:auto; min-height:34px; margin-bottom:0; padding:5px 9px; font-size:12.5px;">
${[0,1,2,3,4,5,6,8,10].map(n => `<option value="${n}" ${Number(d.tamalesDozens) === n ? 'selected' : ''}>${n === 0 ? 'None' : (n + ' Dozen (' + (n*12) + ' pcs)')}</option>`).join('')}
</select>
${d.tamalesDozens > 0 ? `<span style="font-size:11.5px; color:var(--text-secondary);">Roja: <input type="number" min="0" max="${d.tamalesDozens*12}" value="${d.tamalesRoja}" onchange="const rv=Math.min(${d.tamalesDozens*12}, Math.max(0, parseInt(this.value,10)||0)); cateringQuoteDraft.tamalesRoja=rv; cateringQuoteDraft.tamalesVerde=${d.tamalesDozens*12}-rv; renderCateringQuoteBuilderInto('${escCid}', ${isPublic});" class="co-denom-input" style="width:46px; display:inline-block; padding:3px; font-size:12px;"> / Verde: <strong>${d.tamalesVerde}</strong></span><strong style="color:var(--green-zone);">${fmtCad(t.tamSub)}</strong>` : ''}
</div>
</div>

<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:8px; margin-bottom:10px;">
<label class="cat-protein-row" style="cursor:pointer; margin-bottom:0;">
<div style="display:flex; align-items:center; gap:8px;">
<input type="checkbox" ${d.includeRice ? 'checked' : ''} onchange="updateCateringDraftField('includeRice', this.checked, '${escCid}', ${isPublic}, true)" style="width:16px; height:16px; accent-color:var(--green-zone);">
<div><div style="font-size:12.5px; font-weight:700;">Mexican Rice</div><div style="font-size:10.5px; color:var(--text-muted);">${fmtCad(p.ricePerGuest)} / guest</div></div>
</div>
<strong style="font-size:12px; color:${d.includeRice ? 'var(--green-zone)' : 'var(--text-muted)'};">${fmtCad(t.riceSub)}</strong>
</label>
<label class="cat-protein-row" style="cursor:pointer; margin-bottom:0;">
<div style="display:flex; align-items:center; gap:8px;">
<input type="checkbox" ${d.includeBeans ? 'checked' : ''} onchange="updateCateringDraftField('includeBeans', this.checked, '${escCid}', ${isPublic}, true)" style="width:16px; height:16px; accent-color:var(--green-zone);">
<div><div style="font-size:12.5px; font-weight:700;">Refried Beans</div><div style="font-size:10.5px; color:var(--text-muted);">${fmtCad(p.beansPerGuest)} / guest</div></div>
</div>
<strong style="font-size:12px; color:${d.includeBeans ? 'var(--green-zone)' : 'var(--text-muted)'};">${fmtCad(t.beansSub)}</strong>
</label>
<label class="cat-protein-row" style="cursor:pointer; margin-bottom:0;">
<div style="display:flex; align-items:center; gap:8px;">
<input type="checkbox" ${d.includeHorchata ? 'checked' : ''} onchange="updateCateringDraftField('includeHorchata', this.checked, '${escCid}', ${isPublic}, true)" style="width:16px; height:16px; accent-color:var(--green-zone);">
<div><div style="font-size:12.5px; font-weight:700;">Fresh House Horchata (14oz)</div><div style="font-size:10.5px; color:var(--text-muted);">${fmtCad(p.horchataPerGuest)} / guest (bulk)</div></div>
</div>
<strong style="font-size:12px; color:${d.includeHorchata ? 'var(--green-zone)' : 'var(--text-muted)'};">${fmtCad(t.horchataSub)}</strong>
</label>
<label class="cat-protein-row" style="cursor:pointer; margin-bottom:0;">
<div style="display:flex; align-items:center; gap:8px;">
<input type="checkbox" ${d.includeTresLeches ? 'checked' : ''} onchange="updateCateringDraftField('includeTresLeches', this.checked, '${escCid}', ${isPublic}, true)" style="width:16px; height:16px; accent-color:var(--green-zone);">
<div><div style="font-size:12.5px; font-weight:700;">Individual Tres Leches Cake</div><div style="font-size:10.5px; color:var(--text-muted);">${fmtCad(p.tresLechesPerGuest)} / guest</div></div>
</div>
<strong style="font-size:12px; color:${d.includeTresLeches ? 'var(--green-zone)' : 'var(--text-muted)'};">${fmtCad(t.cakeSub)}</strong>
</label>
</div>

<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
<span style="font-size:12.5px; font-weight:700; color:var(--text-main);">Extra 500ml House Salsa Jars (${fmtCad(p.salsaJarPrice)} / jar):</span>
<div style="display:flex; align-items:center; gap:7px;">
<input type="number" min="0" max="50" value="${d.extraSalsaJars}" onchange="updateCateringDraftField('extraSalsaJars', Math.max(0, parseInt(this.value,10)||0), '${escCid}', ${isPublic}, true)" class="co-denom-input" style="width:64px; padding:4px; font-size:13px;">
<strong style="font-size:12.5px; color:${t.salsaSub > 0 ? 'var(--green-zone)' : 'var(--text-muted)'};">${fmtCad(t.salsaSub)}</strong>
</div>
</div>
</div>

<div class="cat-card">
<div class="cat-section-hdr"><span>4. Packaging, Warming Kits &amp; On-Site Service</span></div>
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:8px; margin-bottom:10px;">
<label class="cat-protein-row" style="cursor:pointer; margin-bottom:0;">
<div style="display:flex; align-items:center; gap:8px;">
<input type="checkbox" ${d.includeAluminumTrays ? 'checked' : ''} onchange="updateCateringDraftField('includeAluminumTrays', this.checked, '${escCid}', ${isPublic}, true)" style="width:16px; height:16px; accent-color:var(--green-zone);">
<div><div style="font-size:12.5px; font-weight:700;">Disposable Aluminum Trays &amp; Lids</div><div style="font-size:10.5px; color:var(--text-muted);">Ready-to-serve catering pans</div></div>
</div>
<strong style="font-size:12px;">${fmtCad(p.aluminumTraysFee)}</strong>
</label>
<label class="cat-protein-row" style="cursor:pointer; margin-bottom:0;">
<div style="display:flex; align-items:center; gap:8px;">
<input type="checkbox" ${d.includeChafingKit ? 'checked' : ''} onchange="updateCateringDraftField('includeChafingKit', this.checked, '${escCid}', ${isPublic}, true)" style="width:16px; height:16px; accent-color:var(--green-zone);">
<div><div style="font-size:12.5px; font-weight:700;">Chafing Wire Racks &amp; Sterno Fuel</div><div style="font-size:10.5px; color:var(--text-muted);">Keeps meats, tortillas &amp; consomé hot</div></div>
</div>
<strong style="font-size:12px;">${fmtCad(p.chafingKitFee)}</strong>
</label>
</div>
<div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
<span style="font-size:12.5px; font-weight:700;">On-Site Serving Staff (3-Hr Window):</span>
<div style="display:flex; gap:5px; flex-wrap:wrap;">
<button type="button" class="cat-pill-btn ${Number(d.staffCount) === 0 ? 'active' : ''}" onclick="updateCateringDraftField('staffCount', 0, '${escCid}', ${isPublic}, true)">Drop-Off / Self-Serve ($0)</button>
<button type="button" class="cat-pill-btn ${Number(d.staffCount) === 1 ? 'active' : ''}" onclick="updateCateringDraftField('staffCount', 1, '${escCid}', ${isPublic}, true)">1 Chef/Attendant (${fmtCad(p.staff1Fee)})</button>
<button type="button" class="cat-pill-btn ${Number(d.staffCount) === 2 ? 'active' : ''}" onclick="updateCateringDraftField('staffCount', 2, '${escCid}', ${isPublic}, true)">2 Staff (${fmtCad(p.staff2Fee)})</button>
</div>
</div>
<textarea placeholder="Dietary notes, salsa preferences (mild vs spicy), setup instructions, or questions..." oninput="updateCateringDraftField('notes', this.value, '${escCid}', ${isPublic}, false)" class="notes-box" style="min-height:60px; margin-bottom:0; padding:8px 10px; font-size:12.5px;">${escapeCashOutHtml(d.notes)}</textarea>
</div>

<div class="cat-sticky-quote-bar">
<div id="cat-live-totals-readout" style="margin-bottom:10px;"></div>
<div style="display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap;">
${!isPublic ? `<button type="button" onclick="cateringQuoteDraft = null; renderCateringStaffWorkspace();" class="btn btn-secondary" style="flex:none; padding:10px 14px; font-size:12px;">Cancel</button>` : ''}
<button type="button" id="cat-submit-quote-btn" onclick="submitCateringQuoteForm('${escCid}', ${isPublic})" class="btn btn-green" style="flex:none; padding:11px 22px; font-size:13px;">
${isPublic ? 'Send Quote Request to Sombreros ✓' : 'Save Catering Quote ✓'}
</button>
</div>
</div>
</div>`;
updateCateringQuoteTotalsBarUI();
}

function submitCateringQuoteForm(containerId, isPublic) {
const d = cateringQuoteDraft;
if (!d) return;
if (!String(d.customerName || '').trim()) {
if (isPublic) alert('Please enter your name so we know who to address your quote to.');
else showInfo('Please enter the customer name.');
return;
}
if (!String(d.eventDate || '').trim()) {
if (isPublic) alert('Please select your event date.');
else showInfo('Please select the event date.');
return;
}
const totals = computeCateringQuoteTotals(d);
const payload = Object.assign({}, d, {
id: d.id || ('CAT-' + getLocalDateKey().replace(/-/g, '') + '-' + Math.floor(1000 + Math.random() * 9000)),
totalTacos: totals.tacosCount,
subtotal: totals.subtotal,
gst: totals.gst,
total: totals.total,
deposit: totals.deposit,
perGuest: totals.perGuest,
updatedAt: Date.now()
});

const btn = document.getElementById('cat-submit-quote-btn');
if (btn) { btn.disabled = true; btn.innerText = 'Sending…'; }

const onDone = (res) => {
if (btn) { btn.disabled = false; btn.innerText = isPublic ? 'Send Quote Request to Sombreros ✓' : 'Save Catering Quote ✓'; }
const finalQuote = (res && res.quote) ? res.quote : payload;
if (isPublic) {
if (res && res.ok === false) {
alert('Could not submit quote right now: ' + (res.error || 'Please try again or call Sombreros.'));
return;
}
cateringPublicSubmittedReceipt = finalQuote;
renderCateringQuoteBuilderInto(containerId, true);
window.scrollTo({ top: 0, behavior: 'smooth' });
} else {
const exIdx = cateringEvents.findIndex(x => x.id === finalQuote.id);
if (exIdx !== -1) cateringEvents[exIdx] = finalQuote;
else cateringEvents.unshift(finalQuote);
cateringEvents.sort((a, b) => String(a.eventDate || '').localeCompare(String(b.eventDate || '')));
cateringQuoteDraft = null;
saveSombrerosState(true);
renderCateringStaffWorkspace();
showTopToast({ title: '✓ Catering Quote Saved', message: `${finalQuote.customerName} (${finalQuote.guests} guests · ${fmtCad(finalQuote.total)}) saved to Catering Hub & Sheet.`, variant: 'ordered', durationMs: 3400 });
}
};

if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run
.withSuccessHandler(onDone)
.withFailureHandler(err => onDone({ ok: false, error: String(err) }))
.submitPublicCateringQuote(payload);
return;
} catch (e) {}
}
const postUrl = String(window.SOMBREROS_WEBAPP_URL || cloudWebAppUrl || '').trim();
if (postUrl) {
fetch(postUrl, {
method: 'POST',
body: JSON.stringify({ action: 'submitCateringQuote', quote: payload })
}).then(r => r.json()).then(onDone).catch(() => onDone({ ok: true, quote: payload }));
} else {
onDone({ ok: true, quote: payload });
}
}

// ---- STAFF / LEADERSHIP CATERING HUB ----
function renderHomeUpcomingCateringStrip() {
const strip = document.getElementById('home-upcoming-catering-strip');
if (!strip) return;
if (!isKitchenOrManagementRole(currentLoggedInUser)) { strip.style.display = 'none'; return; }
const todayK = getLocalDateKey();
const upcoming = (cateringEvents || []).filter(e => e && e.status !== 'cancelled' && e.status !== 'completed' && (!e.eventDate || e.eventDate >= todayK))
.sort((a, b) => String(a.eventDate || '9999').localeCompare(String(b.eventDate || '9999')));
if (upcoming.length === 0) { strip.style.display = 'none'; strip.innerHTML = ''; return; }
const nextEv = upcoming[0];
const newQuotesCnt = upcoming.filter(e => e.status === 'new_quote').length;
strip.style.display = 'block';
strip.innerHTML = `<div class="history-card" onclick="switchView('catering')" style="margin-bottom:0; padding:10px 14px; border-left:4px solid #A855F7; cursor:pointer; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
<div>
<div style="font-size:11px; font-weight:900; color:#C084FC; text-transform:uppercase;">🍽 Upcoming Catering (${upcoming.length}${newQuotesCnt > 0 ? ' · ' + newQuotesCnt + ' New Quote' + (newQuotesCnt > 1 ? 's' : '') : ''})</div>
<div style="font-size:13px; font-weight:800; color:var(--text-main); margin-top:2px;">Next: ${escapeCashOutHtml(nextEv.eventDate || 'TBD')} · ${escapeCashOutHtml(nextEv.customerName)} (${nextEv.guests} guests · ${fmtCad(nextEv.total)})</div>
</div>
<span class="foh-quiet-btn" style="border-color:#C084FC; color:#C084FC;">Open Catering Hub ➔</span>
</div>`;
}

function setCateringStaffFilter(f) {
cateringStaffFilter = f || 'upcoming';
renderCateringStaffWorkspace();
}

function updateCateringEventStatus(evId, newStatus) {
const ev = (cateringEvents || []).find(x => x.id === evId);
if (!ev) return;
ev.status = newStatus;
ev.updatedAt = Date.now();
saveSombrerosState(true);
if (isRunningInsideGoogleAppsScript()) {
try { google.script.run.submitPublicCateringQuote(ev); } catch (e) {}
} else if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify({ action: 'submitCateringQuote', quote: ev })
}).catch(() => {});
}
renderCateringStaffWorkspace();
renderHomeUpcomingCateringStrip();
}

function openCateringEditorForEvent(evId) {
if (evId) {
const ev = (cateringEvents || []).find(x => x.id === evId);
cateringQuoteDraft = ev ? JSON.parse(JSON.stringify(ev)) : createDefaultCateringDraft('classic');
} else {
cateringQuoteDraft = createDefaultCateringDraft('classic');
cateringQuoteDraft.source = 'In-Store (' + (currentLoggedInUser || 'Admin') + ')';
}
renderCateringQuoteBuilderInto('catering-staff-workspace', false);
}

function openCateringPricingModal() {
const p = getEffectiveCateringPricing();
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
const fieldRow = (id, lbl, val) => `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 0; border-bottom:1px solid var(--separator-color);">
<label for="cat-p-${id}" style="font-size:12.5px; font-weight:700; color:var(--text-main);">${lbl}</label>
<input type="number" step="0.01" min="0" id="cat-p-${id}" value="${Number(val || 0).toFixed(2)}" class="settings-input" style="width:84px;">
</div>`;
editorEl.innerHTML = `
${fieldRow('tacoPrice', 'Street Taco ($ / each)', p.tacoPrice)}
${fieldRow('quesabirriaPrice', 'Mini Quesabirria 4" ($ / each)', p.quesabirriaPrice)}
${fieldRow('tamaleDozenPrice', 'Tamales ($ / dozen)', p.tamaleDozenPrice)}
${fieldRow('ricePerGuest', 'Mexican Rice ($ / guest)', p.ricePerGuest)}
${fieldRow('beansPerGuest', 'Refried Beans ($ / guest)', p.beansPerGuest)}
${fieldRow('salsaJarPrice', 'Extra 500ml Salsa Jar ($ / jar)', p.salsaJarPrice)}
${fieldRow('horchataPerGuest', 'Fresh Horchata 14oz ($ / guest)', p.horchataPerGuest)}
${fieldRow('tresLechesPerGuest', 'Tres Leches Cake ($ / guest)', p.tresLechesPerGuest)}
${fieldRow('aluminumTraysFee', 'Disposable Aluminum Trays ($ flat)', p.aluminumTraysFee)}
${fieldRow('chafingKitFee', 'Chafing Racks & Sterno Kit ($ flat)', p.chafingKitFee)}
${fieldRow('deliveryFee', 'Delivery — Vancouver Core ($ flat)', p.deliveryFee)}
${fieldRow('staff1Fee', '1 On-Site Staff / Chef 3h ($ flat)', p.staff1Fee)}
${fieldRow('staff2Fee', '2 On-Site Staff 3h ($ flat)', p.staff2Fee)}
<label style="display:flex; align-items:center; gap:8px; margin-top:10px; font-size:12px; cursor:pointer;">
<input type="checkbox" id="cat-p-custemail" ${p.sendCustomerCopyEmail !== false ? 'checked' : ''} style="width:16px; height:16px;">
<span>Automatically email a quote summary copy to the customer on submit</span>
</label>`;
}
showModal({
title: 'Catering Pricing Matrix Settings',
text: 'Updates apply immediately to both in-store quotes and your public website quote builder (?mode=catering).',
type: 'custom-editor',
wide: true,
confirmLabel: 'Save Prices ✓',
onConfirm: () => {
['tacoPrice','quesabirriaPrice','tamaleDozenPrice','ricePerGuest','beansPerGuest','salsaJarPrice','horchataPerGuest','tresLechesPerGuest','aluminumTraysFee','chafingKitFee','deliveryFee','staff1Fee','staff2Fee'].forEach(k => {
const inp = document.getElementById('cat-p-' + k);
if (inp && inp.value !== '') cateringPricingConfig[k] = Math.max(0, Math.round(Number(inp.value) * 100) / 100);
});
cateringPricingConfig.sendCustomerCopyEmail = Boolean(document.getElementById('cat-p-custemail')?.checked);
saveSombrerosState(true);
showTopToast({ title: '✓ Catering Prices Updated', message: 'Public & internal quote builders now use your updated rates.', variant: 'ordered', durationMs: 2800 });
}
});
}

function copyCateringPublicLink(asWixIframe) {
const url = getPublicCateringPortalUrl();
if (!url) {
showInfo('Deploy your Web App URL first (or paste it in App Settings -> Cloud Sync) to generate your live public link.');
return;
}
const textToCopy = asWixIframe
? ('<' + 'iframe src="' + url + '" width="100%" height="1150" style="border:0; border-radius:14px;" title="Sombreros Catering Quote Builder"></' + 'iframe>')
: url;
if (navigator.clipboard && navigator.clipboard.writeText) {
navigator.clipboard.writeText(textToCopy).then(() => {
showTopToast({
title: asWixIframe ? '✓ Wix Embed Code Copied' : '✓ Client Quote Link Copied',
message: asWixIframe ? 'Paste into Wix -> Add Elements -> Embed HTML.' : 'Share directly with clients or link to a "Get Catering Quote" button on Wix!',
variant: 'ordered',
durationMs: 3600
});
}).catch(() => showInfo(textToCopy));
} else {
showInfo(textToCopy);
}
}

function copyCateringKitchenPrepWhatsApp(evId) {
const ev = (cateringEvents || []).find(x => x.id === evId);
if (!ev) return;
const prep = buildCateringPrepBreakdown(ev);
const lines = [
`*SOMBREROS CATERING PREP — ${ev.eventDate || 'TBD'} ${ev.eventTime || ''}*`,
`Client: ${ev.customerName} (${ev.guests} guests · ${ev.serviceType === 'delivery' ? 'Delivery' : 'Pickup'})`,
'',
`*Taco Stews / Fillings (60g–70g/taco — ${prep.totalTacos} total):*`,
...prep.lines.map(l => `• ${l.name} (${l.qty}): ${prep.fmtW(l.minG)} – ${prep.fmtW(l.maxG)}`),
`Total cooked stew weight: *${prep.fmtW(prep.minTotalG)} – ${prep.fmtW(prep.maxTotalG)}*`,
`• Corn Tortillas (+10% buffer): *${prep.tortillasNeeded} pcs*`,
ev.tamalesDozens > 0 ? `• Tamales (${ev.tamalesDozens * 12}): ${ev.tamalesRoja} Roja, ${ev.tamalesVerde} Verde` : '',
ev.includeRice ? `• Mexican Rice: ${ev.guests} guests` : '',
ev.includeBeans ? `• Refried Beans: ${ev.guests} guests` : '',
ev.extraSalsaJars > 0 ? `• Extra 500ml Salsa Jars: ${ev.extraSalsaJars}` : '',
ev.includeHorchata ? `• Fresh Horchata: ${ev.guests} × 14oz (~${Math.ceil(ev.guests * 0.42)} L)` : '',
ev.includeTresLeches ? `• Tres Leches Cake: ${ev.guests} portions` : '',
ev.notes ? `\nNotes: ${ev.notes}` : ''
].filter(Boolean).join('\n');
if (navigator.clipboard && navigator.clipboard.writeText) {
navigator.clipboard.writeText(lines).then(() => {
showTopToast({ title: '✓ Kitchen Prep Copied', message: 'Paste straight into WhatsApp for Oscar & kitchen team!', variant: 'ordered', durationMs: 2800 });
}).catch(() => showInfo(lines));
} else {
showInfo(lines);
}
}

function copyCateringClientQuoteText(evId) {
const ev = (cateringEvents || []).find(x => x.id === evId);
if (!ev) return;
const pSplit = Object.keys(ev.proteinSplit || {}).filter(k => Number(ev.proteinSplit[k] || 0) > 0).map(k => `${k} (${ev.proteinSplit[k]})`).join(', ');
const lines = [
`Hola ${ev.customerName},`,
`Here is your catering quote from Sombreros Mexican Products & Taqueria (Ref ${ev.id}):`,
'',
`Event: ${ev.eventDate || 'TBD'} ${ev.eventTime || ''} · ${ev.guests} Guests`,
`Service: ${ev.serviceType === 'delivery' ? ('Delivery' + (ev.deliveryAddress ? ' to ' + ev.deliveryAddress : '')) : 'Pickup at 1151 Homer St'}`,
ev.totalTacos > 0 ? `• Street Tacos (${ev.totalTacos}): ${pSplit} + complimentary cilantro, onions, limes & house salsas` : '',
(ev.includeQuesabirria && ev.quesabirriaQty > 0) ? `• Mini Quesabirrias 4" w/ Oaxaca Cheese & Consomé: ${ev.quesabirriaQty}` : '',
ev.tamalesDozens > 0 ? `• Steamed Tamales: ${ev.tamalesDozens} dozen (Roja ${ev.tamalesRoja}, Verde ${ev.tamalesVerde})` : '',
(ev.includeRice || ev.includeBeans) ? `• Sides (${ev.guests} guests): ${[ev.includeRice ? 'Mexican Rice' : '', ev.includeBeans ? 'Refried Beans' : ''].filter(Boolean).join(' & ')}` : '',
ev.includeHorchata ? `• Fresh House Horchata (14oz): ${ev.guests} guests` : '',
ev.includeTresLeches ? `• Tres Leches Cake: ${ev.guests} individual portions` : '',
ev.includeAluminumTrays ? `• Disposable Aluminum Trays & Lids included` : '',
ev.includeChafingKit ? `• Disposable Chafing Racks & Sterno Fuel included` : '',
Number(ev.staffCount || 0) > 0 ? `• On-Site Serving Staff: ${ev.staffCount} staff (3-hr window)` : '',
'',
`Subtotal: ${fmtCad(ev.subtotal)} CAD`,
`GST (5%): ${fmtCad(ev.gst)} CAD`,
`Total: ${fmtCad(ev.total)} CAD (${fmtCad(ev.perGuest)}/guest)`,
`50% Deposit to Confirm: ${fmtCad(ev.deposit)} CAD`,
'',
`Let us know if you'd like to adjust anything or confirm your booking!`
].filter(Boolean).join('\n');
if (navigator.clipboard && navigator.clipboard.writeText) {
navigator.clipboard.writeText(lines).then(() => {
showTopToast({ title: '✓ Client Quote Copied', message: 'Ready to paste into Email, WhatsApp, or Instagram DM.', variant: 'ordered', durationMs: 2800 });
}).catch(() => showInfo(lines));
} else {
showInfo(lines);
}
}

function generateSupplierOrderFromCatering(evId) {
const ev = (cateringEvents || []).find(x => x.id === evId);
if (!ev) return;
const prep = buildCateringPrepBreakdown(ev);
activeOrderMeats = {};
activeAutoVeggies = {};
activeManualVeggies = {};

// Raw meat calculation (~35% braising yield loss => cooked max kg * 1.45, rounded up to nearest kg)
const rawMeatTotals = {};
prep.lines.forEach(l => {
const def = CATERING_PROTEIN_OPTIONS.find(o => o.key === l.name || (l.name.includes('Birria') && o.key === 'Birria'));
if (!def) return;
if (def.key === 'Rajas') {
const lbs = Math.max(5, Math.ceil((l.maxG / 454) * 1.35 / 5) * 5);
activeAutoVeggies['Poblano Pepper - 5lbs [Freshpoint]'] = { qty: Math.max(1, Math.round(lbs / 5)), unit: '5 lb' };
} else {
const rawKg = Math.max(1, Math.ceil((l.maxG / 1000) * 1.45));
rawMeatTotals[def.hubMeat] = (rawMeatTotals[def.hubMeat] || 0) + rawKg;
}
});
Object.keys(rawMeatTotals).forEach(mName => {
activeOrderMeats[mName] = { qty: rawMeatTotals[mName], unit: 'kg' };
});

// Add catering garnish produce & tortillas scaled to guest count
const g = Math.max(10, Number(ev.guests || 30));
activeManualVeggies['Cilantro - Bunch [Freshpoint]'] = { qty: Math.max(2, Math.ceil(g / 15)), unit: 'Bunches' };
activeManualVeggies['Limes'] = { qty: Math.max(1, Math.ceil(g / 20)), unit: 'kg' };
activeManualVeggies['White Onion - 50lbs [Freshpoint]'] = { qty: 1, unit: 'Sacks (50lb)' };
if (prep.tortillasNeeded > 0) {
activeManualVeggies['Tortilla Taquera (Min 7) [Store Restock]'] = { qty: Math.max(1, Math.ceil(prep.tortillasNeeded / 50)), unit: 'Packs' };
}
const notesEl = document.getElementById('kitchen-order-notes');
if (notesEl) notesEl.value = `CATERING EVENT ORDER (${ev.id}): ${ev.customerName} · ${ev.eventDate} · ${ev.guests} guests (${prep.totalTacos} tacos).`;

renderMeatList();
renderAutoVeggieList();
renderVeggieList();
switchView('order');
showTopToast({
title: '✓ Catering Ingredients Loaded',
message: `Pre-filled raw meats & produce for ${ev.customerName} (${ev.guests} guests). Adjust quantities & review to send supplier drafts.`,
variant: 'ordered',
durationMs: 4200
});
}

function renderCateringStaffWorkspace() {
const box = document.getElementById('catering-staff-workspace');
if (!box) return;
if (cateringQuoteDraft) {
renderCateringQuoteBuilderInto('catering-staff-workspace', false);
return;
}
const todayK = getLocalDateKey();
const allEvs = (cateringEvents || []).slice().sort((a, b) => String(a.eventDate || '9999').localeCompare(String(b.eventDate || '9999')));
const filtered = allEvs.filter(e => {
if (cateringStaffFilter === 'upcoming') return e.status !== 'cancelled' && e.status !== 'completed' && (!e.eventDate || e.eventDate >= todayK);
if (cateringStaffFilter === 'new') return e.status === 'new_quote';
if (cateringStaffFilter === 'confirmed') return e.status === 'confirmed' || e.status === 'in_prep';
return true;
});

const upcomingCount = allEvs.filter(e => e.status !== 'cancelled' && e.status !== 'completed' && (!e.eventDate || e.eventDate >= todayK)).length;
const newCount = allEvs.filter(e => e.status === 'new_quote').length;
const confirmedTotal = allEvs.filter(e => e.status === 'confirmed' || e.status === 'in_prep').reduce((s, e) => s + Number(e.total || 0), 0);
const publicUrl = getPublicCateringPortalUrl();

const filterBtns = [
{ k: 'upcoming', lbl: `Upcoming (${upcomingCount})` },
{ k: 'new', lbl: `New Quotes (${newCount})` },
{ k: 'confirmed', lbl: 'Confirmed / In Prep' },
{ k: 'all', lbl: `All (${allEvs.length})` }
].map(t => `<button type="button" class="co-subtle-toggle-btn ${cateringStaffFilter === t.k ? 'active-chip' : ''}" onclick="setCateringStaffFilter('${t.k}')">${t.lbl}</button>`).join('');

const cardsHtml = filtered.length === 0
? `<div class="history-card" style="text-align:center; padding:24px; color:var(--text-muted); font-size:13px;">No catering events in this filter yet. Tap <strong>＋ New Quote</strong> above or share your <strong>Client Quote Link</strong> on your Wix website!</div>`
: filtered.map(ev => {
const stObj = CATERING_STATUS_LIST.find(s => s.key === ev.status) || CATERING_STATUS_LIST[0];
const prep = buildCateringPrepBreakdown(ev);
let daysBadge = '';
if (ev.eventDate) {
const p = ev.eventDate.split('-').map(Number);
const evDt = new Date(p[0], p[1] - 1, p[2]);
const tParts = todayK.split('-').map(Number);
const nowDt = new Date(tParts[0], tParts[1] - 1, tParts[2]);
const diffD = Math.round((evDt - nowDt) / (24 * 60 * 60 * 1000));
if (diffD === 0) daysBadge = `<span class="co-var-pill co-var-red">TODAY</span>`;
else if (diffD > 0 && diffD <= 7) daysBadge = `<span class="co-var-pill co-var-amber">In ${diffD}d</span>`;
else if (diffD > 7) daysBadge = `<span class="co-var-pill co-var-muted">In ${diffD}d</span>`;
}
const escId = String(ev.id || '').replace(/'/g, "\\'");
const statusOpts = CATERING_STATUS_LIST.map(s => `<option value="${s.key}" ${ev.status === s.key ? 'selected' : ''}>${s.label}</option>`).join('');
const prepListHtml = prep.lines.map(l => `<div style="display:flex; justify-content:space-between; padding:3px 0; border-bottom:1px solid var(--separator-color); font-size:12px;"><span>${escapeCashOutHtml(l.name)} (${l.qty})</span><strong style="color:var(--brand-teal);">${prep.fmtW(l.minG)} – ${prep.fmtW(l.maxG)}</strong></div>`).join('');

return `<div class="history-card" style="padding:14px 16px; margin-bottom:12px; border-left:4px solid ${stObj.color};">
<div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px; padding-bottom:9px; margin-bottom:9px; border-bottom:1px solid var(--card-border);">
<div>
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
<strong style="font-size:15px; color:var(--text-main);">${escapeCashOutHtml(ev.eventDate || 'Date TBD')}</strong>
${ev.eventTime ? `<span style="font-size:12px; color:var(--text-muted); font-weight:700;">· ${escapeCashOutHtml(ev.eventTime)}</span>` : ''}
${daysBadge}
<span style="font-size:10.5px; color:var(--text-muted);">${escapeCashOutHtml(ev.id)}</span>
</div>
<div style="font-size:13.5px; font-weight:800; color:var(--brand-teal); margin-top:3px;">
${escapeCashOutHtml(ev.customerName)} · ${ev.guests} Guests · ${ev.serviceType === 'delivery' ? '🚚 Delivery' : '🏪 Pickup'}
</div>
<div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
${[ev.customerPhone, ev.customerEmail, ev.deliveryAddress].filter(Boolean).map(escapeCashOutHtml).join(' · ')}
</div>
</div>
<div style="display:flex; flex-direction:column; align-items:flex-end; gap:5px;">
<select onchange="updateCateringEventStatus('${escId}', this.value)" style="background:var(--bg-dark); color:${stObj.color}; border:1.5px solid ${stObj.color}; border-radius:999px; padding:4px 10px; font-size:11px; font-weight:800; cursor:pointer;">
${statusOpts}
</select>
<div style="text-align:right; font-variant-numeric:tabular-nums;">
<strong style="font-size:16px; color:var(--green-zone);">${fmtCad(ev.total)}</strong>
<div style="font-size:10.5px; color:var(--text-muted);">50% Dep: ${fmtCad(ev.deposit)}</div>
</div>
</div>
</div>

<div style="display:flex; flex-wrap:wrap; gap:6px 12px; font-size:12px; color:var(--text-secondary); margin-bottom:9px;">
${ev.totalTacos > 0 ? `<span>🌮 <strong>${ev.totalTacos}</strong> Tacos</span>` : ''}
${ev.includeQuesabirria && ev.quesabirriaQty > 0 ? `<span>🔥 <strong>${ev.quesabirriaQty}</strong> Mini Quesabirrias</span>` : ''}
${ev.tamalesDozens > 0 ? `<span>🫔 <strong>${ev.tamalesDozens} doz</strong> Tamales (${ev.tamalesRoja}R/${ev.tamalesVerde}V)</span>` : ''}
${ev.includeRice ? `<span>🍚 Rice (${ev.guests})</span>` : ''}
${ev.includeBeans ? `<span>🫘 Beans (${ev.guests})</span>` : ''}
${ev.includeHorchata ? `<span>🥤 Horchata (${ev.guests})</span>` : ''}
${ev.includeTresLeches ? `<span>🍰 Tres Leches (${ev.guests})</span>` : ''}
${ev.includeChafingKit ? `<span>🔥 Chafing Kit</span>` : ''}
${Number(ev.staffCount || 0) > 0 ? `<span>👨‍🍳 ${ev.staffCount} Staff</span>` : ''}
</div>
${ev.notes ? `<div style="font-size:11.5px; color:var(--amber-zone); background:rgba(245,158,11,0.08); border-radius:8px; padding:6px 9px; margin-bottom:9px;"><strong>Note:</strong> ${escapeCashOutHtml(ev.notes)}</div>` : ''}

<div id="cat-prep-drawer-${ev.id}" style="display:none; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px; padding:10px 12px; margin-bottom:9px;">
<div style="font-size:10.5px; font-weight:900; color:var(--brand-teal); text-transform:uppercase; margin-bottom:6px;">Kitchen Stew Prep Weights (60g – 70g per Taco)</div>
${prepListHtml || '<div style="font-size:11.5px; color:var(--text-muted);">No taco fillings in this order.</div>'}
<div style="font-size:11.5px; color:var(--text-main); font-weight:800; margin-top:6px;">Total Cooked Stew: ${prep.fmtW(prep.minTotalG)} – ${prep.fmtW(prep.maxTotalG)} · Tortillas (+10%): ${prep.tortillasNeeded} pcs</div>
</div>

<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
<button type="button" onclick="const d=document.getElementById('cat-prep-drawer-${ev.id}'); if(d) d.style.display=d.style.display==='none'?'block':'none';" class="co-subtle-toggle-btn">⚖ Stew Weights ▾</button>
<button type="button" onclick="copyCateringKitchenPrepWhatsApp('${escId}')" class="co-subtle-toggle-btn">📋 Copy Kitchen Prep</button>
<button type="button" onclick="generateSupplierOrderFromCatering('${escId}')" class="co-subtle-toggle-btn active-chip">🛒 Order Ingredients in Hub ➔</button>
<button type="button" onclick="copyCateringClientQuoteText('${escId}')" class="co-subtle-toggle-btn" style="border-color:#38BDF8; color:#38BDF8;">💬 Copy Client Quote</button>
<button type="button" onclick="openCateringEditorForEvent('${escId}')" class="co-subtle-toggle-btn">✎ Edit</button>
</div>
</div>`;
}).join('');

box.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
<div>
<h2 style="font-size:20px; font-weight:900; color:var(--brand-red);">CATERING &amp; CLIENT QUOTES</h2>
<p style="font-size:12px; color:var(--text-muted);">Track catering dates, auto-calculate kitchen stew weights (60–70g/taco), and receive instant client quotes straight from your website.</p>
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="openCateringEditorForEvent(null)" class="btn btn-green" style="flex:none; padding:9px 15px; font-size:12px; border-radius:10px;">＋ New Quote</button>
<button type="button" onclick="openCateringPricingModal()" class="co-subtle-toggle-btn" style="padding:8px 12px;">⚙ Edit Prices</button>
</div>
</div>

<div class="cat-card" style="border-left:4px solid #38BDF8; background:linear-gradient(135deg, rgba(56,189,248,0.10), rgba(32,227,178,0.05));">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
<div style="flex:1; min-width:220px;">
<div style="font-size:12px; font-weight:900; color:#38BDF8; text-transform:uppercase;">🌐 Live Client Catering Quote Link (For Your Wix Website &amp; DMs)</div>
<div style="font-size:11.5px; color:var(--text-secondary); margin-top:3px; line-height:1.4;">
Customers build their own quote using your live matrix — <strong>no staff PIN needed</strong>. Submissions appear right here and ping leadership immediately!
</div>
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="copyCateringPublicLink(false)" class="co-subtle-toggle-btn active-chip" style="padding:7px 11px;">🔗 Copy Client Link</button>
<button type="button" onclick="copyCateringPublicLink(true)" class="co-subtle-toggle-btn" style="padding:7px 11px; border-color:#38BDF8; color:#38BDF8;">&lt;/&gt; Copy Wix Embed</button>
${publicUrl ? `<a href="${escapeCashOutHtml(publicUrl)}" target="_blank" rel="noopener" class="co-subtle-toggle-btn" style="padding:7px 11px; text-decoration:none;">Preview ↗</a>` : ''}
</div>
</div>
</div>

<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(145px, 1fr)); gap:9px; margin-bottom:12px;">
<div class="history-card" style="margin-bottom:0; padding:10px 12px; border-left:3.5px solid #38BDF8;">
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">New Client Quotes</div>
<div style="font-size:20px; font-weight:900; color:#38BDF8;">${newCount}</div>
</div>
<div class="history-card" style="margin-bottom:0; padding:10px 12px; border-left:3.5px solid var(--amber-zone);">
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Upcoming Events</div>
<div style="font-size:20px; font-weight:900; color:var(--amber-zone);">${upcomingCount}</div>
</div>
<div class="history-card" style="margin-bottom:0; padding:10px 12px; border-left:3.5px solid var(--green-zone);">
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Confirmed Pipeline</div>
<div style="font-size:20px; font-weight:900; color:var(--green-zone);">${fmtCad(confirmedTotal)}</div>
</div>
</div>

<div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:12px;">${filterBtns}</div>
${cardsHtml}
`;
}


// =========================================================================
// C) ASK GEMINI LEADERSHIP ASSISTANT (Instant Answers + Live Gemini Q&A)
// =========================================================================
let _geminiLastQuestion = '';
let _geminiLastAnswer = '';
let _geminiLastSourceTag = '';
let _geminiIsLoading = false;

function getWeekStartDateKey(dateObj) {
const d = new Date(dateObj || Date.now());
const day = d.getDay(); // 0 = Sun, 1 = Mon
const diff = (day === 0 ? -6 : 1 - day);
d.setDate(d.getDate() + diff);
return getLocalDateKey(d);
}

function answerQuickOperationalChipLocally(chipKey) {
const todayK = getLocalDateKey();
const weekStartK = getWeekStartDateKey();

if (chipKey === 'cashouts_week') {
const list = (cashOutEntries || []).filter(e => e && e.dateKey && e.dateKey >= weekStartK && e.dateKey <= todayK)
.sort((a, b) => String(a.dateKey).localeCompare(String(b.dateKey)));
if (list.length === 0) {
return {
q: 'What was the total of cash-outs this week?',
a: `No cash-out envelopes logged yet for this week (Mon ${weekStartK} – ${todayK}).`,
tag: '⚡ Instant Live Data'
};
}
const envSum = list.reduce((s, e) => s + Number(e.envelopeCash || 0), 0);
const cardSum = list.reduce((s, e) => s + Number(e.cardBatchTotal || 0), 0);
const paidOutSum = list.reduce((s, e) => s + Number(e.paidOutsTotal || 0), 0);
const lines = list.map(e => `• ${e.dateKey} (${e.cashier || 'Staff'}): Envelope $${Number(e.envelopeCash || 0).toFixed(2)} | Cards $${Number(e.cardBatchTotal || 0).toFixed(2)} [${e.status || 'Pending'}]`);
return {
q: 'What was the total of cash-outs this week?',
a: `This week (${weekStartK} to ${todayK} · ${list.length} day${list.length === 1 ? '' : 's'}):\n• Total Cash Envelopes: $${envSum.toFixed(2)} CAD\n• Total Card Batches: $${cardSum.toFixed(2)} CAD\n${paidOutSum > 0 ? `• Till Supply Paid-Outs: $${paidOutSum.toFixed(2)} CAD\n` : ''}\nDaily Breakdown:\n${lines.join('\n')}`,
tag: '⚡ Instant Live Data'
};
}

if (chipKey === 'unbanked_safe') {
const unbanked = (cashOutEntries || []).filter(e => e && !e.bankDeposited && e.status !== 'Void')
.sort((a, b) => String(a.dateKey).localeCompare(String(b.dateKey)));
const totalSafe = unbanked.reduce((s, e) => s + Number((e.adminEnvelopeRecount !== '' && e.adminEnvelopeRecount != null) ? e.adminEnvelopeRecount : (e.envelopeCash || 0)), 0);
if (unbanked.length === 0) {
return {
q: 'How much unbanked cash is in the safe right now?',
a: 'All logged cash-out envelopes have been marked as deposited ($0.00 unbanked in safe).',
tag: '⚡ Instant Live Data'
};
}
const lines = unbanked.slice(-10).map(e => {
const amt = Number((e.adminEnvelopeRecount !== '' && e.adminEnvelopeRecount != null) ? e.adminEnvelopeRecount : (e.envelopeCash || 0));
return `• ${e.dateKey}: $${amt.toFixed(2)} (${e.status || 'Pending'})`;
});
return {
q: 'How much unbanked cash is in the safe right now?',
a: `Unbanked Safe Total: $${totalSafe.toFixed(2)} CAD across ${unbanked.length} envelope${unbanked.length === 1 ? '' : 's'}:\n${lines.join('\n')}`,
tag: '⚡ Instant Live Data'
};
}

if (chipKey === 'low_prep') {
const lowItems = proteins.filter(p => countState[p.id] !== null && countState[p.id] !== undefined && Number(countState[p.id]) <= Number(p.thresholdAmber));
if (lowItems.length === 0) {
return {
q: 'Which kitchen items are low right now?',
a: `All counted proteins, beans, rice, and tamales are currently above their Par targets! (Last count: ${lastLevelTimestamp})`,
tag: '⚡ Instant Live Data'
};
}
const lines = lowItems.map(p => {
const v = Number(countState[p.id]);
const u = p.unitLabel || 'L';
const flag = v <= p.thresholdRed ? '🔴 RED' : '🟡 AMBER';
return `• ${p.name}: ${v} ${u} (Par ${p.thresholdAmber} ${u}) — ${flag}`;
});
return {
q: 'Which kitchen items are low right now?',
a: `${lowItems.length} item${lowItems.length === 1 ? '' : 's'} at or below Par (${lastLevelTimestamp}):\n${lines.join('\n')}`,
tag: '⚡ Instant Live Data'
};
}

if (chipKey === 'upcoming_catering') {
const upcoming = (cateringEvents || []).filter(e => e && e.status !== 'cancelled' && e.status !== 'completed' && (!e.eventDate || e.eventDate >= todayK))
.sort((a, b) => String(a.eventDate || '9999').localeCompare(String(b.eventDate || '9999')));
if (upcoming.length === 0) {
return {
q: 'What catering events or quotes are coming up?',
a: 'No upcoming catering events or open quotes right now.',
tag: '⚡ Instant Live Data'
};
}
const pipeTotal = upcoming.reduce((s, e) => s + Number(e.total || 0), 0);
const lines = upcoming.slice(0, 8).map(e => `• ${e.eventDate || 'TBD'} ${e.eventTime || ''} — ${e.customerName} (${e.guests} guests · $${Number(e.total || 0).toFixed(2)} · ${e.status})`);
return {
q: 'What catering events or quotes are coming up?',
a: `${upcoming.length} upcoming event${upcoming.length === 1 ? '' : 's'} / quote${upcoming.length === 1 ? '' : 's'} (Est. Total: $${pipeTotal.toFixed(2)} CAD):\n${lines.join('\n')}`,
tag: '⚡ Instant Live Data'
};
}
return null;
}

function runAskGeminiQuickChip(chipKey) {
const res = answerQuickOperationalChipLocally(chipKey);
if (!res) return;
_geminiLastQuestion = res.q;
_geminiLastAnswer = res.a;
_geminiLastSourceTag = res.tag;
renderAdminAskGeminiHomeCard();
}

function submitAskGeminiQuestion() {
const inp = document.getElementById('ask-gemini-input');
const q = inp ? String(inp.value || '').trim() : '';
if (!q) {
showInfo('Type a question first (e.g., "What was the amount of cash-outs this week?").');
return;
}
_geminiLastQuestion = q;
_geminiIsLoading = true;
_geminiLastAnswer = '';
_geminiLastSourceTag = '';
renderAdminAskGeminiHomeCard();

const localSnap = {
countState: countState || {},
businessBaseline: businessBaseline || {}
};

const onDone = (res) => {
_geminiIsLoading = false;
if (res && res.ok && res.answer) {
_geminiLastAnswer = res.answer;
_geminiLastSourceTag = '✦ Gemini AI (' + (res.model || 'Flash') + ')';
} else {
const errTxt = (res && res.error) ? res.error : 'Could not reach Gemini AI.';
_geminiLastAnswer = '⚠ ' + errTxt;
_geminiLastSourceTag = 'Setup / Notice';
}
renderAdminAskGeminiHomeCard();
};

if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run
.withSuccessHandler(onDone)
.withFailureHandler(err => onDone({ ok: false, error: String(err) }))
.askSombrerosGemini(q, currentLoggedInUser || 'Leadership', localSnap);
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, {
method: 'POST',
body: JSON.stringify({
action: 'askGemini',
question: q,
askedBy: currentLoggedInUser || 'Leadership',
localSnapshot: localSnap
})
}).then(r => r.json()).then(onDone).catch(err => onDone({ ok: false, error: 'Network error: ' + String(err) }));
} else {
onDone({ ok: false, error: 'Open via your deployed Google Apps Script Web App URL to ask custom Gemini questions.' });
}
}

function renderAdminAskGeminiHomeCard() {
const box = document.getElementById('admin-ask-gemini-home-box');
if (!box) return;
if (!isAdminUser(currentLoggedInUser)) {
box.style.display = 'none';
box.innerHTML = '';
return;
}
box.style.display = 'block';

const answerHtml = _geminiIsLoading
? `<div class="ask-gemini-answer-box" style="color:#818CF8; font-weight:700;">✦ Asking Gemini across your cash-outs, inventory &amp; catering…</div>`
: (_geminiLastAnswer
? `<div class="ask-gemini-answer-box">
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px; padding-bottom:5px; border-bottom:1px solid var(--separator-color);">
<span style="font-size:11px; font-weight:800; color:#818CF8;">${escapeCashOutHtml(_geminiLastQuestion)}</span>
<div style="display:flex; align-items:center; gap:6px;">
<span style="font-size:10px; font-weight:800; color:var(--brand-teal);">${escapeCashOutHtml(_geminiLastSourceTag)}</span>
<button type="button" onclick="_geminiLastAnswer=''; _geminiLastQuestion=''; renderAdminAskGeminiHomeCard();" style="background:none; border:none; color:var(--text-muted); font-size:12px; font-weight:800; cursor:pointer;">✕</button>
</div>
</div>
<div>${escapeCashOutHtml(_geminiLastAnswer)}</div>
</div>`
: '');

box.innerHTML = `<div class="ask-gemini-card">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
<div style="font-size:12px; font-weight:900; color:#818CF8; letter-spacing:0.04em; text-transform:uppercase;">
✦ Ask Sombreros AI — Quick Store Answers
</div>
<span style="font-size:10.5px; color:var(--text-muted);">Cash-outs, safe balance, prep levels &amp; catering</span>
</div>
<div style="display:flex; gap:7px; align-items:center; margin-bottom:8px;">
<input type="text" id="ask-gemini-input" value="${escapeCashOutHtml(_geminiLastQuestion)}" placeholder="Ask anything… e.g. What was the total cash-outs this week?" onkeydown="if (event.key === 'Enter') { event.preventDefault(); submitAskGeminiQuestion(); }" class="notes-box" style="flex:1; min-height:38px; margin-bottom:0; padding:7px 11px; font-size:13px;">
<button type="button" onclick="submitAskGeminiQuestion()" style="background:#6366F1; color:#FFFFFF; border:none; border-radius:10px; padding:9px 15px; font-size:12.5px; font-weight:800; cursor:pointer; white-space:nowrap;">
Ask ➔
</button>
</div>
<div style="display:flex; gap:5px; flex-wrap:wrap;">
<button type="button" class="ask-gemini-chip" onclick="runAskGeminiQuickChip('cashouts_week')">💵 Cash-Outs This Week</button>
<button type="button" class="ask-gemini-chip" onclick="runAskGeminiQuickChip('unbanked_safe')">🏦 Safe Balance</button>
<button type="button" class="ask-gemini-chip" onclick="runAskGeminiQuickChip('low_prep')">🍲 Low Prep Now</button>
<button type="button" class="ask-gemini-chip" onclick="runAskGeminiQuickChip('upcoming_catering')">🍽 Upcoming Catering</button>
</div>
${answerHtml}
</div>`;
}


// =========================================================================
// D) BUSINESS BASELINE & OVERHEAD TAB SECTION (Staff Pay, Rent/Mortgage,
//    Strata, Bills, One-Off Costs, Checklist Recommendations & Targets -> Feeds Ask Gemini)
// =========================================================================
let businessBaseline = {
updatedAt: 0,
tipPolicyNote: 'Customer tips are tracked separately from store sales & base wages.',
staffRates: [],
fixedCosts: [],
oneOffExpenses: [],
dismissedRecommendations: [],
targets: {
targetMonthlyRevenue: 0,
targetLaborPct: 30,
targetFoodCostPct: 30
}
};
let _bbActiveSubTab = 'overview';

const BBO_RECOMMENDED_ITEMS = [
{
id: 'rec_bbo_rent',
tab: 'overhead',
category: 'property',
frequency: 'monthly',
name: 'Store Rent / Commercial Lease (1151 Homer St)',
hint: 'Base monthly lease payment for the store & kitchen'
},
{
id: 'rec_bbo_mortgage',
tab: 'overhead',
category: 'property',
frequency: 'monthly',
name: 'Commercial Mortgage Payment',
hint: 'If property is owned rather than leased'
},
{
id: 'rec_bbo_strata',
tab: 'overhead',
category: 'property',
frequency: 'monthly',
name: 'Strata / Building Maintenance Fee',
hint: 'Monthly strata or common-area building fees'
},
{
id: 'rec_bbo_prop_tax',
tab: 'overhead',
category: 'property',
frequency: 'monthly',
name: 'Property Tax / Triple-Net (NNN) / CAM',
hint: 'Property taxes or CAM charges billed separately'
},
{
id: 'rec_bbo_payroll_burden',
tab: 'staff',
category: 'staff',
frequency: 'monthly',
name: 'Employer CPP, EI & WorkSafeBC (WCB) Burden',
hint: 'Set Tax/WCB % on staff rows or log payroll tax remittance'
},
{
id: 'rec_bbo_hydro',
tab: 'overhead',
category: 'bills',
frequency: 'monthly',
name: 'BC Hydro (Electricity)',
hint: 'Walk-in coolers, freezers, prep equipment & lighting'
},
{
id: 'rec_bbo_fortis',
tab: 'overhead',
category: 'bills',
frequency: 'monthly',
name: 'FortisBC (Natural Gas)',
hint: 'Commercial cooking ranges, ovens & hot water'
},
{
id: 'rec_bbo_water_waste',
tab: 'overhead',
category: 'bills',
frequency: 'monthly',
name: 'Water, Sewer & Waste / Grease Trap Pickup',
hint: 'Municipal water/sewer & commercial waste/recycling'
},
{
id: 'rec_bbo_pos_tech',
tab: 'overhead',
category: 'bills',
frequency: 'monthly',
name: 'Auphan POS & Clover / Card Terminal Fees',
hint: 'Monthly POS software & terminal plans'
},
{
id: 'rec_bbo_internet_phone',
tab: 'overhead',
category: 'bills',
frequency: 'monthly',
name: 'Store Internet & Business Phone Line',
hint: 'POS connection, Wi-Fi & kitchen/counter phone'
},
{
id: 'rec_bbo_insurance',
tab: 'overhead',
category: 'bills',
frequency: 'monthly',
name: 'Commercial General Liability & Property Insurance',
hint: 'Store & kitchen insurance policy (monthly or ÷12 if yearly)'
},
{
id: 'rec_bbo_accounting',
tab: 'overhead',
category: 'bills',
frequency: 'monthly',
name: 'Bookkeeping / CPA & Permits / Licenses',
hint: 'Monthly bookkeeping, city business license & health permit'
},
{
id: 'rec_bbo_security',
tab: 'overhead',
category: 'bills',
frequency: 'monthly',
name: 'Alarm / Security Monitoring & Pest Control',
hint: 'Routine pest control & security monitoring'
},
{
id: 'rec_bbo_oneoff_repair',
tab: 'oneoff',
category: 'one_off',
frequency: 'one_off',
name: 'Equipment Repair / Emergency Store Purchase',
hint: 'Fridge/stove repair, replacement smallwares or unexpected one-off bill'
}
];

function ensureBaselineSeededFromRoster() {
if (!businessBaseline || typeof businessBaseline !== 'object') {
businessBaseline = { updatedAt: 0, tipPolicyNote: '', staffRates: [], fixedCosts: [], oneOffExpenses: [], dismissedRecommendations: [], targets: { targetMonthlyRevenue: 0, targetLaborPct: 30, targetFoodCostPct: 30 } };
}
if (!Array.isArray(businessBaseline.staffRates)) businessBaseline.staffRates = [];
if (!Array.isArray(businessBaseline.fixedCosts)) businessBaseline.fixedCosts = [];
if (!Array.isArray(businessBaseline.oneOffExpenses)) businessBaseline.oneOffExpenses = [];
if (!Array.isArray(businessBaseline.dismissedRecommendations)) businessBaseline.dismissedRecommendations = [];
if (!businessBaseline.targets) businessBaseline.targets = { targetMonthlyRevenue: 0, targetLaborPct: 30, targetFoodCostPct: 30 };

// Seed roster staff once if staffRates is empty
if (businessBaseline.staffRates.length === 0 && Array.isArray(employees)) {
employees.filter(n => n && n !== 'Open Shift').forEach(name => {
const role = typeof getUserRoleType === 'function' ? getUserRoleType(name) : 'cashier';
businessBaseline.staffRates.push({
id: 'sr_' + name.toLowerCase().replace(/[^a-z0-9]/g, '_'),
name: name,
role: role,
payType: 'hourly',
rate: 18.25,
hoursPerWeek: role === 'admin' ? 0 : 24,
burdenPct: 0
});
});
}
}

function isRecommendationAlreadyCovered(rec) {
if (!rec) return true;
const dismissed = Array.isArray(businessBaseline.dismissedRecommendations) ? businessBaseline.dismissedRecommendations : [];
if (dismissed.includes(rec.id)) return true;
const keyWords = rec.name.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !['store', 'commercial', 'monthly', 'payment', 'line', 'fee'].includes(w));
if (keyWords.length === 0) return false;
const allExisting = [
...(businessBaseline.fixedCosts || []),
...(businessBaseline.oneOffExpenses || [])
];
return allExisting.some(item => {
const hay = String((item && item.name) || '').toLowerCase();
const amt = Number((item && item.amount) || 0);
return amt > 0 && keyWords.some(kw => hay.includes(kw));
});
}

function getActiveBboRecommendations(tabFilter) {
ensureBaselineSeededFromRoster();
return BBO_RECOMMENDED_ITEMS.filter(rec => {
if (tabFilter && rec.tab !== tabFilter) return false;
return !isRecommendationAlreadyCovered(rec);
});
}

function acceptBboRecommendation(recId) {
ensureBaselineSeededFromRoster();
const rec = BBO_RECOMMENDED_ITEMS.find(r => r.id === recId);
if (!rec) return;
if (rec.tab === 'staff') {
_bbActiveSubTab = 'payroll';
addBaselineStaffRow();
return;
}
if (rec.tab === 'oneoff') {
businessBaseline.oneOffExpenses.push({
id: 'oo_' + Date.now() + '_' + Math.floor(Math.random() * 99),
dateKey: getLocalDateKey(),
name: rec.name,
category: 'one_off',
amount: 0,
notes: ''
});
_bbActiveSubTab = 'oneoff';
renderBusinessBaselineTabSection();
return;
}
businessBaseline.fixedCosts.push({
id: 'fc_' + Date.now() + '_' + Math.floor(Math.random() * 99),
name: rec.name,
category: rec.category || 'bills',
amount: 0,
frequency: rec.frequency || 'monthly',
notes: ''
});
_bbActiveSubTab = 'overhead';
renderBusinessBaselineTabSection();
}

function dismissBboRecommendation(recId, recLabel) {
ensureBaselineSeededFromRoster();
const safeName = recLabel || 'this recommendation';
const doDismiss = () => {
if (!businessBaseline.dismissedRecommendations.includes(recId)) {
businessBaseline.dismissedRecommendations.push(recId);
}
saveSombrerosState(false);
renderBusinessBaselineTabSection();
};
if (typeof showModal === 'function') {
showModal({
title: 'Are you sure?',
text: 'Remove "' + safeName + '" from recommendations? You can always add items manually or reset dismissed recommendations.',
type: 'info',
showCancel: true,
confirmLabel: 'Yes, Remove ✕',
onConfirm: doDismiss
});
} else if (window.confirm('Are you sure you want to remove "' + safeName + '" from recommendations?')) {
doDismiss();
}
}

function restoreDismissedBboRecommendations() {
ensureBaselineSeededFromRoster();
businessBaseline.dismissedRecommendations = [];
saveSombrerosState(false);
renderBusinessBaselineTabSection();
}

function renderBboRecommendationsChecklistHtml(recs, headingText, showRestoreLink) {
const dismissedCnt = (businessBaseline.dismissedRecommendations || []).length;
if (!recs || recs.length === 0) {
if (showRestoreLink && dismissedCnt > 0) {
return '<div class="bb-row-card" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:10px; border-left:3.5px solid var(--green-zone);">'
+ '<span style="font-size:11.5px; color:var(--text-secondary);">All recommended baseline items are covered or removed.</span>'
+ '<button type="button" onclick="restoreDismissedBboRecommendations()" class="co-subtle-toggle-btn">Restore Removed (' + dismissedCnt + ')</button>'
+ '</div>';
}
return '';
}

const rowsHtml = recs.map(r => {
const escId = String(r.id).replace(/'/g, "\'");
const escName = String(r.name).replace(/'/g, "\'").replace(/"/g, '&quot;');
return '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:7px 9px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; margin-bottom:6px;">'
+ '<div style="min-width:0; flex:1;">'
+ '<div style="font-size:12.5px; font-weight:700; color:var(--text-main);">' + escapeCashOutHtml(r.name) + '</div>'
+ '<div style="font-size:10.5px; color:var(--text-muted);">' + escapeCashOutHtml(r.hint) + '</div>'
+ '</div>'
+ '<div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">'
+ `<button type="button" onclick="acceptBboRecommendation('${escId}')" class="co-subtle-toggle-btn active-chip" style="padding:4px 9px; font-size:11px;">+ Add</button>`
+ `<button type="button" onclick="dismissBboRecommendation('${escId}', '${escName}')" title="Not in scope — remove" style="width:26px; height:26px; border-radius:7px; border:1px solid var(--card-border); background:var(--bg-layer-2); color:var(--text-muted); font-size:12px; font-weight:800; cursor:pointer; line-height:1;">✕</button>`
+ '</div>'
+ '</div>';
}).join('');

return '<div class="bb-row-card" style="margin-top:10px; border-left:3.5px solid var(--brand-teal);">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:7px;">'
+ '<span style="font-size:11px; font-weight:800; color:var(--brand-teal); text-transform:uppercase;">' + escapeCashOutHtml(headingText || 'Recommended Things to Check (Tap + to Add or ✕ to Remove)') + '</span>'
+ (showRestoreLink && dismissedCnt > 0 ? '<button type="button" onclick="restoreDismissedBboRecommendations()" style="background:none; border:none; color:var(--text-muted); font-size:10.5px; font-weight:700; cursor:pointer; text-decoration:underline;">Restore ' + dismissedCnt + ' removed</button>' : '')
+ '</div>'
+ rowsHtml
+ '</div>';
}

function normalizeCostToMonthlyLocal(amount, freq) {
const amt = Math.max(0, Number(amount || 0));
const f = String(freq || 'monthly').toLowerCase();
if (f === 'weekly') return amt * 4.3333;
if (f === 'biweekly' || f === 'bi-weekly') return amt * 2.1667;
if (f === 'quarterly') return amt / 3;
if (f === 'yearly' || f === 'annual') return amt / 12;
if (f === 'one_off' || f === 'one-off') return 0;
return amt;
}

function computeBusinessBaselineTotals() {
ensureBaselineSeededFromRoster();
let monthlyPayroll = 0;
(businessBaseline.staffRates || []).forEach(s => {
const rate = Math.max(0, Number(s.rate || 0));
const mode = String(s.payType || 'hourly');
const hrs = Math.max(0, Number(s.hoursPerWeek || 0));
const burden = Math.max(0, Number(s.burdenPct || 0));
let baseM = 0;
if (mode === 'monthly') baseM = rate;
else if (mode === 'biweekly') baseM = rate * 2.1667;
else baseM = rate * hrs * 4.3333;
monthlyPayroll += baseM * (1 + burden / 100);
});

let monthlyProperty = 0;
let monthlyBills = 0;
(businessBaseline.fixedCosts || []).forEach(c => {
const m = normalizeCostToMonthlyLocal(c.amount, c.frequency);
const cat = String(c.category || 'bills').toLowerCase();
if (cat === 'property' || cat === 'rent_mortgage' || cat === 'strata') monthlyProperty += m;
else monthlyBills += m;
});

const todayK = getLocalDateKey();
const curMonthPrefix = todayK.slice(0, 7);
const thisMonthOneOffs = (businessBaseline.oneOffExpenses || [])
.filter(x => x && String(x.dateKey || '').startsWith(curMonthPrefix))
.reduce((s, x) => s + Math.max(0, Number(x.amount || 0)), 0);

const totalMonthly = monthlyPayroll + monthlyProperty + monthlyBills;
const totalWeekly = totalMonthly / 4.3333;
return {
monthlyPayroll: Math.round(monthlyPayroll * 100) / 100,
monthlyProperty: Math.round(monthlyProperty * 100) / 100,
monthlyBills: Math.round(monthlyBills * 100) / 100,
thisMonthOneOffs: Math.round(thisMonthOneOffs * 100) / 100,
totalMonthly: Math.round(totalMonthly * 100) / 100,
totalWeekly: Math.round(totalWeekly * 100) / 100
};
}

function setBaselineSubTab(tabKey) {
_bbActiveSubTab = tabKey || 'overview';
renderBusinessBaselineTabSection();
}

function addBaselineStaffRow() {
ensureBaselineSeededFromRoster();
businessBaseline.staffRates.push({
id: 'sr_' + Date.now(),
name: 'New Staff',
role: 'cashier',
payType: 'hourly',
rate: 18.25,
hoursPerWeek: 20,
burdenPct: 0
});
renderBusinessBaselineTabSection();
}

function removeBaselineStaffRow(idx) {
businessBaseline.staffRates.splice(idx, 1);
renderBusinessBaselineTabSection();
}

function addBaselineFixedCostRow(defaultCat) {
ensureBaselineSeededFromRoster();
const cat = defaultCat || 'property';
businessBaseline.fixedCosts.push({
id: 'fc_' + Date.now() + '_' + Math.floor(Math.random() * 99),
name: cat === 'property' ? 'Rent / Mortgage / Strata' : 'Utility / Bill',
category: cat,
amount: 0,
frequency: 'monthly',
notes: ''
});
renderBusinessBaselineTabSection();
}

function removeBaselineFixedCostRow(idx) {
businessBaseline.fixedCosts.splice(idx, 1);
renderBusinessBaselineTabSection();
}

function addBaselineOneOffRow() {
ensureBaselineSeededFromRoster();
businessBaseline.oneOffExpenses.push({
id: 'oo_' + Date.now(),
dateKey: getLocalDateKey(),
name: 'Equipment / Repair / One-Off',
category: 'one_off',
amount: 0,
notes: ''
});
renderBusinessBaselineTabSection();
}

function removeBaselineOneOffRow(idx) {
businessBaseline.oneOffExpenses.splice(idx, 1);
renderBusinessBaselineTabSection();
}

function saveBusinessBaselineNow() {
ensureBaselineSeededFromRoster();
businessBaseline.updatedAt = Date.now();
saveSombrerosState(true);
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run.saveBusinessBaselineToCloud(businessBaseline);
} catch (e) {}
} else if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify({ action: 'saveBusinessBaseline', baseline: businessBaseline })
}).catch(() => {});
}
renderBusinessBaselineTabSection();
showTopToast({
title: '✓ Business Baseline Saved',
message: 'Payroll, overhead & targets saved to Cloud and ready for Ask AI.',
variant: 'ordered',
durationMs: 3000
});
}

function renderBusinessBaselineTabSection() {
const box = document.getElementById('business-baseline-tab-content');
if (!box) return;
ensureBaselineSeededFromRoster();
const tot = computeBusinessBaselineTotals();
const t = businessBaseline.targets || {};

const subTabs = [
{ k: 'overview', lbl: 'Summary & Targets' },
{ k: 'payroll', lbl: `Staff Pay (${businessBaseline.staffRates.length})` },
{ k: 'overhead', lbl: `Rent, Strata & Bills (${businessBaseline.fixedCosts.length})` },
{ k: 'oneoff', lbl: `One-Offs (${businessBaseline.oneOffExpenses.length})` }
].map(tb => `<button type="button" class="bb-tab-btn ${_bbActiveSubTab === tb.k ? 'active' : ''}" onclick="setBaselineSubTab('${tb.k}')">${tb.lbl}</button>`).join('');

let bodyHtml = '';

if (_bbActiveSubTab === 'overview') {
const allRecs = getActiveBboRecommendations(null);
bodyHtml = `
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:8px; margin-bottom:12px;">
<div class="bb-row-card" style="margin-bottom:0; border-left:3.5px solid #818CF8;">
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Est. Monthly Payroll</div>
<div style="font-size:17px; font-weight:900; color:#818CF8;">${fmtCad(tot.monthlyPayroll)}</div>
</div>
<div class="bb-row-card" style="margin-bottom:0; border-left:3.5px solid var(--amber-zone);">
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Rent / Mortgage / Strata</div>
<div style="font-size:17px; font-weight:900; color:var(--amber-zone);">${fmtCad(tot.monthlyProperty)}</div>
</div>
<div class="bb-row-card" style="margin-bottom:0; border-left:3.5px solid #38BDF8;">
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Recurring Bills</div>
<div style="font-size:17px; font-weight:900; color:#38BDF8;">${fmtCad(tot.monthlyBills)}</div>
</div>
<div class="bb-row-card" style="margin-bottom:0; border-left:3.5px solid var(--green-zone);">
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Total Monthly Baseline</div>
<div style="font-size:17px; font-weight:900; color:var(--green-zone);">${fmtCad(tot.totalMonthly)}</div>
<div style="font-size:10px; color:var(--text-muted);">~${fmtCad(tot.totalWeekly)} / wk</div>
</div>
</div>
<div class="bb-row-card">
<div style="font-size:12px; font-weight:800; color:var(--brand-teal); margin-bottom:8px;">Store Benchmarks &amp; Tip Notes</div>
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-bottom:8px;">
<div>
<label style="display:block; font-size:10px; font-weight:800; color:var(--text-muted); margin-bottom:2px;">Target Monthly Revenue ($)</label>
<input type="number" step="100" min="0" value="${Number(t.targetMonthlyRevenue || 0)}" onchange="businessBaseline.targets.targetMonthlyRevenue = Math.max(0, Number(this.value)||0); renderBusinessBaselineTabSection();" class="co-denom-input" style="font-size:13px; padding:6px;">
</div>
<div>
<label style="display:block; font-size:10px; font-weight:800; color:var(--text-muted); margin-bottom:2px;">Target Labor % of Sales</label>
<input type="number" step="1" min="0" max="100" value="${Number(t.targetLaborPct || 30)}" onchange="businessBaseline.targets.targetLaborPct = Math.max(0, Math.min(100, Number(this.value)||0));" class="co-denom-input" style="font-size:13px; padding:6px;">
</div>
<div>
<label style="display:block; font-size:10px; font-weight:800; color:var(--text-muted); margin-bottom:2px;">Target Food/Supply Cost %</label>
<input type="number" step="1" min="0" max="100" value="${Number(t.targetFoodCostPct || 30)}" onchange="businessBaseline.targets.targetFoodCostPct = Math.max(0, Math.min(100, Number(this.value)||0));" class="co-denom-input" style="font-size:13px; padding:6px;">
</div>
</div>
<label style="display:block; font-size:10px; font-weight:800; color:var(--text-muted); margin-bottom:2px;">Tip Handling Note for AI Context</label>
<input type="text" value="${escapeCashOutHtml(businessBaseline.tipPolicyNote || '')}" onchange="businessBaseline.tipPolicyNote = this.value;" class="notes-box" style="min-height:34px; margin-bottom:0; padding:6px 10px; font-size:12px;">
</div>
${renderBboRecommendationsChecklistHtml(allRecs, 'Recommended Baseline Items to Check (Tap + to Add, ✕ to Remove)', true)}`;
} else if (_bbActiveSubTab === 'payroll') {
const staffRows = (businessBaseline.staffRates || []).map((s, idx) => `
<div class="bb-row-card" style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:space-between;">
<input type="text" value="${escapeCashOutHtml(s.name)}" placeholder="Staff Name" onchange="businessBaseline.staffRates[${idx}].name = this.value;" class="notes-box" style="width:120px; min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12px;">
<select onchange="businessBaseline.staffRates[${idx}].payType = this.value; renderBusinessBaselineTabSection();" class="notes-box" style="width:auto; min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12px;">
<option value="hourly" ${s.payType === 'hourly' ? 'selected' : ''}>Hourly ($/hr)</option>
<option value="biweekly" ${s.payType === 'biweekly' ? 'selected' : ''}>Bi-Weekly ($)</option>
<option value="monthly" ${s.payType === 'monthly' ? 'selected' : ''}>Monthly ($)</option>
</select>
<input type="number" step="0.25" min="0" value="${Number(s.rate || 0)}" placeholder="Rate $" onchange="businessBaseline.staffRates[${idx}].rate = Math.max(0, Number(this.value)||0); renderBusinessBaselineTabSection();" class="co-denom-input" style="width:84px; padding:5px 6px; font-size:12.5px;">
${s.payType !== 'monthly' && s.payType !== 'biweekly' ? `<span style="font-size:11px; color:var(--text-muted);">Hrs/wk:</span><input type="number" step="0.5" min="0" max="80" value="${Number(s.hoursPerWeek || 0)}" onchange="businessBaseline.staffRates[${idx}].hoursPerWeek = Math.max(0, Number(this.value)||0); renderBusinessBaselineTabSection();" class="co-denom-input" style="width:62px; padding:5px 6px; font-size:12.5px;">` : ''}
<span style="font-size:11px; color:var(--text-muted);">Tax/WCB %:</span>
<input type="number" step="1" min="0" max="50" value="${Number(s.burdenPct || 0)}" onchange="businessBaseline.staffRates[${idx}].burdenPct = Math.max(0, Number(this.value)||0); renderBusinessBaselineTabSection();" class="co-denom-input" style="width:54px; padding:5px 6px; font-size:12.5px;">
<button type="button" onclick="removeBaselineStaffRow(${idx})" class="trash-btn" style="width:30px; height:30px; font-size:12px;">✕</button>
</div>`).join('');
const staffRecs = getActiveBboRecommendations('staff');
bodyHtml = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
<span style="font-size:11.5px; color:var(--text-secondary);">Estimated Monthly Payroll: <strong style="color:#818CF8;">${fmtCad(tot.monthlyPayroll)}</strong></span>
<button type="button" onclick="addBaselineStaffRow()" class="co-subtle-toggle-btn active-chip">＋ Add Staff Rate</button>
</div>
${staffRows}
${renderBboRecommendationsChecklistHtml(staffRecs, 'Payroll Checklist Suggestions', false)}`;
} else if (_bbActiveSubTab === 'overhead') {
const costRows = (businessBaseline.fixedCosts || []).map((c, idx) => `
<div class="bb-row-card" style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:space-between;">
<input type="text" value="${escapeCashOutHtml(c.name)}" placeholder="e.g. Store Rent, Mortgage, Strata, Hydro" onchange="businessBaseline.fixedCosts[${idx}].name = this.value;" class="notes-box" style="flex:1.4; min-width:140px; min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12px;">
<select onchange="businessBaseline.fixedCosts[${idx}].category = this.value; renderBusinessBaselineTabSection();" class="notes-box" style="width:auto; min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12px;">
<option value="property" ${c.category === 'property' ? 'selected' : ''}>Rent / Mortgage / Strata</option>
<option value="bills" ${c.category === 'bills' ? 'selected' : ''}>Utilities &amp; Bills</option>
</select>
<input type="number" step="0.01" min="0" value="${Number(c.amount || 0)}" placeholder="Amount $" onchange="businessBaseline.fixedCosts[${idx}].amount = Math.max(0, Number(this.value)||0); renderBusinessBaselineTabSection();" class="co-denom-input" style="width:94px; padding:5px 6px; font-size:12.5px;">
<select onchange="businessBaseline.fixedCosts[${idx}].frequency = this.value; renderBusinessBaselineTabSection();" class="notes-box" style="width:auto; min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12px;">
<option value="monthly" ${c.frequency === 'monthly' ? 'selected' : ''}>Monthly</option>
<option value="biweekly" ${c.frequency === 'biweekly' ? 'selected' : ''}>Bi-Weekly</option>
<option value="weekly" ${c.frequency === 'weekly' ? 'selected' : ''}>Weekly</option>
<option value="yearly" ${c.frequency === 'yearly' ? 'selected' : ''}>Yearly (÷12)</option>
</select>
<button type="button" onclick="removeBaselineFixedCostRow(${idx})" class="trash-btn" style="width:30px; height:30px; font-size:12px;">✕</button>
</div>`).join('');
const ohRecs = getActiveBboRecommendations('overhead');
bodyHtml = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
<span style="font-size:11.5px; color:var(--text-secondary);">Property: <strong style="color:var(--amber-zone);">${fmtCad(tot.monthlyProperty)}/mo</strong> · Bills: <strong style="color:#38BDF8;">${fmtCad(tot.monthlyBills)}/mo</strong></span>
<div style="display:flex; gap:6px;">
<button type="button" onclick="addBaselineFixedCostRow('property')" class="co-subtle-toggle-btn active-chip">＋ Rent / Mortgage / Strata</button>
<button type="button" onclick="addBaselineFixedCostRow('bills')" class="co-subtle-toggle-btn">＋ Bill / Utility</button>
</div>
</div>
${costRows || '<div style="font-size:12px; color:var(--text-muted); padding:8px 0;">No recurring rent, mortgage, strata, or bill items added yet.</div>'}
${renderBboRecommendationsChecklistHtml(ohRecs, 'Overhead & Bills Checklist Suggestions', false)}`;
} else if (_bbActiveSubTab === 'oneoff') {
const ooRows = (businessBaseline.oneOffExpenses || []).map((x, idx) => `
<div class="bb-row-card" style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:space-between;">
<input type="date" value="${escapeCashOutHtml(x.dateKey || getLocalDateKey())}" onchange="businessBaseline.oneOffExpenses[${idx}].dateKey = this.value; renderBusinessBaselineTabSection();" class="notes-box" style="width:auto; min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12px;">
<input type="text" value="${escapeCashOutHtml(x.name)}" placeholder="e.g. Repair, Extra Stock, One-Off Bill" onchange="businessBaseline.oneOffExpenses[${idx}].name = this.value;" class="notes-box" style="flex:1.4; min-width:140px; min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12px;">
<input type="number" step="0.01" min="0" value="${Number(x.amount || 0)}" placeholder="Amount $" onchange="businessBaseline.oneOffExpenses[${idx}].amount = Math.max(0, Number(this.value)||0); renderBusinessBaselineTabSection();" class="co-denom-input" style="width:94px; padding:5px 6px; font-size:12.5px;">
<button type="button" onclick="removeBaselineOneOffRow(${idx})" class="trash-btn" style="width:30px; height:30px; font-size:12px;">✕</button>
</div>`).join('');
const ooRecs = getActiveBboRecommendations('oneoff');
bodyHtml = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
<span style="font-size:11.5px; color:var(--text-secondary);">Logged This Month: <strong style="color:var(--amber-zone);">${fmtCad(tot.thisMonthOneOffs)}</strong></span>
<button type="button" onclick="addBaselineOneOffRow()" class="co-subtle-toggle-btn active-chip">＋ Add One-Off Expense</button>
</div>
${ooRows || '<div style="font-size:12px; color:var(--text-muted); padding:8px 0;">No one-off expenses logged yet.</div>'}
${renderBboRecommendationsChecklistHtml(ooRecs, 'One-Off Expense Suggestions', false)}`;
}

box.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
<div style="display:flex; gap:5px; flex-wrap:wrap;">${subTabs}</div>
<button type="button" onclick="saveBusinessBaselineNow()" class="btn btn-green" style="flex:none; padding:7px 14px; font-size:11.5px; border-radius:9px;">Save Baseline ✓</button>
</div>
${bodyHtml}`;
}

// =========================================================================
// E) AUTO TIME-OF-DAY SHIFT CHECKLIST SYNC (Morning / Midday / Evening)
//    Automatically selects and opens the active shift checklist on the
//    dashboard & Shift Checklists view when the clock enters a new shift!
// =========================================================================
var _lastAutoShiftKey = '';
var _userManuallyPickedChecklistTab = false;

function getActiveCashierShiftKeyByClock(dateObj) {
const d = dateObj || new Date();
const mins = d.getHours() * 60 + d.getMinutes();
// Morning: before 1:30 PM (810m) | Midday & Handover: 1:30 PM–4:29 PM (810–989m) | Evening & Closing: 4:30 PM+ (990m+)
if (mins < 810) return 'caja_morning';
if (mins < 990) return 'caja_midday';
return 'caja_evening';
}

function getActiveKitchenChecklistIdByClock() {
return 'kitchen-daily-coc';
}

function syncActiveShiftChecklistToClock(forceRender) {
try {
const shiftKey = getActiveCashierShiftKeyByClock();
const shiftChanged = (_lastAutoShiftKey !== '' && _lastAutoShiftKey !== shiftKey);
_lastAutoShiftKey = shiftKey;

if (typeof window !== 'undefined') {
window.activeCashierHomeChecklistCat = shiftKey;
window.selectedCashierShiftChecklist = shiftKey;
}

const role = (typeof getUserRoleType === 'function' && currentLoggedInUser)
? getUserRoleType(currentLoggedInUser)
: '';

if (role === 'cashier' && !_userManuallyPickedChecklistTab) {
if (typeof currentTrainingCategory !== 'undefined') {
currentTrainingCategory = shiftKey;
}
document.querySelectorAll('#view-training .training-filter-btn').forEach(btn => {
const oc = btn.getAttribute('onclick') || '';
btn.classList.toggle('active', oc.includes("'" + shiftKey + "'"));
});
}

if (shiftChanged || forceRender) {
if (typeof renderHomeDashboard === 'function' && currentLoggedInUser) {
renderHomeDashboard();
}
if (document.getElementById('view-training')?.classList.contains('active') && typeof renderTrainingGuides === 'function') {
renderTrainingGuides();
}
}
} catch (e) {
console.warn('Shift checklist clock sync:', e);
}
}

(function initAutoShiftChecklistClockSync() {
if (typeof filterTrainingCategory === 'function' && !filterTrainingCategory._shiftWrapped) {
const _origFilterTraining = filterTrainingCategory;
filterTrainingCategory = function(cat, btnEl) {
_userManuallyPickedChecklistTab = true;
return _origFilterTraining.apply(this, arguments);
};
filterTrainingCategory._shiftWrapped = true;
}

if (typeof setLoggedInUser === 'function' && !setLoggedInUser._shiftWrapped) {
const _origSetUser = setLoggedInUser;
setLoggedInUser = function(name) {
_userManuallyPickedChecklistTab = false;
const res = _origSetUser.apply(this, arguments);
syncActiveShiftChecklistToClock(true);
return res;
};
setLoggedInUser._shiftWrapped = true;
}

function activateClockShiftInChecklistDom() {
const shiftKey = getActiveCashierShiftKeyByClock();
if (typeof window !== 'undefined') {
window.activeCashierHomeChecklistCat = shiftKey;
window.selectedCashierShiftChecklist = shiftKey;
}
const card = document.getElementById('cashier-home-checklist-card');
if (card) {
card.querySelectorAll('[data-shift-cat], [data-chk-cat], .shift-chk-panel, .cashier-shift-tab-panel').forEach(el => {
const catAttr = el.getAttribute('data-shift-cat') || el.getAttribute('data-chk-cat') || '';
if (catAttr) {
const match = catAttr === shiftKey;
el.style.display = match ? 'block' : 'none';
el.classList.toggle('active', match);
el.classList.toggle('is-open', match);
}
});
card.querySelectorAll('button[onclick*="caja_"]').forEach(btn => {
const oc = btn.getAttribute('onclick') || '';
const match = oc.includes("'" + shiftKey + "'");
btn.classList.toggle('active', match);
btn.classList.toggle('active-chip', match);
});
}
}

if (typeof renderCashierPersonalDashboard === 'function' && !renderCashierPersonalDashboard._shiftWrapped) {
const _origRenderCashierDash = renderCashierPersonalDashboard;
renderCashierPersonalDashboard = function() {
const shiftKey = getActiveCashierShiftKeyByClock();
if (typeof window !== 'undefined') {
window.activeCashierHomeChecklistCat = shiftKey;
window.selectedCashierShiftChecklist = shiftKey;
}
const out = _origRenderCashierDash.apply(this, arguments);
activateClockShiftInChecklistDom();
return out;
};
renderCashierPersonalDashboard._shiftWrapped = true;
}

if (typeof renderHomeDashboard === 'function' && !renderHomeDashboard._shiftClockHooked) {
const _origHomeAfterShift = renderHomeDashboard;
renderHomeDashboard = function() {
const res = _origHomeAfterShift.apply(this, arguments);
activateClockShiftInChecklistDom();
if (typeof renderChefHomeTimesheetCard === 'function') renderChefHomeTimesheetCard();
return res;
};
renderHomeDashboard._shiftClockHooked = true;
}

syncActiveShiftChecklistToClock(false);
setInterval(function() {
syncActiveShiftChecklistToClock(false);
}, 60000);
})();

// =========================================================================
// F) FOH VEGGIES GARLIC HEADS (TUBE) + UNIFIED ORDER TRACKER & HISTORY (v163)
//    - STAGE 1: NEEDS ORDER (Top, editable qty, Copy/Email/Ordered/Self)
//    - STAGE 2: ORDERED — AWAITING DELIVERY (Clear column headers, locked
//      ordered qty, Partial/Short + ✓ All Delivered receiving controls)
//    - STAGE 3: INSTANT MINIMIZED DRAWERS (Delivered History + Original Staff
//      Requests in the SAME clean aligned-right row layout, stays open!)
// =========================================================================
const SOMBREROS_HIST_CHOICES_KEY = 'sombreros_hist_manual_choices_v1';
const SOMBREROS_HIST_DUP_DISMISS_KEY = 'sombreros_hist_dup_dismiss_v1';
const SOMBREROS_HIST_QTY_OV_KEY = 'sombreros_hist_qty_overrides_v1';
var _histManualItemChoices = {};
var _histDismissedDups = {};
var _histQtyOverrides = {};
var _histSelectedKeys = {};
var _histActiveCategoryFilter = 'all';
var _histManualModalItems = [];
var _histManualModalBodyEdited = false;
var _histOpenDrawerState = {};

try {
const savedCh = safeStorageGet(SOMBREROS_HIST_CHOICES_KEY, '');
if (savedCh) _histManualItemChoices = JSON.parse(savedCh) || {};
const savedDup = safeStorageGet(SOMBREROS_HIST_DUP_DISMISS_KEY, '');
if (savedDup) _histDismissedDups = JSON.parse(savedDup) || {};
const savedQty = safeStorageGet(SOMBREROS_HIST_QTY_OV_KEY, '');
if (savedQty) _histQtyOverrides = JSON.parse(savedQty) || {};
} catch (e) {}

function saveHistManualChoices() {
try {
safeStorageSet(SOMBREROS_HIST_CHOICES_KEY, JSON.stringify(_histManualItemChoices || {}));
safeStorageSet(SOMBREROS_HIST_DUP_DISMISS_KEY, JSON.stringify(_histDismissedDups || {}));
safeStorageSet(SOMBREROS_HIST_QTY_OV_KEY, JSON.stringify(_histQtyOverrides || {}));
} catch (e) {}
}

function togglePersistentHistDrawer(drawerId, bodyId, chevId) {
const bodyEl = document.getElementById(bodyId);
if (!bodyEl) return;
const nextOpen = (bodyEl.style.display === 'none');
bodyEl.style.display = nextOpen ? 'block' : 'none';
_histOpenDrawerState[drawerId] = nextOpen;
if (chevId) {
const ch = document.getElementById(chevId);
if (ch) ch.innerText = nextOpen ? '▲' : '▾';
}
}

function sanitizeDistributorConfigForFreshPoint() {
try {
if (typeof distributorConfig !== 'object' || !distributorConfig) return;
if (distributorConfig.produce) {
const p = distributorConfig.produce;
if (!p.label || /persia/i.test(String(p.label))) {
p.label = 'Produce (FreshPoint)';
}
if (!p.vendorName || /persia/i.test(String(p.vendorName))) {
p.vendorName = 'FreshPoint';
}
}
Object.keys(distributorConfig).forEach(k => {
const d = distributorConfig[k];
if (!d || typeof d !== 'object') return;
if (k !== 'produce' && /persia/i.test(String(d.label || ''))) {
d.label = String(d.label).replace(/\s*\/?\s*persia\s*foods?/gi, '').trim() || k;
}
if (k !== 'produce' && /persia/i.test(String(d.vendorName || ''))) {
d.vendorName = String(d.vendorName).replace(/\s*\/?\s*persia\s*foods?/gi, '').trim() || k;
}
});
} catch (e) {}
}

function ensureFohVeggiesGarlicHeadsInCatalog() {
try {
if (typeof departmentCatalogs !== 'object' || !departmentCatalogs) return;
if (!Array.isArray(departmentCatalogs['foh-veggies'])) {
departmentCatalogs['foh-veggies'] = [];
}
const list = departmentCatalogs['foh-veggies'];
const garlicTubeObj = {
id: 'foh-veg-garlic-tube',
name: 'Garlic Heads (Tube)',
emoji: '🧄',
unit: 'Tubes',
countUnit: 'Tubes',
orderUnit: 'Tubes',
defaultOrderQty: 1,
par: 1,
stock: 1
};
let replaced = false;
for (let i = list.length - 1; i >= 0; i--) {
const it = list[i];
if (!it) continue;
const nm = String(it.name || '').toLowerCase();
const idStr = String(it.id || '').toLowerCase();
if (nm.includes('garlic') || idStr.includes('garlic')) {
if (!replaced) {
list[i] = Object.assign({}, it, garlicTubeObj);
replaced = true;
} else {
list.splice(i, 1);
}
}
}
if (!replaced) {
list.push(garlicTubeObj);
}
if (typeof itemTranslations === 'object' && itemTranslations) {
itemTranslations['Garlic Heads (Tube)'] = 'Cabezas de Ajo (Tubo)';
}
} catch (e) {}
}

function isPersiaSupermarketItem(rawName) {
return /persia\s*food/i.test(String(rawName || ''));
}

function normalizeCombinedOrderKey(rawName) {
const low = String(rawName || '').toLowerCase();
if (low.includes('garlic head') || (low.includes('garlic') && low.includes('tube'))) {
return 'garlic_heads_tube';
}
if (low.includes('peeled garlic')) {
return 'peeled_garlic_bags';
}
let s = String(rawName || '')
.replace(/\s*\[[^\]]+\]/g, '')
.replace(/\s*\([^)]*\)/g, '')
.replace(/\s*-\s*\d+(?:\.\d+)?\s*(?:lb|lbs|kg|kgs|g|oz|ct)?/gi, '')
.replace(/\s*-\s*(?:bunch|bunches|pack|packs|case|cases|bag|bags|box|boxes|kilos|sack|sacks|tube|tubes)\b/gi, '')
.replace(/[ñ]/gi, 'n')
.replace(/[áàä]/gi, 'a')
.replace(/[éèë]/gi, 'e')
.replace(/[íìï]/gi, 'i')
.replace(/[óòö]/gi, 'o')
.replace(/[úùü]/gi, 'u')
.replace(/[^a-z0-9\s]/gi, ' ')
.replace(/\b(?:\d+(?:\.\d+)?\s*)?(?:kg|kgs|lb|lbs|each|ea|bunch|bunches|case|cases|pack|packs|bag|bags|box|boxes|unit|units)\b/gi, ' ')
.replace(/\s+/g, ' ')
.trim()
.toLowerCase();
if (s === 'roma tomato' || s === 'tomato roma' || s === 'red tomato' || s === 'tomatoes' || s === 'tomato') return 'tomato';
if (s === 'peeled tomatillo' || s === 'tomatillos' || s === 'tomatillo') return 'tomatillo';
if (s === 'jalapenos' || s === 'jalapeno pepper' || s === 'jalapeno peppers' || s === 'jalapeno') return 'jalapeno';
if (s === 'serranos' || s === 'serrano pepper' || s === 'serrano peppers' || s === 'serrano') return 'serrano';
if (s === 'poblanos' || s === 'poblano peppers' || s === 'poblano pepper') return 'poblano pepper';
if (s === 'lime' || s === 'limes') return 'limes';
if (s === 'avocados' || s === 'avocado') return 'avocado';
if (s === 'white onions' || s === 'white onion') return 'white onion';
if (s === 'red onions' || s === 'red onion') return 'red onion';
return s || low.trim();
}

function classifyCombinedOrderSection(itemName, sessionType) {
const nameLow = String(itemName || '').toLowerCase();
const tLow = String(sessionType || '').toLowerCase();
if (/(beef|pork|chicken|trimpac|meat|birria|carnitas|cochinita|tinga|chorizo)/.test(nameLow) && !/(container|cup|lid|bag|box|roll|salsa|veggie|cilantro|lime|onion|tomato)/.test(nameLow)) {
return 'meats';
}
if (tLow.includes('boh') || /(container|clamshell|deli|taco\s*x|enchilada\s*cont|chilaquil.*cont|horchata\s*cup|mason\s*jar|250\s*ml|500\s*ml|1\s*oz|salsa\s*container|side\s*container|foil|aluminum)/.test(nameLow)) {
return 'boh';
}
if ((tLow.includes('foh') && !tLow.includes('veggie')) || /(paper\s*bag|kraft|handle\s*bag|fork|knife|knives|spoon|napkin|pos\s*roll|thermal|card\s*terminal|veggie\s*roll|glove|labeling\s*tape|garbage\s*bag|toilet\s*paper|hand\s*paper\s*towel|bleach|fabuloso|harpic|envelope|sticker|ziploc)/.test(nameLow)) {
return 'foh';
}
if (/(pinto\s*bean|parboiled\s*rice|del\s*fuerte|chilaquiles\s*chips|cooking\s*oil|aceite|table\s*salt|baking\s*powder|knorr|tortilla|mole\s*paste|dried\s*chile|ancho|guajillo|pasilla|sour\s*cream|frozen\s*corn|maseca|peeled\s*garlic)/.test(nameLow)) {
return 'pantry';
}
return 'veggies';
}

var _histVisitSeenCutoffMs = 0;

function getOrdersPageSeenStorageKey() {
const u = String((typeof currentLoggedInUser !== 'undefined' && currentLoggedInUser) ? currentLoggedInUser : 'default')
.toLowerCase().replace(/[^a-z0-9]+/g, '_');
return 'sombreros_orders_last_seen_v166_' + u;
}

function onEnterOrdersHistoryView() {
try {
const key = getOrdersPageSeenStorageKey();
const raw = safeStorageGet(key, '');
const prev = Number(raw || 0);
const now = Date.now();
if (prev > 0) {
_histVisitSeenCutoffMs = prev;
} else {
// First open after v166 update: highlight orders from the last 4 hours once, then advance baseline
_histVisitSeenCutoffMs = now - (4 * 3600 * 1000);
}
// Advance stored seen timestamp so leaving/reloading auto-clears the NEW badges!
safeStorageSet(key, String(now));
} catch (e) {}
}

function markOrdersPageNewIndicatorsSeen() {
const now = Date.now();
_histVisitSeenCutoffMs = now;
try { safeStorageSet(getOrdersPageSeenStorageKey(), String(now)); } catch (e) {}
renderCombinedOpenOrdersTopCard();
if (typeof showTopToast === 'function') {
showTopToast({ title: '✓ Marked Seen', message: 'New order indicators cleared.', variant: 'ordered', durationMs: 1800 });
}
}

function buildCombinedOpenOrdersData() {
const sessions = Array.isArray(sessionHistory) ? sessionHistory : [];
const map = {};
sessions.forEach((s, sIdx) => {
if (!s || !s.items || typeof s.items !== 'object') return;
const st = String(s.orderStatus || 'requested');
if (st === 'received' || st === 'cancelled' || st === 'synced') return;
const sessCreatedMs = Number(s.createdAt || 0);

Object.keys(s.items).forEach(k => {
const it = s.items[k];
if (!it || typeof it !== 'object') return;
const ordQty = Number(it.qty || 0);
const recQty = Number(it.receivedQty || 0);
const rem = Math.round((ordQty - recQty) * 100) / 100;
const isPendingAuphan = Boolean(it.auphanPendingReview);
if (ordQty <= 0) return;
if (rem <= 0 && !isPendingAuphan) return;

const reqOrig = (it.requestedQty !== undefined && it.requestedQty !== null && Number(it.requestedQty) > 0)
? Number(it.requestedQty)
: ordQty;

const normKey = normalizeCombinedOrderKey(k);
const itemIsAuphanFull = Boolean(isPendingAuphan && rem <= 0);
const itemIsShort = Boolean(!itemIsAuphanFull && (it.itemStatus === 'short' || it.itemStatus === 'auphan_short' || it.missingAfterDelivery || (st === 'partial' && recQty > 0)));
const itemIsSelf = (!itemIsAuphanFull && it.itemStatus === 'self_buy');
const itemIsSup = (itemIsAuphanFull || it.itemStatus === 'ordered' || st === 'ordered' || st === 'auphan_received' || itemIsShort);

if (!map[normKey]) {
map[normKey] = {
normKey: normKey,
name: k,
rawQty: 0,
orderedTotalQty: 0,
receivedTotalQty: 0,
requestedTotalQty: 0,
unit: it.unit || 'Units',
section: classifyCombinedOrderSection(k, s.type || ''),
isSupermarket: isPersiaSupermarketItem(k),
orderCount: 0,
sources: [],
sessionRefs: [],
allRefsOrdered: true,
anyRefSelfBuy: false,
anyRefOrdered: false,
anyRefShort: false,
anyRefAuphanPending: false,
allRefsAuphanFull: true,
auphanMatchedInfo: null,
auphanLink: null,
latestCreatedAt: 0,
orderedBy: '',
requestedDeliveryDates: []
};
}
map[normKey].rawQty = Math.round((map[normKey].rawQty + Math.max(0, rem)) * 100) / 100;
map[normKey].orderedTotalQty = Math.round((map[normKey].orderedTotalQty + ordQty) * 100) / 100;
map[normKey].receivedTotalQty = Math.round((map[normKey].receivedTotalQty + recQty) * 100) / 100;
map[normKey].requestedTotalQty = Math.round((map[normKey].requestedTotalQty + reqOrig) * 100) / 100;
if ((!map[normKey].unit || map[normKey].unit === 'Units') && it.unit) map[normKey].unit = it.unit;
if (isPersiaSupermarketItem(k)) map[normKey].isSupermarket = true;
if (sessCreatedMs > map[normKey].latestCreatedAt) map[normKey].latestCreatedAt = sessCreatedMs;
map[normKey].orderCount += 1;
const shortTime = s.time ? (' ' + s.time) : '';
const srcQtyDisplay = (it.requestedQty !== undefined && it.requestedQty !== null) ? Number(it.requestedQty) : (rem > 0 ? rem : ordQty);
map[normKey].sources.push(`${s.staff || 'Staff'}${shortTime}: ${srcQtyDisplay} ${it.unit || ''}`.trim());
const itemDelivDate = String(it.requestedDeliveryDate || (s.deliverySchedule && s.deliverySchedule.mode === 'scheduled' ? (classifyCombinedOrderSection(k, s.type || '') === 'meats' ? (s.deliverySchedule.meatDate || s.deliverySchedule.sharedDate || '') : (s.deliverySchedule.veggieDate || s.deliverySchedule.sharedDate || '')) : '') || '').trim();
if (itemDelivDate && !map[normKey].requestedDeliveryDates.includes(itemDelivDate)) {
map[normKey].requestedDeliveryDates.push(itemDelivDate);
}
map[normKey].sessionRefs.push({ sessionIdx: sIdx, itemKey: k, remQty: Math.max(0, rem), ordQty: ordQty, recQty: recQty, auphanPendingReview: isPendingAuphan, requestedDeliveryDate: itemDelivDate });
if (it.orderedBy || s.orderedBy) map[normKey].orderedBy = it.orderedBy || s.orderedBy;
if (it.auphanMatchedInfo && !map[normKey].auphanMatchedInfo) map[normKey].auphanMatchedInfo = it.auphanMatchedInfo;
if (!map[normKey].auphanLink && typeof findAuphanLinkForHubItem === 'function') {
const foundLnk = findAuphanLinkForHubItem(k);
if (foundLnk) map[normKey].auphanLink = foundLnk;
}

if (isPendingAuphan) map[normKey].anyRefAuphanPending = true;
if (!itemIsAuphanFull) map[normKey].allRefsAuphanFull = false;

if (itemIsAuphanFull) {
map[normKey].anyRefOrdered = true;
} else if (itemIsShort) {
map[normKey].anyRefShort = true;
map[normKey].anyRefOrdered = true;
} else if (itemIsSelf) {
map[normKey].anyRefSelfBuy = true;
map[normKey].anyRefOrdered = true;
} else if (itemIsSup) {
map[normKey].anyRefOrdered = true;
} else {
map[normKey].allRefsOrdered = false;
}
});
});

const seenCutoff = Number(_histVisitSeenCutoffMs || 0);

const allItems = Object.values(map).map(item => {
let effectiveStatus = '';
if (item.anyRefAuphanPending && item.allRefsAuphanFull && item.rawQty <= 0) {
effectiveStatus = 'auphan_received';
} else if (item.anyRefShort) {
effectiveStatus = 'short';
} else if (item.allRefsOrdered && item.anyRefOrdered) {
effectiveStatus = item.anyRefSelfBuy ? 'self_buy' : 'supplier';
} else if (_histManualItemChoices[item.normKey]) {
effectiveStatus = _histManualItemChoices[item.normKey];
}
const handled = Boolean(effectiveStatus);
const baseQty = effectiveStatus === 'auphan_received' ? item.orderedTotalQty : item.rawQty;
const effQty = (!handled && _histQtyOverrides[item.normKey] !== undefined && _histQtyOverrides[item.normKey] !== null)
? Number(_histQtyOverrides[item.normKey])
: baseQty;
const isNewSinceVisit = Boolean(!handled && seenCutoff > 0 && item.latestCreatedAt > seenCutoff);

const sortedDelivDates = (item.requestedDeliveryDates || []).slice().sort();
return Object.assign({}, item, {
qty: Math.max(0.5, Math.round(effQty * 100) / 100),
effectiveStatus: effectiveStatus,
handled: handled,
isNewSinceVisit: isNewSinceVisit,
requestedDeliveryDates: sortedDelivDates,
requestedDeliveryDate: sortedDelivDates.length > 0 ? sortedDelivDates[0] : '',
dupDismissed: Boolean(_histDismissedDups[item.normKey]),
selected: Boolean(!handled && _histSelectedKeys[item.normKey])
});
});

const needsOrderSet = {};
allItems.forEach(x => { if (!x.handled) needsOrderSet[x.normKey] = true; });
Object.keys(_histSelectedKeys).forEach(k => {
if (!needsOrderSet[k]) delete _histSelectedKeys[k];
});

const needsOrderItems = allItems.filter(x => !x.handled);
const awaitingDeliveryItems = allItems.filter(x => x.handled);

return {
allItems: allItems,
needsOrderItems: needsOrderItems,
awaitingDeliveryItems: awaitingDeliveryItems,
selectedItems: needsOrderItems.filter(x => x.selected),
openCount: needsOrderItems.length,
newSinceVisitCount: needsOrderItems.filter(x => x.isNewSinceVisit).length,
handledCount: awaitingDeliveryItems.length,
auphanReceivedCount: awaitingDeliveryItems.filter(x => x.effectiveStatus === 'auphan_received').length,
shortCount: awaitingDeliveryItems.filter(x => x.effectiveStatus === 'short').length,
totalCount: allItems.length
};
}

function formatCleanOrderItemsOnlyText(itemsList) {
return (itemsList || []).map(it => {
const cleanLabel = (typeof getSupplierEmailNameForHubItem === 'function')
? getSupplierEmailNameForHubItem(it.name, it.section || '')
: String(((typeof tItem === 'function') ? tItem(it.name) : it.name) || '').replace(/\s*\[[^\]]+\]/g, '').trim();
const qty = Number(it.qty || 0);
const unit = String(it.unit || '').trim();
return `${cleanLabel} — ${qty}${unit ? ' ' + unit : ''}`;
}).join('\n');
}

function extractRecipientFirstName(toEmail, vendorName) {
const raw = String(toEmail || '').split(',')[0].trim();
const genericSet = {
orders:1, order:1, info:1, sales:1, support:1, admin:1, billing:1, accounts:1,
hello:1, hi:1, contact:1, office:1, service:1, team:1, shipping:1, receiving:1,
purchasing:1, sombreros:1, somebreros:1, sombrerosvan:1, kitchen:1, store:1,
manager:1, dispatch:1, delivery:1, wholesale:1, noreply:1, mail:1, help:1
};
let candidate = '';
const angleIdx = raw.indexOf('<');
if (angleIdx > 0) {
const displayPart = raw.slice(0, angleIdx).replace(/["']/g, '').trim();
const firstWord = displayPart.split(/\s+/)[0] || '';
if (firstWord && firstWord.length >= 2 && !genericSet[firstWord.toLowerCase()]) {
candidate = firstWord;
}
}
if (!candidate && raw) {
const emailOnly = (angleIdx !== -1 ? raw.slice(angleIdx + 1).replace('>', '') : raw).trim();
const atIdx = emailOnly.indexOf('@');
const localPart = atIdx !== -1 ? emailOnly.slice(0, atIdx) : emailOnly;
const tokens = localPart.split(/[._\-+0-9]+/).filter(Boolean);
if (tokens.length > 0) {
const tok = tokens[0].toLowerCase();
if (tok.length >= 2 && !genericSet[tok]) {
candidate = tok.charAt(0).toUpperCase() + tok.slice(1);
}
}
}
if (candidate) return candidate;
const vn = String(vendorName || '').replace(/\s*\([^)]*\)/g, '').trim();
if (vn && !/persia/i.test(vn)) return vn;
return '';
}

function composeFullOrderEmailBody(itemsList, toEmail, vendorName) {
const firstName = extractRecipientFirstName(toEmail, vendorName);
const greeting = firstName ? `Hey ${firstName},` : 'Hi there,';
const list = Array.isArray(itemsList) ? itemsList : [];
const uniqueDates = Array.from(new Set(list.map(it => String((it && it.requestedDeliveryDate) || '').trim()).filter(Boolean)));
const allSameScheduledDate = (uniqueDates.length === 1 && list.length > 0 && list.every(it => String((it && it.requestedDeliveryDate) || '').trim() === uniqueDates[0]));
const fmtLong = (dk) => (typeof ksFormatDeliveryDateLong === 'function' ? ksFormatDeliveryDateLong(dk) : dk);
const fmtShort = (dk) => (typeof ksFormatDeliveryDateShort === 'function' ? ksFormatDeliveryDateShort(dk) : dk);
const bulletLines = list.map(it => {
const cleanLabel = (typeof getSupplierEmailNameForHubItem === 'function')
? getSupplierEmailNameForHubItem(it.name, it.section || '')
: String(((typeof tItem === 'function') ? tItem(it.name) : it.name) || '').replace(/\s*\[[^\]]+\]/g, '').trim();
const qty = Number(it.qty || 0);
const unit = String(it.unit || '').trim();
const dtTag = (!allSameScheduledDate && it && it.requestedDeliveryDate) ? ` (Requested delivery: ${fmtShort(it.requestedDeliveryDate)})` : '';
return `• ${cleanLabel}: ${qty}${unit ? ' ' + unit : ''}${dtTag}`;
});
const introLine = allSameScheduledDate
? `Please find our Sombreros order below for delivery on ${fmtLong(uniqueDates[0])} to 1151 Homer St, Vancouver:`
: 'Please find our Sombreros order below for delivery to 1151 Homer St, Vancouver:';
return [
greeting,
'',
introLine,
'',
...bulletLines,
'',
'Thanks very much,',
'Sombreros Mexican Products & Taqueria',
'1151 Homer St, Vancouver • (604) 879-3089'
].join('\n');
}

function getDistributorRecordFields(distKey) {
sanitizeDistributorConfigForFreshPoint();
const d = (typeof distributorConfig === 'object' && distributorConfig && distributorConfig[distKey]) ? distributorConfig[distKey] : {};
let email = String(d.email || d.recipientEmail || '').trim();
let cc = String(d.cc || d.ccEmail || d.ccEmails || d.CC || '').trim();
const label = String(d.label || distKey).trim();
const vendorName = String(d.vendorName || label || distKey).trim();

if (!cc || !email) {
try {
const container = document.getElementById('settings-distributors-container');
if (container) {
const inputs = container.querySelectorAll('input');
inputs.forEach(inp => {
const oc = String(inp.getAttribute('onchange') || inp.getAttribute('oninput') || '');
if (oc.includes(`'${distKey}'`) || oc.includes(`"${distKey}"`)) {
if (!cc && /'cc'|"cc"|ccEmail/i.test(oc) && inp.value.trim()) cc = inp.value.trim();
if (!email && /'email'|"email"/i.test(oc) && inp.value.trim()) email = inp.value.trim();
}
});
}
} catch (e) {}
}
return { distKey, label, vendorName, email, cc };
}

function copyTextCleanToClipboard(text, countMsg) {
const done = () => {
if (typeof showTopToast === 'function') {
showTopToast({
title: '✓ Copied Items & Quantities',
message: countMsg || 'Copied clean product & quantity list (no email text).',
variant: 'ordered',
durationMs: 2400
});
}
};
if (navigator.clipboard && navigator.clipboard.writeText) {
navigator.clipboard.writeText(text).then(done).catch(() => {
if (typeof showModal === 'function') {
showModal({ title: 'Copy Items & Quantities', text: text, type: 'info', showCancel: false, confirmLabel: 'Done' });
}
});
} else if (typeof showModal === 'function') {
showModal({ title: 'Copy Items & Quantities', text: text, type: 'info', showCancel: false, confirmLabel: 'Done' });
}
}

function toggleCombinedItemCheckbox(normKey, checked) {
if (checked) _histSelectedKeys[normKey] = true;
else delete _histSelectedKeys[normKey];
renderCombinedOpenOrdersTopCard();
}

function toggleCombinedSectionSelectAll(sectionKey, selectState) {
const built = buildCombinedOpenOrdersData();
built.needsOrderItems.forEach(it => {
if (sectionKey === 'all' || it.section === sectionKey) {
if (selectState) _histSelectedKeys[it.normKey] = true;
else delete _histSelectedKeys[it.normKey];
}
});
renderCombinedOpenOrdersTopCard();
}

function stepCombinedItemQty(normKey, delta) {
const built = buildCombinedOpenOrdersData();
const target = built.needsOrderItems.find(x => x.normKey === normKey);
if (!target) return;
const next = Math.max(0.5, Math.round((Number(target.qty || 1) + delta) * 100) / 100);
_histQtyOverrides[normKey] = next;
saveHistManualChoices();
renderCombinedOpenOrdersTopCard();
}

function setCombinedItemQtyDirect(normKey, rawVal) {
const parsed = parseFloat(String(rawVal || '').replace(/[^0-9.]/g, ''));
if (isNaN(parsed) || parsed <= 0) {
renderCombinedOpenOrdersTopCard();
return;
}
_histQtyOverrides[normKey] = Math.max(0.5, Math.round(parsed * 100) / 100);
saveHistManualChoices();
renderCombinedOpenOrdersTopCard();
}

function dismissCombinedDupFlag(normKey) {
_histDismissedDups[normKey] = true;
saveHistManualChoices();
renderCombinedOpenOrdersTopCard();
}

function copyCombinedSelectedOrGroup(sectionKey) {
const built = buildCombinedOpenOrdersData();
let pool = [];
if (sectionKey === '__selected__') {
pool = built.selectedItems;
if (pool.length === 0) {
if (typeof showInfo === 'function') showInfo('Tick one or more checkboxes next to items first, or tap Copy Group on a section header.');
return;
}
} else if (sectionKey && sectionKey !== 'all') {
pool = built.needsOrderItems.filter(it => it.section === sectionKey);
} else {
pool = built.needsOrderItems;
}
if (pool.length === 0) {
if (typeof showInfo === 'function') showInfo('No items waiting to be ordered in this group.');
return;
}
const text = formatCleanOrderItemsOnlyText(pool);
copyTextCleanToClipboard(text, `${pool.length} item(s) copied cleanly (products & quantities only).`);
}

function recomputeSessionOrderStatusFromItems(sess) {
if (!sess || !sess.items || typeof sess.items !== 'object') return;
const keys = Object.keys(sess.items);
if (keys.length === 0) return;

const unreceivedKeys = keys.filter(k => {
const it = sess.items[k];
return it && Number(it.receivedQty || 0) < Number(it.qty || 0);
});

const pendingAuphanReviewKeys = keys.filter(k => {
const it = sess.items[k];
return it && Boolean(it.auphanPendingReview);
});

if (unreceivedKeys.length === 0 && pendingAuphanReviewKeys.length === 0) {
sess.auphanAwaitingConfirm = false;
sess.orderStatus = 'received';
sess.receivedBy = sess.receivedBy || currentLoggedInUser || 'Admin';
sess.receivedDate = sess.receivedDate || getLocalDateKey();
sess.receivedAt = sess.receivedAt || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
return;
}

if (unreceivedKeys.length === 0 && pendingAuphanReviewKeys.length > 0) {
sess.auphanAwaitingConfirm = true;
sess.orderStatus = 'partial';
return;
}
sess.auphanAwaitingConfirm = false;

const anyShort = unreceivedKeys.some(k => {
const it = sess.items[k];
return it && (it.itemStatus === 'short' || it.itemStatus === 'auphan_short' || it.missingAfterDelivery);
});

const orderedCount = unreceivedKeys.filter(k => {
const it = sess.items[k];
return it && (it.itemStatus === 'ordered' || it.itemStatus === 'self_buy' || it.itemStatus === 'short' || it.itemStatus === 'auphan_short');
}).length;

if (typeof classifyDistributorForItem === 'function') {
const byVendor = {};
unreceivedKeys.forEach(k => {
const vKey = classifyDistributorForItem(k, sess.type || '');
if (!byVendor[vKey]) byVendor[vKey] = { total: 0, ordered: 0 };
byVendor[vKey].total++;
const it = sess.items[k];
if (it && (it.itemStatus === 'ordered' || it.itemStatus === 'self_buy' || it.itemStatus === 'short' || it.itemStatus === 'auphan_short')) byVendor[vKey].ordered++;
});
if (!sess.vendorOrderStatus || typeof sess.vendorOrderStatus !== 'object') sess.vendorOrderStatus = {};
const sentArr = [];
Object.keys(byVendor).forEach(vKey => {
if (byVendor[vKey].ordered >= byVendor[vKey].total) {
sess.vendorOrderStatus[vKey] = { status: 'ordered', orderedBy: currentLoggedInUser || 'Admin', orderedAt: Date.now() };
sentArr.push(vKey);
} else {
delete sess.vendorOrderStatus[vKey];
}
});
sess.vendorsSent = sentArr;
}

if (anyShort) {
sess.orderStatus = 'partial';
sess.receivingAttempted = true;
sess.missingSince = sess.missingSince || Date.now();
} else if (orderedCount === unreceivedKeys.length) {
sess.orderStatus = 'ordered';
sess.orderedBy = currentLoggedInUser || 'Admin';
sess.orderedAt = sess.orderedAt || Date.now();
} else if (orderedCount > 0) {
sess.orderStatus = 'partial_ordered';
sess.orderedBy = currentLoggedInUser || 'Admin';
} else {
const anyReceived = keys.some(k => Number(sess.items[k].receivedQty || 0) > 0);
sess.orderStatus = anyReceived ? 'partial' : 'requested';
}
}

function commitOrderedQtyToSessionRefs(target, orderedTotalRem) {
const refs = Array.isArray(target.sessionRefs) ? target.sessionRefs : [];
if (refs.length === 0) return;
const desiredRem = Math.max(0.5, Math.round(Number(orderedTotalRem || target.rawQty || 1) * 100) / 100);
const currentRemSum = Math.round(refs.reduce((s, r) => s + Number(r.remQty || 0), 0) * 100) / 100;

refs.forEach(ref => {
const sess = sessionHistory[ref.sessionIdx];
if (!sess || !sess.items || !sess.items[ref.itemKey]) return;
const it = sess.items[ref.itemKey];
if (it.requestedQty === undefined || it.requestedQty === null) {
it.requestedQty = Number(it.qty || ref.remQty);
}
});

if (Math.abs(desiredRem - currentRemSum) < 0.001) return;

if (desiredRem > currentRemSum) {
const lastRef = refs[refs.length - 1];
const sess = sessionHistory[lastRef.sessionIdx];
if (sess && sess.items && sess.items[lastRef.itemKey]) {
const it = sess.items[lastRef.itemKey];
const delta = Math.round((desiredRem - currentRemSum) * 100) / 100;
it.qty = Math.round((Number(it.qty || 0) + delta) * 100) / 100;
it.orderedQty = it.qty;
}
} else {
let leftToAlloc = desiredRem;
refs.forEach(ref => {
const sess = sessionHistory[ref.sessionIdx];
if (!sess || !sess.items || !sess.items[ref.itemKey]) return;
const it = sess.items[ref.itemKey];
const rec = Number(it.receivedQty || 0);
const alloc = Math.min(Number(ref.remQty || 0), leftToAlloc);
leftToAlloc = Math.max(0, Math.round((leftToAlloc - alloc) * 100) / 100);
if (alloc > 0) {
it.qty = Math.round((rec + alloc) * 100) / 100;
it.orderedQty = it.qty;
} else {
it.qty = rec > 0 ? rec : Number(it.qty || 0);
it.receivedQty = it.qty;
it.consolidatedIntoCombined = true;
}
});
}
}

function refreshOrderHistoryViewsCleanly() {
renderCombinedOpenOrdersTopCard();
renderUnifiedOrderHistoryLowerDrawers();
if (typeof renderHomeDashboard === 'function') renderHomeDashboard();
}

function confirmAllAuphanReceivedItems() {
const built = buildCombinedOpenOrdersData();
const keys = built.awaitingDeliveryItems
.filter(x => x.effectiveStatus === 'auphan_received')
.map(x => x.normKey);
if (keys.length === 0) return;
applyActionToCombinedItems(keys, 'confirm_auphan', false);
}

function applyActionToCombinedItems(normKeysArr, choice, allowToggleOff) {
const keys = Array.isArray(normKeysArr) ? normKeysArr : [];
if (keys.length === 0) {
if (typeof showInfo === 'function') showInfo('Tick one or more items with the checkboxes first.');
return;
}
const built = buildCombinedOpenOrdersData();
const targets = built.allItems.filter(x => keys.includes(x.normKey));
if (targets.length === 0) return;

let toggledBackCount = 0;
const nowTimeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

targets.forEach(target => {
const isTogglingOff = Boolean(allowToggleOff && targets.length === 1 && target.handled && (choice === 'clear_status' || target.effectiveStatus === choice));

if (choice === 'received' || choice === 'confirm_auphan') {
(target.sessionRefs || []).forEach(ref => {
const sess = sessionHistory[ref.sessionIdx];
if (!sess || !sess.items || !sess.items[ref.itemKey]) return;
const it = sess.items[ref.itemKey];
const curOrd = Number(it.qty || ref.ordQty || ref.remQty);
it.receivedQty = curOrd;
it.itemStatus = 'received';
it.missingAfterDelivery = false;
it.auphanPendingReview = false;
sess.updatedAt = Date.now();
if (choice === 'received' && !sess.receivedBy) sess.receivedBy = currentLoggedInUser || 'Admin';
sess.receivedDate = sess.receivedDate || getLocalDateKey();
sess.receivedAt = sess.receivedAt || nowTimeStr;
recomputeSessionOrderStatusFromItems(sess);
});
delete _histManualItemChoices[target.normKey];
delete _histQtyOverrides[target.normKey];
delete _histSelectedKeys[target.normKey];
delete _histDismissedDups[target.normKey];
} else if (choice === 'accept_short_close') {
(target.sessionRefs || []).forEach(ref => {
const sess = sessionHistory[ref.sessionIdx];
if (!sess || !sess.items || !sess.items[ref.itemKey]) return;
const it = sess.items[ref.itemKey];
const curOrd = Number(it.qty || ref.ordQty || 0);
const curRec = Number(it.receivedQty || 0);
it.orderedQty = it.orderedQty || curOrd;
it.actualReceivedQty = curRec;
it.receivedQty = curOrd;
it.shortClosed = true;
it.missingAfterDelivery = false;
it.auphanPendingReview = false;
it.itemStatus = 'received';
sess.updatedAt = Date.now();
sess.receivedDate = sess.receivedDate || getLocalDateKey();
sess.receivedAt = sess.receivedAt || nowTimeStr;
recomputeSessionOrderStatusFromItems(sess);
});
delete _histManualItemChoices[target.normKey];
delete _histQtyOverrides[target.normKey];
delete _histSelectedKeys[target.normKey];
delete _histDismissedDups[target.normKey];
} else if (isTogglingOff || choice === 'clear_status' || choice === 'reorder_short') {
toggledBackCount++;
(target.sessionRefs || []).forEach(ref => {
const sess = sessionHistory[ref.sessionIdx];
if (!sess || !sess.items || !sess.items[ref.itemKey]) return;
const it = sess.items[ref.itemKey];
delete it.itemStatus;
it.missingAfterDelivery = false;
it.auphanPendingReview = false;
sess.updatedAt = Date.now();
recomputeSessionOrderStatusFromItems(sess);
});
delete _histManualItemChoices[target.normKey];
delete _histSelectedKeys[target.normKey];
} else {
const nextItemSt = (choice === 'self_buy') ? 'self_buy' : 'ordered';
commitOrderedQtyToSessionRefs(target, target.qty);
_histManualItemChoices[target.normKey] = choice;
_histDismissedDups[target.normKey] = true;
delete _histQtyOverrides[target.normKey];
(target.sessionRefs || []).forEach(ref => {
const sess = sessionHistory[ref.sessionIdx];
if (!sess || !sess.items || !sess.items[ref.itemKey]) return;
const it = sess.items[ref.itemKey];
if (Number(it.receivedQty || 0) < Number(it.qty || 0)) {
it.itemStatus = nextItemSt;
it.missingAfterDelivery = false;
it.orderedBy = currentLoggedInUser || 'Admin';
it.orderedAt = Date.now();
}
sess.updatedAt = Date.now();
recomputeSessionOrderStatusFromItems(sess);
});
delete _histSelectedKeys[target.normKey];
}
});

saveHistManualChoices();
if (typeof reconcileActiveOrderTrackersFromSessions === 'function') reconcileActiveOrderTrackersFromSessions();
if (typeof saveSombrerosState === 'function') saveSombrerosState(true);
refreshOrderHistoryViewsCleanly();
if (typeof showTopToast === 'function') {
if (choice === 'reorder_short') {
showTopToast({ title: 'Moved Short Qty to Needs Order', message: 'Missing quantity is now at the top ready to re-order.', variant: 'amber', durationMs: 2600 });
} else if (choice === 'confirm_auphan') {
showTopToast({ title: '✓ Delivery Confirmed & Cleared', message: `Cleared ${targets.length} Auphan-received item(s) to Delivered History.`, variant: 'ordered', durationMs: 2600 });
} else if (choice === 'accept_short_close') {
showTopToast({ title: '✓ Partial Delivery Accepted & Cleared', message: `Closed ${targets.length} short item(s) into Delivered History.`, variant: 'ordered', durationMs: 2600 });
} else if (toggledBackCount > 0) {
showTopToast({ title: 'Moved Back to Needs Order', message: 'Quantity unlocked — adjust and re-order anytime.', variant: 'amber', durationMs: 2200 });
} else {
const labels = {
supplier: '✓ Marked Ordered (Qty Locked)',
self_buy: '🛒 Marked Buying Myself (Qty Locked)',
received: '✓ All Delivered'
};
showTopToast({
title: labels[choice] || 'Updated',
message: `Updated ${targets.length} item(s) across Order History & Dashboard.`,
variant: choice === 'self_buy' ? 'amber' : 'ordered',
durationMs: 2600
});
}
}
}

function applyActionToWholeStaffSession(sessionIdx, choice) {
const sess = sessionHistory[sessionIdx];
if (!sess || !sess.items) return;
const normKeys = [];
Object.keys(sess.items).forEach(k => {
const it = sess.items[k];
if (!it) return;
if (Number(it.receivedQty || 0) < Number(it.qty || 0)) {
const nk = normalizeCombinedOrderKey(k);
if (nk && !normKeys.includes(nk)) normKeys.push(nk);
}
});
if (normKeys.length === 0) return;
applyActionToCombinedItems(normKeys, choice, false);
}

function openShortDeliveryModalForItem(normKey) {
const built = buildCombinedOpenOrdersData();
const target = built.allItems.find(x => x.normKey === normKey);
if (!target) return;
const rawLbl = (typeof tItem === 'function') ? tItem(target.name) : target.name;
const cleanLbl = String(rawLbl || '').replace(/\s*\[[^\]]+\]/g, '').trim();
const remExpected = Number(target.qty || 0);
const alreadyRec = Number(target.receivedTotalQty || 0);
const totalOrdered = Math.round((remExpected + alreadyRec) * 100) / 100;

const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `
<div style="display:flex; flex-direction:column; gap:10px;">
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:10px 12px;">
<div style="font-size:14px; font-weight:800; color:var(--text-main);">${escapeCashOutHtml(cleanLbl)}</div>
<div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
Ordered: <strong style="color:#38BDF8;">${totalOrdered} ${escapeCashOutHtml(target.unit)}</strong>
${alreadyRec > 0 ? ` · Already received: <strong>${alreadyRec}</strong> · Still expecting: <strong>${remExpected} ${escapeCashOutHtml(target.unit)}</strong>` : ''}
</div>
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:4px;">How many ${escapeCashOutHtml(target.unit)} arrived right now? (out of ${remExpected})</label>
<div style="display:flex; align-items:center; gap:8px;">
<input type="number" step="any" min="0" max="${remExpected}" inputmode="decimal" id="hist-short-rec-inp" value="0" onfocus="this.select()" oninput="const v=Math.max(0, Math.min(${remExpected}, parseFloat(this.value)||0)); const rem=Math.round((${remExpected}-v)*100)/100; const el=document.getElementById('hist-short-rem-preview'); if(el) el.innerText = rem > 0 ? ('Missing / Short: ' + rem + ' ${escapeCashOutHtml(target.unit)}') : 'All ${remExpected} ${escapeCashOutHtml(target.unit)} arrived (Full Delivery)';" class="notes-box" style="width:110px; min-height:40px; margin-bottom:0; padding:6px 10px; font-size:16px; font-weight:900; text-align:center;">
<span id="hist-short-rem-preview" style="font-size:12px; font-weight:800; color:var(--amber-zone);">Missing / Short: ${remExpected} ${escapeCashOutHtml(target.unit)}</span>
</div>
</div>
<div style="display:flex; flex-direction:column; gap:7px; padding-top:4px;">
<label style="display:flex; align-items:flex-start; gap:8px; font-size:12px; color:var(--text-main); cursor:pointer;">
<input type="radio" name="hist-short-mode" value="keep_short" checked style="margin-top:2px; accent-color:var(--amber-zone);">
<span><strong>Flag missing amount as Short</strong> — keep the missing quantity visible under Awaiting Delivery so you can track or re-order it.</span>
</label>
<label style="display:flex; align-items:flex-start; gap:8px; font-size:12px; color:var(--text-secondary); cursor:pointer;">
<input type="radio" name="hist-short-mode" value="close_short" style="margin-top:2px; accent-color:var(--green-zone);">
<span><strong>Close out as done</strong> — record what arrived and move to Delivered History (don't wait for the rest).</span>
</label>
</div>
</div>
`;
}

showModal({
title: 'Partial / Short Delivery',
text: 'Enter the actual quantity that arrived. Leave 0 if the item was completely missing from the delivery.',
type: 'custom-editor',
showCancel: true,
confirmLabel: 'Save Delivery ✓',
onConfirm: () => {
const recNow = Math.max(0, Math.min(remExpected, parseFloat(document.getElementById('hist-short-rec-inp')?.value) || 0));
const mode = document.querySelector('input[name="hist-short-mode"]:checked')?.value || 'keep_short';

if (recNow >= remExpected) {
applyActionToCombinedItems([normKey], 'received', false);
return;
}

let toDistribute = recNow;
(target.sessionRefs || []).forEach(ref => {
const sess = sessionHistory[ref.sessionIdx];
if (!sess || !sess.items || !sess.items[ref.itemKey]) return;
const it = sess.items[ref.itemKey];
const curRec = Number(it.receivedQty || 0);
const curOrd = Number(it.qty || 0);
const curRem = Math.max(0, Math.round((curOrd - curRec) * 100) / 100);
const addRec = Math.min(curRem, toDistribute);
toDistribute = Math.max(0, Math.round((toDistribute - addRec) * 100) / 100);

if (mode === 'close_short') {
it.orderedQty = it.orderedQty || curOrd;
it.actualReceivedQty = Math.round((curRec + addRec) * 100) / 100;
it.receivedQty = curOrd;
it.shortClosed = true;
it.missingAfterDelivery = false;
it.auphanPendingReview = false;
it.itemStatus = 'received';
} else {
it.receivedQty = Math.round((curRec + addRec) * 100) / 100;
if (it.receivedQty < curOrd) {
it.missingAfterDelivery = true;
it.itemStatus = 'short';
sess.receivingAttempted = true;
sess.missingSince = sess.missingSince || Date.now();
} else {
it.missingAfterDelivery = false;
it.itemStatus = 'received';
}
}
sess.updatedAt = Date.now();
recomputeSessionOrderStatusFromItems(sess);
});

if (mode === 'close_short') {
delete _histManualItemChoices[normKey];
delete _histQtyOverrides[normKey];
delete _histSelectedKeys[normKey];
delete _histDismissedDups[normKey];
} else {
_histManualItemChoices[normKey] = 'short';
}

saveHistManualChoices();
if (typeof reconcileActiveOrderTrackersFromSessions === 'function') reconcileActiveOrderTrackersFromSessions();
if (typeof saveSombrerosState === 'function') saveSombrerosState(true);
refreshOrderHistoryViewsCleanly();
if (typeof showTopToast === 'function') {
const missing = Math.round((remExpected - recNow) * 100) / 100;
showTopToast({
title: mode === 'close_short' ? '✓ Closed Short Delivery' : `⚠ Logged ${recNow} Arrived (${missing} Short)`,
message: mode === 'close_short'
? `${cleanLbl}: recorded ${recNow} ${target.unit} arrived and closed.`
: `${cleanLbl}: ${missing} ${target.unit} flagged short — tap Re-Order or Rest Arrived anytime.`,
variant: mode === 'close_short' ? 'ordered' : 'amber',
durationMs: 3200
});
}
}
});
}

function applyBulkActionToSelectedCombined(choice) {
const built = buildCombinedOpenOrdersData();
const keys = built.selectedItems.map(x => x.normKey);
if (keys.length === 0) {
if (typeof showInfo === 'function') showInfo('Tick one or more checkboxes first to choose which items to update.');
return;
}
applyActionToCombinedItems(keys, choice, false);
}

function pickRecipientEmailPresetForManualOrder(distKey) {
const rec = getDistributorRecordFields(distKey);
const toInp = document.getElementById('hist-manual-email-to');
const ccInp = document.getElementById('hist-manual-email-cc');
const subInp = document.getElementById('hist-manual-email-sub');
const bodyInp = document.getElementById('hist-manual-email-body');
if (toInp) toInp.value = rec.email || '';
if (ccInp) ccInp.value = rec.cc || '';
if (subInp) {
const todayLbl = getLocalDateKey();
subInp.value = `Sombreros Order (${rec.vendorName || rec.label}) — ${todayLbl}`;
}
if (bodyInp) {
bodyInp.value = composeFullOrderEmailBody(_histManualModalItems, rec.email, rec.vendorName || rec.label);
_histManualModalBodyEdited = false;
}
document.querySelectorAll('#hist-manual-vendor-chips button[data-vkey]').forEach(btn => {
const act = btn.getAttribute('data-vkey') === distKey;
btn.style.background = act ? '#0284C7' : 'var(--bg-layer-2)';
btn.style.borderColor = act ? '#38BDF8' : 'var(--card-border)';
btn.style.color = act ? '#FFFFFF' : 'var(--text-secondary)';
btn.style.fontWeight = act ? '800' : '600';
});
}

function onManualEmailToInputChanged() {
if (_histManualModalBodyEdited) return;
const toInp = document.getElementById('hist-manual-email-to');
const bodyInp = document.getElementById('hist-manual-email-body');
if (!toInp || !bodyInp) return;
const firstName = extractRecipientFirstName(toInp.value, '');
if (!firstName) return;
const lines = String(bodyInp.value || '').split('\n');
if (lines.length > 0 && /^(hey|hi|hello)\s+/i.test(lines[0])) {
lines[0] = `Hey ${firstName},`;
bodyInp.value = lines.join('\n');
}
}

function openManualEmailModalForSelectedCombined() {
sanitizeDistributorConfigForFreshPoint();
const built = buildCombinedOpenOrdersData();
const items = built.selectedItems;
if (items.length === 0) {
if (typeof showInfo === 'function') showInfo('Tick the checkboxes next to the items you want to email first.');
return;
}
_histManualModalItems = items.slice();
_histManualModalBodyEdited = false;

const distCfg = (typeof distributorConfig === 'object' && distributorConfig) ? distributorConfig : {};
const vendorKeys = Object.keys(distCfg).filter(k => {
const d = distCfg[k] || {};
const lowKey = String(k).toLowerCase();
const lowLbl = String(d.label || '').toLowerCase();
if (lowKey.includes('persia') || (lowLbl.includes('persia') && !lowLbl.includes('freshpoint'))) return false;
return true;
});

const vendorChips = vendorKeys.map(k => {
const rec = getDistributorRecordFields(k);
const escK = String(k).replace(/'/g, "\\'");
const ccTag = rec.cc ? ' (+CC)' : '';
return `<button type="button" data-vkey="${escapeCashOutHtml(k)}" onclick="pickRecipientEmailPresetForManualOrder('${escK}')" class="co-subtle-toggle-btn" style="padding:5px 10px; font-size:11.5px; border-color:rgba(56,189,248,0.45); color:#38BDF8;">${escapeCashOutHtml(rec.label)}${ccTag}</button>`;
}).join('');

const initialBody = composeFullOrderEmailBody(items, '', '');

const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `
<div style="display:flex; flex-direction:column; gap:9px;">
<div>
<div style="font-size:10.5px; font-weight:800; color:#38BDF8; text-transform:uppercase; margin-bottom:5px;">Pick a Supplier (populates To, CC &amp; Greeting)</div>
<div id="hist-manual-vendor-chips" style="display:flex; flex-wrap:wrap; gap:6px;">${vendorChips || '<span style="font-size:11px; color:var(--text-muted);">No saved supplier emails — type below.</span>'}</div>
</div>
<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
<div>
<label style="display:block; font-size:10.5px; font-weight:700; color:var(--text-muted); margin-bottom:2px;">To Email *</label>
<input type="text" id="hist-manual-email-to" oninput="onManualEmailToInputChanged()" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 9px; font-size:12.5px;" placeholder="produce@example.com">
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:700; color:var(--text-muted); margin-bottom:2px;">CC (Auto-filled from Settings)</label>
<input type="text" id="hist-manual-email-cc" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 9px; font-size:12.5px;" placeholder="cc@example.com">
</div>
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:700; color:var(--text-muted); margin-bottom:2px;">Subject</label>
<input type="text" id="hist-manual-email-sub" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 9px; font-size:12.5px;" value="Sombreros Order — ${getLocalDateKey()}">
</div>
<div>
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:4px;">
<label style="font-size:10.5px; font-weight:800; color:var(--brand-teal);">Composed Email Draft (${items.length} item${items.length === 1 ? '' : 's'})</label>
<div style="display:flex; gap:5px; flex-wrap:wrap;">
<button type="button" onclick="openProductCatalogManagerModal('all')" class="co-subtle-toggle-btn" style="padding:3px 8px; font-size:10.5px; border-color:rgba(167,139,250,0.55); color:#A78BFA;">✎ Edit Names</button>
<button type="button" onclick="copyTextCleanToClipboard(formatCleanOrderItemsOnlyText(_histManualModalItems), 'Copied items & quantities only (no email text).')" class="co-subtle-toggle-btn" style="padding:3px 9px; font-size:10.5px; border-color:rgba(32,227,178,0.55); color:var(--brand-teal); background:rgba(32,227,178,0.10);">📋 Copy Items Only</button>
</div>
</div>
<label style="display:flex; align-items:center; gap:7px; font-size:11px; color:var(--text-secondary); margin-bottom:5px; cursor:pointer;">
<input type="checkbox" id="hist-manual-use-auphan-pkg" ${useAuphanNamesForPackagingEmails !== false ? 'checked' : ''} onchange="toggleUseAuphanNamesForPackagingEmails(this.checked); _histManualModalBodyEdited = false; onManualEmailToInputChanged();" style="width:14px; height:14px; accent-color:var(--brand-teal);">
<span>Use linked <strong>Auphan POS names &amp; SKUs</strong> for single-use supplies (BOH/FOH)</span>
</label>
<textarea id="hist-manual-email-body" oninput="_histManualModalBodyEdited = true;" class="notes-box" style="min-height:155px; margin-bottom:0; padding:9px 10px; font-size:12.5px; line-height:1.45;">${escapeCashOutHtml(initialBody)}</textarea>
</div>
<label style="display:flex; align-items:center; gap:8px; font-size:12px; color:var(--text-main); cursor:pointer;">
<input type="checkbox" id="hist-manual-email-mark-ordered" checked style="width:16px; height:16px; accent-color:#38BDF8;">
<span>Save ordered quantities &amp; move these ${items.length} item(s) to <strong style="color:#38BDF8;">Ordered — Awaiting Delivery</strong></span>
</label>
</div>
`;
}

showModal({
title: `Email Selected Items (${items.length})`,
text: 'Pick a supplier to load To, CC & personalized greeting. Opening the email locks the ordered quantities and moves them to Ordered.',
type: 'custom-editor',
wide: true,
showCancel: true,
confirmLabel: '✉ Open Email & Mark Ordered',
onConfirm: () => {
const toAddr = String(document.getElementById('hist-manual-email-to')?.value || '').trim();
const ccAddr = String(document.getElementById('hist-manual-email-cc')?.value || '').trim();
const subj = String(document.getElementById('hist-manual-email-sub')?.value || ('Sombreros Order ' + getLocalDateKey())).trim();
const bodyTxt = String(document.getElementById('hist-manual-email-body')?.value || initialBody).trim();
const shouldMark = Boolean(document.getElementById('hist-manual-email-mark-ordered')?.checked);
if (!toAddr) {
showInfo('Select a supplier or enter a recipient email address first.');
return;
}
if (shouldMark) {
try {
applyActionToCombinedItems(_histManualModalItems.map(x => x.normKey), 'supplier', false);
} catch (e) {}
}
const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const ccParam = ccAddr ? `&cc=${encodeURIComponent(ccAddr)}` : '';
const url = isMobile
? ('mail' + 'to:' + toAddr + '?subject=' + encodeURIComponent(subj) + ccParam + '&body=' + encodeURIComponent(bodyTxt))
: ('ht' + 'tps:' + '/' + '/mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(toAddr) + ccParam + '&su=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(bodyTxt));
if (isMobile) window.location.href = url;
else window.open(url, '_blank', 'noopener,noreferrer');
}
});
}

function setCombinedHistoryCategoryFilter(catKey) {
_histActiveCategoryFilter = catKey || 'all';
renderCombinedOpenOrdersTopCard();
}

function buildInlineAuphanLinkPillHtml(itemObj) {
const rawName = itemObj.name || '';
const escName = String(rawName).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const lnkInfo = itemObj.auphanLink || (typeof findAuphanLinkForHubItem === 'function' ? findAuphanLinkForHubItem(rawName) : null);
if (lnkInfo && lnkInfo.link) {
const lnk = lnkInfo.link;
const aProd = String(lnk.auphanProduct || '').trim();
const perHub = (typeof getLinkAuphanPerHub === 'function') ? getLinkAuphanPerHub(lnk) : (Number(lnk.auphanPerHub) || 1);
const ratioTag = (perHub && Math.abs(perHub - 1) > 0.01) ? ` · ${perHub}${lnk.auphanUnit ? ' ' + lnk.auphanUnit : ''}/u` : '';
const skuTip = lnk.auphanSku ? ` (SKU: ${lnk.auphanSku})` : '';
const shortProd = aProd.length > 22 ? (aProd.slice(0, 21) + '…') : aProd;
return `<button type="button" onclick="event.preventDefault(); event.stopPropagation(); openAuphanLinkerForSingleItem('${escName}');" title="Linked to Auphan: ${escapeCashOutHtml(aProd)}${escapeCashOutHtml(skuTip)} — click to verify SKU or change ratio" style="display:inline-flex; align-items:center; gap:4px; padding:1px 7px; border-radius:999px; background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.45); color:var(--green-zone); font-size:10px; font-weight:800; cursor:pointer; white-space:nowrap;">🔗 ${escapeCashOutHtml(shortProd || 'Linked')}${escapeCashOutHtml(ratioTag)}</button>`;
}
return `<button type="button" onclick="event.preventDefault(); event.stopPropagation(); openAuphanLinkerForSingleItem('${escName}');" title="Link this item to its Auphan POS product/SKU so deliveries auto-mark here" style="display:inline-flex; align-items:center; gap:3px; padding:1px 7px; border-radius:999px; background:rgba(32,227,178,0.08); border:1px dashed rgba(32,227,178,0.55); color:var(--brand-teal); font-size:10px; font-weight:800; cursor:pointer; white-space:nowrap;">🔗 Link to Auphan</button>`;
}

function renderCombinedOpenOrdersTopCard() {
const viewHist = document.getElementById('view-history');
if (!viewHist) return;
let box = document.getElementById('history-combined-open-orders-top');
if (!box) {
box = document.createElement('div');
box.id = 'history-combined-open-orders-top';
box.style.marginBottom = '16px';
viewHist.prepend(box);
}

const built = buildCombinedOpenOrdersData();
const needsItems = built.needsOrderItems;
const awaitingItems = built.awaitingDeliveryItems;
const selCount = built.selectedItems.length;
const newCount = built.newSinceVisitCount || 0;
const auphanRecCount = built.auphanReceivedCount || 0;

// Distinct category accents — FOH Supplies moved to Violet (#A78BFA) so NO category shares Stage 2's Sky Blue (#38BDF8)
const sectionsMeta = [
{ key: 'veggies', label: 'Veggies & Produce (FreshPoint)', accent: 'var(--green-zone)' },
{ key: 'meats', label: 'Meats & Proteins', accent: 'var(--brand-red)' },
{ key: 'boh', label: 'BOH Containers & Packaging', accent: 'var(--brand-teal)' },
{ key: 'foh', label: 'FOH Supplies', accent: '#A78BFA' },
{ key: 'pantry', label: 'Dry Goods & Supermarket', accent: 'var(--amber-zone)' }
];

// ---- STAGE 1: CURRENT ORDERS TO PLACE (NEEDS ORDER) ----
const filterPills = [
{ k: 'all', lbl: `All (${needsItems.length})`, hasNew: newCount > 0 },
...sectionsMeta.map(s => {
const secList = needsItems.filter(x => x.section === s.key);
return {
k: s.key,
lbl: `${s.label.replace(' (FreshPoint)', '')} (${secList.length})`,
hasNew: secList.some(x => x.isNewSinceVisit)
};
}).filter(p => !p.lbl.endsWith('(0)'))
].map(p => {
const act = _histActiveCategoryFilter === p.k;
const st = act
? 'background:rgba(245,158,11,0.18); border-color:var(--amber-zone); color:var(--amber-zone); font-weight:800;'
: (p.hasNew ? 'border-color:rgba(244,63,94,0.55); color:var(--text-main);' : '');
const newDot = (p.hasNew && p.k !== 'all') ? ` <span style="display:inline-block; width:7px; height:7px; border-radius:999px; background:#F43F5E; margin-left:3px; vertical-align:middle;"></span>` : '';
return `<button type="button" class="co-subtle-toggle-btn" style="${st}" onclick="setCombinedHistoryCategoryFilter('${p.k}')">${p.lbl}${newDot}</button>`;
}).join('');

let needsGroupsHtml = '';
sectionsMeta.forEach(sec => {
if (_histActiveCategoryFilter !== 'all' && _histActiveCategoryFilter !== sec.key) return;
const secItems = needsItems.filter(x => x.section === sec.key);
if (secItems.length === 0) return;
const escSec = sec.key.replace(/'/g, "\\'");
const allSecChecked = secItems.every(x => x.selected);
const secNewCount = secItems.filter(x => x.isNewSinceVisit).length;

const rowsHtml = secItems.map(it => {
const rawLbl = (typeof tItem === 'function') ? tItem(it.name) : it.name;
const cleanLbl = String(rawLbl || '').replace(/\s*\[[^\]]+\]/g, '').trim();
const showDupFlag = (it.orderCount > 1 && !it.dupDismissed);
const escNk = String(it.normKey || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const rowBorder = it.selected ? 'var(--brand-teal)' : (it.isNewSinceVisit ? 'rgba(244,63,94,0.55)' : 'var(--card-border)');
const rowBg = it.isNewSinceVisit ? 'rgba(244,63,94,0.06)' : 'var(--bg-dark)';
const leftCol = it.isNewSinceVisit ? '#F43F5E' : 'var(--amber-zone)';

const newBadgeHtml = it.isNewSinceVisit
? `<span style="display:inline-flex; align-items:center; font-size:9.5px; font-weight:900; color:#FFFFFF; background:#E11D48; padding:1px 6px; border-radius:999px; letter-spacing:0.04em; box-shadow:0 1px 6px rgba(225,29,72,0.45);">NEW</span>`
: '';

const dupBadgeHtml = showDupFlag
? `<span title="Requested ${it.orderCount} times across Chef/Cashier orders — verify total or click ✕ to dismiss" style="display:inline-flex; align-items:center; gap:4px; font-size:10px; font-weight:900; color:#0F172A; background:var(--amber-zone); padding:1px 6px; border-radius:999px;">! ${it.orderCount}× <button type="button" onclick="event.preventDefault(); event.stopPropagation(); dismissCombinedDupFlag('${escNk}');" title="Dismiss duplicate alert" style="background:none; border:none; color:#0F172A; font-weight:900; font-size:10px; cursor:pointer; padding:0 1px; line-height:1;">✕</button></span>`
: '';

const superTag = it.isSupermarket
? `<span style="font-size:10px; color:var(--text-muted); border:1px solid var(--card-border); padding:0px 6px; border-radius:999px;">Supermarket · Persia Foods</span>`
: '';

const linkPillHtml = buildInlineAuphanLinkPillHtml(it);

return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:9px 11px; background:${rowBg}; border:1px solid ${rowBorder}; border-left:3.5px solid ${leftCol}; border-radius:9px; margin-bottom:7px;">
<label style="display:flex; align-items:flex-start; gap:9px; min-width:190px; flex:1; cursor:pointer;">
<input type="checkbox" ${it.selected ? 'checked' : ''} onchange="toggleCombinedItemCheckbox('${escNk}', this.checked)" style="margin-top:3px; width:18px; height:18px; accent-color:var(--brand-teal); flex-shrink:0;">
<div style="min-width:0; flex:1;">
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
<strong style="font-size:13.5px; color:var(--text-main);">${escapeCashOutHtml(cleanLbl)}</strong>
${newBadgeHtml}
${typeof ksBuildDeliveryDatePillHtml === 'function' ? ksBuildDeliveryDatePillHtml(it.requestedDeliveryDates || (it.requestedDeliveryDate ? [it.requestedDeliveryDate] : [])) : ''}
${dupBadgeHtml}
${superTag}
${linkPillHtml}
</div>
<div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">${escapeCashOutHtml(it.sources.join(' + '))}</div>
</div>
</label>
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;" onclick="event.stopPropagation();">
<div style="display:inline-flex; align-items:center; background:var(--bg-layer-2); border:1px solid var(--card-border); border-radius:8px; overflow:hidden;">
<button type="button" onclick="stepCombinedItemQty('${escNk}', -1)" style="width:27px; height:30px; background:transparent; border:none; color:var(--text-main); font-size:15px; font-weight:800; cursor:pointer;">−</button>
<input type="number" step="any" min="0.5" inputmode="decimal" value="${it.qty}" aria-label="Quantity for ${escapeCashOutHtml(cleanLbl)}" title="Click to type quantity directly" onfocus="this.select()" onchange="setCombinedItemQtyDirect('${escNk}', this.value)" onkeydown="if(event.key==='Enter'){this.blur();}" style="width:46px; height:30px; background:var(--bg-dark); border:none; border-left:1px solid var(--card-border); border-right:1px solid var(--card-border); color:var(--text-main); text-align:center; font-size:13px; font-weight:900; padding:0 3px;">
<span style="padding:0 7px 0 5px; font-size:11.5px; font-weight:700; color:var(--text-secondary); white-space:nowrap;">${escapeCashOutHtml(it.unit)}</span>
<button type="button" onclick="stepCombinedItemQty('${escNk}', 1)" style="width:27px; height:30px; background:transparent; border:none; border-left:1px solid var(--card-border); color:var(--text-main); font-size:15px; font-weight:800; cursor:pointer;">+</button>
</div>
<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'supplier', false)" title="Lock quantity &amp; mark Ordered with Supplier" style="padding:5px 9px; border-radius:7px; font-size:11px; cursor:pointer; background:rgba(56,189,248,0.12); border:1px solid rgba(56,189,248,0.52); color:#38BDF8; font-weight:700;">Ordered</button>
<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'self_buy', false)" title="Lock quantity &amp; mark Buying Myself" style="padding:5px 9px; border-radius:7px; font-size:11px; cursor:pointer; background:rgba(168,85,247,0.12); border:1px solid rgba(168,85,247,0.52); color:#C084FC; font-weight:700;">Self</button>
<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'received', false)" title="Mark full quantity delivered immediately" style="padding:5px 9px; border-radius:7px; font-size:11px; cursor:pointer; background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.52); color:var(--green-zone); font-weight:700;">✓ All Delivered</button>
<button type="button" onclick="removeCombinedOrderItemByKey('${escNk}')" title="Remove / cancel this item from To Order" style="width:28px; height:28px; border-radius:7px; font-size:12px; font-weight:900; cursor:pointer; background:rgba(239,68,68,0.14); border:1.5px solid rgba(239,68,68,0.65); color:#EF4444; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0;">✕</button>
</div>
</div>`;
}).join('');

const secNewPill = secNewCount > 0
? `<span style="font-size:10px; font-weight:900; color:#FFFFFF; background:#E11D48; padding:1px 7px; border-radius:999px; letter-spacing:0.03em;">● ${secNewCount} NEW</span>`
: '';

needsGroupsHtml += `<div style="background:var(--bg-layer-2); border:1px solid ${secNewCount > 0 ? 'rgba(244,63,94,0.45)' : 'var(--card-border)'}; border-left:3.5px solid ${sec.accent}; border-radius:10px; padding:10px 11px; margin-bottom:10px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
<label style="display:inline-flex; align-items:center; gap:7px; cursor:pointer;">
<input type="checkbox" ${allSecChecked ? 'checked' : ''} onchange="toggleCombinedSectionSelectAll('${escSec}', this.checked)" style="width:16px; height:16px; accent-color:var(--brand-teal);">
<span style="font-size:11.5px; font-weight:900; color:${sec.accent}; text-transform:uppercase; letter-spacing:0.04em;">${sec.label} (${secItems.length})</span>
${secNewPill}
</label>
<div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
<span style="font-size:9.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.05em;">Order Qty · Mark Status</span>
<button type="button" onclick="copyCombinedSelectedOrGroup('${escSec}')" style="padding:4px 9px; border-radius:7px; font-size:10.5px; font-weight:800; cursor:pointer; background:rgba(32,227,178,0.10); border:1px solid rgba(32,227,178,0.45); color:var(--brand-teal);">📋 Copy Group</button>
</div>
</div>
${rowsHtml}
</div>`;
});

if (!needsGroupsHtml) {
needsGroupsHtml = `<div style="font-size:12.5px; color:var(--green-zone); padding:13px; background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.35); border-radius:9px; text-align:center; font-weight:800;">✓ All staff requests have been ordered — nothing waiting to be placed.</div>`;
}

const copySelStyle = selCount > 0
? 'background:rgba(32,227,178,0.20); border:1.5px solid var(--brand-teal); color:var(--brand-teal); font-weight:800;'
: 'background:rgba(32,227,178,0.07); border:1px solid rgba(32,227,178,0.4); color:var(--brand-teal); font-weight:700; opacity:0.8;';

const emailSelStyle = selCount > 0
? 'background:#0284C7; border:1.5px solid #38BDF8; color:#FFFFFF; font-weight:800; box-shadow:0 2px 8px rgba(2,132,199,0.35);'
: 'background:rgba(56,189,248,0.09); border:1px solid rgba(56,189,248,0.45); color:#38BDF8; font-weight:700; opacity:0.85;';

const bulkBarHtml = needsItems.length > 0 ? `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:9px 11px; background:${selCount > 0 ? 'rgba(32,227,178,0.08)' : 'var(--bg-dark)'}; border:1.5px solid ${selCount > 0 ? 'var(--brand-teal)' : 'var(--card-border)'}; border-radius:10px; margin-bottom:10px;">
<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
<strong style="font-size:12px; color:${selCount > 0 ? 'var(--brand-teal)' : 'var(--text-secondary)'};">${selCount} selected</strong>
<button type="button" onclick="toggleCombinedSectionSelectAll('all', true)" class="co-subtle-toggle-btn" style="padding:4px 8px; font-size:10.5px;">Select All</button>
${selCount > 0 ? `<button type="button" onclick="toggleCombinedSectionSelectAll('all', false)" class="co-subtle-toggle-btn" style="padding:4px 8px; font-size:10.5px;">Clear</button>` : ''}
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
<button type="button" onclick="copyCombinedSelectedOrGroup('__selected__')" style="padding:6px 10px; border-radius:8px; font-size:11px; cursor:pointer; ${copySelStyle}">📋 Copy Selected</button>
<button type="button" onclick="openManualEmailModalForSelectedCombined()" style="padding:6px 11px; border-radius:8px; font-size:11px; cursor:pointer; ${emailSelStyle}">✉ Email Selected…</button>
<button type="button" onclick="applyBulkActionToSelectedCombined('supplier')" style="padding:6px 10px; border-radius:8px; font-size:11px; cursor:pointer; background:rgba(56,189,248,0.12); border:1px solid rgba(56,189,248,0.5); color:#38BDF8; font-weight:800;">✓ Ordered</button>
<button type="button" onclick="applyBulkActionToSelectedCombined('self_buy')" style="padding:6px 10px; border-radius:8px; font-size:11px; cursor:pointer; background:rgba(168,85,247,0.12); border:1px solid rgba(168,85,247,0.5); color:#C084FC; font-weight:800;">🛒 Buy Myself</button>
</div>
</div>` : '';

const newTopBannerPill = newCount > 0
? `<span style="display:inline-flex; align-items:center; gap:5px; font-size:11px; font-weight:900; color:#FFFFFF; background:#E11D48; padding:2px 9px; border-radius:999px; box-shadow:0 2px 8px rgba(225,29,72,0.45);">● ${newCount} New Since Last Visit</span>
<button type="button" onclick="markOrdersPageNewIndicatorsSeen()" style="padding:2px 8px; border-radius:999px; font-size:10.5px; font-weight:800; cursor:pointer; background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.25); color:var(--text-secondary);">✓ Mark Seen</button>`
: '';

const stage1CardHtml = `<div class="history-card" style="padding:14px 15px; margin-bottom:0; background:linear-gradient(180deg, rgba(245,158,11,0.06) 0%, var(--card-bg) 72px); border:1.5px solid ${needsItems.length > 0 ? 'rgba(245,158,11,0.48)' : 'rgba(16,185,129,0.40)'}; border-top:4px solid ${needsItems.length > 0 ? 'var(--amber-zone)' : 'var(--green-zone)'}; border-radius:14px;">
<div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
<div>
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:7px;">
<span style="font-size:9.5px; font-weight:900; color:#0F172A; background:${needsItems.length > 0 ? 'var(--amber-zone)' : 'var(--green-zone)'}; padding:2px 7px; border-radius:6px; letter-spacing:0.05em;">STEP 1 · TO ORDER</span>
<span style="font-size:15px; font-weight:900; color:var(--text-main);">Current Orders to Place</span>
<span style="font-size:10.5px; font-weight:800; color:${needsItems.length > 0 ? 'var(--amber-zone)' : 'var(--green-zone)'}; background:${needsItems.length > 0 ? 'rgba(245,158,11,0.14)' : 'rgba(16,185,129,0.14)'}; border:1px solid ${needsItems.length > 0 ? 'rgba(245,158,11,0.45)' : 'rgba(16,185,129,0.45)'}; padding:1px 8px; border-radius:999px;">${needsItems.length} Left to Order</span>
${newTopBannerPill}
<span style="font-size:9.5px; font-weight:800; color:var(--text-muted); background:var(--bg-layer-2); border:1px solid var(--card-border); padding:1px 6px; border-radius:999px;">v168</span>
</div>
<div style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">Click any quantity to type directly, or tap <strong style="color:var(--brand-teal);">🔗 Link to Auphan</strong> on any row to wire up automatic delivery tracking.</div>
</div>
</div>
${bulkBarHtml}
${needsItems.length > 0 ? `<div style="display:flex; gap:5px; flex-wrap:wrap; margin-bottom:10px;">${filterPills}</div>` : ''}
${needsGroupsHtml}
</div>`;

// ---- STAGE 2: ORDERED — AWAITING DELIVERY (DISTINCT COOL NAVY/BLUE CONTAINER + AUPHAN CONFIRMATION) ----
let awaitingGroupsHtml = '';
if (awaitingItems.length > 0) {
sectionsMeta.forEach(sec => {
const secItems = awaitingItems.filter(x => x.section === sec.key);
if (secItems.length === 0) return;

const rowsHtml = secItems.map(it => {
const rawLbl = (typeof tItem === 'function') ? tItem(it.name) : it.name;
const cleanLbl = String(rawLbl || '').replace(/\s*\[[^\]]+\]/g, '').trim();
const isAuphanRec = it.effectiveStatus === 'auphan_received';
const isShort = it.effectiveStatus === 'short';
const isSelfBuy = it.effectiveStatus === 'self_buy';
const escNk = String(it.normKey || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const escRawName = String(it.name || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const aInfo = it.auphanMatchedInfo || null;
const linkPillHtml = buildInlineAuphanLinkPillHtml(it);

const leftAccent = isAuphanRec ? 'var(--green-zone)' : (isShort ? 'var(--red-zone)' : (isSelfBuy ? '#A855F7' : '#38BDF8'));
const rowBg = isAuphanRec ? 'rgba(16,185,129,0.09)' : (isShort ? 'rgba(239,68,68,0.07)' : 'var(--bg-dark)');
const rowBorder = isAuphanRec ? 'rgba(16,185,129,0.55)' : (isShort ? 'rgba(239,68,68,0.50)' : 'var(--card-border)');

const superTag = it.isSupermarket
? `<span style="font-size:10px; color:var(--text-muted); border:1px solid var(--card-border); padding:0px 6px; border-radius:999px;">Supermarket · Persia Foods</span>`
: '';

const statusTitleBadge = isAuphanRec
? `<span style="font-size:10px; font-weight:900; color:#0F172A; background:var(--green-zone); padding:1px 7px; border-radius:999px;">✓ Auphan Received</span>`
: (isShort
? `<span style="font-size:10px; font-weight:900; color:#FFFFFF; background:var(--red-zone); padding:1px 7px; border-radius:999px;">⚠ Partial / Short</span>`
: '');

const auphanDetailLine = aInfo
? `<span style="color:${isAuphanRec ? 'var(--green-zone)' : 'var(--amber-zone)'}; font-weight:700;">Auphan POS: ${escapeCashOutHtml(aInfo.auphanProduct || '')} · ${aInfo.rawQty} ${escapeCashOutHtml(aInfo.auphanUnit || 'u')}${Number(aInfo.divisor) > 1 ? ` (÷ ${aInfo.divisor} = ${aInfo.effQty})` : ''}${aInfo.receiveDate ? ' · ' + escapeCashOutHtml(aInfo.receiveDate) : ''}</span>`
: '';

const qtyChangedNote = (Math.abs(Number(it.orderedTotalQty || 0) - Number(it.requestedTotalQty || 0)) > 0.01)
? `Requested ${it.requestedTotalQty} → Ordered ${it.orderedTotalQty} ${it.unit}`
: '';

const shortSubNote = isShort
? `<span style="color:var(--red-zone); font-weight:700;">${it.receivedTotalQty}/${it.orderedTotalQty} arrived · ${it.qty} ${escapeCashOutHtml(it.unit)} short</span>`
: '';

const subLineParts = [
auphanDetailLine,
shortSubNote,
qtyChangedNote ? escapeCashOutHtml(qtyChangedNote) : '',
escapeCashOutHtml(it.sources.join(' + '))
].filter(Boolean);

let rightControlsHtml = '';
if (isAuphanRec) {
rightControlsHtml = `
<span style="display:inline-flex; align-items:center; gap:5px; padding:5px 10px; border-radius:8px; background:rgba(16,185,129,0.16); border:1px solid rgba(16,185,129,0.55); color:var(--green-zone); font-size:12px; font-weight:900; white-space:nowrap;">✓ ${it.orderedTotalQty}/${it.orderedTotalQty} ${escapeCashOutHtml(it.unit)}</span>
<button type="button" onclick="openShortDeliveryModalForItem('${escNk}')" title="Actual physical count was short" style="padding:5px 8px; border-radius:7px; font-size:10.5px; font-weight:700; cursor:pointer; background:rgba(245,158,11,0.10); border:1px solid rgba(245,158,11,0.45); color:var(--amber-zone);">Partial?</button>
<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'confirm_auphan', false)" title="Confirm delivery &amp; move to Delivered History" style="padding:6px 12px; border-radius:7px; font-size:11.5px; font-weight:900; cursor:pointer; background:var(--green-zone); border:none; color:#0F172A; box-shadow:0 2px 8px rgba(16,185,129,0.35);">✓ Confirm &amp; Clear</button>
`;
} else if (isShort) {
const fixRatioBtn = it.auphanLink
? `<button type="button" onclick="openAuphanRatioFixModal('${escNk}', '${escRawName}')" title="Adjust pack/case conversion ratio (e.g. 20/case) and recalculate immediately" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:rgba(32,227,178,0.14); border:1px solid rgba(32,227,178,0.55); color:var(--brand-teal);">⚙ Fix Ratio</button>`
: '';
rightControlsHtml = `
<span style="display:inline-flex; align-items:center; gap:5px; padding:5px 10px; border-radius:8px; background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.5); color:var(--red-zone); font-size:12px; font-weight:900; white-space:nowrap;">⚠ ${it.qty} ${escapeCashOutHtml(it.unit)} short</span>
${fixRatioBtn}
<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'reorder_short', false)" title="Move missing ${it.qty} ${escapeCashOutHtml(it.unit)} back up to Needs Order to email supplier" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:rgba(245,158,11,0.18); border:1.5px solid var(--amber-zone); color:var(--amber-zone);">+ Re-Order ${it.qty}</button>
<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'accept_short_close', false)" title="Accept partial quantity as final &amp; clear to Delivered History" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:rgba(148,163,184,0.14); border:1px solid rgba(148,163,184,0.45); color:var(--text-main);">✓ Accept &amp; Clear</button>
<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'received', false)" title="Full ordered amount arrived" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:rgba(16,185,129,0.16); border:1px solid rgba(16,185,129,0.6); color:var(--green-zone);">✓ Rest Arrived</button>
`;
} else {
const lockedQtyBadge = `<span title="Ordered quantity locked — click ✓ Ordered / ✓ Buying to unlock &amp; edit" style="display:inline-flex; align-items:center; gap:5px; padding:5px 10px; border-radius:8px; background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-main); font-size:12.5px; font-weight:900; white-space:nowrap;">${it.qty} <span style="font-weight:700; color:var(--text-secondary);">${escapeCashOutHtml(it.unit)}</span></span>`;
const statusActionBtn = isSelfBuy
? `<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'clear_status', true)" title="Click to move back to Needs Order (unlocks qty)" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:#7C3AED; border:1.5px solid #C084FC; color:#FFFFFF; box-shadow:0 2px 6px rgba(124,58,237,0.3);">✓ Buying</button>`
: `<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'clear_status', true)" title="Click to move back to Needs Order (unlocks qty)" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:#0284C7; border:1.5px solid #38BDF8; color:#FFFFFF; box-shadow:0 2px 6px rgba(2,132,199,0.3);">✓ Ordered</button>`;
rightControlsHtml = `
${lockedQtyBadge}
${statusActionBtn}
<span style="width:1px; height:18px; background:var(--card-border); margin:0 2px;"></span>
<button type="button" onclick="openShortDeliveryModalForItem('${escNk}')" title="Only part of the order arrived — click to enter how many arrived" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:700; cursor:pointer; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.52); color:var(--amber-zone);">Partial / Short</button>
<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'received', false)" title="Full ordered amount arrived" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:rgba(16,185,129,0.16); border:1px solid rgba(16,185,129,0.6); color:var(--green-zone);">✓ All Delivered</button>
`;
}

return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:9px 11px; background:${rowBg}; border:1px solid ${rowBorder}; border-left:4px solid ${leftAccent}; border-radius:9px; margin-bottom:7px;">
<div style="min-width:190px; flex:1;">
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
<strong style="font-size:13.5px; color:var(--text-main);">${escapeCashOutHtml(cleanLbl)}</strong>
${statusTitleBadge}
${typeof ksBuildDeliveryDatePillHtml === 'function' ? ksBuildDeliveryDatePillHtml(it.requestedDeliveryDates || (it.requestedDeliveryDate ? [it.requestedDeliveryDate] : [])) : ''}
${superTag}
${linkPillHtml}
</div>
<div style="font-size:10.5px; color:var(--text-muted); margin-top:3px; line-height:1.4;">${subLineParts.join(' · ')}</div>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
${rightControlsHtml}
</div>
</div>`;
}).join('');

awaitingGroupsHtml += `<div style="background:rgba(15,23,42,0.55); border:1px solid rgba(56,189,248,0.22); border-left:3.5px solid ${sec.accent}; border-radius:10px; padding:10px 11px; margin-bottom:10px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:7px;">
<span style="font-size:11.5px; font-weight:900; color:${sec.accent}; text-transform:uppercase; letter-spacing:0.04em;">${sec.label} (${secItems.length})</span>
<div style="display:inline-flex; align-items:center; gap:10px; font-size:9.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.05em;">
<span>Ordered Qty</span>
<span>·</span>
<span style="color:#38BDF8;">Order Status</span>
<span>·</span>
<span style="color:var(--green-zone);">Receive / Confirm</span>
</div>
</div>
${rowsHtml}
</div>`;
});
}

const stageDividerHtml = awaitingItems.length > 0
? `<div style="display:flex; align-items:center; gap:12px; margin:20px 0 16px;">
<div style="flex:1; height:1px; background:linear-gradient(90deg, transparent, rgba(56,189,248,0.55));"></div>
<span style="font-size:10.5px; font-weight:900; color:#38BDF8; letter-spacing:0.09em; text-transform:uppercase; padding:4px 12px; border-radius:999px; background:rgba(14,165,233,0.12); border:1px solid rgba(56,189,248,0.40); white-space:nowrap;">▼ Already Ordered · Tracking Deliveries ▼</span>
<div style="flex:1; height:1px; background:linear-gradient(90deg, rgba(56,189,248,0.55), transparent);"></div>
</div>`
: '';

const lastSyncTxt = (typeof auphanConfig === 'object' && auphanConfig && auphanConfig.lastSync) ? auphanConfig.lastSync : 'Auto-sync ready';

const stage2CardHtml = awaitingItems.length > 0 ? `${stageDividerHtml}<div class="history-card" style="padding:15px 16px; margin-bottom:0; background:linear-gradient(180deg, rgba(14,165,233,0.10) 0%, rgba(15,23,42,0.78) 95px); border:1.5px solid rgba(56,189,248,0.55); border-top:4px solid #38BDF8; border-radius:14px; box-shadow:0 6px 20px rgba(2,132,199,0.12);">
<div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:10px; margin-bottom:11px;">
<div>
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:7px;">
<span style="font-size:9.5px; font-weight:900; color:#0F172A; background:#38BDF8; padding:2px 7px; border-radius:6px; letter-spacing:0.05em;">STEP 2 · ON THE WAY</span>
<span style="font-size:15px; font-weight:900; color:var(--text-main);">Ordered — Awaiting Delivery</span>
<span style="font-size:10.5px; font-weight:800; color:#38BDF8; background:rgba(56,189,248,0.15); border:1px solid rgba(56,189,248,0.45); padding:1px 8px; border-radius:999px;">${awaitingItems.length} Active</span>
${auphanRecCount > 0 ? `<span style="font-size:10.5px; font-weight:900; color:#0F172A; background:var(--green-zone); padding:1px 9px; border-radius:999px;">✓ ${auphanRecCount} Auphan Received</span>` : ''}
${built.shortCount > 0 ? `<span style="font-size:10.5px; font-weight:800; color:var(--red-zone); background:rgba(239,68,68,0.14); border:1px solid rgba(239,68,68,0.45); padding:1px 8px; border-radius:999px;">⚠ ${built.shortCount} Short</span>` : ''}
</div>
<div style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">Items received in Auphan stay highlighted in <strong style="color:var(--green-zone);">green</strong> here until you confirm &amp; clear them. Tap <strong style="color:var(--brand-teal);">🔗 Link to Auphan</strong> on any unlinked item to connect it right away.</div>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
<span id="hist-stage2-auphan-status" style="font-size:10.5px; font-weight:700; color:var(--text-muted); padding:4px 8px; border-radius:7px; background:rgba(15,23,42,0.65); border:1px solid var(--card-border);">${escapeCashOutHtml(lastSyncTxt)}</span>
<button type="button" onclick="pullReceivingFromAuphanAPI(14, false)" style="padding:5px 10px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer; background:rgba(32,227,178,0.12); border:1px solid var(--brand-teal); color:var(--brand-teal);">↻ Sync Auphan</button>
${auphanRecCount > 0 ? `<button type="button" onclick="confirmAllAuphanReceivedItems()" style="padding:6px 12px; border-radius:8px; font-size:11.5px; font-weight:900; cursor:pointer; background:var(--green-zone); border:none; color:#0F172A; box-shadow:0 2px 8px rgba(16,185,129,0.35);">✓ Confirm &amp; Clear All Received (${auphanRecCount})</button>` : ''}
</div>
</div>
${awaitingGroupsHtml}
</div>` : '';

box.innerHTML = stage1CardHtml + stage2CardHtml;
}

function formatHistDateTimeCompact(dateKey, fallbackMs, timeStr) {
let dObj = null;
if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(String(dateKey))) {
const p = String(dateKey).split('-');
dObj = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12, 0, 0);
} else if (Number(fallbackMs) > 0) {
dObj = new Date(Number(fallbackMs));
}
let datePart = '';
if (dObj && !isNaN(dObj.getTime())) {
const key = `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}-${String(dObj.getDate()).padStart(2, '0')}`;
const todayKey = (typeof getLocalDateKey === 'function') ? getLocalDateKey() : '';
const yObj = new Date();
yObj.setDate(yObj.getDate() - 1);
const yestKey = (typeof getLocalDateKey === 'function') ? getLocalDateKey(yObj) : '';
const nice = dObj.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
if (key === todayKey) datePart = `Today (${nice})`;
else if (key === yestKey) datePart = `Yesterday (${nice})`;
else datePart = nice;
}
const tPart = String(timeStr || '').trim() || (dObj && Number(fallbackMs) > 0 ? dObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
if (datePart && tPart) return `${datePart} · ${tPart}`;
return datePart || tPart || '—';
}

function renderUnifiedOrderHistoryLowerDrawers() {
const container = document.getElementById('history-list-container');
if (!container) return;
const sessions = Array.isArray(sessionHistory) ? sessionHistory : [];
if (sessions.length === 0) {
container.innerHTML = `<div style="color:var(--text-muted); text-align:center; padding:18px; font-size:12.5px;">No orders or counts have been logged yet.</div>`;
return;
}

const deliveredEntries = [];
const activeStaffEntries = [];

[...sessions].reverse().forEach((sess, revIdx) => {
const realIdx = sessions.length - 1 - revIdx;
if (!sess) return;
const hasItems = sess.items && Object.keys(sess.items).length > 0;
const st = String(sess.orderStatus || (hasItems ? 'requested' : 'synced'));
if (!hasItems || st === 'received' || st === 'synced' || st === 'cancelled') {
deliveredEntries.push({ sess, realIdx, hasItems, st });
} else {
activeStaffEntries.push({ sess, realIdx, hasItems, st });
}
});

let outHtml = '';

// ---- DRAWER 1: DELIVERED & PAST ORDERS (FULL ORDERED + DELIVERED DATES) ----
if (deliveredEntries.length > 0) {
const dId = 'hist-delivered-drawer';
const isOpen = Boolean(_histOpenDrawerState[dId]);
const rowsHtml = deliveredEntries.map(({ sess, realIdx, hasItems, st }) => {
const rowId = 'hist-del-row-' + realIdx;
const delivMs = (typeof parseAuphanReceiveDateMs === 'function' && sess.receivedDate)
  ? parseAuphanReceiveDateMs(sess.receivedDate)
  : Number(sess.updatedAt || sess.createdAt || 0);
const isOlderThanOneDay = (st === 'received') && (
  (delivMs > 0 && (Date.now() - delivMs) >= (24 * 60 * 60 * 1000)) ||
  (sess.receivedDate && String(sess.receivedDate) < getLocalDateKey())
);
const rowOpen = isOlderThanOneDay ? false : Boolean(_histOpenDrawerState[rowId]);
const keys = hasItems ? Object.keys(sess.items) : [];
const tagLbl = st === 'cancelled' ? '✕ Cancelled' : (!hasItems || st === 'synced' ? '✓ Count Synced' : '✓ Delivered');
const tagCol = st === 'cancelled' ? 'var(--red-zone)' : (!hasItems || st === 'synced' ? 'var(--brand-teal)' : 'var(--green-zone)');
const orderedWhen = formatHistDateTimeCompact(sess.dateKey, sess.createdAt, sess.time);
const deliveredWhen = (st === 'received')
? formatHistDateTimeCompact(sess.receivedDate, sess.updatedAt || sess.createdAt, sess.receivedAt || '')
: orderedWhen;
const viaBadge = (st === 'received' && sess.receivedBy)
? ` <span style="font-size:10px; color:var(--text-muted); font-weight:600;">(${escapeCashOutHtml(sess.receivedBy)})</span>`
: '';

const itemLinesHtml = keys.length === 0
? `<div style="font-size:11.5px; color:var(--text-muted); padding:4px 0;">Stock count synced (no restock items)</div>`
: keys.map(k => {
const it = sess.items[k] || {};
const cleanLbl = String((typeof tItem === 'function' ? tItem(k) : k) || '').replace(/\s*\[[^\]]+\]/g, '').trim();
const recTxt = it.shortClosed ? `${it.actualReceivedQty || 0}/${it.orderedQty || it.qty} arrived (closed)` : `${it.qty} ${it.unit || ''}`;
const auphanSub = (it.auphanMatchedInfo && it.auphanMatchedInfo.auphanProduct)
? `<div style="font-size:10px; color:var(--brand-teal); margin-top:1px;">via Auphan: ${escapeCashOutHtml(it.auphanMatchedInfo.auphanProduct)} · ${it.auphanMatchedInfo.rawQty} ${escapeCashOutHtml(it.auphanMatchedInfo.auphanUnit || 'u')}${it.auphanMatchedInfo.receiveDate ? ' · ' + escapeCashOutHtml(it.auphanMatchedInfo.receiveDate) : ''}</div>`
: '';
return `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:5px 8px; background:var(--bg-dark); border:1px solid var(--card-border); border-left:3px solid ${tagCol}; border-radius:7px; margin-bottom:5px; font-size:12px;">
<div><span style="color:var(--text-main); font-weight:700;">${escapeCashOutHtml(cleanLbl)}</span>${auphanSub}</div>
<span style="color:${tagCol}; font-weight:800; font-size:11.5px; white-space:nowrap;">${escapeCashOutHtml(recTxt)}</span>
</div>`;
}).join('');

return `<div style="border-top:1px solid var(--separator-color); padding:8px 0;">
<div onclick="togglePersistentHistDrawer('${rowId}', '${rowId}-body', '${rowId}-chev')" style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:6px; cursor:pointer; font-size:12px; color:var(--text-secondary);">
<div style="min-width:180px; flex:1;">
<div><strong>#${realIdx + 1}</strong> ${escapeCashOutHtml(sess.type || 'Order')} · ${escapeCashOutHtml(sess.staff || 'Staff')} · ${keys.length > 0 ? (keys.length + ' item' + (keys.length === 1 ? '' : 's')) : 'Count'}</div>
<div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">Ordered: <strong>${escapeCashOutHtml(orderedWhen)}</strong></div>
</div>
<div style="font-size:11px; color:${tagCol}; font-weight:700; flex-shrink:0; text-align:right;">
<span>${tagLbl} · ${escapeCashOutHtml(deliveredWhen)}</span>${viaBadge} <span id="${rowId}-chev">${rowOpen ? '▲' : '▾'}</span>
</div>
</div>
<div id="${rowId}-body" style="display:${rowOpen ? 'block' : 'none'}; margin-top:7px;">
${itemLinesHtml}
${sess.notes ? `<div style="font-size:11px; color:var(--text-muted); margin-top:4px;"><strong>Note:</strong> ${escapeCashOutHtml(sess.notes)}</div>` : ''}
</div>
</div>`;
}).join('');

outHtml += `<div id="${dId}" style="background:var(--card-bg); border:1px solid var(--card-border); border-left:3.5px solid var(--green-zone); border-radius:12px; padding:10px 13px; margin-bottom:10px;">
<button type="button" onclick="togglePersistentHistDrawer('${dId}', '${dId}-body', '${dId}-chev')" style="width:100%; background:none; border:none; padding:0; display:flex; justify-content:space-between; align-items:center; cursor:pointer; color:var(--text-main); font-size:12.5px; font-weight:800;">
<span><span style="color:var(--green-zone);">✓</span> Delivered &amp; Past Orders (${deliveredEntries.length})</span>
<span id="${dId}-chev" style="color:var(--text-muted);">${isOpen ? '▲' : '▾'}</span>
</button>
<div id="${dId}-body" style="display:${isOpen ? 'block' : 'none'}; margin-top:8px;">${rowsHtml}</div>
</div>`;
}

// ---- DRAWER 2: ORIGINAL STAFF REQUESTS (BY PERSON) — SAME CLEAN ALIGNED-RIGHT LAYOUT ----
if (activeStaffEntries.length > 0) {
const sId = 'hist-staff-submissions-drawer';
const isOpen = Boolean(_histOpenDrawerState[sId]);
const subCardsHtml = activeStaffEntries.map(({ sess, realIdx, st }) => {
const rowId = 'hist-sub-row-' + realIdx;
const rowOpen = Boolean(_histOpenDrawerState[rowId]);
const keys = Object.keys(sess.items || {});
const stCol = st === 'ordered' ? '#38BDF8' : (st === 'partial' ? 'var(--red-zone)' : 'var(--amber-zone)');
const stLbl = st === 'ordered' ? '✓ Ordered' : (st === 'partial_ordered' ? '● Part Ordered' : (st === 'partial' ? '⚠ Short' : '● Needs Order'));

const itemRowsHtml = keys.map(k => {
const it = sess.items[k] || {};
const cleanLbl = String((typeof tItem === 'function' ? tItem(k) : k) || '').replace(/\s*\[[^\]]+\]/g, '').trim();
const nk = normalizeCombinedOrderKey(k);
const escNk = String(nk || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const recQty = Number(it.receivedQty || 0);
const ordQty = Number(it.qty || 0);
const isDone = recQty >= ordQty;
const isShort = !isDone && (it.itemStatus === 'short' || it.missingAfterDelivery);
const isSelf = !isDone && it.itemStatus === 'self_buy';
const isOrd = !isDone && !isSelf && (it.itemStatus === 'ordered' || st === 'ordered');
const leftCol = isDone ? 'var(--green-zone)' : (isShort ? 'var(--red-zone)' : (isSelf ? '#A855F7' : (isOrd ? '#38BDF8' : 'var(--amber-zone)')));

let rightBtnsHtml = '';
if (isDone) {
rightBtnsHtml = `<span style="font-size:11px; font-weight:800; color:var(--green-zone); padding:4px 9px; border-radius:7px; background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.45);">✓ Delivered (${ordQty} ${escapeCashOutHtml(it.unit || '')})</span>`;
} else {
const qtyPill = `<span style="padding:4px 9px; border-radius:7px; background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-main); font-size:11.5px; font-weight:800; white-space:nowrap;">${Math.round((ordQty - recQty) * 100) / 100} ${escapeCashOutHtml(it.unit || '')}</span>`;
const ordBtn = isOrd
? `<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'clear_status', true)" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:#0284C7; border:1.5px solid #38BDF8; color:#FFFFFF;">✓ Ordered</button>`
: `<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'supplier', false)" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:700; cursor:pointer; background:rgba(56,189,248,0.12); border:1px solid rgba(56,189,248,0.5); color:#38BDF8;">Ordered</button>`;
const selfBtn = isSelf
? `<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'clear_status', true)" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:#7C3AED; border:1.5px solid #C084FC; color:#FFFFFF;">✓ Buying</button>`
: `<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'self_buy', false)" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:700; cursor:pointer; background:rgba(168,85,247,0.12); border:1px solid rgba(168,85,247,0.5); color:#C084FC;">Self</button>`;
const shortBtn = `<button type="button" onclick="openShortDeliveryModalForItem('${escNk}')" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:700; cursor:pointer; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.5); color:var(--amber-zone);">Partial / Short</button>`;
const delBtn = `<button type="button" onclick="applyActionToCombinedItems(['${escNk}'], 'received', false)" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:rgba(16,185,129,0.16); border:1px solid rgba(16,185,129,0.58); color:var(--green-zone);">✓ All Delivered</button>`;
rightBtnsHtml = `${qtyPill}${ordBtn}${selfBtn}${shortBtn}${delBtn}`;
}

return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 10px; background:var(--bg-dark); border:1px solid var(--card-border); border-left:3.5px solid ${leftCol}; border-radius:8px; margin-bottom:6px;">
<div style="min-width:160px; flex:1;">
<strong style="font-size:13px; color:var(--text-main);">${escapeCashOutHtml(cleanLbl)}</strong>
${isShort ? `<div style="font-size:10.5px; color:var(--red-zone); font-weight:700;">${recQty}/${ordQty} arrived · Short</div>` : ''}
</div>
<div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
${rightBtnsHtml}
</div>
</div>`;
}).join('');

const hasUnorderedInSess = keys.some(k => {
const it = sess.items[k] || {};
return Number(it.receivedQty || 0) < Number(it.qty || 0) && it.itemStatus !== 'ordered' && it.itemStatus !== 'self_buy' && st !== 'ordered';
});

return `<div style="border-top:1px solid var(--separator-color); padding:8px 0;">
<div onclick="togglePersistentHistDrawer('${rowId}', '${rowId}-body', '${rowId}-chev')" style="display:flex; justify-content:space-between; align-items:center; gap:8px; cursor:pointer; font-size:12px;">
<span style="color:var(--text-main); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"><strong>#${realIdx + 1} ${escapeCashOutHtml(sess.type || 'Order')}</strong> · <span style="color:var(--text-secondary);">${escapeCashOutHtml(sess.staff || 'Staff')}</span> · ${keys.length} item${keys.length === 1 ? '' : 's'}</span>
<span style="font-size:11px; color:${stCol}; font-weight:800; flex-shrink:0;">${stLbl} · ${escapeCashOutHtml(sess.time || '')} <span id="${rowId}-chev">${rowOpen ? '▲' : '▾'}</span></span>
</div>
<div id="${rowId}-body" style="display:${rowOpen ? 'block' : 'none'}; margin-top:8px; padding:8px 9px; background:var(--bg-layer-2); border:1px solid var(--card-border); border-radius:10px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:7px;">
<span style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Submitted by ${escapeCashOutHtml(sess.staff || 'Staff')} (${escapeCashOutHtml(sess.time || '')})</span>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
${hasUnorderedInSess ? `<button type="button" onclick="applyActionToWholeStaffSession(${realIdx}, 'supplier')" style="padding:4px 9px; border-radius:7px; font-size:10.5px; font-weight:800; cursor:pointer; background:rgba(56,189,248,0.14); border:1px solid rgba(56,189,248,0.52); color:#38BDF8;">✓ Mark Whole Request Ordered</button>` : ''}
<button type="button" onclick="applyActionToWholeStaffSession(${realIdx}, 'received')" style="padding:4px 9px; border-radius:7px; font-size:10.5px; font-weight:800; cursor:pointer; background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.52); color:var(--green-zone);">✓ Mark All Delivered</button>
</div>
</div>
${itemRowsHtml}
${sess.notes ? `<div style="font-size:11px; color:var(--text-muted); margin-top:4px;"><strong>Staff Note:</strong> ${escapeCashOutHtml(sess.notes)}</div>` : ''}
</div>
</div>`;
}).join('');

outHtml += `<div id="${sId}" style="background:var(--card-bg); border:1px solid var(--card-border); border-left:3.5px solid #38BDF8; border-radius:12px; padding:10px 13px; margin-bottom:10px;">
<button type="button" onclick="togglePersistentHistDrawer('${sId}', '${sId}-body', '${sId}-chev')" style="width:100%; background:none; border:none; padding:0; display:flex; justify-content:space-between; align-items:center; gap:8px; cursor:pointer; color:var(--text-main); font-size:12.5px; font-weight:800; text-align:left;">
<span>📋 Original Staff Requests by Person (${activeStaffEntries.length}) <span style="font-weight:500; font-size:11px; color:var(--text-muted);">— Same active items tracked above, grouped by who submitted them</span></span>
<span id="${sId}-chev" style="color:var(--text-muted); flex-shrink:0;">${isOpen ? '▲' : '▾'}</span>
</button>
<div id="${sId}-body" style="display:${isOpen ? 'block' : 'none'}; margin-top:8px;">${subCardsHtml}</div>
</div>`;
}

container.innerHTML = outHtml || `<div style="color:var(--text-muted); text-align:center; padding:14px; font-size:12px;">All active items are shown above.</div>`;
}

(function initFohGarlicAndCombinedHistoryHooks() {
sanitizeDistributorConfigForFreshPoint();
ensureFohVeggiesGarlicHeadsInCatalog();

if (typeof applyStatePayloadToMemory === 'function' && !applyStatePayloadToMemory._v163Wrapped) {
const _origApply = applyStatePayloadToMemory;
applyStatePayloadToMemory = function() {
const r = _origApply.apply(this, arguments);
sanitizeDistributorConfigForFreshPoint();
ensureFohVeggiesGarlicHeadsInCatalog();
if (typeof migrateDefaultAvocadoCaseTo20 === 'function') migrateDefaultAvocadoCaseTo20();
return r;
};
applyStatePayloadToMemory._v163Wrapped = true;
}

if (typeof renderDepartmentOrderView === 'function' && !renderDepartmentOrderView._v163Wrapped) {
const _origDept = renderDepartmentOrderView;
renderDepartmentOrderView = function(deptKey) {
if (deptKey === 'foh-veggies') ensureFohVeggiesGarlicHeadsInCatalog();
return _origDept.apply(this, arguments);
};
renderDepartmentOrderView._v163Wrapped = true;
}

if (typeof renderCashierPersonalDashboard === 'function' && !renderCashierPersonalDashboard._v163Wrapped) {
const _origCashDash = renderCashierPersonalDashboard;
renderCashierPersonalDashboard = function() {
ensureFohVeggiesGarlicHeadsInCatalog();
return _origCashDash.apply(this, arguments);
};
renderCashierPersonalDashboard._v163Wrapped = true;
}

if (typeof renderHomeDashboard === 'function' && !renderHomeDashboard._v163Wrapped) {
const _origHomeDash = renderHomeDashboard;
renderHomeDashboard = function() {
sanitizeDistributorConfigForFreshPoint();
ensureFohVeggiesGarlicHeadsInCatalog();
return _origHomeDash.apply(this, arguments);
};
renderHomeDashboard._v163Wrapped = true;
}

if (typeof renderSplashDistributorDrafts === 'function' && !renderSplashDistributorDrafts._v163Wrapped) {
const _origSplashDrafts = renderSplashDistributorDrafts;
renderSplashDistributorDrafts = function() {
sanitizeDistributorConfigForFreshPoint();
const res = _origSplashDrafts.apply(this, arguments);
const descEl = document.getElementById('splash-silent-draft-desc');
if (descEl && /persia/i.test(descEl.innerHTML)) {
descEl.innerHTML = descEl.innerHTML
.replace(/Produce\s*\/\s*Persia\s*Foods/gi, 'Produce (FreshPoint)')
.replace(/Verduras\s*\/\s*Persia\s*Foods/gi, 'Verduras (FreshPoint)');
}
return res;
};
renderSplashDistributorDrafts._v163Wrapped = true;
}

if (typeof generateDistributorDrafts === 'function' && !generateDistributorDrafts._v163Wrapped) {
const _origGenDrafts = generateDistributorDrafts;
generateDistributorDrafts = function() {
sanitizeDistributorConfigForFreshPoint();
return _origGenDrafts.apply(this, arguments);
};
generateDistributorDrafts._v163Wrapped = true;
}

if (typeof renderHistoryView === 'function' && !renderHistoryView._v163Wrapped) {
renderHistoryView = function() {
renderCombinedOpenOrdersTopCard();
renderUnifiedOrderHistoryLowerDrawers();
};
renderHistoryView._v163Wrapped = true;
}

if (typeof switchView === 'function' && !switchView._v163Wrapped) {
const _origSwitch = switchView;
switchView = function(viewName) {
if (viewName === 'foh-veggies' || viewName === 'home') ensureFohVeggiesGarlicHeadsInCatalog();
if (viewName === 'settings') sanitizeDistributorConfigForFreshPoint();
if (viewName === 'history') {
onEnterOrdersHistoryView();
}
const res = _origSwitch.apply(this, arguments);
if (viewName === 'history') {
renderCombinedOpenOrdersTopCard();
renderUnifiedOrderHistoryLowerDrawers();
if (typeof maybeAutoSyncAuphanReceivingForOrders === 'function') {
maybeAutoSyncAuphanReceivingForOrders(false);
}
}
return res;
};
switchView._v163Wrapped = true;
}

if (typeof copyLastOrderToClipboard === 'function' && !copyLastOrderToClipboard._v163Wrapped) {
const _origCopyLast = copyLastOrderToClipboard;
copyLastOrderToClipboard = function() {
try {
const lastSess = (Array.isArray(sessionHistory) && sessionHistory.length > 0) ? sessionHistory[sessionHistory.length - 1] : null;
if (lastSess && lastSess.items && Object.keys(lastSess.items).length > 0) {
const list = Object.keys(lastSess.items).map(k => ({
name: k,
qty: lastSess.items[k].qty || 1,
unit: lastSess.items[k].unit || ''
}));
const cleanTxt = formatCleanOrderItemsOnlyText(list);
copyTextCleanToClipboard(cleanTxt, `Copied ${list.length} item(s) cleanly (products & quantities only).`);
const fb = document.getElementById('splash-copy-feedback');
if (fb) { fb.style.display = 'inline'; setTimeout(() => { fb.style.display = 'none'; }, 2400); }
return;
}
} catch (e) {}
return _origCopyLast.apply(this, arguments);
};
copyLastOrderToClipboard._v163Wrapped = true;
}
})();

// =========================================================================
// G) STANDALONE REQUEST COINS & NOTES WIDGET (DASHBOARD + DUPLICATE BANNER
//    + ADMIN BANK CHANGE PANEL) — v164
// =========================================================================
const CHANGE_REQUEST_CATALOG = [
{ denomId: '20',  label: '$20 Bills',    shortEs: 'Billetes $20',   group: 'notes', unitWord: 'pack',  unitPlural: 'packs',  unitDetail: '5×$20',  unitValue: 100, rollCount: 5,  autoResetQty: 4  },
{ denomId: '10',  label: '$10 Bills',    shortEs: 'Billetes $10',   group: 'notes', unitWord: 'pack',  unitPlural: 'packs',  unitDetail: '10×$10', unitValue: 100, rollCount: 10, autoResetQty: 8  },
{ denomId: '5',   label: '$5 Bills',     shortEs: 'Billetes $5',    group: 'notes', unitWord: 'pack',  unitPlural: 'packs',  unitDetail: '10×$5',  unitValue: 50,  rollCount: 10, autoResetQty: 8  },
{ denomId: '2',   label: '$2 Toonies',   shortEs: 'Monedas $2',     group: 'coins', unitWord: 'roll',  unitPlural: 'rolls',  unitDetail: '25×$2',  unitValue: 50,  rollCount: 25, autoResetQty: 20 },
{ denomId: '1',   label: '$1 Loonies',   shortEs: 'Monedas $1',     group: 'coins', unitWord: 'roll',  unitPlural: 'rolls',  unitDetail: '25×$1',  unitValue: 25,  rollCount: 25, autoResetQty: 20 },
{ denomId: '025', label: '25¢ Quarters', shortEs: 'Monedas 25¢',    group: 'coins', unitWord: 'roll',  unitPlural: 'rolls',  unitDetail: '40×25¢', unitValue: 10,  rollCount: 40, autoResetQty: 30 },
{ denomId: '010', label: '10¢ Dimes',    shortEs: 'Monedas 10¢',    group: 'coins', unitWord: 'roll',  unitPlural: 'rolls',  unitDetail: '50×10¢', unitValue: 5,   rollCount: 50, autoResetQty: 35 },
{ denomId: '005', label: '5¢ Nickels',   shortEs: 'Monedas 5¢',     group: 'coins', unitWord: 'roll',  unitPlural: 'rolls',  unitDetail: '40×5¢',  unitValue: 2,   rollCount: 40, autoResetQty: 30 }
];

(function injectV165CoinAlertStyles() {
if (document.getElementById('v165-coin-alert-styles')) return;
const st = document.createElement('style');
st.id = 'v165-coin-alert-styles';
st.textContent = `
.co-float-chip-clickable { cursor: pointer; transition: border-color 0.15s ease, background 0.15s ease; }
.co-float-chip-clickable:hover { border-color: var(--brand-teal); }
.co-float-chip-req {
  display: inline-flex; align-items: center; gap: 5px; cursor: pointer;
  background: rgba(245, 158, 11, 0.18) !important;
  border: 1.5px solid var(--amber-zone) !important;
  color: var(--text-main) !important;
}
.co-float-req-tag {
  font-size: 9.5px; font-weight: 900; padding: 1px 5px; border-radius: 999px;
  background: var(--amber-zone); color: #0B1220; letter-spacing: 0.03em;
}
.co-float-chip-low-hint {
  display: inline-flex; align-items: center; gap: 5px; cursor: pointer;
  background: rgba(245, 158, 11, 0.07) !important;
  border: 1px dashed rgba(245, 158, 11, 0.55) !important;
  color: var(--text-secondary) !important;
}
.co-float-low-tag {
  font-size: 9px; font-weight: 800; padding: 1px 5px; border-radius: 999px;
  background: rgba(245, 158, 11, 0.18); color: var(--amber-zone);
}
.co-float-chip-x {
  background: rgba(255,255,255,0.08); border: none; color: inherit;
  width: 18px; height: 18px; border-radius: 999px; font-size: 10px; font-weight: 900;
  display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 0;
}
.co-float-chip-x:hover { background: rgba(255,255,255,0.22); }
@keyframes coCoinPanelHighlight {
  0% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.7); }
  45% { box-shadow: 0 0 0 8px rgba(245, 158, 11, 0.28); }
  100% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0); }
}
.co-coin-panel-pulse { animation: coCoinPanelHighlight 1.25s ease-out; }
`;
document.head.appendChild(st);
})();

var _dashboardCoinsCardExpanded = false;
var _dashboardCoinsDraftQty = {}; // { [denomLabel]: qtyInt }
var _dashboardCoinsNoteDraft = '';

function getChangeCatalogItem(denomLabel) {
return CHANGE_REQUEST_CATALOG.find(x => x.label === denomLabel) || {
denomId: '',
label: denomLabel,
shortEs: denomLabel,
group: 'coins',
unitWord: 'roll',
unitPlural: 'rolls',
unitDetail: '',
unitValue: 0
};
}

function formatChangeReqAmountLabel(denomLabel, qty) {
const q = Math.max(1, Math.round(Number(qty || 1)));
const def = getChangeCatalogItem(denomLabel);
const isEs = (typeof currentLang !== 'undefined' && currentLang === 'es');
const uWord = def.group === 'notes'
? (isEs ? (q === 1 ? 'paquete' : 'paquetes') : (q === 1 ? 'pack' : 'packs'))
: (isEs ? (q === 1 ? 'rollo' : 'rollos') : (q === 1 ? 'roll' : 'rolls'));
const valTotal = def.unitValue > 0 ? (q * def.unitValue) : 0;
return valTotal > 0 ? `${q} ${uWord} ($${valTotal})` : `${q} ${uWord}`;
}

function formatChangeReqShortTag(rec) {
if (!rec) return '';
const q = Math.max(1, Number(rec.requestQty || 1));
const def = getChangeCatalogItem(rec.denomLabel);
const valStr = def.unitValue > 0 ? ` ($${q * def.unitValue})` : '';
return `${rec.denomLabel} ×${q}${valStr}`;
}

function getActiveChangeRequestsList() {
const orderIdx = {};
CHANGE_REQUEST_CATALOG.forEach((c, i) => { orderIdx[c.label] = i; });
const list = Object.values(cashOutActiveChangeRequests || []).filter(r => {
if (!r || r.status !== 'requested') return false;
if (r.requestedAt && (Date.now() - Number(r.requestedAt)) > (14 * 24 * 60 * 60 * 1000)) return false;
return true;
});
list.sort((a, b) => {
const ia = orderIdx[a.denomLabel] !== undefined ? orderIdx[a.denomLabel] : 99;
const ib = orderIdx[b.denomLabel] !== undefined ? orderIdx[b.denomLabel] : 99;
return ia - ib;
});
return list;
}

function computeActiveChangeRequestsTotalDollars(list) {
const arr = Array.isArray(list) ? list : getActiveChangeRequestsList();
return arr.reduce((sum, r) => {
const def = getChangeCatalogItem(r.denomLabel);
const q = Math.max(1, Number(r.requestQty || 1));
return sum + (def.unitValue > 0 ? (q * def.unitValue) : 0);
}, 0);
}

function ensureCashOutStep3IncludesBills() {
const pillsWrap = document.getElementById('co-change-pills');
if (!pillsWrap) return;
['$20 Bills', '$10 Bills'].forEach(lbl => {
if (!pillsWrap.querySelector(`button[data-denom="${lbl}"]`)) {
const btn = document.createElement('button');
btn.type = 'button';
btn.className = 'co-pill-toggle';
btn.setAttribute('data-denom', lbl);
btn.innerText = lbl;
btn.onclick = function() { toggleCashOutChangePill(this); };
pillsWrap.prepend(btn);
}
});
}

function dismissAlreadyRequestedChangeBanner() {
const el = document.querySelector('#top-toast-container [data-alert-id="dup-change-interactive"]');
if (el && el.parentNode) el.parentNode.removeChild(el);
}

function stepDupChangeBannerQty(delta) {
const inp = document.getElementById('dup-chg-qty-inp');
const prevEl = document.getElementById('dup-chg-qty-preview');
if (!inp) return;
const cur = Math.max(1, parseInt(inp.value, 10) || 1);
const next = Math.max(1, Math.min(20, cur + delta));
inp.value = String(next);
const denomLbl = inp.getAttribute('data-denom') || '';
if (prevEl && denomLbl) {
prevEl.innerText = formatChangeReqAmountLabel(denomLbl, next);
}
}

function updateActiveChangeRequestQty(encodedDenom, explicitNewQty, isAddingMore) {
const denomLabel = decodeURIComponent(encodedDenom);
const rec = getActiveChangeRequestObj(denomLabel);
if (!rec) {
dismissAlreadyRequestedChangeBanner();
return;
}
const inp = document.getElementById('dup-chg-qty-inp');
const oldQty = Math.max(1, Number(rec.requestQty || 1));
const newQty = explicitNewQty !== undefined && explicitNewQty !== null
? Math.max(1, Math.round(Number(explicitNewQty)))
: Math.max(1, Math.round(Number(inp ? inp.value : oldQty) || 1));

const who = currentLoggedInUser || 'Staff';
const now = Date.now();
rec.requestQty = newQty;
rec.updatedAt = now;
rec.lastEditedBy = who;
if (isAddingMore && rec.requestedBy && !String(rec.requestedBy).includes(who)) {
rec.requestedBy = `${rec.requestedBy} + ${who}`;
}
if (!cashOutChangeNeededDraft.includes(denomLabel)) {
cashOutChangeNeededDraft.push(denomLabel);
}

if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('cashout', 'change_request_qty_updated', `${denomLabel}: ${oldQty} -> ${newQty} (${formatChangeReqAmountLabel(denomLabel, newQty)})`, rec);
}
if (typeof triggerAdminNotificationAlert === 'function' && newQty > oldQty) {
triggerAdminNotificationAlert('cashout', {
title: `Bank Change Increased: ${denomLabel}`,
staff: who,
summary: `${denomLabel} updated from ${formatChangeReqAmountLabel(denomLabel, oldQty)} to ${formatChangeReqAmountLabel(denomLabel, newQty)}.`
});
}
saveSombrerosState(true);
dismissAlreadyRequestedChangeBanner();
refreshAllChangeRequestUIs();
showTopToast({
title: currentLang === 'es' ? '✓ Cantidad Actualizada' : '✓ Change Request Updated',
message: `${denomLabel} → ${formatChangeReqAmountLabel(denomLabel, newQty)}`,
variant: 'ordered',
durationMs: 2800
});
}

function cancelActiveChangeRequestFromBanner(encodedDenom, markRestocked) {
const denomLabel = decodeURIComponent(encodedDenom);
dismissAlreadyRequestedChangeBanner();
cancelChangeDenomRequest(denomLabel, Boolean(markRestocked));
refreshAllChangeRequestUIs();
}

function showAlreadyRequestedChangeBanner(denomLabel) {
const rec = getActiveChangeRequestObj(denomLabel);
if (!rec) return false;
const container = document.getElementById('top-toast-container');
if (!container) return false;
dismissAlreadyRequestedChangeBanner();

const isEs = (typeof currentLang !== 'undefined' && currentLang === 'es');
const curQty = Math.max(1, Number(rec.requestQty || 1));
const whenTxt = (typeof formatFriendlyRequestDay === 'function')
? formatFriendlyRequestDay(rec.requestedDate || '', rec.requestedTime || '')
: (rec.requestedDate || 'Today');
const encDenom = encodeURIComponent(denomLabel);
const amtLabel = formatChangeReqAmountLabel(denomLabel, curQty);
const isAdm = (typeof isAdminUser === 'function') && isAdminUser(currentLoggedInUser);

const card = document.createElement('div');
card.className = 'top-toast-card toast-amber';
card.setAttribute('data-alert-id', 'dup-change-interactive');
card.innerHTML = ''
+ '<div style="flex:1; min-width:0;">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:4px;">'
+ '<span style="font-size:11.5px; font-weight:900; text-transform:uppercase; letter-spacing:0.06em; color:var(--amber-zone);">' + (isEs ? '🪙 YA FUE SOLICITADO' : '🪙 ALREADY REQUESTED') + '</span>'
+ '<button type="button" class="top-toast-close" style="width:28px; height:28px; font-size:13px;" onclick="dismissAlreadyRequestedChangeBanner()" aria-label="Close">✕</button>'
+ '</div>'
+ '<div style="font-size:15px; font-weight:800; color:var(--text-main); margin-bottom:3px;">' + escapeCashOutHtml(denomLabel) + ' — <span id="dup-chg-qty-preview" style="color:var(--amber-zone);">' + escapeCashOutHtml(amtLabel) + '</span></div>'
+ '<div style="font-size:12px; color:var(--text-secondary); margin-bottom:5px; line-height:1.35;">'
+ (isEs ? 'Ya solicitado por ' : 'Already requested by ') + '<strong>' + escapeCashOutHtml(rec.requestedBy || 'Staff') + '</strong> · ' + escapeCashOutHtml(whenTxt)
+ (rec.note ? ('<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">Note: ' + escapeCashOutHtml(rec.note) + '</div>') : '')
+ '</div>'
+ '<div style="font-size:11.5px; color:var(--text-muted); margin-bottom:9px;">'
+ (isEs ? '¿Quieres aumentar la cantidad, dejarlo igual o cancelar la solicitud?' : 'Do you still want to request more, adjust the quantity, or keep it as is?')
+ '</div>'
+ '<div style="display:flex; align-items:center; flex-wrap:wrap; gap:7px;">'
+ '<div style="display:inline-flex; align-items:center; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:8px; overflow:hidden;">'
+ '<button type="button" onclick="stepDupChangeBannerQty(-1)" style="width:30px; height:32px; background:transparent; border:none; color:var(--text-main); font-size:16px; font-weight:800; cursor:pointer;">−</button>'
+ '<input type="number" id="dup-chg-qty-inp" data-denom="' + escapeCashOutHtml(denomLabel) + '" min="1" max="20" value="' + curQty + '" oninput="const p=document.getElementById(\'dup-chg-qty-preview\'); if(p) p.innerText=formatChangeReqAmountLabel(\'' + denomLabel.replace(/'/g, "\\'") + '\', this.value);" style="width:42px; height:32px; background:transparent; border:none; border-left:1px solid var(--card-border); border-right:1px solid var(--card-border); color:var(--text-main); text-align:center; font-size:13.5px; font-weight:800;">'
+ '<button type="button" onclick="stepDupChangeBannerQty(1)" style="width:30px; height:32px; background:transparent; border:none; color:var(--text-main); font-size:16px; font-weight:800; cursor:pointer;">+</button>'
+ '</div>'
+ '<button type="button" onclick="updateActiveChangeRequestQty(\'' + encDenom + '\', null, false)" style="height:32px; padding:0 11px; border-radius:8px; background:var(--green-zone); color:#0B1220; border:none; font-size:11.5px; font-weight:900; cursor:pointer;">' + (isEs ? 'Guardar Cant.' : 'Save New Qty') + '</button>'
+ '<button type="button" onclick="updateActiveChangeRequestQty(\'' + encDenom + '\', ' + (curQty + 1) + ', true)" style="height:32px; padding:0 11px; border-radius:8px; background:rgba(56,189,248,0.18); color:#38BDF8; border:1px solid rgba(56,189,248,0.55); font-size:11.5px; font-weight:800; cursor:pointer;">' + (isEs ? '+ Pedir 1 Más' : '+ Still Request (+1)') + '</button>'
+ '<button type="button" onclick="dismissAlreadyRequestedChangeBanner()" style="height:32px; padding:0 10px; border-radius:8px; background:var(--bg-layer-2); color:var(--text-secondary); border:1px solid var(--card-border); font-size:11px; font-weight:700; cursor:pointer;">' + (isEs ? 'No, Dejar Igual' : 'No, Keep As Is') + '</button>'
+ (isAdm ? '<button type="button" onclick="cancelActiveChangeRequestFromBanner(\'' + encDenom + '\', true)" style="height:32px; padding:0 10px; border-radius:8px; background:rgba(16,185,129,0.16); color:var(--green-zone); border:1px solid rgba(16,185,129,0.5); font-size:11px; font-weight:800; cursor:pointer;">✓ Restocked</button>' : '')
+ '<button type="button" onclick="cancelActiveChangeRequestFromBanner(\'' + encDenom + '\', false)" style="background:none; border:none; color:var(--red-zone); font-size:11px; font-weight:800; cursor:pointer; text-decoration:underline; padding:4px;">' + (isEs ? 'Cancelar Solicitud' : 'Cancel Request') + '</button>'
+ '</div>'
+ '</div>';

container.appendChild(card);
requestAnimationFrame(() => {
requestAnimationFrame(() => {
card.classList.add('show');
});
});
return true;
}

function toggleDashboardCoinsCardExpand() {
_dashboardCoinsCardExpanded = !_dashboardCoinsCardExpanded;
renderCashierHomeCoinsCard();
}

function onTapDashboardChangeDenom(denomLabel) {
const existing = getActiveChangeRequestObj(denomLabel);
if (existing) {
showAlreadyRequestedChangeBanner(denomLabel);
return;
}
if (_dashboardCoinsDraftQty[denomLabel]) {
delete _dashboardCoinsDraftQty[denomLabel];
} else {
_dashboardCoinsDraftQty[denomLabel] = 1;
}
_dashboardCoinsCardExpanded = true;
renderCashierHomeCoinsCard();
}

function stepDashboardChangeDraftQty(denomLabel, delta) {
const cur = Number(_dashboardCoinsDraftQty[denomLabel] || 1);
const next = cur + delta;
if (next <= 0) {
delete _dashboardCoinsDraftQty[denomLabel];
} else {
_dashboardCoinsDraftQty[denomLabel] = Math.min(20, next);
}
renderCashierHomeCoinsCard();
}

function submitStandaloneChangeRequests() {
if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) {
if (typeof notifyTrainingModeBlocked === 'function') notifyTrainingModeBlocked();
return;
}
const keys = Object.keys(_dashboardCoinsDraftQty || {}).filter(k => Number(_dashboardCoinsDraftQty[k] || 0) > 0);
if (keys.length === 0) {
showInfo(currentLang === 'es' ? 'Toca primero las monedas o billetes que necesitas pedir.' : 'Tap one or more coins or notes first.');
return;
}
const now = Date.now();
const dateKey = getLocalDateKey();
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const who = currentLoggedInUser || 'Staff';
const noteTxt = String(_dashboardCoinsNoteDraft || '').trim();
const summaryParts = [];

keys.forEach(denomLabel => {
const q = Math.max(1, Math.round(Number(_dashboardCoinsDraftQty[denomLabel] || 1)));
const def = getChangeCatalogItem(denomLabel);
const existing = getActiveChangeRequestObj(denomLabel);
const finalQty = existing ? (Math.max(1, Number(existing.requestQty || 1)) + q) : q;
const finalBy = (existing && existing.requestedBy && !String(existing.requestedBy).includes(who))
? `${existing.requestedBy} + ${who}`
: who;

cashOutActiveChangeRequests[denomLabel] = {
denomLabel: denomLabel,
denomId: def.denomId || '',
requestQty: finalQty,
requestedAt: existing ? existing.requestedAt : now,
updatedAt: now,
requestedDate: dateKey,
requestedTime: timeStr,
requestedBy: finalBy,
qtyAtRequest: null,
note: noteTxt || (existing && existing.note) || '',
source: 'dashboard_quick',
status: 'requested'
};
if (!cashOutChangeNeededDraft.includes(denomLabel)) {
cashOutChangeNeededDraft.push(denomLabel);
}
summaryParts.push(`${denomLabel} (${formatChangeReqAmountLabel(denomLabel, finalQty)})`);
});

_dashboardCoinsDraftQty = {};
_dashboardCoinsNoteDraft = '';

if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('cashout', 'standalone_change_requested', `Coins/Notes requested: ${summaryParts.join(', ')}${noteTxt ? ' | Note: ' + noteTxt : ''}`, { items: summaryParts, note: noteTxt });
}
if (typeof triggerAdminNotificationAlert === 'function') {
const totalVal = computeActiveChangeRequestsTotalDollars();
triggerAdminNotificationAlert('cashout', {
title: `Coins & Notes Requested (${keys.length})`,
staff: who,
summary: `${summaryParts.join(', ')} · Total bank change: $${totalVal}`,
notes: noteTxt
});
}

saveSombrerosState(true);
refreshAllChangeRequestUIs();
showTopToast({
title: currentLang === 'es' ? '✓ Cambio Solicitado' : '✓ Coins & Notes Requested',
message: summaryParts.join(', '),
variant: 'ordered',
durationMs: 3200
});
}

function markAllActiveChangeRequestsRestocked() {
const active = getActiveChangeRequestsList();
if (active.length === 0) return;
const now = Date.now();
const dateKey = getLocalDateKey();
const who = currentLoggedInUser || 'Admin';
active.forEach(r => {
const idx = cashOutChangeNeededDraft.indexOf(r.denomLabel);
if (idx !== -1) cashOutChangeNeededDraft.splice(idx, 1);
cashOutActiveChangeRequests[r.denomLabel] = {
denomLabel: r.denomLabel,
status: 'restocked',
updatedAt: now,
clearedBy: who,
clearedDate: dateKey
};
});
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('cashout', 'change_requests_all_restocked', `Marked ${active.length} coin/note request(s) restocked`, { count: active.length });
}
saveSombrerosState(true);
refreshAllChangeRequestUIs();
showTopToast({
title: '✓ All Coins & Notes Restocked',
message: `Cleared ${active.length} bank change request(s).`,
variant: 'ordered',
durationMs: 2600
});
}

function refreshAllChangeRequestUIs() {
ensureCashOutStep3IncludesBills();
if (typeof syncStep3ChangePillsFromDraft === 'function') syncStep3ChangePillsFromDraft();
renderCashierHomeCoinsCard();
renderAdminDashboardCoinsRequestsCard();
if (typeof renderAdminLatestRegisterFloatPanel === 'function') renderAdminLatestRegisterFloatPanel();
if (document.getElementById('view-cashout') && document.getElementById('view-cashout').classList.contains('active') && isAdminUser(currentLoggedInUser)) {
if (typeof renderAdminCashOutReconciliation === 'function') renderAdminCashOutReconciliation();
}
}

function renderCashierHomeCoinsCard() {
const cashOutCard = document.getElementById('cashier-home-cashout-card');
if (!cashOutCard || !cashOutCard.parentNode) return;
let el = document.getElementById('cashier-home-coins-card');
if (!el) {
el = document.createElement('div');
el.id = 'cashier-home-coins-card';
el.style.cssText = 'width: 100%; max-width: 640px;';
cashOutCard.parentNode.insertBefore(el, cashOutCard.nextSibling);
}

const isEs = (typeof currentLang !== 'undefined' && currentLang === 'es');
if (typeof reconcileAutoRestockedChangeRequestsFromLatestFloat === 'function') reconcileAutoRestockedChangeRequestsFromLatestFloat(false);
const activeReqs = getActiveChangeRequestsList();
const draftKeys = Object.keys(_dashboardCoinsDraftQty || {}).filter(k => Number(_dashboardCoinsDraftQty[k] || 0) > 0);
const hasActive = activeReqs.length > 0;
const borderCol = hasActive ? 'var(--amber-zone)' : 'var(--card-border)';
const iconCol = hasActive ? 'var(--amber-zone)' : 'var(--brand-teal)';
const totalBankDollars = computeActiveChangeRequestsTotalDollars(activeReqs);

const headerPills = hasActive
? `<span class="exp-pill exp-pill-urgent">${activeReqs.length} ${isEs ? 'Activos' : 'Requested'} · $${totalBankDollars}</span>`
: `<span class="exp-pill exp-pill-ok">${isEs ? 'Sin corte' : 'Quick Request'}</span>`;

const headerSub = hasActive
? activeReqs.map(r => formatChangeReqShortTag(r)).join(' · ')
: (isEs ? 'Pide rollos de monedas o billetes chicos sin hacer corte de caja' : 'Request coin rolls or small bills anytime — no cash-out needed');

const buildQuickBtn = (item) => {
const act = getActiveChangeRequestObj(item.label);
const draftQty = Number(_dashboardCoinsDraftQty[item.label] || 0);
const escLbl = item.label.replace(/'/g, "\\'");
const dispName = isEs ? item.shortEs : item.label;
const unitSub = item.unitValue > 0 ? `$${item.unitValue}/${item.group === 'notes' ? (isEs ? 'paq' : 'pack') : (isEs ? 'rollo' : 'roll')}` : '';

let btnStyle = 'background:var(--bg-dark); border:1px solid var(--card-border); color:var(--text-main);';
let statusTag = `<span style="font-size:10px; color:var(--text-muted);">${unitSub}</span>`;
if (act) {
const aq = Math.max(1, Number(act.requestQty || 1));
btnStyle = 'background:rgba(245,158,11,0.14); border:1.5px solid var(--amber-zone); color:var(--text-main);';
statusTag = `<span style="font-size:10px; font-weight:800; color:var(--amber-zone);">✓ ×${aq} · ${escapeCashOutHtml(String(act.requestedBy || 'Staff').split(' ')[0])}</span>`;
} else if (draftQty > 0) {
btnStyle = 'background:rgba(32,227,178,0.16); border:1.5px solid var(--brand-teal); color:var(--brand-teal);';
statusTag = `<span style="font-size:10px; font-weight:900; color:var(--brand-teal);">+${draftQty} ($${draftQty * item.unitValue})</span>`;
}

return `<button type="button" onclick="onTapDashboardChangeDenom('${escLbl}')" style="display:flex; flex-direction:column; align-items:flex-start; justify-content:center; gap:2px; padding:8px 10px; border-radius:9px; cursor:pointer; text-align:left; min-height:50px; ${btnStyle}">
<span style="font-size:12.5px; font-weight:800; line-height:1.15;">${escapeCashOutHtml(dispName)}</span>
${statusTag}
</button>`;
};

const notesHtml = CHANGE_REQUEST_CATALOG.filter(x => x.group === 'notes').map(buildQuickBtn).join('');
const coinsHtml = CHANGE_REQUEST_CATALOG.filter(x => x.group === 'coins').map(buildQuickBtn).join('');

let draftPanelHtml = '';
if (draftKeys.length > 0) {
let draftDollars = 0;
const draftRows = draftKeys.map(lbl => {
const q = Number(_dashboardCoinsDraftQty[lbl] || 1);
const def = getChangeCatalogItem(lbl);
draftDollars += q * (def.unitValue || 0);
const escLbl = lbl.replace(/'/g, "\\'");
return `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 9px; background:var(--bg-dark); border:1px solid rgba(32,227,178,0.4); border-radius:8px; margin-bottom:5px;">
<div>
<strong style="font-size:12.5px; color:var(--text-main);">${escapeCashOutHtml(lbl)}</strong>
<span style="font-size:11px; color:var(--brand-teal); font-weight:700; margin-left:6px;">${escapeCashOutHtml(formatChangeReqAmountLabel(lbl, q))}</span>
</div>
<div style="display:inline-flex; align-items:center; gap:4px;">
<button type="button" onclick="stepDashboardChangeDraftQty('${escLbl}', -1)" style="width:26px; height:26px; border-radius:6px; border:1px solid var(--card-border); background:var(--bg-layer-2); color:var(--text-main); font-weight:800; cursor:pointer;">−</button>
<strong style="min-width:22px; text-align:center; font-size:13px; color:var(--text-main);">${q}</strong>
<button type="button" onclick="stepDashboardChangeDraftQty('${escLbl}', 1)" style="width:26px; height:26px; border-radius:6px; border:1px solid var(--card-border); background:var(--bg-layer-2); color:var(--text-main); font-weight:800; cursor:pointer;">+</button>
</div>
</div>`;
}).join('');

draftPanelHtml = `<div style="margin-top:10px; padding:10px; background:rgba(32,227,178,0.06); border:1px solid rgba(32,227,178,0.4); border-radius:10px;">
<div style="font-size:10.5px; font-weight:900; color:var(--brand-teal); text-transform:uppercase; margin-bottom:6px;">${isEs ? 'Tu Solicitud' : 'Ready to Request'} (${draftKeys.length} · $${draftDollars})</div>
${draftRows}
<input type="text" value="${escapeCashOutHtml(_dashboardCoinsNoteDraft)}" oninput="_dashboardCoinsNoteDraft = this.value;" placeholder="${isEs ? 'Nota opcional (ej. fin de semana, urgente)...' : 'Optional note (e.g. weekend rush, low now)...'}" class="notes-box" style="min-height:34px; margin:6px 0 8px 0; padding:6px 9px; font-size:12px;">
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
<button type="button" onclick="_dashboardCoinsDraftQty={}; _dashboardCoinsNoteDraft=''; renderCashierHomeCoinsCard();" class="co-subtle-toggle-btn" style="padding:6px 10px; font-size:11px;">${isEs ? 'Limpiar' : 'Clear'}</button>
<button type="button" onclick="submitStandaloneChangeRequests()" class="btn btn-green" style="flex:1; min-width:170px; padding:9px 14px; font-size:12.5px;">${isEs ? 'Enviar Solicitud de Cambio ✓' : 'Send Coin / Note Request ✓'}</button>
</div>
</div>`;
}

let activeListHtml = '';
if (hasActive) {
const isAdm = (typeof isAdminUser === 'function') && isAdminUser(currentLoggedInUser);
const activeRows = activeReqs.map(r => {
const escLbl = String(r.denomLabel || '').replace(/'/g, "\\'");
const whenStr = (typeof formatFriendlyRequestDay === 'function')
? formatFriendlyRequestDay(r.requestedDate || '', r.requestedTime || '')
: (r.requestedDate || '');
return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:7px 9px; background:var(--bg-dark); border:1px solid rgba(245,158,11,0.38); border-left:3px solid var(--amber-zone); border-radius:8px; margin-bottom:5px;">
<div style="min-width:140px; flex:1;">
<div style="font-size:12.5px; font-weight:800; color:var(--text-main);">${escapeCashOutHtml(r.denomLabel)} <span style="color:var(--amber-zone);">— ${escapeCashOutHtml(formatChangeReqAmountLabel(r.denomLabel, r.requestQty || 1))}</span></div>
<div style="font-size:10.5px; color:var(--text-muted);">${escapeCashOutHtml(r.requestedBy || 'Staff')} · ${escapeCashOutHtml(whenStr)}${r.note ? (' · "' + escapeCashOutHtml(r.note) + '"') : ''}</div>
</div>
<div style="display:flex; align-items:center; gap:5px;">
<button type="button" onclick="showAlreadyRequestedChangeBanner('${escLbl}')" class="co-subtle-toggle-btn" style="padding:3px 8px; font-size:10.5px; border-color:rgba(56,189,248,0.45); color:#38BDF8;">${isEs ? 'Editar / +Más' : 'Edit / +More'}</button>
${isAdm ? `<button type="button" onclick="cancelChangeDenomRequest('${escLbl}', true)" class="co-subtle-toggle-btn active-chip" style="padding:3px 8px; font-size:10.5px;">✓ Restocked</button>` : ''}
</div>
</div>`;
}).join('');

activeListHtml = `<div style="margin-top:10px; padding-top:9px; border-top:1px solid var(--separator-color);">
<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
<span style="font-size:10.5px; font-weight:900; color:var(--amber-zone); text-transform:uppercase;">${isEs ? 'Ya Solicitados (' + activeReqs.length + ')' : 'Already Requested (' + activeReqs.length + ')'}</span>
<span style="font-size:10.5px; font-weight:800; color:var(--text-secondary);">Total: $${totalBankDollars}</span>
</div>
${activeRows}
</div>`;
}

const bodyHtml = _dashboardCoinsCardExpanded ? `<div style="padding:11px 14px 13px 14px; border-top:1px solid var(--separator-color);">
<div style="font-size:11px; color:var(--text-muted); margin-bottom:9px;">
${isEs
? 'Toca cualquier billete o rollo de monedas para pedir cambio al banco. Los marcados en <strong>amarillo</strong> ya fueron solicitados (tócalos para ajustar o pedir más).'
: 'Tap any bill pack or coin roll to request bank change. Items highlighted in <strong style="color:var(--amber-zone);">amber</strong> are already requested — tap them to increase qty or cancel.'}
</div>
<div style="font-size:10px; font-weight:900; color:var(--brand-teal); text-transform:uppercase; letter-spacing:0.05em; margin-bottom:5px;">💵 ${isEs ? 'Billetes / Notas' : 'Bills / Notes'}</div>
<div style="display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:6px; margin-bottom:10px;">
${notesHtml}
</div>
<div style="font-size:10px; font-weight:900; color:#38BDF8; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:5px;">🪙 ${isEs ? 'Rollos de Monedas' : 'Coin Rolls'}</div>
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(112px, 1fr)); gap:6px;">
${coinsHtml}
</div>
${draftPanelHtml}
${activeListHtml}
</div>` : '';

el.innerHTML = `<div class="foh-dock-card" style="border-left: 3.5px solid ${borderCol};">
<div class="foh-dock-header" onclick="toggleDashboardCoinsCardExpand()">
<div class="foh-dock-left">
<div class="foh-dock-icon" style="color:${iconCol}; font-size:18px; display:flex; align-items:center; justify-content:center;">🪙</div>
<div style="min-width:0;">
<div class="foh-dock-title">
<span>${isEs ? 'Pedir Monedas y Billetes' : 'Request Coins & Notes'}</span>
${headerPills}
</div>
<div class="foh-dock-sub">${escapeCashOutHtml(headerSub)}</div>
</div>
</div>
<div class="foh-dock-right">
<span class="foh-quiet-btn">${_dashboardCoinsCardExpanded ? (isEs ? 'Ocultar ▲' : 'Hide ▲') : (isEs ? 'Pedir ▾' : 'Request ▾')}</span>
</div>
</div>
${bodyHtml}
</div>`;
}

function renderAdminDashboardCoinsRequestsCard() {
const adminPanels = document.getElementById('admin-overview-panels');
if (!adminPanels || !isAdminUser(currentLoggedInUser)) return;
let box = document.getElementById('admin-home-coins-requests-strip');
if (typeof reconcileAutoRestockedChangeRequestsFromLatestFloat === 'function') reconcileAutoRestockedChangeRequestsFromLatestFloat(false);
const activeReqs = getActiveChangeRequestsList();

if (activeReqs.length === 0) {
if (box) box.style.display = 'none';
return;
}

if (!box) {
box = document.createElement('div');
box.id = 'admin-home-coins-requests-strip';
box.style.marginBottom = '14px';
adminPanels.prepend(box);
}
box.style.display = 'block';

const totalVal = computeActiveChangeRequestsTotalDollars(activeReqs);
const rowsHtml = activeReqs.map(r => {
const escLbl = String(r.denomLabel || '').replace(/'/g, "\\'");
const amtStr = formatChangeReqAmountLabel(r.denomLabel, r.requestQty || 1);
const whenStr = (typeof formatFriendlyRequestDay === 'function')
? formatFriendlyRequestDay(r.requestedDate || '', r.requestedTime || '')
: (r.requestedDate || '');
return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 10px; background:var(--bg-dark); border:1px solid var(--card-border); border-left:3.5px solid var(--amber-zone); border-radius:9px; margin-bottom:6px;">
<div style="min-width:170px; flex:1;">
<div style="font-size:13px; font-weight:800; color:var(--text-main);">🪙 ${escapeCashOutHtml(r.denomLabel)} <span style="color:var(--amber-zone);">— ${escapeCashOutHtml(amtStr)}</span></div>
<div style="font-size:11px; color:var(--text-muted); margin-top:1px;">Requested by <strong>${escapeCashOutHtml(r.requestedBy || 'Staff')}</strong> · ${escapeCashOutHtml(whenStr)}${r.note ? (' · "' + escapeCashOutHtml(r.note) + '"') : ''}</div>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="showAlreadyRequestedChangeBanner('${escLbl}')" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:700; cursor:pointer; background:rgba(56,189,248,0.12); border:1px solid rgba(56,189,248,0.5); color:#38BDF8;">Edit Qty</button>
<button type="button" onclick="cancelChangeDenomRequest('${escLbl}', true)" style="padding:5px 9px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:rgba(16,185,129,0.16); border:1px solid rgba(16,185,129,0.55); color:var(--green-zone);">✓ Restocked</button>
<button type="button" onclick="cancelChangeDenomRequest('${escLbl}', false)" title="Cancel request" style="padding:5px 8px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.45); color:var(--red-zone);">✕</button>
</div>
</div>`;
}).join('');

box.innerHTML = `<div class="levels-widget" style="max-width:880px; margin-top:0; margin-bottom:0; border-left:4px solid var(--amber-zone);">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:9px;">
<div>
<div style="font-size:10.5px; font-weight:800; color:var(--amber-zone); text-transform:uppercase; letter-spacing:0.06em;">Bank Change &amp; Float Requests</div>
<h3 style="font-size:15px; font-weight:800; color:var(--text-main);">🪙 Coins &amp; Notes Needed (${activeReqs.length}) · <span style="color:var(--green-zone);">$${totalVal} Total</span></h3>
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="markAllActiveChangeRequestsRestocked()" style="padding:5px 10px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer; background:rgba(16,185,129,0.16); border:1px solid rgba(16,185,129,0.55); color:var(--green-zone);">✓ Mark All Restocked</button>
<button type="button" onclick="switchView('cashout')" style="background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--brand-teal); padding:5px 10px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer;">Cash-Outs ➔</button>
</div>
</div>
${rowsHtml}
</div>`;
}

(function initStandaloneCoinsRequestHooks() {
if (typeof renderCashierPersonalDashboard === 'function' && !renderCashierPersonalDashboard._v164CoinsWrapped) {
const _origCash = renderCashierPersonalDashboard;
renderCashierPersonalDashboard = function() {
const r = _origCash.apply(this, arguments);
renderCashierHomeCoinsCard();
return r;
};
renderCashierPersonalDashboard._v164CoinsWrapped = true;
}

if (typeof renderAdminCommandCenter === 'function' && !renderAdminCommandCenter._v164CoinsWrapped) {
const _origAdm = renderAdminCommandCenter;
renderAdminCommandCenter = function() {
const r = _origAdm.apply(this, arguments);
renderAdminDashboardCoinsRequestsCard();
return r;
};
renderAdminCommandCenter._v164CoinsWrapped = true;
}

if (typeof renderHomeDashboard === 'function' && !renderHomeDashboard._v164CoinsWrapped) {
const _origHome = renderHomeDashboard;
renderHomeDashboard = function() {
const r = _origHome.apply(this, arguments);
renderCashierHomeCoinsCard();
renderAdminDashboardCoinsRequestsCard();
return r;
};
renderHomeDashboard._v164CoinsWrapped = true;
}

if (typeof renderCashOutView === 'function' && !renderCashOutView._v164CoinsWrapped) {
const _origCO = renderCashOutView;
renderCashOutView = function() {
ensureCashOutStep3IncludesBills();
const r = _origCO.apply(this, arguments);
if (typeof syncStep3ChangePillsFromDraft === 'function') syncStep3ChangePillsFromDraft();
return r;
};
renderCashOutView._v164CoinsWrapped = true;
}

if (typeof cancelChangeDenomRequest === 'function' && !cancelChangeDenomRequest._v164CoinsWrapped) {
const _origCancel = cancelChangeDenomRequest;
cancelChangeDenomRequest = function() {
const r = _origCancel.apply(this, arguments);
renderCashierHomeCoinsCard();
renderAdminDashboardCoinsRequestsCard();
return r;
};
cancelChangeDenomRequest._v164CoinsWrapped = true;
}

if (typeof requestChangeDenomNow === 'function' && !requestChangeDenomNow._v164CoinsWrapped) {
const _origReqNow = requestChangeDenomNow;
requestChangeDenomNow = function(denomLabel, denomId, qtyNow) {
const existing = getActiveChangeRequestObj(denomLabel);
if (existing) {
showAlreadyRequestedChangeBanner(denomLabel);
return;
}
return _origReqNow.apply(this, arguments);
};
requestChangeDenomNow._v164CoinsWrapped = true;
}
})();


// =========================================================================
// G) PRODUCT NAMING CONTROL (STAFF APP NAME vs SUPPLIER EMAIL / AUPHAN NAME)
//    + HIDE / RESTORE / ADD CUSTOM STAFF BUTTONS (v168)
// =========================================================================
var _defaultDepartmentCatalogsSnapshot = null;
var _preservedCatalogStatsById = {};
var _prodMgrFilterCat = 'all';
var _prodMgrSearchTerm = '';
var _prodMgrAddDrawerOpen = false;

const BUILTIN_KITCHEN_BUTTON_META = [
{ name: 'Beef - 1 Pack [Trimpac - Mon-Fri]', cat: 'meats', emoji: '🥩', unit: 'kg', defaultLabel: 'Beef Outside Flats' },
{ name: 'Pork - 1 Pack [Trimpac - Mon-Fri]', cat: 'meats', emoji: '🐖', unit: 'kg', defaultLabel: 'Pork Shoulder BNL' },
{ name: 'Chicken - Kilos [Other - Mon-Fri]', cat: 'meats', emoji: '🍗', unit: 'kg', defaultLabel: 'Chicken Fillet' },
{ name: 'White Onion - 50lbs [Freshpoint]', cat: 'kitchen-veggies', emoji: '🧅', unit: 'Sacks (50lb)', defaultLabel: 'White Onion' },
{ name: 'Red Onion - 5lbs [Freshpoint]', cat: 'kitchen-veggies', emoji: '🟣', unit: 'Bags (5lb)', defaultLabel: 'Red Onion' },
{ name: 'Roma Tomato - 25lbs [Freshpoint]', cat: 'kitchen-veggies', emoji: '🍅', unit: 'Cases (25lb)', defaultLabel: 'Roma Tomato' },
{ name: 'Peeled Tomatillo - 35lbs [Freshpoint]', cat: 'kitchen-veggies', emoji: '🍏', unit: 'Cases (35lb)', defaultLabel: 'Peeled Tomatillo' },
{ name: 'Cilantro - Bunch [Freshpoint]', cat: 'kitchen-veggies', emoji: '🌿', unit: 'Bunches', defaultLabel: 'Cilantro' },
{ name: 'Limes', cat: 'kitchen-veggies', emoji: '🍋‍🟩', unit: 'kg', defaultLabel: 'Limes' },
{ name: 'Jalapeño', cat: 'kitchen-veggies', emoji: '🌶️', unit: 'kg', defaultLabel: 'Jalapeño' },
{ name: 'Serrano', cat: 'kitchen-veggies', emoji: '🫑', unit: 'kg', defaultLabel: 'Serrano' },
{ name: 'Poblano Pepper - 5lbs [Freshpoint]', cat: 'kitchen-veggies', emoji: '🫑', unit: '5 lb', defaultLabel: 'Poblano Pepper' },
{ name: 'Banana Leaves [Freshpoint]', cat: 'kitchen-veggies', emoji: '🍃', unit: 'Packs', defaultLabel: 'Banana Leaves' },
{ name: 'Peeled Garlic Bags [Supermarket - Persia Foods]', cat: 'kitchen-supplies', emoji: '🧄', unit: 'Bags', defaultLabel: 'Peeled Garlic' },
{ name: 'Table Salt [Supermarket - Persia Foods / Sunrise]', cat: 'kitchen-supplies', emoji: '🧂', unit: 'Bags/Boxes', defaultLabel: 'Table Salt' },
{ name: 'Baking Powder [Other]', cat: 'kitchen-supplies', emoji: '🧁', unit: 'Containers', defaultLabel: 'Baking Powder' },
{ name: 'Knorr 1 Large Bottle [Molienda - Mon ONLY]', cat: 'kitchen-supplies', emoji: '🍲', unit: 'Bottles', defaultLabel: 'Knorr Seasoning' },
{ name: 'Pinto Bean 25lbs [Don Chendo]', cat: 'kitchen-supplies', emoji: '🫘', unit: 'Sacks (25lb)', defaultLabel: 'Pinto Bean' },
{ name: 'Parboiled Rice 25lbs [Don Chendo]', cat: 'kitchen-supplies', emoji: '🍚', unit: 'Sacks (25lb)', defaultLabel: 'Parboiled Rice' },
{ name: 'Del Fuerte Pure Tomate Case 24 [Horizonte - Tue ONLY]', cat: 'kitchen-supplies', emoji: '🥫', unit: 'Cases (24)', defaultLabel: 'Del Fuerte Tomate' },
{ name: 'Chilaquiles Chips 7kg [Santa Rosa]', cat: 'kitchen-supplies', emoji: '🔺', unit: 'Boxes (7kg)', defaultLabel: 'Chilaquiles Chips' },
{ name: 'Aceite / Cooking Oil [Sunrise]', cat: 'kitchen-supplies', emoji: '🛢️', unit: 'Jugs', defaultLabel: 'Cooking Oil' },
{ name: 'Mushrooms 500g [Other]', cat: 'kitchen-supplies', emoji: '🍄', unit: 'Packs (500g)', defaultLabel: 'Mushrooms' },
{ name: 'Sour Cream [Other]', cat: 'kitchen-supplies', emoji: '🥣', unit: 'Tubs', defaultLabel: 'Sour Cream' },
{ name: 'Frozen Corn [Other]', cat: 'kitchen-supplies', emoji: '🌽', unit: 'Bags', defaultLabel: 'Frozen Corn' },
{ name: 'Tortilla Taquera (Min 7) [Store Restock]', cat: 'kitchen-supplies', emoji: '🫓', unit: 'Packs', defaultLabel: 'Tortilla Taquera' },
{ name: 'Tortilla Enchiladas 90ct (Min 1) [Store Restock]', cat: 'kitchen-supplies', emoji: '🌮', unit: 'Packs (90ct)', defaultLabel: 'Tortilla Enchiladas' },
{ name: 'Mole Paste (Min 2) [Store Restock]', cat: 'kitchen-supplies', emoji: '🟤', unit: 'Tubs', defaultLabel: 'Mole Paste' },
{ name: 'Dried Chiles: Ancho / Guajillo / Pasilla (2lbs ea)', cat: 'kitchen-supplies', emoji: '🌶️', unit: 'Bags (2lb)', defaultLabel: 'Ancho/Guajillo/Pasilla' }
];

const DEFAULT_PRODUCT_NAME_OVERRIDES_SEED = {
'Beef - 1 Pack [Trimpac - Mon-Fri]': { staffName: 'Beef Outside Flats', supplierName: 'Beef Outside Flats', useAuphanForEmail: false, updatedAt: 1 },
'Pork - 1 Pack [Trimpac - Mon-Fri]': { staffName: 'Pork Shoulder BNL', supplierName: 'Pork Shoulder BNL', useAuphanForEmail: false, updatedAt: 1 },
'Chicken - Kilos [Other - Mon-Fri]': { staffName: 'Chicken Fillet', supplierName: 'Chicken Fillet', useAuphanForEmail: false, updatedAt: 1 },
'Paper Bags Large (Bolsas Papel LGR)': { staffName: 'Handled Paper Bag — Large', supplierName: '', useAuphanForEmail: null, updatedAt: 1 }
};

function stripBracketsForNameLookup(rawName) {
return String(rawName || '')
.replace(/\s*\[[^\]]+\]/g, '')
.replace(/\s*\(Bolsas[^)]*\)/gi, '')
.replace(/\s+/g, ' ')
.trim()
.toLowerCase();
}

function findProductNameOverride(rawName) {
if (!rawName || !productNameOverrides || typeof productNameOverrides !== 'object') return null;
if (productNameOverrides[rawName]) {
return { key: rawName, rec: productNameOverrides[rawName] };
}
const targetClean = stripBracketsForNameLookup(rawName);
if (!targetClean) return null;
const keys = Object.keys(productNameOverrides);
for (let i = 0; i < keys.length; i++) {
const k = keys[i];
if (stripBracketsForNameLookup(k) === targetClean) {
return { key: k, rec: productNameOverrides[k] };
}
}
return null;
}

function getCustomStaffNameForHubItem(rawName) {
const found = findProductNameOverride(rawName);
if (found && found.rec && found.rec.staffName && String(found.rec.staffName).trim()) {
return String(found.rec.staffName).trim();
}
return '';
}

function getBaseItemDisplayNameNoOverride(rawName) {
if (typeof window._v168OrigTItem === 'function') {
return String(window._v168OrigTItem(rawName) || rawName).replace(/\s*\[[^\]]+\]/g, '').trim();
}
return String(rawName || '').replace(/\s*\[[^\]]+\]/g, '').trim();
}

function getAuphanFormattedEmailNameForHubItem(rawName) {
if (typeof findAuphanLinkForHubItem !== 'function') return '';
const lnkInfo = findAuphanLinkForHubItem(rawName);
if (!lnkInfo || !lnkInfo.link || !lnkInfo.link.auphanProduct) return '';
const aProd = String(lnkInfo.link.auphanProduct || '').trim();
const aSku = String(lnkInfo.link.auphanSku || '').trim();
if (aSku && aProd.toLowerCase().indexOf(aSku.toLowerCase()) === -1) {
return `${aProd} (SKU: ${aSku})`;
}
return aProd;
}

function isPackagingOrSupplyItemForEmail(rawName, sectionHint) {
const sec = String(sectionHint || '').toLowerCase();
if (sec === 'boh' || sec === 'foh' || sec === 'boh-single' || sec === 'foh-single') return true;
if (sec === 'meats' || sec === 'veggies' || sec === 'pantry') return false;
if (typeof classifyCombinedOrderSection === 'function') {
const c = classifyCombinedOrderSection(rawName, '');
if (c === 'boh' || c === 'foh') return true;
}
if (typeof isHubItemSupplyCategory === 'function' && isHubItemSupplyCategory(rawName)) return true;
return false;
}

function getSupplierEmailNameForHubItem(rawName, sectionHint) {
const found = findProductNameOverride(rawName);
const rec = found ? found.rec : null;
// 1. Explicit Supplier Email Name always takes top priority
if (rec && rec.supplierName && String(rec.supplierName).trim()) {
return String(rec.supplierName).trim();
}
// 2. Auphan Product Name + SKU when enabled per-item OR globally for linked BOH/FOH supplies
const isPkg = isPackagingOrSupplyItemForEmail(rawName, sectionHint);
const wantsAuphan = Boolean(
(rec && rec.useAuphanForEmail === true) ||
((!rec || rec.useAuphanForEmail !== false) && useAuphanNamesForPackagingEmails !== false && isPkg)
);
if (wantsAuphan) {
const aupName = getAuphanFormattedEmailNameForHubItem(rawName);
if (aupName) return aupName;
}
// 3. Fallback to Staff App Name / clean base name
const staffDisp = (typeof tItem === 'function') ? tItem(rawName) : rawName;
return String(staffDisp || rawName || '').replace(/\s*\[[^\]]+\]/g, '').trim();
}

function isHubItemHidden(rawName) {
if (!rawName || !hiddenCatalogItems || typeof hiddenCatalogItems !== 'object') return false;
if (hiddenCatalogItems[rawName]) return Boolean(hiddenCatalogItems[rawName].hidden);
const targetClean = stripBracketsForNameLookup(rawName);
const keys = Object.keys(hiddenCatalogItems);
for (let i = 0; i < keys.length; i++) {
const k = keys[i];
if (stripBracketsForNameLookup(k) === targetClean) {
return Boolean(hiddenCatalogItems[k].hidden);
}
}
return false;
}

function captureDefaultDepartmentCatalogsOnce() {
if (_defaultDepartmentCatalogsSnapshot) return;
if (typeof ensureFohVeggiesGarlicHeadsInCatalog === 'function') {
try { ensureFohVeggiesGarlicHeadsInCatalog(); } catch (e) {}
}
if (typeof departmentCatalogs === 'object' && departmentCatalogs) {
_defaultDepartmentCatalogsSnapshot = {
'foh-veggies': JSON.parse(JSON.stringify(departmentCatalogs['foh-veggies'] || [])),
'foh-single': JSON.parse(JSON.stringify(departmentCatalogs['foh-single'] || [])),
'boh-single': JSON.parse(JSON.stringify(departmentCatalogs['boh-single'] || []))
};
}
}

function syncDepartmentCatalogsWithUserCustomization() {
captureDefaultDepartmentCatalogsOnce();
if (!_defaultDepartmentCatalogsSnapshot || typeof departmentCatalogs !== 'object' || !departmentCatalogs) return;

['foh-veggies', 'foh-single', 'boh-single'].forEach(deptKey => {
// Preserve live stock/par/defaultOrderQty/lastUnitCost of currently loaded items before rebuilding
(departmentCatalogs[deptKey] || []).forEach(it => {
if (!it || !it.id) return;
_preservedCatalogStatsById[it.id] = {
stock: it.stock,
par: it.par,
defaultOrderQty: it.defaultOrderQty,
lastUnitCost: it.lastUnitCost
};
});

const baseList = (_defaultDepartmentCatalogsSnapshot[deptKey] || []).map(defIt => {
const copy = Object.assign({}, defIt);
const saved = _preservedCatalogStatsById[copy.id];
if (saved) {
if (saved.stock !== undefined) copy.stock = saved.stock;
if (saved.par !== undefined) copy.par = saved.par;
if (saved.defaultOrderQty !== undefined) copy.defaultOrderQty = saved.defaultOrderQty;
if (saved.lastUnitCost !== undefined) copy.lastUnitCost = saved.lastUnitCost;
}
return copy;
});

const customForDept = (customCatalogItems || [])
.filter(c => c && !c.deleted && c.catalogKey === deptKey && c.name)
.map(c => {
const copy = {
id: c.id,
name: c.name,
emoji: c.emoji || '📦',
unit: c.unit || 'Units',
countUnit: c.countUnit || c.unit || 'Units',
orderUnit: c.orderUnit || c.unit || 'Units',
par: Number(c.par !== undefined ? c.par : 1),
defaultOrderQty: Number(c.defaultOrderQty || 1),
stock: Number(c.stock !== undefined ? c.stock : 1),
isCustomItem: true
};
const saved = _preservedCatalogStatsById[copy.id];
if (saved) {
if (saved.stock !== undefined) copy.stock = saved.stock;
if (saved.par !== undefined) copy.par = saved.par;
if (saved.defaultOrderQty !== undefined) copy.defaultOrderQty = saved.defaultOrderQty;
if (saved.lastUnitCost !== undefined) copy.lastUnitCost = saved.lastUnitCost;
}
return copy;
});

const combined = baseList.concat(customForDept).filter(it => !isHubItemHidden(it.name));
departmentCatalogs[deptKey] = combined;
});
}

function applyKitchenOrderButtonsCustomization() {
try {
const viewOrder = document.getElementById('view-order');
if (!viewOrder) return;

// 1. Update visibility & custom Staff App Names on all built-in Kitchen buttons (Meats, Veggies, Supplies)
viewOrder.querySelectorAll('.icon-btn[data-hub-item]').forEach(btn => {
const hubName = btn.getAttribute('data-hub-item');
if (!hubName) return;
const hidden = isHubItemHidden(hubName);
btn.style.display = hidden ? 'none' : '';
const lblEl = btn.querySelector('.icon-label');
if (lblEl) {
const subEl = lblEl.querySelector('.order-qty-sub');
const subHtml = subEl ? subEl.outerHTML : '';
const customName = getCustomStaffNameForHubItem(hubName);
if (customName) {
lblEl.innerHTML = escapeCashOutHtml(customName) + subHtml;
} else {
const meta = BUILTIN_KITCHEN_BUTTON_META.find(m => m.name === hubName);
if (meta && meta.defaultLabel) {
lblEl.innerHTML = escapeCashOutHtml(meta.defaultLabel) + subHtml;
}
}
}
});

// 2. Render custom Kitchen Veggie & Kitchen Supplies buttons
viewOrder.querySelectorAll('.custom-kitchen-catalog-btn').forEach(el => el.remove());

const vegGrid = document.getElementById('kitchen-veggies-icon-grid');
const supGrid = document.getElementById('kitchen-supplies-icon-grid');
const addExtraBtn = document.getElementById('btn-kitchen-add-extra');

(customCatalogItems || []).forEach(c => {
if (!c || c.deleted || !c.name || isHubItemHidden(c.name)) return;
if (c.catalogKey !== 'kitchen-veggies' && c.catalogKey !== 'kitchen-supplies') return;
const targetGrid = c.catalogKey === 'kitchen-veggies' ? vegGrid : supGrid;
if (!targetGrid) return;

const btn = document.createElement('div');
btn.className = 'icon-btn custom-kitchen-catalog-btn';
btn.id = 'btn-custom-' + c.id;
btn.setAttribute('data-hub-item', c.name);
const dispName = (typeof tItem === 'function') ? tItem(c.name) : c.name;
const unitLbl = c.orderUnit || c.unit || 'Units';
const escName = String(c.name).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const escUnit = String(unitLbl).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
btn.setAttribute('onclick', `addSingleExtraWithAnim('${escName}', '${escUnit}', this)`);
btn.innerHTML = `<span class="icon-emoji">${escapeCashOutHtml(c.emoji || '📦')}</span><span class="icon-label">${escapeCashOutHtml(dispName)}<span class="order-qty-sub">+1 ${escapeCashOutHtml(unitLbl)}</span></span><span class="btn-counter" id="counter-custom-${escapeCashOutHtml(c.id)}" style="position:absolute; top:-5px; right:-5px;"></span>`;

if (c.catalogKey === 'kitchen-supplies' && addExtraBtn && addExtraBtn.parentNode === targetGrid) {
targetGrid.insertBefore(btn, addExtraBtn);
} else {
targetGrid.appendChild(btn);
}
});
} catch (e) {
console.warn('applyKitchenOrderButtonsCustomization notice:', e);
}
}

function toggleUseAuphanNamesForPackagingEmails(val) {
useAuphanNamesForPackagingEmails = Boolean(val);
useAuphanNamesUpdatedAt = Date.now();
saveSombrerosState(true);
refreshSettingsProductManagerSummary();
}

function refreshSettingsProductManagerSummary() {
const chk = document.getElementById('settings-auphan-pkg-names-chk');
if (chk) chk.checked = useAuphanNamesForPackagingEmails !== false;
const badge = document.getElementById('settings-prod-mgr-badge');
if (badge) {
const renamedCnt = Object.keys(productNameOverrides || {}).filter(k => {
const r = productNameOverrides[k];
return r && (String(r.staffName || '').trim() || String(r.supplierName || '').trim());
}).length;
const hiddenCnt = Object.keys(hiddenCatalogItems || {}).filter(k => hiddenCatalogItems[k] && hiddenCatalogItems[k].hidden).length;
const customCnt = (customCatalogItems || []).filter(c => c && !c.deleted).length;
badge.innerText = `${renamedCnt} named · ${hiddenCnt} hidden${customCnt > 0 ? ' · ' + customCnt + ' custom' : ''}`;
}
}

function getAllManageableCatalogEntries() {
captureDefaultDepartmentCatalogsOnce();
const list = [];
const seen = {};

const pushEntry = (rawName, catKey, catLabel, emoji, unit, isCustom, customId) => {
if (!rawName || seen[rawName + '|' + catKey]) return;
seen[rawName + '|' + catKey] = true;
list.push({
name: rawName,
catKey: catKey,
catLabel: catLabel,
emoji: emoji || '📦',
unit: unit || 'Units',
isCustom: Boolean(isCustom),
customId: customId || ''
});
};

BUILTIN_KITCHEN_BUTTON_META.forEach(m => {
const catLbl = m.cat === 'meats' ? 'Kitchen Meats' : (m.cat === 'kitchen-veggies' ? 'Kitchen Veggies' : 'Kitchen Supplies');
pushEntry(m.name, m.cat, catLbl, m.emoji, m.unit, false, '');
});

if (_defaultDepartmentCatalogsSnapshot) {
(_defaultDepartmentCatalogsSnapshot['foh-veggies'] || []).forEach(it => {
pushEntry(it.name, 'foh-veggies', 'FOH Cashier Veggies', it.emoji || '🥬', it.unit || 'Units', false, '');
});
(_defaultDepartmentCatalogsSnapshot['foh-single'] || []).forEach(it => {
pushEntry(it.name, 'foh-single', 'FOH Store Supplies', it.emoji || '🛍️', it.orderUnit || it.unit || 'Units', false, '');
});
(_defaultDepartmentCatalogsSnapshot['boh-single'] || []).forEach(it => {
pushEntry(it.name, 'boh-single', 'BOH Containers', it.emoji || '📦', it.orderUnit || it.unit || 'Units', false, '');
});
}

(customCatalogItems || []).forEach(c => {
if (!c || c.deleted || !c.name) return;
const lblMap = {
'kitchen-veggies': 'Kitchen Veggies',
'kitchen-supplies': 'Kitchen Supplies',
'foh-veggies': 'FOH Cashier Veggies',
'foh-single': 'FOH Store Supplies',
'boh-single': 'BOH Containers'
};
pushEntry(c.name, c.catalogKey || 'foh-single', lblMap[c.catalogKey] || 'Custom', c.emoji || '📦', c.orderUnit || c.unit || 'Units', true, c.id);
});

return list;
}

function applyAllProductCustomizationsToUI() {
syncDepartmentCatalogsWithUserCustomization();
applyKitchenOrderButtonsCustomization();
refreshSettingsProductManagerSummary();
if (typeof refreshAllOrderingViewsUI === 'function') {
try { refreshAllOrderingViewsUI(); } catch (e) {}
}
if (document.getElementById('view-settings') && document.getElementById('view-settings').classList.contains('active')) {
try { renderSettingsView(); } catch (e) {}
}
}

function saveProductNameOverrideField(rawName, field, val) {
if (!rawName) return;
if (!productNameOverrides || typeof productNameOverrides !== 'object') productNameOverrides = {};
const cur = Object.assign({ staffName: '', supplierName: '', useAuphanForEmail: null }, productNameOverrides[rawName] || {});
if (field === 'useAuphanForEmail') {
cur.useAuphanForEmail = val;
} else {
cur[field] = String(val || '').trim();
}
cur.updatedAt = Date.now();
productNameOverrides[rawName] = cur;
saveSombrerosState(true);
applyAllProductCustomizationsToUI();
}

function toggleProductHiddenFromStaff(rawName) {
if (!rawName) return;
if (!hiddenCatalogItems || typeof hiddenCatalogItems !== 'object') hiddenCatalogItems = {};
const nextHidden = !isHubItemHidden(rawName);
hiddenCatalogItems[rawName] = { hidden: nextHidden, updatedAt: Date.now() };
saveSombrerosState(true);
applyAllProductCustomizationsToUI();
renderProductCatalogManagerBody();
showTopToast({
title: nextHidden ? 'Button Hidden from Staff' : 'Button Restored for Staff',
message: `${getBaseItemDisplayNameNoOverride(rawName)} is now ${nextHidden ? 'hidden' : 'visible'} on staff buttons.`,
variant: nextHidden ? 'amber' : 'ordered',
durationMs: 2400
});
}

function resetProductNameOverrideToDefault(rawName) {
if (!rawName) return;
if (DEFAULT_PRODUCT_NAME_OVERRIDES_SEED[rawName]) {
productNameOverrides[rawName] = Object.assign({}, DEFAULT_PRODUCT_NAME_OVERRIDES_SEED[rawName], { updatedAt: Date.now() });
} else {
productNameOverrides[rawName] = { staffName: '', supplierName: '', useAuphanForEmail: null, updatedAt: Date.now() };
}
saveSombrerosState(true);
applyAllProductCustomizationsToUI();
renderProductCatalogManagerBody();
}

function deleteCustomProductButton(customId) {
const idx = (customCatalogItems || []).findIndex(c => c && c.id === customId);
if (idx === -1) return;
const item = customCatalogItems[idx];
item.deleted = true;
item.updatedAt = Date.now();
saveSombrerosState(true);
applyAllProductCustomizationsToUI();
renderProductCatalogManagerBody();
showTopToast({
title: 'Custom Button Removed',
message: `Removed "${item.name}" from staff buttons.`,
variant: 'amber',
durationMs: 2400
});
}

function saveNewCustomProductButton() {
const catSel = document.getElementById('prodmgr-new-cat');
const staffInp = document.getElementById('prodmgr-new-staffname');
const supInp = document.getElementById('prodmgr-new-supname');
const emojiInp = document.getElementById('prodmgr-new-emoji');
const unitInp = document.getElementById('prodmgr-new-unit');
const parInp = document.getElementById('prodmgr-new-par');
const qtyInp = document.getElementById('prodmgr-new-defqty');

const catalogKey = catSel ? catSel.value : 'foh-single';
const staffName = String(staffInp ? staffInp.value : '').trim();
const supplierName = String(supInp ? supInp.value : '').trim();
const emoji = String(emojiInp ? emojiInp.value : '').trim() || '📦';
const unit = String(unitInp ? unitInp.value : '').trim() || 'Units';
const par = Math.max(0, Number(parInp ? parInp.value : 1) || 1);
const defQty = Math.max(1, Number(qtyInp ? qtyInp.value : 1) || 1);

if (!staffName) {
showInfo('Enter a product name for the new staff button first.');
return;
}

const newId = 'cust_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
const newItem = {
id: newId,
catalogKey: catalogKey,
name: staffName,
emoji: emoji,
unit: unit,
countUnit: unit,
orderUnit: unit,
par: par,
defaultOrderQty: defQty,
stock: par + 1,
deleted: false,
updatedAt: Date.now()
};
if (!Array.isArray(customCatalogItems)) customCatalogItems = [];
customCatalogItems.push(newItem);

if (supplierName) {
productNameOverrides[staffName] = {
staffName: staffName,
supplierName: supplierName,
useAuphanForEmail: null,
updatedAt: Date.now()
};
}

_prodMgrAddDrawerOpen = false;
_prodMgrFilterCat = catalogKey;
saveSombrerosState(true);
applyAllProductCustomizationsToUI();
renderProductCatalogManagerBody();
showTopToast({
title: '✓ Staff Button Added',
message: `Added "${staffName}" to your catalog buttons!`,
variant: 'ordered',
durationMs: 2800
});
}

function setProductManagerFilter(catKey) {
_prodMgrFilterCat = catKey || 'all';
renderProductCatalogManagerBody();
}

function openProductCatalogManagerModal(initialCat, openAddForm) {
if (!isAdminUser(currentLoggedInUser)) {
requireManagerPIN(() => openProductCatalogManagerModal(initialCat, openAddForm));
return;
}
_prodMgrFilterCat = initialCat || 'all';
_prodMgrAddDrawerOpen = Boolean(openAddForm);
renderProductCatalogManagerBody();
showModal({
title: 'Product Names & Staff Buttons Manager',
text: '',
type: 'custom-editor',
wide: true,
fullscreen: true,
showCancel: false,
confirmLabel: 'Done / Close'
});
}

function renderProductCatalogManagerBody() {
const editorEl = document.getElementById('modal-editor-container');
if (!editorEl) return;
editorEl.style.display = 'flex';
editorEl.style.flexDirection = 'column';

const allEntries = getAllManageableCatalogEntries();
const hiddenCount = allEntries.filter(e => isHubItemHidden(e.name)).length;
const customCount = allEntries.filter(e => e.isCustom).length;

const q = String(_prodMgrSearchTerm || '').trim().toLowerCase();
const filtered = allEntries.filter(e => {
const hidden = isHubItemHidden(e.name);
if (_prodMgrFilterCat === 'hidden' && !hidden) return false;
if (_prodMgrFilterCat === 'custom' && !e.isCustom) return false;
if (_prodMgrFilterCat === 'kitchen' && !['meats', 'kitchen-veggies', 'kitchen-supplies'].includes(e.catKey)) return false;
if (['meats', 'kitchen-veggies', 'kitchen-supplies', 'foh-veggies', 'foh-single', 'boh-single'].includes(_prodMgrFilterCat) && e.catKey !== _prodMgrFilterCat) return false;
if (q) {
const ov = findProductNameOverride(e.name);
const aup = getAuphanFormattedEmailNameForHubItem(e.name);
const hay = `${e.name} ${e.catLabel} ${(ov && ov.rec && ov.rec.staffName) || ''} ${(ov && ov.rec && ov.rec.supplierName) || ''} ${aup}`.toLowerCase();
if (!hay.includes(q)) return false;
}
return true;
});

const tabs = [
{ k: 'all', lbl: `All (${allEntries.length})` },
{ k: 'meats', lbl: 'Meats' },
{ k: 'kitchen-veggies', lbl: 'Kitchen Veggies' },
{ k: 'kitchen-supplies', lbl: 'Kitchen Dry Goods' },
{ k: 'foh-veggies', lbl: 'FOH Veggies' },
{ k: 'foh-single', lbl: 'FOH Supplies' },
{ k: 'boh-single', lbl: 'BOH Containers' },
{ k: 'hidden', lbl: `Hidden (${hiddenCount})` },
...(customCount > 0 ? [{ k: 'custom', lbl: `Custom (${customCount})` }] : [])
].map(t => `<button type="button" class="co-subtle-toggle-btn ${_prodMgrFilterCat === t.k ? 'active-chip' : ''}" onclick="setProductManagerFilter('${t.k}')">${t.lbl}</button>`).join('');

const addDrawerHtml = _prodMgrAddDrawerOpen ? `
<div style="background:rgba(16,185,129,0.08); border:1.5px solid rgba(16,185,129,0.5); border-radius:11px; padding:11px 13px; margin-bottom:10px; flex-shrink:0;">
<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
<span style="font-size:11.5px; font-weight:900; color:var(--green-zone); text-transform:uppercase;">＋ Add New Staff Button</span>
<button type="button" onclick="_prodMgrAddDrawerOpen=false; renderProductCatalogManagerBody();" style="background:none; border:none; color:var(--text-muted); font-size:13px; font-weight:800; cursor:pointer;">✕</button>
</div>
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(155px, 1fr)); gap:8px; margin-bottom:8px;">
<div>
<label style="display:block; font-size:10px; font-weight:800; color:var(--text-muted); margin-bottom:2px;">Which Screen / Section?</label>
<select id="prodmgr-new-cat" class="notes-box" style="min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12px;">
<option value="foh-single">FOH Store Supplies</option>
<option value="boh-single">BOH Containers</option>
<option value="foh-veggies">FOH Cashier Veggies</option>
<option value="kitchen-veggies">Kitchen Vegetables</option>
<option value="kitchen-supplies">Kitchen Dry Goods / Pantry</option>
</select>
</div>
<div>
<label style="display:block; font-size:10px; font-weight:800; color:var(--text-main); margin-bottom:2px;">Staff App Button Name *</label>
<input type="text" id="prodmgr-new-staffname" placeholder="e.g. Paper Napkins Small" class="notes-box" style="min-height:34px; margin-bottom:0; padding:5px 9px; font-size:12.5px;">
</div>
<div>
<label style="display:block; font-size:10px; font-weight:800; color:var(--brand-teal); margin-bottom:2px;">Supplier Email Name (Optional)</label>
<input type="text" id="prodmgr-new-supname" placeholder="Leave blank to use App Name / Auphan" class="notes-box" style="min-height:34px; margin-bottom:0; padding:5px 9px; font-size:12.5px;">
</div>
</div>
<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:flex-end;">
<div style="width:68px;">
<label style="display:block; font-size:10px; font-weight:700; color:var(--text-muted); margin-bottom:2px;">Emoji</label>
<input type="text" id="prodmgr-new-emoji" value="📦" class="notes-box" style="min-height:34px; margin-bottom:0; padding:5px; font-size:15px; text-align:center;">
</div>
<div style="flex:1; min-width:110px;">
<label style="display:block; font-size:10px; font-weight:700; color:var(--text-muted); margin-bottom:2px;">Unit (e.g. Cases, Packs, kg)</label>
<input type="text" id="prodmgr-new-unit" value="Cases" class="notes-box" style="min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12.5px;">
</div>
<div style="width:74px;">
<label style="display:block; font-size:10px; font-weight:700; color:var(--text-muted); margin-bottom:2px;">Par Level</label>
<input type="number" min="0" id="prodmgr-new-par" value="1" class="notes-box" style="min-height:34px; margin-bottom:0; padding:5px 7px; font-size:12.5px; text-align:center;">
</div>
<div style="width:82px;">
<label style="display:block; font-size:10px; font-weight:700; color:var(--text-muted); margin-bottom:2px;">Order Qty</label>
<input type="number" min="1" id="prodmgr-new-defqty" value="1" class="notes-box" style="min-height:34px; margin-bottom:0; padding:5px 7px; font-size:12.5px; text-align:center;">
</div>
<button type="button" onclick="saveNewCustomProductButton()" class="btn btn-green" style="flex:none; height:34px; padding:0 16px; font-size:12px; border-radius:8px;">Save Button ✓</button>
</div>
</div>
` : '';

const rowsHtml = filtered.map(e => {
const escRaw = String(e.name).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const hidden = isHubItemHidden(e.name);
const ovObj = findProductNameOverride(e.name);
const rec = ovObj ? ovObj.rec : null;
const staffVal = (rec && rec.staffName) ? rec.staffName : '';
const supVal = (rec && rec.supplierName) ? rec.supplierName : '';
const aupName = getAuphanFormattedEmailNameForHubItem(e.name);
const isPkg = isPackagingOrSupplyItemForEmail(e.name, e.catKey);
const effectiveEmailPreview = getSupplierEmailNameForHubItem(e.name, e.catKey);
const baseLabel = getBaseItemDisplayNameNoOverride(e.name);
const usingAuphanAuto = Boolean(
!supVal && aupName && (
(rec && rec.useAuphanForEmail === true) ||
((!rec || rec.useAuphanForEmail !== false) && useAuphanNamesForPackagingEmails !== false && isPkg)
)
);
const supPlaceholder = usingAuphanAuto
? `Auto (Auphan): ${aupName}`
: `Same as Staff App Name (${staffVal || baseLabel})`;

const aupPillHtml = aupName
? `<button type="button" onclick="saveProductNameOverrideField('${escRaw}', 'useAuphanForEmail', ${usingAuphanAuto ? 'false' : 'true'}); renderProductCatalogManagerBody();" style="padding:2px 8px; border-radius:999px; font-size:10px; font-weight:800; cursor:pointer; background:${usingAuphanAuto ? 'rgba(32,227,178,0.16)' : 'var(--bg-layer-2)'}; border:1px solid ${usingAuphanAuto ? 'var(--brand-teal)' : 'var(--card-border)'}; color:${usingAuphanAuto ? 'var(--brand-teal)' : 'var(--text-muted)'};" title="Toggle using linked Auphan product name + SKU in vendor emails">${usingAuphanAuto ? '☁ Email uses Auphan' : '☁ Use Auphan in Email'}</button>`
: '';

return `<div style="padding:10px 12px; background:${hidden ? 'rgba(239,68,68,0.05)' : 'var(--bg-dark)'}; border:1px solid ${hidden ? 'rgba(239,68,68,0.35)' : 'var(--card-border)'}; border-left:3.5px solid ${hidden ? 'var(--red-zone)' : 'var(--brand-teal)'}; border-radius:10px; margin-bottom:7px; opacity:${hidden ? '0.78' : '1'};">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:7px;">
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:6px; min-width:0;">
<span style="font-size:15px;">${escapeCashOutHtml(e.emoji)}</span>
<strong style="font-size:13px; color:var(--text-main);">${escapeCashOutHtml(staffVal || baseLabel)}</strong>
<span style="font-size:9.5px; font-weight:800; padding:1px 7px; border-radius:999px; background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-secondary);">${escapeCashOutHtml(e.catLabel)}</span>
${e.isCustom ? `<span style="font-size:9.5px; font-weight:800; padding:1px 7px; border-radius:999px; background:rgba(16,185,129,0.14); color:var(--green-zone);">Custom</span>` : ''}
${aupPillHtml}
</div>
<div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
<button type="button" onclick="toggleProductHiddenFromStaff('${escRaw}')" style="padding:4px 9px; border-radius:7px; font-size:10.5px; font-weight:800; cursor:pointer; background:${hidden ? 'rgba(16,185,129,0.16)' : 'rgba(239,68,68,0.12)'}; border:1px solid ${hidden ? 'var(--green-zone)' : 'rgba(239,68,68,0.45)'}; color:${hidden ? 'var(--green-zone)' : 'var(--red-zone)'};">
${hidden ? '↻ Restore Button' : '🚫 Hide from Staff'}
</button>
${e.isCustom ? `<button type="button" onclick="deleteCustomProductButton('${escapeCashOutHtml(e.customId)}')" style="padding:4px 8px; border-radius:7px; font-size:10.5px; font-weight:800; cursor:pointer; background:rgba(239,68,68,0.18); border:1px solid rgba(239,68,68,0.5); color:var(--red-zone);" title="Delete custom button">🗑</button>` : ''}
${(staffVal || supVal) ? `<button type="button" onclick="resetProductNameOverrideToDefault('${escRaw}')" style="background:none; border:none; color:var(--text-muted); font-size:10.5px; font-weight:700; cursor:pointer; text-decoration:underline;">Reset</button>` : ''}
</div>
</div>
<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
<div>
<label style="display:block; font-size:9.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:2px;">Staff App Button Name</label>
<input type="text" value="${escapeCashOutHtml(staffVal)}" placeholder="${escapeCashOutHtml(baseLabel)}" onchange="saveProductNameOverrideField('${escRaw}', 'staffName', this.value); renderProductCatalogManagerBody();" class="notes-box" style="min-height:33px; margin-bottom:0; padding:5px 8px; font-size:12px;">
</div>
<div>
<label style="display:block; font-size:9.5px; font-weight:800; color:var(--brand-teal); text-transform:uppercase; margin-bottom:2px;">Supplier Email Name</label>
<input type="text" value="${escapeCashOutHtml(supVal)}" placeholder="${escapeCashOutHtml(supPlaceholder)}" onchange="saveProductNameOverrideField('${escRaw}', 'supplierName', this.value); renderProductCatalogManagerBody();" class="notes-box" style="min-height:33px; margin-bottom:0; padding:5px 8px; font-size:12px;">
</div>
</div>
<div style="font-size:10px; color:var(--text-muted); margin-top:4px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
<span>Email will send: <strong style="color:var(--text-secondary);">${escapeCashOutHtml(effectiveEmailPreview)}</strong></span>
${aupName ? `<span>Auphan: ${escapeCashOutHtml(aupName)}</span>` : `<span>Internal key: ${escapeCashOutHtml(baseLabel)}</span>`}
</div>
</div>`;
}).join('');

editorEl.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px; padding:9px 12px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px; flex-shrink:0;">
<label style="display:flex; align-items:center; gap:8px; font-size:11.5px; color:var(--text-main); cursor:pointer; flex:1; min-width:220px;">
<input type="checkbox" ${useAuphanNamesForPackagingEmails !== false ? 'checked' : ''} onchange="toggleUseAuphanNamesForPackagingEmails(this.checked); renderProductCatalogManagerBody();" style="width:16px; height:16px; accent-color:var(--brand-teal);">
<span>Auto-use <strong>Auphan POS names &amp; SKUs</strong> in emails for linked BOH/FOH single-use supplies</span>
</label>
<button type="button" onclick="_prodMgrAddDrawerOpen = !_prodMgrAddDrawerOpen; renderProductCatalogManagerBody();" class="btn btn-green" style="flex:none; padding:7px 13px; font-size:11.5px; border-radius:8px;">
${_prodMgrAddDrawerOpen ? 'Close Add Form' : '＋ Add New Product Button'}
</button>
</div>
${addDrawerHtml}
<div style="display:flex; gap:5px; flex-wrap:wrap; margin-bottom:8px; flex-shrink:0;">${tabs}</div>
<input type="text" class="notes-box" style="min-height:36px; margin-bottom:9px; padding:6px 11px; font-size:12.5px; flex-shrink:0;" value="${escapeCashOutHtml(_prodMgrSearchTerm)}" placeholder="Search products (e.g. Beef, Paper Bag, Tacos x4, Cilantro)…" oninput="_prodMgrSearchTerm = this.value; renderProductCatalogManagerBody();">
<div style="flex:1; min-height:0; overflow-y:auto; -webkit-overflow-scrolling:touch; padding-right:4px;">
${rowsHtml || '<div style="padding:18px; text-align:center; font-size:12.5px; color:var(--text-muted);">No items match this filter.</div>'}
</div>`;
}

// Wrap tItem, generateDistributorDrafts, and switchView cleanly for v168
(function installProductNamingAndCatalogHooksV168() {
if (typeof tItem === 'function' && !tItem._v168NameWrapped) {
window._v168OrigTItem = tItem;
tItem = function(rawName) {
const customStaff = getCustomStaffNameForHubItem(rawName);
if (customStaff) return customStaff;
return window._v168OrigTItem.apply(this, arguments);
};
tItem._v168NameWrapped = true;
}

if (typeof generateDistributorDrafts === 'function' && !generateDistributorDrafts._v168EmailWrapped) {
const _origGenDrafts = generateDistributorDrafts;
generateDistributorDrafts = function(itemsObj, staffName, timeStr, notes, orderType) {
const drafts = _origGenDrafts.apply(this, arguments);
if (!Array.isArray(drafts) || !itemsObj) return drafts;
const keys = Object.keys(itemsObj || {});
if (keys.length === 0) return drafts;
drafts.forEach(d => {
if (!d || !d.bodyText) return;
let nextBody = d.bodyText;
const secHint = d.distKey === 'packaging' ? 'boh' : (d.distKey === 'butcher' ? 'meats' : 'veggies');
keys.forEach(k => {
const supName = getSupplierEmailNameForHubItem(k, secHint);
if (!supName || supName === k) return;
const escRegex = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
nextBody = nextBody.replace(new RegExp('•\\s*' + escRegex + ':', 'g'), '• ' + supName + ':');
});
if (nextBody !== d.bodyText) {
d.bodyText = nextBody;
const ccQuery = d.ccEmail ? `&cc=${encodeURIComponent(d.ccEmail)}` : '';
d.gmailUrl = 'ht' + 'tps:' + '/' + '/mail.google.com/mail/u/0/?fs=1&tf=cm&source=mailto&to=' + encodeURIComponent(d.recipientEmail || '') + ccQuery + '&su=' + encodeURIComponent(d.subject || '') + '&body=' + encodeURIComponent(nextBody);
d.mailtoUrl = 'mail' + 'to:' + (d.recipientEmail || '') + '?subject=' + encodeURIComponent(d.subject || '') + ccQuery + '&body=' + encodeURIComponent(nextBody);
}
});
return drafts;
};
generateDistributorDrafts._v168EmailWrapped = true;
}

if (typeof switchView === 'function' && !switchView._v168CatalogWrapped) {
const _origSw = switchView;
switchView = function(viewName) {
if (viewName === 'foh-veggies' || viewName === 'foh-single' || viewName === 'boh-single' || viewName === 'home') {
syncDepartmentCatalogsWithUserCustomization();
}
const res = _origSw.apply(this, arguments);
if (viewName === 'order') {
applyKitchenOrderButtonsCustomization();
}
return res;
};
switchView._v168CatalogWrapped = true;
}

if (typeof bootSombrerosApp === 'function' && !bootSombrerosApp._v168CatalogWrapped) {
const _origBoot = bootSombrerosApp;
bootSombrerosApp = function() {
syncDepartmentCatalogsWithUserCustomization();
applyKitchenOrderButtonsCustomization();
return _origBoot.apply(this, arguments);
};
bootSombrerosApp._v168CatalogWrapped = true;
}
})();


// =========================================================================
// G) VENDOR-SENT SYNC FIX & GROCERY STORE RESTOCK MODULE (v169)
// =========================================================================
(function() {
function _v169SyncVendorSentToItems() {
if (typeof sessionHistory === 'undefined' || !Array.isArray(sessionHistory)) return false;
if (typeof getSessionVendorSummary !== 'function' || typeof classifyDistributorForItem !== 'function') return false;
let changed = false;
sessionHistory.forEach(s => {
if (!s || !s.items) return;
const st = s.orderStatus || 'requested';
if (st === 'received' || st === 'cancelled' || st === 'synced') return;
const vSum = getSessionVendorSummary(s);
const sent = (vSum && Array.isArray(vSum.sentVendors)) ? vSum.sentVendors : [];
if (!sent.length && st !== 'ordered') return;
Object.keys(s.items).forEach(k => {
const it = s.items[k];
if (!it || typeof it !== 'object') return;
const vKey = classifyDistributorForItem(k, s.type || '');
if ((st === 'ordered' || sent.indexOf(vKey) !== -1) && (!it.itemStatus || it.itemStatus === 'requested')) {
it.itemStatus = 'ordered';
if (!it.orderedAt) it.orderedAt = s.orderedAt || Date.now();
if (!it.orderedBy) it.orderedBy = s.orderedBy || (typeof currentLoggedInUser !== 'undefined' ? currentLoggedInUser : 'Admin');
if (!it.orderedQty) it.orderedQty = it.qty;
changed = true;
}
});
});
return changed;
}

if (typeof buildCombinedOpenOrdersData === 'function' && !buildCombinedOpenOrdersData._v169VendorSyncWrapped) {
const _origBuildCombined = buildCombinedOpenOrdersData;
buildCombinedOpenOrdersData = function() {
_v169SyncVendorSentToItems();
return _origBuildCombined.apply(this, arguments);
};
buildCombinedOpenOrdersData._v169VendorSyncWrapped = true;
}

if (typeof markSessionVendorAsOrdered === 'function' && !markSessionVendorAsOrdered._v169VendorSyncWrapped) {
const _origMarkVendor = markSessionVendorAsOrdered;
markSessionVendorAsOrdered = function() {
const res = _origMarkVendor.apply(this, arguments);
if (_v169SyncVendorSentToItems()) {
if (typeof saveSombrerosState === 'function') saveSombrerosState(true);
if (typeof renderCombinedOpenOrdersTopCard === 'function') renderCombinedOpenOrdersTopCard();
}
return res;
};
markSessionVendorAsOrdered._v169VendorSyncWrapped = true;
}
})();

const SOMBREROS_GROCERY_BASE_SUPPLIERS = [
'Don Chendo', 'Horizonte', 'La Molienda', 'Mixteca', 'GonzaLatin',
'Santa Rosa', 'Epsilon', 'The Grand Mexican', 'Sonora Querida',
'Freshpoint', 'Lion', 'Direct / Local', 'Direct (Seasonal / Dia de Muertos)',
'Walmart', 'Save-On-Foods', 'Victoria', 'No Way Jose', 'Columbus',
'Mexican Factory', 'Persia Foods', 'Sunrise', 'Trimpac', 'Unassigned'
];

let _grocerySupplierMapCache = { loaded: false, loading: false, bySku: {}, byName: {}, suppliers: [] };
let _groceryDashExpanded = false;
let _groceryDashSearch = '';
let _groceryDashDraft = [];
let _groceryDashNote = '';
let _groceryHistSupplierFilter = 'all';
let _groceryHistSearch = '';
let _groceryHistSelectedIds = {};
let _groceryHistDeliveredOpen = false;
let _groceryCameraScannerInstance = null;
let _groceryCameraTargetMode = 'dashboard';

function normalizeGrocerySkuDigits(raw) {
const s = String(raw || '').trim();
if (!s) return '';
const digits = s.replace(/[^0-9]/g, '');
if (!digits) return s.toLowerCase();
return digits.replace(/^0+/, '') || digits;
}

function normalizeGroceryProdName(raw) {
return String(raw || '').toLowerCase()
.replace(/[ñ]/gi, 'n')
.replace(/[áàä]/gi, 'a')
.replace(/[éèë]/gi, 'e')
.replace(/[íìï]/gi, 'i')
.replace(/[óòö]/gi, 'o')
.replace(/[úùü]/gi, 'u')
.replace(/[^a-z0-9]+/g, ' ')
.trim();
}

function cleanGrocerySupplierFromPoClient(poRaw, apiSup) {
const po = String(poRaw || '').trim();
const sup = String(apiSup || '').trim();
if (po) {
if (/\b(don\s*chendo?|donchend|d\.?\s*c\.?)\b/i.test(po) || /^SA\d{4,}/i.test(po)) return 'Don Chendo';
if (/\b(horizonte|horizante|hor)\b/i.test(po)) return 'Horizonte';
if (/\b(la\s*molienda|molienda|mol)\b/i.test(po)) return 'La Molienda';
if (/\b(mixteca|mix)\b/i.test(po)) return 'Mixteca';
if (/\b(gonzalatin|gonza|gon)\b/i.test(po)) return 'GonzaLatin';
if (/\b(santa\s*r(osa)?|sr)\b/i.test(po)) return 'Santa Rosa';
if (/\b(fresh\s*point|fp|veggies)\b/i.test(po)) return 'Freshpoint';
if (/\b(epsilon)\b/i.test(po)) return 'Epsilon';
if (/\b(the\s*)?grand\s*mexican\b/i.test(po)) return 'The Grand Mexican';
if (/\b(sonora(\s*querida)?)\b/i.test(po)) return 'Sonora Querida';
if (/\b(lion)\b/i.test(po)) return 'Lion';
if (/\b(walmart)\b/i.test(po)) return 'Walmart';
if (/\b(save\s*on)\b/i.test(po)) return 'Save-On-Foods';
if (/\b(victoria)\b/i.test(po)) return 'Victoria';
if (/\b(no\s*way\s*jose)\b/i.test(po)) return 'No Way Jose';
if (/\b(columbus)\b/i.test(po)) return 'Columbus';
if (/\b(mexican\s*factory)\b/i.test(po)) return 'Mexican Factory';
if (/\b(dia\s*muertos|day\s*of\s*the\s*dead)\b/i.test(po)) return 'Direct (Seasonal / Dia de Muertos)';
if (/\b(directo?|direct\s*purchase|personal\s*purchase)\b/i.test(po)) return 'Direct / Local';
}
if (sup && !/^(cash\s*purchases|no\s*reordenar|unassigned)$/i.test(sup)) {
if (/molienda/i.test(sup)) return 'La Molienda';
if (/horizonte/i.test(sup)) return 'Horizonte';
if (/don\s*chendo/i.test(sup)) return 'Don Chendo';
if (/mixteca/i.test(sup)) return 'Mixteca';
if (/gonzalatin/i.test(sup)) return 'GonzaLatin';
if (/santa\s*rosa/i.test(sup)) return 'Santa Rosa';
if (/epsilon/i.test(sup)) return 'Epsilon';
if (/grand\s*mexican/i.test(sup)) return 'The Grand Mexican';
if (/sonora/i.test(sup)) return 'Sonora Querida';
return sup;
}
return '';
}

function getAllGrocerySupplierOptions() {
const set = {};
SOMBREROS_GROCERY_BASE_SUPPLIERS.forEach(s => { set[s] = true; });
(_grocerySupplierMapCache.suppliers || []).forEach(s => { if (s) set[s] = true; });
Object.keys(grocerySupplierEmails || {}).forEach(s => { if (s) set[s] = true; });
Object.values(grocerySupplierOverrides || {}).forEach(s => { if (s) set[s] = true; });
(groceryRestockOrders || []).forEach(g => { if (g && g.supplier) set[g.supplier] = true; });
const list = Object.keys(set).filter(s => s && s !== 'Unassigned').sort((a, b) => a.localeCompare(b));
list.push('Unassigned');
return list;
}

function resolveGrocerySupplierForItem(item) {
if (!item) return 'Unassigned';
const sku = String(item.sku || '').trim();
const skuNorm = normalizeGrocerySkuDigits(sku);
const prod = String(item.product || item.name || '').trim();
const prodLow = prod.toLowerCase();
const prodNorm = normalizeGroceryProdName(prod);

// 1. User's permanent override always wins
const ov = grocerySupplierOverrides || {};
if (sku && ov['sku:' + sku]) return ov['sku:' + sku];
if (skuNorm && ov['sku:' + skuNorm]) return ov['sku:' + skuNorm];
if (prodLow && ov['name:' + prodLow]) return ov['name:' + prodLow];

// 2. Auphan_Supplier_Map sheet cache
const bySku = _grocerySupplierMapCache.bySku || {};
const byName = _grocerySupplierMapCache.byName || {};
if (sku && bySku[sku]) return bySku[sku];
if (skuNorm && bySku[skuNorm]) return bySku[skuNorm];
if (prodLow && byName[prodLow]) return byName[prodLow];

// 3. Item's own supplier from Auphan catalog (ignoring Cash Purchases / NO REORDENAR)
const cleanedApi = cleanGrocerySupplierFromPoClient('', item.supplier || '');
if (cleanedApi) return cleanedApi;

// 4. Quick brand hints
if (/sonora.*chorizo|chorizo.*sonora/i.test(prodNorm)) return 'Sonora Querida';
if (/santa\s*rosa/i.test(prodNorm)) return 'Santa Rosa';

return 'Unassigned';
}

function fetchGrocerySupplierMapIfNeeded(forceReload, onDone) {
if (!forceReload && _grocerySupplierMapCache.loaded) {
if (typeof onDone === 'function') onDone(_grocerySupplierMapCache);
return;
}
if (_grocerySupplierMapCache.loading && !forceReload) return;
_grocerySupplierMapCache.loading = true;
const finish = (res) => {
_grocerySupplierMapCache.loading = false;
if (res && res.ok) {
const bySku = {};
Object.keys(res.bySku || {}).forEach(k => {
bySku[k] = res.bySku[k];
const normD = normalizeGrocerySkuDigits(k);
if (normD && !bySku[normD]) bySku[normD] = res.bySku[k];
});
_grocerySupplierMapCache = {
loaded: true,
loading: false,
bySku: bySku,
byName: res.byName || {},
suppliers: Array.isArray(res.suppliers) ? res.suppliers : []
};
// Backfill any currently Unassigned open grocery orders cleanly
let updatedAny = false;
(groceryRestockOrders || []).forEach(g => {
if (!g || g.status === 'received' || g.status === 'cancelled') return;
if (!g.supplier || g.supplier === 'Unassigned') {
const found = resolveGrocerySupplierForItem(g);
if (found && found !== 'Unassigned') {
g.supplier = found;
g.updatedAt = Date.now();
updatedAny = true;
}
}
});
if (updatedAny && typeof saveSombrerosState === 'function') saveSombrerosState(false);
if (typeof renderGroceryRestockOrdersSection === 'function') renderGroceryRestockOrdersSection();
if (typeof renderCashierHomeGroceryCard === 'function') renderCashierHomeGroceryCard();
}
if (typeof onDone === 'function') onDone(_grocerySupplierMapCache);
};

if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run
.withSuccessHandler(finish)
.withFailureHandler(() => finish(null))
.getAuphanGrocerySupplierMap();
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(`${cloudWebAppUrl}${sep}action=getGrocerySupplierMap&t=${Date.now()}`)
.then(r => r.json())
.then(finish)
.catch(() => finish(null));
} else {
finish(null);
}
}

function getOpenGroceryOrderForItem(item) {
if (!item) return null;
const sku = String(item.sku || '').trim();
const skuNorm = normalizeGrocerySkuDigits(sku);
const prodNorm = normalizeGroceryProdName(item.product || item.name || '');
return (groceryRestockOrders || []).find(g => {
if (!g) return false;
const st = String(g.status || 'requested');
if (st === 'received' || st === 'cancelled') return false;
if (sku && g.sku && String(g.sku).trim() === sku) return true;
if (skuNorm && g.sku && normalizeGrocerySkuDigits(g.sku) === skuNorm) return true;
if (prodNorm && normalizeGroceryProdName(g.product || '') === prodNorm) return true;
return false;
}) || null;
}

function getGroceryCatalogPool() {
const pool = (typeof buildAuphanMergedCatalogPool === 'function') ? buildAuphanMergedCatalogPool() : (auphanCatalogCache || []);
return pool.filter(it => it && it.product && !/DO NOT USE/i.test(String(it.product || '')));
}

function getAllCodesForGroceryItem(it) {
if (!it || typeof it !== 'object') return [];
const codes = [];
const pushRaw = (val) => {
if (Array.isArray(val)) {
val.forEach(pushRaw);
return;
}
const s = String(val || '').trim();
if (!s) return;
s.split(/[,;|\s]+/).forEach(tok => {
const t = tok.trim();
if (t && codes.indexOf(t) === -1) codes.push(t);
});
};
pushRaw(it.allCodes);
pushRaw(it.sku);
pushRaw(it.barcode);
pushRaw(it.upc);
pushRaw(it.ean);
return codes;
}

function findGroceryCatalogItemByBarcode(codeRaw) {
const clean = String(codeRaw || '').trim();
if (!clean) return null;
const cleanLow = clean.toLowerCase();
const digitsOnly = clean.replace(/[^0-9]/g, '');
const normDigits = normalizeGrocerySkuDigits(clean);
const pool = getGroceryCatalogPool();

// 1. Exact string match across sku, barcode, upc, ean, allCodes[]
let exact = pool.find(it => getAllCodesForGroceryItem(it).some(c => c.toLowerCase() === cleanLow));
if (exact) return exact;

if (normDigits && normDigits.length >= 4) {
// 2. Normalized digits match (ignores leading zeros, dashes, spaces — e.g. 12-digit UPC-A == 13-digit EAN-13 with leading 0)
exact = pool.find(it => getAllCodesForGroceryItem(it).some(c => normalizeGrocerySkuDigits(c) === normDigits));
if (exact) return exact;

// 3. Check-digit-tolerant match (11 vs 12 digits, 12 vs 13 digits — covers POS scanners dropping check digit)
if (normDigits.length >= 10) {
const noCheck = normDigits.slice(0, -1);
const digitsNoCheck = digitsOnly.length >= 11 ? digitsOnly.slice(0, -1).replace(/^0+/, '') : '';
exact = pool.find(it => getAllCodesForGroceryItem(it).some(c => {
const sNorm = normalizeGrocerySkuDigits(c);
if (!sNorm || sNorm.length < 9) return false;
if (sNorm === noCheck || (digitsNoCheck && sNorm === digitsNoCheck)) return true;
if (sNorm.length >= 10 && sNorm.slice(0, -1) === normDigits) return true;
if (sNorm.length >= 10 && noCheck && sNorm.slice(0, -1) === noCheck) return true;
return false;
}));
if (exact) return exact;
}
}
return null;
}

function playGroceryScanBeep() {
try {
const AudioCtx = window.AudioContext || window.webkitAudioContext;
if (!AudioCtx) return;
const ctx = new AudioCtx();
const osc = ctx.createOscillator();
const gain = ctx.createGain();
osc.type = 'sine';
osc.frequency.value = 920;
gain.gain.value = 0.08;
osc.connect(gain);
gain.connect(ctx.destination);
osc.start();
setTimeout(() => { osc.stop(); ctx.close(); }, 110);
} catch (e) {}
}

function addGroceryItemToDashDraft(itemObj, addQty = 1) {
if (!itemObj || !itemObj.product) return;
const sku = String(itemObj.sku || '').trim();
const prod = String(itemObj.product || '').trim();
const prodNorm = normalizeGroceryProdName(prod);
const supplier = resolveGrocerySupplierForItem(itemObj);

const existingDraft = _groceryDashDraft.find(d =>
(sku && d.sku && d.sku === sku) || normalizeGroceryProdName(d.product) === prodNorm
);
if (existingDraft) {
existingDraft.qty = Math.max(1, Number(existingDraft.qty || 1) + Number(addQty || 1));
} else {
_groceryDashDraft.push({
product: prod,
sku: sku,
productId: String(itemObj.productId || '').trim(),
supplier: supplier,
category: String(itemObj.category || '').trim(),
stock: itemObj.stock !== undefined ? itemObj.stock : null,
imageUrl: itemObj.imageUrl || '',
qty: Math.max(1, Number(addQty || 1)),
unit: 'Units'
});
}
renderCashierHomeGroceryCard();
if (document.getElementById('grocery-quick-modal-body')) renderGroceryQuickAddModalBody();
}

function stepGroceryDashDraftQty(idx, delta) {
const row = _groceryDashDraft[idx];
if (!row) return;
row.qty = Math.max(1, Number(row.qty || 1) + delta);
renderCashierHomeGroceryCard();
if (document.getElementById('grocery-quick-modal-body')) renderGroceryQuickAddModalBody();
}

function setGroceryDashDraftUnit(idx, val) {
const row = _groceryDashDraft[idx];
if (!row) return;
row.unit = val || 'Units';
}

function removeGroceryDashDraftRow(idx) {
_groceryDashDraft.splice(idx, 1);
renderCashierHomeGroceryCard();
if (document.getElementById('grocery-quick-modal-body')) renderGroceryQuickAddModalBody();
}

function bumpExistingGroceryOrderQty(orderId, delta) {
const g = (groceryRestockOrders || []).find(x => x && x.id === orderId);
if (!g) return;
g.qty = Math.max(1, Number(g.qty || 1) + delta);
g.updatedAt = Date.now();
if (delta > 0 && currentLoggedInUser && String(g.requestedBy || '').indexOf(currentLoggedInUser) === -1) {
g.requestedBy = (g.requestedBy ? g.requestedBy + ' + ' : '') + currentLoggedInUser;
}
saveSombrerosState(true);
renderCashierHomeGroceryCard();
renderGroceryRestockOrdersSection();
if (document.getElementById('grocery-quick-modal-body')) renderGroceryQuickAddModalBody();
showTopToast({
title: currentLang === 'es' ? '✓ Cantidad Actualizada' : '✓ Quantity Updated',
message: `${g.product}: now ${g.qty} ${g.unit || 'Units'}`,
variant: 'ordered',
durationMs: 2400
});
}

function handleGrocerySearchKeydown(evt, sourceMode) {
if (!evt || evt.key !== 'Enter') return;
evt.preventDefault();
const rawVal = String(evt.target.value || '').trim();
if (!rawVal) return;

const finishLookup = () => {
const matched = findGroceryCatalogItemByBarcode(rawVal);
if (matched) {
playGroceryScanBeep();
const openOrd = getOpenGroceryOrderForItem(matched);
if (openOrd) {
showTopToast({
title: currentLang === 'es' ? '⚠ Ya Solicitado' : '⚠ Already Requested',
message: `${matched.product} is already ${openOrd.status === 'ordered' ? 'Ordered' : 'Requested'} (×${openOrd.qty}). Tap +1 below if you need more.`,
variant: 'amber',
durationMs: 3600
});
_groceryDashSearch = matched.sku || matched.product;
if (evt.target) evt.target.value = _groceryDashSearch;
if (sourceMode === 'modal') renderGroceryQuickAddModalBody();
else renderCashierHomeGroceryCard();
} else {
addGroceryItemToDashDraft(matched, 1);
_groceryDashSearch = '';
if (evt.target) evt.target.value = '';
showTopToast({
title: '✓ Scanned & Added',
message: `${matched.product} (${resolveGrocerySupplierForItem(matched)})`,
variant: 'ordered',
durationMs: 2200
});
if (sourceMode === 'modal') renderGroceryQuickAddModalBody();
else renderCashierHomeGroceryCard();
setTimeout(() => {
const inpId = sourceMode === 'modal' ? 'grocery-modal-search-input' : 'grocery-dash-search-input';
const el = document.getElementById(inpId);
if (el) el.focus();
}, 40);
}
return;
}

// If only 1 text search match exists, add it on Enter
const pool = getGroceryCatalogPool();
const terms = rawVal.toLowerCase().split(/\s+/).filter(Boolean);
const hits = pool.filter(it => {
const hay = `${it.product || ''} ${it.sku || ''} ${it.supplier || ''} ${it.category || ''}`.toLowerCase();
return terms.every(t => hay.indexOf(t) !== -1);
});
if (hits.length === 1) {
addGroceryItemToDashDraft(hits[0], 1);
_groceryDashSearch = '';
if (evt.target) evt.target.value = '';
if (sourceMode === 'modal') renderGroceryQuickAddModalBody();
else renderCashierHomeGroceryCard();
} else if (/^\d{5,}$/.test(rawVal)) {
showTopToast({
title: 'Barcode Not Found in Auphan',
message: `SKU ${rawVal} wasn't found in the cached catalog. Tap "+ Custom Item" or refresh Auphan catalog.`,
variant: 'amber',
durationMs: 3600
});
}
};

if (!auphanCatalogCache || auphanCatalogCache.length === 0) {
fetchAuphanCatalogIfNeeded(finishLookup);
} else {
finishLookup();
}
}

function promptAddCustomGroceryItemToDraft(prefillNameOrSku) {
const isEs = currentLang === 'es';
const pre = String(prefillNameOrSku || _groceryDashSearch || '').trim();
const isDigits = /^\d{5,}$/.test(pre);
const prodName = window.prompt(isEs ? 'Nombre del producto de tienda:' : 'Grocery product name:', isDigits ? '' : pre);
if (!prodName || !prodName.trim()) return;
const qtyRaw = window.prompt(isEs ? '¿Cuántas unidades o cajas pedir?' : 'Quantity to order:', '1');
const qty = Math.max(1, parseInt(qtyRaw, 10) || 1);
addGroceryItemToDashDraft({
product: prodName.trim(),
sku: isDigits ? pre : '',
productId: '',
supplier: 'Unassigned',
category: 'Grocery'
}, qty);
_groceryDashSearch = '';
renderCashierHomeGroceryCard();
if (document.getElementById('grocery-quick-modal-body')) renderGroceryQuickAddModalBody();
}

function submitGroceryDashDraft(fromModal = false) {
if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) {
if (typeof notifyTrainingModeBlocked === 'function') notifyTrainingModeBlocked();
return;
}
if (!_groceryDashDraft || _groceryDashDraft.length === 0) {
showInfo(currentLang === 'es' ? 'Escanea o agrega al menos un producto primero.' : 'Scan or add at least one product first.');
return;
}
const noteInpId = fromModal ? 'grocery-modal-note-input' : 'grocery-dash-note-input';
const noteVal = String((document.getElementById(noteInpId)?.value || _groceryDashNote || '')).trim();
const now = Date.now();
const dateKey = getLocalDateKey();
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const staff = currentLoggedInUser || 'Staff';

const submittedNames = [];
_groceryDashDraft.forEach((d, idx) => {
const existingOpen = getOpenGroceryOrderForItem(d);
if (existingOpen && existingOpen.status === 'requested') {
existingOpen.qty = Math.max(1, Number(existingOpen.qty || 1) + Number(d.qty || 1));
existingOpen.updatedAt = now;
if (String(existingOpen.requestedBy || '').indexOf(staff) === -1) {
existingOpen.requestedBy = (existingOpen.requestedBy ? existingOpen.requestedBy + ' + ' : '') + staff;
}
if (noteVal) existingOpen.notes = existingOpen.notes ? (existingOpen.notes + ' · ' + noteVal) : noteVal;
submittedNames.push(`${d.product} (×${existingOpen.qty})`);
} else {
const sup = resolveGrocerySupplierForItem(d);
const rec = {
id: 'gr_' + now + '_' + idx + '_' + Math.random().toString(36).slice(2, 5),
product: d.product,
sku: d.sku || '',
productId: d.productId || '',
supplier: sup,
category: d.category || '',
imageUrl: d.imageUrl || '',
stockAtRequest: d.stock !== undefined ? d.stock : null,
qty: Math.max(1, Number(d.qty || 1)),
unit: d.unit || 'Units',
receivedQty: 0,
status: 'requested',
requestedBy: staff,
requestedDate: dateKey,
requestedTime: timeStr,
createdAt: now + idx,
updatedAt: now + idx,
notes: noteVal
};
groceryRestockOrders.unshift(rec);
submittedNames.push(`${d.product} (×${rec.qty})`);
}
});

if (groceryRestockOrders.length > 400) groceryRestockOrders = groceryRestockOrders.slice(0, 400);
_groceryDashDraft = [];
_groceryDashSearch = '';
_groceryDashNote = '';

if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('grocery_order', 'grocery_restock_submitted', `${submittedNames.length} grocery item(s): ${submittedNames.slice(0, 5).join(', ')}`, { items: submittedNames, notes: noteVal });
}
if (typeof triggerAdminNotificationAlert === 'function') {
triggerAdminNotificationAlert('order', {
title: `Grocery Store Restock (${submittedNames.length} item${submittedNames.length === 1 ? '' : 's'})`,
staff: staff,
summary: submittedNames.slice(0, 4).join(', ') + (submittedNames.length > 4 ? ` +${submittedNames.length - 4} more` : ''),
notes: noteVal
});
}

saveSombrerosState(true);
if (fromModal) {
const cm = document.getElementById('custom-modal');
if (cm) cm.style.display = 'none';
}
renderCashierHomeGroceryCard();
renderGroceryRestockOrdersSection();
if (typeof renderAdminCommandCenter === 'function') renderAdminCommandCenter();
showTopToast({
title: currentLang === 'es' ? '✓ Pedido de Tienda Enviado' : '✓ Grocery Restock Submitted',
message: `${submittedNames.length} item(s) added to Grocery Store Restock.`,
variant: 'procedure',
durationMs: 3400
});
}

var _quagga2LoadPromise = null;

function ensureQuagga2Loaded() {
if (typeof window !== 'undefined' && window.Quagga && typeof window.Quagga.decodeSingle === 'function') {
return Promise.resolve(window.Quagga);
}
if (_quagga2LoadPromise) return _quagga2LoadPromise;
_quagga2LoadPromise = new Promise((resolve) => {
const urls = [
'https:' + '/' + '/cdn.jsdelivr.net/npm/@ericblade/quagga2@1.8.4/dist/quagga.min.js',
'https:' + '/' + '/unpkg.com/@ericblade/quagga2@1.8.4/dist/quagga.min.js'
];
let idx = 0;
const tryNext = () => {
if (idx >= urls.length) { resolve(null); return; }
const sc = document.createElement('script');
sc.src = urls[idx++];
sc.async = true;
const timer = setTimeout(() => { resolve(window.Quagga || null); }, 4500);
sc.onload = () => { clearTimeout(timer); resolve(window.Quagga || null); };
sc.onerror = () => { clearTimeout(timer); tryNext(); };
document.head.appendChild(sc);
};
tryNext();
});
return _quagga2LoadPromise;
}

function isValidGs1CheckDigit(digitsStr) {
const d = String(digitsStr || '').replace(/[^0-9]/g, '');
if (![8, 12, 13, 14].includes(d.length)) return false;
let sum = 0;
const len = d.length;
for (let i = 0; i < len - 1; i++) {
const num = d.charCodeAt(i) - 48;
const posFromRight = (len - 1) - i;
sum += num * (posFromRight % 2 === 1 ? 3 : 1);
}
const expected = (10 - (sum % 10)) % 10;
return expected === (d.charCodeAt(len - 1) - 48);
}

function stopGroceryBarcodeScanner() {
if (_groceryCameraScannerInstance) {
const inst = _groceryCameraScannerInstance;
_groceryCameraScannerInstance = null;
try {
if (typeof inst.stop === 'function') {
inst.stop().then(() => { try { inst.clear(); } catch (e) {} }).catch(() => { try { inst.clear(); } catch (e) {} });
} else if (typeof inst.clear === 'function') {
inst.clear();
}
} catch (e) {}
}
const ov = document.getElementById('grocery-barcode-scanner-overlay');
if (ov) ov.remove();
}

function makeHighContrastCanvas(srcCanvas) {
try {
const c = document.createElement('canvas');
c.width = srcCanvas.width;
c.height = srcCanvas.height;
const ctx = c.getContext('2d');
ctx.drawImage(srcCanvas, 0, 0);
const imgData = ctx.getImageData(0, 0, c.width, c.height);
const data = imgData.data;
for (let i = 0; i < data.length; i += 4) {
// Luminance grayscale + strong contrast stretch for 1D barcode bars
let g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
g = (g - 128) * 1.9 + 128;
if (g < 0) g = 0; else if (g > 255) g = 255;
data[i] = data[i + 1] = data[i + 2] = g;
}
ctx.putImageData(imgData, 0, 0);
return c;
} catch (e) {
return srcCanvas;
}
}

function makeRotated90Canvas(srcCanvas) {
try {
const c = document.createElement('canvas');
c.width = srcCanvas.height;
c.height = srcCanvas.width;
const ctx = c.getContext('2d');
ctx.translate(c.width / 2, c.height / 2);
ctx.rotate(Math.PI / 2);
ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
return c;
} catch (e) {
return srcCanvas;
}
}

function canvasToJpegFile(canvas, name, quality = 0.94) {
return new Promise((resolve) => {
try {
canvas.toBlob((blob) => {
resolve(blob ? new File([blob], name, { type: 'image/jpeg' }) : null);
}, 'image/jpeg', quality);
} catch (e) {
resolve(null);
}
});
}

function prepareBarcodeDecodeVariants(file) {
return new Promise((resolve) => {
const fallback = { img: null, bitmap: null, fullCanvas: null, centerCanvas: null, hcCenterCanvas: null, rotCenterCanvas: null, fullDataUrl: '', centerDataUrl: '', hcDataUrl: '', rotDataUrl: '', fullFile: file, centerFile: null, hcFile: null, rotFile: null };
try {
const bitmapProm = (typeof createImageBitmap === 'function')
? createImageBitmap(file).catch(() => null)
: Promise.resolve(null);
const reader = new FileReader();
reader.onload = (e) => {
const img = new Image();
img.onload = async () => {
try {
const bitmap = await bitmapProm;
const origW = img.naturalWidth || img.width || 1200;
const origH = img.naturalHeight || img.height || 1200;

// 1. High-res full canvas (keep up to 2200px so 1D bars stay razor sharp!)
const fullScale = Math.min(1, 2200 / Math.max(origW, origH));
const fw = Math.max(1, Math.round(origW * fullScale));
const fh = Math.max(1, Math.round(origH * fullScale));
const fullCanvas = document.createElement('canvas');
fullCanvas.width = fw;
fullCanvas.height = fh;
fullCanvas.getContext('2d').drawImage(img, 0, 0, fw, fh);

// 2. Focused center-band crop from ORIGINAL full-res pixels (magnifies the barcode!)
const isPortrait = origH > origW * 1.15;
const sx = Math.round(origW * (isPortrait ? 0.04 : 0.14));
const sw = Math.max(1, Math.round(origW * (isPortrait ? 0.92 : 0.72)));
const sy = Math.round(origH * (isPortrait ? 0.22 : 0.18));
const sh = Math.max(1, Math.round(origH * (isPortrait ? 0.58 : 0.64)));
const cScale = Math.min(1.5, 1600 / Math.max(sw, sh));
const cw = Math.max(1, Math.round(sw * cScale));
const ch = Math.max(1, Math.round(sh * cScale));
const centerCanvas = document.createElement('canvas');
centerCanvas.width = cw;
centerCanvas.height = ch;
centerCanvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);

// 3. High-contrast grayscale center crop & 90° rotated center crop
const hcCenterCanvas = makeHighContrastCanvas(centerCanvas);
const rotCenterCanvas = makeRotated90Canvas(hcCenterCanvas);

const fullDataUrl = fullCanvas.toDataURL('image/jpeg', 0.92);
const centerDataUrl = centerCanvas.toDataURL('image/jpeg', 0.94);
const hcDataUrl = hcCenterCanvas.toDataURL('image/jpeg', 0.94);
const rotDataUrl = rotCenterCanvas.toDataURL('image/jpeg', 0.92);

const [fullFile, centerFile, hcFile, rotFile] = await Promise.all([
canvasToJpegFile(fullCanvas, 'bc-full.jpg', 0.92),
canvasToJpegFile(centerCanvas, 'bc-center.jpg', 0.94),
canvasToJpegFile(hcCenterCanvas, 'bc-hc.jpg', 0.94),
canvasToJpegFile(rotCenterCanvas, 'bc-rot.jpg', 0.92)
]);

resolve({
img, bitmap, fullCanvas, centerCanvas, hcCenterCanvas, rotCenterCanvas,
fullDataUrl, centerDataUrl, hcDataUrl, rotDataUrl,
fullFile: fullFile || file, centerFile, hcFile, rotFile
});
} catch (err) {
resolve(fallback);
}
};
img.onerror = () => resolve(fallback);
img.src = e.target.result;
};
reader.onerror = () => resolve(fallback);
reader.readAsDataURL(file);
} catch (err) {
resolve(fallback);
}
});
}

function runQuaggaSingleDecode(Quagga, dataUrl, size, patchSize, halfSample) {
return new Promise((resolve) => {
if (!Quagga || !dataUrl) { resolve(''); return; }
let settled = false;
const done = (val) => { if (!settled) { settled = true; resolve(val || ''); } };
const guard = setTimeout(() => done(''), 3500);
try {
Quagga.decodeSingle({
src: dataUrl,
numOfWorkers: 0,
locate: true,
inputStream: { size: size || 1600 },
locator: { patchSize: patchSize || 'medium', halfSample: Boolean(halfSample) },
decoder: {
readers: ['upc_reader', 'ean_reader', 'upc_e_reader', 'ean_8_reader', 'code_128_reader', 'code_39_reader']
}
}, (result) => {
clearTimeout(guard);
const code = result && result.codeResult && result.codeResult.code ? String(result.codeResult.code).trim() : '';
done(code);
});
} catch (e) {
clearTimeout(guard);
done('');
}
});
}

function extractBarcodeCandidatesFromOcrText(rawText) {
const txt = String(rawText || '');
const out = [];
const pushUnique = (s) => {
const c = String(s || '').trim();
if (c && !out.includes(c)) out.push(c);
};
// 1. Hyphenated SKUs like 36-3127333
const hyphMatches = txt.match(/\b\d{2,5}-\d{4,10}\b/g) || [];
hyphMatches.forEach(m => { pushUnique(m); pushUnique(m.replace(/[^0-9]/g, '')); });

// 2. Space-grouped or contiguous 8–14 digit retail UPC/EAN strings
const lines = txt.split(/[\r\n]+/);
lines.forEach(line => {
const grouped = line.match(/(?:\d[\s\-]?){8,14}/g) || [];
grouped.forEach(g => {
const digits = g.replace(/[^0-9]/g, '');
if (digits.length >= 8 && digits.length <= 14) pushUnique(digits);
});
const plain = line.replace(/[^0-9]/g, '');
if (plain.length >= 8 && plain.length <= 14) pushUnique(plain);
});
return out;
}

async function decodeBarcodeFromPhotoFile(file, onStage) {
const setStage = (msg) => { if (typeof onStage === 'function') onStage(msg); };
setStage('Preparing photo…');
const prep = await prepareBarcodeDecodeVariants(file);

// PASS 1: Native BarcodeDetector first (Android/Chrome); WASM BarcodeDetector fallback on iOS/Safari
if (typeof getInlineBarcodeDetectorV193 === 'function') {
setStage('Scanning barcode (1/4)…');
try {
const detWrap = await getInlineBarcodeDetectorV193();
const detector = detWrap && detWrap.detector;
if (detector) {
const targets = [prep.bitmap, prep.img, prep.centerCanvas, prep.hcCenterCanvas, prep.rotCenterCanvas].filter(Boolean);
for (let i = 0; i < targets.length; i++) {
const found = await detector.detect(targets[i]);
if (Array.isArray(found) && found.length > 0 && found[0].rawValue) {
return { code: String(found[0].rawValue).trim(), method: detWrap.engine || 'native', ocrGuess: '' };
}
}
}
} catch (bdErr) {}
}

// PASS 2: Quagga2 dedicated 1D retail UPC/EAN/Code-128 decoder
setStage('Scanning 1D retail barcode (2/4)…');
const Quagga = await ensureQuagga2Loaded();
if (Quagga && typeof Quagga.decodeSingle === 'function') {
const qAttempts = [
{ url: prep.centerDataUrl, size: 1600, patch: 'medium', half: false },
{ url: prep.hcDataUrl,     size: 1600, patch: 'medium', half: false },
{ url: prep.fullDataUrl,   size: 1600, patch: 'large',  half: true  },
{ url: prep.hcDataUrl,     size: 1200, patch: 'small',  half: false },
{ url: prep.rotDataUrl,    size: 1200, patch: 'medium', half: false }
];
let bestValidFallback = '';
for (let i = 0; i < qAttempts.length; i++) {
const a = qAttempts[i];
if (!a.url) continue;
const qCode = await runQuaggaSingleDecode(Quagga, a.url, a.size, a.patch, a.half);
if (!qCode || qCode.length < 6) continue;
if (findGroceryCatalogItemByBarcode(qCode)) {
return { code: qCode, method: 'quagga-catalog', ocrGuess: '' };
}
if (isValidGs1CheckDigit(qCode) || qCode.length >= 8) {
if (!bestValidFallback) bestValidFallback = qCode;
}
}
if (bestValidFallback) {
return { code: bestValidFallback, method: 'quagga', ocrGuess: '' };
}
}

// PASS 3: Html5Qrcode.scanFile (ZXing multi-crop + high-contrast + rotated)
if (typeof Html5Qrcode !== 'undefined') {
setStage('Scanning barcode / QR (3/4)…');
let hiddenHost = document.getElementById('grocery-file-decode-host');
if (!hiddenHost) {
hiddenHost = document.createElement('div');
hiddenHost.id = 'grocery-file-decode-host';
hiddenHost.style.display = 'none';
document.body.appendChild(hiddenHost);
}
const tryScanFile = async (fObj) => {
if (!fObj) return '';
const dec = new Html5Qrcode('grocery-file-decode-host');
try {
const txt = await dec.scanFile(fObj, false);
try { dec.clear(); } catch (e) {}
return String(txt || '').trim();
} catch (e) {
try { dec.clear(); } catch (e2) {}
return '';
}
};
const filesToTry = [prep.hcFile, prep.centerFile, prep.rotFile, prep.fullFile, file].filter(Boolean);
for (let i = 0; i < filesToTry.length; i++) {
const hit = await tryScanFile(filesToTry[i]);
if (hit) return { code: hit, method: 'zxing', ocrGuess: '' };
}
}

// PASS 4: Printed-Number OCR fallback via Tesseract.js (reads printed UPC / SKU numbers on label!)
if (typeof Tesseract !== 'undefined' && Tesseract.recognize && (prep.hcDataUrl || prep.centerDataUrl)) {
setStage('Reading printed barcode numbers (4/4)…');
try {
const ocrRes = await Tesseract.recognize(prep.hcDataUrl || prep.centerDataUrl, 'eng');
const rawText = (ocrRes && ocrRes.data && ocrRes.data.text) ? ocrRes.data.text : '';
const candidates = extractBarcodeCandidatesFromOcrText(rawText);
// First priority: exact match against Auphan catalog!
for (let i = 0; i < candidates.length; i++) {
if (findGroceryCatalogItemByBarcode(candidates[i])) {
return { code: candidates[i], method: 'ocr-catalog', ocrGuess: '' };
}
}
// Second priority: mathematically valid GS1 UPC-A / EAN-13 / EAN-8 check digit
for (let i = 0; i < candidates.length; i++) {
if (isValidGs1CheckDigit(candidates[i])) {
return { code: candidates[i], method: 'ocr-gs1', ocrGuess: '' };
}
}
// Third priority: return best printed SKU/number so we pre-fill the input box for 1-tap Match!
if (candidates.length > 0) {
return { code: '', method: 'ocr-guess', ocrGuess: candidates[0] };
}
} catch (ocrErr) {}
}

return { code: '', method: 'none', ocrGuess: '' };
}

async function handleGroceryBarcodePhotoCapture(evt) {
const inp = evt && evt.target;
const file = inp && inp.files && inp.files[0];
if (!file) return;
const isEs = currentLang === 'es';
const fb = document.getElementById('grocery-scan-feedback');
const prevImg = document.getElementById('grocery-scan-photo-preview');
if (prevImg) {
try {
prevImg.src = URL.createObjectURL(file);
prevImg.style.display = 'block';
} catch (e) {}
}
const updateProgress = (txt) => {
if (fb) fb.innerHTML = `<span style="color:#38BDF8;">🔍 ${escapeCashOutHtml(txt)}</span>`;
};
updateProgress(isEs ? 'Leyendo código de barras de la foto…' : 'Reading barcode from photo…');

try {
const res = await decodeBarcodeFromPhotoFile(file, updateProgress);
if (res && res.code) {
const manInp = document.getElementById('grocery-scan-manual-sku');
if (manInp) manInp.value = res.code;
onGroceryBarcodeDecoded(res.code, { fromPhoto: true });
} else if (res && res.ocrGuess) {
const manInp = document.getElementById('grocery-scan-manual-sku');
if (manInp) { manInp.value = res.ocrGuess; manInp.focus(); manInp.select(); }
if (fb) {
fb.innerHTML = `<span style="color:var(--brand-teal);">🔎 ${isEs ? 'Números detectados:' : 'Detected label digits:'} <strong>${escapeCashOutHtml(res.ocrGuess)}</strong> — ${isEs ? 'toca "Buscar" para confirmar o edita abajo.' : 'tap "Match" to confirm or tweak the digits below.'}</span>`;
}
} else if (fb) {
fb.innerHTML = `<span style="color:var(--amber-zone);">⚠ ${isEs ? 'No se pudo leer el código — acerca la cámara para que el código llene la pantalla o escribe los números abajo.' : 'Could not read barcode — fill more of the frame with the barcode in bright light and snap again, or type the numbers below.'}</span>`;
}
} catch (err) {
if (fb) {
fb.innerHTML = `<span style="color:var(--amber-zone);">⚠ ${isEs ? 'Error al leer foto — intenta de nuevo o escribe el SKU abajo.' : 'Could not decode photo — try snapping closer or type the SKU below.'}</span>`;
}
} finally {
if (inp) inp.value = '';
}
}

function startGroceryLiveBarcodeCamera() {
const isEs = currentLang === 'es';
const readerBox = document.getElementById('grocery-qr-reader-box');
const fb = document.getElementById('grocery-scan-feedback');
if (!readerBox) return;
if (typeof Html5Qrcode === 'undefined') {
if (fb) fb.innerHTML = `<span style="color:var(--amber-zone);">${isEs ? 'Usa el botón de Foto arriba o escribe el código abajo.' : 'Use Snap Barcode Photo above or type the barcode below.'}</span>`;
return;
}
readerBox.style.display = 'block';
if (fb) fb.innerHTML = `<span style="color:#38BDF8;">${isEs ? 'Iniciando cámara en vivo…' : 'Starting live camera…'}</span>`;
try {
const scanner = new Html5Qrcode('grocery-qr-reader-box');
_groceryCameraScannerInstance = scanner;
let lastCode = '';
let lastTs = 0;
scanner.start(
{ facingMode: 'environment' },
{ fps: 10, qrbox: { width: 250, height: 120 } },
(decodedText) => {
const now = Date.now();
if (decodedText === lastCode && (now - lastTs) < 2500) return;
lastCode = decodedText;
lastTs = now;
onGroceryBarcodeDecoded(decodedText, { fromPhoto: true });
},
() => {}
).then(() => {
if (fb) fb.innerHTML = `<span style="color:var(--green-zone);">✓ ${isEs ? 'Cámara lista — enfoca el código de barras' : 'Camera ready — hold barcode steady inside box'}</span>`;
}).catch(() => {
readerBox.style.display = 'none';
_groceryCameraScannerInstance = null;
if (fb) fb.innerHTML = `<span style="color:var(--brand-teal);">${isEs ? 'Usa el botón verde "Tomar Foto al Código" arriba (Google Apps Script bloquea el video en vivo en teléfonos).' : 'Use the green "Snap Barcode Photo" button above — Google Apps Script blocks live camera streams inside mobile iframes.'}</span>`;
});
} catch (err) {
readerBox.style.display = 'none';
if (fb) fb.innerHTML = `<span style="color:var(--brand-teal);">${isEs ? 'Usa "Tomar Foto al Código" arriba o escribe el SKU abajo.' : 'Use "Snap Barcode Photo" above or type the SKU below.'}</span>`;
}
}

function getLiveBarcodeScannerBaseUrl() {
const fromCfg = (typeof auphanConfig === 'object' && auphanConfig && auphanConfig.liveScannerUrl)
? String(auphanConfig.liveScannerUrl).trim()
: '';
if (fromCfg) return fromCfg;
try {
return String(safeStorageGet('sombreros_live_scanner_url_v1', '') || '').trim();
} catch (e) {
return '';
}
}

function getLiveBarcodeScannerLaunchUrl() {
const base = getLiveBarcodeScannerBaseUrl();
if (!base) return '';
const hub = String((typeof window !== 'undefined' && window.SOMBREROS_WEBAPP_URL) || (typeof cloudWebAppUrl !== 'undefined' ? cloudWebAppUrl : '') || '').trim();
const staff = String((typeof currentLoggedInUser !== 'undefined' && currentLoggedInUser) || 'Staff').trim();
const lg = (typeof currentLang !== 'undefined' && currentLang === 'es') ? 'es' : 'en';
const params = [];
if (hub) params.push('hub=' + encodeURIComponent(hub));
if (staff) params.push('staff=' + encodeURIComponent(staff));
params.push('lang=' + encodeURIComponent(lg));
const sep = base.includes('?') ? '&' : '?';
return base + sep + params.join('&');
}

function promptConfigureLiveScannerUrl() {
const cur = getLiveBarcodeScannerBaseUrl();
const isEs = (typeof currentLang !== 'undefined' && currentLang === 'es');
const entered = window.prompt(
isEs
? ('Pega la URL de tu escáner en GitHub Pages (ej. https:' + '/' + '/tuusuario.github.io/sombreros-scanner/):')
: ('Paste your GitHub Pages Live Scanner URL (e.g. https:' + '/' + '/yourusername.github.io/sombreros-scanner/):'),
cur || ''
);
if (entered === null) return;
const clean = String(entered).trim();
const _lowUrl = clean.toLowerCase();
if (clean && !(_lowUrl.startsWith('https:' + '/' + '/') || _lowUrl.startsWith('http:' + '/' + '/'))) {
showInfo('Please paste the full URL starting with https:' + '/' + '/');
return;
}
if (typeof auphanConfig === 'object' && auphanConfig) {
auphanConfig.liveScannerUrl = clean;
}
try { safeStorageSet('sombreros_live_scanner_url_v1', clean); } catch (e) {}
if (typeof saveSombrerosState === 'function') saveSombrerosState(true);
showTopToast({
title: clean ? '✓ Live Scanner Linked' : 'Live Scanner URL Cleared',
message: clean ? 'Synced to all staff phones! Tap Open Live Auto-Scanner anytime.' : 'Removed saved GitHub scanner link.',
variant: 'ordered',
durationMs: 3200
});
if (document.getElementById('grocery-barcode-scanner-overlay')) {
openGroceryBarcodeScannerModal(_groceryCameraTargetMode || 'dashboard');
}
}

function launchLiveBarcodeScannerExternal() {
const url = getLiveBarcodeScannerLaunchUrl();
if (!url) {
promptConfigureLiveScannerUrl();
return;
}
stopGroceryBarcodeScanner();
try {
window.open(url, '_blank', 'noopener');
} catch (e) {
window.location.href = url;
}
}

function openGroceryBarcodeScannerModal(targetMode = 'dashboard') {
_groceryCameraTargetMode = targetMode;
stopGroceryBarcodeScanner();
fetchAuphanCatalogIfNeeded(() => {});
fetchGrocerySupplierMapIfNeeded(false);
// Pre-load Quagga2 1D retail barcode engine in background in case user uses Photo fallback
ensureQuagga2Loaded();

const isEs = currentLang === 'es';
const inGas = isRunningInsideGoogleAppsScript();
const isAdm = (typeof isAdminUser === 'function') && isAdminUser(currentLoggedInUser);
const liveUrl = getLiveBarcodeScannerLaunchUrl();

const liveScannerCardHtml = liveUrl
? `<div style="display:flex; flex-direction:column; gap:6px;">
<a href="${escapeCashOutHtml(liveUrl)}" target="_blank" rel="noopener" onclick="stopGroceryBarcodeScanner();" style="text-decoration:none; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:5px; padding:16px 14px; border-radius:13px; background:linear-gradient(135deg, rgba(16,185,129,0.24), rgba(32,227,178,0.16)); border:2px solid var(--green-zone); color:var(--text-main); text-align:center;">
<span style="font-size:26px; line-height:1;">🎥</span>
<span style="font-size:15px; font-weight:900; color:var(--text-main);">${isEs ? 'Abrir Escáner en Vivo (Auto-Beep) ↗' : 'Open Live Auto-Scanner (Point & Beep) ↗'}</span>
<span style="font-size:11px; color:var(--brand-teal); font-weight:700;">${isEs ? 'Escanea rápido sin tomar fotos · se sincroniza solo con el Hub' : 'Instant rear camera scanning · auto-connected to Hub & Auphan'}</span>
</a>
${isAdm ? `<div style="text-align:right;"><button type="button" onclick="promptConfigureLiveScannerUrl()" style="background:none; border:none; color:var(--text-muted); font-size:10.5px; cursor:pointer; text-decoration:underline;">⚙ Edit GitHub Scanner URL</button></div>` : ''}
</div>`
: (isAdm
? `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:9px 11px; border-radius:11px; background:rgba(56,189,248,0.10); border:1px solid rgba(56,189,248,0.40);">
<div style="font-size:11px; color:var(--text-secondary); line-height:1.35;">
<strong style="color:#38BDF8;">🎥 Live Point-and-Beep Scanner:</strong> Paste your GitHub Pages scanner link once to enable instant scanning on all staff phones.
</div>
<button type="button" onclick="promptConfigureLiveScannerUrl()" style="background:#38BDF8; color:#0B1220; border:none; border-radius:8px; padding:6px 10px; font-size:11px; font-weight:900; cursor:pointer; white-space:nowrap;">⚙ Link URL</button>
</div>`
: '');

const photoBtnStyle = liveUrl
? 'padding:10px 12px; border-radius:11px; background:var(--bg-layer-2); border:1px dashed var(--card-border); color:var(--text-secondary);'
: 'padding:18px 14px; border-radius:13px; background:linear-gradient(135deg, rgba(16,185,129,0.20), rgba(32,227,178,0.12)); border:2px dashed var(--green-zone); color:var(--green-zone);';

const ov = document.createElement('div');
ov.id = 'grocery-barcode-scanner-overlay';
ov.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.88); z-index:9950; display:flex; align-items:center; justify-content:center; padding:14px;';
ov.innerHTML = `<div style="width:100%; max-width:440px; background:var(--card-bg); border:1.5px solid var(--brand-teal); border-radius:16px; padding:16px; display:flex; flex-direction:column; gap:11px; max-height:92vh; overflow-y:auto;">
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
<div>
<div style="font-size:15px; font-weight:900; color:var(--text-main);">📷 ${isEs ? 'Escanear Código de Barras' : 'Scan Product Barcode'}</div>
<div style="font-size:11px; color:var(--text-muted);">${liveUrl ? (isEs ? 'Usa el Escáner en Vivo para escaneo instantáneo, o escribe/escanea con USB abajo' : 'Use Live Auto-Scanner for instant point & beep, or type / USB-scan below') : (isEs ? 'Toma una foto cercana al código de barras o escríbelo abajo' : 'Snap a close-up photo of the barcode or type / USB-scan below')}</div>
</div>
<button type="button" onclick="stopGroceryBarcodeScanner()" style="background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-main); width:32px; height:32px; border-radius:9px; font-weight:900; cursor:pointer;">✕</button>
</div>

${liveScannerCardHtml}

<label style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px; ${photoBtnStyle} cursor:pointer; text-align:center;">
<span style="font-size:${liveUrl ? '18px' : '28px'}; line-height:1;">📷</span>
<span style="font-size:${liveUrl ? '12.5px' : '14.5px'}; font-weight:900; color:var(--text-main);">${isEs ? 'Tomar Foto al Código de Barras' : 'Snap Barcode Photo (Backup)'}</span>
${!liveUrl ? `<span style="font-size:11px; color:var(--text-secondary);">${isEs ? 'Acércate bien a las barras y números · lee UPC / EAN / SKU' : 'Get close to the bars & numbers · 4-layer UPC / EAN / SKU reader'}</span>` : ''}
<input type="file" id="grocery-barcode-photo-input" accept="image/*" capture="environment" style="display:none;" onchange="handleGroceryBarcodePhotoCapture(event)">
</label>

<img id="grocery-scan-photo-preview" alt="Captured barcode" style="display:none; width:100%; max-height:140px; object-fit:contain; border-radius:10px; background:#000; border:1px solid var(--card-border);">

<div id="grocery-qr-reader-box" style="display:none; width:100%; min-height:210px; border-radius:12px; overflow:hidden; background:#000; border:1px solid var(--card-border);"></div>

<div id="grocery-scan-feedback" style="font-size:12px; color:var(--brand-teal); font-weight:700; text-align:center; min-height:18px; line-height:1.35;">${liveUrl ? '' : (isEs ? 'Toca el botón verde arriba para abrir la cámara de tu teléfono.' : 'Tap the green button above to snap a close-up barcode photo.')}</div>

<div style="display:flex; gap:6px;">
<input type="text" id="grocery-scan-manual-sku" class="notes-box" style="flex:1; min-height:38px; margin-bottom:0; padding:6px 10px; font-size:13px;" placeholder="${isEs ? 'O escribe el código / SKU manual…' : 'Or type / USB-scan barcode or SKU…'}" onkeydown="if(event.key==='Enter'){ event.preventDefault(); onGroceryBarcodeDecoded(this.value, { fromPhoto: true }); }">
<button type="button" onclick="onGroceryBarcodeDecoded(document.getElementById('grocery-scan-manual-sku').value, { fromPhoto: true })" style="background:var(--brand-teal); border:none; color:#0F172A; padding:0 14px; border-radius:9px; font-size:12px; font-weight:900; cursor:pointer;">${isEs ? 'Buscar' : 'Match'}</button>
</div>

${!inGas ? `<div style="text-align:center;">
<button type="button" onclick="startGroceryLiveBarcodeCamera()" class="co-subtle-toggle-btn" style="font-size:11px; padding:4px 10px;">🎥 ${isEs ? 'Probar Cámara en Vivo' : 'Try Live Viewfinder'}</button>
</div>` : ''}
</div>`;
document.body.appendChild(ov);
}

function onGroceryBarcodeDecoded(codeRaw, opts) {
const clean = String(codeRaw || '').trim();
if (!clean) return;
const autoClose = Boolean(opts && opts.fromPhoto);
const fb = document.getElementById('grocery-scan-feedback');
const matched = findGroceryCatalogItemByBarcode(clean);
if (matched) {
playGroceryScanBeep();
const openOrd = getOpenGroceryOrderForItem(matched);
if (openOrd) {
if (fb) fb.innerHTML = `<span style="color:var(--amber-zone);">⚠ Already ${openOrd.status === 'ordered' ? 'Ordered' : 'Requested'}: ${escapeCashOutHtml(matched.product)} (×${openOrd.qty})</span>`;
_groceryDashSearch = matched.sku || matched.product;
stopGroceryBarcodeScanner();
if (_groceryCameraTargetMode === 'modal') renderGroceryQuickAddModalBody();
else { _groceryDashExpanded = true; renderCashierHomeGroceryCard(); }
} else {
addGroceryItemToDashDraft(matched, 1);
if (fb) fb.innerHTML = `<span style="color:var(--green-zone);">✓ Added: ${escapeCashOutHtml(matched.product)}</span>`;
showTopToast({
title: '✓ Scanned & Added',
message: `${matched.product} (${resolveGrocerySupplierForItem(matched)})`,
variant: 'ordered',
durationMs: 2600
});
if (autoClose) {
setTimeout(() => {
stopGroceryBarcodeScanner();
if (_groceryCameraTargetMode === 'modal') renderGroceryQuickAddModalBody();
else { _groceryDashExpanded = true; renderCashierHomeGroceryCard(); }
}, 420);
}
}
} else {
if (fb) fb.innerHTML = `<span style="color:var(--amber-zone);">Barcode <strong>${escapeCashOutHtml(clean)}</strong> read, but not in Auphan catalog — tap ✕ to add as Custom Item or check the digits above.</span>`;
}
}

function buildGroceryQuickOrderInnerHtml(sourceMode) {
const isEs = currentLang === 'es';
const isModal = sourceMode === 'modal';
const inpId = isModal ? 'grocery-modal-search-input' : 'grocery-dash-search-input';
const noteId = isModal ? 'grocery-modal-note-input' : 'grocery-dash-note-input';
const pool = getGroceryCatalogPool();
const q = String(_groceryDashSearch || '').trim();
const qLow = q.toLowerCase();
const terms = qLow.split(/\s+/).filter(Boolean);

let resultsHtml = '';
if (pool.length === 0) {
resultsHtml = `<div style="padding:12px; font-size:12px; color:var(--brand-teal); text-align:center;">↻ ${isEs ? 'Cargando catálogo completo de Auphan…' : 'Loading full Auphan store catalog…'}</div>`;
} else if (terms.length > 0) {
const skuDigits = normalizeGrocerySkuDigits(q);
const hits = pool.filter(it => {
const codes = getAllCodesForGroceryItem(it);
if (skuDigits && skuDigits.length >= 4 && codes.some(c => {
const cn = normalizeGrocerySkuDigits(c);
return cn === skuDigits || (skuDigits.length >= 10 && cn === skuDigits.slice(0, -1)) || (cn.length >= 10 && cn.slice(0, -1) === skuDigits);
})) return true;
const sup = resolveGrocerySupplierForItem(it);
const hay = `${it.product || ''} ${codes.join(' ')} ${sup} ${it.category || ''}`.toLowerCase();
return terms.every(t => hay.indexOf(t) !== -1);
}).slice(0, 18);

if (hits.length === 0) {
const escQ = q.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
resultsHtml = `<div style="padding:12px; text-align:center; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;">
<div style="font-size:12px; color:var(--text-muted); margin-bottom:7px;">${isEs ? 'No se encontró' : 'No Auphan product matched'} "${escapeCashOutHtml(q)}".</div>
<button type="button" onclick="promptAddCustomGroceryItemToDraft('${escQ}')" class="co-subtle-toggle-btn active-chip">＋ ${isEs ? 'Agregar como producto nuevo' : 'Add as Custom Product'}</button>
</div>`;
} else {
window._grocerySearchHitsCache = hits;
resultsHtml = `<div style="max-height:${isModal ? '38vh' : '270px'}; overflow-y:auto; -webkit-overflow-scrolling:touch; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;">
${hits.map((it, idx) => {
const sup = resolveGrocerySupplierForItem(it);
const openOrd = getOpenGroceryOrderForItem(it);
const inDraft = _groceryDashDraft.find(d => (it.sku && d.sku === it.sku) || normalizeGroceryProdName(d.product) === normalizeGroceryProdName(it.product));
const thumbHtml = (typeof buildAuphanVisualThumbButtonHtml === 'function')
? buildAuphanVisualThumbButtonHtml({ product: it.product, sku: it.sku || '', category: it.category || '', imageUrl: it.imageUrl || '' }, true)
: '';
const supCol = sup === 'Unassigned' ? 'var(--text-muted)' : 'var(--brand-teal)';
let statusPill = '';
let actionBtn = '';
if (openOrd) {
const isOrd = openOrd.status === 'ordered' || openOrd.status === 'self_buy' || openOrd.status === 'auphan_received';
const pCol = isOrd ? '#38BDF8' : 'var(--amber-zone)';
const pLbl = isOrd ? (isEs ? 'Pedido' : 'Ordered') : (isEs ? 'Solicitado' : 'Requested');
statusPill = `<span style="font-size:10px; font-weight:800; color:${pCol}; background:${isOrd ? 'rgba(56,189,248,0.14)' : 'rgba(245,158,11,0.16)'}; border:1px solid ${pCol}; padding:1px 6px; border-radius:999px;">✓ ${pLbl} ×${openOrd.qty} · ${escapeCashOutHtml(openOrd.requestedBy || '')}</span>`;
actionBtn = `<button type="button" onclick="bumpExistingGroceryOrderQty('${escapeCashOutHtml(openOrd.id)}', 1)" style="background:rgba(245,158,11,0.16); border:1px solid var(--amber-zone); color:var(--amber-zone); padding:6px 10px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer; white-space:nowrap;">+1 More</button>`;
} else {
actionBtn = `<button type="button" onclick="addGroceryItemToDashDraft(window._grocerySearchHitsCache[${idx}], 1)" style="background:${inDraft ? 'rgba(16,185,129,0.2)' : 'rgba(32,227,178,0.14)'}; border:1px solid ${inDraft ? 'var(--green-zone)' : 'var(--brand-teal)'}; color:${inDraft ? 'var(--green-zone)' : 'var(--brand-teal)'}; padding:6px 12px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer; white-space:nowrap;">${inDraft ? '✓ ×' + inDraft.qty + ' (+1)' : '+ Add'}</button>`;
}
return `<div style="display:flex; align-items:center; justify-content:space-between; gap:9px; padding:8px 10px; border-bottom:1px solid var(--separator-color);">
${thumbHtml}
<div style="min-width:0; flex:1;">
<div style="font-size:12.5px; font-weight:800; color:var(--text-main); line-height:1.25;">${escapeCashOutHtml(it.product)}</div>
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:5px; margin-top:3px; font-size:10.5px; color:var(--text-muted);">
<span style="color:${supCol}; font-weight:800;">${escapeCashOutHtml(sup)}</span>
${it.sku ? `<span>· SKU ${escapeCashOutHtml(it.sku)}</span>` : ''}
${it.stock !== undefined && it.stock !== null ? `<span>· Stock: <strong style="color:${Number(it.stock) <= 0 ? 'var(--red-zone)' : 'var(--text-secondary)'};">${it.stock}</strong></span>` : ''}
${statusPill}
</div>
</div>
${actionBtn}
</div>`;
}).join('')}
</div>`;
}
} else {
resultsHtml = `<div style="font-size:11.5px; color:var(--text-muted); padding:6px 2px;">${isEs ? 'Escanea un código de barras con la pistola o cámara 📷, o escribe el nombre del producto (ej. Valentina, Sabritas, Maseca) para buscar entre ' + pool.length + ' productos. Toca la miniatura para agrandar la foto.' : 'Scan a barcode with the register gun or 📷 Camera, or type a product name (e.g. Valentina, Maseca, Jarritos) to search ' + pool.length + ' store products. Tap any thumbnail to expand its photo.'}</div>`;
}

let draftHtml = '';
if (_groceryDashDraft.length > 0) {
draftHtml = `<div style="margin-top:10px; padding:10px 11px; background:var(--bg-dark); border:1.5px solid var(--brand-teal); border-radius:11px;">
<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:7px;">
<span style="font-size:11px; font-weight:900; color:var(--brand-teal); text-transform:uppercase;">${isEs ? 'Lista por Enviar' : 'Grocery Order Queue'} (${_groceryDashDraft.length})</span>
<button type="button" onclick="_groceryDashDraft=[]; renderCashierHomeGroceryCard(); if(document.getElementById('grocery-quick-modal-body')) renderGroceryQuickAddModalBody();" style="background:none; border:none; color:var(--text-muted); font-size:11px; font-weight:700; cursor:pointer;">${isEs ? 'Limpiar' : 'Clear'}</button>
</div>
${_groceryDashDraft.map((d, idx) => {
const thumbHtml = (typeof buildAuphanVisualThumbButtonHtml === 'function')
? buildAuphanVisualThumbButtonHtml({ product: d.product, sku: d.sku || '', category: d.category || '', imageUrl: d.imageUrl || '' }, true)
: '';
return `<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 0; border-bottom:1px solid var(--separator-color); flex-wrap:wrap;">
<div style="display:flex; align-items:center; gap:8px; min-width:170px; flex:1;">
${thumbHtml}
<div style="min-width:0; flex:1;">
<div style="font-size:12.5px; font-weight:800; color:var(--text-main);">${escapeCashOutHtml(d.product)}</div>
<div style="font-size:10.5px; color:var(--text-muted);">${escapeCashOutHtml(d.supplier || 'Unassigned')}${d.sku ? ' · ' + escapeCashOutHtml(d.sku) : ''}</div>
</div>
</div>
<div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
<button type="button" onclick="stepGroceryDashDraftQty(${idx}, -1)" style="width:28px; height:28px; border-radius:7px; border:1px solid var(--card-border); background:var(--bg-layer-2); color:var(--text-main); font-weight:900; cursor:pointer;">−</button>
<span style="min-width:24px; text-align:center; font-size:13px; font-weight:900; color:var(--text-main);">${d.qty}</span>
<button type="button" onclick="stepGroceryDashDraftQty(${idx}, 1)" style="width:28px; height:28px; border-radius:7px; border:1px solid var(--card-border); background:var(--bg-layer-2); color:var(--text-main); font-weight:900; cursor:pointer;">+</button>
<select onchange="setGroceryDashDraftUnit(${idx}, this.value)" style="background:var(--bg-layer-2); color:var(--text-main); border:1px solid var(--card-border); border-radius:7px; padding:4px 6px; font-size:11px; font-weight:700;">
<option value="Units" ${d.unit === 'Units' ? 'selected' : ''}>Units</option>
<option value="Cases" ${d.unit === 'Cases' ? 'selected' : ''}>Cases</option>
<option value="Packs" ${d.unit === 'Packs' ? 'selected' : ''}>Packs</option>
<option value="Boxes" ${d.unit === 'Boxes' ? 'selected' : ''}>Boxes</option>
</select>
<button type="button" onclick="removeGroceryDashDraftRow(${idx})" style="width:26px; height:26px; border-radius:7px; border:none; background:rgba(239,68,68,0.16); color:var(--red-zone); font-weight:900; cursor:pointer;">✕</button>
</div>
</div>`;
}).join('')}
<input type="text" id="${noteId}" class="notes-box" style="min-height:36px; margin:8px 0; padding:6px 10px; font-size:12px;" value="${escapeCashOutHtml(_groceryDashNote)}" oninput="_groceryDashNote=this.value;" placeholder="${isEs ? 'Nota opcional (ej. se agotó en pasillo 2)…' : 'Optional note (e.g. completely out on shelf)…'}">
<button type="button" onclick="submitGroceryDashDraft(${isModal ? 'true' : 'false'})" class="btn btn-green" style="width:100%; padding:10px 14px; font-size:13px;">
${isEs ? 'Enviar Pedido de Tienda ✓' : 'Submit Grocery Restock ✓'} (${_groceryDashDraft.length})
</button>
</div>`;
}

return `<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-bottom:8px;">
<input type="text" id="${inpId}" class="notes-box" style="flex:1; min-width:175px; min-height:38px; margin-bottom:0; padding:7px 11px; font-size:13px;" value="${escapeCashOutHtml(_groceryDashSearch)}" placeholder="${isEs ? 'Escanea código o busca producto…' : 'Scan barcode or search grocery item…'}" oninput="_groceryDashSearch=this.value; ${isModal ? 'renderGroceryQuickAddModalBody(true)' : 'renderCashierHomeGroceryCard(true)'};" onkeydown="handleGrocerySearchKeydown(event, '${sourceMode}')">
<button type="button" onclick="openGroceryBarcodeScannerModal('${sourceMode}')" style="background:rgba(56,189,248,0.16); border:1.5px solid #38BDF8; color:#38BDF8; padding:8px 11px; border-radius:9px; font-size:12px; font-weight:800; cursor:pointer; white-space:nowrap;">📷 ${isEs ? 'Escanear' : 'Scan'}</button>
<button type="button" onclick="promptAddCustomGroceryItemToDraft()" style="background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-secondary); padding:8px 10px; border-radius:9px; font-size:11.5px; font-weight:800; cursor:pointer; white-space:nowrap;">+ Custom</button>
</div>
<div id="${isModal ? 'grocery-modal-results-wrap' : 'grocery-dash-results-wrap'}">
${resultsHtml}
${draftHtml}
</div>`;
}

function toggleDashboardGroceryCardExpand() {
_groceryDashExpanded = !_groceryDashExpanded;
if (_groceryDashExpanded) {
fetchAuphanCatalogIfNeeded(() => renderCashierHomeGroceryCard(false));
fetchGrocerySupplierMapIfNeeded(false);
}
renderCashierHomeGroceryCard(false);
if (_groceryDashExpanded) {
setTimeout(() => {
const el = document.getElementById('grocery-dash-search-input');
if (el) el.focus();
}, 60);
}
}

function renderCashierHomeGroceryCard(resultsOnly = false) {
const el = document.getElementById('cashier-home-grocery-order-card');
if (!el) return;
if (resultsOnly) {
const wrap = document.getElementById('grocery-dash-results-wrap');
if (wrap) {
const tmp = document.createElement('div');
tmp.innerHTML = buildGroceryQuickOrderInnerHtml('dashboard');
const nextWrap = tmp.querySelector('#grocery-dash-results-wrap');
if (nextWrap) wrap.innerHTML = nextWrap.innerHTML;
return;
}
}
const isEs = currentLang === 'es';
const openList = (groceryRestockOrders || []).filter(g => g && g.status !== 'received' && g.status !== 'cancelled');
const reqCount = openList.filter(g => (g.status || 'requested') === 'requested').length;
const ordCount = openList.length - reqCount;
const borderCol = reqCount > 0 ? 'var(--amber-zone)' : (ordCount > 0 ? '#38BDF8' : 'var(--brand-teal)');

const pillsHtml = (reqCount > 0 ? `<span style="font-size:10px; font-weight:800; color:var(--amber-zone); background:rgba(245,158,11,0.16); border:1px solid rgba(245,158,11,0.45); padding:1px 7px; border-radius:999px;">${reqCount} ${isEs ? 'Solicitados' : 'Requested'}</span>` : '')
+ (ordCount > 0 ? `<span style="font-size:10px; font-weight:800; color:#38BDF8; background:rgba(56,189,248,0.14); border:1px solid rgba(56,189,248,0.45); padding:1px 7px; border-radius:999px;">${ordCount} ${isEs ? 'Pedidos' : 'Ordered'}</span>` : '');

const headerSub = openList.length > 0
? (isEs ? 'Escanea código de barras o busca productos de tienda faltantes' : 'Scan barcode or search missing grocery products · Tap photo to verify')
: (isEs ? 'Escanea o busca cualquier producto de la tienda que falte en estante' : 'Scan barcode or search any store grocery product running low');

const bodyHtml = _groceryDashExpanded
? `<div class="foh-dock-body" style="padding-top:10px;">${buildGroceryQuickOrderInnerHtml('dashboard')}</div>`
: '';

el.innerHTML = `<div class="foh-dock-card" style="border-left: 3.5px solid ${borderCol};">
<div class="foh-dock-header" onclick="toggleDashboardGroceryCardExpand()">
<div class="foh-dock-left">
<div class="foh-dock-icon" style="color:${borderCol}; font-size:18px; display:flex; align-items:center; justify-content:center;">🛒</div>
<div style="min-width:0;">
<div class="foh-dock-title" style="display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
<span>${isEs ? 'Pedido de Tienda / Abarrotes' : 'Grocery Store Restock'}</span>
${pillsHtml}
</div>
<div class="foh-dock-sub">${escapeCashOutHtml(headerSub)}</div>
</div>
</div>
<div class="foh-dock-right">
<span class="foh-quiet-btn">${_groceryDashExpanded ? (isEs ? 'Ocultar ▲' : 'Hide ▲') : (isEs ? 'Escanear / Pedir ▾' : 'Scan / Order ▾')}</span>
</div>
</div>
${bodyHtml}
</div>`;
}

function renderGroceryQuickAddModalBody(resultsOnly = false) {
if (resultsOnly) {
const wrap = document.getElementById('grocery-modal-results-wrap');
if (wrap) {
const tmp = document.createElement('div');
tmp.innerHTML = buildGroceryQuickOrderInnerHtml('modal');
const nextWrap = tmp.querySelector('#grocery-modal-results-wrap');
if (nextWrap) wrap.innerHTML = nextWrap.innerHTML;
return;
}
}
const box = document.getElementById('grocery-quick-modal-body');
if (box) box.innerHTML = buildGroceryQuickOrderInnerHtml('modal');
}

function openGroceryQuickAddModal() {
fetchAuphanCatalogIfNeeded(() => {
if (document.getElementById('grocery-quick-modal-body')) renderGroceryQuickAddModalBody(false);
});
fetchGrocerySupplierMapIfNeeded(false);
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `<div id="grocery-quick-modal-body">${buildGroceryQuickOrderInnerHtml('modal')}</div>`;
}
showModal({
title: currentLang === 'es' ? '🛒 Agregar Productos de Tienda' : '🛒 Scan / Add Grocery Store Products',
text: '',
type: 'custom-editor',
wide: true,
showCancel: false,
confirmLabel: currentLang === 'es' ? 'Cerrar' : 'Close'
});
setTimeout(() => {
const el = document.getElementById('grocery-modal-search-input');
if (el) el.focus();
}, 60);
}

// =========================================================================
// FULL ORDERS PAGE: DEDICATED GROCERY STORE RESTOCK SECTION
// =========================================================================
function setGroceryOrderSupplier(orderId, newSupplier) {
const g = (groceryRestockOrders || []).find(x => x && x.id === orderId);
if (!g) return;
const sup = String(newSupplier || 'Unassigned').trim() || 'Unassigned';
g.supplier = sup;
g.updatedAt = Date.now();
if (sup !== 'Unassigned') {
if (!grocerySupplierOverrides || typeof grocerySupplierOverrides !== 'object') grocerySupplierOverrides = {};
if (g.sku) {
grocerySupplierOverrides['sku:' + String(g.sku).trim()] = sup;
const dNorm = normalizeGrocerySkuDigits(g.sku);
if (dNorm) grocerySupplierOverrides['sku:' + dNorm] = sup;
}
if (g.product) grocerySupplierOverrides['name:' + String(g.product).trim().toLowerCase()] = sup;
}
saveSombrerosState(true);
renderGroceryRestockOrdersSection();
showTopToast({
title: '✓ Supplier Assigned & Remembered',
message: `${g.product} → ${sup}`,
variant: 'ordered',
durationMs: 2400
});
}

function stepGroceryOrderQty(orderId, delta) {
const g = (groceryRestockOrders || []).find(x => x && x.id === orderId);
if (!g) return;
g.qty = Math.max(1, Number(g.qty || 1) + delta);
g.updatedAt = Date.now();
saveSombrerosState(true);
renderGroceryRestockOrdersSection();
}

function setGroceryOrderQtyDirect(orderId, rawVal) {
const g = (groceryRestockOrders || []).find(x => x && x.id === orderId);
if (!g) return;
const n = Math.max(1, parseInt(rawVal, 10) || 1);
g.qty = n;
g.updatedAt = Date.now();
saveSombrerosState(true);
renderGroceryRestockOrdersSection();
}

function setGroceryOrderStatus(orderId, nextStatus) {
const g = (groceryRestockOrders || []).find(x => x && x.id === orderId);
if (!g) return;
const now = Date.now();
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
g.status = nextStatus;
g.updatedAt = now;
if (nextStatus === 'ordered' || nextStatus === 'self_buy') {
g.orderedBy = currentLoggedInUser || 'Admin';
g.orderedAt = now;
g.orderedTime = timeStr;
g.orderedDate = getLocalDateKey();
} else if (nextStatus === 'received') {
g.receivedQty = Number(g.qty || 1);
g.receivedBy = currentLoggedInUser || 'Admin';
g.receivedAt = now;
g.receivedDate = getLocalDateKey();
g.auphanPendingReview = false;
delete _groceryHistSelectedIds[orderId];
} else if (nextStatus === 'requested') {
g.receivedQty = 0;
g.auphanPendingReview = false;
} else if (nextStatus === 'cancelled') {
delete _groceryHistSelectedIds[orderId];
}
saveSombrerosState(true);
renderGroceryRestockOrdersSection();
renderCashierHomeGroceryCard();
}

function openGroceryShortDeliveryModal(orderId) {
const g = (groceryRestockOrders || []).find(x => x && x.id === orderId);
if (!g) return;
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `<div style="display:flex; flex-direction:column; gap:10px;">
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:10px 12px;">
<div style="font-size:13.5px; font-weight:800; color:var(--text-main);">${escapeCashOutHtml(g.product)}</div>
<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">Ordered: <strong>${g.qty} ${escapeCashOutHtml(g.unit || 'Units')}</strong> · Supplier: ${escapeCashOutHtml(g.supplier || 'Unassigned')}</div>
</div>
<div>
<label style="display:block; font-size:11.5px; font-weight:800; color:var(--text-secondary); margin-bottom:4px;">How many arrived?</label>
<input type="number" min="0" max="${g.qty}" id="grocery-short-rec-inp" class="notes-box" style="min-height:40px; margin-bottom:0; font-size:16px; font-weight:900; text-align:center;" value="${Number(g.receivedQty || 0)}" onfocus="this.select()">
</div>
<div style="font-size:11px; color:var(--text-muted);">If fewer arrived than ordered, the item stays highlighted as Short/Partial with the remaining quantity.</div>
</div>`;
}
showModal({
title: 'Short / Partial Grocery Delivery',
text: '',
type: 'custom-editor',
showCancel: true,
confirmLabel: 'Save Received Qty ✓',
onConfirm: () => {
const rec = Math.max(0, parseInt(document.getElementById('grocery-short-rec-inp')?.value, 10) || 0);
g.receivedQty = rec;
g.updatedAt = Date.now();
if (rec >= Number(g.qty || 1)) {
g.status = 'received';
g.receivedBy = currentLoggedInUser || 'Admin';
g.receivedDate = getLocalDateKey();
g.auphanPendingReview = false;
} else {
g.status = 'auphan_short';
}
saveSombrerosState(true);
renderGroceryRestockOrdersSection();
renderCashierHomeGroceryCard();
}
});
}

function toggleGroceryHistSelect(orderId, checked) {
if (checked) _groceryHistSelectedIds[orderId] = true;
else delete _groceryHistSelectedIds[orderId];
renderGroceryRestockOrdersSection();
}

function toggleGrocerySupplierSelectAll(supName, checked) {
const openToPlace = getFilteredGroceryOrdersToPlace().filter(g => (g.supplier || 'Unassigned') === supName);
openToPlace.forEach(g => {
if (checked) _groceryHistSelectedIds[g.id] = true;
else delete _groceryHistSelectedIds[g.id];
});
renderGroceryRestockOrdersSection();
}

function applyBulkGroceryOrderAction(actionName) {
const ids = Object.keys(_groceryHistSelectedIds || {}).filter(id => _groceryHistSelectedIds[id]);
if (ids.length === 0) return;
if (actionName === 'copy') {
const list = (groceryRestockOrders || []).filter(g => g && ids.indexOf(g.id) !== -1);
copyGroceryOrderListText('Selected Grocery Items', list);
return;
}
ids.forEach(id => {
const g = (groceryRestockOrders || []).find(x => x && x.id === id);
if (!g) return;
const now = Date.now();
g.status = actionName;
g.updatedAt = now;
if (actionName === 'ordered' || actionName === 'self_buy') {
g.orderedBy = currentLoggedInUser || 'Admin';
g.orderedAt = now;
g.orderedDate = getLocalDateKey();
} else if (actionName === 'received') {
g.receivedQty = Number(g.qty || 1);
g.receivedBy = currentLoggedInUser || 'Admin';
g.receivedDate = getLocalDateKey();
}
});
_groceryHistSelectedIds = {};
saveSombrerosState(true);
renderGroceryRestockOrdersSection();
renderCashierHomeGroceryCard();
}

function formatGroceryOrderEmailBody(supName, itemsList) {
const cfg = (grocerySupplierEmails && grocerySupplierEmails[supName]) || {};
const greeting = cfg.rep ? `Hi ${cfg.rep},` : `Hello ${supName} team,`;
const lines = [
greeting,
'',
'Please could we place the following grocery order for Sombreros Mexican Products & Kitchen (1151 Homer St, Vancouver):',
''
];
itemsList.forEach(g => {
const skuPart = g.sku ? ` [SKU: ${g.sku}]` : '';
const notePart = g.notes ? ` — Note: ${g.notes}` : '';
lines.push(`• ${g.qty} ${g.unit || 'Units'} — ${g.product}${skuPart}${notePart}`);
});
lines.push('', 'Thank you,', `${currentLoggedInUser || 'Admin'} — Sombreros Mexican Products & Kitchen`);
return lines.join('\r\n');
}

function copyGroceryOrderListText(supName, itemsList) {
if (!itemsList || itemsList.length === 0) return;
const txt = formatGroceryOrderEmailBody(supName, itemsList);
if (typeof copyTextCleanToClipboard === 'function') {
copyTextCleanToClipboard(txt, `Copied ${itemsList.length} ${supName} item(s)`);
} else if (navigator.clipboard && navigator.clipboard.writeText) {
navigator.clipboard.writeText(txt).then(() => {
showTopToast({ title: '📋 Copied', message: `Copied ${itemsList.length} ${supName} item(s).`, variant: 'ordered', durationMs: 2400 });
});
}
}

function openGrocerySupplierEmailModal(supName) {
const supItems = getFilteredGroceryOrdersToPlace().filter(g => (g.supplier || 'Unassigned') === supName);
const selectedInSup = supItems.filter(g => _groceryHistSelectedIds[g.id]);
const targetItems = selectedInSup.length > 0 ? selectedInSup : supItems;
if (targetItems.length === 0) return;

const cfg = (grocerySupplierEmails && grocerySupplierEmails[supName]) || { email: '', cc: '', rep: '', phone: '' };
const subject = `Sombreros Grocery Order — ${supName} (${getLocalDateKey()})`;
const bodyText = formatGroceryOrderEmailBody(supName, targetItems);
const targetIds = targetItems.map(g => g.id);
window._groceryPendingEmailIds = targetIds;
window._groceryPendingEmailSup = supName;

const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `<div style="display:flex; flex-direction:column; gap:9px;">
<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Supplier To Email</label>
<input type="text" id="gr-email-to" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:12.5px;" value="${escapeCashOutHtml(cfg.email || '')}" placeholder="orders@supplier.com">
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">CC Email (Optional)</label>
<input type="text" id="gr-email-cc" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:12.5px;" value="${escapeCashOutHtml(cfg.cc || '')}" placeholder="cc@example.com">
</div>
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Subject</label>
<input type="text" id="gr-email-subj" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:12.5px;" value="${escapeCashOutHtml(subject)}">
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Order Email Body (${targetItems.length} item${targetItems.length === 1 ? '' : 's'})</label>
<textarea id="gr-email-body" class="notes-box" style="min-height:165px; margin-bottom:0; font-size:12px; font-family:monospace;">${escapeCashOutHtml(bodyText)}</textarea>
</div>
<div style="display:flex; gap:8px; flex-wrap:wrap;">
<button type="button" onclick="launchGrocerySupplierEmail('gmail')" class="btn btn-primary" style="flex:1; padding:10px; font-size:12.5px;">✉ Open Gmail / Mail &amp; Mark Ordered</button>
<button type="button" onclick="copyGroceryOrderListText('${escapeCashOutHtml(supName).replace(/'/g, "\\'")}', (groceryRestockOrders||[]).filter(g => (window._groceryPendingEmailIds||[]).indexOf(g.id) !== -1))" class="btn btn-secondary" style="padding:10px 14px; font-size:12.5px;">📋 Copy Text</button>
</div>
</div>`;
}
showModal({
title: `✉ Email Order — ${supName}`,
text: cfg.phone ? `Phone: ${cfg.phone}${cfg.rep ? ' · Rep: ' + cfg.rep : ''}` : 'Save the To: email once and it will be remembered for future orders.',
type: 'custom-editor',
wide: true,
showCancel: true,
confirmLabel: 'Mark Items Ordered ✓',
onConfirm: () => {
saveGrocerySupplierEmailFromModal();
markGroceryIdsAsOrdered(window._groceryPendingEmailIds || []);
}
});
}

function saveGrocerySupplierEmailFromModal() {
const supName = window._groceryPendingEmailSup;
if (!supName || supName === 'Unassigned') return;
const toVal = String(document.getElementById('gr-email-to')?.value || '').trim();
const ccVal = String(document.getElementById('gr-email-cc')?.value || '').trim();
if (!grocerySupplierEmails || typeof grocerySupplierEmails !== 'object') grocerySupplierEmails = {};
grocerySupplierEmails[supName] = Object.assign({}, grocerySupplierEmails[supName] || {}, { email: toVal, cc: ccVal });
}

function markGroceryIdsAsOrdered(ids) {
const now = Date.now();
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
(ids || []).forEach(id => {
const g = (groceryRestockOrders || []).find(x => x && x.id === id);
if (!g) return;
g.status = 'ordered';
g.orderedBy = currentLoggedInUser || 'Admin';
g.orderedAt = now;
g.orderedTime = timeStr;
g.orderedDate = getLocalDateKey();
g.updatedAt = now;
delete _groceryHistSelectedIds[id];
});
saveSombrerosState(true);
renderGroceryRestockOrdersSection();
renderCashierHomeGroceryCard();
}

function launchGrocerySupplierEmail() {
saveGrocerySupplierEmailFromModal();
const toAddr = String(document.getElementById('gr-email-to')?.value || '').trim();
const ccAddr = String(document.getElementById('gr-email-cc')?.value || '').trim();
const subj = String(document.getElementById('gr-email-subj')?.value || '').trim();
const bodyTxt = String(document.getElementById('gr-email-body')?.value || '').trim();
const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const ccParam = ccAddr ? ('&cc=' + encodeURIComponent(ccAddr)) : '';
const url = isMobile
? ('mail' + 'to:' + toAddr + '?subject=' + encodeURIComponent(subj) + ccParam + '&body=' + encodeURIComponent(bodyTxt))
: ('ht' + 'tps:' + '/' + '/mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(toAddr) + ccParam + '&su=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(bodyTxt));
markGroceryIdsAsOrdered(window._groceryPendingEmailIds || []);
const cm = document.getElementById('custom-modal');
if (cm) cm.style.display = 'none';
if (isMobile) window.location.href = url;
else window.open(url, '_blank', 'noopener,noreferrer');
}

function openGrocerySupplierContactsModal() {
const sups = getAllGrocerySupplierOptions().filter(s => s !== 'Unassigned');
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `<div style="max-height:55vh; overflow-y:auto; display:flex; flex-direction:column; gap:8px;">
${sups.map((s, idx) => {
const cfg = (grocerySupplierEmails && grocerySupplierEmails[s]) || {};
return `<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px;">
<div style="font-size:12.5px; font-weight:800; color:var(--brand-teal); margin-bottom:5px;">${escapeCashOutHtml(s)}</div>
<div style="display:grid; grid-template-columns:1.3fr 1fr; gap:6px;">
<input type="text" id="gr-sup-em-${idx}" data-sup="${escapeCashOutHtml(s)}" class="notes-box" style="min-height:32px; margin-bottom:0; padding:5px 8px; font-size:12px;" value="${escapeCashOutHtml(cfg.email || '')}" placeholder="To email…">
<input type="text" id="gr-sup-ph-${idx}" class="notes-box" style="min-height:32px; margin-bottom:0; padding:5px 8px; font-size:12px;" value="${escapeCashOutHtml(cfg.phone || '')}" placeholder="Phone / Rep…">
</div>
</div>`;
}).join('')}
</div>`;
}
showModal({
title: '✉ Grocery Supplier Emails & Contacts',
text: 'Update supplier order emails anytime — pre-filled with La Molienda, Horizonte & Trimpac from your sheet.',
type: 'custom-editor',
wide: true,
showCancel: true,
confirmLabel: 'Save Contacts ✓',
onConfirm: () => {
if (!grocerySupplierEmails || typeof grocerySupplierEmails !== 'object') grocerySupplierEmails = {};
sups.forEach((s, idx) => {
const em = String(document.getElementById('gr-sup-em-' + idx)?.value || '').trim();
const ph = String(document.getElementById('gr-sup-ph-' + idx)?.value || '').trim();
grocerySupplierEmails[s] = Object.assign({}, grocerySupplierEmails[s] || {}, { email: em, phone: ph });
});
saveSombrerosState(true);
showTopToast({ title: '✓ Supplier Contacts Saved', message: 'Saved and synced to Google Sheets.', variant: 'procedure', durationMs: 2500 });
}
});
}

function getFilteredGroceryOrdersToPlace() {
const q = String(_groceryHistSearch || '').trim().toLowerCase();
const terms = q.split(/\s+/).filter(Boolean);
return (groceryRestockOrders || []).filter(g => {
if (!g || (g.status || 'requested') !== 'requested') return false;
const sup = g.supplier || 'Unassigned';
if (_groceryHistSupplierFilter !== 'all' && sup !== _groceryHistSupplierFilter) return false;
if (terms.length > 0) {
const hay = `${g.product || ''} ${g.sku || ''} ${sup} ${g.requestedBy || ''} ${g.notes || ''}`.toLowerCase();
if (!terms.every(t => hay.indexOf(t) !== -1)) return false;
}
return true;
});
}

function renderGroceryRestockOrdersSection() {
const box = document.getElementById('history-grocery-restock-section');
if (!box) return;
const all = Array.isArray(groceryRestockOrders) ? groceryRestockOrders : [];
const toPlaceAll = all.filter(g => g && (g.status || 'requested') === 'requested');
const awaitingAll = all.filter(g => g && ['ordered', 'self_buy', 'auphan_received', 'auphan_short'].indexOf(g.status) !== -1);
const deliveredAll = all.filter(g => g && g.status === 'received').slice(0, 40);

const supCounts = {};
toPlaceAll.forEach(g => {
const s = g.supplier || 'Unassigned';
supCounts[s] = (supCounts[s] || 0) + 1;
});
const activeSups = Object.keys(supCounts).sort((a, b) => {
if (a === 'Unassigned') return 1;
if (b === 'Unassigned') return -1;
return supCounts[b] - supCounts[a] || a.localeCompare(b);
});

const supFilterPills = [
`<button type="button" class="co-subtle-toggle-btn" style="${_groceryHistSupplierFilter === 'all' ? 'background:rgba(32,227,178,0.18); border-color:var(--brand-teal); color:var(--brand-teal); font-weight:800;' : ''}" onclick="_groceryHistSupplierFilter='all'; renderGroceryRestockOrdersSection();">All (${toPlaceAll.length})</button>`,
...activeSups.map(s => {
const act = _groceryHistSupplierFilter === s;
const escS = s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
return `<button type="button" class="co-subtle-toggle-btn" style="${act ? 'background:rgba(245,158,11,0.18); border-color:var(--amber-zone); color:var(--amber-zone); font-weight:800;' : ''}" onclick="_groceryHistSupplierFilter='${escS}'; renderGroceryRestockOrdersSection();">${escapeCashOutHtml(s)} (${supCounts[s]})</button>`;
})
].join('');

const filteredToPlace = getFilteredGroceryOrdersToPlace();
const allSupOpts = getAllGrocerySupplierOptions();
const selectedCount = Object.keys(_groceryHistSelectedIds || {}).filter(id => _groceryHistSelectedIds[id] && toPlaceAll.some(g => g.id === id)).length;

const groupedBySup = {};
filteredToPlace.forEach(g => {
const s = g.supplier || 'Unassigned';
if (!groupedBySup[s]) groupedBySup[s] = [];
groupedBySup[s].push(g);
});
const groupKeys = Object.keys(groupedBySup).sort((a, b) => {
if (a === 'Unassigned') return 1;
if (b === 'Unassigned') return -1;
return a.localeCompare(b);
});

let groupsHtml = '';
if (filteredToPlace.length === 0) {
groupsHtml = `<div style="padding:14px; text-align:center; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px; font-size:12.5px; color:var(--text-muted);">
${toPlaceAll.length === 0 ? 'No grocery store restock items pending right now. Tap <strong>+ Scan / Add Product</strong> above or use the Dashboard card.' : 'No pending grocery items match that filter.'}
</div>`;
} else {
groupsHtml = groupKeys.map(supName => {
const rows = groupedBySup[supName];
const escSup = supName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const allChk = rows.every(g => Boolean(_groceryHistSelectedIds[g.id]));
const borderLeftCol = supName === 'Unassigned' ? 'var(--amber-zone)' : 'var(--brand-teal)';
const supCfg = (grocerySupplierEmails && grocerySupplierEmails[supName]) || {};

const rowsHtml = rows.map(g => {
const isSel = Boolean(_groceryHistSelectedIds[g.id]);
const escId = String(g.id).replace(/'/g, "\\'");
const thumbHtml = (typeof buildAuphanVisualThumbButtonHtml === 'function')
? buildAuphanVisualThumbButtonHtml({ product: g.product, sku: g.sku || '', category: g.category || '', imageUrl: g.imageUrl || '' }, true)
: '';
const supSelectOpts = allSupOpts.map(opt => `<option value="${escapeCashOutHtml(opt)}" ${(g.supplier || 'Unassigned') === opt ? 'selected' : ''}>${escapeCashOutHtml(opt)}</option>`).join('');
return `<div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; padding:9px 10px; background:var(--bg-dark); border:1px solid ${isSel ? 'var(--brand-teal)' : 'var(--card-border)'}; border-left:3.5px solid ${isSel ? 'var(--brand-teal)' : 'var(--amber-zone)'}; border-radius:9px; margin-bottom:6px;">
<div style="display:flex; align-items:center; gap:8px; min-width:210px; flex:1.5;">
<input type="checkbox" ${isSel ? 'checked' : ''} onchange="toggleGroceryHistSelect('${escId}', this.checked)" style="width:17px; height:17px; accent-color:var(--brand-teal); cursor:pointer; flex-shrink:0;">
${thumbHtml}
<div style="min-width:0; flex:1;">
<div style="font-size:13px; font-weight:800; color:var(--text-main); line-height:1.25;">${escapeCashOutHtml(g.product)}</div>
<div style="font-size:10.5px; color:var(--text-muted); margin-top:2px; display:flex; flex-wrap:wrap; gap:5px; align-items:center;">
<span>${escapeCashOutHtml(g.requestedBy || 'Staff')} · ${escapeCashOutHtml(g.requestedTime || g.requestedDate || '')}</span>
${g.sku ? `<span style="font-family:monospace; color:var(--text-secondary);">SKU ${escapeCashOutHtml(g.sku)}</span>` : ''}
${g.stockAtRequest !== null && g.stockAtRequest !== undefined ? `<span>· Stock ${g.stockAtRequest}</span>` : ''}
</div>
${g.notes ? `<div style="font-size:11px; color:var(--amber-zone); margin-top:2px;">Note: ${escapeCashOutHtml(g.notes)}</div>` : ''}
</div>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
<select onchange="setGroceryOrderSupplier('${escId}', this.value)" title="Assign / change supplier (remembered for future orders)" style="background:var(--bg-layer-2); color:${(g.supplier || 'Unassigned') === 'Unassigned' ? 'var(--amber-zone)' : 'var(--text-secondary)'}; border:1px solid var(--card-border); border-radius:7px; padding:5px 7px; font-size:11px; font-weight:700; max-width:138px;">
${supSelectOpts}
</select>
<div style="display:inline-flex; align-items:center; border:1px solid var(--card-border); border-radius:8px; overflow:hidden; background:var(--bg-layer-2);">
<button type="button" onclick="stepGroceryOrderQty('${escId}', -1)" style="width:26px; height:30px; border:none; background:none; color:var(--text-main); font-weight:900; cursor:pointer;">−</button>
<input type="number" min="1" value="${g.qty}" onchange="setGroceryOrderQtyDirect('${escId}', this.value)" style="width:38px; height:30px; border:none; background:var(--bg-dark); color:var(--text-main); text-align:center; font-size:12.5px; font-weight:900;">
<span style="padding:0 6px; font-size:10.5px; color:var(--text-muted); font-weight:700;">${escapeCashOutHtml(g.unit || 'u')}</span>
<button type="button" onclick="stepGroceryOrderQty('${escId}', 1)" style="width:26px; height:30px; border:none; background:none; color:var(--text-main); font-weight:900; cursor:pointer;">+</button>
</div>
<button type="button" onclick="setGroceryOrderStatus('${escId}', 'ordered')" style="background:rgba(56,189,248,0.14); border:1px solid #38BDF8; color:#38BDF8; padding:6px 10px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">Ordered</button>
<button type="button" onclick="setGroceryOrderStatus('${escId}', 'self_buy')" style="background:rgba(167,139,250,0.14); border:1px solid #A78BFA; color:#C084FC; padding:6px 9px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">Self</button>
<button type="button" onclick="setGroceryOrderStatus('${escId}', 'received')" style="background:rgba(16,185,129,0.14); border:1px solid var(--green-zone); color:var(--green-zone); padding:6px 10px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">✓ Delivered</button>
<button type="button" onclick="setGroceryOrderStatus('${escId}', 'cancelled')" title="Remove item" style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.4); color:var(--red-zone); padding:6px 8px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer;">✕</button>
</div>
</div>`;
}).join('');

return `<div style="background:var(--card-bg); border:1px solid var(--card-border); border-left:4px solid ${borderLeftCol}; border-radius:12px; padding:11px 12px; margin-bottom:10px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
<label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
<input type="checkbox" ${allChk ? 'checked' : ''} onchange="toggleGrocerySupplierSelectAll('${escSup}', this.checked)" style="width:16px; height:16px; accent-color:var(--brand-teal);">
<span style="font-size:12px; font-weight:900; color:${borderLeftCol}; text-transform:uppercase; letter-spacing:0.05em;">${escapeCashOutHtml(supName)} (${rows.length})</span>
${supCfg.email ? `<span style="font-size:10.5px; color:var(--text-muted);">${escapeCashOutHtml(supCfg.email)}</span>` : ''}
</label>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="copyGroceryOrderListText('${escSup}', getFilteredGroceryOrdersToPlace().filter(x => (x.supplier||'Unassigned')==='${escSup}'))" class="foh-quiet-btn" style="padding:4px 9px; font-size:11px;">📋 Copy Group</button>
${supName !== 'Unassigned' ? `<button type="button" onclick="openGrocerySupplierEmailModal('${escSup}')" style="background:rgba(56,189,248,0.16); border:1px solid #38BDF8; color:#38BDF8; padding:4px 10px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer;">✉ Email ${escapeCashOutHtml(supName)}</button>` : ''}
</div>
</div>
${rowsHtml}
</div>`;
}).join('');
}

let awaitingHtml = '';
if (awaitingAll.length > 0) {
awaitingHtml = `<div style="margin-top:14px; background:var(--card-bg); border:1px solid var(--card-border); border-left:4px solid #38BDF8; border-radius:12px; padding:11px 12px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
<span style="font-size:12px; font-weight:900; color:#38BDF8; text-transform:uppercase; letter-spacing:0.05em;">Grocery Ordered — Awaiting Delivery (${awaitingAll.length})</span>
<span style="font-size:10.5px; color:var(--text-muted);">Scanning into Auphan Receiving auto-matches by SKU</span>
</div>
${awaitingAll.map(g => {
const escId = String(g.id).replace(/'/g, "\\'");
const isAupFull = g.status === 'auphan_received';
const isShort = g.status === 'auphan_short';
const isSelf = g.status === 'self_buy';
const badgeCol = isAupFull ? 'var(--green-zone)' : (isShort ? 'var(--red-zone)' : (isSelf ? '#C084FC' : '#38BDF8'));
const badgeTxt = isAupFull
? `✓ Auphan Received (${g.receivedQty}/${g.qty})`
: (isShort ? `⚠ Short (${g.receivedQty || 0}/${g.qty})` : (isSelf ? 'Self Buy' : 'Ordered'));
const thumbHtml = (typeof buildAuphanVisualThumbButtonHtml === 'function')
? buildAuphanVisualThumbButtonHtml({ product: g.product, sku: g.sku || '', category: g.category || '', imageUrl: g.imageUrl || '' }, true)
: '';
return `<div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; padding:8px 10px; background:var(--bg-dark); border:1px solid ${isAupFull ? 'var(--green-zone)' : 'var(--card-border)'}; border-left:3.5px solid ${badgeCol}; border-radius:9px; margin-bottom:6px;">
<div style="display:flex; align-items:center; gap:8px; min-width:200px; flex:1.4;">
${thumbHtml}
<div style="min-width:0; flex:1;">
<div style="font-size:12.5px; font-weight:800; color:var(--text-main); display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
<span>${escapeCashOutHtml(g.product)}</span>
<span style="font-size:10px; font-weight:800; color:${badgeCol}; border:1px solid ${badgeCol}; padding:1px 7px; border-radius:999px;">${badgeTxt}</span>
</div>
<div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">
<strong>${g.qty} ${escapeCashOutHtml(g.unit || 'Units')}</strong> · ${escapeCashOutHtml(g.supplier || 'Unassigned')}${g.sku ? ' · SKU ' + escapeCashOutHtml(g.sku) : ''}${g.auphanMatchedInfo && g.auphanMatchedInfo.receiveDate ? ' · Auphan: ' + escapeCashOutHtml(g.auphanMatchedInfo.receiveDate) : ''}
</div>
</div>
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
<button type="button" onclick="setGroceryOrderStatus('${escId}', 'received')" style="background:${isAupFull ? 'var(--green-zone)' : 'rgba(16,185,129,0.16)'}; border:1px solid var(--green-zone); color:${isAupFull ? '#0F172A' : 'var(--green-zone)'}; padding:6px 11px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">✓ ${isAupFull ? 'Confirm Delivered' : 'All Delivered'}</button>
<button type="button" onclick="openGroceryShortDeliveryModal('${escId}')" style="background:rgba(245,158,11,0.14); border:1px solid var(--amber-zone); color:var(--amber-zone); padding:6px 9px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer;">Short</button>
<button type="button" onclick="setGroceryOrderStatus('${escId}', 'requested')" title="Move back to Needs Order" style="background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-muted); padding:6px 8px; border-radius:8px; font-size:11px; font-weight:700; cursor:pointer;">↩</button>
</div>
</div>`;
}).join('')}
</div>`;
}

let deliveredHtml = '';
if (deliveredAll.length > 0) {
deliveredHtml = `<div style="margin-top:10px; background:var(--bg-dark); border:1px solid var(--card-border); border-left:3px solid var(--green-zone); border-radius:10px; padding:8px 11px;">
<button type="button" onclick="_groceryHistDeliveredOpen=!_groceryHistDeliveredOpen; renderGroceryRestockOrdersSection();" style="width:100%; background:none; border:none; padding:0; display:flex; justify-content:space-between; align-items:center; cursor:pointer; color:var(--text-secondary); font-size:11.5px; font-weight:800;">
<span><span style="color:var(--green-zone);">✓</span> Delivered Grocery Items (${deliveredAll.length}) — ${_groceryHistDeliveredOpen ? 'Expanded' : 'Minimized'}</span>
<span>${_groceryHistDeliveredOpen ? '▲' : '▾'}</span>
</button>
${_groceryHistDeliveredOpen ? `<div style="margin-top:8px;">${deliveredAll.map(g => {
const escId = String(g.id).replace(/'/g, "\\'");
return `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 2px; border-top:1px solid var(--separator-color); font-size:11.5px;">
<span style="color:var(--text-secondary);"><span style="color:var(--green-zone); font-weight:800;">✓</span> <strong>${escapeCashOutHtml(g.product)}</strong> (${g.qty} ${escapeCashOutHtml(g.unit || 'Units')}) · ${escapeCashOutHtml(g.supplier || 'Unassigned')} · ${escapeCashOutHtml(g.receivedDate || g.requestedDate || '')}</span>
<button type="button" onclick="setGroceryOrderStatus('${escId}', 'requested')" style="background:none; border:1px solid var(--card-border); color:var(--text-muted); padding:2px 7px; border-radius:6px; font-size:10.5px; cursor:pointer;">Reopen</button>
</div>`;
}).join('')}</div>` : ''}
</div>`;
}

const bulkBarHtml = selectedCount > 0 ? `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:8px 10px; margin-bottom:10px; background:rgba(32,227,178,0.12); border:1px solid var(--brand-teal); border-radius:10px;">
<span style="font-size:12px; font-weight:800; color:var(--brand-teal);">${selectedCount} grocery item${selectedCount === 1 ? '' : 's'} selected</span>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="applyBulkGroceryOrderAction('ordered')" style="background:rgba(56,189,248,0.2); border:1px solid #38BDF8; color:#38BDF8; padding:5px 10px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer;">Mark Ordered</button>
<button type="button" onclick="applyBulkGroceryOrderAction('self_buy')" style="background:rgba(167,139,250,0.2); border:1px solid #A78BFA; color:#C084FC; padding:5px 10px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer;">Self Buy</button>
<button type="button" onclick="applyBulkGroceryOrderAction('received')" style="background:rgba(16,185,129,0.2); border:1px solid var(--green-zone); color:var(--green-zone); padding:5px 10px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer;">✓ Delivered</button>
<button type="button" onclick="applyBulkGroceryOrderAction('copy')" class="foh-quiet-btn" style="padding:5px 10px; font-size:11px;">📋 Copy</button>
<button type="button" onclick="_groceryHistSelectedIds={}; renderGroceryRestockOrdersSection();" class="foh-quiet-btn" style="padding:5px 8px; font-size:11px;">Clear</button>
</div>
</div>` : '';

box.innerHTML = `<div class="levels-widget" style="max-width:100%; margin-top:0; border-left:4px solid var(--brand-teal);">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
<span style="font-size:15px; font-weight:900; color:var(--text-main);">🛒 Grocery Store Restock</span>
<span style="font-size:10px; font-weight:900; color:var(--brand-teal); background:rgba(32,227,178,0.14); border:1px solid rgba(32,227,178,0.45); padding:2px 7px; border-radius:999px;">v189</span>
<span style="font-size:11px; color:var(--text-muted); font-weight:700;">${toPlaceAll.length} To Order · ${awaitingAll.length} Awaiting</span>
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="openGroceryQuickAddModal()" style="background:var(--brand-teal); border:none; color:#0F172A; padding:6px 11px; border-radius:8px; font-size:11.5px; font-weight:900; cursor:pointer;">＋ Scan / Add Product</button>
<button type="button" onclick="openGrocerySupplierContactsModal()" class="foh-quiet-btn" style="padding:5px 9px; font-size:11px;">✉ Supplier Emails</button>
<button type="button" onclick="fetchGrocerySupplierMapIfNeeded(true, () => showTopToast({title:'✓ Suppliers Refreshed', message:'Loaded latest Auphan_Supplier_Map from Google Sheet.', variant:'ordered', durationMs:2400}))" class="foh-quiet-btn" style="padding:5px 9px; font-size:11px;">↻ Suppliers</button>
</div>
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center; margin-bottom:9px;">
<input type="text" class="notes-box" style="flex:1; min-width:180px; min-height:34px; margin-bottom:0; padding:5px 10px; font-size:12px;" value="${escapeCashOutHtml(_groceryHistSearch)}" placeholder="Filter grocery orders by product, SKU, or supplier…" oninput="_groceryHistSearch=this.value; renderGroceryRestockOrdersSection();">
</div>
<div style="display:flex; gap:5px; flex-wrap:wrap; margin-bottom:10px;">
${supFilterPills}
</div>
${bulkBarHtml}
${groupsHtml}
${awaitingHtml}
${deliveredHtml}
</div>`;
}

// =========================================================================
// AUTOMATIC AUPHAN RECEIVING SYNC -> GROCERY RESTOCK ORDERS
// =========================================================================
function applyAuphanReceivingToGroceryOrders(entries, sourceLabel) {
if (!Array.isArray(entries) || entries.length === 0) return 0;
if (!Array.isArray(groceryRestockOrders) || groceryRestockOrders.length === 0) return 0;

let matchedCount = 0;
const now = Date.now();
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const openOrders = groceryRestockOrders.filter(g =>
g && g.status !== 'received' && g.status !== 'cancelled'
);
if (openOrders.length === 0) return 0;

entries.forEach(entry => {
const rawQty = Number(entry.qty || entry.receivedQty || entry.quantity || 0);
if (rawQty <= 0) return;
const recSku = String(entry.sku || '').trim();
const recSkuNorm = normalizeGrocerySkuDigits(recSku);
const recProdId = String(entry.productId || '').trim();
const recProdNorm = normalizeGroceryProdName(entry.product || entry.name || '');
const recMs = (typeof parseAuphanReceiveDateMs === 'function') ? parseAuphanReceiveDateMs(entry.receiveDate || '') : 0;
const syncKey = entry.syncKey || ((entry.receiveId || entry.receiveDate || '') + '_' + (recProdId || recSku || recProdNorm));

openOrders.forEach(g => {
if (g.status === 'received' || g.status === 'cancelled') return;
if (g.auphanMatchedInfo && g.auphanMatchedInfo.syncKey === syncKey) return;

const gCreated = Number(g.createdAt || 0);
if (recMs > 0 && gCreated > 0 && recMs < (gCreated - 6 * 3600 * 1000)) return;

const gSku = String(g.sku || '').trim();
const gSkuNorm = normalizeGrocerySkuDigits(gSku);
const gProdId = String(g.productId || '').trim();
const gProdNorm = normalizeGroceryProdName(g.product || '');

const isMatch = Boolean(
(recSku && gSku && recSku === gSku) ||
(recSkuNorm && gSkuNorm && recSkuNorm.length >= 4 && recSkuNorm === gSkuNorm) ||
(recProdId && gProdId && recProdId === gProdId) ||
(recProdNorm && gProdNorm && recProdNorm === gProdNorm)
);
if (!isMatch) return;

const ordQty = Number(g.qty || 1);
const nextRec = Math.min(ordQty, Math.round((Number(g.receivedQty || 0) + rawQty) * 100) / 100);
g.receivedQty = nextRec;
g.auphanPendingReview = true;
g.auphanMatchedInfo = {
syncKey: syncKey,
receiveId: entry.receiveId || '',
receiveDate: entry.receiveDate || '',
rawQty: rawQty,
poNum: entry.poNum || '',
syncedAt: timeStr
};
g.status = nextRec >= ordQty ? 'auphan_received' : 'auphan_short';
g.updatedAt = now;

// Auto-learn supplier from poNum if Unassigned
if ((!g.supplier || g.supplier === 'Unassigned') && (entry.poNum || entry.supplier)) {
const learned = cleanGrocerySupplierFromPoClient(entry.poNum || '', entry.supplier || '');
if (learned) g.supplier = learned;
}
matchedCount++;
});
});

if (matchedCount > 0) {
renderGroceryRestockOrdersSection();
renderCashierHomeGroceryCard();
}
return matchedCount;
}

function renderAdminHomeGroceryQuickStrip() {
const adminPanels = document.getElementById('admin-overview-panels');
if (!adminPanels || !isAdminUser(currentLoggedInUser)) return;
let strip = document.getElementById('admin-home-grocery-quick-strip');
if (!strip) {
strip = document.createElement('div');
strip.id = 'admin-home-grocery-quick-strip';
strip.style.marginBottom = '12px';
const coinsStrip = document.getElementById('admin-home-coins-requests-strip');
if (coinsStrip && coinsStrip.nextSibling) {
adminPanels.insertBefore(strip, coinsStrip.nextSibling);
} else {
adminPanels.prepend(strip);
}
}
const openList = (groceryRestockOrders || []).filter(g => g && g.status !== 'received' && g.status !== 'cancelled');
const reqCnt = openList.filter(g => (g.status || 'requested') === 'requested').length;
const ordCnt = openList.length - reqCnt;
strip.innerHTML = `<div class="history-card" style="margin-bottom:0; padding:10px 14px; border-left:4px solid ${reqCnt > 0 ? 'var(--amber-zone)' : 'var(--brand-teal)'}; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
<div>
<div style="font-size:12.5px; font-weight:800; color:var(--text-main);">🛒 Grocery Store Restock <span style="font-size:10px; font-weight:800; color:var(--brand-teal); margin-left:4px;">v189</span></div>
<div style="font-size:11px; color:var(--text-muted);">${reqCnt > 0 ? `<strong style="color:var(--amber-zone);">${reqCnt} requested</strong>` : '0 requested'} · ${ordCnt} awaiting delivery</div>
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="openGroceryQuickAddModal()" style="background:rgba(32,227,178,0.16); border:1px solid var(--brand-teal); color:var(--brand-teal); padding:6px 11px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">＋ Scan / Add</button>
<button type="button" onclick="switchView('history'); setTimeout(()=>{ const el=document.getElementById('history-grocery-restock-section'); if(el) el.scrollIntoView({behavior:'smooth', block:'start'}); }, 120);" class="foh-quiet-btn" style="padding:6px 10px; font-size:11.5px;">Open List ➔</button>
</div>
</div>`;
}

// =========================================================================
// WIRE v169 HOOKS CLEANLY INTO DASHBOARD, HISTORY & BOOT
// =========================================================================
(function initGroceryRestockV169Hooks() {
if (typeof renderHomeDashboard === 'function' && !renderHomeDashboard._v169GroceryWrapped) {
const _origHome = renderHomeDashboard;
renderHomeDashboard = function() {
const r = _origHome.apply(this, arguments);
renderCashierHomeGroceryCard(false);
renderAdminHomeGroceryQuickStrip();
return r;
};
renderHomeDashboard._v169GroceryWrapped = true;
}

if (typeof renderAdminCommandCenter === 'function' && !renderAdminCommandCenter._v169GroceryWrapped) {
const _origAdm = renderAdminCommandCenter;
renderAdminCommandCenter = function() {
const r = _origAdm.apply(this, arguments);
renderAdminHomeGroceryQuickStrip();
return r;
};
renderAdminCommandCenter._v169GroceryWrapped = true;
}

if (typeof renderHistoryView === 'function' && !renderHistoryView._v169GroceryWrapped) {
const _origHist = renderHistoryView;
renderHistoryView = function() {
const r = _origHist.apply(this, arguments);
fetchGrocerySupplierMapIfNeeded(false);
renderGroceryRestockOrdersSection();
return r;
};
renderHistoryView._v169GroceryWrapped = true;
}

if (typeof bootSombrerosApp === 'function' && !bootSombrerosApp._v169GroceryWrapped) {
const _origBoot = bootSombrerosApp;
bootSombrerosApp = function() {
const r = _origBoot.apply(this, arguments);
setTimeout(() => {
fetchGrocerySupplierMapIfNeeded(false);
fetchAuphanCatalogIfNeeded(() => {});
}, 1400);
return r;
};
bootSombrerosApp._v169GroceryWrapped = true;
}
})();


// =========================================================================
// H) CHEF & STAFF TIMESHEETS, TIME CLOCK & PAYROLL CALCULATOR (v170)
// =========================================================================
let _tsAdminSubTab = 'shifts'; // 'shifts' | 'calculator' | 'rules'
let _tsSelectedStaff = 'Oscar';
let _tsPeriodOffset = 0; // 0 = current period, -1 = previous period, etc.
let _tsCustomStart = '';
let _tsCustomEnd = '';
let _tsCalcBonusAmt = '';
let _tsCalcBonusNote = '';
let _tsCalcDeductAmt = '';
let _tsCalcDeductNote = '';
let _tsLiveTickTimer = null;

function tsPad2(n) {
return String(Math.floor(Math.abs(Number(n) || 0))).padStart(2, '0');
}

function tsNowHHMM(dObj) {
const d = dObj || new Date();
return tsPad2(d.getHours()) + ':' + tsPad2(d.getMinutes());
}

function tsFormat12h(hhmm) {
const s = String(hhmm || '').trim();
const m = s.match(/^(\d{1,2}):(\d{2})$/);
if (!m) return s || '—';
let h = parseInt(m[1], 10);
const min = m[2];
const ap = h >= 12 ? 'PM' : 'AM';
h = h % 12;
if (h === 0) h = 12;
return h + ':' + min + ' ' + ap;
}

function tsParseHHMMToMins(hhmm) {
const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
if (!m) return null;
return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function tsApplyRoundingMinutes(rawMins, roundStep) {
const step = Number(roundStep || 0);
if (step <= 1) return rawMins;
return Math.round(rawMins / step) * step;
}

function tsComputeShiftNetHours(entry, overrideRounding) {
if (!entry || !entry.clockIn || !entry.clockOut) return 0;
const inM = tsParseHHMMToMins(entry.clockIn);
const outM = tsParseHHMMToMins(entry.clockOut);
if (inM === null || outM === null) return 0;
let diff = outM - inM;
if (diff < 0) diff += 24 * 60; // overnight shift support
const brk = Math.max(0, Number(entry.breakMinutes || 0));
let netMins = Math.max(0, diff - brk);
const rStep = overrideRounding !== undefined ? Number(overrideRounding) : Number((timesheetConfig && timesheetConfig.roundingMinutes) || 0);
netMins = tsApplyRoundingMinutes(netMins, rStep);
return Math.round((netMins / 60) * 100) / 100;
}

function tsFormatDatePretty(dateKey) {
const p = String(dateKey || '').split('-').map(Number);
if (p.length !== 3 || p.some(isNaN)) return String(dateKey || '');
const dt = new Date(p[0], p[1] - 1, p[2], 12, 0, 0);
return dt.toLocaleDateString(currentLang === 'es' ? 'es-MX' : 'en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
}

function tsAddDaysToDateKey(dateKey, deltaDays) {
const p = String(dateKey || getLocalDateKey()).split('-').map(Number);
const dt = new Date(p[0], p[1] - 1, p[2], 12, 0, 0);
dt.setDate(dt.getDate() + deltaDays);
return getLocalDateKey(dt);
}

function tsGetMondayOfWeek(dateKey) {
const p = String(dateKey || getLocalDateKey()).split('-').map(Number);
const dt = new Date(p[0], p[1] - 1, p[2], 12, 0, 0);
const day = dt.getDay();
const diff = (day === 0 ? -6 : 1 - day);
dt.setDate(dt.getDate() + diff);
return getLocalDateKey(dt);
}

function tsGetActivePeriodBounds() {
const cfg = timesheetConfig || {};
const cycle = cfg.payCycle || 'biweekly';
const todayKey = getLocalDateKey();

if (cycle === 'custom') {
const s = _tsCustomStart || tsAddDaysToDateKey(todayKey, -13);
const e = _tsCustomEnd || todayKey;
return { startKey: s <= e ? s : e, endKey: s <= e ? e : s, label: `${tsFormatDatePretty(s)} – ${tsFormatDatePretty(e)}`, cycle: 'custom' };
}

if (cycle === 'weekly') {
const curMon = tsGetMondayOfWeek(todayKey);
const startKey = tsAddDaysToDateKey(curMon, _tsPeriodOffset * 7);
const endKey = tsAddDaysToDateKey(startKey, 6);
return { startKey, endKey, label: `${tsFormatDatePretty(startKey)} – ${tsFormatDatePretty(endKey)}`, cycle: 'weekly' };
}

if (cycle === 'semimonthly') {
const now = new Date();
let y = now.getFullYear();
let m = now.getMonth();
let half = now.getDate() <= 15 ? 0 : 1;
const totalHalf = (y * 24) + (m * 2) + half + _tsPeriodOffset;
const targetY = Math.floor(totalHalf / 24);
const remHalf = ((totalHalf % 24) + 24) % 24;
const targetM = Math.floor(remHalf / 2);
const targetHalf = remHalf % 2;
const sDt = new Date(targetY, targetM, targetHalf === 0 ? 1 : 16, 12, 0, 0);
const eDt = targetHalf === 0 ? new Date(targetY, targetM, 15, 12, 0, 0) : new Date(targetY, targetM + 1, 0, 12, 0, 0);
const startKey = getLocalDateKey(sDt);
const endKey = getLocalDateKey(eDt);
return { startKey, endKey, label: `${tsFormatDatePretty(startKey)} – ${tsFormatDatePretty(endKey)}`, cycle: 'semimonthly' };
}

// Default: biweekly anchored to a Monday
const anchor = cfg.anchorDate || '2026-11-30';
const aP = anchor.split('-').map(Number);
const tP = todayKey.split('-').map(Number);
const aMs = Date.UTC(aP[0], aP[1] - 1, aP[2]);
const tMs = Date.UTC(tP[0], tP[1] - 1, tP[2]);
const diffDays = Math.floor((tMs - aMs) / 86400000);
const periodIdx = Math.floor(diffDays / 14) + _tsPeriodOffset;
const startKey = tsAddDaysToDateKey(anchor, periodIdx * 14);
const endKey = tsAddDaysToDateKey(startKey, 13);
return { startKey, endKey, label: `${tsFormatDatePretty(startKey)} – ${tsFormatDatePretty(endKey)}`, cycle: 'biweekly' };
}

function tsGetStaffHourlyRate(staffName) {
const name = String(staffName || '').trim();
if (!name) return 25;
if (timesheetConfig && timesheetConfig.staffRates && Number(timesheetConfig.staffRates[name]) > 0) {
return Number(timesheetConfig.staffRates[name]);
}
if (typeof businessBaseline === 'object' && businessBaseline && Array.isArray(businessBaseline.staffRates)) {
const match = businessBaseline.staffRates.find(s => s && String(s.name || '').trim().toLowerCase() === name.toLowerCase() && s.payType === 'hourly' && Number(s.rate) > 0);
if (match) return Number(match.rate);
}
return 25;
}

function tsSetStaffHourlyRate(staffName, rawRate) {
const name = String(staffName || '').trim();
if (!name) return;
const val = Math.max(0, Math.round((Number(rawRate) || 0) * 100) / 100);
if (!timesheetConfig.staffRates) timesheetConfig.staffRates = {};
timesheetConfig.staffRates[name] = val;
timesheetConfig.updatedAt = Date.now();
if (typeof businessBaseline === 'object' && businessBaseline && Array.isArray(businessBaseline.staffRates)) {
const m = businessBaseline.staffRates.find(s => s && String(s.name || '').trim().toLowerCase() === name.toLowerCase());
if (m && m.payType === 'hourly') m.rate = val;
}
saveSombrerosState(true);
renderTimesheetsView();
}

function tsGetActiveOpenShift(staffName) {
const who = String(staffName || currentLoggedInUser || '').trim();
if (!who) return null;
return (timesheetEntries || []).find(t =>
t && !t.deleted && String(t.staff || '').trim().toLowerCase() === who.toLowerCase() && t.status === 'clocked_in' && !t.clockOut
) || null;
}

function tsGetElapsedSecondsForOpenShift(shift) {
if (!shift) return 0;
let startMs = Number(shift.clockedInMs || 0);
if (!startMs && shift.dateKey && shift.clockIn) {
const dp = shift.dateKey.split('-').map(Number);
const tp = shift.clockIn.split(':').map(Number);
if (dp.length === 3 && tp.length === 2) {
startMs = new Date(dp[0], dp[1] - 1, dp[2], tp[0], tp[1], 0).getTime();
}
}
if (!startMs) return 0;
const now = Date.now();
let liveBreakMs = Math.max(0, Number(shift.breakMinutes || 0)) * 60000;
if (shift.breakStartedMs) {
liveBreakMs += Math.max(0, now - Number(shift.breakStartedMs));
}
return Math.max(0, Math.floor((now - startMs - liveBreakMs) / 1000));
}

function tsFormatDurationHMS(totalSecs) {
const s = Math.max(0, Math.floor(totalSecs || 0));
const hrs = Math.floor(s / 3600);
const mins = Math.floor((s % 3600) / 60);
const secs = s % 60;
return tsPad2(hrs) + ':' + tsPad2(mins) + ':' + tsPad2(secs);
}

function tsSyncEntryToCloudSheet(entry) {
if (!entry || (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode)) return;
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run.withFailureHandler(() => {}).syncTimesheetEntry(entry);
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify({ action: 'syncTimesheetEntry', entry: entry })
}).catch(() => {});
}
}

function tsClockInNow(staffOverride) {
if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) {
if (typeof notifyTrainingModeBlocked === 'function') notifyTrainingModeBlocked();
return;
}
const staff = String(staffOverride || currentLoggedInUser || 'Oscar').trim();
const existing = tsGetActiveOpenShift(staff);
if (existing) {
showInfo(currentLang === 'es' ? `Ya tienes un turno abierto desde ${existing.dateKey} a las ${tsFormat12h(existing.clockIn)}.` : `You are already clocked in since ${existing.dateKey} at ${tsFormat12h(existing.clockIn)}.`);
return;
}
const now = new Date();
const nowMs = now.getTime();
const dateKey = getLocalDateKey(now);
const hhmm = tsNowHHMM(now);
const defBreak = Number((timesheetConfig && timesheetConfig.defaultBreakMinutes) || 0);
const entry = {
id: 'ts_' + nowMs + '_' + Math.random().toString(36).slice(2, 6),
staff: staff,
dateKey: dateKey,
clockIn: hhmm,
clockOut: '',
originalClockIn: hhmm,
originalClockOut: '',
clockedInMs: nowMs,
clockedOutMs: 0,
breakMinutes: defBreak,
breakStartedMs: 0,
netHours: 0,
status: 'clocked_in',
isManual: false,
isEdited: false,
isStatHoliday: false,
notes: '',
auditLog: [{ at: dateKey + ' ' + tsFormat12h(hhmm), by: currentLoggedInUser || staff, detail: 'Clocked in' }],
createdAt: nowMs,
updatedAt: nowMs,
deleted: false
};
timesheetEntries.unshift(entry);
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('timesheet', 'clock_in', `${staff} clocked in at ${tsFormat12h(hhmm)} (${dateKey})`, entry);
}
saveSombrerosState(true);
tsSyncEntryToCloudSheet(entry);
renderChefHomeTimesheetCard();
renderAdminHomeTimesheetStrip();
if (document.getElementById('view-timesheets')?.classList.contains('active')) renderTimesheetsView();
showTopToast({
title: currentLang === 'es' ? '▶ Entrada Registrada' : '▶ Clocked In',
message: `${staff} · ${tsFormat12h(hhmm)} (${tsFormatDatePretty(dateKey)})`,
variant: 'ordered',
durationMs: 2800
});
}

function tsToggleLiveBreak(entryId) {
const entry = (timesheetEntries || []).find(t => t && t.id === entryId);
if (!entry || entry.status !== 'clocked_in') return;
const now = Date.now();
const timeLbl = getLocalDateKey() + ' ' + tsFormat12h(tsNowHHMM());
if (entry.breakStartedMs) {
const elapsedMin = Math.max(1, Math.round((now - Number(entry.breakStartedMs)) / 60000));
entry.breakMinutes = Math.max(0, Number(entry.breakMinutes || 0) + elapsedMin);
entry.breakStartedMs = 0;
entry.auditLog = entry.auditLog || [];
entry.auditLog.push({ at: timeLbl, by: currentLoggedInUser || entry.staff, detail: `Ended break (+${elapsedMin}m, total ${entry.breakMinutes}m)` });
showTopToast({
title: currentLang === 'es' ? '▶ Fin de Descanso' : '▶ Break Ended',
message: currentLang === 'es' ? `Descanso registrado: +${elapsedMin} min (Total ${entry.breakMinutes} min)` : `Logged +${elapsedMin} min break (Total ${entry.breakMinutes} min)`,
variant: 'ordered',
durationMs: 2600
});
} else {
entry.breakStartedMs = now;
entry.auditLog = entry.auditLog || [];
entry.auditLog.push({ at: timeLbl, by: currentLoggedInUser || entry.staff, detail: 'Started unpaid break' });
showTopToast({
title: currentLang === 'es' ? '☕ En Descanso' : '☕ Break Started',
message: currentLang === 'es' ? 'El cronómetro está pausado. Toca "Reanudar" al volver.' : 'Shift timer paused. Tap "Resume Shift" when back.',
variant: 'amber',
durationMs: 2600
});
}
entry.updatedAt = now;
saveSombrerosState(true);
tsSyncEntryToCloudSheet(entry);
renderChefHomeTimesheetCard();
if (document.getElementById('view-timesheets')?.classList.contains('active')) renderTimesheetsView();
}

function tsOpenClockOutModal(entryId) {
const entry = (timesheetEntries || []).find(t => t && t.id === entryId);
if (!entry) return;
const isEs = currentLang === 'es';
const now = new Date();
const nowHHMM = tsNowHHMM(now);
let preBreak = Number(entry.breakMinutes || 0);
if (entry.breakStartedMs) {
preBreak += Math.max(1, Math.round((now.getTime() - Number(entry.breakStartedMs)) / 60000));
}
const isStale = (now.getTime() - Number(entry.clockedInMs || 0)) > (14 * 3600 * 1000);
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `<div style="display:flex; flex-direction:column; gap:10px;">
<div style="background:var(--bg-dark); border:1px solid ${isStale ? 'var(--amber-zone)' : 'var(--brand-teal)'}; border-radius:10px; padding:10px 12px;">
<div style="font-size:11px; font-weight:800; color:${isStale ? 'var(--amber-zone)' : 'var(--brand-teal)'}; text-transform:uppercase;">${isStale ? (isEs ? '⚠ Turno Abierto de Otro Día' : '⚠ Open Shift From Earlier') : (isEs ? 'Finalizar Turno Actual' : 'Finish Current Shift')}</div>
<div style="font-size:14px; font-weight:800; color:var(--text-main); margin-top:2px;">${escapeCashOutHtml(entry.staff)} · ${tsFormatDatePretty(entry.dateKey)}</div>
<div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">${isEs ? 'Entrada:' : 'Clocked In:'} <strong style="color:var(--text-main);">${tsFormat12h(entry.clockIn)}</strong></div>
</div>
<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:4px;">${isEs ? 'Hora de Salida' : 'Clock-Out Time'}</label>
<input type="time" id="ts-co-out" class="notes-box" style="min-height:40px; margin-bottom:0; padding:7px 10px; font-size:14px; font-weight:800;" value="${isStale ? '16:30' : nowHHMM}">
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:4px;">${isEs ? 'Descanso No Pagado (min)' : 'Unpaid Break (min)'}</label>
<input type="number" min="0" max="180" step="5" id="ts-co-break" class="notes-box" style="min-height:40px; margin-bottom:0; padding:7px 10px; font-size:14px; font-weight:800;" value="${preBreak}">
</div>
</div>
<div style="display:flex; gap:5px; flex-wrap:wrap;">
<span style="font-size:11px; color:var(--text-muted); align-self:center;">${isEs ? 'Descanso rápido:' : 'Quick break:'}</span>
${[0, 15, 30, 45, 60].map(m => `<button type="button" class="co-subtle-toggle-btn" onclick="document.getElementById('ts-co-break').value=${m};">${m} min</button>`).join('')}
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:4px;">${isEs ? 'Nota del turno (opcional)' : 'Shift Note (optional)'}</label>
<input type="text" id="ts-co-note" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13px;" value="${escapeCashOutHtml(entry.notes || '')}" placeholder="${isEs ? 'Ej. Prep extra para catering…' : 'e.g. Stayed late for catering prep…'}">
</div>
</div>`;
}
showModal({
title: isEs ? '■ Fichar Salida' : '■ Clock Out',
text: '',
type: 'custom-editor',
showCancel: true,
confirmLabel: isEs ? 'Confirmar Salida ✓' : 'Confirm Clock Out ✓',
onConfirm: () => {
const outVal = String(document.getElementById('ts-co-out')?.value || nowHHMM).trim();
const brkVal = Math.max(0, parseInt(document.getElementById('ts-co-break')?.value, 10) || 0);
const noteVal = String(document.getElementById('ts-co-note')?.value || '').trim();
const tsNow = Date.now();
const wasManualOut = isStale || outVal !== nowHHMM;
entry.clockOut = outVal;
if (!entry.originalClockOut) entry.originalClockOut = nowHHMM;
entry.clockedOutMs = tsNow;
entry.breakMinutes = brkVal;
entry.breakStartedMs = 0;
entry.notes = noteVal;
entry.status = 'pending';
if (wasManualOut) entry.isEdited = true;
entry.netHours = tsComputeShiftNetHours(entry);
entry.updatedAt = tsNow;
entry.auditLog = entry.auditLog || [];
entry.auditLog.push({
at: getLocalDateKey() + ' ' + tsFormat12h(nowHHMM),
by: currentLoggedInUser || entry.staff,
detail: `Clocked out ${tsFormat12h(outVal)} (${entry.netHours.toFixed(2)} hrs, ${brkVal}m break)${wasManualOut ? ' [adjusted out time]' : ''}`
});
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('timesheet', 'clock_out', `${entry.staff} clocked out (${entry.dateKey} ${tsFormat12h(entry.clockIn)}–${tsFormat12h(outVal)} · ${entry.netHours.toFixed(2)}h)`, entry);
}
saveSombrerosState(true);
tsSyncEntryToCloudSheet(entry);
renderChefHomeTimesheetCard();
renderAdminHomeTimesheetStrip();
if (document.getElementById('view-timesheets')?.classList.contains('active')) renderTimesheetsView();
showTopToast({
title: isEs ? '✓ Turno Guardado' : '✓ Shift Logged',
message: `${entry.staff}: ${tsFormat12h(entry.clockIn)} – ${tsFormat12h(outVal)} (${entry.netHours.toFixed(2)} hrs)`,
variant: 'procedure',
durationMs: 3400
});
}
});
}

function tsOpenAddOrEditShiftModal(entryIdOrNull, presetStaff) {
if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) {
if (typeof notifyTrainingModeBlocked === 'function') notifyTrainingModeBlocked();
return;
}
const isEs = currentLang === 'es';
const isAdm = isAdminUser(currentLoggedInUser);
const existing = entryIdOrNull ? (timesheetEntries || []).find(t => t && t.id === entryIdOrNull) : null;
if (existing && existing.status === 'paid' && !isAdm) {
showInfo(isEs ? 'Este turno ya fue pagado y bloqueado por Administración. Pide a Patricia o Benedict si necesitas un ajuste.' : 'This shift has already been paid and locked by Admin. Ask Patricia or Benedict if an adjustment is needed.');
return;
}

const staffList = (employees || ['Oscar']).filter(e => e && e !== 'Open Shift');
const defaultStaff = existing ? existing.staff : (presetStaff || (isAdm ? (_tsSelectedStaff === 'ALL' ? 'Oscar' : _tsSelectedStaff) : (currentLoggedInUser || 'Oscar')));
const defDate = existing ? existing.dateKey : getLocalDateKey();
const defIn = existing ? (existing.clockIn || '09:00') : '09:00';
const defOut = existing ? (existing.clockOut || '16:30') : '16:30';
const defBrk = existing ? Number(existing.breakMinutes || 0) : Number((timesheetConfig && timesheetConfig.defaultBreakMinutes) || 0);
const defNote = existing ? (existing.notes || '') : '';
const defStat = existing ? Boolean(existing.isStatHoliday) : false;

const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `<div style="display:flex; flex-direction:column; gap:10px;">
<div style="display:grid; grid-template-columns:${isAdm ? '1fr 1fr' : '1fr'}; gap:8px;">
${isAdm ? `<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:4px;">Staff Member</label>
<select id="ts-ed-staff" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 9px; font-size:13px;">
${staffList.map(s => `<option value="${escapeCashOutHtml(s)}" ${s === defaultStaff ? 'selected' : ''}>${escapeCashOutHtml(s)}</option>`).join('')}
</select>
</div>` : ''}
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:4px;">${isEs ? 'Fecha del Turno *' : 'Shift Date *'}</label>
<input type="date" id="ts-ed-date" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 9px; font-size:13px;" value="${escapeCashOutHtml(defDate)}">
</div>
</div>
<div style="display:grid; grid-template-columns:1fr 1fr 0.85fr; gap:8px;">
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--green-zone); margin-bottom:4px;">${isEs ? 'Entrada *' : 'Clock In *'}</label>
<input type="time" id="ts-ed-in" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 8px; font-size:13.5px; font-weight:800;" value="${escapeCashOutHtml(defIn)}" oninput="tsPreviewEditModalHours()">
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--brand-red); margin-bottom:4px;">${isEs ? 'Salida *' : 'Clock Out *'}</label>
<input type="time" id="ts-ed-out" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 8px; font-size:13.5px; font-weight:800;" value="${escapeCashOutHtml(defOut)}" oninput="tsPreviewEditModalHours()">
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:4px;">${isEs ? 'Descanso (m)' : 'Break (m)'}</label>
<input type="number" min="0" max="180" step="5" id="ts-ed-brk" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 8px; font-size:13.5px; font-weight:800;" value="${defBrk}" oninput="tsPreviewEditModalHours()">
</div>
</div>
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:8px 11px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px;">
<span style="font-size:12px; color:var(--text-muted);">${isEs ? 'Horas Netas Calculadas:' : 'Calculated Net Hours:'}</span>
<strong id="ts-ed-hours-preview" style="font-size:15px; color:var(--brand-teal); font-variant-numeric:tabular-nums;">0.00 hrs</strong>
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:4px;">${isEs ? 'Motivo / Nota (ej. olvidé fichar, día festivo, catering)' : 'Reason / Note (e.g. forgot to clock in, extra prep)'}</label>
<input type="text" id="ts-ed-note" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13px;" value="${escapeCashOutHtml(defNote)}" placeholder="${isEs ? 'Agrega un comentario breve…' : 'Brief note for payroll record…'}">
</div>
${isAdm ? `<label style="display:flex; align-items:center; gap:8px; font-size:12.5px; color:var(--text-main); cursor:pointer;">
<input type="checkbox" id="ts-ed-stat" ${defStat ? 'checked' : ''} style="width:16px; height:16px; accent-color:var(--brand-teal);">
<span>🍁 Statutory Holiday Shift (1.5× BC Stat Holiday Pay)</span>
</label>` : ''}
</div>`;
}
showModal({
title: existing
? (isEs ? '✎ Editar Horario del Turno' : '✎ Edit Shift Hours')
: (isEs ? '＋ Agregar Turno Olvidado / Anterior' : '＋ Add Missed / Past Shift'),
text: isEs ? 'Puedes agregar o corregir turnos de esta semana o semanas anteriores. Quedará registrado en el historial.' : 'Add or fix shifts from this week or any previous week. All edits are saved with an audit trail.',
type: 'custom-editor',
wide: true,
showCancel: true,
confirmLabel: existing ? (isEs ? 'Guardar Cambios ✓' : 'Save Changes ✓') : (isEs ? 'Agregar Turno ✓' : 'Add Shift ✓'),
onConfirm: () => {
const staffVal = isAdm ? (document.getElementById('ts-ed-staff')?.value || defaultStaff) : defaultStaff;
const dateVal = String(document.getElementById('ts-ed-date')?.value || defDate).trim();
const inVal = String(document.getElementById('ts-ed-in')?.value || '').trim();
const outVal = String(document.getElementById('ts-ed-out')?.value || '').trim();
const brkVal = Math.max(0, parseInt(document.getElementById('ts-ed-brk')?.value, 10) || 0);
const noteVal = String(document.getElementById('ts-ed-note')?.value || '').trim();
const statVal = isAdm ? Boolean(document.getElementById('ts-ed-stat')?.checked) : defStat;

if (!dateVal || !inVal || !outVal) {
showInfo(isEs ? 'Completa fecha, hora de entrada y hora de salida.' : 'Please enter date, clock-in time, and clock-out time.');
return;
}
const now = Date.now();
const stampLbl = getLocalDateKey() + ' ' + tsFormat12h(tsNowHHMM());
const actor = currentLoggedInUser || staffVal;

if (existing) {
const oldDesc = `${existing.dateKey} ${tsFormat12h(existing.clockIn)}–${tsFormat12h(existing.clockOut || '—')} (${existing.breakMinutes || 0}m)`;
existing.staff = staffVal;
existing.dateKey = dateVal;
existing.clockIn = inVal;
existing.clockOut = outVal;
existing.breakMinutes = brkVal;
existing.breakStartedMs = 0;
existing.notes = noteVal;
existing.isStatHoliday = statVal;
existing.isEdited = true;
if (existing.status === 'clocked_in') existing.status = 'pending';
if (!isAdm && existing.status === 'approved') existing.status = 'pending';
existing.netHours = tsComputeShiftNetHours(existing);
existing.updatedAt = now;
existing.auditLog = existing.auditLog || [];
existing.auditLog.push({
at: stampLbl,
by: actor,
detail: `Edited from [${oldDesc}] to [${dateVal} ${tsFormat12h(inVal)}–${tsFormat12h(outVal)} (${brkVal}m)]${noteVal ? ' — ' + noteVal : ''}`
});
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('timesheet', 'shift_edited', `${actor} edited ${staffVal}'s shift (${dateVal} ${tsFormat12h(inVal)}–${tsFormat12h(outVal)}, ${existing.netHours.toFixed(2)}h)`, existing);
}
saveSombrerosState(true);
tsSyncEntryToCloudSheet(existing);
} else {
const rec = {
id: 'ts_' + now + '_' + Math.random().toString(36).slice(2, 6),
staff: staffVal,
dateKey: dateVal,
clockIn: inVal,
clockOut: outVal,
originalClockIn: '',
originalClockOut: '',
clockedInMs: 0,
clockedOutMs: 0,
breakMinutes: brkVal,
breakStartedMs: 0,
netHours: 0,
status: isAdm ? 'approved' : 'pending',
isManual: true,
isEdited: false,
isStatHoliday: statVal,
notes: noteVal,
auditLog: [{
at: stampLbl,
by: actor,
detail: `Added manual shift (${dateVal} ${tsFormat12h(inVal)}–${tsFormat12h(outVal)}, ${brkVal}m break)${noteVal ? ' — ' + noteVal : ''}`
}],
createdAt: now,
updatedAt: now,
deleted: false
};
rec.netHours = tsComputeShiftNetHours(rec);
timesheetEntries.unshift(rec);
timesheetEntries.sort((a, b) => String(b.dateKey || '').localeCompare(String(a.dateKey || '')) || (Number(b.createdAt || 0) - Number(a.createdAt || 0)));
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('timesheet', 'shift_added_manual', `${actor} added missed shift for ${staffVal} (${dateVal} ${tsFormat12h(inVal)}–${tsFormat12h(outVal)}, ${rec.netHours.toFixed(2)}h)`, rec);
}
if (!isAdm && typeof triggerAdminNotificationAlert === 'function') {
triggerAdminNotificationAlert('order', {
title: `Timesheet Entry Added (${staffVal})`,
staff: staffVal,
summary: `${tsFormatDatePretty(dateVal)}: ${tsFormat12h(inVal)} – ${tsFormat12h(outVal)} (${rec.netHours.toFixed(2)} hrs)`,
notes: noteVal
});
}
saveSombrerosState(true);
tsSyncEntryToCloudSheet(rec);
}
renderChefHomeTimesheetCard();
renderAdminHomeTimesheetStrip();
if (document.getElementById('view-timesheets')?.classList.contains('active')) renderTimesheetsView();
showTopToast({
title: existing ? (isEs ? '✓ Turno Actualizado' : '✓ Shift Updated') : (isEs ? '✓ Turno Agregado' : '✓ Missed Shift Added'),
message: `${staffVal} · ${tsFormatDatePretty(dateVal)} (${tsFormat12h(inVal)} – ${tsFormat12h(outVal)})`,
variant: 'procedure',
durationMs: 3000
});
}
});
setTimeout(tsPreviewEditModalHours, 30);
}

function tsPreviewEditModalHours() {
const prev = document.getElementById('ts-ed-hours-preview');
if (!prev) return;
const inV = document.getElementById('ts-ed-in')?.value || '';
const outV = document.getElementById('ts-ed-out')?.value || '';
const brkV = Math.max(0, parseInt(document.getElementById('ts-ed-brk')?.value, 10) || 0);
const hrs = tsComputeShiftNetHours({ clockIn: inV, clockOut: outV, breakMinutes: brkV });
prev.innerText = hrs.toFixed(2) + ' hrs';
}

// =========================================================================
// BC EMPLOYMENT STANDARDS PAYROLL CALCULATOR ENGINE
// =========================================================================
function tsCalculatePayrollForEntries(entriesList, staffName, bonusAmt = 0, deductAmt = 0) {
const cfg = timesheetConfig || {};
const rate = tsGetStaffHourlyRate(staffName);
const useBcOt = cfg.bcOvertimeEnabled !== false;
const dailyOtThresh = Number(cfg.dailyOtThreshold || 8);
const dailyDblThresh = Number(cfg.dailyDoubleThreshold || 12);
const weeklyOtThresh = Number(cfg.weeklyOtThreshold || 40);
const vacPct = Math.max(0, Number(cfg.vacationPayPct !== undefined ? cfg.vacationPayPct : 4));
const statMult = Number(cfg.statHolidayMultiplier || 1.5);

const completed = (entriesList || [])
.filter(t => t && !t.deleted && t.clockIn && t.clockOut)
.slice()
.sort((a, b) => String(a.dateKey || '').localeCompare(String(b.dateKey || '')) || String(a.clockIn || '').localeCompare(String(b.clockIn || '')));

// Group by date first for accurate BC daily OT even if staff has split shifts on the same day
const byDay = {};
completed.forEach(t => {
const h = tsComputeShiftNetHours(t);
t._calcHours = h;
if (!byDay[t.dateKey]) byDay[t.dateKey] = { dateKey: t.dateKey, shifts: [], totalHrs: 0, isStat: false };
byDay[t.dateKey].shifts.push(t);
byDay[t.dateKey].totalHrs = Math.round((byDay[t.dateKey].totalHrs + h) * 100) / 100;
if (t.isStatHoliday) byDay[t.dateKey].isStat = true;
});

let totalHours = 0;
let regularHours = 0;
let dailyOtHours = 0;
let doubleTimeHours = 0;
let statHours15 = 0;
const weeklyStraightBuckets = {}; // { [mondayKey]: regularHours }

Object.values(byDay).sort((a, b) => a.dateKey.localeCompare(b.dateKey)).forEach(dayObj => {
const h = dayObj.totalHrs;
totalHours += h;
if (dayObj.isStat) {
const s15 = Math.min(h, dailyDblThresh);
const s20 = Math.max(0, h - dailyDblThresh);
statHours15 += s15;
doubleTimeHours += s20;
return;
}
if (!useBcOt) {
regularHours += h;
return;
}
const straight = Math.min(h, dailyOtThresh);
const ot15 = Math.max(0, Math.min(h, dailyDblThresh) - dailyOtThresh);
const ot20 = Math.max(0, h - dailyDblThresh);
dailyOtHours += ot15;
doubleTimeHours += ot20;
const wkKey = tsGetMondayOfWeek(dayObj.dateKey);
weeklyStraightBuckets[wkKey] = (weeklyStraightBuckets[wkKey] || 0) + straight;
});

let weeklyOtHours = 0;
if (useBcOt) {
Object.values(weeklyStraightBuckets).forEach(wkStraight => {
if (wkStraight > weeklyOtThresh) {
regularHours += weeklyOtThresh;
weeklyOtHours += (wkStraight - weeklyOtThresh);
} else {
regularHours += wkStraight;
}
});
}

const r2 = n => Math.round(Number(n || 0) * 100) / 100;
totalHours = r2(totalHours);
regularHours = r2(regularHours);
const totalOt15Hours = r2(dailyOtHours + weeklyOtHours);
doubleTimeHours = r2(doubleTimeHours);
statHours15 = r2(statHours15);

const regPay = r2(regularHours * rate);
const ot15Pay = r2(totalOt15Hours * rate * 1.5);
const dblPay = r2(doubleTimeHours * rate * 2.0);
const statPay = r2(statHours15 * rate * statMult);
const baseGross = r2(regPay + ot15Pay + dblPay + statPay);
const vacationPay = r2(baseGross * (vacPct / 100));
const bonus = r2(Math.max(0, Number(bonusAmt) || 0));
const deduction = r2(Math.max(0, Number(deductAmt) || 0));
const totalPay = r2(baseGross + vacationPay + bonus - deduction);

return {
staffName,
rate,
useBcOt,
vacPct,
statMult,
shiftCount: completed.length,
totalHours,
regularHours,
dailyOtHours: r2(dailyOtHours),
weeklyOtHours: r2(weeklyOtHours),
totalOt15Hours,
doubleTimeHours,
statHours15,
regPay,
ot15Pay,
dblPay,
statPay,
baseGross,
vacationPay,
bonus,
deduction,
totalPay,
entries: completed
};
}

// =========================================================================
// KITCHEN HOME DASHBOARD LIVE CLOCK-IN / CLOCK-OUT CARD (BILINGUAL)
// =========================================================================
function ensureTimesheetLiveClockInterval() {
if (_tsLiveTickTimer) return;
_tsLiveTickTimer = setInterval(() => {
const el1 = document.getElementById('chef-ts-live-timer');
const el2 = document.getElementById('ts-view-live-timer');
if (!el1 && !el2) return;
const openShift = tsGetActiveOpenShift(currentLoggedInUser);
if (!openShift) return;
const txt = tsFormatDurationHMS(tsGetElapsedSecondsForOpenShift(openShift));
if (el1) el1.innerText = txt;
if (el2) el2.innerText = txt;
}, 1000);
}

function renderChefHomeTimesheetCard() {
const box = document.getElementById('chef-home-timesheet-card');
if (!box) return;
// Hide on Admin Overview (Admin has its own compact strip in admin-overview-panels)
if (isAdminUser(currentLoggedInUser) && currentAdminWorkspaceMode === 'admin') {
box.style.display = 'none';
return;
}
// Restrict in-app clock-in/out card to Oscar only (other staff don't clock in/out in this app)
if (String(currentLoggedInUser || '').trim().toLowerCase() !== 'oscar') {
box.style.display = 'none';
return;
}
box.style.display = 'block';
ensureTimesheetLiveClockInterval();

const isEs = currentLang === 'es';
const staff = currentLoggedInUser || 'Oscar';
const openShift = tsGetActiveOpenShift(staff);
const period = tsGetActivePeriodBounds();
const periodShifts = (timesheetEntries || []).filter(t =>
t && !t.deleted && String(t.staff || '').toLowerCase() === staff.toLowerCase() &&
t.dateKey >= period.startKey && t.dateKey <= period.endKey && t.clockOut
);
const periodHours = Math.round(periodShifts.reduce((s, t) => s + tsComputeShiftNetHours(t), 0) * 100) / 100;

if (openShift) {
const elapsedSecs = tsGetElapsedSecondsForOpenShift(openShift);
const isStale = elapsedSecs > (14 * 3600);
const onBreak = Boolean(openShift.breakStartedMs);
const escId = String(openShift.id).replace(/'/g, "\\'");
box.innerHTML = `<div class="levels-widget" style="margin-top:0; border-left:4px solid ${isStale ? 'var(--amber-zone)' : (onBreak ? '#38BDF8' : 'var(--green-zone)')}; padding:13px 15px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
<div>
<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
<span style="font-size:10.5px; font-weight:900; color:${isStale ? 'var(--amber-zone)' : (onBreak ? '#38BDF8' : 'var(--green-zone)')}; background:${isStale ? 'rgba(245,158,11,0.16)' : (onBreak ? 'rgba(56,189,248,0.16)' : 'rgba(16,185,129,0.16)')}; border:1px solid ${isStale ? 'var(--amber-zone)' : (onBreak ? '#38BDF8' : 'var(--green-zone)')}; padding:2px 8px; border-radius:999px;">
${isStale ? (isEs ? '⚠ OLVIDASTE FICHAR SALIDA' : '⚠ FORGOT TO CLOCK OUT?') : (onBreak ? (isEs ? '☕ EN DESCANSO' : '☕ ON BREAK') : (isEs ? '● EN TURNO' : '● CLOCKED IN'))}
</span>
<span style="font-size:11.5px; color:var(--text-muted);">${isEs ? 'Entrada:' : 'Since'} <strong style="color:var(--text-main);">${tsFormat12h(openShift.clockIn)}</strong> (${tsFormatDatePretty(openShift.dateKey)})</span>
</div>
<div id="chef-ts-live-timer" style="font-size:26px; font-weight:900; color:var(--text-main); font-variant-numeric:tabular-nums; margin-top:4px; letter-spacing:0.5px;">${tsFormatDurationHMS(elapsedSecs)}</div>
</div>
<div style="display:flex; gap:7px; flex-wrap:wrap;">
<button type="button" onclick="tsToggleLiveBreak('${escId}')" style="background:var(--bg-layer-2); border:1px solid ${onBreak ? '#38BDF8' : 'var(--card-border)'}; color:${onBreak ? '#38BDF8' : 'var(--text-main)'}; padding:9px 12px; border-radius:10px; font-size:12px; font-weight:800; cursor:pointer;">
${onBreak ? (isEs ? '▶ Reanudar' : '▶ Resume') : (isEs ? '☕ Descanso' : '☕ Break')}
</button>
<button type="button" onclick="tsOpenClockOutModal('${escId}')" style="background:var(--brand-red); border:none; color:#FFFFFF; padding:9px 16px; border-radius:10px; font-size:12.5px; font-weight:900; cursor:pointer;">
${isEs ? '■ Fichar Salida' : '■ Clock Out'}
</button>
</div>
</div>
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding-top:8px; border-top:1px solid var(--separator-color); font-size:11.5px; color:var(--text-muted);">
<span>${isEs ? 'Este periodo:' : 'This Period:'} <strong style="color:var(--text-main);">${periodHours.toFixed(2)} hrs</strong> (${periodShifts.length} ${isEs ? 'turnos' : 'shifts'})</span>
<div style="display:flex; gap:6px;">
<button type="button" onclick="tsOpenAddOrEditShiftModal(null, '${escapeCashOutHtml(staff).replace(/'/g, "\\'")}')" class="co-subtle-toggle-btn">＋ ${isEs ? 'Turno Olvidado' : 'Add Missed'}</button>
<button type="button" onclick="switchView('timesheets')" class="co-subtle-toggle-btn active-chip">${isEs ? 'Mis Horas ➔' : 'My Timesheet ➔'}</button>
</div>
</div>
</div>`;
} else {
box.innerHTML = `<div class="levels-widget" style="margin-top:0; border-left:4px solid var(--brand-teal); padding:13px 15px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:9px;">
<div>
<div style="font-size:11px; font-weight:800; color:var(--brand-teal); text-transform:uppercase; letter-spacing:0.06em;">⏱ ${isEs ? 'Control de Horas' : 'Shift Time Clock'}</div>
<div style="font-size:13.5px; font-weight:800; color:var(--text-main); margin-top:2px;">${escapeCashOutHtml(staff)} · <span style="color:var(--text-muted); font-weight:600;">${isEs ? 'Fuera de turno' : 'Not clocked in'}</span></div>
</div>
<button type="button" onclick="tsClockInNow('${escapeCashOutHtml(staff).replace(/'/g, "\\'")}')" style="background:var(--green-zone); border:none; color:#0B1220; padding:10px 18px; border-radius:10px; font-size:13px; font-weight:900; cursor:pointer; box-shadow:0 4px 12px rgba(16,185,129,0.28);">
${isEs ? '▶ Fichar Entrada' : '▶ Clock In'}
</button>
</div>
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding-top:8px; border-top:1px solid var(--separator-color); font-size:11.5px; color:var(--text-muted);">
<span>${isEs ? 'Este periodo:' : 'This Period:'} <strong style="color:var(--text-main);">${periodHours.toFixed(2)} hrs</strong> (${periodShifts.length} ${isEs ? 'turnos' : 'shifts'})</span>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="tsOpenAddOrEditShiftModal(null, '${escapeCashOutHtml(staff).replace(/'/g, "\\'")}')" class="co-subtle-toggle-btn">＋ ${isEs ? 'Agregar Turno Olvidado' : 'Add Missed Shift'}</button>
<button type="button" onclick="switchView('timesheets')" class="co-subtle-toggle-btn active-chip">${isEs ? 'Ver / Editar Horas ➔' : 'View / Edit Hours ➔'}</button>
</div>
</div>
</div>`;
}
}

function renderAdminHomeTimesheetStrip() {
const adminPanels = document.getElementById('admin-overview-panels');
if (!adminPanels || !isAdminUser(currentLoggedInUser)) return;
let strip = document.getElementById('admin-home-timesheet-strip');
if (!strip) {
strip = document.createElement('div');
strip.id = 'admin-home-timesheet-strip';
strip.style.marginBottom = '12px';
const grStrip = document.getElementById('admin-home-grocery-quick-strip');
if (grStrip && grStrip.nextSibling) adminPanels.insertBefore(strip, grStrip.nextSibling);
else adminPanels.prepend(strip);
}
const active = (timesheetEntries || []).filter(t => t && !t.deleted);
const liveNow = active.filter(t => t.status === 'clocked_in' && !t.clockOut);
const pendingRev = active.filter(t => t.status === 'pending').length;
const period = tsGetActivePeriodBounds();
const oscarPeriod = active.filter(t => String(t.staff || '').toLowerCase() === 'oscar' && t.dateKey >= period.startKey && t.dateKey <= period.endKey && t.clockOut);
const oscarPay = tsCalculatePayrollForEntries(oscarPeriod, 'Oscar');

const liveTag = liveNow.length > 0
? `<span style="font-size:10px; font-weight:900; color:var(--green-zone); background:rgba(16,185,129,0.16); border:1px solid var(--green-zone); padding:1px 7px; border-radius:999px;">● ${liveNow.map(x => escapeCashOutHtml(x.staff)).join(', ')} On Clock</span>`
: '';

strip.innerHTML = `<div class="history-card" style="margin-bottom:0; padding:10px 14px; border-left:4px solid ${pendingRev > 0 ? 'var(--amber-zone)' : 'var(--brand-teal)'}; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
<div>
<div style="font-size:12.5px; font-weight:800; color:var(--text-main); display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
<span>⏱ Chef Timesheets &amp; Payroll</span>
<span style="font-size:10px; font-weight:800; color:var(--brand-teal);">v170</span>
${liveTag}
</div>
<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
Oscar (${period.label}): <strong style="color:var(--text-main);">${oscarPay.totalHours.toFixed(2)} hrs</strong> · Est. <strong style="color:var(--green-zone);">${fmtCad(oscarPay.totalPay)}</strong>${pendingRev > 0 ? ` · <strong style="color:var(--amber-zone);">${pendingRev} pending review</strong>` : ''}
</div>
</div>
<button type="button" onclick="switchView('timesheets')" class="foh-quiet-btn" style="border-color:var(--brand-teal); color:var(--brand-teal); padding:6px 11px; font-size:11.5px;">Open Timesheets &amp; Pay Calc ➔</button>
</div>`;
}

// =========================================================================
// ADMIN ACTIONS: APPROVE, STAT TOGGLE, DELETE, PAY & LOCK, EXPORT
// =========================================================================
function tsAdminToggleApprove(entryId) {
const e = (timesheetEntries || []).find(t => t && t.id === entryId);
if (!e || e.status === 'paid') return;
const next = e.status === 'approved' ? 'pending' : 'approved';
e.status = next;
e.approvedBy = next === 'approved' ? (currentLoggedInUser || 'Admin') : '';
e.updatedAt = Date.now();
e.auditLog = e.auditLog || [];
e.auditLog.push({ at: getLocalDateKey() + ' ' + tsFormat12h(tsNowHHMM()), by: currentLoggedInUser || 'Admin', detail: next === 'approved' ? 'Approved shift' : 'Reopened to pending' });
saveSombrerosState(true);
tsSyncEntryToCloudSheet(e);
renderTimesheetsView();
renderAdminHomeTimesheetStrip();
}

function tsAdminApproveAllInPeriod() {
const period = tsGetActivePeriodBounds();
const staffF = _tsSelectedStaff;
let cnt = 0;
const now = Date.now();
const stamp = getLocalDateKey() + ' ' + tsFormat12h(tsNowHHMM());
(timesheetEntries || []).forEach(e => {
if (!e || e.deleted || e.status !== 'pending' || !e.clockOut) return;
if (staffF !== 'ALL' && String(e.staff || '').toLowerCase() !== staffF.toLowerCase()) return;
if (e.dateKey < period.startKey || e.dateKey > period.endKey) return;
e.status = 'approved';
e.approvedBy = currentLoggedInUser || 'Admin';
e.updatedAt = now;
e.auditLog = e.auditLog || [];
e.auditLog.push({ at: stamp, by: currentLoggedInUser || 'Admin', detail: 'Bulk approved' });
tsSyncEntryToCloudSheet(e);
cnt++;
});
if (cnt > 0) {
saveSombrerosState(true);
renderTimesheetsView();
renderAdminHomeTimesheetStrip();
showTopToast({ title: `✓ Approved ${cnt} Shift(s)`, message: 'Ready for pay calculation & payout.', variant: 'ordered', durationMs: 2600 });
}
}

function tsAdminToggleStatHoliday(entryId) {
const e = (timesheetEntries || []).find(t => t && t.id === entryId);
if (!e || e.status === 'paid') return;
e.isStatHoliday = !e.isStatHoliday;
e.updatedAt = Date.now();
e.auditLog = e.auditLog || [];
e.auditLog.push({ at: getLocalDateKey() + ' ' + tsFormat12h(tsNowHHMM()), by: currentLoggedInUser || 'Admin', detail: e.isStatHoliday ? 'Marked Stat Holiday (1.5x)' : 'Removed Stat Holiday flag' });
saveSombrerosState(true);
tsSyncEntryToCloudSheet(e);
renderTimesheetsView();
}

function tsDeleteShift(entryId) {
const e = (timesheetEntries || []).find(t => t && t.id === entryId);
if (!e) return;
if (e.status === 'paid' && !isAdminUser(currentLoggedInUser)) return;
showModal({
title: currentLang === 'es' ? 'Eliminar Turno' : 'Delete Shift Entry',
text: `${e.staff} · ${tsFormatDatePretty(e.dateKey)} (${tsFormat12h(e.clockIn)} – ${tsFormat12h(e.clockOut || '—')})?`,
type: 'info',
showCancel: true,
confirmLabel: currentLang === 'es' ? 'Eliminar' : 'Delete',
onConfirm: () => {
e.deleted = true;
e.updatedAt = Date.now();
e.auditLog = e.auditLog || [];
e.auditLog.push({ at: getLocalDateKey() + ' ' + tsFormat12h(tsNowHHMM()), by: currentLoggedInUser || 'Admin', detail: 'Deleted shift' });
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('timesheet', 'shift_deleted', `Deleted shift ${e.staff} ${e.dateKey}`, e);
}
saveSombrerosState(true);
tsSyncEntryToCloudSheet(e);
renderChefHomeTimesheetCard();
renderAdminHomeTimesheetStrip();
renderTimesheetsView();
}
});
}

function tsMarkPeriodPaidAndLock() {
const staff = _tsSelectedStaff === 'ALL' ? 'Oscar' : _tsSelectedStaff;
const period = tsGetActivePeriodBounds();
const periodEntries = (timesheetEntries || []).filter(t =>
t && !t.deleted && String(t.staff || '').toLowerCase() === staff.toLowerCase() &&
t.dateKey >= period.startKey && t.dateKey <= period.endKey && t.clockOut
);
if (periodEntries.length === 0) {
showInfo('No completed shifts found in this pay period to pay.');
return;
}
const calc = tsCalculatePayrollForEntries(periodEntries, staff, _tsCalcBonusAmt, _tsCalcDeductAmt);
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `<div style="display:flex; flex-direction:column; gap:10px;">
<div style="background:var(--bg-dark); border:1px solid var(--green-zone); border-radius:10px; padding:11px 13px;">
<div style="font-size:11px; font-weight:800; color:var(--green-zone); text-transform:uppercase;">Final Pay Period Lock &amp; Receipt</div>
<div style="font-size:15px; font-weight:900; color:var(--text-main); margin-top:3px;">${escapeCashOutHtml(staff)} · ${period.label}</div>
<div style="font-size:12.5px; color:var(--text-secondary); margin-top:3px;">${calc.shiftCount} shifts · <strong>${calc.totalHours.toFixed(2)} hrs</strong> · Total Owed: <strong style="color:var(--green-zone); font-size:15px;">${fmtCad(calc.totalPay)} CAD</strong></div>
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:4px;">Payment Method</label>
<select id="ts-pay-method" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13px;">
<option value="e-Transfer">Interac e-Transfer</option>
<option value="Cash from Safe">Cash from Safe (Bi-Weekly Bank Run)</option>
<option value="Cheque">Cheque</option>
<option value="Direct Deposit">Direct Deposit / Payroll Provider</option>
</select>
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:4px;">Payment Reference / Note (Optional)</label>
<input type="text" id="ts-pay-note" class="notes-box" style="min-height:36px; margin-bottom:0; padding:7px 10px; font-size:12.5px;" placeholder="e.g. Paid via e-Transfer ref #1234">
</div>
<div style="font-size:11px; color:var(--text-muted);">Locking this period prevents staff from accidentally altering already-paid shifts. Admins can unlock anytime from Pay Rules &amp; History.</div>
</div>`;
}
showModal({
title: '💰 Mark Pay Period Paid & Lock Shifts',
text: '',
type: 'custom-editor',
showCancel: true,
confirmLabel: 'Confirm Paid & Lock ✓',
onConfirm: () => {
const method = document.getElementById('ts-pay-method')?.value || 'e-Transfer';
const note = String(document.getElementById('ts-pay-note')?.value || '').trim();
const now = Date.now();
const runId = 'pr_' + now;
const stamp = getLocalDateKey() + ' ' + tsFormat12h(tsNowHHMM());
const shiftIds = [];
periodEntries.forEach(e => {
e.status = 'paid';
e.payRunId = runId;
e.paidAt = now;
e.updatedAt = now;
e.auditLog = e.auditLog || [];
e.auditLog.push({ at: stamp, by: currentLoggedInUser || 'Admin', detail: `Locked & Paid (${method})` });
shiftIds.push(e.id);
tsSyncEntryToCloudSheet(e);
});
const payRun = {
id: runId,
staff: staff,
startKey: period.startKey,
endKey: period.endKey,
periodLabel: period.label,
rate: calc.rate,
shiftIds: shiftIds,
shiftCount: calc.shiftCount,
totalHours: calc.totalHours,
regularHours: calc.regularHours,
ot15Hours: calc.totalOt15Hours,
doubleHours: calc.doubleTimeHours,
statHours: calc.statHours15,
baseGross: calc.baseGross,
vacationPay: calc.vacationPay,
vacationPct: calc.vacPct,
bonus: calc.bonus,
bonusNote: _tsCalcBonusNote || '',
deduction: calc.deduction,
deductionNote: _tsCalcDeductNote || '',
totalPay: calc.totalPay,
paymentMethod: method,
note: note,
paidBy: currentLoggedInUser || 'Admin',
paidDate: getLocalDateKey(),
paidAt: now,
createdAt: now,
updatedAt: now
};
timesheetPayRuns.unshift(payRun);
if (method === 'Cash from Safe' && typeof cashOutBatchChefPayout !== 'undefined') {
cashOutBatchChefPayout = calc.totalPay.toFixed(2);
cashOutBatchChefNote = `${staff} (${period.startKey} to ${period.endKey}, ${calc.totalHours.toFixed(2)}h)`;
}
_tsCalcBonusAmt = '';
_tsCalcBonusNote = '';
_tsCalcDeductAmt = '';
_tsCalcDeductNote = '';
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('timesheet', 'pay_period_paid', `Paid ${staff} ${fmtCad(calc.totalPay)} (${calc.totalHours.toFixed(2)}h · ${period.startKey}–${period.endKey} · ${method})`, payRun);
}
saveSombrerosState(true);
renderTimesheetsView();
renderAdminHomeTimesheetStrip();
showTopToast({
title: `✓ Period Paid & Locked (${fmtCad(calc.totalPay)})`,
message: method === 'Cash from Safe' ? 'Shifts locked & Chef Payout amount pre-filled in Cash-Outs Step 2!' : `Locked ${shiftIds.length} shifts and saved to Pay Run History.`,
variant: 'ordered',
durationMs: 4200
});
}
});
}

function tsUnlockPayRun(runId) {
const run = (timesheetPayRuns || []).find(r => r && r.id === runId);
if (!run) return;
const now = Date.now();
const stamp = getLocalDateKey() + ' ' + tsFormat12h(tsNowHHMM());
(run.shiftIds || []).forEach(id => {
const e = (timesheetEntries || []).find(t => t && t.id === id);
if (e && e.status === 'paid') {
e.status = 'approved';
e.payRunId = '';
e.updatedAt = now;
e.auditLog = e.auditLog || [];
e.auditLog.push({ at: stamp, by: currentLoggedInUser || 'Admin', detail: 'Unlocked from paid run' });
tsSyncEntryToCloudSheet(e);
}
});
timesheetPayRuns = (timesheetPayRuns || []).filter(r => r && r.id !== runId);
saveSombrerosState(true);
renderTimesheetsView();
showTopToast({ title: '🔓 Pay Period Unlocked', message: 'Shifts moved back to Approved so you can edit or recalculate.', variant: 'amber', durationMs: 3000 });
}

function tsBuildPayStubPlainText(calc, period) {
const lines = [
'SOMBREROS MEXICAN PRODUCTS & TAQUERIA — PAY STATEMENT',
`Employee: ${calc.staffName}`,
`Pay Period: ${period.startKey} to ${period.endKey} (${period.label})`,
`Hourly Rate: $${calc.rate.toFixed(2)} / hr`,
'----------------------------------------',
`Regular Hours: ${calc.regularHours.toFixed(2)} hrs × $${calc.rate.toFixed(2)} = ${fmtCad(calc.regPay)}`,
calc.totalOt15Hours > 0 ? `Overtime (1.5×): ${calc.totalOt15Hours.toFixed(2)} hrs × $${(calc.rate * 1.5).toFixed(2)} = ${fmtCad(calc.ot15Pay)}` : '',
calc.doubleTimeHours > 0 ? `Double Time (2.0×): ${calc.doubleTimeHours.toFixed(2)} hrs × $${(calc.rate * 2).toFixed(2)} = ${fmtCad(calc.dblPay)}` : '',
calc.statHours15 > 0 ? `Stat Holiday (${calc.statMult}×): ${calc.statHours15.toFixed(2)} hrs = ${fmtCad(calc.statPay)}` : '',
calc.vacPct > 0 ? `Vacation Pay (${calc.vacPct}%): ${fmtCad(calc.vacationPay)}` : '',
calc.bonus > 0 ? `Bonus / Extra${_tsCalcBonusNote ? ' (' + _tsCalcBonusNote + ')' : ''}: +${fmtCad(calc.bonus)}` : '',
calc.deduction > 0 ? `Deduction / Advance${_tsCalcDeductNote ? ' (' + _tsCalcDeductNote + ')' : ''}: -${fmtCad(calc.deduction)}` : '',
'----------------------------------------',
`TOTAL HOURS: ${calc.totalHours.toFixed(2)} hrs (${calc.shiftCount} shifts)`,
`TOTAL PAY OWED: ${fmtCad(calc.totalPay)} CAD`,
'',
'Daily Shifts:',
...calc.entries.map(e => `• ${e.dateKey}: ${tsFormat12h(e.clockIn)} – ${tsFormat12h(e.clockOut)}${Number(e.breakMinutes || 0) > 0 ? ' (-' + e.breakMinutes + 'm brk)' : ''} = ${tsComputeShiftNetHours(e).toFixed(2)} hrs${e.isStatHoliday ? ' [STAT]' : ''}`)
].filter(Boolean);
return lines.join('\n');
}

function tsCopyPayStubText() {
const staff = _tsSelectedStaff === 'ALL' ? 'Oscar' : _tsSelectedStaff;
const period = tsGetActivePeriodBounds();
const entries = (timesheetEntries || []).filter(t => t && !t.deleted && String(t.staff || '').toLowerCase() === staff.toLowerCase() && t.dateKey >= period.startKey && t.dateKey <= period.endKey && t.clockOut);
const calc = tsCalculatePayrollForEntries(entries, staff, _tsCalcBonusAmt, _tsCalcDeductAmt);
const txt = tsBuildPayStubPlainText(calc, period);
if (navigator.clipboard && navigator.clipboard.writeText) {
navigator.clipboard.writeText(txt).then(() => {
showTopToast({ title: '📋 Pay Summary Copied', message: `Copied ${staff}'s pay stub (${fmtCad(calc.totalPay)}) — ready to paste into WhatsApp or Email.`, variant: 'ordered', durationMs: 3000 });
});
} else {
showInfo(txt);
}
}

function tsPrintPayStubWindow() {
const staff = _tsSelectedStaff === 'ALL' ? 'Oscar' : _tsSelectedStaff;
const period = tsGetActivePeriodBounds();
const entries = (timesheetEntries || []).filter(t => t && !t.deleted && String(t.staff || '').toLowerCase() === staff.toLowerCase() && t.dateKey >= period.startKey && t.dateKey <= period.endKey && t.clockOut);
const calc = tsCalculatePayrollForEntries(entries, staff, _tsCalcBonusAmt, _tsCalcDeductAmt);
const w = window.open('', '_blank', 'width=760,height=840');
if (!w) { tsCopyPayStubText(); return; }
const rows = calc.entries.map(e => `<tr><td>${escapeCashOutHtml(e.dateKey)}</td><td>${tsFormat12h(e.clockIn)}</td><td>${tsFormat12h(e.clockOut)}</td><td>${Number(e.breakMinutes || 0)}m</td><td style="text-align:right;font-weight:700;">${tsComputeShiftNetHours(e).toFixed(2)}</td><td>${escapeCashOutHtml(e.notes || (e.isStatHoliday ? 'Stat Holiday' : ''))}</td></tr>`).join('');
w.document.write(`<!DOCTYPE html><html><head><title>Pay Statement — ${escapeCashOutHtml(staff)}</title><style>body{font-family:Arial,sans-serif;padding:28px;color:#0F172A;max-width:700px;margin:0 auto}h1{margin:0;color:#FF5A5F;font-size:22px}table{width:100%;border-collapse:collapse;margin-top:14px;font-size:12.5px}th,td{border:1px solid #CBD5E1;padding:7px 9px;text-align:left}th{background:#F1F5F9}.tot{font-size:18px;font-weight:900;color:#059669;margin-top:14px}@media print{button{display:none}}</style></head><body><h1>SOMBREROS MEXICAN PRODUCTS &amp; TAQUERIA</h1><div style="font-size:12px;color:#475569;margin-bottom:16px;">1151 Homer St, Vancouver, BC · Pay Statement</div><div><strong>Employee:</strong> ${escapeCashOutHtml(staff)} &nbsp;|&nbsp; <strong>Period:</strong> ${period.startKey} to ${period.endKey} &nbsp;|&nbsp; <strong>Rate:</strong> $${calc.rate.toFixed(2)}/hr</div><table><thead><tr><th>Category</th><th>Hours</th><th style="text-align:right;">Amount (CAD)</th></tr></thead><tbody><tr><td>Regular Hours</td><td>${calc.regularHours.toFixed(2)}</td><td style="text-align:right;">${fmtCad(calc.regPay)}</td></tr>${calc.totalOt15Hours > 0 ? `<tr><td>Overtime (1.5×)</td><td>${calc.totalOt15Hours.toFixed(2)}</td><td style="text-align:right;">${fmtCad(calc.ot15Pay)}</td></tr>` : ''}${calc.doubleTimeHours > 0 ? `<tr><td>Double Time (2.0×)</td><td>${calc.doubleTimeHours.toFixed(2)}</td><td style="text-align:right;">${fmtCad(calc.dblPay)}</td></tr>` : ''}${calc.statHours15 > 0 ? `<tr><td>Stat Holiday (${calc.statMult}×)</td><td>${calc.statHours15.toFixed(2)}</td><td style="text-align:right;">${fmtCad(calc.statPay)}</td></tr>` : ''}${calc.vacPct > 0 ? `<tr><td>Vacation Pay (${calc.vacPct}%)</td><td>—</td><td style="text-align:right;">${fmtCad(calc.vacationPay)}</td></tr>` : ''}${calc.bonus > 0 ? `<tr><td>Bonus / Extra (${escapeCashOutHtml(_tsCalcBonusNote || '')})</td><td>—</td><td style="text-align:right;">+${fmtCad(calc.bonus)}</td></tr>` : ''}${calc.deduction > 0 ? `<tr><td>Deduction / Advance (${escapeCashOutHtml(_tsCalcDeductNote || '')})</td><td>—</td><td style="text-align:right;">-${fmtCad(calc.deduction)}</td></tr>` : ''}</tbody></table><div class="tot">Total Pay Owed: ${fmtCad(calc.totalPay)} CAD (${calc.totalHours.toFixed(2)} Total Hours)</div><h3 style="margin-top:22px;font-size:14px;">Daily Shifts Breakdown</h3><table><thead><tr><th>Date</th><th>In</th><th>Out</th><th>Break</th><th style="text-align:right;">Hours</th><th>Notes</th></tr></thead><tbody>${rows}</tbody></table><div style="margin-top:20px;"><button onclick="window.print()" style="padding:9px 18px;background:#0F172A;color:#fff;border:none;border-radius:8px;font-weight:700;cursor:pointer;">Print / Save as PDF</button></div></body></html>`);
w.document.close();
}

function tsExportPayrollExcel(customRunId) {
const run = customRunId ? (timesheetPayRuns || []).find(r => r && r.id === customRunId) : null;
const staff = run ? run.staff : (_tsSelectedStaff === 'ALL' ? 'Oscar' : _tsSelectedStaff);
const period = run ? { startKey: run.startKey, endKey: run.endKey, label: run.periodLabel } : tsGetActivePeriodBounds();
const entries = (timesheetEntries || []).filter(t =>
t && !t.deleted && String(t.staff || '').toLowerCase() === staff.toLowerCase() &&
t.dateKey >= period.startKey && t.dateKey <= period.endKey && t.clockOut
);
const calc = tsCalculatePayrollForEntries(entries, staff, run ? run.bonus : _tsCalcBonusAmt, run ? run.deduction : _tsCalcDeductAmt);

if (typeof XLSX === 'undefined') {
const csvRows = ['Date,Staff,Clock In,Clock Out,Break (min),Net Hours,Stat Holiday,Status,Source,Notes'];
calc.entries.forEach(e => {
const src = e.isManual ? 'Manual' : (e.isEdited ? 'Edited' : 'Clock');
csvRows.push([e.dateKey, e.staff, e.clockIn, e.clockOut, e.breakMinutes || 0, tsComputeShiftNetHours(e).toFixed(2), e.isStatHoliday ? 'YES' : 'NO', e.status, src, '"' + String(e.notes || '').replace(/"/g, '""') + '"'].join(','));
});
const blob = new Blob([csvRows.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = `Sombreros_Timesheet_${staff}_${period.startKey}_to_${period.endKey}.csv`;
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
URL.revokeObjectURL(url);
return;
}

const wb = XLSX.utils.book_new();
const sumAoa = [
['SOMBREROS MEXICAN PRODUCTS & TAQUERIA — PAYROLL TIMESHEET', '', ''],
['Employee', staff, ''],
['Pay Period', `${period.startKey} to ${period.endKey}`, ''],
['Hourly Rate (CAD)', calc.rate, ''],
['BC Overtime Rules Active', calc.useBcOt ? 'YES (>8h/day or >40h/wk = 1.5x, >12h/day = 2.0x)' : 'NO (Flat Rate)', ''],
['', '', ''],
['Earnings Category', 'Hours', 'Amount (CAD)'],
['Regular Hours', calc.regularHours, calc.regPay],
['Overtime (1.5x)', calc.totalOt15Hours, calc.ot15Pay],
['Double Time (2.0x)', calc.doubleTimeHours, calc.dblPay],
[`Stat Holiday (${calc.statMult}x)`, calc.statHours15, calc.statPay],
['Base Gross Wages', calc.totalHours, calc.baseGross],
[`Vacation Pay (${calc.vacPct}%)`, '', calc.vacationPay],
['Bonus / Extra', '', calc.bonus],
['Deductions / Advances', '', -calc.deduction],
['TOTAL PAY OWED (CAD)', calc.totalHours, calc.totalPay]
];
const wsSum = XLSX.utils.aoa_to_sheet(sumAoa);
wsSum['!cols'] = [{ wch: 34 }, { wch: 14 }, { wch: 18 }];
XLSX.utils.book_append_sheet(wb, wsSum, 'Payroll Summary');

const detAoa = [['Date', 'Staff', 'Clock In', 'Clock Out', 'Break (min)', 'Net Hours', 'Stat Holiday', 'Status', 'Source', 'Original Punches', 'Notes', 'Audit Trail']];
calc.entries.forEach(e => {
const src = e.isManual ? 'Manual Entry' : (e.isEdited ? 'Clocked + Edited' : 'Live Clock');
const orig = (e.originalClockIn || e.originalClockOut) ? `${e.originalClockIn || '-'} to ${e.originalClockOut || '-'}` : '';
const audit = (e.auditLog || []).map(a => `[${a.at} ${a.by}] ${a.detail}`).join(' | ');
detAoa.push([e.dateKey, e.staff, e.clockIn, e.clockOut, Number(e.breakMinutes || 0), tsComputeShiftNetHours(e), e.isStatHoliday ? 'YES' : 'NO', e.status, src, orig, e.notes || '', audit]);
});
const wsDet = XLSX.utils.aoa_to_sheet(detAoa);
wsDet['!cols'] = [{ wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 11 }, { wch: 12 }, { wch: 11 }, { wch: 15 }, { wch: 18 }, { wch: 28 }, { wch: 44 }];
XLSX.utils.book_append_sheet(wb, wsDet, 'Daily Shifts & Audit');

const fn = `Sombreros_Timesheet_${staff}_${period.startKey}_to_${period.endKey}.xlsx`;
XLSX.writeFile(wb, fn);
showTopToast({ title: '✓ Payroll Excel Exported', message: `Saved ${fn} (2 tabs: Summary + Audit Trail).`, variant: 'ordered', durationMs: 3200 });
}

// =========================================================================
// WIRE v170/v178 TIMESHEETS HOOKS INTO DASHBOARD, NAVIGATION & TRANSLATIONS
// =========================================================================
(function initTimesheetsV170Hooks() {
if (typeof i18nDict === 'object' && i18nDict.en && i18nDict.es) {
i18nDict.en.nav_timesheets = 'Timesheets & Hours';
i18nDict.es.nav_timesheets = 'Horas y Turnos';
i18nDict.en.rail_timesheets = 'Hours';
i18nDict.es.rail_timesheets = 'Horas';
}

if (typeof renderHomeDashboard === 'function' && !renderHomeDashboard._v170TsWrapped) {
const _origHome = renderHomeDashboard;
renderHomeDashboard = function() {
const r = _origHome.apply(this, arguments);
if (typeof renderChefHomeTimesheetCard === 'function') renderChefHomeTimesheetCard();
if (typeof renderAdminHomeTimesheetStrip === 'function') renderAdminHomeTimesheetStrip();
return r;
};
renderHomeDashboard._v170TsWrapped = true;
}

if (typeof renderAdminCommandCenter === 'function' && !renderAdminCommandCenter._v170TsWrapped) {
const _origAdm = renderAdminCommandCenter;
renderAdminCommandCenter = function() {
const r = _origAdm.apply(this, arguments);
if (typeof renderAdminHomeTimesheetStrip === 'function') renderAdminHomeTimesheetStrip();
return r;
};
renderAdminCommandCenter._v170TsWrapped = true;
}

if (typeof switchView === 'function' && !switchView._v170TsWrapped) {
const _origSw = switchView;
switchView = function(viewName) {
const r = _origSw.apply(this, arguments);
if (viewName === 'timesheets') {
const h = document.getElementById('studio-main-heading');
if (h) h.innerText = isAdminUser(currentLoggedInUser) ? 'Timesheets & Payroll' : (currentLang === 'es' ? 'Mis Horas y Turnos' : 'My Timesheet');
if (typeof renderTimesheetsView === 'function') renderTimesheetsView();
}
return r;
};
switchView._v170TsWrapped = true;
}
})();

// =========================================================================
// MAIN FULL TIMESHEETS & PAYROLL VIEW (CHEF PERSONAL + ADMIN BACK-END)
// =========================================================================
var _tsStaffSubTab = 'weekly'; // 'weekly' | 'list'
var _tsWeeklyWeekOffset = 0;   // 0 = current Mon-Sun week, -1 = last week, etc.
var _tsWeeklyDraft = null;
var _tsAuphanSyncInFlight = false;
var _tsAuphanLastSyncMs = 0;
var _tsAuphanLastStatusTxt = '';
var _tsDragCtx = null;

const TS_TL_MIN = 360;  // 6:00 AM
const TS_TL_MAX = 1320; // 10:00 PM
const TS_TL_SPAN = TS_TL_MAX - TS_TL_MIN; // 960 mins = 16 hrs

function ensureTimesheetTimelineStyles() {
if (document.getElementById('ts-v171-timeline-styles')) return;
const st = document.createElement('style');
st.id = 'ts-v171-timeline-styles';
st.textContent = `
.ts-wk-row {
  background: var(--card-bg);
  border: 1px solid var(--card-border);
  border-radius: 12px;
  padding: 10px 12px;
  margin-bottom: 9px;
}
.ts-wk-row.is-paid {
  border-left: 4px solid var(--brand-teal);
  background: rgba(32, 227, 178, 0.05);
}
.ts-wk-row.is-off {
  opacity: 0.72;
}
.ts-tl-ruler {
  position: relative;
  height: 16px;
  margin: 0 2px 3px 2px;
  user-select: none;
}
.ts-tl-ruler-tick {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
  font-size: 9px;
  font-weight: 700;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}
.ts-tl-track {
  position: relative;
  height: 44px;
  background: var(--bg-dark);
  border: 1px solid var(--card-border);
  border-radius: 10px;
  overflow: hidden;
  user-select: none;
  touch-action: none;
}
.ts-tl-gridline {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--separator-color);
  opacity: 0.55;
  pointer-events: none;
}
.ts-tl-clip {
  position: absolute;
  top: 4px;
  bottom: 4px;
  border-radius: 8px;
  background: linear-gradient(90deg, rgba(16, 185, 129, 0.30), rgba(32, 227, 178, 0.32));
  border: 1.5px solid var(--brand-teal);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: grab;
  touch-action: none;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
  transition: box-shadow 0.12s ease;
}
.ts-tl-clip.is-auto {
  background: linear-gradient(90deg, rgba(56, 189, 248, 0.22), rgba(32, 227, 178, 0.24));
  border-style: dashed;
  border-color: #38BDF8;
}
.ts-tl-clip.is-auphan {
  background: linear-gradient(90deg, rgba(99, 102, 241, 0.28), rgba(56, 189, 248, 0.30));
  border-color: #38BDF8;
}
.ts-tl-clip.is-paid {
  background: linear-gradient(90deg, rgba(32, 227, 178, 0.22), rgba(16, 185, 129, 0.22));
  border-color: var(--brand-teal);
  cursor: default;
}
.ts-tl-clip.is-dragging {
  cursor: grabbing;
  box-shadow: 0 0 0 2px rgba(32, 227, 178, 0.55), 0 6px 16px rgba(0, 0, 0, 0.45);
  z-index: 4;
}
.ts-tl-handle {
  position: absolute;
  top: -1px;
  bottom: -1px;
  width: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: ew-resize;
  touch-action: none;
  background: rgba(32, 227, 178, 0.28);
  color: #FFFFFF;
  font-size: 11px;
  font-weight: 900;
  line-height: 1;
}
.ts-tl-handle-l {
  left: -1px;
  border-radius: 7px 0 0 7px;
  border-right: 1px solid rgba(255, 255, 255, 0.25);
}
.ts-tl-handle-r {
  right: -1px;
  border-radius: 0 7px 7px 0;
  border-left: 1px solid rgba(255, 255, 255, 0.25);
}
.ts-tl-clip-lbl {
  pointer-events: none;
  font-size: 11px;
  font-weight: 800;
  color: var(--text-main);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 0 22px;
  font-variant-numeric: tabular-nums;
}
.ts-step-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 7px;
}
.ts-step-grp {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: var(--bg-dark);
  border: 1px solid var(--card-border);
  border-radius: 8px;
  padding: 3px 5px;
}
.ts-step-btn {
  background: var(--bg-layer-2);
  border: 1px solid var(--card-border);
  color: var(--text-main);
  border-radius: 6px;
  padding: 4px 7px;
  font-size: 11px;
  font-weight: 800;
  cursor: pointer;
  min-width: 34px;
}
.ts-step-btn:hover {
  border-color: var(--brand-teal);
  color: var(--brand-teal);
}
.ts-step-time {
  font-size: 12px;
  font-weight: 900;
  color: var(--text-main);
  min-width: 68px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
`;
document.head.appendChild(st);
}

function tsMinsToHHMM(mins) {
const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(Number(mins) || 0)));
const h = Math.floor(clamped / 60);
const m = clamped % 60;
return tsPad2(h) + ':' + tsPad2(m);
}

function tsSnap15(mins) {
return Math.round(Number(mins || 0) / 15) * 15;
}

function tsGetAllStaffListForTimesheets() {
const set = new Set();
(employees || ['Oscar']).forEach(e => {
if (e && e !== 'Open Shift') set.add(String(e).trim());
});
(timesheetEntries || []).forEach(t => {
if (t && !t.deleted && t.staff) set.add(String(t.staff).trim());
});
return Array.from(set).sort((a, b) => {
if (a === 'Oscar') return -1;
if (b === 'Oscar') return 1;
return a.localeCompare(b);
});
}

// =========================================================================
// 1. AUPHAN POS CLOCK-IN / CLOCK-OUT LIVE SYNC (ALL STAFF)
// =========================================================================
function pullTimesheetsFromAuphanAPI(daysBack = 35, showToast = true) {
if (_tsAuphanSyncInFlight) return;
_tsAuphanSyncInFlight = true;
_tsAuphanLastStatusTxt = '↻ Syncing Auphan clock-ins…';
const statusEl = document.getElementById('ts-auphan-sync-pill');
if (statusEl) statusEl.innerText = _tsAuphanLastStatusTxt;

const handleRes = (res) => {
_tsAuphanSyncInFlight = false;
_tsAuphanLastSyncMs = Date.now();
if (!res || !res.ok) {
_tsAuphanLastStatusTxt = 'Auphan sync notice';
if (statusEl) statusEl.innerText = _tsAuphanLastStatusTxt;
if (showToast) {
showTopToast({
title: 'Auphan Clock-In Sync Notice',
message: (res && res.error) ? res.error : 'Deploy Code-v155.js in Apps Script to enable live Auphan clock-in sync.',
variant: 'amber',
durationMs: 4200
});
}
return;
}

const items = Array.isArray(res.items) ? res.items : [];
const now = Date.now();
const timeLbl = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
let addedCount = 0;
let updatedCount = 0;

items.forEach(item => {
if (!item || !item.staff || !item.dateKey) return;
const syncKey = String(item.auphanSyncKey || '').trim();
const match = (timesheetEntries || []).find(t =>
t && !t.deleted && (
(syncKey && t.auphanSyncKey === syncKey) ||
(String(t.staff || '').toLowerCase() === String(item.staff || '').toLowerCase() &&
 t.dateKey === item.dateKey &&
 (t.clockIn === item.clockIn || t.source === 'auphan'))
)
);

if (match) {
// Never overwrite paid/locked shifts or manually adjusted shifts
if (match.status === 'paid' || match.isEdited) return;
let changed = false;
if (item.clockIn && !match.clockIn) { match.clockIn = item.clockIn; changed = true; }
if (item.clockOut && match.clockOut !== item.clockOut) {
match.clockOut = item.clockOut;
if (match.status === 'clocked_in') match.status = 'pending';
changed = true;
}
if (Number(item.breakMinutes || 0) > 0 && Number(match.breakMinutes || 0) === 0) {
match.breakMinutes = Number(item.breakMinutes);
changed = true;
}
if (changed) {
match.netHours = match.clockOut ? tsComputeShiftNetHours(match) : 0;
match.updatedAt = now;
updatedCount++;
}
return;
}

const isStillIn = !item.clockOut;
const rec = {
id: 'ts_aup_' + now + '_' + Math.random().toString(36).slice(2, 6),
auphanSyncKey: syncKey,
source: 'auphan',
staff: item.staff,
auphanEmployeeRaw: item.auphanEmployeeRaw || item.staff,
role: item.role || '',
dateKey: item.dateKey,
clockIn: item.clockIn || '09:00',
clockOut: item.clockOut || '',
originalClockIn: item.clockIn || '',
originalClockOut: item.clockOut || '',
clockedInMs: 0,
clockedOutMs: 0,
breakMinutes: Number(item.breakMinutes || 0),
breakStartedMs: 0,
netHours: 0,
status: isStillIn ? 'clocked_in' : 'pending',
isManual: false,
isEdited: false,
isStatHoliday: false,
notes: item.estimatedFromTotal ? 'Synced from Auphan Worked Hours' : '',
auditLog: [{
at: getLocalDateKey() + ' ' + tsFormat12h(tsNowHHMM()),
by: 'Auphan POS',
detail: `Synced from Auphan ${item.sourceReport || 'attendance'} (${tsFormat12h(item.clockIn)} – ${item.clockOut ? tsFormat12h(item.clockOut) : 'In Progress'})`
}],
createdAt: now,
updatedAt: now,
deleted: false
};
rec.netHours = rec.clockOut ? tsComputeShiftNetHours(rec) : 0;
timesheetEntries.unshift(rec);
addedCount++;
});

if (addedCount > 0 || updatedCount > 0) {
timesheetEntries.sort((a, b) => String(b.dateKey || '').localeCompare(String(a.dateKey || '')) || (Number(b.createdAt || 0) - Number(a.createdAt || 0)));
_tsWeeklyDraft = null; // refresh weekly draft with newly pulled punches
saveSombrerosState(true);
}

_tsAuphanLastStatusTxt = `☁ Auphan ${timeLbl} (${items.length} punches)`;
if (statusEl) statusEl.innerText = _tsAuphanLastStatusTxt;
renderChefHomeTimesheetCard();
renderAdminHomeTimesheetStrip();
if (document.getElementById('view-timesheets')?.classList.contains('active')) renderTimesheetsView();

if (showToast) {
showTopToast({
title: addedCount > 0 || updatedCount > 0 ? `☁ Auphan Synced (+${addedCount} new, ${updatedCount} updated)` : '☁ Auphan Clock-Ins Up to Date',
message: items.length > 0
? `Scanned ${items.length} punch(es) across all staff (last ${daysBack} days).`
: (res.notice || `No Auphan clock-in punches found in the last ${daysBack} days.`),
variant: items.length > 0 ? 'ordered' : 'amber',
durationMs: 3600
});
}
};

if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run
.withSuccessHandler(handleRes)
.withFailureHandler(err => handleRes({ ok: false, error: String(err) }))
.getAuphanTimesheets(daysBack);
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(`${cloudWebAppUrl}${sep}action=getAuphanTimesheets&days=${encodeURIComponent(daysBack)}&t=${Date.now()}`)
.then(r => r.json())
.then(handleRes)
.catch(err => handleRes({ ok: false, error: 'Network error: ' + String(err) }));
} else {
handleRes({ ok: false, error: 'Open via your deployed Google Apps Script Web App URL to sync Auphan POS clock-ins.' });
}
}

// =========================================================================
// 2. PAID DATES CLARITY & TWO-WAY CASH-OUT CHEF PAYOUT SYNC
// =========================================================================
function tsGetStaffPaidSummary(staffName) {
const who = String(staffName || 'Oscar').trim().toLowerCase();
const active = (timesheetEntries || []).filter(t => t && !t.deleted && String(t.staff || '').trim().toLowerCase() === who);
const runs = (timesheetPayRuns || []).filter(r => r && String(r.staff || '').trim().toLowerCase() === who)
.slice()
.sort((a, b) => String(b.endKey || '').localeCompare(String(a.endKey || '')) || (Number(b.paidAt || 0) - Number(a.paidAt || 0)));

let paidThroughDate = '';
if (runs.length > 0 && runs[0].endKey) paidThroughDate = runs[0].endKey;
active.forEach(t => {
if (t.status === 'paid' && t.dateKey && t.dateKey > paidThroughDate) {
paidThroughDate = t.dateKey;
}
});

const unpaidShifts = active.filter(t => t.status !== 'paid' && t.clockOut);
const unpaidHours = Math.round(unpaidShifts.reduce((s, t) => s + tsComputeShiftNetHours(t), 0) * 100) / 100;
const unpaidDates = unpaidShifts.map(t => t.dateKey).sort();

return {
paidThroughDate,
unpaidShifts,
unpaidHours,
oldestUnpaidDate: unpaidDates[0] || '',
newestUnpaidDate: unpaidDates[unpaidDates.length - 1] || '',
runs
};
}

function tsGetDefaultUnpaidChefRange() {
const sum = tsGetStaffPaidSummary('Oscar');
if (sum.oldestUnpaidDate && sum.newestUnpaidDate) {
return { startKey: sum.oldestUnpaidDate, endKey: sum.newestUnpaidDate };
}
const period = tsGetActivePeriodBounds();
return { startKey: period.startKey, endKey: period.endKey };
}

function tsAutoFillCashOutChefPayout() {
const fromInp = document.getElementById('co-dep-chef-from');
const toInp = document.getElementById('co-dep-chef-to');
const def = tsGetDefaultUnpaidChefRange();
const startKey = (fromInp && fromInp.value) ? fromInp.value : def.startKey;
const endKey = (toInp && toInp.value) ? toInp.value : def.endKey;
if (fromInp && !fromInp.value) fromInp.value = startKey;
if (toInp && !toInp.value) toInp.value = endKey;
cashOutBatchChefFrom = startKey;
cashOutBatchChefTo = endKey;

const unpaidInRange = (timesheetEntries || []).filter(t =>
t && !t.deleted && String(t.staff || '').trim().toLowerCase() === 'oscar' &&
t.status !== 'paid' && t.clockOut &&
t.dateKey >= startKey && t.dateKey <= endKey
);
if (unpaidInRange.length === 0) {
showInfo(`No unpaid completed shifts found for Oscar between ${startKey} and ${endKey}.`);
return;
}
const calc = tsCalculatePayrollForEntries(unpaidInRange, 'Oscar', 0, 0);
cashOutBatchChefPayout = calc.totalPay.toFixed(2);
cashOutBatchChefNote = `Oscar (${startKey} to ${endKey} · ${calc.totalHours.toFixed(2)}h)`;
const amtEl = document.getElementById('co-dep-chef-amt');
const noteEl = document.getElementById('co-dep-chef-note');
if (amtEl) amtEl.value = cashOutBatchChefPayout;
if (noteEl) noteEl.value = cashOutBatchChefNote;
if (typeof recalcBankDepositBatchTotals === 'function') recalcBankDepositBatchTotals();
showTopToast({
title: `⚡ Filled Oscar’s Pay: ${fmtCad(calc.totalPay)}`,
message: `${unpaidInRange.length} unpaid shift(s) · ${calc.totalHours.toFixed(2)} hrs (${startKey} – ${endKey})`,
variant: 'ordered',
durationMs: 3600
});
}

function tsSyncChefPaidFromCashOutBatch(batchRecord, fromKeyRaw, toKeyRaw) {
if (!batchRecord || !(Number(batchRecord.chefPayout) > 0)) return;
const staff = 'Oscar';
const sum = tsGetStaffPaidSummary(staff);
const fallbackRange = tsGetDefaultUnpaidChefRange();
let startKey = String(fromKeyRaw || sum.oldestUnpaidDate || fallbackRange.startKey || getLocalDateKey()).trim();
let endKey = String(toKeyRaw || sum.newestUnpaidDate || fallbackRange.endKey || getLocalDateKey()).trim();
if (startKey > endKey) { const tmp = startKey; startKey = endKey; endKey = tmp; }

const matchingShifts = (timesheetEntries || []).filter(t =>
t && !t.deleted && String(t.staff || '').trim().toLowerCase() === 'oscar' &&
t.status !== 'paid' && t.clockOut &&
t.dateKey >= startKey && t.dateKey <= endKey
);

const now = Date.now();
const runId = 'pr_co_' + now;
const stamp = getLocalDateKey() + ' ' + tsFormat12h(tsNowHHMM());
const calc = tsCalculatePayrollForEntries(matchingShifts, staff, 0, 0);
const shiftIds = [];

matchingShifts.forEach(e => {
e.status = 'paid';
e.payRunId = runId;
e.cashOutBatchId = batchRecord.id;
e.paidAt = now;
e.paidDate = batchRecord.depositDate || getLocalDateKey();
e.updatedAt = now;
e.auditLog = e.auditLog || [];
e.auditLog.push({
at: stamp,
by: currentLoggedInUser || 'Admin',
detail: `Marked PAID via Cash-Outs Bank Run (${fmtCad(batchRecord.chefPayout)} · ${startKey}–${endKey})`
});
shiftIds.push(e.id);
tsSyncEntryToCloudSheet(e);
});

const payRun = {
id: runId,
staff: staff,
startKey: startKey,
endKey: endKey,
periodLabel: `${tsFormatDatePretty(startKey)} – ${tsFormatDatePretty(endKey)}`,
rate: calc.rate,
shiftIds: shiftIds,
shiftCount: matchingShifts.length,
totalHours: calc.totalHours,
regularHours: calc.regularHours,
ot15Hours: calc.totalOt15Hours,
doubleHours: calc.doubleTimeHours,
statHours: calc.statHours15,
baseGross: calc.baseGross,
vacationPay: calc.vacationPay,
vacationPct: calc.vacPct,
bonus: 0,
bonusNote: '',
deduction: 0,
deductionNote: '',
totalPay: Number(batchRecord.chefPayout),
paymentMethod: 'Cash from Safe (Cash-Out)',
cashOutBatchId: batchRecord.id,
note: batchRecord.chefNote || `Linked to Cash-Out Bank Run ${batchRecord.depositDate}`,
paidBy: currentLoggedInUser || 'Admin',
paidDate: batchRecord.depositDate || getLocalDateKey(),
paidAt: now,
createdAt: now,
updatedAt: now
};
timesheetPayRuns.unshift(payRun);
_tsWeeklyDraft = null;

if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('timesheet', 'paid_via_cashout_batch', `Oscar paid ${fmtCad(payRun.totalPay)} via Cash-Out Bank Run for ${startKey} to ${endKey} (${shiftIds.length} shifts locked)`, payRun);
}
renderChefHomeTimesheetCard();
renderAdminHomeTimesheetStrip();
}

function tsRenderPaidDatesBannerHtml(staffName, isEs) {
const sum = tsGetStaffPaidSummary(staffName);
const paidThruText = sum.paidThroughDate
? tsFormatDatePretty(sum.paidThroughDate) + ` (${sum.paidThroughDate})`
: (isEs ? 'Sin pagos registrados aún' : 'No payments recorded yet');
const unpaidRangeTxt = (sum.oldestUnpaidDate && sum.newestUnpaidDate)
? ` (${tsFormatDatePretty(sum.oldestUnpaidDate)} – ${tsFormatDatePretty(sum.newestUnpaidDate)})`
: '';
const drawerId = 'ts-paid-dates-drawer';

const runsHtml = sum.runs.length === 0
? `<div style="font-size:11.5px; color:var(--text-muted); padding:6px 0;">${isEs ? 'Cuando administración pague en Cash-Outs o Nómina, las fechas pagadas aparecerán aquí automáticamente.' : 'Whenever Admin records a payment in Cash-Outs or Payroll, the exact covered dates appear here automatically.'}</div>`
: sum.runs.slice(0, 12).map(r => `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:7px 9px; background:var(--bg-dark); border:1px solid var(--card-border); border-left:3px solid var(--brand-teal); border-radius:8px; margin-bottom:5px; font-size:11.5px;">
<div>
<strong style="color:var(--brand-teal);">✓ ${escapeCashOutHtml(tsFormatDatePretty(r.startKey))} – ${escapeCashOutHtml(tsFormatDatePretty(r.endKey))}</strong>
<span style="color:var(--text-muted); margin-left:4px;">(${escapeCashOutHtml(r.startKey)} → ${escapeCashOutHtml(r.endKey)})</span>
<div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">${isEs ? 'Pagado el' : 'Paid on'} <strong>${escapeCashOutHtml(r.paidDate)}</strong> · ${escapeCashOutHtml(r.paymentMethod || 'Cash')}${r.totalHours > 0 ? ` · ${Number(r.totalHours).toFixed(2)} hrs` : ''}</div>
</div>
<span style="font-size:10.5px; font-weight:900; color:var(--green-zone); background:rgba(16,185,129,0.14); border:1px solid var(--green-zone); padding:2px 8px; border-radius:999px;">💰 ${isEs ? 'PAGADO' : 'PAID'}</span>
</div>`).join('');

return `<div class="history-card" style="padding:11px 14px; margin-bottom:12px; border-left:4px solid var(--brand-teal);">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
<div>
<div style="font-size:10.5px; font-weight:900; color:var(--brand-teal); text-transform:uppercase; letter-spacing:0.05em;">💰 ${isEs ? 'Fechas Pagadas (Historial de Pagos)' : 'Paid Dates Tracker'}</div>
<div style="font-size:13.5px; font-weight:800; color:var(--text-main); margin-top:2px;">
${isEs ? 'Pagado hasta:' : 'Paid Through:'} <span style="color:var(--brand-teal);">${escapeCashOutHtml(paidThruText)}</span>
</div>
<div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
${isEs ? 'Horas pendientes de pago:' : 'Unpaid hours since:'} <strong style="color:${sum.unpaidHours > 0 ? 'var(--amber-zone)' : 'var(--green-zone)'};">${sum.unpaidHours.toFixed(2)} hrs</strong> (${sum.unpaidShifts.length} ${isEs ? 'turnos' : 'shifts'}${escapeCashOutHtml(unpaidRangeTxt)})
</div>
</div>
<button type="button" onclick="const d=document.getElementById('${drawerId}'); if(d) d.style.display=d.style.display==='none'?'block':'none';" class="co-subtle-toggle-btn active-chip" style="padding:6px 10px; font-size:11px;">
${isEs ? `Ver Fechas Pagadas (${sum.runs.length}) ▾` : `View Paid Periods (${sum.runs.length}) ▾`}
</button>
</div>
<div id="${drawerId}" style="display:none; margin-top:9px; padding-top:9px; border-top:1px solid var(--separator-color);">
${runsHtml}
</div>
</div>`;
}

// =========================================================================
// 3. VIDEO-EDITOR WEEKLY TIMESHEET ADJUSTER (DRAG-AND-SLIDE + ±15 MIN)
// =========================================================================
function tsParseScheduleTimeTextToMins(txt) {
const s = String(txt || '').trim();
const m = s.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
if (!m) return null;
let h = parseInt(m[1], 10);
const min = parseInt(m[2] || '0', 10);
const ap = (m[3] || '').toLowerCase();
if (ap === 'pm' && h < 12) h += 12;
if (ap === 'am' && h === 12) h = 0;
return h * 60 + min;
}

function tsLookupPriorWeekPatternForWeekday(staffName, targetDateKey, dowIdx) {
const who = String(staffName || '').trim().toLowerCase();
const active = (timesheetEntries || []).filter(t =>
t && !t.deleted && String(t.staff || '').trim().toLowerCase() === who && t.clockIn && t.clockOut
);

// 1. Check previous weeks (1 wk ago, 2 wks ago, 3 wks ago, 4 wks ago) for the EXACT same weekday
for (let wkBack = 1; wkBack <= 4; wkBack++) {
const priorDateKey = tsAddDaysToDateKey(targetDateKey, -7 * wkBack);
const priorMon = tsGetMondayOfWeek(priorDateKey);
const priorSun = tsAddDaysToDateKey(priorMon, 6);
const anyShiftInThatWeek = active.some(t => t.dateKey >= priorMon && t.dateKey <= priorSun);
if (!anyShiftInThatWeek) continue;

const exactMatch = active.find(t => t.dateKey === priorDateKey);
if (exactMatch) {
const sM = tsParseHHMMToMins(exactMatch.clockIn);
const eM = tsParseHHMMToMins(exactMatch.clockOut);
if (sM !== null && eM !== null && eM > sM) {
return {
worked: true,
startMins: tsSnap15(Math.max(TS_TL_MIN, Math.min(TS_TL_MAX - 30, sM))),
endMins: tsSnap15(Math.max(TS_TL_MIN + 30, Math.min(TS_TL_MAX, eM))),
breakMinutes: Number(exactMatch.breakMinutes || 0),
sourceLabel: wkBack === 1 ? 'Auto: Last Week' : `Auto: ${wkBack} Wks Ago`
};
}
} else {
// He logged shifts that week, and had this specific weekday OFF -> mirror that Day Off!
return { worked: false, startMins: 540, endMins: 990, breakMinutes: 0, sourceLabel: wkBack === 1 ? 'Off Last Week' : `Off ${wkBack} Wks Ago` };
}
}

// 2. Fallback: Check store weekly schedule (currentSchedule) for cashiers/staff
if (Array.isArray(currentSchedule) && currentSchedule.length >= 7) {
const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const dayObj = currentSchedule.find(d => d && String(d.day || '').toLowerCase().startsWith(dayNames[dowIdx].toLowerCase().slice(0, 3))) || currentSchedule[dowIdx];
if (dayObj) {
if (String(dayObj.am_cashier || '').trim().toLowerCase() === who) {
return { worked: true, startMins: 690, endMins: 990, breakMinutes: 0, sourceLabel: 'Auto: Staff Schedule (AM)' };
}
if (String(dayObj.pm_cashier || '').trim().toLowerCase() === who) {
return { worked: true, startMins: 990, endMins: 1230, breakMinutes: 0, sourceLabel: 'Auto: Staff Schedule (PM)' };
}
if (Array.isArray(dayObj.extra_shifts)) {
const ex = dayObj.extra_shifts.find(x => x && String(x.name || '').trim().toLowerCase() === who);
if (ex && ex.time) {
const parts = String(ex.time).split(/[-–]/);
const sm = tsParseScheduleTimeTextToMins(parts[0]);
const em = tsParseScheduleTimeTextToMins(parts[1]);
if (sm !== null && em !== null && em > sm) {
return { worked: true, startMins: tsSnap15(sm), endMins: tsSnap15(em), breakMinutes: 0, sourceLabel: 'Auto: Staff Schedule' };
}
}
}
}
}

// 3. Clean Kitchen default template (Mon–Fri 9:00 AM – 4:30 PM) if brand-new with zero prior weeks
if (who === 'oscar' || getUserRoleType(staffName) === 'kitchen') {
if (dowIdx < 5) {
return { worked: true, startMins: 540, endMins: 990, breakMinutes: 0, sourceLabel: 'Suggested Template' };
}
}
return { worked: false, startMins: 540, endMins: 990, breakMinutes: 0, sourceLabel: '' };
}

function tsBuildWeeklyAdjusterDraft(staffName, weekOffset, forceCopyPrior) {
const todayKey = getLocalDateKey();
const curMon = tsGetMondayOfWeek(todayKey);
const mondayKey = tsAddDaysToDateKey(curMon, Number(weekOffset || 0) * 7);
const who = String(staffName || 'Oscar').trim();
const dowEn = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const dowEs = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const dows = currentLang === 'es' ? dowEs : dowEn;

const days = [];
for (let i = 0; i < 7; i++) {
const dateKey = tsAddDaysToDateKey(mondayKey, i);
const existing = (timesheetEntries || []).find(t =>
t && !t.deleted && String(t.staff || '').trim().toLowerCase() === who.toLowerCase() && t.dateKey === dateKey
);
// Check if this date falls inside a paid pay run even if no individual shift existed
const coveringPayRun = (timesheetPayRuns || []).find(r =>
r && String(r.staff || '').trim().toLowerCase() === who.toLowerCase() &&
r.startKey && r.endKey && dateKey >= r.startKey && dateKey <= r.endKey
);
const isPaid = Boolean((existing && existing.status === 'paid') || coveringPayRun);

if (existing && (!forceCopyPrior || isPaid)) {
const sM = tsParseHHMMToMins(existing.clockIn);
const eM = existing.clockOut ? tsParseHHMMToMins(existing.clockOut) : (sM !== null ? Math.min(TS_TL_MAX, sM + 450) : 990);
const startMins = sM !== null ? Math.max(TS_TL_MIN, Math.min(TS_TL_MAX - 30, tsSnap15(sM))) : 540;
const endMins = (eM !== null && eM > startMins) ? Math.max(startMins + 30, Math.min(TS_TL_MAX, tsSnap15(eM))) : Math.min(TS_TL_MAX, startMins + 450);
days.push({
dateKey,
dowIdx: i,
dowLabel: dows[i],
worked: true,
startMins,
endMins,
breakMinutes: Number(existing.breakMinutes || 0),
origin: isPaid ? 'paid' : (existing.source === 'auphan' ? 'auphan' : 'saved'),
sourceLabel: isPaid
? `Paid (${existing.paidDate || (coveringPayRun && coveringPayRun.paidDate) || 'Locked'})`
: (existing.source === 'auphan' ? '☁ Auphan POS' : (existing.status === 'approved' ? '✓ Approved' : 'Saved')),
existingId: existing.id,
isPaid,
paidDate: existing.paidDate || (coveringPayRun && coveringPayRun.paidDate) || '',
notes: existing.notes || '',
dirty: false
});
} else {
const auto = tsLookupPriorWeekPatternForWeekday(who, dateKey, i);
days.push({
dateKey,
dowIdx: i,
dowLabel: dows[i],
worked: isPaid ? false : auto.worked,
startMins: auto.startMins,
endMins: auto.endMins,
breakMinutes: auto.breakMinutes || 0,
origin: isPaid ? 'paid' : 'auto',
sourceLabel: isPaid ? `Paid (${(coveringPayRun && coveringPayRun.paidDate) || 'Locked'})` : auto.sourceLabel,
existingId: existing ? existing.id : null,
isPaid,
paidDate: (coveringPayRun && coveringPayRun.paidDate) || '',
notes: '',
dirty: false
});
}
}

return { staff: who, mondayKey, weekOffset: Number(weekOffset || 0), days };
}

function tsEnsureWeeklyDraftFor(staffName) {
const todayKey = getLocalDateKey();
const targetMon = tsAddDaysToDateKey(tsGetMondayOfWeek(todayKey), _tsWeeklyWeekOffset * 7);
if (!_tsWeeklyDraft || _tsWeeklyDraft.staff !== staffName || _tsWeeklyDraft.mondayKey !== targetMon) {
_tsWeeklyDraft = tsBuildWeeklyAdjusterDraft(staffName, _tsWeeklyWeekOffset, false);
}
return _tsWeeklyDraft;
}

function tsShiftWeeklyOffset(deltaOrAbs, isAbsolute) {
_tsWeeklyWeekOffset = isAbsolute ? Number(deltaOrAbs || 0) : (_tsWeeklyWeekOffset + Number(deltaOrAbs || 0));
_tsWeeklyDraft = null;
renderTimesheetsView();
}

function tsReloadWeeklyFromPriorWeek() {
if (!_tsWeeklyDraft) return;
_tsWeeklyDraft = tsBuildWeeklyAdjusterDraft(_tsWeeklyDraft.staff, _tsWeeklyWeekOffset, true);
renderTimesheetsView();
showTopToast({
title: currentLang === 'es' ? '↻ Copiado de Semana Anterior' : '↻ Auto-Filled From Prior Week',
message: currentLang === 'es' ? 'Ajusta cualquier día y toca Confirmar Semana.' : 'Adjust any day with the sliders or ±15m buttons, then tap Confirm Week.',
variant: 'ordered',
durationMs: 2800
});
}

function tsComputeDraftDayHours(dayObj) {
if (!dayObj || !dayObj.worked) return 0;
const netMins = Math.max(0, (Number(dayObj.endMins) - Number(dayObj.startMins)) - Number(dayObj.breakMinutes || 0));
return Math.round((netMins / 60) * 100) / 100;
}

function tsUpdateWeeklyDraftDomLive(dateKey) {
if (!_tsWeeklyDraft) return;
const d = _tsWeeklyDraft.days.find(x => x.dateKey === dateKey);
if (!d) return;
const clip = document.getElementById('ts-clip-' + dateKey);
const lbl = document.getElementById('ts-clip-lbl-' + dateKey);
const sTxt = document.getElementById('ts-stxt-' + dateKey);
const eTxt = document.getElementById('ts-etxt-' + dateKey);
const hTxt = document.getElementById('ts-htxt-' + dateKey);
const pctLeft = ((d.startMins - TS_TL_MIN) / TS_TL_SPAN) * 100;
const pctWidth = ((d.endMins - d.startMins) / TS_TL_SPAN) * 100;
const sFmt = tsFormat12h(tsMinsToHHMM(d.startMins));
const eFmt = tsFormat12h(tsMinsToHHMM(d.endMins));
const hrs = tsComputeDraftDayHours(d);

if (clip) {
clip.style.left = pctLeft.toFixed(3) + '%';
clip.style.width = pctWidth.toFixed(3) + '%';
}
if (lbl) lbl.innerText = `${sFmt} – ${eFmt} · ${hrs.toFixed(2)}h`;
if (sTxt) sTxt.innerText = sFmt;
if (eTxt) eTxt.innerText = eFmt;
if (hTxt) hTxt.innerText = hrs.toFixed(2) + ' h';

const wkTot = Math.round(_tsWeeklyDraft.days.reduce((s, x) => s + tsComputeDraftDayHours(x), 0) * 100) / 100;
const wkDays = _tsWeeklyDraft.days.filter(x => x.worked).length;
const totEl = document.getElementById('ts-wk-total-readout');
if (totEl) totEl.innerText = `${wkTot.toFixed(2)} hrs (${wkDays}d)`;
const subBtn = document.getElementById('ts-wk-submit-btn-lbl');
if (subBtn) subBtn.innerText = currentLang === 'es' ? `✓ Confirmar y Enviar Semana (${wkTot.toFixed(2)} hrs)` : `✓ Confirm & Submit Week (${wkTot.toFixed(2)} hrs)`;
}

function tsStepWeeklyDayTime(dateKey, edge, deltaMins) {
if (!_tsWeeklyDraft) return;
const d = _tsWeeklyDraft.days.find(x => x.dateKey === dateKey);
if (!d || (d.isPaid && !isAdminUser(currentLoggedInUser))) return;
if (!d.worked) {
d.worked = true;
renderTimesheetsView();
return;
}
if (edge === 'start') {
d.startMins = Math.max(TS_TL_MIN, Math.min(d.endMins - 30, tsSnap15(d.startMins + deltaMins)));
} else {
d.endMins = Math.min(TS_TL_MAX, Math.max(d.startMins + 30, tsSnap15(d.endMins + deltaMins)));
}
d.dirty = true;
tsUpdateWeeklyDraftDomLive(dateKey);
}

function tsToggleWeeklyDayWorked(dateKey) {
if (!_tsWeeklyDraft) return;
const d = _tsWeeklyDraft.days.find(x => x.dateKey === dateKey);
if (!d || (d.isPaid && !isAdminUser(currentLoggedInUser))) return;
d.worked = !d.worked;
d.dirty = true;
renderTimesheetsView();
}

function tsCycleWeeklyDayBreak(dateKey) {
if (!_tsWeeklyDraft) return;
const d = _tsWeeklyDraft.days.find(x => x.dateKey === dateKey);
if (!d || (d.isPaid && !isAdminUser(currentLoggedInUser))) return;
const cycle = [0, 15, 30, 45, 60];
const idx = cycle.indexOf(Number(d.breakMinutes || 0));
d.breakMinutes = cycle[(idx + 1) % cycle.length];
d.dirty = true;
renderTimesheetsView();
}

function tsTimelineStartDrag(ev, dateKey, mode) {
if (!_tsWeeklyDraft) return;
const d = _tsWeeklyDraft.days.find(x => x.dateKey === dateKey);
if (!d || !d.worked || (d.isPaid && !isAdminUser(currentLoggedInUser))) return;
const track = document.getElementById('ts-track-' + dateKey);
const clip = document.getElementById('ts-clip-' + dateKey);
if (!track || !clip) return;
ev.preventDefault();
ev.stopPropagation();

const rect = track.getBoundingClientRect();
_tsDragCtx = {
dateKey,
mode,
startX: ev.clientX,
trackWidth: Math.max(100, rect.width),
origStart: d.startMins,
origEnd: d.endMins,
duration: d.endMins - d.startMins,
pointerId: ev.pointerId,
captureEl: ev.currentTarget
};
clip.classList.add('is-dragging');
try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch (e) {}

const onMove = (mEv) => {
if (!_tsDragCtx) return;
const dx = mEv.clientX - _tsDragCtx.startX;
const deltaMins = tsSnap15((dx / _tsDragCtx.trackWidth) * TS_TL_SPAN);
if (_tsDragCtx.mode === 'left') {
d.startMins = Math.max(TS_TL_MIN, Math.min(_tsDragCtx.origEnd - 30, _tsDragCtx.origStart + deltaMins));
} else if (_tsDragCtx.mode === 'right') {
d.endMins = Math.min(TS_TL_MAX, Math.max(_tsDragCtx.origStart + 30, _tsDragCtx.origEnd + deltaMins));
} else {
let ns = _tsDragCtx.origStart + deltaMins;
let ne = ns + _tsDragCtx.duration;
if (ns < TS_TL_MIN) { ns = TS_TL_MIN; ne = ns + _tsDragCtx.duration; }
if (ne > TS_TL_MAX) { ne = TS_TL_MAX; ns = ne - _tsDragCtx.duration; }
d.startMins = ns;
d.endMins = ne;
}
d.dirty = true;
tsUpdateWeeklyDraftDomLive(_tsDragCtx.dateKey);
};

const onUp = () => {
if (_tsDragCtx) {
const c = document.getElementById('ts-clip-' + _tsDragCtx.dateKey);
if (c) c.classList.remove('is-dragging');
try { _tsDragCtx.captureEl.releasePointerCapture(_tsDragCtx.pointerId); } catch (e) {}
_tsDragCtx = null;
}
window.removeEventListener('pointermove', onMove);
window.removeEventListener('pointerup', onUp);
window.removeEventListener('pointercancel', onUp);
};

window.addEventListener('pointermove', onMove);
window.addEventListener('pointerup', onUp);
window.addEventListener('pointercancel', onUp);
}

function tsSubmitWeeklyAdjuster(goToNextWeek) {
if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) {
if (typeof notifyTrainingModeBlocked === 'function') notifyTrainingModeBlocked();
return;
}
if (!_tsWeeklyDraft) return;
const isAdm = isAdminUser(currentLoggedInUser);
const isEs = currentLang === 'es';
const staff = _tsWeeklyDraft.staff;
const now = Date.now();
const stampLbl = getLocalDateKey() + ' ' + tsFormat12h(tsNowHHMM());
const actor = currentLoggedInUser || staff;

let savedDaysCount = 0;
let weekTotalHours = 0;

_tsWeeklyDraft.days.forEach(d => {
if (d.isPaid && !isAdm) return; // never alter already-paid days from staff view
const existing = d.existingId
? (timesheetEntries || []).find(t => t && t.id === d.existingId && !t.deleted)
: (timesheetEntries || []).find(t => t && !t.deleted && String(t.staff || '').trim().toLowerCase() === staff.toLowerCase() && t.dateKey === d.dateKey);

if (!d.worked) {
if (existing && (d.dirty || existing.status !== 'paid')) {
if (d.dirty) {
existing.deleted = true;
existing.updatedAt = now;
existing.auditLog = existing.auditLog || [];
existing.auditLog.push({ at: stampLbl, by: actor, detail: 'Marked Day Off in Weekly Adjuster' });
tsSyncEntryToCloudSheet(existing);
savedDaysCount++;
}
}
return;
}

const inHHMM = tsMinsToHHMM(d.startMins);
const outHHMM = tsMinsToHHMM(d.endMins);
const brk = Math.max(0, Number(d.breakMinutes || 0));
const hrs = tsComputeShiftNetHours({ clockIn: inHHMM, clockOut: outHHMM, breakMinutes: brk });
weekTotalHours += hrs;

if (existing) {
const changed = (existing.clockIn !== inHHMM || existing.clockOut !== outHHMM || Number(existing.breakMinutes || 0) !== brk);
if (changed) {
const oldDesc = `${tsFormat12h(existing.clockIn)}–${tsFormat12h(existing.clockOut || '—')} (${existing.breakMinutes || 0}m)`;
existing.clockIn = inHHMM;
existing.clockOut = outHHMM;
existing.breakMinutes = brk;
existing.netHours = hrs;
existing.isEdited = true;
if (existing.status === 'clocked_in') existing.status = 'pending';
if (!isAdm && existing.status === 'approved') existing.status = 'pending';
existing.updatedAt = now;
existing.auditLog = existing.auditLog || [];
existing.auditLog.push({ at: stampLbl, by: actor, detail: `Weekly Adjuster: ${oldDesc} -> ${tsFormat12h(inHHMM)}–${tsFormat12h(outHHMM)} (${brk}m)` });
tsSyncEntryToCloudSheet(existing);
savedDaysCount++;
}
} else {
const rec = {
id: 'ts_wk_' + now + '_' + d.dowIdx + '_' + Math.random().toString(36).slice(2, 5),
staff: staff,
dateKey: d.dateKey,
clockIn: inHHMM,
clockOut: outHHMM,
originalClockIn: '',
originalClockOut: '',
clockedInMs: 0,
clockedOutMs: 0,
breakMinutes: brk,
breakStartedMs: 0,
netHours: hrs,
status: isAdm ? 'approved' : 'pending',
isManual: true,
isEdited: false,
isStatHoliday: false,
notes: 'Confirmed via Weekly Adjuster',
auditLog: [{ at: stampLbl, by: actor, detail: `Confirmed weekly shift ${tsFormat12h(inHHMM)}–${tsFormat12h(outHHMM)} (${hrs.toFixed(2)}h, ${brk}m brk)` }],
createdAt: now,
updatedAt: now,
deleted: false
};
timesheetEntries.unshift(rec);
tsSyncEntryToCloudSheet(rec);
savedDaysCount++;
}
});

timesheetEntries.sort((a, b) => String(b.dateKey || '').localeCompare(String(a.dateKey || '')) || (Number(b.createdAt || 0) - Number(a.createdAt || 0)));
const monKey = _tsWeeklyDraft.mondayKey;
const sunKey = tsAddDaysToDateKey(monKey, 6);
weekTotalHours = Math.round(weekTotalHours * 100) / 100;

if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('timesheet', 'weekly_timesheet_submitted', `${actor} confirmed week ${monKey}–${sunKey} for ${staff}: ${weekTotalHours.toFixed(2)} hrs (${savedDaysCount} day(s) updated)`, { staff, monKey, sunKey, weekTotalHours, savedDaysCount });
}
if (!isAdm && savedDaysCount > 0 && typeof triggerAdminNotificationAlert === 'function') {
triggerAdminNotificationAlert('order', {
title: `Weekly Timesheet Submitted (${staff})`,
staff: staff,
summary: `Week of ${tsFormatDatePretty(monKey)} – ${tsFormatDatePretty(sunKey)}: ${weekTotalHours.toFixed(2)} hrs confirmed.`,
notes: ''
});
}

saveSombrerosState(true);
if (goToNextWeek) {
_tsWeeklyWeekOffset++;
}
_tsWeeklyDraft = null;
renderChefHomeTimesheetCard();
renderAdminHomeTimesheetStrip();
renderTimesheetsView();

showTopToast({
title: isEs ? `✓ Semana Confirmada (${weekTotalHours.toFixed(2)} hrs)` : `✓ Week Confirmed (${weekTotalHours.toFixed(2)} hrs)`,
message: `${staff} · ${tsFormatDatePretty(monKey)} – ${tsFormatDatePretty(sunKey)}`,
variant: 'ordered',
durationMs: 3600
});
}

function renderWeeklyTimelineAdjusterHtml(staffName, isAdm) {
ensureTimesheetTimelineStyles();
const isEs = currentLang === 'es';
const draft = tsEnsureWeeklyDraftFor(staffName);
const monKey = draft.mondayKey;
const sunKey = tsAddDaysToDateKey(monKey, 6);
const weekTotal = Math.round(draft.days.reduce((s, d) => s + tsComputeDraftDayHours(d), 0) * 100) / 100;
const workedDays = draft.days.filter(d => d.worked).length;
const hasAutoDays = draft.days.some(d => d.origin === 'auto' && d.worked);

const tickHours = [6, 8, 10, 12, 14, 16, 18, 20, 22];
const rulerHtml = tickHours.map(h => {
const pct = (((h * 60) - TS_TL_MIN) / TS_TL_SPAN) * 100;
const lbl = h === 12 ? '12p' : (h > 12 ? (h - 12) + 'p' : h + 'a');
return `<span class="ts-tl-ruler-tick" style="left:${pct}%;">${lbl}</span>`;
}).join('');
const gridlinesHtml = tickHours.slice(1, -1).map(h => {
const pct = (((h * 60) - TS_TL_MIN) / TS_TL_SPAN) * 100;
return `<div class="ts-tl-gridline" style="left:${pct}%;"></div>`;
}).join('');

const rowsHtml = draft.days.map(d => {
const hrs = tsComputeDraftDayHours(d);
const locked = d.isPaid && !isAdm;
const pctLeft = ((d.startMins - TS_TL_MIN) / TS_TL_SPAN) * 100;
const pctWidth = ((d.endMins - d.startMins) / TS_TL_SPAN) * 100;
const sFmt = tsFormat12h(tsMinsToHHMM(d.startMins));
const eFmt = tsFormat12h(tsMinsToHHMM(d.endMins));
const escDk = d.dateKey;

let badgeHtml = '';
if (d.isPaid) {
badgeHtml = `<span style="font-size:10px; font-weight:900; color:var(--brand-teal); background:rgba(32,227,178,0.14); border:1px solid var(--brand-teal); padding:1px 7px; border-radius:999px;">💰 ${isEs ? 'PAGADO' : 'PAID'}${d.paidDate ? ' · ' + d.paidDate : ''}</span>`;
} else if (d.origin === 'auphan') {
badgeHtml = `<span style="font-size:10px; font-weight:800; color:#38BDF8; background:rgba(56,189,248,0.14); border:1px solid #38BDF8; padding:1px 7px; border-radius:999px;">☁ Auphan POS</span>`;
} else if (d.origin === 'saved') {
badgeHtml = `<span style="font-size:10px; font-weight:800; color:var(--green-zone); background:rgba(16,185,129,0.14); border:1px solid var(--green-zone); padding:1px 7px; border-radius:999px;">✓ ${isEs ? 'Guardado' : 'Saved'}</span>`;
} else if (d.worked && d.sourceLabel) {
badgeHtml = `<span style="font-size:10px; font-weight:800; color:#38BDF8; background:rgba(56,189,248,0.10); border:1px dashed #38BDF8; padding:1px 7px; border-radius:999px;">✨ ${escapeCashOutHtml(d.sourceLabel)}</span>`;
}

const clipCls = d.isPaid ? 'is-paid' : (d.origin === 'auphan' ? 'is-auphan' : (d.origin === 'auto' ? 'is-auto' : ''));
const trackBodyHtml = d.worked
? `<div class="ts-tl-track" id="ts-track-${escDk}">
${gridlinesHtml}
<div class="ts-tl-clip ${clipCls}" id="ts-clip-${escDk}" style="left:${pctLeft.toFixed(3)}%; width:${pctWidth.toFixed(3)}%;" ${locked ? '' : `onpointerdown="tsTimelineStartDrag(event, '${escDk}', 'move')"`}>
${locked ? '' : `<div class="ts-tl-handle ts-tl-handle-l" title="Drag start time" onpointerdown="tsTimelineStartDrag(event, '${escDk}', 'left')">⋮</div>`}
<span class="ts-tl-clip-lbl" id="ts-clip-lbl-${escDk}">${sFmt} – ${eFmt} · ${hrs.toFixed(2)}h</span>
${locked ? '' : `<div class="ts-tl-handle ts-tl-handle-r" title="Drag end time" onpointerdown="tsTimelineStartDrag(event, '${escDk}', 'right')">⋮</div>`}
</div>
</div>
<div class="ts-step-bar">
<div class="ts-step-grp">
<span style="font-size:9.5px; font-weight:800; color:var(--green-zone); padding:0 3px;">${isEs ? 'IN' : 'IN'}</span>
${locked ? '' : `<button type="button" class="ts-step-btn" onclick="tsStepWeeklyDayTime('${escDk}', 'start', -15)">−15m</button>`}
<span class="ts-step-time" id="ts-stxt-${escDk}">${sFmt}</span>
${locked ? '' : `<button type="button" class="ts-step-btn" onclick="tsStepWeeklyDayTime('${escDk}', 'start', 15)">+15m</button>`}
</div>
<div style="display:flex; align-items:center; gap:6px;">
${locked ? `<span style="font-size:11px; color:var(--text-muted);">${d.breakMinutes > 0 ? d.breakMinutes + 'm brk' : ''}</span>` : `<button type="button" class="co-subtle-toggle-btn" style="padding:4px 8px; font-size:10.5px;" onclick="tsCycleWeeklyDayBreak('${escDk}')" title="Tap to cycle unpaid break">${isEs ? 'Descanso:' : 'Break:'} ${d.breakMinutes}m</button>`}
</div>
<div class="ts-step-grp">
<span style="font-size:9.5px; font-weight:800; color:var(--brand-red); padding:0 3px;">${isEs ? 'OUT' : 'OUT'}</span>
${locked ? '' : `<button type="button" class="ts-step-btn" onclick="tsStepWeeklyDayTime('${escDk}', 'end', -15)">−15m</button>`}
<span class="ts-step-time" id="ts-etxt-${escDk}">${eFmt}</span>
${locked ? '' : `<button type="button" class="ts-step-btn" onclick="tsStepWeeklyDayTime('${escDk}', 'end', 15)">+15m</button>`}
</div>
</div>`
: `<div style="display:flex; justify-content:space-between; align-items:center; padding:8px 10px; background:var(--bg-dark); border:1px dashed var(--card-border); border-radius:9px; font-size:12px; color:var(--text-muted);">
<span>${isEs ? 'Día libre (sin turno)' : 'Day Off (no shift)'}</span>
${locked ? '' : `<button type="button" class="co-subtle-toggle-btn active-chip" onclick="tsToggleWeeklyDayWorked('${escDk}')">＋ ${isEs ? 'Agregar Turno' : 'Add Shift'}</button>`}
</div>`;

return `<div class="ts-wk-row ${d.isPaid ? 'is-paid' : ''} ${!d.worked ? 'is-off' : ''}">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:7px;">
<strong style="font-size:13.5px; color:var(--text-main);">${escapeCashOutHtml(d.dowLabel)} · ${escapeCashOutHtml(tsFormatDatePretty(d.dateKey).replace(/^[A-Za-zÁÉÍÓÚáéíóú.]+,?\s{0,9}/, ''))}</strong>
${badgeHtml}
</div>
<div style="display:flex; align-items:center; gap:8px;">
<strong id="ts-htxt-${escDk}" style="font-size:14px; color:${d.worked ? 'var(--brand-teal)' : 'var(--text-muted)'}; font-variant-numeric:tabular-nums;">${d.worked ? hrs.toFixed(2) + ' h' : 'OFF'}</strong>
${locked ? `<span style="font-size:11px; color:var(--brand-teal);">🔒</span>` : `<button type="button" class="co-subtle-toggle-btn" style="padding:3px 8px; font-size:10.5px;" onclick="tsToggleWeeklyDayWorked('${escDk}')">${d.worked ? (isEs ? 'Marcar Libre' : 'Set Off') : (isEs ? 'Trabajé' : 'Worked')}</button>`}
</div>
</div>
${trackBodyHtml}
</div>`;
}).join('');

return `<div class="levels-widget" style="max-width:100%; margin-top:0; margin-bottom:12px; border-left:4px solid var(--brand-teal); padding:12px 14px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:9px;">
<div>
<div style="font-size:11px; font-weight:900; color:var(--brand-teal); text-transform:uppercase; letter-spacing:0.05em;">🎬 ${isEs ? 'Ajustador Semanal de Horas' : 'Weekly Timeline Adjuster'} — ${escapeCashOutHtml(staffName)}</div>
<div style="font-size:14px; font-weight:900; color:var(--text-main); margin-top:2px;">${tsFormatDatePretty(monKey)} – ${tsFormatDatePretty(sunKey)} · <span id="ts-wk-total-readout" style="color:var(--green-zone);">${weekTotal.toFixed(2)} hrs (${workedDays}d)</span></div>
</div>
<div style="display:flex; gap:5px; flex-wrap:wrap;">
<button type="button" class="co-subtle-toggle-btn" onclick="tsShiftWeeklyOffset(-1, false)">← ${isEs ? 'Sem. Ant.' : 'Prev Wk'}</button>
<button type="button" class="co-subtle-toggle-btn ${_tsWeeklyWeekOffset === 0 ? 'active-chip' : ''}" onclick="tsShiftWeeklyOffset(0, true)">${isEs ? 'Esta Sem.' : 'This Wk'}</button>
<button type="button" class="co-subtle-toggle-btn" onclick="tsShiftWeeklyOffset(1, false)">${isEs ? 'Sig. Sem.' : 'Next Wk'} →</button>
</div>
</div>

<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
<div style="display:flex; gap:5px; flex-wrap:wrap;">
<button type="button" class="co-subtle-toggle-btn ${_tsWeeklyWeekOffset === -1 ? 'active-chip' : ''}" onclick="tsShiftWeeklyOffset(-1, true)">${isEs ? 'Semana Pasada' : 'Last Week'}</button>
<button type="button" class="co-subtle-toggle-btn ${_tsWeeklyWeekOffset === -2 ? 'active-chip' : ''}" onclick="tsShiftWeeklyOffset(-2, true)">${isEs ? 'Hace 2 Sem.' : '2 Wks Ago'}</button>
<button type="button" class="co-subtle-toggle-btn ${_tsWeeklyWeekOffset === -3 ? 'active-chip' : ''}" onclick="tsShiftWeeklyOffset(-3, true)">${isEs ? 'Hace 3 Sem.' : '3 Wks Ago'}</button>
</div>
<button type="button" class="co-subtle-toggle-btn" style="border-color:#38BDF8; color:#38BDF8;" onclick="tsReloadWeeklyFromPriorWeek()">↻ ${isEs ? 'Copiar Semana Anterior' : 'Copy Prior Week'}</button>
</div>

<div style="font-size:11px; color:var(--text-muted); margin-bottom:8px; line-height:1.4;">
${isEs
? 'Arrastra los extremos <strong>⋮</strong> de cualquier barra para ajustar inicio/fin (o desliza toda la barra), usa <strong>−15m / +15m</strong>, y toca <strong>Confirmar Semana</strong>.'
: 'Drag either end <strong>⋮</strong> of a bar to shorten/extend (or slide the whole bar), tap <strong>−15m / +15m</strong> to fine-tune, then tap <strong>Confirm &amp; Submit Week</strong>.'}
${hasAutoDays ? (isEs ? ' <strong style="color:#38BDF8;">Prellenado automáticamente con tu horario anterior.</strong>' : ' <strong style="color:#38BDF8;">Auto-populated from your prior week’s schedule.</strong>') : ''}
</div>

<div class="ts-tl-ruler">${rulerHtml}</div>
${rowsHtml}

<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:12px; padding-top:12px; border-top:1px solid var(--card-border);">
<button type="button" onclick="tsSubmitWeeklyAdjuster(false)" class="btn btn-green" style="flex:1.3; min-width:210px; padding:11px 16px; font-size:13px;">
<span id="ts-wk-submit-btn-lbl">${isEs ? `✓ Confirmar y Enviar Semana (${weekTotal.toFixed(2)} hrs)` : `✓ Confirm & Submit Week (${weekTotal.toFixed(2)} hrs)`}</span>
</button>
<button type="button" onclick="tsSubmitWeeklyAdjuster(true)" class="co-subtle-toggle-btn active-chip" style="padding:11px 14px; font-size:12px;">
${isEs ? 'Confirmar y Siguiente Semana →' : 'Submit & Next Week →'}
</button>
</div>
</div>`;
}

// =========================================================================
// 4. OVERRIDE renderChefHomeTimesheetCard & renderTimesheetsView FOR v171
// =========================================================================
const _v170ChefHomeCard = renderChefHomeTimesheetCard;
renderChefHomeTimesheetCard = function() {
_v170ChefHomeCard();
const box = document.getElementById('chef-home-timesheet-card');
if (!box || box.style.display === 'none') return;
const staff = currentLoggedInUser || 'Oscar';
const sum = tsGetStaffPaidSummary(staff);
const isEs = currentLang === 'es';
const card = box.querySelector('.levels-widget');
if (card && !card.querySelector('.ts-home-paid-strip')) {
const strip = document.createElement('div');
strip.className = 'ts-home-paid-strip';
strip.style.cssText = 'margin-top:8px; padding-top:7px; border-top:1px dashed var(--separator-color); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; font-size:11px;';
const paidLbl = sum.paidThroughDate
? `<span style="color:var(--brand-teal); font-weight:800;">💰 ${isEs ? 'Pagado hasta:' : 'Paid Through:'} ${escapeCashOutHtml(tsFormatDatePretty(sum.paidThroughDate))}</span>`
: `<span style="color:var(--text-muted);">💰 ${isEs ? 'Sin pagos registrados aún' : 'No paid dates logged yet'}</span>`;
strip.innerHTML = `${paidLbl}<button type="button" onclick="_tsStaffSubTab='weekly'; switchView('timesheets');" class="co-subtle-toggle-btn" style="padding:3px 9px; font-size:10.5px; border-color:#38BDF8; color:#38BDF8;">🎬 ${isEs ? 'Ajustar Semana ➔' : 'Weekly Adjuster ➔'}</button>`;
card.appendChild(strip);
}
};

var renderTimesheetsView = function() {
const box = document.getElementById('timesheets-workspace');
if (!box) return;
try {
if (!Array.isArray(timesheetEntries)) timesheetEntries = [];
if (!Array.isArray(timesheetPayRuns)) timesheetPayRuns = [];
if (!timesheetConfig || typeof timesheetConfig !== 'object') {
timesheetConfig = { payCycle: 'biweekly', anchorDate: '2026-11-30', bcOvertimeEnabled: true, dailyOtThreshold: 8, dailyDoubleThreshold: 12, weeklyOtThreshold: 40, vacationPayPct: 4, statHolidayMultiplier: 1.5, roundingMinutes: 0, defaultBreakMinutes: 0, staffRates: { Oscar: 25 }, updatedAt: 0 };
}
ensureTimesheetLiveClockInterval();
ensureTimesheetTimelineStyles();

// Manual-only Auphan sync (disabled auto background pull on open so Timesheets loads instantly while Auphan resolves attendance API validation)

const isAdm = isAdminUser(currentLoggedInUser);
const isEs = currentLang === 'es';
const period = tsGetActivePeriodBounds();
const allActive = (timesheetEntries || []).filter(t => t && !t.deleted);

// ---- NON-ADMIN (CHEF OSCAR / CASHIER PERSONAL TIMESHEET) ----
if (!isAdm) {
const staff = currentLoggedInUser || 'Oscar';
_tsSelectedStaff = staff;
const escStaff = staff.replace(/'/g, "\\'");
const openShift = tsGetActiveOpenShift(staff);

let liveBannerHtml = '';
if (openShift) {
const escId = String(openShift.id).replace(/'/g, "\\'");
const onBrk = Boolean(openShift.breakStartedMs);
liveBannerHtml = `<div class="levels-widget" style="max-width:100%; margin-top:0; margin-bottom:12px; border-left:4px solid ${onBrk ? '#38BDF8' : 'var(--green-zone)'}; padding:12px 14px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
<div>
<div style="font-size:11px; font-weight:900; color:${onBrk ? '#38BDF8' : 'var(--green-zone)'}; text-transform:uppercase;">${onBrk ? (isEs ? '☕ En Descanso' : '☕ On Break') : (isEs ? '● En Turno Ahora' : '● Clocked In Now')} · ${tsFormatDatePretty(openShift.dateKey)} (${tsFormat12h(openShift.clockIn)})</div>
<div id="ts-view-live-timer" style="font-size:26px; font-weight:900; color:var(--text-main); font-variant-numeric:tabular-nums; margin-top:2px;">${tsFormatDurationHMS(tsGetElapsedSecondsForOpenShift(openShift))}</div>
</div>
<div style="display:flex; gap:8px; flex-wrap:wrap;">
<button type="button" onclick="tsToggleLiveBreak('${escId}')" class="btn btn-secondary" style="flex:none; padding:9px 13px; font-size:12px;">${onBrk ? (isEs ? '▶ Reanudar' : '▶ Resume') : (isEs ? '☕ Descanso' : '☕ Break')}</button>
<button type="button" onclick="tsOpenClockOutModal('${escId}')" class="btn btn-primary" style="flex:none; padding:9px 16px; font-size:12.5px;">${isEs ? '■ Fichar Salida' : '■ Clock Out'}</button>
</div>
</div>
</div>`;
} else {
liveBannerHtml = `<div class="levels-widget" style="max-width:100%; margin-top:0; margin-bottom:12px; border-left:4px solid var(--brand-teal); padding:11px 14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
<div>
<div style="font-size:14px; font-weight:900; color:var(--text-main);">${escapeCashOutHtml(staff)} · ${isEs ? 'Control de Horas' : 'Shift Time Clock'}</div>
<div style="font-size:11.5px; color:var(--text-muted);">${isEs ? 'Ficha entrada o ajusta toda tu semana de una vez abajo.' : 'Clock in live, or adjust & confirm your whole week in one go below.'}</div>
</div>
<div style="display:flex; gap:7px; flex-wrap:wrap;">
<button type="button" onclick="tsClockInNow('${escStaff}')" class="btn btn-green" style="flex:none; padding:9px 16px; font-size:12.5px;">${isEs ? '▶ Fichar Entrada' : '▶ Clock In'}</button>
<button type="button" onclick="tsOpenAddOrEditShiftModal(null, '${escStaff}')" class="co-subtle-toggle-btn" style="padding:9px 12px; font-size:11.5px;">＋ ${isEs ? '1 Turno' : 'Add 1 Shift'}</button>
</div>
</div>`;
}

let staffBodyHtml = '';
if (_tsStaffSubTab === 'weekly') {
staffBodyHtml = renderWeeklyTimelineAdjusterHtml(staff, false);
} else {
const myShifts = allActive
.filter(t => String(t.staff || '').toLowerCase() === staff.toLowerCase() && t.dateKey >= period.startKey && t.dateKey <= period.endKey)
.sort((a, b) => String(b.dateKey || '').localeCompare(String(a.dateKey || '')) || String(b.clockIn || '').localeCompare(String(a.clockIn || '')));
const periodTotalHrs = Math.round(myShifts.reduce((s, t) => s + (t.clockOut ? tsComputeShiftNetHours(t) : 0), 0) * 100) / 100;
const rowsHtml = myShifts.length === 0
? `<div class="history-card" style="text-align:center; padding:20px; color:var(--text-muted); font-size:12.5px;">${isEs ? 'Sin turnos en este periodo.' : 'No shifts logged in this period yet.'}</div>`
: myShifts.map(t => {
const hrs = t.clockOut ? tsComputeShiftNetHours(t) : 0;
const isPaid = t.status === 'paid';
const isApp = t.status === 'approved';
const isLive = t.status === 'clocked_in' && !t.clockOut;
const stCol = isPaid ? 'var(--brand-teal)' : (isApp ? 'var(--green-zone)' : (isLive ? '#38BDF8' : 'var(--amber-zone)'));
const stLbl = isPaid ? (isEs ? '💰 Pagado' : '💰 Paid') : (isApp ? (isEs ? '✓ Aprobado' : '✓ Approved') : (isLive ? '● Live' : (isEs ? 'Pendiente' : 'Pending')));
const escId = String(t.id).replace(/'/g, "\\'");
return `<div class="history-card" style="padding:10px 13px; margin-bottom:7px; border-left:4px solid ${stCol}; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
<div>
<div style="font-size:13px; font-weight:800; color:var(--text-main); display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
<span>${tsFormatDatePretty(t.dateKey)}</span>
<span style="font-size:10px; font-weight:800; color:${stCol}; border:1px solid ${stCol}; padding:1px 7px; border-radius:999px;">${stLbl}${isPaid && t.paidDate ? ' · ' + t.paidDate : ''}</span>
${t.source === 'auphan' ? `<span style="font-size:10px; color:#38BDF8; font-weight:800;">☁ Auphan</span>` : ''}
</div>
<div style="font-size:12px; color:var(--text-secondary); margin-top:2px;"><strong>${tsFormat12h(t.clockIn)}</strong> → <strong>${t.clockOut ? tsFormat12h(t.clockOut) : 'Running…'}</strong>${Number(t.breakMinutes || 0) > 0 ? ` · ${t.breakMinutes}m brk` : ''}</div>
</div>
<div style="display:flex; align-items:center; gap:8px;">
<strong style="font-size:15px;">${isLive ? '—' : hrs.toFixed(2) + ' h'}</strong>
${!isPaid ? `<button type="button" onclick="tsOpenAddOrEditShiftModal('${escId}')" class="co-subtle-toggle-btn" style="padding:4px 9px;">✎</button>` : '<span>🔒</span>'}
</div>
</div>`;
}).join('');

staffBodyHtml = `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:9px;">
<span style="font-size:12px; color:var(--text-muted);">${period.label} · <strong>${periodTotalHrs.toFixed(2)} hrs</strong></span>
<div style="display:flex; gap:5px;">
<button type="button" onclick="_tsPeriodOffset--; renderTimesheetsView();" class="co-subtle-toggle-btn">← Prev</button>
<button type="button" onclick="_tsPeriodOffset=0; renderTimesheetsView();" class="co-subtle-toggle-btn ${_tsPeriodOffset === 0 ? 'active-chip' : ''}">Current</button>
<button type="button" onclick="_tsPeriodOffset++; renderTimesheetsView();" class="co-subtle-toggle-btn">Next →</button>
</div>
</div>${rowsHtml}`;
}

box.innerHTML = `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
<div>
<h2 style="font-size:20px; font-weight:900; color:var(--brand-red);">⏱ ${isEs ? 'MIS HORAS Y TURNOS' : 'MY TIMESHEET & HOURS'}</h2>
<p style="font-size:11.5px; color:var(--text-muted);">${escapeCashOutHtml(staff)} · ${isEs ? 'Conectado con Auphan POS y pagos de caja' : 'Linked with Auphan POS & Cash-Out Payments'}</p>
</div>
<button type="button" onclick="pullTimesheetsFromAuphanAPI(35, true)" class="co-subtle-toggle-btn" style="border-color:#38BDF8; color:#38BDF8; padding:6px 10px;">↻ ${isEs ? 'Sincronizar Auphan' : 'Sync Auphan'}</button>
</div>
${tsRenderPaidDatesBannerHtml(staff, isEs)}
${liveBannerHtml}
<div class="mode-switcher-bar" style="margin-bottom:12px;">
<button type="button" class="mode-switch-btn ${_tsStaffSubTab === 'weekly' ? 'active-count' : ''}" onclick="_tsStaffSubTab='weekly'; renderTimesheetsView();">🎬 ${isEs ? 'Ajustador Semanal' : 'Weekly Adjuster'}</button>
<button type="button" class="mode-switch-btn ${_tsStaffSubTab === 'list' ? 'active-order' : ''}" onclick="_tsStaffSubTab='list'; renderTimesheetsView();">📋 ${isEs ? 'Lista de Turnos' : 'Shift List'}</button>
</div>
${staffBodyHtml}`;
return;
}

// ---- ADMIN BACK-END (ALL STAFF AUPHAN SYNC + WEEKLY ADJUSTER + SHIFTS + PAY CALCULATOR + RULES) ----
const staffRoster = tsGetAllStaffListForTimesheets();
const activeStaffName = _tsSelectedStaff === 'ALL' ? 'Oscar' : _tsSelectedStaff;
const periodFiltered = allActive.filter(t => {
if (_tsSelectedStaff !== 'ALL' && String(t.staff || '').toLowerCase() !== _tsSelectedStaff.toLowerCase()) return false;
return t.dateKey >= period.startKey && t.dateKey <= period.endKey;
}).sort((a, b) => String(b.dateKey || '').localeCompare(String(a.dateKey || '')) || String(b.clockIn || '').localeCompare(String(a.clockIn || '')));

const openMissingCount = periodFiltered.filter(t => !t.clockOut).length;
const pendingCount = periodFiltered.filter(t => t.status === 'pending').length;
const editedCount = periodFiltered.filter(t => t.isEdited || t.isManual).length;
const calc = tsCalculatePayrollForEntries(periodFiltered.filter(t => _tsSelectedStaff !== 'ALL' || String(t.staff || '').toLowerCase() === activeStaffName.toLowerCase()), activeStaffName, _tsCalcBonusAmt, _tsCalcDeductAmt);
const totalFilteredHours = Math.round(periodFiltered.reduce((s, t) => s + (t.clockOut ? tsComputeShiftNetHours(t) : 0), 0) * 100) / 100;

let tabBodyHtml = '';

if (_tsAdminSubTab === 'weekly') {
tabBodyHtml = tsRenderPaidDatesBannerHtml(activeStaffName, false) + renderWeeklyTimelineAdjusterHtml(activeStaffName, true);
} else if (_tsAdminSubTab === 'shifts') {
const rowsHtml = periodFiltered.length === 0
? `<div class="history-card" style="text-align:center; padding:24px; color:var(--text-muted); font-size:13px;">No shifts logged for <strong>${escapeCashOutHtml(_tsSelectedStaff === 'ALL' ? 'All Staff' : _tsSelectedStaff)}</strong> in ${period.label}. Tap <strong>↻ Sync Auphan</strong>, switch to <strong>Weekly Adjuster</strong>, or tap <strong>＋ Add Shift</strong>.</div>`
: periodFiltered.map(t => {
const hrs = t.clockOut ? tsComputeShiftNetHours(t) : 0;
const isLive = t.status === 'clocked_in' && !t.clockOut;
const isStaleLive = isLive && tsGetElapsedSecondsForOpenShift(t) > (14 * 3600);
const isPaid = t.status === 'paid';
const isApp = t.status === 'approved';
const isOtDay = hrs > Number((timesheetConfig && timesheetConfig.dailyOtThreshold) || 8);
const borderCol = isStaleLive ? 'var(--red-zone)' : (isLive ? '#38BDF8' : (isPaid ? 'var(--brand-teal)' : (isApp ? 'var(--green-zone)' : 'var(--amber-zone)')));
const escId = String(t.id).replace(/'/g, "\\'");
const auditId = 'ts-audit-' + t.id;
const auditHtml = (Array.isArray(t.auditLog) && t.auditLog.length > 0)
? `<div style="margin-top:6px;"><button type="button" onclick="const d=document.getElementById('${auditId}'); if(d) d.style.display=d.style.display==='none'?'block':'none';" style="background:none; border:none; color:var(--text-muted); font-size:10.5px; font-weight:700; cursor:pointer; text-decoration:underline;">Audit Trail (${t.auditLog.length}) ▾</button><div id="${auditId}" style="display:none; margin-top:5px; padding:7px 9px; background:var(--bg-layer-2); border-radius:8px; font-size:10.5px; color:var(--text-secondary); line-height:1.45;">
${(t.originalClockIn || t.originalClockOut) ? `<div style="margin-bottom:4px; color:var(--brand-teal);"><strong>Original Punch:</strong> In ${tsFormat12h(t.originalClockIn)} / Out ${tsFormat12h(t.originalClockOut)}</div>` : ''}
${t.auditLog.map(a => `<div>• <strong>${escapeCashOutHtml(a.at)}</strong> (${escapeCashOutHtml(a.by)}): ${escapeCashOutHtml(a.detail)}</div>`).join('')}
</div></div>` : '';

return `<div class="history-card" style="padding:11px 13px; margin-bottom:8px; border-left:4px solid ${borderCol};">
<div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px;">
<div style="min-width:210px; flex:1;">
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
<strong style="font-size:13.5px; color:var(--text-main);">${tsFormatDatePretty(t.dateKey)}</strong>
<span style="font-size:11.5px; font-weight:800; color:${getEmployeeColor(t.staff)};">${escapeCashOutHtml(t.staff)}</span>
${t.source === 'auphan' ? `<span style="font-size:10px; font-weight:900; color:#38BDF8; background:rgba(56,189,248,0.14); border:1px solid #38BDF8; padding:1px 6px; border-radius:999px;">☁ AUPHAN</span>` : ''}
${isStaleLive ? `<span style="font-size:10px; font-weight:900; color:var(--red-zone); background:rgba(239,68,68,0.16); border:1px solid var(--red-zone); padding:1px 7px; border-radius:999px;">⚠ MISSING OUT</span>` : (isLive ? `<span style="font-size:10px; font-weight:900; color:#38BDF8; background:rgba(56,189,248,0.16); border:1px solid #38BDF8; padding:1px 7px; border-radius:999px;">● LIVE NOW</span>` : '')}
${isPaid ? `<span style="font-size:10px; font-weight:800; color:var(--brand-teal); border:1px solid var(--brand-teal); padding:1px 7px; border-radius:999px;">💰 PAID${t.paidDate ? ' ' + t.paidDate : ''}</span>` : (isApp ? `<span style="font-size:10px; font-weight:800; color:var(--green-zone); border:1px solid var(--green-zone); padding:1px 7px; border-radius:999px;">✓ APPROVED</span>` : (!isLive ? `<span style="font-size:10px; font-weight:800; color:var(--amber-zone); border:1px solid var(--amber-zone); padding:1px 7px; border-radius:999px;">PENDING</span>` : ''))}
${t.isManual ? `<span style="font-size:10px; font-weight:800; color:#A855F7; background:rgba(168,85,247,0.14); padding:1px 6px; border-radius:999px;">＋ MANUAL</span>` : ''}
${t.isEdited ? `<span style="font-size:10px; font-weight:800; color:var(--amber-zone); background:rgba(245,158,11,0.14); padding:1px 6px; border-radius:999px;">✎ EDITED</span>` : ''}
${isOtDay ? `<span style="font-size:10px; font-weight:800; color:var(--brand-red); background:rgba(255,90,95,0.14); padding:1px 6px; border-radius:999px;">★ OT</span>` : ''}
${t.isStatHoliday ? `<span style="font-size:10px; font-weight:800; color:#F59E0B; background:rgba(245,158,11,0.16); padding:1px 6px; border-radius:999px;">🍁 STAT 1.5×</span>` : ''}
</div>
<div style="font-size:12.5px; color:var(--text-secondary); margin-top:4px;">
<strong>${tsFormat12h(t.clockIn)}</strong> → <strong>${t.clockOut ? tsFormat12h(t.clockOut) : 'Still clocked in…'}</strong>
${Number(t.breakMinutes || 0) > 0 ? ` · <span style="color:var(--text-muted);">Break: ${t.breakMinutes}m</span>` : ''}
</div>
${t.notes ? `<div style="font-size:11.5px; color:var(--amber-zone); margin-top:3px;">Note: ${escapeCashOutHtml(t.notes)}</div>` : ''}
${auditHtml}
</div>
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
<strong style="font-size:16px; color:var(--text-main); font-variant-numeric:tabular-nums; margin-right:4px;">${isLive ? tsFormatDurationHMS(tsGetElapsedSecondsForOpenShift(t)).slice(0, 5) : hrs.toFixed(2) + ' h'}</strong>
${isLive ? `<button type="button" onclick="tsOpenClockOutModal('${escId}')" style="background:var(--brand-red); border:none; color:#fff; padding:5px 10px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer;">Clock Out</button>` : ''}
${!isPaid ? `<button type="button" onclick="tsOpenAddOrEditShiftModal('${escId}')" class="co-subtle-toggle-btn" style="padding:5px 9px;">✎ Edit</button>` : ''}
${(!isPaid && !isLive) ? `<button type="button" onclick="tsAdminToggleStatHoliday('${escId}')" class="co-subtle-toggle-btn ${t.isStatHoliday ? 'warn-chip' : ''}" style="padding:5px 8px;" title="Toggle Stat Holiday 1.5x">🍁</button>` : ''}
${(!isPaid && !isLive) ? `<button type="button" onclick="tsAdminToggleApprove('${escId}')" style="background:${isApp ? 'var(--bg-layer-2)' : 'rgba(16,185,129,0.16)'}; border:1px solid ${isApp ? 'var(--card-border)' : 'var(--green-zone)'}; color:${isApp ? 'var(--text-muted)' : 'var(--green-zone)'}; padding:5px 10px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer;">${isApp ? 'Unapprove' : '✓ Approve'}</button>` : ''}
${!isPaid ? `<button type="button" onclick="tsDeleteShift('${escId}')" style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.4); color:var(--red-zone); padding:5px 8px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer;" title="Delete shift">✕</button>` : ''}
</div>
</div>
</div>`;
}).join('');

tabBodyHtml = `
${_tsSelectedStaff !== 'ALL' ? tsRenderPaidDatesBannerHtml(_tsSelectedStaff, false) : ''}
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
<span style="font-size:12px; color:var(--text-muted);">Showing <strong>${periodFiltered.length}</strong> shift(s) · Total: <strong style="color:var(--text-main);">${totalFilteredHours.toFixed(2)} hrs</strong>${editedCount > 0 ? ` · <span style="color:var(--amber-zone);">${editedCount} manual/edited</span>` : ''}</span>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
${pendingCount > 0 ? `<button type="button" onclick="tsAdminApproveAllInPeriod()" style="background:rgba(16,185,129,0.18); border:1px solid var(--green-zone); color:var(--green-zone); padding:6px 12px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">✓ Approve All (${pendingCount})</button>` : ''}
<button type="button" onclick="_tsAdminSubTab='calculator'; renderTimesheetsView();" style="background:rgba(56,189,248,0.16); border:1px solid #38BDF8; color:#38BDF8; padding:6px 12px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">Go to Pay Calculator ➔</button>
</div>
</div>
${rowsHtml}`;
} else if (_tsAdminSubTab === 'calculator') {
const escStf = activeStaffName.replace(/'/g, "\\'");
const allAlreadyPaid = calc.entries.length > 0 && calc.entries.every(e => e.status === 'paid');
tabBodyHtml = `<div class="levels-widget" style="max-width:100%; margin-top:0; border-left:4px solid var(--green-zone);">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding-bottom:12px; margin-bottom:12px; border-bottom:1px solid var(--card-border);">
<div>
<div style="font-size:11px; font-weight:900; color:var(--green-zone); text-transform:uppercase;">Live Pay Period Calculator</div>
<div style="font-size:17px; font-weight:900; color:var(--text-main); margin-top:2px;">${escapeCashOutHtml(activeStaffName)} · ${period.label}</div>
</div>
<div style="display:flex; align-items:center; gap:8px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px; padding:7px 11px;">
<span style="font-size:11.5px; font-weight:800; color:var(--text-muted);">Hourly Rate ($/hr):</span>
<input type="number" step="0.25" min="0" value="${calc.rate.toFixed(2)}" onchange="tsSetStaffHourlyRate('${escStf}', this.value)" class="settings-input" style="width:76px; font-size:14px; font-weight:900; color:var(--brand-teal);">
</div>
</div>

<div style="display:flex; flex-direction:column; gap:7px; font-size:13px; margin-bottom:14px;">
<div style="display:flex; justify-content:space-between; padding:6px 8px; background:var(--bg-dark); border-radius:8px;">
<span>Regular Hours (<strong>${calc.regularHours.toFixed(2)} hrs</strong> × $${calc.rate.toFixed(2)})</span>
<strong style="font-variant-numeric:tabular-nums;">${fmtCad(calc.regPay)}</strong>
</div>
${calc.totalOt15Hours > 0 ? `<div style="display:flex; justify-content:space-between; padding:6px 8px; background:rgba(245,158,11,0.10); border:1px solid rgba(245,158,11,0.35); border-radius:8px;">
<span style="color:var(--amber-zone);">BC Overtime 1.5× (<strong>${calc.totalOt15Hours.toFixed(2)} hrs</strong> · Daily ${calc.dailyOtHours}h / Weekly ${calc.weeklyOtHours}h)</span>
<strong style="color:var(--amber-zone); font-variant-numeric:tabular-nums;">${fmtCad(calc.ot15Pay)}</strong>
</div>` : ''}
${calc.doubleTimeHours > 0 ? `<div style="display:flex; justify-content:space-between; padding:6px 8px; background:rgba(239,68,68,0.10); border:1px solid rgba(239,68,68,0.35); border-radius:8px;">
<span style="color:var(--red-zone);">BC Double Time 2.0× (>12h/day: <strong>${calc.doubleTimeHours.toFixed(2)} hrs</strong>)</span>
<strong style="color:var(--red-zone); font-variant-numeric:tabular-nums;">${fmtCad(calc.dblPay)}</strong>
</div>` : ''}
${calc.statHours15 > 0 ? `<div style="display:flex; justify-content:space-between; padding:6px 8px; background:rgba(245,158,11,0.10); border-radius:8px;">
<span style="color:var(--amber-zone);">🍁 Stat Holiday (${calc.statMult}× · <strong>${calc.statHours15.toFixed(2)} hrs</strong>)</span>
<strong style="color:var(--amber-zone); font-variant-numeric:tabular-nums;">${fmtCad(calc.statPay)}</strong>
</div>` : ''}
<div style="display:flex; justify-content:space-between; padding:6px 8px; border-top:1px solid var(--separator-color); font-weight:800;">
<span>Base Gross Wages (${calc.totalHours.toFixed(2)} hrs across ${calc.shiftCount} shifts)</span>
<span>${fmtCad(calc.baseGross)}</span>
</div>
${calc.vacPct > 0 ? `<div style="display:flex; justify-content:space-between; padding:6px 8px; background:var(--bg-dark); border-radius:8px;">
<span>Vacation Pay (${calc.vacPct}% BC Standard)</span>
<strong style="color:#38BDF8; font-variant-numeric:tabular-nums;">+${fmtCad(calc.vacationPay)}</strong>
</div>` : ''}
</div>

<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:9px; margin-bottom:14px; padding:10px 11px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;">
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--green-zone); margin-bottom:4px;">+ Bonus / Catering Extra ($)</label>
<div style="display:flex; gap:6px;">
<input type="number" step="0.01" min="0" value="${escapeCashOutHtml(_tsCalcBonusAmt)}" placeholder="0.00" onchange="_tsCalcBonusAmt=this.value; renderTimesheetsView();" class="notes-box" style="width:92px; min-height:34px; margin-bottom:0; padding:5px 8px; font-size:13px; font-weight:800;">
<input type="text" value="${escapeCashOutHtml(_tsCalcBonusNote)}" placeholder="Reason (optional)" oninput="_tsCalcBonusNote=this.value;" class="notes-box" style="flex:1; min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12px;">
</div>
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--amber-zone); margin-bottom:4px;">− Cash Advance / Deduction ($)</label>
<div style="display:flex; gap:6px;">
<input type="number" step="0.01" min="0" value="${escapeCashOutHtml(_tsCalcDeductAmt)}" placeholder="0.00" onchange="_tsCalcDeductAmt=this.value; renderTimesheetsView();" class="notes-box" style="width:92px; min-height:34px; margin-bottom:0; padding:5px 8px; font-size:13px; font-weight:800;">
<input type="text" value="${escapeCashOutHtml(_tsCalcDeductNote)}" placeholder="Reason (optional)" oninput="_tsCalcDeductNote=this.value;" class="notes-box" style="flex:1; min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12px;">
</div>
</div>
</div>

<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding:13px 15px; background:rgba(16,185,129,0.12); border:1.5px solid var(--green-zone); border-radius:12px; margin-bottom:14px;">
<div>
<div style="font-size:11px; font-weight:800; color:var(--green-zone); text-transform:uppercase;">Total Pay Owed — ${escapeCashOutHtml(activeStaffName)}</div>
<div style="font-size:11px; color:var(--text-secondary); margin-top:2px;">${calc.useBcOt ? 'BC OT Rules ON' : 'Flat Hourly Rate'} · Vacation ${calc.vacPct}% · ${Number(timesheetConfig.roundingMinutes || 0) > 0 ? 'Rounded ' + timesheetConfig.roundingMinutes + 'm' : 'Exact Minutes'}</div>
</div>
<div style="font-size:28px; font-weight:900; color:var(--green-zone); font-variant-numeric:tabular-nums;">${fmtCad(calc.totalPay)} <span style="font-size:13px;">CAD</span></div>
</div>

<div style="display:flex; gap:8px; flex-wrap:wrap;">
<button type="button" onclick="tsCopyPayStubText()" class="co-subtle-toggle-btn active-chip" style="padding:9px 13px; font-size:12px;">📋 Copy Pay Stub</button>
<button type="button" onclick="tsPrintPayStubWindow()" class="co-subtle-toggle-btn" style="padding:9px 13px; font-size:12px; border-color:#38BDF8; color:#38BDF8;">🖨 Print Pay Stub</button>
<button type="button" onclick="tsExportPayrollExcel()" class="co-subtle-toggle-btn" style="padding:9px 13px; font-size:12px; border-color:var(--green-zone); color:var(--green-zone);">⬇ Excel (.xlsx)</button>
${allAlreadyPaid
? `<span style="margin-left:auto; font-size:12px; font-weight:800; color:var(--brand-teal); align-self:center;">✓ All shifts in this period are Paid &amp; Locked</span>`
: `<button type="button" onclick="tsMarkPeriodPaidAndLock()" class="btn btn-green" style="flex:none; margin-left:auto; padding:10px 18px; font-size:12.5px;">💰 Mark Period Paid &amp; Lock Shifts ✓</button>`}
</div>
</div>`;
} else {
const cfg = timesheetConfig || {};
const ratesRowsHtml = staffRoster.map(emp => {
const r = tsGetStaffHourlyRate(emp);
const esc = emp.replace(/'/g, "\\'");
return `<div style="display:flex; justify-content:space-between; align-items:center; padding:7px 10px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:8px;">
<span style="font-size:13px; font-weight:700; color:var(--text-main);">${escapeCashOutHtml(emp)} <span style="font-size:10.5px; color:var(--text-muted);">(${getUserRoleType(emp).toUpperCase()})</span></span>
<div style="display:flex; align-items:center; gap:6px;">
<span style="font-size:12px; color:var(--text-muted);">$</span>
<input type="number" step="0.25" min="0" value="${r.toFixed(2)}" onchange="tsSetStaffHourlyRate('${esc}', this.value)" class="settings-input" style="width:74px; padding:5px 6px; font-size:13px;">
<span style="font-size:11px; color:var(--text-muted);">/ hr</span>
</div>
</div>`;
}).join('');

const runsHtml = (timesheetPayRuns || []).length === 0
? `<div style="font-size:12.5px; color:var(--text-muted); padding:10px;">No paid pay periods archived yet. Mark a period paid here or pay Oscar in Cash-Outs Step 2B to lock shifts and log history automatically.</div>`
: (timesheetPayRuns || []).map(r => {
const escRid = String(r.id).replace(/'/g, "\\'");
return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 12px; background:var(--bg-dark); border:1px solid var(--card-border); border-left:3.5px solid var(--brand-teal); border-radius:9px; margin-bottom:7px;">
<div>
<div style="font-size:13px; font-weight:800; color:var(--text-main);">${escapeCashOutHtml(r.staff)} · ${escapeCashOutHtml(r.startKey)} to ${escapeCashOutHtml(r.endKey)}</div>
<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">${Number(r.totalHours || 0).toFixed(2)} hrs (${r.shiftCount} shifts) · Paid ${escapeCashOutHtml(r.paidDate)} via <strong>${escapeCashOutHtml(r.paymentMethod)}</strong> by ${escapeCashOutHtml(r.paidBy)}${r.note ? ' · ' + escapeCashOutHtml(r.note) : ''}</div>
</div>
<div style="display:flex; align-items:center; gap:7px;">
<strong style="font-size:15px; color:var(--green-zone);">${fmtCad(r.totalPay)}</strong>
<button type="button" onclick="tsExportPayrollExcel('${escRid}')" class="co-subtle-toggle-btn" style="padding:4px 9px;">⬇ Excel</button>
<button type="button" onclick="tsUnlockPayRun('${escRid}')" class="co-subtle-toggle-btn" style="padding:4px 8px; color:var(--amber-zone); border-color:rgba(245,158,11,0.45);">🔓 Unlock</button>
</div>
</div>`;
}).join('');

tabBodyHtml = `<div class="levels-widget" style="max-width:100%; margin-top:0; margin-bottom:14px; border-left:4px solid var(--brand-teal);">
<div style="font-size:13px; font-weight:900; color:var(--brand-teal); text-transform:uppercase; margin-bottom:10px;">Company Payroll &amp; Time-Tracking Rules (BC Standards)</div>
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(185px, 1fr)); gap:10px; margin-bottom:12px;">
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Pay Period Cycle</label>
<select onchange="timesheetConfig.payCycle=this.value; timesheetConfig.updatedAt=Date.now(); _tsPeriodOffset=0; saveSombrerosState(true); renderTimesheetsView();" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 9px; font-size:12.5px;">
<option value="biweekly" ${cfg.payCycle === 'biweekly' ? 'selected' : ''}>Bi-Weekly (14 Days)</option>
<option value="weekly" ${cfg.payCycle === 'weekly' ? 'selected' : ''}>Weekly (Mon–Sun)</option>
<option value="semimonthly" ${cfg.payCycle === 'semimonthly' ? 'selected' : ''}>Semi-Monthly (1–15 / 16–End)</option>
</select>
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Bi-Weekly Start Monday</label>
<input type="date" value="${escapeCashOutHtml(cfg.anchorDate || '2026-11-30')}" onchange="timesheetConfig.anchorDate=this.value; timesheetConfig.updatedAt=Date.now(); _tsPeriodOffset=0; saveSombrerosState(true); renderTimesheetsView();" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 9px; font-size:12.5px;">
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Vacation Pay % (BC)</label>
<select onchange="timesheetConfig.vacationPayPct=Number(this.value); timesheetConfig.updatedAt=Date.now(); saveSombrerosState(true); renderTimesheetsView();" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 9px; font-size:12.5px;">
<option value="0" ${Number(cfg.vacationPayPct) === 0 ? 'selected' : ''}>0% (Not Added)</option>
<option value="4" ${Number(cfg.vacationPayPct) === 4 ? 'selected' : ''}>4% (Standard BC)</option>
<option value="6" ${Number(cfg.vacationPayPct) === 6 ? 'selected' : ''}>6% (5+ Years BC)</option>
</select>
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Time Rounding</label>
<select onchange="timesheetConfig.roundingMinutes=Number(this.value); timesheetConfig.updatedAt=Date.now(); saveSombrerosState(true); renderTimesheetsView();" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 9px; font-size:12.5px;">
<option value="0" ${Number(cfg.roundingMinutes || 0) === 0 ? 'selected' : ''}>Exact Minute</option>
<option value="5" ${Number(cfg.roundingMinutes) === 5 ? 'selected' : ''}>Nearest 5 Min</option>
<option value="15" ${Number(cfg.roundingMinutes) === 15 ? 'selected' : ''}>Nearest 15 Min</option>
</select>
</div>
<div>
<label style="display:block; font-size:10.5px; font-weight:800; color:var(--text-muted); margin-bottom:3px;">Default Unpaid Break (min)</label>
<input type="number" min="0" max="90" step="5" value="${Number(cfg.defaultBreakMinutes || 0)}" onchange="timesheetConfig.defaultBreakMinutes=Math.max(0, parseInt(this.value,10)||0); timesheetConfig.updatedAt=Date.now(); saveSombrerosState(true);" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 9px; font-size:12.5px;">
</div>
</div>
<label style="display:flex; align-items:center; gap:9px; font-size:12.5px; color:var(--text-main); cursor:pointer; padding-top:6px;">
<input type="checkbox" ${cfg.bcOvertimeEnabled !== false ? 'checked' : ''} onchange="timesheetConfig.bcOvertimeEnabled=this.checked; timesheetConfig.updatedAt=Date.now(); saveSombrerosState(true); renderTimesheetsView();" style="width:17px; height:17px; accent-color:var(--brand-teal);">
<span>Apply <strong>BC Overtime Rules</strong> (1.5× over 8 hrs/day or 40 hrs/week; 2.0× over 12 hrs/day)</span>
</label>
</div>

<div class="levels-widget" style="max-width:100%; margin-top:0; margin-bottom:14px;">
<div style="font-size:12.5px; font-weight:900; color:var(--text-main); text-transform:uppercase; margin-bottom:8px;">Staff Hourly Rates (CAD / hr)</div>
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(230px, 1fr)); gap:7px;">
${ratesRowsHtml}
</div>
</div>

<div class="levels-widget" style="max-width:100%; margin-top:0;">
<div style="font-size:12.5px; font-weight:900; color:var(--brand-teal); text-transform:uppercase; margin-bottom:8px;">Paid &amp; Locked Pay Run Archive (${(timesheetPayRuns || []).length})</div>
${runsHtml}
</div>`;
}

box.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
<div>
<h2 style="font-size:20px; font-weight:900; color:var(--brand-red);">⏱ TIMESHEETS &amp; PAYROLL BACK-END</h2>
<p style="font-size:12px; color:var(--text-muted);">Synced with Auphan POS (all staff) &amp; Cash-Out Chef payouts. <span id="ts-auphan-sync-pill" style="color:#38BDF8; font-weight:700;">${escapeCashOutHtml(_tsAuphanLastStatusTxt)}</span></p>
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="pullTimesheetsFromAuphanAPI(35, true)" class="co-subtle-toggle-btn" style="padding:8px 12px; border-color:#38BDF8; color:#38BDF8;">↻ Sync Auphan Clock-Ins</button>
<label class="co-subtle-toggle-btn" style="padding:8px 12px; border-color:var(--brand-teal); color:var(--brand-teal); cursor:pointer;">📥 Import Attendance CSV<input type="file" accept=".csv,text/csv" style="display:none;" onchange="handleAuphanAttendanceCsvImport(event)"></label>
<button type="button" onclick="tsOpenAddOrEditShiftModal(null)" class="btn btn-green" style="flex:none; padding:8px 14px; font-size:12px; border-radius:10px;">＋ Add Shift</button>
<button type="button" onclick="tsExportPayrollExcel()" class="co-subtle-toggle-btn" style="padding:8px 12px; border-color:var(--green-zone); color:var(--green-zone);">⬇ Excel</button>
</div>
</div>

<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 12px; background:var(--card-bg); border:1px solid var(--card-border); border-radius:12px; margin-bottom:12px;">
<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
<select onchange="_tsSelectedStaff=this.value; _tsWeeklyDraft=null; renderTimesheetsView();" class="notes-box" style="width:auto; min-height:34px; margin-bottom:0; padding:5px 10px; font-size:12.5px; font-weight:800;">
${staffRoster.map(s => `<option value="${escapeCashOutHtml(s)}" ${_tsSelectedStaff === s ? 'selected' : ''}>${escapeCashOutHtml(s)}</option>`).join('')}
<option value="ALL" ${_tsSelectedStaff === 'ALL' ? 'selected' : ''}>All Staff</option>
</select>
<button type="button" onclick="_tsPeriodOffset--; renderTimesheetsView();" class="co-subtle-toggle-btn">← Prev</button>
<strong style="font-size:12.5px; color:var(--text-main); padding:0 4px;">${period.label}</strong>
<button type="button" onclick="_tsPeriodOffset=0; renderTimesheetsView();" class="co-subtle-toggle-btn ${_tsPeriodOffset === 0 ? 'active-chip' : ''}">Current</button>
<button type="button" onclick="_tsPeriodOffset++; renderTimesheetsView();" class="co-subtle-toggle-btn">Next →</button>
</div>
<div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
<button type="button" onclick="timesheetConfig.payCycle='biweekly'; _tsPeriodOffset=0; renderTimesheetsView();" class="co-subtle-toggle-btn ${timesheetConfig.payCycle === 'biweekly' ? 'active-chip' : ''}">Bi-Weekly</button>
<button type="button" onclick="timesheetConfig.payCycle='weekly'; _tsPeriodOffset=0; renderTimesheetsView();" class="co-subtle-toggle-btn ${timesheetConfig.payCycle === 'weekly' ? 'active-chip' : ''}">Weekly</button>
<button type="button" onclick="timesheetConfig.payCycle='custom'; renderTimesheetsView();" class="co-subtle-toggle-btn ${timesheetConfig.payCycle === 'custom' ? 'active-chip' : ''}">Custom</button>
</div>
${timesheetConfig.payCycle === 'custom' ? `<div style="width:100%; display:flex; align-items:center; gap:8px; padding-top:6px; border-top:1px solid var(--separator-color);">
<span style="font-size:11px; color:var(--text-muted); font-weight:700;">Range:</span>
<input type="date" value="${escapeCashOutHtml(period.startKey)}" onchange="_tsCustomStart=this.value; renderTimesheetsView();" class="notes-box" style="width:140px; min-height:32px; margin-bottom:0; padding:4px 8px; font-size:12px;">
<span>to</span>
<input type="date" value="${escapeCashOutHtml(period.endKey)}" onchange="_tsCustomEnd=this.value; renderTimesheetsView();" class="notes-box" style="width:140px; min-height:32px; margin-bottom:0; padding:4px 8px; font-size:12px;">
</div>` : ''}
</div>

<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(145px, 1fr)); gap:9px; margin-bottom:12px;">
<div class="history-card" style="margin-bottom:0; padding:10px 12px; border-left:3.5px solid var(--brand-teal);">
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Period Hours</div>
<div style="font-size:20px; font-weight:900; color:var(--text-main);">${totalFilteredHours.toFixed(2)} h</div>
<div style="font-size:10.5px; color:var(--text-muted);">${periodFiltered.length} shift(s)</div>
</div>
<div class="history-card" style="margin-bottom:0; padding:10px 12px; border-left:3.5px solid var(--green-zone); cursor:pointer;" onclick="_tsAdminSubTab='calculator'; renderTimesheetsView();">
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Est. Pay (${escapeCashOutHtml(activeStaffName)})</div>
<div style="font-size:20px; font-weight:900; color:var(--green-zone);">${fmtCad(calc.totalPay)}</div>
<div style="font-size:10.5px; color:var(--text-muted);">$${calc.rate.toFixed(2)}/hr · ${calc.vacPct}% vac</div>
</div>
<div class="history-card" style="margin-bottom:0; padding:10px 12px; border-left:3.5px solid ${openMissingCount > 0 ? 'var(--red-zone)' : (pendingCount > 0 ? 'var(--amber-zone)' : 'var(--brand-teal)')};">
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Needs Review</div>
<div style="font-size:20px; font-weight:900; color:${openMissingCount > 0 ? 'var(--red-zone)' : (pendingCount > 0 ? 'var(--amber-zone)' : 'var(--brand-teal)')};">${pendingCount + openMissingCount}</div>
<div style="font-size:10.5px; color:var(--text-muted);">${openMissingCount} open · ${editedCount} manual/edit</div>
</div>
</div>

<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(145px, 1fr)); gap:6px; margin-bottom:14px;">
<button type="button" class="co-adm-step-btn ${_tsAdminSubTab === 'shifts' ? 'active' : ''}" onclick="_tsAdminSubTab='shifts'; renderTimesheetsView();" style="padding:9px 10px;">
<span class="co-adm-step-circle">1</span>
<div style="min-width:0;"><div class="co-adm-step-title">Shifts &amp; Audit</div><div class="co-adm-step-desc">Auphan + manual</div></div>
</button>
<button type="button" class="co-adm-step-btn ${_tsAdminSubTab === 'weekly' ? 'active' : ''}" onclick="_tsAdminSubTab='weekly'; renderTimesheetsView();" style="padding:9px 10px;">
<span class="co-adm-step-circle">2</span>
<div style="min-width:0;"><div class="co-adm-step-title">Weekly Adjuster</div><div class="co-adm-step-desc">Drag bars &amp; ±15m</div></div>
</button>
<button type="button" class="co-adm-step-btn ${_tsAdminSubTab === 'calculator' ? 'active' : ''}" onclick="_tsAdminSubTab='calculator'; renderTimesheetsView();" style="padding:9px 10px;">
<span class="co-adm-step-circle">3</span>
<div style="min-width:0;"><div class="co-adm-step-title">Pay Calculator</div><div class="co-adm-step-desc">BC OT, stub &amp; lock</div></div>
</button>
<button type="button" class="co-adm-step-btn ${_tsAdminSubTab === 'rules' ? 'active' : ''}" onclick="_tsAdminSubTab='rules'; renderTimesheetsView();" style="padding:9px 10px;">
<span class="co-adm-step-circle">4</span>
<div style="min-width:0;"><div class="co-adm-step-title">Rates &amp; Paid</div><div class="co-adm-step-desc">Rules &amp; archive</div></div>
</button>
</div>
${tabBodyHtml}`;

} catch (tsErr) {
console.warn('Timesheets render fallback:', tsErr);
const stName = escapeCashOutHtml(currentLoggedInUser || 'Staff');
box.innerHTML = `<div class="levels-widget" style="max-width:100%; margin-top:0; border-left:4px solid var(--amber-zone); padding:14px;">
<div style="font-size:13px; font-weight:900; color:var(--amber-zone); margin-bottom:6px;">⏱ Timesheets &amp; Clock-In</div>
<div style="font-size:12px; color:var(--text-secondary); margin-bottom:10px;">Recovered from a render error (${escapeCashOutHtml(String(tsErr))}). Use quick actions below:</div>
<div style="display:flex; gap:8px; flex-wrap:wrap;">
<button type="button" onclick="tsClockInNow('${stName}')" class="btn btn-green" style="flex:none; padding:9px 15px; font-size:12px;">▶ Clock In Now</button>
<button type="button" onclick="tsOpenAddOrEditShiftModal(null, '${stName}')" class="btn btn-primary" style="flex:none; padding:9px 15px; font-size:12px;">＋ Add / Adjust Shift</button>
<button type="button" onclick="pullTimesheetsFromAuphanAPI(35, true)" class="btn btn-secondary" style="flex:none; padding:9px 15px; font-size:12px;">↻ Sync Auphan</button>
</div>
</div>`;
}
};
// =========================================================================
// J) v172 PHASE 1: SALES, LABOR % (HUB TIMESHEETS × HOURLY RATE) & COGS PULSE
//    Appears on Admin Command Center AND Cash-Outs Monthly Ledger
// =========================================================================
let _pnlHomePeriod = 'week'; // 'today' | 'week' | 'month'

function pnlGetRangeBounds(periodKey, explicitMonthStr) {
const todayKey = getLocalDateKey();
if (periodKey === 'today') {
return { startKey: todayKey, endKey: todayKey, label: 'Today (' + todayKey + ')' };
}
if (periodKey === 'week') {
const monKey = typeof tsGetMondayOfWeek === 'function' ? tsGetMondayOfWeek(todayKey) : getWeekStartDateKey();
return { startKey: monKey, endKey: todayKey, label: 'This Week (' + monKey + ' – ' + todayKey + ')' };
}
const mStr = explicitMonthStr || todayKey.slice(0, 7);
const p = mStr.split('-').map(Number);
const lastDayNum = (p.length === 2) ? new Date(p[0], p[1], 0).getDate() : 31;
const endKey = mStr + '-' + String(lastDayNum).padStart(2, '0');
return { startKey: mStr + '-01', endKey: endKey, label: 'Month (' + mStr + ')' };
}

function pnlComputeStoreMarginMetrics(startKey, endKey) {
const entries = (cashOutEntries || []).filter(e =>
e && e.dateKey && e.dateKey >= startKey && e.dateKey <= endKey && e.status !== 'Void'
);
const batches = (cashOutBankDeposits || []).filter(b =>
b && b.depositDate && b.depositDate >= startKey && b.depositDate <= endKey
);

let totalSales = 0;
let cashSales = 0;
let cardSales = 0;
let dailyCashExpenses = 0;
let dailyChefCashPayouts = 0;

entries.forEach(e => {
const c = typeof computeAdminCashOutVariances === 'function'
? computeAdminCashOutVariances(e)
: { cashPayments: Number(e.envelopeCash || 0), bankPaymentsAdjusted: Number(e.cardBatchTotal || 0), totalSalesCalc: Number(e.envelopeCash || 0) + Number(e.cardBatchTotal || 0), cashExpensesTotal: Number(e.paidOutsTotal || 0) };
totalSales += c.totalSalesCalc;
cashSales += c.cashPayments;
cardSales += c.bankPaymentsAdjusted;

const expList = typeof getEntryExpensesList === 'function' ? getEntryExpensesList(e) : [];
if (expList.length > 0) {
expList.forEach(r => {
const cat = typeof normalizeExpenseCategoryName === 'function' ? normalizeExpenseCategoryName(r.category) : String(r.category || '');
const amt = Math.max(0, Number(r.amount) || 0);
if (cat === 'CHEF Payroll (Cash)') {
dailyChefCashPayouts += amt;
} else {
dailyCashExpenses += amt;
}
});
} else {
dailyCashExpenses += c.cashExpensesTotal;
}
});

// Bi-weekly bank-run non-payroll payouts (keep Chef payroll separate so we never double-count against Timesheet labor!)
let batchNonPayrollPayouts = 0;
let batchChefCashPaid = 0;
batches.forEach(b => {
batchChefCashPaid += Math.max(0, Number(b.chefPayout) || 0);
(b.extraPayouts || []).forEach(r => {
const cat = typeof normalizeExpenseCategoryName === 'function' ? normalizeExpenseCategoryName(r.category) : String(r.category || '');
const amt = Math.max(0, Number(r.amount) || 0);
if (cat === 'CHEF Payroll (Cash)' || cat === 'Training / Payroll') {
batchChefCashPaid += amt;
} else {
batchNonPayrollPayouts += amt;
}
});
});

// Supplier deliveries received via Auphan in this date range (for food/supply COGS visibility)
let auphanReceivingSpend = 0;
let auphanReceivingCount = 0;
if (Array.isArray(auphanLastPulledReceiving)) {
auphanLastPulledReceiving.forEach(r => {
const dk = typeof extractAuphanReceiveDateKey === 'function'
? extractAuphanReceiveDateKey(r.receiveDate || '')
: String(r.receiveDate || '').slice(0, 10);
if (dk && dk >= startKey && dk <= endKey) {
const lineCost = Number(r.totalCost || 0) > 0
? Number(r.totalCost)
: (Number(r.unitCost || 0) * Number(r.qty || 0));
if (lineCost > 0) {
auphanReceivingSpend += lineCost;
auphanReceivingCount++;
}
}
});
}

// Hub Timesheets × Staff Hourly Rates (with BC OT & Vacation % from timesheetConfig!)
const shiftsInRange = (timesheetEntries || []).filter(t =>
t && !t.deleted && t.dateKey && t.dateKey >= startKey && t.dateKey <= endKey && t.clockIn && t.clockOut
);
const byStaff = {};
shiftsInRange.forEach(t => {
const s = String(t.staff || 'Staff').trim();
if (!byStaff[s]) byStaff[s] = [];
byStaff[s].push(t);
});

let laborCost = 0;
let totalLaborHours = 0;
const staffBreakdown = [];

Object.keys(byStaff).sort((a, b) => a.localeCompare(b)).forEach(staffName => {
const calc = typeof tsCalculatePayrollForEntries === 'function'
? tsCalculatePayrollForEntries(byStaff[staffName], staffName, 0, 0)
: { totalHours: 0, rate: tsGetStaffHourlyRate(staffName), totalPay: 0, baseGross: 0, vacationPay: 0 };
laborCost += calc.totalPay;
totalLaborHours += calc.totalHours;
staffBreakdown.push({
staff: staffName,
hours: Math.round(calc.totalHours * 100) / 100,
rate: calc.rate,
baseGross: calc.baseGross,
vacationPay: calc.vacationPay,
totalPay: calc.totalPay,
shifts: byStaff[staffName].length
});
});

// Include fixed monthly/bi-weekly salaried staff from Business Baseline if configured (e.g., salaried manager)
let fixedSalariedProrated = 0;
if (typeof businessBaseline === 'object' && businessBaseline && Array.isArray(businessBaseline.staffRates)) {
const daySpan = Math.max(1, Math.round((new Date(endKey + 'T12:00:00') - new Date(startKey + 'T12:00:00')) / 86400000) + 1);
businessBaseline.staffRates.forEach(sr => {
if (!sr || sr.payType === 'hourly') return;
const alreadyInTs = staffBreakdown.some(x => x.staff.toLowerCase() === String(sr.name || '').trim().toLowerCase());
if (alreadyInTs) return;
const rawRate = Math.max(0, Number(sr.rate) || 0);
if (rawRate <= 0) return;
const monthlyEq = sr.payType === 'biweekly' ? (rawRate * 2.1667) : rawRate;
const burden = 1 + (Math.max(0, Number(sr.burdenPct) || 0) / 100);
const prorated = Math.round(((monthlyEq * burden) / 30.4375) * daySpan * 100) / 100;
fixedSalariedProrated += prorated;
staffBreakdown.push({
staff: sr.name + ' (Salaried)',
hours: 0,
rate: 0,
baseGross: prorated,
vacationPay: 0,
totalPay: prorated,
shifts: 0
});
});
}
laborCost = Math.round((laborCost + fixedSalariedProrated) * 100) / 100;

const nonPayrollSpend = Math.round((dailyCashExpenses + batchNonPayrollPayouts + auphanReceivingSpend) * 100) / 100;
const primeCost = Math.round((laborCost + nonPayrollSpend) * 100) / 100;
const netAfterPrime = Math.round((totalSales - primeCost) * 100) / 100;

const laborPct = totalSales > 0 ? Math.round((laborCost / totalSales) * 1000) / 10 : 0;
const cogsPct = totalSales > 0 ? Math.round((nonPayrollSpend / totalSales) * 1000) / 10 : 0;
const primePct = totalSales > 0 ? Math.round((primeCost / totalSales) * 1000) / 10 : 0;

const targets = (typeof businessBaseline === 'object' && businessBaseline && businessBaseline.targets) ? businessBaseline.targets : {};
const targetLaborPct = Number(targets.targetLaborPct) > 0 ? Number(targets.targetLaborPct) : 30;
const targetFoodPct = Number(targets.targetFoodCostPct) > 0 ? Number(targets.targetFoodCostPct) : 30;

return {
startKey,
endKey,
daysLogged: entries.length,
totalSales: Math.round(totalSales * 100) / 100,
cashSales: Math.round(cashSales * 100) / 100,
cardSales: Math.round(cardSales * 100) / 100,
laborCost,
totalLaborHours: Math.round(totalLaborHours * 100) / 100,
laborPct,
targetLaborPct,
staffBreakdown,
dailyCashExpenses: Math.round(dailyCashExpenses * 100) / 100,
batchNonPayrollPayouts: Math.round(batchNonPayrollPayouts * 100) / 100,
auphanReceivingSpend: Math.round(auphanReceivingSpend * 100) / 100,
auphanReceivingCount,
nonPayrollSpend,
cogsPct,
targetFoodPct,
primeCost,
primePct,
netAfterPrime,
cashChefPaidLogged: Math.round((dailyChefCashPayouts + batchChefCashPaid) * 100) / 100
};
}

function buildStoreMarginPulseCardHtml(m, mode, periodControlsHtml) {
const laborCol = m.totalSales <= 0
? 'var(--text-muted)'
: (m.laborPct <= m.targetLaborPct ? 'var(--green-zone)' : (m.laborPct <= m.targetLaborPct + 5 ? 'var(--amber-zone)' : 'var(--red-zone)'));
const cogsCol = m.totalSales <= 0
? 'var(--text-muted)'
: (m.cogsPct <= m.targetFoodPct ? 'var(--green-zone)' : (m.cogsPct <= m.targetFoodPct + 5 ? 'var(--amber-zone)' : 'var(--red-zone)'));
const primeCol = m.totalSales <= 0
? 'var(--text-muted)'
: (m.primePct <= (m.targetLaborPct + m.targetFoodPct) ? 'var(--brand-teal)' : 'var(--amber-zone)');

const drawerId = 'pnl-staff-drawer-' + mode;
const staffRowsHtml = m.staffBreakdown.length === 0
? `<div style="font-size:11.5px; color:var(--text-muted); padding:6px 0;">No completed shifts in Timesheets for ${m.startKey} to ${m.endKey}. Sync Auphan clock-ins or log shifts in <strong>Timesheets &amp; Hours</strong>.</div>`
: m.staffBreakdown.map(s => `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:6px 8px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:8px; margin-bottom:5px; font-size:12px;">
<div>
<strong style="color:var(--text-main);">${escapeCashOutHtml(s.staff)}</strong>
${s.hours > 0 ? `<span style="color:var(--text-muted); margin-left:5px;">${s.hours.toFixed(2)} hrs × $${s.rate.toFixed(2)}/hr${s.vacationPay > 0 ? ' + vac' : ''} (${s.shifts} shifts)</span>` : ''}
</div>
<strong style="color:#38BDF8; font-variant-numeric:tabular-nums;">${fmtCad(s.totalPay)}</strong>
</div>`).join('');

const spendParts = [];
if (m.dailyCashExpenses > 0) spendParts.push(`Till receipts: ${fmtCad(m.dailyCashExpenses)}`);
if (m.batchNonPayrollPayouts > 0) spendParts.push(`Safe payouts: ${fmtCad(m.batchNonPayrollPayouts)}`);
if (m.auphanReceivingSpend > 0) spendParts.push(`Auphan invoices: ${fmtCad(m.auphanReceivingSpend)}`);
const spendSub = spendParts.length > 0 ? spendParts.join(' · ') : `Target ≤ ${m.targetFoodPct}%`;

return `<div class="levels-widget" style="max-width:100%; margin-top:0; margin-bottom:12px; border-left:4px solid var(--brand-teal); padding:12px 14px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
<div>
<div style="font-size:10.5px; font-weight:900; color:var(--brand-teal); text-transform:uppercase; letter-spacing:0.06em;">📊 Store Sales, Labor % &amp; Margin Pulse</div>
<div style="font-size:11.5px; color:var(--text-muted); margin-top:1px;">${escapeCashOutHtml(m.startKey)} → ${escapeCashOutHtml(m.endKey)} · Labor = Hub Timesheets × Hourly Rates</div>
</div>
${periodControlsHtml || ''}
</div>

<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(145px, 1fr)); gap:8px; margin-bottom:9px;">
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-left:3.5px solid var(--green-zone); border-radius:9px; padding:8px 10px;">
<div style="font-size:9.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Net Sales (${m.daysLogged}d)</div>
<div style="font-size:17px; font-weight:900; color:var(--green-zone); font-variant-numeric:tabular-nums;">${fmtCad(m.totalSales)}</div>
<div style="font-size:10px; color:var(--text-muted);">Cash ${fmtCad(m.cashSales)} · Card ${fmtCad(m.cardSales)}</div>
</div>

<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-left:3.5px solid ${laborCol}; border-radius:9px; padding:8px 10px; cursor:pointer;" onclick="const d=document.getElementById('${drawerId}'); if(d) d.style.display=d.style.display==='none'?'block':'none';">
<div style="display:flex; justify-content:space-between; align-items:center;">
<span style="font-size:9.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Hub Labor %</span>
<span style="font-size:10px; font-weight:800; color:${laborCol};">Target ≤${m.targetLaborPct}%</span>
</div>
<div style="font-size:17px; font-weight:900; color:${laborCol}; font-variant-numeric:tabular-nums;">${m.totalSales > 0 ? m.laborPct.toFixed(1) + '%' : fmtCad(m.laborCost)}</div>
<div style="font-size:10px; color:var(--text-muted);">${fmtCad(m.laborCost)} (${m.totalLaborHours.toFixed(1)}h) ▾</div>
</div>

<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-left:3.5px solid ${cogsCol}; border-radius:9px; padding:8px 10px;">
<div style="display:flex; justify-content:space-between; align-items:center;">
<span style="font-size:9.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Food &amp; Supply Spend</span>
<span style="font-size:10px; font-weight:800; color:${cogsCol};">${m.totalSales > 0 ? m.cogsPct.toFixed(1) + '%' : ''}</span>
</div>
<div style="font-size:17px; font-weight:900; color:var(--amber-zone); font-variant-numeric:tabular-nums;">${fmtCad(m.nonPayrollSpend)}</div>
<div style="font-size:10px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeCashOutHtml(spendSub)}</div>
</div>

<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-left:3.5px solid ${primeCol}; border-radius:9px; padding:8px 10px;">
<div style="display:flex; justify-content:space-between; align-items:center;">
<span style="font-size:9.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Net After Labor &amp; Spend</span>
<span style="font-size:10px; font-weight:800; color:${primeCol};">${m.totalSales > 0 ? 'Prime ' + m.primePct.toFixed(1) + '%' : ''}</span>
</div>
<div style="font-size:17px; font-weight:900; color:${m.netAfterPrime >= 0 ? 'var(--brand-teal)' : 'var(--red-zone)'}; font-variant-numeric:tabular-nums;">${fmtCad(m.netAfterPrime)}</div>
<div style="font-size:10px; color:var(--text-muted);">Before rent &amp; fixed bills</div>
</div>
</div>

<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
<button type="button" onclick="const d=document.getElementById('${drawerId}'); if(d) d.style.display=d.style.display==='none'?'block':'none';" class="co-subtle-toggle-btn" style="padding:4px 9px; font-size:10.5px;">
👷 Staff Labor Breakdown (${m.staffBreakdown.length}) ▾
</button>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="switchView('timesheets')" class="co-subtle-toggle-btn" style="padding:4px 9px; font-size:10.5px; border-color:#38BDF8; color:#38BDF8;">⏱ Timesheets &amp; Rates ➔</button>
${mode === 'home' ? `<button type="button" onclick="switchView('cashout'); setTimeout(()=>setAdminCashOutSubTab('ledger'), 40);" class="co-subtle-toggle-btn" style="padding:4px 9px; font-size:10.5px;">Monthly Ledger ➔</button>` : ''}
</div>
</div>

<div id="${drawerId}" style="display:none; margin-top:8px; padding-top:8px; border-top:1px solid var(--separator-color);">
${staffRowsHtml}
</div>
</div>`;
}

function setPnlHomePeriod(pKey) {
_pnlHomePeriod = pKey || 'week';
renderAdminHomePnlPulse();
}

function renderAdminHomePnlPulse() {
const slot = document.getElementById('admin-pnl-pulse-home-slot');
if (!slot) return;
if (!isAdminUser(currentLoggedInUser) || currentAdminWorkspaceMode !== 'admin') {
slot.style.display = 'none';
return;
}
slot.style.display = 'block';
const bounds = pnlGetRangeBounds(_pnlHomePeriod);
const metrics = pnlComputeStoreMarginMetrics(bounds.startKey, bounds.endKey);
const controls = `<div style="display:flex; gap:4px; flex-wrap:wrap;">
<button type="button" class="co-subtle-toggle-btn ${_pnlHomePeriod === 'today' ? 'active-chip' : ''}" onclick="setPnlHomePeriod('today')">Today</button>
<button type="button" class="co-subtle-toggle-btn ${_pnlHomePeriod === 'week' ? 'active-chip' : ''}" onclick="setPnlHomePeriod('week')">This Week</button>
<button type="button" class="co-subtle-toggle-btn ${_pnlHomePeriod === 'month' ? 'active-chip' : ''}" onclick="setPnlHomePeriod('month')">Month-to-Date</button>
</div>`;
slot.innerHTML = buildStoreMarginPulseCardHtml(metrics, 'home', controls);
}

function renderMonthlyLedgerPnlPulse() {
const slot = document.getElementById('co-ledger-pnl-pulse-slot');
if (!slot) return;
const mStr = cashOutLedgerMonth || getLocalDateKey().slice(0, 7);
const bounds = pnlGetRangeBounds('month', mStr);
const metrics = pnlComputeStoreMarginMetrics(bounds.startKey, bounds.endKey);
const badge = `<span style="font-size:11px; font-weight:800; color:var(--brand-teal); background:rgba(32,227,178,0.12); border:1px solid rgba(32,227,178,0.4); padding:3px 9px; border-radius:999px;">${escapeCashOutHtml(mStr)} Full Month</span>`;
slot.innerHTML = buildStoreMarginPulseCardHtml(metrics, 'ledger', badge);
}

// Wrap renderAdminCommandCenter & renderAdminMonthlyLedgerWorkspace so both stay live
if (typeof renderAdminCommandCenter === 'function' && !renderAdminCommandCenter._v172PnlWrapped) {
const _origCC171 = renderAdminCommandCenter;
renderAdminCommandCenter = function() {
const r = _origCC171.apply(this, arguments);
renderAdminHomePnlPulse();
return r;
};
renderAdminCommandCenter._v172PnlWrapped = true;
}

if (typeof renderAdminMonthlyLedgerWorkspace === 'function' && !renderAdminMonthlyLedgerWorkspace._v172PnlWrapped) {
const _origML171 = renderAdminMonthlyLedgerWorkspace;
renderAdminMonthlyLedgerWorkspace = function() {
const r = _origML171.apply(this, arguments);
renderMonthlyLedgerPnlPulse();
return r;
};
renderAdminMonthlyLedgerWorkspace._v172PnlWrapped = true;
}

// Upgrade Ask Sombreros AI quick chip & local answering so Labor % & Margin questions work instantly!
const _origQuickChip171 = answerQuickOperationalChipLocally;
answerQuickOperationalChipLocally = function(chipKey) {
if (chipKey === 'labor_margin_week') {
const b = pnlGetRangeBounds('week');
const m = pnlComputeStoreMarginMetrics(b.startKey, b.endKey);
const staffLines = m.staffBreakdown.map(s => `• ${s.staff}: ${s.hours.toFixed(2)}h × $${s.rate.toFixed(2)}/hr = $${s.totalPay.toFixed(2)}`);
return {
q: 'What is our Labor % and margin this week?',
a: `This Week (${m.startKey} to ${m.endKey}):\n• Net Sales: $${m.totalSales.toFixed(2)} CAD (${m.daysLogged}d logged)\n• Hub Labor Cost: $${m.laborCost.toFixed(2)} (${m.totalLaborHours.toFixed(2)} hrs) → Labor %: ${m.totalSales > 0 ? m.laborPct.toFixed(1) + '%' : 'N/A'} (Target ≤ ${m.targetLaborPct}%)\n• Food & Supply Spend: $${m.nonPayrollSpend.toFixed(2)} (${m.totalSales > 0 ? m.cogsPct.toFixed(1) + '%' : 'N/A'})\n• Net After Labor & Spend: $${m.netAfterPrime.toFixed(2)} CAD\n${staffLines.length ? '\nStaff Breakdown:\n' + staffLines.join('\n') : ''}`,
tag: '⚡ Live Hub Timesheets × Sales'
};
}
return _origQuickChip171(chipKey);
};

const _origGeminiCard171 = renderAdminAskGeminiHomeCard;
renderAdminAskGeminiHomeCard = function() {
_origGeminiCard171();
const box = document.getElementById('admin-ask-gemini-home-box');
if (!box) return;
const chipRow = box.querySelector('div[style*="flex-wrap:wrap;"]:last-of-type');
if (chipRow && !chipRow.querySelector('[data-labor-chip]')) {
const btn = document.createElement('button');
btn.type = 'button';
btn.className = 'ask-gemini-chip';
btn.setAttribute('data-labor-chip', '1');
btn.innerText = '📊 Labor % & Margin';
btn.onclick = () => runAskGeminiQuickChip('labor_margin_week');
chipRow.appendChild(btn);
}
};


// =========================================================================
// K) v178 KITCHEN ORDER SCHEDULED DELIVERY DATE PICKER (CHEF OSCAR)
//    - Never blocks ordering on any day (Chef can place requests 7 days/wk)
//    - Scheduled delivery calendar enforces supplier windows:
//        * Meats (Butcher): Mon–Sat (Sunday blocked)
//        * Veggies & Pantry (FreshPoint): Mon–Fri (Sat & Sun blocked)
//    - Shows clear "📅 For [Date]" / "📅 NEXT WEEK" pills on Admin Orders & Emails
// =========================================================================
var _kitchenDeliveryDraft = {
mode: 'asap',       // 'asap' | 'scheduled'
splitByDept: false, // when order has both Meats & Veggies, allow separate dates
sharedDate: '',     // YYYY-MM-DD (valid Mon–Fri when both, or Mon–Sat if meats-only)
meatDate: '',       // YYYY-MM-DD (Mon–Sat)
veggieDate: ''      // YYYY-MM-DD (Mon–Fri)
};

function ksParseDateKeyLocal(dateKey) {
const p = String(dateKey || '').split('-').map(Number);
if (p.length !== 3 || p.some(isNaN)) return null;
const dt = new Date(p[0], p[1] - 1, p[2], 12, 0, 0);
return isNaN(dt.getTime()) ? null : dt;
}

function ksDateObjToKey(dt) {
return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function ksAddDays(dateKey, deltaDays) {
const dt = ksParseDateKeyLocal(dateKey) || new Date();
dt.setHours(12, 0, 0, 0);
dt.setDate(dt.getDate() + Number(deltaDays || 0));
return ksDateObjToKey(dt);
}

function ksGetMondayOf(dateKey) {
const dt = ksParseDateKeyLocal(dateKey) || new Date();
const dow = dt.getDay(); // 0=Sun, 1=Mon
const diff = dow === 0 ? -6 : (1 - dow);
dt.setDate(dt.getDate() + diff);
return ksDateObjToKey(dt);
}

function ksIsValidDeliveryDate(dateKey, kind) {
const dt = ksParseDateKeyLocal(dateKey);
if (!dt) return false;
const todayKey = (typeof getLocalDateKey === 'function') ? getLocalDateKey() : ksDateObjToKey(new Date());
if (dateKey < todayKey) return false;
const dow = dt.getDay(); // 0=Sun, 1=Mon ... 6=Sat
if (kind === 'meats') {
return dow >= 1 && dow <= 6; // Mon–Sat (Sun blocked)
}
return dow >= 1 && dow <= 5; // Veggies / Both: Mon–Fri (Sat & Sun blocked)
}

function ksGetNextValidDeliveryDate(fromDateKey, kind, includeStartDate = false) {
const base = fromDateKey || ((typeof getLocalDateKey === 'function') ? getLocalDateKey() : ksDateObjToKey(new Date()));
let cursor = includeStartDate ? base : ksAddDays(base, 1);
for (let i = 0; i < 14; i++) {
if (ksIsValidDeliveryDate(cursor, kind)) return cursor;
cursor = ksAddDays(cursor, 1);
}
return cursor;
}

function ksFormatDeliveryDateShort(dateKey, forceEn = false) {
const dt = ksParseDateKeyLocal(dateKey);
if (!dt) return String(dateKey || '');
const loc = (!forceEn && typeof currentLang !== 'undefined' && currentLang === 'es') ? 'es-MX' : 'en-US';
return dt.toLocaleDateString(loc, { weekday: 'short', month: 'short', day: 'numeric' });
}

function ksFormatDeliveryDateLong(dateKey) {
const dt = ksParseDateKeyLocal(dateKey);
if (!dt) return String(dateKey || '');
return dt.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

function ksIsNextWeekOrLater(dateKey) {
if (!dateKey) return false;
const todayKey = (typeof getLocalDateKey === 'function') ? getLocalDateKey() : ksDateObjToKey(new Date());
const thisMon = ksGetMondayOf(todayKey);
const nextMon = ksAddDays(thisMon, 7);
return dateKey >= nextMon;
}

function ksBuildDeliveryDatePillHtml(dateKeysArr) {
const dates = Array.from(new Set((Array.isArray(dateKeysArr) ? dateKeysArr : []).map(x => String(x || '').trim()).filter(Boolean))).sort();
if (dates.length === 0) return '';
return dates.map(dk => {
const isNextWk = ksIsNextWeekOrLater(dk);
const lbl = ksFormatDeliveryDateShort(dk, true);
if (isNextWk) {
return `<span title="Scheduled for future week — do not order for tomorrow!" style="display:inline-flex; align-items:center; gap:4px; font-size:10px; font-weight:900; color:#EDE9FE; background:rgba(124,58,237,0.88); border:1px solid #A78BFA; padding:1px 7px; border-radius:999px; letter-spacing:0.02em;">📅 NEXT WEEK: ${escapeCashOutHtml(lbl)}</span>`;
}
return `<span title="Chef requested delivery on ${escapeCashOutHtml(lbl)}" style="display:inline-flex; align-items:center; gap:4px; font-size:10px; font-weight:800; color:var(--brand-teal); background:rgba(32,227,178,0.14); border:1px solid rgba(32,227,178,0.45); padding:1px 7px; border-radius:999px;">📅 For ${escapeCashOutHtml(lbl)}</span>`;
}).join(' ');
}

function ksDetectReviewOrderContents() {
let hasMeats = false;
let hasVeggies = false;
const inspectKey = (k) => {
if (!k) return;
const sec = (typeof classifyCombinedOrderSection === 'function') ? classifyCombinedOrderSection(k, 'Kitchen Order') : 'veggies';
if (sec === 'meats') hasMeats = true;
else hasVeggies = true;
};
if (typeof activeOrderMeats === 'object' && activeOrderMeats) {
Object.keys(activeOrderMeats).forEach(k => { if (Number(activeOrderMeats[k] && activeOrderMeats[k].qty) > 0) inspectKey(k); });
}
if (typeof activeAutoVeggies === 'object' && activeAutoVeggies) {
Object.keys(activeAutoVeggies).forEach(k => { if (Number(activeAutoVeggies[k] && activeAutoVeggies[k].qty) > 0) inspectKey(k); });
}
if (typeof activeManualVeggies === 'object' && activeManualVeggies) {
Object.keys(activeManualVeggies).forEach(k => { if (Number(activeManualVeggies[k] && activeManualVeggies[k].qty) > 0) inspectKey(k); });
}
if (!hasMeats && !hasVeggies) {
hasMeats = true;
hasVeggies = true;
}
return { hasMeats, hasVeggies };
}

function ksResetDeliveryDraftForReview() {
const todayKey = (typeof getLocalDateKey === 'function') ? getLocalDateKey() : ksDateObjToKey(new Date());
const contents = ksDetectReviewOrderContents();
const singleKind = (contents.hasMeats && !contents.hasVeggies) ? 'meats' : 'veggies';
_kitchenDeliveryDraft = {
mode: 'asap',
splitByDept: false,
sharedDate: ksGetNextValidDeliveryDate(todayKey, singleKind, false),
meatDate: ksGetNextValidDeliveryDate(todayKey, 'meats', false),
veggieDate: ksGetNextValidDeliveryDate(todayKey, 'veggies', false)
};
}

function ksSetDeliveryMode(mode) {
_kitchenDeliveryDraft.mode = (mode === 'scheduled') ? 'scheduled' : 'asap';
if (_kitchenDeliveryDraft.mode === 'scheduled') {
const todayKey = (typeof getLocalDateKey === 'function') ? getLocalDateKey() : ksDateObjToKey(new Date());
const contents = ksDetectReviewOrderContents();
const singleKind = (contents.hasMeats && !contents.hasVeggies) ? 'meats' : 'veggies';
if (!ksIsValidDeliveryDate(_kitchenDeliveryDraft.sharedDate, singleKind)) {
_kitchenDeliveryDraft.sharedDate = ksGetNextValidDeliveryDate(todayKey, singleKind, false);
}
if (!ksIsValidDeliveryDate(_kitchenDeliveryDraft.meatDate, 'meats')) {
_kitchenDeliveryDraft.meatDate = ksGetNextValidDeliveryDate(todayKey, 'meats', false);
}
if (!ksIsValidDeliveryDate(_kitchenDeliveryDraft.veggieDate, 'veggies')) {
_kitchenDeliveryDraft.veggieDate = ksGetNextValidDeliveryDate(todayKey, 'veggies', false);
}
}
ksRenderReviewDeliveryScheduler();
}

function ksToggleSplitDeliveryDates(checked) {
_kitchenDeliveryDraft.splitByDept = Boolean(checked);
if (_kitchenDeliveryDraft.splitByDept) {
const todayKey = (typeof getLocalDateKey === 'function') ? getLocalDateKey() : ksDateObjToKey(new Date());
if (!ksIsValidDeliveryDate(_kitchenDeliveryDraft.meatDate, 'meats')) {
_kitchenDeliveryDraft.meatDate = ksGetNextValidDeliveryDate(todayKey, 'meats', false);
}
if (!ksIsValidDeliveryDate(_kitchenDeliveryDraft.veggieDate, 'veggies')) {
_kitchenDeliveryDraft.veggieDate = ksGetNextValidDeliveryDate(todayKey, 'veggies', false);
}
}
ksRenderReviewDeliveryScheduler();
}

function ksPickDeliveryDate(targetField, rawDateKey, kind) {
const isEs = (typeof currentLang !== 'undefined' && currentLang === 'es');
const todayKey = (typeof getLocalDateKey === 'function') ? getLocalDateKey() : ksDateObjToKey(new Date());
let chosen = String(rawDateKey || '').trim();
if (!chosen) return;
if (chosen < todayKey) {
chosen = ksGetNextValidDeliveryDate(todayKey, kind, true);
}
if (!ksIsValidDeliveryDate(chosen, kind)) {
const snapped = ksGetNextValidDeliveryDate(chosen, kind, false);
const ruleMsg = (kind === 'meats')
? (isEs ? 'Carnes solo entregan Lun–Sáb (Domingo bloqueado).' : 'Meats deliver Mon–Sat only (Sunday is blocked).')
: (isEs ? 'Verduras solo entregan Lun–Vie (Sáb y Dom bloqueados).' : 'Veggies deliver Mon–Fri only (Saturday & Sunday are blocked).');
if (typeof showTopToast === 'function') {
showTopToast({
title: isEs ? '📅 Día de Entrega No Disponible' : '📅 Delivery Day Unavailable',
message: `${ruleMsg} ${isEs ? 'Ajustado a' : 'Moved to'} ${ksFormatDeliveryDateShort(snapped)}.`,
variant: 'amber',
durationMs: 3600
});
}
chosen = snapped;
}
_kitchenDeliveryDraft.mode = 'scheduled';
_kitchenDeliveryDraft[targetField] = chosen;
ksRenderReviewDeliveryScheduler();
}

function ksBuildWeekGridHtml(targetField, selectedDate, kind, titleHtml) {
const isEs = (typeof currentLang !== 'undefined' && currentLang === 'es');
const todayKey = (typeof getLocalDateKey === 'function') ? getLocalDateKey() : ksDateObjToKey(new Date());
const thisMon = ksGetMondayOf(todayKey);
const nextMon = ksAddDays(thisMon, 7);
const dows = isEs ? ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monthsEn = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const monthsEs = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
const mArr = isEs ? monthsEs : monthsEn;

const renderWeekRow = (monKey, weekLabel) => {
const cells = [];
for (let i = 0; i < 7; i++) {
const dk = ksAddDays(monKey, i);
const dt = ksParseDateKeyLocal(dk);
const isPast = dk < todayKey;
const isToday = dk === todayKey;
const dow = dt ? dt.getDay() : 0;
const isBlockedWeekend = (kind === 'meats') ? (dow === 0) : (dow === 0 || dow === 6);
const valid = !isPast && !isBlockedWeekend;
const isSel = valid && dk === selectedDate;
const dayNum = dt ? `${mArr[dt.getMonth()]} ${dt.getDate()}` : dk.slice(5);
const blockedSub = dow === 0
? (isEs ? 'Cerrado' : 'Off')
: (kind === 'meats' ? dayNum : (isEs ? 'Sin Verd.' : 'No Veg'));

const bg = isSel
? 'background:var(--green-zone); color:#0B1220; border:1.5px solid var(--green-zone); font-weight:900;'
: (isBlockedWeekend
? 'background:rgba(239,68,68,0.06); color:var(--text-muted); border:1px dashed rgba(239,68,68,0.32); opacity:0.52; cursor:not-allowed;'
: (isPast
? 'background:var(--bg-dark); color:var(--text-muted); border:1px solid var(--card-border); opacity:0.35; cursor:not-allowed;'
: 'background:var(--bg-dark); color:var(--text-main); border:1px solid var(--card-border); cursor:pointer;'));

cells.push(`<button type="button" ${!valid ? 'disabled' : `onclick="ksPickDeliveryDate('${targetField}', '${dk}', '${kind}')"`} style="display:flex; flex-direction:column; align-items:center; justify-content:center; padding:6px 2px; border-radius:8px; min-height:46px; ${bg}">
<span style="font-size:10px; font-weight:800; opacity:${isSel ? '0.9' : '0.78'};">${dows[i]}${isToday && valid ? '•' : ''}</span>
<span style="font-size:10.5px; font-weight:${isSel ? '900' : '700'}; margin-top:2px; ${isBlockedWeekend ? 'text-decoration:line-through;' : ''}">${isBlockedWeekend ? blockedSub : dayNum}</span>
</button>`);
}
return `<div style="margin-bottom:8px;">
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.05em; margin-bottom:4px;">${weekLabel}</div>
<div style="display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:4px;">${cells.join('')}</div>
</div>`;
};

const showThisWeek = [0,1,2,3,4,5,6].some(i => ksIsValidDeliveryDate(ksAddDays(thisMon, i), kind));
return `<div style="background:var(--bg-layer-2); border:1px solid var(--card-border); border-radius:10px; padding:10px 11px; margin-top:8px;">
${titleHtml ? `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:7px;">${titleHtml}</div>` : ''}
${showThisWeek ? renderWeekRow(thisMon, isEs ? 'Esta Semana' : 'This Week') : ''}
${renderWeekRow(nextMon, isEs ? 'Próxima Semana' : 'Next Week')}
<div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-top:6px; padding-top:7px; border-top:1px solid var(--separator-color);">
<span style="font-size:11px; color:var(--text-muted);">${isEs ? '¿Otra fecha más adelante?' : 'Need a further-out date?'}</span>
<input type="date" min="${todayKey}" value="${escapeCashOutHtml(selectedDate || '')}" onchange="ksPickDeliveryDate('${targetField}', this.value, '${kind}')" style="background:var(--bg-dark); color:var(--text-main); border:1px solid var(--card-border); border-radius:8px; padding:5px 8px; font-size:12px; font-weight:700;">
</div>
</div>`;
}

function ksGetActiveDeliverySummaryText() {
if (_kitchenDeliveryDraft.mode !== 'scheduled') return '';
const contents = ksDetectReviewOrderContents();
if (contents.hasMeats && contents.hasVeggies && _kitchenDeliveryDraft.splitByDept) {
const mLbl = ksFormatDeliveryDateShort(_kitchenDeliveryDraft.meatDate, true);
const vLbl = ksFormatDeliveryDateShort(_kitchenDeliveryDraft.veggieDate, true);
return `Meats: ${mLbl} | Veggies: ${vLbl}`;
}
const dk = (contents.hasMeats && !contents.hasVeggies) ? _kitchenDeliveryDraft.sharedDate : _kitchenDeliveryDraft.sharedDate;
return dk ? ksFormatDeliveryDateShort(dk, true) : '';
}

function ksRenderReviewDeliveryScheduler() {
const reviewView = document.getElementById('view-review');
const notesEl = document.getElementById('kitchen-order-notes');
if (!reviewView || !notesEl) return;

let box = document.getElementById('kitchen-delivery-scheduler-box');
if (!box) {
box = document.createElement('div');
box.id = 'kitchen-delivery-scheduler-box';
box.style.marginTop = '14px';
const notesHeader = notesEl.previousElementSibling;
if (notesHeader && notesHeader.classList.contains('section-title')) {
reviewView.insertBefore(box, notesHeader);
} else {
reviewView.insertBefore(box, notesEl);
}
}

const isEs = (typeof currentLang !== 'undefined' && currentLang === 'es');
const isLocalBuy = Boolean(document.getElementById('review-local-buy-toggle')?.checked);
const contents = ksDetectReviewOrderContents();
const todayKey = (typeof getLocalDateKey === 'function') ? getLocalDateKey() : ksDateObjToKey(new Date());
const singleKind = (contents.hasMeats && !contents.hasVeggies) ? 'meats' : 'veggies';

if (isLocalBuy) {
box.innerHTML = `<div style="background:var(--card-bg); border:1px solid var(--card-border); border-left:3.5px solid #38BDF8; border-radius:12px; padding:10px 14px; font-size:12px; color:var(--text-muted);">
📅 ${isEs ? 'Compra Local activada — no hace falta programar fecha de entrega con proveedor.' : 'Local Buy / Self Pickup is ON — supplier delivery date scheduling is skipped.'}
</div>`;
return;
}

const asapMeat = ksGetNextValidDeliveryDate(todayKey, 'meats', false);
const asapVeg = ksGetNextValidDeliveryDate(todayKey, 'veggies', false);
const asapHint = (contents.hasMeats && contents.hasVeggies && asapMeat !== asapVeg)
? `${isEs ? 'Carnes' : 'Meats'}: ${ksFormatDeliveryDateShort(asapMeat)} · ${isEs ? 'Verduras' : 'Veggies'}: ${ksFormatDeliveryDateShort(asapVeg)}`
: ksFormatDeliveryDateShort(contents.hasMeats && !contents.hasVeggies ? asapMeat : asapVeg);

const isSched = _kitchenDeliveryDraft.mode === 'scheduled';
let pickerBodyHtml = '';
if (isSched) {
const splitToggleHtml = (contents.hasMeats && contents.hasVeggies)
? `<label style="display:flex; align-items:center; gap:8px; margin-top:10px; font-size:12px; color:var(--text-secondary); cursor:pointer;">
<input type="checkbox" ${_kitchenDeliveryDraft.splitByDept ? 'checked' : ''} onchange="ksToggleSplitDeliveryDates(this.checked)" style="width:16px; height:16px; accent-color:var(--brand-teal);">
<span>${isEs ? 'Elegir días diferentes para Carnes (Lun–Sáb) y Verduras (Lun–Vie)' : 'Pick separate dates for Meats (Mon–Sat) & Veggies (Mon–Fri)'}</span>
</label>`
: '';

if (contents.hasMeats && contents.hasVeggies && _kitchenDeliveryDraft.splitByDept) {
pickerBodyHtml = splitToggleHtml
+ ksBuildWeekGridHtml('meatDate', _kitchenDeliveryDraft.meatDate, 'meats', `<span style="font-size:12px; font-weight:900; color:var(--brand-red);">🥩 ${isEs ? 'Entrega de Carnes (Lun–Sáb)' : 'Meats Delivery Date (Mon–Sat)'}</span><span style="font-size:11px; font-weight:800; color:var(--green-zone);">${escapeCashOutHtml(ksFormatDeliveryDateShort(_kitchenDeliveryDraft.meatDate))}</span>`)
+ ksBuildWeekGridHtml('veggieDate', _kitchenDeliveryDraft.veggieDate, 'veggies', `<span style="font-size:12px; font-weight:900; color:var(--green-zone);">🥬 ${isEs ? 'Entrega de Verduras y Despensa (Lun–Vie)' : 'Veggies & Pantry Delivery Date (Mon–Fri)'}</span><span style="font-size:11px; font-weight:800; color:var(--green-zone);">${escapeCashOutHtml(ksFormatDeliveryDateShort(_kitchenDeliveryDraft.veggieDate))}</span>`);
} else {
const ruleLbl = singleKind === 'meats'
? (isEs ? '🥩 Carnes: Lun–Sáb (Domingo cerrado)' : '🥩 Meats window: Mon–Sat (Sun blocked)')
: (isEs ? '🥬 Verduras / Mixto: Lun–Vie (Sáb y Dom bloqueados)' : '🥬 Veggies / Mixed window: Mon–Fri (Sat & Sun blocked)');
pickerBodyHtml = splitToggleHtml
+ ksBuildWeekGridHtml('sharedDate', _kitchenDeliveryDraft.sharedDate, singleKind, `<span style="font-size:11.5px; font-weight:800; color:var(--brand-teal);">${ruleLbl}</span><span style="font-size:11.5px; font-weight:900; color:var(--green-zone);">✓ ${escapeCashOutHtml(ksFormatDeliveryDateShort(_kitchenDeliveryDraft.sharedDate))}</span>`);
}
}

const activeSummary = isSched ? ksGetActiveDeliverySummaryText() : '';
box.innerHTML = `<div style="background:var(--card-bg); border:1px solid ${isSched ? '#A78BFA' : 'var(--card-border)'}; border-left:4px solid ${isSched ? '#A78BFA' : 'var(--brand-teal)'}; border-radius:12px; padding:13px 14px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:9px;">
<div>
<div style="font-size:13px; font-weight:900; color:var(--text-main);">📅 ${isEs ? '¿Cuándo necesitas esta entrega?' : 'When Do You Need This Delivered?'}</div>
<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">${isEs ? 'Puedes enviar tu pedido hoy, pero elige el día exacto de entrega (Verduras Lun–Vie · Carnes Lun–Sáb).' : 'You can submit anytime — schedule it for next week or a future date (Veggies Mon–Fri · Meats Mon–Sat).'}</div>
</div>
${isSched && activeSummary ? `<span style="font-size:11px; font-weight:900; color:#EDE9FE; background:rgba(124,58,237,0.88); padding:3px 10px; border-radius:999px;">📅 ${escapeCashOutHtml(activeSummary)}</span>` : ''}
</div>
<div class="mode-switcher-bar" style="margin-bottom:0;">
<button type="button" class="mode-switch-btn ${!isSched ? 'active-count' : ''}" onclick="ksSetDeliveryMode('asap')">⚡ ${isEs ? 'Lo Antes Posible' : 'ASAP / Next Delivery'} <span style="font-size:10px; opacity:0.8;">(${escapeCashOutHtml(asapHint)})</span></button>
<button type="button" class="mode-switch-btn ${isSched ? 'active-order' : ''}" onclick="ksSetDeliveryMode('scheduled')">📅 ${isEs ? 'Programar Fecha Futura' : 'Schedule Future Date'}</button>
</div>
${pickerBodyHtml}
</div>`;
}

(function initKitchenDeliverySchedulerV178Hooks() {
// 1. Hook compileFinalList so entering Review resets & renders the delivery picker
if (typeof compileFinalList === 'function' && !compileFinalList._v178DelivWrapped) {
const _origCompile = compileFinalList;
compileFinalList = function() {
const res = _origCompile.apply(this, arguments);
ksResetDeliveryDraftForReview();
ksRenderReviewDeliveryScheduler();
const lbToggle = document.getElementById('review-local-buy-toggle');
if (lbToggle && !lbToggle._v178Bound) {
lbToggle.addEventListener('change', () => ksRenderReviewDeliveryScheduler());
lbToggle._v178Bound = true;
}
return res;
};
compileFinalList._v178DelivWrapped = true;
}

// 2. Also hook switchView('review') in case navigated directly
if (typeof switchView === 'function' && !switchView._v178DelivWrapped) {
const _origSw = switchView;
switchView = function(viewName) {
const res = _origSw.apply(this, arguments);
if (viewName === 'review') {
if (!document.getElementById('kitchen-delivery-scheduler-box')) {
ksResetDeliveryDraftForReview();
}
ksRenderReviewDeliveryScheduler();
}
return res;
};
switchView._v178DelivWrapped = true;
}

// 3. Hook submitFinalOrder to stamp requestedDeliveryDate onto notes, session, and each item
if (typeof submitFinalOrder === 'function' && !submitFinalOrder._v178DelivWrapped) {
const _origSubmitFinal = submitFinalOrder;
submitFinalOrder = function() {
const isLocalBuy = Boolean(document.getElementById('review-local-buy-toggle')?.checked);
const isPractice = Boolean((typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) || (typeof trainingModeEnabled !== 'undefined' && trainingModeEnabled));
const isScheduled = !isLocalBuy && _kitchenDeliveryDraft && _kitchenDeliveryDraft.mode === 'scheduled';
let stampedSchedule = null;

if (isScheduled && !isPractice) {
const contents = ksDetectReviewOrderContents();
const todayKey = (typeof getLocalDateKey === 'function') ? getLocalDateKey() : ksDateObjToKey(new Date());
let mDate = '';
let vDate = '';
if (contents.hasMeats && contents.hasVeggies && _kitchenDeliveryDraft.splitByDept) {
mDate = ksIsValidDeliveryDate(_kitchenDeliveryDraft.meatDate, 'meats') ? _kitchenDeliveryDraft.meatDate : ksGetNextValidDeliveryDate(todayKey, 'meats', false);
vDate = ksIsValidDeliveryDate(_kitchenDeliveryDraft.veggieDate, 'veggies') ? _kitchenDeliveryDraft.veggieDate : ksGetNextValidDeliveryDate(todayKey, 'veggies', false);
} else {
const singleKind = (contents.hasMeats && !contents.hasVeggies) ? 'meats' : 'veggies';
const sDate = ksIsValidDeliveryDate(_kitchenDeliveryDraft.sharedDate, singleKind) ? _kitchenDeliveryDraft.sharedDate : ksGetNextValidDeliveryDate(todayKey, singleKind, false);
mDate = sDate;
vDate = sDate;
}
const summaryTxt = (mDate && vDate && mDate !== vDate)
? `Meats ${ksFormatDeliveryDateShort(mDate, true)} | Veggies ${ksFormatDeliveryDateShort(vDate, true)}`
: ksFormatDeliveryDateShort(mDate || vDate, true);
stampedSchedule = {
mode: 'scheduled',
splitByDept: Boolean(_kitchenDeliveryDraft.splitByDept),
sharedDate: mDate === vDate ? mDate : '',
meatDate: mDate,
veggieDate: vDate,
summaryText: summaryTxt
};

const notesEl = document.getElementById('kitchen-order-notes');
if (notesEl) {
const curTxt = String(notesEl.value || '').trim();
const tag = `[DELIVERY SCHEDULED: ${summaryTxt}]`;
if (!curTxt.includes('[DELIVERY SCHEDULED:')) {
notesEl.value = curTxt ? `${tag} ${curTxt}` : tag;
}
}
}

const prevLen = Array.isArray(sessionHistory) ? sessionHistory.length : 0;
const res = _origSubmitFinal.apply(this, arguments);

if (stampedSchedule && !isPractice && Array.isArray(sessionHistory) && sessionHistory.length > prevLen) {
const newest = sessionHistory[sessionHistory.length - 1];
if (newest && newest.items) {
newest.deliverySchedule = stampedSchedule;
Object.keys(newest.items).forEach(k => {
const it = newest.items[k];
if (!it || typeof it !== 'object') return;
const sec = (typeof classifyCombinedOrderSection === 'function') ? classifyCombinedOrderSection(k, newest.type || 'Kitchen Order') : 'veggies';
const targetDk = (sec === 'meats') ? stampedSchedule.meatDate : stampedSchedule.veggieDate;
if (targetDk) {
it.requestedDeliveryDate = targetDk;
it.requestedDeliveryLabel = ksFormatDeliveryDateShort(targetDk, true);
}
});
newest.updatedAt = Date.now();
saveSombrerosState(true);
}
ksResetDeliveryDraftForReview();
}
return res;
};
submitFinalOrder._v178DelivWrapped = true;
}

// 4. Hook generateDistributorDrafts to include Requested Delivery Date inside auto-generated Gmail drafts
if (typeof generateDistributorDrafts === 'function' && !generateDistributorDrafts._v178DelivWrapped) {
const _origGenD = generateDistributorDrafts;
generateDistributorDrafts = function(itemsObj, staffName, timeStr, notes, orderType) {
const drafts = _origGenD.apply(this, arguments);
if (!Array.isArray(drafts)) return drafts;
const schedMatch = String(notes || '').match(/\[DELIVERY SCHEDULED:\s*([^\]]+)\]/i);
drafts.forEach(d => {
if (!d || !d.bodyText) return;
// Prefer structured item dates if present on itemsObj
const datesForDraft = [];
if (itemsObj && typeof itemsObj === 'object') {
Object.keys(itemsObj).forEach(k => {
const it = itemsObj[k];
if (!it || !it.requestedDeliveryDate) return;
const sec = (typeof classifyCombinedOrderSection === 'function') ? classifyCombinedOrderSection(k, orderType || '') : 'veggies';
if ((d.distKey === 'butcher' && sec === 'meats') || (d.distKey !== 'butcher' && sec !== 'meats')) {
if (!datesForDraft.includes(it.requestedDeliveryDate)) datesForDraft.push(it.requestedDeliveryDate);
}
});
}
let delivBanner = '';
if (datesForDraft.length > 0) {
delivBanner = 'Requested Delivery Date: ' + datesForDraft.map(ksFormatDeliveryDateLong).join(' / ');
} else if (schedMatch && schedMatch[1]) {
delivBanner = 'Requested Delivery Date: ' + schedMatch[1].trim();
}
if (delivBanner && !d.bodyText.includes('Requested Delivery Date:')) {
const nextBody = d.bodyText.replace(/\n/, '\n\n' + delivBanner + '\n');
d.bodyText = nextBody;
const ccQuery = d.ccEmail ? `&cc=${encodeURIComponent(d.ccEmail)}` : '';
d.gmailUrl = 'ht' + 'tps:' + '/' + '/mail.google.com/mail/u/0/?fs=1&tf=cm&source=mailto&to=' + encodeURIComponent(d.recipientEmail || '') + ccQuery + '&su=' + encodeURIComponent(d.subject || '') + '&body=' + encodeURIComponent(nextBody);
d.mailtoUrl = 'mail' + 'to:' + (d.recipientEmail || '') + '?subject=' + encodeURIComponent(d.subject || '') + ccQuery + '&body=' + encodeURIComponent(nextBody);
}
});
return drafts;
};
generateDistributorDrafts._v178DelivWrapped = true;
}
})();


// =========================================================================
// L) v179 QUICK ADD MEATS ORDERED / REQUESTED PILLBOX BADGES (PRE-CLICK)
//    Shows amber "● REQUESTED" / blue "✓ ORDERED" pillboxes right on
//    Beef / Pork / Chicken buttons AND on the collapsed Quick Add Meats bar!
// =========================================================================
function highlightQuickAddMeatsOrderedPills() {
try {
const grid = document.getElementById('kitchen-meats-icon-grid');
const card = document.getElementById('quick-add-meats-card');
if (!grid && !card) return;
const isEs = (typeof currentLang !== 'undefined' && currentLang === 'es');
const headerPills = [];

if (grid) {
grid.querySelectorAll('.icon-btn[data-hub-item]').forEach(btn => {
const hubName = btn.getAttribute('data-hub-item');
if (!hubName) return;
// Remove old injected pill
btn.querySelectorAll('.meat-open-order-pill').forEach(el => el.remove());

const info = (typeof findActiveOpenOrderForItem === 'function') ? findActiveOpenOrderForItem(hubName) : null;
if (!info) {
btn.style.borderColor = '';
btn.style.background = '';
return;
}

const isOrd = info.status === 'ordered';
const accentCol = isOrd ? '#38BDF8' : 'var(--amber-zone)';
const pillBg = isOrd ? 'rgba(56,189,248,0.18)' : 'rgba(245,158,11,0.20)';
const pillBorder = isOrd ? 'rgba(56,189,248,0.65)' : 'rgba(245,158,11,0.70)';
const shortStatus = isOrd
? (isEs ? '✓ PEDIDO' : '✓ ORDERED')
: (isEs ? '● SOLICITADO' : '● REQUESTED');
const qtyTxt = `${info.qty}${info.unit ? ' ' + info.unit : ''}`;
const schedDk = (info.item && info.item.requestedDeliveryDate)
|| (info.session && info.session.deliverySchedule && info.session.deliverySchedule.mode === 'scheduled' ? (info.session.deliverySchedule.meatDate || info.session.deliverySchedule.sharedDate || '') : '');
const schedTag = (schedDk && typeof ksFormatDeliveryDateShort === 'function')
? ` · 📅 ${ksFormatDeliveryDateShort(schedDk)}`
: '';

btn.style.borderColor = accentCol;
btn.style.background = isOrd ? 'rgba(56,189,248,0.08)' : 'rgba(245,158,11,0.08)';

const pill = document.createElement('span');
pill.className = 'meat-open-order-pill';
pill.style.cssText = `display:inline-flex; align-items:center; justify-content:center; gap:3px; margin-top:4px; padding:2px 7px; border-radius:999px; font-size:9.5px; font-weight:900; letter-spacing:0.03em; background:${pillBg}; border:1px solid ${pillBorder}; color:${accentCol}; max-width:100%; line-height:1.2; text-align:center;`;
pill.textContent = `${shortStatus} · ${qtyTxt}${schedTag}`;
btn.appendChild(pill);

// Short display label for the collapsed card header pill
const shortMeatName = /beef/i.test(hubName) ? (isEs ? 'Res' : 'Beef')
: (/pork/i.test(hubName) ? (isEs ? 'Cerdo' : 'Pork')
: (/chicken/i.test(hubName) ? (isEs ? 'Pollo' : 'Chicken')
: (typeof tItem === 'function' ? tItem(hubName) : hubName).replace(/\s*\[[^\]]+\]/g, '').trim()));

headerPills.push(`<span style="display:inline-flex; align-items:center; gap:3px; padding:1px 7px; border-radius:999px; font-size:10px; font-weight:900; background:${pillBg}; border:1px solid ${pillBorder}; color:${accentCol}; white-space:nowrap;">${isOrd ? '✓' : '●'} ${escapeCashOutHtml(shortMeatName)}: ${isOrd ? (isEs ? 'Pedido' : 'Ordered') : (isEs ? 'Solicitado' : 'Requested')} (${escapeCashOutHtml(qtyTxt)})${escapeCashOutHtml(schedTag)}</span>`);
});
}

if (card) {
const titleRow = card.querySelector('.foh-dock-title');
if (titleRow) {
let wrap = titleRow.querySelector('.quick-add-meats-status-pills');
if (headerPills.length > 0) {
if (!wrap) {
wrap = document.createElement('span');
wrap.className = 'quick-add-meats-status-pills';
wrap.style.cssText = 'display:inline-flex; flex-wrap:wrap; gap:5px; align-items:center; margin-left:6px;';
titleRow.appendChild(wrap);
}
wrap.innerHTML = headerPills.join('');
card.style.borderLeftColor = headerPills.some(h => h.includes('var(--amber-zone)')) ? 'var(--amber-zone)' : '#38BDF8';
} else {
if (wrap) wrap.remove();
card.style.borderLeftColor = 'var(--brand-red)';
}
}
}
} catch (err) {
console.warn('highlightQuickAddMeatsOrderedPills:', err);
}
}

(function initQuickAddMeatsPillsV179Hooks() {
if (typeof highlightKitchenOrderedButtons === 'function' && !highlightKitchenOrderedButtons._v179MeatsWrapped) {
const _origHk = highlightKitchenOrderedButtons;
highlightKitchenOrderedButtons = function() {
const r = _origHk.apply(this, arguments);
highlightQuickAddMeatsOrderedPills();
return r;
};
highlightKitchenOrderedButtons._v179MeatsWrapped = true;
}

if (typeof renderMeatList === 'function' && !renderMeatList._v179MeatsWrapped) {
const _origRm = renderMeatList;
renderMeatList = function() {
const r = _origRm.apply(this, arguments);
highlightQuickAddMeatsOrderedPills();
return r;
};
renderMeatList._v179MeatsWrapped = true;
}

if (typeof toggleQuickAddMeatsDrawer === 'function' && !toggleQuickAddMeatsDrawer._v179MeatsWrapped) {
const _origTq = toggleQuickAddMeatsDrawer;
toggleQuickAddMeatsDrawer = function() {
const r = _origTq.apply(this, arguments);
highlightQuickAddMeatsOrderedPills();
return r;
};
toggleQuickAddMeatsDrawer._v179MeatsWrapped = true;
}

if (typeof switchView === 'function' && !switchView._v179MeatsWrapped) {
const _origSw = switchView;
switchView = function(viewName) {
const r = _origSw.apply(this, arguments);
if (viewName === 'order') {
highlightQuickAddMeatsOrderedPills();
}
return r;
};
switchView._v179MeatsWrapped = true;
}

if (typeof refreshAllActiveViewsAfterSync === 'function' && !refreshAllActiveViewsAfterSync._v179MeatsWrapped) {
const _origRef = refreshAllActiveViewsAfterSync;
refreshAllActiveViewsAfterSync = function() {
const r = _origRef.apply(this, arguments);
if (document.getElementById('view-order') && document.getElementById('view-order').classList.contains('active')) {
highlightQuickAddMeatsOrderedPills();
}
return r;
};
refreshAllActiveViewsAfterSync._v179MeatsWrapped = true;
}
})();



// =========================================================================
// M) v189 TRUE INLINE LIVE BARCODE SCANNER (DASHBOARD CARD + ORDERS MODAL)
// =========================================================================
var _inlineCamStream = null;
var _inlineCamTimer = null;
var _inlineCamHtml5 = null;
var _inlineCamPaused = false;
var _inlineCamTorch = false;
var _inlineCamLastCode = '';
var _inlineCamLastMs = 0;
var _inlineCamActiveMode = 'dashboard'; // 'dashboard' | 'modal'
var _inlineCamZoom = 1;
var _inlineCamMaxZoom = 1;
var _inlineCamRearDevices = [];
var _inlineCamRearIdx = 0;
var _inlineCamRunToken = 0;
var _inlineBarcodeDetectorCacheV193 = null;
var _inlineBarcodeDetectorPromiseV193 = null;

const INLINE_BARCODE_FORMATS_V193 = ['upc_a', 'upc_e', 'ean_13', 'ean_8', 'code_128', 'code_39', 'itf', 'qr_code'];

function isInlineScannerIOSV193() {
  try {
    return /iPad|iPhone|iPod/.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  } catch (e) {
    return false;
  }
}

async function getInlineBarcodeDetectorV193() {
  if (_inlineBarcodeDetectorCacheV193) return _inlineBarcodeDetectorCacheV193;
  if (_inlineBarcodeDetectorPromiseV193) return _inlineBarcodeDetectorPromiseV193;

  _inlineBarcodeDetectorPromiseV193 = (async () => {
    // 1. Everyone: Prefer native hardware BarcodeDetector first (Android Chrome skips WASM completely!)
    if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      try {
        let formats = INLINE_BARCODE_FORMATS_V193.slice();
        if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
          const supported = await window.BarcodeDetector.getSupportedFormats();
          if (Array.isArray(supported) && supported.length > 0) {
            const has1D = supported.includes('ean_13') || supported.includes('upc_a');
            if (has1D) {
              formats = INLINE_BARCODE_FORMATS_V193.filter(f => supported.includes(f));
            } else {
              formats = [];
            }
          }
        }
        if (formats.length > 0) {
          const det = new window.BarcodeDetector({ formats: formats });
          _inlineBarcodeDetectorCacheV193 = { detector: det, engine: 'native' };
          return _inlineBarcodeDetectorCacheV193;
        }
      } catch (e) {}
    }

    // 2. Fallback (iOS Safari / Firefox): Fast compiled WebAssembly barcode-detector (zxing-wasm)
    try {
      const mod = await import('https://cdn.jsdelivr.net/npm/barcode-detector@2/dist/es/ponyfill.min.js');
      const PolyfillDetector = mod && (mod.BarcodeDetector || mod.default);
      if (PolyfillDetector) {
        const det = new PolyfillDetector({ formats: INLINE_BARCODE_FORMATS_V193 });
        _inlineBarcodeDetectorCacheV193 = { detector: det, engine: 'wasm' };
        return _inlineBarcodeDetectorCacheV193;
      }
    } catch (e) {}

    _inlineBarcodeDetectorPromiseV193 = null;
    return null;
  })();

  return _inlineBarcodeDetectorPromiseV193;
}

function playInlineScanBeep(ok) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = ok ? 'sine' : 'triangle';
    osc.frequency.value = ok ? 1050 : 420;
    gain.gain.value = 0.12;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => { try { osc.stop(); ctx.close(); } catch (e) {} }, ok ? 105 : 200);
  } catch (e) {}
  try { if (navigator.vibrate) navigator.vibrate(ok ? 65 : [50, 50, 50]); } catch (e) {}
}

function setInlineGroceryCamStatus(htmlMsg, variant) {
  const el = document.getElementById('grocery-inline-cam-status');
  if (!el) return;
  el.className = 'grocery-inline-status' + (variant ? (' ' + variant) : '');
  el.innerHTML = htmlMsg;
}

function flashInlineGroceryViewfinder(cls) {
  const el = document.getElementById('grocery-inline-vf-shell');
  if (!el) return;
  el.classList.remove('flash-ok', 'flash-warn');
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 520);
}

function stopInlineGroceryCamera() {
  _inlineCamRunToken++;
  if (_inlineCamTimer) {
    try { clearTimeout(_inlineCamTimer); } catch (e) {}
    try { clearInterval(_inlineCamTimer); } catch (e) {}
    _inlineCamTimer = null;
  }
  if (_inlineCamStream) {
    try { _inlineCamStream.getTracks().forEach(t => t.stop()); } catch (e) {}
    _inlineCamStream = null;
  }
  if (_inlineCamHtml5) {
    const inst = _inlineCamHtml5;
    _inlineCamHtml5 = null;
    try { inst.stop().then(() => inst.clear()).catch(() => {}); } catch (e) {}
  }
  _inlineCamTorch = false;
  _inlineCamZoom = 1;
}

function toggleInlineGroceryCamPause() {
  _inlineCamPaused = !_inlineCamPaused;
  const btn = document.getElementById('grocery-inline-pause-btn');
  const isEs = currentLang === 'es';
  if (btn) btn.textContent = _inlineCamPaused ? (isEs ? '▶ Reanudar' : '▶ Resume') : (isEs ? '⏸ Pausar' : '⏸ Pause');
  setInlineGroceryCamStatus(
    _inlineCamPaused
      ? (isEs ? '⏸ Escáner en pausa' : '⏸ Scanner paused')
      : (isEs ? '✓ Cámara lista — apunta al código de barras' : '✓ Live camera ready — hold barcode inside box'),
    ''
  );
}

async function toggleInlineGroceryCamTorch() {
  if (!_inlineCamStream) return;
  const track = _inlineCamStream.getVideoTracks()[0];
  if (!track || !track.applyConstraints) return;
  _inlineCamTorch = !_inlineCamTorch;
  try {
    await track.applyConstraints({ advanced: [{ torch: _inlineCamTorch }] });
    const btn = document.getElementById('grocery-inline-torch-btn');
    if (btn) btn.textContent = _inlineCamTorch ? '🔦 ON' : '🔦 Light';
  } catch (e) {}
}

function refreshActiveGroceryScannerTarget(resultsOnly) {
  if (_inlineCamActiveMode === 'modal' && document.getElementById('grocery-quick-modal-body')) {
    renderGroceryQuickAddModalBody(Boolean(resultsOnly));
  } else {
    renderCashierHomeGroceryCard(Boolean(resultsOnly));
  }
}

function populateActiveGrocerySearchBox(codeStr) {
  const clean = String(codeStr || '').trim();
  _groceryDashSearch = clean;
  const targetInpId = (_inlineCamActiveMode === 'modal') ? 'grocery-modal-search-input' : 'grocery-dash-search-input';
  const inp = document.getElementById(targetInpId) || document.getElementById('grocery-dash-search-input') || document.getElementById('grocery-modal-search-input');
  if (inp) {
    inp.value = clean;
  }
}

function onInlineGroceryBarcodeDetected(rawCode) {
  const clean = String(rawCode || '').trim();
  if (!clean) return;
  const now = Date.now();
  if (clean === _inlineCamLastCode && (now - _inlineCamLastMs) < 2200) return;
  _inlineCamLastCode = clean;
  _inlineCamLastMs = now;

  const isEs = currentLang === 'es';
  // Always populate the search/barcode input box underneath with the scanned barcode so staff see it immediately!
  populateActiveGrocerySearchBox(clean);

  const matched = (typeof findGroceryCatalogItemByBarcode === 'function') ? findGroceryCatalogItemByBarcode(clean) : null;
  if (matched) {
    const openOrd = (typeof findOpenGroceryOrderForItem === 'function') ? findOpenGroceryOrderForItem(matched) : null;
    if (openOrd) {
      playInlineScanBeep(false);
      flashInlineGroceryViewfinder('flash-warn');
      window._inlineLastDupItem = matched;
      refreshActiveGroceryScannerTarget(true);
      const stTxt = openOrd.status === 'ordered' ? (isEs ? 'YA PEDIDO' : 'ALREADY ORDERED') : (isEs ? 'YA SOLICITADO' : 'ALREADY REQUESTED');
      setInlineGroceryCamStatus(
        `⚠ ${stTxt}: ${escapeCashOutHtml(matched.product)} (×${openOrd.qty}) <button type="button" onclick="if(typeof addGroceryItemToDashDraft==='function'){addGroceryItemToDashDraft(window._inlineLastDupItem, 1);} refreshActiveGroceryScannerTarget(true); setInlineGroceryCamStatus('✓ +1 ' + escapeCashOutHtml(window._inlineLastDupItem.product), 'ok');" style="margin-left:6px; background:var(--brand-teal); color:#0B1220; border:none; border-radius:6px; padding:2px 8px; font-size:11px; font-weight:900; cursor:pointer;">+1 Anyway</button>`,
        'warn'
      );
      return;
    }
    playInlineScanBeep(true);
    flashInlineGroceryViewfinder('flash-ok');
    if (typeof addGroceryItemToDashDraft === 'function') {
      addGroceryItemToDashDraft(matched, 1);
    }
    refreshActiveGroceryScannerTarget(true);
    const sup = (typeof resolveGrocerySupplierForItem === 'function') ? resolveGrocerySupplierForItem(matched) : (matched.supplier || 'Unassigned');
    setInlineGroceryCamStatus(`✓ ${isEs ? 'Agregado' : 'Added'} (${escapeCashOutHtml(clean)}): ${escapeCashOutHtml(matched.product)} · ${escapeCashOutHtml(sup)}`, 'ok');
    return;
  }

  // Live server lookup fallback (checks Auphan menu/products.list barcode + SKU fields directly!)
  if (typeof lookupGroceryBarcodeLiveOnServer === 'function') {
    setInlineGroceryCamStatus(
      isEs ? `🔎 Buscando ${escapeCashOutHtml(clean)} en Auphan POS…` : `🔎 Checking Auphan POS for barcode ${escapeCashOutHtml(clean)}…`,
      ''
    );
    lookupGroceryBarcodeLiveOnServer(clean, function(foundItem) {
      if (foundItem) {
        const openOrd2 = (typeof findOpenGroceryOrderForItem === 'function') ? findOpenGroceryOrderForItem(foundItem) : null;
        if (openOrd2) {
          playInlineScanBeep(false);
          flashInlineGroceryViewfinder('flash-warn');
          window._inlineLastDupItem = foundItem;
          refreshActiveGroceryScannerTarget(true);
          const stTxt2 = openOrd2.status === 'ordered' ? (isEs ? 'YA PEDIDO' : 'ALREADY ORDERED') : (isEs ? 'YA SOLICITADO' : 'ALREADY REQUESTED');
          setInlineGroceryCamStatus(
            `⚠ ${stTxt2}: ${escapeCashOutHtml(foundItem.product)} (×${openOrd2.qty}) <button type="button" onclick="if(typeof addGroceryItemToDashDraft==='function'){addGroceryItemToDashDraft(window._inlineLastDupItem, 1);} refreshActiveGroceryScannerTarget(true); setInlineGroceryCamStatus('✓ +1 ' + escapeCashOutHtml(window._inlineLastDupItem.product), 'ok');" style="margin-left:6px; background:var(--brand-teal); color:#0B1220; border:none; border-radius:6px; padding:2px 8px; font-size:11px; font-weight:900; cursor:pointer;">+1 Anyway</button>`,
            'warn'
          );
          return;
        }
        playInlineScanBeep(true);
        flashInlineGroceryViewfinder('flash-ok');
        if (typeof addGroceryItemToDashDraft === 'function') addGroceryItemToDashDraft(foundItem, 1);
        refreshActiveGroceryScannerTarget(true);
        const sup2 = (typeof resolveGrocerySupplierForItem === 'function') ? resolveGrocerySupplierForItem(foundItem) : (foundItem.supplier || 'Unassigned');
        setInlineGroceryCamStatus(`✓ ${isEs ? 'Agregado' : 'Added'} (${escapeCashOutHtml(clean)}): ${escapeCashOutHtml(foundItem.product)} · ${escapeCashOutHtml(sup2)}`, 'ok');
        return;
      }
      playInlineScanBeep(false);
      flashInlineGroceryViewfinder('flash-warn');
      refreshActiveGroceryScannerTarget(true);
      setInlineGroceryCamStatus(
        isEs
          ? `Código ${escapeCashOutHtml(clean)} escaneado — no está en Auphan. Toca "+ Custom" abajo para agregarlo.`
          : `Scanned ${escapeCashOutHtml(clean)} — not in Auphan yet. Tap "+ Custom" below to add.`,
        'warn'
      );
    });
    return;
  }

  playInlineScanBeep(false);
  flashInlineGroceryViewfinder('flash-warn');
  refreshActiveGroceryScannerTarget(true);
  setInlineGroceryCamStatus(
    isEs
      ? `Código ${escapeCashOutHtml(clean)} escaneado — no está en Auphan. Toca "+ Custom" abajo para agregarlo.`
      : `Scanned ${escapeCashOutHtml(clean)} — not in Auphan yet. Tap "+ Custom" below to add.`,
    'warn'
  );
}

async function toggleInlineGroceryCamZoomV193() {
  if (!_inlineCamStream) return;
  const track = _inlineCamStream.getVideoTracks()[0];
  if (!track || !track.applyConstraints || _inlineCamMaxZoom <= 1) return;
  const target2x = Math.min(2, _inlineCamMaxZoom);
  _inlineCamZoom = (_inlineCamZoom > 1.2) ? 1 : target2x;
  try {
    await track.applyConstraints({ advanced: [{ zoom: _inlineCamZoom }] });
    const btn = document.getElementById('grocery-inline-zoom-btn');
    if (btn) btn.textContent = '🔍 ' + _inlineCamZoom.toFixed(1).replace('.0', '') + 'x';
  } catch (e) {}
}

function cycleInlineGroceryCamLensV193() {
  if (!_inlineCamRearDevices || _inlineCamRearDevices.length < 2) return;
  _inlineCamRearIdx = (_inlineCamRearIdx + 1) % _inlineCamRearDevices.length;
  const nextDev = _inlineCamRearDevices[_inlineCamRearIdx];
  if (nextDev && nextDev.deviceId) {
    startInlineGroceryCamera(_inlineCamActiveMode, nextDev.deviceId);
  }
}

async function handleInlineGroceryQuickSnapV193(evt) {
  const inp = evt && evt.target;
  const file = inp && inp.files && inp.files[0];
  if (inp) inp.value = '';
  if (!file) return;
  const isEs = currentLang === 'es';
  setInlineGroceryCamStatus(isEs ? '🔎 Leyendo código de barras en foto…' : '🔎 Reading barcode from photo…', '');
  try {
    const res = await decodeBarcodeFromPhotoFile(file, (st) => {
      setInlineGroceryCamStatus('🔎 ' + escapeCashOutHtml(st), '');
    });
    if (res && res.code) {
      onInlineGroceryBarcodeDetected(res.code);
      return;
    }
    if (res && res.ocrGuess) {
      populateActiveGrocerySearchBox(res.ocrGuess);
      refreshActiveGroceryScannerTarget(true);
      setInlineGroceryCamStatus(
        isEs
          ? `🔎 Números leídos (${escapeCashOutHtml(res.ocrGuess)}) — verifica o busca abajo.`
          : `🔎 Read numbers (${escapeCashOutHtml(res.ocrGuess)}) — check search box below.`,
        'warn'
      );
      return;
    }
    playInlineScanBeep(false);
    flashInlineGroceryViewfinder('flash-warn');
    setInlineGroceryCamStatus(
      isEs
        ? '⚠ No se detectó código en la foto — intenta con más luz o más enfocado.'
        : '⚠ No barcode detected in photo — try brighter light and hold steady.',
      'warn'
    );
  } catch (e) {
    setInlineGroceryCamStatus(
      isEs ? '⚠ Error al leer foto — intenta de nuevo.' : '⚠ Photo scan failed — please try again.',
      'warn'
    );
  }
}

function buildInlineGroceryCameraHtml(mode) {
  const isEs = currentLang === 'es';
  const safeMode = mode === 'modal' ? 'modal' : 'dashboard';
  return `<div class="grocery-inline-vf-shell" id="grocery-inline-vf-shell">
    <video id="grocery-inline-native-video" playsinline muted autoplay></video>
    <div id="grocery-inline-html5-reader"></div>
    <div class="grocery-inline-reticle" id="grocery-inline-reticle">
      <div class="grocery-inline-reticle-box"><div class="grocery-inline-laser"></div></div>
    </div>
    <div class="grocery-inline-cam-bar" style="flex-wrap:wrap;">
      <div style="display:flex; gap:5px; flex-wrap:wrap;">
        <button type="button" id="grocery-inline-pause-btn" class="grocery-inline-cam-chip" onclick="toggleInlineGroceryCamPause()">⏸ ${isEs ? 'Pausar' : 'Pause'}</button>
        <button type="button" id="grocery-inline-zoom-btn" class="grocery-inline-cam-chip" style="display:none;" onclick="toggleInlineGroceryCamZoomV193()">🔍 2x</button>
        <button type="button" id="grocery-inline-lens-btn" class="grocery-inline-cam-chip" style="display:none;" onclick="cycleInlineGroceryCamLensV193()">🔄 ${isEs ? 'Lente' : 'Lens'}</button>
      </div>
      <div style="display:flex; gap:5px; flex-wrap:wrap;">
        <button type="button" id="grocery-inline-torch-btn" class="grocery-inline-cam-chip" style="display:none;" onclick="toggleInlineGroceryCamTorch()">🔦 Light</button>
        <button type="button" id="grocery-inline-snap-btn" class="grocery-inline-cam-chip" style="display:none;" onclick="const si=document.getElementById('grocery-inline-snap-input'); if(si) si.click();">📸 ${isEs ? 'Foto' : 'Snap'}</button>
        <button type="button" class="grocery-inline-cam-chip" onclick="stopInlineGroceryCamera(); openGroceryBarcodeScannerModal('${safeMode}');">📷 ${isEs ? 'Foto / Backup' : 'Photo Backup'}</button>
      </div>
    </div>
    <input type="file" id="grocery-inline-snap-input" accept="image/*" capture="environment" style="display:none;" onchange="handleInlineGroceryQuickSnapV193(event)">
  </div>
  <div id="grocery-inline-cam-status" class="grocery-inline-status">🎥 ${isEs ? 'Activando cámara…' : 'Starting live camera…'}</div>`;
}

async function startInlineGroceryCamera(mode, preferredDeviceId) {
  if (mode) _inlineCamActiveMode = mode;
  if (isRunningInsideGoogleAppsScript()) return;
  const shell = document.getElementById('grocery-inline-vf-shell');
  if (!shell) return;
  stopInlineGroceryCamera();
  const runToken = ++_inlineCamRunToken;
  _inlineCamPaused = false;
  const isEs = currentLang === 'es';
  const isIOS = isInlineScannerIOSV193();
  const pauseBtn = document.getElementById('grocery-inline-pause-btn');
  if (pauseBtn) pauseBtn.textContent = isEs ? '⏸ Pausar' : '⏸ Pause';

  setInlineGroceryCamStatus(
    isIOS
      ? (isEs ? '🎥 Activando escáner HD para iPhone…' : '🎥 Starting HD barcode scanner for iOS…')
      : (isEs ? '🎥 Activando cámara en vivo…' : '🎥 Starting live barcode camera…'),
    ''
  );

  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    const detWrap = await getInlineBarcodeDetectorV193();
    if (runToken !== _inlineCamRunToken) return;

    if (detWrap && detWrap.detector) {
      const detector = detWrap.detector;
      const isWasm = detWrap.engine === 'wasm';
      try {
        const baseCam = preferredDeviceId
          ? { deviceId: { exact: preferredDeviceId } }
          : { facingMode: { ideal: 'environment' } };

        let stream = null;
        try {
          // Everyone: Request 1080p HD ideal for sharper 1D retail barcode lines
          stream = await navigator.mediaDevices.getUserMedia({
            video: Object.assign({ width: { ideal: 1920 }, height: { ideal: 1080 } }, baseCam),
            audio: false
          });
        } catch (hdErr) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: Object.assign({ width: { ideal: 1280 }, height: { ideal: 720 } }, baseCam),
              audio: false
            });
          } catch (mdErr) {
            stream = await navigator.mediaDevices.getUserMedia({
              video: preferredDeviceId ? { deviceId: { exact: preferredDeviceId } } : { facingMode: 'environment' },
              audio: false
            });
          }
        }

        const stillOpen = (_inlineCamActiveMode === 'modal')
          ? Boolean(document.getElementById('grocery-quick-modal-body') && document.getElementById('custom-modal')?.style.display === 'flex')
          : Boolean(document.getElementById('grocery-inline-vf-shell') && _groceryDashExpanded);
        if (!stillOpen || runToken !== _inlineCamRunToken) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }

        _inlineCamStream = stream;
        const vid = document.getElementById('grocery-inline-native-video');
        const h5 = document.getElementById('grocery-inline-html5-reader');
        const ret = document.getElementById('grocery-inline-reticle');
        if (vid) {
          vid.srcObject = stream;
          vid.style.display = 'block';
          await vid.play();
        }
        if (h5) h5.style.display = 'none';
        if (ret) ret.style.display = 'flex';

        const track = stream.getVideoTracks()[0];
        let iosZoomApplied = false;
        try {
          const caps = (track && track.getCapabilities) ? track.getCapabilities() : {};
          if (caps.focusMode && caps.focusMode.includes('continuous')) {
            track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
          }
          // Everyone: Torch toggle ONLY if hardware supports it
          const tBtn = document.getElementById('grocery-inline-torch-btn');
          if (tBtn) tBtn.style.display = caps.torch ? 'inline-block' : 'none';

          // iOS ONLY: Default 2x zoom + 1x/2x toggle (solves iPhone 16 Pro Max close-focus limit)
          const zBtn = document.getElementById('grocery-inline-zoom-btn');
          if (isIOS && caps.zoom && Number(caps.zoom.max) > 1) {
            _inlineCamMaxZoom = Number(caps.zoom.max);
            _inlineCamZoom = Math.min(2, _inlineCamMaxZoom);
            try {
              await track.applyConstraints({ advanced: [{ zoom: _inlineCamZoom }] });
              iosZoomApplied = true;
            } catch (zErr) {
              _inlineCamZoom = 1;
            }
            if (zBtn) {
              zBtn.style.display = 'inline-block';
              zBtn.textContent = '🔍 ' + _inlineCamZoom.toFixed(1).replace('.0', '') + 'x';
            }
          } else {
            _inlineCamMaxZoom = 1;
            _inlineCamZoom = 1;
            if (zBtn) zBtn.style.display = 'none';
          }

          // iOS ONLY: Direct native macro Snap button
          const snapBtn = document.getElementById('grocery-inline-snap-btn');
          if (snapBtn) snapBtn.style.display = isIOS ? 'inline-block' : 'none';

          // iOS ONLY: Rear lens switcher (only if Safari exposes multiple rear lenses)
          const lensBtn = document.getElementById('grocery-inline-lens-btn');
          if (isIOS && navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
            navigator.mediaDevices.enumerateDevices().then((devices) => {
              if (runToken !== _inlineCamRunToken) return;
              const rears = (devices || []).filter(
                d => d.kind === 'videoinput' && d.deviceId && !/front|face|truedepth/i.test(d.label || '')
              );
              _inlineCamRearDevices = rears;
              if (preferredDeviceId) {
                const foundIdx = rears.findIndex(d => d.deviceId === preferredDeviceId);
                if (foundIdx >= 0) _inlineCamRearIdx = foundIdx;
              }
              if (lensBtn) lensBtn.style.display = (rears.length > 1) ? 'inline-block' : 'none';
            }).catch(() => {});
          } else if (lensBtn) {
            lensBtn.style.display = 'none';
          }
        } catch (e) {}

        if (isIOS) {
          const zHint = iosZoomApplied ? (' (' + _inlineCamZoom.toFixed(1).replace('.0', '') + 'x)') : '';
          setInlineGroceryCamStatus(
            isEs
              ? `✓ Cámara lista${zHint} — sostén a 15–20 cm o toca 📸 Foto`
              : `✓ Live camera ready${zHint} — hold 6–8 in back or tap 📸 Snap`,
            ''
          );
        } else {
          setInlineGroceryCamStatus(
            isEs ? '✓ Cámara lista — apunta al código de barras' : '✓ Live camera ready — hold barcode inside box',
            ''
          );
        }

        const scanDelayMs = isWasm ? 160 : 140;
        const tickScan = async () => {
          if (runToken !== _inlineCamRunToken) return;
          if (!_inlineCamPaused && vid && vid.readyState >= 2) {
            try {
              const codes = await detector.detect(vid);
              if (runToken === _inlineCamRunToken && codes && codes.length > 0 && codes[0].rawValue) {
                onInlineGroceryBarcodeDetected(codes[0].rawValue);
              }
            } catch (e) {}
          }
          if (runToken === _inlineCamRunToken) {
            _inlineCamTimer = setTimeout(tickScan, scanDelayMs);
          }
        };
        _inlineCamTimer = setTimeout(tickScan, 120);
        return;
      } catch (err) {
        stopInlineGroceryCamera();
      }
    }
  }

  // Final safety fallback if neither native nor WASM BarcodeDetector is available
  if (typeof Html5Qrcode !== 'undefined') {
    try {
      const vid = document.getElementById('grocery-inline-native-video');
      const h5 = document.getElementById('grocery-inline-html5-reader');
      const ret = document.getElementById('grocery-inline-reticle');
      if (vid) vid.style.display = 'none';
      if (ret) ret.style.display = 'none';
      if (h5) h5.style.display = 'block';

      const snapBtn = document.getElementById('grocery-inline-snap-btn');
      if (snapBtn) snapBtn.style.display = isIOS ? 'inline-block' : 'none';

      const formats = (typeof Html5QrcodeSupportedFormats !== 'undefined') ? [
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.QR_CODE
      ] : undefined;
      _inlineCamHtml5 = new Html5Qrcode('grocery-inline-html5-reader', {
        formatsToSupport: formats,
        experimentalFeatures: { useBarCodeDetectorIfSupported: true },
        verbose: false
      });
      await _inlineCamHtml5.start(
        { facingMode: 'environment' },
        {
          fps: 12,
          qrbox: (vw, vh) => ({ width: Math.max(180, Math.round(vw * 0.80)), height: Math.max(90, Math.round(vh * 0.44)) }),
          aspectRatio: 1.6
        },
        (decoded) => { if (!_inlineCamPaused) onInlineGroceryBarcodeDetected(decoded); },
        () => {}
      );
      setInlineGroceryCamStatus(isEs ? '✓ Cámara lista — apunta al código de barras' : '✓ Live camera ready — hold barcode inside box', '');
      return;
    } catch (err) {
      stopInlineGroceryCamera();
    }
  }

  setInlineGroceryCamStatus(
    isEs
      ? '⚠ Permiso de cámara no disponible — usa "📷 Foto / Backup" o busca abajo.'
      : '⚠ Camera not available — allow camera access or tap "📷 Photo Backup" / search below.',
    'warn'
  );
}

(function initInlineGroceryScannerV189Hooks() {
  // 1. Dashboard Grocery Card inline live camera
  if (typeof renderCashierHomeGroceryCard === 'function' && !renderCashierHomeGroceryCard._v182InlineCamWrapped) {
    const _origRenderCard = renderCashierHomeGroceryCard;
    renderCashierHomeGroceryCard = function(resultsOnly) {
      if (resultsOnly) {
        return _origRenderCard.apply(this, arguments);
      }
      const res = _origRenderCard.apply(this, arguments);
      if (_groceryDashExpanded && !isRunningInsideGoogleAppsScript()) {
        const el = document.getElementById('cashier-home-grocery-order-card');
        const body = el ? el.querySelector('.foh-dock-body') : null;
        if (body && !document.getElementById('grocery-inline-cam-wrap')) {
          const camWrap = document.createElement('div');
          camWrap.id = 'grocery-inline-cam-wrap';
          camWrap.innerHTML = buildInlineGroceryCameraHtml('dashboard');
          body.insertBefore(camWrap, body.firstChild);
          setTimeout(() => startInlineGroceryCamera('dashboard'), 80);
        }
      } else {
        stopInlineGroceryCamera();
      }
      return res;
    };
    renderCashierHomeGroceryCard._v182InlineCamWrapped = true;
  }

  // 2. Orders Page "+ Scan / Add Product" modal (`openGroceryQuickAddModal`) -> use the exact same live inline camera!
  if (typeof openGroceryQuickAddModal === 'function' && !openGroceryQuickAddModal._v189InlineCamWrapped) {
    const _origOpenModal = openGroceryQuickAddModal;
    openGroceryQuickAddModal = function() {
      stopInlineGroceryCamera();
      const res = _origOpenModal.apply(this, arguments);
      if (!isRunningInsideGoogleAppsScript()) {
        const modalBody = document.getElementById('grocery-quick-modal-body');
        if (modalBody && !document.getElementById('grocery-inline-cam-wrap')) {
          const camWrap = document.createElement('div');
          camWrap.id = 'grocery-inline-cam-wrap';
          camWrap.innerHTML = buildInlineGroceryCameraHtml('modal');
          modalBody.insertBefore(camWrap, modalBody.firstChild);
          setTimeout(() => startInlineGroceryCamera('modal'), 90);
        }
        // Clean up camera when modal Confirm/Cancel/Close is tapped
        ['modal-confirm', 'modal-cancel'].forEach(btnId => {
          const b = document.getElementById(btnId);
          if (b && !b._v189CamStopBound) {
            b.addEventListener('click', () => stopInlineGroceryCamera());
            b._v189CamStopBound = true;
          }
        });
      }
      return res;
    };
    openGroceryQuickAddModal._v189InlineCamWrapped = true;
  }

  // 3. Clicking the blue "📷 Scan" button inside either Dashboard or Orders Modal starts/restarts the inline camera
  if (typeof openGroceryBarcodeScannerModal === 'function' && !openGroceryBarcodeScannerModal._v189RedirectWrapped) {
    const _origOpenBarcodeModal = openGroceryBarcodeScannerModal;
    openGroceryBarcodeScannerModal = function(targetMode) {
      const mode = targetMode === 'modal' ? 'modal' : 'dashboard';
      if (!isRunningInsideGoogleAppsScript()) {
        const hostEl = (mode === 'modal')
          ? document.getElementById('grocery-quick-modal-body')
          : document.querySelector('#cashier-home-grocery-order-card .foh-dock-body');
        if (hostEl) {
          if (!document.getElementById('grocery-inline-cam-wrap')) {
            const camWrap = document.createElement('div');
            camWrap.id = 'grocery-inline-cam-wrap';
            camWrap.innerHTML = buildInlineGroceryCameraHtml(mode);
            hostEl.insertBefore(camWrap, hostEl.firstChild);
          }
          startInlineGroceryCamera(mode);
          return;
        }
      }
      stopInlineGroceryCamera();
      return _origOpenBarcodeModal.apply(this, arguments);
    };
    openGroceryBarcodeScannerModal._v189RedirectWrapped = true;
  }

  if (typeof toggleDashboardGroceryCardExpand === 'function' && !toggleDashboardGroceryCardExpand._v182Wrapped) {
    const _origToggle = toggleDashboardGroceryCardExpand;
    toggleDashboardGroceryCardExpand = function() {
      const wasOpen = _groceryDashExpanded;
      if (wasOpen) stopInlineGroceryCamera();
      const r = _origToggle.apply(this, arguments);
      if (_groceryDashExpanded && !isRunningInsideGoogleAppsScript()) {
        setTimeout(() => {
          const inp = document.getElementById('grocery-dash-search-input');
          if (inp && document.activeElement === inp) inp.blur();
        }, 90);
      }
      return r;
    };
    toggleDashboardGroceryCardExpand._v182Wrapped = true;
  }

  if (typeof submitGroceryDashDraft === 'function' && !submitGroceryDashDraft._v182Wrapped) {
    const _origSub = submitGroceryDashDraft;
    submitGroceryDashDraft = function() {
      stopInlineGroceryCamera();
      return _origSub.apply(this, arguments);
    };
    submitGroceryDashDraft._v182Wrapped = true;
  }

  ['addGroceryItemToDashDraft', 'stepGroceryDashDraftQty', 'removeGroceryDashDraftRow'].forEach(fnName => {
    if (typeof window[fnName] === 'function' && !window[fnName]._v189PreserveCam) {
      const _origFn = window[fnName];
      window[fnName] = function() {
        const hadCam = Boolean(_inlineCamStream || _inlineCamHtml5);
        const r = _origFn.apply(this, arguments);
        if (hadCam && _inlineCamActiveMode === 'dashboard' && _groceryDashExpanded && !document.getElementById('grocery-inline-cam-wrap')) {
          renderCashierHomeGroceryCard(false);
        }
        return r;
      };
      window[fnName]._v189PreserveCam = true;
    }
  });
})();

// =========================================================================
// ADMIN SECURITY PANEL HELPERS (Device Pairing Link & Revoke All Sessions)
// =========================================================================
var _cachedAdminPairingInfo = null;

function loadAdminSecurityPanelData() {
  const stEl = document.getElementById('admin-security-panel-status');
  if (!isAdminUser(currentLoggedInUser)) return;
  const onRes = (res) => {
    if (res && res.ok) {
      _cachedAdminPairingInfo = res;
      if (stEl) {
        stEl.innerText = `🔐 Zero-Trust Active · ${res.activeSessions || 0} active 12h shift session(s) · Server PIN & Role Lock ON`;
      }
    }
  };
  if (isRunningInsideGoogleAppsScript()) {
    try { google.script.run.withSuccessHandler(onRes).showStorePairingInfo(); } catch (e) {}
  } else if (cloudWebAppUrl) {
    fetch(cloudWebAppUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'getPairingInfo' })
    }).then(r => r.json()).then(onRes).catch(() => {});
  }
}

function copyAdminStaffPairingLink() {
  const hub = String((_cachedAdminPairingInfo && _cachedAdminPairingInfo.webAppUrl) || cloudWebAppUrl || window.SOMBREROS_WEBAPP_URL || '').split('?')[0].trim();
  const key = String((_cachedAdminPairingInfo && _cachedAdminPairingInfo.setupKey) || getStoreSetupKey() || '').trim();
  if (!hub || !key) {
    loadAdminSecurityPanelData();
    showInfo('Loading pairing credentials — tap Copy again in 2 seconds (or run showStorePairingInfo() in Apps Script).');
    return;
  }
  const basePage = window.location.origin + window.location.pathname;
  const link = `${basePage}?hub=${encodeURIComponent(hub)}&key=${encodeURIComponent(key)}`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link).then(() => {
      showTopToast({
        title: '✓ 1-Tap Pairing Link Copied',
        message: 'Send privately to staff to pair a store phone/iPad. It auto-clears the key from the address bar.',
        variant: 'ordered',
        durationMs: 3600
      });
    }).catch(() => showInfo(link));
  } else {
    showInfo(link);
  }
}

function copyAdminSetupKey() {
  const key = String((_cachedAdminPairingInfo && _cachedAdminPairingInfo.setupKey) || getStoreSetupKey() || '').trim();
  if (!key) {
    loadAdminSecurityPanelData();
    showInfo('Run showStorePairingInfo() in Google Apps Script to view your Store Setup Key.');
    return;
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(key).then(() => {
      showTopToast({ title: '✓ Store Setup Key Copied', message: 'Keep this private — only share with authorized Sombreros staff.', variant: 'ordered', durationMs: 3000 });
    }).catch(() => showInfo(key));
  } else {
    showInfo(key);
  }
}

function triggerRevokeAllStaffSessions() {
  showModal({
    title: 'Revoke All Active Staff Sessions?',
    text: 'This immediately logs out EVERY phone, tablet, and computer signed into Sombreros Hub. Everyone (including you) will need to re-enter their 4-digit PIN.',
    type: 'confirm',
    confirmLabel: '🔒 Revoke All Now',
    onConfirm: () => {
      const onDone = (res) => {
        if (res && res.ok) {
          showTopToast({ title: '🔒 All Sessions Revoked', message: 'Every device has been signed out immediately.', variant: 'amber', durationMs: 3000 });
          if (!isRunningInsideGoogleAppsScript()) {
            setTimeout(() => lockSombrerosApp(), 900);
          }
        } else {
          showInfo('Could not revoke sessions: ' + ((res && res.error) || 'Deploy Code-v160.js first.'));
        }
      };
      if (isRunningInsideGoogleAppsScript()) {
        try { google.script.run.withSuccessHandler(onDone).revokeAllStaffSessions(); } catch (e) {}
      } else if (cloudWebAppUrl) {
        fetch(cloudWebAppUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'revokeAllSessions' })
        }).then(r => r.json()).then(onDone).catch(() => {});
      }
    }
  });
}




// =========================================================================
// N) v183 MOBILE UX & CASH-OUT UPGRADES:
//    1. Burger Menu Training Mode Status Sync
//    2. Coin & Note Request History Log + Top Quick Button Modal
//    3. Clickable "Rolls: $XX.XX" Breakdown Modal (Exact + Smart Canadian Roll Decoder)
// =========================================================================
var cashOutChangeRequestHistory = [];

function updateMenuTrainingButtonUI(isOn) {
  const pill = document.getElementById('menu-training-status-pill');
  const desc = document.getElementById('menu-training-desc');
  if (pill) {
    pill.innerText = isOn ? 'ON' : 'OFF';
    pill.style.background = isOn ? 'var(--green-zone)' : 'var(--bg-dark)';
    pill.style.color = isOn ? '#0B1220' : 'var(--text-muted)';
    pill.style.borderColor = isOn ? 'var(--green-zone)' : 'var(--card-border)';
  }
  if (desc) {
    const isEs = (typeof currentLang !== 'undefined' && currentLang === 'es');
    desc.innerText = isOn
      ? (isEs ? 'Activo: modo de práctica (toca para salir y volver a datos reales).' : 'Active: practice sandbox ON (tap to exit back to live store data).')
      : (isEs ? 'Modo de práctica: nada de lo que toques o envíes se guardará.' : 'Practice safely — nothing you tap or submit will be saved or sent.');
  }
}

function mergeChangeRequestHistorySafely(existingArr, incomingArr) {
  const byId = {};
  const add = (rec) => {
    if (!rec || typeof rec !== 'object') return;
    const k = String(rec.id || (String(rec.ts || 0) + '_' + String(rec.denomLabel || '') + '_' + String(rec.action || '')));
    if (!byId[k] || Number(rec.ts || 0) >= Number(byId[k].ts || 0)) {
      byId[k] = rec;
    }
  };
  (Array.isArray(existingArr) ? existingArr : []).forEach(add);
  (Array.isArray(incomingArr) ? incomingArr : []).forEach(add);
  return Object.values(byId)
    .sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0))
    .slice(0, 120);
}

function logChangeRequestHistoryEvent(actionType, denomLabel, extra) {
  if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) return;
  if (!Array.isArray(cashOutChangeRequestHistory)) cashOutChangeRequestHistory = [];
  const now = Date.now();
  const ex = extra || {};
  const qty = Math.max(1, Number(ex.requestQty || 1));
  const def = (typeof getChangeCatalogItem === 'function') ? getChangeCatalogItem(denomLabel) : null;
  const estDollars = (def && def.unitValue > 0) ? (qty * def.unitValue) : 0;
  cashOutChangeRequestHistory.unshift({
    id: 'crh_' + now + '_' + Math.random().toString(36).slice(2, 6),
    ts: now,
    dateKey: ex.dateKey || getLocalDateKey(),
    time: ex.time || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    action: String(actionType || 'requested'), // 'requested' | 'updated' | 'restocked' | 'auto_restocked' | 'cancelled'
    denomLabel: String(denomLabel || ''),
    requestQty: qty,
    estDollars: estDollars,
    by: String(ex.by || currentLoggedInUser || 'Staff'),
    note: String(ex.note || '')
  });
  if (cashOutChangeRequestHistory.length > 120) {
    cashOutChangeRequestHistory = cashOutChangeRequestHistory.slice(0, 120);
  }
}

function updateCashOutTopCoinRequestsBtnUI() {
  const btn = document.getElementById('co-coin-req-history-btn');
  if (!btn) return;
  const active = (typeof getActiveChangeRequestsList === 'function') ? getActiveChangeRequestsList() : [];
  const isEs = (typeof currentLang !== 'undefined' && currentLang === 'es');
  if (active.length > 0) {
    const tot = (typeof computeActiveChangeRequestsTotalDollars === 'function') ? computeActiveChangeRequestsTotalDollars(active) : 0;
    btn.innerHTML = `🪙 ${isEs ? 'Cambio' : 'Coin Requests'} <span style="background:var(--amber-zone); color:#0B1220; border-radius:999px; padding:1px 7px; font-size:10.5px; font-weight:900;">${active.length} · $${tot}</span>`;
    btn.style.background = 'rgba(245, 158, 11, 0.14)';
    btn.style.borderColor = 'var(--amber-zone)';
    btn.style.color = 'var(--amber-zone)';
  } else {
    btn.innerHTML = isEs ? '🪙 Solicitudes de Cambio' : '🪙 Coin Requests &amp; History';
    btn.style.background = 'var(--bg-layer-2)';
    btn.style.borderColor = 'var(--card-border)';
    btn.style.color = 'var(--text-main)';
  }
}

function buildCombinedCoinRequestHistoryList() {
  const events = Array.isArray(cashOutChangeRequestHistory) ? cashOutChangeRequestHistory.slice() : [];
  const seenKeys = {};
  events.forEach(ev => {
    seenKeys[`${ev.dateKey}|${ev.denomLabel}|${ev.action}`] = true;
  });

  // Include current state entries (e.g. requests or restocks made before v183)
  Object.values(cashOutActiveChangeRequests || {}).forEach(rec => {
    if (!rec || !rec.denomLabel) return;
    const act = rec.status === 'requested' ? 'requested' : (rec.autoRestocked ? 'auto_restocked' : (rec.status || 'restocked'));
    const dKey = rec.status === 'requested' ? (rec.requestedDate || '') : (rec.clearedDate || rec.requestedDate || '');
    const k = `${dKey}|${rec.denomLabel}|${act}`;
    if (seenKeys[k]) return;
    seenKeys[k] = true;
    events.push({
      id: 'state_' + k,
      ts: Number(rec.updatedAt || rec.clearedAt || rec.requestedAt || 0),
      dateKey: dKey || getLocalDateKey(),
      time: rec.requestedTime || '',
      action: act,
      denomLabel: rec.denomLabel,
      requestQty: Math.max(1, Number(rec.requestQty || 1)),
      by: rec.status === 'requested' ? (rec.requestedBy || 'Staff') : (rec.clearedBy || 'Admin'),
      note: rec.note || (rec.autoRestocked && rec.restockedQtySeen ? `${rec.restockedQtySeen} counted at close` : '')
    });
  });

  // Also include historical cash-out submissions that flagged changeNeeded
  (cashOutEntries || []).slice(0, 40).forEach(e => {
    if (!e || !Array.isArray(e.changeNeeded) || e.changeNeeded.length === 0) return;
    e.changeNeeded.forEach(lbl => {
      const k = `${e.dateKey}|${lbl}|requested`;
      if (seenKeys[k]) return;
      seenKeys[k] = true;
      events.push({
        id: `co_${e.id}_${lbl}`,
        ts: Number(e.createdAt || 0),
        dateKey: e.dateKey || '',
        time: e.submittedTime || '',
        action: 'requested',
        denomLabel: lbl,
        requestQty: 1,
        by: e.cashier || 'Cashier',
        note: 'Flagged during End-of-Day Cash-Out'
      });
    });
  });

  return events.sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0) || String(b.dateKey || '').localeCompare(String(a.dateKey || ''))).slice(0, 40);
}

function openCoinRequestsHistoryModal() {
  if (typeof reconcileAutoRestockedChangeRequestsFromLatestFloat === 'function') {
    reconcileAutoRestockedChangeRequestsFromLatestFloat(false);
  }
  const activeReqs = (typeof getActiveChangeRequestsList === 'function') ? getActiveChangeRequestsList() : [];
  const totalDollars = (typeof computeActiveChangeRequestsTotalDollars === 'function') ? computeActiveChangeRequestsTotalDollars(activeReqs) : 0;
  const histEvents = buildCombinedCoinRequestHistoryList();
  const isEs = (typeof currentLang !== 'undefined' && currentLang === 'es');

  const activeHtml = activeReqs.length === 0
    ? `<div style="padding:12px; background:rgba(16,185,129,0.10); border:1px solid rgba(16,185,129,0.4); border-radius:10px; font-size:12.5px; font-weight:700; color:var(--green-zone);">
         ✓ ${isEs ? 'Nadie tiene solicitudes activas de monedas o billetes en este momento.' : 'No one has an active coin or bill request right now.'}
       </div>`
    : activeReqs.map(r => {
        const esc = String(r.denomLabel || '').replace(/'/g, "\\'");
        const qtyTxt = (typeof formatChangeReqAmountLabel === 'function') ? formatChangeReqAmountLabel(r.denomLabel, r.requestQty || 1) : (`×${r.requestQty || 1}`);
        const whenTxt = (typeof formatFriendlyRequestDay === 'function')
          ? formatFriendlyRequestDay(r.requestedDate || '', r.requestedTime || '')
          : (r.requestedDate || '');
        return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:9px 11px; background:rgba(245,158,11,0.10); border:1.5px solid rgba(245,158,11,0.48); border-left:4px solid var(--amber-zone); border-radius:10px; margin-bottom:7px;">
          <div style="min-width:160px; flex:1;">
            <div style="font-size:13.5px; font-weight:900; color:var(--text-main);">
              <span style="color:var(--amber-zone);">🪙 ${escapeCashOutHtml(r.denomLabel)}</span> — <span style="color:var(--amber-zone);">${escapeCashOutHtml(qtyTxt)}</span>
            </div>
            <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
              ${isEs ? 'Solicitado por' : 'Requested by'} <strong style="color:var(--text-main);">${escapeCashOutHtml(r.requestedBy || 'Staff')}</strong> · ${escapeCashOutHtml(whenTxt)}${r.note ? (' · "' + escapeCashOutHtml(r.note) + '"') : ''}
            </div>
          </div>
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            <button type="button" onclick="document.getElementById('custom-modal').style.display='none'; showAlreadyRequestedChangeBanner('${esc}');" class="co-subtle-toggle-btn" style="font-size:11px; padding:4px 9px; border-color:#38BDF8; color:#38BDF8;">Edit</button>
            <button type="button" onclick="cancelChangeDenomRequest('${esc}', true); openCoinRequestsHistoryModal();" class="co-subtle-toggle-btn active-chip" style="font-size:11px; padding:4px 9px; font-weight:900;">✓ Restocked</button>
          </div>
        </div>`;
      }).join('');

  const quickAddBtns = (typeof CHANGE_REQUEST_CATALOG !== 'undefined' ? CHANGE_REQUEST_CATALOG : []).map(c => {
    const isAct = Boolean(getActiveChangeRequestObj(c.label));
    const esc = c.label.replace(/'/g, "\\'");
    return `<button type="button" onclick="${isAct ? `document.getElementById('custom-modal').style.display='none'; showAlreadyRequestedChangeBanner('${esc}');` : `requestChangeDenomNow('${esc}', '${c.denomId}'); openCoinRequestsHistoryModal();`}" style="padding:4px 9px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer; background:${isAct ? 'rgba(245,158,11,0.18)' : 'var(--bg-layer-2)'}; border:1px solid ${isAct ? 'var(--amber-zone)' : 'var(--card-border)'}; color:${isAct ? 'var(--amber-zone)' : 'var(--text-main)'};">
      ${isAct ? '✓ ' : '+ '}${escapeCashOutHtml(c.label)}
    </button>`;
  }).join('');

  const badgeMeta = {
    requested:      { lbl: 'Requested',      col: 'var(--amber-zone)', bg: 'rgba(245,158,11,0.14)' },
    updated:        { lbl: 'Qty Updated',    col: '#38BDF8',           bg: 'rgba(56,189,248,0.14)' },
    restocked:      { lbl: 'Restocked ✓',    col: 'var(--green-zone)', bg: 'rgba(16,185,129,0.14)' },
    auto_restocked: { lbl: 'Auto-Reset ✓',   col: 'var(--brand-teal)', bg: 'rgba(32,227,178,0.12)' },
    cancelled:      { lbl: 'Cancelled',      col: 'var(--text-muted)', bg: 'var(--bg-layer-2)' }
  };

  const histHtml = histEvents.length === 0
    ? `<div style="padding:12px; text-align:center; font-size:12px; color:var(--text-muted);">No coin or bill request history recorded yet.</div>`
    : histEvents.map(ev => {
        const bm = badgeMeta[ev.action] || badgeMeta.requested;
        const qtyPart = ev.action === 'requested' || ev.action === 'updated'
          ? ` (${(typeof formatChangeReqAmountLabel === 'function') ? formatChangeReqAmountLabel(ev.denomLabel, ev.requestQty || 1) : ('×' + (ev.requestQty || 1))})`
          : '';
        return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:8px 10px; border-bottom:1px solid var(--separator-color); font-size:12px;">
          <div style="min-width:0; flex:1;">
            <div style="font-weight:800; color:var(--text-main);">${escapeCashOutHtml(ev.denomLabel)}<span style="color:${bm.col}; font-weight:700;">${escapeCashOutHtml(qtyPart)}</span></div>
            <div style="font-size:10.5px; color:var(--text-muted); margin-top:1px;">
              <strong>${escapeCashOutHtml(ev.by || 'Staff')}</strong> · ${escapeCashOutHtml(ev.dateKey || '')}${ev.time ? (' ' + escapeCashOutHtml(ev.time)) : ''}${ev.note ? (' · ' + escapeCashOutHtml(ev.note)) : ''}
            </div>
          </div>
          <span style="font-size:10px; font-weight:800; color:${bm.col}; background:${bm.bg}; border:1px solid ${bm.col}; padding:2px 8px; border-radius:999px; white-space:nowrap;">${bm.lbl}</span>
        </div>`;
      }).join('');

  const editorEl = document.getElementById('modal-editor-container');
  if (editorEl) {
    editorEl.style.display = 'block';
    editorEl.innerHTML = `
      <div style="margin-bottom:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:7px;">
          <span style="font-size:11px; font-weight:900; color:var(--amber-zone); text-transform:uppercase; letter-spacing:0.05em;">
            Active Requests (${activeReqs.length}${totalDollars > 0 ? ' · $' + totalDollars : ''})
          </span>
          ${activeReqs.length > 0 ? `<button type="button" onclick="markAllActiveChangeRequestsRestocked(); openCoinRequestsHistoryModal();" class="co-subtle-toggle-btn active-chip" style="font-size:10.5px; padding:3px 9px;">✓ Mark All Restocked</button>` : ''}
        </div>
        ${activeHtml}
      </div>
      <div style="margin-bottom:12px; padding:9px 10px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;">
        <div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:6px;">Quick Request a Roll / Bill Pack:</div>
        <div style="display:flex; flex-wrap:wrap; gap:5px;">${quickAddBtns}</div>
      </div>
      <div>
        <div style="font-size:11px; font-weight:900; color:var(--brand-teal); text-transform:uppercase; letter-spacing:0.05em; margin-bottom:6px;">
          Recent Request History (${histEvents.length})
        </div>
        <div style="max-height:240px; overflow-y:auto; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;">
          ${histHtml}
        </div>
      </div>
    `;
  }
  showModal({
    title: isEs ? '🪙 Solicitudes e Historial de Cambio' : '🪙 Coin & Note Requests + History',
    text: isEs ? 'Revisa rápidamente si alguien ya pidió rollos o billetes y ve el historial reciente.' : 'Check if someone already requested a coin roll and view recent restock history.',
    type: 'custom-editor',
    wide: true,
    showCancel: false,
    confirmLabel: isEs ? 'Cerrar' : 'Done'
  });
}

// =========================================================================
// CLICKABLE "ROLLS: $XX.XX" BREAKDOWN MODAL (EXACT + SMART CANADIAN DECODER)
// =========================================================================
function decodeCanadianCoinRollCombinations(totalDollars) {
  const amt = Math.round(Number(totalDollars || 0) * 100) / 100;
  if (amt <= 0) return { primary: [], alternates: [], remainder: 0 };

  // Single-denomination exact matches (e.g. $10 -> 1× Quarters, 2× Dimes, 5× Nickels)
  const exactSingles = [];
  CANADIAN_COIN_ROLL_SPECS.forEach(sp => {
    const cnt = amt / sp.rollDollars;
    if (cnt >= 1 && Math.abs(cnt - Math.round(cnt)) < 0.001) {
      const q = Math.round(cnt);
      exactSingles.push({ spec: sp, qty: q, dollars: q * sp.rollDollars, coins: q * sp.coinsPerRoll });
    }
  });

  // Greedy fewest-rolls combination (standard bank roll breakdown, e.g. $85 -> $50 + $25 + $10)
  let rem = amt;
  const greedy = [];
  CANADIAN_COIN_ROLL_SPECS.forEach(sp => {
    if (rem + 0.001 >= sp.rollDollars) {
      const q = Math.floor((rem + 0.001) / sp.rollDollars);
      if (q > 0) {
        greedy.push({ spec: sp, qty: q, dollars: q * sp.rollDollars, coins: q * sp.coinsPerRoll });
        rem = Math.round((rem - q * sp.rollDollars) * 100) / 100;
      }
    }
  });

  const primary = greedy;
  const alternates = exactSingles.filter(ex => {
    if (primary.length === 1 && primary[0].spec.id === ex.spec.id && primary[0].qty === ex.qty) return false;
    return true;
  });

  return { primary, alternates, remainder: rem };
}

function saveConfirmedRollsBreakdownForEntry(entryId, rollsObj) {
  const entry = (cashOutEntries || []).find(e => e.id === entryId);
  if (!entry) return;
  const clean = {};
  let total = 0;
  CANADIAN_COIN_ROLL_SPECS.forEach(sp => {
    const q = Math.max(0, parseInt(rollsObj[sp.id], 10) || 0);
    if (q > 0) {
      clean[sp.id] = q;
      total += q * sp.rollDollars;
    }
  });
  entry.coinRollCounts = clean;
  if (total > 0) entry.coinRollsTotal = Math.round(total * 100) / 100;
  entry.updatedAt = Date.now();
  if (typeof saveCashOutProtectedVault === 'function') saveCashOutProtectedVault(false);
  saveSombrerosState(true);
  if (typeof renderAdminLatestRegisterFloatPanel === 'function') renderAdminLatestRegisterFloatPanel();
  if (typeof renderAdminCashOutReconciliation === 'function' && document.getElementById('view-cashout')?.classList.contains('active')) {
    renderAdminCashOutReconciliation();
  }
  showTopToast({
    title: '✓ Coin Rolls Saved',
    message: `Saved exact roll breakdown (${fmtCad(entry.coinRollsTotal)}) for ${entry.dateKey}.`,
    variant: 'ordered',
    durationMs: 2600
  });
}

function openClosingFloatRollsBreakdownModal(entryId, fallbackTotalDollars) {
  const entry = entryId ? (cashOutEntries || []).find(e => e.id === entryId) : null;
  const totalDollars = Number((entry && entry.coinRollsTotal) || fallbackTotalDollars || 0);
  const savedCounts = (entry && entry.coinRollCounts && typeof entry.coinRollCounts === 'object') ? entry.coinRollCounts : null;
  const hasSavedExact = Boolean(savedCounts && Object.values(savedCounts).some(v => Number(v || 0) > 0));
  const isAdm = isAdminUser(currentLoggedInUser);

  let bodyHtml = '';
  if (hasSavedExact) {
    const rows = CANADIAN_COIN_ROLL_SPECS.map(sp => {
      const q = parseInt(savedCounts[sp.id], 10) || 0;
      if (q <= 0) return '';
      const sub = q * sp.rollDollars;
      const coins = q * sp.coinsPerRoll;
      return `<div style="display:flex; justify-content:space-between; align-items:center; padding:9px 11px; background:var(--bg-dark); border:1px solid var(--card-border); border-left:3.5px solid var(--brand-teal); border-radius:9px; margin-bottom:6px;">
        <div>
          <div style="font-size:13.5px; font-weight:800; color:var(--text-main);">${q}× ${sp.label} Roll${q === 1 ? '' : 's'}</div>
          <div style="font-size:11px; color:var(--text-muted);">${coins} coins total ($${sp.rollDollars}/roll)</div>
        </div>
        <strong style="font-size:14.5px; color:var(--brand-teal);">${fmtCad(sub)}</strong>
      </div>`;
    }).filter(Boolean).join('');

    bodyHtml = `
      <div style="font-size:11px; font-weight:800; color:var(--green-zone); text-transform:uppercase; margin-bottom:7px;">
        ✓ Exact Coin Rolls Logged at Close (${fmtCad(totalDollars)})
      </div>
      ${rows}
    `;
  } else {
    const decoded = decodeCanadianCoinRollCombinations(totalDollars);
    const primaryRows = decoded.primary.map(item => `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:9px 11px; background:var(--bg-dark); border:1px solid rgba(32,227,178,0.45); border-left:4px solid var(--brand-teal); border-radius:9px; margin-bottom:6px;">
        <div>
          <div style="font-size:14px; font-weight:900; color:var(--text-main);">${item.qty}× ${item.spec.label} Roll${item.qty === 1 ? '' : 's'}</div>
          <div style="font-size:11px; color:var(--text-muted);">${item.coins} coins ($${item.spec.rollDollars} per roll)</div>
        </div>
        <strong style="font-size:15px; color:var(--brand-teal);">${fmtCad(item.dollars)}</strong>
      </div>
    `).join('');

    const altRows = decoded.alternates.length > 0
      ? `<div style="margin-top:9px; padding:8px 10px; background:var(--bg-layer-2); border:1px solid var(--card-border); border-radius:9px;">
          <div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:4px;">Or Possibly (Other Exact Canadian Roll Combos for ${fmtCad(totalDollars)}):</div>
          ${decoded.alternates.map(al => `<div style="font-size:11.5px; color:var(--text-secondary); padding:2px 0;">• <strong>${al.qty}× ${al.spec.label}</strong> (${al.coins} coins · $${al.spec.rollDollars}/roll)</div>`).join('')}
        </div>`
      : '';

    bodyHtml = `
      <div style="font-size:11px; font-weight:800; color:var(--amber-zone); text-transform:uppercase; margin-bottom:7px;">
        Most Likely Breakdown for ${fmtCad(totalDollars)} in Coin Rolls
      </div>
      ${primaryRows || `<div style="padding:10px; background:var(--bg-dark); border-radius:9px; font-size:12.5px; color:var(--text-muted);">Custom roll amount: ${fmtCad(totalDollars)}</div>`}
      ${decoded.remainder > 0 ? `<div style="font-size:11px; color:var(--amber-zone); margin-top:4px;">+ ${fmtCad(decoded.remainder)} partial/unassigned roll value</div>` : ''}
      ${altRows}
      <div style="font-size:10.5px; color:var(--text-muted); margin-top:8px;">
        New cash-outs starting from v183 automatically save the exact coin roll buttons tapped by the cashier.
      </div>
    `;
  }

  // Optional 1-tap Admin editor to confirm/assign exact rolls on this entry
  let editBlock = '';
  if (isAdm && entry) {
    const initCounts = hasSavedExact ? savedCounts : (() => {
      const dec = decodeCanadianCoinRollCombinations(totalDollars);
      const m = {};
      dec.primary.forEach(p => { m[p.spec.id] = p.qty; });
      return m;
    })();
    const inputsHtml = CANADIAN_COIN_ROLL_SPECS.map(sp => `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:5px 0; border-bottom:1px solid var(--separator-color); font-size:12px;">
        <span><strong>${sp.label}</strong> <span style="color:var(--text-muted);">($${sp.rollDollars}/roll)</span></span>
        <input type="number" min="0" max="20" id="roll-edit-${sp.id}" value="${parseInt(initCounts[sp.id], 10) || 0}" class="co-denom-input" style="width:62px; padding:4px; font-size:13px;">
      </div>
    `).join('');
    editBlock = `
      <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--card-border);">
        <button type="button" onclick="const d=document.getElementById('roll-edit-drawer'); if(d) d.style.display=d.style.display==='none'?'block':'none';" class="co-subtle-toggle-btn" style="font-size:11px;">
          ✎ ${hasSavedExact ? 'Edit Saved Rolls ▾' : 'Confirm / Save Exact Rolls for This Entry ▾'}
        </button>
        <div id="roll-edit-drawer" style="display:none; margin-top:8px; padding:9px 11px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;">
          ${inputsHtml}
          <button type="button" onclick="const obj={}; CANADIAN_COIN_ROLL_SPECS.forEach(sp=>{ obj[sp.id]=document.getElementById('roll-edit-'+sp.id)?.value||0; }); saveConfirmedRollsBreakdownForEntry('${String(entry.id).replace(/'/g, "\\'")}', obj); document.getElementById('custom-modal').style.display='none';" class="btn btn-green" style="width:100%; margin-top:8px; padding:8px; font-size:12px; border-radius:8px;">
            Save Exact Rolls ✓
          </button>
        </div>
      </div>
    `;
  }

  const editorEl = document.getElementById('modal-editor-container');
  if (editorEl) {
    editorEl.style.display = 'block';
    editorEl.innerHTML = bodyHtml + editBlock;
  }
  const metaSub = entry
    ? `${entry.dateKey} · Closed by ${entry.cashier || 'Staff'} · Total Rolls: ${fmtCad(totalDollars)}`
    : `Total Coin Rolls: ${fmtCad(totalDollars)}`;
  showModal({
    title: '🪙 Closing Float — Coin Rolls Breakdown',
    text: metaSub,
    type: 'custom-editor',
    showCancel: false,
    confirmLabel: 'Close'
  });
}

// Wrap coin request mutations so EVERY request / qty change / restock / auto-reset is recorded in history & updates top button!
(function initV183CoinHistoryHooks() {
  if (typeof requestChangeDenomNow === 'function' && !requestChangeDenomNow._v183Hist) {
    const _origReq = requestChangeDenomNow;
    requestChangeDenomNow = function(denomLabel, denomId, qtyNow) {
      logChangeRequestHistoryEvent('requested', denomLabel, { requestQty: 1, note: qtyNow !== undefined ? `${qtyNow} left in float` : '' });
      const r = _origReq.apply(this, arguments);
      updateCashOutTopCoinRequestsBtnUI();
      return r;
    };
    requestChangeDenomNow._v183Hist = true;
  }

  if (typeof cancelChangeDenomRequest === 'function' && !cancelChangeDenomRequest._v183Hist) {
    const _origCan = cancelChangeDenomRequest;
    cancelChangeDenomRequest = function(denomLabel, markAsRestocked) {
      logChangeRequestHistoryEvent(markAsRestocked ? 'restocked' : 'cancelled', denomLabel, {});
      const r = _origCan.apply(this, arguments);
      updateCashOutTopCoinRequestsBtnUI();
      return r;
    };
    cancelChangeDenomRequest._v183Hist = true;
  }

  if (typeof updateActiveChangeRequestQty === 'function' && !updateActiveChangeRequestQty._v183Hist) {
    const _origUpd = updateActiveChangeRequestQty;
    updateActiveChangeRequestQty = function(encodedDenom, explicitNewQty) {
      const lbl = decodeURIComponent(encodedDenom);
      const inp = document.getElementById('dup-chg-qty-inp');
      const nextQ = (explicitNewQty !== undefined && explicitNewQty !== null) ? Number(explicitNewQty) : Number(inp ? inp.value : 1);
      logChangeRequestHistoryEvent('updated', lbl, { requestQty: nextQ });
      const r = _origUpd.apply(this, arguments);
      updateCashOutTopCoinRequestsBtnUI();
      return r;
    };
    updateActiveChangeRequestQty._v183Hist = true;
  }

  if (typeof markAllActiveChangeRequestsRestocked === 'function' && !markAllActiveChangeRequestsRestocked._v183Hist) {
    const _origAll = markAllActiveChangeRequestsRestocked;
    markAllActiveChangeRequestsRestocked = function() {
      const act = getActiveChangeRequestsList();
      act.forEach(item => logChangeRequestHistoryEvent('restocked', item.denomLabel, { requestQty: item.requestQty || 1, note: 'Cleared via Restock All' }));
      const r = _origAll.apply(this, arguments);
      updateCashOutTopCoinRequestsBtnUI();
      return r;
    };
    markAllActiveChangeRequestsRestocked._v183Hist = true;
  }

  if (typeof autoResetRestockedChangeRequestsFromClosingFloat === 'function' && !autoResetRestockedChangeRequestsFromClosingFloat._v183Hist) {
    const _origAuto = autoResetRestockedChangeRequestsFromClosingFloat;
    autoResetRestockedChangeRequestsFromClosingFloat = function(entry, isRetroactive) {
      const cleared = _origAuto.apply(this, arguments) || [];
      cleared.forEach(c => {
        logChangeRequestHistoryEvent('auto_restocked', c.denomLabel, {
          by: 'Auto (Closing Float)',
          dateKey: (entry && entry.dateKey) || getLocalDateKey(),
          note: `${c.qty} counted at close`
        });
      });
      if (cleared.length > 0) updateCashOutTopCoinRequestsBtnUI();
      return cleared;
    };
    autoResetRestockedChangeRequestsFromClosingFloat._v183Hist = true;
  }

  if (typeof submitDashboardCoinsQuickRequest === 'function' && !submitDashboardCoinsQuickRequest._v183Hist) {
    const _origDashSub = submitDashboardCoinsQuickRequest;
    submitDashboardCoinsQuickRequest = function() {
      try {
        const draft = (typeof _dashboardCoinsDraftQty === 'object' && _dashboardCoinsDraftQty) ? Object.assign({}, _dashboardCoinsDraftQty) : {};
        Object.keys(draft).forEach(lbl => {
          const q = Number(draft[lbl] || 0);
          if (q > 0) logChangeRequestHistoryEvent('requested', lbl, { requestQty: q, note: 'Dashboard Quick Request' });
        });
      } catch (e) {}
      const r = _origDashSub.apply(this, arguments);
      updateCashOutTopCoinRequestsBtnUI();
      return r;
    };
    submitDashboardCoinsQuickRequest._v183Hist = true;
  }

  if (typeof refreshAllChangeRequestUIs === 'function' && !refreshAllChangeRequestUIs._v183Hist) {
    const _origRef = refreshAllChangeRequestUIs;
    refreshAllChangeRequestUIs = function() {
      const r = _origRef.apply(this, arguments);
      updateCashOutTopCoinRequestsBtnUI();
      return r;
    };
    refreshAllChangeRequestUIs._v183Hist = true;
  }
})();




function removeCombinedOrderItemByKey(normKey) {
  if (!normKey) return;
  const built = buildCombinedOpenOrdersData();
  const target = built.allItems.find(x => x.normKey === normKey);
  if (!target) return;
  let removedAny = false;
  (target.sessionRefs || []).forEach(ref => {
    const sess = sessionHistory[ref.sessionIdx];
    if (!sess || !sess.items || !sess.items[ref.itemKey]) return;
    delete sess.items[ref.itemKey];
    removedAny = true;
    const remKeys = Object.keys(sess.items);
    if (remKeys.length === 0) {
      sess.orderStatus = 'cancelled';
      sess.cancelledBy = currentLoggedInUser || 'Staff';
    } else if (typeof recomputeSessionOrderStatusFromItems === 'function') {
      recomputeSessionOrderStatusFromItems(sess);
    }
    sess.updatedAt = Date.now();
  });
  delete _histManualItemChoices[normKey];
  delete _histQtyOverrides[normKey];
  delete _histSelectedKeys[normKey];
  delete _histDismissedDups[normKey];
  if (!removedAny) return;
  if (typeof reconcileActiveOrderTrackersFromSessions === 'function') reconcileActiveOrderTrackersFromSessions();
  if (typeof recordImmutableManualEntry === 'function') {
    recordImmutableManualEntry('orders', 'order_item_removed', `Removed ${target.name} from active order list`, { normKey });
  }
  saveSombrerosState(true);
  if (typeof refreshAllOrderingViewsUI === 'function') refreshAllOrderingViewsUI();
  if (typeof renderHistoryView === 'function' && document.getElementById('view-history')?.classList.contains('active')) {
    renderHistoryView();
  }
  showTopToast({
    title: '✕ Order Item Removed',
    message: `${typeof tItem === 'function' ? tItem(target.name) : target.name} removed without marking delivered.`,
    variant: 'amber',
    durationMs: 2400
  });
}

(function initSwipeToCloseSideMenu() {
  const menu = document.getElementById('sideMenu');
  if (!menu || menu._v184SwipeBound) return;
  menu._v184SwipeBound = true;
  let startX = 0, startY = 0, curX = 0, dragging = false;

  menu.addEventListener('touchstart', (e) => {
    if (!e.touches || !e.touches.length || !menu.classList.contains('open')) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    curX = 0;
    dragging = true;
    menu.style.transition = 'none';
  }, { passive: true });

  menu.addEventListener('touchmove', (e) => {
    if (!dragging || !e.touches || !e.touches.length) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;
    if (dx < -10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      curX = Math.max(-300, dx);
      menu.style.transform = `translateX(${curX}px)`;
    }
  }, { passive: true });

  menu.addEventListener('touchend', () => {
    if (!dragging) return;
    dragging = false;
    menu.style.transition = 'left 0.3s ease, transform 0.2s ease';
    if (curX < -65) {
      menu.style.transform = '';
      menu.classList.remove('open');
    } else {
      menu.style.transform = '';
    }
    curX = 0;
  }, { passive: true });

  // Also tap outside the open burger menu to close easily on any screen
  document.addEventListener('click', (e) => {
    if (!menu.classList.contains('open')) return;
    if (menu.contains(e.target)) return;
    if (e.target.closest && e.target.closest('.hamburger')) return;
    menu.classList.remove('open');
  });
})();


// FINAL BOOTSTRAP (Runs after js_core + js_ops + js_modules are all loaded)
// =========================================================================
window.onload = bootSombrerosApp;
if (document.readyState === 'complete' || document.readyState === 'interactive') {
setTimeout(bootSombrerosApp, 0);
}

// ============================================================================
// FULL-STORE STOCK COUNT UI CONTROLLER (Admin-Gated + First-Count Jump Friendly)
// ============================================================================
let sscDraftItems = [];
let sscCatalogCache = [];

function isCurrentUserAdminForStockCount_() {
  const role = String(window.SOMBREROS_ACTIVE_ROLE || localStorage.getItem('sombreros_active_role') || '').toLowerCase();
  const user = String(window.SOMBREROS_ACTIVE_USER || localStorage.getItem('sombreros_active_user') || '').toLowerCase();
  return role === 'admin' || user === 'patricia' || user === 'benedict' || user === 'admin';
}

function openStoreStockCountView() {
  if (!isCurrentUserAdminForStockCount_()) {
    if (typeof showToast === 'function') {
      showToast('Admin PIN / Admin role required for Full-Store Stock Count.', 'warn');
    } else {
      alert('Admin PIN / Admin role required for Full-Store Stock Count.');
    }
    if (typeof openPinLoginOverlay === 'function') openPinLoginOverlay();
    return;
  }
  if (typeof switchView === 'function') switchView('store-stock-count');
  refreshStoreStockCountUi();
}

function refreshStoreStockCountUi() {
  const cfg = (typeof auphanConfig === 'object' && auphanConfig) ? auphanConfig : {};
  const enabled = Boolean(cfg.allowStockCountWrite);
  const toggleEl = document.getElementById('ssc-allow-write-toggle');
  const badgeEl = document.getElementById('ssc-write-badge');
  if (toggleEl) toggleEl.checked = enabled;
  if (badgeEl) {
    badgeEl.textContent = enabled ? 'Write Lock: ON (Count Window)' : 'Write Lock: OFF (Safe)';
    badgeEl.style.color = enabled ? 'var(--green-zone)' : 'var(--amber-zone)';
  }
  renderStoreStockCountTable();
}

function toggleStoreStockWriteFlag(checked) {
  if (!isCurrentUserAdminForStockCount_()) {
    refreshStoreStockCountUi();
    return;
  }
  if (typeof auphanConfig !== 'object' || !auphanConfig) window.auphanConfig = {};
  auphanConfig.allowStockCountWrite = Boolean(checked);
  if (typeof saveSombrerosState === 'function') saveSombrerosState();
  refreshStoreStockCountUi();
  const banner = document.getElementById('ssc-status-banner');
  if (banner) {
    banner.textContent = checked
      ? 'Stock Count push enabled for this count window. Remember to toggle OFF when finished.'
      : 'Stock Count push locked (OFF). Dry Run preview still works anytime.';
  }
}

function lookupStoreStockItemBySku() {
  const skuEl = document.getElementById('ssc-sku-input');
  const prodEl = document.getElementById('ssc-prod-input');
  const prevEl = document.getElementById('ssc-prev-input');
  const banner = document.getElementById('ssc-status-banner');
  const querySku = String((skuEl && skuEl.value) || '').trim().toLowerCase();
  const queryName = String((prodEl && prodEl.value) || '').trim().toLowerCase();

  const tryMatch = (list) => {
    if (!Array.isArray(list) || !list.length) return null;
    if (querySku) {
      const mSku = list.find(it => String(it.sku || '').trim().toLowerCase() === querySku);
      if (mSku) return mSku;
    }
    if (queryName) {
      const mName = list.find(it => String(it.product || '').trim().toLowerCase().indexOf(queryName) !== -1);
      if (mName) return mName;
    }
    return null;
  };

  const localMatch = tryMatch(sscCatalogCache);
  if (localMatch) {
    if (skuEl && localMatch.sku) skuEl.value = localMatch.sku;
    if (prodEl && localMatch.product) prodEl.value = localMatch.product;
    if (prevEl && localMatch.stock !== undefined && localMatch.stock !== null) prevEl.value = localMatch.stock;
    if (banner) banner.textContent = 'Matched "' + localMatch.product + '" (POS stock: ' + localMatch.stock + ').';
    return;
  }

  if (typeof callAppsScriptApi === 'function') {
    if (banner) banner.textContent = 'Fetching Auphan catalog...';
    callAppsScriptApi('getAuphanCatalog', {}, function(res) {
      if (res && res.ok && Array.isArray(res.items)) {
        sscCatalogCache = res.items;
        const found = tryMatch(sscCatalogCache);
        if (found) {
          if (skuEl && found.sku) skuEl.value = found.sku;
          if (prodEl && found.product) prodEl.value = found.product;
          if (prevEl && found.stock !== undefined && found.stock !== null) prevEl.value = found.stock;
          if (banner) banner.textContent = 'Matched "' + found.product + '" (POS stock: ' + found.stock + ').';
        } else if (banner) {
          banner.textContent = 'Catalog loaded (' + sscCatalogCache.length + ' items) — enter product name & counted qty manually if new.';
        }
      } else if (banner) {
        banner.textContent = (res && res.error) || 'Could not load Auphan catalog; manual entry still works.';
      }
    });
  }
}

function addStoreStockCountRow() {
  const skuEl = document.getElementById('ssc-sku-input');
  const prodEl = document.getElementById('ssc-prod-input');
  const prevEl = document.getElementById('ssc-prev-input');
  const qtyEl = document.getElementById('ssc-qty-input');
  const banner = document.getElementById('ssc-status-banner');

  const sku = String((skuEl && skuEl.value) || '').trim();
  const product = String((prodEl && prodEl.value) || '').trim();
  const prevRaw = prevEl ? prevEl.value : '';
  const qtyRaw = qtyEl ? qtyEl.value : '';
  const countedQty = Number(qtyRaw);

  if (!product && !sku) {
    if (banner) banner.textContent = 'Enter a SKU or Product Name first.';
    return;
  }
  if (qtyRaw === '' || !isFinite(countedQty) || countedQty < 0) {
    if (banner) banner.textContent = 'Enter a valid Counted Qty (0 or higher).';
    return;
  }

  const previousStock = (prevRaw !== '' && isFinite(Number(prevRaw))) ? Number(prevRaw) : null;
  sscDraftItems.push({
    sku: sku,
    product: product || ('SKU ' + sku),
    previousStock: previousStock,
    countedQty: countedQty
  });

  if (skuEl) skuEl.value = '';
  if (prodEl) prodEl.value = '';
  if (prevEl) prevEl.value = '';
  if (qtyEl) qtyEl.value = '';
  if (skuEl) skuEl.focus();
  if (banner) banner.textContent = 'Added to batch (' + sscDraftItems.length + ' item(s)).';
  renderStoreStockCountTable();
}

function removeStoreStockCountRow(idx) {
  sscDraftItems.splice(idx, 1);
  renderStoreStockCountTable();
}

function clearStoreStockCountDraft() {
  sscDraftItems = [];
  const warnBox = document.getElementById('ssc-warnings-box');
  if (warnBox) { warnBox.style.display = 'none'; warnBox.innerHTML = ''; }
  renderStoreStockCountTable();
}

function renderStoreStockCountTable() {
  const tbody = document.getElementById('ssc-items-tbody');
  if (!tbody) return;
  if (!sscDraftItems.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="padding:10px; color:var(--text-muted); text-align:center;">No items in current count batch yet.</td></tr>';
    return;
  }
  tbody.innerHTML = sscDraftItems.map((it, idx) => {
    const prevTxt = (it.previousStock !== null && it.previousStock !== undefined) ? String(it.previousStock) : '—';
    const deltaTxt = (it.previousStock !== null && it.previousStock !== undefined)
      ? ((it.countedQty - it.previousStock >= 0 ? '+' : '') + Math.round((it.countedQty - it.previousStock) * 100) / 100)
      : '—';
    return '<tr style="border-bottom:1px solid rgba(255,255,255,0.06);">' +
      '<td style="padding:6px 8px;">' + (it.sku || '—') + '</td>' +
      '<td style="padding:6px 8px; font-weight:700;">' + (it.product || '') + '</td>' +
      '<td style="padding:6px 8px;">' + prevTxt + '</td>' +
      '<td style="padding:6px 8px; font-weight:800; color:var(--brand-teal);">' + it.countedQty + '</td>' +
      '<td style="padding:6px 8px;">' + deltaTxt + '</td>' +
      '<td style="padding:6px 8px;"><button type="button" onclick="removeStoreStockCountRow(' + idx + ')" style="background:none;border:none;color:var(--red-zone);font-weight:800;cursor:pointer;">✕</button></td>' +
      '</tr>';
  }).join('');
}

function submitStoreStockCountBatch() {
  const banner = document.getElementById('ssc-status-banner');
  const warnBox = document.getElementById('ssc-warnings-box');
  const dryRun = Boolean(document.getElementById('ssc-dry-run-toggle') && document.getElementById('ssc-dry-run-toggle').checked);
  const confirmOutliers = Boolean(document.getElementById('ssc-confirm-outliers') && document.getElementById('ssc-confirm-outliers').checked);
  const maxSingleQty = Number((document.getElementById('ssc-max-single') && document.getElementById('ssc-max-single').value) || 250);
  const maxJumpFactor = Number((document.getElementById('ssc-max-jump') && document.getElementById('ssc-max-jump').value) || 10);

  if (!sscDraftItems.length) {
    if (banner) banner.textContent = 'Add at least one counted item first.';
    return;
  }
  if (typeof callAppsScriptApi !== 'function') {
    if (banner) banner.textContent = 'API helper not available in this context.';
    return;
  }

  if (banner) banner.textContent = dryRun ? 'Running dry-run validation...' : 'Pushing store stock count...';
  callAppsScriptApi('pushStoreStockCount', {
    items: sscDraftItems,
    dryRun: dryRun,
    confirmOutliers: confirmOutliers,
    maxSingleQty: maxSingleQty,
    maxJumpFactor: maxJumpFactor
  }, function(res) {
    if (!res || !res.ok) {
      if (warnBox && res && Array.isArray(res.warnings) && res.warnings.length) {
        warnBox.style.display = 'block';
        warnBox.innerHTML = '<strong>Sanity Check Warnings:</strong><ul style="margin:6px 0 0 18px;">' +
          res.warnings.map(w => '<li>' + w + '</li>').join('') + '</ul>';
      }
      if (banner) banner.textContent = (res && res.error) || 'Validation stopped.';
      return;
    }
    if (warnBox) { warnBox.style.display = 'none'; warnBox.innerHTML = ''; }
    if (banner) {
      banner.textContent = res.dryRun
        ? ('Dry-run passed (' + res.validatedCount + ' item(s)). Nothing saved.')
        : ('Saved batch ' + res.batchId + ' (' + res.validatedCount + ' item(s)).');
    }
  });
}


// =========================================================================
// v191: 24-HOUR TEMPORARY ADMIN PIN (SETTINGS -> SECURITY + ACTIVITY TRAIL)
// =========================================================================
var _tempAdminPinServerState = { activePin: null, auditLog: [], serverSupported: true, loaded: false };
var _tempAdminPinCountdownTimerId = null;

function formatTempPinDateTimeV191(ts) {
  if (!ts) return '—';
  const d = new Date(Number(ts));
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatTempPinRemainingV191(expiresAt) {
  const diff = Number(expiresAt || 0) - Date.now();
  if (diff <= 0) return 'Expired';
  const totalMins = Math.floor(diff / 60000);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${hrs}h ${mins}m left`;
}

function isCurrentSessionTempAdminV191() {
  try {
    const s = (typeof getStoredAuthSession === 'function') ? getStoredAuthSession() : null;
    if (s && s.isTempAdminPin) return true;
  } catch (e) {}
  return String(currentLoggedInUser || '').indexOf('Temp Admin') === 0;
}

function callTempAdminPinBackendV191(actionName, extraPayload, cb) {
  const done = (res) => { if (typeof cb === 'function') cb(res || { ok: false }); };
  if (typeof isRunningInsideGoogleAppsScript === 'function' && isRunningInsideGoogleAppsScript()) {
    try {
      const runner = google.script.run
        .withSuccessHandler(done)
        .withFailureHandler(err => done({ ok: false, error: String(err) }));
      if (actionName === 'getTempAdminPinStatus') runner.getTempAdminPinStatus();
      else if (actionName === 'generateTempAdminPin') runner.generateTempAdminPin(currentLoggedInUser || 'Admin');
      else if (actionName === 'revokeTempAdminPin') runner.revokeTempAdminPin(currentLoggedInUser || 'Admin');
      else if (actionName === 'clearTempAdminPinLog') runner.clearTempAdminPinLog();
      else done({ ok: false, error: 'Unknown temp PIN action: ' + actionName });
    } catch (e) {
      done({ ok: false, error: String(e) });
    }
    return;
  }
  if (!cloudWebAppUrl) {
    done({ ok: false, error: 'Cloud Web App URL is not configured on this device.' });
    return;
  }
  fetch(cloudWebAppUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ action: actionName }, extraPayload || {}))
  })
    .then(r => r.json())
    .then(done)
    .catch(err => done({ ok: false, error: String(err) }));
}

function renderAdminTempPinPanelUI() {
  const statusBox = document.getElementById('admin-temp-pin-status-box');
  const auditBox = document.getElementById('admin-temp-pin-audit-box');
  const genBtn = document.getElementById('admin-temp-pin-gen-btn');
  if (!statusBox || !auditBox) return;

  const isTempSess = isCurrentSessionTempAdminV191();
  if (genBtn) {
    genBtn.style.display = isTempSess ? 'none' : '';
  }

  let active = _tempAdminPinServerState.activePin;
  if (active && Number(active.expiresAt || 0) <= Date.now()) {
    active = null;
    _tempAdminPinServerState.activePin = null;
  }

  if (genBtn && !isTempSess) {
    genBtn.innerText = active ? '↻ Regenerate 24-Hr PIN' : '+ Generate 24-Hr PIN';
  }

  if (isTempSess) {
    statusBox.innerHTML = `<div style="background:var(--bg-dark); border:1px solid var(--amber-zone); border-radius:9px; padding:10px 12px; font-size:11.5px; color:var(--amber-zone); font-weight:700; line-height:1.4;">
      Signed in using a 24-hour Temporary Admin PIN. Only permanent admins (Patricia or Benedict) can generate or revoke temporary PINs.
    </div>`;
    auditBox.innerHTML = '';
    return;
  }

  const backendWarn = !_tempAdminPinServerState.serverSupported
    ? `<div style="margin-bottom:8px; padding:8px 10px; border-radius:8px; background:rgba(245,158,11,0.12); border:1px solid var(--amber-zone); font-size:11px; color:var(--amber-zone); line-height:1.4;">
         Paste <strong>Code-v164.js</strong> into Google Apps Script (<code>Code.gs</code>) and redeploy a new version to activate live 24-hour Temporary Admin PINs across all devices.
       </div>`
    : '';

  const esc = (typeof escapeCashOutHtml === 'function')
    ? escapeCashOutHtml
    : (s) => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  statusBox.innerHTML = backendWarn + (active
    ? `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; background:var(--bg-dark); border:1px solid var(--green-zone); border-radius:10px; padding:12px 14px;">
         <div>
           <div style="font-size:10px; font-weight:800; color:var(--green-zone); text-transform:uppercase; letter-spacing:0.05em;">Active 24-Hr Temporary Admin PIN · Unlimited Uses</div>
           <div style="display:flex; align-items:center; gap:9px; flex-wrap:wrap; margin-top:4px;">
             <span style="font-size:25px; font-weight:900; font-family:monospace; letter-spacing:4px; color:var(--text-main);">${esc(active.pin)}</span>
             <span style="font-size:11px; font-weight:800; color:var(--brand-teal); background:var(--bg-layer-2); border:1px solid var(--card-border); padding:2px 8px; border-radius:999px;">${esc(formatTempPinRemainingV191(active.expiresAt))}</span>
             <span style="font-size:11px; color:var(--text-muted);">Uses: <strong style="color:var(--text-main);">${Number(active.useCount || 0)}</strong></span>
           </div>
           <div style="font-size:11px; color:var(--text-muted); margin-top:4px;">
             Created by <strong>${esc(active.createdBy || 'Admin')}</strong> · Expires <strong>${esc(formatTempPinDateTimeV191(active.expiresAt))}</strong>
           </div>
         </div>
         <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
           <button type="button" onclick="copyActiveTempAdminPin()" class="co-subtle-toggle-btn" style="border-color:var(--brand-teal); color:var(--brand-teal); padding:7px 12px;">📋 Copy PIN</button>
           <button type="button" onclick="triggerRevokeTempAdminPin()" class="co-subtle-toggle-btn" style="border-color:rgba(239,68,68,0.55); color:var(--red-zone); padding:7px 12px;">✕ Revoke PIN</button>
         </div>
       </div>`
    : `<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px; padding:10px 12px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
         <span style="font-size:11.5px; color:var(--text-muted); line-height:1.4;">No active temporary PIN. Generate one to text a staff member 24-hour admin access without sharing your permanent PIN.</span>
         <span style="font-size:10px; font-weight:800; color:var(--text-muted); background:var(--bg-layer-2); border:1px solid var(--card-border); padding:2px 8px; border-radius:999px;">Inactive</span>
       </div>`);

  const log = Array.isArray(_tempAdminPinServerState.auditLog) ? _tempAdminPinServerState.auditLog : [];
  const rowsHtml = log.length === 0
    ? `<div style="font-size:11px; color:var(--text-muted); padding:7px 2px;">No temporary PIN activity logged yet.</div>`
    : log.slice(0, 20).map(ev => {
        const type = String(ev.event || 'log').toLowerCase();
        const col = type === 'generated'
          ? 'var(--green-zone)'
          : (type === 'used' ? '#38BDF8' : (type === 'revoked' ? 'var(--red-zone)' : 'var(--amber-zone)'));
        return `<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; padding:6px 0; border-bottom:1px solid var(--separator-color); font-size:11px;">
          <div style="flex:1; min-width:0; line-height:1.35;">
            <span style="font-size:9.5px; font-weight:900; color:${col}; border:1px solid ${col}; padding:1px 5px; border-radius:4px; margin-right:5px;">${esc(type.toUpperCase())}</span>
            <span style="color:var(--text-main);">${esc(ev.detail || '')}</span>
          </div>
          <span style="color:var(--text-muted); white-space:nowrap; flex-shrink:0;">${esc(ev.actor || '')} · ${esc(formatTempPinDateTimeV191(ev.ts))}</span>
        </div>`;
      }).join('');

  auditBox.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
      <span style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.05em;">Temporary PIN Activity Trail</span>
      ${log.length > 0 ? `<button type="button" onclick="triggerClearTempPinAuditLog()" style="background:none; border:none; color:var(--text-muted); font-size:10px; font-weight:700; cursor:pointer; text-decoration:underline;">Clear Trail</button>` : ''}
    </div>
    <div style="max-height:175px; overflow-y:auto; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:4px 10px;">
      ${rowsHtml}
    </div>`;

  if (!_tempAdminPinCountdownTimerId) {
    _tempAdminPinCountdownTimerId = setInterval(() => {
      const sv = document.getElementById('view-settings');
      if (sv && sv.classList.contains('active') && document.getElementById('admin-temp-pin-status-box')) {
        renderAdminTempPinPanelUI();
      }
    }, 30000);
  }
}

function loadTempAdminPinStatusFromServer() {
  if (!isAdminUser(currentLoggedInUser) || isCurrentSessionTempAdminV191()) {
    renderAdminTempPinPanelUI();
    return;
  }
  callTempAdminPinBackendV191('getTempAdminPinStatus', {}, (res) => {
    if (res && res.ok) {
      _tempAdminPinServerState = {
        activePin: res.activePin || null,
        auditLog: Array.isArray(res.auditLog) ? res.auditLog : [],
        serverSupported: true,
        loaded: true
      };
    } else if (res && String(res.error || '').indexOf('Unknown action') !== -1) {
      _tempAdminPinServerState.serverSupported = false;
    }
    renderAdminTempPinPanelUI();
  });
}

function triggerGenerateTempAdminPin() {
  if (isCurrentSessionTempAdminV191()) {
    showInfo('Only permanent admins (Patricia or Benedict) can generate a 24-hour Temporary Admin PIN.');
    return;
  }
  const genBtn = document.getElementById('admin-temp-pin-gen-btn');
  if (genBtn) {
    genBtn.disabled = true;
    genBtn.innerText = 'Generating…';
  }
  callTempAdminPinBackendV191('generateTempAdminPin', {}, (res) => {
    if (genBtn) genBtn.disabled = false;
    if (res && res.ok && res.activePin) {
      _tempAdminPinServerState = {
        activePin: res.activePin,
        auditLog: Array.isArray(res.auditLog) ? res.auditLog : [],
        serverSupported: true,
        loaded: true
      };
      renderAdminTempPinPanelUI();
      showTopToast({
        title: '✓ 24-Hr Temporary Admin PIN Ready',
        message: `PIN ${res.activePin.pin} is active for 24 hours (unlimited uses) with zero PIN collisions.`,
        variant: 'ordered',
        durationMs: 3800
      });
    } else {
      if (res && String(res.error || '').indexOf('Unknown action') !== -1) {
        _tempAdminPinServerState.serverSupported = false;
      }
      renderAdminTempPinPanelUI();
      showInfo((res && res.error) ? res.error : 'Deploy Code-v164.js in Google Apps Script to enable 24-hour Temporary Admin PINs.');
    }
  });
}

function copyActiveTempAdminPin() {
  const active = _tempAdminPinServerState.activePin;
  if (!active || !active.pin) return;
  const txt = String(active.pin);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(() => {
      showTopToast({
        title: '✓ Temporary PIN Copied',
        message: `PIN ${txt} copied — valid until ${formatTempPinDateTimeV191(active.expiresAt)}.`,
        variant: 'ordered',
        durationMs: 2800
      });
    }).catch(() => showInfo('24-Hour Temporary Admin PIN: ' + txt));
  } else {
    showInfo('24-Hour Temporary Admin PIN: ' + txt);
  }
}

function triggerRevokeTempAdminPin() {
  if (isCurrentSessionTempAdminV191()) return;
  const active = _tempAdminPinServerState.activePin;
  if (!active || !active.pin) return;
  showModal({
    title: 'Revoke 24-Hour Temporary PIN?',
    text: `PIN ${active.pin} will stop working immediately and any device currently signed in with it will be logged out.`,
    type: 'confirm',
    confirmLabel: '✕ Revoke PIN Now',
    onConfirm: () => {
      callTempAdminPinBackendV191('revokeTempAdminPin', {}, (res) => {
        if (res && res.ok) {
          _tempAdminPinServerState.activePin = null;
          _tempAdminPinServerState.auditLog = Array.isArray(res.auditLog) ? res.auditLog : _tempAdminPinServerState.auditLog;
          renderAdminTempPinPanelUI();
          showTopToast({
            title: '🔒 Temporary PIN Revoked',
            message: `PIN ${active.pin} has been disabled immediately.`,
            variant: 'amber',
            durationMs: 3200
          });
        } else {
          showInfo((res && res.error) || 'Could not revoke temporary PIN.');
        }
      });
    }
  });
}

function triggerClearTempPinAuditLog() {
  if (isCurrentSessionTempAdminV191()) return;
  showModal({
    title: 'Clear Temporary PIN Activity Trail?',
    text: 'This clears the display trail in Settings (server security audit entries remain in Immutable_Input_Log).',
    type: 'confirm',
    confirmLabel: 'Clear Trail',
    onConfirm: () => {
      callTempAdminPinBackendV191('clearTempAdminPinLog', {}, (res) => {
        if (res && res.ok) {
          _tempAdminPinServerState.auditLog = [];
          renderAdminTempPinPanelUI();
        }
      });
    }
  });
}

// =========================================================================
// v191: AUPHAN ADVANCED REPORTING ATTENDANCE CSV IMPORTER (attendance_hub)
// Supports format: Employee,Date,"Clock In","Clock Out" (e.g. "Apr 09, 2026","11:04 am","4:26 pm")
// =========================================================================
function parseCsvRowsRfc4180V191(csvText) {
  const text = String(csvText || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < text.length && text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && i + 1 < text.length && text[i + 1] === '\n') i++;
        row.push(field.trim());
        if (row.some(c => c !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some(c => c !== '')) rows.push(row);
  }
  return rows;
}

function parseAuphanCsvDateKeyV191(rawDate) {
  const s = String(rawDate || '').trim();
  if (!s || s.toLowerCase() === 'total') return '';
  const mIso = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (mIso) {
    return `${mIso[1]}-${String(mIso[2]).padStart(2, '0')}-${String(mIso[3]).padStart(2, '0')}`;
  }
  const monthMap = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
  };
  const mNamed = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (mNamed) {
    const mo = monthMap[mNamed[1].slice(0, 3).toLowerCase()];
    if (mo) return `${mNamed[3]}-${mo}-${String(mNamed[2]).padStart(2, '0')}`;
  }
  const mUs = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})$/);
  if (mUs) {
    return `${mUs[3]}-${String(mUs[1]).padStart(2, '0')}-${String(mUs[2]).padStart(2, '0')}`;
  }
  return '';
}

function parseAuphanCsvTimeHHMMV191(rawTime) {
  const s = String(rawTime || '').trim();
  if (!s || s === '-' || s.toLowerCase() === 'null') return '';
  const mAp = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)\b/i);
  if (mAp) {
    let h = parseInt(mAp[1], 10);
    const min = mAp[2];
    const ap = mAp[3].toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${min}`;
  }
  const m24 = s.match(/(?:^|[T\s])(\d{1,2}):(\d{2})(?::\d{2})?(?:$|[^0-9])/);
  if (m24) {
    const h = parseInt(m24[1], 10);
    if (h >= 0 && h <= 23) return `${String(h).padStart(2, '0')}:${m24[2]}`;
  }
  return '';
}

function matchAuphanNameToRosterV191(rawName) {
  const cleanRaw = String(rawName || '').replace(/\s+/g, ' ').trim();
  if (!cleanRaw) return '';
  const lowRaw = cleanRaw.toLowerCase();
  const roster = Array.isArray(employees) ? employees : [];
  for (let i = 0; i < roster.length; i++) {
    const r = String(roster[i] || '').trim();
    if (r && r !== 'Open Shift' && r.toLowerCase() === lowRaw) return r;
  }
  const firstTok = lowRaw.split(/[\s,_-]+/)[0] || '';
  for (let i = 0; i < roster.length; i++) {
    const r = String(roster[i] || '').trim();
    if (!r || r === 'Open Shift') continue;
    const rLow = r.toLowerCase();
    const rFirst = rLow.split(/[\s,_-]+/)[0] || '';
    if ((firstTok.length >= 3 && firstTok === rFirst) || lowRaw.indexOf(rLow) === 0) return r;
  }
  return cleanRaw;
}

function handleAuphanAttendanceCsvImport(evt) {
  const input = evt && evt.target;
  const file = input && input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const csvText = String((e && e.target && e.target.result) || '');
      const rows = parseCsvRowsRfc4180V191(csvText);
      if (rows.length < 2) {
        showInfo('This CSV file appears to be empty (no attendance rows found).');
        return;
      }
      const headers = rows[0].map(h => String(h || '').trim().toLowerCase());
      const iEmp = headers.findIndex(h => /employee|staff|name/.test(h));
      const iDate = headers.findIndex(h => /date/.test(h));
      const iIn = headers.findIndex(h => /clock\s*in|time\s*in|start/.test(h));
      const iOut = headers.findIndex(h => /clock\s*out|time\s*out|end/.test(h));
      if (iEmp < 0 || iDate < 0 || iIn < 0) {
        showInfo('Could not find Employee, Date, and Clock In columns in this CSV.');
        return;
      }

      if (!Array.isArray(timesheetEntries)) timesheetEntries = [];
      let addedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;

      for (let r = 1; r < rows.length; r++) {
        const cols = rows[r];
        const rawEmp = String(cols[iEmp] || '').replace(/\s+/g, ' ').trim();
        if (!rawEmp || rawEmp.toLowerCase() === 'total' || rawEmp.toLowerCase() === 'grand total') {
          skippedCount++;
          continue;
        }
        const dateKey = parseAuphanCsvDateKeyV191(cols[iDate]);
        const clockIn = parseAuphanCsvTimeHHMMV191(cols[iIn]);
        const clockOut = iOut >= 0 ? parseAuphanCsvTimeHHMMV191(cols[iOut]) : '';
        if (!dateKey || (!clockIn && !clockOut)) {
          skippedCount++;
          continue;
        }
        const staffName = matchAuphanNameToRosterV191(rawEmp);
        const slug = rawEmp.toLowerCase().replace(/[^a-z0-9]+/g, '');
        const syncKey = `aup_attendance_hub_${slug}_${dateKey}_${(clockIn || 'day').replace(':', '')}`;

        const existing = timesheetEntries.find(t =>
          t && (
            (t.auphanSyncKey && t.auphanSyncKey === syncKey) ||
            (t.dateKey === dateKey &&
              String(t.staff || '').toLowerCase() === staffName.toLowerCase() &&
              t.clockIn === clockIn)
          )
        );

        if (existing) {
          let changed = false;
          if (!existing.auphanSyncKey) { existing.auphanSyncKey = syncKey; changed = true; }
          if (clockOut && !existing.clockOut) {
            existing.clockOut = clockOut;
            existing.status = 'completed';
            changed = true;
          }
          if (changed) {
            existing.updatedAt = Date.now();
            updatedCount++;
          }
        } else {
          timesheetEntries.push({
            id: 'ts_aup_' + dateKey.replace(/-/g, '') + '_' + Math.random().toString(36).slice(2, 7),
            auphanSyncKey: syncKey,
            source: 'auphan',
            staff: staffName,
            auphanEmployeeRaw: rawEmp,
            dateKey: dateKey,
            clockIn: clockIn,
            clockOut: clockOut,
            breakMinutes: 0,
            originalClockIn: clockIn,
            originalClockOut: clockOut,
            status: clockOut ? 'completed' : 'active',
            paidRunId: '',
            paidAt: 0,
            notes: '',
            auditLog: [{
              at: Date.now(),
              by: currentLoggedInUser || 'Admin',
              detail: `Imported from Auphan CSV (${file.name})`
            }],
            createdAt: Date.now(),
            updatedAt: Date.now()
          });
          addedCount++;
        }
      }

      if (addedCount > 0 || updatedCount > 0) {
        timesheetEntries.sort((a, b) => String(b.dateKey || '').localeCompare(String(a.dateKey || '')) || String(b.clockIn || '').localeCompare(String(a.clockIn || '')));
        if (typeof saveSombrerosState === 'function') saveSombrerosState(true);
        if (typeof renderTimesheetsView === 'function') renderTimesheetsView();
      }
      showTopToast({
        title: `✓ Attendance CSV Imported (+${addedCount} new, ${updatedCount} updated)`,
        message: `Parsed ${file.name} (${skippedCount} summary/blank row skipped).`,
        variant: 'ordered',
        durationMs: 4200
      });
    } catch (err) {
      showInfo('Error importing CSV: ' + String(err));
    } finally {
      if (input) input.value = '';
    }
  };
  reader.readAsText(file);
}

// =========================================================================
// v191 BOOTSTRAP HOOKS (Temp Admin Role/Color + Settings Security Loader)
// =========================================================================
(function initV191TempAdminHooks() {
  if (typeof getUserRoleType === 'function' && !getUserRoleType._v191Patched) {
    const _origGetUserRoleType = getUserRoleType;
    getUserRoleType = function(name) {
      if (String(name || '').indexOf('Temp Admin') === 0) return 'admin';
      return _origGetUserRoleType.apply(this, arguments);
    };
    getUserRoleType._v191Patched = true;
  }

  if (typeof getEmployeeColor === 'function' && !getEmployeeColor._v191Patched) {
    const _origGetEmployeeColor = getEmployeeColor;
    getEmployeeColor = function(name) {
      if (String(name || '').indexOf('Temp Admin') === 0) return '#14B8A6';
      return _origGetEmployeeColor.apply(this, arguments);
    };
    getEmployeeColor._v191Patched = true;
  }

  if (typeof saveStoredAuthSession === 'function' && !saveStoredAuthSession._v191Patched) {
    const _origSaveStoredAuthSession = saveStoredAuthSession;
    saveStoredAuthSession = function(sessObj) {
      _origSaveStoredAuthSession.apply(this, arguments);
      try {
        if (sessObj && sessObj.isTempAdminPin && typeof SOMBREROS_SESSION_STORAGE !== 'undefined') {
          const cur = JSON.parse(safeStorageGet(SOMBREROS_SESSION_STORAGE, '{}') || '{}');
          cur.isTempAdminPin = true;
          safeStorageSet(SOMBREROS_SESSION_STORAGE, JSON.stringify(cur));
        }
      } catch (e) {}
    };
    saveStoredAuthSession._v191Patched = true;
  }

  if (typeof loadAdminSecurityPanelData === 'function' && !loadAdminSecurityPanelData._v191Patched) {
    const _origLoadAdminSec = loadAdminSecurityPanelData;
    loadAdminSecurityPanelData = function() {
      const r = _origLoadAdminSec.apply(this, arguments);
      loadTempAdminPinStatusFromServer();
      return r;
    };
    loadAdminSecurityPanelData._v191Patched = true;
  }

  if (typeof renderSettingsView === 'function' && !renderSettingsView._v191Patched) {
    const _origRenderSettings = renderSettingsView;
    renderSettingsView = function() {
      const r = _origRenderSettings.apply(this, arguments);
      if (isAdminUser(currentLoggedInUser)) {
        renderAdminTempPinPanelUI();
      }
      return r;
    };
    renderSettingsView._v191Patched = true;
  }
})();


// =========================================================================
// v192: LIVE AUPHAN BARCODE SERVER FALLBACK LOOKUP (menu/products.list)
// =========================================================================
function lookupGroceryBarcodeLiveOnServer(codeRaw, cb) {
  const clean = String(codeRaw || '').trim();
  const done = (item) => { if (typeof cb === 'function') cb(item || null); };
  if (!clean) { done(null); return; }

  const handleRes = (res) => {
    if (res && res.ok && res.item && res.item.product) {
      const it = res.item;
      if (!Array.isArray(auphanCatalogCache)) auphanCatalogCache = [];
      const existsIdx = auphanCatalogCache.findIndex(c =>
        c && ((it.productId && c.productId && String(c.productId) === String(it.productId)) ||
              (String(c.product || '').toLowerCase() === String(it.product || '').toLowerCase()))
      );
      if (existsIdx >= 0) {
        auphanCatalogCache[existsIdx] = Object.assign({}, auphanCatalogCache[existsIdx], it);
      } else {
        auphanCatalogCache.push(it);
      }
      done(it);
    } else {
      done(null);
    }
  };

  if (typeof isRunningInsideGoogleAppsScript === 'function' && isRunningInsideGoogleAppsScript()) {
    try {
      google.script.run
        .withSuccessHandler(handleRes)
        .withFailureHandler(() => done(null))
        .lookupAuphanProductByBarcode(clean);
      return;
    } catch (e) {
      done(null);
      return;
    }
  }
  if (cloudWebAppUrl) {
    fetch(cloudWebAppUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'lookupAuphanBarcode', code: clean })
    })
      .then(r => r.json())
      .then(handleRes)
      .catch(() => done(null));
    return;
  }
  done(null);
}

// Also hook onGroceryBarcodeDecoded (photo backup modal) to use live server fallback
(function hookPhotoScannerLiveLookupV192() {
  if (typeof onGroceryBarcodeDecoded === 'function' && !onGroceryBarcodeDecoded._v192Hooked) {
    const _origDecoded = onGroceryBarcodeDecoded;
    onGroceryBarcodeDecoded = function(codeRaw, opts) {
      const clean = String(codeRaw || '').trim();
      if (clean && typeof findGroceryCatalogItemByBarcode === 'function' && !findGroceryCatalogItemByBarcode(clean)) {
        const fb = document.getElementById('grocery-scan-feedback');
        if (fb) fb.innerHTML = `<span style="color:#38BDF8;">🔎 Checking Auphan POS live for barcode <strong>${escapeCashOutHtml(clean)}</strong>…</span>`;
        lookupGroceryBarcodeLiveOnServer(clean, (found) => {
          _origDecoded.call(this, clean, opts);
        });
        return;
      }
      return _origDecoded.apply(this, arguments);
    };
    onGroceryBarcodeDecoded._v192Hooked = true;
  }
})();


// =========================================================================
// v192: STAFF SHIFT TRADING / SWAP APPROVAL WORKFLOW ON THE SCHEDULE
// Flow: 1) Staff Proposes Trade -> 2) Teammate Agrees -> 3) Admin Approves
//       -> Automatically swaps/updates `currentSchedule` across all devices!
// =========================================================================
function getAllScheduleSlotsForStaffV192(staffName) {
  const target = String(staffName || '').trim().toLowerCase();
  const out = [];
  (currentSchedule || []).forEach((dayObj, dayIdx) => {
    if (!dayObj || !dayObj.day) return;
    const amTime = dayObj.am_time || '11:30 AM - 4:30 PM';
    const pmTime = dayObj.pm_time || '4:30 PM - 8:30 PM';
    if (String(dayObj.am_cashier || '').trim().toLowerCase() === target) {
      out.push({
        key: `${dayIdx}|am|-1`,
        dayIdx,
        day: dayObj.day,
        slot: 'am',
        extraIdx: -1,
        time: amTime,
        label: `${dayObj.day} · ${amTime} (Opening)`
      });
    }
    if (String(dayObj.pm_cashier || '').trim().toLowerCase() === target) {
      out.push({
        key: `${dayIdx}|pm|-1`,
        dayIdx,
        day: dayObj.day,
        slot: 'pm',
        extraIdx: -1,
        time: pmTime,
        label: `${dayObj.day} · ${pmTime} (Closing)`
      });
    }
    if (Array.isArray(dayObj.extra_shifts)) {
      dayObj.extra_shifts.forEach((es, eIdx) => {
        if (es && String(es.name || '').trim().toLowerCase() === target) {
          out.push({
            key: `${dayIdx}|extra|${eIdx}`,
            dayIdx,
            day: dayObj.day,
            slot: 'extra',
            extraIdx: eIdx,
            time: es.time || 'Extra Shift',
            label: `${dayObj.day} · ${es.time || 'Extra Shift'} (Support)`
          });
        }
      });
    }
  });
  return out;
}

function getShiftOwnerAtSlotV192(dayName, slot, extraIdx) {
  const dayObj = (currentSchedule || []).find(d => d && d.day === dayName);
  if (!dayObj) return '';
  if (slot === 'am') return String(dayObj.am_cashier || '');
  if (slot === 'pm') return String(dayObj.pm_cashier || '');
  if (slot === 'extra' && Array.isArray(dayObj.extra_shifts) && dayObj.extra_shifts[extraIdx]) {
    return String(dayObj.extra_shifts[extraIdx].name || '');
  }
  return '';
}

function setShiftOwnerAtSlotV192(dayName, slot, extraIdx, newOwner) {
  const dayObj = (currentSchedule || []).find(d => d && d.day === dayName);
  if (!dayObj) return false;
  if (slot === 'am') { dayObj.am_cashier = newOwner; return true; }
  if (slot === 'pm') { dayObj.pm_cashier = newOwner; return true; }
  if (slot === 'extra' && Array.isArray(dayObj.extra_shifts) && dayObj.extra_shifts[extraIdx]) {
    dayObj.extra_shifts[extraIdx].name = newOwner;
    return true;
  }
  return false;
}

function updateShiftTradeModalSlotsV192() {
  const reqSel = document.getElementById('strade-requester-sel');
  const myShiftSel = document.getElementById('strade-my-shift-sel');
  const targetSel = document.getElementById('strade-target-staff-sel');
  const targetShiftSel = document.getElementById('strade-target-shift-sel');
  if (!myShiftSel || !targetSel || !targetShiftSel) return;

  const requesterName = reqSel ? reqSel.value : (currentLoggedInUser || '');
  const prevMyVal = myShiftSel.value;
  const mySlots = getAllScheduleSlotsForStaffV192(requesterName);
  if (mySlots.length === 0) {
    myShiftSel.innerHTML = `<option value="">No shifts assigned to ${escapeCashOutHtml(requesterName)} on this schedule</option>`;
  } else {
    myShiftSel.innerHTML = mySlots.map(s =>
      `<option value="${escapeCashOutHtml(s.key)}" ${prevMyVal === s.key ? 'selected' : ''}>${escapeCashOutHtml(s.label)}</option>`
    ).join('');
  }

  const targetName = targetSel.value || '';
  const targetSlots = targetName ? getAllScheduleSlotsForStaffV192(targetName) : [];
  const isEs = currentLang === 'es';
  let optsHtml = `<option value="COVER">${isEs ? `Solo cubrir (sin cambio de día — ${escapeCashOutHtml(targetName || 'compañero')} toma mi turno)` : `Cover Only (no return shift — ${escapeCashOutHtml(targetName || 'teammate')} takes my shift)`}</option>`;
  targetSlots.forEach(s => {
    optsHtml += `<option value="${escapeCashOutHtml(s.key)}">${isEs ? 'Cambiar por:' : 'Swap for:'} ${escapeCashOutHtml(s.label)}</option>`;
  });
  targetShiftSel.innerHTML = optsHtml;
  if (targetSlots.length > 0) {
    targetShiftSel.value = targetSlots[0].key;
  }
}

function openShiftTradeModal(preDay, preSlot, preExtraIdx) {
  const isEs = currentLang === 'es';
  const me = currentLoggedInUser || '';
  const isAdm = isAdminUser(me);
  const staffPool = (employees || []).filter(e => e && e !== 'Open Shift');
  const defaultRequester = (isAdm && getAllScheduleSlotsForStaffV192(me).length === 0 && staffPool.length > 0)
    ? (staffPool.find(e => getAllScheduleSlotsForStaffV192(e).length > 0) || me)
    : me;

  const otherStaff = staffPool.filter(e => e !== defaultRequester);
  const preKey = (preDay !== undefined && preSlot)
    ? `${(currentSchedule || []).findIndex(d => d && d.day === preDay)}|${preSlot}|${preExtraIdx !== undefined ? preExtraIdx : -1}`
    : '';

  const editorEl = document.getElementById('modal-editor-container');
  if (!editorEl) return;
  editorEl.style.display = 'block';
  editorEl.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:11px;">
      ${isAdm ? `
        <div>
          <label style="display:block; font-size:11px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:4px;">Staff Member Trading Shift</label>
          <select id="strade-requester-sel" onchange="onShiftTradeRequesterChangeV192()" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13px;">
            ${staffPool.map(e => `<option value="${escapeCashOutHtml(e)}" ${e === defaultRequester ? 'selected' : ''}>${escapeCashOutHtml(e)}</option>`).join('')}
          </select>
        </div>
      ` : `<input type="hidden" id="strade-requester-sel" value="${escapeCashOutHtml(me)}">`}

      <div>
        <label style="display:block; font-size:11px; font-weight:800; color:var(--brand-teal); text-transform:uppercase; margin-bottom:4px;">
          ${isEs ? '1. Turno que quieres cambiar' : '1. Shift You Want to Trade'}
        </label>
        <select id="strade-my-shift-sel" class="notes-box" style="min-height:40px; margin-bottom:0; padding:7px 10px; font-size:13px;"></select>
      </div>

      <div>
        <label style="display:block; font-size:11px; font-weight:800; color:#38BDF8; text-transform:uppercase; margin-bottom:4px;">
          ${isEs ? '2. ¿Con quién cambias el turno?' : '2. Trade With Which Teammate?'}
        </label>
        <select id="strade-target-staff-sel" onchange="updateShiftTradeModalSlotsV192()" class="notes-box" style="min-height:40px; margin-bottom:0; padding:7px 10px; font-size:13px;">
          ${otherStaff.map(e => `<option value="${escapeCashOutHtml(e)}">${escapeCashOutHtml(e)}</option>`).join('')}
        </select>
      </div>

      <div>
        <label style="display:block; font-size:11px; font-weight:800; color:var(--amber-zone); text-transform:uppercase; margin-bottom:4px;">
          ${isEs ? '3. ¿Qué turno te da a cambio (o solo cubrir)?' : '3. Which Shift Are You Trading For (or Cover Only)?'}
        </label>
        <select id="strade-target-shift-sel" class="notes-box" style="min-height:40px; margin-bottom:0; padding:7px 10px; font-size:13px;"></select>
      </div>

      <div>
        <label style="display:block; font-size:11px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:4px;">
          ${isEs ? 'Nota (opcional)' : 'Note (optional)'}
        </label>
        <input type="text" id="strade-note-inp" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13px;" placeholder="${isEs ? 'Ej. Ya lo platiqué con Karen' : 'e.g. Already agreed with Karen in person'}">
      </div>

      <div style="font-size:11px; color:var(--text-muted); background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px; line-height:1.4;">
        ${isEs
          ? '<strong>Cómo funciona:</strong> 1) Envías la solicitud → 2) Tu compañero acepta → 3) Patricia o Benedict aprueban y el horario se actualiza solo.'
          : '<strong>How it works:</strong> 1) Send request → 2) Your teammate taps Agree → 3) Patricia or Benedict approve and the schedule updates automatically.'}
      </div>
    </div>
  `;

  showModal({
    title: isEs ? '⇄ Solicitar Cambio de Turno' : '⇄ Request Shift Trade / Swap',
    text: '',
    type: 'custom-editor',
    wide: true,
    showCancel: true,
    confirmLabel: isEs ? 'Enviar Solicitud ➔' : 'Send Trade Request ➔',
    onConfirm: () => submitShiftTradeRequestV192()
  });

  updateShiftTradeModalSlotsV192();
  if (preKey) {
    const mySel = document.getElementById('strade-my-shift-sel');
    if (mySel) mySel.value = preKey;
  }
}

function onShiftTradeRequesterChangeV192() {
  const reqSel = document.getElementById('strade-requester-sel');
  const targetSel = document.getElementById('strade-target-staff-sel');
  if (!reqSel || !targetSel) return;
  const reqName = reqSel.value;
  const others = (employees || []).filter(e => e && e !== 'Open Shift' && e !== reqName);
  targetSel.innerHTML = others.map(e => `<option value="${escapeCashOutHtml(e)}">${escapeCashOutHtml(e)}</option>`).join('');
  updateShiftTradeModalSlotsV192();
}

function submitShiftTradeRequestV192() {
  if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) {
    if (typeof notifyTrainingModeBlocked === 'function') notifyTrainingModeBlocked();
    return;
  }
  const reqSel = document.getElementById('strade-requester-sel');
  const myShiftSel = document.getElementById('strade-my-shift-sel');
  const targetSel = document.getElementById('strade-target-staff-sel');
  const targetShiftSel = document.getElementById('strade-target-shift-sel');
  const noteInp = document.getElementById('strade-note-inp');

  const requester = String((reqSel && reqSel.value) || currentLoggedInUser || '').trim();
  const targetStaff = String((targetSel && targetSel.value) || '').trim();
  const myKey = String((myShiftSel && myShiftSel.value) || '').trim();
  const targetKey = String((targetShiftSel && targetShiftSel.value) || 'COVER').trim();
  const note = String((noteInp && noteInp.value) || '').trim();

  if (!requester || !targetStaff || requester === targetStaff) {
    showInfo('Please pick a teammate to trade shifts with.');
    return;
  }
  const mySlot = getAllScheduleSlotsForStaffV192(requester).find(s => s.key === myKey);
  if (!mySlot) {
    showInfo(`No assigned shift selected for ${requester}.`);
    return;
  }

  let tradeType = 'cover';
  let targetSlot = null;
  if (targetKey && targetKey !== 'COVER') {
    targetSlot = getAllScheduleSlotsForStaffV192(targetStaff).find(s => s.key === targetKey) || null;
    if (targetSlot) tradeType = 'swap';
  }

  const now = Date.now();
  const rec = {
    id: 'strade_' + now + '_' + Math.random().toString(36).slice(2, 6),
    status: 'pending_teammate',
    requester: requester,
    requesterDay: mySlot.day,
    requesterSlot: mySlot.slot,
    requesterExtraIdx: mySlot.extraIdx,
    requesterTime: mySlot.time,
    targetStaff: targetStaff,
    tradeType: tradeType,
    targetDay: targetSlot ? targetSlot.day : '',
    targetSlot: targetSlot ? targetSlot.slot : '',
    targetExtraIdx: targetSlot ? targetSlot.extraIdx : -1,
    targetTime: targetSlot ? targetSlot.time : '',
    note: note,
    createdBy: currentLoggedInUser || requester,
    createdAt: now,
    updatedAt: now,
    teammateRespondedAt: 0,
    teammateResponse: '',
    adminRespondedAt: 0,
    adminRespondedBy: '',
    adminNote: ''
  };

  if (!Array.isArray(shiftTradeRequests)) shiftTradeRequests = [];
  shiftTradeRequests.unshift(rec);
  if (typeof recordImmutableManualEntry === 'function') {
    const desc = tradeType === 'swap'
      ? `${requester} (${mySlot.day} ${mySlot.time}) ⇄ ${targetStaff} (${targetSlot.day} ${targetSlot.time})`
      : `${requester} (${mySlot.day} ${mySlot.time}) → covered by ${targetStaff}`;
    recordImmutableManualEntry('schedule', 'shift_trade_proposed', 'Shift trade requested: ' + desc, rec);
  }
  saveSombrerosState(true);
  renderShiftTradePanelsV192();
  showTopToast({
    title: currentLang === 'es' ? '✓ Solicitud Enviada' : '✓ Shift Trade Sent',
    message: currentLang === 'es'
      ? `Esperando que ${targetStaff} acepte el cambio antes de aprobación de Admin.`
      : `Waiting for ${targetStaff} to tap Agree, then Admin will approve & update the schedule.`,
    variant: 'ordered',
    durationMs: 3600
  });
}

function respondToShiftTradeAsTeammate(tradeId, agree) {
  if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) {
    if (typeof notifyTrainingModeBlocked === 'function') notifyTrainingModeBlocked();
    return;
  }
  const rec = (shiftTradeRequests || []).find(t => t && t.id === tradeId);
  if (!rec) return;
  const now = Date.now();
  rec.teammateRespondedAt = now;
  rec.teammateResponse = agree ? 'agreed' : 'declined';
  rec.status = agree ? 'pending_admin' : 'declined';
  rec.updatedAt = now;

  const summaryTxt = rec.tradeType === 'swap'
    ? `${rec.requester} (${rec.requesterDay} ${rec.requesterTime}) ⇄ ${rec.targetStaff} (${rec.targetDay} ${rec.targetTime})`
    : `${rec.targetStaff} covering ${rec.requester}'s ${rec.requesterDay} (${rec.requesterTime})`;

  if (typeof recordImmutableManualEntry === 'function') {
    recordImmutableManualEntry('schedule', agree ? 'shift_trade_teammate_agreed' : 'shift_trade_teammate_declined', `${rec.targetStaff} ${agree ? 'agreed to' : 'declined'} shift trade: ${summaryTxt}`, rec);
  }

  if (agree && typeof triggerAdminNotificationAlert === 'function') {
    triggerAdminNotificationAlert('schedule', {
      title: `Shift Trade Ready for Approval (${rec.requester} ⇄ ${rec.targetStaff})`,
      staff: rec.targetStaff,
      summary: `Both staff agreed: ${summaryTxt}. Open Schedule to approve.`,
      notes: rec.note || ''
    });
  }

  saveSombrerosState(true);
  renderShiftTradePanelsV192();
  showTopToast({
    title: agree
      ? (currentLang === 'es' ? '✓ Cambio Aceptado — Enviado a Admin' : '✓ Agreed — Sent to Admin for Approval')
      : (currentLang === 'es' ? 'Cambio Rechazado' : 'Shift Trade Declined'),
    message: agree
      ? `Both ${rec.requester} & ${rec.targetStaff} agreed. Patricia or Benedict can now approve with 1 tap.`
      : `Declined the trade request from ${rec.requester}.`,
    variant: agree ? 'ordered' : 'amber',
    durationMs: 3600
  });
}

function approveShiftTradeAsAdmin(tradeId) {
  if (!isAdminUser(currentLoggedInUser)) {
    requireManagerPIN(() => approveShiftTradeAsAdmin(tradeId));
    return;
  }
  const rec = (shiftTradeRequests || []).find(t => t && t.id === tradeId);
  if (!rec) return;

  // Apply shift swap / cover directly to currentSchedule
  const ok1 = setShiftOwnerAtSlotV192(rec.requesterDay, rec.requesterSlot, rec.requesterExtraIdx, rec.targetStaff);
  let ok2 = true;
  if (rec.tradeType === 'swap' && rec.targetDay && rec.targetSlot) {
    ok2 = setShiftOwnerAtSlotV192(rec.targetDay, rec.targetSlot, rec.targetExtraIdx, rec.requester);
  }

  if (!ok1 || !ok2) {
    showInfo('One of the shifts in this trade was already changed on the schedule. Please review Edit Schedule manually.');
    return;
  }

  const now = Date.now();
  rec.status = 'approved';
  rec.adminRespondedAt = now;
  rec.adminRespondedBy = currentLoggedInUser || 'Admin';
  rec.updatedAt = now;
  scheduleUpdatedAt = now;

  const summaryTxt = rec.tradeType === 'swap'
    ? `Swapped ${rec.requester} (${rec.requesterDay} ${rec.requesterTime}) ⇄ ${rec.targetStaff} (${rec.targetDay} ${rec.targetTime})`
    : `${rec.targetStaff} now covering ${rec.requester}'s ${rec.requesterDay} (${rec.requesterTime})`;

  if (typeof recordImmutableManualEntry === 'function') {
    recordImmutableManualEntry('schedule', 'shift_trade_approved', `Admin ${rec.adminRespondedBy} approved: ${summaryTxt}`, rec);
  }

  saveSombrerosState(true);
  if (typeof renderScheduleDisplay === 'function') renderScheduleDisplay();
  if (typeof renderHomeDashboard === 'function') renderHomeDashboard();
  renderShiftTradePanelsV192();

  showTopToast({
    title: '✓ Shift Trade Approved & Schedule Updated',
    message: summaryTxt,
    variant: 'ordered',
    durationMs: 4000
  });
}

function declineShiftTradeAsAdmin(tradeId) {
  if (!isAdminUser(currentLoggedInUser)) {
    requireManagerPIN(() => declineShiftTradeAsAdmin(tradeId));
    return;
  }
  const rec = (shiftTradeRequests || []).find(t => t && t.id === tradeId);
  if (!rec) return;
  rec.status = 'declined';
  rec.adminRespondedAt = Date.now();
  rec.adminRespondedBy = currentLoggedInUser || 'Admin';
  rec.updatedAt = Date.now();
  saveSombrerosState(true);
  renderShiftTradePanelsV192();
  showTopToast({
    title: 'Shift Trade Declined',
    message: `Declined trade between ${rec.requester} and ${rec.targetStaff}.`,
    variant: 'amber',
    durationMs: 2800
  });
}

function cancelShiftTradeRequest(tradeId) {
  const rec = (shiftTradeRequests || []).find(t => t && t.id === tradeId);
  if (!rec) return;
  rec.status = 'cancelled';
  rec.updatedAt = Date.now();
  saveSombrerosState(true);
  renderShiftTradePanelsV192();
  showTopToast({
    title: 'Trade Request Cancelled',
    message: 'Removed your pending shift trade request.',
    variant: 'amber',
    durationMs: 2400
  });
}

function buildShiftTradeCardHtmlV192(tr, compactHome) {
  const isEs = currentLang === 'es';
  const me = String(currentLoggedInUser || '').trim().toLowerCase();
  const isAdm = isAdminUser(currentLoggedInUser);
  const isTarget = me && String(tr.targetStaff || '').trim().toLowerCase() === me;
  const isRequester = me && String(tr.requester || '').trim().toLowerCase() === me;
  const escId = String(tr.id || '').replace(/'/g, "\\'");

  const reqCol = getEmployeeColor(tr.requester);
  const tgtCol = getEmployeeColor(tr.targetStaff);
  const swapDesc = tr.tradeType === 'swap'
    ? `<strong style="color:${reqCol};">${escapeCashOutHtml(tr.requester)}</strong> (${escapeCashOutHtml(tr.requesterDay)} · ${escapeCashOutHtml(tr.requesterTime)}) <span style="color:var(--brand-teal); font-weight:900;">⇄</span> <strong style="color:${tgtCol};">${escapeCashOutHtml(tr.targetStaff)}</strong> (${escapeCashOutHtml(tr.targetDay)} · ${escapeCashOutHtml(tr.targetTime)})`
    : `<strong style="color:${tgtCol};">${escapeCashOutHtml(tr.targetStaff)}</strong> ${isEs ? 'cubre a' : 'covers'} <strong style="color:${reqCol};">${escapeCashOutHtml(tr.requester)}</strong> (${escapeCashOutHtml(tr.requesterDay)} · ${escapeCashOutHtml(tr.requesterTime)})`;

  let badgeHtml = '';
  let borderCol = 'var(--amber-zone)';
  let actionsHtml = '';

  if (tr.status === 'pending_teammate') {
    borderCol = isTarget ? '#38BDF8' : 'var(--amber-zone)';
    badgeHtml = isTarget
      ? `<span style="font-size:10px; font-weight:900; color:#0B1220; background:#38BDF8; padding:2px 8px; border-radius:999px;">${isEs ? 'TU RESPUESTA REQUERIDA' : 'YOUR AGREEMENT NEEDED'}</span>`
      : `<span style="font-size:10px; font-weight:800; color:var(--amber-zone); background:rgba(245,158,11,0.14); border:1px solid var(--amber-zone); padding:2px 8px; border-radius:999px;">${isEs ? `Esperando a ${escapeCashOutHtml(tr.targetStaff)}` : `Waiting on ${escapeCashOutHtml(tr.targetStaff)}`}</span>`;
    if (isTarget) {
      actionsHtml += `<button type="button" onclick="respondToShiftTradeAsTeammate('${escId}', true)" class="btn btn-green" style="flex:none; padding:7px 14px; font-size:11.5px; border-radius:9px;">✓ ${isEs ? 'Aceptar Cambio' : 'Agree to Trade'}</button>`;
      actionsHtml += `<button type="button" onclick="respondToShiftTradeAsTeammate('${escId}', false)" class="co-subtle-toggle-btn" style="padding:7px 11px; border-color:rgba(239,68,68,0.5); color:var(--red-zone);">✕ ${isEs ? 'Rechazar' : 'Decline'}</button>`;
    }
    if (isRequester || isAdm) {
      actionsHtml += `<button type="button" onclick="cancelShiftTradeRequest('${escId}')" class="co-subtle-toggle-btn" style="padding:6px 10px; font-size:11px;">${isEs ? 'Cancelar' : 'Cancel'}</button>`;
    }
    if (isAdm && !isTarget) {
      actionsHtml += `<button type="button" onclick="approveShiftTradeAsAdmin('${escId}')" class="co-subtle-toggle-btn active-chip" style="padding:6px 10px; font-size:11px;" title="Approve immediately if both staff already agreed verbally">✓ Approve Now (Admin)</button>`;
    }
  } else if (tr.status === 'pending_admin') {
    borderCol = 'var(--green-zone)';
    badgeHtml = `<span style="font-size:10px; font-weight:900; color:#0B1220; background:var(--green-zone); padding:2px 8px; border-radius:999px;">✓ ${isEs ? 'Ambos Aceptaron · Falta Admin' : 'Both Agreed · Needs Admin Approval'}</span>`;
    if (isAdm) {
      actionsHtml += `<button type="button" onclick="approveShiftTradeAsAdmin('${escId}')" class="btn btn-green" style="flex:none; padding:7px 14px; font-size:11.5px; border-radius:9px;">✓ Approve &amp; Update Schedule</button>`;
      actionsHtml += `<button type="button" onclick="declineShiftTradeAsAdmin('${escId}')" class="co-subtle-toggle-btn" style="padding:7px 11px; border-color:rgba(239,68,68,0.5); color:var(--red-zone);">✕ Decline</button>`;
    } else if (isRequester) {
      actionsHtml += `<button type="button" onclick="cancelShiftTradeRequest('${escId}')" class="co-subtle-toggle-btn" style="padding:6px 10px; font-size:11px;">${isEs ? 'Cancelar' : 'Cancel'}</button>`;
    }
  } else if (tr.status === 'approved') {
    borderCol = 'var(--brand-teal)';
    badgeHtml = `<span style="font-size:10px; font-weight:800; color:var(--brand-teal); background:rgba(32,227,178,0.14); border:1px solid var(--brand-teal); padding:2px 8px; border-radius:999px;">✓ Approved by ${escapeCashOutHtml(tr.adminRespondedBy || 'Admin')}</span>`;
  } else if (tr.status === 'declined') {
    borderCol = 'var(--red-zone)';
    badgeHtml = `<span style="font-size:10px; font-weight:800; color:var(--red-zone); background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.45); padding:2px 8px; border-radius:999px;">✕ Declined</span>`;
  }

  return `
    <div style="background:var(--bg-dark); border:1px solid var(--card-border); border-left:4px solid ${borderCol}; border-radius:11px; padding:${compactHome ? '10px 12px' : '11px 13px'}; margin-bottom:7px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:5px;">
        <span style="font-size:11px; font-weight:900; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.04em;">⇄ ${tr.tradeType === 'swap' ? (isEs ? 'Cambio de Turno' : 'Shift Swap') : (isEs ? 'Cobertura de Turno' : 'Shift Cover')}</span>
        ${badgeHtml}
      </div>
      <div style="font-size:13px; color:var(--text-main); line-height:1.4;">${swapDesc}</div>
      ${tr.note ? `<div style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">📝 "${escapeCashOutHtml(tr.note)}"</div>` : ''}
      ${actionsHtml ? `<div style="display:flex; gap:7px; flex-wrap:wrap; margin-top:8px;">${actionsHtml}</div>` : ''}
    </div>
  `;
}

function renderShiftTradePanelsV192() {
  const me = String(currentLoggedInUser || '').trim().toLowerCase();
  const isAdm = isAdminUser(currentLoggedInUser);
  const allTrades = Array.isArray(shiftTradeRequests) ? shiftTradeRequests : [];
  const activeTrades = allTrades.filter(t => t && (t.status === 'pending_teammate' || t.status === 'pending_admin'));
  const recentClosed = allTrades.filter(t => t && (t.status === 'approved' || t.status === 'declined')).slice(0, 6);

  // 1) Schedule View Panel (#schedule-trade-requests-panel)
  const schedPanel = document.getElementById('schedule-trade-requests-panel');
  if (schedPanel) {
    const visibleActive = activeTrades.filter(t =>
      isAdm ||
      String(t.requester || '').toLowerCase() === me ||
      String(t.targetStaff || '').toLowerCase() === me
    );
    if (visibleActive.length === 0 && recentClosed.length === 0) {
      schedPanel.innerHTML = `<div style="font-size:11.5px; color:var(--text-muted); padding:7px 11px; background:var(--card-bg); border:1px solid var(--card-border); border-radius:10px;">
        ${currentLang === 'es'
          ? '💡 Toca cualquiera de tus turnos abajo o <strong>⇄ Trade / Swap Shift</strong> arriba para proponer un cambio con un compañero.'
          : '💡 Tap any of your shifts below or <strong>⇄ Trade / Swap Shift</strong> above to propose trading a day with a teammate.'}
      </div>`;
    } else {
      const closedDrawer = recentClosed.length > 0
        ? `<details style="margin-top:6px;"><summary style="font-size:11px; font-weight:700; color:var(--text-muted); cursor:pointer;">Recent Approved / Declined Trades (${recentClosed.length})</summary><div style="margin-top:6px;">${recentClosed.map(t => buildShiftTradeCardHtmlV192(t, false)).join('')}</div></details>`
        : '';
      schedPanel.innerHTML = `
        <div class="history-card" style="padding:12px 14px; margin-bottom:0; border-left:4px solid var(--brand-teal);">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
            <span style="font-size:11.5px; font-weight:900; color:var(--brand-teal); text-transform:uppercase; letter-spacing:0.05em;">
              ⇄ Shift Trade Requests (${visibleActive.length} Active)
            </span>
          </div>
          ${visibleActive.length > 0
            ? visibleActive.map(t => buildShiftTradeCardHtmlV192(t, false)).join('')
            : `<div style="font-size:12px; color:var(--text-muted);">No pending shift trade requests right now.</div>`}
          ${closedDrawer}
        </div>
      `;
    }
  }

  // 2) Home Dashboard Action Banner (#home-shift-trades-banner)
  const homeBanner = document.getElementById('home-shift-trades-banner');
  if (homeBanner) {
    const actionableForMe = activeTrades.filter(t => {
      if (t.status === 'pending_teammate' && String(t.targetStaff || '').toLowerCase() === me) return true;
      if (t.status === 'pending_admin' && isAdm) return true;
      if (t.status === 'pending_teammate' && String(t.requester || '').toLowerCase() === me) return true;
      if (t.status === 'pending_admin' && (String(t.requester || '').toLowerCase() === me || String(t.targetStaff || '').toLowerCase() === me)) return true;
      return false;
    });
    if (actionableForMe.length === 0) {
      homeBanner.style.display = 'none';
      homeBanner.innerHTML = '';
    } else {
      homeBanner.style.display = 'block';
      homeBanner.innerHTML = `
        <div class="history-card" style="padding:12px 14px; margin-bottom:0; border-left:4px solid #38BDF8; background:linear-gradient(135deg, rgba(56,189,248,0.10), rgba(32,227,178,0.05));">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">
            <span style="font-size:11.5px; font-weight:900; color:#38BDF8; text-transform:uppercase;">
              ⇄ Shift Trade Requests (${actionableForMe.length})
            </span>
            <button type="button" onclick="switchView('schedule')" style="background:none; border:none; color:var(--brand-teal); font-size:11px; font-weight:800; cursor:pointer; text-decoration:underline;">Open Schedule ➔</button>
          </div>
          ${actionableForMe.map(t => buildShiftTradeCardHtmlV192(t, true)).join('')}
        </div>
      `;
    }
  }
}

// Hook renderScheduleDisplay & renderHomeDashboard so shift trade panels always stay live
// AND make your own shift blocks on the Schedule clickable to start a trade!
(function initV192ScheduleTradeHooks() {
  if (typeof renderScheduleDisplay === 'function' && !renderScheduleDisplay._v192Hooked) {
    const _origRenderSched = renderScheduleDisplay;
    renderScheduleDisplay = function() {
      const r = _origRenderSched.apply(this, arguments);
      renderShiftTradePanelsV192();
      // Attach click-to-trade on current user's own shift blocks in the timeline
      const container = document.getElementById('schedule-display-container');
      const meLow = String(currentLoggedInUser || '').trim().toLowerCase();
      if (container && meLow) {
        const cards = container.querySelectorAll('.history-card');
        cards.forEach((card, dayIdx) => {
          const dayObj = currentSchedule[dayIdx];
          if (!dayObj) return;
          card.querySelectorAll('strong').forEach(stEl => {
            const nm = String(stEl.innerText || '').trim();
            if (nm.toLowerCase() === meLow) {
              const blk = stEl.parentElement;
              if (blk && !blk._v192TradeClick) {
                blk._v192TradeClick = true;
                blk.style.cursor = 'pointer';
                blk.title = 'Tap to propose trading this shift with a teammate';
                const timeTxt = (blk.querySelector('span') ? blk.querySelector('span').innerText : '').trim();
                let slot = 'am';
                let eIdx = -1;
                if (dayObj.pm_cashier === nm && timeTxt === (dayObj.pm_time || '4:30 PM - 8:30 PM')) slot = 'pm';
                else if (Array.isArray(dayObj.extra_shifts)) {
                  const foundE = dayObj.extra_shifts.findIndex(es => es && es.name === nm && es.time === timeTxt);
                  if (foundE >= 0) { slot = 'extra'; eIdx = foundE; }
                }
                blk.addEventListener('click', () => openShiftTradeModal(dayObj.day, slot, eIdx));
              }
            }
          });
        });
      }
      return r;
    };
    renderScheduleDisplay._v192Hooked = true;
  }

  if (typeof renderHomeDashboard === 'function' && !renderHomeDashboard._v192Hooked) {
    const _origHomeV192 = renderHomeDashboard;
    renderHomeDashboard = function() {
      const r = _origHomeV192.apply(this, arguments);
      renderShiftTradePanelsV192();
      return r;
    };
    renderHomeDashboard._v192Hooked = true;
  }
})();


// =========================================================================
// v194: ORFAM / NEW PRODUCT INVENTORY STAGING & PUSH HOOKS
// =========================================================================
var orfamProductSyncQueueV194 = [];

function stageOrfamProductLinkV194(productRecord) {
  if (!productRecord || typeof productRecord !== 'object') return null;
  const entry = Object.assign({
    id: 'orf_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    source: 'Orfam',
    sku: '',
    barcode: '',
    name: '',
    qty: 0,
    unit: 'units',
    status: 'staged',
    stagedBy: (typeof currentLoggedInUser !== 'undefined' && currentLoggedInUser) ? currentLoggedInUser : 'Admin',
    stagedAt: Date.now()
  }, productRecord);
  orfamProductSyncQueueV194.push(entry);
  if (typeof recordImmutableManualEntry === 'function') {
    recordImmutableManualEntry('catalog_sync', 'orfam_product_staged',
      'Staged ' + (entry.name || entry.sku || 'product') + ' (' + entry.qty + ' ' + entry.unit + ') for ' + entry.source,
      entry);
  }
  return entry;
}

function pushOrfamProductInventoryV194(itemsList, onComplete) {
  const batch = Array.isArray(itemsList) && itemsList.length > 0
    ? itemsList.slice()
    : orfamProductSyncQueueV194.slice();
  const payload = {
    action: 'pushNewProductInventory',
    source: 'Orfam',
    mode: 'push',
    items: batch
  };
  const finish = (res) => {
    if (res && res.ok) {
      orfamProductSyncQueueV194 = [];
    }
    if (typeof onComplete === 'function') onComplete(res || { ok: false });
  };
  if (typeof isRunningInsideGoogleAppsScript === 'function' && isRunningInsideGoogleAppsScript()) {
    try {
      google.script.run
        .withSuccessHandler(finish)
        .withFailureHandler(err => finish({ ok: false, error: String(err) }))
        .pushNewProductInventoryToCloud(payload);
      return;
    } catch (e) {}
  }
  if (typeof cloudWebAppUrl !== 'undefined' && cloudWebAppUrl) {
    const fn = window._sombrerosNativeFetch || window.fetch;
    fn(cloudWebAppUrl.split('?')[0], {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    })
      .then(r => r.json())
      .then(finish)
      .catch(err => finish({ ok: false, error: String(err) }));
    return;
  }
  finish({ ok: true, localOnly: true, count: batch.length });
}
