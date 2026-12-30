/** Formas de la API /api/ruta/* (Fase 1) tal como las consume la PWA. */

export type Pasillo = { id: string; nombre: string; bloques: number };
export type Asociacion = { id: string; nombre: string; pasillos: Pasillo[] };
export type Ubicacion = {
  asociacionId: string;
  pasilloId: string;
  bloque: number | null;
  local: string;
  referencia: string;
  fueraMayorista?: boolean;
};

export type Cliente = {
  id: string;
  nombre: string;
  identificacion: string;
  email: string;
  telefono: string;
  direccion: string;
  ubicacion: Ubicacion | null;
  ubicacionTexto: string;
  saldo: number;
};

export type Producto = {
  id: string;
  codigo: string;
  nombre: string;
  precio: number;
  stock: number;
  stockInventario?: number;
  stockEnRuta?: number;
  cargadoHoy?: number;
  unidad: string;
  tarifaIva: number;
  tipo: 'producto' | 'servicio';
  foto?: string | null;
};

export type FacturaDeudor = {
  facturaId: string;
  clienteId: string;
  clienteNombre: string;
  saldo: number;
  numero: string | number | null;
  fecha: string;
  origen: string;
  detalle?: string;
};

export type Deudor = {
  clienteId: string;
  clienteNombre: string;
  saldo: number;
  facturas: FacturaDeudor[];
  ubicacion?: Ubicacion | null;
  ubicacionTexto?: string;
};

export type CargaItem = {
  productoId: string;
  nombre: string;
  cargado: number;
  vendido: number;
  consumo: number;
  merma: number;
  traspasoNeto: number;
  restante: number;
};

import type { ResumenDia } from './resumen-dia';
export type DiaRuta = {
  estado: 'sin_aperturar' | 'abierto' | 'cerrado';
  inicial: Record<string, number> | null;
  conteoFinal: Record<string, number> | null;
  efectivoContado: number | null;
  motivoReapertura?: string;
};
export type Bootstrap = {
  version: number;
  companyId: string;
  fecha: string;
  ubicaciones: { asociaciones: Asociacion[] };
  clientes: Cliente[];
  productos: Producto[];
  deudores: Deudor[];
  cargaDia: { fecha: string; uid: string; email: string; items: CargaItem[] };
  qrDeuna?: string | null;
  dia?: DiaRuta;
  resumenDia?: ResumenDia;
};

export type Empresa = { id: string; nombre: string; plan?: string; rol?: string };

export type MetodoPago = 'efectivo' | 'transferencia' | 'deuna';
export type TipoVenta = 'contado' | 'fiado' | 'parcial';

/** Operación en cola offline: mismo UUID en cada reintento (idempotencia Fase 1). */
export type OperacionCola = {
  uuid: string;
  companyId: string;
  ruta: string; // p. ej. '/api/ruta/ventas'
  cuerpo: Record<string, unknown>;
  etiqueta: string; // texto corto para Johanna: «Venta $2,00 · Local 118»
  creadaEn: string;
  estado: 'por-enviar' | 'enviando' | 'error';
  intentos: number;
  ultimoError?: string;
  /** Motivo del último fallo, persistido para mostrarlo tras recargar. */
  ultimoErrorTipo?: 'red' | 'sesion' | 'mfa' | 'servidor' | 'validacion';
  /** Código del servidor (p. ej. FIADO_SIN_UBICACION), para dar salida en la tarjeta. */
  ultimoErrorCodigo?: string;
};
