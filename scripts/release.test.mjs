import { describe, expect, it } from 'vitest';
import { dateFor, latestJson, notesFor } from './release.mjs';

const changelog = `# Release notes

## 0.2.0 - 2026-12-20

### New
- Restore a file from the panel.

## 0.1.1 - 2026-12-16

### Fixed
- The icon no longer flickers.

## 0.1.0 - 2026-12-15

### New
- First release.
`;

describe('notesFor', () => {
  it('takes one version\'s sections, and no other', () => {
    expect(notesFor(changelog, '0.1.1')).toBe('### Fixed\n- The icon no longer flickers.');
    expect(notesFor(changelog, '0.1.0')).toBe('### New\n- First release.');
  });
  it('is not fooled by a version that is a prefix of another', () => {
    expect(notesFor(changelog, '0.1')).toBeNull();
    expect(notesFor(changelog, '0.2.0')).toContain('Restore a file');
  });
  it('is null for a version with no entry, so a release without notes is caught', () => {
    expect(notesFor(changelog, '9.9.9')).toBeNull();
  });
});

describe('dateFor', () => {
  it('reads the date from the heading', () => {
    expect(dateFor(changelog, '0.1.1')).toBe('2026-12-16');
    expect(dateFor(changelog, '9.9.9')).toBeNull();
  });
});

describe('latestJson', () => {
  it('names the signed download for Apple Silicon', () => {
    const json = latestJson({ version: '0.2.0', notes: 'n', date: '2026-12-20', signature: 'SIG\n' });
    expect(json).toEqual({
      version: '0.2.0',
      notes: 'n',
      pub_date: '2026-12-20T12:00:00.000Z',
      platforms: { 'darwin-aarch64': { signature: 'SIG', url: 'https://github.com/dantuck/vivo-tray/releases/download/v0.2.0/Vivo.app.tar.gz' } },
    });
  });
  it('refuses to describe an unsigned update', () => {
    expect(() => latestJson({ version: '1.0.0', notes: 'n', date: '2026-01-01', signature: '  ' })).toThrow('no signature');
  });
});
