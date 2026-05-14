export type Form102TaxTableRow = {
  basicFraction: number;
  excessTo: number | null;
  basicTax: number;
  excessRate: number;
};

export type Form102Overrides = {
  ingresosRelacionDependencia?: number;
  ingresosNoRegistrados?: number;
  ingresosExentos?: number;
  deduccionesAdicionales?: number;
  gastosPersonales?: number;
  gastosPersonalesVivienda?: number;
  gastosPersonalesSalud?: number;
  gastosPersonalesEducacion?: number;
  gastosPersonalesAlimentacion?: number;
  gastosPersonalesVestimenta?: number;
  gastosPersonalesTurismo?: number;
  cargasFamiliares?: number;
  aplicaDiscapacidadEnfermedad?: boolean;
  aplicaTituloPersonalDiscapacidadEnfermedad?: boolean;
  aplicaGalapagos?: boolean;
  canastaBasicaFamiliar?: number;
  rebajaGastosPersonalesManual?: number;
  rimpe?: number;
  impuestoUnico?: number;
  anticipoPagado?: number;
  retencionesFuente?: number;
  retencionesRelacionDependencia?: number;
  creditoTributarioAniosAnteriores?: number;
  creditoISD?: number;
  otrosCreditos?: number;
};

export type Form102Input = {
  year: number;
  balance: {
    currentAssets: number;
    nonCurrentAssets: number;
    currentLiabilities: number;
    nonCurrentLiabilities: number;
    equity: number;
    cashAndBanks?: number;
    inventory?: number;
    ivaCredit?: number;
    incomeTaxCredit?: number;
    propertyPlantEquipment?: number;
    accumulatedDepreciation?: number;
    incomeTaxPayable?: number;
  };
  results: {
    operatingIncome: number;
    nonOperatingIncome?: number;
    costsAndExpenses: number;
    nonDeductibleExpenses?: number;
    employeeProfitShare?: number;
  };
  overrides?: Form102Overrides;
};

export type Form102Result = {
  year: number;
  taxTableYear: number;
  casilleros: Record<string, number>;
  resumen: {
    totalIngresos: number;
    costosGastos: number;
    baseImponible: number;
    impuestoCausado: number;
    rebajaGastosPersonales: number;
    gastosPersonalesAplicados: number;
    limiteGastosPersonales: number;
    canastasAplicadas: number;
    creditosAplicados: number;
    impuestoRentaPagar: number;
    saldoFavorContribuyente: number;
    totalPagar: number;
  };
  validaciones: {
    errores: string[];
    advertencias: string[];
  };
};

const money = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
};

const positive = (value: unknown) => Math.max(money(value), 0);

export const FORM102_TAX_TABLES: Record<number, Form102TaxTableRow[]> = {
  2025: [
    { basicFraction: 0, excessTo: 12081, basicTax: 0, excessRate: 0 },
    { basicFraction: 12081, excessTo: 15387, basicTax: 0, excessRate: 0.05 },
    { basicFraction: 15387, excessTo: 19978, basicTax: 165, excessRate: 0.1 },
    { basicFraction: 19978, excessTo: 26422, basicTax: 624, excessRate: 0.12 },
    { basicFraction: 26422, excessTo: 34770, basicTax: 1398, excessRate: 0.15 },
    { basicFraction: 34770, excessTo: 46089, basicTax: 2650, excessRate: 0.2 },
    { basicFraction: 46089, excessTo: 61359, basicTax: 4914, excessRate: 0.25 },
    { basicFraction: 61359, excessTo: 81817, basicTax: 8731, excessRate: 0.3 },
    { basicFraction: 81817, excessTo: 108810, basicTax: 14869, excessRate: 0.35 },
    { basicFraction: 108810, excessTo: null, basicTax: 24316, excessRate: 0.37 },
  ],
  2026: [
    { basicFraction: 0, excessTo: 12208, basicTax: 0, excessRate: 0 },
    { basicFraction: 12208, excessTo: 15549, basicTax: 0, excessRate: 0.05 },
    { basicFraction: 15549, excessTo: 20188, basicTax: 167, excessRate: 0.1 },
    { basicFraction: 20188, excessTo: 26700, basicTax: 631, excessRate: 0.12 },
    { basicFraction: 26700, excessTo: 35136, basicTax: 1412, excessRate: 0.15 },
    { basicFraction: 35136, excessTo: 46575, basicTax: 2678, excessRate: 0.2 },
    { basicFraction: 46575, excessTo: 62005, basicTax: 4965, excessRate: 0.25 },
    { basicFraction: 62005, excessTo: 82679, basicTax: 8823, excessRate: 0.3 },
    { basicFraction: 82679, excessTo: 109956, basicTax: 15025, excessRate: 0.35 },
    { basicFraction: 109956, excessTo: null, basicTax: 24572, excessRate: 0.37 },
  ],
};

