/**
 * Cuánto dura cada aviso y cuáles se quitan al llegar otro.
 * Un error se queda hasta que la persona lo cierra: si desaparece solo, puede creer que guardó algo que no se guardó.
 */
export type ToastVariant = 'default' | 'warning' | 'destructive';
type ToastLike = { id: string; variant?: ToastVariant | null; open?: boolean; duration?: number; action?: unknown; createdAt?: number };

export const TOAST_LIMIT = 3;
/** Un error y un éxito que llegan juntos («guardado, pero no se envió el correo») se muestran los dos. */
const MISMA_ACCION_MS = 1500;

export function toastDuration(t: Pick<ToastLike, 'variant' | 'duration' | 'action'>): number {
  if (t.variant === 'destructive' || t.action) return Infinity;
  return t.duration ?? (t.variant === 'warning' ? 8000 : 5000);
}

/** Lista de avisos (el más nuevo primero) después de agregar uno. */
export function addToast<T extends ToastLike>(toasts: T[], nuevo: T): T[] {
  const exito = (nuevo.variant ?? 'default') === 'default';
  const vigentes = toasts.filter((t) => {
    if (t.open === false) return false;
    // Lo que sí se guardó reemplaza al error anterior; una advertencia no lo resuelve.
    return !(exito && t.variant === 'destructive' && (nuevo.createdAt ?? 0) - (t.createdAt ?? 0) > MISMA_ACCION_MS);
  });
  const lista = [nuevo, ...vigentes];
  while (lista.length > TOAST_LIMIT) {
    // Si no caben, sale primero el más antiguo que no sea un error sin leer.
    let i = lista.length - 1;
    while (i > 0 && lista[i].variant === 'destructive') i--;
    lista.splice(i > 0 ? i : lista.length - 1, 1);
  }
  return lista;
}
