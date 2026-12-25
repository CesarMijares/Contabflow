/** Panel visual de la API de Ruta Mayorista: tipos y reglas puras (testeables). */

export type RutaOperacion = {
  id: string; companyId: string; companyName: string; tipo: string; estado: string;
  fecha: string; email: string; monto: number; intentosDuplicados: number;
  error: string; detalle: Record<string, any>; resultado: Record<string, any>;
  createdAt: string | null;
};
export type RutaCarga = {
  id: string; companyId: string; fecha: string; email: string;
  items: Array<{ productoId: string; nombre: string; cargado: number; vendido: number; consumo: number; merma: number; restante: number }>;
};
export type RutaCierre = {
  id: string; companyId: string; fecha: string; email: string; ventas: number;
  abonos: number; gastos: number; efectivoEsperado: number;
  efectivoContado: number | null; diferencia: number | null; operaciones: number;
};

export const RUTA_ENDPOINTS = [
  'GET /api/ruta/bootstrap', 'GET /api/ruta/deudores', 'GET /api/ruta/carga-dia',
  'POST /api/ruta/carga-dia', 'POST /api/ruta/ventas', 'POST /api/ruta/abonos',
  'POST /api/ruta/clientes', 'POST /api/ruta/gastos', 'POST /api/ruta/consumo-merma',
  'POST /api/ruta/traspasos', 'POST /api/ruta/cierre',
] as const;

export function filtrarOperaciones(ops: RutaOperacion[], filtro: string, q = ''): RutaOperacion[] {
  const texto = q.trim().toLowerCase();
  return ops.filter((op) => {
    if (filtro === 'venta' && op.tipo !== 'venta') return false;
    if (filtro === 'abono' && op.tipo !== 'abono') return false;
    if (filtro === 'pendiente' && op.estado !== 'procesando' && op.estado !== 'error') return false;
    if (filtro === 'duplicada' && !(op.intentosDuplicados > 0)) return false;
    if (!texto) return true;
    return JSON.stringify([op.id, op.companyName, op.email, op.tipo, op.estado, op.error, op.detalle, op.resultado])
      .toLowerCase().includes(texto);
  });
}

export function kpisRuta(ops: RutaOperacion[], hoy: string) {
  const deHoy = ops.filter((o) => o.fecha === hoy && o.estado === 'registrada');
  const suma = (tipo: string) => Math.round(deHoy.filter((o) => o.tipo === tipo)
    .reduce((s, o) => s + (Number(o.monto) || 0), 0) * 100) / 100;
  return {
    ventasHoy: deHoy.filter((o) => o.tipo === 'venta').length,
    montoVentasHoy: suma('venta'),
    cobrosHoy: suma('abono'),
    pendientes: ops.filter((o) => o.estado === 'procesando').length,
    errores: ops.filter((o) => o.estado === 'error').length,
    duplicadosBloqueados: ops.reduce((s, o) => s + (o.intentosDuplicados || 0), 0),
  };
}

export function etiquetaTipo(tipo: string): string {
  return ({
    venta: 'Venta', abono: 'Abono', gasto: 'Gasto', consumo: 'Consumo', merma: 'Merma',
    cierre: 'Cierre', traspaso: 'Traspaso', cliente: 'Cliente nuevo', carga: 'Carga del día',
  } as Record<string, string>)[tipo] ?? tipo;
}
