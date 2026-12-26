import type { FetchApi } from './ruta-probador';

/**
 * Sembrador de la empresa demo de restaurante para la reunión de enero 2027.
 *
 * Lógica pura y testeable: qué se siembra (menú con fotos, clientes de locales, deudas) y
 * cómo se ejecuta contra la API real de ruta a través de `fetchApi` (el
 * servidor del admin inyecta la llamada autenticada como el propio
 * superadmin, igual que el probador). La creación de la empresa y de los
 * documentos base vive en la ruta del servidor, acotada a la empresa exacta
 * «Restaurante — DEMO».
 *
 * Idempotencia: productos y clientes con ID determinista y ventas con UUID
 * fijo de siembra; repetir no duplica ni infla deudas (la API devuelve
 * `duplicada: true`). La carga del día usa un UUID derivado de la fecha,
 * para poder sembrarla el mismo día de la reunión.
 *
 * Reinicio (antes de la reunión): la ruta del servidor borra solo las
 * operaciones/facturas de siembra de la empresa DEMO y restaura el stock
 * inicial; luego se vuelve a sembrar con los mismos UUID. Las ventas de
 * ensayo hechas a mano en la demo no se borran: quedan en el historial.
 */

export const DEMO_NOMBRE = 'Restaurante — DEMO';
export const DEMO_CATEGORIA_ID = 'demo-menu';
export const DEMO_CATEGORIA_NOMBRE = 'Menú demo';

/** Confirmación explícita: hay que escribir el nombre exacto de la demo. */
export function confirmacionDemoValida(confirmacion: unknown): boolean {
  return String(confirmacion ?? '').trim() === DEMO_NOMBRE;
}

/** Solo la empresa demo exacta puede sembrarse/reiniciarse desde el panel. */
export function esEmpresaDemo(nombre: unknown): boolean {
  return String(nombre ?? '').trim() === DEMO_NOMBRE;
}

export type ProductoDemo = {
  id: string; codigo: string; nombre: string;
  precio: number; stock: number; tarifaIva: number;
};

/**
 * Fotos de los platos sembrados: generadas con el modelo de imagen de Muse
 * el 2026-12-26; viven como data URL en ruta-demo-fotos.ts (solo servidor)
 * y el sembrador las guarda en ContabFlow, sin enlaces que expiren.
 */

/**
 * Menú de ejemplo para Ecuador, precios con IVA incluido (así los trata la
 * venta de ruta: la base se deriva del precio). Comida preparada y bebidas
 * al 15 % general; no se inventa un tratamiento tributario nuevo.
 */
export const MENU_DEMO: ProductoDemo[] = [
  { id: 'demo-almuerzo-ejecutivo', codigo: 'DEMO-ALMUERZO', nombre: 'Almuerzo ejecutivo', precio: 3.5, stock: 40, tarifaIva: 15 },
  { id: 'demo-seco-pollo', codigo: 'DEMO-SECO-POLLO', nombre: 'Seco de pollo', precio: 4.5, stock: 25, tarifaIva: 15 },
  { id: 'demo-encebollado', codigo: 'DEMO-ENCEBOLLADO', nombre: 'Encebollado', precio: 4.0, stock: 20, tarifaIva: 15 },
  { id: 'demo-caldo-gallina', codigo: 'DEMO-CALDO', nombre: 'Caldo de gallina', precio: 3.75, stock: 20, tarifaIva: 15 },
  { id: 'demo-chaulafan', codigo: 'DEMO-CHAULAFAN', nombre: 'Chaulafán', precio: 4.25, stock: 20, tarifaIva: 15 },
  { id: 'demo-jugo-natural', codigo: 'DEMO-JUGO', nombre: 'Jugo natural', precio: 1.5, stock: 40, tarifaIva: 15 },
  { id: 'demo-gaseosa', codigo: 'DEMO-GASEOSA', nombre: 'Gaseosa', precio: 1.0, stock: 48, tarifaIva: 15 },
  { id: 'demo-cafe', codigo: 'DEMO-CAFE', nombre: 'Café', precio: 1.25, stock: 30, tarifaIva: 15 },
];

