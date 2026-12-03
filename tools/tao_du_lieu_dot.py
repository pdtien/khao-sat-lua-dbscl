"""Tạo / cập nhật dữ liệu app khảo sát lúa của một tỉnh (dùng chung cho đợt 2 → 9 vụ Đông Xuân).

App đọc data/plots.js (window.KSL_CFG): ranh thửa + số liệu các đợt ĐÃ CHỐT. Người khảo sát chọn
đợt ngay trong app; số liệu tham khảo của mỗi thửa là đợt gần nhất trước đó có số liệu.
Trên điện thoại, nút "Chốt đợt" đã tự lưu và xuất file; script này dùng để PHÁT HÀNH số liệu chốt
cho mọi máy (máy mới mở app là có ngay, không cần nhập file).

Đầu vào:
  --kml    ranh thửa đã chốt: file KML (tên vùng = mã thửa; nhận cả KML liên kết Google My Maps)
           hoặc file .js cũ của app (window.XX_DOT1_PLOTS, lấy luôn số liệu d1 làm đợt 1).
  --chot   số liệu các đợt đã chốt, dạng  SỐ_ĐỢT=file.xlsx  (phiếu 11 cột A–K, cột A = mã thửa),
           vd  --chot 1=CT-DOT1.xlsx 2=CT-DOT2.xlsx . Dòng chỉ có mã (D–K trống) = đợt đó chưa đi.
           Thêm đợt mới cho app đang chạy: --kml <thư mục app>/data/plots.js --chot 3=..._DOT3.xlsx
  --out    thư mục app (vd dot2-can-tho). Chép index.html từ app mẫu nếu chưa có.

Ví dụ:
  python tools/tao_du_lieu_dot.py --tinh CT --ten "Cần Thơ" --kml "Ban-Do-50Đ-CT.kml" \
      --chot 1=..._CT-DOT1_SuaMa.xlsx 2=..._CT-DOT2.xlsx --out dot2-can-tho --db-name 2=KSL_CanTho_Dot2_v1
"""
import argparse, io, json, math, os, re, shutil, sys, urllib.request
import openpyxl

sys.stdout.reconfigure(encoding='utf-8')
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
HEADERS_DEFAULT = None  # lấy từ dòng 1 của file Excel đầu tiên


def read_kml(path):
    txt = io.open(path, encoding='utf-8').read()
    if '<Placemark' not in txt and '<NetworkLink' in txt:
        href = re.search(r'<href>\s*(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?\s*</href>', txt, re.S).group(1).strip()
        href = href.replace('&amp;', '&')
        if 'forcekml=1' not in href:
            href += ('&' if '?' in href else '?') + 'forcekml=1'
        print('• KML là liên kết Google My Maps, đang tải:', href)
        with urllib.request.urlopen(href, timeout=60) as r:
            txt = r.read().decode('utf-8')
    plots = {}
    for pm in re.findall(r'<Placemark>(.*?)</Placemark>', txt, re.S):
        if '<Polygon' not in pm:
            continue
        ma = re.sub(r'\s+', '', re.search(r'<name>(.*?)</name>', pm, re.S).group(1)).upper()
        data = {k: v.strip() for k, v in re.findall(r'<Data name="([^"]+)">\s*(?:<displayName>.*?</displayName>)?\s*<value>(.*?)</value>', pm, re.S)}
        rings = []
        for c in re.findall(r'<outerBoundaryIs>.*?<coordinates>(.*?)</coordinates>', pm, re.S):
            rings.append([[round(float(t.split(',')[0]), 7), round(float(t.split(',')[1]), 7)] for t in c.split()])
        if ma in plots:
            sys.exit(f'❌ Mã {ma} bị trùng trong KML')
        plots[ma] = {'rings': rings, 'data': data}
    return plots


def ring_area_ha(ring):
    lat0 = sum(p[1] for p in ring) / len(ring)
    k = math.pi / 180 * 6371000
    xy = [(p[0] * k * math.cos(lat0 * math.pi / 180), p[1] * k) for p in ring]
    a = sum(xy[i][0] * xy[i + 1][1] - xy[i + 1][0] * xy[i][1] for i in range(len(xy) - 1))
    return abs(a) / 2 / 10000


def ring_center(ring):
    pts = ring[:-1] if ring[0] == ring[-1] else ring
    return sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)


def num(v):
    try:
        return float(str(v).replace(',', '.'))
    except (TypeError, ValueError):
        return None


