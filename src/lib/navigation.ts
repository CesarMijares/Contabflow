/**
 * Menú de la aplicación, ordenado por el trabajo diario (diseño aprobado el 22-dic-2026).
 * Lo usan el menú lateral y el buscador (Ctrl + K). `busca` son otras palabras con las que alguien
 * buscaría la pantalla, incluidos los nombres que tenía en el menú anterior.
 */
export type NavItem = { href: string; label: string; busca?: string };
export type NavGroupId = 'inicio' | 'ventas' | 'compras' | 'inventario' | 'bancos' | 'nomina' | 'impuestos' | 'contabilidad' | 'configuracion' | 'ayuda';
export type NavGroup = { id: NavGroupId; label: string; items: NavItem[] };

export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'inicio',
    label: 'Inicio',
    items: [
      { href: '/dashboard', label: 'Resumen', busca: 'inicio panel' },
      { href: '/estudio', label: 'Mi estudio', busca: 'clientes contador empresas' },
    ],
  },
  {
    id: 'ventas',
    label: 'Ventas',
    items: [
      { href: '/facturacion', label: 'Facturas', busca: 'fact electrónica emitir vender' },
      { href: '/facturacion-fisica', label: 'Punto de venta', busca: 'pos ventas caja nota de venta' },
      { href: '/notas-credito', label: 'Notas de crédito', busca: 'devolución descuento' },
      { href: '/notas-debito', label: 'Notas de débito', busca: 'intereses recargo' },
      { href: '/guias-remision', label: 'Guías de remisión', busca: 'transporte traslado' },
      { href: '/clientes', label: 'Clientes', busca: 'ubicación asociación pasillo bloque local recorrido' },
      { href: '/cuentas-por-cobrar', label: 'Cuentas por cobrar', busca: 'cobro cartera' },
    ],
  },
  {
    id: 'compras',
    label: 'Compras',
    items: [
      { href: '/compras', label: 'Registrar compras', busca: 'factura de proveedor gasto' },
      { href: '/comprobantes-recibidos', label: 'Comprobantes recibidos', busca: 'xml importar' },
      { href: '/retenciones', label: 'Retenciones', busca: '312 303 iva renta' },
      { href: '/liquidaciones-compra', label: 'Liquidaciones de compra', busca: 'productor sin factura' },
      { href: '/proveedores', label: 'Proveedores' },
      { href: '/cuentas-por-pagar', label: 'Cuentas por pagar', busca: 'pago deuda' },
    ],
  },
  {
    id: 'inventario',
    label: 'Inventario',
    items: [
      { href: '/inventario', label: 'Productos y servicios', busca: 'inventario stock precio categoría presentación' },
      { href: '/inventario/kardex', label: 'Kardex', busca: 'costo ajuste valuación existencias' },
      { href: '/produccion', label: 'Producción', busca: 'receta orden' },
    ],
  },
  {
    id: 'bancos',
    label: 'Bancos',
    items: [
      { href: '/cuentas-bancarias', label: 'Cuentas bancarias', busca: 'banco cooperativa caja chica tarjeta de crédito número de cuenta uso' },
      { href: '/tesoreria', label: 'Tesorería', busca: 'caja banco dinero' },
      { href: '/conciliacion', label: 'Conciliación bancaria', busca: 'estado de cuenta' },
    ],
  },
  { id: 'nomina', label: 'Nómina', items: [{ href: '/nomina', label: 'Nómina e IESS', busca: 'rol sueldo empleado décimo planilla' }] },
  {
    id: 'impuestos',
    label: 'Impuestos',
    items: [
      { href: '/tributos-sri', label: 'Declaraciones y calendario', busca: 'módulos tributarios formulario 104 103 102 101 ats rdep iva sri vencimiento' },
      { href: '/conciliacion-tributaria', label: 'Conciliación tributaria', busca: 'impuesto a la renta' },
    ],
  },
  {
    id: 'contabilidad',
    label: 'Contabilidad',
    items: [
      { href: '/libro-diario', label: 'Libro diario' },
      { href: '/asientos', label: 'Asientos', busca: 'asiento manual' },
      { href: '/libro-mayor', label: 'Libro mayor', busca: 'saldo de cuenta' },
      { href: '/balance-comprobacion', label: 'Balance de comprobación' },
      { href: '/estados-financieros', label: 'Estados financieros', busca: 'resultados situación balance general' },
      { href: '/reports', label: 'Reportes' },
      { href: '/plan-de-cuentas', label: 'Plan de cuentas' },
      { href: '/activos-fijos', label: 'Activos fijos', busca: 'depreciación' },
      { href: '/centros-costo', label: 'Centros de costo' },
      { href: '/saldos-iniciales', label: 'Saldos iniciales', busca: 'apertura' },
      { href: '/periodos', label: 'Períodos', busca: 'cierre de mes' },
    ],
  },
  {
    id: 'configuracion',
    label: 'Configuración',
    items: [
      { href: '/empresas', label: 'Empresas', busca: 'cambiar de empresa' },
      { href: '/usuarios-roles', label: 'Usuarios y roles', busca: 'invitar permisos' },
      { href: '/configuracion-fiscal', label: 'Configuración fiscal', busca: 'firma electrónica rimpe numeración ruc' },
      { href: '/settings', label: 'Configuración general' },
      { href: '/seguridad', label: 'Seguridad', busca: 'contraseña dos pasos' },
      { href: '/auditoria', label: 'Auditoría', busca: 'historial' },
      { href: '/scanner-diagnostico', label: 'Scanner local', busca: 'código de barras' },
      { href: '/mi-suscripcion', label: 'Mi suscripción', busca: 'renovar pago' },
      { href: '/pricing', label: 'Planes', busca: 'precio' },
      { href: '/terminos', label: 'Términos y privacidad' },
    ],
  },
  {
    // No sale en el menú lateral: está en la barra superior y en el buscador.
    id: 'ayuda',
    label: 'Ayuda',
    items: [
      { href: '/notificaciones', label: 'Notificaciones', busca: 'avisos' },
      { href: '/ayuda', label: 'Centro de ayuda', busca: 'manual cómo' },
      { href: '/soporte', label: 'Soporte', busca: 'ticket problema' },
    ],
  },
];

/** Opción y grupo de la pantalla abierta: gana la ruta más específica (/inventario/kardex antes que /inventario). */
export function findActive(pathname: string) {
  let mejor: { group: NavGroupId; href: string } | null = null;
  for (const group of NAV_GROUPS) {
    for (const { href } of group.items) {
      const coincide = pathname === href || pathname.startsWith(`${href}/`);
      if (coincide && href.length > (mejor?.href.length ?? 0)) mejor = { group: group.id, href };
    }
  }
  return mejor;
}

const plano = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** 0 si no coincide. Cada palabra escrita debe estar; pesa más si está en el nombre de la pantalla. */
export function matchScore(label: string, otros: string, consulta: string): number {
  const palabras = plano(consulta).split(/\s+/).filter(Boolean);
  const nombre = plano(label);
  const todo = `${nombre} ${plano(otros)}`;
  if (!palabras.every((p) => todo.includes(p))) return 0;
  if (nombre.startsWith(palabras[0] ?? '')) return 1;
  return palabras.every((p) => nombre.includes(p)) ? 0.8 : 0.5;
}
