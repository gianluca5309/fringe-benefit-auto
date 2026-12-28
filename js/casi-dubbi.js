// js/casi-dubbi.js — casi in cui la norma ammette più letture e manca un
// chiarimento dell'Agenzia delle Entrate sul D.Lgs. 148/2026.
//
// Il motore (engine.js) calcola con una lettura per volta, scelta con le
// opzioni "lettura…", e segnala nel risultato i casi dubbi che riconosce
// (casiDubbi). Questo modulo ricalcola il veicolo con tutte le letture,
// elimina quelle che portano allo stesso risultato e indica la lettura
// prudente (importo più alto) e quella favorevole (importo più basso). La
// scelta resta allo studio, separata per ogni tipo di caso: le pagine
// mostrano sempre tutti i valori e la spiegazione. Se tutte le letture danno
// lo stesso importo non c'è niente da scegliere: il veicolo non è un caso
// dubbio e le pagine lo dicono in una riga (stessoImporto).
//
// Funzioni pure, zero DOM: usate dalla pagina di importazione, dal
// calcolatore manuale e dai test.

import { computeFringeBenefit } from "./engine.js";

// Tipi di caso dubbio, con l'opzione del motore che ne sceglie la lettura.
// L'ordine è quello di visualizzazione.
const TIPI = [
  { codice: "SALVAGUARDIA_2025", opzione: "letturaSalvaguardia2025", valori: ["CO2", "ALIMENTAZIONE"] },
  { codice: "RIASSEGNAZIONE_ANTE_2020", opzione: "letturaRiassegnazioneAnte2020", valori: ["CONTINUITA", "NUOVO_CONTRATTO"] },
  { codice: "IMMATRICOLATA_ANTE_07_2020", opzione: "letturaImmatricolateAnte2020", valori: ["CO2", "ALIMENTAZIONE"] },
  { codice: "MAGGIORAZIONI_ANTE_2020", opzione: "letturaMaggiorazioniAnte2020", valori: ["NO", "SI"] },
];

// Tutte le combinazioni di letture.
const COMBINAZIONI = TIPI.reduce(
  (elenco, tipo) => elenco.flatMap((c) => tipo.valori.map((v) => ({ ...c, [tipo.opzione]: v }))),
  [{}]
);

function chiaveCombinazione(c) {
  return TIPI.map((t) => c[t.opzione]).join("|");
}

// Valore usato nei totali per ogni tipo di caso, salvo scelta diversa dello
// studio: "prudente" (importo più alto) o "favorevole" (importo più basso).
// Per la salvaguardia 2025 "prudente" sono le percentuali CO2 del comma 48-bis.
export const SCELTE_DEFAULT = {
  SALVAGUARDIA_2025: "prudente",
  RIASSEGNAZIONE_ANTE_2020: "prudente",
  IMMATRICOLATA_ANTE_07_2020: "prudente",
  MAGGIORAZIONI_ANTE_2020: "prudente",
};

const SCELTE_GENERICHE = {
  prudente: "Importo più alto (lettura prudente)",
  favorevole: "Importo più basso (lettura favorevole)",
};

