// js/periodo.js — periodo di calcolo del calcolatore manuale.
//
// Il motore conta i giorni del periodo indicato: se il periodo inizia prima
// della consegna conterebbe anche giorni in cui il dipendente non aveva
// ancora l'auto. Nell'importazione delle schede il periodo è già ricavato
// dalla consegna (js/scheda.js).
//
// Funzioni pure, zero DOM.

function dataIt(iso) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// Restituisce { input, nota, errore }:
// - input: lo stesso oggetto, oppure una copia con il periodo che parte dalla
//   consegna;
// - nota: testo da mostrare con il risultato se il periodo è stato spostato;
// - errore: testo da mostrare al posto del risultato se la consegna è
//   successiva alla fine del periodo.
export function allineaPeriodoAllaConsegna(input) {
  const { dataInizioPeriodo: inizio, dataFinePeriodo: fine } = input;
  // Con la proroga il dipendente è lo stesso: aveva già l'auto dalla consegna
  // del contratto originario.
  const consegne = [input.dataConsegnaAlDipendente];
  if (input.tipoAtto === "PROROGA") consegne.push(input.contrattoOriginario?.dataConsegnaAlDipendente);
  const consegna = consegne.filter(Boolean).sort()[0];

  if (input.usoEsclusivamenteAziendale || !inizio || !consegna || inizio >= consegna) {
    return { input, nota: null, errore: null };
  }
  if (fine && consegna > fine) {
    return {
      input,
      nota: null,
      errore:
        `L'auto è stata consegnata il ${dataIt(consegna)}, dopo la fine del periodo (${dataIt(fine)}): ` +
        "in questo periodo non c'è fringe benefit. Controlla le date.",
    };
  }
  return {
    input: { ...input, dataInizioPeriodo: consegna },
    nota:
      `Il periodo indicato inizia il ${dataIt(inizio)}, prima della consegna: ` +
      `i giorni sono contati dalla consegna, ${dataIt(consegna)}.`,
    errore: null,
  };
}
