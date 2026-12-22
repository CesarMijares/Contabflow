/**
 * Comprobantes recibidos (ítem 45): bandeja en Firestore y consulta al SRI.
 * - companies/{id}/comprobantes_recibidos/{claveAcceso}: estado, datos leídos y XML autorizado.
 * - companies/{id}/config/comprobantes_recibidos: tipo de registro recordado por proveedor.
 *
 * Estados: nuevo (listo para importar), revisar (total no cuadra: a mano), registrada (ya está
 * en Compras), error (el SRI no respondió: reintentar), otro_ruc (no es para esta empresa),
 * no_soportado (no es factura), importando, importado.
 */
import { CATEGORIES, categoryOfAccount, isFixedAssetAccount } from '@/lib/fixed-assets';
import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { getByIds } from '@/lib/firestore-batches';
import { consultarAutorizacion } from '@/lib/sri';
import { decodeAccessKey, isForCompany, normalizeNumero, parseInvoiceXml, validAccessKey, type ReceivedInvoice } from '@/lib/received-docs';

export async function authorizeReceived(request: NextRequest, companyId: string, action: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireActiveSession(request, decoded.uid);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], `Tu rol no permite ${action}.`);
  await requireCompanyPlan(companyId, 'basic', 'Compras', action);
  return decoded.uid;
}

export function receivedFailure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  if (error?.status && error.status < 500) return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

export const httpError = (status: number, message: string) => Object.assign(new Error(message), { status });

type FetchFn = (clave: string) => Promise<{ xml: string | null; estado: string; mensaje?: string }>;
const realFetch: FetchFn = async (clave) => {
  const r = await consultarAutorizacion({ accessKey: clave, environment: decodeAccessKey(clave).ambiente, intentos: 1 });
  return { xml: r.xmlAutorizado, estado: r.estado, mensaje: (r.mensajes ?? []).join(' ') };
};
let fetchOverride: FetchFn | null = null;
/** Solo para pruebas: reemplaza la consulta al SRI. */
export function setReceivedFetchForTests(fn: FetchFn | null) {
  fetchOverride = fn;
}
const fetchAuthorized: FetchFn = (clave) => (fetchOverride ?? realFetch)(clave);

const company = (companyId: string) => adminDb.collection('companies').doc(companyId);
const clean = (v: unknown) => String(v ?? '').trim();

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>) {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    })
  );
  return out;
}

export type InboxItem = {
  claveAcceso: string;
  estado: string;
  origen: 'sri' | 'archivo' | 'clave';
  tipo: string;
  tipoNombre: string;
  rucEmisor: string;
  razonSocial: string;
  numero: string;
  fechaEmision: string;
  subtotal: number;
  iva: number;
  total: number;
  motivo: string | null;
  compraId: string | null;
  lines?: ReceivedInvoice['lines'];
};

const MAX_XML = 800_000;

/**
 * Procesa claves y XML subidos: lee cada factura (del archivo o del SRI), verifica que sea para
 * la empresa y busca si ya está en Compras. Nunca degrada un comprobante ya importado.
 */
