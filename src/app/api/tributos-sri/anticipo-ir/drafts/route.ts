import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import {
  calculateDraftMetadata,
  getAuthContext,
  normalizeLines,
  type AccountingLineInput,
} from '@/lib/accounting-admin';

type AccountData = {
  id: string;
  code?: string;
  name?: string;
  type?: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  isActive?: boolean;
  acceptsEntries?: boolean;
};

const numberValue = (value: unknown) => {
  const next = Number(value ?? 0);
  return Number.isFinite(next) ? next : 0;
};

const money = (value: unknown) => Number(numberValue(value).toFixed(2));

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const findAccount = (
  accounts: AccountData[],
  options: {
    include: string[];
    types?: AccountData['type'][];
  }
) => {
  const include = options.include.map(normalize);
  return (
    accounts.find((account) => {
      const haystack = normalize(`${account.code || ''} ${account.name || ''} ${account.type || ''}`);
      const validType = !options.types || options.types.includes(account.type);
      const acceptsEntries = account.acceptsEntries !== false;
      return account.isActive !== false && acceptsEntries && validType && include.every((term) => haystack.includes(term));
    }) ?? null
  );
};

const makeLine = (
  account: AccountData | null,
  debe: number,
  haber: number
): AccountingLineInput => ({
  accountId: account?.id ?? '',
  accountCode: account?.code ?? account?.id ?? '',
  accountName: account?.name ?? '',
  debe: money(debe),
  haber: money(haber),
});

function anticipoMath(input: {
  activos: number;
  patrimonio: number;
  ingresos: number;
  costos: number;
  retencionesAnteriores: number;
  exoneraciones: number;
  utilidadAntesIr: number;
  tasaIr: number;
}) {
  const componenteActivos = money(input.activos * 0.002);
  const componentePatrimonio = money(input.patrimonio * 0.002);
  const componenteIngresos = money(input.ingresos * 0.004);
  const componenteCostos = money(input.costos * 0.004);
  const anticipoBruto = money(
    componenteActivos + componentePatrimonio + componenteIngresos + componenteCostos
  );
  const anticipoNeto = Math.max(
    money(anticipoBruto - input.retencionesAnteriores - input.exoneraciones),
    0
  );
  const cuota = money(anticipoNeto / 2);
  const impuestoCausado = Math.max(money(input.utilidadAntesIr * (input.tasaIr / 100)), 0);
  const saldoFinal = money(impuestoCausado - anticipoNeto - input.retencionesAnteriores);

  return {
    componenteActivos,
    componentePatrimonio,
    componenteIngresos,
    componenteCostos,
    anticipoBruto,
    anticipoNeto,
    cuota,
    impuestoCausado,
    saldoFinal,
  };
}

