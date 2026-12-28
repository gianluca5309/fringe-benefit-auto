// js/pdf-report.js — PDF dei risultati della pagina di importazione:
// - creaPdfCalcoli: il calcolo di ogni veicolo, uno per pagina;
// - creaPdfRiepilogo: tabella compatta, un veicolo per riga.
//
// Funzioni pure, zero DOM. Ricevono gli esiti di js/scheda.js e un contesto:
// {
//   annoImposta,
//   azienda: testo per l'intestazione, facoltativo,
//   data: data di stampa già formattata,
//   elencoFile: [nomi dei file caricati],
//   nomeFile: funzione esito -> nome del file del veicolo,
//   scelte, separati, totali: gli stessi usati dalla pagina, così gli importi
//     coincidono (vedi risultatoUsato e totaliPerAssegnatario),
//   conguagli: righe di calcolaConguagli (js/conguaglio.js), facoltativo; il
//     conguaglio compare solo se almeno un importo è stato inserito
// }

import { DocumentoPdf, aCapo, larghezzaTesto } from "./pdf-writer.js";
import {
  chiavePersona,
  messaggioLeggibile,
  problemiVeicolo,
  risultatoUsato,
  verificaSoglie,
  VOCE_NON_PRESENTE,
} from "./scheda.js";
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
  percento,
  notaSoglia,
} from "./formato.js";
import { sommaConguagli } from "./conguaglio.js";
import { testoStessoImporto } from "./casi-dubbi.js";
import { SOGLIE_ESENZIONE } from "./config.js";

const COLORI = {
  testo: "#1c2127",
  tenue: "#5b6270",
  accento: "#1a4d8f",
  bordo: "#d5d8dd",
  fondo: "#f0f1f3",
  dubbio: "#4a2a7a",
  dubbioFondo: "#f3ecfb",
  avviso: "#6b4a05",
};

const PIEDE = 40; // spazio riservato in fondo alla pagina
const NOTA_PIEDE = "Calcolo di supporto, da verificare prima dell'uso in busta paga.";

// ── Impaginazione ───────────────────────────────────────────────────────

// Scrive dall'alto verso il basso e passa alla pagina successiva quando lo
// spazio finisce. suNuovaPagina ridisegna l'intestazione di continuazione;
// denso stringe gli spazi, per non sprecare una pagina per poche righe.
class Impaginatore {
  constructor({ titolo, orizzontale = false, margine = 42 }) {
    this.pdf = new DocumentoPdf({ titolo, orizzontale });
    this.sinistra = margine;
    this.destra = this.pdf.larghezza - margine;
    this.larghezza = this.destra - this.sinistra;
    this.alto = margine;
    this.y = margine;
    this.suNuovaPagina = null;
    this.denso = false;
  }

  nuovaPagina() {
    this.pdf.nuovaPagina();
    this.y = this.alto;
    this.suNuovaPagina?.();
  }

  // Passa alla pagina successiva se h non ci sta. Restituisce true se lo fa.
  riserva(h) {
    if (this.y + h <= this.pdf.altezza - PIEDE) return false;
    this.nuovaPagina();
    return true;
  }

  spazio(h) {
    this.y += h;
  }

  // Testo a capo nella larghezza indicata; y avanza sotto l'ultima riga.
  paragrafo(testo, { corpo = 9, grassetto = false, colore = COLORI.testo, x = this.sinistra, larghezza = null, punto = false } = {}) {
    const rientro = punto ? 9 : 0;
    const righe = aCapo(testo, (larghezza ?? this.destra - x) - rientro, corpo, grassetto);
    const passo = corpo * 1.32;
    righe.forEach((riga, i) => {
      this.riserva(passo);
      if (punto && i === 0) this.pdf.testo("•", x, this.y + corpo, { corpo, colore });
      this.pdf.testo(riga, x + rientro, this.y + corpo, { corpo, grassetto, colore });
      this.y += passo;
    });
  }

  // Titolo di sezione: resta sulla stessa pagina di ciò che segue.
  titoletto(testo, { colore = COLORI.accento, seguito = 40 } = {}) {
    this.spazio(this.denso ? 7 : 12);
    this.riserva(18 + seguito);
    this.pdf.testo(testo, this.sinistra, this.y + 10, { corpo: 10.5, grassetto: true, colore });
    this.spazio(this.denso ? 14 : 17);
  }

