# Gerarchia Dewey e sfoglio per settori — Design

Data: 2026-12-04 · Stato: in attesa di approvazione · Richiesta del papà (utente finale)

## Perché
Il papà vuole vedere, oltre al codice Dewey (es. 853.914), i livelli da cui discende con il loro nome, e **sfogliare la biblioteca per settori** (es. tutto l'800 Letteratura → 850 → 853 → libri).

## Obiettivi
- Nella scheda del libro: catena completa sotto il codice, es. `800 Letteratura › 850 Letterature italiana… › 853 Narrativa italiana › 853.9 … › 853.914 …`.
- Nella Biblioteca: vista **Settori** per scendere classe → divisione → sezione → libri, con il conteggio dei libri a ogni livello.
- Nomi coerenti: lo stesso codice ha sempre lo stesso nome.

## Non-obiettivi
- Copiare le tabelle ufficiali Dewey (copyright OCLC).
- Cambiare il codice Dewey dei libri: si aggiungono solo i nomi.

## Anti-obiettivi
- Settori spezzati da nomi diversi per lo stesso codice.
- Salvataggi più lenti o bloccati se l'AI non risponde: i nomi sono un extra, senza nomi si vedono i soli numeri.

## Approcci
| | Approccio | Esito |
|---|---|---|
| A | Dizionario "Dewey" nel foglio (codice → nome), compilato dall'AI solo per i codici nuovi, correggibile dal manutentore | **Scelto dall'utente** |
| B | Gerarchia scritta dall'AI dentro ogni libro | Scartato: nomi incoerenti tra libri |
| C | Solo numeri | Scartato: il papà vuole i nomi |

## Come funziona
- **Scheda "Dewey" nel Google Sheet**: colonna A codice (testo), colonna B nome. Se non esiste, il servizio la **crea da solo** *(decisione mia)*. Il manutentore può correggere i nomi; l'app usa sempre quelli del foglio.
- **Livelli di un codice** *(decisione mia)*: classe (8**00**), divisione (85**0**), sezione (853), poi ogni cifra decimale presente (853.9, 853.91, 853.914). Codici malformati: nessuna gerarchia.
- **Nomi mancanti**: quando un libro ha un codice con livelli senza nome (in arricchimento e al salvataggio), una sola chiamata AI (Sonnet, senza ragionamento) chiede i nomi in italiano dei soli livelli mancanti e li aggiunge alla scheda "Dewey". Se l'AI fallisce, si salva comunque e si riproverà la volta successiva.
- **Libri già salvati**: in Impostazioni un pulsante **"Completa nomi Dewey"** che riempie in blocco i nomi mancanti di tutto il catalogo (a gruppi di 50 codici per chiamata) *(decisione mia)*.
- **Catalogo sul telefono**: insieme a libri e generi arriva anche il dizionario Dewey, così la vista Settori funziona anche offline.

## Cosa si vede
Scheda del libro, sotto "Classificazione Dewey":
```
Classificazione Dewey            853.914
800 Letteratura › 850 Letterature italiana, sarda… ›
853 Narrativa italiana › 853.9 1900- › 853.914 1945-1999
```
Biblioteca, accanto alla ricerca: selettore **Elenco | Settori** *(decisione mia)*:
```
Tutti › 800 Letteratura › 850 Letterature italiana…
┌──────────────────────────────────────────┐
│ 853  Narrativa italiana          152  › │
│ 851  Poesia italiana              34  › │
│ 858  Scritti vari italiani         9  › │
└──────────────────────────────────────────┘
```
- Il primo livello mostra le classi che hanno almeno un libro; ultimo livello (sezione) → elenco dei libri come nella vista Elenco.
- In fondo al primo livello: **"Senza classificazione · N"** per i libri senza Dewey *(decisione mia)*.
- La posizione nella vista Settori si conserva tornando da una scheda, come già per l'Elenco.

## Costi
Pochi centesimi in tutto: i nomi si chiedono una sola volta per codice.

## Lasciato al builder
Prompt AI, struttura dei dati di scambio, stile grafico coerente con l'app.
