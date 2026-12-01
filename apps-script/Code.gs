/**
 * Mapping Small Joys: shared web map backend
 *
 * Paste this file into a standalone Apps Script project (script.google.com) and set
 * SHEET_ID below, or into Extensions > Apps Script in the sheet itself. Then deploy it
 * as a web app. See "Web map setup.md" in the repository.
 *
 * How the sheet maps onto the web map:
 *   - Each visible tab is a map layer (for example "Group A" ... "Group E", "Class").
 *     Tabs whose names start with _ or #, and hidden tabs, are ignored.
 *   - Each row is one feature (one small joy).
 *   - Row 1 holds the field names. That header row IS the attribute table schema:
 *     add, rename or delete a column and the web form changes to match.
 *   - Three system columns are added automatically: fid, geom_type, geometry.
 *     Don't edit the geometry column by hand.
 *   - Data validation on a column (Data > Data validation, applied to the column
 *     including row 2) becomes a form control:
 *       dropdown list -> drop-down menu
 *       checkbox      -> checkbox
 *       number rule   -> number box (with min/max if "between")
 */

// Optional: set a class code (for example 'joy2026'). When it's set, students must
// type it once before they can see or edit the map. Leave '' for no code.
const CLASS_CODE = '';

// Leave '' if this script is attached to the sheet (Extensions > Apps Script).
// If this is a standalone script (made at script.google.com so that students who can
// edit the sheet can't see or change the script), paste the sheet's ID here: the long
// code between /d/ and /edit in the sheet's address.
const SHEET_ID = '';

// Optional: only accept shapes inside this box, as [[south, west], [north, east]] in
// latitude/longitude. Use the same box as editBounds in the map's config.js.
// Leave as null to accept shapes anywhere.
const EDIT_BOUNDS = [[38.9310, -77.0965], [38.9490, -77.0780]];

const SYSTEM_FIELDS = ['fid', 'geom_type', 'geometry'];

/* ---------------- web endpoints ---------------- */

// Every open map asks for the data every few seconds. Reads are cached briefly and never
// take the lock, so a class full of browsers checking for edits doesn't hold up saves.
const CACHE_KEY = 'load';
const CACHE_SECONDS = 10;
const GEN_KEY = 'gen';

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (!checkCode_(p.code)) return json_({ ok: false, error: 'code' });
  try {
    const cache = CacheService.getScriptCache();
    const hit = cache.get(CACHE_KEY);
    if (hit) return text_(hit);
    const gen = cache.get(GEN_KEY);
    const out = JSON.stringify({ ok: true, layers: loadAll_() });
    // Only cache this copy if nobody saved while it was being read.
    if (out.length < 90000 && cache.get(GEN_KEY) === gen) cache.put(CACHE_KEY, out, CACHE_SECONDS);
    return text_(out);
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'Bad request' });
  }
  if (!checkCode_(body.code)) return json_({ ok: false, error: 'code' });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) {
    return json_({ ok: false, error: 'The map is busy with other saves. Please try again.' });
  }
  try {
    const sheet = layerSheet_(body.layer);
    if (!sheet) return json_({ ok: false, error: 'Layer not found: ' + body.layer });
    // Read the tab once; every write below works from this copy.
    let values = sheet.getDataRange().getValues();
    if (needsSetup_(values)) {
      ensureSystemColumns_(sheet);
      values = sheet.getDataRange().getValues();
    }
    const headers = values[0].map(function (h) { return String(h).trim(); });
    if (body.geometry && !insideBounds_(body.geometry)) {
      return json_({ ok: false, error: 'That shape goes outside the mapping area. Every part of it needs to be inside the box.' });
    }
    switch (body.action) {
      case 'add':
        return json_({ ok: true, feature: addFeature_(sheet, headers, values, body) });
      case 'update':
        return json_({ ok: true, feature: updateFeature_(sheet, headers, values, body) });
      case 'delete':
        sheet.deleteRow(findRow_(headers, values, body.fid));
        return json_({ ok: true });
      default:
        return json_({ ok: false, error: 'Unknown action' });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  } finally {
    SpreadsheetApp.flush();
    const cache = CacheService.getScriptCache();
    cache.put(GEN_KEY, String(Date.now()) + Math.random(), 21600);
    cache.remove(CACHE_KEY);
    lock.releaseLock();
  }
}

