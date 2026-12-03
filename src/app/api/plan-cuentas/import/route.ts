import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import * as XLSX from 'xlsx';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import {
  parseChartAccountRow,
  type ParsedChartAccount,
} from '@/lib/chart-of-accounts-import';

async function requireMembership(companyId: string, uid: string) {
  const membershipRef = adminDb.collection('companies').doc(companyId).collection('users').doc(uid);
  const membershipSnap = await membershipRef.get();
  return membershipSnap.exists;
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decodedToken = await adminAuth.verifyIdToken(token);
    await requireActiveSession(request, decodedToken.uid);
    const uid = decodedToken.uid;

    const formData = await request.formData();
    const file = formData.get('file');
    const companyId = String(formData.get('companyId') || '').trim();
    const overwrite = String(formData.get('overwrite') || 'false') === 'true';

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es requerido' }, { status: 400 });
    }

    const hasMembership = await requireMembership(companyId, uid);
    if (!hasMembership) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa' }, { status: 403 });
    }

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Debes adjuntar un archivo Excel.' }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const workbook = XLSX.read(Buffer.from(bytes), { type: 'buffer' });
    const preferredSheetName =
      workbook.SheetNames.find((sheetName) => sheetName.toLowerCase() === 'plantilla') ??
      workbook.SheetNames[0];

    if (!preferredSheetName) {
      return NextResponse.json({ error: 'El archivo no contiene hojas.' }, { status: 400 });
    }

    const worksheet = workbook.Sheets[preferredSheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
      defval: '',
    });

    if (!rows.length) {
      return NextResponse.json({ error: 'El archivo está vacío.' }, { status: 400 });
    }

    const parsedAccounts: ParsedChartAccount[] = [];
    const errors: string[] = [];
    const seenCodes = new Set<string>();

    rows.forEach((row, index) => {
      const rowNumber = index + 2;
      const parsed = parseChartAccountRow(row, rowNumber);
      if (parsed.error || !parsed.account) {
        errors.push(parsed.error || `Fila ${rowNumber}: inválida.`);
        return;
      }

      if (seenCodes.has(parsed.account.code)) {
        errors.push(`Fila ${rowNumber}: el código ${parsed.account.code} está duplicado en el archivo.`);
        return;
      }

      seenCodes.add(parsed.account.code);
      parsedAccounts.push(parsed.account);
    });

    if (errors.length) {
      return NextResponse.json(
        { error: 'El archivo contiene errores de validación.', details: errors },
        { status: 400 }
      );
    }

    const accountsCollection = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('chart_of_accounts');

    const existingSnaps = await Promise.all(
      parsedAccounts.map((account) => accountsCollection.doc(account.code).get())
    );

    const existingCodes = existingSnaps.filter((snap) => snap.exists).map((snap) => snap.id);

    if (existingCodes.length && !overwrite) {
      return NextResponse.json(
        {
          error: 'Ya existen cuentas con algunos códigos del archivo.',
          details: existingCodes.map((code) => `El código ${code} ya existe en la empresa.`),
        },
        { status: 409 }
      );
    }

    const batch = adminDb.batch();
    parsedAccounts.forEach((account) => {
      const accountRef = accountsCollection.doc(account.code);
      batch.set(
        accountRef,
        {
          code: account.code,
          name: account.name,
          type: account.type,
          nature: account.nature,
          financialGroup: account.financialGroup,
          parentId: account.parentId,
          isActive: account.isActive,
          acceptsEntries: account.acceptsEntries,
          description: account.description,
          balance: 0,
          createdBy: uid,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: overwrite }
      );
    });

    await batch.commit();

    return NextResponse.json({
      success: true,
      imported: parsedAccounts.length,
      overwritten: overwrite ? existingCodes.length : 0,
      message: `Se importaron ${parsedAccounts.length} cuentas correctamente.`,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error en importación de plan de cuentas:', error);
    return NextResponse.json(
      { error: error.message || 'No se pudo importar el archivo.' },
      { status: 500 }
    );
  }
}
