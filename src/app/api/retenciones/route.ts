import { NextRequest, NextResponse } from 'next/server';
import { pageByDate, parsePageParams } from '@/lib/paged-list';
import { FieldValue } from 'firebase-admin/firestore';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { WITHHOLDING_COUNTER, formatWithholdingNumber, reserveCounter } from '@/lib/document-counter';
import {
  CATALOGO_VIGENTE_DESDE,
  RETENCIONES_IVA,
  RETENCIONES_RENTA,
  SUSTENTOS,
  assertPurchaseWithholdable,
  daysAfterPurchase,
  normalizeSupplierAuthorization,
  normalizeWithholdingLines,
  purchaseBalanceCents,
  purchaseTaxBases,
  suggestedSustento,
  supplierDocumentDigits,
  withholdingTotals,
} from '@/lib/withholding';
import { isOpeningDocument } from '@/lib/opening-documents';

const clean = (value: unknown) => String(value ?? '').trim();
const toCents = (value: unknown) => Math.round((Number(value) || 0) * 100);

async function authorize(request: NextRequest, companyId: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite gestionar retenciones.');
  await requireCompanyPlan(companyId, 'basic', 'Retenciones', 'gestionar retenciones');
  return decoded;
}

const fail = (message: string, status = 400, code?: string) => Object.assign(new Error(message), { status, code });

/** Lista las retenciones y, para el formulario, el catálogo y las compras que se pueden retener. */
export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    if (!companyId) return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    await authorize(request, companyId);
    const companyRef = adminDb.collection('companies').doc(companyId);
    // Ítem 48: retenciones por período en páginas de 50. solo=lista: siguiente página sin el formulario.
    // Para el formulario, solo compras de los últimos 90 días (la retención se emite a los pocos días).
    const params = parsePageParams(request.nextUrl.searchParams);
    const soloLista = request.nextUrl.searchParams.get('solo') === 'lista';
    const desdeCompras = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    const [page, comprasSnap, obligacionesSnap] = await Promise.all([
      pageByDate(companyRef.collection('retenciones'), 'fechaEmision', params),
      soloLista ? Promise.resolve({ docs: [] as FirebaseFirestore.QueryDocumentSnapshot[] }) : companyRef.collection('compras').where('fecha', '>=', desdeCompras).get(),
      companyRef.collection('config').doc('obligaciones').get(),
    ]);
    const snapshot = { docs: page.docs };
    const obligaciones = obligacionesSnap.data() ?? {};
    const compras = comprasSnap.docs
      .map((d): Record<string, any> => ({ id: d.id, ...d.data() }))
      .filter((c) => !isOpeningDocument(c) && !clean(c.estado).toLowerCase().includes('anulad') && !c.retencionId)
      .map((c) => ({
        id: c.id,
        fecha: clean(c.fecha),
        numeroDocumento: clean(c.numeroDocumento),
        proveedorNombre: clean(c.proveedorNombre),
        proveedorRuc: clean(c.proveedorRuc),
        subtotal: Number(c.subtotal || 0),
        iva: Number(c.iva || 0),
        total: Number(c.total || 0),
        saldo: purchaseBalanceCents(c) / 100,
        numeroValido: Boolean(supplierDocumentDigits(c.numeroDocumento)),
        // Una compra importada de Comprobantes recibidos ya trae la autorización en su XML (H-22).
        autorizacionProveedor: clean(c.autorizacionProveedor) || clean(c.numeroAutorizacion) || clean(c.claveAcceso) || null,
        sustentoSugerido: clean(c.sustentoTributario) || suggestedSustento(c),
        retencionEnCursoId: clean(c.retencionEnCursoId) || null,
      }))
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
    return NextResponse.json({
      nextCursor: page.nextCursor,
      agenteRetencion: Boolean(obligaciones.agente_retencion || obligaciones.contribuyente_especial),
      catalogo: { vigenteDesde: CATALOGO_VIGENTE_DESDE, renta: RETENCIONES_RENTA, iva: RETENCIONES_IVA, sustentos: SUSTENTOS },
      compras,
      retenciones: snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          numero: clean(d.numero),
          fechaEmision: clean(d.fechaEmision),
          compraId: clean(d.compraId),
          facturaProveedor: clean(d.docSustento?.numeroVisible),
          proveedorNombre: clean(d.proveedorNombre),
          proveedorIdentificacion: clean(d.proveedorIdentificacion),
          proveedorEmail: clean(d.proveedorEmail) || null,
          lineas: Array.isArray(d.lineas) ? d.lineas : [],
          totalRenta: Number(d.totalRenta || 0),
          totalIva: Number(d.totalIva || 0),
          total: Number(d.total || 0),
          estado: clean(d.estado) || 'Borrador',
          estadoSRI: clean(d.estadoSRI) || 'No enviado',
          sriMensajes: Array.isArray(d.sriMensajes) ? d.sriMensajes.slice(0, 5).map(String) : [],
          sriProximoReintento:
            typeof d.sriReintento?.proximo?.toDate === 'function' ? d.sriReintento.proximo.toDate().toISOString() : null,
          correo: d.correo ? { estado: clean(d.correo.estado), destinatario: clean(d.correo.destinatario), detalle: clean(d.correo.detalle) || null } : null,
          accountingStatus: clean(d.accountingStatus) || null,
          accountingWarning: clean(d.accountingWarning) || null,
        };
      }),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error?.status === 401) return NextResponse.json({ error: error.message }, { status: 401 });
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudieron cargar las retenciones.') }, { status: 500 });
  }
}

