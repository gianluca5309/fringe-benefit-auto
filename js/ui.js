// js/ui.js — orchestrazione del wizard a 3 passi. Nessun framework, nessuna
// dipendenza esterna. Importa il motore così com'è (nessuna modifica) e i
// moduli di supporto.
//
// I 3 pannelli restano sempre nel DOM (mostrati/nascosti con [hidden]):
// così i valori inseriti non si perdono muovendosi avanti e indietro tra
// i passi, senza bisogno di un oggetto di stato parallelo per ogni campo.

import { calcolaConCasiDubbi, letturaScelta, testoStessoImporto } from "./casi-dubbi.js";
import { ANNO_TABELLE_ACI } from "./config.js";
import { loadAciData, cercaAci, debounce } from "./aci.js";
import { allineaPeriodoAllaConsegna } from "./periodo.js";
import { messaggioLeggibile } from "./scheda.js";

function $(id) {
  return document.getElementById(id);
}

// ── Stato del wizard ────────────────────────────────────────────────────

let modalitaValoreBase = "ACI"; // "ACI" | "COSTO_KM_MANUALE" | "VALORE_CONVENZIONALE_MANUALE"
let aciSelectedRow = null;
let aciDataPromise = null;

// ── Utility di formattazione ────────────────────────────────────────────

const formatterEuro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" });

function formatEuro(x) {
  return x === null || x === undefined ? "—" : formatterEuro.format(x);
}

function formatDataIt(iso) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function formatPercentUi(coeff) {
  const p = Math.round(coeff * 100 * 100) / 100;
  return `${String(p).replace(".", ",")}%`;
}

function labelAlimentazione(code) {
  return (
    {
      BEV: "Elettrico (BEV)",
      PHEV: "Ibrido plug-in (PHEV)",
      ICE: "Termico (ICE)",
      HEV_MHEV: "Ibrido non plug-in (HEV/mild hybrid)",
    }[code] ?? code
  );
}

function formatFonte(f) {
  return (
    {
      ACI: "Tabelle ACI",
      COSTO_KM_MANUALE: "Costo al km manuale",
      VALORE_CONVENZIONALE_MANUALE: "Valore convenzionale manuale",
    }[f] ?? f
  );
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseNumOrNull(el) {
  const v = el.value.trim();
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseNumOrZero(el) {
  const v = el.value.trim();
  if (v === "") return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function dataOrNull(el) {
  return el.value ? el.value : null;
}

// ── Navigazione tra i 3 passi ────────────────────────────────────────────

function mostraStep(n) {
  for (let i = 1; i <= 3; i++) {
    $(`step-${i}`).hidden = i !== n;
  }
  document.querySelectorAll("#step-indicator li").forEach((li) => {
    const s = Number(li.dataset.step);
    li.classList.toggle("attivo", s === n);
    li.classList.toggle("completato", s < n);
  });
  if (n === 1) assicuraAciCaricato().catch(() => {}); // errore già mostrato
  window.scrollTo({ top: 0, behavior: "instant" });
}

// ── STEP 1 — valore base ─────────────────────────────────────────────────

function assicuraAciCaricato() {
  if (!aciDataPromise) {
    aciDataPromise = loadAciData().catch((err) => {
      const container = $("aci-risultati");
      container.hidden = false;
      container.innerHTML = `<div class="riquadro errore" style="margin:0;">Errore nel caricamento delle tabelle ACI: ${escapeHtml(err.message)}</div>`;
      throw err;
    });
  }
  return aciDataPromise;
}

function renderRisultatiAci(rows) {
  const container = $("aci-risultati");
  if (rows.length === 0) {
    container.hidden = true;
    container.innerHTML = "";
    return;
  }
  container.hidden = false;
  container.innerHTML = rows
    .map(
      (r) => `
      <button type="button" class="risultato-aci-item" data-id="${escapeHtml(r.id)}">
        <span class="marca-modello">${escapeHtml(r.marca)} ${escapeHtml(r.modello)}</span><br/>
        <span class="dettagli">${labelAlimentazione(r.alimentazione)} · ${r.costoKm.toFixed(4)} €/km · ${escapeHtml(r.categoria)}${r.alimentazioneCerta === false ? " · alimentazione assunta" : ""}</span>
      </button>`
    )
    .join("");
  container.querySelectorAll(".risultato-aci-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const row = rows.find((r) => r.id === btn.dataset.id);
      mostraCardConfermaAci(row);
    });
  });
}

