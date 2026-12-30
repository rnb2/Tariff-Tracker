import { describe, it, expect, vi, afterEach } from 'vitest';
import { normalizeDecimalInput, calculateUtilitySum, formatCurrency, exportToCSV, buildDraftFromEntry, buildEntryDetailRows, calculatePaymentsSubtotal, calculateUtilitiesSubtotal } from './utils';

describe('calculateUtilitySum', () => {
  it('multiplies the positive difference by the rate', () => {
    expect(calculateUtilitySum(150, 100, 4.32)).toBe(216);
  });

  it('clamps negative differences to zero', () => {
    expect(calculateUtilitySum(50, 100, 4.32)).toBe(0);
  });

  it('rounds the result to two decimal places', () => {
    expect(calculateUtilitySum(10.333, 0, 3)).toBe(31);
    expect(calculateUtilitySum(3, 0, 1.111)).toBe(3.33);
  });

  it('returns 0 for non-numeric inputs instead of NaN', () => {
    expect(calculateUtilitySum('abc', 100, 4.32)).toBe(0);
    expect(calculateUtilitySum(150, undefined, 4.32)).toBe(0);
    expect(calculateUtilitySum(150, 100, null)).toBe(0);
    expect(calculateUtilitySum(NaN, 100, 4.32)).toBe(0);
  });

  it('accepts numeric strings', () => {
    expect(calculateUtilitySum('150', '100', '4.32')).toBe(216);
  });
});

describe('formatCurrency', () => {
  it('formats a number as UAH currency', () => {
    const result = formatCurrency(1234.5);
    expect(result).toContain('1');
    expect(result).toMatch(/₴|UAH/);
  });
});

describe('exportToCSV', () => {
  const originalCreateObjectURL = globalThis.URL.createObjectURL;
  const originalRevokeObjectURL = globalThis.URL.revokeObjectURL;

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.URL.createObjectURL = originalCreateObjectURL;
    globalThis.URL.revokeObjectURL = originalRevokeObjectURL;
  });

  const captureCSV = (data) => {
    let capturedBlob;
    globalThis.URL.createObjectURL = vi.fn((blob) => {
      capturedBlob = blob;
      return 'blob:mock-url';
    });
    globalThis.URL.revokeObjectURL = vi.fn();

    exportToCSV(data);
    return capturedBlob;
  };

  it('does nothing when data is empty', () => {
    const spy = vi.fn();
    globalThis.URL.createObjectURL = spy;
    exportToCSV([]);
    exportToCSV(null);
    expect(spy).not.toHaveBeenCalled();
  });

  it('escapes values containing commas', async () => {
    const blob = captureCSV([{ name: 'Rent, Utilities', amount: 100 }]);
    // Blob#text() decodes as UTF-8 per spec, which strips a leading BOM,
    // so the BOM itself is verified separately via the raw bytes below.
    const text = await blob.text();
    expect(text).toBe('name,amount\n"Rent, Utilities",100');
  });

  it('escapes and doubles embedded quotes', async () => {
    const blob = captureCSV([{ note: 'He said "hi"' }]);
    const text = await blob.text();
    expect(text).toBe('note\n"He said ""hi"""');
  });

  it('escapes values containing newlines', async () => {
    const blob = captureCSV([{ note: 'line1\nline2' }]);
    const text = await blob.text();
    expect(text).toBe('note\n"line1\nline2"');
  });

  it('leaves plain values unquoted', async () => {
    const blob = captureCSV([{ name: 'Gas', amount: 42 }]);
    const text = await blob.text();
    expect(text).toBe('name,amount\nGas,42');
  });

  it('prepends a UTF-8 BOM so Excel renders Cyrillic correctly', async () => {
    const blob = captureCSV([{ 'Услуга': 'Отопление', 'Сумма': 100 }]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect([bytes[0], bytes[1], bytes[2]]).toEqual([0xEF, 0xBB, 0xBF]);

    const text = await blob.text();
    expect(text).toContain('Отопление');
  });
});

