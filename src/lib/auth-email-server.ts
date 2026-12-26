import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, rawAdminAuth } from '@/lib/firebase-admin';
import { siteUrl } from '@/lib/site-url';
import {
  processAuthEmailRequest,
  sendAuthEmail,
  type AuthEmailDeps,
  type AuthEmailKind,
  type AuthEmailOutcome,
} from '@/lib/auth-email';

/**
 * Cableado servidor de los correos de autenticación por Resend.
 * La auditoría guarda solo el hash del correo y el resultado: nunca enlaces,
 * códigos ni tokens.
 */

const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 40);

export function authEmailDeps(ip: string): AuthEmailDeps {
  return {
    getUserByEmail: async (email) => {
      try {
        const user = await rawAdminAuth.getUserByEmail(email);
        return {
          email: user.email ?? email,
          emailVerified: Boolean(user.emailVerified),
          disabled: Boolean(user.disabled),
        };
      } catch (error: any) {
        if (error?.code === 'auth/user-not-found') return null;
        throw error;
      }
    },
    generateLink: (kind, email) => {
      const settings = { url: `${siteUrl()}/auth/action`, handleCodeInApp: false };
      return kind === 'clave'
        ? rawAdminAuth.generatePasswordResetLink(email, settings)
        : rawAdminAuth.generateEmailVerificationLink(email, settings);
    },
    send: (kind, email, link) => sendAuthEmail(kind, email, link),
    audit: async (kind: AuthEmailKind, email: string, outcome: AuthEmailOutcome) => {
      await adminDb.collection('auth_email_audit').add({
        kind,
        emailHash: hash(email),
        ipHash: hash(ip),
        outcome,
        createdAt: FieldValue.serverTimestamp(),
      });
    },
  };
}

export function processAuthEmail(kind: AuthEmailKind, email: string, ip: string) {
  return processAuthEmailRequest(kind, email, siteUrl(), authEmailDeps(ip));
}
