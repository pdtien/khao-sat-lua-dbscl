# -*- coding: utf-8 -*-
"""Tạo / cập nhật app khảo sát lúa cho một ĐỢT mới (đợt 2, 3, … đến hết vụ Đông Xuân).

Đầu vào:
  --kml    ranh thửa đã chốt (KML: mỗi Placemark là 1 vùng, <name> là mã thửa, vd CT01).
           Nhận cả file KML "liên kết mạng" tải từ Google My Maps (tự tải bản đồ thật về).
  --excel  phiếu Excel 11 cột A–K của các đợt trước (cột A = mã thửa). Đưa nhiều file theo thứ tự
           cũ → mới; file sau ghi đè file trước, nên thửa nào đợt gần nhất không đi vẫn giữ số liệu cũ.
           Dùng được phiếu StarFarm đợt 1 hoặc file Excel do chính app xuất ra.
Đầu ra:   <out>/data/plots.js (window.KSL_CFG) và chép index.html, app2.js, style2.css từ app mẫu
          nếu thư mục mới chưa có.

Ví dụ (đợt 3 Cần Thơ, lấy số liệu đợt 1 rồi ghi đè bằng đợt 2):
  python tools/tao_du_lieu_dot.py --tinh CT --ten "Cần Thơ" --dot 3 \
      --kml "D:/.../Ban-Do-50Đ-CT.kml" \
      --excel "D:/.../CT-DOT1.xlsx" "D:/.../KhaoSatLua_Dot2_CT_....xlsx" \
      --out dot3-can-tho
"""
import argparse, io, json, math, os, re, shutil, sys, urllib.request
import openpyxl

sys.stdout.reconfigure(encoding='utf-8')
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
TEMPLATE_FILES = ['index.html', 'app2.js', 'style2.css']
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


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--tinh', required=True, help='Mã tỉnh trên mã thửa, vd CT, DT')
    ap.add_argument('--ten', required=True, help='Tên tỉnh hiện trên app, vd "Cần Thơ"')
    ap.add_argument('--dot', required=True, type=int, help='Số đợt của app mới (2, 3, …)')
    ap.add_argument('--kml', required=True)
    ap.add_argument('--excel', required=True, nargs='+', help='Excel các đợt trước, cũ → mới')
    ap.add_argument('--out', required=True, help='Thư mục app, vd dot3-can-tho')
    ap.add_argument('--mau', default='dot2-can-tho', help='App mẫu để chép mã nguồn (mặc định dot2-can-tho)')
    ap.add_argument('--db-name', default='', help='Giữ tên bộ nhớ máy cũ (chỉ khi sửa lại app đã phát hành)')
    a = ap.parse_args()

    kml = read_kml(a.kml)
    headers, base, src = None, {}, {}
    for f in a.excel:
        h, rows = read_excel(f)
        headers = headers or h
        for ma, d in rows.items():
            base[ma] = d
            src[ma] = os.path.basename(f)
        print(f'• {os.path.basename(f)}: {len(rows)} thửa')

    plots = []
    for ma in sorted(kml, key=lambda m: (re.sub(r'\d+', '', m), int(re.sub(r'\D', '', m) or 0))):
        k = kml[ma]
        ring = k['rings'][0]
        lon, lat = ring_center(ring)
        if num(k['data'].get('tam_x')) and num(k['data'].get('tam_y')):  # tâm đã chốt (X, Y) nếu KML có
            lon, lat = num(k['data']['tam_x']), num(k['data']['tam_y'])
        dt = num(k['data'].get('dt_ha')) or ring_area_ha(ring)
        d1 = base.get(ma) or {'ngayKS': '', 'gd': None, 'gdText': '', 'nuoc': '', 'mucNuoc': '', 'ngaySa': '',
                              'nguonSa': '', 'giong': 'Chưa biết', 'pp': '', 'sauBenh': '', 'ghiChu': '', 'thoiTiet': ''}
        plots.append({'ma': ma, 'dt_ha': round(dt, 3), 'lon': round(lon, 7), 'lat': round(lat, 7),
                      'rings': k['rings'], 'd1': d1})

    no_data = [p['ma'] for p in plots if p['ma'] not in base]
    not_in_kml = sorted(set(base) - set(kml))
    wrong_prefix = [p['ma'] for p in plots if not p['ma'].startswith(a.tinh.upper())]

    out = os.path.join(ROOT, a.out)
    os.makedirs(os.path.join(out, 'data'), exist_ok=True)
    for f in TEMPLATE_FILES:
        if not os.path.exists(os.path.join(out, f)):
            shutil.copy(os.path.join(ROOT, a.mau, f), os.path.join(out, f))
            print('• chép', f, 'từ', a.mau)
    cfg = {'maTinh': a.tinh.upper(), 'tenTinh': a.ten, 'dot': a.dot, 'dotTruoc': a.dot - 1,
           'nguon': {'kml': os.path.basename(a.kml), 'excel': [os.path.basename(f) for f in a.excel]},
           'headers': headers, 'plots': plots}
    if a.db_name:
        cfg['dbName'] = a.db_name
    with io.open(os.path.join(out, 'data', 'plots.js'), 'w', encoding='utf-8', newline='\n') as fo:
        fo.write(f'// {a.ten} — ĐỢT {a.dot}: {len(plots)} thửa. Sinh tự động bằng tools/tao_du_lieu_dot.py\n')
        fo.write(f'// Ranh: {os.path.basename(a.kml)} | Số liệu đợt trước: {", ".join(os.path.basename(f) for f in a.excel)}\n')
        fo.write('window.KSL_CFG = ' + json.dumps(cfg, ensure_ascii=False, separators=(',', ':')) + ';\n')

    print(f'✅ {out}/data/plots.js: {len(plots)} thửa, đợt {a.dot}')
    if no_data:
        print('⚠️ Thửa có ranh nhưng không có số liệu đợt trước:', ', '.join(no_data))
    if not_in_kml:
        print('⚠️ Mã trong Excel không có ranh trong KML:', ', '.join(not_in_kml))
    if wrong_prefix:
        print(f'⚠️ Mã không bắt đầu bằng {a.tinh}:', ', '.join(wrong_prefix))
    print('➡ Nhớ đổi số ?v= trong index.html nếu sửa lại app đã phát hành.')


if __name__ == '__main__':
    main()
