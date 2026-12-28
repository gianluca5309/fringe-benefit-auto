// js/importa-ui.js — pagina "Importa la scheda compilata dal cliente".
// Legge il file .xlsx nel browser, prepara un input per ogni veicolo
// (js/scheda.js), chiama il motore così com'è e mostra un riepilogo con
// dettaglio ed esportazione. Nessuna dipendenza esterna, nessun dato
// inviato in rete.

import { loadAciData } from "./aci.js";
import { leggiXlsx } from "./xlsx-reader.js";
import {
  leggiScheda,
  valutaVeicolo,
  assegnatariRipetuti,
  messaggioLeggibile,
  NOMI_CAMPI,
  VOCE_NON_PRESENTE,
  verificaSoglie,
  totaliPerAssegnatario,
  risultatoUsato,
  chiavePersona,
  problemiVeicolo,
  valoreScritto,
  confrontaSchede,
  targheScheda,
  controlliIncrociati,
  applicaControlliIncrociati,
} from "./scheda.js";
import { SCELTE_DEFAULT, SPIEGAZIONI, testoStessoImporto } from "./casi-dubbi.js";
import {
  euro,
  costoKm,
  dataIt,
  migliaia,
  NOMI_ALIMENTAZIONE,
  etichettaRegime,
  maggiorazioni,
  descrizioneModello,
  ruoloLettura,
  notaSoglia,
} from "./formato.js";
import { calcolaConguagli, sommaConguagli, leggiImporto } from "./conguaglio.js";
import { creaXlsx, STILI } from "./xlsx-writer.js";
import { creaPdfCalcoli, creaPdfRiepilogo, contaEsiti } from "./pdf-report.js";
import { ANNO_TABELLE_ACI } from "./config.js";

const $ = (id) => document.getElementById(id);

// File caricati: tutti insieme valgono come una sola azienda (la scheda
// non contiene la ragione sociale). Ogni voce: { nome, nomeOriginale,
// scheda, errore }. nome è unico nell'elenco: con due file omonimi e veicoli
// diversi il secondo diventa "scheda.xlsx (2° file)".
let elencoFile = [];

// Costi al km inseriti a mano per i modelli fuori elenco, per veicolo (vedi
// chiaveVoce): restano validi se si aggiungono altri file.
const costiManuali = new Map();
let righeAciPerId = null;

// Nomi (chiaveNome) che lo studio ha indicato come persone diverse: non si
// uniscono anche se differiscono solo per ordine, accenti o apostrofi.
const nomiSeparati = new Set();

// Fringe benefit già assoggettato nei cedolini: chiavePersona -> testo scritto
// nella casella. Resta valido se si aggiungono o si sostituiscono file.
const giaAssoggettati = new Map();

// Stato calcolato su tutti i file validi:
// { nomeFile, piuFile, voci: [{ veicolo, scheda, nomeFile }],
//   scheda: { annoImposta, veicoli, errori }, incroci, ripetuti,
//   esiti: [], totali: Map }
let stato = null;

// Valore da usare nei casi dubbi per totali, soglie ed esportazione, per
// ogni tipo di caso: "prudente" (importo più alto) o "favorevole" (importo
// più basso). Resta valido anche caricando un'altra scheda.
const scelte = { ...SCELTE_DEFAULT };

// ── Formattazione ───────────────────────────────────────────────────────

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ── Casi dubbi e totali per persona ─────────────────────────────────────

function usato(e) {
  return risultatoUsato(e, scelte);
}

function casoDubbio(e) {
  return e.stato === "CALCOLATO" ? e.calcolo?.casoDubbio ?? null : null;
}

// Riga da mostrare quando la norma ammette più letture ma l'importo è lo
// stesso, oppure null.
function rigaStessoImporto(e) {
  const stesso = e.stato === "CALCOLATO" ? e.calcolo?.stessoImporto : null;
  return stesso ? testoStessoImporto(stesso) : null;
}

// Lettura del caso dubbio usata nei totali.
function letturaUsata(e) {
  const r = usato(e);
  return casoDubbio(e)?.letture.find((l) => l.risultato === r) ?? null;
}

// Totale della persona, solo se ha più di un veicolo con benefit nel 2026.
function totalePersona(e) {
  const g = stato.totali.get(chiavePersona(e.veicolo.grezzo.nome, nomiSeparati));
  return g && g.calcolati + g.daCompletare > 1 ? g : null;
}

// ── Calcolo di tutti i veicoli ──────────────────────────────────────────

// Comprende targa e modello: se il cliente rimanda il file con un'altra auto
// nella stessa colonna, il costo al km inserito a mano non vale più.
function chiaveVoce(voce) {
  const { foglio, titolo, grezzo } = voce.veicolo;
  return [voce.nomeFile, foglio, titolo, grezzo.targa ?? "", grezzo.modelloLibero ?? ""].join("|");
}

// Ogni veicolo si valuta con la scheda del proprio file (menu ACI e date).
function calcolaVeicolo(veicolo, indice) {
  const voce = stato.voci[indice];
  return valutaVeicolo(veicolo, indice, voce.scheda, {
    righeAciPerId,
    costoKmManuale: costiManuali.get(chiaveVoce(voce)) ?? null,
    ripetuti: stato.ripetuti,
    separati: nomiSeparati,
  });
}

// Nome del file del veicolo, mostrato solo quando i file sono più di uno.
function etichettaFile(e) {
  return stato.piuFile ? stato.voci[e.indice].nomeFile : null;
}

// Dove si trova il veicolo: colonna, foglio se non è il principale, file se
// sono più di uno.
function posizione(e) {
  const { titolo, foglio } = e.veicolo;
  const dove = [foglio !== "Veicoli" ? `foglio ${foglio}` : "", etichettaFile(e) ? `file ${etichettaFile(e)}` : ""]
    .filter(Boolean)
    .join(", ");
  return dove ? `${titolo}, ${dove}` : titolo;
}

function calcolaTutto() {
  stato.ripetuti = assegnatariRipetuti(stato.scheda.veicoli, nomiSeparati);
  stato.esiti = stato.scheda.veicoli.map((v, i) => calcolaVeicolo(v, i));
  stato.incroci = controlliIncrociati(stato.esiti, stato.scheda.annoImposta, nomiSeparati);
  applicaControlliIncrociati(stato.esiti, stato.incroci);
}

// ── Rendering ───────────────────────────────────────────────────────────

function badgeEsito(e) {
  switch (e.stato) {
    case "CALCOLATO": {
      const r = usato(e);
      const extra = [
        r.maggiorazione50Applicata ? '<span class="badge attiva">+50% anzianità</span>' : "",
        r.maggiorazione5Applicata ? '<span class="badge attiva">+5% accessori</span>' : "",
      ].join(" ");
      const cd = casoDubbio(e);
      if (cd) {
        const ruolo = ruoloLettura(cd, letturaUsata(e));
        return `<span class="esito dubbio">Caso dubbio</span>${ruolo ? `<div class="nota-soglia">nei totali: importo ${ruolo}</div>` : ""} ${extra}`;
      }
      return `<span class="esito ok">${esc(etichettaRegime(r))}</span> ${extra}`;
    }
    case "INCOMPLETO":
      if (e.prep.fuoriElenco && e.prep.mancanti.length === 1 && e.prep.mancanti[0] === "costoKmManuale") {
        return '<span class="esito attenzione">Modello fuori elenco ACI: inserire il costo al km</span>';
      }
      return `<span class="esito attenzione">${
        !e.prep.nonValidi.length ? "Dati mancanti" : e.prep.mancanti.length ? "Dati mancanti e non validi" : "Valori non validi"
      } nella scheda</span>`;
    case "ERRORE":
      return '<span class="esito errore">Date o dati incoerenti</span>';
    case "SOLO_AZIENDALE":
      return e.prep.dati.usoDocumentato === "Sì"
        ? '<span class="esito neutro">Uso solo aziendale: nessun benefit</span>'
        : '<span class="esito attenzione">Uso solo aziendale da verificare</span>';
    case "VALORE_NORMALE":
      return '<span class="esito attenzione">Valore normale: calcolo manuale</span>';
    case "FUORI_PERIODO":
      return '<span class="esito attenzione">Non assegnato nel 2026: verificare le date</span>';
    default:
      return esc(e.stato);
  }
}

