// js/pdf-writer.js — scrive un file PDF senza librerie esterne. Usato per il
// riepilogo e per i calcoli dei singoli veicoli (js/pdf-report.js).
//
// Testi, linee e rettangoli su pagine A4, con i caratteri standard Helvetica
// e Helvetica-Bold: non sono incorporati, ogni lettore PDF li ha o usa un
// carattere equivalente. Coordinate in punti (1/72 di pollice) a partire
// dall'angolo in alto a sinistra; per i testi y è la linea di base.

const A4 = { corto: 595.28, lungo: 841.89 };

// Larghezze dei caratteri in millesimi del corpo, codifica WinAnsi (codici
// da 32 a 255): servono per andare a capo e per allineare a destra.
const LARGHEZZE_NORMALE = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
  350, 556, 350, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350, 350, 222,
  222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 350, 500, 667, 278, 333, 556, 556, 556,
  556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 556, 537, 278,
  333, 333, 365, 556, 834, 834, 834, 611, 667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667,
  667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667,
  667, 611, 556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278, 556,
  556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500,
];
const LARGHEZZE_GRASSETTO = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667,
  611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556,
  278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
  350, 556, 350, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350, 350, 278,
  278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 350, 500, 667, 278, 333, 556, 556, 556,
  556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 611, 556, 278,
  333, 333, 365, 556, 834, 834, 834, 611, 722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667,
  667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667,
  667, 611, 556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278, 611,
  611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556,
];

// ── Testi ───────────────────────────────────────────────────────────────

// Caratteri della codifica WinAnsi diversi da Latin-1 (codici 0x80-0x9F).
const WINANSI = new Map(
  [
    ["€", 0x80], ["‚", 0x82], ["ƒ", 0x83], ["„", 0x84], ["…", 0x85], ["†", 0x86], ["‡", 0x87], ["ˆ", 0x88],
    ["‰", 0x89], ["Š", 0x8a], ["‹", 0x8b], ["Œ", 0x8c], ["Ž", 0x8e], ["‘", 0x91], ["’", 0x92], ["“", 0x93],
    ["”", 0x94], ["•", 0x95], ["–", 0x96], ["—", 0x97], ["˜", 0x98], ["™", 0x99], ["š", 0x9a], ["›", 0x9b],
    ["œ", 0x9c], ["ž", 0x9e], ["Ÿ", 0x9f],
  ]
);

// Caratteri senza equivalente diretto. Gli altri con segni diacritici, come
// quelli rumeni o croati nei cognomi, perdono solo il segno (ț -> t).
const SOSTITUZIONI = new Map([
  ["\u00a0", " "], ["\u202f", " "], ["\u2009", " "], ["\t", " "], ["\u2010", "-"], ["\u2011", "-"], ["\u2212", "–"],
  ["≤", "<="], ["≥", ">="], ["→", ">"], ["đ", "d"], ["Đ", "D"], ["ł", "l"], ["Ł", "L"], ["ı", "i"],
]);

function codificaCarattere(c) {
  const n = c.codePointAt(0);
  if ((n >= 32 && n <= 126) || (n >= 0xa1 && n <= 0xff)) return [n];
  if (WINANSI.has(c)) return [WINANSI.get(c)];
  if (SOSTITUZIONI.has(c)) return [...SOSTITUZIONI.get(c)].flatMap(codificaCarattere);
  const base = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (base !== c && base !== "") return [...base].flatMap(codificaCarattere);
  return /[\u0300-\u036f\u0000-\u001f\u007f-\u009f]/.test(c) ? [] : [63]; // "?"
}

function codifica(testo) {
  return [...String(testo).normalize("NFC")].flatMap(codificaCarattere);
}

export function larghezzaTesto(testo, corpo, grassetto = false) {
  const tabella = grassetto ? LARGHEZZE_GRASSETTO : LARGHEZZE_NORMALE;
  return (codifica(testo).reduce((s, n) => s + tabella[n - 32], 0) * corpo) / 1000;
}

// Divide il testo in righe che stanno nella larghezza indicata. Rispetta gli
// a capo del testo e gli spazi indivisibili ("1.000 €"); una parola più lunga
// della riga viene spezzata.
export function aCapo(testo, larghezza, corpo, grassetto = false) {
  const misura = (s) => larghezzaTesto(s, corpo, grassetto);
  const righe = [];
  for (const paragrafo of String(testo ?? "").split("\n")) {
    let riga = "";
    for (let parola of paragrafo.split(" ").filter((p) => p !== "")) {
      if (riga !== "" && misura(`${riga} ${parola}`) <= larghezza) {
        riga = `${riga} ${parola}`;
        continue;
      }
      if (riga !== "") righe.push(riga);
      while (misura(parola) > larghezza && parola.length > 1) {
        let n = parola.length - 1;
        while (n > 1 && misura(parola.slice(0, n)) > larghezza) n -= 1;
        righe.push(parola.slice(0, n));
        parola = parola.slice(n);
      }
      riga = parola;
    }
    righe.push(riga);
  }
  return righe;
}

// ── Documento ───────────────────────────────────────────────────────────

const num = (x) => String(Math.round(x * 100) / 100);

function colorePdf(esadecimale) {
  return [1, 3, 5].map((i) => num(parseInt(esadecimale.slice(i, i + 2), 16) / 255)).join(" ");
}

