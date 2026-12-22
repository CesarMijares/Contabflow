import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { validateFiscalRules, writePostedEntry } from '@/lib/accounting-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { esSociedad } from '@/lib/tax-calendar';
import { CLOSING_MODULE, type CloseAccount, type CloseEntry, type CloseLine } from '@/lib/fiscal-year-close';
import {
  PROVISION_MODULE,
  assetBalancesAt,
  bookFigures,
  buildProvisionLines,
  computeReconciliation,
  defaultInputs,
  sanitizeInputs,
  suggestProvisionAccounts,
  type ProvisionAccounts,
  type TaxpayerType,
} from '@/lib/tax-reconciliation';

/**
 * Conciliación tributaria (ítem 64). GET: cifras de los libros, borrador y estado.
 * PUT: guarda el borrador. POST: registra la provisión al 31/12. DELETE: la revierte con la
 * misma fecha (nada se borra). El cálculo se repite en el servidor con los libros del momento.
 */

const clean = (value: unknown) => String(value ?? '').trim();
const ACCOUNT_KEYS: Array<keyof ProvisionAccounts> = ['laborExpense', 'laborPayable', 'taxExpense', 'taxPayable', 'withholdings', 'advances'];

async function authorize(request: NextRequest, companyId: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireActiveSession(request, decoded.uid);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite la conciliación tributaria.');
  await requireCompanyPlan(companyId, 'pro', 'Conciliación tributaria', 'calcular el impuesto a la renta');
  return decoded.uid;
}

function failure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  if (error?.status === 401) return NextResponse.json({ error: error.message }, { status: 401 });
  if (error?.code && /^(ACC|FIS)-/.test(String(error.code))) {
    return NextResponse.json({ error: String(error.message).replace(/^Error Contable: /, '') }, { status: 400 });
  }
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

const parseYear = (value: unknown) => {
  const year = Number(value);
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : null;
};

function chosenAccounts(raw: any, fallback: ProvisionAccounts): ProvisionAccounts {
  const out = { ...fallback };
  for (const key of ACCOUNT_KEYS) if (raw && typeof raw[key] === 'string') out[key] = clean(raw[key]);
  return out;
}

async function load(companyId: string, year: number) {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const [companySnap, firmaSnap, obligacionesSnap, draftSnap, accountsSnap, entriesSnap, linesSnap] = await Promise.all([
    companyRef.get(),
    companyRef.collection('config').doc('perfil_firma').get(),
    companyRef.collection('config').doc('obligaciones').get(),
    companyRef.collection('conciliaciones_tributarias').doc(String(year)).get(),
    companyRef.collection('chart_of_accounts').get(),
    companyRef.collection('journal_entries').get(),
    companyRef.collection('journal_lines').get(),
  ]);
  const company = companySnap.data() ?? {};
  const firma = firmaSnap.exists ? firmaSnap.data() ?? {} : {};
  // El régimen se guarda en config/obligaciones (H-18).
  const regimen = obligacionesSnap.data() ?? {};
  const ruc = clean(company.ruc || firma.ruc);
  const profileTaxpayer: TaxpayerType = esSociedad(ruc) ? 'sociedad' : 'natural';

  const accounts: CloseAccount[] = accountsSnap.docs.map((d) => {
    const a = d.data();
    return { id: d.id, code: clean(a.code), name: clean(a.name), type: clean(a.type), acceptsEntries: a.acceptsEntries, isActive: a.isActive };
  });
  const entries: CloseEntry[] = entriesSnap.docs.map((d) => {
    const e = d.data();
    return { id: d.id, date: clean(e.date), status: clean(e.status) || 'POSTED', reference: e.reference ?? null };
  });
  const lines: CloseLine[] = linesSnap.docs.map((d) => {
    const l = d.data();
    return { entryId: clean(l.entryId), accountId: clean(l.accountId), accountCode: clean(l.accountCode), debe: l.debe, haber: l.haber };
  });

  const draft = draftSnap.exists ? draftSnap.data() ?? {} : {};
  const inputs = draft.inputs ? sanitizeInputs(draft.inputs, profileTaxpayer) : defaultInputs(profileTaxpayer);
  const chosen = chosenAccounts(draft.accounts, suggestProvisionAccounts(accounts));
  const books = bookFigures({ accounts, entries, lines, year, withholdingsAccountId: chosen.withholdings, advancesAccountId: chosen.advances });

  const ofYear = (module: string) =>
    entries
      .filter((e) => e.reference?.module === module && e.reference.operationId === String(year))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const provisions = ofYear(PROVISION_MODULE);

  return {
    companyRef,
    accounts,
    entries,
    lines,
    books,
    inputs,
    chosen,
    draft,
    profile: {
      ruc,
      taxpayer: profileTaxpayer,
      rimpe: Boolean(regimen.contribuyente_rimpe || regimen.negocio_popular),
      negocioPopular: Boolean(regimen.negocio_popular),
    },
    provisions,
    activeProvision: provisions.find((e) => e.status === 'POSTED') ?? null,
    activeClosing: ofYear(CLOSING_MODULE).find((e) => e.status === 'POSTED') ?? null,
  };
}