  // colonne: [{ titolo, larghezza, allinea }]; righe: [{ celle, grassetto,
  // sfondo, colore, unita }]. Una cella è un testo oppure { testo, colonne }
  // se occupa più colonne. unita: la riga resta sulla stessa pagina della
  // successiva. L'intestazione si ripete su ogni pagina.
  tabella({ colonne, righe, corpo = 8.5, margineV = this.denso ? 2.4 : 4 }) {
    const margineO = 5;
    const passo = corpo * 1.25;
    const inizi = colonne.reduce((x, c) => [...x, x[x.length - 1] + c.larghezza], [this.sinistra]);
    const fine = inizi[inizi.length - 1];

    const prepara = (riga) => {
      let col = 0;
      const celle = riga.celle.map((cella) => {
        const { testo, colonne: n = 1 } = cella !== null && typeof cella === "object" ? cella : { testo: cella };
        const da = inizi[col];
        const a = inizi[col + n];
        const allinea = colonne[col].allinea ?? "sinistra";
        col += n;
        return { da, a, allinea, righe: aCapo(testo ?? "", a - da - margineO * 2, corpo, riga.grassetto) };
      });
      return { celle, altezza: Math.max(...celle.map((c) => c.righe.length)) * passo + margineV * 2 };
    };
    const disegna = (riga, { celle, altezza }) => {
      if (riga.sfondo) this.pdf.rettangolo(this.sinistra, this.y, fine - this.sinistra, altezza, { riempi: riga.sfondo });
      for (const c of celle) {
        c.righe.forEach((testo, i) => {
          this.pdf.testo(testo, c.allinea === "destra" ? c.a - margineO : c.da + margineO, this.y + margineV + corpo * 0.95 + i * passo, {
            corpo,
            grassetto: riga.grassetto,
            colore: riga.colore ?? COLORI.testo,
            allinea: c.allinea,
          });
        });
      }
      this.y += altezza;
      this.pdf.linea(this.sinistra, this.y, fine, this.y, { colore: COLORI.bordo, spessore: 0.5 });
    };

    const testata = { celle: colonne.map((c) => c.titolo), grassetto: true, sfondo: COLORI.fondo, colore: COLORI.tenue };
    const misuraTestata = prepara(testata);
    this.riserva(misuraTestata.altezza + 24);
    disegna(testata, misuraTestata);
    const misure = righe.map(prepara);
    righe.forEach((riga, i) => {
      let insieme = misure[i].altezza;
      for (let j = i; righe[j].unita && j + 1 < righe.length; j++) insieme += misure[j + 1].altezza;
      if (this.riserva(insieme)) disegna(testata, misuraTestata);
      disegna(riga, misure[i]);
    });
  }

  piePagina(nota) {
    this.pdf.suOgniPagina((n, totale) => {
      const y = this.pdf.altezza - 26;
      this.pdf.linea(this.sinistra, y - 10, this.destra, y - 10, { colore: COLORI.bordo, spessore: 0.5 });
      this.pdf.testo(nota, this.sinistra, y, { corpo: 7, colore: COLORI.tenue });
      this.pdf.testo(`Pagina ${n} di ${totale}`, this.destra, y, { corpo: 7, colore: COLORI.tenue, allinea: "destra" });
    });
  }
}

// Accorcia un testo perché stia su una riga.
function suUnaRiga(testo, larghezza, corpo, grassetto = false) {
  if (larghezzaTesto(testo, corpo, grassetto) <= larghezza) return testo;
  let n = testo.length;
  while (n > 1 && larghezzaTesto(`${testo.slice(0, n)}…`, corpo, grassetto) > larghezza) n -= 1;
  return `${testo.slice(0, n).trimEnd()}…`;
}

// Intestazione comune: titolo e azienda a sinistra, data e file a destra.
function intestazione(foglio, titolo, ctx, file) {
  const { pdf, sinistra, destra, larghezza } = foglio;
  pdf.testo(titolo, sinistra, foglio.y + 14, { corpo: 15, grassetto: true, colore: COLORI.accento });
  pdf.testo(ctx.data, destra, foglio.y + 12, { corpo: 9, colore: COLORI.tenue, allinea: "destra" });
  foglio.spazio(20);
  if (ctx.azienda) {
    pdf.testo(suUnaRiga(ctx.azienda, larghezza * 0.55, 10.5, true), sinistra, foglio.y + 10, { corpo: 10.5, grassetto: true });
  }
  pdf.testo(suUnaRiga(file, larghezza * (ctx.azienda ? 0.42 : 0.95), 8), destra, foglio.y + 9, {
    corpo: 8,
    colore: COLORI.tenue,
    allinea: "destra",
  });
  foglio.spazio(17);
  pdf.linea(sinistra, foglio.y, destra, foglio.y, { colore: COLORI.accento, spessore: 1 });
  foglio.spazio(10);
}

