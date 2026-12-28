# Fringe benefit auto uso promiscuo — calcolo 2026

Stato: **Fase 1 (motore di calcolo)** completata. **Fase 2A (import dati
ACI)** completata. **Fase 2B (interfaccia)** completata, in attesa di
collaudo manuale (vedi checklist in fondo a questo file).

Normativa di riferimento: art. 51 c.4 lett. a) TUIR come modificato da
L. 207/2024 e dal D.Lgs. 7 agosto 2026 n. 148 ("Decreto Omnibus", GU
n. 185 dell'11/08/2026, in vigore dal 12/08/2026).

## File presenti

- `js/config.js` — parametri normativi e flag interpretativi
- `js/engine.js` — motore di calcolo (funzioni pure, zero DOM)
- `js/casi-dubbi.js` — casi in cui la norma ammette più letture: calcolo di tutte le letture e spiegazione
- `test/cases.js` — unica fonte dei 60 casi di test e dell'asserzione automatica
- `test/run-tests.js` — runner Node senza dipendenze: `node test/run-tests.js`
- `test/engine.test.html` — stesso set di casi eseguibile nel browser
- `data-input/` — i 16 file .xlsx scaricati da aci.it (tabelle ACI 2026), input dell'import
- `tools/import-aci.js` — script di import una tantum: `data-input/*.xlsx` -> `data/aci-2026.json`
- `data/aci-2026.json` — dataset ACI reale (5.130 righe), usato dalla ricerca ACI in Fase 2B
- `js/aci.js` — ricerca fuzzy sul dataset ACI (marca+modello, con debounce)
- `js/periodo.js` — calcolatore manuale: il periodo parte dalla consegna se indicato prima
- `js/ui.js` — orchestrazione del wizard a 3 passi (calcolo tramite `calcolaConCasiDubbi`)
- `index.html` — struttura dei 3 passi (valore base, dati contrattuali, risultato)
- `css/style.css` — stile dello strumento (zero framework, zero CDN)
- `package.json` — `"type": "module"`; `xlsx` come dev dependency solo per `tools/import-aci.js` (vedi sotto)
- `importa.html` + `js/importa-ui.js` — pagina "Importa la scheda compilata dal cliente" (calcolo di tutti i veicoli di una scheda)
- `js/xlsx-writer.js` — scrittura di un file .xlsx a un foglio (report dei veicoli da completare)
- `js/conguaglio.js` — conguaglio di dicembre: differenza tra il valore dell'anno e il già assoggettato
- `js/pdf-report.js` — PDF dei risultati: riepilogo compatto e calcolo dei singoli veicoli
- `js/pdf-writer.js` — scrittura di un file PDF (testi, linee, tabelle) senza librerie
- `js/formato.js` — importi, date ed etichette in italiano, condivisi tra pagina e PDF
- `js/xlsx-reader.js` — lettore minimo di file .xlsx, senza dipendenze (API standard: DecompressionStream, TextDecoder)
- `js/scheda.js` — interpretazione della scheda raccolta dati e preparazione degli input del motore (funzioni pure)
- `test/scheda.test.js` + `test/fixtures/scheda-prova.xlsx` — test dell'importazione: `node test/scheda.test.js`
- `test/pdf.test.js` — test dei PDF: `node test/pdf.test.js`
- `test/conguaglio.test.js` — test del conguaglio: `node test/conguaglio.test.js`

## Importazione della scheda raccolta dati (Fase 3)

`importa.html` legge la "Scheda raccolta dati fringe benefit auto 2026"
compilata dal cliente (un veicolo per colonna, anche su più fogli
"Veicoli", "Veicoli (2)"…) e calcola tutti i veicoli in una volta.

- **Nessun dato in rete:** il file viene letto nel browser da
  `js/xlsx-reader.js`, scritto a mano senza librerie (il pacchetto `xlsx`
  di npm resta escluso dal codice distribuito, vedi sotto).
- **Modello e costo al km:** nella scheda il modello si sceglie dalle voci
  delle tabelle ACI; il foglio "ACI" della scheda collega ogni voce all'Id
  della riga in `data/aci-2026.json`, da cui si prende il costo al km.
  Nessun abbinamento fuzzy. Per i modelli fuori elenco la pagina chiede il
  costo al km del veicolo di riferimento (fonte `COSTO_KM_MANUALE`, con
  nota automatica).
- **Periodo:** dalla data di consegna (o dal 1° gennaio) alla data di
  restituzione (o al 31 dicembre) dell'anno d'imposta indicato nel titolo
  della scheda.
- **Casi non calcolati dal motore:** uso solo aziendale (nessun benefit se
  documentato, altrimenti da verificare), autocarri, altre categorie e uso
  solo privato (valore normale: segnalati per il calcolo manuale, con i
  costi e i km forniti dal cliente).
- **Dati mancanti:** i dati che determinano regime e valore (targa,
  modello, date, tipo di assegnazione, accessori, data dell'ordine per le
  consegne del 2025, CO2 nel regime CO2) bloccano il calcolo del veicolo e
  sono elencati. Le somme addebitate mancanti non lo bloccano: valgono 0,
  con avviso esplicito. Una colonna compilata senza targa si legge lo
  stesso e risulta da completare.
- **Dati sbagliati o incollati:** la convalida di Excel non controlla i
  valori incollati. Restituzione prima della consegna: errore. Date
  inesistenti, fuori dai limiti della scheda (dal 1990) o numeri negativi:
  valore non valido, da correggere. Numeri scritti come testo: "1.200" e
  "1.200,00 €" valgono 1200. Date che lasciano il veicolo fuori dall'anno:
  da confermare. CO2 pari a 0 su un'auto non elettrica: dato mancante; CO2
  fino a 60 g/km su un'auto non ricaricabile, o diversa da 0 su
  un'elettrica: da verificare (solo se il regime CO2 rileva; le moto sono
  escluse).