export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    const year = parseYear(request.nextUrl.searchParams.get('year'));
    if (!companyId || !year) return NextResponse.json({ error: 'Empresa y año obligatorios.' }, { status: 400 });
    await authorize(request, companyId);
    const data = await load(companyId, year);
    const accountOption = (a: CloseAccount) => ({ id: a.id, code: a.code, name: a.name, type: a.type });

    return NextResponse.json({
      year,
      date: `${year}-12-31`,
      profile: data.profile,
      books: data.books,
      inputs: data.inputs,
      accounts: data.chosen,
      // Saldos de cada cuenta de activo elegible, para recalcular en pantalla si cambia la elección.
      assetBalances: assetBalancesAt(data.accounts, data.entries, data.lines, year),
      accountOptions: data.accounts
        .filter((a) => ['EXPENSE', 'LIABILITY', 'ASSET'].includes(String(a.type)) && a.acceptsEntries !== false && a.isActive !== false)
        .map(accountOption)
        .sort((a, b) => a.code.localeCompare(b.code, 'es', { numeric: true })),
      reconciliation: computeReconciliation(year, data.books, data.inputs),
      savedAt: data.draft.updatedAt?.toDate?.()?.toISOString?.() ?? null,
      activeProvision: data.activeProvision ? { entryId: data.activeProvision.id, date: data.activeProvision.date } : null,
      yearClosed: Boolean(data.activeClosing),
      history: data.provisions.map((e) => ({ entryId: e.id, date: e.date, status: e.status })),
    });
  } catch (error: any) {
    return failure(error, 'No se pudo preparar la conciliación tributaria.');
  }
}

/** Guarda el borrador (ajustes y cuentas elegidas) sin tocar los libros. */
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const year = parseYear(body.year);
    if (!companyId || !year) return NextResponse.json({ error: 'Empresa y año obligatorios.' }, { status: 400 });
    const uid = await authorize(request, companyId);
    const data = await load(companyId, year);
    const inputs = sanitizeInputs(body.inputs, data.profile.taxpayer);
    const accounts = chosenAccounts(body.accounts, data.chosen);
    await data.companyRef
      .collection('conciliaciones_tributarias')
      .doc(String(year))
      .set({ year, inputs, accounts, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid }, { merge: true });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return failure(error, 'No se pudo guardar el borrador.');
  }
}

