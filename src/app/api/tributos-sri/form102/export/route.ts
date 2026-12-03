import fs from 'node:fs';
import { accessDeniedResponse } from '@/lib/http-error';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';

type SriForm102Document = {
  formCode?: string;
  periodYear?: number;
  casilleros?: Record<string, number>;
  resumenEjecutivo?: Record<string, number>;
  sourceDetails?: Array<Record<string, unknown>>;
  updatedAt?: unknown;
};

type CompanyExportInfo = {
  name?: string;
  razonSocial?: string;
  legalName?: string;
  ruc?: string;
};

type FillResult = {
  filledCodes: string[];
  missingCodes: string[];
};

const TEMPLATE_PATH = path.join(
  process.cwd(),
  'public',
  'templates',
  'formulario-102-renta-personas-naturales.xlsx'
);

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
};

const textValue = (value: unknown) => String(value ?? '').trim();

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

const thinBorder = {
  top: { style: 'thin', color: { rgb: excelTheme.border } },
  bottom: { style: 'thin', color: { rgb: excelTheme.border } },
  left: { style: 'thin', color: { rgb: excelTheme.border } },
  right: { style: 'thin', color: { rgb: excelTheme.border } },
};

const sanitizeFilenamePart = (value: string) =>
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

function fillCasilleros(workbook: XLSX.WorkBook, casilleros: Record<string, number>): FillResult {
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const found = new Set<string>();

  for (const address of Object.keys(sheet)) {
    if (address.startsWith('!')) continue;

    const code = String(sheet[address]?.v ?? '').trim();
    if (!Object.prototype.hasOwnProperty.call(casilleros, code)) continue;

    const decoded = XLSX.utils.decode_cell(address);
    const targetAddress = XLSX.utils.encode_cell({ r: decoded.r, c: decoded.c + 1 });
    const currentStyle = sheet[targetAddress]?.s ?? sheet[address]?.s;
    sheet[targetAddress] = {
      ...(sheet[targetAddress] ?? {}),
      t: 'n',
      v: numberValue(casilleros[code]),
      z: '#,##0.00',
      s: currentStyle,
    };
    found.add(code);
  }

  const allCodes = Object.keys(casilleros).sort((a, b) => Number(a) - Number(b));
  return {
    filledCodes: allCodes.filter((code) => found.has(code)),
    missingCodes: allCodes.filter((code) => !found.has(code)),
  };
}

function setCell(sheet: XLSX.WorkSheet, address: string, value: string | number, type: 's' | 'n' = 's') {
  sheet[address] = {
    ...(sheet[address] ?? {}),
    t: type,
    v: value,
  };
}

function mergeStyle(sheet: XLSX.WorkSheet, address: string, style: Record<string, unknown>) {
  sheet[address] = {
    ...(sheet[address] ?? { t: 's', v: '' }),
    s: {
      ...((sheet[address] as any)?.s ?? {}),
      ...style,
    },
  };
}

function styleRange(sheet: XLSX.WorkSheet, range: string, style: Record<string, unknown>) {
  const decoded = XLSX.utils.decode_range(range);
  for (let row = decoded.s.r; row <= decoded.e.r; row += 1) {
    for (let col = decoded.s.c; col <= decoded.e.c; col += 1) {
      mergeStyle(sheet, XLSX.utils.encode_cell({ r: row, c: col }), style);
    }
  }
}

function formatNumberRange(sheet: XLSX.WorkSheet, range: string, format = '$#,##0.00') {
  const decoded = XLSX.utils.decode_range(range);
  for (let row = decoded.s.r; row <= decoded.e.r; row += 1) {
    for (let col = decoded.s.c; col <= decoded.e.c; col += 1) {
      const address = XLSX.utils.encode_cell({ r: row, c: col });
      if (sheet[address]?.t === 'n') {
        sheet[address].z = format;
      }
    }
  }
}

function applyWorkbookView(workbook: XLSX.WorkBook, activeTab = 0) {
  workbook.Workbook = {
    ...(workbook.Workbook ?? {}),
    Views: [{ activeTab } as unknown as XLSX.WBView],
  };
}