function soglieVeicolo(e) {
  return e.stato === "CALCOLATO"
    ? verificaSoglie(usato(e).fringeBenefitPeriodo, stato.scheda.annoImposta)
    : null;
}

function badgeSoglia(importo, supera) {
  return supera
    ? `<span class="esito attenzione">Supera ${migliaia(importo)} €</span>`
    : `<span class="esito neutro">Non supera ${migliaia(importo)} €</span>`;
}

// Soglie del veicolo, oppure del totale della persona se ha più veicoli.
function cellaSoglia(e) {
  if (e.stato !== "CALCOLATO") return "—";
  const g = totalePersona(e);
  const s = g ? g.soglie : soglieVeicolo(e);
  const nota = g
    ? `<div class="nota-soglia">sul totale della persona: ${euro(g.totale)} (${g.calcolati + g.daCompletare} veicoli${g.daCompletare ? `, ${g.daCompletare} da completare` : ""})</div>`
    : "";
  return `${badgeSoglia(s.base, s.superaBase)}<br>${badgeSoglia(s.conFigli, s.superaConFigli)}${nota}`;
}

// Importo di una colonna (annuo, periodo, mensile): nei casi dubbi il più
// alto e il più basso, con in evidenza quello usato nei totali.
function cellaValore(e, campo, forte = false) {
  if (e.stato !== "CALCOLATO") return "—";
  const cd = casoDubbio(e);
  if (!cd || !cd.prudente || cd.prudente === cd.favorevole) {
    const v = euro(usato(e)[campo]);
    const altra = cd && !cd.completo && campo === "fringeBenefitPeriodo"
      ? '<div class="nota-soglia">altra lettura non calcolabile</div>'
      : "";
    return (forte ? `<strong>${v}</strong>` : v) + altra;
  }
  const usata = letturaUsata(e);
  const letture = [...new Set([cd.prudente, usata, cd.favorevole])].filter(Boolean);
  return letture
    .map(
      (l) =>
        `<div class="val-lettura${l === usata ? " scelta" : ""}">${euro(l.risultato[campo])}<span class="lettura">${ruoloLettura(cd, l)}</span></div>`
    )
    .join("");
}

function rigaTabella(e) {
  const d = e.prep.dati;
  const r = e.risultato;
  const modello = descrizioneModello(d) ?? "—";
  const periodo = r ? `${dataIt(d.periodoInizio)} – ${dataIt(d.periodoFine)}` : "—";
  const nAvvisi = e.avvisi.length + e.errori.length;
  return `
    <tr class="riga-veicolo" data-indice="${e.indice}">
      <td>${esc(e.veicolo.titolo)}${e.veicolo.foglio !== "Veicoli" ? `<div class="aiuto">${esc(e.veicolo.foglio)}</div>` : ""}${etichettaFile(e) ? `<div class="aiuto">${esc(etichettaFile(e))}</div>` : ""}</td>
      <td class="mono">${d.targa ? esc(d.targa) : '<span class="esito attenzione">Manca la targa</span>'}</td>
      <td>${esc(d.nome ?? "—")}</td>
      <td>${esc(modello)}</td>
      <td>${badgeEsito(e)}</td>
      <td>${periodo}${r && e.proroga ? '<div><span class="esito attenzione">Proroga: verificare la consegna</span></div>' : ""}</td>
      <td class="num">${cellaValore(e, "fringeBenefitAnnuoIntero")}</td>
      <td class="num">${cellaValore(e, "fringeBenefitPeriodo", true)}</td>
      <td class="num">${cellaValore(e, "fringeBenefitMensilePeriodo")}</td>
      <td class="soglie">${cellaSoglia(e)}</td>
      <td><button type="button" class="link btn-dettaglio" data-indice="${e.indice}" aria-expanded="false">Dettaglio${nAvvisi ? ` (${nAvvisi} avvis${nAvvisi === 1 ? "o" : "i"})` : ""}</button>${
        r ? `<br><button type="button" class="link btn-pdf-veicolo" data-indice="${e.indice}" aria-label="PDF del calcolo di ${esc(d.targa ?? e.veicolo.titolo)}">PDF</button>` : ""
      }</td>
    </tr>${rigaDubbio(e)}
    <tr class="riga-dettaglio" id="dettaglio-${e.indice}" hidden>
      <td colspan="11">${dettaglio(e)}</td>
    </tr>`;
}

// Riga sempre visibile sotto un caso dubbio: le letture con i rispettivi
// importi e la spiegazione del perché la norma non è chiara. Se l'importo è
// lo stesso con tutte le letture, solo la frase che lo dice.
function rigaDubbio(e) {
  const cd = casoDubbio(e);
  if (!cd) {
    const testo = rigaStessoImporto(e);
    return testo ? `<tr class="riga-stesso-importo"><td colspan="11">${esc(testo)}</td></tr>` : "";
  }
  const usata = letturaUsata(e);
  const righe = cd.letture.map((l) => {
    if (!l.calcolabile) {
      return `<tr><td>${esc(l.etichetta)}</td><td colspan="5">Non calcolabile: ${esc(l.motivo)}</td></tr>`;
    }
    const r = l.risultato;
    return `<tr class="${l === usata ? "scelta" : ""}">
      <td>${esc(l.etichetta)}${l === usata ? ' <span class="esito dubbio">nei totali</span>' : ""}</td>
      <td>${esc(etichettaRegime(r))}</td>
      <td>${maggiorazioni(r)}</td>
      <td class="num">${euro(r.fringeBenefitAnnuoIntero)}</td>
      <td class="num">${euro(r.fringeBenefitPeriodo)}</td>
      <td class="num">${euro(r.fringeBenefitMensilePeriodo)}</td>
    </tr>`;
  });
  const piuCasi = cd.spiegazioni.length > 1;
  const titolo = piuCasi ? "più punti della norma non chiariti" : cd.spiegazioni[0].titolo;
  const spiegazioni = cd.spiegazioni
    .map(
      (sp) => `<p class="motivazione"><strong>Perché è un caso dubbio${piuCasi ? ` · ${esc(sp.titolo)}` : ""}</strong></p>
      <ul>${sp.perche.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`
    )
    .join("");
  return `
    <tr class="riga-dubbio">
      <td colspan="11"><div class="contenuto-dubbio">
        <h4>Caso dubbio: ${esc(titolo)}</h4>
        <table class="letture">
          <thead><tr><th>Lettura</th><th>Regime</th><th>Maggiorazioni</th><th>Annuo</th><th>Periodo 2026</th><th>Mensile</th></tr></thead>
          <tbody>${righe.join("")}</tbody>
        </table>
        <p class="motivazione">Nei totali, nelle soglie e nei file scaricati è usata la lettura evidenziata. Si cambia con l'impostazione sopra la tabella.</p>
        ${spiegazioni}
      </div></td>
    </tr>`;
}

