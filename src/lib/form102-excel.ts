import path from 'node:path';
import ExcelJS from 'exceljs';
import { plainCellValue } from '@/lib/excel';

/** Exportación del formulario 102 (IR personas naturales) sobre la plantilla oficial, con ExcelJS. */
export type SriForm102Document = {
  formCode?: string;
  periodYear?: number;
  casilleros?: Record<string, number>;
  resumenEjecutivo?: Record<string, number>;
  sourceDetails?: Array<Record<string, unknown>>;
  updatedAt?: unknown;
};

export type CompanyExportInfo = {
  name?: string;
  razonSocial?: string;
  legalName?: string;
  ruc?: string;
};

export type FillResult = {
  filledCodes: string[];
  missingCodes: string[];
};

export const TEMPLATE_PATH = path.join(
  process.cwd(),
  'public',
  'templates',
  'formulario-102-renta-personas-naturales.xlsx'
);

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
};

export const textValue = (value: unknown) => String(value ?? '').trim();

const money = (value: unknown) => numberValue(value);

const safeSheetName = (name: string) => name.slice(0, 31);

const excelTheme = {
  blue: '1E61F0',
  blueDark: '153E9F',
  blueLight: 'EAF2FF',
  green: '107C41',
  greenLight: 'EAF7EF',
  amber: 'FFF7E6',
  amberText: 'B45309',
  border: 'D9E2F3',
  white: 'FFFFFF',
};

const argb = (hex: string) => `FF${hex}`;

const thinBorder: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: argb(excelTheme.border) } },
  bottom: { style: 'thin', color: { argb: argb(excelTheme.border) } },
  left: { style: 'thin', color: { argb: argb(excelTheme.border) } },
  right: { style: 'thin', color: { argb: argb(excelTheme.border) } },
};

const solid = (hex: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } });

export const sanitizeFilenamePart = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 60) || 'empresa';

const formatExportDate = () =>
  new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/Guayaquil',
  }).format(new Date());

/** Escribe cada casillero calculado en la celda a la derecha de su código en la plantilla del SRI. */
function fillCasilleros(workbook: ExcelJS.Workbook, casilleros: Record<string, number>): FillResult {
  const sheet = workbook.worksheets[0];
  const found = new Set<string>();

  sheet.eachRow({ includeEmpty: false }, (row) => {
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      const code = String(plainCellValue(cell.value)).trim();
      if (!Object.prototype.hasOwnProperty.call(casilleros, code)) return;
      const target = row.getCell(col + 1);
      target.value = numberValue(casilleros[code]);
      target.numFmt = '#,##0.00';
      found.add(code);
    });
  });

  const allCodes = Object.keys(casilleros).sort((a, b) => Number(a) - Number(b));
  return {
    filledCodes: allCodes.filter((code) => found.has(code)),
    missingCodes: allCodes.filter((code) => !found.has(code)),
  };
}

type RangeStyle = {
  font?: Partial<ExcelJS.Font>;
  fill?: ExcelJS.Fill;
  border?: Partial<ExcelJS.Borders>;
  alignment?: Partial<ExcelJS.Alignment>;
  numFmt?: string;
};

function styleRange(sheet: ExcelJS.Worksheet, range: string, style: RangeStyle) {
  const [start, end = start] = range.split(':');
  const s = sheet.getCell(start);
  const e = sheet.getCell(end);
  for (let r = Number(s.row); r <= Number(e.row); r += 1) {
    for (let c = Number(s.col); c <= Number(e.col); c += 1) {
      const cell = sheet.getCell(r, c);
      if (style.font) cell.font = { ...(cell.font ?? {}), ...style.font };
      if (style.fill) cell.fill = style.fill;
      if (style.border) cell.border = style.border;
      if (style.alignment) cell.alignment = { ...(cell.alignment ?? {}), ...style.alignment };
      if (style.numFmt && typeof cell.value === 'number') cell.numFmt = style.numFmt;
    }
  }
}

