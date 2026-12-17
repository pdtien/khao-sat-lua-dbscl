// Điền số liệu và ảnh thẳng vào file Excel mẫu (data/mau_phieu.js), giữ nguyên tiêu đề, khung và khổ in của mẫu.
// buildPhieuXlsx({ dateText, names, rows: [{ cells: [15 giá trị A–O], photos: [base64 jpeg | null] x3 }], extra: [[...]] })
window.buildPhieuXlsx = (() => {
  'use strict';
  const FIRST_ROW = 8, LETTERS = 'ABCDEFGHIJKLMNO', PHOTO_COL = 11; // ảnh bắt đầu ở cột L
  const STYLE = 16, PHOTO_STYLE = 24; // 16: kiểu ô có sẵn trong mẫu; 24: thêm mới, chữ nhỏ dưới ảnh
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  // Bỏ cả ký tự điều khiển, vì Excel báo hỏng file nếu gặp
  const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function cell(ref, v, style) {
    const s = style == null ? '' : ` s="${style}"`;
    if (v === '' || v == null) return `<c r="${ref}"${s}/>`;
    if (typeof v === 'number') return `<c r="${ref}"${s}><v>${v}</v></c>`;
    return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  }
  // Thay đúng một chỗ; mẫu đổi cấu trúc thì báo lỗi thay vì xuất file sai
  function swap(text, pattern, value) {
    if (!(typeof pattern === 'string' ? text.includes(pattern) : pattern.test(text))) throw new Error('Mẫu Excel không đúng cấu trúc: ' + pattern);
    return text.replace(pattern, () => value);
  }
  function pictureXml(n, row, col) {
    return `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>180000</xdr:colOff><xdr:row>${row - 1}</xdr:row><xdr:rowOff>25400</xdr:rowOff></xdr:from>` +
      `<xdr:to><xdr:col>${col}</xdr:col><xdr:colOff>1180000</xdr:colOff><xdr:row>${row - 1}</xdr:row><xdr:rowOff>762000</xdr:rowOff></xdr:to>` +
      `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${n + 1}" name="Anh ${n}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
      `<xdr:blipFill><a:blip r:embed="rId${n}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
      '<xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:twoCellAnchor>';
  }

  return async function build({ dateText, names, rows, extra }) {
    const parts = { ...window.MAU_PHIEU }, zip = new JSZip(), pics = [];
    let sheet = parts['xl/worksheets/sheet1.xml'];
    sheet = swap(sheet, /<c r="A2"[^>]*><v>\d+<\/v><\/c>/, cell('A2', dateText, 13));
    // Mẫu có 4 dòng tên; nhiều người hơn thì dồn vào dòng cuối
    const lines = names.length > 4 ? [...names.slice(0, 3), names.slice(3).join(', ')] : names;
    lines.forEach((name, i) => { sheet = swap(sheet, new RegExp(`<c r="C${3 + i}"[^>]*/>`), cell(`C${3 + i}`, name, i === 1 ? 16 : 4)); });
    rows.forEach((r, i) => {
      const n = FIRST_ROW + i;
      const xml = `<row r="${n}" ht="70" customHeight="1">` + r.cells.map((v, c) => {
        const k = c - PHOTO_COL, photo = k >= 0 && k < 3 ? r.photos[k] : null;
        if (photo) pics.push({ data: photo, row: n, col: c });
        return cell(`${LETTERS[c]}${n}`, v, k >= 0 && k < 3 ? PHOTO_STYLE : STYLE);
      }).join('') + '</row>';
      const old = new RegExp(`<row r="${n}" .*?</row>`);
      sheet = old.test(sheet) ? sheet.replace(old, () => xml) : swap(sheet, '</sheetData>', xml + '</sheetData>');
    });
    sheet = swap(sheet, /<dimension ref="[^"]*"\/>/, `<dimension ref="A1:O${Math.max(54, FIRST_ROW + rows.length - 1)}"/>`);
    sheet = swap(sheet, '<col min="1" max="12"', '<col min="1" max="15"');

    let types = swap(parts['[Content_Types].xml'], '</Types>', '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
    if (pics.length) {
      sheet = swap(sheet, '</worksheet>', '<drawing r:id="rId1"/></worksheet>');
      types = swap(types, '<Default ', '<Default Extension="jpeg" ContentType="image/jpeg"/><Default ');
      types = swap(types, '</Types>', '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>');
      const rels = (items) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join('')}</Relationships>`;
      zip.file('xl/worksheets/_rels/sheet1.xml.rels', rels([`<Relationship Id="rId1" Type="${REL}/drawing" Target="../drawings/drawing1.xml"/>`]));
      zip.file('xl/drawings/_rels/drawing1.xml.rels', rels(pics.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/image" Target="../media/image${i + 1}.jpeg"/>`)));
      zip.file('xl/drawings/drawing1.xml', `${HEAD}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}">${pics.map((p, i) => pictureXml(i + 1, p.row, p.col)).join('')}</xdr:wsDr>`);
      pics.forEach((p, i) => zip.file(`xl/media/image${i + 1}.jpeg`, p.data, { base64: true }));
    }

    // Trang 2: tọa độ GPS và thông tin kèm theo, vì mẫu không có cột cho các số liệu này
    const colName = (c) => (c >= 26 ? String.fromCharCode(64 + Math.floor(c / 26)) : '') + String.fromCharCode(65 + c % 26);
    zip.file('xl/worksheets/sheet2.xml', `${HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="${extra[0].length}" width="19" customWidth="1"/></cols><sheetData>` +
      extra.map((row, i) => `<row r="${i + 1}">${row.map((v, c) => cell(`${colName(c)}${i + 1}`, v)).join('')}</row>`).join('') + '</sheetData></worksheet>');
    parts['xl/workbook.xml'] = swap(parts['xl/workbook.xml'], '</sheets>', '<sheet name="GPS" sheetId="2" r:id="rIdGps"/></sheets>');
    parts['xl/_rels/workbook.xml.rels'] = swap(parts['xl/_rels/workbook.xml.rels'], '</Relationships>', `<Relationship Id="rIdGps" Type="${REL}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`);

    let styles = parts['xl/styles.xml'];
    styles = swap(styles, '<fonts count="5"', '<fonts count="6"');
    styles = swap(styles, '</fonts>', '<font><sz val="7"/><color theme="1"/><name val="Arial"/><family val="2"/></font></fonts>');
    styles = swap(styles, '<cellXfs count="24"', '<cellXfs count="25"');
    styles = swap(styles, '</cellXfs>', '<xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="bottom"/></xf></cellXfs>');
    Object.assign(parts, { 'xl/worksheets/sheet1.xml': sheet, '[Content_Types].xml': types, 'xl/styles.xml': styles });
    Object.entries(parts).forEach(([path, text]) => zip.file(path, text));
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  };
})();
