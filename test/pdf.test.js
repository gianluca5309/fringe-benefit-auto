// test/pdf.test.js — collaudo dei PDF: node test/pdf.test.js
//
// Crea riepilogo e calcoli dalla scheda di prova, rilegge i file prodotti e
// verifica struttura, testi (niente oltre i margini) e importi, confrontati
// con quelli del calcolo.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { leggiXlsx } from "../js/xlsx-reader.js";
import {
  leggiScheda,
  valutaVeicolo,
  assegnatariRipetuti,
  controlliIncrociati,
  applicaControlliIncrociati,
  totaliPerAssegnatario,
  risultatoUsato,
} from "../js/scheda.js";
import { SCELTE_DEFAULT } from "../js/casi-dubbi.js";
import { euro } from "../js/formato.js";
import { DocumentoPdf, aCapo, larghezzaTesto } from "../js/pdf-writer.js";
import { creaPdfCalcoli, creaPdfRiepilogo, contaEsiti } from "../js/pdf-report.js";
import { calcolaConguagli } from "../js/conguaglio.js";

const qui = dirname(fileURLToPath(import.meta.url));
let ok = 0;
let ko = 0;
function verifica(condizione, messaggio) {
  if (condizione) ok += 1;
  else {
    ko += 1;
    console.log(`[FAIL] ${messaggio}`);
  }
}

// ── Lettura di un PDF prodotto da pdf-writer.js ──────────────────────────

const CP1252 = new Map([[0x80, "€"], [0x85, "…"], [0x91, "‘"], [0x92, "’"], [0x93, "“"], [0x94, "”"], [0x95, "•"], [0x96, "–"], [0x97, "—"]]);

function decodifica(stringa) {
  return stringa.replace(/\\(\d{3})/g, (_, o) => {
    const n = parseInt(o, 8);
    return CP1252.get(n) ?? String.fromCharCode(n);
  });
}

// Pagine con i testi scritti: [{ larghezza, testi: [{ testo, x, y, fine }] }].
function leggiPdf(byte) {
  const file = Buffer.from(byte).toString("latin1");
  const errori = [];
  if (!file.startsWith("%PDF-1.4")) errori.push("intestazione");
  if (!file.endsWith("%%EOF\n")) errori.push("fine del file");
  const inizioXref = Number(file.match(/startxref\n(\d+)\n/)?.[1]);
  if (file.slice(inizioXref, inizioXref + 4) !== "xref") errori.push("startxref");
  const righe = file.slice(inizioXref).split("\n").slice(3);
  const nOggetti = Number(file.slice(inizioXref).match(/^xref\n0 (\d+)/)?.[1]);
  for (let n = 1; n < nOggetti; n++) {
    const posizione = Number(righe[n - 1].slice(0, 10));
    if (!file.startsWith(`${n} 0 obj\n`, posizione)) errori.push(`posizione dell'oggetto ${n}`);
  }
  const pagine = [...file.matchAll(/\/MediaBox \[0 0 ([\d.]+) [\d.]+\][\s\S]*?\/Length (\d+) >>\nstream\n/g)].map((m) => {
    const inizio = m.index + m[0].length;
    const flusso = file.slice(inizio, inizio + Number(m[2]));
    if (!file.startsWith("\nendstream", inizio + Number(m[2]))) errori.push("lunghezza del contenuto");
    const testi = [...flusso.matchAll(/BT \/F([12]) ([\d.]+) Tf [\d. ]+ rg ([\d.-]+) ([\d.-]+) Td \(([\s\S]*?)\) Tj ET/g)].map((t) => {
      const testo = decodifica(t[5]);
      return { testo, x: Number(t[3]), y: Number(t[4]), fine: Number(t[3]) + larghezzaTesto(testo, Number(t[2]), t[1] === "2") };
    });
    return { larghezza: Number(m[1]), testi };
  });
  return { errori, pagine, testo: pagine.map((p) => p.testi.map((t) => t.testo).join("\n")).join("\n\f\n") };
}

