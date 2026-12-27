/**
 * Formulario 102 (renta personas naturales): cálculo corregido en la fase 1
 * tributaria contra formulario .xls y guía SRI vigentes. Cada test fija los
 * casilleros que antes diferían (gastos personales rotados, relación de
 * dependencia, 6011/6012/6999, conciliación 701–832, liquidación
 * 842/115/855/868/902/999, 840/843/851 y resumen financiero).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import {
  calcularFormulario102,
  calculateForm102PersonalExpenseRebate,
  type Form102Input,
} from '../src/lib/form102';
import { buildForm102Workbook, TEMPLATE_PATH } from '../src/lib/form102-excel';

const baseInput = (): Form102Input => ({
  year: 2025,
  obligadoLlevarContabilidad: false,
  balance: {
    currentAssets: 50000,
    nonCurrentAssets: 30000,
    currentLiabilities: 20000,
    nonCurrentLiabilities: 10000,
    equity: 50000,
    cashAndBanks: 5000,
    inventory: 12000,
    finishedGoodsInventory: 8000,
    ivaCredit: 1000,
    incomeTaxCredit: 500,
    propertyPlantEquipment: 40000,
    land: 15000,
    accumulatedDepreciation: 10000,
    incomeTaxPayable: 2000,
  },
  results: {
    operatingIncome: 100000,
    nonOperatingIncome: 5000,
    costsAndExpenses: 60000,
    nonDeductibleExpenses: 2000,
    employeeProfitShare: 3000,
  },
  overrides: {
    ingresosRelacionDependencia: 20000,
    aportesIessRelacionDependencia: 1800,
    ingresosNoRegistrados: 4000,
    ingresosExentos: 6000,
    deduccionesAdicionales: 1000,
    gastosNoDeduciblesExterior: 500,
    otrasDeduccionesExoneraciones: 2500,
    exoneracion: 100,
    gastosPersonalesEducacion: 3000,
    gastosPersonalesSalud: 2000,
    gastosPersonalesAlimentacion: 4000,
    gastosPersonalesVivienda: 5000,
    gastosPersonalesVestimenta: 1000,
    gastosPersonalesTurismo: 500,
    cargasFamiliares: 2,
    canastaBasicaFamiliar: 800,
    anticipoPagado: 1000,
    retencionesFuente: 2000,
    retencionesRelacionDependencia: 300,
    creditoTributarioAniosAnteriores: 700,
    creditoISD: 900,
    otrosCreditos: 999,
    rimpe: 1200,
    impuestoUnico: 400,
    pagoPrevio: 1000,
    interesMora: 50,
    multa: 25,
  },
});

test('102: gastos personales en su casillero oficial (773 educación, 775 alimentación, 776 vivienda)', () => {
  const { casilleros } = calcularFormulario102(baseInput());
  assert.equal(casilleros['767'], 2);
  assert.equal(casilleros['773'], 3000);
  assert.equal(casilleros['774'], 2000);
  assert.equal(casilleros['775'], 4000);
  assert.equal(casilleros['776'], 5000);
  assert.equal(casilleros['777'], 1000);
  assert.equal(casilleros['796'], 500);
  assert.equal(casilleros['797'], 15500);
  // 781 = 797 + 795
  assert.equal(casilleros['795'], 2500);
  assert.equal(casilleros['781'], 18000);
});

test('102: 741/751/759 solo relación de dependencia; 6011 total y 6012 solo exento; 6999 contable', () => {
  const { casilleros } = calcularFormulario102(baseInput());
  assert.equal(casilleros['741'], 20000);
  assert.equal(casilleros['751'], 1800);
  assert.equal(casilleros['759'], 18200);
  assert.equal(casilleros['6011'], 100000);
  assert.equal(casilleros['6012'], 6000);
  // 6999 incluye exentos y no operacionales; sin dependencia ni no registrados
  assert.equal(casilleros['6999'], 105000);
  assert.equal(casilleros['7999'], 60000);
});

test('102: conciliación 701/703/704/705/706/707/711 → 728 → 749/769 → 832 (GP no resta base)', () => {
  const { casilleros } = calcularFormulario102(baseInput());
  assert.equal(casilleros['701'], 45000);
  assert.equal(casilleros['702'], 0);
  assert.equal(casilleros['703'], 45000);
  assert.equal(casilleros['704'], 3000);
  assert.equal(casilleros['705'], 6000);
  assert.equal(casilleros['706'], 2000);
  assert.equal(casilleros['707'], 500);
  assert.equal(casilleros['711'], 1000);
  // 45000 − 3000 − 6000 + 2000 + 500 − 1000
  assert.equal(casilleros['728'], 37500);
  assert.equal(casilleros['729'], 0);
  assert.equal(casilleros['749'], 41500); // 728 + no registrados
  assert.equal(casilleros['769'], 59700); // 749 + 759
  // 832 = 769 − 795; los gastos personales solo rebajan vía 828
  assert.equal(casilleros['832'], 57200);
});

test('102: liquidación 839/827/828/842/115/855/868/902/999 y créditos 840–851', () => {
  const r = calcularFormulario102(baseInput());
  const c = r.casilleros;
  assert.equal(c['839'], 7691.75); // tabla 2025 sobre 57200
  assert.equal(c['827'], 1200);
  assert.equal(c['828'], 1584); // 18% de mín(15500, 11 × 800)
  assert.equal(c['842'], 7307.75); // 839 + 827 − 828
  assert.equal(c['840'], 1000); // no obligado
  assert.equal(c['1112'], 0);
  assert.equal(c['843'], 0); // no se registra desde 2010
  assert.equal(c['845'], 2000);
  assert.equal(c['846'], 300);
  assert.equal(c['850'], 700);
  assert.equal(c['851'], 0); // ISD generado hasta 2024; ejercicio 2025
  assert.equal(c['110'], 100);
  assert.equal(c['115'], 3207.75); // 842 − 110 − (1000+2000+300+700)
  assert.equal(c['855'], 3207.75);
  assert.equal(c['856'], 0);
  assert.equal(c['868'], 3607.75); // 855 + impuesto único
  assert.equal(c['869'], 0);
  assert.equal(c['890'], 1000);
  assert.equal(c['902'], 2607.75); // 868 − 890
  assert.equal(c['903'], 50);
  assert.equal(c['904'], 25);
  assert.equal(c['999'], 2682.75); // 902 + 903 + 904
  // otrosCreditos sin casillero: fuera del saldo y con aviso
  assert.ok(r.validaciones.advertencias.some((a) => a.includes('Otros créditos')));
  assert.ok(r.validaciones.advertencias.some((a) => a.includes('851')));
  assert.equal(r.resumen.totalPagar, 2682.75);
  assert.equal(r.resumen.creditosAplicados, 4000);
});

test('102: balance sin totales en casilleros de detalle (333/350) y totales en 349/379/439', () => {
  const { casilleros } = calcularFormulario102(baseInput());
  assert.equal(casilleros['333'], 8000); // solo terminados/mercaderías
  assert.equal(casilleros['349'], 50000);
  assert.equal(casilleros['350'], 15000); // solo terrenos
  assert.equal(casilleros['361'], 10000);
  assert.equal(casilleros['379'], 30000); // PPE neto total
  assert.equal(casilleros['439'], 30000);
  assert.equal(casilleros['499'], 80000);
  assert.equal(casilleros['599'], 30000);
  assert.equal(casilleros['699'], 80000);

  const sinDesglose = baseInput();
  sinDesglose.balance.finishedGoodsInventory = undefined;
  sinDesglose.balance.land = undefined;
  const r = calcularFormulario102(sinDesglose);
  assert.equal(r.casilleros['333'], 0);
  assert.equal(r.casilleros['350'], 0);
  assert.equal(r.casilleros['379'], 30000);
  assert.ok(r.validaciones.advertencias.some((a) => a.includes('333')));
  assert.ok(r.validaciones.advertencias.some((a) => a.includes('350')));
});

test('102: resumen financiero 1005/1010/1020/1065/1099 con conceptos del formulario', () => {
  const { casilleros } = calcularFormulario102(baseInput());
  assert.equal(casilleros['1005'], 100000);
  assert.equal(casilleros['1010'], 4000); // operacionales no registrados
  assert.equal(casilleros['1020'], 60000); // costos operacionales registrados
  assert.equal(casilleros['1065'], 45000);
  assert.equal(casilleros['1099'], 34308.25); // 1065 − 704 − 839
});

test('102: pérdida de la actividad no compensa la renta de relación de dependencia', () => {
  const r = calcularFormulario102({
    year: 2025,
    obligadoLlevarContabilidad: false,
    balance: {
      currentAssets: 0,
      nonCurrentAssets: 0,
      currentLiabilities: 0,
      nonCurrentLiabilities: 0,
      equity: 0,
    },
    results: { operatingIncome: 10000, costsAndExpenses: 30000 },
    overrides: {
      ingresosRelacionDependencia: 30000,
      retencionesFuente: 5000,
    },
  });
  const c = r.casilleros;
  assert.equal(c['701'], 0);
  assert.equal(c['702'], 20000);
  assert.equal(c['728'], 0);
  assert.equal(c['729'], 20000);
  assert.equal(c['749'], 0);
  assert.equal(c['759'], 30000);
  assert.equal(c['769'], 30000);
  assert.equal(c['832'], 30000);
  assert.equal(c['839'], 1934.7);
  assert.equal(c['842'], 1934.7);
  assert.equal(c['115'], 0);
  assert.equal(c['855'], 0);
  assert.equal(c['856'], 3065.3);
  assert.equal(c['868'], 0);
  assert.equal(c['869'], 3065.3);
  assert.equal(c['902'], 0);
  assert.equal(c['999'], 0);
});

test('102: rebaja 828 — título personal 20 canastas, carga con discapacidad 100, sin cargas 7', () => {
  const comun = { impuestoCausado: 100000, gastosPersonales: 100000, year: 2025, canastaBasicaFamiliar: 800 };
  const titulo = calculateForm102PersonalExpenseRebate({
    ...comun,
    aplicaTituloPersonalDiscapacidadEnfermedad: true,
  });
  assert.equal(titulo.canastasAplicadas, 20);
  assert.equal(titulo.limiteGastosPersonales, 16000);
  assert.equal(titulo.value, 2880);

  const carga = calculateForm102PersonalExpenseRebate({
    ...comun,
    aplicaDiscapacidadEnfermedad: true,
    aplicaTituloPersonalDiscapacidadEnfermedad: true,
  });
  assert.equal(carga.canastasAplicadas, 100);
  assert.equal(carga.value, 14400);

  const sinCargas = calculateForm102PersonalExpenseRebate({ ...comun, cargasFamiliares: 0 });
  assert.equal(sinCargas.canastasAplicadas, 7);
  assert.equal(sinCargas.value, 1008);

  // La rebaja nunca supera el impuesto causado consolidado
  const tope = calculateForm102PersonalExpenseRebate({
    ...comun,
    impuestoCausado: 500,
    aplicaDiscapacidadEnfermedad: true,
  });
  assert.equal(tope.value, 500);
  const manual = calculateForm102PersonalExpenseRebate({
    ...comun,
    impuestoCausado: 500,
    rebajaManual: 900,
  });
  assert.equal(manual.value, 500);
  assert.equal(manual.source, 'manual');
});

test('102: anticipo 840 solo no obligados; obligado va a 1112 y 843 siempre 0', () => {
  const comun: Form102Input = {
    year: 2025,
    balance: {
      currentAssets: 0,
      nonCurrentAssets: 0,
      currentLiabilities: 0,
      nonCurrentLiabilities: 0,
      equity: 0,
    },
    results: { operatingIncome: 20000, costsAndExpenses: 0 },
    overrides: { anticipoPagado: 5000 },
  };

  const obligado = calcularFormulario102({ ...comun, obligadoLlevarContabilidad: true });
  assert.equal(obligado.casilleros['839'], 626.64);
  assert.equal(obligado.casilleros['840'], 0);
  assert.equal(obligado.casilleros['1112'], 5000);
  assert.equal(obligado.casilleros['843'], 0);
  assert.equal(obligado.casilleros['115'], 0);
  assert.equal(obligado.casilleros['869'], 4373.36);

  const noObligado = calcularFormulario102({ ...comun, obligadoLlevarContabilidad: false });
  assert.equal(noObligado.casilleros['840'], 5000);
  assert.equal(noObligado.casilleros['1112'], 0);
  assert.equal(noObligado.casilleros['843'], 0);

  const sinPerfil = calcularFormulario102(comun);
  assert.equal(sinPerfil.casilleros['840'], 5000);
  assert.ok(
    sinPerfil.validaciones.advertencias.some((a) => a.includes('obligado a llevar contabilidad'))
  );
});

test('102: crédito ISD 851 se acredita en 2024 y no en ejercicios posteriores', () => {
  const r = calcularFormulario102({
    year: 2024,
    obligadoLlevarContabilidad: false,
    balance: {
      currentAssets: 0,
      nonCurrentAssets: 0,
      currentLiabilities: 0,
      nonCurrentLiabilities: 0,
      equity: 0,
    },
    results: { operatingIncome: 20000, costsAndExpenses: 0 },
    overrides: { creditoISD: 300 },
  });
  assert.equal(r.casilleros['851'], 300);
  assert.equal(r.casilleros['115'], r.casilleros['842'] - 300);
});

test('102: Galápagos sin IPCEG y rebaja manual quedan como ajuste visible con aviso', () => {
  const input = baseInput();
  input.overrides = {
    ...input.overrides,
    aplicaGalapagos: true,
    rebajaGastosPersonalesManual: 100,
  };
  const r = calcularFormulario102(input);
  assert.equal(r.casilleros['798'], 1);
  assert.equal(r.casilleros['828'], 100);
  assert.ok(r.validaciones.advertencias.some((a) => a.includes('IPCEG')));
  assert.ok(r.validaciones.advertencias.some((a) => a.includes('ajuste manual')));
});

test('102: hoja resumen del Excel etiqueta 767/773/775/776 según el formulario oficial', async () => {
  const { casilleros } = calcularFormulario102(baseInput());
  const { buffer } = await buildForm102Workbook(fs.readFileSync(TEMPLATE_PATH), {
    periodYear: 2025,
    casilleros,
    resumenEjecutivo: {},
  }, { name: 'Prueba' });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const resumen = wb.getWorksheet('Resumen ContabFlow');
  assert.ok(resumen);
  const etiquetas = new Map<string, number>();
  resumen.eachRow((row) => {
    const etiqueta = String(row.getCell(1).value ?? '');
    const codigo = etiqueta.split(' ')[0];
    if (/^\d+$/.test(codigo)) etiquetas.set(etiqueta, Number(row.getCell(2).value));
  });
  assert.equal(etiquetas.get('767 Número de cargas familiares'), 2);
  assert.equal(etiquetas.get('773 Educación, arte y cultura'), 3000);
  assert.equal(etiquetas.get('775 Alimentación'), 4000);
  assert.equal(etiquetas.get('776 Vivienda'), 5000);
});
