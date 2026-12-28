// cases.js — unica fonte dei casi di test per il motore di calcolo del
// fringe benefit auto. Importato sia da run-tests.js (Node) sia da
// engine.test.html (browser): nessun caso va definito altrove, per
// evitare che le due suite divergano silenziosamente (come già accaduto
// quando la versione browser non era mai stata eseguita davvero).
//
// Ogni caso espone run(): () => { pass, atteso, ottenuto, instances }.
// - pass: esito delle asserzioni specifiche del caso (regime, coefficiente,
//   valori, breakdown...).
// - instances: uno o più { result, attendeErrore, warningsAttesi } — un
//   caso può eseguire più chiamate a computeFringeBenefit (es. confini CO2,
//   confronto tra due valori di un flag).
//
// L'ASSERZIONE AUTOMATICA (valutaIstanza) è definita UNA SOLA VOLTA qui e
// applicata a ogni instance da entrambi i runner:
//   - se !attendeErrore: result.errors deve essere vuoto;
//   - se attendeErrore: result.errors deve essere non vuoto;
//   - in ogni caso: result.warnings deve coincidere esattamente (come
//     multi-insieme, via sottostringa) con warningsAttesi — nessun warning
//     mancante, nessuno spurio.
// Senza questo controllo un test può risultare verde pur avendo il motore
// emesso un errore bloccante o un warning inatteso: è esattamente il
// difetto già trovato su T8/T9/T11/T12 (errors) e il rischio equivalente,
// mai controllato finora, sui warnings.

import { computeFringeBenefit } from "../js/engine.js";
import {
  calcolaConCasiDubbi,
  letturaScelta,
  risultatoScelto,
  SCELTE_DEFAULT,
  testoStessoImporto,
} from "../js/casi-dubbi.js";
import { allineaPeriodoAllaConsegna } from "../js/periodo.js";

// ─────────────────────────────────────────────────────────────────────────
// Input di base con valori neutri, usato come punto di partenza per ogni
// test tramite override dei soli campi rilevanti.
//
// Valori neutri usati quando il caso di test non specifica un dato:
//   - aciRowId: placeholder; è però obbligatorio con
//     fonteValoreBase = "ACI".
//   - fonteValoreBase "ACI" con valoreConvenzionaleAnnuo e notaFonteValore
//     a null: modalità standard, da tabella ACI.
//   - alimentazione/costoKm di default: ICE / 0,50 (sovrascritti quando
//     il test indica un'alimentazione o un costoKm specifico).
//   - co2: null di default, valorizzata a 145 g/km (fascia 30%) nei casi
//     che ricadono nel REGIME_B: lì la CO2 è un dato obbligatorio, quindi
//     null non è un valore neutro ammissibile.
//   - dataPrimaImmatricolazione default "2025-01-01": deve restare
//     coerente con dataConsegnaAlDipendente (la consegna non può essere
//     anteriore all'immatricolazione, controllo bloccante) — nei test con
//     una consegna in un anno anteriore al 2025 il valore viene
//     esplicitamente anticipato.
//   - dataStipulaContratto default "2026-01-15" e dataConsegnaAlDipendente
//     default "2026-02-01": cadono nel regime C di default (non in nessuna
//     finestra transitoria), per non alterare il regime nei test che non
//     lo mettono alla prova.
//   - dataOrdineDatore: null di default (non sempre presente in pratica).
//   - tipoAtto: PRIMA_ASSEGNAZIONE di default.
//   - annoImposta 2026 con periodo coincidente con l'intero anno (365 gg).
//   - accessoriNonAci: ASSENTI, sommeTrattenute/altriFringeBenefitAnno: 0,
//     figliFiscalmenteACarico: false, qualifica: DIPENDENTE,
//     usoEsclusivamenteAziendale: false.
// ─────────────────────────────────────────────────────────────────────────
function baseInput(overrides = {}) {
  return {
    aciRowId: "esempio-1",
    fonteValoreBase: "ACI",
    costoKm: 0.5,
    valoreConvenzionaleAnnuo: null,
    notaFonteValore: null,
    alimentazione: "ICE",
    co2: null,
    dataPrimaImmatricolazione: "2025-01-01",
    dataOrdineDatore: null,
    dataStipulaContratto: "2026-01-15",
    dataConsegnaAlDipendente: "2026-02-01",
    tipoAtto: "PRIMA_ASSEGNAZIONE",
    contrattoOriginario: null,
    annoImposta: 2026,
    dataInizioPeriodo: "2026-01-01",
    dataFinePeriodo: "2026-12-31",
    accessoriNonAci: "ASSENTI",
    sommeTrattenute: 0,
    altriFringeBenefitAnno: 0,
    figliFiscalmenteACarico: false,
    qualifica: "DIPENDENTE",
    usoEsclusivamenteAziendale: false,
    ...overrides,
  };
}

// Costruisce una singola instance per la valutazione generica.
function istanza(result, opzioni = {}) {
  return {
    result,
    attendeErrore: opzioni.attendeErrore === true,
    warningsAttesi: opzioni.warningsAttesi ?? [],
  };
}

// Valuta una singola instance secondo il contratto descritto in testa al
// file. Restituisce un array di stringhe con i problemi trovati (vuoto se
// tutto ok).
function valutaIstanza({ result, attendeErrore, warningsAttesi }) {
  const problemi = [];
  const erroriAttuali = result?.errors ?? [];

  if (attendeErrore) {
    if (erroriAttuali.length === 0) {
      problemi.push(`atteso errors non vuoto, ottenuto errors=[]`);
    }
  } else if (erroriAttuali.length > 0) {
    problemi.push(
      `ASSERZIONE AUTOMATICA ERRORS FALLITA — atteso errors vuoto, ottenuto errors=${JSON.stringify(erroriAttuali)}`
    );
  }

  const warningsAttuali = result?.warnings ?? [];
  const rimanenti = [...warningsAttuali];
  const mancanti = [];
  for (const pattern of warningsAttesi) {
    const idx = rimanenti.findIndex((w) => w.includes(pattern));
    if (idx === -1) {
      mancanti.push(pattern);
    } else {
      rimanenti.splice(idx, 1);
    }
  }
  if (mancanti.length > 0 || rimanenti.length > 0) {
    problemi.push(
      `ASSERZIONE AUTOMATICA WARNINGS FALLITA — attesi=${JSON.stringify(warningsAttesi)}, ottenuti=${JSON.stringify(warningsAttuali)}` +
        (mancanti.length ? ` | mancanti=${JSON.stringify(mancanti)}` : "") +
        (rimanenti.length ? ` | spuri=${JSON.stringify(rimanenti)}` : "")
    );
  }

  return problemi;
}

// Esegue un caso e applica l'asserzione automatica a tutte le sue
// instance. Unico punto usato da entrambi i runner.
export function valutaCaso(caso) {
  const esito = caso.run();
  let problemi = [];
  for (const ist of esito.instances ?? []) {
    problemi = problemi.concat(valutaIstanza(ist));
  }
  return {
    id: caso.id,
    descrizione: caso.descrizione,
    pass: esito.pass && problemi.length === 0,
    atteso: esito.atteso,
    ottenuto: esito.ottenuto,
    problemi,
  };
}

export const casi = [];
function test(id, descrizione, run) {
  casi.push({ id, descrizione, run });
}

// ─────────────────────────────────────────────────────────────────────────
// T1
test("T1", "REGIME_C, BEV, coeff 10%, atteso 675,00", () => {
  const r = computeFringeBenefit(
    baseInput({
      costoKm: 0.45,
      alimentazione: "BEV",
      dataPrimaImmatricolazione: "2024-03-15",
      dataOrdineDatore: "2025-01-10",
      dataStipulaContratto: "2025-11-10",
      dataConsegnaAlDipendente: "2025-12-01",
    })
  );
  const pass = r.regime === "C" && r.coefficiente === 0.1 && r.fringeBenefitPeriodo === 675.0;
  return {
    pass,
    instances: [istanza(r)],
    atteso: "regime=C, coefficiente=0.10, fringeBenefitPeriodo=675.00",
    ottenuto: `regime=${r.regime}, coefficiente=${r.coefficiente}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}`,
  };
});

// T2
test("T2", "REGIME_B, ICE co2 145, coeff 30%, +50% attivo, atteso 4.050,00", () => {
  const r = computeFringeBenefit(
    baseInput({
      costoKm: 0.6,
      alimentazione: "ICE",
      co2: 145,
      dataPrimaImmatricolazione: "2020-09-20",
      dataOrdineDatore: "2024-11-15",
      dataStipulaContratto: "2025-01-20",
      dataConsegnaAlDipendente: "2025-02-05",
    })
  );
  const pass =
    r.regime === "B" &&
    r.coefficiente === 0.3 &&
    r.maggiorazione50Applicata === true &&
    r.fringeBenefitPeriodo === 4050.0;
  return {
    pass,
    instances: [istanza(r)],
    atteso: "regime=B, coefficiente=0.30, maggiorazione50Applicata=true, fringeBenefitPeriodo=4050.00",
    ottenuto: `regime=${r.regime}, coefficiente=${r.coefficiente}, maggiorazione50Applicata=${r.maggiorazione50Applicata}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}`,
  };
});

