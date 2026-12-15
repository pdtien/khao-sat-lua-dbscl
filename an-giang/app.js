// Khảo sát lúa An Giang: mã AG1–AG100 tự tăng.
// Điểm dự kiến: data/diem_du_kien.js. Đổi ngày âm/dương: am_lich.js.
(() => {
  'use strict';
  const TOTAL = 100;
  const DB_NAME = 'KSL_AnGiang_DX2026';
  const GAS_URL = 'https://script.google.com/macros/s/AKfycbxm1wvub6wh1WH3Mg3-dqgBsOHWOsrdcNu8fNjvha2-2vfcTZqClMVUy6e-U730KV666w/exec';
  const PLAN = window.AG_PLAN || [];
  const PLAN_BY_ID = new Map(PLAN.map(p => [p.id, p]));
  const STAGES = ['Nảy mầm', 'Mạ (2–3 lá)', 'Đẻ nhánh', 'Nhảy chồi', 'Phân đòng', 'Làm đòng', 'Trổ cờ', 'Trổ bông', 'Ngậm sữa', 'Chín sữa', 'Đỏ đuôi', 'Chín'];
  const FIELD = { '1.1': 'Ngập nước < 5 cm', '1.2': 'Ngập nước ≥ 5 cm', '2.1': 'Không ngập, bùn lầy', '2.2': 'Không ngập, khô' };
  const VARIETIES = ['OM18', 'OM5451', 'OM380', 'Đài Thơm 8', 'ST25', 'ST24', 'IR50404', 'Jasmine 85', 'Chưa biết'];
  const PHOTOS = ['Ảnh 1', 'Ảnh 2', 'Ảnh 3'];

  const state = {
    db: null, recs: new Map(), form: null, dirty: false, uploading: false,
    surveyor: localStorage.getItem('ksl2_surveyor') || '',
    gps: null, map: null, layer: null, user: null, filter: 'done',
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
  const code = (r) => `AG${r.so}`;
  const records = () => Array.from(state.recs.values()).sort((a, b) => a.so - b.so);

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
  const planOf = (r) => PLAN_BY_ID.get(r.plan) || null;
  // gps: kết quả đo gốc; pos: vị trí đã chốt (GPS, hoặc ghim đã dời). Phiếu cũ chưa có pos thì dùng gps.
  const pinOf = (r) => r.pos || r.gps || null;
  const moved = (r) => r.gps && r.pos ? Math.round(dist(r.gps, r.pos)) : 0;
  function position(r) {
    const pin = pinOf(r);
    if (pin) return { lat: pin.lat, lon: pin.lon, src: !r.gps ? 'Chọn trên bản đồ' : moved(r) ? 'GPS, đã dời' : 'GPS' };
    const p = planOf(r);
    return p ? { lat: p.lat, lon: p.lon, src: 'Dự kiến' } : null;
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

  // ---------- MÃ TỰ TĂNG ----------
  function nextSo() {
    const used = new Set(records().map(r => r.so));
    const next = used.size ? Math.max(...used) + 1 : 1;
    if (next <= TOTAL) return next;
    for (let i = 1; i <= TOTAL; i++) if (!used.has(i)) return i; // đã tới AG100 thì lấp mã còn trống
    return null;
  }
  const donePlans = () => new Set(records().map(r => r.plan).filter(Boolean));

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
  function initMap() {
    state.map = createMap('map');
    state.layer = L.layerGroup().addTo(state.map);
    state.map.fitBounds(L.latLngBounds(PLAN.map(p => [p.lat, p.lon])), { padding: [20, 20] });
    $('map').classList.toggle('zoom-far', state.map.getZoom() < 14);
  }
  const label = (cls) => ({ permanent: true, direction: 'top', offset: [0, -6], className: 'plot-lbl ' + cls });
  // Bản đồ trong phiếu: điểm đang làm (vàng), vị trí dự kiến (cam, chạm để chọn), điểm đã khảo sát (xanh)
  function drawMini() {
    if (!state.mini) return;
    const f = state.form, done = donePlans(), dot = (p, radius, fillColor, opt) =>
      L.circleMarker([p.lat, p.lon], { radius, color: '#fff', weight: 2, fillColor, fillOpacity: 1, bubblingMouseEvents: false, ...opt }).addTo(state.miniLayer);
    state.miniLayer.clearLayers();
    records().filter(r => r.id !== f.id && position(r)).forEach(r => {
      dot(position(r), 7, r.nguonSa === 'Gặp ND' ? '#22c55e' : '#0284c7', { interactive: false }).bindTooltip(code(r), label('ag-lbl'));
    });
    PLAN.filter(p => p.id === f.plan || !done.has(p.id)).forEach(p => {
      const sel = p.id === f.plan;
      dot(p, sel ? 11 : 8, '#ea580c', sel ? { color: '#facc15', weight: 4 } : {}).bindTooltip(p.id, label('plan-lbl'))
        .on('click', () => { f.plan = sel ? '' : p.id; $('fPlan').value = f.plan; renderGps(); setDirty(); });
    });
    if (f.gps) L.circle([f.gps.lat, f.gps.lon], { radius: f.gps.acc, color: '#facc15', weight: 1, fillOpacity: 0.2, interactive: false }).addTo(state.miniLayer);
    if (f.pos) {
      const icon = L.divIcon({ className: 'pin' + (f.locked ? ' pin-locked' : ''), iconSize: [28, 28], iconAnchor: [14, 14] });
      L.marker([f.pos.lat, f.pos.lon], { icon, draggable: !f.locked, autoPan: true, zIndexOffset: 1000 })
        .bindTooltip((f.locked ? '🔒 ' : '') + code(f), { ...label('cur-lbl'), offset: [0, -14] })
        .on('dragend', e => setPos(e.target.getLatLng())).addTo(state.miniLayer);
    }
  }
  function fitMini() {
    const f = state.form, pts = [f.pos, planOf(f)].filter(Boolean);
    if (!pts.length && state.gps) pts.push(state.gps);
    const show = pts.length ? pts : PLAN;
    state.mini.fitBounds(L.latLngBounds(show.map(p => [p.lat, p.lon])), { padding: [35, 35], maxZoom: 17 });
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
  function drawPoints() {
    state.layer.clearLayers();
    const done = donePlans();
    PLAN.filter(p => !done.has(p.id)).forEach(p => {
      L.circleMarker([p.lat, p.lon], { radius: 8, color: '#fff', weight: 1.5, fillColor: '#ea580c', fillOpacity: 0.9 })
        .bindTooltip(p.id, label('plan-lbl')).on('click', () => planMenu(p)).addTo(state.layer);
    });
    records().forEach(r => {
      const pos = position(r);
      if (!pos) return;
      L.circleMarker([pos.lat, pos.lon], { radius: 9, color: '#fff', weight: 2, fillColor: r.nguonSa === 'Gặp ND' ? '#22c55e' : '#0284c7', fillOpacity: 1 })
        .bindTooltip(code(r), label('ag-lbl')).on('click', () => openRec(r.id)).addTo(state.layer);
    });
  }
  function exitFullscreen() {
    all('.map-fullscreen').forEach(box => {
      box.classList.remove('map-fullscreen');
      Array.from(box.querySelectorAll('.map-fs-btn')).find(a => a.textContent === '✕').textContent = '⛶';
    });
  }
  function planMenu(p) {
    exitFullscreen();
    const n = nextSo();
    const away = state.gps ? `<p>Cách bạn ${fmtDist(dist(state.gps, p))}</p>` : '';
    modal(`Vị trí dự kiến ${p.id}`, `<p class="muted">${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}</p>${away}`, [
      { label: 'Đóng', cls: 'btn-outline' },
      { label: '🛵 Chỉ đường', cls: 'btn-blue', onClick: () => window.open(navUrl(p), '_blank', 'noopener') },
      ...(n ? [{ label: `➕ Khảo sát (AG${n})`, onClick: () => newRec(p.id) }] : [])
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
    const n = state.recs.size, next = nextSo();
    $('progressBar').style.width = `${(n / TOTAL) * 100}%`;
    $('progressText').textContent = `${n}/${TOTAL} điểm`;
    all('.js-next').forEach(el => { el.textContent = next ? `AG${next}` : 'đã đủ 100'; });
    $('surveyorLabel').textContent = state.surveyor || 'Nhập tên';
    drawPoints();
    renderList();
    renderSummary();
  }
  function renderList() {
    const box = $('list');
    if (state.filter === 'done') {
      box.innerHTML = records().map(r => `<div class="card plot-item">
        <div class="pi-main">
          <div><span class="pi-ma">${code(r)}</span> <span class="badge ${r.nguonSa === 'Gặp ND' ? 'b-nd' : 'b-done'}">${isSynced(r) ? '☁️ Đã nộp' : 'Chưa nộp'}</span></div>
          <div class="small muted">${esc(r.time)} • ${r.gd} ${STAGES[r.gd - 1]} • ${r.ruong} • ${esc(r.giong || 'chưa ghi giống')}</div>
          ${missing(r).length ? `<div class="pi-why">Còn thiếu: ${missing(r).join(', ')}</div>` : ''}
        </div>
        <button type="button" class="btn btn-yellow" data-open="${r.id}">Mở</button>
      </div>`).join('') || '<div class="card muted">Chưa có phiếu nào.</div>';
    } else {
      const done = donePlans();
      const items = PLAN.filter(p => !done.has(p.id)).map(p => ({ p, d: state.gps ? dist(state.gps, p) : null }));
      if (state.filter === 'near' && state.gps) items.sort((a, b) => a.d - b.d);
      box.innerHTML = items.map(({ p, d }) => `<div class="card plot-item">
        <div class="pi-main"><span class="pi-ma">Dự kiến ${p.id}</span>${d != null ? ` <span class="muted small">${fmtDist(d)}</span>` : ''}</div>
        <a class="btn btn-blue" target="_blank" rel="noopener" href="${navUrl(p)}" aria-label="Chỉ đường">🛵</a>
        <button type="button" class="btn btn-yellow" data-plan="${p.id}">Khảo sát</button>
      </div>`).join('') || '<div class="card muted">Đã đi hết các vị trí dự kiến.</div>';
    }
    box.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => openRec(b.dataset.open); });
    box.querySelectorAll('[data-plan]').forEach(b => { b.onclick = () => newRec(b.dataset.plan); });
  }

  // ---------- PHIẾU ----------
  async function canLeave() {
    if (!state.dirty) return true;
    return ask('Phiếu chưa lưu', `<p>Phiếu <b>${code(state.form)}</b> chưa lưu. Bỏ các thay đổi?</p>`, 'Bỏ thay đổi', 'Ở lại');
  }
  async function newRec(planId = '') {
    const so = nextSo();
    if (!so) { toast('Đã đủ 100 mã AG1–AG100', 'warn'); return; }
    if (!(await canLeave())) { switchTab('tab-form'); return; }
    if (!state.surveyor) await promptSurveyor();
    await clearDraft();
    openForm({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, so, plan: planId, time: fmtNow(), gps: null, pos: null, locked: false,
      ngaySa: '', nguonSa: '', gd: null, ruong: '', giong: '', mua: '', ghiChu: '', photos: [null, null, null],
      surveyor: state.surveyor, savedAt: null, syncedAt: null
    });
  }
  async function openRec(id) {
    exitFullscreen();
    if (state.dirty && state.form.id === id) { switchTab('tab-form'); return; }
    if (!(await canLeave())) { switchTab('tab-form'); return; }
    await clearDraft();
    openForm(structuredClone(state.recs.get(id)));
  }
  function openForm(form) {
    stopGps();
    if (form.pos === undefined) { // phiếu lưu từ bản trước: GPS đo xong coi như đã chốt
      form.pos = form.gps ? { lat: form.gps.lat, lon: form.gps.lon } : null;
      form.locked = !!form.gps;
    }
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

  function renderCode() {
    const f = state.form, saved = state.recs.has(f.id);
    $('saveMa').textContent = code(f);
    $('fStatus').textContent = saved ? 'Đã lưu' : 'Phiếu mới';
    $('fStatus').className = 'badge ' + (saved ? 'b-done' : 'b-todo');
    $('btnDel').textContent = saved ? `🗑️ Xóa phiếu ${code(f)}` : '✕ Bỏ phiếu này';
  }
  function renderPlanSelect() {
    const f = state.form, done = donePlans();
    const items = PLAN.filter(p => p.id === f.plan || !done.has(p.id)).map(p => ({ p, d: f.pos ? dist(f.pos, p) : null }));
    if (f.pos) items.sort((a, b) => a.d - b.d);
    $('fPlan').innerHTML = '<option value="">Không theo điểm dự kiến</option>' +
      items.map(({ p, d }) => `<option value="${p.id}">Dự kiến ${p.id}${d != null ? ` (cách ${fmtDist(d)})` : ''}</option>`).join('');
    $('fPlan').value = f.plan;
  }
  function renderGps() {
    const f = state.form, g = f.gps, el = $('gpsStatus'), p = planOf(f), info = [];
    if (!sess) $('btnGps').textContent = g ? '📍 ĐO LẠI GPS' : '📍 ĐỊNH VỊ GPS TẠI ĐÂY';
    if (g) info.push(`GPS sai số ±${g.acc} m`);
    if (g && moved(f)) info.push(`đã dời ${fmtDist(moved(f))}`);
    if (f.pos && !g) info.push('chọn trên bản đồ, chưa đo GPS');
    if (f.pos && p) info.push(`cách dự kiến ${fmtDist(dist(f.pos, p))}`);
    el.className = 'gps-status' + (f.locked ? ' gps-in' : '');
    el.textContent = !f.pos ? 'Chưa có vị trí. Đứng tại ruộng rồi bấm nút dưới đây.'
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
    renderPlanSelect();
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
  function renderVariety() {
    const g = state.form.giong;
    mark('#giongChips', g);
    $('fGiong').value = VARIETIES.includes(g) ? '' : g;
  }
  function renderForm() {
    const f = state.form;
    $('formEmpty').hidden = true;
    $('formWrap').hidden = false;
    $('fSo').value = f.so;
    $('fTime').value = f.time;
    $('fSa').value = f.ngaySa;
    $('fGhiChu').value = f.ghiChu;
    setSolar(f.ngaySa, 'solar');
    mark('#srcChips', f.nguonSa);
    mark('#gdChips', f.gd);
    mark('[data-group=ruong]', f.ruong);
    mark('#muaChips', f.mua);
    renderVariety();
    renderCode();
    renderPlanSelect();
    renderGps();
    renderPhotos();
  }
  function bindForm() {
    $('gdChips').innerHTML = STAGES.map((s, i) => `<button type="button" class="chip" data-v="${i + 1}">${i + 1}. ${s}</button>`).join('');
    $('giongChips').innerHTML = VARIETIES.map(v => `<button type="button" class="chip" data-v="${v}">${v}</button>`).join('');
    const chips = (sel, key, conv = String) => all(sel + ' .chip').forEach(b => {
      b.onclick = () => { state.form[key] = conv(b.dataset.v); mark(sel, b.dataset.v); if (key === 'giong') renderVariety(); setDirty(); };
    });
    chips('#srcChips', 'nguonSa');
    chips('#gdChips', 'gd', Number);
    chips('[data-group=ruong]', 'ruong');
    chips('#giongChips', 'giong');
    chips('#muaChips', 'mua');
    $('fSo').oninput = () => { state.form.so = Number($('fSo').value); renderCode(); renderGps(); setDirty(); };
    $('fPlan').onchange = () => { state.form.plan = $('fPlan').value; renderGps(); fitMini(); setDirty(); };
    $('fTime').oninput = () => { state.form.time = $('fTime').value.trim(); renderSowInfo(); setDirty(); };
    $('btnNow').onclick = () => { $('fTime').value = state.form.time = fmtNow(); renderSowInfo(); setDirty(); };
    $('fSa').oninput = () => { setSolar($('fSa').value, 'solar'); setDirty(); };
    $('fAm').oninput = lunarChanged;
    $('fLeap').onchange = lunarChanged;
    $('fSaPick').onchange = () => { const [y, m, d] = $('fSaPick').value.split('-'); setSolar(y ? `${d}/${m}/${y}` : '', 'picker'); setDirty(); };
    $('fGiong').oninput = () => { state.form.giong = $('fGiong').value.trim(); mark('#giongChips', state.form.giong); setDirty(); };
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
      renderPlanSelect();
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
    ctx.fillText(`AN GIANG • ${code(r)} • ${r.time} • KS: ${r.surveyor || '?'}`, x, c.height - bh + Math.round(30 * s), room);
    ctx.fillStyle = '#fde047';
    ctx.font = `bold ${Math.round(20 * s)}px sans-serif`;
    const where = pos ? `${pos.lat.toFixed(6)}, ${pos.lon.toFixed(6)} (${pos.src}${r.gps ? ` ±${r.gps.acc} m` : ''}${moved(r) ? `, dời ${fmtDist(moved(r))}` : ''})` : 'Chưa có tọa độ';
    ctx.fillText(where, x, c.height - bh + Math.round(62 * s), room);
    return c.toDataURL('image/jpeg', 0.84).split(',')[1];
  }
  const photoName = (r, i) => `${code(r)}_${surveyorCode(r.surveyor)}_Anh${i + 1}.jpg`;

  // ---------- LƯU, XÓA ----------
  function missing(r) {
    const n = r.photos.filter(Boolean).length, out = [];
    if (!pinOf(r)) out.push('vị trí');
    else if (!r.gps) out.push('đo GPS');
    if (!r.ngaySa) out.push('ngày sạ');
    if (!r.giong) out.push('giống');
    if (n < PHOTOS.length) out.push(`${PHOTOS.length - n} ảnh`);
    if (!r.mua) out.push('mưa hôm trước');
    return out;
  }
  function firstError(f) {
    if (!Number.isInteger(f.so) || f.so < 1 || f.so > TOTAL) return 'Mã điểm phải từ AG1 đến AG100';
    if (records().some(r => r.so === f.so && r.id !== f.id)) return `Mã ${code(f)} đã dùng cho phiếu khác`;
    if (f.pos && !f.locked) return `Bấm Chốt vị trí ${code(f)} trước khi lưu`;
    if (!parseDMY(f.time)) return 'Ngày khảo sát phải dạng dd/mm/yyyy hh:mm';
    if (f.ngaySa && !parseDMY(f.ngaySa)) return 'Ngày sạ dương lịch chưa đúng, ví dụ 14/3/2026';
    if (!f.ngaySa && $('fAm').value.trim()) return 'Ngày sạ âm lịch chưa đúng, ví dụ 26/1/2026';
    if (f.ngaySa && daysAfterSowing(f) < 0) return 'Ngày sạ đang sau ngày khảo sát';
    if (f.ngaySa && !f.nguonSa) return 'Chọn nguồn ngày sạ: Dự đoán hay Gặp nông dân';
    if (!f.gd) return 'Chọn giai đoạn sinh trưởng';
    if (!f.ruong) return 'Chọn hiện trạng ruộng';
    return '';
  }
  async function saveForm() {
    const f = state.form;
    if (sess) { toast('Đang đo GPS, chờ xong hoặc bấm Dừng đo', 'warn'); return; }
    if (!state.surveyor) { await promptSurveyor(); if (!state.surveyor) return; }
    const err = firstError(f);
    if (err) { toast(err, 'warn', 5000); return; }
    const miss = missing(f);
    if (miss.length && !(await ask(`${code(f)} còn thiếu`, `<p>${miss.join(', ')}</p>`, 'Vẫn lưu', 'Nhập tiếp'))) return;
    f.surveyor = f.surveyor || state.surveyor;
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
    const n = nextSo();
    modal(`💾 Đã lưu ${code(f)}`, `<p>${state.recs.size}/${TOTAL} điểm trên máy này.</p>`, [
      { label: '🗺️ Về bản đồ', cls: 'btn-outline', onClick: () => switchTab('tab-map') },
      ...(n ? [{ label: `➕ Điểm mới AG${n}`, onClick: () => newRec() }] : [])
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
    if (!state.recs.size) { toast('Máy này chưa có phiếu nào', 'warn'); return; }
    const pending = records().filter(r => !isSynced(r)).length;
    modal('Xóa toàn bộ phiếu?', `<p>Xóa ${state.recs.size} phiếu và ảnh trên máy${pending ? `, trong đó <b>${pending} phiếu chưa nộp</b>` : ''}. Không khôi phục được.</p>
      <p>Gõ <b>XOA</b> để xác nhận:</p><input type="text" id="delWord" class="input" autocomplete="off" />`, [
      { label: 'Thôi', cls: 'btn-outline' },
      { label: 'Xóa hết', cls: 'btn-red', onClick: async () => {
        if ($('delWord').value.trim().toUpperCase() !== 'XOA') { toast('Chưa xóa: cần gõ XOA', 'warn'); return; }
        await db('rec', 'clear');
        state.recs.clear();
        await clearDraft();
        closeForm();
        refresh();
        toast('Đã xóa toàn bộ phiếu trên máy');
      } }
    ]);
  }
  function promptSurveyor() {
    return new Promise(res => {
      modal('Người khảo sát', '<input type="text" id="inName" class="input" placeholder="Họ và tên" />', [
        { label: 'Thôi', cls: 'btn-outline', onClick: res },
        { label: 'Lưu', onClick: () => {
          const v = $('inName').value.trim();
          if (v) { state.surveyor = v; localStorage.setItem('ksl2_surveyor', v); $('surveyorLabel').textContent = v; }
          res();
        } }
      ]);
      $('inName').value = state.surveyor;
      $('inName').focus();
    });
  }

  // ---------- XUẤT ----------
  const COLS = [
    ['Mã điểm', 9, r => code(r)],
    ['X (kinh độ)', 13, r => (position(r) || {}).lon ?? ''],
    ['Y (vĩ độ)', 12, r => (position(r) || {}).lat ?? ''],
    ['Nguồn tọa độ', 12, r => (position(r) || {}).src || ''],
    ['Sai số GPS (m)', 13, r => r.gps ? r.gps.acc : ''],
    ['Dời so với GPS (m)', 17, r => r.gps ? moved(r) : ''],
    ['Điểm dự kiến', 12, r => r.plan],
    ['Cách điểm dự kiến (m)', 19, r => pinOf(r) && planOf(r) ? Math.round(dist(pinOf(r), planOf(r))) : ''],
    ['Ngày giờ khảo sát', 18, r => r.time],
    ['Ngày sạ (dương lịch)', 18, r => r.ngaySa],
    ['Ngày sạ (âm lịch)', 18, r => lunarText(r.ngaySa)],
    ['Nguồn ngày sạ', 14, r => r.ngaySa ? r.nguonSa : ''],
    ['Số ngày sau sạ', 13, r => daysAfterSowing(r)],
    ['Giai đoạn (mã)', 13, r => r.gd],
    ['Giai đoạn sinh trưởng', 20, r => STAGES[r.gd - 1]],
    ['Hiện trạng ruộng (mã)', 20, r => r.ruong],
    ['Hiện trạng ruộng', 22, r => FIELD[r.ruong]],
    ['Giống', 14, r => r.giong],
    ['Mưa ngày hôm trước', 18, r => r.mua],
    ['Ghi chú', 30, r => r.ghiChu],
    ...PHOTOS.map((lbl, i) => [lbl, 22, r => r.photos[i] ? photoName(r, i) : '']),
    ['Người khảo sát', 18, r => r.surveyor]
  ];
  function xlsxBytes(recs) {
    const ws = XLSX.utils.aoa_to_sheet([COLS.map(c => c[0]), ...recs.map(r => COLS.map(c => c[2](r)))]);
    ws['!cols'] = COLS.map(c => ({ wch: c[1] }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'AnGiang');
    return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  }
  function kml(recs) {
    const marks = recs.filter(position).map(r => {
      const p = position(r);
      const desc = COLS.slice(3).map(c => `${c[0]}: ${c[2](r)}`).join('\n');
      return `<Placemark><name>${code(r)}</name><description>${esc(desc)}</description><Point><coordinates>${p.lon},${p.lat},0</coordinates></Point></Placemark>`;
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Khảo sát lúa An Giang</name>\n${marks.join('\n')}\n</Document></kml>`;
  }
  async function buildZip(recs, name) {
    const zip = new JSZip();
    zip.file(`${name}.xlsx`, xlsxBytes(recs));
    zip.file(`${name}.kml`, kml(recs));
    for (const r of recs) {
      for (let i = 0; i < PHOTOS.length; i++) {
        if (r.photos[i]) zip.file(`Anh/${photoName(r, i)}`, await stampPhoto(r, i), { base64: true });
      }
    }
    return zip.generateAsync({ type: 'blob', compression: 'STORE' });
  }
  const baseName = (recs) => `KhaoSatLua_AG_${surveyorCode(state.surveyor)}_${fileStamp()}_${recs.length}diem_${code(recs[0])}${recs.length > 1 ? '-' + code(recs[recs.length - 1]) : ''}`;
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
      else download(new Blob([xlsxBytes(recs)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name + '.xlsx');
    } catch (e) { toast('Lỗi xuất: ' + e.message, 'error', 6000); }
  }

  // ---------- GỬI QUA ZALO ----------
  function zaloRecords() {
    const today = dmy(new Date());
    const recs = records().filter(r => $('zaloScope').value === 'all' || dmy(parseDMY(r.time)) === today);
    if (!recs.length) toast(state.recs.size ? 'Hôm nay chưa có phiếu nào' : 'Chưa có phiếu nào', 'warn');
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
      return [`${code(r)}: ${r.gd}. ${STAGES[r.gd - 1]}`, `${r.ruong} ${FIELD[r.ruong]}`,
        r.ngaySa ? `sạ ${r.ngaySa} (âm ${lunarText(r.ngaySa)}, ${r.nguonSa})` : '', r.giong,
        r.mua ? `hôm trước ${r.mua === 'Có' ? 'có mưa' : 'không mưa'}` : '', r.ghiChu.trim(),
        p ? `https://maps.google.com/?q=${p.lat},${p.lon}` : ''].filter(Boolean).join('; ');
    });
    return `KHẢO SÁT LÚA AN GIANG, ${dmy(new Date())}\nNgười khảo sát: ${[...new Set(recs.map(r => r.surveyor))].join(', ')}\nSố điểm: ${recs.length} (gặp nông dân: ${recs.filter(r => r.nguonSa === 'Gặp ND').length})\n\n${lines.join('\n')}`;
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
    const body = JSON.stringify({ ...payload, surveyor: state.surveyor, region: 'AG', round: 1 });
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
    if (!state.surveyor) { await promptSurveyor(); if (!state.surveyor) return; }
    let recs = records().filter(r => !isSynced(r));
    if (!recs.length) {
      if (!state.recs.size) { toast('Chưa có phiếu nào', 'warn'); return; }
      if (!(await ask('Đã nộp đủ', `<p>Cả ${state.recs.size} phiếu đã nộp. Nộp lại toàn bộ?</p>`, 'Nộp lại'))) return;
      recs = records();
    }
    const batches = [];
    for (let i = 0; i < recs.length; i += 5) batches.push(recs.slice(i, i + 5)); // 5 điểm x 3 ảnh, khoảng 4 MB
    const steps = batches.map((b, i) => ({ text: `Gói ${i + 1}/${batches.length}: ${b.map(code).join(', ')}`, st: '' }));
    const last = { text: 'Bảng Excel', st: '' };
    steps.push(last);
    state.uploading = true;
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
          const res = await post({ xlsxName: baseName(ok) + '.xlsx', xlsxBase64: await toB64(new Blob([xlsxBytes(ok)])) });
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
      state.uploading = false;
      try { if (wake) await wake.release(); } catch (_) {}
      refresh();
    }
  }
  function renderSummary() {
    const recs = records(), lack = recs.filter(r => missing(r).length);
    $('summary').innerHTML = `<div>Đã khảo sát: <b>${recs.length}/${TOTAL}</b></div>
      <div>Gặp nông dân: <b>${recs.filter(r => r.nguonSa === 'Gặp ND').length}</b></div>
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
    bindForm();
    initMap();
    refresh();
    all('.nav-btn').forEach(b => { b.onclick = () => switchTab(b.dataset.tab); });
    all('.js-new').forEach(b => { b.onclick = () => newRec(); });
    all('#listFilter .chip').forEach(b => {
      b.onclick = () => {
        state.filter = b.dataset.f;
        all('#listFilter .chip').forEach(x => x.classList.toggle('selected', x === b));
        renderList();
        if (state.filter === 'near') locateMe(renderList);
      };
    });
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
    if (draft) { openForm(draft); state.dirty = true; toast(`Đã mở lại phiếu ${code(draft)} đang nhập dở`); }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('../sw.js?v=4.5', { scope: '../' }).catch(() => {});
    }
  }
  init().catch(e => modal('Không mở được app', `<p>${esc((e && e.message) || e)}</p><p>Nếu đang dùng chế độ ẩn danh, hãy mở bằng trình duyệt thường.</p>`, [{ label: 'Đóng' }]));
})();
