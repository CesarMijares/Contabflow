'use client';

import { useState } from 'react';
import { CheckCircle2, Printer, ScanLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import {
  getScannerDevices,
  getScannerHealth,
  scanDocumentFromLocalAgent,
  type ScannerDevice,
} from '@/lib/local-scanner-agent';

type LocalScannerButtonProps = {
  documentType: 'purchase-invoice' | 'sales-invoice' | 'generic';
  disabled?: boolean;
  onScanned: (file: File) => void;
};

export function LocalScannerButton({ documentType, disabled, onScanned }: LocalScannerButtonProps) {
  const { toast } = useToast();
  const [isDetecting, setIsDetecting] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<ScannerDevice | null>(null);
  const [isScannerDialogOpen, setIsScannerDialogOpen] = useState(false);

  const showScannerError = (error: any) => {
    const message =
      error.message ||
      'Instala y abre el agente local de ContabFlow para escanear desde un equipo Windows.';
    toast({
      title: message.includes('tardo demasiado') ? 'Scanner sin respuesta final' : 'Scanner local no disponible',
      description: message,
      variant: 'destructive',
    });
  };

  const detectScanner = async () => {
    setIsDetecting(true);
    try {
      await getScannerHealth();
      const devices = await getScannerDevices();
      const detectedDevice: ScannerDevice | undefined =
        devices.find((device) => device.isDefault) ?? devices[0];

      if (!detectedDevice) {
        throw new Error('No hay scanners disponibles en el agente local.');
      }

      setSelectedDevice(detectedDevice);
      setIsScannerDialogOpen(true);
    } catch (error: any) {
      showScannerError(error);
    } finally {
      setIsDetecting(false);
    }
  };

  const handleScan = async () => {
    if (!selectedDevice) {
      await detectScanner();
      return;
    }

    setIsScanning(true);
    try {
      const file = await scanDocumentFromLocalAgent({
        deviceId: selectedDevice.id,
        documentType,
      });
      onScanned(file);
      setIsScannerDialogOpen(false);
      toast({
        title: 'Documento escaneado',
        description: `Scanner usado: ${selectedDevice.name}. Revisa el documento antes de guardar.`,
      });
    } catch (error: any) {
      showScannerError(error);
    } finally {
      setIsScanning(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="w-fit rounded-[3px]"
        disabled={disabled || isDetecting || isScanning}
        onClick={() => void detectScanner()}
      >
        <ScanLine className="mr-2 h-4 w-4" />
        {isDetecting ? 'Detectando scanner...' : isScanning ? 'Escaneando...' : 'Escanear desde equipo'}
      </Button>

      <Dialog open={isScannerDialogOpen} onOpenChange={setIsScannerDialogOpen}>
        <DialogContent className="max-h-[calc(100vh-16px)] w-[calc(100vw-16px)] max-w-md overflow-y-auto rounded-[6px]">
          <DialogHeader>
            <DialogTitle>Scanner detectado</DialogTitle>
            <DialogDescription>
              Confirma el dispositivo antes de iniciar el escaneo del documento.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-[6px] border border-blue-100 bg-blue-50 p-4">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[6px] bg-white shadow-sm ring-1 ring-blue-100">
                <Printer className="h-9 w-9 text-blue-700" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  Dispositivo listo
                </div>
                <p className="mt-1 break-words text-base font-semibold text-slate-950">
                  {selectedDevice?.name ?? 'Scanner local'}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Conexion local WIA por agente ContabFlow
                </p>
              </div>
            </div>

            {isScanning && (
              <div className="mt-4">
                <div className="mb-2 flex items-center justify-between text-xs font-medium text-emerald-700">
                  <span>Escaneando documento</span>
                  <span>Procesando...</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-emerald-100">
                  <div className="h-full w-1/2 animate-[scanner-progress_1.4s_ease-in-out_infinite] rounded-full bg-emerald-500" />
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="w-full rounded-[3px] sm:w-auto"
              disabled={isScanning}
              onClick={() => setIsScannerDialogOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              className="w-full rounded-[3px] bg-blue-600 hover:bg-blue-700 sm:w-auto"
              disabled={isScanning}
              onClick={() => void handleScan()}
            >
              <ScanLine className="mr-2 h-4 w-4" />
              {isScanning ? 'Escaneando...' : 'Escanear documento'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
