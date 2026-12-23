// Entrypoint Apps Script: doPost(e). Impacchettato da esbuild in backend/dist/Code.js.
/* global PropertiesService, SpreadsheetApp, UrlFetchApp, DriveApp, Utilities, ContentService, LockService */
import { handle } from './router.js';
import { readConfig } from './config.js';
import { SheetRepo } from './sheet-repo.js';
import { createHttp } from './http.js';
import { createDrive } from './drive.js';
import { createCatalogVersion } from './version.js';

function json(res) {
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

function buildDeps(config) {
  const ss = SpreadsheetApp.openById(config.sheetId);
  const deps = {
    newId: () => Utilities.getUuid(),
    today: () => Utilities.formatDate(new Date(), 'Europe/Rome', 'yyyy-MM-dd'),
  };
  // Versione del catalogo: contatore delle scritture del servizio + correzioni a mano nel foglio.
  const version = createCatalogVersion(
    PropertiesService.getScriptProperties(),
    () => DriveApp.getFileById(config.sheetId).getLastUpdated().getTime(),
  );
  return {
    config,
    catalogVersion: () => version.current(),
    bumpVersion: () => version.bump(),
    // Un salvataggio alla volta: due insieme sceglierebbero la stessa riga libera e uno andrebbe perso.
    withLock: (fn) => {
      const lock = LockService.getScriptLock();
      lock.waitLock(20000);
      try {
        const result = fn();
        SpreadsheetApp.flush(); // scritto davvero, prima di lasciare il posto al prossimo
        return result;
      } finally {
        lock.releaseLock();
      }
    },
    // La scheda dei libri è la prima; "Generi" è cercata per nome.
    // "Dewey" (codice → nome) viene creata la prima volta che serve.
    // "Controlli" (libri già cercati su SBN / chiesti all'AI dal pulsante di completamento) idem.
    repo: new SheetRepo(
      ss.getSheets()[0], ss.getSheetByName('Generi'), deps,
      ss.getSheetByName('Dewey') || ss.insertSheet('Dewey'),
      ss.getSheetByName('Controlli') || ss.insertSheet('Controlli'),
    ),
    http: createHttp(UrlFetchApp, Utilities),
    drive: createDrive(DriveApp, Utilities, config.driveFolderId),
    ...deps,
  };
}

function doPost(e) {
  let request;
  try {
    request = JSON.parse(e.postData.contents);
  } catch {
    return json({ ok: false, error: { code: 'BAD_REQUEST', message: 'Richiesta non valida' } });
  }
  const config = readConfig(PropertiesService.getScriptProperties());
  if (!config.secret || request?.secret !== config.secret) {
    return json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Codice segreto non valido' } });
  }
  try {
    return json(handle(request, buildDeps(config)));
  } catch (err) {
    console.error(err);
    return json({ ok: false, error: { code: 'INTERNAL', message: 'Errore interno: riprova più tardi' } });
  }
}

/** Un GET mostra solo che il servizio è attivo (nessun dato). */
function doGet() {
  return json({ ok: true, data: { service: 'app-libri' } });
}

// Le funzioni top-level doPost/doGet (aggiunte da build.mjs) delegano qui.
globalThis.__appLibri = { doPost, doGet };
