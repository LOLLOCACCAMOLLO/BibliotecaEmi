# App Libri — Design

Data: 2026-12-01 · Stato: **approvato dall'utente**

Le voci segnate *(decisione mia)* sono scelte del designer, approvate dall'utente insieme al resto del documento.

## 1. Intento e perché

Catalogare la **collezione privata di libri del papà** dell'utente. Il papà è una persona molto precisa: lo scopo non è solo inserire libri in fretta, ma avere **dati affidabili e verificati**.

Il papà usa l'app per due cose:
1. **Controllare se ha già un libro**, per esempio in libreria prima di comprarlo.
2. **Sfogliare la collezione** ordinata secondo vari criteri.

L'utente (figlio) è il **manutentore**: accede direttamente al database (Google Sheet) per controlli, correzioni in blocco e pulizia.

## 2. Obiettivi

- Scansionare un libro con l'iPhone e identificarlo:
  - dal **codice a barre ISBN**;
  - in alternativa dalla **copertina**, riconosciuta in automatico senza premere lo scatto, "come un QR code".
- Compilare automaticamente le informazioni del libro, unendo archivi bibliografici e AI.
- Mostrare tutto in una **scheda unica di conferma**: ogni dato va verificato o corretto prima di salvarlo.
- Salvare ogni libro come riga di un **Google Sheet**, che fa da database.
- Offrire una **biblioteca digitale** in formato elenco, con ricerca e ordinamenti.
- Avvisare quando il libro è **già presente**, senza creare doppioni.

## 3. Non-obiettivi (per ora)

- Nessuna esportazione Excel/CSV: il dato vive nel Google Sheet.
- Nessuna pubblicazione sull'App Store e nessuna app nativa.
- Nessuna gestione multi-utente o di prestiti.
- Nessun funzionamento offline (salvare richiede la rete).

## 4. Anti-obiettivi (sarebbe un fallimento anche se "funziona")

- Dati inventati salvati come certi: un campo dedotto dall'AI deve sempre risultare "suggerito" finché non viene confermato.
- Doppioni dello stesso libro.
- Un'app che smette di funzionare da sola (per esempio una firma Apple che scade ogni 7 giorni).
- Costi ricorrenti.

## 5. Vincoli

- **Budget massimo 10 € una tantum.** Niente Apple Developer Program (99 €/anno) e niente servizi a pagamento ricorrente.
- L'utente sviluppa da **Windows** e non ha un Mac.
- Il dispositivo d'uso è **un solo iPhone** (quello del papà), con Safari.
- Il database è un **Google Sheet sull'account Google dell'utente**.
- La web-app si apre dalla schermata Home dell'iPhone ("Aggiungi a Home"). L'utente ha scelto la web-app proprio per restare nel budget.

## 6. Approcci considerati

| Approccio | Pro | Contro | Esito |
|---|---|---|---|
| App React Native/Expo con build cloud + TestFlight | Riconoscimento dal vivo fluido, sviluppo da Windows | Richiede Apple Developer, 99 €/anno | Scartato per budget |
| App nativa Swift | Migliore esperienza con la fotocamera | Richiede un Mac. Senza abbonamento l'app scade ogni 7 giorni | Scartato |
| **Web-app installabile (PWA) + Google Apps Script + AI** | ~5 € una tantum, sviluppo da Windows, nessuna scadenza | Riconoscimento della copertina un po' meno immediato (2–3 s) | **Scelto dall'utente** |

## 7. Architettura

```
iPhone (Safari, web-app aggiunta alla Home)
   │  fotocamera live: lettura codice a barre + rilevamento copertina
   ▼
Backend: Google Apps Script (web app, account dell'utente)
   ├── archivi bibliografici: Google Books, Open Library, OPAC SBN
   ├── AI (Claude API) per: identificazione da copertina, trama in 3 righe, suggerimento Dewey/genere
   ├── Google Sheet "Biblioteca" (database)
   └── Cartella Google Drive "Copertine" (immagini)
```

- **Frontend:** web-app statica ospitata gratis (GitHub Pages o Cloudflare Pages), installabile su iPhone con "Aggiungi a Home".
- **Backend:** Google Apps Script pubblicato come web app sull'account dell'utente. Custodisce le chiavi (AI) nelle Script Properties, che non arrivano mai al telefono. Legge e scrive Sheet e Drive con i permessi nativi.
- **Accesso del papà:** l'app comunica con il backend tramite un **codice segreto** (token condiviso) impostato una volta sola sul telefono. Nessun login Google per il papà.

