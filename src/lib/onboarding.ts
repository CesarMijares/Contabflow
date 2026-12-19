/**
 * Guía de primeros pasos (ítem 51, prototipo p51 aprobado). Cálculo puro: cada paso se marca
 * solo con datos reales de la empresa; ninguno se marca a mano.
 */

export type StepId = 'empresa' | 'firma' | 'pruebas' | 'produccion' | 'saldos' | 'equipo' | 'nomina' | 'recibidos';
export type StepState = 'done' | 'cur' | 'next' | 'opt' | 'opt-done';

export type OnboardingSignals = {
  rucValido: boolean;
  datosEmisor: boolean; // dirección matriz, establecimiento y punto de emisión
  firmaCargada: boolean;
  firmaVence: string | null;
  autorizadaPruebas: boolean;
  autorizadaProduccion: boolean;
  ambienteProduccion: boolean;
  asientoApertura: boolean;
  miembroActivo: boolean;
  rolAprobado: boolean;
  compraImportada: boolean;
};

export type StepDef = {
  id: StepId;
  titulo: string;
  minutos: number;
  descripcion: string;
  comoSeDetecta: string;
  ruta: string;
  rutaNombre: string;
  articulo: string;
  ilustracion: 'card' | 'key' | 'stamp' | 'switch' | 'bars' | 'people';
  opcional?: boolean;
};

export const STEPS: StepDef[] = [
  {
    id: 'empresa',
    titulo: 'Datos de tu empresa',
    minutos: 2,
    descripcion: 'RUC, razón social, dirección matriz, establecimiento y punto de emisión. Con esto ContabFlow arma tus comprobantes y tu calendario de vencimientos.',
    comoSeDetecta: 'Se marca solo cuando el RUC es válido y la configuración fiscal tiene dirección, establecimiento y punto de emisión.',
    ruta: '/configuracion-fiscal',
    rutaNombre: 'Configuración fiscal',
    articulo: 'empresa',
    ilustracion: 'card',
  },
  {
    id: 'firma',
    titulo: 'Firma electrónica',
    minutos: 3,
    descripcion: 'Sube tu archivo .p12 y su clave. Sin firma el SRI no autoriza ninguna factura.',
    comoSeDetecta: 'Se marca sola cuando la firma está cargada en la configuración fiscal.',
    ruta: '/configuracion-fiscal',
    rutaNombre: 'Configuración fiscal',
    articulo: 'firma',
    ilustracion: 'key',
  },
  {
    id: 'pruebas',
    titulo: 'Primera factura de prueba',
    minutos: 5,
    descripcion: 'Emite una factura en el ambiente de pruebas del SRI. Sirve para comprobar tu firma y tus datos sin consecuencias tributarias.',
    comoSeDetecta: 'Se marca sola cuando el SRI autoriza tu primera factura (en pruebas o en producción).',
    ruta: '/facturacion',
    rutaNombre: 'Facturación',
    articulo: 'pruebas',
    ilustracion: 'stamp',
  },
  {
    id: 'produccion',
    titulo: 'Pasar a producción',
    minutos: 1,
    descripcion: 'Cambia el ambiente a producción. Desde aquí cada factura tiene validez tributaria y la numeración de producción va aparte.',
    comoSeDetecta: 'Se marca sola cuando el ambiente está en producción y el SRI autoriza una factura real.',
    ruta: '/configuracion-fiscal',
    rutaNombre: 'Configuración fiscal',
    articulo: 'produccion',
    ilustracion: 'switch',
  },
  {
    id: 'saldos',
    titulo: 'Saldos iniciales',
    minutos: 10,
    descripcion: 'Carga los saldos con los que arrancas (bancos, clientes, proveedores, inventario) desde Excel. Así tus reportes empiezan cuadrados.',
    comoSeDetecta: 'Se marca sola cuando registras el asiento de apertura.',
    ruta: '/saldos-iniciales',
    rutaNombre: 'Saldos iniciales',
    articulo: 'saldos',
    ilustracion: 'bars',
  },
  {
    id: 'equipo',
    titulo: 'Invita a tu contador',
    minutos: 1,
    descripcion: 'Dale acceso con rol de contador: registra y revisa la contabilidad, pero no cambia tu plan ni tus usuarios.',
    comoSeDetecta: 'Se marca sola cuando otra persona de tu empresa tiene su acceso activo.',
    ruta: '/usuarios-roles',
    rutaNombre: 'Usuarios y roles',
    articulo: 'equipo',
    ilustracion: 'people',
  },
  {
    id: 'nomina',
    titulo: 'Nómina',
    minutos: 15,
    descripcion: 'Si tienes empleados: fichas, rol mensual, décimos, planilla del IESS y retención de IR.',
    comoSeDetecta: 'Desvío opcional: aparece completado cuando apruebas tu primer rol de pagos.',
    ruta: '/nomina',
    rutaNombre: 'Nómina e IESS',
    articulo: 'rol',
    ilustracion: 'people',
    opcional: true,
  },
  {
    id: 'recibidos',
    titulo: 'Compras desde el SRI',
    minutos: 5,
    descripcion: 'Sube el reporte de comprobantes recibidos y registra tus compras sin tipearlas.',
    comoSeDetecta: 'Desvío opcional: aparece completado cuando importas tu primera factura recibida.',
    ruta: '/comprobantes-recibidos',
    rutaNombre: 'Comprobantes recibidos',
    articulo: 'recibidos',
    ilustracion: 'card',
    opcional: true,
  },
];

export const REQUIRED_STEPS = STEPS.filter((s) => !s.opcional);

export function stepDone(id: StepId, s: OnboardingSignals): boolean {
  switch (id) {
    case 'empresa':
      return s.rucValido && s.datosEmisor;
    case 'firma':
      return s.firmaCargada;
    case 'pruebas':
      return s.autorizadaPruebas || s.autorizadaProduccion;
    case 'produccion':
      return s.ambienteProduccion && s.autorizadaProduccion;
    case 'saldos':
      return s.asientoApertura;
    case 'equipo':
      return s.miembroActivo;
    case 'nomina':
      return s.rolAprobado;
    case 'recibidos':
      return s.compraImportada;
  }
}

/**
 * Estado de cada paso. Los obligatorios se hacen en orden visual, pero uno posterior hecho antes
 * cuenta igual; el «siguiente» es el primero sin hacer.
 */
export function evaluate(signals: OnboardingSignals) {
  const done = new Map(STEPS.map((s) => [s.id, stepDone(s.id, signals)]));
  const firstPending = REQUIRED_STEPS.find((s) => !done.get(s.id))?.id ?? null;
  const steps = STEPS.map((s) => {
    const d = done.get(s.id)!;
    const state: StepState = s.opcional ? (d ? 'opt-done' : 'opt') : d ? 'done' : s.id === firstPending ? 'cur' : 'next';
    return { id: s.id, state };
  });
  const completados = REQUIRED_STEPS.filter((s) => done.get(s.id)).length;
  return { steps, completados, total: REQUIRED_STEPS.length, terminado: completados === REQUIRED_STEPS.length, siguiente: firstPending };
}
