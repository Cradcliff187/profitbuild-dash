import { describe, it, expect } from 'vitest';
import { isSheetUrl } from '@/hooks/useSourceSheets';

/** The "Open sheet" link is only ever a Google Sheets address (the database CHECK says the same). */
describe('isSheetUrl', () => {
  it('accepts a Google Sheets link', () => {
    expect(isSheetUrl('https://docs.google.com/spreadsheets/d/184dQMz9G6Rz9cf6jNASeIqXvafI7rNVcFGc7B4_Ji14/edit#gid=0')).toBe(true);
  });
  it('rejects anything else', () => {
    expect(isSheetUrl(null)).toBe(false);
    expect(isSheetUrl('')).toBe(false);
    expect(isSheetUrl('javascript:alert(1)')).toBe(false);
    expect(isSheetUrl('https://example.com/spreadsheets/d/abc')).toBe(false);
    expect(isSheetUrl('http://docs.google.com/spreadsheets/d/abc')).toBe(false);
  });
});
