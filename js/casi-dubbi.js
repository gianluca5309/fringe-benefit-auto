// js/casi-dubbi.js — casi in cui la norma ammette più letture e manca un
// chiarimento dell'Agenzia delle Entrate sul D.Lgs. 148/2026.
//
// Il motore (engine.js) calcola con una lettura per volta, scelta con le
// opzioni letturaRiassegnazioneAnte2020 / letturaImmatricolateAnte2020, e
// segnala nel risultato i casi dubbi che riconosce (casiDubbi). Questo
// modulo ricalcola il veicolo con tutte le letture, elimina quelle che
// portano allo stesso risultato e indica la lettura prudente (importo più
// alto) e quella favorevole (importo più basso). La scelta resta allo
// studio: le pagine mostrano sempre entrambi i valori e la spiegazione.
//
// Funzioni pure, zero DOM: usate dalla pagina di importazione, dal
// calcolatore manuale e dai test.

import { computeFringeBenefit } from "./engine.js";

const COMBINAZIONI = [
  { letturaRiassegnazioneAnte2020: "CONTINUITA", letturaImmatricolateAnte2020: "CO2" },
  { letturaRiassegnazioneAnte2020: "CONTINUITA", letturaImmatricolateAnte2020: "ALIMENTAZIONE" },
  { letturaRiassegnazioneAnte2020: "NUOVO_CONTRATTO", letturaImmatricolateAnte2020: "CO2" },
  { letturaRiassegnazioneAnte2020: "NUOVO_CONTRATTO", letturaImmatricolateAnte2020: "ALIMENTAZIONE" },
];

// Spiegazione di ciascun caso dubbio: perché la norma non è chiara e quali
// sono le letture possibili. Testi brevi, pensati per chi elabora le paghe.
export const SPIEGAZIONI = {
  RIASSEGNAZIONE_ANTE_2020: {
    titolo: "Auto con contratto firmato entro il 30/06/2020 e riassegnata a un altro dipendente",
    perche: [
      "Il forfait fisso del 30% vale per i veicoli concessi con contratti stipulati entro il 30 giugno 2020 (legge di Bilancio 2020, L. 160/2019). La riassegnazione a un altro dipendente è un contratto nuovo.",
      "Il D.Lgs. 148/2026 stabilisce espressamente che la riassegnazione non fa perdere il regime transitorio CO2 (art. 1 c. 48-bis L. 207/2024), ma non dice nulla del regime del 30%.",
      "Prima lettura: anche il regime del 30% segue il veicolo, senza le maggiorazioni del 50% e del 5%.",
      "Seconda lettura: la riassegnazione è un nuovo contratto e si applica il regime in vigore alla data della nuova consegna. Per le riassegnazioni dal 2026 è il regime per alimentazione, con il +50% se l'auto ha più di cinque anni.",
      "L'Agenzia delle Entrate non ha ancora chiarito questo caso dopo il D.Lgs. 148/2026.",
    ],
  },
  IMMATRICOLATA_ANTE_07_2020: {
    titolo: "Auto immatricolata prima del 1° luglio 2020 e concessa in uso promiscuo dopo",
    perche: [
      "Il regime CO2 della legge di Bilancio 2020 valeva solo per i veicoli di nuova immatricolazione, cioè immatricolati dal 1° luglio 2020 (ris. AdE 46/E/2020). Per le auto immatricolate prima e assegnate dopo, l'Agenzia escludeva il forfait e applicava il valore normale.",
      "Dal 2026 il D.Lgs. 148/2026 conserva il regime CO2 per le auto concesse dal 1° luglio 2020 al 31 dicembre 2024 (e per quelle ordinate entro il 2024 e consegnate nel 2025), ma non dice se vale anche per queste auto.",
      "Prima lettura: regime CO2, come per le altre auto concesse nello stesso periodo.",
      "Seconda lettura: regime per alimentazione, perché l'auto non è mai rientrata nel regime CO2 e dal 2026 il requisito della nuova immatricolazione non esiste più.",
      "Esiste anche una terza lettura, il valore normale indicato dall'Agenzia fino al 2025: questo strumento non lo calcola.",
      "Con entrambe le letture si applica il +50%, perché l'auto ha più di cinque anni.",
    ],
  },
};

