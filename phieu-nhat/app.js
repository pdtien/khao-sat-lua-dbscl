// Phiếu khảo sát lúa (Nhật): 40 điểm mẫu mã cố định CT01–CT20, TS01–TS20, khảo sát nhiều đợt.
// Điểm và ranh thửa: data/diem_mau.js. Xuất Excel đúng mẫu: phieu_excel.js. Đổi ngày âm/dương: ../an-giang/am_lich.js.
(() => {
  'use strict';
  const DB_NAME = 'KSL_PhieuNhat';
  const GAS_URL = 'https://script.google.com/macros/s/AKfycbxm1wvub6wh1WH3Mg3-dqgBsOHWOsrdcNu8fNjvha2-2vfcTZqClMVUy6e-U730KV666w/exec';
  const PLOTS = window.DIEM_MAU;
  const PLOT_BY_ID = new Map(PLOTS.map(p => [p.id, p]));
  const TOTAL = PLOTS.length, ROUNDS = 12;
  const DIRECTIONS = ['Bắc – Nam', 'Đông – Tây', 'Đông Bắc – Tây Nam', 'Tây Bắc – Đông Nam'];
  const VARIETIES = ['OM18', 'OM5451', 'OM380', 'Đài Thơm 8', 'ST25', 'ST24', 'IR50404', 'Jasmine 85', 'Chưa biết'];
  const WEATHER = ['nắng', 'âm u', 'mưa', 'gió'];
  const PHOTOS = ['Toàn cảnh', 'Bề mặt 1', 'Bề mặt 2'];
  const PHOTO_FILES = ['ToanCanh', 'BeMat1', 'BeMat2'];
  // Ô số: [khóa, tên, nhỏ nhất, lớn nhất]. Mức nước được âm vì ruộng rút nước đo dưới mặt đất.
  const NUMS = [['cao', 'Chiều cao cây', 0, 200], ['nuoc', 'Mức nước', -100, 100], ['hang', 'Khoảng cách hàng', 0, 200], ['ranh', 'Khoảng cách rãnh', 0, 1000], ['nhiet', 'Nhiệt độ', 10, 50]];

  const state = {
    db: null, recs: new Map(), form: null, dirty: false, uploading: false,
    names: JSON.parse(localStorage.getItem('ksl_nhat_names') || 'null') || [localStorage.getItem('ksl2_surveyor')].filter(Boolean),
    dot: Number(localStorage.getItem('ksl_nhat_dot')) || 1,
    gps: null, map: null, layer: null, user: null, filter: 'todo',
    mini: null, miniLayer: null, miniUser: null
  };

  // ---------- TIỆN ÍCH ----------
  const $ = (id) => document.getElementById(id);
  const all = (sel) => Array.from(document.querySelectorAll(sel));
  const pad = (n) => String(n).padStart(2, '0');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dmy = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  const fmtNow = () => { const d = new Date(); return `${dmy(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fileStamp = () => { const d = new Date(); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`; };
  const code = (r) => r.ma;
  const records = () => Array.from(state.recs.values()).filter(r => r.dot === state.dot).sort((a, b) => a.ma < b.ma ? -1 : 1);
  const recOf = (ma, dot = state.dot) => state.recs.get(`${dot}_${ma}`);
  // "12,5" hay "12.5" đều được; trống trả về '', sai trả về null
  function num(s) {
    const t = String(s ?? '').trim().replace(',', '.');
    return t === '' ? '' : /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
  }
  // Chỉ nhận ngày có thật: 31/2/2026 trả về null
  function parseDMY(s) {
    const m = String(s || '').trim().match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})(?:\s+\d{1,2}:\d{2})?$/);
    if (!m) return null;
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const d = new Date(y, Number(m[2]) - 1, Number(m[1]));
    return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[1]) ? d : null;
  }
  function lunarOf(d) {
    const [ld, lm, ly, leap] = LunarVN.solar2Lunar(d.getDate(), d.getMonth() + 1, d.getFullYear());
    return { text: `${pad(ld)}/${pad(lm)}/${ly}`, leap: !!leap };
  }
  function lunarText(s) {
    const d = parseDMY(s);
    if (!d) return '';
    const l = lunarOf(d);
    return l.text + (l.leap ? ' (nhuận)' : '');
  }
  function daysAfterSowing(r) {
    const a = parseDMY(r.ngaySa), b = parseDMY(r.time);
    return a && b ? Math.round((b - a) / 86400000) : '';
  }
  function dist(a, b) {
    const k = Math.PI / 180;
    const h = Math.sin((b.lat - a.lat) * k / 2) ** 2 + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin((b.lon - a.lon) * k / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  const fmtDist = (m) => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
  const navUrl = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=two-wheeler`;
  const plotOf = (r) => PLOT_BY_ID.get(r.ma);
  // gps: kết quả đo gốc; pos: vị trí đã chốt (GPS, hoặc ghim đã dời)
  const pinOf = (r) => r.pos || null;
  const moved = (r) => r.gps && r.pos ? Math.round(dist(r.gps, r.pos)) : 0;
  // Vị trí chính thức của một điểm: GPS đã chốt ở đợt gần nhất; chưa đi lần nào thì là điểm mẫu trên bản đồ
  function site(p) {
    const r = Array.from(state.recs.values()).filter(x => x.ma === p.id && x.pos).sort((a, b) => b.dot - a.dot)[0];
    return r ? { lat: r.pos.lat, lon: r.pos.lon, dot: r.dot } : { lat: p.lat, lon: p.lon, dot: 0 };
  }
  function position(r) {
    const pin = pinOf(r);
    if (pin) return { lat: pin.lat, lon: pin.lon, src: !r.gps ? 'Chọn trên bản đồ' : moved(r) ? 'GPS, đã dời' : 'GPS' };
    const s = site(plotOf(r));
    return { lat: s.lat, lon: s.lon, src: s.dot ? `GPS đã chốt Đợt ${s.dot}` : 'Điểm mẫu' };
  }
  function inPlot(p, pos) {
    let inside = false;
    p.ring.forEach(([x1, y1], i) => {
      const [x2, y2] = p.ring[i ? i - 1 : p.ring.length - 1];
      if ((y1 > pos.lat) !== (y2 > pos.lat) && pos.lon < (x2 - x1) * (pos.lat - y1) / (y2 - y1) + x1) inside = !inside;
    });
    return inside;
  }
  function surveyorCode(name) {
    const parts = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
      .replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'KS';
    const last = parts.pop();
    return (last[0].toUpperCase() + last.slice(1) + parts.map(p => p[0].toUpperCase()).join('')).slice(0, 14);
  }
  function toast(msg, type = 'ok', ms = 3500) {
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'ok' ? '' : ' ' + type);
    el.textContent = msg;
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), ms);
  }
  function modal(title, html, buttons) {
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = html;
    $('modalBtns').innerHTML = '';
    buttons.forEach(b => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'btn ' + (b.cls || 'btn-yellow');
      el.textContent = b.label;
      el.onclick = () => { $('modal').classList.remove('open'); if (b.onClick) b.onClick(); };
      $('modalBtns').appendChild(el);
    });
    $('modal').classList.add('open');
  }
  const ask = (title, html, ok, cancel = 'Thôi') => new Promise(res => modal(title, html, [
    { label: cancel, cls: 'btn-outline', onClick: () => res(false) },
    { label: ok, onClick: () => res(true) }
  ]));

  // ---------- BỘ NHỚ MÁY: rec = phiếu đã lưu, draft = phiếu đang nhập dở ----------
  function dbOpen() {
    return new Promise((res, rej) => {
      const q = indexedDB.open(DB_NAME, 1);
      q.onupgradeneeded = () => {
        q.result.createObjectStore('rec', { keyPath: 'id' });
        q.result.createObjectStore('draft');
      };
      q.onsuccess = () => { state.db = q.result; res(); };
      q.onerror = () => rej(q.error);
    });
  }
  function db(store, method, ...args) {
    return new Promise((res, rej) => {
      const tx = state.db.transaction(store, method.startsWith('get') ? 'readonly' : 'readwrite');
      const q = tx.objectStore(store)[method](...args);
      tx.oncomplete = () => res(q.result);
      tx.onerror = tx.onabort = () => rej(tx.error || q.error);
    });
  }
  let draftTimer = null;
  function saveDraft() {
    clearTimeout(draftTimer);
    if (state.form && state.dirty) return db('draft', 'put', state.form, 'cur').then(() => true, () => { toast('Không ghi được bản nháp, bộ nhớ máy có thể đã đầy', 'error'); return false; });
  }
  function setDirty() {
    state.dirty = true;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraft, 400);
  }
  function clearDraft() {
    clearTimeout(draftTimer);
    state.dirty = false;
    return db('draft', 'delete', 'cur');
  }

  // ---------- BẢN ĐỒ ----------
  function leafletButton(map, text, title, onClick) {
    const C = L.Control.extend({
      options: { position: 'topleft' },
      onAdd() {
        const wrap = L.DomUtil.create('div', 'leaflet-bar');
        const a = L.DomUtil.create('a', 'map-fs-btn', wrap);
        a.href = '#'; a.textContent = text; a.title = title;
        L.DomEvent.disableClickPropagation(wrap);
        L.DomEvent.on(a, 'click', e => { L.DomEvent.preventDefault(e); onClick(a); });
        return wrap;
      }
    });
    map.addControl(new C());
  }
  // Nền vệ tinh, nút toàn màn hình, nút vị trí: dùng chung cho bản đồ chính và bản đồ trong phiếu
  function createMap(id) {
    const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
    const map = L.map(id, {
      maxZoom: 21,
      layers: [
        L.tileLayer(esri + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 18, maxZoom: 21, attribution: 'Tiles &copy; Esri' }),
        L.tileLayer(esri + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 18, maxZoom: 21 })
      ]
    });
    const box = map.getContainer();
    leafletButton(map, '⛶', 'Phóng toàn màn hình', a => {
      const on = box.classList.toggle('map-fullscreen');
      a.textContent = on ? '✕' : '⛶';
      setTimeout(() => map.invalidateSize(), 60);
    });
    leafletButton(map, '📍', 'Vị trí của tôi', () => locateMe(() => map.setView([state.gps.lat, state.gps.lon], 16)));
    map.on('zoomend', () => box.classList.toggle('zoom-far', map.getZoom() < 14));
    return map;
  }
  const ringOf = (p) => p.ring.map(([x, y]) => [y, x]);
  function initMap() {
    state.map = createMap('map');
    state.layer = L.layerGroup().addTo(state.map);
    state.map.fitBounds(L.latLngBounds(PLOTS.flatMap(ringOf)), { padding: [20, 20] });
    $('map').classList.toggle('zoom-far', state.map.getZoom() < 14);
  }
  const label = (cls) => ({ permanent: true, direction: 'top', offset: [0, -6], className: 'plot-lbl ' + cls });
  const plotColor = (ma) => { const r = recOf(ma); return !r ? '#ea580c' : isSynced(r) ? '#22c55e' : '#0284c7'; };
  function drawPoints() {
    state.layer.clearLayers();
    PLOTS.forEach(p => {
      const color = plotColor(p.id), s = site(p), open = () => plotMenu(p);
      L.polygon(ringOf(p), { color, weight: 2.5, fillOpacity: 0.25 }).on('click', open).addTo(state.layer);
      L.circleMarker([s.lat, s.lon], { radius: 8, color: s.dot ? '#facc15' : '#fff', weight: 2, fillColor: color, fillOpacity: 1 })
        .bindTooltip(p.id, label('plan-lbl')).on('click', open).addTo(state.layer);
    });
  }
  // Bản đồ trong phiếu: ranh thửa đang làm (vàng), thửa khác (mờ), điểm mẫu (cam), ghim vị trí
  function drawMini() {
    if (!state.mini) return;
    const f = state.form, p = plotOf(f), s = site(p);
    state.miniLayer.clearLayers();
    PLOTS.forEach(q => L.polygon(ringOf(q), q === p ? { color: '#facc15', weight: 3, fillOpacity: 0.12, interactive: false }
      : { color: '#fff', weight: 1.5, opacity: 0.7, fillOpacity: 0, interactive: false }).addTo(state.miniLayer));
    L.circleMarker([s.lat, s.lon], { radius: 7, color: '#fff', weight: 2, fillColor: '#ea580c', fillOpacity: 1, interactive: false })
      .bindTooltip(s.dot ? `${p.id} Đợt ${s.dot}` : f.pos ? 'Điểm mẫu' : p.id, label('plan-lbl')).addTo(state.miniLayer);
    if (f.gps) L.circle([f.gps.lat, f.gps.lon], { radius: f.gps.acc, color: '#facc15', weight: 1, fillOpacity: 0.2, interactive: false }).addTo(state.miniLayer);
    if (f.pos) {
      const icon = L.divIcon({ className: 'pin' + (f.locked ? ' pin-locked' : ''), iconSize: [28, 28], iconAnchor: [14, 14] });
      L.marker([f.pos.lat, f.pos.lon], { icon, draggable: !f.locked, autoPan: true, zIndexOffset: 1000 })
        .bindTooltip((f.locked ? '🔒 ' : '') + code(f), { ...label('cur-lbl'), offset: [0, -14] })
        .on('dragend', e => setPos(e.target.getLatLng())).addTo(state.miniLayer);
    }
  }
  function fitMini() {
    const f = state.form, pts = ringOf(plotOf(f));
    if (f.pos) pts.push([f.pos.lat, f.pos.lon]);
    state.mini.fitBounds(L.latLngBounds(pts), { padding: [25, 25], maxZoom: 18 });
    $('miniMap').classList.toggle('zoom-far', state.mini.getZoom() < 14);
  }
  // Gọi sau khi tab Phiếu đã hiện, vì Leaflet cần biết kích thước khung
  function showMini() {
    if (!state.mini) {
      state.mini = createMap('miniMap');
      state.miniLayer = L.layerGroup().addTo(state.mini);
      state.mini.on('click', e => {
        if (state.form.locked) toast(`Vị trí ${code(state.form)} đã chốt. Bấm "Mở khóa" nếu muốn dời.`, 'warn');
        else setPos(e.latlng);
      });
    }
    state.mini.invalidateSize();
    fitMini();
    drawMini();
    if (state.gps) drawUser();
  }
  function exitFullscreen() {
    all('.map-fullscreen').forEach(box => {
      box.classList.remove('map-fullscreen');
      Array.from(box.querySelectorAll('.map-fs-btn')).find(a => a.textContent === '✕').textContent = '⛶';
    });
  }
  function plotMenu(p) {
    exitFullscreen();
    const r = recOf(p.id), s = site(p);
    const away = state.gps ? `<p>Cách bạn ${fmtDist(dist(state.gps, s))}</p>` : '';
    modal(`Điểm ${p.id}`, `<p class="muted">Thửa ${String(p.ha).replace('.', ',')} ha • ${s.lat.toFixed(6)}, ${s.lon.toFixed(6)}<br>${s.dot ? `📌 GPS đã chốt Đợt ${s.dot}` : 'Điểm mẫu, chưa đo GPS tại ruộng'}</p>${away}
      <p>Đợt ${state.dot}: ${r ? `đã khảo sát ${esc(r.time)}` : 'chưa khảo sát'}</p>`, [
      { label: 'Đóng', cls: 'btn-outline' },
      { label: '🛵 Chỉ đường', cls: 'btn-blue', onClick: () => window.open(navUrl(s), '_blank', 'noopener') },
      { label: r ? '✏️ Mở phiếu' : '➕ Khảo sát', onClick: () => openPlot(p.id) }
    ]);
  }
  function drawUser() {
    const circle = (map) => L.circle([state.gps.lat, state.gps.lon], { radius: Math.max(4, state.gps.acc), color: '#38bdf8', fillOpacity: 0.25, weight: 2, interactive: false }).addTo(map);
    if (state.user) state.user.remove();
    state.user = circle(state.map);
    if (!state.mini) return;
    if (state.miniUser) state.miniUser.remove();
    state.miniUser = circle(state.mini);
  }
  function locateMe(then) {
    if (!navigator.geolocation) { toast('Máy không hỗ trợ GPS', 'error'); return; }
    toast('🛰️ Đang lấy vị trí...');
    navigator.geolocation.getCurrentPosition(pos => {
      state.gps = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: Math.round(pos.coords.accuracy) };
      drawUser();
      then();
    }, () => toast('Không lấy được vị trí. Hãy bật GPS và cho phép quyền Vị trí.', 'warn', 5000), { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
  }

  // ---------- TAB, TIẾN ĐỘ, DANH SÁCH ----------
  function switchTab(id) {
    all('.tab').forEach(t => t.classList.toggle('active', t.id === id));
    all('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
    if (id === 'tab-map') setTimeout(() => state.map.invalidateSize(), 50);
    if (id === 'tab-form' && state.mini) setTimeout(() => state.mini.invalidateSize(), 50);
    window.scrollTo({ top: 0 });
  }
  function refresh() {
    const n = records().length;
    $('progressBar').style.width = `${(n / TOTAL) * 100}%`;
    $('progressText').textContent = `${n}/${TOTAL} điểm`;
    $('dotSel').value = state.dot;
    all('.js-dot').forEach(el => { el.textContent = state.dot; });
    $('surveyorLabel').textContent = state.names.length ? state.names[0] + (state.names.length > 1 ? ` +${state.names.length - 1}` : '') : 'Nhập tên';
    drawPoints();
    renderList();
    renderSummary();
  }
  function setDot(n) {
    state.dot = n;
    localStorage.setItem('ksl_nhat_dot', n);
    if (state.form && !state.dirty) closeForm();
    refresh();
    toast(`Đang làm Đợt ${n}: ${records().length}/${TOTAL} điểm`);
  }
  function renderList() {
    const items = PLOTS.map(p => ({ p, r: recOf(p.id), d: state.gps ? dist(state.gps, site(p)) : null }))
      .filter(({ r }) => state.filter === 'done' ? r : !r);
    if (state.filter === 'near' && state.gps) items.sort((a, b) => a.d - b.d);
    $('list').innerHTML = items.map(({ p, r, d }) => `<div class="card plot-item">
      <div class="pi-main">
        <div><span class="pi-ma">${p.id}</span> ${r ? `<span class="badge ${isSynced(r) ? 'b-nd' : 'b-done'}">${isSynced(r) ? '☁️ Đã nộp' : 'Chưa nộp'}</span>` : d != null ? `<span class="muted small">${fmtDist(d)}</span>` : ''}</div>
        ${r ? `<div class="small muted">${esc(r.time)} • cao ${esc(r.cao || '?')} cm • nước ${esc(r.nuoc || '?')} cm • ${esc(r.giong || 'chưa ghi giống')}</div>` : ''}
        ${r && missing(r).length ? `<div class="pi-why">Còn thiếu: ${missing(r).join(', ')}</div>` : ''}
      </div>
      ${r ? '' : `<a class="btn btn-blue" target="_blank" rel="noopener" href="${navUrl(site(p))}" aria-label="Chỉ đường tới ${p.id}">🛵</a>`}
      <button type="button" class="btn btn-yellow" data-open="${p.id}">${r ? 'Mở' : 'Khảo sát'}</button>
    </div>`).join('') || `<div class="card muted">${state.filter === 'done' ? 'Đợt này chưa có phiếu nào.' : 'Đã đi hết các điểm của đợt này.'}</div>`;
    $('list').querySelectorAll('[data-open]').forEach(b => { b.onclick = () => openPlot(b.dataset.open); });
  }

  // ---------- PHIẾU ----------
  async function canLeave() {
    if (!state.dirty) return true;
    return ask('Phiếu chưa lưu', `<p>Phiếu <b>${code(state.form)}</b> (Đợt ${state.form.dot}) chưa lưu. Bỏ các thay đổi?</p>`, 'Bỏ thay đổi', 'Ở lại');
  }
  async function openPlot(ma) {
    const id = `${state.dot}_${ma}`;
    if (state.form && state.form.id === id) { switchTab('tab-form'); return; }
    if (!(await canLeave())) { switchTab('tab-form'); return; }
    if (!state.names.length) await promptSurveyor();
    await clearDraft();
    const saved = state.recs.get(id);
    openForm(saved ? structuredClone(saved) : {
      id, ma, dot: state.dot, time: fmtNow(), gps: null, pos: null, locked: false,
      cao: '', nuoc: '', cay: '', hang: '', ranh: '', huong: '', ngaySa: '', giong: '', troi: [], nhiet: '', ghiChu: '',
      photos: [null, null, null], names: [], savedAt: null, syncedAt: null
    });
  }
  function openForm(form) {
    stopGps();
    state.form = form;
    renderForm();
    switchTab('tab-form');
    showMini();
  }
  function closeForm() {
    stopGps();
    state.form = null;
    $('formWrap').hidden = true;
    $('formEmpty').hidden = false;
  }
  const mark = (sel, v) => all(sel + ' .chip').forEach(b => b.classList.toggle('selected', b.dataset.v === String(v)));
  function renderGps() {
    const f = state.form, g = f.gps, el = $('gpsStatus'), p = plotOf(f), info = [];
    if (!sess) $('btnGps').textContent = g ? '📍 ĐO LẠI GPS' : '📍 ĐỊNH VỊ GPS TẠI ĐÂY';
    if (g) info.push(`GPS sai số ±${g.acc} m`);
    if (g && moved(f)) info.push(`đã dời ${fmtDist(moved(f))}`);
    if (f.pos && !g) info.push('chọn trên bản đồ, chưa đo GPS');
    if (f.pos) info.push(inPlot(p, f.pos) ? 'trong thửa' : `ngoài thửa, cách điểm mẫu ${fmtDist(dist(f.pos, p))}`);
    el.className = 'gps-status' + (f.locked ? ' gps-in' : '');
    el.textContent = !f.pos ? site(p).dot ? `Đang dùng GPS đã chốt Đợt ${site(p).dot}. Chỉ đo lại nếu cần.` : 'Chưa đo vị trí. Đứng tại ruộng rồi bấm nút dưới đây.'
      : `${f.locked ? '🔒 Đã chốt' : '🔓 Chưa chốt'} ${code(f)} • ${info.join(' • ')}`;
    $('fX').value = f.pos ? f.pos.lon.toFixed(6) : '';
    $('fY').value = f.pos ? f.pos.lat.toFixed(6) : '';
    $('fX').readOnly = $('fY').readOnly = f.locked;
    $('btnLock').textContent = f.locked ? `🔓 Mở khóa, dời vị trí ${code(f)}` : `📌 CHỐT VỊ TRÍ ${code(f)}`;
    $('btnLock').className = 'btn btn-block ' + (f.locked ? 'btn-outline' : 'btn-yellow');
    drawMini();
  }
  // Dời ghim: kéo, chạm bản đồ hoặc sửa X, Y. Kết quả đo GPS gốc vẫn giữ để biết đã dời bao xa.
  function setPos(ll) {
    stopGps();
    state.form.pos = { lat: +ll.lat.toFixed(7), lon: +(ll.lng ?? ll.lon).toFixed(7) };
    renderGps();
    setDirty();
  }
  function coordTyped() {
    const f = state.form, x = $('fX').value, y = $('fY').value;
    if (!x && !y) { f.pos = null; renderGps(); setDirty(); return; }
    if (!x || !y) return;
    if (x < 104 || x > 107 || y < 8 || y > 12) { toast('X khoảng 105, Y khoảng 10. Kiểm tra lại tọa độ.', 'warn', 5000); renderGps(); return; }
    setPos({ lat: Number(y), lon: Number(x) });
    fitMini();
  }
  function toggleLock() {
    const f = state.form;
    if (sess) { toast('Đang đo GPS, chờ xong hoặc bấm Dừng đo', 'warn'); return; }
    if (!f.pos) { toast('Chưa có vị trí: bấm Định vị GPS hoặc chạm vào ruộng trên bản đồ', 'warn'); return; }
    f.locked = !f.locked;
    renderGps();
    setDirty();
    saveDraft();
    toast(f.locked ? `🔒 Đã chốt vị trí ${code(f)}` : 'Đã mở khóa: kéo ghim hoặc chạm bản đồ để dời');
  }
  function renderSowInfo() {
    const f = state.form, d = parseDMY(f.ngaySa), el = $('saInfo');
    if (!f.ngaySa) { el.textContent = ''; return; }
    if (!d) { el.innerHTML = '<span class="conf-lo">Ngày dương chưa đúng, nhập dạng 14/3/2026</span>'; return; }
    const n = daysAfterSowing(f);
    const when = n === '' ? '' : n < 0 ? ' • <span class="conf-lo">sau ngày khảo sát!</span>' : ` • ${n} ngày sau sạ`;
    el.innerHTML = `Dương <b>${dmy(d)}</b> = Âm <b>${lunarText(f.ngaySa)}</b>${when}`;
  }
  // Ngày dương là số liệu gốc; `from` là ô đang gõ nên không ghi đè ô đó
  function setSolar(text, from) {
    const f = state.form, d = parseDMY(text);
    f.ngaySa = d ? dmy(d) : text.trim();
    if (from !== 'solar') $('fSa').value = f.ngaySa;
    if (from !== 'lunar') {
      const l = d && lunarOf(d);
      $('fAm').value = l ? l.text : '';
      $('fLeap').checked = !!(l && l.leap);
    }
    $('fSaPick').value = d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : '';
    renderSowInfo();
  }
  function lunarChanged() {
    const txt = $('fAm').value.trim();
    const res = txt ? lunarInputToSolarStr(txt, $('fLeap').checked, parseDMY(state.form.time) || new Date()) : { value: '' };
    setSolar(res.value || '', 'lunar');
    if (res.error) $('saInfo').innerHTML = `<span class="conf-lo">${esc(res.error)}</span>`;
    setDirty();
  }
  function renderPhotos() {
    $('photoGrid').innerHTML = PHOTOS.map((lbl, i) => {
      const ph = state.form.photos[i];
      return `<div class="photo-slot"><div><b>${lbl}</b></div>
        ${ph ? `<img src="${ph}" alt="${lbl}" />` : '<div class="ph-empty">Chưa có</div>'}
        <div class="row-btns">
          <label class="btn btn-yellow" title="Chụp">📷<input type="file" accept="image/*" capture="environment" data-ph="${i}" hidden /></label>
          <label class="btn btn-outline" title="Chọn từ máy">🖼️<input type="file" accept="image/*" data-ph="${i}" hidden /></label>
          ${ph ? `<button type="button" class="btn btn-outline" data-del="${i}" aria-label="Xóa ${lbl}">✕</button>` : ''}
        </div></div>`;
    }).join('');
    $('photoGrid').querySelectorAll('[data-ph]').forEach(inp => { inp.onchange = () => { if (inp.files[0]) addPhoto(Number(inp.dataset.ph), inp.files[0]); }; });
    $('photoGrid').querySelectorAll('[data-del]').forEach(b => { b.onclick = () => { state.form.photos[b.dataset.del] = null; setDirty(); renderPhotos(); }; });
  }
  const markWeather = () => all('#troiChips .chip').forEach(b => b.classList.toggle('selected', state.form.troi.includes(b.dataset.v)));
  // Chip chọn nhanh đi kèm ô gõ: giá trị có sẵn thì sáng chip, giá trị khác thì nằm trong ô
  function renderPick(chipSel, inputId, list, v) {
    mark(chipSel, v);
    $(inputId).value = list.includes(v) ? '' : v;
  }
  function renderForm() {
    const f = state.form, saved = state.recs.has(f.id);
    $('formEmpty').hidden = true;
    $('formWrap').hidden = false;
    $('fMa').textContent = $('saveMa').textContent = code(f);
    $('fDot').textContent = `Đợt ${f.dot} • thửa ${String(plotOf(f).ha).replace('.', ',')} ha`;
    $('fStatus').textContent = saved ? 'Đã lưu' : 'Phiếu mới';
    $('fStatus').className = 'badge ' + (saved ? 'b-done' : 'b-todo');
    $('btnDel').textContent = saved ? `🗑️ Xóa phiếu ${code(f)} Đợt ${f.dot}` : '✕ Bỏ phiếu này';
    $('fTime').value = f.time;
    $('fSa').value = f.ngaySa;
    $('fGhiChu').value = f.ghiChu;
    NUMS.forEach(([k]) => { $('n_' + k).value = f[k]; });
    setSolar(f.ngaySa, 'solar');
    mark('#cayChips', f.cay);
    markWeather();
    renderPick('#huongChips', 'fHuong', DIRECTIONS, f.huong);
    renderPick('#giongChips', 'fGiong', VARIETIES, f.giong);
    renderGps();
    renderPhotos();
  }
  function bindForm() {
    const fill = (id, list) => { $(id).innerHTML = list.map(v => `<button type="button" class="chip" data-v="${v}">${v}</button>`).join(''); };
    fill('huongChips', DIRECTIONS);
    fill('giongChips', VARIETIES);
    const pick = (chipSel, inputId, list, key) => {
      all(chipSel + ' .chip').forEach(b => { b.onclick = () => { state.form[key] = b.dataset.v; renderPick(chipSel, inputId, list, b.dataset.v); setDirty(); }; });
      $(inputId).oninput = () => { state.form[key] = $(inputId).value.trim(); mark(chipSel, state.form[key]); setDirty(); };
    };
    pick('#huongChips', 'fHuong', DIRECTIONS, 'huong');
    pick('#giongChips', 'fGiong', VARIETIES, 'giong');
    all('#cayChips .chip').forEach(b => { b.onclick = () => { state.form.cay = b.dataset.v; mark('#cayChips', b.dataset.v); setDirty(); }; });
    all('#troiChips .chip').forEach(b => {
      b.onclick = () => {
        const on = new Set(state.form.troi);
        if (!on.delete(b.dataset.v)) on.add(b.dataset.v);
        state.form.troi = WEATHER.filter(w => on.has(w));
        markWeather();
        setDirty();
      };
    });
    NUMS.forEach(([k]) => { $('n_' + k).oninput = () => { state.form[k] = $('n_' + k).value.trim(); setDirty(); }; });
    // Bàn phím số trên iPhone không có dấu trừ
    $('btnNeg').onclick = () => {
      const v = state.form.nuoc;
      $('n_nuoc').value = state.form.nuoc = v.startsWith('-') ? v.slice(1) : '-' + v;
      setDirty();
    };
    $('fTime').oninput = () => { state.form.time = $('fTime').value.trim(); renderSowInfo(); setDirty(); };
    $('btnNow').onclick = () => { $('fTime').value = state.form.time = fmtNow(); renderSowInfo(); setDirty(); };
    $('fSa').oninput = () => { setSolar($('fSa').value, 'solar'); setDirty(); };
    $('fAm').oninput = lunarChanged;
    $('fLeap').onchange = lunarChanged;
    $('fSaPick').onchange = () => { const [y, m, d] = $('fSaPick').value.split('-'); setSolar(y ? `${d}/${m}/${y}` : '', 'picker'); setDirty(); };
    $('fGhiChu').oninput = () => { state.form.ghiChu = $('fGhiChu').value; setDirty(); };
    $('btnGps').onclick = measureGps;
    $('fX').onchange = $('fY').onchange = coordTyped;
    $('btnLock').onclick = toggleLock;
    $('btnSave').onclick = saveForm;
    $('btnDel').onclick = deleteCurrent;
  }

  // ---------- GPS: đo liên tục rồi lấy trung bình có trọng số ----------
  let sess = null;
  function combine(samples) {
    if (!samples.length) return null;
    const best = Math.min(...samples.map(s => s.acc));
    const used = samples.filter(s => s.acc <= Math.max(best * 1.5, 8));
    let w = 0, la = 0, lo = 0;
    used.forEach(s => { const k = 1 / (s.acc * s.acc); w += k; la += s.lat * k; lo += s.lon * k; });
    const accs = used.map(s => s.acc).sort((a, b) => a - b);
    return { lat: +(la / w).toFixed(7), lon: +(lo / w).toFixed(7), acc: Math.max(1, Math.round(accs[Math.floor(accs.length / 2)])) };
  }
  function stopGps() {
    if (!sess) return;
    navigator.geolocation.clearWatch(sess.id);
    clearTimeout(sess.timer);
    sess = null;
  }
  function finishGps() {
    const r = combine(sess.samples);
    stopGps();
    if (r) {
      state.form.gps = r;
      state.form.pos = { lat: r.lat, lon: r.lon };
      state.gps = r;
      drawUser();
      setDirty();
    }
    renderGps();
    if (r) fitMini();
    else $('gpsStatus').textContent = '⚠️ Chưa bắt được GPS. Bật Vị trí chính xác cao, ra chỗ trống rồi đo lại, hoặc chạm vào ruộng trên bản đồ.';
  }
  function measureGps() {
    if (!navigator.geolocation) { toast('Máy không hỗ trợ GPS', 'error'); return; }
    if (sess) { finishGps(); return; } // bấm lại khi đang đo: lấy kết quả hiện có
    const s = sess = { samples: [] };
    state.form.locked = false;
    renderGps();
    $('btnGps').textContent = '⏹️ DỪNG ĐO, LẤY KẾT QUẢ NÀY';
    $('gpsStatus').className = 'gps-status';
    $('gpsStatus').textContent = '🛰️ Đang bắt tín hiệu GPS, đứng yên...';
    s.timer = setTimeout(() => { if (sess === s) finishGps(); }, 45000);
    s.id = navigator.geolocation.watchPosition(pos => {
      if (sess !== s) return;
      s.samples.push({ lat: pos.coords.latitude, lon: pos.coords.longitude, acc: Math.max(1, pos.coords.accuracy) });
      state.gps = combine(s.samples);
      drawUser();
      if (s.samples.length === 1) state.mini.setView([state.gps.lat, state.gps.lon], 17);
      $('gpsStatus').textContent = `🛰️ Đang đo: sai số ±${state.gps.acc} m, đứng yên...`;
      if (s.samples.filter(x => x.acc <= 8).length >= 4) finishGps();
    }, err => {
      if (sess !== s || err.code !== 1) return;
      stopGps();
      renderGps();
      $('gpsStatus').textContent = '⚠️ Chưa cho phép quyền Vị trí cho trang này. Có thể chạm vào ruộng trên bản đồ.';
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }

  // ---------- ẢNH: lưu ảnh đã thu nhỏ, in thông tin khi xuất để luôn khớp mã và GPS cuối cùng ----------
  function loadImg(src) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('không đọc được ảnh')); i.src = src; });
  }
  function toCanvas(img, max) {
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  }
  async function addPhoto(i, file) {
    const form = state.form, url = URL.createObjectURL(file);
    try {
      const data = toCanvas(await loadImg(url), 1280).toDataURL('image/jpeg', 0.86);
      if (state.form !== form) return;
      form.photos[i] = data;
      setDirty();
      saveDraft();
      renderPhotos();
    } catch (e) {
      toast('Lỗi ảnh: ' + e.message, 'error');
    } finally { URL.revokeObjectURL(url); }
  }
  async function stampPhoto(r, i) {
    const c = toCanvas(await loadImg(r.photos[i]), 1280), ctx = c.getContext('2d');
    const s = Math.max(0.6, c.width / 1280), bh = Math.round(76 * s), x = Math.round(12 * s), room = c.width - 2 * x;
    const pos = position(r);
    ctx.fillStyle = 'rgba(7,20,13,0.82)';
    ctx.fillRect(0, c.height - bh, c.width, bh);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.round(24 * s)}px sans-serif`;
    ctx.fillText(`${code(r)} • Đợt ${r.dot} • ${PHOTOS[i]} • ${r.time} • KS: ${r.names.join(', ')}`, x, c.height - bh + Math.round(30 * s), room);
    ctx.fillStyle = '#fde047';
    ctx.font = `bold ${Math.round(20 * s)}px sans-serif`;
    const where = pos ? `${pos.lat.toFixed(6)}, ${pos.lon.toFixed(6)} (${pos.src}${r.gps ? ` ±${r.gps.acc} m` : ''}${moved(r) ? `, dời ${fmtDist(moved(r))}` : ''})` : 'Chưa có tọa độ';
    ctx.fillText(where, x, c.height - bh + Math.round(62 * s), room);
    return c.toDataURL('image/jpeg', 0.84).split(',')[1];
  }
  // Ảnh nhỏ nằm trong ô Excel: khung cố định 380x280, giữ đúng tỷ lệ trên nền trắng
  async function thumb(src) {
    const img = await loadImg(src), c = document.createElement('canvas'), ctx = c.getContext('2d');
    c.width = 380; c.height = 280;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    const k = Math.min(c.width / img.naturalWidth, c.height / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
    ctx.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
    return c.toDataURL('image/jpeg', 0.8).split(',')[1];
  }
  const photoName = (r, i) => `${code(r)}_Dot${r.dot}_${PHOTO_FILES[i]}.jpg`;

  // ---------- LƯU, XÓA ----------
  function missing(r) {
    const n = r.photos.filter(Boolean).length, out = [];
    if (!r.pos) { if (!site(plotOf(r)).dot) out.push('GPS tại ruộng'); }
    else if (!r.gps) out.push('đo GPS');
    if (!r.cao) out.push('chiều cao cây');
    if (!r.nuoc) out.push('mức nước');
    if (!r.cay) out.push('cấy hay gieo');
    if (r.cay === 'Cấy') { // ruộng gieo vãi không có hàng nên không nhắc
      if (!r.hang) out.push('khoảng cách hàng');
      if (!r.ranh) out.push('khoảng cách rãnh');
      if (!r.huong) out.push('hướng trồng');
    }
    if (!r.ngaySa) out.push('ngày sạ');
    if (!r.giong) out.push('giống');
    if (!r.troi.length) out.push('thời tiết');
    if (!r.nhiet) out.push('nhiệt độ');
    if (n < PHOTOS.length) out.push(`${PHOTOS.length - n} ảnh`);
    return out;
  }
  function firstError(f) {
    if (f.pos && !f.locked) return `Bấm Chốt vị trí ${code(f)} trước khi lưu`;
    if (!parseDMY(f.time)) return 'Ngày khảo sát phải dạng dd/mm/yyyy hh:mm';
    for (const [k, name, min, max] of NUMS) {
      const v = num(f[k]);
      if (v === null) return `${name} phải là số, ví dụ 12,5`;
      if (v !== '' && (v < min || v > max)) return `${name} phải từ ${min} đến ${max}`;
    }
    if (f.ngaySa && !parseDMY(f.ngaySa)) return 'Ngày sạ dương lịch chưa đúng, ví dụ 14/3/2026';
    if (!f.ngaySa && $('fAm').value.trim()) return 'Ngày sạ âm lịch chưa đúng, ví dụ 26/1/2026';
    if (f.ngaySa && daysAfterSowing(f) < 0) return 'Ngày sạ đang sau ngày khảo sát';
    return '';
  }
  async function saveForm() {
    const f = state.form;
    if (sess) { toast('Đang đo GPS, chờ xong hoặc bấm Dừng đo', 'warn'); return; }
    if (!state.names.length) { await promptSurveyor(); if (!state.names.length) return; }
    const err = firstError(f);
    if (err) { toast(err, 'warn', 5000); return; }
    const miss = missing(f);
    if (miss.length && !(await ask(`${code(f)} còn thiếu`, `<p>${miss.join(', ')}</p>`, 'Vẫn lưu', 'Nhập tiếp'))) return;
    if (!f.names.length) f.names = state.names.slice();
    f.savedAt = new Date().toISOString();
    try {
      await db('rec', 'put', f);
    } catch (e) {
      modal('Chưa lưu được', `<p>${esc((e && e.message) || e)}</p><p>Bộ nhớ máy có thể đã đầy. Hãy nộp hoặc lưu ZIP các phiếu cũ rồi thử lại.</p>`, [{ label: 'Đóng' }]);
      return;
    }
    state.recs.set(f.id, f);
    await clearDraft();
    closeForm();
    refresh();
    const here = position(f), next = PLOTS.filter(p => !recOf(p.id)).sort((a, b) => dist(here, site(a)) - dist(here, site(b)))[0];
    modal(`💾 Đã lưu ${code(f)}`, `<p>Đợt ${state.dot}: ${records().length}/${TOTAL} điểm.</p>${next ? `<p>Điểm gần nhất chưa làm: <b>${next.id}</b>, cách ${fmtDist(dist(here, site(next)))}</p>` : ''}`, [
      { label: '🗺️ Về bản đồ', cls: 'btn-outline', onClick: () => switchTab('tab-map') },
      ...(next ? [{ label: `➡️ Tới ${next.id}`, onClick: () => { switchTab('tab-map'); plotMenu(next); } }] : [])
    ]);
  }
  async function deleteCurrent() {
    const f = state.form, saved = state.recs.has(f.id);
    if (!(await ask(saved ? `Xóa ${code(f)}?` : 'Bỏ phiếu này?', '<p>Phiếu và ảnh trên máy sẽ mất, không khôi phục được.</p>', saved ? 'Xóa' : 'Bỏ phiếu'))) return;
    if (saved) { await db('rec', 'delete', f.id); state.recs.delete(f.id); }
    await clearDraft();
    closeForm();
    refresh();
    switchTab('tab-map');
  }
  function deleteAll() {
    const recs = records();
    if (!recs.length) { toast(`Đợt ${state.dot} chưa có phiếu nào`, 'warn'); return; }
    const pending = recs.filter(r => !isSynced(r)).length;
    modal(`Xóa phiếu Đợt ${state.dot}?`, `<p>Xóa ${recs.length} phiếu và ảnh của <b>Đợt ${state.dot}</b> trên máy${pending ? `, trong đó <b>${pending} phiếu chưa nộp</b>` : ''}. GPS đã chốt trong đợt này cũng mất. Không khôi phục được. Các đợt khác giữ nguyên.</p>
      <p>Gõ <b>XOA</b> để xác nhận:</p><input type="text" id="delWord" class="input" autocomplete="off" />`, [
      { label: 'Thôi', cls: 'btn-outline' },
      { label: 'Xóa hết', cls: 'btn-red', onClick: async () => {
        if ($('delWord').value.trim().toUpperCase() !== 'XOA') { toast('Chưa xóa: cần gõ XOA', 'warn'); return; }
        for (const r of recs) { await db('rec', 'delete', r.id); state.recs.delete(r.id); }
        if (state.form && state.form.dot === recs[0].dot) { await clearDraft(); closeForm(); }
        refresh();
        toast(`Đã xóa ${recs.length} phiếu Đợt ${recs[0].dot}`);
      } }
    ]);
  }
  function promptSurveyor() {
    return new Promise(res => {
      modal('Người khảo sát', '<p class="muted small">Mỗi người một dòng, phiếu Excel có 4 dòng tên.</p><textarea id="inName" class="input" rows="4" placeholder="Họ và tên"></textarea>', [
        { label: 'Thôi', cls: 'btn-outline', onClick: res },
        { label: 'Lưu', onClick: () => {
          const v = $('inName').value.split('\n').map(s => s.trim()).filter(Boolean);
          if (v.length) { state.names = v; localStorage.setItem('ksl_nhat_names', JSON.stringify(v)); refresh(); }
          res();
        } }
      ]);
      $('inName').value = state.names.join('\n');
      $('inName').focus();
    });
  }

  // ---------- XUẤT ----------
  const uniq = (list) => [...new Set(list)];
  // 15 cột A–O của mẫu
  const sheetCells = (r) => [code(r), num(r.cao), num(r.nuoc), r.cay, num(r.hang), num(r.ranh), r.huong, r.ngaySa, r.giong,
    WEATHER.map(w => `${w} ${r.troi.includes(w) ? '☑' : '☐'}`).join('  '), num(r.nhiet),
    ...PHOTOS.map((_, i) => r.photos[i] ? photoName(r, i) : ''), r.ghiChu.trim()];
  const GPS_COLS = [
    ['ID', r => code(r)],
    ['Đợt', r => r.dot],
    ['Ngày giờ khảo sát', r => r.time],
    ['X (kinh độ)', r => position(r).lon],
    ['Y (vĩ độ)', r => position(r).lat],
    ['Nguồn tọa độ', r => position(r).src],
    ['Sai số GPS (m)', r => r.gps ? r.gps.acc : ''],
    ['Dời so với GPS (m)', r => r.gps ? moved(r) : ''],
    ['Trong thửa', r => r.pos ? (inPlot(plotOf(r), r.pos) ? 'Có' : 'Không') : ''],
    ['Cách điểm mẫu (m)', r => r.pos ? Math.round(dist(r.pos, plotOf(r))) : ''],
    ['Diện tích thửa (ha)', r => plotOf(r).ha],
    ['Ngày sạ (âm lịch)', r => lunarText(r.ngaySa)],
    ['Số ngày sau sạ', r => daysAfterSowing(r)],
    ['Người khảo sát', r => r.names.join(', ')]
  ];
  async function xlsxBytes(recs) {
    const rows = [];
    for (const r of recs) rows.push({ cells: sheetCells(r), photos: await Promise.all(r.photos.map(p => p && thumb(p))) });
    const days = uniq(recs.map(r => parseDMY(r.time).getTime())).sort((a, b) => a - b).map(t => dmy(new Date(t)));
    return buildPhieuXlsx({
      dateText: 'Ngày khảo sát: ' + days.join(', '), names: uniq(recs.flatMap(r => r.names)), rows,
      extra: [GPS_COLS.map(c => c[0]), ...recs.map(r => GPS_COLS.map(c => c[1](r)))]
    });
  }
  function details(r) {
    return [`Đợt ${r.dot}, ${r.time}`, r.cao && `cao cây ${r.cao} cm`, r.nuoc && `mức nước ${r.nuoc} cm`, r.cay, r.hang && `hàng ${r.hang} cm`, r.ranh && `rãnh ${r.ranh} cm`,
      r.huong && `hướng ${r.huong}`, r.ngaySa && `sạ ${r.ngaySa} (âm ${lunarText(r.ngaySa)})`, r.giong, r.troi.join(', '), r.nhiet && `${r.nhiet} °C`, r.ghiChu.trim()].filter(Boolean);
  }
  function kml(recs) {
    const marks = recs.map(r => {
      const p = position(r);
      return `<Placemark><name>${code(r)}</name><description>${esc([...details(r), `Tọa độ: ${p.src}`].join('\n'))}</description><Point><coordinates>${p.lon},${p.lat},0</coordinates></Point></Placemark>`;
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Phiếu khảo sát lúa (Nhật) Đợt ${recs[0].dot}</name>\n${marks.join('\n')}\n</Document></kml>`;
  }
  async function buildZip(recs, name) {
    const zip = new JSZip();
    zip.file(`${name}.xlsx`, await xlsxBytes(recs));
    zip.file(`${name}.kml`, kml(recs));
    for (const r of recs) {
      for (let i = 0; i < PHOTOS.length; i++) {
        if (r.photos[i]) zip.file(`Anh/${photoName(r, i)}`, await stampPhoto(r, i), { base64: true });
      }
    }
    return zip.generateAsync({ type: 'blob', compression: 'STORE' });
  }
  const baseName = (recs) => `PhieuNhat_Dot${recs[0].dot}_${surveyorCode(state.names[0])}_${fileStamp()}_${recs.length}diem_${code(recs[0])}${recs.length > 1 ? '-' + code(recs[recs.length - 1]) : ''}`;
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  async function exportFile(kind) {
    const recs = records();
    if (!recs.length) { toast('Chưa có phiếu nào', 'warn'); return; }
    const name = baseName(recs);
    try {
      if (kind === 'zip') { toast('Đang nén ảnh...'); download(await buildZip(recs, name), name + '.zip'); }
      else download(new Blob([await xlsxBytes(recs)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name + '.xlsx');
    } catch (e) { toast('Lỗi xuất: ' + e.message, 'error', 6000); }
  }

  // ---------- GỬI QUA ZALO ----------
  function zaloRecords() {
    const today = dmy(new Date());
    const recs = records().filter(r => $('zaloScope').value === 'all' || dmy(parseDMY(r.time)) === today);
    if (!recs.length) toast(`Đợt ${state.dot} chưa có phiếu nào${$('zaloScope').value === 'all' ? '' : ' trong hôm nay'}`, 'warn');
    return recs;
  }
  function saveForZalo(file) {
    download(file, file.name);
    modal('Đã lưu file để gửi Zalo', `<p>Trình duyệt này không chuyển thẳng file ZIP sang Zalo được, nên file đã lưu vào mục Tải xuống:</p><p><b>${esc(file.name)}</b></p>
      <p>Mở Zalo, vào nhóm cần gửi, chọn gửi <b>Tài liệu / File</b> rồi chọn file này.</p>`, [{ label: 'Đã hiểu' }]);
  }
  async function shareToZalo(file) {
    if (!navigator.canShare || !navigator.canShare({ files: [file] })) { saveForZalo(file); return; }
    try {
      await navigator.share({ files: [file] });
      toast('Đã chuyển file sang ứng dụng bạn chọn');
    } catch (e) {
      if (e.name === 'AbortError') toast('Chưa gửi: bạn đã đóng bảng chia sẻ', 'warn');
      else saveForZalo(file);
    }
  }
  async function zaloZip() {
    const recs = zaloRecords();
    if (!recs.length) return;
    const name = baseName(recs), btn = $('btnZalo'), txt = btn.textContent;
    btn.disabled = true;
    btn.textContent = `⏳ Đang đóng gói ${recs.length} điểm...`;
    try {
      const file = new File([await buildZip(recs, name)], name + '.zip', { type: 'application/zip' });
      // Điện thoại chỉ mở bảng chia sẻ ngay sau một lần chạm, nên cần thêm nút bấm khi gói đã nén xong
      modal('💬 Gói đã sẵn sàng', `<p>${recs.length} điểm, ${(file.size / 1048576).toFixed(1)} MB. Bấm Gửi rồi chọn <b>Zalo</b> và nhóm cần gửi.</p>`, [
        { label: 'Thôi', cls: 'btn-outline' },
        { label: '💬 Gửi', onClick: () => shareToZalo(file) }
      ]);
    } catch (e) {
      toast('Lỗi đóng gói: ' + e.message, 'error', 6000);
    } finally {
      btn.disabled = false;
      btn.textContent = txt;
    }
  }
  function reportText(recs) {
    const lines = recs.map(r => {
      const p = position(r);
      return `${code(r)}: ${[...details(r).slice(1), `https://maps.google.com/?q=${p.lat},${p.lon}`].join('; ')}`;
    });
    return `PHIẾU KHẢO SÁT LÚA (NHẬT), ĐỢT ${state.dot}, ${dmy(new Date())}\nNgười khảo sát: ${uniq(recs.flatMap(r => r.names)).join(', ')}\nSố điểm: ${recs.length}/${TOTAL}\n\n${lines.join('\n')}`;
  }
  async function zaloReport() {
    const recs = zaloRecords();
    if (!recs.length) return;
    const text = reportText(recs);
    try {
      await navigator.clipboard.writeText(text);
      toast('📋 Đã chép báo cáo. Mở Zalo và dán vào nhóm.');
    } catch (_) {
      modal('Chép báo cáo', `<p>Nhấn giữ để chọn hết và chép:</p><textarea class="input" rows="10" readonly>${esc(text)}</textarea>`, [{ label: 'Đóng' }]);
    }
  }

  // ---------- NỘP VỀ KHO CHUNG ----------
  const isSynced = (r) => !!(r.syncedAt && r.syncedAt >= r.savedAt);
  const toB64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
  async function post(payload) {
    const body = JSON.stringify({ ...payload, surveyor: state.names.join(', '), region: 'NHAT', round: state.dot });
    let last;
    for (let i = 1; i <= 3; i++) {
      const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 300000);
      try {
        const resp = await fetch(localStorage.getItem('ksl_gasWebAppUrl') || GAS_URL, { method: 'POST', body, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctrl.signal });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const j = JSON.parse(await resp.text());
        if (!j.ok) throw Object.assign(new Error('Máy chủ báo lỗi: ' + (j.error || '')), { fatal: true });
        return j.result || {};
      } catch (e) {
        last = e.name === 'AbortError' ? new Error('Quá thời gian chờ (mạng yếu)') : e;
        if (e.fatal || i === 3) break;
        await new Promise(r => setTimeout(r, 2000 * i));
      } finally { clearTimeout(t); }
    }
    throw last;
  }
  function showProgress(title, pct, steps) {
    const icon = { done: '✅', err: '❌', run: '⏳' };
    $('progressBox').hidden = false;
    $('pbTitle').textContent = title;
    $('pbPct').textContent = Math.round(pct) + '%';
    $('pbBar').style.width = pct + '%';
    $('pbSteps').innerHTML = steps.map(s => `<div class="step-${s.st || 'wait'}">${icon[s.st] || '•'} ${esc(s.text)}</div>`).join('');
  }
  async function upload() {
    if (state.uploading) return;
    if (!state.names.length) { await promptSurveyor(); if (!state.names.length) return; }
    let recs = records().filter(r => !isSynced(r));
    if (!recs.length) {
      if (!records().length) { toast(`Đợt ${state.dot} chưa có phiếu nào`, 'warn'); return; }
      if (!(await ask('Đã nộp đủ', `<p>Cả ${records().length} phiếu Đợt ${state.dot} đã nộp. Nộp lại toàn bộ?</p>`, 'Nộp lại'))) return;
      recs = records();
    }
    const batches = [];
    for (let i = 0; i < recs.length; i += 5) batches.push(recs.slice(i, i + 5)); // 5 điểm x 3 ảnh, khoảng 4 MB
    const steps = batches.map((b, i) => ({ text: `Gói ${i + 1}/${batches.length}: ${b.map(code).join(', ')}`, st: '' }));
    const last = { text: 'Bảng Excel', st: '' };
    steps.push(last);
    state.uploading = $('dotSel').disabled = true;
    let wake = null;
    try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (_) {}
    const ok = [];
    try {
      for (let i = 0; i < batches.length; i++) {
        const b = batches[i], name = baseName(b);
        steps[i].st = 'run';
        showProgress(`Đang nộp gói ${i + 1}/${batches.length}...`, (i / steps.length) * 100, steps);
        try {
          const res = await post({ zipName: name + '.zip', zipBase64: await toB64(await buildZip(b, name)), part: i + 1, parts: batches.length });
          if (!res.zipId && !res.zipUrl) throw new Error('Máy chủ không xác nhận đã lưu');
          for (const r of b) {
            if (state.recs.get(r.id) !== r) continue; // đã sửa hoặc xóa trong lúc gửi
            r.syncedAt = new Date().toISOString();
            await db('rec', 'put', r);
          }
          ok.push(...b);
          steps[i].st = 'done';
        } catch (e) {
          steps[i].st = 'err';
          steps[i].text += ' — ' + e.message;
          if (e.fatal) break;
        }
      }
      last.st = 'err';
      if (ok.length) {
        last.st = 'run';
        showProgress('Đang nộp bảng Excel...', 95, steps);
        try {
          const res = await post({ xlsxName: baseName(ok) + '.xlsx', xlsxBase64: await toB64(new Blob([await xlsxBytes(ok)])) });
          if (!res.xlsxUrl) throw new Error('Máy chủ không xác nhận đã lưu');
          last.st = 'done';
        } catch (e) {
          last.st = 'err';
          last.text += ` — ${e.message} (số liệu vẫn có trong từng gói ZIP)`;
        }
      }
      const left = recs.length - ok.length;
      showProgress(left ? `⚠️ Đã nộp ${ok.length}/${recs.length}. Bấm NỘP lại để gửi ${left} điểm còn lại` : `🎉 Đã nộp ${ok.length} điểm`, (ok.length / recs.length) * 100, steps);
    } finally {
      state.uploading = $('dotSel').disabled = false;
      try { if (wake) await wake.release(); } catch (_) {}
      refresh();
    }
  }
  function renderSummary() {
    const recs = records(), lack = recs.filter(r => missing(r).length);
    $('summary').innerHTML = `<div>Đợt ${state.dot}, đã khảo sát: <b>${recs.length}/${TOTAL}</b></div>
      <div>Chưa nộp: <b>${recs.filter(r => !isSynced(r)).length}</b></div>
      ${lack.length ? `<div class="conf-mid">Còn thiếu thông tin: ${lack.map(code).join(', ')}</div>` : ''}`;
  }

  // ---------- BẢN MỚI: trang đang mở sẵn trên điện thoại thì hỏi máy chủ mỗi lần quay lại app ----------
  const versionIn = (html) => (html.match(/app\.js\?v=([\d.]+)/) || [])[1];
  const VERSION = versionIn(document.documentElement.innerHTML);
  async function checkUpdate() {
    try {
      const resp = await fetch(location.pathname, { cache: 'no-store' });
      const latest = resp.ok && versionIn(await resp.text());
      $('btnUpdate').hidden = !latest || latest === VERSION;
    } catch (_) { /* mất mạng: dùng tiếp bản đang có */ }
  }
  async function applyUpdate() {
    if (state.uploading) { toast('Đang nộp dữ liệu, chờ xong rồi cập nhật', 'warn'); return; }
    if ((await saveDraft()) === false) return; // chưa giữ được phiếu dở thì không tải lại
    location.reload();
  }

  // ---------- KHỞI ĐỘNG ----------
  async function init() {
    await dbOpen();
    (await db('rec', 'getAll')).forEach(r => state.recs.set(r.id, r));
    $('dotSel').innerHTML = Array.from({ length: ROUNDS }, (_, i) => `<option value="${i + 1}">Đợt ${i + 1}</option>`).join('');
    $('dotSel').onchange = () => setDot(Number($('dotSel').value));
    bindForm();
    initMap();
    refresh();
    all('.nav-btn').forEach(b => { b.onclick = () => switchTab(b.dataset.tab); });
    all('#listFilter .chip').forEach(b => {
      b.onclick = () => {
        state.filter = b.dataset.f;
        all('#listFilter .chip').forEach(x => x.classList.toggle('selected', x === b));
        renderList();
        if (state.filter === 'near') locateMe(renderList);
      };
    });
    $('btnGoList').onclick = () => switchTab('tab-list');
    $('btnSurveyor').onclick = promptSurveyor;
    $('btnUpload').onclick = upload;
    $('btnZalo').onclick = zaloZip;
    $('btnReport').onclick = zaloReport;
    $('btnZip').onclick = () => exportFile('zip');
    $('btnExcel').onclick = () => exportFile('xlsx');
    $('btnDelAll').onclick = deleteAll;
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveDraft(); else checkUpdate(); });
    $('appVersion').textContent = VERSION;
    $('btnUpdate').onclick = applyUpdate;
    checkUpdate();
    const draft = await db('draft', 'get', 'cur'); // điện thoại có thể đóng trang khi mở máy ảnh
    if (draft) { openForm(draft); state.dirty = true; toast(`Đã mở lại phiếu ${code(draft)} Đợt ${draft.dot} đang nhập dở`); }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('../sw.js?v=4.5', { scope: '../' }).catch(() => {});
    }
  }
  init().catch(e => modal('Không mở được app', `<p>${esc((e && e.message) || e)}</p><p>Nếu đang dùng chế độ ẩn danh, hãy mở bằng trình duyệt thường.</p>`, [{ label: 'Đóng' }]));
})();
