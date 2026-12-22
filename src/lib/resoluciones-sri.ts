/**
 * Números de resolución que van en los comprobantes (esquemas del SRI):
 * - <agenteRetencion>: solo dígitos, hasta 8 y sin ceros a la izquierda. De «NAC-DNCRASC20-00000001» va «1».
 * - <contribuyenteEspecial>: de 3 a 13 letras o números.
 * Devuelven '' si no hay un número utilizable.
 */
export function resolucionAgente(valor: unknown): string {
  const v = String(valor ?? '').trim();
  const final = /^\d{1,8}$/.test(v) ? v : v.match(/^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*-(\d{1,8})$/)?.[1] ?? '';
  return final.replace(/^0+/, '');
}

export function resolucionEspecial(valor: unknown): string {
  const v = String(valor ?? '').trim();
  return /^[A-Za-z0-9]{3,13}$/.test(v) ? v : '';
}

type Obligado = {
  contribuyente_especial?: boolean;
  contribuyente_especial_resolucion?: string;
  agente_retencion?: boolean;
  agente_retencion_resolucion?: string;
};

export const agenteRetencionXml = (o: Obligado) => {
  const n = o.agente_retencion === false ? '' : resolucionAgente(o.agente_retencion_resolucion);
  return n ? `\n    <agenteRetencion>${n}</agenteRetencion>` : '';
};

export const contribuyenteEspecialXml = (o: Obligado) => {
  const n = o.contribuyente_especial ? resolucionEspecial(o.contribuyente_especial_resolucion) : '';
  return n ? `\n    <contribuyenteEspecial>${n}</contribuyenteEspecial>` : '';
};
