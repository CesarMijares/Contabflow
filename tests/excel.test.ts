/**
 * Lectura y escritura de Excel con ExcelJS (reemplazo de `xlsx`):
 * plantilla de plan de cuentas, archivos maliciosos y exportación del formulario 102.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { ExcelReadError, readSheetObjects, MAX_EXCEL_BYTES } from '../src/lib/excel';
import { buildForm102Workbook, TEMPLATE_PATH } from '../src/lib/form102-excel';

async function libro(filas: unknown[][], hoja = 'Plantilla') {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(hoja);
  filas.forEach((f) => ws.addRow(f));
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

test('la plantilla de plan de cuentas se lee como antes (hoja Plantilla, 5 cuentas)', async () => {
  const buf = new Uint8Array(fs.readFileSync('public/plantillas/plan-de-cuentas-template.xlsx'));
  const filas = await readSheetObjects(buf, { preferredSheet: 'plantilla' });
  assert.equal(filas.length, 5);
  assert.deepEqual(filas[2], {
    codigo: '1101',
    nombre: 'Banco Pichincha',
    tipo: 'Activo',
    codigo_padre: '1100',
    activa: 'Sí',
    acepta_movimientos: 'Sí',
    descripcion: 'Cuenta bancaria principal',
  });
});

test('celdas vacías = "", filas en blanco omitidas, fórmulas y texto enriquecido como valor', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Datos');
  ws.addRow(['codigo', 'nombre', 'saldo']);
  ws.addRow(['1100', 'Bancos', 10]);
  ws.addRow([]);
  ws.addRow(['1200', { richText: [{ text: 'Cuentas ' }, { text: 'por cobrar' }] }, { formula: 'C2*2', result: 20 }]);
  ws.addRow(['1300', '', null]);
  const filas = await readSheetObjects(new Uint8Array(await wb.xlsx.writeBuffer()));
  assert.deepEqual(filas, [
    { codigo: '1100', nombre: 'Bancos', saldo: 10 },
    { codigo: '1200', nombre: 'Cuentas por cobrar', saldo: 20 },
    { codigo: '1300', nombre: '', saldo: '' },
  ]);
});

test('un encabezado "__proto__" no contamina los objetos', async () => {
  const filas = await readSheetObjects(await libro([['__proto__', 'nombre'], [JSON.stringify({ isAdmin: true }), 'x']]));
  assert.equal(({} as Record<string, unknown>).isAdmin, undefined);
  assert.equal((filas[0] as Record<string, unknown>).isAdmin, undefined);
  assert.equal(Object.getPrototypeOf(filas[0]), Object.prototype);
});

test('se rechazan .xls, archivos que no son Excel y archivos de más de 5 MB', async () => {
  await assert.rejects(readSheetObjects(new Uint8Array(10), { fileName: 'viejo.xls' }), ExcelReadError);
  await assert.rejects(readSheetObjects(new TextEncoder().encode('no soy un excel')), ExcelReadError);
  await assert.rejects(readSheetObjects(new Uint8Array(MAX_EXCEL_BYTES + 1)), /5 MB/);
});

test('formulario 102: llena los casilleros junto a su código y agrega resumen y trazabilidad', async () => {
  const template = fs.readFileSync(TEMPLATE_PATH);
  const { buffer, fillResult } = await buildForm102Workbook(
    template,
    {
      formCode: '102',
      periodYear: 2025,
      casilleros: { '832': 12345.67, '839': 234.5, '9999': 1 },
      resumenEjecutivo: { baseImponible: 12345.67, impuestoCausado: 234.5 },
      sourceDetails: [{ code: '4100', name: 'Ventas', amount: 12345.67, casilleros: ['832'], entryIds: ['a', 'b'], lineCount: 2 }],
    },
    { name: 'Ferretería Andina', ruc: '1790012345001' }
  );
  assert.deepEqual(fillResult.filledCodes, ['832', '839']);
  assert.deepEqual(fillResult.missingCodes, ['9999']);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const nombres = wb.worksheets.map((w) => w.name);
  assert.equal(nombres[0], 'Resumen ContabFlow', 'el resumen es la primera pestaña');
  assert.equal(nombres[nombres.length - 1], 'Trazabilidad ContabFlow');

  // En la hoja oficial, el valor queda a la derecha del código 832
  const oficial = wb.getWorksheet(nombres[1])!;
  let valor832: unknown = null;
  oficial.eachRow((row) => {
    row.eachCell((cell, col) => {
      if (String(cell.value).trim() === '832') valor832 = row.getCell(col + 1).value;
    });
  });
  assert.equal(valor832, 12345.67);

  const resumen = wb.getWorksheet('Resumen ContabFlow')!;
  assert.equal(resumen.getCell('B4').value, 'Ferretería Andina');
  assert.equal(resumen.getCell('B16').value, 12345.67);
  assert.equal((resumen.getCell('A1').fill as ExcelJS.FillPattern).fgColor?.argb, 'FF1E61F0', 'los estilos sí se guardan');
});
