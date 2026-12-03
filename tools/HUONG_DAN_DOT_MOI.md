# Tạo app cho đợt khảo sát mới (đợt 3, 4, … đến hết vụ Đông Xuân)

Mỗi đợt của mỗi tỉnh là một thư mục riêng, ví dụ `dot2-can-tho`, `dot3-can-tho`.
Link: `https://pdtien.github.io/khao-sat-lua-dbscl/dot3-can-tho/`

## Cần chuẩn bị
1. **Ranh thửa đã chốt (KML)**: file KML có các vùng, tên vùng là mã thửa (CT01…CT50).
   Có thể dùng file KML tải từ Google My Maps (loại "liên kết mạng"), script sẽ tự tải bản đồ thật về.
2. **Excel các đợt trước** (11 cột A–K, cột A là mã thửa): phiếu đợt 1 và các file Excel app đã xuất
   (`KhaoSatLua_DotN_CT_….xlsx`). Đưa theo thứ tự **cũ → mới**. Thửa nào đợt gần nhất không đi
   sẽ giữ số liệu của đợt trước đó.

## Lệnh (chạy trong thư mục app_khao_sat_lua)
```
python tools/tao_du_lieu_dot.py --tinh CT --ten "Cần Thơ" --dot 3 ^
  --kml "C:/Users/fujitsu/Downloads/Ban-Do-50Đ-CT.kml" ^
  --excel "D:/KS-ANH-NGUYEN-2027/CAN-THO/StarFarm_NISAR_Phieu_khao_sat_AWD_50_CT-DOT1_SuaMa.xlsx" "<Excel đợt 2>.xlsx" ^
  --out dot3-can-tho
```
Script in ra cảnh báo nếu có thửa thiếu số liệu, mã trong Excel không có ranh, hoặc mã sai tiền tố.
Xong thì commit và đẩy lên GitHub.

## Lưu ý
- App đọc tỉnh, số đợt, ranh và số liệu đợt trước từ `data/plots.js`; không cần sửa mã nguồn.
- Bộ nhớ trên điện thoại tách riêng theo tỉnh và đợt, nên dữ liệu đợt này không lẫn với đợt khác.
- Sửa lại dữ liệu cho một app **đã phát hành**: chạy lại lệnh với cùng `--out`, rồi tăng số `?v=` của
  `data/plots.js` trong `index.html`. Với `dot2-can-tho` phải thêm `--db-name KSL_CanTho_Dot2_v1`
  để giữ phiếu đã lưu trên máy.
