// scheda.test.js — test dell'importazione della scheda raccolta dati.
// Runner Node senza dipendenze: node test/scheda.test.js
//
// Legge test/fixtures/scheda-prova.xlsx (scheda vera compilata con dati
// fittizi: 27 veicoli su due fogli, tutti i regimi e i casi particolari,
// compresi i casi dubbi e una preassegnazione), la passa a
// leggiScheda/valutaVeicolo e verifica esito, regime e maggiorazioni di
// ogni veicolo. Per alcuni veicoli verifica anche gli importi, calcolati a
// mano, e per i casi dubbi entrambe le letture.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { leggiXlsx } from "../js/xlsx-reader.js";
import {
  leggiScheda,
  valutaVeicolo,
  assegnatariRipetuti,
  verificaSoglie,
  totaliPerAssegnatario,
  risultatoUsato,
  chiaveNome,
  problemiVeicolo,
} from "../js/scheda.js";
import { creaXlsx, STILI } from "../js/xlsx-writer.js";

const qui = dirname(fileURLToPath(import.meta.url));
const righeAci = JSON.parse(readFileSync(join(qui, "../data/aci-2026.json"), "utf8")).righe;
const righeAciPerId = new Map(righeAci.map((r) => [r.id, r]));

// [foglio, colonna, scenario, atteso]
const ATTESI = [
  ["Veicoli", "E", "nuova 2026 benzina", {"stato": "CALCOLATO", "regime": "C", "m50": false, "m5": false}],
  ["Veicoli", "F", "ante 2020 diesel", {"stato": "CALCOLATO", "regime": "A", "m50": false, "m5": false}],
  ["Veicoli", "G", "CO2 2022", {"stato": "CALCOLATO", "regime": "B", "m50": false, "m5": false}],
  ["Veicoli", "H", "CO2 2020 +50 +5", {"stato": "CALCOLATO", "regime": "B", "m50": true, "m5": true}],
  ["Veicoli", "I", "salvaguardia PHEV", {"stato": "CALCOLATO", "regime": "B", "m50": false, "m5": false}],
  ["Veicoli", "J", "consegna 2025 ordine 2025", {"stato": "CALCOLATO", "regime": "C", "m50": false, "m5": false}],
  ["Veicoli", "K", "riassegnazione CO2", {"stato": "CALCOLATO", "regime": "B", "m50": false, "m5": false}],
  ["Veicoli", "L", "proroga ante 2020", {"stato": "CALCOLATO", "regime": "A", "m50": false, "m5": false}],
  ["Veicoli", "M", "autocarro", {"stato": "VALORE_NORMALE"}],
  ["Veicoli", "N", "solo privato", {"stato": "VALORE_NORMALE"}],
  ["Veicoli", "O", "solo aziendale documentato", {"stato": "SOLO_AZIENDALE"}],
  ["Veicoli", "P", "elettrica CO2 senza emissioni", {"stato": "CALCOLATO", "regime": "B", "m50": false, "m5": false}],
  ["Veicoli", "Q", "consegna 2025 senza ordine", {"stato": "INCOMPLETO", "mancanti": ["dataOrdine"]}],
  ["Veicoli", "R", "moto alimentazione dalla scheda", {"stato": "CALCOLATO", "regime": "C", "m50": false, "m5": false}],
  ["Veicoli", "S", "fuori elenco", {"stato": "INCOMPLETO", "mancanti": ["costoKmManuale"], "conCosto": {"stato": "CALCOLATO", "regime": "C"}}],
  ["Veicoli (2)", "E", "restituito a giugno 2026", {"stato": "CALCOLATO", "regime": "B", "m50": false, "m5": false, "periodo": ["2026-01-01", "2026-06-30"]}],
  ["Veicoli (2)", "F", "immatricolata 2020 consegna 2026", {"stato": "CALCOLATO", "regime": "C", "m50": true, "m5": false}],
  ["Veicoli (2)", "G", "dati mancanti", {"stato": "INCOMPLETO"}],
  ["Veicoli (2)", "H", "date incoerenti", {"stato": "ERRORE"}],
  ["Veicoli (2)", "I", "stesso assegnatario", {"stato": "CALCOLATO", "regime": "C", "m50": false, "m5": false, "ripetuto": true}],
  ["Veicoli (2)", "J", "restituito nel 2025", {"stato": "FUORI_PERIODO"}],
  ["Veicoli (2)", "K", "figli non so e somme mancanti", {"stato": "CALCOLATO", "regime": "C", "m50": false, "m5": false, "avvisiMin": 1}],
  ["Veicoli (2)", "L", "date incollate come testo", {"stato": "CALCOLATO", "regime": "C", "m50": false, "m5": false, "periodo": ["2026-01-20", "2026-12-31"]}],
  ["Veicoli (2)", "M", "riassegnazione ante 2020", {"stato": "CALCOLATO", "regime": "A", "m50": false, "m5": false, "dubbio": ["RIASSEGNAZIONE_ANTE_2020"]}],
  ["Veicoli (2)", "N", "immatricolata 2019 concessa 2021", {"stato": "CALCOLATO", "regime": "B", "m50": true, "m5": false, "dubbio": ["IMMATRICOLATA_ANTE_07_2020"]}],
  ["Veicoli (2)", "O", "preassegnazione temporanea", {"stato": "CALCOLATO", "regime": "C", "m50": false, "m5": false, "ripetuto": true, "periodo": ["2026-01-02", "2026-02-28"]}],
  ["Veicoli (2)", "P", "preassegnazione definitiva", {"stato": "CALCOLATO", "regime": "C", "m50": false, "m5": false, "ripetuto": true}]
];

