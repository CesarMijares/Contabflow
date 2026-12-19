/** Flujo crítico 3: formulario 104 del mes con las facturas autorizadas. */
import { test, expect } from '@playwright/test';
import { entrar } from './ayudas';

test('104: carga las facturas autorizadas del mes y genera la declaración', async ({ page }) => {
  await entrar(page);
  await page.goto('/tributos-sri');
  await page.getByRole('button', { name: /Recalcular desde sistema/ }).click();
  await expect(page.getByText(/[1-9]\d* facturas, \d+ compras/)).toBeVisible({ timeout: 60_000 });

  await page.getByRole('button', { name: /Generar declaracion 104/ }).click();
  await expect(page.getByText('Declaracion 104 generada').first()).toBeVisible({ timeout: 60_000 });
});
