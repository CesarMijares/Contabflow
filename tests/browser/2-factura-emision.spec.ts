/** Flujo crítico 2: crear una factura y emitirla al SRI (simulado: autoriza). */
import { test, expect } from '@playwright/test';
import { entrar, elegir } from './ayudas';

test('factura: se crea desde el formulario y queda AUTORIZADA', async ({ page }) => {
  const s = await entrar(page);
  await page.goto('/facturacion');
  await page.getByRole('button', { name: /Nueva Factura/i }).first().click();
  const dialogo = page.getByRole('dialog');
  await expect(dialogo.getByText('Nueva Factura')).toBeVisible();

  await elegir(page, dialogo.getByRole('combobox').filter({ hasText: 'Seleccionar cliente' }), s.cliente);
  await elegir(page, dialogo.getByRole('combobox').filter({ hasText: 'Seleccionar producto' }), s.producto);

  await dialogo.getByRole('button', { name: /Guardar y emitir al SRI/ }).click();
  await expect(page.getByText(/Estado SRI: AUTORIZADO/).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('AUTORIZADO').first()).toBeVisible();
});
