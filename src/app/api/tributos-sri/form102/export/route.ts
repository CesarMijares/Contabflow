import fs from 'node:fs';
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

function fillCasilleros(workbook: XLSX.WorkBook, casilleros: Record<string, number>) {
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const filled: string[] = [];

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
    filled.push(code);
  }

  return filled;
}

function addAuditSheet(workbook: XLSX.WorkBook, form: SriForm102Document, filledCodes: string[]) {
  const rows = [
    ['Formulario', '102 - IR Persona Natural Obligada'],
    ['Año fiscal', form.periodYear ?? ''],
    ['Casilleros llenados', filledCodes.length],
    ['Generado por', 'ContabFlow'],
    [],
    ['Resumen'],
    ['Total ingresos', numberValue(form.resumenEjecutivo?.totalIngresos)],
    ['Base imponible', numberValue(form.resumenEjecutivo?.baseImponible)],
    ['Impuesto causado', numberValue(form.resumenEjecutivo?.impuestoCausado)],
    ['IR a pagar', numberValue(form.resumenEjecutivo?.impuestoRentaPagar)],
    ['Saldo a favor', numberValue(form.resumenEjecutivo?.saldoFavorContribuyente)],
    [],
    ['Trazabilidad contable'],
    ['Cuenta', 'Nombre', 'Grupo', 'Destino', 'Valor'],
    ...(form.sourceDetails ?? []).map((item) => [
      item.code ?? '',
      item.name ?? '',
      item.financialGroup ?? '',
      item.target ?? '',
      numberValue(item.amount),
    ]),
  ];

  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [{ wch: 24 }, { wch: 42 }, { wch: 22 }, { wch: 24 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(workbook, sheet, 'Trazabilidad ContabFlow');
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

    const formSnap = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('sri_forms')
      .doc(`102-${year}`)
      .get();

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
    const filledCodes = fillCasilleros(workbook, form.casilleros);
    addAuditSheet(workbook, form, filledCodes);
    workbook.Props = {
      ...(workbook.Props ?? {}),
      Title: `Formulario 102 ${year}`,
      Subject: 'Impuesto a la Renta Personas Naturales',
      Author: 'ContabFlow',
    };

    const buffer = XLSX.write(workbook, {
      type: 'buffer',
      bookType: 'xlsx',
      cellStyles: true,
    });

    return new NextResponse(buffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="formulario-102-${year}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo exportar el formulario 102.' },
      { status: 500 }
    );
  }
}
