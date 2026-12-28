import type { Asociacion, CargaItem, Cliente, Deudor } from './tipos';

/**
 * Experiencia de recorrido aprobada por César (2026-12-27): Johanna recorre
 * el mayorista vendiendo o dejando fiado y después da la segunda vuelta
 * cobrando. Vender en 3 toques (local → producto → Cobrado/Fiado), cliente
 * de paso en 2 (producto → Cobrado) y cobrar en 1 (Cobró). Nada de lista
 * gigante con scroll: solo los locales del pasillo donde está parada.
 * Lógica pura para probarla sin pantalla.
 */

export type PosicionRecorrido = { asociacionId: string; pasilloId: string };

/** Posición recordada en el teléfono: se valida contra el catálogo real. */
export function parsePosicionRecorrido(
  crudo: unknown,
  asociaciones: Asociacion[],
): PosicionRecorrido | null {
  if (!crudo || typeof crudo !== 'object') return null;
  const p = crudo as Record<string, unknown>;
  const asociacionId = String(p.asociacionId ?? '');
  const pasilloId = String(p.pasilloId ?? '');
  const aso = asociaciones.find((a) => a.id === asociacionId);
  if (!aso || !aso.pasillos.some((pas) => pas.id === pasilloId)) return null;
  return { asociacionId, pasilloId };
}

/** Primera posición útil: la recordada o el primer pasillo del catálogo. */
export function posicionInicial(
  recordada: PosicionRecorrido | null,
  asociaciones: Asociacion[],
): PosicionRecorrido {
  if (recordada) return recordada;
  const aso = asociaciones.find((a) => a.pasillos.length > 0) ?? asociaciones[0];
  return { asociacionId: aso?.id ?? '', pasilloId: aso?.pasillos[0]?.id ?? '' };
}

/**
 * Solo los locales del pasillo donde está, en el orden de recorrido que ya
 * trae el bootstrap (compararRecorrido en servidor). Los saltados y ya
 * atendidos hoy salen de la vuelta sin borrarse de la lista completa.
 */
export function clientesDelPasillo(
  clientes: Cliente[],
  posicion: PosicionRecorrido,
  fueraDeVuelta: ReadonlySet<string> = new Set(),
): Cliente[] {
  return clientes.filter(
    (c) =>
      c.ubicacion?.asociacionId === posicion.asociacionId &&
      c.ubicacion?.pasilloId === posicion.pasilloId &&
      !fueraDeVuelta.has(c.id),
  );
}

/** El siguiente local de la vuelta es el primero que queda en el pasillo. */
export function siguienteCliente(
  clientes: Cliente[],
  posicion: PosicionRecorrido,
  fueraDeVuelta: ReadonlySet<string> = new Set(),
): Cliente | null {
  return clientesDelPasillo(clientes, posicion, fueraDeVuelta)[0] ?? null;
}

/**
 * Segunda vuelta de cobro: primero los deudores del pasillo donde está
 * (en orden de recorrido del bootstrap), después el resto del mercado.
 * Los saltados hoy no vuelven a salir hasta reactivarlos.
 */
export function ordenarCobros(
  deudores: Deudor[],
  posicion: PosicionRecorrido,
  saltados: ReadonlySet<string> = new Set(),
): { ordenados: Deudor[]; quedanEnPasillo: number } {
  const activos = deudores.filter((d) => d.saldo > 0 && !saltados.has(d.clienteId));
  const enPasillo = activos.filter(
    (d) =>
      d.ubicacion?.asociacionId === posicion.asociacionId &&
      d.ubicacion?.pasilloId === posicion.pasilloId,
  );
  const resto = activos.filter((d) => !enPasillo.includes(d));
  return { ordenados: [...enPasillo, ...resto], quedanEnPasillo: enPasillo.length };
}

/** Franja corta «Llevo: …»: lo que queda de la carga, nunca negativo. */
export function franjaLlevo(items: CargaItem[], maximo = 4): Array<{ nombre: string; restante: number }> {
  return items
    .map((i) => ({ nombre: i.nombre, restante: Math.max(0, i.restante) }))
    .filter((i) => i.restante > 0)
    .slice(0, maximo);
}

export type ItemVentaRapida = { productoId: string; nombre: string; cantidad: number };

/** Repetir última venta: mismas cantidades, listas para el local de al lado. */
export function cantidadesRepetidas(items: ItemVentaRapida[]): Record<string, number> {
  const cantidades: Record<string, number> = {};
  for (const item of items) {
    if (item.cantidad > 0) cantidades[item.productoId] = (cantidades[item.productoId] ?? 0) + item.cantidad;
  }
  return cantidades;
}

/**
 * Deshacer seguro: si la operación sigue en la cola del teléfono se retira
 * de la cola (nunca llegó a ContabFlow); si ya sincronizó, se pide el
 * reverso al servidor con un UUID nuevo. Nunca borrar a ciegas.
 */
export function decisionDeshacer(enCola: boolean): 'retirar-de-cola' | 'reverso-servidor' {
  return enCola ? 'retirar-de-cola' : 'reverso-servidor';
}

/** Conteo de toques del proceso aprobado, para guardarlo en pruebas. */
export const TOQUES = {
  ventaLocal: ['local', 'producto', 'cobrado-o-fiado'],
  clienteDePaso: ['producto', 'cobrado'],
  cobro: ['cobro'],
} as const;
