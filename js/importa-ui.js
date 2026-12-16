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
  chiaveNome,
} from "./scheda.js";
import { ANNO_TABELLE_ACI } from "./config.js";

const $ = (id) => document.getElementById(id);

let stato = null; // { nomeFile, scheda, righeAciPerId, ripetuti, costiManuali: Map, esiti: [], totali: Map }

// Valore da usare nei casi dubbi per totali, soglie ed esportazione:
// "prudente" (importo più alto, default) o "favorevole". Resta valido anche
// caricando un'altra scheda.
let scelta = "prudente";

// ── Formattazione ───────────────────────────────────────────────────────

const fmtEuro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const fmtNum4 = new Intl.NumberFormat("it-IT", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

function euro(x) {
  return x === null || x === undefined ? "—" : fmtEuro.format(x);
}

function dataIt(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// Importo intero con il punto delle migliaia anche a 4 cifre (1.000, 2.000).
function migliaia(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function percento(c) {
  return `${String(Math.round(c * 10000) / 100).replace(".", ",")}%`;
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const NOMI_ALIMENTAZIONE = {
  BEV: "Elettrica",
  PHEV: "Ibrida plug-in",
  ICE: "Termica",
  HEV_MHEV: "Ibrida non ricaricabile",
};

function etichettaRegime(r) {
  if (r.regime === "A") return `Ante luglio 2020 · ${percento(r.coefficiente)}`;
  if (r.regime === "B") return `Regime CO2 · ${percento(r.coefficiente)}`;
  return `Per alimentazione · ${percento(r.coefficiente)}`;
}

function maggiorazioni(r) {
  const m = [r.maggiorazione50Applicata ? "+50%" : "", r.maggiorazione5Applicata ? "+5%" : ""].filter(Boolean);
  return m.length ? m.join(" e ") : "nessuna";
}

// ── Casi dubbi e totali per persona ─────────────────────────────────────

function usato(e) {
  return risultatoUsato(e, scelta);
}

function casoDubbio(e) {
  return e.stato === "CALCOLATO" ? e.calcolo?.casoDubbio ?? null : null;
}

// Totale della persona, solo se ha più di un veicolo con benefit nel 2026.
function totalePersona(e) {
  const g = stato.totali.get(chiaveNome(e.veicolo.grezzo.nome));
  return g && g.calcolati + g.daCompletare > 1 ? g : null;
}

// ── Calcolo di tutti i veicoli ──────────────────────────────────────────

function calcolaVeicolo(veicolo, indice) {
  return valutaVeicolo(veicolo, indice, stato.scheda, {
    righeAciPerId: stato.righeAciPerId,
    costoKmManuale: stato.costiManuali.get(indice) ?? null,
    ripetuti: stato.ripetuti,
  });
}

function calcolaTutto() {
  stato.esiti = stato.scheda.veicoli.map((v, i) => calcolaVeicolo(v, i));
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
      if (casoDubbio(e)) {
        return `<span class="esito dubbio">Caso dubbio</span><div class="nota-soglia">nei totali: lettura ${scelta}</div> ${extra}`;
      }
      return `<span class="esito ok">${esc(etichettaRegime(r))}</span> ${extra}`;
    }
    case "INCOMPLETO":
      if (e.prep.fuoriElenco && e.prep.mancanti.length === 1 && e.prep.mancanti[0] === "costoKmManuale") {
        return '<span class="esito attenzione">Modello fuori elenco ACI: inserire il costo al km</span>';
      }
      return '<span class="esito attenzione">Dati mancanti nella scheda</span>';
    case "ERRORE":
      return '<span class="esito errore">Date o dati incoerenti</span>';
    case "SOLO_AZIENDALE":
      return e.prep.dati.usoDocumentato === "Sì"
        ? '<span class="esito neutro">Uso solo aziendale: nessun benefit</span>'
        : '<span class="esito attenzione">Uso solo aziendale da verificare</span>';
    case "VALORE_NORMALE":
      return '<span class="esito attenzione">Valore normale: calcolo manuale</span>';
    case "FUORI_PERIODO":
      return '<span class="esito neutro">Non assegnato nel 2026</span>';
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

// Importo di una colonna (annuo, periodo, mensile): nei casi dubbi i due
// valori, prudente e favorevole, con in evidenza quello usato nei totali.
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
  const riga = (lettura, nome) =>
    `<div class="val-lettura${nome === scelta ? " scelta" : ""}">${euro(lettura.risultato[campo])}<span class="lettura">${nome}</span></div>`;
  return riga(cd.prudente, "prudente") + riga(cd.favorevole, "favorevole");
}

// Descrizione del veicolo: voce ACI scelta, oppure la descrizione libera
// del cliente quando il modello non è nelle tabelle ACI.
function descrizioneModello(d) {
  if (d.modello === null) return null;
  const fuori = d.modello === VOCE_NON_PRESENTE;
  const modello = fuori ? d.modelloLibero ?? "modello fuori elenco ACI" : d.modello;
  const marca = d.marca && !/^ALTRA MARCA/i.test(d.marca) ? `${d.marca} ` : "";
  return `${marca}${modello}`;
}

function rigaTabella(e) {
  const d = e.prep.dati;
  const r = e.risultato;
  const modello = descrizioneModello(d) ?? "—";
  const periodo = r ? `${dataIt(d.periodoInizio)} – ${dataIt(d.periodoFine)}` : "—";
  const nAvvisi = e.avvisi.length + e.errori.length;
  return `
    <tr class="riga-veicolo" data-indice="${e.indice}">
      <td>${esc(e.veicolo.titolo)}${e.veicolo.foglio !== "Veicoli" ? `<div class="aiuto">${esc(e.veicolo.foglio)}</div>` : ""}</td>
      <td class="mono">${esc(d.targa)}</td>
      <td>${esc(d.nome ?? "—")}</td>
      <td>${esc(modello)}</td>
      <td>${badgeEsito(e)}</td>
      <td>${periodo}</td>
      <td class="num">${cellaValore(e, "fringeBenefitAnnuoIntero")}</td>
      <td class="num">${cellaValore(e, "fringeBenefitPeriodo", true)}</td>
      <td class="num">${cellaValore(e, "fringeBenefitMensilePeriodo")}</td>
      <td class="soglie">${cellaSoglia(e)}</td>
      <td><button type="button" class="link btn-dettaglio" data-indice="${e.indice}" aria-expanded="false">Dettaglio${nAvvisi ? ` (${nAvvisi} avvis${nAvvisi === 1 ? "o" : "i"})` : ""}</button></td>
    </tr>${rigaDubbio(e)}
    <tr class="riga-dettaglio" id="dettaglio-${e.indice}" hidden>
      <td colspan="11">${dettaglio(e)}</td>
    </tr>`;
}

// Riga sempre visibile sotto un caso dubbio: le letture con i rispettivi
// importi e la spiegazione del perché la norma non è chiara.
function rigaDubbio(e) {
  const cd = casoDubbio(e);
  if (!cd) return "";
  const rUsato = usato(e);
  const righe = cd.letture.map((l) => {
    if (!l.calcolabile) {
      return `<tr><td>${esc(l.etichetta)}</td><td colspan="5">Non calcolabile: ${esc(l.motivo)}</td></tr>`;
    }
    const r = l.risultato;
    const ruolo =
      cd.prudente === cd.favorevole ? "" : l === cd.prudente ? "prudente" : l === cd.favorevole ? "favorevole" : "";
    return `<tr class="${r === rUsato ? "scelta" : ""}">
      <td>${esc(l.etichetta)}${ruolo ? ` <span class="esito dubbio">${ruolo}</span>` : ""}</td>
      <td>${esc(etichettaRegime(r))}</td>
      <td>${maggiorazioni(r)}</td>
      <td class="num">${euro(r.fringeBenefitAnnuoIntero)}</td>
      <td class="num">${euro(r.fringeBenefitPeriodo)}</td>
      <td class="num">${euro(r.fringeBenefitMensilePeriodo)}</td>
    </tr>`;
  });
  const piuCasi = cd.spiegazioni.length > 1;
  const titolo = piuCasi ? "due punti della norma non chiariti" : cd.spiegazioni[0].titolo;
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
        <p class="motivazione">Nei totali, nelle soglie e nel file scaricato è usata la lettura <strong>${scelta}</strong> (impostazione sopra la tabella).</p>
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
        ${nonValidi.map((k) => `<li>${esc(NOMI_CAMPI[k] ?? k)}: valore non valido</li>`).join("")}
      </ul></div>`);
    }
  }

  if (e.prep.fuoriElenco && e.stato !== "SOLO_AZIENDALE" && e.stato !== "VALORE_NORMALE") {
    const attuale = stato.costiManuali.get(e.indice) ?? "";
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
    const cd = casoDubbio(e);
    const lettura = cd?.letture.find((l) => l.risultato === r);
    const g = totalePersona(e);
    const sg = g ? g.soglie : soglieVeicolo(e);
    parti.push(`${lettura ? `<p class="motivazione"><strong>Calcolo della lettura ${scelta}:</strong> ${esc(lettura.etichetta)}.</p>` : ""}<div class="griglia-dettaglio">
      ${voce("Valore base", e.prep.fuoriElenco ? `Costo al km manuale: ${fmtNum4.format(d.costoKm)} €/km` : `Tabelle ACI: ${fmtNum4.format(d.costoKm)} €/km`)}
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
  const calcolati = esiti.filter((e) => e.stato === "CALCOLATO");
  const dubbi = calcolati.filter((e) => casoDubbio(e));
  const daVedere = esiti.filter((e) =>
    ["INCOMPLETO", "ERRORE", "VALORE_NORMALE"].includes(e.stato) ||
    (e.stato === "SOLO_AZIENDALE" && e.prep.dati.usoDocumentato !== "Sì")
  );
  const totale = calcolati.reduce((s, e) => s + usato(e).fringeBenefitPeriodo, 0);
  $("riepilogo").innerHTML = [
    voce("Veicoli nella scheda", String(esiti.length)),
    voce("Calcolati", String(calcolati.length)),
    voce("Da completare o verificare", String(daVedere.length)),
    ...(dubbi.length ? [voce("Casi dubbi", `${dubbi.length} · nei totali lettura ${scelta}`)] : []),
    voce(`Totale fringe benefit ${stato.scheda.annoImposta} (veicoli calcolati)`, euro(Math.round(totale * 100) / 100)),
  ].join("");

  const box = $("scelta-casi-dubbi");
  box.hidden = dubbi.length === 0;
  if (dubbi.length) {
    $("testo-casi-dubbi").textContent =
      `${dubbi.length === 1 ? "Un veicolo ricade" : `${dubbi.length} veicoli ricadono`} in un caso che la norma non chiarisce: ` +
      "sotto ciascuno trovi entrambi i valori e il perché del dubbio. Il valore scelto qui entra nei totali, " +
      "nelle soglie e nel file scaricato.";
    for (const radio of box.querySelectorAll('input[name="scelta-dubbi"]')) radio.checked = radio.value === scelta;
  }
}

function renderTotaliPersona() {
  const gruppi = [...stato.totali.values()].filter((g) => g.calcolati + g.daCompletare > 1);
  $("sezione-totali-persona").hidden = gruppi.length === 0;
  $("tabella-totali-persona").querySelector("tbody").innerHTML = gruppi
    .map((g) => {
      const targhe = g.indici
        .map((i) => stato.esiti[i])
        .filter((e) => e.stato === "CALCOLATO" || ["INCOMPLETO", "ERRORE", "VALORE_NORMALE"].includes(e.stato))
        .map((e) => `<span class="mono">${esc(e.prep.dati.targa)}</span>${e.stato === "CALCOLATO" ? ` ${euro(usato(e).fringeBenefitPeriodo)}` : " da completare"}`)
        .join("<br>");
      const note = [
        g.daCompletare ? `Totale parziale: ${g.daCompletare} veicol${g.daCompletare === 1 ? "o" : "i"} da completare.` : "",
        g.indici.some((i) => casoDubbio(stato.esiti[i])) ? `Contiene un caso dubbio: usata la lettura ${scelta}.` : "",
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

function render() {
  stato.totali = totaliPerAssegnatario(stato.esiti, stato.scheda.annoImposta, scelta);
  $("titolo-risultati").textContent = `Risultati — ${stato.nomeFile}`;
  renderRiepilogo();
  const generali = stato.scheda.errori.map((x) => `<div class="riquadro errore">${esc(x)}</div>`);
  $("avvisi-generali").innerHTML = generali.join("");
  $("tabella-veicoli").querySelector("tbody").innerHTML = stato.esiti.length
    ? stato.esiti.map(rigaTabella).join("")
    : '<tr><td colspan="11" class="aiuto">Nessun veicolo compilato: nella scheda non c\'è nessuna colonna con la targa.</td></tr>';
  renderTotaliPersona();
  $("sezione-risultati").hidden = false;
}

function mostraErrore(msg) {
  $("esito-caricamento").innerHTML = `<div class="riquadro errore">${esc(msg)}</div>`;
  $("sezione-risultati").hidden = true;
}

// ── Caricamento ─────────────────────────────────────────────────────────

async function caricaFile(file) {
  if (!file) return;
  $("esito-caricamento").innerHTML = '<div class="riquadro info">Lettura del file in corso…</div>';
  try {
    const [cartella, righeAci] = await Promise.all([leggiXlsx(await file.arrayBuffer()), loadAciData()]);
    const scheda = leggiScheda(cartella);
    if (scheda.veicoli.length === 0 && scheda.errori.length > 0) {
      mostraErrore(scheda.errori.join(" "));
      return;
    }
    if (scheda.annoImposta !== ANNO_TABELLE_ACI) {
      mostraErrore(
        `La scheda è per l'anno ${scheda.annoImposta}: il sito contiene le tabelle ACI e le regole del ${ANNO_TABELLE_ACI}, ` +
          "quindi non può calcolarla."
      );
      return;
    }
    stato = {
      nomeFile: file.name,
      scheda,
      righeAciPerId: new Map(righeAci.map((r) => [r.id, r])),
      ripetuti: assegnatariRipetuti(scheda.veicoli),
      costiManuali: new Map(),
      esiti: [],
    };
    calcolaTutto();
    $("esito-caricamento").innerHTML =
      `<div class="riquadro successo">Letto il file <strong>${esc(file.name)}</strong>: ${scheda.veicoli.length} veicol${scheda.veicoli.length === 1 ? "o" : "i"}.</div>`;
    render();
  } catch (err) {
    mostraErrore(`Impossibile leggere il file: ${err.message}`);
  }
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

function esportaCsv() {
  const intest = [
    "Foglio", "Colonna", "Targa", "Assegnatario", "Rapporto", "Marca", "Modello",
    "Costo km (EUR)", "Alimentazione", "Prima immatricolazione", "Tipo assegnazione",
    "Esito", "Regime", "Coefficiente", "Maggiorazione 50%", "Maggiorazione 5%",
    "Valore annuo intero (EUR)", "Dal", "Al", "Giorni", "Mesi",
    "Somme addebitate (EUR)", "Valore periodo (EUR)", "Mensile (EUR)",
    "Caso dubbio", "Lettura usata", "Valore periodo lettura prudente (EUR)",
    "Valore periodo lettura favorevole (EUR)", "Letture possibili",
    "Totale assegnatario (EUR)", "Supera 1.000 EUR", "Supera 2.000 EUR",
    "Figli a carico (scheda)", "Note",
  ];
  const righe = stato.esiti.map((e) => {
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
    ].join(" | ");
    return [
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
      cd ? "Sì" : r ? "No" : "", cd ? scelta : "",
      cd?.prudente ? numCsv(cd.prudente.risultato.fringeBenefitPeriodo) : "",
      cd?.favorevole ? numCsv(cd.favorevole.risultato.fringeBenefitPeriodo) : "",
      testoCsv(letture),
      g ? numCsv(g.totale) : "",
      sg ? (sg.superaBase ? "Sì" : "No") : "", sg ? (sg.superaConFigli ? "Sì" : "No") : "",
      testoCsv(d.figli ?? ""),
      testoCsv(note),
    ].join(";");
  });
  const csv = "\ufeff" + [intest.join(";"), ...righe].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Fringe_benefit_${stato.scheda.annoImposta}_${stato.nomeFile.replace(/\.xlsx$/i, "")}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ── Eventi ──────────────────────────────────────────────────────────────

function init() {
  const input = $("file-input");
  const zona = $("zona-file");
  input.addEventListener("change", () => caricaFile(input.files[0]));
  zona.addEventListener("dragover", (ev) => {
    ev.preventDefault();
    zona.classList.add("trascina");
  });
  zona.addEventListener("dragleave", () => zona.classList.remove("trascina"));
  zona.addEventListener("drop", (ev) => {
    ev.preventDefault();
    zona.classList.remove("trascina");
    caricaFile(ev.dataTransfer.files[0]);
  });
  $("btn-altro-file").addEventListener("click", () => {
    input.value = "";
    input.click();
  });
  $("btn-esporta").addEventListener("click", () => stato && esportaCsv());
  for (const radio of document.querySelectorAll('input[name="scelta-dubbi"]')) {
    radio.addEventListener("change", () => {
      if (!radio.checked) return;
      scelta = radio.value === "favorevole" ? "favorevole" : "prudente";
      if (stato) render();
    });
  }

  $("tabella-veicoli").addEventListener("click", (ev) => {
    const btnDett = ev.target.closest(".btn-dettaglio");
    if (btnDett) {
      const riga = $(`dettaglio-${btnDett.dataset.indice}`);
      riga.hidden = !riga.hidden;
      btnDett.setAttribute("aria-expanded", String(!riga.hidden));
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
      stato.costiManuali.set(i, valore);
      stato.esiti[i] = calcolaVeicolo(stato.scheda.veicoli[i], i);
      render();
      $(`dettaglio-${i}`).hidden = false;
    }
  });
}

init();
