// engine.js — motore di calcolo del fringe benefit auto ad uso promiscuo.
// Funzioni pure, zero DOM, zero I/O. Testabile identicamente da Node e da
// browser. Importa solo config.js.
//
// NON usare conoscenza pregressa sul fringe benefit auto diversa da
// quanto implementato qui: la normativa di riferimento (D.Lgs. 148/2026)
// è successiva al training del modello che ha scritto questo file.

import {
  PERCORRENZA_CONVENZIONALE,
  GIORNI_ANNO,
  GIORNI_MASSIMI_PERIODO,
  REGIME_A_STIPULA_LIMITE,
  REGIME_B_CONSEGNA_INIZIO,
  REGIME_B_CONSEGNA_FINE_STORICO,
  REGIME_B_SALVAGUARDIA_ORDINE_LIMITE,
  REGIME_B_SALVAGUARDIA_CONSEGNA_INIZIO,
  REGIME_B_SALVAGUARDIA_CONSEGNA_FINE,
  SALVAGUARDIA_REQUISITI_DAL,
  REGIME_C_CONFINE_STIPULA_LIMITE,
  REGIME_C_CONFINE_CONSEGNA_INIZIO,
  COEFFICIENTE_ANTE_2020,
  FASCE_CO2,
  COEFFICIENTI_ALIMENTAZIONE,
  ANNI_SOGLIA_ANZIANITA,
  MAGGIORAZIONE_ANZIANITA,
  MAGGIORAZIONE_ACCESSORI,
  ANNO_DECORRENZA_MAGG_ACCESSORI,
  APPLICA_FORFAIT_A_CASI_CONFINE,
  SOGLIE_ESENZIONE,
  ANNO_IMPOSTA_MINIMO,
  IMMATRICOLAZIONE_NUOVA_DAL,
  LETTURE_DEFAULT_CASI_DUBBI,
} from "./config.js";

// ─────────────────────────────────────────────────────────────────────────
// Flag interpretativi
// ─────────────────────────────────────────────────────────────────────────

