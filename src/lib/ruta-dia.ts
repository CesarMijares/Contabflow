/** Resumen conciliado del día de ruta (puro, sin Firebase). */
import { cents, clean, efectivoEsperadoRuta, money, roundMoney } from './ruta';

export type ItemResumenDia = {
  productoId: string; nombre: string; inicial: number; cargado: number;
  vendido: number; consumo: number; merma: number;
  finalEsperado: number; finalContado: number | null; diferenciaUnidades: number | null;
};
export type DeudorResumen = { clienteNombre: string; saldo: number; ubicacionTexto?: string };

export function resumenDiaRuta(args: {
  fecha: string;
  carga: Array<{ productoId: string; nombre: string; cargado: number; vendido: number; consumo: number; merma: number; traspasoNeto?: number; restante: number }>;
  inicial?: Record<string, number> | null;
  ops: Array<Record<string, any>>;
  deudores: DeudorResumen[];
  conteoFinal?: Record<string, number> | null;
  efectivoContado?: number | null;
}) {
  const ops = args.ops.filter((o) => o?.estado !== 'error');
  const suma = (tipo: string, campo: string) => money(ops.filter((o) => o.tipo === tipo)
    .reduce((s, o) => s + cents(o.resultado?.[campo] ?? o.detalle?.[campo] ?? o.monto), 0));
  const ventasTotal = roundMoney(suma('venta', 'total') - suma('anulacion', 'total'));
  const cobradoVentas = roundMoney(suma('venta', 'pagado') - suma('anulacion', 'pagado'));
  const fiadoNuevo = roundMoney(suma('venta', 'saldo') - suma('anulacion', 'saldo'));
  const consumidorFinal = money(ops.filter((o) => o.tipo === 'venta' && clean(o.detalle?.tipo, 20) === 'contado')
    .reduce((s, o) => s + cents(o.resultado?.total ?? o.monto), 0)
    - ops.filter((o) => o.tipo === 'anulacion' && clean(o.detalle?.tipo, 20) === 'contado')
      .reduce((s, o) => s + cents(o.resultado?.total ?? o.detalle?.total), 0));
  const cobrosFiado = suma('abono', 'monto');
  const gastos = suma('gasto', 'monto');
  const efectivoEsperado = efectivoEsperadoRuta(ops);
  const efectivoContado = args.efectivoContado === null || args.efectivoContado === undefined
    ? null : roundMoney(args.efectivoContado);
  const diferenciaDinero = efectivoContado === null ? null : roundMoney(efectivoContado - efectivoEsperado);
  const items: ItemResumenDia[] = args.carga.map((i) => {
    const inicial = Number(args.inicial?.[i.productoId] ?? i.cargado) || 0;
    const finalEsperado = Math.max(0, inicial + (i.traspasoNeto || 0) - i.vendido - i.consumo - i.merma
      + Math.max(0, i.cargado - inicial));
    const finalContado = args.conteoFinal && i.productoId in args.conteoFinal
      ? Math.max(0, Number(args.conteoFinal[i.productoId]) || 0) : null;
    return {
      productoId: i.productoId, nombre: i.nombre, inicial, cargado: i.cargado,
      vendido: i.vendido, consumo: i.consumo, merma: i.merma,
      finalEsperado, finalContado,
      diferenciaUnidades: finalContado === null ? null : finalContado - finalEsperado,
    };
  });
  const total = (f: (i: ItemResumenDia) => number) => items.reduce((s, i) => s + f(i), 0);
  const porCobrar = money(args.deudores.reduce((s, d) => s + cents(d.saldo), 0));
  return {
    fecha: args.fecha, items,
    inventarioInicial: total((i) => i.inicial),
    inventarioFinalEsperado: total((i) => i.finalEsperado),
    inventarioFinalContado: items.some((i) => i.finalContado !== null)
      ? total((i) => i.finalContado ?? 0) : null,
    unidadesVendidas: total((i) => i.vendido),
    consumo: total((i) => i.consumo), merma: total((i) => i.merma),
    ventasTotal, consumidorFinal, fiadoNuevo, cobradoVentas, cobrosFiado, gastos,
    porCobrar, efectivoEsperado, efectivoContado, diferenciaDinero,
    estadoDinero: diferenciaDinero === null ? 'sin_contar'
      : diferenciaDinero === 0 ? 'cero' : diferenciaDinero < 0 ? 'falta' : 'sobra',
    deudores: args.deudores.map((d) => ({
      clienteNombre: d.clienteNombre, saldo: roundMoney(d.saldo),
      ubicacionTexto: d.ubicacionTexto ?? '',
    })).sort((a, b) => b.saldo - a.saldo),
  };
}
export type ResumenDiaRuta = ReturnType<typeof resumenDiaRuta>;