function voce(etichetta, valore) {
  return `<div class="dettaglio-item"><div class="etichetta">${esc(etichetta)}</div><div class="valore">${valore}</div></div>`;
}

function dettaglio(e) {
  const d = e.prep.dati;
  const parti = [];

  if (e.stato === "INCOMPLETO" || e.prep.nonValidi?.length) {
    const mancanti = e.prep.mancanti.filter((k) => k !== "costoKmManuale");
    const nonValidi = e.prep.nonValidi ?? [];
    if (mancanti.length || nonValidi.length) {
      parti.push(`<div class="riquadro warning"><h4>Da completare nella scheda</h4><ul>
        ${mancanti.map((k) => `<li>${esc(NOMI_CAMPI[k] ?? k)}: mancante</li>`).join("")}
        ${nonValidi.map((k) => `<li>${esc(NOMI_CAMPI[k] ?? k)}: valore non valido («${esc(valoreScritto(e.veicolo, k))}»)</li>`).join("")}
      </ul></div>`);
    }
  }

  if (e.prep.fuoriElenco && e.stato !== "SOLO_AZIENDALE" && e.stato !== "VALORE_NORMALE") {
    const attuale = costiManuali.get(chiaveVoce(stato.voci[e.indice])) ?? "";
    parti.push(`<div class="riquadro info">
      <h4>Modello non presente nelle tabelle ACI</h4>
      <p>Descrizione del cliente: <strong>${esc(d.modelloLibero ?? "—")}</strong>
      ${d.cilindrata ? ` · ${esc(d.cilindrata)} cm³` : ""}${d.potenza ? ` · ${esc(d.potenza)} kW` : ""}.
      Indica il costo al km del veicolo più simile presente nelle tabelle ACI: il calcolo lo riporterà nelle note.</p>
      <div class="riga-campi"><div class="campo" style="max-width: 220px;">
        <label for="costo-km-${e.indice}">Costo al km (€/km)</label>
        <input type="text" inputmode="decimal" placeholder="es. 0,5568" id="costo-km-${e.indice}" value="${esc(attuale === "" ? "" : String(attuale).replace(".", ","))}" />
      </div></div>
      <button type="button" class="primario btn-costo-km" data-indice="${e.indice}">Calcola con questo costo</button>
    </div>`);
  }

  if (e.errori.length) {
    parti.push(`<div class="riquadro errore"><h4>Da correggere</h4><ul>${e.errori.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`);
  }

  if (e.stato === "VALORE_NORMALE") {
    parti.push(`<div class="riquadro info"><h4>Valore normale: calcolo manuale</h4>
      <p>Per autocarri, altre categorie e veicoli in uso solo privato il forfait ACI non si applica:
      il valore si determina sui costi effettivi. Dati forniti dal cliente:</p></div>
      <div class="griglia-dettaglio">
        ${voce("Categoria", esc(d.categoria ?? "—"))}
        ${voce("Modalità di utilizzo", esc(d.uso ?? "—"))}
        ${voce("Consegna", dataIt(d.dataConsegna))}
        ${voce("Restituzione", dataIt(d.dataRestituzione))}
        ${voce("Costo annuo del veicolo", euro(d.costoAnnuo))}
        ${voce("Carburante annuo", euro(d.carburante))}
        ${voce("Assicurazione, bollo e manutenzione", euro(d.assicurazione))}
        ${d.kmTotali !== undefined ? voce("Km totali 2026", d.kmTotali ?? "—") : ""}
        ${d.kmLavoro !== undefined ? voce("Km per lavoro documentati", d.kmLavoro ?? "—") : ""}
        ${voce("Somme addebitate", euro(d.sommeAddebitate))}
      </div>`);
  }

  if (e.stato === "CALCOLATO") {
    const r = usato(e);
    const lettura = letturaUsata(e);
    const g = totalePersona(e);
    const sg = g ? g.soglie : soglieVeicolo(e);
    parti.push(`${lettura ? `<p class="motivazione"><strong>Calcolo della lettura usata nei totali:</strong> ${esc(lettura.etichetta)}.</p>` : ""}<div class="griglia-dettaglio">
      ${voce("Valore base", `${e.prep.fuoriElenco ? "Costo al km manuale" : "Tabelle ACI"}: ${costoKm(d.costoKm)}`)}
      ${voce("Alimentazione", esc(NOMI_ALIMENTAZIONE[d.alimentazione] ?? d.alimentazione))}
      ${voce("Prima immatricolazione", dataIt(d.immatricolazione))}
      ${voce("Tipo di assegnazione", esc(d.tipoAssegnazione))}
      ${voce("Giorni e mesi nel 2026", `${r.giorni} giorni · ${r.mesiCompetenza} mesi`)}
      ${voce("Somme addebitate", euro(d.sommeAddebitate ?? 0))}
      ${voce("Figli a carico (dalla scheda)", esc(d.figli ?? "non indicato"))}
    </div>
    <p class="motivazione"><strong>Regime:</strong> ${esc(messaggioLeggibile(r.motivazioneRegime))}</p>
    <p class="motivazione"><strong>Coefficiente:</strong> ${esc(r.motivazioneCoefficiente)}</p>
    <table class="breakdown">
      <thead><tr><th>Passo</th><th>Descrizione</th><th>Operazione</th><th>Valore dopo</th></tr></thead>
      <tbody>${r.breakdown
        .map((b) => `<tr><td>${b.passo}</td><td>${esc(b.descrizione)}</td><td>${esc(b.operazione)}</td><td class="valore">${euro(b.valoreDopo)}</td></tr>`)
        .join("")}</tbody>
    </table>
    <p class="motivazione"><strong>Soglie di esenzione</strong> (${g ? `totale della persona ${euro(g.totale)}` : `valore del periodo ${euro(r.fringeBenefitPeriodo)}`}):
      ${sg.superaBase ? "supera" : "non supera"} ${migliaia(sg.base)} € ·
      ${sg.superaConFigli ? "supera" : "non supera"} ${migliaia(sg.conFigli)} €.
      La soglia si verifica sul totale dei benefit dell'anno del dipendente, compresi quelli del cedolino.</p>`);
  }

  if (e.avvisi.length) {
    parti.push(`<div class="riquadro warning"><h4>Avvisi</h4><ul>${e.avvisi.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`);
  }
  return parti.join("") || '<p class="aiuto">Nessun dettaglio aggiuntivo.</p>';
}

function renderRiepilogo() {
  const esiti = stato.esiti;
  const dubbi = esiti.filter((e) => casoDubbio(e));
  // "Da completare o verificare" sono gli stessi veicoli del report Excel:
  // alcuni sono già calcolati, con un dato da confermare.
  const n = contaEsiti(esiti, { scelte });
  $("riepilogo").innerHTML = [
    voce(stato.piuFile ? "Veicoli nelle schede" : "Veicoli nella scheda", String(n.veicoli)),
    voce("Calcolati", String(n.calcolati)),
    voce(
      "Da completare o verificare",
      `${n.daVedere}${n.giaCalcolati ? ` <span class="aiuto">(${n.giaCalcolati} già calcolat${n.giaCalcolati === 1 ? "o" : "i"})</span>` : ""}`
    ),
    ...(n.dubbi ? [voce("Casi dubbi", String(n.dubbi))] : []),
    voce(`Totale fringe benefit ${stato.scheda.annoImposta} (veicoli calcolati)`, euro(n.totale)),
  ].join("");
  renderSceltaCasiDubbi(dubbi);
}