// T3
test("T3", "come T2 ma accessori ACQUISTATI_DALL_AZIENDA, atteso 4.252,50", () => {
  const r = computeFringeBenefit(
    baseInput({
      costoKm: 0.6,
      alimentazione: "ICE",
      co2: 145,
      dataPrimaImmatricolazione: "2020-09-20",
      dataOrdineDatore: "2024-11-15",
      dataStipulaContratto: "2025-01-20",
      dataConsegnaAlDipendente: "2025-02-05",
      accessoriNonAci: "ACQUISTATI_DALL_AZIENDA",
    })
  );
  const pass = r.fringeBenefitPeriodo === 4252.5 && r.maggiorazione5Applicata === true;
  return {
    pass,
    instances: [istanza(r)],
    atteso: "fringeBenefitPeriodo=4252.50, maggiorazione5Applicata=true",
    ottenuto: `fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, maggiorazione5Applicata=${r.maggiorazione5Applicata}`,
  };
});

// T4
test("T4", "come T3 ma trattenute 1.000, atteso 3.252,50, eccedenza 0", () => {
  const r = computeFringeBenefit(
    baseInput({
      costoKm: 0.6,
      alimentazione: "ICE",
      co2: 145,
      dataPrimaImmatricolazione: "2020-09-20",
      dataOrdineDatore: "2024-11-15",
      dataStipulaContratto: "2025-01-20",
      dataConsegnaAlDipendente: "2025-02-05",
      accessoriNonAci: "ACQUISTATI_DALL_AZIENDA",
      sommeTrattenute: 1000,
    })
  );
  // Lettura letterale (maggiorazioni sul valore già netto delle somme
  // trattenute): (2.700 − 1.000) × 1,5 × 1,05 = 2.677,50, segnalata.
  const pass =
    r.fringeBenefitPeriodo === 3252.5 && r.eccedenzaNonDeducibile === 0 && r.valoreTrattenuteAlNetto === 2677.5;
  return {
    pass,
    instances: [
      istanza(r, { warningsAttesi: ["Somme addebitate e maggiorazioni", "Somme addebitate su un'auto in regime CO2"] }),
    ],
    atteso: "fringeBenefitPeriodo=3252.50, eccedenzaNonDeducibile=0, valoreTrattenuteAlNetto=2677.50",
    ottenuto: `fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, eccedenzaNonDeducibile=${r.eccedenzaNonDeducibile}, valoreTrattenuteAlNetto=${r.valoreTrattenuteAlNetto}`,
  };
});

// T5
test("T5", "come T2 ma accessori ACQUISTATI_DAL_LAVORATORE, atteso 4.050,00, magg5=false", () => {
  const r = computeFringeBenefit(
    baseInput({
      costoKm: 0.6,
      alimentazione: "ICE",
      co2: 145,
      dataPrimaImmatricolazione: "2020-09-20",
      dataOrdineDatore: "2024-11-15",
      dataStipulaContratto: "2025-01-20",
      dataConsegnaAlDipendente: "2025-02-05",
      accessoriNonAci: "ACQUISTATI_DAL_LAVORATORE",
    })
  );
  const pass = r.fringeBenefitPeriodo === 4050.0 && r.maggiorazione5Applicata === false;
  return {
    pass,
    instances: [istanza(r, { warningsAttesi: ["Accessori pagati dal dipendente"] })],
    atteso: "fringeBenefitPeriodo=4050.00, maggiorazione5Applicata=false",
    ottenuto: `fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, maggiorazione5Applicata=${r.maggiorazione5Applicata}`,
  };
});

// T6
test("T6", "REGIME_C, PHEV, 184 gg, coeff 20%, atteso 756,16", () => {
  const r = computeFringeBenefit(
    baseInput({
      costoKm: 0.5,
      alimentazione: "PHEV",
      dataPrimaImmatricolazione: "2025-06-10",
      dataOrdineDatore: null,
      dataStipulaContratto: "2026-01-01",
      dataConsegnaAlDipendente: "2026-07-01",
      dataInizioPeriodo: "2026-07-01",
      dataFinePeriodo: "2026-12-31",
    })
  );
  const pass = r.regime === "C" && r.coefficiente === 0.2 && r.fringeBenefitPeriodo === 756.16;
  return {
    pass,
    instances: [istanza(r)],
    atteso: "regime=C, coefficiente=0.20, fringeBenefitPeriodo=756.16",
    ottenuto: `regime=${r.regime}, coefficiente=${r.coefficiente}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}`,
  };
});

// T7
test("T7", "ordine 10/02/2025, consegna 01/04/2025 -> regime C (non salvaguardia)", () => {
  const r = computeFringeBenefit(
    baseInput({
      dataOrdineDatore: "2025-02-10",
      dataConsegnaAlDipendente: "2025-04-01",
      dataStipulaContratto: "2025-01-15",
    })
  );
  const pass = r.regime === "C";
  return { pass, instances: [istanza(r)], atteso: "regime=C", ottenuto: `regime=${r.regime}` };
});

// T8 — co2 145 g/km: valore neutro necessario, il caso ricade in REGIME_B.
test("T8", "ordine 15/11/2024, consegna 20/09/2025 -> regime B (estensione al 31/12/2025)", () => {
  const r = computeFringeBenefit(
    baseInput({
      dataOrdineDatore: "2024-11-15",
      dataConsegnaAlDipendente: "2025-09-20",
      dataStipulaContratto: "2025-01-15",
      co2: 145,
    })
  );
  const pass = r.regime === "B";
  return { pass, instances: [istanza(r)], atteso: "regime=B", ottenuto: `regime=${r.regime}` };
});

// T9 — co2 145 g/km e dataPrimaImmatricolazione anticipata: valori neutri
// necessari, il caso ricade in REGIME_B con consegna nel 2023 (il default
// dataPrimaImmatricolazione "2025-01-01" sarebbe successivo alla consegna:
// stesso genere di bug di fixture già trovato su T8/T9/T11/T12 lo scorso
// giro, qui riemerso con il nuovo controllo di coerenza cronologica).
test("T9", "consegna 10/03/2023 -> regime B", () => {
  const r = computeFringeBenefit(
    baseInput({
      dataPrimaImmatricolazione: "2022-01-01",
      dataConsegnaAlDipendente: "2023-03-10",
      dataStipulaContratto: "2023-02-01",
      co2: 145,
    })
  );
  const pass = r.regime === "B";
  return { pass, instances: [istanza(r)], atteso: "regime=B", ottenuto: `regime=${r.regime}` };
});

// T10
test("T10", "stipula 15/05/2020, consegna 01/06/2020, immatr. 2019 -> regime A, coeff 30%, caso dubbio sul +50%", () => {
  const r = computeFringeBenefit(
    baseInput({
      dataStipulaContratto: "2020-05-15",
      dataConsegnaAlDipendente: "2020-06-01",
      dataPrimaImmatricolazione: "2019-05-01",
    })
  );
  const pass =
    r.regime === "A" &&
    r.coefficiente === 0.3 &&
    r.maggiorazione50Applicata === false &&
    r.annoDecorrenzaMaggiorazione50 === null &&
    r.casiDubbi.join() === "MAGGIORAZIONI_ANTE_2020";
  return {
    pass,
    instances: [istanza(r, { warningsAttesi: ["Caso dubbio"] })],
    atteso: "regime=A, coefficiente=0.30, maggiorazione50Applicata=false, nessuna decorrenza del +50%, casiDubbi=[MAGGIORAZIONI_ANTE_2020]",
    ottenuto: `regime=${r.regime}, coefficiente=${r.coefficiente}, maggiorazione50Applicata=${r.maggiorazione50Applicata}, decorrenza=${r.annoDecorrenzaMaggiorazione50}, casiDubbi=${JSON.stringify(r.casiDubbi)}`,
  };
});

// T11 (PROROGA) — co2 145 g/km e dataPrimaImmatricolazione anticipata: la
// data di prima immatricolazione è unica per il veicolo e deve precedere
// anche la consegna del contratto ORIGINARIO (2023-03-10), non solo quella
// del contratto in esame.
test("T11", "PROROGA 2026 di contratto originario con consegna 10/03/2023 -> regime B", () => {
  const r = computeFringeBenefit(
    baseInput({
      tipoAtto: "PROROGA",
      co2: 145,
      dataPrimaImmatricolazione: "2022-01-01",
      contrattoOriginario: {
        dataOrdineDatore: null,
        dataStipulaContratto: "2022-06-01",
        dataConsegnaAlDipendente: "2023-03-10",
      },
    })
  );
  const pass = r.regime === "B";
  return { pass, instances: [istanza(r)], atteso: "regime=B", ottenuto: `regime=${r.regime}` };
});