// Fila di riquadri con etichetta, valore e una nota sotto.
// voci: [{ etichetta, valore, nota, larghezza (quota) }]
function riquadri(foglio, voci, { altezza = 50, corpoValore = 12 } = {}) {
  const spazio = 7;
  const quote = voci.reduce((s, v) => s + (v.quota ?? 1), 0);
  const utile = foglio.larghezza - spazio * (voci.length - 1);
  let x = foglio.sinistra;
  for (const v of voci) {
    const w = (utile * (v.quota ?? 1)) / quote;
    foglio.pdf.rettangolo(x, foglio.y, w, altezza, { riempi: v.sfondo ?? null, bordo: v.bordo ?? COLORI.bordo });
    foglio.pdf.testo(suUnaRiga(v.etichetta, w - 14, 7.5), x + 7, foglio.y + 12, { corpo: 7.5, colore: COLORI.tenue });
    let corpo = v.corpo ?? corpoValore;
    while (corpo > 7 && larghezzaTesto(v.valore, corpo, true) > w - 14) corpo -= 0.5;
    foglio.pdf.testo(v.valore, x + 7, foglio.y + 17 + corpo, { corpo, grassetto: true, colore: v.colore ?? COLORI.testo });
    if (v.nota) {
      foglio.pdf.testo(suUnaRiga(v.nota, w - 14, 7.5), x + 7, foglio.y + altezza - 7, { corpo: 7.5, colore: COLORI.tenue });
    }
    x += w + spazio;
  }
  foglio.spazio(altezza);
}

// ── Dati di un esito ────────────────────────────────────────────────────

function leggiEsito(e, ctx) {
  const calcolato = e.stato === "CALCOLATO";
  const r = calcolato ? risultatoUsato(e, ctx.scelte) : null;
  const cd = calcolato ? e.calcolo?.casoDubbio ?? null : null;
  const gruppo = ctx.totali.get(chiavePersona(e.veicolo.grezzo.nome, ctx.separati));
  const persona = gruppo && gruppo.calcolati + gruppo.daCompletare > 1 ? gruppo : null;
  return {
    d: e.prep.dati,
    r,
    cd,
    lettura: cd?.letture.find((l) => l.risultato === r) ?? null,
    persona,
    soglie: persona ? persona.soglie : r ? verificaSoglie(r.fringeBenefitPeriodo, ctx.annoImposta) : null,
  };
}

function plurale(n, singolare, pluraleTesto) {
  return `${n} ${n === 1 ? singolare : pluraleTesto}`;
}

const giornoMese = (iso) => dataIt(iso).slice(0, 5);

// ── Calcolo di un veicolo ───────────────────────────────────────────────

function campiVeicolo(e, { d, r }, anno) {
  const campi = [
    [e.prep.fuoriElenco ? "Costo al km inserito a mano" : `Costo al km, tabelle ACI ${anno}`, costoKm(d.costoKm)],
    ["Alimentazione", NOMI_ALIMENTAZIONE[d.alimentazione] ?? d.alimentazione],
    ["Prima immatricolazione", dataIt(d.immatricolazione)],
    ["Tipo di assegnazione", d.tipoAssegnazione],
    ["Consegna", dataIt(d.dataConsegna)],
  ];
  if (d.dataRestituzione) campi.push(["Restituzione", dataIt(d.dataRestituzione)]);
  if (d.origConsegna) campi.push(["Prima concessione del veicolo", dataIt(d.origConsegna)]);
  if (r.regime === "B" && d.co2 !== null && d.co2 !== undefined) campi.push(["Emissioni CO2", `${d.co2} g/km`]);
  if (d.accessori) campi.push(["Accessori fuori listino", d.accessori]);
  campi.push(["Somme addebitate", euro(d.sommeAddebitate ?? 0)]);
  if (d.rapporto) campi.push(["Rapporto con l'azienda", d.rapporto]);
  campi.push(["Figli a carico (dalla scheda)", d.figli ?? "non indicato"]);
  return campi;
}

