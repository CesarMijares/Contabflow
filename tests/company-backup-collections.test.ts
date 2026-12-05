import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { BACKUP_COLLECTIONS, EXCLUIDAS_DEL_RESPALDO } from '../src/lib/company-backup-collections';

/** Todas las subcolecciones de empresa que el código usa (companyRef.collection('x'), …doc(companyId).collection('x')). */
function subcoleccionesDeEmpresa() {
  const nombres = new Set<string>();
  const patron = /(?:companyRef|company\(\)|collection\('companies'\)\s*\.doc\([^)]*\))\s*\.collection\('([A-Za-z_]+)'\)/g;
  const recorrer = (dir: string) => {
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
      const ruta = path.join(dir, entrada.name);
      if (entrada.isDirectory()) recorrer(ruta);
      else if (/\.(ts|tsx)$/.test(entrada.name)) {
        for (const m of fs.readFileSync(ruta, 'utf8').matchAll(patron)) nombres.add(m[1]);
      }
    }
  };
  recorrer(path.join(__dirname, '..', 'src'));
  return [...nombres].sort();
}

describe('respaldo por empresa', () => {
  it('cada subcolección de empresa está en el respaldo o excluida con su motivo', () => {
    const encontradas = subcoleccionesDeEmpresa();
    assert.ok(encontradas.includes('facturas') && encontradas.length > 15, `la búsqueda encontró muy pocas: ${encontradas}`);
    const sinClasificar = encontradas.filter(
      (n) => !(BACKUP_COLLECTIONS as readonly string[]).includes(n) && !(n in EXCLUIDAS_DEL_RESPALDO)
    );
    assert.deepEqual(sinClasificar, [], `Agrégalas a BACKUP_COLLECTIONS o a EXCLUIDAS_DEL_RESPALDO: ${sinClasificar.join(', ')}`);
  });

  it('incluye los comprobantes electrónicos nuevos', () => {
    for (const n of ['retenciones', 'guiasRemision', 'liquidacionesCompra', 'notasCredito', 'notasDebito', 'facturas']) {
      assert.ok((BACKUP_COLLECTIONS as readonly string[]).includes(n), n);
    }
  });

  it('nada está a la vez incluido y excluido', () => {
    assert.deepEqual(BACKUP_COLLECTIONS.filter((n) => n in EXCLUIDAS_DEL_RESPALDO), []);
  });
});

describe('base de Firestore configurable para recuperaciones', () => {
  it('usa (default) sin variable y valida el ID', async () => {
    const { firestoreDatabaseId } = await import('../src/lib/firestore-database');
    assert.equal(firestoreDatabaseId(undefined), '(default)');
    assert.equal(firestoreDatabaseId('  '), '(default)');
    assert.equal(firestoreDatabaseId('(default)'), '(default)');
    assert.equal(firestoreDatabaseId('restauracion-2026-12-05'), 'restauracion-2026-12-05');
    assert.throws(() => firestoreDatabaseId('Restauracion'), /no es un ID de base válido/);
    assert.throws(() => firestoreDatabaseId('ab'), /no es un ID de base válido/);
    assert.throws(() => firestoreDatabaseId('copia_1'), /no es un ID de base válido/);
  });
});
