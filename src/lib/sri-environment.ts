import type { DocumentReference } from 'firebase-admin/firestore';
import { HttpError } from '@/lib/http-error';
import { hoyEcuador } from '@/lib/fecha-ecuador';

/**
 * Cambio controlado entre el ambiente de pruebas y el de producción del SRI, y
 * reglas del secuencial de facturación electrónica.
 *
 * - Solo el dueño o un administrador puede cambiar de ambiente, y debe confirmar
 *   escribiendo el RUC del emisor.
 * - Para pasar a producción: firma verificada y vigente, datos del emisor completos
 *   y al menos una factura AUTORIZADA en el ambiente de pruebas.
 * - Cada ambiente guarda su propio último secuencial (secuencial_por_ambiente): al
 *   cambiar se puede empezar desde otro número, pero nunca por debajo del último
 *   usado en ese ambiente. Dentro de un mismo ambiente el secuencial solo sube.
 */

export type SriAmbiente = 'pruebas' | 'produccion';

export const normalizeAmbiente = (value: unknown): SriAmbiente =>
  String(value ?? '').toLowerCase() === 'produccion' ? 'produccion' : 'pruebas';

/** El dígito 24 de la clave de acceso indica el ambiente: 1 pruebas, 2 producción. */
export function ambienteDeClave(claveAcceso: unknown): SriAmbiente | null {
  const clave = String(claveAcceso ?? '');
  if (!/^\d{49}$/.test(clave)) return null;
  return clave[23] === '2' ? 'produccion' : clave[23] === '1' ? 'pruebas' : null;
}

type Firma = Record<string, any>;

export type EnvironmentChangeInput = {
  companyRef: DocumentReference;
  current: Firma;
  next: Firma;
  role: string;
  confirmacion?: unknown;
  now?: Date;
};

export type EnvironmentChangeResult = {
  changed: boolean;
  from: SriAmbiente;
  to: SriAmbiente;
  /** Campos a guardar junto con la firma. */
  fields: Record<string, unknown>;
};

const ADMIN_ROLES = ['owner', 'admin'];

export async function validateFirmaChange({
  companyRef,
  current,
  next,
  role,
  confirmacion,
  now = new Date(),
}: EnvironmentChangeInput): Promise<EnvironmentChangeResult> {
  const from = normalizeAmbiente(current.ambiente);
  const to = next.ambiente === undefined ? from : normalizeAmbiente(next.ambiente);
  const changed = from !== to;
  const isAdmin = ADMIN_ROLES.includes(role);
  const fields: Record<string, unknown> = { ambiente: to };

  const porAmbiente: Record<SriAmbiente, number> = {
    pruebas: Number(current.secuencial_por_ambiente?.pruebas ?? 0) || 0,
    produccion: Number(current.secuencial_por_ambiente?.produccion ?? 0) || 0,
  };
  const actual = Number(current.secuencial_actual ?? 0) || 0;
  porAmbiente[from] = Math.max(porAmbiente[from], actual);

  if (changed) {
    if (!isAdmin) {
      throw new HttpError(
        'Solo el dueño o un administrador puede cambiar el ambiente del SRI.',
        403,
        'AMBIENTE_SOLO_ADMIN'
      );
    }
    const ruc = String(next.ruc || current.ruc || '').trim();
    if (!/^\d{13}$/.test(ruc) || String(confirmacion ?? '').trim() !== ruc) {
      throw new HttpError(
        `Para cambiar a ${to === 'produccion' ? 'producción' : 'pruebas'} confirma escribiendo el RUC del emisor.`,
        400,
        'AMBIENTE_CONFIRMACION'
      );
    }
    if (to === 'produccion') {
      await assertReadyForProduction(companyRef, { ...current, ...next }, now);
    }
  }

  // Secuencial: el mínimo permitido es el último usado en el ambiente de destino.
  const minimo = changed ? porAmbiente[to] : actual;
  const pedido =
    next.secuencial_actual === undefined || next.secuencial_actual === null || next.secuencial_actual === ''
      ? changed
        ? porAmbiente[to]
        : actual
      : Number(next.secuencial_actual);
  if (!Number.isInteger(pedido) || pedido < 0) {
    throw new HttpError('El secuencial debe ser un número entero mayor o igual a 0.', 400, 'SECUENCIAL_INVALIDO');
  }
  if (pedido < minimo) {
    throw new HttpError(
      `El secuencial no puede bajar de ${minimo}: ese número ya se usó en el ambiente de ${to === 'produccion' ? 'producción' : 'pruebas'} y el SRI rechazaría comprobantes repetidos.`,
      400,
      'SECUENCIAL_NO_BAJA'
    );
  }
  if (pedido !== actual && !changed && !isAdmin) {
    throw new HttpError('Solo el dueño o un administrador puede ajustar el secuencial.', 403, 'SECUENCIAL_SOLO_ADMIN');
  }

  fields.secuencial_actual = pedido;
  fields.secuencial_por_ambiente = { ...porAmbiente, [to]: Math.max(porAmbiente[to], pedido) };
  if (changed) {
    fields.ambiente_cambiado_at = now.toISOString();
  }

  return { changed, from, to, fields };
}

async function assertReadyForProduction(companyRef: DocumentReference, firma: Firma, now: Date) {
  const faltantes: string[] = [];
  if (!firma.certificado_verificado_at || !firma.fecha_vigencia) {
    faltantes.push('firma electrónica verificada (sube el .p12 y guarda con su contraseña)');
  } else if (String(firma.fecha_vigencia).slice(0, 10) < hoyEcuador(now)) {
    faltantes.push('firma electrónica vigente');
  }
  if (!/^\d{13}$/.test(String(firma.ruc || ''))) faltantes.push('RUC del emisor');
  if (!String(firma.razon_social || '').trim()) faltantes.push('razón social');
  if (!String(firma.direccion_matriz || '').trim()) faltantes.push('dirección matriz');
  if (!/^\d{3}$/.test(String(firma.codigo_establecimiento || ''))) faltantes.push('código de establecimiento');
  if (!/^\d{3}$/.test(String(firma.punto_emision || ''))) faltantes.push('punto de emisión');

  const autorizadas = await companyRef.collection('facturas').where('estadoSRI', '==', 'AUTORIZADO').limit(20).get();
  const probadaEnPruebas = autorizadas.docs.some((doc) => {
    const data = doc.data();
    return (ambienteDeClave(data.claveAcceso) ?? normalizeAmbiente(data.ambienteSRI)) === 'pruebas';
  });
  if (!probadaEnPruebas) faltantes.push('al menos una factura AUTORIZADA en el ambiente de pruebas');

  if (faltantes.length) {
    throw new HttpError(
      `Antes de pasar a producción falta: ${faltantes.join('; ')}.`,
      400,
      'AMBIENTE_NO_LISTO'
    );
  }
}