function badgeProduzioneHtml(inProduzione) {
  if (inProduzione === null) return "";
  return inProduzione
    ? '<span class="badge in-produzione">In produzione</span>'
    : '<span class="badge fuori-produzione">Fuori produzione</span>';
}

function avvisoAlimentazioneHtml(row) {
  if (row.alimentazioneCerta !== false) return "";
  return '<div class="riquadro warning non-richiudibile">Alimentazione assunta dalla fonte, non certificata: verificare sul libretto di circolazione.</div>';
}

// Prima del clic su "Conferma": la riga trovata va sempre mostrata per
// conferma esplicita, mai selezionata automaticamente.
function mostraCardConfermaAci(row) {
  const el = $("aci-selezione");
  el.innerHTML = `
    <div class="card-selezione">
      <div class="riga-titolo">
        <strong>${escapeHtml(row.marca)} ${escapeHtml(row.modello)}</strong>
        <span>${badgeProduzioneHtml(row.inProduzione)}</span>
      </div>
      <div class="aiuto">${labelAlimentazione(row.alimentazione)} · ${row.costoKm.toFixed(4)} €/km · ${escapeHtml(row.categoria)} · fonte: ${escapeHtml(row.fileOrigine)}</div>
      ${avvisoAlimentazioneHtml(row)}
      <div class="azioni" style="border-top:none;padding-top:0.6rem;">
        <button type="button" id="btn-annulla-selezione-aci">Annulla</button>
        <button type="button" class="primario" id="btn-conferma-selezione-aci">Conferma questa riga</button>
      </div>
    </div>`;
  $("btn-annulla-selezione-aci").addEventListener("click", () => {
    el.innerHTML = "";
  });
  $("btn-conferma-selezione-aci").addEventListener("click", () => confermaSelezioneAci(row));
}

function confermaSelezioneAci(row) {
  aciSelectedRow = row;
  modalitaValoreBase = "ACI";

  $("aci-risultati").hidden = true;
  $("aci-risultati").innerHTML = "";
  $("aci-search").value = `${row.marca} ${row.modello}`;

  $("alimentazione-select").value = row.alimentazione;
  $("alimentazione-select").disabled = true;
  aggiornaAiutoAlimentazione();

  resetAreaManuale();

  const el = $("aci-selezione");
  el.innerHTML = `
    <div class="card-selezione">
      <div class="riga-titolo"><strong>Selezionato: ${escapeHtml(row.marca)} ${escapeHtml(row.modello)}</strong> ${badgeProduzioneHtml(row.inProduzione)}</div>
      <div class="aiuto">${labelAlimentazione(row.alimentazione)} · ${row.costoKm.toFixed(4)} €/km</div>
      ${avvisoAlimentazioneHtml(row)}
      <button type="button" class="link" id="btn-cambia-selezione-aci">Cambia veicolo</button>
    </div>`;
  $("btn-cambia-selezione-aci").addEventListener("click", () => {
    aciSelectedRow = null;
    $("alimentazione-select").disabled = false;
    aggiornaAiutoAlimentazione();
    el.innerHTML = "";
    $("aci-search").focus();
    aggiornaStatoAvanti();
  });

  aggiornaStatoAvanti();
}

function resetAreaManuale() {
  $("area-manuale").hidden = true;
  $("fonte-costo-km").checked = false;
  $("fonte-valore-conv").checked = false;
  $("campo-costo-km-manuale").hidden = true;
  $("campo-valore-conv-manuale").hidden = true;
  $("costo-km-manuale-input").value = "";
  $("valore-conv-manuale-input").value = "";
  $("nota-fonte-valore").value = "";
}

function attivaModalitaManuale(modo) {
  modalitaValoreBase = modo;
  aciSelectedRow = null;
  $("aci-selezione").innerHTML = "";
  $("campo-costo-km-manuale").hidden = modo !== "COSTO_KM_MANUALE";
  $("campo-valore-conv-manuale").hidden = modo !== "VALORE_CONVENZIONALE_MANUALE";
  $("alimentazione-select").disabled = false;
  aggiornaAiutoAlimentazione();
  aggiornaStatoAvanti();
}