- **Proroghe:** con "Proroga allo stesso dipendente" e una consegna nel
  corso dell'anno, successiva alla prima concessione, la data scritta è
  spesso quella del rinnovo e i giorni precedenti non vengono contati. Il
  calcolo resta fermo ai dati della scheda; la pagina e il report indicano i
  giorni esclusi e chiedono la data in cui il dipendente ha ricevuto l'auto.
  Nessuna segnalazione se quei giorni sono già in un'altra colonna della
  stessa persona con la stessa auto.
- **Somme addebitate e carburante:** il carburante addebitato al
  dipendente non riduce il fringe benefit (risposta AdE 237/2025 e circ.
  326/1997). Le schede dal 23/12/2026 lo escludono nell'etichetta; con le
  precedenti, se c'è un importo, la pagina ricorda di verificarlo.
- **Soglie di esenzione:** per ogni veicolo la pagina indica se il valore
  del periodo supera 1.000 € e se supera 2.000 € (soglie dell'anno da
  `SOGLIE_ESENZIONE`). Se la stessa persona ha più veicoli nell'anno (per
  esempio auto in preassegnazione e auto definitiva) le soglie si
  verificano sul totale della persona, mostrato anche nella tabella
  "Dipendenti con più veicoli". L'abbinamento è per nome e ignora ordine
  di nome e cognome, maiuscole, accenti e apostrofi (`chiaveNome`): i nomi
  scritti in modo diverso e uniti sono elencati in un avviso, da cui si
  possono tenere separati se sono persone diverse. "Figli a carico" nella scheda è facoltativo e solo
  informativo; gli altri benefit del dipendente non si raccolgono nella
  scheda (si verificano con i dati del cedolino), quindi al motore si
  passa `altriFringeBenefitAnno: 0`.
- **Più file insieme:** si possono caricare più schede in una volta (o
  aggiungerle in seguito); tutte valgono come una sola azienda, perché la
  scheda non contiene la ragione sociale. I totali per dipendente e le
  soglie sommano i veicoli di tutti i file. Un file illeggibile o di un
  altro anno resta nell'elenco con il motivo, senza bloccare gli altri. Un
  file con lo stesso nome di uno già caricato lo sostituisce solo se è una
  nuova versione della stessa scheda (almeno metà delle targhe in comune,
  `confrontaSchede`), con un messaggio che lo dice; altrimenti restano
  entrambi e il secondo diventa "nome.xlsx (2° file)". Il CSV ha la colonna
  "File". Per un'altra azienda si svuota l'elenco.
