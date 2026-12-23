// config.js — parametri normativi e flag interpretativi per il calcolo del
// fringe benefit auto ad uso promiscuo (normativa italiana vigente 2026,
// come modificata dal D.Lgs. 7 agosto 2026 n. 148 "Decreto Omnibus", GU
// n. 185 dell'11/08/2026, in vigore dal 12/08/2026).
//
// Nessuna logica qui dentro: solo costanti e tabelle. La logica sta in
// engine.js. Ogni costante riporta il riferimento normativo o di prassi
// da cui deriva.

// ─────────────────────────────────────────────────────────────────────────
// PASSO 2 — base convenzionale
// ─────────────────────────────────────────────────────────────────────────

// Percorrenza convenzionale annua (km), indipendente dai km effettivi.
// art. 51 c.4 lett. a) TUIR.
export const PERCORRENZA_CONVENZIONALE = 15000;

// ─────────────────────────────────────────────────────────────────────────
// PASSO 6 — ragguaglio ai giorni
// ─────────────────────────────────────────────────────────────────────────

// Giorni convenzionali per il ragguaglio, anche negli anni bisestili.
export const GIORNI_ANNO = 365;

// Giorni massimi ammessi per un periodo di competenza ricadente in un
// singolo anno d'imposta (366 per gli anni bisestili). Oltre questo
// valore il periodo non può ricadere in un solo periodo d'imposta:
// controllo bloccante in validateInput.
export const GIORNI_MASSIMI_PERIODO = 366;

// NOTA: i mesi di competenza NON si ricavano dividendo i giorni per una
// durata media o massima del mese (un periodo 20/01–10/02 è di 22 giorni
// ma interessa 2 mensilità di paga). Si contano i mesi di calendario
// distinti intersecati dal periodo: vedi mesiCalendarioIntersecati() in
// engine.js. Non è un parametro normativo, quindi non c'è una costante.

// ─────────────────────────────────────────────────────────────────────────
// Periodo d'imposta gestito
// ─────────────────────────────────────────────────────────────────────────

// Le regole del D.Lgs. 148/2026 (maggiorazioni del 50% e del 5%,
// salvaguardia estesa al 31/12/2025, soppressione del requisito della
// nuova immatricolazione) decorrono dal periodo d'imposta 2026. Il 2025
// resta regolato dalle norme allora vigenti (salvaguardia al 30/06/2025,
// valore normale per i veicoli non di nuova immatricolazione) e non va
// ricalcolato: il motore lo rifiuta con errore bloccante.
export const ANNO_IMPOSTA_MINIMO = 2026;

// Anno delle tabelle ACI caricate nell'app (data/aci-2026.json). Le pagine
// accettano solo periodi di questo anno: per un altro anno servono le
// tabelle ACI di quell'anno.
export const ANNO_TABELLE_ACI = 2026;

// ─────────────────────────────────────────────────────────────────────────
// Casi dubbi — nessuna prassi AdE sul D.Lgs. 148/2026
// ─────────────────────────────────────────────────────────────────────────

// Ris. AdE 46/E/2020: i "veicoli di nuova immatricolazione" del regime CO2
// (L. 160/2019) sono quelli immatricolati dal 1° luglio 2020. Per i veicoli
// immatricolati prima e assegnati dopo, l'Agenzia escludeva il forfait.
export const IMMATRICOLAZIONE_NUOVA_DAL = "2020-07-01";

