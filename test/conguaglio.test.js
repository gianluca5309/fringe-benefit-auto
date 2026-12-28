// test/conguaglio.test.js — collaudo del conguaglio di dicembre:
// node test/conguaglio.test.js

import { calcolaConguagli, leggiImporto, sommaConguagli } from "../js/conguaglio.js";
import { verificaSoglie } from "../js/scheda.js";
import { notaSoglia } from "../js/formato.js";

let ok = 0;
let ko = 0;
function uguale(ottenuto, atteso, messaggio) {
  if (JSON.stringify(ottenuto) === JSON.stringify(atteso)) ok += 1;
  else {
    ko += 1;
    console.log(`[FAIL] ${messaggio}: ${JSON.stringify(ottenuto)}, atteso ${JSON.stringify(atteso)}`);
  }
}

// ── Importi scritti a mano ───────────────────────────────────────────────

for (const [testo, valore, valido] of [
  ["", null, true], ["   ", null, true], ["0", 0, true], ["1.234,50", 1234.5, true], ["1.234", 1234, true],
  ["1234,5", 1234.5, true], ["1234.50", 1234.5, true], ["€ 406,72", 406.72, true], ["10,005", 10.01, true],
  ["-50", null, false], ["abc", null, false], ["1,2,3", null, false],
]) uguale(leggiImporto(testo), { valore, valido }, `importo "${testo}"`);

// ── Conguaglio ───────────────────────────────────────────────────────────

// Persone di prova: [nome, totale, figli dei veicoli, veicoli da completare].
function prepara(persone) {
  const esiti = [];
  const totali = new Map();
  for (const [nome, totale, figli, daCompletare = 0] of persone) {
    const indici = figli.map((f) => esiti.push({ stato: "CALCOLATO", prep: { dati: { figli: f } } }) - 1);
    totali.set(nome.toLowerCase(), { nome, indici, totale, daCompletare, calcolati: indici.length, soglie: verificaSoglie(totale, 2026) });
  }
  return { esiti, totali };
}

const { esiti, totali } = prepara([
  ["Verdi Anna", 4880.61, ["No"]],
  ["Bianchi Luca", 2505.6, ["No"]],
  ["Àmbrosi Ida", 669.3, ["No"]],
  ["Conti Rita", 1500, ["Sì"]],
  ["Dori Leo", 1500, [null]],
  ["Esposito Ugo", 1500, ["No"]],
  ["Ferri Pia", 1000, ["No", "No"], 1],
  ["Galli Teo", 3000, ["No"]],
]);
const inseriti = new Map([
  ["verdi anna", "4.473,92"], ["bianchi luca", "2.600,00"], ["àmbrosi ida", "613,52"], ["conti rita", "0"],
  ["dori leo", "1.375"], ["esposito ugo", "1500"], ["ferri pia", "x"],
]);
const righe = calcolaConguagli(totali, inseriti, esiti);
const di = (nome) => righe.find((r) => r.nome === nome);

uguale(righe.map((r) => r.nome)[0], "Àmbrosi Ida", "ordine alfabetico");
uguale(di("Verdi Anna").differenza, 406.69, "da assoggettare");
uguale(di("Bianchi Luca").differenza, -94.4, "assoggettato in più");
uguale(di("Esposito Ugo").differenza, 0, "già a posto");
uguale(di("Conti Rita").differenza, 1500, "zero scritto: tutto da assoggettare");
uguale([di("Galli Teo").gia, di("Galli Teo").differenza, di("Galli Teo").valido], [null, null, true], "casella vuota: nessuna differenza");
uguale([di("Ferri Pia").differenza, di("Ferri Pia").valido], [null, false], "importo non valido");

// ── Soglie ───────────────────────────────────────────────────────────────

uguale(di("Verdi Anna").soglia, null, "oltre 2.000: nessun avviso");
uguale(di("Àmbrosi Ida").soglia, { importo: 1000, figli: null }, "entro 1.000");
uguale(di("Ferri Pia").soglia, { importo: 1000, figli: null }, "1.000 esatti: ancora entro la soglia");
uguale(di("Conti Rita").soglia, { importo: 2000, figli: "Sì" }, "tra 1.000 e 2.000 con figli");
uguale(di("Dori Leo").soglia, { importo: 2000, figli: "forse" }, "tra 1.000 e 2.000, figli non indicati");
uguale(di("Esposito Ugo").soglia, null, "tra 1.000 e 2.000 senza figli");
const nota = (nome) => notaSoglia(di(nome))?.replace(/\u00a0/g, " ") ?? null;
uguale(nota("Àmbrosi Ida"), "Se con gli altri benefit resta entro 1.000 €: niente da assoggettare e 613,52 € da recuperare.", "nota entro 1.000");
uguale(nota("Conti Rita"), "Con i figli a carico dichiarati, se con gli altri benefit resta entro 2.000 €: niente da assoggettare.", "nota con figli");
uguale(nota("Dori Leo"), "Se ha figli a carico e con gli altri benefit resta entro 2.000 €: niente da assoggettare e 1.375,00 € da recuperare.", "nota con figli non indicati");

// ── Somme: solo chi ha l'importo ─────────────────────────────────────────

uguale(
  sommaConguagli(righe),
  { dipendenti: 8, inseriti: 6, gia: 10562.44, differenza: 1993.07, daAssoggettare: 2087.47, daRecuperare: 94.4 },
  "somme"
);
uguale(sommaConguagli([]).inseriti, 0, "nessun dipendente");

console.log(`Risultato: ${ok}/${ok + ko} verifiche superate.`);
process.exitCode = ko > 0 ? 1 : 0;