// T12 (RIASSEGNAZIONE) — stessa ragione di T11 per dataPrimaImmatricolazione.
test("T12", "RIASSEGNAZIONE 2026, veicolo consegnato al primo dipendente 01/06/2023 -> regime B", () => {
  const r = computeFringeBenefit(
    baseInput({
      tipoAtto: "RIASSEGNAZIONE",
      co2: 145,
      dataPrimaImmatricolazione: "2022-01-01",
      contrattoOriginario: {
        dataOrdineDatore: null,
        dataStipulaContratto: "2023-05-01",
        dataConsegnaAlDipendente: "2023-06-01",
      },
    })
  );
  const pass = r.regime === "B";
  return { pass, instances: [istanza(r)], atteso: "regime=B", ottenuto: `regime=${r.regime}` };
});

// T13
test("T13", "trattenute 1.500 su valore ~1.000 -> risultato 0,00, eccedenza 500", () => {
  const r = computeFringeBenefit(
    baseInput({
      costoKm: 1000 / 7500, // base*coeff(50%) = 1000
      alimentazione: "ICE",
      sommeTrattenute: 1500,
    })
  );
  const pass = r.fringeBenefitPeriodo === 0 && Math.abs(r.eccedenzaNonDeducibile - 500) < 0.01;
  return {
    pass,
    instances: [istanza(r, { warningsAttesi: ["Trattenute eccedenti"] })],
    atteso: "fringeBenefitPeriodo=0.00, eccedenzaNonDeducibile≈500.00",
    ottenuto: `fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, eccedenzaNonDeducibile=${r.eccedenzaNonDeducibile}`,
  };
});

// T14
test("T14", "soglia: FB auto 1.900 + altri 300, no figli -> supera, imponibile 2.200", () => {
  const r = computeFringeBenefit(
    baseInput({
      costoKm: 1900 / 7500, // base*coeff(50%) = 1900
      alimentazione: "ICE",
      altriFringeBenefitAnno: 300,
      figliFiscalmenteACarico: false,
    })
  );
  const pass = r.superaSoglia === true && r.imponibileDopoSoglia === 2200;
  return {
    pass,
    instances: [istanza(r)],
    atteso: "superaSoglia=true, imponibileDopoSoglia=2200.00",
    ottenuto: `superaSoglia=${r.superaSoglia}, imponibileDopoSoglia=${r.imponibileDopoSoglia}`,
  };
});

// T15
test("T15", "soglia: FB auto 780, altri 0, no figli -> non supera, imponibile 0", () => {
  const r = computeFringeBenefit(
    baseInput({
      costoKm: 0.104, // base*coeff(50%) = 780
      alimentazione: "ICE",
      altriFringeBenefitAnno: 0,
      figliFiscalmenteACarico: false,
    })
  );
  const pass = r.superaSoglia === false && r.imponibileDopoSoglia === 0;
  return {
    pass,
    instances: [istanza(r)],
    atteso: "superaSoglia=false, imponibileDopoSoglia=0.00",
    ottenuto: `superaSoglia=${r.superaSoglia}, imponibileDopoSoglia=${r.imponibileDopoSoglia}`,
  };
});

// T16
test("T16", "confini CO2: 60->25%, 61->30%, 160->30%, 161->50%, 190->50%, 191->60%", () => {
  const casiCo2 = [
    [60, 0.25],
    [61, 0.3],
    [160, 0.3],
    [161, 0.5],
    [190, 0.5],
    [191, 0.6],
  ];
  const dettagli = casiCo2.map(([co2, atteso]) => {
    const r = computeFringeBenefit(
      baseInput({
        costoKm: 0.5,
        alimentazione: "ICE",
        co2,
        dataPrimaImmatricolazione: "2022-01-01",
        dataStipulaContratto: "2023-01-01",
        dataConsegnaAlDipendente: "2023-06-01",
      })
    );
    return {
      co2,
      atteso,
      ottenuto: r.coefficiente,
      regime: r.regime,
      result: r,
      ok: r.regime === "B" && r.coefficiente === atteso,
    };
  });
  const pass = dettagli.every((d) => d.ok);
  return {
    pass,
    instances: dettagli.map((d) => istanza(d.result)),
    atteso: casiCo2.map(([co2, c]) => `co2=${co2}->${c}`).join(", "),
    ottenuto: dettagli.map((d) => `co2=${d.co2}->${d.ottenuto}(${d.regime})`).join(", "),
  };
});

// T17
test("T17", "confini anzianità: immatr. 2021, anno 2026 no +50%; anno 2027 +50%", () => {
  const r2026 = computeFringeBenefit(
    baseInput({
      dataPrimaImmatricolazione: "2021-06-01",
      annoImposta: 2026,
      dataInizioPeriodo: "2026-01-01",
      dataFinePeriodo: "2026-12-31",
    })
  );
  const r2027 = computeFringeBenefit(
    baseInput({
      dataPrimaImmatricolazione: "2021-06-01",
      annoImposta: 2027,
      dataInizioPeriodo: "2027-01-01",
      dataFinePeriodo: "2027-12-31",
    })
  );
  const pass = r2026.maggiorazione50Applicata === false && r2027.maggiorazione50Applicata === true;
  return {
    pass,
    instances: [istanza(r2026), istanza(r2027)],
    atteso: "anno2026: maggiorazione50Applicata=false; anno2027: maggiorazione50Applicata=true",
    ottenuto: `anno2026: ${r2026.maggiorazione50Applicata}; anno2027: ${r2027.maggiorazione50Applicata}`,
  };
});

// T18 — dataPrimaImmatricolazione anticipata: stesso motivo di T9 (senza
// questa correzione la consegna 2023-06-01 sarebbe anteriore al default
// 2025-01-01, mascherando con un errore cronologico l'errore di CO2
// mancante che il test vuole effettivamente verificare).
test(
  "T18",
  "REGIME_B senza co2 -> errore bloccante, nessun calcolo",
  () => {
    const r = computeFringeBenefit(
      baseInput({
        alimentazione: "ICE",
        co2: null,
        dataPrimaImmatricolazione: "2022-01-01",
        dataStipulaContratto: "2023-01-01",
        dataConsegnaAlDipendente: "2023-06-01",
      })
    );
    const pass = r.errors.length > 0 && r.fringeBenefitPeriodo === null;
    return {
      pass,
      instances: [istanza(r, { attendeErrore: true })],
      atteso: "errors.length>0, fringeBenefitPeriodo=null",
      ottenuto: `errors.length=${r.errors.length}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}`,
    };
  }
);

// T19
test("T19", "usoEsclusivamenteAziendale true -> risultato 0, regime E", () => {
  const r = computeFringeBenefit(baseInput({ usoEsclusivamenteAziendale: true }));
  const pass = r.regime === "E" && r.fringeBenefitPeriodo === 0;
  return {
    pass,
    instances: [istanza(r)],
    atteso: "regime=E, fringeBenefitPeriodo=0",
    ottenuto: `regime=${r.regime}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}`,
  };
});

// T20
test("T20", "stipula 27/12/2024, consegna 15/03/2026 -> regime C con warning caso di confine", () => {
  const r = computeFringeBenefit(
    baseInput({
      dataStipulaContratto: "2024-12-27",
      dataConsegnaAlDipendente: "2026-03-15",
      dataOrdineDatore: null,
    })
  );
  const confine = r.warnings.some((w) => w.toLowerCase().includes("confine"));
  const pass = r.regime === "C" && confine;
  return {
    pass,
    instances: [istanza(r, { warningsAttesi: ["Caso di confine"] })],
    atteso: "regime=C, warning caso di confine presente",
    ottenuto: `regime=${r.regime}, warning confine presente=${confine}`,
  };
});

// T21
test("T21", "REGIME_A con accessori ACQUISTATI_DALL_AZIENDA, lettura senza maggiorazioni -> nessun +5%", () => {
  const r = computeFringeBenefit(
    baseInput({
      dataStipulaContratto: "2020-05-15",
      dataConsegnaAlDipendente: "2020-06-01",
      dataPrimaImmatricolazione: "2019-05-01",
      accessoriNonAci: "ACQUISTATI_DALL_AZIENDA",
    })
  );
  // costoKm 0,50 × 15.000 × 30% = 2.250,00, senza alcuna maggiorazione.
  const pass =
    r.regime === "A" && r.maggiorazione5Applicata === false && r.fringeBenefitPeriodo === 2250;
  return {
    pass,
    instances: [istanza(r, { warningsAttesi: ["Caso dubbio"] })],
    atteso: "regime=A, maggiorazione5Applicata=false, fringeBenefitPeriodo=2250.00",
    ottenuto: `regime=${r.regime}, maggiorazione5Applicata=${r.maggiorazione5Applicata}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}`,
  };
});

