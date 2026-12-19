/** Guía de primeros pasos y centro de ayuda (ítem 51). */
import { test, expect } from '@playwright/test';
import { entrar } from './ayudas';

test('guía en el Resumen y centro de ayuda con búsqueda', async ({ page }) => {
  await entrar(page);
  await page.goto('/dashboard');
  const guia = page.getByRole('region', { name: 'Guía de primeros pasos' });
  await expect(guia.getByText(/Tu camino a la primera factura autorizada|Ya facturas en producción/)).toBeVisible({ timeout: 30_000 });
  await guia.getByRole('button', { name: /Firma electrónica/ }).click();
  await guia.getByRole('button', { name: '¿Cómo se hace?' }).click();
  const ayuda = page.getByRole('complementary', { name: 'Centro de ayuda' });
  await expect(ayuda.getByRole('heading', { name: 'Sube tu firma electrónica (.p12)' })).toBeVisible();
  await ayuda.getByRole('button', { name: '← Volver' }).click();
  await ayuda.getByLabel('Buscar en la ayuda').fill('decimo');
  await expect(ayuda.getByRole('button', { name: /Décimos mensuales o acumulados/ })).toBeVisible();
});