// Spiegazione di ciascun caso dubbio: perché la norma non è chiara e quali
// sono le letture possibili. Testi brevi, pensati per chi elabora le paghe.
// scelte: testo delle due opzioni nell'impostazione dei totali.
export const SPIEGAZIONI = {
  SALVAGUARDIA_2025: {
    titolo: "Auto ordinata entro il 2024, con immatricolazione, contratto e consegna nel 2025",
    perche: [
      "Per le auto ordinate entro il 31 dicembre 2024 e consegnate nel 2025 il comma 48-bis della L. 207/2024 conserva le percentuali in base alla CO2.",
      "La circolare AdE 10/E del 2025 precisa però che, se anche immatricolazione, contratto e consegna cadono nel 2025, si applicano le percentuali nuove quando sono più basse: 10% per le elettriche, 20% per le plug-in, 50% per le termiche oltre 190 g/km. La circolare si riferisce alle consegne del primo semestre 2025.",
      "Il D.Lgs. 148/2026 ha riscritto il comma 48-bis e lo ha esteso a tutto il 2025, senza riprendere questa precisazione.",
      "Prima lettura: percentuali CO2, come scrive il comma 48-bis. Il decreto è successivo alla circolare e prevale su di essa.",
      "Seconda lettura: percentuali nuove, come indicato dalla circolare. L'Agenzia non l'ha ancora aggiornata dopo il decreto.",
    ],
    scelte: {
      favorevole: "Percentuali nuove, come da circolare 10/E (importo più basso)",
      prudente: "Percentuali CO2 (importo più alto)",
    },
  },
  RIASSEGNAZIONE_ANTE_2020: {
    titolo: "Auto con contratto firmato entro il 30/06/2020 e riassegnata a un altro dipendente",
    perche: [
      "Il forfait fisso del 30% vale per i veicoli concessi con contratti stipulati entro il 30 giugno 2020 (legge di Bilancio 2020, L. 160/2019). La riassegnazione a un altro dipendente è un contratto nuovo.",
      "Il D.Lgs. 148/2026 stabilisce espressamente che la riassegnazione non fa perdere il regime transitorio CO2 (art. 1 c. 48-bis L. 207/2024), ma non dice nulla del regime del 30%.",
      "Prima lettura: anche il regime del 30% segue il veicolo.",
      "Seconda lettura: la riassegnazione è un nuovo contratto e si applica il regime in vigore alla data della nuova consegna. Per le riassegnazioni dal 2026 è il regime per alimentazione, con il +50% se l'auto ha più di cinque anni.",
      "L'Agenzia delle Entrate non ha ancora chiarito questo caso dopo il D.Lgs. 148/2026.",
    ],
    scelte: SCELTE_GENERICHE,
  },
  IMMATRICOLATA_ANTE_07_2020: {
    titolo: "Auto immatricolata prima del 1° luglio 2020 e concessa in uso promiscuo dopo",
    perche: [
      "Il regime CO2 della legge di Bilancio 2020 valeva solo per i veicoli di nuova immatricolazione, cioè immatricolati dal 1° luglio 2020 (ris. AdE 46/E/2020). Per le auto immatricolate prima e assegnate dopo, fino al 2025 l'Agenzia escludeva il forfait e applicava il valore normale.",
      "Dal 2026 il D.Lgs. 148/2026 conserva il regime CO2 per le auto concesse dal 1° luglio 2020 al 31 dicembre 2024 (e per quelle ordinate entro il 2024 e consegnate nel 2025), ma non dice se vale anche per queste auto.",
      "Prima lettura: regime CO2, come per le altre auto concesse nello stesso periodo.",
      "Seconda lettura: regime per alimentazione, perché l'auto non è mai rientrata nel regime CO2 e dal 2026 il requisito della nuova immatricolazione non esiste più.",
      "Il valore normale non è tra le letture: secondo i commenti al D.Lgs. 148/2026, dal 2026 il forfait vale per tutte le auto in uso promiscuo. L'Agenzia non si è ancora pronunciata.",
      "Con entrambe le letture si applica il +50%, perché l'auto ha più di cinque anni.",
    ],
    scelte: SCELTE_GENERICHE,
  },
  MAGGIORAZIONI_ANTE_2020: {
    titolo: "Contratto firmato entro il 30/06/2020: maggiorazioni del 50% e del 5%",
    perche: [
      "Per i contratti stipulati entro il 30 giugno 2020 resta il forfait fisso del 30% (art. 1 c. 633 L. 160/2019).",
      "Il D.Lgs. 148/2026 prevede le maggiorazioni del 50% (auto con più di cinque anni) e del 5% (accessori pagati dall'azienda) per il regime per alimentazione e per quello CO2. Dei contratti fino al 30 giugno 2020 non parla.",
      "Prima lettura: niente maggiorazioni, perché la norma non le prevede per questi contratti.",
      "Seconda lettura: le maggiorazioni valgono per tutte le auto in uso promiscuo, quindi anche per queste.",
      "L'Agenzia delle Entrate non si è ancora pronunciata.",
    ],
    scelte: {
      prudente: "Con le maggiorazioni (importo più alto)",
      favorevole: "Senza maggiorazioni (importo più basso)",
    },
  },
};

