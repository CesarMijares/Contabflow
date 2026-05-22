import Link from 'next/link';
import type { Dispatch, SetStateAction } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock3,
  CopyPlus,
  Download,
  FileCheck2,
  FileSpreadsheet,
  Pencil,
  Plus,
  Save,
  Trash2,
  Undo2,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  automaticModuleLabels,
  formatMoney,
  formatShortDate,
  recurrenceLabels,
  templateSeeds,
  type AccountingTemplate,
  type AutomaticEntry,
  type JournalEntry,
  type RecurringEntry,
  type TemplateSeed,
  type ValidationIssue,
  type ValidatedDraft,
} from '../_lib/journal-utils';

type JournalTabsProps = {
  drafts: JournalEntry[];
  templates: AccountingTemplate[];
  recurringEntries: RecurringEntry[];
  automaticEntries: AutomaticEntry[];
  errorEntries: ValidatedDraft[];
  loadingEntries: boolean;
  loadingAccounts: boolean;
  loadingTemplates: boolean;
  loadingRecurring: boolean;
  selectedDraftIds: string[];
  setSelectedDraftIds: Dispatch<SetStateAction<string[]>>;
  selectedAutomaticIds: string[];
  setSelectedAutomaticIds: Dispatch<SetStateAction<string[]>>;
  draftIssueMap: Map<string, ValidationIssue[]>;
  publishingId: string | null;
  deletingId: string | null;
  reversingId: string | null;
  bulkActionLoading: string | null;
  seedGeneratingKey: string | null;
  exportSelectedDrafts: () => void;
  deleteSelectedDrafts: () => Promise<void>;
  publishSelectedDrafts: () => Promise<void>;
  toggleDraftSelection: (draftId: string, checked: boolean) => void;
  openDraftValidation: (draft: JournalEntry) => void;
  openCreateTemplate: (draft: JournalEntry) => void;
  handlePublishDraft: (draftId: string) => Promise<void>;
  handleDeleteDraft: (draftId: string) => Promise<void>;
  createSeedTemplate: (seed: TemplateSeed) => Promise<void>;
  openEditTemplate: (template: AccountingTemplate) => void;
  deleteTemplate: (templateId: string) => Promise<void>;
  openCreateRecurring: () => void;
  openEditRecurring: (entry: RecurringEntry) => void;
  deleteRecurring: (entryId: string) => Promise<void>;
  exportAutomaticEntries: () => void;
  reverseSelectedAutomatic: () => Promise<void>;
  toggleAutomaticSelection: (entryId: string, checked: boolean) => void;
  handleReverseEntry: (entryId: string) => Promise<void>;
};