// T22
test("T22", "caso T6 (01/07–31/12): 6 mesi di competenza, mensile ≈ 126,03 (non 63,01)", () => {
  const r = computeFringeBenefit(
    baseInput({
      costoKm: 0.5,
      alimentazione: "PHEV",
      dataPrimaImmatricolazione: "2025-06-10",
      dataOrdineDatore: null,
      dataStipulaContratto: "2026-01-01",
      dataConsegnaAlDipendente: "2026-07-01",
      dataInizioPeriodo: "2026-07-01",
      dataFinePeriodo: "2026-12-31",
    })
  );
  const pass =
    r.giorni === 184 &&
    r.mesiCompetenza === 6 &&
    r.fringeBenefitAnnuoIntero === 1500 &&
    r.fringeBenefitMensilePeriodo === 126.03;
  return {
    pass,
    instances: [istanza(r)],
    atteso:
      "giorni=184, mesiCompetenza=6, fringeBenefitAnnuoIntero=1500.00, fringeBenefitMensilePeriodo=126.03",
    ottenuto: `giorni=${r.giorni}, mesiCompetenza=${r.mesiCompetenza}, fringeBenefitAnnuoIntero=${r.fringeBenefitAnnuoIntero}, fringeBenefitMensilePeriodo=${r.fringeBenefitMensilePeriodo}`,
  };
});

// T23
test(
  "T23",
  "dataFinePeriodo anteriore a dataInizioPeriodo -> errore bloccante",
  () => {
    const r = computeFringeBenefit(
      baseInput({
        dataInizioPeriodo: "2026-06-01",
        dataFinePeriodo: "2026-03-01",
      })
    );
    const pass = r.errors.length > 0 && r.fringeBenefitPeriodo === null;
    return {
      pass,
      instances: [istanza(r, { attendeErrore: true })],
      atteso: "errors.length>0, fringeBenefitPeriodo=null",
      ottenuto: `errors.length=${r.errors.length}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, errors=${JSON.stringify(r.errors)}`,
    };
  }
);

// T24
test(
  "T24",
  "periodo fuori dall'anno d'imposta (2025 con annoImposta 2026) -> errore bloccante",
  () => {
    const r = computeFringeBenefit(
      baseInput({
        annoImposta: 2026,
        dataStipulaContratto: "2025-01-15",
        dataConsegnaAlDipendente: "2025-02-01",
        dataInizioPeriodo: "2025-01-01",
        dataFinePeriodo: "2025-12-31",
      })
    );
    const pass = r.errors.length > 0 && r.fringeBenefitPeriodo === null;
    return {
      pass,
      instances: [istanza(r, { attendeErrore: true })],
      atteso: "errors.length>0, fringeBenefitPeriodo=null",
      ottenuto: `errors.length=${r.errors.length}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, errors=${JSON.stringify(r.errors)}`,
    };
  }
);

// T25
test("T25", "stipula 01/06/2025, consegna 01/02/2026 -> regime C con warning caso di confine", () => {
  const r = computeFringeBenefit(
    baseInput({
      dataStipulaContratto: "2025-06-01",
      dataConsegnaAlDipendente: "2026-02-01",
      dataOrdineDatore: null,
    })
  );
  const confine = r.warnings.some((w) => w.toLowerCase().includes("confine"));
  const pass = r.regime === "C" && confine;
  return {
    pass,
    instances: [istanza(r, { warningsAttesi: ["Caso di confine"] })],
    atteso: "regime=C, warning caso di confine presente",
    ottenuto: `regime=${r.regime}, warning confine presente=${confine}`,
  };
});

// T26
test("T26", "mesi di competenza a cavallo di mese: 20/01–10/02 -> 22 giorni, 2 mesi", () => {
  const r = computeFringeBenefit(
    baseInput({
      dataInizioPeriodo: "2026-01-20",
      dataFinePeriodo: "2026-02-10",
    })
  );
  const pass = r.giorni === 22 && r.mesiCompetenza === 2;
  return {
    pass,
    instances: [istanza(r)],
    atteso: "giorni=22, mesiCompetenza=2",
    ottenuto: `giorni=${r.giorni}, mesiCompetenza=${r.mesiCompetenza}`,
  };
});

// T27
test("T27", "il +50% colpisce anche gli elettrici: BEV immatr. 2019 -> 1.350,00", () => {
  const r = computeFringeBenefit(
    baseInput({
      costoKm: 0.6,
      alimentazione: "BEV",
      dataPrimaImmatricolazione: "2019-04-01",
    })
  );
  const pass =
    r.regime === "C" &&
    r.coefficiente === 0.1 &&
    r.maggiorazione50Applicata === true &&
    r.fringeBenefitPeriodo === 1350.0;
  return {
    pass,
    instances: [istanza(r)],
    atteso: "regime=C, coefficiente=0.10, maggiorazione50Applicata=true, fringeBenefitPeriodo=1350.00",
    ottenuto: `regime=${r.regime}, coefficiente=${r.coefficiente}, maggiorazione50Applicata=${r.maggiorazione50Applicata}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}`,
  };
});

// T28
test("T28", "cumulo +50% e +5% in regime C: ICE immatr. 2019 con accessori azienda -> 7.087,50", () => {
  const r = computeFringeBenefit(
    baseInput({
      costoKm: 0.6,
      alimentazione: "ICE",
      dataPrimaImmatricolazione: "2019-04-01",
      accessoriNonAci: "ACQUISTATI_DALL_AZIENDA",
    })
  );
  const pass =
    r.maggiorazione50Applicata === true &&
    r.maggiorazione5Applicata === true &&
    r.fringeBenefitPeriodo === 7087.5;
  return {
    pass,
    instances: [istanza(r)],
    atteso: "maggiorazione50Applicata=true, maggiorazione5Applicata=true, fringeBenefitPeriodo=7087.50",
    ottenuto: `maggiorazione50Applicata=${r.maggiorazione50Applicata}, maggiorazione5Applicata=${r.maggiorazione5Applicata}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}`,
  };
});

// T29
test("T29", "COSTO_KM_MANUALE 0,60 €/km -> 4.500,00 con warning valore manuale", () => {
  const r = computeFringeBenefit(
    baseInput({
      fonteValoreBase: "COSTO_KM_MANUALE",
      aciRowId: null,
      costoKm: 0.6,
      valoreConvenzionaleAnnuo: null,
      notaFonteValore: "Veicolo fuori produzione: assunta la riga ACI del modello più simile.",
      alimentazione: "ICE",
      dataPrimaImmatricolazione: "2024-05-01",
    })
  );
  const warningManuale = r.warnings.some((w) => w.includes("inserito manualmente"));
  const pass =
    r.fringeBenefitPeriodo === 4500.0 &&
    warningManuale &&
    r.fonteValoreBase === "COSTO_KM_MANUALE";
  return {
    pass,
    instances: [istanza(r, { warningsAttesi: ["inserito manualmente"] })],
    atteso: "fringeBenefitPeriodo=4500.00, warning valore manuale presente, fonteValoreBase=COSTO_KM_MANUALE",
    ottenuto: `fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, warning manuale=${warningManuale}, fonteValoreBase=${r.fonteValoreBase}`,
  };
});

// T30
test("T30", "VALORE_CONVENZIONALE_MANUALE 9.000 -> 4.500,00 e nessuna moltiplicazione per 15.000", () => {
  const r = computeFringeBenefit(
    baseInput({
      fonteValoreBase: "VALORE_CONVENZIONALE_MANUALE",
      aciRowId: null,
      costoKm: null,
      valoreConvenzionaleAnnuo: 9000,
      notaFonteValore: "Versione estera non presente in tabella: valore convenzionale del modello equivalente.",
      alimentazione: "ICE",
      dataPrimaImmatricolazione: "2024-05-01",
    })
  );
  const passo2 = r.breakdown.find((b) => b.passo === 2);
  const senzaMoltiplicazione = !r.breakdown.some((b) =>
    /15\.?000/.test(`${b.descrizione} ${b.operazione}`)
  );
  const pass =
    r.fringeBenefitPeriodo === 4500.0 &&
    senzaMoltiplicazione &&
    passo2.fonte === "VALORE_CONVENZIONALE_MANUALE" &&
    passo2.valoreDopo === 9000;
  return {
    pass,
    instances: [istanza(r, { warningsAttesi: ["inserito manualmente"] })],
    atteso:
      "fringeBenefitPeriodo=4500.00, breakdown senza moltiplicazione per 15000, passo2.fonte=VALORE_CONVENZIONALE_MANUALE, passo2.valoreDopo=9000",
    ottenuto: `fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, senzaMoltiplicazione=${senzaMoltiplicazione}, passo2.fonte=${passo2.fonte}, passo2.valoreDopo=${passo2.valoreDopo}`,
  };
});

// T31
test(
  "T31",
  "modalità manuale senza notaFonteValore -> errore bloccante",
  () => {
    const r = computeFringeBenefit(
      baseInput({
        fonteValoreBase: "COSTO_KM_MANUALE",
        aciRowId: null,
        costoKm: 0.6,
        valoreConvenzionaleAnnuo: null,
        notaFonteValore: null,
      })
    );
    const pass = r.errors.length > 0 && r.fringeBenefitPeriodo === null;
    return {
      pass,
      instances: [istanza(r, { attendeErrore: true })],
      atteso: "errors.length>0, fringeBenefitPeriodo=null",
      ottenuto: `errors.length=${r.errors.length}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, errors=${JSON.stringify(r.errors)}`,
    };
  }
);