// Coppie etichetta/valore su due colonne.
function elencoCampi(foglio, campi) {
  const corpo = 8.5;
  const passo = corpo * 1.25;
  const spazio = 18;
  const w = (foglio.larghezza - spazio) / 2;
  const etichetta = 126;
  const meta = Math.ceil(campi.length / 2);
  for (let i = 0; i < meta; i++) {
    const coppia = [campi[i], campi[i + meta]].map((c) => c && { nome: c[0], righe: aCapo(c[1], w - etichetta, corpo) });
    const altezza = Math.max(...coppia.map((c) => c?.righe.length ?? 0)) * passo + (foglio.denso ? 3.5 : 5);
    foglio.riserva(altezza);
    coppia.forEach((c, k) => {
      if (!c) return;
      const x = foglio.sinistra + k * (w + spazio);
      foglio.pdf.testo(c.nome, x, foglio.y + corpo + 1, { corpo, colore: COLORI.tenue });
      c.righe.forEach((riga, j) => foglio.pdf.testo(riga, x + etichetta, foglio.y + corpo + 1 + j * passo, { corpo }));
      foglio.pdf.linea(x, foglio.y + altezza, x + w, foglio.y + altezza, { colore: COLORI.bordo, spessore: 0.4 });
    });
    foglio.spazio(altezza);
  }
}

// Differenza su dicembre, sul totale della persona.
function sezioneConguaglio(foglio, c, persona, anno) {
  foglio.titoletto("Conguaglio di dicembre", { seguito: 70 });
  const veicoli = persona ? `, ${plurale(persona.calcolati + persona.daCompletare, "veicolo", "veicoli")}` : "";
  foglio.tabella({
    colonne: [
      { titolo: "Fringe benefit dell'auto", larghezza: foglio.larghezza - 100 },
      { titolo: "Importo", larghezza: 100, allinea: "destra" },
    ],
    righe: [
      { celle: [`Valore ${anno}${veicoli}`, euro(c.totale)] },
      { celle: [`Già assoggettato nei cedolini del ${anno}`, euro(c.gia)] },
      {
        celle: [c.differenza < 0 ? "Assoggettato in più, da recuperare a dicembre" : "Da assoggettare a dicembre", euro(Math.abs(c.differenza))],
        grassetto: true,
        sfondo: COLORI.fondo,
      },
    ],
  });
  const note = [c.daCompletare ? `Parziale: ${plurale(c.daCompletare, "veicolo", "veicoli")} da completare.` : null, notaSoglia(c)].filter(Boolean);
  if (note.length) {
    foglio.spazio(4);
    foglio.paragrafo(note.join(" "), { corpo: 8.5, colore: COLORI.avviso });
  }
}

function sezioneDubbio(foglio, { cd, lettura }, anno) {
  const piuCasi = cd.spiegazioni.length > 1;
  foglio.titoletto(`Caso dubbio: ${piuCasi ? "più punti della norma non chiariti" : cd.spiegazioni[0].titolo}`, {
    colore: COLORI.dubbio,
    seguito: 90,
  });
  foglio.paragrafo("La norma ammette più letture. Nel calcolo e nelle soglie è usata quella evidenziata.");
  foglio.spazio(5);
  foglio.tabella({
    colonne: [
      { titolo: "Lettura", larghezza: 191 },
      { titolo: "Regime", larghezza: 112 },
      { titolo: "Maggiorazioni", larghezza: 70 },
      { titolo: "Valore annuo", larghezza: 70, allinea: "destra" },
      { titolo: `Valore ${anno}`, larghezza: 68, allinea: "destra" },
    ],
    righe: cd.letture.map((l) => {
      if (!l.calcolabile) return { celle: [l.etichetta, { testo: `Non calcolabile. ${l.motivo}`, colonne: 4 }] };
      const r = l.risultato;
      return {
        celle: [
          l.etichetta,
          etichettaRegime(r),
          maggiorazioni(r),
          euro(r.fringeBenefitAnnuoIntero),
          euro(r.fringeBenefitPeriodo),
        ],
        grassetto: l === lettura,
        sfondo: l === lettura ? COLORI.dubbioFondo : null,
      };
    }),
  });
  for (const sp of cd.spiegazioni) {
    foglio.spazio(7);
    foglio.riserva(30);
    foglio.paragrafo(piuCasi ? `Perché è un caso dubbio: ${sp.titolo}` : "Perché è un caso dubbio", { grassetto: true, corpo: 8.5 });
    foglio.spazio(1);
    for (const t of sp.perche) foglio.paragrafo(t, { corpo: 8.5, punto: true });
  }
}