// Importi calcolati a mano (costo ACI x 15.000 km x coefficiente x maggiorazioni x giorni/365).
const IMPORTI = {
  "nuova 2026 benzina": { annuo: 4176.0, periodo: 3958.62, mensile: 329.88, giorni: 346, oltre1000: true, oltre2000: true },
  "CO2 2020 +50 +5": { annuo: 8004.15, periodo: 8004.15 },
  "elettrica CO2 senza emissioni": { annuo: 1673.25, periodo: 1673.25, oltre1000: true, oltre2000: false },
  "preassegnazione temporanea": { annuo: 4176.0, periodo: 663.58, giorni: 58, oltre1000: false, oltre2000: false },
  "preassegnazione definitiva": { annuo: 669.3, periodo: 561.11, giorni: 306, oltre1000: false, oltre2000: false },
};

// Casi dubbi: importi del periodo per la lettura prudente e favorevole.
// Riassegnazione ante 2020 (Giulia diesel 0,6776 €/km, 305 giorni): 30% =
// 2.547,96; nuovo contratto, per alimentazione 50% +50% = 6.369,90.
// Immatricolata 2019 (Golf 0,5568 €/km, anno intero): CO2 30% +50% =
// 3.758,40; per alimentazione 50% +50% = 6.264,00.
const DUBBI = {
  "riassegnazione ante 2020": { prudente: 6369.9, favorevole: 2547.96 },
  "immatricolata 2019 concessa 2021": { prudente: 6264.0, favorevole: 3758.4 },
};

let ok = 0;
let ko = 0;
function verifica(condizione, messaggio) {
  if (condizione) ok++;
  else {
    ko++;
    console.log(`[FAIL] ${messaggio}`);
  }
}

const cartella = await leggiXlsx(readFileSync(join(qui, "fixtures/scheda-prova.xlsx")));
const scheda = leggiScheda(cartella);
verifica(scheda.errori.length === 0, `errori di lettura: ${scheda.errori.join("; ")}`);
verifica(scheda.annoImposta === 2026, `anno d'imposta ${scheda.annoImposta}`);
verifica(scheda.veicoli.length === ATTESI.length, `veicoli letti ${scheda.veicoli.length}, attesi ${ATTESI.length}`);

const ripetuti = assegnatariRipetuti(scheda.veicoli);
const esiti = [];