// T32
test(
  "T32",
  'fonteValoreBase "ACI" con costoKm null -> errore bloccante',
  () => {
    const r = computeFringeBenefit(baseInput({ fonteValoreBase: "ACI", costoKm: null }));
    const pass = r.errors.length > 0 && r.fringeBenefitPeriodo === null;
    return {
      pass,
      instances: [istanza(r, { attendeErrore: true })],
      atteso: "errors.length>0, fringeBenefitPeriodo=null",
      ottenuto: `errors.length=${r.errors.length}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, errors=${JSON.stringify(r.errors)}`,
    };
  }
);

// T33
test(
  "T33",
  "COSTO_KM_MANUALE con anche valoreConvenzionaleAnnuo valorizzato -> errore bloccante (input contraddittorio)",
  () => {
    const r = computeFringeBenefit(
      baseInput({
        fonteValoreBase: "COSTO_KM_MANUALE",
        aciRowId: null,
        costoKm: 0.6,
        valoreConvenzionaleAnnuo: 9000,
        notaFonteValore: "Nota presente: l'errore deve dipendere solo dalla contraddizione tra i due campi.",
      })
    );
    const contraddizione = r.errors.some((e) => e.includes("contraddittorio"));
    const pass = r.errors.length > 0 && contraddizione && r.fringeBenefitPeriodo === null;
    return {
      pass,
      instances: [istanza(r, { attendeErrore: true })],
      atteso: "errors.length>0 con errore di input contraddittorio, fringeBenefitPeriodo=null",
      ottenuto: `errors.length=${r.errors.length}, contraddizione=${contraddizione}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, errors=${JSON.stringify(r.errors)}`,
    };
  }
);

// T34 — verifica del flag interpretativo APPLICA_FORFAIT_A_CASI_CONFINE,
// cablato in resolveRegime (in precedenza dichiarato in config.js ma mai
// importato né usato).
test("T34", "APPLICA_FORFAIT_A_CASI_CONFINE = false -> il caso di confine diventa errore bloccante", () => {
  const input = baseInput({
    dataStipulaContratto: "2024-12-27",
    dataConsegnaAlDipendente: "2026-03-15",
    dataOrdineDatore: null,
  });
  const conFlagTrue = computeFringeBenefit(input); // default da config.js
  const conFlagFalse = computeFringeBenefit(input, { applicaForfaitACasiConfine: false });
  const pass =
    conFlagTrue.errors.length === 0 &&
    conFlagTrue.fringeBenefitPeriodo !== null &&
    conFlagFalse.errors.length > 0 &&
    conFlagFalse.fringeBenefitPeriodo === null;
  return {
    pass,
    instances: [
      istanza(conFlagTrue, { warningsAttesi: ["Caso di confine"] }),
      istanza(conFlagFalse, { attendeErrore: true }),
    ],
    atteso: "flag true: errors vuoto e calcolo eseguito; flag false: errore bloccante e nessun calcolo",
    ottenuto: `flag true: errors.length=${conFlagTrue.errors.length}, fringeBenefitPeriodo=${conFlagTrue.fringeBenefitPeriodo}; flag false: errors.length=${conFlagFalse.errors.length}, fringeBenefitPeriodo=${conFlagFalse.fringeBenefitPeriodo}`,
  };
});

// T35 — coerenza cronologica: consegna anteriore alla prima immatricolazione.
test("T35", "consegna anteriore alla prima immatricolazione -> bloccante", () => {
  const r = computeFringeBenefit(
    baseInput({
      dataPrimaImmatricolazione: "2026-06-01", // dopo la consegna di default (2026-02-01)
    })
  );
  const pass = r.errors.length > 0 && r.fringeBenefitPeriodo === null;
  return {
    pass,
    instances: [istanza(r, { attendeErrore: true })],
    atteso: "errors.length>0, fringeBenefitPeriodo=null",
    ottenuto: `errors.length=${r.errors.length}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, errors=${JSON.stringify(r.errors)}`,
  };
});

// T36 — coerenza cronologica: consegna anteriore all'ordine.
test("T36", "consegna anteriore all'ordine -> bloccante", () => {
  const r = computeFringeBenefit(
    baseInput({
      dataOrdineDatore: "2026-03-01", // dopo la consegna di default (2026-02-01)
    })
  );
  const pass = r.errors.length > 0 && r.fringeBenefitPeriodo === null;
  return {
    pass,
    instances: [istanza(r, { attendeErrore: true })],
    atteso: "errors.length>0, fringeBenefitPeriodo=null",
    ottenuto: `errors.length=${r.errors.length}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, errors=${JSON.stringify(r.errors)}`,
  };
});

// T37 — coerenza cronologica: consegna anteriore alla stipula, non
// bloccante ma segnalata (esistono casi legittimi: consegna anticipata
// con formalizzazione successiva dell'atto).
test("T37", "consegna anteriore alla stipula -> calcolo eseguito, warning presente, errors vuoto", () => {
  const r = computeFringeBenefit(
    baseInput({
      dataStipulaContratto: "2026-03-01", // dopo la consegna di default (2026-02-01)
    })
  );
  const pass = r.errors.length === 0 && r.fringeBenefitPeriodo !== null;
  return {
    pass,
    instances: [istanza(r, { warningsAttesi: ["Consegna anteriore alla stipula"] })],
    atteso: "errors.length=0, fringeBenefitPeriodo!=null, warning presente",
    ottenuto: `errors.length=${r.errors.length}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}`,
  };
});

// T38 — coerenza cronologica tra contratto in esame e contratto
// originario: una RIASSEGNAZIONE non può avere date anteriori a quelle
// del contratto originario.
test("T38", "RIASSEGNAZIONE con date anteriori a quelle del contratto originario -> bloccante", () => {
  const r = computeFringeBenefit(
    baseInput({
      tipoAtto: "RIASSEGNAZIONE",
      dataPrimaImmatricolazione: "2022-01-01",
      dataOrdineDatore: null,
      dataStipulaContratto: "2023-01-01", // anteriore alla stipula originaria
      dataConsegnaAlDipendente: "2023-02-01", // anteriore alla consegna originaria
      contrattoOriginario: {
        dataOrdineDatore: null,
        dataStipulaContratto: "2024-01-01",
        dataConsegnaAlDipendente: "2024-02-01",
      },
    })
  );
  const pass = r.errors.length > 0 && r.fringeBenefitPeriodo === null;
  return {
    pass,
    instances: [istanza(r, { attendeErrore: true })],
    atteso: "errors.length>0, fringeBenefitPeriodo=null",
    ottenuto: `errors.length=${r.errors.length}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, errors=${JSON.stringify(r.errors)}`,
  };
});

// ─────────────────────────────────────────────────────────────────────────
// Periodo d'imposta e casi dubbi (D.Lgs. 148/2026 senza prassi AdE)
// ─────────────────────────────────────────────────────────────────────────

// T39 — il 2025 resta regolato dalle norme allora vigenti.
test("T39", "periodo d'imposta 2025 -> errore bloccante (regole D.Lgs. 148/2026 dal 2026)", () => {
  const r = computeFringeBenefit(
    baseInput({
      dataPrimaImmatricolazione: "2018-03-01",
      dataStipulaContratto: "2023-05-01",
      dataConsegnaAlDipendente: "2023-05-01",
      co2: 130,
      annoImposta: 2025,
      dataInizioPeriodo: "2025-01-01",
      dataFinePeriodo: "2025-12-31",
    })
  );
  const pass = r.errors.some((e) => e.startsWith("Periodo d'imposta 2025 non gestito")) && r.fringeBenefitPeriodo === null;
  return {
    pass,
    instances: [istanza(r, { attendeErrore: true })],
    atteso: "errore 'Periodo d'imposta 2025 non gestito', fringeBenefitPeriodo=null",
    ottenuto: `errors=${JSON.stringify(r.errors)}`,
  };
});

// Auto con contratto ante luglio 2020 riassegnata nel 2026: costo 0,50 €/km.
function riassegnazioneAnte2020(overrides = {}) {
  return baseInput({
    tipoAtto: "RIASSEGNAZIONE",
    dataPrimaImmatricolazione: "2019-03-01",
    dataStipulaContratto: "2026-01-01",
    dataConsegnaAlDipendente: "2026-01-01",
    contrattoOriginario: {
      dataOrdineDatore: null,
      dataStipulaContratto: "2019-04-01",
      dataConsegnaAlDipendente: "2019-04-10",
    },
    ...overrides,
  });
}

// T40 — lettura di default: il 30% segue il veicolo (2.250,00), con
// avviso di caso dubbio.
test("T40", "riassegnazione di auto ante luglio 2020, lettura 'continuità' -> regime A 2.250,00 + caso dubbio", () => {
  const r = computeFringeBenefit(riassegnazioneAnte2020());
  const pass =
    r.regime === "A" &&
    r.fringeBenefitPeriodo === 2250 &&
    r.casiDubbi.includes("RIASSEGNAZIONE_ANTE_2020");
  return {
    pass,
    instances: [istanza(r, { warningsAttesi: ["Caso dubbio: veicolo concesso", "Caso dubbio: contratto stipulato"] })],
    atteso: "regime=A, fringeBenefitPeriodo=2250.00, casiDubbi contiene RIASSEGNAZIONE_ANTE_2020",
    ottenuto: `regime=${r.regime}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, casiDubbi=${JSON.stringify(r.casiDubbi)}`,
  };
});

