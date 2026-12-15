import { describe, expect, it } from 'vitest';
import { parseNotes, spans } from './notes';

describe('spans', () => {
  it('marks code and bold and keeps the text between', () => {
    expect(spans('Press **Tab** or run `vivo update` now')).toEqual([
      { text: 'Press ' },
      { text: 'Tab', bold: true },
      { text: ' or run ' },
      { text: 'vivo update', code: true },
      { text: ' now' },
    ]);
  });
  it('leaves markup it does not know as plain text', () => {
    expect(spans('<b>hi</b> *x*')).toEqual([{ text: '<b>hi</b> *x*' }]);
  });
});

describe('parseNotes', () => {
  it('groups items under their headings', () => {
    const blocks = parseNotes('### New\n- One\n- **Two**\n\n### Better\n- Three');
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'list', 'heading', 'list']);
    expect(blocks[1]).toEqual({ kind: 'list', items: [[{ text: 'One' }], [{ text: 'Two', bold: true }]] });
  });
  it('keeps a plain line as text', () => {
    expect(parseNotes('Just words')).toEqual([{ kind: 'text', spans: [{ text: 'Just words' }] }]);
  });
});
