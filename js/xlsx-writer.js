// js/xlsx-writer.js — scrive un file Excel (.xlsx) con un solo foglio,
// senza librerie esterne. Usato per il report dei veicoli da completare.
//
// Il file è un archivio ZIP non compresso (metodo "stored") con le parti
// minime di SpreadsheetML: testi inline (niente sharedStrings), alcuni
// stili fissi, larghezze di colonna, riquadri bloccati e filtro.
//
// Stili disponibili per le celle (indice s):
//   0 normale · 1 titolo · 2 intestazione di tabella · 3 testo a capo
//   allineato in alto · 4 normale allineato in alto · 5 sottotitolo

const STILI = {
  normale: 0,
  titolo: 1,
  intestazione: 2,
  aCapo: 3,
  alto: 4,
  sottotitolo: 5,
};
export { STILI };

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="4">
<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="14"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>
<font><i/><sz val="10"/><color rgb="FF555555"/><name val="Calibri"/><family val="2"/></font>
</fonts>
<fills count="3">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFDDE4EE"/><bgColor rgb="FFDDE4EE"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFB0B7C3"/></left><right style="thin"><color rgb="FFB0B7C3"/></right><top style="thin"><color rgb="FFB0B7C3"/></top><bottom style="thin"><color rgb="FFB0B7C3"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

const WORKBOOK_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

// Testo sicuro per XML: niente caratteri di controllo non ammessi.
function xml(testo) {
  return String(testo)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function nomeColonna(n) {
  let s = "";
  for (let x = n + 1; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

// Nome del foglio: massimo 31 caratteri, senza i caratteri vietati da Excel.
function nomeFoglioValido(nome) {
  return (String(nome).replace(/[\\/?*[\]:]/g, " ").trim() || "Foglio1").slice(0, 31);
}

function cellaXml(rif, cella) {
  const c = cella !== null && typeof cella === "object" ? cella : { v: cella };
  if (c.v === null || c.v === undefined || c.v === "") {
    return c.s ? `<c r="${rif}" s="${c.s}"/>` : "";
  }
  const s = c.s ? ` s="${c.s}"` : "";
  if (typeof c.v === "number" && Number.isFinite(c.v)) return `<c r="${rif}"${s}><v>${c.v}</v></c>`;
  return `<c r="${rif}"${s} t="inlineStr"><is><t xml:space="preserve">${xml(c.v)}</t></is></c>`;
}

function foglioXml({ righe, larghezze, bloccaRighe, filtro }) {
  const nColonne = Math.max(1, ...righe.map((r) => r.length));
  const viste = bloccaRighe
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${bloccaRighe}" topLeftCell="A${bloccaRighe + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${bloccaRighe + 1}" sqref="A${bloccaRighe + 1}"/></sheetView></sheetViews>`
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  const colonne = larghezze?.length
    ? `<cols>${larghezze.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
    : "";
  const dati = righe
    .map((riga, i) => {
      const celle = riga.map((cella, j) => cellaXml(`${nomeColonna(j)}${i + 1}`, cella)).join("");
      return `<row r="${i + 1}">${celle}</row>`;
    })
    .join("");
  const filtroXml =
    filtro && righe.length > filtro.riga
      ? `<autoFilter ref="A${filtro.riga}:${nomeColonna(nColonne - 1)}${righe.length}"/>`
      : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>${viste}<sheetFormatPr defaultRowHeight="15"/>${colonne}<sheetData>${dati}</sheetData>${filtroXml}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

// ── ZIP non compresso ───────────────────────────────────────────────────

const TABELLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(dati) {
  let c = 0xffffffff;
  for (let i = 0; i < dati.length; i++) c = TABELLA_CRC[(c ^ dati[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zipStored(parti) {
  const enc = new TextEncoder();
  const ora = new Date();
  const dosTime = (ora.getHours() << 11) | (ora.getMinutes() << 5) | Math.floor(ora.getSeconds() / 2);
  const dosDate = ((ora.getFullYear() - 1980) << 9) | ((ora.getMonth() + 1) << 5) | ora.getDate();
  const locali = [];
  const centrali = [];
  let offset = 0;
  for (const [nome, testo] of parti) {
    const nomeB = enc.encode(nome);
    const dati = enc.encode(testo);
    const crc = crc32(dati);
    const loc = new DataView(new ArrayBuffer(30));
    loc.setUint32(0, 0x04034b50, true);
    loc.setUint16(4, 20, true);
    loc.setUint16(6, 0x0800, true); // nomi in UTF-8
    loc.setUint16(8, 0, true); // stored
    loc.setUint16(10, dosTime, true);
    loc.setUint16(12, dosDate, true);
    loc.setUint32(14, crc, true);
    loc.setUint32(18, dati.length, true);
    loc.setUint32(22, dati.length, true);
    loc.setUint16(26, nomeB.length, true);
    loc.setUint16(28, 0, true);
    locali.push(new Uint8Array(loc.buffer), nomeB, dati);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, dosTime, true);
    cen.setUint16(14, dosDate, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, dati.length, true);
    cen.setUint32(24, dati.length, true);
    cen.setUint16(28, nomeB.length, true);
    cen.setUint32(42, offset, true);
    centrali.push(new Uint8Array(cen.buffer), nomeB);
    offset += 30 + nomeB.length + dati.length;
  }
  const dimCentrale = centrali.reduce((s, b) => s + b.length, 0);
  const fine = new DataView(new ArrayBuffer(22));
  fine.setUint32(0, 0x06054b50, true);
  fine.setUint16(8, parti.length, true);
  fine.setUint16(10, parti.length, true);
  fine.setUint32(12, dimCentrale, true);
  fine.setUint32(16, offset, true);
  const blocchi = [...locali, ...centrali, new Uint8Array(fine.buffer)];
  const out = new Uint8Array(blocchi.reduce((s, b) => s + b.length, 0));
  let p = 0;
  for (const b of blocchi) {
    out.set(b, p);
    p += b.length;
  }
  return out;
}

// Crea il file .xlsx. Ogni cella è un valore (testo o numero) oppure
// { v, s } con s = indice di stile (vedi STILI).
// opzioni: { nomeFoglio, righe, larghezze, bloccaRighe, filtro: { riga } }
export function creaXlsx(opzioni) {
  const nome = nomeFoglioValido(opzioni.nomeFoglio ?? "Foglio1");
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xml(nome)}" sheetId="1" r:id="rId1"/></sheets>${
    opzioni.filtro && opzioni.righe.length > opzioni.filtro.riga
      ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${xml(nome.replace(/'/g, "''"))}'!$A$${opzioni.filtro.riga}:$${nomeColonna(Math.max(1, ...opzioni.righe.map((r) => r.length)) - 1)}$${opzioni.righe.length}</definedName></definedNames>`
      : ""
  }</workbook>`;
  return zipStored([
    ["[Content_Types].xml", CONTENT_TYPES],
    ["_rels/.rels", RELS],
    ["xl/workbook.xml", workbook],
    ["xl/_rels/workbook.xml.rels", WORKBOOK_RELS],
    ["xl/styles.xml", STYLES_XML],
    ["xl/worksheets/sheet1.xml", foglioXml(opzioni)],
  ]);
}
