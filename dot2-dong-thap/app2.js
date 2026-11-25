/* App khảo sát lúa Đồng Tháp — ĐỢT 2
 * Quay lại đúng 50 thửa đã chốt ở đợt 1 để cập nhật thông tin.
 * Nguyên tắc tin cậy: thông tin hỏi trực tiếp nông dân (👨‍🌾) = CAO;
 * quan sát/ước lượng (👁) = TRUNG BÌNH; giữ từ đợt 1 = theo nguồn đợt 1; trống = THẤP.
 */
(function () {
  'use strict';

  const ROUND = 2;
  const DB_NAME = 'KSL_DongThap_Dot2_v1';
  const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbxm1wvub6wh1WH3Mg3-dqgBsOHWOsrdcNu8fNjvha2-2vfcTZqClMVUy6e-U730KV666w/exec';
  const PLOTS = (window.DT_DOT1_PLOTS || []).slice();
  const PLOT_BY_MA = new Map(PLOTS.map(p => [p.ma, p]));

  const RICE_STAGES = [
    [0, 'Chưa sạ / Làm đất'], [1, 'Nảy mầm'], [2, 'Mạ'], [3, 'Đẻ nhánh'], [4, 'Nhảy chồi'],
    [5, 'Phân đòng'], [6, 'Làm đòng'], [7, 'Trổ cờ'], [8, 'Trổ bông'], [9, 'Ngậm sữa'],
    [10, 'Chín sữa'], [11, 'Đỏ đuôi'], [12, 'Chín'], [13, 'Đã thu hoạch']
  ];
  const VARIETIES = ['Chưa biết', 'OM18', 'OM5451', 'Đài Thơm 8', 'OM380', 'ST25', 'ST24', 'IR50404', 'Jasmine 85'];
  const METHODS = ['Drone', 'Sạ hàng', 'Sạ lan', 'Cấy', 'Chưa biết'];
  const PESTS = ['Ốc bươu vàng', 'Rầy phấn trắng', 'Rầy nâu', 'Cháy bìa lá', 'Đạo ôn', 'Sâu cuốn lá', 'Chuột'];
  const PHOTO_TYPES = [['TongQuan', 'Tổng quan'], ['Can1', 'Cận 1'], ['Can2', 'Cận 2']];
  // Các mục có ghi nguồn thông tin
  const SRC_FIELDS = ['gd', 'ngaySa', 'giong', 'pp', 'awd', 'thuHoach'];
  const SRC_LABEL = { ND: '👨‍🌾 Gặp ND', UL: '👁 Quan sát/Ước lượng', D1: '↩ Giữ đợt 1' };

  const state = {
    db: null,
    recs: new Map(),
    cur: null,          // mã thửa đang mở
    form: null,         // dữ liệu phiếu đang nhập
    dirty: false,
    surveyor: localStorage.getItem('ksl2_surveyor') || '',
    gps: null,          // {lat, lon, acc}
    map: null, mini: null,
    polyLayers: new Map(), miniLayer: null, userCircle: null, miniUser: null,
    listFilter: 'priority',
    uploading: false
  };

  // ---------- TIỆN ÍCH ----------
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  function fmtNow() {
    const d = new Date();
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function fileStamp() {
    const d = new Date();
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  }
  function parseDMY(s) {
    const m = String(s || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (!m) return null;
    let y = Number(m[3]); if (y < 100) y += 2000;
    const d = new Date(y, Number(m[2]) - 1, Number(m[1]));
    return isNaN(d) ? null : d;
  }
  function normDMY(s) {
    const d = parseDMY(s);
    return d ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : String(s || '').trim();
  }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function surveyorCode(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'KS';
    const noAcc = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
    const last = noAcc(parts[parts.length - 1]);
    const first = noAcc(parts[0]).charAt(0).toUpperCase();
    return (last.charAt(0).toUpperCase() + last.slice(1) + first).replace(/[^A-Za-z0-9]/g, '');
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
    const box = $('modalBtns');
    box.innerHTML = '';
    (buttons || [{ label: 'Đóng' }]).forEach(b => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'btn ' + (b.cls || 'btn-yellow');
      el.textContent = b.label;
      el.onclick = () => { $('modal').classList.remove('open'); if (b.onClick) b.onClick(); };
      box.appendChild(el);
    });
    $('modal').classList.add('open');
  }
  const ask = (title, html, okLabel, cancelLabel = 'Thôi') => new Promise(res => modal(title, html, [
    { label: cancelLabel, cls: 'btn-outline', onClick: () => res(false) },
    { label: okLabel, onClick: () => res(true) }
  ]));

  // --- ÂM LỊCH VIỆT NAM (thuật toán thiên văn của Hồ Ngọc Đức, múi giờ +7) ---
  // Nông dân thường nhớ ngày sạ theo âm lịch ("sạ mùng 5 tháng 9"), nên app hiện ngày âm
  // tương ứng với ngày sạ dương lịch, và cho nhập ngày âm để tự đổi ra dương lịch.
  const LunarVN = (() => {
    const TZ = 7;
    const INT = Math.floor;
    const PI = Math.PI;
    function jdFromDate(dd, mm, yy) {
      const a = INT((14 - mm) / 12);
      const y = yy + 4800 - a;
      const m = mm + 12 * a - 3;
      let jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - INT(y / 100) + INT(y / 400) - 32045;
      if (jd < 2299161) jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - 32083;
      return jd;
    }
    function jdToDate(jd) {
      let b, c;
      if (jd > 2299160) {
        const a = jd + 32044;
        b = INT((4 * a + 3) / 146097);
        c = a - INT((b * 146097) / 4);
      } else {
        b = 0;
        c = jd + 32082;
      }
      const d = INT((4 * c + 3) / 1461);
      const e = c - INT((1461 * d) / 4);
      const m = INT((5 * e + 2) / 153);
      return [e - INT((153 * m + 2) / 5) + 1, m + 3 - 12 * INT(m / 10), b * 100 + d - 4800 + INT(m / 10)];
    }
    function newMoon(k) {
      const T = k / 1236.85, T2 = T * T, T3 = T2 * T, dr = PI / 180;
      let Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
      Jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
      const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
      const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
      const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
      let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
      C1 = C1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
      C1 = C1 - 0.0004 * Math.sin(dr * 3 * Mpr);
      C1 = C1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
      C1 = C1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
      C1 = C1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
      C1 = C1 + 0.0010 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
      const deltat = T < -11
        ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
        : -0.000278 + 0.000265 * T + 0.000262 * T2;
      return Jd1 + C1 - deltat;
    }
    function sunLongitude(jdn) {
      const T = (jdn - 2451545.0) / 36525, T2 = T * T, dr = PI / 180;
      const M = 357.52910 + 35999.05030 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
      const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
      let DL = (1.914600 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
      DL = DL + (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.000290 * Math.sin(dr * 3 * M);
      let L = (L0 + DL) * dr;
      L = L - PI * 2 * INT(L / (PI * 2));
      return L;
    }
    const getSunLongitude = (dayNumber) => INT((sunLongitude(dayNumber - 0.5 - TZ / 24) / PI) * 6);
    const getNewMoonDay = (k) => INT(newMoon(k) + 0.5 + TZ / 24);
    function getLunarMonth11(yy) {
      const off = jdFromDate(31, 12, yy) - 2415021;
      const k = INT(off / 29.530588853);
      let nm = getNewMoonDay(k);
      if (getSunLongitude(nm) >= 9) nm = getNewMoonDay(k - 1);
      return nm;
    }
    function getLeapMonthOffset(a11) {
      const k = INT((a11 - 2415021.076998695) / 29.530588853 + 0.5);
      let last, i = 1;
      let arc = getSunLongitude(getNewMoonDay(k + i));
      do {
        last = arc;
        i++;
        arc = getSunLongitude(getNewMoonDay(k + i));
      } while (arc !== last && i < 14);
      return i - 1;
    }
    // Dương → Âm: trả về [ngày, tháng, năm âm, nhuận(0/1)]
    function solar2Lunar(dd, mm, yy) {
      const dayNumber = jdFromDate(dd, mm, yy);
      const k = INT((dayNumber - 2415021.076998695) / 29.530588853);
      let monthStart = getNewMoonDay(k + 1);
      if (monthStart > dayNumber) monthStart = getNewMoonDay(k);
      let a11 = getLunarMonth11(yy);
      let b11 = a11;
      let lunarYear;
      if (a11 >= monthStart) {
        lunarYear = yy;
        a11 = getLunarMonth11(yy - 1);
      } else {
        lunarYear = yy + 1;
        b11 = getLunarMonth11(yy + 1);
      }
      const lunarDay = dayNumber - monthStart + 1;
      const diff = INT((monthStart - a11) / 29);
      let lunarLeap = 0;
      let lunarMonth = diff + 11;
      if (b11 - a11 > 365) {
        const leapMonthDiff = getLeapMonthOffset(a11);
        if (diff >= leapMonthDiff) {
          lunarMonth = diff + 10;
          if (diff === leapMonthDiff) lunarLeap = 1;
        }
      }
      if (lunarMonth > 12) lunarMonth -= 12;
      if (lunarMonth >= 11 && diff < 4) lunarYear -= 1;
      return [lunarDay, lunarMonth, lunarYear, lunarLeap];
    }
    // Âm → Dương: trả về [ngày, tháng, năm] hoặc null nếu không có ngày đó
    function lunar2Solar(lunarDay, lunarMonth, lunarYear, lunarLeap) {
      let a11, b11;
      if (lunarMonth < 11) {
        a11 = getLunarMonth11(lunarYear - 1);
        b11 = getLunarMonth11(lunarYear);
      } else {
        a11 = getLunarMonth11(lunarYear);
        b11 = getLunarMonth11(lunarYear + 1);
      }
      const k = INT(0.5 + (a11 - 2415021.076998695) / 29.530588853);
      let off = lunarMonth - 11;
      if (off < 0) off += 12;
      if (b11 - a11 > 365) {
        const leapOff = getLeapMonthOffset(a11);
        let leapMonth = leapOff - 2;
        if (leapMonth < 0) leapMonth += 12;
        if (lunarLeap && lunarMonth !== leapMonth) return null;
        if (lunarLeap || off >= leapOff) off += 1;
      } else if (lunarLeap) {
        return null;
      }
      const monthStart = getNewMoonDay(k + off);
      // Tháng âm có 29 hoặc 30 ngày: ngày 30 không tồn tại nếu tháng thiếu
      const nextStart = getNewMoonDay(k + off + 1);
      if (lunarDay < 1 || lunarDay > nextStart - monthStart) return null;
      return jdToDate(monthStart + lunarDay - 1);
    }
    return { solar2Lunar, lunar2Solar };
  })();

  // "25/10/2026" → "16/09 ÂL" (kèm "(nhuận)" nếu rơi vào tháng nhuận)
  function formatLunarFromSolarStr(solarStr) {
    const m = String(solarStr || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (!m) return '';
    let yy = Number(m[3]);
    if (yy < 100) yy += 2000;
    const [ld, lm, , leap] = LunarVN.solar2Lunar(Number(m[1]), Number(m[2]), yy);
    return `${String(ld).padStart(2, '0')}/${String(lm).padStart(2, '0')}${leap ? ' (nhuận)' : ''} ÂL`;
  }

  // Nông dân nói "mùng 5 tháng 9" (không nói năm) → chọn năm âm sao cho ngày dương
  // tương ứng là ngày GẦN NHẤT ĐÃ QUA tính tới ngày khảo sát (lúa đã sạ rồi).
  function lunarInputToSolarStr(text, isLeap, refDate) {
    const m = String(text || '').trim().match(/^(\d{1,2})\s*[\/\-.]\s*(\d{1,2})(?:\s*[\/\-.]\s*(\d{4}))?$/);
    if (!m) return { error: 'Nhập ngày âm dạng ngày/tháng, VD: 5/9 hoặc 5/9/2026' };
    const ld = Number(m[1]);
    const lm = Number(m[2]);
    if (lm < 1 || lm > 12 || ld < 1 || ld > 30) return { error: 'Ngày/tháng âm không hợp lệ' };
    const ref = refDate || new Date();
    const refJd = Date.UTC(ref.getFullYear(), ref.getMonth(), ref.getDate());
    const years = m[3] ? [Number(m[3])] : [ref.getFullYear() + 1, ref.getFullYear(), ref.getFullYear() - 1];
    let best = null;
    years.forEach(y => {
      const s = LunarVN.lunar2Solar(ld, lm, y, isLeap ? 1 : 0);
      if (!s) return;
      const t = Date.UTC(s[2], s[1] - 1, s[0]);
      const ahead = t > refJd + 86400000; // cho phép lệch 1 ngày
      if (m[3]) { best = { s, t }; return; }
      if (ahead) return;
      if (!best || t > best.t) best = { s, t };
    });
    if (best && !m[3] && refJd - best.t > 240 * 86400000) {
      return { error: `Ngày ${ld}/${lm} âm gần nhất đã qua cách đây hơn 8 tháng — kiểm tra lại (hoặc ghi rõ năm, VD: ${ld}/${lm}/${ref.getFullYear()})` };
    }
    if (!best) {
      return { error: isLeap ? `Năm này không có tháng ${lm} nhuận (hoặc tháng đó không có ngày ${ld})` : `Không có ngày ${ld}/${lm} âm lịch phù hợp` };
    }
    const [d, mo, y] = best.s;
    return { value: `${String(d).padStart(2, '0')}/${String(mo).padStart(2, '0')}/${y}` };
  }

  // ---------- HÌNH HỌC ----------
  const R_EARTH = 6371000;
  function toXY(lon, lat, lat0) {
    const k = Math.PI / 180;
    return [lon * k * R_EARTH * Math.cos(lat0 * k), lat * k * R_EARTH];
  }
  function haversine(lat1, lon1, lat2, lon2) {
    const k = Math.PI / 180;
    const dLat = (lat2 - lat1) * k, dLon = (lon2 - lon1) * k;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * k) * Math.cos(lat2 * k) * Math.sin(dLon / 2) ** 2;
    return 2 * R_EARTH * Math.asin(Math.sqrt(a));
  }
  function pointInRing(lon, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (((yi > lat) !== (yj > lat)) && (lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function inPlot(p, lon, lat) { return p.rings.some(r => pointInRing(lon, lat, r)); }
  function distToPlotEdge(p, lon, lat) {
    let best = Infinity;
    const P = toXY(lon, lat, lat);
    p.rings.forEach(ring => {
      for (let i = 0; i < ring.length - 1; i++) {
        const A = toXY(ring[i][0], ring[i][1], lat), B = toXY(ring[i + 1][0], ring[i + 1][1], lat);
        const dx = B[0] - A[0], dy = B[1] - A[1];
        const t = Math.max(0, Math.min(1, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(P[0] - (A[0] + t * dx), P[1] - (A[1] + t * dy));
        if (d < best) best = d;
      }
    });
    return best;
  }
  function locatePoint(lon, lat) {
    const containing = PLOTS.find(p => inPlot(p, lon, lat));
    let nearest = null;
    PLOTS.forEach(p => {
      const d = inPlot(p, lon, lat) ? 0 : distToPlotEdge(p, lon, lat);
      if (!nearest || d < nearest.d) nearest = { p, d };
    });
    return { containing, nearest };
  }

  // ---------- INDEXEDDB ----------
  function dbOpen() {
    return new Promise((res, rej) => {
      const q = indexedDB.open(DB_NAME, 1);
      q.onupgradeneeded = () => { if (!q.result.objectStoreNames.contains('rec')) q.result.createObjectStore('rec', { keyPath: 'ma' }); };
      q.onsuccess = () => { state.db = q.result; res(); };
      q.onerror = () => rej(q.error);
    });
  }
  function dbAll() {
    return new Promise((res, rej) => {
      const q = state.db.transaction('rec').objectStore('rec').getAll();
      q.onsuccess = () => res(q.result || []);
      q.onerror = () => rej(q.error);
    });
  }
  function dbPut(obj) {
    return new Promise((res, rej) => {
      const q = state.db.transaction('rec', 'readwrite').objectStore('rec').put(obj);
      q.onsuccess = () => res(obj);
      q.onerror = () => rej(q.error);
    });
  }

  // ---------- TRẠNG THÁI THỬA / TIN CẬY ----------
  function plotStatus(ma) {
    const r = state.recs.get(ma);
    if (!r) return 'todo';
    return r.farmerMet ? 'nd' : 'done';
  }
  const STATUS_STYLE = {
    todo: { color: '#fdba74', fillColor: '#ea580c', label: 'Chưa đi', badge: 'b-todo' },
    done: { color: '#7dd3fc', fillColor: '#0284c7', label: 'Đã cập nhật', badge: 'b-done' },
    nd: { color: '#bbf7d0', fillColor: '#22c55e', label: 'Gặp nông dân', badge: 'b-nd' }
  };
  // Những thông tin còn thiếu tin cậy cao → lý do nên ưu tiên gặp nông dân
  function missingReasons(p) {
    const r = state.recs.get(p.ma);
    const why = [];
    const srcOf = (f) => (r && r.src && r.src[f]) || 'D1';
    const ngaySa = r ? r.f.ngaySa : p.d1.ngaySa;
    if (!ngaySa) why.push('chưa có ngày sạ');
    else if (!(srcOf('ngaySa') === 'ND' || (srcOf('ngaySa') === 'D1' && p.d1.nguonSa === 'Gặp ND'))) why.push('ngày sạ chỉ ước lượng');
    const giong = r ? r.f.giong : p.d1.giong;
    if (!giong || giong === 'Chưa biết') why.push('chưa biết giống');
    if (!r || !r.f.awd || r.f.awd === 'Không rõ') why.push('chưa rõ AWD');
    return why;
  }
  function confidence(src, d1Source) {
    if (src === 'ND') return 'Cao (Gặp ND)';
    if (src === 'UL') return 'Trung bình (Quan sát/Ước lượng)';
    if (src === 'D1') return d1Source === 'Gặp ND' ? 'Cao (Gặp ND đợt 1)' : (d1Source ? `Trung bình (${d1Source} đợt 1)` : 'Thấp');
    return 'Thấp';
  }

  // ---------- GPS: đo liên tục, lọc sai số ----------
  let gpsSess = null;
  function combine(samples) {
    if (!samples.length) return null;
    const best = Math.min(...samples.map(s => s.acc));
    const used = samples.filter(s => s.acc <= Math.max(best * 1.5, 8));
    let w = 0, la = 0, lo = 0;
    used.forEach(s => { const k = 1 / (s.acc * s.acc); w += k; la += s.lat * k; lo += s.lon * k; });
    const accs = used.map(s => s.acc).sort((a, b) => a - b);
    return { lat: la / w, lon: lo / w, acc: Math.max(1, Math.round(accs[Math.floor(accs.length / 2)])), n: used.length };
  }
  function stopGps() {
    if (!gpsSess) return;
    navigator.geolocation.clearWatch(gpsSess.id);
    clearTimeout(gpsSess.timer);
    clearInterval(gpsSess.tick);
    gpsSess = null;
    $('btnGps').textContent = '📍 KIỂM TRA VỊ TRÍ (GPS)';
  }
  function measureGps(onUpdate, onDone) {
    if (!navigator.geolocation) { toast('Máy không hỗ trợ GPS', 'error'); return; }
    if (gpsSess) { // bấm lại khi đang đo → chốt ngay
      const s = gpsSess; const r = combine(s.samples); stopGps(); if (r) s.onDone(r); return;
    }
    const s = { samples: [], t0: Date.now(), onDone };
    gpsSess = s;
    $('btnGps').textContent = '⏹️ CHỐT NGAY (đang đo...)';
    const finish = () => {
      if (gpsSess !== s) return;
      const r = combine(s.samples); stopGps();
      if (r) onDone(r); else { $('gpsStatus').textContent = '⚠️ Không bắt được GPS. Bật Vị trí (chính xác cao), ra chỗ trống trời rồi bấm lại.'; }
    };
    s.id = navigator.geolocation.watchPosition(pos => {
      if (gpsSess !== s) return;
      const acc = pos.coords.accuracy;
      if (!(acc > 0) || (pos.timestamp && pos.timestamp < s.t0 - 2000)) return;
      s.samples.push({ lat: pos.coords.latitude, lon: pos.coords.longitude, acc });
      if (s.samples.length > 60) s.samples.shift();
      const r = combine(s.samples);
      onUpdate(r, Math.round((Date.now() - s.t0) / 1000));
      if (s.samples.filter(x => x.acc <= 8).length >= 4) finish();
    }, err => {
      if (gpsSess !== s) return;
      if (err.code === 1) { stopGps(); $('gpsStatus').textContent = '⚠️ Chưa cho phép quyền Vị trí cho trang này.'; }
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    s.timer = setTimeout(finish, 45000);
    s.tick = setInterval(() => { if (!s.samples.length) $('gpsStatus').textContent = `🛰️ Đang bắt tín hiệu GPS (${Math.round((Date.now() - s.t0) / 1000)}s)... đứng yên chỗ trống trời.`; }, 1000);
  }

  // ---------- BẢN ĐỒ ----------
  function baseLayers() {
    return [
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        { maxNativeZoom: 18, maxZoom: 21, attribution: 'Tiles &copy; Esri' }),
      L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        { maxNativeZoom: 18, maxZoom: 21 })
    ];
  }
  function fsControl(map) {
    const C = L.Control.extend({
      options: { position: 'topleft' },
      onAdd() {
        const wrap = L.DomUtil.create('div', 'leaflet-bar');
        const a = L.DomUtil.create('a', 'map-fs-btn', wrap);
        a.href = '#'; a.textContent = '⛶'; a.title = 'Phóng toàn màn hình';
        L.DomEvent.disableClickPropagation(wrap);
        L.DomEvent.on(a, 'click', e => {
          L.DomEvent.preventDefault(e);
          const on = !map.getContainer().classList.contains('map-fullscreen');
          map.getContainer().classList.toggle('map-fullscreen', on);
          a.textContent = on ? '✕' : '⛶';
          setTimeout(() => map.invalidateSize(), 60);
        });
        return wrap;
      }
    });
    map.addControl(new C());
  }
  function locControl(map) {
    const C = L.Control.extend({
      options: { position: 'topleft' },
      onAdd() {
        const wrap = L.DomUtil.create('div', 'leaflet-bar');
        const a = L.DomUtil.create('a', 'map-loc-btn', wrap);
        a.href = '#'; a.textContent = '📍'; a.title = 'Vị trí của tôi';
        L.DomEvent.disableClickPropagation(wrap);
        L.DomEvent.on(a, 'click', e => {
          L.DomEvent.preventDefault(e);
          if (!navigator.geolocation) return;
          toast('🛰️ Đang lấy vị trí...');
          navigator.geolocation.getCurrentPosition(pos => {
            state.gps = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: Math.round(pos.coords.accuracy) };
            drawUser();
            map.setView([state.gps.lat, state.gps.lon], Math.max(map.getZoom(), 16));
            const loc = locatePoint(state.gps.lon, state.gps.lat);
            if (loc.containing) toast(`Bạn đang đứng trong thửa ${loc.containing.ma}`);
            else if (loc.nearest) toast(`Gần nhất: ${loc.nearest.p.ma}, cách ~${Math.round(loc.nearest.d)} m`);
            if (state.listFilter === 'near') renderList();
          }, () => toast('Không lấy được vị trí', 'warn'), { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
        });
        return wrap;
      }
    });
    map.addControl(new C());
  }
  function drawUser() {
    if (!state.gps) return;
    const ll = [state.gps.lat, state.gps.lon];
    const opt = { radius: Math.max(3, state.gps.acc), color: '#38bdf8', fillColor: '#38bdf8', fillOpacity: 0.25, weight: 2 };
    if (state.userCircle) state.map.removeLayer(state.userCircle);
    state.userCircle = L.circle(ll, opt).addTo(state.map);
    if (state.mini) {
      if (state.miniUser) state.mini.removeLayer(state.miniUser);
      state.miniUser = L.circle(ll, opt).addTo(state.mini);
    }
  }
  function polyStyle(ma, selected) {
    const st = STATUS_STYLE[plotStatus(ma)];
    return { color: selected ? '#facc15' : st.color, weight: selected ? 4 : 2, fillColor: st.fillColor, fillOpacity: 0.35 };
  }
  function initMap() {
    state.map = L.map('map', { maxZoom: 21, layers: baseLayers() });
    fsControl(state.map);
    locControl(state.map);
    const bounds = L.latLngBounds([]);
    PLOTS.forEach(p => {
      const latlngs = p.rings.map(r => r.map(([lon, lat]) => [lat, lon]));
      const poly = L.polygon(latlngs, polyStyle(p.ma, false)).addTo(state.map);
      poly.bindTooltip(p.ma, { permanent: true, direction: 'center', className: 'plot-lbl' });
      poly.on('click', () => openPlot(p.ma));
      state.polyLayers.set(p.ma, poly);
      bounds.extend(poly.getBounds());
    });
    state.map.fitBounds(bounds, { padding: [20, 20] });
  }
  function refreshMapStyles() {
    state.polyLayers.forEach((poly, ma) => poly.setStyle(polyStyle(ma, ma === state.cur)));
  }
  function initMini() {
    state.mini = L.map('miniMap', { maxZoom: 21, layers: baseLayers(), zoomControl: true });
    fsControl(state.mini);
    state.miniLayer = L.layerGroup().addTo(state.mini);
  }
  function showMini(p) {
    if (!state.mini) initMini();
    state.miniLayer.clearLayers();
    // vẽ thửa đang mở + các thửa xung quanh (mờ) để nhận biết thửa bên cạnh
    PLOTS.forEach(q => {
      if (haversine(p.lat, p.lon, q.lat, q.lon) > 1500) return;
      const sel = q.ma === p.ma;
      L.polygon(q.rings.map(r => r.map(([lo, la]) => [la, lo])),
        { color: sel ? '#facc15' : '#94a3b8', weight: sel ? 3 : 1.5, fillOpacity: sel ? 0.15 : 0.05, dashArray: sel ? null : '4 4' })
        .bindTooltip(q.ma, { permanent: true, direction: 'center', className: 'plot-lbl' })
        .addTo(state.miniLayer);
    });
    setTimeout(() => {
      state.mini.invalidateSize();
      state.mini.fitBounds(L.polygon(p.rings.map(r => r.map(([lo, la]) => [la, lo]))).getBounds(), { padding: [30, 30], maxZoom: 19 });
      drawUser();
    }, 80);
  }

  // ---------- TAB ----------
  function switchTab(id) {
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === id));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
    if (id === 'tab-map') setTimeout(() => state.map.invalidateSize(), 50);
    if (id === 'tab-list') renderList();
    if (id === 'tab-export') renderExportSummary();
    window.scrollTo({ top: 0 });
  }

  // ---------- TIẾN ĐỘ ----------
  function renderProgress() {
    const done = state.recs.size;
    const nd = Array.from(state.recs.values()).filter(r => r.farmerMet).length;
    $('progressBar').style.width = `${(done / PLOTS.length) * 100}%`;
    $('progressText').textContent = `${done}/${PLOTS.length} • ND ${nd}`;
  }

  // ---------- DANH SÁCH ----------
  function renderList() {
    const f = state.listFilter;
    let items = PLOTS.map(p => ({ p, st: plotStatus(p.ma), why: missingReasons(p) }));
    if (state.gps) items.forEach(it => { it.dist = haversine(state.gps.lat, state.gps.lon, it.p.lat, it.p.lon); });
    if (f === 'todo') items = items.filter(it => it.st === 'todo');
    if (f === 'needND') items = items.filter(it => it.why.length && it.st !== 'nd');
    if (f === 'priority') {
      const rank = { todo: 0, done: 1, nd: 2 };
      items.sort((a, b) => rank[a.st] - rank[b.st] || b.why.length - a.why.length || a.p.ma.localeCompare(b.p.ma, undefined, { numeric: true }));
    } else if (f === 'near') {
      if (!state.gps) { $('listHint').textContent = 'Bấm 📍 trên Bản đồ để lấy vị trí trước.'; }
      items.sort((a, b) => (a.dist ?? 1e12) - (b.dist ?? 1e12));
    } else {
      items.sort((a, b) => a.p.ma.localeCompare(b.p.ma, undefined, { numeric: true }));
    }
    if (f !== 'near') $('listHint').textContent = f === 'priority'
      ? 'Thửa chưa đi và còn thiếu thông tin (ngày sạ chỉ ước lượng, chưa biết giống, chưa rõ AWD) xếp lên đầu.'
      : `${items.length} thửa`;
    $('plotList').innerHTML = items.map(it => {
      const s = STATUS_STYLE[it.st];
      return `<div class="card plot-item">
        <div class="pi-main">
          <div><span class="pi-ma">${it.p.ma}</span> <span class="badge ${s.badge}">${s.label}</span>
            <span class="muted small">${it.p.dt_ha} ha${it.dist != null ? ` • ${it.dist < 1000 ? Math.round(it.dist) + ' m' : (it.dist / 1000).toFixed(1) + ' km'}` : ''}</span></div>
          ${it.why.length ? `<div class="pi-why">Cần hỏi ND: ${it.why.join(', ')}</div>` : '<div class="pi-why" style="color:#4ade80">Đủ thông tin tin cậy cao</div>'}
        </div>
        <a class="btn btn-blue" target="_blank" rel="noopener" href="${navUrl(it.p)}">🛵</a>
        <button type="button" class="btn btn-yellow" data-open="${it.p.ma}">Mở</button>
      </div>`;
    }).join('');
    $('plotList').querySelectorAll('[data-open]').forEach(b => b.onclick = () => openPlot(b.dataset.open));
  }
  const navUrl = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(6)},${p.lon.toFixed(6)}&travelmode=two-wheeler`;

  // ---------- PHIẾU ----------
  function emptyForm(p) {
    const d1 = p.d1;
    return {
      surveyTime: fmtNow(),
      farmerMet: null, ndName: '', ndPhone: '',
      f: {
        gd: null, nuoc: '', w1: '', w2: '', w3: '',
        ngaySa: d1.ngaySa || '', giong: d1.giong || 'Chưa biết', pp: d1.pp || '',
        awd: '', ngayRut: '', ngayBom: '', soLanRut: '', thuHoach: '',
        sauBenh: [], thoiTiet: '', ghiChu: ''
      },
      // ngày sạ, giống, phương pháp mặc định giữ từ đợt 1 (nguồn D1)
      src: { gd: '', ngaySa: d1.ngaySa ? 'D1' : '', giong: 'D1', pp: d1.pp ? 'D1' : '', awd: '', thuHoach: '' },
      gpsCheck: null,
      photos: { TongQuan: null, Can1: null, Can2: null }
    };
  }
  async function openPlot(ma) {
    if (state.dirty && state.cur && state.cur !== ma) {
      const ok = await ask('Chưa lưu phiếu', `Phiếu thửa <b>${state.cur}</b> chưa lưu. Bỏ qua thay đổi và mở <b>${ma}</b>?`, `Mở ${ma}`, 'Ở lại');
      if (!ok) return;
    }
    stopGps();
    const p = PLOT_BY_MA.get(ma);
    state.cur = ma;
    const rec = state.recs.get(ma);
    state.form = rec ? JSON.parse(JSON.stringify(rec)) : emptyForm(p);
    if (!state.form.f.sauBenh) state.form.f.sauBenh = [];
    state.dirty = false;
    renderForm();
    refreshMapStyles();
    switchTab('tab-form');
    showMini(p);
  }
  function setDirty() { state.dirty = true; }

  function renderD1(p) {
    const d = p.d1;
    const gd = d.gd != null ? `${d.gd} – ${(RICE_STAGES.find(s => s[0] === d.gd) || [, ''])[1]}${d.gdText ? ` (${esc(d.gdText)})` : ''}` : '—';
    const nuoc = { '1': '1 Ngập', '2.1': '2.1 Bùn lầy', '2.2': '2.2 Khô' }[d.nuoc] || d.nuoc || '—';
    const conf = d.nguonSa === 'Gặp ND' ? '<span class="conf-hi">Gặp ND</span>' : d.nguonSa ? `<span class="conf-mid">${esc(d.nguonSa)}</span>` : '<span class="conf-lo">không rõ</span>';
    $('d1Box').innerHTML = `<table>
      <tr><td>Ngày khảo sát</td><td>${esc(d.ngayKS)}</td></tr>
      <tr><td>Giai đoạn</td><td>${gd}</td></tr>
      <tr><td>Nước</td><td>${nuoc}${d.mucNuoc !== '' ? ` • ${d.mucNuoc} cm` : ''}</td></tr>
      <tr><td>Ngày sạ</td><td>${esc(d.ngaySa) || '<span class="conf-lo">trống</span>'} ${d.ngaySa ? `(${esc(formatLunarFromSolarStr(d.ngaySa))})` : ''} • ${conf}</td></tr>
      <tr><td>Giống • PP</td><td>${esc(d.giong)} • ${esc(d.pp) || '—'}</td></tr>
      ${d.sauBenh ? `<tr><td>Sâu bệnh</td><td>${esc(d.sauBenh)}</td></tr>` : ''}
      ${d.thoiTiet ? `<tr><td>Thời tiết</td><td>${esc(d.thoiTiet)}</td></tr>` : ''}
    </table>`;
  }
  function chipGroup(boxId, values, current, onPick, labelFn) {
    const box = $(boxId);
    box.innerHTML = values.map(v => `<button type="button" class="chip${String(current) === String(v) ? ' selected' : ''}" data-v="${esc(v)}">${esc(labelFn ? labelFn(v) : v)}</button>`).join('');
    box.querySelectorAll('.chip').forEach(b => b.onclick = () => onPick(b.dataset.v));
  }
  function markChips(boxId, current) {
    $(boxId).querySelectorAll('.chip').forEach(b => b.classList.toggle('selected', String(current) === b.dataset.v));
  }
  // Khi người khảo sát sửa một mục: nếu đang "Có gặp ND" thì mặc định nguồn = ND, ngược lại = Quan sát/Ước lượng
  function touchSrc(field) {
    const F = state.form;
    // Giai đoạn sinh trưởng thường nhìn ruộng mà ghi → mặc định "Quan sát"; muốn ghi ND nói thì bấm 👨‍🌾
    if (!F.src[field] || F.src[field] === 'D1') F.src[field] = F.farmerMet && field !== 'gd' ? 'ND' : 'UL';
    renderSrc(field);
    setDirty();
  }
  function renderSrc(field) {
    const box = document.querySelector(`[data-src-for="${field}"]`);
    if (!box) return;
    const F = state.form;
    const opts = ['ND', 'UL'];
    if (field === 'ngaySa' || field === 'giong' || field === 'pp') opts.push('D1');
    box.innerHTML = opts.map(o => `<button type="button" data-o="${o}" class="${F.src[field] === o ? 'on-' + o : ''}">${SRC_LABEL[o]}</button>`).join('');
    box.querySelectorAll('button').forEach(b => b.onclick = () => {
      F.src[field] = F.src[field] === b.dataset.o ? '' : b.dataset.o;
      if (b.dataset.o === 'D1') restoreD1(field);
      renderSrc(field);
      setDirty();
    });
  }
  function restoreD1(field) {
    const d1 = PLOT_BY_MA.get(state.cur).d1;
    const F = state.form;
    if (field === 'ngaySa') { F.f.ngaySa = d1.ngaySa; $('fNgaySa').value = d1.ngaySa; updateLunar(); }
    if (field === 'giong') { F.f.giong = d1.giong; $('fGiong').value = ''; markChips('giongChips', d1.giong); }
    if (field === 'pp') { F.f.pp = d1.pp; markChips('ppChips', d1.pp); }
  }
  function updateLunar() {
    const v = $('fNgaySa').value.trim();
    $('lunarText').textContent = formatLunarFromSolarStr(v) || '—';
    const sow = parseDMY(v), sv = parseDMY($('fSurveyTime').value);
    $('dasText').textContent = sow && sv ? `• ${Math.round((sv - sow) / 86400000)} ngày sau sạ` : '';
  }
  function renderWater() {
    const F = state.form.f;
    markChips('waterChips', F.nuoc);
    $('waterLevelBox').hidden = F.nuoc !== '1';
    const ws = [F.w1, F.w2, F.w3].map(Number).filter((x, i) => [F.w1, F.w2, F.w3][i] !== '' && !isNaN(x));
    $('waterAvg').textContent = F.nuoc === '1' && ws.length ? `Mực nước TB: ${(ws.reduce((a, b) => a + b, 0) / ws.length).toFixed(1)} cm` : '';
  }
  function renderNd() {
    const F = state.form;
    markChips('ndChips', F.farmerMet === true ? '1' : F.farmerMet === false ? '0' : '');
    $('ndBox').hidden = F.farmerMet !== true;
  }
  function renderGpsCheck() {
    const g = state.form.gpsCheck;
    const el = $('gpsStatus');
    if (!g) { el.className = 'gps-status'; el.textContent = 'Đứng trong thửa rồi bấm nút dưới đây.'; return; }
    if (g.inside) {
      el.className = 'gps-status gps-in';
      el.textContent = `✅ Đang đứng TRONG thửa ${state.cur} (sai số ±${g.acc} m, lúc ${g.time})`;
    } else {
      el.className = 'gps-status gps-out';
      el.textContent = `⚠️ NGOÀI thửa ${state.cur}, cách ranh ~${g.dist} m (±${g.acc} m)` + (g.inOther ? ` — bạn đang ở trong thửa ${g.inOther}!` : '');
    }
  }
  function renderPhotos() {
    $('photoGrid').innerHTML = PHOTO_TYPES.map(([k, lbl]) => {
      const ph = state.form.photos[k];
      return `<div class="photo-slot">
        <div><b>${lbl}</b></div>
        ${ph ? `<img src="${ph.stamped}" alt="${lbl}" />` : '<div class="ph-empty">Chưa có</div>'}
        <div class="row-btns">
          <label class="btn btn-yellow">📷<input type="file" accept="image/*" capture="environment" data-ph="${k}" hidden /></label>
          <label class="btn btn-outline">🖼️<input type="file" accept="image/*" data-ph="${k}" hidden /></label>
          ${ph ? `<button type="button" class="btn btn-outline" data-del="${k}">✕</button>` : ''}
        </div></div>`;
    }).join('');
    $('photoGrid').querySelectorAll('input[data-ph]').forEach(inp => inp.onchange = () => { if (inp.files[0]) addPhoto(inp.dataset.ph, inp.files[0]); });
    $('photoGrid').querySelectorAll('[data-del]').forEach(b => b.onclick = () => { state.form.photos[b.dataset.del] = null; setDirty(); renderPhotos(); });
  }

  function renderForm() {
    const p = PLOT_BY_MA.get(state.cur);
    const F = state.form;
    $('formEmpty').hidden = true;
    $('formWrap').hidden = false;
    $('fMa').textContent = p.ma;
    $('saveMa').textContent = p.ma;
    $('fArea').textContent = `${p.dt_ha} ha`;
    const st = STATUS_STYLE[plotStatus(p.ma)];
    $('fStatus').className = 'badge ' + st.badge;
    $('fStatus').textContent = st.label;
    $('btnNav').href = navUrl(p);
    renderD1(p);
    renderGpsCheck();
    $('fSurveyTime').value = F.surveyTime;
    renderNd();
    $('fNdName').value = F.ndName || '';
    $('fNdPhone').value = F.ndPhone || '';

    chipGroup('stageChips', RICE_STAGES.map(s => s[0]), F.f.gd, v => { F.f.gd = Number(v); markChips('stageChips', v); touchSrc('gd'); },
      v => `${v} ${RICE_STAGES[v][1]}`);
    renderWater();
    ['w1', 'w2', 'w3'].forEach((k, i) => { $(`fW${i + 1}`).value = F.f[k]; });
    $('fNgaySa').value = F.f.ngaySa;
    updateLunar();
    chipGroup('giongChips', VARIETIES, F.f.giong, v => { F.f.giong = v; $('fGiong').value = ''; markChips('giongChips', v); touchSrc('giong'); });
    $('fGiong').value = VARIETIES.includes(F.f.giong) ? '' : F.f.giong;
    chipGroup('ppChips', METHODS, F.f.pp, v => { F.f.pp = v; markChips('ppChips', v); touchSrc('pp'); });
    markChips('awdChips', F.f.awd);
    $('fNgayRut').value = F.f.ngayRut;
    $('fNgayBom').value = F.f.ngayBom;
    $('fSoLanRut').value = F.f.soLanRut;
    $('fThuHoach').value = F.f.thuHoach;
    const pestBox = $('pestChips');
    pestBox.innerHTML = PESTS.map(x => `<button type="button" class="chip${F.f.sauBenh.includes(x) ? ' selected' : ''}" data-v="${x}">${x}</button>`).join('');
    pestBox.querySelectorAll('.chip').forEach(b => b.onclick = () => {
      const i = F.f.sauBenh.indexOf(b.dataset.v);
      if (i >= 0) F.f.sauBenh.splice(i, 1); else F.f.sauBenh.push(b.dataset.v);
      b.classList.toggle('selected');
      setDirty();
    });
    $('fThoiTiet').value = F.f.thoiTiet;
    $('fGhiChu').value = F.f.ghiChu;
    SRC_FIELDS.forEach(renderSrc);
    renderPhotos();
  }

  function bindForm() {
    $('btnGps').onclick = () => {
      const p = PLOT_BY_MA.get(state.cur);
      measureGps((r, secs) => {
        state.gps = r; drawUser();
        $('gpsStatus').className = 'gps-status';
        $('gpsStatus').textContent = `🛰️ Đang đo (${secs}s): sai số ±${r.acc} m... đứng yên. Bấm lại để chốt ngay.`;
      }, r => {
        state.gps = r; drawUser();
        const inside = inPlot(p, r.lon, r.lat);
        const loc = locatePoint(r.lon, r.lat);
        state.form.gpsCheck = {
          lat: +r.lat.toFixed(7), lon: +r.lon.toFixed(7), acc: r.acc, inside,
          dist: inside ? 0 : Math.round(distToPlotEdge(p, r.lon, r.lat)),
          inOther: !inside && loc.containing ? loc.containing.ma : '',
          time: fmtNow().slice(11)
        };
        setDirty();
        renderGpsCheck();
        if (!inside) toast(state.form.gpsCheck.inOther ? `Bạn đang ở thửa ${state.form.gpsCheck.inOther}, không phải ${p.ma}!` : `Bạn đang ở ngoài thửa ${p.ma}`, 'warn', 6000);
      });
    };
    $('btnShowOnMap').onclick = () => {
      const p = PLOT_BY_MA.get(state.cur);
      switchTab('tab-map');
      setTimeout(() => state.map.fitBounds(state.polyLayers.get(p.ma).getBounds(), { maxZoom: 18 }), 80);
    };
    $('btnNow').onclick = () => { $('fSurveyTime').value = fmtNow(); state.form.surveyTime = $('fSurveyTime').value; updateLunar(); setDirty(); };
    $('fSurveyTime').oninput = () => { state.form.surveyTime = $('fSurveyTime').value; updateLunar(); setDirty(); };
    $('ndChips').querySelectorAll('.chip').forEach(b => b.onclick = () => {
      state.form.farmerMet = b.dataset.v === '1';
      renderNd();
      setDirty();
    });
    $('fNdName').oninput = () => { state.form.ndName = $('fNdName').value; setDirty(); };
    $('fNdPhone').oninput = () => { state.form.ndPhone = $('fNdPhone').value; setDirty(); };
    $('waterChips').querySelectorAll('.chip').forEach(b => b.onclick = () => { state.form.f.nuoc = b.dataset.v; renderWater(); setDirty(); });
    ['w1', 'w2', 'w3'].forEach((k, i) => { $(`fW${i + 1}`).oninput = () => { state.form.f[k] = $(`fW${i + 1}`).value; renderWater(); setDirty(); }; });
    $('fNgaySa').oninput = () => { state.form.f.ngaySa = $('fNgaySa').value.trim(); updateLunar(); touchSrc('ngaySa'); };
    const doLunar = () => {
      const txt = $('fLunarIn').value;
      if (!txt.trim()) return;
      const res = lunarInputToSolarStr(txt, $('fLunarLeap').checked, parseDMY($('fSurveyTime').value) || new Date());
      if (res.error) { toast(res.error, 'warn', 5000); return; }
      $('fNgaySa').value = res.value;
      state.form.f.ngaySa = res.value;
      $('fLunarIn').value = '';
      $('fLunarLeap').checked = false;
      updateLunar();
      touchSrc('ngaySa');
      toast(`🌙 Âm ${txt.trim()} → dương ${res.value}`);
    };
    $('btnLunar').onclick = doLunar;
    $('fLunarIn').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); doLunar(); } };
    $('fGiong').oninput = () => { const v = $('fGiong').value.trim(); state.form.f.giong = v || 'Chưa biết'; markChips('giongChips', state.form.f.giong); touchSrc('giong'); };
    $('awdChips').querySelectorAll('.chip').forEach(b => b.onclick = () => { state.form.f.awd = b.dataset.v; markChips('awdChips', b.dataset.v); touchSrc('awd'); });
    $('fNgayRut').oninput = () => { state.form.f.ngayRut = $('fNgayRut').value.trim(); touchSrc('awd'); };
    $('fNgayBom').oninput = () => { state.form.f.ngayBom = $('fNgayBom').value.trim(); touchSrc('awd'); };
    $('fSoLanRut').oninput = () => { state.form.f.soLanRut = $('fSoLanRut').value.trim(); touchSrc('awd'); };
    $('fThuHoach').oninput = () => { state.form.f.thuHoach = $('fThuHoach').value.trim(); touchSrc('thuHoach'); };
    $('fThoiTiet').oninput = () => { state.form.f.thoiTiet = $('fThoiTiet').value; setDirty(); };
    $('fGhiChu').oninput = () => { state.form.f.ghiChu = $('fGhiChu').value; setDirty(); };
    $('btnSave').onclick = saveForm;
  }

  // ---------- ẢNH ----------
  function loadImg(src) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Không đọc được ảnh')); i.src = src; });
  }
  async function addPhoto(key, file) {
    try {
      const url = URL.createObjectURL(file);
      const img = await loadImg(url);
      URL.revokeObjectURL(url);
      const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const p = PLOT_BY_MA.get(state.cur);
      const g = state.form.gpsCheck;
      const s = Math.max(0.6, w / 1280);
      const bh = Math.round(76 * s);
      ctx.fillStyle = 'rgba(7,20,13,0.82)';
      ctx.fillRect(0, h - bh, w, bh);
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.round(24 * s)}px sans-serif`;
      ctx.fillText(`ĐỢT 2 • ${p.ma} • KS: ${state.surveyor || '?'} • ${state.form.surveyTime}`, Math.round(12 * s), h - bh + Math.round(30 * s));
      ctx.fillStyle = '#fde047';
      ctx.font = `bold ${Math.round(20 * s)}px sans-serif`;
      const gpsTxt = g ? `GPS ${g.lon.toFixed(6)}, ${g.lat.toFixed(6)} (±${g.acc}m, ${g.inside ? 'trong thửa' : 'ngoài thửa ' + g.dist + 'm'})` : `Tâm thửa ${p.lon.toFixed(6)}, ${p.lat.toFixed(6)}`;
      ctx.fillText(gpsTxt, Math.round(12 * s), h - bh + Math.round(62 * s));
      const stamped = c.toDataURL('image/jpeg', 0.84);
      c.width = c.height = 0;
      const sc = surveyorCode(state.surveyor);
      state.form.photos[key] = { stamped, fileName: `Dot2_${p.ma}_${sc}_${key}.jpg` };
      setDirty();
      renderPhotos();
      toast(`📸 Đã đóng dấu ảnh ${key} (${Math.round(stamped.length * 0.75 / 1024)} KB)`);
    } catch (e) {
      toast('Lỗi ảnh: ' + e.message, 'error');
    }
  }

  // ---------- LƯU ----------
  async function saveForm() {
    if (!state.surveyor) { await promptSurveyor(); if (!state.surveyor) return; }
    const F = state.form;
    if (F.farmerMet == null) { toast('Chọn "Có gặp" hoặc "Không gặp" nông dân trước khi lưu', 'warn', 5000); document.querySelector('.nd-card').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (F.f.gd == null) { toast('Chọn giai đoạn sinh trưởng', 'warn'); return; }
    if (!F.f.nuoc) { toast('Chọn chế độ nước', 'warn'); return; }
    if (F.f.ngaySa && !parseDMY(F.f.ngaySa)) { toast('Ngày sạ phải dạng dd/mm/yyyy', 'warn'); return; }
    F.f.ngaySa = F.f.ngaySa ? normDMY(F.f.ngaySa) : '';
    if (!F.gpsCheck) {
      const ok = await ask('Chưa kiểm tra vị trí', 'Bạn chưa bấm <b>Kiểm tra vị trí (GPS)</b> để xác nhận đang ở đúng thửa. Vẫn lưu?', 'Vẫn lưu', 'Quay lại');
      if (!ok) return;
    } else if (!F.gpsCheck.inside && F.gpsCheck.dist > 30) {
      const ok = await ask('Có thể sai thửa', `Lần kiểm tra GPS cho thấy bạn ở <b>ngoài thửa ${state.cur}</b> ~${F.gpsCheck.dist} m${F.gpsCheck.inOther ? ` (đang ở thửa ${F.gpsCheck.inOther})` : ''}. Vẫn lưu cho ${state.cur}?`, 'Vẫn lưu', 'Quay lại');
      if (!ok) return;
    }
    const rec = {
      ...F,
      ma: state.cur,
      surveyor: state.surveyor,
      savedAt: new Date().toISOString(),
      syncedAt: (state.recs.get(state.cur) || {}).syncedAt || null
    };
    try {
      await dbPut(rec);
    } catch (e) {
      modal('❌ Chưa lưu được', `<p>Lỗi ghi bộ nhớ máy: ${esc(e.message || e)}</p><p>Nếu bộ nhớ đầy, hãy Nộp/lưu ZIP các thửa đã đo rồi thử lại. Dữ liệu vẫn còn trên màn hình.</p>`);
      return;
    }
    state.recs.set(rec.ma, rec);
    state.form = JSON.parse(JSON.stringify(rec));
    state.dirty = false;
    renderProgress();
    refreshMapStyles();
    renderForm();
    const next = PLOTS.map(p => p.ma).filter(m => !state.recs.has(m));
    modal(`✅ Đã lưu ${rec.ma}`, `<p>${rec.farmerMet ? '👨‍🌾 Có gặp nông dân.' : 'Không gặp nông dân.'} Đã cập nhật <b>${state.recs.size}/${PLOTS.length}</b> thửa.</p>`,
      [{ label: 'Ở lại', cls: 'btn-outline' },
       { label: '🗺️ Về bản đồ', cls: 'btn-outline', onClick: () => switchTab('tab-map') },
       ...(next.length ? [{ label: '📋 Thửa tiếp', onClick: () => switchTab('tab-list') }] : [])]);
  }

  // ---------- XUẤT EXCEL ----------
  function stageLabel(code) {
    const s = RICE_STAGES.find(x => x[0] === code);
    return s ? `${s[0]} - ${s[1]}` : '';
  }
  function srcText(src, d1Src) {
    if (src === 'ND') return 'Gặp ND';
    if (src === 'UL') return 'Ước lượng/Quan sát';
    if (src === 'D1') return `Giữ đợt 1 (${d1Src || 'không rõ'})`;
    return '';
  }
  function buildRows(recs) {
    return recs.map(r => {
      const p = PLOT_BY_MA.get(r.ma), d1 = p.d1, f = r.f, s = r.src || {};
      const ws = [f.w1, f.w2, f.w3].filter(x => x !== '' && x != null).map(Number).filter(x => !isNaN(x));
      const wAvg = f.nuoc === '1' && ws.length ? +(ws.reduce((a, b) => a + b, 0) / ws.length).toFixed(1) : (f.nuoc === '1' ? '' : 0);
      const changes = [];
      if (f.ngaySa !== d1.ngaySa) changes.push(`Ngày sạ ${d1.ngaySa || 'trống'} → ${f.ngaySa || 'trống'}`);
      if (f.giong !== d1.giong) changes.push(`Giống ${d1.giong} → ${f.giong}`);
      if (f.pp !== d1.pp) changes.push(`PP ${d1.pp || '?'} → ${f.pp}`);
      const g = r.gpsCheck;
      const photoNames = PHOTO_TYPES.map(([k]) => (r.photos[k] ? r.photos[k].fileName : ''));
      return {
        // --- Các cột theo mẫu phiếu StarFarm NISAR ---
        'STT (GPS)': r.ma,
        'X': p.lon,
        'Y': p.lat,
        'Ngày và giờ khảo sát (dd/mm/yy hh:mm)': r.surveyTime,
        'Giai đoạn sinh trưởng': f.gd,
        'Chế độ ngập nước': f.nuoc,
        'Chiều cao mực nước (cm, trung bình 3 lần đo)': wAvg,
        'Ngày sạ/cấy (dd/mm/yyyy)': f.ngaySa,
        'Ghi chú - Note (giống lúa và phương pháp sạ/cấy)': `${f.giong || 'Chưa biết'} - ${f.pp || 'Chưa biết'}${f.sauBenh.length ? ` (${f.sauBenh.join(', ')})` : ''}`,
        'Nguồn ngày sạ (Ước lượng / Gặp ND / phiếu giấy)': srcText(s.ngaySa, d1.nguonSa),
        'Ghi chú thời tiết': f.thoiTiet,
        // --- Cột bổ sung đợt 2 ---
        'Đợt khảo sát': ROUND,
        'Diện tích thửa (ha)': p.dt_ha,
        'Giai đoạn (tên)': stageLabel(f.gd),
        'Ngày sạ âm lịch (dd/mm ÂL)': formatLunarFromSolarStr(f.ngaySa).replace(' ÂL', ''),
        'Số ngày sau sạ (NSS)': (() => { const a = parseDMY(f.ngaySa), b = parseDMY(r.surveyTime); return a && b ? Math.round((b - a) / 86400000) : ''; })(),
        'Độ tin cậy ngày sạ': f.ngaySa ? confidence(s.ngaySa, d1.nguonSa) : 'Thấp',
        'Giống lúa': f.giong,
        'Độ tin cậy giống': f.giong && f.giong !== 'Chưa biết' ? confidence(s.giong, d1.nguonSa) : 'Thấp',
        'Phương pháp sạ/cấy': f.pp,
        'Độ tin cậy phương pháp': f.pp ? confidence(s.pp, d1.nguonSa) : 'Thấp',
        'Mực nước lần 1/2/3 (cm)': f.nuoc === '1' ? [f.w1, f.w2, f.w3].join(' / ') : '',
        'AWD (tưới ướt khô xen kẽ)': f.awd,
        'Ngày rút nước gần nhất': f.ngayRut,
        'Ngày vô nước gần nhất': f.ngayBom,
        'Số lần rút nước từ đầu vụ': f.soLanRut,
        'Độ tin cậy AWD': f.awd ? confidence(s.awd) : 'Thấp',
        'Dự kiến ngày thu hoạch': f.thuHoach,
        'Độ tin cậy ngày thu hoạch': f.thuHoach ? confidence(s.thuHoach) : '',
        'Sâu bệnh': f.sauBenh.join(', '),
        'Ghi chú thêm': f.ghiChu,
        'Gặp nông dân': r.farmerMet ? 'Có' : 'Không',
        'Tên nông dân': r.farmerMet ? r.ndName || '' : '',
        'SĐT nông dân': r.farmerMet ? r.ndPhone || '' : '',
        'Kiểm tra vị trí': g ? (g.inside ? 'Trong thửa' : `Ngoài thửa ${g.dist} m${g.inOther ? ' (ở ' + g.inOther + ')' : ''}`) : 'Chưa kiểm tra',
        'GPS_X đứng đo': g ? g.lon : '',
        'GPS_Y đứng đo': g ? g.lat : '',
        'GPS sai số (m)': g ? g.acc : '',
        'Đợt 1 - Giai đoạn': d1.gd != null ? d1.gd : d1.gdText,
        'Đợt 1 - Ngày sạ': d1.ngaySa,
        'Đợt 1 - Nguồn ngày sạ': d1.nguonSa,
        'Thay đổi so với đợt 1': changes.join('; '),
        'Người khảo sát': r.surveyor,
        'Mã người KS': surveyorCode(r.surveyor),
        'Ảnh Tổng quan': photoNames[0],
        'Ảnh Cận 1': photoNames[1],
        'Ảnh Cận 2': photoNames[2]
      };
    });
  }
  function sortedRecs(list) {
    return list.slice().sort((a, b) => a.ma.localeCompare(b.ma, undefined, { numeric: true }));
  }
  function xlsxBuffer(recs) {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(buildRows(recs));
    ws['!cols'] = Object.keys(buildRows(recs.slice(0, 1))[0] || {}).map(k => ({ wch: Math.min(40, Math.max(10, k.length)) }));
    XLSX.utils.book_append_sheet(wb, ws, 'DongThap_Dot2');
    return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  }
  function csvString(recs) {
    return '﻿' + XLSX.utils.sheet_to_csv(XLSX.utils.json_to_sheet(buildRows(recs)));
  }
  function geojsonString(recs) {
    const rows = new Map(buildRows(recs).map(r => [r['STT (GPS)'], r]));
    return JSON.stringify({
      type: 'FeatureCollection',
      features: PLOTS.map(p => ({
        type: 'Feature',
        properties: { ma: p.ma, dt_ha: p.dt_ha, ...(rows.get(p.ma) || { 'Đợt khảo sát': 'chưa cập nhật' }) },
        geometry: { type: 'Polygon', coordinates: p.rings }
      }))
    });
  }
  function kmlString(recs) {
    const done = new Set(recs.map(r => r.ma));
    const pm = PLOTS.map(p => `<Placemark><name>${p.ma}</name><description>${done.has(p.ma) ? 'Đã cập nhật đợt 2' : 'Chưa cập nhật'}</description><Polygon><outerBoundaryIs><LinearRing><coordinates>${p.rings[0].map(c => c.join(',')).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`).join('');
    return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Đồng Tháp đợt 2</name>${pm}</Document></kml>`;
  }
  const dataUrlBytes = (u) => { const b = atob(u.split(',')[1]); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
  function addPhotos(zip, recs) {
    const folder = zip.folder('Anh_Co_Code');
    recs.forEach(r => PHOTO_TYPES.forEach(([k]) => {
      const ph = r.photos[k];
      if (ph && ph.stamped) folder.file(ph.fileName, dataUrlBytes(ph.stamped), { compression: 'STORE' });
    }));
  }
  const prefixFor = (recs) => `KhaoSatLua_Dot2_DT_${surveyorCode(state.surveyor)}_${fileStamp()}_${recs.length}thua`;
  const rangeTag = (recs) => { const s = sortedRecs(recs); return s.length === 1 ? s[0].ma : `${s[0].ma}-${s[s.length - 1].ma}`; };
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }

  // ---------- NỘP VỀ KHO CHUNG ----------
  const isSynced = (r) => !!(r.syncedAt && r.syncedAt >= r.savedAt);
  function blobToB64(blob) {
    return new Promise((res, rej) => { const fr = new FileReader(); fr.onloadend = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
  }
  async function postGas(payload) {
    const url = localStorage.getItem('ksl_gasWebAppUrl') || DEFAULT_GAS_URL;
    const body = JSON.stringify(payload);
    let last;
    for (let i = 1; i <= 3; i++) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 300000);
      try {
        const resp = await fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctrl.signal });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const j = JSON.parse(await resp.text());
        if (!j.ok) { const e = new Error('Máy chủ báo lỗi: ' + (j.error || '')); e.fatal = true; throw e; }
        return j;
      } catch (e) {
        last = e.name === 'AbortError' ? new Error('Quá thời gian chờ (mạng yếu)') : e;
        if (e.fatal || i === 3) break;
        await new Promise(r => setTimeout(r, 2000 * i));
      } finally { clearTimeout(t); }
    }
    throw last;
  }
  function showProgress(title, pct, steps) {
    $('progressBox').hidden = false;
    $('pbTitle').textContent = title;
    $('pbPct').textContent = Math.round(pct) + '%';
    $('pbBar').style.width = Math.min(100, pct) + '%';
    $('pbSteps').innerHTML = steps.map(s => `<div class="${s.st === 'done' ? 'step-done' : s.st === 'err' ? 'step-err' : s.st === 'run' ? 'step-run' : 'muted'}">${s.st === 'done' ? '✅' : s.st === 'err' ? '❌' : s.st === 'run' ? '⏳' : '•'} ${esc(s.text)}</div>`).join('');
  }
  async function upload() {
    if (state.uploading) return;
    if (!state.surveyor) { await promptSurveyor(); if (!state.surveyor) return; }
    let recs = sortedRecs(Array.from(state.recs.values()).filter(r => !isSynced(r)));
    if (!recs.length) {
      if (!state.recs.size) { toast('Chưa lưu thửa nào', 'warn'); return; }
      if (!(await ask('Đã nộp đủ', `Cả ${state.recs.size} thửa đã được máy chủ xác nhận. Nộp lại toàn bộ?`, '🔁 Nộp lại'))) return;
      recs = sortedRecs(Array.from(state.recs.values()));
    }
    // chia gói ~4 MB ảnh, tối đa 8 thửa/gói
    const batches = [];
    let cur = [], bytes = 0;
    recs.forEach(r => {
      const b = 3000 + PHOTO_TYPES.reduce((s, [k]) => s + (r.photos[k] ? r.photos[k].stamped.length * 0.75 : 0), 0);
      if (cur.length && (bytes + b > 4 * 1024 * 1024 || cur.length >= 8)) { batches.push(cur); cur = []; bytes = 0; }
      cur.push(r); bytes += b;
    });
    if (cur.length) batches.push(cur);
    const steps = batches.map((b, i) => ({ text: `Gói ${i + 1}/${batches.length}: ${rangeTag(b)} (${b.length} thửa)`, st: '' }));
    steps.push({ text: 'Bảng Excel các thửa nộp lần này', st: '' });
    state.uploading = true;
    let wake = null;
    try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (_) {}
    toast('📶 Đang nộp — giữ màn hình mở!', 'warn', 5000);
    const ok = [], fail = [];
    try {
      for (let i = 0; i < batches.length; i++) {
        const b = batches[i];
        steps[i].st = 'run';
        showProgress(`Đang nộp gói ${i + 1}/${batches.length}...`, (i / (batches.length + 1)) * 100, steps);
        try {
          const zip = new JSZip();
          zip.file(`${prefixFor(b)}_${rangeTag(b)}.csv`, csvString(b));
          addPhotos(zip, b);
          const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
          const zipName = `${prefixFor(b)}_${rangeTag(b)}${batches.length > 1 ? `_Goi${pad(i + 1)}of${pad(batches.length)}` : ''}_Anh.zip`;
          const res = await postGas({ zipName, zipBase64: await blobToB64(blob), surveyor: state.surveyor, round: ROUND, part: i + 1, parts: batches.length });
          if (!(res.result && (res.result.zipId || res.result.zipUrl))) throw new Error('Máy chủ không xác nhận đã lưu');
          const now = new Date().toISOString();
          for (const r of b) { r.syncedAt = now; await dbPut(r); }
          ok.push(...b);
          steps[i].st = 'done';
        } catch (e) {
          steps[i].st = 'err';
          steps[i].text += ' — ' + e.message;
          fail.push(...b);
          if (e.fatal) {
            for (let j = i + 1; j < batches.length; j++) { steps[j].st = 'err'; fail.push(...batches[j]); }
            break;
          }
        }
      }
      const last = steps.length - 1;
      if (ok.length) {
        steps[last].st = 'run';
        steps[last].text = `Bảng Excel ${ok.length} thửa (${rangeTag(ok)})`;
        showProgress('Đang nộp bảng Excel...', 95, steps);
        try {
          const xb = new Blob([xlsxBuffer(sortedRecs(ok))]);
          const res = await postGas({ xlsxName: `${prefixFor(ok)}_${rangeTag(ok)}.xlsx`, xlsxBase64: await blobToB64(xb), surveyor: state.surveyor, round: ROUND });
          steps[last].st = res.result && res.result.xlsxUrl ? 'done' : 'err';
        } catch (e) { steps[last].st = 'err'; steps[last].text += ' — ' + e.message + ' (dữ liệu vẫn có trong CSV của từng gói)'; }
      } else { steps[last].st = 'err'; }
      showProgress(fail.length ? `⚠️ Đã nộp ${ok.length}/${recs.length} thửa — ${fail.length} thửa chưa qua, bấm NỘP lại` : `🎉 Đã nộp xong ${ok.length} thửa!`, fail.length ? 99 : 100, steps);
      if (fail.length) toast(`Chưa nộp được: ${fail.map(r => r.ma).join(', ')}. Kiểm tra mạng rồi bấm NỘP lại.`, 'error', 9000);
      renderExportSummary();
    } finally {
      state.uploading = false;
      try { if (wake) await wake.release(); } catch (_) {}
    }
  }
  function renderExportSummary() {
    const all = Array.from(state.recs.values());
    const nd = all.filter(r => r.farmerMet);
    const pend = all.filter(r => !isSynced(r));
    const hiSow = PLOTS.filter(p => { const r = state.recs.get(p.ma); return r ? (r.src.ngaySa === 'ND' || (r.src.ngaySa === 'D1' && p.d1.nguonSa === 'Gặp ND')) : p.d1.nguonSa === 'Gặp ND'; }).length;
    const outside = all.filter(r => r.gpsCheck && !r.gpsCheck.inside).map(r => r.ma);
    const noCheck = all.filter(r => !r.gpsCheck).map(r => r.ma);
    $('exportSummary').innerHTML = `
      <div>🌾 Đã cập nhật: <b>${all.length}/${PLOTS.length}</b> thửa • 👨‍🌾 Gặp nông dân: <b>${nd.length}</b></div>
      <div>🌱 Ngày sạ tin cậy cao (gặp ND): <b>${hiSow}/${PLOTS.length}</b> thửa</div>
      <div>☁️ Chưa nộp: <b>${pend.length}</b>${pend.length ? ` (${sortedRecs(pend).map(r => r.ma).join(', ')})` : ''}</div>
      ${outside.length ? `<div style="color:#fca5a5">⚠️ GPS ngoài thửa: ${outside.join(', ')}</div>` : ''}
      ${noCheck.length ? `<div style="color:#fdba74">• Chưa kiểm tra GPS: ${noCheck.join(', ')}</div>` : ''}`;
  }

  // ---------- NGƯỜI KHẢO SÁT ----------
  function promptSurveyor() {
    return new Promise(res => {
      modal('👤 Tên người khảo sát', `<input type="text" id="svName" class="input" placeholder="VD: Phạm Văn Tèo" value="${esc(state.surveyor)}" />`, [
        { label: 'Lưu', onClick: () => {
          const v = (document.getElementById('svName').value || '').trim();
          if (v) { state.surveyor = v; localStorage.setItem('ksl2_surveyor', v); }
          $('surveyorLabel').textContent = state.surveyor || 'Nhập tên';
          res();
        } }
      ]);
      setTimeout(() => document.getElementById('svName')?.focus(), 50);
    });
  }

  // ---------- KHỞI ĐỘNG ----------
  async function boot() {
    if (!PLOTS.length) { document.body.innerHTML = '<p style="padding:20px">Không tải được dữ liệu thửa đợt 1.</p>'; return; }
    await dbOpen();
    (await dbAll()).forEach(r => state.recs.set(r.ma, r));
    $('surveyorLabel').textContent = state.surveyor || 'Nhập tên';
    $('btnSurveyor').onclick = promptSurveyor;
    document.querySelectorAll('.nav-btn').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
    $('listFilter').querySelectorAll('.chip').forEach(b => b.onclick = () => {
      state.listFilter = b.dataset.f;
      $('listFilter').querySelectorAll('.chip').forEach(x => x.classList.toggle('selected', x === b));
      renderList();
    });
    bindForm();
    $('btnUpload').onclick = upload;
    $('btnZip').onclick = async () => {
      const recs = sortedRecs(Array.from(state.recs.values()));
      if (!recs.length) { toast('Chưa lưu thửa nào', 'warn'); return; }
      const zip = new JSZip();
      const pf = prefixFor(recs);
      zip.file(`${pf}.xlsx`, xlsxBuffer(recs));
      zip.file(`${pf}_ThuaDot2.geojson`, geojsonString(recs));
      zip.file(`${pf}_ThuaDot2.kml`, kmlString(recs));
      addPhotos(zip, recs);
      download(await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), `${pf}.zip`);
    };
    $('btnExcel').onclick = () => {
      const recs = sortedRecs(Array.from(state.recs.values()));
      if (!recs.length) { toast('Chưa lưu thửa nào', 'warn'); return; }
      download(new Blob([xlsxBuffer(recs)]), `${prefixFor(recs)}.xlsx`);
    };
    window.addEventListener('beforeunload', (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });
    initMap();
    renderProgress();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (_) {}
    // Dùng chung service worker của app chính (lưu sẵn để dùng khi mất mạng)
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('../sw.js?v=4.5', { scope: '../' }).catch(() => {});
    }
    if (!state.surveyor) promptSurveyor();
  }
  document.addEventListener('DOMContentLoaded', boot);
})();
