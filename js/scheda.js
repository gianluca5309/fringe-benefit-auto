// js/scheda.js — interpretazione della "Scheda raccolta dati fringe benefit
// auto" compilata dal cliente e preparazione degli input del motore.
//
// Funzioni pure, zero DOM: testabili da Node (test/scheda.test.js).
//
// La scheda ha un veicolo per colonna e una domanda per riga. Le righe si
// riconoscono dall'etichetta in colonna B (non da numeri di riga fissi),
// le colonne veicolo dall'intestazione "Veicolo N". Il modello si sceglie
// dalle voci delle tabelle ACI riportate nel foglio "ACI" della scheda, che
// collega ogni voce del menu all'Id della riga in data/aci-2026.json: il
// costo al km viene quindi dal dataset dell'app, senza abbinamenti a mano.

import { serialeAData } from "./xlsx-reader.js";
import { calcolaConCasiDubbi, risultatoScelto } from "./casi-dubbi.js";
import { AVVISO_ACCESSORI_DIPENDENTE, AVVISO_SOMME_REGIME_CO2 } from "./engine.js";
import { SOGLIE_ESENZIONE } from "./config.js";

export const VOCE_NON_PRESENTE = "» Modello non presente nell'elenco";

// Etichette della colonna B (inizio del testo) -> chiave interna.
const ETICHETTE = [
  ["targa", "Targa"],
  ["categoria", "Categoria e destinazione d'uso"],
  ["marca", "Marca"],
  ["modello", "Modello e versione (elenco ACI)"],
  ["modelloLibero", "Modello e versione, se non presente"],
  ["nome", "Cognome e nome dell'assegnatario"],
  ["rapporto", "Rapporto con l'azienda"],
  ["uso", "Modalità di utilizzo"],
  ["usoDocumentato", "L'uso solo aziendale è documentato?"],
  ["alimentazione", "Alimentazione"],
  ["cilindrata", "Cilindrata"],
  ["potenza", "Potenza (kW)"],
  ["immatricolazione", "Data di prima immatricolazione"],
  ["tipoAssegnazione", "Tipo di assegnazione"],
  ["dataAtto", "Data dell'atto di assegnazione al dipendente attuale"],
  ["dataConsegna", "Data di consegna al dipendente attuale"],
  ["dataRestituzione", "Data di restituzione"],
  ["origAtto", "Prima concessione in uso promiscuo del veicolo: data dell'atto"],
  ["origConsegna", "Prima concessione in uso promiscuo del veicolo: data di consegna"],
  ["dataOrdine", "Data dell'ordine del veicolo al fornitore"],
  ["co2", "Emissioni CO2"],
  ["accessori", "Accessori o allestimenti non compresi"],
  ["accessoriDescrizione", "Descrizione e costo degli accessori"],
  ["sommeAddebitate", "Somme addebitate al dipendente"],
  ["figli", "Il dipendente ha dichiarato figli"],
  ["costoAnnuo", "Costo annuo del veicolo"],
  ["carburante", "Carburante annuo"],
  ["assicurazione", "Assicurazione, bollo e manutenzione"],
  ["kmTotali", "Km totali"],
  ["kmLavoro", "Km percorsi per lavoro"],
];

// Etichette leggibili per gli elenchi di dati mancanti.
export const NOMI_CAMPI = Object.fromEntries(
  ETICHETTE.map(([k, l]) => [k, l.replace(/\s*\(.*$/, "")])
);
NOMI_CAMPI.modello = "Modello e versione";
NOMI_CAMPI.costoKmManuale = "Costo al km di riferimento (modello fuori elenco)";

const CATEGORIE_FORFAIT = [
  "Autovettura",
  "Autoveicolo per trasporto promiscuo",
  "Autocaravan",
  "Motociclo o ciclomotore",
];
const CATEGORIE_VALORE_NORMALE = ["Autocarro per trasporto di cose", "Altra categoria"];

const ALIMENTAZIONE_SCHEDA = {
  Benzina: "ICE",
  Diesel: "ICE",
  "GPL o metano (bifuel)": "ICE",
  "Ibrida non ricaricabile (full o mild hybrid)": "HEV_MHEV",
  "Ibrida plug-in (si ricarica alla presa)": "PHEV",
  "Elettrica (solo batteria)": "BEV",
};

const TIPO_ATTO = {
  "Prima assegnazione del veicolo": "PRIMA_ASSEGNAZIONE",
  "Proroga allo stesso dipendente": "PROROGA",
  "Riassegnazione da altro dipendente": "RIASSEGNAZIONE",
};

const ACCESSORI = {
  No: "ASSENTI",
  "Sì, pagati dall'azienda": "ACQUISTATI_DALL_AZIENDA",
  "Sì, pagati dal dipendente": "ACQUISTATI_DAL_LAVORATORE",
};

const QUALIFICA = {
  Dipendente: "DIPENDENTE",
  Amministratore: "AMMINISTRATORE",
  Collaboratore: "COLLABORATORE",
};

// ── Utility ──────────────────────────────────────────────────────────────

function colonnaLettere(ref) {
  return ref.match(/^[A-Z]+/)[0];
}

function rigaNumero(ref) {
  return Number(ref.match(/\d+$/)[0]);
}

function indiceColonna(lettere) {
  let n = 0;
  for (const ch of lettere) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function testo(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}

function dataIt(iso) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// Compone una data ISO solo se esiste nel calendario (31/02 -> undefined).
function dataEsistente(anno, mese, giorno) {
  const [y, m, d] = [anno, mese, giorno].map(Number);
  const x = new Date(Date.UTC(y, m - 1, d));
  if (x.getUTCFullYear() !== y || x.getUTCMonth() !== m - 1 || x.getUTCDate() !== d) return undefined;
  return x.toISOString().slice(0, 10);
}

// Limite inferiore delle date, lo stesso della scheda. Serve per i dati
// incollati, che la convalida di Excel non controlla: un "2025" incollato in
// una casella data diventerebbe il 17/07/1905.
const DATA_MINIMA = "1990-01-01";
const SERIALE_MASSIMO = 2958465; // 31/12/9999

// Data dalla cella: numero di serie Excel, oppure testo gg/mm/aaaa
// (incollato), oppure ISO, con o senza ora. Restituisce "YYYY-MM-DD", null
// se vuota, undefined se non interpretabile, inesistente o fuori dai limiti.
function data(v, date1904, massima) {
  if (testo(v) === null) return null;
  let iso;
  if (typeof v === "number") {
    iso = v > 0 && v <= SERIALE_MASSIMO ? serialeAData(v, date1904) : undefined;
  } else {
    const s = String(v).trim();
    let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s+\d{1,2}[:.]\d{2}.*)?$/);
    if (m) iso = dataEsistente(m[3], m[2], m[1]);
    else {
      m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
      iso = m ? dataEsistente(m[1], m[2], m[3]) : undefined;
    }
  }
  return iso && iso >= DATA_MINIMA && iso <= massima ? iso : undefined;
}