// Stringa PDF: caratteri speciali e non ASCII come codici ottali.
function stringaPdf(testo) {
  const codici = codifica(testo).map((n) =>
    n > 126 || n === 40 || n === 41 || n === 92 ? `\\${n.toString(8).padStart(3, "0")}` : String.fromCharCode(n)
  );
  return `(${codici.join("")})`;
}

// Stringa Unicode per i metadati (titolo del documento).
function stringaUnicode(testo) {
  let s = "FEFF";
  for (let i = 0; i < testo.length; i++) s += testo.charCodeAt(i).toString(16).toUpperCase().padStart(4, "0");
  return `<${s}>`;
}

function dataPdf(d) {
  const due = (n) => String(n).padStart(2, "0");
  return `(D:${d.getFullYear()}${due(d.getMonth() + 1)}${due(d.getDate())}${due(d.getHours())}${due(d.getMinutes())}${due(d.getSeconds())})`;
}

export class DocumentoPdf {
  constructor({ titolo = "Documento", orizzontale = false } = {}) {
    this.titolo = titolo;
    this.larghezza = orizzontale ? A4.lungo : A4.corto;
    this.altezza = orizzontale ? A4.corto : A4.lungo;
    this.pagine = [];
    this.nuovaPagina();
  }

  nuovaPagina() {
    this.pagina = [];
    this.pagine.push(this.pagina);
  }

  // Esegue disegna(numero, totale) su ogni pagina già creata: serve per i
  // numeri di pagina.
  suOgniPagina(disegna) {
    this.pagine.forEach((pagina, i) => {
      this.pagina = pagina;
      disegna(i + 1, this.pagine.length);
    });
  }

  // opzioni: { riempi, bordo, spessore } con i colori come "#rrggbb".
  rettangolo(x, y, w, h, { riempi = null, bordo = null, spessore = 0.6 } = {}) {
    if (!riempi && !bordo) return;
    this.pagina.push(
      "q",
      riempi ? `${colorePdf(riempi)} rg` : "",
      bordo ? `${colorePdf(bordo)} RG ${num(spessore)} w` : "",
      `${num(x)} ${num(this.altezza - y - h)} ${num(w)} ${num(h)} re ${riempi && bordo ? "B" : riempi ? "f" : "S"}`,
      "Q"
    );
  }

  linea(x1, y1, x2, y2, { colore = "#000000", spessore = 0.6 } = {}) {
    this.pagina.push(
      `q ${colorePdf(colore)} RG ${num(spessore)} w ${num(x1)} ${num(this.altezza - y1)} m ${num(x2)} ${num(this.altezza - y2)} l S Q`
    );
  }

  // Una riga di testo. allinea: "sinistra" (x = inizio), "destra" (x = fine),
  // "centro" (x = metà).
  testo(testo, x, y, { corpo = 9, grassetto = false, colore = "#000000", allinea = "sinistra" } = {}) {
    if (testo === null || testo === undefined || testo === "") return;
    const w = allinea === "sinistra" ? 0 : larghezzaTesto(testo, corpo, grassetto);
    const inizio = allinea === "destra" ? x - w : allinea === "centro" ? x - w / 2 : x;
    this.pagina.push(
      `BT /${grassetto ? "F2" : "F1"} ${num(corpo)} Tf ${colorePdf(colore)} rg ${num(inizio)} ${num(this.altezza - y)} Td ${stringaPdf(testo)} Tj ET`
    );
  }

  // Restituisce il file come Uint8Array.
  salva(data = new Date()) {
    const oggetti = [];
    const pagine = this.pagine.map((_, i) => 6 + i * 2);
    oggetti[1] = "<< /Type /Catalog /Pages 2 0 R /Lang (it-IT) /ViewerPreferences << /DisplayDocTitle true >> >>";
    oggetti[2] = `<< /Type /Pages /Count ${pagine.length} /Kids [${pagine.map((n) => `${n} 0 R`).join(" ")}] >>`;
    oggetti[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    oggetti[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    oggetti[5] = `<< /Title ${stringaUnicode(this.titolo)} /CreationDate ${dataPdf(data)} >>`;
    this.pagine.forEach((pagina, i) => {
      const contenuto = pagina.filter(Boolean).join("\n");
      oggetti[pagine[i]] =
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(this.larghezza)} ${num(this.altezza)}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pagine[i] + 1} 0 R >>`;
      oggetti[pagine[i] + 1] = `<< /Length ${contenuto.length} >>\nstream\n${contenuto}\nendstream`;
    });

    // Tutto il file è fatto di caratteri a un byte: la posizione nella
    // stringa coincide con quella nel file.
    let file = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n";
    const posizioni = [];
    for (let n = 1; n < oggetti.length; n++) {
      posizioni[n] = file.length;
      file += `${n} 0 obj\n${oggetti[n]}\nendobj\n`;
    }
    const xref = file.length;
    file += `xref\n0 ${oggetti.length}\n0000000000 65535 f \n`;
    for (let n = 1; n < oggetti.length; n++) file += `${String(posizioni[n]).padStart(10, "0")} 00000 n \n`;
    file += `trailer\n<< /Size ${oggetti.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

    const byte = new Uint8Array(file.length);
    for (let i = 0; i < file.length; i++) byte[i] = file.charCodeAt(i);
    return byte;
  }
}
