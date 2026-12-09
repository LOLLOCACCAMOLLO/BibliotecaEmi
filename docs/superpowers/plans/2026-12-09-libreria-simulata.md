# Libreria simulata — Piano di implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Vista "Libreria" con librerie per classe Dewey, ripiani per divisione, dorsi colorati dalla copertina.
**Architecture:** Logica pura in `shared/shelf.js` (disposizione, spessore, contrasto, colore dominante); il servizio offre `coverImages` (immagini in base64) e `saveSpineColors` sulla colonna facoltativa "Colore dorso"; il telefono calcola i colori in sottofondo (`web/src/spine-colors.js`) e disegna la vista (`web/src/shelf-view.js`).
**Tech Stack:** come il progetto. **Spec:** `docs/superpowers/specs/2026-12-09-libreria-simulata-design.md`

## Global Constraints
- Colonna facoltativa del foglio: intestazione esatta `Colore dorso`, valori `#rrggbb`. La sua assenza non è mai un errore (`BAD_SHEET` resta solo per le 18 colonne obbligatorie).
- Colore neutro: `#cfc6b8`. Spessore dorso: `clamp(10, 8 + pagine/25, 30)` px; pagine mancanti → 16 px.
- Ordine: classe → divisione → Dewey completo (deweySortKey) → autore (cognome). Senza Dewey → libreria "Senza classificazione" in fondo.
- Nessuna chiamata AI. Immagini al massimo 8 per richiesta `coverImages`, max 300 KB l'una (oltre → `null`).

## Review Focus
1. Copertina irraggiungibile/404/troppo grande → dorso neutro, nessun errore, non ritentata all'infinito nella stessa sessione. Test Task 3.
2. Colonna "Colore dorso" assente o con valori sporchi ("rosso", "") → ignorati, dorso neutro. Test Task 2.
3. Colori molto chiari/scuri → titolo leggibile (testo scuro su chiaro e viceversa). Test Task 1.
4. 1.000+ libri → la vista disegna una libreria alla volta quando entra nello schermo. Test Task 4.
5. Libro con Dewey "780/.3" o "800" → libreria e ripiano giusti. Test Task 1.

---
### Task 1: `shared/shelf.js`
Produces: `buildBookcases(books, dewey, colors): Array<{code, name, shelves: Array<{code, name, books: Array<{book, color, width}>}>}>` (ultima `{code:'none', name:'Senza classificazione', …}`), `spineWidth(pages)`, `textColorFor(hex): '#ffffff'|'#222222'`, `dominantColor(imageData): string|null`.
- [ ] RED/GREEN: ordine e raggruppamento (incl. 780/.3, 800, senza Dewey); spessori (0, 100, 1000 pagine, vuoto); contrasto (giallo → scuro, blu notte → chiaro); dominantColor su immagine sintetica rossa con bordo bianco → rosso, immagine tutta bianca → null; colore assente o non `#rrggbb` → neutro. Commit.

### Task 2: servizio
Produces: campo facoltativo `spineColor` letto/scritto da `SheetRepo` se la colonna esiste; `repo.setSpineColors(map: Record<id, hex>): number`; azioni `coverImages {ids}` → `{images: Array<{id, data: string|null}>}` e `saveSpineColors {colors}` → `{saved}`.
- [ ] RED/GREEN: list con/senza colonna; setSpineColors scrive solo valori validi e solo se la colonna c'è; coverImages usa una sola fetchAll, limita a 8, `null` su errore/≥300 KB/non immagine. Commit, build backend.

### Task 3: colori in sottofondo (`web/src/spine-colors.js`)
Produces: `fillSpineColors({books, call, decode, onColor, tried: Set})`: per i libri con copertina e senza colore (né nel foglio né in locale) chiede `coverImages` a blocchi di 8, decodifica (`decode(base64) → ImageData`), calcola `dominantColor`, chiama `onColor(id, hex)`, poi `saveSpineColors`; gli ID già tentati non si ritentano.
- [ ] RED/GREEN con decode e call finti; errori di rete → si ferma senza eccezioni. Cache locale dei colori in `catalog-cache` (`spineColors`). Commit.

### Task 4: vista Libreria e collegamenti
Produces: `renderShelves(container, {books, dewey, colors, onOpen, state})` in `web/src/shelf-view.js`; terza voce "Libreria" in `library-view`; libro sfilato con copertina e "Apri scheda"; librerie disegnate quando entrano nello schermo (IntersectionObserver; nei test si espone `renderAll()`); stato (scroll) conservato.
- [ ] RED/GREEN jsdom: tre voci del selettore; librerie e ripiani con nomi; dorso con colore/neutro e testo a contrasto; tocco → pannello con "Apri scheda" che chiama onOpen. Commit.
- [ ] Verifica nel browser (mobile), revisione indipendente, pubblicazione (servizio + app).