/**
 * Catálogo de ubicaciones de la demo (decisión de César, 2026-12-26): queda
 * el **Salón** del restaurante y se quita la Terraza; las asociaciones y
 * pasillos son los mismos de Johanna (Mercado Mayorista Textil corregido:
 * 22 de Enero Pasaje 1–3 sin Las Rosas, 9 de Octubre Pasaje 1–6, Las Rosas
 * en Unidad Nacional), porque el fiado se deja en los locales igual que en
 * la ruta. Sin número de mesa: se atiende en el salón y se fía al local.
 * Copia de plantillaMayoristaTextil (src/lib/ubicaciones.ts) con los mismos
 * ids mta-*; el admin no importa código del monolito.
 */
const MAYORISTA_TEXTIL: Array<[string, number, string[]]> = [
  ['Juan Montalvo', 0, ['Capulíes', 'Las Uvas', 'Los Duraznos', 'Las Moras', 'Las Claudias', 'Las Frutillas', 'Las Manzanas', 'Las Peras']],
  ['Unidad Nacional', 0, ['Las Gardenias', 'Los Claveles', 'Las Margaritas', 'Los Girasoles', 'Las Rosas']],
  ['9 de Octubre', 0, ['Pasaje 1', 'Pasaje 2', 'Pasaje 3', 'Pasaje 4', 'Pasaje 5', 'Pasaje 6']],
  ['La Merced', 0, ['Ventas varias', 'Comidas']],
  ['22 de Enero', 0, ['Pasaje 1', 'Pasaje 2', 'Pasaje 3']],
  ['Pueblos Unidos', 3, ['Ambato', 'Pelileo', 'Baños', 'Patate', 'Píllaro', 'Quero', 'Mocha', 'Quisapincha']],
  ['6 de Junio', 0, ['Pasaje Azul', 'Paraíso del Jeans', 'Los Nardos', 'Los Nogales', 'Las Palmas']],
  ['15 de Agosto', 0, ['Los Pinos']],
];

export const CATALOGO_DEMO = [
  {
    id: 'demo-salon', nombre: 'Salón',
    pasillos: [
      { id: 'demo-salon-ventana', nombre: 'Fila ventana', bloques: 0 },
      { id: 'demo-salon-centro', nombre: 'Fila centro', bloques: 0 },
      { id: 'demo-salon-fondo', nombre: 'Fila fondo', bloques: 0 },
    ],
  },
  ...MAYORISTA_TEXTIL.map(([nombre, bloques, pasillos], i) => ({
    id: `mta-${i + 1}`,
    nombre,
    pasillos: pasillos.map((nombrePasillo, j) => ({
      id: `mta-${i + 1}-${j + 1}`,
      nombre: nombrePasillo,
      bloques: nombrePasillo === 'Quisapincha' ? 2 : bloques,
    })),
  })),
];

/** Mesas de la siembra anterior: el reinicio/siembra las limpia (solo DEMO). */
export const IDS_MESAS_VIEJAS = ['demo-mesa-1', 'demo-mesa-2', 'demo-mesa-3', 'demo-mesa-4', 'demo-mesa-5', 'demo-mesa-6'];

/**
 * Una mesa vieja solo se borra si ninguna de sus facturas conserva saldo.
 * La ruta consulta facturas por un solo campo (`clienteId`) y este filtro
 * va en memoria: `clienteId ==` + `saldoRuta >` exigiría un índice
 * compuesto de Firestore que no existe (FAILED_PRECONDITION en producción).
 */
export function mesaViejaSinSaldo(facturas: { saldoRuta?: unknown }[]): boolean {
  return !facturas.some((f) => Number(f.saldoRuta ?? 0) > 0);
}

export type ClienteDemo = {
  id: string; nombre: string;
  ubicacion: { asociacionId: string; pasilloId: string; bloque: null; local: string; referencia: string };
};

const ubi = (asociacionId: string, pasilloId: string, local: string): ClienteDemo['ubicacion'] => ({
  asociacionId, pasilloId, bloque: null, local, referencia: 'DEMO restaurante',
});

