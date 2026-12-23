# Biblioteca — guida per il manutentore

Web-app per iPhone che cataloga i libri: scansione del **codice a barre** o della **copertina**, dati da archivi (Google Books, Open Library, OPAC SBN) e AI (Claude), salvataggio in un **Google Sheet**.

- Design: [docs/superpowers/specs/2026-12-01-app-libri-design.md](docs/superpowers/specs/2026-12-01-app-libri-design.md)
- Piano: [docs/superpowers/plans/2026-12-01-app-libri.md](docs/superpowers/plans/2026-12-01-app-libri.md)

```
web/       app per il telefono (Vite, JavaScript)
backend/   servizio Google Apps Script (esbuild → backend/dist/Code.js)
shared/    logica comune (ISBN, campi, doppioni, ordinamenti)
tests/     test automatici (Vitest)
```

Comandi utili: `npm test` (tutti i test), `npm run build:web` (crea `dist/`), `npm run build:backend` (crea `backend/dist/`).

---

## Installazione (una volta sola)

Servono: Node 20+, **Git** (`winget install Git.Git`), un account Google, un account GitHub e un account Claude API.

### 1. Il Google Sheet
1. Crea un nuovo Google Sheet, per esempio "Biblioteca".
2. Nella **prima scheda** scrivi in riga 1 queste intestazioni, una per colonna, esattamente così:
   `ID` · `Titolo e sottotitolo` · `Autore` · `ISBN` · `Genere` · `Copertina` · `Trama` · `Traduttore` · `Editore` · `Collana` · `Anno` · `Edizione` · `Lingua` · `Numero pagine` · `Classificazione Dewey` · `Fonte dei dati` · `Data di inserimento` · `Campi suggeriti`
   - L'app trova le colonne **per nome**: puoi spostarle e aggiungerne altre (es. "Note"), ma **non rinominarle né eliminarle**. Se ne manca una, l'app si ferma e ti dice quale.
3. Formatta la colonna **ISBN** come *Testo normale* (Formato › Numero › Testo normale).
4. Aggiungi una seconda scheda chiamata **`Generi`**: nella colonna A, un genere per riga, senza intestazione. Elenco iniziale suggerito:
   Romanzo · Racconti · Poesia · Teatro · Saggio · Storia · Biografia · Filosofia · Religione · Arte · Scienze · Viaggi · Ragazzi · Fumetti · Gialli · Fantascienza · Classici
5. Copia l'**ID del foglio** dall'URL: `docs.google.com/spreadsheets/d/<QUESTO>/edit`.

### 2. La cartella delle copertine
Crea in Google Drive una cartella **`Copertine`** e copia il suo ID dall'URL: `drive.google.com/drive/folders/<QUESTO>`.

