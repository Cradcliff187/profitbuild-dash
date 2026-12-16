import { beforeEach, describe, expect, it } from 'vitest';
import { clearHistoryState, readHistoryState, writeHistoryState } from '@/hooks/useHistoryState';
import { canReach } from '@/hooks/useScrollToTopOnNavigate';

// The rules behind "Back keeps your place" (docs/MOBILE_USABILITY_PLAN.md, finding 4).

describe('history-entry state', () => {
  beforeEach(() => clearHistoryState());

  it('gives the saved value back on Back / Forward (POP) to the same entry', () => {
    writeHistoryState('entry-a', 'projects.filters', { searchText: 'smith' });
    expect(readHistoryState('entry-a', 'projects.filters', 'POP')).toEqual({
      found: true,
      value: { searchText: 'smith' },
    });
  });

  it('does not restore on a fresh visit (PUSH) or a redirect (REPLACE)', () => {
    writeHistoryState('entry-a', 'projects.filters', { searchText: 'smith' });
    expect(readHistoryState('entry-a', 'projects.filters', 'PUSH')).toEqual({ found: false });
    expect(readHistoryState('entry-a', 'projects.filters', 'REPLACE')).toEqual({ found: false });
  });

  it('keeps entries apart: another history entry of the same page starts clean', () => {
    writeHistoryState('entry-a', 'projects.filters', { searchText: 'smith' });
    expect(readHistoryState('entry-b', 'projects.filters', 'POP')).toEqual({ found: false });
  });

  it('keeps names apart on one entry', () => {
    writeHistoryState('entry-a', 'projects.filters', 'filters');
    writeHistoryState('entry-a', 'projects.pageSize', 100);
    expect(readHistoryState('entry-a', 'projects.pageSize', 'POP')).toEqual({ found: true, value: 100 });
    expect(readHistoryState('entry-a', 'projects.filters', 'POP')).toEqual({ found: true, value: 'filters' });
  });

  it('restores falsy values (empty search, page 0) rather than treating them as missing', () => {
    writeHistoryState('entry-a', 'search', '');
    writeHistoryState('entry-a', 'flag', false);
    expect(readHistoryState('entry-a', 'search', 'POP')).toEqual({ found: true, value: '' });
    expect(readHistoryState('entry-a', 'flag', 'POP')).toEqual({ found: true, value: false });
  });

  it('keeps values as they are — no serialising (Dates and Sets survive)', () => {
    const when = new Date('2026-12-15T12:00:00Z');
    const open = new Set(['row-1']);
    writeHistoryState('entry-a', 'range', { start: when });
    writeHistoryState('entry-a', 'open', open);
    const range = readHistoryState<{ start: Date }>('entry-a', 'range', 'POP');
    expect(range.found && range.value.start).toBe(when);
    const restored = readHistoryState<Set<string>>('entry-a', 'open', 'POP');
    expect(restored.found && restored.value).toBe(open);
  });

  it('forgets the oldest entries instead of growing without limit', () => {
    for (let i = 0; i < 450; i++) writeHistoryState(`entry-${i}`, 'x', i);
    expect(readHistoryState('entry-0', 'x', 'POP')).toEqual({ found: false });
    expect(readHistoryState('entry-449', 'x', 'POP')).toEqual({ found: true, value: 449 });
  });

  it('a value written again counts as recently used', () => {
    writeHistoryState('keep-me', 'x', 'first');
    for (let i = 0; i < 300; i++) writeHistoryState(`entry-${i}`, 'x', i);
    writeHistoryState('keep-me', 'x', 'again');
    for (let i = 300; i < 600; i++) writeHistoryState(`entry-${i}`, 'x', i);
    expect(readHistoryState('keep-me', 'x', 'POP')).toEqual({ found: true, value: 'again' });
  });
});

describe('canReach — wait until the list is tall enough before scrolling back', () => {
  it('the top is always reachable', () => {
    expect(canReach(0, 844, 844)).toBe(true);
    expect(canReach(-5, 100, 844)).toBe(true);
  });

  it('is false while the page is still showing its loader (too short)', () => {
    // Wanted: 4000px down. Page so far: one screen tall.
    expect(canReach(4000, 900, 844)).toBe(false);
  });

  it('is true once the rows are in', () => {
    expect(canReach(4000, 10202, 844)).toBe(true);
  });

  it('allows the very bottom, with a pixel of rounding', () => {
    expect(canReach(1000, 1844, 844)).toBe(true);
    expect(canReach(1000.6, 1844, 844)).toBe(true);
    expect(canReach(1002, 1844, 844)).toBe(false);
  });
});
