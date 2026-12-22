export type PerfilFirma = {
  tipo_firma:               'archivo' | 'token'
  certificado_url?:         string
  certificado_pathname?:    string
  certificado_nombre?:      string
  certificado_password?:    string
  /** Solo lectura: el servidor indica si ya hay una contraseña guardada (cifrada). */
  certificado_password_configurada?: boolean
  /** Solo los escribe el servidor cuando abre el .p12 con la contraseña al guardar. */
  certificado_verificado_at?: string
  certificado_verificado_para?: string
  fecha_vigencia?:          string
  propietario?:             string
  logo_url?:                string
  logo_pathname?:           string
  nombre_comercial?:        string
  ruc?:                     string
  razon_social?:            string
  direccion_matriz?:        string
  direccion_establecimiento?: string
  codigo_establecimiento?:  string
  punto_emision?:           string
  secuencial_actual?:       number
  ambiente:                 'pruebas' | 'produccion'
  updated_at?:              string
}

export type Impuestos = {
  iva:                      number
  retencion_bienes:         number
  retencion_servicios:      number
  retencion_honorarios:     number
  impuesto_renta_sociedades:number
  isd:                      number
  ice_referencial:          number
  updated_at?:              string
}

export type Obligaciones = {
  agente_retencion:         boolean
  contribuyente_especial:   boolean
  /** Número de resolución del SRI que califica como contribuyente especial. */
  contribuyente_especial_resolucion?: string
  /** Número de la resolución que designa agente de retención (va en la retención electrónica). */
  agente_retencion_resolucion?: string
  contribuyente_rimpe:      boolean
  negocio_popular:          boolean
  obligado_contabilidad:    boolean
  updated_at?:              string
}

export type FacturacionFisicaConfig = {
  prefijo:                  string
  secuencial_actual:        number
  iva_porcentaje:           number
  descontar_inventario:     boolean
  consumidor_final_nombre:  string
  /** Punto de emisión propio del Punto de venta; vacío = el mismo de Facturas (H-26). */
  punto_emision?:           string
  secuenciales_punto?:      Record<string, { pruebas?: number; produccion?: number }>
  /** Solo se envía si la persona lo cambia. */
  ultimo_electronico?:      number
  updated_at?:              string
}

export const DEFAULT_FIRMA: PerfilFirma = {
  tipo_firma: 'archivo',
  ambiente: 'pruebas',
  nombre_comercial: '',
  direccion_matriz: '',
  direccion_establecimiento: '',
  codigo_establecimiento: '001',
  punto_emision: '001',
  secuencial_actual: 0,
}
export const DEFAULT_IMPUESTOS: Impuestos = {
  iva: 15,
  retencion_bienes: 1.75,
  retencion_servicios: 2,
  retencion_honorarios: 10,
  impuesto_renta_sociedades: 25,
  isd: 5,
  ice_referencial: 0,
}
export const DEFAULT_OBLIGACIONES: Obligaciones = {
  agente_retencion: false, contribuyente_especial: false,
  contribuyente_rimpe: false, negocio_popular: false,
  obligado_contabilidad: false,
}
export const DEFAULT_FACTURACION_FISICA: FacturacionFisicaConfig = {
  prefijo: 'POS-001-001',
  secuencial_actual: 0,
  iva_porcentaje: 15,
  descontar_inventario: true,
  consumidor_final_nombre: 'Consumidor Final',
}

export const TAX_FIELDS: Array<{
  key: keyof Omit<Impuestos, 'updated_at'>;
  label: string;
  hint: string;
  step: string;
}> = [
  { key: 'iva', label: 'IVA', hint: 'Tarifa general vigente.', step: '1' },
  { key: 'retencion_bienes', label: 'Retención IR bienes', hint: 'Referencial para compra de bienes.', step: '0.01' },
  { key: 'retencion_servicios', label: 'Retención IR servicios', hint: 'Servicios generales o mano de obra.', step: '0.01' },
  { key: 'retencion_honorarios', label: 'Retención IR honorarios', hint: 'Honorarios profesionales.', step: '0.01' },
  { key: 'impuesto_renta_sociedades', label: 'Impuesto a la renta sociedades', hint: 'Tasa anual referencial.', step: '0.01' },
  { key: 'isd', label: 'ISD', hint: 'Impuesto a la salida de divisas.', step: '0.01' },
  { key: 'ice_referencial', label: 'ICE referencial', hint: 'Solo si tu giro usa bienes gravados.', step: '0.01' },
]