function aggiornaAiutoAlimentazione() {
  $("alimentazione-aiuto").textContent = $("alimentazione-select").disabled
    ? "Sincronizzata con il veicolo selezionato nelle tabelle ACI."
    : "Seleziona l'alimentazione del veicolo di riferimento.";
}

function aggiornaStatoAvanti() {
  const alimentazioneOk = !!$("alimentazione-select").value;
  let valoreOk = false;
  const notaOk = $("nota-fonte-valore").value.trim() !== "";

  if (modalitaValoreBase === "ACI") {
    valoreOk = !!aciSelectedRow;
  } else if (modalitaValoreBase === "COSTO_KM_MANUALE") {
    const v = parseFloat($("costo-km-manuale-input").value);
    valoreOk = Number.isFinite(v) && v > 0 && notaOk;
  } else if (modalitaValoreBase === "VALORE_CONVENZIONALE_MANUALE") {
    const v = parseFloat($("valore-conv-manuale-input").value);
    valoreOk = Number.isFinite(v) && v > 0 && notaOk;
  }

  $("btn-step1-avanti").disabled = !(alimentazioneOk && valoreOk);
}

function raccogliValoreBase() {
  if (modalitaValoreBase === "ACI") {
    return {
      fonteValoreBase: "ACI",
      aciRowId: aciSelectedRow ? aciSelectedRow.id : null,
      costoKm: aciSelectedRow ? aciSelectedRow.costoKm : null,
      valoreConvenzionaleAnnuo: null,
      notaFonteValore: null,
    };
  }
  if (modalitaValoreBase === "COSTO_KM_MANUALE") {
    return {
      fonteValoreBase: "COSTO_KM_MANUALE",
      aciRowId: null,
      costoKm: parseNumOrNull($("costo-km-manuale-input")),
      valoreConvenzionaleAnnuo: null,
      notaFonteValore: $("nota-fonte-valore").value.trim() || null,
    };
  }
  return {
    fonteValoreBase: "VALORE_CONVENZIONALE_MANUALE",
    aciRowId: null,
    costoKm: null,
    valoreConvenzionaleAnnuo: parseNumOrNull($("valore-conv-manuale-input")),
    notaFonteValore: $("nota-fonte-valore").value.trim() || null,
  };
}

function initStep1() {
  const ricercaConDebounce = debounce(async (query) => {
    if (query.trim().length < 2) {
      renderRisultatiAci([]);
      return;
    }
    try {
      const rows = await assicuraAciCaricato();
      renderRisultatiAci(cercaAci(query, rows, 25));
    } catch {
      // errore già mostrato da assicuraAciCaricato()
    }
  }, 180);

  $("aci-search").addEventListener("input", (e) => ricercaConDebounce(e.target.value));

  $("btn-toggle-manuale").addEventListener("click", () => {
    $("area-manuale").hidden = false;
  });

  $("btn-torna-aci").addEventListener("click", () => {
    resetAreaManuale();
    modalitaValoreBase = "ACI";
    if (!aciSelectedRow) {
      $("alimentazione-select").value = "";
      $("alimentazione-select").disabled = false;
      aggiornaAiutoAlimentazione();
    }
    aggiornaStatoAvanti();
  });

  $("fonte-costo-km").addEventListener("change", () => attivaModalitaManuale("COSTO_KM_MANUALE"));
  $("fonte-valore-conv").addEventListener("change", () => attivaModalitaManuale("VALORE_CONVENZIONALE_MANUALE"));

  $("costo-km-manuale-input").addEventListener("input", aggiornaStatoAvanti);
  $("valore-conv-manuale-input").addEventListener("input", aggiornaStatoAvanti);
  $("nota-fonte-valore").addEventListener("input", aggiornaStatoAvanti);
  $("alimentazione-select").addEventListener("change", aggiornaStatoAvanti);

  $("btn-step1-avanti").addEventListener("click", () => mostraStep(2));

  aggiornaAiutoAlimentazione();
}

