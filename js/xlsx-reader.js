// js/xlsx-reader.js — lettore minimo di file .xlsx, senza dipendenze esterne.
//
// Legge SOLO i valori delle celle (numeri, testi, booleani) dei fogli di
// lavoro: niente stili, formule o grafici. Basta per importare la scheda
// raccolta dati compilata dal cliente.
//
// Perché non una libreria: il codice distribuito resta a zero dipendenze
// (vedi README) e il pacchetto "xlsx" di npm ha vulnerabilità note non
// corrette in quella distribuzione. Qui si usano solo API standard del
// browser (DecompressionStream, TextDecoder), presenti anche in Node 18+,
// così lo stesso modulo si testa da Node senza modifiche.
//
// Il file viene letto interamente nel browser: nessun dato esce dal
// computer dell'utente.

const decoderUtf8 = new TextDecoder("utf-8");

// ── ZIP ──────────────────────────────────────────────────────────────────
// Un .xlsx è un archivio ZIP. Si legge la "central directory" (in fondo al
// file), che riporta per ogni voce dimensioni e posizione affidabili anche
// quando l'intestazione locale usa il "data descriptor".

function u16(b, o) {
  return b[o] | (b[o + 1] << 8);
}

function u32(b, o) {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

function trovaFineDirectory(b) {
  // La firma di fine directory sta negli ultimi 22 byte + commento (max 64 KB).
  const minimo = Math.max(0, b.length - 22 - 65535);
  for (let i = b.length - 22; i >= minimo; i--) {
    if (u32(b, i) === 0x06054b50) return i;
  }
  throw new Error("Il file non è un archivio Excel (.xlsx) valido.");
}

function leggiDirectory(b) {
  const fine = trovaFineDirectory(b);
  const voci = u16(b, fine + 10);
  let p = u32(b, fine + 16);
  const elenco = new Map();
  for (let i = 0; i < voci; i++) {
    if (u32(b, p) !== 0x02014b50) {
      throw new Error("Archivio Excel danneggiato (directory non valida).");
    }
    const metodo = u16(b, p + 10);
    const dimCompressa = u32(b, p + 20);
    const lungNome = u16(b, p + 28);
    const lungExtra = u16(b, p + 30);
    const lungCommento = u16(b, p + 32);
    const offsetLocale = u32(b, p + 42);
    const nome = decoderUtf8.decode(b.subarray(p + 46, p + 46 + lungNome));
    elenco.set(nome, { metodo, dimCompressa, offsetLocale });
    p += 46 + lungNome + lungExtra + lungCommento;
  }
  return elenco;
}

async function inflateRaw(dati) {
  const flusso = new Blob([dati]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(flusso).arrayBuffer());
}

async function estraiVoce(b, voce) {
  const p = voce.offsetLocale;
  if (u32(b, p) !== 0x04034b50) {
    throw new Error("Archivio Excel danneggiato (intestazione non valida).");
  }
  const inizio = p + 30 + u16(b, p + 26) + u16(b, p + 28);
  const dati = b.subarray(inizio, inizio + voce.dimCompressa);
  if (voce.metodo === 0) return dati;
  if (voce.metodo === 8) return inflateRaw(dati);
  throw new Error(`Compressione non supportata nel file Excel (metodo ${voce.metodo}).`);
}

// ── XML ──────────────────────────────────────────────────────────────────
// I file interni di un .xlsx hanno una struttura fissa e regolare: bastano
// espressioni regolari mirate, senza un parser XML completo (assente in
// Node, e il modulo deve girare identico in entrambi gli ambienti).

function decodificaEntita(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e) => {
    if (e === "amp") return "&";
    if (e === "lt") return "<";
    if (e === "gt") return ">";
    if (e === "quot") return '"';
    if (e === "apos") return "'";
    if (e[1] === "x") return String.fromCodePoint(parseInt(e.slice(2), 16));
    return String.fromCodePoint(parseInt(e.slice(1), 10));
  });
}

