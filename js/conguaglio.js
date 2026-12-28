// js/conguaglio.js — conguaglio di dicembre: differenza tra il fringe benefit
// dell'anno e quanto è già stato assoggettato nei cedolini precedenti.
//
// Si ragiona per dipendente, non per veicolo: il cedolino è uno solo e le
// soglie di esenzione si verificano sul totale della persona. La differenza è
// sul valore del benefit dell'auto; se il totale può restare entro una soglia
// il risultato lo segnala, perché gli altri benefit del cedolino non sono
// noti e la scelta spetta allo studio.
//
// Funzioni pure, zero DOM: usate dalla pagina, dai PDF e dai test.

import { numero } from "./scheda.js";

const arrotonda = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

// Importo scritto a mano, in formato italiano ("1.234,50"). valore è null se
// la casella è vuota o non valida: una casella vuota non vale zero, perché
// dimenticare un importo farebbe assoggettare due volte.
export function leggiImporto(testo) {
  const n = numero(testo);
  if (n === null) return { valore: null, valido: true };
  if (n === undefined || n < 0) return { valore: null, valido: false };
  return { valore: arrotonda(n), valido: true };
}

// Soglia entro cui il totale potrebbe restare: { importo, figli } oppure null.
// figli: "Sì" se dichiarati nella scheda, "forse" se non indicati.
function sogliaPossibile(persona, esiti) {
  const { base, conFigli, superaBase, superaConFigli } = persona.soglie;
  if (!superaBase) return { importo: base, figli: null };
  if (superaConFigli) return null;
  const risposte = persona.indici.map((i) => esiti[i].prep.dati.figli ?? null);
  if (risposte.includes("Sì")) return { importo: conFigli, figli: "Sì" };
  return risposte.every((x) => x === "No") ? null : { importo: conFigli, figli: "forse" };
}

// Una riga per dipendente con almeno un veicolo calcolato, in ordine
// alfabetico. totali: Map di totaliPerAssegnatario; inseriti: Map(chiave ->
// testo scritto dall'utente). Ogni riga:
// { chiave, nome, indici, primo (indice del primo veicolo calcolato), totale,
//   gia, valido, differenza (null se gia manca; negativa se è stato
//   assoggettato troppo), soglia, daCompletare }
export function calcolaConguagli(totali, inseriti, esiti) {
  return [...totali]
    .map(([chiave, p]) => {
      const { valore: gia, valido } = leggiImporto(inseriti.get(chiave) ?? "");
      return {
        chiave,
        nome: p.nome,
        indici: p.indici,
        primo: p.indici.find((i) => esiti[i].stato === "CALCOLATO"),
        totale: p.totale,
        gia,
        valido,
        differenza: gia === null ? null : arrotonda(p.totale - gia),
        soglia: sogliaPossibile(p, esiti),
        daCompletare: p.daCompletare,
      };
    })
    .sort((a, b) => a.nome.localeCompare(b.nome, "it", { sensitivity: "base" }));
}

// Somme sui soli dipendenti con l'importo inserito.
export function sommaConguagli(righe) {
  const inserite = righe.filter((r) => r.gia !== null);
  const somma = (f) => arrotonda(inserite.reduce((s, r) => s + f(r), 0));
  return {
    dipendenti: righe.length,
    inseriti: inserite.length,
    gia: somma((r) => r.gia),
    differenza: somma((r) => r.differenza),
    daAssoggettare: somma((r) => Math.max(0, r.differenza)),
    daRecuperare: somma((r) => Math.max(0, -r.differenza)),
  };
}