// T41 — lettura alternativa: nuovo contratto -> regime C 50% + 50% =
// 0,50 × 15.000 × 50% × 1,5 = 5.625,00.
test("T41", "riassegnazione di auto ante luglio 2020, lettura 'nuovo contratto' -> regime C +50% 5.625,00", () => {
  const r = computeFringeBenefit(riassegnazioneAnte2020(), { letturaRiassegnazioneAnte2020: "NUOVO_CONTRATTO" });
  const pass =
    r.regime === "C" && r.coefficiente === 0.5 && r.maggiorazione50Applicata === true && r.fringeBenefitPeriodo === 5625;
  return {
    pass,
    instances: [istanza(r, { warningsAttesi: ["Caso dubbio"] })],
    atteso: "regime=C, coefficiente=0.50, maggiorazione50Applicata=true, fringeBenefitPeriodo=5625.00",
    ottenuto: `regime=${r.regime}, coefficiente=${r.coefficiente}, maggiorazione50Applicata=${r.maggiorazione50Applicata}, fringeBenefitPeriodo=${r.fringeBenefitPeriodo}`,
  };
});

// T42 — con la proroga dello stesso contratto ante luglio 2020 il 30% non è
// in dubbio; resta il dubbio sulle maggiorazioni.
test("T42", "proroga di contratto ante luglio 2020 -> regime A, dubbio solo sulle maggiorazioni", () => {
  const r = computeFringeBenefit(riassegnazioneAnte2020({ tipoAtto: "PROROGA" }));
  const pass = r.regime === "A" && r.casiDubbi.join() === "MAGGIORAZIONI_ANTE_2020";
  return {
    pass,
    instances: [istanza(r, { warningsAttesi: ["Caso dubbio"] })],
    atteso: "regime=A, casiDubbi=[MAGGIORAZIONI_ANTE_2020]",
    ottenuto: `regime=${r.regime}, casiDubbi=${JSON.stringify(r.casiDubbi)}`,
  };
});

// Auto immatricolata nel 2019 e concessa nel 2021, CO2 130 g/km.
function immatricolataAnte2020(overrides = {}) {
  return baseInput({
    dataPrimaImmatricolazione: "2019-11-01",
    dataStipulaContratto: "2021-03-01",
    dataConsegnaAlDipendente: "2021-03-10",
    co2: 130,
    ...overrides,
  });
}

// T43 — lettura di default: regime CO2 30% + 50% = 3.375,00, caso dubbio.
// Con la lettura alternativa: regime per alimentazione 50% + 50% = 5.625,00.
test("T43", "auto immatricolata 2019 concessa 2021: CO2 3.375,00 / alimentazione 5.625,00, caso dubbio", () => {
  const co2 = computeFringeBenefit(immatricolataAnte2020());
  const alim = computeFringeBenefit(immatricolataAnte2020(), { letturaImmatricolateAnte2020: "ALIMENTAZIONE" });
  const pass =
    co2.regime === "B" && co2.fringeBenefitPeriodo === 3375 && co2.casiDubbi.includes("IMMATRICOLATA_ANTE_07_2020") &&
    alim.regime === "C" && alim.fringeBenefitPeriodo === 5625 && alim.maggiorazione50Applicata === true;
  return {
    pass,
    instances: [
      istanza(co2, { warningsAttesi: ["Caso dubbio"] }),
      istanza(alim, { warningsAttesi: ["Caso dubbio"] }),
    ],
    atteso: "CO2: regime=B 3375.00 con caso dubbio; alimentazione: regime=C 5625.00 con +50%",
    ottenuto: `CO2: regime=${co2.regime} ${co2.fringeBenefitPeriodo} ${JSON.stringify(co2.casiDubbi)}; alimentazione: regime=${alim.regime} ${alim.fringeBenefitPeriodo} +50%=${alim.maggiorazione50Applicata}`,
  };
});

// T44 — confine: immatricolata il 01/07/2020 è "nuova immatricolazione"
// (ris. 46/E/2020), nessun caso dubbio; il 30/06/2020 sì.
test("T44", "confine immatricolazione: 01/07/2020 nessun dubbio, 30/06/2020 caso dubbio", () => {
  const dal = computeFringeBenefit(immatricolataAnte2020({ dataPrimaImmatricolazione: "2020-07-01" }));
  const prima = computeFringeBenefit(immatricolataAnte2020({ dataPrimaImmatricolazione: "2020-06-30" }));
  const pass = dal.casiDubbi.length === 0 && prima.casiDubbi.includes("IMMATRICOLATA_ANTE_07_2020");
  return {
    pass,
    instances: [istanza(dal), istanza(prima, { warningsAttesi: ["Caso dubbio"] })],
    atteso: "01/07/2020: casiDubbi=[]; 30/06/2020: IMMATRICOLATA_ANTE_07_2020",
    ottenuto: `01/07/2020: ${JSON.stringify(dal.casiDubbi)}; 30/06/2020: ${JSON.stringify(prima.casiDubbi)}`,
  };
});

// T45 — calcolaConCasiDubbi: entrambe le letture, prudente = importo più
// alto, favorevole = importo più basso.
test("T45", "calcolaConCasiDubbi: riassegnazione ante 2020 -> prudente 5.625,00, favorevole 2.250,00", () => {
  const c = calcolaConCasiDubbi(riassegnazioneAnte2020());
  const cd = c.casoDubbio;
  const pass =
    cd !== null &&
    cd.letture.map((l) => l.risultato.fringeBenefitPeriodo).join() === "5625,3375,2250" &&
    cd.completo === true &&
    risultatoScelto(c, "prudente").fringeBenefitPeriodo === 5625 &&
    risultatoScelto(c, "favorevole").fringeBenefitPeriodo === 2250 &&
    cd.spiegazioni.length === 2;
  return {
    pass,
    instances: [istanza(c.risultato, { warningsAttesi: ["Caso dubbio: veicolo concesso", "Caso dubbio: contratto stipulato"] })],
    atteso: "3 letture (5625.00, 3375.00 con le maggiorazioni, 2250.00), 2 spiegazioni",
    ottenuto: cd
      ? `${cd.letture.length} letture (${cd.letture.map((l) => `${l.etichetta}: ${l.risultato.fringeBenefitPeriodo}`).join("; ")}), completo=${cd.completo}`
      : "nessun caso dubbio",
  };
});

// T46 — riassegnazione nel 2023 di un'auto ante luglio 2020 senza CO2: la
// lettura "nuovo contratto" ricade nel regime CO2 e anche nel secondo caso
// dubbio; quella lettura non è calcolabile e viene segnalata.
test("T46", "riassegnazione 2023 di auto ante 2020 senza CO2 -> 4 letture, una non calcolabile", () => {
  const c = calcolaConCasiDubbi(
    riassegnazioneAnte2020({ dataStipulaContratto: "2023-02-01", dataConsegnaAlDipendente: "2023-02-01" })
  );
  const cd = c.casoDubbio;
  const nonCalc = cd?.letture.filter((l) => !l.calcolabile) ?? [];
  const pass =
    cd !== null &&
    cd.codici.length === 3 &&
    cd.letture.length === 4 &&
    nonCalc.length === 1 &&
    nonCalc[0].motivo.includes("CO2") &&
    cd.completo === false;
  return {
    pass,
    instances: [istanza(c.risultato, { warningsAttesi: ["Caso dubbio: veicolo concesso", "Caso dubbio: contratto stipulato"] })],
    atteso: "3 codici, 4 letture di cui 1 non calcolabile per CO2 mancante",
    ottenuto: cd ? `codici=${JSON.stringify(cd.codici)}, letture=${cd.letture.length}, non calcolabili=${nonCalc.length}` : "nessun caso dubbio",
  };
});

// T47 — un'auto senza casi dubbi non viene ricalcolata.
test("T47", "calcolaConCasiDubbi su caso ordinario -> casoDubbio null", () => {
  const c = calcolaConCasiDubbi(baseInput());
  const pass = c.casoDubbio === null && c.risultato.regime === "C";
  return {
    pass,
    instances: [istanza(c.risultato)],
    atteso: "casoDubbio=null, regime=C",
    ottenuto: `casoDubbio=${c.casoDubbio}, regime=${c.risultato.regime}`,
  };
});

// T48 — somme trattenute senza maggiorazioni: l'ordine è irrilevante,
// nessuna segnalazione. Auto 2025, 0,50 €/km, 50%: 3.750 − 600 = 3.150,00.
test("T48", "somme trattenute senza maggiorazioni -> nessuna segnalazione sull'ordine", () => {
  const r = computeFringeBenefit(baseInput({ sommeTrattenute: 600 }));
  const pass = r.fringeBenefitPeriodo === 3150 && r.valoreTrattenuteAlNetto === null;
  return {
    pass,
    instances: [istanza(r)],
    atteso: "fringeBenefitPeriodo=3150.00, valoreTrattenuteAlNetto=null",
    ottenuto: `fringeBenefitPeriodo=${r.fringeBenefitPeriodo}, valoreTrattenuteAlNetto=${r.valoreTrattenuteAlNetto}`,
  };
});