// Impostazione del valore da usare nei totali, separata per ogni tipo di
// caso dubbio presente nelle schede.
function renderSceltaCasiDubbi(dubbi) {
  $("scelta-casi-dubbi").hidden = dubbi.length === 0;
  if (dubbi.length === 0) return;
  $("testo-casi-dubbi").textContent =
    `${dubbi.length === 1 ? "Un veicolo ricade" : `${dubbi.length} veicoli ricadono`} in un caso che la norma non chiarisce: ` +
    "sotto ciascuno trovi tutti gli importi e il perché del dubbio. L'importo scelto qui entra nei totali, " +
    "nelle soglie e nei file scaricati.";
  $("gruppi-casi-dubbi").innerHTML = Object.entries(SPIEGAZIONI)
    .map(([codice, sp]) => {
      const n = dubbi.filter((e) => casoDubbio(e).codici.includes(codice)).length;
      if (n === 0) return "";
      const opzioni = [SCELTE_DEFAULT[codice], SCELTE_DEFAULT[codice] === "prudente" ? "favorevole" : "prudente"];
      return `<fieldset class="gruppo-dubbio">
        <legend>${esc(sp.titolo)} (${n} veicol${n === 1 ? "o" : "i"})</legend>
        ${opzioni
          .map(
            (o) =>
              `<label><input type="radio" name="scelta-${codice}" data-codice="${codice}" value="${o}"${scelte[codice] === o ? " checked" : ""} /> ${esc(sp.scelte[o])}</label>`
          )
          .join("")}
      </fieldset>`;
    })
    .join("");
}

function renderTotaliPersona() {
  const gruppi = [...stato.totali.values()].filter((g) => g.calcolati + g.daCompletare > 1);
  $("sezione-totali-persona").hidden = gruppi.length === 0;
  $("tabella-totali-persona").querySelector("tbody").innerHTML = gruppi
    .map((g) => {
      const targhe = g.indici
        .map((i) => stato.esiti[i])
        .filter((e) => e.stato === "CALCOLATO" || ["INCOMPLETO", "ERRORE", "VALORE_NORMALE"].includes(e.stato))
        .map((e) => `<span class="mono">${esc(e.prep.dati.targa ?? "targa mancante")}</span>${e.stato === "CALCOLATO" ? ` ${euro(usato(e).fringeBenefitPeriodo)}` : " da completare"}${etichettaFile(e) ? ` <span class="aiuto">(${esc(etichettaFile(e))})</span>` : ""}`)
        .join("<br>");
      const note = [
        g.daCompletare ? `Totale parziale: ${g.daCompletare} veicol${g.daCompletare === 1 ? "o" : "i"} da completare.` : "",
        g.indici.some((i) => casoDubbio(stato.esiti[i])) ? "Contiene un caso dubbio: usato l'importo scelto sopra la tabella." : "",
      ].filter(Boolean).join(" ");
      return `<tr>
        <td>${esc(g.nome)}</td>
        <td>${targhe}</td>
        <td class="num"><strong>${euro(g.totale)}</strong></td>
        <td class="soglie">${badgeSoglia(g.soglie.base, g.soglie.superaBase)}<br>${badgeSoglia(g.soglie.conFigli, g.soglie.superaConFigli)}</td>
        <td>${esc(note) || "—"}</td>
      </tr>`;
    })
    .join("");
}

// ── Conguaglio di dicembre ──────────────────────────────────────────────

function conguagli() {
  return calcolaConguagli(stato.totali, giaAssoggettati, stato.esiti);
}

function cellaDifferenza(c) {
  if (!c.valido) return '<span class="esito errore">Importo non valido</span>';
  if (c.differenza === null) return "—";
  const importo = `<strong>${euro(c.differenza)}</strong>`;
  if (c.differenza < 0) return `${importo}<div class="nota-soglia">assoggettato in più: da recuperare</div>`;
  return c.differenza === 0 ? `${importo}<div class="nota-soglia">già a posto</div>` : importo;
}

function cellaNoteConguaglio(c) {
  return [
    c.daCompletare ? `Parziale: ${c.daCompletare} veicol${c.daCompletare === 1 ? "o" : "i"} da completare.` : "",
    c.indici.some((i) => casoDubbio(stato.esiti[i])) ? "Contiene un caso dubbio: usato l'importo scelto sopra la tabella dei veicoli." : "",
    notaSoglia(c) ?? "",
  ].filter(Boolean).map(esc).join("<br>") || "—";
}

function totaliConguaglio(righe) {
  const t = sommaConguagli(righe);
  const valore = righe.reduce((s, c) => s + c.totale, 0);
  const nota = t.inseriti === 0
    ? "Nessun importo inserito"
    : `Importi inseriti: ${t.inseriti} su ${t.dipendenti}` +
      (t.daRecuperare > 0 ? `. Da assoggettare ${euro(t.daAssoggettare)}, da recuperare ${euro(t.daRecuperare)}` : "");
  return `<tr>
    <td colspan="2">Totale</td>
    <td class="num">${euro(Math.round(valore * 100) / 100)}</td>
    <td class="num">${t.inseriti ? euro(t.gia) : "—"}</td>
    <td class="num">${t.inseriti ? euro(t.differenza) : "—"}</td>
    <td>${esc(nota)}</td>
  </tr>`;
}

function renderConguaglio() {
  const righe = conguagli();
  const tabella = $("tabella-conguaglio");
  $("sezione-conguaglio").hidden = righe.length === 0;
  tabella.querySelector("tbody").innerHTML = righe
    .map((c) => {
      const targhe = c.indici.map((i) => stato.esiti[i].prep.dati.targa ?? "targa mancante");
      return `<tr data-chiave="${esc(c.chiave)}">
        <td>${esc(c.nome)}</td>
        <td class="mono">${[...new Set(targhe)].map(esc).join("<br>")}</td>
        <td class="num">${euro(c.totale)}</td>
        <td class="num"><input type="text" inputmode="decimal" autocomplete="off" aria-label="Già assoggettato nel 2026 a ${esc(c.nome)}" aria-invalid="${!c.valido}" value="${esc(giaAssoggettati.get(c.chiave) ?? "")}" /></td>
        <td class="num differenza">${cellaDifferenza(c)}</td>
        <td class="note">${cellaNoteConguaglio(c)}</td>
      </tr>`;
    })
    .join("");
  tabella.querySelector("tfoot").innerHTML = totaliConguaglio(righe);
}

// Aggiorna solo la riga in cui si scrive, senza ridisegnare le caselle.
function aggiornaConguaglio(input) {
  const riga = input.closest("tr");
  const { chiave } = riga.dataset;
  if (input.value.trim() === "") giaAssoggettati.delete(chiave);
  else giaAssoggettati.set(chiave, input.value);
  const righe = conguagli();
  const c = righe.find((x) => x.chiave === chiave);
  input.setAttribute("aria-invalid", String(!c.valido));
  riga.querySelector(".differenza").innerHTML = cellaDifferenza(c);
  riga.querySelector(".note").innerHTML = cellaNoteConguaglio(c);
  $("tabella-conguaglio").querySelector("tfoot").innerHTML = totaliConguaglio(righe);
}

