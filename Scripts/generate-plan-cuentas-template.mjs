import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';

const workbook = XLSX.utils.book_new();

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

const guideSheet = XLSX.utils.aoa_to_sheet(guideRows);
const templateSheet = XLSX.utils.aoa_to_sheet(templateRows);

guideSheet['!cols'] = [{ wch: 110 }];
templateSheet['!cols'] = [
  { wch: 16 },
  { wch: 28 },
  { wch: 16 },
  { wch: 18 },
  { wch: 10 },
  { wch: 20 },
  { wch: 40 },
];

XLSX.utils.book_append_sheet(workbook, guideSheet, 'Guia');
XLSX.utils.book_append_sheet(workbook, templateSheet, 'Plantilla');

const outputDir = path.resolve('public', 'plantillas');
fs.mkdirSync(outputDir, { recursive: true });
XLSX.writeFile(workbook, path.join(outputDir, 'plan-de-cuentas-template.xlsx'));