function addSummarySheet(
  workbook: ExcelJS.Workbook,
  form: SriForm102Document,
  company: CompanyExportInfo,
  fillResult: FillResult
) {
  const companyName = textValue(company.razonSocial || company.legalName || company.name) || 'Empresa ContabFlow';
  const companyRuc = textValue(company.ruc) || 'No configurado';
  const summary = form.resumenEjecutivo ?? {};
  const casilleros = form.casilleros ?? {};
  const missingCodes = fillResult.missingCodes.join(', ') || 'Ninguno';

  const rows: (string | number)[][] = [
    ['Formulario 102 - Impuesto a la Renta Personas Naturales'],
    ['Exportación profesional generada desde ContabFlow'],
    [],
    ['Empresa', companyName],
    ['RUC', companyRuc],
    ['Año fiscal', form.periodYear ?? ''],
    ['Fecha de exportación', formatExportDate()],
    ['Documento fuente', `companies/{empresaId}/sri_forms/102-${form.periodYear ?? ''}`],
    ['Estado de validación', fillResult.missingCodes.length === 0 ? 'Plantilla completa' : 'Revisar casilleros no ubicados'],
    ['Casilleros alimentados', fillResult.filledCodes.length],
    ['Casilleros calculados no ubicados en plantilla', fillResult.missingCodes.length],
    ['Detalle de no ubicados', missingCodes],
    [],
    ['Indicadores principales', 'Valor'],
    ['Total ingresos', money(summary.totalIngresos)],
    ['Base imponible 832', money(summary.baseImponible)],
    ['Impuesto causado 839', money(summary.impuestoCausado)],
    ['Rebaja gastos personales 828', money(summary.rebajaGastosPersonales)],
    ['Créditos y retenciones', money(summary.creditosAplicados)],
    ['IR a pagar 868', money(summary.impuestoRentaPagar)],
    ['Saldo a favor 869', money(summary.saldoFavorContribuyente)],
    [],
    ['Casilleros clave', 'Valor'],
    ['767 Obligado a llevar contabilidad', money(casilleros['767'])],
    ['773 Vivienda', money(casilleros['773'])],
    ['774 Salud', money(casilleros['774'])],
    ['775 Educación, arte y cultura', money(casilleros['775'])],
    ['776 Alimentación', money(casilleros['776'])],
    ['777 Vestimenta', money(casilleros['777'])],
    ['796 Turismo', money(casilleros['796'])],
    ['797 Total gastos personales', money(casilleros['797'])],
    ['828 Rebaja gastos personales', money(casilleros['828'])],
    ['832 Base imponible', money(casilleros['832'])],
    ['839 Impuesto causado', money(casilleros['839'])],
    ['868 IR a pagar', money(casilleros['868'])],
    ['869 Saldo a favor', money(casilleros['869'])],
    ['902 Total a pagar', money(casilleros['902'])],
  ];

  const sheet = workbook.addWorksheet(safeSheetName('Resumen ContabFlow'), {
    views: [{ state: 'frozen', ySplit: 14 }],
  });
  // Primera pestaña del libro
  (sheet as ExcelJS.Worksheet & { orderNo: number }).orderNo = -1;
  rows.forEach((row) => sheet.addRow(row));
  sheet.getColumn(1).width = 48;
  sheet.getColumn(2).width = 38;
  sheet.getRow(1).height = 28;
  sheet.getRow(2).height = 21;
  sheet.mergeCells('A1:B1');
  sheet.mergeCells('A2:B2');

  styleRange(sheet, 'A1:B1', {
    font: { bold: true, color: { argb: argb(excelTheme.white) }, size: 16 },
    fill: solid(excelTheme.blue),
    alignment: { horizontal: 'center', vertical: 'middle' },
  });
  styleRange(sheet, 'A2:B2', {
    font: { italic: true, color: { argb: argb(excelTheme.blueDark) } },
    fill: solid(excelTheme.blueLight),
    alignment: { horizontal: 'center', vertical: 'middle' },
  });
  styleRange(sheet, 'A4:B12', { border: thinBorder, alignment: { vertical: 'middle', wrapText: true } });
  styleRange(sheet, 'A14:B14', {
    font: { bold: true, color: { argb: argb(excelTheme.white) } },
    fill: solid(excelTheme.green),
    border: thinBorder,
  });
  styleRange(sheet, 'A15:B21', { border: thinBorder, alignment: { vertical: 'middle' } });
  styleRange(sheet, 'A23:B23', {
    font: { bold: true, color: { argb: argb(excelTheme.white) } },
    fill: solid(excelTheme.blueDark),
    border: thinBorder,
  });
  styleRange(sheet, 'A24:B37', { border: thinBorder, alignment: { vertical: 'middle' } });
  const complete = fillResult.missingCodes.length === 0;
  styleRange(sheet, 'B9', {
    font: { bold: true, color: { argb: argb(complete ? excelTheme.green : excelTheme.amberText) } },
    fill: solid(complete ? excelTheme.greenLight : excelTheme.amber),
  });
  styleRange(sheet, 'B10:B11', { numFmt: '#,##0' });
  styleRange(sheet, 'B15:B21', { numFmt: '$#,##0.00' });
  styleRange(sheet, 'B24:B37', { numFmt: '$#,##0.00' });
  sheet.autoFilter = 'A23:B37';
}

