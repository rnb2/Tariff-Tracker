import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ROBOTO_REGULAR_BASE64 } from './assets/robotoFont';

// Cleans up typed amounts: "1 234,5" -> "1234.5". Returns null if the text is not a non-negative number.
export const normalizeDecimalInput = (raw) => {
  const text = String(raw).replace(/\s/g, '').replace(',', '.');
  if (!/^\d*\.?\d*$/.test(text)) return null;
  return text.startsWith('.') ? `0${text}` : text;
};

export const calculateUtilitySum = (current, previous, rate) => {
  const numCurrent = Number(current);
  const numPrevious = Number(previous);
  const numRate = Number(rate);

  if (!Number.isFinite(numCurrent) || !Number.isFinite(numPrevious) || !Number.isFinite(numRate)) {
    return 0;
  }

  const diff = Math.max(0, numCurrent - numPrevious);
  return Math.round((diff * numRate) * 100) / 100;
};

export const buildDraftFromEntry = (entry, utilityTypes, { forEditing = false } = {}) => {
  const utilities = {};
  utilityTypes.forEach((type) => {
    const prevData = entry?.utilities?.[type];
    if (forEditing) {
      utilities[type] = {
        previous: prevData?.previous ?? '',
        current: prevData?.current ?? '',
        sum: prevData?.sum ?? 0,
      };
      return;
    }
    const previous = prevData && prevData.current !== '' && prevData.current !== undefined
      ? prevData.current
      : (prevData?.previous ?? '');
    utilities[type] = { previous, current: '', sum: prevData?.sum ?? 0 };
  });

  return {
    date: forEditing ? (entry?.date ?? new Date().toISOString().split('T')[0]) : new Date().toISOString().split('T')[0],
    utilities,
    parking: entry?.parking ?? '',
    creditCards: (entry?.creditCards || []).map((c) => ({ name: c.name, amount: c.amount ?? '' })),
    mortgages: (entry?.mortgages || []).map((m) => ({ name: m.name, amount: m.amount ?? '' })),
  };
};

export const buildEntryDetailRows = (entry, labels) => {
  const rows = [];

  Object.entries(entry?.utilities || {}).forEach(([key, val]) => {
    rows.push({
      'Услуга': labels[key] || key,
      'Пред. показ.': val.previous !== '' && val.previous !== undefined ? val.previous : '',
      'Тек. показ.': val.current !== '' && val.current !== undefined ? val.current : '',
      'Сумма': Number(val.sum) || 0,
    });
  });

  const parkingVal = Number(entry?.parking) || 0;
  if (parkingVal) {
    rows.push({ 'Услуга': labels.PARKING || 'Паркоместо', 'Пред. показ.': '', 'Тек. показ.': '', 'Сумма': parkingVal });
  }

  (entry?.mortgages || []).forEach((m) => {
    const amount = Number(m.amount) || 0;
    if (amount) {
      rows.push({ 'Услуга': m.name || labels.MORTGAGE || 'Ипотека', 'Пред. показ.': '', 'Тек. показ.': '', 'Сумма': amount });
    }
  });

  (entry?.creditCards || []).forEach((c) => {
    const amount = Number(c.amount) || 0;
    if (amount) {
      rows.push({ 'Услуга': c.name || 'Карта', 'Пред. показ.': '', 'Тек. показ.': '', 'Сумма': amount });
    }
  });

  rows.push({
    'Услуга': labels.UTILITIES_SUBTOTAL || 'Сумма услуг',
    'Пред. показ.': '',
    'Тек. показ.': '',
    'Сумма': calculateUtilitiesSubtotal(entry),
  });

  rows.push({
    'Услуга': labels.PAYMENTS_SUBTOTAL || 'Сумма платежей',
    'Пред. показ.': '',
    'Тек. показ.': '',
    'Сумма': calculatePaymentsSubtotal(entry),
  });

  rows.push({ 'Услуга': 'ИТОГО', 'Пред. показ.': '', 'Тек. показ.': '', 'Сумма': Number(entry?.total) || 0 });

  return rows;
};

// Sum of all utility rows (their `sum` fields), rounded to cents.
export const calculateUtilitiesSubtotal = (entry) => {
  let sum = 0;
  Object.values(entry?.utilities || {}).forEach((u) => { sum += parseFloat(u?.sum) || 0; });
  return Math.round(sum * 100) / 100;
};

// Parking + mortgages + credit cards (everything except utilities), rounded to cents.
export const calculatePaymentsSubtotal = (entry) => {
  let sum = parseFloat(entry?.parking) || 0;
  (entry?.mortgages || []).forEach((m) => { sum += parseFloat(m.amount) || 0; });
  (entry?.creditCards || []).forEach((c) => { sum += parseFloat(c.amount) || 0; });
  return Math.round(sum * 100) / 100;
};

export const formatCurrency = (amount) => {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'UAH',
    minimumFractionDigits: 2,
  }).format(amount);
};

