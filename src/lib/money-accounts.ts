/**
 * Cuentas de dinero de la empresa (O-26): bancos, cajas y tarjetas de crédito, y para qué se usa cada una.
 *
 * Antes cada pantalla tomaba «la primera cuenta con banco en el nombre»: con dos bancos, todo salía de
 * uno, y una cooperativa no se reconocía. Ahora hay una sola regla, y esta: cuenta elegida en la
 * operación → cuenta asignada al uso → la primera del plan de cuentas por código.
 * Una empresa que no registre nada sigue igual que antes.
 */
import { accountType, normalizeText, usableAccounts, type AccountData } from '@/lib/sales-accounts-core';

export type TipoCuenta = 'banco' | 'caja' | 'tarjeta';
export const TIPOS_CUENTA: Record<TipoCuenta, string> = { banco: 'Banco', caja: 'Caja', tarjeta: 'Tarjeta de crédito' };

export const BANCOS_ECUADOR = [
  'Banco Pichincha', 'Banco Guayaquil', 'Banco del Pacífico', 'Banco Internacional', 'Produbanco', 'Banco Bolivariano', 'Banco del Austro',
  'Banco Solidario', 'Banco General Rumiñahui', 'Banco de Loja', 'Banco de Machala', 'Cooperativa JEP', 'Cooperativa 29 de Octubre', 'Cooperativa Oscus',
  'Cooperativa San Francisco', 'Cooperativa Ambato', 'Cooperativa Mushuc Runa',
];

/** `conectado`: ContabFlow elige esa cuenta sola. Los demás son una referencia hasta que tengan pantalla propia. */
export const USOS = [
  { id: 'proveedores', nombre: 'Pago a proveedores', donde: 'Cuentas por pagar', tipos: ['banco'], conectado: true },
  { id: 'compras', nombre: 'Compras de contado', donde: 'Compras pagadas por transferencia', tipos: ['banco'], conectado: true },
  { id: 'nomina', nombre: 'Sueldos y décimos', donde: 'Nómina', tipos: ['banco', 'caja'], conectado: true },
  { id: 'iess', nombre: 'Pago al IESS', donde: 'Nómina', tipos: ['banco', 'caja'], conectado: true },
  { id: 'sri', nombre: 'Impuestos del SRI', donde: 'Formularios 103 y 104, anticipo de renta', tipos: ['banco', 'caja'], conectado: true },
  { id: 'cobros', nombre: 'Cobros de clientes', donde: 'Cuentas por cobrar', tipos: ['banco'], conectado: true },
  { id: 'ventas', nombre: 'Ventas de contado', donde: 'Facturas y punto de venta', tipos: ['banco'], conectado: true },
  { id: 'efectivo', nombre: 'Cobros y pagos en efectivo', donde: 'Todas las pantallas, al elegir efectivo', tipos: ['caja'], conectado: true },
  { id: 'caja_chica', nombre: 'Reposición de caja chica', donde: 'Asiento manual', tipos: ['banco'], conectado: false },
  { id: 'prestamos', nombre: 'Préstamos', donde: 'Asiento manual', tipos: ['banco'], conectado: false },
  { id: 'pago_tarjeta', nombre: 'Pago de la tarjeta de crédito', donde: 'Asiento manual', tipos: ['banco'], conectado: false },
  { id: 'traspasos', nombre: 'Traspasos entre cuentas', donde: 'Asiento manual', tipos: ['banco', 'caja'], conectado: false },
  { id: 'socios', nombre: 'Aportes y retiros de socios', donde: 'Asiento manual', tipos: ['banco'], conectado: false },
  { id: 'anticipos', nombre: 'Anticipos a empleados y proveedores', donde: 'Asiento manual', tipos: ['banco', 'caja'], conectado: false },
] as const satisfies ReadonlyArray<{ id: string; nombre: string; donde: string; tipos: readonly TipoCuenta[]; conectado: boolean }>;

export type UsoId = (typeof USOS)[number]['id'];
export type MapaUsos = Partial<Record<UsoId, string>>;

export type CuentaDinero = {
  id: string;
  tipo: TipoCuenta;
  nombre: string;
  clase?: 'corriente' | 'ahorros' | null;
  numero?: string;
  accountId: string;
  activa: boolean;
  otrosUsos?: string[];
  saldoFecha?: string | null;
  saldoEstado?: number | null;
};

