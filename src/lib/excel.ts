import type { CellValue, Workbook, Worksheet } from 'exceljs';

/**
 * Lectura de Excel subidos por usuarios con ExcelJS (reemplaza a `xlsx` 0.18 de npm, que tiene
 * avisos de seguridad sin parche al leer archivos de terceros). Funciona en el navegador y en
 * el servidor. Solo .xlsx: el formato binario antiguo .xls no se acepta.
 */
export const MAX_EXCEL_BYTES = 5 * 1024 * 1024;

export class ExcelReadError extends Error {
  status = 400;
}

/** Valor plano de una celda: texto, número, booleano, fecha o '' si está vacía. */
export function plainCellValue(value: CellValue): string | number | boolean | Date {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value;
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) return value.richText.map((r) => r.text).join('');
    if ('result' in value) return plainCellValue((value as { result?: CellValue }).result ?? '');
    if ('text' in value && typeof value.text === 'string') return value.text;
    if ('error' in value) return '';
  }
  return String(value);
}

export async function loadWorkbook(data: ArrayBuffer | Uint8Array, fileName?: string): Promise<Workbook> {
  if (fileName && /\.xls$/i.test(fileName)) {
    throw new ExcelReadError('El formato .xls ya no se acepta. Abre el archivo en Excel y guárdalo como .xlsx.');
  }
  const size = data instanceof ArrayBuffer ? data.byteLength : data.length;
  if (size > MAX_EXCEL_BYTES) {
    throw new ExcelReadError('El archivo supera 5 MB. Divide la información en varios archivos.');
  }
  const ExcelJS = (await import('exceljs')).default ?? (await import('exceljs'));
  const workbook = new (ExcelJS as typeof import('exceljs')).Workbook();
  try {
    // ExcelJS acepta ArrayBuffer/Buffer; el tipo de su .d.ts es más estrecho que la realidad.
    await workbook.xlsx.load(data as unknown as ArrayBuffer);
  } catch {
    throw new ExcelReadError('No se pudo leer el archivo. Verifica que sea un Excel .xlsx válido.');
  }
  return workbook;
}

/** Hoja llamada como `preferred` (sin importar mayúsculas) o la primera. */
export function pickWorksheet(workbook: Workbook, preferred?: string): Worksheet | undefined {
  const sheets = workbook.worksheets;
  return (preferred && sheets.find((s) => s.name.toLowerCase() === preferred.toLowerCase())) || sheets[0];
}

/**
 * Filas como objetos usando la primera fila como encabezados, igual que
 * `XLSX.utils.sheet_to_json(sheet, { defval: '' })`: celdas vacías = '' y filas en blanco omitidas.
 * Las claves se crean en objetos sin prototipo (un encabezado "__proto__" no contamina nada).
 */
export function sheetToObjects(sheet: Worksheet): Record<string, unknown>[] {
  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, col) => {
    headers[col] = String(plainCellValue(cell.value)).trim();
  });
  const used = headers.map((h, i) => (h ? i : -1)).filter((i) => i > 0);
  if (!used.length) return [];

  const rows: Record<string, unknown>[] = [];
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const obj: Record<string, unknown> = Object.create(null);
    let hasValue = false;
    for (const col of used) {
      const value = plainCellValue(row.getCell(col).value);
      if (value !== '') hasValue = true;
      obj[headers[col]] = value;
    }
    if (hasValue) rows.push({ ...obj });
  }
  return rows;
}

/** Atajo: carga el archivo y devuelve las filas de la hoja preferida. */
export async function readSheetObjects(
  data: ArrayBuffer | Uint8Array,
  opts: { fileName?: string; preferredSheet?: string } = {}
) {
  const workbook = await loadWorkbook(data, opts.fileName);
  const sheet = pickWorksheet(workbook, opts.preferredSheet);
  if (!sheet) throw new ExcelReadError('El archivo no contiene hojas.');
  return sheetToObjects(sheet);
}

/** Descarga en el navegador un libro generado con ExcelJS. */
export async function downloadWorkbook(workbook: Workbook, fileName: string) {
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