const escapeCSVValue = (val) => {
  if (val === null || val === undefined) return '';

  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const exportToCSV = (data, filename = 'history.csv') => {
  if (!data || data.length === 0) return;

  const headers = Object.keys(data[0]).map(escapeCSVValue).join(',');
  const rows = data.map((item) =>
    Object.values(item).map(escapeCSVValue).join(',')
  );

  // Prepend a UTF-8 BOM so Excel detects the encoding and renders
  // Cyrillic text correctly instead of mojibake.
  const csvContent = '﻿' + [headers, ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export const exportToPDF = async (entry, labels) => {
  const doc = new jsPDF();
  let activeFont = 'Roboto';

  try {
    doc.addFileToVFS('Roboto-Regular.ttf', ROBOTO_REGULAR_BASE64);
    doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
    doc.setFont('Roboto');
  } catch (error) {
    console.error('Error loading bundled font, Cyrillic might not render properly:', error);
    activeFont = 'helvetica';
    doc.setFont('helvetica');
  }

  // Set header
  const title = `Отчет по коммунальным услугам - ${entry.date || 'черновик'}`;
  doc.setFontSize(16);
  doc.text(title, 14, 15);
  
  const tableData = [];
  
  // Utilities
  Object.entries(entry.utilities).forEach(([key, val]) => {
    const currentVal = val.current !== '' ? val.current : '-';
    const previousVal = val.previous !== '' ? val.previous : '-';
    const sumVal = parseFloat(val.sum) || 0;
    tableData.push([labels[key] || key, currentVal, previousVal, `${sumVal.toFixed(2)} ₴`]);
  });
  
  // Others
  const parkingVal = parseFloat(entry.parking) || 0;
  if (parkingVal > 0) {
    tableData.push(['Паркоместо', '-', '-', `${parkingVal.toFixed(2)} ₴`]);
  }
  
  if (entry.mortgages) {
    entry.mortgages.forEach(m => {
      const amountVal = parseFloat(m.amount) || 0;
      if (amountVal > 0) {
        tableData.push([m.name || 'Ипотека', '-', '-', `${amountVal.toFixed(2)} ₴`]);
      }
    });
  }
  
  if (entry.creditCards) {
    entry.creditCards.forEach(c => {
      const amountVal = parseFloat(c.amount) || 0;
      if (amountVal > 0) {
        tableData.push([c.name || 'Карта', '-', '-', `${amountVal.toFixed(2)} ₴`]);
      }
    });
  }
  
  const utilitiesSubtotal = calculateUtilitiesSubtotal(entry);
  tableData.push([
    { content: labels.UTILITIES_SUBTOTAL || 'Сумма услуг', colSpan: 3, styles: { halign: 'right' } },
    `${utilitiesSubtotal.toFixed(2)} ₴`
  ]);

  const paymentsSubtotal = calculatePaymentsSubtotal(entry);
  tableData.push([
    { content: labels.PAYMENTS_SUBTOTAL || 'Сумма платежей', colSpan: 3, styles: { halign: 'right' } },
    `${paymentsSubtotal.toFixed(2)} ₴`
  ]);

  const totalVal = parseFloat(entry.total) || 0;
  tableData.push([
    { content: 'ИТОГО К ОПЛАТЕ', colSpan: 3, styles: { halign: 'right', fontStyle: 'bold' } },
    { content: `${totalVal.toFixed(2)} ₴`, styles: { fontStyle: 'bold' } }
  ]);

  autoTable(doc, {
    startY: 22,
    head: [['Услуга', 'Тек. показ.', 'Пред. показ.', 'Сумма']],
    body: tableData,
    styles: { font: activeFont }, // This ensures autoTable uses the active fallback font and won't crash!
    headStyles: { fillColor: [37, 99, 235] }, // Nice blue theme matching tailwind blue-600
    theme: 'striped',
  });

  doc.save(`utility-report-${entry.date || 'draft'}.pdf`);
};

export const buildBackup = (history, rates) => ({
  app: 'tariff-tracker',
  version: 1,
  exportedAt: new Date().toISOString(),
  history: history || [],
  rates: rates || {},
});

export const exportToJSON = (history, rates, filename = 'tariff_tracker_backup.json') => {
  const blob = new Blob([JSON.stringify(buildBackup(history, rates), null, 2)], { type: 'application/json;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

// Parses and validates a backup file's text. Throws Error with a readable message on bad input.
export const parseBackup = (text) => {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Файл не является корректным JSON');
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.history)) {
    throw new Error('Неверный формат резервной копии');
  }
  const history = data.history.filter((e) => e && typeof e === 'object' && e.id !== undefined && typeof e.date === 'string');
  if (history.length !== data.history.length) {
    throw new Error('В файле есть некорректные записи');
  }
  const rates = data.rates && typeof data.rates === 'object' && !Array.isArray(data.rates) ? data.rates : null;
  return { history, rates };
};