// Auto ordinata nel 2024 con immatricolazione, contratto e consegna nel 2025:
// costo 0,50 €/km, quindi 7.500,00 € di valore convenzionale.
function salvaguardia2025(overrides = {}) {
  return baseInput({
    dataPrimaImmatricolazione: "2025-02-20",
    dataOrdineDatore: "2024-10-15",
    dataStipulaContratto: "2025-03-03",
    dataConsegnaAlDipendente: "2025-03-10",
    ...overrides,
  });
}

// T49 — elettrica: 25% (comma 48-bis alla lettera) = 1.875,00, usata nei
// totali; 10% (circ. 10/E/2025) = 750,00. Plug-in: 20% = 1.500,00.
test("T49", "salvaguardia 2025, elettrica e plug-in: caso dubbio, nei totali le percentuali CO2", () => {
  const bev = calcolaConCasiDubbi(salvaguardia2025({ alimentazione: "BEV", co2: 0 }));
  const phev = calcolaConCasiDubbi(salvaguardia2025({ alimentazione: "PHEV", co2: 30 }));
  const importi = (c) => [
    risultatoScelto(c).fringeBenefitPeriodo,
    risultatoScelto(c, "favorevole").fringeBenefitPeriodo,
    c.casoDubbio?.codici.join(),
  ].join(" / ");
  const ottenuto = `BEV ${importi(bev)}; PHEV ${importi(phev)}`;
  const atteso = "BEV 1875 / 750 / SALVAGUARDIA_2025; PHEV 1875 / 1500 / SALVAGUARDIA_2025";
  return {
    pass: ottenuto === atteso,
    instances: [
      istanza(bev.risultato, { warningsAttesi: ["Caso dubbio"] }),
      istanza(phev.risultato, { warningsAttesi: ["Caso dubbio"] }),
    ],
    atteso,
    ottenuto,
  };
});

// T50 — termica: fino a 190 g/km il 50% non conviene e resta il regime CO2;
// oltre, 60% = 4.500,00 nei totali contro 50% = 3.750,00.
test("T50", "salvaguardia 2025, termica: 190 g/km nessun dubbio, 191 g/km 4.500,00 / 3.750,00", () => {
  const a = calcolaConCasiDubbi(salvaguardia2025({ co2: 190 }));
  const b = calcolaConCasiDubbi(salvaguardia2025({ co2: 191 }));
  const pass =
    a.casoDubbio === null && a.risultato.regime === "B" && a.risultato.coefficiente === 0.5 &&
    risultatoScelto(b).fringeBenefitPeriodo === 4500 &&
    risultatoScelto(b, "favorevole").fringeBenefitPeriodo === 3750;
  return {
    pass,
    instances: [istanza(a.risultato), istanza(b.risultato, { warningsAttesi: ["Caso dubbio"] })],
    atteso: "190: regime=B 50% senza dubbio; 191: 4500.00 nei totali, 3750.00 l'altra lettura",
    ottenuto: `190: regime=${a.risultato.regime} ${a.risultato.coefficiente}; 191: ${risultatoScelto(b).fringeBenefitPeriodo} / ${risultatoScelto(b, "favorevole").fringeBenefitPeriodo}`,
  };
});

// T51 — i tre requisiti (immatricolazione, contratto, consegna) devono
// cadere tutti dal 01/01/2025: se uno è precedente resta il regime CO2.
test("T51", "salvaguardia 2025: un requisito nel 2024 -> regime CO2 senza dubbio", () => {
  const bev = { alimentazione: "BEV", co2: 0 };
  const contratto = computeFringeBenefit(salvaguardia2025({ ...bev, dataStipulaContratto: "2024-12-31" }));
  const immatricolazione = computeFringeBenefit(salvaguardia2025({ ...bev, dataPrimaImmatricolazione: "2024-12-31" }));
  const confine = computeFringeBenefit(
    salvaguardia2025({ ...bev, dataPrimaImmatricolazione: "2025-01-01", dataStipulaContratto: "2025-01-01", dataConsegnaAlDipendente: "2025-01-01" })
  );
  const pass =
    contratto.regime === "B" && contratto.casiDubbi.length === 0 &&
    immatricolazione.regime === "B" && immatricolazione.casiDubbi.length === 0 &&
    confine.regime === "B" && confine.casiDubbi.join() === "SALVAGUARDIA_2025";
  return {
    pass,
    instances: [istanza(contratto), istanza(immatricolazione), istanza(confine, { warningsAttesi: ["Caso dubbio"] })],
    atteso: "contratto 2024: B; immatricolazione 2024: B; tutto dal 01/01/2025: C con caso dubbio",
    ottenuto: `contratto 2024: ${contratto.regime}; immatricolazione 2024: ${immatricolazione.regime}; tutto dal 01/01/2025: ${confine.regime} ${JSON.stringify(confine.casiDubbi)}`,
  };
});

// T52 — contratto ante luglio 2020 ancora in corso: 30% = 2.250,00; con il
// +50% 3.375,00 (nei totali); con anche il +5% 3.543,75. Se nessuna
// maggiorazione spetterebbe (auto del 2021) non c'è dubbio.
test("T52", "contratto ante luglio 2020 in corso: nei totali con le maggiorazioni, 3.375,00 / 3.543,75", () => {
  const ante = (overrides) =>
    calcolaConCasiDubbi(
      baseInput({
        dataPrimaImmatricolazione: "2019-05-01",
        dataStipulaContratto: "2020-05-15",
        dataConsegnaAlDipendente: "2020-06-01",
        ...overrides,
      })
    );
  const base = ante();
  const accessori = ante({ accessoriNonAci: "ACQUISTATI_DALL_AZIENDA" });
  const giovane = ante({ dataPrimaImmatricolazione: "2021-01-10", dataConsegnaAlDipendente: "2021-01-15" });
  const pass =
    risultatoScelto(base).fringeBenefitPeriodo === 3375 &&
    risultatoScelto(base, "favorevole").fringeBenefitPeriodo === 2250 &&
    risultatoScelto(accessori).fringeBenefitPeriodo === 3543.75 &&
    giovane.casoDubbio === null && giovane.risultato.fringeBenefitPeriodo === 2250;
  return {
    pass,
    instances: [
      istanza(base.risultato, { warningsAttesi: ["Caso dubbio"] }),
      istanza(accessori.risultato, { warningsAttesi: ["Caso dubbio"] }),
      istanza(giovane.risultato),
    ],
    atteso: "3375.00 (altra lettura 2250.00); con accessori 3543.75; auto del 2021: 2250.00 senza dubbio",
    ottenuto: `${risultatoScelto(base).fringeBenefitPeriodo} (${risultatoScelto(base, "favorevole").fringeBenefitPeriodo}); ${risultatoScelto(accessori).fringeBenefitPeriodo}; ${giovane.risultato.fringeBenefitPeriodo}, dubbio=${giovane.casoDubbio !== null}`,
  };
});

// T53 — un'auto in più casi dubbi: ogni scelta vale per il suo tipo di caso.
test("T53", "scelte separate: riassegnazione favorevole e maggiorazioni prudenti -> 3.375,00", () => {
  const cd = calcolaConCasiDubbi(riassegnazioneAnte2020()).casoDubbio;
  const importo = (scelte) => letturaScelta(cd, { ...SCELTE_DEFAULT, ...scelte }).risultato.fringeBenefitPeriodo;
  const ottenuto = [
    importo({}),
    importo({ RIASSEGNAZIONE_ANTE_2020: "favorevole" }),
    importo({ RIASSEGNAZIONE_ANTE_2020: "favorevole", MAGGIORAZIONI_ANTE_2020: "favorevole" }),
  ].join(" / ");
  return { pass: ottenuto === "5625 / 3375 / 2250", instances: [], atteso: "5625 / 3375 / 2250", ottenuto };
});

// T54 — importi e CO2 negativi bloccano il calcolo.
test("T54", "somme trattenute, altri benefit o CO2 negativi -> errore", () => {
  const esiti = [{ sommeTrattenute: -500 }, { altriFringeBenefitAnno: -1 }, { co2: -5 }].map((x) => computeFringeBenefit(baseInput(x)));
  const pass = esiti.every((r) => r.errors.length === 1 && r.fringeBenefitPeriodo === null);
  return {
    pass,
    instances: esiti.map((r) => istanza(r, { attendeErrore: true })),
    atteso: "un errore per ciascun caso, nessun importo",
    ottenuto: esiti.map((r) => JSON.stringify(r.errors)).join("; "),
  };
});