// Etichetta di una lettura, ricavata dal risultato e dalla combinazione.
function etichettaLettura(r, combinazione) {
  const testo = testoLettura(r, combinazione);
  return testo.charAt(0).toUpperCase() + testo.slice(1);
}

function testoLettura(r, combinazione) {
  const nuovo =
    r.casiDubbi?.includes("RIASSEGNAZIONE_ANTE_2020") &&
    combinazione.letturaRiassegnazioneAnte2020 === "NUOVO_CONTRATTO";
  const prefisso = nuovo ? "Riassegnazione come nuovo contratto: " : "";
  if (r.regime === "A") {
    return nuovo ? "Nuovo contratto anch'esso ante luglio 2020: 30%" : "Il regime del 30% segue il veicolo";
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
//     codici: ["RIASSEGNAZIONE_ANTE_2020" | "IMMATRICOLATA_ANTE_07_2020"],
//     spiegazioni: [{ titolo, perche: [testi] }],
//     letture: [{ etichetta, opzioni, risultato, calcolabile, motivo }],
//       ordinate dall'importo più alto al più basso; le non calcolabili in fondo,
//     prudente: lettura calcolabile con l'importo più alto,
//     favorevole: lettura calcolabile con l'importo più basso,
//     completo: false se almeno una lettura non è calcolabile,
//   }
// }
// Se il risultato di default ha errori bloccanti il caso non viene
// esplorato: prima vanno corretti i dati.
export function calcolaConCasiDubbi(input, opzioni = {}) {
  const risultato = computeFringeBenefit(input, opzioni);
  if (risultato.errors.length > 0 || !risultato.casiDubbi?.length) {
    // Con le letture di default il motore rileva sempre la riassegnazione
    // ante 2020 (a prescindere dalla lettura) e l'immatricolazione ante
    // 07/2020 nel regime CO2. L'unico caso che emerge solo con un'altra
    // lettura (riassegnazione come nuovo contratto che ricade nel regime
    // CO2) presuppone la riassegnazione ante 2020, già rilevata: se qui
    // non c'è nessun caso dubbio, non ce ne sono.
    return { risultato, casoDubbio: null };
  }

  const codici = new Set();
  const letture = [];
  const viste = new Set();
  for (const combinazione of COMBINAZIONI) {
    const r = computeFringeBenefit(input, { ...opzioni, ...combinazione });
    for (const c of r.casiDubbi ?? []) codici.add(c);
    const calcolabile = r.errors.length === 0;
    const chiave = calcolabile
      ? `${r.regime}|${r.coefficiente}|${r.fringeBenefitPeriodo}|${r.maggiorazione50Applicata}`
      : `${r.regime}|errore`;
    if (viste.has(chiave)) continue;
    viste.add(chiave);
    letture.push({
      etichetta: etichettaLettura(r, combinazione),
      opzioni: combinazione,
      risultato: r,
      calcolabile,
      motivo: calcolabile ? null : motivoNonCalcolabile(r),
    });
  }

  const calcolabili = letture
    .filter((l) => l.calcolabile)
    .sort((a, b) => b.risultato.fringeBenefitPeriodo - a.risultato.fringeBenefitPeriodo);
  const nonCalcolabili = letture.filter((l) => !l.calcolabile);
  const ordineCodici = ["RIASSEGNAZIONE_ANTE_2020", "IMMATRICOLATA_ANTE_07_2020"].filter((c) => codici.has(c));

  return {
    risultato,
    casoDubbio: {
      codici: ordineCodici,
      spiegazioni: ordineCodici.map((c) => SPIEGAZIONI[c]),
      letture: [...calcolabili, ...nonCalcolabili],
      prudente: calcolabili[0] ?? null,
      favorevole: calcolabili[calcolabili.length - 1] ?? null,
      completo: nonCalcolabili.length === 0,
    },
  };
}

// Risultato da usare nei totali e nelle soglie secondo la scelta dello
// studio: "prudente" (importo più alto) o "favorevole" (importo più basso).
export function risultatoScelto(calcolo, scelta) {
  if (!calcolo.casoDubbio) return calcolo.risultato;
  const lettura = scelta === "favorevole" ? calcolo.casoDubbio.favorevole : calcolo.casoDubbio.prudente;
  return lettura ? lettura.risultato : calcolo.risultato;
}