// Persone scritte in modo diverso e sommate insieme: vanno controllate, e
// si possono tenere separate se sono davvero persone diverse.
function avvisoNomiUniti() {
  const nomi = stato.incroci.nomiUniti;
  if (nomi.length === 0) return "";
  const righe = nomi.map((n) => {
    const totali = [...new Set(n.indici.map((i) => chiavePersona(stato.esiti[i].veicolo.grezzo.nome, nomiSeparati)))]
      .map((k) => stato.totali.get(k))
      .filter(Boolean);
    const nota = n.separati
      ? "tenuti separati"
      : `sommati: ${n.indici.length} veicoli${totali.length ? `, totale ${euro(totali[0].totale)}` : ""}`;
    return `<li><strong>${n.varianti.map(esc).join("</strong> e <strong>")}</strong> (${nota})
      <button type="button" class="link btn-separa-nomi" data-chiave="${esc(n.chiave)}">${n.separati ? "Sono la stessa persona" : "Sono persone diverse"}</button></li>`;
  });
  return `<div class="riquadro warning">
    <h4>Nomi scritti in modo diverso: controlla che siano la stessa persona</h4>
    <p>Cambiano solo ordine, accenti o apostrofi. Se è la stessa persona i veicoli vanno sommati, perché le soglie di esenzione si verificano sul totale.</p>
    <ul>${righe.join("")}</ul>
  </div>`;
}

// Targhe presenti su più colonne: con giorni in comune c'è un errore nelle
// date o un doppione, senza è un normale passaggio dell'auto.
function avvisiTarghe() {
  const { targhe } = stato.incroci;
  const esito = (i) => stato.esiti[i];
  const nome = (i) => esc(esito(i).prep.dati.nome ?? "nome mancante");
  const targa = (t) => `<span class="mono">${esc(t)}</span>`;
  const giorni = (x) => `dal ${dataIt(x.dal)} al ${dataIt(x.al)}, ${x.giorni} giorni`;
  const riquadri = [];

  const persone = targhe.flatMap((t) => t.sovrapposizioni.filter((x) => !x.stessaPersona).map((x) => ({ ...x, targa: t.targa })));
  if (persone.length) {
    riquadri.push(`<div class="riquadro errore">
      <h4>Stessa auto assegnata a due persone negli stessi giorni</h4>
      <p>I giorni in comune sono contati per entrambi: va corretta la data di consegna o di restituzione.</p>
      <ul>${persone
        .map((x) => `<li>${targa(x.targa)}: ${nome(x.a)} (${esc(posizione(esito(x.a)))}) e ${nome(x.b)} (${esc(posizione(esito(x.b)))}), ${giorni(x)}</li>`)
        .join("")}</ul>
    </div>`);
  }

  const doppioni = targhe.flatMap((t) => t.sovrapposizioni.filter((x) => x.stessaPersona).map((x) => ({ ...x, targa: t.targa })));
  if (doppioni.length) {
    // Due file con le stesse auto e le stesse persone: una riga sola.
    const perFile = new Map();
    for (const x of doppioni) {
      const file = [x.a, x.b].map((i) => stato.voci[i].nomeFile);
      const k = file[0] === file[1] ? `${x.a}|${x.b}` : file.join("|");
      perFile.set(k, [...(perFile.get(k) ?? []), { ...x, file }]);
    }
    const righe = [...perFile.values()].map((lista) => {
      const [x] = lista;
      return lista.length > 1
        ? `<li>I file <strong>${esc(x.file[0])}</strong> e <strong>${esc(x.file[1])}</strong> hanno ${lista.length} auto uguali, con le stesse persone e negli stessi giorni: se uno è la versione aggiornata dell'altro, togli quello vecchio dall'elenco. Targhe: ${lista.map((y) => targa(y.targa)).join(", ")}</li>`
        : `<li>${targa(x.targa)}: ${nome(x.a)}, ${esc(posizione(esito(x.a)))} e ${esc(posizione(esito(x.b)))}, ${giorni(x)}</li>`;
    });
    riquadri.push(`<div class="riquadro errore">
      <h4>Probabili doppioni: stessa auto e stesso dipendente</h4>
      <p>I giorni in comune sono contati due volte.</p>
      <ul>${righe.join("")}</ul>
    </div>`);
  }

  const daControllare = targhe.filter((t) => t.sovrapposizioni.length === 0 && !t.verificabile);
  const regolari = targhe.filter((t) => t.sovrapposizioni.length === 0 && t.verificabile);
  const elenco = (lista) =>
    lista.map((t) => `<li>${targa(t.targa)}: ${t.indici.map((i) => `${nome(i)} (${esc(posizione(esito(i)))})`).join(", ")}</li>`).join("");
  if (daControllare.length) {
    riquadri.push(`<div class="riquadro warning">
      <h4>Targhe presenti più volte, da controllare</h4>
      <p>Mancano date valide per vedere se ci sono giorni in comune.</p>
      <ul>${elenco(daControllare)}</ul>
    </div>`);
  }
  if (regolari.length) {
    riquadri.push(`<div class="riquadro info">
      <h4>Targhe presenti più volte, senza giorni in comune</h4>
      <p>È regolare: l'auto è passata a un altro dipendente, oppure l'anno è diviso in due colonne.</p>
      <ul>${elenco(regolari)}</ul>
    </div>`);
  }
  return riquadri;
}

function render() {
  stato.totali = totaliPerAssegnatario(stato.esiti, stato.scheda.annoImposta, scelte, nomiSeparati);
  $("titolo-risultati").textContent = `Risultati — ${stato.nomeFile}`;
  renderRiepilogo();
  $("avvisi-generali").innerHTML = [
    ...stato.scheda.errori.map((x) => `<div class="riquadro errore">${esc(x)}</div>`),
    avvisoNomiUniti(),
    ...avvisiTarghe(),
  ].join("");
  $("tabella-veicoli").querySelector("tbody").innerHTML = stato.esiti.length
    ? stato.esiti.map(rigaTabella).join("")
    : '<tr><td colspan="11" class="aiuto">Nessun veicolo compilato.</td></tr>';
  renderTotaliPersona();
  renderConguaglio();
  const { daVedere, calcolati } = contaEsiti(stato.esiti, { scelte });
  const btnReport = $("btn-report-problemi");
  btnReport.textContent = daVedere
    ? `Veicoli da completare o verificare: ${daVedere} (Excel)`
    : "Nessun veicolo da completare o verificare";
  btnReport.disabled = daVedere === 0 && !elencoFile.some((f) => f.errore || f.scheda?.errori.length);
  const btnCalcoli = $("btn-pdf-calcoli");
  btnCalcoli.textContent = calcolati === 1 ? "Calcolo del veicolo (PDF)" : `Calcoli di tutti i veicoli: ${calcolati} (PDF)`;
  btnCalcoli.disabled = calcolati === 0;
  $("nota-pdf-veicolo").hidden = calcolati < 2;
  $("btn-pdf-riepilogo").disabled = stato.esiti.length === 0;
  $("sezione-risultati").hidden = false;
}

function mostraErrore(msg) {
  $("esito-caricamento").innerHTML = `<div class="riquadro errore">${esc(msg)}</div>`;
  $("sezione-risultati").hidden = true;
}

// ── Caricamento ─────────────────────────────────────────────────────────