/** Registra la provisión de participación e impuesto al 31/12 con lo que dicen los libros hoy. */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const year = parseYear(body.year);
    if (!companyId || !year) return NextResponse.json({ error: 'Empresa y año obligatorios.' }, { status: 400 });
    const uid = await authorize(request, companyId);
    const data = await load(companyId, year);

    if (data.activeProvision) {
      return NextResponse.json(
        { error: `La provisión de ${year} ya está registrada (${data.activeProvision.id}). Revísala o revierte antes de registrar otra.` },
        { status: 409 }
      );
    }
    if (data.activeClosing) {
      return NextResponse.json(
        { error: `El ejercicio ${year} ya está cerrado. Revierte el cierre en Periodos, registra la provisión y vuelve a cerrar.` },
        { status: 409 }
      );
    }

    const inputs = sanitizeInputs(body.inputs, data.profile.taxpayer);
    const accounts = chosenAccounts(body.accounts, data.chosen);
    const books = bookFigures({
      accounts: data.accounts,
      entries: data.entries,
      lines: data.lines,
      year,
      withholdingsAccountId: accounts.withholdings,
      advancesAccountId: accounts.advances,
    });
    const rec = computeReconciliation(year, books, inputs);
    const built = buildProvisionLines(rec, data.accounts, accounts);
    if ('error' in built) return NextResponse.json({ error: built.error }, { status: 400 });

    const date = `${year}-12-31`;
    await validateFiscalRules(companyId, date, built.lines);

    const entryId = data.provisions.length ? `provision-ir-${year}-${data.provisions.length + 1}` : `provision-ir-${year}`;
    const result = await writePostedEntry(
      {
        companyId,
        date,
        description: `Provisión de participación de trabajadores e impuesto a la renta ${year}`,
        reference: { module: PROVISION_MODULE, operationId: String(year) },
        lines: built.lines,
      },
      uid,
      entryId
    );
    await data.companyRef.collection('journal_entries').doc(entryId).set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });
    await data.companyRef
      .collection('conciliaciones_tributarias')
      .doc(String(year))
      .set(
        { year, inputs, accounts, provisionEntryId: entryId, result: rec, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid },
        { merge: true }
      );

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'create',
      module: 'contabilidad',
      description: `Registró la provisión ${year}: participación ${rec.laborShare.toFixed(2)}, impuesto a la renta ${rec.incomeTax.toFixed(2)} (${entryId}).`,
    });

    return NextResponse.json({ success: true, entryId, reconciliation: rec, totals: result.metadata.totals });
  } catch (error: any) {
    return failure(error, 'No se pudo registrar la provisión.');
  }
}

/** Revierte la provisión: asiento contrario con la misma fecha; el original queda como revertido. */
export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const year = parseYear(body.year);
    if (!companyId || !year) return NextResponse.json({ error: 'Empresa y año obligatorios.' }, { status: 400 });
    const uid = await authorize(request, companyId);
    const data = await load(companyId, year);
    if (!data.activeProvision) return NextResponse.json({ error: `El ${year} no tiene una provisión vigente.` }, { status: 404 });
    if (data.activeClosing) {
      return NextResponse.json({ error: `El ejercicio ${year} está cerrado. Revierte primero el cierre en Periodos.` }, { status: 409 });
    }

    const originalId = data.activeProvision.id;
    const date = `${year}-12-31`;
    const linesSnap = await data.companyRef.collection('journal_lines').where('entryId', '==', originalId).get();
    const reversed = linesSnap.docs.map((d) => {
      const l = d.data();
      return {
        accountId: clean(l.accountId),
        accountCode: clean(l.accountCode),
        accountName: clean(l.accountName),
        debe: Number(l.haber ?? 0),
        haber: Number(l.debe ?? 0),
        detalle: `Reverso de la provisión ${year}`,
      };
    });
    await validateFiscalRules(companyId, date, reversed);

    const reversalId = `${originalId}-reverso`;
    await writePostedEntry(
      {
        companyId,
        date,
        description: `Reverso de la provisión de participación e impuesto a la renta ${year}`,
        reference: { module: 'reversal', operationId: originalId },
        lines: reversed,
      },
      uid,
      reversalId
    );
    await data.companyRef.collection('journal_entries').doc(reversalId).set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });
    await data.companyRef
      .collection('journal_entries')
      .doc(originalId)
      .update({ status: 'REVERSED', reversedBy: reversalId, updatedAt: FieldValue.serverTimestamp() });
    await data.companyRef
      .collection('conciliaciones_tributarias')
      .doc(String(year))
      .set({ provisionEntryId: null, updatedAt: FieldValue.serverTimestamp() }, { merge: true });

    await createAuditRecordAdmin({ companyId, uid, action: 'update', module: 'contabilidad', description: `Revirtió la provisión ${year} (${originalId}).` });
    return NextResponse.json({ success: true, reversalId });
  } catch (error: any) {
    return failure(error, 'No se pudo revertir la provisión.');
  }
}