export const OBLIGATION_FIELDS: Array<{
  key: keyof Omit<Obligaciones, 'updated_at' | 'contribuyente_especial_resolucion' | 'agente_retencion_resolucion'>;
  label: string;
  desc: string;
}> = [
  { key: 'agente_retencion', label: 'Agente de retención', desc: 'Estás designado como agente de retención por el SRI' },
  { key: 'contribuyente_especial', label: 'Contribuyente especial', desc: 'Estás calificado como contribuyente especial' },
  { key: 'contribuyente_rimpe', label: 'Contribuyente RIMPE', desc: 'Régimen Simplificado para Microempresas y Emprendedores' },
  { key: 'negocio_popular', label: 'Negocio popular', desc: 'Categoría dentro del régimen RIMPE' },
  { key: 'obligado_contabilidad', label: 'Obligado a llevar contabilidad', desc: 'Estás obligado a llevar contabilidad completa' },
]

export const SRI_FORMS = [
  { form: '104', title: 'Declaración IVA', freq: 'Mensual', note: 'Compensa IVA compras vs IVA ventas.' },
  { form: '103', title: 'Retenciones', freq: 'Mensual', note: 'IR e IVA retenidos a terceros.' },
  { form: '101 / 102', title: 'Impuesto a la renta', freq: 'Anual', note: 'Sociedades y personas naturales.' },
  { form: 'ATS', title: 'Anexo transaccional', freq: 'Mensual', note: 'Ventas, compras y comprobantes.' },
  { form: 'RDEP', title: 'Relación dependencia', freq: 'Anual', note: 'Información laboral y retenciones.' },
  { form: 'Anticipo IR', title: 'Cuotas de anticipo', freq: 'Julio / Septiembre', note: 'Si aplica para el contribuyente.' },
]

export const TAX_ACCOUNT_GROUPS = [
  {
    title: 'Naturaleza deudora',
    items: [
      'IVA en compras / crédito tributario',
      'Retención IR por cobrar',
      'Retención IVA por cobrar',
      'Anticipo IR pagado',
      'Gasto ISD',
    ],
  },
  {
    title: 'Naturaleza acreedora',
    items: [
      'IVA en ventas / IVA cobrado',
      'IVA por pagar al SRI',
      'Retención IR por pagar',
      'Retención IVA por pagar',
      'Impuesto a la renta por pagar',
    ],
  },
]

export const SUGGESTED_TAX_ENTRIES = [
  {
    title: 'Compra gravada con IVA',
    lines: [
      'Debe: Inventario',
      'Debe: IVA en compras / crédito tributario',
      'Haber: Cuentas por pagar o bancos',
    ],
  },
  {
    title: 'Venta gravada con IVA',
    lines: [
      'Debe: Caja o cuentas por cobrar',
      'Haber: Ventas',
      'Haber: IVA en ventas',
    ],
  },
  {
    title: 'Retención IR',
    lines: [
      'Debe: Gasto o inventario base',
      'Haber: Retención IR por pagar',
      'Haber: Bancos por el neto',
    ],
  },
  {
    title: 'Liquidación IVA 104',
    lines: [
      'Debe: IVA en ventas',
      'Haber: IVA en compras',
      'Haber: IVA por pagar al SRI',
    ],
  },
]

export type EstadoCertificado =
  | { estado: 'sin-certificado' }
  | { estado: 'sin-verificar'; texto: string }
  | { estado: 'verificado' | 'por-vencer' | 'vencido'; texto: string; vence: string; dias: number }

/**
 * Estado del certificado para la etiqueta fija de la pantalla.
 * Solo cuenta como verificado si el servidor abrió ESTE archivo (mismo pathname)
 * con la contraseña guardada.
 */
export function estadoCertificado(firma: PerfilFirma, hoy = new Date()): EstadoCertificado {
  const pathname = firma.certificado_pathname || ''
  if (!pathname && !firma.certificado_url) return { estado: 'sin-certificado' }

  const verificado =
    Boolean(firma.certificado_verificado_at) &&
    Boolean(pathname) &&
    firma.certificado_verificado_para === pathname &&
    Boolean(firma.certificado_password_configurada) &&
    Boolean(firma.fecha_vigencia)

  if (!verificado) {
    return { estado: 'sin-verificar', texto: 'Sin verificar · escribe la contraseña y pulsa Guardar' }
  }

  const vence = String(firma.fecha_vigencia)
  const inicioHoy = new Date(hoyEcuador(hoy) + 'T00:00:00Z').getTime()
  const dias = Math.round((new Date(vence + 'T00:00:00Z').getTime() - inicioHoy) / 864e5)
  if (dias < 0) return { estado: 'vencido', texto: `Vencido el ${vence} · renueva tu firma`, vence, dias }
  if (dias <= 30) return { estado: 'por-vencer', texto: `Verificado ✓ · vence el ${vence} (en ${dias} día${dias === 1 ? '' : 's'})`, vence, dias }
  return { estado: 'verificado', texto: `Verificado ✓ · vence el ${vence}`, vence, dias }
}import { hoyEcuador } from '@/lib/fecha-ecuador';