// Aggiunge all'elenco un file letto. Con lo stesso nome di uno già caricato:
// se è una nuova versione della stessa scheda (targhe in gran parte uguali)
// lo sostituisce, altrimenti restano entrambi. Restituisce il testo da
// mostrare, o null se non c'è niente da dire.
function aggiungiFile(voce) {
  const omonimi = elencoFile.filter((f) => f.nomeOriginale === voce.nomeOriginale);
  const sostituisci = (vecchio) => {
    voce.nome = vecchio.nome;
    elencoFile[elencoFile.indexOf(vecchio)] = voce;
  };
  if (omonimi.length === 0) {
    elencoFile.push(voce);
    return null;
  }
  const illeggibile = omonimi.find((f) => f.errore);
  if (illeggibile) {
    sostituisci(illeggibile);
    return voce.errore ? null : `«${voce.nome}»: caricato al posto di quello che dava errore.`;
  }
  const vecchio = voce.scheda && omonimi.find((f) => confrontaSchede(f.scheda, voce.scheda) === "SOSTITUISCE");
  if (vecchio) {
    const nuove = targheScheda(voce.scheda);
    const tolte = [...targheScheda(vecchio.scheda)].filter((t) => !nuove.has(t));
    const n = vecchio.scheda.veicoli.length;
    sostituisci(vecchio);
    return (
      `«${voce.nome}» era già caricato con le stesse auto: sostituito con la nuova versione ` +
      `(prima ${n} veicol${n === 1 ? "o" : "i"}, ora ${voce.scheda.veicoli.length}).` +
      (tolte.length ? ` Targhe che non ci sono più: ${tolte.join(", ")}.` : "")
    );
  }
  let n = omonimi.length + 1;
  while (elencoFile.some((f) => f.nome === `${voce.nomeOriginale} (${n}° file)`)) n += 1;
  voce.nome = `${voce.nomeOriginale} (${n}° file)`;
  elencoFile.push(voce);
  return voce.errore
    ? `«${voce.nomeOriginale}» non si può leggere: resta valido il file con lo stesso nome caricato prima.`
    : `«${voce.nomeOriginale}» ha lo stesso nome di un file già caricato, ma auto diverse: tenuti entrambi, il nuovo è «${voce.nome}».`;
}

