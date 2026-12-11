/**
 * Modo de pruebas de navegador (ítem 54). Solo se activa si TODO esto se cumple:
 * - CONTABFLOW_E2E=1;
 * - el servidor apunta a los emuladores de Firebase (Auth y Firestore);
 * - no corre en Vercel (Vercel define VERCEL=1 en todos sus despliegues).
 * Con los emuladores el servidor no puede tocar datos reales, así que el SRI y el correo
 * simulados nunca alcanzan a una empresa real.
 */
export function isBrowserE2E() {
  return (
    process.env.CONTABFLOW_E2E === '1' &&
    !process.env.VERCEL &&
    Boolean(process.env.FIRESTORE_EMULATOR_HOST) &&
    Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST)
  );
}

/** Respuesta del SRI simulado: autoriza el comprobante firmado que recibe. */
export function fakeSriAuthorization(args: { accessKey: string; signedXml: string }) {
  const fecha = new Date().toISOString();
  return {
    ok: true as const,
    estado: 'AUTORIZADO',
    mensajes: [] as string[],
    numeroAutorizacion: args.accessKey,
    fechaAutorizacion: fecha,
    xmlAutorizado: `<?xml version="1.0" encoding="UTF-8"?><autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${args.accessKey}</numeroAutorizacion><fechaAutorizacion>${fecha}</fechaAutorizacion><ambiente>PRUEBAS</ambiente><comprobante><![CDATA[${args.signedXml}]]></comprobante></autorizacion>`,
    rawRecepcion: '',
  };
}
