import * as XLSX from 'xlsx';

export interface ParsedWorkbookSheets {
  fileName: string;
  sheetCount: number;
  sheetNames: string[];
  combinedText: string;
  oltText: string;
  billingText: string;
}

const EXCEL_EXT_RE = /\.(xlsx|xls|xlsm|xlsb|ods)$/i;

function sheetHasOltSignals(csvText: string): boolean {
  const sample = csvText.slice(0, 6000);
  if (/([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}/.test(sample)) return true;
  const firstLines = sample.split(/\r?\n/).slice(0, 12).join(' ').toLowerCase();
  return /\bmac\b|\bpon\b|rx_?dbm|tx_?dbm|\bonu\b|distance|length_?m/.test(firstLines);
}

function sheetHasBillingSignals(csvText: string): boolean {
  const sample = csvText.slice(0, 6000);
  const firstLines = sample.split(/\r?\n/).slice(0, 12).join(' ').toLowerCase();
  if (
    /(cid|customer|subscriber|client|pppoe|mobile|phone|package|monthly|bill|fee|address|বকেয়া|নাম|মোবাইল|ঠিকানা|টাকা|প্যাকেজ)/.test(
      firstLines
    )
  ) {
    return true;
  }
  return /01[3-9]\d{8}/.test(sample);
}

/**
 * Reads either a binary Excel workbook (.xlsx/.xls/.ods) or plain text spreadsheet (.csv/.tsv/.html/.json)
 * and extracts normalized CSV/text plus smart OLT vs Billing sheet routing.
 */
export async function readSpreadsheetFile(file: File): Promise<ParsedWorkbookSheets> {
  const isBinaryExcel =
    EXCEL_EXT_RE.test(file.name) ||
    file.type.includes('spreadsheet') ||
    file.type.includes('excel') ||
    file.type.includes('ms-excel');

  if (!isBinaryExcel) {
    const text = await file.text();
    const looksOlt = sheetHasOltSignals(text);
    const looksBilling = sheetHasBillingSignals(text);
    return {
      fileName: file.name,
      sheetCount: 1,
      sheetNames: [file.name],
      combinedText: text,
      oltText: looksOlt || !looksBilling ? text : '',
      billingText: looksBilling || !looksOlt ? text : '',
    };
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const sheetNames = workbook.SheetNames || [];

  const oltChunks: string[] = [];
  const billingChunks: string[] = [];
  const allChunks: string[] = [];

  for (const name of sheetNames) {
    const ws = workbook.Sheets[name];
    if (!ws) continue;
    const csv = XLSX.utils.sheet_to_csv(ws, {
      FS: ',',
      RS: '\n',
      blankrows: false,
      strip: true,
    });
    if (!csv.trim()) continue;
    allChunks.push(csv);

    const lowerName = name.toLowerCase();
    const isOltByName = /olt|onu|pon|optical|gpon|epon/.test(lowerName);
    const isBillByName = /cust|bill|client|user|sub|bhola|কাস্টমার|বিল/.test(lowerName);

    const hasOlt = isOltByName || sheetHasOltSignals(csv);
    const hasBill = isBillByName || sheetHasBillingSignals(csv);

    if (hasOlt && hasBill) {
      // Combined Excel sheet with both Customer + OLT columns
      oltChunks.push(csv);
      billingChunks.push(csv);
    } else if (hasOlt) {
      oltChunks.push(csv);
    } else if (hasBill) {
      billingChunks.push(csv);
    } else {
      // Unknown single sheet: keep available in combinedText
      oltChunks.push(csv);
      billingChunks.push(csv);
    }
  }

  return {
    fileName: file.name,
    sheetCount: sheetNames.length,
    sheetNames,
    combinedText: allChunks.join('\n'),
    oltText: oltChunks.join('\n'),
    billingText: billingChunks.join('\n'),
  };
}

export function downloadExcelWorkbook(
  filename: string,
  sheets: Array<{ name: string; csvOrRows: string }>
) {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const lines = s.csvOrRows
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const out: string[] = [];
        let cur = '';
        let inQ = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') {
            if (inQ && line[i + 1] === '"') {
              cur += '"';
              i++;
            } else {
              inQ = !inQ;
            }
          } else if (ch === ',' && !inQ) {
            out.push(cur);
            cur = '';
          } else {
            cur += ch;
          }
        }
        out.push(cur);
        return out;
      });
    const ws = XLSX.utils.aoa_to_sheet(lines);
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  XLSX.writeFile(wb, filename);
}