function addSummarySheet(
  workbook: XLSX.WorkBook,
  form: SriForm102Document,
  company: CompanyExportInfo,
  fillResult: FillResult
) {
  const companyName = textValue(company.razonSocial || company.legalName || company.name) || 'Empresa ContabFlow';
  const companyRuc = textValue(company.ruc) || 'No configurado';
  const summary = form.resumenEjecutivo ?? {};
  const casilleros = form.casilleros ?? {};
  const missingCodes = fillResult.missingCodes.join(', ') || 'Ninguno';

  const rows = [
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

  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [{ wch: 48 }, { wch: 38 }];
  sheet['!rows'] = [{ hpt: 28 }, { hpt: 21 }];
  sheet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 1 } },
  ];

  setCell(sheet, 'A1', 'Formulario 102 - Impuesto a la Renta Personas Naturales');
  setCell(sheet, 'A2', 'Exportación profesional generada desde ContabFlow');

  styleRange(sheet, 'A1:B1', {
    font: { bold: true, color: { rgb: excelTheme.white }, sz: 16 },
    fill: { fgColor: { rgb: excelTheme.blue } },
    alignment: { horizontal: 'center', vertical: 'center' },
  });
  styleRange(sheet, 'A2:B2', {
    font: { italic: true, color: { rgb: excelTheme.blueDark } },
    fill: { fgColor: { rgb: excelTheme.blueLight } },
    alignment: { horizontal: 'center', vertical: 'center' },
  });
  styleRange(sheet, 'A4:B12', {
    border: thinBorder,
    alignment: { vertical: 'center', wrapText: true },
  });
  styleRange(sheet, 'A14:B14', {
    font: { bold: true, color: { rgb: excelTheme.white } },
    fill: { fgColor: { rgb: excelTheme.green } },
    border: thinBorder,
  });
  styleRange(sheet, 'A15:B21', {
    border: thinBorder,
    alignment: { vertical: 'center' },
  });
  styleRange(sheet, 'A23:B23', {
    font: { bold: true, color: { rgb: excelTheme.white } },
    fill: { fgColor: { rgb: excelTheme.blueDark } },
    border: thinBorder,
  });
  styleRange(sheet, 'A24:B37', {
    border: thinBorder,
    alignment: { vertical: 'center' },
  });
  mergeStyle(sheet, 'B9', {
    font: {
      bold: true,
      color: { rgb: fillResult.missingCodes.length === 0 ? excelTheme.green : excelTheme.amberText },
    },
    fill: { fgColor: { rgb: fillResult.missingCodes.length === 0 ? excelTheme.greenLight : excelTheme.amber } },
  });
  formatNumberRange(sheet, 'B10:B11', '#,##0');
  formatNumberRange(sheet, 'B15:B21');
  formatNumberRange(sheet, 'B24:B37');
  sheet['!autofilter'] = { ref: 'A23:B37' };
  (sheet as XLSX.WorkSheet & { '!freeze'?: unknown })['!freeze'] = { xSplit: 0, ySplit: 14 };

  XLSX.utils.book_append_sheet(workbook, sheet, safeSheetName('Resumen ContabFlow'));
  workbook.SheetNames = [
    safeSheetName('Resumen ContabFlow'),
    ...workbook.SheetNames.filter((name) => name !== safeSheetName('Resumen ContabFlow')),
  ];
}

