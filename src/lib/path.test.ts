import { describe, expect, it } from 'vitest';
import { compactPath, middle } from './path';

describe('compactPath', () => {
  it('shows the home folder as ~ and leaves short paths alone', () => {
    expect(compactPath('$HOME/Pictures')).toBe('~/Pictures');
    expect(compactPath('/Volumes/Backup')).toBe('/Volumes/Backup');
  });

  it('replaces the folders in between when it is too long, keeping the end', () => {
    expect(compactPath('$HOME/Library/Mobile Documents/com~apple~CloudDocs/Photos/2024', 34)).toBe('~/…/Photos/2024');
    expect(compactPath('/Volumes/Big Drive/Archive/Photos/2024/Trips', 30)).toBe('/Volumes/…/Photos/2024/Trips');
  });

  it('cuts a single very long name in the middle', () => {
    const out = compactPath('$HOME/' + 'x'.repeat(60), 20);
    expect(out.length).toBe(20);
    expect(out).toContain('…');
  });

  it('cuts text in the middle', () => {
    expect(middle('short', 16)).toBe('short');
    const out = middle('rustfs:https://host.example/bucket', 16);
    expect(out).toHaveLength(16);
    expect(out.startsWith('rustfs:')).toBe(true);
    expect(out.endsWith('bucket')).toBe(true);
  });
});