// I default vengono da config.js; possono essere sovrascritti per singolo
// calcolo passando un oggetto opzioni a computeFringeBenefit/resolveRegime
// (serve al professionista che vuole valutare l'ipotesi alternativa senza
// toccare i parametri globali, e rende i flag verificabili nei test).
function risolviOpzioni(opzioni) {
  return {
    applicaForfaitACasiConfine: APPLICA_FORFAIT_A_CASI_CONFINE,
    letturaRiassegnazioneAnte2020: LETTURE_DEFAULT_CASI_DUBBI.riassegnazioneAnte2020,
    letturaImmatricolateAnte2020: LETTURE_DEFAULT_CASI_DUBBI.immatricolateAnte2020,
    letturaMaggiorazioniAnte2020: LETTURE_DEFAULT_CASI_DUBBI.maggiorazioniAnte2020,
    letturaSalvaguardia2025: LETTURE_DEFAULT_CASI_DUBBI.salvaguardia2025,
    ...(opzioni ?? {}),
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Utility su date in formato "YYYY-MM-DD"
// ─────────────────────────────────────────────────────────────────────────

// Le date sono sempre stringhe ISO "YYYY-MM-DD": il confronto lessicale di
// stringa coincide con il confronto cronologico, quindi si usano
// direttamente <=, >=, <, > senza passare da oggetti Date (che
// introdurrebbero problemi di fuso orario).

function annoDi(dataIso) {
  return Number(dataIso.slice(0, 4));
}

function giornoUTC(dataIso) {
  const [y, m, d] = dataIso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}

// Giorni di calendario tra due date ISO, estremi inclusi.
function giorniInclusivi(dataInizio, dataFine) {
  return giornoUTC(dataFine) - giornoUTC(dataInizio) + 1;
}

// Mesi di calendario distinti intersecati dal periodo, estremi inclusi:
// è il numero di mensilità di paga interessate. 20/01–10/02 = 2 mesi,
// 01/07–31/12 = 6 mesi, anno intero = 12 mesi.
function mesiCalendarioIntersecati(dataInizio, dataFine) {
  const [annoInizio, meseInizio] = dataInizio.split("-").map(Number);
  const [annoFine, meseFine] = dataFine.split("-").map(Number);
  return annoFine * 12 + meseFine - (annoInizio * 12 + meseInizio) + 1;
}

function round2(x) {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}

// Importo in formato italiano per i messaggi: 4016.25 -> "4.016,25 €".
function euroIt(x) {
  const [intero, decimali] = round2(x).toFixed(2).split(".");
  return `${intero.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${decimali} €`;
}

// Percentuale in formato italiano (virgola decimale, zeri finali
// eliminati): 0.3 -> "30%", 0.105 -> "10,5%". Evita gli artefatti in
// virgola mobile di un semplice coefficiente * 100 (es. 0.29 * 100 =
// 28.999999999999996).
function formatPercent(x) {
  const percentuale = Math.round(x * 100 * 100) / 100; // max 2 decimali
  return `${String(percentuale).replace(".", ",")}%`;
}

// Chilometri e costi al km nei passaggi del calcolo, in formato italiano.
function migliaia(testo) {
  return testo.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function formatCostoKm(x) {
  const decimali = (String(x).split(".")[1] ?? "").length;
  return `${x.toFixed(Math.min(Math.max(decimali, 4), 8)).replace(".", ",")} €/km`;
}

const NOMI_ALIMENTAZIONE = {
  BEV: "elettrica",
  PHEV: "ibrida plug-in",
  HEV_MHEV: "ibrida non ricaricabile",
  ICE: "termica (benzina, diesel, gas)",
};

const NOMI_REGIME = {
  A: "contratto entro il 30/06/2020",
  B: "regime CO2",
  C: "regime per alimentazione",
};

// ─────────────────────────────────────────────────────────────────────────
// Validazione — "se manca un dato necessario, blocca con messaggio
// esplicito. Mai default silenziosi."
// ─────────────────────────────────────────────────────────────────────────

const ALIMENTAZIONI_VALIDE = ["BEV", "PHEV", "ICE", "HEV_MHEV"];
// Inizio degli avvisi che js/scheda.js riconosce per il report dei veicoli
// da verificare.
export const AVVISO_ACCESSORI_DIPENDENTE = "Accessori pagati dal dipendente";
export const AVVISO_SOMME_REGIME_CO2 = "Somme addebitate su un'auto in regime CO2";

const ACCESSORI_VALIDI = [
  "ASSENTI",
  "ACQUISTATI_DAL_LAVORATORE",
  "ACQUISTATI_DALL_AZIENDA",
];
const TIPI_ATTO_VALIDI = ["PRIMA_ASSEGNAZIONE", "PROROGA", "RIASSEGNAZIONE"];
const QUALIFICHE_VALIDE = ["DIPENDENTE", "AMMINISTRATORE", "COLLABORATORE"];
const FONTI_VALORE_BASE = [
  "ACI",
  "COSTO_KM_MANUALE",
  "VALORE_CONVENZIONALE_MANUALE",
];

function valorizzato(x) {
  return x !== null && x !== undefined;
}

function numeroPositivo(x) {
  return typeof x === "number" && !Number.isNaN(x) && x > 0;
}

// Valida la fonte del valore base (riga ACI o inserimento manuale) e la
// coerenza reciproca di costoKm / valoreConvenzionaleAnnuo /
// notaFonteValore. Le modalità manuali servono ai veicoli non presenti
// nelle tabelle ACI (fuori produzione, versioni estere, allestimenti
// speciali), dove il valore si determina per riferimento al veicolo più
// simile: NON aggirano gli altri controlli (alimentazione sempre
// obbligatoria, CO2 obbligatoria in REGIME_B).
function validateFonteValoreBase(input, errors) {
  if (!FONTI_VALORE_BASE.includes(input.fonteValoreBase)) {
    errors.push(
      `fonteValoreBase mancante o non valida (valori ammessi: ${FONTI_VALORE_BASE.join(", ")}).`
    );
    return;
  }

  if (input.fonteValoreBase === "ACI") {
    if (!input.aciRowId) {
      errors.push("aciRowId mancante: seleziona una riga ACI.");
    }
    if (!numeroPositivo(input.costoKm)) {
      errors.push(
        "costoKm mancante o non valido (numero maggiore di zero) per fonteValoreBase = ACI."
      );
    }
    if (valorizzato(input.valoreConvenzionaleAnnuo)) {
      errors.push(
        "Input contraddittorio: valoreConvenzionaleAnnuo deve essere null quando fonteValoreBase = ACI."
      );
    }
  } else if (input.fonteValoreBase === "COSTO_KM_MANUALE") {
    if (!numeroPositivo(input.costoKm)) {
      errors.push(
        "costoKm mancante o non valido (numero maggiore di zero) per fonteValoreBase = COSTO_KM_MANUALE."
      );
    }
    if (valorizzato(input.valoreConvenzionaleAnnuo)) {
      errors.push(
        "Input contraddittorio: valoreConvenzionaleAnnuo deve essere null quando fonteValoreBase = COSTO_KM_MANUALE."
      );
    }
  } else {
    // VALORE_CONVENZIONALE_MANUALE
    if (!numeroPositivo(input.valoreConvenzionaleAnnuo)) {
      errors.push(
        "valoreConvenzionaleAnnuo mancante o non valido (numero maggiore di zero) per fonteValoreBase = VALORE_CONVENZIONALE_MANUALE."
      );
    }
    if (valorizzato(input.costoKm)) {
      errors.push(
        "Input contraddittorio: costoKm deve essere null quando fonteValoreBase = VALORE_CONVENZIONALE_MANUALE."
      );
    }
  }

  if (input.fonteValoreBase !== "ACI") {
    if (
      typeof input.notaFonteValore !== "string" ||
      input.notaFonteValore.trim() === ""
    ) {
      errors.push(
        "notaFonteValore obbligatoria nelle modalità di inserimento manuale del valore base: indicare il veicolo di riferimento e il criterio adottato."
      );
    }
  }
}

// Verifica la coerenza cronologica di una tripletta ordine/stipula/consegna
// rispetto alla data di prima immatricolazione. dImmatricolazione è sempre
// input.dataPrimaImmatricolazione, la stessa per l'intera vita del
// veicolo: si usa identica sia per il contratto in esame sia per quello
// originario. etichettaContesto distingue nei messaggi le due situazioni.
//
// Con tre campi data adiacenti in UI, l'inversione di due campi è
// l'errore d'uso più frequente: un veicolo non può essere consegnato
// prima di essere immatricolato o prima di essere ordinato (bloccante).
// Una consegna anteriore alla stipula è rara ma non impossibile — es.
// consegna anticipata con formalizzazione successiva dell'atto — quindi
// solo un warning.
function validaCronologiaTripletta(
  etichettaContesto,
  dImmatricolazione,
  dOrdine,
  dStipula,
  dConsegna,
  errors,
  warnings
) {
  if (dImmatricolazione && dConsegna && dConsegna < dImmatricolazione) {
    errors.push(
      `${etichettaContesto}dataConsegnaAlDipendente (${dConsegna}) è anteriore a dataPrimaImmatricolazione (${dImmatricolazione}): un veicolo non può essere consegnato prima di essere immatricolato.`
    );
  }
  if (dOrdine && dConsegna && dConsegna < dOrdine) {
    errors.push(
      `${etichettaContesto}dataConsegnaAlDipendente (${dConsegna}) è anteriore a dataOrdineDatore (${dOrdine}).`
    );
  }
  if (dStipula && dConsegna && dConsegna < dStipula) {
    warnings.push(
      "Consegna anteriore alla stipula del contratto di assegnazione: " +
        `verificare l'ordine dei campi.${etichettaContesto ? ` (${etichettaContesto.trim()})` : ""}`
    );
  }
}

function validateInput(input) {
  const errors = [];
  const warnings = [];

  if (input == null || typeof input !== "object") {
    return { errors: ["Input mancante o non valido."], warnings: [] };
  }

  validateFonteValoreBase(input, errors);

  if (!ALIMENTAZIONI_VALIDE.includes(input.alimentazione)) {
    errors.push(
      `alimentazione mancante o non valida (valori ammessi: ${ALIMENTAZIONI_VALIDE.join(", ")}).`
    );
  }
  if (!input.dataPrimaImmatricolazione) {
    errors.push("dataPrimaImmatricolazione mancante.");
  }
  if (!input.dataStipulaContratto) {
    errors.push("dataStipulaContratto mancante.");
  }
  if (!input.dataConsegnaAlDipendente) {
    errors.push("dataConsegnaAlDipendente mancante.");
  }
  if (!TIPI_ATTO_VALIDI.includes(input.tipoAtto)) {
    errors.push(
      `tipoAtto mancante o non valido (valori ammessi: ${TIPI_ATTO_VALIDI.join(", ")}).`
    );
  }
  if (typeof input.annoImposta !== "number") {
    errors.push("annoImposta mancante o non numerico.");
  } else if (input.annoImposta < ANNO_IMPOSTA_MINIMO) {
    errors.push(
      `Periodo d'imposta ${input.annoImposta} non gestito: il calcolo applica le regole del D.Lgs. 148/2026, ` +
        `in vigore dal periodo d'imposta ${ANNO_IMPOSTA_MINIMO}. Il ${input.annoImposta} resta regolato dalle norme allora vigenti.`
    );
  }
  if (!input.dataInizioPeriodo) {
    errors.push("dataInizioPeriodo mancante.");
  }
  if (!input.dataFinePeriodo) {
    errors.push("dataFinePeriodo mancante.");
  }
  if (!ACCESSORI_VALIDI.includes(input.accessoriNonAci)) {
    errors.push(
      `accessoriNonAci mancante o non valido (valori ammessi: ${ACCESSORI_VALIDI.join(", ")}).`
    );
  }
  if (
    typeof input.sommeTrattenute !== "number" ||
    Number.isNaN(input.sommeTrattenute)
  ) {
    errors.push("sommeTrattenute mancante o non numerico.");
  } else if (input.sommeTrattenute < 0) {
    errors.push("sommeTrattenute: non è ammesso un importo negativo.");
  }
  if (
    typeof input.altriFringeBenefitAnno !== "number" ||
    Number.isNaN(input.altriFringeBenefitAnno)
  ) {
    errors.push("altriFringeBenefitAnno mancante o non numerico.");
  } else if (input.altriFringeBenefitAnno < 0) {
    errors.push("altriFringeBenefitAnno: non è ammesso un importo negativo.");
  }
  if (valorizzato(input.co2) && !(typeof input.co2 === "number" && input.co2 >= 0)) {
    errors.push("co2 non valida: deve essere un numero maggiore o uguale a zero.");
  }
  if (typeof input.figliFiscalmenteACarico !== "boolean") {
    errors.push("figliFiscalmenteACarico mancante o non booleano.");
  }
  if (!QUALIFICHE_VALIDE.includes(input.qualifica)) {
    errors.push(
      `qualifica mancante o non valida (valori ammessi: ${QUALIFICHE_VALIDE.join(", ")}).`
    );
  }
  if (typeof input.usoEsclusivamenteAziendale !== "boolean") {
    errors.push("usoEsclusivamenteAziendale mancante o non booleano.");
  }

  if (input.tipoAtto === "PROROGA" || input.tipoAtto === "RIASSEGNAZIONE") {
    if (!input.contrattoOriginario) {
      errors.push(
        `contrattoOriginario mancante: obbligatorio quando tipoAtto è ${input.tipoAtto}.`
      );
    } else {
      if (!input.contrattoOriginario.dataStipulaContratto) {
        errors.push("contrattoOriginario.dataStipulaContratto mancante.");
      }
      if (!input.contrattoOriginario.dataConsegnaAlDipendente) {
        errors.push("contrattoOriginario.dataConsegnaAlDipendente mancante.");
      }
    }
  }

  // Coerenza del periodo di competenza. I controlli si eseguono solo se i
  // campi coinvolti sono presenti, per non sovrapporre errori a errori.
  if (input.dataInizioPeriodo && input.dataFinePeriodo) {
    if (input.dataFinePeriodo < input.dataInizioPeriodo) {
      errors.push(
        `Periodo non valido: dataFinePeriodo (${input.dataFinePeriodo}) è anteriore a dataInizioPeriodo (${input.dataInizioPeriodo}).`
      );
    } else {
      const giorni = giorniInclusivi(
        input.dataInizioPeriodo,
        input.dataFinePeriodo
      );
      if (giorni > GIORNI_MASSIMI_PERIODO) {
        errors.push(
          `Periodo non valido: ${giorni} giorni, superiore al massimo di ${GIORNI_MASSIMI_PERIODO} per un singolo anno d'imposta.`
        );
      }
    }
  }

  if (typeof input.annoImposta === "number") {
    if (
      input.dataInizioPeriodo &&
      annoDi(input.dataInizioPeriodo) !== input.annoImposta
    ) {
      errors.push(
        `dataInizioPeriodo (${input.dataInizioPeriodo}) non ricade nell'anno d'imposta ${input.annoImposta}.`
      );
    }
    if (
      input.dataFinePeriodo &&
      annoDi(input.dataFinePeriodo) !== input.annoImposta
    ) {
      errors.push(
        `dataFinePeriodo (${input.dataFinePeriodo}) non ricade nell'anno d'imposta ${input.annoImposta}.`
      );
    }
  }

  if (
    input.dataConsegnaAlDipendente &&
    input.dataFinePeriodo &&
    input.dataConsegnaAlDipendente > input.dataFinePeriodo
  ) {
    errors.push(
      `dataConsegnaAlDipendente (${input.dataConsegnaAlDipendente}) è successiva alla fine del periodo (${input.dataFinePeriodo}): nessuna assegnazione nel periodo.`
    );
  }

  // Coerenza cronologica delle date del contratto in esame. Con la proroga il
  // dipendente ha già l'auto: la consegna precede normalmente il rinnovo e
  // non va segnalata.
  validaCronologiaTripletta(
    "",
    input.dataPrimaImmatricolazione,
    input.dataOrdineDatore,
    input.tipoAtto === "PROROGA" ? null : input.dataStipulaContratto,
    input.dataConsegnaAlDipendente,
    errors,
    warnings
  );

  if (
    (input.tipoAtto === "PROROGA" || input.tipoAtto === "RIASSEGNAZIONE") &&
    input.contrattoOriginario
  ) {
    const orig = input.contrattoOriginario;

    // Stessa tripletta, sulle date del contratto originario: la data di
    // prima immatricolazione è unica per il veicolo, quindi identica.
    validaCronologiaTripletta(
      "Contratto originario: ",
      input.dataPrimaImmatricolazione,
      orig.dataOrdineDatore,
      orig.dataStipulaContratto,
      orig.dataConsegnaAlDipendente,
      errors,
      warnings
    );

    // Le date del contratto in esame (proroga o riassegnazione) devono
    // essere successive o uguali a quelle del contratto originario.
    const coppieContratti = [
      ["dataOrdineDatore", input.dataOrdineDatore, orig.dataOrdineDatore],
      ["dataStipulaContratto", input.dataStipulaContratto, orig.dataStipulaContratto],
      ["dataConsegnaAlDipendente", input.dataConsegnaAlDipendente, orig.dataConsegnaAlDipendente],
    ];
    for (const [campo, valoreAttuale, valoreOriginario] of coppieContratti) {
      if (valoreAttuale && valoreOriginario && valoreAttuale < valoreOriginario) {
        errors.push(
          `Le date del contratto in esame devono essere successive o uguali a quelle del contratto originario: ${campo} (${valoreAttuale}) è anteriore alla corrispondente data del contratto originario (${valoreOriginario}).`
        );
      }
    }
  }

  return { errors, warnings };
}

// ─────────────────────────────────────────────────────────────────────────
// PASSO 1 — selezione del regime
// ─────────────────────────────────────────────────────────────────────────

// Risolve dOrdine/dStipula/dConsegna in base a tipoAtto.
// - PROROGA: mera estensione temporale senza novazione, determina il
//   regime con le date di contrattoOriginario. (Circ. 10/E/2025)
// - RIASSEGNAZIONE: dal D.Lgs. 148/2026 il regime transitorio CO2 segue il
//   VEICOLO, non il dipendente (art. 1 c. 48-bis L. 207/2024): si usano le
//   date di contrattoOriginario. Questa regola ribalta la prassi
//   precedente (circ. 10/E/2025 diceva l'opposto).
//   CASO DUBBIO: se il contratto originario è stato stipulato entro il
//   30/06/2020 (regime "ante 2020") e la riassegnazione è successiva, la
//   norma non dice se anche quel regime segua il veicolo. Con
//   letturaRiassegnazioneAnte2020 = "NUOVO_CONTRATTO" la riassegnazione è
//   trattata come nuovo contratto e si usano le sue date; l'ordine resta
//   quello del veicolo.
// - Altrimenti: usa le date del contratto in esame.
function resolveContractDates(input, flags) {
  if (input.tipoAtto === "PROROGA" || input.tipoAtto === "RIASSEGNAZIONE") {
    const orig = input.contrattoOriginario;
    const riassegnazioneAnte2020 =
      input.tipoAtto === "RIASSEGNAZIONE" &&
      orig.dataStipulaContratto <= REGIME_A_STIPULA_LIMITE &&
      input.dataStipulaContratto > REGIME_A_STIPULA_LIMITE;
    if (riassegnazioneAnte2020 && flags.letturaRiassegnazioneAnte2020 === "NUOVO_CONTRATTO") {
      return {
        dOrdine: input.dataOrdineDatore ?? orig.dataOrdineDatore ?? null,
        dStipula: input.dataStipulaContratto,
        dConsegna: input.dataConsegnaAlDipendente,
        riassegnazioneAnte2020,
        nuovoContratto: true,
      };
    }
    return {
      dOrdine: orig.dataOrdineDatore ?? null,
      dStipula: orig.dataStipulaContratto,
      dConsegna: orig.dataConsegnaAlDipendente,
      riassegnazioneAnte2020,
      nuovoContratto: false,
    };
  }
  return {
    dOrdine: input.dataOrdineDatore ?? null,
    dStipula: input.dataStipulaContratto,
    dConsegna: input.dataConsegnaAlDipendente,
    riassegnazioneAnte2020: false,
    nuovoContratto: false,
  };
}

// La maggiorazione del 50% scatta dopo il 31 dicembre del quinto anno
// successivo a quello di prima immatricolazione.
function superaAnniSoglia(input) {
  return input.annoImposta > annoDi(input.dataPrimaImmatricolazione) + ANNI_SOGLIA_ANZIANITA;
}

function accessoriDellAzienda(input) {
  return (
    input.accessoriNonAci === "ACQUISTATI_DALL_AZIENDA" &&
    input.annoImposta >= ANNO_DECORRENZA_MAGG_ACCESSORI
  );
}

function coefficienteCo2(co2) {
  return FASCE_CO2.find((f) => co2 <= f.max).coeff;
}

// Esponi la motivazione della scelta di regime, da mostrare in UI.
export function resolveRegime(input, opzioni) {
  const flags = risolviOpzioni(opzioni);
  const warnings = [];
  const errors = [];
  // Casi dubbi rilevati per questo input con la lettura applicata:
  // "RIASSEGNAZIONE_ANTE_2020" | "IMMATRICOLATA_ANTE_07_2020" |
  // "MAGGIORAZIONI_ANTE_2020" | "SALVAGUARDIA_2025".
  const casiDubbi = [];

  // PASSO 0 — uso esclusivamente aziendale.
  if (input.usoEsclusivamenteAziendale === true) {
    return {
      regime: "E",
      motivazioneRegime:
        "Uso dichiarato esclusivamente aziendale (non promiscuo): il " +
        "fringe benefit ex art. 51 c.4 lett. a) TUIR si applica solo in " +
        "caso di concessione in uso promiscuo. Nessun fringe benefit.",
      dOrdine: null,
      dStipula: null,
      dConsegna: null,
      casiDubbi,
      warnings,
      errors,
    };
  }

  const { dOrdine, dStipula, dConsegna, riassegnazioneAnte2020, nuovoContratto } =
    resolveContractDates(input, flags);
  const origineDate =
    input.tipoAtto === "PROROGA"
      ? " (date del contratto originario, ai sensi della Circ. 10/E/2025: la proroga è mera estensione temporale senza novazione)"
      : input.tipoAtto === "RIASSEGNAZIONE"
        ? nuovoContratto
          ? " (date della riassegnazione, considerata nuovo contratto: lettura alternativa per i contratti stipulati entro il 30/06/2020)"
          : riassegnazioneAnte2020
            ? " (date del contratto originario: lettura secondo cui anche il regime ante 2020 segue il veicolo)"
            : " (date del contratto originario: dal D.Lgs. 148/2026 il regime segue il veicolo, non il dipendente)"
        : "";

  if (riassegnazioneAnte2020) {
    casiDubbi.push("RIASSEGNAZIONE_ANTE_2020");
    warnings.push(
      "Caso dubbio: veicolo concesso con contratto stipulato entro il 30/06/2020 e riassegnato ad altro " +
        "dipendente. Il D.Lgs. 148/2026 prevede la continuità alla riassegnazione solo per il regime CO2. " +
        (nuovoContratto
          ? "Lettura applicata: la riassegnazione è un nuovo contratto."
          : "Lettura applicata: il regime del 30% segue il veicolo.")
    );
  }

  // REGIME_A — "ante 2020".
  if (dStipula <= REGIME_A_STIPULA_LIMITE) {
    // CASO DUBBIO: il D.Lgs. 148/2026 non dice se le maggiorazioni valgono
    // anche per i contratti stipulati entro il 30/06/2020. Rileva solo se
    // almeno una delle due spetterebbe per questo veicolo.
    if (superaAnniSoglia(input) || accessoriDellAzienda(input)) {
      casiDubbi.push("MAGGIORAZIONI_ANTE_2020");
      warnings.push(
        "Caso dubbio: contratto stipulato entro il 30/06/2020 (forfait 30%). Il D.Lgs. 148/2026 non dice se le " +
          "maggiorazioni del 50% e del 5% si applicano anche a questo regime. " +
          (flags.letturaMaggiorazioniAnte2020 === "SI"
            ? "Lettura applicata: con le maggiorazioni."
            : "Lettura applicata: senza maggiorazioni.")
      );
    }
    return {
      regime: "A",
      motivazioneRegime:
        `Contratto stipulato il ${dStipula}${origineDate}, entro il ` +
        `30/06/2020: si applica il regime "ante 2020" (forfait 30%).`,
      dOrdine,
      dStipula,
      dConsegna,
      casiDubbi,
      warnings,
      errors,
    };
  }

  // REGIME_B — finestra "storica" (consegna tra 01/07/2020 e 31/12/2024)
  // oppure salvaguardia (ordine <= 31/12/2024, consegna nel 2025, termine
  // esteso al 31/12/2025 dal D.Lgs. 148/2026).
  const finestraStorica =
    dConsegna >= REGIME_B_CONSEGNA_INIZIO && dConsegna <= REGIME_B_CONSEGNA_FINE_STORICO;
  const salvaguardia =
    !finestraStorica &&
    dOrdine !== null &&
    dOrdine <= REGIME_B_SALVAGUARDIA_ORDINE_LIMITE &&
    dConsegna >= REGIME_B_SALVAGUARDIA_CONSEGNA_INIZIO &&
    dConsegna <= REGIME_B_SALVAGUARDIA_CONSEGNA_FINE;

  if (finestraStorica || salvaguardia) {
    const motivazioneCo2 = finestraStorica
      ? `Veicolo consegnato il ${dConsegna}${origineDate}, tra il ` +
        `01/07/2020 e il 31/12/2024: si applica il regime "CO2" (art. 51 ` +
        `c.4 lett. a) TUIR, testo vigente al 31/12/2024, L. 160/2019).`
      : `Ordine al fornitore entro il 31/12/2024 (${dOrdine})${origineDate} ` +
        `e consegna entro il 31/12/2025 (${dConsegna}): salvaguardia del ` +
        `regime "CO2" (art. 1 c. 48-bis L. 207/2024, come sostituito ` +
        `dall'art. 2 c. 3 D.Lgs. 148/2026, che estende il termine di ` +
        `consegna dal 30/06/2025 al 31/12/2025).`;

    // CASO DUBBIO: veicolo immatricolato prima del 1/7/2020. Il regime CO2
    // della L. 160/2019 riguardava i soli veicoli di nuova immatricolazione
    // (ris. 46/E/2020: immatricolati dal 1/7/2020).
    const immatricolatoPrima =
      input.dataPrimaImmatricolazione && input.dataPrimaImmatricolazione < IMMATRICOLAZIONE_NUOVA_DAL;
    if (immatricolatoPrima) {
      casiDubbi.push("IMMATRICOLATA_ANTE_07_2020");
      const perAlimentazione = flags.letturaImmatricolateAnte2020 === "ALIMENTAZIONE";
      warnings.push(
        `Caso dubbio: veicolo immatricolato il ${input.dataPrimaImmatricolazione}, prima del 01/07/2020, ` +
          "e concesso in uso promiscuo dopo tale data. Nessuna prassi AdE sul D.Lgs. 148/2026. " +
          (perAlimentazione
            ? "Lettura applicata: regime per alimentazione."
            : "Lettura applicata: regime CO2.")
      );
      if (perAlimentazione) {
        return {
          regime: "C",
          motivazioneRegime:
            `${motivazioneCo2} Il veicolo è però immatricolato prima del 01/07/2020 e non è mai ` +
            `rientrato nel regime CO2, riservato ai veicoli di nuova immatricolazione (ris. ` +
            `46/E/2020): lettura alternativa, si applica il regime "alimentazione" (art. 51 c.4 ` +
            `lett. a) TUIR come modificato dal D.Lgs. 148/2026, senza più il requisito della ` +
            `nuova immatricolazione).`,
          dOrdine,
          dStipula,
          dConsegna,
          casiDubbi,
          warnings,
          errors,
        };
      }
    }

    // CASO DUBBIO: veicolo in salvaguardia con immatricolazione, contratto e
    // consegna tutti nel 2025. La circ. 10/E/2025 ritiene applicabili le
    // percentuali per alimentazione quando sono più favorevoli; il comma
    // 48-bis riscritto dal D.Lgs. 148/2026 non riprende la precisazione.
    const requisitiNel2025 =
      salvaguardia &&
      input.dataPrimaImmatricolazione >= SALVAGUARDIA_REQUISITI_DAL &&
      dStipula >= SALVAGUARDIA_REQUISITI_DAL;
    const alimentazionePiuFavorevole =
      ["BEV", "PHEV"].includes(input.alimentazione) ||
      (valorizzato(input.co2) &&
        COEFFICIENTI_ALIMENTAZIONE[input.alimentazione] < coefficienteCo2(input.co2));
    if (requisitiNel2025 && alimentazionePiuFavorevole) {
      casiDubbi.push("SALVAGUARDIA_2025");
      const perAlimentazione = flags.letturaSalvaguardia2025 === "ALIMENTAZIONE";
      warnings.push(
        "Caso dubbio: veicolo ordinato entro il 31/12/2024, con immatricolazione, contratto e consegna nel 2025. " +
          "La circ. 10/E/2025 ritiene applicabili le percentuali per alimentazione quando sono più favorevoli, ma il " +
          "D.Lgs. 148/2026 non riprende la precisazione. " +
          (perAlimentazione
            ? "Lettura applicata: percentuali per alimentazione."
            : "Lettura applicata: percentuali CO2.")
      );
      if (perAlimentazione) {
        return {
          regime: "C",
          motivazioneRegime:
            `Ordine al fornitore entro il 31/12/2024 (${dOrdine})${origineDate}, con immatricolazione ` +
            `(${input.dataPrimaImmatricolazione}), contratto (${dStipula}) e consegna (${dConsegna}) nel 2025: ` +
            `le percentuali del regime "alimentazione" sono più favorevoli di quelle CO2 e si applicano secondo ` +
            `la circ. AdE 10/E/2025.`,
          dOrdine,
          dStipula,
          dConsegna,
          casiDubbi,
          warnings,
          errors,
        };
      }
    }
    return {
      regime: "B",
      motivazioneRegime: motivazioneCo2,
      dOrdine,
      dStipula,
      dConsegna,
      casiDubbi,
      warnings,
      errors,
    };
  }

  // REGIME_C — "alimentazione" (default).
  // Caso di confine: consegna dal 01/01/2026 con stipula entro il
  // 31/12/2025. La circ. 10/E/2025 richiedeva che immatricolazione,
  // stipula e consegna ricadessero tutte nel 2025: il disallineamento
  // rileva quindi anche per le stipule del 2025, non solo per quelle
  // fino al 31/12/2024.
  if (
    dConsegna >= REGIME_C_CONFINE_CONSEGNA_INIZIO &&
    dStipula <= REGIME_C_CONFINE_STIPULA_LIMITE
  ) {
    if (flags.applicaForfaitACasiConfine) {
      warnings.push(
        "Caso di confine. Prima del D.Lgs. 148/2026 questa fattispecie " +
          "ricadeva nel criterio del valore normale (risposta AdE " +
          "192/2025). La soppressione nel primo periodo del richiamo ai " +
          "veicoli di nuova immatricolazione e ai contratti stipulati dal " +
          "1° gennaio 2025 porta ad applicare il forfait, ma manca prassi " +
          "confermativa. Verifica manuale."
      );
    } else {
      errors.push(
        `Caso di confine (stipula ${dStipula}, consegna ${dConsegna}) con ` +
          "APPLICA_FORFAIT_A_CASI_CONFINE = false: il forfait non è " +
          "ritenuto applicabile e il valore va determinato secondo il " +
          "criterio del valore normale (risposta AdE 192/2025), fuori " +
          "dallo scopo di questo strumento. Calcolo bloccato."
      );
    }
  }
  return {
    regime: "C",
    motivazioneRegime:
      `Contratto del ${dStipula} e consegna del ${dConsegna}` +
      `${dOrdine ? `, ordine del ${dOrdine}` : ""}${origineDate}: il veicolo è fuori dai periodi ` +
      `transitori del regime "CO2" e si applica il regime "alimentazione" (art. 51 c.4 lett. a) TUIR, ` +
      `come modificato dalla L. 207/2024 e dal D.Lgs. 148/2026).`,
    dOrdine,
    dStipula,
    dConsegna,
    casiDubbi,
    warnings,
    errors,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Risultato "vuoto" per i casi bloccanti — stessa forma dell'output
// completo, con i campi di calcolo a null.
// ─────────────────────────────────────────────────────────────────────────

function emptyResult(overrides, warnings, errors) {
  return {
    regime: null,
    motivazioneRegime: null,
    coefficiente: null,
    motivazioneCoefficiente: null,
    breakdown: [],
    fonteValoreBase: null,
    notaFonteValore: null,
    giorni: null,
    mesiCompetenza: null,
    fringeBenefitAnnuoIntero: null,
    fringeBenefitPeriodo: null,
    fringeBenefitMensilePeriodo: null,
    maggiorazione50Applicata: false,
    maggiorazione5Applicata: false,
    valoreTrattenuteAlNetto: null,
    annoDecorrenzaMaggiorazione50: null,
    eccedenzaNonDeducibile: null,
    soglia: null,
    totaleBenefit: null,
    superaSoglia: null,
    imponibileDopoSoglia: null,
    qualifica: null,
    casiDubbi: [],
    letturaApplicata: null,
    warnings,
    errors,
    ...overrides,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Funzione principale
// ─────────────────────────────────────────────────────────────────────────

export function computeFringeBenefit(input, opzioni) {
  const flags = risolviOpzioni(opzioni);

  const validazioneInput = validateInput(input);
  if (validazioneInput.errors.length > 0) {
    return emptyResult({}, validazioneInput.warnings, validazioneInput.errors);
  }

  const regimeResult = resolveRegime(input, flags);
  const warnings = [...validazioneInput.warnings, ...regimeResult.warnings];
  const errors = [...regimeResult.errors];
  // Casi dubbi e lettura applicata, riportati in ogni risultato.
  const dubbi = {
    casiDubbi: regimeResult.casiDubbi,
    letturaApplicata: {
      riassegnazioneAnte2020: flags.letturaRiassegnazioneAnte2020,
      immatricolateAnte2020: flags.letturaImmatricolateAnte2020,
      maggiorazioniAnte2020: flags.letturaMaggiorazioniAnte2020,
      salvaguardia2025: flags.letturaSalvaguardia2025,
    },
  };

  const fonteValoreBase = input.fonteValoreBase;
  const notaFonteValore = input.notaFonteValore ?? null;

  // Il valore base non verificato sulle tabelle ACI va segnalato sempre:
  // resta a carico del professionista la documentazione del veicolo di
  // riferimento.
  if (fonteValoreBase !== "ACI") {
    warnings.push(
      "Valore base inserito manualmente e non verificato sulle tabelle " +
        `ACI. Motivazione indicata: ${notaFonteValore}. Conservare la ` +
        "documentazione del veicolo di riferimento."
    );
  }

  // Errore bloccante emerso in fase di selezione del regime (es. caso di
  // confine con APPLICA_FORFAIT_A_CASI_CONFINE = false).
  if (errors.length > 0) {
    return emptyResult(
      {
        regime: regimeResult.regime,
        motivazioneRegime: regimeResult.motivazioneRegime,
        fonteValoreBase,
        notaFonteValore,
        ...dubbi,
      },
      warnings,
      errors
    );
  }

  // PASSO 0 — REGIME_E: nessun fringe benefit auto.
  if (regimeResult.regime === "E") {
    // Il PASSO 8 (soglia di esenzione) viene eseguito anche qui, sui soli
    // altriFringeBenefitAnno: interpretazione confermata dal committente
    // — il limite si misura sul totale dei fringe benefit dell'anno, non
    // sul solo veicolo, quindi va verificato anche quando il fringe
    // benefit auto è zero.
    const soglieAnno = SOGLIE_ESENZIONE[input.annoImposta];
    if (!soglieAnno) {
      errors.push(
        `Soglie di esenzione non definite per l'anno d'imposta ${input.annoImposta}.`
      );
    }
    const soglia = soglieAnno
      ? input.figliFiscalmenteACarico
        ? soglieAnno.conFigli
        : soglieAnno.base
      : null;
    const totaleBenefit = 0 + input.altriFringeBenefitAnno;
    const superaSoglia = soglia !== null ? totaleBenefit > soglia : null;
    const imponibileDopoSoglia = superaSoglia ? totaleBenefit : 0;

    return emptyResult(
      {
        regime: "E",
        motivazioneRegime: regimeResult.motivazioneRegime,
        breakdown: [],
        fonteValoreBase,
        notaFonteValore,
        giorni: giorniInclusivi(input.dataInizioPeriodo, input.dataFinePeriodo),
        mesiCompetenza: mesiCalendarioIntersecati(
          input.dataInizioPeriodo,
          input.dataFinePeriodo
        ),
        fringeBenefitAnnuoIntero: 0,
        fringeBenefitPeriodo: 0,
        fringeBenefitMensilePeriodo: 0,
        maggiorazione50Applicata: false,
        maggiorazione5Applicata: false,
        annoDecorrenzaMaggiorazione50: null,
        eccedenzaNonDeducibile: 0,
        soglia,
        totaleBenefit: round2(totaleBenefit),
        superaSoglia,
        imponibileDopoSoglia: round2(imponibileDopoSoglia),
        qualifica: input.qualifica,
        ...dubbi,
      },
      warnings,
      errors
    );
  }

  // PASSO 3 — coefficiente di regime. La selezione del regime e del
  // coefficiente resta sempre del motore: non è mai inseribile a mano,
  // nemmeno quando il valore base è manuale.
  let coefficiente;
  let motivazioneCoefficiente;

  if (regimeResult.regime === "A") {
    coefficiente = COEFFICIENTE_ANTE_2020;
    motivazioneCoefficiente =
      `Regime ante 2020: forfait unico ${formatPercent(COEFFICIENTE_ANTE_2020)}, ` +
      "indipendente da alimentazione e CO2.";
  } else if (regimeResult.regime === "B") {
    if (input.co2 === null || input.co2 === undefined) {
      errors.push(
        "CO2 mancante: obbligatoria per il regime CO2 (REGIME_B). " +
          "Calcolo bloccato."
      );
      return emptyResult(
        {
          regime: "B",
          motivazioneRegime: regimeResult.motivazioneRegime,
          fonteValoreBase,
          notaFonteValore,
          ...dubbi,
        },
        warnings,
        errors
      );
    }
    coefficiente = coefficienteCo2(input.co2);
    motivazioneCoefficiente = `CO2 ${input.co2} g/km: coefficiente ${formatPercent(coefficiente)} (art. 51 c.4 lett. a) TUIR, testo vigente al 31/12/2024).`;
  } else {
    // REGIME_C
    coefficiente = COEFFICIENTI_ALIMENTAZIONE[input.alimentazione];
    motivazioneCoefficiente = `Alimentazione ${NOMI_ALIMENTAZIONE[input.alimentazione]}: coefficiente ${formatPercent(coefficiente)}.`;
  }

  const breakdown = [];

  // PASSO 2 — base convenzionale, due rami secondo la fonte del valore.
  let base;
  if (fonteValoreBase === "VALORE_CONVENZIONALE_MANUALE") {
    // Il valore indicato è GIÀ il valore convenzionale annuo: il passo si
    // salta e la percorrenza convenzionale non viene applicata.
    base = input.valoreConvenzionaleAnnuo;
    breakdown.push({
      passo: 2,
      descrizione: "Valore convenzionale annuo inserito a mano",
      operazione: `${euroIt(base)}, senza applicare la percorrenza convenzionale`,
      fonte: fonteValoreBase,
      valoreDopo: round2(base),
    });
  } else {
    base = input.costoKm * PERCORRENZA_CONVENZIONALE;
    breakdown.push({
      passo: 2,
      descrizione: "Valore convenzionale annuo",
      operazione: `${formatCostoKm(input.costoKm)} × ${migliaia(String(PERCORRENZA_CONVENZIONALE))} km`,
      fonte: fonteValoreBase,
      valoreDopo: round2(base),
    });
  }

  // PASSO 3 — applicazione del coefficiente di regime.
  let valore = base * coefficiente;
  breakdown.push({
    passo: 3,
    descrizione: `Percentuale (${NOMI_REGIME[regimeResult.regime]})`,
    operazione: `${euroIt(base)} × ${formatPercent(coefficiente)}`,
    valoreDopo: round2(valore),
  });

  // Le maggiorazioni sono previste per i regimi "CO2" e "alimentazione". Per
  // il regime "ante 2020" dipende dalla lettura (caso dubbio).
  const maggiorazioniPreviste =
    regimeResult.regime !== "A" || flags.letturaMaggiorazioniAnte2020 === "SI";

  // PASSO 4 — maggiorazione 50% per anzianità.
  const annoSoglia = annoDi(input.dataPrimaImmatricolazione) + ANNI_SOGLIA_ANZIANITA;
  // La maggiorazione esiste dal periodo d'imposta 2026 (D.Lgs. 148/2026):
  // per i veicoli che avevano già superato i cinque anni la decorrenza è
  // comunque il 01/01/2026. Nessuna decorrenza se la maggiorazione non è
  // prevista per il regime con la lettura applicata.
  const decorrenzaSoglia = `${annoSoglia + 1}-01-01`;
  const decorrenzaNorma = `${ANNO_IMPOSTA_MINIMO}-01-01`;
  const annoDecorrenzaMaggiorazione50 = !maggiorazioniPreviste
    ? null
    : decorrenzaSoglia > decorrenzaNorma
      ? decorrenzaSoglia
      : decorrenzaNorma;
  let maggiorazione50Applicata = false;
  let precedente = valore;
  if (maggiorazioniPreviste && superaAnniSoglia(input)) {
    valore = valore * MAGGIORAZIONE_ANZIANITA;
    maggiorazione50Applicata = true;
  }
  breakdown.push({
    passo: 4,
    descrizione: "Maggiorazione del 50%, auto oltre il quinto anno",
    operazione: maggiorazione50Applicata
      ? `${euroIt(precedente)} × ${formatPercent(MAGGIORAZIONE_ANZIANITA)} (dovuta dopo il 31/12/${annoSoglia})`
      : !maggiorazioniPreviste
        ? `non applicata (${NOMI_REGIME[regimeResult.regime]})`
        : `non dovuta fino al 31/12/${annoSoglia}`,
    valoreDopo: round2(valore),
  });

  // PASSO 5 — maggiorazione 5% per accessori/allestimenti extra-ACI
  // acquistati dall'azienda. Si applica DOPO il +50%, mai prima: incrementa
  // "il valore determinato a norma dei periodi primo, secondo e terzo".
  let maggiorazione5Applicata = false;
  precedente = valore;
  if (maggiorazioniPreviste && accessoriDellAzienda(input)) {
    valore = valore * MAGGIORAZIONE_ACCESSORI;
    maggiorazione5Applicata = true;
  }
  // La norma esclude il 5% solo per gli accessori "acquistati direttamente"
  // dal lavoratore: se li paga con trattenute o al noleggiatore resta dovuto.
  if (
    maggiorazioniPreviste &&
    input.accessoriNonAci === "ACQUISTATI_DAL_LAVORATORE" &&
    input.annoImposta >= ANNO_DECORRENZA_MAGG_ACCESSORI
  ) {
    warnings.push(
      `${AVVISO_ACCESSORI_DIPENDENTE}: maggiorazione del 5% non applicata. È corretto solo se li ha comprati ` +
        "direttamente dal fornitore, di norma con fattura intestata a lui. Se li ha pagati con trattenute in busta o " +
        "al noleggiatore, vanno considerati pagati dall'azienda e il 5% è dovuto."
    );
  }
  breakdown.push({
    passo: 5,
    descrizione: "Maggiorazione del 5%, per gli accessori pagati dall'azienda",
    operazione: maggiorazione5Applicata
      ? `${euroIt(precedente)} × ${formatPercent(MAGGIORAZIONE_ACCESSORI)}`
      : input.accessoriNonAci === "ACQUISTATI_DAL_LAVORATORE"
        ? "non dovuta: accessori pagati dal dipendente"
        : input.accessoriNonAci === "ASSENTI"
          ? "non dovuta: nessun accessorio aggiunto"
          : `non applicata (${NOMI_REGIME[regimeResult.regime]})`,
    valoreDopo: round2(valore),
  });

  // Valore convenzionale su base annua piena (365 giorni), prima del
  // ragguaglio ai giorni e prima delle trattenute: è il dato di
  // riferimento per confrontare veicoli e per stimare l'effetto delle
  // maggiorazioni.
  const fringeBenefitAnnuoIntero = valore;

  // PASSO 6 — ragguaglio ai giorni di effettiva assegnazione nell'anno.
  const giorni = giorniInclusivi(input.dataInizioPeriodo, input.dataFinePeriodo);
  valore = (valore * giorni) / GIORNI_ANNO;
  breakdown.push({
    passo: 6,
    descrizione: "Giorni di assegnazione nell'anno",
    operazione: `${euroIt(fringeBenefitAnnuoIntero)} × ${giorni} / ${GIORNI_ANNO}`,
    valoreDopo: round2(valore),
  });

  // PASSO 7 — somme trattenute al dipendente. La riduzione è ammessa
  // esclusivamente per le somme richieste quale corrispettivo per l'uso
  // personale, determinate sul valore convenzionale (risposta AdE
  // n. 14/2026): sommeTrattenute è già l'importo rilevante a tal fine
  // (incluse le somme relative ad accessori e allestimenti, D.Lgs.
  // 148/2026).
  const trattenutaDeducibile = Math.min(input.sommeTrattenute, valore);
  const eccedenzaNonDeducibile = Math.max(0, input.sommeTrattenute - valore);
  precedente = valore;
  valore = valore - trattenutaDeducibile; // mai negativo
  breakdown.push({
    passo: 7,
    descrizione: "Somme addebitate al dipendente per l'uso privato",
    operazione:
      input.sommeTrattenute > 0
        ? `${euroIt(precedente)} − ${euroIt(input.sommeTrattenute)}${eccedenzaNonDeducibile > 0 ? " (fino ad azzerare il valore)" : ""}`
        : "nessuna",
    valoreDopo: round2(valore),
  });

  if (eccedenzaNonDeducibile > 0) {
    warnings.push(
      `Trattenute eccedenti il valore convenzionale per ${euroIt(eccedenzaNonDeducibile)}. ` +
        "Non riducono il fringe benefit e vanno valutate separatamente " +
        "(risposta AdE 14/2026)."
    );
  }

  // Per i veicoli del regime CO2 il D.Lgs. 148/2026 richiama solo la
  // maggiorazione per gli accessori (art. 2 c. 4, quarto periodo), non lo
  // scomputo delle somme trattenute per accessori e allestimenti, che la
  // risposta AdE 233/2025 escludeva.
  if (input.sommeTrattenute > 0 && regimeResult.regime === "B") {
    warnings.push(
      `${AVVISO_SOMME_REGIME_CO2}: controllare se comprendono optional. Per queste auto il D.Lgs. 148/2026 non prevede ` +
        "di sottrarre le somme pagate per accessori e allestimenti, che la risposta AdE 233/2025 escludeva: per " +
        "prudenza quella parte va tolta dalla cifra."
    );
  }

  // Ordine tra somme trattenute e maggiorazioni: non chiarito. Il primo
  // periodo della norma determina il valore "al netto delle somme
  // eventualmente trattenute al dipendente" e le maggiorazioni (terzo e
  // quarto periodo) si applicano ai valori così determinati: alla lettera
  // le maggiorazioni colpiscono il valore già netto. Il motore segue la
  // lettura più diffusa nei commenti (maggiorazioni sul valore lordo,
  // trattenute sottratte alla fine), che dà l'importo più alto; qui si
  // calcola il valore secondo la lettura letterale e lo si segnala.
  // Per linearità: (lordo/k − T) × k = lordo − T × k, mai negativo.
  const fattoreMaggiorazioni =
    (maggiorazione50Applicata ? MAGGIORAZIONE_ANZIANITA : 1) *
    (maggiorazione5Applicata ? MAGGIORAZIONE_ACCESSORI : 1);
  let valoreTrattenuteAlNetto = null;
  if (input.sommeTrattenute > 0 && fattoreMaggiorazioni > 1) {
    const valoreLordo = valore + trattenutaDeducibile;
    valoreTrattenuteAlNetto = round2(Math.max(0, valoreLordo - input.sommeTrattenute * fattoreMaggiorazioni));
    warnings.push(
      "Somme addebitate e maggiorazioni: il valore è calcolato applicando prima le maggiorazioni " +
        "e sottraendo poi le somme addebitate al dipendente, come nella maggior parte dei commenti " +
        "(lettura prudente, importo più alto). Secondo la lettura letterale del nuovo testo le " +
        "maggiorazioni si applicano al valore già al netto delle somme addebitate: il valore del " +
        `periodo sarebbe ${euroIt(valoreTrattenuteAlNetto)} invece di ${euroIt(valore)}. ` +
        "Manca un chiarimento dell'Agenzia delle Entrate."
    );
  }

  // Valore effettivo del periodo e sua ripartizione mensile. Il mensile è
  // calcolato sui mesi di calendario intersecati dal periodo, NON
  // dividendo per 12: dividere per 12 un periodo parziale produrrebbe un
  // importo privo di significato per la busta paga.
  const fringeBenefitPeriodo = valore;
  const mesiCompetenza = mesiCalendarioIntersecati(
    input.dataInizioPeriodo,
    input.dataFinePeriodo
  );
  const fringeBenefitMensilePeriodo = fringeBenefitPeriodo / mesiCompetenza;

  // PASSO 8 — verifica soglia di esenzione (limite, non franchigia).
  const soglieAnno = SOGLIE_ESENZIONE[input.annoImposta];
  if (!soglieAnno) {
    errors.push(
      `Soglie di esenzione non definite per l'anno d'imposta ${input.annoImposta}.`
    );
  }
  const soglia = soglieAnno
    ? input.figliFiscalmenteACarico
      ? soglieAnno.conFigli
      : soglieAnno.base
    : null;
  const totaleBenefit = fringeBenefitPeriodo + input.altriFringeBenefitAnno;
  const superaSoglia = soglia !== null ? totaleBenefit > soglia : null;
  const imponibileDopoSoglia = superaSoglia ? totaleBenefit : 0;

  return {
    regime: regimeResult.regime,
    motivazioneRegime: regimeResult.motivazioneRegime,
    coefficiente,
    motivazioneCoefficiente,
    breakdown,
    fonteValoreBase,
    notaFonteValore,
    giorni,
    mesiCompetenza,
    fringeBenefitAnnuoIntero: round2(fringeBenefitAnnuoIntero),
    fringeBenefitPeriodo: round2(fringeBenefitPeriodo),
    fringeBenefitMensilePeriodo: round2(fringeBenefitMensilePeriodo),
    maggiorazione50Applicata,
    maggiorazione5Applicata,
    valoreTrattenuteAlNetto,
    annoDecorrenzaMaggiorazione50,
    eccedenzaNonDeducibile: round2(eccedenzaNonDeducibile),
    soglia,
    totaleBenefit: round2(totaleBenefit),
    superaSoglia,
    imponibileDopoSoglia: round2(imponibileDopoSoglia),
    qualifica: input.qualifica,
    ...dubbi,
    warnings,
    errors,
  };
}