export function JournalTabs({
  drafts,
  templates,
  recurringEntries,
  automaticEntries,
  errorEntries,
  loadingEntries,
  loadingAccounts,
  loadingTemplates,
  loadingRecurring,
  selectedDraftIds,
  setSelectedDraftIds,
  selectedAutomaticIds,
  setSelectedAutomaticIds,
  draftIssueMap,
  publishingId,
  deletingId,
  reversingId,
  bulkActionLoading,
  seedGeneratingKey,
  exportSelectedDrafts,
  deleteSelectedDrafts,
  publishSelectedDrafts,
  toggleDraftSelection,
  openDraftValidation,
  openCreateTemplate,
  handlePublishDraft,
  handleDeleteDraft,
  createSeedTemplate,
  openEditTemplate,
  deleteTemplate,
  openCreateRecurring,
  openEditRecurring,
  deleteRecurring,
  exportAutomaticEntries,
  reverseSelectedAutomatic,
  toggleAutomaticSelection,
  handleReverseEntry,
}: JournalTabsProps) {
  return (
    <Tabs defaultValue="drafts" className="space-y-4">
      <TabsList className="grid w-full grid-cols-5">
        <TabsTrigger value="drafts">Borradores</TabsTrigger>
        <TabsTrigger value="templates">Plantillas</TabsTrigger>
        <TabsTrigger value="recurring">Recurrentes</TabsTrigger>
        <TabsTrigger value="automatic">Automáticos</TabsTrigger>
        <TabsTrigger value="errors">Validación</TabsTrigger>
      </TabsList>

      <TabsContent value="drafts">
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <CardTitle>Borradores de asientos</CardTitle>
                <CardDescription>
                  Asientos no publicados, con validación previa, edición, publicación y eliminación.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={exportSelectedDrafts} disabled={drafts.length === 0}>
                  <Download className="mr-2 h-4 w-4" />
                  Exportar
                </Button>
                <Button
                  variant="outline"
                  onClick={() => void deleteSelectedDrafts()}
                  disabled={selectedDraftIds.length === 0 || bulkActionLoading !== null}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Eliminar varios
                </Button>
                <Button
                  onClick={() => void publishSelectedDrafts()}
                  disabled={selectedDraftIds.length === 0 || bulkActionLoading !== null}
                >
                  <FileCheck2 className="mr-2 h-4 w-4" />
                  Publicar varios
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {loadingEntries || loadingAccounts ? (
              <div className="py-10 text-center text-muted-foreground">Cargando borradores...</div>
            ) : drafts.length > 0 ? (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">
                        <Checkbox
                          checked={selectedDraftIds.length === drafts.length && drafts.length > 0}
                          onCheckedChange={(checked) =>
                            setSelectedDraftIds(checked ? drafts.map((draft) => draft.id) : [])
                          }
                        />
                      </TableHead>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Descripción</TableHead>
                      <TableHead>Partidas</TableHead>
                      <TableHead>Total</TableHead>
                      <TableHead>Validación</TableHead>
                      <TableHead className="text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {drafts.map((draft) => {
                      const issues = draftIssueMap.get(draft.id) ?? [];
                      const hasErrors = issues.some((issue) => issue.severity === 'error');
                      return (
                        <TableRow key={draft.id}>
                          <TableCell>
                            <Checkbox
                              checked={selectedDraftIds.includes(draft.id)}
                              onCheckedChange={(checked) => toggleDraftSelection(draft.id, Boolean(checked))}
                            />
                          </TableCell>
                          <TableCell>{formatShortDate(draft.date)}</TableCell>
                          <TableCell>
                            <div className="space-y-1">
                              <p className="font-medium">{draft.description}</p>
                              <p className="font-mono text-xs text-muted-foreground">{draft.id}</p>
                            </div>
                          </TableCell>
                          <TableCell>{draft.lineCount ?? draft.draftLines?.length ?? 0}</TableCell>
                          <TableCell>{formatMoney(draft.totals?.debe ?? 0)}</TableCell>
                          <TableCell>
                            {issues.length === 0 ? (
                              <Badge className="bg-green-100 text-green-800">Listo</Badge>
                            ) : hasErrors ? (
                              <Badge className="bg-red-100 text-red-800">{issues.length} error(es)</Badge>
                            ) : (
                              <Badge className="bg-amber-100 text-amber-800">
                                {issues.length} observación(es)
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-2">
                              <Button variant="outline" size="sm" onClick={() => openDraftValidation(draft)}>
                                <CheckCircle2 className="mr-2 h-4 w-4" />
                                Validar
                              </Button>
                              <Button variant="outline" size="sm" asChild>
                                <Link href={`/libro-diario/nuevo?draft=${draft.id}`}>
                                  <Pencil className="mr-2 h-4 w-4" />
                                  Editar
                                </Link>
                              </Button>
                              <Button variant="outline" size="sm" onClick={() => openCreateTemplate(draft)}>
                                <Save className="mr-2 h-4 w-4" />
                                Plantilla
                              </Button>
                              <Button
                                size="sm"
                                onClick={() => void handlePublishDraft(draft.id)}
                                disabled={publishingId === draft.id || hasErrors}
                              >
                                <FileCheck2 className="mr-2 h-4 w-4" />
                                {publishingId === draft.id ? 'Publicando...' : 'Publicar'}
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="text-destructive"
                                onClick={() => void handleDeleteDraft(draft.id)}
                                disabled={deletingId === draft.id}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <div className="rounded-md border py-12 text-center text-muted-foreground">
                No hay borradores guardados.
              </div>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="templates">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Catálogo sugerido de plantillas</CardTitle>
              <CardDescription>
                Genera plantillas predefinidas usando tu plan de cuentas actual. Incluye plantillas operativas y tributarias; si falta una cuenta clave, el sistema te lo dirá antes de crearla.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {templateSeeds.map((seed) => (
                <div key={seed.key} className="rounded-md border p-4">
                  <div className="mb-3 space-y-1">
                    <p className="font-medium">{seed.name}</p>
                    <p className="text-sm text-muted-foreground">{seed.description}</p>
                  </div>
                  <Button
                    className="w-full"
                    variant="outline"
                    onClick={() => void createSeedTemplate(seed)}
                    disabled={seedGeneratingKey !== null}
                  >
                    <FileSpreadsheet className="mr-2 h-4 w-4" />
                    {seedGeneratingKey === seed.key ? 'Generando...' : 'Crear plantilla'}
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Plantillas contables</CardTitle>
              <CardDescription>
                Nómina, depreciación, provisiones, cierre, apertura, ajustes e impuestos, más IVA, retenciones, renta, ISD e ICE.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {loadingTemplates ? (
                <div className="py-10 text-center text-muted-foreground">Cargando plantillas...</div>
              ) : templates.length > 0 ? (
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Nombre</TableHead>
                        <TableHead>Descripción</TableHead>
                        <TableHead>Partidas</TableHead>
                        <TableHead>Total</TableHead>
                        <TableHead className="text-right">Acciones</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {templates.map((template) => (
                        <TableRow key={template.id}>
                          <TableCell className="font-medium">{template.name}</TableCell>
                          <TableCell>{template.description || 'Sin descripción'}</TableCell>
                          <TableCell>{template.lineCount}</TableCell>
                          <TableCell>{formatMoney(template.totals?.debe ?? 0)}</TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-2">
                              <Button variant="outline" size="sm" asChild>
                                <Link href={`/libro-diario/nuevo?template=${template.id}`}>
                                  <CopyPlus className="mr-2 h-4 w-4" />
                                  Usar
                                </Link>
                              </Button>
                              <Button variant="outline" size="sm" onClick={() => openEditTemplate(template)}>
                                <Pencil className="mr-2 h-4 w-4" />
                                Editar
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="text-destructive"
                                onClick={() => void deleteTemplate(template.id)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <div className="rounded-md border py-12 text-center text-muted-foreground">
                  Aún no hay plantillas. Puedes generarlas desde el catálogo o guardarlas desde un borrador.
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </TabsContent>

      <TabsContent value="recurring">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-4">
              <div>
                <CardTitle>Asientos recurrentes</CardTitle>
                <CardDescription>
                  Frecuencias mensual, quincenal, trimestral y anual con próxima fecha de ejecución.
                </CardDescription>
              </div>
              <Button onClick={openCreateRecurring}>
                <Plus className="mr-2 h-4 w-4" />
                Nuevo recurrente
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {loadingRecurring ? (
              <div className="py-10 text-center text-muted-foreground">Cargando recurrentes...</div>
            ) : recurringEntries.length > 0 ? (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nombre</TableHead>
                      <TableHead>Frecuencia</TableHead>
                      <TableHead>Próxima ejecución</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead className="text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recurringEntries.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell>
                          <div className="font-medium">{entry.name}</div>
                          <div className="text-xs text-muted-foreground">{entry.description}</div>
                        </TableCell>
                        <TableCell>{recurrenceLabels[entry.frequency] ?? entry.frequency}</TableCell>
                        <TableCell>{formatShortDate(entry.nextRunDate)}</TableCell>
                        <TableCell>
                          {entry.isActive ? (
                            <Badge className="bg-green-100 text-green-800">Activo</Badge>
                          ) : (
                            <Badge variant="secondary">Pausado</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button variant="outline" size="sm" asChild>
                              <Link href={`/libro-diario/nuevo?recurring=${entry.id}`}>
                                <Clock3 className="mr-2 h-4 w-4" />
                                Usar ahora
                              </Link>
                            </Button>
                            <Button variant="outline" size="sm" onClick={() => openEditRecurring(entry)}>
                              <Pencil className="mr-2 h-4 w-4" />
                              Editar
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-destructive"
                              onClick={() => void deleteRecurring(entry.id)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <div className="rounded-md border py-12 text-center text-muted-foreground">
                No hay asientos recurrentes configurados.
              </div>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="automatic">
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <CardTitle>Asientos automáticos pendientes</CardTitle>
                <CardDescription>
                  Origen por facturación, notas de crédito, tesorería, inventario y producción, con estado pendiente, contabilizado o error.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={exportAutomaticEntries} disabled={automaticEntries.length === 0}>
                  <Download className="mr-2 h-4 w-4" />
                  Exportar
                </Button>
                <Button
                  variant="outline"
                  onClick={() => void reverseSelectedAutomatic()}
                  disabled={selectedAutomaticIds.length === 0 || bulkActionLoading !== null}
                >
                  <Undo2 className="mr-2 h-4 w-4" />
                  Reversar lote
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {loadingEntries ? (
              <div className="py-10 text-center text-muted-foreground">Cargando asientos automáticos...</div>
            ) : automaticEntries.length > 0 ? (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">
                        <Checkbox
                          checked={selectedAutomaticIds.length === automaticEntries.length && automaticEntries.length > 0}
                          onCheckedChange={(checked) =>
                            setSelectedAutomaticIds(checked ? automaticEntries.map((entry) => entry.id) : [])
                          }
                        />
                      </TableHead>
                      <TableHead>Origen</TableHead>
                      <TableHead>Módulo</TableHead>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Total</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead className="text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {automaticEntries.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell>
                          <Checkbox
                            checked={selectedAutomaticIds.includes(entry.id)}
                            onCheckedChange={(checked) => toggleAutomaticSelection(entry.id, Boolean(checked))}
                          />
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            <p className="font-medium">{entry.sourceLabel}</p>
                            <p className="text-xs text-muted-foreground">{entry.description}</p>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            <Bot className="mr-2 h-3 w-3" />
                            {automaticModuleLabels[entry.module]}
                          </Badge>
                        </TableCell>
                        <TableCell>{formatShortDate(entry.date)}</TableCell>
                        <TableCell>{formatMoney(entry.total)}</TableCell>
                        <TableCell>
                          {entry.status === 'contabilizado' ? (
                            <Badge className="bg-green-100 text-green-800">Contabilizado</Badge>
                          ) : entry.status === 'error' ? (
                            <Badge className="bg-red-100 text-red-800">Error</Badge>
                          ) : (
                            <Badge className="bg-amber-100 text-amber-800">Pendiente</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            {entry.linkedEntryId ? (
                              <Button variant="outline" size="sm" asChild>
                                <Link href={`/libro-diario/${entry.linkedEntryId}`}>
                                  <CheckCircle2 className="mr-2 h-4 w-4" />
                                  Ver asiento
                                </Link>
                              </Button>
                            ) : null}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void handleReverseEntry(entry.linkedEntryId!)}
                              disabled={
                                !entry.linkedEntryId ||
                                entry.status !== 'contabilizado' ||
                                reversingId === entry.linkedEntryId
                              }
                            >
                              <Undo2 className="mr-2 h-4 w-4" />
                              {reversingId === entry.linkedEntryId ? 'Revirtiendo...' : 'Reversar'}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <div className="rounded-md border py-12 text-center text-muted-foreground">
                Aún no hay asientos automáticos identificados.
              </div>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="errors">
        <Card>
          <CardHeader>
            <CardTitle>Centro de validación</CardTitle>
            <CardDescription>
              Descuadres, cuenta inactiva, inexistente, período cerrado y referencia faltante.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loadingEntries || loadingAccounts ? (
              <div className="py-10 text-center text-muted-foreground">Validando borradores...</div>
            ) : errorEntries.length > 0 ? (
              <div className="space-y-4">
                {errorEntries.map(({ entry, issues }) => (
                  <div key={entry.id} className="rounded-md border p-4">
                    <div className="mb-3 flex items-start justify-between gap-4">
                      <div>
                        <p className="font-medium">{entry.description}</p>
                        <p className="text-xs text-muted-foreground">
                          {entry.id} · {formatShortDate(entry.date)}
                        </p>
                      </div>
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/libro-diario/nuevo?draft=${entry.id}`}>
                          <Pencil className="mr-2 h-4 w-4" />
                          Corregir
                        </Link>
                      </Button>
                    </div>
                    <div className="space-y-2">
                      {issues.map((issue) => (
                        <div
                          key={`${entry.id}-${issue.code}-${issue.detail}`}
                          className="flex items-start gap-3 rounded-md border bg-muted/30 p-3"
                        >
                          {issue.severity === 'error' ? (
                            <XCircle className="mt-0.5 h-4 w-4 text-red-600" />
                          ) : (
                            <AlertTriangle className="mt-0.5 h-4 w-4 text-amber-600" />
                          )}
                          <div>
                            <p className="text-sm font-medium">{issue.label}</p>
                            <p className="text-sm text-muted-foreground">{issue.detail}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-md border py-12 text-center text-muted-foreground">
                No se detectaron errores en borradores.
              </div>
            )}
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
