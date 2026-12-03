/* App khảo sát lúa theo đợt (đợt 2, 3, … đến hết vụ Đông Xuân)
 * Tỉnh, số đợt, ranh thửa và số liệu đợt trước nằm trong data/plots.js (window.KSL_CFG),
 * sinh bằng tools/tao_du_lieu_dot.py. Quay lại đúng các thửa đã chốt để cập nhật thông tin.
 * Nguyên tắc tin cậy: thông tin hỏi trực tiếp nông dân (👨‍🌾) = CAO;
 * quan sát/ước lượng (👁) = TRUNG BÌNH; giữ từ đợt trước = theo nguồn đợt trước; trống = THẤP.
 */
(function () {
  'use strict';

  // ---------- TỈNH, CÁC ĐỢT, SỐ LIỆU ĐÃ CHỐT ----------
  // data/plots.js: ranh thửa + số liệu các đợt đã chốt và phát hành (CFG.chot[đợt][mã thửa]).
  // Máy còn giữ các đợt chốt trên chính máy / nhập từ file Excel (localStorage), ghi đè lên bản phát hành.
  const CFG = window.KSL_CFG || {};
  const TINH = CFG.maTinh || 'XX';
  const DOT_MIN = CFG.dotDau || 2, DOT_MAX = CFG.dotCuoi || 9;
  const CHOT_KEY = (r) => `ksl_chot_${TINH}_${r}`;
  const ROUND_KEY = `ksl_dot_${TINH}`;
  function readLocalChot(r) { try { return JSON.parse(localStorage.getItem(CHOT_KEY(r)) || 'null'); } catch (_) { return null; } }
  function loadChot() {
    const out = {};
    for (let r = 1; r <= DOT_MAX; r++) {
      const pub = (CFG.chot || {})[r] || null, loc = readLocalChot(r);
      if (pub || loc) out[r] = { rows: Object.assign({}, pub || {}, (loc && loc.rows) || {}), pub: !!pub, loc };
    }
    return out;
  }
  const CHOT = loadChot();
  const LAST_CHOT = Math.max(0, ...Object.keys(CHOT).map(Number));
  function pickRound() {
    const q = Number(new URLSearchParams(location.search).get('dot'));
    let saved = 0; try { saved = Number(localStorage.getItem(ROUND_KEY)) || 0; } catch (_) {}
    const r = q || Math.max(saved, LAST_CHOT + 1);
    return Math.min(DOT_MAX, Math.max(DOT_MIN, r));
  }
  const ROUND = pickRound();
  try { localStorage.setItem(ROUND_KEY, ROUND); } catch (_) {}
  const PREV = ROUND - 1;
  const DB_NAME = (CFG.dbNames || {})[ROUND] || `KSL_${TINH}_Dot${ROUND}_v1`;
  const EMPTY_D = { ngayKS: '', gd: null, gdText: '', nuoc: '', mucNuoc: '', ngaySa: '', nguonSa: '', giong: 'Chưa biết', pp: '', sauBenh: '', ghiChu: '', thoiTiet: '' };
  const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbxm1wvub6wh1WH3Mg3-dqgBsOHWOsrdcNu8fNjvha2-2vfcTZqClMVUy6e-U730KV666w/exec';
  // Số liệu tham khảo của mỗi thửa = đợt gần nhất (trước đợt đang làm) có số liệu của thửa đó
  const PLOTS = (CFG.plots || []).map(p => {
    let d = null, dDot = null;
    for (let r = 1; r < ROUND; r++) if (CHOT[r] && CHOT[r].rows[p.ma]) { d = CHOT[r].rows[p.ma]; dDot = r; }
    return Object.assign({}, p, { d1: Object.assign({}, EMPTY_D, d || {}), d1Dot: dDot });
  });
  const PLOT_BY_MA = new Map(PLOTS.map(p => [p.ma, p]));

  const RICE_STAGES = [
    [0, 'Chưa sạ / Làm đất'], [1, 'Nảy mầm'], [2, 'Mạ'], [3, 'Đẻ nhánh'], [4, 'Nhảy chồi'],
    [5, 'Phân đòng'], [6, 'Làm đòng'], [7, 'Trổ cờ'], [8, 'Trổ bông'], [9, 'Ngậm sữa'],
    [10, 'Chín sữa'], [11, 'Đỏ đuôi'], [12, 'Chín'], [13, 'Đã thu hoạch']
  ];
  const VARIETIES = ['Chưa biết', 'OM18', 'OM5451', 'OM5454', 'Đài Thơm 8', 'OM380', 'ST25', 'ST24', 'IR50404', 'Jasmine 85'];
  const METHODS = ['Drone', 'Sạ hàng', 'Sạ lan', 'Cấy', 'Chưa biết'];
  const PHOTO_TYPES = [['TongQuan', 'Tổng quan'], ['Can1', 'Cận 1'], ['Can2', 'Cận 2']];
  const FORM_HEADERS = CFG.headers || ['STT\n(GPS)', 'X', 'Y', 'Ngày và giờ khảo sát\n(dd/mm/yy hh:mm)', 'Giai đoạn sinh trưởng', 'Chế độ ngập nước', 'Chiều cao mực nước (cm, trung bình 3 lần đo)', 'Ngày sạ/cấy\nsowing/transplanting date (if any)\ndd/mm/yy', 'Ghi chú -Note (giống lúa và phương pháp sạ/cấy)', 'Nguồn ngày sạ\n(Ước lượng / Gặp ND / phiếu giấy)', 'Ghi chú thời tiết'];
  const COL_WIDTHS = [14, 12, 13, 18, 48, 19, 16, 20, 26, 22, 32];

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
  // Giống hệt app đợt 1 (getSurveyorCode): "Phạm Văn Tèo" → "TeoPV"
  function surveyorCode(fullName) {
    const clean = String(fullName || "").trim().normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/đ/g, "d").replace(/Đ/g, "D").replace(/[^a-zA-Z0-9\s]/g, " ").trim();
    if (!clean) return "KS";
    const parts = clean.split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase() + parts[0].slice(1, 10);
    const lastName = parts[parts.length - 1];
    const initials = parts.slice(0, -1).map(p => p.charAt(0).toUpperCase()).join("");
    return (lastName.charAt(0).toUpperCase() + lastName.slice(1) + initials).slice(0, 14);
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

  function dbDel(ma) {
    return new Promise((res, rej) => {
      const q = state.db.transaction('rec', 'readwrite').objectStore('rec').delete(ma);
      q.onsuccess = () => res();
      q.onerror = () => rej(q.error);
    });
  }
  function dbClear() {
    return new Promise((res, rej) => {
      const q = state.db.transaction('rec', 'readwrite').objectStore('rec').clear();
      q.onsuccess = () => res();
      q.onerror = () => rej(q.error);
    });
  }

  // ---------- TRẠNG THÁI THỬA ----------
  function plotStatus(ma) {
    const r = state.recs.get(ma);
    if (!r) return 'todo';
    return r.f.nguonSa === 'Gặp ND' ? 'nd' : 'done';
  }
  const STATUS_STYLE = {
    todo: { color: '#fdba74', fillColor: '#ea580c', label: 'Chưa đi', badge: 'b-todo' },
    done: { color: '#7dd3fc', fillColor: '#0284c7', label: 'Đã cập nhật', badge: 'b-done' },
    nd: { color: '#bbf7d0', fillColor: '#22c55e', label: 'Ngày sạ Gặp ND', badge: 'b-nd' }
  };
  // Còn thiếu gì cần hỏi nông dân (cột H, I, J)
  function missingReasons(p) {
    const r = state.recs.get(p.ma);
    const ngaySa = r ? r.f.ngaySa : p.d1.ngaySa;
    const nguon = r ? r.f.nguonSa : p.d1.nguonSa;
    const giong = r ? r.f.giong : p.d1.giong;
    const why = [];
    if (!ngaySa) why.push('chưa có ngày sạ');
    else if (nguon !== 'Gặp ND') why.push('ngày sạ chưa hỏi ND');
    if (!giong || giong === 'Chưa biết') why.push('chưa biết giống');
    return why;
  }
  const noteText = (f) => `${f.giong || 'Chưa biết'} - ${f.pp || 'Chưa biết'}${f.noteExtra ? ` (${f.noteExtra})` : ''}`;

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
    if (id === 'tab-export') { renderExportSummary(); renderChot(); }
    window.scrollTo({ top: 0 });
  }

  // ---------- TIẾN ĐỘ ----------
  function renderProgress() {
    const done = state.recs.size;
    const nd = Array.from(state.recs.values()).filter(r => r.f.nguonSa === 'Gặp ND').length;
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
      ? 'Thửa chưa đi và còn thiếu thông tin (ngày sạ chưa hỏi ND, chưa biết giống) xếp lên đầu.'
      : `${items.length} thửa`;
    $('plotList').innerHTML = items.map(it => {
      const s = STATUS_STYLE[it.st];
      return `<div class="card plot-item">
        <div class="pi-main">
          <div><span class="pi-ma">${it.p.ma}</span> <span class="badge ${s.badge}">${s.label}</span>
            <span class="muted small">${it.p.dt_ha} ha${it.dist != null ? ` • ${it.dist < 1000 ? Math.round(it.dist) + ' m' : (it.dist / 1000).toFixed(1) + ' km'}` : ''}</span></div>
          ${it.why.length ? `<div class="pi-why">Cần hỏi ND: ${it.why.join(', ')}</div>` : '<div class="pi-why" style="color:#4ade80">Ngày sạ & giống đã hỏi ND</div>'}
        </div>
        <a class="btn btn-blue" target="_blank" rel="noopener" href="${navUrl(it.p)}">🛵</a>
        <button type="button" class="btn btn-yellow" data-open="${it.p.ma}">Mở</button>
      </div>`;
    }).join('');
    $('plotList').querySelectorAll('[data-open]').forEach(b => b.onclick = () => openPlot(b.dataset.open));
  }
  const navUrl = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(6)},${p.lon.toFixed(6)}&travelmode=two-wheeler`;

  // ---------- PHIẾU ----------
  // Cột A, B, C (mã thửa, X, Y) giữ nguyên đợt 1. Cập nhật theo hiện trạng: D, E, F, G, K.
  // H, I, J lấy sẵn từ đợt 1 và sửa lại khi hỏi được nông dân.
  function emptyForm(p) {
    const d1 = p.d1;
    return {
      surveyTime: fmtNow(),
      f: {
        gd: null, nuoc: '', w1: '', w2: '', w3: '',
        ngaySa: d1.ngaySa || '',
        nguonSa: d1.ngaySa ? (d1.nguonSa || 'Ước lượng') : '',
        giong: d1.giong || 'Chưa biết', pp: d1.pp || '', noteExtra: d1.sauBenh || '',
        thoiTiet: ''
      },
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
    state.dirty = false;
    renderForm();
    refreshMapStyles();
    switchTab('tab-form');
    showMini(p);
  }
  function setDirty() { state.dirty = true; }

  function renderD1(p) {
    const d = p.d1;
    $('d1Dot').textContent = p.d1Dot ? `đợt ${p.d1Dot}` : 'đợt trước';
    if (!p.d1Dot) { $('d1Box').innerHTML = `<p class="muted">Chưa có số liệu các đợt trước cho thửa này. Tọa độ: ${p.lon.toFixed(6)}, ${p.lat.toFixed(6)}</p>`; return; }
    const gd = d.gd != null ? `${d.gd} – ${(RICE_STAGES.find(s => s[0] === d.gd) || [, ''])[1]}${d.gdText ? ` (${esc(d.gdText)})` : ''}` : '—';
    const nuoc = { '1': '1 Ngập', '2.1': '2.1 Bùn lầy', '2.2': '2.2 Khô' }[d.nuoc] || d.nuoc || '—';
    const conf = d.nguonSa === 'Gặp ND' ? '<span class="conf-hi">Gặp ND</span>' : d.nguonSa ? `<span class="conf-mid">${esc(d.nguonSa)}</span>` : '<span class="conf-lo">không rõ</span>';
    $('d1Box').innerHTML = `<table>
      <tr><td>X, Y (giữ nguyên)</td><td>${p.lon.toFixed(6)}, ${p.lat.toFixed(6)}</td></tr>
      <tr><td>Ngày khảo sát</td><td>${esc(d.ngayKS)}</td></tr>
      <tr><td>Giai đoạn • Nước</td><td>${gd} • ${nuoc}${d.mucNuoc !== '' ? ` (${d.mucNuoc} cm)` : ''}</td></tr>
      <tr><td>Ngày sạ (H, J)</td><td>${esc(d.ngaySa) || '<span class="conf-lo">trống</span>'} ${d.ngaySa ? `(${esc(formatLunarFromSolarStr(d.ngaySa))})` : ''} • ${conf}</td></tr>
      <tr><td>Ghi chú (I)</td><td>${esc(d.ghiChu) || '—'}</td></tr>
      ${d.thoiTiet ? `<tr><td>Thời tiết (K)</td><td>${esc(d.thoiTiet)}</td></tr>` : ''}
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
  function updateLunar() {
    const v = $('fNgaySa').value.trim();
    $('lunarText').textContent = formatLunarFromSolarStr(v) || '—';
    const sow = parseDMY(v), sv = parseDMY($('fSurveyTime').value);
    $('dasText').textContent = sow && sv ? `• ${Math.round((sv - sow) / 86400000)} ngày sau sạ` : '';
  }
  function waterAvg(F) {
    if (F.nuoc !== '1') return F.nuoc ? 0 : '';
    const ws = [F.w1, F.w2, F.w3].filter(x => x !== '' && x != null).map(Number).filter(x => !isNaN(x));
    return ws.length ? +(ws.reduce((a, b) => a + b, 0) / ws.length).toFixed(1) : '';
  }
  function renderWater() {
    const F = state.form.f;
    markChips('waterChips', F.nuoc);
    $('waterLevelBox').hidden = F.nuoc !== '1';
    const avg = waterAvg(F);
    $('waterAvg').textContent = F.nuoc === '1' ? (avg !== '' ? `➡ Cột G: ${avg} cm` : 'Nhập 3 lần đo') : (F.nuoc ? '➡ Cột G: 0 (không ngập)' : '');
  }
  function renderNote() { $('notePreview').textContent = noteText(state.form.f); }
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
    $('delMa').textContent = p.ma;
    $('btnDelRec').hidden = !state.recs.has(p.ma);
    const st = STATUS_STYLE[plotStatus(p.ma)];
    $('fStatus').className = 'badge ' + st.badge;
    $('fStatus').textContent = st.label;
    $('btnNav').href = navUrl(p);
    renderD1(p);
    renderGpsCheck();
    $('fSurveyTime').value = F.surveyTime;
    chipGroup('stageChips', RICE_STAGES.map(s => s[0]), F.f.gd, v => { F.f.gd = Number(v); markChips('stageChips', v); setDirty(); },
      v => `${v} ${RICE_STAGES[v][1]}`);
    renderWater();
    ['w1', 'w2', 'w3'].forEach((k, i) => { $(`fW${i + 1}`).value = F.f[k]; });
    $('fNgaySa').value = F.f.ngaySa;
    updateLunar();
    markChips('srcChips', F.f.nguonSa);
    chipGroup('giongChips', VARIETIES, F.f.giong, v => { F.f.giong = v; $('fGiong').value = ''; markChips('giongChips', v); renderNote(); setDirty(); });
    $('fGiong').value = VARIETIES.includes(F.f.giong) ? '' : F.f.giong;
    chipGroup('ppChips', METHODS, F.f.pp, v => { F.f.pp = v; markChips('ppChips', v); renderNote(); setDirty(); });
    $('fNoteExtra').value = F.f.noteExtra || '';
    renderNote();
    markChips('rainChips', '');
    $('fThoiTiet').value = F.f.thoiTiet;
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
    $('waterChips').querySelectorAll('.chip').forEach(b => b.onclick = () => { state.form.f.nuoc = b.dataset.v; renderWater(); setDirty(); });
    ['w1', 'w2', 'w3'].forEach((k, i) => { $(`fW${i + 1}`).oninput = () => { state.form.f[k] = $(`fW${i + 1}`).value; renderWater(); setDirty(); }; });
    $('fNgaySa').oninput = () => { state.form.f.ngaySa = $('fNgaySa').value.trim(); updateLunar(); setDirty(); };
    const doLunar = () => {
      const txt = $('fLunarIn').value;
      if (!txt.trim()) return;
      const res = lunarInputToSolarStr(txt, $('fLunarLeap').checked, parseDMY($('fSurveyTime').value) || new Date());
      if (res.error) { toast(res.error, 'warn', 5000); return; }
      $('fNgaySa').value = res.value;
      state.form.f.ngaySa = res.value;
      $('fLunarIn').value = '';
      $('fLunarLeap').checked = false;
      // Nông dân nói ngày âm → mặc định nguồn là Gặp ND
      state.form.f.nguonSa = 'Gặp ND';
      markChips('srcChips', 'Gặp ND');
      updateLunar();
      setDirty();
      toast(`🌙 Âm ${txt.trim()} → dương ${res.value} • Nguồn: Gặp ND`);
    };
    $('btnLunar').onclick = doLunar;
    $('fLunarIn').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); doLunar(); } };
    $('srcChips').querySelectorAll('.chip').forEach(b => b.onclick = () => { state.form.f.nguonSa = b.dataset.v; markChips('srcChips', b.dataset.v); setDirty(); });
    $('fGiong').oninput = () => { const v = $('fGiong').value.trim(); state.form.f.giong = v || 'Chưa biết'; markChips('giongChips', state.form.f.giong); renderNote(); setDirty(); };
    $('fNoteExtra').oninput = () => { state.form.f.noteExtra = $('fNoteExtra').value.trim(); renderNote(); setDirty(); };
    $('rainChips').querySelectorAll('.chip').forEach(b => b.onclick = () => {
      const sv = parseDMY($('fSurveyTime').value) || new Date();
      const d = new Date(sv);
      if (b.dataset.v === 'yesterday') d.setDate(d.getDate() - 1);
      const dStr = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
      state.form.f.thoiTiet = b.dataset.v === 'none' ? '' : `Mưa ngày ${dStr}`;
      $('fThoiTiet').value = state.form.f.thoiTiet;
      markChips('rainChips', b.dataset.v);
      setDirty();
    });
    $('fThoiTiet').oninput = () => { state.form.f.thoiTiet = $('fThoiTiet').value; markChips('rainChips', ''); setDirty(); };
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
      ctx.fillText(`ĐỢT ${ROUND} • ${p.ma} • KS: ${state.surveyor || '?'} • ${state.form.surveyTime}`, Math.round(12 * s), h - bh + Math.round(30 * s));
      ctx.fillStyle = '#fde047';
      ctx.font = `bold ${Math.round(20 * s)}px sans-serif`;
      const gpsTxt = g ? `GPS ${g.lon.toFixed(6)}, ${g.lat.toFixed(6)} (±${g.acc}m, ${g.inside ? 'trong thửa' : 'ngoài thửa ' + g.dist + 'm'})` : `Tâm thửa ${p.lon.toFixed(6)}, ${p.lat.toFixed(6)}`;
      ctx.fillText(gpsTxt, Math.round(12 * s), h - bh + Math.round(62 * s));
      const stamped = c.toDataURL('image/jpeg', 0.84);
      c.width = c.height = 0;
      const sc = surveyorCode(state.surveyor);
      state.form.photos[key] = { stamped, fileName: `Dot${ROUND}_${p.ma}_${sc}_${key}.jpg` };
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
    if (F.f.gd == null) { toast('Cột E: chọn giai đoạn sinh trưởng', 'warn'); return; }
    if (!F.f.nuoc) { toast('Cột F: chọn chế độ ngập nước', 'warn'); return; }
    if (F.f.nuoc === '1' && waterAvg(F.f) === '') { toast('Cột G: nhập mực nước (đo 3 lần)', 'warn'); return; }
    if (F.f.ngaySa && !F.f.nguonSa) { toast('Cột J: chọn nguồn ngày sạ', 'warn'); return; }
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
    modal(`✅ Đã lưu ${rec.ma}`, `<p>Nguồn ngày sạ: <b>${esc(rec.f.nguonSa || 'trống')}</b>. Đã cập nhật <b>${state.recs.size}/${PLOTS.length}</b> thửa.</p>`,
      [{ label: 'Ở lại', cls: 'btn-outline' },
       { label: '🗺️ Về bản đồ', cls: 'btn-outline', onClick: () => switchTab('tab-map') },
       ...(next.length ? [{ label: '📋 Thửa tiếp', onClick: () => switchTab('tab-list') }] : [])]);
  }

  // ---------- XÓA PHIẾU (dữ liệu thử / lưu nhầm) ----------
  // Chỉ xóa trên máy này. Dữ liệu đã nộp lên kho chung giữ nguyên.
  const syncNote = (n) => n ? `<p style="color:#fdba74">⚠️ ${n} phiếu đã <b>nộp về kho chung</b>. Xóa ở đây không xóa bản đã nộp; báo người quản lý dữ liệu nếu cần xóa trên kho.</p>` : '';
  async function deleteCurrent() {
    const ma = state.cur;
    const rec = ma && state.recs.get(ma);
    if (!rec) return;
    const ok = await ask(`Xóa phiếu ${ma}?`, `<p>Xóa phiếu đã lưu (cả ảnh) của thửa <b>${ma}</b> trên máy này. Thửa sẽ trở về <b>Chưa đi</b>. Không hoàn tác được.</p>${syncNote(isSynced(rec) ? 1 : 0)}`, '🗑️ Xóa', 'Thôi');
    if (!ok) return;
    try { await dbDel(ma); } catch (e) { modal('❌ Chưa xóa được', `<p>${esc(e.message || e)}</p>`); return; }
    state.recs.delete(ma);
    state.form = emptyForm(PLOT_BY_MA.get(ma));
    state.dirty = false;
    renderProgress();
    refreshMapStyles();
    renderForm();
    toast(`Đã xóa phiếu ${ma}`);
  }
  async function deleteAll() {
    const all = Array.from(state.recs.values());
    if (!all.length) { toast('Trên máy chưa có phiếu nào', 'warn'); return; }
    const synced = all.filter(isSynced).length;
    const ok = await new Promise(res => {
      modal('🗑️ Xóa toàn bộ phiếu?', `<p>Xóa <b>${all.length}</b> phiếu (cả ảnh) trên máy này: ${sortedRecs(all).map(r => r.ma).join(', ')}. Không hoàn tác được.</p>${syncNote(synced)}
        <p>Gõ <b>XOA</b> để xác nhận:</p><input type="text" id="delConfirm" class="input" autocomplete="off" />`, [
        { label: 'Thôi', cls: 'btn-outline', onClick: () => res(false) },
        { label: '🗑️ Xóa hết', cls: 'btn-red', onClick: () => res((document.getElementById('delConfirm').value || '').trim().toUpperCase() === 'XOA') }
      ]);
      setTimeout(() => document.getElementById('delConfirm')?.focus(), 50);
    });
    if (!ok) { toast('Chưa xóa (chưa gõ XOA)', 'warn'); return; }
    try { await dbClear(); } catch (e) { modal('❌ Chưa xóa được', `<p>${esc(e.message || e)}</p>`); return; }
    state.recs.clear();
    if (state.cur) { state.form = emptyForm(PLOT_BY_MA.get(state.cur)); state.dirty = false; renderForm(); }
    renderProgress();
    refreshMapStyles();
    renderExportSummary();
    toast(`Đã xóa ${all.length} phiếu trên máy`);
  }

  // ---------- XUẤT EXCEL: đúng 11 cột A–K của phiếu ----------
  function rowValues(r) {
    const p = PLOT_BY_MA.get(r.ma), f = r.f;
    return [
      r.ma,                       // A STT (GPS)
      p.lon,                      // B X (giữ như đợt trước)
      p.lat,                      // C Y (giữ như đợt trước)
      r.surveyTime,               // D
      f.gd,                       // E
      f.nuoc === '' ? '' : Number(f.nuoc), // F
      waterAvg(f),                // G
      f.ngaySa,                   // H
      noteText(f),                // I
      f.ngaySa ? f.nguonSa : '',  // J
      f.thoiTiet || ''            // K
    ];
  }
  function sortedRecs(list) {
    return list.slice().sort((a, b) => a.ma.localeCompare(b.ma, undefined, { numeric: true }));
  }
  function sheetFor(recs) {
    const ws = XLSX.utils.aoa_to_sheet([FORM_HEADERS, ...recs.map(rowValues)]);
    ws['!cols'] = COL_WIDTHS.map(w => ({ wch: w }));
    return ws;
  }
  function xlsxBuffer(recs) {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheetFor(recs), 'Lua');
    return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  }
  function csvString(recs) {
    return '\ufeff' + XLSX.utils.sheet_to_csv(sheetFor(recs));
  }
  const dataUrlBytes = (u) => { const b = atob(u.split(',')[1]); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
  function addPhotos(zip, recs) {
    const folder = zip.folder('Anh_Co_Code');
    recs.forEach(r => PHOTO_TYPES.forEach(([k]) => {
      const ph = r.photos[k];
      if (ph && ph.stamped) folder.file(ph.fileName, dataUrlBytes(ph.stamped), { compression: 'STORE' });
    }));
  }
  const prefixFor = (recs) => `KhaoSatLua_Dot${ROUND}_${TINH}_${surveyorCode(state.surveyor)}_${fileStamp()}_${recs.length}diem`;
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
    const nd = all.filter(r => r.f.nguonSa === 'Gặp ND');
    const pend = all.filter(r => !isSynced(r));
    const hiSow = PLOTS.filter(p => { const r = state.recs.get(p.ma); return (r ? r.f.nguonSa : p.d1.nguonSa) === 'Gặp ND'; }).length;
    const outside = all.filter(r => r.gpsCheck && !r.gpsCheck.inside).map(r => r.ma);
    const noCheck = all.filter(r => !r.gpsCheck).map(r => r.ma);
    $('exportSummary').innerHTML = `
      <div>🌾 Đã cập nhật: <b>${all.length}/${PLOTS.length}</b> thửa • 👨‍🌾 Ngày sạ hỏi ND đợt ${ROUND}: <b>${nd.length}</b></div>
      <div>🌱 Ngày sạ tin cậy cao (Gặp ND, tính cả các đợt trước): <b>${hiSow}/${PLOTS.length}</b> thửa</div>
      <div>☁️ Chưa nộp: <b>${pend.length}</b>${pend.length ? ` (${sortedRecs(pend).map(r => r.ma).join(', ')})` : ''}</div>
      ${outside.length ? `<div style="color:#fca5a5">⚠️ GPS ngoài thửa: ${outside.join(', ')}</div>` : ''}
      ${noCheck.length ? `<div style="color:#fdba74">• Chưa kiểm tra GPS: ${noCheck.join(', ')}</div>` : ''}`;
  }

  // ---------- CHỐT ĐỢT, CHUYỂN ĐỢT, NHẬP FILE CHỐT ----------
  // Chốt đợt: lưu số liệu đợt này làm số liệu tham khảo cho đợt sau và xuất Excel đủ các thửa,
  // đúng 11 cột A–K như phiếu StarFarm (giống file chốt đợt 1, đợt 2).
  function recToD(r) {
    const f = r.f;
    return { ngayKS: r.surveyTime, gd: f.gd, gdText: '', nuoc: f.nuoc, mucNuoc: waterAvg(f), ngaySa: f.ngaySa || '',
      nguonSa: f.ngaySa ? (f.nguonSa || '') : '', giong: f.giong || 'Chưa biết', pp: f.pp || '', sauBenh: f.noteExtra || '',
      ghiChu: noteText(f), thoiTiet: f.thoiTiet || '' };
  }
  const chotFileName = (r) => `StarFarm_NISAR_Phieu_khao_sat_AWD_${PLOTS.length}_${TINH}-DOT${r}.xlsx`;
  function chotXlsx() {
    const rows = PLOTS.map(p => {
      const r = state.recs.get(p.ma);
      if (!r) return [p.ma, '', '', '', '', '', '', '', '', '', ''];
      const v = rowValues(r); v[1] = ''; v[2] = ''; // X, Y để trống như phiếu chốt
      return v;
    });
    const ws = XLSX.utils.aoa_to_sheet([FORM_HEADERS, ...rows]);
    ws['!cols'] = COL_WIDTHS.map(w => ({ wch: w }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Lua');
    return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  }
  function gotoRound(r) {
    if (state.dirty && !confirm('Phiếu đang nhập chưa lưu. Vẫn chuyển đợt?')) return;
    state.dirty = false;
    try { localStorage.setItem(ROUND_KEY, r); } catch (_) {}
    location.href = `${location.pathname}?dot=${r}`;
  }
  async function chotRound() {
    if (!state.surveyor) { await promptSurveyor(); if (!state.surveyor) return; }
    const recs = sortedRecs(Array.from(state.recs.values()));
    if (!recs.length) { toast(`Đợt ${ROUND} chưa lưu thửa nào`, 'warn'); return; }
    const missing = PLOTS.filter(p => !state.recs.has(p.ma)).map(p => p.ma);
    const pend = recs.filter(r => !isSynced(r)).length;
    const again = readLocalChot(ROUND);
    const ok = await ask(`🔒 Chốt đợt ${ROUND}?`,
      `<p>Chốt <b>${recs.length}/${PLOTS.length}</b> thửa đã lưu trên máy này. Máy tải file <b>${esc(chotFileName(ROUND))}</b> (11 cột A–K, đủ ${PLOTS.length} dòng) và gửi bản sao về kho chung nếu có mạng.</p>
      ${missing.length ? `<p style="color:#fdba74">⚠️ Chưa đi ${missing.length} thửa: ${missing.join(', ')}. Các dòng này để trống trong file chốt; đợt ${ROUND + 1} dùng số liệu đợt gần nhất của chúng.</p>` : ''}
      ${pend ? `<p style="color:#fdba74">☁️ ${pend} thửa chưa nộp về kho chung (nên bấm Nộp trước).</p>` : ''}
      ${again ? `<p class="muted">Đợt này đã chốt lúc ${esc(new Date(again.at).toLocaleString('vi-VN'))}; chốt lại sẽ ghi đè.</p>` : ''}`,
      '🔒 Chốt đợt', 'Thôi');
    if (!ok) return;
    const rows = {};
    recs.forEach(r => { rows[r.ma] = recToD(r); });
    try {
      localStorage.setItem(CHOT_KEY(ROUND), JSON.stringify({ rows, at: new Date().toISOString(), by: state.surveyor, n: recs.length, src: 'máy này' }));
    } catch (e) { modal('❌ Chưa chốt được', `<p>${esc(e.message || e)}</p>`); return; }
    const name = chotFileName(ROUND);
    const blob = new Blob([chotXlsx()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    download(blob, name);
    let sent = false;
    if (navigator.onLine !== false) {
      toast('☁️ Đang gửi file chốt về kho chung...', 'warn', 4000);
      try { await postGas({ xlsxName: name, xlsxBase64: await blobToB64(blob), surveyor: state.surveyor, round: ROUND, chot: true }); sent = true; } catch (_) {}
    }
    renderChot();
    const sentTxt = sent ? ' và gửi về kho chung' : '. <b>Chưa gửi được về kho chung</b>: gửi file này qua Zalo/Drive cho nhóm';
    if (ROUND < DOT_MAX) {
      const go = await ask(`✅ Đã chốt đợt ${ROUND}`, `<p>Đã tải ${esc(name)}${sentTxt}.</p><p>Bắt đầu <b>đợt ${ROUND + 1}</b>? Số liệu đợt ${ROUND} sẽ hiện làm số liệu tham khảo.</p>`, `▶️ Sang đợt ${ROUND + 1}`, 'Ở lại');
      if (go) gotoRound(ROUND + 1);
    } else {
      modal(`✅ Đã chốt đợt ${ROUND}`, `<p>Đã tải ${esc(name)}${sentTxt}. Đây là đợt cuối của vụ.</p>`);
    }
  }
  function roundStatus(r) {
    const c = CHOT[r], loc = readLocalChot(r);
    if (r === ROUND && !loc) return c && c.pub ? 'đang làm • đã phát hành' : 'đang làm';
    if (loc) return `đã chốt ${loc.src === 'máy này' ? 'trên máy' : 'từ file'} (${Object.keys(loc.rows).length} thửa)`;
    if (c && c.pub) return `đã chốt (${Object.keys(c.rows).length} thửa)`;
    return r < ROUND ? 'chưa có số liệu' : 'chưa làm';
  }
  function pickRoundModal() {
    const items = [];
    for (let r = DOT_MIN; r <= DOT_MAX; r++) items.push(r);
    modal('📅 Chọn đợt khảo sát', `<div class="round-list">${items.map(r => `
      <div class="round-item${r === ROUND ? ' cur' : ''}">
        <button type="button" class="btn ${r === ROUND ? 'btn-yellow' : 'btn-outline'}" data-go="${r}">Đợt ${r}</button>
        <span class="small">${esc(roundStatus(r))}</span>
        ${readLocalChot(r) ? `<button type="button" class="btn btn-red-outline" data-unchot="${r}" title="Bỏ số liệu chốt đợt ${r} trên máy">✕</button>` : ''}
      </div>`).join('')}</div>
      <p class="small muted">Đổi đợt không làm mất phiếu: mỗi đợt lưu riêng trên máy.</p>`, [{ label: 'Đóng', cls: 'btn-outline' }]);
    document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { $('modal').classList.remove('open'); if (Number(b.dataset.go) !== ROUND) gotoRound(Number(b.dataset.go)); });
    document.querySelectorAll('[data-unchot]').forEach(b => b.onclick = async () => {
      const r = Number(b.dataset.unchot);
      $('modal').classList.remove('open');
      if (await ask(`Bỏ chốt đợt ${r} trên máy?`, `<p>Xóa số liệu chốt đợt ${r} lưu trên máy (chốt trên máy hoặc nhập từ file). Phiếu đã lưu của đợt ${r} vẫn còn. Bản đã phát hành trên app (nếu có) vẫn dùng.</p>`, 'Bỏ chốt')) {
        localStorage.removeItem(CHOT_KEY(r)); location.reload();
      }
    });
  }
  // Đọc phiếu Excel 11 cột A–K (file chốt hoặc file app đã nộp) → số liệu theo mã thửa
  function cellDate(v, withTime) {
    if (v instanceof Date) return `${pad(v.getDate())}/${pad(v.getMonth() + 1)}/${v.getFullYear()}` + (withTime ? ` ${pad(v.getHours())}:${pad(v.getMinutes())}` : '');
    return v == null ? '' : String(v).trim();
  }
  function parseFormRows(aoa) {
    const out = {};
    aoa.forEach(r => {
      if (!r || !r[0]) return;
      const ma = String(r[0]).replace(/\s+/g, '').toUpperCase();
      if (!PLOT_BY_MA.has(ma)) return;
      if (r.slice(3, 11).every(v => v == null || v === '')) return; // dòng trống = đợt đó chưa đi
      let gd = r[4], gdText = '';
      if (gd === '' || gd == null || isNaN(Number(String(gd).replace(',', '.')))) { gdText = String(gd || '').trim(); gd = 0; } else gd = Math.round(Number(String(gd).replace(',', '.')));
      const nuocN = Number(String(r[5] ?? '').replace(',', '.'));
      const nuoc = r[5] === '' || r[5] == null || isNaN(nuocN) ? '' : String(nuocN);
      let ghi = String(r[8] || '').trim(), giong = 'Chưa biết', pp = '', sau = '';
      if (ghi && ghi !== gdText) {
        const m = ghi.match(/^(.*?)\s*\((.*)\)\s*$/);
        let base = ghi;
        if (m) { base = m[1]; sau = m[2].trim(); }
        const i = base.indexOf(' - ');
        giong = (i >= 0 ? base.slice(0, i) : base).trim() || 'Chưa biết';
        pp = i >= 0 ? base.slice(i + 3).trim() : '';
        if (pp === 'Chưa biết') pp = '';
      } else if (ghi === gdText) ghi = '';
      let ngaySa = normDMY(cellDate(r[7]));
      if (!/^\d{2}\/\d{2}\/\d{4}$/.test(ngaySa)) ngaySa = '';
      const mn = Number(String(r[6] ?? '').replace(',', '.'));
      out[ma] = { ngayKS: cellDate(r[3], true), gd, gdText, nuoc, mucNuoc: isNaN(mn) ? '' : mn, ngaySa,
        nguonSa: ngaySa ? String(r[9] || '').trim() : '', giong, pp, sauBenh: sau, ghiChu: ghi, thoiTiet: String(r[10] || '').trim() };
    });
    return out;
  }
  async function importChot(files) {
    let done = 0;
    for (const f of files) {
      try {
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
        const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
        const rows = parseFormRows(aoa.slice(1));
        const n = Object.keys(rows).length;
        if (!n) { toast(`${f.name}: không có thửa ${TINH} nào có số liệu`, 'error', 5000); continue; }
        const m = f.name.match(/DOT[\s_-]?(\d+)/i);
        const guess = m ? Number(m[1]) : PREV;
        const r = await new Promise(res => {
          modal('📥 Nhập file chốt', `<p><b>${esc(f.name)}</b>: ${n} thửa có số liệu.</p><p>Đây là số liệu của đợt:</p>
            <input type="number" id="impDot" class="input" min="1" max="${DOT_MAX}" value="${guess}" />`, [
            { label: 'Thôi', cls: 'btn-outline', onClick: () => res(0) },
            { label: 'Nhập', onClick: () => res(Number(document.getElementById('impDot').value) || 0) }
          ]);
        });
        if (!r || r < 1 || r > DOT_MAX) continue;
        if (r >= ROUND) toast(`Lưu ý: số liệu đợt ${r} chỉ dùng làm tham khảo từ đợt ${r + 1}`, 'warn', 5000);
        const cur = readLocalChot(r) || { rows: {} };
        Object.assign(cur.rows, rows);
        Object.assign(cur, { at: new Date().toISOString(), by: state.surveyor, src: f.name });
        localStorage.setItem(CHOT_KEY(r), JSON.stringify(cur));
        done++;
      } catch (e) { toast(`${f.name}: không đọc được (${e.message || e})`, 'error', 6000); }
    }
    if (done) {
      toast(`Đã nhập ${done} file. Đang tải lại...`);
      state.dirty = false;
      setTimeout(() => location.reload(), 900);
    }
  }
  function renderChot() {
    const loc = readLocalChot(ROUND);
    const pubPrev = PLOTS.filter(p => p.d1Dot).length;
    $('chotStatus').innerHTML = `
      <div>📋 Số liệu tham khảo (các đợt trước): <b>${pubPrev}/${PLOTS.length}</b> thửa${pubPrev < PLOTS.length ? ' — thiếu thì nhập file chốt bên dưới' : ''}</div>
      <div>${loc ? `🔒 Đợt ${ROUND} đã chốt lúc <b>${esc(new Date(loc.at).toLocaleString('vi-VN'))}</b> (${Object.keys(loc.rows).length} thửa)` : `Đợt ${ROUND} chưa chốt.`}</div>`;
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
    if (!PLOTS.length) { document.body.innerHTML = '<p style="padding:20px">Không tải được dữ liệu thửa (data/plots.js).</p>'; return; }
    // Nhãn theo tỉnh / đợt
    document.title = `Khảo Sát Lúa ${CFG.tenTinh || ''} • Đợt ${ROUND}`;
    document.querySelectorAll('.js-dot').forEach(e => { e.textContent = ROUND; });
    document.querySelectorAll('.js-dot-truoc').forEach(e => { e.textContent = PREV; });
    document.querySelectorAll('.js-dot-sau').forEach(e => { e.textContent = ROUND + 1; });
    document.querySelectorAll('.js-tinh').forEach(e => { e.textContent = CFG.tenTinh || ''; });
    document.querySelectorAll('.js-so-thua').forEach(e => { e.textContent = PLOTS.length; });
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
    $('btnDelRec').onclick = deleteCurrent;
    $('btnDelAll').onclick = deleteAll;
    $('btnChot').onclick = chotRound;
    $('btnRound').onclick = pickRoundModal;
    $('fileChot').onchange = (e) => { const fs = Array.from(e.target.files || []); e.target.value = ''; if (fs.length) importChot(fs); };
    $('btnZip').onclick = async () => {
      const recs = sortedRecs(Array.from(state.recs.values()));
      if (!recs.length) { toast('Chưa lưu thửa nào', 'warn'); return; }
      const zip = new JSZip();
      const pf = prefixFor(recs);
      zip.file(`${pf}.xlsx`, xlsxBuffer(recs));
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
