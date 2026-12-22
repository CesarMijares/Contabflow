import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { authorizeReceived, httpError, receivedFailure } from '@/lib/received-docs-admin';
import { parseInvoiceXml, purchaseLines, suggestProduct } from '@/lib/received-docs';
import { POST as crearCompra } from '@/app/api/compras/create/route';
import { recordUsage } from '@/lib/usage-admin';

/**
 * Importa una factura recibida como compra (ítem 45). Usa la misma ruta que una compra hecha a
 * mano (validación, asiento, stock y cuentas por pagar); el XML guardado manda sobre lo que
 * envíe el navegador. Crea el proveedor si no existe y recuerda el tipo de registro por proveedor.
 */

const clean = (v: unknown) => String(v ?? '').trim();

export async function POST(request: NextRequest) {
  let lockRef: FirebaseFirestore.DocumentReference | null = null;
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const clave = clean(body.claveAcceso);
    if (!companyId || !clave) return NextResponse.json({ error: 'Empresa y clave de acceso obligatorias.' }, { status: 400 });
    const uid = await authorizeReceived(request, companyId, 'importar compras');
    const tipoCompra: 'mercaderia' | 'gasto' | 'activo' = ['gasto', 'activo'].includes(body.tipoCompra) ? body.tipoCompra : 'mercaderia';
    const formaPago = body.formaPago === 'efectivo' ? 'efectivo' : 'credito';
    const companyRef = adminDb.collection('companies').doc(companyId);
    const ref = companyRef.collection('comprobantes_recibidos').doc(clave);

    // Bloqueo: solo un importador a la vez, y solo comprobantes listos.
    const doc = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const d = snap.data();
      if (!d) throw httpError(404, 'Comprobante no encontrado.');
      if (d.estado === 'importado') throw httpError(409, 'Ya se importó como compra.');
      if (d.estado !== 'nuevo') throw httpError(409, d.estado === 'revisar' ? 'Esta factura no cuadra: regístrala a mano en Compras.' : 'Este comprobante no está listo para importar.');
      tx.update(ref, { estado: 'importando', updatedAt: FieldValue.serverTimestamp() });
      return d;
    });
    lockRef = ref;

    const inv = parseInvoiceXml(clean(doc.xml));
    if ('error' in inv) throw httpError(400, inv.error);

    // Proveedor por RUC; si no existe, se crea con los datos del XML.
    const provSnap = await companyRef.collection('proveedores').where('ruc', '==', inv.rucEmisor).limit(1).get();
    let proveedor = provSnap.docs[0] ? { id: provSnap.docs[0].id, nombre: clean(provSnap.docs[0].data().nombre), ruc: inv.rucEmisor } : null;
    let proveedorCreado = false;
    if (!proveedor) {
      const pRef = companyRef.collection('proveedores').doc();
      await pRef.set({
        nombre: inv.razonSocial,
        tipoId: 'ruc',
        ruc: inv.rucEmisor,
        email: inv.email,
        telefono: '',
        direccion: inv.direccion,
        estado: 'Activo',
        origen: 'comprobante_recibido',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        createdBy: uid,
      });
      proveedor = { id: pRef.id, nombre: inv.razonSocial, ruc: inv.rucEmisor };
      proveedorCreado = true;
    }

    const lineas = purchaseLines(inv);
    let items: Record<string, unknown>[];
    if (tipoCompra !== 'mercaderia') {
      items = lineas.map((l) => ({ nombre: l.nombre, cantidad: l.cantidad, precioCompra: l.precioCompra, ivaPorcentaje: l.ivaPorcentaje }));
    } else {
      const prodSnap = await companyRef.collection('productos').get();
      const productos = prodSnap.docs.map((d) => ({ id: d.id, codigo: clean(d.data().codigo_principal), nombre: clean(d.data().nombre), precioVenta: Number(d.data().precio_unitario ?? 0) }));
      const elegidos: unknown[] = Array.isArray(body.productos) ? body.productos : [];
      items = lineas.map((l, i) => {
        const pedido = elegidos[i];
        // undefined: sugerencia automática; '' o null: producto nuevo; id: ese producto.
        const productId =
          pedido === undefined ? suggestProduct({ codigo: l.codigo, descripcion: inv.lines[i].descripcion }, productos).productId : clean(pedido) || null;
        const existente = productId ? productos.find((p) => p.id === productId) : null;
        if (productId && !existente) throw httpError(400, `El producto elegido para «${l.nombre}» no existe.`);
        return existente
          ? { productId: existente.id, codigo: existente.codigo, nombre: existente.nombre, cantidad: l.cantidad, precioCompra: l.precioCompra, precioVenta: existente.precioVenta, ivaPorcentaje: l.ivaPorcentaje }
          : { isNewProduct: true, codigo: l.codigo, nombre: l.nombre, cantidad: l.cantidad, precioCompra: l.precioCompra, precioVenta: 0, ivaPorcentaje: l.ivaPorcentaje };
      });
    }

    const compraBody = {
      companyId,
      proveedor,
      fecha: inv.fechaEmision,
      numeroDocumento: inv.numero,
      formaPago,
      tipoCompra,
      ...(tipoCompra === 'gasto' ? { expenseAccountId: clean(body.expenseAccountId), centroCostoId: clean(body.centroCostoId) } : {}),
      ...(tipoCompra === 'activo' ? { assetAccountId: clean(body.assetAccountId), activo: { registrar: true, vidaUtilMeses: Number(body.vidaUtilMeses) } } : {}),
      items,
    };
    const headers = new Headers({ 'content-type': 'application/json' });
    for (const h of ['authorization', 'x-contabflow-session-id', 'x-forwarded-for', 'user-agent']) {
      const v = request.headers.get(h);
      if (v) headers.set(h, v);
    }
    const res = await crearCompra(new NextRequest(new URL('/api/compras/create', request.url), { method: 'POST', headers, body: JSON.stringify(compraBody) }));
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw httpError(res.status >= 500 ? 500 : 400, json.error || 'No se pudo registrar la compra.');
    const compraId = clean(json.compraId ?? json.id);

    const compra = (await companyRef.collection('compras').doc(compraId).get()).data() ?? {};
    const diferencia = Math.abs(Number(compra.total ?? 0) - inv.total);
    await companyRef.collection('compras').doc(compraId).set(
      { claveAcceso: clave, numeroAutorizacion: inv.numeroAutorizacion || clave, autorizacionProveedor: inv.numeroAutorizacion || clave, origenComprobante: doc.origen === 'archivo' ? 'xml' : 'sri', comprobanteRecibidoId: clave },
      { merge: true }
    );
    await ref.set({ estado: 'importado', compraId, importadoAt: FieldValue.serverTimestamp(), importadoPor: uid, diferenciaTotal: diferencia > 0.01 ? diferencia : 0 }, { merge: true });
    lockRef = null;
    // Un activo fijo es una compra aislada: no cambia lo que se recuerda del proveedor.
    if (tipoCompra !== 'activo') {
      await companyRef
        .collection('config')
        .doc('comprobantes_recibidos')
        .set(
          { proveedores: { [inv.rucEmisor]: { tipoCompra, ...(tipoCompra === 'gasto' ? { expenseAccountId: clean(body.expenseAccountId), centroCostoId: clean(body.centroCostoId) } : {}) } } },
          { merge: true }
        );
    }
    await createAuditRecordAdmin({ companyId, uid, action: 'create', module: 'Compras', description: `Importó la factura ${inv.numero} de ${inv.razonSocial} desde comprobantes recibidos (${compraId}).` });
    await recordUsage(companyId, 'compras_importadas');
    return NextResponse.json({ success: true, compraId, proveedorCreado, total: compra.total ?? null, diferencia: diferencia > 0.01 ? diferencia : 0 });
  } catch (error: any) {
    if (lockRef) await lockRef.set({ estado: 'nuevo' }, { merge: true }).catch(() => undefined);
    return receivedFailure(error, 'No se pudo importar la factura.');
  }
}