async function createDraft(params: {
  companyId: string;
  uid: string;
  date: string;
  description: string;
  operationId: string;
  lines: AccountingLineInput[];
}) {
  const normalizedLines = normalizeLines(params.lines);
  const metadata = calculateDraftMetadata(normalizedLines);

  if (!metadata.isBalanced || metadata.validationErrors.length > 0) {
    throw new Error(
      `No se pudo generar ${params.description}: ${metadata.validationErrors.join(' ')}`
    );
  }

  const entryRef = adminDb
    .collection('companies')
    .doc(params.companyId)
    .collection('journal_entries')
    .doc();

  await entryRef.set({
    companyId: params.companyId,
    date: params.date,
    description: params.description,
    status: 'DRAFT',
    ref: {
      module: 'tributos-sri',
      operationId: params.operationId,
    },
    reference: {
      module: 'tributos-sri',
      operationId: params.operationId,
    },
    draftLines: metadata.lines,
    totals: metadata.totals,
    lineCount: metadata.lineCount,
    isBalanced: metadata.isBalanced,
    validationErrors: metadata.validationErrors,
    createdBy: params.uid,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  return entryRef.id;
}

export async function POST(request: NextRequest) {
  try {
    const { uid } = await getAuthContext(request);
    const body = await request.json();

    const companyId = String(body.companyId || '').trim();
    const year = Number(body.year);
    const input = {
      activos: numberValue(body.activos),
      patrimonio: numberValue(body.patrimonio),
      ingresos: numberValue(body.ingresos),
      costos: numberValue(body.costos),
      retencionesAnteriores: numberValue(body.retencionesAnteriores),
      exoneraciones: numberValue(body.exoneraciones),
      utilidadAntesIr: numberValue(body.utilidadAntesIr),
      tasaIr: numberValue(body.tasaIr || 25),
    };

    if (!companyId || !year) {
      return NextResponse.json({ error: 'Empresa y año fiscal son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite generar anticipo IR.'
    );
    await requireCompanyPlan(companyId, 'pro', 'Anticipo IR', 'generar borradores de anticipo IR');

    const accountsSnap = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('chart_of_accounts')
      .get();
    const accounts: AccountData[] = accountsSnap.docs.map((item) => ({
      id: item.id,
      ...(item.data() as Omit<AccountData, 'id'>),
    }));

    const anticipoAccount = findAccount(accounts, {
      include: ['anticipo', 'renta'],
      types: ['ASSET'],
    });
    const bancosAccount =
      findAccount(accounts, { include: ['banco'], types: ['ASSET'] }) ??
      findAccount(accounts, { include: ['caja'], types: ['ASSET'] });
    const gastoIrAccount = findAccount(accounts, {
      include: ['impuesto', 'renta'],
      types: ['EXPENSE'],
    });
    const irPagarAccount = findAccount(accounts, {
      include: ['renta', 'pagar'],
      types: ['LIABILITY'],
    });
    const retencionIrCobrarAccount = findAccount(accounts, {
      include: ['retencion', 'ir', 'cobrar'],
      types: ['ASSET'],
    });
    const creditoIrAccount =
      findAccount(accounts, {
        include: ['credito', 'tributario', 'renta'],
        types: ['ASSET'],
      }) ?? retencionIrCobrarAccount;

    if (!anticipoAccount || !bancosAccount || !gastoIrAccount || !irPagarAccount) {
      const missing = [
        !anticipoAccount && 'Anticipo IR Pagado',
        !bancosAccount && 'Bancos o Caja',
        !gastoIrAccount && 'Gasto Impuesto a la Renta',
        !irPagarAccount && 'Impuesto a la Renta por Pagar',
      ].filter(Boolean);
      return NextResponse.json(
        { error: `Faltan cuentas para Anticipo IR: ${missing.join(', ')}.` },
        { status: 400 }
      );
    }

    const result = anticipoMath(input);
    const createdEntries: string[] = [];

    createdEntries.push(
      await createDraft({
        companyId,
        uid,
        date: `${year}-07-15`,
        description: `Pago primera cuota anticipo IR ${year}`,
        operationId: `ANTICIPO-IR-${year}-CUOTA-1`,
        lines: [makeLine(anticipoAccount, result.cuota, 0), makeLine(bancosAccount, 0, result.cuota)],
      })
    );

    createdEntries.push(
      await createDraft({
        companyId,
        uid,
        date: `${year}-09-15`,
        description: `Pago segunda cuota anticipo IR ${year}`,
        operationId: `ANTICIPO-IR-${year}-CUOTA-2`,
        lines: [makeLine(anticipoAccount, result.cuota, 0), makeLine(bancosAccount, 0, result.cuota)],
      })
    );

    createdEntries.push(
      await createDraft({
        companyId,
        uid,
        date: `${year}-12-31`,
        description: `Provision impuesto a la renta ${year}`,
        operationId: `ANTICIPO-IR-${year}-PROVISION`,
        lines: [
          makeLine(gastoIrAccount, result.impuestoCausado, 0),
          makeLine(irPagarAccount, 0, result.impuestoCausado),
        ],
      })
    );

    const liquidationLines: AccountingLineInput[] = [
      makeLine(irPagarAccount, result.impuestoCausado, 0),
      makeLine(anticipoAccount, 0, result.anticipoNeto),
    ];

    if (input.retencionesAnteriores > 0 && retencionIrCobrarAccount) {
      liquidationLines.push(makeLine(retencionIrCobrarAccount, 0, input.retencionesAnteriores));
    }

    if (result.saldoFinal > 0) {
      liquidationLines.push(makeLine(bancosAccount, 0, result.saldoFinal));
    } else if (result.saldoFinal < 0 && creditoIrAccount) {
      liquidationLines.push(makeLine(creditoIrAccount, Math.abs(result.saldoFinal), 0));
    }

    createdEntries.push(
      await createDraft({
        companyId,
        uid,
        date: `${year + 1}-04-15`,
        description: `Liquidacion final impuesto a la renta ${year + 1}`,
        operationId: `ANTICIPO-IR-${year}-LIQUIDACION`,
        lines: liquidationLines,
      })
    );

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'CREAR',
      module: 'Tributos SRI',
      description: `Genero ${createdEntries.length} borradores del ciclo anticipo IR ${year}.`,
    });

    return NextResponse.json({
      success: true,
      entries: createdEntries,
      result,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo generar el anticipo IR.') },
      { status: error.code ? 400 : 500 }
    );
  }
}
