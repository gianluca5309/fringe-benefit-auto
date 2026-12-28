// js/formato.js — numeri, date ed etichette in formato italiano, usati dalla
// pagina di importazione (js/importa-ui.js) e dai PDF (js/pdf-report.js).
//
// Funzioni pure, zero DOM.

import { VOCE_NON_PRESENTE } from "./scheda.js";

const fmtEuro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" });
const fmtCostoKm = new Intl.NumberFormat("it-IT", { minimumFractionDigits: 4, maximumFractionDigits: 8 });

export function euro(x) {
  return x === null || x === undefined ? "—" : fmtEuro.format(x);
}

export function costoKm(x) {
  return `${fmtCostoKm.format(x)} €/km`;
}

export function dataIt(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// Importo intero con il punto delle migliaia anche a 4 cifre (1.000, 2.000).
export function migliaia(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function percento(c) {
  return `${String(Math.round(c * 10000) / 100).replace(".", ",")}%`;
}

export const NOMI_ALIMENTAZIONE = {
  BEV: "Elettrica",
  PHEV: "Ibrida plug-in",
  ICE: "Termica",
  HEV_MHEV: "Ibrida non ricaricabile",
};

export function etichettaRegime(r) {
  if (r.regime === "A") return `Ante luglio 2020 · ${percento(r.coefficiente)}`;
  if (r.regime === "B") return `Regime CO2 · ${percento(r.coefficiente)}`;
  return `Per alimentazione · ${percento(r.coefficiente)}`;
}

export function maggiorazioni(r) {
  const m = [r.maggiorazione50Applicata ? "+50%" : "", r.maggiorazione5Applicata ? "+5%" : ""].filter(Boolean);
  return m.length ? m.join(" e ") : "nessuna";
}

// Descrizione del veicolo: voce ACI scelta, oppure la descrizione libera
// del cliente quando il modello non è nelle tabelle ACI.
export function descrizioneModello(d) {
  if (d.modello === null) return null;
  const fuori = d.modello === VOCE_NON_PRESENTE;
  const modello = fuori ? d.modelloLibero ?? "modello fuori elenco ACI" : d.modello;
  const marca = d.marca && !/^ALTRA MARCA/i.test(d.marca) ? `${d.marca} ` : "";
  return `${marca}${modello}`;
}

// Ruolo di una lettura tra quelle di un caso dubbio: "più alto" | "più
// basso" | "intermedio", oppure "" se la lettura calcolabile è una sola.
export function ruoloLettura(cd, lettura) {
  if (!lettura?.calcolabile || cd.prudente === cd.favorevole) return "";
  if (lettura === cd.prudente) return "più alto";
  return lettura === cd.favorevole ? "più basso" : "intermedio";
}

// Avviso di un conguaglio (js/conguaglio.js) il cui totale può restare entro
// una soglia di esenzione, oppure null.
export function notaSoglia({ soglia, gia }) {
  if (!soglia) return null;
  const inizio = soglia.figli === null
    ? "Se"
    : soglia.figli === "Sì"
      ? "Con i figli a carico dichiarati, se"
      : "Se ha figli a carico e";
  const recupero = gia > 0 ? ` e ${euro(gia)} da recuperare` : "";
  return `${inizio} con gli altri benefit resta entro ${migliaia(soglia.importo)} €: niente da assoggettare${recupero}.`;
}
