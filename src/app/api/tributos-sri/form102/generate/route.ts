import { FieldValue } from 'firebase-admin/firestore';
import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import {
  getDefaultAccountNature,
  getDefaultFinancialGroup,
  type ChartAccountNature,
  type ChartAccountType,
  type FinancialStatementGroup,
} from '@/lib/chart-of-accounts-import';
import { calcularFormulario102, type Form102Overrides } from '@/lib/form102';

type FirestoreAccount = {
  id: string;
  code: string;
  name: string;
  type: ChartAccountType;
  nature?: ChartAccountNature | null;
  financialGroup?: FinancialStatementGroup | null;
  parentId?: string | null;
  isActive?: boolean;
  acceptsEntries?: boolean;
};

type JournalEntry = {
  id: string;
  date?: string;
  fecha?: string;
  status?: string;
  estado?: string;
};

type JournalLine = {
  id: string;
  entryId: string;
  accountId?: string;
  accountCode?: string;
  accountName?: string;
  debe?: number;
  haber?: number;
};

type SourceDetail = {
  code: string;
  name: string;
  type: ChartAccountType;
  financialGroup: FinancialStatementGroup;
  amount: number;
  target: string;
};

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const money = (value: unknown) => Math.round(numberValue(value) * 100) / 100;

const normalize = (value: unknown) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const isPosted = (entry: JournalEntry) => {
  const status = normalize(entry.status ?? entry.estado ?? 'POSTED');
  return status === 'posted' || status === 'publicado' || status === 'contabilizado';
};

const entryDate = (entry: JournalEntry) => String(entry.date ?? entry.fecha ?? '').slice(0, 10);

const accountBalance = (account: FirestoreAccount, lines: JournalLine[]) => {
  const nature = account.nature ?? getDefaultAccountNature(account.type);
  const debe = lines.reduce((sum, line) => sum + numberValue(line.debe), 0);
  const haber = lines.reduce((sum, line) => sum + numberValue(line.haber), 0);
  return nature === 'DEBIT' ? money(debe - haber) : money(haber - debe);
};

const addLine = (bucket: Map<string, JournalLine[]>, key: string, line: JournalLine) => {
  const current = bucket.get(key) ?? [];
  current.push(line);
  bucket.set(key, current);
};

const matchAny = (account: FirestoreAccount, groups: string[][]) => {
  const haystack = normalize(`${account.code} ${account.name}`);
  return groups.some((terms) => terms.every((term) => haystack.includes(normalize(term))));
};

const sumTargets = (details: SourceDetail[], target: string) =>
  money(details.filter((item) => item.target === target).reduce((sum, item) => sum + item.amount, 0));

