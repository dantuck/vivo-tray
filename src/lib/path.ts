/** `text` cut in the middle to at most `max` characters, so both ends stay readable. */
export function middle(text: string, max: number): string {
  if (text.length <= max) return text;
  const keep = max - 1;
  const head = Math.ceil(keep / 2);
  return `${text.slice(0, head)}…${text.slice(text.length - (keep - head))}`;
}

/**
 * A folder as it is easiest to read on one line: the home folder as `~`, and when it is still too long the
 * folders in between replaced by `…` (`~/…/Photos/2024`). The last folder is kept whole where it fits.
 */
export function compactPath(path: string, max = 34): string {
  const shown = path.replace(/^\$HOME(?=\/|$)/, '~').replace(/^\$\{HOME\}(?=\/|$)/, '~');
  if (shown.length <= max) return shown;
  const parts = shown.split('/');
  const head = parts[0] === '' ? `/${parts[1] ?? ''}` : (parts[0] ?? '');
  let tail = '';
  for (let i = parts.length - 1; i > (parts[0] === '' ? 1 : 0); i--) {
    const next = tail ? `${parts[i]}/${tail}` : String(parts[i]);
    if (`${head}/…/${next}`.length > max) break;
    tail = next;
  }
  if (!tail) return middle(shown, max);
  return `${head}/…/${tail}`;
}