// ── STEP 2 — dati contrattuali ───────────────────────────────────────────

function initStep2() {
  $("tipo-atto").addEventListener("change", (e) => {
    const mostra = e.target.value === "PROROGA" || e.target.value === "RIASSEGNAZIONE";
    $("blocco-contratto-originario").hidden = !mostra;
  });

  $("btn-step2-indietro").addEventListener("click", () => mostraStep(1));
  $("btn-step2-calcola").addEventListener("click", () => {
    const { input, nota, errore } = allineaPeriodoAllaConsegna(raccogliInput());
    if (input.annoImposta !== null && input.annoImposta !== ANNO_TABELLE_ACI) {
      renderAnnoNonGestito(input.annoImposta);
    } else if (errore) {
      renderPeriodoNonValido(errore);
    } else {
      renderRisultato(calcolaConCasiDubbi(input), nota);
    }
    mostraStep(3);
  });
}

function raccogliInput() {
  const base = raccogliValoreBase();
  const tipoAtto = $("tipo-atto").value;
  const contrattoOriginario =
    tipoAtto === "PROROGA" || tipoAtto === "RIASSEGNAZIONE"
      ? {
          dataOrdineDatore: dataOrNull($("orig-data-ordine")),
          dataStipulaContratto: dataOrNull($("orig-data-stipula")),
          dataConsegnaAlDipendente: dataOrNull($("orig-data-consegna")),
        }
      : null;

  const periodoInizio = dataOrNull($("periodo-inizio"));

  return {
    ...base,
    alimentazione: $("alimentazione-select").value || null,
    co2: parseNumOrNull($("co2-input")),
    dataPrimaImmatricolazione: dataOrNull($("data-immatricolazione")),
    dataOrdineDatore: dataOrNull($("data-ordine")),
    dataStipulaContratto: dataOrNull($("data-stipula")),
    dataConsegnaAlDipendente: dataOrNull($("data-consegna")),
    tipoAtto,
    contrattoOriginario,
    // L'anno d'imposta è ricavato dalla data di inizio periodo, non
    // richiesto come campo separato: evita la classe di errore "campo
    // libero disallineato dal periodo" (lo stesso tipo di errore da
    // transposizione già affrontato per le date del contratto).
    annoImposta: periodoInizio ? Number(periodoInizio.slice(0, 4)) : null,
    dataInizioPeriodo: periodoInizio,
    dataFinePeriodo: dataOrNull($("periodo-fine")),
    accessoriNonAci: document.querySelector('input[name="accessori"]:checked')?.value ?? null,
    sommeTrattenute: parseNumOrZero($("somme-trattenute")),
    altriFringeBenefitAnno: parseNumOrZero($("altri-fringe-benefit")),
    figliFiscalmenteACarico: $("figli-carico").checked,
    qualifica: $("qualifica-select").value,
    usoEsclusivamenteAziendale: $("uso-esclusivo-aziendale").checked,
  };
}

// ── STEP 3 — risultato ───────────────────────────────────────────────────

function renderAlertAnzianita(annoDecorrenzaIso) {
  const oggi = new Date();
  const decorrenza = new Date(`${annoDecorrenzaIso}T00:00:00`);
  const fraDodiciMesi = new Date(oggi);
  fraDodiciMesi.setMonth(fraDodiciMesi.getMonth() + 12);

  let classe;
  let titolo;
  let testo;
  if (decorrenza <= oggi) {
    classe = "errore";
    titolo = "Maggiorazione 50% per anzianità già decorsa";
    testo = `Decorsa dal ${formatDataIt(annoDecorrenzaIso)}: verificare la posizione del lavoratore entro le operazioni di conguaglio.`;
  } else if (decorrenza <= fraDodiciMesi) {
    classe = "warning";
    titolo = "Maggiorazione 50% per anzianità in arrivo";
    testo = `Decorre dal ${formatDataIt(annoDecorrenzaIso)} (entro 12 mesi da oggi).`;
  } else {
    classe = "info";
    titolo = "Decorrenza maggiorazione 50% per anzianità";
    testo = `Decorre dal ${formatDataIt(annoDecorrenzaIso)}.`;
  }
  return `<div class="riquadro ${classe}"><h4>${titolo}</h4><p>${testo}</p></div>`;
}

