import type { Presentacion } from '@/lib/presentations';
﻿export type Cliente = {
  id: string;
  nombre: string;
  ruc: string;
  email: string;
  telefono?: string;
  direccion?: string;
};

export type Producto = {
  id: string;
  unidad_medida?: string;
  presentaciones?: Presentacion[];
  codigo_principal: string;
  codigo_barras?: string;
  nombre: string;
  precio_unitario: number;
  tarifa_iva?: string;
  info_adicional?: string;
};

export type Empresa = {
  name?: string;
  legalName?: string;
  ruc?: string;
  direccion?: string;
  sriIssuer?: {
    razon_social?: string;
    nombre_comercial?: string;
    direccion_matriz?: string;
  };
  country?: string;
  currency?: string;
};

export type Factura = {
  id: string;
  numero: string;
  clienteNombre: string;
  clienteIdentificacion: string;
  fechaEmision: string;
  total: number;
  estado: 'Borrador' | 'Emitida';
  estadoPago: 'Pendiente' | 'Pagada' | 'Anulada';
  estadoSRI: 'No enviado' | 'Pendiente' | 'Autorizado' | 'Anulado';
  /** Próximo reintento automático ante el SRI (ISO), si la factura está en la cola. */
  sriProximoReintento?: string | null;
  /** Se agotaron los reintentos automáticos: hay que revisarla a mano. */
  sriRequiereRevision?: boolean;
  documentoFuenteNombre?: string | null;
  documentoFuentePathname?: string | null;
};

export type FacturaItem = {
  id: string;
  /** Presentación elegida (H-05); vacío = unidad base. */
  presentacionId: string;
  productoId: string;
  codigo: string;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  descuento: number;
  tarifaIva: number;
};

/** Forma de pago elegida en el formulario (condición, medio y plazo). */
export type PagoForm = {
  condicion: 'contado' | 'credito';
  medio: 'efectivo' | 'tarjeta_debito' | 'tarjeta_credito' | 'transferencia' | 'cheque';
  plazoDias: number;
};

export const PAGO_INICIAL: PagoForm = { condicion: 'contado', medio: 'efectivo', plazoDias: 30 };

export const EMPTY_ITEM = (): FacturaItem => ({
  id: crypto.randomUUID(),
  productoId: '__manual__',
  presentacionId: '',
  codigo: '',
  descripcion: '',
  cantidad: 1,
  precioUnitario: 0,
  descuento: 0,
  tarifaIva: 15,
});

export type SourceDocumentData = {
  url: string | null;
  pathname: string | null;
  nombre: string | null;
  contentType: string | null;
};

export const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

export const formatDate = (value: string) =>
  new Intl.DateTimeFormat('es-EC', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(`${value}T00:00:00`));

export const normalizeIva = (tarifa?: string) => {
  const parsed = Number.parseFloat(tarifa ?? '');
  if (Number.isFinite(parsed)) {
    return parsed;
  }

  return 0;
};

export type PeriodFilter = 'ALL' | 'TODAY' | 'THIS_MONTH' | 'THIS_YEAR' | 'CUSTOM';

