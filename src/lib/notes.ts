/** The release notes are a small slice of markdown: `### heading` lines, `- item` lines, `code` and **bold**. */
export type Span = { text: string; code?: boolean; bold?: boolean };
export type Block =
  | { kind: 'heading'; spans: Span[] }
  | { kind: 'list'; items: Span[][] }
  | { kind: 'text'; spans: Span[] };

export function spans(line: string): Span[] {
  const out: Span[] = [];
  const pattern = /`([^`]+)`|\*\*([^*]+)\*\*/g;
  let at = 0;
  for (let m = pattern.exec(line); m; m = pattern.exec(line)) {
    if (m.index > at) out.push({ text: line.slice(at, m.index) });
    out.push(m[1] !== undefined ? { text: m[1], code: true } : { text: m[2] ?? '', bold: true });
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ text: line.slice(at) });
  return out;
}

export function parseNotes(notes: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of notes.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const item = /^[-*]\s+(.*)$/.exec(line);
    if (heading) blocks.push({ kind: 'heading', spans: spans(heading[1] ?? '') });
    else if (item) {
      const last = blocks[blocks.length - 1];
      if (last?.kind === 'list') last.items.push(spans(item[1] ?? ''));
      else blocks.push({ kind: 'list', items: [spans(item[1] ?? '')] });
    } else blocks.push({ kind: 'text', spans: spans(line) });
  }
  return blocks;
}
