/** M-22: detección de compra duplicada por clave de acceso o proveedor+documento+total. */
export type CompraExistente = {
  id: string;
  proveedorId?: unknown;
  numeroDocumento?: unknown;
  claveAcceso?: unknown;
  total?: unknown;
  estado?: unknown;
};
const clean = (v: unknown) => String(v ?? '').trim();
export function buscarCompraDuplicada(
  existentes: CompraExistente[],
  nueva: { proveedorId: string; numeroDocumento?: string; claveAcceso?: string; total: number }
): CompraExistente | null {
  const clave = clean(nueva.claveAcceso);
  const numero = clean(nueva.numeroDocumento);
  for (const c of existentes) {
    if (clean(c.estado).toLowerCase().includes('anulad')) continue;
    if (clave && clean(c.claveAcceso) === clave) return c;
    if (
      numero &&
      clean(c.proveedorId) === nueva.proveedorId &&
      clean(c.numeroDocumento) === numero &&
      Math.abs(Number(c.total ?? 0) - nueva.total) <= 0.01
    ) return c;
  }
  return null;
}
