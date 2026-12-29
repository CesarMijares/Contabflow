/** Flujo crítico 1: registro desde la pantalla pública. */
import { test, expect } from '@playwright/test';
import admin from 'firebase-admin';

test('registro: crea la cuenta y pide verificar el correo', async ({ page }) => {
  const correo = `registro.${Date.now()}@contabflow.test`;
  await page.goto('/signup');
  await page.locator('#name').fill('Persona Registro E2E');
  await page.locator('#email').fill(correo);
  await page.locator('#password').fill(`Reg-${Date.now()}`);
  // El botón queda deshabilitado hasta aceptar Términos y Privacidad (LOPDP).
  await page.locator('#acepta-legal').check();
  await expect(page.getByRole('button', { name: 'Crear cuenta' })).toBeEnabled();
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page).toHaveURL(/\/verificar-correo/, { timeout: 30_000 });

  // La cuenta existe en Auth (emulador) y su perfil quedó creado.
  if (!admin.apps.length) admin.initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? 'demo-contabflow' });
  const u = await admin.auth().getUserByEmail(correo);
  expect(u.emailVerified).toBe(false);
  const perfil = await admin.firestore().collection('users').doc(u.uid).get();
  expect(perfil.exists).toBe(true);
});
