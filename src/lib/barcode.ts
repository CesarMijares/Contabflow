/**
 * Lectura de códigos de barras (O-28). Un lector USB escribe el código como si fuera un teclado y termina con
 * Enter: aquí se decide qué se leyó. Sin Firestore ni navegador: lo usan la API, las pantallas y las pruebas.
 *
 * - Producto: EAN-8, UPC-A, EAN-13 y GTIN-14 (GS1), con dígito verificador módulo 10; o un código propio.
 * - Factura: clave de acceso del SRI, 49 dígitos con verificador módulo 11 (Code 128 del RIDE).
 * - También el GTIN dentro de un GS1-128 «(01)…» o de un QR GS1 Digital Link («…/01/0786…»).
 */
import { readPresentaciones, type Presentacion } from '@/lib/presentations';
import { validAccessKey } from '@/lib/clave-acceso';

const LARGOS_GTIN = [8, 12, 13, 14];
const clean = (v: unknown) => String(v ?? '').trim();

export function gtinCheckDigit(sinDigito: string) {
  let suma = 0;
  for (let i = 0; i < sinDigito.length; i++) suma += Number(sinDigito[sinDigito.length - 1 - i]) * (i % 2 ? 1 : 3);
  return (10 - (suma % 10)) % 10;
}

const pareceGtin = (c: string) => /^\d+$/.test(c) && LARGOS_GTIN.includes(c.length);
export const gtinValido = (c: string) => pareceGtin(c) && gtinCheckDigit(c.slice(0, -1)) === Number(c.slice(-1));

/** Forma única para comparar: UPC-A «0123…» y EAN-13 «00123…» son el mismo GTIN. */
export function claveCodigo(c: string) {
  const v = clean(c).toUpperCase();
  return gtinValido(v) ? v.padStart(14, '0') : v;
}

/** Quita lo que agregan algunos lectores: identificador AIM «]C1», separadores y paréntesis de GS1. */
export function limpiarLectura(raw: string) {
  const t = clean(raw).replace(/^\][A-Za-z]\d/, '').replace(/[\u0000-\u001f]/g, '');
  const link = /^https?:\/\/\S*\/01\/(\d{8,14})(?:[/?#]|$)/i.exec(t);
  if (link) return link[1].length === 14 ? link[1].replace(/^0(?=\d{13}$)/, '') : link[1];
  const ai = /^\(?01\)?(\d{14})(?!\d{33})/.exec(t);
  if (ai && t.replace(/[()]/g, '').length >= 16 && !/^\d{49}$/.test(t) && gtinValido(ai[1])) return ai[1].replace(/^0(?=\d{13}$)/, '');
  return t.replace(/\s+/g, '');
}

export type Lectura =
  | { tipo: 'factura'; clave: string }
  | { tipo: 'producto'; codigo: string }
  | { tipo: 'error'; mensaje: string };

export function interpretarLectura(raw: string): Lectura {
  const codigo = limpiarLectura(raw);
  if (!codigo) return { tipo: 'error', mensaje: 'No se leyó ningún código.' };
  if (/^\d{49}$/.test(codigo)) {
    return validAccessKey(codigo) ? { tipo: 'factura', clave: codigo } : { tipo: 'error', mensaje: 'Clave de acceso mal leída. Vuelve a pasar el lector.' };
  }
  if (codigo.length > 25) return { tipo: 'error', mensaje: `Código de ${codigo.length} caracteres: no es de un producto ni de una factura.` };
  return { tipo: 'producto', codigo: codigo.toUpperCase() };
}

/** Código que se guarda en la ficha. Vacío = sin código. */
export function validarCodigoBarras(raw: unknown): { codigo: string } | { error: string } {
  const codigo = limpiarLectura(clean(raw)).toUpperCase();
  if (!codigo) return { codigo: '' };
  if (codigo.length < 3 || codigo.length > 25 || !/^[0-9A-Z.\-_/+]+$/.test(codigo)) return { error: `«${codigo.slice(0, 30)}» no es un código de barras de producto (de 3 a 25 letras o números).` };
  if (pareceGtin(codigo) && !gtinValido(codigo)) return { error: `El código de barras ${codigo} está mal escrito: no cuadra su último número.` };
  return { codigo };
}

type ProductoConCodigo = { codigo_barras?: string | null; codigo_principal?: string | null; codigo?: string | null; codigo_auxiliar?: string | null; presentaciones?: unknown };

/** Todos los códigos de barras de un producto (unidad y presentaciones), en su forma única. */
export const codigosDelProducto = (p: ProductoConCodigo) =>
  [p.codigo_barras, ...readPresentaciones(p as Record<string, any>).map((x) => x.codigo_barras)].map((c) => claveCodigo(clean(c))).filter(Boolean);

/**
 * Producto y presentación de un código leído. Primero el código de barras; si nadie lo tiene, el código
 * principal o el auxiliar. `varios` si dos productos comparten ese código: no se adivina.
 */
export function buscarPorCodigo<T extends ProductoConCodigo>(productos: T[], codigo: string): { producto: T; presentacion: Presentacion | null } | 'varios' | null {
  const k = claveCodigo(codigo);
  if (!k) return null;
  const hallados: { producto: T; presentacion: Presentacion | null }[] = [];
  for (const producto of productos) {
    if (claveCodigo(clean(producto.codigo_barras)) === k) hallados.push({ producto, presentacion: null });
    else {
      const presentacion = readPresentaciones(producto as Record<string, any>).find((x) => claveCodigo(clean(x.codigo_barras)) === k);
      if (presentacion) hallados.push({ producto, presentacion });
    }
  }
  if (!hallados.length) {
    for (const producto of productos) {
      if ([producto.codigo_principal ?? producto.codigo, producto.codigo_auxiliar].some((c) => claveCodigo(clean(c)) === k)) hallados.push({ producto, presentacion: null });
    }
  }
  return hallados.length > 1 ? 'varios' : (hallados[0] ?? null);
}
