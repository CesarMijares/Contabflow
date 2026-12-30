import { FieldValue, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import { NextRequest, NextResponse } from 'next/server';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { INVOICE_DRAFT_COUNTER, formatInvoiceDraftNumber, reserveCounter } from '@/lib/document-counter';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { accessDeniedResponse, HttpError, safeErrorMessage } from '@/lib/http-error';
import { invoiceHasReceivable } from '@/lib/invoice-status';
import { returnCost } from '@/lib/kardex';
import { applyMovesInTx, readKardexConfigInTx } from '@/lib/kardex-admin';
import { registerInvoiceCollection } from '@/lib/receivable-collection';
import { isServiceProduct } from '@/lib/sales-accounts';
import { compararRecorrido, textoUbicacion, type Ubicacion } from '@/lib/ubicaciones';
import { fotoMostrable, validarImagenRuta } from '@/lib/ruta-imagen';
import { resumenDiaRuta } from '@/lib/ruta-dia';
import { loadUbicaciones, ubicacionDeCliente } from '@/lib/ubicaciones-admin';
import {
  agruparDeudores, cents, claveTransaccion, clean, decisionAnulacionVenta, decisionIdempotente, detalleItemsFactura, aplicarCambiosCarga, decisionStockRuta, efectivoEsperadoRuta, existenciaTrasCargaRuta, elegirCargaRuta, fechaAnteriorRuta, fechaValida, mensajeStockInsuficienteRuta, restanteCarga, saldoCargaMostrado,
  errorFiadoSinUbicacion, metodoRuta, money, parseItems, roundMoney, uuidValido, ventaMontos, type RutaTipo,
} from '@/lib/ruta';

/**
 * API de Ruta Mayorista (Fase 1). ContabFlow es la fuente oficial:
 * - La venta de ruta crea la factura (borrador, canal 'ruta') y descuenta el stock
 *   físico entregado marcándolo reservado, para que al emitir/autorizar (Fase 4)
 *   no se descuente dos veces. La deuda vive en esa factura (saldoRuta hasta que
 *   exista cuenta por cobrar; luego saldoPendiente ya descuenta cobrosRuta).
 * - Toda escritura lleva operacion_uuid: companies/{id}/ruta_operaciones/{uuid}
 *   se crea en la misma transacción que el efecto; un reintento devuelve el
 *   resultado guardado y suma un intento duplicado visible en el panel del admin.
 */

const ROLES = ['owner', 'admin', 'accountant', 'contador'] as const;
export type RutaActor = { uid: string; email: string; companyId: string; role: string };

const companyRef = (companyId: string) => adminDb.collection('companies').doc(companyId);
const opRef = (companyId: string, uuid: string) => companyRef(companyId).collection('ruta_operaciones').doc(uuid);
const cargaRef = (companyId: string, fecha: string, uid: string) =>
  companyRef(companyId).collection('ruta_carga_dia').doc(`${fecha}_${uid}`);

export async function authorizeRuta(request: NextRequest, companyIdRaw: unknown): Promise<RutaActor> {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw new HttpError('No autorizado.', 401);
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  const companyId = clean(companyIdRaw, 80);
  if (!companyId) throw new HttpError('companyId es obligatorio.', 400);
  // El companyId puede venir del cliente, pero la membresía y el rol se validan
  // siempre en servidor: sin membresía no hay acceso a otra empresa.
  const { role } = await requireCompanyRole(companyId, decoded.uid, [...ROLES], 'Tu rol no permite operar la ruta.');
  await requireCompanyPlan(companyId, 'basic', 'Ruta Mayorista', 'usar la API de ruta');
  return { uid: decoded.uid, email: decoded.email || '', companyId, role };
}

export function rutaFailure(error: unknown, fallback: string) {
  const denied = accessDeniedResponse(error);
  if (denied) return denied;
  if (error instanceof HttpError && error.status >= 400 && error.status < 500) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  console.error('[ruta]', error);
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

function requireUuid(body: Record<string, any>): string {
  const uuid = clean(body.operacion_uuid || body.operacionUuid, 60).toLowerCase();
  if (!uuidValido(uuid)) throw new HttpError('operacion_uuid (UUID) es obligatorio para no duplicar operaciones sin señal.', 400, 'UUID_REQUERIDO');
  return uuid;
}
function requireFecha(body: Record<string, any>): string {
  const fecha = fechaValida(body.fecha || body.fecha_hora || hoyEcuador());
  if (!fecha) throw new HttpError('Fecha inválida (AAAA-MM-DD).', 400);
  if (fecha > hoyEcuador()) throw new HttpError('La fecha no puede ser futura.', 400);
  return fecha;
}

/** Registra el intento duplicado y devuelve el resultado original, o null si es nuevo. */
async function duplicadaEnTx(tx: Transaction, ref: DocumentReference) {
  const snap = await tx.get(ref);
  const decision = decisionIdempotente(snap.exists ? snap.data() : null);
  if (!decision.duplicada) return null;
  tx.update(ref, {
    intentosDuplicados: FieldValue.increment(1),
    ultimoIntentoDuplicadoAt: FieldValue.serverTimestamp(),
  });
  return { duplicada: true, ...(decision.resultado ?? {}) };
}

function guardarOperacion(tx: Transaction, actor: RutaActor, uuid: string, tipo: RutaTipo, fecha: string,
  detalle: Record<string, unknown>, resultado: Record<string, unknown>) {
  tx.set(opRef(actor.companyId, uuid), {
    companyId: actor.companyId, tipo, estado: 'registrada', fecha,
    uid: actor.uid, email: actor.email, detalle, resultado,
    monto: Number(resultado.monto ?? detalle.monto ?? 0) || 0,
    intentosDuplicados: 0,
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
  });
}

type CargaItem = { nombre: string; cargado: number; vendido: number; consumo: number; merma: number; traspasoNeto: number };
function ajustarCarga(tx: Transaction, snap: FirebaseFirestore.DocumentSnapshot, actor: RutaActor, fecha: string,
  cambios: Array<{ productoId: string; nombre: string; campo: keyof Omit<CargaItem, 'nombre'>; delta: number }>, email = actor.email) {
  const data = snap.exists ? snap.data() ?? {} : {};
  const items: Record<string, CargaItem> = aplicarCambiosCarga(data.items ?? {}, cambios);
  tx.set(snap.ref, {
    companyId: actor.companyId, fecha, uid: snap.id.slice(fecha.length + 1), email,
    items, updatedAt: FieldValue.serverTimestamp(),
    ...(snap.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
  }, { merge: true });
  return items;
}


/**
 * Cargas candidatas para vender: hoy y ayer, de cualquier persona de la
 * empresa. La carga se guarda por fecha+persona, pero Johanna puede
 * cargar y César facturar con su sesión, o la venta puede entrar pasada
 * la medianoche con fecha nueva: sin esto la venta no encontraba la
 * carga, validaba contra inventario y rechazaba con stock en mano
 * (venta $13 JAMAICA CON DULCE, 2026-12-30 00:05). La elección y su
 * prioridad viven en elegirCargaRuta; el vendido se descuenta de la
 * misma carga elegida, nunca de otra.
 */
async function leerCargasCandidatas(tx: Transaction, companyId: string, fecha: string) {
  const col = companyRef(companyId).collection('ruta_carga_dia');
  const [hoy, ayer] = await Promise.all([
    tx.get(col.where('fecha', '==', fecha)),
    tx.get(col.where('fecha', '==', fechaAnteriorRuta(fecha))),
  ]);
  return [...hoy.docs, ...ayer.docs];
}
function resolverCargaProducto(
  snaps: FirebaseFirestore.DocumentSnapshot[], actor: RutaActor, fecha: string, productoId: string,
) {
  const candidatas = snaps.map((s) => {
    const d = s.data() ?? {};
    return {
      docId: s.id, fecha: clean(d.fecha, 10), uid: clean(d.uid, 80),
      estadoDia: clean(d.estadoDia, 20), items: (d.items ?? {}) as Record<string, CargaItem>,
    };
  });
  const elegida = elegirCargaRuta(candidatas, { productoId, fecha, uid: actor.uid });
  if (!elegida) return null;
  const snap = snaps.find((s) => s.id === elegida.docId)!;
  return { snap, fecha: elegida.fecha, restante: restanteCarga(elegida.items[productoId]) ?? 0 };
}
/** Descuenta vendido/consumo/merma de la carga elegida por producto, agrupando por documento. */
function ajustarCargasElegidas(
  tx: Transaction, actor: RutaActor,
  lineas: Array<{ productoId: string; nombre: string; cantidad: number; cargaSnap: FirebaseFirestore.DocumentSnapshot; cargaFecha: string }>,
  campo: 'vendido' | 'consumo' | 'merma',
) {
  const porDoc = new Map<string, typeof lineas>();
  for (const l of lineas) porDoc.set(l.cargaSnap.id, [...(porDoc.get(l.cargaSnap.id) ?? []), l]);
  for (const grupo of porDoc.values()) {
    const snap = grupo[0].cargaSnap;
    ajustarCarga(tx, snap, actor, grupo[0].cargaFecha,
      grupo.map((l) => ({ productoId: l.productoId, nombre: l.nombre, campo, delta: l.cantidad })),
      clean(snap.data()?.email, 120) || actor.email);
  }
}

// ---------------------------------------------------------------- lectura

async function saldosPorCliente(companyId: string) {
  const ref = companyRef(companyId);
  const [autorizadas, ruta] = await Promise.all([
    ref.collection('facturas').where('saldoPendiente', '>', 0).get(),
    ref.collection('facturas').where('saldoRuta', '>', 0).get(),
  ]);
  const porFactura = new Map<string, any>();
  for (const doc of autorizadas.docs) {
    const d = doc.data();
    if (!invoiceHasReceivable(d)) continue;
    porFactura.set(doc.id, {
      facturaId: doc.id, clienteId: clean(d.clienteId), clienteNombre: clean(d.clienteNombre),
      saldo: roundMoney(d.saldoPendiente), numero: d.numero ?? null,
      fecha: clean(d.fechaEmision), origen: d.canal === 'ruta' ? 'ruta' : 'factura',
      detalle: detalleItemsFactura(d.items),
    });
  }
  for (const doc of ruta.docs) {
    if (porFactura.has(doc.id)) continue; // ya es cuenta por cobrar: no contar dos veces
    const d = doc.data();
    porFactura.set(doc.id, {
      facturaId: doc.id, clienteId: clean(d.clienteId), clienteNombre: clean(d.clienteNombre),
      saldo: roundMoney(d.saldoRuta), numero: d.numero ?? null,
      fecha: clean(d.fechaEmision), origen: 'ruta',
      detalle: detalleItemsFactura(d.items),
    });
  }
  return agruparDeudores([...porFactura.values()]);
}

export async function rutaBootstrap(actor: RutaActor) {
  const ref = companyRef(actor.companyId);
  const [clientesSnap, productosSnap, catalogo, deudores, carga, qrSnap, opsSnap] = await Promise.all([
    ref.collection('clientes').orderBy('nombre').get(),
    ref.collection('productos').orderBy('nombre').get(),
    loadUbicaciones(actor.companyId),
    saldosPorCliente(actor.companyId),
    rutaCargaDia(actor, hoyEcuador()),
    ref.collection('config').doc('qr_deuna').get(),
    ref.collection('ruta_operaciones').where('fecha', '==', hoyEcuador()).where('uid', '==', actor.uid).get(),
  ]);
  const cargaPorProducto = new Map(carga.items.map((i) => [i.productoId, i]));
  const saldoDe = new Map(deudores.map((d) => [d.clienteId, d.saldo]));
  const clientes = clientesSnap.docs.map((doc) => {
    const d = doc.data();
    return {
      id: doc.id, nombre: clean(d.nombre), identificacion: clean(d.ruc), email: clean(d.email),
      telefono: clean(d.telefono), direccion: clean(d.direccion),
      ubicacion: (d.ubicacion ?? null) as Ubicacion | null,
      ubicacionTexto: textoUbicacion(d.ubicacion, catalogo.asociaciones),
      saldo: saldoDe.get(doc.id) ?? 0,
    };
  }).sort((a, b) => compararRecorrido(a.ubicacion, b.ubicacion, catalogo.asociaciones) || a.nombre.localeCompare(b.nombre, 'es'));
  return {
    version: 1, companyId: actor.companyId, fecha: hoyEcuador(),
    // QR de cobro Deuna de ESTA empresa (config/qr_deuna, enlazado a su id):
    // solo lo recibe quien tiene membresía, nunca se expone fuera.
    qrDeuna: fotoMostrable(qrSnap.data()?.imagen),
    ubicaciones: catalogo, clientes,
    productos: productosSnap.docs.map((doc) => {
      const d = doc.data();
      return {
        id: doc.id, codigo: clean(d.codigo_principal), nombre: clean(d.nombre),
        precio: roundMoney(d.precio_unitario),
        // Stock visible: en Ruta manda lo que lleva en la carga de hoy;
        // sin carga, el inventario de ContabFlow. Ambos viajan para que
        // Hoy muestre inventario y en-ruta sin esconder ninguno.
        stockInventario: Number(d.cantidad) || 0,
        stockEnRuta: cargaPorProducto.get(doc.id)?.restante ?? 0,
        cargadoHoy: cargaPorProducto.get(doc.id)?.cargado ?? 0,
        stock: cargaPorProducto.has(doc.id) ? cargaPorProducto.get(doc.id)!.restante : (Number(d.cantidad) || 0),
        unidad: clean(d.unidad_medida) || 'unidad', tarifaIva: Number(d.tarifa_iva) || 0,
        tipo: isServiceProduct(d) ? 'servicio' : 'producto',
        foto: fotoMostrable(d.foto_ruta) ?? fotoMostrable(d.image_url),
      };
    }),
    deudores, cargaDia: carga,
    dia: carga.dia,
    resumenDia: resumenDiaRuta({
      fecha: hoyEcuador(), carga: carga.items, inicial: carga.dia.inicial,
      ops: opsSnap.docs.map((d) => d.data()),
      deudores: deudores.map((d) => ({ clienteNombre: d.clienteNombre, saldo: d.saldo })),
      conteoFinal: carga.dia.conteoFinal, efectivoContado: carga.dia.efectivoContado,
    }),
  };
}

export async function rutaDeudores(actor: RutaActor) {
  const [deudores, catalogo, clientesSnap] = await Promise.all([
    saldosPorCliente(actor.companyId), loadUbicaciones(actor.companyId),
    companyRef(actor.companyId).collection('clientes').get(),
  ]);
  const ubicacionDe = new Map(clientesSnap.docs.map((d) => [d.id, (d.data().ubicacion ?? null) as Ubicacion | null]));
  return {
    deudores: deudores
      .map((d) => ({ ...d, ubicacion: ubicacionDe.get(d.clienteId) ?? null, ubicacionTexto: textoUbicacion(ubicacionDe.get(d.clienteId), catalogo.asociaciones) }))
      .sort((a, b) => compararRecorrido(a.ubicacion, b.ubicacion, catalogo.asociaciones) || a.clienteNombre.localeCompare(b.clienteNombre, 'es')),
  };
}

export async function rutaCargaDia(actor: RutaActor, fecha: string, uid = actor.uid) {
  const snap = await cargaRef(actor.companyId, fecha, uid).get();
  const d = snap.exists ? snap.data() ?? {} : {};
  const items = Object.entries((d.items ?? {}) as Record<string, CargaItem>).map(([productoId, i]) => ({
    productoId, nombre: i.nombre, cargado: i.cargado || 0, vendido: i.vendido || 0,
    consumo: i.consumo || 0, merma: i.merma || 0, traspasoNeto: i.traspasoNeto || 0,
    restante: saldoCargaMostrado(i),
  }));
  return {
    fecha, uid, email: clean(d.email) || actor.email, items,
    dia: {
      estado: (clean(d.estadoDia, 20) || 'sin_aperturar') as 'sin_aperturar' | 'abierto' | 'cerrado',
      inicial: (d.inicialDia ?? null) as Record<string, number> | null,
      conteoFinal: (d.conteoFinal ?? null) as Record<string, number> | null,
      efectivoContado: d.efectivoContado === undefined || d.efectivoContado === null ? null : roundMoney(d.efectivoContado),
      motivoReapertura: clean(d.motivoReapertura, 200),
    },
  };
}

// ---------------------------------------------------------------- escritura

export async function rutaCrearCliente(actor: RutaActor, body: Record<string, any>) {
  const uuid = requireUuid(body); const fecha = requireFecha(body);
  const nombre = clean(body.nombre, 120);
  if (!nombre) throw new HttpError('El nombre del cliente es obligatorio.', 400);
  const ubicacion = await ubicacionDeCliente(actor.companyId, body.ubicacion);
  const idPedido = clean(body.cliente_id || body.clienteId, 80);
  const clientesCol = companyRef(actor.companyId).collection('clientes');
  const clienteRef = /^[A-Za-z0-9_-]{8,80}$/.test(idPedido)
    ? clientesCol.doc(idPedido) : clientesCol.doc();
  const resultado = await adminDb.runTransaction(async (tx) => {
    const dup = await duplicadaEnTx(tx, opRef(actor.companyId, uuid));
    if (dup) return dup;
    tx.set(clienteRef, {
      nombre, tipoId: clean(body.tipoId, 20) || 'cedula', ruc: clean(body.identificacion || body.ruc, 20),
      email: clean(body.email, 120), telefono: clean(body.telefono, 30), direccion: clean(body.direccion, 200),
      ubicacion, estado: 'Activo', origen: 'ruta',
      createdAt: FieldValue.serverTimestamp(), createdBy: actor.uid,
      updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid,
    });
    const r = { clienteId: clienteRef.id, nombre, monto: 0 };
    guardarOperacion(tx, actor, uuid, 'cliente', fecha, { nombre, ubicacion }, r);
    return { duplicada: false, ...r };
  });
  return resultado;
}

export async function rutaVenta(actor: RutaActor, body: Record<string, any>) {
  await exigirDiaNoCerrado(actor, requireFecha(body));
  const uuid = requireUuid(body); const fecha = requireFecha(body);
  const items = parseItems(body.items);
  if ('error' in items) throw new HttpError(items.error, 400);
  const tipo = clean(body.tipo, 20).toLowerCase();
  const metodo = metodoRuta(body.metodo_pago || body.metodoPago || 'efectivo');
  if (!metodo) throw new HttpError('Método de pago inválido.', 400);
  const clienteId = clean(body.cliente_id || body.clienteId, 80);
  const banco = clean(body.banco, 60);
  const numeroTx = clean(body.numero_transaccion || body.numeroTransaccion || body.referencia, 80);
  // Cliente del local creado en la misma pantalla de pago (también sin
  // señal): viaja con la venta y se crea en la misma transacción, con su
  // ubicación validada contra el catálogo de la empresa.
  const nuevoRaw = (body.cliente_nuevo ?? null) as Record<string, any> | null;
  const nuevoNombre = nuevoRaw ? clean(nuevoRaw.nombre, 120) : '';
  const nuevaUbicacion = nuevoRaw ? await ubicacionDeCliente(actor.companyId, nuevoRaw.ubicacion) : null;
  if (nuevoRaw && (!clienteId || !nuevoNombre)) {
    throw new HttpError('El cliente nuevo del fiado necesita nombre y ubicación del local.', 400);
  }
  const ref = companyRef(actor.companyId);
  const facturaRef = ref.collection('facturas').doc();

  const resultado = await adminDb.runTransaction(async (tx) => {
    const dup = await duplicadaEnTx(tx, opRef(actor.companyId, uuid));
    if (dup) return dup;
    // TODAS las lecturas antes de cualquier escritura (regla de Firestore):
    // el contador de factura y la clave de transacción también se leen aquí.
    // Antes se escribía el cliente nuevo / la transacción y recién después
    // reserveCounter leía el contador: Firestore rechazaba la transacción
    // entera y la venta quedaba atascada en la cola con error genérico
    // (venta fiada a cliente nuevo «las mochilas», 2026-12-27).
    const claveTxPrevia = numeroTx ? claveTransaccion(banco || metodo, numeroTx) : null;
    const [clienteSnap, kardex, cargaSnap, cargasCandidatas, counter, txSnapPrevia, ...productoSnaps] = await Promise.all([
      clienteId ? tx.get(ref.collection('clientes').doc(clienteId)) : Promise.resolve(null),
      readKardexConfigInTx(tx, ref),
      tx.get(cargaRef(actor.companyId, fecha, actor.uid)),
      leerCargasCandidatas(tx, actor.companyId, fecha),
      reserveCounter(tx, ref, INVOICE_DRAFT_COUNTER),
      claveTxPrevia ? tx.get(ref.collection('ruta_transacciones').doc(claveTxPrevia)) : Promise.resolve(null),
      ...items.map((i) => tx.get(ref.collection('productos').doc(i.productoId))),
    ]);
    if (clienteId && !clienteSnap?.exists && !nuevoRaw) throw new HttpError('El cliente no existe en esta empresa.', 404);
    const clienteBase = clienteSnap?.exists ? clienteSnap.data() ?? {}
      : nuevoRaw ? { nombre: nuevoNombre, ubicacion: nuevaUbicacion, ruc: '', email: '', direccion: '' } : {};
    // Cliente existente sin ubicación + ubicación completada desde la
    // tarjeta de la cola: vale para el fiado y se guarda en el cliente.
    const cliente = clienteBase.ubicacion || !nuevaUbicacion
      ? clienteBase : { ...clienteBase, ubicacion: nuevaUbicacion };
    const lineas = items.map((item, idx) => {
      const snap = productoSnaps[idx];
      if (!snap.exists) throw new HttpError(`El producto ${item.productoId} no existe en esta empresa.`, 400);
      const p = snap.data() ?? {};
      // Lo cargado es lo que lleva y puede vender: manda el restante de
      // la carga elegida (hoy u ayer sin cerrar, suya o de otra persona
      // de la empresa), no la existencia de inventario. Sin carga,
      // manda inventario como siempre.
      const cargaElegida = resolverCargaProducto(cargasCandidatas, actor, fecha, item.productoId);
      const stock = isServiceProduct(p) ? null : decisionStockRuta({
        stockInventario: Number(p.cantidad) || 0,
        cargaRestante: cargaElegida ? cargaElegida.restante : null,
        cantidad: item.cantidad,
      });
      if (stock && !stock.alcanza && !kardex.permitirStockNegativo) {
        throw new HttpError(mensajeStockInsuficienteRuta({
          nombre: clean(p.nombre) || item.productoId,
          disponible: stock.disponible, pedido: item.cantidad, enCarga: stock.enCarga,
        }), 400, 'STOCK_INSUFICIENTE');
      }
      const precio = roundMoney(item.precioUnitario ?? p.precio_unitario);
      const tarifaIva = item.tarifaIva ?? (Number(p.tarifa_iva) || 0);
      const base = roundMoney(item.cantidad * precio / (1 + tarifaIva / 100));
      return {
        snap, productoId: item.productoId, codigo: clean(p.codigo_principal),
        descripcion: clean(p.nombre) || item.productoId, cantidad: item.cantidad,
        precioUnitario: precio, descuento: 0, tarifaIva,
        base, iva: roundMoney(item.cantidad * precio - base), total: roundMoney(item.cantidad * precio),
        esServicio: isServiceProduct(p),
        descuentoInventario: stock?.descuentoInventario ?? 0,
        faltanteInventario: stock?.faltanteInventario ?? 0,
        cargaSnap: cargaElegida?.snap ?? cargaSnap,
        cargaFecha: cargaElegida?.fecha ?? fecha,
      };
    });
    const total = roundMoney(lineas.reduce((s, l) => s + l.total, 0));
    if (!(total > 0)) throw new HttpError('El total de la venta debe ser mayor que cero.', 400);
    const montos = ventaMontos(total, tipo, body.pagado);
    if ('error' in montos) throw new HttpError(montos.error, 400);
    if (montos.saldo > 0 && !clienteId) throw new HttpError('Una venta fiada o parcial necesita cliente identificado.', 400);
    const errorUbicacion = errorFiadoSinUbicacion(montos.saldo, cliente.ubicacion);
    if (errorUbicacion) throw new HttpError(errorUbicacion, 400, 'FIADO_SIN_UBICACION');
    if (metodo !== 'efectivo' && montos.pagado > 0 && !numeroTx) {
      throw new HttpError('El n.º de transacción es obligatorio para transferencia y Deuna.', 400);
    }
    const claveTx = numeroTx && montos.pagado > 0 ? claveTxPrevia : null;
    if (claveTx && txSnapPrevia?.exists) {
      throw new HttpError('Ese n.º de transacción ya fue registrado; no se duplicó la venta.', 409, 'TRANSACCION_REPETIDA');
    }
    if (nuevoRaw && clienteSnap?.exists && !clienteBase.ubicacion && nuevaUbicacion) {
      tx.update(ref.collection('clientes').doc(clienteId), {
        ubicacion: nuevaUbicacion,
        updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid,
      });
    }
    if (nuevoRaw && !clienteSnap?.exists) {
      tx.set(ref.collection('clientes').doc(clienteId), {
        nombre: nuevoNombre, tipoId: 'cedula', ruc: '', email: '',
        telefono: clean(nuevoRaw.telefono, 30), direccion: '',
        ubicacion: nuevaUbicacion, estado: 'Activo', origen: 'ruta',
        createdAt: FieldValue.serverTimestamp(), createdBy: actor.uid,
        updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid,
      });
    }
    if (claveTx) {
      tx.set(ref.collection('ruta_transacciones').doc(claveTx), {
        companyId: actor.companyId, operacionUuid: uuid, facturaId: facturaRef.id,
        banco: banco || metodo, numeroTransaccion: numeroTx,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    const numero = formatInvoiceDraftNumber(counter.value, fecha.replace(/-/g, ''));
    counter.commit();
    const costo: Record<string, { cantidad: number; total: number }> = {};
    for (const linea of lineas) {
      if (linea.esServicio || !(linea.descuentoInventario > 0)) continue;
      // El inventario descuenta solo lo que tiene; el faltante cubierto
      // por la carga física queda registrado en la factura y la
      // operación (rutaStockSinInventario), sin stock negativo silencioso.
      if (kardex.activo) {
        const plan = applyMovesInTx(tx, linea.snap, [{
          tipo: 'venta', cantidad: linea.descuentoInventario, fecha, documento: `Ruta ${numero}`,
          detalle: clean(cliente.nombre) || 'Cliente de paso', origen: { module: 'ruta', id: facturaRef.id },
        }], actor.uid);
        costo[linea.productoId] = { cantidad: plan.steps[0].cantidad, total: plan.steps[0].total };
      } else {
        tx.update(linea.snap.ref, {
          cantidad: (Number(linea.snap.data()?.cantidad) || 0) - linea.descuentoInventario,
          updated_at: new Date().toISOString(),
        });
      }
    }
    const sinInventario = Object.fromEntries(
      lineas.filter((l) => l.faltanteInventario > 0).map((l) => [l.productoId, l.faltanteInventario]));
    tx.set(facturaRef, {
      numero, canal: 'ruta', rutaOperacionUuid: uuid,
      clienteId: clienteId || '', clienteNombre: clean(cliente.nombre) || 'Cliente de paso',
      clienteIdentificacion: clean(cliente.ruc), clienteEmail: clean(cliente.email),
      clienteDireccion: clean(cliente.direccion), fechaEmision: fecha,
      formaPago: tipo === 'contado' ? 'Contado' : 'Crédito',
      pago: { condicion: montos.saldo > 0 ? 'credito' : 'contado', medio: metodo === 'deuna' ? 'transferencia' : metodo, plazoDias: montos.saldo > 0 ? 30 : null },
      fechaVencimiento: fecha, observaciones: clean(body.observaciones, 300),
      subtotal: roundMoney(lineas.reduce((s, l) => s + l.base, 0)),
      descuentoTotal: 0, ivaTotal: roundMoney(lineas.reduce((s, l) => s + l.iva, 0)), total,
      cobrosTotal: 0, saldoPendiente: 0,
      // Deuda de ruta sobre la misma factura hasta que exista cuenta por cobrar.
      saldoRuta: montos.saldo, cobrosRuta: montos.pagado, rutaTipoVenta: tipo, rutaMetodoPago: metodo,
      estado: 'Borrador', estadoPago: montos.saldo > 0 ? 'Pendiente' : 'Pagada', estadoSRI: 'No enviado',
      accountingStatus: 'pendiente_autorizacion', journalEntryId: null,
      stockReservado: true, rutaStockEntregado: true,
      ...(Object.keys(sinInventario).length ? { rutaStockSinInventario: sinInventario } : {}),
      ...(Object.keys(costo).length ? { kardexCosto: costo } : {}),
      items: lineas.map((l) => ({ productoId: l.productoId, codigo: l.codigo, descripcion: l.descripcion, cantidad: l.cantidad, precioUnitario: l.precioUnitario, descuento: l.descuento, tarifaIva: l.tarifaIva, base: l.base, iva: l.iva, total: l.total })),
      companyId: actor.companyId, createdBy: actor.uid,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
    ajustarCargasElegidas(tx, actor,
      lineas.map((l) => ({ productoId: l.productoId, nombre: l.descripcion, cantidad: l.cantidad, cargaSnap: l.cargaSnap, cargaFecha: l.cargaFecha })),
      'vendido');
    const r = { facturaId: facturaRef.id, numero, total, pagado: montos.pagado, saldo: montos.saldo, monto: total };
    guardarOperacion(tx, actor, uuid, 'venta', fecha,
      { clienteId, clienteNombre: clean(cliente.nombre), tipo, metodo, banco: banco || metodo, numeroTransaccion: numeroTx, items: lineas.map((l) => ({ productoId: l.productoId, nombre: l.descripcion, cantidad: l.cantidad, total: l.total })), cargaDocs: Object.fromEntries(lineas.map((l) => [l.productoId, l.cargaSnap.id])), ...(Object.keys(sinInventario).length ? { stockSinInventario: sinInventario } : {}) }, r);
    return { duplicada: false, ...r };
  });
  if (!resultado.duplicada) {
    await createAuditRecordAdmin({ companyId: actor.companyId, uid: actor.uid, action: 'CREAR', module: 'Ruta Mayorista', description: `Venta de ruta ${resultado.numero ?? ''} por ${Number(resultado.total ?? 0).toFixed(2)}.` }).catch(() => undefined);
  }
  return resultado;
}

export async function rutaAbono(actor: RutaActor, body: Record<string, any>) {
  await exigirDiaNoCerrado(actor, requireFecha(body));
  const uuid = requireUuid(body); const fecha = requireFecha(body);
  const facturaId = clean(body.factura_id || body.facturaId, 80);
  const monto = roundMoney(body.monto ?? body.amount);
  const metodo = metodoRuta(body.metodo || body.metodo_pago || body.metodoPago);
  if (!facturaId || !(monto > 0) || !metodo) throw new HttpError('factura_id, monto mayor que cero y método válido son obligatorios.', 400);
  const banco = clean(body.banco, 60); const numeroTx = clean(body.numero_transaccion || body.numeroTransaccion || body.referencia, 80);
  if (metodo !== 'efectivo' && !numeroTx) throw new HttpError('El n.º de transacción es obligatorio para pagos no en efectivo.', 400);
  const clave = numeroTx ? claveTransaccion(banco || metodo, numeroTx) : null;
  const ref = companyRef(actor.companyId);
  const facturaRef = ref.collection('facturas').doc(facturaId);
  const previa = (await facturaRef.get()).data();
  if (!previa) throw new HttpError('La factura no existe en esta empresa.', 404);

  // Factura ya con cuenta por cobrar: cobro contable existente, con la misma
  // idempotencia y bloqueo de transacción repetida alrededor.
  if (invoiceHasReceivable(previa)) {
    const reserva = await adminDb.runTransaction(async (tx) => {
      const dup = await duplicadaEnTx(tx, opRef(actor.companyId, uuid));
      if (dup) return dup;
      if (clave) {
        const txSnap = await tx.get(ref.collection('ruta_transacciones').doc(clave));
        if (txSnap.exists) throw new HttpError('Ese n.º de transacción ya fue registrado; no se duplicó el cobro.', 409, 'TRANSACCION_REPETIDA');
        tx.set(ref.collection('ruta_transacciones').doc(clave), { companyId: actor.companyId, operacionUuid: uuid, facturaId, banco, numeroTransaccion: numeroTx, createdAt: FieldValue.serverTimestamp() });
      }
      const r = { facturaId, monto, estado: 'procesando' };
      guardarOperacion(tx, actor, uuid, 'abono', fecha, { facturaId, metodo, banco, numeroTransaccion: numeroTx, monto }, r);
      return { duplicada: false, ...r };
    });
    if (reserva.duplicada) return reserva;
    try {
      const cobro = await registerInvoiceCollection({
        companyId: actor.companyId, facturaId, amount: monto, date: fecha,
        method: metodo === 'deuna' ? 'transferencia' : metodo,
        reference: numeroTx || 'Abono de ruta', uid: actor.uid, userEmail: actor.email, origen: 'manual',
      });
      const r = { facturaId, monto, saldo: cobro.saldoPendiente, paymentId: cobro.paymentId };
      await opRef(actor.companyId, uuid).update({ resultado: r, estado: 'registrada', updatedAt: FieldValue.serverTimestamp() });
      return { duplicada: false, ...r };
    } catch (error) {
      await opRef(actor.companyId, uuid).update({ estado: 'error', error: safeErrorMessage(error, 'No se pudo registrar el abono.'), updatedAt: FieldValue.serverTimestamp() }).catch(() => undefined);
      throw error;
    }
  }

  // Factura de ruta aún sin comprobante autorizado: abona sobre saldoRuta.
  return adminDb.runTransaction(async (tx) => {
    const dup = await duplicadaEnTx(tx, opRef(actor.companyId, uuid));
    if (dup) return dup;
    const snap = await tx.get(facturaRef);
    const factura = snap.data() ?? {};
    const saldo = roundMoney(factura.saldoRuta);
    if (!(saldo > 0)) throw new HttpError('Esa factura no tiene saldo de ruta pendiente.', 400);
    if (cents(monto) > cents(saldo)) throw new HttpError('El abono no puede superar el saldo pendiente.', 400);
    if (clave) {
      const txSnap = await tx.get(ref.collection('ruta_transacciones').doc(clave));
      if (txSnap.exists) throw new HttpError('Ese n.º de transacción ya fue registrado; no se duplicó el cobro.', 409, 'TRANSACCION_REPETIDA');
      tx.set(ref.collection('ruta_transacciones').doc(clave), { companyId: actor.companyId, operacionUuid: uuid, facturaId, banco, numeroTransaccion: numeroTx, createdAt: FieldValue.serverTimestamp() });
    }
    const nuevoSaldo = money(cents(saldo) - cents(monto));
    tx.update(facturaRef, {
      saldoRuta: nuevoSaldo, cobrosRuta: money(cents(factura.cobrosRuta) + cents(monto)),
      estadoPago: nuevoSaldo <= 0 ? 'Pagada' : 'Pendiente', updatedAt: FieldValue.serverTimestamp(),
    });
    const r = { facturaId, monto, saldo: nuevoSaldo };
    guardarOperacion(tx, actor, uuid, 'abono', fecha,
      { facturaId, clienteId: clean(factura.clienteId), clienteNombre: clean(factura.clienteNombre), metodo, banco, numeroTransaccion: numeroTx, monto }, r);
    return { duplicada: false, ...r };
  });
}

/**
 * Reverso seguro de una venta de ruta YA sincronizada (el «Deshacer» de la
 * PWA cuando la venta salió de la cola offline; si sigue en cola, la PWA
 * retira la operación y esto no se llama). Nunca borra a ciegas: valida con
 * decisionAnulacionVenta y revierte en UNA transacción factura, carga del
 * día, inventario/Kardex y la clave de transacción. Idempotente por el
 * operacion_uuid NUEVO de la anulación: un reintento devuelve el resultado
 * guardado; otra anulación con uuid distinto choca con VENTA_YA_ANULADA.
 */
export async function rutaAnularVenta(actor: RutaActor, body: Record<string, any>) {
  const uuid = requireUuid(body); const fecha = requireFecha(body);
  const ventaUuid = clean(body.venta_uuid || body.ventaUuid, 60).toLowerCase();
  if (!uuidValido(ventaUuid)) {
    throw new HttpError('venta_uuid (UUID de la venta original) es obligatorio.', 400, 'VENTA_UUID_REQUERIDO');
  }
  if (ventaUuid === uuid) {
    throw new HttpError('operacion_uuid debe ser un UUID nuevo, distinto del de la venta.', 400, 'UUID_REQUERIDO');
  }
  const ref = companyRef(actor.companyId);

  const resultado = await adminDb.runTransaction(async (tx) => {
    const dup = await duplicadaEnTx(tx, opRef(actor.companyId, uuid));
    if (dup) return dup;
    // TODAS las lecturas antes de cualquier escritura (regla de Firestore,
    // lección PR #150): operación original, factura, carga del día de la
    // venta, Kardex, clave de transacción y productos, en ese orden porque
    // cada lectura revela la siguiente referencia.
    const opSnap = await tx.get(opRef(actor.companyId, ventaUuid));
    const op = opSnap.exists ? opSnap.data() ?? {} : null;
    const facturaId = clean(op?.resultado?.facturaId, 80);
    const fechaVenta = fechaValida(op?.fecha) ?? fecha;
    const uidVenta = clean(op?.uid, 80);
    const claveTx = claveTransaccion(op?.detalle?.banco || op?.detalle?.metodo, op?.detalle?.numeroTransaccion);
    const cargaDocsVenta = (op?.detalle?.cargaDocs ?? {}) as Record<string, unknown>;
    const [facturaSnap, cargaSnap, kardex, txSnap] = await Promise.all([
      facturaId ? tx.get(ref.collection('facturas').doc(facturaId)) : Promise.resolve(null),
      uidVenta ? tx.get(cargaRef(actor.companyId, fechaVenta, uidVenta)) : Promise.resolve(null),
      readKardexConfigInTx(tx, ref),
      claveTx ? tx.get(ref.collection('ruta_transacciones').doc(claveTx)) : Promise.resolve(null),
    ]);
    const factura = facturaSnap?.exists ? facturaSnap.data() ?? {} : null;
    // Ítems autoritativos: los de la factura; si no hay factura (la decisión
    // rechazará), los del detalle de la operación, para leer igual.
    const itemsRaw: Array<Record<string, any>> = Array.isArray(factura?.items) && factura.items.length
      ? factura.items : (Array.isArray(op?.detalle?.items) ? op.detalle.items : []);
    const items = itemsRaw
      .map((i) => ({ productoId: clean(i?.productoId, 80), nombre: clean(i?.descripcion || i?.nombre), cantidad: Number(i?.cantidad) || 0 }))
      .filter((i) => i.productoId && i.cantidad > 0);
    const productoSnaps = await Promise.all(
      items.map((i) => tx.get(ref.collection('productos').doc(i.productoId))));
    // Carga exacta de donde salió cada ítem (puede ser de ayer o de otra
    // persona); ventas anteriores a este registro usan la carga legacy.
    const cargaDocIds = [...new Set(items.map((i) => clean(cargaDocsVenta[i.productoId], 120)).filter(Boolean))];
    const cargaSnapsVenta = await Promise.all(
      cargaDocIds.map((id) => tx.get(ref.collection('ruta_carga_dia').doc(id))));

    const decision = decisionAnulacionVenta({
      operacion: op, factura,
      tieneCuentaPorCobrar: factura ? invoiceHasReceivable(factura) : false,
      actorUid: actor.uid, actorRole: actor.role,
    });
    if (!decision.anulable) throw new HttpError(decision.error, decision.status, decision.codigo);
    if (fecha < fechaVenta) {
      throw new HttpError('La fecha de la anulación no puede ser anterior a la de la venta.', 400, 'FECHA_INVALIDA');
    }
    // Desde aquí factura/op existen y son anulables (decision lo garantiza).
    const total = roundMoney(op!.resultado?.total ?? factura!.total);
    const pagado = roundMoney(op!.resultado?.pagado);
    const saldo = roundMoney(op!.resultado?.saldo);
    const metodo = metodoRuta(op!.detalle?.metodo) || clean(factura!.rutaMetodoPago, 40) || 'efectivo';
    const numero = clean(factura!.numero) || clean(op!.resultado?.numero) || null;

    // Inventario: vuelve solo lo que la venta descontó de verdad; la parte
    // cubierta por la carga física (rutaStockSinInventario) nunca salió del
    // inventario y no debe entrar. Servicios y productos borrados no vuelven.
    const sinInventario = (factura!.rutaStockSinInventario ?? {}) as Record<string, unknown>;
    const kardexDevuelto: Record<string, { cantidad: number; total: number }> = {
      ...((factura!.kardexDevuelto ?? {}) as Record<string, { cantidad: number; total: number }>),
    };
    items.forEach((item, idx) => {
      const snap = productoSnaps[idx];
      if (!snap.exists || isServiceProduct(snap.data())) return;
      const devuelto = Math.max(0, Math.round((item.cantidad - (Number(sinInventario[item.productoId]) || 0)) * 1e6) / 1e6);
      if (!(devuelto > 0)) return;
      if (kardex.activo) {
        // Entra al costo con que salió en la factura (kardexCosto); si la
        // venta salió antes del Kardex, al costo promedio actual.
        const c = returnCost(factura!.kardexCosto?.[item.productoId], kardexDevuelto[item.productoId], devuelto);
        const plan = applyMovesInTx(tx, snap, [{
          tipo: 'devolucion_venta', cantidad: devuelto, fecha,
          ...(c && c.cantidad === devuelto ? { costo: c.costo, total: c.total } : {}),
          documento: `Ruta ${numero ?? ''}`.trim(),
          detalle: `Anulación de venta de ruta ${ventaUuid}`,
          origen: { module: 'ruta', id: facturaId },
        }], actor.uid);
        const prev = kardexDevuelto[item.productoId] ?? { cantidad: 0, total: 0 };
        kardexDevuelto[item.productoId] = {
          cantidad: Math.round((prev.cantidad + plan.steps[0].cantidad) * 1e6) / 1e6,
          total: roundMoney(prev.total + plan.steps[0].total),
        };
      } else {
        tx.update(snap.ref, {
          cantidad: (Number(snap.data()?.cantidad) || 0) + devuelto,
          updated_at: new Date().toISOString(),
        });
      }
    });

    // Vendido baja en la misma carga de donde salió cada ítem; el
    // restante mostrado nunca es negativo (saldoCargaMostrado).
    const snapPorDoc = new Map(cargaSnapsVenta.filter((s) => s.exists).map((s) => [s.id, s]));
    const reversas = items.flatMap((i) => {
      const snap = snapPorDoc.get(clean(cargaDocsVenta[i.productoId], 120))
        ?? (cargaSnap?.exists ? cargaSnap : null);
      if (!snap) return [];
      const enCarga = (snap.data()?.items ?? {}) as Record<string, unknown>;
      if (!(i.productoId in enCarga)) return [];
      return [{ productoId: i.productoId, nombre: i.nombre, cantidad: -i.cantidad, cargaSnap: snap, cargaFecha: clean(snap.data()?.fecha, 10) || fechaVenta }];
    });
    if (reversas.length) ajustarCargasElegidas(tx, actor, reversas, 'vendido');

    // La clave de transacción queda libre para registrar el número corregido
    // en la venta nueva, solo si era de esta venta.
    if (claveTx && txSnap?.exists && clean(txSnap.data()?.operacionUuid, 60).toLowerCase() === ventaUuid) {
      tx.delete(ref.collection('ruta_transacciones').doc(claveTx));
    }

    tx.update(ref.collection('facturas').doc(facturaId), {
      estado: 'Anulada', estadoPago: 'Anulada', saldoRuta: 0, cobrosRuta: 0,
      stockReservado: false, rutaStockEntregado: false,
      rutaAnulacion: { uuid, ventaUuid, fecha, uid: actor.uid, total, pagado, saldo },
      ...(Object.keys(kardexDevuelto).length ? { kardexDevuelto } : {}),
      updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid,
    });
    tx.update(opRef(actor.companyId, ventaUuid), {
      estado: 'anulada',
      anuladaPor: { uuid, uid: actor.uid, email: actor.email, fecha },
      updatedAt: FieldValue.serverTimestamp(),
    });
    const r = { anulada: true, ventaUuid, facturaId, numero, total, pagado, saldo, metodo, monto: total };
    // La operación de anulación lleva el uid de quien vendió, no el de quien
    // anula: el cierre de caja es por persona y el efectivo salió de la caja
    // de quien vendió (efectivoEsperadoRuta resta ahí). Quién anuló queda en
    // detalle.anuladaPor y en la auditoría.
    tx.set(opRef(actor.companyId, uuid), {
      companyId: actor.companyId, tipo: 'anulacion', estado: 'registrada', fecha,
      uid: uidVenta, email: clean(op!.email, 120),
      detalle: {
        ventaUuid, facturaId, numero,
        clienteId: clean(op!.detalle?.clienteId, 80), clienteNombre: clean(op!.detalle?.clienteNombre),
        metodo, total, pagado, saldo,
        items: items.map((i) => ({ productoId: i.productoId, nombre: i.nombre, cantidad: i.cantidad })),
        anuladaPor: { uid: actor.uid, email: actor.email, role: actor.role },
      },
      resultado: r, monto: total, intentosDuplicados: 0,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
    return { duplicada: false, ...r };
  });
  if (!resultado.duplicada) {
    await createAuditRecordAdmin({ companyId: actor.companyId, uid: actor.uid, action: 'ANULAR', module: 'Ruta Mayorista', description: `Anulación de venta de ruta ${resultado.numero ?? ''} por ${Number(resultado.total ?? 0).toFixed(2)} (venta ${ventaUuid}).` }).catch(() => undefined);
  }
  return resultado;
}

async function exigirDiaNoCerrado(actor: RutaActor, fecha: string) {
  const snap = await cargaRef(actor.companyId, fecha, actor.uid).get();
  if (snap.exists && clean(snap.data()?.estadoDia, 20) === 'cerrado') {
    throw new HttpError('El día está cerrado. Reábrelo con un motivo para seguir registrando.', 409, 'DIA_CERRADO');
  }
}

async function operacionSimple(actor: RutaActor, body: Record<string, any>, tipo: RutaTipo,
  aplicar: (tx: Transaction, fecha: string) => Promise<Record<string, unknown>>) {
  const uuid = requireUuid(body); const fecha = requireFecha(body);
  return adminDb.runTransaction(async (tx) => {
    const dup = await duplicadaEnTx(tx, opRef(actor.companyId, uuid));
    if (dup) return dup;
    const r = await aplicar(tx, fecha);
    guardarOperacion(tx, actor, uuid, tipo, fecha, (r.detalle as Record<string, unknown>) ?? {}, r);
    return { duplicada: false, ...r };
  });
}

export async function rutaGasto(actor: RutaActor, body: Record<string, any>) {
  await exigirDiaNoCerrado(actor, requireFecha(body));
  const monto = roundMoney(body.monto); const concepto = clean(body.concepto, 160);
  if (!(monto > 0) || !concepto) throw new HttpError('Concepto y monto mayor que cero son obligatorios.', 400);
  return operacionSimple(actor, body, 'gasto', async () => ({ monto, detalle: { concepto, monto, metodo: metodoRuta(body.metodo) || 'efectivo' } }));
}

export async function rutaConsumoMerma(actor: RutaActor, body: Record<string, any>) {
  await exigirDiaNoCerrado(actor, requireFecha(body));
  const tipo = clean(body.tipo, 20).toLowerCase() === 'consumo' ? 'consumo' : 'merma';
  const items = parseItems(body.items);
  if ('error' in items) throw new HttpError(items.error, 400);
  const ref = companyRef(actor.companyId);
  return operacionSimple(actor, body, tipo, async (tx, fecha) => {
    const [kardex, cargaSnap, cargasCandidatas, ...snaps] = await Promise.all([
      readKardexConfigInTx(tx, ref), tx.get(cargaRef(actor.companyId, fecha, actor.uid)),
      leerCargasCandidatas(tx, actor.companyId, fecha),
      ...items.map((i) => tx.get(ref.collection('productos').doc(i.productoId))),
    ]);
    const detalleItems = items.map((item, idx) => {
      const snap = snaps[idx];
      if (!snap.exists) throw new HttpError(`El producto ${item.productoId} no existe en esta empresa.`, 400);
      const p = snap.data() ?? {};
      const cargaElegida = resolverCargaProducto(cargasCandidatas, actor, fecha, item.productoId);
      const stock = isServiceProduct(p) ? null : decisionStockRuta({
        stockInventario: Number(p.cantidad) || 0,
        cargaRestante: cargaElegida ? cargaElegida.restante : null,
        cantidad: item.cantidad,
      });
      if (stock && !stock.alcanza && !kardex.permitirStockNegativo) {
        throw new HttpError(mensajeStockInsuficienteRuta({
          nombre: clean(p.nombre) || item.productoId,
          disponible: stock.disponible, pedido: item.cantidad, enCarga: stock.enCarga,
        }), 400, 'STOCK_INSUFICIENTE');
      }
      if (stock && stock.descuentoInventario > 0) {
        if (kardex.activo) {
          applyMovesInTx(tx, snap, [{
            tipo: 'ajuste_salida', cantidad: stock.descuentoInventario, fecha, documento: `Ruta ${tipo}`,
            detalle: clean(body.motivo, 160) || tipo, origen: { module: 'ruta', id: clean(body.operacion_uuid, 60) },
          }], actor.uid);
        } else {
          tx.update(snap.ref, { cantidad: (Number(p.cantidad) || 0) - stock.descuentoInventario, updated_at: new Date().toISOString() });
        }
      }
      return { productoId: item.productoId, nombre: clean(p.nombre), cantidad: item.cantidad,
        cargaSnap: cargaElegida?.snap ?? cargaSnap, cargaFecha: cargaElegida?.fecha ?? fecha,
        ...(stock && stock.faltanteInventario > 0 ? { stockSinInventario: stock.faltanteInventario } : {}) };
    });
    ajustarCargasElegidas(tx, actor, detalleItems, tipo);
    return { monto: 0, detalle: { tipo, motivo: clean(body.motivo, 160), items: detalleItems.map(({ cargaSnap: _s, cargaFecha: _f, ...i }) => i) } };
  });
}

export async function rutaCarga(actor: RutaActor, body: Record<string, any>) {
  await exigirDiaNoCerrado(actor, requireFecha(body));
  const items = parseItems(body.items);
  if ('error' in items) throw new HttpError(items.error, 400);
  const ref = companyRef(actor.companyId);
  return operacionSimple(actor, body, 'carga', async (tx, fecha) => {
    const [kardex, cargaSnap, ...snaps] = await Promise.all([
      readKardexConfigInTx(tx, ref),
      tx.get(cargaRef(actor.companyId, fecha, actor.uid)),
      ...items.map((i) => tx.get(ref.collection('productos').doc(i.productoId))),
    ]);
    const detalleItems = items.map((item, idx) => {
      if (!snaps[idx].exists) throw new HttpError(`El producto ${item.productoId} no existe en esta empresa.`, 400);
      return { productoId: item.productoId, nombre: clean(snaps[idx].data()?.nombre), cantidad: item.cantidad };
    });
    // Paso 1 del proceso: cargar en Ruta es como entra el stock (la otra
    // vía es cargarlo en ContabFlow). La carga suma existencia una sola
    // vez —operacionSimple es idempotente por UUID— y la venta descuenta
    // solo lo vendido. Antes la carga no sumaba pero la venta sí
    // descontaba productos.cantidad: el inventario se drenaba a cero
    // aunque hubiera stock físico cargado (2026-12-30, todo en cero).
    // La apertura que toma el inventario ya existente como carga no
    // pasa por aquí, así que no se cuenta dos veces.
    items.forEach((item, idx) => {
      const snap = snaps[idx];
      const p = snap.data() ?? {};
      if (isServiceProduct(p) || !(item.cantidad > 0)) return;
      if (kardex.activo) {
        applyMovesInTx(tx, snap, [{
          tipo: 'ajuste_entrada', cantidad: item.cantidad, fecha, documento: 'Ruta carga',
          detalle: 'Carga del día en Ruta Mayorista', origen: { module: 'ruta', id: clean(body.operacion_uuid, 60) },
        }], actor.uid);
      } else {
        tx.update(snap.ref, {
          cantidad: existenciaTrasCargaRuta(Number(p.cantidad) || 0, item.cantidad),
          updated_at: new Date().toISOString(),
        });
      }
    });
    ajustarCarga(tx, cargaSnap, actor, fecha,
      detalleItems.map((i) => ({ productoId: i.productoId, nombre: i.nombre, campo: 'cargado' as const, delta: i.cantidad })));
    return { monto: 0, detalle: { items: detalleItems } };
  });
}

export async function rutaTraspaso(actor: RutaActor, body: Record<string, any>) {
  const destinoUid = clean(body.destino_uid || body.destinoUid, 80);
  if (!destinoUid || destinoUid === actor.uid) throw new HttpError('Indica la persona destino del traspaso.', 400);
  const items = parseItems(body.items);
  if ('error' in items) throw new HttpError(items.error, 400);
  const ref = companyRef(actor.companyId);
  // El destino también debe ser miembro de la empresa.
  await requireCompanyRole(actor.companyId, destinoUid, [...ROLES], 'La persona destino no pertenece a esta empresa.');
  return operacionSimple(actor, body, 'traspaso', async (tx, fecha) => {
    const [origenSnap, destinoSnap, ...snaps] = await Promise.all([
      tx.get(cargaRef(actor.companyId, fecha, actor.uid)),
      tx.get(cargaRef(actor.companyId, fecha, destinoUid)),
      ...items.map((i) => tx.get(ref.collection('productos').doc(i.productoId))),
    ]);
    const detalleItems = items.map((item, idx) => {
      if (!snaps[idx].exists) throw new HttpError(`El producto ${item.productoId} no existe en esta empresa.`, 400);
      return { productoId: item.productoId, nombre: clean(snaps[idx].data()?.nombre), cantidad: item.cantidad };
    });
    ajustarCarga(tx, origenSnap, actor, fecha,
      detalleItems.map((i) => ({ productoId: i.productoId, nombre: i.nombre, campo: 'traspasoNeto' as const, delta: -i.cantidad })));
    ajustarCarga(tx, destinoSnap, actor, fecha,
      detalleItems.map((i) => ({ productoId: i.productoId, nombre: i.nombre, campo: 'traspasoNeto' as const, delta: i.cantidad })), '');
    return { monto: 0, detalle: { destinoUid, items: detalleItems } };
  });
}


/**
 * Paso 2 del proceso: aperturar el día. Fija el inventario inicial con
 * fecha. Si cargó en Ruta, el inicial es la carga; si el stock se cargó
 * en ContabFlow y aún no hay carga, la apertura lo toma como carga del
 * día (así el stock cargado se ve en Llevo/Hoy y no queda invisible).
 */
export async function rutaApertura(actor: RutaActor, body: Record<string, any>) {
  const ref = companyRef(actor.companyId);
  return operacionSimple(actor, body, 'apertura', async (tx, fecha) => {
    const cargaSnap = await tx.get(cargaRef(actor.companyId, fecha, actor.uid));
    const data = cargaSnap.exists ? cargaSnap.data() ?? {} : {};
    if (clean(data.estadoDia, 20) === 'cerrado') {
      throw new HttpError('El día está cerrado. Reábrelo con un motivo.', 409, 'DIA_CERRADO');
    }
    let items = (data.items ?? {}) as Record<string, CargaItem>;
    if (Object.keys(items).length === 0) {
      const productosSnap = await tx.get(ref.collection('productos'));
      const cambios: Array<{ productoId: string; nombre: string; campo: 'cargado'; delta: number }> = [];
      for (const doc of productosSnap.docs) {
        const d = doc.data();
        const cantidad = Number(d.cantidad) || 0;
        if (cantidad > 0 && !isServiceProduct(d)) {
          cambios.push({ productoId: doc.id, nombre: clean(d.nombre), campo: 'cargado', delta: cantidad });
        }
      }
      if (cambios.length) items = ajustarCarga(tx, cargaSnap, actor, fecha, cambios);
    }
    const inicial = Object.fromEntries(Object.entries(items).map(([id, i]) => [id, i.cargado || 0]));
    tx.set(cargaRef(actor.companyId, fecha, actor.uid), {
      companyId: actor.companyId, fecha, uid: actor.uid, email: actor.email,
      estadoDia: 'abierto', inicialDia: inicial,
      aperturaAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return { monto: 0, estadoDia: 'abierto', inicial, detalle: { inicial } };
  });
}

export async function rutaReapertura(actor: RutaActor, body: Record<string, any>) {
  const motivo = clean(body.motivo, 200);
  if (!motivo) throw new HttpError('Reabrir el día necesita un motivo.', 400, 'MOTIVO_REQUERIDO');
  return operacionSimple(actor, body, 'reapertura', async (tx, fecha) => {
    tx.set(cargaRef(actor.companyId, fecha, actor.uid), {
      estadoDia: 'abierto', motivoReapertura: motivo,
      reaperturaAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return { monto: 0, estadoDia: 'abierto', detalle: { motivo } };
  });
}

export async function rutaCierre(actor: RutaActor, body: Record<string, any>) {
  const fecha = requireFecha(body);
  const [carga, opsSnap, deudores] = await Promise.all([
    rutaCargaDia(actor, fecha),
    companyRef(actor.companyId).collection('ruta_operaciones').where('fecha', '==', fecha).where('uid', '==', actor.uid).get(),
    saldosPorCliente(actor.companyId),
  ]);
  const conteoFinal = (body.conteo_final ?? body.conteoFinal ?? null) as Record<string, number> | null;
  const ops = opsSnap.docs.map((d) => d.data());
  const suma = (tipo: string, campo: string) => roundMoney(ops.filter((o) => o.tipo === tipo)
    .reduce((s, o) => s + (Number(o.resultado?.[campo] ?? o.detalle?.[campo] ?? o.monto) || 0), 0));
  // La venta anulada suma en su fecha y la anulación resta en la suya
  // (mismo criterio que efectivoEsperadoRuta): mismo día neto cero, y una
  // anulación de otro día no reescribe el cierre ya hecho de la venta.
  const ventas = roundMoney(suma('venta', 'total') - suma('anulacion', 'total'));
  const cobradoVentas = roundMoney(suma('venta', 'pagado') - suma('anulacion', 'pagado'));
  const abonos = suma('abono', 'monto'); const gastos = suma('gasto', 'monto');
  const efectivoEsperado = efectivoEsperadoRuta(ops);
  const efectivoContado = body.efectivo_contado === undefined ? null : roundMoney(body.efectivo_contado);
  const resumen = resumenDiaRuta({
    fecha, carga: carga.items, inicial: carga.dia.inicial, ops,
    deudores: deudores.map((d) => ({ clienteNombre: d.clienteNombre, saldo: d.saldo })),
    conteoFinal, efectivoContado,
  });
  const cierre = {
    fecha, uid: actor.uid, email: actor.email, ventas, cobradoVentas, abonos, gastos,
    efectivoEsperado, efectivoContado,
    diferencia: efectivoContado === null ? null : roundMoney(efectivoContado - efectivoEsperado),
    botellas: carga.items.map((i) => ({ productoId: i.productoId, nombre: i.nombre, cargado: i.cargado, vendido: i.vendido, consumo: i.consumo, merma: i.merma, restante: i.restante })),
    conteoFinal, resumen, operaciones: ops.length,
  };
  return operacionSimple(actor, body, 'cierre', async (tx) => {
    tx.set(companyRef(actor.companyId).collection('ruta_cierres').doc(`${fecha}_${actor.uid}`), {
      companyId: actor.companyId, ...cierre, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    tx.set(cargaRef(actor.companyId, fecha, actor.uid), {
      estadoDia: 'cerrado', conteoFinal, efectivoContado,
      cierreAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return { monto: efectivoEsperado, cierre, resumen, detalle: { ...cierre } };
  });
}

/**
 * Plato/producto creado desde la app (formulario de menú: nombre, foto y
 * precio). Queda como producto de la empresa en ContabFlow y aparece de
 * inmediato en el bootstrap. Idempotente por operacion_uuid; el id puede
 * venir del teléfono para crearlo sin señal y venderlo en la misma cola.
 */
export async function rutaCrearProducto(actor: RutaActor, body: Record<string, any>) {
  const uuid = requireUuid(body); const fecha = requireFecha(body);
  const nombre = clean(body.nombre, 120);
  const precio = roundMoney(body.precio);
  if (!nombre) throw new HttpError('El nombre del plato es obligatorio.', 400);
  if (!(precio > 0)) throw new HttpError('El precio debe ser mayor que cero.', 400);
  const fotoRaw = body.foto ? String(body.foto) : '';
  if (fotoRaw) {
    const checked = validarImagenRuta(fotoRaw);
    if ('error' in checked) throw new HttpError(checked.error, 400);
  }
  const stock = Math.max(0, Math.min(100000, Math.round(Number(body.stock ?? 50) || 0)));
  const tarifaIva = Math.max(0, Math.min(100, Number(body.tarifaIva ?? body.tarifa_iva ?? 15) || 0));
  const categoria = clean(body.categoria, 60) || 'Menú';
  const idPedido = clean(body.producto_id || body.productoId, 80);
  const ref = companyRef(actor.companyId);
  const productosCol = ref.collection('productos');
  const productoRef = /^[A-Za-z0-9_-]{8,80}$/.test(idPedido)
    ? productosCol.doc(idPedido) : productosCol.doc();
  return adminDb.runTransaction(async (tx) => {
    const dup = await duplicadaEnTx(tx, opRef(actor.companyId, uuid));
    if (dup) return dup;
    const existente = await tx.get(productoRef);
    if (existente.exists) throw new HttpError('Ese producto ya existe en esta empresa.', 409);
    const ahoraIso = new Date().toISOString();
    tx.set(productoRef, {
      codigo_principal: clean(body.codigo, 40) || `RUTA-${productoRef.id.slice(0, 8).toUpperCase()}`,
      codigo_auxiliar: null, codigo_barras: null, codigos_barras: [],
      nombre, categoria_id: null, categoria_nombre: categoria,
      tipo: 'producto', proveedor_ids: [], proveedor_nombres: [], proveedor_rucs: [],
      proveedor_principal_id: null, proveedor_principal_nombre: null,
      image_url: null, image_pathname: null, image_name: null,
      foto_ruta: fotoRaw || null,
      unidad_medida: 'unidad', cantidad: stock, stock_minimo: null,
      precio_unitario: precio, info_adicional: 'Creado desde la app de ruta',
      tarifa_iva: String(tarifaIva), aplica_iva_turismo: false, aplica_ice: false, codigo_ice: null,
      origen: 'ruta', createdAt: FieldValue.serverTimestamp(), createdBy: actor.uid,
      updated_at: ahoraIso, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid,
    });
    const r = { productoId: productoRef.id, nombre, precio, stock, monto: 0 };
    guardarOperacion(tx, actor, uuid, 'producto', fecha,
      { productoId: productoRef.id, nombre, precio, stock, conFoto: Boolean(fotoRaw) }, r);
    return { duplicada: false, ...r };
  });
}

/**
 * QR de cobro Deuna de la empresa: se guarda en
 * companies/{companyId}/config/qr_deuna, enlazado al id de la empresa (es
 * el QR al que pagan los clientes, no el de cada cliente). Solo lo lee el
 * bootstrap de quien tiene membresía. Reemplazar = subir otro.
 */
export async function rutaGuardarQrDeuna(actor: RutaActor, body: Record<string, any>) {
  const uuid = requireUuid(body); const fecha = requireFecha(body);
  const imagen = String(body.imagen ?? '');
  const checked = validarImagenRuta(imagen);
  if ('error' in checked) throw new HttpError(checked.error, 400);
  const ref = companyRef(actor.companyId);
  return adminDb.runTransaction(async (tx) => {
    const dup = await duplicadaEnTx(tx, opRef(actor.companyId, uuid));
    if (dup) return dup;
    tx.set(ref.collection('config').doc('qr_deuna'), {
      companyId: actor.companyId, imagen, mime: checked.mime, bytes: checked.bytes,
      updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid,
    });
    const r = { qrDeuna: true, monto: 0 };
    guardarOperacion(tx, actor, uuid, 'qr_deuna', fecha,
      { companyId: actor.companyId, mime: checked.mime, bytes: checked.bytes }, r);
    return { duplicada: false, ...r };
  });
}