export const CLIENTES_DEMO: ClienteDemo[] = [
  // Clientes ficticios de locales del mercado: el fiado se cobra ahí, en
  // orden de recorrido (asociación → pasillo → local), igual que Johanna.
  { id: 'demo-cliente-pedro', nombre: 'Don Pedro (cliente demo)', ubicacion: ubi('mta-3', 'mta-3-3', '118') },
  { id: 'demo-cliente-maria', nombre: 'Doña María (cliente demo)', ubicacion: ubi('mta-2', 'mta-2-5', '42') },
  { id: 'demo-cliente-luis', nombre: 'Don Luis (cliente demo)', ubicacion: ubi('mta-5', 'mta-5-2', '17') },
  { id: 'demo-cliente-carmen', nombre: 'Doña Carmen (cliente demo)', ubicacion: ubi('mta-1', 'mta-1-1', '9') },
];

export type VentaDemo = {
  uuid: string; clienteId: string; tipo: 'fiado' | 'parcial'; pagado?: number;
  items: Array<{ productoId: string; cantidad: number }>;
  /** Saldo que debe quedar tras la venta, para verificar la siembra. */
  saldoEsperado: number;
};

/** Ventas fiado/parciales de siembra: deudores vivos en Cobrar y en el mapa. */
export const VENTAS_DEMO: VentaDemo[] = [
  {
    uuid: 'de000001-0000-4000-8000-000000000001', clienteId: 'demo-cliente-carmen', tipo: 'parcial', pagado: 5,
    items: [{ productoId: 'demo-seco-pollo', cantidad: 2 }, { productoId: 'demo-gaseosa', cantidad: 2 }],
    saldoEsperado: 6, // 2×4,50 + 2×1,00 = 11,00 − 5,00
  },
  {
    uuid: 'de000002-0000-4000-8000-000000000002', clienteId: 'demo-cliente-pedro', tipo: 'fiado',
    items: [{ productoId: 'demo-encebollado', cantidad: 1 }, { productoId: 'demo-jugo-natural', cantidad: 1 }],
    saldoEsperado: 5.5, // 4,00 + 1,50
  },
  {
    uuid: 'de000003-0000-4000-8000-000000000003', clienteId: 'demo-cliente-luis', tipo: 'fiado',
    items: [{ productoId: 'demo-almuerzo-ejecutivo', cantidad: 3 }, { productoId: 'demo-cafe', cantidad: 3 }],
    saldoEsperado: 14.25, // 3×3,50 + 3×1,25
  },
  {
    uuid: 'de000004-0000-4000-8000-000000000004', clienteId: 'demo-cliente-maria', tipo: 'parcial', pagado: 2,
    items: [{ productoId: 'demo-caldo-gallina', cantidad: 1 }, { productoId: 'demo-gaseosa', cantidad: 1 }],
    saldoEsperado: 2.75, // 3,75 + 1,00 = 4,75 − 2,00
  },
];

/** UUID de siembra de las ventas: lo que el reinicio puede borrar, nada más. */
export const UUIDS_SIEMBRA = VENTAS_DEMO.map((v) => v.uuid);

/** Deuda total sembrada: $28,50 repartidos en 4 deudores. */
export const DEUDA_DEMO_TOTAL = VENTAS_DEMO.reduce((s, v) => s + v.saldoEsperado, 0);

/** Stock que la siembra descuenta por producto (para restaurar al reiniciar). */
export function stockDescontadoSiembra(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of VENTAS_DEMO) {
    for (const i of v.items) out[i.productoId] = (out[i.productoId] ?? 0) + i.cantidad;
  }
  return out;
}