def fmt_date(v):
    if v is None:
        return ''
    if hasattr(v, 'strftime'):
        return v.strftime('%d/%m/%Y')
    s = str(v).strip()
    m = re.match(r'^(\d{1,2})/(\d{1,2})/(\d{2,4})$', s)
    if m:
        d, mo, y = m.groups()
        y = '20' + y if len(y) == 2 else y
        return f'{int(d):02d}/{int(mo):02d}/{y}'
    return s


def fmt_dt(v):
    if v is None:
        return ''
    if hasattr(v, 'strftime'):
        return v.strftime('%d/%m/%Y %H:%M')
    return str(v).strip()


def read_excel(path):
    ws = openpyxl.load_workbook(path, data_only=True).worksheets[0]
    hdr = [c.value for c in ws[1]][:11]
    rows = {}
    for r in ws.iter_rows(min_row=2, values_only=True):
        if not r or not r[0]:
            continue
        r = list(r) + [None] * 11
        ma = re.sub(r'\s+', '', str(r[0])).upper()
        gd, gd_text = r[4], ''
        if num(gd) is None:
            gd_text, gd = str(gd or '').strip(), 0
        else:
            gd = int(num(gd))
        nuoc = '' if num(r[5]) is None else '%g' % num(r[5])
        ghi = str(r[8] or '').strip()
        giong, pp, sau = 'Chưa biết', '', ''
        if ghi and ghi != gd_text:
            m = re.match(r'^(.*?)\s*\((.*)\)\s*$', ghi)
            base = ghi
            if m:
                base, sau = m.group(1), m.group(2).strip()
            parts = [x.strip() for x in base.split(' - ', 1)]
            giong = parts[0] or 'Chưa biết'
            pp = parts[1] if len(parts) > 1 and parts[1] != 'Chưa biết' else ''
        elif ghi == gd_text:
            ghi = ''
        ngay_sa = fmt_date(r[7])
        if ngay_sa and not re.match(r'^\d{2}/\d{2}/\d{4}$', ngay_sa):
            ngay_sa = ''  # "Chưa sạ - Đang làm đất"… không phải ngày
        nguon = str(r[9] or '').strip()
        if not ngay_sa:
            nguon = ''
        rows[ma] = {'ngayKS': fmt_dt(r[3]), 'gd': gd, 'gdText': gd_text, 'nuoc': nuoc,
                    'mucNuoc': num(r[6]) or 0.0, 'ngaySa': ngay_sa, 'nguonSa': nguon,
                    'giong': giong, 'pp': pp, 'sauBenh': sau, 'ghiChu': ghi,
                    'thoiTiet': str(r[10] or '').strip()}
    return hdr, rows


