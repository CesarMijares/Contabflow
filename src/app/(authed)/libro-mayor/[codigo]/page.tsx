'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { useParams } from 'next/navigation';
import { collection, query } from 'firebase/firestore';
import { ArrowLeft, Upload, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useCollection, useFirebase, useMemoFirebase } from '@/firebase';

type JournalLine = {
  id: string;
  entryId: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
  createdAt?: unknown;
};

type JournalEntry = {
  id: string;
  date: string;
  description: string;
};

const formatCurrency = (value: number) =>
  value !== 0
    ? `$${value.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`
    : '-';

export default function DetalleCuentaPage() {
  const params = useParams<{ codigo: string }>();
  const codigo = typeof params?.codigo === 'string' ? params.codigo : '';
  const { userProfile } = useAuth();
  const { firestore } = useFirebase();

  const journalLinesQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return query(
      collection(
        firestore,
        'companies',
        userProfile.activeCompanyId,
        'journal_lines'
      )
    );
  }, [firestore, userProfile?.activeCompanyId]);

  const journalEntriesQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return query(
      collection(
        firestore,
        'companies',
        userProfile.activeCompanyId,
        'journal_entries'
      )
    );
  }, [firestore, userProfile?.activeCompanyId]);

  const { data: journalLines, isLoading: isLoadingLines } =
    useCollection<JournalLine>(journalLinesQuery);
  const { data: journalEntries, isLoading: isLoadingEntries } =
    useCollection<JournalEntry>(journalEntriesQuery);

  const detail = useMemo(() => {
    const entryMap = new Map((journalEntries ?? []).map((entry) => [entry.id, entry]));
    const accountLines = (journalLines ?? [])
      .filter((line) => line.accountId === codigo || line.accountCode === codigo)
      .map((line) => {
        const entry = entryMap.get(line.entryId);
        return {
          fecha: entry?.date || '',
          ref: line.entryId,
          descripcion: entry?.description || line.accountName,
          debe: Number(line.debe ?? 0),
          haber: Number(line.haber ?? 0),
        };
      })
      .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));

    let runningBalance = 0;
    const movimientos = accountLines.map((line) => {
      runningBalance += line.debe - line.haber;
      return {
        ...line,
        saldo: runningBalance,
      };
    });

    const totalDebe = movimientos.reduce((sum, item) => sum + item.debe, 0);
    const totalHaber = movimientos.reduce((sum, item) => sum + item.haber, 0);
    const cuentaNombre =
      (journalLines ?? []).find((line) => line.accountId === codigo || line.accountCode === codigo)
        ?.accountName || 'Cuenta sin nombre';

    return {
      cuenta: {
        codigo,
        nombre: cuentaNombre,
        status: 'Activa',
      },
      movimientos,
      totalDebe,
      totalHaber,
      saldoFinal: totalDebe - totalHaber,
      debeItems: movimientos.filter((item) => item.debe > 0),
      haberItems: movimientos.filter((item) => item.haber > 0),
    };
  }, [codigo, journalEntries, journalLines]);

  const isLoading = isLoadingLines || isLoadingEntries;

  return (
    <div className="flex min-h-screen w-full flex-col bg-muted/40">
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex items-center justify-between">
          <div className="flex flex-col gap-2">
            <Button variant="link" className="h-auto self-start p-0" asChild>
              <Link href="/libro-mayor">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Volver al listado
              </Link>
            </Button>
            <h1 className="font-headline text-3xl font-bold">{detail.cuenta.nombre}</h1>
            <p className="text-muted-foreground">
              Código: {detail.cuenta.codigo} •{' '}
              <span className="text-green-600">{detail.cuenta.status}</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" disabled>
              <Upload className="mr-2 h-4 w-4" />
              Exportar
            </Button>
            <Button className="bg-[#1e61f0] hover:bg-[#1e61f0]/90" disabled>
              <Printer className="mr-2 h-4 w-4" />
              Imprimir
            </Button>
          </div>
        </div>

        {isLoading ? (
          <>
            <Skeleton className="h-80 w-full" />
            <Skeleton className="h-96 w-full" />
          </>
        ) : (
          <>
            <Card>
              <CardHeader className="text-center">
                <CardTitle className="font-headline text-2xl">{detail.cuenta.nombre}</CardTitle>
                <p className="text-sm text-muted-foreground">
                  Cuenta: {detail.cuenta.codigo}
                </p>
              </CardHeader>
              <CardContent>
                <div className="overflow-hidden rounded-lg border">
                  <div className="grid grid-cols-2">
                    <div className="bg-slate-800 p-2 text-center font-bold text-white">DEBE</div>
                    <div className="bg-slate-800 p-2 text-center font-bold text-white">HABER</div>
                  </div>
                  <div className="grid grid-cols-2">
                    <div className="border-r">
                      {detail.debeItems.length > 0 ? (
                        detail.debeItems.map((item, index) => (
                          <div key={index} className="flex justify-between border-b p-3">
                            <div>
                              <p className="font-medium">{item.descripcion}</p>
                              {(item.fecha || item.ref) && (
                                <p className="text-xs text-muted-foreground">
                                  {item.fecha} • {item.ref}
                                </p>
                              )}
                            </div>
                            <p className="font-mono">{formatCurrency(item.debe)}</p>
                          </div>
                        ))
                      ) : (
                        <div className="p-4 text-sm text-muted-foreground">Sin movimientos al debe.</div>
                      )}
                    </div>
                    <div>
                      {detail.haberItems.length > 0 ? (
                        detail.haberItems.map((item, index) => (
                          <div key={index} className="flex justify-between border-b p-3">
                            <div>
                              <p className="font-medium">{item.descripcion}</p>
                              {(item.fecha || item.ref) && (
                                <p className="text-xs text-muted-foreground">
                                  {item.fecha} • {item.ref}
                                </p>
                              )}
                            </div>
                            <p className="font-mono">{formatCurrency(item.haber)}</p>
                          </div>
                        ))
                      ) : (
                        <div className="p-4 text-sm text-muted-foreground">Sin movimientos al haber.</div>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2">
                    <div className="flex justify-between border-r bg-muted/50 p-3 font-bold">
                      <span>TOTAL DEBE:</span>
                      <span className="font-mono text-blue-600">
                        {formatCurrency(detail.totalDebe)}
                      </span>
                    </div>
                    <div className="flex justify-between bg-muted/50 p-3 font-bold">
                      <span>TOTAL HABER:</span>
                      <span className="font-mono text-blue-600">
                        {formatCurrency(detail.totalHaber)}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2">
                    <div className="border-r" />
                    <div className="flex justify-between p-3 font-bold">
                      <span>Saldo Final:</span>
                      <span className="font-mono text-green-600">
                        {formatCurrency(detail.saldoFinal)}
                      </span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="font-headline text-xl">
                  Movimientos Detallados
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50 hover:bg-muted/50">
                        <TableHead>Fecha</TableHead>
                        <TableHead>Referencia</TableHead>
                        <TableHead>Descripción</TableHead>
                        <TableHead className="text-right">Debe</TableHead>
                        <TableHead className="text-right">Haber</TableHead>
                        <TableHead className="text-right">Saldo</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {detail.movimientos.length > 0 ? (
                        detail.movimientos.map((mov, index) => (
                          <TableRow key={index}>
                            <TableCell>{mov.fecha}</TableCell>
                            <TableCell className="text-muted-foreground">{mov.ref}</TableCell>
                            <TableCell className="font-medium">{mov.descripcion}</TableCell>
                            <TableCell className="text-right font-mono">
                              {formatCurrency(mov.debe)}
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {formatCurrency(mov.haber)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-blue-600">
                              {formatCurrency(mov.saldo)}
                            </TableCell>
                          </TableRow>
                        ))
                      ) : (
                        <TableRow>
                          <TableCell
                            colSpan={6}
                            className="py-8 text-center text-sm text-muted-foreground"
                          >
                            Esta cuenta todavía no tiene movimientos registrados.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