/** Crea una retención en borrador sobre una compra registrada. */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const companyId = clean(body.companyId);
    const compraId = clean(body.compraId);
    if (!companyId) return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    const decoded = await authorize(request, companyId);
    if (!compraId) throw fail('Elige la compra (factura del proveedor) sobre la que retienes.');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const obligaciones = (await companyRef.collection('config').doc('obligaciones').get()).data() ?? {};
    if (!obligaciones.agente_retencion && !obligaciones.contribuyente_especial) {
      throw fail(
        'Solo los agentes de retención emiten comprobantes de retención. Si el SRI te designó, actívalo en Configuración fiscal → Obligaciones.',
        400,
        'RET_NO_AGENTE'
      );
    }

    const codSustento = clean(body.codSustento) || '01';
    if (!SUSTENTOS[codSustento]) throw fail('El sustento tributario no es válido.');
    const autorizacionProveedor = normalizeSupplierAuthorization(body.numeroAutorizacion);
    const fechaEmision = /^\d{4}-\d{2}-\d{2}$/.test(clean(body.fecha)) ? clean(body.fecha) : hoyEcuador();

    const compraRef = companyRef.collection('compras').doc(compraId);
    const retRef = companyRef.collection('retenciones').doc();

    const resultado = await adminDb.runTransaction(async (tx) => {
      const compra = (await tx.get(compraRef)).data();
      assertPurchaseWithholdable(compra);
      if (compra!.retencionId) throw fail(`Esta compra ya tiene la retención ${compra!.retencionNumero || ''} autorizada.`, 409);
      const fechaCompra = clean(compra!.fecha).slice(0, 10);
      if (fechaEmision < fechaCompra) throw fail('La retención no puede tener fecha anterior a la factura del proveedor.');

      const lineas = normalizeWithholdingLines(body.retenciones, compra!);
      const totales = withholdingTotals(lineas);
      if (toCents(totales.total) > purchaseBalanceCents(compra!)) {
        throw fail(
          `La retención (${totales.total.toFixed(2)}) supera el saldo por pagar de la compra (${(purchaseBalanceCents(compra!) / 100).toFixed(2)}). Retén antes de pagar, o registra la compra a crédito.`,
          400,
          'RET_SALDO'
        );
      }
      const proveedorSnap = compra!.proveedorId ? await tx.get(companyRef.collection('proveedores').doc(String(compra!.proveedorId))) : null;
      const counter = await reserveCounter(tx, companyRef, WITHHOLDING_COUNTER);
      const numero = formatWithholdingNumber(counter.value, fechaEmision.slice(0, 4));
      counter.commit();

      const { bases } = purchaseTaxBases(compra!);
      tx.set(retRef, {
        companyId,
        numero,
        fechaEmision,
        compraId,
        proveedorId: clean(compra!.proveedorId) || null,
        proveedorNombre: clean(compra!.proveedorNombre),
        proveedorIdentificacion: clean(compra!.proveedorRuc),
        proveedorEmail: clean(body.proveedorEmail) || clean(proveedorSnap?.data()?.email) || null,
        parteRelacionada: body.parteRelacionada === true,
        docSustento: {
          codSustento,
          // 03 si la compra está respaldada por una liquidación de compra; 01 si es factura.
          codDocSustento: String(compra!.tipoComprobante || '').startsWith('03') ? '03' : '01',
          numero: supplierDocumentDigits(compra!.numeroDocumento),
          numeroVisible: clean(compra!.numeroDocumento),
          fechaEmision: fechaCompra,
          numeroAutorizacion: autorizacionProveedor,
          totalSinImpuestos: Number(compra!.subtotal) || 0,
          importeTotal: Number(compra!.total) || 0,
          bases,
          formaPago: clean(compra!.formaPago).toLowerCase().includes('efectivo') ? '01' : '20',
        },
        lineas,
        totalRenta: totales.totalRenta,
        totalIva: totales.totalIva,
        total: totales.total,
        estado: 'Borrador',
        estadoSRI: 'No enviado',
        createdAt: FieldValue.serverTimestamp(),
        createdBy: decoded.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
      // Se guarda en la compra para no volver a pedirlo (y para el ATS).
      tx.update(compraRef, { autorizacionProveedor, sustentoTributario: codSustento, updatedAt: FieldValue.serverTimestamp() });
      return { numero, total: totales.total, dias: daysAfterPurchase(fechaCompra, fechaEmision) };
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CREAR',
      module: 'Retenciones',
      description: `Creó la retención ${resultado.numero} por ${resultado.total.toFixed(2)} sobre la compra ${compraId}.`,
    });
    return NextResponse.json({
      success: true,
      retencionId: retRef.id,
      numero: resultado.numero,
      total: resultado.total,
      // El SRI pide emitirla dentro de los 5 días desde que se recibe la factura.
      aviso:
        resultado.dias > 5
          ? `Han pasado ${resultado.dias} días desde la factura del proveedor: el plazo para emitir la retención es de 5 días.`
          : null,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if ([400, 401, 404, 409].includes(error?.status)) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo crear la retención.') }, { status: 500 });
  }
}
