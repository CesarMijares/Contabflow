import { FieldValue } from 'firebase-admin/firestore';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { closingEntryIds } from '@/lib/fiscal-year-close';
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
  targetLabel: string;
  casilleros: string[];
  entryIds: string[];
  lineCount: number;
  sourceKind: 'contable' | 'manual';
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
  // Un asiento revertido sigue contando: su reverso es otro asiento que lo anula.
  return status === 'posted' || status === 'reversed' || status === 'publicado' || status === 'contabilizado';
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

const form102TraceMap: Record<string, { label: string; casilleros: string[] }> = {
  currentAssets: { label: 'Activo corriente', casilleros: ['349', '499'] },
  nonCurrentAssets: { label: 'Activo no corriente', casilleros: ['439', '499'] },
  currentLiabilities: { label: 'Pasivo corriente', casilleros: ['539', '599'] },
  nonCurrentLiabilities: { label: 'Pasivo no corriente', casilleros: ['569', '599'] },
  equity: { label: 'Patrimonio', casilleros: ['698', '699'] },
  cashAndBanks: { label: 'Efectivo y bancos', casilleros: ['311'] },
  inventory: { label: 'Inventarios (total en activo corriente)', casilleros: ['349'] },
  finishedGoodsInventory: { label: 'Inventario productos terminados y mercaderías', casilleros: ['333'] },
  ivaCredit: { label: 'Credito tributario IVA', casilleros: ['327'] },
  incomeTaxCredit: { label: 'Credito tributario IR', casilleros: ['328', '850'] },
  propertyPlantEquipment: { label: 'Propiedad, planta y equipo (total)', casilleros: ['379', '439'] },
  land: { label: 'Terrenos', casilleros: ['350', '379'] },
  accumulatedDepreciation: { label: 'Depreciacion acumulada', casilleros: ['361', '379'] },
  incomeTaxPayable: { label: 'IR por pagar', casilleros: ['526'] },
  operatingIncome: { label: 'Ingresos operacionales', casilleros: ['6011', '6999', '1005'] },
  nonOperatingIncome: { label: 'Ingresos no operacionales', casilleros: ['6999'] },
  costsAndExpenses: { label: 'Costos y gastos', casilleros: ['7999', '1020'] },
  nonDeductibleExpenses: { label: 'Gastos no deducibles locales', casilleros: ['706', '728'] },
  employeeProfitShare: { label: 'Participacion trabajadores', casilleros: ['704', '728'] },
  deduccionesAdicionales: { label: 'Deducciones adicionales', casilleros: ['711', '728'] },
  gastosPersonales: { label: 'Gastos personales', casilleros: ['773', '774', '775', '776', '777', '796', '797', '828'] },
  cargasFamiliares: { label: 'Cargas familiares', casilleros: ['767', '828'] },
  anticipoPagado: { label: 'Anticipo IR pagado', casilleros: ['840', '1112'] },
  retencionesFuente: { label: 'Retenciones en la fuente', casilleros: ['845'] },
  retencionesRelacionDependencia: { label: 'Retenciones relacion dependencia', casilleros: ['846'] },
  creditoTributarioAniosAnteriores: { label: 'Credito anos anteriores', casilleros: ['850'] },
  creditoISD: { label: 'Credito ISD', casilleros: ['851'] },
  rimpe: { label: 'RIMPE Emprendedores', casilleros: ['827', '842'] },
  impuestoUnico: { label: 'Impuesto unico', casilleros: ['868'] },
  aportesIessRelacionDependencia: { label: 'Aportes IESS relacion dependencia', casilleros: ['751', '759'] },
  gastosNoDeduciblesExterior: { label: 'Gastos no deducibles exterior', casilleros: ['707', '728'] },
  otrasDeduccionesExoneraciones: { label: 'Otras deducciones y exoneraciones', casilleros: ['795', '781', '832'] },
  exoneracion: { label: 'Exoneracion', casilleros: ['110', '115'] },
  pagoPrevio: { label: 'Pago previo', casilleros: ['890', '902'] },
  interesMora: { label: 'Interes por mora', casilleros: ['903', '999'] },
  multa: { label: 'Multa', casilleros: ['904', '999'] },
};

