import { presentationLabel } from '@/lib/presentations';
import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { isValidEmail } from '@/lib/email';
import { PURCHASE_SETTLEMENT_COUNTER, formatPurchaseSettlementNumber, reserveCounter } from '@/lib/document-counter';
import { assertPurchaseSettleable, normalizeSupplierId, settlementPaymentCode } from '@/lib/purchase-settlement';
import { isOpeningDocument } from '@/lib/opening-documents';

const clean = (value: unknown) => String(value ?? '').trim();
const fail = (message: string, status = 400, code?: string) => Object.assign(new Error(message), { status, code });

async function authorize(request: NextRequest, companyId: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw fail('No autorizado.', 401);
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite gestionar liquidaciones de compra.');
  await requireCompanyPlan(companyId, 'basic', 'Liquidaciones de compra', 'gestionar liquidaciones de compra');
  return decoded;
}

/** Lista las liquidaciones y las compras que todavía pueden liquidarse. */
export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    if (!companyId) return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    await authorize(request, companyId);
    const companyRef = adminDb.collection('companies').doc(companyId);
    const [snapshot, comprasSnap, proveedoresSnap] = await Promise.all([
      companyRef.collection('liquidacionesCompra').orderBy('createdAt', 'desc').get(),
      companyRef.collection('compras').get(),
      companyRef.collection('proveedores').get(),
    ]);
    const proveedores = new Map(proveedoresSnap.docs.map((d) => [d.id, d.data()]));
    const compras = comprasSnap.docs
      .map((d): Record<string, any> => ({ id: d.id, ...d.data() }))
      .filter(
        (c) =>
          !isOpeningDocument(c) && !clean(c.estado).toLowerCase().includes('anulad') && !c.liquidacionId && !c.autorizacionProveedor && !c.retencionId
      )
      .map((c) => {
        const prov = proveedores.get(clean(c.proveedorId)) ?? {};
        let problema: string | null = null;
        try {
          assertPurchaseSettleable(c);
        } catch (error) {
          problema = (error as Error).message;
        }
        return {
          id: c.id,
          fecha: clean(c.fecha),
          numeroDocumento: clean(c.numeroDocumento) || null,
          proveedorNombre: clean(c.proveedorNombre),
          proveedorIdentificacion: clean(c.proveedorRuc) || clean(prov.ruc),
          proveedorDireccion: clean(prov.direccion),
          proveedorEmail: clean(prov.email),
          total: Number(c.total || 0),
          items: (Array.isArray(c.items) ? c.items : []).map((it: any) => ({
            descripcion: presentationLabel(clean(it.nombre || it.descripcion), clean(it.presentacion)),
            cantidad: Number(it.cantidad) || 0,
            precio: Number(it.precioCompra) || 0,
          })),
          liquidacionEnCursoId: clean(c.liquidacionEnCursoId) || null,
          problema,
        };
      })
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
    return NextResponse.json({
      compras,
      liquidaciones: snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          numero: clean(d.numero),
          fechaEmision: clean(d.fechaEmision),
          compraId: clean(d.compraId),
          proveedorNombre: clean(d.proveedorNombre),
          proveedorIdentificacion: clean(d.proveedorIdentificacion),
          proveedorEmail: clean(d.proveedorEmail) || null,
          subtotal: Number(d.subtotal || 0),
          ivaTotal: Number(d.ivaTotal || 0),
          total: Number(d.total || 0),
          items: Array.isArray(d.items) ? d.items.map((it: any) => ({ descripcion: clean(it.descripcion), cantidad: Number(it.cantidad) || 0 })) : [],
          estado: clean(d.estado) || 'Borrador',
          estadoSRI: clean(d.estadoSRI) || 'No enviado',
          sriMensajes: Array.isArray(d.sriMensajes) ? d.sriMensajes.slice(0, 5).map(String) : [],
          sriProximoReintento:
            typeof d.sriReintento?.proximo?.toDate === 'function' ? d.sriReintento.proximo.toDate().toISOString() : null,
          correo: d.correo ? { estado: clean(d.correo.estado), destinatario: clean(d.correo.destinatario), detalle: clean(d.correo.detalle) || null } : null,
        };
      }),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error?.status === 401) return NextResponse.json({ error: error.message }, { status: 401 });
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudieron cargar las liquidaciones de compra.') }, { status: 500 });
  }
}

/** Crea una liquidación en borrador que formaliza una compra registrada. */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const companyId = clean(body.companyId);
    const compraId = clean(body.compraId);
    if (!companyId) return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    const decoded = await authorize(request, companyId);
    if (!compraId) throw fail('Elige la compra que vas a liquidar.');
    const fechaEmision = /^\d{4}-\d{2}-\d{2}$/.test(clean(body.fecha)) ? clean(body.fecha) : hoyEcuador();
    const email = clean(body.proveedorEmail);
    if (email && !isValidEmail(email)) throw fail('El correo del proveedor no es válido.');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const compraRef = companyRef.collection('compras').doc(compraId);
    const liqRef = companyRef.collection('liquidacionesCompra').doc();

    const numero = await adminDb.runTransaction(async (tx) => {
      const compra = (await tx.get(compraRef)).data();
      const { items, totales } = assertPurchaseSettleable(compra);
      if (fechaEmision < clean(compra!.fecha).slice(0, 10)) {
        throw fail('La liquidación no puede tener fecha anterior a la compra.', 400, 'LC_FECHA');
      }
      const proveedor = compra!.proveedorId ? (await tx.get(companyRef.collection('proveedores').doc(String(compra!.proveedorId)))).data() : null;
      const identificacion = normalizeSupplierId(body.proveedorIdentificacion || compra!.proveedorRuc || proveedor?.ruc);
      const counter = await reserveCounter(tx, companyRef, PURCHASE_SETTLEMENT_COUNTER);
      const numero = formatPurchaseSettlementNumber(counter.value, fechaEmision.slice(0, 4));
      counter.commit();
      tx.set(liqRef, {
        companyId,
        numero,
        fechaEmision,
        compraId,
        proveedorId: clean(compra!.proveedorId) || null,
        proveedorNombre: clean(body.proveedorNombre) || clean(compra!.proveedorNombre),
        proveedorIdentificacion: identificacion,
        proveedorDireccion: clean(body.proveedorDireccion) || clean(proveedor?.direccion) || null,
        proveedorEmail: email || clean(proveedor?.email) || null,
        items,
        subtotal: totales.subtotal,
        ivaTotal: totales.ivaTotal,
        total: totales.total,
        formaPagoSri: settlementPaymentCode(compra!.formaPago),
        estado: 'Borrador',
        estadoSRI: 'No enviado',
        createdAt: FieldValue.serverTimestamp(),
        createdBy: decoded.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return numero;
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CREAR',
      module: 'Liquidaciones de compra',
      description: `Creó la liquidación de compra ${numero} sobre la compra ${compraId}.`,
    });
    return NextResponse.json({ success: true, liquidacionId: liqRef.id, numero });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if ([400, 401, 404, 409].includes(error?.status)) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo crear la liquidación de compra.') }, { status: 500 });
  }
}
