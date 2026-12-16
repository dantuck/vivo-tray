import { describe, expect, it } from 'vitest';
import { crumbs, describeItems, formatBytes, groupByDay, startFolder } from './restore';

describe('restore helpers', () => {
  it('writes sizes the way macOS does', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1500)).toBe('1.5 KB');
    expect(formatBytes(2_400_000_000)).toBe('2.4 GB');
    expect(formatBytes(150_000_000)).toBe('150 MB');
    expect(formatBytes(null)).toBe('—');
  });

  it('breaks a folder into the steps leading to it', () => {
    expect(crumbs('/').map((c) => c.path)).toEqual(['/']);
    expect(crumbs('/Users/me').map((c) => [c.name, c.path])).toEqual([['/', '/'], ['Users', '/Users'], ['me', '/Users/me']]);
  });

  it('starts inside the one folder a snapshot backed up', () => {
    expect(startFolder(['/Users/me/Docs'])).toBe('/Users/me/Docs');
    expect(startFolder(['/a', '/b'])).toBe('/');
    expect(startFolder(undefined)).toBe('/');
  });

  it('groups snapshots by day, newest first', () => {
    const day = new Date(2026, 11, 14, 12).getTime() / 1000;
    const groups = groupByDay([{ id: 'a', time: day }, { id: 'c', time: day + 7200 }, { id: 'b', time: day - 86400 }]);
    expect(groups.map((g) => g.snapshots.map((s) => s.id))).toEqual([['c', 'a'], ['b']]);
  });

  it('names a few items in a sentence', () => {
    expect(describeItems(['/a/b.txt'])).toBe('b.txt');
    expect(describeItems(['/a/b.txt', '/c', '/d'])).toBe('b.txt and 2 more');
  });
});
