import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';

const workbook = new ExcelJS.Workbook();
workbook.creator = 'ContabFlow';

const guideRows = [
  ['Carga masiva de Plan de Cuentas'],
  [],
  ['Instrucciones'],
  ['1. No cambies los nombres de las columnas de la hoja "Plantilla".'],
  ['2. El tipo debe ser uno de estos valores: Activo, Pasivo, Patrimonio, Ingreso, Gasto.'],
  ['3. codigo_padre es opcional. Debe contener el código de la cuenta padre.'],
  ['4. activa acepta Sí / No. Si se omite, se toma como Sí.'],
  ['5. acepta_movimientos acepta Sí / No. Si se omite, se toma como Sí.'],
  ['6. Guarda el archivo en formato .xlsx y súbelo desde la pantalla Plan de Cuentas.'],
  [],
  ['Columnas requeridas'],
  ['codigo', 'nombre', 'tipo', 'codigo_padre', 'activa', 'acepta_movimientos', 'descripcion'],
];

const templateRows = [
  ['codigo', 'nombre', 'tipo', 'codigo_padre', 'activa', 'acepta_movimientos', 'descripcion'],
  ['1000', 'Activo', 'Activo', '', 'Sí', 'No', 'Cuenta de grupo para activos'],
  ['1100', 'Bancos', 'Activo', '1000', 'Sí', 'No', 'Cuenta de grupo para bancos'],
  ['1101', 'Banco Pichincha', 'Activo', '1100', 'Sí', 'Sí', 'Cuenta bancaria principal'],
  ['2000', 'Pasivo', 'Pasivo', '', 'Sí', 'No', 'Cuenta de grupo para pasivos'],
  ['2100', 'Cuentas por pagar', 'Pasivo', '2000', 'Sí', 'Sí', 'Obligaciones con proveedores'],
];

const guideSheet = workbook.addWorksheet('Guia');
guideRows.forEach((row) => guideSheet.addRow(row));
guideSheet.getColumn(1).width = 110;
guideSheet.getRow(1).font = { bold: true, size: 14 };

const templateSheet = workbook.addWorksheet('Plantilla');
templateRows.forEach((row) => templateSheet.addRow(row));
[16, 28, 16, 18, 10, 20, 40].forEach((width, i) => {
  templateSheet.getColumn(i + 1).width = width;
});
templateSheet.getRow(1).font = { bold: true };

const outputDir = path.resolve('public', 'plantillas');
fs.mkdirSync(outputDir, { recursive: true });
await workbook.xlsx.writeFile(path.join(outputDir, 'plan-de-cuentas-template.xlsx'));
