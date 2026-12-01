/* Mapping Small Joys: collaborative web map
 * Front end for GitHub Pages. Shared data lives in a Google Sheet behind an Apps Script
 * web app (see apps-script/Code.gs). Without a script URL it runs in demo mode.
 */
(function () {
  'use strict';

  const CFG = Object.assign(
    { scriptUrl: '', title: 'Mapping Small Joys', center: [38.9369, -77.0888], zoom: 17, pollSeconds: 15 },
    window.SMALL_JOYS_CONFIG || {}
  );
  const DEMO = !CFG.scriptUrl;
  const COLORS = ['#e8590c', '#1971c2', '#2f9e44', '#9c36b5', '#c2255c', '#0c8599', '#5f3dc4', '#946200'];

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  };

  let layers = [];                     // [{name, fields:[{name,type,options,min,max}], features:[{fid,geom_type,geometry,props}]}]
  let active = store.get('sj-layer');  // layer new shapes go to
  let showAll = false;
  let pending = null;                  // an edit in progress; pauses auto-refresh
  let selectedKey = null;
  let classCode = store.get('sj-code') || '';
  const shapeIndex = new Map();        // "layer|fid" -> Leaflet layer

  const key = (layerName, fid) => layerName + '|' + fid;
  const getLayer = (name) => layers.find((l) => l.name === name);
  const colorFor = (name) => {
    const i = layers.findIndex((l) => l.name === name);
    return COLORS[(i < 0 ? 0 : i) % COLORS.length];
  };
  const visibleLayers = () => (showAll ? layers : layers.filter((l) => l.name === active));

  /* ------------------------------------------------------------------ API */

  async function api(action, payload) {
    if (DEMO) return demoApi(action, payload || {});
    let res;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 45000);
    try {
      if (action === 'load') {
        res = await fetch(CFG.scriptUrl + '?action=load&code=' + encodeURIComponent(classCode), { signal: ctl.signal });
      } else {
        res = await fetch(CFG.scriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // avoids a CORS preflight
          body: JSON.stringify(Object.assign({ action, code: classCode }, payload)),
          signal: ctl.signal
        });
      }
    } catch (e) {
      throw new Error(e.name === 'AbortError'
        ? 'The sheet took too long to answer. Please try again.'
        : 'Could not reach the sheet. Check your internet connection.');
    } finally {
      clearTimeout(timer);
    }
    let data;
    try { data = await res.json(); } catch (e) {
      throw new Error('The sheet did not answer. Check the web app URL and that it is deployed for "Anyone".');
    }
    if (!data.ok) {
      const err = new Error(data.error === 'code' ? 'Class code needed' : data.error || 'Request failed');
      err.code = data.error;
      throw err;
    }
    return data;
  }

  /* ---- demo backend (localStorage), same shape as the Apps Script ---- */

  const DEMO_KEY = 'sj-demo-v1';
  let demoMemory = null;
  function demoData() {
    if (demoMemory) return demoMemory;
    try { demoMemory = JSON.parse(store.get(DEMO_KEY)); } catch (e) { demoMemory = null; }
    if (!demoMemory || !demoMemory.layers) demoMemory = demoSeed();
    return demoMemory;
  }
  function demoSave() { store.set(DEMO_KEY, JSON.stringify(demoMemory)); }
  const asCell = (v) => (typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v == null ? '' : v));

  function demoApi(action, p) {
    const d = demoData();
    const clone = (o) => JSON.parse(JSON.stringify(o));
    if (action === 'load') return Promise.resolve({ ok: true, layers: clone(d.layers) });
    const lay = d.layers.find((l) => l.name === p.layer);
    if (!lay) return Promise.reject(new Error('Layer not found: ' + p.layer));
    if (action === 'add') {
      const fid = lay.features.reduce((m, f) => Math.max(m, f.fid), 0) + 1;
      const props = {};
      lay.fields.forEach((f) => { props[f.name] = asCell((p.props || {})[f.name]); });
      lay.features.push({ fid, geom_type: p.geometry ? p.geometry.type : 'none', geometry: p.geometry || null, props });
      demoSave();
      return Promise.resolve({ ok: true, feature: { fid } });
    }
    const f = lay.features.find((x) => x.fid === p.fid);
    if (!f) return Promise.reject(new Error('Feature ' + p.fid + ' was not found.'));
    if (action === 'update') {
      if ('geometry' in p) { f.geometry = p.geometry || null; f.geom_type = p.geometry ? p.geometry.type : 'none'; }
      Object.keys(p.props || {}).forEach((k) => { if (k in f.props) f.props[k] = asCell(p.props[k]); });
    } else if (action === 'delete') {
      lay.features.splice(lay.features.indexOf(f), 1);
    }
    demoSave();
    return Promise.resolve({ ok: true });
  }

  function demoSeed() {
    const pt = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });
    return {
      layers: [
        {
          name: 'Group A',
          fields: [
            { name: 'joy_id', type: 'text' },
            { name: 'category', type: 'list', options: ['Nature', 'Food', 'Social', 'Quiet', 'Movement', 'Other'] },
            { name: 'intensity', type: 'number', min: 1, max: 5 },
            { name: 'time_of_day', type: 'list', options: ['Morning', 'Afternoon', 'Evening', 'Night', 'Any'] },
            { name: 'description', type: 'text' },
            { name: 'consent_share', type: 'checkbox' }
          ],
          features: [
            { fid: 1, geom_type: 'Point', geometry: pt(-77.08878, 38.93712),
              props: { joy_id: '1JB-A', category: 'Quiet', intensity: '4', time_of_day: 'Morning', description: 'Sun on the bench before anyone is up', consent_share: 'TRUE' } },
            { fid: 2, geom_type: 'LineString',
              geometry: { type: 'LineString', coordinates: [[-77.0903, 38.9381], [-77.0893, 38.9376], [-77.0884, 38.9374], [-77.0874, 38.9369]] },
              props: { joy_id: '2JB-A', category: 'Movement', intensity: '3', time_of_day: 'Any', description: 'The long way to class', consent_share: 'TRUE' } },
            { fid: 3, geom_type: 'none', geometry: null,
              props: { joy_id: '3JB-A', category: 'Other', intensity: '5', time_of_day: 'Evening', description: 'Hearing my roommate laugh through the wall', consent_share: 'FALSE' } }
          ]
        },
        {
          name: 'Group B',
          fields: [
            { name: 'name', type: 'text' },
            { name: 'senses', type: 'text' },
            { name: 'with_others', type: 'checkbox' },
            { name: 'notes', type: 'text' }
          ],
          features: [
            { fid: 1, geom_type: 'Polygon',
              geometry: { type: 'Polygon', coordinates: [[[-77.0898, 38.9366], [-77.0882, 38.9366], [-77.0882, 38.9359], [-77.0898, 38.9359], [-77.0898, 38.9366]]] },
              props: { name: 'The quad in spring', senses: 'sight, smell', with_others: 'TRUE', notes: 'Everyone is out on the grass' } },
            { fid: 2, geom_type: 'Point', geometry: pt(-77.08995, 38.93745),
              props: { name: 'Good coffee', senses: 'taste, smell', with_others: 'FALSE', notes: '' } }
          ]
        },
        { name: 'Class', fields: [{ name: 'joy_id', type: 'text' }, { name: 'category', type: 'text' }, { name: 'description', type: 'text' }], features: [] }
      ]
    };
  }

  /* ------------------------------------------------------------------ map */

  const map = L.map('map', { zoomControl: true, maxZoom: 20 }).setView(CFG.center, CFG.zoom);

  const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  const BASEMAPS = {
    streets: { label: 'Street map (OpenStreetMap)', url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', opts: { attribution: OSM_ATTR } },
    light: { label: 'Light gray (Esri)', url: ESRI + 'Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      opts: { attribution: 'Tiles &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors', maxNativeZoom: 16 } },
    imagery: { label: 'Aerial imagery', url: ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}',
      opts: { attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' } },
    topo: { label: 'Topographic (Esri)', url: ESRI + 'World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      opts: { attribution: 'Tiles &copy; Esri and contributors' } },
    none: { label: 'No basemap', url: null }
  };
  let basemapLayer = null;
  function setBasemap(id) {
    const b = BASEMAPS[id] || BASEMAPS.streets;
    if (basemapLayer) map.removeLayer(basemapLayer);
    basemapLayer = b.url
      ? L.tileLayer(b.url, Object.assign({ maxZoom: 20, maxNativeZoom: 19 }, b.opts)).addTo(map).bringToBack()
      : null;
    document.getElementById('map').classList.toggle('no-basemap', !b.url);
  }
  const startBasemap = BASEMAPS[CFG.basemap] ? CFG.basemap : 'streets';
  const basemapSelect = document.getElementById('basemapSelect');
  basemapSelect.innerHTML = Object.keys(BASEMAPS).map((id) =>
    `<option value="${id}"${id === startBasemap ? ' selected' : ''}>${BASEMAPS[id].label}</option>`).join('');
  basemapSelect.addEventListener('change', () => setBasemap(basemapSelect.value));
  setBasemap(startBasemap);

  L.control.scale({ imperial: true, metric: true }).addTo(map);

  /* ---- editing area: shapes must fall inside it ---- */

  const EDIT_AREA = CFG.editBounds ? L.latLngBounds(CFG.editBounds) : null;
  if (EDIT_AREA) {
    // Shade everything outside the area and outline its edge. Clicks pass through.
    const world = [[-90, -360], [90, -360], [90, 360], [-90, 360]];
    const b = EDIT_AREA;
    const hole = [b.getSouthWest(), b.getNorthWest(), b.getNorthEast(), b.getSouthEast()];
    L.polygon([world, hole], { stroke: false, fillColor: '#3b3a36', fillOpacity: 0.18, interactive: false }).addTo(map);
    L.rectangle(b, { fill: false, color: '#3b3a36', weight: 2, dashArray: '6 6', interactive: false }).addTo(map);
    map.setMaxBounds(b.pad(0.6));
    map.setMinZoom(Math.max(map.getMinZoom() || 0, map.getBoundsZoom(b.pad(0.6)) - 1));
  }

  function insideEditArea(geom) {
    if (!EDIT_AREA || !geom) return true;
    const pts = [];
    (function walk(c) { if (typeof c[0] === 'number') pts.push(c); else c.forEach(walk); })(geom.coordinates);
    return pts.every((c) => EDIT_AREA.contains([c[1], c[0]]));
  }

  const OUTSIDE_MSG = 'That shape goes outside the mapping area (the dashed box). Every part of it needs to be inside the box.';

  addScanOverlay(CFG.overlay);

  const shapes = L.featureGroup().addTo(map);

  map.pm.addControls({
    position: 'topleft',
    drawMarker: true, drawPolyline: true, drawPolygon: true,
    drawCircleMarker: false, drawRectangle: false, drawCircle: false, drawText: false,
    editMode: false, dragMode: false, cutPolygon: false, removalMode: false, rotateMode: false
  });
  map.pm.setGlobalOptions({ allowSelfIntersection: true, continueDrawing: false });

  const legend = L.control({ position: 'bottomright' });
  legend.onAdd = () => L.DomUtil.create('div', 'legend');
  legend.addTo(map);

  /* ---- scanned paper map to trace over ---- */

  function overlayBounds(o) {
    if (o.bounds) return L.latLngBounds(o.bounds);
    if (o.extent) {
      // Accepts QGIS's "xmin,ymin : xmax,ymax" text or a [xmin, ymin, xmax, ymax] array, in EPSG:3857 metres.
      const n = Array.isArray(o.extent) ? o.extent.map(Number) : (String(o.extent).match(/-?\d+(\.\d+)?/g) || []).map(Number);
      if (n.length !== 4) throw new Error('overlay.extent needs four numbers');
      const sw = L.Projection.SphericalMercator.unproject(L.point(Math.min(n[0], n[2]), Math.min(n[1], n[3])));
      const ne = L.Projection.SphericalMercator.unproject(L.point(Math.max(n[0], n[2]), Math.max(n[1], n[3])));
      return L.latLngBounds(sw, ne);
    }
    throw new Error('overlay needs extent or bounds');
  }

  function addScanOverlay(o) {
    if (!o || !(o.image || o.tiles)) return;
    const opacity = o.opacity == null ? 0.7 : o.opacity;
    let scan;
    try {
      scan = o.tiles
        ? L.tileLayer(o.tiles, { opacity, maxZoom: 22, maxNativeZoom: o.maxNativeZoom || 20 })
        : L.imageOverlay(o.image, overlayBounds(o), { opacity, interactive: false });
    } catch (err) {
      console.error('Scanned map overlay not shown:', err.message);
      return;
    }
    scan.addTo(map);
    scan.on('error tileerror', () => setStatus('Could not load the scanned map image (' + (o.image || o.tiles) + ')', true));

    const ctl = L.control({ position: 'topright' });
    ctl.onAdd = () => {
      const div = L.DomUtil.create('div', 'scan-control');
      div.innerHTML =
        `<label class="checkline"><input type="checkbox" checked> ${esc(o.name || 'Scanned map')}</label>
         <label class="slider">Transparency
           <input type="range" min="0" max="100" value="${Math.round((1 - opacity) * 100)}" aria-label="Scanned map transparency"></label>
         ${o.image ? '<button type="button">Zoom to scan</button>' : ''}`;
      L.DomEvent.disableClickPropagation(div);
      L.DomEvent.disableScrollPropagation(div);
      const box = div.querySelector('input[type=checkbox]');
      const range = div.querySelector('input[type=range]');
      box.onchange = () => { if (box.checked) scan.addTo(map); else map.removeLayer(scan); range.disabled = !box.checked; };
      range.oninput = () => scan.setOpacity(1 - range.value / 100);
      const zoomBtn = div.querySelector('button');
      if (zoomBtn) zoomBtn.onclick = () => map.fitBounds(scan.getBounds());
      return div;
    };
    ctl.addTo(map);
  }

  function dotIcon(color, selected) {
    const size = selected ? 20 : 16;
    return L.divIcon({
      className: '',
      html: `<div class="joy-dot" style="width:${size}px;height:${size}px;background:${color}"></div>`,
      iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2]
    });
  }

  function makeShape(geom, color) {
    if (geom.type === 'Point') {
      return L.marker([geom.coordinates[1], geom.coordinates[0]], { icon: dotIcon(color) });
    }
    const g = L.geoJSON(geom, { style: { color, weight: 4, opacity: 0.9, fillColor: color, fillOpacity: 0.25 } });
    return g.getLayers()[0] || null;
  }

  function renderMap() {
    shapes.clearLayers();
    shapeIndex.clear();
    visibleLayers().forEach((lay) => {
      const color = colorFor(lay.name);
      lay.features.forEach((f) => {
        if (!f.geometry) return;
        const shape = makeShape(f.geometry, color);
        if (!shape) return;
        shape.bindPopup(() => popupContent(lay, f), { maxWidth: 320, minWidth: 200 });
        shape.on('click', () => selectRow(key(lay.name, f.fid), false));
        shapes.addLayer(shape);
        shapeIndex.set(key(lay.name, f.fid), shape);
      });
    });
    map.pm.setPathOptions({ color: colorFor(active), fillColor: colorFor(active) });
    renderLegend();
  }

  function renderLegend() {
    const el = legend.getContainer();
    if (!showAll || layers.length === 0) { el.style.display = 'none'; return; }
    el.style.display = '';
    el.innerHTML = layers.map((l) =>
      `<div><span class="swatch" style="background:${colorFor(l.name)}"></span>${esc(l.name)} (${l.features.length})</div>`).join('');
  }

  function popupContent(lay, f) {
    const el = document.createElement('div');
    el.className = 'popup';
    const rows = lay.fields.map((fld) =>
      `<dt>${esc(fld.name)}</dt><dd>${f.props[fld.name] === '' || f.props[fld.name] == null ? '<span class="na">empty</span>' : esc(f.props[fld.name])}</dd>`).join('');
    el.innerHTML =
      `<h3>${esc(lay.name)} · fid ${esc(f.fid)}</h3>` +
      (rows ? `<dl>${rows}</dl>` : '<p class="hint">This layer has no attribute fields yet.</p>') +
      `<div class="actions">
         <button type="button" data-act="attrs">Edit attributes</button>
         <button type="button" data-act="shape">Edit shape</button>
         <button type="button" data-act="delete" class="danger">Delete</button>
       </div>`;
    el.querySelector('[data-act=attrs]').onclick = () => { map.closePopup(); editAttributes(lay.name, f.fid); };
    el.querySelector('[data-act=shape]').onclick = () => { map.closePopup(); editShape(lay.name, f.fid); };
    el.querySelector('[data-act=delete]').onclick = () => { map.closePopup(); deleteFeature(lay.name, f.fid); };
    return el;
  }

  /* --------------------------------------------------------------- panel */

  const panel = $('#panel');

  let noticeMsg = null;
  let noticeAt = 0;
  function showNotice(msg, keep) {
    if (!keep) { noticeMsg = msg; noticeAt = Date.now(); }
    panel.querySelectorAll('.notice').forEach((n) => n.remove());
    const div = document.createElement('div');
    div.className = 'notice';
    div.setAttribute('role', 'alert');
    div.textContent = msg;
    panel.prepend(div);
    if (!keep) setStatus(msg, true);
  }

  function showHelp() {
    const lay = getLayer(active);
    const unmapped = lay ? lay.features.filter((f) => !f.geometry).length : 0;
    panel.innerHTML = `
      <h2>Add a small joy</h2>
      ${layers.length > 1 ? `<div class="target"><span class="swatch" style="background:${colorFor(active)}"></span>
        <div>New joys go to <strong>${esc(active || 'no layer')}</strong><br>
        <span class="hint">Change this with the Layer menu above.</span></div></div>` : ''}
      <ol>
        <li>Pick a drawing tool on the left side of the map:
          <strong>marker</strong> (point), <strong>line</strong> or <strong>polygon</strong>.</li>
        <li>Click on the map to place it. For lines and polygons, click each corner, then click the last point again (or the first point) to finish.</li>
        <li>Fill in the attributes and save.</li>
      </ol>
      ${unmapped ? `<p class="hint" style="margin-top:14px">${unmapped} row${unmapped > 1 ? 's' : ''} on this layer ${unmapped > 1 ? 'have' : 'has'} no shape yet. Use <strong>Add shape</strong> in the attribute table to draw one.</p>` : ''}
      <p class="hint" style="margin-top:14px">Click any shape to see its attributes, edit it or delete it. The map checks for classmates' edits every ${CFG.pollSeconds} seconds.</p>`;
    // Keep a recent warning visible when the panel is redrawn by a background check.
    if (noticeMsg && Date.now() - noticeAt < 20000) showNotice(noticeMsg, true);
  }

  function inputFor(field, value, id) {
    const v = value == null ? '' : String(value);
    if (field.type === 'list') {
      const opts = (field.options || []).slice();
      if (v && opts.indexOf(v) === -1) opts.push(v);
      return `<select id="${id}"><option value=""></option>${opts.map((o) =>
        `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    }
    if (field.type === 'checkbox') {
      return `<label class="checkline"><input type="checkbox" id="${id}"${v.toUpperCase() === 'TRUE' ? ' checked' : ''}> yes</label>`;
    }
    if (field.type === 'number') {
      return `<input type="number" step="any" id="${id}" value="${esc(v)}"` +
        (field.min !== undefined ? ` min="${esc(field.min)}"` : '') +
        (field.max !== undefined ? ` max="${esc(field.max)}"` : '') + '>';
    }
    const ph = field.type === 'date' ? ' placeholder="YYYY-MM-DD"' : '';
    if (v.length > 60) return `<textarea id="${id}">${esc(v)}</textarea>`;
    return `<input type="text" id="${id}" value="${esc(v)}"${ph}>`;
  }

  function openForm({ title, layerName, values, save, note }) {
    const lay = getLayer(layerName);
    const fields = lay ? lay.fields : [];
    const fieldsHtml = fields.length
      ? fields.map((f, i) => {
          const range = f.type === 'number' && (f.min !== undefined || f.max !== undefined)
            ? ` <span class="hint">(${f.min !== undefined ? f.min : ''} to ${f.max !== undefined ? f.max : ''})</span>` : '';
          const lbl = f.type === 'checkbox' ? `<label>${esc(f.name)}</label>` : `<label for="fld${i}">${esc(f.name)}${range}</label>`;
          return `<div class="field">${lbl}${inputFor(f, values[f.name], 'fld' + i)}</div>`;
        }).join('')
      : `<p class="hint">"${esc(layerName)}" has no attribute fields yet. Add field names to row 1 of the
         "${esc(layerName)}" tab in the Google Sheet, then press Refresh. You can still save the shape now.</p>`;

    panel.innerHTML = `
      <form class="form" id="attrForm" novalidate>
        <h2>${esc(title)}</h2>
        <div class="target"><span class="swatch" style="background:${colorFor(layerName)}"></span><div>Layer: <strong>${esc(layerName)}</strong></div></div>
        ${note ? `<p class="hint">${note}</p>` : ''}
        ${fieldsHtml}
        <div class="actions">
          <button type="submit" class="primary">Save</button>
          <button type="button" id="cancelBtn">Cancel</button>
        </div>
      </form>`;
    const first = panel.querySelector('input, select, textarea');
    if (first) first.focus();

    $('#cancelBtn').onclick = () => { cancelPending(); };
    $('#attrForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const props = {};
      fields.forEach((f, i) => {
        const el = document.getElementById('fld' + i);
        props[f.name] = f.type === 'checkbox' ? el.checked : el.value.trim();
      });
      await runSave(() => save(props));
    };
  }

  async function runSave(fn) {
    panel.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    setStatus('Saving… (this can take a few seconds)');
    try {
      await fn();
      finishPending();
      // Show the change right away; classmates' edits arrive with the next check.
      renderMap();
      renderTable();
      showHelp();
      setStatus('Saved ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }));
      refresh(false);
    } catch (err) {
      setStatus('Could not save: ' + err.message, true);
      panel.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
  }

  // Send one edit to the sheet, then apply it to the local copy so it shows without a reload.
  let writeSeq = 0;
  async function commit(action, p) {
    // When many students save at once the sheet answers "busy"; wait a moment and retry.
    let res;
    for (let attempt = 1; ; attempt++) {
      try {
        res = await api(action, p);
        break;
      } catch (err) {
        if (!/busy/i.test(err.message) || attempt >= 4) throw err;
        setStatus('Lots of saves at once. Still trying…');
        await new Promise((r) => setTimeout(r, 1500 + Math.random() * 3000));
      }
    }
    writeSeq++;
    const lay = getLayer(p.layer);
    if (!lay) return res;
    if (action === 'add') {
      const props = {};
      lay.fields.forEach((f) => { props[f.name] = asCell((p.props || {})[f.name]); });
      lay.features.push({ fid: res.feature.fid, geom_type: p.geometry ? p.geometry.type : 'none', geometry: p.geometry || null, props });
      return res;
    }
    const f = lay.features.find((x) => x.fid === p.fid);
    if (!f) return res;
    if (action === 'delete') {
      lay.features.splice(lay.features.indexOf(f), 1);
    } else if (action === 'update') {
      if ('geometry' in p) { f.geometry = p.geometry || null; f.geom_type = p.geometry ? p.geometry.type : 'none'; }
      Object.keys(p.props || {}).forEach((k) => { if (k in f.props) f.props[k] = asCell(p.props[k]); });
    }
    return res;
  }

  /* ------------------------------------------------------- edit actions */

  map.on('pm:create', (e) => {
    const drawn = e.layer;
    const geometry = roundGeom(drawn.toGeoJSON().geometry);

    if (!insideEditArea(geometry)) {
      map.removeLayer(drawn);
      if (!(pending && pending.mode === 'place')) cancelPending();
      showNotice(OUTSIDE_MSG);
      return;
    }
    noticeMsg = null;

    if (pending && pending.mode === 'place') {
      const { layerName, fid } = pending;
      pending.drawn = drawn;
      map.pm.disableDraw();
      runSave(() => commit('update', { layer: layerName, fid, geometry }));
      return;
    }

    cancelPending();
    if (!active) { map.removeLayer(drawn); return; }
    pending = { mode: 'new', drawn };
    const label = { Point: 'point', LineString: 'line', Polygon: 'polygon' }[geometry.type] || 'shape';
    const target = active;
    openForm({
      title: 'New ' + label,
      layerName: target,
      values: {},
      save: (props) => commit('add', { layer: target, geometry, props })
    });
  });

  function findFeature(layerName, fid) {
    const lay = getLayer(layerName);
    return lay && lay.features.find((f) => f.fid === fid);
  }

  function editAttributes(layerName, fid) {
    const f = findFeature(layerName, fid);
    if (!f) return;
    cancelPending();
    pending = { mode: 'attrs' };
    openForm({
      title: 'Edit fid ' + fid,
      layerName,
      values: f.props,
      save: (props) => commit('update', { layer: layerName, fid, props })
    });
  }

  function editShape(layerName, fid) {
    const shape = shapeIndex.get(key(layerName, fid));
    if (!shape) return;
    cancelPending();
    pending = { mode: 'shape', shape };
    if (shape instanceof L.Marker) shape.dragging.enable();
    else shape.pm.enable({ allowSelfIntersection: true });

    panel.innerHTML = `
      <h2>Edit shape: ${esc(layerName)} · fid ${esc(fid)}</h2>
      <p>${shape instanceof L.Marker ? 'Drag the point to its new location.'
        : 'Drag the white corner handles to reshape it. Drag a faint midpoint handle to add a corner, and right-click a corner to remove it.'}</p>
      <div class="actions">
        <button type="button" class="primary" id="saveShape">Save shape</button>
        <button type="button" id="cancelBtn">Cancel</button>
      </div>`;
    $('#cancelBtn').onclick = () => cancelPending();
    $('#saveShape').onclick = () => {
      const geometry = roundGeom(shape.toGeoJSON().geometry);
      if (!insideEditArea(geometry)) { showNotice(OUTSIDE_MSG); return; }
      runSave(() => commit('update', { layer: layerName, fid, geometry }));
    };
  }

  function placeShape(layerName, fid) {
    cancelPending();
    pending = { mode: 'place', layerName, fid };
    panel.innerHTML = `
      <h2>Add a shape for fid ${esc(fid)}</h2>
      <div class="target"><span class="swatch" style="background:${colorFor(layerName)}"></span><div>Layer: <strong>${esc(layerName)}</strong></div></div>
      <p>Choose the marker, line or polygon tool on the left side of the map, then draw. The shape is saved to this row as soon as you finish drawing.</p>
      <div class="actions"><button type="button" id="cancelBtn">Cancel</button></div>`;
    $('#cancelBtn').onclick = () => cancelPending();
  }

  async function deleteFeature(layerName, fid) {
    if (!window.confirm(`Delete fid ${fid} from "${layerName}"?\n\nThis removes the row from the shared sheet for everyone.`)) return;
    cancelPending();
    pending = { mode: 'delete' };
    await runSave(() => commit('delete', { layer: layerName, fid }));
  }

  function finishPending() {
    if (pending && pending.drawn) map.removeLayer(pending.drawn);
    pending = null;
  }

  function cancelPending() {
    if (!pending) { showHelp(); return; }
    const wasShape = pending.mode === 'shape';
    if (pending.drawn) map.removeLayer(pending.drawn);
    map.pm.disableDraw();
    pending = null;
    if (wasShape) renderMap();
    showHelp();
  }

  /* --------------------------------------------------------------- table */

  function renderTable() {
    const vis = visibleLayers();
    const fieldNames = [];
    vis.forEach((l) => l.fields.forEach((f) => { if (fieldNames.indexOf(f.name) === -1) fieldNames.push(f.name); }));
    const count = vis.reduce((n, l) => n + l.features.length, 0);

    $('#tableTitle').textContent = showAll
      ? `Attribute table: all layers (${count} features, ${fieldNames.length} fields)`
      : `Attribute table: ${active || 'no layer'} (${count} features)`;

    const table = $('#attrTable');
    if (!vis.length) {
      table.innerHTML = `<tbody><tr><td class="empty">No layers yet. Add a tab to the Google Sheet for each group.</td></tr></tbody>`;
      return;
    }

    let head = '<tr><th class="sys">fid</th>' + (showAll ? '<th class="sys">layer</th>' : '') + '<th class="sys">geometry</th>' +
      fieldNames.map((n) => `<th>${esc(n)}</th>`).join('') + '</tr>';

    let body = '';
    vis.forEach((lay) => {
      const has = new Set(lay.fields.map((f) => f.name));
      lay.features.forEach((f) => {
        const k = key(lay.name, f.fid);
        const geomCell = f.geometry
          ? esc(f.geometry.type)
          : `<span class="na">none</span> <button type="button" data-place="${esc(k)}">Add shape</button>`;
        body += `<tr data-key="${esc(k)}"${k === selectedKey ? ' class="selected"' : ''}>` +
          `<td class="sys">${esc(f.fid)}</td>` +
          (showAll ? `<td class="sys"><span class="swatch" style="display:inline-block;vertical-align:-2px;background:${colorFor(lay.name)}"></span> ${esc(lay.name)}</td>` : '') +
          `<td class="sys">${geomCell}</td>` +
          fieldNames.map((n) => has.has(n)
            ? `<td title="${esc(f.props[n])}">${esc(f.props[n])}</td>`
            : `<td><span class="na" title="The ${esc(lay.name)} layer has no field called ${esc(n)}">n/a</span></td>`).join('') +
          '</tr>';
      });
    });
    if (!body) {
      body = `<tr><td class="empty" colspan="${fieldNames.length + 3}">No features yet. Draw one on the map.</td></tr>`;
    }
    table.innerHTML = `<thead>${head}</thead><tbody>${body}</tbody>`;
  }

  $('#attrTable').addEventListener('click', (e) => {
    const placeBtn = e.target.closest('[data-place]');
    if (placeBtn) {
      const [layerName, fid] = splitKey(placeBtn.getAttribute('data-place'));
      placeShape(layerName, fid);
      return;
    }
    const tr = e.target.closest('tr[data-key]');
    if (tr) selectRow(tr.getAttribute('data-key'), true);
  });

  function splitKey(k) {
    const i = k.lastIndexOf('|');
    return [k.slice(0, i), Number(k.slice(i + 1))];
  }

  function selectRow(k, zoom) {
    selectedKey = k;
    document.querySelectorAll('#attrTable tr.selected').forEach((r) => r.classList.remove('selected'));
    const tr = document.querySelector(`#attrTable tr[data-key="${CSS.escape(k)}"]`);
    if (tr) {
      tr.classList.add('selected');
      if (!zoom) tr.scrollIntoView({ block: 'nearest' });
    }
    const shape = shapeIndex.get(k);
    if (zoom && shape) {
      if (shape.getLatLng) map.setView(shape.getLatLng(), Math.max(map.getZoom(), 18));
      else map.fitBounds(shape.getBounds(), { maxZoom: 19, padding: [30, 30] });
      shape.openPopup();
    }
  }

  /* ------------------------------------------------------------- loading */

  function setStatus(msg, isError) {
    const el = $('#status');
    el.textContent = msg;
    el.classList.toggle('error', !!isError);
  }

  function renderLayerSelect() {
    const sel = $('#layerSelect');
    sel.innerHTML = layers.map((l) => `<option${l.name === active ? ' selected' : ''}>${esc(l.name)}</option>`).join('');
    sel.disabled = layers.length === 0;
    // With a single layer there is nothing to choose or compare, so hide those controls.
    const single = layers.length <= 1;
    sel.closest('label').hidden = single;
    $('#showAll').closest('label').hidden = single;
    if (single && showAll) { showAll = false; $('#showAll').checked = false; }
  }

  let loading = false;
  let rerun = false;
  async function refresh(force) {
    if (loading) { if (force) rerun = 'force'; return; }
    if (pending && !force) return;
    loading = true;
    const seq = writeSeq;
    if (force && !pending) setStatus('Syncing…');
    try {
      const data = await api('load');
      // If someone started drawing or editing while this request was in flight,
      // don't redraw underneath them; the next refresh will pick the changes up.
      if (pending && !force) return;
      // A save finished while this was loading, so this copy may be older than the screen.
      if (seq !== writeSeq) { if (!rerun) rerun = 'soft'; return; }
      layers = data.layers || [];
      if (!getLayer(active)) active = layers.length ? layers[0].name : null;
      renderLayerSelect();
      renderMap();
      renderTable();
      if (!pending) showHelp();
      setStatus('Synced ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }));
    } catch (err) {
      if (err.code === 'code') askForCode();
      setStatus(err.message, true);
    } finally {
      loading = false;
      if (rerun) { const f = rerun === 'force'; rerun = false; refresh(f); }
    }
  }

  function askForCode() {
    const dlg = $('#codeDialog');
    if (dlg.open) return;
    $('#codeInput').value = '';
    dlg.showModal();
  }
  $('#codeForm').addEventListener('submit', () => {
    classCode = $('#codeInput').value.trim();
    store.set('sj-code', classCode);
    setTimeout(() => refresh(true), 0);
  });

  /* ------------------------------------------------------------- export */

  function exportGeoJSON() {
    const vis = visibleLayers();
    const fc = { type: 'FeatureCollection', features: [] };
    vis.forEach((lay) => lay.features.forEach((f) => {
      fc.features.push({
        type: 'Feature',
        geometry: f.geometry || null,
        properties: Object.assign({ fid: f.fid, layer: lay.name }, f.props)
      });
    }));
    const name = showAll ? 'all_layers' : (active || 'layer');
    const blob = new Blob([JSON.stringify(fc, null, 2)], { type: 'application/geo+json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'small_joys_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '.geojson';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // 6 decimal places is about 10 cm on the ground, already far more precise than a sketch map.
  function roundGeom(g) {
    const r = (c) => (typeof c[0] === 'number' ? c.map((n) => Math.round(n * 1e6) / 1e6) : c.map(r));
    return { type: g.type, coordinates: r(g.coordinates) };
  }

  /* ------------------------------------------------------------- wiring */

  document.title = CFG.title;
  $('#appTitle').textContent = CFG.title;

  $('#layerSelect').addEventListener('change', (e) => {
    active = e.target.value;
    store.set('sj-layer', active);
    if (pending && pending.mode === 'shape') cancelPending();
    renderMap();
    renderTable();
    if (!pending) showHelp();
  });
  $('#showAll').addEventListener('change', (e) => {
    showAll = e.target.checked;
    if (pending && pending.mode === 'shape') cancelPending();
    renderMap();
    renderTable();
  });
  $('#refreshBtn').addEventListener('click', () => { if (!pending) refresh(true); });
  $('#exportBtn').addEventListener('click', exportGeoJSON);
  $('#toggleTable').addEventListener('click', (e) => {
    const wrap = $('#tableWrap');
    const collapsed = wrap.classList.toggle('collapsed');
    e.target.textContent = collapsed ? 'Show table' : 'Hide table';
    e.target.setAttribute('aria-expanded', String(!collapsed));
    setTimeout(() => map.invalidateSize(), 50);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pending && !$('#codeDialog').open) cancelPending();
  });

  if (DEMO) {
    const b = $('#banner');
    b.hidden = false;
    b.innerHTML = '<strong>Demo mode.</strong> No Google Sheet is connected, so your edits are saved only in this browser. ' +
      'See <em>Web map setup.md</em> to connect your class sheet. <button type="button" id="resetDemo">Reset demo data</button>';
    $('#resetDemo').onclick = () => {
      demoMemory = demoSeed();
      demoSave();
      cancelPending();
      refresh(true);
    };
  }

  refresh(true);
  setInterval(() => { if (!document.hidden) refresh(false); }, Math.max(5, CFG.pollSeconds) * 1000);
})();