// Numero dalla cella: numero, oppure testo all'italiana ("1.234,50",
// "1.200" = milleduecento) o all'inglese ("1,234.50"): con entrambi i
// separatori l'ultimo è quello decimale. null se vuota, undefined se non
// numerico.
export function numero(v) {
  if (testo(v) === null) return null;
  if (typeof v === "number") return v;
  if (typeof v !== "string") return undefined;
  let s = v.replace(/€|euro?/gi, "").replace(/\s/g, "");
  const virgola = s.lastIndexOf(",");
  const punto = s.lastIndexOf(".");
  if (virgola >= 0 && punto >= 0) {
    s = virgola > punto ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (virgola >= 0) {
    s = s.replace(",", ".");
  } else if (/^[+-]?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  }
  const n = s === "" ? NaN : Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function maxData(a, b) {
  return a > b ? a : b;
}

function minData(a, b) {
  return a < b ? a : b;
}

// ── Lettura della scheda ─────────────────────────────────────────────────

// Campi che dicono che una colonna senza targa è comunque un veicolo: gli
// altri (rapporto, uso, accessori…) possono essere copiati a vuoto.
const CAMPI_DEL_VEICOLO = [
  "marca", "modello", "modelloLibero", "nome", "immatricolazione", "dataAtto", "dataConsegna",
  "origAtto", "origConsegna", "dataOrdine", "costoAnnuo",
];

// Riconosce i fogli veicoli (il foglio "Veicoli" ed eventuali copie
// "Veicoli (2)" create dal cliente per più di 15 veicoli) e il foglio ACI.
// Restituisce { annoImposta, veicoli: [...], mappaAci: Map(chiave -> id), errori }.
export function leggiScheda(cartella) {
  const errori = [];
  const fogliVeicoli = cartella.fogli.filter((f) => /^veicoli/i.test(f.nome.trim()));
  const foglioAci = cartella.fogli.find((f) => f.nome.trim().toUpperCase() === "ACI");

  if (fogliVeicoli.length === 0) {
    return {
      annoImposta: null,
      veicoli: [],
      mappaAci: new Map(),
      errori: ["Il file non contiene il foglio \"Veicoli\": non sembra la scheda raccolta dati fringe benefit auto."],
    };
  }

  // Mappa voce del menu -> Id riga ACI (colonne C e G del foglio ACI).
  const mappaAci = new Map();
  if (foglioAci) {
    const perRiga = new Map();
    for (const [ref, v] of foglioAci.celle) {
      const col = colonnaLettere(ref);
      if (col !== "C" && col !== "G") continue;
      const r = rigaNumero(ref);
      if (r === 1) continue;
      const voce = perRiga.get(r) ?? {};
      voce[col] = v;
      perRiga.set(r, voce);
    }
    for (const { C, G } of perRiga.values()) if (C) mappaAci.set(String(C), G ? String(G) : null);
  } else {
    errori.push("Il file non contiene il foglio \"ACI\": i modelli scelti non possono essere collegati alle tabelle ACI.");
  }

  let annoImposta = null;
  const veicoli = [];

  for (const foglio of fogliVeicoli) {
    // Righe: etichetta in colonna B.
    const righe = {};
    let rigaIntestazione = null;
    // Le schede più recenti chiedono le somme addebitate "escluso il
    // carburante": con le precedenti va ricordato di verificarlo.
    let carburanteEscluso = false;
    for (const [ref, v] of foglio.celle) {
      if (colonnaLettere(ref) !== "B" || typeof v !== "string") continue;
      const r = rigaNumero(ref);
      const etichetta = v.trim();
      if (etichetta === "Dato richiesto") rigaIntestazione = r;
      const anno = etichetta.match(/ANNO\s+(\d{4})/i);
      if (anno && annoImposta === null) annoImposta = Number(anno[1]);
      for (const [chiave, prefisso] of ETICHETTE) {
        if (righe[chiave] === undefined && etichetta.startsWith(prefisso)) {
          righe[chiave] = r;
          if (chiave === "sommeAddebitate") carburanteEscluso = /carburante/i.test(etichetta);
          break;
        }
      }
    }
    const mancanti = ETICHETTE.filter(([k]) => righe[k] === undefined).map(([, l]) => l);
    if (rigaIntestazione === null || mancanti.length > 0) {
      errori.push(
        `Foglio "${foglio.nome}": struttura non riconosciuta` +
          (mancanti.length ? ` (righe mancanti: ${mancanti.join(", ")})` : "") +
          ". Usare la scheda originale senza modificarne le righe."
      );
      continue;
    }

    // Colonne veicolo: intestazione "Veicolo N" nella riga "Dato richiesto".
    const colonne = [];
    for (const [ref, v] of foglio.celle) {
      if (rigaNumero(ref) === rigaIntestazione && typeof v === "string" && /^veicolo\s*\d+/i.test(v.trim())) {
        colonne.push({ lettere: colonnaLettere(ref), titolo: v.trim() });
      }
    }
    colonne.sort((a, b) => indiceColonna(a.lettere) - indiceColonna(b.lettere));

    for (const { lettere, titolo } of colonne) {
      const grezzo = {};
      for (const [chiave] of ETICHETTE) grezzo[chiave] = foglio.celle.get(`${lettere}${righe[chiave]}`) ?? null;
      // Colonna non usata: né targa né altri dati del veicolo. Se manca solo
      // la targa il veicolo si legge lo stesso e risulta da completare.
      if (testo(grezzo.targa) === null && CAMPI_DEL_VEICOLO.every((k) => testo(grezzo[k]) === null)) continue;
      veicoli.push({ foglio: foglio.nome, colonna: lettere, titolo, grezzo, carburanteEscluso, date1904: cartella.date1904 });
    }
  }

  return {
    annoImposta: annoImposta ?? 2026,
    veicoli,
    mappaAci,
    errori,
    date1904: cartella.date1904,
  };
}

// ── Classificazione e input del motore ───────────────────────────────────

// Prepara un veicolo per il calcolo. Restituisce:
// {
//   esito: "CALCOLABILE" | "INCOMPLETO" | "ERRORE" | "SOLO_AZIENDALE" | "VALORE_NORMALE" | "FUORI_PERIODO",
//   dati: valori letti e normalizzati (per la tabella e l'esportazione),
//   input: input per computeFringeBenefit (solo se CALCOLABILE),
//   mancanti: [chiavi dei campi obbligatori assenti],
//   nonValidi: [chiavi dei campi con un valore non utilizzabile],
//   errori: [incoerenze tra i dati, da correggere],
//   avvisi: [testi],
//   rigaAci: riga del dataset ACI dell'app, se il modello è in elenco,
//   fuoriElenco: true se il modello non è nelle tabelle ACI,
// }
//
// opzioni.righeAciPerId: Map(id -> riga di data/aci-2026.json)
// opzioni.costoKmManuale: costo al km inserito dal professionista per un
//   modello fuori elenco (numero > 0), facoltativo.
export function preparaVeicolo(veicolo, scheda, opzioni) {
  const g = veicolo.grezzo;
  const anno = scheda.annoImposta;
  const d1904 = scheda.date1904;
  const avvisi = [];
  const mancanti = [];
  const nonValidi = [];
  const errori = [];

  const T = (k) => testo(g[k]);
  // Una restituzione può essere indicata anche oltre l'anno (scadenza del
  // contratto): il veicolo risulta assegnato fino a fine anno.
  const D = (k) => {
    const v = data(g[k], d1904, k === "dataRestituzione" ? "2099-12-31" : `${anno + 1}-12-31`);
    if (v === undefined) nonValidi.push(k);
    return v ?? null;
  };
  // Importi, km ed emissioni: mai negativi.
  const N = (k) => {
    const v = numero(g[k]);
    if (v === undefined || v < 0) {
      nonValidi.push(k);
      return null;
    }
    return v;
  };
  const richiesto = (k, v) => {
    if (v === null && !nonValidi.includes(k)) mancanti.push(k);
    return v;
  };

  const dati = {
    targa: T("targa"),
    categoria: T("categoria"),
    marca: T("marca"),
    modello: T("modello"),
    modelloLibero: T("modelloLibero"),
    nome: T("nome"),
    rapporto: T("rapporto"),
    uso: T("uso"),
  };

  richiesto("targa", dati.targa);
  richiesto("categoria", dati.categoria);
  richiesto("marca", dati.marca);
  richiesto("modello", dati.modello);
  richiesto("nome", dati.nome);
  richiesto("uso", dati.uso);

  const risultato = (esito, extra = {}) => ({
    esito,
    dati,
    input: null,
    mancanti: [...new Set(mancanti)],
    nonValidi: [...new Set(nonValidi)],
    errori,
    avvisi,
    rigaAci: null,
    fuoriElenco: false,
    ...extra,
  });

  // Restituzione prima della consegna: quasi sempre l'anno sbagliato. Senza
  // questo controllo l'auto risulterebbe non assegnata nell'anno.
  const controllaRestituzione = () => {
    if (dati.dataConsegna && dati.dataRestituzione && dati.dataRestituzione < dati.dataConsegna) {
      errori.push(
        `data di restituzione (${dataIt(dati.dataRestituzione)}) anteriore alla data di consegna ` +
          `(${dataIt(dati.dataConsegna)}): verificare l'anno.`
      );
    }
  };

  // Uso esclusivamente aziendale: nessun fringe benefit se documentato.
  if (dati.uso === "Solo aziendale") {
    const documentato = T("usoDocumentato");
    dati.usoDocumentato = documentato;
    if (documentato === "No") {
      avvisi.push("Uso dichiarato solo aziendale ma NON documentato: verificare con il cliente prima di escludere il fringe benefit.");
    } else if (documentato === null) {
      mancanti.push("usoDocumentato");
    }
    return risultato("SOLO_AZIENDALE");
  }

  // Valore normale: autocarri, altre categorie, uso solo privato.
  const valoreNormale =
    dati.uso === "Solo privato" || CATEGORIE_VALORE_NORMALE.includes(dati.categoria);
  if (valoreNormale) {
    dati.dataConsegna = richiesto("dataConsegna", D("dataConsegna"));
    dati.dataRestituzione = D("dataRestituzione");
    dati.costoAnnuo = richiesto("costoAnnuo", N("costoAnnuo"));
    dati.carburante = richiesto("carburante", N("carburante"));
    dati.assicurazione = richiesto("assicurazione", N("assicurazione"));
    if (dati.uso !== "Solo privato") {
      dati.kmTotali = richiesto("kmTotali", N("kmTotali"));
      dati.kmLavoro = richiesto("kmLavoro", N("kmLavoro"));
    }
    dati.sommeAddebitate = N("sommeAddebitate");
    dati.figli = T("figli");
    controllaRestituzione();
    return risultato("VALORE_NORMALE");
  }

  if (dati.categoria !== null && !CATEGORIE_FORFAIT.includes(dati.categoria)) {
    nonValidi.push("categoria");
  }

  // ── Valore base: voce ACI o modello fuori elenco ──
  let rigaAci = null;
  let fuoriElenco = false;
  let alimentazione = null;
  if (dati.modello === VOCE_NON_PRESENTE) {
    fuoriElenco = true;
    richiesto("modelloLibero", dati.modelloLibero);
    if (opzioni.costoKmManuale > 0) {
      dati.costoKm = opzioni.costoKmManuale;
    } else {
      mancanti.push("costoKmManuale");
    }
  } else if (dati.modello !== null && dati.marca !== null) {
    const chiave = `${dati.marca}|${dati.modello}`;
    const id = scheda.mappaAci.get(chiave);
    rigaAci = id ? opzioni.righeAciPerId.get(id) ?? null : null;
    if (!rigaAci) {
      nonValidi.push("modello");
      avvisi.push(
        "Modello non riconosciuto nelle tabelle ACI dell'app (marca cambiata dopo la scelta del modello, oppure voce modificata a mano): riselezionarlo nella scheda."
      );
    } else {
      dati.costoKm = rigaAci.costoKm;
      dati.inProduzione = rigaAci.inProduzione;
      if (rigaAci.alimentazioneCerta) alimentazione = rigaAci.alimentazione;
    }
  }

  // Alimentazione: dalla riga ACI quando certa, altrimenti dalla scheda.
  const alimScheda = T("alimentazione");
  dati.alimentazioneScheda = alimScheda;
  if (alimentazione === null) {
    if (alimScheda === null) {
      if (fuoriElenco || rigaAci) mancanti.push("alimentazione");
    } else if (ALIMENTAZIONE_SCHEDA[alimScheda]) {
      alimentazione = ALIMENTAZIONE_SCHEDA[alimScheda];
    } else {
      nonValidi.push("alimentazione");
    }
  }
  dati.alimentazione = alimentazione;
  if (fuoriElenco) {
    dati.cilindrata = N("cilindrata");
    dati.potenza = N("potenza");
  }

  // ── Date ──
  dati.immatricolazione = richiesto("immatricolazione", D("immatricolazione"));
  const tipoScheda = T("tipoAssegnazione");
  const tipoAtto = tipoScheda === null ? null : TIPO_ATTO[tipoScheda] ?? undefined;
  if (tipoAtto === undefined) nonValidi.push("tipoAssegnazione");
  else richiesto("tipoAssegnazione", tipoAtto);
  dati.tipoAssegnazione = tipoScheda;
  dati.dataAtto = richiesto("dataAtto", D("dataAtto"));
  dati.dataConsegna = richiesto("dataConsegna", D("dataConsegna"));
  dati.dataRestituzione = D("dataRestituzione");
  controllaRestituzione();
  const conOriginario = tipoAtto === "PROROGA" || tipoAtto === "RIASSEGNAZIONE";
  if (conOriginario) {
    dati.origAtto = richiesto("origAtto", D("origAtto"));
    dati.origConsegna = richiesto("origConsegna", D("origConsegna"));
  }
  dati.dataOrdine = D("dataOrdine");

  // La data dell'ordine serve solo se la consegna rilevante (quella della
  // prima concessione, per proroga e riassegnazione) cade nel 2025: senza,
  // il motore sceglierebbe in silenzio il regime "alimentazione".
  const consegnaRilevante = conOriginario ? dati.origConsegna : dati.dataConsegna;
  if (consegnaRilevante && consegnaRilevante.startsWith("2025-") && dati.dataOrdine === null) {
    mancanti.push("dataOrdine");
  }

  // ── Emissioni e accessori ──
  dati.co2 = N("co2");
  // La scheda non chiede le emissioni per le auto elettriche (sono zero),
  // mentre il motore le richiede quando ricade nel regime CO2.
  if (dati.co2 === null && alimentazione === "BEV" && !nonValidi.includes("co2")) {
    dati.co2 = 0;
    dati.co2Assunta = true;
  }
  // Zero è possibile solo per le elettriche: per le altre auto è un dato non
  // compilato e va chiesto, altrimenti si applicherebbe la fascia più bassa.
  if (dati.co2 === 0 && alimentazione !== null && alimentazione !== "BEV") {
    dati.co2 = null;
    dati.co2Zero = true;
  }
  const accScheda = T("accessori");
  const accessoriNonAci = accScheda === null ? null : ACCESSORI[accScheda] ?? undefined;
  if (accessoriNonAci === undefined) nonValidi.push("accessori");
  else richiesto("accessori", accessoriNonAci);
  dati.accessori = accScheda;
  dati.accessoriDescrizione = T("accessoriDescrizione");
  if (accessoriNonAci === "ACQUISTATI_DALL_AZIENDA" && dati.accessoriDescrizione === null) {
    avvisi.push("Accessori pagati dall'azienda senza descrizione: chiedere il dettaglio al cliente.");
  }

  // ── Importi: se mancano si calcola comunque, con avviso ben visibile ──
  // "Figli a carico" è facoltativo: la pagina indica comunque se il valore
  // supera sia la soglia di 1.000 € sia quella di 2.000 €.
  dati.sommeAddebitate = N("sommeAddebitate");
  dati.figli = T("figli");
  if (dati.sommeAddebitate === null && !nonValidi.includes("sommeAddebitate")) {
    avvisi.push("Somme addebitate al dipendente non indicate nella scheda: considerate pari a 0.");
  }
  if (dati.sommeAddebitate > 0 && !veicolo.carburanteEscluso) {
    avvisi.push(
      "Somme addebitate al dipendente da verificare: non devono comprendere il carburante, che non riduce il fringe benefit."
    );
  }
  const qualifica = QUALIFICA[dati.rapporto];
  if (!qualifica) avvisi.push("Rapporto con l'azienda non indicato: considerato \"Dipendente\".");

  // ── Periodo d'imposta ──
  if (mancanti.length > 0 || nonValidi.length > 0) {
    return risultato("INCOMPLETO", { rigaAci, fuoriElenco });
  }
  if (errori.length > 0) return risultato("ERRORE", { rigaAci, fuoriElenco });
  const inizioAnno = `${anno}-01-01`;
  const fineAnno = `${anno}-12-31`;
  if (dati.dataConsegna > fineAnno || (dati.dataRestituzione && dati.dataRestituzione < inizioAnno)) {
    // La scheda chiede solo i veicoli assegnati nell'anno: una data fuori
    // dall'anno è spesso un anno sbagliato, quindi va confermata.
    const perche = dati.dataConsegna > fineAnno
      ? `consegna il ${dataIt(dati.dataConsegna)}`
      : `restituzione il ${dataIt(dati.dataRestituzione)}`;
    avvisi.push(`Il veicolo non risulta assegnato nel ${anno} (${perche}): nessun fringe benefit per l'anno. Verificare che la data sia giusta.`);
    return risultato("FUORI_PERIODO", { rigaAci, fuoriElenco });
  }
  const inizio = maxData(dati.dataConsegna, inizioAnno);
  const fine = dati.dataRestituzione ? minData(dati.dataRestituzione, fineAnno) : fineAnno;
  dati.periodoInizio = inizio;
  dati.periodoFine = fine;

  const input = {
    fonteValoreBase: fuoriElenco ? "COSTO_KM_MANUALE" : "ACI",
    aciRowId: rigaAci ? rigaAci.id : null,
    costoKm: dati.costoKm,
    valoreConvenzionaleAnnuo: null,
    notaFonteValore: fuoriElenco
      ? `Modello non presente nelle tabelle ACI (dalla scheda del cliente: ${dati.modelloLibero}). Costo al km del veicolo di riferimento inserito dal professionista`
      : null,
    alimentazione,
    co2: dati.co2,
    dataPrimaImmatricolazione: dati.immatricolazione,
    tipoAtto,
    dataOrdineDatore: conOriginario ? null : dati.dataOrdine,
    dataStipulaContratto: dati.dataAtto,
    dataConsegnaAlDipendente: dati.dataConsegna,
    contrattoOriginario: conOriginario
      ? {
          dataOrdineDatore: dati.dataOrdine,
          dataStipulaContratto: dati.origAtto,
          dataConsegnaAlDipendente: dati.origConsegna,
        }
      : null,
    annoImposta: anno,
    dataInizioPeriodo: inizio,
    dataFinePeriodo: fine,
    accessoriNonAci,
    sommeTrattenute: dati.sommeAddebitate ?? 0,
    // Gli altri benefit del dipendente non si raccolgono più nella scheda:
    // la soglia si verifica con i dati del cedolino (vedi verificaSoglie).
    altriFringeBenefitAnno: 0,
    figliFiscalmenteACarico: dati.figli === "Sì",
    qualifica: qualifica ?? "DIPENDENTE",
    usoEsclusivamenteAziendale: false,
  };

  return risultato("CALCOLABILE", { input, rigaAci, fuoriElenco });
}

// Confronto del valore del veicolo con le due soglie di esenzione dell'anno
// (1.000 € e, con figli fiscalmente a carico, 2.000 €). Si superano quando
// il valore è maggiore della soglia, come nel motore.
export function verificaSoglie(valore, annoImposta) {
  const soglie = SOGLIE_ESENZIONE[annoImposta];
  if (!soglie || valore === null || valore === undefined) return null;
  return {
    base: soglie.base,
    conFigli: soglie.conFigli,
    superaBase: valore > soglie.base,
    superaConFigli: valore > soglie.conFigli,
  };
}

// ── Nomi degli assegnatari ───────────────────────────────────────────────

// Nome come scritto, a meno di maiuscole e spazi.
function nomeSemplice(nome) {
  return (testo(nome) ?? "").toLowerCase().replace(/\s+/g, " ");
}

// Particelle dei cognomi, unite alla parola che segue: "De Luca" = "Deluca",
// "D'Angelo" = "D Angelo" = "Dangelo".
const PARTICELLE = new Set([
  "d", "de", "dei", "del", "dell", "della", "delle", "degli", "di", "da", "dal", "dall", "dalla", "dalle",
  "la", "le", "li", "lo", "mc", "o",
]);

// Chiave con cui si riconosce la stessa persona: ignora maiuscole, accenti,
// apostrofi e ordine di nome e cognome ("Rossi Mario" = "Mario Rossi",
// "Niccolò" = "NICCOLO'").
export function chiaveNome(nome) {
  const parole = nomeSemplice(nome)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’‘`´]/g, (_, i, tutto) => (/^[a-z]/.test(tutto.slice(i + 1)) ? " " : ""))
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  const unite = [];
  let particella = "";
  for (const p of parole) {
    if (PARTICELLE.has(p)) particella += p;
    else {
      unite.push(particella + p);
      particella = "";
    }
  }
  if (particella) unite.push(particella);
  return unite.sort().join(" ");
}

// Chiave della persona per i totali. separati: Set di chiaveNome che lo
// studio ha indicato come persone diverse, da distinguere come scritte.
export function chiavePersona(nome, separati = null) {
  const k = chiaveNome(nome);
  return k && separati?.has(k) ? `=${nomeSemplice(nome)}` : k;
}

// Totali per assegnatario: la soglia di esenzione si verifica sul totale
// dei benefit della persona, non sul singolo veicolo (es. auto in
// preassegnazione e auto definitiva). Per i casi dubbi usa le letture
// scelte (vedi letturaScelta in casi-dubbi.js).
// Restituisce Map(chiavePersona -> { nome, indici, veicoli, totale,
//   calcolati, daCompletare, soglie }), solo per le persone con almeno un
// veicolo calcolato.
export function totaliPerAssegnatario(esiti, annoImposta, scelte, separati = null) {
  const gruppi = new Map();
  for (const e of esiti) {
    const k = chiavePersona(e.veicolo.grezzo.nome, separati);
    if (!k) continue;
    if (!gruppi.has(k)) {
      gruppi.set(k, { nome: testo(e.veicolo.grezzo.nome), indici: [], veicoli: 0, totale: 0, calcolati: 0, daCompletare: 0 });
    }
    const g = gruppi.get(k);
    g.indici.push(e.indice);
    g.veicoli += 1;
    if (e.stato === "CALCOLATO") {
      g.calcolati += 1;
      g.totale += risultatoUsato(e, scelte).fringeBenefitPeriodo;
    } else if (["INCOMPLETO", "ERRORE", "VALORE_NORMALE"].includes(e.stato)) {
      g.daCompletare += 1;
    }
  }
  for (const [k, g] of gruppi) {
    if (g.calcolati === 0) {
      gruppi.delete(k);
      continue;
    }
    g.totale = Math.round(g.totale * 100) / 100;
    g.soglie = verificaSoglie(g.totale, annoImposta);
  }
  return gruppi;
}

// Risultato del veicolo da usare in tabella, totali e soglie: per i casi
// dubbi quello della lettura scelta.
export function risultatoUsato(esito, scelte) {
  if (!esito.calcolo) return esito.risultato;
  return risultatoScelto(esito.calcolo, scelte);
}

// Persone presenti su più colonne: la soglia di esenzione si verifica sul
// totale dei benefit della persona, non sul singolo veicolo.
export function assegnatariRipetuti(veicoli, separati = null) {
  const conteggio = new Map();
  for (const v of veicoli) {
    const k = chiavePersona(v.grezzo.nome, separati);
    if (k) conteggio.set(k, (conteggio.get(k) ?? 0) + 1);
  }
  return new Set([...conteggio].filter(([, n]) => n > 1).map(([k]) => k));
}

// ── Controlli tra veicoli diversi ────────────────────────────────────────

function normalizzaTarga(targa) {
  return String(targa ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// Targhe di una scheda, per riconoscere una nuova versione dello stesso file.
export function targheScheda(scheda) {
  return new Set(scheda.veicoli.map((v) => normalizzaTarga(v.grezzo.targa)).filter(Boolean));
}

// Confronta due schede con lo stesso nome di file. "SOSTITUISCE" se la nuova
// è una versione aggiornata della vecchia (almeno metà delle targhe in
// comune, oppure la vecchia era vuota), altrimenti "DIVERSA".
export function confrontaSchede(vecchia, nuova) {
  if (vecchia.veicoli.length === 0) return "SOSTITUISCE";
  const a = targheScheda(vecchia);
  const b = targheScheda(nuova);
  const comuni = [...a].filter((t) => b.has(t)).length;
  return comuni > 0 && comuni * 2 >= Math.min(a.size, b.size) ? "SOSTITUISCE" : "DIVERSA";
}

function giorniTra(dal, al) {
  const utc = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d) / 86400000;
  };
  return utc(al) - utc(dal) + 1;
}

function giornoPrima(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

// Controlli che richiedono tutti i veicoli caricati:
// - targhe: targhe presenti su più colonne, con i giorni in comune. Un solo
//   giorno è normale (riconsegna e consegna nella stessa data);
// - nomiUniti: persone scritte in modo diverso e riconosciute come una sola;
// - proroghe: proroghe allo stesso dipendente con consegna nel corso
//   dell'anno. Se è stata scritta la data del rinnovo i giorni precedenti
//   (dal, al) non sono contati. Nessun dubbio se quei giorni sono già in
//   un'altra colonna della stessa persona con la stessa auto.
// Restituisce
// { targhe: [{ targa, indici, verificabile, sovrapposizioni: [{ a, b, dal, al, giorni, stessaPersona }] }],
//   nomiUniti: [{ chiave, varianti, indici, separati }],
//   proroghe: [{ indice, consegna, dal, al }] }
export function controlliIncrociati(esiti, annoImposta, separati = null) {
  const inizioAnno = `${annoImposta}-01-01`;
  const fineAnno = `${annoImposta}-12-31`;
  const periodo = (e) => {
    const { dataConsegna, dataRestituzione } = e.prep.dati;
    if (!dataConsegna || e.prep.errori.length > 0 || e.prep.nonValidi.includes("dataRestituzione")) return null;
    return { dal: maxData(dataConsegna, inizioAnno), al: minData(dataRestituzione ?? fineAnno, fineAnno) };
  };
  const stessaPersona = (x, y) =>
    chiavePersona(x.veicolo.grezzo.nome, separati) === chiavePersona(y.veicolo.grezzo.nome, separati);

  const perTarga = new Map();
  const perNome = new Map();
  for (const e of esiti) {
    const targa = normalizzaTarga(e.veicolo.grezzo.targa);
    if (targa) perTarga.set(targa, [...(perTarga.get(targa) ?? []), e]);
    const nome = chiaveNome(e.veicolo.grezzo.nome);
    if (nome) perNome.set(nome, [...(perNome.get(nome) ?? []), e]);
  }

  const targhe = [];
  for (const [targa, lista] of perTarga) {
    if (lista.length < 2) continue;
    const sovrapposizioni = [];
    let verificabile = true;
    for (let i = 0; i < lista.length; i++) {
      const p = periodo(lista[i]);
      if (!p) {
        if (lista[i].stato !== "SOLO_AZIENDALE") verificabile = false;
        continue;
      }
      for (let j = i + 1; j < lista.length; j++) {
        const q = periodo(lista[j]);
        if (!q) continue;
        const dal = maxData(p.dal, q.dal);
        const al = minData(p.al, q.al);
        const giorni = dal <= al ? giorniTra(dal, al) : 0;
        if (giorni > 1) {
          sovrapposizioni.push({
            a: lista[i].indice,
            b: lista[j].indice,
            dal,
            al,
            giorni,
            stessaPersona: stessaPersona(lista[i], lista[j]),
          });
        }
      }
    }
    targhe.push({ targa, indici: lista.map((e) => e.indice), verificabile, sovrapposizioni });
  }

  const nomiUniti = [];
  for (const [chiave, lista] of perNome) {
    const varianti = new Map();
    for (const e of lista) {
      const semplice = nomeSemplice(e.veicolo.grezzo.nome);
      if (!varianti.has(semplice)) varianti.set(semplice, testo(e.veicolo.grezzo.nome));
    }
    if (varianti.size > 1) {
      nomiUniti.push({
        chiave,
        varianti: [...varianti.values()],
        indici: lista.map((e) => e.indice),
        separati: separati?.has(chiave) ?? false,
      });
    }
  }

  const proroghe = [];
  for (const e of esiti) {
    const { tipoAssegnazione, dataConsegna: consegna, origConsegna } = e.prep.dati;
    if (TIPO_ATTO[tipoAssegnazione] !== "PROROGA" || !consegna || consegna <= inizioAnno) continue;
    if (origConsegna && origConsegna >= consegna) continue;
    const giaContati = (perTarga.get(normalizzaTarga(e.veicolo.grezzo.targa)) ?? []).some((x) => {
      const p = x !== e && stessaPersona(x, e) ? periodo(x) : null;
      return p && p.dal <= p.al && p.dal < consegna;
    });
    if (giaContati) continue;
    proroghe.push({
      indice: e.indice,
      consegna,
      dal: maxData(origConsegna ?? inizioAnno, inizioAnno),
      al: minData(giornoPrima(consegna), fineAnno),
    });
  }
  return { targhe, nomiUniti, proroghe };
}

function testoProroga({ consegna, dal, al }) {
  return (
    `con consegna il ${dataIt(consegna)} i giorni dal ${dataIt(dal)} al ${dataIt(al)} non sono contati. ` +
    "Se il dipendente aveva già l'auto va scritta la data in cui l'ha ricevuta, non quella del rinnovo."
  );
}

// Riporta sui singoli veicoli l'esito dei controlli tra veicoli: avvisi nel
// dettaglio e nelle note, giorni in comune e proroghe per il report.
export function applicaControlliIncrociati(esiti, incroci) {
  const perIndice = new Map(esiti.map((e) => [e.indice, e]));
  for (const e of esiti) {
    e.sovrapposizioni = [];
    e.proroga = null;
  }
  for (const p of incroci.proroghe) {
    const e = perIndice.get(p.indice);
    e.proroga = p;
    e.avvisi.push(`Proroga da verificare: ${testoProroga(p)}`);
  }
  for (const { sovrapposizioni } of incroci.targhe) {
    for (const s of sovrapposizioni) {
      for (const [mio, altro] of [[s.a, s.b], [s.b, s.a]]) {
        const e = perIndice.get(mio);
        const altroNome = testo(perIndice.get(altro).veicolo.grezzo.nome) ?? "un altro assegnatario";
        e.sovrapposizioni.push({ ...s, altroNome });
        const quando = `dal ${dataIt(s.dal)} al ${dataIt(s.al)} (${s.giorni} giorni)`;
        e.avvisi.push(
          s.stessaPersona
            ? `Probabile doppione: la stessa auto compare più volte per lo stesso dipendente, ${quando}.`
            : `Stessa targa assegnata anche a ${altroNome} ${quando}: quei giorni sono contati per entrambi, correggere le date.`
        );
      }
    }
  }
  for (const n of incroci.nomiUniti) {
    for (const i of n.indici) {
      perIndice.get(i).avvisi.push(
        n.separati
          ? `Nome scritto in modi diversi (${n.varianti.join(", ")}): tenuti separati come persone diverse.`
          : `Nome scritto in modi diversi (${n.varianti.join(", ")}): veicoli sommati come stessa persona, verificare che lo sia.`
      );
    }
  }
}

// Emissioni CO2 impossibili per il tipo di auto (punto V.7 copiato male):
// nessuna auto termica o ibrida non ricaricabile scende a 60 g/km, soglia
// sotto la quale il regime CO2 applica la percentuale più bassa. Moto e
// scooter invece possono. Restituisce il testo dell'avviso, o null.
const CO2_MINIMA_NON_RICARICABILI = 60;
const CATEGORIA_MOTO = "Motociclo o ciclomotore";

export function co2DaVerificare(alimentazione, co2, moto = false) {
  if (co2 === null || co2 === undefined) return null;
  if (alimentazione === "BEV") {
    return co2 > 0
      ? `Emissioni CO2 da verificare: ${co2} g/km su un'auto elettrica, che non ne ha. Controllare anche il modello scelto.`
      : null;
  }
  if (!moto && ["ICE", "HEV_MHEV"].includes(alimentazione) && co2 <= CO2_MINIMA_NON_RICARICABILI) {
    const tipo = alimentazione === "ICE" ? "a benzina, diesel o gas" : "ibrida non ricaricabile";
    return `Emissioni CO2 da verificare: ${co2} g/km è troppo basso per un'auto ${tipo}. Controllare il campo V.7 del libretto.`;
  }
  return null;
}

// Valuta un veicolo della scheda: prepara l'input e, quando possibile,
// chiama il motore così com'è. Unico punto usato sia dalla pagina sia dai
// test. Restituisce
// { indice, veicolo, prep, stato, risultato, avvisi, errori }
// stato: "CALCOLATO" | "INCOMPLETO" | "ERRORE" | "SOLO_AZIENDALE" |
//        "VALORE_NORMALE" | "FUORI_PERIODO".
export function valutaVeicolo(veicolo, indice, scheda, opzioni) {
  let prep = preparaVeicolo(veicolo, scheda, opzioni);
  const avvisi = [...prep.avvisi];
  if (opzioni.ripetuti?.has(chiavePersona(veicolo.grezzo.nome, opzioni.separati))) {
    avvisi.push(
      "Lo stesso assegnatario compare più volte nelle schede caricate (anche in file diversi): le soglie di esenzione sono verificate sul totale dei suoi veicoli (tabella «Dipendenti con più veicoli»)."
    );
  }
  const esito = { indice, veicolo, prep, stato: prep.esito, risultato: null, avvisi, errori: [...prep.errori] };
  if (prep.esito !== "CALCOLABILE") return esito;

  const calcolo = calcolaConCasiDubbi(prep.input);
  const r = calcolo.risultato;
  if (r.errors.length > 0) {
    if (r.regime === "B" && r.errors.some((e) => e.startsWith("CO2 mancante"))) {
      prep = { ...prep, mancanti: [...prep.mancanti, "co2"] };
      return { ...esito, prep, stato: "INCOMPLETO" };
    }
    return { ...esito, stato: "ERRORE", errori: r.errors.map(messaggioLeggibile) };
  }
  if (r.regime === "B" && prep.dati.co2Assunta) {
    avvisi.push("Auto elettrica nel regime CO2: emissioni considerate pari a 0 g/km.");
  }
  const letture = (calcolo.casoDubbio ?? calcolo.stessoImporto)?.letture ?? [];
  if (r.regime === "B" || letture.some((l) => l.risultato.regime === "B")) {
    const dubbiaCo2 = co2DaVerificare(prep.dati.alimentazione, prep.dati.co2, prep.dati.categoria === CATEGORIA_MOTO);
    if (dubbiaCo2) avvisi.push(dubbiaCo2);
  }
  if (letture.some((l) => !l.calcolabile)) {
    avvisi.push("Emissioni CO2 mancanti: servono per calcolare tutte le letture del caso dubbio (libretto, campo V.7).");
  }
  // Nei casi dubbi la spiegazione e le letture si mostrano a parte, e se
  // l'importo non cambia basta una riga: qui si tolgono gli avvisi del motore
  // che le ripeterebbero.
  for (const w of r.warnings) {
    if (letture.length > 0 && w.startsWith("Caso dubbio")) continue;
    avvisi.push(messaggioLeggibile(w));
  }
  // Questi due controlli dipendono dal regime: valgono anche se servono solo
  // a una delle letture, che lo studio può scegliere per i totali.
  for (const inizio of [AVVISO_ACCESSORI_DIPENDENTE, AVVISO_SOMME_REGIME_CO2]) {
    if (avvisi.some((a) => a.startsWith(inizio))) continue;
    const altra = letture.flatMap((l) => l.risultato.warnings).find((w) => w.startsWith(inizio));
    if (altra) avvisi.push(messaggioLeggibile(altra));
  }
  return { ...esito, stato: "CALCOLATO", risultato: r, calcolo };
}

// Rende leggibili i messaggi del motore, che usano i nomi tecnici dei campi.
const NOMI_TECNICI = [
  ["contrattoOriginario.dataStipulaContratto", "data dell'atto della prima concessione"],
  ["contrattoOriginario.dataConsegnaAlDipendente", "data di consegna della prima concessione"],
  ["dataConsegnaAlDipendente", "data di consegna"],
  ["dataPrimaImmatricolazione", "data di prima immatricolazione"],
  ["dataStipulaContratto", "data dell'atto di assegnazione"],
  ["dataOrdineDatore", "data dell'ordine"],
  ["dataInizioPeriodo", "inizio del periodo"],
  ["dataFinePeriodo", "fine del periodo"],
  ["sommeTrattenute", "somme trattenute al dipendente"],
  ["altriFringeBenefitAnno", "altri fringe benefit nell'anno"],
  ["co2 non valida", "CO2 non valida"],
];

export function messaggioLeggibile(testoMotore) {
  let s = testoMotore;
  for (const [tecnico, leggibile] of NOMI_TECNICI) s = s.split(tecnico).join(leggibile);
  return s.replace(/(\d{4})-(\d{2})-(\d{2})/g, "$3/$2/$1");
}

// ── Report dei veicoli da completare ─────────────────────────────────────

// Avvisi di veicoli calcolati con un'ipotesi che il cliente deve
// confermare: inizio del testo dell'avviso -> voce del report.
const DA_CONFERMARE = [
  [
    "Accessori pagati dall'azienda senza descrizione",
    "Accessori pagati dall'azienda: manca la descrizione (serve per la maggiorazione del 5%)",
  ],
  [
    "Somme addebitate al dipendente non indicate",
    "Somme addebitate al dipendente non indicate: considerate pari a 0, da confermare",
  ],
  [
    "Rapporto con l'azienda non indicato",
    "Rapporto con l'azienda non indicato: considerato «Dipendente», da confermare",
  ],
  [
    "Somme addebitate al dipendente da verificare",
    "Somme addebitate al dipendente: confermare che non comprendano il carburante",
  ],
  [
    AVVISO_ACCESSORI_DIPENDENTE,
    "Accessori pagati dal dipendente: confermare che la fattura del fornitore sia intestata a lui. Se li ha pagati con trattenute in busta o al noleggiatore, scegliere «Sì, pagati dall'azienda»",
  ],
  [
    AVVISO_SOMME_REGIME_CO2,
    "Somme addebitate al dipendente: indicare se comprendono optional o accessori e per quale importo",
  ],
  [
    "Emissioni CO2 mancanti",
    "Manca: Emissioni CO2, libretto campo V.7 (serve per calcolare entrambi i valori del caso dubbio)",
  ],
];

const CAMPI_DATA = new Set([
  "immatricolazione", "dataAtto", "dataConsegna", "dataRestituzione", "origAtto", "origConsegna", "dataOrdine",
]);

// Valore non valido come lo vede il cliente nella scheda: le date sono
// memorizzate come numeri di serie.
export function valoreScritto(veicolo, campo) {
  const v = veicolo.grezzo[campo];
  if (CAMPI_DATA.has(campo) && typeof v === "number" && v > 0 && v <= SERIALE_MASSIMO) {
    return dataIt(serialeAData(v, veicolo.date1904));
  }
  return (typeof v === "number" ? String(v).replace(".", ",") : String(v ?? "").trim()).slice(0, 40);
}

// Cosa manca o va corretto per un veicolo, e chi deve intervenire
// (il cliente nella scheda, oppure lo studio). Restituisce null se il
// veicolo non ha niente da sistemare. I casi dubbi non sono qui: sono una
// scelta dello studio, non un dato mancante.
// { situazione, voci: [{ testo, chi: "Cliente" | "Studio" }], chi }
export function problemiVeicolo(e) {
  const voci = [];
  const cliente = (testo) => voci.push({ testo, chi: "Cliente" });
  const studio = (testo) => voci.push({ testo, chi: "Studio" });
  const { mancanti = [], nonValidi = [], dati } = e.prep;

  for (const k of mancanti) {
    if (k === "costoKmManuale") continue;
    cliente(`Manca: ${NOMI_CAMPI[k] ?? k}${k === "co2" && dati.co2Zero ? " (nella scheda è scritto 0)" : ""}`);
  }
  for (const k of nonValidi) {
    cliente(
      k === "modello"
        ? "Modello e versione: voce non riconosciuta, riselezionarla dal menu della scheda"
        : `Valore non valido: ${NOMI_CAMPI[k] ?? k} (nella scheda: «${valoreScritto(e.veicolo, k)}»)`
    );
  }
  for (const x of e.errori) cliente(`Da correggere: ${x}`);
  if (mancanti.includes("costoKmManuale")) {
    studio("Modello non presente nelle tabelle ACI: indicare nel sito il costo al km del modello più simile");
  }
  if (e.stato === "VALORE_NORMALE") {
    studio(
      dati.uso === "Solo privato"
        ? "Auto in uso solo privato: valore normale da calcolare a parte"
        : "Veicolo escluso dal forfait ACI (autocarro o altra categoria): valore normale da calcolare a parte"
    );
  }
  if (e.stato === "FUORI_PERIODO") {
    const date = [
      `consegna ${dataIt(dati.dataConsegna)}`,
      dati.dataRestituzione ? `restituzione ${dataIt(dati.dataRestituzione)}` : "",
    ].filter(Boolean).join(", ");
    cliente(`Con queste date l'auto non risulta assegnata nell'anno (${date}): confermare che l'anno sia giusto`);
  }
  if (e.stato === "SOLO_AZIENDALE" && dati.usoDocumentato === "No") {
    cliente("Uso solo aziendale dichiarato ma non documentato: senza documentazione il fringe benefit va calcolato");
  }
  for (const [inizio, testoVoce] of DA_CONFERMARE) {
    if (e.avvisi.some((a) => a.startsWith(inizio))) cliente(testoVoce);
  }
  for (const a of e.avvisi) if (a.startsWith("Emissioni CO2 da verificare")) cliente(a);
  if (e.proroga) cliente(`Proroga: ${testoProroga(e.proroga)}`);
  for (const s of e.sovrapposizioni ?? []) {
    const quando = `dal ${dataIt(s.dal)} al ${dataIt(s.al)}, ${s.giorni} giorni`;
    if (s.stessaPersona) studio(`Probabile doppione: stessa auto e stesso dipendente su più colonne (${quando})`);
    else cliente(`Stessa targa assegnata anche a ${s.altroNome} negli stessi giorni (${quando}): correggere consegna o restituzione`);
  }
  if (voci.length === 0) return null;

  let situazione;
  if (e.stato === "ERRORE") situazione = "Dati da correggere";
  else if (e.stato === "VALORE_NORMALE") situazione = "Valore normale: calcolo a parte";
  else if (e.stato === "SOLO_AZIENDALE") situazione = "Uso solo aziendale da documentare";
  else if (e.stato === "FUORI_PERIODO") situazione = "Non assegnato nell'anno: date da confermare";
  else if (e.stato === "CALCOLATO") situazione = "Calcolato, con dati da confermare";
  else if (e.prep.fuoriElenco && mancanti.length === 1 && mancanti[0] === "costoKmManuale" && nonValidi.length === 0) {
    situazione = "Modello fuori elenco ACI";
  } else {
    const senzaCosto = mancanti.filter((k) => k !== "costoKmManuale");
    situazione = !nonValidi.length ? "Dati mancanti" : senzaCosto.length ? "Dati mancanti e non validi" : "Valori non validi";
  }

  const chi = [...new Set(voci.map((v) => v.chi))];
  return { situazione, voci, chi: chi.length > 1 ? "Cliente e studio" : chi[0] };
}
