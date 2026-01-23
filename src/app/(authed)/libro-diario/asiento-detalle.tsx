'use client';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { useCollection, useFirebase, useMemoFirebase } from '@/firebase';
import { useAuth } from '@/contexts/auth-context';
import { collection, query, where } from 'firebase/firestore';
import { Skeleton } from '@/components/ui/skeleton';

// Types based on the new data model
export type JournalEntry = {
  id: string;
  status: 'DRAFT' | 'POSTED' | 'REVERSED';
  description: string;
  date: string;
  ref?: { module: string; operationId: string };
  totals: { debe: number; haber: number };
  createdAt: any; // Firestore Timestamp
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

export function AsientoDetalle({ asiento }: AsientoDetalleProps) {
  const { userProfile } = useAuth();
  const { firestore } = useFirebase();

  const linesQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return query(
        collection(firestore, 'companies', userProfile.activeCompanyId, 'journal_lines'),
        where('entryId', '==', asiento.id)
    );
  }, [firestore, userProfile?.activeCompanyId, asiento.id]);

  const { data: lines, isLoading } = useCollection<JournalLine>(linesQuery);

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
    } catch (e) {
      return dateString;
    }
  };

  const formatDateTime = (timestamp?: { toDate: () => Date }) => {
    if (!timestamp) return '';
    try {
      return format(timestamp.toDate(), "dd/MM/yyyy HH:mm");
    } catch (e) {
      return '';
    }
  }

  return (
    <div className="p-6">
      <div className="flex items-start justify-between mb-4">
        <div>
          <h2 className="text-2xl font-bold font-headline tracking-tight">{asiento.id}</h2>
          <div className="text-sm text-muted-foreground mt-1">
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
          {asiento.status}
        </Badge>
      </div>
      
      <div className="space-y-6">
        <div>
          <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-1">Descripción</h4>
          <p className="text-sm">{asiento.description}</p>
        </div>
        
        <div>
           <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-2">Partidas Contables</h4>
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
                  {isLoading ? (
                    Array.from({length: 3}).map((_, i) => (
                      <TableRow key={i}>
                        <TableCell colSpan={4}><Skeleton className="h-5 w-full" /></TableCell>
                      </TableRow>
                    ))
                  ) : (
                    lines?.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="font-mono text-xs">{item.accountCode}</TableCell>
                        <TableCell>{item.accountName}</TableCell>
                        <TableCell className="text-right font-mono">{formatCurrency(item.debe)}</TableCell>
                        <TableCell className="text-right font-mono">{formatCurrency(item.haber)}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
                 <tfoot>
                  <TableRow className="bg-muted/50 font-bold text-foreground hover:bg-muted/50">
                    <TableCell colSpan={2}>TOTALES</TableCell>
                    <TableCell className="text-right font-mono">
                      {formatCurrency(asiento.totals.debe)}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                       {formatCurrency(asiento.totals.haber)}
                    </TableCell>
                  </TableRow>
                </tfoot>
              </Table>
            </div>
        </div>

        <div className="flex justify-between text-xs text-muted-foreground pt-4">
          {asiento.createdAt && (
            <span>Creado: {formatDateTime(asiento.createdAt)}</span>
          )}
        </div>
      </div>
    </div>
  );
}
