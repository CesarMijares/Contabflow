/**
 * Formulario 102 (Impuesto a la Renta personas naturales) — cálculo.
 *
 * Corregido en la fase 1 tributaria (2026-12-26) contra el formulario .xls y
 * la guía de llenado vigentes del SRI (contraste casillero por casillero).
 * Estructura aplicada:
 * - Ingresos contables: 6011 ventas totales, 6012 solo valor exento,
 *   6999 total ingresos contables (incluye exentos; sin relación de
 *   dependencia ni no registrados), 7999 total costos y gastos.
 * - Conciliación: 701 utilidad / 702 pérdida (6999 − 7999), 703 base de
 *   participación (= 701; el detalle de ajustes de la guía quedó pendiente),
 *   704 participación, 705 rentas exentas, 706/707 no deducibles locales y
 *   del exterior, 711 deducciones adicionales → 728 utilidad gravable
 *   (729 pérdida sujeta a amortización si el resultado es negativo).
 * - 749 = 728 + ingresos no registrados; relación de dependencia aparte:
 *   741 sueldos, 751 aportes personales al IESS, 759 = 741 − 751 (no
 *   compensa pérdidas de la actividad); 769 = 749 + 759.
 * - Gastos personales: 773 educación/arte/cultura, 774 salud,
 *   775 alimentación, 776 vivienda, 777 vestimenta, 796 turismo, 797 total.
 *   781 = 797 + 795 (otras deducciones/exoneraciones). Desde 2022 los gastos
 *   personales no reducen la base: solo la rebaja 828; por eso
 *   832 = 769 − 795.
 * - Liquidación: 839 tabla progresiva, 827 RIMPE Emprendedores (manual;
 *   cálculo 197/864 diferido), 828 rebaja GP, 842 = 839 + 827 − 828,
 *   115 subtotal tras exoneración 110 y créditos 840/1112/845/846/850/851,
 *   855 = 115, 868 = 855 + impuesto único (bloques IRU 857–863 y RIMPE
 *   Negocios Populares 864–867 diferidos), 856/869 saldo a favor,
 *   902 = 868 − 890 pago previo, 999 = 902 + 903 interés + 904 multa.
 * - 840 anticipo solo para no obligados a llevar contabilidad; para
 *   obligados el anticipo voluntario va en 1112. 843 no se registra desde
 *   2010 (salvo Decreto 570 de 2018, diferido): queda en 0.
 * - 851 crédito ISD generado hasta 2024: en ejercicios posteriores no se
 *   acredita (capturar el año de generación queda diferido).
 *
 * Diferido (exige captura nueva, no se inventa): diferidos 720–723, IRU,
 * RIMPE 197/864–867, bloques 857–863, detalle 782–794, IPCEG Galápagos en
 * 828, desglose de balance 312–343/351–360/362–432/511–535/541–564,
 * detalle de ingresos 6013–6162 y de costos 7010–7613, exclusión de
 * arrastre 848/1114/854/1117 en 869. Pendientes de fuente, sin tocar:
 * tabla progresiva y canasta básica codificadas, formato Sí/No de
 * 768/771/798 y vigencia del resumen financiero 1005–1099.
 */

export type Form102TaxTableRow = {
  basicFraction: number;
  excessTo: number | null;
  basicTax: number;
  excessRate: number;
};