// T55 — calcolatore manuale, periodo che inizia prima della consegna: Golf
// 0,5568 €/km consegnata il 02/03/2026, 305 giorni: 4.176,00 × 305/365 =
// 3.489,53. Con la proroga vale la consegna originaria; una consegna dopo
// la fine del periodo è un errore.
test("T55", "periodo dal 01/01 con consegna il 02/03 -> 305 giorni, 3.489,53", () => {
  const dati = {
    costoKm: 0.5568,
    dataPrimaImmatricolazione: "2026-02-20",
    dataStipulaContratto: "2026-03-01",
    dataConsegnaAlDipendente: "2026-03-02",
  };
  const spostato = allineaPeriodoAllaConsegna(baseInput(dati));
  const r = computeFringeBenefit(spostato.input);
  const originale = { dataOrdineDatore: null, dataStipulaContratto: "2023-01-10", dataConsegnaAlDipendente: "2023-01-20" };
  const proroga = allineaPeriodoAllaConsegna(baseInput({ ...dati, tipoAtto: "PROROGA", contrattoOriginario: originale }));
  const riassegnata = allineaPeriodoAllaConsegna(baseInput({ ...dati, tipoAtto: "RIASSEGNAZIONE", contrattoOriginario: originale }));
  const dopo = allineaPeriodoAllaConsegna(baseInput({ ...dati, dataFinePeriodo: "2026-02-28" }));
  const invariato = allineaPeriodoAllaConsegna(baseInput({ ...dati, dataInizioPeriodo: "2026-03-02" }));
  const pass =
    r.giorni === 305 && r.fringeBenefitPeriodo === 3489.53 && spostato.nota?.includes("02/03/2026") &&
    proroga.nota === null && proroga.input.dataInizioPeriodo === "2026-01-01" &&
    riassegnata.input.dataInizioPeriodo === "2026-03-02" &&
    dopo.errore?.includes("28/02/2026") &&
    invariato.nota === null && invariato.errore === null;
  return {
    pass,
    instances: [istanza(r)],
    atteso: "305 giorni, 3489.53; proroga dal 2026-01-01; riassegnazione dal 2026-03-02; consegna dopo il periodo: errore",
    ottenuto: `${r.giorni} giorni, ${r.fringeBenefitPeriodo}; proroga dal ${proroga.input.dataInizioPeriodo}; riassegnazione dal ${riassegnata.input.dataInizioPeriodo}; errore=${dopo.errore}`,
  };
});

// T56 — proroga compilata bene: consegna del 2023 e rinnovo nel 2026. La
// consegna precede l'atto, ma con la proroga è normale: nessun avviso. Per
// gli altri tipi di atto l'avviso resta (T37).
test("T56", "proroga: consegna del 2023 e rinnovo nel 2026 -> nessun avviso sulle date", () => {
  const originale = { dataOrdineDatore: null, dataStipulaContratto: "2023-01-10", dataConsegnaAlDipendente: "2023-01-20" };
  const r = computeFringeBenefit(
    baseInput({
      tipoAtto: "PROROGA",
      co2: 130,
      dataPrimaImmatricolazione: "2023-01-05",
      dataStipulaContratto: "2026-07-01",
      dataConsegnaAlDipendente: "2023-01-20",
      contrattoOriginario: originale,
    })
  );
  const pass = r.regime === "B" && r.giorni === 365 && r.fringeBenefitPeriodo === 2250 && r.warnings.length === 0;
  return {
    pass,
    instances: [istanza(r)],
    atteso: "regime=B, 365 giorni, 2250.00, nessun avviso",
    ottenuto: `regime=${r.regime}, ${r.giorni} giorni, ${r.fringeBenefitPeriodo}, avvisi=${JSON.stringify(r.warnings)}`,
  };
});

// T57 — tutte le letture danno lo stesso importo (CO2 175 g/km: 50% in
// entrambi i regimi, più il +50%): non è un caso dubbio, basta una riga. Con
// 130 g/km gli importi sono diversi e il caso resta dubbio.
test("T57", "immatricolata 2019, concessa 2021: CO2 175 stesso importo 5.625,00, CO2 130 caso dubbio", () => {
  const uguali = calcolaConCasiDubbi(immatricolataAnte2020({ co2: 175 }));
  const diversi = calcolaConCasiDubbi(immatricolataAnte2020({ co2: 130 }));
  const riga = uguali.stessoImporto ? testoStessoImporto(uguali.stessoImporto) : null;
  const importi = ["prudente", "favorevole", undefined].map((x) => risultatoScelto(uguali, x).fringeBenefitPeriodo);
  const pass =
    uguali.casoDubbio === null &&
    uguali.stessoImporto?.codici.join() === "IMMATRICOLATA_ANTE_07_2020" &&
    uguali.stessoImporto.letture.length === 2 &&
    importi.join() === "5625,5625,5625" &&
    riga.includes("(regime CO2 o regime per alimentazione), ma l'importo è lo stesso") &&
    diversi.stessoImporto === null &&
    diversi.casoDubbio?.letture.length === 2;
  return {
    pass,
    instances: [istanza(uguali.risultato, { warningsAttesi: ["Caso dubbio"] })],
    atteso: "175 g/km: nessun caso dubbio, 5625.00 con ogni scelta, riga di spiegazione; 130 g/km: caso dubbio",
    ottenuto: `175 g/km: dubbio=${uguali.casoDubbio !== null}, ${importi.join(" / ")}, «${riga}»; 130 g/km: dubbio=${diversi.casoDubbio !== null}`,
  };
});

// T58 — se una lettura non è calcolabile (CO2 mancante) o se le somme
// addebitate azzerano valori annui diversi, il caso resta dubbio.
test("T58", "stesso importo solo se tutte le letture sono calcolabili e il valore annuo è uguale", () => {
  const azzerati = calcolaConCasiDubbi(immatricolataAnte2020({ co2: 130, sommeTrattenute: 20000 }));
  const senzaCo2 = calcolaConCasiDubbi(
    riassegnazioneAnte2020({ dataStipulaContratto: "2023-02-01", dataConsegnaAlDipendente: "2023-02-01" })
  );
  const pass =
    azzerati.casoDubbio !== null && azzerati.stessoImporto === null && azzerati.risultato.fringeBenefitPeriodo === 0 &&
    senzaCo2.casoDubbio?.completo === false && senzaCo2.stessoImporto === null;
  return {
    pass,
    instances: [],
    atteso: "caso dubbio in entrambi",
    ottenuto: `azzerati: dubbio=${azzerati.casoDubbio !== null}, ${azzerati.risultato.fringeBenefitPeriodo}; senza CO2: dubbio=${senzaCo2.casoDubbio !== null}`,
  };
});

// T59 — accessori pagati dal dipendente: avviso senza cambiare l'importo,
// tranne con la lettura del 30% ante luglio 2020 senza maggiorazioni, dove il
// 5% non c'è in nessun caso.
test("T59", "accessori pagati dal dipendente: avviso, importo invariato", () => {
  const auto = { alimentazione: "PHEV", accessoriNonAci: "ACQUISTATI_DAL_LAVORATORE" };
  const r = computeFringeBenefit(baseInput(auto));
  const senza = computeFringeBenefit(baseInput({ ...auto, accessoriNonAci: "ASSENTI" }));
  const ante = { ...auto, dataPrimaImmatricolazione: "2019-05-10", dataStipulaContratto: "2019-06-01", dataConsegnaAlDipendente: "2019-06-15" };
  const no = computeFringeBenefit(baseInput(ante));
  const si = computeFringeBenefit(baseInput(ante), { letturaMaggiorazioniAnte2020: "SI" });
  const pass = r.fringeBenefitPeriodo === senza.fringeBenefitPeriodo && r.maggiorazione5Applicata === false;
  return {
    pass,
    instances: [
      istanza(r, { warningsAttesi: ["Accessori pagati dal dipendente"] }),
      istanza(senza),
      istanza(no, { warningsAttesi: ["Caso dubbio"] }),
      istanza(si, { warningsAttesi: ["Caso dubbio", "Accessori pagati dal dipendente"] }),
    ],
    atteso: "avviso, stesso importo dell'auto senza accessori",
    ottenuto: `${r.fringeBenefitPeriodo} / ${senza.fringeBenefitPeriodo}`,
  };
});

// T60 — somme addebitate: l'avviso sugli optional vale solo nel regime CO2.
test("T60", "somme addebitate: avviso sugli optional nel regime CO2, non in quello per alimentazione", () => {
  const co2 = { co2: 130, dataPrimaImmatricolazione: "2023-01-05", dataStipulaContratto: "2023-01-10", dataConsegnaAlDipendente: "2023-01-20" };
  const b = computeFringeBenefit(baseInput({ ...co2, sommeTrattenute: 600 }));
  const zero = computeFringeBenefit(baseInput(co2));
  const c = computeFringeBenefit(baseInput({ sommeTrattenute: 600 }));
  const pass = b.fringeBenefitPeriodo === 1650 && zero.fringeBenefitPeriodo === 2250 && c.regime === "C";
  return {
    pass,
    instances: [istanza(b, { warningsAttesi: ["Somme addebitate su un'auto in regime CO2"] }), istanza(zero), istanza(c)],
    atteso: "regime CO2: 2250.00 − 600.00 = 1650.00 con avviso",
    ottenuto: `${b.fringeBenefitPeriodo}, senza somme ${zero.fringeBenefitPeriodo}; regime ${c.regime}: ${c.fringeBenefitPeriodo}`,
  };
});