// Il sito contiene solo le tabelle ACI e le regole del 2026: il 2025 resta
// regolato dalle norme allora vigenti, il 2027 richiede le nuove tabelle.
function renderAnnoNonGestito(anno) {
  $("risultato-contenuto").innerHTML = `
    <div class="riquadro errore non-richiudibile">
      <h4>Periodo del ${anno} non gestito</h4>
      <p>Il calcolatore contiene le tabelle ACI e le regole del ${ANNO_TABELLE_ACI} (D.Lgs. 148/2026). ${
        anno < ANNO_TABELLE_ACI
          ? `Il ${anno} resta regolato dalle norme allora vigenti e non va ricalcolato con queste regole.`
          : `Per il ${anno} servono le tabelle ACI del ${anno}, da caricare nel sito quando vengono pubblicate.`
      }</p>
      <button type="button" class="primario" id="btn-correggi-anno">← Correggi il periodo</button>
    </div>`;
  $("btn-correggi-anno").addEventListener("click", () => mostraStep(2));
}

function renderPeriodoNonValido(testo) {
  $("risultato-contenuto").innerHTML = `
    <div class="riquadro errore non-richiudibile">
      <h4>Periodo precedente alla consegna</h4>
      <p>${escapeHtml(testo)}</p>
      <button type="button" class="primario" id="btn-correggi-periodo">← Correggi le date</button>
    </div>`;
  $("btn-correggi-periodo").addEventListener("click", () => mostraStep(2));
}