export type Form102Overrides = {
  /** 741: sueldos, salarios e indemnizaciones en relación de dependencia. */
  ingresosRelacionDependencia?: number;
  /** 751: aportes personales al IESS en relación de dependencia. */
  aportesIessRelacionDependencia?: number;
  ingresosNoRegistrados?: number;
  /** 705 rentas exentas; también es el valor exento 6012 de las ventas. */
  ingresosExentos?: number;
  /** 711 deducciones adicionales de la conciliación. */
  deduccionesAdicionales?: number;
  /** 707 gastos no deducibles del exterior (los locales van en 706). */
  gastosNoDeduciblesExterior?: number;
  /** 795 otras deducciones y exoneraciones (tercera edad, discapacidad…). */
  otrasDeduccionesExoneraciones?: number;
  /** 110 exoneración del impuesto en la liquidación. */
  exoneracion?: number;
  gastosPersonales?: number;
  gastosPersonalesVivienda?: number;
  gastosPersonalesSalud?: number;
  gastosPersonalesEducacion?: number;
  gastosPersonalesAlimentacion?: number;
  gastosPersonalesVestimenta?: number;
  gastosPersonalesTurismo?: number;
  cargasFamiliares?: number;
  /** Carga con discapacidad/enfermedad catastrófica, rara o huérfana (768). */
  aplicaDiscapacidadEnfermedad?: boolean;
  /** Rebaja GP a título personal por enfermedad (771): límite 20 canastas. */
  aplicaTituloPersonalDiscapacidadEnfermedad?: boolean;
  aplicaGalapagos?: boolean;
  canastaBasicaFamiliar?: number;
  /** Ajuste manual visible: reemplaza la rebaja 828 calculada. */
  rebajaGastosPersonalesManual?: number;
  /** 827 impuesto RIMPE Emprendedores (manual; 197/864 diferido). */
  rimpe?: number;
  /** Impuesto único/IRU genérico: suma en 868, sin bloque oficial aún. */
  impuestoUnico?: number;
  /** Anticipo pagado: 840 no obligados, 1112 voluntario de obligados. */
  anticipoPagado?: number;
  retencionesFuente?: number;
  retencionesRelacionDependencia?: number;
  creditoTributarioAniosAnteriores?: number;
  creditoISD?: number;
  /** Sin casillero oficial: no se acredita en el saldo (se avisa). */
  otrosCreditos?: number;
  /** 890 pago previo (declaraciones sustitutivas). */
  pagoPrevio?: number;
  /** 903 interés por mora. */
  interesMora?: number;
  /** 904 multa. */
  multa?: number;
};

