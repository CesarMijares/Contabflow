'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { AnticipoIRSection } from './_components/anticipo-ir-section';
import { AtsSection } from './_components/ats-section';
import { Form104Section } from './_components/form104-section';
import { Form103Section } from './_components/form103-section';
import { RdepSection } from './_components/rdep-section';
import { Form102Section } from './_components/form102-section';
import { SriFormCenter } from './_components/sri-form-center';
import { TaxWorkbenchOverview } from './_components/tax-workbench-overview';
import { CalendarioTributario } from '@/components/tributos-sri/calendario-tributario';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { calcularFormulario104 } from '@/lib/form104';
import type { Form102Result } from '@/lib/form102';
import {
  buildCsv,
  buildTxt,
  defaultAnticipoState,
  defaultForm102State,
  defaultIvaState,
  downloadTextFile,
  filenameFromDisposition,
  findAccount,
  findHierarchyGroupAccount,
  findRootAccountForType,
  hierarchySuggestionMap,
  monthOptions,
  nextAvailableChildCode,
  nextAvailableGroupCode,
  type AnticipoIRState,
  type AtsTransaction,
  type FirestoreAccount,
  type Form102SourceDetail,
  type Form102State,
  type IVAFormState,
  type Monthly104Source,
  type Monthly104SourceDetail,
  type MonthlyIvaSummary,
  type StoredForm102Declaration,
  type TaxAccountSuggestion,
  type TaxConfig,
  type TaxGroupKey,
} from './_lib/tributos-utils';