export async function processReceived(companyId: string, uid: string, claves: string[], xmls: string[]) {
  const ref = company(companyId);
  const companySnap = await ref.get();
  const firma = (await ref.collection('config').doc('perfil_firma').get()).data() ?? {};
  const rucEmpresa = clean(companySnap.data()?.ruc || firma.ruc);

  const desdeArchivo = new Map<string, string>();
  const erroresArchivo: string[] = [];
  for (const xml of xmls) {
    const inv = parseInvoiceXml(xml);
    if ('error' in inv) erroresArchivo.push(inv.error);
    else desdeArchivo.set(inv.claveAcceso, xml);
  }
  const todas = [...new Set([...claves.filter(validAccessKey), ...desdeArchivo.keys()])];
  const existentes = new Map((await getByIds(ref.collection('comprobantes_recibidos'), todas)).map((d) => [d.id, d.data() ?? {}]));

  const results = await pool(todas, 4, async (clave): Promise<InboxItem> => {
    const prev = existentes.get(clave);
    const meta = decodeAccessKey(clave);
    const base = {
      claveAcceso: clave,
      tipo: meta.tipo,
      tipoNombre: meta.tipoNombre,
      rucEmisor: meta.rucEmisor,
      numero: meta.numero,
      fechaEmision: meta.fechaEmision,
    };
    if (prev && ['importado', 'importando'].includes(clean(prev.estado))) {
      return { ...base, ...(prev as any), lines: undefined } as InboxItem;
    }
    const save = async (data: Record<string, unknown>) => {
      await ref.collection('comprobantes_recibidos').doc(clave).set({ ...base, ...data, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid, ...(prev ? {} : { createdAt: FieldValue.serverTimestamp() }) }, { merge: true });
    };
    if (meta.tipo !== '01') {
      const item = { estado: 'no_soportado', origen: 'clave' as const, razonSocial: '', subtotal: 0, iva: 0, total: 0, motivo: `${meta.tipoNombre}: no se importa en esta versión.`, compraId: null };
      await save(item);
      return { ...base, ...item };
    }
    let xml = desdeArchivo.get(clave) ?? (clean(prev?.xml) || null);
    let origen: 'sri' | 'archivo' = desdeArchivo.has(clave) ? 'archivo' : prev?.origen === 'archivo' ? 'archivo' : 'sri';
    if (!xml) {
      try {
        const r = await fetchAuthorized(clave);
        if (!r.xml) {
          const item = { estado: 'error', origen: 'sri' as const, razonSocial: '', subtotal: 0, iva: 0, total: 0, motivo: r.estado && r.estado !== 'PENDIENTE' ? `El SRI respondió: ${r.estado}${r.mensaje ? ` · ${r.mensaje}` : ''}` : 'El SRI no devolvió el comprobante. Reintenta más tarde.', compraId: null };
          await save(item);
          return { ...base, ...item };
        }
        xml = r.xml;
        origen = 'sri';
      } catch {
        const item = { estado: 'error', origen: 'sri' as const, razonSocial: '', subtotal: 0, iva: 0, total: 0, motivo: 'El SRI no respondió. Reintenta más tarde.', compraId: null };
        await save(item);
        return { ...base, ...item };
      }
    }
    const inv = parseInvoiceXml(xml);
    if ('error' in inv) {
      const item = { estado: 'error', origen, razonSocial: '', subtotal: 0, iva: 0, total: 0, motivo: inv.error, compraId: null };
      await save(item);
      return { ...base, ...item };
    }
    const datos = {
      origen,
      razonSocial: inv.razonSocial,
      rucEmisor: inv.rucEmisor,
      numero: inv.numero,
      fechaEmision: inv.fechaEmision,
      subtotal: inv.subtotal,
      iva: inv.iva,
      total: inv.total,
      lines: inv.lines,
      xml: xml.length <= MAX_XML ? xml : null,
    };
    let estado = inv.cuadra ? 'nuevo' : 'revisar';
    let motivo: string | null = inv.motivoRevision;
    let compraId: string | null = null;
    if (!isForCompany(inv.identificacionComprador, rucEmpresa)) {
      estado = 'otro_ruc';
      motivo = `Emitida a ${inv.identificacionComprador || 'otro comprador'}, no al RUC de la empresa.`;
    } else {
      const porClave = await ref.collection('compras').where('claveAcceso', '==', clave).limit(1).get();
      const porNumero = porClave.empty ? await ref.collection('compras').where('proveedorRuc', '==', inv.rucEmisor).get() : null;
      const match = porClave.docs[0] ?? porNumero?.docs.find((d) => normalizeNumero(d.data().numeroDocumento) === normalizeNumero(inv.numero) && !clean(d.data().estado).toLowerCase().includes('anulad'));
      if (match) {
        estado = 'registrada';
        compraId = match.id;
        motivo = `Ya está en Compras (${clean(match.data().numeroDocumento) || match.id} del ${clean(match.data().fecha)}).`;
      }
    }
    await save({ ...datos, estado, motivo, compraId });
    return { ...base, ...datos, xml: undefined, estado, motivo, compraId } as unknown as InboxItem;
  });
  return { results: results.map(({ lines, ...r }: any) => ({ ...r, xml: undefined, lineas: lines?.length ?? 0 })), erroresArchivo };
}

export async function listInbox(companyId: string) {
  const ref = company(companyId);
  const [inbox, provSnap, prodSnap, accSnap, prefSnap] = await Promise.all([
    ref.collection('comprobantes_recibidos').get(),
    ref.collection('proveedores').get(),
    ref.collection('productos').get(),
    ref.collection('chart_of_accounts').get(),
    ref.collection('config').doc('comprobantes_recibidos').get(),
  ]);
  const proveedores = new Map(provSnap.docs.map((d) => [clean(d.data().ruc), { id: d.id, nombre: clean(d.data().nombre) }]));
  return {
    items: inbox.docs
      .map((d) => {
        const { xml, createdAt, updatedAt, ...rest } = d.data() as any;
        return { ...rest, claveAcceso: d.id, proveedorExistente: proveedores.get(clean(rest.rucEmisor)) ?? null };
      })
      .sort((a: any, b: any) => String(b.fechaEmision).localeCompare(String(a.fechaEmision))),
    productos: prodSnap.docs.map((d) => ({ id: d.id, codigo: clean(d.data().codigo_principal), nombre: clean(d.data().nombre), precioVenta: Number(d.data().precio_unitario ?? 0) })),
    cuentasGasto: accSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .filter((a) => a.type === 'EXPENSE' && a.isActive !== false && a.acceptsEntries !== false)
      .map((a) => ({ id: a.id, code: clean(a.code), name: clean(a.name) }))
      .sort((a, b) => a.code.localeCompare(b.code)),
    cuentasActivo: accSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .filter(isFixedAssetAccount)
      .map((a) => ({ id: a.id, code: clean(a.code), name: clean(a.name), vidaAnios: CATEGORIES[categoryOfAccount(a.name)].minYears }))
      .sort((a, b) => a.code.localeCompare(b.code)),
    preferencias: (prefSnap.data()?.proveedores ?? {}) as Record<string, { tipoCompra: 'mercaderia' | 'gasto'; expenseAccountId?: string; centroCostoId?: string }>,
  };
}