function attributi(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)) out[m[1]] = decodificaEntita(m[2]);
  return out;
}

// Testo di un elemento <si> o <is>: concatena tutti i <t>, escluse le
// indicazioni fonetiche (<rPh>), che non fanno parte del valore.
function testoRich(xml) {
  const pulito = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let testo = "";
  for (const m of pulito.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g)) {
    testo += m[1] ? decodificaEntita(m[1]) : "";
  }
  return testo;
}

function leggiStringheCondivise(xml) {
  if (!xml) return [];
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) => testoRich(m[1] ?? ""));
}

function leggiCelle(xml, condivise) {
  const celle = new Map();
  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attr = attributi(m[1]);
    const interno = m[2] ?? "";
    if (!attr.r) continue;
    const tipo = attr.t ?? "n";
    const v = interno.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
    let valore = null;
    if (tipo === "inlineStr") {
      const is = interno.match(/<is\b[^>]*>([\s\S]*?)<\/is>/);
      valore = is ? testoRich(is[1]) : null;
    } else if (!v) {
      valore = null;
    } else if (tipo === "s") {
      valore = condivise[Number(v[1])] ?? null;
    } else if (tipo === "str") {
      valore = decodificaEntita(v[1]);
    } else if (tipo === "b") {
      valore = v[1] === "1";
    } else if (tipo === "e") {
      valore = null; // cella in errore (es. #N/D): nessun valore utilizzabile
    } else {
      const n = Number(v[1]);
      valore = Number.isFinite(n) ? n : null;
    }
    if (valore !== null && valore !== "") celle.set(attr.r, valore);
  }
  return celle;
}

function percorsoParte(target) {
  // Target relativo a xl/ (es. "worksheets/sheet1.xml") oppure assoluto
  // ("/xl/worksheets/sheet1.xml").
  if (target.startsWith("/")) return target.slice(1);
  return `xl/${target}`.replace(/\/\.\//g, "/");
}

// ── API ──────────────────────────────────────────────────────────────────

// Legge un file .xlsx e restituisce:
// { fogli: [{ nome, stato, celle: Map("E10" -> valore) }], date1904 }
// stato: "visible" | "hidden" | "veryHidden".
export async function leggiXlsx(buffer) {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const voci = leggiDirectory(b);
  const testo = async (nome) => {
    const voce = voci.get(nome);
    return voce ? decoderUtf8.decode(await estraiVoce(b, voce)) : null;
  };

  const workbook = await testo("xl/workbook.xml");
  const rels = await testo("xl/_rels/workbook.xml.rels");
  if (!workbook || !rels) {
    throw new Error("Il file non sembra un foglio Excel (.xlsx): manca la struttura della cartella di lavoro.");
  }
  const condivise = leggiStringheCondivise(await testo("xl/sharedStrings.xml"));

  const target = new Map();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const a = attributi(m[0]);
    target.set(a.Id, a.Target);
  }

  const prWorkbook = workbook.match(/<workbookPr\b[^>]*>/);
  const date1904 = prWorkbook ? /date1904\s*=\s*"(1|true)"/.test(prWorkbook[0]) : false;

  const fogli = [];
  for (const m of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const a = attributi(m[0]);
    const rid = a["r:id"] ?? Object.entries(a).find(([k]) => k.endsWith(":id"))?.[1];
    const t = target.get(rid);
    if (!t) continue;
    const xml = await testo(percorsoParte(t));
    if (!xml) continue;
    fogli.push({ nome: a.name, stato: a.state ?? "visible", celle: leggiCelle(xml, condivise) });
  }
  return { fogli, date1904 };
}

// Converte un numero di serie di Excel nella data ISO "YYYY-MM-DD".
export function serialeAData(seriale, date1904 = false) {
  const giorni = Math.floor(seriale);
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(base + giorni * 86400000).toISOString().slice(0, 10);
}