export type Form102Input = {
  year: number;
  /** Perfil fiscal; undefined = no se conoce (840 queda pendiente de perfil). */
  obligadoLlevarContabilidad?: boolean;
  balance: {
    currentAssets: number;
    nonCurrentAssets: number;
    currentLiabilities: number;
    nonCurrentLiabilities: number;
    equity: number;
    cashAndBanks?: number;
    /** Inventario total contable (el total va en 349; no va en 333). */
    inventory?: number;
    /** 333: solo productos terminados y mercaderías en almacén. */
    finishedGoodsInventory?: number;
    ivaCredit?: number;
    incomeTaxCredit?: number;
    /** PPE bruto total (el total neto va en 379; no va en 350). */
    propertyPlantEquipment?: number;
    /** 350: solo terrenos. */
    land?: number;
    accumulatedDepreciation?: number;
    incomeTaxPayable?: number;
  };
  results: {
    operatingIncome: number;
    nonOperatingIncome?: number;
    /** 7999 sin participación a trabajadores (esa va en 704). */
    costsAndExpenses: number;
    /** 706 gastos no deducibles locales (ya incluidos en costos y gastos). */
    nonDeductibleExpenses?: number;
    /** 704 participación a trabajadores. */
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
  /** Impuesto causado consolidado (839 + 827): tope de la rebaja 828. */
  impuestoCausado: number;
  gastosPersonales?: number;
  year: number;
  cargasFamiliares?: number;
  /** Carga con discapacidad/enfermedad: límite 100 canastas (guía 828). */
  aplicaDiscapacidadEnfermedad?: boolean;
  /** A título personal (771): límite 20 canastas según la guía 771. */
  aplicaTituloPersonalDiscapacidadEnfermedad?: boolean;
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
    : input.aplicaTituloPersonalDiscapacidadEnfermedad
      ? 20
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
  const advertencias: string[] = [];
  const errores: string[] = [];

  const totalAssets = money(
    positive(input.balance.currentAssets) + positive(input.balance.nonCurrentAssets)
  );
  const totalLiabilities = money(
    positive(input.balance.currentLiabilities) + positive(input.balance.nonCurrentLiabilities)
  );
  const liabilitiesAndEquity = money(totalLiabilities + positive(input.balance.equity));

  // --- Estado de resultados contable (sin relación de dependencia) ---
  const ventasTotales = positive(input.results.operatingIncome); // 6011
  const ingresosExentos = positive(overrides.ingresosExentos); // 6012 / 705
  const totalIngresosContables = money(
    ventasTotales + positive(input.results.nonOperatingIncome)
  ); // 6999, incluye exentos
  const costosGastos = positive(input.results.costsAndExpenses); // 7999
  const resultadoContable = money(totalIngresosContables - costosGastos);
  const utilidadEjercicio = Math.max(resultadoContable, 0); // 701
  const perdidaEjercicio = Math.max(-resultadoContable, 0); // 702

  // --- Conciliación tributaria → 728 ---
  const participacion = positive(input.results.employeeProfitShare); // 704
  const noDeduciblesLocales = positive(input.results.nonDeductibleExpenses); // 706
  const noDeduciblesExterior = positive(overrides.gastosNoDeduciblesExterior); // 707
  const deduccionesAdicionales = positive(overrides.deduccionesAdicionales); // 711
  const utilidadGravableFirmada = money(
    resultadoContable -
      participacion -
      ingresosExentos +
      noDeduciblesLocales +
      noDeduciblesExterior -
      deduccionesAdicionales
  );
  const utilidadGravable = Math.max(utilidadGravableFirmada, 0); // 728
  const perdidaAmortizable = Math.max(-utilidadGravableFirmada, 0); // 729
  const rentaAntesDependencia = money(
    utilidadGravable + positive(overrides.ingresosNoRegistrados)
  ); // 749

  // --- Relación de dependencia (aparte; no compensa pérdidas) ---
  const sueldosDependencia = positive(overrides.ingresosRelacionDependencia); // 741
  const aportesIess = positive(overrides.aportesIessRelacionDependencia); // 751
  const rentaDependencia = Math.max(money(sueldosDependencia - aportesIess), 0); // 759
  const subtotalBase = money(rentaAntesDependencia + rentaDependencia); // 769

  // --- Gastos personales y otras deducciones ---
  const gastosPersonalesDetallados = money(
    positive(overrides.gastosPersonalesEducacion) +
      positive(overrides.gastosPersonalesSalud) +
      positive(overrides.gastosPersonalesAlimentacion) +
      positive(overrides.gastosPersonalesVivienda) +
      positive(overrides.gastosPersonalesVestimenta) +
      positive(overrides.gastosPersonalesTurismo)
  );
  const gastosPersonales =
    gastosPersonalesDetallados > 0
      ? gastosPersonalesDetallados
      : positive(overrides.gastosPersonales); // 797
  const otrasDeducciones = positive(overrides.otrasDeduccionesExoneraciones); // 795
  const totalOtrasDeducciones = money(gastosPersonales + otrasDeducciones); // 781
  // Desde 2022 los GP no reducen la base (solo rebaja 828); resta 795.
  const baseImponible = Math.max(money(subtotalBase - otrasDeducciones), 0); // 832

  // --- Impuesto causado y rebaja ---
  const tax = calculateForm102IncomeTax(baseImponible, input.year); // 839
  const rimpe = positive(overrides.rimpe); // 827 manual (197/864 diferido)
  const rebaja = calculateForm102PersonalExpenseRebate({
    impuestoCausado: money(tax.value + rimpe),
    gastosPersonales,
    year: input.year,
    cargasFamiliares: overrides.cargasFamiliares,
    aplicaDiscapacidadEnfermedad: overrides.aplicaDiscapacidadEnfermedad,
    aplicaTituloPersonalDiscapacidadEnfermedad:
      overrides.aplicaTituloPersonalDiscapacidadEnfermedad,
    canastaBasicaFamiliar: overrides.canastaBasicaFamiliar,
    rebajaManual: overrides.rebajaGastosPersonalesManual,
  });
  const rebajaGastosPersonales = rebaja.value; // 828
  const consolidado = Math.max(money(tax.value + rimpe - rebajaGastosPersonales), 0); // 842

  // --- Créditos y subtotal 115 ---
  const anticipo = positive(overrides.anticipoPagado);
  const obligado = input.obligadoLlevarContabilidad;
  const anticipo840 = obligado === true ? 0 : anticipo;
  const anticipoVoluntario1112 = obligado === true ? anticipo : 0;
  const creditoISD851 = input.year > 2024 ? 0 : positive(overrides.creditoISD);
  const exoneracion110 = positive(overrides.exoneracion);
  const creditosAplicados = money(
    anticipo840 +
      anticipoVoluntario1112 +
      positive(overrides.retencionesFuente) + // 845
      positive(overrides.retencionesRelacionDependencia) + // 846
      positive(overrides.creditoTributarioAniosAnteriores) + // 850
      creditoISD851
  );
  const subtotal115 = Math.max(money(consolidado - exoneracion110 - creditosAplicados), 0);
  const saldoFavor = Math.max(money(exoneracion110 + creditosAplicados - consolidado), 0); // 856/869

  // --- Bloques posteriores e imputación de pagos ---
  const impuestoUnico = positive(overrides.impuestoUnico);
  const subtotal855 = subtotal115;
  const impuestoRentaPagar = money(subtotal855 + impuestoUnico); // 868
  const pagoPrevio = positive(overrides.pagoPrevio); // 890
  const totalTrasPagoPrevio = Math.max(money(impuestoRentaPagar - pagoPrevio), 0); // 902
  const interesMora = positive(overrides.interesMora); // 903
  const multa = positive(overrides.multa); // 904
  const totalPagado = money(totalTrasPagoPrevio + interesMora + multa); // 999

  const ppeNeto = Math.max(
    money(
      positive(input.balance.propertyPlantEquipment) -
        positive(input.balance.accumulatedDepreciation)
    ),
    0
  ); // 379

  const casilleros: Record<string, number> = {
    '110': exoneracion110,
    '115': subtotal115,
    '311': positive(input.balance.cashAndBanks),
    '327': positive(input.balance.ivaCredit),
    '328': positive(input.balance.incomeTaxCredit),
    // 333 solo productos terminados/mercaderías; sin desglose queda vacío
    // y el inventario total vive en 349.
    '333': positive(input.balance.finishedGoodsInventory),
    '349': positive(input.balance.currentAssets),
    // 350 solo terrenos; sin desglose queda vacío y el PPE neto va en 379.
    '350': positive(input.balance.land),
    '361': positive(input.balance.accumulatedDepreciation),
    '379': ppeNeto,
    '439': positive(input.balance.nonCurrentAssets),
    '499': totalAssets,
    '526': positive(input.balance.incomeTaxPayable),
    '539': positive(input.balance.currentLiabilities),
    '569': positive(input.balance.nonCurrentLiabilities),
    '599': totalLiabilities,
    '698': positive(input.balance.equity),
    '699': liabilitiesAndEquity,
    '701': utilidadEjercicio,
    '702': perdidaEjercicio,
    '703': utilidadEjercicio,
    '704': participacion,
    '705': ingresosExentos,
    '706': noDeduciblesLocales,
    '707': noDeduciblesExterior,
    '711': deduccionesAdicionales,
    '728': utilidadGravable,
    '729': perdidaAmortizable,
    '741': sueldosDependencia,
    '749': rentaAntesDependencia,
    '751': aportesIess,
    '759': rentaDependencia,
    '767': positive(overrides.cargasFamiliares),
    '768': overrides.aplicaDiscapacidadEnfermedad ? 1 : 0,
    '769': subtotalBase,
    '771': overrides.aplicaTituloPersonalDiscapacidadEnfermedad ? 1 : 0,
    '773': positive(overrides.gastosPersonalesEducacion),
    '774': positive(overrides.gastosPersonalesSalud),
    '775': positive(overrides.gastosPersonalesAlimentacion),
    '776': positive(overrides.gastosPersonalesVivienda),
    '777': positive(overrides.gastosPersonalesVestimenta),
    '781': totalOtrasDeducciones,
    '795': otrasDeducciones,
    '796': positive(overrides.gastosPersonalesTurismo),
    '797': money(gastosPersonales),
    '798': overrides.aplicaGalapagos ? 1 : 0,
    '827': rimpe,
    '828': rebajaGastosPersonales,
    '832': baseImponible,
    '839': tax.value,
    '840': anticipo840,
    '842': consolidado,
    // 843 no se registra desde 2010 (salvo Decreto 570, diferido).
    '843': 0,
    '845': positive(overrides.retencionesFuente),
    '846': positive(overrides.retencionesRelacionDependencia),
    '850': positive(overrides.creditoTributarioAniosAnteriores),
    '851': creditoISD851,
    '855': subtotal855,
    '856': saldoFavor,
    '868': impuestoRentaPagar,
    '869': saldoFavor,
    '890': pagoPrevio,
    '902': totalTrasPagoPrevio,
    '903': interesMora,
    '904': multa,
    '999': totalPagado,
    '1005': ventasTotales,
    '1010': positive(overrides.ingresosNoRegistrados),
    '1020': costosGastos,
    '1065': resultadoContable,
    '1099': money(resultadoContable - participacion - tax.value),
    '1112': anticipoVoluntario1112,
    '6011': ventasTotales,
    '6012': ingresosExentos,
    '6999': totalIngresosContables,
    '7999': costosGastos,
  };

  if (Math.abs(totalAssets - liabilitiesAndEquity) > 0.01) {
    advertencias.push('El balance general no cuadra exactamente entre activos y pasivo más patrimonio.');
  }
  if (tax.taxTableYear !== input.year) {
    advertencias.push(`No hay tabla configurada para ${input.year}; se usó la tabla ${tax.taxTableYear}.`);
  }
  if (baseImponible === 0 && subtotalBase > 0) {
    advertencias.push('La base imponible quedó en cero por otras deducciones o exoneraciones (795).');
  }
  if (gastosPersonales > 0 && rebaja.canastaBasicaFamiliar === 0 && rebaja.source === 'auto') {
    advertencias.push(
      'No hay canasta básica familiar configurada para calcular automáticamente la rebaja de gastos personales.'
    );
  }
  if (rebaja.source === 'manual') {
    advertencias.push(
      'La rebaja de gastos personales 828 es un ajuste manual ingresado por el usuario, no el cálculo del 18% con límite de canastas.'
    );
  }
  if (overrides.aplicaGalapagos) {
    advertencias.push(
      'Régimen Galápagos (798): el efecto IPCEG sobre la rebaja 828 aún no se calcula; la rebaja usa la regla general.'
    );
  }
  if (gastosPersonalesDetallados === 0 && gastosPersonales > 0) {
    advertencias.push(
      'Gastos personales ingresados solo como total (797) sin detalle 773–777/796; el Anexo de Gastos Personales exige el detalle.'
    );
  }
  if (ingresosExentos > ventasTotales && ventasTotales > 0) {
    advertencias.push('El valor exento 6012 supera las ventas totales 6011; revisa los ingresos exentos.');
  }
  if (aportesIess > sueldosDependencia && sueldosDependencia > 0) {
    advertencias.push('Los aportes al IESS (751) superan los sueldos en relación de dependencia (741).');
  }
  if (anticipo > 0 && obligado === undefined) {
    advertencias.push(
      'No se conoce si el contribuyente está obligado a llevar contabilidad: el anticipo se acreditó en 840 (no obligados); para obligados va en 1112. Pendiente de perfil fiscal.'
    );
  }
  if (anticipo > 0 && obligado === true) {
    advertencias.push(
      'Contribuyente obligado a llevar contabilidad: el anticipo se acreditó como voluntario en 1112, no en 840.'
    );
  }
  if (input.year > 2024 && positive(overrides.creditoISD) > 0) {
    advertencias.push(
      'Crédito ISD (851) no acreditado: la guía lo limita al generado hasta 2024 y este ejercicio es posterior; capturar el año de generación queda diferido.'
    );
  }
  if (positive(overrides.otrosCreditos) > 0) {
    advertencias.push(
      '«Otros créditos» no tiene casillero oficial en el 102 y no se acreditó en el saldo; regístralo en su casillero (845–851/1111–1117) según corresponda.'
    );
  }
  if (positive(input.balance.inventory) > 0 && positive(input.balance.finishedGoodsInventory) === 0) {
    advertencias.push(
      '333 (productos terminados y mercaderías) quedó en cero sin desglose contable identificable; el inventario total está en 349.'
    );
  }
  if (positive(input.balance.propertyPlantEquipment) > 0 && positive(input.balance.land) === 0) {
    advertencias.push(
      '350 (terrenos) quedó en cero sin desglose contable identificable; el PPE neto está en 379.'
    );
  }
  if (pagoPrevio > impuestoRentaPagar && pagoPrevio > 0) {
    advertencias.push('El pago previo 890 supera el impuesto a pagar 868; 902 quedó en cero.');
  }

  return {
    year: input.year,
    taxTableYear: tax.taxTableYear,
    casilleros,
    resumen: {
      totalIngresos: money(totalIngresosContables),
      costosGastos: money(costosGastos),
      baseImponible: money(baseImponible),
      impuestoCausado: money(tax.value),
      rebajaGastosPersonales: money(rebajaGastosPersonales),
      gastosPersonalesAplicados: money(rebaja.gastosPersonalesAplicados),
      limiteGastosPersonales: money(rebaja.limiteGastosPersonales),
      canastasAplicadas: money(rebaja.canastasAplicadas),
      creditosAplicados: money(creditosAplicados),
      impuestoRentaPagar: money(impuestoRentaPagar),
      saldoFavorContribuyente: money(saldoFavor),
      totalPagar: money(totalPagado),
    },
    validaciones: { errores, advertencias },
  };
}
