import { FieldValue } from 'firebase-admin/firestore';
import { NextRequest, NextResponse } from 'next/server';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { HttpError, accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { openingEntryId } from '@/lib/opening-balances';
import { openingDocKey, reviewOpeningDocs, type OpeningDocInput, type OpeningParty, type OpeningSide } from '@/lib/opening-documents';
import { findPayableAccount, findSalesAccounts } from '@/lib/sales-accounts';
import { requireActiveSession } from '@/lib/session-guard';

/** Facturas por cobrar y por pagar anteriores a ContabFlow (H-08). No generan asiento ni se declaran. */
const clean = (value: unknown) => String(value ?? '').trim();
const cents = (value: unknown) => Math.round((Number(value) || 0) * 100);
const MAX_DOCS = 100;
const SIDES = {
  cxc: { docs: 'facturas', parties: 'clientes', partyId: 'clienteId', name: 'clienteNombre', number: 'numero', date: 'fechaEmision', paid: 'cobrosTotal' },
  cxp: { docs: 'compras', parties: 'proveedores', partyId: 'proveedorId', name: 'proveedorNombre', number: 'numeroDocumento', date: 'fecha', paid: 'pagosTotal' },
} as const;

async function authorize(request: NextRequest, companyId: string) {
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) throw new HttpError('No autorizado.', 401);
  const decoded = await adminAuth.verifyIdToken(header.split('Bearer ')[1]);
  await requireActiveSession(request, decoded.uid);
  if (!companyId) throw new HttpError('Empresa obligatoria.', 400);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite registrar documentos de apertura.');
  await requireCompanyPlan(companyId, 'basic', 'Documentos de apertura', 'registrar documentos de apertura');
  return decoded.uid;
}

function failure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: Number(error?.status) || 500 });
}

const readYear = (value: unknown) => {
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new HttpError('Año obligatorio.', 400);
  return year;
};
const readSide = (value: unknown): OpeningSide => {
  const side = clean(value);
  if (side !== 'cxc' && side !== 'cxp') throw new HttpError('Indica si es por cobrar o por pagar.', 400);
  return side;
};

/** Saldo que dejó el asiento de apertura en Cuentas por cobrar o por pagar. */
async function openingBalance(companyId: string, year: number, side: OpeningSide) {
  const ref = adminDb.collection('companies').doc(companyId);
  const entryId = openingEntryId(year);
  const entry = (await ref.collection('journal_entries').doc(entryId).get()).data();
  if (!entry || entry.status !== 'POSTED') return null;
  const account = side === 'cxc' ? (await findSalesAccounts(companyId)).receivable : await findPayableAccount(companyId);
  const lines = await ref.collection('journal_lines').where('entryId', '==', entryId).get();
  const net = lines.docs
    .map((d) => d.data())
    .filter((l) => account && l.accountId === account.id)
    .reduce((sum, l) => sum + cents(l.debe) - cents(l.haber), 0);
  return {
    entryId,
    date: clean(entry.date),
    account: account ? { code: clean(account.code) || account.id, name: clean(account.name) } : null,
    cents: Math.max(side === 'cxc' ? net : -net, 0),
  };
}

