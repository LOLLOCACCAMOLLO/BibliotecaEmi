// Versione del catalogo: il telefono riscarica i libri solo se è cambiata.

const OWN_WRITE_GRACE_MS = 2 * 60 * 1000;

/**
 * Versione = contatore delle scritture del servizio + "timbro" dell'ultima correzione a mano.
 * La data di modifica del file (Drive) cambia anche per le nostre scritture, ma con ritardo:
 * conta come correzione a mano solo se arriva più di 2 minuti dopo l'ultima scrittura del servizio.
 * @param {{getProperty(k: string): string|null, setProperty(k: string, v: string): void}} props
 * @param {() => number} driveUpdatedAt ms dell'ultima modifica del file
 * @param {() => number} now
 */
export function createCatalogVersion(props, driveUpdatedAt, now = () => Date.now()) {
  const num = (k) => Number(props.getProperty(k) || '0');
  return {
    current() {
      const drive = driveUpdatedAt();
      let stamp = num('CATALOG_MANUAL_AT');
      if (drive > num('CATALOG_LAST_WRITE_AT') + OWN_WRITE_GRACE_MS && drive > stamp) {
        stamp = drive;
        props.setProperty('CATALOG_MANUAL_AT', String(stamp));
      }
      return `${num('CATALOG_WRITES')}.${stamp}`;
    },
    bump() {
      props.setProperty('CATALOG_WRITES', String(num('CATALOG_WRITES') + 1));
      props.setProperty('CATALOG_LAST_WRITE_AT', String(now()));
    },
  };
}
