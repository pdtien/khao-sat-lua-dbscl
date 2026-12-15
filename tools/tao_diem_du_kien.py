# -*- coding: utf-8 -*-
"""Tạo an-giang/data/diem_du_kien.js từ bản đồ Google My Maps (các điểm dự kiến để tham khảo).

  python tools/tao_diem_du_kien.py                 # tải lại từ bản đồ đã khai báo bên dưới
  python tools/tao_diem_du_kien.py duong_dan.kml   # dùng file KML có sẵn

Tên điểm trùng nhau trên bản đồ được thêm chữ b, c... (vd 44 và 44b). Sau khi chạy: tăng ?v= trong index.html.
"""
import io, json, os, re, sys, urllib.request
sys.stdout.reconfigure(encoding='utf-8')
MAP = 'https://www.google.com/maps/d/kml?forcekml=1&mid=1PTL8vTaYPjCZqyiqNQt8s3PpEexMto4'
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'an-giang', 'data', 'diem_du_kien.js')

if len(sys.argv) > 1:
    txt = io.open(sys.argv[1], encoding='utf-8').read()
else:
    with urllib.request.urlopen(MAP, timeout=60) as r:
        txt = r.read().decode('utf-8')

pts, seen = [], {}
for pm in re.findall(r'<Placemark>(.*?)</Placemark>', txt, re.S):
    if '<Point' not in pm:
        continue
    name = re.search(r'<name>(.*?)</name>', pm, re.S).group(1).strip()
    num = re.sub(r'^(Điểm|Point)\s*', '', name)
    seen[num] = seen.get(num, 0) + 1
    ten = num + ('' if seen[num] == 1 else chr(ord('a') + seen[num] - 1))
    lon, lat = [round(float(v), 7) for v in re.search(r'<coordinates>(.*?)</coordinates>', pm, re.S).group(1).split(',')[:2]]
    pts.append({'id': ten, 'lon': lon, 'lat': lat})
if not pts or len({p['id'] for p in pts}) != len(pts):
    sys.exit('❌ Không đọc được điểm, hoặc tên điểm vẫn trùng')
with io.open(OUT, 'w', encoding='utf-8', newline='\n') as f:
    f.write(f'// {len(pts)} điểm dự kiến An Giang, sinh bằng tools/tao_diem_du_kien.py\n')
    f.write('window.AG_PLAN = ' + json.dumps(pts, ensure_ascii=False, separators=(',', ':')) + ';\n')
print(f'✅ {len(pts)} điểm; tên trùng đã đổi:', ', '.join(p['id'] for p in pts if re.search(r'\d[b-z]$', p['id'])))