for (const [foglio, colonna, nome, atteso] of ATTESI) {
  const i = scheda.veicoli.findIndex((v) => v.foglio === foglio && v.colonna === colonna);
  if (i < 0) {
    verifica(false, `${nome}: colonna ${foglio}!${colonna} non letta`);
    continue;
  }
  const v = scheda.veicoli[i];
  const e = valutaVeicolo(v, i, scheda, { righeAciPerId, ripetuti });
  const r = e.risultato;
  const descr = `${nome} (${foglio}!${colonna})`;
  verifica(e.stato === atteso.stato, `${descr}: esito ${e.stato}, atteso ${atteso.stato} ${JSON.stringify(e.prep.mancanti)} ${JSON.stringify(e.prep.nonValidi)} ${e.errori.join("; ")}`);
  if (atteso.regime && r) {
    verifica(r.regime === atteso.regime, `${descr}: regime ${r.regime}, atteso ${atteso.regime}`);
    verifica(r.maggiorazione50Applicata === atteso.m50, `${descr}: maggiorazione 50% ${r.maggiorazione50Applicata}`);
    verifica(r.maggiorazione5Applicata === atteso.m5, `${descr}: maggiorazione 5% ${r.maggiorazione5Applicata}`);
  }
  if (atteso.periodo && r) {
    const p = [e.prep.dati.periodoInizio, e.prep.dati.periodoFine];
    verifica(p.join() === atteso.periodo.join(), `${descr}: periodo ${p.join(" - ")}`);
  }
  if (atteso.mancanti) {
    for (const m of atteso.mancanti) verifica(e.prep.mancanti.includes(m), `${descr}: manca ${m} non segnalato`);
  }
  if (atteso.ripetuto) {
    verifica(e.avvisi.some((a) => a.includes("stesso assegnatario")), `${descr}: avviso assegnatario ripetuto assente`);
  }
  if (atteso.avvisiMin) {
    verifica(e.avvisi.length >= atteso.avvisiMin, `${descr}: ${e.avvisi.length} avvisi`);
  }
  if (atteso.conCosto) {
    const e2 = valutaVeicolo(v, i, scheda, { righeAciPerId, ripetuti, costoKmManuale: 0.65 });
    verifica(e2.stato === atteso.conCosto.stato, `${descr} con costo al km: esito ${e2.stato}`);
    verifica(e2.risultato?.regime === atteso.conCosto.regime, `${descr} con costo al km: regime ${e2.risultato?.regime}`);
    verifica(e2.risultato?.coefficiente === 0.2, `${descr} con costo al km: coefficiente ${e2.risultato?.coefficiente}`);
    verifica(e2.risultato?.fringeBenefitPeriodo === 1901.92, `${descr} con costo al km: periodo ${e2.risultato?.fringeBenefitPeriodo}`);
  }
  if (atteso.dubbio) {
    const cd = e.calcolo?.casoDubbio;
    verifica(cd && cd.codici.join() === atteso.dubbio.join(), `${descr}: caso dubbio ${JSON.stringify(cd?.codici)}`);
    const atteseD = DUBBI[nome];
    verifica(risultatoUsato(e, "prudente").fringeBenefitPeriodo === atteseD.prudente, `${descr}: prudente ${risultatoUsato(e, "prudente").fringeBenefitPeriodo}, atteso ${atteseD.prudente}`);
    verifica(risultatoUsato(e, "favorevole").fringeBenefitPeriodo === atteseD.favorevole, `${descr}: favorevole ${risultatoUsato(e, "favorevole").fringeBenefitPeriodo}, atteso ${atteseD.favorevole}`);
    verifica(!e.avvisi.some((a) => a.startsWith("Caso dubbio")), `${descr}: avviso di caso dubbio ripetuto tra gli avvisi`);
  } else if (e.stato === "CALCOLATO") {
    verifica(!e.calcolo?.casoDubbio, `${descr}: caso dubbio inatteso ${JSON.stringify(e.calcolo?.casoDubbio?.codici)}`);
  }
  esiti.push(e);
  const imp = IMPORTI[nome];
  if (imp) {
    verifica(r?.fringeBenefitAnnuoIntero === imp.annuo, `${descr}: annuo ${r?.fringeBenefitAnnuoIntero}, atteso ${imp.annuo}`);
    verifica(r?.fringeBenefitPeriodo === imp.periodo, `${descr}: periodo ${r?.fringeBenefitPeriodo}, atteso ${imp.periodo}`);
    if (imp.mensile) verifica(r?.fringeBenefitMensilePeriodo === imp.mensile, `${descr}: mensile ${r?.fringeBenefitMensilePeriodo}`);
    if (imp.giorni) verifica(r?.giorni === imp.giorni, `${descr}: giorni ${r?.giorni}`);
    if (imp.oltre1000 !== undefined) {
      const sg = verificaSoglie(r?.fringeBenefitPeriodo, scheda.annoImposta);
      verifica(sg?.superaBase === imp.oltre1000, `${descr}: oltre 1.000 € ${sg?.superaBase}`);
      verifica(sg?.superaConFigli === imp.oltre2000, `${descr}: oltre 2.000 € ${sg?.superaConFigli}`);
    }
  }
}

