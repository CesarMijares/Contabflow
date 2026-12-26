/**
 * Reescribe un enlace de acción generado por el Admin SDK de Firebase
 * (generateEmailVerificationLink / generatePasswordResetLink) para que apunte
 * al handler propio de ContabFlow (`/auth/action`) en vez del handler por
 * defecto de Firebase (`<proyecto>.firebaseapp.com/__/auth/action`).
 *
 * Por qué: el enlace por defecto lleva incrustada la API key web que Firebase
 * asocia al proyecto; si esa clave expiró o fue rotada en Google Cloud, el
 * handler de Firebase responde «API key expired» (400 API_KEY_INVALID) y la
 * persona invitada no puede verificar su correo ni crear su clave, aunque la
 * app sí funciona con la clave vigente de NEXT_PUBLIC_FIREBASE_API_KEY.
 * El handler propio procesa mode/oobCode con el SDK cliente y esa clave
 * vigente, así que basta conservar mode y oobCode y descartar el resto de
 * parámetros (apiKey, continueUrl, lang).
 *
 * Si el enlace no se puede interpretar o le falta mode/oobCode, se devuelve
 * tal cual: nunca se rompe una invitación por la reescritura.
 */
export function rewriteAuthActionLink(link: string, origin: string): string {
  try {
    const url = new URL(link);
    const mode = url.searchParams.get('mode');
    const oobCode = url.searchParams.get('oobCode');
    if (!mode || !oobCode) return link;
    const destino = new URL('/auth/action', origin);
    destino.searchParams.set('mode', mode);
    destino.searchParams.set('oobCode', oobCode);
    return destino.toString();
  } catch {
    return link;
  }
}
