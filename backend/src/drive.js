// Salvataggio delle copertine catturate nella cartella Drive "Copertine".

export const coverThumbnailUrl = (fileId) => `https://drive.google.com/thumbnail?id=${fileId}&sz=w400`;

/**
 * @param {object} DriveApp  servizio Apps Script
 * @param {object} Utilities servizio Apps Script
 * @param {string} folderId
 */
export function createDrive(DriveApp, Utilities, folderId) {
  return {
    saveCover(base64) {
      const blob = Utilities.newBlob(Utilities.base64Decode(base64), 'image/jpeg', `copertina-${Date.now()}.jpg`);
      const file = DriveApp.getFolderById(folderId).createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      return coverThumbnailUrl(file.getId());
    },
  };
}