/** UUID determinista con formato válido a partir de una clave (p. ej. la fecha). */
export function uuidDesdeClave(clave: string): string {
  // Hash determinista sin node:crypto: este módulo también lo importa el
  // formulario cliente del panel (nombre y tipos de la demo).
  let h1 = 0xdeadbeef; let h2 = 0x41c6ce57;
  const texto = `ruta-demo:${clave}`;
  for (let i = 0; i < texto.length; i += 1) {
    const ch = texto.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  let hex = '';
  let a = h1 >>> 0; let b = h2 >>> 0;
  while (hex.length < 32) {
    a = Math.imul(a ^ (a >>> 15), 2246822507) >>> 0;
    b = Math.imul(b ^ (b >>> 13), 3266489909) >>> 0;
    hex += ((a ^ b) >>> 0).toString(16).padStart(8, '0');
  }
  const h = hex.slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Carga del día de siembra: un UUID por fecha, repetible sin duplicar. */
export const uuidCargaDemo = (fecha: string) => uuidDesdeClave(`carga:${fecha}`);

export type PasoSiembra = { id: string; nombre: string; ok: boolean; http?: number; detalle: string };

const cents = (v: unknown) => Math.round((Number(v) || 0) * 100);
const fmt = (v: unknown) => `$${(Number(v) || 0).toFixed(2)}`;
const errorDe = (r: { status: number; body: any }) => String(r.body?.error || `HTTP ${r.status}`);

/**
 * Siembra por la misma lógica de la API Ruta: carga del día con el menú y
 * las ventas fiado/parciales con UUID fijo. Repetir devuelve `duplicada`
 * y no infla deudas ni stock vendido.
 */
export async function sembrarVentasDemo(deps: {
  companyId: string; fecha: string; fetchApi: FetchApi;
}): Promise<PasoSiembra[]> {
  const { companyId, fecha, fetchApi } = deps;
  const pasos: PasoSiembra[] = [];
  const post = (path: string, body: Record<string, unknown>) =>
    fetchApi('POST', path, { companyId, fecha, ...body });

  const carga = await post('/api/ruta/carga-dia', {
    operacion_uuid: uuidCargaDemo(fecha),
    items: MENU_DEMO.map((p) => ({ productoId: p.id, cantidad: p.stock })),
  });
  pasos.push({
    id: 'carga', nombre: 'Carga del día con el menú demo',
    ok: carga.status === 200, http: carga.status,
    detalle: carga.status === 200
      ? `Carga de ${fecha} registrada${carga.body?.duplicada ? ' (ya existía: no se duplicó)' : ''}: ${MENU_DEMO.length} productos.`
      : errorDe(carga),
  });
  if (carga.status !== 200) return pasos;

  for (const venta of VENTAS_DEMO) {
    const cliente = CLIENTES_DEMO.find((c) => c.id === venta.clienteId);
    const r = await post('/api/ruta/ventas', {
      operacion_uuid: venta.uuid, cliente_id: venta.clienteId, tipo: venta.tipo,
      ...(venta.tipo === 'parcial' ? { pagado: venta.pagado } : {}),
      metodo_pago: 'efectivo', items: venta.items,
      observaciones: 'DEMO restaurante · siembra enero 2027',
    });
    const ok = r.status === 200 && cents(r.body?.saldo) === cents(venta.saldoEsperado);
    pasos.push({
      id: `venta-${venta.clienteId}`,
      nombre: `Deuda de ${cliente?.nombre ?? venta.clienteId}`,
      ok, http: r.status,
      detalle: r.status === 200
        ? `Saldo ${fmt(r.body?.saldo)} (esperado ${fmt(venta.saldoEsperado)})${r.body?.duplicada ? ' · ya sembrada, no se duplicó' : ''}.`
        : errorDe(r),
    });
  }

  const deudores = await fetchApi('GET', `/api/ruta/deudores?companyId=${encodeURIComponent(companyId)}`);
  const lista: any[] = deudores.body?.deudores ?? [];
  const sembrados = lista.filter((d) => CLIENTES_DEMO.some((c) => c.id === d?.clienteId));
  const total = sembrados.reduce((s, d) => s + (Number(d.saldo) || 0), 0);
  pasos.push({
    id: 'deudores', nombre: 'Deudores visibles en Cobrar y el mapa',
    ok: deudores.status === 200 && sembrados.length >= VENTAS_DEMO.length
      && cents(total) >= cents(DEUDA_DEMO_TOTAL),
    http: deudores.status,
    detalle: deudores.status === 200
      ? `${sembrados.length} deudor(es) demo por ${fmt(total)} (siembra: ${VENTAS_DEMO.length} por ${fmt(DEUDA_DEMO_TOTAL)}; puede haber más si ensayaste ventas).`
      : errorDe(deudores),
  });
  return pasos;
}