const partyOf = (id: string, d: Record<string, any>): OpeningParty => ({ id, nombre: clean(d.nombre ?? d.razon_social), ruc: clean(d.ruc ?? d.identificacion) });

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const companyId = clean(params.get('companyId'));
    await authorize(request, companyId);
    const year = readYear(params.get('year'));
    const side = readSide(params.get('lado'));
    const s = SIDES[side];
    const opening = await openingBalance(companyId, year, side);
    if (!opening) return NextResponse.json({ apertura: null, documentos: [], terceros: [] });
    const ref = adminDb.collection('companies').doc(companyId);
    const [docsSnap, partiesSnap] = await Promise.all([
      ref.collection(s.docs).where('aperturaEntryId', '==', opening.entryId).get(),
      ref.collection(s.parties).get(),
    ]);
    return NextResponse.json({
      apertura: { fecha: opening.date, cuenta: opening.account, saldo: opening.cents / 100 },
      documentos: docsSnap.docs
        .map((d) => {
          const x = d.data();
          return {
            id: d.id,
            tercero: clean(x[s.name]),
            terceroId: clean(x[s.partyId]),
            numero: clean(x[s.number]),
            fecha: clean(x[s.date]),
            vence: clean(x.fechaVencimiento),
            total: Number(x.total) || 0,
            saldoPendiente: Number(x.saldoPendiente) || 0,
            conPagos: cents(x[s.paid]) > 0,
          };
        })
        .sort((a, b) => a.vence.localeCompare(b.vence) || a.numero.localeCompare(b.numero)),
      terceros: partiesSnap.docs.map((d) => partyOf(d.id, d.data())).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    });
  } catch (error) {
    return failure(error, 'No se pudo cargar los documentos de apertura.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const uid = await authorize(request, companyId);
    const year = readYear(body.year);
    const side = readSide(body.lado);
    const s = SIDES[side];
    const input: OpeningDocInput[] = (Array.isArray(body.documentos) ? body.documentos : []).map((d: any) => ({
      terceroId: clean(d?.terceroId),
      tercero: clean(d?.tercero),
      numero: clean(d?.numero),
      fecha: clean(d?.fecha),
      vence: clean(d?.vence),
      saldo: typeof d?.saldo === 'number' ? d.saldo : clean(d?.saldo),
    }));
    if (!input.length || input.length > MAX_DOCS) throw new HttpError(`Envía entre 1 y ${MAX_DOCS} documentos por vez.`, 400);
    const opening = await openingBalance(companyId, year, side);
    if (!opening) throw new HttpError(`Registra primero el asiento de apertura de ${year}.`, 400, 'APERTURA_FALTA');

    const ref = adminDb.collection('companies').doc(companyId);
    const parties = (await ref.collection(s.parties).get()).docs.map((d) => partyOf(d.id, d.data()));

    const totalCents = await adminDb.runTransaction(async (tx) => {
      const existing = await tx.get(ref.collection(s.docs).where('aperturaEntryId', '==', opening.entryId));
      // También se compara con facturas y compras normales: el mismo número no puede estar dos veces.
      const numeros = Array.from(new Set(input.map((d) => d.numero).filter(Boolean)));
      const iguales = await Promise.all(numeros.map((n) => tx.get(ref.collection(s.docs).where(s.number, '==', n))));
      const keys = [...existing.docs, ...iguales.flatMap((q) => q.docs)]
        .map((d) => d.data())
        .filter((d) => !clean(d.estado).toLowerCase().includes('anulad'))
        .map((d) => openingDocKey(side, clean(d[s.partyId]), clean(d[s.number])));
      const reviewed = reviewOpeningDocs(side, input, parties, opening.date, keys);
      const malo = reviewed.findIndex((r) => r.error);
      if (malo >= 0) throw new HttpError(`Documento ${malo + 1}${reviewed[malo].numero ? ` (${reviewed[malo].numero})` : ''}: ${reviewed[malo].error}`, 400, 'APERTURA_DOC');

      const antes = existing.docs.reduce((sum, d) => sum + cents(d.data().total), 0);
      const nuevos = reviewed.reduce((sum, r) => sum + r.saldoCents, 0);
      if (antes + nuevos > opening.cents) {
        throw new HttpError(
          `Los documentos sumarían ${((antes + nuevos) / 100).toFixed(2)} y la apertura tiene ${(opening.cents / 100).toFixed(2)}. Revisa los saldos o el asiento de apertura.`,
          400,
          'APERTURA_EXCEDE'
        );
      }
      for (const r of reviewed) {
        const saldo = r.saldoCents / 100;
        const comun = {
          companyId,
          esApertura: true,
          aperturaEntryId: opening.entryId,
          journalEntryId: opening.entryId,
          accountingStatus: 'apertura',
          origen: 'apertura',
          fechaVencimiento: r.vence,
          total: saldo,
          saldoPendiente: saldo,
          formaPago: 'credito',
          items: [],
          createdBy: uid,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };
        tx.set(
          ref.collection(s.docs).doc(),
          side === 'cxc'
            ? {
                ...comun,
                tipo: 'APERTURA',
                numero: r.numero,
                clienteId: r.party!.id,
                clienteNombre: r.party!.nombre,
                clienteIdentificacion: r.party!.ruc,
                fechaEmision: r.fecha,
                cobrosTotal: 0,
                estado: 'Apertura',
                estadoPago: 'Pendiente',
                estadoSRI: 'Apertura',
              }
            : {
                ...comun,
                numeroDocumento: r.numero,
                proveedorId: r.party!.id,
                proveedorNombre: r.party!.nombre,
                proveedorRuc: r.party!.ruc,
                fecha: r.fecha,
                pagosTotal: 0,
                estado: 'Pendiente',
              }
        );
      }
      return antes + nuevos;
    });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'create',
      module: 'contabilidad',
      description: `Registró ${input.length} documento${input.length === 1 ? '' : 's'} de apertura ${side === 'cxc' ? 'por cobrar' : 'por pagar'} (${year}).`,
    });
    return NextResponse.json({ success: true, registrados: input.length, suma: totalCents / 100, faltaDetallar: (opening.cents - totalCents) / 100 });
  } catch (error) {
    return failure(error, 'No se pudo registrar los documentos de apertura.');
  }
}

/** Quita un documento cargado por error, si todavía no tiene cobros ni pagos. */
export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const uid = await authorize(request, companyId);
    const side = readSide(body.lado);
    const s = SIDES[side];
    const id = clean(body.id);
    if (!id || id.includes('/')) throw new HttpError('Documento obligatorio.', 400);
    const docRef = adminDb.collection('companies').doc(companyId).collection(s.docs).doc(id);
    const numero = await adminDb.runTransaction(async (tx) => {
      const data = (await tx.get(docRef)).data();
      if (!data || data.esApertura !== true) throw new HttpError('El documento de apertura no existe.', 404);
      if (cents(data[s.paid]) > 0) throw new HttpError(`Tiene ${side === 'cxc' ? 'cobros' : 'pagos'} registrados: revérsalos primero.`, 400);
      tx.delete(docRef);
      return clean(data[s.number]);
    });
    await createAuditRecordAdmin({ companyId, uid, action: 'delete', module: 'contabilidad', description: `Quitó el documento de apertura ${numero}.` });
    return NextResponse.json({ success: true });
  } catch (error) {
    return failure(error, 'No se pudo quitar el documento de apertura.');
  }
}
