# -*- coding: utf-8 -*-
"""Tạo dữ liệu cho app phieu-nhat/ (phiếu khảo sát lúa mẫu Nhật).

  python tools/tao_du_lieu_phieu_nhat.py --mau "D:/.../field_noteVIET_.xlsx" [--kml file.kml]

- data/diem_mau.js : 40 điểm mẫu kèm ranh thửa, lấy từ Google My Maps (hoặc file --kml).
- data/mau_phieu.js: các phần của file Excel mẫu, đã bỏ tên người tạo, đường dẫn và thông tin máy in.
Sau khi chạy: tăng ?v= trong phieu-nhat/index.html.
"""
import argparse, io, json, math, os, re, sys, urllib.request, zipfile
sys.stdout.reconfigure(encoding='utf-8')
MAP = 'https://www.google.com/maps/d/kml?forcekml=1&mid=1tUH1hGwoMfnuEZF2SZgxAlZ1O77fA5I'
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'phieu-nhat', 'data')

ap = argparse.ArgumentParser()
ap.add_argument('--mau', required=True)
ap.add_argument('--kml')
a = ap.parse_args()
os.makedirs(OUT, exist_ok=True)


def write(name, var, data, note):
    with io.open(os.path.join(OUT, name), 'w', encoding='utf-8', newline='\n') as f:
        f.write(f'// {note}, sinh bằng tools/tao_du_lieu_phieu_nhat.py\nwindow.{var} = ')
        f.write(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')


# ---- Điểm mẫu ----
if a.kml:
    txt = io.open(a.kml, encoding='utf-8').read()
else:
    with urllib.request.urlopen(MAP, timeout=60) as r:
        txt = r.read().decode('utf-8')
points, rings = {}, {}
for pm in re.findall(r'<Placemark>(.*?)</Placemark>', txt, re.S):
    ma = re.search(r'<name>(.*?)</name>', pm, re.S).group(1).strip()
    xy = [[round(float(v), 7) for v in c.split(',')[:2]] for c in re.search(r'<coordinates>(.*?)</', pm, re.S).group(1).split()]
    box = points if '<Point' in pm else rings if '<Polygon' in pm else None
    if box is None:
        continue
    if ma in box:
        sys.exit(f'❌ Mã {ma} bị lặp trên bản đồ')
    box[ma] = xy
if set(points) != set(rings):
    sys.exit(f'❌ Điểm và ranh thửa không khớp: {sorted(set(points) ^ set(rings))}')


def area_ha(r):
    kx, ky = math.cos(math.radians(r[0][1])) * 111320, 110574
    s = sum((r[i][0] - r[0][0]) * (r[i + 1][1] - r[0][1]) - (r[i + 1][0] - r[0][0]) * (r[i][1] - r[0][1]) for i in range(len(r) - 1))
    return round(abs(s) / 2 * kx * ky / 10000, 2)


plots = [{'id': m, 'lon': points[m][0][0], 'lat': points[m][0][1], 'ha': area_ha(rings[m]), 'ring': rings[m]} for m in sorted(points)]
write('diem_mau.js', 'DIEM_MAU', plots, f'{len(plots)} điểm mẫu và ranh thửa')

# ---- Mẫu Excel ----
z = zipfile.ZipFile(a.mau)
parts = {n: z.read(n).decode('utf-8') for n in ('[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels',
                                                'xl/worksheets/sheet1.xml', 'xl/theme/theme1.xml', 'xl/styles.xml', 'xl/sharedStrings.xml')}


def cut(name, pattern):
    parts[name] = re.sub(pattern, '', parts[name], flags=re.S)


cut('[Content_Types].xml', r'<Default Extension="bin"[^>]*/>|<Override PartName="/docProps/[^>]*/>')
cut('_rels/.rels', r'<Relationship [^>]*Target="docProps/[^>]*/>')
cut('xl/workbook.xml', r'<mc:AlternateContent.*?</mc:AlternateContent>|<xr:revisionPtr[^>]*/>')
cut('xl/worksheets/sheet1.xml', r'(?<=orientation="landscape") r:id="rId1"')
for key in ('creator', 'absPath', 'docProps', 'printerSettings'):
    if any(key in t for t in parts.values()):
        sys.exit(f'❌ Mẫu còn sót thông tin riêng: {key}')
head = re.findall(r'<c r="([A-O])7"', parts['xl/worksheets/sheet1.xml'])
if len(head) != 15:
    sys.exit('❌ Mẫu không còn đúng 15 cột A–O ở dòng 7, cần sửa app cho khớp')
write('mau_phieu.js', 'MAU_PHIEU', parts, 'Mẫu phiếu Excel')
print(f'✅ {len(plots)} điểm ({plots[0]["id"]}–{plots[-1]["id"]}), mẫu Excel {sum(map(len, parts.values())) // 1024} KB')