/* ---------------- sheet menu (for the instructor) ---------------- */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Small Joys map')
    .addItem('Set up this tab as a map layer', 'setUpActiveTab')
    .addToUi();
}

function setUpActiveTab() {
  const sheet = SpreadsheetApp.getActiveSheet();
  ensureSystemColumns_(sheet);
  SpreadsheetApp.getUi().alert(
    '"' + sheet.getName() + '" is ready. Add your field names in row 1 to the right of ' +
    'the grey system columns, then reload the web map.'
  );
}

/* ---------------- reading ---------------- */

function loadAll_() {
  return book_()
    .getSheets()
    .filter(isLayerSheet_)
    .map(function (sheet) {
      let values = sheet.getDataRange().getDisplayValues();
      if (needsSetup_(values)) {
        // A new tab, or rows typed in by hand without an fid: add the system columns once.
        const lock = LockService.getScriptLock();
        if (lock.tryLock(10000)) {
          try { ensureSystemColumns_(sheet); SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
          values = sheet.getDataRange().getDisplayValues();
        }
      }
      const headers = (values[0] || []).map(function (h) { return String(h).trim(); });
      const idx = indexOf_(headers);
      let rules = [];
      try { rules = sheet.getRange(2, 1, 1, headers.length || 1).getDataValidations()[0]; } catch (err) { /* sheet has only one row */ }
      const fields = [];
      headers.forEach(function (h, i) {
        if (h && SYSTEM_FIELDS.indexOf(h) === -1) fields.push(describeField_(rules[i], h, i + 1));
      });

      const rows = values.slice(1);
      const features = [];
      rows.forEach(function (r) {
        if (r.every(function (v) { return v === ''; })) return;
        const props = {};
        fields.forEach(function (f) { props[f.name] = r[f.col - 1]; });
        features.push({
          fid: Number(r[idx.fid]),
          geom_type: r[idx.geom_type] || 'none',
          geometry: parseGeometry_(r[idx.geometry]),
          props: props
        });
      });

      return {
        name: sheet.getName(),
        fields: fields.map(function (f) {
          const out = { name: f.name, type: f.type };
          if (f.options) out.options = f.options;
          if (f.min !== undefined) out.min = f.min;
          if (f.max !== undefined) out.max = f.max;
          return out;
        }),
        features: features
      };
    });
}

function needsSetup_(values) {
  const headers = (values[0] || []).map(function (h) { return String(h).trim(); });
  const idx = indexOf_(headers);
  if (idx.fid === -1 || idx.geom_type === -1 || idx.geometry === -1) return true;
  return values.slice(1).some(function (r) {
    return r[idx.fid] === '' && r.some(function (v) { return v !== ''; });
  });
}

function describeField_(rule, name, col) {
  const f = { name: name, col: col, type: 'text' };
  if (!rule) return f;

  const C = SpreadsheetApp.DataValidationCriteria;
  const type = rule.getCriteriaType();
  const args = rule.getCriteriaValues();

  if (type === C.VALUE_IN_LIST) {
    f.type = 'list';
    f.options = args[0].map(String);
  } else if (type === C.VALUE_IN_RANGE) {
    f.type = 'list';
    f.options = [].concat.apply([], args[0].getDisplayValues()).filter(function (v) { return v !== ''; });
  } else if (type === C.CHECKBOX) {
    f.type = 'checkbox';
  } else if (String(type).indexOf('NUMBER_') === 0) {
    f.type = 'number';
    if (type === C.NUMBER_BETWEEN) { f.min = args[0]; f.max = args[1]; }
    if (type === C.NUMBER_GREATER_THAN_OR_EQUAL_TO) f.min = args[0];
    if (type === C.NUMBER_LESS_THAN_OR_EQUAL_TO) f.max = args[0];
  } else if (String(type).indexOf('DATE_') === 0) {
    f.type = 'date';
  }
  return f;
}

/* ---------------- writing ---------------- */

function addFeature_(sheet, headers, values, body) {
  const fidCol = headers.indexOf('fid');
  let max = 0;
  values.slice(1).forEach(function (r) { const n = Number(r[fidCol]); if (n > max) max = n; });
  const fid = max + 1;
  const props = body.props || {};
  const geom = body.geometry || null;
  const row = headers.map(function (h) {
    if (h === 'fid') return fid;
    if (h === 'geom_type') return geom ? geom.type : 'none';
    if (h === 'geometry') return geom ? JSON.stringify(geom) : '';
    return Object.prototype.hasOwnProperty.call(props, h) ? cellValue_(props[h]) : '';
  });
  sheet.appendRow(row);
  return { fid: fid };
}

function updateFeature_(sheet, headers, values, body) {
  const rowNum = findRow_(headers, values, body.fid);
  const row = values[rowNum - 1].slice(0, headers.length);
  const idx = indexOf_(headers);
  if (Object.prototype.hasOwnProperty.call(body, 'geometry')) {
    const geom = body.geometry || null;
    row[idx.geom_type] = geom ? geom.type : 'none';
    row[idx.geometry] = geom ? JSON.stringify(geom) : '';
  }
  const props = body.props || {};
  Object.keys(props).forEach(function (k) {
    const c = headers.indexOf(k);
    if (c !== -1 && SYSTEM_FIELDS.indexOf(k) === -1) row[c] = cellValue_(props[k]);
  });
  sheet.getRange(rowNum, 1, 1, headers.length).setValues([row]);
  return { fid: Number(body.fid) };
}

/* ---------------- helpers ---------------- */

function ensureSystemColumns_(sheet) {
  const lastCol = sheet.getLastColumn();
  let headers = lastCol
    ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); })
    : [];

  const missing = SYSTEM_FIELDS.filter(function (f) { return headers.indexOf(f) === -1; });
  if (missing.length) {
    if (lastCol > 0) sheet.insertColumnsBefore(1, missing.length);
    sheet.getRange(1, 1, 1, missing.length)
      .setValues([missing])
      .setBackground('#eeeeee')
      .setFontColor('#777777');
    headers = missing.concat(headers);
  }

  // Give every non-empty row an fid (for example rows typed into the sheet before mapping).
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    const fidCol = headers.indexOf('fid') + 1;
    const data = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
    let max = 0;
    data.forEach(function (r) {
      const n = Number(r[fidCol - 1]);
      if (r[fidCol - 1] !== '' && n > max) max = n;
    });
    let changed = false;
    const fids = data.map(function (r) {
      const hasContent = r.some(function (v) { return v !== ''; });
      if (hasContent && r[fidCol - 1] === '') { changed = true; return [++max]; }
      return [r[fidCol - 1]];
    });
    if (changed) sheet.getRange(2, fidCol, fids.length, 1).setValues(fids);
  }
  return headers;
}

