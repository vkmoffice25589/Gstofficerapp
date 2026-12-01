/* ===== Settings page ===== */

function fillSettingsForm(s) {
  document.getElementById('cfg-division').value = s.division || '';
  document.getElementById('cfg-circle').value = s.circle || '';
  document.getElementById('cfg-addr1').value = s.addr1 || '';
  document.getElementById('cfg-addr2').value = s.addr2 || '';
  document.getElementById('cfg-desig').value = s.desig || '';
  document.getElementById('cfg-city').value = s.city || '';
  document.getElementById('cfg-officer-name').value = s.officerName || '';
  document.getElementById('cfg-email').value = s.email || '';
  document.getElementById('cfg-copyto').value = s.copyTo || '';
}

function updateSettingsPreview(s) {
  var el = document.getElementById('settings-preview');
  if (!el) return;
  el.textContent =
    'Office of the ' + s.desig + ',\n' + s.circle + ',\n' + s.addr1 + '\n' + s.addr2 + '\nDated: DD-MM-YYYY\n\n' +
    '--- [ notice body ] ---\n\n' + s.desig + ',\n' + s.circle + ',\n' + s.city;
}

function updateSidebarOfficeCard(s) {
  var hc = document.getElementById('hdr-office-circle');
  var hdg = document.getElementById('hdr-desig');
  var hdv = document.getElementById('hdr-division');
  var hi = document.getElementById('hdr-avatar-initials');
  if (hc) hc.textContent = s.circle;
  if (hdg) hdg.textContent = s.desig;
  if (hdv) hdv.textContent = s.division;
  if (hi) hi.textContent = designationInitials(s.desig);
}

/* e.g. "Assistant Commissioner (ST),(FAC)" -> "AC" */
function designationInitials(desig) {
  var words = String(desig || '').replace(/[(),.]/g, ' ').trim().split(/\s+/).filter(Boolean);
  var initials = words.slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('');
  return initials || 'GO';
}

function saveSettings() {
  var s = {
    division: document.getElementById('cfg-division').value.trim() || defaultSettings.division,
    circle: document.getElementById('cfg-circle').value.trim() || defaultSettings.circle,
    addr1: document.getElementById('cfg-addr1').value.trim() || defaultSettings.addr1,
    addr2: document.getElementById('cfg-addr2').value.trim() || defaultSettings.addr2,
    desig: document.getElementById('cfg-desig').value.trim() || defaultSettings.desig,
    city: document.getElementById('cfg-city').value.trim() || defaultSettings.city,
    officerName: document.getElementById('cfg-officer-name').value.trim(),
    email: document.getElementById('cfg-email').value.trim(),
    copyTo: document.getElementById('cfg-copyto').value.trim()
  };
  var current = getSettings();   // the emblem is saved when uploaded, not from this form
  s.emblem = current.emblem; s.emblemW = current.emblemW; s.emblemH = current.emblemH;
  saveSettingsObject(s);
  var statusEl = document.getElementById('settings-status');
  statusEl.textContent = '✅ Saved!';
  setTimeout(function () { statusEl.textContent = ''; }, 2500);
  updateSettingsPreview(s);
  updateSidebarOfficeCard(s);
}

function loadDefaultSettings() {
  var s = Object.assign({}, defaultSettings);
  fillSettingsForm(s);
  updateSettingsPreview(s);
}

/* The DRC-16 emblem: scaled down, converted to JPEG and stored with the other
   settings in this browser only (so it is also part of Export Backup). Only
   the emblem keys are written, leaving unsaved form defaults untouched. */
function storeEmblem(dataUrl, w, h) {
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.settings)) || {}; } catch (e) { saved = {}; }
  saved.emblem = dataUrl; saved.emblemW = w; saved.emblemH = h;
  saveSettingsObject(saved);
  renderEmblemPreview();
}

function uploadEmblem(input) {
  var file = input.files && input.files[0];
  if (!file) return;
  var url = URL.createObjectURL(file), img = new Image();
  img.onload = function () {
    var scale = Math.min(1, 300 / img.width), canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
    var g = canvas.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    storeEmblem(canvas.toDataURL('image/jpeg', 0.92), canvas.width, canvas.height);
    showToast('✅ Emblem saved');
  };
  img.onerror = function () { URL.revokeObjectURL(url); showToast('❌ That file is not a picture'); };
  img.src = url;
  input.value = '';
}

function removeEmblem() { storeEmblem('', 0, 0); }

function renderEmblemPreview() {
  var img = document.getElementById('cfg-emblem-preview'), s = getSettings();
  if (!img) return;
  img.style.display = s.emblem ? 'block' : 'none';
  if (s.emblem) img.src = s.emblem;
}

function initSettingsPage() {
  var s = getSettings();
  renderEmblemPreview();
  fillSettingsForm(s);
  updateSettingsPreview(s);
}
