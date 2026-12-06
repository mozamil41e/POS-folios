/**
 * Saves a file the page holds to the device's downloads (the backup, R8.6):
 * a link to the data, clicked. The link's address is freed a minute later,
 * not at once, so a large file has time to be written.
 */
export function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