// Nome di una lettura, ricavato dal risultato e dalla combinazione.
function etichettaLettura(r, combinazione) {
  const testo = testoLettura(r, combinazione);
  return testo.charAt(0).toUpperCase() + testo.slice(1);
}

function testoLettura(r, combinazione) {
  const dubbio = (codice) => r.casiDubbi?.includes(codice);
  const riassegnata = dubbio("RIASSEGNAZIONE_ANTE_2020");
  const nuovo = riassegnata && combinazione.letturaRiassegnazioneAnte2020 === "NUOVO_CONTRATTO";
  const prefisso = nuovo ? "riassegnazione come nuovo contratto: " : "";
  if (r.regime === "A") {
    const base = riassegnata ? "il 30% segue il veicolo" : "30% del contratto ante luglio 2020";
    if (!dubbio("MAGGIORAZIONI_ANTE_2020")) return base;
    return `${base}, ${combinazione.letturaMaggiorazioniAnte2020 === "SI" ? "con le maggiorazioni" : "senza maggiorazioni"}`;
  }
  if (dubbio("SALVAGUARDIA_2025")) {
    return r.regime === "C" ? "percentuali nuove (circolare 10/E del 2025)" : "percentuali CO2 (comma 48-bis)";
  }
  if (r.regime === "B") return `${prefisso}regime CO2`;
  if (r.regime === "C") return `${prefisso}regime per alimentazione`;
  return `${prefisso}regime ${r.regime ?? "non determinato"}`;
}

function motivoNonCalcolabile(r) {
  if (r.errors.some((e) => e.startsWith("CO2 mancante"))) {
    return "Serve il valore di CO2 (libretto, campo V.7), che per questa lettura non è indicato.";
  }
  return r.errors.join(" ");
}

// Calcola il veicolo con la lettura di default e, se il caso è dubbio, con
// tutte le letture. Restituisce:
// {
//   risultato: risultato del motore con la lettura di default,
//   casoDubbio: null | {
//     codici: [codici dei tipi di caso dubbio],
//     spiegazioni: [{ titolo, perche: [testi], scelte }],
//     letture: [{ etichetta, opzioni, risultato, calcolabile, motivo }],
//       ordinate dall'importo più alto al più basso; le non calcolabili in fondo,
//     prudente: lettura calcolabile con l'importo più alto,
//     favorevole: lettura calcolabile con l'importo più basso,
//     completo: false se almeno una lettura non è calcolabile,
//     perCombinazione: Map(combinazione -> lettura),
//   },
//   stessoImporto: null | { codici, spiegazioni, letture }, presente al posto
//     di casoDubbio quando tutte le letture danno lo stesso importo,
// }
// Se il risultato di default ha errori bloccanti il caso non viene
// esplorato: prima vanno corretti i dati.
export function calcolaConCasiDubbi(input, opzioni = {}) {
  const risultato = computeFringeBenefit(input, opzioni);
  // Con le letture di default il motore rileva già ogni caso dubbio, tranne
  // l'immatricolazione ante 07/2020 di un'auto riassegnata come nuovo
  // contratto, che presuppone la riassegnazione ante 2020 (già rilevata).
  if (risultato.errors.length > 0 || !risultato.casiDubbi?.length) {
    return { risultato, casoDubbio: null, stessoImporto: null };
  }

  const codici = new Set();
  const letture = [];
  const perFirma = new Map();
  const perCombinazione = new Map();
  for (const combinazione of COMBINAZIONI) {
    const r = computeFringeBenefit(input, { ...opzioni, ...combinazione });
    for (const c of r.casiDubbi ?? []) codici.add(c);
    const calcolabile = r.errors.length === 0;
    const firma = calcolabile
      ? [r.regime, r.coefficiente, r.fringeBenefitPeriodo, r.maggiorazione50Applicata, r.maggiorazione5Applicata].join("|")
      : `${r.regime}|errore`;
    let lettura = perFirma.get(firma);
    if (!lettura) {
      lettura = {
        etichetta: etichettaLettura(r, combinazione),
        opzioni: combinazione,
        risultato: r,
        calcolabile,
        motivo: calcolabile ? null : motivoNonCalcolabile(r),
      };
      perFirma.set(firma, lettura);
      letture.push(lettura);
    }
    perCombinazione.set(chiaveCombinazione(combinazione), lettura);
  }

  const calcolabili = letture
    .filter((l) => l.calcolabile)
    .sort((a, b) => b.risultato.fringeBenefitPeriodo - a.risultato.fringeBenefitPeriodo);
  const nonCalcolabili = letture.filter((l) => !l.calcolabile);
  const codiciOrdinati = TIPI.map((t) => t.codice).filter((c) => codici.has(c));

  const casoDubbio = {
    codici: codiciOrdinati,
    spiegazioni: codiciOrdinati.map((c) => SPIEGAZIONI[c]),
    letture: [...calcolabili, ...nonCalcolabili],
    prudente: calcolabili[0] ?? null,
    favorevole: calcolabili[calcolabili.length - 1] ?? null,
    completo: nonCalcolabili.length === 0,
    perCombinazione,
  };
  if (casoDubbio.completo && calcolabili.every((l) => importiUguali(l.risultato, calcolabili[0].risultato))) {
    const { spiegazioni, letture: tutte } = casoDubbio;
    return {
      risultato: letturaScelta(casoDubbio).risultato,
      casoDubbio: null,
      stessoImporto: { codici: codiciOrdinati, spiegazioni, letture: tutte },
    };
  }
  return { risultato, casoDubbio, stessoImporto: null };
}

