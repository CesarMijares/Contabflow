/** Clave de acceso del SRI: 49 dígitos con verificador módulo 11. Sin dependencias, para usarla en cualquier pantalla. */

/** Dígito verificador módulo 11 de la clave de acceso (pesos 2 a 7 desde la derecha). */
export function accessKeyCheckDigit(first48: string) {
  let sum = 0;
  let w = 2;
  for (let i = first48.length - 1; i >= 0; i--) {
    sum += Number(first48[i]) * w;
    w = w === 7 ? 2 : w + 1;
  }
  const dv = 11 - (sum % 11);
  return dv === 11 ? 0 : dv === 10 ? 1 : dv;
}

export const validAccessKey = (k: string) => /^\d{49}$/.test(k) && accessKeyCheckDigit(k.slice(0, 48)) === Number(k[48]);
