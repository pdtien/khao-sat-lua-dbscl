# Khảo sát theo đợt (đợt 2 → 9 vụ Đông Xuân)

Mỗi tỉnh một app, chọn đợt ngay trong app (bấm nút **Đợt ▾** trên cùng):
- Đồng Tháp: https://pdtien.github.io/khao-sat-lua-dbscl/dot2-dong-thap/
- Cần Thơ: https://pdtien.github.io/khao-sat-lua-dbscl/dot2-can-tho/

Mã nguồn dùng chung ở `chung/` (app2.js, style2.css). Mỗi tỉnh chỉ có `index.html` và `data/plots.js`.

## Trên điện thoại (người khảo sát)
1. Đi xong đợt: tab **Nộp** → **🔒 CHỐT ĐỢT N**.
   - Máy tải file `StarFarm_NISAR_Phieu_khao_sat_AWD_50_<TỈNH>-DOT<N>.xlsx`: 11 cột A–K, đủ 50 dòng,
     giống file chốt đợt 1, 2 (thửa chưa đi để trống từ cột D).
   - Gửi bản sao về kho chung (Drive) nếu có mạng.
   - Hỏi **Sang đợt N+1**: số liệu đợt N hiện làm số liệu tham khảo cho mỗi thửa.
2. Máy khác (hoặc máy mới) muốn có số liệu đợt trước: tab **Nộp** → **📥 Nhập file chốt đợt trước**,
   chọn file Excel chốt (hoặc file Excel đã nộp). App tự đoán số đợt theo tên file (`DOT3`, `Dot3`).
3. Thửa nào đợt gần nhất chưa đi thì app lấy số liệu của đợt trước đó, và ghi rõ “Số liệu đợt X”.
4. Phiếu mỗi đợt lưu riêng trên máy; đổi đợt không mất phiếu.

## Phát hành số liệu chốt cho mọi máy (khuyên làm sau mỗi đợt)
Có file chốt của đợt vừa xong (vd đợt 3) thì thêm vào app, máy nào mở app cũng có ngay số liệu tham khảo:
```
python tools/tao_du_lieu_dot.py --tinh DT --ten "Đồng Tháp" --kml dot2-dong-thap/data/plots.js ^
  --chot 3="D:/KS-ANH-NGUYEN-2027/DONG-THAP/DOT-3/StarFarm_NISAR_Phieu_khao_sat_AWD_50_DT-DOT3.xlsx" ^
  --out dot2-dong-thap

python tools/tao_du_lieu_dot.py --tinh CT --ten "Cần Thơ" --kml dot2-can-tho/data/plots.js ^
  --chot 2="D:/KS-ANH-NGUYEN-2027/CAN-THO/StarFarm_NISAR_Phieu_khao_sat_AWD_50_CT-DOT2.xlsx" ^
  --out dot2-can-tho
```
- `--kml <app>/data/plots.js`: giữ nguyên ranh và các đợt đã chốt; chỉ thêm/ghi đè đợt trong `--chot`.
- Đổi ranh thửa: dùng `--kml` là file KML mới, và liệt kê lại **tất cả** các đợt trong `--chot`.
- App mở mặc định ở đợt sau đợt chốt cuối. Phiếu đợt 2 đã lưu trên máy từ bản cũ vẫn giữ (`dbNames`).
- Xong: tăng số `?v=` của `data/plots.js` trong `index.html`, commit và đẩy lên GitHub.