## 8. Modello dati: Google Sheet

Prima riga = intestazioni. L'app si basa sui **nomi** delle colonne, non sulla loro posizione: il manutentore può riordinarle o aggiungerne, ma non rinominare quelle esistenti.

| Colonna | Note |
|---|---|
| ID | Codice interno univoco (UUID), invisibile al papà |
| Titolo e sottotitolo | Un unico campo |
| Autore | |
| ISBN | ISBN-13 normalizzato (gli ISBN-10 vengono convertiti) |
| Genere | |
| Copertina | Link all'immagine su Drive o all'archivio |
| Trama | Massimo 3 righe, riassunta dall'AI |
| Traduttore | |
| Editore | |
| Collana | |
| Anno | |
| Edizione | |
| Lingua | |
| Numero pagine | |
| Classificazione Dewey | |
| Fonte dei dati | Es. `ISBN+GoogleBooks`, `Copertina+AI`, `Manuale` |
| Data di inserimento | Automatica |
| Campi suggeriti | Elenco dei campi che arrivano dall'AI o da un'edizione incerta. Il papà li vede in giallo nella scheda; salvando li conferma. La colonna conserva l'**origine** del dato, utile al manutentore. *(decisione mia)* |

**Immagini:** nella cartella Drive "Copertine". Si usa l'immagine ufficiale dell'archivio quando c'è, altrimenti il fotogramma catturato in automatico durante la scansione.

## 9. Flussi

### 9.1 Scansione
- Dal tasto centrale "Scansiona" si apre la fotocamera. In basso c'è il selettore **Codice | Copertina**.
- **Codice:** lettura dal vivo del codice a barre EAN-13 / ISBN.
- **Copertina:** nessun tasto di scatto. L'app analizza di continuo l'inquadratura e, quando la copertina resta **ferma e a fuoco** per un breve tempo, cattura il fotogramma da sola e lo invia al backend. L'AI legge titolo, autore ed editore. Il backend poi cerca negli archivi.
- **Controllo "ce l'ho già?" prima di tutto, gratis e anche senza rete.** L'app tiene sul telefono una copia leggera del catalogo (ID, ISBN, titolo, autore), aggiornata a ogni apertura con rete. Il codice letto o il titolo riconosciuto vengono confrontati prima con questa copia, senza chiamare archivi né AI. In libreria con poco segnale il controllo via codice a barre funziona comunque. *(decisione mia)*
- **Libro già presente** (ISBN uguale, oppure titolo + autore molto simili): l'app mostra "Ce l'hai già" e apre la scheda esistente, con l'opzione "Aggiungi comunque" (altra edizione o seconda copia). *(decisione mia)*
- **Tempi realistici:** con il codice a barre, 1–3 s. Con la copertina, 5–10 s. Per non far aspettare, l'app mostra subito titolo e autore riconosciuti, poi completa gli altri campi man mano che arrivano.

### 9.2 Recupero dati
1. Ricerca per ISBN (o per titolo e autore) in Google Books, Open Library e OPAC SBN; i risultati vengono uniti.
2. L'AI completa: trama in 3 righe (dalla descrizione ufficiale, se c'è), Dewey e genere se mancano.
3. Ogni campo viene marcato: **da archivio**, **suggerito dall'AI** oppure **mancante**.
4. **Senza ISBN** (riconoscimento dalla copertina, libri vecchi), la ricerca per titolo trova *un'*edizione, non per forza la sua. I campi legati all'edizione (editore, anno, pagine, traduttore, collana, edizione) vengono quindi marcati **suggeriti**. *(decisione mia)*
5. **OPAC SBN** non ha un'interfaccia pubblica ufficiale: va usato "se risponde", isolato in un modulo a parte, senza che l'app dipenda da lui. Google Books va interrogato con una chiave API gratuita, per evitare blocchi.

### 9.3 Conferma (scheda unica, layout scelto "A")
- Copertina, titolo e autore in alto, con un badge sull'origine ("Trovato con ISBN").
- Tutti i campi elencati. Quelli **suggeriti** sono in giallo, quelli **mancanti** in rosso. Ogni campo si tocca per modificarlo.
- "Salva in biblioteca" scrive la riga nello Sheet. Confermare la scheda equivale a confermare i campi suggeriti mostrati.