// notaPeriodo: testo da mostrare quando il periodo è stato fatto partire
// dalla consegna.
function renderRisultato(calcolo, notaPeriodo = null) {
  const el = $("risultato-contenuto");
  const r = calcolo.risultato;
  const nota = notaPeriodo
    ? `<div class="riquadro warning"><h4>Periodo calcolato dalla consegna</h4><p>${escapeHtml(notaPeriodo)}</p></div>`
    : "";

  if (r.errors.length > 0) {
    const co2Mancante = r.errors.some((e) => e.startsWith("CO2 mancante"));
    if (co2Mancante) {
      el.innerHTML = `
        <div class="riquadro errore non-richiudibile">
          <h4>CO2 necessaria per questo calcolo</h4>
          <p>Questo caso ricade nel regime emissioni (CO2), che le tabelle ACI non riportano per questo veicolo. Torna al passo 1 e inserisci il valore CO2: lo trovi sul libretto di circolazione, secondo quadrante, voce V.7 (g/km).</p>
          <button type="button" class="primario" id="btn-torna-co2">← Torna al passo 1</button>
        </div>`;
      $("btn-torna-co2").addEventListener("click", () => mostraStep(1));
    } else {
      el.innerHTML = `
        <div class="riquadro errore non-richiudibile">
          <h4>Impossibile completare il calcolo</h4>
          <ul>${r.errors.map((e) => `<li>${escapeHtml(messaggioLeggibile(e))}</li>`).join("")}</ul>
        </div>
        <div class="azioni" style="border-top:none;padding-top:0;">
          <button type="button" id="btn-rivedi-valore">← Rivedi il passo 1 (valore base)</button>
          <button type="button" id="btn-rivedi-dati">← Rivedi il passo 2 (dati contrattuali)</button>
        </div>`;
      $("btn-rivedi-valore").addEventListener("click", () => mostraStep(1));
      $("btn-rivedi-dati").addEventListener("click", () => mostraStep(2));
    }
    return;
  }

  const cd = calcolo.casoDubbio;
  if (!cd) {
    const stesso = calcolo.stessoImporto;
    const riga = stesso ? `<p class="aiuto">${escapeHtml(testoStessoImporto(stesso))}</p>` : "";
    el.innerHTML = nota + riga + htmlSingolo(r, Boolean(stesso));
    return;
  }

  // Caso dubbio: il valore più alto e il più basso in vista, la spiegazione
  // sotto e il dettaglio completo di ogni lettura. La lettura proposta è
  // quella usata nei totali dalla pagina di importazione.
  const proposta = letturaScelta(cd);
  const righe = cd.letture
    .map((l) => {
      if (!l.calcolabile) {
        return `<tr><td>${escapeHtml(l.etichetta)}</td><td colspan="5">Non calcolabile: ${escapeHtml(l.motivo)}</td></tr>`;
      }
      const x = l.risultato;
      const magg = [x.maggiorazione50Applicata ? "+50%" : "", x.maggiorazione5Applicata ? "+5%" : ""].filter(Boolean).join(" e ") || "nessuna";
      return `<tr class="${l === proposta ? "scelta" : ""}">
        <td>${escapeHtml(l.etichetta)}${l === proposta ? ' <span class="esito dubbio">proposta</span>' : ""}</td>
        <td>${escapeHtml(nomeRegime(x.regime))} · ${formatPercentUi(x.coefficiente)}</td>
        <td>${magg}</td>
        <td class="num">${formatEuro(x.fringeBenefitPeriodo)}</td>
        <td class="num">${formatEuro(x.fringeBenefitMensilePeriodo)}</td>
        <td>${x.soglia !== null ? `${x.superaSoglia ? "supera" : "non supera"} ${String(x.soglia).replace(/\B(?=(\d{3})+(?!\d))/g, ".")} €` : "—"}</td>
      </tr>`;
    })
    .join("");
  const piuCasi = cd.spiegazioni.length > 1;
  const titolo = piuCasi ? "più punti della norma non chiariti" : cd.spiegazioni[0].titolo;
  const valori = cd.prudente && cd.favorevole && cd.prudente !== cd.favorevole
    ? `<div class="sotto-valori">
        <div>Importo più alto: <strong>${formatEuro(cd.prudente.risultato.fringeBenefitPeriodo)}</strong></div>
        <div>Importo più basso: <strong>${formatEuro(cd.favorevole.risultato.fringeBenefitPeriodo)}</strong></div>
      </div>`
    : "";
  let html = `${nota}<div class="riquadro dubbio">
    <h4>Caso dubbio: ${escapeHtml(titolo)}</h4>
    ${valori}
    <table class="letture">
      <thead><tr><th>Lettura</th><th>Regime</th><th>Maggiorazioni</th><th>Periodo</th><th>Mensile</th><th>Soglia</th></tr></thead>
      <tbody>${righe}</tbody>
    </table>
    ${cd.spiegazioni
      .map(
        (sp) => `<p><strong>Perché è un caso dubbio${piuCasi ? ` · ${escapeHtml(sp.titolo)}` : ""}</strong></p>
        <ul>${sp.perche.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>`
      )
      .join("")}
    <p>La scelta della lettura spetta allo studio. Sotto, il dettaglio completo di ciascuna.</p>
  </div>`;
  for (const l of cd.letture.filter((x) => x.calcolabile)) {
    html += `<details class="dettaglio-lettura"${l === proposta ? " open" : ""}>
      <summary><strong>${escapeHtml(l.etichetta)}</strong>: ${formatEuro(l.risultato.fringeBenefitPeriodo)}</summary>
      ${htmlSingolo(l.risultato, true)}
    </details>`;
  }
  el.innerHTML = html;
}

function nomeRegime(regime) {
  return { A: "Ante luglio 2020", B: "Regime CO2", C: "Per alimentazione", E: "Uso aziendale" }[regime] ?? regime;
}

// Risultato di una singola lettura (o del caso normale). Quando la
// spiegazione è già mostrata a parte, gli avvisi che la ripetono si tolgono.
function htmlSingolo(r, spiegatoAParte = false) {
  let html = "";

  html += `<div class="esito-principale">
    <div class="valore-grande">${formatEuro(r.fringeBenefitPeriodo)}</div>
    <div class="aiuto">Fringe benefit imponibile per il periodo selezionato</div>
    <div class="sotto-valori">
      <div>Mensile di competenza: <strong>${formatEuro(r.fringeBenefitMensilePeriodo)}</strong></div>
      <div>Annuo intero (pre-ragguaglio): <strong>${formatEuro(r.fringeBenefitAnnuoIntero)}</strong></div>
      <div>Giorni: <strong>${r.giorni ?? "—"}</strong></div>
      <div>Mesi di competenza: <strong>${r.mesiCompetenza ?? "—"}</strong></div>
    </div>
  </div>`;

  html += `<div class="griglia-dettaglio">
    <div class="dettaglio-item"><div class="etichetta">Regime</div><div class="valore">${escapeHtml(r.regime)}</div></div>
    <div class="dettaglio-item"><div class="etichetta">Coefficiente</div><div class="valore">${r.coefficiente != null ? formatPercentUi(r.coefficiente) : "—"}</div></div>
    <div class="dettaglio-item"><div class="etichetta">Fonte valore base</div><div class="valore">${formatFonte(r.fonteValoreBase)}</div></div>
    <div class="dettaglio-item"><div class="etichetta">Qualifica</div><div class="valore">${escapeHtml(r.qualifica)}</div></div>
  </div>`;

  if (r.motivazioneRegime) {
    html += `<div class="riquadro info"><h4>Motivazione regime</h4><p>${escapeHtml(r.motivazioneRegime)}</p></div>`;
  }
  if (r.motivazioneCoefficiente) {
    html += `<div class="riquadro info"><h4>Motivazione coefficiente</h4><p>${escapeHtml(r.motivazioneCoefficiente)}</p></div>`;
  }
  if (r.notaFonteValore) {
    html += `<div class="riquadro info"><h4>Nota sulla fonte del valore base</h4><p>${escapeHtml(r.notaFonteValore)}</p></div>`;
  }

  const badges = [];
  if (r.maggiorazione50Applicata) badges.push('<span class="badge attiva">+50% anzianità attiva</span>');
  if (r.maggiorazione5Applicata) badges.push('<span class="badge attiva">+5% accessori attiva</span>');
  if (badges.length) html += `<div>${badges.join(" ")}</div>`;

  if (r.annoDecorrenzaMaggiorazione50) {
    html += renderAlertAnzianita(r.annoDecorrenzaMaggiorazione50);
  }

  if (r.breakdown && r.breakdown.length > 0) {
    html += `<h3>Dettaglio del calcolo</h3>
    <table class="breakdown">
      <thead><tr><th>Passo</th><th>Descrizione</th><th>Operazione</th><th>Valore dopo</th></tr></thead>
      <tbody>
      ${r.breakdown
        .map(
          (b) =>
            `<tr><td>${b.passo}</td><td>${escapeHtml(b.descrizione)}</td><td>${escapeHtml(b.operazione)}</td><td class="valore">${formatEuro(b.valoreDopo)}</td></tr>`
        )
        .join("")}
      </tbody>
    </table>`;
  }

  if (r.eccedenzaNonDeducibile > 0) {
    html += `<div class="riquadro warning"><h4>Eccedenza non deducibile</h4><p>${formatEuro(r.eccedenzaNonDeducibile)} di trattenute non riducono il fringe benefit e vanno valutate separatamente.</p></div>`;
  }

  if (r.soglia !== null) {
    html += `<div class="soglia-box ${r.superaSoglia ? "superata" : "entro"}">
      <strong>Soglia di esenzione: ${formatEuro(r.soglia)}</strong><br/>
      Totale fringe benefit dell'anno (veicolo + altri): ${formatEuro(r.totaleBenefit)}<br/>
      ${
        r.superaSoglia
          ? `Soglia superata: l'intero importo (${formatEuro(r.imponibileDopoSoglia)}) diventa imponibile, non solo l'eccedenza.`
          : "Soglia non superata: nessun importo imponibile per questo limite."
      }
    </div>`;
  }

  const avvisi = (r.warnings ?? []).filter((w) => !spiegatoAParte || !w.startsWith("Caso dubbio"));
  if (avvisi.length > 0) {
    html += `<div class="riquadro warning"><h4>Avvisi da verificare manualmente</h4><ul>${avvisi.map((w) => `<li>${escapeHtml(messaggioLeggibile(w))}</li>`).join("")}</ul></div>`;
  }

  return html;
}

function initStep3() {
  $("btn-step3-indietro").addEventListener("click", () => mostraStep(2));
  $("btn-nuovo-calcolo").addEventListener("click", () => window.location.reload());
}

// ── Avvio ────────────────────────────────────────────────────────────────

function init() {
  initStep1();
  initStep2();
  initStep3();
  mostraStep(1);
}

init();