export type OpcionDinero = { id: string; code: string; name: string; tipo: TipoCuenta; etiqueta: string; registrada: boolean };

export const usoPermite = (uso: UsoId, tipo: TipoCuenta) =>
  (USOS.find((u) => u.id === uso)!.tipos as readonly TipoCuenta[]).includes(tipo);

/** «Banco Guayaquil corriente ····4821»: el número nunca se muestra completo en las listas. */
export function etiquetaCuenta(c: Pick<CuentaDinero, 'nombre' | 'clase' | 'numero'>) {
  return [c.nombre, c.clase ?? '', c.numero ? `····${c.numero.slice(-4)}` : ''].filter(Boolean).join(' ');
}

/**
 * Cuentas disponibles: las registradas activas y, además, las del plan de cuentas que por su nombre
 * son caja o banco y nadie registró. `id` es siempre el de la cuenta contable.
 */
export function opcionesDinero(plan: AccountData[], registradas: CuentaDinero[]): OpcionDinero[] {
  const porCuenta = new Map(registradas.map((r) => [r.accountId, r]));
  const out: OpcionDinero[] = [];
  for (const a of usableAccounts(plan)) {
    const base = { id: a.id, code: String(a.code ?? ''), name: String(a.name ?? '') };
    const reg = porCuenta.get(a.id);
    if (reg) {
      if (reg.activa) out.push({ ...base, tipo: reg.tipo, etiqueta: etiquetaCuenta(reg), registrada: true });
      continue;
    }
    if (accountType(a) !== 'ASSET') continue;
    const n = normalizeText(base.name);
    const tipo: TipoCuenta | null = n.includes('banco') ? 'banco' : n.includes('caja') || n.includes('efectivo') ? 'caja' : null;
    if (tipo) out.push({ ...base, tipo, etiqueta: base.name, registrada: false });
  }
  return out;
}

/** Tipos que admite una forma de pago. */
export function tiposDelMetodo(metodo: string): TipoCuenta[] {
  if (metodo === 'efectivo') return ['caja'];
  if (metodo === 'tarjeta_credito') return ['tarjeta', 'banco'];
  return ['banco'];
}

const primera = (opciones: OpcionDinero[], tipo: TipoCuenta) => {
  const lista = opciones.filter((o) => o.tipo === tipo);
  // La caja chica no recibe ventas ni cobros si hay otra caja.
  return (tipo === 'caja' ? lista.find((o) => !normalizeText(`${o.name} ${o.etiqueta}`).includes('chica')) : undefined) ?? lista[0] ?? null;
};

/** Cuenta sugerida para un uso y una forma de pago, o null si la empresa no tiene ninguna. */
export function cuentaSugerida(opciones: OpcionDinero[], usos: MapaUsos, uso: UsoId, metodo = 'transferencia'): OpcionDinero | null {
  const efectivo = metodo === 'efectivo';
  const usoReal: UsoId = efectivo ? 'efectivo' : uso;
  const asignada = opciones.find((o) => o.id === usos[usoReal] && usoPermite(usoReal, o.tipo));
  // Con tarjeta de crédito el haber va a la deuda de la tarjeta, si está registrada.
  const tarjeta = metodo === 'tarjeta_credito' ? primera(opciones, 'tarjeta') : null;
  if (tarjeta) return tarjeta;
  if (asignada) return asignada;
  return primera(opciones, efectivo ? 'caja' : 'banco') ?? (usoPermite(usoReal, 'caja') ? primera(opciones, 'caja') : null);
}

/** Opciones que se pueden elegir en la operación: las del método y, siempre, la sugerida del uso. */
export function opcionesPara(opciones: OpcionDinero[], usos: MapaUsos, uso: UsoId, metodo: string) {
  const tipos = tiposDelMetodo(metodo);
  const sugerida = cuentaSugerida(opciones, usos, uso, metodo);
  return opciones.filter((o) => tipos.includes(o.tipo) || o.id === sugerida?.id);
}

/** Cuenta final de la operación. `error` si la elegida no sirve o si no hay ninguna. */
export function resolverCuenta(
  opciones: OpcionDinero[],
  usos: MapaUsos,
  uso: UsoId,
  metodo: string,
  elegida?: string | null
): { cuenta: OpcionDinero } | { error: string } {
  if (elegida) {
    const cuenta = opcionesPara(opciones, usos, uso, metodo).find((o) => o.id === elegida);
    return cuenta ? { cuenta } : { error: 'La cuenta elegida no está activa o no corresponde a la forma de pago.' };
  }
  const cuenta = cuentaSugerida(opciones, usos, uso, metodo);
  return cuenta
    ? { cuenta }
    : { error: `No hay una cuenta de ${metodo === 'efectivo' ? 'caja' : 'banco'}. Regístrala en Bancos → Cuentas bancarias.` };
}