// Lettura applicata da computeFringeBenefit quando viene chiamato da solo.
// Le pagine calcolano sempre tutte le letture (js/casi-dubbi.js) e
// mostrano entrambi i valori: questi default servono solo a dare al
// motore un comportamento definito.
// - riassegnazioneAnte2020: veicolo concesso con contratto stipulato entro
//   il 30/06/2020 e riassegnato ad altro dipendente. Il D.Lgs. 148/2026
//   prevede espressamente la continuità alla riassegnazione solo per il
//   regime transitorio CO2 (art. 1 c. 48-bis L. 207/2024).
//     "CONTINUITA"      il regime del 30% segue il veicolo;
//     "NUOVO_CONTRATTO" la riassegnazione è un nuovo contratto: regime
//                       determinato con le date della riassegnazione.
// - immatricolateAnte2020: veicolo immatricolato prima del 1/7/2020 che per
//   le date di concessione ricadrebbe nel regime CO2.
//     "CO2"             regime CO2, come gli altri veicoli concessi nel
//                       periodo;
//     "ALIMENTAZIONE"   regime per alimentazione: il veicolo non è mai
//                       rientrato nel regime CO2 e dal 2026 il requisito
//                       della nuova immatricolazione non c'è più.
// - maggiorazioniAnte2020: contratto stipulato entro il 30/06/2020 (forfait
//   30%, art. 1 c. 633 L. 160/2019). Il D.Lgs. 148/2026 non dice se le
//   maggiorazioni del 50% e del 5% si applicano anche a questo regime.
//     "NO"              30% senza maggiorazioni;
//     "SI"              30% con le maggiorazioni.
// - salvaguardia2025: veicolo ordinato entro il 31/12/2024 con
//   immatricolazione, contratto e consegna nel 2025, per il quale le
//   percentuali per alimentazione sono più basse di quelle CO2 (elettriche,
//   plug-in, termiche oltre 190 g/km).
//     "ALIMENTAZIONE"   percentuali per alimentazione, come ritenuto dalla
//                       circ. AdE 10/E/2025 per le consegne del primo
//                       semestre 2025: è l'unica indicazione ufficiale;
//     "CO2"             percentuali CO2, seguendo alla lettera il comma
//                       48-bis riscritto dal D.Lgs. 148/2026, che non
//                       riprende la precisazione della circolare.
export const LETTURE_DEFAULT_CASI_DUBBI = {
  riassegnazioneAnte2020: "CONTINUITA",
  immatricolateAnte2020: "CO2",
  maggiorazioniAnte2020: "NO",
  salvaguardia2025: "ALIMENTAZIONE",
};

// ─────────────────────────────────────────────────────────────────────────
// PASSO 1 — soglie temporali per la selezione del regime
// ─────────────────────────────────────────────────────────────────────────

// REGIME_A ("ante 2020"): contratti stipulati fino a questa data compresa.
export const REGIME_A_STIPULA_LIMITE = "2020-06-30";

// REGIME_B ("CO2") — finestra "storica": veicoli consegnati in questo
// intervallo (estremi inclusi). art. 51 c.4 lett. a) TUIR, testo vigente
// al 31/12/2024 (L. 160/2019).
export const REGIME_B_CONSEGNA_INIZIO = "2020-07-01";
export const REGIME_B_CONSEGNA_FINE_STORICO = "2024-12-31";

// REGIME_B — finestra di "salvaguardia" per ordini anteriori alla riforma
// ma consegnati dopo. art. 1 c. 48-bis L. 207/2024, come sostituito
// dall'art. 2 c. 3 D.Lgs. 148/2026: il termine di consegna, prima fissato
// al 30 giugno 2025, è stato esteso al 31 dicembre 2025.
export const REGIME_B_SALVAGUARDIA_ORDINE_LIMITE = "2024-12-31";
export const REGIME_B_SALVAGUARDIA_CONSEGNA_INIZIO = "2025-01-01";
export const REGIME_B_SALVAGUARDIA_CONSEGNA_FINE = "2025-12-31";

// Data dalla quale devono cadere immatricolazione, contratto e consegna
// perché un veicolo in salvaguardia rientri anche nella disciplina per
// alimentazione (circ. AdE 10/E/2025): caso dubbio salvaguardia2025.
export const SALVAGUARDIA_REQUISITI_DAL = "2025-01-01";

// REGIME_C — soglie del "caso di confine" (warning interpretativo, non
// incide sul calcolo). Costanti dedicate: NON riusare quelle della
// salvaguardia, che rispondono a una regola diversa.
// La circ. 10/E/2025 richiedeva che immatricolazione, stipula e consegna
// ricadessero tutte nel 2025: il caso di confine ricorre quindi ogni
// volta che la consegna slitta al 2026 con stipula anteriore al 2026.
export const REGIME_C_CONFINE_STIPULA_LIMITE = "2025-12-31";
export const REGIME_C_CONFINE_CONSEGNA_INIZIO = "2026-01-01";

// ─────────────────────────────────────────────────────────────────────────
// PASSO 3 — coefficienti di regime
// ─────────────────────────────────────────────────────────────────────────

// REGIME_A: forfait unico, indipendente da alimentazione e CO2.
export const COEFFICIENTE_ANTE_2020 = 0.30;

// REGIME_B ("CO2"): art. 51 c.4 lett. a) TUIR, testo vigente al 31/12/2024
// (L. 160/2019). Fasce in ordine crescente, "max" incluso nella fascia.
// L'ultima fascia ha max: Infinity: è la fascia residuale per le CO2
// fuori scala, senza la quale la ricerca della fascia restituirebbe
// undefined.
export const FASCE_CO2 = [
  { max: 60, coeff: 0.25 },
  { max: 160, coeff: 0.30 },
  { max: 190, coeff: 0.50 },
  { max: Infinity, coeff: 0.60 },
];

