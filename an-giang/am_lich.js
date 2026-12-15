// Đổi ngày âm / dương lịch (tách từ ../chung/app2.js)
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