function buildForm102Input({
  year,
  accounts,
  balanceLinesByAccount,
  resultLinesByAccount,
  overrides,
  obligadoLlevarContabilidad,
}: {
  year: number;
  accounts: FirestoreAccount[];
  balanceLinesByAccount: Map<string, JournalLine[]>;
  resultLinesByAccount: Map<string, JournalLine[]>;
  overrides: Form102Overrides;
  obligadoLlevarContabilidad?: boolean;
}) {
  const sourceDetails: SourceDetail[] = [];
  const pushDetail = (account: FirestoreAccount, amount: number, target: string, lines: JournalLine[]) => {
    if (Math.abs(amount) < 0.005) return;
    const trace = form102TraceMap[target] ?? { label: target, casilleros: [] };
    sourceDetails.push({
      code: account.code,
      name: account.name,
      type: account.type,
      financialGroup: account.financialGroup ?? getDefaultFinancialGroup(account.type),
      amount: money(amount),
      target,
      targetLabel: trace.label,
      casilleros: trace.casilleros,
      entryIds: [...new Set(lines.map((line) => line.entryId).filter(Boolean))],
      lineCount: lines.length,
      sourceKind: 'contable',
    });
  };
  const pushManualDetail = (target: string, amount: number) => {
    if (Math.abs(amount) < 0.005) return;
    const trace = form102TraceMap[target] ?? { label: target, casilleros: [] };
    sourceDetails.push({
      code: 'MANUAL',
      name: trace.label,
      type: 'EXPENSE',
      financialGroup: 'EXPENSE',
      amount: money(amount),
      target,
      targetLabel: trace.label,
      casilleros: trace.casilleros,
      entryIds: [],
      lineCount: 0,
      sourceKind: 'manual',
    });
  };

  for (const account of accounts) {
    if (account.isActive === false || account.acceptsEntries === false) continue;
    const key = account.id || account.code;
    const group = account.financialGroup ?? getDefaultFinancialGroup(account.type);
    const balanceLines = balanceLinesByAccount.get(key) ?? [];
    const resultLines = resultLinesByAccount.get(key) ?? [];
    const balance = accountBalance(account, balanceLines);
    const result = accountBalance(account, resultLines);

    if (account.type === 'ASSET' && group === 'CURRENT_ASSET') pushDetail(account, balance, 'currentAssets', balanceLines);
    if (account.type === 'ASSET' && group === 'NON_CURRENT_ASSET') pushDetail(account, balance, 'nonCurrentAssets', balanceLines);
    if (account.type === 'LIABILITY' && group === 'CURRENT_LIABILITY') pushDetail(account, balance, 'currentLiabilities', balanceLines);
    if (account.type === 'LIABILITY' && group === 'NON_CURRENT_LIABILITY') pushDetail(account, balance, 'nonCurrentLiabilities', balanceLines);
    if (account.type === 'EQUITY') pushDetail(account, balance, 'equity', balanceLines);
    if (account.type === 'INCOME') pushDetail(account, result, 'operatingIncome', resultLines);
    if (account.type === 'EXPENSE') pushDetail(account, result, 'costsAndExpenses', resultLines);
    // Subconjuntos que la conciliación 102 separa: no operacionales,
    // participación a trabajadores (704) y no deducibles locales (706).
    if (account.type === 'INCOME' && matchAny(account, [['no', 'operacional']])) {
      pushDetail(account, result, 'nonOperatingIncome', resultLines);
    }
    if (
      account.type === 'EXPENSE' &&
      matchAny(account, [
        ['participacion', 'trabajadores'],
        ['participacion', 'utilidades'],
        ['utilidades', 'trabajadores'],
      ])
    ) {
      pushDetail(account, result, 'employeeProfitShare', resultLines);
    }
    if (account.type === 'EXPENSE' && matchAny(account, [['no', 'deducible']])) {
      pushDetail(account, result, 'nonDeductibleExpenses', resultLines);
    }

    if (account.type === 'ASSET' && matchAny(account, [['caja'], ['banco']])) {
      pushDetail(account, balance, 'cashAndBanks', balanceLines);
    }
    if (account.type === 'ASSET' && matchAny(account, [['inventario'], ['mercaderia']])) {
      pushDetail(account, balance, 'inventory', balanceLines);
    }
    // 333 solo productos terminados y mercaderías en almacén.
    if (
      account.type === 'ASSET' &&
      matchAny(account, [['producto', 'terminado'], ['mercaderia']])
    ) {
      pushDetail(account, balance, 'finishedGoodsInventory', balanceLines);
    }
    if (account.type === 'ASSET' && matchAny(account, [['iva', 'compras'], ['credito', 'iva']])) {
      pushDetail(account, balance, 'ivaCredit', balanceLines);
    }
    if (account.type === 'ASSET' && matchAny(account, [['renta', 'cobrar'], ['retencion', 'ir', 'cobrar']])) {
      pushDetail(account, balance, 'incomeTaxCredit', balanceLines);
    }
    if (
      account.type === 'ASSET' &&
      matchAny(account, [
        ['propiedad'],
        ['planta'],
        ['equipo'],
        ['activo', 'fijo'],
        ['terreno'],
        ['edificio'],
        ['muebles'],
        ['maquinaria'],
        ['vehiculo'],
      ])
    ) {
      pushDetail(account, balance, 'propertyPlantEquipment', balanceLines);
    }
    // 350 solo terrenos.
    if (account.type === 'ASSET' && matchAny(account, [['terreno']])) {
      pushDetail(account, balance, 'land', balanceLines);
    }
    if (account.type === 'ASSET' && matchAny(account, [['depreciacion', 'acumulada']])) {
      pushDetail(account, Math.abs(balance), 'accumulatedDepreciation', balanceLines);
    }
    if (account.type === 'LIABILITY' && matchAny(account, [['renta', 'pagar'], ['ir', 'pagar']])) {
      pushDetail(account, balance, 'incomeTaxPayable', balanceLines);
    }
  }

  pushManualDetail('gastosPersonales', money(
    numberValue(overrides.gastosPersonalesVivienda) +
      numberValue(overrides.gastosPersonalesSalud) +
      numberValue(overrides.gastosPersonalesEducacion) +
      numberValue(overrides.gastosPersonalesAlimentacion) +
      numberValue(overrides.gastosPersonalesVestimenta) +
      numberValue(overrides.gastosPersonalesTurismo) +
      numberValue(overrides.gastosPersonales)
  ));
  pushManualDetail('cargasFamiliares', numberValue(overrides.cargasFamiliares));
  pushManualDetail('deduccionesAdicionales', numberValue(overrides.deduccionesAdicionales));
  pushManualDetail('anticipoPagado', numberValue(overrides.anticipoPagado));
  pushManualDetail('retencionesFuente', numberValue(overrides.retencionesFuente));
  pushManualDetail('retencionesRelacionDependencia', numberValue(overrides.retencionesRelacionDependencia));
  pushManualDetail('creditoTributarioAniosAnteriores', numberValue(overrides.creditoTributarioAniosAnteriores));
  pushManualDetail('creditoISD', numberValue(overrides.creditoISD));
  pushManualDetail('rimpe', numberValue(overrides.rimpe));
  pushManualDetail('impuestoUnico', numberValue(overrides.impuestoUnico));
  pushManualDetail('aportesIessRelacionDependencia', numberValue(overrides.aportesIessRelacionDependencia));
  pushManualDetail('gastosNoDeduciblesExterior', numberValue(overrides.gastosNoDeduciblesExterior));
  pushManualDetail('otrasDeduccionesExoneraciones', numberValue(overrides.otrasDeduccionesExoneraciones));
  pushManualDetail('exoneracion', numberValue(overrides.exoneracion));
  pushManualDetail('pagoPrevio', numberValue(overrides.pagoPrevio));
  pushManualDetail('interesMora', numberValue(overrides.interesMora));
  pushManualDetail('multa', numberValue(overrides.multa));

  const input = {
    year,
    obligadoLlevarContabilidad,
    balance: {
      currentAssets: sumTargets(sourceDetails, 'currentAssets'),
      nonCurrentAssets: sumTargets(sourceDetails, 'nonCurrentAssets'),
      currentLiabilities: sumTargets(sourceDetails, 'currentLiabilities'),
      nonCurrentLiabilities: sumTargets(sourceDetails, 'nonCurrentLiabilities'),
      equity: sumTargets(sourceDetails, 'equity'),
      cashAndBanks: sumTargets(sourceDetails, 'cashAndBanks'),
      inventory: sumTargets(sourceDetails, 'inventory'),
      finishedGoodsInventory: sumTargets(sourceDetails, 'finishedGoodsInventory'),
      ivaCredit: sumTargets(sourceDetails, 'ivaCredit'),
      incomeTaxCredit: sumTargets(sourceDetails, 'incomeTaxCredit'),
      propertyPlantEquipment: sumTargets(sourceDetails, 'propertyPlantEquipment'),
      land: sumTargets(sourceDetails, 'land'),
      accumulatedDepreciation: sumTargets(sourceDetails, 'accumulatedDepreciation'),
      incomeTaxPayable: sumTargets(sourceDetails, 'incomeTaxPayable'),
    },
    results: {
      // Los subconjuntos ya están dentro de los totales: se restan para no
      // duplicar (participación va en 704, no en 7999; no deducibles se
      // quedan en 7999 y se suman de vuelta en 706).
      operatingIncome: money(
        sumTargets(sourceDetails, 'operatingIncome') -
          sumTargets(sourceDetails, 'nonOperatingIncome')
      ),
      nonOperatingIncome: sumTargets(sourceDetails, 'nonOperatingIncome'),
      costsAndExpenses: money(
        sumTargets(sourceDetails, 'costsAndExpenses') -
          sumTargets(sourceDetails, 'employeeProfitShare')
      ),
      nonDeductibleExpenses: sumTargets(sourceDetails, 'nonDeductibleExpenses'),
      employeeProfitShare: sumTargets(sourceDetails, 'employeeProfitShare'),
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
    const [accountsSnap, entriesSnap, linesSnap, obligacionesSnap] = await Promise.all([
      companyRef.collection('chart_of_accounts').get(),
      companyRef.collection('journal_entries').get(),
      companyRef.collection('journal_lines').get(),
      // Perfil fiscal (H-18): decide 840 (no obligados) vs 1112 (obligados).
      companyRef.collection('config').doc('obligaciones').get(),
    ]);
    const obligadoLlevarContabilidad = obligacionesSnap.exists
      ? Boolean(obligacionesSnap.data()?.obligado_contabilidad)
      : undefined;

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
    // El asiento de cierre lleva ingresos y gastos a cero: no se cuenta como resultado del año.
    const closingIds = closingEntryIds(entries as any);

    for (const line of lines) {
      const entry = postedEntries.get(line.entryId);
      if (!entry) continue;
      const date = entryDate(entry);
      const accountKey = line.accountId || line.accountCode;
      if (!accountKey) continue;

      addLine(balanceLinesByAccount, accountKey, line);
      if (date >= yearStart && date <= yearEnd && !closingIds.has(entry.id)) {
        addLine(resultLinesByAccount, accountKey, line);
      }
    }

    const { input, sourceDetails } = buildForm102Input({
      year,
      accounts,
      balanceLinesByAccount,
      resultLinesByAccount,
      overrides,
      obligadoLlevarContabilidad,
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
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo generar el formulario 102.') },
      { status: 500 }
    );
  }
}