/** Siguiente código libre al lado de una cuenta hermana: 1.1.01.02 → 1.1.01.03; 1100 → 1101. */
export function siguienteCodigo(hermana: string, usados: Iterable<string>) {
  const set = new Set(usados);
  const m = /^(.*?)(\d+)$/.exec(hermana);
  const [prefijo, digitos] = m ? [m[1], m[2]] : [`${hermana}.`, '00'];
  let n = Number(digitos);
  let code = '';
  do code = `${prefijo}${String(++n).padStart(digitos.length, '0')}`;
  while (set.has(code));
  return code;
}

/** Cuentas del plan que se pueden enlazar: activos que no sean cobros, inventario ni impuestos; pasivos para la tarjeta. */
export function vinculable(a: AccountData, tipo: TipoCuenta) {
  const n = normalizeText(String(a.name ?? ''));
  if (tipo === 'tarjeta') return accountType(a) === 'LIABILITY' && !/proveedor|cuentas por pagar|iva|retencion|iess|sueldo|decimo|impuesto/.test(n);
  return accountType(a) === 'ASSET' && !/cobrar|cliente|inventario|mercaderia|\biva\b|tributari|deprecia|anticipo|retencion|equipo|edificio|vehiculo|muebles|maquinaria/.test(n);
}

const clean = (v: unknown) => String(v ?? '').trim();

/** Valida lo que llega del formulario. */
export function sanitizarCuenta(input: any): { cuenta: Omit<CuentaDinero, 'id' | 'accountId' | 'activa'>; usos: UsoId[] } | { error: string } {
  const tipo = clean(input?.tipo) as TipoCuenta;
  if (!Object.hasOwn(TIPOS_CUENTA, tipo)) return { error: 'Elige si es banco, caja o tarjeta de crédito.' };
  const nombre = clean(input?.nombre).replace(/\s+/g, ' ');
  if (nombre.length < 3 || nombre.length > 80) return { error: 'Escribe el nombre (de 3 a 80 letras).' };
  const numero = clean(input?.numero).replace(/[\s-]/g, '');
  if (tipo === 'banco' && !/^\d{6,20}$/.test(numero)) return { error: 'El número de cuenta debe tener entre 6 y 20 números.' };
  // De la tarjeta solo se piden y guardan los cuatro últimos.
  if (tipo === 'tarjeta' && !/^\d{4}$/.test(numero)) return { error: 'De la tarjeta escribe solo los 4 últimos números.' };
  const clase = tipo === 'banco' ? (clean(input?.clase) === 'ahorros' ? 'ahorros' : 'corriente') : null;
  const saldoFecha = clean(input?.saldoFecha);
  const conSaldo = clean(input?.saldoEstado) !== '';
  const saldoEstado = Math.round(Number(input?.saldoEstado) * 100) / 100;
  if (conSaldo && (!Number.isFinite(saldoEstado) || !/^\d{4}-\d{2}-\d{2}$/.test(saldoFecha))) return { error: 'Escribe el saldo y su fecha.' };
  const pedidos: string[] = Array.isArray(input?.usos) ? input.usos.map(clean) : [];
  const usos = USOS.filter((u) => pedidos.includes(u.id)).map((u) => u.id as UsoId);
  const malo = usos.find((u) => !usoPermite(u, tipo));
  if (malo) return { error: `«${USOS.find((u) => u.id === malo)!.nombre}» no se puede asignar a ${TIPOS_CUENTA[tipo].toLowerCase()}.` };
  const otrosUsos = [...new Set<string>((Array.isArray(input?.otrosUsos) ? input.otrosUsos : []).map((x: unknown) => clean(x).slice(0, 60)).filter(Boolean))].slice(0, 10);
  return {
    cuenta: { tipo, nombre, clase, numero: tipo === 'caja' ? '' : numero, otrosUsos, saldoFecha: conSaldo ? saldoFecha : null, saldoEstado: conSaldo ? saldoEstado : null },
    usos,
  };
}
