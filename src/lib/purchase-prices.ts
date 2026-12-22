/**
 * Último costo de cada producto según las compras (H-19). Sin Firestore: lo usan la pantalla de Compras y
 * la anulación. Una compra anulada no cuenta, y el costo se da siempre en la unidad base del producto.
 */
import { lineFactor } from '@/lib/presentations';

type PurchaseLike = { proveedorId?: string; fecha?: string; estado?: string; items?: unknown };
export type LastPrice = { precio: number; fecha: string | null };

const isVoided = (estado: unknown) => String(estado ?? '').trim().toLowerCase().startsWith('anulad');

/** `compras` va de la más reciente a la más antigua. Con `proveedorId` solo mira las de ese proveedor. */
export function lastPurchasePrices(compras: PurchaseLike[], proveedorId?: string) {
  const out = new Map<string, LastPrice>();
  for (const compra of compras) {
    if (isVoided(compra.estado) || (proveedorId && compra.proveedorId !== proveedorId)) continue;
    // Si el producto está en varias líneas de la misma compra, vale la última, como al guardar la compra.
    const items = (Array.isArray(compra.items) ? [...compra.items].reverse() : []) as Record<string, any>[];
    for (const item of items) {
      const id = String(item?.productoId ?? '');
      const precio = Number(item?.precioCompra);
      if (!id || out.has(id) || !Number.isFinite(precio)) continue;
      out.set(id, { precio: precio / lineFactor(item), fecha: compra.fecha ?? null });
    }
  }
  return out;
}