export const FORM102_BASIC_FAMILY_BASKET: Record<number, number> = {
  2025: 798.31,
  2026: 821.8,
};

const FORM102_FAMILY_LOAD_BASKETS: Record<number, number> = {
  0: 7,
  1: 9,
  2: 11,
  3: 14,
  4: 17,
  5: 20,
};

export function getForm102TaxTable(year: number) {
  if (FORM102_TAX_TABLES[year]) {
    return { year, table: FORM102_TAX_TABLES[year] };
  }

  const years = Object.keys(FORM102_TAX_TABLES)
    .map(Number)
    .sort((a, b) => b - a);
  const fallbackYear = years.find((candidate) => candidate <= year) ?? years[0];
  return { year: fallbackYear, table: FORM102_TAX_TABLES[fallbackYear] };
}

export function calculateForm102IncomeTax(baseImponible: number, year: number) {
  const { year: taxTableYear, table } = getForm102TaxTable(year);
  const base = positive(baseImponible);
  const row =
    table.find(
      (item) =>
        base >= item.basicFraction && (item.excessTo === null || base < item.excessTo)
    ) ?? table[table.length - 1];

  return {
    taxTableYear,
    row,
    value: money(row.basicTax + Math.max(base - row.basicFraction, 0) * row.excessRate),
  };
}

export function calculateForm102PersonalExpenseRebate(input: {
  impuestoCausado: number;
  gastosPersonales?: number;
  year: number;
  cargasFamiliares?: number;
  aplicaDiscapacidadEnfermedad?: boolean;
  canastaBasicaFamiliar?: number;
  rebajaManual?: number;
}) {
  if (input.rebajaManual !== undefined) {
    const value = Math.min(positive(input.rebajaManual), positive(input.impuestoCausado));
    return {
      value,
      gastosPersonalesAplicados: positive(input.gastosPersonales),
      limiteGastosPersonales: positive(input.gastosPersonales),
      canastasAplicadas: 0,
      canastaBasicaFamiliar: positive(input.canastaBasicaFamiliar),
      source: 'manual' as const,
    };
  }

  const cargas = Math.max(Math.floor(positive(input.cargasFamiliares)), 0);
  const canastas = input.aplicaDiscapacidadEnfermedad
    ? 100
    : FORM102_FAMILY_LOAD_BASKETS[Math.min(cargas, 5)] ?? 20;
  const canastaBasicaFamiliar = positive(
    input.canastaBasicaFamiliar || FORM102_BASIC_FAMILY_BASKET[input.year]
  );
  const limiteGastosPersonales = money(canastaBasicaFamiliar * canastas);
  const gastosPersonalesAplicados = Math.min(
    positive(input.gastosPersonales),
    limiteGastosPersonales
  );
  const calculated = money(gastosPersonalesAplicados * 0.18);

  return {
    value: Math.min(calculated, positive(input.impuestoCausado)),
    gastosPersonalesAplicados,
    limiteGastosPersonales,
    canastasAplicadas: canastas,
    canastaBasicaFamiliar,
    source: 'auto' as const,
  };
}

