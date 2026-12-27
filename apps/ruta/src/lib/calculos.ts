import type { Asociacion, CargaItem, MetodoPago, Producto, TipoVenta } from './tipos';

/** Lógica pura de la PWA: montos en centavos para no arrastrar decimales. */

export const cents = (v: unknown) => Math.round((Number(v) || 0) * 100);
export const money = (c: number) => Math.round(c) / 100;
export const fmt = (v: number) =>
  `$${(Number(v) || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export type LineaVenta = { productoId: string; nombre: string; precio: number; cantidad: number };

export function totalVenta(lineas: LineaVenta[]): number {
  return money(lineas.reduce((s, l) => s + cents(l.precio) * Math.max(0, l.cantidad), 0));
}

export type ResumenVenta = {
  total: number;
  pagado: number;
  deuda: number;
  vuelto: number;
  error: string | null;
};

/**
 * Contado: paga todo (con vuelto si entrega más en efectivo).
 * Fiado: no paga nada y exige cliente identificado.
 * Parcial: paga una parte mayor que cero y menor que el total.
 */
export function resumenVenta(args: {
  lineas: LineaVenta[];
  tipo: TipoVenta;
  metodo: MetodoPago;
  clienteId: string | null;
  /** Lo que entrega el cliente en efectivo, o lo que paga en parcial. */
  entrega: number;
}): ResumenVenta {
  const total = totalVenta(args.lineas);
  const base = { total, pagado: 0, deuda: total, vuelto: 0, error: null as string | null };
  if (args.lineas.every((l) => l.cantidad <= 0) || total <= 0) {
    return { ...base, error: 'Agrega al menos un producto.' };
  }
  if (args.tipo !== 'contado' && !args.clienteId) {
    return { ...base, error: 'El fiado necesita un cliente identificado.' };
  }
  if (args.tipo === 'fiado') return base;
  if (args.tipo === 'contado') {
    if (args.metodo === 'efectivo') {
      const entrega = cents(args.entrega);
      if (entrega < cents(total)) {
        return { ...base, error: `Faltan ${fmt(money(cents(total) - entrega))}.` };
      }
      return { total, pagado: total, deuda: 0, vuelto: money(entrega - cents(total)), error: null };
    }
    return { total, pagado: total, deuda: 0, vuelto: 0, error: null };
  }
  // parcial
  const pagado = cents(args.entrega);
  if (pagado <= 0) return { ...base, error: 'En venta parcial debe pagar algo ahora.' };
  if (pagado >= cents(total)) {
    return { ...base, error: 'Si paga todo es venta de contado, no parcial.' };
  }
  return { total, pagado: money(pagado), deuda: money(cents(total) - pagado), vuelto: 0, error: null };
}

/** Abono: no puede pasar del saldo ni ser cero; transacción obligatoria salvo efectivo. */
export function validarAbono(args: {
  saldo: number;
  monto: number;
  metodo: MetodoPago;
  banco: string;
  numeroTransaccion: string;
}): string | null {
  if (cents(args.monto) <= 0) return 'El abono debe ser mayor que cero.';
  if (cents(args.monto) > cents(args.saldo)) {
    return `El abono no puede pasar del saldo ${fmt(args.saldo)}.`;
  }
  if (args.metodo !== 'efectivo') {
    if (!args.banco.trim()) return 'Escribe el banco o billetera.';
    if (!args.numeroTransaccion.trim()) return 'El número de transacción es obligatorio.';
  }
  return null;
}

/** Cascada asociación → pasillos del catálogo bootstrap (nunca inventar otro). */
export function pasillosDe(asociaciones: Asociacion[], asociacionId: string) {
  return asociaciones.find((a) => a.id === asociacionId)?.pasillos ?? [];
}

export function bloquesDe(asociaciones: Asociacion[], asociacionId: string, pasilloId: string): number {
  return pasillosDe(asociaciones, asociacionId).find((p) => p.id === pasilloId)?.bloques ?? 0;
}

/**
 * Pasaje 1 de 9 de Octubre aún no está numerado en el plano: al registrar un
 * cliente ahí se pide el número de placa. Se detecta por nombre del catálogo.
 */
export function pidePlaca(asociaciones: Asociacion[], asociacionId: string, pasilloId: string): boolean {
  const aso = asociaciones.find((a) => a.id === asociacionId);
  const pas = aso?.pasillos.find((p) => p.id === pasilloId);
  if (!aso || !pas) return false;
  const norm = (s: string) =>
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  return norm(aso.nombre) === '9 de octubre' && norm(pas.nombre) === 'pasaje 1';
}

export type ResumenHoy = {
  ventas: number;
  cobrado: number;
  gastos: number;
  efectivoEsperado: number;
  botellasVendidas: number;
  botellasRestantes: number;
};

/** Resumen local del día para la pestaña Hoy (el cierre oficial lo calcula el servidor). */
export function resumenHoy(args: {
  ventasTotal: number;
  cobradoEfectivo: number;
  cobradoOtro: number;
  gastosEfectivo: number;
  gastosTotal: number;
  cargado: number;
  vendido: number;
  consumoMerma: number;
}): ResumenHoy {
  return {
    ventas: money(cents(args.ventasTotal)),
    cobrado: money(cents(args.cobradoEfectivo) + cents(args.cobradoOtro)),
    gastos: money(cents(args.gastosTotal)),
    efectivoEsperado: money(cents(args.cobradoEfectivo) - cents(args.gastosEfectivo)),
    botellasVendidas: args.vendido,
    botellasRestantes: Math.max(0, args.cargado - args.vendido - args.consumoMerma),
  };
}

/**
 * Stock disponible para vender en la PWA (solo vista: ContabFlow sigue
 * mostrando el inventario completo). Si el producto está en la carga del
 * día, manda lo que queda de esa carga (cargado menos vendido/consumo);
 * si no está cargado, manda el stock de inventario que trae el bootstrap.
 */
export function stockDisponible(producto: Producto, cargaDia: CargaItem[] = []): number {
  const carga = cargaDia.find((i) => i.productoId === producto.id);
  if (carga) return Math.max(0, carga.restante);
  return Math.max(0, Number(producto.stock) || 0);
}

/**
 * Lista de productos de la PWA sin la lista gigantesca de stock 0: por
 * defecto solo aparecen los que tienen stock disponible. El interruptor
 * «Mostrar sin stock» los vuelve a mostrar. Un producto ya elegido en la
 * venta en curso nunca desaparece, aunque su disponible llegue a 0.
 */
export function productosVisibles(
  productos: Producto[],
  args: {
    mostrarSinStock: boolean;
    cargaDia?: CargaItem[];
    cantidades?: Record<string, number>;
  },
): Producto[] {
  if (args.mostrarSinStock) return productos;
  return productos.filter(
    (p) => stockDisponible(p, args.cargaDia) > 0 || (args.cantidades?.[p.id] ?? 0) > 0,
  );
}

export function contarSinStock(productos: Producto[], cargaDia: CargaItem[] = []): number {
  return productos.filter((p) => stockDisponible(p, cargaDia) <= 0).length;
}
