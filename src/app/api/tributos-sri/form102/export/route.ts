import fs from 'node:fs';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import {
  buildForm102Workbook,
  sanitizeFilenamePart,
  TEMPLATE_PATH,
  textValue,
  type CompanyExportInfo,
  type SriForm102Document,
} from '@/lib/form102-excel';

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
    const company = (companySnap.data() ?? {}) as CompanyExportInfo;
    const { buffer, fillResult } = await buildForm102Workbook(templateBuffer, form, company);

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
      { error: safeErrorMessage(error, 'No se pudo exportar el formulario 102.') },
      { status: 500 }
    );
  }
}
