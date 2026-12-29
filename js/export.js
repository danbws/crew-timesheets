// CSV and a real .xlsx file, written by hand so the page has no dependencies.
const HEAD = ['Date', 'Person', 'Project', 'Hours', 'Overtime', 'Cost', 'Status', 'Note'];

// Spreadsheets run text that starts with these characters as a formula.
const safeText = (v) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const csvCell = (v) => (/[",\n\r]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

export function toCSV(rows) {
  const lines = rows.map((r) => [
    r.date, safeText(r.person), safeText(r.project), String(r.hours), String(r.overtime),
    (r.cost / 100).toFixed(2), r.status, safeText(r.note),
  ].map(csvCell).join(','));
  return `\uFEFF${[HEAD.join(','), ...lines].join('\r\n')}\r\n`;
}

const xml = (v) => String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const serial = (iso) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86400000);
const text = (ref, v, s = 0) => `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
const num = (ref, v, s = 0) => `<c r="${ref}" s="${s}"><v>${v}</v></c>`;

export function toXLSX(rows) {
  const body = rows.map((r, i) => {
    const n = i + 2;
    return `<row r="${n}">${num(`A${n}`, serial(r.date), 2)}${text(`B${n}`, r.person)}${text(`C${n}`, r.project)}${num(`D${n}`, r.hours, 4)}${num(`E${n}`, r.overtime, 4)}${num(`F${n}`, r.cost / 100, 3)}${text(`G${n}`, r.status)}${text(`H${n}`, r.note)}</row>`;
  }).join('');
  const last = rows.length + 1;
  const t = last + 1;
  const sum = (col, s) => {
    const total = rows.reduce((a, r) => a + (col === 'D' ? r.hours : col === 'E' ? r.overtime : r.cost / 100), 0);
    return `<c r="${col}${t}" s="${s}"><f>SUM(${col}2:${col}${last})</f><v>${Number(total.toFixed(2))}</v></c>`;
  };
  const totalRow = rows.length ? `<row r="${t}">${text(`A${t}`, 'Total', 1)}${sum('D', 6)}${sum('E', 6)}${sum('F', 5)}</row>` : '';
  const head = HEAD.map((h, i) => text(`${'ABCDEFGH'[i]}1`, h, 1)).join('');
  const widths = [12, 22, 30, 9, 10, 13, 11, 44].map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const decl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pkg = 'http://schemas.openxmlformats.org/package/2006';
  const ct = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip({
    '[Content_Types].xml': `${decl}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${ct}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${ct}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${ct}.styles+xml"/></Types>`,
    '_rels/.rels': `${decl}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${decl}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Timesheets" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${decl}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${decl}<styleSheet xmlns="${main}"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="&quot;$&quot;#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7">${[[0, 0], [0, 1], [164, 0], [165, 0], [2, 0], [165, 1], [2, 1]].map(([f, b]) => `<xf numFmtId="${f}" fontId="${b}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`).join('')}</cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `${decl}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths}</cols><sheetData><row r="1">${head}</row>${body}${totalRow}</sheetData>${rows.length ? `<autoFilter ref="A1:H${last}"/>` : ''}</worksheet>`,
  });
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// Minimal zip container, files stored without compression.
function zip(files) {
  const enc = new TextEncoder();
  const chunks = []; const central = []; let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const n = enc.encode(name); const data = enc.encode(content); const crc = crc32(data);
    const fields = (view, at) => {
      view.setUint16(at, 20, true); view.setUint16(at + 2, 0x0800, true); view.setUint16(at + 8, 0x21, true);
      view.setUint32(at + 10, crc, true); view.setUint32(at + 14, data.length, true); view.setUint32(at + 18, data.length, true);
      view.setUint16(at + 22, n.length, true);
    };
    const local = new Uint8Array(30 + n.length); const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); fields(lv, 4); local.set(n, 30);
    const dir = new Uint8Array(46 + n.length); const dv = new DataView(dir.buffer);
    dv.setUint32(0, 0x02014b50, true); dv.setUint16(4, 20, true); fields(dv, 6); dv.setUint32(42, offset, true); dir.set(n, 46);
    chunks.push(local, data); central.push(dir); offset += local.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22); const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, central.length, true); ev.setUint16(10, central.length, true);
  ev.setUint32(12, size, true); ev.setUint32(16, offset, true);
  const all = [...chunks, ...central, end];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let at = 0;
  for (const c of all) { out.set(c, at); at += c.length; }
  return out;
}