function paginaVeicolo(foglio, e, ctx) {
  const dati = leggiEsito(e, ctx);
  const { d, r, cd, lettura, persona, soglie } = dati;
  const anno = ctx.annoImposta;

  foglio.suNuovaPagina = () => {
    foglio.pdf.testo(`${d.nome ?? "—"} · ${d.targa ?? "—"} (segue)`, foglio.sinistra, foglio.y + 9, { corpo: 9, grassetto: true, colore: COLORI.tenue });
    foglio.spazio(20);
  };
  intestazione(foglio, `Fringe benefit auto ${anno}`, ctx, ctx.nomeFile(e));

  foglio.paragrafo(d.nome ?? "Assegnatario non indicato", { corpo: 14, grassetto: true });
  foglio.paragrafo(`${d.targa ?? "Targa mancante"} · ${descrizioneModello(d) ?? "—"}`, { corpo: 10 });
  foglio.spazio(8);

  const extra = [
    r.maggiorazione50Applicata ? "+50% anzianità" : "",
    r.maggiorazione5Applicata ? "+5% accessori" : "",
  ].filter(Boolean).join(", ");
  riquadri(foglio, [
    {
      etichetta: `Valore ${anno}`,
      valore: euro(r.fringeBenefitPeriodo),
      nota: `${giornoMese(d.periodoInizio)} – ${giornoMese(d.periodoFine)}, ${plurale(r.giorni, "giorno", "giorni")}`,
      quota: 1.35,
      corpo: 17,
      sfondo: "#eaf2fc",
      bordo: "#a9c8ec",
      colore: COLORI.accento,
    },
    { etichetta: "Al mese", valore: euro(r.fringeBenefitMensilePeriodo), nota: `su ${plurale(r.mesiCompetenza, "mese", "mesi")}` },
    { etichetta: "Valore annuo intero", valore: euro(r.fringeBenefitAnnuoIntero), nota: "365 giorni" },
    { etichetta: "Regime", valore: etichettaRegime(r), nota: extra || "nessuna maggiorazione", quota: 1.35, corpo: 10.5 },
  ], { altezza: 56 });
  if (lettura) {
    foglio.spazio(6);
    const ruolo = ruoloLettura(cd, lettura);
    foglio.paragrafo(`Caso dubbio: ${ruolo ? `usato l'importo ${ruolo}. ` : ""}Lettura applicata: ${lettura.etichetta}.`, {
      corpo: 9,
      grassetto: true,
      colore: COLORI.dubbio,
    });
  }

  foglio.titoletto("Dati del veicolo");
  elencoCampi(foglio, campiVeicolo(e, dati, anno));

  foglio.titoletto("Calcolo");
  foglio.tabella({
    colonne: [
      { titolo: "Passaggio", larghezza: 236 },
      { titolo: "Operazione", larghezza: 195 },
      { titolo: "Risultato", larghezza: foglio.larghezza - 431, allinea: "destra" },
    ],
    righe: [
      ...r.breakdown.map((b) => ({ celle: [b.descrizione, b.operazione, euro(b.valoreDopo)] })),
      {
        celle: [{ testo: `Fringe benefit ${anno}`, colonne: 2 }, euro(r.fringeBenefitPeriodo)],
        grassetto: true,
        sfondo: COLORI.fondo,
      },
    ],
  });
  foglio.spazio(7);
  foglio.paragrafo(messaggioLeggibile(r.motivazioneRegime), { corpo: 8.5 });
  foglio.spazio(2);
  foglio.paragrafo(r.motivazioneCoefficiente, { corpo: 8.5 });
  if (e.calcolo?.stessoImporto) {
    foglio.spazio(2);
    foglio.paragrafo(testoStessoImporto(e.calcolo.stessoImporto), { corpo: 8.5 });
  }

  foglio.titoletto("Soglie di esenzione");
  if (persona) {
    foglio.paragrafo(
      `Totale della persona: ${euro(persona.totale)} su ${plurale(persona.calcolati + persona.daCompletare, "veicolo", "veicoli")}` +
        `${persona.daCompletare ? `, di cui ${persona.daCompletare} da completare` : ""}.`
    );
  }
  foglio.paragrafo(
    `Soglia di ${migliaia(soglie.base)} €: ${soglie.superaBase ? "superata" : "non superata"}. ` +
      `Soglia di ${migliaia(soglie.conFigli)} €, con figli a carico: ${soglie.superaConFigli ? "superata" : "non superata"}.`
  );
  foglio.paragrafo("Si verificano sul totale dei benefit dell'anno del dipendente, compresi quelli del cedolino.", {
    corpo: 8.5,
    colore: COLORI.tenue,
  });

  const conguaglio = ctx.conguagli?.find((c) => c.indici.includes(e.indice));
  if (conguaglio && conguaglio.gia !== null) sezioneConguaglio(foglio, conguaglio, persona, anno);

  if (cd) sezioneDubbio(foglio, dati, anno);

  if (e.avvisi.length) {
    foglio.titoletto("Avvisi", { colore: COLORI.avviso, seguito: 24 });
    for (const a of e.avvisi) foglio.paragrafo(a, { corpo: 8.5, punto: true });
  }
}