function addAuditSheet(workbook: XLSX.WorkBook, form: SriForm102Document, fillResult: FillResult) {
  const sourceDetails = form.sourceDetails ?? [];
  const rows = [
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
      item.code ?? '',
      item.name ?? '',
      item.financialGroup ?? '',
      item.targetLabel ?? item.target ?? '',
      Array.isArray(item.casilleros) ? item.casilleros.join(', ') : '',
      Array.isArray(item.entryIds) ? item.entryIds.length : 0,
      item.lineCount ?? 0,
      item.sourceKind ?? 'contable',
      numberValue(item.amount),
    ]),
  ];

  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [
    { wch: 24 },
    { wch: 42 },
    { wch: 22 },
    { wch: 30 },
    { wch: 24 },
    { wch: 10 },
    { wch: 10 },
    { wch: 12 },
    { wch: 14 },
  ];
  styleRange(sheet, 'A1:I6', {
    border: thinBorder,
    alignment: { vertical: 'center', wrapText: true },
  });
  styleRange(sheet, 'A8:I8', {
    font: { bold: true, color: { rgb: excelTheme.white }, sz: 13 },
    fill: { fgColor: { rgb: excelTheme.blue } },
    alignment: { horizontal: 'center' },
  });
  styleRange(sheet, 'A9:I9', {
    font: { bold: true, color: { rgb: excelTheme.white } },
    fill: { fgColor: { rgb: excelTheme.blueDark } },
    border: thinBorder,
  });
  if (sourceDetails.length > 0) {
    const lastRow = 9 + sourceDetails.length;
    styleRange(sheet, `A10:I${lastRow}`, {
      border: thinBorder,
      alignment: { vertical: 'center', wrapText: true },
    });
    formatNumberRange(sheet, `I10:I${lastRow}`);
    sheet['!autofilter'] = { ref: `A9:I${lastRow}` };
  }
  (sheet as XLSX.WorkSheet & { '!freeze'?: unknown })['!freeze'] = { xSplit: 0, ySplit: 9 };
  XLSX.utils.book_append_sheet(workbook, sheet, safeSheetName('Trazabilidad ContabFlow'));
}

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();
    const year = Number(request.nextUrl.searchParams.get('year'));

    if (!companyId || !year) {
      return NextResponse.json({ error: 'Empresa y año fiscal son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite exportar formularios SRI.'
    );
    await requireCompanyPlan(companyId, 'pro', 'Formulario 102', 'exportar el formulario 102');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [companySnap, formSnap] = await Promise.all([
      companyRef.get(),
      companyRef.collection('sri_forms').doc(`102-${year}`).get(),
    ]);

    if (!formSnap.exists) {
      return NextResponse.json(
        { error: 'Primero guarda la declaración 102 para poder exportarla.' },
        { status: 404 }
      );
    }

    if (!fs.existsSync(TEMPLATE_PATH)) {
      return NextResponse.json(
        { error: 'No se encontró la plantilla Excel del formulario 102.' },
        { status: 500 }
      );
    }

    const form = formSnap.data() as SriForm102Document;
    if (String(form.formCode || '') !== '102' || !form.casilleros) {
      return NextResponse.json(
        { error: 'El documento guardado no corresponde al formulario 102.' },
        { status: 400 }
      );
    }

    const templateBuffer = fs.readFileSync(TEMPLATE_PATH);
    const workbook = XLSX.read(templateBuffer, { type: 'buffer', cellStyles: true });
    const fillResult = fillCasilleros(workbook, form.casilleros);
    const company = (companySnap.data() ?? {}) as CompanyExportInfo;

    addSummarySheet(workbook, form, company, fillResult);
    addAuditSheet(workbook, form, fillResult);
    applyWorkbookView(workbook, 0);

    workbook.Props = {
      ...(workbook.Props ?? {}),
      Title: `Formulario 102 ${year}`,
      Subject: 'Impuesto a la Renta Personas Naturales',
      Author: 'ContabFlow',
      Company: textValue(company.razonSocial || company.legalName || company.name) || 'ContabFlow',
      Keywords: 'Formulario 102, SRI, ContabFlow, Impuesto a la Renta',
    };

    const buffer = XLSX.write(workbook, {
      type: 'buffer',
      bookType: 'xlsx',
      cellStyles: true,
    });

    const companyName = textValue(company.razonSocial || company.legalName || company.name);
    const filename = `contabflow-formulario-102-${sanitizeFilenamePart(companyName)}-${year}.xlsx`;

    return new NextResponse(buffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
        'X-Form102-Filled-Codes': String(fillResult.filledCodes.length),
        'X-Form102-Missing-Codes': fillResult.missingCodes.join(','),
      },
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: error.message || 'No se pudo exportar el formulario 102.' },
      { status: 500 }
    );
  }
}