- **Targhe presenti più volte:** la pagina confronta i periodi. Con giorni
  in comune segnala la stessa auto assegnata a due persone, o un probabile
  doppione se la persona è la stessa, e indica i giorni; senza giorni in
  comune (o con il solo giorno del passaggio) è un normale cambio di
  assegnatario.
- **Conguaglio di dicembre:** una tabella con una riga per dipendente (non
  per veicolo: il cedolino è uno solo) in cui si scrive il fringe benefit
  dell'auto già assoggettato nell'anno. La differenza è il totale 2026
  della persona meno quell'importo; se è negativa va recuperata. Una
  casella vuota non vale zero: senza importo non c'è differenza. Se il
  totale può restare entro 1.000 €, o entro 2.000 € con figli a carico, una
  nota lo ricorda, perché gli altri benefit del cedolino non sono noti. Gli
  importi restano quando si aggiungono o sostituiscono file, ma non sono
  salvati: prima di lasciare la pagina il browser chiede conferma. Se
  inseriti, compaiono nei PDF (nel riepilogo al posto di valore annuo e
  mensile) e nel CSV, una volta sola per persona.
- **PDF:** "Riepilogo compatto" è una tabella con un veicolo per riga, in
  ordine alfabetico per persona, con il totale di chi ha più veicoli.
  "Calcoli di tutti i veicoli" ha una pagina per veicolo (due in alcuni
  casi dubbi) con dati, passaggi, soglie, letture dei casi dubbi e avvisi;
  il collegamento "PDF" in ogni riga scarica solo quel veicolo. Importi e
  letture sono quelli della pagina, comprese le scelte sui casi dubbi. Il
  nome dell'azienda, facoltativo perché la scheda non lo contiene, va
  nell'intestazione e nel nome del file. I PDF nascono nel browser e usano
  i caratteri standard: le lettere fuori dall'alfabeto occidentale perdono
  i segni (ț diventa t).
- **Report dei veicoli da completare:** il pulsante "Veicoli da
  completare o verificare" produce un vero file .xlsx (scritto da `js/xlsx-writer.js`,
  senza librerie) con i soli veicoli da sistemare: situazione, cosa manca
  o va corretto, chi deve intervenire (cliente o studio). Comprende i file
  e i fogli non letti e i veicoli calcolati con un'ipotesi da confermare
  o con un dato da verificare (somme addebitate o rapporto non indicati,
  accessori senza descrizione o pagati dal dipendente, somme addebitate nel
  regime CO2, CO2 impossibile, giorni in comune, proroghe
  con la data del rinnovo). I casi dubbi non ci sono: sono una scelta dello studio.
  Classificazione in `problemiVeicolo` (`js/scheda.js`).
- **Casi dubbi:** vedi la sezione dedicata. Nella tabella compaiono con
  l'importo più alto e il più basso e, sotto, le letture possibili e il
  perché del dubbio. Un'impostazione sopra la tabella, separata per ogni
  tipo di caso, decide quale importo entra nei totali, nelle soglie e nel
  CSV.
- **Anno:** la pagina accetta solo schede del 2026 (anno delle tabelle ACI
  caricate, `ANNO_TABELLE_ACI`).
- **Auto elettriche nel regime CO2:** la scheda non chiede le emissioni;
  si considerano 0 g/km, con avviso.
- **Esportazione:** file CSV per Excel italiano (separatore ";", virgola
  decimale, UTF-8 con BOM), con le celle di testo provenienti dal file del
  cliente neutralizzate contro l'interpretazione come formule.

