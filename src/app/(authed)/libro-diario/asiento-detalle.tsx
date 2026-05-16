'use client';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';

export type JournalEntry = {
  id: string;
  status: 'DRAFT' | 'POSTED' | 'REVERSED';
  description: string;
  date: string;
  ref?: { module: string; operationId: string };
  totals: { debe: number; haber: number };
  createdAt: any;
  lines?: JournalLine[];
};

export type JournalLine = {
  id: string;
  entryId: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
};

interface AsientoDetalleProps {
  asiento: JournalEntry;
}

const statusLabels: Record<JournalEntry['status'], string> = {
  POSTED: 'Publicado',
  DRAFT: 'Borrador',
  REVERSED: 'Revertido',
};

export function AsientoDetalle({ asiento }: AsientoDetalleProps) {
  const lines = asiento.lines ?? [];

  const formatCurrency = (value: number) => {
    return value !== 0
      ? `$${value.toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`
      : '-';
  };

  const formatDate = (dateString: string) => {
    try {
      return format(new Date(`${dateString}T00:00:00`), 'PPP', { locale: es });
    } catch {
      return dateString;
    }
  };

  const formatDateTime = (timestamp?: { toDate?: () => Date } | string | null) => {
    if (!timestamp) return '';
    try {
      const date = typeof timestamp === 'string' ? new Date(timestamp) : timestamp.toDate?.();
      return date ? format(date, 'dd/MM/yyyy HH:mm') : '';
    } catch {
      return '';
    }
  };

  return (
    <div className="p-6">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <h2 className="font-headline text-2xl font-bold tracking-tight">{asiento.id}</h2>
          <div className="mt-1 text-sm text-muted-foreground">
            <p>Fecha: {formatDate(asiento.date)}</p>
            {asiento.ref && <p>Referencia: {asiento.ref.module} / {asiento.ref.operationId}</p>}
          </div>
        </div>
        <Badge
          variant="outline"
          className={cn(
            'text-sm',
            asiento.status === 'POSTED' && 'border-green-500 bg-green-100 text-green-800',
            asiento.status === 'DRAFT' && 'border-yellow-500 bg-yellow-100 text-yellow-800',
            asiento.status === 'REVERSED' && 'border-red-500 bg-red-100 text-red-800'
          )}
        >
          {statusLabels[asiento.status]}
        </Badge>
      </div>

      <div className="space-y-6">
        <div>
          <h4 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Descripción</h4>
          <p className="text-sm">{asiento.description}</p>
        </div>

        <div>
          <h4 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Partidas Contables</h4>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead className="w-[120px]">Código</TableHead>
                  <TableHead>Cuenta</TableHead>
                  <TableHead className="text-right">Debe</TableHead>
                  <TableHead className="text-right">Haber</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-mono text-xs">{item.accountCode}</TableCell>
                    <TableCell>{item.accountName}</TableCell>
                    <TableCell className="text-right font-mono">{formatCurrency(item.debe)}</TableCell>
                    <TableCell className="text-right font-mono">{formatCurrency(item.haber)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <tfoot>
                <TableRow className="bg-muted/50 font-bold text-foreground hover:bg-muted/50">
                  <TableCell colSpan={2}>TOTALES</TableCell>
                  <TableCell className="text-right font-mono">{formatCurrency(asiento.totals.debe)}</TableCell>
                  <TableCell className="text-right font-mono">{formatCurrency(asiento.totals.haber)}</TableCell>
                </TableRow>
              </tfoot>
            </Table>
          </div>
        </div>

        <div className="flex justify-between pt-4 text-xs text-muted-foreground">
          {asiento.createdAt && <span>Creado: {formatDateTime(asiento.createdAt)}</span>}
        </div>
      </div>
    </div>
  );
}
