/** Gives the browser a file to save. */
export function download(name: string, content: Blob): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(content);
  link.download = name;
  link.click();
  // The browser takes the content in its own time.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