`test/scheda.test.js` verifica 27 veicoli di prova (tutti i regimi,
proroga e riassegnazione, salvaguardia, fuori elenco, valore normale, uso
aziendale, date incoerenti, dati mancanti, date incollate come testo,
assegnatario ripetuto, i casi dubbi, una preassegnazione) con importi
calcolati a mano e i totali per persona; poi i controlli sui dati
sbagliati, sui nomi, sulle targhe ripetute, sulle proroghe e sui file
omonimi. `test/pdf.test.js` rilegge i PDF degli stessi veicoli e controlla
struttura del file, testi dentro i margini e importi uguali al calcolo.

## Casi dubbi (nessuna prassi AdE sul D.Lgs. 148/2026)

Il motore riconosce quattro situazioni in cui la norma ammette più letture
e le segnala in `casiDubbi`; `js/casi-dubbi.js` ricalcola il veicolo con
tutte le letture. Le pagine mostrano sempre tutti gli importi: la scelta
spetta allo studio, separata per ogni tipo di caso (un'auto può ricadere in
più casi insieme). Nei totali entra, salvo scelta diversa
(`SCELTE_DEFAULT`), l'importo indicato in tabella.

Se tutte le letture sono calcolabili e danno lo stesso valore del periodo e
lo stesso valore annuo, non c'è niente da scegliere: `casoDubbio` è `null`,
`stessoImporto` riporta le letture e le pagine, il PDF del veicolo e la
colonna Note del file dei risultati mostrano una sola riga
(`testoStessoImporto`). Succede con le auto immatricolate prima del
01/07/2020 con CO2 tra 161 e 190 g/km: 50% in entrambi i regimi.

| Caso | Letture | Nei totali | Opzione del motore |
|---|---|---|---|
| Auto ordinata entro il 31/12/2024 con immatricolazione, contratto e consegna nel 2025, elettrica, plug-in o termica oltre 190 g/km (`SALVAGUARDIA_2025`) | percentuali CO2 (comma 48-bis alla lettera) / percentuali per alimentazione se più basse (circ. AdE 10/E/2025) | percentuali CO2 (più alto) | `letturaSalvaguardia2025`: `CO2` (default) / `ALIMENTAZIONE` |
| Contratto stipulato entro il 30/06/2020, auto poi riassegnata ad altro dipendente (`RIASSEGNAZIONE_ANTE_2020`) | il 30% segue il veicolo / la riassegnazione è un nuovo contratto | più alto | `letturaRiassegnazioneAnte2020`: `CONTINUITA` (default) / `NUOVO_CONTRATTO` |
| Auto immatricolata prima del 01/07/2020 che per date ricade nel regime CO2 (`IMMATRICOLATA_ANTE_07_2020`) | regime CO2 / regime per alimentazione | più alto | `letturaImmatricolateAnte2020`: `CO2` (default) / `ALIMENTAZIONE` |
| Contratto stipulato entro il 30/06/2020, forfait 30%, con auto oltre i cinque anni o accessori pagati dall'azienda (`MAGGIORAZIONI_ANTE_2020`) | 30% senza maggiorazioni / 30% con +50% e +5% | più alto | `letturaMaggiorazioniAnte2020`: `NO` (default) / `SI` |

