/** Comprobantes recibidos (ítem 45): subir el XML de una factura e importarla como gasto. */
import { test, expect } from '@playwright/test';
import { entrar } from './ayudas';
import { invoiceXml } from '../received-fixture';

test('comprobantes recibidos: XML subido, importado como compra de gasto', async ({ page }) => {
  await entrar(page);
  const f = invoiceXml({
    ruc: '1768152560001',
    razonSocial: 'CNT EP NAVEGADOR',
    comprador: '1790012345001',
    fecha: new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10),
    secuencial: 4242,
    lines: [{ codigo: 'INT', descripcion: 'Internet fibra', cantidad: 1, precio: 45, tarifa: 15 }],
  });
  await page.goto('/comprobantes-recibidos');
  await page.locator('input[type="file"]').setInputFiles({ name: 'factura.xml', mimeType: 'text/xml', buffer: Buffer.from(f.xml) });
  await expect(page.getByText('Comprobantes procesados').first()).toBeVisible({ timeout: 60_000 });
  const fila = page.locator('tr', { hasText: 'CNT EP NAVEGADOR' });
  await expect(fila.getByText('Descargado')).toBeVisible();
  await fila.getByRole('checkbox').click();
  await fila.getByLabel(/Tipo de/).selectOption('gasto');
  await fila.getByLabel(/Cuenta de gasto de/).click();
  await page.getByRole('option').first().click();
  await page.getByRole('button', { name: /Importar 1 seleccionada como compras/ }).click();
  await expect(page.getByText('1 compra(s) importada(s)').first()).toBeVisible({ timeout: 60_000 });
  await expect(fila.getByText('Importado')).toBeVisible();
});
