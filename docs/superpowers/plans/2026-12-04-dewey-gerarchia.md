# Gerarchia Dewey e Settori — Piano di implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nomi dei livelli Dewey in un dizionario nel foglio (scheda "Dewey"), catena nella scheda del libro, vista Settori nella Biblioteca.

**Architecture:** Logica pura dei livelli in `shared/dewey.js`; il backend legge/scrive la scheda "Dewey" via `SheetRepo` e chiede all'AI solo i nomi mancanti; il catalogo inviato al telefono include il dizionario, usato da scheda e vista Settori.

**Tech Stack:** come il progetto (Vitest, Apps Script, Claude API HTTP, JS vanilla).

**Spec:** `docs/superpowers/specs/2026-12-04-dewey-gerarchia-design.md`

## Global Constraints
- Scheda del foglio: nome esatto `Dewey`, colonna A codice (testo, formato `@`), colonna B nome. Creata dal servizio se manca.
- Livelli: classe `X00`, divisione `XX0`, sezione `XXX`, poi ogni prefisso decimale presente (853.9, 853.91, 853.914). Codici che non rispettano `^\d{3}(\.\d+)?$`: nessun livello.
- Nomi in italiano, chiesti all'AI (`MODEL_VISION`, ragionamento spento) solo per i codici senza nome; massimo 50 codici per chiamata.
- AI che fallisce → nessun errore all'utente: salvataggio e arricchimento proseguono.
- Vista Settori: classe → divisione → sezione → libri; conteggi; "Senza classificazione"; stato conservato tornando da una scheda.

## Review Focus
1. Codice Dewey malformato o vuoto ("85A", "", "853,914") → nessuna catena, libro in "Senza classificazione" (o normalizzato se è solo la virgola). Test nel Task 1.
2. Scheda "Dewey" con righe vuote, codici numerici (Sheets: 850 → numero), nomi corretti a mano → letti come stringhe, i nomi del manutentore non vengono sovrascritti. Test nel Task 2.
3. Codice di classe uguale a divisione/sezione (800, 850) → nessun livello duplicato. Test nel Task 1.
4. AI che restituisce codici non richiesti o nomi vuoti → ignorati. Test nel Task 3.
5. Dizionario mancante sul telefono (cache vecchia) → la scheda e i Settori mostrano solo i numeri, senza errori. Test nei Task 4–5.

---

### Task 1: Logica dei livelli (`shared/dewey.js`)
**Produces:** `deweyLevels(code: string): string[]`; `missingCodes(codes: string[], dict: Record<string,string>): string[]` (livelli di tutti i codici, senza nome, unici, ordinati); `deweyChain(code, dict): Array<{code, name}>` (name '' se manca); `sectorTree(books, dict, path: string[]): {crumbs: Array<{code,name}>, groups: Array<{code,name,count}>, books: object[]|null, unclassified: number}`.
- [ ] Test: `deweyLevels('853.914')` → `['800','850','853','853.9','853.91','853.914']`; `deweyLevels('800')` → `['800']`; `deweyLevels('850')` → `['800','850']`; `deweyLevels('853,914')` come `853.914`; `deweyLevels('85A')`/`''` → `[]`.
- [ ] Test `sectorTree`: path `[]` → gruppi per classe con conteggi + `unclassified`; `['800']` → divisioni; `['800','850']` → sezioni; `['800','850','853']` → `books` (tutti i libri il cui codice inizia per 853), `groups` vuoto.
- [ ] RED → implementa → GREEN → commit.

### Task 2: Scheda "Dewey" nel repository
**Consumes:** Task 1. **Produces:** `SheetRepo` con terzo foglio opzionale: `new SheetRepo(books, genres, deps, deweySheet)`; `deweyNames(): Record<string,string>`; `addDeweyNames(map): number` (aggiunge solo codici assenti, formato testo, restituisce quanti).
- [ ] Test: lettura con codici numerici e righe vuote; `addDeweyNames` non sovrascrive un nome già presente; senza scheda → `{}` e `addDeweyNames` → 0.
- [ ] `main.js`: `ss.getSheetByName('Dewey') || ss.insertSheet('Dewey')`.
- [ ] RED → GREEN → commit.

### Task 3: AI e router
**Consumes:** Task 1–2. **Produces:** `buildDeweyNamesRequest(codes, cfg)`, `parseDeweyNamesResponse(status, json, codes): Record<string,string>`; nel router `catalog` → `{books, genres, dewey}`; `enrich` e `save` completano i nomi mancanti del codice del libro (best effort); nuova azione `fillDewey` → `{added, remaining}` (un blocco da 50 per chiamata).
- [ ] Test ai: schema `{names: [{code, name}]}`, thinking `between_tools` con Sonnet; parse ignora codici non richiesti e nomi vuoti.
- [ ] Test router: `catalog` include `dewey`; `save` con dewey `853.914` e dizionario vuoto → una chiamata AI e `addDeweyNames`; AI 500 → `save` ok; `fillDewey` con 120 codici mancanti → 50 aggiunti, `remaining: 70`.
- [ ] RED → GREEN → commit, `npm run build:backend`.

### Task 4: Scheda del libro e cache
**Consumes:** Task 1, 3. **Produces:** cache con `dewey` (default `{}`); `renderBookForm` mostra sotto il campo Dewey `.dewey-chain` "800 Letteratura › 850 … › 853 …" (codice senza nome → solo numero), aggiornata quando il campo cambia.
- [ ] Test jsdom: catena con nomi; senza dizionario solo numeri; codice malformato → nessuna catena.
- [ ] RED → GREEN → commit.

### Task 5: Vista Settori e pulsante in Impostazioni
**Consumes:** Task 1, 4. **Produces:** `renderLibrary` con selettore `Elenco | Settori` (stato in `state.view`, `state.sectorPath`); Settori usa `sectorTree`, briciole di pane cliccabili, righe "codice nome · N ›", "Senza classificazione · N", all'ultimo livello le righe libro esistenti. Impostazioni: pulsante "Completa nomi Dewey" che chiama `fillDewey` finché `remaining` è 0 e poi aggiorna il catalogo.
- [ ] Test jsdom: passaggio a Settori, discesa 800 → 850 → 853 → libri, briciole riportano su, stato conservato tra due rese, "Senza classificazione" apre i libri senza Dewey.
- [ ] RED → GREEN → commit; build; deploy backend (`clasp push` + `clasp deploy -i` stesso deployment) e push GitHub.
