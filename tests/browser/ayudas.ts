import { expect, type Page } from '@playwright/test';
import { leerSemilla } from './datos';

/** Entra con la dueña de la semilla. El recorrido guiado se marca como visto para que no tape la pantalla. */
export async function entrar(page: Page) {
  const s = leerSemilla();
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('contabflow-interactive-tour-v1', 'completed');
    } catch {
      /* sin almacenamiento */
    }
  });
  await page.goto('/login');
  await page.locator('#email').fill(s.email);
  await page.locator('#password').fill(s.password);
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
  return s;
}

/** Elige una opción de un SearchableSelect (combobox + lista de comandos). */
export async function elegir(page: Page, combobox: ReturnType<Page['getByRole']>, texto: string) {
  await combobox.click();
  await page.getByRole('option', { name: new RegExp(texto) }).first().click();
}
