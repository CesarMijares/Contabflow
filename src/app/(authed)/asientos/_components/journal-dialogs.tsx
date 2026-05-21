import Link from 'next/link';
import { AlertTriangle, Pencil, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  recurrenceLabels,
  type AccountingTemplate,
  type RecurringEntry,
  type RecurringFrequency,
  type ValidatedDraft,
} from '../_lib/journal-utils';

type TemplateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingTemplate: AccountingTemplate | null;
  templateName: string;
  setTemplateName: (value: string) => void;
  templateDescription: string;
  setTemplateDescription: (value: string) => void;
  saveTemplate: () => void;
};

export function TemplateDialog({
  open,
  onOpenChange,
  editingTemplate,
  templateName,
  setTemplateName,
  templateDescription,
  setTemplateDescription,
  saveTemplate,
}: TemplateDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {editingTemplate ? 'Editar plantilla contable' : 'Guardar como plantilla'}
          </DialogTitle>
          <DialogDescription>Define un nombre reutilizable para este asiento.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="template-name">Nombre</Label>
            <Input
              id="template-name"
              value={templateName}
              onChange={(event) => setTemplateName(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="template-description">Descripción</Label>
            <Textarea
              id="template-description"
              rows={4}
              value={templateDescription}
              onChange={(event) => setTemplateDescription(event.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={() => void saveTemplate()}>Guardar plantilla</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type RecurringDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingRecurring: RecurringEntry | null;
  recurringName: string;
  setRecurringName: (value: string) => void;
  recurringDescription: string;
  setRecurringDescription: (value: string) => void;
  recurringTemplateId: string;
  setRecurringTemplateId: (value: string) => void;
  recurringFrequency: RecurringFrequency;
  setRecurringFrequency: (value: RecurringFrequency) => void;
  recurringNextRunDate: string;
  setRecurringNextRunDate: (value: string) => void;
  templates: AccountingTemplate[];
  saveRecurring: () => void;
};

export function RecurringDialog({
  open,
  onOpenChange,
  editingRecurring,
  recurringName,
  setRecurringName,
  recurringDescription,
  setRecurringDescription,
  recurringTemplateId,
  setRecurringTemplateId,
  recurringFrequency,
  setRecurringFrequency,
  recurringNextRunDate,
  setRecurringNextRunDate,
  templates,
  saveRecurring,
}: RecurringDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {editingRecurring ? 'Editar asiento recurrente' : 'Nuevo asiento recurrente'}
          </DialogTitle>
          <DialogDescription>
            Programa una estructura contable basada en una plantilla existente.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="recurring-name">Nombre</Label>
            <Input
              id="recurring-name"
              value={recurringName}
              onChange={(event) => setRecurringName(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="recurring-description">Descripción</Label>
            <Textarea
              id="recurring-description"
              rows={3}
              value={recurringDescription}
              onChange={(event) => setRecurringDescription(event.target.value)}
            />
          </div>
          {!editingRecurring && (
            <div className="space-y-2">
              <Label>Plantilla base</Label>
              <Select value={recurringTemplateId} onValueChange={setRecurringTemplateId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecciona una plantilla" />
                </SelectTrigger>
                <SelectContent>
                  {templates.map((template) => (
                    <SelectItem key={template.id} value={template.id}>
                      {template.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Frecuencia</Label>
              <Select
                value={recurringFrequency}
                onValueChange={(value) => setRecurringFrequency(value as RecurringFrequency)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(recurrenceLabels).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Próxima ejecución</Label>
              <Input
                type="date"
                value={recurringNextRunDate}
                onChange={(event) => setRecurringNextRunDate(event.target.value)}
              />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={() => void saveRecurring()}>Guardar recurrente</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type ValidationDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  validationTarget: ValidatedDraft | null;
};

export function ValidationDialog({
  open,
  onOpenChange,
  validationTarget,
}: ValidationDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Validación del borrador</DialogTitle>
          <DialogDescription>
            {validationTarget?.entry.description || 'Sin borrador seleccionado'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          {validationTarget?.issues.length ? (
            validationTarget.issues.map((issue) => (
              <div
                key={`${issue.code}-${issue.detail}`}
                className="flex items-start gap-3 rounded-md border p-3"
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
            ))
          ) : (
            <div className="rounded-md border bg-green-50 p-4 text-sm text-green-800">
              El borrador no tiene observaciones y está listo para publicarse.
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
          {validationTarget ? (
            <Button asChild>
              <Link href={`/libro-diario/nuevo?draft=${validationTarget.entry.id}`}>
                <Pencil className="mr-2 h-4 w-4" />
                Editar borrador
              </Link>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