### 3. Chiave Google Books (gratuita)
Su [console.cloud.google.com](https://console.cloud.google.com): crea un progetto, attiva **Books API** e crea una **chiave API** (Credenziali › Crea credenziali › Chiave API). Senza chiave Google limita le richieste.

### 4. Chiave Claude API
Su [platform.claude.com](https://platform.claude.com): crea una chiave API e carica **5–10 €** di credito (stima: ~4–6 € per 1.000 libri). Controlla la data di scadenza del credito prepagato. Se il credito finisce, l'app funziona lo stesso: codice a barre e archivi restano, si perde solo il riconoscimento della copertina.

### 5. Il backend (Apps Script)
Dalla cartella del progetto:

```powershell
npm install
```
```powershell
npx clasp login
```

Attiva "Google Apps Script API" su [script.google.com/home/usersettings](https://script.google.com/home/usersettings), poi:

```powershell
npx clasp create --type standalone --title "Biblioteca backend" --rootDir backend/dist
```
clasp mette il file `.clasp.json` dentro `backend/dist/`: spostalo nella cartella principale del progetto (il suo `rootDir` è relativo a dove si trova):

```powershell
Move-Item backend/dist/.clasp.json .clasp.json
```
```powershell
npm run build:backend
```
```powershell
npx clasp push --force
```

### 6. Le impostazioni segrete del backend
Apri il progetto (`npx clasp open`) › Impostazioni progetto › **Proprietà script**, e aggiungi:

| Proprietà | Valore |
|---|---|
| `SECRET` | un codice casuale di almeno 32 caratteri (lo inserirai anche sul telefono) |
| `ANTHROPIC_API_KEY` | la chiave Claude |
| `GOOGLE_BOOKS_KEY` | la chiave Google Books |
| `SHEET_ID` | l'ID del foglio |
| `DRIVE_FOLDER_ID` | l'ID della cartella Copertine |
| `MODEL_VISION` | *(facoltativa)* predefinito `claude-sonnet-5-5` (copertina, Dewey, genere) |
| `MODEL_TEXT` | *(facoltativa)* predefinito `claude-haiku-5-5` (trama) |

Per generare il codice segreto in PowerShell:

```powershell
-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 40 | ForEach-Object {[char]$_})
```

### 7. Pubblica il backend come web app
Nell'editor Apps Script: **Esegui il deployment › Nuovo deployment › App web**.
- Esegui come: **Me**
- Chi ha accesso: **Chiunque**

Autorizza i permessi (foglio, Drive, richieste esterne) e copia l'**URL** che finisce con `/exec`.

> **Aggiornamenti futuri del backend:** `npm run build:backend` → `npx clasp push --force` → *Gestisci deployment › Modifica (matita) › Versione: Nuova versione*. Così l'URL **non cambia** e il telefono continua a funzionare. Non creare un nuovo deployment: il nuovo URL andrebbe reinserito sul telefono.

### 8. Pubblica la web-app (GitHub Pages)
1. Crea un repository **pubblico** su GitHub (le Pages gratuite richiedono un repository pubblico). Nel codice non c'è nessun segreto: chiavi e codice restano nelle Proprietà script.
2. Dalla cartella del progetto:
   ```powershell
   git init -b main
   ```
   ```powershell
   git add -A
   ```
   ```powershell
   git commit -m "Prima versione"
   ```
   ```powershell
   git remote add origin https://github.com/<utente>/<repo>.git
   ```
   ```powershell
   git push -u origin main
   ```
3. Su GitHub: Settings › Pages › Source: **GitHub Actions**. A ogni push il workflow `.github/workflows/pages.yml` esegue i test, crea l'app e la pubblica su `https://<utente>.github.io/<repo>/`.

### 9. Sull'iPhone di tuo papà
1. Apri in **Safari** l'indirizzo di GitHub Pages.
2. Tocca **Condividi › Aggiungi alla schermata Home**.
3. Apri l'app dall'icona "Biblioteca" › **Impostazioni**: incolla l'URL `/exec` e il codice segreto › **Salva**. Deve comparire "Collegamento riuscito".
4. La prima scansione chiede il permesso per la fotocamera: rispondi **Consenti**. Se l'hai negato: Impostazioni iPhone › Safari › Fotocamera › Consenti.

---

## Manutenzione

- **Correggere dati:** modifica direttamente il foglio. L'app legge le modifiche alla successiva apertura della Biblioteca.
- **Colonna "Campi suggeriti":** elenca i campi che arrivano dall'AI o da un'edizione incerta (libro senza ISBN). Ti serve per sapere quanto fidarti di un dato.
- **Generi:** aggiungi o togli voci nella scheda `Generi`. L'AI propone solo generi di quell'elenco.
- **Autori:** l'ordinamento usa il cognome. "Cognome, Nome" è sempre interpretato bene; "Nome Cognome" usa l'ultima parola, quindi per cognomi composti conviene scrivere "Tomasi di Lampedusa, Giuseppe".
- **Scheda `Dewey`:** creata dal servizio da sola. Colonna A codice, colonna B nome del settore (es. `850 | Letterature italiana…`), compilata dall'AI solo per i codici nuovi. Puoi **correggere i nomi**: valgono per tutti i libri e non vengono mai sovrascritti. Un nome **`?`** significa "l'AI non lo conosce": sostituiscilo con il nome giusto quando vuoi. Il pulsante **Impostazioni › Completa nomi Dewey** riempie i nomi mancanti per i libri già salvati.
- **Scheda completa SBN:** per i libri che il catalogo nazionale conosce, l'app prende da SBN pagine, collana, traduttore e la **Dewey assegnata dai bibliotecari** (ha la precedenza su quella dell'AI). Il pulsante **Impostazioni › Completa dati da SBN** fa lo stesso per i libri già salvati: riempie solo i campi vuoti, ripulisce autori (toglie le date: "Zaccagnini, Guido <1952-2022>" → "Zaccagnini, Guido") e lingue, per le Dewey stimate dall'AI diverse da quelle SBN mostra un elenco da confermare libro per libro, e per i libri ancora senza Dewey o genere li chiede all'AI (segnati in "Campi suggeriti").
- **Scansione rapida:** interruttore nella schermata Codice. I codici vanno in una coda sul telefono (`localStorage`, resta anche chiudendo l'app) e le schede si preparano mentre l'app è aperta. Nel foglio entrano solo quando si salvano dalla **Coda**. I salvataggi passano uno alla volta (`LockService`).
- **Copertina mancante o sbagliata:** apri il libro, tocca **Fotografa copertina**, controlla la cornice (gli angoli si trascinano) e poi **Salva modifiche**. Il ritaglio avviene sul telefono. La foto va nella cartella Drive `Copertine` e sostituisce il link nel foglio (nessun costo AI).
- **Scheda `Controlli`:** creata dal servizio. Ricorda i libri già cercati su SBN o già chiesti all'AI dal pulsante **Completa dati da SBN**, che così lavora solo sui libri nuovi o incompleti (importante con migliaia di libri: Google concede 20.000 richieste esterne al giorno). Cancellarla = al prossimo pulsante si ricontrolla tutto.
- **Copia del catalogo sul telefono:** in IndexedDB (regge decine di migliaia di libri) e scaricata di nuovo solo se il foglio è cambiato. Le correzioni fatte a mano nel foglio arrivano al telefono al successivo aggiornamento (se fatte entro 2 minuti da un salvataggio dell'app, al cambiamento successivo).
- **Cambiare modello AI:** modifica `MODEL_VISION` / `MODEL_TEXT` nelle Proprietà script. Non serve aggiornare l'app.
- **Aggiornamenti dell'app:** il telefono li vede alla **seconda** apertura dopo la pubblicazione, perché l'app si apre prima dalla copia salvata (così funziona anche senza rete).

---

## Collaudo su iPhone

Da completare dopo l'installazione: segna ✓ o annota cosa non va.

- [ ] Libro recente con codice a barre: scheda in ≤ 3 s, campi gialli/rossi corretti, salvataggio, riga nello Sheet con ISBN come testo.
- [ ] Stesso libro scansionato di nuovo → "Ce l'hai già". Ripeti in **modalità aereo**: deve rispondere lo stesso.
- [ ] Libro vecchio senza codice, modalità **Copertina**: scatto automatico senza toccare, titolo e autore entro ~10 s, campi di edizione in giallo.
  - Se non scatta mai o scatta troppo presto: tarare `sharpMin`, `diffMax`, `steadyMs` in `web/src/cover-detector.js`.
- [ ] Colonna aggiunta a mano nello Sheet (es. "Note") → l'app funziona e la colonna resta intatta.
- [ ] Libro eliminato dalla scheda dopo "Sei sicuro?" → la riga sparisce dallo Sheet.
- [ ] Ordinamenti Autore / Titolo / Anno / Genere / Dewey e ricerca: funzionano.
- [ ] Con `ANTHROPIC_API_KEY` temporaneamente errata: il codice a barre funziona, la copertina mostra "Riconoscimento non disponibile…".
- [ ] Scheda aperta e parzialmente corretta → blocca lo schermo e sbloccalo: la scheda è ancora lì con le correzioni.
- [ ] Un libro con Dewey **020** (o 853.910): nello Sheet resta esattamente "020" / "853.910".
- [ ] Dopo un aggiornamento dell'app: aprila una volta con rete, poi in **modalità aereo** → si apre comunque.
- [ ] Modalità Copertina puntata su uno scaffale o sul tavolo per 30 s: **nessuna** scansione automatica (serve avvicinare un libro). Dopo 3 copertine non riconosciute di fila si ferma da sola.
- [ ] Salvataggio con segnale debole: anche ripetendo "Salva" dopo un errore, nello Sheet c'è **una sola** riga.