def read_plots_js(path):
    """Đọc ranh (và số liệu đã chốt) từ data/plots.js hiện tại của app, hoặc file .js cũ (…_PLOTS, có d1 = đợt 1)."""
    txt = io.open(path, encoding='utf-8').read()
    m = re.search(r'KSL_CFG\s*=\s*(\{.*\});\s*$', txt, re.S | re.M)
    if m:
        cfg = json.loads(m.group(1))
        plots = {p['ma']: {'rings': p['rings'], 'data': {'tam_x': p['lon'], 'tam_y': p['lat'], 'dt_ha': p['dt_ha']}} for p in cfg['plots']}
        return plots, {int(r): v for r, v in (cfg.get('chot') or {}).items()}, cfg
    arr = json.loads(re.search(r'_PLOTS\s*=\s*(\[.*?\]);\s*$', txt, re.S | re.M).group(1))
    plots, d1 = {}, {}
    for p in arr:
        plots[p['ma']] = {'rings': p['rings'], 'data': {'tam_x': p['lon'], 'tam_y': p['lat'], 'dt_ha': p['dt_ha']}}
        if p.get('d1'):
            d1[p['ma']] = p['d1']
    return plots, ({1: d1} if d1 else {}), {}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--tinh', required=True, help='Mã tỉnh trên mã thửa, vd CT, DT')
    ap.add_argument('--ten', required=True, help='Tên tỉnh hiện trên app, vd "Cần Thơ"')
    ap.add_argument('--kml', required=True, help='Ranh thửa: .kml, hoặc data/plots.js hiện tại của app (giữ luôn các đợt đã chốt)')
    ap.add_argument('--chot', nargs='*', default=[], help='SỐ_ĐỢT=file.xlsx cho mỗi đợt đã chốt')
    ap.add_argument('--out', required=True, help='Thư mục app, vd dot2-can-tho')
    ap.add_argument('--mau', default='dot2-can-tho', help='App mẫu để chép index.html (mặc định dot2-can-tho)')
    ap.add_argument('--dot-dau', type=int, default=2, help='Đợt đầu tiên làm bằng app này (mặc định 2)')
    ap.add_argument('--dot-cuoi', type=int, default=9, help='Đợt cuối của vụ (mặc định 9)')
    ap.add_argument('--db-name', nargs='*', default=[], help='SỐ_ĐỢT=tên bộ nhớ cũ, để giữ phiếu đã lưu trên máy')
    a = ap.parse_args()

    old_cfg = {}
    if a.kml.lower().endswith('.js'):
        kml, chot, old_cfg = read_plots_js(a.kml)  # giữ các đợt đã chốt trong file .js
    else:
        kml, chot = read_kml(a.kml), {}
    old_src = (old_cfg.get('nguon') or {}).get('chot') or {}
    src = {r: old_src.get(str(r), os.path.basename(a.kml)) for r in chot}
    headers = old_cfg.get('headers')
    for r in sorted(chot):
        print(f'• Đợt {r}: giữ từ {os.path.basename(a.kml)} — {len(chot[r])} thửa')
    for item in a.chot:
        r, f = item.split('=', 1)
        h, rows = read_excel(f)
        headers = headers or h
        rows = {m: d for m, d in rows.items() if d['ngayKS'] or d['gd'] or d['nuoc'] or d['ghiChu']}
        chot[int(r)] = rows
        src[int(r)] = os.path.basename(f)
        print(f'• Đợt {r}: {os.path.basename(f)} — {len(rows)} thửa có số liệu')

    def key(m):
        return (re.sub(r'\d+', '', m), int(re.sub(r'\D', '', m) or 0))
    plots = []
    for ma in sorted(kml, key=key):
        k = kml[ma]
        ring = k['rings'][0]
        lon, lat = ring_center(ring)
        if num(k['data'].get('tam_x')) and num(k['data'].get('tam_y')):  # tâm đã chốt (X, Y) nếu có
            lon, lat = num(k['data']['tam_x']), num(k['data']['tam_y'])
        dt = num(k['data'].get('dt_ha')) or ring_area_ha(ring)
        plots.append({'ma': ma, 'dt_ha': round(dt, 3), 'lon': round(lon, 7), 'lat': round(lat, 7), 'rings': k['rings']})

    out = os.path.join(ROOT, a.out)
    os.makedirs(os.path.join(out, 'data'), exist_ok=True)
    if not os.path.exists(os.path.join(out, 'index.html')):
        shutil.copy(os.path.join(ROOT, a.mau, 'index.html'), os.path.join(out, 'index.html'))
        print('• chép index.html từ', a.mau)
    cfg = {'maTinh': a.tinh.upper(), 'tenTinh': a.ten, 'dotDau': a.dot_dau, 'dotCuoi': a.dot_cuoi,
           'nguon': {'ranh': (old_cfg.get('nguon') or {}).get('ranh') or os.path.basename(a.kml), 'chot': {str(r): v for r, v in sorted(src.items())}},
           'headers': headers, 'plots': plots, 'chot': {str(r): chot[r] for r in sorted(chot)}}
    db_names = dict(old_cfg.get('dbNames') or {})
    db_names.update({r: n for r, n in (x.split('=', 1) for x in a.db_name)})
    if db_names:
        cfg['dbNames'] = db_names
    with io.open(os.path.join(out, 'data', 'plots.js'), 'w', encoding='utf-8', newline='\n') as fo:
        fo.write(f'// {a.ten}: {len(plots)} thửa, số liệu chốt đợt {", ".join(map(str, sorted(chot))) or "—"}. Sinh bằng tools/tao_du_lieu_dot.py\n')
        fo.write('window.KSL_CFG = ' + json.dumps(cfg, ensure_ascii=False, separators=(',', ':')) + ';\n')

    print(f'✅ {a.out}/data/plots.js: {len(plots)} thửa; app mở mặc định ở đợt {max(chot, default=0) + 1}')
    for r in sorted(chot):
        miss = [p['ma'] for p in plots if p['ma'] not in chot[r]]
        extra = sorted(set(chot[r]) - set(kml))
        if miss:
            print(f'  • Đợt {r} chưa có số liệu {len(miss)} thửa:', ', '.join(miss))
        if extra:
            print(f'  ⚠️ Đợt {r} có mã không có ranh:', ', '.join(extra))
    wrong = [p['ma'] for p in plots if not p['ma'].startswith(a.tinh.upper())]
    if wrong:
        print(f'⚠️ Mã không bắt đầu bằng {a.tinh}:', ', '.join(wrong))
    print('➡ Tăng số ?v= của data/plots.js trong index.html rồi commit + đẩy lên GitHub.')


if __name__ == '__main__':
    main()