describe('buildDraftFromEntry', () => {
  const utilityTypes = ['gas', 'water'];

  it('carries the previous entry current readings forward as the new previous readings', () => {
    const entry = {
      utilities: {
        gas: { previous: 10, current: 25, sum: 45 },
        water: { previous: 3, current: 8, sum: 15 },
      },
      parking: 500,
      creditCards: [{ name: 'Моно', amount: 1200 }],
      mortgages: [{ name: 'ДержМолодь', amount: 3000 }],
    };

    const draft = buildDraftFromEntry(entry, utilityTypes);

    expect(draft.utilities.gas).toEqual({ previous: 25, current: '', sum: 45 });
    expect(draft.utilities.water).toEqual({ previous: 8, current: '', sum: 15 });
  });

  it('restores all original fields when preparing an entry for editing', () => {
    const entry = {
      date: '2026-09-01',
      utilities: { gas: { previous: 10, current: 25, sum: 45 }, water: { previous: 3, current: 8, sum: 15 } },
      parking: 500,
      creditCards: [{ name: 'Моно', amount: 1200 }],
      mortgages: [{ name: 'ДержМолодь', amount: 3000 }],
    };

    const draft = buildDraftFromEntry(entry, utilityTypes, { forEditing: true });

    expect(draft.date).toBe(entry.date);
    expect(draft.utilities.gas).toEqual(entry.utilities.gas);
    expect(draft.utilities.water).toEqual(entry.utilities.water);
    expect(draft.parking).toBe(entry.parking);
    expect(draft.creditCards).toEqual(entry.creditCards);
    expect(draft.mortgages).toEqual(entry.mortgages);
  });

  it('falls back to the previous entry own previous reading when its current is blank', () => {
    const entry = { utilities: { gas: { previous: 10, current: '', sum: 0 } } };
    const draft = buildDraftFromEntry(entry, ['gas']);
    expect(draft.utilities.gas.previous).toBe(10);
  });

  it('carries recurring payments (parking, credit cards, mortgages) over unchanged', () => {
    const entry = {
      utilities: {},
      parking: 500,
      creditCards: [{ name: 'Моно', amount: 1200 }, { name: 'ПУМБ', amount: 0 }],
      mortgages: [{ name: 'ДержМолодь', amount: 3000 }],
    };

    const draft = buildDraftFromEntry(entry, []);

    expect(draft.parking).toBe(500);
    expect(draft.creditCards).toEqual([
      { name: 'Моно', amount: 1200 },
      { name: 'ПУМБ', amount: 0 },
    ]);
    expect(draft.mortgages).toEqual([{ name: 'ДержМолодь', amount: 3000 }]);
  });

  it('sets a fresh date and defaults missing fields when entry is empty', () => {
    const draft = buildDraftFromEntry(undefined, ['gas']);
    expect(draft.utilities.gas).toEqual({ previous: '', current: '', sum: 0 });
    expect(draft.parking).toBe('');
    expect(draft.creditCards).toEqual([]);
    expect(draft.mortgages).toEqual([]);
    expect(draft.date).toBe(new Date().toISOString().split('T')[0]);
  });
});