// Totali per persona: la preassegnazione (663,58 + 561,11 = 1.224,69) supera
// 1.000 € sul totale anche se ogni auto da sola non la supera. "Rossi Mario"
// compare due volte con spazi diversi e va raggruppato.
const totali = totaliPerAssegnatario(esiti, 2026, "prudente");
const santoro = totali.get(chiaveNome("Santoro Elisa"));
verifica(santoro && santoro.calcolati === 2 && santoro.totale === 1224.69, `totale Santoro ${santoro?.totale}`);
verifica(santoro?.soglie.superaBase === true && santoro?.soglie.superaConFigli === false, "soglie sul totale Santoro");
const rossi = totali.get(chiaveNome("Rossi Mario"));
verifica(rossi && rossi.calcolati === 2, `Rossi Mario raggruppato: ${rossi?.calcolati} veicoli`);
const pellegrini = (scelta) => totaliPerAssegnatario(esiti, 2026, scelta).get(chiaveNome("Pellegrini Ugo")).totale;
verifica(pellegrini("prudente") === 6264.0 && pellegrini("favorevole") === 3758.4, "totale con lettura prudente/favorevole");

// Report dei veicoli da completare: situazione e chi deve intervenire.
const perNome = new Map(ATTESI.map(([, , nome], i) => [nome, esiti[i]]));
const REPORT = {
  "dati mancanti": { situazione: "Dati mancanti", chi: "Cliente" },
  "date incoerenti": { situazione: "Dati da correggere", chi: "Cliente" },
  "fuori elenco": { situazione: "Modello fuori elenco ACI", chi: "Studio" },
  "autocarro": { situazione: "Valore normale: calcolo a parte", chi: "Studio" },
  "solo privato": { situazione: "Valore normale: calcolo a parte", chi: "Studio" },
  "consegna 2025 senza ordine": { situazione: "Dati mancanti", chi: "Cliente" },
  "figli non so e somme mancanti": { situazione: "Calcolato, con dati da confermare", chi: "Cliente" },
  "nuova 2026 benzina": null,
  "solo aziendale documentato": null,
  "restituito nel 2025": null,
  "riassegnazione ante 2020": null, // caso dubbio: scelta dello studio, non dato mancante
};
for (const [nome, atteso] of Object.entries(REPORT)) {
  const p = problemiVeicolo(perNome.get(nome));
  if (atteso === null) {
    verifica(p === null, `report "${nome}": atteso nessun problema, trovato ${JSON.stringify(p)}`);
  } else {
    verifica(
      p && p.situazione === atteso.situazione && p.chi === atteso.chi && p.voci.length > 0,
      `report "${nome}": ${JSON.stringify(p)}`
    );
  }
}
const mancantiG = problemiVeicolo(perNome.get("dati mancanti")).voci.map((v) => v.testo);
verifica(mancantiG.includes("Manca: Modello e versione"), `report "dati mancanti": voci ${JSON.stringify(mancantiG)}`);

// Generatore Excel: il file si rilegge con il lettore del sito, con testi,
// accenti, a capo e numeri intatti; un testo che inizia con "=" resta testo.
const xlsx = creaXlsx({
  nomeFoglio: "Da completare",
  righe: [
    [{ v: "Titolo àèìòù €", s: STILI.titolo }],
    [],
    ["Targa", "Cosa manca"].map((v) => ({ v, s: STILI.intestazione })),
    ["AB123CD", { v: "• riga 1\n• riga 2", s: STILI.aCapo }],
    ["=1+1", 12.5],
  ],
  larghezze: [12, 40],
  bloccaRighe: 3,
  filtro: { riga: 3 },
});
const riletto = (await leggiXlsx(xlsx.buffer)).fogli[0];
verifica(riletto.nome === "Da completare", `xlsx: nome foglio ${riletto.nome}`);
verifica(riletto.celle.get("A1") === "Titolo àèìòù €", `xlsx: A1 ${riletto.celle.get("A1")}`);
verifica(riletto.celle.get("B4") === "• riga 1\n• riga 2", `xlsx: B4 ${JSON.stringify(riletto.celle.get("B4"))}`);
verifica(riletto.celle.get("A5") === "=1+1" && riletto.celle.get("B5") === 12.5, "xlsx: testo con = e numero");

// Soglie esattamente al limite: si superano solo oltre l'importo.
const limite = verificaSoglie(1000, 2026);
verifica(limite.superaBase === false && verificaSoglie(1000.01, 2026).superaBase === true, "soglia 1.000 € al limite");
verifica(verificaSoglie(2000, 2026).superaConFigli === false && verificaSoglie(2000.01, 2026).superaConFigli === true, "soglia 2.000 € al limite");
console.log(`Risultato: ${ok}/${ok + ko} verifiche superate.`);
process.exit(ko === 0 ? 0 : 1);
