// Scelta della fotocamera e vincoli video.
// Sui telefoni con più obiettivi (es. Samsung A56) "facingMode: environment" spesso apre il
// grandangolare a fuoco fisso: da vicino è sempre sfocato e i codici a barre non si leggono.

const BACK = /back|rear|environment|posteriore|retro/i;
const FRONT = /front|user|anteriore|selfie/i;
const SECONDARY = /ultra|wide|grandangol|macro|tele|depth|profondit|zoom|infrared|ir\b/i;

/**
 * @param {Array<{kind: string, deviceId: string, label: string}>} devices  da enumerateDevices()
 * @returns {string|null} deviceId della fotocamera posteriore principale, o null se non si capisce
 */
export function chooseBackCamera(devices) {
  const back = (devices ?? []).filter((d) => d.kind === 'videoinput' && BACK.test(d.label ?? '') && !FRONT.test(d.label ?? ''));
  if (!back.length) return null;
  // Android: la principale è quasi sempre "camera2 0, facing back".
  const android0 = back.find((d) => /camera2 0\b/.test(d.label));
  if (android0) return android0.deviceId;
  // iPhone: "Back Camera" è l'obiettivo principale.
  const ios = back.find((d) => /^back camera$/i.test(d.label.trim()));
  if (ios) return ios.deviceId;
  const main = back.find((d) => !SECONDARY.test(d.label));
  return main ? main.deviceId : null;
}

/** Vincoli video: Full HD ideale (più dettaglio per codici piccoli). */
export function videoConstraints(deviceId) {
  const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  return deviceId ? { deviceId: { exact: deviceId }, ...size } : { facingMode: { ideal: 'environment' }, ...size };
}

/** Messa a fuoco continua, se la fotocamera la supporta. */
export function focusConstraints(capabilities) {
  const modes = capabilities?.focusMode;
  return Array.isArray(modes) && modes.includes('continuous') ? { advanced: [{ focusMode: 'continuous' }] } : null;
}