// Un veicolo sta di norma in una pagina; se va oltre di poco si stringono gli
// spazi, altrimenti prosegue sulla seconda con la spaziatura normale.
function serveDenso(e, ctx) {
  const pagine = (denso) => {
    const prova = new Impaginatore({ titolo: "" });
    prova.denso = denso;
    paginaVeicolo(prova, e, ctx);
    return prova.pdf.pagine.length;
  };
  return pagine(false) > 1 && pagine(true) === 1;
}

// PDF con il calcolo dei veicoli indicati, uno per pagina (alcuni casi dubbi
// ne occupano due), nello stesso ordine del riepilogo. Solo i veicoli
// calcolati.
export function creaPdfCalcoli(esiti, ctx) {
  const calcolati = gruppiPerPersona(esiti, ctx)
    .flatMap((g) => g.esiti)
    .filter((e) => e.stato === "CALCOLATO");
  const uno = calcolati.length === 1 ? calcolati[0].prep.dati : null;
  const foglio = new Impaginatore({
    titolo: [`Fringe benefit auto ${ctx.annoImposta}`, uno ? uno.nome : ctx.azienda, uno?.targa].filter(Boolean).join(" - "),
  });
  calcolati.forEach((e, i) => {
    if (i > 0) {
      foglio.suNuovaPagina = null;
      foglio.nuovaPagina();
    }
    foglio.denso = serveDenso(e, ctx);
    paginaVeicolo(foglio, e, ctx);
  });
  foglio.piePagina(`${NOTA_PIEDE} Costi al km delle tabelle ACI ${ctx.annoImposta}.`);
  return foglio.pdf.salva();
}

// ── Riepilogo ───────────────────────────────────────────────────────────

// Testi abbreviati perché ogni veicolo stia di norma su una riga.
function regimeCompatto(r) {
  const nome = { A: "Ante 7/2020", B: "CO2", C: "Alimentazione" }[r.regime];
  return `${nome} ${percento(r.coefficiente)}${r.maggiorazione50Applicata ? " +50%" : ""}${r.maggiorazione5Applicata ? " +5%" : ""}`;
}