// Controlli validi per ogni documento.
function verificaDocumento(nome, byte) {
  const pdf = leggiPdf(byte);
  verifica(pdf.errori.length === 0, `${nome}: ${pdf.errori.join(", ")}`);
  const fuori = pdf.pagine.flatMap((p) => p.testi.filter((t) => t.x < 27.9 || t.fine > p.larghezza - 27.9 || t.y < 20));
  verifica(fuori.length === 0, `${nome}: testi oltre i margini ${JSON.stringify(fuori.slice(0, 3))}`);
  const vietati = pdf.testo.match(/undefined|NaN|\bnull\b|\[object|ASSENTI|ACQUISTATI|accessoriNonAci/g);
  verifica(vietati === null, `${nome}: testi tecnici ${JSON.stringify(vietati)}`);
  pdf.pagine.forEach((p, i) => {
    verifica(p.testi.some((t) => t.testo === `Pagina ${i + 1} di ${pdf.pagine.length}`), `${nome}: numero di pagina ${i + 1} assente`);
  });
  return pdf;
}

const importo = (x) => euro(x).replace(/\u00a0/g, " ");

// ── Scheda di prova ──────────────────────────────────────────────────────

const cartella = await leggiXlsx(readFileSync(join(qui, "fixtures/scheda-prova.xlsx")));
const { righe: righeAci } = JSON.parse(readFileSync(join(qui, "../data/aci-2026.json"), "utf8"));
const righeAciPerId = new Map(righeAci.map((r) => [r.id, r]));
const scheda = leggiScheda(cartella);

function valuta(veicoli, scelte = SCELTE_DEFAULT) {
  const ripetuti = assegnatariRipetuti(veicoli);
  const esiti = veicoli.map((v, i) => valutaVeicolo(v, i, scheda, { righeAciPerId, ripetuti }));
  applicaControlliIncrociati(esiti, controlliIncrociati(esiti, 2026));
  const ctx = {
    annoImposta: 2026,
    azienda: "Rossi & Figli S.r.l.",
    data: "28/12/2026",
    elencoFile: ["scheda-prova.xlsx"],
    nomeFile: () => "scheda-prova.xlsx",
    scelte,
    separati: null,
    totali: totaliPerAssegnatario(esiti, 2026, scelte),
  };
  return { esiti, ctx };
}

const { esiti, ctx } = valuta(scheda.veicoli);
const calcolati = esiti.filter((e) => e.stato === "CALCOLATO");

// ── Calcolo dei singoli veicoli ──────────────────────────────────────────

for (const e of calcolati) {
  const { targa, nome } = e.prep.dati;
  const pdf = verificaDocumento(`calcolo ${targa}`, creaPdfCalcoli([e], ctx));
  const r = risultatoUsato(e, ctx.scelte);
  const righe = pdf.pagine[0].testi.map((t) => t.testo);
  for (const [cosa, x] of [["periodo", r.fringeBenefitPeriodo], ["mensile", r.fringeBenefitMensilePeriodo], ["annuo", r.fringeBenefitAnnuoIntero]]) {
    verifica(righe.includes(importo(x)), `calcolo ${targa}: manca il valore ${cosa} ${importo(x)}`);
  }
  for (const b of r.breakdown) verifica(righe.includes(importo(b.valoreDopo)), `calcolo ${targa}: manca il passaggio "${b.descrizione}"`);
  verifica(righe.includes(nome.replace(/\s+/g, " ")) && pdf.testo.includes(targa), `calcolo ${targa}: mancano nome o targa`);
  verifica(righe.includes("Rossi & Figli S.r.l."), `calcolo ${targa}: manca l'azienda`);
  for (const l of e.calcolo.casoDubbio?.letture ?? []) {
    const atteso = l.calcolabile ? importo(l.risultato.fringeBenefitPeriodo) : "Non calcolabile";
    verifica(pdf.testo.includes(atteso), `calcolo ${targa}: manca la lettura "${l.etichetta}"`);
  }
  verifica(pdf.pagine.length <= 2, `calcolo ${targa}: ${pdf.pagine.length} pagine`);
}
{
  const pdf = verificaDocumento("tutti i calcoli", creaPdfCalcoli(esiti, ctx));
  verifica(calcolati.every((e) => pdf.testo.includes(`${e.prep.dati.targa} · `)), "tutti i calcoli: manca un veicolo");
  const prime = pdf.pagine.filter((p) => p.testi.some((t) => t.testo === "Fringe benefit auto 2026")).length;
  verifica(prime === calcolati.length, `tutti i calcoli: ${prime} veicoli su ${calcolati.length}`);
}

// ── Riepilogo ────────────────────────────────────────────────────────────

{
  const pdf = verificaDocumento("riepilogo", creaPdfRiepilogo(esiti, ctx));
  verifica(pdf.pagine.length === 1, `riepilogo di ${esiti.length} veicoli: ${pdf.pagine.length} pagine`);
  const { testi } = pdf.pagine[0];
  const rigaDi = (y) => testi.filter((t) => t.y === y).sort((a, b) => a.x - b.x).map((t) => t.testo);
  for (const e of esiti) {
    const cella = testi.find((t) => t.testo === e.prep.dati.targa);
    verifica(cella !== undefined, `riepilogo: manca ${e.prep.dati.targa}`);
    if (!cella) continue;
    const riga = rigaDi(cella.y);
    if (e.stato !== "CALCOLATO") {
      verifica(!riga.some((t) => t.includes("€")), `riepilogo ${e.prep.dati.targa}: importo per un veicolo non calcolato`);
      continue;
    }
    const r = risultatoUsato(e, ctx.scelte);
    const importi = [r.fringeBenefitAnnuoIntero, r.fringeBenefitPeriodo, r.fringeBenefitMensilePeriodo].map(importo);
    verifica(importi.every((x) => riga.includes(x)), `riepilogo ${e.prep.dati.targa}: ${JSON.stringify(riga)}, attesi ${JSON.stringify(importi)}`);
  }
  const n = contaEsiti(esiti, ctx);
  verifica(n.veicoli === 27 && n.calcolati === calcolati.length && n.dubbi === 5, `riepilogo: conteggi ${JSON.stringify(n)}`);
  const somma = Math.round(calcolati.reduce((s, e) => s + risultatoUsato(e).fringeBenefitPeriodo, 0) * 100) / 100;
  verifica(n.totale === somma && testi.filter((t) => t.testo === importo(somma)).length === 2, `riepilogo: totale ${importo(somma)}`);
  const totaleRossi = testi.find((t) => t.testo === "Totale Rossi Mario, 2 veicoli");
  verifica(totaleRossi && rigaDi(totaleRossi.y).includes("5.709,35 €"), "riepilogo: totale della persona con più veicoli");
}

// Le scelte sui casi dubbi valgono anche nei PDF: con l'importo più basso il
// contratto ante luglio 2020 passa da 4.573,80 a 3.049,20.
{
  const scelte = { ...SCELTE_DEFAULT, MAGGIORAZIONI_ANTE_2020: "favorevole" };
  const altro = valuta(scheda.veicoli, scelte);
  const ante = altro.esiti.find((e) => e.calcolo?.casoDubbio?.codici.join() === "MAGGIORAZIONI_ANTE_2020");
  const [pagina] = leggiPdf(creaPdfCalcoli([ante], altro.ctx)).pagine;
  const grande = pagina.testi.find((t) => t.testo === "Valore 2026");
  const valore = pagina.testi.find((t) => t.x === grande.x && t.y < grande.y && t.testo.includes("€"));
  verifica(valore?.testo === "3.049,20 €", `scelta sui casi dubbi: ${valore?.testo}`);
}

// Conguaglio di dicembre nei PDF: Rossi Mario, due auto, 5.709,35 meno
// 5.000,00; Ferrari Luca 1.242,50 meno 1.500,00, da recuperare. Senza importi
// inseriti il riepilogo resta com'era.
{
  const chiave = (nome) => [...ctx.totali].find(([, g]) => g.nome === nome)[0];
  const inseriti = new Map([[chiave("Rossi Mario"), "5.000"], [chiave("Ferrari Luca"), "1500,00"]]);
  const con = { ...ctx, conguagli: calcolaConguagli(ctx.totali, inseriti, esiti) };
  const pdf = verificaDocumento("riepilogo con conguaglio", creaPdfRiepilogo(esiti, con));
  const { testi } = pdf.pagine[0];
  const riga = (t0) => {
    const { y } = testi.find((t) => t.testo === t0);
    return testi.filter((t) => t.y === y).map((t) => t.testo).join(" | ");
  };
  verifica(riga("Totale Rossi Mario, 2 veicoli").includes("5.709,35 € | 5.000,00 € | 709,35 €"), `conguaglio Rossi: ${riga("Totale Rossi Mario, 2 veicoli")}`);
  verifica(riga("Ferrari Luca").includes("1.242,50 € | 1.500,00 € | -257,50 €"), `conguaglio Ferrari: ${riga("Ferrari Luca")}`);
  verifica(riga("Costa Elena").includes("4.176,00 € | — | —"), `importo mancante: ${riga("Costa Elena")}`);
  verifica(riga("Totale fringe benefit 2026").includes("6.500,00 € | 451,85 € | Da recuperare 257,50 €"), `totale conguaglio: ${riga("Totale fringe benefit 2026")}`);
  verifica(pdf.pagine.length === 1 && testi.some((t) => t.testo === "A dicembre") && !testi.some((t) => t.testo === "Al mese"), "riepilogo con conguaglio: colonne");
  const senza = leggiPdf(creaPdfRiepilogo(esiti, { ...ctx, conguagli: calcolaConguagli(ctx.totali, new Map(), esiti) })).testo;
  verifica(senza === leggiPdf(creaPdfRiepilogo(esiti, ctx)).testo, "riepilogo senza importi: cambiato");

  const di = (nome) => verificaDocumento(`calcolo con conguaglio ${nome}`, creaPdfCalcoli([calcolati.find((e) => e.prep.dati.nome === nome)], con)).testo;
  verifica(/Valore 2026, 2 veicoli\n5\.709,35 €/.test(di("Rossi Mario")) && /Da assoggettare a dicembre\n709,35 €/.test(di("Rossi Mario")), "calcolo Rossi: conguaglio della persona");
  verifica(/Assoggettato in più, da recuperare a dicembre\n257,50 €/.test(di("Ferrari Luca")), "calcolo Ferrari: importo da recuperare");
  verifica(!di("Costa Elena").includes("Conguaglio di dicembre"), "calcolo senza importo inserito: conguaglio presente");
}

// Azienda grande: più pagine con l'intestazione ripetuta e nessun veicolo
// perso; nomi lunghi e lettere straniere.
{
  const golf = scheda.veicoli.find((v, i) => esiti[i].stato === "CALCOLATO" && esiti[i].risultato.regime === "C");
  const molti = Array.from({ length: 150 }, (_, i) => ({
    ...golf,
    grezzo: { ...golf.grezzo, targa: `ZZ${String(i).padStart(3, "0")}ZZ`, nome: i === 7 ? "Ștefănescu-Țepeș Đorđe Massimiliano Bartolomeo della Rovere" : `Dipendente ${i}` },
  }));
  const grande = valuta(molti);
  const pdf = verificaDocumento("riepilogo di 150 veicoli", creaPdfRiepilogo(grande.esiti, grande.ctx));
  verifica(new Set(pdf.testo.match(/ZZ\d{3}ZZ/g)).size === 150, "riepilogo di 150 veicoli: manca qualche targa");
  verifica(pdf.pagine.every((p) => p.testi.some((t) => t.testo === "Assegnatario")), "riepilogo di 150 veicoli: intestazione non ripetuta");
  verifica(pdf.pagine.length <= 6, `riepilogo di 150 veicoli: ${pdf.pagine.length} pagine`);
  verifica(/Stefanescu-Tepes Dorde/.test(pdf.testo), "lettere straniere non convertite");
  const ultima = pdf.pagine[pdf.pagine.length - 1].testi.map((t) => t.testo);
  verifica(ultima.some((t) => /ZZ\d{3}ZZ/.test(t)), "riepilogo di 150 veicoli: totale isolato nell'ultima pagina");
}

// ── Generatore ───────────────────────────────────────────────────────────

{
  verifica(Math.abs(larghezzaTesto("GIACOMO LAZZARO", 10) - 97.24) < 0.001, "larghezza Helvetica");
  verifica(Math.abs(larghezzaTesto("GIACOMO LAZZARO", 10, true) - 99.44) < 0.001, "larghezza Helvetica-Bold");
  const righe = aCapo("Nessuna soglia sotto 1.000\u00a0€ e parolalunghissimasenzaspazi", 80, 9);
  verifica(righe.every((r) => larghezzaTesto(r, 9) <= 80), `a capo: ${JSON.stringify(righe)}`);
  verifica(righe.some((r) => r.includes("1.000\u00a0€")), `importo spezzato: ${JSON.stringify(righe)}`);
  const doc = new DocumentoPdf({ titolo: "Prova" });
  doc.testo("Parentesi (a) e barra \\ e «virgolette» 5 € − 3 €", 40, 50);
  verifica(
    leggiPdf(doc.salva()).testo.replace(/\\/g, "") === "Parentesi (a) e barra  e «virgolette» 5 € – 3 €",
    `caratteri speciali: ${leggiPdf(doc.salva()).testo}`
  );
}

console.log(`Risultato: ${ok}/${ok + ko} verifiche superate.`);
process.exitCode = ko > 0 ? 1 : 0;