// Stesso valore del periodo e stesso valore annuo, al centesimo. Il valore
// annuo conta perché due letture diverse possono azzerarsi entrambe con le
// somme addebitate al dipendente.
function importiUguali(a, b) {
  const centesimi = (v) => Math.round(v * 100);
  return ["fringeBenefitPeriodo", "fringeBenefitAnnuoIntero"].every((k) => centesimi(a[k]) === centesimi(b[k]));
}

// Riga che spiega perché il punto non chiarito dalla norma non incide.
export function testoStessoImporto({ spiegazioni, letture }) {
  const nomi = letture.map((l) => l.etichetta.charAt(0).toLowerCase() + l.etichetta.slice(1));
  return (
    `${spiegazioni.map((sp) => sp.titolo).join("; ")}: la norma non chiarisce quale regola vale ` +
    `(${nomi.join(" o ")}), ma l'importo è lo stesso.`
  );
}

// Lettura da usare nei totali. scelte può essere:
// - una stringa, "prudente" o "favorevole", valida per tutti i casi;
// - un oggetto { codice: "prudente" | "favorevole" }, come SCELTE_DEFAULT:
//   per ogni tipo di caso si prende la lettura con l'importo più alto o più
//   basso, tenendo ferme le scelte sugli altri tipi (un'auto può ricadere
//   in più casi insieme).
export function letturaScelta(casoDubbio, scelte = SCELTE_DEFAULT) {
  if (typeof scelte === "string") {
    return scelte === "favorevole" ? casoDubbio.favorevole : casoDubbio.prudente;
  }
  const tipi = TIPI.filter((t) => casoDubbio.codici.includes(t.codice));
  const visita = (i, combinazione) => {
    if (i === tipi.length) {
      const lettura = casoDubbio.perCombinazione.get(chiaveCombinazione(combinazione));
      return lettura?.calcolabile ? lettura : null;
    }
    const { codice, opzione, valori } = tipi[i];
    const candidate = valori.map((v) => visita(i + 1, { ...combinazione, [opzione]: v })).filter(Boolean);
    if (candidate.length === 0) return null;
    const verso = (scelte[codice] ?? SCELTE_DEFAULT[codice]) === "favorevole" ? -1 : 1;
    return candidate.reduce((scelta, l) =>
      verso * (l.risultato.fringeBenefitPeriodo - scelta.risultato.fringeBenefitPeriodo) > 0 ? l : scelta
    );
  };
  return visita(0, COMBINAZIONI[0]) ?? casoDubbio.prudente;
}

// Risultato da usare nei totali e nelle soglie secondo le scelte dello studio.
export function risultatoScelto(calcolo, scelte = SCELTE_DEFAULT) {
  if (!calcolo.casoDubbio) return calcolo.risultato;
  return letturaScelta(calcolo.casoDubbio, scelte)?.risultato ?? calcolo.risultato;
}
