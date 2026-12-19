/** Nómina (ítem 43): crear un empleado desde la ficha y aprobar el rol del mes. */
import { test, expect } from '@playwright/test';
import { entrar } from './ayudas';

test('nómina: ficha nueva y rol aprobado con su asiento', async ({ page }) => {
  await entrar(page);
  await page.goto('/nomina');
  await page.getByRole('tab', { name: /Empleados/ }).click();
  await page.getByRole('button', { name: /Nuevo empleado/ }).click();
  const ficha = page.getByRole('dialog');
  // Apellidos + nombres forman el nombre «Empleada Navegador E2E» (el RDEP los pide por separado).
  await ficha.getByLabel('Apellidos', { exact: true }).fill('Empleada');
  await ficha.getByLabel('Nombres', { exact: true }).fill('Navegador E2E');
  await ficha.getByLabel('Cédula', { exact: true }).fill('1710034065');
  await ficha.getByLabel('Sueldo mensual').fill('600');
  await ficha.getByLabel('Fecha de ingreso').fill('2024-01-15');
  await ficha.getByRole('button', { name: 'Guardar ficha' }).click();
  await expect(page.getByText('Empleado creado').first()).toBeVisible({ timeout: 30_000 });

  await page.getByRole('tab', { name: /Rol del mes/ }).click();
  await expect(page.getByRole('button', { name: 'Empleada Navegador E2E', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Aprobar rol y contabilizar/ }).click();
  await page.getByRole('button', { name: 'Aprobar y contabilizar' }).click();
  await expect(page.getByText('Rol aprobado').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Aprobado · asiento nomina-/)).toBeVisible();
});