export default function TributosSriPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;
  const [accounts, setAccounts] = useState<FirestoreAccount[]>([]);
  const [impuestosConfig, setImpuestosConfig] = useState<TaxConfig | null>(null);

  const loadTaxWorkbench = useCallback(async () => {
    if (!companyId || !user) {
      setAccounts([]);
      setImpuestosConfig(null);
      return;
    }

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/tributos-sri/workbench?companyId=${encodeURIComponent(companyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar el módulo tributario.');
      }
      setAccounts((result?.accounts ?? []) as FirestoreAccount[]);
      setImpuestosConfig((result?.impuestosConfig ?? null) as TaxConfig | null);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo cargar el módulo tributario',
        description: error.message || 'Revisa tus permisos y vuelve a intentarlo.',
      });
    }
  }, [companyId, toast, user]);

  useEffect(() => {
    void loadTaxWorkbench();
  }, [loadTaxWorkbench]);

  const ivaRate = impuestosConfig?.iva ?? 15;
  const tasaIrBase = impuestosConfig?.impuesto_renta_sociedades ?? 25;

  const [ivaForm, setIvaForm] = useState<IVAFormState>(() => defaultIvaState(15));
  const [anticipoForm, setAnticipoForm] = useState<AnticipoIRState>(() =>
    defaultAnticipoState(25)
  );
  const [form102, setForm102] = useState<Form102State>(() => defaultForm102State());
  const [form102Result, setForm102Result] = useState<Form102Result | null>(null);
  const [form102SourceDetails, setForm102SourceDetails] = useState<Form102SourceDetail[]>([]);
  const [storedForm102, setStoredForm102] = useState<StoredForm102Declaration | null>(null);
  const [loading102, setLoading102] = useState(false);
  const [loadingSaved102, setLoadingSaved102] = useState(false);
  const [saving102, setSaving102] = useState(false);
  const [saving104, setSaving104] = useState(false);
  const [saving104Declaration, setSaving104Declaration] = useState(false);
  const [loading104Data, setLoading104Data] = useState(false);
  const [monthlyIvaSummary, setMonthlyIvaSummary] = useState<MonthlyIvaSummary>({
    ventas15: 0,
    ventas0: 0,
    compras15: 0,
    compras0: 0,
    notasCreditoEmitidas: 0,
    notasCreditoRecibidas: 0,
    notasDebitoEmitidas: 0,
    notasDebitoRecibidas: 0,
    facturasCount: 0,
    comprasCount: 0,
    notasCreditoCount: 0,
    notasDebitoCount: 0,
  });
  const [monthly104Source, setMonthly104Source] = useState<Monthly104Source>({
    ventas: [],
    compras: [],
  });
  const [monthly104SourceDetails, setMonthly104SourceDetails] = useState<Monthly104SourceDetail[]>([]);
  const [savingAnticipo, setSavingAnticipo] = useState(false);
  const [creatingAccounts, setCreatingAccounts] = useState(false);
  const [loadingAtsData, setLoadingAtsData] = useState(false);
  const [atsRows, setAtsRows] = useState<AtsTransaction[]>([]);
  const [atsDraft, setAtsDraft] = useState<Omit<AtsTransaction, 'id'>>({
    tipo: 'compra',
    comprobante: '01 - Factura',
    ruc: '',
    numero: '',
    base15: 0,
    base0: 0,
    iva: 0,
    retIrPct: 0,
    retIvaPct: 0,
    sustento: '01 - Credito tributario IVA',
  });

  useEffect(() => {
    setIvaForm((current) => ({ ...current, tarifaIva: ivaRate }));
  }, [ivaRate]);

  useEffect(() => {
    setAnticipoForm((current) => ({ ...current, tasaIr: tasaIrBase }));
  }, [tasaIrBase]);

  const hasSavedForm102 =
    storedForm102?.formCode === '102' && Number(storedForm102.periodYear) === Number(form102.anio);
  const canExportForm102 = Boolean(hasSavedForm102 && !loading102 && !saving102 && !loadingSaved102 && companyId);

  const loadSavedForm102Status = useCallback(async () => {
    if (!companyId || !user || !form102.anio) {
      setStoredForm102(null);
      return;
    }

    setLoadingSaved102(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/tributos-sri/form102/status?companyId=${encodeURIComponent(companyId)}&year=${encodeURIComponent(form102.anio)}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'No se pudo consultar la declaracion 102 guardada.');
      }

      setStoredForm102(payload.exists ? (payload.declaration as StoredForm102Declaration) : null);
    } catch (error) {
      console.error('Error consultando declaracion 102 guardada:', error);
      setStoredForm102(null);
    } finally {
      setLoadingSaved102(false);
    }
  }, [companyId, form102.anio, user]);

  useEffect(() => {
    void loadSavedForm102Status();
  }, [loadSavedForm102Status]);

  // Último valor del casillero 609 que puso el sistema: si el usuario escribió otro, se respeta.
  const retIvaAuto = useRef(0);
  // Igual para retenciones efectuadas 721-731 y el arrastre 483/605/606.
  const retEfectuadasAuto = useRef<Record<string, number>>({});
  const saldosAuto = useRef<Record<string, number>>({});

  const body104 = (extra: Record<string, unknown> = {}) => {
      // Si el valor sigue siendo el que puso el sistema, no se manda: el
      // servidor usa lo registrado (721-731) o el arrastre del mes anterior.
      const efectuadas = {
        cas721: ivaForm.retEfectuada10,
        cas723: ivaForm.retEfectuada20,
        cas725: ivaForm.retEfectuada30,
        cas727: ivaForm.retEfectuada50,
        cas729: ivaForm.retEfectuada70,
        cas731: ivaForm.retEfectuada100,
      };
      const efectuadasEditadas = Object.entries(efectuadas).some(
        ([casillero, valor]) => valor !== (retEfectuadasAuto.current[casillero] ?? 0)
      );
      const saldo = (campo: string, valor: number) =>
        valor === (saldosAuto.current[campo] ?? 0) ? undefined : valor;
      return {
        companyId,
        year: ivaForm.anio,
        month: monthOptions.indexOf(ivaForm.mes) + 1,
        tarifaIva: ivaForm.tarifaIva,
        creditoAnterior: saldo('creditoAnterior', ivaForm.creditoAnterior),
        saldoRetencionesAnterior: saldo('saldoRetencionesAnterior', ivaForm.saldoRetencionesAnterior),
        impuestoLiquidarMesAnterior: saldo(
          'impuestoLiquidarMesAnterior',
          ivaForm.impuestoLiquidarMesAnterior
        ),
        liquidarCredito: ivaForm.liquidarCredito,
        exportaciones: ivaForm.exportaciones,
        retIvaRecibidas: ivaForm.retIvaRecibidas,
        retIvaEfectuadas: efectuadasEditadas ? efectuadas : undefined,
        cas800: ivaForm.cas800,
        cas802: ivaForm.cas802,
        ...extra,
      };
  };

  const loadMonthlyIvaData = useCallback(async () => {
    if (!companyId || !user) return;

    const monthNumber = monthOptions.indexOf(ivaForm.mes) + 1;
    if (monthNumber <= 0 || !ivaForm.anio) return;

    setLoading104Data(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/tributos-sri/form104/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body104()),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo calcular el IVA mensual.');
      }

      const summary = result.summary as MonthlyIvaSummary;
      const source = result.source as Monthly104Source;

      setMonthlyIvaSummary(summary);
      setMonthly104Source(source);
      setMonthly104SourceDetails(result.sourceDetails ?? []);
      const anterior = retIvaAuto.current;
      const registradas = ivaSafe(result.retIvaRegistradas);
      retIvaAuto.current = registradas;
      const efectuadasAutoAnterior = { ...retEfectuadasAuto.current };
      const efectuadasRegistradas = result.retEfectuadasRegistradas ?? {};
      retEfectuadasAuto.current = {
        cas721: ivaSafe(efectuadasRegistradas.cas721),
        cas723: ivaSafe(efectuadasRegistradas.cas723),
        cas725: ivaSafe(efectuadasRegistradas.cas725),
        cas727: ivaSafe(efectuadasRegistradas.cas727),
        cas729: ivaSafe(efectuadasRegistradas.cas729),
        cas731: ivaSafe(efectuadasRegistradas.cas731),
      };
      const saldosAutoAnterior = { ...saldosAuto.current };
      const saldos = result.saldosAnteriores ?? {};
      saldosAuto.current = {
        creditoAnterior: ivaSafe(saldos.cas605),
        saldoRetencionesAnterior: ivaSafe(saldos.cas606),
        impuestoLiquidarMesAnterior: ivaSafe(saldos.cas483),
      };
      const auto = (
        current: number,
        anteriorAuto: number | undefined,
        nuevoAuto: number
      ) => (current === (anteriorAuto ?? 0) ? nuevoAuto : current);
      setIvaForm((current) => ({
        ...current,
        retIvaRecibidas: current.retIvaRecibidas === anterior ? registradas : current.retIvaRecibidas,
        retEfectuada10: auto(current.retEfectuada10, efectuadasAutoAnterior.cas721, retEfectuadasAuto.current.cas721),
        retEfectuada20: auto(current.retEfectuada20, efectuadasAutoAnterior.cas723, retEfectuadasAuto.current.cas723),
        retEfectuada30: auto(current.retEfectuada30, efectuadasAutoAnterior.cas725, retEfectuadasAuto.current.cas725),
        retEfectuada50: auto(current.retEfectuada50, efectuadasAutoAnterior.cas727, retEfectuadasAuto.current.cas727),
        retEfectuada70: auto(current.retEfectuada70, efectuadasAutoAnterior.cas729, retEfectuadasAuto.current.cas729),
        retEfectuada100: auto(current.retEfectuada100, efectuadasAutoAnterior.cas731, retEfectuadasAuto.current.cas731),
        creditoAnterior: auto(current.creditoAnterior, saldosAutoAnterior.creditoAnterior, saldosAuto.current.creditoAnterior),
        saldoRetencionesAnterior: auto(
          current.saldoRetencionesAnterior,
          saldosAutoAnterior.saldoRetencionesAnterior,
          saldosAuto.current.saldoRetencionesAnterior
        ),
        impuestoLiquidarMesAnterior: auto(
          current.impuestoLiquidarMesAnterior,
          saldosAutoAnterior.impuestoLiquidarMesAnterior,
          saldosAuto.current.impuestoLiquidarMesAnterior
        ),
        ventas15: ivaSafe(summary.ventas15),
        ventas0: ivaSafe(summary.ventas0),
        compras15: ivaSafe(summary.compras15),
        compras0: ivaSafe(summary.compras0),
        notasCreditoEmitidas: ivaSafe(summary.notasCreditoEmitidas),
        notasCreditoRecibidas: ivaSafe(summary.notasCreditoRecibidas),
      }));
    } catch (error: any) {
      console.error('Error cargando datos automaticos del 104:', error);
      toast({
        variant: 'destructive',
        title: 'No se pudo calcular el IVA mensual',
        description: error.message || 'Revisa permisos del modulo tributario para la empresa activa.',
      });
    } finally {
      setLoading104Data(false);
    }
    // body104 lee ivaForm completo; incluirlo recargaría en bucle al autorrellenar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    companyId,
    ivaForm.anio,
    ivaForm.cas800,
    ivaForm.cas802,
    ivaForm.creditoAnterior,
    ivaForm.exportaciones,
    ivaForm.impuestoLiquidarMesAnterior,
    ivaForm.liquidarCredito,
    ivaForm.mes,
    ivaForm.retEfectuada10,
    ivaForm.retEfectuada100,
    ivaForm.retEfectuada20,
    ivaForm.retEfectuada30,
    ivaForm.retEfectuada50,
    ivaForm.retEfectuada70,
    ivaForm.retIvaRecibidas,
    ivaForm.saldoRetencionesAnterior,
    ivaForm.tarifaIva,
    toast,
    user,
  ]);

  useEffect(() => {
    void loadMonthlyIvaData();
  }, [loadMonthlyIvaData]);

  const taxAccountSuggestions = useMemo<TaxAccountSuggestion[]>(
      () => [
      {
        key: 'iva-compras',
        code: '1103',
        name: 'IVA en Compras',
        group: 'activo-corriente',
        type: 'activo',
        naturaleza: 'deudora',
        description: 'Crédito tributario de IVA por compras locales e importaciones.',
        matches: [['iva', 'compras'], ['credito', 'tributario', 'iva']],
      },
      {
        key: 'retencion-ir-cobrar',
        code: '1104',
        name: 'Retención IR por Cobrar',
        group: 'activo-corriente',
        type: 'activo',
        naturaleza: 'deudora',
        description: 'Crédito tributario por retenciones de impuesto a la renta recibidas.',
        matches: [['retencion', 'ir', 'cobrar']],
      },
      {
        key: 'retencion-iva-cobrar',
        code: '1105',
        name: 'Retención IVA por Cobrar',
        group: 'activo-corriente',
        type: 'activo',
        naturaleza: 'deudora',
        description: 'Crédito tributario por retenciones de IVA recibidas.',
        matches: [['retencion', 'iva', 'cobrar']],
      },
      {
        key: 'anticipo-ir',
        code: '1106',
        name: 'Anticipo IR Pagado',
        group: 'activo-corriente',
        type: 'activo',
        naturaleza: 'deudora',
        description: 'Anticipos pagados de impuesto a la renta pendientes de aplicar.',
        matches: [['anticipo', 'renta'], ['anticipo', 'ir']],
      },
      {
        key: 'credito-renta',
        code: '1107',
        name: 'Crédito Tributario IR',
        group: 'activo-corriente',
        type: 'activo',
        naturaleza: 'deudora',
        description: 'Saldo a favor o crédito tributario relacionado con impuesto a la renta.',
        matches: [['credito', 'tributario', 'renta']],
      },
      {
        key: 'iva-ventas',
        code: '2102',
        name: 'IVA en Ventas',
        group: 'pasivo-corriente',
        type: 'pasivo',
        naturaleza: 'acreedora',
        description: 'IVA cobrado en ventas gravadas.',
        matches: [['iva', 'ventas'], ['iva', 'cobrado']],
      },
      {
        key: 'iva-pagar',
        code: '2103',
        name: 'IVA por Pagar al SRI',
        group: 'pasivo-corriente',
        type: 'pasivo',
        naturaleza: 'acreedora',
        description: 'Saldo neto de IVA pendiente de pago al SRI.',
        matches: [['iva', 'pagar']],
      },
      {
        key: 'retencion-ir-pagar',
        code: '2104',
        name: 'Retención IR por Pagar',
        group: 'pasivo-corriente',
        type: 'pasivo',
        naturaleza: 'acreedora',
        description: 'Retenciones de impuesto a la renta por enterar al SRI.',
        matches: [['retencion', 'ir', 'pagar']],
      },
      {
        key: 'retencion-iva-pagar',
        code: '2105',
        name: 'Retención IVA por Pagar',
        group: 'pasivo-corriente',
        type: 'pasivo',
        naturaleza: 'acreedora',
        description: 'Retenciones de IVA practicadas a terceros.',
        matches: [['retencion', 'iva', 'pagar']],
      },
      {
        key: 'renta-pagar',
        code: '2106',
        name: 'Impuesto a la Renta por Pagar',
        group: 'pasivo-corriente',
        type: 'pasivo',
        naturaleza: 'acreedora',
        description: 'Obligación por impuesto a la renta causado.',
        matches: [['renta', 'pagar']],
      },
      {
        key: 'gasto-renta',
        code: '5102',
        name: 'Gasto Impuesto a la Renta',
        group: 'gastos-tributarios',
        type: 'gasto',
        naturaleza: 'deudora',
        description: 'Reconocimiento del gasto por impuesto a la renta.',
        matches: [['impuesto', 'renta']],
      },
      {
        key: 'gasto-isd',
        code: '5103',
        name: 'Gasto ISD',
        group: 'gastos-tributarios',
        type: 'gasto',
        naturaleza: 'deudora',
        description: 'Impuesto a la salida de divisas asociado a pagos al exterior.',
        matches: [['isd']],
      },
      {
        key: 'ice-pagado',
        code: '5104',
        name: 'ICE Pagado',
        group: 'gastos-tributarios',
        type: 'gasto',
        naturaleza: 'deudora',
        description: 'ICE incorporado al costo o gasto del bien gravado.',
        matches: [['ice']],
      },
    ],
    []
  );

  const missingTaxAccounts = useMemo(() => {
    if (!accounts) return [];

    return taxAccountSuggestions.filter((suggestion) => {
      const matched = suggestion.matches.some((terms) =>
        Boolean(findAccount(accounts, { include: terms as string[] }))
      );
      return !matched;
    });
  }, [accounts, taxAccountSuggestions]);

  const createSuggestedTaxAccounts = async () => {
    if (!companyId || !user) {
      toast({
        variant: 'destructive',
        title: 'Empresa no disponible',
        description: 'Necesitas una empresa activa y una sesión válida para crear cuentas.',
      });
      return;
    }

      if (missingTaxAccounts.length === 0) {
        toast({
          title: 'Plan completo',
          description:
            'No faltan cuentas tributarias sugeridas y la jerarquía base ya está disponible en el plan actual.',
        });
        return;
      }

    setCreatingAccounts(true);

    try {
      const token = await user.getIdToken();
      const workingAccounts = [...(accounts ?? [])];
      const parentByGroup = new Map<TaxGroupKey, string>();

      const missingGroups = Array.from(new Set(missingTaxAccounts.map((account) => account.group)));

      for (const groupKey of missingGroups) {
        let groupAccount = findHierarchyGroupAccount(workingAccounts, groupKey);

        if (!groupAccount) {
          const config = hierarchySuggestionMap[groupKey];
          const rootAccount = findRootAccountForType(workingAccounts, config);
          const groupCode = nextAvailableGroupCode(workingAccounts, config);

          const response = await fetch('/api/plan-cuentas', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              codigo: groupCode,
              nombre: config.groupName,
              tipoCuenta: config.type,
              naturalezaCuenta: config.naturaleza,
              cuentaPadre: rootAccount?.code ?? null,
              nivelCuenta: 'grupo',
              descripcion: `Subgrupo sugerido para cuentas tributarias de ${config.label.toLowerCase()}.`,
              companyId,
            }),
          });

          const result = await response.json();
          if (!response.ok && response.status !== 409) {
            throw new Error(result.error || `No se pudo crear el grupo ${config.groupName}.`);
          }

          groupAccount = {
            id: groupCode,
            code: groupCode,
            name: config.groupName,
            type: config.rootType,
            isActive: true,
            acceptsEntries: false,
            parentId: rootAccount?.code ?? null,
          };

          workingAccounts.push(groupAccount);
        }

        parentByGroup.set(groupKey, groupAccount.code);
      }

      for (const account of missingTaxAccounts) {
        const parentCode = parentByGroup.get(account.group) ?? null;
        const nextCode = parentCode
          ? nextAvailableChildCode(workingAccounts, parentCode)
          : account.code;

        const response = await fetch('/api/plan-cuentas', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            codigo: nextCode,
            nombre: account.name,
            tipoCuenta: account.type,
            naturalezaCuenta: account.naturaleza,
            cuentaPadre: parentCode,
            nivelCuenta: 'detalle',
            descripcion: account.description,
            companyId,
          }),
        });

        const result = await response.json();
        if (!response.ok && response.status !== 409) {
          throw new Error(result.error || `No se pudo crear la cuenta ${account.name}.`);
        }

        workingAccounts.push({
          id: nextCode,
          code: nextCode,
          name: account.name,
          type: account.type === 'activo'
            ? 'ASSET'
            : account.type === 'pasivo'
              ? 'LIABILITY'
              : 'EXPENSE',
          isActive: true,
          acceptsEntries: true,
          parentId: parentCode,
        });
      }

      toast({
        title: 'Cuentas tributarias creadas',
        description:
          'Se crearon las cuentas faltantes y se organizaron dentro de los subgrupos tributarios sugeridos del plan de cuentas.',
      });
      await loadTaxWorkbench();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudieron crear las cuentas sugeridas',
        description: error.message || 'Revisa el plan de cuentas y vuelve a intentar.',
      });
    } finally {
      setCreatingAccounts(false);
    }
  };

  const form104Result = useMemo(() => {
    const ventas =
      monthly104Source.ventas.length > 0
        ? [...monthly104Source.ventas]
        : [
            { base: ivaForm.ventas15, tarifa: '15' as const },
            { base: ivaForm.ventas0, tarifa: '0' as const },
          ].filter((item) => item.base > 0);
    const compras =
      monthly104Source.compras.length > 0
        ? [...monthly104Source.compras]
        : [
            { base: ivaForm.compras15, tarifa: '15' as const, tipo: 'local' as const },
            { base: ivaForm.compras0, tarifa: '0' as const, tipo: 'local' as const },
          ].filter((item) => item.base > 0);

    if (ivaForm.exportaciones > 0) {
      ventas.push({ base: ivaForm.exportaciones, tarifa: '0', tipo: 'exportacionBienes' });
    }

    if (ivaForm.notasCreditoEmitidas > 0 && monthly104Source.ventas.length === 0) {
      ventas.push({ base: 0, tarifa: '15', notaCredito: ivaForm.notasCreditoEmitidas });
    }

    if (ivaForm.notasCreditoRecibidas > 0 && monthly104Source.compras.length === 0) {
      compras.push({
        base: 0,
        tarifa: '15',
        tipo: 'local',
        notaCredito: ivaForm.notasCreditoRecibidas,
      });
    }

    const monthNumber = String(monthOptions.indexOf(ivaForm.mes) + 1).padStart(2, '0');
    return calcularFormulario104({
      facturasVentas: ventas,
      facturasCompras: compras,
      saldoMesAnterior: ivaForm.creditoAnterior,
      saldoRetencionesAnterior: ivaForm.saldoRetencionesAnterior,
      impuestoLiquidarMesAnterior: ivaForm.impuestoLiquidarMesAnterior,
      liquidarCredito: ivaForm.liquidarCredito,
      retencionesRecibidas: ivaForm.retIvaRecibidas,
      retencionesEfectuadas: {
        cas721: ivaForm.retEfectuada10,
        cas723: ivaForm.retEfectuada20,
        cas725: ivaForm.retEfectuada30,
        cas727: ivaForm.retEfectuada50,
        cas729: ivaForm.retEfectuada70,
        cas731: ivaForm.retEfectuada100,
      },
      resumenParams: { cas800: ivaForm.cas800, cas802: ivaForm.cas802 },
      periodo: `${ivaForm.anio}-${monthNumber}`,
    });
  }, [ivaForm, monthly104Source]);

  const ivaResult = useMemo(() => {
    return {
      baseVentas: form104Result.ventas.cas411,
      baseCompras: form104Result.compras.cas510,
      ivaVentas: form104Result.ventas.cas499,
      ivaCompras: form104Result.compras.cas564,
      creditoDisponible:
        form104Result.compras.cas564 +
        ivaForm.creditoAnterior +
        ivaForm.saldoRetencionesAnterior +
        ivaForm.retIvaRecibidas,
      ivaPagar: form104Result.resumen.cas902,
      creditoAcumulado: form104Result.resumen.creditoProximoMes,
    };
  }, [form104Result, ivaForm.creditoAnterior, ivaForm.retIvaRecibidas, ivaForm.saldoRetencionesAnterior]);

  const anticipoResult = useMemo(() => {
    const componenteActivos = ivaSafe(anticipoForm.activos * 0.002);
    const componentePatrimonio = ivaSafe(anticipoForm.patrimonio * 0.002);
    const componenteIngresos = ivaSafe(anticipoForm.ingresos * 0.004);
    const componenteCostos = ivaSafe(anticipoForm.costos * 0.004);
    const anticipoBruto = ivaSafe(
      componenteActivos + componentePatrimonio + componenteIngresos + componenteCostos
    );
    const anticipoNeto = Math.max(
      anticipoBruto - anticipoForm.retencionesAnteriores - anticipoForm.exoneraciones,
      0
    );
    const cuota = anticipoNeto / 2;
    const impuestoCausado = Math.max(
      anticipoForm.utilidadAntesIr * (anticipoForm.tasaIr / 100),
      0
    );
    const saldoFinal = impuestoCausado - anticipoNeto - anticipoForm.retencionesAnteriores;

    return {
      componenteActivos,
      componentePatrimonio,
      componenteIngresos,
      componenteCostos,
      anticipoBruto,
      anticipoNeto,
      cuota,
      impuestoCausado,
      saldoFinal,
    };
  }, [anticipoForm]);

  const atsSummary = useMemo(() => {
    return atsRows.reduce(
      (summary, row) => {
        const total = row.base15 + row.base0 + row.iva;
        if (row.tipo === 'compra') {
          summary.compras += total;
        } else {
          summary.ventas += total;
        }
        summary.iva += row.iva;
        summary.retIr += row.base15 * (row.retIrPct / 100);
        summary.retIva += row.iva * (row.retIvaPct / 100);
        return summary;
      },
      { compras: 0, ventas: 0, iva: 0, retIr: 0, retIva: 0 }
    );
  }, [atsRows]);

  const handleSaveIvaDeclaration = async () => {
    if (!companyId || !user) return;

    setSaving104Declaration(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/tributos-sri/form104/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body104({ save: true })),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo guardar la declaracion 104.');
      }

      setMonthlyIvaSummary(result.summary as MonthlyIvaSummary);
      setMonthly104Source(result.source as Monthly104Source);
      setMonthly104SourceDetails(result.sourceDetails ?? []);

      toast({
        title: 'Declaracion 104 generada',
        description: `Se guardo el IVA mensual de ${ivaForm.mes} ${ivaForm.anio} con datos reales del sistema.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo guardar la declaracion 104',
        description: error.message || 'Revisa permisos del modulo tributario y vuelve a intentar.',
      });
    } finally {
      setSaving104Declaration(false);
    }
  };

  const handleSaveIvaDrafts = async () => {
    if (!companyId || !user) return;

    setSaving104(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/tributos-sri/form104/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body104({ createDrafts: true })),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo guardar el modulo 104.');
      }

      setMonthlyIvaSummary(result.summary as MonthlyIvaSummary);
      setMonthly104Source(result.source as Monthly104Source);
      setMonthly104SourceDetails(result.sourceDetails ?? []);

      toast({
        title: 'Borradores creados',
        description: `Se guardaron ${result.draftEntries?.length ?? 1} borradores del modulo 104 en Asientos.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo guardar el modulo 104',
        description: error.message || 'Revisa el plan de cuentas y la configuracion tributaria.',
      });
    } finally {
      setSaving104(false);
    }
  };

  const handleGenerateForm102 = async (save = false) => {
    if (!companyId || !user) return;
    if (save) {
      setSaving102(true);
    } else {
      setLoading102(true);
    }

    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/tributos-sri/form102/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          year: form102.anio,
          save,
          overrides: {
            gastosPersonales: form102.gastosPersonales,
            gastosPersonalesVivienda: form102.gastosPersonalesVivienda,
            gastosPersonalesSalud: form102.gastosPersonalesSalud,
            gastosPersonalesEducacion: form102.gastosPersonalesEducacion,
            gastosPersonalesAlimentacion: form102.gastosPersonalesAlimentacion,
            gastosPersonalesVestimenta: form102.gastosPersonalesVestimenta,
            gastosPersonalesTurismo: form102.gastosPersonalesTurismo,
            cargasFamiliares: form102.cargasFamiliares,
            aplicaDiscapacidadEnfermedad: form102.aplicaDiscapacidadEnfermedad,
            aplicaTituloPersonalDiscapacidadEnfermedad:
              form102.aplicaTituloPersonalDiscapacidadEnfermedad,
            aplicaGalapagos: form102.aplicaGalapagos,
            canastaBasicaFamiliar: form102.canastaBasicaFamiliar,
            rebajaGastosPersonalesManual:
              form102.rebajaGastosPersonalesManual > 0
                ? form102.rebajaGastosPersonalesManual
                : undefined,
            ingresosRelacionDependencia: form102.ingresosRelacionDependencia,
            ingresosNoRegistrados: form102.ingresosNoRegistrados,
            ingresosExentos: form102.ingresosExentos,
            deduccionesAdicionales: form102.deduccionesAdicionales,
            anticipoPagado: form102.anticipoPagado,
            retencionesFuente: form102.retencionesFuente,
            retencionesRelacionDependencia: form102.retencionesRelacionDependencia,
            creditoTributarioAniosAnteriores: form102.creditoTributarioAniosAnteriores,
            creditoISD: form102.creditoISD,
            rimpe: form102.rimpe,
            impuestoUnico: form102.impuestoUnico,
            aportesIessRelacionDependencia: form102.aportesIessRelacionDependencia,
            gastosNoDeduciblesExterior: form102.gastosNoDeduciblesExterior,
            otrasDeduccionesExoneraciones: form102.otrasDeduccionesExoneraciones,
            exoneracion: form102.exoneracion,
            pagoPrevio: form102.pagoPrevio,
            interesMora: form102.interesMora,
            multa: form102.multa,
          },
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'No se pudo generar el formulario 102.');
      }

      setForm102Result(payload.result as Form102Result);
      setForm102SourceDetails(payload.sourceDetails ?? []);
      if (save) {
        setStoredForm102({
          formCode: '102',
          formName: 'IR Persona Natural Obligada',
          periodYear: form102.anio,
          periodLabel: String(form102.anio),
          status: 'generated',
          source: 'system',
          esValida: payload.result?.validaciones?.errores?.length === 0,
        });
        void loadSavedForm102Status();
      }
      toast({
        title: save ? 'Formulario 102 guardado' : 'Formulario 102 calculado',
        description: save
          ? `Se guardó la declaración anual ${form102.anio} con datos contables.`
          : `Se calculó el Impuesto a la Renta personas naturales ${form102.anio}.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo generar el formulario 102',
        description: error.message || 'Revisa permisos, plan y asientos publicados.',
      });
    } finally {
      setLoading102(false);
      setSaving102(false);
    }
  };

  const handleExportForm102 = async () => {
    if (!companyId || !user) return;
    if (!hasSavedForm102) {
      toast({
        variant: 'warning', title: 'Declaración 102 pendiente',
        description: 'Guarda la declaración 102 antes de exportar el Excel oficial.',
      });
      return;
    }

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/tributos-sri/form102/export?companyId=${encodeURIComponent(companyId)}&year=${encodeURIComponent(form102.anio)}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'No se pudo exportar el formulario 102.');
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filenameFromDisposition(
        response.headers.get('Content-Disposition'),
        `contabflow-formulario-102-${form102.anio}.xlsx`
      );
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo exportar el 102',
        description: error.message || 'Guarda primero la declaración 102 y vuelve a intentar.',
      });
    }
  };

  const handleSaveAnticipoDrafts = async () => {
    if (!companyId || !user) return;
    setSavingAnticipo(true);

    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/tributos-sri/anticipo-ir/drafts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          year: anticipoForm.anio,
          activos: anticipoForm.activos,
          patrimonio: anticipoForm.patrimonio,
          ingresos: anticipoForm.ingresos,
          costos: anticipoForm.costos,
          retencionesAnteriores: anticipoForm.retencionesAnteriores,
          exoneraciones: anticipoForm.exoneraciones,
          utilidadAntesIr: anticipoForm.utilidadAntesIr,
          tasaIr: anticipoForm.tasaIr,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo generar el anticipo IR.');
      }

      toast({
        title: 'Ciclo contable generado',
        description: `Se guardaron ${result.entries?.length ?? 4} borradores del anticipo IR en Asientos.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo guardar el anticipo IR',
        description: error.message || 'Revisa el plan de cuentas y los datos del calculo.',
      });
    } finally {
      setSavingAnticipo(false);
    }
  };

  const addAtsRow = () => {
    if (!atsDraft.ruc.trim() || !atsDraft.numero.trim()) {
      toast({
        variant: 'destructive',
        title: 'Datos incompletos',
        description: 'Ingresa RUC y número de comprobante antes de agregar la transacción.',
      });
      return;
    }

    setAtsRows((current) => [
      ...current,
      {
        id: `${Date.now()}`,
        ...atsDraft,
      },
    ]);
    setAtsDraft((current) => ({
      ...current,
      ruc: '',
      numero: '',
      base15: 0,
      base0: 0,
      iva: 0,
      retIrPct: 0,
      retIvaPct: 0,
    }));
  };

  const loadAtsData = useCallback(async () => {
    if (!companyId || !user) return;

    const monthNumber = monthOptions.indexOf(ivaForm.mes) + 1;
    if (monthNumber <= 0 || !ivaForm.anio) return;

    setLoadingAtsData(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/tributos-sri/ats/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          year: ivaForm.anio,
          month: monthNumber,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo cargar el ATS desde el sistema.');
      }

      setAtsRows(result.rows ?? []);
      toast({
        title: 'ATS cargado desde el sistema',
        description: `Se cargaron ${result.rows?.length ?? 0} transacciones de ${ivaForm.mes} ${ivaForm.anio}.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo cargar el ATS',
        description: error.message || 'Revisa permisos de compras y facturas para la empresa activa.',
      });
    } finally {
      setLoadingAtsData(false);
    }
  }, [companyId, ivaForm.anio, ivaForm.mes, toast, user]);

  const exportAts = (format: 'csv' | 'txt') => {
    if (atsRows.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Sin transacciones',
        description: 'Agrega compras o ventas antes de exportar el ATS.',
      });
      return;
    }

    if (format === 'csv') {
      downloadTextFile('ats-transaccional.csv', buildCsv(atsRows), 'text/csv;charset=utf-8');
    } else {
      downloadTextFile('ats-transaccional.txt', buildTxt(atsRows), 'text/plain;charset=utf-8');
    }
  };

  const operationalForms = [
    {
      key: 'f104',
      code: '104',
      title: 'IVA mensual',
      subtitle:
        'Ventas, compras, notas de crédito y crédito tributario del mes. Genera los borradores contables del ciclo.',
      frequency: 'Mensual',
      category: 'Módulos operativos' as const,
      content: (
        <Form104Section
          ivaForm={ivaForm}
          setIvaForm={setIvaForm}
          ivaResult={ivaResult}
          form104Result={form104Result}
          monthlyIvaSummary={monthlyIvaSummary}
          monthly104SourceDetails={monthly104SourceDetails}
          loading104Data={loading104Data}
          saving104={saving104}
          saving104Declaration={saving104Declaration}
          companyId={companyId ?? undefined}
          onLoadMonthlyIvaData={loadMonthlyIvaData}
          onSaveIvaDeclaration={handleSaveIvaDeclaration}
          onSaveIvaDrafts={handleSaveIvaDrafts}
        />
      ),
    },
    {
      key: 'f102-operativo',
      code: '102',
      title: 'IR Persona Natural Obligada',
      subtitle:
        'Genera el Formulario 102 desde asientos publicados, balance, resultados y ajustes tributarios manuales.',
      frequency: 'Anual',
      category: 'Módulos operativos' as const,
      content: (
        <Form102Section
          form102={form102}
          setForm102={setForm102}
          form102Result={form102Result}
          form102SourceDetails={form102SourceDetails}
          hasSavedForm102={hasSavedForm102}
          canExportForm102={canExportForm102}
          loading102={loading102}
          saving102={saving102}
          companyId={companyId ?? undefined}
          onGenerate={handleGenerateForm102}
          onExport={handleExportForm102}
        />
      ),
    },
    {
      key: 'anticipo',
      code: 'IR-ANT',
      title: 'Anticipo IR',
      subtitle:
        'Aplica la fórmula oficial de los cuatro componentes y prepara los cuatro asientos del ciclo.',
      frequency: 'Anual',
      category: 'Módulos operativos' as const,
      content: (
        <AnticipoIRSection
          anticipoForm={anticipoForm}
          setAnticipoForm={setAnticipoForm}
          anticipoResult={anticipoResult}
          savingAnticipo={savingAnticipo}
          companyId={companyId ?? undefined}
          onSaveDrafts={handleSaveAnticipoDrafts}
        />
      ),
    },
    {
      key: 'f103',
      code: '103',
      title: 'Retenciones en la fuente IR',
      subtitle: 'Desde los comprobantes de retención autorizados, el rol de nómina y las compras sin retención. Declaración y pago.',
      frequency: 'Mensual',
      category: 'Módulos operativos' as const,
      content: <Form103Section />,
    },
    {
      key: 'rdep',
      code: 'RDEP',
      title: 'Anexo RDEP y Formulario 107',
      subtitle: 'Totales del año por empleado desde los roles aprobados; Excel para el programa RDEP y 107 en PDF.',
      frequency: 'Anual',
      category: 'Módulos operativos' as const,
      replaces: ['107'],
      content: <RdepSection />,
    },
    {
      key: 'ats',
      code: 'ATS',
      title: 'ATS Transaccional',
      subtitle:
        'Registra compras y ventas con retenciones, calcula el resumen del período y exporta TXT o CSV.',
      frequency: 'Mensual',
      category: 'Módulos operativos' as const,
      content: (
        <AtsSection
          atsDraft={atsDraft}
          setAtsDraft={setAtsDraft}
          atsRows={atsRows}
          atsSummary={atsSummary}
          loadingAtsData={loadingAtsData}
          companyId={companyId ?? undefined}
          onAddRow={addAtsRow}
          onLoadData={loadAtsData}
          onExport={exportAts}
        />
      ),
    },
  ];

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="form-ribbon flex h-16 shrink-0 items-center justify-between border-b border-blue-100 px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Declaraciones y calendario
            </h1>
            <p className="text-sm text-muted-foreground">
              Herramientas interactivas para IVA, anticipo de renta y ATS integradas con ContabFlow.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" asChild>
            <Link href="/configuracion-fiscal">Configuración fiscal</Link>
          </Button>
          <Button asChild className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90">
            <Link href="/asientos">Ver Asientos</Link>
          </Button>
        </div>
      </header>

      <main className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-6">
        <div className="mx-auto max-w-7xl space-y-6">
          <CalendarioTributario />
          <TaxWorkbenchOverview
            missingTaxAccounts={missingTaxAccounts}
            creatingAccounts={creatingAccounts}
            ivaRate={ivaRate}
            tasaIrBase={tasaIrBase}
            onCreateSuggestedTaxAccounts={createSuggestedTaxAccounts}
          />
          <div id="centro-formularios" className="scroll-mt-4">
            <SriFormCenter companyId={companyId} operationalForms={operationalForms} />
          </div>
        </div>
      </main>
    </div>
  );
}

function ivaSafe(value: number) {
  return Number.isFinite(value) ? value : 0;
}








