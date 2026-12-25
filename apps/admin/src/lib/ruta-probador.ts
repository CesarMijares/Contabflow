/**
 * Probador de aceptación de la API de Ruta Mayorista (Fase 1), lógica pura.
 *
 * Ejecuta el guion de aceptación contra la API real a través de `fetchApi`
 * (el servidor del admin inyecta la llamada autenticada como el propio
 * superadmin que pulsa el botón). Aquí no hay red ni tokens: testeable.
 * Todos los datos creados llevan «PRUEBA» y montos de $1–$2.
 */

export type RespuestaApi = { status: number; body: any };
export type FetchApi = (method: 'GET' | 'POST', path: string, body?: Record<string, unknown>) => Promise<RespuestaApi>;

export type PasoPrueba = {
  id: string;
  nombre: string;
  ok: boolean;
  http?: number;
  detalle: string;
};

export type DepsPrueba = {
  companyId: string;
  fecha: string;
  fetchApi: FetchApi;
  uuid: () => string;
  /** Efectivo que debería haber en caja hoy según las operaciones registradas. */
  efectivoContado: () => Promise<number>;
};

const cents = (v: unknown) => Math.round((Number(v) || 0) * 100);
const eqMoney = (a: unknown, b: number) => cents(a) === cents(b);
const fmt = (v: unknown) => `$${(Number(v) || 0).toFixed(2)}`;
const errorDe = (r: RespuestaApi) => String(r.body?.error || `HTTP ${r.status}`);

/** Solo empresas cuyo nombre dice PRUEBA pueden probarse desde el panel. */
export function esEmpresaPrueba(nombre: unknown): boolean {
  return /PRUEBA/i.test(String(nombre ?? ''));
}

/** Confirmación explícita: hay que escribir el nombre exacto de la empresa. */
export function confirmacionValida(nombreEmpresa: unknown, confirmacion: unknown): boolean {
  const nombre = String(nombreEmpresa ?? '').trim();
  return Boolean(nombre) && esEmpresaPrueba(nombre)
    && String(confirmacion ?? '').trim() === nombre;
}

type Asociacion = { id: string; nombre: string; pasillos?: Array<{ id: string; nombre: string }> };

export function buscarUbicacionPrueba(asociaciones: Asociacion[]) {
  const asociacion = asociaciones.find((a) => a.nombre === '9 de Octubre');
  const pasillo = asociacion?.pasillos?.find((p) => p.nombre === 'Pasaje 3');
  const pasilloAjeno = asociaciones
    .filter((a) => a.id !== asociacion?.id)
    .flatMap((a) => a.pasillos ?? [])[0];
  return { asociacion, pasillo, pasilloAjeno };
}

export function buscarProductoPrueba(productos: any[]) {
  return productos.find((p) => p?.codigo === 'PRUEBA-AGUA-500')
    ?? productos.find((p) => /PRUEBA/i.test(String(p?.nombre ?? '')));
}

const saldoDe = (deudores: any[], clienteId: string) =>
  Number(deudores.find((d) => d?.clienteId === clienteId)?.saldo) || 0;