- **Salvaguardia 2025:** il comma 48-bis (art. 1 L. 207/2024, sostituito
  dall'art. 2 c. 3 D.Lgs. 148/2026) conserva le percentuali CO2 per i
  veicoli ordinati entro il 2024 e concessi nel 2025. La circ. 10/E/2025
  ritiene però applicabili le percentuali nuove, se più favorevoli, quando
  immatricolazione, contratto e consegna sono tutti dal 01/01/2025. La
  circolare riguarda le consegne del primo semestre 2025 e il decreto non
  riprende la precisazione. Nei totali valgono le percentuali CO2: il
  decreto è successivo e prevale sulla circolare. Una plug-in senza CO2 è
  quindi da completare.
- **Riassegnazione:** la continuità è prevista espressamente solo per il
  regime transitorio CO2. La proroga allo stesso dipendente non è in dubbio.
- **Immatricolazione:** la "nuova immatricolazione" del regime CO2 è quella
  dal 01/07/2020 (ris. AdE 46/E/2020). Fino al 2025 l'Agenzia applicava a
  queste auto il valore normale; secondo i commenti al D.Lgs. 148/2026 dal
  2026 il forfait vale per tutte le auto in uso promiscuo, senza prassi
  ufficiale.
- **Maggiorazioni:** il decreto le prevede per il regime per alimentazione
  e per quello CO2 (art. 2 c. 1, 3 e 4) e non nomina i contratti fino al
  30/06/2020 (art. 1 c. 633 L. 160/2019).

### Somme trattenute e maggiorazioni (segnalazione)

Il primo periodo della norma determina il valore "al netto delle somme
eventualmente trattenute al dipendente" e le maggiorazioni del 50% e del
5% si applicano ai valori così determinati: alla lettera, le maggiorazioni
colpiscono il valore già netto. Il motore segue la lettura più diffusa
nei commenti (maggiorazioni sul valore lordo, somme sottratte alla fine),
che dà l'importo più alto. Quando ci sono somme trattenute e almeno una
maggiorazione, il risultato riporta in `valoreTrattenuteAlNetto` il valore
secondo la lettura letterale e un avviso con i due importi.

### Accessori pagati dal dipendente e somme addebitate (segnalazioni)

Due avvisi del motore, che non cambiano l'importo:

- **Accessori pagati dal dipendente:** la norma esclude il 5% solo per gli
  accessori "acquistati direttamente" dal lavoratore. Con questa risposta il
  5% non è applicato e l'avviso chiede di controllare che la fattura del
  fornitore sia intestata a lui: con trattenute in busta o pagamento al
  noleggiatore il 5% è dovuto.
- **Somme addebitate nel regime CO2:** l'art. 2 c. 4 D.Lgs. 148/2026
  richiama per questi veicoli solo la maggiorazione per gli accessori, non
  lo scomputo delle somme trattenute per accessori e allestimenti, che la
  risposta AdE 233/2025 escludeva. L'avviso chiede se la cifra comprende
  optional; il motore continua a sottrarla tutta.

Entrambi compaiono nel report dei veicoli da completare o verificare.

## Periodo d'imposta

Il motore rifiuta i periodi d'imposta anteriori al 2026
(`ANNO_IMPOSTA_MINIMO`): le regole del D.Lgs. 148/2026 decorrono dal 2026
e il 2025 resta regolato dalle norme allora vigenti. Le pagine accettano
solo il 2026 (`ANNO_TABELLE_ACI`): per il 2027 vanno caricate le tabelle
ACI 2027. La maggiorazione del 50% decorre comunque non prima del
01/01/2026.

## Import dei dati ACI (Fase 2A)

`tools/import-aci.js` legge i 16 file .xlsx in `data-input/` (tabelle ACI
2026 scaricate da aci.it) e produce `data/aci-2026.json`, il dataset reale
usato dalla ricerca ACI in Fase 2B. Esecuzione: `node tools/import-aci.js`
(ristampa a video il report di verifica ad ogni esecuzione).

**Eccezione alla regola "zero dipendenze":** solo questo script usa il
pacchetto npm `xlsx` (SheetJS), installato come dev dependency
(`npm install --save-dev xlsx`). Serve esclusivamente a leggere i file
Excel in fase di import, gira una tantum sulla macchina dello sviluppatore
e non fa parte del codice distribuito: `index.html` e tutto ciò che gira
nel browser restano a zero dipendenze. `npm audit` segnala una
vulnerabilità nota di livello alto nel pacchetto `xlsx` di npm (prototype
pollution/ReDoS in versioni non aggiornate): accettabile per uno
strumento locale mai eseguito su input non fidato, ma da NON usare per
altri scopi né importare in codice distribuito.

### Cosa contengono davvero le tabelle scaricate (rilevante per la Fase 2B)

Le tabelle ACI 2026 di questo dataset **non riportano mai la CO2 in
g/km**. Ogni riga riporta il costo al km e il fringe benefit annuale
già ricalcolato per ciascuna fascia di coefficiente applicabile a quella
categoria di alimentazione (es. 25/30/50/60% per i veicoli termici,
10/25/30% per gli elettrici, 20/25/30% per i plug-in): non il dato CO2
del veicolo, ma il risultato del calcolo per ciascuna ipotesi di fascia.
Di conseguenza **ogni riga di `data/aci-2026.json` ha `co2: null`**: non
è un dato mancante per errore di import, è un dato assente nella fonte.
Per i veicoli che ricadono nel REGIME_B (coefficiente per fascia di CO2),
il motore richiede comunque il valore CO2 in g/km (vedi T18): la Fase 2B
dovrà quindi prevedere un campo CO2 inserito dal professionista
(es. da libretto di circolazione), non ricavabile dalla riga ACI
selezionata.

### Alimentazione: dedotta dal file di origine, non da una colonna dedicata

Nessun file ha una colonna "alimentazione" per riga. La mappatura usata
(vedi tabella per file in `tools/import-aci.js`, costante `FILES`):

| File (o sezione interna) | alimentazione |
| --- | --- |
| `*-ELETTR-*` | BEV |
| `*-Plug-in-*` | PHEV |
| `*-IBR-BZ-*`, `*-IBR-GA-*` | HEV_MHEV |
| `*-BZ-*` (senza IBR/Plug-in), `*-GA-*` (senza IBR), GPL/METANO | ICE |
| `Autoveicoli-BZ-GPL-e-IBR-BZ-GPL-IN-2026.xlsx` | per sezione interna: "BENZINA-GPL" -> ICE, "IBRIDO BENZINA-GPL" -> HEV_MHEV (unico file che mescola due regole diverse) |
| `Motoveicoli-2026.xlsx` | per sezione interna: CICLOMOTORI ELETTRICI / MOTOCICLI ELETTRICI -> BEV, MOTOCICLI IBRIDO-BENZINA -> HEV_MHEV, CICLOMOTORI / MICROCAR / MOTOCICLI -> **ICE assunto** (nessuna indicazione di alimentazione nel nome sezione) |
| `Autocaravan-2026.xlsx` | **ICE assunto** (nessuna sezione né colonna dedicata) |

Le righe con alimentazione assunta (non certa) sono 195 su 5.130 — tutte
in Motoveicoli (sezioni CICLOMOTORI/MICROCAR/MOTOCICLI) e in Autocaravan.
Non sono state escluse: sono importate con `alimentazione: "ICE"` come
assunzione dichiarata, così come richiesto, e il conteggio è riportato
dallo script ad ogni esecuzione ("Righe con alimentazione ASSUNTA").

Ogni riga di `data/aci-2026.json` porta anche **`alimentazioneCerta:
boolean`**: `true` quando l'alimentazione viene da un nome file o da
un'intestazione di sezione esplicita, `false` per le 195 righe sopra. La
Fase 2B usa questo campo per mostrare un avviso non richiudibile quando
l'utente seleziona una di queste righe.

### Altri scostamenti dallo schema originariamente ipotizzato

- **`allestimento` è sempre `""`**: i file sorgente hanno un'unica colonna
  descrittiva ("Modello", es. "GIULIA 2.0 TURBO Q4 VELOCE 280CV AWD"), non
  colonne separate da unire. Tutta la descrizione resta in `modello`.
- **`inProduzione` è `null` per `Autocaravan-2026.xlsx` e
  `Motoveicoli-2026.xlsx`**: questi due file non hanno alcun suffisso
  IN/OUT (a differenza degli altri 14), quindi lo stato di produzione non
  è deducibile dal nome file. Il campo resta tipato come booleano per gli
  altri file; la Fase 2B dovrà gestire esplicitamente il caso `null` (es.
  non mostrare il badge "in produzione/fuori produzione" per queste due
  categorie, invece di trattare `null` come falsy).
- Il dataset reale conta **16 file**, non 17: nessuna riga è stata esclusa
  per non-mappabilità (0 esclusioni su 5.130 righe lette).

## Interfaccia (Fase 2B)

Wizard a 3 passi, tutto in `index.html` (i 3 pannelli restano sempre nel
DOM, mostrati/nascosti con `[hidden]`: i dati inseriti non si perdono
muovendosi avanti e indietro tra i passi).

1. **Valore base** — ricerca ACI primaria (`js/aci.js`, fuzzy su
   marca+modello con debounce 180ms sui 5.130 righe reali), con
   conferma esplicita della riga trovata (mai selezione automatica);
   avviso non richiudibile quando `alimentazioneCerta === false`;
   nessun badge produzione quando `inProduzione === null`. Le due
   modalità manuali (costo al km / valore convenzionale annuo) sono
   dietro un toggle, visivamente secondarie, con nota di giustificazione
   obbligatoria. Campo CO2 sempre presente, mai obbligatorio a questo
   step.
2. **Dati contrattuali** — date, tipo di atto (con blocco "contratto
   originario" solo per PROROGA/RIASSEGNAZIONE), periodo di calcolo
   (l'anno d'imposta è ricavato dalla data di inizio periodo, non è un
   campo separato: evita la classe di errore da transposizione dei
   campi data adiacenti, lo stesso motivo dei controlli di coerenza
   cronologica del motore), accessori con testo esplicativo, somme
   trattenute (escluso il carburante), altri fringe benefit, qualifica,
   figli a carico, uso esclusivamente aziendale. Se il periodo inizia prima
   della consegna i giorni si contano dalla consegna, con avviso
   (`js/periodo.js`); per la proroga vale la consegna originaria.
3. **Risultato** — tutti i campi restituiti dal motore, breakdown
   passo-passo completo (comprese le righe senza maggiorazioni), badge
   per le maggiorazioni attive, riquadro soglia di esenzione, tutti i
   warning. Alert dedicato sulla decorrenza della maggiorazione 50%
   (confrontata con la data odierna reale, non con l'anno d'imposta):
   rosso se già decorsa, arancione se entro 12 mesi, neutro altrimenti.
   Errori bloccanti: nessun risultato mostrato, elenco ben visibile con
   pulsanti per tornare ai passi 1 o 2 — eccetto l'errore "CO2 mancante"
   (REGIME_B), sostituito da un messaggio dedicato con pulsante diretto
   al passo 1, dati preservati. Nei casi dubbi: tutti gli importi, la
   spiegazione e il dettaglio di ogni lettura.

La percentuale di regime non è mai inseribile a mano: la selezione del
regime e del coefficiente resta sempre del motore (`js/ui.js` chiama
`computeFringeBenefit` senza mai passare `opzioni` che la sovrascriva).

## Intestazioni di colonna nei 16 file sorgente

Elenco completo e deduplicato, per verifica manuale che il CO2 non
compaia in nessun file (prodotto da `tools/import-aci.js` ad ogni
esecuzione, sezione "Intestazioni di colonna per file"):

| File :: foglio | Intestazioni |
| --- | --- |
| Autoveicoli-BZ-IN-2026.xlsx :: Benzina IN | ID Modello, Marca, Modello, COSTO KM 15.000 KM, FRINGE BENEFIT ANNUALE (25% CK), (30% CK), (50% CK), (60% CK) |
| Autoveicoli-BZ-OUT-2026.xlsx :: Benzina OUT | idem |
| Autoveicoli-GA-IN-2026.xlsx :: Gasolio IN | idem |
| Autoveicoli-GA-OUT-2026.xlsx :: Gasolio OUT | idem |
| Autoveicoli-IBR-BZ-IN-2026.xlsx :: Ibr-benzina IN | idem |
| Autoveicoli-IBR-BZ-OUT-2026.xlsx :: Ibr-benzina OUT | idem |
| Autoveicoli-IBR-GA-IN-2026.xlsx :: Ibr-gasolio IN | idem |
| Autoveicoli-IBR-GA-OUT-2026.xlsx :: Ibr-gasolio OUT | idem |
| Autoveicoli-BZ-GPL-METANO-OUT-2026.xlsx :: Gpl Metano OUT | idem |
| Autoveicoli-BZ-GPL-e-IBR-BZ-GPL-IN-2026.xlsx :: bz-Gpl Ibr-bz-gpl IN | idem |
| Autocaravan-2026.xlsx :: Autocaravan | idem |
| Autoveicoli-Plug-in-IN-2026.xlsx :: Plug-in IN | ID Modello, Marca, Modello, COSTO KM 15.000 KM, FRINGE BENEFIT ANNUALE (20% CK), (25% CK), (30% CK) |
| Autoveicoli-Plug-in-OUT-2026.xlsx :: Plug-in OUT | idem |
| Autoveicoli-ELETTR-IN-2026.xlsx :: Elettrico IN | ID Modello, Marca, Modello, COSTO KM 15.000 KM, FRINGE BENEFIT ANNUALE (10% CK), (25% CK), (30% CK) |
| Autoveicoli-ELETTR-OUT-2026.xlsx :: Elettrico OUT | ID Modello, Marca, **MODELLO** (maiuscolo, unico file così), COSTO KM 15.000 KM, FRINGE BENEFIT ANNUALE (10% CK), (25% CK), (30% CK) |
| Motoveicoli-2026.xlsx :: Motoveicoli | ID Modello, Marca, Modello, COSTO KM 15.000 KM, FRINGE BENEFIT ANNUALE (10% CK), (25% CK), (30% CK), (50% CK) |

Nessuna intestazione, in nessun file, contiene "CO2" o "emissioni": la
scelta di co2: null in tutto il dataset non è un'assunzione, è la
lettura diretta delle 16 intestazioni.

## Collaudo manuale

Con il server statico avviato (es. `npx serve` dalla cartella del
progetto, o qualunque server statico: `data/aci-2026.json` viene
richiesto via `fetch`, quindi va servito via HTTP e non aperto come
file locale), verificare a mano:

- [ ] STEP 1, modalità ACI: ricerca (es. "golf"), risultati multipli,
      un solo clic NON seleziona — serve "Conferma questa riga".
- [ ] STEP 1, modalità costo al km manuale: "Avanti" resta disabilitato
      finché costo, nota e alimentazione non sono tutti compilati.
- [ ] STEP 1, modalità valore convenzionale annuo manuale: come sopra,
      e nel breakdown del risultato compare senza moltiplicazione per
      15.000.
- [ ] Una riga ACI con `alimentazioneCerta: false` (es. cercare
      "arca cia8" in Autocaravan, o un modello nelle sezioni
      CICLOMOTORI/MICROCAR/MOTOCICLI di Motoveicoli) → avviso ben
      visibile e non richiudibile.
- [ ] Una riga con `inProduzione: null` (Autocaravan o Motoveicoli) →
      nessun badge "in produzione"/"fuori produzione".
- [ ] tipoAtto = PROROGA o RIASSEGNAZIONE → compaiono i campi del
      contratto originario; con date del contratto in esame anteriori a
      quelle del contratto originario → errore bloccante.
- [ ] Caso REGIME_B (es. consegna 2023, dopo aver impostato una prima
      immatricolazione coerente) con CO2 lasciato vuoto al passo 1 →
      al passo 3 compare il messaggio dedicato ("Questo caso ricade nel
      regime emissioni…"), non il testo tecnico del motore, con
      pulsante che torna al passo 1 mantenendo i dati.
- [ ] Periodo dal 01/01 con consegna successiva → giorni contati dalla
      consegna e avviso; periodo che finisce prima della consegna → errore.
- [ ] Un caso per ciascun warning del motore: casi dubbi, caso di confine, trattenute eccedenti, consegna anteriore alla
      stipula, valore base manuale.
- [ ] Un caso che supera la soglia di esenzione → riquadro soglia in
      evidenza (colore diverso da quello sotto soglia).
- [ ] Un caso con errore bloccante non-CO2 (es. periodo con fine
      anteriore all'inizio) → nessun risultato, elenco errori ben
      visibile, pulsanti per tornare ai passi 1 o 2.

## Fuori scopo (TODO)

- Cruscotto scadenze quinquennio
- Deducibilità 70% art. 164 TUIR e detrazione IVA
- Persistenza
- Regime del valore normale
