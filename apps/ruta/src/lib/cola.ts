import type { OperacionCola } from './tipos';

/**
 * Cola offline de operaciones. Cada operación nace con un UUID único y se
 * reenvía siempre con el mismo: el servidor (Fase 1) devuelve el registro
 * original si ya entró, así vender sin señal nunca duplica al sincronizar.
 *
 * La lógica de sincronización es pura y recibe el almacén y el enviador,
 * para probarla sin IndexedDB ni red. El almacén real vive en idb.ts.
 */

export interface AlmacenCola {
  listar(): Promise<OperacionCola[]>;
  guardar(op: OperacionCola): Promise<void>;
  borrar(uuid: string): Promise<void>;
}

export type ResultadoEnvio =
  | { ok: true; duplicada?: boolean }
  | { ok: false; error: string; reintentable: boolean };

export type Enviador = (op: OperacionCola) => Promise<ResultadoEnvio>;

export function nuevaOperacion(args: {
  companyId: string;
  ruta: string;
  cuerpo: Record<string, unknown>;
  etiqueta: string;
  uuid?: string;
  ahora?: string;
}): OperacionCola {
  const uuid =
    args.uuid ??
    (typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  return {
    uuid,
    companyId: args.companyId,
    ruta: args.ruta,
    cuerpo: { ...args.cuerpo, operacion_uuid: uuid, companyId: args.companyId },
    etiqueta: args.etiqueta,
    creadaEn: args.ahora ?? new Date().toISOString(),
    estado: 'por-enviar',
    intentos: 0,
  };
}

export type ResumenSync = { enviadas: number; duplicadas: number; fallidas: number; quedan: number };

/**
 * Envía la cola en orden de creación. Una operación que el servidor rechaza
 * con error definitivo (4xx de validación) queda marcada «error» con su
 * motivo y no bloquea a las demás; un fallo de red detiene la pasada para
 * reintentar cuando vuelva la señal, sin quemar intentos en bucle.
 */
export async function sincronizarCola(
  almacen: AlmacenCola,
  enviar: Enviador,
): Promise<ResumenSync> {
  const resumen: ResumenSync = { enviadas: 0, duplicadas: 0, fallidas: 0, quedan: 0 };
  const ops = (await almacen.listar())
    .filter((o) => o.estado !== 'error')
    .sort((a, b) => a.creadaEn.localeCompare(b.creadaEn));

  for (const op of ops) {
    await almacen.guardar({ ...op, estado: 'enviando' });
    let resultado: ResultadoEnvio;
    try {
      resultado = await enviar(op);
    } catch {
      resultado = { ok: false, error: 'Sin conexión.', reintentable: true };
    }
    if (resultado.ok) {
      await almacen.borrar(op.uuid);
      resumen.enviadas += 1;
      if (resultado.duplicada) resumen.duplicadas += 1;
      continue;
    }
    resumen.fallidas += 1;
    if (resultado.reintentable) {
      await almacen.guardar({
        ...op,
        estado: 'por-enviar',
        intentos: op.intentos + 1,
        ultimoError: resultado.error,
      });
      break; // sin señal: el resto espera a la próxima pasada
    }
    await almacen.guardar({
      ...op,
      estado: 'error',
      intentos: op.intentos + 1,
      ultimoError: resultado.error,
    });
  }
  resumen.quedan = (await almacen.listar()).length;
  return resumen;
}

/** Reintento manual de una operación en error: vuelve a «por-enviar» con el mismo UUID. */
export async function reintentarOperacion(almacen: AlmacenCola, uuid: string): Promise<void> {
  const op = (await almacen.listar()).find((o) => o.uuid === uuid);
  if (!op) return;
  await almacen.guardar({ ...op, estado: 'por-enviar', ultimoError: undefined });
}