### 9.4 Biblioteca (layout scelto "A — Elenco")
- Ricerca in alto per titolo, autore o ISBN.
- Pulsanti di ordinamento: **Autore, Titolo, Anno, Genere, Dewey**, ciascuno crescente o decrescente.
- Ogni riga mostra miniatura, titolo, autore, editore e anno. Toccandola si apre la scheda completa, modificabile.
- Barra inferiore: Biblioteca · **Scansiona** (tasto centrale grande) · Impostazioni.
- Dalla scheda il papà può anche **eliminare** un libro in autonomia. Compare solo un "Sei sicuro?" sul telefono, contro i tocchi per errore. Non serve l'approvazione del manutentore. Ogni scrittura individua la riga tramite **ID**; se due modifiche si sovrappongono, vale l'ultima. *(decisione mia)*
- **Genere** viene scelto da un elenco fisso, che il manutentore gestisce in una seconda scheda del Google Sheet ("Generi"); l'AI propone solo voci di quell'elenco. **Dewey** viene salvato completo (es. 853.914), mentre l'ordinamento usa le prime 3 cifre (853) e poi il resto. *(decisione mia)*

## 10. AI

- Fornitore: **Claude API**, chiamata dal backend Apps Script via HTTP.
- **Mix di modelli (scelto dall'utente):**
  - `claude-sonnet-5-5` per riconoscere la copertina e suggerire Dewey e genere (i compiti difficili; la collezione ha molti libri rari);
  - `claude-haiku-5-5` per la trama in 3 righe.
- I nomi dei modelli sono impostazioni del backend (Script Properties): si possono cambiare senza toccare l'app.
- Collezione stimata: **più di 1.000 libri**, molti poco comuni. Costo AI stimato: **~4–6 € per 1.000 libri**.
- Credito prepagato iniziale tra 5 e 10 €, entro il budget.
- Usi: (a) identificazione dalla foto della copertina; (b) trama in 3 righe; (c) suggerimento Dewey/genere quando gli archivi non li forniscono.
- **L'AI è un aiuto, non un requisito.** Se il credito finisce o scade (il credito prepagato API dovrebbe scadere dopo circa 12 mesi; da verificare al momento dell'acquisto), l'app continua a funzionare con codice a barre, archivi e inserimento manuale. Manca solo il riconoscimento dalla copertina e i campi AI restano vuoti. *(decisione mia)*

## 10b. Note tecniche per il builder

- Apps Script web app: distribuita come "Esegui come me / Chiunque". Il frontend invia POST con `Content-Type: text/plain` (Apps Script non gestisce il preflight CORS) e il codice segreto va nel corpo, non nell'URL. Per aggiornare si modifica la distribuzione esistente, così l'URL resta lo stesso.
- Safari non ha `BarcodeDetector`: serve una libreria JS/WASM (es. ZXing). "Fermo e a fuoco" si stima dai fotogrammi (nitidezza + differenza tra fotogrammi successivi).
- Le web-app su iOS possono chiedere di nuovo il permesso della fotocamera a ogni avvio: va gestito con un messaggio chiaro.
- Copertine su Drive: condivise "chiunque abbia il link" e mostrate tramite `drive.google.com/thumbnail?id=…`; i link `uc?export=view` non sono affidabili.

## 11. Costi

| Voce | Costo |
|---|---|
| Hosting frontend | 0 € |
| Google Apps Script, Sheet, Drive | 0 € |
| Archivi bibliografici | 0 € |
| Credito AI | ~5–10 € una tantum (~4–6 € stimati per 1.000 libri) |
| **Totale** | **≤ 10 €** |

Nessun catalogo esistente da importare: si parte da zero. L'elenco della biblioteca deve restare fluido con **oltre 1.000 righe**.

## 12. Lasciato al builder

- Librerie JS per la lettura dei codici a barre e per il rilevamento di stabilità e fuoco dell'inquadratura.
- Framework del frontend: leggero, adatto a una PWA.
- Strategia di unione tra archivi diversi e soglie per riconoscere i doppioni.
- Gestione degli errori di rete e dei messaggi all'utente.
- Stile visivo, nel rispetto delle bozze approvate: elenco, scheda unica, tasto Scansiona centrale.