export async function ejecutarPruebaRuta(deps: DepsPrueba): Promise<PasoPrueba[]> {
  const { companyId, fecha, fetchApi, uuid } = deps;
  const pasos: PasoPrueba[] = [];
  const paso = (id: string, nombre: string, ok: boolean, detalle: string, http?: number) => {
    pasos.push({ id, nombre, ok, detalle, http });
    return ok;
  };
  const post = (path: string, body: Record<string, unknown>) =>
    fetchApi('POST', path, { companyId, fecha, ...body });
  const item = (productoId: string, cantidad: number) =>
    [{ productoId, cantidad, precioUnitario: 1, tarifaIva: 0 }];

  // 1 · Bootstrap: catálogo, producto de prueba y saldo previo del cliente.
  const boot = await fetchApi('GET', `/api/ruta/bootstrap?companyId=${encodeURIComponent(companyId)}`);
  const asociaciones: Asociacion[] = boot.body?.ubicaciones?.asociaciones ?? [];
  const { asociacion, pasillo, pasilloAjeno } = buscarUbicacionPrueba(asociaciones);
  const producto = buscarProductoPrueba(boot.body?.productos ?? []);
  const clientePrevio = (boot.body?.clientes ?? []).find((c: any) => c?.nombre === 'Cliente PRUEBA Ruta');
  const saldoPrevio = clientePrevio ? Number(clientePrevio.saldo) || 0 : 0;
  const bootOk = boot.status === 200 && boot.body?.version === 1 && Boolean(asociacion && pasillo)
    && Boolean(producto) && Number(producto?.stock) >= 6 && eqMoney(producto?.precio, 1);
  paso('bootstrap', 'Bootstrap: catálogo, producto y saldo previo', bootOk,
    boot.status !== 200 ? errorDe(boot)
      : !asociacion || !pasillo
        ? `Catálogo sin 9 de Octubre/Pasaje 3 (${asociaciones.length} asociaciones). Carga la plantilla del Mayorista Textil en ContabFlow → Clientes → Ubicaciones y repite.`
        : !producto
          ? 'No existe el producto PRUEBA-AGUA-500 en la empresa.'
          : `version ${boot.body.version}, ${asociaciones.length} asociaciones, producto ${producto.codigo || producto.id} stock ${producto.stock} precio ${fmt(producto.precio)}, saldo previo del cliente ${fmt(saldoPrevio)}.`,
    boot.status);
  if (!bootOk) return pasos;
  const productoId = String(producto.id);

  // 2 · Alta de cliente con ubicación + rechazo de pasillo ajeno.
  let clienteId = clientePrevio ? String(clientePrevio.id) : '';
  let altaHttp: number | undefined;
  let altaDetalle = clienteId ? `Cliente reutilizado (${clienteId}).` : '';
  if (!clienteId) {
    const alta = await post('/api/ruta/clientes', {
      operacion_uuid: uuid(), nombre: 'Cliente PRUEBA Ruta',
      ubicacion: { asociacionId: asociacion!.id, pasilloId: pasillo!.id, bloque: null, local: '118', referencia: 'PRUEBA aceptación Fase 1' },
    });
    altaHttp = alta.status;
    clienteId = String(alta.body?.clienteId ?? '');
    altaDetalle = clienteId
      ? `Cliente creado (${clienteId}) en 9 de Octubre · Pasaje 3 · Local 118.`
      : `Alta rechazada: ${errorDe(alta)}`;
  }
  let rechazoOk = false;
  let rechazoDetalle = 'Sin pasillo ajeno en el catálogo para probar el rechazo.';
  if (pasilloAjeno) {
    const rechazo = await post('/api/ruta/clientes', {
      operacion_uuid: uuid(), nombre: 'Cliente PRUEBA Ruta (rechazo)',
      ubicacion: { asociacionId: asociacion!.id, pasilloId: pasilloAjeno.id, bloque: null, local: '118', referencia: 'PRUEBA rechazo' },
    });
    rechazoOk = rechazo.status === 400;
    rechazoDetalle = `Pasillo ajeno rechazado con HTTP ${rechazo.status}: ${errorDe(rechazo)}`;
  }
  if (!paso('cliente', 'Alta de cliente con ubicación y rechazo de pasillo ajeno',
    Boolean(clienteId) && rechazoOk, `${altaDetalle} ${rechazoDetalle}`, altaHttp)) return pasos;

  // 3 · Carga del día: 60 aguas.
  const carga = await post('/api/ruta/carga-dia', {
    operacion_uuid: uuid(), items: [{ productoId, cantidad: 60 }],
  });
  const cargaDia = await fetchApi('GET',
    `/api/ruta/carga-dia?companyId=${encodeURIComponent(companyId)}&fecha=${fecha}`);
  const cargado = Number((cargaDia.body?.items ?? []).find((i: any) => i?.productoId === productoId)?.cargado) || 0;
  paso('carga', 'Carga del día (60 aguas)', carga.status === 200 && cargado >= 60,
    carga.status === 200 ? `Carga registrada; cargado hoy acumulado: ${cargado}.` : errorDe(carga),
    carga.status);

  // 4 · Venta fiada parcial: 2 × $1, pagado $1 en efectivo.
  const ventaUuid = uuid();
  const ventaBody = {
    operacion_uuid: ventaUuid, cliente_id: clienteId, tipo: 'parcial', pagado: 1,
    metodo_pago: 'efectivo', items: item(productoId, 2),
    observaciones: 'PRUEBA aceptación Fase 1',
  };
  const venta = await post('/api/ruta/ventas', ventaBody);
  const facturaId = String(venta.body?.facturaId ?? '');
  const ventaOk = venta.status === 200 && Boolean(facturaId)
    && eqMoney(venta.body?.total, 2) && eqMoney(venta.body?.saldo, 1);
  paso('venta', 'Venta fiada parcial 2 × $1, pagado $1', ventaOk,
    ventaOk
      ? `Factura ${venta.body.numero ?? facturaId} (${facturaId}), total ${fmt(venta.body.total)}, saldo ${fmt(venta.body.saldo)}.`
      : errorDe(venta),
    venta.status);
  if (!ventaOk) return pasos;

  // 5 · Reintento con el mismo UUID: duplicado bloqueado.
  const reintento = await post('/api/ruta/ventas', ventaBody);
  paso('duplicada', 'Reintento mismo UUID bloqueado',
    reintento.status === 200 && reintento.body?.duplicada === true
      && String(reintento.body?.facturaId ?? '') === facturaId,
    reintento.body?.duplicada === true
      ? `duplicada: true, misma factura ${facturaId}; no se creó otra.`
      : `Respuesta inesperada: ${JSON.stringify(reintento.body).slice(0, 200)}`,
    reintento.status);

  // 6 · Deudores refleja +$1 y el abono en efectivo lo devuelve.
  const deudores1 = await fetchApi('GET', `/api/ruta/deudores?companyId=${encodeURIComponent(companyId)}`);
  const saldoTrasVenta = saldoDe(deudores1.body?.deudores ?? [], clienteId);
  const abono = await post('/api/ruta/abonos', {
    operacion_uuid: uuid(), factura_id: facturaId, monto: 1, metodo: 'efectivo',
  });
  const deudores2 = await fetchApi('GET', `/api/ruta/deudores?companyId=${encodeURIComponent(companyId)}`);
  const saldoTrasAbono = saldoDe(deudores2.body?.deudores ?? [], clienteId);
  paso('abono', 'Deudores y abono en efectivo',
    eqMoney(saldoTrasVenta, saldoPrevio + 1) && abono.status === 200
      && eqMoney(abono.body?.saldo, 0) && eqMoney(saldoTrasAbono, saldoPrevio),
    `Saldo cliente: previo ${fmt(saldoPrevio)} → tras venta ${fmt(saldoTrasVenta)} → tras abono ${fmt(saldoTrasAbono)} (factura en ${fmt(abono.body?.saldo)}).`,
    abono.status);

  // 7 · Transacción no-efectivo repetida: la segunda se rechaza.
  const numeroTx = `PRUEBA-${uuid().slice(0, 8).toUpperCase()}`;
  const ventaFiada = () => post('/api/ruta/ventas', {
    operacion_uuid: uuid(), cliente_id: clienteId, tipo: 'fiado',
    metodo_pago: 'transferencia', items: item(productoId, 1),
    observaciones: 'PRUEBA aceptación Fase 1 (transacción)',
  });
  const abonoTx = (factura: string) => post('/api/ruta/abonos', {
    operacion_uuid: uuid(), factura_id: factura, monto: 1, metodo: 'transferencia',
    banco: 'Banco PRUEBA', numero_transaccion: numeroTx,
  });
  const vB = await ventaFiada();
  const aB = vB.body?.facturaId ? await abonoTx(String(vB.body.facturaId)) : null;
  const vC = await ventaFiada();
  const aC = vC.body?.facturaId ? await abonoTx(String(vC.body.facturaId)) : null;
  paso('transaccion', 'N.º de transacción repetido rechazado',
    aB?.status === 200 && aC?.status === 409,
    `Abono transferencia ${numeroTx}: primero HTTP ${aB?.status ?? '—'}, repetido HTTP ${aC?.status ?? '—'}${aC ? `: ${errorDe(aC)}` : ''}. Saldo neto del cliente +$1 (segunda factura fiada).`,
    aC?.status);

  // 8 · Aislamiento: empresa inventada rechazada sin datos.
  const aislamiento = await fetchApi('GET',
    `/api/ruta/bootstrap?companyId=${encodeURIComponent(`prueba-aislamiento-${uuid()}`)}`);
  paso('aislamiento', 'Aislamiento entre empresas',
    aislamiento.status === 403 || aislamiento.status === 404,
    `Bootstrap de empresa ajena/inventada: HTTP ${aislamiento.status}: ${errorDe(aislamiento)}`,
    aislamiento.status);

  // 9 · Concurrencia: dos ventas fiadas simultáneas, UUID distintos.
  const [v1, v2] = await Promise.all([
    post('/api/ruta/ventas', {
      operacion_uuid: uuid(), cliente_id: clienteId, tipo: 'fiado',
      metodo_pago: 'efectivo', items: item(productoId, 1),
      observaciones: 'PRUEBA aceptación Fase 1 (concurrencia)',
    }),
    post('/api/ruta/ventas', {
      operacion_uuid: uuid(), cliente_id: clienteId, tipo: 'fiado',
      metodo_pago: 'efectivo', items: item(productoId, 1),
      observaciones: 'PRUEBA aceptación Fase 1 (concurrencia)',
    }),
  ]);
  const deudores3 = await fetchApi('GET', `/api/ruta/deudores?companyId=${encodeURIComponent(companyId)}`);
  const saldoFinal = saldoDe(deudores3.body?.deudores ?? [], clienteId);
  const saldoEsperado = saldoPrevio + 1 + 2; // factura C + concurrencia
  paso('concurrencia', 'Dos ventas simultáneas registradas una vez',
    v1.status === 200 && v2.status === 200
      && v1.body?.facturaId && v2.body?.facturaId && v1.body.facturaId !== v2.body.facturaId
      && eqMoney(saldoFinal, saldoEsperado),
    `Facturas ${v1.body?.numero ?? v1.body?.facturaId ?? '—'} y ${v2.body?.numero ?? v2.body?.facturaId ?? '—'}; saldo cliente ${fmt(saldoFinal)} (esperado ${fmt(saldoEsperado)}).`,
    v1.status);

  // 10 · Cierre al final, para incluir concurrencia: efectivo cuadrado.
  const contado = await deps.efectivoContado();
  const cierre = await post('/api/ruta/cierre', {
    operacion_uuid: uuid(), efectivo_contado: contado,
  });
  const c = cierre.body?.cierre ?? {};
  const botellas = (c.botellas ?? []).find((b: any) => b?.productoId === productoId);
  paso('cierre', 'Cierre del día cuadrado',
    cierre.status === 200 && eqMoney(c.efectivoEsperado, contado) && eqMoney(c.diferencia, 0),
    cierre.status === 200
      ? `Ventas ${fmt(c.ventas)}, abonos ${fmt(c.abonos)}, efectivo esperado ${fmt(c.efectivoEsperado)}, contado ${fmt(contado)}, diferencia ${fmt(c.diferencia)}; botellas cargadas ${botellas?.cargado ?? '—'}, vendidas ${botellas?.vendido ?? '—'}, restantes ${botellas?.restante ?? '—'}.`
      : errorDe(cierre),
    cierre.status);

  return pasos;
}
