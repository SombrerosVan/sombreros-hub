function updateDistributorField(distKey, fieldName, newVal) {
requireManagerPIN(() => {
if (!distributorConfig[distKey]) distributorConfig[distKey] = {};
distributorConfig[distKey][fieldName] = (newVal || '').trim();
saveSombrerosState();
showTopToast({
title: currentLang === 'es' ? '✓ Proveedor Actualizado' : '✓ Vendor Email Saved',
message: `${distributorConfig[distKey].label || distKey} updated and synced to cloud.`,
variant: 'procedure',
durationMs: 2400
});
});
}
function getStaffAuphanId(empName) {
  if (typeof ensureAuphanEmployeeIdMapV196 === 'function') ensureAuphanEmployeeIdMapV196();
  const idMap = (timesheetConfig && timesheetConfig.auphanEmployeeIdMap && typeof timesheetConfig.auphanEmployeeIdMap === 'object')
    ? timesheetConfig.auphanEmployeeIdMap
    : {};
  const targetLow = String(empName || '').trim().toLowerCase();
  const targetFirst = targetLow.split(/[\s,_-]+/)[0] || '';
  if (!targetLow) return '';
  for (const eid of Object.keys(idMap)) {
    const mapped = String(idMap[eid] || '').trim().toLowerCase();
    const mappedFirst = mapped.split(/[\s,_-]+/)[0] || '';
    if (mapped === targetLow || (targetFirst && targetFirst === mappedFirst)) {
      return eid;
    }
  }
  return '';
}

function updateStaffAuphanId(empName, rawNewId) {
  requireManagerPIN(() => {
    const cleanId = String(rawNewId || '').trim();
    if (!timesheetConfig || typeof timesheetConfig !== 'object') timesheetConfig = {};
    if (!timesheetConfig.auphanEmployeeIdMap || typeof timesheetConfig.auphanEmployeeIdMap !== 'object') {
      timesheetConfig.auphanEmployeeIdMap = {};
    }
    const targetLow = String(empName || '').trim().toLowerCase();
    const targetFirst = targetLow.split(/[\s,_-]+/)[0] || '';
    Object.keys(timesheetConfig.auphanEmployeeIdMap).forEach(existingId => {
      const mapped = String(timesheetConfig.auphanEmployeeIdMap[existingId] || '').trim().toLowerCase();
      const mappedFirst = mapped.split(/[\s,_-]+/)[0] || '';
      if (mapped === targetLow || (targetFirst && targetFirst === mappedFirst)) {
        delete timesheetConfig.auphanEmployeeIdMap[existingId];
      }
    });
    if (cleanId) {
      timesheetConfig.auphanEmployeeIdMap[cleanId] = empName;
      (timesheetEntries || []).forEach(t => {
        if (t && !t.deleted && String(t.auphanEmployeeId || '').trim() === cleanId) {
          t.staff = empName;
          t.updatedAt = Date.now();
        }
      });
    }
    timesheetConfig.updatedAt = Date.now();
    _tsWeeklyDraft = null;
    saveSombrerosState(true);
    renderInlineRosterSettings();
    showTopToast({
      title: '✓ Employee ID Updated',
      message: cleanId ? `${empName} linked to Auphan ID ${cleanId}.` : `Cleared Auphan ID for ${empName}.`,
      variant: 'procedure',
      durationMs: 2400
    });
  });
}

window._adminPinsLoadedFromServer = false;
function loadAdminEmployeePinsOnDemand(forceReload) {
  if (!isAdminUser(currentLoggedInUser)) return;
  if (window._adminPinsLoadedFromServer && !forceReload && Object.keys(employeePins || {}).length > 0) return;
  const onGotPins = (res) => {
    if (res && res.ok && res.employeePins && typeof res.employeePins === 'object') {
      employeePins = Object.assign({}, res.employeePins);
      window._adminPinsLoadedFromServer = true;
      renderInlineRosterSettings();
    }
  };
  if (typeof isRunningInsideGoogleAppsScript === 'function' && isRunningInsideGoogleAppsScript()) {
    try {
      google.script.run.withSuccessHandler(onGotPins).getSombrerosCloudState(false);
    } catch (e) {}
  } else if (cloudWebAppUrl) {
    fetch(cloudWebAppUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'getAdminEmployeePins' })
    })
    .then(r => r.json())
    .then(onGotPins)
    .catch(() => {});
  }
}

function renderInlineRosterSettings() {
  const rContainer = document.getElementById('settings-roster-inline-container');
  if (!rContainer) return;
  const staffList = employees.filter(e => e !== 'Open Shift');
  rContainer.innerHTML = staffList.map((emp) => {
    const col = getEmployeeColor(emp);
    const rawPin = String((employeePins && employeePins[emp]) || '').trim();
    const pinNeedsSetup = !/^\d{4}$/.test(rawPin);
    const pin = pinNeedsSetup ? '' : rawPin;
    const role = getUserRoleType(emp);
    const auphanId = getStaffAuphanId(emp);
    const escaped = emp.replace(/'/g, "\\'");
    const isProtectedAdmin = (emp === 'Patricia' || emp === 'Benedict');
    return `
      <div class="item-row" style="padding: 12px 14px; margin-bottom: 8px; flex-wrap: wrap; gap: 10px; border-left: 4px solid ${col};">
        <div style="display: flex; align-items: center; gap: 8px; flex: 1; min-width: 170px;">
          <input type="color" value="${col}" title="Pick schedule color" onchange="updateStaffColor('${escaped}', this.value)" style="width: 28px; height: 28px; border: none; background: none; cursor: pointer; flex-shrink: 0;">
          <div style="flex: 1; min-width: 120px;">
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <span style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Name / Profile</span>
              ${pinNeedsSetup ? '<span style="font-size:9px; font-weight:900; padding:1px 6px; border-radius:999px; background:rgba(245,158,11,0.16); border:1px solid var(--amber-zone); color:var(--amber-zone);">⚠ Set Auphan PIN</span>' : ''}
            </div>
            <input type="text" value="${emp}" onchange="renameStaffMember('${escaped}', this.value)" class="notes-box" style="min-height: 32px; margin-bottom: 0; padding: 4px 8px; font-size: 13px; font-weight: 700;">
            <div style="margin-top: 5px; display: flex; align-items: center; gap: 6px;">
              <span style="font-size: 9.5px; font-weight: 800; color: var(--brand-teal); text-transform: uppercase;">Employee ID:</span>
              <input type="text" value="${escapeCashOutHtml(auphanId)}" placeholder="Not set" onchange="updateStaffAuphanId('${escaped}', this.value)" class="settings-input" style="width: 112px; height: 24px; padding: 2px 6px; font-size: 11.5px; font-family: monospace; color: var(--brand-teal); font-weight: 700;">
            </div>
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <div>
            <div style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Role Access</div>
            <select onchange="updateStaffRole('${escaped}', this.value)" class="notes-box" style="min-height: 32px; margin-bottom: 0; padding: 4px 8px; font-size: 12px; font-weight: 700; width: 128px;">
              <option value="admin" ${role === 'admin' ? 'selected' : ''}>Admin (Full)</option>
              <option value="kitchen" ${role === 'kitchen' ? 'selected' : ''}>Kitchen (COC)</option>
              <option value="cashier" ${role === 'cashier' ? 'selected' : ''}>Cashier (FOH)</option>
            </select>
          </div>
          <div>
            <div style="font-size: 9.5px; font-weight: 800; color: ${pinNeedsSetup ? 'var(--amber-zone)' : 'var(--text-muted)'}; text-transform: uppercase;">${pinNeedsSetup ? 'Enter POS PIN' : '4-Digit PIN'}</div>
            <input type="text" maxlength="4" inputmode="numeric" value="${pin}" placeholder="POS PIN" onchange="updateStaffPin('${escaped}', this.value)" class="settings-input" style="width: 78px; height: 32px; padding: 4px 6px; font-size: 13px; font-family: monospace; ${pinNeedsSetup ? 'border-color: var(--amber-zone); background: rgba(245, 158, 11, 0.12);' : ''}">
          </div>
          ${!isProtectedAdmin ? `
            <button type="button" class="trash-btn" style="margin-top: 12px;" title="Remove user profile" onclick="removeStaffProfile('${escaped}')">✕</button>
          ` : `
            <span style="font-size: 10px; font-weight: 800; color: var(--brand-teal); padding: 4px 6px; margin-top: 12px;">★ Admin</span>
          `}
        </div>
      </div>
    `;
  }).join('');
}
function updateStaffColor(empName, newColor) {
requireManagerPIN(() => {
employeeColors[empName] = newColor;
if (currentLoggedInUser === empName) setLoggedInUser(empName);
rosterUpdatedAt = Date.now();
saveSombrerosState(true);
renderInlineRosterSettings();
});
}
function updateStaffPin(empName, newPin) {
requireManagerPIN(() => {
const cleanPin = String(newPin || '').replace(/[^0-9]/g, '').slice(0, 4);
if (cleanPin.length !== 4) {
showInfo('PIN must be exactly 4 digits (matching their Auphan POS PIN).');
renderInlineRosterSettings();
return;
}
const dupOwner = Object.keys(employeePins || {}).find(k => k !== empName && String(employeePins[k] || '').trim() === cleanPin);
if (dupOwner) {
showInfo(`PIN ${cleanPin} is already assigned to ${dupOwner}. Each staff member needs a unique 4-digit PIN.`);
renderInlineRosterSettings();
return;
}
employeePins[empName] = cleanPin;
rosterUpdatedAt = Date.now();
saveSombrerosState(true);
renderInlineRosterSettings();
if (typeof renderAuphanStaffSyncStatusStrip === 'function') renderAuphanStaffSyncStatusStrip();
showTopToast({
title: '✓ PIN Updated',
message: `${empName}'s 4-digit POS PIN is now ${cleanPin}.`,
variant: 'procedure',
durationMs: 2400
});
});
}
function updateStaffRole(empName, newRole) {
requireManagerPIN(() => {
employeeRoles[empName] = newRole;
if (currentLoggedInUser === empName) setLoggedInUser(empName);
rosterUpdatedAt = Date.now();
saveSombrerosState(true);
renderInlineRosterSettings();
showTopToast({
title: '✓ Role Updated',
message: `${empName} is now assigned to ${newRole.toUpperCase()} access.`,
variant: 'procedure',
durationMs: 2400
});
});
}
function renameStaffMember(oldName, rawNewName) {
requireManagerPIN(() => {
const newName = (rawNewName || '').trim();
if (!newName || newName === oldName) {
renderInlineRosterSettings();
return;
}
if (employees.includes(newName)) {
showInfo(`A user profile named "${newName}" already exists.`);
renderInlineRosterSettings();
return;
}
const idx = employees.indexOf(oldName);
if (idx !== -1) employees[idx] = newName;
employeeColors[newName] = employeeColors[oldName] || '#10B981';
delete employeeColors[oldName];
employeePins[newName] = employeePins[oldName] || '1111';
delete employeePins[oldName];
employeeRoles[newName] = getUserRoleType(oldName);
delete employeeRoles[oldName];
(currentSchedule || []).forEach(dayObj => {
if (dayObj.am_cashier === oldName) dayObj.am_cashier = newName;
if (dayObj.pm_cashier === oldName) dayObj.pm_cashier = newName;
if (Array.isArray(dayObj.extra_shifts)) {
dayObj.extra_shifts.forEach(es => {
if (es.name === oldName) es.name = newName;
});
}
});
if (currentLoggedInUser === oldName) {
setLoggedInUser(newName);
}
rosterUpdatedAt = Date.now();
saveSombrerosState(true);
renderInlineRosterSettings();
showTopToast({
title: '✓ Profile Renamed',
message: `Renamed "${oldName}" to "${newName}" across all schedules and PINs.`,
variant: 'procedure',
durationMs: 2500
});
});
}
function removeStaffProfile(empName) {
requireManagerPIN(() => {
showModal({
title: 'Remove User Profile',
text: `Are you sure you want to remove ${empName} from the staff roster?`,
type: 'info',
showCancel: true,
confirmLabel: 'Remove',
onConfirm: () => {
employees = employees.filter(e => e !== empName);
delete employeePins[empName];
delete employeeRoles[empName];
rosterUpdatedAt = Date.now();
saveSombrerosState(true);
renderInlineRosterSettings();
}
});
});
}
function addNewEmployee() {
requireManagerPIN(() => {
const editorEl = document.getElementById('modal-editor-container');
const suggestedPin = String(Math.floor(1000 + Math.random() * 9000));
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `
<div style="display:flex; flex-direction:column; gap:10px;">
<div>
<label style="font-size:11px; font-weight:800; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:4px;">Staff Name</label>
<input type="text" id="new-emp-name-inp" class="notes-box" style="min-height:38px; margin-bottom:0; padding:8px 10px; font-size:14px;" placeholder="e.g. Roberto, Paloma, Idhana">
</div>
<div style="display:flex; gap:10px;">
<div style="flex:1;">
<label style="font-size:11px; font-weight:800; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:4px;">4-Digit POS PIN</label>
<input type="text" id="new-emp-pin-inp" maxlength="4" class="notes-box" style="min-height:38px; margin-bottom:0; padding:8px 10px; font-size:14px; font-family:monospace;" value="${suggestedPin}">
</div>
<div style="flex:1;">
<label style="font-size:11px; font-weight:800; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:4px;">Role Profile</label>
<select id="new-emp-role-inp" class="notes-box" style="min-height:38px; margin-bottom:0; padding:8px 10px; font-size:13px;">
<option value="cashier">Cashier (FOH)</option>
<option value="kitchen">Kitchen (COC)</option>
<option value="admin">Admin (Full)</option>
</select>
</div>
</div>
</div>
`;
}
showModal({
title: 'Add New User Profile',
text: "Set up the staff member's name, 4-digit PIN, and role access:",
type: 'custom-editor',
showCancel: true,
confirmLabel: 'Create Profile ✓',
onConfirm: () => {
const nameInp = document.getElementById('new-emp-name-inp');
const pinInp = document.getElementById('new-emp-pin-inp');
const roleInp = document.getElementById('new-emp-role-inp');
const cleanName = (nameInp ? nameInp.value : '').trim();
const cleanPin = String(pinInp ? pinInp.value : suggestedPin).replace(/[^0-9]/g, '').slice(0, 4) || suggestedPin;
const cleanRole = roleInp ? roleInp.value : 'cashier';
if (!cleanName) {
showInfo('Please enter a name for the new user profile.');
return;
}
if (!employees.includes(cleanName)) {
const openIdx = employees.indexOf('Open Shift');
if (openIdx !== -1) employees.splice(openIdx, 0, cleanName);
else employees.push(cleanName);
}
employeePins[cleanName] = cleanPin.padEnd(4, '0');
employeeRoles[cleanName] = cleanRole;
if (typeof tourPendingUsers === 'object' && tourPendingUsers) tourPendingUsers[cleanName] = true;
if (typeof tourCompletedUsers === 'object' && tourCompletedUsers) delete tourCompletedUsers[cleanName];
getEmployeeColor(cleanName);
rosterUpdatedAt = Date.now();
saveSombrerosState(true);
renderInlineRosterSettings();
showInfo(`${cleanName} added as ${cleanRole.toUpperCase()} with POS PIN ${employeePins[cleanName]}.`);
}
});
});
}
function editRoster() {
switchView('settings');
setTimeout(() => {
const el = document.getElementById('settings-roster-inline-container');
if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}, 100);
}
function toggleStudioRail(forceCollapse) {
if (typeof forceCollapse === 'boolean') {
document.body.classList.toggle('studio-rail-collapsed', forceCollapse);
} else {
document.body.classList.toggle('studio-rail-collapsed');
}
}
function openLowPrepAlertsModal() {
const lowItems = proteins.filter(p => countState[p.id] !== null && countState[p.id] <= p.thresholdAmber);
if (lowItems.length === 0) {
showInfo(currentLang === 'es' ? '¡Todos los niveles están óptimos (por encima del par mín)!' : 'All kitchen prep levels are currently above par target!');
return;
}
let htmlList = lowItems.map(p => {
let val = countState[p.id];
let statusCol = val <= p.thresholdRed ? 'var(--red-zone)' : 'var(--amber-zone)';
return `<div style="display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; background: var(--bg-dark); border: 1px solid var(--card-border); border-radius: 10px; margin-bottom: 8px;">
<div>
<strong style="font-size: 14px; color: var(--text-main);">${tItem(p.name)}</strong>
<div style="font-size: 11px; color: var(--text-muted);">Par Target: ${p.thresholdAmber} ${p.unitLabel || 'L'}</div>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
${(function() {
const ck = typeof getActiveCookingForProtein === 'function' ? getActiveCookingForProtein(p.id) : null;
return ck ? `<span style="font-size:11px; font-weight:800; color:#38BDF8; background:rgba(56,189,248,0.14); border:1px solid rgba(56,189,248,0.45); padding:3px 8px; border-radius:8px;">● Cooking +${ck.qty} ${ck.unit || (p.unitLabel || 'L')}</span>` : '';
})()}
<span style="font-size: 14px; font-weight: 800; color: ${statusCol}; background: rgba(245, 158, 11, 0.12); padding: 4px 10px; border-radius: 8px;">${val} ${p.unitLabel || 'L'} (Low)</span>
</div>
</div>`;
}).join('');
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `<div style="display: flex; flex-direction: column; gap: 4px;">${htmlList}</div>`;
}
showModal({
title: currentLang === 'es' ? 'Alertas de Bajo Nivel de Prep' : 'Low Prep Inventory Alerts',
text: currentLang === 'es' ? 'Los siguientes guisos están en o por debajo de su par mínimo y disparan sugerencias automáticas de reposición:' : 'The following items are at or below par target and trigger automated prep/restock suggestions:',
type: 'custom-editor',
showCancel: false,
confirmLabel: 'Close'
});
}
function openTodayLogsModal(specificIndex) {
const editorEl = document.getElementById('modal-editor-container');
if (!editorEl) return;
const allEntries = (typeof specificIndex === 'number' && sessionHistory[specificIndex])
? [{ session: sessionHistory[specificIndex], num: specificIndex + 1, idx: specificIndex }]
: [...sessionHistory].map((s, idx) => ({ session: s, num: idx + 1, idx })).reverse();
const pendingEntries = allEntries.filter(({ session }) => {
const keys = session.items ? Object.keys(session.items) : [];
if (keys.length === 0) return false;
const st = session.orderStatus || 'requested';
return st === 'requested' || st === 'partial_ordered';
});
const completedEntries = allEntries.filter(({ session }) => {
const keys = session.items ? Object.keys(session.items) : [];
const st = session.orderStatus || (keys.length > 0 ? 'requested' : 'synced');
return keys.length === 0 || (st !== 'requested' && st !== 'partial_ordered');
});
const renderFullCard = ({ session, num, idx }) => {
const staffCol = getEmployeeColor(session.staff || 'Staff');
const keys = session.items ? Object.keys(session.items) : [];
const st = session.orderStatus || (keys.length > 0 ? 'requested' : 'synced');
const vSum = typeof getSessionVendorSummary === 'function' ? getSessionVendorSummary(session) : { pendingVendors: [], sentVendors: [] };
const stBadge = st === 'ordered'
? `<span style="font-size:10px; font-weight:800; color:#38BDF8; background:rgba(56,189,248,0.16); border:1px solid #38BDF8; padding:1px 6px; border-radius:6px;">✓ ORDERED</span>`
: (st === 'partial_ordered'
? `<span style="font-size:10px; font-weight:800; color:var(--amber-zone); background:rgba(245,158,11,0.18); border:1px solid var(--amber-zone); padding:1px 6px; border-radius:6px;">PENDING: ${vSum.pendingVendors.map(getVendorShortLabel).join(', ').toUpperCase()}</span>`
: (st === 'received'
? `<span style="font-size:10px; font-weight:800; color:var(--green-zone); background:rgba(34,197,94,0.16); border:1px solid var(--green-zone); padding:1px 6px; border-radius:6px;">✓ RECEIVED</span>`
: `<span style="font-size:10px; font-weight:800; color:var(--amber-zone); background:rgba(255,160,0,0.18); border:1px solid var(--amber-zone); padding:1px 6px; border-radius:6px;">PENDING</span>`));
const rowsHtml = keys.length > 0
? keys.map(k => {
const vKey = classifyDistributorForItem(k, session.type || '');
const _itObj = session.items[k] || {}; const isItemSent = _itObj.itemStatus === 'ordered' || _itObj.itemStatus === 'self_buy' || _itObj.itemStatus === 'received' || (vSum.sentVendors || []).includes(vKey) || st === 'ordered' || st === 'received';
const rowCol = isItemSent ? '#38BDF8' : 'var(--amber-zone)';
return `
<div style="display:flex; justify-content:space-between; font-size:12.5px; padding:4px 0; border-bottom:1px solid var(--separator-color);">
<span style="color:${isItemSent ? 'var(--text-main)' : 'var(--amber-zone)'}; font-weight:600;">${isItemSent ? '✓ ' : '● '}${tItem(k)}</span>
<span style="color:${rowCol}; font-weight:800;">${session.items[k].qty} ${session.items[k].unit}</span>
</div>
`;
}).join('')
: `<div style="font-size:12px; color:var(--text-muted); padding:4px 0;">Stock count synced (No restock items triggered)</div>`;
const notesHtml = session.notes
? `<div style="margin-top:6px; font-size:11.5px; color:var(--amber-zone);"><strong>Notes:</strong> ${session.notes}</div>`
: '';
const actionBtnsHtml = keys.length > 0 ? `
<div style="margin-top:8px; padding-top:8px; border-top:1px solid var(--card-border); display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="document.getElementById('custom-modal').style.display='none'; openHistoryDistributorDraftsModal(${idx});" style="background:#FFFFFF; border:1.5px solid #CBD5E1; color:#0F172A; padding:5px 11px; border-radius:6px; font-size:11px; font-weight:800; cursor:pointer;">✉ Send Email</button>
${st !== 'received' ? `<button type="button" onclick="document.getElementById('custom-modal').style.display='none'; openSessionOrderReceivingModal(${idx});" style="background:rgba(34,197,94,0.16); border:1px solid var(--green-zone); color:var(--green-zone); padding:5px 10px; border-radius:6px; font-size:11px; font-weight:800; cursor:pointer;">+ Receive / Partial</button>` : ''}
</div>
        ` : '';
return `
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-left:4px solid ${st === 'ordered' ? '#38BDF8' : (st === 'received' ? 'var(--green-zone)' : 'var(--amber-zone)')}; border-radius:10px; padding:12px; margin-bottom:10px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px; padding-bottom:6px; border-bottom:1px solid var(--card-border);">
<div style="display:flex; align-items:center; gap:6px;">
<strong style="font-size:13px; color:var(--text-main);">#${num} • ${session.type || 'Order'}</strong>
${stBadge}
</div>
<span style="font-size:11px; font-weight:700; color:${staffCol};">${session.staff || 'Staff'} • ${session.time}</span>
</div>
${rowsHtml}
${notesHtml}
${actionBtnsHtml}
</div>
`;
};
const renderCollapsedOrderedCard = (entry) => {
const { session, num, idx } = entry;
const st = session.orderStatus || 'ordered';
const isRec = st === 'received';
const col = isRec ? 'var(--green-zone)' : '#38BDF8';
const statusWord = isRec ? 'Received' : (st === 'synced' ? 'Synced' : 'Ordered');
const detailId = `today-ord-detail-${idx}`;
const keys = session.items ? Object.keys(session.items) : [];
const shortDept = (session.type || 'Order').replace('Single-Use Stock Count & Order', 'Supplies').replace('Containers Order', 'Containers');
return `
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-left:4px solid ${col}; border-radius:10px; padding:9px 12px; margin-bottom:8px;">
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; cursor:pointer;" onclick="const d=document.getElementById('${detailId}'); if(d) d.style.display = d.style.display==='none' ? 'block' : 'none';">
<div style="min-width:0; flex:1;">
<span style="font-size:12.5px; font-weight:800; color:${col};">✓ ${shortDept} ${statusWord}</span>
<span style="font-size:11.5px; color:var(--text-muted); margin-left:6px;">• ${session.orderedBy || session.staff || 'Staff'} (${session.time})</span>
</div>
<span style="font-size:10.5px; font-weight:800; color:var(--text-muted); background:var(--bg-layer-2); border:1px solid var(--card-border); padding:2px 8px; border-radius:999px; white-space:nowrap;">${keys.length} items ▾</span>
</div>
<div id="${detailId}" style="display:none; margin-top:8px; padding-top:8px; border-top:1px solid var(--card-border);">
${renderFullCard(entry)}
</div>
</div>
`;
};
let modalHtml = '';
modalHtml += `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; padding-bottom:8px; border-bottom:1px solid var(--card-border);">
<div style="font-size:11px; font-weight:900; color:var(--amber-zone); text-transform:uppercase; letter-spacing:0.06em;">
Pending Orders (${pendingEntries.length})
</div>
<button type="button" onclick="const m=document.getElementById('custom-modal'); if(m) m.style.display='none'; switchView('history');" style="background:rgba(32,227,178,0.16); border:1.5px solid var(--brand-teal); color:var(--brand-teal); padding:5px 11px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer; white-space:nowrap;">
Full Orders Page ➔
</button>
</div>
`;
if (pendingEntries.length === 0) {
modalHtml += `
<div style="background:rgba(16,185,129,0.10); border:1px solid var(--green-zone); color:var(--green-zone); border-radius:10px; padding:12px; font-size:12.5px; font-weight:800; text-align:center; margin-bottom:14px;">
            ✓ No orders are pending
</div>
`;
} else {
modalHtml += pendingEntries.map(renderFullCard).join('');
}
if (completedEntries.length > 0) {
modalHtml += `
<div style="font-size:11px; font-weight:900; color:#38BDF8; text-transform:uppercase; letter-spacing:0.06em; margin:14px 0 8px 0;">
            Ordered & Logged Today (${completedEntries.length}) — Tap to Expand
</div>
${completedEntries.map(renderCollapsedOrderedCard).join('')}
`;
}
editorEl.style.display = 'block';
editorEl.innerHTML = modalHtml;
showModal({
title: currentLang === 'es' ? 'Pedidos de Hoy (Pendientes y Enviados)' : 'Orders Today (Pending & Ordered)',
text: pendingEntries.length > 0
? `${pendingEntries.length} pending order(s) need email confirmation. Already-ordered items are collapsed below.`
: 'All orders for today are up to date.',
type: 'custom-editor',
showCancel: false,
confirmLabel: currentLang === 'es' ? 'Cerrar' : 'Close'
});
}
const SOMBREROS_LOCAL_TIPS_KEY = 'sombreros_user_tips_pref_v1';
const SOMBREROS_LOCAL_TOUR_DONE_KEY = 'sombreros_tour_dismissed_v1';
let userTipsEnabled = (safeStorageGet(SOMBREROS_LOCAL_TIPS_KEY, '0') === '1');
function applyUserTipsUI_(enabled) {
userTipsEnabled = Boolean(enabled);
document.body.classList.toggle('tips-enabled', userTipsEnabled);
const hBtn = document.getElementById('header-tips-btn');
if (hBtn) {
hBtn.innerText = userTipsEnabled ? 'Tips' : 'Tips Off';
hBtn.style.opacity = userTipsEnabled ? '1' : '0.65';
}
const sBtn = document.getElementById('studio-tips-btn');
if (sBtn) {
sBtn.innerText = userTipsEnabled ? 'Tips' : 'Tips Off';
sBtn.style.opacity = userTipsEnabled ? '1' : '0.5';
}
const mIcon = document.getElementById('menu-tips-icon');
const mPill = document.getElementById('menu-tips-pill');
if (mIcon) {
mIcon.style.color = userTipsEnabled ? '#38BDF8' : 'var(--text-muted)';
mIcon.style.fill = userTipsEnabled ? 'rgba(56,189,248,0.22)' : 'none';
}
if (mPill) {
mPill.innerText = userTipsEnabled ? 'ON' : 'OFF';
mPill.style.color = userTipsEnabled ? '#38BDF8' : 'var(--text-muted)';
mPill.style.borderColor = userTipsEnabled ? '#38BDF8' : 'var(--card-border)';
mPill.style.background = userTipsEnabled ? 'rgba(56,189,248,0.18)' : 'transparent';
}
const setTipsChk = document.getElementById('settings-user-tips-toggle');
if (setTipsChk) setTipsChk.checked = Boolean(userTipsEnabled);
}
function toggleUserTips(forceState) {
const next = typeof forceState === 'boolean' ? forceState : !userTipsEnabled;
safeStorageSet(SOMBREROS_LOCAL_TIPS_KEY, next ? '1' : '0');
applyUserTipsUI_(next);
}
let auphanConfig = {
endpointUrl: '',
apiKey: '',
lastSync: 'Connected · Store 10937'
};
let auphanItemLinks = {}; // { [hubItemName]: { auphanProduct, auphanProductId, auphanSku, supplier, multiplier } }
let productNameOverrides = {
'Beef - 1 Pack [Trimpac - Mon-Fri]': { staffName: 'Beef Outside Flats', supplierName: 'Beef Outside Flats', useAuphanForEmail: false, updatedAt: 1 },
'Pork - 1 Pack [Trimpac - Mon-Fri]': { staffName: 'Pork Shoulder BNL', supplierName: 'Pork Shoulder BNL', useAuphanForEmail: false, updatedAt: 1 },
'Chicken - Kilos [Other - Mon-Fri]': { staffName: 'Chicken Fillet', supplierName: 'Chicken Fillet', useAuphanForEmail: false, updatedAt: 1 },
'Paper Bags Large (Bolsas Papel LGR)': { staffName: 'Handled Paper Bag — Large', supplierName: '', useAuphanForEmail: null, updatedAt: 1 }
};
let hiddenCatalogItems = {
'Paper Bags Medium (Bolsas Papel Med)': { hidden: true, updatedAt: 1 }
};
let customCatalogItems = [];
let useAuphanNamesForPackagingEmails = true;
let useAuphanNamesUpdatedAt = 0;
let auphanProcessedReceiveKeys = {}; // { [syncKey]: { date, qty, hubItem, syncedAt } }
let auphanCatalogCache = []; // Cached list of ~2,753 Auphan products from Preset 1012
let auphanLastPulledReceiving = []; // Most recent receiving entries pulled from Auphan
let auphanLinkerFilterCat = 'all';
let auphanLinkerSearchTerm = '';
let auphanLinkerPickingHubName = null;
let auphanCatalogSearchTerm = '';

function updateAuphanLinkerCountBadge() {
const btn = document.getElementById('auphan-open-linker-btn');
const cnt = Object.keys(auphanItemLinks || {}).length;
if (btn) btn.innerText = `Link Auphan Items (${cnt})`;
}

function getAllLinkableHubItems() {
const items = [];
const seen = {};
const areaLabels = {
kitchen: 'Kitchen & Produce',
foh: 'FOH Store Supplies',
boh: 'BOH Containers'
};
const addIt = (name, category, unit) => {
if (!name || seen[name]) return;
seen[name] = true;
items.push({
name,
cleanName: tItem(name),
category,
areaLabel: areaLabels[category] || 'Kitchen & Produce',
unit: unit || 'Units'
});
};
// 1. Kitchen meats, dry goods, produce & salsa bundle items
(proteins || []).forEach(p => {
if (p.defaultOrder && p.defaultOrder.item) addIt(p.defaultOrder.item, 'kitchen', p.defaultOrder.unit);
if (p.defaultVeggies) {
Object.keys(p.defaultVeggies).forEach(v => addIt(v, 'kitchen', p.defaultVeggies[v].unit));
}
});
Object.keys(bundles || {}).forEach(bKey => {
Object.keys(bundles[bKey] || {}).forEach(v => addIt(v, 'kitchen', bundles[bKey][v].unit));
});
['White Onion - 50lbs [Freshpoint]', 'Red Onion - 5lbs [Freshpoint]', 'Roma Tomato - 25lbs [Freshpoint]', 'Peeled Tomatillo - 35lbs [Freshpoint]', 'Cilantro - Bunch [Freshpoint]', 'Limes', 'Jalapeño', 'Serrano', 'Poblano Pepper - 5lbs [Freshpoint]', 'Banana Leaves [Freshpoint]', 'Peeled Garlic Bags [Supermarket - Persia Foods]', 'Table Salt [Supermarket - Persia Foods / Sunrise]', 'Baking Powder [Other]', 'Knorr 1 Large Bottle [Molienda - Mon ONLY]', 'Pinto Bean 25lbs [Don Chendo]', 'Parboiled Rice 25lbs [Don Chendo]', 'Del Fuerte Pure Tomate Case 24 [Horizonte - Tue ONLY]', 'Chilaquiles Chips 7kg [Santa Rosa]', 'Aceite / Cooking Oil [Sunrise]', 'Mushrooms 500g [Other]', 'Sour Cream [Other]', 'Frozen Corn [Other]', 'Tortilla Taquera (Min 7) [Store Restock]', 'Tortilla Enchiladas 90ct (Min 1) [Store Restock]', 'Mole Paste (Min 2) [Store Restock]', 'Dried Chiles: Ancho / Guajillo / Pasilla (2lbs ea)', 'Beef - 1 Pack [Trimpac - Mon-Fri]', 'Pork - 1 Pack [Trimpac - Mon-Fri]', 'Chicken - Kilos [Other - Mon-Fri]'].forEach(k => addIt(k, 'kitchen', 'Units'));
(departmentCatalogs['foh-veggies'] || []).forEach(it => addIt(it.name, 'kitchen', it.unit));
// 2. FOH Store Supplies
(departmentCatalogs['foh-single'] || []).forEach(it => addIt(it.name, 'foh', it.orderUnit || it.unit));
// 3. BOH Containers & Packaging
(departmentCatalogs['boh-single'] || []).forEach(it => addIt(it.name, 'boh', it.orderUnit || it.unit));
// 3b. Default snapshot items (so hidden items remain linkable if needed) & custom catalog items
if (typeof _defaultDepartmentCatalogsSnapshot === 'object' && _defaultDepartmentCatalogsSnapshot) {
(_defaultDepartmentCatalogsSnapshot['foh-veggies'] || []).forEach(it => addIt(it.name, 'kitchen', it.unit));
(_defaultDepartmentCatalogsSnapshot['foh-single'] || []).forEach(it => addIt(it.name, 'foh', it.orderUnit || it.unit));
(_defaultDepartmentCatalogsSnapshot['boh-single'] || []).forEach(it => addIt(it.name, 'boh', it.orderUnit || it.unit));
}
(customCatalogItems || []).forEach(it => {
if (!it || it.deleted || !it.name) return;
const c = it.catalogKey === 'foh-single' ? 'foh' : (it.catalogKey === 'boh-single' ? 'boh' : 'kitchen');
addIt(it.name, c, it.orderUnit || it.unit || 'Units');
});
// 4. Any custom session items
(sessionHistory || []).forEach(s => {
if (s && s.items) {
Object.keys(s.items).forEach(k => addIt(k, 'kitchen', s.items[k].unit));
}
});
return items;
}

function getHubUnitForName(hubName) {
const allHub = getAllLinkableHubItems();
const found = allHub.find(h => h.name === hubName);
return (found && found.unit) ? found.unit : 'Unit';
}

function getSuggestedAuphanConversion(hubName, hubUnit) {
const txt = `${hubName || ''} ${hubUnit || ''}`.toLowerCase();
// Weight-based produce ordered in lb sacks/cases/bags but received by 1 kg in Auphan
const lbMatch = txt.match(/(\d+(?:\.\d+)?)\s*lbs?\b/);
if (lbMatch) {
const lbs = parseFloat(lbMatch[1]);
if (lbs > 0) {
const kgEquiv = Math.round((lbs * 0.45359237) * 100) / 100;
return { auphanPerHub: kgEquiv, auphanUnit: 'kg', reason: `${lbs} lb = ${kgEquiv} kg` };
}
}
if (txt.includes('lime')) {
return { auphanPerHub: 12, auphanUnit: 'each', reason: 'Limes received individually (~12 limes per kg — adjust as needed)' };
}
if (txt.includes('avocado') && txt.includes('case')) {
return { auphanPerHub: 20, auphanUnit: 'each', reason: 'Avocados received individually (~20 per case — adjust if full 48ct case)' };
}
if (txt.includes('cilantro') || txt.includes('bunch')) {
return { auphanPerHub: 1, auphanUnit: 'bunch', reason: '1:1 by the bunch' };
}
if (txt.includes('kg') || txt.includes('jalape') || txt.includes('serrano') || txt.includes('habanero')) {
return { auphanPerHub: 1, auphanUnit: 'kg', reason: '1:1 by the kg' };
}
return { auphanPerHub: 1, auphanUnit: 'unit', reason: '1:1 same unit' };
}

function getLinkAuphanPerHub(lnk) {
if (!lnk) return 1;
if (Number(lnk.auphanPerHub) > 0) return Number(lnk.auphanPerHub);
if (Number(lnk.multiplier) > 0 && Number(lnk.multiplier) !== 1) {
return Math.round((1 / Number(lnk.multiplier)) * 10000) / 10000;
}
return 1;
}

function normalizeAuphanText(s) {
return String(s || '').toLowerCase()
.replace(/[ñ]/gi, 'n')
.replace(/[áàä]/gi, 'a')
.replace(/[éèë]/gi, 'e')
.replace(/[íìï]/gi, 'i')
.replace(/[óòö]/gi, 'o')
.replace(/[úùü]/gi, 'u')
.replace(/[^a-z0-9]+/g, ' ')
.trim();
}

function normalizeHubItemKeyForAuphan(rawName) {
if (typeof normalizeCombinedOrderKey === 'function') {
return normalizeCombinedOrderKey(rawName);
}
const low = String(rawName || '').toLowerCase();
if (low.includes('garlic head') || (low.includes('garlic') && low.includes('tube'))) return 'garlic_heads_tube';
if (low.includes('peeled garlic')) return 'peeled_garlic_bags';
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

function findAuphanLinkForHubItem(hubName) {
if (!hubName || !auphanItemLinks || typeof auphanItemLinks !== 'object') return null;
if (auphanItemLinks[hubName]) {
return { hubKey: hubName, link: auphanItemLinks[hubName], matchType: 'exact' };
}
const targetNorm = normalizeHubItemKeyForAuphan(hubName);
const targetClean = (typeof tItem === 'function' ? tItem(hubName) : hubName).toLowerCase().trim();
const keys = Object.keys(auphanItemLinks);
for (let i = 0; i < keys.length; i++) {
const k = keys[i];
const lnk = auphanItemLinks[k];
if (!lnk) continue;
const kClean = (typeof tItem === 'function' ? tItem(k) : k).toLowerCase().trim();
if (kClean === targetClean || (targetNorm && normalizeHubItemKeyForAuphan(k) === targetNorm)) {
return { hubKey: k, link: lnk, matchType: 'alias' };
}
}
return null;
}

function migrateDefaultAvocadoCaseTo20() {
let changed = false;
Object.keys(auphanItemLinks || {}).forEach(k => {
const lnk = auphanItemLinks[k];
if (!lnk) return;
const low = `${k} ${lnk.auphanProduct || ''}`.toLowerCase();
if (low.includes('avocado') && Number(getLinkAuphanPerHub(lnk)) === 48 && !lnk.userConfirmedRatio) {
lnk.auphanPerHub = 20;
lnk.auphanUnit = lnk.auphanUnit || 'each';
lnk.v166MigratedAvocado20 = true;
lnk.updatedAt = Date.now();
changed = true;
}
});
if (changed) {
try { saveSombrerosState(true); } catch (e) {}
}
return changed;
}

function parseAuphanReceiveDateMs(rawDateStr) {
const s = String(rawDateStr || '').trim();
if (!s) return 0;
let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?/i);
if (m) {
let yr = Number(m[1]), mo = Number(m[2]) - 1, dy = Number(m[3]);
let hr = m[4] !== undefined ? Number(m[4]) : 12;
let mn = m[5] !== undefined ? Number(m[5]) : 0;
const ampm = (m[7] || '').toLowerCase();
if (ampm === 'pm' && hr < 12) hr += 12;
if (ampm === 'am' && hr === 12) hr = 0;
const d = new Date(yr, mo, dy, hr, mn, 0);
return isNaN(d.getTime()) ? 0 : d.getTime();
}
m = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{2,4})(?:\s+(\d{1,2}):(\d{2})\s*(am|pm)?)?/i);
if (m) {
const months = { jan:0, feb:1, mar:2, apr:3, may:4, jun:5, jul:6, aug:7, sep:8, sept:8, oct:9, nov:10, dec:11 };
const mo = months[m[1].toLowerCase().slice(0, 3)];
if (mo !== undefined) {
let yr = Number(m[3]);
if (yr < 100) yr += 2000;
const dy = Number(m[2]);
let hr = m[4] !== undefined ? Number(m[4]) : 12;
let mn = m[5] !== undefined ? Number(m[5]) : 0;
const ampm = (m[6] || '').toLowerCase();
if (ampm === 'pm' && hr < 12) hr += 12;
if (ampm === 'am' && hr === 12) hr = 0;
const d = new Date(yr, mo, dy, hr, mn, 0);
return isNaN(d.getTime()) ? 0 : d.getTime();
}
}
const parsed = Date.parse(s);
return isNaN(parsed) ? 0 : parsed;
}

function extractAuphanReceiveDateKey(rawDateStr) {
const ms = parseAuphanReceiveDateMs(rawDateStr);
if (ms > 0) {
const d = new Date(ms);
const y = d.getFullYear();
const mo = String(d.getMonth() + 1).padStart(2, '0');
const da = String(d.getDate()).padStart(2, '0');
return `${y}-${mo}-${da}`;
}
return (typeof getLocalDateKey === 'function') ? getLocalDateKey() : '';
}

function resolveHubItemForAuphanEntry(entry) {
const incProd = String(entry.product || entry.name || entry.item || '').trim();
const incProdLow = incProd.toLowerCase();
const incProdNorm = normalizeAuphanText(incProd);
const incId = String(entry.productId || '').trim();
const incSku = String(entry.sku || '').trim();

// 1. Check explicit Admin Auphan Item Links first (exact ID, SKU, or Product Name)
const linkKeys = Object.keys(auphanItemLinks || {});
for (let i = 0; i < linkKeys.length; i++) {
const hubName = linkKeys[i];
const lnk = auphanItemLinks[hubName];
if (!lnk) continue;
const perHub = getLinkAuphanPerHub(lnk);
if (incId && lnk.auphanProductId && String(lnk.auphanProductId) === incId) {
return { hubName, auphanPerHub: perHub, auphanUnit: lnk.auphanUnit || '', matchType: 'linked-id' };
}
if (incSku && lnk.auphanSku && String(lnk.auphanSku) === incSku) {
return { hubName, auphanPerHub: perHub, auphanUnit: lnk.auphanUnit || '', matchType: 'linked-sku' };
}
if (incProdLow && lnk.auphanProduct && String(lnk.auphanProduct).trim().toLowerCase() === incProdLow) {
return { hubName, auphanPerHub: perHub, auphanUnit: lnk.auphanUnit || '', matchType: 'linked-name' };
}
if (incProdNorm && lnk.auphanProduct && normalizeAuphanText(lnk.auphanProduct) === incProdNorm) {
return { hubName, auphanPerHub: perHub, auphanUnit: lnk.auphanUnit || '', matchType: 'linked-norm' };
}
}

// 2. Strict normalized exact match against Hub catalog items
if (incProdNorm) {
const allHub = getAllLinkableHubItems();
for (let i = 0; i < allHub.length; i++) {
const h = allHub[i];
const hRawNorm = normalizeAuphanText(h.name);
const hCleanNorm = normalizeAuphanText(h.cleanName);
if (incProdNorm === hRawNorm || incProdNorm === hCleanNorm) {
return { hubName: h.name, auphanPerHub: 1, auphanUnit: '', matchType: 'exact-name' };
}
}
}

return null;
}

window._auphanAutoSyncInFlight = false;
window._auphanLastAutoSyncMs = 0;

function maybeAutoSyncAuphanReceivingForOrders(force = false) {
const now = Date.now();
if (window._auphanAutoSyncInFlight) return;
if (!force && (now - (window._auphanLastAutoSyncMs || 0)) < 90000) return;
const hasOpenOrders = (sessionHistory || []).some(s => {
if (!s || !s.items || Object.keys(s.items).length === 0) return false;
const st = String(s.orderStatus || 'requested');
return st !== 'received' && st !== 'cancelled' && st !== 'synced';
});
if (!force && !hasOpenOrders) return;
if (!isRunningInsideGoogleAppsScript() && !cloudWebAppUrl) return;
window._auphanLastAutoSyncMs = now;
pullReceivingFromAuphanAPI(14, false, { silent: true });
}

function pullReceivingFromAuphanAPI(daysBack = 14, showSummaryModal = true, opts = {}) {
const isSilent = Boolean(opts && opts.silent);
const badge = document.getElementById('auphan-sync-status-badge');
const stage2Status = document.getElementById('hist-stage2-auphan-status');
if (badge) badge.innerText = '↻ Syncing Auphan…';
if (stage2Status) stage2Status.innerText = '↻ Checking Auphan…';
window._auphanAutoSyncInFlight = true;

if (!isSilent) {
showTopToast({
title: '☁ Syncing Auphan Receiving',
message: `Checking Store 10937 receiving logs (last ${daysBack} days)…`,
variant: 'ordered',
durationMs: 2200
});
}

const handleResponse = (res) => {
window._auphanAutoSyncInFlight = false;
window._auphanLastAutoSyncMs = Date.now();
if (!res || !res.ok) {
if (badge) badge.innerText = 'Sync Notice';
if (stage2Status) stage2Status.innerText = 'Auphan sync notice';
if (!isSilent) {
showTopToast({
title: 'Auphan Receiving Sync Notice',
message: (res && res.error) ? res.error : 'Could not reach Auphan Receiving backend. Make sure Code.js is deployed.',
variant: 'amber',
durationMs: 4500
});
}
return;
}
const entries = Array.isArray(res.items) ? res.items : [];
auphanLastPulledReceiving = entries;
if (typeof syncExpiryDatesFromAuphanReceiving_ === 'function') {
try { syncExpiryDatesFromAuphanReceiving_(entries, { silent: isSilent, expDateColId: res.expDateColId || '' }); } catch (e) {}
}
applyAuphanLiveReceivingEntries(entries, `Auphan API (${res.startDate || '14d'})`, showSummaryModal, { silent: isSilent });
};

if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run
.withSuccessHandler(handleResponse)
.withFailureHandler(err => handleResponse({ ok: false, error: String(err) }))
.getAuphanReceivingEntries(daysBack);
return;
} catch (e) {}
}

if (cloudWebAppUrl) {
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(`${cloudWebAppUrl}${sep}action=getAuphanReceiving&days=${encodeURIComponent(daysBack)}&t=${Date.now()}`)
.then(r => r.json())
.then(handleResponse)
.catch(err => handleResponse({ ok: false, error: 'Network error reaching Google Apps Script: ' + String(err) }));
} else {
handleResponse({ ok: false, error: 'Open via your deployed Google Apps Script Web App URL to sync Auphan Receiving live.' });
}
}

function getSessionStableKeyForAuphan(sess, idx) {
return String((sess && (sess.id || sess.createdAt)) || ('idx_' + idx));
}

function applyAuphanLiveReceivingEntries(entries, sourceLabel, showSummaryModal = true, opts = {}) {
const isSilent = Boolean(opts && opts.silent);
migrateDefaultAvocadoCaseTo20();
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const appliedMatches = [];
const skippedAlreadySynced = [];
const unlinkedRecentMap = {};

(entries || []).forEach(entry => {
const syncKey = entry.syncKey || ((entry.receiveId || entry.receiveDate || '') + '_' + (entry.productId || entry.product || entry.name || ''));
const rawQty = Number(entry.qty || entry.receivedQty || entry.quantity || 0);
if (rawQty <= 0) return;

const match = resolveHubItemForAuphanEntry(entry);
if (!match) {
const uKey = String(entry.product || entry.name || '').trim();
if (uKey && !unlinkedRecentMap[uKey]) {
unlinkedRecentMap[uKey] = entry;
}
return;
}

const divisor = Number(match.auphanPerHub) > 0 ? Number(match.auphanPerHub) : 1;
const effQty = Math.round((rawQty / divisor) * 100) / 100;
const unitCost = Number(entry.unitCost || entry.cost || 0);
const hubName = match.hubName;
const hubClean = tItem(hubName).toLowerCase();
const hubNormKey = normalizeHubItemKeyForAuphan(hubName);
const recDateMs = parseAuphanReceiveDateMs(entry.receiveDate || '');
const recDateKey = extractAuphanReceiveDateKey(entry.receiveDate || '');

const existingRec = (syncKey && auphanProcessedReceiveKeys && auphanProcessedReceiveKeys[syncKey]) ? auphanProcessedReceiveKeys[syncKey] : null;
const isLegacyOrRatioChanged = Boolean(existingRec && (!existingRec.v167 || Number(existingRec.divisorUsed || 1) !== divisor));
const appliedSessionsMap = (existingRec && existingRec.v166 && existingRec.appliedSessions && !isLegacyOrRatioChanged)
? Object.assign({}, existingRec.appliedSessions)
: {};

// Self-heal: verify every recorded appliedSessionsMap entry against live sessionHistory!
// If an open session item was reverted by a cloud refresh and does NOT actually have this syncKey applied, prune the phantom entry.
const liveSessionByKey = {};
(sessionHistory || []).forEach((s, i) => {
if (s) liveSessionByKey[getSessionStableKeyForAuphan(s, i)] = s;
});
let prunedPhantomRef = false;
Object.keys(appliedSessionsMap).forEach(refKey => {
const sepIdx = refKey.indexOf('__');
if (sepIdx === -1) return;
const sKey = refKey.slice(0, sepIdx);
const itemK = refKey.slice(sepIdx + 2);
const liveSess = liveSessionByKey[sKey];
if (!liveSess || !liveSess.items || !liveSess.items[itemK]) return;
const st = String(liveSess.orderStatus || 'requested');
if (st === 'received' || st === 'cancelled' || st === 'synced') return;
const liveIt = liveSess.items[itemK];
const hasThisSync = Boolean(liveIt.auphanMatchedInfo && liveIt.auphanMatchedInfo.syncKey === syncKey);
const ordQ = Number(liveIt.qty || 0);
const recQ = Number(liveIt.receivedQty || 0);
if (!hasThisSync && recQ < ordQ) {
delete appliedSessionsMap[refKey];
prunedPhantomRef = true;
}
});

let alreadyUsedForSessions = 0;
Object.keys(appliedSessionsMap).forEach(sk => { alreadyUsedForSessions += Number(appliedSessionsMap[sk] || 0); });
let remainingToDistribute = Math.max(0, Math.round((effQty - alreadyUsedForSessions) * 100) / 100);

let updatedOrderSessions = 0;

if (remainingToDistribute > 0.001 || isLegacyOrRatioChanged || prunedPhantomRef) {
const openIndexed = (sessionHistory || [])
.map((sess, idx) => ({ sess, idx }))
.filter(({ sess }) => {
if (!sess || !sess.items) return false;
const st = String(sess.orderStatus || 'requested');
if (st === 'received' || st === 'cancelled' || st === 'synced') return false;
return true;
})
.sort((a, b) => {
const aOrd = (a.sess.orderStatus === 'ordered' || a.sess.orderStatus === 'partial_ordered' || a.sess.orderStatus === 'partial') ? 0 : 1;
const bOrd = (b.sess.orderStatus === 'ordered' || b.sess.orderStatus === 'partial_ordered' || b.sess.orderStatus === 'partial') ? 0 : 1;
return (aOrd - bOrd) || (Number(a.sess.createdAt || 0) - Number(b.sess.createdAt || 0));
});

openIndexed.forEach(({ sess, idx }) => {
if (remainingToDistribute <= 0.001) return;
const sessKey = getSessionStableKeyForAuphan(sess, idx);

const sessCreated = Number(sess.createdAt || 0);
const sessDateKey = String(sess.dateKey || '').slice(0, 10);
if (recDateKey && sessDateKey) {
if (recDateKey < sessDateKey) return;
} else if (recDateMs > 0 && sessCreated > 0 && recDateMs < (sessCreated - 24 * 3600 * 1000)) {
return;
}

const incId = String(entry.productId || '').trim();
const incSku = String(entry.sku || '').trim();
const incProdLow = String(entry.product || entry.name || '').trim().toLowerCase();
const incProdNorm = (typeof normalizeAuphanText === 'function') ? normalizeAuphanText(incProdLow) : incProdLow;

let touchedSession = false;
Object.keys(sess.items).forEach(k => {
if (remainingToDistribute <= 0.001) return;
const kClean = tItem(k).toLowerCase();
const kNorm = normalizeHubItemKeyForAuphan(k);
let isNameMatch = (k === hubName || kClean === hubClean || (hubNormKey && kNorm === hubNormKey));
let itemDivisor = divisor;
if (!isNameMatch && typeof findAuphanLinkForHubItem === 'function') {
const kLnkInfo = findAuphanLinkForHubItem(k);
const kLnk = kLnkInfo && kLnkInfo.link;
if (kLnk) {
const lnkProdLow = String(kLnk.auphanProduct || '').trim().toLowerCase();
const lnkProdNorm = (typeof normalizeAuphanText === 'function') ? normalizeAuphanText(lnkProdLow) : lnkProdLow;
if (
(incId && kLnk.auphanProductId && String(kLnk.auphanProductId) === incId) ||
(incSku && kLnk.auphanSku && String(kLnk.auphanSku) === incSku) ||
(incProdLow && lnkProdLow && lnkProdLow === incProdLow) ||
(incProdNorm && lnkProdNorm && lnkProdNorm === incProdNorm)
) {
isNameMatch = true;
const kPerHub = (typeof getLinkAuphanPerHub === 'function') ? getLinkAuphanPerHub(kLnk) : Number(kLnk.auphanPerHub || 1);
if (kPerHub > 0) itemDivisor = kPerHub;
}
}
}
if (!isNameMatch) return;

const itemEffQty = Math.round((rawQty / itemDivisor) * 100) / 100;
const itemRemaining = itemDivisor !== divisor
? Math.max(0, Math.round((itemEffQty - (alreadyUsedForSessions * (divisor / itemDivisor))) * 100) / 100)
: remainingToDistribute;
if (itemRemaining <= 0.001) return;

const refKey = `${sessKey}__${k}`;
const it = sess.items[k];
if (!it || typeof it !== 'object') return;
const orderedQty = Number(it.qty || itemEffQty);
if (orderedQty <= 0) return;

const alreadyHasThisExactSync = Boolean(it.auphanMatchedInfo && it.auphanMatchedInfo.syncKey === syncKey && Number(it.auphanMatchedInfo.divisor || 1) === itemDivisor);
if (appliedSessionsMap[refKey] && alreadyHasThisExactSync && !isLegacyOrRatioChanged) return;

let baseRec = Number(it.receivedQty || 0);
if (baseRec > 0 && baseRec < orderedQty) {
const oldEff = Number((existingRec && existingRec.qty) || 0);
if (it.auphanMatchedInfo && it.auphanMatchedInfo.syncKey === syncKey) {
baseRec = Math.max(0, Math.round((baseRec - Number(it.auphanMatchedInfo.appliedQty || oldEff)) * 100) / 100);
} else if (!it.auphanMatchedInfo && (isLegacyOrRatioChanged || prunedPhantomRef || (itemDivisor > 1 && baseRec < orderedQty))) {
// Cleanly clear stale pre-v166 partial (e.g., Avocado 0.42 from old 48/case default) before re-applying
baseRec = 0;
}
}

const needed = Math.max(0, Math.round((orderedQty - baseRec) * 100) / 100);
if (needed <= 0) return;

let proposedAdd = Math.min(needed, itemRemaining);
let newRec = Math.round((baseRec + proposedAdd) * 100) / 100;

if (itemDivisor > 1 && (baseRec + itemRemaining) >= orderedQty * 0.94) {
newRec = orderedQty;
proposedAdd = needed;
}

it.receivedQty = Math.min(orderedQty, newRec);
it.auphanMatchedInfo = {
syncKey: syncKey,
auphanProduct: entry.product || entry.name || '',
auphanSku: entry.sku || '',
rawQty: rawQty,
auphanUnit: match.auphanUnit || entry.unit || '',
effQty: effQty,
divisor: divisor,
receiveDate: entry.receiveDate || '',
receiveId: entry.receiveId || '',
supplier: entry.supplier || '',
syncedAt: timeStr,
appliedQty: proposedAdd
};

if (it.receivedQty >= orderedQty) {
it.receivedQty = orderedQty;
it.auphanPendingReview = false;
it.missingAfterDelivery = false;
it.itemStatus = 'received';
it.receivedBy = 'Auphan POS';
it.receivedDate = recDateKey || getLocalDateKey();
it.receivedAt = timeStr;
if (typeof _histManualItemChoices === 'object' && _histManualItemChoices && typeof normalizeCombinedOrderKey === 'function') {
delete _histManualItemChoices[normalizeCombinedOrderKey(k)];
}
} else {
it.auphanPendingReview = false;
it.missingAfterDelivery = true;
it.itemStatus = 'auphan_short';
}

appliedSessionsMap[refKey] = proposedAdd;
remainingToDistribute = Math.max(0, Math.round((remainingToDistribute - proposedAdd) * 100) / 100);
touchedSession = true;
});

if (touchedSession) {
updatedOrderSessions++;
sess.receivingAttempted = true;
sess.updatedAt = Date.now();
sess.receivedBy = 'Auphan POS';
sess.receivedAt = timeStr;
sess.receivedDate = recDateKey || getLocalDateKey();
if (typeof recomputeSessionOrderStatusFromItems === 'function') {
recomputeSessionOrderStatusFromItems(sess);
} else {
const allDone = Object.keys(sess.items).every(k => Number(sess.items[k].receivedQty || 0) >= Number(sess.items[k].qty || 0));
const anyPendingReview = Object.keys(sess.items).some(k => Boolean(sess.items[k] && sess.items[k].auphanPendingReview));
sess.auphanAwaitingConfirm = Boolean(allDone && anyPendingReview);
sess.orderStatus = allDone ? (anyPendingReview ? 'partial' : 'received') : 'partial';
}
}
});
}

if (existingRec && updatedOrderSessions === 0 && !isLegacyOrRatioChanged) {
skippedAlreadySynced.push({ entry, hubName: match.hubName });
return;
}

if (!existingRec) {
['foh-single', 'boh-single'].forEach(deptKey => {
(departmentCatalogs[deptKey] || []).forEach(catItem => {
const cNorm = normalizeHubItemKeyForAuphan(catItem.name);
if (catItem.name === hubName || tItem(catItem.name).toLowerCase() === hubClean || (hubNormKey && cNorm === hubNormKey)) {
catItem.stock = Math.round((Number(catItem.stock || 0) + effQty) * 100) / 100;
if (unitCost > 0 && !isNaN(unitCost)) {
const prevCost = Number(catItem.lastUnitCost || 0);
if (prevCost > 0 && ((unitCost - prevCost) / prevCost) >= 0.05) {
if (!Array.isArray(window.supplierPriceJumpAlerts)) window.supplierPriceJumpAlerts = [];
const pctJump = Math.round(((unitCost - prevCost) / prevCost) * 1000) / 10;
window.supplierPriceJumpAlerts.unshift({
id: 'pj_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
item: catItem.name,
supplier: entry.supplier || '',
prevCost,
newCost: unitCost,
pctJump,
date: entry.receiveDate || getLocalDateKey(),
createdAt: Date.now()
});
window.supplierPriceJumpAlerts = window.supplierPriceJumpAlerts.slice(0, 40);
}
catItem.lastUnitCost = unitCost;
}
const tracker = singleUseOrderedTracker[catItem.name];
if (tracker) {
const rem = Math.round(((Number(tracker.qty || 0)) - effQty) * 100) / 100;
if (rem > 0.05) {
tracker.qty = rem;
tracker.status = 'ordered';
} else {
delete singleUseOrderedTracker[catItem.name];
delete recentlyOrderedItems[catItem.name];
singleUseAutoOrderToggles[catItem.id] = true;
}
} else {
delete recentlyOrderedItems[catItem.name];
singleUseAutoOrderToggles[catItem.id] = true;
}
}
});
});

Object.keys(recentlyOrderedItems || {}).forEach(rKey => {
if (rKey === hubName || tItem(rKey).toLowerCase() === hubClean || (hubNormKey && normalizeHubItemKeyForAuphan(rKey) === hubNormKey)) {
delete recentlyOrderedItems[rKey];
}
});
(proteins || []).forEach(p => {
if (p.defaultOrder && (p.defaultOrder.item === hubName || tItem(p.defaultOrder.item).toLowerCase() === hubClean || (hubNormKey && normalizeHubItemKeyForAuphan(p.defaultOrder.item) === hubNormKey))) {
meatOrderedInSession[p.id] = null;
}
});
}

if (syncKey) {
auphanProcessedReceiveKeys[syncKey] = {
date: entry.receiveDate || getLocalDateKey(),
qty: effQty,
rawAuphanQty: rawQty,
divisorUsed: divisor,
hubItem: hubName,
syncedAt: timeStr,
appliedSessions: appliedSessionsMap,
v166: true,
v167: true
};
}

if (!existingRec || updatedOrderSessions > 0) {
appliedMatches.push({
hubName,
auphanProduct: entry.product || entry.name,
qty: effQty,
rawAuphanQty: rawQty,
auphanUnit: match.auphanUnit || '',
divisor,
unitCost,
receiveDate: entry.receiveDate || '',
supplier: entry.supplier || '',
updatedOrderSessions
});
}
});

const pKeys = Object.keys(auphanProcessedReceiveKeys || {});
if (pKeys.length > 500) {
pKeys.slice(0, pKeys.length - 500).forEach(k => delete auphanProcessedReceiveKeys[k]);
}

const orderUpdatesCount = appliedMatches.filter(m => m.updatedOrderSessions > 0).length;
let groceryAutoMatched = 0;
if (typeof applyAuphanReceivingToGroceryOrders === 'function') {
try { groceryAutoMatched = applyAuphanReceivingToGroceryOrders(entries, sourceLabel) || 0; } catch (gErr) { console.warn('Grocery receiving sync:', gErr); }
}
const totalMatchedAll = orderUpdatesCount + groceryAutoMatched;
auphanConfig.lastSync = `Synced ${timeStr}` + (totalMatchedAll > 0 ? ` (${totalMatchedAll} matched)` : '');
const badge = document.getElementById('auphan-sync-status-badge');
if (badge) badge.innerText = auphanConfig.lastSync;
const stage2Status = document.getElementById('hist-stage2-auphan-status');
if (stage2Status) stage2Status.innerText = auphanConfig.lastSync;

updateAuphanLinkerCountBadge();
if (typeof autoConfirmPendingAuphanItemsSilently === 'function') autoConfirmPendingAuphanItemsSilently(false);
if (typeof reconcileActiveOrderTrackersFromSessions === 'function') reconcileActiveOrderTrackersFromSessions();
saveSombrerosState(true);

if (document.getElementById('view-home') && document.getElementById('view-home').classList.contains('active')) renderHomeDashboard();
if (document.getElementById('view-history') && document.getElementById('view-history').classList.contains('active')) renderHistoryView();
if (document.getElementById('view-foh-veggies') && document.getElementById('view-foh-veggies').classList.contains('active')) renderDepartmentOrderView('foh-veggies');
if (document.getElementById('view-order') && document.getElementById('view-order').classList.contains('active')) highlightKitchenOrderedButtons();
if (document.getElementById('view-stock-trends') && document.getElementById('view-stock-trends').classList.contains('active')) renderStockTrendsView();
if (document.getElementById('view-foh-single') && document.getElementById('view-foh-single').classList.contains('active')) renderSingleUseAuditList('foh-single');
if (document.getElementById('view-boh-single') && document.getElementById('view-boh-single').classList.contains('active')) renderSingleUseAuditList('boh-single');
if (document.getElementById('view-store-stock-count') && document.getElementById('view-store-stock-count').classList.contains('active') && typeof updateStoreStockPostDeliveryUI === 'function') updateStoreStockPostDeliveryUI();

if (showSummaryModal) {
openAuphanReceivingSyncSummaryModal(appliedMatches, skippedAlreadySynced, Object.values(unlinkedRecentMap), (entries || []).length);
} else if (orderUpdatesCount > 0 || groceryAutoMatched > 0) {
const ordMatches = appliedMatches.filter(m => m.updatedOrderSessions > 0);
showTopToast({
title: `✓ Auphan Delivery Auto-Cleared (${ordMatches.length + groceryAutoMatched})`,
message: (ordMatches.length ? ordMatches.slice(0, 2).map(m => `${tItem(m.hubName)} (${m.rawAuphanQty} ${m.auphanUnit || 'u'})`).join(', ') : '') + (groceryAutoMatched > 0 ? ((ordMatches.length ? ' · ' : '') + `${groceryAutoMatched} grocery item(s) matched`) : '') + ' — automatically moved to Delivered History.',
variant: 'ordered',
durationMs: 4200
});
} else if (!isSilent && appliedMatches.length > 0) {
showTopToast({
title: `✓ Auphan Receiving Synced (${appliedMatches.length})`,
message: appliedMatches.slice(0, 3).map(m => `${tItem(m.hubName)} (+${m.qty})`).join(', '),
variant: 'ordered',
durationMs: 3600
});
}
}

window._auphanSingleItemMode = false;

function openAuphanLinkerForSingleItem(hubName) {
if (!hubName) return;
window._auphanSingleItemMode = true;
const existingLookup = findAuphanLinkForHubItem(hubName);
const targetHubKey = existingLookup ? existingLookup.hubKey : hubName;
auphanLinkerPickingHubName = targetHubKey;
const isSupply = isHubItemSupplyCategory(targetHubKey);
auphanCatalogSelectedCategory = isSupply ? '__internal_all__' : 'all';
const cleanWords = String(tItem(targetHubKey) || targetHubKey)
.replace(/\s*\[[^\]]+\]/g, '')
.replace(/\s*\([^)]*\)/g, '')
.replace(/\s*-\s*.*$/g, '')
.replace(/\b(peeled|fresh|red|white|green|frozen|large|medium|small|sm|lgr|min\s*\d+)\b/gi, '')
.trim()
.split(/\s+/)
.filter(w => w.length >= 3);
auphanCatalogSearchTerm = isSupply ? (cleanWords[0] || '') : (cleanWords[0] || String(tItem(targetHubKey) || '').split(' ')[0] || '');

renderAuphanItemLinkerModalContent();
showModal({
title: `Link to Auphan — ${String(tItem(targetHubKey) || targetHubKey).replace(/\s*\[[^\]]+\]/g, '').replace(/\s*\([^)]*\)/g, '').trim()}`,
text: '',
type: 'custom-editor',
wide: true,
fullscreen: true,
showCancel: false,
confirmLabel: 'Done / Close'
});
fetchAuphanCatalogIfNeeded(() => {
const stEl = document.getElementById('auphan-cat-loaded-pill');
if (stEl) stEl.innerText = auphanCatalogCache.length > 0 ? `✓ ${auphanCatalogCache.length} Auphan items ready` : 'Offline catalog';
if (auphanLinkerPickingHubName && (stEl || document.getElementById('auphan-cat-picker-results') || document.getElementById('auphan-linker-hub-list'))) renderAuphanItemLinkerModalContent();
});
setTimeout(() => {
const inp = document.getElementById('auphan-cat-search-input');
if (inp) { inp.focus(); if (inp.value) inp.select(); }
}, 60);
}

function openAuphanRatioFixModal(normKey, hubName) {
const lookup = findAuphanLinkForHubItem(hubName);
if (!lookup || !lookup.link) {
openAuphanLinkerForSingleItem(hubName);
return;
}
const linkKey = lookup.hubKey;
const lnk = lookup.link;
const hubUnit = getHubUnitForName(hubName) || getHubUnitForName(linkKey) || 'Case';
const curPerHub = getLinkAuphanPerHub(lnk);
const curAUnit = lnk.auphanUnit || 'each';

const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `
<div style="display:flex; flex-direction:column; gap:10px;">
<div style="background:var(--bg-dark); border:1px solid var(--brand-teal); border-radius:9px; padding:10px 12px;">
<div style="font-size:10px; font-weight:800; color:var(--brand-teal); text-transform:uppercase;">Linked Auphan Product</div>
<div style="font-size:14px; font-weight:800; color:var(--text-main); margin-top:2px;">${escapeCashOutHtml(tItem(hubName))} → <span style="color:var(--green-zone);">${escapeCashOutHtml(lnk.auphanProduct || '')}</span></div>
${lnk.auphanSku ? `<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">SKU: ${escapeCashOutHtml(lnk.auphanSku)}</div>` : ''}
</div>
<div>
<label style="display:block; font-size:11.5px; font-weight:800; color:var(--text-secondary); margin-bottom:5px;">How many Auphan units equal <strong>1 ${escapeCashOutHtml(hubUnit)}</strong> in Sombreros Hub?</label>
<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
<input type="number" step="0.01" min="0.01" id="auphan-fixratio-perhub" class="notes-box" style="width:100px; min-height:38px; margin-bottom:0; padding:6px 10px; font-size:15px; font-weight:900; text-align:center;" value="${curPerHub}" onfocus="this.select()">
<select id="auphan-fixratio-unit" class="notes-box" style="flex:1; min-width:140px; min-height:38px; margin-bottom:0; padding:6px 10px; font-size:12.5px;">
<option value="each" ${curAUnit === 'each' ? 'selected' : ''}>each / individual</option>
<option value="kg" ${curAUnit === 'kg' ? 'selected' : ''}>kg</option>
<option value="bunch" ${curAUnit === 'bunch' ? 'selected' : ''}>bunch</option>
<option value="case" ${curAUnit === 'case' ? 'selected' : ''}>case / box</option>
<option value="pack" ${curAUnit === 'pack' ? 'selected' : ''}>pack / bag</option>
<option value="unit" ${curAUnit === 'unit' ? 'selected' : ''}>same unit (1:1)</option>
</select>
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:8px;">
<button type="button" class="co-subtle-toggle-btn" onclick="document.getElementById('auphan-fixratio-perhub').value=20; document.getElementById('auphan-fixratio-unit').value='each';">20 / case</button>
<button type="button" class="co-subtle-toggle-btn" onclick="document.getElementById('auphan-fixratio-perhub').value=48; document.getElementById('auphan-fixratio-unit').value='each';">48 / case</button>
<button type="button" class="co-subtle-toggle-btn" onclick="document.getElementById('auphan-fixratio-perhub').value=1; document.getElementById('auphan-fixratio-unit').value='unit';">1:1</button>
<button type="button" class="co-subtle-toggle-btn" onclick="document.getElementById('auphan-fixratio-perhub').value=11.34; document.getElementById('auphan-fixratio-unit').value='kg';">25lb → 11.34kg</button>
<button type="button" class="co-subtle-toggle-btn" onclick="document.getElementById('auphan-fixratio-perhub').value=15.88; document.getElementById('auphan-fixratio-unit').value='kg';">35lb → 15.88kg</button>
<button type="button" class="co-subtle-toggle-btn" onclick="document.getElementById('auphan-fixratio-perhub').value=22.68; document.getElementById('auphan-fixratio-unit').value='kg';">50lb → 22.68kg</button>
</div>
</div>
<div style="font-size:11px; color:var(--text-muted);">Saving recalculates any matching open deliveries from Auphan right away.</div>
</div>`;
}

showModal({
title: 'Adjust Auphan Conversion Ratio',
text: '',
type: 'custom-editor',
showCancel: true,
confirmLabel: 'Save Ratio & Recalculate ✓',
onConfirm: () => {
const nextPerHub = Math.max(0.01, Number(document.getElementById('auphan-fixratio-perhub')?.value) || 1);
const nextUnit = document.getElementById('auphan-fixratio-unit')?.value || curAUnit;
auphanItemLinks[linkKey].auphanPerHub = nextPerHub;
auphanItemLinks[linkKey].auphanUnit = nextUnit;
auphanItemLinks[linkKey].userConfirmedRatio = true;
auphanItemLinks[linkKey].updatedAt = Date.now();
saveSombrerosState(true);
if (Array.isArray(auphanLastPulledReceiving) && auphanLastPulledReceiving.length > 0) {
applyAuphanLiveReceivingEntries(auphanLastPulledReceiving, 'Ratio Recalculated', false);
} else {
pullReceivingFromAuphanAPI(14, false);
}
if (typeof renderHistoryView === 'function') renderHistoryView();
showTopToast({
title: '✓ Ratio Updated',
message: `${tItem(hubName)}: 1 ${hubUnit} = ${nextPerHub} ${nextUnit}`,
variant: 'ordered',
durationMs: 2800
});
}
});
}

function renderAuphanUnlinkedSyncList() {
const listBox = document.getElementById('auphan-sync-unlinked-list');
const searchInp = document.getElementById('auphan-sync-unlinked-search');
if (!listBox) return;
const allItems = window._auphanUnlinkedFullList || [];
const q = String(searchInp ? searchInp.value : '').trim().toLowerCase();
const terms = q.split(/\s+/).filter(Boolean);
const filtered = allItems.map((u, origIdx) => ({ u, origIdx })).filter(({ u }) => {
if (terms.length === 0) return true;
const hay = `${u.product || ''} ${u.supplier || ''} ${u.sku || ''} ${u.receiveDate || ''}`.toLowerCase();
return terms.every(t => hay.includes(t));
});
if (filtered.length === 0) {
listBox.innerHTML = `<div style="padding:14px; font-size:12px; color:var(--text-muted); text-align:center;">No unlinked deliveries matched "${escapeCashOutHtml(q)}".</div>`;
return;
}
listBox.innerHTML = filtered.map(({ u, origIdx }) => {
const safeProd = escapeCashOutHtml(u.product || '');
const safeSup = escapeCashOutHtml(u.supplier || '');
return `
<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:8px 11px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:8px; margin-bottom:6px; font-size:12.5px;">
<div style="min-width:0; flex:1;">
<div style="font-weight:700; color:var(--text-main); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${safeProd}</div>
<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">Qty ${u.qty} · ${safeSup || 'Auphan'} · ${escapeCashOutHtml(u.receiveDate || '')}</div>
</div>
<button type="button" onclick="openQuickLinkAuphanEntryToHub(${origIdx})" style="background:transparent; border:1.5px solid #38BDF8; color:#38BDF8; padding:5px 11px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; white-space:nowrap;">
Link to Hub…
</button>
</div>
`;
}).join('');
}

function openAuphanReceivingSyncSummaryModal(appliedMatches, skippedAlreadySynced, unlinkedEntries, totalEntries) {
const editorEl = document.getElementById('modal-editor-container');
if (!editorEl) return;
editorEl.style.display = 'flex';
editorEl.style.flexDirection = 'column';

const appliedHtml = appliedMatches.length > 0
? appliedMatches.map(m => `
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:7px 10px; background:rgba(16,185,129,0.10); border:1px solid rgba(16,185,129,0.35); border-radius:8px; margin-bottom:5px; font-size:12px;">
<div style="min-width:0; flex:1;">
<div style="font-weight:800; color:var(--green-zone);">✓ ${tItem(m.hubName)} (+${m.qty} Hub unit${m.qty === 1 ? '' : 's'})</div>
<div style="font-size:10.5px; color:var(--text-muted);">Auphan: ${escapeCashOutHtml(m.auphanProduct)} (${m.rawAuphanQty} ${escapeCashOutHtml(m.auphanUnit || 'units')}) · ${escapeCashOutHtml(m.receiveDate)}${m.unitCost > 0 ? ' · $' + m.unitCost.toFixed(2) : ''}</div>
</div>
<span style="font-size:10.5px; font-weight:800; color:var(--green-zone); white-space:nowrap;">${m.updatedOrderSessions > 0 ? 'Order Updated' : 'Stock Synced'}</span>
</div>
`).join('')
: `<div style="font-size:12px; color:var(--text-muted); padding:8px 10px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:8px;">No new linked deliveries to apply (${skippedAlreadySynced.length} already synced previously).</div>`;

const linkCount = Object.keys(auphanItemLinks || {}).length;
const allUnlinked = unlinkedEntries || [];
window._auphanUnlinkedFullList = allUnlinked;
window._auphanUnlinkedPreviewList = allUnlinked;

editorEl.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px; flex-wrap:wrap; flex-shrink:0;">
<span style="font-size:12px; color:var(--text-secondary);">Scanned <strong>${totalEntries}</strong> Auphan receiving rows · <strong>${linkCount}</strong> hub item(s) linked</span>
<button type="button" onclick="openAuphanItemLinkerModal()" style="background:rgba(56,189,248,0.16); border:1px solid #38BDF8; color:#38BDF8; padding:6px 12px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">
Open Full Item Linker ➔
</button>
</div>
<div style="flex-shrink:0; margin-bottom:10px;">
<div style="font-size:10.5px; font-weight:800; color:var(--green-zone); text-transform:uppercase; margin-bottom:5px;">Applied to Hub (${appliedMatches.length})</div>
<div style="max-height:24vh; overflow-y:auto; -webkit-overflow-scrolling:touch;">${appliedHtml}</div>
</div>
${allUnlinked.length > 0 ? `
<div style="flex:1; min-height:0; display:flex; flex-direction:column;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:4px; flex-shrink:0;">
<div style="font-size:10.5px; font-weight:800; color:var(--amber-zone); text-transform:uppercase;">Other Auphan Deliveries Not Tracked in Hub (${allUnlinked.length})</div>
<span style="font-size:10.5px; color:var(--text-muted); font-weight:700;">Retail/grocery items (e.g. canned goods, snacks) are safe to ignore</span>
</div>
<input type="text" id="auphan-sync-unlinked-search" class="notes-box" style="min-height:34px; margin-bottom:8px; padding:6px 10px; font-size:12.5px; flex-shrink:0;" placeholder="Search unlinked deliveries if looking for a kitchen/produce item (e.g. cilantro, onion)…" oninput="renderAuphanUnlinkedSyncList()">
<div id="auphan-sync-unlinked-list" style="flex:1; min-height:0; overflow-y:auto; -webkit-overflow-scrolling:touch; padding-right:4px;"></div>
</div>
` : ''}
`;

showModal({
title: 'Auphan Receiving Sync Complete',
text: '',
type: 'custom-editor',
wide: true,
fullscreen: true,
showCancel: false,
confirmLabel: 'Done'
});
if (allUnlinked.length > 0) renderAuphanUnlinkedSyncList();
}

function updateQuickLinkSuggestedConversion() {
const sel = document.getElementById('auphan-quick-hub-select');
const perInp = document.getElementById('auphan-quick-perhub');
const unitSel = document.getElementById('auphan-quick-unit');
const hintEl = document.getElementById('auphan-quick-conv-hint');
if (!sel || !perInp) return;
const hubName = sel.value || '';
const hubUnit = getHubUnitForName(hubName);
const sug = getSuggestedAuphanConversion(hubName, hubUnit);
perInp.value = sug.auphanPerHub;
if (unitSel) unitSel.value = sug.auphanUnit;
if (hintEl) {
hintEl.innerHTML = `1 <strong>${escapeCashOutHtml(hubUnit)}</strong> ordered in Hub = <strong>${sug.auphanPerHub} ${escapeCashOutHtml(sug.auphanUnit)}</strong> received in Auphan (${escapeCashOutHtml(sug.reason)}). <em>Only used for receiving — never changes your order amounts.</em>`;
}
}

function openQuickLinkAuphanEntryToHub(previewIdx) {
const entry = (window._auphanUnlinkedPreviewList || [])[previewIdx];
if (!entry) return;
const allHub = getAllLinkableHubItems();
const editorEl = document.getElementById('modal-editor-container');
if (!editorEl) return;
editorEl.style.display = 'block';
editorEl.innerHTML = `
<div style="background:var(--bg-dark); border:1px solid var(--brand-teal); border-radius:10px; padding:10px 12px; margin-bottom:10px;">
<div style="font-size:10px; font-weight:800; color:var(--brand-teal); text-transform:uppercase;">Auphan Product</div>
<div style="font-size:13.5px; font-weight:800; color:var(--text-main); margin-top:2px;">${escapeCashOutHtml(entry.product || '')}</div>
<div style="font-size:11px; color:var(--text-muted);">ID: ${escapeCashOutHtml(entry.productId || '—')} · SKU: ${escapeCashOutHtml(entry.sku || '—')} · Supplier: ${escapeCashOutHtml(entry.supplier || '—')}</div>
</div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:4px;">Match to which Sombreros Hub item?</label>
<select id="auphan-quick-hub-select" class="notes-box" style="min-height:38px; margin-bottom:10px; padding:7px 10px; font-size:13px;" onchange="updateQuickLinkSuggestedConversion()">
${allHub.map(h => `<option value="${escapeCashOutHtml(h.name)}">[${h.category.toUpperCase()}] ${escapeCashOutHtml(h.cleanName)} (${escapeCashOutHtml(h.unit)})</option>`).join('')}
</select>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:4px;">Receiving Conversion — How many Auphan units equal 1 Hub order unit?</label>
<div style="display:flex; gap:8px; align-items:center; margin-bottom:6px;">
<input type="number" step="0.01" min="0.01" id="auphan-quick-perhub" class="notes-box" style="width:110px; min-height:36px; margin-bottom:0; padding:6px 10px; font-size:13px; text-align:center;" value="1">
<select id="auphan-quick-unit" class="notes-box" style="flex:1; min-height:36px; margin-bottom:0; padding:6px 10px; font-size:13px;">
<option value="kg">kg (Auphan receives by 1 kg)</option>
<option value="each">each / individual (e.g. Limes, Avocados)</option>
<option value="bunch">bunch (e.g. Cilantro)</option>
<option value="case">case / box</option>
<option value="pack">pack / bag</option>
<option value="unit">same unit (1:1)</option>
</select>
</div>
<div id="auphan-quick-conv-hint" style="font-size:11px; color:var(--text-muted); line-height:1.4;"></div>
`;
updateQuickLinkSuggestedConversion();
showModal({
title: 'Link Auphan Delivery Item',
text: '',
type: 'custom-editor',
showCancel: true,
confirmLabel: 'Save Link & Re-Sync ✓',
onConfirm: () => {
const sel = document.getElementById('auphan-quick-hub-select');
const perInp = document.getElementById('auphan-quick-perhub');
const unitSel = document.getElementById('auphan-quick-unit');
const hubName = sel ? sel.value : '';
const perHub = Math.max(0.01, Number(perInp && perInp.value) || 1);
const aUnit = unitSel ? unitSel.value : 'unit';
if (!hubName) return;
const pool = buildAuphanMergedCatalogPool();
const foundCat = (pool.find(p => String(p.product || '').toLowerCase() === String(entry.product || '').toLowerCase()) || {}).category || '';
auphanItemLinks[hubName] = {
auphanProduct: entry.product || '',
auphanProductId: entry.productId || '',
auphanSku: entry.sku || '',
supplier: entry.supplier || '',
category: foundCat,
auphanPerHub: perHub,
auphanUnit: aUnit
};
updateAuphanLinkerCountBadge();
saveSombrerosState(true);
applyAuphanLiveReceivingEntries(auphanLastPulledReceiving, 'Auphan Link Applied', true);
}
});
}

function fetchAuphanCatalogIfNeeded(onReady) {
if (auphanCatalogCache && auphanCatalogCache.length > 0) {
onReady(auphanCatalogCache);
return;
}
const finish = (res) => {
if (res && res.ok && Array.isArray(res.items)) {
auphanCatalogCache = res.items;
onReady(auphanCatalogCache);
} else {
onReady([]);
}
};
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run
.withSuccessHandler(finish)
.withFailureHandler(() => finish(null))
.getAuphanCatalogForLinking();
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(`${cloudWebAppUrl}${sep}action=getAuphanCatalog&t=${Date.now()}`)
.then(r => r.json())
.then(finish)
.catch(() => finish(null));
} else {
finish(null);
}
}

let auphanCatalogSelectedCategory = 'all';

function refreshAuphanCatalogNow() {
auphanCatalogCache = [];
const stEl = document.getElementById('auphan-cat-loaded-pill');
if (stEl) stEl.innerText = '↻ Reloading Auphan catalog…';
fetchAuphanCatalogIfNeeded(() => {
const stEl2 = document.getElementById('auphan-cat-loaded-pill');
if (stEl2) stEl2.innerText = auphanCatalogCache.length > 0 ? `✓ ${auphanCatalogCache.length} Auphan items loaded` : 'Offline catalog';
if (stEl2 || document.getElementById('auphan-linker-hub-list') || document.getElementById('auphan-cat-picker-results')) renderAuphanItemLinkerModalContent();
});
}

const AUPHAN_INTERNAL_SUBCATS_UI = [
'Bags & Wraps',
'Cleaning & Chemicals',
'Cutlery, Straws & Napkins',
'POS & Paper Rolls',
'Takeout Packaging & Containers'
];

function getAuphanMenuPathInfo(rawCategory, rawParent) {
const raw = String(rawCategory || '').trim();
const par = String(rawParent || '').trim();
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
if (raw.includes('↳') || raw.includes('>')) {
const parts = raw.split(/[>↳]/).map(s => s.trim()).filter(Boolean);
const leaf = parts[parts.length - 1] || raw;
const isInt = norm(raw).includes('internal supplies') || AUPHAN_INTERNAL_SUBCATS_UI.some(sub => norm(sub) === norm(leaf));
return {
category: leaf,
parentCategory: isInt ? 'Internal Supplies' : (parts.length > 1 ? parts.slice(0, -1).join(' ↳ ') : par),
menuPath: parts.join(' ↳ '),
isInternalSupply: isInt
};
}
const matchedSub = AUPHAN_INTERNAL_SUBCATS_UI.find(sub => norm(sub) === norm(raw));
if (matchedSub) {
return {
category: matchedSub,
parentCategory: 'Internal Supplies',
menuPath: 'Internal Supplies ↳ ' + matchedSub,
isInternalSupply: true
};
}
if (norm(raw) === 'internal supplies' || norm(par) === 'internal supplies') {
return {
category: raw || 'Internal Supplies',
parentCategory: 'Internal Supplies',
menuPath: (raw && norm(raw) !== 'internal supplies') ? ('Internal Supplies ↳ ' + raw) : 'Internal Supplies',
isInternalSupply: true
};
}
return {
category: raw,
parentCategory: par,
menuPath: (par && raw) ? (par + ' ↳ ' + raw) : (raw || 'Uncategorized'),
isInternalSupply: false
};
}

function buildAuphanMenuPathBadgeHtml(itemOrCat, rawParent) {
let info;
if (itemOrCat && typeof itemOrCat === 'object') {
info = getAuphanMenuPathInfo(itemOrCat.menuPath || itemOrCat.category || '', itemOrCat.parentCategory || '');
if (itemOrCat.isInternalSupply) info.isInternalSupply = true;
} else {
info = getAuphanMenuPathInfo(itemOrCat || '', rawParent || '');
}
if (!info.menuPath || info.menuPath === 'Uncategorized') {
return `<span style="display:inline-flex; align-items:center; background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-muted); font-size:10px; font-weight:700; padding:1px 7px; border-radius:999px;">📁 Uncategorized</span>`;
}
if (info.isInternalSupply) {
const sub = (info.category && info.category.toLowerCase() !== 'internal supplies') ? info.category : '';
const labelHtml = sub
? `<strong>Internal Supplies</strong> <span style="opacity:0.85;">↳</span> ${escapeCashOutHtml(sub)}`
: `<strong>Internal Supplies</strong>`;
return `<span style="display:inline-flex; align-items:center; gap:3px; background:rgba(32,227,178,0.12); border:1px solid rgba(32,227,178,0.45); color:var(--brand-teal); font-size:10px; font-weight:700; padding:1px 8px; border-radius:999px;">📁 ${labelHtml}</span>`;
}
return `<span style="display:inline-flex; align-items:center; gap:3px; background:rgba(245,158,11,0.10); border:1px solid rgba(245,158,11,0.38); color:var(--amber-zone); font-size:10px; font-weight:700; padding:1px 8px; border-radius:999px;">📁 ${escapeCashOutHtml(info.menuPath)}</span>`;
}

function isHubItemSupplyCategory(hubName) {
const all = getAllLinkableHubItems();
const match = all.find(x => x.name === hubName);
if (match) return match.category === 'foh' || match.category === 'boh';
const low = String(hubName || '').toLowerCase();
return low.includes('[fe]') || low.includes('effy') || low.includes('container') || low.includes('bag') || low.includes('roll');
}

function openAuphanItemLinkerModal(initialCat) {
window._auphanSingleItemMode = false;
auphanLinkerPickingHubName = null;
auphanCatalogSelectedCategory = 'all';
if (initialCat) auphanLinkerFilterCat = initialCat;
renderAuphanItemLinkerModalContent();
showModal({
title: 'Auphan POS Item Linker',
text: '',
type: 'custom-editor',
wide: true,
fullscreen: true,
showCancel: false,
confirmLabel: 'Done / Close'
});
fetchAuphanCatalogIfNeeded(() => {
const stEl = document.getElementById('auphan-cat-loaded-pill');
if (stEl) stEl.innerText = auphanCatalogCache.length > 0 ? `✓ ${auphanCatalogCache.length} Auphan items ready` : 'Offline catalog';
if (auphanLinkerPickingHubName && (stEl || document.getElementById('auphan-cat-picker-results') || document.getElementById('auphan-linker-hub-list'))) renderAuphanItemLinkerModalContent();
});
}

function setAuphanLinkerCat(cat) {
auphanLinkerFilterCat = cat || 'all';
renderAuphanItemLinkerModalContent();
}

function isFuzzyMatchLinkerText_(haystack, query) {
  const h = String(haystack || '').toLowerCase();
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  if (h.indexOf(q) !== -1) return true;
  // Multi-word AND match
  const toks = q.split(/\s+/).filter(Boolean);
  if (toks.length > 1 && toks.every(t => h.indexOf(t) !== -1)) return true;
  // Typo-tolerant 3+ char prefix fallback (e.g. "chid" -> "chi" matches "Chicken Fillet")
  if (q.length >= 3 && h.indexOf(q.slice(0, 3)) !== -1) return true;
  // Subsequence fallback
  let qi = 0;
  for (let i = 0; i < h.length && qi < q.length; i++) {
    if (h[i] === q[qi]) qi++;
  }
  return qi === q.length;
}

function buildAuphanLinkerHubRowsHtml_() {
  const allHub = getAllLinkableHubItems();
  const q = String(auphanLinkerSearchTerm || '').trim().toLowerCase();
  const baseCat = allHub.filter(h => {
    const isLinked = Boolean(auphanItemLinks[h.name]);
    if (auphanLinkerFilterCat === 'linked' && !isLinked) return false;
    if (auphanLinkerFilterCat === 'unlinked' && isLinked) return false;
    if (['kitchen', 'foh', 'boh'].includes(auphanLinkerFilterCat) && h.category !== auphanLinkerFilterCat) return false;
    return true;
  });
  let filtered = q
    ? baseCat.filter(h => h.cleanName.toLowerCase().includes(q) || h.name.toLowerCase().includes(q))
    : baseCat;
  // Typo-tolerant fallback if strict substring returns nothing
  let usedFuzzy = false;
  if (q && filtered.length === 0) {
    filtered = baseCat.filter(h => isFuzzyMatchLinkerText_(h.cleanName + ' ' + h.name, q));
    usedFuzzy = filtered.length > 0;
  }

  if (filtered.length === 0) {
    return `<div style="padding:18px; font-size:13px; color:var(--text-muted); text-align:center;">No hub items match "${escapeCashOutHtml(auphanLinkerSearchTerm)}".</div>`;
  }

  const fuzzyBanner = usedFuzzy
    ? `<div style="padding:6px 12px; font-size:11px; color:var(--amber-zone); background:rgba(245,158,11,0.08); border-bottom:1px solid var(--separator-color);">Showing closest matches for "${escapeCashOutHtml(auphanLinkerSearchTerm)}"</div>`
    : '';

  return fuzzyBanner + filtered.map(h => {
    const lnk = auphanItemLinks[h.name];
    const escHub = h.name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const pathBadge = lnk ? buildAuphanMenuPathBadgeHtml(lnk) : '';
    const lnkThumbHtml = (lnk && typeof buildAuphanVisualThumbButtonHtml === 'function')
      ? buildAuphanVisualThumbButtonHtml({ product: lnk.auphanProduct, sku: lnk.auphanSku || '', category: lnk.category || '', menuPath: lnk.menuPath || '', isInternalSupply: lnk.isInternalSupply }, true)
      : '';
    return `
<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 14px; border-bottom:1px solid var(--separator-color); font-size:13px;">
${lnkThumbHtml}
<div style="min-width:0; flex:1;">
<div style="font-weight:700; color:var(--text-main); display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
<span>${escapeCashOutHtml(h.cleanName)}</span>
<span style="font-size:10px; font-weight:800; padding:1px 7px; border-radius:999px; background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-secondary);">${escapeCashOutHtml(h.areaLabel || 'Kitchen & Produce')}</span>
</div>
${lnk
  ? `<div style="font-size:11.5px; color:var(--green-zone); font-weight:700; margin-top:3px; display:flex; align-items:center; flex-wrap:wrap; gap:6px;"><span>↳ Auphan: <strong>${escapeCashOutHtml(lnk.auphanProduct)}</strong>${lnk.auphanSku ? ' <span style="color:var(--text-muted); font-weight:600;">(' + escapeCashOutHtml(lnk.auphanSku) + ')</span>' : ''}</span>${pathBadge}</div>`
  : `<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">Not linked yet</div>`}
</div>
<div style="display:flex; gap:6px; flex-shrink:0;">
<button type="button" onclick="startPickingAuphanMatchForHub('${escHub}')" style="background:${lnk ? 'var(--bg-layer-2)' : 'rgba(56,189,248,0.14)'}; border:1px solid ${lnk ? 'var(--card-border)' : '#38BDF8'}; color:${lnk ? 'var(--text-secondary)' : '#38BDF8'}; padding:6px 12px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">
${lnk ? 'Change' : 'Link…'}
</button>
${lnk ? `<button type="button" onclick="removeAuphanItemLink('${escHub}')" style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.4); color:var(--red-zone); padding:6px 9px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;" title="Unlink">✕</button>` : ''}
</div>
</div>`;
  }).join('');
}

function setAuphanLinkerSearch(val) {
  auphanLinkerSearchTerm = String(val || '');
  const listEl = document.getElementById('auphan-linker-hub-list');
  if (listEl) {
    listEl.innerHTML = buildAuphanLinkerHubRowsHtml_();
  } else {
    renderAuphanItemLinkerModalContent();
  }
}

function startPickingAuphanMatchForHub(hubName) {
auphanLinkerPickingHubName = hubName;
const isSupply = isHubItemSupplyCategory(hubName);
// For FOH Supplies & BOH Containers, filter straight to Internal Supplies by default!
auphanCatalogSelectedCategory = isSupply ? '__internal_all__' : 'all';
auphanCatalogSearchTerm = isSupply ? '' : (tItem(hubName).split(' ')[0] || '');
renderAuphanItemLinkerModalContent();
setTimeout(() => {
const inp = document.getElementById('auphan-cat-search-input');
if (inp) { inp.focus(); if (inp.value) inp.select(); }
}, 40);
}

function cancelPickingAuphanMatch() {
window._auphanSingleItemMode = false;
auphanLinkerPickingHubName = null;
renderAuphanItemLinkerModalContent();
}

function applyAuphanConversionPreset(perHubVal, unitLabel) {
const perInp = document.getElementById('auphan-picker-perhub-input');
const unitSel = document.getElementById('auphan-picker-auphanunit-select');
if (perInp) perInp.value = perHubVal;
if (unitSel && unitLabel) unitSel.value = unitLabel;
updateAuphanPickerConversionPreview();
}

function updateAuphanPickerConversionPreview() {
const prevEl = document.getElementById('auphan-picker-conv-preview');
const perInp = document.getElementById('auphan-picker-perhub-input');
const unitSel = document.getElementById('auphan-picker-auphanunit-select');
if (!prevEl || !auphanLinkerPickingHubName) return;
const hubUnit = getHubUnitForName(auphanLinkerPickingHubName);
const val = Math.max(0.01, Number(perInp && perInp.value) || 1);
const uLbl = (unitSel && unitSel.value) ? unitSel.value : 'unit';
prevEl.innerHTML = `Optional receiving translation: <strong>${val} ${escapeCashOutHtml(uLbl)}</strong> in Auphan = <strong>1 ${escapeCashOutHtml(hubUnit)}</strong> in Hub.`;
}

var _lastAuphanLinkConfirmation = '';

function normHubLinkKey(rawName) {
  return String(rawName || '')
    .replace(/\s*\[[^\]]+\]/g, '')
    .trim()
    .toLowerCase();
}

function findOtherHubItemLinkedToAuphan(auphanProd, auphanSku, excludeHubName) {
  const pLow = String(auphanProd || '').trim().toLowerCase();
  const sLow = String(auphanSku || '').trim().toLowerCase();
  const exNorm = normHubLinkKey(excludeHubName);
  if (!pLow && !sLow) return '';
  const keys = Object.keys(auphanItemLinks || {});
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (k === excludeHubName || (exNorm && normHubLinkKey(k) === exNorm)) continue;
    const lnk = auphanItemLinks[k];
    if (!lnk) continue;
    const lp = String(lnk.auphanProduct || '').trim().toLowerCase();
    const ls = String(lnk.auphanSku || '').trim().toLowerCase();
    if ((sLow && ls && sLow === ls) || (pLow && lp && pLow === lp)) {
      return (typeof tItem === 'function' ? tItem(k) : k);
    }
  }
  return '';
}

function findCurrentHubLinkObj(hubName) {
  if (!hubName || !auphanItemLinks) return null;
  if (auphanItemLinks[hubName]) return auphanItemLinks[hubName];
  const targetNorm = normHubLinkKey(hubName);
  if (!targetNorm) return null;
  const keys = Object.keys(auphanItemLinks);
  for (let i = 0; i < keys.length; i++) {
    if (normHubLinkKey(keys[i]) === targetNorm) return auphanItemLinks[keys[i]];
  }
  return null;
}

function confirmAuphanLinkByKey(btnEl, candKey) {
  const reg = window._auphanLinkCandidateRegistry || {};
  const c = reg[candKey];
  if (!c) {
    if (auphanLinkerPickingHubName) {
      saveAuphanItemLinkSelection(auphanLinkerPickingHubName, '', '', '', '', '', '');
    }
    return;
  }
  confirmAuphanLinkClick(btnEl, c.hubName, c.auphanProd, c.auphanSku, c.auphanProdId, c.supplier, c.auphanCategory, c.auphanMenuPath);
}

function confirmAuphanLinkClick(btnEl, hubName, auphanProd, auphanSku, auphanProdId, supplier, auphanCategory, auphanMenuPath) {
  if (btnEl) {
    btnEl.style.background = 'var(--green-zone)';
    btnEl.style.borderColor = 'var(--green-zone)';
    btnEl.style.color = '#0B1220';
    btnEl.innerText = '✓ Linked';
  }
  const cleanHub = String(typeof tItem === 'function' ? tItem(hubName) : hubName).replace(/\s*\[[^\]]+\]/g, '').trim();
  _lastAuphanLinkConfirmation = `${cleanHub} → ${auphanProd}${auphanSku ? ' [' + auphanSku + ']' : ''}`;
  saveAuphanItemLinkSelection(hubName, auphanProd, auphanSku, auphanProdId, supplier, auphanCategory, auphanMenuPath);
}

function saveAuphanItemLinkSelection(hubName, auphanProd, auphanSku, auphanProdId, supplier, auphanCategory, auphanMenuPath) {
const perInp = document.getElementById('auphan-picker-perhub-input');
const unitSel = document.getElementById('auphan-picker-auphanunit-select');
const perHub = Math.max(0.01, Number(perInp && perInp.value) || 1);
const aUnit = (unitSel && unitSel.value) ? unitSel.value : 'unit';
const pathInfo = getAuphanMenuPathInfo(auphanMenuPath || auphanCategory || '');
const linkRecord = {
auphanProduct: auphanProd || '',
auphanProductId: auphanProdId || '',
auphanSku: auphanSku || '',
supplier: supplier || '',
category: pathInfo.category || auphanCategory || '',
parentCategory: pathInfo.parentCategory || '',
menuPath: pathInfo.menuPath || '',
isInternalSupply: pathInfo.isInternalSupply,
auphanPerHub: perHub,
auphanUnit: aUnit,
userConfirmedRatio: true,
updatedAt: Date.now()
};
const targetNorm = normHubLinkKey(hubName);
let storedKeys = 0;
Object.keys(auphanItemLinks || {}).forEach(k => {
  if (normHubLinkKey(k) === targetNorm) {
    auphanItemLinks[k] = Object.assign({}, linkRecord);
    storedKeys++;
  }
});
if (storedKeys === 0 || !auphanItemLinks[hubName]) {
  auphanItemLinks[hubName] = Object.assign({}, linkRecord);
}
updateAuphanLinkerCountBadge();
saveSombrerosState(true);
if (Array.isArray(auphanLastPulledReceiving) && auphanLastPulledReceiving.length > 0) {
  applyAuphanLiveReceivingEntries(auphanLastPulledReceiving, 'Auphan Link Applied', false, { silent: true });
}
if (typeof renderHistoryView === 'function') renderHistoryView();
if (!window._auphanSingleItemMode) {
  auphanLinkerPickingHubName = null;
  renderAuphanItemLinkerModalContent();
} else {
  window._auphanSingleItemMode = false;
  renderAuphanItemLinkerModalContent();
}
showTopToast({
title: '✓ Linked to Auphan',
message: `${tItem(hubName)} → ${auphanProd}${pathInfo.menuPath ? ' (' + pathInfo.menuPath + ')' : ''}`,
variant: 'ordered',
durationMs: 3200
});
}

function removeAuphanItemLink(hubName) {
delete auphanItemLinks[hubName];
updateAuphanLinkerCountBadge();
saveSombrerosState(true);
renderAuphanItemLinkerModalContent();
}

function buildAuphanMergedCatalogPool() {
const metaByProd = {};
const metaBySku = {};
(auphanCatalogCache || []).forEach(c => {
const k = String(c.product || '').trim().toLowerCase();
const s = String(c.sku || '').trim();
const info = getAuphanMenuPathInfo(c.menuPath || c.category || '', c.parentCategory || '');
if (c.isInternalSupply) info.isInternalSupply = true;
if (k) metaByProd[k] = info;
if (s) metaBySku[s] = info;
});

const combinedMap = {};
(auphanLastPulledReceiving || []).forEach(r => {
const k = String(r.product || '').trim().toLowerCase();
if (!k) return;
const info = (r.sku && metaBySku[String(r.sku).trim()]) || metaByProd[k] || getAuphanMenuPathInfo(r.category || '');
if (!combinedMap[k]) {
combinedMap[k] = {
product: r.product,
sku: r.sku || '',
productId: r.productId || '',
supplier: r.supplier || '',
category: info.category,
parentCategory: info.parentCategory,
menuPath: info.menuPath,
isInternalSupply: info.isInternalSupply,
recent: true
};
}
});
(auphanCatalogCache || []).forEach(c => {
const k = String(c.product || '').trim().toLowerCase();
if (!k) return;
const info = getAuphanMenuPathInfo(c.menuPath || c.category || '', c.parentCategory || '');
if (c.isInternalSupply) info.isInternalSupply = true;
const mergeCodes = (prevCodes, s1, b1, arr1) => {
const set = {};
(Array.isArray(prevCodes) ? prevCodes : []).forEach(x => { const v = String(x || '').trim(); if (v) set[v] = true; });
(Array.isArray(arr1) ? arr1 : []).forEach(x => { const v = String(x || '').trim(); if (v) set[v] = true; });
if (s1 && String(s1).trim()) set[String(s1).trim()] = true;
if (b1 && String(b1).trim()) set[String(b1).trim()] = true;
return Object.keys(set);
};
if (!combinedMap[k]) {
combinedMap[k] = {
product: c.product,
sku: c.sku || c.barcode || '',
barcode: c.barcode || '',
allCodes: mergeCodes([], c.sku, c.barcode, c.allCodes),
productId: c.productId || '',
supplier: c.supplier || '',
category: info.category,
parentCategory: info.parentCategory,
menuPath: info.menuPath,
isInternalSupply: info.isInternalSupply,
imageUrl: c.imageUrl || '',
stock: c.stock,
price: c.price
};
} else {
if (!combinedMap[k].sku && (c.sku || c.barcode)) combinedMap[k].sku = c.sku || c.barcode;
if (!combinedMap[k].barcode && c.barcode) combinedMap[k].barcode = c.barcode;
combinedMap[k].allCodes = mergeCodes(combinedMap[k].allCodes, combinedMap[k].sku, combinedMap[k].barcode, (c.allCodes || []).concat([c.sku, c.barcode]));
if (!combinedMap[k].category && info.category) {
combinedMap[k].category = info.category;
combinedMap[k].parentCategory = info.parentCategory;
combinedMap[k].menuPath = info.menuPath;
combinedMap[k].isInternalSupply = info.isInternalSupply;
}
if (combinedMap[k].stock === undefined && c.stock !== undefined) combinedMap[k].stock = c.stock;
if (!combinedMap[k].imageUrl && c.imageUrl) combinedMap[k].imageUrl = c.imageUrl;
if (!combinedMap[k].price && c.price) combinedMap[k].price = c.price;
}
});
return Object.values(combinedMap);
}

function renderAuphanCatalogPickerResults() {
const listBox = document.getElementById('auphan-cat-picker-results');
if (!listBox || !auphanLinkerPickingHubName) return;
const q = String(auphanCatalogSearchTerm || '').trim().toLowerCase();
const selCat = String(auphanCatalogSelectedCategory || 'all');

const pool = buildAuphanMergedCatalogPool();
if (pool.length === 0) {
listBox.innerHTML = `<div style="padding:18px; font-size:13px; color:var(--text-muted); text-align:center;">Loading Auphan catalog…</div>`;
return;
}

const terms = q.split(/\s+/).filter(Boolean);
const filtered = pool.filter(it => {
if (selCat === '__internal_all__') {
if (!it.isInternalSupply) return false;
} else if (selCat !== 'all') {
if (String(it.category || '').toLowerCase() !== selCat.toLowerCase() && String(it.menuPath || '').toLowerCase() !== selCat.toLowerCase()) return false;
}
if (terms.length === 0) return true;
const hay = `${it.product} ${it.sku} ${it.supplier} ${it.menuPath || it.category || ''}`.toLowerCase();
return terms.every(t => hay.includes(t));
});

// Sort Internal Supplies first when viewing All Categories
filtered.sort((a, b) => {
if (Boolean(a.isInternalSupply) !== Boolean(b.isInternalSupply)) return a.isInternalSupply ? -1 : 1;
const ca = String(a.category || '');
const cb = String(b.category || '');
if (ca !== cb) return ca.localeCompare(cb);
return String(a.product || '').localeCompare(String(b.product || ''));
});

const displayList = filtered.slice(0, 120);
if (displayList.length === 0) {
listBox.innerHTML = `<div style="padding:18px; font-size:13px; color:var(--text-muted); text-align:center;">No Auphan products matched${q ? ' "' + escapeCashOutHtml(q) + '"' : ''} in this folder. Try switching to <strong>All Internal Supplies</strong> or <strong>All Store Categories</strong> above.</div>`;
return;
}

const escHub = auphanLinkerPickingHubName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
let recentMatchBannerHtml = '';
if (Array.isArray(auphanLastPulledReceiving) && auphanLastPulledReceiving.length > 0) {
const hubNorm = normalizeHubItemKeyForAuphan(auphanLinkerPickingHubName);
const seenRec = {};
const recHits = [];
auphanLastPulledReceiving.forEach(r => {
const rProd = String(r.product || r.name || '').trim();
if (!rProd) return;
const rLow = rProd.toLowerCase();
if (seenRec[rLow]) return;
const hay = `${rProd} ${r.sku || ''}`.toLowerCase();
const normMatch = hubNorm && normalizeHubItemKeyForAuphan(rProd) === hubNorm;
const termMatch = terms.length > 0 && terms.every(t => hay.includes(t));
if (normMatch || termMatch) {
seenRec[rLow] = true;
recHits.push(r);
}
});
if (recHits.length > 0) {
recentMatchBannerHtml = `<div style="padding:8px 10px; background:rgba(16,185,129,0.10); border-bottom:1.5px solid rgba(16,185,129,0.45);">
<div style="font-size:10px; font-weight:900; color:var(--green-zone); text-transform:uppercase; letter-spacing:0.05em; margin-bottom:6px;">✨ Recently Received in Auphan (1-Tap Match)</div>
${recHits.slice(0, 4).map(r => {
const candRecKey = registerLinkCand({
  hubName: auphanLinkerPickingHubName,
  auphanProd: r.product || '',
  auphanSku: r.sku || '',
  auphanProdId: r.productId || '',
  supplier: r.supplier || '',
  auphanCategory: '',
  auphanMenuPath: ''
});
const escP = String(r.product || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const escS = String(r.sku || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const escId = String(r.productId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const escSup = String(r.supplier || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
return `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 8px; background:var(--bg-dark); border:1px solid rgba(16,185,129,0.35); border-radius:8px; margin-bottom:4px;">
<div style="min-width:0; flex:1;">
<div style="font-size:12.5px; font-weight:800; color:var(--text-main);">${escapeCashOutHtml(r.product || '')}</div>
<div style="font-size:10.5px; color:var(--text-muted);">Received Qty ${escapeCashOutHtml(String(r.qty || ''))} · ${escapeCashOutHtml(r.receiveDate || '')}${r.sku ? ' · SKU ' + escapeCashOutHtml(r.sku) : ''}</div>
</div>
<button type="button" data-auphan-cand="${candRecKey}" onclick="confirmAuphanLinkByKey(this, this.getAttribute('data-auphan-cand'))" style="padding:6px 12px; border-radius:7px; background:var(--green-zone); border:none; color:#0F172A; font-size:11.5px; font-weight:900; cursor:pointer; flex-shrink:0;">Link Now ✓</button>
</div>`;
}).join('')}
</div>`;
}
}
window._auphanLinkCandidateRegistry = window._auphanLinkCandidateRegistry || {};
const registerLinkCand = (candObj) => {
  const ck = 'lkc_' + Math.random().toString(36).slice(2, 10);
  window._auphanLinkCandidateRegistry[ck] = candObj;
  return ck;
};
listBox.innerHTML = recentMatchBannerHtml + displayList.map(it => {
const candKey = registerLinkCand({
  hubName: auphanLinkerPickingHubName,
  auphanProd: it.product || '',
  auphanSku: it.sku || '',
  auphanProdId: it.productId || '',
  supplier: it.supplier || '',
  auphanCategory: it.category || '',
  auphanMenuPath: it.menuPath || it.category || ''
});
const escP = String(it.product || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const escS = String(it.sku || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const escId = String(it.productId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const escSup = String(it.supplier || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const escCat = String(it.category || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const escPath = String(it.menuPath || it.category || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const pathBadge = buildAuphanMenuPathBadgeHtml(it);
const thumbHtml = (typeof buildAuphanVisualThumbButtonHtml === 'function') ? buildAuphanVisualThumbButtonHtml(it, false) : '';
const otherHubOwner = findOtherHubItemLinkedToAuphan(it.product, it.sku, auphanLinkerPickingHubName);
const curLnkObj = findCurrentHubLinkObj(auphanLinkerPickingHubName);
const isAlreadyThisLink = Boolean(curLnkObj && ((it.sku && curLnkObj.auphanSku && String(it.sku).toLowerCase() === String(curLnkObj.auphanSku).toLowerCase()) || (it.product && curLnkObj.auphanProduct && String(it.product).toLowerCase() === String(curLnkObj.auphanProduct).toLowerCase())));
const ownerBadge = otherHubOwner
  ? `<span style="font-size:10px; font-weight:800; color:var(--amber-zone); background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.45); padding:1px 7px; border-radius:999px;">Linked to: ${escapeCashOutHtml(otherHubOwner)}</span>`
  : '';
const btnStyle = isAlreadyThisLink
  ? 'background:var(--green-zone); color:#0B1220; border:1.5px solid var(--green-zone); padding:7px 14px; border-radius:8px; font-size:12px; font-weight:900; cursor:pointer; white-space:nowrap;'
  : 'background:rgba(16,185,129,0.14); color:var(--green-zone); border:1.5px solid var(--green-zone); padding:7px 14px; border-radius:8px; font-size:12px; font-weight:800; cursor:pointer; white-space:nowrap;';
return `
<div style="display:flex; justify-content:space-between; align-items:center; gap:11px; padding:9px 14px; border-bottom:1px solid var(--separator-color); font-size:13px; ${isAlreadyThisLink ? 'background:rgba(16,185,129,0.06);' : ''}">
${thumbHtml}
<div style="min-width:0; flex:1;">
<div style="font-weight:700; color:var(--text-main); display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
<span>${escapeCashOutHtml(it.product)}</span>
${pathBadge}
${ownerBadge}
</div>
<div style="font-size:11px; color:var(--text-muted); margin-top:3px;">
${it.sku ? 'SKU: <strong style="color:var(--text-secondary);">' + escapeCashOutHtml(it.sku) + '</strong>' : 'No SKU'}${it.supplier ? ' · Supplier: ' + escapeCashOutHtml(it.supplier) : ''}
</div>
</div>
<button type="button" data-auphan-cand="${candKey}" onclick="confirmAuphanLinkByKey(this, this.getAttribute('data-auphan-cand'))" style="${btnStyle}">
${isAlreadyThisLink ? '✓ Linked' : 'Link'}
</button>
</div>
`;
}).join('');
}

function setAuphanPickerQuickFolder(folderVal) {
auphanCatalogSelectedCategory = folderVal;
const sel = document.getElementById('auphan-cat-filter-select');
if (sel) sel.value = folderVal;
document.querySelectorAll('.auphan-folder-pill').forEach(b => {
b.classList.toggle('active-chip', b.getAttribute('data-folder') === folderVal);
});
renderAuphanCatalogPickerResults();
}

function renderAuphanItemLinkerModalContent() {
const editorEl = document.getElementById('modal-editor-container');
if (!editorEl) return;
editorEl.style.display = 'flex';
editorEl.style.flexDirection = 'column';

if (auphanLinkerPickingHubName) {
const existingLnk = findCurrentHubLinkObj(auphanLinkerPickingHubName);
const hubUnit = getHubUnitForName(auphanLinkerPickingHubName);
const sug = getSuggestedAuphanConversion(auphanLinkerPickingHubName, hubUnit);
const curPerHub = existingLnk ? getLinkAuphanPerHub(existingLnk) : sug.auphanPerHub;
const curAUnit = (existingLnk && existingLnk.auphanUnit) ? existingLnk.auphanUnit : sug.auphanUnit;

const pool = buildAuphanMergedCatalogPool();
const internalCount = pool.filter(p => p.isInternalSupply).length;
const otherCatSet = new Set();
pool.forEach(p => { if (p.category && !p.isInternalSupply) otherCatSet.add(p.category); });
const sortedOtherCats = Array.from(otherCatSet).sort((a, b) => a.localeCompare(b));

const catOptionsHtml = `
<option value="__internal_all__" ${auphanCatalogSelectedCategory === '__internal_all__' ? 'selected' : ''}>📁 Internal Supplies — All 5 Folders (${internalCount})</option>
<optgroup label="Internal Supplies Subcategories">
${AUPHAN_INTERNAL_SUBCATS_UI.map(sub => {
const cnt = pool.filter(p => String(p.category || '').toLowerCase() === sub.toLowerCase()).length;
return `<option value="${escapeCashOutHtml(sub)}" ${auphanCatalogSelectedCategory === sub ? 'selected' : ''}>Internal Supplies ↳ ${escapeCashOutHtml(sub)} (${cnt})</option>`;
}).join('')}
</optgroup>
<option value="all" ${auphanCatalogSelectedCategory === 'all' ? 'selected' : ''}>All Auphan Store Categories (${pool.length})</option>
<optgroup label="Other Store Categories">
${sortedOtherCats.map(c => `<option value="${escapeCashOutHtml(c)}" ${auphanCatalogSelectedCategory === c ? 'selected' : ''}>${escapeCashOutHtml(c)}</option>`).join('')}
</optgroup>`;

const folderQuickPills = [
{ val: '__internal_all__', lbl: `Internal Supplies (${internalCount})` },
...AUPHAN_INTERNAL_SUBCATS_UI.map(sub => ({
val: sub,
lbl: sub.replace('Takeout Packaging & Containers', 'Takeout & Containers').replace('Cutlery, Straws & Napkins', 'Cutlery & Napkins')
})),
{ val: 'all', lbl: 'All Categories' }
].map(f => `<button type="button" class="co-subtle-toggle-btn auphan-folder-pill ${auphanCatalogSelectedCategory === f.val ? 'active-chip' : ''}" data-folder="${escapeCashOutHtml(f.val)}" onclick="setAuphanPickerQuickFolder('${escapeCashOutHtml(f.val).replace(/'/g, "\\'")}')">${escapeCashOutHtml(f.lbl)}</button>`).join('');

editorEl.innerHTML = `
${_lastAuphanLinkConfirmation ? `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 12px; margin-bottom:9px; background:rgba(16,185,129,0.16); border:1.5px solid var(--green-zone); border-radius:10px; font-size:12px; font-weight:800; color:var(--green-zone); flex-shrink:0;"><span>✓ Saved: ${escapeCashOutHtml(_lastAuphanLinkConfirmation)}</span><button type="button" onclick="_lastAuphanLinkConfirmation=''; renderAuphanItemLinkerModalContent();" style="background:none; border:none; color:var(--green-zone); font-weight:900; cursor:pointer;">✕</button></div>` : ''}
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; flex-shrink:0;">
<button type="button" onclick="cancelPickingAuphanMatch()" class="co-subtle-toggle-btn">← Back to Hub Items</button>
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
<span id="auphan-cat-loaded-pill" style="font-size:11px; color:var(--brand-teal); font-weight:700;">${auphanCatalogCache.length > 0 ? '✓ ' + auphanCatalogCache.length + ' Auphan items ready' : 'Loading Auphan catalog…'}</span>
<button type="button" onclick="refreshAuphanCatalogNow()" class="co-subtle-toggle-btn" title="Reload newly added products from Auphan POS">↻ Refresh</button>
<button type="button" onclick="const d=document.getElementById('auphan-opt-conv-drawer'); if(d) d.style.display=d.style.display==='none'?'block':'none';" class="co-subtle-toggle-btn" title="Optional unit conversion for produce/meats receiving">⚙ Unit Conversion</button>
</div>
</div>
<div style="background:var(--bg-dark); border:1px solid var(--brand-teal); border-radius:10px; padding:10px 14px; margin-bottom:9px; flex-shrink:0;">
<div style="font-size:10px; font-weight:800; color:var(--brand-teal); text-transform:uppercase;">Linking App Item</div>
<div style="font-size:15px; font-weight:800; color:var(--text-main);">${escapeCashOutHtml(tItem(auphanLinkerPickingHubName))}</div>
${existingLnk ? `<div style="font-size:11.5px; color:var(--green-zone); margin-top:4px; display:flex; align-items:center; flex-wrap:wrap; gap:6px;"><span>Currently linked: <strong>${escapeCashOutHtml(existingLnk.auphanProduct)}</strong></span>${buildAuphanMenuPathBadgeHtml(existingLnk)}</div>` : ''}
</div>
<div id="auphan-opt-conv-drawer" style="display:none; background:var(--bg-layer-2); border:1px solid var(--card-border); border-radius:10px; padding:9px 12px; margin-bottom:9px; flex-shrink:0;">
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:6px;">
<span style="font-size:11.5px; font-weight:800; color:var(--text-main);">1 ${escapeCashOutHtml(hubUnit)} in Hub =</span>
<input type="number" step="0.01" min="0.01" id="auphan-picker-perhub-input" class="notes-box" style="width:86px; min-height:32px; margin-bottom:0; padding:4px 8px; font-size:12.5px; font-weight:800; text-align:center;" value="${curPerHub}" oninput="updateAuphanPickerConversionPreview()">
<select id="auphan-picker-auphanunit-select" class="notes-box" style="width:auto; min-width:135px; min-height:32px; margin-bottom:0; padding:4px 8px; font-size:12px;" onchange="updateAuphanPickerConversionPreview()">
<option value="unit" ${curAUnit === 'unit' ? 'selected' : ''}>same unit (1:1)</option>
<option value="kg" ${curAUnit === 'kg' ? 'selected' : ''}>kg</option>
<option value="each" ${curAUnit === 'each' ? 'selected' : ''}>each</option>
<option value="bunch" ${curAUnit === 'bunch' ? 'selected' : ''}>bunch</option>
<option value="case" ${curAUnit === 'case' ? 'selected' : ''}>case / box</option>
<option value="pack" ${curAUnit === 'pack' ? 'selected' : ''}>pack / bag</option>
</select>
<button type="button" class="co-subtle-toggle-btn" onclick="applyAuphanConversionPreset(1, 'unit')">1:1</button>
<button type="button" class="co-subtle-toggle-btn" onclick="applyAuphanConversionPreset(22.68, 'kg')">50lb→kg</button>
<button type="button" class="co-subtle-toggle-btn" onclick="applyAuphanConversionPreset(15.88, 'kg')">35lb→kg</button>
<button type="button" class="co-subtle-toggle-btn" onclick="applyAuphanConversionPreset(11.34, 'kg')">25lb→kg</button>
<button type="button" class="co-subtle-toggle-btn" onclick="applyAuphanConversionPreset(20, 'each')">20/case</button>
</div>
<div id="auphan-picker-conv-preview" style="font-size:11px; color:var(--brand-teal);"></div>
</div>
<div style="display:flex; gap:5px; flex-wrap:wrap; margin-bottom:8px; flex-shrink:0;">
${folderQuickPills}
</div>
<div style="display:flex; gap:8px; margin-bottom:9px; align-items:center; flex-wrap:wrap; flex-shrink:0;">
<input type="text" id="auphan-cat-search-input" class="notes-box" style="flex:2; min-width:190px; min-height:36px; margin-bottom:0; padding:6px 12px; font-size:13px;" value="${escapeCashOutHtml(auphanCatalogSearchTerm)}" placeholder="Search Auphan product name or SKU…" oninput="auphanCatalogSearchTerm = this.value; renderAuphanCatalogPickerResults();">
<select id="auphan-cat-filter-select" class="notes-box" style="flex:1.2; min-width:195px; min-height:36px; margin-bottom:0; padding:6px 10px; font-size:12px;" onchange="setAuphanPickerQuickFolder(this.value)">
${catOptionsHtml}
</select>
</div>
<div id="auphan-cat-picker-results" style="flex:1; min-height:0; overflow-y:auto; -webkit-overflow-scrolling:touch; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;"></div>
`;
updateAuphanPickerConversionPreview();
renderAuphanCatalogPickerResults();
return;
}

const allHub = getAllLinkableHubItems();
const linkedTotal = allHub.filter(h => Boolean(auphanItemLinks[h.name])).length;
const q = String(auphanLinkerSearchTerm || '').trim().toLowerCase();
const filtered = allHub.filter(h => {
const isLinked = Boolean(auphanItemLinks[h.name]);
if (auphanLinkerFilterCat === 'linked' && !isLinked) return false;
if (auphanLinkerFilterCat === 'unlinked' && isLinked) return false;
if (['kitchen', 'foh', 'boh'].includes(auphanLinkerFilterCat) && h.category !== auphanLinkerFilterCat) return false;
if (q && !h.cleanName.toLowerCase().includes(q) && !h.name.toLowerCase().includes(q)) return false;
return true;
});

const pills = [
{ k: 'all', lbl: `All (${allHub.length})` },
{ k: 'boh', lbl: 'BOH Containers' },
{ k: 'foh', lbl: 'FOH Supplies' },
{ k: 'kitchen', lbl: 'Kitchen / Produce & Meats' },
{ k: 'linked', lbl: `Linked (${linkedTotal})` },
{ k: 'unlinked', lbl: `Unlinked (${allHub.length - linkedTotal})` }
].map(p => `<button type="button" class="co-subtle-toggle-btn ${auphanLinkerFilterCat === p.k ? 'active-chip' : ''}" onclick="setAuphanLinkerCat('${p.k}')">${p.lbl}</button>`).join('')
+ ' <button type="button" class="co-subtle-toggle-btn active-chip" onclick="scanAndAutoLinkEffySupplies()">↻ Auto-Match Internal Supplies (FE)</button>';

const rowsHtml = filtered.map(h => {
const lnk = auphanItemLinks[h.name];
const escHub = h.name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const pathBadge = lnk ? buildAuphanMenuPathBadgeHtml(lnk) : '';
const lnkThumbHtml = (lnk && typeof buildAuphanVisualThumbButtonHtml === 'function')
? buildAuphanVisualThumbButtonHtml({ product: lnk.auphanProduct, sku: lnk.auphanSku || '', category: lnk.category || '', menuPath: lnk.menuPath || '', isInternalSupply: lnk.isInternalSupply }, true)
: '';
return `
<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 14px; border-bottom:1px solid var(--separator-color); font-size:13px;">
${lnkThumbHtml}
<div style="min-width:0; flex:1;">
<div style="font-weight:700; color:var(--text-main); display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
<span>${escapeCashOutHtml(h.cleanName)}</span>
<span style="font-size:10px; font-weight:800; padding:1px 7px; border-radius:999px; background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-secondary);">${escapeCashOutHtml(h.areaLabel || 'Kitchen & Produce')}</span>
</div>
${lnk
? `<div style="font-size:11.5px; color:var(--green-zone); font-weight:700; margin-top:3px; display:flex; align-items:center; flex-wrap:wrap; gap:6px;"><span>↳ Auphan: <strong>${escapeCashOutHtml(lnk.auphanProduct)}</strong>${lnk.auphanSku ? ' <span style="color:var(--text-muted); font-weight:600;">(' + escapeCashOutHtml(lnk.auphanSku) + ')</span>' : ''}</span>${pathBadge}</div>`
: `<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">Not linked yet</div>`}
</div>
<div style="display:flex; gap:6px; flex-shrink:0;">
<button type="button" onclick="startPickingAuphanMatchForHub('${escHub}')" style="background:${lnk ? 'var(--bg-layer-2)' : 'rgba(56,189,248,0.14)'}; border:1px solid ${lnk ? 'var(--card-border)' : '#38BDF8'}; color:${lnk ? 'var(--text-secondary)' : '#38BDF8'}; padding:6px 12px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">
${lnk ? 'Change' : 'Link…'}
</button>
${lnk ? `<button type="button" onclick="removeAuphanItemLink('${escHub}')" style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.4); color:var(--red-zone); padding:6px 9px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;" title="Unlink">✕</button>` : ''}
</div>
</div>
`;
}).join('');

editorEl.innerHTML = `
${_lastAuphanLinkConfirmation ? `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 12px; margin-bottom:9px; background:rgba(16,185,129,0.15); border:1.5px solid var(--green-zone); border-radius:10px; font-size:12px; font-weight:800; color:var(--green-zone); flex-shrink:0;"><span>✓ Saved Link: ${escapeCashOutHtml(_lastAuphanLinkConfirmation)}</span><button type="button" onclick="_lastAuphanLinkConfirmation=''; renderAuphanItemLinkerModalContent();" style="background:none; border:none; color:var(--green-zone); font-weight:900; cursor:pointer;">✕</button></div>` : ''}
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; flex-shrink:0;">
<span style="font-size:12px; color:var(--text-muted);">Link each Hub item to its exact product in Auphan POS (FOH &amp; BOH supplies live under <strong>Internal Supplies</strong>).</span>
<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
<span id="auphan-cat-loaded-pill" style="font-size:11px; color:var(--brand-teal); font-weight:700;">${auphanCatalogCache.length > 0 ? '✓ ' + auphanCatalogCache.length + ' Auphan items ready' : 'Loading Auphan catalog…'}</span>
<button type="button" onclick="refreshAuphanCatalogNow()" class="co-subtle-toggle-btn" title="Reload newly added products from Auphan POS">↻ Refresh Catalog</button>
</div>
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px; flex-shrink:0;">${pills}</div>
<input type="text" id="auphan-linker-hub-search" class="notes-box" style="min-height:38px; margin-bottom:10px; padding:7px 12px; font-size:13px; flex-shrink:0;" value="${escapeCashOutHtml(auphanLinkerSearchTerm)}" placeholder="Filter hub items (e.g. Chicken, Tacos x3, Paper Bags, Salsa 1oz)…" oninput="setAuphanLinkerSearch(this.value)">
<div id="auphan-linker-hub-list" style="flex:1; min-height:0; overflow-y:auto; -webkit-overflow-scrolling:touch; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;">
${buildAuphanLinkerHubRowsHtml_()}
</div>
`;
}

let otherAuphanCatalogSearch = '';
let otherAuphanCatalogCat = 'all';

function renderOtherAuphanCatalogList() {
const listBox = document.getElementById('other-auphan-catalog-list');
if (!listBox) return;
const pool = buildAuphanMergedCatalogPool();
if (pool.length === 0) {
listBox.innerHTML = '<div style="padding:18px; font-size:13px; color:var(--text-muted); text-align:center;">Loading Auphan catalog…</div>';
return;
}
const q = String(otherAuphanCatalogSearch || '').trim().toLowerCase();
const terms = q.split(/\s+/).filter(Boolean);
const filtered = pool.filter(it => {
if (otherAuphanCatalogCat !== 'all' && String(it.category || '') !== otherAuphanCatalogCat) return false;
if (terms.length === 0) return true;
const hay = ((it.product || '') + ' ' + (it.sku || '') + ' ' + (it.supplier || '') + ' ' + (it.category || '')).toLowerCase();
return terms.every(t => hay.indexOf(t) !== -1);
}).slice(0, 120);

if (filtered.length === 0) {
listBox.innerHTML = '<div style="padding:18px; font-size:13px; color:var(--text-muted); text-align:center;">No Auphan store items matched that filter.</div>';
return;
}

listBox.innerHTML = filtered.map(it => {
const catBadge = it.category
? '<span style="display:inline-flex; align-items:center; background:rgba(56,189,248,0.14); border:1px solid rgba(56,189,248,0.45); color:#38BDF8; font-size:10px; font-weight:800; padding:1px 7px; border-radius:999px; margin-left:6px;">📁 ' + escapeCashOutHtml(it.category) + '</span>'
: '';
const metaLine = (it.supplier ? 'Supplier: ' + escapeCashOutHtml(it.supplier) + ' · ' : '')
+ (it.sku ? 'SKU: ' + escapeCashOutHtml(it.sku) : 'No SKU')
+ (it.stock !== undefined ? ' · Stock: ' + it.stock : '');
return '<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:9px 14px; border-bottom:1px solid var(--separator-color); font-size:12.5px;">'
+ '<div style="min-width:0; flex:1;">'
+ '<div style="font-weight:700; color:var(--text-main); display:flex; align-items:center; flex-wrap:wrap; gap:4px;"><span>' + escapeCashOutHtml(it.product || '') + '</span>' + catBadge + '</div>'
+ '<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">' + metaLine + '</div>'
+ '</div>'
+ '<span style="font-size:10.5px; font-weight:700; color:var(--text-muted); white-space:nowrap;">Store Catalog</span>'
+ '</div>';
}).join('');
}

function openOtherAuphanCatalogModal() {
const finishOpen = () => {
const editorEl = document.getElementById('modal-editor-container');
if (!editorEl) return;
editorEl.style.display = 'flex';
editorEl.style.flexDirection = 'column';
const pool = buildAuphanMergedCatalogPool();
const catSet = new Set();
pool.forEach(p => { if (p.category) catSet.add(p.category); });
const sortedCats = Array.from(catSet).sort((a, b) => a.localeCompare(b));
const catOpts = '<option value="all">All Store Categories (' + sortedCats.length + ')</option>' +
sortedCats.map(c => '<option value="' + escapeCashOutHtml(c) + '"' + (otherAuphanCatalogCat === c ? ' selected' : '') + '>' + escapeCashOutHtml(c) + '</option>').join('');

editorEl.innerHTML = '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; flex-shrink:0;">'
+ '<button type="button" id="other-auphan-back-btn" class="co-subtle-toggle-btn">← Back to FOH, BOH &amp; Kitchen Linker</button>'
+ '<span style="font-size:11.5px; color:var(--brand-teal); font-weight:700;">' + pool.length + ' total Auphan catalog &amp; receiving items</span>'
+ '</div>'
+ '<div style="display:flex; gap:8px; margin-bottom:10px; flex-wrap:wrap; flex-shrink:0;">'
+ '<input type="text" id="other-auphan-search-inp" class="notes-box" style="flex:2; min-width:200px; min-height:38px; margin-bottom:0; padding:7px 12px; font-size:13px;" placeholder="Search all other Auphan store/grocery products (e.g. Hominy, Salsa, Snacks)…">'
+ '<select id="other-auphan-cat-sel" class="notes-box" style="flex:1; min-width:180px; min-height:38px; margin-bottom:0; padding:7px 10px; font-size:12.5px;">' + catOpts + '</select>'
+ '</div>'
+ '<div id="other-auphan-catalog-list" style="flex:1; min-height:0; overflow-y:auto; -webkit-overflow-scrolling:touch; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;"></div>';

const backBtn = document.getElementById('other-auphan-back-btn');
if (backBtn) backBtn.onclick = () => openAuphanItemLinkerModal();
const sInp = document.getElementById('other-auphan-search-inp');
if (sInp) {
sInp.value = otherAuphanCatalogSearch || '';
sInp.oninput = function() { otherAuphanCatalogSearch = this.value; renderOtherAuphanCatalogList(); };
}
const cSel = document.getElementById('other-auphan-cat-sel');
if (cSel) {
cSel.onchange = function() { otherAuphanCatalogCat = this.value; renderOtherAuphanCatalogList(); };
}

showModal({
title: 'Other Auphan Store Products (Future Expansion)',
text: 'Full Auphan store product directory kept separate so FOH, BOH & Kitchen syncing stays focused and clutter-free.',
type: 'custom-editor',
wide: true,
fullscreen: true,
showCancel: false,
confirmLabel: 'Done / Close'
});
renderOtherAuphanCatalogList();
};

fetchAuphanCatalogIfNeeded(() => {
if (document.getElementById('other-auphan-catalog-list')) {
renderOtherAuphanCatalogList();
}
});
finishOpen();
}

function handleAuphanFileImport(event) {
const file = event.target.files && event.target.files[0];
if (!file) return;
const reader = new FileReader();
reader.onload = function(e) {
const raw = e.target.result || '';
let parsedItems = [];
try {
if (file.name.toLowerCase().endsWith('.json')) {
const j = JSON.parse(raw);
parsedItems = Array.isArray(j) ? j : (j.items || j.receiving || []);
} else {
const lines = raw.split(/\r?\n/).filter(l => l.trim() !== '');
if (lines.length > 1) {
const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
const nameIdx = headers.findIndex(h => h.includes('name') || h.includes('item') || h.includes('desc') || h.includes('product'));
const qtyIdx = headers.findIndex(h => h.includes('qty') || h.includes('quant') || h.includes('rec') || h.includes('count'));
const costIdx = headers.findIndex(h => h.includes('cost') || h.includes('price') || h.includes('rate'));
for (let i = 1; i < lines.length; i++) {
const cols = lines[i].split(',').map(c => c.trim().replace(/^"|"$/g, ''));
const itemName = cols[nameIdx !== -1 ? nameIdx : 0];
const itemQty = Number(cols[qtyIdx !== -1 ? qtyIdx : 1]) || 0;
const itemCost = costIdx !== -1 ? Number((cols[costIdx] || '').replace(/[^0-9.]/g, '')) : null;
if (itemName && itemQty > 0) {
parsedItems.push({ name: itemName, qty: itemQty, unitCost: itemCost });
}
}
}
}
applyAuphanReceivedItems(parsedItems, file.name);
} catch (parseErr) {
showInfo('Could not parse file. Ensure it is a valid CSV (Name, Qty, UnitCost) or JSON export from Auphan.');
}
event.target.value = '';
};
reader.readAsText(file);
}
function applyAuphanReceivedItems(itemsArray, sourceLabel) {
const normalized = (itemsArray || []).map((inc, idx) => ({
syncKey: inc.syncKey || (`file_${getLocalDateKey()}_${idx}_${String(inc.name || inc.item || inc.product || '').toLowerCase()}`),
product: inc.product || inc.name || inc.item || '',
productId: inc.productId || '',
sku: inc.sku || '',
supplier: inc.supplier || sourceLabel || 'CSV Import',
receiveDate: inc.receiveDate || getLocalDateKey(),
qty: Number(inc.qty || inc.receivedQty || inc.quantity || 0),
unitCost: inc.unitCost !== undefined && inc.unitCost !== null ? Number(inc.unitCost) : (inc.cost !== undefined ? Number(inc.cost) : 0)
}));
applyAuphanLiveReceivingEntries(normalized, sourceLabel || 'CSV Import', true);
}

function isRunningInsideGoogleAppsScript() {
return (typeof google !== 'undefined' && google.script && google.script.run);
}
function updateCloudSyncBadgeUI(statusText, stateType = 'ok') {
const hBtn = document.getElementById('header-cloud-btn');
const sBtn = document.getElementById('studio-cloud-btn');
const setBadge = document.getElementById('cloud-sync-settings-badge');
let col = 'var(--green-zone)';
let bg = 'rgba(16, 185, 129, 0.14)';
let shortLbl = '☁ Synced';
if (stateType === 'syncing') {
col = '#38BDF8';
bg = 'rgba(56, 189, 248, 0.14)';
shortLbl = '☁ Syncing…';
} else if (stateType === 'local') {
col = 'var(--amber-zone)';
bg = 'rgba(245, 158, 11, 0.14)';
shortLbl = '☁ Local';
}
const mSyncBtn = document.getElementById('menu-bottom-sync-btn');
const mSyncLbl = document.getElementById('menu-bottom-sync-label');
[hBtn, sBtn].forEach(btn => {
if (!btn) return;
btn.innerText = shortLbl;
btn.style.color = col;
btn.style.borderColor = col;
btn.style.background = bg;
});
if (mSyncBtn) {
mSyncBtn.style.color = col;
mSyncBtn.style.borderColor = col;
mSyncBtn.style.background = bg;
}
if (mSyncLbl) {
mSyncLbl.innerText = shortLbl;
}
if (setBadge) {
setBadge.innerText = statusText || shortLbl;
setBadge.style.color = col;
setBadge.style.borderColor = col;
setBadge.style.background = bg;
}
}
function setCloudWebAppUrl(urlVal) {
cloudWebAppUrl = (urlVal || '').trim();
safeStorageSet(SOMBREROS_CLOUD_URL_KEY, cloudWebAppUrl);
if (cloudWebAppUrl) {
pullSombrerosStateFromCloud(true);
}
}
let groceryRestockOrders = [];
let shiftTradeRequests = [];
let grocerySupplierOverrides = {};
let grocerySupplierEmails = {
'La Molienda': { email: 'tortillas@example.com', cc: '', rep: 'Sales Team', phone: '(604) 715-8658' },
'Horizonte': { email: 'drygoods@example.com', cc: '', rep: 'Denis / Mario', phone: '(604) 503-3311' },
'Trimpac': { email: 'meat-supplier@example.com', cc: '', rep: 'Lance Wagner', phone: '(604) 360-4348' },
'Don Chendo': { email: '', cc: '', rep: '', phone: '' },
'Mixteca': { email: '', cc: '', rep: '', phone: '' },
'GonzaLatin': { email: '', cc: '', rep: '', phone: '' },
'Santa Rosa': { email: '', cc: '', rep: '', phone: '' },
'Epsilon': { email: '', cc: '', rep: '', phone: '' },
'The Grand Mexican': { email: '', cc: '', rep: '', phone: '' },
'Sonora Querida': { email: '', cc: '', rep: '', phone: '' },
'Freshpoint': { email: '', cc: '', rep: '', phone: '' },
'Lion': { email: '', cc: '', rep: '', phone: '' }
};

let timesheetEntries = [];
let timesheetPayRuns = [];
let timesheetConfig = {
payCycle: 'biweekly',
anchorDate: '2026-11-30',
bcOvertimeEnabled: true,
dailyOtThreshold: 8,
dailyDoubleThreshold: 12,
weeklyOtThreshold: 40,
vacationPayPct: 4,
statHolidayMultiplier: 1.5,
roundingMinutes: 0,
defaultBreakMinutes: 0,
staffRates: {
'Oscar': 25
},
updatedAt: 0
};

function buildFullStatePayload() {
const singleUseStocks = { 'foh-single': {}, 'boh-single': {} };
const singleUseSnapshot = [];
['foh-single', 'boh-single'].forEach(dKey => {
(departmentCatalogs[dKey] || []).forEach(it => {
singleUseStocks[dKey][it.id] = { stock: it.stock, lastUnitCost: it.lastUnitCost || null };
singleUseSnapshot.push({
dept: dKey,
id: it.id,
name: it.name,
stock: it.stock,
unit: it.unit,
par: it.par
});
});
});
const proteinsMeta = proteins.map(p => ({
id: p.id,
group: p.group || 'protein',
name: p.name,
unit: p.unitLabel || 'L',
par: p.thresholdAmber,
red: p.thresholdRed
}));
return {
savedDate: new Date().toDateString(),
parSchemaVersion: CHEF_PAR_SCHEMA_VERSION,
lastUpdatedBy: currentLoggedInUser || 'Staff',
countStateUpdatedAt,
countUpdatedByRole,
rosterUpdatedAt,
scheduleUpdatedAt,
lastLevelTimestamp,
countState,
countItemUpdatedAt,
cookingInProgress,
proteinPrepMeta,
kitchenStockHistory,
adminNotificationFeed,
adminNotifyConfig,
proteinsMeta,
sessionHistory,
hasOrderedToday,
singleUseOrderedTracker,
singleUseAutoOrderToggles,
recentlyOrderedItems,
meatOrderedInSession,
singleUseStocks,
singleUseSnapshot,
singleUseShelfOrder: (typeof singleUseShelfOrder !== 'undefined' && singleUseShelfOrder) ? singleUseShelfOrder : { 'foh-single': [], 'boh-single': [] },
supplierPriceJumpAlerts: Array.isArray(window.supplierPriceJumpAlerts) ? window.supplierPriceJumpAlerts : [],
wasteLogEntries: Array.isArray(window.wasteLogEntries) ? window.wasteLogEntries : [],
singleUseBaselineResetV274: true,
userTipsEnabled,
auphanConfig,
auphanItemLinks,
auphanProcessedReceiveKeys,
productNameOverrides,
hiddenCatalogItems,
customCatalogItems,
useAuphanNamesForPackagingEmails,
useAuphanNamesUpdatedAt,
managerDailyRequests,
activeProcedureAlert,
cashOutEntries,
cashOutBankDeposits,
cashOutActiveChangeRequests,
cashOutChangeRequestHistory,
cashOutDismissedFloatLowFlags,
groceryRestockOrders,
grocerySupplierOverrides,
grocerySupplierEmails,
timesheetEntries,
timesheetPayRuns,
timesheetConfig,
cashOutReceiptsFolderUrl,
expirationItems,
expirationInspections,
expirationDiscountRules,
expirationDiscountProfiles,
checklistProgressState,
weeklyChecklistMeta,
weeklyChecklistWeekKey,
checklistStepAssignees,
customChecklistSteps,
customSopGuides: Array.isArray(window.customSopGuides) ? window.customSopGuides : [],
roscaPreOrders: Array.isArray(window.roscaPreOrders) ? window.roscaPreOrders : [],
checklistNotesState,
checklistSubmissionsLog,
checklistHistoryArchive,
completedChecklistsToday,
monthlyStockCountDay,
overdueAlertDays,
tourCompletedUsers,
tourPendingUsers,
houseRecipes,
teamFeedbackItems,
currentSchedule,
shiftTradeRequests,
employees,
employeeColors,
employeePins,
employeeRoles,
distributorConfig,
storeStockCountHistory: (typeof storeStockCountHistory !== 'undefined' && Array.isArray(storeStockCountHistory)) ? storeStockCountHistory : [],
storeStockCountZones: (typeof getStoreStockZonesList === 'function') ? getStoreStockZonesList() : [],
storeStockCountMapUrl: (typeof getStoreStockZoneMapUrl === 'function') ? getStoreStockZoneMapUrl() : '',
storeStockZoneStatuses: (typeof getStoreStockZoneStatusesMap === 'function') ? getStoreStockZoneStatusesMap() : {}
};
}
function applyStatePayloadToMemory(data) {
if (!data || typeof data !== 'object') return;
const todayDateStr = new Date().toDateString();
const isSameDay = !data.savedDate || data.savedDate === todayDateStr;
if (data.singleUseStocks) {
const _hasV274Reset = Boolean(data.singleUseBaselineResetV274);
['foh-single', 'boh-single'].forEach(dKey => {
const map = data.singleUseStocks[dKey] || {};
(departmentCatalogs[dKey] || []).forEach(it => {
if (map[it.id] !== undefined) {
it.stock = _hasV274Reset ? (map[it.id].stock !== undefined ? map[it.id].stock : null) : null;
if (map[it.id].lastUnitCost) it.lastUnitCost = map[it.id].lastUnitCost;
}
});
});
}
if (Number(data.parSchemaVersion || 0) >= CHEF_PAR_SCHEMA_VERSION && Array.isArray(data.proteinsMeta)) {
data.proteinsMeta.forEach(pm => {
const match = proteins.find(p => p.id === pm.id);
if (match) {
if (pm.par !== undefined) match.thresholdAmber = Number(pm.par) || match.thresholdAmber;
if (pm.red !== undefined) match.thresholdRed = Number(pm.red) || match.thresholdRed;
}
});
}
if (data.singleUseShelfOrder && typeof data.singleUseShelfOrder === 'object' && typeof singleUseShelfOrder !== 'undefined') {
if (Array.isArray(data.singleUseShelfOrder['foh-single'])) singleUseShelfOrder['foh-single'] = data.singleUseShelfOrder['foh-single'];
if (Array.isArray(data.singleUseShelfOrder['boh-single'])) singleUseShelfOrder['boh-single'] = data.singleUseShelfOrder['boh-single'];
}
if (Array.isArray(data.supplierPriceJumpAlerts)) {
window.supplierPriceJumpAlerts = data.supplierPriceJumpAlerts;
}
if (Array.isArray(data.wasteLogEntries)) {
window.wasteLogEntries = data.wasteLogEntries;
}
applyUserTipsUI_(safeStorageGet(SOMBREROS_LOCAL_TIPS_KEY, '0') === '1');
if (data.monthlyStockCountDay) {
monthlyStockCountDay = Number(data.monthlyStockCountDay) || 1;
const mInp = document.getElementById('settings-monthly-count-day');
if (mInp) mInp.value = monthlyStockCountDay;
}
if (data.overdueAlertDays) {
overdueAlertDays = Number(data.overdueAlertDays) || 2;
const ovInp = document.getElementById('settings-overdue-days');
if (ovInp) ovInp.value = overdueAlertDays;
const setTipsChk2 = document.getElementById('settings-user-tips-toggle');
if (setTipsChk2) setTipsChk2.checked = Boolean(userTipsEnabled);
if (typeof refreshSettingsProductManagerSummary === 'function') refreshSettingsProductManagerSummary();
}
if (data.tourCompletedUsers && typeof data.tourCompletedUsers === 'object') {
tourCompletedUsers = Object.assign({}, tourCompletedUsers, data.tourCompletedUsers);
}
if (data.tourPendingUsers && typeof data.tourPendingUsers === 'object') {
tourPendingUsers = Object.assign({}, data.tourPendingUsers);
}
if (Array.isArray(data.cashOutEntries) && data.cashOutEntries.length > 0) {
if (typeof mergeCashOutRecordsSafely === 'function') {
cashOutEntries = mergeCashOutRecordsSafely(cashOutEntries, data.cashOutEntries, 'dateKey');
} else {
cashOutEntries = data.cashOutEntries;
}
if (typeof saveCashOutProtectedVault === 'function') {
saveCashOutProtectedVault(false);
}
}
if (Array.isArray(data.cashOutBankDeposits) && data.cashOutBankDeposits.length > 0) {
if (typeof mergeCashOutRecordsSafely === 'function') {
cashOutBankDeposits = mergeCashOutRecordsSafely(cashOutBankDeposits, data.cashOutBankDeposits, 'depositDate');
} else {
cashOutBankDeposits = data.cashOutBankDeposits;
}
}
if (data.cashOutActiveChangeRequests && typeof data.cashOutActiveChangeRequests === 'object') {
Object.keys(data.cashOutActiveChangeRequests).forEach(k => {
const inc = data.cashOutActiveChangeRequests[k];
const ex = cashOutActiveChangeRequests[k];
if (!inc || typeof inc !== 'object') return;
if (!ex || Number(inc.updatedAt || inc.requestedAt || 0) >= Number(ex.updatedAt || ex.requestedAt || 0)) {
cashOutActiveChangeRequests[k] = inc;
}
});
}
if (Array.isArray(data.cashOutChangeRequestHistory) && data.cashOutChangeRequestHistory.length > 0) {
if (typeof mergeChangeRequestHistorySafely === 'function') {
cashOutChangeRequestHistory = mergeChangeRequestHistorySafely(cashOutChangeRequestHistory, data.cashOutChangeRequestHistory);
} else {
cashOutChangeRequestHistory = data.cashOutChangeRequestHistory.slice(0, 120);
}
}
if (data.cashOutDismissedFloatLowFlags && typeof data.cashOutDismissedFloatLowFlags === 'object') {
cashOutDismissedFloatLowFlags = Object.assign({}, cashOutDismissedFloatLowFlags || {}, data.cashOutDismissedFloatLowFlags);
}
if (Array.isArray(data.groceryRestockOrders)) {
const _gmMap = {};
(groceryRestockOrders || []).forEach(g => { if (g && g.id) _gmMap[g.id] = g; });
data.groceryRestockOrders.forEach(inc => {
if (!inc || !inc.id) return;
const ex = _gmMap[inc.id];
if (!ex || Number(inc.updatedAt || inc.createdAt || 0) >= Number(ex.updatedAt || ex.createdAt || 0)) {
_gmMap[inc.id] = inc;
}
});
groceryRestockOrders = Object.values(_gmMap).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)).slice(0, 400);
}
if (data.grocerySupplierOverrides && typeof data.grocerySupplierOverrides === 'object') {
grocerySupplierOverrides = Object.assign({}, grocerySupplierOverrides, data.grocerySupplierOverrides);
}
if (data.grocerySupplierEmails && typeof data.grocerySupplierEmails === 'object') {
Object.keys(data.grocerySupplierEmails).forEach(sk => {
const incE = data.grocerySupplierEmails[sk];
if (!incE || typeof incE !== 'object') return;
const exE = grocerySupplierEmails[sk] || {};
grocerySupplierEmails[sk] = Object.assign({}, exE, incE);
});
}
if (Array.isArray(data.timesheetEntries)) {
const _tsMap = {};
(timesheetEntries || []).forEach(t => { if (t && t.id) _tsMap[t.id] = t; });
data.timesheetEntries.forEach(inc => {
if (!inc || !inc.id) return;
const ex = _tsMap[inc.id];
if (!ex || Number(inc.updatedAt || inc.createdAt || 0) >= Number(ex.updatedAt || ex.createdAt || 0)) {
_tsMap[inc.id] = inc;
}
});
timesheetEntries = Object.values(_tsMap).sort((a, b) => String(b.dateKey || '').localeCompare(String(a.dateKey || '')) || (Number(b.createdAt || 0) - Number(a.createdAt || 0))).slice(0, 800);
}
if (Array.isArray(data.timesheetPayRuns)) {
const _prMap = {};
(timesheetPayRuns || []).forEach(p => { if (p && p.id) _prMap[p.id] = p; });
data.timesheetPayRuns.forEach(inc => {
if (!inc || !inc.id) return;
const ex = _prMap[inc.id];
if (!ex || Number(inc.updatedAt || inc.createdAt || 0) >= Number(ex.updatedAt || ex.createdAt || 0)) {
_prMap[inc.id] = inc;
}
});
timesheetPayRuns = Object.values(_prMap).sort((a, b) => Number(b.paidAt || b.createdAt || 0) - Number(a.paidAt || a.createdAt || 0)).slice(0, 150);
}
if (data.timesheetConfig && typeof data.timesheetConfig === 'object') {
const incTsCfgAt = Number(data.timesheetConfig.updatedAt || 0);
const curTsCfgAt = Number((timesheetConfig && timesheetConfig.updatedAt) || 0);
if (incTsCfgAt >= curTsCfgAt || curTsCfgAt === 0) {
const mergedRates = Object.assign({}, (timesheetConfig && timesheetConfig.staffRates) || {}, data.timesheetConfig.staffRates || {});
timesheetConfig = Object.assign({}, timesheetConfig, data.timesheetConfig, { staffRates: mergedRates });
}
}
if (Array.isArray(data.expirationItems) && data.expirationItems.length > 0) {
if (typeof mergeExpirationRecordsSafely === 'function') {
expirationItems = mergeExpirationRecordsSafely(expirationItems, data.expirationItems);
} else {
expirationItems = data.expirationItems;
}
}
if (Array.isArray(data.expirationInspections) && data.expirationInspections.length > 0) {
expirationInspections = data.expirationInspections;
}
if (data.expirationDiscountProfiles && typeof data.expirationDiscountProfiles === 'object') {
expirationDiscountProfiles = normalizeExpirationProfiles(data.expirationDiscountProfiles);
} else if (Array.isArray(data.expirationDiscountRules) && data.expirationDiscountRules.length > 0) {
expirationDiscountProfiles.standard = normalizeExpirationDiscountRules(data.expirationDiscountRules);
}
if (data.cashOutReceiptsFolderUrl) {
cashOutReceiptsFolderUrl = data.cashOutReceiptsFolderUrl;
}
if (Array.isArray(data.houseRecipes) && data.houseRecipes.length > 0) {
houseRecipes = data.houseRecipes;
}
if (Array.isArray(data.teamFeedbackItems)) teamFeedbackItems = data.teamFeedbackItems;
const incSchedTs = Number(data.scheduleUpdatedAt || 0);
if (Array.isArray(data.currentSchedule) && (incSchedTs >= scheduleUpdatedAt || scheduleUpdatedAt === 0)) {
  currentSchedule = data.currentSchedule;
  if (incSchedTs > 0) scheduleUpdatedAt = incSchedTs;
}
if (Array.isArray(data.shiftTradeRequests)) {
  const _trMap = {};
  (shiftTradeRequests || []).forEach(tr => { if (tr && tr.id) _trMap[tr.id] = tr; });
  data.shiftTradeRequests.forEach(inc => {
    if (!inc || !inc.id) return;
    const ex = _trMap[inc.id];
    if (!ex || Number(inc.updatedAt || inc.createdAt || 0) >= Number(ex.updatedAt || ex.createdAt || 0)) {
      _trMap[inc.id] = inc;
    }
  });
  shiftTradeRequests = Object.values(_trMap)
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    .slice(0, 150);
}
const incRosterTs = Number(data.rosterUpdatedAt || 0);
if (incRosterTs >= rosterUpdatedAt || rosterUpdatedAt === 0) {
if (incRosterTs > 0) rosterUpdatedAt = incRosterTs;
if (Array.isArray(data.employees) && data.employees.length > 0) {
employees = [...data.employees];
}
if (data.employeeColors && typeof data.employeeColors === 'object') {
employeeColors = Object.assign({}, data.employeeColors);
}
if (data.employeePins && typeof data.employeePins === 'object' && Object.keys(data.employeePins).length > 0) {
const cleanedPins = {};
Object.keys(data.employeePins).forEach(k => {
const v = String(data.employeePins[k] || '').trim();
if (v) cleanedPins[k] = v;
});
employeePins = cleanedPins;
}
if (data.employeeRoles && typeof data.employeeRoles === 'object' && Object.keys(data.employeeRoles).length > 0) {
employeeRoles = Object.assign({}, data.employeeRoles);
}
}
['Benedict', 'Patricia'].forEach(adm => {
if (!employees.includes(adm)) employees.unshift(adm);
});
employeeRoles['Patricia'] = 'admin';
employeeRoles['Benedict'] = 'admin';
if (!employeeColors['Patricia']) employeeColors['Patricia'] = '#EF4444';
if (!employeeColors['Benedict']) employeeColors['Benedict'] = '#6366F1';
if (Array.isArray(data.checklistHistoryArchive) && data.checklistHistoryArchive.length > 0) {
mergeChecklistHistoryRecords(data.checklistHistoryArchive);
}
if (data.checklistStepAssignees && typeof data.checklistStepAssignees === 'object') {
checklistStepAssignees = data.checklistStepAssignees;
}
if (data.customChecklistSteps && typeof data.customChecklistSteps === 'object') {
customChecklistSteps = data.customChecklistSteps;
if (typeof applyCustomChecklistStepsToModules_ === 'function') applyCustomChecklistStepsToModules_();
}
if (Array.isArray(data.customSopGuides)) {
window.customSopGuides = data.customSopGuides;
}
if (Array.isArray(data.roscaPreOrders)) {
window.roscaPreOrders = data.roscaPreOrders;
}
const curWeekKeyRestore = getCurrentWeekMondayKey();
if (data.weeklyChecklistWeekKey === curWeekKeyRestore) {
weeklyChecklistWeekKey = data.weeklyChecklistWeekKey;
if (data.weeklyChecklistMeta && typeof data.weeklyChecklistMeta === 'object') {
weeklyChecklistMeta = data.weeklyChecklistMeta;
}
if (data.checklistProgressState) {
['caja-weekly-cleaning', 'kitchen-weekly-coc'].forEach(wId => {
if (data.checklistProgressState[wId]) {
checklistProgressState[wId] = data.checklistProgressState[wId];
}
});
}
}
if (data.adminNotifyConfig && typeof data.adminNotifyConfig === 'object') {
adminNotifyConfig = Object.assign({}, adminNotifyConfig, data.adminNotifyConfig);
if (!adminNotifyConfig.pushWebhookUrl) adminNotifyConfig.pushWebhookUrl = '';
const whInp = document.getElementById('settings-notify-webhook');
const emInp = document.getElementById('settings-notify-emails');
if (whInp && adminNotifyConfig.pushWebhookUrl) whInp.value = adminNotifyConfig.pushWebhookUrl;
if (emInp && adminNotifyConfig.alertEmails !== undefined) emInp.value = adminNotifyConfig.alertEmails;
}
if (data.distributorConfig) {
Object.keys(data.distributorConfig).forEach(k => {
if (!distributorConfig[k]) distributorConfig[k] = {};
Object.assign(distributorConfig[k], data.distributorConfig[k]);
if (distributorConfig[k].cc === undefined) distributorConfig[k].cc = '';
});
}
if (data.activeProcedureAlert !== undefined) activeProcedureAlert = data.activeProcedureAlert;
if (data.auphanItemLinks && typeof data.auphanItemLinks === 'object') {
Object.keys(data.auphanItemLinks).forEach(k => {
const inc = data.auphanItemLinks[k];
const ex = auphanItemLinks[k];
if (!inc || typeof inc !== 'object') return;
if (!ex || Number(inc.updatedAt || 0) >= Number(ex.updatedAt || 0)) {
auphanItemLinks[k] = inc;
}
});
}
if (data.auphanProductPhotoIndex && typeof data.auphanProductPhotoIndex === 'object') {
auphanProductPhotoIndex = Object.assign({}, auphanProductPhotoIndex, data.auphanProductPhotoIndex);
}
if (data.productNameOverrides && typeof data.productNameOverrides === 'object') {
Object.keys(data.productNameOverrides).forEach(k => {
const inc = data.productNameOverrides[k];
const ex = productNameOverrides[k];
if (!inc || typeof inc !== 'object') return;
if (!ex || Number(inc.updatedAt || 0) >= Number(ex.updatedAt || 0)) {
productNameOverrides[k] = inc;
}
});
}
if (data.hiddenCatalogItems && typeof data.hiddenCatalogItems === 'object') {
Object.keys(data.hiddenCatalogItems).forEach(k => {
const inc = data.hiddenCatalogItems[k];
const ex = hiddenCatalogItems[k];
if (!inc || typeof inc !== 'object') return;
if (!ex || Number(inc.updatedAt || 0) >= Number(ex.updatedAt || 0)) {
hiddenCatalogItems[k] = inc;
}
});
}
if (Array.isArray(data.customCatalogItems)) {
const _ccMap = {};
const _addCc = (rec) => {
if (!rec || !rec.id) return;
const prev = _ccMap[rec.id];
if (!prev || Number(rec.updatedAt || 0) >= Number(prev.updatedAt || 0)) {
_ccMap[rec.id] = rec;
}
};
(customCatalogItems || []).forEach(_addCc);
data.customCatalogItems.forEach(_addCc);
customCatalogItems = Object.values(_ccMap);
}
if (typeof data.useAuphanNamesForPackagingEmails === 'boolean') {
const incU = Number(data.useAuphanNamesUpdatedAt || 0);
if (incU >= Number(useAuphanNamesUpdatedAt || 0)) {
useAuphanNamesForPackagingEmails = data.useAuphanNamesForPackagingEmails;
useAuphanNamesUpdatedAt = incU;
}
}
if (typeof syncDepartmentCatalogsWithUserCustomization === 'function') {
syncDepartmentCatalogsWithUserCustomization();
if (data.singleUseStocks) {
const _hasV274Reset = Boolean(data.singleUseBaselineResetV274);
['foh-single', 'boh-single'].forEach(dKey => {
const map = data.singleUseStocks[dKey] || {};
(departmentCatalogs[dKey] || []).forEach(it => {
if (map[it.id] !== undefined) {
it.stock = _hasV274Reset ? (map[it.id].stock !== undefined ? map[it.id].stock : null) : null;
if (map[it.id].lastUnitCost) it.lastUnitCost = map[it.id].lastUnitCost;
}
});
});
}
}
if (typeof applyKitchenOrderButtonsCustomization === 'function') {
applyKitchenOrderButtonsCustomization();
}
if (Array.isArray(data.cateringEvents) && data.cateringEvents.length > 0) {
if (typeof mergeCashOutRecordsSafely === 'function') {
cateringEvents = mergeCashOutRecordsSafely(cateringEvents, data.cateringEvents, 'eventDate');
} else {
cateringEvents = data.cateringEvents;
}
}
if (data.cateringPricingConfig && typeof data.cateringPricingConfig === 'object') {
cateringPricingConfig = Object.assign({}, cateringPricingConfig, data.cateringPricingConfig);
}
if (data.cateringMatrix && typeof data.cateringMatrix === 'object' && typeof normalizeCateringMatrixLocal_ === 'function') {
cateringMatrixData = normalizeCateringMatrixLocal_(data.cateringMatrix);
}
if (data.businessBaseline && typeof data.businessBaseline === 'object') {
businessBaseline = Object.assign({}, businessBaseline, data.businessBaseline);
}
if (data.auphanProcessedReceiveKeys && typeof data.auphanProcessedReceiveKeys === 'object') {
auphanProcessedReceiveKeys = Object.assign({}, auphanProcessedReceiveKeys, data.auphanProcessedReceiveKeys);
}
if (data.auphanConfig) {
Object.assign(auphanConfig, data.auphanConfig);
const urlInput = document.getElementById('auphan-api-url');
const keyInput = document.getElementById('auphan-api-key');
const badge = document.getElementById('auphan-sync-status-badge');
if (urlInput && auphanConfig.endpointUrl) urlInput.value = auphanConfig.endpointUrl;
if (keyInput && auphanConfig.apiKey) keyInput.value = auphanConfig.apiKey;
if (badge && auphanConfig.lastSync) badge.innerText = auphanConfig.lastSync;
if (typeof updateAuphanLinkerCountBadge === 'function') updateAuphanLinkerCountBadge();
}
const incCountTs = Number(data.countStateUpdatedAt || 0);
const incRole = String(data.countUpdatedByRole || '').toLowerCase();
const curRole = String(countUpdatedByRole || '').toLowerCase();
const chefShouldWin = (incRole === 'kitchen' && curRole === 'admin');
const adminBlockedByChef = (curRole === 'kitchen' && incRole === 'admin' && !data.forceCountOverwrite);
if (data.proteinPrepMeta && typeof data.proteinPrepMeta === 'object') {
Object.keys(data.proteinPrepMeta).forEach(pid => {
const incP = data.proteinPrepMeta[pid];
const curP = proteinPrepMeta[pid];
if (incP && (!curP || Number(incP.ts || 0) >= Number(curP.ts || 0))) {
proteinPrepMeta[pid] = incP;
}
});
}
if (Array.isArray(data.kitchenStockHistory) && data.kitchenStockHistory.length > 0) {
const _kshMap = {};
const _addKsh = (snap) => {
if (!snap || typeof snap !== 'object' || !snap.levels) return;
const k = snap.id ? String(snap.id) : (String(snap.dateKey || '') + '|' + String(snap.ts || snap.time || ''));
const prev = _kshMap[k];
if (!prev || Number(snap.ts || 0) >= Number(prev.ts || 0)) {
_kshMap[k] = snap;
}
};
(kitchenStockHistory || []).forEach(_addKsh);
data.kitchenStockHistory.forEach(_addKsh);
kitchenStockHistory = Object.values(_kshMap).sort((a, b) => Number(a.ts || 0) - Number(b.ts || 0)).slice(-250);
}
if (Array.isArray(data.adminNotificationFeed) && data.adminNotificationFeed.length > 0) {
const _nfMap = {};
const _addNf = (item) => {
if (!item || typeof item !== 'object' || !item.id) return;
const prev = _nfMap[item.id];
const pTs = prev ? Number(prev.updatedAt || prev.ts || 0) : -1;
const cTs = Number(item.updatedAt || item.ts || 0);
if (!prev || cTs >= pTs) {
_nfMap[item.id] = item;
}
};
(adminNotificationFeed || []).forEach(_addNf);
data.adminNotificationFeed.forEach(_addNf);
adminNotificationFeed = Object.values(_nfMap).sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0)).slice(0, 80);
if (typeof updateNotificationBellBadges === 'function') updateNotificationBellBadges();
}
if (data.countState && !adminBlockedByChef) {
const _prevLocalCounts = Object.assign({}, countState);
const _incItemTs = (data.countItemUpdatedAt && typeof data.countItemUpdatedAt === 'object') ? data.countItemUpdatedAt : {};
let _anyCountUpdated = false;
Object.keys(data.countState).forEach(pid => {
const iTs = Number(_incItemTs[pid] || incCountTs || 0);
const lTs = Number((countItemUpdatedAt && countItemUpdatedAt[pid]) || countStateUpdatedAt || 0);
if (chefShouldWin || countStateUpdatedAt === 0 || iTs >= lTs) {
const ov = _prevLocalCounts[pid];
const nv = data.countState[pid];
countState[pid] = nv;
if (iTs > 0) countItemUpdatedAt[pid] = iTs;
_anyCountUpdated = true;
if (ov !== null && ov !== undefined && nv !== null && nv !== undefined) {
if (Number(nv) > Number(ov) && !proteinPrepMeta[pid]) {
proteinPrepMeta[pid] = {
dateKey: getLocalDateKey(),
dateLabel: new Date().toLocaleDateString([], { month: 'short', day: 'numeric' }),
fromVal: Number(ov),
toVal: Number(nv),
staff: data.lastUpdatedBy || 'Kitchen',
ts: iTs || Date.now()
};
} else if (Number(nv) < Number(ov) && proteinPrepMeta[pid] && Number(nv) < Number(proteinPrepMeta[pid].toVal || 0)) {
delete proteinPrepMeta[pid];
}
}
}
});
if (_anyCountUpdated || chefShouldWin || incCountTs >= countStateUpdatedAt || countStateUpdatedAt === 0) {
if (data.lastLevelTimestamp) lastLevelTimestamp = data.lastLevelTimestamp;
if (incCountTs > countStateUpdatedAt) countStateUpdatedAt = incCountTs;
if (data.countUpdatedByRole) countUpdatedByRole = data.countUpdatedByRole;
}
}
if (data.singleUseOrderedTracker) singleUseOrderedTracker = data.singleUseOrderedTracker;
if (data.singleUseAutoOrderToggles) singleUseAutoOrderToggles = data.singleUseAutoOrderToggles;
if (Array.isArray(data.managerDailyRequests)) {
managerDailyRequests = data.managerDailyRequests;
}
purgeCompletedAdminRequestsPastMidnight();
// Always merge sessionHistory (orders & counts) across days so open/recent chef orders NEVER disappear!
if (Array.isArray(data.sessionHistory)) {
const _rank = (s) => {
if (!s) return 0;
const base = ({ synced: 1, requested: 2, ordered: 3, partial_ordered: 4, partial: 5, auphan_received: 5.5, received: 6, cancelled: 7 }[String(s.orderStatus || 'requested')] || 2);
return (base < 5.5 && s.auphanAwaitingConfirm) ? 5.5 : base;
};
const _pickBetter = (a, b) => {
if (!a) return b;
if (!b) return a;
const aRank = _rank(a), bRank = _rank(b);
const aUp = Number(a.updatedAt || a.createdAt || 0), bUp = Number(b.updatedAt || b.createdAt || 0);
const aMeta = Boolean(a.createdAt || (a.id && String(a.id).indexOf('_', 4) !== -1));
const bMeta = Boolean(b.createdAt || (b.id && String(b.id).indexOf('_', 4) !== -1));
if (bUp > aUp && bRank >= aRank) return b;
if (aUp > bUp && aRank >= bRank) return a;
if (bUp > aUp && (bUp - aUp) >= 1000) return b;
if (aUp > bUp && (aUp - bUp) >= 1000) return a;
if (bRank > aRank) return b;
if (aRank > bRank) return a;
if (bUp !== aUp) return bUp > aUp ? b : a;
if (aMeta !== bMeta) return bMeta ? b : a;
return b;
};
const _shById = {};
const _addSh = (s) => {
if (!s || typeof s !== 'object') return;
const k = s.id ? String(s.id) : [s.dateKey || '', s.type || '', s.staff || '', s.time || '', s.createdAt || ''].join('|');
_shById[k] = _pickBetter(_shById[k], s);
};
(sessionHistory || []).forEach(_addSh);
data.sessionHistory.forEach(_addSh);
const _byFp = {};
const _noFp = [];
Object.values(_shById).forEach(s => {
const items = (s.items && typeof s.items === 'object') ? s.items : {};
const iKeys = Object.keys(items).sort();
const dK = String(s.dateKey || '').trim();
const tK = String(s.time || '').trim().toLowerCase().replace(/\s+/g, ' ');
const stf = String(s.staff || '').trim().toLowerCase();
if (!iKeys.length || !dK || !tK || !stf) {
_noFp.push(s);
} else {
const fp = [dK, tK, stf, iKeys.map(x => String(x || '').toLowerCase().trim()).join('|')].join('::');
_byFp[fp] = _pickBetter(_byFp[fp], s);
}
});
sessionHistory = Object.values(_byFp).concat(_noFp).sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0)).slice(-100);
}
if (data.cookingInProgress && typeof data.cookingInProgress === 'object') {
Object.keys(data.cookingInProgress).forEach(pid => {
const incCk = data.cookingInProgress[pid];
if (!incCk || typeof incCk !== 'object') return;
const curCk = cookingInProgress[pid];
if (!curCk || Number(incCk.updatedAt || incCk.startedAt || 0) >= Number(curCk.updatedAt || curCk.startedAt || 0)) {
cookingInProgress[pid] = incCk;
}
});
if (typeof pruneExpiredCookingInProgress === 'function') pruneExpiredCookingInProgress();
}
if (Array.isArray(data.storeStockCountZones) && data.storeStockCountZones.length > 0 && typeof saveStoreStockZonesList === 'function') {
saveStoreStockZonesList(data.storeStockCountZones, true);
}
if (typeof data.storeStockCountMapUrl === 'string' && typeof saveStoreStockZoneMapUrl === 'function') {
saveStoreStockZoneMapUrl(data.storeStockCountMapUrl, true);
}
if (data.storeStockZoneStatuses && typeof data.storeStockZoneStatuses === 'object' && typeof mergeStoreStockZoneStatusesFromCloud === 'function') {
mergeStoreStockZoneStatusesFromCloud(data.storeStockZoneStatuses);
}
if (Array.isArray(data.storeStockCountHistory)) {
window.storeStockCountHistory = data.storeStockCountHistory;
if (typeof renderStoreStockCountHistory === 'function') renderStoreStockCountHistory();
}
if (data.auphanEmployeeSyncMeta && typeof data.auphanEmployeeSyncMeta === 'object') {
window.auphanEmployeeSyncMeta = data.auphanEmployeeSyncMeta;
if (typeof renderAuphanStaffSyncStatusStrip === 'function') renderAuphanStaffSyncStatusStrip();
}
if (typeof reconcileActiveOrderTrackersFromSessions === 'function') {
reconcileActiveOrderTrackersFromSessions();
}
if (isSameDay) {
if (typeof data.hasOrderedToday === 'boolean') hasOrderedToday = data.hasOrderedToday;
if (data.checklistProgressState) checklistProgressState = data.checklistProgressState;
if (data.checklistNotesState) checklistNotesState = data.checklistNotesState;
if (Array.isArray(data.checklistSubmissionsLog)) checklistSubmissionsLog = data.checklistSubmissionsLog;
if (data.completedChecklistsToday) completedChecklistsToday = data.completedChecklistsToday;
}
}
var _lastSyncedCloudFingerprint = '';
var _pendingDeferredCloudRefresh = false;

function isUserActivelyEditingInputOrModal() {
try {
const ae = document.activeElement;
if (ae) {
const tag = String(ae.tagName || '').toUpperCase();
if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ae.isContentEditable) {
return true;
}
}
const modal = document.getElementById('custom-modal');
if (modal && modal.style.display === 'flex') return true;
if ((typeof _inlineCamStream !== 'undefined' && _inlineCamStream) ||
    (typeof _inlineCamHtml5 !== 'undefined' && _inlineCamHtml5) ||
    (typeof _sscCamActive !== 'undefined' && _sscCamActive) ||
    (typeof _pphCamActive !== 'undefined' && _pphCamActive)) {
  return true;
}
const cashView = document.getElementById('view-cashout');
if (cashView && cashView.classList.contains('active')) {
if (typeof cashOutAdminSubTab !== 'undefined' && (cashOutAdminSubTab === 'batch' || cashOutAdminSubTab === 'deposit')) {
return true;
}
}
} catch (e) {}
return false;
}

function computeCloudStateFingerprint(stObj) {
try {
if (!stObj || typeof stObj !== 'object') return '';
const compact = {
cTs: stObj.countStateUpdatedAt || 0,
rTs: stObj.rosterUpdatedAt || 0,
sTs: stObj.scheduleUpdatedAt || 0,
str: (stObj.shiftTradeRequests || []).map(x => (x && x.id) + ':' + (x && x.status || '') + ':' + (x && x.updatedAt || 0)).join('|'),
sh: (stObj.sessionHistory || []).map(s => [
s && s.id || '',
s && s.orderStatus || '',
s && s.updatedAt || 0,
s && s.items ? Object.keys(s.items).map(k => {
const it = s.items[k] || {};
return k + ':' + (it.qty || 0) + ':' + (it.receivedQty || 0) + ':' + (it.itemStatus || '') + ':' + (it.auphanPendingReview ? 1 : 0);
}).join(',') : ''
]),
co: (stObj.cashOutEntries || []).length + ':' + ((stObj.cashOutEntries || [])[0] && (stObj.cashOutEntries || [])[0].updatedAt || 0),
chgH: (stObj.cashOutChangeRequestHistory || []).length + ':' + ((stObj.cashOutChangeRequestHistory || [])[0] && (stObj.cashOutChangeRequestHistory || [])[0].ts || 0),
chg: Object.keys(stObj.cashOutActiveChangeRequests || {}).map(k => {
const r = (stObj.cashOutActiveChangeRequests || {})[k] || {};
return k + ':' + (r.status || '') + ':' + (r.requestQty || 1) + ':' + (r.updatedAt || 0);
}).join('|'),
chk: Object.keys(stObj.completedChecklistsToday || {}).length,
req: (stObj.managerDailyRequests || []).length,
proc: stObj.activeProcedureAlert ? String(stObj.activeProcedureAlert.id || stObj.activeProcedureAlert.title || '') : '',
nf: (stObj.adminNotificationFeed || []).length,
al: Object.keys(stObj.auphanItemLinks || {}).length,
pn: Object.keys(stObj.productNameOverrides || {}).map(k => k + ':' + ((stObj.productNameOverrides[k] && stObj.productNameOverrides[k].updatedAt) || 0)).join(','),
hi: Object.keys(stObj.hiddenCatalogItems || {}).map(k => k + ':' + ((stObj.hiddenCatalogItems[k] && stObj.hiddenCatalogItems[k].hidden) ? 1 : 0) + ':' + ((stObj.hiddenCatalogItems[k] && stObj.hiddenCatalogItems[k].updatedAt) || 0)).join(','),
cc: (stObj.customCatalogItems || []).map(x => (x && x.id) + ':' + (x && x.deleted ? 1 : 0) + ':' + (x && x.updatedAt || 0)).join(','),
ua: stObj.useAuphanNamesForPackagingEmails === false ? 0 : 1,
gr: (stObj.groceryRestockOrders || []).map(g => (g && g.id) + ':' + (g && g.status || '') + ':' + (g && g.qty || 0) + ':' + (g && g.receivedQty || 0) + ':' + (g && g.supplier || '') + ':' + (g && g.updatedAt || 0)).join('|'),
gso: Object.keys(stObj.grocerySupplierOverrides || {}).length,
ts: (stObj.timesheetEntries || []).map(t => (t && t.id) + ':' + (t && t.status || '') + ':' + (t && t.clockIn || '') + ':' + (t && t.clockOut || '') + ':' + (t && t.updatedAt || 0)).join('|'),
tpr: (stObj.timesheetPayRuns || []).length,
tcfg: (stObj.timesheetConfig && stObj.timesheetConfig.updatedAt) || 0
};
return JSON.stringify(compact);
} catch (e) {
return String(Date.now());
}
}

function refreshAllActiveViewsAfterSync(isBackgroundPoll) {
if (isBackgroundPoll && isUserActivelyEditingInputOrModal()) {
_pendingDeferredCloudRefresh = true;
return;
}
_pendingDeferredCloudRefresh = false;
purgeCompletedAdminRequestsPastMidnight();
if (!activeProcedureAlert) {
dismissProcedureToastById(null);
}
if (isUserAuthenticated && currentLoggedInUser) {
applyRoleVisibility(currentLoggedInUser);
if (typeof isTempStockCountUser === 'function' && isTempStockCountUser()) {
if (typeof applyTempStockScopeUI === 'function') applyTempStockScopeUI();
const sscView = document.getElementById('view-store-stock-count');
if (sscView && !sscView.classList.contains('active') && typeof switchView === 'function') {
switchView('store-stock-count');
}
}
}
if (typeof updateNotificationBellBadges === 'function') updateNotificationBellBadges();
const activeViewIsCashOut = Boolean(document.getElementById('view-cashout') && document.getElementById('view-cashout').classList.contains('active'));
if (!isBackgroundPoll || !activeViewIsCashOut) {
renderHomeDashboard();
}
if (document.getElementById('view-count').classList.contains('active')) initCount();
if (document.getElementById('view-training').classList.contains('active')) renderTrainingGuides();
if (document.getElementById('view-feedback').classList.contains('active')) renderFeedbackView();
if (document.getElementById('view-history').classList.contains('active')) renderHistoryView();
if (document.getElementById('view-checklist-history') && document.getElementById('view-checklist-history').classList.contains('active')) renderChecklistHistoryView();
if (document.getElementById('view-schedule').classList.contains('active')) renderScheduleDisplay();
if (document.getElementById('view-timesheets') && document.getElementById('view-timesheets').classList.contains('active') && typeof renderTimesheetsView === 'function') renderTimesheetsView();
if (activeViewIsCashOut && !isBackgroundPoll) renderCashOutView();
if (document.getElementById('view-foh-veggies').classList.contains('active')) renderDepartmentOrderView('foh-veggies');
if (document.getElementById('view-foh-single').classList.contains('active')) {
renderSingleUseAuditList('foh-single');
renderDepartmentOrderView('foh-single');
}
if (document.getElementById('view-boh-single').classList.contains('active')) {
renderSingleUseAuditList('boh-single');
renderDepartmentOrderView('boh-single');
}
}
var _cloudPushInFlight = false;
var _lastLocalSaveAtMs = 0;

function saveSombrerosState(immediate = false) {
try {
_lastLocalSaveAtMs = Date.now();
safeStorageSet('sombreros_hub_date_stamp', new Date().toDateString());
const payload = buildFullStatePayload();
const localSafeCopy = Object.assign({}, payload, { employeePins: {}, businessBaseline: null });
safeStorageSet(SOMBREROS_STORAGE_KEY, JSON.stringify(localSafeCopy));
if (typeof saveCashOutProtectedVault === 'function') saveCashOutProtectedVault(false);
if (typeof saveExpirationProtectedVault === 'function') saveExpirationProtectedVault();
if (typeof saveChecklistHistoryVault === 'function') saveChecklistHistoryVault();
// STRICT SAFETY GUARD: NEVER push App_State before initial cloud pull completes!
// Manual entries still write immediately to the append-only Immutable_Input_Log (which never overwrites anything).
if (!hasCompletedInitialCloudSync) {
updateCloudSyncBadgeUI('Waiting for cloud sync…', 'syncing');
return;
}
if (cloudSyncDebounceTimer) clearTimeout(cloudSyncDebounceTimer);
if (immediate) {
pushSombrerosStateToCloud(false);
} else {
cloudSyncDebounceTimer = setTimeout(() => {
pushSombrerosStateToCloud(false);
}, 350);
}
} catch (e) {
}
}
function pushSombrerosStateToCloud(showToastOnSuccess = false) {
const payload = buildFullStatePayload();
if (isRunningInsideGoogleAppsScript()) {
_cloudPushInFlight = true;
updateCloudSyncBadgeUI('Syncing to Google Sheet…', 'syncing');
google.script.run
.withSuccessHandler(res => {
_cloudPushInFlight = false;
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
lastCloudSyncTimestamp = (res && res.serverTimestamp) ? res.serverTimestamp : Date.now();
_lastSyncedCloudFingerprint = computeCloudStateFingerprint(buildFullStatePayload());
updateCloudSyncBadgeUI(`Synced ${timeStr}`, 'ok');
if (showToastOnSuccess) {
showTopToast({
title: '☁ Google Sheet Synced',
message: `All counts, orders, checklists, and schedules are saved to the master Google Sheet (${timeStr}).`,
variant: 'procedure',
durationMs: 3000
});
}
})
.withFailureHandler(err => {
_cloudPushInFlight = false;
console.warn('Apps Script Cloud Save Error:', err);
updateCloudSyncBadgeUI('Saved Locally (Offline)', 'local');
})
.saveSombrerosCloudState(payload, { user: currentLoggedInUser });
return;
}
if (cloudWebAppUrl) {
_cloudPushInFlight = true;
updateCloudSyncBadgeUI('Syncing to Google Sheet…', 'syncing');
fetch(cloudWebAppUrl, {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify({ action: 'saveState', payload: payload })
})
.then(r => r.json())
.then(res => {
_cloudPushInFlight = false;
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
lastCloudSyncTimestamp = (res && res.serverTimestamp) ? res.serverTimestamp : Date.now();
_lastSyncedCloudFingerprint = computeCloudStateFingerprint(buildFullStatePayload());
updateCloudSyncBadgeUI(`Synced ${timeStr}`, 'ok');
if (showToastOnSuccess) {
showTopToast({
title: '☁ Google Sheet Synced',
message: `Saved to Google Sheet via Web App URL (${timeStr}).`,
variant: 'procedure',
durationMs: 3000
});
}
})
.catch(err => {
_cloudPushInFlight = false;
console.warn('Cloud WebApp Fetch Save Error:', err);
updateCloudSyncBadgeUI('Saved Locally', 'local');
});
} else {
updateCloudSyncBadgeUI('Local Mode (Ready for Apps Script)', 'local');
}
}
function completeCloudPullSuccess(cloudState, showToastOnComplete) {
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
if (cloudState && typeof cloudState === 'object' && !cloudState.__readError) {
const _prevFp = _lastSyncedCloudFingerprint;
const _nextFp = computeCloudStateFingerprint(cloudState);
const _stateActuallyChanged = (!_prevFp || _prevFp !== _nextFp);
hasCompletedInitialCloudSync = true;
if (_stateActuallyChanged || showToastOnComplete) {
applyStatePayloadToMemory(cloudState);
_lastSyncedCloudFingerprint = computeCloudStateFingerprint(buildFullStatePayload());
safeStorageSet(SOMBREROS_STORAGE_KEY, JSON.stringify(Object.assign({}, buildFullStatePayload(), { employeePins: {}, businessBaseline: null })));
if (isUserAuthenticated && currentLoggedInUser) {
refreshAllActiveViewsAfterSync(!showToastOnComplete);
}
} else {
_lastSyncedCloudFingerprint = _nextFp;
}
updateCloudSyncBadgeUI(`Synced ${timeStr}`, 'ok');
const pinCnt = Object.keys(employeePins || {}).length;
updatePinCloudSyncPillUI(`✓ ${pinCnt} staff PINs synced (${timeStr})`, 'ok');
// If someone already typed their 4-digit PIN while cloud sync was in flight, verify it right now!
if (window._pendingPinAttemptAfterSync && !isUserAuthenticated) {
const retryPin = window._pendingPinAttemptAfterSync;
window._pendingPinAttemptAfterSync = null;
const matched = findEmployeeByPin(retryPin);
if (matched) {
isUserAuthenticated = true;
setLoggedInUser(matched);
closePinLoginOverlay();
switchView('home');
setTimeout(() => {
if (typeof triggerSideMenuBounceHint === 'function') triggerSideMenuBounceHint();
if (typeof maybeLaunchFirstTimeTour === 'function') maybeLaunchFirstTimeTour(matched);
showProcedureUpdateToastIfUnread();
}, 300);
} else {
const msg = document.getElementById('pin-status-msg');
if (msg) {
msg.style.color = 'var(--brand-red)';
msg.innerText = currentLang === 'es' ? 'PIN no reconocido. Intenta de nuevo.' : 'PIN not recognized. Try again.';
}
enteredPinBuffer = '';
updatePinDotsUI();
}
}
if (showToastOnComplete) {
showTopToast({
title: '☁ Cloud Synced',
message: `Loaded latest shared orders, counts & PINs from Google Sheets (${timeStr}).`,
variant: 'procedure',
durationMs: 2800
});
}
} else if (cloudState && cloudState.__readError) {
// Transient read error — NEVER overwrite the sheet! Keep existing local cache and retry on next poll.
console.warn('Cloud read error (sheet preserved):', cloudState.error);
updateCloudSyncBadgeUI('Retry Sync…', 'local');
updatePinCloudSyncPillUI('⚠ Cloud busy — tap Reload PINs', 'warn');
} else {
// Truly empty brand-new sheet (null) — mark ready so future user actions can save, WITHOUT auto-wiping!
hasCompletedInitialCloudSync = true;
updateCloudSyncBadgeUI('Ready (New Sheet)', 'ok');
updatePinCloudSyncPillUI('✓ Ready — Enter 4-digit PIN', 'ok');
}
}

function pullSombrerosStateFromCloud(showToastOnComplete = false) {
if (isCloudSyncInProgress) return;
if (!showToastOnComplete && (_cloudPushInFlight || (Date.now() - (_lastLocalSaveAtMs || 0)) < 12000)) return;
if (isRunningInsideGoogleAppsScript()) {
isCloudSyncInProgress = true;
updateCloudSyncBadgeUI('Checking Google Sheet…', 'syncing');
if (!hasCompletedInitialCloudSync) updatePinCloudSyncPillUI('☁ Syncing staff PINs…', 'syncing');
google.script.run
.withSuccessHandler(cloudState => {
isCloudSyncInProgress = false;
completeCloudPullSuccess(cloudState, showToastOnComplete);
})
.withFailureHandler(err => {
isCloudSyncInProgress = false;
console.warn('Apps Script Cloud Load Error:', err);
updateCloudSyncBadgeUI('Offline Cache', 'local');
updatePinCloudSyncPillUI('⚠ Using local PIN cache (tap Reload)', 'warn');
})
.getSombrerosCloudState(Boolean(showToastOnComplete));
return;
}
if (cloudWebAppUrl) {
if (typeof hasValidWebAuthSession === 'function' && !hasValidWebAuthSession()) {
updateCloudSyncBadgeUI('Locked', 'local');
updatePinCloudSyncPillUI(isDevicePairedForWebHub() ? '🔐 Device paired · Enter 4-digit PIN' : '🔐 Device Setup Required', isDevicePairedForWebHub() ? 'ok' : 'warn');
return;
}
isCloudSyncInProgress = true;
updateCloudSyncBadgeUI('Checking Google Sheet…', 'syncing');
if (!hasCompletedInitialCloudSync) updatePinCloudSyncPillUI('☁ Loading shift data…', 'syncing');
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(`${cloudWebAppUrl}${sep}action=getState&t=${Date.now()}`)
.then(r => r.json())
.then(res => {
isCloudSyncInProgress = false;
completeCloudPullSuccess(res && res.ok ? res.state : { __readError: true }, showToastOnComplete);
})
.catch(err => {
isCloudSyncInProgress = false;
console.warn('Cloud WebApp Fetch Load Error:', err);
updateCloudSyncBadgeUI('Offline Cache', 'local');
updatePinCloudSyncPillUI('⚠ Offline — local PIN cache', 'warn');
});
} else {
hasCompletedInitialCloudSync = true;
updateCloudSyncBadgeUI('Local Only', 'local');
updatePinCloudSyncPillUI('✓ Local PINs ready', 'ok');
}
}
function triggerCloudGmailDraftsCreation(drafts, orderTitle, staffName) {
if (!drafts || drafts.length === 0) return;
if (isRunningInsideGoogleAppsScript()) {
google.script.run
.withSuccessHandler(() => {})
.withFailureHandler(err => console.warn('Gmail draft creation notice:', err))
.createSombrerosGmailDrafts(drafts, orderTitle, staffName);
} else if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify({ action: 'createDrafts', drafts: drafts, orderTitle: orderTitle, staff: staffName })
}).catch(() => {});
}
}
function renderAdminNotifySettingsUI() {
const en = document.getElementById('settings-notify-enabled');
const em = document.getElementById('settings-notify-emails');
const wh = document.getElementById('settings-notify-webhook');
const oChk = document.getElementById('settings-notify-orders');
const cChk = document.getElementById('settings-notify-cashouts');
const dChk = document.getElementById('settings-notify-discounts');
if (en) en.checked = adminNotifyConfig.enabled !== false;
if (em) em.value = adminNotifyConfig.alertEmails || '';
if (wh) wh.value = adminNotifyConfig.pushWebhookUrl || '';
if (oChk) oChk.checked = adminNotifyConfig.notifyOrders !== false;
if (cChk) cChk.checked = adminNotifyConfig.notifyCashOuts !== false;
if (dChk) dChk.checked = adminNotifyConfig.notifyDiscountRequests !== false;
const csPush = document.getElementById('settings-push-cost-spike');
const csEmail = document.getElementById('settings-notify-cost-spike');
if (csPush) csPush.checked = adminNotifyConfig.pushCostSpike !== false;
if (csEmail) csEmail.checked = Boolean(adminNotifyConfig.notifyCostSpike);
}
function updateAdminNotifyConfigField(field, val) {
adminNotifyConfig[field] = typeof val === 'string' ? val.trim() : Boolean(val);
saveSombrerosState();
}
function getNotificationTargetForCategory(category, details) {
const c = String(category || 'order');
if (c === 'order') return { view: 'history', meta: {} };
if (c === 'cashout') return { view: 'cashout', meta: {} };
if (c === 'discount' || c === 'expiry_urgent') return { view: 'expiration', meta: {} };
if (c === 'stock_red' || c === 'stock_empty') return { view: 'stock-trends', meta: { proteinId: (details && details.proteinId) || '' } };
if (c === 'checklist_missed' || c === 'weekly_overdue') return { view: 'checklist-history', meta: {} };
if (c === 'cost_spike') return { view: 'margin-intel', meta: { tab: 'spikes' } };
return { view: 'home', meta: {} };
}

function addAdminNotificationItem(category, details) {
try {
if (!Array.isArray(adminNotificationFeed)) adminNotificationFeed = [];
const now = Date.now();
const target = getNotificationTargetForCategory(category, details);
const item = {
id: 'nf_' + now + '_' + Math.random().toString(36).slice(2, 6),
category: String(category || 'order'),
title: (details && details.title) || 'Sombreros Alert',
summary: (details && (details.summary || details.bodyText)) || '',
staff: (details && details.staff) || currentLoggedInUser || 'Staff',
dateKey: getLocalDateKey(),
time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
ts: now,
updatedAt: now,
targetView: target.view,
targetMeta: target.meta || {},
read: false,
dismissed: false
};
adminNotificationFeed.unshift(item);
if (adminNotificationFeed.length > 80) adminNotificationFeed = adminNotificationFeed.slice(0, 80);
updateNotificationBellBadges();
const ov = document.getElementById('notif-shade-overlay');
if (ov && ov.classList.contains('open')) renderNotificationShadeList();
saveSombrerosState();
} catch (e) {}
}

function getActiveAdminNotifications() {
return (adminNotificationFeed || []).filter(n => n && !n.dismissed);
}

function updateNotificationBellBadges() {
const activeList = getActiveAdminNotifications();
const unreadCount = activeList.filter(n => !n.read).length;
['header-notif-badge', 'studio-notif-badge'].forEach(id => {
const el = document.getElementById(id);
if (!el) return;
if (unreadCount > 0) {
el.style.display = 'inline-flex';
el.innerText = unreadCount > 9 ? '9+' : String(unreadCount);
} else {
el.style.display = 'none';
}
});
const pullTab = document.getElementById('notif-pull-tab');
const pullCnt = document.getElementById('notif-pull-count');
if (pullTab) pullTab.classList.toggle('has-unread', unreadCount > 0);
if (pullCnt) {
if (unreadCount > 0) {
pullCnt.style.display = 'inline';
pullCnt.innerText = String(unreadCount);
} else {
pullCnt.style.display = 'none';
}
}
const shadePill = document.getElementById('notif-shade-unread-pill');
if (shadePill) {
if (unreadCount > 0) {
shadePill.style.display = 'inline-flex';
shadePill.innerText = unreadCount + ' new';
} else {
shadePill.style.display = 'none';
}
}
}

function toggleNotificationShade(forceOpen) {
const ov = document.getElementById('notif-shade-overlay');
if (!ov) return;
const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : !ov.classList.contains('open');
ov.classList.toggle('open', shouldOpen);
if (shouldOpen) {
renderNotificationShadeList();
}
}

function dismissAdminNotification(notifId, evt) {
if (evt) evt.stopPropagation();
const item = (adminNotificationFeed || []).find(n => n && n.id === notifId);
if (!item) return;
item.dismissed = true;
item.read = true;
item.updatedAt = Date.now();
updateNotificationBellBadges();
renderNotificationShadeList();
saveSombrerosState();
}

function markAllAdminNotificationsRead() {
const now = Date.now();
(adminNotificationFeed || []).forEach(n => {
if (n && !n.read) {
n.read = true;
n.updatedAt = now;
}
});
updateNotificationBellBadges();
renderNotificationShadeList();
saveSombrerosState();
}

function clearAllAdminNotifications() {
const now = Date.now();
(adminNotificationFeed || []).forEach(n => {
if (n && !n.dismissed) {
n.dismissed = true;
n.read = true;
n.updatedAt = now;
}
});
updateNotificationBellBadges();
renderNotificationShadeList();
saveSombrerosState();
}

function openNotificationTarget(notifId) {
const item = (adminNotificationFeed || []).find(n => n && n.id === notifId);
if (!item) return;
item.read = true;
item.updatedAt = Date.now();
updateNotificationBellBadges();
saveSombrerosState();
toggleNotificationShade(false);
const viewName = item.targetView || 'home';
if (viewName === 'stock-trends' && item.targetMeta && item.targetMeta.proteinId && typeof openItemHistoryModal === 'function') {
switchView('home');
setTimeout(() => openItemHistoryModal(item.targetMeta.proteinId), 80);
return;
}
switchView(viewName);
}

function bindNotificationSwipeHandlers() {
document.querySelectorAll('#notif-shade-list .notif-item-card').forEach(card => {
const nid = card.getAttribute('data-nid');
if (!nid || card._swipeBound) return;
card._swipeBound = true;
let startX = 0, deltaX = 0, dragging = false;
card.addEventListener('touchstart', (e) => {
if (!e.touches || !e.touches.length) return;
startX = e.touches[0].clientX;
deltaX = 0;
dragging = true;
card.style.transition = 'none';
}, { passive: true });
card.addEventListener('touchmove', (e) => {
if (!dragging || !e.touches || !e.touches.length) return;
deltaX = e.touches[0].clientX - startX;
if (Math.abs(deltaX) > 10) {
card.style.transform = 'translateX(' + deltaX + 'px)';
card.style.opacity = String(Math.max(0.2, 1 - Math.abs(deltaX) / 180));
}
}, { passive: true });
card.addEventListener('touchend', () => {
if (!dragging) return;
dragging = false;
card.style.transition = 'transform 0.22s ease, opacity 0.22s ease';
if (Math.abs(deltaX) > 75) {
card.style.transform = 'translateX(' + (deltaX > 0 ? '120%' : '-120%') + ')';
card.style.opacity = '0';
setTimeout(() => dismissAdminNotification(nid), 180);
} else {
card.style.transform = 'translateX(0)';
card.style.opacity = '1';
}
});
});
}

function renderNotificationShadeList() {
const listEl = document.getElementById('notif-shade-list');
if (!listEl) return;
updateNotificationBellBadges();
const items = getActiveAdminNotifications();
if (items.length === 0) {
listEl.innerHTML = '<div style="padding:26px 14px; text-align:center; color:var(--text-muted); font-size:12.5px;">All caught up — no notifications right now.<br><span style="font-size:11px; opacity:0.8;">Alerts sent to ntfy (orders, low stock, cash-outs, missed checklists) will show up here.</span></div>';
return;
}
const catMeta = {
order: { label: 'Orders', col: 'var(--amber-zone)' },
cashout: { label: 'Cash-Out', col: 'var(--text-secondary)' },
discount: { label: 'Discount', col: 'var(--amber-zone)' },
expiry_urgent: { label: 'Expiry', col: 'var(--red-zone)' },
stock_empty: { label: 'Out of Stock', col: 'var(--red-zone)' },
stock_red: { label: 'Low Stock', col: 'var(--red-zone)' },
checklist_missed: { label: 'Checklist', col: 'var(--amber-zone)' },
weekly_overdue: { label: 'Weekly Task', col: 'var(--amber-zone)' },
cost_spike: { label: 'Cost Spike', col: 'var(--red-zone)' },
test: { label: 'Test', col: 'var(--text-muted)' }
};
listEl.innerHTML = items.map(n => {
const m = catMeta[n.category] || { label: 'Alert', col: 'var(--text-muted)' };
const dotCol = n.read ? 'var(--text-muted)' : m.col;
const whenTxt = (n.dateKey === getLocalDateKey() ? 'Today' : (n.dateKey || '')) + (n.time ? ' · ' + n.time : '');
return '<div class="notif-item-card' + (!n.read ? ' unread' : '') + '" data-nid="' + escapeCashOutHtml(n.id) + '" onclick="openNotificationTarget(\'' + escapeCashOutHtml(n.id) + '\')">'
+ '<span class="notif-item-dot" style="background:' + dotCol + '; opacity:' + (n.read ? '0.4' : '1') + ';"></span>'
+ '<div style="flex:1; min-width:0;">'
+ '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:2px;">'
+ '<span style="font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.05em; color:' + (n.read ? 'var(--text-muted)' : m.col) + ';">' + m.label + '</span>'
+ '<span style="font-size:10px; color:var(--text-muted);">' + escapeCashOutHtml(whenTxt) + '</span>'
+ '</div>'
+ '<div style="font-size:13px; font-weight:' + (n.read ? '600' : '800') + '; color:var(--text-main); line-height:1.3;">' + escapeCashOutHtml(n.title || '') + '</div>'
+ (n.summary ? '<div style="font-size:11.5px; color:var(--text-muted); margin-top:2px; line-height:1.35;">' + escapeCashOutHtml(n.summary) + '</div>' : '')
+ '<div style="font-size:10.5px; color:var(--text-muted); margin-top:4px;">' + escapeCashOutHtml(n.staff || 'Staff') + ' · Tap to open ➔</div>'
+ '</div>'
+ '<button type="button" class="notif-item-dismiss" onclick="dismissAdminNotification(\'' + escapeCashOutHtml(n.id) + '\', event)" title="Dismiss">✕</button>'
+ '</div>';
}).join('');
bindNotificationSwipeHandlers();
}

function sendDirectNtfyFallback(ntfyUrl, pObj) {
  try {
    const cleanUrl = String(ntfyUrl || '').trim().replace(/^http:\/\//i, 'https://');
    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) return Promise.resolve(false);
    const fn = window._sombrerosNativeFetch || window.fetch;
    const msgLines = [
      (pObj.staff ? (pObj.staff + (pObj.timestamp ? ' (' + pObj.timestamp + ')' : '') + ': ') : '') + (pObj.summary || pObj.bodyText || pObj.title || ''),
      pObj.notes ? ('Notes: ' + pObj.notes) : ''
    ].filter(Boolean).join('\n');
    const safeTitle = String(pObj.title || 'Sombreros Alert')
      .replace(/[^\x20-\x7E]/g, '-')
      .slice(0, 120);
    const hdrs = {
      'Content-Type': 'text/plain; charset=utf-8',
      'Title': safeTitle,
      'Priority': (pObj.category === 'order' || pObj.category === 'stock_empty' || pObj.category === 'discount') ? 'high' : 'default',
      'Tags': pObj.category === 'cashout' ? 'dollar' : (pObj.category === 'discount' ? 'label' : 'bell')
    };
    return fn(cleanUrl, { method: 'POST', headers: hdrs, body: msgLines })
      .then(r => Boolean(r && r.ok))
      .catch(() => false);
  } catch (e) {
    return Promise.resolve(false);
  }
}

window._pendingNtfyPushQueue = window._pendingNtfyPushQueue || [];
window.flushPendingNtfyPushes = function() {
  const q = window._pendingNtfyPushQueue || [];
  if (!q.length) return;
  const batch = q.splice(0, q.length);
  batch.forEach(item => {
    if (item && item.webhookUrl) {
      sendDirectNtfyFallback(item.webhookUrl, item.payload).then(ok => {
        if (!ok) window._pendingNtfyPushQueue.push(item);
      });
    }
  });
};

function triggerAdminNotificationAlert(category, details) {
if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) return;
addAdminNotificationItem(category, details);
const catKey = category || 'order';
const isLocalAdmin = typeof isAdminUser === 'function' && isAdminUser(currentLoggedInUser);
if (isLocalAdmin && adminNotifyConfig && adminNotifyConfig.enabled === false && catKey !== 'test') return;
const emailMap = {
  order: adminNotifyConfig.notifyOrders !== false,
  cashout: Boolean(adminNotifyConfig.notifyCashOuts),
  discount: Boolean(adminNotifyConfig.notifyDiscountRequests),
  stock_red: Boolean(adminNotifyConfig.notifyStockRed),
  stock_empty: Boolean(adminNotifyConfig.notifyStockEmpty),
  checklist_missed: Boolean(adminNotifyConfig.notifyChecklistMissed),
  weekly_overdue: Boolean(adminNotifyConfig.notifyWeeklyOverdue),
  expiry_urgent: Boolean(adminNotifyConfig.notifyExpiryUrgent),
  cost_spike: Boolean(adminNotifyConfig.notifyCostSpike),
  test: true
};
const pushMap = {
  order: adminNotifyConfig.pushOrders !== false,
  cashout: adminNotifyConfig.pushCashOuts !== false,
  discount: adminNotifyConfig.pushDiscounts !== false,
  stock_red: adminNotifyConfig.pushStockRed !== false,
  stock_empty: adminNotifyConfig.pushStockEmpty !== false,
  checklist_missed: adminNotifyConfig.pushChecklistMissed !== false,
  weekly_overdue: adminNotifyConfig.pushWeeklyOverdue !== false,
  expiry_urgent: adminNotifyConfig.pushExpiryUrgent !== false,
  cost_spike: adminNotifyConfig.pushCostSpike !== false,
  test: true
};
const sendEmailAlert = isLocalAdmin ? (emailMap[catKey] !== undefined ? emailMap[catKey] : true) : true;
const sendPushAlert = isLocalAdmin ? (pushMap[catKey] !== undefined ? pushMap[catKey] : true) : true;
if (!sendEmailAlert && !sendPushAlert) return;
const emails = (adminNotifyConfig.alertEmails || '').trim();
const webhookUrl = (adminNotifyConfig.pushWebhookUrl || '').trim();
if (!emails && !webhookUrl && !cloudWebAppUrl && !isRunningInsideGoogleAppsScript()) return;
const payload = {
action: 'sendAdminNotification',
category: catKey,
alertEmails: emails,
pushWebhookUrl: webhookUrl,
sendEmailAlert: sendEmailAlert,
sendPushAlert: sendPushAlert,
title: (details && details.title) || 'Sombreros Staff Request',
staff: (details && details.staff) || currentLoggedInUser || 'Staff',
summary: (details && details.summary) || '',
bodyText: (details && details.bodyText) || '',
notes: (details && details.notes) || '',
timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
};

if (isRunningInsideGoogleAppsScript()) {
  try {
    google.script.run
      .withSuccessHandler(res => {
        if ((!res || res.pushSent === false) && webhookUrl && sendPushAlert) {
          sendDirectNtfyFallback(webhookUrl, payload).then(ok => {
            if (!ok) window._pendingNtfyPushQueue.push({ webhookUrl, payload });
          });
        }
      })
      .withFailureHandler(err => {
        console.warn('Admin alert notice:', err);
        if (webhookUrl && sendPushAlert) {
          sendDirectNtfyFallback(webhookUrl, payload).then(ok => {
            if (!ok) window._pendingNtfyPushQueue.push({ webhookUrl, payload });
          });
        }
      })
      .sendSombrerosAdminNotification(payload);
  } catch (e) {
    if (webhookUrl && sendPushAlert) {
      sendDirectNtfyFallback(webhookUrl, payload).then(ok => {
        if (!ok) window._pendingNtfyPushQueue.push({ webhookUrl, payload });
      });
    }
  }
} else if (cloudWebAppUrl) {
  fetch(cloudWebAppUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  })
  .then(r => r.json().catch(() => ({})))
  .then(res => {
    if ((!res || res.pushSent === false) && webhookUrl && sendPushAlert) {
      return sendDirectNtfyFallback(webhookUrl, payload).then(ok => {
        if (!ok) window._pendingNtfyPushQueue.push({ webhookUrl, payload });
      });
    }
  })
  .catch(() => {
    if (webhookUrl && sendPushAlert) {
      sendDirectNtfyFallback(webhookUrl, payload).then(ok => {
        if (!ok) window._pendingNtfyPushQueue.push({ webhookUrl, payload });
      });
    }
  });
} else if (webhookUrl && sendPushAlert) {
  sendDirectNtfyFallback(webhookUrl, payload).then(ok => {
    if (!ok) window._pendingNtfyPushQueue.push({ webhookUrl, payload });
  });
}
}
function sendTestAdminNotification() {
const emails = (adminNotifyConfig.alertEmails || '').trim();
const webhookUrl = (adminNotifyConfig.pushWebhookUrl || '').trim();
if (!emails && !webhookUrl) {
showInfo('Enter at least one Alert Email or Phone Push URL first.');
return;
}
if (!webhookUrl) {
showTopToast({
title: 'Push URL Missing',
message: 'No Phone Push Topic URL is entered in App Settings (e.g. https://ntfy.sh/your-private-topic).',
variant: 'amber',
durationMs: 4200
});
}
const payload = {
action: 'sendAdminNotification',
category: 'test',
alertEmails: emails,
pushWebhookUrl: webhookUrl,
title: 'Test Alert - Sombreros Operations Hub',
staff: currentLoggedInUser || 'Admin',
summary: 'Notifications are connected and working! You will now be alerted whenever staff request veggies, supplies, or submit cash-outs.',
bodyText: 'Test notification sent from App Settings.',
notes: '',
timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
};
if (isRunningInsideGoogleAppsScript()) {
google.script.run
.withSuccessHandler(async res => {
let pushed = Boolean(res && res.pushSent);
if (!pushed && webhookUrl) {
pushed = await sendDirectNtfyFallback(webhookUrl, payload);
}
showTopToast({
title: 'Test Alert Sent ✓',
message: pushed
? `Sent to ${emails || 'push URL'} (push ${res && res.pushSent ? 'server OK' : 'direct fallback OK'}).`
: 'Alert sent - check Apps Script permissions or ntfy topic if not received.',
variant: 'ordered',
durationMs: 3600
});
})
.withFailureHandler(async err => {
const pushed = webhookUrl ? await sendDirectNtfyFallback(webhookUrl, payload) : false;
if (pushed) {
showTopToast({ title: 'Push Sent Direct ✓', message: 'Backend error, but direct ntfy push went through.', variant: 'ordered', durationMs: 3600 });
} else {
showInfo('Make sure you pasted the updated Code.gs and re-deployed: ' + err);
}
})
.sendSombrerosAdminNotification(payload);
} else if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) })
.then(r => r.json().catch(() => ({})))
.then(async res => {
let pushed = Boolean(res && res.pushSent);
if (!pushed && webhookUrl) {
if (res && res.pushStatusCode) console.warn('Apps Script ntfy status:', res.pushStatusCode, res.pushError || '');
pushed = await sendDirectNtfyFallback(webhookUrl, payload);
}
showTopToast({
title: 'Test Alert Sent ✓',
message: pushed
? `Sent via Web App URL (push ${res && res.pushSent ? 'server OK' : 'direct fallback OK'}).`
: `Sent request via Web App URL${emails ? ' to ' + emails : ''}; check your ntfy topic URL if push did not appear.`,
variant: 'ordered',
durationMs: 3600
});
})
.catch(async () => {
const pushed = webhookUrl ? await sendDirectNtfyFallback(webhookUrl, payload) : false;
if (pushed) {
showTopToast({ title: 'Push Sent Direct ✓', message: 'Web App request failed, but direct ntfy push succeeded.', variant: 'ordered', durationMs: 3600 });
} else {
showInfo('Could not reach Web App URL.');
}
});
} else if (webhookUrl) {
sendDirectNtfyFallback(webhookUrl, payload).then(ok => {
if (ok) {
showTopToast({ title: 'Test Push Sent Direct ✓', message: 'Sent directly to your ntfy topic.', variant: 'ordered', durationMs: 3200 });
} else {
showInfo('Could not send push to ntfy URL. Check that it starts with https://ntfy.sh/.');
}
});
} else {
showInfo('Open the app via your Google Apps Script Web App link to send live email & phone push alerts.');
}
}
function loadSombrerosState() {
try {
const urlInp = document.getElementById('cloud-webapp-url-input');
if (urlInp && cloudWebAppUrl) urlInp.value = cloudWebAppUrl;
const todayDateStr = new Date().toDateString();
const storedDateStr = safeStorageGet('sombreros_hub_date_stamp', null);
const rawExisting = safeStorageGet(SOMBREROS_STORAGE_KEY, null);
if (storedDateStr && storedDateStr !== todayDateStr) {
if (rawExisting) {
try {
const prevData = JSON.parse(rawExisting);
applyStatePayloadToMemory(prevData);
} catch (e) {}
}
if (typeof autoArchivePreviousDayChecklists === 'function') {
autoArchivePreviousDayChecklists(storedDateStr);
}
const curWeekKey = getCurrentWeekMondayKey();
const sameWeek = Boolean(weeklyChecklistWeekKey && weeklyChecklistWeekKey === curWeekKey);
if (!sameWeek && typeof autoArchivePreviousWeekChecklists === 'function') {
autoArchivePreviousWeekChecklists(weeklyChecklistWeekKey || storedDateStr);
}
const preservedWeeklyProgress = {};
if (sameWeek) {
['caja-weekly-cleaning', 'kitchen-weekly-coc'].forEach(wId => {
if (checklistProgressState && checklistProgressState[wId]) {
preservedWeeklyProgress[wId] = checklistProgressState[wId];
}
});
} else {
weeklyChecklistMeta = {};
weeklyChecklistWeekKey = curWeekKey;
}
checklistProgressState = preservedWeeklyProgress;
checklistNotesState = {};
checklistSubmissionsLog = [];
completedChecklistsToday = {};
completedSectionsCollapseState = {};
// Preserve open & recent orders across midnight! Only keep orders from last 14 days or still open
const _14dAgoMs = Date.now() - 14 * 24 * 60 * 60 * 1000;
sessionHistory = (sessionHistory || []).filter(s => {
const st = s && (s.orderStatus || 'requested');
const isOpen = (st === 'requested' || st === 'ordered' || st === 'partial' || st === 'partial_ordered');
return isOpen || Number(s && s.createdAt || 0) >= _14dAgoMs;
});
hasOrderedToday = false;
safeStorageSet('sombreros_hub_date_stamp', todayDateStr);
} else {
safeStorageSet('sombreros_hub_date_stamp', todayDateStr);
if (rawExisting) {
const data = JSON.parse(rawExisting);
applyStatePayloadToMemory(data);
}
}
if (typeof loadCashOutProtectedVault === 'function') {
loadCashOutProtectedVault();
}
if (typeof loadExpirationProtectedVault === 'function') {
loadExpirationProtectedVault();
}
if (typeof loadChecklistHistoryVault === 'function') {
loadChecklistHistoryVault();
}
} catch (e) {
console.warn('Could not load saved state:', e);
}
if (window.SOMBREROS_INITIAL_CLOUD_STATE && typeof window.SOMBREROS_INITIAL_CLOUD_STATE === 'object' && !window.SOMBREROS_INITIAL_CLOUD_STATE.__readError) {
const initCloud = window.SOMBREROS_INITIAL_CLOUD_STATE;
window.SOMBREROS_INITIAL_CLOUD_STATE = null;
completeCloudPullSuccess(initCloud, false);
} else {
pullSombrerosStateFromCloud(false);
}
}
let lastScrollYPos = 0;
window.addEventListener('scroll', function() {
const currentY = window.scrollY || document.documentElement.scrollTop || 0;
if (Math.abs(currentY - lastScrollYPos) > 8) {
const menu = document.getElementById('sideMenu');
if (menu && menu.classList.contains('open')) {
menu.classList.remove('open');
}
if (document.body.classList.contains('studio-shell') && !document.body.classList.contains('studio-rail-collapsed')) {
document.body.classList.add('studio-rail-collapsed');
}
lastScrollYPos = currentY;
}
}, { passive: true });
setInterval(function() {
if (typeof window.flushPendingNtfyPushes === 'function') window.flushPendingNtfyPushes();
if (!document.hidden && !isUserActivelyEditingInputOrModal()) {
pullSombrerosStateFromCloud(false);
}
}, 60000);
document.addEventListener('visibilitychange', function() {
if (document.hidden) return;
if (!isUserAuthenticated && typeof getStoredAuthSession === 'function') {
const freshSess = getStoredAuthSession();
if (freshSess && freshSess.token && freshSess.user && Number(freshSess.expiresAt || 0) > Date.now()) {
try { loadSombrerosState(); } catch (e) {}
completeAuthenticatedSignIn(freshSess.user, freshSess.role);
return;
}
}
if (!_pinVerifyInFlight && !isUserActivelyEditingInputOrModal()) {
pullSombrerosStateFromCloud(false);
}
});
window.addEventListener('storage', function(ev) {
if (ev && ev.key === SOMBREROS_SESSION_STORAGE && !isUserAuthenticated) {
const freshSess = getStoredAuthSession();
if (freshSess && freshSess.token && freshSess.user && Number(freshSess.expiresAt || 0) > Date.now()) {
try { loadSombrerosState(); } catch (e) {}
completeAuthenticatedSignIn(freshSess.user, freshSess.role);
}
}
});
let currentAdminWorkspaceMode = 'admin'; // 'admin' | 'kitchen' | 'cashier'
function ensureAdminDashboardInjected() {
const homeView = document.getElementById('view-home');
if (!homeView || document.getElementById('admin-command-center-wrap')) return;
const adminWrap = document.createElement('div');
adminWrap.id = 'admin-command-center-wrap';
adminWrap.style.width = '100%';
adminWrap.style.maxWidth = '880px';
adminWrap.style.margin = '0 auto 18px auto';
adminWrap.style.display = 'none';
adminWrap.innerHTML = `
<div style="background: var(--card-bg); border: 1px solid var(--card-border); border-radius: 14px; padding: 10px 12px; margin-bottom: 14px; display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; align-items: center;">
<div style="font-size: 11.5px; font-weight: 800; color: var(--brand-red); text-transform: uppercase; letter-spacing: 0.06em;">
            ★ Admin Workspace View:
</div>
<div style="display: flex; gap: 6px; flex-wrap: wrap;">
<button type="button" id="adm-mode-btn-admin" onclick="setAdminWorkspaceMode('admin')" class="training-filter-btn active" style="font-size: 11.5px; padding: 6px 12px;">
              ★ Admin Command Center
</button>
<button type="button" id="adm-mode-btn-kitchen" onclick="setAdminWorkspaceMode('kitchen')" class="training-filter-btn" style="font-size: 11.5px; padding: 6px 12px;">
              Kitchen / BOH View
</button>
<button type="button" id="adm-mode-btn-cashier" onclick="setAdminWorkspaceMode('cashier')" class="training-filter-btn" style="font-size: 11.5px; padding: 6px 12px;">
              Cashier / FOH View
</button>
</div>
</div>
<div id="admin-overview-panels">
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 10px; margin-bottom: 14px;" id="admin-live-kpi-strip"></div>
<div class="levels-widget" style="max-width: 880px; margin-top: 0; margin-bottom: 14px; border-left: 4px solid #38BDF8;">
<div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 10px;">
<div>
<div style="font-size: 10.5px; font-weight: 800; color: #38BDF8; text-transform: uppercase; letter-spacing: 0.08em;">
                  Live Purchasing & Receiving Feed
</div>
<h3 style="font-size: 16px; font-weight: 800; color: var(--text-main);">
                  Incoming Staff Orders (Kitchen, Produce & Store Supplies)
</h3>
</div>
<button type="button" onclick="switchView('history')" style="background: var(--bg-layer-2); border: 1px solid var(--card-border); color: var(--brand-teal); padding: 5px 10px; border-radius: 8px; font-size: 11px; font-weight: 800; cursor: pointer;">
                Full Order History ➔
</button>
</div>
<div id="admin-incoming-orders-feed"></div>
</div>
<div class="levels-widget" style="max-width: 880px; margin-top: 0; margin-bottom: 14px; border-left: 4px solid var(--green-zone);">
<div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 10px;">
<div>
<div style="font-size: 10.5px; font-weight: 800; color: var(--green-zone); text-transform: uppercase; letter-spacing: 0.08em;">
                  Live Shift Accountability
</div>
<h3 style="font-size: 16px; font-weight: 800; color: var(--text-main);">
                  Today's Shift Checklists Status (Kitchen & Cashier)
</h3>
</div>
<button type="button" onclick="switchView('training')" style="background: var(--bg-layer-2); border: 1px solid var(--card-border); color: var(--brand-teal); padding: 5px 10px; border-radius: 8px; font-size: 11px; font-weight: 800; cursor: pointer;">
                Open All Checklists ➔
</button>
</div>
<div id="admin-checklists-status-grid"></div>
</div>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; margin-bottom: 14px;">
<div class="levels-widget" style="margin-top: 0; border-left: 4px solid var(--amber-zone);">
<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
<span style="font-size: 12px; font-weight: 800; color: var(--amber-zone); text-transform: uppercase;">
                  FOH & BOH Supplies Below Par
</span>
<div style="display: flex; gap: 6px;">
<button type="button" onclick="switchView('foh-single')" style="font-size: 10px; font-weight: 800; padding: 3px 7px; border-radius: 6px; background: var(--bg-layer-2); border: 1px solid var(--card-border); color: var(--text-main); cursor: pointer;">FOH Supplies</button>
<button type="button" onclick="switchView('boh-single')" style="font-size: 10px; font-weight: 800; padding: 3px 7px; border-radius: 6px; background: var(--bg-layer-2); border: 1px solid var(--card-border); color: var(--text-main); cursor: pointer;">BOH Containers</button>
</div>
</div>
<div id="admin-low-supplies-list"></div>
</div>
<div class="levels-widget" style="margin-top: 0; border-left: 4px solid var(--brand-red);">
<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
<span style="font-size: 12px; font-weight: 800; color: var(--brand-red); text-transform: uppercase;">
                  Admin Daily Requests & Team Bottlenecks
</span>
<button type="button" onclick="switchView('feedback')" style="font-size: 10px; font-weight: 800; padding: 3px 7px; border-radius: 6px; background: var(--bg-layer-2); border: 1px solid var(--card-border); color: var(--text-main); cursor: pointer;">Team Ideas</button>
</div>
<div id="admin-requests-and-feedback-summary"></div>
</div>
</div>
</div>
`;
const splash = homeView.querySelector('.home-splash');
if (splash) {
splash.prepend(adminWrap);
} else {
homeView.prepend(adminWrap);
}
}
function setAdminWorkspaceMode(mode) {
currentAdminWorkspaceMode = mode;
['admin', 'kitchen', 'cashier'].forEach(m => {
const btn = document.getElementById('adm-mode-btn-' + m);
if (btn) btn.classList.toggle('active', m === mode);
});
applyRoleVisibility(currentLoggedInUser);
renderHomeDashboard();
}
const _origApplyRoleVisibility = applyRoleVisibility;
applyRoleVisibility = function(name) {
ensureAdminDashboardInjected();
const roleType = getUserRoleType(name);
const isAdmin = roleType === 'admin';
const adminWrap = document.getElementById('admin-command-center-wrap');
const adminPanels = document.getElementById('admin-overview-panels');
if (!isAdmin) {
if (adminWrap) adminWrap.style.display = 'none';
if (adminPanels) adminPanels.style.display = 'none';
const topReportsBar = document.getElementById('admin-top-reports-only-bar');
if (topReportsBar) topReportsBar.style.display = 'none';
_origApplyRoleVisibility(name);
return;
}
if (adminWrap) adminWrap.style.display = 'block';
if (adminPanels) {
adminPanels.style.display = (currentAdminWorkspaceMode === 'admin') ? 'block' : 'none';
}
document.querySelectorAll('.role-kitchen-only').forEach(el => {
if (el.closest('#view-home')) {
el.classList.toggle('role-hidden', currentAdminWorkspaceMode === 'cashier');
} else {
el.classList.toggle('role-hidden', false);
}
});
document.querySelectorAll('.role-cashier-only').forEach(el => {
if (el.closest('#view-home')) {
el.classList.toggle('role-hidden', currentAdminWorkspaceMode !== 'cashier');
} else {
el.classList.toggle('role-hidden', false);
}
});
document.querySelectorAll('.role-admin-only').forEach(el => {
el.classList.toggle('role-hidden', false);
});
const roleBanner = document.getElementById('menu-role-banner');
if (roleBanner) {
roleBanner.style.background = 'rgba(99, 102, 241, 0.14)';
roleBanner.style.color = 'var(--brand-red)';
roleBanner.style.borderColor = 'var(--brand-red)';
roleBanner.innerText = `★ Admin (${name} • Full Store, Kitchen & Cashier Access)`;
}
};
function renderAdminCommandCenter() {
ensureAdminDashboardInjected();
if (!isAdminUser(currentLoggedInUser)) return;
const kpiStrip = document.getElementById('admin-live-kpi-strip');
const lowKitchenItems = proteins.filter(p => countState[p.id] !== null && countState[p.id] <= p.thresholdAmber);
const lowFohSupplies = (departmentCatalogs['foh-single'] || []).filter(i => typeof isSingleUseLow === 'function' ? isSingleUseLow(i) : (i.stock !== null && i.stock !== undefined && i.stock <= i.par));
const lowBohSupplies = (departmentCatalogs['boh-single'] || []).filter(i => typeof isSingleUseLow === 'function' ? isSingleUseLow(i) : (i.stock !== null && i.stock !== undefined && i.stock <= i.par));
const realOrderSessions = (sessionHistory || []).filter(s => s && s.items && Object.keys(s.items).length > 0 && (s.orderStatus || 'requested') !== 'synced');
const requestedOrders = realOrderSessions.filter(s => (s.orderStatus || 'requested') === 'requested');
const confirmedOrders = realOrderSessions.filter(s => s.orderStatus === 'ordered' || s.orderStatus === 'partial_ordered');
const dailyMods = trainingModules.filter(m => !m.category.includes('weekly'));
const kitchenDailyMods = dailyMods.filter(m => m.category.startsWith('kitchen_'));
const cashierDailyMods = dailyMods.filter(m => m.category.startsWith('caja_'));
const kDailyDone = kitchenDailyMods.filter(m => Boolean(completedChecklistsToday[m.id])).length;
const cDailyDone = cashierDailyMods.filter(m => Boolean(completedChecklistsToday[m.id])).length;
const completedChkCount = kDailyDone + cDailyDone;
const totalChkCount = dailyMods.length;
const kDailySub = kitchenDailyMods[0] && completedChecklistsToday[kitchenDailyMods[0].id];
const calcModPct = (m) => {
if (!m) return 0;
const secs = parseChecklistSections(m);
const tot = secs.reduce((a, s) => a + s.total, 0);
const dn = secs.reduce((a, s) => a + s.completed, 0);
return tot > 0 ? Math.round((dn / tot) * 100) : 0;
};
const kWeeklyPct = calcModPct(trainingModules.find(m => m.category === 'kitchen_weekly'));
const cWeeklyPct = calcModPct(trainingModules.find(m => m.category === 'caja_weekly'));
if (kpiStrip) {
const _marginAlertsStats = (typeof computeCatalogMarginAlerts_ === 'function') ? computeCatalogMarginAlerts_() : { critical: [], low: [] };
const _critMarginCnt = Array.isArray(_marginAlertsStats.critical) ? _marginAlertsStats.critical.length : (Number(_marginAlertsStats.critical) || 0);
const _lowMarginCnt = Array.isArray(_marginAlertsStats.low) ? _marginAlertsStats.low.length : (Number(_marginAlertsStats.low) || 0);
const _recentJumps = (Array.isArray(window.supplierPriceJumpAlerts) ? window.supplierPriceJumpAlerts : []).filter(a => a && (Date.now() - Number(a.createdAt || 0)) < 14 * 86400000);
const _priceAlertTotal = _critMarginCnt + _recentJumps.length;
const _wasteList = Array.isArray(window.wasteLogEntries) ? window.wasteLogEntries : [];
const _weekWasteEntries = _wasteList.filter(w => w && (Date.now() - Number(w.createdAt || 0)) < 7 * 86400000);
const _weekWasteDollars = _weekWasteEntries.reduce((s, w) => s + (Number(w.estCost) || 0), 0);
const _expStats = (typeof getExpirationStats === 'function') ? getExpirationStats() : { expiredCount: 0, requestsCount: 0 };
const _expiredCnt = Number(_expStats.expiredCount || 0);
const _expReqCnt = Number(_expStats.requestsCount || 0);
const _partialOrdersCnt = realOrderSessions.filter(s => s.orderStatus === 'partial').length;
const _pendingTsCnt = (typeof timesheetEntries !== 'undefined' && Array.isArray(timesheetEntries))
  ? timesheetEntries.filter(t => t && !t.deleted && t.status === 'pending').length
  : 0;
const _openIdeasCnt = (typeof teamFeedbackItems !== 'undefined' && Array.isArray(teamFeedbackItems))
  ? teamFeedbackItems.filter(f => f && (f.status || 'open') === 'open').length
  : 0;
const _coinReqsCnt = (typeof getActiveChangeRequestsList === 'function') ? getActiveChangeRequestsList().length : 0;
const pendingCO = (cashOutEntries || []).filter(e => (e.status || 'Pending') !== 'Verified').length;
const unbankedSum = (cashOutEntries || []).filter(e => !e.bankDeposited).reduce((sum, e) => sum + Number(e.adminEnvelopeRecount != null && e.adminEnvelopeRecount !== '' ? e.adminEnvelopeRecount : (e.envelopeCash || 0)), 0);
const cookingCnt = (typeof getActiveCookingList === 'function') ? getActiveCookingList().length : 0;
const _oscarSt = (typeof getOscarEndOfShiftStockTakeStatus_ === 'function') ? getOscarEndOfShiftStockTakeStatus_() : { doneToday: true, isPastShiftEnd: false, oscarScheduledToday: false };
const _ordersAlertBadge = requestedOrders.length + _partialOrdersCnt;

kpiStrip.innerHTML = `
<div class="mm-kpi-card" onclick="switchView('history')">
${_ordersAlertBadge > 0 ? `<span class="mm-kpi-badge">${_ordersAlertBadge}</span>` : ''}
<div class="mm-kpi-top">
<span class="mm-kpi-label">Orders &amp; Receiving</span>
<span class="mm-kpi-dot" style="background:${_ordersAlertBadge > 0 ? 'var(--red-zone)' : 'var(--green-zone)'};"></span>
</div>
<div class="mm-kpi-value">${requestedOrders.length} Pending</div>
<div class="mm-kpi-sub">${_partialOrdersCnt > 0 ? `<span style="color:var(--red-zone); font-weight:700;">${_partialOrdersCnt} Missing</span> · ` : ''}${confirmedOrders.length} Ordered</div>
</div>

<div class="mm-kpi-card" onclick="switchView('stock-trends')">
<div class="mm-kpi-top">
<span class="mm-kpi-label">Kitchen Prep &amp; Count</span>
<span class="mm-kpi-dot" style="background:${(_oscarSt.oscarScheduledToday && _oscarSt.isPastShiftEnd && !_oscarSt.doneToday) ? 'var(--red-zone)' : (lowKitchenItems.length > 0 ? 'var(--amber-zone)' : 'var(--green-zone)')};"></span>
</div>
<div class="mm-kpi-value">${lowKitchenItems.length} / ${proteins.length}</div>
<div class="mm-kpi-sub">${!_oscarSt.doneToday ? 'Oscar count pending' : 'Count done today'}${cookingCnt > 0 ? ` · ${cookingCnt} cooking` : ''}</div>
</div>

<div class="mm-kpi-card" onclick="openMarginIntelView('alerts')">
<div class="mm-kpi-top">
<span class="mm-kpi-label">Price &amp; Margin Alerts</span>
<span class="mm-kpi-dot" style="background:${_priceAlertTotal > 0 ? 'var(--red-zone)' : (_lowMarginCnt > 0 ? 'var(--amber-zone)' : 'var(--green-zone)')};"></span>
</div>
<div class="mm-kpi-value">${_priceAlertTotal > 0 ? _priceAlertTotal + ' Flagged' : 'Healthy'}</div>
<div class="mm-kpi-sub">${_recentJumps.length > 0 ? `${_recentJumps.length} vendor spike${_recentJumps.length === 1 ? '' : 's'} (>5%)` : `${_lowMarginCnt} low margin`}</div>
</div>

<div class="mm-kpi-card" onclick="${_expiredCnt > 0 || _expReqCnt > 0 ? "switchView('expiration')" : "switchView('waste-log')"}">
${(_expiredCnt + _expReqCnt) > 0 ? `<span class="mm-kpi-badge">${_expiredCnt + _expReqCnt}</span>` : ''}
<div class="mm-kpi-top">
<span class="mm-kpi-label">Expiry &amp; Waste (7d)</span>
<span class="mm-kpi-dot" style="background:${_expiredCnt > 0 ? 'var(--red-zone)' : ((_expReqCnt > 0 || _weekWasteDollars > 0) ? 'var(--amber-zone)' : 'var(--green-zone)')};"></span>
</div>
<div class="mm-kpi-value">${_expiredCnt > 0 ? (_expiredCnt + ' Expired') : ('$' + _weekWasteDollars.toFixed(0))}</div>
<div class="mm-kpi-sub">${_expiredCnt > 0 ? ('7d Waste: $' + _weekWasteDollars.toFixed(0)) : (_weekWasteEntries.length + ' waste logged')}${_expReqCnt > 0 ? (' · ' + _expReqCnt + ' disc req') : ''}</div>
</div>

<div class="mm-kpi-card" onclick="switchView('checklist-history')">
<div class="mm-kpi-top">
<span class="mm-kpi-label">Team &amp; Checklists</span>
<span class="mm-kpi-dot" style="background:${completedChkCount < totalChkCount ? 'var(--amber-zone)' : 'var(--green-zone)'};"></span>
</div>
<div class="mm-kpi-value">${completedChkCount} / ${totalChkCount} Done</div>
<div class="mm-kpi-sub">K: ${kDailyDone}/${kitchenDailyMods.length} · C: ${cDailyDone}/${cashierDailyMods.length}${_openIdeasCnt > 0 ? (' · ' + _openIdeasCnt + ' ideas') : ''}</div>
</div>

<div class="mm-kpi-card" onclick="switchView('cashout')">
${(pendingCO + _coinReqsCnt) > 0 ? `<span class="mm-kpi-badge" style="background:var(--amber-zone);">${pendingCO}</span>` : ''}
<div class="mm-kpi-top">
<span class="mm-kpi-label">Cash-Outs &amp; Safe</span>
<span class="mm-kpi-dot" style="background:${pendingCO > 0 || _coinReqsCnt > 0 ? 'var(--amber-zone)' : 'var(--green-zone)'};"></span>
</div>
<div class="mm-kpi-value">${pendingCO > 0 ? pendingCO + ' Pending' : 'Verified'}</div>
<div class="mm-kpi-sub">Safe: $${unbankedSum.toFixed(0)}${_coinReqsCnt > 0 ? (' · ' + _coinReqsCnt + ' coin req') : ''}</div>
</div>
`;
}
const navHistEl = document.getElementById('nav-history');
const railHistEl = document.getElementById('rail-history');
[navHistEl, railHistEl].forEach(el => {
if (!el) return;
el.style.position = 'relative';
let b = el.querySelector('.orders-unread-badge');
if (requestedOrders.length > 0) {
if (!b) {
b = document.createElement('span');
b.className = 'orders-unread-badge';
b.style.cssText = 'position:absolute; top:4px; right:6px; min-width:18px; height:18px; padding:0 5px; border-radius:999px; background:#EF4444; color:#FFFFFF; font-size:10px; font-weight:900; display:inline-flex; align-items:center; justify-content:center; box-shadow:0 2px 6px rgba(239,68,68,0.5);';
el.appendChild(b);
}
b.textContent = String(requestedOrders.length);
} else if (b) {
b.remove();
}
});
const navExpEl = document.getElementById('nav-expiration');
if (navExpEl) {
navExpEl.style.position = 'relative';
let eb = navExpEl.querySelector('.orders-unread-badge');
const _navExpStats = (typeof getExpirationStats === 'function') ? getExpirationStats() : { expiredCount: 0, requestsCount: 0 };
const expBadgeCnt = Number(_navExpStats.expiredCount || 0) + Number(_navExpStats.requestsCount || 0);
if (expBadgeCnt > 0) {
if (!eb) {
eb = document.createElement('span');
eb.className = 'orders-unread-badge';
eb.style.cssText = 'position:absolute; top:4px; right:6px; min-width:18px; height:18px; padding:0 5px; border-radius:999px; background:#EF4444; color:#FFFFFF; font-size:10px; font-weight:900; display:inline-flex; align-items:center; justify-content:center; box-shadow:0 2px 6px rgba(239,68,68,0.5);';
navExpEl.appendChild(eb);
}
eb.textContent = String(expBadgeCnt);
} else if (eb) {
eb.remove();
}
}
if (typeof syncSidebarGroupNotificationBadges === 'function') syncSidebarGroupNotificationBadges();
const ordersFeedEl = document.getElementById('admin-incoming-orders-feed');
if (ordersFeedEl) {
if (!window.missingReRequestQueue) window.missingReRequestQueue = {};
const feedOrderEntries = (sessionHistory || [])
.map((s, idx) => ({ s, idx }))
.filter(({ s }) => s && s.items && Object.keys(s.items).length > 0 && (s.orderStatus || 'requested') !== 'synced');
if (feedOrderEntries.length === 0) {
ordersFeedEl.innerHTML = `
<div style="font-size:12.5px; color:var(--text-muted); padding:10px; background:var(--bg-dark); border-radius:10px; border:1px solid var(--card-border);">
No pending or active orders right now. Daily chef stock counts are tracked separately under Stock Trends &amp; Chef Stock Takes.
</div>
`;
} else {
const activeEntries = feedOrderEntries.filter(({ s }) => {
const st = s.orderStatus || 'requested';
return st !== 'received' && st !== 'cancelled';
});
const deliveredEntries = feedOrderEntries.filter(({ s }) => {
const st = s.orderStatus || 'requested';
return st === 'received' || st === 'cancelled';
});

const renderActiveFeedCard = ({ s, idx }) => {
const st = s.orderStatus || 'requested';
const vSum = typeof getSessionVendorSummary === 'function' ? getSessionVendorSummary(s) : { pendingVendors: [], sentVendors: [] };
const itemKeys = Object.keys(s.items || {});
const waitDays = typeof getOrderWaitingDays === 'function' ? getOrderWaitingDays(s) : 0;
const isOverdue = itemKeys.length > 0 && (st === 'ordered' || st === 'partial') && waitDays >= (Number(overdueAlertDays) || 2);
const missingKeys = itemKeys.filter(k => {
const it = s.items[k];
return (st === 'partial' || s.receivingAttempted || it.missingAfterDelivery) && ((it.receivedQty || 0) < it.qty);
});
const receivedKeys = itemKeys.filter(k => (s.items[k].receivedQty || 0) >= s.items[k].qty);
const pendingKeys = itemKeys.filter(k => (s.items[k].receivedQty || 0) < s.items[k].qty);
const missingCount = missingKeys.length;
const daysSinceLabel = waitDays === 0 ? 'Today' : `${waitDays}d ago`;
let statusDotColor = 'var(--text-muted)';
let statusLabel = 'Requested';
let statusIsUrgent = false;
if (st === 'partial') {
statusDotColor = '#EB4C4B';
statusLabel = `${missingCount} Missing · ${daysSinceLabel}${isOverdue ? ' · Overdue' : ''}`;
statusIsUrgent = true;
} else if (st === 'ordered') {
statusDotColor = isOverdue ? '#EB4C4B' : 'var(--brand-teal)';
statusLabel = `Ordered · ${daysSinceLabel}${isOverdue ? ' · Overdue' : ''}`;
statusIsUrgent = isOverdue;
} else if (st === 'partial_ordered') {
statusDotColor = 'var(--brand-teal)';
statusLabel = `Part Ordered · ${daysSinceLabel}`;
} else {
statusDotColor = 'var(--amber-zone)';
statusLabel = `Requested · ${daysSinceLabel}`;
}
const topStatusHtml = `<span class="sombreros-status-pill${statusIsUrgent ? ' is-urgent' : ''}"><span class="sombreros-status-dot" style="background:${statusDotColor};"></span>${statusLabel}</span>`;
const summaryItemsHtml = pendingKeys.map(k => {
const it = s.items[k];
const recDone = it.receivedQty || 0;
const escK = k.replace(/'/g, "\\'");
const reqKey = `${idx}__${k}`;
const isQueuedReReq = Boolean(window.missingReRequestQueue[reqKey]);
const itemOrdered = (st === 'ordered' || it.itemStatus === 'ordered' || it.itemStatus === 'self_buy' || (vSum.sentVendors || []).includes(classifyDistributorForItem(k, s.type || '')));
if (st === 'partial' || s.receivingAttempted || it.missingAfterDelivery) {
const missNote = recDone > 0 ? `${recDone}/${it.qty} rec` : `0/${it.qty}`;
return `<span class="sombreros-order-item-chip is-missing"><span class="sombreros-item-dot" style="background:#EB4C4B;"></span><span>${tItem(k)}</span><span class="sombreros-item-meta">(${missNote})</span><button type="button" onclick="toggleMissingReRequest(${idx}, '${escK}')" class="sombreros-mini-icon-btn${isQueuedReReq ? ' is-selected' : ''}" title="Queue item for vendor re-request">${isQueuedReReq ? '✓' : '+'}</button></span>`;
}
if (itemOrdered) {
return `<span class="sombreros-order-item-chip"><span class="sombreros-item-dot" style="background:var(--brand-teal);"></span><span>${tItem(k)}</span><span class="sombreros-item-meta">${it.qty} ${it.unit}</span></span>`;
}
const _dInfo = (typeof getRecentThreeDayDuplicateInfo === 'function') ? getRecentThreeDayDuplicateInfo().dupMap[normalizeOrderItemKeyForDup(k)] : null;
const dupBadge = (_dInfo && _dInfo.orderCount >= 2 && st !== 'cancelled')
? `<span title="Ordered ${_dInfo.orderCount}× within 3 days" class="sombreros-item-meta" style="color:var(--amber-zone); font-weight:700;">${_dInfo.orderCount}×</span>`
: '';
return `<span class="sombreros-order-item-chip"><span class="sombreros-item-dot" style="background:var(--amber-zone);"></span><span>${tItem(k)}</span><span class="sombreros-item-meta">${it.qty} ${it.unit}</span>${dupBadge}</span>`;
}).join('');
const recToggleId = `ord-rec-drawer-${idx}`;
const receivedCompactHtml = receivedKeys.length > 0
? `<div style="margin-bottom:8px;">
<button type="button" onclick="const el=document.getElementById('${recToggleId}'); if(el){ el.style.display=el.style.display==='none'?'flex':'none'; }" class="sombreros-quiet-toggle">✓ ${receivedKeys.length} item${receivedKeys.length === 1 ? '' : 's'} already received ▾</button>
<div id="${recToggleId}" style="display:none; flex-wrap:wrap; gap:6px; margin-top:6px;">${receivedKeys.map(k => `<span class="sombreros-order-item-chip is-received">✓ ${tItem(k)} <span class="sombreros-item-meta">${s.items[k].qty} ${s.items[k].unit}</span></span>`).join('')}</div>
</div>`
: '';
const selectedReReqCount = missingKeys.filter(k => Boolean(window.missingReRequestQueue[`${idx}__${k}`])).length;
return `
<div class="sombreros-order-card">
<div class="sombreros-order-card-head">
<div style="min-width:0;">
<span class="sombreros-order-title">${s.type || 'Order'} #${idx + 1}</span>
<span class="sombreros-order-byline">by ${s.staff || 'Staff'} · ${typeof formatSessionDateAndTime === 'function' ? formatSessionDateAndTime(s) : (s.dateKey ? s.dateKey + ', ' + (s.time || '') : (s.time || ''))}</span>
</div>
${topStatusHtml}
</div>
${pendingKeys.length > 0 ? `<div class="sombreros-order-items-wrap">${summaryItemsHtml}</div>` : ''}
${receivedCompactHtml}
${s.notes ? `<div class="sombreros-order-note"><strong>Note:</strong> ${s.notes}</div>` : ''}
<div class="sombreros-order-actions">
<button type="button" onclick="openSessionOrderReceivingModal(${idx})" class="sombreros-btn-solid-sm">Receive Delivery</button>
${(st === 'requested' || st === 'partial_ordered') ? `<button type="button" onclick="markSessionOrderAsOrdered(${idx})" class="sombreros-btn-outline-sm">Mark Ordered</button>` : ''}
${missingCount > 0 ? `<button type="button" onclick="reRequestMissingFromSession(${idx})" class="sombreros-btn-danger-sm">Re-request Missing (${selectedReReqCount > 0 ? selectedReReqCount : missingCount})</button>` : ''}
<button type="button" class="sombreros-btn-link-sm" onclick="openHistoryDistributorDraftsModal(${idx})">Vendor Emails</button>
</div>
</div>
`;
};

const recentActionEntries = activeEntries.filter(({ s }) => {
const st = s.orderStatus || 'requested';
const waitDays = typeof getOrderWaitingDays === 'function' ? getOrderWaitingDays(s) : 0;
return waitDays < 7 && st !== 'ordered';
});
const recentOrderedEntries = activeEntries.filter(({ s }) => {
const st = s.orderStatus || 'requested';
const waitDays = typeof getOrderWaitingDays === 'function' ? getOrderWaitingDays(s) : 0;
return waitDays < 7 && st === 'ordered';
});
const olderActiveEntries = activeEntries.filter(({ s }) => {
const waitDays = typeof getOrderWaitingDays === 'function' ? getOrderWaitingDays(s) : 0;
return waitDays >= 7;
});
const orderedDrawerHtml = recentOrderedEntries.length > 0
? `<details class="sombreros-order-drawer" style="margin-top:8px;">
<summary class="sombreros-order-drawer-btn" style="list-style:none;">
<span>Ordered · Awaiting Delivery (${recentOrderedEntries.length})</span>
<span style="font-size:11px;">▾</span>
</summary>
<div style="margin-top:8px;">
${recentOrderedEntries.slice().reverse().map(({ s, idx }) => {
const dtStr = typeof formatSessionDateAndTime === 'function' ? formatSessionDateAndTime(s) : (s.time || '');
const sumItems = Object.keys(s.items || {}).map(k => `${tItem(k)} (${s.items[k].qty})`).join(', ');
return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:7px 2px; border-bottom:1px solid var(--separator-color); font-size:12px;">
<div style="min-width:0; flex:1;">
<strong style="color:var(--text-main);">${s.type || 'Order'} #${idx + 1}</strong>
<span style="color:var(--text-muted); font-size:11px; margin-left:6px;">${dtStr} · ${s.staff || 'Staff'}</span>
<div style="font-size:11px; color:var(--text-secondary); margin-top:2px;">${sumItems}</div>
</div>
<button type="button" onclick="openSessionOrderReceivingModal(${idx})" class="sombreros-btn-outline-sm" style="padding:4px 10px; font-size:11px;">+ Receive</button>
</div>`;
}).join('')}
</div>
</details>`
: '';
const olderDrawerOpen = Boolean((window._dashOpenDrawerMap || {})['dash-older-active-orders-body']);
const olderActiveDrawerHtml = olderActiveEntries.length > 0
? `<div class="sombreros-order-drawer">
<button type="button" onclick="window._dashOpenDrawerMap=window._dashOpenDrawerMap||{}; const b=document.getElementById('dash-older-active-orders-body'); const c=document.getElementById('dash-older-active-orders-chev'); if(b){ const open=b.style.display==='none'; b.style.display=open?'block':'none'; window._dashOpenDrawerMap['dash-older-active-orders-body']=open; if(c) c.innerText=open?'▲':'▾'; }" class="sombreros-order-drawer-btn">
<span>Older / Overdue Orders (${olderActiveEntries.length}) · 7+ days old</span>
<span id="dash-older-active-orders-chev">${olderDrawerOpen ? '▲' : '▾'}</span>
</button>
<div id="dash-older-active-orders-body" style="display:${olderDrawerOpen ? 'block' : 'none'}; margin-top:10px;">
${[...olderActiveEntries].reverse().map(renderActiveFeedCard).join('')}
</div>
</div>`
: '';
const activeHtml = activeEntries.length > 0
? `${recentActionEntries.length > 0 ? [...recentActionEntries].reverse().map(renderActiveFeedCard).join('') : `<div style="font-size:12.5px; color:var(--text-secondary); padding:10px 12px; background:var(--bg-layer-2); border-radius:10px; margin-bottom:8px;">No pending requests waiting to be ordered right now.</div>`}${orderedDrawerHtml}${olderActiveDrawerHtml}`
: `<div style="font-size:12.5px; color:var(--text-secondary); padding:10px 12px; background:var(--bg-layer-2); border-radius:10px; border:1px solid var(--card-border); margin-bottom:8px;">✓ All recent orders have been delivered.</div>`;

let deliveredCollapsedHtml = '';
if (deliveredEntries.length > 0) {
if (!window._dashOpenDrawerMap) window._dashOpenDrawerMap = {};
const dashWrapOpen = Boolean(window._dashOpenDrawerMap['dash-delivered-orders-body']);
const delRows = [...deliveredEntries].reverse().map(({ s, idx }) => {
const keys = Object.keys(s.items || {});
const detId = 'dash-del-det-' + idx;
const isRowOpen = Boolean(window._dashOpenDrawerMap[detId]);
const isCanc = (s.orderStatus || '') === 'cancelled';
const itemsSummary = keys.map(k => `${tItem(k)} (${s.items[k].qty} ${s.items[k].unit || ''})`).join(', ');
return `<div style="border-top:1px solid var(--separator-color); padding:7px 2px;">
<div onclick="window._dashOpenDrawerMap=window._dashOpenDrawerMap||{}; const d=document.getElementById('${detId}'); if(d){ const o=d.style.display==='none'; d.style.display=o?'block':'none'; window._dashOpenDrawerMap['${detId}']=o; }" style="display:flex; justify-content:space-between; align-items:center; gap:8px; cursor:pointer; font-size:11.5px;">
<span style="color:var(--text-secondary); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"><span style="color:${isCanc ? 'var(--red-zone)' : 'var(--green-zone)'}; font-weight:800;">${isCanc ? '✕' : '✓'}</span> <strong>#${idx + 1}</strong> ${s.type || 'Order'} · ${s.staff || 'Staff'} · ${keys.length} item${keys.length === 1 ? '' : 's'}</span>
<span style="font-size:10.5px; color:var(--text-muted); flex-shrink:0;">${typeof formatSessionDateAndTime === 'function' ? formatSessionDateAndTime(s) : (s.time || '')} ▾</span>
</div>
<div id="${detId}" style="display:${isRowOpen ? 'block' : 'none'}; margin-top:5px; padding:6px 8px; background:var(--bg-layer-2); border-radius:7px; font-size:11px; color:var(--text-muted); line-height:1.45;">
<div>${itemsSummary}</div>
${s.notes ? `<div style="margin-top:3px;"><strong>Note:</strong> ${s.notes}</div>` : ''}
<div style="margin-top:5px;"><button type="button" class="govuk-btn-quiet-link" onclick="openHistoryDistributorDraftsModal(${idx})" style="font-size:10.5px;">View Vendor Emails</button></div>
</div>
</div>`;
}).join('');

deliveredCollapsedHtml = `<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-left:3px solid var(--green-zone); border-radius:10px; padding:8px 11px; margin-top:4px;">
<button type="button" onclick="window._dashOpenDrawerMap=window._dashOpenDrawerMap||{}; const b=document.getElementById('dash-delivered-orders-body'); const c=document.getElementById('dash-delivered-orders-chev'); if(b){ const open=b.style.display==='none'; b.style.display=open?'block':'none'; window._dashOpenDrawerMap['dash-delivered-orders-body']=open; if(c) c.innerText=open?'▲':'▾'; }" style="width:100%; background:none; border:none; padding:0; display:flex; justify-content:space-between; align-items:center; cursor:pointer; color:var(--text-secondary); font-size:11.5px; font-weight:800;">
<span><span style="color:var(--green-zone);">✓</span> Delivered &amp; Previous Orders (${deliveredEntries.length}) — ${dashWrapOpen ? 'Expanded' : 'Minimized'}</span>
<span id="dash-delivered-orders-chev">${dashWrapOpen ? '▲' : '▾'}</span>
</button>
<div id="dash-delivered-orders-body" style="display:${dashWrapOpen ? 'block' : 'none'}; margin-top:6px;">${delRows}</div>
</div>`;
}

ordersFeedEl.innerHTML = activeHtml + deliveredCollapsedHtml;
}
}
const chkGridEl = document.getElementById('admin-checklists-status-grid');
if (chkGridEl) {
const cashierDaily = trainingModules.filter(m => ['caja_morning', 'caja_midday', 'caja_evening'].includes(m.category));
const kitchenDaily = trainingModules.filter(m => m.category === 'kitchen_daily');
const cashierWeekly = trainingModules.filter(m => m.category === 'caja_weekly');
const kitchenWeekly = trainingModules.filter(m => m.category === 'kitchen_weekly');
const renderLiveDocketTicket = (mod, isWeekly) => {
const sections = parseChecklistSections(mod);
const total = sections.reduce((acc, s) => acc + s.total, 0);
const done = sections.reduce((acc, s) => acc + s.completed, 0);
const sub = completedChecklistsToday[mod.id];
const pct = total > 0 ? Math.round((done / total) * 100) : 0;
const statusCol = sub ? 'var(--green-zone)' : (done > 0 ? 'var(--amber-zone)' : (isWeekly ? '#94A3B8' : 'var(--text-muted)'));
const note = checklistNotesState[mod.id] || (sub && sub.notes) || '';
let shortTitle = mod.title
.replace(/^Cashier\s+/i, '')
.replace(/^Kitchen\s+/i, '')
.replace(/\s*\(Oscar\)$/i, '')
.trim();
const metaSub = sub
? `${sub.staff} · ${sub.time}`
: (done > 0 ? `In progress · ${done}/${total}` : (isWeekly ? 'Weekly (Mon–Sun)' : 'Not started'));
const docketBody = buildLiveModuleMiniDocketBodyHTML(mod, sections, note, isWeekly);
return `
<div class="chk-docket-ticket" style="border-left:3.5px solid ${statusCol};">
<button type="button" class="chk-docket-head" onclick="this.parentElement.classList.toggle('is-open')">
<div style="min-width:0; flex:1;">
<div style="font-size:12.5px; font-weight:800; color:var(--text-main); line-height:1.2;">${shortTitle}</div>
<div style="font-size:10.5px; color:var(--text-muted); margin-top:1px;">${metaSub}</div>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
<div style="text-align:right; font-variant-numeric:tabular-nums;">
<span style="font-size:11.5px; font-weight:900; color:${statusCol};">${sub ? '✓ ' + pct + '%' : done + '/' + total}</span>
${!sub && done > 0 ? `<span style="font-size:10px; color:var(--text-muted); margin-left:3px;">(${pct}%)</span>` : ''}
</div>
<span class="chk-docket-chev">▾</span>
</div>
</button>
<div class="chk-docket-body">
${docketBody}
</div>
</div>
`;
};
chkGridEl.innerHTML = `
<div style="display:flex; flex-direction:column; gap:2px;">
<div class="chk-docket-sec-title" style="color:var(--amber-zone);">
<span>Cashier Daily (FOH)</span>
<span style="font-size:10px; color:var(--text-muted); font-weight:600; text-transform:none;">Tap any ticket to inspect tasks</span>
</div>
${cashierDaily.map(m => renderLiveDocketTicket(m, false)).join('')}
<div class="chk-docket-sec-title" style="color:var(--brand-teal); padding-top:6px; border-top:1px solid var(--separator-color);">
<span>Kitchen Daily (BOH)</span>
</div>
${kitchenDaily.map(m => renderLiveDocketTicket(m, false)).join('')}
<div class="chk-docket-sec-title" style="color:#38BDF8; padding-top:6px; border-top:1px solid var(--separator-color);">
<span>Weekly Checklists (Mon–Sun)</span>
</div>
${[...cashierWeekly, ...kitchenWeekly].map(m => renderLiveDocketTicket(m, true)).join('')}
</div>
`;
}
const lowSupEl = document.getElementById('admin-low-supplies-list');
if (lowSupEl) {
if (!window.dashboardSupplyQuickQueue) {
window.dashboardSupplyQuickQueue = { 'foh-single': {}, 'boh-single': {} };
}
if (!window.dashboardFollowUpQueue) {
window.dashboardFollowUpQueue = { 'foh-single': {}, 'boh-single': {} };
}
const formatElapsedSince = (ts, fallbackDate) => {
if (!ts) return fallbackDate || 'earlier';
const mins = Math.max(1, Math.round((Date.now() - ts) / 60000));
if (mins < 60) return `${mins}m ago`;
const hrs = Math.floor(mins / 60);
const remM = mins % 60;
if (hrs < 24) return remM > 0 ? `${hrs}h ${remM}m ago` : `${hrs}h ago`;
const days = Math.floor(hrs / 24);
return `${days}d ago`;
};
const renderDeptBlock = (deptKey, deptTitle, accentCol, lowItems) => {
const unordered = [];
const requested = [];
const ordered = [];
lowItems.forEach(it => {
const ord = singleUseOrderedTracker[it.name] || recentlyOrderedItems[it.name];
if (!ord) {
unordered.push(it);
} else if ((ord.status || 'requested') === 'ordered') {
ordered.push({ it, ord });
} else {
requested.push({ it, ord });
}
});
const qCount = Object.keys(window.dashboardSupplyQuickQueue[deptKey] || {}).length;
const fuCount = Object.keys(window.dashboardFollowUpQueue[deptKey] || {}).length;
let out = `<div style="font-size:11px; font-weight:900; color:${accentCol}; text-transform:uppercase; letter-spacing:0.06em; margin:8px 0 4px 0; padding-bottom:4px; border-bottom:1px solid var(--card-border);">${deptTitle}</div>`;
if (lowItems.length === 0) {
return out + `<div style="font-size:11.5px; color:var(--green-zone); padding:4px 0 8px 0;">✓ All supplies above Par</div>`;
}
if (unordered.length > 0) {
out += unordered.map(it => {
const cUnit = it.countUnit || it.unit;
const oUnit = it.orderUnit || it.unit;
const escName = it.name.replace(/'/g, "\\'");
const queuedQty = window.dashboardSupplyQuickQueue[deptKey] && window.dashboardSupplyQuickQueue[deptKey][it.name]
? window.dashboardSupplyQuickQueue[deptKey][it.name].qty
: 0;
return `
<div style="display:flex; justify-content:space-between; align-items:center; padding:6px 0; border-bottom:1px solid var(--separator-color); font-size:12px; gap:6px;">
<div style="min-width:0; flex:1;">
<span style="font-weight:600; color:var(--text-main);">${tItem(it.name)}</span>
<span style="font-size:10.5px; color:var(--text-muted); margin-left:4px;">(${formatSupplyQty(it.stock, it)} / Par ${formatSupplyQty(it.par, it)} ${cUnit})</span>
</div>
<button type="button" onclick="toggleDashboardSupplyQueue('${deptKey}', '${escName}')" title="Add ${it.defaultOrderQty || 1} ${oUnit} to email order" style="background:${queuedQty > 0 ? 'rgba(16,185,129,0.2)' : 'var(--bg-layer-2)'}; border:1px solid ${queuedQty > 0 ? 'var(--green-zone)' : 'var(--card-border)'}; color:${queuedQty > 0 ? 'var(--green-zone)' : 'var(--text-main)'}; min-width:28px; height:26px; padding:0 7px; border-radius:7px; font-size:12px; font-weight:900; cursor:pointer; flex-shrink:0;">${queuedQty > 0 ? '✓ ' + queuedQty : '+'}</button>
</div>
`;
}).join('');
out += `
<button type="button" onclick="sendDashboardCategorySupplyOrder('${deptKey}')" style="margin-top:7px; margin-bottom:10px; width:100%; background:#FFFFFF; color:#0F172A; border:1.5px solid #CBD5E1; padding:8px 12px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer; box-shadow:0 2px 5px rgba(0,0,0,0.12);">
                ✉ Send ${deptKey === 'foh-single' ? 'FOH' : 'BOH'} Email ${qCount > 0 ? '(' + qCount + ' selected)' : '(All ' + unordered.length + ' low)'}
</button>
`;
}
if (requested.length > 0) {
out += `<div style="font-size:10px; font-weight:800; color:var(--amber-zone); text-transform:uppercase; margin:6px 0 3px 0;">Requested — Not Ordered Yet (${requested.length})</div>`;
out += requested.map(({ it, ord }) => {
const escName = it.name.replace(/'/g, "\\'");
const isFuSelected = Boolean(window.dashboardFollowUpQueue[deptKey] && window.dashboardFollowUpQueue[deptKey][it.name]);
const whenLbl = formatElapsedSince(ord.requestedAt, ord.date || ord.time);
return `
<div style="display:flex; justify-content:space-between; align-items:center; padding:6px 0; border-bottom:1px solid var(--separator-color); font-size:12px; gap:6px;">
<div style="min-width:0; flex:1;">
<span style="color:var(--amber-zone); font-size:10px; margin-right:4px;">●</span>
<span style="font-weight:600; color:var(--text-main);">${tItem(it.name)}</span>
<span style="font-size:10px; color:var(--text-muted); margin-left:4px;">(${whenLbl})</span>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
<span style="font-size:10px; font-weight:800; color:var(--amber-zone);">REQUESTED</span>
<button type="button" onclick="toggleDashboardFollowUpQueue('${deptKey}', '${escName}')" title="Select for follow-up email" style="background:${isFuSelected ? 'rgba(245,158,11,0.2)' : 'var(--bg-layer-2)'}; border:1px solid ${isFuSelected ? 'var(--amber-zone)' : 'var(--card-border)'}; color:${isFuSelected ? 'var(--amber-zone)' : 'var(--text-main)'}; min-width:26px; height:24px; padding:0 6px; border-radius:6px; font-size:11px; font-weight:900; cursor:pointer;">${isFuSelected ? '✓' : '+'}</button>
</div>
</div>
`;
}).join('');
out += `
<button type="button" onclick="sendDashboardFollowUpEmail('${deptKey}')" style="margin-top:4px; margin-bottom:10px; width:100%; background:#FFFFFF; color:#0F172A; border:1.5px solid var(--amber-zone); padding:7px 12px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer;">
                ✉ Follow-Up Email ${fuCount > 0 ? '(' + fuCount + ' selected)' : '(All ' + requested.length + ' requested)'}
</button>
`;
}
if (ordered.length > 0) {
out += `<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:8px 0 3px 0;">Ordered with Supplier (${ordered.length})</div>`;
out += ordered.map(({ it, ord }) => `
<div style="display:flex; justify-content:space-between; align-items:center; padding:5px 0; border-bottom:1px solid var(--separator-color); font-size:12px; gap:6px;">
<div style="min-width:0; flex:1;">
<span style="color:#38BDF8; font-size:10px; margin-right:4px;">●</span>
<span style="font-weight:600; color:var(--text-main);">${tItem(it.name)}</span>
</div>
<span style="font-size:10px; font-weight:800; color:#38BDF8;">ORDERED</span>
</div>
            `).join('');
}
return out;
};
const partialEntries = Object.entries(singleUseOrderedTracker || {}).filter(([k, v]) => v && String(v.date || '').toLowerCase().includes('partial'));
let htmlParts = '';
if (partialEntries.length > 0) {
htmlParts += `
<div style="background:rgba(245,158,11,0.10); border:1px solid var(--amber-zone); border-radius:8px; padding:8px 10px; margin-bottom:10px;">
<div style="font-size:10.5px; font-weight:800; color:var(--amber-zone); text-transform:uppercase; margin-bottom:4px;">Partial Deliveries Pending (${partialEntries.length})</div>
${partialEntries.map(([name, info]) => {
const esc = name.replace(/'/g, "\\'");
return `
<div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px; padding:3px 0; gap:6px;">
<span><strong>${tItem(name)}</strong> • ${info.qty} left (${info.date})</span>
<button type="button" onclick="dismissPartialDelivery('${esc}')" style="background:none; border:1px solid var(--amber-zone); color:var(--amber-zone); font-size:10px; font-weight:800; padding:1px 6px; border-radius:5px; cursor:pointer;">Dismiss ✕</button>
</div>
`;
}).join('')}
</div>
`;
}
htmlParts += renderDeptBlock('foh-single', 'Front of House (FOH)', 'var(--brand-teal)', lowFohSupplies);
htmlParts += renderDeptBlock('boh-single', 'Back of House (BOH)', 'var(--brand-red)', lowBohSupplies);
lowSupEl.innerHTML = htmlParts;
if (window._lowSuppliesModalOpen) {
const modalEd = document.getElementById('modal-editor-container');
const modalEl = document.getElementById('custom-modal');
if (modalEd && modalEl && modalEl.style.display === 'flex') {
modalEd.innerHTML = htmlParts;
} else {
window._lowSuppliesModalOpen = false;
}
}
}
const reqFbEl = document.getElementById('admin-requests-and-feedback-summary');
if (reqFbEl) {
const reqRows = (managerDailyRequests || []).map((r, idx) => `
<div style="font-size:11.5px; padding:4px 0; border-bottom:1px solid var(--separator-color); display:flex; justify-content:space-between; align-items:center; gap:6px;">
<span style="flex:1; ${r.doneBy ? 'text-decoration:line-through; color:var(--text-muted);' : ''}">${r.textEn}</span>
<div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
<strong style="font-size:10.5px; color:${r.doneBy ? 'var(--green-zone)' : 'var(--amber-zone)'}; white-space:nowrap;">${r.doneBy ? '✓ ' + r.doneBy : 'Pending'}</strong>
<button type="button" onclick="editManagerDailyRequest(${idx});" style="background:none; border:none; color:var(--brand-teal); font-size:12px; cursor:pointer; padding:1px 3px;" title="Edit">✎</button>
<button type="button" onclick="removeManagerDailyRequest(${idx});" style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.35); border-radius:5px; color:var(--red-zone); font-size:11px; font-weight:900; cursor:pointer; padding:1px 6px;" title="Delete">✕</button>
</div>
</div>
        `).join('');
const openIdeas = (teamFeedbackItems || []).filter(f => !f.resolved).length;
reqFbEl.innerHTML = `
<div style="margin-bottom:8px;">${reqRows || '<div style="font-size:11.5px; color:var(--text-muted);">No manager requests posted today.</div>'}</div>
<div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px; padding-top:4px;">
<span style="color:var(--text-muted);">Open Team Bottleneck Suggestions: <strong>${openIdeas}</strong></span>
<button type="button" onclick="promptAddManagerDailyRequest()" style="background:var(--bg-layer-2); border:1px solid var(--brand-red); color:var(--brand-red); padding:3px 8px; border-radius:6px; font-size:10.5px; font-weight:800; cursor:pointer;">+ Post Daily Request</button>
</div>
`;
}
}
const _origRenderHomeDashboard = renderHomeDashboard;
renderHomeDashboard = function() {
_origRenderHomeDashboard();
renderAdminCommandCenter();
};
const _origRenderSettingsView = renderSettingsView;
renderSettingsView = function() {
_origRenderSettingsView();
let catBox = document.getElementById('settings-comprehensive-catalogs-box');
const settingsView = document.getElementById('view-settings');
if (!catBox && settingsView) {
catBox = document.createElement('div');
catBox.id = 'settings-comprehensive-catalogs-box';
settingsView.appendChild(catBox);
}
if (!catBox) return;
const renderDeptSettingsRows = (deptKey, title) => {
const list = departmentCatalogs[deptKey] || [];
return `
<div class="section-title" style="margin-top:24px;">${title}</div>
<div class="history-card" style="padding:12px;">
${list.map((it, idx) => `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 4px; border-bottom:1px solid var(--separator-color);">
<div style="flex:1; min-width:160px;">
<div style="font-size:13px; font-weight:700; color:var(--text-main);">${tItem(it.name)}</div>
<div style="font-size:10.5px; color:var(--text-muted);">Unit: ${it.unit} • Current Stock: ${it.stock}</div>
</div>
<div style="display:flex; align-items:center; gap:8px;">
<label style="font-size:10.5px; color:var(--text-muted);">Par:</label>
<input type="number" min="0" value="${it.par}" class="settings-input" style="width:54px; padding:4px;" onchange="departmentCatalogs['${deptKey}'][${idx}].par = Number(this.value)||0; saveSombrerosState();">
<label style="font-size:10.5px; color:var(--text-muted);">Order Qty:</label>
<input type="number" min="1" value="${it.defaultOrderQty}" class="settings-input" style="width:54px; padding:4px;" onchange="departmentCatalogs['${deptKey}'][${idx}].defaultOrderQty = Number(this.value)||1; saveSombrerosState();">
</div>
</div>
            `).join('')}
</div>
`;
};
catBox.innerHTML =
renderDeptSettingsRows('foh-single', 'FOH Store Supplies — Par & Default Order Quantities') +
renderDeptSettingsRows('boh-single', 'BOH Kitchen Containers — Par & Default Order Quantities') +
`<div style="height: 80px;"></div>`;
};
let viewHistoryStack = ['home'];
let currentActiveViewName = 'home';
let trainingModeEnabled = false;
let trainingModeBackupState = null;
function injectV69StylesAndChrome() {
if (document.getElementById('v69-injected-styles')) return;
const styleEl = document.createElement('style');
styleEl.id = 'v69-injected-styles';
styleEl.textContent = `
        .training-mode-frame {
          display: none;
          position: fixed;
          inset: 0;
          pointer-events: none;
          z-index: 8800;
          border: 6px solid #FFFFFF;
          box-shadow: inset 0 0 0 2px #0F172A, 0 0 24px rgba(255, 255, 255, 0.45);
          border-radius: 4px;
        }
        body.training-mode-active .training-mode-frame {
          display: block;
        }
        .training-mode-pill-banner {
          position: fixed;
          top: 6px;
          left: 50%;
          transform: translateX(-50%);
          background: #FFFFFF;
          color: #0F172A;
          border: 2px solid #0F172A;
          padding: 3px 12px;
          border-radius: 999px;
          font-size: 10.5px;
          font-weight: 900;
          letter-spacing: 0.05em;
          text-transform: uppercase;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
          pointer-events: auto;
          cursor: pointer;
          z-index: 8801;
          white-space: nowrap;
        }
        .header-back-btn {
          display: none;
          align-items: center;
          gap: 4px;
          background: var(--card-bg);
          border: 1px solid var(--card-border);
          color: var(--text-main);
          padding: 5px 10px;
          border-radius: 8px;
          font-size: 11.5px;
          font-weight: 800;
          cursor: pointer;
          white-space: nowrap;
          flex-shrink: 0;
        }
        .header-back-btn:hover {
          border-color: var(--brand-red);
          color: var(--brand-red);
        }
        #chart-sub-liters {
          display: none !important;
        }
        @media (max-width: 640px) {
          #header-back-btn,
          #header-training-mode-btn {
            padding: 4px 5px !important;
            font-size: 9.5px !important;
            border-radius: 6px !important;
          }
        }
`;
document.head.appendChild(styleEl);
const frameOverlay = document.createElement('div');
frameOverlay.id = 'training-mode-frame-overlay';
frameOverlay.className = 'training-mode-frame';
frameOverlay.innerHTML = `
<div class="training-mode-pill-banner" onclick="toggleTrainingMode(false)" title="Tap to exit Training Mode">
          ● TRAINING MODE (PRACTICE ONLY — NOT SAVED) • Tap to Exit ✕
</div>
`;
document.body.prepend(frameOverlay);
const mainNav = document.getElementById('main-nav');
const hamburger = mainNav ? mainNav.querySelector('.hamburger') : null;
if (hamburger && !document.getElementById('header-back-btn')) {
const leftWrap = document.createElement('div');
leftWrap.style.display = 'flex';
leftWrap.style.alignItems = 'center';
leftWrap.style.gap = '6px';
hamburger.parentNode.insertBefore(leftWrap, hamburger);
leftWrap.appendChild(hamburger);
const backBtn = document.createElement('button');
backBtn.type = 'button';
backBtn.id = 'header-back-btn';
backBtn.className = 'header-back-btn';
backBtn.setAttribute('data-tip', 'Return to the previous screen');
backBtn.innerText = '← Back';
backBtn.onclick = goBackView;
leftWrap.appendChild(backBtn);
}
const studioLeft = document.querySelector('.studio-topbar-left');
if (studioLeft && !document.getElementById('studio-back-btn')) {
const sBackBtn = document.createElement('button');
sBackBtn.type = 'button';
sBackBtn.id = 'studio-back-btn';
sBackBtn.className = 'header-back-btn';
sBackBtn.setAttribute('data-tip', 'Return to the previous screen');
sBackBtn.innerText = '← Back';
sBackBtn.onclick = goBackView;
studioLeft.appendChild(sBackBtn);
}
// Training Mode button moved into top of burger menu (#menu-training-mode-btn)
document.querySelectorAll('.action-container .btn-secondary').forEach(btn => {
btn.onclick = goBackView;
});
if (i18nDict && i18nDict.en && i18nDict.es) {
i18nDict.en.home_live_stew_status = 'Live Kitchen Production';
i18nDict.es.home_live_stew_status = 'Producción de Cocina';
i18nDict.en.count_meats_header = 'Daily Count';
i18nDict.es.count_meats_header = 'Conteo Diario';
i18nDict.en.sauces_ref_title = 'House Sauces';
i18nDict.es.sauces_ref_title = 'Salsas de Casa';
i18nDict.en.training_header = 'SHIFT CHECKLISTS';
i18nDict.es.training_header = 'CHECKLISTS DE TURNO';
i18nDict.en.video_guides_header = 'VIDEO GUIDES';
i18nDict.es.video_guides_header = 'VIDEOS DE CAPACITACIÓN';
i18nDict.en.feedback_header = 'TEAM FEEDBACK';
i18nDict.es.feedback_header = 'BUZÓN DE MEJORAS';
i18nDict.en.feedback_add_title = 'New Suggestion';
i18nDict.es.feedback_add_title = 'Nueva Sugerencia';
i18nDict.en.feedback_list_title = 'Team Votes';
i18nDict.es.feedback_list_title = 'Votos del Equipo';
i18nDict.en.submitted_checklists_log = 'Submitted Checklists';
i18nDict.es.submitted_checklists_log = 'Checklists Enviados';
i18nDict.en.settings_triggers_title = 'Par Level Triggers';
i18nDict.es.settings_triggers_title = 'Niveles Mínimos (Par)';
}
const stewHeader = document.querySelector('[data-i18n="home_live_stew_status"]');
if (stewHeader) stewHeader.innerText = currentLang === 'es' ? 'Producción de Cocina' : 'Live Kitchen Production';
const tamHeader = document.getElementById('chart-sub-tamales');
if (tamHeader) tamHeader.innerText = 'Tamales';
[
'#view-review > p',
'#view-foh-veggies > div:first-child > p',
'#view-foh-single > div:first-child > p',
'#view-boh-single > div:first-child > p',
'#view-single-use-review > p',
'[data-i18n="training_sub"]',
'[data-i18n="video_guides_sub"]',
'[data-i18n="feedback_sub"]',
'[data-i18n="sauces_ref_sub"]'
].forEach(sel => {
document.querySelectorAll(sel).forEach(el => { el.style.display = 'none'; });
});
const titleReplacements = {
'Count Prepared Proteins, Beans, Rice & Tamales': 'Daily Count',
'Auto-Generated Meats & Dry Production Goods': 'Auto-Generated Meats & Dry Goods',
'Auto-Generated Veggies & Produce': 'Auto-Generated Produce',
'Sombreros Signature Salsa Bundles (Quick Add Produce)': 'Salsa Bundles',
'Kitchen Vegetables (Delivery Mon–Fri)': 'Vegetables',
'Kitchen Supplies & Dry Goods': 'Kitchen Supplies',
'Consolidated Kitchen Order': 'Order Review',
'Additional Supplier Notes & Delivery Day': 'Order Notes',
'CASHIER VEGGIE & FRIDGE ORDER': 'VEGGIE & FRIDGE ORDER',
'Cashier Order List': 'Order List',
'Cashier Notes': 'Notes',
'FOH STORE SUPPLIES': 'FOH STORE SUPPLIES',
'BOH KITCHEN SUPPLIES': 'BOH KITCHEN SUPPLIES',
'Single-Use Count & Restock Review': 'Restock Review',
'Auto-Recommended Restock Order': 'Restock Order',
'Add Any Extra Supplies to Order': 'Extra Supplies',
'Physical Stock Count Snapshot (POS Sync)': 'Stock Count',
'SHIFT TO-DO LISTS & CHECKLISTS': 'SHIFT CHECKLISTS',
'Submitted Shift Checklists Log': 'Submitted Checklists',
'VIDEO TRAINING GUIDES': 'VIDEO GUIDES',
'TEAM FEEDBACK & BOTTLENECKS': 'TEAM FEEDBACK',
'Post a Bottleneck or Improvement Idea': 'New Suggestion',
'Ranked by Team Votes (Tap ▲ to Vote)': 'Team Votes',
'Kitchen & Store Order / Count History': 'Order History',
'Cashier & Staff Schedule': 'Staff Schedule',
'Google Sheets Cloud Sync (Shared Across All Devices)': 'Cloud Sync',
'Auphan POS Receiving & Price Sync': 'Auphan POS Sync',
'Staff Procedure Update Alert (Slide-Down Banner)': 'Procedure Alert',
'Monthly Store Supplies Stock Count Schedule': 'Monthly Stock Count',
'Traffic Light Triggers (Amber / Restock Liters)': 'Par Level Triggers',
'Distributor & Vendor Email Routing (To & CC)': 'Vendor Emails (To & CC)'
};
document.querySelectorAll('.section-title, h2, h3, span').forEach(el => {
if (el.children.length === 0 && titleReplacements[el.innerText.trim()]) {
el.innerText = titleReplacements[el.innerText.trim()];
}
});
}
function updateBackButtonVisibility() {
const canGoBack = viewHistoryStack.length > 1 || currentActiveViewName !== 'home' || (isAdminUser(currentLoggedInUser) && currentAdminWorkspaceMode !== 'admin');
['header-back-btn', 'studio-back-btn'].forEach(id => {
const btn = document.getElementById(id);
if (btn) btn.style.display = canGoBack ? 'inline-flex' : 'none';
});
}
const _v68SwitchView = switchView;
switchView = function(viewName, isFromBack = false) {
injectV69StylesAndChrome();
closeMenuDrawer();
const resolvedView = _v68SwitchView(viewName) || viewName;
if (!isFromBack && resolvedView !== currentActiveViewName) {
viewHistoryStack.push(resolvedView);
try { history.pushState({ view: resolvedView }, '', '#view-' + resolvedView); } catch (e) {}
}
currentActiveViewName = resolvedView;
renderAdminSubmittedHeaderForView(resolvedView);
updateBackButtonVisibility();
try { window.scrollTo(0, 0); } catch (e) {}
return resolvedView;
};
function goBackView() {
const modal = document.getElementById('custom-modal');
if (modal && modal.style.display === 'flex') {
modal.style.display = 'none';
return;
}
if (viewHistoryStack.length > 1) {
viewHistoryStack.pop();
const prevView = viewHistoryStack[viewHistoryStack.length - 1] || 'home';
switchView(prevView, true);
return;
}
if (currentActiveViewName === 'home' && isAdminUser(currentLoggedInUser) && currentAdminWorkspaceMode !== 'admin') {
setAdminWorkspaceMode('admin');
return;
}
if (currentActiveViewName !== 'home') {
switchView('home', true);
}
updateBackButtonVisibility();
}
try {
if (!history.state || !history.state.view) {
history.replaceState({ view: 'home' }, '', '#view-home');
}
} catch (e) {}
window.addEventListener('popstate', function(e) {
const targetView = (e && e.state && e.state.view)
? e.state.view
: (location.hash && location.hash.startsWith('#view-') ? location.hash.replace('#view-', '') : 'home');
if (viewHistoryStack.length > 1) {
viewHistoryStack.pop();
}
if (targetView && targetView !== currentActiveViewName) {
switchView(targetView, true);
}
});
window.addEventListener('hashchange', function() {
if (location.hash && location.hash.startsWith('#view-')) {
const targetView = location.hash.replace('#view-', '');
if (targetView && targetView !== currentActiveViewName) {
switchView(targetView, true);
}
}
});
document.addEventListener('keydown', function(e) {
const overlay = document.getElementById('pin-login-overlay');
if (!overlay || overlay.style.display === 'none') return;
if (e.key >= '0' && e.key <= '9') {
pressPinDigit(e.key);
} else if (e.key === 'Backspace') {
enteredPinBuffer = enteredPinBuffer.slice(0, -1);
updatePinDotsUI();
} else if (e.key === 'Escape') {
clearPinBuffer();
}
});
function toggleTrainingMode(forceState) {
injectV69StylesAndChrome();
const nextState = typeof forceState === 'boolean' ? forceState : !trainingModeEnabled;
if (nextState === trainingModeEnabled) return;
if (nextState) {
trainingModeBackupState = JSON.parse(JSON.stringify(buildFullStatePayload()));
trainingModeEnabled = true;
document.body.classList.add('training-mode-active');
showTopToast({
title: currentLang === 'es' ? '● Modo de Práctica Activo' : '● Training Mode Active',
message: currentLang === 'es'
? 'Borde blanco activo. Puedes practicar libremente: nada de lo que hagas o envíes se guardará.'
: 'White border active. Practice freely — nothing you click or submit will be saved or sent to suppliers.',
variant: 'ordered',
durationMs: 4500
});
} else {
trainingModeEnabled = false;
document.body.classList.remove('training-mode-active');
if (trainingModeBackupState) {
applyStatePayloadToMemory(trainingModeBackupState);
trainingModeBackupState = null;
}
refreshAllActiveViewsAfterSync();
showTopToast({
title: currentLang === 'es' ? '✓ Modo de Práctica Desactivado' : '✓ Training Mode Exited',
message: currentLang === 'es'
? 'Datos reales de la tienda restaurados.'
: 'Practice session cleared and live store data restored.',
variant: 'procedure',
durationMs: 3200
});
}
['header-training-mode-btn', 'studio-training-mode-btn'].forEach(id => {
const btn = document.getElementById(id);
if (!btn) return;
btn.innerText = trainingModeEnabled ? '● Training: ON' : 'Training';
btn.style.background = trainingModeEnabled ? '#FFFFFF' : 'var(--card-bg)';
btn.style.color = trainingModeEnabled ? '#0F172A' : 'var(--text-muted)';
btn.style.borderColor = trainingModeEnabled ? '#FFFFFF' : 'var(--card-border)';
});
}
function showTrainingModeInterceptNotice(actionLabel) {
showModal({
title: currentLang === 'es' ? '● Modo de Práctica (No Enviado)' : '● Training Mode — Practice Only',
text: currentLang === 'es'
? `¡Estás en Modo de Práctica! En modo real, "${actionLabel}" se enviaría y guardaría en Google Sheets. Como estás practicando, no se guardó ni se envió nada.`
: `You are in Training Mode! In live mode, "${actionLabel}" would be submitted and saved to Google Sheets & vendor drafts. Because Training Mode is active, nothing was saved or sent.`,
type: 'info',
showCancel: false,
confirmLabel: currentLang === 'es' ? 'Entendido ✓' : 'Got It ✓'
});
}
const _v68SaveState = saveSombrerosState;
saveSombrerosState = function() {
if (trainingModeEnabled) return;
return _v68SaveState.apply(this, arguments);
};
const _v68PushCloud = pushSombrerosStateToCloud;
pushSombrerosStateToCloud = function(showToast) {
if (trainingModeEnabled) {
if (showToast) showTrainingModeInterceptNotice('Cloud Sync');
return;
}
_v68PushCloud(showToast);
};
const _v68PullCloud = pullSombrerosStateFromCloud;
pullSombrerosStateFromCloud = function(showToast) {
if (trainingModeEnabled) {
if (showToast) showTrainingModeInterceptNotice('Cloud Refresh');
return;
}
_v68PullCloud(showToast);
};
const _v68SubmitFinalOrder = submitFinalOrder;
submitFinalOrder = function() {
if (trainingModeEnabled) { showTrainingModeInterceptNotice('Kitchen Order'); return; }
_v68SubmitFinalOrder();
};
const _v68SubmitSingleUse = submitSingleUseCountAndOrder;
submitSingleUseCountAndOrder = function() {
if (trainingModeEnabled) { showTrainingModeInterceptNotice('Supplies Stock Count & Order'); return; }
_v68SubmitSingleUse();
};
const _v68SubmitDeptOrder = submitDepartmentOrder;
submitDepartmentOrder = function(deptKey, orderTitle) {
if (trainingModeEnabled) { showTrainingModeInterceptNotice(orderTitle || 'Department Order'); return; }
_v68SubmitDeptOrder(deptKey, orderTitle);
};
const _v68SubmitSOPChecklist = submitSOPChecklist;
submitSOPChecklist = function(modId, bypassCriticalCheck) {
if (trainingModeEnabled) { showTrainingModeInterceptNotice('Shift Checklist'); return; }
_v68SubmitSOPChecklist(modId, bypassCriticalCheck);
};
const _v68SubmitFeedback = submitTeamFeedbackItem;
submitTeamFeedbackItem = function() {
if (trainingModeEnabled) { showTrainingModeInterceptNotice('Team Feedback Suggestion'); return; }
_v68SubmitFeedback();
};
const _v68SaveSchedule = saveSchedule;
saveSchedule = function() {
if (trainingModeEnabled) { showTrainingModeInterceptNotice('Schedule Update'); return; }
_v68SaveSchedule();
};
const _v68RenderInventoryChart = renderInventoryChart;
renderInventoryChart = function() {
_v68RenderInventoryChart();
const subTamalesEl = document.getElementById('chart-sub-tamales');
if (subTamalesEl) subTamalesEl.innerText = 'Tamales';
if (inventoryChartInstance && inventoryChartInstance.options && inventoryChartInstance.options.plugins && inventoryChartInstance.options.plugins.legend) {
inventoryChartInstance.options.plugins.legend.display = false;
inventoryChartInstance.update();
}
if (tamalesChartInstance && tamalesChartInstance.options && tamalesChartInstance.options.scales && tamalesChartInstance.options.scales.x) {
tamalesChartInstance.options.scales.x.afterBuildTicks = function(axis) {
axis.ticks = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20].map(v => ({ value: v }));
};
tamalesChartInstance.options.scales.x.ticks.autoSkip = false;
tamalesChartInstance.options.scales.x.ticks.callback = function(val) {
return val;
};
tamalesChartInstance.update();
}
};
function openAdminChecklistsReportModal() {
renderAdminCommandCenter();
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
const src = document.getElementById('admin-checklists-status-grid');
const historyJumpBar = `
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px; padding-bottom:8px; border-bottom:1px solid var(--card-border);">
<span style="font-size:11px; color:var(--text-muted);">Tap any ticket below to view ticked &amp; unticked tasks.</span>
<button type="button" onclick="document.getElementById('custom-modal').style.display='none'; switchView('checklist-history');" style="background:rgba(16,185,129,0.12); border:1px solid var(--green-zone); color:var(--green-zone); padding:4px 9px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer; white-space:nowrap;">
              Past History ➔
</button>
</div>
`;
editorEl.innerHTML = historyJumpBar + (src ? src.innerHTML : 'No checklists logged today.');
}
showModal({
title: "Today's Shift Checklists",
text: '',
type: 'custom-editor',
wide: true,
showCancel: false,
confirmLabel: 'Close'
});
}
function openAdminLowSuppliesReportModal() {
window._lowSuppliesModalOpen = false;
renderAdminCommandCenter();
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
const srcEl = document.getElementById('admin-low-supplies-list');
editorEl.innerHTML = srcEl ? srcEl.innerHTML : 'All supplies above Par.';
}
showModal({
title: 'Low Store & Kitchen Supplies',
text: 'Tap + to select items and send an order or follow-up email directly from here:',
type: 'custom-editor',
showCancel: false,
confirmLabel: 'Close',
onConfirm: () => {
window._lowSuppliesModalOpen = false;
}
});
window._lowSuppliesModalOpen = true;
}
ensureAdminDashboardInjected = function() {
const homeView = document.getElementById('view-home');
if (!homeView) return;
let topBar = document.getElementById('admin-command-center-wrap');
if (!topBar) {
topBar = document.createElement('div');
topBar.id = 'admin-command-center-wrap';
topBar.style.width = '100%';
topBar.style.maxWidth = '880px';
topBar.style.margin = '0 auto 12px auto';
topBar.style.display = 'none';
const splash = homeView.querySelector('.home-splash');
if (splash) splash.prepend(topBar);
else homeView.prepend(topBar);
}
if (!document.getElementById('admin-top-reports-only-bar')) {
topBar.innerHTML = `
<div class="sombreros-admin-hero-bar">
<div class="sombreros-admin-hero-brand">
<span class="sombreros-admin-hero-eyebrow">SOMBREROS OPERATIONS</span>
<span class="sombreros-admin-hero-title">Command Center</span>
</div>
<div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center;">
<button type="button" id="adm-mode-btn-admin" onclick="setAdminWorkspaceMode('admin')" class="training-filter-btn ${currentAdminWorkspaceMode === 'admin' ? 'active' : ''}" style="font-size: 11.5px; padding: 6px 13px;">
              Admin Overview
</button>
<button type="button" id="adm-mode-btn-kitchen" onclick="setAdminWorkspaceMode('kitchen')" class="training-filter-btn ${currentAdminWorkspaceMode === 'kitchen' ? 'active' : ''}" style="font-size: 11.5px; padding: 6px 13px;">
              Kitchen View
</button>
<button type="button" id="adm-mode-btn-cashier" onclick="setAdminWorkspaceMode('cashier')" class="training-filter-btn ${currentAdminWorkspaceMode === 'cashier' ? 'active' : ''}" style="font-size: 11.5px; padding: 6px 13px;">
              Cashier View
</button>
<button type="button" id="adm-calm-toggle-btn" onclick="if(typeof toggleAllAdminDashboardCards==='function') toggleAllAdminDashboardCards()" class="co-subtle-toggle-btn sombreros-hero-expand-btn" style="font-size: 11px; padding: 5px 11px; margin-left: 2px;" title="Collapse or expand all reference drawers on the Admin Dashboard">
              ▾ Expand All
</button>
</div>
</div>
<div id="admin-top-reports-only-bar">
<div class="mm-action-bar">
<button type="button" class="mm-action-btn is-primary" onclick="openSuppliesOrderView('foh-single', 'order')">+ Order Supplies</button>
<button type="button" class="mm-action-btn" onclick="goToManualOrder()">+ Kitchen Order</button>
<button type="button" class="mm-action-btn" onclick="switchView('waste-log')">+ Log Waste</button>
<button type="button" class="mm-action-btn" onclick="pullReceivingFromAuphanAPI(14, true)">↻ Sync Auphan POS</button>
</div>
<div style="margin-bottom: 12px;" id="admin-live-kpi-strip"></div>
<div id="admin-kitchen-stock-top-card" class="levels-widget" style="max-width: 880px; margin-top: 0; margin-bottom: 12px;"></div>
<div id="admin-attention-inbox" style="margin-top: 4px; margin-bottom: 10px;"></div>
<details id="admin-secondary-reports-drawer" class="mm-more-reports-drawer" style="margin-top: 6px; margin-bottom: 8px;">
<summary>
<span>Reports, Sales Pulse, Shifts &amp; AI Tools</span>
<span class="mm-nav-chev-box" aria-hidden="true"><svg viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg></span>
</summary>
<div id="admin-secondary-reports-body" style="margin-top: 10px; display:flex; flex-direction:column; gap:10px;">
<div id="admin-pnl-pulse-home-slot"></div>
</div>
</details>
</div>
`;
} else {
['admin', 'kitchen', 'cashier'].forEach(m => {
const b = document.getElementById('adm-mode-btn-' + m);
if (b) b.classList.toggle('active', m === currentAdminWorkspaceMode);
});
}
let resultsPanels = document.getElementById('admin-overview-panels');
const chefChkCard = document.getElementById('chef-home-checklist-card');
if (!resultsPanels && chefChkCard && chefChkCard.parentNode) {
resultsPanels = document.createElement('div');
resultsPanels.id = 'admin-overview-panels';
resultsPanels.style.width = '100%';
resultsPanels.style.maxWidth = '880px';
resultsPanels.style.marginTop = '14px';
chefChkCard.parentNode.insertBefore(resultsPanels, chefChkCard);
}
if (resultsPanels && !document.getElementById('admin-incoming-orders-feed')) {
resultsPanels.innerHTML = `
<div class="levels-widget" style="max-width: 880px; margin-top: 0; margin-bottom: 12px;">
<div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 10px;">
<h3 style="font-size: 15px; font-weight: 800; color: var(--text-main);">Incoming Orders &amp; Receiving</h3>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="pullReceivingFromAuphanAPI(14, true)" class="sombreros-btn-outline-sm">↻ Sync Auphan</button>
<button type="button" onclick="switchView('history')" class="sombreros-btn-outline-sm">All Orders →</button>
</div>
</div>
<div id="admin-incoming-orders-feed"></div>
</div>
<details class="mm-more-reports-drawer" style="margin-bottom: 12px;">
<summary>
<span>Checklists, Supplies &amp; Team Requests</span>
<span class="mm-nav-chev-box" aria-hidden="true"><svg viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg></span>
</summary>
<div style="margin-top: 12px; display:flex; flex-direction:column; gap:12px;">
<div class="levels-widget" style="max-width: 880px; margin-top: 0; margin-bottom: 0;">
<div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 10px;">
<h3 style="font-size: 14px; font-weight: 800; color: var(--text-main);">Shift Checklists Status</h3>
<button type="button" onclick="switchView('training')" class="sombreros-btn-outline-sm">All Checklists →</button>
</div>
<div id="admin-checklists-status-grid"></div>
</div>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px;">
<div class="levels-widget" style="margin-top: 0;">
<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
<span style="font-size: 12px; font-weight: 800; color: var(--text-secondary); text-transform: uppercase;">Supplies Below Par</span>
<div style="display: flex; gap: 6px;">
<button type="button" onclick="openSuppliesOrderView('foh-single', 'order')" class="sombreros-btn-outline-sm" style="padding:3px 8px; font-size:10.5px;">FOH</button>
<button type="button" onclick="openSuppliesOrderView('boh-single', 'order')" class="sombreros-btn-outline-sm" style="padding:3px 8px; font-size:10.5px;">BOH</button>
</div>
</div>
<div id="admin-low-supplies-list"></div>
</div>
<div class="levels-widget" style="margin-top: 0;">
<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
<span style="font-size: 12px; font-weight: 800; color: var(--text-secondary); text-transform: uppercase;">Admin Requests &amp; Ideas</span>
<button type="button" onclick="switchView('feedback')" class="sombreros-btn-outline-sm" style="padding:3px 8px; font-size:10.5px;">Ideas</button>
</div>
<div id="admin-requests-and-feedback-summary"></div>
</div>
</div>
</div>
</details>
`;
}
};
const _v68RenderAdminCC = renderAdminCommandCenter;
renderAdminCommandCenter = function() {
injectV69StylesAndChrome();
_v68RenderAdminCC();
const isAdminOverview = isAdminUser(currentLoggedInUser) && currentAdminWorkspaceMode === 'admin';
const topKitchenBtnGroup = document.querySelector('#view-home .role-kitchen-only > .home-btn-group');
const topKitchenLevelsWidget = document.querySelector('#view-home .role-kitchen-only > .levels-widget');
const chefTimesheetHomeCard = document.getElementById('chef-home-timesheet-card');
const topSessionDisplay = document.getElementById('home-session-display');
const topStudioKpis = document.getElementById('home-studio-kpis');
const topReportsBar = document.getElementById('admin-top-reports-only-bar');
const adminWrapEl = document.getElementById('admin-command-center-wrap');
const adminPanelsEl = document.getElementById('admin-overview-panels');
const calmToggleBtn = document.getElementById('adm-calm-toggle-btn');
if (adminWrapEl) adminWrapEl.style.display = isAdminUser(currentLoggedInUser) ? 'block' : 'none';
if (adminPanelsEl) adminPanelsEl.style.display = isAdminOverview ? 'block' : 'none';
if (topKitchenBtnGroup) topKitchenBtnGroup.style.display = isAdminOverview ? 'none' : '';
if (topKitchenLevelsWidget) topKitchenLevelsWidget.style.display = isAdminOverview ? 'none' : '';
if (chefTimesheetHomeCard) chefTimesheetHomeCard.style.display = isAdminOverview ? 'none' : '';
if (topSessionDisplay) topSessionDisplay.style.display = isAdminOverview ? 'none' : '';
if (topStudioKpis) topStudioKpis.style.display = isAdminOverview ? 'none' : '';
if (topReportsBar) topReportsBar.style.display = isAdminOverview ? 'block' : 'none';
if (calmToggleBtn) calmToggleBtn.style.display = isAdminOverview ? '' : 'none';
const kpiStrip = document.getElementById('admin-live-kpi-strip');
if (kpiStrip && kpiStrip.children.length >= 4) {
kpiStrip.children[0].onclick = openLowPrepAlertsModal;
kpiStrip.children[1].onclick = () => switchView('history');
kpiStrip.children[2].onclick = openAdminChecklistsReportModal;
kpiStrip.children[3].onclick = openAdminLowSuppliesReportModal;
}
if (typeof renderAdminAttentionInbox_ === 'function') renderAdminAttentionInbox_();
};
const _v69RenderTrainingGuides = renderTrainingGuides;
renderTrainingGuides = function() {
const trainingView = document.getElementById('view-training');
const submissionsSection = document.getElementById('training-submissions-section');
const mgrReqBox = document.getElementById('manager-daily-requests-box');
const isAdmin = isAdminUser(currentLoggedInUser);
if (trainingView && submissionsSection && mgrReqBox) {
if (isAdmin) {
if (submissionsSection.nextElementSibling !== mgrReqBox) {
trainingView.insertBefore(submissionsSection, mgrReqBox);
submissionsSection.style.marginTop = '0';
submissionsSection.style.marginBottom = '18px';
}
} else {
const grid = document.getElementById('training-cards-grid');
if (grid && grid.nextElementSibling !== submissionsSection) {
grid.parentNode.insertBefore(submissionsSection, grid.nextSibling);
submissionsSection.style.marginTop = '24px';
submissionsSection.style.marginBottom = '0';
}
}
}
let adminMatrixBox = document.getElementById('admin-training-top-status-matrix');
if (submissionsSection && !adminMatrixBox) {
adminMatrixBox = document.createElement('div');
adminMatrixBox.id = 'admin-training-top-status-matrix';
submissionsSection.prepend(adminMatrixBox);
}
if (adminMatrixBox) {
if (isAdmin) {
adminMatrixBox.style.display = 'block';
const doneModsCount = Object.keys(completedChecklistsToday || {}).length;
const cardsHtml = trainingModules.map(mod => {
const secs = parseChecklistSections(mod);
const tot = secs.reduce((a, s) => a + s.total, 0);
const dn = secs.reduce((a, s) => a + s.completed, 0);
const sub = completedChecklistsToday[mod.id];
const pct = tot > 0 ? Math.round((dn / tot) * 100) : 0;
const col = sub ? 'var(--green-zone)' : (dn > 0 ? 'var(--amber-zone)' : 'var(--text-muted)');
const note = checklistNotesState[mod.id] || (sub && sub.notes) || '';
const deptTag = mod.category.startsWith('kitchen_') ? 'KITCHEN' : 'CASHIER';
return `
<div style="background: var(--bg-dark); border: 1px solid var(--card-border); border-left: 4px solid ${col}; border-radius: 10px; padding: 10px 12px;">
<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px;">
<div>
<span style="font-size:9px; font-weight:800; color:var(--brand-teal); letter-spacing:0.06em;">${deptTag}</span>
<div style="font-size:12.5px; font-weight:800; color:var(--text-main); line-height:1.25;">${mod.title}</div>
</div>
<span style="font-size:10px; font-weight:800; color:${col}; white-space:nowrap;">
${sub ? `✓ Done (${sub.staff})` : `${dn}/${tot} (${pct}%)`}
</span>
</div>
<div style="height:5px; background:var(--bg-layer-2); border-radius:999px; overflow:hidden; margin:6px 0;">
<div style="height:100%; width:${sub ? 100 : pct}%; background:${col};"></div>
</div>
<div style="font-size:10.5px; color:var(--text-muted);">
${sub ? `Submitted at ${sub.time} by ${sub.staff}` : (dn > 0 ? `In progress (${dn}/${tot} tasks)` : 'Not started yet')}
</div>
${note ? `<div style="font-size:11px; color:var(--amber-zone); margin-top:4px; background:rgba(245,158,11,0.1); padding:3px 6px; border-radius:5px;"><strong>Note:</strong> ${note}</div>` : ''}
</div>
`;
}).join('');
adminMatrixBox.innerHTML = `
<div class="levels-widget" style="max-width: 100%; margin-top: 0; margin-bottom: 14px; border-left: 4px solid var(--green-zone);">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:10px;">
<h3 style="font-size:15px; font-weight:800; color:var(--text-main);">★ Admin Summary: All Shift Checklists Today</h3>
<span style="font-size:11px; font-weight:800; color:var(--green-zone); background:rgba(16,185,129,0.14); border:1px solid var(--green-zone); padding:2px 10px; border-radius:999px;">
${doneModsCount} / ${trainingModules.length} Submitted
</span>
</div>
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:8px;">
${cardsHtml}
</div>
</div>
`;
} else {
adminMatrixBox.style.display = 'none';
adminMatrixBox.innerHTML = '';
}
}
if (isAdmin) {
renderManagerDailyRequestsBox();
if (typeof renderWeeklyAssignmentsOverviewCard === 'function') renderWeeklyAssignmentsOverviewCard();
renderSubmissionsLog();
const container = document.getElementById('training-cards-grid');
if (!container) return;
container.innerHTML = '';
if (currentTrainingCategory === 'logs') return;
const filtered = trainingModules.filter(m => currentTrainingCategory === 'all' || m.category === currentTrainingCategory);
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
const isEditingThis = (typeof editingChecklistModId !== 'undefined' && editingChecklistModId === mod.id && typeof _checklistEditDraft !== 'undefined' && _checklistEditDraft && _checklistEditDraft.modId === mod.id);
if (submittedInfo && !submittedInfo.expanded && !isEditingThis) {
container.innerHTML += `
<div class="training-card" style="border: 1.5px solid var(--green-zone); border-left: 6px solid var(--green-zone); background: rgba(16, 185, 129, 0.10); margin-bottom: 12px;">
<div style="padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
<div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
<span style="font-size: 20px;">✓</span>
<div>
<div style="font-size: 14px; font-weight: 900; color: var(--green-zone);">${displayTitle}</div>
<div style="font-size: 11px; color: var(--text-muted);">Submitted by ${submittedInfo.staff} at ${submittedInfo.time} (${submittedInfo.completedCount}/${submittedInfo.totalCount} tasks)</div>
</div>
</div>
<button type="button" class="completed-green-bar-btn" onclick="toggleCompletedChecklistCardView('${mod.id}')">View / Edit</button>
</div>
</div>
`;
return;
}
const sections = parseChecklistSections(mod);
const totalActionableSteps = sections.reduce((acc, s) => acc + s.total, 0);
const completedCount = sections.reduce((acc, s) => acc + s.completed, 0);
const stepsHtml = (isEditingThis && typeof renderInlineChecklistEditorHTML === 'function') ? renderInlineChecklistEditorHTML(mod) : renderChecklistSectionsHTML(mod, null);
const editBtnHtml = isEditingThis
? `<button type="button" onclick="saveInlineChecklistEditor()" style="background:var(--green-zone); border:none; color:#0F172A; padding:4px 11px; border-radius:6px; font-size:10.5px; font-weight:900; cursor:pointer;">✓ Save</button>
<button type="button" onclick="cancelInlineChecklistEditor()" style="background:none; border:1px solid var(--card-border); color:var(--text-muted); padding:4px 9px; border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer;">Cancel</button>`
: `<button type="button" onclick="promptEditChecklist('${mod.id}')" style="background:none; border:1px solid var(--card-border); color:var(--text-secondary); padding:3px 9px; border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer;">✎ Edit Tasks</button>`;
const catMeta = categoryBadgeMap[mod.category] || { labelEn: 'CHECKLIST', labelEs: 'CHECKLIST', color: 'var(--brand-teal)' };
container.innerHTML += `
<div class="training-card">
<div style="padding: 16px;">
<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; flex-wrap:wrap;">
<span style="font-size: 10px; font-weight: 800; letter-spacing: 0.08em; color: ${catMeta.color}; text-transform: uppercase;">${currentLang === 'es' ? catMeta.labelEs : catMeta.labelEn}</span>
<div style="display: flex; gap: 6px; align-items:center;">
<button type="button" onclick="openFocusedVideoGuide('${mod.id}')" style="background:none; border:1px solid var(--card-border); color:var(--brand-teal); padding:3px 8px; border-radius:6px; font-size:10px; font-weight:700; cursor:pointer;">▶ Video</button>
${editBtnHtml}
</div>
</div>
<h3 style="font-size: 16px; font-weight: 800; color: var(--text-main); margin-bottom: 12px;">${displayTitle}</h3>
<div style="background: var(--bg-dark); padding: 14px; border-radius: 12px; border: 1px solid var(--card-border);">
<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; padding-bottom: 8px; border-bottom: 1px solid var(--card-border);">
<span style="font-size: 11px; font-weight: 800; color: var(--brand-teal); text-transform: uppercase;">${completedCount} / ${totalActionableSteps} Completed</span>
<span style="font-size: 11px; color: var(--text-muted);">Staff: <strong style="color: ${activeUserCol};">${currentLoggedInUser}</strong></span>
</div>
${stepsHtml}
<div style="margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--card-border);">
<textarea id="chk-notes-${mod.id}" class="notes-box" style="min-height: 60px; margin-bottom: 10px; font-size: 12.5px; padding: 10px;" placeholder="Shift notes (optional)..." oninput="checklistNotesState['${mod.id}'] = this.value; saveSombrerosState();">${checklistNotesState[mod.id] || ''}</textarea>
<div style="display: flex; justify-content: flex-end;">
<button type="button" onclick="submitSOPChecklist('${mod.id}')" class="btn-primary" style="background: var(--green-zone); color: white; border: none; padding: 9px 18px; border-radius: 8px; font-size: 12px; font-weight: 800; cursor: pointer;">Submit Checklist ✓</button>
</div>
</div>
</div>
</div>
</div>
`;
});
return;
}
_v69RenderTrainingGuides();
};
const _v69ApplySmartCat = applySmartChecklistCategoryForUser;
applySmartChecklistCategoryForUser = function(name) {
if (isAdminUser(name || currentLoggedInUser)) {
currentTrainingCategory = 'all';
document.querySelectorAll('#view-training .training-filter-btn').forEach(b => {
const oc = b.getAttribute('onclick') || '';
b.classList.toggle('active', oc.includes("'all'"));
});
return;
}
_v69ApplySmartCat(name);
};
function renderAdminSubmittedHeaderForView(viewName) {
const isAdmin = isAdminUser(currentLoggedInUser);
const fbView = document.getElementById('view-feedback');
const fbList = document.getElementById('feedback-items-container');
const fbPostCard = fbView ? fbView.querySelector('.history-card') : null;
if (fbView && fbList && fbPostCard) {
const listHeaderRow = fbList.previousElementSibling;
if (isAdmin && fbPostCard.compareDocumentPosition(fbList) & Node.DOCUMENT_POSITION_FOLLOWING) {
if (listHeaderRow) fbView.insertBefore(listHeaderRow, fbPostCard);
fbView.insertBefore(fbList, fbPostCard);
fbList.style.marginBottom = '18px';
}
}
const targetViews = ['count', 'order', 'foh-veggies', 'foh-single', 'boh-single'];
if (!targetViews.includes(viewName)) return;
const viewEl = document.getElementById('view-' + viewName);
if (!viewEl) return;
let banner = document.getElementById('admin-submitted-top-' + viewName);
if (!isAdmin) {
if (banner) banner.style.display = 'none';
return;
}
if (!banner) {
banner = document.createElement('div');
banner.id = 'admin-submitted-top-' + viewName;
banner.style.marginBottom = '10px';
viewEl.prepend(banner);
}
banner.style.display = 'block';
const todayKey = getLocalDateKey();
const todayMatches = (sessionHistory || []).filter(s => {
if (!s) return false;
let dKey = String(s.dateKey || '').trim();
if (!dKey && s.createdAt) { try { dKey = getLocalDateKey(new Date(Number(s.createdAt))); } catch (e) {} }
if (dKey !== todayKey) return false;
const t = (s.type || '').toLowerCase();
if (viewName === 'foh-veggies') return t.includes('veggie');
if (viewName === 'foh-single') return t.includes('foh') && !t.includes('veggie');
if (viewName === 'boh-single') return t.includes('boh');
if (viewName === 'count') return t.includes('count') && !t.includes('foh') && !t.includes('boh');
return t.includes('kitchen') && s.items && Object.keys(s.items).length > 0;
});
const destTab = viewName === 'count' ? 'stock_takes' : ((viewName === 'foh-veggies' || viewName === 'foh-single') ? 'foh' : 'boh');
banner.innerHTML = `
<div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; padding:8px 12px; border-radius:10px; background:var(--card-bg); border:1px solid var(--card-border); font-size:12px;">
<span style="color:var(--text-secondary);">
<strong style="color:var(--text-main);">Today (${todayKey}):</strong> ${todayMatches.length} submission${todayMatches.length === 1 ? '' : 's'} in this section
</span>
<button type="button" onclick="if(typeof setHistorySectionTab==='function'){ historyActiveSectionTab='${destTab}'; } switchView('history');" class="sombreros-btn-outline-sm" style="padding:3px 10px; font-size:11px;">View Full Log &amp; Dates →</button>
</div>
`;
}
let _sombrerosBooted = false;
function bootSombrerosApp() {
if (_sombrerosBooted) return;
_sombrerosBooted = true;
try {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
} catch (e) {}
if (typeof processAutoPairingFromUrl === 'function') processAutoPairingFromUrl();
const urlParams = new URLSearchParams(window.location.search || '');
const urlMode = (urlParams.get('mode') || urlParams.get('page') || '').toLowerCase();
const bootMode = String(window.SOMBREROS_BOOT_MODE || '').toLowerCase();
if (bootMode === 'catering' || urlMode === 'catering' || urlMode === 'quote') {
try { bootPublicCateringPortal(); } catch (e) { console.error('Public catering boot error:', e); }
return;
}
isUserAuthenticated = false;
currentLoggedInUser = '';
try { injectV69StylesAndChrome(); } catch (e) { console.warn('Chrome init:', e); }
if (!isRunningInsideGoogleAppsScript()) {
if (!isDevicePairedForWebHub()) {
try { openPinLoginOverlay(); } catch (e) {}
openDevicePairingPanel();
return;
}
closeDevicePairingPanelToKeypad();
const savedSess = getStoredAuthSession();
if (savedSess && savedSess.token && savedSess.user && Number(savedSess.expiresAt || 0) > Date.now()) {
// INSTANT ZERO-LATENCY RESUME: Unlock immediately using valid session & verify silently in background!
const bootToken = savedSess.token;
try { loadSombrerosState(); } catch (e) {}
completeAuthenticatedSignIn(savedSess.user, savedSess.role);
const fn = window._sombrerosNativeFetch || window.fetch;
fn(cloudWebAppUrl.split('?')[0], {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify({ action: 'validateSession', setupKey: getStoreSetupKey(), sessionToken: bootToken })
})
.then(r => r.json())
.then(res => {
const curSessNow = getStoredAuthSession();
if (res && res.ok && res.user) {
saveStoredAuthSession({ token: bootToken, user: res.user, role: res.role, issuedAt: savedSess.issuedAt, expiresAt: res.expiresAt || savedSess.expiresAt });
if (res.role) employeeRoles[res.user] = res.role;
} else if (res && (res.authError === 'INVALID_SETUP_KEY' || res.authError === 'SESSION_EXPIRED')) {
if (!_pinVerifyInFlight && (!curSessNow || curSessNow.token === bootToken)) {
handleServerAuthRejection(res.authError, res.error);
}
}
})
.catch(() => {});
return;
} else {
try { openPinLoginOverlay(); } catch (e) {}
updatePinCloudSyncPillUI('🔐 Device paired · Enter 4-digit PIN', 'ok');
return;
}
}

try { openPinLoginOverlay(); } catch (e) { console.warn('PIN init:', e); }

try { loadSombrerosState(); } catch (e) { console.warn('State init:', e); }
}
// (Boot trigger moved to end of js_modules.html so all modules initialize first)
window.dashboardSupplyQuickQueue = { 'foh-single': {}, 'boh-single': {} };
function toggleDashboardSupplyQueue(deptKey, itemName) {
if (!window.dashboardSupplyQuickQueue[deptKey]) window.dashboardSupplyQuickQueue[deptKey] = {};
const items = departmentCatalogs[deptKey] || [];
const item = items.find(i => i.name === itemName);
if (!item) return;
if (window.dashboardSupplyQuickQueue[deptKey][itemName]) {
delete window.dashboardSupplyQuickQueue[deptKey][itemName];
} else {
window.dashboardSupplyQuickQueue[deptKey][itemName] = {
qty: item.defaultOrderQty || 1,
unit: item.orderUnit || item.unit,
stockAtOrder: item.stock
};
}
renderAdminCommandCenter();
}
function sendDashboardCategorySupplyOrder(deptKey) {
const items = departmentCatalogs[deptKey] || [];
let queueObj = window.dashboardSupplyQuickQueue[deptKey] || {};
if (Object.keys(queueObj).length === 0) {
items.forEach(it => {
const isLow = it.stock <= it.par;
const alreadyOrd = singleUseOrderedTracker[it.name] || recentlyOrderedItems[it.name];
if (isLow && !alreadyOrd) {
queueObj[it.name] = {
qty: it.defaultOrderQty || 1,
unit: it.orderUnit || it.unit,
stockAtOrder: it.stock
};
}
});
}
const keys = Object.keys(queueObj);
if (keys.length === 0) {
showInfo('No un-ordered low supplies to send in this category.');
return;
}
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dateStr = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
const orderCopy = JSON.parse(JSON.stringify(queueObj));
keys.forEach(itemName => {
const entry = orderCopy[itemName];
singleUseOrderedTracker[itemName] = {
qty: entry.qty,
date: `${dateStr}, ${timeStr}`,
staff: currentLoggedInUser,
status: 'requested',
requestedAt: Date.now(),
stockAtOrder: entry.stockAtOrder !== undefined ? entry.stockAtOrder : 0
};
recentlyOrderedItems[itemName] = {
time: `${dateStr}, ${timeStr}`,
staff: currentLoggedInUser,
status: 'requested',
qty: entry.qty,
unit: entry.unit
};
});
sessionHistory.push({
type: deptKey === 'foh-single' ? 'FOH Supplies Order' : 'BOH Containers Order',
staff: currentLoggedInUser,
time: timeStr,
ordered: true,
orderStatus: 'requested',
createdAt: Date.now(),
items: orderCopy,
notes: 'Created from Dashboard Supplies Below Par card'
});
window.dashboardSupplyQuickQueue[deptKey] = {};
saveSombrerosState();
renderHomeDashboard();
openHistoryDistributorDraftsModal(sessionHistory.length - 1);
}
function dismissPartialDelivery(itemName) {
delete singleUseOrderedTracker[itemName];
delete recentlyOrderedItems[itemName];
saveSombrerosState();
renderHomeDashboard();
}
const _v76OrigRenderSettings = renderSettingsView;
renderSettingsView = function() {
_v76OrigRenderSettings();
const protContainer = document.getElementById('settings-proteins-container');
if (!protContainer) return;
let suWrap = document.getElementById('settings-supply-pars-wrap');
if (!suWrap) {
suWrap = document.createElement('div');
suWrap.id = 'settings-supply-pars-wrap';
protContainer.parentNode.insertBefore(suWrap, protContainer.nextSibling);
}
const buildDeptParRows = (deptKey, title) => {
const items = departmentCatalogs[deptKey] || [];
return `
<div class="section-title" style="margin-top:20px;">${title}</div>
${items.map((it, idx) => {
const stepAttr = it.stepMode === 'quarters' ? '0.25' : '1';
const cUnit = it.countUnit || it.unit;
const oUnit = it.orderUnit || it.unit;
return `
<div class="item-row" style="padding:10px 14px;">
<div class="item-info">
<span class="item-name" style="font-size:13.5px;">${tItem(it.name)}</span>
<span class="item-unit">Count: ${cUnit} • Order: ${oUnit}</span>
</div>
<div style="display:flex; align-items:center; gap:6px;">
<span style="font-size:11px; color:var(--text-muted);">Par:</span>
<input type="number" step="${stepAttr}" min="0" value="${it.par}" class="settings-input" style="width:68px;" onchange="departmentCatalogs['${deptKey}'][${idx}].par = Number(this.value) || 0; saveSombrerosState();">
</div>
</div>
`;
}).join('')}
`;
};
suWrap.innerHTML = buildDeptParRows('foh-single', 'FOH Store Supplies Par Levels') + buildDeptParRows('boh-single', 'BOH Kitchen Containers Par Levels');
};
window.dashboardFollowUpQueue = { 'foh-single': {}, 'boh-single': {} };
function toggleDashboardFollowUpQueue(deptKey, itemName) {
if (!window.dashboardFollowUpQueue[deptKey]) window.dashboardFollowUpQueue[deptKey] = {};
if (window.dashboardFollowUpQueue[deptKey][itemName]) {
delete window.dashboardFollowUpQueue[deptKey][itemName];
} else {
window.dashboardFollowUpQueue[deptKey][itemName] = true;
}
renderAdminCommandCenter();
}
function sendDashboardFollowUpEmail(deptKey) {
const items = departmentCatalogs[deptKey] || [];
let selectedNames = Object.keys(window.dashboardFollowUpQueue[deptKey] || {});
if (selectedNames.length === 0) {
items.forEach(it => {
const ord = singleUseOrderedTracker[it.name] || recentlyOrderedItems[it.name];
if (ord && (ord.status || 'requested') === 'requested') {
selectedNames.push(it.name);
}
});
}
if (selectedNames.length === 0) {
showInfo('No requested items available to follow up on.');
return;
}
const lines = [
'Hello,',
'',
'We are following up on the following previously requested supply items for Sombreros (1151 Homer St, Vancouver) and would appreciate a quick status update:',
''
];
selectedNames.forEach(name => {
const ord = singleUseOrderedTracker[name] || recentlyOrderedItems[name] || {};
const mins = ord.requestedAt ? Math.max(1, Math.round((Date.now() - ord.requestedAt) / 60000)) : null;
let elapsedStr = ord.date || ord.time || 'earlier';
if (mins !== null) {
elapsedStr = mins < 60 ? `${mins} minutes ago` : `${Math.floor(mins / 60)} hour(s) ago`;
}
const emailLbl = (typeof getSupplierEmailNameForHubItem === 'function') ? getSupplierEmailNameForHubItem(name, deptKey === 'boh-single' ? 'boh' : 'foh') : tItem(name);
lines.push(`• ${emailLbl} (Qty: ${ord.qty || 1} ${ord.unit || ''}) — requested ${elapsedStr}`);
});
lines.push('', 'Could you please let us know the current status / ETA?', '', 'Thank you,', `${currentLoggedInUser} — Sombreros Mexican Products & Kitchen`);
const cfg = distributorConfig.packaging || {};
const toEmails = (cfg.email || '').trim();
const ccEmails = (cfg.cc || '').trim();
const subject = `Follow-Up: Sombreros ${deptKey === 'foh-single' ? 'FOH Supplies' : 'BOH Containers'} Request`;
const bodyText = lines.join('\r\n');
const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const ccGmail = ccEmails ? `&cc=${encodeURIComponent(ccEmails)}` : '';
const ccMailto = ccEmails ? `&cc=${encodeURIComponent(ccEmails)}` : '';
const targetUrl = isMobile
? ('mail' + 'to:' + toEmails + '?subject=' + encodeURIComponent(subject) + ccMailto + '&body=' + encodeURIComponent(bodyText))
: ('ht' + 'tps://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(toEmails) + ccGmail + '&su=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(bodyText));
window.dashboardFollowUpQueue[deptKey] = {};
window._lowSuppliesModalOpen = false;
renderAdminCommandCenter();
if (isMobile) {
window.location.href = targetUrl;
} else {
window.open(targetUrl, '_blank', 'noopener,noreferrer');
}
}
function getOrderWaitingDays(session) {
if (!session) return 0;
const refTs = session.missingSince || session.orderedAt || session.createdAt;
if (!refTs) return 0;
return Math.floor((Date.now() - Number(refTs)) / 86400000);
}
const _v78OrigRenderSettings = renderSettingsView;
renderSettingsView = function() {
_v78OrigRenderSettings();
const monthlyRow = document.getElementById('settings-monthly-count-day');
if (!monthlyRow || document.getElementById('settings-overdue-days')) return;
const parentRow = monthlyRow.closest('.item-row');
if (!parentRow || !parentRow.parentNode) return;
const ovRow = document.createElement('div');
ovRow.className = 'item-row';
ovRow.innerHTML = `
<div class="item-info">
<span class="item-name">Overdue Delivery Alert Threshold</span>
<span class="item-unit">Flags ordered or missing/backordered items with an ⏰ OVERDUE alert if they have been waiting this many days.</span>
</div>
<div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
<label style="font-size:11px; color:var(--text-muted); font-weight:700;">Days:</label>
<input type="number" id="settings-overdue-days" min="1" max="30" class="settings-input" style="width:60px;" value="${overdueAlertDays}" onchange="overdueAlertDays = Math.max(1, Number(this.value) || 2); this.value = overdueAlertDays; saveSombrerosState(); renderHomeDashboard();">
</div>
`;
parentRow.parentNode.insertBefore(ovRow, parentRow.nextSibling);
};
window.missingReRequestQueue = {};
function toggleMissingReRequest(sessionIdx, itemName) {
const key = `${sessionIdx}__${itemName}`;
if (window.missingReRequestQueue[key]) {
delete window.missingReRequestQueue[key];
} else {
window.missingReRequestQueue[key] = true;
}
renderAdminCommandCenter();
}
function reRequestMissingFromSession(sessionIdx) {
const session = sessionHistory[sessionIdx];
if (!session || !session.items) return;
const itemKeys = Object.keys(session.items);
const missingKeys = itemKeys.filter(k => ((session.items[k].receivedQty || 0) < session.items[k].qty));
let chosen = missingKeys.filter(k => Boolean(window.missingReRequestQueue[`${sessionIdx}__${k}`]));
if (chosen.length === 0) chosen = missingKeys;
if (chosen.length === 0) {
showInfo('No missing items found to re-request.');
return;
}
const newItems = {};
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dateStr = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
const waitDays = typeof getOrderWaitingDays === 'function' ? getOrderWaitingDays(session) : 0;
chosen.forEach(k => {
const it = session.items[k];
const rem = Math.max(1, it.qty - (it.receivedQty || 0));
newItems[k] = { qty: rem, unit: it.unit };
delete window.missingReRequestQueue[`${sessionIdx}__${k}`];
recentlyOrderedItems[k] = {
time: `${dateStr}, ${timeStr}`,
staff: currentLoggedInUser,
status: 'requested',
requestedAt: Date.now(),
qty: rem,
unit: it.unit
};
});
sessionHistory.push({
type: `Re-Request Missing (${session.type || 'Order'} #${sessionIdx + 1})`,
staff: currentLoggedInUser,
time: timeStr,
createdAt: Date.now(),
ordered: true,
orderStatus: 'requested',
items: newItems,
notes: `Re-requested missing items from Order #${sessionIdx + 1} (waiting ${waitDays} day(s)).`
});
saveSombrerosState();
renderHomeDashboard();
openHistoryDistributorDraftsModal(sessionHistory.length - 1);
}
let tourCompletedUsers = {};
let tourPendingUsers = {};
try {
const _savedTourDone = safeStorageGet(SOMBREROS_LOCAL_TOUR_DONE_KEY, '');
if (_savedTourDone) tourCompletedUsers = Object.assign({}, JSON.parse(_savedTourDone) || {});
} catch (e) {}
let currentRecipeCategory = 'all';
let houseRecipes = [
{
id: 'rec-birria',
category: 'proteins',
name: 'Birria Stew & Consomé',
yieldText: '10 L Batch',
ingredients: [
'15 kg Beef (chuck / brisket)',
'Dried Chiles: Guajillo, Ancho & Pasilla (2 lb mix)',
'White Onion, Peeled Garlic, Roma Tomatoes',
'Bay leaves, Mexican oregano, cumin, cloves, salt & Knorr'
],
steps: 'Toast and rehydrate dried chiles, blend smooth with charred tomatoes, onion, garlic, and spices. Sear/braise beef in Instant Pot / stock pot with chili adobo until shreddable. Skim red oil for quesabirria tortillas and reserve rich consomé.',
notes: 'Used for Tacos, Chilaquiles, Quesabirria & 550g retail tubs.'
},
{
id: 'rec-carnitas',
category: 'proteins',
name: 'Pork Carnitas (Michoacán Style)',
yieldText: '10 L Batch',
ingredients: [
'15 kg Pork shoulder / butt',
'White Onion, Garlic, Fresh Orange/Lime, Bay leaves',
'Cooking Oil / Lard, Salt'
],
steps: 'Cut pork into large uniform chunks, season with salt, and slow-cook until tender inside and golden-crisp on the outside. Shred to order and serve with fresh lime, cilantro & white onion.',
notes: 'Keep moist in braising juices during hot line service.'
},
{
id: 'rec-cochinita',
category: 'proteins',
name: 'Pork Cochinita Pibil (Yucatán Style)',
yieldText: '8 L Batch',
ingredients: [
'10 kg Pork',
'Achiote paste, citrus juice (orange & lime)',
'Garlic, Mexican oregano, cumin, salt',
'Pickled Red Onion (garnish)'
],
steps: 'Blend achiote paste with citrus juice, garlic, and spices. Marinate pork thoroughly and slow-braise until pull-apart tender. Shred and serve with pickled red onion.',
notes: 'Available for Tacos and Chilaquiles.'
},
{
id: 'rec-tinga-chicken',
category: 'proteins',
name: 'Chicken Tinga (Smoky Chipotle Tomato)',
yieldText: '8 L Batch',
ingredients: [
'10 kg Shredded Chicken',
'Roma Tomatoes, White Onion (sliced), Peeled Garlic',
'Chipotle in adobo, Knorr chicken seasoning, salt'
],
steps: 'Sauté sliced white onions until translucent. Blend roasted tomatoes, garlic, chipotle, and broth; simmer sauce until thickened, then fold in shredded chicken.',
notes: 'Pack up to 4 × 550g tubs for front retail fridge after production.'
},
{
id: 'rec-tinga-beef',
category: 'proteins',
name: 'Beef Tinga',
yieldText: '8 L Batch',
ingredients: [
'10 kg Slow-simmered Shredded Beef',
'Roma Tomatoes, White Onion, Chipotle broth, Garlic, Salt'
],
steps: 'Simmer shredded beef with sautéed onions and smoky chipotle-tomato broth until rich and well-coated.',
notes: 'Check liquid consistency before heating on the line.'
},
{
id: 'rec-chicken-plain',
category: 'proteins',
name: 'Chicken Plain (Pollo Deshebrado)',
yieldText: '6 L Batch',
ingredients: [
'8 kg Chicken breast/thighs',
'White Onion, Garlic, Bay leaf, Salt & Knorr'
],
steps: 'Poach chicken with aromatics until cooked through. Shred cleanly and keep lightly seasoned with reserved broth so it stays juicy for Enchiladas & Tacos.',
notes: 'Primary filling for Enchiladas & kid-friendly tacos.'
},
{
id: 'rec-rajas',
category: 'proteins',
name: 'Rajas con Champiñones (Vegetarian)',
yieldText: '6 L Batch',
ingredients: [
'1 Case Poblano Peppers (roasted, peeled & sliced)',
'2 Packs Fresh Mushrooms (500g ea)',
'White Onion, 1 Bag Frozen Corn, 1 Tub Sour Cream, Garlic, Salt'
],
steps: 'Char, sweat, peel, and slice poblano peppers into strips (rajas). Sauté onions, mushrooms, and corn, fold in rajas and sour cream over low heat until creamy.',
notes: 'Do not boil hard after adding cream to avoid splitting.'
},
{
id: 'rec-verde-cruda',
category: 'salsas',
name: 'Salsa Verde Cruda (Signature Creamy Avocado)',
yieldText: 'Batch / Retail Jars (Max 8 Jars)',
ingredients: [
'Raw Peeled Tomatillos, Ripe Avocado',
'Serrano Peppers, White Onion, Fresh Cilantro, Salt'
],
steps: 'Blend raw tomatillos, serrano peppers, onion, cilantro, and ripe avocado until silky smooth. Season with salt and chill immediately.',
notes: 'Never cook — keep tightly sealed and cold to preserve bright green color.'
},
{
id: 'rec-roja-picosa',
category: 'salsas',
name: 'Salsa Roja Picosa (Charred Tomato & Garlic)',
yieldText: 'Batch / Retail Jars (Max 8 Jars)',
ingredients: [
'Charred Roma Tomatoes, Fiery Green Jalapeños',
'Roasted Peeled Garlic, Salt'
],
steps: 'Char tomatoes, jalapeños, and garlic on flat-top grill until blistered. Blend to a robust salsa consistency and adjust salt.',
notes: 'Signature smoky & spicy house red salsa.'
},
{
id: 'rec-salsa-roja',
category: 'salsas',
name: 'Salsa Roja Clásica (Rustic Grilled)',
yieldText: 'Batch / Retail Jars (Max 8 Jars)',
ingredients: [
'Grilled Roma Tomatoes, Grilled White Onion',
'Green Jalapeños, Salt'
],
steps: 'Grill tomatoes, white onion, and jalapeños until lightly charred. Pulse coarsely for a rustic texture and season with salt.',
notes: 'Great for tacos and chilaquiles roja.'
},
{
id: 'rec-verde-classica',
category: 'salsas',
name: 'Salsa Verde Clásica / Enchiladas',
yieldText: 'Batch / Enchilada Sauce',
ingredients: [
'Simmered Tomatillos, White Onion, Serrano Peppers',
'Fresh Cilantro, Garlic, Knorr / Salt'
],
steps: 'Simmer tomatillos and serranos until just tender (do not burst). Blend with onion, garlic, and cilantro, then simmer briefly with seasoning.',
notes: 'Used for Verde Enchiladas, Chilaquiles Verde & retail jars.'
},
{
id: 'rec-beans-rice',
category: 'sides',
name: 'Refried Beans, Spicy Beans & Mexican Rice',
yieldText: 'Daily Hot Line & 550g Tubs',
ingredients: [
'Pinto Beans (25lb Sack), White Onion, Garlic, Oil, Jalapeño (for Spicy)',
'Parboiled Rice (25lb Sack), Del Fuerte Pure Tomate, Knorr, Onion & Garlic'
],
steps: 'Cook pinto beans x2 ahead of production, mash and fry with onion/oil (split batch and blend jalapeño for Spicy Refried Beans). Toast parboiled rice in oil, add blended tomato purée + onion/garlic + seasoned water, cover and steam.',
notes: 'Label cooled containers with green tape & date.'
},
{
id: 'rec-tamales',
category: 'sides',
name: 'Steamed Tamales (Verde Chicken & Roja Beef)',
yieldText: '20 pcs Red / 20 pcs Green',
ingredients: [
'Seasoned Corn Masa Dough, Banana Leaves',
'Shredded Chicken + Verde Sauce (Green) / Slow-cooked Beef + Red Chile Sauce (Red)'
],
steps: 'Spread seasoned masa evenly onto prepared banana leaf squares, top with Verde Chicken or Roja Beef filling, fold neatly, and steam in Instant Pots until masa pulls cleanly from leaf.',
notes: 'Count up to 20 pcs each on Daily Count.'
}
];
function filterRecipesCategory(cat, btnEl) {
currentRecipeCategory = cat;
const wrap = document.getElementById('recipes-cat-filters');
if (wrap) {
wrap.querySelectorAll('.training-filter-btn').forEach(b => b.classList.remove('active'));
}
if (btnEl) btnEl.classList.add('active');
renderRecipesView();
}
function renderRecipesView() {
const container = document.getElementById('recipes-cards-container');
if (!container) return;
const roleType = getUserRoleType(currentLoggedInUser);
if (roleType === 'temp_stock_count') {
container.innerHTML = `<div class="history-card" style="color:var(--text-muted); font-size:13px;">Recipes are not available during temporary stock count sessions.</div>`;
return;
}
const query = (document.getElementById('recipes-search-input')?.value || '').trim().toLowerCase();
const filtered = (houseRecipes || []).filter(r => {
if (currentRecipeCategory !== 'all' && r.category !== currentRecipeCategory) return false;
if (!query) return true;
const hay = `${r.name} ${r.yieldText || ''} ${(r.ingredients || []).join(' ')} ${r.steps || ''} ${r.notes || ''}`.toLowerCase();
return hay.includes(query);
});
if (filtered.length === 0) {
container.innerHTML = `<div class="history-card" style="color:var(--text-muted); font-size:13px;">No recipes match your search. Tap <strong>+ Add Recipe</strong> to create one.</div>`;
return;
}
const catBadge = {
proteins: { label: 'PROTEIN', col: 'var(--brand-red)' },
salsas: { label: 'SALSA', col: 'var(--green-zone)' },
sides: { label: 'SIDE / TAMALES', col: 'var(--amber-zone)' }
};
container.innerHTML = filtered.map(r => {
const meta = catBadge[r.category] || { label: 'RECIPE', col: 'var(--brand-teal)' };
const detailId = `rec-body-${r.id}`;
return `
<div class="recipe-card" style="border-left:4px solid ${meta.col};">
<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; cursor:pointer;" onclick="const el=document.getElementById('${detailId}'); if(el) el.style.display = el.style.display === 'none' ? 'block' : 'none';">
<div style="flex:1; min-width:0;">
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:3px;">
<span style="font-size:9.5px; font-weight:800; color:${meta.col}; border:1px solid ${meta.col}; padding:1px 6px; border-radius:999px;">${meta.label}</span>
${r.yieldText ? `<span style="font-size:10.5px; color:var(--text-muted); font-weight:700;">Yield: ${r.yieldText}</span>` : ''}
</div>
<div style="font-size:15.5px; font-weight:800; color:var(--text-main);">${r.name}</div>
</div>
<div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
<button type="button" onclick="event.stopPropagation(); promptAddOrEditRecipe('${r.id}');" style="background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--brand-teal); font-size:11px; font-weight:800; padding:3px 8px; border-radius:6px; cursor:pointer;">✎ Edit</button>
<button type="button" onclick="event.stopPropagation(); deleteHouseRecipe('${r.id}');" style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.35); color:var(--red-zone); font-size:11px; font-weight:900; padding:3px 7px; border-radius:6px; cursor:pointer;">✕</button>
</div>
</div>
<div id="${detailId}" style="margin-top:10px; padding-top:10px; border-top:1px solid var(--card-border);">
<div style="font-size:10.5px; font-weight:800; color:var(--brand-teal); text-transform:uppercase; margin-bottom:4px;">Ingredients</div>
<ul style="margin:0 0 10px 16px; font-size:12.5px; color:var(--text-main); line-height:1.45;">
${(r.ingredients || []).map(ing => `<li>${ing}</li>`).join('')}
</ul>
<div style="font-size:10.5px; font-weight:800; color:var(--brand-teal); text-transform:uppercase; margin-bottom:4px;">Preparation / Method</div>
<p style="font-size:12.5px; color:var(--text-secondary); line-height:1.5; margin-bottom:${r.notes ? '8px' : '0'};">${r.steps || ''}</p>
${r.notes ? `<div style="font-size:11.5px; color:var(--amber-zone); background:rgba(245,158,11,0.10); border-left:3px solid var(--amber-zone); padding:6px 9px; border-radius:6px;"><strong>Chef Note:</strong> ${r.notes}</div>` : ''}
</div>
</div>
`;
}).join('');
}
function promptAddOrEditRecipe(recId) {
const existing = recId ? (houseRecipes || []).find(r => r.id === recId) : null;
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `
<div style="display:flex; flex-direction:column; gap:8px;">
<input type="text" id="rec-inp-name" class="notes-box" style="min-height:38px; margin-bottom:0; padding:8px;" placeholder="Recipe Name (e.g. Birria Stew)" value="${existing ? existing.name.replace(/"/g, '&quot;') : ''}">
<div style="display:flex; gap:8px;">
<select id="rec-inp-cat" class="notes-box" style="flex:1; min-height:38px; margin-bottom:0; padding:6px;">
<option value="proteins" ${existing && existing.category === 'proteins' ? 'selected' : ''}>Proteins</option>
<option value="salsas" ${existing && existing.category === 'salsas' ? 'selected' : ''}>Salsas</option>
<option value="sides" ${existing && existing.category === 'sides' ? 'selected' : ''}>Sides & Tamales</option>
</select>
<input type="text" id="rec-inp-yield" class="notes-box" style="flex:1; min-height:38px; margin-bottom:0; padding:8px;" placeholder="Batch Yield (e.g. 10 L)" value="${existing ? (existing.yieldText || '').replace(/"/g, '&quot;') : ''}">
</div>
<textarea id="rec-inp-ing" class="notes-box" style="min-height:76px; margin-bottom:0; font-size:12.5px;" placeholder="Ingredients (one per line)">${existing ? (existing.ingredients || []).join('\n') : ''}</textarea>
<textarea id="rec-inp-steps" class="notes-box" style="min-height:76px; margin-bottom:0; font-size:12.5px;" placeholder="Preparation steps & method">${existing ? (existing.steps || '') : ''}</textarea>
<input type="text" id="rec-inp-notes" class="notes-box" style="min-height:36px; margin-bottom:0; padding:8px; font-size:12.5px;" placeholder="Optional chef note" value="${existing ? (existing.notes || '').replace(/"/g, '&quot;') : ''}">
</div>
`;
}
showModal({
title: existing ? 'Edit House Recipe' : 'Add New House Recipe',
text: 'Saved automatically for Kitchen & Admin profiles:',
type: 'custom-editor',
showCancel: true,
confirmLabel: existing ? 'Save Recipe ✓' : 'Create Recipe ✓',
onConfirm: () => {
const name = (document.getElementById('rec-inp-name')?.value || '').trim();
if (!name) return;
const cat = document.getElementById('rec-inp-cat')?.value || 'proteins';
const yieldText = (document.getElementById('rec-inp-yield')?.value || '').trim();
const ings = (document.getElementById('rec-inp-ing')?.value || '').split('\n').map(s => s.trim()).filter(Boolean);
const steps = (document.getElementById('rec-inp-steps')?.value || '').trim();
const notes = (document.getElementById('rec-inp-notes')?.value || '').trim();
if (existing) {
existing.name = name;
existing.category = cat;
existing.yieldText = yieldText;
existing.ingredients = ings;
existing.steps = steps;
existing.notes = notes;
} else {
houseRecipes.unshift({
id: 'rec-' + Date.now(),
name,
category: cat,
yieldText,
ingredients: ings,
steps,
notes
});
}
saveSombrerosState();
renderRecipesView();
}
});
}
function deleteHouseRecipe(recId) {
const idx = (houseRecipes || []).findIndex(r => r.id === recId);
if (idx === -1) return;
showModal({
title: 'Delete Recipe',
text: `Remove "${houseRecipes[idx].name}" from House Recipes?`,
type: 'info',
showCancel: true,
confirmLabel: 'Delete',
onConfirm: () => {
houseRecipes.splice(idx, 1);
saveSombrerosState();
renderRecipesView();
}
});
}
function triggerSideMenuBounceHint() {
const sideMenu = document.getElementById('sideMenu');
const ham = document.querySelector('#main-nav .hamburger');
const isSleek = document.body.classList.contains('studio-shell');
if (isSleek) {
const railBtn = document.getElementById('studio-rail-toggle-btn');
const wasCollapsed = document.body.classList.contains('studio-rail-collapsed');
if (wasCollapsed) {
document.body.classList.remove('studio-rail-collapsed');
setTimeout(() => {
document.body.classList.add('studio-rail-collapsed');
}, 1150);
}
if (railBtn) {
railBtn.classList.add('menu-btn-pulse');
setTimeout(() => railBtn.classList.remove('menu-btn-pulse'), 2800);
}
return;
}
if (sideMenu && !sideMenu.classList.contains('open')) {
sideMenu.classList.remove('menu-peek-bounce');
void sideMenu.offsetWidth;
sideMenu.classList.add('menu-peek-bounce');
setTimeout(() => {
sideMenu.classList.remove('menu-peek-bounce');
}, 1650);
}
if (ham) {
ham.classList.remove('menu-btn-pulse');
void ham.offsetWidth;
ham.classList.add('menu-btn-pulse');
setTimeout(() => ham.classList.remove('menu-btn-pulse'), 2800);
}
}
let _activeTourStep = 0;
let _activeTourStepsList = [];
let _activeTourUser = '';
function getRoleTourSteps(userName) {
const role = getUserRoleType(userName);
if (role === 'admin') {
return [
{
title: `Welcome, ${userName} (Admin Quick Tour)`,
icon: '★',
body: 'Use the top Admin View bar to switch between your Admin Overview, Kitchen View, or Cashier View anytime. The 4 top KPI cards open instant live reports for Low Prep, Orders Today, Checklists, and Low Store Supplies.'
},
{
title: 'Side Menu (☰) — Full Store Navigation',
icon: '☰',
body: 'Tap the ☰ button in the top-left corner to open the Side Menu. From there you can jump to Daily Counts, Kitchen Orders, House Recipes, FOH/BOH Supplies, Shift Checklists, Staff Schedule, and Admin Settings.'
},
{
title: 'Incoming Orders & Supplies Below Par',
icon: '✉',
body: 'Scroll below the Kitchen Chart to review Shift Checklists (separated by Kitchen/Cashier & Daily/Weekly), track Incoming Orders (Requested → Ordered → Received / Missing), and tap + on Low Supplies to email vendors.'
},
{
title: 'Admin Settings & Staff PINs',
icon: '⚙',
body: 'Inside App Settings (☰ → App Settings), only Admins can manage Staff PINs, Vendor Emails, Par Levels, Overdue Alert Days, and reset this Quick Tour for any staff member.'
}
];
}
if (role === 'kitchen') {
return [
{
title: `Welcome, ${userName} (Chef Quick Tour)`,
icon: '🌮',
body: 'Your Home Dashboard shows your live Cooked Proteins, Beans, Rice & Tamales chart, quick Start Daily Count button, and your Daily/Weekly Kitchen Checklist right underneath.'
},
{
title: 'Side Menu (☰) — Orders, Containers & Recipes',
icon: '☰',
body: 'Tap the ☰ button in the top-left corner anytime to open the Side Menu! Inside you will find Daily Inventory Count, Kitchen Order Form (with exact weights/units on every button), BOH Containers, and House Recipes.'
},
{
title: 'Daily Count & Easy Order Buttons',
icon: '📋',
body: 'At 4:00 PM, tap "Start Daily Count" to log liter & tamale levels. Any low item automatically builds your supplier order, and every quick-add veggie/pantry button shows the exact weight or pack size you are adding.'
},
{
title: 'Language (EN|ES) & Help Tips',
icon: '🌐',
body: 'Tap EN|ES at the top right to switch the whole app between English and Español. You can replay this tour anytime in App Settings.'
}
];
}
return [
{
title: `Welcome, ${userName} (Cashier Quick Tour)`,
icon: '✨',
body: 'Your Home Dashboard puts everything for your shift in one place: your active Shift Checklist + Admin Requests at the top, Cashier Veggie & Fridge Orders in the middle, and your Weekly Shift Schedule below.'
},
{
title: 'Side Menu (☰) — Don’t Miss It!',
icon: '☰',
body: 'Tap the ☰ button in the top-left corner to open the Side Menu. Use it to access FOH Store Supplies Count & Order, full Shift Checklists, Video Training Guides, Team Ideas, and the full Team Schedule.'
},
{
title: 'Ticking Checklists & Requesting Veggies',
icon: '✓',
body: 'Tick each task box as you finish it and tap Submit Checklist at the end of your shift. Running low on cilantro, limes, or retail salsa jars? Tap any item in the Veggie & Fridge card to notify management.'
},
{
title: 'Language (EN|ES) & Switching Staff',
icon: '🌐',
body: 'Tap EN|ES at the top right to switch between English and Español, and tap your name badge at the top right when handing the tablet to the next cashier.'
}
];
}
function maybeLaunchFirstTimeTour(userName) {
if (!userName) return;
// Strictly opt-in: ONLY launch automatically if this user is explicitly queued in tourPendingUsers (brand-new staff or manually enabled 1x by Admin in Settings)
if (!tourPendingUsers || !tourPendingUsers[userName]) return;
delete tourPendingUsers[userName];
tourCompletedUsers[userName] = true;
try { safeStorageSet(SOMBREROS_LOCAL_TOUR_DONE_KEY, JSON.stringify(tourCompletedUsers)); } catch (e) {}
saveSombrerosState();
setTimeout(() => {
startUserQuickTour(userName, false);
}, 1400);
}
function cleanupAnchoredTourBubble() {
const existing = document.getElementById('anchored-tour-overlay');
if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
}
function resolveTourAnchorElement(userName, stepIdx) {
const role = getUserRoleType(userName);
const isSleek = document.body.classList.contains('studio-shell');
const menuBtn = isSleek
? document.getElementById('studio-rail-toggle-btn')
: document.querySelector('#main-nav .hamburger');
const langBtn = isSleek
? document.getElementById('studio-lang-btn')
: document.getElementById('header-lang-btn');
if (stepIdx === 0) {
return menuBtn || document.body;
}
if (stepIdx === 1) {
if (role === 'admin') return document.getElementById('admin-command-center-wrap') || document.querySelector('.levels-widget');
if (role === 'kitchen') return document.querySelector('.levels-widget');
return document.getElementById('cashier-home-checklist-card') || document.querySelector('.levels-widget');
}
if (stepIdx === 2) {
if (role === 'admin') return document.getElementById('admin-overview-panels') || document.querySelector('.levels-widget');
if (role === 'kitchen') return document.querySelector('.home-btn-group .primary') || document.querySelector('.levels-widget');
return document.getElementById('cashier-home-veggie-card') || document.querySelector('.levels-widget');
}
return langBtn || document.getElementById('header-user-pill') || menuBtn;
}
function startUserQuickTour(userName, isReplay = false) {
_activeTourUser = userName || currentLoggedInUser;
_activeTourStepsList = getRoleTourSteps(_activeTourUser);
_activeTourStep = 0;
renderTourModalStep();
}
function renderTourModalStep() {
cleanupAnchoredTourBubble();
const step = _activeTourStepsList[_activeTourStep];
if (!step) return;
const total = _activeTourStepsList.length;
const isLast = _activeTourStep === total - 1;
const targetEl = resolveTourAnchorElement(_activeTourUser, _activeTourStep);
const rect = targetEl ? targetEl.getBoundingClientRect() : null;
const wrap = document.createElement('div');
wrap.id = 'anchored-tour-overlay';
wrap.className = 'tour-bubble-layer';
const hasValidBox = rect && rect.width > 0 && rect.height > 0 && rect.bottom >= 0 && rect.top <= window.innerHeight;
let spotHtml = '';
if (hasValidBox) {
const pad = 4;
const left = Math.max(4, rect.left - pad);
const top = Math.max(4, rect.top - pad);
const width = Math.min(window.innerWidth - left - 4, rect.width + pad * 2);
const height = Math.min(window.innerHeight - top - 4, rect.height + pad * 2);
spotHtml = `<div class="tour-spotlight-ring" style="left:${left}px; top:${top}px; width:${width}px; height:${height}px;"></div>`;
}
const dotsHtml = _activeTourStepsList.map((_, i) => `<span class="tour-step-dot ${i === _activeTourStep ? 'active' : ''}"></span>`).join('');
const backLabel = _activeTourStep === 0 ? 'Skip' : 'Back';
const nextLabel = isLast ? 'Done ✓' : 'Next ➔';
wrap.innerHTML = `
${spotHtml}
<div id="tour-pointer-arrow" class="tour-bubble-pointer" style="display:none;"></div>
<div id="tour-speech-box" class="tour-speech-bubble" style="top:72px; left:16px;">
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:5px;">
<span style="font-size:10px; font-weight:800; color:#38BDF8; text-transform:uppercase; letter-spacing:0.06em;">Tip ${_activeTourStep + 1} of ${total}</span>
<button type="button" id="tour-close-x-btn" style="background:none; border:none; color:var(--text-muted); font-size:14px; font-weight:800; cursor:pointer; line-height:1;">✕</button>
</div>
<div style="font-size:13.5px; font-weight:800; margin-bottom:5px;">${step.title}</div>
<p style="font-size:12px; color:var(--text-secondary); margin-bottom:10px;">${step.body}</p>
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
<div class="tour-step-dots" style="margin:0;">${dotsHtml}</div>
<div style="display:flex; gap:6px;">
<button type="button" id="tour-back-btn" style="background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--text-main); padding:5px 10px; border-radius:8px; font-size:11.5px; font-weight:700; cursor:pointer;">${backLabel}</button>
<button type="button" id="tour-next-btn" style="background:#2563EB; border:none; color:#FFFFFF; padding:5px 12px; border-radius:8px; font-size:11.5px; font-weight:800; cursor:pointer;">${nextLabel}</button>
</div>
</div>
</div>
`;
document.body.appendChild(wrap);
const boxEl = document.getElementById('tour-speech-box');
const ptrEl = document.getElementById('tour-pointer-arrow');
if (boxEl && ptrEl && hasValidBox) {
const boxRect = boxEl.getBoundingClientRect();
const bWidth = Math.min(320, window.innerWidth - 24);
const bHeight = boxRect.height || 165;
let bubbleTop = rect.bottom + 12;
let bubbleLeft = rect.left;
let ptrClass = 'point-up';
let ptrTop = rect.bottom + 6;
let ptrLeft = Math.min(window.innerWidth - 24, Math.max(16, rect.left + rect.width / 2 - 6));
if (bubbleTop + bHeight > window.innerHeight - 16) {
bubbleTop = Math.max(12, rect.top - bHeight - 12);
ptrClass = 'point-down';
ptrTop = bubbleTop + bHeight - 6;
}
if (bubbleLeft + bWidth > window.innerWidth - 12) {
bubbleLeft = Math.max(12, window.innerWidth - bWidth - 12);
}
if (bubbleLeft < 12) bubbleLeft = 12;
boxEl.style.left = `${bubbleLeft}px`;
boxEl.style.top = `${bubbleTop}px`;
ptrEl.className = `tour-bubble-pointer ${ptrClass}`;
ptrEl.style.left = `${ptrLeft}px`;
ptrEl.style.top = `${ptrTop}px`;
ptrEl.style.display = 'block';
}
const finishOrSkip = () => {
tourCompletedUsers[_activeTourUser] = true;
saveSombrerosState();
cleanupAnchoredTourBubble();
};
document.getElementById('tour-close-x-btn')?.addEventListener('click', finishOrSkip);
document.getElementById('tour-back-btn')?.addEventListener('click', () => {
if (_activeTourStep === 0) {
finishOrSkip();
} else {
_activeTourStep--;
renderTourModalStep();
}
});
document.getElementById('tour-next-btn')?.addEventListener('click', () => {
if (isLast) {
finishOrSkip();
} else {
_activeTourStep++;
renderTourModalStep();
}
});
}
function resetStaffOnboardingTour(empNameOrNull) {
requireManagerPIN(() => {
if (empNameOrNull) {
const wasQueued = Boolean(tourPendingUsers && tourPendingUsers[empNameOrNull]);
if (wasQueued) {
delete tourPendingUsers[empNameOrNull];
tourCompletedUsers[empNameOrNull] = true;
showTopToast({
title: '✓ Tour Cancelled',
message: `${empNameOrNull} will no longer see the one-time Tips & Tour on next login.`,
variant: 'ordered',
durationMs: 2600
});
} else {
tourPendingUsers[empNameOrNull] = true;
delete tourCompletedUsers[empNameOrNull];
showTopToast({
title: '✓ 1× Tips & Tour Enabled',
message: `${empNameOrNull} will see the Quick Tour once on their next PIN login.`,
variant: 'procedure',
durationMs: 2800
});
}
} else {
(employees || []).filter(e => e && e !== 'Open Shift').forEach(emp => {
tourPendingUsers[emp] = true;
delete tourCompletedUsers[emp];
});
showTopToast({
title: '✓ 1× Tour Enabled for All Staff',
message: 'Every staff member will see the Quick Tour once on their next PIN login.',
variant: 'procedure',
durationMs: 3000
});
}
try { safeStorageSet(SOMBREROS_LOCAL_TOUR_DONE_KEY, JSON.stringify(tourCompletedUsers)); } catch (e) {}
saveSombrerosState();
renderSettingsView();
});
}
const _v80OrigRenderSettings = renderSettingsView;
renderSettingsView = function() {
_v80OrigRenderSettings();
const roleType = getUserRoleType(currentLoggedInUser);
const isAdmin = roleType === 'admin';
const isKitchen = isAdmin || roleType === 'kitchen';
const legacyCatBox = document.getElementById('settings-comprehensive-catalogs-box');
if (legacyCatBox) legacyCatBox.style.display = 'none';
document.querySelectorAll('#view-settings .settings-admin-only').forEach(el => {
el.classList.toggle('settings-hidden', !isAdmin);
});
document.querySelectorAll('#view-settings .settings-kitchen-only').forEach(el => {
el.classList.toggle('settings-hidden', !isKitchen);
});
const suWrap = document.getElementById('settings-supply-pars-wrap');
if (suWrap) {
if (!isAdmin && !isKitchen) {
suWrap.innerHTML = '';
} else {
const buildDeptParRows = (deptKey, title) => {
const items = departmentCatalogs[deptKey] || [];
return `
<div class="section-title" style="margin-top:20px;">${title}</div>
${items.map((it, idx) => {
const stepAttr = it.stepMode === 'quarters' ? '0.25' : '1';
const cUnit = it.countUnit || it.unit;
const oUnit = it.orderUnit || it.unit;
return `
<div class="item-row" style="padding:10px 14px;">
<div class="item-info">
<span class="item-name" style="font-size:13.5px;">${tItem(it.name)}</span>
<span class="item-unit">Count: ${cUnit} • Order: ${oUnit}</span>
</div>
<div style="display:flex; align-items:center; gap:6px;">
<span style="font-size:11px; color:var(--text-muted);">Par:</span>
<input type="number" step="${stepAttr}" min="0" value="${it.par}" class="settings-input" style="width:68px;" onchange="departmentCatalogs['${deptKey}'][${idx}].par = Number(this.value) || 0; saveSombrerosState();">
</div>
</div>
`;
}).join('')}
`;
};
suWrap.innerHTML = (isAdmin ? buildDeptParRows('foh-single', 'FOH Store Supplies Par Levels') : '') +
buildDeptParRows('boh-single', 'BOH Kitchen Containers Par Levels');
}
}
const ovInp = document.getElementById('settings-overdue-days');
if (ovInp) ovInp.value = overdueAlertDays;
const tourResetEl = document.getElementById('settings-tour-reset-list');
if (tourResetEl && isAdmin) {
const staffList = employees.filter(e => e !== 'Open Shift');
tourResetEl.innerHTML = staffList.map(emp => {
const queued = Boolean(tourPendingUsers && tourPendingUsers[emp]);
const esc = emp.replace(/'/g, "\\'");
return `
<button type="button" onclick="resetStaffOnboardingTour('${esc}')" style="background:${queued ? 'rgba(56,189,248,0.16)' : 'var(--bg-layer-2)'}; border:1px solid ${queued ? '#38BDF8' : 'var(--card-border)'}; color:${queued ? '#38BDF8' : 'var(--text-main)'}; padding:5px 10px; border-radius:999px; font-size:11px; font-weight:700; cursor:pointer;">
${emp}: ${queued ? 'Queued (1× Next Login) ✕' : 'Off · Enable 1×'}
</button>
`;
}).join('');
}
};
(function generateSombrerosTouchIcon() {
try {
const c = document.createElement('canvas');
c.width = 180;
c.height = 180;
const ctx = c.getContext('2d');
if (!ctx) return;
ctx.fillStyle = '#FF5A5F';
ctx.fillRect(0, 0, 180, 180);
ctx.fillStyle = '#FFFFFF';
ctx.font = '900 22px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif';
ctx.textAlign = 'center';
ctx.textBaseline = 'middle';
ctx.fillText('SOMBREROS', 90, 78);
ctx.fillStyle = '#FFFFFF';
ctx.fillRect(26, 100, 128, 22);
ctx.fillStyle = '#FF5A5F';
ctx.font = '800 9.5px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif';
ctx.fillText('OPERATIONS HUB', 90, 111);
const pngUrl = c.toDataURL('image/png');
let link = document.querySelector('link[rel="apple-touch-icon"]');
if (!link) {
link = document.createElement('link');
link.rel = 'apple-touch-icon';
document.head.appendChild(link);
}
link.href = pngUrl;
} catch (e) {}
})();
let isTrainingPracticeMode = false;
let _trainingModeSnapshot = null;
function cloneStateSnapshot() {
return {
countState: JSON.parse(JSON.stringify(countState || {})),
activeOrderMeats: JSON.parse(JSON.stringify(activeOrderMeats || {})),
activeAutoVeggies: JSON.parse(JSON.stringify(activeAutoVeggies || {})),
activeManualVeggies: JSON.parse(JSON.stringify(activeManualVeggies || {})),
deptOrdersState: JSON.parse(JSON.stringify(deptOrdersState || {})),
activeSingleUseReviewOrder: JSON.parse(JSON.stringify(activeSingleUseReviewOrder || {})),
departmentCatalogs: JSON.parse(JSON.stringify(departmentCatalogs || {})),
sessionHistory: JSON.parse(JSON.stringify(sessionHistory || [])),
hasOrderedToday: Boolean(hasOrderedToday),
meatOrderedInSession: JSON.parse(JSON.stringify(meatOrderedInSession || {})),
recentlyOrderedItems: JSON.parse(JSON.stringify(recentlyOrderedItems || {})),
singleUseOrderedTracker: JSON.parse(JSON.stringify(singleUseOrderedTracker || {})),
checklistProgressState: JSON.parse(JSON.stringify(checklistProgressState || {})),
checklistNotesState: JSON.parse(JSON.stringify(checklistNotesState || {})),
checklistSubmissionsLog: JSON.parse(JSON.stringify(checklistSubmissionsLog || [])),
checklistHistoryArchive: JSON.parse(JSON.stringify(checklistHistoryArchive || [])),
completedChecklistsToday: JSON.parse(JSON.stringify(completedChecklistsToday || {})),
managerDailyRequests: JSON.parse(JSON.stringify(managerDailyRequests || [])),
teamFeedbackItems: JSON.parse(JSON.stringify(teamFeedbackItems || [])),
currentSchedule: JSON.parse(JSON.stringify(currentSchedule || [])),
houseRecipes: JSON.parse(JSON.stringify(houseRecipes || [])),
cashOutEntries: JSON.parse(JSON.stringify(cashOutEntries || [])),
cashOutBankDeposits: JSON.parse(JSON.stringify(cashOutBankDeposits || [])),
cashOutActiveChangeRequests: JSON.parse(JSON.stringify(cashOutActiveChangeRequests || {})),
auphanProductPhotoIndex: JSON.parse(JSON.stringify(auphanProductPhotoIndex || {})),
productNameOverrides: JSON.parse(JSON.stringify(productNameOverrides || {})),
hiddenCatalogItems: JSON.parse(JSON.stringify(hiddenCatalogItems || {})),
customCatalogItems: JSON.parse(JSON.stringify(customCatalogItems || [])),
useAuphanNamesForPackagingEmails: Boolean(useAuphanNamesForPackagingEmails),
cateringEvents: JSON.parse(JSON.stringify(cateringEvents || [])),
cateringPricingConfig: Object.assign({}, cateringPricingConfig || {}),
cateringMatrix: (typeof cateringMatrixData === 'object' && cateringMatrixData) ? JSON.parse(JSON.stringify(cateringMatrixData)) : null,
businessBaseline: JSON.parse(JSON.stringify(businessBaseline || {})),
expirationItems: JSON.parse(JSON.stringify(expirationItems || [])),
expirationInspections: JSON.parse(JSON.stringify(expirationInspections || [])),
expirationDiscountRules: JSON.parse(JSON.stringify(expirationDiscountRules || [])),
expirationDiscountProfiles: JSON.parse(JSON.stringify(expirationDiscountProfiles || {})),
timesheetEntries: JSON.parse(JSON.stringify(timesheetEntries || [])),
timesheetPayRuns: JSON.parse(JSON.stringify(timesheetPayRuns || [])),
timesheetConfig: JSON.parse(JSON.stringify(timesheetConfig || {}))
};
}
function restoreStateSnapshot(snap) {
if (!snap) return;
countState = snap.countState;
activeOrderMeats = snap.activeOrderMeats;
activeAutoVeggies = snap.activeAutoVeggies;
activeManualVeggies = snap.activeManualVeggies;
deptOrdersState = snap.deptOrdersState;
activeSingleUseReviewOrder = snap.activeSingleUseReviewOrder;
departmentCatalogs = snap.departmentCatalogs;
sessionHistory = snap.sessionHistory;
hasOrderedToday = snap.hasOrderedToday;
meatOrderedInSession = snap.meatOrderedInSession;
recentlyOrderedItems = snap.recentlyOrderedItems;
singleUseOrderedTracker = snap.singleUseOrderedTracker;
checklistProgressState = snap.checklistProgressState;
checklistNotesState = snap.checklistNotesState;
checklistSubmissionsLog = snap.checklistSubmissionsLog;
if (Array.isArray(snap.checklistHistoryArchive)) checklistHistoryArchive = snap.checklistHistoryArchive;
completedChecklistsToday = snap.completedChecklistsToday;
managerDailyRequests = snap.managerDailyRequests;
teamFeedbackItems = snap.teamFeedbackItems;
currentSchedule = snap.currentSchedule;
houseRecipes = snap.houseRecipes;
if (Array.isArray(snap.cashOutEntries)) cashOutEntries = snap.cashOutEntries;
if (Array.isArray(snap.cashOutBankDeposits)) cashOutBankDeposits = snap.cashOutBankDeposits;
if (Array.isArray(snap.expirationItems)) expirationItems = snap.expirationItems;
if (Array.isArray(snap.expirationInspections)) expirationInspections = snap.expirationInspections;
if (snap.expirationDiscountProfiles) expirationDiscountProfiles = normalizeExpirationProfiles(snap.expirationDiscountProfiles);
if (Array.isArray(snap.timesheetEntries)) timesheetEntries = snap.timesheetEntries;
if (Array.isArray(snap.timesheetPayRuns)) timesheetPayRuns = snap.timesheetPayRuns;
if (snap.timesheetConfig) timesheetConfig = snap.timesheetConfig;
if (snap.productNameOverrides) productNameOverrides = snap.productNameOverrides;
if (snap.hiddenCatalogItems) hiddenCatalogItems = snap.hiddenCatalogItems;
if (Array.isArray(snap.customCatalogItems)) customCatalogItems = snap.customCatalogItems;
if (typeof snap.useAuphanNamesForPackagingEmails === 'boolean') useAuphanNamesForPackagingEmails = snap.useAuphanNamesForPackagingEmails;
if (typeof syncDepartmentCatalogsWithUserCustomization === 'function') syncDepartmentCatalogsWithUserCustomization();
if (typeof applyKitchenOrderButtonsCustomization === 'function') applyKitchenOrderButtonsCustomization();
}
function toggleTrainingPracticeMode(forceState) {
const nextMode = typeof forceState === 'boolean' ? forceState : !isTrainingPracticeMode;
if (nextMode === isTrainingPracticeMode) return;
if (nextMode) {
_trainingModeSnapshot = cloneStateSnapshot();
isTrainingPracticeMode = true;
document.body.classList.add('training-practice-mode');
if (typeof updateMenuTrainingButtonUI === 'function') updateMenuTrainingButtonUI(true);
showTopToast({
title: currentLang === 'es' ? 'Modo de Entrenamiento' : 'Training Mode Active',
message: currentLang === 'es'
? 'Estás en modo de práctica: no se puede enviar nada ni guardar cambios en el sistema.'
: 'This is training mode — nothing can be submitted or saved to the back end while you practice.',
variant: 'amber',
durationMs: 4200,
sticky: false
});
} else {
isTrainingPracticeMode = false;
document.body.classList.remove('training-practice-mode');
if (typeof updateMenuTrainingButtonUI === 'function') updateMenuTrainingButtonUI(false);
if (_trainingModeSnapshot) {
restoreStateSnapshot(_trainingModeSnapshot);
_trainingModeSnapshot = null;
}
renderHomeDashboard();
if (document.getElementById('view-training')?.classList.contains('active')) renderTrainingGuides();
if (document.getElementById('view-foh-single')?.classList.contains('active')) renderSingleUseAuditList('foh-single');
if (document.getElementById('view-boh-single')?.classList.contains('active')) renderSingleUseAuditList('boh-single');
showTopToast({
title: currentLang === 'es' ? 'Modo de Entrenamiento Desactivado' : 'Exited Training Mode',
message: currentLang === 'es'
? 'Se descartaron las pruebas y volviste al estado real.'
: 'Practice changes cleared — back to live operations.',
variant: 'ordered',
durationMs: 2800,
sticky: false
});
}
}
function notifyTrainingModeBlocked() {
showTopToast({
title: currentLang === 'es' ? 'Modo de Entrenamiento' : 'Training Mode',
message: currentLang === 'es'
? 'Modo de práctica: no se envían pedidos ni se guardan datos en el back end.'
: 'Training mode — submissions and back-end changes are disabled while practicing.',
variant: 'amber',
durationMs: 3600,
sticky: false
});
}
const _v83OrigSaveState = saveSombrerosState;
saveSombrerosState = function() {
if (isTrainingPracticeMode) return;
return _v83OrigSaveState.apply(this, arguments);
};
const _v83OrigPushCloud = pushSombrerosStateToCloud;
pushSombrerosStateToCloud = function() {
if (isTrainingPracticeMode) return;
return _v83OrigPushCloud.apply(this, arguments);
};
const _v83OrigGmailDrafts = triggerCloudGmailDraftsCreation;
triggerCloudGmailDraftsCreation = function() {
if (isTrainingPracticeMode) return;
return _v83OrigGmailDrafts.apply(this, arguments);
};
const _v83OrigSubmitFinalOrder = submitFinalOrder;
submitFinalOrder = function() {
if (isTrainingPracticeMode) {
notifyTrainingModeBlocked();
return;
}
return _v83OrigSubmitFinalOrder.apply(this, arguments);
};
const _v83OrigSubmitDeptOrder = submitDepartmentOrder;
submitDepartmentOrder = function() {
if (isTrainingPracticeMode) {
notifyTrainingModeBlocked();
return;
}
return _v83OrigSubmitDeptOrder.apply(this, arguments);
};
const _v83OrigSubmitSingleUse = submitSingleUseCountAndOrder;
submitSingleUseCountAndOrder = function() {
if (isTrainingPracticeMode) {
notifyTrainingModeBlocked();
return;
}
return _v83OrigSubmitSingleUse.apply(this, arguments);
};
const _v83OrigSubmitSOP = submitSOPChecklist;
submitSOPChecklist = function() {
if (isTrainingPracticeMode) {
notifyTrainingModeBlocked();
return;
}
return _v83OrigSubmitSOP.apply(this, arguments);
};
const CASHOUT_FLOAT_AMOUNT = 300;
const CASHOUT_FLOAT_DENOMS = [
{ id: '100', val: 100 },
{ id: '50',  val: 50 },
{ id: '20',  val: 20 },
{ id: '10',  val: 10 },
{ id: '5',   val: 5 },
{ id: '2',   val: 2 },
{ id: '1',   val: 1 },
{ id: '025', val: 0.25 },
{ id: '010', val: 0.10 },
{ id: '005', val: 0.05 }
];
let cashOutEntries = [];
let cashOutBankDeposits = [];
let cashOutAdminSubTab = 'envelopes';
let cashOutAdminEnvelopeFilter = 'unbanked';
let cashOutBatchSelectedIds = {};
let cashOutDepositBatchDenoms = { '005': '', '010': '', '025': '', '1': '', '2': '', '5': '', '10': '', '20': '', '50': '', '100': '' };
let cashOutBatchChefPayout = '';
let cashOutBatchChefNote = '';
let cashOutBatchChefFrom = '';
let cashOutBatchChefTo = '';
let cashOutBatchExtraPayouts = [{ category: 'Training / Payroll', desc: '', amount: '' }];
let cashOutLedgerMonth = '';
const SOMBREROS_CASHOUT_VAULT_KEY = 'sombreros_cashout_vault_v1';
const SOMBREROS_CASHOUT_SNAPSHOTS_KEY = 'sombreros_cashout_snapshots_v1';
let cashOutModalExpensesDraft = [];
const CASHOUT_EXPENSE_CATEGORIES = [
'Cooking', 'Supplies', 'Veggies', 'Meals', 'Repairs', 'GA', 'GST',
'CHEF Payroll (Cash)', 'Training / Payroll', 'Tips Adj', 'Assets'
];
function normalizeExpenseCategoryName(cat) {
if (cat === 'CHEF') return 'CHEF Payroll (Cash)';
return cat || 'Supplies';
}
function mergeCashOutRecordsSafely(existingArr, incomingArr, sortDateField) {
const map = new Map();
(Array.isArray(existingArr) ? existingArr : []).forEach(item => {
if (item && item.id) map.set(item.id, item);
});
(Array.isArray(incomingArr) ? incomingArr : []).forEach(item => {
if (!item || !item.id) return;
const prev = map.get(item.id);
if (!prev) {
map.set(item.id, item);
} else {
const prevTs = Number(prev.updatedAt || prev.createdAt || 0);
const nextTs = Number(item.updatedAt || item.createdAt || 0);
if (nextTs >= prevTs) {
map.set(item.id, Object.assign({}, prev, item));
}
}
});
return Array.from(map.values()).sort((a, b) =>
String(b[sortDateField] || '').localeCompare(String(a[sortDateField] || '')) ||
(Number(b.createdAt || 0) - Number(a.createdAt || 0))
);
}
function saveCashOutProtectedVault(createRollingSnapshot = false, reasonLabel = '') {
try {
const vaultPayload = {
version: 1,
updatedAt: Date.now(),
updatedBy: currentLoggedInUser || 'Staff',
cashOutEntries: cashOutEntries || [],
cashOutBankDeposits: cashOutBankDeposits || [],
cashOutReceiptsFolderUrl: cashOutReceiptsFolderUrl || ''
};
safeStorageSet(SOMBREROS_CASHOUT_VAULT_KEY, JSON.stringify(vaultPayload));
if (createRollingSnapshot && ((cashOutEntries || []).length > 0 || (cashOutBankDeposits || []).length > 0)) {
let snaps = [];
try { snaps = JSON.parse(safeStorageGet(SOMBREROS_CASHOUT_SNAPSHOTS_KEY, null) || '[]'); } catch (e) { snaps = []; }
if (!Array.isArray(snaps)) snaps = [];
snaps.unshift({
id: 'snap_' + Date.now(),
savedAt: new Date().toLocaleString(),
timestamp: Date.now(),
reason: reasonLabel || 'Auto-save',
entryCount: (cashOutEntries || []).length,
depositCount: (cashOutBankDeposits || []).length,
cashOutEntries: JSON.parse(JSON.stringify(cashOutEntries || [])),
cashOutBankDeposits: JSON.parse(JSON.stringify(cashOutBankDeposits || []))
});
if (snaps.length > 10) snaps = snaps.slice(0, 10);
safeStorageSet(SOMBREROS_CASHOUT_SNAPSHOTS_KEY, JSON.stringify(snaps));
}
} catch (e) {}
}
function loadCashOutProtectedVault() {
try {
const raw = safeStorageGet(SOMBREROS_CASHOUT_VAULT_KEY, null);
if (!raw) return;
const vault = JSON.parse(raw);
if (vault && Array.isArray(vault.cashOutEntries) && vault.cashOutEntries.length > 0) {
cashOutEntries = mergeCashOutRecordsSafely(cashOutEntries, vault.cashOutEntries, 'dateKey');
}
if (vault && Array.isArray(vault.cashOutBankDeposits) && vault.cashOutBankDeposits.length > 0) {
cashOutBankDeposits = mergeCashOutRecordsSafely(cashOutBankDeposits, vault.cashOutBankDeposits, 'depositDate');
}
if (vault && vault.cashOutReceiptsFolderUrl && !cashOutReceiptsFolderUrl) {
cashOutReceiptsFolderUrl = vault.cashOutReceiptsFolderUrl;
}
} catch (e) {}
}
function getCashOutRollingSnapshots() {
try {
const snaps = JSON.parse(safeStorageGet(SOMBREROS_CASHOUT_SNAPSHOTS_KEY, null) || '[]');
return Array.isArray(snaps) ? snaps : [];
} catch (e) { return []; }
}
function downloadCashOutFullBackupJson() {
const payload = {
app: 'Sombreros Kitchen & Operations Hub',
backupType: 'CashOut_Full_Backup',
exportedAt: new Date().toISOString(),
exportedBy: currentLoggedInUser || 'Admin',
cashOutEntries: cashOutEntries || [],
cashOutBankDeposits: cashOutBankDeposits || []
};
const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = `Sombreros_CashOut_Backup_${getLocalDateKey()}.json`;
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
URL.revokeObjectURL(url);
showTopToast({
title: '🛡 Backup Downloaded',
message: `Saved ${payload.cashOutEntries.length} envelope(s) & ${payload.cashOutBankDeposits.length} deposit batch(es) to JSON.`,
variant: 'procedure',
durationMs: 3200
});
}
function handleCashOutBackupRestoreFile(evt) {
const file = evt && evt.target && evt.target.files ? evt.target.files[0] : null;
if (!file) return;
const reader = new FileReader();
reader.onload = function(e) {
try {
const parsed = JSON.parse(e.target.result);
const incEntries = Array.isArray(parsed.cashOutEntries) ? parsed.cashOutEntries : [];
const incDeposits = Array.isArray(parsed.cashOutBankDeposits) ? parsed.cashOutBankDeposits : [];
if (incEntries.length === 0 && incDeposits.length === 0) {
showInfo('That backup file does not contain any Cash-Out entries or Bank Deposit batches.');
return;
}
cashOutEntries = mergeCashOutRecordsSafely(cashOutEntries, incEntries, 'dateKey');
cashOutBankDeposits = mergeCashOutRecordsSafely(cashOutBankDeposits, incDeposits, 'depositDate');
saveCashOutProtectedVault(true, 'JSON Backup Restored');
saveSombrerosState();
renderAdminCashOutReconciliation();
showTopToast({
title: '✓ Backup Restored Safely',
message: `Merged ${incEntries.length} envelope(s) & ${incDeposits.length} deposit batch(es) without overwriting newer records.`,
variant: 'procedure',
durationMs: 3800
});
} catch (err) {
showInfo('Could not read backup JSON file: ' + err.message);
}
};
reader.readAsText(file);
if (evt && evt.target) evt.target.value = '';
}
function openCashOutSnapshotsModal() {
const snaps = getCashOutRollingSnapshots();
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
if (snaps.length === 0) {
editorEl.innerHTML = `<div style="font-size:12.5px; color:var(--text-muted); padding:8px 0;">No automatic recovery snapshots saved yet. Snapshots are created automatically every time an envelope is submitted, verified, or deposited.</div>`;
} else {
editorEl.innerHTML = snaps.map(s => `
<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:9px 10px; border:1px solid var(--card-border); border-radius:9px; background:var(--bg-dark); margin-bottom:7px;">
<div>
<div style="font-size:12px; font-weight:800; color:var(--text-main);">${escapeCashOutHtml(s.savedAt)}</div>
<div style="font-size:11px; color:var(--text-muted);">${escapeCashOutHtml(s.reason)} • ${s.entryCount} env, ${s.depositCount} dep</div>
</div>
<button type="button" onclick="restoreFromRollingSnapshot('${s.id}')" style="background:rgba(16,185,129,0.16); border:1px solid var(--green-zone); color:var(--green-zone); padding:5px 10px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer;">Restore</button>
</div>
          `).join('');
}
}
showModal({
title: '🛡 Cash-Out Recovery Snapshots',
text: 'Restoring a snapshot safely merges any missing envelopes or bank deposits back into your ledger without erasing newer entries.',
type: 'custom-editor',
showCancel: false,
confirmLabel: 'Close'
});
}
function restoreFromRollingSnapshot(snapId) {
const snaps = getCashOutRollingSnapshots();
const target = snaps.find(s => s.id === snapId);
if (!target) return;
cashOutEntries = mergeCashOutRecordsSafely(cashOutEntries, target.cashOutEntries || [], 'dateKey');
cashOutBankDeposits = mergeCashOutRecordsSafely(cashOutBankDeposits, target.cashOutBankDeposits || [], 'depositDate');
saveCashOutProtectedVault(false);
saveSombrerosState();
const modal = document.getElementById('custom-modal');
if (modal) modal.style.display = 'none';
renderAdminCashOutReconciliation();
showTopToast({
title: '✓ Snapshot Restored',
message: `Recovered records from ${target.savedAt}.`,
variant: 'procedure',
durationMs: 3200
});
}
function triggerCloudCashOutBackupSnapshot() {
saveCashOutProtectedVault(true, 'Manual Backup');
const payload = {
action: 'backupCashOutSnapshot',
exportedAt: new Date().toISOString(),
exportedBy: currentLoggedInUser || 'Admin',
cashOutEntries: cashOutEntries || [],
cashOutBankDeposits: cashOutBankDeposits || []
};
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run
.withSuccessHandler(res => {
showTopToast({
title: '☁ Cloud Backup Saved',
message: (res && res.fileName) ? `Saved ${res.fileName} to Google Drive.` : 'Cash-Out snapshot saved to Google Drive & Local Vault.',
variant: 'ordered',
durationMs: 3600
});
})
.withFailureHandler(() => downloadCashOutFullBackupJson())
.backupSombrerosCashOutSnapshot(payload);
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify(payload)
})
.then(r => r.json())
.then(res => {
if (res && res.ok) {
showTopToast({ title: '☁ Cloud Backup Saved', message: 'Cash-Out snapshot backed up to Google Drive.', variant: 'ordered', durationMs: 3400 });
} else {
downloadCashOutFullBackupJson();
}
})
.catch(() => downloadCashOutFullBackupJson());
} else {
downloadCashOutFullBackupJson();
}
}
const CASHOUT_DEPOSIT_DENOMS = [
{ id: '005', label: '5¢',   val: 0.05, group: 'coins' },
{ id: '010', label: '10¢',  val: 0.10, group: 'coins' },
{ id: '025', label: '25¢',  val: 0.25, group: 'coins' },
{ id: '1',   label: '$1',   val: 1,    group: 'coins' },
{ id: '2',   label: '$2',   val: 2,    group: 'coins' },
{ id: '5',   label: '$5',   val: 5,    group: 'bills' },
{ id: '10',  label: '$10',  val: 10,   group: 'bills' },
{ id: '20',  label: '$20',  val: 20,   group: 'bills' },
{ id: '50',  label: '$50',  val: 50,   group: 'bills' },
{ id: '100', label: '$100', val: 100,  group: 'bills' }
];
let cashOutReceiptsFolderUrl = '';
let cashOutActiveTab = 'form';
let cashOutPaidOutsDraft = [];
let cashOutChangeNeededDraft = [];
let cashOutPhotoBase64Draft = '';
let cashOutPhotoMimeDraft = 'image/jpeg';
let cashOutPhotoNameDraft = '';
let cashOutAuphanSourceTag = 'Manual';
let cashOutAuphanLastFetchedDate = '';
let cashOutCustomTakeOpen = false;
let cashOutManualDrawerOpen = false;
let cashOutCard1Expanded = false;
let cashOutCard3Expanded = false;
let cashRegisterCountMode = null; // 'morning' | 'handover' | 'eod'
const SOMBREROS_TILL_CHECKS_KEY = 'sombreros_till_checks_v1';

function getDefaultRegisterCountModeByClock() {
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const todayKey = getLocalDateKey();
  const todayDone = (cashOutEntries || []).some(e => e.dateKey === todayKey);
  const eveMod = (typeof trainingModules !== 'undefined') ? trainingModules.find(m => m.category === 'caja_evening') : null;
  const preDone = (typeof isEveningChecklistReadyForCashOut === 'function') ? isEveningChecklistReadyForCashOut(eveMod) : false;
  if (!todayDone && (mins >= 1170 || mins < 240 || preDone)) return 'eod';
  if (mins < 870) return 'morning';   // Before 2:30 PM -> Morning Float Check
  if (mins < 1170) return 'handover'; // 2:30 PM – 7:29 PM -> Evening Shift Handover Check
  return 'eod';
}

function getLatestPreviousClosingFloatEntry() {
  const list = Array.isArray(cashOutEntries) ? cashOutEntries : [];
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e) continue;
    if (typeof hasRecordedFloatDenoms === 'function' && hasRecordedFloatDenoms(e)) return e;
    if (e.denomCounts && typeof e.denomCounts === 'object' && Object.values(e.denomCounts).some(v => Number(v || 0) > 0)) return e;
    if (Number(e.coinRollsTotal || 0) > 0) return e;
  }
  return null;
}

function prefillDenomsFromPreviousClosing(silent) {
  const prev = getLatestPreviousClosingFloatEntry();
  if (!prev) {
    if (!silent) showInfo(currentLang === 'es' ? 'No hay un conteo de cierre previo guardado todavía.' : 'No previous closing float breakdown found yet.');
    return false;
  }
  const dc = prev.denomCounts || {};
  CASHOUT_FLOAT_DENOMS.forEach(d => {
    const inp = document.getElementById('co-qty-' + d.id);
    if (inp) {
      const q = parseInt(dc[d.id], 10) || 0;
      inp.value = q > 0 ? String(q) : '';
    }
  });
  cashOutCoinRollCountsDraft = { '2': 0, '1': 0, '025': 0, '010': 0, '005': 0 };
  if (prev.coinRollCounts && typeof prev.coinRollCounts === 'object') {
    CANADIAN_COIN_ROLL_SPECS.forEach(sp => {
      cashOutCoinRollCountsDraft[sp.id] = Math.max(0, parseInt(prev.coinRollCounts[sp.id], 10) || 0);
    });
  } else if (Number(prev.coinRollsTotal || 0) > 0) {
    // Reconstruct roll counts greedily if older entry only saved total roll dollars
    let rem = Math.round(Number(prev.coinRollsTotal || 0));
    CANADIAN_COIN_ROLL_SPECS.forEach(sp => {
      const cnt = Math.floor(rem / sp.rollDollars);
      if (cnt > 0) {
        cashOutCoinRollCountsDraft[sp.id] = cnt;
        rem -= cnt * sp.rollDollars;
      }
    });
  }
  renderCoinRollsDraftChips();
  recalcCashOutForm();
  return true;
}

function renderPreviousFloatReferenceBar() {
  const bar = document.getElementById('co-prev-float-ref-bar');
  if (!bar) return;
  const mode = cashRegisterCountMode || 'eod';
  if (mode !== 'morning') {
    bar.style.display = 'none';
    bar.innerHTML = '';
    return;
  }
  const prev = getLatestPreviousClosingFloatEntry();
  if (!prev) {
    bar.style.display = 'block';
    bar.innerHTML = `<div style="font-size:11.5px; color:var(--text-muted);">
      ${currentLang === 'es' ? 'No hay conteo previo de cierre guardado — cuenta los billetes y monedas de la caja (meta $300.00).' : 'No previous closing breakdown saved yet — count the bills &amp; coins in the drawer (target $300.00).'}
    </div>`;
    return;
  }
  const summaryTxt = (typeof getEntryFloatSummaryText === 'function')
    ? getEntryFloatSummaryText(prev)
    : fmtCad(prev.remainingFloat || 300);
  bar.style.display = 'block';
  bar.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:4px;">
      <span style="font-size:11px; font-weight:800; color:var(--brand-teal);">
        📋 ${currentLang === 'es' ? 'Pre-cargado del cierre anterior' : 'Pre-loaded from last close'} (${escapeCashOutHtml(prev.dateKey || '')} · ${escapeCashOutHtml(prev.cashier || 'Staff')})
      </span>
      <div style="display:flex; gap:5px;">
        <button type="button" onclick="prefillDenomsFromPreviousClosing(false)" class="co-subtle-toggle-btn active-chip" style="padding:3px 8px; font-size:10.5px;">↻ ${currentLang === 'es' ? 'Recargar' : 'Reload'}</button>
        <button type="button" onclick="resetCashOutFormInputs()" class="co-subtle-toggle-btn" style="padding:3px 8px; font-size:10.5px;">${currentLang === 'es' ? 'Limpiar' : 'Clear'}</button>
      </div>
    </div>
    <div style="font-size:11.5px; color:var(--text-secondary); line-height:1.35;">${escapeCashOutHtml(summaryTxt)}</div>
  `;
}

function getTodayRegisterVerificationLogs() {
  try {
    const raw = safeStorageGet(SOMBREROS_TILL_CHECKS_KEY, '');
    const all = raw ? JSON.parse(raw) : [];
    const todayK = getLocalDateKey();
    return Array.isArray(all) ? all.filter(x => x && x.dateKey === todayK) : [];
  } catch (e) {
    return [];
  }
}

function renderTodayRegisterVerificationLogs() {
  const box = document.getElementById('co-today-checks-log');
  if (!box) return;
  const logs = getTodayRegisterVerificationLogs();
  if (!logs.length) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }
  box.style.display = 'block';
  box.innerHTML = logs.map(l => {
    const diffNum = Number(l.diff || 0);
    const diffCol = Math.abs(diffNum) <= 0.5 ? 'var(--green-zone)' : 'var(--amber-zone)';
    const modeLbl = l.mode === 'morning'
      ? (currentLang === 'es' ? '☀️ Apertura' : '☀️ Morning Float')
      : (currentLang === 'es' ? '🌆 Cambio de Turno' : '🌆 Shift Handover');
    return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:3px 0;">
      <span><strong>${modeLbl}</strong> · ${escapeCashOutHtml(l.staff || 'Staff')} (${escapeCashOutHtml(l.time || '')})</span>
      <span style="font-weight:800; color:${diffCol};">${fmtCad(l.counted)} / ${fmtCad(l.expected)} (${diffNum === 0 ? 'Exact ✓' : (diffNum > 0 ? '+' : '') + fmtCad(diffNum)})</span>
    </div>`;
  }).join('');
}

function confirmRegisterVerificationCheck() {
  const mode = cashRegisterCountMode || 'morning';
  const n = getCashOutFormNumbers();
  if (n.remainingFloat <= 0) {
    showInfo(currentLang === 'es' ? 'Cuenta los billetes y monedas en caja antes de confirmar.' : 'Count the bills & coins in the register before confirming.');
    return;
  }
  const posCash = n.posExpectedCash !== '' ? Number(n.posExpectedCash) : 0;
  const expectedTarget = mode === 'handover'
    ? Math.round((CASHOUT_FLOAT_AMOUNT + posCash - n.paidOutsTotal) * 100) / 100
    : CASHOUT_FLOAT_AMOUNT;
  const diff = Math.round((n.remainingFloat - expectedTarget) * 100) / 100;
  const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const rec = {
    id: 'chk_' + Date.now(),
    dateKey: getLocalDateKey(),
    time: timeStr,
    mode: mode,
    staff: currentLoggedInUser || 'Staff',
    counted: n.remainingFloat,
    expected: expectedTarget,
    posCash: posCash,
    diff: diff
  };
  try {
    const raw = safeStorageGet(SOMBREROS_TILL_CHECKS_KEY, '');
    const all = raw ? JSON.parse(raw) : [];
    all.unshift(rec);
    safeStorageSet(SOMBREROS_TILL_CHECKS_KEY, JSON.stringify(all.slice(0, 60)));
  } catch (e) {}
  renderTodayRegisterVerificationLogs();
  if (typeof showTopToast === 'function') {
    const absD = Math.abs(diff);
    showTopToast({
      title: absD <= 0.5
        ? (currentLang === 'es' ? '✓ Caja Verificada y Cuadrada' : '✓ Till Count Verified & Balanced')
        : (currentLang === 'es' ? '⚠ Verificación Guardada (Con Diferencia)' : '⚠ Till Check Logged (Variance Noted)'),
      message: `${fmtCad(n.remainingFloat)} vs ${fmtCad(expectedTarget)} (${diff === 0 ? 'Exact' : (diff > 0 ? '+' : '') + fmtCad(diff)}) — ${currentLang === 'es' ? 'Solo verificación local' : 'Verification only, not sent to back-end'}.`,
      variant: absD <= 0.5 ? 'ordered' : 'amber',
      durationMs: 3600
    });
  }
}

function setCashRegisterCountMode(mode, skipPrefill) {
  const prevMode = cashRegisterCountMode;
  cashRegisterCountMode = mode || getDefaultRegisterCountModeByClock();
  const m = cashRegisterCountMode;

  const bM = document.getElementById('co-regmode-morning');
  const bH = document.getElementById('co-regmode-handover');
  const bE = document.getElementById('co-regmode-eod');
  if (bM) bM.className = 'mode-switch-btn ' + (m === 'morning' ? 'active-count' : '');
  if (bH) bH.className = 'mode-switch-btn ' + (m === 'handover' ? 'active-count' : '');
  if (bE) bE.className = 'mode-switch-btn ' + (m === 'eod' ? 'active-order' : '');

  const banner = document.getElementById('co-check-mode-banner');
  const card1 = document.getElementById('co-card-1-take');
  const card3 = document.getElementById('co-card-3-finish');
  const checkFooter = document.getElementById('co-check-verify-footer');
  const eodFooter = document.getElementById('co-eod-submit-footer');
  const step2Lbl = document.getElementById('co-step2-lbl');

  if (m === 'morning') {
    if (banner) {
      banner.style.display = 'block';
      banner.innerHTML = currentLang === 'es'
        ? '<strong>☀️ Verificación de Fondo Matutino ($300.00):</strong> Pre-cargado con los billetes y monedas del cierre anterior. Confirma que la caja tiene <strong>$300.00</strong> (no envía nada al back-end).'
        : '<strong>☀️ Morning Opening Float Check ($300.00):</strong> Pre-loaded with the bills &amp; coins left by the last closer. Double-check the drawer matches <strong>$300.00</strong> (verification only — nothing sent to back-end).';
    }
    if (card1) card1.style.display = 'none';
    if (card3) card3.style.display = 'none';
    if (checkFooter) checkFooter.style.display = 'block';
    if (eodFooter) eodFooter.style.display = 'none';
    if (step2Lbl) step2Lbl.innerText = currentLang === 'es' ? 'Verificar Fondo Inicial ($300.00)' : 'Verify Opening Float ($300.00)';

    if (!skipPrefill && prevMode !== 'morning') {
      prefillDenomsFromPreviousClosing(true);
    }
  } else if (m === 'handover') {
    if (banner) {
      banner.style.display = 'block';
      banner.innerHTML = currentLang === 'es'
        ? '<strong>🌆 Verificación de Cambio de Turno (Tarde):</strong> Suma el fondo inicial de <strong>$300.00 + Ventas en Efectivo del POS</strong> para verificar que la caja cuadre al empezar tu turno (no envía nada al back-end).'
        : '<strong>🌆 Evening Shift Handover Check:</strong> Compares the cash drawer against <strong>$300.00 Float + Live POS Cash Sales</strong> (<em>Sales Close by Station / Net Cash Excl. Foreign $</em>) so you can verify the till at shift start (not sent to back-end).';
    }
    if (card1) card1.style.display = 'block';
    if (card3) card3.style.display = 'none';
    if (checkFooter) checkFooter.style.display = 'block';
    if (eodFooter) eodFooter.style.display = 'none';
    const s1Lbl = document.getElementById('co-step1-lbl');
    const c1Sub = document.getElementById('co-card1-mini-sub');
    if (s1Lbl) s1Lbl.innerText = currentLang === 'es' ? 'Ventas Efectivo POS (Sales Close by Station)' : 'POS Cash Sales (Sales Close by Station)';
    if (c1Sub) c1Sub.innerText = currentLang === 'es' ? 'Se suma a los $300.00 de fondo para calcular el total esperado en caja' : 'Added to $300.00 opening float to check expected cash in drawer';
    if (step2Lbl) step2Lbl.innerText = currentLang === 'es' ? 'Contar Todo el Efectivo en Caja' : 'Count Full Cash Register Drawer';

    // Clear pre-loaded morning counts when switching into handover so evening cashier counts fresh
    if (!skipPrefill && prevMode === 'morning') {
      resetCashOutFormInputs();
    }
    fetchAuphanEodSummaryForCashOut(false);
  } else {
    if (banner) banner.style.display = 'none';
    if (card1) card1.style.display = 'block';
    if (card3) card3.style.display = 'block';
    if (checkFooter) checkFooter.style.display = 'none';
    if (eodFooter) eodFooter.style.display = 'block';
    const s1Lbl = document.getElementById('co-step1-lbl');
    const c1Sub = document.getElementById('co-card1-mini-sub');
    if (s1Lbl) s1Lbl.innerText = currentLang === 'es' ? 'Net Cash Excl. Foreign $ (Retiro Sobre)' : 'Net Cash Excl. Foreign $ (Take Out)';
    if (c1Sub) c1Sub.innerText = currentLang === 'es' ? 'Del reporte de Auphan (Non Cash Tips ya descontados)' : 'From Auphan Cash Out Report (Non Cash Tips already deducted)';
    if (step2Lbl) step2Lbl.innerText = currentLang === 'es' ? 'Contar Fondo Restante de $300.00' : 'Count Remaining $300.00 Float';

    if (!skipPrefill && prevMode === 'morning') {
      resetCashOutFormInputs();
    }
  }

  renderPreviousFloatReferenceBar();
  renderTodayRegisterVerificationLogs();
  recalcCashOutForm();
}
function fmtCad(num) {
const n = Number(num || 0);
const sign = n < 0 ? '-' : '';
return sign + '$' + Math.abs(n).toFixed(2);
}
function escapeCashOutHtml(str) {
return String(str || '')
.replace(/&/g, '&amp;')
.replace(/</g, '&lt;')
.replace(/>/g, '&gt;')
.replace(/"/g, '&quot;');
}
function handleCashDenomInput(el, nextId) {
recalcCashOutForm();
if (!el || !nextId) return;
const digitsOnly = String(el.value || '').replace(/[^0-9]/g, '');
if (digitsOnly.length >= 2) {
const nextEl = document.getElementById(nextId);
if (nextEl) {
nextEl.focus();
if (typeof nextEl.select === 'function') nextEl.select();
}
}
}
function handleCashDenomKeydown(evt, nextId) {
if (evt && evt.key === 'Enter' && nextId) {
evt.preventDefault();
const nextEl = document.getElementById(nextId);
if (nextEl) {
nextEl.focus();
if (typeof nextEl.select === 'function') nextEl.select();
}
}
}
function onManualGrossCashOrTipsInput() {
const grossCash = getOptionalNumberInput('co-pos-grosscash-input');
const nonCashTips = getOptionalNumberInput('co-card-tips-input');
if (grossCash !== '') {
const tipsVal = nonCashTips !== '' ? Math.abs(nonCashTips) : 0;
const computedNet = Math.round((grossCash - tipsVal) * 100) / 100;
const netEl = document.getElementById('co-pos-netcash-input');
if (netEl) netEl.value = computedNet.toFixed(2);
}
recalcCashOutForm();
}
function onManualNetCashInput() {
recalcCashOutForm();
}
function setCard1Expanded(isOpen) {
cashOutCard1Expanded = Boolean(isOpen);
const drawer = document.getElementById('co-card1-details-drawer');
const btn = document.getElementById('co-card1-expand-btn');
if (drawer) drawer.style.display = cashOutCard1Expanded ? 'block' : 'none';
if (btn) {
btn.innerText = cashOutCard1Expanded
? (currentLang === 'es' ? 'Ocultar ▴' : 'Hide ▴')
: (currentLang === 'es' ? 'Detalles ▾' : 'Details ▾');
}
}
function toggleCard1Details() {
setCard1Expanded(!cashOutCard1Expanded);
}
function setCard3Expanded(isOpen) {
cashOutCard3Expanded = Boolean(isOpen);
const drawer = document.getElementById('co-card3-details-drawer');
const btn = document.getElementById('co-card3-expand-btn');
if (drawer) drawer.style.display = cashOutCard3Expanded ? 'block' : 'none';
if (btn) {
btn.innerText = cashOutCard3Expanded
? (currentLang === 'es' ? 'Ocultar ▴' : 'Hide ▴')
: (currentLang === 'es' ? 'Ver más ▾' : 'Expand ▾');
}
}
function toggleCard3Details() {
setCard3Expanded(!cashOutCard3Expanded);
}
function openCard3Section(sectionName) {
setCard3Expanded(true);
if (sectionName === 'note') {
const noteEl = document.getElementById('co-cashier-notes');
if (noteEl) setTimeout(() => noteEl.focus(), 40);
} else if (sectionName === 'coins') {
const coinsEl = document.getElementById('co-coins-section-wrap');
if (coinsEl) coinsEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
}
function updateCard3QuickBadges() {
const photoBtn = document.getElementById('co-quick-photo-btn');
const photoLbl = document.getElementById('co-quick-photo-lbl');
const coinsBtn = document.getElementById('co-quick-coins-btn');
const noteBtn = document.getElementById('co-quick-note-btn');
const hasPhoto = Boolean(cashOutPhotoBase64Draft);
if (photoBtn) photoBtn.classList.toggle('active-chip', hasPhoto);
if (photoLbl) {
photoLbl.innerText = hasPhoto
? (currentLang === 'es' ? '📷 Recibo ✓' : '📷 Receipt ✓')
: (currentLang === 'es' ? '📷 Foto Recibo' : '📷 Receipt Photo');
}
const coinCount = (cashOutChangeNeededDraft || []).length;
if (coinsBtn) {
coinsBtn.classList.toggle('warn-chip', coinCount > 0);
coinsBtn.innerText = coinCount > 0
? (currentLang === 'es' ? `🪙 Cambio (${coinCount})` : `🪙 Need Coins (${coinCount})`)
: (currentLang === 'es' ? '🪙 Pedir Cambio' : '🪙 Need Coins');
}
const hasNote = Boolean((document.getElementById('co-cashier-notes')?.value || '').trim());
if (noteBtn) {
noteBtn.classList.toggle('active-chip', hasNote);
noteBtn.innerText = hasNote
? (currentLang === 'es' ? '📝 Nota ✓' : '📝 Note ✓')
: (currentLang === 'es' ? '📝 Nota' : '📝 Add Note');
}
}
function setManualPosDrawerVisible(show) {
cashOutManualDrawerOpen = Boolean(show);
const drawer = document.getElementById('co-pos-manual-drawer');
const btn = document.getElementById('co-manual-edit-pos-btn');
if (drawer) drawer.style.display = cashOutManualDrawerOpen ? 'block' : 'none';
if (btn) {
btn.innerText = cashOutManualDrawerOpen
? (currentLang === 'es' ? '▴ Ocultar' : '▴ Hide')
: (currentLang === 'es' ? '✎ Manual' : '✎ Manual');
}
}
function toggleManualPosEditMode() {
setManualPosDrawerVisible(!cashOutManualDrawerOpen);
}
function applyAuphanEodResponseToForm(res, showToastOnResult) {
const pill = document.getElementById('co-auphan-pill');
const st = document.getElementById('co-auphan-status-txt');
const miniSub = document.getElementById('co-card1-mini-sub');
const posTag = document.getElementById('co-pos-auto-tag');
if (res && res.ok && res.data) {
const d = res.data;
const setInp = (id, v) => {
const el = document.getElementById(id);
if (el && v !== '' && v !== null && v !== undefined && !isNaN(Number(v))) {
el.value = Math.abs(Number(v)).toFixed(2);
}
};
const tipsNum = (d.nonCashTips != null && d.nonCashTips !== '') ? Math.abs(Number(d.nonCashTips)) : (d.cardTips != null && d.cardTips !== '' ? Math.abs(Number(d.cardTips)) : 0);
const grossCashNum = (d.grossCash != null && d.grossCash !== '') ? Number(d.grossCash) : '';
const netCashNum = (d.netCashExclForeign != null && d.netCashExclForeign !== '')
? Number(d.netCashExclForeign)
: ((d.netCash != null && d.netCash !== '') ? Number(d.netCash) : (grossCashNum !== '' ? Math.round((grossCashNum - tipsNum) * 100) / 100 : ''));
if (netCashNum !== '') {
const netEl = document.getElementById('co-pos-netcash-input');
if (netEl) netEl.value = Number(netCashNum).toFixed(2);
}
if (grossCashNum !== '') setInp('co-pos-grosscash-input', grossCashNum);
setInp('co-card-tips-input', tipsNum);
setInp('co-pos-card-input', d.nonCashTotal != null && d.nonCashTotal !== '' ? d.nonCashTotal : d.cardTotal);
setInp('co-pos-totalsales-input', d.totalRevenue != null && d.totalRevenue !== '' ? d.totalRevenue : d.totalSales);
cashOutAuphanSourceTag = 'Auphan API';
cashOutAuphanLastFetchedDate = getLocalDateKey();
setManualPosDrawerVisible(false);
setCard1Expanded(false);
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
if (pill) {
pill.innerText = `✓ Auphan ${timeStr}`;
pill.style.color = 'var(--green-zone)';
}
if (posTag) posTag.innerText = `✓ Auphan Cash Out Report (${timeStr})`;
if (st) st.innerText = `Synced live from Auphan Cash Out Report (${timeStr}).`;
if (miniSub) {
miniSub.innerText = currentLang === 'es'
? `Cash Out Report • Ya excluye Non Cash Tips (${fmtCad(tipsNum)})`
: `Cash Out Report • Already excludes Non Cash Tips (${fmtCad(tipsNum)})`;
}
recalcCashOutForm();
if (showToastOnResult) {
showTopToast({
title: '☁ Auphan Cash Out Report Synced',
message: `Net Cash Excl. Foreign $: ${fmtCad(netCashNum)} • Non Cash Tips: (${fmtCad(tipsNum)}) • Total Revenue: ${fmtCad(d.totalRevenue || d.totalSales || 0)}`,
variant: 'ordered',
durationMs: 3600
});
}
} else {
cashOutAuphanSourceTag = 'Manual';
setManualPosDrawerVisible(true);
const errHint = (res && res.error) ? res.error : 'Auphan Cash Out Report API pending — tap Details to enter Net Cash Excl. Foreign $ manually.';
if (pill) {
pill.innerText = currentLang === 'es' ? 'POS Manual' : 'Manual POS';
pill.style.color = 'var(--amber-zone)';
}
if (posTag) posTag.innerText = currentLang === 'es' ? 'POS Manual (ver Paso 1)' : 'Manual POS (see Step 1)';
if (st) st.innerText = errHint;
if (miniSub) {
miniSub.innerText = currentLang === 'es'
? 'Toca "Detalles" para ingresar Net Cash Excl. Foreign $ del reporte'
: 'Tap "Details" to enter Net Cash Excl. Foreign $ from report';
}
if (showToastOnResult) {
showTopToast({
title: 'Auphan Sync Notice',
message: errHint,
variant: 'amber',
durationMs: 3800
});
}
}
}
function fetchAuphanEodSummaryForCashOut(showToastOnResult = false) {
const dateKey = getLocalDateKey();
const pill = document.getElementById('co-auphan-pill');
if (pill) pill.innerText = '☁ Syncing…';
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run
.withSuccessHandler(res => applyAuphanEodResponseToForm(res, showToastOnResult))
.withFailureHandler(() => applyAuphanEodResponseToForm({ ok: false, error: 'Auphan API pending setup — enter Cash Out Report figures below.' }, showToastOnResult))
.getAuphanEodSummary(dateKey);
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(`${cloudWebAppUrl}${sep}action=getAuphanEod&date=${encodeURIComponent(dateKey)}&t=${Date.now()}`)
.then(r => r.json())
.then(res => applyAuphanEodResponseToForm(res, showToastOnResult))
.catch(() => applyAuphanEodResponseToForm({ ok: false, error: 'Could not reach Auphan POS — enter Cash Out Report figures below.' }, showToastOnResult));
} else {
applyAuphanEodResponseToForm({ ok: false, error: 'Enter Net Cash Excl. Foreign $ from the Cash Out Report (auto-fills once Auphan API is active).' }, showToastOnResult);
}
}
function setCashOutActiveTab(tabName) {
cashOutActiveTab = (tabName === 'reconcile' && isAdminUser(currentLoggedInUser)) ? 'reconcile' : 'form';
const panelForm = document.getElementById('co-panel-form');
const panelRec = document.getElementById('co-panel-reconcile');
const btnRec = document.getElementById('co-tab-reconcile');
const btnForm = document.getElementById('co-tab-form');
if (panelForm) panelForm.style.display = cashOutActiveTab === 'form' ? 'block' : 'none';
if (panelRec) panelRec.style.display = cashOutActiveTab === 'reconcile' ? 'block' : 'none';
if (btnRec) btnRec.className = 'mode-switch-btn ' + (cashOutActiveTab === 'reconcile' ? 'active-count' : '');
if (btnForm) btnForm.className = 'mode-switch-btn ' + (cashOutActiveTab === 'form' ? 'active-order' : '');
if (cashOutActiveTab === 'reconcile') {
renderAdminCashOutReconciliation();
} else {
setCard1Expanded(false);
setCard3Expanded(false);
if (!cashRegisterCountMode) {
cashRegisterCountMode = getDefaultRegisterCountModeByClock();
}
setCashRegisterCountMode(cashRegisterCountMode, false);
renderCashOutPaidOutRows();
recalcCashOutForm();
updateCard3QuickBadges();
renderCashierRecentCashOuts();
if (cashOutAuphanLastFetchedDate !== getLocalDateKey()) {
fetchAuphanEodSummaryForCashOut(false);
}
}
}
let cashOutInlineMountedOnce = false;
function mountCashOutFormIn(target) {
try {
const formEl = document.getElementById('co-panel-form');
if (!formEl) return;
const recentTitle = document.getElementById('co-recent-cashier-title');
const recentList = document.getElementById('co-cashier-recent-list');
if (target === 'home') {
const homeMount = document.getElementById('cashier-home-cashout-inline-mount');
if (!homeMount) return;
homeMount.appendChild(formEl);
formEl.style.display = 'block';
if (recentTitle) recentTitle.style.display = 'none';
if (recentList) recentList.style.display = 'none';
const subNameEl = document.getElementById('co-submitting-as-name');
if (subNameEl) subNameEl.innerText = currentLoggedInUser || 'Staff';
if (!cashOutInlineMountedOnce) {
cashOutInlineMountedOnce = true;
setCard1Expanded(false);
setCard3Expanded(false);
}
if (!cashRegisterCountMode) {
cashRegisterCountMode = getDefaultRegisterCountModeByClock();
}
setCashRegisterCountMode(cashRegisterCountMode, false);
renderCashOutPaidOutRows();
recalcCashOutForm();
updateCard3QuickBadges();
if (cashOutAuphanLastFetchedDate !== getLocalDateKey()) {
fetchAuphanEodSummaryForCashOut(false);
}
} else {
const parking = document.getElementById('co-panel-form-parking');
if (parking && formEl.parentNode !== parking) {
parking.appendChild(formEl);
}
if (recentTitle) recentTitle.style.display = '';
if (recentList) recentList.style.display = '';
}
} catch (err) {
console.warn('mountCashOutFormIn recovered safely:', err);
}
}
function toggleInlineCashierHomeCashOut() {
cashierHomeCashOutUserToggled = true;
cashierHomeCashOutExpanded = !cashierHomeCashOutExpanded;
renderCashierPersonalDashboard();
}
function openInlineCashierHomeCashOut(scrollToIt = false) {
cashierHomeCashOutExpanded = true;
renderCashierPersonalDashboard();
if (scrollToIt) {
setTimeout(() => {
const el = document.getElementById('cashier-home-cashout-card');
if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}, 60);
}
}
function renderCashOutView() {
mountCashOutFormIn('view');
const isAdm = isAdminUser(currentLoggedInUser);
const adminTabBar = document.getElementById('co-admin-tab-bar');
if (adminTabBar) adminTabBar.style.display = isAdm ? 'grid' : 'none';
const hdrExcelBtn = document.getElementById('co-hdr-excel-btn');
if (hdrExcelBtn) hdrExcelBtn.style.display = isAdm ? 'inline-flex' : 'none';
const folderBtn = document.getElementById('co-open-folder-btn');
if (folderBtn) {
folderBtn.style.display = isAdm ? 'inline-flex' : 'none';
folderBtn.innerText = currentLang === 'es' ? '📁 Carpeta Recibos ↗' : '📁 Receipts Folder ↗';
}
const hEl = document.getElementById('co-view-heading');
const sEl = document.getElementById('co-view-sub');
if (hEl) hEl.innerText = currentLang === 'es' ? 'CORTE DE CAJA DIARIO' : 'END-OF-DAY CASH-OUT';
if (sEl) {
sEl.innerText = currentLang === 'es'
? '1. Retira Net Cash Excl. Foreign $ al sobre • 2. Cuenta fondo de $300 • 3. Envía.'
: '1. Pull Net Cash Excl. Foreign $ into envelope • 2. Count $300 float • 3. Submit.';
}
const datePill = document.getElementById('co-today-date-pill');
if (datePill) datePill.innerText = getLocalDateKey();
const subName = document.getElementById('co-submitting-as-name');
if (subName) {
subName.innerText = currentLoggedInUser || 'Staff';
subName.style.color = getEmployeeColor(currentLoggedInUser);
}
const lblMap = {
'co-step1-lbl': currentLang === 'es' ? 'Net Cash Excl. Foreign $ (Retiro Sobre)' : 'Net Cash Excl. Foreign $ (Take Out)',
'co-lbl-pos-netcash': 'Net Cash Excl. Foreign $ *',
'co-lbl-pos-grosscash': currentLang === 'es' ? 'Cash (Bruto)' : 'Cash (Gross)',
'co-lbl-card-tips': 'Non Cash Tips',
'co-lbl-pos-card': 'Non-Cash (MC/Visa/Debit)',
'co-lbl-pos-totalsales': 'Total Revenue',
'co-add-paidout-btn': currentLang === 'es' ? '+ ¿Compraste insumos con dinero de caja?' : '+ Bought supplies with till cash?',
'co-toggle-custom-take-btn': currentLang === 'es' ? '¿Retiraste otra cantidad?' : 'Pulled a different amount?',
'co-lbl-take-direct': currentLang === 'es' ? 'Efectivo puesto en el sobre ($):' : 'Actual Cash Put in Envelope ($):',
'co-step2-lbl': currentLang === 'es' ? 'Contar Fondo Restante de $300.00' : 'Count Remaining $300.00 Float',
'co-lbl-rolls': currentLang === 'es' ? 'Rollos ($)' : 'Rolls ($)',
'co-lbl-quick-rolls': currentLang === 'es' ? 'Sumar rollo:' : 'Add coin roll:',
'co-step3-lbl': currentLang === 'es' ? 'Opciones Extras' : 'Extras (Optional)',
'co-sec3-report-title': currentLang === 'es' ? 'Cash Out Report — Resumen de Pagos e Ingresos' : 'Cash Out Report — Payment & Revenue Summary',
'co-lbl-ro-cards': 'Non-Cash (MC/Visa/Debit)',
'co-lbl-ro-total': 'Total Revenue',
'co-sec3-photo-title': currentLang === 'es' ? '📷 Foto de Recibos (Guardada en Google Drive)' : '📷 Receipt Photo (Saved to Google Drive)',
'co-sec3-photo-desc': currentLang === 'es' ? 'Toma foto de recibos de compras pagadas con caja (o los tickets de cierre) para respaldo de Admin.' : 'Snap a photo of receipts for supplies bought with till cash (or your closing printouts) so Admin has a digital copy.',
'co-sec3-photo-btn': currentLang === 'es' ? 'Tomar / Adjuntar Foto' : 'Take / Attach Photo',
'co-sec3-coins-title': currentLang === 'es' ? '🪙 ¿Necesitas Cambio / Monedas del Banco?' : '🪙 Need Coins / Small Bills from the Bank?',
'co-lbl-change-needed': currentLang === 'es' ? 'Toca lo que falte en caja para avisar a Patricia o Benedict en el próximo viaje al banco:' : 'Tap anything running low in the float so Patricia or Benedict knows to grab change on the next bank run:',
'co-sec3-note-title': currentLang === 'es' ? '📝 Nota del Cajero (Opcional)' : '📝 Cashier Note (Optional)',
'co-sec3-note-desc': currentLang === 'es' ? 'Anota cualquier diferencia en caja, recibo de gastos en el sobre o detalle importante para Admin.' : 'Explain any float over/short, supply paid-out receipt inside the envelope, or anything Admin should know.',
'co-lbl-no-suspended': currentLang === 'es' ? 'Fondo en $300.00, Suspended Invoices = 0 y fecha + tickets de Cash Out / Clover dentro del sobre' : 'Float is $300.00, Suspended Invoices = 0 & date + Cash Out / Clover printouts inside envelope',
'co-submitting-as-lbl': currentLang === 'es' ? 'Cajero:' : 'Cashier:',
'co-submit-btn': currentLang === 'es' ? 'Enviar Corte de Caja ✓' : 'Submit Cash-Out ✓',
'co-recent-cashier-title': currentLang === 'es' ? 'Cortes de Caja Recientes' : 'Recent Cash-Out Submissions'
};
Object.keys(lblMap).forEach(id => {
const el = document.getElementById(id);
if (el) el.innerText = lblMap[id];
});
const navHint = document.getElementById('co-step2-nav-hint');
if (navHint) {
navHint.innerHTML = currentLang === 'es'
? 'Escribe 2 dígitos (ej. <strong>05</strong> o <strong>12</strong>) para pasar automáticamente al siguiente campo.'
: 'Type 2 digits (e.g. <strong>05</strong> or <strong>12</strong>) to auto-jump to the next box, or tap Next.';
}
if (typeof updateCashOutTopCoinRequestsBtnUI === 'function') updateCashOutTopCoinRequestsBtnUI();
if (isAdm) {
setCashOutActiveTab('reconcile');
} else {
setCashOutActiveTab('form');
}
}
function buildCashierPaidOutRowHtml(row, idx) {
return `
<div data-po-idx="${idx}" style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; background:var(--bg-layer-2); border:1px solid var(--card-border); border-radius:9px; padding:6px 8px;">
<input type="text" value="${escapeCashOutHtml(row.desc)}" placeholder="${currentLang === 'es' ? 'Insumo (ej. hielo, cinta)' : 'Supply receipt (e.g. ice, tape)'}" oninput="updateCashOutPaidOutField(${idx}, 'desc', this.value)" style="flex:1; min-width:140px; background:var(--bg-dark); color:var(--text-main); border:1px solid var(--card-border); border-radius:7px; padding:6px 8px; font-size:12.5px;">
<input type="number" step="0.01" min="0" inputmode="decimal" value="${escapeCashOutHtml(row.amount)}" placeholder="0.00" oninput="updateCashOutPaidOutField(${idx}, 'amount', this.value)" style="width:92px; background:var(--bg-dark); color:var(--text-main); border:1px solid var(--card-border); border-radius:7px; padding:6px 8px; font-size:13px; font-weight:800; text-align:right;">
<button type="button" onclick="removeCashOutPaidOutRow(${idx})" style="background:rgba(239,68,68,0.16); border:none; color:var(--red-zone); width:28px; height:28px; border-radius:7px; font-weight:800; cursor:pointer;">✕</button>
</div>
`;
}
function addCashOutPaidOutRow() {
cashOutPaidOutsDraft.push({ desc: '', amount: '' });
renderCashOutPaidOutRows();
}
function removeCashOutPaidOutRow(idx) {
cashOutPaidOutsDraft.splice(idx, 1);
renderCashOutPaidOutRows();
recalcCashOutForm();
}
function updateCashOutPaidOutField(idx, field, val) {
if (!cashOutPaidOutsDraft[idx]) return;
cashOutPaidOutsDraft[idx][field] = val;
const isLast = idx === cashOutPaidOutsDraft.length - 1;
const hasVal = String(cashOutPaidOutsDraft[idx].desc || '').trim() !== '' || String(cashOutPaidOutsDraft[idx].amount || '').trim() !== '';
if (isLast && hasVal) {
const newIdx = cashOutPaidOutsDraft.length;
cashOutPaidOutsDraft.push({ desc: '', amount: '' });
const list = document.getElementById('co-paidouts-list');
if (list) list.insertAdjacentHTML('beforeend', buildCashierPaidOutRowHtml(cashOutPaidOutsDraft[newIdx], newIdx));
}
recalcCashOutForm();
}
function renderCashOutPaidOutRows() {
const list = document.getElementById('co-paidouts-list');
if (!list) return;
if (cashOutPaidOutsDraft.length === 0) {
list.innerHTML = '';
return;
}
list.innerHTML = cashOutPaidOutsDraft.map((row, idx) => buildCashierPaidOutRowHtml(row, idx)).join('');
}
function toggleCustomCashTakeInput() {
cashOutCustomTakeOpen = !cashOutCustomTakeOpen;
const wrap = document.getElementById('co-custom-take-wrap');
if (wrap) wrap.style.display = cashOutCustomTakeOpen ? 'flex' : 'none';
if (cashOutCustomTakeOpen) {
const inp = document.getElementById('co-take-direct-input');
if (inp) inp.focus();
}
}
function onDirectCashTakeInput() {
recalcCashOutForm();
}
let cashOutCoinRollCountsDraft = { '2': 0, '1': 0, '025': 0, '010': 0, '005': 0 };
const CANADIAN_COIN_ROLL_SPECS = [
  { id: '2',   label: '$2 Toonies',   shortLbl: '$2',  rollDollars: 50, coinsPerRoll: 25 },
  { id: '1',   label: '$1 Loonies',   shortLbl: '$1',  rollDollars: 25, coinsPerRoll: 25 },
  { id: '025', label: '25¢ Quarters', shortLbl: '25¢', rollDollars: 10, coinsPerRoll: 40 },
  { id: '010', label: '10¢ Dimes',    shortLbl: '10¢', rollDollars: 5,  coinsPerRoll: 50 },
  { id: '005', label: '5¢ Nickels',   shortLbl: '5¢',  rollDollars: 2,  coinsPerRoll: 40 }
];

function syncCoinRollsHiddenTotalAndDisplay_() {
  let totalDollars = 0;
  let totalRolls = 0;
  CANADIAN_COIN_ROLL_SPECS.forEach(sp => {
    const q = Math.max(0, parseInt(cashOutCoinRollCountsDraft[sp.id], 10) || 0);
    totalRolls += q;
    totalDollars += q * sp.rollDollars;
  });
  totalDollars = Math.round(totalDollars * 100) / 100;
  const inp = document.getElementById('co-rolls-total-input');
  if (inp) inp.value = totalDollars > 0 ? totalDollars.toFixed(2) : '';
  const disp = document.getElementById('co-rolls-total-display');
  if (disp) disp.innerText = '$' + totalDollars.toFixed(2);
  const cntEl = document.getElementById('co-sub-rolls-count');
  if (cntEl) cntEl.innerText = totalRolls + (totalRolls === 1 ? ' roll' : ' rolls');
  const clrBtn = document.getElementById('co-rolls-clear-btn');
  if (clrBtn) clrBtn.style.display = totalRolls > 0 ? 'inline-flex' : 'none';
  return totalDollars;
}

function renderCoinRollsDraftChips() {
  syncCoinRollsHiddenTotalAndDisplay_();
  const grid = document.getElementById('co-rolls-tapper-grid');
  if (!grid) return;

  grid.innerHTML = CANADIAN_COIN_ROLL_SPECS.map(sp => {
    const q = Math.max(0, parseInt(cashOutCoinRollCountsDraft[sp.id], 10) || 0);
    const sub = q * sp.rollDollars;
    const isActive = q > 0;
    return `<div style="display:flex; flex-direction:column; gap:5px; padding:7px 8px; background:${isActive ? 'rgba(32,227,178,0.10)' : 'var(--card-bg)'}; border:1.5px solid ${isActive ? 'var(--brand-teal)' : 'var(--card-border)'}; border-radius:9px;">
      <button type="button" onclick="adjustCoinRollCount('${sp.id}', 1)" style="background:none; border:none; padding:0; text-align:left; cursor:pointer; width:100%;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:4px;">
          <strong style="font-size:12px; color:${isActive ? 'var(--brand-teal)' : 'var(--text-main)'};">${sp.label}</strong>
          <span style="font-size:10px; font-weight:700; color:var(--text-muted);">$${sp.rollDollars}/ea</span>
        </div>
      </button>
      <div style="display:flex; align-items:center; justify-content:space-between; gap:5px;">
        <button type="button" onclick="adjustCoinRollCount('${sp.id}', -1)" ${q <= 0 ? 'disabled' : ''} style="width:26px; height:26px; border-radius:7px; border:1px solid var(--card-border); background:var(--bg-layer-2); color:var(--text-main); font-size:14px; font-weight:900; cursor:${q > 0 ? 'pointer' : 'default'}; opacity:${q > 0 ? '1' : '0.35'};">−</button>
        <div style="text-align:center; min-width:0; flex:1;">
          <div style="font-size:13px; font-weight:900; color:${isActive ? 'var(--brand-teal)' : 'var(--text-muted)'};">${q} ${q === 1 ? 'roll' : 'rolls'}</div>
          <div style="font-size:10.5px; font-weight:800; color:${isActive ? 'var(--text-main)' : 'var(--text-muted)'};">$${sub.toFixed(0)}</div>
        </div>
        <button type="button" onclick="adjustCoinRollCount('${sp.id}', 1)" style="width:26px; height:26px; border-radius:7px; border:1px solid var(--brand-teal); background:rgba(32,227,178,0.14); color:var(--brand-teal); font-size:14px; font-weight:900; cursor:pointer;">+</button>
      </div>
    </div>`;
  }).join('');
}

function adjustCoinRollCount(denomId, delta) {
  const sp = CANADIAN_COIN_ROLL_SPECS.find(x => x.id === denomId);
  if (!sp) return;
  const cur = Math.max(0, parseInt(cashOutCoinRollCountsDraft[denomId], 10) || 0);
  cashOutCoinRollCountsDraft[denomId] = Math.max(0, cur + Number(delta || 0));
  renderCoinRollsDraftChips();
  recalcCashOutForm();
}

function removeOneCoinRollDraft(denomId) {
  adjustCoinRollCount(denomId, -1);
}

function onManualCoinRollsTotalInput() {
  // Manual dollar typing disabled — coin rolls are counted strictly by tapping denominations
  renderCoinRollsDraftChips();
  recalcCashOutForm();
}

function addCoinRollAmount(dollars) {
  const spec = CANADIAN_COIN_ROLL_SPECS.find(x => x.rollDollars === Number(dollars));
  if (spec) adjustCoinRollCount(spec.id, 1);
}

function clearCoinRolls() {
  cashOutCoinRollCountsDraft = { '2': 0, '1': 0, '025': 0, '010': 0, '005': 0 };
  renderCoinRollsDraftChips();
  recalcCashOutForm();
}
function toggleCashOutChangePill(btnEl) {
if (!btnEl) return;
const denom = btnEl.getAttribute('data-denom');
const activeReq = (typeof getActiveChangeRequestObj === 'function') ? getActiveChangeRequestObj(denom) : null;
if (activeReq && typeof showAlreadyRequestedChangeBanner === 'function') {
showAlreadyRequestedChangeBanner(denom);
return;
}
const idx = cashOutChangeNeededDraft.indexOf(denom);
if (idx === -1) {
cashOutChangeNeededDraft.push(denom);
btnEl.classList.add('selected');
} else {
cashOutChangeNeededDraft.splice(idx, 1);
btnEl.classList.remove('selected');
}
updateCard3QuickBadges();
}
function getOptionalNumberInput(id) {
const el = document.getElementById(id);
if (!el || el.value === '' || el.value === null || el.value === undefined) return '';
const n = Number(el.value);
return isNaN(n) ? '' : Math.round(n * 100) / 100;
}
function getCashOutFormNumbers() {
let looseCash = 0;
const floatDenomCounts = {};
CASHOUT_FLOAT_DENOMS.forEach(d => {
const inp = document.getElementById('co-qty-' + d.id);
const qty = Math.max(0, Math.floor(Number(inp ? inp.value : 0) || 0));
floatDenomCounts[d.id] = qty;
const sub = Math.round(qty * d.val * 100) / 100;
looseCash = Math.round((looseCash + sub) * 100) / 100;
const subEl = document.getElementById('co-sub-' + d.id);
if (subEl) subEl.innerText = fmtCad(sub);
});
const coinRollsTotal = Math.max(0, Math.round((Number(document.getElementById('co-rolls-total-input')?.value) || 0) * 100) / 100);
const rollsSubEl = document.getElementById('co-sub-rolls');
if (rollsSubEl) rollsSubEl.innerText = fmtCad(coinRollsTotal);
const remainingFloat = Math.round((looseCash + coinRollsTotal) * 100) / 100;
const paidOutsClean = cashOutPaidOutsDraft
.map(r => ({ desc: String(r.desc || '').trim(), amount: Math.max(0, Math.round((Number(r.amount) || 0) * 100) / 100) }))
.filter(r => r.amount > 0 || r.desc !== '');
const paidOutsTotal = Math.round(paidOutsClean.reduce((s, r) => s + r.amount, 0) * 100) / 100;
const posGrossCash = getOptionalNumberInput('co-pos-grosscash-input');
const cardTipsPaidOut = Math.max(0, Math.round((Number(document.getElementById('co-card-tips-input')?.value) || 0) * 100) / 100);
const posExpectedCash = getOptionalNumberInput('co-pos-netcash-input'); // Net Cash Excl. Foreign $ (ALREADY excludes Non Cash Tips!)
const posExpectedCard = getOptionalNumberInput('co-pos-card-input');    // Non-Cash (MC + Visa + Debit + Unspecified)
const posTotalSales = getOptionalNumberInput('co-pos-totalsales-input'); // Total Revenue
const cardBatchTotal = posExpectedCard !== '' ? posExpectedCard : 0;
const targetCashTake = posExpectedCash !== ''
? Math.round((posExpectedCash - paidOutsTotal) * 100) / 100
: '';
const takeInpVal = getOptionalNumberInput('co-take-direct-input');
const envelopeCash = takeInpVal !== '' ? takeInpVal : (targetCashTake !== '' ? Math.max(0, targetCashTake) : 0);
const drawerTotal = Math.round((envelopeCash + remainingFloat) * 100) / 100;
const floatDiff = remainingFloat > 0 ? Math.round((remainingFloat - CASHOUT_FLOAT_AMOUNT) * 100) / 100 : '';
const netDrawerCashAboveFloat = remainingFloat > 0
? Math.round((envelopeCash + remainingFloat - CASHOUT_FLOAT_AMOUNT) * 100) / 100
: envelopeCash;
const totalCashAccounted = Math.round((netDrawerCashAboveFloat + paidOutsTotal) * 100) / 100;
const cashVariance = posExpectedCash !== ''
? Math.round((totalCashAccounted - posExpectedCash) * 100) / 100
: '';
const cardVariance = posExpectedCard !== '' ? 0 : '';
const coinRollCountsClean = {};
CANADIAN_COIN_ROLL_SPECS.forEach(sp => { const q = parseInt(cashOutCoinRollCountsDraft[sp.id], 10) || 0; if (q > 0) coinRollCountsClean[sp.id] = q; });
return {
denomCounts: floatDenomCounts,
coinRollsTotal,
coinRollCounts: coinRollCountsClean,
remainingFloat,
floatDiff,
drawerTotal,
floatAmount: CASHOUT_FLOAT_AMOUNT,
targetCashTake,
envelopeCash,
paidOuts: paidOutsClean,
paidOutsTotal,
posGrossCash,
cardTipsPaidOut,
cardBatchTotal,
totalCashAccounted,
posExpectedCash,
posExpectedCard,
posTotalSales,
cashVariance,
cardVariance
};
}
function recalcCashOutForm() {
  const _rg = document.getElementById('co-rolls-tapper-grid');
  if (_rg && !_rg.innerHTML.trim()) renderCoinRollsDraftChips();
const n = getCashOutFormNumbers();
const dispGross = document.getElementById('co-disp-pos-grosscash');
const dispCash = document.getElementById('co-disp-pos-cash');
const dispTips = document.getElementById('co-disp-pos-tips');
const dispPoWrap = document.getElementById('co-disp-po-wrap');
const dispPoVal = document.getElementById('co-disp-po-val');
const inferredGross = n.posGrossCash !== ''
? n.posGrossCash
: (n.posExpectedCash !== '' ? Math.round((n.posExpectedCash + n.cardTipsPaidOut) * 100) / 100 : '');
if (dispGross) dispGross.innerText = inferredGross !== '' ? fmtCad(inferredGross) : '—';
if (dispCash) dispCash.innerText = n.posExpectedCash !== '' ? fmtCad(n.posExpectedCash) : '—';
if (dispTips) dispTips.innerText = `(${fmtCad(n.cardTipsPaidOut)})`;
if (dispPoWrap) dispPoWrap.style.display = n.paidOutsTotal > 0 ? 'inline' : 'none';
if (dispPoVal) dispPoVal.innerText = fmtCad(n.paidOutsTotal);
const targetValEl = document.getElementById('co-val-target-take');
const hasTakeValue = n.targetCashTake !== '' || getOptionalNumberInput('co-take-direct-input') !== '';
if (targetValEl) {
targetValEl.innerText = hasTakeValue ? fmtCad(n.envelopeCash) : '—';
targetValEl.style.color = (n.targetCashTake !== '' && n.targetCashTake < 0) ? 'var(--amber-zone)' : 'var(--green-zone)';
}
const modeNow = cashRegisterCountMode || 'eod';
const posCashNow = n.posExpectedCash !== '' ? Number(n.posExpectedCash) : 0;
const expectedDrawerTarget = (modeNow === 'handover')
  ? Math.round((CASHOUT_FLOAT_AMOUNT + posCashNow - n.paidOutsTotal) * 100) / 100
  : CASHOUT_FLOAT_AMOUNT;
const targetLabelStr = fmtCad(expectedDrawerTarget);
const modeSubject = modeNow === 'handover'
  ? (currentLang === 'es' ? 'Caja ($300 + POS)' : 'Drawer ($300 + POS)')
  : (modeNow === 'morning'
      ? (currentLang === 'es' ? 'Fondo Inicial' : 'Opening Float')
      : (currentLang === 'es' ? 'Fondo Restante' : 'Remaining Float'));

const floatPill = document.getElementById('co-float-counter-pill');
const matchBox = document.getElementById('co-live-match-box');
if (n.remainingFloat <= 0) {
if (floatPill) {
floatPill.className = 'co-var-pill co-var-muted';
floatPill.innerText = `$0.00 / ${targetLabelStr}`;
}
if (matchBox) {
matchBox.style.borderColor = 'var(--card-border)';
matchBox.style.background = 'var(--bg-dark)';
matchBox.innerHTML = modeNow === 'handover'
  ? (currentLang === 'es'
      ? `Cuenta todo el efectivo en caja — meta esperada: <strong style="color:var(--text-main);">${targetLabelStr}</strong> ($300.00 fondo + ${fmtCad(posCashNow)} POS).`
      : `Count all cash currently in the register — expected total is <strong style="color:var(--text-main);">${targetLabelStr}</strong> ($300.00 float + ${fmtCad(posCashNow)} POS cash).`)
  : (currentLang === 'es'
      ? 'Cuenta los billetes, monedas sueltas y rollos en caja — meta: <strong style="color:var(--text-main);">$300.00</strong>.'
      : 'Count the bills, loose coins &amp; coin rolls in the drawer — target is <strong style="color:var(--text-main);">$300.00</strong>.');
}
} else {
const fDiff = Math.round((n.remainingFloat - expectedDrawerTarget) * 100) / 100;
const absF = Math.abs(fDiff);
const cls = absF <= 0.50 ? 'co-var-green' : (absF <= 10 ? 'co-var-amber' : 'co-var-red');
if (floatPill) {
floatPill.className = `co-var-pill ${cls}`;
floatPill.innerText = `${fmtCad(n.remainingFloat)} / ${targetLabelStr}`;
}
if (matchBox) {
if (absF <= 0.50) {
matchBox.style.borderColor = 'var(--green-zone)';
matchBox.style.background = 'rgba(16,185,129,0.12)';
matchBox.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
<strong style="color:var(--green-zone);">✓ ${modeSubject} ${currentLang === 'es' ? `Exacto en ${targetLabelStr} — ¡Todo Cuadra!` : `Matches ${targetLabelStr} — Balanced!`}</strong>
<span class="co-var-pill co-var-green">${fDiff === 0 ? '$0.00' : (fDiff > 0 ? '+' : '') + fmtCad(fDiff)}</span>
</div>`;
} else {
const isRed = absF > 10;
const col = isRed ? 'var(--red-zone)' : 'var(--amber-zone)';
const bg = isRed ? 'rgba(239,68,68,0.12)' : 'rgba(245,158,11,0.12)';
const word = fDiff > 0 ? (currentLang === 'es' ? 'SOBRANTE' : 'OVER') : (currentLang === 'es' ? 'FALTANTE' : 'SHORT');
matchBox.style.borderColor = col;
matchBox.style.background = bg;
matchBox.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
<span style="color:${col}; font-weight:800;">⚠ ${modeSubject} ${word} by ${fmtCad(absF)} (${fmtCad(n.remainingFloat)} vs. ${targetLabelStr})</span>
<span class="co-var-pill ${cls}">${fDiff > 0 ? '+' : ''}${fmtCad(fDiff)}</span>
</div>`;
}
}
}
const roCards = document.getElementById('co-ro-cards-val');
const roTotal = document.getElementById('co-ro-total-val');
const roTips = document.getElementById('co-ro-tips-val');
const c3Sub = document.getElementById('co-card3-mini-sub');
if (roCards) roCards.innerText = n.posExpectedCard !== '' ? fmtCad(n.posExpectedCard) : '—';
if (roTotal) roTotal.innerText = n.posTotalSales !== '' ? fmtCad(n.posTotalSales) : '—';
if (roTips) roTips.innerText = fmtCad(n.cardTipsPaidOut);
if (c3Sub) {
if (n.posExpectedCard !== '' || n.posTotalSales !== '') {
const parts = [];
if (n.posExpectedCard !== '') parts.push(`Non-Cash: ${fmtCad(n.posExpectedCard)}`);
if (n.posTotalSales !== '') parts.push(`Total Revenue: ${fmtCad(n.posTotalSales)}`);
c3Sub.innerText = parts.join(' • ');
} else {
c3Sub.innerText = currentLang === 'es'
? 'Foto de recibos de compra, pedir cambio para caja o agregar nota'
: 'Snap receipt photo, flag low coins for bank, or add a note';
}
}
if (typeof renderAutoChangeRecommendations === 'function') renderAutoChangeRecommendations(n);
}
function parseScannedReceiptText(rawText) {
const text = String(rawText || '');
const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
let storeName = '';
for (let i = 0; i < Math.min(5, lines.length); i++) {
const cand = lines[i].replace(/[^A-Za-z0-9\s&'./-]/g, '').trim();
if (cand.length >= 3 && !/^(receipt|welcome|store|tel|phone|date|time|cashier|server|table|order|invoice|tax|gst|pst|hst|\d)/i.test(cand)) {
storeName = cand.slice(0, 34);
break;
}
}
let detectedAmount = null;
const totalPatterns = [
/(?:grand\s*total|balance\s*due|amount\s*due|total\s*cad|total\s*usd|total)\s*[:\-$]*\s*\$?\s*(\d{1,4}[.,]\d{2})/i,
/(?:visa|mastercard|debit|cash|paid|charge)\s*[:\-$]*\s*\$?\s*(\d{1,4}[.,]\d{2})/i
];
for (let p = 0; p < totalPatterns.length; p++) {
for (let i = lines.length - 1; i >= 0; i--) {
const m = lines[i].match(totalPatterns[p]);
if (m && m[1]) {
const val = parseFloat(m[1].replace(',', '.'));
if (!isNaN(val) && val > 0 && val < 2000) {
detectedAmount = val;
break;
}
}
}
if (detectedAmount !== null) break;
}
if (detectedAmount === null) {
const allMatches = text.match(/\$?\b(\d{1,3}[.,]\d{2})\b/g) || [];
let maxVal = 0;
allMatches.forEach(tok => {
const num = parseFloat(tok.replace('$', '').replace(',', '.'));
if (!isNaN(num) && num >= 0.50 && num < 1000 && num > maxVal) {
maxVal = num;
}
});
if (maxVal > 0) detectedAmount = maxVal;
}
return {
storeName: storeName || (currentLang === 'es' ? 'Compra con recibo' : 'Supply receipt'),
amount: detectedAmount
};
}
function autoFillPaidOutFromReceiptScan(parsed) {
if (!parsed || parsed.amount === null || isNaN(parsed.amount)) return false;
const amtStr = Number(parsed.amount).toFixed(2);
const descStr = parsed.storeName || 'Supply receipt';
let targetIdx = cashOutPaidOutsDraft.findIndex(r => !String(r.desc || '').trim() && !String(r.amount || '').trim());
if (targetIdx === -1) {
targetIdx = cashOutPaidOutsDraft.length;
cashOutPaidOutsDraft.push({ desc: descStr, amount: amtStr });
} else {
cashOutPaidOutsDraft[targetIdx].desc = descStr;
cashOutPaidOutsDraft[targetIdx].amount = amtStr;
}
if (targetIdx === cashOutPaidOutsDraft.length - 1) {
cashOutPaidOutsDraft.push({ desc: '', amount: '' });
}
setCard1Expanded(true);
renderCashOutPaidOutRows();
recalcCashOutForm();
return true;
}
async function runReceiptPhotoOcrScan(dataUrl, statusEl) {
try {
if (typeof Tesseract === 'undefined' || !Tesseract.recognize) {
if (statusEl) {
statusEl.innerText = currentLang === 'es'
? `✓ Foto lista: ${cashOutPhotoNameDraft}`
: `✓ Photo ready: ${cashOutPhotoNameDraft}`;
}
return;
}
if (statusEl) {
statusEl.innerText = currentLang === 'es'
? '🔍 Leyendo monto del recibo automáticamente…'
: '🔍 Scanning receipt text & total automatically…';
}
const result = await Tesseract.recognize(dataUrl, 'eng');
const rawText = (result && result.data && result.data.text) ? result.data.text : '';
const parsed = parseScannedReceiptText(rawText);
if (parsed.amount !== null && autoFillPaidOutFromReceiptScan(parsed)) {
if (statusEl) {
statusEl.innerText = currentLang === 'es'
? `✓ Escaneado: ${parsed.storeName} ($${parsed.amount.toFixed(2)}) — cargado abajo`
: `✓ Scanned: ${parsed.storeName} ($${parsed.amount.toFixed(2)}) — auto-filled below`;
}
showTopToast({
title: currentLang === 'es' ? '✓ Recibo Escaneado' : '✓ Receipt Auto-Filled',
message: currentLang === 'es'
? `Se detectó "${parsed.storeName}" por $${parsed.amount.toFixed(2)} y se agregó a gastos de caja.`
: `Detected "${parsed.storeName}" for $${parsed.amount.toFixed(2)} and auto-filled your till paid-out.`,
variant: 'ordered',
durationMs: 4200
});
} else {
if (statusEl) {
statusEl.innerText = currentLang === 'es'
? `✓ Foto lista (no se detectó total — escríbelo manual si aplica)`
: `✓ Photo attached (couldn't read total — enter manually if paid from till)`;
}
}
} catch (err) {
console.warn('Receipt OCR notice:', err);
if (statusEl) {
statusEl.innerText = currentLang === 'es'
? `✓ Foto lista: ${cashOutPhotoNameDraft}`
: `✓ Photo ready: ${cashOutPhotoNameDraft}`;
}
}
}
function handleCashOutPhotoSelected(evt) {
const file = evt && evt.target && evt.target.files ? evt.target.files[0] : null;
if (!file) return;
const compactBar = document.getElementById('co-photo-compact-bar');
const statusEl = document.getElementById('co-photo-status');
if (compactBar) compactBar.style.display = 'flex';
if (statusEl) statusEl.innerText = currentLang === 'es' ? 'Procesando foto del recibo…' : 'Processing receipt photo…';
const reader = new FileReader();
reader.onload = function(e) {
const img = new Image();
img.onload = function() {
const maxW = 1280;
let w = img.width;
let h = img.height;
if (w > maxW) {
h = Math.round(h * (maxW / w));
w = maxW;
}
const canvas = document.createElement('canvas');
canvas.width = w;
canvas.height = h;
const ctx = canvas.getContext('2d');
ctx.drawImage(img, 0, 0, w, h);
const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
cashOutPhotoBase64Draft = dataUrl;
cashOutPhotoMimeDraft = 'image/jpeg';
const safeUser = (currentLoggedInUser || 'Staff').replace(/[^a-zA-Z0-9_-]/g, '');
cashOutPhotoNameDraft = `${getLocalDateKey()}_CashOut_${safeUser}.jpg`;
const prevWrap = document.getElementById('co-photo-preview-wrap');
const prevImg = document.getElementById('co-photo-preview-img');
if (prevImg) prevImg.src = dataUrl;
if (prevWrap) prevWrap.style.display = 'block';
updateCard3QuickBadges();
runReceiptPhotoOcrScan(dataUrl, statusEl);
};
img.src = e.target.result;
};
reader.readAsDataURL(file);
}
function clearCashOutPhoto() {
cashOutPhotoBase64Draft = '';
cashOutPhotoNameDraft = '';
const inp = document.getElementById('co-photo-file-input');
if (inp) inp.value = '';
const prevWrap = document.getElementById('co-photo-preview-wrap');
const compactBar = document.getElementById('co-photo-compact-bar');
if (prevWrap) prevWrap.style.display = 'none';
if (compactBar) compactBar.style.display = 'none';
updateCard3QuickBadges();
}
function resetCashOutFormInputs() {
CASHOUT_FLOAT_DENOMS.forEach(d => {
const inp = document.getElementById('co-qty-' + d.id);
if (inp) inp.value = '';
});
cashOutPaidOutsDraft = [];
cashOutChangeNeededDraft = [];
cashOutCustomTakeOpen = false;
setCard1Expanded(false);
setCard3Expanded(false);
const cw = document.getElementById('co-custom-take-wrap');
if (cw) cw.style.display = 'none';
document.querySelectorAll('#co-change-pills .co-pill-toggle').forEach(b => b.classList.remove('selected'));
['co-rolls-total-input', 'co-take-direct-input', 'co-cashier-notes'].forEach(id => {
const el = document.getElementById(id);
if (el) el.value = '';
});
const chkEl = document.getElementById('co-no-suspended-chk');
if (chkEl) chkEl.checked = false;
cashOutCoinRollCountsDraft = { '2': 0, '1': 0, '025': 0, '010': 0, '005': 0 };
renderCoinRollsDraftChips();
clearCashOutPhoto();
renderCashOutPaidOutRows();
recalcCashOutForm();
updateCard3QuickBadges();
}
function submitEndOfDayCashOut() {
if (typeof isTrainingPracticeMode !== 'undefined' && isTrainingPracticeMode) {
if (typeof notifyTrainingModeBlocked === 'function') notifyTrainingModeBlocked();
return;
}
const nums = getCashOutFormNumbers();
if (nums.remainingFloat <= 0 && nums.envelopeCash <= 0) {
showInfo(currentLang === 'es'
? 'Cuenta el fondo restante de $300.00 antes de enviar el corte de caja.'
: 'Please count the remaining $300.00 float before submitting your cash-out.');
return;
}
const noSusp = Boolean(document.getElementById('co-no-suspended-chk')?.checked);
const notes = (document.getElementById('co-cashier-notes')?.value || '').trim();
const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const entryId = 'co_' + Date.now();
const entry = {
id: entryId,
dateKey: getLocalDateKey(),
submittedTime: timeStr,
createdAt: Date.now(),
cashier: currentLoggedInUser || 'Staff',
posDataSource: cashOutAuphanSourceTag,
denomCounts: nums.denomCounts,
coinRollsTotal: nums.coinRollsTotal,
coinRollCounts: nums.coinRollCounts || {},
floatBreakdownText: (typeof formatClosingFloatBreakdownText === 'function') ? formatClosingFloatBreakdownText(nums.denomCounts, nums.coinRollsTotal, nums.remainingFloat) : '',
remainingFloat: nums.remainingFloat,
floatDiff: nums.floatDiff,
drawerTotal: nums.drawerTotal,
floatAmount: nums.floatAmount,
targetCashTake: nums.targetCashTake,
envelopeCash: nums.envelopeCash,
paidOuts: nums.paidOuts,
paidOutsTotal: nums.paidOutsTotal,
adminExpenses: (nums.paidOuts || []).map(p => ({ category: 'Supplies', desc: p.desc || 'Till supply receipt', amount: Number(p.amount || 0) })),
systemErrorAdj: 0,
posGrossCash: nums.posGrossCash,
cardTipsPaidOut: nums.cardTipsPaidOut,
totalCashAccounted: nums.totalCashAccounted,
cardBatchTotal: nums.cardBatchTotal,
noSuspendedInvoices: noSusp,
changeNeeded: [...cashOutChangeNeededDraft],
cashierNotes: notes,
photoUrl: '',
posExpectedCash: nums.posExpectedCash,
posExpectedCard: nums.posExpectedCard,
posTotalSales: nums.posTotalSales,
adminEnvelopeRecount: '',
cashVariance: nums.cashVariance,
cardVariance: nums.cardVariance,
status: 'Pending',
verifiedBy: '',
bankDeposited: false,
adminNotes: ''
};
const photoB64 = cashOutPhotoBase64Draft;
const photoMime = cashOutPhotoMimeDraft;
const photoName = cashOutPhotoNameDraft;
entry.updatedAt = Date.now();
cashOutEntries.unshift(entry);
if (cashOutEntries.length > 400) cashOutEntries = cashOutEntries.slice(0, 400);
if (typeof recordChangeRequestsFromSubmission === 'function') recordChangeRequestsFromSubmission(entry);
saveCashOutProtectedVault(true, `Cashier Submit (${entry.dateKey})`);
if (typeof recordImmutableManualEntry === 'function') {
recordImmutableManualEntry('cashout', 'cashout_submitted', 'Envelope $' + Number(entry.envelopeCash || 0).toFixed(2) + ' · Float $' + Number(entry.remainingFloat || 0).toFixed(2) + ' · Paid-Outs $' + Number(entry.paidOutsTotal || 0).toFixed(2), entry);
}
saveSombrerosState();
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run
.withSuccessHandler(res => {
if (res && res.ok) {
const match = cashOutEntries.find(x => x.id === entryId);
if (match && res.photoUrl) match.photoUrl = res.photoUrl;
if (res.folderUrl) cashOutReceiptsFolderUrl = res.folderUrl;
saveSombrerosState();
renderCashierRecentCashOuts();
if (isAdminUser(currentLoggedInUser)) renderAdminCashOutReconciliation();
}
})
.withFailureHandler(err => console.warn('Cash-Out Sheet save notice:', err))
.saveSombrerosCashOut(entry, photoB64, photoMime, photoName);
} catch (e) {}
} else if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify({
action: 'saveCashOut',
entry: entry,
photoBase64: photoB64,
photoMime: photoMime,
photoName: photoName
})
})
.then(r => r.json())
.then(res => {
if (res && res.ok) {
const match = cashOutEntries.find(x => x.id === entryId);
if (match && res.photoUrl) match.photoUrl = res.photoUrl;
if (res.folderUrl) cashOutReceiptsFolderUrl = res.folderUrl;
saveSombrerosState();
renderCashierRecentCashOuts();
if (isAdminUser(currentLoggedInUser)) renderAdminCashOutReconciliation();
}
})
.catch(err => console.warn('Cash-Out fetch notice:', err));
}
if (typeof triggerAdminNotificationAlert === 'function') {
const coinsTxt = entry.changeNeeded && entry.changeNeeded.length ? ' | Low coins: ' + entry.changeNeeded.join(', ') : '';
triggerAdminNotificationAlert('cashout', {
title: `End-of-Day Cash-Out (${entry.dateKey})`,
staff: entry.cashier,
summary: `Envelope: $${Number(entry.envelopeCash || 0).toFixed(2)} | Float: $${Number(entry.remainingFloat || 0).toFixed(2)}${coinsTxt}`,
notes: entry.cashierNotes || ''
});
}
resetCashOutFormInputs();
cashierHomeCashOutExpanded = false;
renderCashierRecentCashOuts();
renderHomeDashboard();
triggerBalloonCelebration(
currentLang === 'es' ? '¡Corte de Caja Enviado!' : 'Cash-Out Submitted!',
false
);
showTopToast({
title: currentLang === 'es' ? '✓ Corte de Caja Registrado' : '✓ Cash-Out Logged',
message: currentLang === 'es'
? `Sobre: ${fmtCad(entry.envelopeCash)} • Fondo: ${fmtCad(entry.remainingFloat)} (Rollos: ${fmtCad(entry.coinRollsTotal)})`
: `Envelope: ${fmtCad(entry.envelopeCash)} • Float: ${fmtCad(entry.remainingFloat)} (Rolls: ${fmtCad(entry.coinRollsTotal)})`,
variant: 'procedure',
durationMs: 4200
});
}
function openCashOutReceiptsFolder() {
if (cashOutReceiptsFolderUrl) {
window.open(cashOutReceiptsFolderUrl, '_blank', 'noopener');
return;
}
if (isRunningInsideGoogleAppsScript()) {
showTopToast({
title: 'Google Drive',
message: 'Opening your Sombreros Cash-Out Receipts folder…',
variant: 'amber',
durationMs: 2500
});
google.script.run
.withSuccessHandler(url => {
if (url) {
cashOutReceiptsFolderUrl = url;
saveSombrerosState();
window.open(url, '_blank', 'noopener');
} else {
showInfo('Could not retrieve the Google Drive folder URL yet. Make sure Code.gs is deployed.');
}
})
.withFailureHandler(err => showInfo('Drive folder access error: ' + err))
.getSombrerosCashOutFolderUrl();
} else if (cloudWebAppUrl) {
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(`${cloudWebAppUrl}${sep}action=getCashOutFolder&t=${Date.now()}`)
.then(r => r.json())
.then(res => {
if (res && res.folderUrl) {
cashOutReceiptsFolderUrl = res.folderUrl;
saveSombrerosState();
window.open(res.folderUrl, '_blank', 'noopener');
} else {
showInfo('Deploy Code.gs in Google Apps Script to enable the Google Drive Receipts Folder.');
}
})
.catch(() => showInfo('Could not reach Google Apps Script to open the Receipts folder.'));
} else {
showInfo('Connect your Google Apps Script Web App to open your Google Drive "Sombreros Cash-Out Receipts" folder directly.');
}
}
function renderCashierRecentCashOuts() {
const container = document.getElementById('co-cashier-recent-list');
if (!container) return;
const recent = (cashOutEntries || []).slice(0, 7);
if (recent.length === 0) {
container.innerHTML = `<div style="font-size:12.5px; color:var(--text-muted); padding:8px 0;">${currentLang === 'es' ? 'Aún no hay cortes de caja registrados.' : 'No cash-outs submitted yet.'}</div>`;
return;
}
container.innerHTML = recent.map(e => {
const col = getEmployeeColor(e.cashier);
const isVer = e.status === 'Verified';
const statusCol = isVer ? 'var(--green-zone)' : 'var(--amber-zone)';
const statusTxt = isVer
? (currentLang === 'es' ? 'Verificado ✓' : 'Verified ✓')
: (currentLang === 'es' ? 'Pendiente Admin' : 'Pending Admin');
return `
<div class="history-card" style="padding:12px 14px; margin-bottom:10px; border-left:4px solid ${statusCol};">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
<div style="font-size:13px; font-weight:800; color:var(--text-main);">
${escapeCashOutHtml(e.dateKey)} • ${escapeCashOutHtml(e.submittedTime)}
<span style="color:${col}; margin-left:6px;">(${escapeCashOutHtml(e.cashier)})</span>
</div>
<span style="font-size:10.5px; font-weight:800; color:${statusCol}; border:1px solid ${statusCol}; padding:2px 8px; border-radius:999px;">${statusTxt}</span>
</div>
<div style="display:flex; flex-wrap:wrap; gap:12px; font-size:12px; color:var(--text-secondary);">
<span>Envelope: <strong style="color:var(--green-zone);">${fmtCad(e.envelopeCash)}</strong></span>
${e.remainingFloat != null ? `<span>Float Left: <strong style="color:var(--text-main);">${fmtCad(e.remainingFloat)}</strong>${Number(e.coinRollsTotal || 0) > 0 ? ` (Rolls ${fmtCad(e.coinRollsTotal)})` : ''}</span>` : ''}
${e.posExpectedCard !== '' && e.posExpectedCard != null ? `<span>Non-Cash: <strong style="color:#38BDF8;">${fmtCad(e.posExpectedCard)}</strong></span>` : ''}
${e.posTotalSales !== '' && e.posTotalSales != null ? `<span>Total Revenue: <strong style="color:var(--text-main);">${fmtCad(e.posTotalSales)}</strong></span>` : ''}
</div>
<div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:6px;">
${e.cashVariance !== '' && e.cashVariance != null ? getVarianceBadgeHtml('vs Net Cash Excl. Foreign $', e.cashVariance) : ''}
</div>
${e.changeNeeded && e.changeNeeded.length ? `<div style="font-size:11px; color:var(--amber-zone); margin-top:5px; font-weight:700;">Need Coins / Change: ${escapeCashOutHtml(e.changeNeeded.join(', '))}</div>` : ''}
${(typeof buildEntryClosingFloatCollapsibleHtml === 'function') ? buildEntryClosingFloatCollapsibleHtml(e, 'hist') : ''}
${e.photoUrl ? `<div style="margin-top:6px;"><a href="${escapeCashOutHtml(e.photoUrl)}" target="_blank" rel="noopener" style="font-size:11.5px; font-weight:800; color:var(--brand-teal); text-decoration:underline;">📷 View Saved Receipt Photo ↗</a></div>` : ''}
</div>
`;
}).join('');
}
function getVarianceBadgeHtml(label, diffVal) {
if (diffVal === '' || diffVal === null || diffVal === undefined || isNaN(Number(diffVal))) {
return `<span class="co-var-pill co-var-muted">${label}: —</span>`;
}
const v = Math.round(Number(diffVal) * 100) / 100;
const absV = Math.abs(v);
const cls = absV <= 2 ? 'co-var-green' : (absV <= 10 ? 'co-var-amber' : 'co-var-red');
const prefix = v > 0 ? '+' : '';
return `<span class="co-var-pill ${cls}">${label}: ${prefix}${fmtCad(v)}</span>`;
}
function getEntryExpensesList(entry) {
if (Array.isArray(entry.adminExpenses)) return entry.adminExpenses;
if (Array.isArray(entry.paidOuts) && entry.paidOuts.length) {
return entry.paidOuts.map(p => ({
category: 'Supplies',
desc: p.desc || 'Till supply receipt',
amount: Number(p.amount || 0)
}));
}
return [];
}
function computeAdminCashOutVariances(entry) {
const hasPosCash = entry.posExpectedCash !== '' && entry.posExpectedCash !== null && entry.posExpectedCash !== undefined && !isNaN(Number(entry.posExpectedCash));
const reportCash = hasPosCash ? Number(entry.posExpectedCash) : Number(entry.envelopeCash || 0);
const sysErr = Math.max(0, Math.round(Number(entry.systemErrorAdj || 0) * 100) / 100);
const cashPayments = Math.round((reportCash - sysErr) * 100) / 100;
const expList = getEntryExpensesList(entry);
const cashExpensesTotal = Math.round(expList.reduce((s, r) => s + (Number(r.amount) || 0), 0) * 100) / 100;
const expectedNetCashForBank = Math.round((cashPayments - cashExpensesTotal) * 100) / 100;
const recountProvided = entry.adminEnvelopeRecount !== '' && entry.adminEnvelopeRecount !== null && entry.adminEnvelopeRecount !== undefined && !isNaN(Number(entry.adminEnvelopeRecount));
const actualEnvelopeCash = recountProvided ? Math.round(Number(entry.adminEnvelopeRecount) * 100) / 100 : expectedNetCashForBank;
const shortageSurplus = recountProvided ? Math.round((expectedNetCashForBank - actualEnvelopeCash) * 100) / 100 : 0;
const cashVariance = recountProvided ? Math.round((actualEnvelopeCash - expectedNetCashForBank) * 100) / 100 : (hasPosCash ? Math.round((Number(entry.envelopeCash || 0) - expectedNetCashForBank) * 100) / 100 : '');
const envelopeDiff = recountProvided ? Math.round((actualEnvelopeCash - Number(entry.envelopeCash || 0)) * 100) / 100 : '';
const hasPosCard = entry.posExpectedCard !== '' && entry.posExpectedCard !== null && entry.posExpectedCard !== undefined && !isNaN(Number(entry.posExpectedCard));
const bankPaymentsAdjusted = Math.round(((hasPosCard ? Number(entry.posExpectedCard) : Number(entry.cardBatchTotal || 0)) + sysErr) * 100) / 100;
const totalSalesCalc = Math.round((cashPayments + bankPaymentsAdjusted) * 100) / 100;
return {
reportCash,
sysErr,
cashPayments,
cashExpensesTotal,
expectedNetCashForBank,
actualEnvelopeCash,
recountProvided,
shortageSurplus,
effectiveCashAccounted: actualEnvelopeCash,
cashVariance,
cardVariance: hasPosCard ? 0 : '',
envelopeDiff,
bankPaymentsAdjusted,
totalSalesCalc
};
}
function setAdminCashOutSubTab(subTab) {
cashOutAdminSubTab = subTab || 'envelopes';
const stepLabels = {
envelopes: 'Currently on Step 1 of 3 — Recount daily envelopes',
deposit: 'Currently on Step 2 of 3 — Deduct Chef payout & count bank deposit',
ledger: 'Currently on Step 3 of 3 — Monthly totals, CSV & backups'
};
const hintEl = document.getElementById('co-adm-stepper-active-hint');
if (hintEl) hintEl.innerText = stepLabels[cashOutAdminSubTab] || '';
const batchPanel = document.getElementById('co-adm-sub-batch');
if (batchPanel) batchPanel.style.display = cashOutAdminSubTab === 'batch' ? 'block' : 'none';
['envelopes', 'deposit', 'ledger'].forEach(t => {
const btn = document.getElementById('co-adm-tab-' + t);
const panel = document.getElementById('co-adm-sub-' + t);
const isActiveBtn = (t === cashOutAdminSubTab) || (cashOutAdminSubTab === 'batch' && t === (cashOutBatchReturnTo || 'envelopes'));
if (btn) btn.classList.toggle('active', isActiveBtn);
if (panel) panel.style.display = t === cashOutAdminSubTab ? 'block' : 'none';
});
if (cashOutAdminSubTab === 'batch') {
if (hintEl) hintEl.innerText = 'Batch Entry Mode — Count & submit multiple daily envelopes at once';
renderAdminBatchEnvelopeWorkspace();
} else if (cashOutAdminSubTab === 'envelopes') {
renderAdminEnvelopesList();
} else if (cashOutAdminSubTab === 'deposit') {
renderAdminBankDepositWorkspace();
} else if (cashOutAdminSubTab === 'ledger') {
renderAdminMonthlyLedgerWorkspace();
}
}
function setAdminEnvelopeFilter(mode) {
cashOutAdminEnvelopeFilter = mode === 'all' ? 'all' : 'unbanked';
const btnU = document.getElementById('co-adm-filter-unbanked');
const btnA = document.getElementById('co-adm-filter-all');
if (btnU) btnU.classList.toggle('active-chip', cashOutAdminEnvelopeFilter === 'unbanked');
if (btnA) btnA.classList.toggle('active-chip', cashOutAdminEnvelopeFilter === 'all');
renderAdminEnvelopesList();
}
function setAdminRecountExact(entryId) {
const entry = cashOutEntries.find(e => e.id === entryId);
if (!entry) return;
const calc = computeAdminCashOutVariances(entry);
const inp = document.getElementById(`co-adm-recount-${entryId}`);
if (inp) {
inp.value = calc.expectedNetCashForBank.toFixed(2);
previewAdminCashOutRowCalc(entryId);
}
}
function buildAdminExpenseRowHtml(entryId, row, idx, isTrailingBlank) {
const normCat = normalizeExpenseCategoryName(row.category || 'Supplies');
return `
<div data-adm-exp-idx="${idx}" style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-bottom:6px; ${isTrailingBlank ? 'opacity:0.88;' : ''}">
<select onchange="updateAdminExpenseField('${entryId}', ${idx}, 'category', this.value)" style="background:var(--bg-layer-2); color:var(--text-main); border:1px solid var(--card-border); border-radius:7px; padding:5px 7px; font-size:11.5px; font-weight:700;">
${CASHOUT_EXPENSE_CATEGORIES.map(c => `<option value="${c}" ${normCat === c ? 'selected' : ''}>${c}</option>`).join('')}
</select>
<input type="text" value="${escapeCashOutHtml(row.desc || '')}" placeholder="${isTrailingBlank ? '+ Add receipt / payout note...' : 'Receipt / payout note...'}" oninput="updateAdminExpenseField('${entryId}', ${idx}, 'desc', this.value)" style="flex:1; min-width:110px; background:var(--bg-layer-2); color:var(--text-main); border:1px solid var(--card-border); border-radius:7px; padding:5px 8px; font-size:12px;">
<input type="number" step="0.01" inputmode="decimal" value="${row.amount !== '' && row.amount != null ? row.amount : ''}" placeholder="0.00" oninput="updateAdminExpenseField('${entryId}', ${idx}, 'amount', this.value)" style="width:86px; background:var(--bg-layer-2); color:var(--amber-zone); border:1px solid var(--card-border); border-radius:7px; padding:5px 7px; font-size:12.5px; font-weight:800; text-align:right;">
<button type="button" onclick="removeAdminExpenseRow('${entryId}', ${idx})" style="background:rgba(239,68,68,0.15); border:none; color:var(--red-zone); width:26px; height:26px; border-radius:7px; font-weight:800; cursor:pointer; ${isTrailingBlank ? 'visibility:hidden;' : ''}">✕</button>
</div>
`;
}
function ensureTrailingBlankExpense(entry) {
if (!Array.isArray(entry.adminExpenses)) {
entry.adminExpenses = getEntryExpensesList(entry).map(r => ({
category: normalizeExpenseCategoryName(r.category),
desc: r.desc || '',
amount: r.amount !== undefined && r.amount !== null ? r.amount : ''
}));
}
const last = entry.adminExpenses[entry.adminExpenses.length - 1];
const lastIsBlank = last && String(last.desc || '').trim() === '' && (last.amount === '' || last.amount === null || last.amount === undefined);
if (!lastIsBlank) {
entry.adminExpenses.push({ category: 'Supplies', desc: '', amount: '' });
}
return entry.adminExpenses;
}
function addAdminExpenseRow(entryId, presetCategory = 'Supplies') {
const entry = cashOutEntries.find(e => e.id === entryId);
if (!entry) return;
ensureTrailingBlankExpense(entry);
const last = entry.adminExpenses[entry.adminExpenses.length - 1];
if (last && String(last.desc || '').trim() === '' && (last.amount === '' || last.amount === null || last.amount === undefined)) {
last.category = presetCategory;
} else {
entry.adminExpenses.push({ category: presetCategory, desc: '', amount: '' });
}
renderAdminEnvelopesList();
}
function removeAdminExpenseRow(entryId, idx) {
const entry = cashOutEntries.find(e => e.id === entryId);
if (!entry || !Array.isArray(entry.adminExpenses)) return;
entry.adminExpenses.splice(idx, 1);
ensureTrailingBlankExpense(entry);
entry.paidOutsTotal = Math.round(entry.adminExpenses.reduce((s, r) => s + (Number(r.amount) || 0), 0) * 100) / 100;
renderAdminEnvelopesList();
}
function updateAdminExpenseField(entryId, idx, field, val) {
const entry = cashOutEntries.find(e => e.id === entryId);
if (!entry) return;
ensureTrailingBlankExpense(entry);
if (!entry.adminExpenses[idx]) return;
entry.adminExpenses[idx][field] = field === 'amount' ? (val === '' ? '' : Number(val)) : val;
entry.paidOutsTotal = Math.round(entry.adminExpenses.reduce((s, r) => s + (Number(r.amount) || 0), 0) * 100) / 100;
const isLast = idx === entry.adminExpenses.length - 1;
const curRow = entry.adminExpenses[idx];
const hasContent = String(curRow.desc || '').trim() !== '' || (curRow.amount !== '' && curRow.amount !== null && curRow.amount !== undefined);
if (isLast && hasContent) {
const curDom = document.querySelector(`#co-adm-exp-list-${entryId} [data-adm-exp-idx="${idx}"]`);
if (curDom) {
curDom.style.opacity = '1';
const rmBtn = curDom.querySelector('button');
if (rmBtn) rmBtn.style.visibility = 'visible';
}
const newIdx = entry.adminExpenses.length;
entry.adminExpenses.push({ category: 'Supplies', desc: '', amount: '' });
const listEl = document.getElementById(`co-adm-exp-list-${entryId}`);
if (listEl) {
listEl.insertAdjacentHTML('beforeend', buildAdminExpenseRowHtml(entryId, entry.adminExpenses[newIdx], newIdx, true));
}
}
previewAdminCashOutRowCalc(entryId);
}
function syncAuphanForAdminEnvelope(entryId) {
const entry = cashOutEntries.find(e => e.id === entryId);
if (!entry) return;
const applyRes = (res) => {
if (res && res.ok && res.data) {
const d = res.data;
const tipsNum = Math.abs(Number(d.nonCashTips ?? d.cardTips ?? 0));
const netCashNum = d.netCashExclForeign ?? d.netCash ?? (d.grossCash != null ? Math.round((Number(d.grossCash) - tipsNum) * 100) / 100 : '');
const nonCashNum = d.nonCashTotal ?? d.cardTotal ?? '';
const totalRevNum = d.totalRevenue ?? d.totalSales ?? '';
if (netCashNum !== '') entry.posExpectedCash = Math.round(Number(netCashNum) * 100) / 100;
if (nonCashNum !== '') {
entry.posExpectedCard = Math.round(Number(nonCashNum) * 100) / 100;
entry.cardBatchTotal = entry.posExpectedCard;
}
if (totalRevNum !== '') entry.posTotalSales = Math.round(Number(totalRevNum) * 100) / 100;
entry.cardTipsPaidOut = tipsNum;
entry.posDataSource = 'Auphan API';
entry.updatedAt = Date.now();
saveCashOutProtectedVault(false);
saveSombrerosState();
renderAdminCashOutReconciliation();
showTopToast({ title: '☁ Auphan Auto-Populated', message: `${entry.dateKey} synced (${fmtCad(entry.posExpectedCash)} cash, ${fmtCad(entry.posExpectedCard)} cards).`, variant: 'ordered', durationMs: 3200 });
} else {
showTopToast({ title: 'Auphan Sync Notice', message: (res && res.error) ? res.error : 'Auphan EOD API not connected yet — tap ✎ Edit POS to enter figures.', variant: 'amber', durationMs: 3400 });
}
};
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run.withSuccessHandler(applyRes).withFailureHandler(() => applyRes({ ok: false })).getAuphanEodSummary(entry.dateKey);
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(`${cloudWebAppUrl}${sep}action=getAuphanEod&date=${encodeURIComponent(entry.dateKey)}&t=${Date.now()}`)
.then(r => r.json()).then(applyRes).catch(() => applyRes({ ok: false }));
} else {
applyRes({ ok: false, error: 'Auphan API not connected yet — tap ✎ Edit POS to enter figures manually.' });
}
}
function toggleAdminPosEditDrawer(entryId) {
const el = document.getElementById(`co-adm-pos-drawer-${entryId}`);
if (el) el.style.display = el.style.display === 'none' ? 'block' : 'none';
}
function previewAdminCashOutRowCalc(entryId) {
const entry = cashOutEntries.find(e => e.id === entryId);
if (!entry) return;
const recVal = document.getElementById(`co-adm-recount-${entryId}`)?.value;
const posCashVal = document.getElementById(`co-adm-poscash-${entryId}`)?.value;
const posCardVal = document.getElementById(`co-adm-poscard-${entryId}`)?.value;
const sysErrVal = document.getElementById(`co-adm-syserr-${entryId}`)?.value;
const temp = Object.assign({}, entry, {
adminEnvelopeRecount: recVal !== undefined ? (recVal === '' ? '' : Number(recVal)) : entry.adminEnvelopeRecount,
posExpectedCash: posCashVal !== undefined ? (posCashVal === '' ? '' : Number(posCashVal)) : entry.posExpectedCash,
posExpectedCard: posCardVal !== undefined ? (posCardVal === '' ? '' : Number(posCardVal)) : entry.posExpectedCard,
systemErrorAdj: sysErrVal !== undefined ? (Number(sysErrVal) || 0) : (entry.systemErrorAdj || 0)
});
const v = computeAdminCashOutVariances(temp);
const badgeBox = document.getElementById(`co-adm-vars-${entryId}`);
if (badgeBox) {
const shortLabel = !v.recountProvided
? `<span class="co-var-pill co-var-muted">Expected in Envelope: ${fmtCad(v.expectedNetCashForBank)}</span>`
: (Math.abs(v.shortageSurplus) <= 0.05
? `<span class="co-var-pill co-var-green">✓ Exact Match ($0.00)</span>`
: `<span class="co-var-pill ${Math.abs(v.shortageSurplus) <= 5 ? 'co-var-amber' : 'co-var-red'}">${v.shortageSurplus > 0 ? 'Shortage' : 'Surplus'}: ${v.shortageSurplus > 0 ? '-' : '+'}${fmtCad(Math.abs(v.shortageSurplus))}</span>`);
badgeBox.innerHTML = `
${shortLabel}
<span class="co-var-pill co-var-muted">Expenses: ${fmtCad(v.cashExpensesTotal)}</span>
<span class="co-var-pill co-var-green">Net for Bank: ${fmtCad(v.actualEnvelopeCash)}</span>
`;
}
const exactBtn = document.getElementById(`co-adm-exact-btn-${entryId}`);
if (exactBtn) exactBtn.innerText = `✓ Exact (${fmtCad(v.expectedNetCashForBank)})`;
}
function saveAdminCashOutVerification(entryId, markVerified, toggleDeposited) {
if (!isAdminUser(currentLoggedInUser)) {
requireManagerPIN(() => saveAdminCashOutVerification(entryId, markVerified, toggleDeposited));
return;
}
const entry = cashOutEntries.find(e => e.id === entryId);
if (!entry) return;
const recVal = document.getElementById(`co-adm-recount-${entryId}`)?.value;
const posCashVal = document.getElementById(`co-adm-poscash-${entryId}`)?.value;
const posCardVal = document.getElementById(`co-adm-poscard-${entryId}`)?.value;
const posTotalVal = document.getElementById(`co-adm-postotal-${entryId}`)?.value;
const sysErrVal = document.getElementById(`co-adm-syserr-${entryId}`)?.value;
const admNotesVal = document.getElementById(`co-adm-notes-${entryId}`)?.value;
if (recVal !== undefined) entry.adminEnvelopeRecount = recVal === '' ? '' : Math.round(Number(recVal) * 100) / 100;
if (posCashVal !== undefined) entry.posExpectedCash = posCashVal === '' ? '' : Math.round(Number(posCashVal) * 100) / 100;
if (posCardVal !== undefined) entry.posExpectedCard = posCardVal === '' ? '' : Math.round(Number(posCardVal) * 100) / 100;
if (posTotalVal !== undefined) entry.posTotalSales = posTotalVal === '' ? '' : Math.round(Number(posTotalVal) * 100) / 100;
if (sysErrVal !== undefined) entry.systemErrorAdj = Math.max(0, Math.round((Number(sysErrVal) || 0) * 100) / 100);
if (admNotesVal !== undefined) entry.adminNotes = admNotesVal.trim();
const cleanExp = getEntryExpensesList(entry)
.map(r => ({ category: normalizeExpenseCategoryName(r.category), desc: String(r.desc || '').trim(), amount: Math.round((Number(r.amount) || 0) * 100) / 100 }))
.filter(r => r.amount !== 0 || r.desc !== '');
entry.adminExpenses = cleanExp;
entry.paidOutsTotal = Math.round(cleanExp.reduce((s, r) => s + r.amount, 0) * 100) / 100;
const calc = computeAdminCashOutVariances(entry);
entry.cashVariance = calc.cashVariance;
entry.cardVariance = calc.cardVariance;
entry.shortageSurplus = calc.shortageSurplus;
entry.netCashForBank = calc.actualEnvelopeCash;
entry.updatedAt = Date.now();
if (markVerified) {
entry.status = 'Verified';
entry.verifiedBy = currentLoggedInUser;
}
if (toggleDeposited) {
entry.bankDeposited = !entry.bankDeposited;
if (!entry.bankDeposited) entry.depositBatchId = '';
}
saveCashOutProtectedVault(true, `Admin Verified (${entry.dateKey})`);
saveSombrerosState();
const updatesPayload = {
posExpectedCash: entry.posExpectedCash,
posExpectedCard: entry.posExpectedCard,
posTotalSales: entry.posTotalSales,
systemErrorAdj: entry.systemErrorAdj,
adminExpenses: entry.adminExpenses,
paidOutsTotal: entry.paidOutsTotal,
adminEnvelopeRecount: entry.adminEnvelopeRecount,
shortageSurplus: entry.shortageSurplus,
netCashForBank: entry.netCashForBank,
cashVariance: entry.cashVariance,
cardVariance: entry.cardVariance,
status: entry.status,
verifiedBy: entry.verifiedBy,
bankDeposited: entry.bankDeposited,
adminNotes: entry.adminNotes
};
if (isRunningInsideGoogleAppsScript()) {
try { google.script.run.updateSombrerosCashOutAdmin(entry.id, updatesPayload); } catch (e) {}
} else if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify({ action: 'updateCashOutAdmin', entryId: entry.id, updates: updatesPayload })
}).catch(() => {});
}
renderAdminCashOutReconciliation();
if (typeof renderAdminCommandCenter === 'function') {
try { renderAdminCommandCenter(); } catch (e) {}
}
showTopToast({
title: toggleDeposited ? (entry.bankDeposited ? '✓ Marked Banked' : 'Returned to Safe') : '✓ Envelope Verified & Backed Up',
message: `${entry.dateKey} • Net for Bank: ${fmtCad(calc.actualEnvelopeCash)}`,
variant: 'procedure',
durationMs: 3000
});
}
function buildModalExpenseRowHtml(row, idx, isTrailingBlank) {
const normCat = normalizeExpenseCategoryName(row.category || 'Supplies');
return `
<div data-mod-exp-idx="${idx}" style="display:flex; gap:5px; align-items:center; flex-wrap:wrap; margin-bottom:6px; ${isTrailingBlank ? 'opacity:0.88;' : ''}">
<select onchange="updateModalExpenseField(${idx}, 'category', this.value)" style="background:var(--bg-dark); color:var(--text-main); border:1px solid var(--card-border); border-radius:7px; padding:5px 6px; font-size:11px; font-weight:700;">
${CASHOUT_EXPENSE_CATEGORIES.map(c => `<option value="${c}" ${normCat === c ? 'selected' : ''}>${c}</option>`).join('')}
</select>
<input type="text" value="${escapeCashOutHtml(row.desc || '')}" placeholder="${isTrailingBlank ? '+ Receipt / payout...' : 'Receipt / note...'}" oninput="updateModalExpenseField(${idx}, 'desc', this.value)" style="flex:1; min-width:95px; background:var(--bg-dark); color:var(--text-main); border:1px solid var(--card-border); border-radius:7px; padding:5px 7px; font-size:12px;">
<input type="number" step="0.01" inputmode="decimal" value="${row.amount !== '' && row.amount != null ? row.amount : ''}" placeholder="0.00" oninput="updateModalExpenseField(${idx}, 'amount', this.value)" style="width:78px; background:var(--bg-dark); color:var(--amber-zone); border:1px solid var(--card-border); border-radius:7px; padding:5px 6px; font-size:12px; font-weight:800; text-align:right;">
<button type="button" onclick="removeModalExpenseRow(${idx})" style="background:rgba(239,68,68,0.16); border:none; color:var(--red-zone); width:24px; height:24px; border-radius:6px; font-weight:800; cursor:pointer; ${isTrailingBlank ? 'visibility:hidden;' : ''}">✕</button>
</div>
`;
}
function updateModalExpenseField(idx, field, val) {
if (!cashOutModalExpensesDraft[idx]) return;
cashOutModalExpensesDraft[idx][field] = field === 'amount' ? (val === '' ? '' : Number(val)) : val;
const isLast = idx === cashOutModalExpensesDraft.length - 1;
const curRow = cashOutModalExpensesDraft[idx];
const hasVal = String(curRow.desc || '').trim() !== '' || (curRow.amount !== '' && curRow.amount !== null && curRow.amount !== undefined);
if (isLast && hasVal) {
const curDom = document.querySelector(`#co-man-exp-list [data-mod-exp-idx="${idx}"]`);
if (curDom) {
curDom.style.opacity = '1';
const rmBtn = curDom.querySelector('button');
if (rmBtn) rmBtn.style.visibility = 'visible';
}
const newIdx = cashOutModalExpensesDraft.length;
cashOutModalExpensesDraft.push({ category: 'Supplies', desc: '', amount: '' });
const listEl = document.getElementById('co-man-exp-list');
if (listEl) listEl.insertAdjacentHTML('beforeend', buildModalExpenseRowHtml(cashOutModalExpensesDraft[newIdx], newIdx, true));
}
recalcAdminModalPreview();
}
function removeModalExpenseRow(idx) {
cashOutModalExpensesDraft.splice(idx, 1);
if (cashOutModalExpensesDraft.length === 0) {
cashOutModalExpensesDraft.push({ category: 'Supplies', desc: '', amount: '' });
}
const listEl = document.getElementById('co-man-exp-list');
if (listEl) {
listEl.innerHTML = cashOutModalExpensesDraft.map((r, i) => buildModalExpenseRowHtml(r, i, i === cashOutModalExpensesDraft.length - 1 && String(r.desc || '').trim() === '' && (r.amount === '' || r.amount == null))).join('');
}
recalcAdminModalPreview();
}
function recalcAdminModalPreview() {
const cashVal = Number(document.getElementById('co-man-cash')?.value) || 0;
const expTot = Math.round(cashOutModalExpensesDraft.reduce((s, r) => s + (Number(r.amount) || 0), 0) * 100) / 100;
const expectedInEnv = Math.round((cashVal - expTot) * 100) / 100;
const recRaw = document.getElementById('co-man-recount')?.value;
const hasRec = recRaw !== undefined && recRaw !== '';
const actualCnt = hasRec ? Math.round(Number(recRaw) * 100) / 100 : expectedInEnv;
const diff = Math.round((actualCnt - expectedInEnv) * 100) / 100;
const recInp = document.getElementById('co-man-recount');
if (recInp) recInp.placeholder = `Leave blank if exact (${fmtCad(expectedInEnv)})`;
const el = document.getElementById('co-man-net-preview');
if (el) {
const diffHtml = !hasRec
? `<span style="color:var(--green-zone); font-weight:700;">✓ Assumed exact</span>`
: (Math.abs(diff) <= 0.05
? `<span style="color:var(--green-zone); font-weight:800;">✓ Exact match</span>`
: `<span style="color:var(--amber-zone); font-weight:800;">${diff < 0 ? 'Short' : 'Over'} ${fmtCad(Math.abs(diff))}</span>`);
el.innerHTML = `Receipts: <strong style="color:var(--amber-zone);">${fmtCad(expTot)}</strong> • Expected in envelope: <strong style="color:var(--green-zone);">${fmtCad(expectedInEnv)}</strong> • ${diffHtml}`;
}
}
function fetchAuphanEodForAdminModal(dateKey) {
const statusEl = document.getElementById('co-man-auphan-status');
if (statusEl) {
statusEl.innerText = '☁ Pulling Auphan Cash Out Report for ' + dateKey + '…';
statusEl.style.color = '#38BDF8';
}
const applyModalRes = (res) => {
const cashInp = document.getElementById('co-man-cash');
const bankInp = document.getElementById('co-man-bank');
const recInp = document.getElementById('co-man-recount');
if (res && res.ok && res.data) {
const d = res.data;
const tipsNum = Math.abs(Number(d.nonCashTips ?? d.cardTips ?? 0));
const netCashNum = d.netCashExclForeign ?? d.netCash ?? (d.grossCash != null ? Math.round((Number(d.grossCash) - tipsNum) * 100) / 100 : '');
const nonCashNum = d.nonCashTotal ?? d.cardTotal ?? '';
if (cashInp && netCashNum !== '') cashInp.value = Number(netCashNum).toFixed(2);
if (bankInp && nonCashNum !== '') bankInp.value = Number(nonCashNum).toFixed(2);
if (recInp && netCashNum !== '' && recInp.value === '') recInp.placeholder = Number(netCashNum).toFixed(2);
if (statusEl) {
statusEl.innerText = `✓ Auto-populated from Auphan (${dateKey}) — Non Cash Tips (${fmtCad(tipsNum)}) already deducted.`;
statusEl.style.color = 'var(--green-zone)';
}
recalcAdminModalPreview();
} else {
const curCash = getOptionalNumberInput('co-pos-netcash-input');
const curCard = getOptionalNumberInput('co-pos-card-input');
if (dateKey === getLocalDateKey() && (curCash !== '' || curCard !== '')) {
if (cashInp && curCash !== '') cashInp.value = Number(curCash).toFixed(2);
if (bankInp && curCard !== '') bankInp.value = Number(curCard).toFixed(2);
if (statusEl) {
statusEl.innerText = '✓ Pre-filled from today’s loaded Cash-Out report values.';
statusEl.style.color = 'var(--green-zone)';
}
recalcAdminModalPreview();
} else if (statusEl) {
statusEl.innerText = 'Auphan API offline/pending for ' + dateKey + ' — enter report numbers or cash payout below.';
statusEl.style.color = 'var(--amber-zone)';
}
}
};
if (isRunningInsideGoogleAppsScript()) {
try {
google.script.run.withSuccessHandler(applyModalRes).withFailureHandler(() => applyModalRes({ ok: false })).getAuphanEodSummary(dateKey);
return;
} catch (e) {}
}
if (cloudWebAppUrl) {
const sep = cloudWebAppUrl.includes('?') ? '&' : '?';
fetch(`${cloudWebAppUrl}${sep}action=getAuphanEod&date=${encodeURIComponent(dateKey)}&t=${Date.now()}`)
.then(r => r.json()).then(applyModalRes).catch(() => applyModalRes({ ok: false }));
} else {
applyModalRes({ ok: false });
}
}
function openManualAdminEnvelopeModal() {
const todayKey = getLocalDateKey();
cashOutModalExpensesDraft = [{ category: 'Supplies', desc: '', amount: '' }];
cashOutQuickModalDenoms = {};
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.innerHTML = `
<div style="display:flex; flex-direction:column; gap:10px;">
<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
<div style="display:flex; gap:6px; align-items:center; flex:0 0 auto;">
<label for="co-man-date" style="font-size:11px; font-weight:800; color:var(--text-muted);">Date</label>
<input type="date" id="co-man-date" value="${todayKey}" onchange="fetchAuphanEodForAdminModal(this.value)" class="notes-box" style="width:155px; min-height:36px; margin-bottom:0; padding:6px 9px; font-size:12.5px;">
<button type="button" onclick="fetchAuphanEodForAdminModal(document.getElementById('co-man-date').value)" style="background:var(--bg-layer-2); border:1px solid #38BDF8; color:#38BDF8; padding:7px 10px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer; white-space:nowrap;">↻ Pull Auphan</button>
</div>
<div id="co-man-auphan-status" style="font-size:11px; font-weight:700; color:#38BDF8; flex:1; min-width:160px;">☁ Checking Auphan Cash Out Report…</div>
</div>
<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
<div>
<label for="co-man-cash" style="display:block; font-size:11px; font-weight:800; color:var(--green-zone); margin-bottom:3px;">Net Cash Excl. Foreign $ ($)</label>
<input type="number" step="0.01" inputmode="decimal" id="co-man-cash" placeholder="0.00" oninput="recalcAdminModalPreview()" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:14px; font-weight:800;">
</div>
<div>
<label for="co-man-bank" style="display:block; font-size:11px; font-weight:800; color:#38BDF8; margin-bottom:3px;">Non-Cash (MC/Visa/Debit) ($)</label>
<input type="number" step="0.01" inputmode="decimal" id="co-man-bank" placeholder="0.00" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:14px; font-weight:800;">
</div>
</div>
<div style="background:var(--bg-layer-2); border:1px solid var(--card-border); border-radius:10px; padding:9px 10px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
<span style="font-size:10.5px; font-weight:800; color:var(--brand-teal); text-transform:uppercase;">Staff Receipts Inside Envelope (Optional)</span>
<span style="font-size:10px; color:var(--text-muted);">Type to auto-add another row</span>
</div>
<div id="co-man-exp-list">
${buildModalExpenseRowHtml(cashOutModalExpensesDraft[0], 0, true)}
</div>
<div id="co-man-net-preview" style="font-size:11.5px; color:var(--text-muted); margin-top:4px; padding-top:5px; border-top:1px solid var(--separator-color);">Receipts: $0.00 • Expected in envelope: $0.00</div>
</div>
<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
<div>
<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:3px;">
<label for="co-man-recount" style="font-size:10.5px; font-weight:800; color:var(--green-zone);">Actual Cash Counted ($)</label>
<button type="button" onclick="toggleQuickModalBillsGrid()" class="co-subtle-toggle-btn" style="padding:2px 7px; font-size:10px; border-color:#38BDF8; color:#38BDF8;">🧮 Bills Grid ▾</button>
</div>
<input type="number" step="0.01" inputmode="decimal" id="co-man-recount" placeholder="Leave blank if exact" oninput="recalcAdminModalPreview()" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13.5px;">
</div>
<div>
<label for="co-man-syserr" style="display:block; font-size:10.5px; font-weight:700; color:var(--amber-zone); margin-bottom:3px;">System Error (Card as Cash $)</label>
<input type="number" step="0.01" min="0" inputmode="decimal" id="co-man-syserr" placeholder="0.00" oninput="recalcAdminModalPreview()" class="notes-box" style="min-height:38px; margin-bottom:0; padding:7px 10px; font-size:13px;">
</div>
</div>
<div id="co-man-bills-grid-drawer" style="display:none; background:var(--bg-layer-2); border:1px solid rgba(56,189,248,0.35); border-radius:10px; padding:9px 10px;"></div>
<div>
<label for="co-man-note" style="display:block; font-size:10.5px; font-weight:700; color:var(--text-muted); margin-bottom:3px;">Admin Note (Optional)</label>
<input type="text" id="co-man-note" placeholder="Optional note..." class="notes-box" style="min-height:36px; margin-bottom:0; padding:7px 10px; font-size:13px;">
</div>
</div>
`;
}
showModal({
title: 'Add Daily Envelope',
text: 'Auto-pulls Auphan Cash Out Report values. Add any staff receipts inside the envelope (Chef payroll is deducted in Step 2: Bank Run).',
type: 'custom-editor',
wide: true,
confirmLabel: 'Save & Back Up ✓',
onConfirm: () => {
const dKey = document.getElementById('co-man-date')?.value || todayKey;
const cashVal = Math.round((Number(document.getElementById('co-man-cash')?.value) || 0) * 100) / 100;
const bankVal = Math.round((Number(document.getElementById('co-man-bank')?.value) || 0) * 100) / 100;
const recRaw = document.getElementById('co-man-recount')?.value;
const note = (document.getElementById('co-man-note')?.value || '').trim();
const cleanExp = cashOutModalExpensesDraft
.map(r => ({ category: normalizeExpenseCategoryName(r.category), desc: String(r.desc || '').trim(), amount: Math.round((Number(r.amount) || 0) * 100) / 100 }))
.filter(r => r.amount !== 0 || r.desc !== '');
const sysErrVal = Math.max(0, Math.round((Number(document.getElementById('co-man-syserr')?.value) || 0) * 100) / 100);
const expTot = Math.round(cleanExp.reduce((s, r) => s + r.amount, 0) * 100) / 100;
const expectedNet = Math.round((cashVal - sysErrVal - expTot) * 100) / 100;
const actualRecount = (recRaw !== undefined && recRaw !== '') ? Math.round(Number(recRaw) * 100) / 100 : expectedNet;
const shortage = Math.round((expectedNet - actualRecount) * 100) / 100;
const newEntry = {
id: 'co_' + Date.now(),
dateKey: dKey,
submittedTime: 'Admin Entry',
createdAt: Date.now(),
updatedAt: Date.now(),
cashier: currentLoggedInUser || 'Admin',
posDataSource: document.getElementById('co-man-auphan-status')?.innerText.includes('Auto-populated') ? 'Auphan API' : 'Admin Manual',
denomCounts: {},
coinRollsTotal: 0,
remainingFloat: CASHOUT_FLOAT_AMOUNT,
floatDiff: 0,
drawerTotal: Math.round((cashVal + CASHOUT_FLOAT_AMOUNT) * 100) / 100,
floatAmount: CASHOUT_FLOAT_AMOUNT,
targetCashTake: cashVal,
envelopeCash: cashVal,
paidOuts: [],
paidOutsTotal: expTot,
adminExpenses: cleanExp,
systemErrorAdj: sysErrVal,
adminDenomCounts: Object.assign({}, cashOutQuickModalDenoms),
posGrossCash: '',
cardTipsPaidOut: 0,
totalCashAccounted: actualRecount,
cardBatchTotal: bankVal,
noSuspendedInvoices: true,
changeNeeded: [],
cashierNotes: '',
photoUrl: '',
posExpectedCash: cashVal,
posExpectedCard: bankVal,
posTotalSales: Math.round((cashVal + bankVal) * 100) / 100,
adminEnvelopeRecount: actualRecount,
shortageSurplus: shortage,
netCashForBank: actualRecount,
cashVariance: Math.round((actualRecount - expectedNet) * 100) / 100,
cardVariance: 0,
status: 'Verified',
verifiedBy: currentLoggedInUser || 'Admin',
bankDeposited: false,
adminNotes: note
};
cashOutEntries.unshift(newEntry);
cashOutEntries.sort((a, b) => String(b.dateKey || '').localeCompare(String(a.dateKey || '')));
saveCashOutProtectedVault(true, `Admin Entry (${dKey})`);
saveSombrerosState();
renderAdminCashOutReconciliation();
}
});
setTimeout(() => fetchAuphanEodForAdminModal(todayKey), 40);
}
function renderAdminCashOutReconciliation() {
const kpiEl = document.getElementById('co-admin-kpi-strip');
if (!kpiEl) return;
const entries = cashOutEntries || [];
const pendingCount = entries.filter(e => (e.status || 'Pending') !== 'Verified').length;
const unbankedEntries = entries.filter(e => !e.bankDeposited);
const safeCashTotal = Math.round(unbankedEntries.reduce((sum, e) => sum + computeAdminCashOutVariances(e).actualEnvelopeCash, 0) * 100) / 100;
const curMonth = getLocalDateKey().slice(0, 7);
const mtdEntries = entries.filter(e => String(e.dateKey || '').startsWith(curMonth));
const mtdSales = Math.round(mtdEntries.reduce((s, e) => s + computeAdminCashOutVariances(e).totalSalesCalc, 0) * 100) / 100;
const mtdExpenses = Math.round(mtdEntries.reduce((s, e) => s + computeAdminCashOutVariances(e).cashExpensesTotal, 0) * 100) / 100;
if (typeof reconcileAutoRestockedChangeRequestsFromLatestFloat === 'function') {
reconcileAutoRestockedChangeRequestsFromLatestFloat(false);
}
const activeLiveCoinReqs = (typeof getActiveChangeRequestsList === 'function') ? getActiveChangeRequestsList() : [];
const activeLiveCoinTotal = (typeof computeActiveChangeRequestsTotalDollars === 'function') ? computeActiveChangeRequestsTotalDollars(activeLiveCoinReqs) : 0;
const latestChangeAlert = activeLiveCoinReqs.length > 0
? {
count: activeLiveCoinReqs.length,
totalDollars: activeLiveCoinTotal,
changeNeeded: activeLiveCoinReqs.map(r => r.denomLabel),
shortSummary: activeLiveCoinReqs.slice(0, 3).map(r => r.denomLabel.split(' ')[0] + '×' + Math.max(1, Number(r.requestQty || 1))).join(', ') + (activeLiveCoinReqs.length > 3 ? ` +${activeLiveCoinReqs.length - 3} more` : ''),
dateKey: activeLiveCoinReqs[0].requestedDate || getLocalDateKey(),
cashier: activeLiveCoinReqs[0].requestedBy || 'Staff'
}
: null;
kpiEl.innerHTML = `
<div class="history-card" style="margin-bottom:0; padding:11px 13px; border-left:4px solid var(--green-zone); cursor:pointer;" onclick="setAdminCashOutSubTab('deposit')">
<div style="font-size:10px; color:var(--text-muted); font-weight:700; text-transform:uppercase;">Cash in Safe (Unbanked)</div>
<div style="font-size:20px; font-weight:900; color:var(--green-zone); margin-top:2px;">${fmtCad(safeCashTotal)}</div>
<div style="font-size:10.5px; color:var(--text-muted);">${unbankedEntries.length} envelope(s) → Tap to deposit</div>
</div>
<div class="history-card" style="margin-bottom:0; padding:11px 13px; border-left:4px solid ${pendingCount > 0 ? 'var(--amber-zone)' : 'var(--brand-teal)'};">
<div style="font-size:10px; color:var(--text-muted); font-weight:700; text-transform:uppercase;">To Recount at Home</div>
<div style="font-size:20px; font-weight:900; color:${pendingCount > 0 ? 'var(--amber-zone)' : 'var(--brand-teal)'}; margin-top:2px;">${pendingCount} Envelope${pendingCount === 1 ? '' : 's'}</div>
<div style="font-size:10.5px; color:var(--text-muted);">${entries.length} total logged</div>
</div>
<div class="history-card" style="margin-bottom:0; padding:11px 13px; border-left:4px solid #38BDF8; cursor:pointer;" onclick="setAdminCashOutSubTab('ledger')">
<div style="font-size:10px; color:var(--text-muted); font-weight:700; text-transform:uppercase;">${curMonth} MTD Sales</div>
<div style="font-size:19px; font-weight:900; color:#38BDF8; margin-top:2px;">${fmtCad(mtdSales)}</div>
<div style="font-size:10.5px; color:var(--text-muted);">Cash payouts/receipts: ${fmtCad(mtdExpenses)}</div>
</div>
<div class="history-card" style="margin-bottom:0; padding:11px 13px; border-left:4px solid ${latestChangeAlert ? 'var(--amber-zone)' : 'var(--green-zone)'}; cursor:pointer;" onclick="jumpToAdminCoinAlertSection()">
<div style="display:flex; justify-content:space-between; align-items:center; gap:4px;">
<span style="font-size:10px; color:var(--text-muted); font-weight:700; text-transform:uppercase;">Bank Coin Alert</span>
<span style="font-size:9.5px; font-weight:800; color:${latestChangeAlert ? 'var(--amber-zone)' : 'var(--brand-teal)'};">Jump ▾</span>
</div>
<div style="font-size:${latestChangeAlert ? '16px' : '15px'}; font-weight:900; color:${latestChangeAlert ? 'var(--amber-zone)' : 'var(--green-zone)'}; margin-top:2px;">
${latestChangeAlert ? `${latestChangeAlert.count} Requested · $${latestChangeAlert.totalDollars}` : '✓ All Stocked'}
</div>
<div style="font-size:10.5px; color:var(--text-muted); margin-top:1px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
${latestChangeAlert ? escapeCashOutHtml(latestChangeAlert.shortSummary) + ' · Tap to manage' : '0 pending · Tap to view float'}
</div>
</div>
`;
const s1Badge = document.getElementById('co-step1-badge');
const s2Badge = document.getElementById('co-step2-badge');
const s3Badge = document.getElementById('co-step3-badge');
if (s1Badge) {
s1Badge.innerText = pendingCount > 0 ? `${pendingCount} to recount` : `${unbankedEntries.length} verified`;
}
if (s2Badge) {
s2Badge.innerText = `${fmtCad(safeCashTotal)} (${unbankedEntries.length} env)`;
}
if (s3Badge) {
s3Badge.innerText = `${curMonth} • ${fmtCad(mtdSales)}`;
}
if (typeof renderAdminLatestRegisterFloatPanel === 'function') renderAdminLatestRegisterFloatPanel();
setAdminCashOutSubTab(cashOutAdminSubTab || 'envelopes');
}
function renderAdminEnvelopesList() {
const listEl = document.getElementById('co-admin-reconcile-list');
if (!listEl) return;
const allEntries = cashOutEntries || [];
const entries = cashOutAdminEnvelopeFilter === 'unbanked'
? allEntries.filter(e => !e.bankDeposited)
: allEntries;
if (entries.length === 0) {
listEl.innerHTML = `<div class="history-card" style="text-align:center; color:var(--text-muted); font-size:13px;">${allEntries.length === 0 ? 'No cash-outs submitted yet. Cashiers log their closing count in the Cashier Cash-Out Form tab, or tap "+ Add Day / Cash Payout" above (auto-pulls Auphan POS).' : 'All logged envelopes have been deposited to the bank! Switch to "All Envelopes" or "Monthly Ledger" to review past days.'}</div>`;
return;
}
listEl.innerHTML = entries.map(e => {
const col = getEmployeeColor(e.cashier);
const isVer = e.status === 'Verified';
const calc = computeAdminCashOutVariances(e);
const expListWithBlank = ensureTrailingBlankExpense(e);
const nonBlankCount = expListWithBlank.filter(r => String(r.desc || '').trim() !== '' || (r.amount !== '' && r.amount != null && Number(r.amount) !== 0)).length;
const floatLeftVal = (e.remainingFloat != null && e.remainingFloat !== '') ? Number(e.remainingFloat) : CASHOUT_FLOAT_AMOUNT;
const floatOff = Math.abs(floatLeftVal - CASHOUT_FLOAT_AMOUNT) > 0.50;
const missingPos = (e.posExpectedCash === '' || e.posExpectedCash == null) && (e.posExpectedCard === '' || e.posExpectedCard == null);
const shortBadge = !calc.recountProvided
? `<span class="co-var-pill co-var-muted">Expected in Envelope: ${fmtCad(calc.expectedNetCashForBank)}</span>`
: (Math.abs(calc.shortageSurplus) <= 0.05
? `<span class="co-var-pill co-var-green">✓ Exact Match ($0.00)</span>`
: `<span class="co-var-pill ${Math.abs(calc.shortageSurplus) <= 5 ? 'co-var-amber' : 'co-var-red'}">${calc.shortageSurplus > 0 ? 'Shortage' : 'Surplus'}: ${calc.shortageSurplus > 0 ? '-' : '+'}${fmtCad(Math.abs(calc.shortageSurplus))}</span>`);
const expenseRowsHtml = expListWithBlank.map((row, idx) => {
const isTrailingBlank = idx === expListWithBlank.length - 1 && String(row.desc || '').trim() === '' && (row.amount === '' || row.amount == null);
return buildAdminExpenseRowHtml(e.id, row, idx, isTrailingBlank);
}).join('');
return `
<div class="history-card" style="padding:14px; margin-bottom:12px; border-left:4px solid ${e.bankDeposited ? '#38BDF8' : (isVer ? 'var(--green-zone)' : 'var(--amber-zone)')};">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding-bottom:8px; margin-bottom:10px; border-bottom:1px solid var(--card-border);">
<div>
<div style="font-size:14.5px; font-weight:900; color:var(--text-main);">
${escapeCashOutHtml(e.dateKey)} <span style="font-size:11.5px; font-weight:600; color:var(--text-muted);">• ${escapeCashOutHtml(e.submittedTime)}</span>
${e.posDataSource === 'Auphan API' ? `<span style="font-size:9.5px; font-weight:800; color:#38BDF8; background:rgba(56,189,248,0.14); border:1px solid #38BDF8; padding:1px 6px; border-radius:999px; margin-left:4px;">☁ Auphan</span>` : ''}
</div>
<div style="font-size:11.5px; color:var(--text-muted);">
                  Cashier: <strong style="color:${col};">${escapeCashOutHtml(e.cashier)}</strong>
                  • Float: <strong style="color:${floatOff ? 'var(--amber-zone)' : 'var(--green-zone)'};">${fmtCad(floatLeftVal)}</strong>
                  • Non-Cash: <strong style="color:#38BDF8;">${fmtCad(calc.bankPaymentsAdjusted)}</strong>
                  • Sales: <strong style="color:var(--text-main);">${fmtCad(calc.totalSalesCalc)}</strong>
</div>
</div>
<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
${e.photoUrl ? `<a href="${escapeCashOutHtml(e.photoUrl)}" target="_blank" rel="noopener" class="co-subtle-toggle-btn active-chip" style="text-decoration:none;">📷 Photo ↗</a>` : ''}
${missingPos ? `<button type="button" class="co-subtle-toggle-btn" style="color:#38BDF8; border-color:#38BDF8;" onclick="syncAuphanForAdminEnvelope('${e.id}')">↻ Pull Auphan</button>` : ''}
<button type="button" class="co-subtle-toggle-btn" onclick="toggleAdminPosEditDrawer('${e.id}')">✎ Edit POS</button>
<span style="font-size:10px; font-weight:800; padding:3px 8px; border-radius:999px; border:1px solid ${e.bankDeposited ? '#38BDF8' : (isVer ? 'var(--green-zone)' : 'var(--amber-zone)')}; color:${e.bankDeposited ? '#38BDF8' : (isVer ? 'var(--green-zone)' : 'var(--amber-zone)')};">
${e.bankDeposited ? '🏦 Banked' : (isVer ? '✓ Verified' : 'Needs Recount')}
</span>
</div>
</div>
${e.cashierNotes ? `<div style="font-size:11.5px; color:var(--text-secondary); background:var(--bg-layer-2); border-radius:8px; padding:6px 9px; margin-bottom:8px;"><strong>Cashier Note:</strong> ${escapeCashOutHtml(e.cashierNotes)}</div>` : ''}
${e.changeNeeded && e.changeNeeded.length ? `<div style="font-size:11px; color:var(--amber-zone); font-weight:800; margin-bottom:8px;">🪙 Coins Needed: ${escapeCashOutHtml(e.changeNeeded.join(', '))}</div>` : ''}
${(typeof buildEntryClosingFloatCollapsibleHtml === 'function') ? buildEntryClosingFloatCollapsibleHtml(e, 'adm') : ''}
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px; padding:10px 12px; margin-bottom:10px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
<div>
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Auphan Net Cash Excl. Foreign $</div>
<div style="font-size:17px; font-weight:900; color:var(--text-main); font-variant-numeric:tabular-nums;">${fmtCad(calc.reportCash)}</div>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
<div>
<label for="co-adm-recount-${e.id}" style="display:block; font-size:10px; font-weight:800; color:var(--green-zone); text-transform:uppercase; margin-bottom:2px;">Cash Counted at Home ($)</label>
<input type="number" step="0.01" inputmode="decimal" id="co-adm-recount-${e.id}" value="${e.adminEnvelopeRecount !== '' && e.adminEnvelopeRecount != null ? e.adminEnvelopeRecount : ''}" placeholder="${calc.expectedNetCashForBank.toFixed(2)}" oninput="previewAdminCashOutRowCalc('${e.id}')" class="co-denom-input" style="width:120px; font-size:15px; padding:6px 8px; color:var(--green-zone); border-color:rgba(16,185,129,0.5);">
</div>
<button type="button" id="co-adm-exact-btn-${e.id}" onclick="setAdminRecountExact('${e.id}')" class="co-subtle-toggle-btn active-chip" style="margin-top:14px;">✓ Exact (${fmtCad(calc.expectedNetCashForBank)})</button>
<button type="button" id="co-adm-grid-btn-${e.id}" onclick="toggleEnvelopeCardBillsGrid('${e.id}')" class="co-subtle-toggle-btn" style="margin-top:14px; border-color:#38BDF8; color:#38BDF8;">🧮 Bills Grid ▾</button>
</div>
</div>
<div id="co-adm-grid-drawer-${e.id}" style="display:none; background:var(--bg-layer-2); border:1px solid rgba(56,189,248,0.35); border-radius:10px; padding:9px 10px; margin-bottom:10px;"></div>
<div id="co-adm-vars-${e.id}" style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px;">
${shortBadge}
<span class="co-var-pill co-var-muted">Expenses: ${fmtCad(calc.cashExpensesTotal)}</span>
<span class="co-var-pill co-var-green">Net for Bank: ${fmtCad(calc.actualEnvelopeCash)}</span>
</div>
<div style="border-top:1px solid var(--card-border); padding-top:8px; margin-bottom:8px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
<span style="font-size:10.5px; font-weight:800; color:var(--brand-teal); text-transform:uppercase;">Staff Receipts in Envelope (${nonBlankCount}) — Type to auto-add more</span>
<span style="font-size:10px; color:var(--text-muted);">Bi-weekly Chef payout is in Step 2</span>
</div>
<div id="co-adm-exp-list-${e.id}">
${expenseRowsHtml}
</div>
</div>
<div id="co-adm-pos-drawer-${e.id}" style="display:none; border-top:1px solid var(--card-border); padding-top:8px; margin-bottom:8px;">
<div style="font-size:10px; font-weight:800; color:var(--amber-zone); text-transform:uppercase; margin-bottom:6px;">Edit Auphan Cash Out Report Values &amp; System Error Adjustment</div>
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(125px, 1fr)); gap:8px;">
<div>
<label style="display:block; font-size:10px; color:var(--text-muted); font-weight:700; margin-bottom:2px;">Net Cash Excl. Foreign $</label>
<input type="number" step="0.01" inputmode="decimal" id="co-adm-poscash-${e.id}" value="${e.posExpectedCash !== '' && e.posExpectedCash != null ? e.posExpectedCash : ''}" placeholder="0.00" oninput="previewAdminCashOutRowCalc('${e.id}')" class="co-denom-input" style="font-size:13px; padding:5px 7px;">
</div>
<div>
<label style="display:block; font-size:10px; color:var(--text-muted); font-weight:700; margin-bottom:2px;">Non-Cash (MC/Visa/Debit)</label>
<input type="number" step="0.01" inputmode="decimal" id="co-adm-poscard-${e.id}" value="${e.posExpectedCard !== '' && e.posExpectedCard != null ? e.posExpectedCard : ''}" placeholder="0.00" oninput="previewAdminCashOutRowCalc('${e.id}')" class="co-denom-input" style="font-size:13px; padding:5px 7px;">
</div>
<div>
<label style="display:block; font-size:10px; color:var(--text-muted); font-weight:700; margin-bottom:2px;">Total Revenue</label>
<input type="number" step="0.01" inputmode="decimal" id="co-adm-postotal-${e.id}" value="${e.posTotalSales !== '' && e.posTotalSales != null ? e.posTotalSales : ''}" placeholder="0.00" class="co-denom-input" style="font-size:13px; padding:5px 7px;">
</div>
<div>
<label style="display:block; font-size:10px; color:var(--amber-zone); font-weight:700; margin-bottom:2px;">System Error (Card as Cash)</label>
<input type="number" step="0.01" min="0" inputmode="decimal" id="co-adm-syserr-${e.id}" value="${e.systemErrorAdj ? e.systemErrorAdj : ''}" placeholder="0.00" oninput="previewAdminCashOutRowCalc('${e.id}')" class="co-denom-input" style="font-size:13px; padding:5px 7px;">
</div>
</div>
</div>
<input type="text" id="co-adm-notes-${e.id}" value="${escapeCashOutHtml(e.adminNotes || '')}" placeholder="Optional admin note..." style="width:100%; background:var(--bg-layer-2); color:var(--text-main); border:1px solid var(--card-border); border-radius:8px; padding:6px 9px; font-size:12px; margin-bottom:9px;">
<div style="display:flex; gap:8px; flex-wrap:wrap;">
<button type="button" onclick="saveAdminCashOutVerification('${e.id}', true, false)" class="btn btn-green" style="flex:1; min-width:140px; padding:8px 12px; font-size:12px;">
${isVer ? 'Update Verification ✓' : 'Verify Envelope ✓'}
</button>
<button type="button" onclick="saveAdminCashOutVerification('${e.id}', false, true)" class="btn btn-secondary" style="flex:0.7; min-width:120px; padding:8px 10px; font-size:11.5px; border-color:#38BDF8; color:#38BDF8;">
${e.bankDeposited ? 'Return to Safe' : '🏦 Mark Banked'}
</button>
</div>
</div>
</div>
`;
}).join('');
}
function getSelectedBatchEnvelopes() {
const unbanked = (cashOutEntries || []).filter(e => !e.bankDeposited);
return unbanked.filter(e => cashOutBatchSelectedIds[e.id] !== false);
}
function toggleBatchEnvelopeCheck(entryId, checked) {
cashOutBatchSelectedIds[entryId] = Boolean(checked);
recalcBankDepositBatchTotals();
}
function selectBatchEnvelopesPreset(mode) {
const unbanked = (cashOutEntries || []).filter(e => !e.bankDeposited);
unbanked.forEach(e => {
if (mode === 'all') cashOutBatchSelectedIds[e.id] = true;
else if (mode === 'verified') cashOutBatchSelectedIds[e.id] = (e.status === 'Verified');
else cashOutBatchSelectedIds[e.id] = false;
});
renderAdminBankDepositWorkspace();
}
function buildBatchExtraPayoutRowHtml(row, idx, isTrailingBlank) {
const normCat = normalizeExpenseCategoryName(row.category || 'Training / Payroll');
return `
<div data-batch-pay-idx="${idx}" style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-bottom:6px; ${isTrailingBlank ? 'opacity:0.86;' : ''}">
<select onchange="updateBatchExtraPayoutField(${idx}, 'category', this.value)" style="background:var(--bg-dark); color:var(--text-main); border:1px solid var(--card-border); border-radius:7px; padding:5px 7px; font-size:11px; font-weight:700;">
${CASHOUT_EXPENSE_CATEGORIES.map(c => `<option value="${c}" ${normCat === c ? 'selected' : ''}>${c}</option>`).join('')}
</select>
<input type="text" value="${escapeCashOutHtml(row.desc || '')}" placeholder="${isTrailingBlank ? '+ Other bi-weekly cash payout (optional)...' : 'Description...'}" oninput="updateBatchExtraPayoutField(${idx}, 'desc', this.value)" style="flex:1; min-width:120px; background:var(--bg-dark); color:var(--text-main); border:1px solid var(--card-border); border-radius:7px; padding:5px 8px; font-size:12px;">
<input type="number" step="0.01" min="0" inputmode="decimal" value="${row.amount !== '' && row.amount != null ? row.amount : ''}" placeholder="0.00" oninput="updateBatchExtraPayoutField(${idx}, 'amount', this.value)" style="width:92px; background:var(--bg-dark); color:var(--amber-zone); border:1px solid var(--card-border); border-radius:7px; padding:5px 7px; font-size:12.5px; font-weight:800; text-align:right;">
<button type="button" onclick="removeBatchExtraPayoutRow(${idx})" style="background:rgba(239,68,68,0.15); border:none; color:var(--red-zone); width:26px; height:26px; border-radius:7px; font-weight:800; cursor:pointer; ${isTrailingBlank ? 'visibility:hidden;' : ''}">✕</button>
</div>
`;
}
function updateBatchExtraPayoutField(idx, field, val) {
if (!cashOutBatchExtraPayouts[idx]) return;
cashOutBatchExtraPayouts[idx][field] = field === 'amount' ? (val === '' ? '' : Number(val)) : val;
const isLast = idx === cashOutBatchExtraPayouts.length - 1;
const curRow = cashOutBatchExtraPayouts[idx];
const hasVal = String(curRow.desc || '').trim() !== '' || (curRow.amount !== '' && curRow.amount !== null && curRow.amount !== undefined);
if (isLast && hasVal) {
const curDom = document.querySelector(`#co-dep-extra-payouts-list [data-batch-pay-idx="${idx}"]`);
if (curDom) {
curDom.style.opacity = '1';
const rmBtn = curDom.querySelector('button');
if (rmBtn) rmBtn.style.visibility = 'visible';
}
const newIdx = cashOutBatchExtraPayouts.length;
cashOutBatchExtraPayouts.push({ category: 'Supplies', desc: '', amount: '' });
const listEl = document.getElementById('co-dep-extra-payouts-list');
if (listEl) listEl.insertAdjacentHTML('beforeend', buildBatchExtraPayoutRowHtml(cashOutBatchExtraPayouts[newIdx], newIdx, true));
}
recalcBankDepositBatchTotals();
}
function removeBatchExtraPayoutRow(idx) {
cashOutBatchExtraPayouts.splice(idx, 1);
if (cashOutBatchExtraPayouts.length === 0) {
cashOutBatchExtraPayouts.push({ category: 'Training / Payroll', desc: '', amount: '' });
}
const listEl = document.getElementById('co-dep-extra-payouts-list');
if (listEl) {
listEl.innerHTML = cashOutBatchExtraPayouts.map((r, i) => buildBatchExtraPayoutRowHtml(r, i, i === cashOutBatchExtraPayouts.length - 1 && String(r.desc || '').trim() === '' && (r.amount === '' || r.amount == null))).join('');
}
recalcBankDepositBatchTotals();
}
function handleBatchChefPayoutInput() {
const amtEl = document.getElementById('co-dep-chef-amt');
const noteEl = document.getElementById('co-dep-chef-note');
const fromEl = document.getElementById('co-dep-chef-from');
const toEl = document.getElementById('co-dep-chef-to');
if (amtEl) cashOutBatchChefPayout = amtEl.value;
if (noteEl) cashOutBatchChefNote = noteEl.value;
if (fromEl) cashOutBatchChefFrom = fromEl.value;
if (toEl) cashOutBatchChefTo = toEl.value;
recalcBankDepositBatchTotals();
}
function handleDepositDenomInput(el, denomId, nextId) {
cashOutDepositBatchDenoms[denomId] = el ? el.value : '';
recalcBankDepositBatchTotals();
if (!el || !nextId) return;
const digitsOnly = String(el.value || '').replace(/[^0-9]/g, '');
if (digitsOnly.length >= 2) {
const nextEl = document.getElementById(nextId);
if (nextEl) {
nextEl.focus();
if (typeof nextEl.select === 'function') nextEl.select();
}
}
}
function recalcBankDepositBatchTotals() {
const selected = getSelectedBatchEnvelopes();
const envelopesTotal = Math.round(selected.reduce((s, e) => s + computeAdminCashOutVariances(e).actualEnvelopeCash, 0) * 100) / 100;
const chefAmt = Math.max(0, Math.round((Number(cashOutBatchChefPayout) || 0) * 100) / 100);
const cleanExtras = (cashOutBatchExtraPayouts || [])
.map(r => ({ category: normalizeExpenseCategoryName(r.category), desc: String(r.desc || '').trim(), amount: Math.max(0, Math.round((Number(r.amount) || 0) * 100) / 100) }))
.filter(r => r.amount > 0);
const extrasTotal = Math.round(cleanExtras.reduce((s, r) => s + r.amount, 0) * 100) / 100;
const payoutsTotal = Math.round((chefAmt + extrasTotal) * 100) / 100;
const expectedTotal = Math.round((envelopesTotal - payoutsTotal) * 100) / 100;
let countedTotal = 0;
CASHOUT_DEPOSIT_DENOMS.forEach(d => {
const inp = document.getElementById('co-dep-qty-' + d.id);
const qty = Math.max(0, Math.floor(Number(inp ? inp.value : cashOutDepositBatchDenoms[d.id]) || 0));
const sub = Math.round(qty * d.val * 100) / 100;
countedTotal = Math.round((countedTotal + sub) * 100) / 100;
const subEl = document.getElementById('co-dep-sub-' + d.id);
if (subEl) subEl.innerText = fmtCad(sub);
});
const diff = Math.round((countedTotal - expectedTotal) * 100) / 100;
const envTotEl = document.getElementById('co-dep-envelopes-val');
const payTotEl = document.getElementById('co-dep-payouts-val');
const expEl = document.getElementById('co-dep-expected-val');
const cntEl = document.getElementById('co-dep-counted-val');
const cntBadgeEl = document.getElementById('co-dep-env-count');
const statusBox = document.getElementById('co-dep-variance-bar');
if (envTotEl) envTotEl.innerText = fmtCad(envelopesTotal);
if (payTotEl) payTotEl.innerText = payoutsTotal > 0 ? `−${fmtCad(payoutsTotal)}` : '$0.00';
if (expEl) expEl.innerText = fmtCad(expectedTotal);
if (cntEl) cntEl.innerText = fmtCad(countedTotal);
if (cntBadgeEl) cntBadgeEl.innerText = `${selected.length} envelope(s)`;
if (statusBox) {
if (expectedTotal < 0) {
statusBox.style.borderColor = 'var(--amber-zone)';
statusBox.style.background = 'rgba(245,158,11,0.12)';
statusBox.innerHTML = `<strong style="color:var(--amber-zone);">Note:</strong> Bi-weekly payouts (${fmtCad(payoutsTotal)}) exceed selected envelopes (${fmtCad(envelopesTotal)}) by <strong>${fmtCad(Math.abs(expectedTotal))}</strong> (no bank deposit needed or top-up from safe).`;
} else if (countedTotal <= 0) {
statusBox.style.borderColor = 'var(--card-border)';
statusBox.style.background = 'var(--bg-dark)';
statusBox.innerHTML = `After deducting <strong style="color:var(--amber-zone);">${fmtCad(payoutsTotal)}</strong> in bi-weekly payouts, your bank deposit bag should have <strong style="color:var(--green-zone);">${fmtCad(expectedTotal)}</strong>. Count your <em>Monedas</em> &amp; <em>Billetes</em> above.`;
} else if (Math.abs(diff) <= 0.05) {
statusBox.style.borderColor = 'var(--green-zone)';
statusBox.style.background = 'rgba(16,185,129,0.14)';
statusBox.innerHTML = `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;"><strong style="color:var(--green-zone);">✓ Bank Deposit Bag Matches Exactly!</strong><span class="co-var-pill co-var-green">${diff === 0 ? '$0.00' : (diff > 0 ? '+' : '') + fmtCad(diff)}</span></div>`;
} else {
const isRed = Math.abs(diff) > 5;
const col = isRed ? 'var(--red-zone)' : 'var(--amber-zone)';
const bg = isRed ? 'rgba(239,68,68,0.12)' : 'rgba(245,158,11,0.12)';
statusBox.style.borderColor = col;
statusBox.style.background = bg;
statusBox.innerHTML = `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;"><strong style="color:${col};">⚠ Bank Deposit Bag ${diff > 0 ? 'OVER' : 'SHORT'} by ${fmtCad(Math.abs(diff))} (${fmtCad(countedTotal)} vs ${fmtCad(expectedTotal)})</strong><span class="co-var-pill ${isRed ? 'co-var-red' : 'co-var-amber'}">${diff > 0 ? '+' : ''}${fmtCad(diff)}</span></div>`;
}
}
return { selected, envelopesTotal, chefAmt, cleanExtras, payoutsTotal, expectedTotal, countedTotal, diff };
}
function finalizeBankDepositBatch() {
if (!isAdminUser(currentLoggedInUser)) {
requireManagerPIN(() => finalizeBankDepositBatch());
return;
}
const { selected, envelopesTotal, chefAmt, cleanExtras, payoutsTotal, expectedTotal, countedTotal, diff } = recalcBankDepositBatchTotals();
if (selected.length === 0) {
showInfo('Select at least one unbanked envelope to include in this bi-weekly bank run.');
return;
}
const dates = selected.map(e => e.dateKey).sort();
const dateRange = dates.length === 1 ? dates[0] : `${dates[0]} to ${dates[dates.length - 1]}`;
const note = (document.getElementById('co-dep-batch-note')?.value || '').trim();
const batchId = 'dep_' + Date.now();
const denomSnapshot = {};
CASHOUT_DEPOSIT_DENOMS.forEach(d => {
const qty = Math.max(0, Math.floor(Number(document.getElementById('co-dep-qty-' + d.id)?.value) || 0));
denomSnapshot[d.id] = qty;
});
const _chefTsFrom = String(document.getElementById('co-dep-chef-from')?.value || cashOutBatchChefFrom || '').trim();
const _chefTsTo = String(document.getElementById('co-dep-chef-to')?.value || cashOutBatchChefTo || '').trim();
const batchRecord = {
id: batchId,
depositDate: getLocalDateKey(),
dateRange,
envelopeCount: selected.length,
envelopeIds: selected.map(e => e.id),
envelopesTotal,
chefPayout: chefAmt,
chefNote: String(cashOutBatchChefNote || '').trim(),
chefTimesheetFrom: _chefTsFrom,
chefTimesheetTo: _chefTsTo,
extraPayouts: cleanExtras,
payoutsTotal,
expectedTotal,
countedTotal: countedTotal > 0 ? countedTotal : Math.max(0, expectedTotal),
variance: countedTotal > 0 ? diff : 0,
denoms: denomSnapshot,
depositedBy: currentLoggedInUser || 'Admin',
notes: note,
createdAt: Date.now()
};
selected.forEach(e => {
e.bankDeposited = true;
e.depositBatchId = batchId;
if (e.status !== 'Verified') {
e.status = 'Verified';
e.verifiedBy = currentLoggedInUser || 'Admin';
}
e.updatedAt = Date.now();
delete cashOutBatchSelectedIds[e.id];
});
cashOutBankDeposits.unshift(batchRecord);
CASHOUT_DEPOSIT_DENOMS.forEach(d => { cashOutDepositBatchDenoms[d.id] = ''; });
if (chefAmt > 0 && typeof tsSyncChefPaidFromCashOutBatch === 'function') {
tsSyncChefPaidFromCashOutBatch(batchRecord, _chefTsFrom, _chefTsTo);
}
cashOutBatchChefPayout = '';
cashOutBatchChefNote = '';
cashOutBatchChefFrom = '';
cashOutBatchChefTo = '';
cashOutBatchExtraPayouts = [{ category: 'Training / Payroll', desc: '', amount: '' }];
saveCashOutProtectedVault(true, `Bi-Weekly Run (${fmtCad(batchRecord.countedTotal)} bank, ${fmtCad(payoutsTotal)} payouts)`);
saveSombrerosState();
selected.forEach(e => {
const up = { status: e.status, verifiedBy: e.verifiedBy, bankDeposited: true };
if (isRunningInsideGoogleAppsScript()) {
try { google.script.run.updateSombrerosCashOutAdmin(e.id, up); } catch (err) {}
} else if (cloudWebAppUrl) {
fetch(cloudWebAppUrl, {
method: 'POST',
headers: { 'Content-Type': 'text/plain;charset=utf-8' },
body: JSON.stringify({ action: 'updateCashOutAdmin', entryId: e.id, updates: up })
}).catch(() => {});
}
});
const celebMsg = payoutsTotal > 0
? `Chef Paid (${fmtCad(payoutsTotal)}) & Bank Deposit Logged (${fmtCad(batchRecord.countedTotal)})!`
: `Bank Deposit Logged (${fmtCad(batchRecord.countedTotal)})!`;
triggerBalloonCelebration(celebMsg, false);
renderAdminCashOutReconciliation();
}
function undoBankDepositBatch(batchId) {
if (!isAdminUser(currentLoggedInUser)) {
requireManagerPIN(() => undoBankDepositBatch(batchId));
return;
}
const idx = (cashOutBankDeposits || []).findIndex(b => b.id === batchId);
if (idx === -1) return;
const batch = cashOutBankDeposits[idx];
(batch.envelopeIds || []).forEach(id => {
const e = cashOutEntries.find(x => x.id === id);
if (e) {
e.bankDeposited = false;
e.depositBatchId = '';
e.updatedAt = Date.now();
}
});
cashOutBankDeposits.splice(idx, 1);
saveCashOutProtectedVault(true, 'Deposit Batch Undone');
saveSombrerosState();
renderAdminCashOutReconciliation();
showTopToast({ title: 'Deposit Batch Undone', message: `${batch.envelopeCount} envelope(s) returned to Safe.`, variant: 'amber', durationMs: 3000 });
}
function renderAdminBankDepositWorkspace() {
const box = document.getElementById('co-bank-deposit-workspace');
if (!box) return;
const unbanked = (cashOutEntries || []).filter(e => !e.bankDeposited).sort((a, b) => String(a.dateKey).localeCompare(String(b.dateKey)));
unbanked.forEach(e => {
if (cashOutBatchSelectedIds[e.id] === undefined) cashOutBatchSelectedIds[e.id] = true;
});
const envRowsHtml = unbanked.length === 0
? `<div style="padding:14px; text-align:center; font-size:12.5px; color:var(--text-muted);">No unbanked envelopes in the safe right now. Recount daily envelopes in Step 1 first.</div>`
: unbanked.map(e => {
const calc = computeAdminCashOutVariances(e);
const checked = cashOutBatchSelectedIds[e.id] !== false;
return `
<label class="co-batch-env-row" style="cursor:pointer;">
<div style="display:flex; align-items:center; gap:9px; min-width:0;">
<input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleBatchEnvelopeCheck('${e.id}', this.checked)" style="width:17px; height:17px; accent-color:var(--green-zone);">
<div>
<strong style="color:var(--text-main);">${escapeCashOutHtml(e.dateKey)}</strong>
<span style="color:var(--text-muted); font-size:11px; margin-left:4px;">(${escapeCashOutHtml(e.cashier)})</span>
${e.status === 'Verified' ? `<span style="font-size:10px; color:var(--green-zone); font-weight:800; margin-left:4px;">✓</span>` : `<span style="font-size:10px; color:var(--amber-zone); font-weight:800; margin-left:4px;">Pending</span>`}
</div>
</div>
<div style="text-align:right;">
<strong style="color:${calc.actualEnvelopeCash < 0 ? 'var(--amber-zone)' : 'var(--green-zone)'};">${fmtCad(calc.actualEnvelopeCash)}</strong>
${calc.cashExpensesTotal > 0 ? `<div style="font-size:10px; color:var(--text-muted);">Receipts: ${fmtCad(calc.cashExpensesTotal)}</div>` : ''}
</div>
</label>
`;
}).join('');
const buildDenomBoxes = (list) => list.map((d, i, arr) => {
const nextId = d.group === 'coins'
? (arr[i + 1] ? `co-dep-qty-${arr[i + 1].id}` : 'co-dep-qty-5')
: (arr[i + 1] ? `co-dep-qty-${arr[i + 1].id}` : '');
const valStr = cashOutDepositBatchDenoms[d.id] !== undefined ? cashOutDepositBatchDenoms[d.id] : '';
return `
<div class="co-denom-box">
<div class="co-denom-label"><span>${d.label}</span><span class="co-denom-sub" id="co-dep-sub-${d.id}">$0.00</span></div>
<input type="number" min="0" inputmode="numeric" enterkeyhint="${nextId ? 'next' : 'done'}" id="co-dep-qty-${d.id}" value="${escapeCashOutHtml(valStr)}" class="co-denom-input" placeholder="0" onfocus="this.select()" oninput="handleDepositDenomInput(this, '${d.id}', '${nextId}')" onkeydown="handleCashDenomKeydown(event, '${nextId}')">
</div>
`;
}).join('');
const extraPayoutRowsHtml = (cashOutBatchExtraPayouts || []).map((r, i, arr) => {
const isTrailingBlank = i === arr.length - 1 && String(r.desc || '').trim() === '' && (r.amount === '' || r.amount == null);
return buildBatchExtraPayoutRowHtml(r, i, isTrailingBlank);
}).join('');
const pastDepositsHtml = (cashOutBankDeposits || []).length === 0
? `<div style="font-size:12px; color:var(--text-muted); padding:6px 0;">No bi-weekly bank runs finalized yet.</div>`
: cashOutBankDeposits.slice(0, 12).map(b => {
const pTot = Number(b.payoutsTotal || b.chefPayout || 0);
const envTot = Number(b.envelopesTotal != null ? b.envelopesTotal : (Number(b.expectedTotal || 0) + pTot));
return `
<div class="history-card" style="padding:11px 13px; margin-bottom:8px; border-left:4px solid #38BDF8;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
<div>
<strong style="font-size:13px; color:var(--text-main);">🏦 ${escapeCashOutHtml(b.depositDate)}</strong>
<span style="font-size:11px; color:var(--text-muted); margin-left:6px;">(${b.envelopeCount} env: ${escapeCashOutHtml(b.dateRange)})</span>
</div>
<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
<span style="font-size:11px; color:var(--text-muted);">Envelopes: ${fmtCad(envTot)}</span>
${pTot > 0 ? `<span class="co-var-pill co-var-amber">Chef/Payouts: −${fmtCad(pTot)}</span>` : ''}
<strong style="font-size:14.5px; color:var(--green-zone);">Bank: ${fmtCad(b.countedTotal)}</strong>
${Math.abs(Number(b.variance || 0)) > 0.05 ? getVarianceBadgeHtml('Diff', b.variance) : `<span class="co-var-pill co-var-green">Exact</span>`}
<button type="button" onclick="exportCashOutBookkeepingExcel('batch', '${b.id}')" class="co-subtle-toggle-btn active-chip" style="padding:3px 8px; font-size:10.5px;">⬇ Excel</button>
<button type="button" onclick="undoBankDepositBatch('${b.id}')" style="background:none; border:none; color:var(--text-muted); font-size:11px; text-decoration:underline; cursor:pointer;">Undo</button>
</div>
</div>
${b.chefNote ? `<div style="font-size:11px; color:var(--amber-zone); margin-top:4px;">Chef Payout Note: ${escapeCashOutHtml(b.chefNote)}</div>` : ''}
${b.notes ? `<div style="font-size:11px; color:var(--text-secondary); margin-top:3px;">Bank Note: ${escapeCashOutHtml(b.notes)}</div>` : ''}
</div>
`;
}).join('');
box.innerHTML = `
<div class="co-step-card" style="border-left:4px solid #38BDF8;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
<div>
<div style="font-size:12px; font-weight:900; color:#38BDF8; text-transform:uppercase;">2A. Select Envelopes in This Bi-Weekly Pile</div>
<div style="font-size:11px; color:var(--text-muted);">Auto-includes prior-month carryover envelopes so your 2-week total is always exact.</div>
</div>
<div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">
<button type="button" class="co-subtle-toggle-btn active-chip" onclick="openAdminBatchEnvelopePage('deposit')">＋ Batch Add Missing (14d)</button>
<button type="button" class="co-subtle-toggle-btn" style="border-color:#38BDF8; color:#38BDF8;" onclick="toggleInlinePileQuickAdd()">＋ Add 1 Missing Date</button>
<button type="button" class="co-subtle-toggle-btn" onclick="selectBatchEnvelopesPreset('all')">All</button>
<button type="button" class="co-subtle-toggle-btn" onclick="selectBatchEnvelopesPreset('verified')">Verified</button>
<button type="button" class="co-subtle-toggle-btn" onclick="selectBatchEnvelopesPreset('none')">None</button>
</div>
</div>
<div id="co-pile-quick-add-drawer" style="display:none; background:var(--bg-layer-2); border:1.5px solid rgba(56,189,248,0.45); border-radius:10px; padding:10px 12px; margin-bottom:10px;"></div>
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px; max-height:260px; overflow-y:auto; margin-bottom:10px;">
${envRowsHtml}
</div>
<div style="display:flex; justify-content:space-between; align-items:center; padding:8px 12px; background:var(--bg-layer-2); border-radius:10px;">
<span style="font-size:12px; font-weight:800; color:var(--text-main);">Total Cash in Selected Envelopes (<span id="co-dep-env-count">0 envelope(s)</span>):</span>
<strong id="co-dep-envelopes-val" style="font-size:17px; font-weight:900; color:var(--text-main);">$0.00</strong>
</div>
</div>
<div class="co-step-card" style="border-left:4px solid var(--amber-zone);">
<div style="margin-bottom:9px;">
<div style="font-size:12px; font-weight:900; color:var(--amber-zone); text-transform:uppercase;">2B. Deduct Bi-Weekly Chef Cash Payout (Before Going to Bank)</div>
<div style="font-size:11px; color:var(--text-muted);">Keep daily envelopes clean — pull the Chef’s bi-weekly cash payroll from the combined pile right here.</div>
</div>
<div style="display:grid; grid-template-columns:minmax(130px, 165px) 1fr; gap:8px; margin-bottom:10px;">
<div>
<label for="co-dep-chef-amt" style="display:block; font-size:10.5px; font-weight:800; color:var(--amber-zone); margin-bottom:3px;">Chef Cash Payout ($)</label>
<input type="number" step="0.01" min="0" inputmode="decimal" id="co-dep-chef-amt" value="${escapeCashOutHtml(cashOutBatchChefPayout)}" placeholder="0.00" oninput="handleBatchChefPayoutInput()" class="co-denom-input" style="font-size:15px; color:var(--amber-zone); border-color:rgba(245,158,11,0.45); padding:7px 9px;">
</div>
<div>
<label for="co-dep-chef-note" style="display:block; font-size:10.5px; font-weight:700; color:var(--text-muted); margin-bottom:3px;">Payroll Period / Note (Optional)</label>
<input type="text" id="co-dep-chef-note" value="${escapeCashOutHtml(cashOutBatchChefNote)}" placeholder="e.g. Bi-weekly Chef payroll (Nov 1–14)" oninput="handleBatchChefPayoutInput()" class="notes-box" style="min-height:38px; padding:7px 10px; margin-bottom:0; font-size:12.5px;">
</div>
</div>
<div style="background:rgba(32,227,178,0.08); border:1px solid rgba(32,227,178,0.35); border-radius:10px; padding:9px 11px; margin-bottom:10px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
<span style="font-size:10.5px; font-weight:900; color:var(--brand-teal); text-transform:uppercase;">⏱ Sync Paid Dates to Oscar’s Timesheet</span>
<button type="button" onclick="if (typeof tsAutoFillCashOutChefPayout === 'function') tsAutoFillCashOutChefPayout();" class="co-subtle-toggle-btn active-chip" style="padding:4px 9px; font-size:11px;">⚡ Auto-Fill Unpaid Hours</button>
</div>
<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
<div>
<label for="co-dep-chef-from" style="display:block; font-size:10px; font-weight:700; color:var(--text-muted); margin-bottom:2px;">Timesheet Paid From</label>
<input type="date" id="co-dep-chef-from" value="${escapeCashOutHtml(cashOutBatchChefFrom || (typeof tsGetDefaultUnpaidChefRange === 'function' ? tsGetDefaultUnpaidChefRange().startKey : ''))}" onchange="handleBatchChefPayoutInput()" class="notes-box" style="min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12px;">
</div>
<div>
<label for="co-dep-chef-to" style="display:block; font-size:10px; font-weight:700; color:var(--text-muted); margin-bottom:2px;">Timesheet Paid Through</label>
<input type="date" id="co-dep-chef-to" value="${escapeCashOutHtml(cashOutBatchChefTo || (typeof tsGetDefaultUnpaidChefRange === 'function' ? tsGetDefaultUnpaidChefRange().endKey : ''))}" onchange="handleBatchChefPayoutInput()" class="notes-box" style="min-height:34px; margin-bottom:0; padding:5px 8px; font-size:12px;">
</div>
</div>
<div style="font-size:10.5px; color:var(--text-muted); margin-top:5px;">When you finalize this bank run with a Chef Cash Payout &gt; $0, Oscar’s timesheet automatically marks these exact dates as <strong>💰 PAID</strong> so he always sees what was paid.</div>
</div>
<div style="border-top:1px solid var(--card-border); padding-top:8px; margin-bottom:10px;">
<div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:5px;">Other Bi-Weekly Cash Payouts (Optional — Type to auto-add rows)</div>
<div id="co-dep-extra-payouts-list">
${extraPayoutRowsHtml}
</div>
</div>
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:9px 12px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:10px;">
<div style="font-size:12px; color:var(--text-muted);">
              Total Bi-Weekly Payouts: <strong id="co-dep-payouts-val" style="color:var(--amber-zone);">$0.00</strong>
</div>
<div style="font-size:12.5px; font-weight:800; color:var(--text-main);">
              Expected Cash Going to Bank: <strong id="co-dep-expected-val" style="font-size:18px; font-weight:900; color:var(--green-zone); margin-left:4px;">$0.00</strong>
</div>
</div>
</div>
<div class="co-step-card" style="border-left:4px solid var(--green-zone);">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
<div>
<div style="font-size:12px; font-weight:900; color:var(--green-zone); text-transform:uppercase;">2C. Count Bank Deposit Bag (Monedas &amp; Billetes)</div>
<div style="font-size:11px; color:var(--text-muted);">Count the cash left for the bank (auto-jumps to next box on 2 digits).</div>
</div>
<strong id="co-dep-counted-val" style="font-size:18px; font-weight:900; color:var(--text-main);">$0.00</strong>
</div>
<div style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:5px;">Monedas (Coins)</div>
<div class="co-denom-grid" style="margin-bottom:10px;">
${buildDenomBoxes(CASHOUT_DEPOSIT_DENOMS.filter(d => d.group === 'coins'))}
</div>
<div style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:5px;">Billetes (Bills)</div>
<div class="co-denom-grid" style="margin-bottom:10px;">
${buildDenomBoxes(CASHOUT_DEPOSIT_DENOMS.filter(d => d.group === 'bills'))}
</div>
<div id="co-dep-variance-bar" style="background:var(--bg-dark); border:1.5px solid var(--card-border); border-radius:10px; padding:10px 12px; font-size:12.5px; color:var(--text-muted); margin-bottom:10px;"></div>
<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
<input type="text" id="co-dep-batch-note" class="notes-box" style="flex:1; min-width:170px; min-height:40px; padding:8px 10px; margin-bottom:0; font-size:12.5px;" placeholder="Optional bank deposit slip / reference note...">
<button type="button" onclick="exportCashOutBookkeepingExcel('selected_pile', '')" class="co-subtle-toggle-btn" style="padding:10px 12px; border-radius:10px; border-color:var(--brand-teal); color:var(--brand-teal); font-weight:800;">
              ⬇ Export Pile Excel
</button>
<button type="button" onclick="finalizeBankDepositBatch()" class="btn btn-green" style="flex:none; padding:11px 18px; font-size:12.5px;">
              🏦 Finalize Bank Deposit &amp; Chef Payout ✓
</button>
</div>
</div>
<div class="section-title">Past Bi-Weekly Bank Runs &amp; Chef Payouts</div>
${pastDepositsHtml}
`;
recalcBankDepositBatchTotals();
}
function setAdminLedgerMonth(monthKey) {
cashOutLedgerMonth = monthKey;
renderAdminMonthlyLedgerWorkspace();
}
function exportCashOutMonthCsv(monthKey) {
const mEntries = (cashOutEntries || [])
.filter(e => String(e.dateKey || '').startsWith(monthKey))
.sort((a, b) => String(a.dateKey).localeCompare(String(b.dateKey)));
const mBatches = (cashOutBankDeposits || [])
.filter(b => String(b.depositDate || '').startsWith(monthKey))
.sort((a, b) => String(a.depositDate).localeCompare(String(b.depositDate)));
const headers = [
'Date', 'Type / Cashier', 'Net Cash Excl. Foreign $', 'Bank / Non-Cash Payments', 'Total Sales',
'System Error (Card as Cash)', 'Cash Payments Adj', 'Cash Receipts / Payouts', 'Breakdown',
'Shortage/(Surplus)', 'Net Cash', 'Status', 'Bank Deposited', 'Notes'
];
const csvEscape = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
const rows = [headers.map(csvEscape).join(',')];
mEntries.forEach(e => {
const c = computeAdminCashOutVariances(e);
const expDetail = getEntryExpensesList(e).map(r => `${normalizeExpenseCategoryName(r.category)}:${Number(r.amount || 0).toFixed(2)}${r.desc ? ' (' + r.desc + ')' : ''}`).join(' | ');
rows.push([
e.dateKey, e.cashier, c.reportCash.toFixed(2), c.bankPaymentsAdjusted.toFixed(2),
c.totalSalesCalc.toFixed(2), c.sysErr.toFixed(2), c.cashPayments.toFixed(2),
c.cashExpensesTotal.toFixed(2), expDetail, c.shortageSurplus.toFixed(2),
c.actualEnvelopeCash.toFixed(2), e.status || 'Pending', e.bankDeposited ? 'Yes' : 'No',
e.adminNotes || e.cashierNotes || ''
].map(csvEscape).join(','));
});
mBatches.forEach(b => {
const pTot = Number(b.payoutsTotal || b.chefPayout || 0);
const parts = [];
if (Number(b.chefPayout || 0) > 0) parts.push(`CHEF Payroll (Cash):${Number(b.chefPayout).toFixed(2)}${b.chefNote ? ' (' + b.chefNote + ')' : ''}`);
(b.extraPayouts || []).forEach(r => {
if (Number(r.amount || 0) > 0) parts.push(`${normalizeExpenseCategoryName(r.category)}:${Number(r.amount).toFixed(2)}${r.desc ? ' (' + r.desc + ')' : ''}`);
});
rows.push([
b.depositDate, `BI-WEEKLY BANK RUN (${b.envelopeCount} env: ${b.dateRange})`, '0.00', '0.00', '0.00',
'0.00', '0.00', pTot.toFixed(2), parts.join(' | '),
Number(b.variance || 0).toFixed(2), Number(b.countedTotal || 0).toFixed(2),
'Bank Run Finalized', 'Yes', b.notes || ''
].map(csvEscape).join(','));
});
const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = `Sombreros_CashOuts_${monthKey}.csv`;
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
URL.revokeObjectURL(url);
}
function renderAdminMonthlyLedgerWorkspace() {
const box = document.getElementById('co-monthly-ledger-workspace');
if (!box) return;
const curMonth = getLocalDateKey().slice(0, 7);
const monthSet = new Set([curMonth]);
(cashOutEntries || []).forEach(e => {
if (e.dateKey && e.dateKey.length >= 7) monthSet.add(e.dateKey.slice(0, 7));
});
(cashOutBankDeposits || []).forEach(b => {
if (b.depositDate && b.depositDate.length >= 7) monthSet.add(b.depositDate.slice(0, 7));
});
const monthsList = Array.from(monthSet).sort().reverse();
if (!cashOutLedgerMonth || !monthSet.has(cashOutLedgerMonth)) {
cashOutLedgerMonth = monthsList[0];
}
const mEntries = (cashOutEntries || [])
.filter(e => String(e.dateKey || '').startsWith(cashOutLedgerMonth))
.sort((a, b) => String(a.dateKey).localeCompare(String(b.dateKey)));
const mBatches = (cashOutBankDeposits || [])
.filter(b => String(b.depositDate || '').startsWith(cashOutLedgerMonth))
.sort((a, b) => String(a.depositDate).localeCompare(String(b.depositDate)));
let totCash = 0, totBank = 0, totSales = 0, totSysErr = 0, dailyExp = 0, batchPayouts = 0, totShort = 0, totDailyNet = 0, totBankDepositedActual = 0;
const catTotals = {};
mEntries.forEach(e => {
const c = computeAdminCashOutVariances(e);
totCash += c.reportCash;
totBank += c.bankPaymentsAdjusted;
totSales += c.totalSalesCalc;
totSysErr += c.sysErr;
dailyExp += c.cashExpensesTotal;
totShort += c.shortageSurplus;
totDailyNet += c.actualEnvelopeCash;
getEntryExpensesList(e).forEach(r => {
const cat = normalizeExpenseCategoryName(r.category);
catTotals[cat] = Math.round(((catTotals[cat] || 0) + (Number(r.amount) || 0)) * 100) / 100;
});
});
mBatches.forEach(b => {
const chefAmt = Number(b.chefPayout || 0);
if (chefAmt > 0) {
catTotals['CHEF Payroll (Cash)'] = Math.round(((catTotals['CHEF Payroll (Cash)'] || 0) + chefAmt) * 100) / 100;
}
(b.extraPayouts || []).forEach(r => {
const cat = normalizeExpenseCategoryName(r.category);
const amt = Number(r.amount || 0);
if (amt > 0) catTotals[cat] = Math.round(((catTotals[cat] || 0) + amt) * 100) / 100;
});
batchPayouts += Number(b.payoutsTotal || chefAmt || 0);
totBankDepositedActual += Number(b.countedTotal || 0);
});
const totExpAll = Math.round((dailyExp + batchPayouts) * 100) / 100;
const totNetAfterPayouts = Math.round((totDailyNet - batchPayouts) * 100) / 100;
const catChipsHtml = Object.keys(catTotals).length === 0
? `<span style="font-size:11.5px; color:var(--text-muted);">No cash receipts or Chef payouts recorded in ${cashOutLedgerMonth}.</span>`
: Object.entries(catTotals)
.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
.map(([cat, amt]) => `<span style="background:var(--bg-layer-2); border:1px solid var(--card-border); padding:4px 9px; border-radius:8px; font-size:11.5px; font-weight:700;">${escapeCashOutHtml(cat)}: <strong style="color:var(--amber-zone);">${fmtCad(amt)}</strong></span>`)
.join('');
const tableRowsHtml = mEntries.length === 0
? `<tr><td colspan="9" style="text-align:center; padding:16px; color:var(--text-muted);">No daily envelopes logged for ${cashOutLedgerMonth} yet.</td></tr>`
: mEntries.map(e => {
const c = computeAdminCashOutVariances(e);
return `
<tr>
<td><strong>${escapeCashOutHtml(e.dateKey)}</strong></td>
<td>${escapeCashOutHtml(e.cashier)}</td>
<td class="num">${fmtCad(c.reportCash)}</td>
<td class="num" style="color:#38BDF8;">${fmtCad(c.bankPaymentsAdjusted)}</td>
<td class="num"><strong>${fmtCad(c.totalSalesCalc)}</strong></td>
<td class="num" style="color:${c.cashExpensesTotal > 0 ? 'var(--amber-zone)' : 'var(--text-muted)'};">${fmtCad(c.cashExpensesTotal)}</td>
<td class="num" style="color:${Math.abs(c.shortageSurplus) > 0.05 ? 'var(--red-zone)' : 'var(--text-muted)'};">${fmtCad(c.shortageSurplus)}</td>
<td class="num" style="color:var(--green-zone); font-weight:800;">${fmtCad(c.actualEnvelopeCash)}</td>
<td>${e.bankDeposited ? '🏦 Banked' : (e.status === 'Verified' ? '✓ Safe' : '⏳ Pending')}</td>
</tr>
`;
}).join('');
const batchesSummaryHtml = mBatches.length === 0
? `<div style="font-size:11.5px; color:var(--text-muted); padding:4px 0;">No bi-weekly bank runs logged in ${cashOutLedgerMonth} yet.</div>`
: mBatches.map(b => {
const pTot = Number(b.payoutsTotal || b.chefPayout || 0);
const envTot = Number(b.envelopesTotal != null ? b.envelopesTotal : (Number(b.expectedTotal || 0) + pTot));
return `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 10px; background:var(--bg-dark); border:1px solid var(--card-border); border-left:3px solid #38BDF8; border-radius:9px; margin-bottom:6px; font-size:12px;">
<div>
<strong>${escapeCashOutHtml(b.depositDate)}</strong>
<span style="color:var(--text-muted); margin-left:6px;">(${b.envelopeCount} env: ${escapeCashOutHtml(b.dateRange)})</span>
</div>
<div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
<span style="color:var(--text-muted);">Envelopes: <strong>${fmtCad(envTot)}</strong></span>
<span style="color:var(--amber-zone);">Chef/Payouts: <strong>−${fmtCad(pTot)}</strong></span>
<span style="color:var(--green-zone);">Banked: <strong>${fmtCad(b.countedTotal)}</strong></span>
</div>
</div>
`;
}).join('');
const snapCount = getCashOutRollingSnapshots().length;
box.innerHTML = `
<div id="co-ledger-pnl-pulse-slot"></div>
<div class="co-backup-banner">
<div>
<div style="font-size:11.5px; font-weight:900; color:var(--green-zone);">🛡 Protected Cash-Out Vault Active</div>
<div style="font-size:10.5px; color:var(--text-muted);">Isolated from daily resets &amp; safe against overwrites • ${snapCount} local recovery snapshot(s)</div>
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
<button type="button" onclick="downloadCashOutFullBackupJson()" class="co-subtle-toggle-btn active-chip">⬇ Backup JSON</button>
<label class="co-subtle-toggle-btn" title="Safely merge records from a saved JSON backup file">
              ↩ Restore JSON
<input type="file" accept=".json" style="display:none;" onchange="handleCashOutBackupRestoreFile(event)">
</label>
<button type="button" onclick="openCashOutSnapshotsModal()" class="co-subtle-toggle-btn">⏱ Snapshots (${snapCount})</button>
<button type="button" onclick="triggerCloudCashOutBackupSnapshot()" class="co-subtle-toggle-btn" style="border-color:#38BDF8; color:#38BDF8;">☁ Cloud Backup</button>
</div>
</div>
<div class="co-step-card">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
<div style="display:flex; align-items:center; gap:8px;">
<label style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Month:</label>
<select onchange="setAdminLedgerMonth(this.value)" style="background:var(--bg-dark); color:var(--text-main); border:1px solid var(--card-border); border-radius:8px; padding:6px 10px; font-size:12.5px; font-weight:800;">
${monthsList.map(m => `<option value="${m}" ${m === cashOutLedgerMonth ? 'selected' : ''}>${m}</option>`).join('')}
</select>
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
<button type="button" onclick="exportCashOutBookkeepingExcel('month', '${cashOutLedgerMonth}')" style="background:var(--green-zone); color:#0B1220; border:none; padding:8px 14px; border-radius:9px; font-size:12px; font-weight:900; cursor:pointer;">
              ⬇ Export ${cashOutLedgerMonth} Excel for Patty (.xlsx)
</button>
<button type="button" onclick="exportCashOutMonthCsv('${cashOutLedgerMonth}')" class="co-subtle-toggle-btn" style="padding:7px 10px; border-radius:9px;">
              CSV
</button>
</div>
</div>
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(125px, 1fr)); gap:8px; margin-bottom:12px;">
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px;">
<div style="font-size:9.5px; color:var(--text-muted); text-transform:uppercase; font-weight:700;">Total Sales</div>
<div style="font-size:15px; font-weight:900; color:var(--text-main);">${fmtCad(totSales)}</div>
</div>
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px;">
<div style="font-size:9.5px; color:var(--text-muted); text-transform:uppercase; font-weight:700;">Bank / Cards</div>
<div style="font-size:15px; font-weight:900; color:#38BDF8;">${fmtCad(totBank)}</div>
</div>
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px;">
<div style="font-size:9.5px; color:var(--text-muted); text-transform:uppercase; font-weight:700;">Net Cash Excl. F$</div>
<div style="font-size:15px; font-weight:900; color:var(--text-main);">${fmtCad(totCash)}</div>
</div>
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px;">
<div style="font-size:9.5px; color:var(--text-muted); text-transform:uppercase; font-weight:700;">Receipts + Chef Paid</div>
<div style="font-size:15px; font-weight:900; color:var(--amber-zone);">${fmtCad(totExpAll)}</div>
</div>
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px;">
<div style="font-size:9.5px; color:var(--text-muted); text-transform:uppercase; font-weight:700;">Net Cash After Payouts</div>
<div style="font-size:15px; font-weight:900; color:var(--green-zone);">${fmtCad(totNetAfterPayouts)}</div>
</div>
<div style="background:var(--bg-dark); border:1px solid var(--card-border); border-radius:9px; padding:8px 10px;">
<div style="font-size:9.5px; color:var(--text-muted); text-transform:uppercase; font-weight:700;">Deposited to Bank</div>
<div style="font-size:15px; font-weight:900; color:#38BDF8;">${fmtCad(totBankDepositedActual)}</div>
</div>
</div>
<div style="margin-bottom:12px;">
<div style="font-size:10.5px; font-weight:800; color:var(--brand-teal); text-transform:uppercase; margin-bottom:6px;">Cash Expenses &amp; Chef Payroll by Category (Auto-Totaled)</div>
<div style="display:flex; flex-wrap:wrap; gap:6px;">${catChipsHtml}</div>
</div>
<div style="margin-bottom:12px;">
<div style="font-size:10.5px; font-weight:800; color:#38BDF8; text-transform:uppercase; margin-bottom:6px;">Bi-Weekly Bank Runs &amp; Chef Payouts in ${cashOutLedgerMonth}</div>
${batchesSummaryHtml}
</div>
<div style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:6px;">Daily Envelopes (${mEntries.length} Days)</div>
<div class="co-ledger-table-wrap">
<table class="co-ledger-table">
<thead>
<tr>
<th>Date</th>
<th>Cashier</th>
<th class="num">Cash</th>
<th class="num">Bank/Cards</th>
<th class="num">Total Sales</th>
<th class="num">Receipts</th>
<th class="num">Short/(Surp)</th>
<th class="num">In Envelope</th>
<th>Status</th>
</tr>
</thead>
<tbody>
${tableRowsHtml}
</tbody>
</table>
</div>
</div>
`;
}
const SOMBREROS_EXPIRATION_VAULT_KEY = 'sombreros_expiration_vault_v1';
const SOMBREROS_BARCODE_PHOTO_CACHE_KEY = 'sombreros_barcode_photos_v1';
const EXPIRATION_STORE_AREAS = [
{ id: 'Area 1', nameEn: 'Area 1 — Chips, Sodas, Tortillas, Veggies, Food & Dairy', nameEs: 'Área 1 — Chips, Sodas, Tortillas, Verduras, Comida y Lácteos', dayEn: 'Sundays', dayEs: 'Domingos' },
{ id: 'Area 2', nameEn: 'Area 2 — Salsas, Canned Goods & Beans', nameEs: 'Área 2 — Salsas, Latería y Frijoles', dayEn: 'Weekly', dayEs: 'Semanal' },
{ id: 'Area 3', nameEn: 'Area 3 — Canned Island, Chiles & Spices', nameEs: 'Área 3 — Isla de Laterías, Chiles y Especias', dayEn: 'Weekly', dayEs: 'Semanal' },
{ id: 'Area 4', nameEn: 'Area 4 — Candy Island, Cookies & Entrance Sweets', nameEs: 'Área 4 — Isla Dulces, Galletas y Dulces Entrada', dayEn: 'Weekly', dayEs: 'Semanal' }
];
const EXPIRATION_PROFILE_META = {
fresh:    { labelEn: 'Fresh / Dairy',   labelEs: 'Frescos / Lácteos',  descEn: 'Cheese, crema, tortillas, produce & chilled items (short shelf life — discounts kick in later & escalate quickly)' },
standard: { labelEn: 'Snacks / Bakery', labelEs: 'Snacks / Pan',       descEn: 'Chips, tostadas, cookies, pastries & standard shelf items (3-week ramp up to 50%)' },
pantry:   { labelEn: 'Pantry / Canned', labelEs: 'Despensa / Latas',   descEn: 'Canned goods, rice, flour, dry mixes & slow movers (longer 30-day runway)' }
};

// ============================================================================
// v275 — MARKETMAN-STYLE 2-TAP WASTE & SPOILAGE LOG + PRICE JUMP STATE
// ============================================================================
if (!Array.isArray(window.wasteLogEntries)) window.wasteLogEntries = [];
if (!Array.isArray(window.supplierPriceJumpAlerts)) window.supplierPriceJumpAlerts = [];
let _activeWasteReason = 'Spoilage / Expired';

function selectWasteReason(reason, btnEl) {
_activeWasteReason = reason || 'Spoilage / Expired';
document.querySelectorAll('#waste-reason-pills button').forEach(b => {
b.classList.toggle('active-chip', b === btnEl || b.getAttribute('data-waste-reason') === _activeWasteReason);
});
}

function pickWasteQuickItem(itemName, defaultUnit) {
const nameEl = document.getElementById('waste-item-input');
const qtyEl = document.getElementById('waste-qty-input');
if (nameEl) nameEl.value = itemName;
if (qtyEl && !qtyEl.value) qtyEl.value = defaultUnit ? `1 ${defaultUnit}` : '1';
if (qtyEl) qtyEl.focus();
}

function submitWasteLogEntry() {
const nameEl = document.getElementById('waste-item-input');
const qtyEl = document.getElementById('waste-qty-input');
const costEl = document.getElementById('waste-cost-input');
const noteEl = document.getElementById('waste-note-input');
const item = String(nameEl ? nameEl.value : '').trim();
if (!item) {
showInfo('Please enter or tap an item name to log waste.');
return;
}
const qty = String(qtyEl ? qtyEl.value : '').trim() || '1';
const estCost = Math.max(0, Number(costEl ? costEl.value : 0) || 0);
const note = String(noteEl ? noteEl.value : '').trim();
const now = new Date();
const entry = {
id: 'waste_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
item,
qty,
estCost: Math.round(estCost * 100) / 100,
reason: _activeWasteReason || 'Spoilage / Expired',
note,
staff: currentLoggedInUser || 'Staff',
dateKey: getLocalDateKey(),
timeStr: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
createdAt: Date.now()
};
if (!Array.isArray(window.wasteLogEntries)) window.wasteLogEntries = [];
window.wasteLogEntries.unshift(entry);
window.wasteLogEntries = window.wasteLogEntries.slice(0, 250);
if (nameEl) nameEl.value = '';
if (qtyEl) qtyEl.value = '';
if (costEl) costEl.value = '';
if (noteEl) noteEl.value = '';
saveSombrerosState(true);
renderWasteLogView();
if (typeof renderHomeDashboard === 'function') renderHomeDashboard();
showTopToast({
title: 'Waste Logged',
message: `${item} (${qty}) recorded under ${entry.reason}.`,
variant: 'procedure',
durationMs: 2800
});
}

function deleteWasteLogEntry(id) {
if (!Array.isArray(window.wasteLogEntries)) return;
const doDel = () => {
window.wasteLogEntries = window.wasteLogEntries.filter(e => e && e.id !== id);
saveSombrerosState(true);
renderWasteLogView();
if (typeof renderHomeDashboard === 'function') renderHomeDashboard();
};
if (isAdminUser(currentLoggedInUser)) {
doDel();
} else {
requireManagerPIN(doDel);
}
}

function renderWasteLogView() {
const kpiEl = document.getElementById('waste-log-kpi-strip');
const picksEl = document.getElementById('waste-quick-picks');
const listEl = document.getElementById('waste-log-list');
const cntEl = document.getElementById('waste-log-count-label');
const entries = Array.isArray(window.wasteLogEntries) ? window.wasteLogEntries : [];
const weekCutoff = Date.now() - (7 * 86400000);
const monthCutoff = Date.now() - (30 * 86400000);
const weekEntries = entries.filter(e => e && Number(e.createdAt || 0) >= weekCutoff);
const monthEntries = entries.filter(e => e && Number(e.createdAt || 0) >= monthCutoff);
const weekDollars = weekEntries.reduce((s, e) => s + (Number(e.estCost) || 0), 0);
const monthDollars = monthEntries.reduce((s, e) => s + (Number(e.estCost) || 0), 0);
const reasonCounts = {};
weekEntries.forEach(e => {
const r = e.reason || 'Other';
reasonCounts[r] = (reasonCounts[r] || 0) + 1;
});
const topReason = Object.entries(reasonCounts).sort((a, b) => b[1] - a[1])[0];

if (kpiEl) {
kpiEl.innerHTML = `
<div class="mm-kpi-card" style="cursor:default;">
<div class="mm-kpi-top"><span class="mm-kpi-label">Waste (Last 7 Days)</span><span class="mm-kpi-dot" style="background:${weekDollars > 0 ? 'var(--amber-zone)' : 'var(--green-zone)'};"></span></div>
<div class="mm-kpi-value">$${weekDollars.toFixed(2)}</div>
<div class="mm-kpi-sub">${weekEntries.length} entr${weekEntries.length === 1 ? 'y' : 'ies'} this week</div>
</div>
<div class="mm-kpi-card" style="cursor:default;">
<div class="mm-kpi-top"><span class="mm-kpi-label">Waste (30 Days)</span><span class="mm-kpi-dot" style="background:var(--brand-teal);"></span></div>
<div class="mm-kpi-value">$${monthDollars.toFixed(2)}</div>
<div class="mm-kpi-sub">${monthEntries.length} entr${monthEntries.length === 1 ? 'y' : 'ies'} this month</div>
</div>
<div class="mm-kpi-card" style="cursor:default;">
<div class="mm-kpi-top"><span class="mm-kpi-label">Top Driver (7d)</span><span class="mm-kpi-dot" style="background:var(--text-muted);"></span></div>
<div class="mm-kpi-value" style="font-size:15px;">${topReason ? topReason[0] : 'None Logged'}</div>
<div class="mm-kpi-sub">${topReason ? `${topReason[1]} occurrence${topReason[1] === 1 ? '' : 's'}` : 'Clean week so far'}</div>
</div>
`;
}

if (picksEl) {
const quickItems = (typeof proteins !== 'undefined' && Array.isArray(proteins) ? proteins : []).slice(0, 10).map(p => ({ name: p.name, unit: p.unitLabel || 'L' }))
  .concat([{ name: 'Cilantro', unit: 'Bunch' }, { name: 'Avocados', unit: 'pcs' }, { name: 'Corn Tortillas', unit: 'Pack' }, { name: 'House Salsa', unit: 'L' }]);
picksEl.innerHTML = quickItems.map(q => {
const escN = String(q.name).replace(/'/g, "\\'");
const escU = String(q.unit).replace(/'/g, "\\'");
return `<button type="button" onclick="pickWasteQuickItem('${escN}', '${escU}')" class="sombreros-btn-outline-sm" style="font-size:11px; padding:4px 10px;">+ ${q.name}</button>`;
}).join('');
}

if (cntEl) cntEl.textContent = `${entries.length} total`;
if (listEl) {
if (entries.length === 0) {
listEl.innerHTML = `<div style="font-size:12.5px; color:var(--text-muted); padding:10px 0;">No waste or spoilage logged yet. Tap any quick-pick item above to log in 2 taps.</div>`;
} else {
listEl.innerHTML = entries.slice(0, 40).map(e => `
<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:9px 0; border-bottom:1px solid var(--separator-color);">
<div style="min-width:0; flex:1;">
<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
<strong style="font-size:13px; color:var(--text-main);">${e.item}</strong>
<span style="font-size:11.5px; font-weight:700; color:var(--text-secondary);">${e.qty}</span>
<span class="sombreros-status-pill" style="font-size:10px; padding:2px 8px;">${e.reason}</span>
</div>
<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
${e.dateKey} · ${e.timeStr || ''} · ${e.staff || 'Staff'}${e.note ? ' — ' + e.note : ''}
</div>
</div>
<div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
<strong style="font-size:13px; color:var(--text-main); font-variant-numeric:tabular-nums;">${Number(e.estCost) > 0 ? '$' + Number(e.estCost).toFixed(2) : '—'}</strong>
<button type="button" onclick="deleteWasteLogEntry('${e.id}')" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:13px; padding:2px 5px;" title="Delete entry">✕</button>
</div>
</div>
`).join('');
}
}
}

// ============================================================================
// v276 — ADMIN TOP KITCHEN STOCK LEVELS + OSCAR END-OF-SHIFT ALERT + DRAWER TIDY
// ============================================================================
function parseShiftEndMinutes_(shiftRangeStr) {
if (!shiftRangeStr) return null;
const parts = String(shiftRangeStr).split(/[-–]/);
const endPart = (parts[1] || parts[0] || '').trim();
const m = endPart.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
if (!m) return null;
let h = Number(m[1]);
const mins = Number(m[2]);
const ap = m[3].toUpperCase();
if (ap === 'PM' && h < 12) h += 12;
if (ap === 'AM' && h === 12) h = 0;
return h * 60 + mins;
}

function getOscarEndOfShiftStockTakeStatus_() {
const now = new Date();
const todayKey = getLocalDateKey(now);
const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const todayName = dayNames[now.getDay()];
const nowMins = now.getHours() * 60 + now.getMinutes();

// Find Oscar's scheduled shift today
let oscarShiftStr = '';
const schedDay = (currentSchedule || []).find(d => d && d.day === todayName);
if (schedDay) {
if (Array.isArray(schedDay.extra_shifts)) {
const os = schedDay.extra_shifts.find(x => x && /oscar/i.test(String(x.name || '')));
if (os && os.time) oscarShiftStr = os.time;
}
if (!oscarShiftStr && /oscar/i.test(String(schedDay.am_cashier || ''))) oscarShiftStr = schedDay.am_time || '';
if (!oscarShiftStr && /oscar/i.test(String(schedDay.pm_cashier || ''))) oscarShiftStr = schedDay.pm_time || '';
}
const shiftEndMins = parseShiftEndMinutes_(oscarShiftStr);

// Check latest kitchen stock take today or most recent overall
const snaps = [...(kitchenStockHistory || [])].filter(s => s && s.dateKey).sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0));
const todaySnap = snaps.find(s => s.dateKey === todayKey);
const todayCountSess = (sessionHistory || []).slice().reverse().find(s => {
if (!s) return false;
let dk = String(s.dateKey || '').trim();
if (!dk && s.createdAt) { try { dk = getLocalDateKey(new Date(Number(s.createdAt))); } catch (e) {} }
return dk === todayKey && /kitchen.*count|stock.*count/i.test(String(s.type || ''));
});
const doneToday = Boolean(todaySnap || todayCountSess);
const doneWho = todaySnap ? (todaySnap.staff || 'Kitchen') : (todayCountSess ? (todayCountSess.staff || 'Kitchen') : '');
const doneTime = todaySnap ? (todaySnap.time || '') : (todayCountSess ? (todayCountSess.time || '') : '');
const lastSnap = snaps[0] || null;
const lastLabel = lastSnap ? `${lastSnap.dateKey}${lastSnap.time ? ' · ' + lastSnap.time : ''} (${lastSnap.staff || 'Chef'})` : (lastLevelTimestamp || 'No recent count');

const isPastShiftEnd = shiftEndMins !== null && nowMins >= (shiftEndMins - 20);
return {
doneToday,
doneWho,
doneTime,
oscarScheduledToday: Boolean(oscarShiftStr),
oscarShiftStr,
isPastShiftEnd,
lastLabel
};
}

function renderAdminTopKitchenStockCard() {
const card = document.getElementById('admin-kitchen-stock-top-card');
const isAdminOverview = isAdminUser(currentLoggedInUser) && currentAdminWorkspaceMode === 'admin';
if (!card) return;
if (!isAdminOverview) {
card.style.display = 'none';
return;
}
card.style.display = 'block';

const oscar = getOscarEndOfShiftStockTakeStatus_();
let alertHtml = '';
if (oscar.doneToday) {
alertHtml = `<div class="mm-oscar-alert is-ok">
<span>✓ Kitchen Stock Take Logged Today (${oscar.doneWho}${oscar.doneTime ? ' · ' + oscar.doneTime : ''})</span>
<button type="button" onclick="if(typeof setHistorySectionTab==='function'){ historyActiveSectionTab='stock_takes'; } switchView('history');" class="sombreros-btn-outline-sm" style="padding:3px 9px; font-size:11px;">Count Log →</button>
</div>`;
} else if (oscar.oscarScheduledToday && oscar.isPastShiftEnd) {
alertHtml = `<div class="mm-oscar-alert is-missing">
<span>⚠ Oscar Missing End-of-Shift Kitchen Stock Take (${oscar.oscarShiftStr}) · Last: ${oscar.lastLabel}</span>
<div style="display:flex; gap:6px;">
<button type="button" onclick="startNewSession()" class="sombreros-btn-danger-sm" style="padding:3px 10px; font-size:11px;">Log Count Now</button>
<button type="button" onclick="if(typeof setHistorySectionTab==='function'){ historyActiveSectionTab='stock_takes'; } switchView('history');" class="sombreros-btn-outline-sm" style="padding:3px 9px; font-size:11px;">Count Log</button>
</div>
</div>`;
} else {
alertHtml = `<div class="mm-oscar-alert is-warn">
<span>⏱ Kitchen Stock Take Pending Today${oscar.oscarScheduledToday ? ' (Oscar shift: ' + oscar.oscarShiftStr + ')' : ''} · Last: ${oscar.lastLabel}</span>
<button type="button" onclick="if(typeof setHistorySectionTab==='function'){ historyActiveSectionTab='stock_takes'; } switchView('history');" class="sombreros-btn-outline-sm" style="padding:3px 9px; font-size:11px;">Count Log →</button>
</div>`;
}

const cardsHtml = (typeof buildKitchenLevelCardsGridHTML_ === 'function') ? buildKitchenLevelCardsGridHTML_() : '';
card.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
<div>
<h3 style="font-size:15px; font-weight:800; color:var(--text-main);">Live Kitchen Production Stock</h3>
<span style="font-size:11px; color:var(--text-muted);">Updated: ${lastLevelTimestamp || 'Live Defaults'} · Red prep date = 5+ days old · Tap any item for trends</span>
</div>
<div style="display:flex; gap:6px; flex-wrap:wrap;">
<button type="button" onclick="startNewSession()" class="sombreros-btn-outline-sm">Update Count</button>
<button type="button" onclick="switchView('stock-trends')" class="sombreros-btn-outline-sm">Trends →</button>
</div>
</div>
${alertHtml}
<div class="levels-grid" style="margin-top:4px;">${cardsHtml}</div>
`;
}

function consolidateSecondaryAdminHomeWidgets_() {
const drawerBody = document.getElementById('admin-secondary-reports-body');
const homeSplash = document.querySelector('#view-home .home-splash');
if (!drawerBody || !homeSplash) return;
const isAdminOverview = isAdminUser(currentLoggedInUser) && currentAdminWorkspaceMode === 'admin';
const adminOnlyIds = [
'admin-store-sales-pulse-card',
'admin-margin-alerts-link-card',
'admin-ask-gemini-home-box',
'admin-today-shift-bar',
'home-upcoming-catering-strip'
];
adminOnlyIds.forEach(id => {
const el = document.getElementById(id);
if (!el) return;
if (isAdminOverview) {
if (el.parentNode !== drawerBody) drawerBody.appendChild(el);
el.style.display = '';
} else {
el.style.display = 'none';
}
});
const tsStrip = document.getElementById('admin-home-timesheet-strip');
if (tsStrip) tsStrip.style.display = 'none';
}

(function hookAdminOverviewStreamlineV276() {
if (typeof renderAdminCommandCenter === 'function' && !renderAdminCommandCenter._v276Wrapped) {
const _origCC276 = renderAdminCommandCenter;
renderAdminCommandCenter = function() {
const res = _origCC276.apply(this, arguments);
try {
renderAdminTopKitchenStockCard();
if (typeof renderAdminRoscaPreOrdersCard === 'function') renderAdminRoscaPreOrdersCard();
setTimeout(consolidateSecondaryAdminHomeWidgets_, 80);
setTimeout(consolidateSecondaryAdminHomeWidgets_, 450);
} catch (e) {}
return res;
};
renderAdminCommandCenter._v276Wrapped = true;
}
})();

// ============================================================================
// v277 — RECEIVING, RETURNS & COST VERIFICATION SOP MANUAL (TRAINING SECTION)
// Integrated from Sombreros Cashier / Manager Inventory Guidelines PDF
// ============================================================================
let _sopManualLang = 'es';
let _sopManualOpen = false;

function toggleReceivingSopManual() {
_sopManualOpen = !_sopManualOpen;
renderReceivingSopManualCard();
}

function setReceivingSopManualLang(lang) {
_sopManualLang = lang === 'en' ? 'en' : 'es';
_sopManualOpen = true;
renderReceivingSopManualCard();
renderSopGuidesPage();
}

function updateRoscaPreOrderStatus(orderId, nextStatus) {
if (!Array.isArray(window.roscaPreOrders)) return;
const target = window.roscaPreOrders.find(o => o && o.id === orderId);
if (!target) return;
target.status = nextStatus;
target.updatedAt = Date.now();
if (nextStatus === 'paid') target.paidAt = Date.now();
if (nextStatus === 'picked_up') target.pickedUpAt = Date.now();
if (typeof saveSombrerosState === 'function') saveSombrerosState(true);
renderAdminRoscaPreOrdersCard();
}

function openAddManualRoscaPreOrderModal() {
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `
<div style="display:flex; flex-direction:column; gap:9px;">
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:3px;">Customer Name *</label>
<input type="text" id="hub-rosca-name" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:13px;" placeholder="Full name">
</div>
<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:3px;">Phone</label>
<input type="text" id="hub-rosca-phone" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:12.5px;" placeholder="(604) ...">
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:3px;">Email</label>
<input type="text" id="hub-rosca-email" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:12.5px;" placeholder="email@...">
</div>
</div>
<div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:8px;">
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:3px;">Qty ($35 ea)</label>
<input type="number" id="hub-rosca-qty" min="1" max="20" value="1" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:13px; font-weight:800;">
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:3px;">Pickup Day</label>
<select id="hub-rosca-pickup" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 8px; font-size:12px;">
<option value="Sunday, Jan 3">Sun, Jan 3</option>
<option value="Monday, Jan 4">Mon, Jan 4</option>
<option value="Tuesday, Jan 5">Tue, Jan 5</option>
<option value="Wednesday, Jan 6 (Día de Reyes)">Wed, Jan 6</option>
</select>
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:3px;">Payment Status</label>
<select id="hub-rosca-status" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 8px; font-size:12px;">
<option value="paid">✓ Paid (Cash / Card / e-Transfer)</option>
<option value="pending_etransfer">⏳ Pending e-Transfer</option>
</select>
</div>
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:3px;">Notes (Optional)</label>
<input type="text" id="hub-rosca-notes" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:12.5px;" placeholder="e.g. Paid in store with cash">
</div>
</div>`;
}
showModal({
title: '👑 Add Rosca de Reyes Pre-Order',
text: 'Log a phone or in-store Rosca de Reyes reservation.',
type: 'custom-editor',
showCancel: true,
confirmLabel: 'Save Pre-Order ✓',
onConfirm: () => {
const name = String(document.getElementById('hub-rosca-name')?.value || '').trim();
if (!name) return;
const qty = Math.max(1, Math.min(20, parseInt(document.getElementById('hub-rosca-qty')?.value || '1', 10) || 1));
if (!Array.isArray(window.roscaPreOrders)) window.roscaPreOrders = [];
window.roscaPreOrders.unshift({
id: 'rosca_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
refCode: 'ROSCA-' + String(Math.floor(1000 + Math.random() * 9000)),
name,
phone: String(document.getElementById('hub-rosca-phone')?.value || '').trim(),
email: String(document.getElementById('hub-rosca-email')?.value || '').trim(),
qty,
unitPrice: 35,
total: qty * 35,
pickupDay: String(document.getElementById('hub-rosca-pickup')?.value || 'Sunday, Jan 3').trim(),
notes: String(document.getElementById('hub-rosca-notes')?.value || '').trim(),
status: String(document.getElementById('hub-rosca-status')?.value || 'paid'),
createdAt: Date.now(),
updatedAt: Date.now()
});
if (typeof saveSombrerosState === 'function') saveSombrerosState(true);
renderAdminRoscaPreOrdersCard();
}
});
}

function renderAdminRoscaPreOrdersCard() {
const anchor = document.getElementById('admin-kitchen-stock-top-card');
if (!anchor || !anchor.parentNode) return;
let card = document.getElementById('admin-rosca-preorders-card');
const list = (Array.isArray(window.roscaPreOrders) ? window.roscaPreOrders : []).filter(o => o && o.status !== 'cancelled');
const isPromoWindow = Date.now() <= new Date('2027-01-10T23:59:59-08:00').getTime();
if (!isAdminUser(currentLoggedInUser) || currentAdminWorkspaceMode !== 'admin' || (!isPromoWindow && list.length === 0)) {
if (card) card.style.display = 'none';
return;
}
if (!card) {
card = document.createElement('div');
card.id = 'admin-rosca-preorders-card';
card.className = 'levels-widget';
card.style.cssText = 'max-width:100%; margin:0 0 12px 0; border-left:4px solid #F59E0B; padding:12px 14px;';
anchor.parentNode.insertBefore(card, anchor);
}
card.style.display = '';
const paidQty = list.filter(o => o.status === 'paid' || o.status === 'picked_up').reduce((s, o) => s + Number(o.qty || 1), 0);
const pendingQty = list.filter(o => o.status === 'pending_etransfer').reduce((s, o) => s + Number(o.qty || 1), 0);
const pickedUpQty = list.filter(o => o.status === 'picked_up').reduce((s, o) => s + Number(o.qty || 1), 0);
const totalQty = paidQty + pendingQty;
const rowsHtml = list.length === 0
? `<div style="font-size:12px; color:var(--text-muted); padding:8px 10px; background:var(--bg-dark); border:1px dashed var(--card-border); border-radius:8px;">No pre-orders yet — orders submitted on <strong>sombreros.ca</strong> appear here automatically, or tap <strong>+ Add Pre-Order</strong> to log a phone/in-store reservation.</div>`
: list.map(o => {
const isPaid = o.status === 'paid';
const isDone = o.status === 'picked_up';
const badge = isDone
? `<span style="font-size:10px; font-weight:900; color:#0F172A; background:var(--green-zone); padding:2px 7px; border-radius:999px;">✓ Picked Up</span>`
: (isPaid
? `<span style="font-size:10px; font-weight:900; color:#0F172A; background:#38BDF8; padding:2px 7px; border-radius:999px;">✓ Paid</span>`
: `<span style="font-size:10px; font-weight:900; color:var(--amber-zone); background:rgba(245,158,11,0.16); border:1px solid rgba(245,158,11,0.45); padding:2px 7px; border-radius:999px;">⏳ Pending e-Transfer</span>`);
const actions = isDone ? '' : (isPaid
? `<button type="button" onclick="updateRoscaPreOrderStatus('${o.id}', 'picked_up')" style="padding:4px 9px; border-radius:6px; font-size:11px; font-weight:800; cursor:pointer; background:var(--green-zone); border:none; color:#0F172A;">✓ Picked Up</button>`
: `<button type="button" onclick="updateRoscaPreOrderStatus('${o.id}', 'paid')" style="padding:4px 9px; border-radius:6px; font-size:11px; font-weight:800; cursor:pointer; background:#38BDF8; border:none; color:#0F172A;">✓ Mark Paid</button>
   <button type="button" onclick="updateRoscaPreOrderStatus('${o.id}', 'cancelled')" style="padding:4px 7px; border-radius:6px; font-size:11px; font-weight:800; cursor:pointer; background:none; border:1px solid rgba(239,68,68,0.45); color:var(--red-zone);">✕</button>`);
return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:7px 9px; background:var(--bg-dark); border:1px solid var(--card-border); border-radius:8px; margin-bottom:5px; font-size:12px;">
<div>
<strong style="color:var(--text-main);">${escapeCashOutHtml(o.name)}</strong> · <strong style="color:#F59E0B;">${o.qty}× ($${Number(o.total || 0).toFixed(0)})</strong> · <span style="color:var(--text-secondary);">${escapeCashOutHtml(o.pickupDay || '')}</span>
<div style="font-size:10.5px; color:var(--text-muted);">${escapeCashOutHtml(o.refCode || '')}${o.phone ? ' · ' + escapeCashOutHtml(o.phone) : ''}${o.email ? ' · ' + escapeCashOutHtml(o.email) : ''}${o.notes ? ' · ' + escapeCashOutHtml(o.notes) : ''}</div>
</div>
<div style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;">${badge}${actions}</div>
</div>`;
}).join('');
card.innerHTML = `
<details ${list.length > 0 ? 'open' : ''}>
<summary style="list-style:none; cursor:pointer; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
<div style="display:flex; align-items:center; flex-wrap:wrap; gap:7px;">
<span style="font-size:13px; font-weight:900; color:#F59E0B;">👑 Rosca de Reyes Pre-Orders</span>
<span style="font-size:10.5px; font-weight:900; padding:1px 8px; border-radius:999px; background:rgba(56,189,248,0.16); color:#38BDF8; border:1px solid rgba(56,189,248,0.45);">${paidQty} Paid</span>
<span style="font-size:10.5px; font-weight:900; padding:1px 8px; border-radius:999px; background:rgba(245,158,11,0.16); color:#F59E0B; border:1px solid rgba(245,158,11,0.45);">${pendingQty} Pending</span>
${pickedUpQty > 0 ? `<span style="font-size:10.5px; font-weight:900; padding:1px 8px; border-radius:999px; background:rgba(16,185,129,0.16); color:var(--green-zone); border:1px solid rgba(16,185,129,0.45);">${pickedUpQty} Picked Up</span>` : ''}
<span style="font-size:10.5px; color:var(--text-muted); font-weight:700;">(${totalQty} total)</span>
</div>
<div style="display:inline-flex; align-items:center; gap:7px;">
<button type="button" onclick="event.preventDefault(); event.stopPropagation(); openAddManualRoscaPreOrderModal();" style="padding:4px 10px; border-radius:7px; font-size:11px; font-weight:800; cursor:pointer; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.5); color:#F59E0B;">+ Add Pre-Order</button>
<span style="font-size:12px; color:var(--text-muted); font-weight:800;">▾</span>
</div>
</summary>
<div style="margin-top:9px;">${rowsHtml}</div>
</details>`;
}

function syncSidebarGroupNotificationBadges() {
document.querySelectorAll('details.mm-nav-group').forEach(grp => {
const summary = grp.querySelector('summary');
if (!summary) return;
let total = 0;
grp.querySelectorAll('.orders-unread-badge').forEach(badge => {
const n = parseInt((badge.textContent || badge.innerText || '0').trim(), 10);
if (!isNaN(n) && n > 0) total += n;
});
let grpBadge = summary.querySelector('.mm-nav-group-alert-badge');
if (total > 0) {
if (!grpBadge) {
grpBadge = document.createElement('span');
grpBadge.className = 'mm-nav-group-alert-badge';
const chev = summary.querySelector('.mm-nav-chev-box');
if (chev) summary.insertBefore(grpBadge, chev);
else summary.appendChild(grpBadge);
}
grpBadge.textContent = String(total);
} else if (grpBadge) {
grpBadge.remove();
}
});
}

let _sopActiveGuideId = null;
let _sopLibraryCategory = 'all';
let _sopLibrarySearch = '';

function openSopLibraryGuide(guideId) {
_sopActiveGuideId = guideId || null;
renderSopGuidesPage();
}

function setSopLibraryCategory(cat) {
_sopLibraryCategory = cat || 'all';
renderSopGuidesPage();
}

function openAddCustomSopGuideModal() {
const editorEl = document.getElementById('modal-editor-container');
if (editorEl) {
editorEl.style.display = 'block';
editorEl.innerHTML = `
<div style="display:flex; flex-direction:column; gap:9px;">
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:3px;">Guide Title *</label>
<input type="text" id="new-sop-title" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:13px;" placeholder="e.g. Opening Register & Cash Float Procedure">
</div>
<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:3px;">Category</label>
<select id="new-sop-cat" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 8px; font-size:12.5px;">
<option value="inventory">Inventory &amp; Receiving</option>
<option value="cashier">Cashier &amp; POS</option>
<option value="kitchen">Kitchen &amp; Prep</option>
<option value="operations">Store Operations</option>
</select>
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:3px;">Audience / Role</label>
<input type="text" id="new-sop-role" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:12.5px;" placeholder="All Staff / Cashier / Kitchen" value="All Staff">
</div>
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:3px;">Short Summary</label>
<input type="text" id="new-sop-summary" class="notes-box" style="min-height:36px; margin-bottom:0; padding:6px 10px; font-size:12.5px;" placeholder="1-sentence overview shown on the library card">
</div>
<div>
<label style="display:block; font-size:11px; font-weight:800; color:var(--text-secondary); margin-bottom:3px;">Guide Content *</label>
<textarea id="new-sop-body" class="notes-box" style="min-height:150px; margin-bottom:0; padding:8px 10px; font-size:12.5px; line-height:1.5;" placeholder="Paste or write step-by-step instructions here..."></textarea>
</div>
</div>`;
}
showModal({
title: 'Add New Training Guide / SOP',
text: 'Create a new guide inside your Training Guides library.',
type: 'custom-editor',
showCancel: true,
confirmLabel: 'Save Guide ✓',
onConfirm: () => {
const title = String(document.getElementById('new-sop-title')?.value || '').trim();
const body = String(document.getElementById('new-sop-body')?.value || '').trim();
if (!title || !body) return;
if (!Array.isArray(window.customSopGuides)) window.customSopGuides = [];
window.customSopGuides.unshift({
id: 'sop_custom_' + Date.now(),
title,
category: document.getElementById('new-sop-cat')?.value || 'operations',
role: String(document.getElementById('new-sop-role')?.value || 'All Staff').trim(),
summary: String(document.getElementById('new-sop-summary')?.value || '').trim() || body.slice(0, 110),
body,
updatedAt: Date.now(),
author: currentLoggedInUser || 'Admin'
});
if (typeof saveSombrerosState === 'function') saveSombrerosState(true);
renderSopGuidesPage();
}
});
}

function deleteCustomSopGuide(guideId) {
if (!Array.isArray(window.customSopGuides)) return;
window.customSopGuides = window.customSopGuides.filter(g => g.id !== guideId);
_sopActiveGuideId = null;
if (typeof saveSombrerosState === 'function') saveSombrerosState(true);
renderSopGuidesPage();
}

function renderSopGuidesPage() {
const pageSlot = document.getElementById('sop-guides-page-container');
if (!pageSlot) return;

// Reader View: Opened a specific guide
if (_sopActiveGuideId === 'receiving-sop-manual') {
pageSlot.innerHTML = `
<div style="margin-bottom:12px;">
<button type="button" onclick="openSopLibraryGuide(null)" class="sombreros-btn-outline-sm">← Back to All Training Guides</button>
</div>
<div id="sop-active-reader-slot"></div>`;
const readerSlot = document.getElementById('sop-active-reader-slot');
const prevOpen = _sopManualOpen;
_sopManualOpen = true;
renderReceivingSopManualCard(readerSlot);
_sopManualOpen = prevOpen;
return;
}

if (_sopActiveGuideId) {
const custom = (Array.isArray(window.customSopGuides) ? window.customSopGuides : []).find(g => g.id === _sopActiveGuideId);
if (custom) {
const isAdmin = typeof isAdminUser === 'function' && isAdminUser(currentLoggedInUser);
const safeBody = escapeCashOutHtml(custom.body || '').replace(/\n/g, '<br>');
pageSlot.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
<button type="button" onclick="openSopLibraryGuide(null)" class="sombreros-btn-outline-sm">← Back to All Training Guides</button>
${isAdmin ? `<button type="button" onclick="deleteCustomSopGuide('${custom.id}')" class="sombreros-btn-outline-sm" style="color:var(--red-zone); border-color:rgba(239,68,68,0.45);">Delete Guide</button>` : ''}
</div>
<div class="training-card" style="padding:18px 20px; border-left:4px solid var(--brand-teal);">
<div style="font-size:10.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.08em; color:var(--brand-teal); margin-bottom:4px;">${escapeCashOutHtml(custom.role || 'All Staff')}</div>
<h3 style="margin:0 0 12px; font-size:18px; font-weight:900; color:var(--text-main);">${escapeCashOutHtml(custom.title)}</h3>
<div style="font-size:13.5px; color:var(--text-secondary); line-height:1.65;">${safeBody}</div>
</div>`;
return;
}
_sopActiveGuideId = null;
}

// Library Index View (Scalable hub for dozens of guides!)
const isAdmin = typeof isAdminUser === 'function' && isAdminUser(currentLoggedInUser);
const builtInGuides = [
{
id: 'receiving-sop-manual',
category: 'inventory',
catLabel: 'Inventory & Receiving',
accent: '#14B8A6',
role: 'Cashier Manager · EN / ES',
title: 'Receiving, Returns & Cost Verification SOP Manual',
summary: '8-section official manual covering Auphan POS receiving, invoice cost verification, returns, damaged goods, and supplier credits.',
action: `openSopLibraryGuide('receiving-sop-manual')`,
cta: 'Open SOP Manual →'
},
{
id: 'video-guides-link',
category: 'videos',
catLabel: 'Video Training',
accent: '#38BDF8',
role: 'All Staff',
title: 'Shift Video Training Library',
summary: 'Step-by-step walkthrough videos for Kitchen production, Cashier opening/closing, and store procedures.',
action: `openFocusedVideoGuide(null)`,
cta: 'Watch Videos →'
}
];

const catLabels = { inventory: 'Inventory & Receiving', cashier: 'Cashier & POS', kitchen: 'Kitchen & Prep', operations: 'Store Operations', videos: 'Video Training' };
const catColors = { inventory: '#14B8A6', cashier: '#F59E0B', kitchen: '#10B981', operations: '#A78BFA', videos: '#38BDF8' };

const customCards = (Array.isArray(window.customSopGuides) ? window.customSopGuides : []).map(g => ({
id: g.id,
category: g.category || 'operations',
catLabel: catLabels[g.category] || 'Store Operations',
accent: catColors[g.category] || '#A78BFA',
role: g.role || 'All Staff',
title: g.title,
summary: g.summary || '',
action: `openSopLibraryGuide('${g.id}')`,
cta: 'Open Guide →'
}));

const allGuides = builtInGuides.concat(customCards);
const q = String(_sopLibrarySearch || '').trim().toLowerCase();
const visible = allGuides.filter(g => {
if (_sopLibraryCategory !== 'all' && g.category !== _sopLibraryCategory) return false;
if (q && !(g.title.toLowerCase().includes(q) || g.summary.toLowerCase().includes(q) || g.catLabel.toLowerCase().includes(q))) return false;
return true;
});

const catPill = (k, lbl) => `<button type="button" onclick="setSopLibraryCategory('${k}')" class="co-subtle-toggle-btn ${_sopLibraryCategory === k ? 'active-chip' : ''}" style="padding:4px 10px; font-size:11px;">${lbl}</button>`;

const cardsHtml = visible.map(g => `
<div class="sop-lib-card" onclick="${g.action}" style="border-left:4px solid ${g.accent};">
<div>
<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:6px;">
<span style="font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.06em; color:${g.accent};">${escapeCashOutHtml(g.catLabel)}</span>
<span style="font-size:10px; font-weight:700; color:var(--text-muted);">${escapeCashOutHtml(g.role)}</span>
</div>
<div style="font-size:15px; font-weight:900; color:var(--text-main); margin-bottom:6px; line-height:1.25;">${escapeCashOutHtml(g.title)}</div>
<div style="font-size:12px; color:var(--text-secondary); line-height:1.45;">${escapeCashOutHtml(g.summary)}</div>
</div>
<div style="font-size:11.5px; font-weight:800; color:${g.accent}; padding-top:4px;">${g.cta}</div>
</div>`).join('');

pageSlot.innerHTML = `
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
<input type="text" value="${escapeCashOutHtml(_sopLibrarySearch)}" oninput="_sopLibrarySearch = this.value; renderSopGuidesPage();" class="notes-box" style="flex:1; min-width:200px; min-height:36px; margin-bottom:0; padding:6px 11px; font-size:12.5px;" placeholder="Search training guides & SOPs…">
${isAdmin ? `<button type="button" onclick="openAddCustomSopGuideModal()" class="sombreros-btn-outline-sm" style="border-color:var(--brand-teal); color:var(--brand-teal); font-weight:800;">+ Add New Guide</button>` : ''}
</div>
<div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:14px;">
${catPill('all', `All Guides (${allGuides.length})`)}
${catPill('inventory', 'Inventory & Receiving')}
${catPill('cashier', 'Cashier & POS')}
${catPill('kitchen', 'Kitchen & Prep')}
${catPill('operations', 'Store Operations')}
${catPill('videos', 'Video Training')}
</div>
<div class="sop-lib-grid">${cardsHtml || '<div style="font-size:12.5px; color:var(--text-muted); padding:16px;">No training guides match your filter yet.</div>'}</div>`;
}

function renderReceivingSopManualCard(customTargetEl) {
const slot = customTargetEl;
if (!slot) return;
const isEs = _sopManualLang === 'es';
const sectionsEs = [
{
title: '1. Recepción del pedido e inspección física',
body: `<p style="margin-bottom:6px;"><strong>Inspección inicial:</strong> Antes de ingresar cualquier mercancía al sistema:</p>
<ul style="padding-left:18px; margin-bottom:8px; line-height:1.55;">
<li>Verificar que el número de cajas y/o paquetes recibidos coincida con la cantidad indicada en la factura.</li>
<li>Revisar la factura línea por línea y cotejar cada producto contra la mercancía recibida físicamente.</li>
<li>Confirmar que los productos y sus presentaciones coincidan con lo indicado en la factura.</li>
<li>Si algún producto no fue entregado, anotarlo claramente en <strong>ambas copias</strong> de la factura (copia del proveedor y nuestra copia).</li>
</ul>
<p style="margin-bottom:6px;"><strong>Revisión de devoluciones antes de que se retire el repartidor:</strong></p>
<ul style="padding-left:18px; margin-bottom:8px; line-height:1.55;">
<li>Antes de que el repartidor se retire, revisar en la oficina si existe algún producto marcado o pendiente de devolución.</li>
<li>Entregarlo directamente al repartidor y anotarlo en ambas copias de la factura.</li>
</ul>
<p><strong>Firma de factura:</strong> Una vez realizada la inspección física inicial, firmar la factura de recibido.</p>`
},
{
title: '2. Ingreso al sistema de inventario (Auphan POS)',
body: `<p style="margin-bottom:6px;"><strong>Acceso al sistema:</strong></p>
<ol style="padding-left:18px; margin-bottom:8px; line-height:1.55;">
<li>Ingresar con tu <strong>usuario y contraseña personales</strong> (está prohibido usar la cuenta de otra persona).</li>
<li>Ir a: <code>Inventario → Receiving → Recently Received</code>.</li>
<li>Clic en <code>+ Receive Items</code> y luego en <code>OK</code>.</li>
<li>En <code>Ref Num</code>, escribir el <strong>nombre del proveedor y número de factura</strong>.</li>
</ol>
<p style="margin-bottom:6px;"><strong>A. Conteo físico y B. Cotejo contra factura:</strong></p>
<ul style="padding-left:18px; margin-bottom:8px; line-height:1.55;">
<li>Hacer conteo físico detallado de cada producto. <strong>Está prohibido utilizar la factura como referencia</strong> para ingresar cantidades.</li>
<li>Después de contar físicamente, cotejar contra la factura y reportar cualquier diferencia.</li>
</ul>
<p style="margin-bottom:6px;"><strong>C. Ingreso a Receiving (<code>+ Inventory Tree</code>):</strong></p>
<ul style="padding-left:18px; margin-bottom:8px; line-height:1.55;">
<li><strong>Con código de barras:</strong> Es indispensable escanear el código de barras en <code>Inventory Tree</code> y confirmar que coincida con el producto físico.</li>
<li><strong>Sin código de barras:</strong> Buscar manualmente por descripción (ej. <em>Principe Box</em>). Ante cualquier duda, preguntar antes de continuar.</li>
<li><strong>Vegetales:</strong> Buscar por descripción (ej. <em>Roma Tomato Kilo</em>). Convertir libras de la factura a kilogramos: <strong>1 kilo = 2.2 libras</strong>.</li>
<li><strong>Sin código / vegetales en menú de ventas:</strong> Verificar que aparezca en el menú digital de caja, mandar foto al equipo e indicar en qué categoría encontrarlo.</li>
</ul>
<p style="margin-bottom:6px;"><strong>D–G. Caducidad, daños y verificación de costos:</strong></p>
<ul style="padding-left:18px; line-height:1.55;">
<li><strong>Caducidades:</strong> Revisar bolsa por bolsa (ej. Sabritas). En cajas de un mismo lote (ej. tostadas), revisar una unidad de referencia. Rechazar expirados o con <strong>menos de 2 semanas</strong> de vida útil. En productos <strong>Marinela</strong> con caducidad corta, consultar a los dueños antes de aceptar o devolver.</li>
<li><strong>Daños:</strong> Identificar empaques abiertos, rotos o golpeados y separarlos para devolución.</li>
<li><strong>Costo total y por unidad:</strong> Comparar <code>Unidades × Último costo</code> contra el importe de la factura. Si hay diferencia, ingresar el total real de la factura y revisar cualquier variación marcada en rojo.</li>
</ul>`
},
{
title: '3. Tipos de productos',
body: `<ul style="padding-left:18px; line-height:1.6;">
<li><strong>A. Productos por caja/bolsa (<code>Open Box</code>):</strong> Se reciben en caja/bolsa y se venden tanto por caja como individualmente (ej. Gansitos, Maruchan, Salmas).</li>
<li><strong>B. Productos individuales:</strong> Se reciben en caja/case pero se venden únicamente individuales (ej. Refrescos, Carlos V, Tostadas, Chips, Tortillas, Quesos).</li>
<li><strong>C. Vegetales:</strong>
  <br>• <em>Por kilo</em> (tomatillo, tomate Roma): No es necesario pesar el case; únicamente aquí se convierte el peso en libras de la factura a kilos (<code>÷ 2.2</code>).
  <br>• <em>Individuales</em> (limón, cilantro, aguacate): Abrir la caja/bolsa, contar físicamente todas las piezas e ingresar el total real.</li>
</ul>`
},
{
title: '4. Producto no aceptado (Devoluciones físicas)',
body: `<p style="margin-bottom:6px;">No se aceptan productos dañados, expirados o con menos de 2 semanas de vida útil. <strong>Procedimiento:</strong></p>
<ol style="padding-left:18px; line-height:1.6;">
<li>Anotar en nuestra factura la leyenda <strong>"A regresar"</strong> junto al producto.</li>
<li>Colocar <strong>cinta verde</strong> en el producto que se va a regresar.</li>
<li>Escribir en la cinta el <strong>nombre del proveedor</strong>.</li>
<li>Trasladar el producto al área de la oficina destinada para devoluciones (nunca mezclar con mercancía para venta).</li>
<li>Antes de que se retire el repartidor, entregar los productos pendientes para devolución.</li>
</ol>`
},
{
title: '5. Variaciones en costos y revisión de precios de venta',
body: `<ul style="padding-left:18px; line-height:1.6;">
<li>Revisar los costos en Receiving contra el último costo registrado. Si hay variación, <strong>reportarla y NO sacar el producto a la venta</strong> hasta recibir instrucciones.</li>
<li>Confirmar siempre que el <strong>precio de venta sea superior al costo</strong>.</li>
<li>Poner especial atención en: <strong>vegetales</strong>, <strong>productos nuevos</strong> y <strong>productos que no se han comprado hace tiempo</strong>.</li>
</ul>`
},
{
title: '6. Verificación del subtotal y dos firmas de conformidad',
body: `<ul style="padding-left:18px; line-height:1.6;">
<li>Recalcular manualmente el subtotal si hubo devoluciones, faltantes o productos separados "A regresar".</li>
<li><strong>El subtotal de la factura DEBE coincidir siempre con el subtotal registrado en el sistema</strong> antes de terminar Receiving.</li>
<li><strong>Dos firmas obligatorias en cada factura:</strong>
  <br>1. <em>Primera firma — Recepción:</em> Al recibir e inspeccionar físicamente el pedido.
  <br>2. <em>Segunda firma — Verificación:</em> En el subtotal, una vez confirmado que coincide con el sistema.</li>
</ul>`
},
{
title: '7. Registro de devoluciones en el sistema',
body: `<ol style="padding-left:18px; margin-bottom:8px; line-height:1.55;">
<li>Entrar con credenciales propias a <code>Inventario → Receiving → Recently Received</code>.</li>
<li>Clic en <code>+ Receive Items</code> → <code>OK</code>.</li>
<li>En <code>Ref Num</code>, ingresar proveedor y número de la factura original.</li>
<li>Registrar los productos devueltos como <strong>cantidades negativas</strong> con la misma referencia de factura.</li>
</ol>
<ul style="padding-left:18px; line-height:1.55;">
<li><strong>Don Chendo:</strong> Registrar la devolución dentro del <strong>mismo entry</strong> del pedido del día (hacen la corrección el mismo día).</li>
<li><strong>Demás proveedores:</strong> Registrar la devolución en un <strong>entry separado</strong>, manteniendo la misma referencia de factura original.</li>
</ul>`
},
{
title: '8. Responsabilidades generales',
body: `<p style="line-height:1.55;">La persona encargada de Receiving debe verificar físicamente mercancía vs. factura, contar manualmente sin copiar la factura, revisar caducidades y daños, documentar faltantes/devoluciones en ambas copias, entregar devoluciones antes de que se retire el repartidor, validar productos nuevos en el menú digital, detectar variaciones de costos y precios de venta, cuadrar el subtotal exacto y asegurar las dos firmas de conformidad.</p>`
}
];

const sectionsEn = [
{
title: '1. Order Receiving & Physical Inspection',
body: `<ul style="padding-left:18px; margin-bottom:8px; line-height:1.55;">
<li>Count boxes/packages against the invoice before entering anything into the system.</li>
<li>Check the invoice line-by-line against physical products and pack sizes.</li>
<li>Note any missing items or discrepancies clearly on <strong>both copies</strong> (supplier copy &amp; our copy).</li>
<li><strong>Before the driver leaves:</strong> Check the office for any items marked for return, hand them directly to the driver, and document on both invoices.</li>
<li>Sign the invoice once physical inspection is complete (1st signature).</li>
</ul>`
},
{
title: '2. Entering Inventory into Auphan POS',
body: `<ol style="padding-left:18px; margin-bottom:8px; line-height:1.55;">
<li>Log in with your <strong>own credentials</strong> (never use someone else's login).</li>
<li>Go to <code>Inventario → Receiving → Recently Received</code> → click <code>+ Receive Items</code> → <code>OK</code>.</li>
<li>In <code>Ref Num</code>, enter the <strong>supplier name + invoice number</strong>.</li>
<li><strong>Physical count first:</strong> Never copy quantities from the invoice — count physically first, then compare to the invoice.</li>
<li><strong><code>+ Inventory Tree</code>:</strong> Always scan barcodes when present; search manually for non-barcoded items (e.g. <em>Principe Box</em>) and vegetables (convert invoice lbs to kg: <strong>1 kg = 2.2 lbs</strong>). For non-barcoded/produce items, confirm they exist in the POS sales menu and notify the team with a photo + menu category.</li>
<li><strong>Expiry &amp; Damage Check:</strong> Check bag-by-bag (e.g. Sabritas). Reject expired or <strong>&lt;2 weeks shelf life</strong>. For short-dated <strong>Marinela</strong> items, ask the owners before accepting/returning.</li>
<li><strong>Cost Verification:</strong> Compare system total (<code>Qty × Last Cost</code>) against the invoice; enter actual invoice total if different and flag any red unit-cost variations.</li>
</ol>`
},
{
title: '3. Product Types',
body: `<ul style="padding-left:18px; line-height:1.6;">
<li><strong>Box / Case (<code>Open Box</code>):</strong> Received in cases/bags and sold both by box and individually (Gansitos, Maruchan, Salmas).</li>
<li><strong>Individual Items:</strong> Received in cases but sold only individually (Sodas, Carlos V, Tostadas, Chips, Tortillas, Cheeses).</li>
<li><strong>Vegetables:</strong> Sold by kilo (tomatillo, Roma tomato — convert invoice lbs ÷ 2.2) OR individually (limes, cilantro, avocado — open case and physically count every piece).</li>
</ul>`
},
{
title: '4. Rejected Products (Physical Returns)',
body: `<ol style="padding-left:18px; line-height:1.6;">
<li>Write <strong>"A regresar"</strong> next to the item on our invoice.</li>
<li>Place <strong>green tape</strong> on the item with the <strong>supplier's name</strong> written on it.</li>
<li>Move immediately to the designated office returns area (never mix with sellable stock).</li>
<li>Hand back to the driver before they depart.</li>
</ol>`
},
{
title: '5. Cost Variations & Retail Price Checks',
body: `<ul style="padding-left:18px; line-height:1.6;">
<li>Flag any cost change vs. last recorded cost — <strong>do not put product on the sales floor</strong> until approved.</li>
<li>Always verify <strong>retail price &gt; unit cost</strong> (pay extra attention to produce, new items, and rarely purchased items).</li>
</ul>`
},
{
title: '6. Subtotal Verification & Two Signatures',
body: `<ul style="padding-left:18px; line-height:1.6;">
<li>Recalculate the invoice subtotal after any shortages or returns.</li>
<li><strong>Invoice subtotal MUST match the system subtotal</strong> before finishing Receiving.</li>
<li><strong>Two required signatures on every invoice:</strong> (1) Receiving signature on arrival + (2) Verification signature next to the matched subtotal.</li>
</ul>`
},
{
title: '7. Logging Returns in Auphan POS',
body: `<ul style="padding-left:18px; line-height:1.6;">
<li>In <code>Inventario → Receiving → Recently Received</code> → <code>+ Receive Items</code>, enter returned items as <strong>negative quantities</strong> using the original invoice <code>Ref Num</code>.</li>
<li><strong>Don Chendo:</strong> Log inside the <strong>same day's entry</strong>.</li>
<li><strong>All other suppliers:</strong> Log as a <strong>separate entry</strong> referencing the original invoice number.</li>
</ul>`
},
{
title: '8. General Responsibilities',
body: `<p style="line-height:1.55;">The person handling Receiving is accountable for physical inspection, manual counting, expiry &amp; damage checks, documenting shortages/returns on both invoice copies, verifying new items on the POS sales menu, flagging cost/margin changes, matching subtotals, and ensuring both signatures are present.</p>`
}
];

const sections = isEs ? sectionsEs : sectionsEn;
const criticalPoints = isEs
? [
'1. Conteo físico: Nunca ingresar cantidades basándose en la factura.',
'2. Devoluciones: Identificar, marcar con cinta verde y entregar al repartidor antes de que se retire.',
'3. Costos: Reportar cualquier variación y no sacar a venta productos pendientes de autorización.',
'4. Precios de venta: Verificar siempre que el precio de venta sea superior al costo.',
'5. Subtotal: La factura y el sistema deben coincidir exactamente antes de finalizar Receiving.',
'6. Firmas: Toda factura debe llevar firma de recepción y firma de verificación.'
]
: [
'1. Physical Count: Never enter quantities from the invoice — count every item physically.',
'2. Returns: Mark with green tape and hand back to the driver before they leave.',
'3. Cost Spikes: Report any cost variation and hold product off shelves until approved.',
'4. Retail Price: Always confirm retail price is higher than unit cost.',
'5. Subtotal Match: Invoice subtotal and POS Receiving subtotal must match before finishing.',
'6. Two Signatures: Every invoice must have both a Receiving signature and a Verification signature.'
];

slot.innerHTML = `
<div class="levels-widget" style="margin-top:0; padding:14px 16px;">
<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
<div style="cursor:pointer; flex:1; min-width:220px;" onclick="toggleReceivingSopManual()">
<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
<span style="font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.07em; padding:2px 8px; border-radius:999px; background:var(--bg-layer-2); border:1px solid var(--card-border); color:var(--brand-teal);">SOP Manual · Cashier / Manager</span>
<span style="font-size:11px; color:var(--text-muted);">8 Sections</span>
</div>
<h3 style="font-size:15px; font-weight:800; color:var(--text-main); margin-top:4px;">
${isEs ? 'Recepción de Pedidos, Devoluciones y Verificación de Costos (Auphan POS)' : 'Receiving Orders, Returns & Cost Verification Guidelines (Auphan POS)'}
</h3>
</div>
<div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
<button type="button" onclick="setReceivingSopManualLang('es')" class="co-subtle-toggle-btn ${isEs ? 'active-chip' : ''}" style="padding:4px 9px; font-size:11px;">ES</button>
<button type="button" onclick="setReceivingSopManualLang('en')" class="co-subtle-toggle-btn ${!isEs ? 'active-chip' : ''}" style="padding:4px 9px; font-size:11px;">EN</button>
<button type="button" onclick="toggleReceivingSopManual()" class="sombreros-btn-outline-sm" style="padding:5px 11px; font-size:11.5px;">${_sopManualOpen ? 'Hide Guide ▴' : 'Read Manual ▾'}</button>
</div>
</div>
${_sopManualOpen ? `
<div style="margin-top:12px; padding-top:12px; border-top:1px solid var(--separator-color);">
<div style="padding:10px 13px; border-radius:10px; background:rgba(161,98,7,0.09); border:1px solid rgba(161,98,7,0.28); margin-bottom:12px;">
<div style="font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:0.06em; color:var(--amber-zone); margin-bottom:6px;">
${isEs ? '⚠ 6 Puntos Críticos que No se Deben Omitir' : '⚠ 6 Critical Rules Never to Skip'}
</div>
<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:4px 12px; font-size:12px; color:var(--text-main); line-height:1.45;">
${criticalPoints.map(pt => `<div>${pt}</div>`).join('')}
</div>
</div>
<div style="display:flex; flex-direction:column; gap:6px;">
${sections.map((sec, i) => `
<details ${i === 0 ? 'open' : ''} style="background:var(--bg-layer-2); border:1px solid var(--card-border); border-radius:10px; padding:9px 12px;">
<summary style="list-style:none; cursor:pointer; display:flex; justify-content:space-between; align-items:center; font-size:13px; font-weight:800; color:var(--text-main);">
<span>${sec.title}</span>
<span style="font-size:11px; color:var(--text-muted);">▾</span>
</summary>
<div style="margin-top:8px; padding-top:8px; border-top:1px solid var(--separator-color); font-size:12.5px; color:var(--text-secondary);">
${sec.body}
</div>
</details>
`).join('')}
</div>
</div>
` : ''}
</div>
`;
}

(function hookTrainingSopManualV277() {
if (typeof renderTrainingGuides === 'function' && !renderTrainingGuides._v277SopHooked) {
const _origRTG277 = renderTrainingGuides;
renderTrainingGuides = function() {
const res = _origRTG277.apply(this, arguments);
try { renderReceivingSopManualCard(); } catch (e) {}
return res;
};
renderTrainingGuides._v277SopHooked = true;
}
})();
