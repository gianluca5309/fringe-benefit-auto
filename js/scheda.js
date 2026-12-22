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

// Data dalla cella: numero di serie Excel, oppure testo gg/mm/aaaa
// (incollato), oppure ISO. Restituisce "YYYY-MM-DD", null se vuota,
// undefined se non interpretabile.
function data(v, date1904) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return v > 0 ? serialeAData(v, date1904) : undefined;
  const s = String(v).trim();
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return undefined;
}

// Numero dalla cella: numero, oppure testo con virgola decimale e punto
// delle migliaia ("1.234,50"). null se vuota, undefined se non numerico.
function numero(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return v;
  const s = String(v).replace(/[€\s]/g, "");
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) ? n : undefined;
}

function maxData(a, b) {
  return a > b ? a : b;
}

function minData(a, b) {
  return a < b ? a : b;
}

// ── Lettura della scheda ─────────────────────────────────────────────────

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
      if (testo(grezzo.targa) === null) continue; // colonna non usata
      veicoli.push({ foglio: foglio.nome, colonna: lettere, titolo, grezzo });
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
//   esito: "CALCOLABILE" | "INCOMPLETO" | "SOLO_AZIENDALE" | "VALORE_NORMALE" | "FUORI_PERIODO",
//   dati: valori letti e normalizzati (per la tabella e l'esportazione),
//   input: input per computeFringeBenefit (solo se CALCOLABILE),
//   mancanti: [chiavi dei campi obbligatori assenti o non validi],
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

  const T = (k) => testo(g[k]);
  const D = (k) => {
    const v = data(g[k], d1904);
    if (v === undefined) nonValidi.push(k);
    return v ?? null;
  };
  const N = (k) => {
    const v = numero(g[k]);
    if (v === undefined) nonValidi.push(k);
    return v ?? null;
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
    avvisi,
    rigaAci: null,
    fuoriElenco: false,
    ...extra,
  });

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
  if (dati.co2 === null && alimentazione === "BEV") {
    dati.co2 = 0;
    dati.co2Assunta = true;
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
  if (dati.sommeAddebitate === null) {
    avvisi.push("Somme addebitate al dipendente non indicate nella scheda: considerate pari a 0.");
  }
  const qualifica = QUALIFICA[dati.rapporto];
  if (!qualifica) avvisi.push("Rapporto con l'azienda non indicato: considerato \"Dipendente\".");

  // ── Periodo d'imposta ──
  if (mancanti.length > 0 || nonValidi.length > 0) {
    return risultato("INCOMPLETO", { rigaAci, fuoriElenco });
  }
  const inizioAnno = `${anno}-01-01`;
  const fineAnno = `${anno}-12-31`;
  if (dati.dataConsegna > fineAnno || (dati.dataRestituzione && dati.dataRestituzione < inizioAnno)) {
    avvisi.push(`Il veicolo non risulta assegnato nel ${anno}: nessun fringe benefit per l'anno.`);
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

// Totali per assegnatario: la soglia di esenzione si verifica sul totale
// dei benefit della persona, non sul singolo veicolo (es. auto in
// preassegnazione e auto definitiva). Raggruppa per nome come scritto nel
// file (maiuscole e spazi ignorati). Per i casi dubbi usa la lettura
// scelta ("prudente" o "favorevole").
// Restituisce Map(chiaveNome -> { nome, indici, veicoli, totale,
//   daCompletare, soglie }), solo per le persone con almeno un veicolo
// calcolato.
export function totaliPerAssegnatario(esiti, annoImposta, scelta) {
  const gruppi = new Map();
  for (const e of esiti) {
    const k = chiaveNome(e.veicolo.grezzo.nome);
    if (!k) continue;
    if (!gruppi.has(k)) {
      gruppi.set(k, { nome: testo(e.veicolo.grezzo.nome), indici: [], veicoli: 0, totale: 0, calcolati: 0, daCompletare: 0 });
    }
    const g = gruppi.get(k);
    g.indici.push(e.indice);
    g.veicoli += 1;
    if (e.stato === "CALCOLATO") {
      g.calcolati += 1;
      g.totale += risultatoUsato(e, scelta).fringeBenefitPeriodo;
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
export function risultatoUsato(esito, scelta) {
  if (!esito.calcolo) return esito.risultato;
  return risultatoScelto(esito.calcolo, scelta);
}

// Avviso per lo stesso assegnatario su più colonne: la soglia di esenzione
// si verifica sul totale dei benefit della persona, non sul singolo veicolo.
export function assegnatariRipetuti(veicoli) {
  const conteggio = new Map();
  for (const v of veicoli) {
    const nome = testo(v.grezzo.nome);
    if (!nome) continue;
    const k = nome.toLowerCase().replace(/\s+/g, " ");
    conteggio.set(k, (conteggio.get(k) ?? 0) + 1);
  }
  return new Set([...conteggio].filter(([, n]) => n > 1).map(([k]) => k));
}

export function chiaveNome(nome) {
  return (testo(nome) ?? "").toLowerCase().replace(/\s+/g, " ");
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
  if (opzioni.ripetuti?.has(chiaveNome(veicolo.grezzo.nome))) {
    avvisi.push(
      "Lo stesso assegnatario compare più volte nelle schede caricate (anche in file diversi): le soglie di esenzione sono verificate sul totale dei suoi veicoli (tabella «Dipendenti con più veicoli»)."
    );
  }
  const esito = { indice, veicolo, prep, stato: prep.esito, risultato: null, avvisi, errori: [] };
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
  // Nei casi dubbi la spiegazione e le letture si mostrano a parte: qui si
  // tolgono gli avvisi del motore che le ripeterebbero.
  const codici = calcolo.casoDubbio?.codici ?? [];
  for (const w of r.warnings) {
    if (codici.length && w.startsWith("Caso dubbio")) continue;
    if (codici.includes("RIASSEGNAZIONE_ANTE_2020") && w.startsWith("Regime ante-luglio 2020")) continue;
    avvisi.push(messaggioLeggibile(w));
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
];

// Cosa manca o va corretto per un veicolo, e chi deve intervenire
// (il cliente nella scheda, oppure lo studio). Restituisce null se il
// veicolo non ha niente da sistemare. I casi dubbi non sono qui: sono una
// scelta dello studio, non un dato mancante.
// { situazione, voci: [{ testo, chi: "Cliente" | "Studio" }], chi }
export function problemiVeicolo(e) {
  if (e.stato === "FUORI_PERIODO") return null;
  const voci = [];
  const cliente = (testo) => voci.push({ testo, chi: "Cliente" });
  const studio = (testo) => voci.push({ testo, chi: "Studio" });
  const { mancanti = [], nonValidi = [], dati } = e.prep;

  for (const k of mancanti) if (k !== "costoKmManuale") cliente(`Manca: ${NOMI_CAMPI[k] ?? k}`);
  for (const k of nonValidi) {
    cliente(
      k === "modello"
        ? "Modello e versione: voce non riconosciuta, riselezionarla dal menu della scheda"
        : `Valore non valido: ${NOMI_CAMPI[k] ?? k}`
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
  if (e.stato === "SOLO_AZIENDALE" && dati.usoDocumentato === "No") {
    cliente("Uso solo aziendale dichiarato ma non documentato: senza documentazione il fringe benefit va calcolato");
  }
  for (const [inizio, testoVoce] of DA_CONFERMARE) {
    if (e.avvisi.some((a) => a.startsWith(inizio))) cliente(testoVoce);
  }
  if (voci.length === 0) return null;

  let situazione;
  if (e.stato === "ERRORE") situazione = "Dati da correggere";
  else if (e.stato === "VALORE_NORMALE") situazione = "Valore normale: calcolo a parte";
  else if (e.stato === "SOLO_AZIENDALE") situazione = "Uso solo aziendale da documentare";
  else if (e.stato === "CALCOLATO") situazione = "Calcolato, con dati da confermare";
  else if (e.prep.fuoriElenco && mancanti.length === 1 && mancanti[0] === "costoKmManuale" && nonValidi.length === 0) {
    situazione = "Modello fuori elenco ACI";
  } else situazione = "Dati mancanti";

  const chi = [...new Set(voci.map((v) => v.chi))];
  return { situazione, voci, chi: chi.length > 1 ? "Cliente e studio" : chi[0] };
}
