import type { Dispatch, SetStateAction } from 'react';
import { Loader2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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

export type PurchaseCorrectionForm = {
  numeroDocumento: string;
  fecha: string;
  proveedorNombre: string;
  proveedorRuc: string;
  reason: string;
};

const normalizeDocumentNumber = (value: string) => value.trim().slice(0, 18);

type PurchaseCorrectionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  correctionForm: PurchaseCorrectionForm;
  setCorrectionForm: Dispatch<SetStateAction<PurchaseCorrectionForm>>;
  savingCorrection: boolean;
  saveDocumentCorrection: () => void;
};

export function PurchaseCorrectionDialog({
  open,
  onOpenChange,
  correctionForm,
  setCorrectionForm,
  savingCorrection,
  saveDocumentCorrection,
}: PurchaseCorrectionDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-16px)] w-[calc(100vw-16px)] max-w-2xl overflow-y-auto sm:max-h-[90vh]">
        <DialogHeader>
          <DialogTitle>Corregir documento de compra</DialogTitle>
          <DialogDescription>
            Usa este flujo cuando el proveedor reemplazó una factura emitida como consumidor final o con datos incorrectos. No genera nota de débito.
          </DialogDescription>
        </DialogHeader>

        <Alert className="border-amber-200 bg-amber-50 text-amber-900">
          <AlertTitle>Regla tributaria</AlertTitle>
          <AlertDescription>
            La nota de débito solo aplica para intereses, recargos o recuperación de costos. Para cambio de cliente/RUC se reemplaza el documento soporte.
          </AlertDescription>
        </Alert>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label>Nro. factura corregida</Label>
            <Input
              value={correctionForm.numeroDocumento}
              maxLength={18}
              onChange={(event) =>
                setCorrectionForm((current) => ({
                  ...current,
                  numeroDocumento: normalizeDocumentNumber(event.target.value),
                }))
              }
              placeholder="001-001-000000123"
            />
            <p className="text-xs text-muted-foreground">{correctionForm.numeroDocumento.length}/18 caracteres</p>
          </div>
          <div className="space-y-2">
            <Label>Fecha del comprobante</Label>
            <Input
              type="date"
              value={correctionForm.fecha}
              onChange={(event) =>
                setCorrectionForm((current) => ({ ...current, fecha: event.target.value }))
              }
            />
          </div>
          <div className="space-y-2">
            <Label>Proveedor / razón social</Label>
            <Input
              value={correctionForm.proveedorNombre}
              onChange={(event) =>
                setCorrectionForm((current) => ({ ...current, proveedorNombre: event.target.value }))
              }
            />
          </div>
          <div className="space-y-2">
            <Label>RUC del proveedor</Label>
            <Input
              value={correctionForm.proveedorRuc}
              maxLength={13}
              onChange={(event) =>
                setCorrectionForm((current) => ({
                  ...current,
                  proveedorRuc: event.target.value.replace(/\D/g, '').slice(0, 13),
                }))
              }
              placeholder="13 dígitos"
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label>Motivo interno</Label>
            <Input
              value={correctionForm.reason}
              onChange={(event) =>
                setCorrectionForm((current) => ({ ...current, reason: event.target.value }))
              }
              placeholder="Ej. proveedor reemplazó factura consumidor final"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="rounded-[3px]"
            disabled={savingCorrection}
            onClick={() => onOpenChange(false)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
            disabled={savingCorrection}
            onClick={() => void saveDocumentCorrection()}
          >
            {savingCorrection && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Guardar corrección
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
