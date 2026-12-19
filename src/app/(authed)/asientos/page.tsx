'use client';

import { PeriodBar, listParams, periodFor, type Period } from '@/components/period-list';
import { fechaDeValor, hoyEcuador } from '@/lib/fecha-ecuador';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import {
  deleteJournalDraft,
  publishJournalDraft,
  reverseJournalEntry,
} from '@/services/accounting-service';

import {
  automaticModuleLabels,
  buildDraftIssues,
  downloadCsv,
  type Account,
  type AccountingTemplate,
  type AutomaticEntry,
  type ClosedPeriod,
  type CreditNoteSource,
  type InvoiceSource,
  type JournalEntry,
  type RecurringEntry,
  type RecurringFrequency,
  type TemplateSeed,
  type ValidatedDraft,
} from './_lib/journal-utils';
import { JournalSummaryCards } from './_components/journal-summary-cards';
import { JournalTabs } from './_components/journal-tabs';
import { RecurringDialog, TemplateDialog, ValidationDialog } from './_components/journal-dialogs';

export default function AsientosPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const activeCompanyId = userProfile?.activeCompanyId;

  const [entries, setEntries] = useState<JournalEntry[]>([]);
  // Ítem 48: borradores siempre completos; asientos, facturas y notas solo del período.
  const [period, setPeriod] = useState<Period>(() => periodFor('mes'));
  const [chartAccounts, setChartAccounts] = useState<Account[]>([]);
  const [closedPeriods, setClosedPeriods] = useState<ClosedPeriod[]>([]);
  const [invoices, setInvoices] = useState<InvoiceSource[]>([]);
  const [creditNotes, setCreditNotes] = useState<CreditNoteSource[]>([]);
  const [loadingWorkbench, setLoadingWorkbench] = useState(true);
  const [templates, setTemplates] = useState<AccountingTemplate[]>([]);
  const [recurringEntries, setRecurringEntries] = useState<RecurringEntry[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [loadingRecurring, setLoadingRecurring] = useState(true);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [bulkActionLoading, setBulkActionLoading] = useState<string | null>(null);

  const [selectedDraftIds, setSelectedDraftIds] = useState<string[]>([]);
  const [selectedAutomaticIds, setSelectedAutomaticIds] = useState<string[]>([]);

  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateDescription, setTemplateDescription] = useState('');
  const [selectedDraftForTemplate, setSelectedDraftForTemplate] = useState<JournalEntry | null>(null);
  const [editingTemplate, setEditingTemplate] = useState<AccountingTemplate | null>(null);
  const [seedGeneratingKey, setSeedGeneratingKey] = useState<string | null>(null);

  const [recurringDialogOpen, setRecurringDialogOpen] = useState(false);
  const [editingRecurring, setEditingRecurring] = useState<RecurringEntry | null>(null);
  const [recurringName, setRecurringName] = useState('');
  const [recurringDescription, setRecurringDescription] = useState('');
  const [recurringFrequency, setRecurringFrequency] = useState<RecurringFrequency>('MONTHLY');
  const [recurringNextRunDate, setRecurringNextRunDate] = useState(
    hoyEcuador()
  );
  const [recurringTemplateId, setRecurringTemplateId] = useState('');

  const [validationDialogOpen, setValidationDialogOpen] = useState(false);
  const [validationTarget, setValidationTarget] = useState<ValidatedDraft | null>(null);

  const loadWorkbench = useCallback(async () => {
    if (!activeCompanyId || !user) {
      setEntries([]);
      setChartAccounts([]);
      setClosedPeriods([]);
      setInvoices([]);
      setCreditNotes([]);
      setLoadingWorkbench(false);
      return;
    }

    try {
      setLoadingWorkbench(true);
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/accounting/workbench?companyId=${encodeURIComponent(activeCompanyId)}&${listParams(period)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar el centro de asientos.');
      }
      setEntries((result?.entries ?? []) as JournalEntry[]);
      setChartAccounts((result?.accounts ?? []) as Account[]);
      setClosedPeriods((result?.closedPeriods ?? []) as ClosedPeriod[]);
      setInvoices((result?.invoices ?? []) as InvoiceSource[]);
      setCreditNotes((result?.creditNotes ?? []) as CreditNoteSource[]);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo cargar el centro de asientos.',
      });
    } finally {
      setLoadingWorkbench(false);
    }
  }, [activeCompanyId, toast, user, period]);

  const loadTemplates = useCallback(async () => {
    if (!activeCompanyId || !user) {
      setTemplates([]);
      setLoadingTemplates(false);
      return;
    }

    try {
      setLoadingTemplates(true);
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/accounting/templates?companyId=${encodeURIComponent(activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudieron cargar las plantillas.');
      }
      setTemplates(result);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudieron cargar las plantillas.',
      });
    } finally {
      setLoadingTemplates(false);
    }
  }, [activeCompanyId, toast, user]);

  const loadRecurring = useCallback(async () => {
    if (!activeCompanyId || !user) {
      setRecurringEntries([]);
      setLoadingRecurring(false);
      return;
    }

    try {
      setLoadingRecurring(true);
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/accounting/recurring?companyId=${encodeURIComponent(activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudieron cargar los recurrentes.');
      }
      setRecurringEntries(result);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudieron cargar los recurrentes.',
      });
    } finally {
      setLoadingRecurring(false);
    }
  }, [activeCompanyId, toast, user]);

  useEffect(() => {
    void loadWorkbench();
    void loadTemplates();
    void loadRecurring();
  }, [loadWorkbench, loadTemplates, loadRecurring]);

  useEffect(() => {
    setSelectedDraftIds([]);
  }, [entries]);

  const loadingEntries = loadingWorkbench;
  const loadingAccounts = loadingWorkbench;

  const drafts = useMemo(
    () => (entries ?? []).filter((entry) => entry.status === 'DRAFT'),
    [entries]
  );

  const postedEntries = useMemo(
    () => (entries ?? []).filter((entry) => entry.status === 'POSTED'),
    [entries]
  );

  const accountsMap = useMemo(
    () => new Map((chartAccounts ?? []).map((account) => [account.id, account])),
    [chartAccounts]
  );

  const closedPeriodsSet = useMemo(
    () => new Set((closedPeriods ?? []).map((period) => period.id)),
    [closedPeriods]
  );

  const validatedDrafts = useMemo<ValidatedDraft[]>(
    () =>
      drafts.map((entry) => ({
        entry,
        issues: buildDraftIssues(entry, accountsMap, closedPeriodsSet),
      })),
    [drafts, accountsMap, closedPeriodsSet]
  );

  const errorEntries = useMemo(
    () => validatedDrafts.filter((draft) => draft.issues.some((issue) => issue.severity === 'error')),
    [validatedDrafts]
  );

  const totalDraftAmount = useMemo(
    () => drafts.reduce((sum, entry) => sum + Number(entry.totals?.debe ?? 0), 0),
    [drafts]
  );

  const selectedDrafts = useMemo(
    () => drafts.filter((draft) => selectedDraftIds.includes(draft.id)),
    [drafts, selectedDraftIds]
  );

  const draftIssueMap = useMemo(
    () => new Map(validatedDrafts.map((item) => [item.entry.id, item.issues])),
    [validatedDrafts]
  );

  const automaticEntries = useMemo<AutomaticEntry[]>(() => {
    const results: AutomaticEntry[] = [];
    const seen = new Set<string>();

    const pushAutomatic = (entry: AutomaticEntry) => {
      if (seen.has(entry.id)) return;
      seen.add(entry.id);
      results.push(entry);
    };

    postedEntries.forEach((entry) => {
      const moduleName = entry.ref?.module ?? entry.reference?.module;
      const operationId = entry.ref?.operationId ?? entry.reference?.operationId;

      const mappedModule: AutomaticEntry['module'] | null =
        moduleName === 'facturacion' || moduleName === 'billing_physical'
          ? 'facturacion'
          : moduleName === 'notas-credito'
            ? 'notas-credito'
            : moduleName === 'tesoreria'
              ? 'tesoreria'
              : moduleName === 'inventario'
                ? 'inventario'
                : moduleName === 'produccion'
                  ? 'produccion'
                  : null;

      if (!mappedModule) return;

      pushAutomatic({
        id: `posted-${entry.id}`,
        module: mappedModule,
        description: entry.description,
        sourceLabel: operationId || entry.id,
        date: entry.date,
        total: Number(entry.totals?.debe ?? 0),
        status: 'contabilizado',
        linkedEntryId: entry.id,
      });
    });

    (invoices ?? []).forEach((invoice) => {
      const linkedEntry = postedEntries.find((entry) => {
        const moduleName = entry.ref?.module ?? entry.reference?.module;
        const operationId = entry.ref?.operationId ?? entry.reference?.operationId;
        return (
          (moduleName === 'facturacion' || moduleName === 'billing_physical') &&
          [invoice.id, invoice.numero].includes(operationId)
        );
      });

      if (linkedEntry) {
        return;
      }

      pushAutomatic({
        id: `invoice-${invoice.id}`,
        module: 'facturacion',
        description: `Factura ${invoice.numero || invoice.id} de ${invoice.clienteNombre || 'cliente sin nombre'}`,
        sourceLabel: invoice.numero || invoice.id,
        date: invoice.fechaEmision || hoyEcuador(),
        total: Number(invoice.total ?? 0),
        status:
          invoice.estadoSRI === 'Anulado' || invoice.estado === 'Anulada' ? 'error' : 'pendiente',
        linkedEntryId: null,
      });
    });

    (creditNotes ?? []).forEach((note) => {
      const linkedEntry = postedEntries.find((entry) => {
        const moduleName = entry.ref?.module ?? entry.reference?.module;
        const operationId = entry.ref?.operationId ?? entry.reference?.operationId;
        return moduleName === 'notas-credito' && [note.id, note.numero].includes(operationId);
      });

      if (linkedEntry) {
        return;
      }

      const noteDate = fechaDeValor(note.fecha) ?? hoyEcuador();

      pushAutomatic({
        id: `credit-${note.id}`,
        module: 'notas-credito',
        description: `Nota de crédito ${note.numero || note.id} de ${note.clienteNombre || 'cliente sin nombre'}`,
        sourceLabel: note.numero || note.id,
        date: noteDate,
        total: Number(note.total ?? 0),
        status: note.estado === 'anulada' ? 'error' : 'pendiente',
        linkedEntryId: null,
      });
    });

    return results.sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [creditNotes, invoices, postedEntries]);

  const selectedAutomaticEntries = useMemo(
    () => automaticEntries.filter((entry) => selectedAutomaticIds.includes(entry.id)),
    [automaticEntries, selectedAutomaticIds]
  );

  const toggleDraftSelection = (draftId: string, checked: boolean) => {
    setSelectedDraftIds((current) =>
      checked ? Array.from(new Set([...current, draftId])) : current.filter((id) => id !== draftId)
    );
  };

  const toggleAutomaticSelection = (entryId: string, checked: boolean) => {
    setSelectedAutomaticIds((current) =>
      checked ? Array.from(new Set([...current, entryId])) : current.filter((id) => id !== entryId)
    );
  };

  const openDraftValidation = (draft: JournalEntry) => {
    setValidationTarget({
      entry: draft,
      issues: draftIssueMap.get(draft.id) ?? [],
    });
    setValidationDialogOpen(true);
  };

  const openCreateTemplate = (draft: JournalEntry) => {
    setSelectedDraftForTemplate(draft);
    setEditingTemplate(null);
    setTemplateName(draft.description || `Plantilla ${draft.id}`);
    setTemplateDescription(draft.description || '');
    setTemplateDialogOpen(true);
  };

  const openEditTemplate = (template: AccountingTemplate) => {
    setSelectedDraftForTemplate(null);
    setEditingTemplate(template);
    setTemplateName(template.name);
    setTemplateDescription(template.description || '');
    setTemplateDialogOpen(true);
  };

  const saveTemplate = async () => {
    if (!activeCompanyId || !user) return;

    const lines = editingTemplate?.lines ?? selectedDraftForTemplate?.draftLines ?? [];

    if (!templateName.trim() || !lines.length) {
      toast({
        variant: 'destructive',
        title: 'Datos incompletos',
        description: 'La plantilla necesita nombre y líneas contables.',
      });
      return;
    }

    try {
      const token = await user.getIdToken();
      const endpoint = editingTemplate
        ? `/api/accounting/templates/${editingTemplate.id}`
        : '/api/accounting/templates';
      const method = editingTemplate ? 'PATCH' : 'POST';

      const response = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId: activeCompanyId,
          name: templateName.trim(),
          description: templateDescription.trim(),
          lines,
          sourceEntryId: selectedDraftForTemplate?.id ?? editingTemplate?.sourceEntryId ?? null,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo guardar la plantilla.');
      }

      toast({
        title: 'Plantilla guardada',
        description: 'La plantilla contable quedó disponible para reutilizarla.',
      });

      setTemplateDialogOpen(false);
      setEditingTemplate(null);
      setSelectedDraftForTemplate(null);
      setTemplateName('');
      setTemplateDescription('');
      await loadTemplates();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo guardar la plantilla.',
      });
    }
  };

  const createSeedTemplate = async (seed: TemplateSeed) => {
    if (!activeCompanyId || !user) return;

    try {
      setSeedGeneratingKey(seed.key);
      const token = await user.getIdToken();
      const { lines, missing } = seed.build(chartAccounts ?? []);

      if (missing.length > 0) {
        throw new Error(
          `Faltan cuentas para ${seed.name}: ${missing.join(', ')}.`
        );
      }

      const response = await fetch('/api/accounting/templates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId: activeCompanyId,
          name: seed.name,
          description: seed.description,
          lines,
          sourceEntryId: null,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo crear la plantilla predefinida.');
      }

      toast({
        title: 'Plantilla creada',
        description: `${seed.name} quedó disponible en el catálogo de plantillas.`,
      });
      await loadTemplates();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo generar la plantilla',
        description: error.message || 'Revisa el plan de cuentas antes de generar la plantilla.',
      });
    } finally {
      setSeedGeneratingKey(null);
    }
  };

  const deleteTemplate = async (templateId: string) => {
    if (!activeCompanyId || !user) return;

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/accounting/templates/${templateId}?companyId=${encodeURIComponent(activeCompanyId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo eliminar la plantilla.');
      }
      await loadTemplates();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo eliminar la plantilla.',
      });
    }
  };

  const openCreateRecurring = () => {
    setEditingRecurring(null);
    setRecurringName('');
    setRecurringDescription('');
    setRecurringFrequency('MONTHLY');
    setRecurringNextRunDate(hoyEcuador());
    setRecurringTemplateId(templates[0]?.id ?? '');
    setRecurringDialogOpen(true);
  };

  const openEditRecurring = (recurring: RecurringEntry) => {
    setEditingRecurring(recurring);
    setRecurringName(recurring.name);
    setRecurringDescription(recurring.description || '');
    setRecurringFrequency(recurring.frequency);
    setRecurringNextRunDate(recurring.nextRunDate);
    setRecurringTemplateId('');
    setRecurringDialogOpen(true);
  };

  const saveRecurring = async () => {
    if (!activeCompanyId || !user) return;

    const selectedTemplate = templates.find((template) => template.id === recurringTemplateId);
    const lines = editingRecurring?.lines ?? selectedTemplate?.lines ?? [];

    if (!recurringName.trim() || !recurringNextRunDate || !lines.length) {
      toast({
        variant: 'destructive',
        title: 'Datos incompletos',
        description: 'Selecciona una plantilla y completa los datos del recurrente.',
      });
      return;
    }

    try {
      const token = await user.getIdToken();
      const endpoint = editingRecurring
        ? `/api/accounting/recurring/${editingRecurring.id}`
        : '/api/accounting/recurring';
      const method = editingRecurring ? 'PATCH' : 'POST';

      const response = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId: activeCompanyId,
          name: recurringName.trim(),
          description: recurringDescription.trim(),
          frequency: recurringFrequency,
          nextRunDate: recurringNextRunDate,
          lines,
          isActive: editingRecurring?.isActive ?? true,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo guardar el recurrente.');
      }

      toast({
        title: 'Recurrente guardado',
        description: 'El asiento recurrente quedó configurado.',
      });

      setRecurringDialogOpen(false);
      await loadRecurring();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo guardar el recurrente.',
      });
    }
  };

  const deleteRecurring = async (recurringId: string) => {
    if (!activeCompanyId || !user) return;

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/accounting/recurring/${recurringId}?companyId=${encodeURIComponent(activeCompanyId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo eliminar el recurrente.');
      }
      await loadRecurring();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo eliminar el recurrente.',
      });
    }
  };

  const handlePublishDraft = async (draftId: string) => {
    if (!activeCompanyId) return;
    try {
      setPublishingId(draftId);
      await publishJournalDraft(activeCompanyId, draftId);
      toast({
        title: 'Borrador publicado',
        description: 'El asiento fue contabilizado correctamente.',
      });
      await loadWorkbench();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al publicar',
        description: error.message || 'No se pudo publicar el borrador.',
      });
    } finally {
      setPublishingId(null);
    }
  };

  const handleDeleteDraft = async (draftId: string) => {
    if (!activeCompanyId) return;
    try {
      setDeletingId(draftId);
      await deleteJournalDraft(activeCompanyId, draftId);
      setSelectedDraftIds((current) => current.filter((id) => id !== draftId));
      toast({
        title: 'Borrador eliminado',
        description: 'El borrador fue eliminado correctamente.',
      });
      await loadWorkbench();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al eliminar',
        description: error.message || 'No se pudo eliminar el borrador.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleReverseEntry = async (entryId: string) => {
    if (!activeCompanyId) return;
    try {
      setReversingId(entryId);
      await reverseJournalEntry({ companyId: activeCompanyId, entryId });
      toast({
        title: 'Asiento revertido',
        description: 'Se registró el asiento de reverso correctamente.',
      });
      await loadWorkbench();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al revertir',
        description: error.message || 'No se pudo revertir el asiento.',
      });
    } finally {
      setReversingId(null);
    }
  };

  const publishSelectedDrafts = async () => {
    if (!activeCompanyId || selectedDraftIds.length === 0) return;

    try {
      setBulkActionLoading('publish');
      let success = 0;
      const failures: string[] = [];

      for (const draftId of selectedDraftIds) {
        try {
          const issues = draftIssueMap.get(draftId) ?? [];
          if (issues.some((issue) => issue.severity === 'error')) {
            failures.push(draftId);
            continue;
          }
          await publishJournalDraft(activeCompanyId, draftId);
          success += 1;
        } catch {
          failures.push(draftId);
        }
      }

      setSelectedDraftIds([]);
      await loadWorkbench();
      toast({
        title: 'Publicación masiva finalizada',
        description:
          failures.length > 0
            ? `Se publicaron ${success} borradores y ${failures.length} quedaron pendientes por error.`
            : `Se publicaron ${success} borradores.`,
      });
    } finally {
      setBulkActionLoading(null);
    }
  };

  const deleteSelectedDrafts = async () => {
    if (!activeCompanyId || selectedDraftIds.length === 0) return;

    try {
      setBulkActionLoading('delete');
      let success = 0;
      for (const draftId of selectedDraftIds) {
        try {
          await deleteJournalDraft(activeCompanyId, draftId);
          success += 1;
        } catch {
          // Continue with remaining drafts.
        }
      }
      setSelectedDraftIds([]);
      await loadWorkbench();
      toast({
        title: 'Eliminación masiva finalizada',
        description: `Se eliminaron ${success} borradores.`,
      });
    } finally {
      setBulkActionLoading(null);
    }
  };

  const exportSelectedDrafts = () => {
    const source = selectedDrafts.length > 0 ? selectedDrafts : drafts;
    downloadCsv(
      'asientos-borradores.csv',
      [
        ['ID', 'Fecha', 'Descripción', 'Partidas', 'Debe', 'Haber', 'Balanceado', 'Estado'],
        ...source.map((draft) => [
          draft.id,
          draft.date,
          draft.description,
          String(draft.lineCount ?? draft.draftLines?.length ?? 0),
          String(draft.totals?.debe ?? 0),
          String(draft.totals?.haber ?? 0),
          draft.isBalanced ? 'Sí' : 'No',
          draftIssueMap.get(draft.id)?.length ? 'Con observaciones' : 'Listo',
        ]),
      ]
    );
  };

  const reverseSelectedAutomatic = async () => {
    if (!activeCompanyId || selectedAutomaticEntries.length === 0) return;

    const reversible = selectedAutomaticEntries.filter(
      (entry) => entry.status === 'contabilizado' && entry.linkedEntryId
    );

    if (reversible.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Sin asientos reversables',
        description: 'Selecciona asientos automáticos ya contabilizados para reversarlos.',
      });
      return;
    }

    try {
      setBulkActionLoading('reverse');
      let success = 0;
      for (const entry of reversible) {
        try {
          await reverseJournalEntry({ companyId: activeCompanyId, entryId: entry.linkedEntryId! });
          success += 1;
        } catch {
          // Continue with remaining items.
        }
      }
      setSelectedAutomaticIds([]);
      await loadWorkbench();
      toast({
        title: 'Reversión masiva finalizada',
        description: `Se revirtieron ${success} asientos automáticos.`,
      });
    } finally {
      setBulkActionLoading(null);
    }
  };

  const exportAutomaticEntries = () => {
    const source = selectedAutomaticEntries.length > 0 ? selectedAutomaticEntries : automaticEntries;
    downloadCsv(
      'asientos-automaticos.csv',
      [
        ['Origen', 'Módulo', 'Fecha', 'Descripción', 'Total', 'Estado', 'Asiento'],
        ...source.map((entry) => [
          entry.sourceLabel,
          automaticModuleLabels[entry.module],
          entry.date,
          entry.description,
          String(entry.total),
          entry.status,
          entry.linkedEntryId ?? '',
        ]),
      ]
    );
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold">Asientos</h1>
            <p className="text-sm text-muted-foreground">
              Borradores, plantillas, recurrentes, automáticos y centro de validación.
            </p>
          </div>
        </div>
        <Button asChild className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90">
          <Link href="/libro-diario/nuevo">
            <Plus className="mr-2 h-4 w-4" />
            Nuevo Asiento
          </Link>
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-6">
          <div className="space-y-1">
            <PeriodBar period={period} onChange={setPeriod} options={['mes', '3m', 'anio', 'custom']} />
            <p className="text-xs text-muted-foreground">Los borradores se muestran todos, sin importar la fecha.</p>
          </div>
          <JournalSummaryCards
            draftsCount={drafts.length}
            totalDraftAmount={totalDraftAmount}
            templatesCount={templates.length}
            recurringCount={recurringEntries.length}
            automaticCount={automaticEntries.length}
            errorCount={errorEntries.length}
          />

          <JournalTabs
            drafts={drafts}
            templates={templates}
            recurringEntries={recurringEntries}
            automaticEntries={automaticEntries}
            errorEntries={errorEntries}
            loadingEntries={loadingEntries}
            loadingAccounts={loadingAccounts}
            loadingTemplates={loadingTemplates}
            loadingRecurring={loadingRecurring}
            selectedDraftIds={selectedDraftIds}
            setSelectedDraftIds={setSelectedDraftIds}
            selectedAutomaticIds={selectedAutomaticIds}
            setSelectedAutomaticIds={setSelectedAutomaticIds}
            draftIssueMap={draftIssueMap}
            publishingId={publishingId}
            deletingId={deletingId}
            reversingId={reversingId}
            bulkActionLoading={bulkActionLoading}
            seedGeneratingKey={seedGeneratingKey}
            exportSelectedDrafts={exportSelectedDrafts}
            deleteSelectedDrafts={deleteSelectedDrafts}
            publishSelectedDrafts={publishSelectedDrafts}
            toggleDraftSelection={toggleDraftSelection}
            openDraftValidation={openDraftValidation}
            openCreateTemplate={openCreateTemplate}
            handlePublishDraft={handlePublishDraft}
            handleDeleteDraft={handleDeleteDraft}
            createSeedTemplate={createSeedTemplate}
            openEditTemplate={openEditTemplate}
            deleteTemplate={deleteTemplate}
            openCreateRecurring={openCreateRecurring}
            openEditRecurring={openEditRecurring}
            deleteRecurring={deleteRecurring}
            exportAutomaticEntries={exportAutomaticEntries}
            reverseSelectedAutomatic={reverseSelectedAutomatic}
            toggleAutomaticSelection={toggleAutomaticSelection}
            handleReverseEntry={handleReverseEntry}
          />
        </div>
      </main>

      <TemplateDialog
        open={templateDialogOpen}
        onOpenChange={setTemplateDialogOpen}
        editingTemplate={editingTemplate}
        templateName={templateName}
        setTemplateName={setTemplateName}
        templateDescription={templateDescription}
        setTemplateDescription={setTemplateDescription}
        saveTemplate={saveTemplate}
      />

      <RecurringDialog
        open={recurringDialogOpen}
        onOpenChange={setRecurringDialogOpen}
        editingRecurring={editingRecurring}
        recurringName={recurringName}
        setRecurringName={setRecurringName}
        recurringDescription={recurringDescription}
        setRecurringDescription={setRecurringDescription}
        recurringTemplateId={recurringTemplateId}
        setRecurringTemplateId={setRecurringTemplateId}
        recurringFrequency={recurringFrequency}
        setRecurringFrequency={setRecurringFrequency}
        recurringNextRunDate={recurringNextRunDate}
        setRecurringNextRunDate={setRecurringNextRunDate}
        templates={templates}
        saveRecurring={saveRecurring}
      />

      <ValidationDialog
        open={validationDialogOpen}
        onOpenChange={setValidationDialogOpen}
        validationTarget={validationTarget}
      />
    </div>
  );
}