function addAuditSheet(workbook: ExcelJS.Workbook, form: SriForm102Document, fillResult: FillResult) {
  const sourceDetails = form.sourceDetails ?? [];
  const rows: (string | number)[][] = [
    ['Formulario', '102 - IR Persona Natural Obligada'],
    ['Año fiscal', form.periodYear ?? ''],
    ['Casilleros llenados en plantilla', fillResult.filledCodes.length],
    ['Casilleros calculados no ubicados', fillResult.missingCodes.length],
    ['No ubicados', fillResult.missingCodes.join(', ') || 'Ninguno'],
    ['Generado por', 'ContabFlow'],
    [],
    ['Trazabilidad contable'],
    ['Cuenta', 'Nombre', 'Grupo', 'Destino', 'Casilleros', 'Asientos', 'Lineas', 'Fuente', 'Valor'],
    ...sourceDetails.map((item) => [
      String(item.code ?? ''),
      String(item.name ?? ''),
      String(item.financialGroup ?? ''),
      String(item.targetLabel ?? item.target ?? ''),
      Array.isArray(item.casilleros) ? item.casilleros.join(', ') : '',
      Array.isArray(item.entryIds) ? item.entryIds.length : 0,
      Number(item.lineCount ?? 0),
      String(item.sourceKind ?? 'contable'),
      numberValue(item.amount),
    ]),
  ];

  const sheet = workbook.addWorksheet(safeSheetName('Trazabilidad ContabFlow'), {
    views: [{ state: 'frozen', ySplit: 9 }],
  });
  rows.forEach((row) => sheet.addRow(row));
  [24, 42, 22, 30, 24, 10, 10, 12, 14].forEach((width, i) => {
    sheet.getColumn(i + 1).width = width;
  });
  styleRange(sheet, 'A1:I6', { border: thinBorder, alignment: { vertical: 'middle', wrapText: true } });
  styleRange(sheet, 'A8:I8', {
    font: { bold: true, color: { argb: argb(excelTheme.white) }, size: 13 },
    fill: solid(excelTheme.blue),
    alignment: { horizontal: 'center' },
  });
  styleRange(sheet, 'A9:I9', {
    font: { bold: true, color: { argb: argb(excelTheme.white) } },
    fill: solid(excelTheme.blueDark),
    border: thinBorder,
  });
  if (sourceDetails.length > 0) {
    const lastRow = 9 + sourceDetails.length;
    styleRange(sheet, `A10:I${lastRow}`, { border: thinBorder, alignment: { vertical: 'middle', wrapText: true } });
    styleRange(sheet, `I10:I${lastRow}`, { numFmt: '$#,##0.00' });
    sheet.autoFilter = `A9:I${lastRow}`;
  }
}

/** Genera el .xlsx del formulario 102 a partir de la plantilla oficial (usado por la ruta y las pruebas). */
export async function buildForm102Workbook(
  templateBuffer: Buffer,
  form: SriForm102Document,
  company: CompanyExportInfo
) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(templateBuffer as unknown as ArrayBuffer);
  const fillResult = fillCasilleros(workbook, form.casilleros ?? {});
  addSummarySheet(workbook, form, company, fillResult);
  addAuditSheet(workbook, form, fillResult);
  workbook.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 0, visibility: 'visible' }];
  workbook.title = `Formulario 102 ${form.periodYear ?? ''}`;
  workbook.subject = 'Impuesto a la Renta Personas Naturales';
  workbook.creator = 'ContabFlow';
  workbook.company = textValue(company.razonSocial || company.legalName || company.name) || 'ContabFlow';
  workbook.keywords = 'Formulario 102, SRI, ContabFlow, Impuesto a la Renta';
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return { buffer, fillResult };
}

