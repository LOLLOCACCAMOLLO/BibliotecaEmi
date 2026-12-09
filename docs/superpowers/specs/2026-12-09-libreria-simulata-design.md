# Libreria simulata — Design

Data: 2026-12-09 · Stato: in attesa di approvazione

## Perché
Vedere i propri libri disposti su scaffali, come davanti a una libreria vera, invece che in elenco o in settori testuali.

## Obiettivi
- Terza vista nella Biblioteca: **Elenco | Settori | Libreria**.
- **Una libreria per classe Dewey** (000…900; solo quelle con libri) con il nome della classe; **un ripiano per divisione** (850, 860…) con il nome; libri **in ordine di Dewey completo, poi autore**. Libreria finale **"Senza classificazione"**.
- **Dorso**: titolo in verticale + **colore principale della copertina**; senza copertina (o colore non calcolabile) **colore neutro**. Testo chiaro o scuro in base al colore. **Spessore** proporzionale alle pagine (spessore medio se mancano) *(decisione mia, approvata)*.
- **Tocco su un dorso**: il libro si sfila, compare la copertina con titolo, autore, editore, anno e **"Apri scheda"** → scheda esistente.
- Fluida con oltre 1.000 libri su iPhone non recenti; posizione conservata tornando da una scheda.

## Non-obiettivi
- Stanza 3D, replica della casa del papà (futuro).
- Altri criteri di disposizione (solo Dewey, scelta dell'utente).
- Posizione fisica dei libri in casa.

## Anti-obiettivi
- Titoli illeggibili sui dorsi; scatti o lentezza nello scorrere.
- Chiamate a pagamento: nessuna AI in questa funzione.

## Approcci
| | Approccio | Esito |
|---|---|---|
| A | Parete frontale in 2D con profondità (HTML/CSS), libri che si sfilano | **Scelto dall'utente** |
| B | Stanza 3D WebGL | Scartato: pesante, navigazione scomoda, titoli sfocati; eventuale futuro |
| C | Griglia di copertine per Dewey | Scartato: non è una "libreria" |

## Colore del dorso
- Le copertine di Google Books non si possono leggere pixel per pixel dal telefono (nessun permesso CORS); quelle di Open Library e Drive sì.
- Quindi: il servizio, su richiesta del telefono, scarica l'immagine e la restituisce in forma leggibile (base64, poche per volta); il telefono calcola il colore principale (media dei pixel escludendo bordi quasi bianchi/neri) e lo **salva** nella colonna **facoltativa "Colore dorso"** del foglio (formato `#rrggbb`), così si calcola una volta per tutti i telefoni *(decisione mia, approvata)*.
- La colonna "Colore dorso" **non** è obbligatoria: se manca, l'app non dà errore e conserva i colori solo sul telefono.
- Il calcolo parte da solo, in sottofondo, quando si apre la Libreria e ci sono libri con copertina ma senza colore; nel frattempo quei dorsi sono neutri.

## Cosa si vede
Vedi bozza `.superpowers/brainstorm/libreria-simulata.html`: ripiani in legno con ombre, dorsi colorati, etichetta della divisione sul ripiano, scheda "sfilata" in sovrimpressione. Le librerie scorrono in verticale; un ripiano troppo pieno scorre di lato.

## Lasciato al builder
Dimensioni esatte, palette del legno, animazione, algoritmo del colore (entro i vincoli sopra), quante immagini per richiesta.
