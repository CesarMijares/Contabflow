/** Asistente tributario (p66): los cinco pasos en la app real hasta guardar en Configuración fiscal. */
import { test, expect } from '@playwright/test';
import { entrar } from './ayudas';

test('asistente tributario: sugiere régimen y guarda la configuración', async ({ page }) => {
  await entrar(page);
  await page.goto('/configuracion-fiscal/asistente');
  await expect(page.getByRole('heading', { name: 'Configura tu empresa' })).toBeVisible({ timeout: 30_000 });

  // Paso 1: el RUC de la empresa (3.er dígito 9) se reconoce como sociedad.
  const ruc = page.getByLabel('RUC', { exact: true });
  if (await ruc.isEditable()) await ruc.fill('1790012345001');
  await expect(page.getByText('Sociedad privada', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: /Siguiente/ }).click();

  // Paso 2: solo formas jurídicas de sociedad.
  await expect(page.getByRole('button', { name: /Ciudadano con actividad/ })).toHaveCount(0);
  await page.getByRole('button', { name: /Cía\. Ltda\./ }).click();
  await page.getByRole('button', { name: /Siguiente/ }).click();

  // Paso 3: comercio con ingresos medianos → RIMPE Emprendedor.
  await page.getByRole('button', { name: '$20.000 – $300.000' }).click();
  await page.getByRole('button', { name: /Comercio/ }).click();
  await expect(page.getByText(/Régimen sugerido:/)).toContainText('RIMPE – Emprendedor');
  await page.getByRole('button', { name: /Siguiente/ }).click();

  // Paso 4: sin calificaciones.
  await page.getByRole('button', { name: /Siguiente/ }).click();

  // Paso 5: no deja guardar sin confirmar que revisó el RUC.
  const guardar = page.getByRole('button', { name: 'Guardar configuración' });
  await expect(guardar).toBeDisabled();
  await expect(page.getByText('CONTRIBUYENTE RÉGIMEN RIMPE', { exact: true }).first()).toBeVisible();
  await page.getByLabel('Revisé mi RUC y los datos coinciden').check();
  await guardar.click();
  await expect(page).toHaveURL(/\/configuracion-fiscal$/, { timeout: 30_000 });
});