export function calcularFormulario102(input: Form102Input): Form102Result {
  const overrides = input.overrides ?? {};
  const totalAssets = positive(input.balance.currentAssets) + positive(input.balance.nonCurrentAssets);
  const totalLiabilities =
    positive(input.balance.currentLiabilities) + positive(input.balance.nonCurrentLiabilities);
  const liabilitiesAndEquity = totalLiabilities + positive(input.balance.equity);

  const ingresosGravados =
    positive(input.results.operatingIncome) +
    positive(input.results.nonOperatingIncome) +
    positive(overrides.ingresosRelacionDependencia) +
    positive(overrides.ingresosNoRegistrados);
  const totalIngresos = Math.max(ingresosGravados - positive(overrides.ingresosExentos), 0);
  const costosGastos = positive(input.results.costsAndExpenses);
  const baseImponible = Math.max(
    totalIngresos -
      costosGastos -
      positive(input.results.employeeProfitShare) -
      positive(overrides.deduccionesAdicionales) +
      positive(input.results.nonDeductibleExpenses),
    0
  );

  const gastosPersonalesDetallados =
    positive(overrides.gastosPersonalesVivienda) +
    positive(overrides.gastosPersonalesSalud) +
    positive(overrides.gastosPersonalesEducacion) +
    positive(overrides.gastosPersonalesAlimentacion) +
    positive(overrides.gastosPersonalesVestimenta) +
    positive(overrides.gastosPersonalesTurismo);
  const gastosPersonales =
    gastosPersonalesDetallados > 0 ? gastosPersonalesDetallados : positive(overrides.gastosPersonales);

  const tax = calculateForm102IncomeTax(baseImponible, input.year);
  const rebaja = calculateForm102PersonalExpenseRebate({
    impuestoCausado: tax.value,
    gastosPersonales,
    year: input.year,
    cargasFamiliares: overrides.cargasFamiliares,
    aplicaDiscapacidadEnfermedad:
      overrides.aplicaDiscapacidadEnfermedad ||
      overrides.aplicaTituloPersonalDiscapacidadEnfermedad,
    canastaBasicaFamiliar: overrides.canastaBasicaFamiliar,
    rebajaManual: overrides.rebajaGastosPersonalesManual,
  });
  const rebajaGastosPersonales = rebaja.value;
  const impuestoLuegoRebaja = Math.max(tax.value - rebajaGastosPersonales, 0);
  const creditosAplicados =
    positive(overrides.anticipoPagado) +
    positive(overrides.retencionesFuente) +
    positive(overrides.retencionesRelacionDependencia) +
    positive(overrides.creditoTributarioAniosAnteriores) +
    positive(overrides.creditoISD) +
    positive(overrides.otrosCreditos);
  const saldo = money(impuestoLuegoRebaja + positive(overrides.rimpe) + positive(overrides.impuestoUnico) - creditosAplicados);
  const impuestoRentaPagar = Math.max(saldo, 0);
  const saldoFavorContribuyente = Math.max(-saldo, 0);

  const casilleros: Record<string, number> = {
    '311': positive(input.balance.cashAndBanks),
    '327': positive(input.balance.ivaCredit),
    '328': positive(input.balance.incomeTaxCredit),
    '333': positive(input.balance.inventory),
    '349': positive(input.balance.currentAssets),
    '350': positive(input.balance.propertyPlantEquipment),
    '361': positive(input.balance.accumulatedDepreciation),
    '379': positive(input.balance.propertyPlantEquipment) - positive(input.balance.accumulatedDepreciation),
    '439': positive(input.balance.nonCurrentAssets),
    '499': totalAssets,
    '526': positive(input.balance.incomeTaxPayable),
    '539': positive(input.balance.currentLiabilities),
    '569': positive(input.balance.nonCurrentLiabilities),
    '599': totalLiabilities,
    '698': positive(input.balance.equity),
    '699': liabilitiesAndEquity,
    '701': Math.max(totalIngresos - costosGastos, 0),
    '703': Math.max(totalIngresos - costosGastos, 0),
    '704': positive(input.results.employeeProfitShare),
    '706': positive(input.results.nonDeductibleExpenses),
    '711': positive(overrides.deduccionesAdicionales),
    '728': baseImponible,
    '741': totalIngresos,
    '6012': positive(input.results.operatingIncome),
    '6999': totalIngresos,
    '751': costosGastos,
    '759': Math.max(totalIngresos - costosGastos, 0),
    '767': positive(overrides.cargasFamiliares),
    '768': overrides.aplicaDiscapacidadEnfermedad ? 1 : 0,
    '771': overrides.aplicaTituloPersonalDiscapacidadEnfermedad ? 1 : 0,
    '773': positive(overrides.gastosPersonalesVivienda),
    '774': positive(overrides.gastosPersonalesSalud),
    '775': positive(overrides.gastosPersonalesEducacion),
    '776': positive(overrides.gastosPersonalesAlimentacion),
    '777': positive(overrides.gastosPersonalesVestimenta),
    '796': positive(overrides.gastosPersonalesTurismo),
    '797': money(gastosPersonales),
    '798': overrides.aplicaGalapagos ? 1 : 0,
    '781': money(gastosPersonales + positive(overrides.deduccionesAdicionales)),
    '832': baseImponible,
    '839': tax.value,
    '827': positive(overrides.rimpe),
    '828': rebajaGastosPersonales,
    '115': tax.value,
    '840': positive(overrides.anticipoPagado),
    '842': impuestoLuegoRebaja,
    '843': Math.max(positive(overrides.anticipoPagado) - impuestoLuegoRebaja, 0),
    '845': positive(overrides.retencionesFuente),
    '846': positive(overrides.retencionesRelacionDependencia),
    '850': positive(overrides.creditoTributarioAniosAnteriores),
    '851': positive(overrides.creditoISD),
    '855': impuestoRentaPagar,
    '856': saldoFavorContribuyente,
    '868': impuestoRentaPagar,
    '869': saldoFavorContribuyente,
    '902': impuestoRentaPagar,
    '999': impuestoRentaPagar,
    '1005': positive(input.results.operatingIncome),
    '1010': positive(input.results.nonOperatingIncome),
    '1020': costosGastos,
    '1099': money(positive(input.results.operatingIncome) + positive(input.results.nonOperatingIncome) - costosGastos),
  };

  const errores: string[] = [];
  const advertencias: string[] = [];

  if (Math.abs(totalAssets - liabilitiesAndEquity) > 0.01) {
    advertencias.push('El balance general no cuadra exactamente entre activos y pasivo más patrimonio.');
  }

  if (tax.taxTableYear !== input.year) {
    advertencias.push(`No hay tabla configurada para ${input.year}; se usó la tabla ${tax.taxTableYear}.`);
  }

  if (baseImponible === 0 && totalIngresos > 0) {
    advertencias.push('La base imponible quedó en cero por costos, gastos o deducciones.');
  }

  if (gastosPersonales > 0 && rebaja.canastaBasicaFamiliar === 0 && rebaja.source === 'auto') {
    advertencias.push(
      'No hay canasta básica familiar configurada para calcular automáticamente la rebaja de gastos personales.'
    );
  }

  return {
    year: input.year,
    taxTableYear: tax.taxTableYear,
    casilleros,
    resumen: {
      totalIngresos: money(totalIngresos),
      costosGastos: money(costosGastos),
      baseImponible: money(baseImponible),
      impuestoCausado: money(tax.value),
      rebajaGastosPersonales: money(rebajaGastosPersonales),
      gastosPersonalesAplicados: money(rebaja.gastosPersonalesAplicados),
      limiteGastosPersonales: money(rebaja.limiteGastosPersonales),
      canastasAplicadas: money(rebaja.canastasAplicadas),
      creditosAplicados: money(creditosAplicados),
      impuestoRentaPagar: money(impuestoRentaPagar),
      saldoFavorContribuyente: money(saldoFavorContribuyente),
      totalPagar: money(impuestoRentaPagar),
    },
    validaciones: { errores, advertencias },
  };
}