function findRow_(headers, values, fid) {
  const col = headers.indexOf('fid');
  for (let i = 1; i < values.length; i++) {
    if (values[i][col] !== '' && Number(values[i][col]) === Number(fid)) return i + 1;
  }
  throw new Error('Feature ' + fid + ' was not found. Someone may have deleted it.');
}

function indexOf_(headers) {
  return {
    fid: headers.indexOf('fid'),
    geom_type: headers.indexOf('geom_type'),
    geometry: headers.indexOf('geometry')
  };
}

function cellValue_(v) {
  if (typeof v === 'boolean' || typeof v === 'number') return v;
  const s = String(v == null ? '' : v);
  // Stop text that starts with "=" from being run as a spreadsheet formula.
  return s.charAt(0) === '=' ? "'" + s : s;
}

function parseGeometry_(s) {
  if (!s) return null;
  try {
    const g = JSON.parse(s);
    return g && g.type && g.coordinates ? g : null;
  } catch (err) {
    return null;
  }
}

function isLayerSheet_(sheet) {
  return !sheet.isSheetHidden() && !/^[_#]/.test(sheet.getName());
}

function layerSheet_(name) {
  const sheet = book_().getSheetByName(String(name || ''));
  return sheet && isLayerSheet_(sheet) ? sheet : null;
}

function checkCode_(code) {
  return !CLASS_CODE || String(code || '') === CLASS_CODE;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function book_() {
  return SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActive();
}

function text_(s) {
  return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.JSON);
}

function insideBounds_(geom) {
  if (!EDIT_BOUNDS) return true;
  const s = EDIT_BOUNDS[0][0], w = EDIT_BOUNDS[0][1], n = EDIT_BOUNDS[1][0], e = EDIT_BOUNDS[1][1];
  let ok = true;
  (function walk(c) {
    if (typeof c[0] === 'number') {
      if (!(c[1] >= s && c[1] <= n && c[0] >= w && c[0] <= e)) ok = false;
    } else c.forEach(walk);
  })(geom.coordinates || []);
  return ok;
}