function buildForm102Input({
  year,
  accounts,
  balanceLinesByAccount,
  resultLinesByAccount,
  overrides,
}: {
  year: number;
  accounts: FirestoreAccount[];
  balanceLinesByAccount: Map<string, JournalLine[]>;
  resultLinesByAccount: Map<string, JournalLine[]>;
  overrides: Form102Overrides;
}) {
  const sourceDetails: SourceDetail[] = [];
  const pushDetail = (account: FirestoreAccount, amount: number, target: string) => {
    if (Math.abs(amount) < 0.005) return;
    sourceDetails.push({
      code: account.code,
      name: account.name,
      type: account.type,
      financialGroup: account.financialGroup ?? getDefaultFinancialGroup(account.type),
      amount: money(amount),
      target,
    });
  };

  for (const account of accounts) {
    if (account.isActive === false || account.acceptsEntries === false) continue;
    const key = account.id || account.code;
    const group = account.financialGroup ?? getDefaultFinancialGroup(account.type);
    const balance = accountBalance(account, balanceLinesByAccount.get(key) ?? []);
    const result = accountBalance(account, resultLinesByAccount.get(key) ?? []);

    if (account.type === 'ASSET' && group === 'CURRENT_ASSET') pushDetail(account, balance, 'currentAssets');
    if (account.type === 'ASSET' && group === 'NON_CURRENT_ASSET') pushDetail(account, balance, 'nonCurrentAssets');
    if (account.type === 'LIABILITY' && group === 'CURRENT_LIABILITY') pushDetail(account, balance, 'currentLiabilities');
    if (account.type === 'LIABILITY' && group === 'NON_CURRENT_LIABILITY') pushDetail(account, balance, 'nonCurrentLiabilities');
    if (account.type === 'EQUITY') pushDetail(account, balance, 'equity');
    if (account.type === 'INCOME') pushDetail(account, result, 'operatingIncome');
    if (account.type === 'EXPENSE') pushDetail(account, result, 'costsAndExpenses');

    if (account.type === 'ASSET' && matchAny(account, [['caja'], ['banco']])) {
      pushDetail(account, balance, 'cashAndBanks');
    }
    if (account.type === 'ASSET' && matchAny(account, [['inventario'], ['mercaderia']])) {
      pushDetail(account, balance, 'inventory');
    }
    if (account.type === 'ASSET' && matchAny(account, [['iva', 'compras'], ['credito', 'iva']])) {
      pushDetail(account, balance, 'ivaCredit');
    }
    if (account.type === 'ASSET' && matchAny(account, [['renta', 'cobrar'], ['retencion', 'ir', 'cobrar']])) {
      pushDetail(account, balance, 'incomeTaxCredit');
    }
    if (account.type === 'ASSET' && matchAny(account, [['propiedad'], ['planta'], ['equipo'], ['activo', 'fijo']])) {
      pushDetail(account, balance, 'propertyPlantEquipment');
    }
    if (account.type === 'ASSET' && matchAny(account, [['depreciacion', 'acumulada']])) {
      pushDetail(account, Math.abs(balance), 'accumulatedDepreciation');
    }
    if (account.type === 'LIABILITY' && matchAny(account, [['renta', 'pagar'], ['ir', 'pagar']])) {
      pushDetail(account, balance, 'incomeTaxPayable');
    }
  }

  const input = {
    year,
    balance: {
      currentAssets: sumTargets(sourceDetails, 'currentAssets'),
      nonCurrentAssets: sumTargets(sourceDetails, 'nonCurrentAssets'),
      currentLiabilities: sumTargets(sourceDetails, 'currentLiabilities'),
      nonCurrentLiabilities: sumTargets(sourceDetails, 'nonCurrentLiabilities'),
      equity: sumTargets(sourceDetails, 'equity'),
      cashAndBanks: sumTargets(sourceDetails, 'cashAndBanks'),
      inventory: sumTargets(sourceDetails, 'inventory'),
      ivaCredit: sumTargets(sourceDetails, 'ivaCredit'),
      incomeTaxCredit: sumTargets(sourceDetails, 'incomeTaxCredit'),
      propertyPlantEquipment: sumTargets(sourceDetails, 'propertyPlantEquipment'),
      accumulatedDepreciation: sumTargets(sourceDetails, 'accumulatedDepreciation'),
      incomeTaxPayable: sumTargets(sourceDetails, 'incomeTaxPayable'),
    },
    results: {
      operatingIncome: sumTargets(sourceDetails, 'operatingIncome'),
      nonOperatingIncome: 0,
      costsAndExpenses: sumTargets(sourceDetails, 'costsAndExpenses'),
      nonDeductibleExpenses: 0,
      employeeProfitShare: 0,
    },
    overrides,
  };

  return { input, sourceDetails };
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const body = await request.json();
    const companyId = String(body.companyId || '').trim();
    const year = Number(body.year);
    const shouldSave = Boolean(body.save);
    const overrides = (body.overrides ?? {}) as Form102Overrides;

    if (!companyId || !year || year < 2000) {
      return NextResponse.json({ error: 'Empresa y año fiscal son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite generar formularios SRI.'
    );
    await requireCompanyPlan(companyId, 'pro', 'Formulario 102', 'generar impuesto a la renta personas naturales');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [accountsSnap, entriesSnap, linesSnap] = await Promise.all([
      companyRef.collection('chart_of_accounts').get(),
      companyRef.collection('journal_entries').get(),
      companyRef.collection('journal_lines').get(),
    ]);

    const accounts = accountsSnap.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Omit<FirestoreAccount, 'id'>),
    }));
    const entries = entriesSnap.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Omit<JournalEntry, 'id'>),
    }));
    const lines = linesSnap.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Omit<JournalLine, 'id'>),
    }));

    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;
    const postedEntries = new Map(
      entries
        .filter((entry) => {
          const date = entryDate(entry);
          return isPosted(entry) && date && date <= yearEnd;
        })
        .map((entry) => [entry.id, entry])
    );

    const balanceLinesByAccount = new Map<string, JournalLine[]>();
    const resultLinesByAccount = new Map<string, JournalLine[]>();

    for (const line of lines) {
      const entry = postedEntries.get(line.entryId);
      if (!entry) continue;
      const date = entryDate(entry);
      const accountKey = line.accountId || line.accountCode;
      if (!accountKey) continue;

      addLine(balanceLinesByAccount, accountKey, line);
      if (date >= yearStart && date <= yearEnd) {
        addLine(resultLinesByAccount, accountKey, line);
      }
    }

    const { input, sourceDetails } = buildForm102Input({
      year,
      accounts,
      balanceLinesByAccount,
      resultLinesByAccount,
      overrides,
    });
    const result = calcularFormulario102(input);

    if (shouldSave) {
      await companyRef
        .collection('sri_forms')
        .doc(`102-${year}`)
        .set(
          {
            companyId,
            formCode: '102',
            formName: 'IR Persona Natural Obligada',
            periodYear: year,
            periodLabel: `${year}`,
            status: 'generated',
            source: 'system',
            esValida: result.validaciones.errores.length === 0,
            validaciones: result.validaciones,
            casilleros: result.casilleros,
            resumenEjecutivo: result.resumen,
            values: {
              ...input.balance,
              ...input.results,
              ...overrides,
            },
            sourceDetails,
            taxTableYear: result.taxTableYear,
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: decoded.uid,
            createdAt: FieldValue.serverTimestamp(),
            createdBy: decoded.uid,
          },
          { merge: true }
        );
    }

    return NextResponse.json({
      success: true,
      result,
      input,
      sourceDetails,
      saved: shouldSave,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo generar el formulario 102.' },
      { status: 500 }
    );
  }
}
