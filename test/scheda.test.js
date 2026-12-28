// scheda.test.js — test dell'importazione della scheda raccolta dati.
// Runner Node senza dipendenze: node test/scheda.test.js
//
// Legge test/fixtures/scheda-prova.xlsx (scheda vera compilata con dati
// fittizi: 27 veicoli su due fogli, tutti i regimi e i casi particolari,
// compresi i casi dubbi e una preassegnazione), la passa a
// leggiScheda/valutaVeicolo e verifica esito, regime e maggiorazioni di
// ogni veicolo. Per alcuni veicoli verifica anche gli importi, calcolati a
// mano, e per i casi dubbi entrambe le letture. I controlli sui dati errati
// si provano modificando i valori letti dalla stessa scheda.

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
  confrontaSchede,
  controlliIncrociati,
  applicaControlliIncrociati,
} from "../js/scheda.js";
import { creaXlsx, STILI } from "../js/xlsx-writer.js";

const qui = dirname(fileURLToPath(import.meta.url));
const righeAci = JSON.parse(readFileSync(join(qui, "../data/aci-2026.json"), "utf8")).righe;
const righeAciPerId = new Map(righeAci.map((r) => [r.id, r]));

// [foglio, colonna, scenario, atteso]
const ATTESI = [
  ["Veicoli", "E", "nuova 2026 benzina", {"stato": "CALCOLATO", "regime": "C", "m50": false, "m5": false}],
  ["Veicoli", "F", "ante 2020 diesel", {"stato": "CALCOLATO", "regime": "A", "m50": false, "m5": false, "dubbio": ["MAGGIORAZIONI_ANTE_2020"]}],
  ["Veicoli", "G", "CO2 2022", {"stato": "CALCOLATO", "regime": "B", "m50": false, "m5": false}],
  ["Veicoli", "H", "CO2 2020 +50 +5", {"stato": "CALCOLATO", "regime": "B", "m50": true, "m5": true}],
  ["Veicoli", "I", "salvaguardia PHEV", {"stato": "CALCOLATO", "regime": "B", "m50": false, "m5": false, "dubbio": ["SALVAGUARDIA_2025"]}],
  ["Veicoli", "J", "consegna 2025 ordine 2025", {"stato": "CALCOLATO", "regime": "C", "m50": false, "m5": false}],
  ["Veicoli", "K", "riassegnazione CO2", {"stato": "CALCOLATO", "regime": "B", "m50": false, "m5": false}],
  ["Veicoli", "L", "proroga ante 2020", {"stato": "CALCOLATO", "regime": "A", "m50": false, "m5": false, "dubbio": ["MAGGIORAZIONI_ANTE_2020"]}],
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
  ["Veicoli (2)", "M", "riassegnazione ante 2020", {"stato": "CALCOLATO", "regime": "A", "m50": false, "m5": false, "dubbio": ["RIASSEGNAZIONE_ANTE_2020", "MAGGIORAZIONI_ANTE_2020"]}],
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

// Casi dubbi: importi del periodo per la lettura prudente (più alto) e
// favorevole (più basso), e importo che entra nei totali senza cambiare le
// impostazioni.
// Contratti ante 2020 (Giulia diesel 0,6776 €/km, anno intero): 30% =
// 3.049,20; con il +50% = 4.573,80.
// Salvaguardia 2025 (Tonale plug-in 0,6554 €/km): CO2 25% = 2.457,75;
// circolare 10/E, 20% = 1.966,20.
// Riassegnazione ante 2020 (Giulia diesel 0,6776 €/km, 305 giorni): 30% =
// 2.547,96; nuovo contratto, per alimentazione 50% +50% = 6.369,90.
// Immatricolata 2019 (Golf 0,5568 €/km, anno intero): CO2 30% +50% =
// 3.758,40; per alimentazione 50% +50% = 6.264,00.
const DUBBI = {
  "ante 2020 diesel": { prudente: 4573.8, favorevole: 3049.2, totali: 4573.8 },
  "proroga ante 2020": { prudente: 4573.8, favorevole: 3049.2, totali: 4573.8 },
  "salvaguardia PHEV": { prudente: 2457.75, favorevole: 1966.2, totali: 2457.75 },
  "riassegnazione ante 2020": { prudente: 6369.9, favorevole: 2547.96, totali: 6369.9 },
  "immatricolata 2019 concessa 2021": { prudente: 6264.0, favorevole: 3758.4, totali: 6264.0 },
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
    verifica(risultatoUsato(e).fringeBenefitPeriodo === atteseD.totali, `${descr}: nei totali ${risultatoUsato(e).fringeBenefitPeriodo}, atteso ${atteseD.totali}`);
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
  "restituito nel 2025": { situazione: "Non assegnato nell'anno: date da confermare", chi: "Cliente" },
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
verifica(problemiVeicolo(perNome.get("dati mancanti")).situazione === "Dati mancanti", "report: situazione dei soli dati mancanti");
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

// ── Dati sbagliati o incollati ───────────────────────────────────────────

const base = new Map(ATTESI.map(([, , nome], i) => [nome, esiti[i].veicolo]));

// Copia di un veicolo della scheda con alcuni valori cambiati.
function variante(nome, valori, extra = {}) {
  const v = base.get(nome);
  return { ...v, ...extra, grezzo: { ...v.grezzo, ...valori } };
}

function valuta(veicoli, separati = null) {
  const elenco = Array.isArray(veicoli) ? veicoli : [veicoli];
  const rip = assegnatariRipetuti(elenco, separati);
  const es = elenco.map((v, i) => valutaVeicolo(v, i, scheda, { righeAciPerId, ripetuti: rip, separati }));
  const incroci = controlliIncrociati(es, 2026, separati);
  applicaControlliIncrociati(es, incroci);
  return { esiti: es, incroci };
}

const uno = (nome, valori, extra) => valuta(variante(nome, valori, extra)).esiti[0];
const vociReport = (e) => (problemiVeicolo(e)?.voci ?? []).map((v) => v.testo);

// Restituzione prima della consegna: errore e report, mai valore zero.
{
  const e = uno("nuova 2026 benzina", { dataConsegna: "20/01/2026", dataRestituzione: "30/06/2025" });
  verifica(e.stato === "ERRORE" && e.risultato === null, `restituzione prima della consegna: ${e.stato}`);
  verifica(
    vociReport(e).some((t) => t.includes("restituzione (30/06/2025) anteriore alla data di consegna (20/01/2026)")),
    `restituzione prima della consegna, report: ${JSON.stringify(vociReport(e))}`
  );
  const n = uno("autocarro", { dataConsegna: "01/02/2026", dataRestituzione: "31/01/2026" });
  verifica(problemiVeicolo(n).chi === "Cliente e studio", "autocarro con restituzione prima della consegna: report al cliente e allo studio");
  const stessoGiorno = uno("nuova 2026 benzina", { dataConsegna: "20/01/2026", dataRestituzione: "20/01/2026" });
  verifica(stessoGiorno.stato === "CALCOLATO" && stessoGiorno.risultato.giorni === 1, "consegna e restituzione nello stesso giorno: 1 giorno");
}

// Colonna compilata senza targa: si legge e risulta da completare. Una
// colonna davvero vuota, o con le sole scelte generiche, resta esclusa.
{
  const senza = { ...cartella, fogli: cartella.fogli.map((f) => ({ ...f, celle: new Map(f.celle) })) };
  const foglio = senza.fogli.find((f) => f.nome === "Veicoli");
  const rigaDi = (inizio) =>
    Number([...foglio.celle].find(([ref, v]) => /^B\d+$/.test(ref) && String(v).startsWith(inizio))[0].slice(1));
  foglio.celle.delete(`E${rigaDi("Targa")}`);
  for (const ref of [...foglio.celle.keys()]) if (/^F\d+$/.test(ref) && Number(ref.slice(1)) >= rigaDi("Targa")) foglio.celle.delete(ref);
  foglio.celle.set(`F${rigaDi("Rapporto con l'azienda")}`, "Dipendente");
  const letta = leggiScheda(senza);
  const v = letta.veicoli.find((x) => x.foglio === "Veicoli" && x.colonna === "E");
  verifica(letta.veicoli.length === ATTESI.length - 1, `colonna senza targa: ${letta.veicoli.length} veicoli letti`);
  const e = v && valuta(v).esiti[0];
  verifica(e?.stato === "INCOMPLETO" && e.prep.mancanti.join() === "targa", `colonna senza targa: ${e?.stato} ${JSON.stringify(e?.prep.mancanti)}`);
  verifica(e && vociReport(e).includes("Manca: Targa"), "colonna senza targa: assente dal report");
}

// CO2 impossibile: zero o troppo bassa per un'auto non ricaricabile.
{
  const zero = uno("CO2 2022", { co2: 0 });
  verifica(zero.stato === "INCOMPLETO" && zero.prep.mancanti.join() === "co2", `CO2 zero su benzina: ${zero.stato}`);
  verifica(vociReport(zero).some((t) => t.includes("nella scheda è scritto 0")), `CO2 zero, report: ${JSON.stringify(vociReport(zero))}`);
  const co2 = (nome, valori) => uno(nome, valori).avvisi.some((a) => a.startsWith("Emissioni CO2 da verificare"));
  verifica(co2("CO2 2022", { co2: 13 }) === true, "CO2 13 su benzina: non segnalata");
  verifica(vociReport(uno("CO2 2022", { co2: 13 })).length === 1, "CO2 13 su benzina: assente dal report");
  verifica(co2("CO2 2022", { co2: 60 }) === true && co2("CO2 2022", { co2: 61 }) === false, "CO2 su benzina: confine 60/61 g/km");
  verifica(co2("elettrica CO2 senza emissioni", { co2: 120 }) === true, "CO2 120 su elettrica: non segnalata");
  verifica(co2("elettrica CO2 senza emissioni", { co2: 0 }) === false, "CO2 0 su elettrica: segnalata a torto");
  verifica(co2("salvaguardia PHEV", { co2: 30 }) === false, "CO2 30 su plug-in: segnalata a torto");
  verifica(co2("nuova 2026 benzina", { co2: 13 }) === false, "CO2 13 fuori dal regime CO2: segnalata ma non serve");
  const moto = { dataAtto: "02/04/2023", dataConsegna: "03/04/2023", immatricolazione: "01/04/2023", co2: 45 };
  verifica(co2("moto alimentazione dalla scheda", moto) === false, "CO2 45 su moto: segnalata a torto");
}

// Plug-in in salvaguardia senza CO2: serve per le percentuali CO2, quelle
// usate nei totali, quindi il veicolo è da completare.
{
  const e = uno("salvaguardia PHEV", { co2: null });
  verifica(e.stato === "INCOMPLETO" && e.prep.mancanti.join() === "co2", `plug-in senza CO2: ${e.stato} ${e.prep.mancanti}`);
  verifica(vociReport(e).some((t) => t.startsWith("Manca: Emissioni CO2")), "plug-in senza CO2: assente dal report");
}

// Dati incollati: numeri scritti come testo, date impossibili, negativi.
{
  // Golf dal 20/01/2026: 3.958,62 meno le somme addebitate.
  const somme = (v) => uno("nuova 2026 benzina", { sommeAddebitate: v }, { carburanteEscluso: true });
  for (const [scritto, atteso] of [
    ["1.200", 2758.62], ["1.200,00 €", 2758.62], ["1,200.00", 2758.62], ["1200", 2758.62], [1200, 2758.62],
    ["1.234,5", 2724.12], ["12,50", 3946.12], ["12.50", 3946.12], ["0", 3958.62],
  ]) {
    const e = somme(scritto);
    verifica(e.risultato?.fringeBenefitPeriodo === atteso, `somme "${scritto}": ${e.risultato?.fringeBenefitPeriodo}, atteso ${atteso}`);
  }
  for (const scritto of [-500, "-500", "cinquecento", "1.2.3"]) {
    const e = somme(scritto);
    verifica(e.stato === "INCOMPLETO" && e.prep.nonValidi.join() === "sommeAddebitate", `somme "${scritto}": ${e.stato}`);
    verifica(problemiVeicolo(e).situazione === "Valori non validi", `somme "${scritto}": situazione ${problemiVeicolo(e).situazione}`);
    verifica(vociReport(e).some((t) => t.includes(`«${scritto}»`)), `somme "${scritto}", report: ${JSON.stringify(vociReport(e))}`);
  }
  const consegna = (v) => uno("nuova 2026 benzina", { dataConsegna: v });
  for (const [scritto, atteso] of [
    ["20/01/2026", "2026-01-20"], ["20-1-2026", "2026-01-20"], ["20.01.2026", "2026-01-20"],
    ["2026-01-20", "2026-01-20"], ["2026-01-20 00:00:00", "2026-01-20"], [46042, "2026-01-20"], [46042.5, "2026-01-20"],
  ]) {
    verifica(consegna(scritto).prep.dati.dataConsegna === atteso, `data "${scritto}": ${consegna(scritto).prep.dati.dataConsegna}`);
  }
  for (const [scritto, mostrato] of [["31/02/2026", "31/02/2026"], ["20/13/2026", "20/13/2026"], ["20/01/26", "20/01/26"], [2026, "18/07/1905"], ["20/01/2062", "20/01/2062"]]) {
    const e = consegna(scritto);
    verifica(e.stato === "INCOMPLETO" && e.prep.nonValidi.join() === "dataConsegna", `data "${scritto}": ${e.stato} ${JSON.stringify(e.prep.nonValidi)}`);
    verifica(vociReport(e).some((t) => t.includes(`«${mostrato}»`)), `data "${scritto}", report: ${JSON.stringify(vociReport(e))}`);
  }
}

// Somme addebitate: con le schede che non escludono il carburante va
// ricordato di verificarlo; con le nuove no.
{
  const ricorda = (valori, extra) => uno("nuova 2026 benzina", valori, extra).avvisi.some((a) => a.includes("non devono comprendere il carburante"));
  verifica(ricorda({ sommeAddebitate: 600 }, { carburanteEscluso: false }) === true, "carburante: promemoria assente");
  verifica(ricorda({ sommeAddebitate: 600 }, { carburanteEscluso: true }) === false, "carburante: promemoria con la scheda nuova");
  verifica(ricorda({ sommeAddebitate: 0 }, { carburanteEscluso: false }) === false, "carburante: promemoria senza somme");
}

// ── Nomi scritti in modo diverso ─────────────────────────────────────────

for (const [a, b, uguali] of [
  ["Rossi Mario", "MARIO  ROSSI", true],
  ["D'Angelo Niccolò", "NICCOLO’ D’ANGELO", true],
  ["De Luca Anna", "Anna Deluca", true],
  ["Dell'Orto Gianni", "Gianni Dellorto", true],
  ["Rossi, Mario", "Rossi Mario", true],
  ["Rossi Mario", "Rossi Maria", false],
  ["Rossi Mario", "Rossi Mario Luigi", false],
  ["", "", true],
]) {
  verifica((chiaveNome(a) === chiaveNome(b)) === uguali, `nomi "${a}" e "${b}": [${chiaveNome(a)}] [${chiaveNome(b)}]`);
}
{
  // 514,85 + 561,11 = 1.075,96: la soglia si supera solo sul totale.
  const v = [
    variante("preassegnazione temporanea", { nome: "Rossi Mario", dataRestituzione: "14/02/2026", dataConsegna: "01/01/2026" }),
    variante("preassegnazione definitiva", { nome: "Mario Rossi" }),
  ];
  const uniti = valuta(v);
  const t = [...totaliPerAssegnatario(uniti.esiti, 2026).values()];
  verifica(t.length === 1 && t[0].totale === 1075.96 && t[0].soglie.superaBase === true, `nomi uniti: ${JSON.stringify(t)}`);
  verifica(uniti.incroci.nomiUniti.length === 1 && uniti.incroci.nomiUniti[0].varianti.join() === "Rossi Mario,Mario Rossi", "nomi uniti: varianti non segnalate");
  verifica(uniti.esiti.every((e) => e.avvisi.some((a) => a.includes("veicoli sommati come stessa persona"))), "nomi uniti: avviso assente");
  const separati = new Set([chiaveNome("Rossi Mario")]);
  const divisi = valuta(v, separati);
  const d = [...totaliPerAssegnatario(divisi.esiti, 2026, undefined, separati).values()].map((x) => x.totale);
  verifica(d.join() === "514.85,561.11", `nomi separati: ${JSON.stringify(d)}`);
  verifica(valuta([v[0], variante("preassegnazione definitiva", { nome: "ROSSI  mario" })]).incroci.nomiUniti.length === 0, "maiuscole e spazi: segnalati come nomi diversi");
}

// ── Stessa targa su più colonne ──────────────────────────────────────────

{
  const golf = (nome, dal, al, targa = "GG111GG") =>
    variante("nuova 2026 benzina", { targa, nome, dataConsegna: dal, dataRestituzione: al });
  const persone = valuta([golf("Rossi Mario", "20/01/2026", "30/04/2026"), golf("Bianchi Luca", "01/03/2026", null, "gg 111 gg")]);
  const [t] = persone.incroci.targhe;
  const s0 = t?.sovrapposizioni[0];
  verifica(s0 && s0.dal === "2026-03-01" && s0.al === "2026-04-30" && s0.giorni === 61 && !s0.stessaPersona, `giorni in comune: ${JSON.stringify(t)}`);
  verifica(
    vociReport(persone.esiti[0]).some((x) => x.includes("Bianchi Luca") && x.includes("61 giorni")),
    `giorni in comune, report: ${JSON.stringify(vociReport(persone.esiti[0]))}`
  );
  const passaggio = valuta([golf("Rossi Mario", "20/01/2026", "30/04/2026"), golf("Bianchi Luca", "30/04/2026", null)]);
  verifica(passaggio.incroci.targhe[0].sovrapposizioni.length === 0 && passaggio.incroci.targhe[0].verificabile, "passaggio nello stesso giorno: segnalato a torto");
  verifica(passaggio.esiti.every((e) => problemiVeicolo(e) === null), "passaggio regolare: finito nel report");
  const doppio = valuta([golf("Rossi Mario", "20/01/2026", null), golf("Mario Rossi", "20/01/2026", null)]);
  verifica(doppio.incroci.targhe[0].sovrapposizioni[0]?.stessaPersona === true, "doppione della stessa persona non riconosciuto");
  const senzaData = valuta([golf("Rossi Mario", null, null), golf("Bianchi Luca", "01/03/2026", null)]);
  verifica(senzaData.incroci.targhe[0].verificabile === false, "targa ripetuta senza date: data per regolare");
}

// ── Proroga con la data del rinnovo scritta come consegna ────────────────

{
  // Golf nel regime CO2 (30%), prima consegna il 20/01/2023, rinnovo dal
  // 01/07/2026: anno intero 2.505,60; dal rinnovo 184 giorni, 1.263,10.
  const PROROGA = "Proroga allo stesso dipendente";
  const golf = (valori) =>
    variante("riassegnazione CO2", { tipoAssegnazione: PROROGA, dataAtto: "01/07/2026", dataConsegna: "01/07/2026", ...valori });
  const segnalata = (e) => e.proroga !== null && vociReport(e).some((t) => t.startsWith("Proroga: con consegna"));

  const rinnovo = valuta(golf()).esiti[0];
  verifica(rinnovo.risultato.giorni === 184 && rinnovo.risultato.fringeBenefitPeriodo === 1263.1, `proroga dal rinnovo: ${rinnovo.risultato?.fringeBenefitPeriodo}`);
  verifica(segnalata(rinnovo) && rinnovo.proroga.dal === "2026-01-01" && rinnovo.proroga.al === "2026-06-30", `proroga dal rinnovo: ${JSON.stringify(rinnovo.proroga)}`);
  verifica(problemiVeicolo(rinnovo).chi === "Cliente", "proroga dal rinnovo: report non al cliente");

  const giusta = valuta(golf({ dataConsegna: "20/01/2023" })).esiti[0];
  verifica(giusta.risultato.giorni === 365 && giusta.risultato.fringeBenefitPeriodo === 2505.6, `proroga con la consegna vera: ${giusta.risultato?.fringeBenefitPeriodo}`);
  verifica(!segnalata(giusta) && giusta.avvisi.length === 0 && problemiVeicolo(giusta) === null, `proroga con la consegna vera: ${JSON.stringify(giusta.avvisi)}`);

  verifica(!segnalata(valuta(golf({ dataConsegna: "01/01/2026" })).esiti[0]), "proroga dal 1° gennaio: segnalata, ma l'anno è intero");
  verifica(!segnalata(valuta(golf({ origAtto: "01/07/2026", origConsegna: "01/07/2026" })).esiti[0]), "proroga con prima concessione nello stesso giorno: segnalata a torto");
  verifica(!segnalata(valuta(golf({ tipoAssegnazione: "Riassegnazione da altro dipendente" })).esiti[0]), "riassegnazione: segnalata come proroga");
  verifica(valuta(golf({ origAtto: "05/02/2026", origConsegna: "10/02/2026", immatricolazione: "01/02/2026" })).esiti[0].proroga?.dal === "2026-02-10", "proroga di un'auto concessa nell'anno: giorni non contati sbagliati");
  verifica(segnalata(valuta(golf({ origAtto: null, origConsegna: null })).esiti[0]), "proroga senza prima concessione: non segnalata");
  const dopo = valuta(golf({ dataAtto: "01/01/2027", dataConsegna: "01/01/2027" })).esiti[0];
  verifica(dopo.stato === "FUORI_PERIODO" && segnalata(dopo) && dopo.proroga.al === "2026-12-31", `proroga dal 2027: ${dopo.stato} ${JSON.stringify(dopo.proroga)}`);

  // Anno già diviso in due colonne della stessa persona: niente da segnalare.
  const prima = variante("CO2 2022", { targa: "GG222GG", nome: "Fontana Marco", dataConsegna: "20/01/2023", dataAtto: "10/01/2023", dataRestituzione: "30/06/2026" });
  verifica(!segnalata(valuta([prima, golf({ targa: "GG222GG" })]).esiti[1]), "anno diviso in due colonne: segnalato a torto");
  const altro = variante("CO2 2022", { targa: "GG222GG", nome: "Verdi Luca", dataConsegna: "20/01/2023", dataAtto: "10/01/2023", dataRestituzione: "30/06/2026" });
  verifica(segnalata(valuta([altro, golf({ targa: "GG222GG" })]).esiti[1]), "prima l'auto era di un'altra persona: non segnalato");
}

// ── Stesso importo con tutte le letture, optional e somme addebitate ─────

{
  const una = (nome, valori = {}) => valuta([variante(nome, { targa: "HH888HH", ...valori })]).esiti[0];
  const ha = (e, inizio) => e.avvisi.filter((a) => a.startsWith(inizio)).length;
  const vecchia = { immatricolazione: "10/02/2020", dataAtto: "01/03/2021", dataConsegna: "10/03/2021" };

  const uguale = una("CO2 2022", { ...vecchia, co2: 175 });
  verifica(uguale.calcolo.casoDubbio === null && uguale.calcolo.stessoImporto?.letture.length === 2, "CO2 175: ancora caso dubbio");
  verifica(uguale.avvisi.length === 0 && problemiVeicolo(uguale) === null, `CO2 175: avvisi ${JSON.stringify(uguale.avvisi)}`);
  verifica(risultatoUsato(uguale, "prudente").fringeBenefitPeriodo === risultatoUsato(uguale, "favorevole").fringeBenefitPeriodo, "CO2 175: importi diversi");
  verifica(una("CO2 2022", { ...vecchia, co2: 130 }).calcolo.casoDubbio !== null, "CO2 130: non è più un caso dubbio");

  const ACC = "Accessori pagati dal dipendente";
  const dipendente = una("nuova 2026 benzina", { accessori: "Sì, pagati dal dipendente" });
  verifica(ha(dipendente, ACC) === 1 && vociReport(dipendente).some((t) => t.startsWith(`${ACC}: confermare`)), "accessori del dipendente: avviso o voce del report assenti");
  verifica(ha(una("nuova 2026 benzina"), ACC) === 0, "nessun accessorio: avviso a torto");
  verifica(ha(una("ante 2020 diesel", { accessori: "Sì, pagati dal dipendente" }), ACC) === 1, "ante 2020: avviso assente anche se serve alla lettura con le maggiorazioni");

  const SOMME = "Somme addebitate su un'auto in regime CO2";
  const somme = una("CO2 2022", { sommeAddebitate: 600 });
  verifica(ha(somme, SOMME) === 1 && vociReport(somme).some((t) => t.includes("indicare se comprendono optional")), "somme nel regime CO2: avviso o voce del report assenti");
  verifica(ha(una("CO2 2022"), SOMME) === 0, "nessuna somma: avviso a torto");
  verifica(ha(una("nuova 2026 benzina", { sommeAddebitate: 600 }), SOMME) === 0, "regime per alimentazione: avviso a torto");
  verifica(ha(una("salvaguardia PHEV", { sommeAddebitate: 300 }), SOMME) === 1, "ordine 2024 e consegna 2025: avviso assente anche se serve alla lettura CO2");
}

// ── File con lo stesso nome ──────────────────────────────────────────────

{
  const con = (...targhe) => ({ veicoli: targhe.map((targa) => ({ grezzo: { targa } })) });
  verifica(confrontaSchede(con("AA1", "AA2"), con("aa 1", "AA2", "AA3")) === "SOSTITUISCE", "stesse targhe più una: non riconosciuta come nuova versione");
  verifica(confrontaSchede(con("AA1", "AA2"), con("BB1", "BB2")) === "DIVERSA", "targhe diverse: scambiata per una nuova versione");
  verifica(confrontaSchede(con("AA1", "AA2", "AA3", "AA4"), con("AA4", "BB1", "BB2")) === "DIVERSA", "una sola targa in comune su tre: scambiata per una nuova versione");
  verifica(confrontaSchede(con(), con("AA1")) === "SOSTITUISCE", "file prima vuoto: non sostituito");
  verifica(confrontaSchede(con("AA1"), con()) === "DIVERSA", "file nuovo vuoto: ha sostituito quello compilato");
}

console.log(`Risultato: ${ok}/${ok + ko} verifiche superate.`);
process.exit(ko === 0 ? 0 : 1);