// Legge uno o più file e li aggiunge all'elenco. Un file illeggibile o di un
// altro anno resta nell'elenco con il motivo, senza bloccare gli altri.
async function caricaFile(lista) {
  const files = [...(lista ?? [])].filter(Boolean);
  if (files.length === 0) return;
  $("esito-caricamento").innerHTML =
    `<div class="riquadro info">Lettura ${files.length === 1 ? "del file" : `di ${files.length} file`} in corso…</div>`;
  try {
    if (!righeAciPerId) righeAciPerId = new Map((await loadAciData()).map((r) => [r.id, r]));
  } catch (err) {
    mostraErrore(`Impossibile caricare le tabelle ACI: ${err.message}`);
    return;
  }
  let conErrore = 0;
  const note = [];
  for (const file of files) {
    let voce;
    try {
      const scheda = leggiScheda(await leggiXlsx(await file.arrayBuffer()));
      if (scheda.veicoli.length === 0 && scheda.errori.length > 0) {
        voce = { scheda: null, errore: scheda.errori.join(" ") };
      } else if (scheda.annoImposta !== ANNO_TABELLE_ACI) {
        voce = {
          scheda: null,
          errore: `La scheda è per l'anno ${scheda.annoImposta}: il sito contiene le tabelle ACI e le regole del ${ANNO_TABELLE_ACI}.`,
        };
      } else {
        voce = { scheda, errore: null };
      }
    } catch (err) {
      voce = { scheda: null, errore: `Impossibile leggere il file: ${err.message}` };
    }
    if (voce.errore) conErrore += 1;
    const nota = aggiungiFile({ nome: file.name, nomeOriginale: file.name, ...voce });
    if (nota) note.push(nota);
  }
  const letti = files.length - conErrore;
  $("esito-caricamento").innerHTML =
    `<div class="riquadro ${conErrore || note.length ? "warning" : "successo"}">` +
    `${files.length === 1 ? "Letto 1 file" : `Letti ${files.length} file`}` +
    `${conErrore ? `: ${letti} caricat${letti === 1 ? "o" : "i"}, ${conErrore} con errori (vedi elenco)` : ""}.` +
    `${note.length ? `<ul>${note.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div>`;
  ricostruisci();
}

// Ricalcola tutto sui file validi dell'elenco.
function ricostruisci() {
  renderElencoFile();
  const validi = elencoFile.filter((f) => f.scheda);
  if (validi.length === 0) {
    stato = null;
    $("sezione-risultati").hidden = true;
    return;
  }
  const piuFile = validi.length > 1;
  const voci = validi.flatMap((f) => f.scheda.veicoli.map((veicolo) => ({ veicolo, scheda: f.scheda, nomeFile: f.nome })));
  const veicoli = voci.map((v) => v.veicolo);
  stato = {
    nomeFile: piuFile ? `${validi.length} file` : validi[0].nome,
    piuFile,
    voci,
    scheda: {
      annoImposta: ANNO_TABELLE_ACI,
      veicoli,
      errori: validi.flatMap((f) => f.scheda.errori.map((x) => (piuFile ? `${f.nome}: ${x}` : x))),
    },
    incroci: null,
    ripetuti: null,
    esiti: [],
  };
  calcolaTutto();
  render();
}

function renderElencoFile() {
  $("sezione-elenco-file").hidden = elencoFile.length === 0;
  $("titolo-elenco-file").textContent = `File caricati (${elencoFile.length})`;
  $("elenco-file").innerHTML = elencoFile
    .map((f, i) => {
      const info = f.errore
        ? `Non caricato: ${f.errore}`
        : `${f.scheda.veicoli.length} veicol${f.scheda.veicoli.length === 1 ? "o" : "i"}`;
      return `<li class="${f.errore ? "con-errore" : ""}">
        <span class="nome-file">${esc(f.nome)}</span>
        <span class="info-file">${esc(info)}</span>
        <button type="button" class="link btn-togli-file" data-indice="${i}">Togli</button>
      </li>`;
    })
    .join("");
}

// ── Esportazione (CSV per Excel italiano: separatore ";", virgola decimale) ──

function numCsv(x, decimali = 2) {
  if (x === null || x === undefined || x === "") return "";
  return Number(x).toFixed(decimali).replace(".", ",");
}

// I testi arrivano dal file del cliente: neutralizza le celle che Excel
// interpreterebbe come formule (=, +, -, @) e i separatori.
function testoCsv(s) {
  let t = String(s ?? "");
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

function etichettaEsitoTesto(e) {
  switch (e.stato) {
    case "CALCOLATO": return "Calcolato";
    case "INCOMPLETO": return e.prep.fuoriElenco ? "Da completare (modello fuori elenco ACI)" : "Da completare";
    case "ERRORE": return "Da correggere";
    case "SOLO_AZIENDALE": return e.prep.dati.usoDocumentato === "Sì" ? "Uso solo aziendale: nessun benefit" : "Uso solo aziendale da verificare";
    case "VALORE_NORMALE": return "Valore normale: calcolo manuale";
    case "FUORI_PERIODO": return "Non assegnato nel periodo";
    default: return e.stato;
  }
}

// Avvia il download di un file creato nel browser.
function scarica(dati, tipo, nome) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([dati], { type: tipo }));
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function esportaCsv() {
  const intest = [
    "File", "Foglio", "Colonna", "Targa", "Assegnatario", "Rapporto", "Marca", "Modello",
    "Costo km (EUR)", "Alimentazione", "Prima immatricolazione", "Tipo assegnazione",
    "Esito", "Regime", "Coefficiente", "Maggiorazione 50%", "Maggiorazione 5%",
    "Valore annuo intero (EUR)", "Dal", "Al", "Giorni", "Mesi",
    "Somme addebitate (EUR)", "Valore periodo (EUR)", "Mensile (EUR)",
    "Caso dubbio", "Lettura usata", "Valore periodo più alto (EUR)",
    "Valore periodo più basso (EUR)", "Letture possibili",
    "Totale assegnatario (EUR)", "Supera 1.000 EUR", "Supera 2.000 EUR",
    "Già assoggettato, per persona (EUR)", "Da assoggettare a dicembre, per persona (EUR)",
    "Figli a carico (scheda)", "Note",
  ];
  // Il conguaglio è della persona: compare una volta sola, sul suo primo
  // veicolo calcolato, così la colonna si può sommare.
  const perPrimo = new Map(conguagli().map((c) => [c.primo, c]));
  const righe = stato.esiti.map((e) => {
    const conguaglio = perPrimo.get(e.indice);
    const d = e.prep.dati;
    const r = e.stato === "CALCOLATO" ? usato(e) : null;
    const cd = casoDubbio(e);
    const g = r ? totalePersona(e) : null;
    const sg = g ? g.soglie : soglieVeicolo(e);
    const letture = cd
      ? cd.letture
          .map((l) => `${l.etichetta}: ${l.calcolabile ? `${numCsv(l.risultato.fringeBenefitPeriodo)} EUR` : "non calcolabile"}`)
          .join(" | ")
      : "";
    const note = [
      ...e.prep.mancanti.filter((k) => k !== "costoKmManuale").map((k) => `Mancante: ${NOMI_CAMPI[k] ?? k}`),
      ...(e.prep.mancanti.includes("costoKmManuale") ? ["Modello fuori elenco ACI: inserire il costo al km"] : []),
      ...(e.prep.nonValidi ?? []).map((k) => `Non valido: ${NOMI_CAMPI[k] ?? k}`),
      ...e.errori,
      ...e.avvisi,
      ...(cd ? cd.spiegazioni.map((sp) => `Caso dubbio: ${sp.titolo}`) : []),
      ...[rigaStessoImporto(e)].filter(Boolean),
    ].join(" | ");
    return [
      testoCsv(stato.voci[e.indice].nomeFile),
      testoCsv(e.veicolo.foglio), testoCsv(e.veicolo.titolo), testoCsv(d.targa), testoCsv(d.nome),
      testoCsv(d.rapporto), testoCsv(d.marca),
      testoCsv(d.modello === VOCE_NON_PRESENTE ? d.modelloLibero : d.modello),
      numCsv(d.costoKm, 4), testoCsv(NOMI_ALIMENTAZIONE[d.alimentazione] ?? ""),
      d.immatricolazione ? dataIt(d.immatricolazione) : "", testoCsv(d.tipoAssegnazione),
      testoCsv(cd ? "Calcolato · caso dubbio" : etichettaEsitoTesto(e)),
      r ? testoCsv(etichettaRegime(r).split(" · ")[0]) : "", r ? numCsv(r.coefficiente * 100, 2) + "%" : "",
      r ? (r.maggiorazione50Applicata ? "Sì" : "No") : "", r ? (r.maggiorazione5Applicata ? "Sì" : "No") : "",
      r ? numCsv(r.fringeBenefitAnnuoIntero) : "",
      r ? dataIt(d.periodoInizio) : "", r ? dataIt(d.periodoFine) : "",
      r ? String(r.giorni) : "", r ? String(r.mesiCompetenza) : "",
      numCsv(d.sommeAddebitate), r ? numCsv(r.fringeBenefitPeriodo) : "",
      r ? numCsv(r.fringeBenefitMensilePeriodo) : "",
      cd ? "Sì" : r ? "No" : "", testoCsv(cd ? letturaUsata(e)?.etichetta : ""),
      cd?.prudente ? numCsv(cd.prudente.risultato.fringeBenefitPeriodo) : "",
      cd?.favorevole ? numCsv(cd.favorevole.risultato.fringeBenefitPeriodo) : "",
      testoCsv(letture),
      g ? numCsv(g.totale) : "",
      sg ? (sg.superaBase ? "Sì" : "No") : "", sg ? (sg.superaConFigli ? "Sì" : "No") : "",
      numCsv(conguaglio?.gia), numCsv(conguaglio?.differenza),
      testoCsv(d.figli ?? ""),
      testoCsv(note),
    ].join(";");
  });
  const csv = "\ufeff" + [intest.join(";"), ...righe].join("\r\n");
  scarica(
    csv,
    "text/csv;charset=utf-8",
    stato.piuFile
      ? `Fringe_benefit_${stato.scheda.annoImposta}_${stato.voci.length}_veicoli_da_${stato.nomeFile.replace(" ", "_")}.csv`
      : `Fringe_benefit_${stato.scheda.annoImposta}_${stato.nomeFile.replace(/\.xlsx$/i, "")}.csv`
  );
}

// ── Report Excel dei veicoli da completare ──────────────────────────────

function dataOggi() {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

// File Excel con i soli veicoli da sistemare: cosa manca o va corretto e
// chi deve intervenire. Comprende anche i file e i fogli non letti.
function esportaReportProblemi() {
  const intestazione = [
    "File", "Foglio", "Colonna", "Targa", "Assegnatario", "Situazione", "Cosa manca o va corretto", "Chi deve intervenire",
  ].map((v) => ({ v, s: STILI.intestazione }));
  const righeDati = [];
  for (const f of elencoFile) {
    const problemiFile = f.errore ? [f.errore] : f.scheda.errori;
    for (const testo of problemiFile) {
      righeDati.push([f.nome, "", "", "", "", f.errore ? "File non letto" : "Foglio non letto", testo, "Studio"]);
    }
  }
  let nVeicoli = 0;
  for (const e of stato?.esiti ?? []) {
    const p = problemiVeicolo(e);
    if (!p) continue;
    nVeicoli += 1;
    righeDati.push([
      stato.voci[e.indice].nomeFile,
      e.veicolo.foglio,
      e.veicolo.titolo,
      e.prep.dati.targa ?? "",
      e.prep.dati.nome ?? "",
      p.situazione,
      p.voci.map((v) => `• ${v.testo}${p.chi === "Cliente e studio" ? ` (${v.chi.toLowerCase()})` : ""}`).join("\n"),
      p.chi,
    ]);
  }
  const celle = righeDati.map((r) =>
    r.map((v, j) => ({ v, s: j === 6 || j === 5 || j === 0 ? STILI.aCapo : STILI.alto }))
  );
  const nomiFile = elencoFile.map((f) => f.nome).join(", ");
  const righe = [
    [{ v: `Veicoli da completare o correggere · fringe benefit auto ${ANNO_TABELLE_ACI}`, s: STILI.titolo }],
    [{
      v: `${nVeicoli} veicol${nVeicoli === 1 ? "o" : "i"} su ${stato?.esiti.length ?? 0} · schede: ${nomiFile} · generato il ${dataOggi()}`,
      s: STILI.sottotitolo,
    }],
    [],
    intestazione,
    ...celle,
  ];
  const dati = creaXlsx({
    nomeFoglio: "Da completare",
    righe,
    larghezze: [26, 13, 12, 11, 24, 24, 72, 15],
    bloccaRighe: 4,
    filtro: { riga: 4 },
  });
  const base = stato?.piuFile ? `${elencoFile.length}_file` : (elencoFile[0]?.nome ?? "scheda").replace(/\.xlsx$/i, "");
  scarica(
    dati,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    `Veicoli_da_completare_${ANNO_TABELLE_ACI}_${base}.xlsx`
  );
}

// ── PDF ─────────────────────────────────────────────────────────────────

function contestoPdf() {
  return {
    annoImposta: stato.scheda.annoImposta,
    azienda: $("nome-azienda").value.trim(),
    data: dataOggi(),
    elencoFile: elencoFile.filter((f) => f.scheda).map((f) => f.nome),
    nomeFile: (e) => stato.voci[e.indice].nomeFile,
    scelte,
    separati: nomiSeparati,
    totali: stato.totali,
    conguagli: conguagli(),
  };
}

// Testo adatto al nome di un file: niente accenti né caratteri speciali.
function perNomeFile(testo) {
  return String(testo)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 _.-]+/g, " ")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, 60)
    .replace(/[._-]+$/, "");
}

function scaricaPdf(dati, ...parti) {
  scarica(dati, "application/pdf", `${parti.map(perNomeFile).filter(Boolean).join("_")}.pdf`);
}

// Riepilogo e calcoli prendono il nome dell'azienda, o del file se manca.
function identificativo(ctx) {
  if (ctx.azienda) return ctx.azienda;
  return stato.piuFile ? stato.nomeFile : stato.nomeFile.replace(/\.xlsx$/i, "");
}

function pdfRiepilogo() {
  const ctx = contestoPdf();
  scaricaPdf(creaPdfRiepilogo(stato.esiti, ctx), `Riepilogo fringe benefit ${ctx.annoImposta}`, identificativo(ctx));
}

function pdfCalcoli() {
  const calcolati = stato.esiti.filter((e) => e.stato === "CALCOLATO");
  if (calcolati.length === 1) {
    pdfVeicolo(calcolati[0]);
    return;
  }
  const ctx = contestoPdf();
  scaricaPdf(creaPdfCalcoli(calcolati, ctx), `Calcoli fringe benefit ${ctx.annoImposta}`, identificativo(ctx));
}

function pdfVeicolo(e) {
  const ctx = contestoPdf();
  const { targa, nome } = e.prep.dati;
  scaricaPdf(creaPdfCalcoli([e], ctx), `Fringe benefit ${ctx.annoImposta}`, targa ?? "", nome ?? "");
}

// ── Eventi ──────────────────────────────────────────────────────────────

function init() {
  const input = $("file-input");
  const zona = $("zona-file");
  input.addEventListener("change", async () => {
    await caricaFile(input.files);
    input.value = ""; // permette di ricaricare lo stesso file aggiornato
  });
  zona.addEventListener("dragover", (ev) => {
    ev.preventDefault();
    zona.classList.add("trascina");
  });
  zona.addEventListener("dragleave", () => zona.classList.remove("trascina"));
  zona.addEventListener("drop", (ev) => {
    ev.preventDefault();
    zona.classList.remove("trascina");
    caricaFile(ev.dataTransfer.files);
  });
  $("btn-altro-file").addEventListener("click", () => {
    input.value = "";
    input.click();
  });
  $("btn-svuota").addEventListener("click", () => {
    elencoFile = [];
    costiManuali.clear();
    nomiSeparati.clear();
    giaAssoggettati.clear();
    $("nome-azienda").value = "";
    $("esito-caricamento").innerHTML = "";
    ricostruisci();
  });
  $("elenco-file").addEventListener("click", (ev) => {
    const btn = ev.target.closest(".btn-togli-file");
    if (!btn) return;
    const tolto = elencoFile.splice(Number(btn.dataset.indice), 1)[0];
    for (const k of [...costiManuali.keys()]) if (k.startsWith(`${tolto.nome}|`)) costiManuali.delete(k);
    ricostruisci();
  });
  $("btn-esporta").addEventListener("click", () => stato && esportaCsv());
  $("btn-report-problemi").addEventListener("click", () => stato && esportaReportProblemi());
  $("btn-pdf-riepilogo").addEventListener("click", () => stato && pdfRiepilogo());
  $("btn-pdf-calcoli").addEventListener("click", () => stato && pdfCalcoli());
  $("gruppi-casi-dubbi").addEventListener("change", (ev) => {
    const { codice } = ev.target.dataset;
    if (!codice || !stato) return;
    scelte[codice] = ev.target.value;
    render();
    // Le opzioni sono state ridisegnate: il focus resta su quella scelta.
    $("gruppi-casi-dubbi").querySelector(`input[data-codice="${codice}"]:checked`)?.focus();
  });
  $("avvisi-generali").addEventListener("click", (ev) => {
    const btn = ev.target.closest(".btn-separa-nomi");
    if (!btn) return;
    const { chiave } = btn.dataset;
    if (!nomiSeparati.delete(chiave)) nomiSeparati.add(chiave);
    calcolaTutto();
    render();
  });

  const conguaglio = $("tabella-conguaglio");
  conguaglio.addEventListener("input", (ev) => aggiornaConguaglio(ev.target));
  conguaglio.addEventListener("change", (ev) => {
    const { valore } = leggiImporto(ev.target.value);
    if (valore === null) return;
    ev.target.value = valore.toLocaleString("it-IT", { minimumFractionDigits: 2, useGrouping: "always" });
    aggiornaConguaglio(ev.target);
  });
  conguaglio.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter") return;
    ev.preventDefault();
    const caselle = [...conguaglio.querySelectorAll("input")];
    const prossima = caselle[caselle.indexOf(ev.target) + 1];
    if (prossima) prossima.focus();
    else ev.target.blur();
  });
  conguaglio.addEventListener("focusin", (ev) => ev.target.select?.());
  // Gli importi scritti a mano non sono salvati da nessuna parte: prima di
  // chiudere o lasciare la pagina il browser chiede conferma.
  window.addEventListener("beforeunload", (ev) => {
    if (stato && giaAssoggettati.size > 0) ev.preventDefault();
  });

  $("tabella-veicoli").addEventListener("click", (ev) => {
    const btnDett = ev.target.closest(".btn-dettaglio");
    if (btnDett) {
      const riga = $(`dettaglio-${btnDett.dataset.indice}`);
      riga.hidden = !riga.hidden;
      btnDett.setAttribute("aria-expanded", String(!riga.hidden));
      return;
    }
    const btnPdf = ev.target.closest(".btn-pdf-veicolo");
    if (btnPdf) {
      pdfVeicolo(stato.esiti[Number(btnPdf.dataset.indice)]);
      return;
    }
    const btnCosto = ev.target.closest(".btn-costo-km");
    if (btnCosto) {
      const i = Number(btnCosto.dataset.indice);
      const valore = Number(String($(`costo-km-${i}`).value).trim().replace(",", "."));
      if (!(valore > 0)) {
        $(`costo-km-${i}`).focus();
        return;
      }
      costiManuali.set(chiaveVoce(stato.voci[i]), valore);
      calcolaTutto();
      render();
      $(`dettaglio-${i}`).hidden = false;
    }
  });
}

init();