// Modello senza l'alimentazione ("… · benzina"), che è già nel nome ACI o
// si ricava dal regime.
function modelloCompatto(d) {
  const testo = descrizioneModello(d);
  if (testo === null) return "—";
  return d.modello === VOCE_NON_PRESENTE ? testo : testo.replace(/ · [^·(]+?(?= \(voce|$)/, "");
}

function esitoSoglie(s) {
  if (s.superaConFigli) return `Oltre ${migliaia(s.conFigli)} €`;
  return `${s.superaBase ? "Oltre" : "Entro"} ${migliaia(s.base)} €`;
}

// Nota di un veicolo calcolato.
function notaCompatta(e, { cd, lettura }) {
  const ruolo = cd ? ruoloLettura(cd, lettura) : "";
  return [
    cd ? `Caso dubbio${ruolo ? `, ${ruolo}` : ""}` : "",
    problemiVeicolo(e) ? "Dati da confermare" : "",
  ].filter(Boolean).join(". ");
}

// Perché un veicolo non è calcolato.
function motivoNonCalcolato(e) {
  return problemiVeicolo(e)?.situazione ?? "Uso solo aziendale: nessun benefit";
}

// Veicoli raggruppati per persona, in ordine alfabetico; i veicoli della
// stessa persona sono vicini e in ordine di consegna.
function gruppiPerPersona(esiti, ctx) {
  const gruppi = new Map();
  for (const e of esiti) {
    const k = chiavePersona(e.veicolo.grezzo.nome, ctx.separati) || `senza nome ${e.indice}`;
    if (!gruppi.has(k)) gruppi.set(k, { chiave: k, nome: e.prep.dati.nome ?? null, persona: ctx.totali.get(k) ?? null, esiti: [] });
    gruppi.get(k).esiti.push(e);
  }
  const consegna = (e) => e.prep.dati.dataConsegna ?? "9999";
  for (const g of gruppi.values()) g.esiti.sort((a, b) => consegna(a).localeCompare(consegna(b)) || a.indice - b.indice);
  return [...gruppi.values()].sort((a, b) => {
    if (a.nome === null || b.nome === null) return (a.nome === null) - (b.nome === null);
    return a.nome.localeCompare(b.nome, "it", { sensitivity: "base" });
  });
}

// Numeri del riepilogo, gli stessi della pagina.
export function contaEsiti(esiti, ctx) {
  const calcolati = esiti.filter((e) => e.stato === "CALCOLATO");
  const daVedere = esiti.filter((e) => problemiVeicolo(e));
  const totale = calcolati.reduce((s, e) => s + risultatoUsato(e, ctx.scelte).fringeBenefitPeriodo, 0);
  return {
    veicoli: esiti.length,
    calcolati: calcolati.length,
    daVedere: daVedere.length,
    giaCalcolati: daVedere.filter((e) => e.stato === "CALCOLATO").length,
    dubbi: calcolati.filter((e) => e.calcolo?.casoDubbio).length,
    totale: Math.round(totale * 100) / 100,
  };
}

// PDF con tutti i veicoli in una tabella. Le righe si stringono solo se così
// si risparmia una pagina.
export function creaPdfRiepilogo(esiti, ctx) {
  const prove = [2.6, 2, 1.4].map((margineV) => componiRiepilogo(esiti, ctx, margineV));
  const minimo = Math.min(...prove.map((p) => p.pdf.pagine.length));
  const foglio = prove.find((p) => p.pdf.pagine.length === minimo);
  foglio.piePagina(NOTA_PIEDE);
  return foglio.pdf.salva();
}

function componiRiepilogo(esiti, ctx, margineV) {
  const anno = ctx.annoImposta;
  const titolo = `Riepilogo fringe benefit auto ${anno}`;
  const foglio = new Impaginatore({
    titolo: [titolo, ctx.azienda].filter(Boolean).join(" - "),
    orizzontale: true,
    margine: 28,
  });
  const file = ctx.elencoFile.length === 1 ? ctx.elencoFile[0] : `${ctx.elencoFile.length} file: ${ctx.elencoFile.join(", ")}`;
  intestazione(foglio, titolo, ctx, file);
  foglio.suNuovaPagina = () => {
    foglio.pdf.testo([titolo, ctx.azienda].filter(Boolean).join(" · "), foglio.sinistra, foglio.y + 9, {
      corpo: 9,
      grassetto: true,
      colore: COLORI.tenue,
    });
    foglio.spazio(17);
  };

  // Con il conguaglio le colonne del già assoggettato e di dicembre prendono
  // il posto di valore annuo e mensile, che restano nei PDF singoli.
  const somme = ctx.conguagli ? sommaConguagli(ctx.conguagli) : null;
  const conConguaglio = somme !== null && somme.inseriti > 0;
  const perChiave = new Map(conConguaglio ? ctx.conguagli.map((c) => [c.chiave, c]) : []);
  // Celle degli importi: [valore annuo, valore, mensile] oppure [valore, già
  // assoggettato, dicembre].
  const importi = ({ annuo = "", valore, mensile = "", c = null }) =>
    conConguaglio ? [valore, c ? euro(c.gia) : "", c ? euro(c.differenza) : ""] : [annuo, valore, mensile];

  const n = contaEsiti(esiti, ctx);
  riquadri(
    foglio,
    [
      { etichetta: "Veicoli", valore: String(n.veicoli) },
      { etichetta: "Calcolati", valore: String(n.calcolati) },
      {
        etichetta: "Da completare o verificare",
        valore: `${n.daVedere}${n.giaCalcolati ? ` (${n.giaCalcolati} già calcolat${n.giaCalcolati === 1 ? "o" : "i"})` : ""}`,
        quota: 1.3,
      },
      ...(n.dubbi ? [{ etichetta: "Casi dubbi", valore: String(n.dubbi) }] : []),
      {
        etichetta: `Totale ${anno}, veicoli calcolati`,
        valore: euro(n.totale),
        quota: 1.4,
        sfondo: "#eaf2fc",
        bordo: "#a9c8ec",
        colore: COLORI.accento,
      },
      ...(conConguaglio
        ? [{ etichetta: `Differenza su dicembre (${somme.inseriti} su ${somme.dipendenti} dipendenti)`, valore: euro(somme.differenza), quota: 1.7 }]
        : []),
    ],
    { altezza: 34, corpoValore: 11 }
  );
  foglio.spazio(9);

  const righe = [];
  for (const g of gruppiPerPersona(esiti, ctx)) {
    const piuVeicoli = g.persona && g.persona.calcolati + g.persona.daCompletare > 1;
    for (const e of g.esiti) {
      const dati = leggiEsito(e, ctx);
      const { d, r, soglie } = dati;
      const inizio = [d.nome ?? "Nome mancante", d.targa ?? "Manca", modelloCompatto(d)];
      righe.push({
        celle: r
          ? [
              ...inizio,
              regimeCompatto(r),
              `${giornoMese(d.periodoInizio)} – ${giornoMese(d.periodoFine)}`,
              ...importi({
                annuo: euro(r.fringeBenefitAnnuoIntero),
                valore: euro(r.fringeBenefitPeriodo),
                mensile: euro(r.fringeBenefitMensilePeriodo),
                c: piuVeicoli ? null : perChiave.get(g.chiave),
              }),
              piuVeicoli ? "vedi totale" : esitoSoglie(soglie),
              notaCompatta(e, dati),
            ]
          : [...inizio, { testo: motivoNonCalcolato(e), colonne: 7 }],
        colore: r ? COLORI.testo : problemiVeicolo(e) ? COLORI.avviso : COLORI.tenue,
      });
    }
    if (piuVeicoli) {
      righe[righe.length - 1].unita = true; // il totale resta con i suoi veicoli
      const { calcolati, daCompletare, totale, soglie } = g.persona;
      righe.push({
        celle: [
          { testo: `Totale ${g.persona.nome}, ${plurale(calcolati + daCompletare, "veicolo", "veicoli")}`, colonne: 5 },
          ...importi({ valore: euro(totale), c: perChiave.get(g.chiave) }),
          esitoSoglie(soglie),
          daCompletare ? `Parziale, ${daCompletare} da completare` : "",
        ],
        grassetto: true,
        sfondo: "#f7f8fa",
      });
    }
  }
  if (righe.length) righe[righe.length - 1].unita = true;
  righe.push({
    celle: [
      { testo: `Totale fringe benefit ${anno}`, colonne: 5 },
      ...importi({ valore: euro(n.totale), c: somme }),
      { testo: conConguaglio && somme.daRecuperare > 0 ? `Da recuperare ${euro(somme.daRecuperare)}` : "", colonne: 2 },
    ],
    grassetto: true,
    sfondo: COLORI.fondo,
  });

  const fisse = [
    { titolo: "Assegnatario", larghezza: 110 },
    { titolo: "Targa", larghezza: 48 },
    { titolo: "Modello", larghezza: 153 },
    { titolo: "Regime", larghezza: 97 },
    { titolo: `Periodo ${anno}`, larghezza: 63 },
    ...(conConguaglio
      ? [`Valore ${anno}`, "Già assogg.", "A dicembre"]
      : ["Valore annuo", `Valore ${anno}`, "Al mese"]
    ).map((titolo) => ({ titolo, larghezza: 56, allinea: "destra" })),
    { titolo: "Soglie", larghezza: 56 },
  ];
  const note = foglio.larghezza - fisse.reduce((s, c) => s + c.larghezza, 0);
  foglio.tabella({ colonne: [...fisse, { titolo: "Note", larghezza: note }], righe, corpo: 7.5, margineV });

  const risultati = esiti.filter((e) => e.stato === "CALCOLATO").map((e) => risultatoUsato(e, ctx.scelte));
  const legenda = [
    risultati.some((r) => r.maggiorazione50Applicata) ? "+50%: auto oltre il quinto anno dall'immatricolazione." : "",
    risultati.some((r) => r.maggiorazione5Applicata) ? "+5%: accessori pagati dall'azienda." : "",
    "Soglie: verificate sul totale dei veicoli di ogni persona, a cui vanno aggiunti gli altri benefit del cedolino. " +
      `Quella di ${migliaia(SOGLIE_ESENZIONE[anno].conFigli)} € vale solo con figli a carico.`,
    conConguaglio
      ? "A dicembre: valore dell'anno meno il già assoggettato, per dipendente; un importo negativo va recuperato e il trattino indica che manca il già assoggettato. " +
        "Se il totale resta entro la soglia che spetta, non c'è niente da assoggettare e il già assoggettato va recuperato."
      : "",
    n.dubbi ? "Casi dubbi: la norma ammette più letture. Gli altri importi e la spiegazione sono nel PDF del singolo veicolo." : "",
  ].filter(Boolean);
  foglio.spazio(6);
  foglio.paragrafo(legenda.join(" "), { corpo: 7.5, colore: COLORI.tenue });
  return foglio;
}