// REGIME_C ("alimentazione"): art. 51 c.4 lett. a) TUIR come modificato da
// L. 207/2024 e confermato da D.Lgs. 148/2026.
export const COEFFICIENTI_ALIMENTAZIONE = {
  BEV: 0.10,
  PHEV: 0.20,
  ICE: 0.50,
  HEV_MHEV: 0.50,
};

// ─────────────────────────────────────────────────────────────────────────
// PASSO 4 — maggiorazione 50% per anzianità
// ─────────────────────────────────────────────────────────────────────────

// Anni dopo la prima immatricolazione oltre i quali scatta la
// maggiorazione. art. 51 c.4 lett. a) TUIR, terzo periodo, D.Lgs.
// 148/2026 (per REGIME_B: art. 2 c. 3 D.Lgs. 148/2026).
// Lettura prevalente della norma ("dopo il 31 dicembre del quinto anno
// successivo a quello di prima immatricolazione"); nessuna prassi AdE
// ancora pubblicata sul D.Lgs. 148/2026.
export const ANNI_SOGLIA_ANZIANITA = 5;

export const MAGGIORAZIONE_ANZIANITA = 1.50;

// La maggiorazione per anzianità è prevista per il REGIME_C (art. 51 c.4
// lett. a) TUIR, terzo periodo) e per il REGIME_B (comma 48-bis, secondo
// periodo). Per il REGIME_A ("ante 2020") la norma tace: caso dubbio
// maggiorazioniAnte2020 (vedi LETTURE_DEFAULT_CASI_DUBBI).

// ─────────────────────────────────────────────────────────────────────────
// PASSO 5 — maggiorazione 5% per accessori e allestimenti extra-ACI
// ─────────────────────────────────────────────────────────────────────────

// art. 51 c.4 lett. a) TUIR, quarto periodo; per il REGIME_B: art. 2 c. 4
// D.Lgs. 148/2026, applicabile dal 1° gennaio 2026.
export const MAGGIORAZIONE_ACCESSORI = 1.05;
export const ANNO_DECORRENZA_MAGG_ACCESSORI = 2026;

// Anche questa maggiorazione non è disciplinata per il REGIME_A ("ante
// 2020"): caso dubbio maggiorazioniAnte2020.

// ─────────────────────────────────────────────────────────────────────────
// PASSO 8 — soglie di esenzione (limiti, non franchigie)
// ─────────────────────────────────────────────────────────────────────────

// Al superamento diventa imponibile l'intero ammontare, non solo
// l'eccedenza.
//
// La L. 207/2024 fissa queste soglie per i periodi d'imposta 2025, 2026 e
// 2027. Oltre il 2027 la disciplina va verificata: in mancanza di una
// voce per l'anno d'imposta il motore emette un ERRORE BLOCCANTE, ed è il
// comportamento voluto — meglio bloccare che applicare in silenzio soglie
// non più vigenti.
export const SOGLIE_ESENZIONE = {
  2025: { base: 1000, conFigli: 2000 },
  2026: { base: 1000, conFigli: 2000 },
  2027: { base: 1000, conFigli: 2000 },
};

// ─────────────────────────────────────────────────────────────────────────
// PASSO 1 — casi di confine (soppressione riferimento a veicoli di nuova
// immatricolazione / contratti dal 1° gennaio 2025 nel primo periodo)
// ─────────────────────────────────────────────────────────────────────────

// Punto interpretativo aperto: prima del D.Lgs. 148/2026 il caso di
// confine (stipula entro il 31/12/2025, consegna dal 01/01/2026)
// ricadeva nel criterio del valore normale (risposta AdE 192/2025). La
// soppressione, nel primo periodo della norma, del richiamo ai veicoli di
// nuova immatricolazione e ai contratti stipulati dal 1° gennaio 2025
// porta ad applicare il forfait per default, ma manca prassi
// confermativa.
//
// Il flag è CABLATO in engine.js (resolveRegime):
//   true  -> il caso di confine produce un warning e il calcolo prosegue
//            con il forfait;
//   false -> il caso di confine produce un ERRORE BLOCCANTE, perché il
//            forfait non sarebbe applicabile e il valore andrebbe
//            determinato secondo il criterio del valore normale, che è
//            fuori dallo scopo di questo strumento.
// È sovrascrivibile per singolo calcolo con
// computeFringeBenefit(input, { applicaForfaitACasiConfine: false }).
export const APPLICA_FORFAIT_A_CASI_CONFINE = true;
