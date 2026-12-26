import { DEMO_NOMBRE } from './ruta-demo';

/**
 * Usuario demo limitado para la reunión de enero 2027.
 *
 * Lógica pura y testeable: identidad fija del usuario, generación de
 * contraseña (con aleatoriedad inyectada; el servidor usa node:crypto) y
 * la regla de conflicto que impide reutilizar el correo si ya tuviera
 * accesos fuera de la empresa demo. La contraseña se genera en servidor,
 * se muestra una sola vez al superadmin y nunca se persiste en claro, ni
 * en auditoría, ni en logs.
 */

export const DEMO_USUARIO_EMAIL = 'demo-restaurante@iatalenthub.com';
export const DEMO_USUARIO_NOMBRE = 'Demo Restaurante';
/** Mínimo privilegio que la API Ruta acepta (igual que Johanna). */
export const DEMO_USUARIO_ROL = 'accountant' as const;

/**
 * MFA (src/lib/mfa-guard.ts): obligatorio solo para dueños de empresa y
 * administradores de plataforma; opcional para el resto, y si alguien lo
 * activa se le exige igual. Un accountant sin MFA activado no queda
 * bloqueado; al crear/restablecer se borra cualquier documento MFA del
 * usuario demo para que nunca pida un código en la reunión.
 */
export const DEMO_USUARIO_MFA = 'sin-mfa' as const;

// Sin caracteres ambiguos (0/O, 1/l/I) para dictarla o teclearla en el teléfono.
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';

export function generarContrasenaDemo(
  aleatorio: (maxExclusivo: number) => number,
  largo = 20,
): string {
  if (largo < 16) throw new Error('La contraseña demo debe tener al menos 16 caracteres.');
  let out = '';
  for (let i = 0; i < largo; i += 1) out += ALFABETO[aleatorio(ALFABETO.length)];
  // Grupos de 4 separados por guion: legible al copiarla a mano.
  return out.replace(/(.{4})(?=.)/g, '$1-');
}

export type EstadoUsuarioDemo = {
  existeEnAuth: boolean;
  /** companyIds del perfil users/{uid}. */
  companyIds: string[];
  activeCompanyId: string | null;
  /** ¿Tiene membresía en companies/{demoId}/users/{uid}? */
  tieneMembresiaDemo: boolean;
  /** ¿El perfil lleva la marca demoUsuario puesta por este botón? */
  marcadoDemo: boolean;
  /** ¿Tiene rol interno (internal_users/{uid})? Entraría al admin. */
  esInterno: boolean;
  demoCompanyId: string;
};

export type VeredictoDemo = { ok: true; accion: 'crear' | 'restablecer' } | { ok: false; motivo: string };

/**
 * Regla de aislamiento: el correo demo solo se crea si no existe, y solo
 * se restablece si ya es el usuario demo (marca o membresía en la demo) y
 * no tiene ninguna otra empresa ni rol interno. Ante cualquier acceso
 * ajeno se detiene sin tocar nada: nunca se quitan accesos a nadie.
 */
export function evaluarUsuarioDemo(estado: EstadoUsuarioDemo): VeredictoDemo {
  if (!estado.existeEnAuth) return { ok: true, accion: 'crear' };
  if (estado.esInterno) {
    return { ok: false, motivo: `El correo ${DEMO_USUARIO_EMAIL} ya existe con rol interno; no se reutiliza ni se toca.` };
  }
  const otras = [...new Set([...estado.companyIds, ...(estado.activeCompanyId ? [estado.activeCompanyId] : [])])]
    .filter((id) => id && id !== estado.demoCompanyId);
  if (otras.length > 0) {
    return {
      ok: false,
      motivo: `El correo ${DEMO_USUARIO_EMAIL} ya pertenece a ${otras.length} empresa(s) distinta(s) de «${DEMO_NOMBRE}»; no se reutiliza ni se le quitan accesos.`,
    };
  }
  if (!estado.marcadoDemo && !estado.tieneMembresiaDemo) {
    return {
      ok: false,
      motivo: `El correo ${DEMO_USUARIO_EMAIL} ya existe pero no es el usuario demo creado por este panel; no se reutiliza.`,
    };
  }
  return { ok: true, accion: 'restablecer' };
}

/** Membresía única resultante: solo la empresa demo, rol accountant. */
export function membresiaDemoUnica(demoCompanyId: string): { companyIds: string[]; activeCompanyId: string; role: typeof DEMO_USUARIO_ROL } {
  return { companyIds: [demoCompanyId], activeCompanyId: demoCompanyId, role: DEMO_USUARIO_ROL };
}