describe('buildEntryDetailRows', () => {
  const labels = { gas: 'Газ', PARKING: 'Паркоместо', MORTGAGE: 'Ипотека' };

  it('includes one row per utility with its readings and sum', () => {
    const entry = { utilities: { gas: { previous: 10, current: 25, sum: 45 } } };
    const rows = buildEntryDetailRows(entry, labels);
    expect(rows[0]).toEqual({ 'Услуга': 'Газ', 'Пред. показ.': 10, 'Тек. показ.': 25, 'Сумма': 45 });
  });

  it('adds parking, mortgage, and credit card rows only when their amount is non-zero', () => {
    const entry = {
      utilities: {},
      parking: 500,
      mortgages: [{ name: 'ДержМолодь', amount: 3000 }, { name: 'Empty', amount: 0 }],
      creditCards: [{ name: 'Моно', amount: 1200 }, { name: 'ПУМБ', amount: 0 }],
      total: 4700,
    };
    const rows = buildEntryDetailRows(entry, labels);
    const names = rows.map((r) => r['Услуга']);
    expect(names).toEqual(['Паркоместо', 'ДержМолодь', 'Моно', 'Сумма услуг', 'Сумма платежей', 'ИТОГО']);
    expect(rows[rows.length - 2]['Сумма']).toBe(4700);
  });

  it('always appends a final ИТОГО row with the entry total', () => {
    const entry = { utilities: {}, total: 1234.56 };
    const rows = buildEntryDetailRows(entry, labels);
    expect(rows[rows.length - 1]).toEqual({ 'Услуга': 'ИТОГО', 'Пред. показ.': '', 'Тек. показ.': '', 'Сумма': 1234.56 });
  });

  it('puts a zero payments subtotal before ИТОГО when there are no payments', () => {
    const entry = { utilities: {}, total: 0 };
    const rows = buildEntryDetailRows(entry, labels);
    expect(rows[rows.length - 2]).toEqual({ 'Услуга': 'Сумма платежей', 'Пред. показ.': '', 'Тек. показ.': '', 'Сумма': 0 });
  });
});

describe('calculateUtilitiesSubtotal', () => {
  it('sums utility sums only, parsing strings and rounding to cents', () => {
    const entry = {
      utilities: { gas: { sum: '100.1' }, rent: { sum: 200.2 }, heating: { sum: '' } },
      parking: 500,
      creditCards: [{ name: 'Моно', amount: 1200 }],
    };
    expect(calculateUtilitiesSubtotal(entry)).toBe(300.3);
  });

  it('handles old entries with missing utilities', () => {
    expect(calculateUtilitiesSubtotal({})).toBe(0);
  });

  it('is shown in detail rows right before the payments subtotal', () => {
    const entry = { utilities: { gas: { previous: 1, current: 2, sum: 45 } }, parking: 10, total: 55 };
    const rows = buildEntryDetailRows(entry, {});
    expect(rows.slice(-3).map((r) => [r['Услуга'], r['Сумма']])).toEqual([
      ['Сумма услуг', 45],
      ['Сумма платежей', 10],
      ['ИТОГО', 55],
    ]);
  });
});

describe('calculatePaymentsSubtotal', () => {
  it('sums parking, mortgages and credit cards, parsing strings and rounding to cents', () => {
    const entry = {
      utilities: { gas: { sum: 999 } },
      parking: '500.1',
      mortgages: [{ name: 'ДержМолодь', amount: '3000' }],
      creditCards: [{ name: 'Моно', amount: 1200.2 }, { name: 'ПУМБ', amount: '' }],
    };
    expect(calculatePaymentsSubtotal(entry)).toBe(4700.3);
  });

  it('handles old entries with missing fields', () => {
    expect(calculatePaymentsSubtotal({})).toBe(0);
  });
});

describe('parseBackup', () => {
  it('parses a valid backup', async () => {
    const { parseBackup, buildBackup } = await import('./utils');
    const text = JSON.stringify(buildBackup([{ id: 1, date: '2026-01-01' }], { gas: 5 }));
    expect(parseBackup(text)).toEqual({ history: [{ id: 1, date: '2026-01-01' }], rates: { gas: 5 } });
  });

  it('rejects invalid input', async () => {
    const { parseBackup } = await import('./utils');
    expect(() => parseBackup('nope')).toThrow();
    expect(() => parseBackup('{"a":1}')).toThrow();
    expect(() => parseBackup('{"history":[{"x":1}]}')).toThrow();
  });
});

describe('normalizeDecimalInput', () => {
  it('accepts comma or dot and drops spaces', () => {
    expect(normalizeDecimalInput('1 234,50')).toBe('1234.50');
    expect(normalizeDecimalInput('4.')).toBe('4.');
    expect(normalizeDecimalInput(',5')).toBe('0.5');
    expect(normalizeDecimalInput('')).toBe('');
  });

  it('rejects text that is not a non-negative number', () => {
    ['abc', '-1', '1e5', '1.2.3', '1,234.50'].forEach((raw) => {
      expect(normalizeDecimalInput(raw)).toBeNull();
    });
  });
});
