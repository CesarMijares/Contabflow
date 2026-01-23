'use client';

import { useState } from 'react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Upload,
  Check,
  Lightbulb,
  Banknote,
  ReceiptText,
  X,
  History,
  CheckCircle,
  FileClock,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

type Transaction = {
  id: string;
  date: string;
  description: string;
  amount: number;
  type: 'credit' | 'debit' | 'income' | 'expense';
};

type MatchedPair = {
  id: string;
  reconciliationDate: string;
  bankTransaction: Transaction;
  contabflowTransaction: Transaction;
};

const initialBankTransactions: Transaction[] = [
  {
    id: 'tx_bank_1',
    date: '2026-01-15',
    description: 'Pago SPEI de TECH SOLUTIONS INC',
    amount: 1500.0,
    type: 'credit',
  },
  {
    id: 'tx_bank_2',
    date: '2026-01-14',
    description: 'Comisión por servicio mensual',
    amount: -5.0,
    type: 'debit',
  },
  {
    id: 'tx_bank_3',
    date: '2026-01-14',
    description: 'Pago con TDD en STARBUCKS',
    amount: -7.5,
    type: 'debit',
  },
];

const initialContabflowTransactions: Transaction[] = [
  {
    id: 'tx_cont_1',
    date: '2026-01-15',
    description: 'Venta de Servicios - Factura #123',
    amount: 1500.0,
    type: 'income',
  },
  {
    id: 'tx_cont_3',
    date: '2026-01-10',
    description: 'Compra de papelería',
    amount: -50.0,
    type: 'expense',
  },
];

const initialHistory: MatchedPair[] = [
    {
        id: 'match_1',
        reconciliationDate: '2026-01-13',
        bankTransaction: {
            id: 'tx_bank_4',
            date: '2026-01-12',
            description: 'Transferencia de INNOVATE CORP',
            amount: 850.5,
            type: 'credit',
        },
        contabflowTransaction: {
            id: 'tx_cont_2',
            date: '2026-01-12',
            description: 'Venta de Producto - Factura #122',
            amount: 850.5,
            type: 'income',
        }
    }
]

const formatCurrency = (value: number) => {
    return `${value < 0 ? '-' : ''}$${Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export default function ConciliacionBancariaPage() {
  const { toast } = useToast();
  const [bankTransactions, setBankTransactions] = useState<Transaction[]>(initialBankTransactions);
  const [contabflowTransactions, setContabflowTransactions] = useState<Transaction[]>(initialContabflowTransactions);
  const [reconciliationHistory, setReconciliationHistory] = useState<MatchedPair[]>(initialHistory);

  const [selectedBankTxId, setSelectedBankTxId] = useState<string | null>(null);
  const [selectedContabflowTxId, setSelectedContabflowTxId] = useState<string | null>(null);

  const handleSelectBankTx = (id: string) => {
    setSelectedBankTxId(prev => (prev === id ? null : id));
  };

  const handleSelectContabflowTx = (id: string) => {
    setSelectedContabflowTxId(prev => (prev === id ? null : id));
  };
  
  const closeActionBar = () => {
    setSelectedBankTxId(null);
    setSelectedContabflowTxId(null);
  };
  
  const handleConfirmMatch = () => {
    if (!selectedBankTxId || !selectedContabflowTxId) return;

    const bankTx = bankTransactions.find(t => t.id === selectedBankTxId);
    const contabflowTx = contabflowTransactions.find(t => t.id === selectedContabflowTxId);

    if (!bankTx || !contabflowTx) return;

    // Add to history
    const newMatch: MatchedPair = {
        id: `match_${Date.now()}`,
        reconciliationDate: format(new Date(), 'yyyy-MM-dd'),
        bankTransaction: bankTx,
        contabflowTransaction: contabflowTx,
    };
    setReconciliationHistory(prev => [newMatch, ...prev]);

    // Remove from pending lists
    setBankTransactions(prev => prev.filter(t => t.id !== selectedBankTxId));
    setContabflowTransactions(prev => prev.filter(t => t.id !== selectedContabflowTxId));

    toast({
      title: '¡Conciliado!',
      description: 'El movimiento bancario y el registro contable han sido emparejados.',
    });

    closeActionBar();
  };

  const canMatch = selectedBankTxId && selectedContabflowTxId;
  const selectedBankTx = bankTransactions.find(t => t.id === selectedBankTxId);
  const selectedContabflowTx = contabflowTransactions.find(t => t.id === selectedContabflowTxId);


  return (
    <div className="flex h-full flex-col bg-muted/10">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Conciliación Bancaria
            </h1>
            <p className="text-sm text-muted-foreground">
              Compara tus movimientos bancarios con tus registros contables.
            </p>
          </div>
        </div>
        <Button className="rounded-[3px]">
          <Upload className="mr-2 h-4 w-4" />
          Importar Extracto
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Columna Izquierda: Movimientos Bancarios */}
          <Card className="rounded-[5px]">
            <CardHeader>
              <CardTitle>Movimientos Bancarios</CardTitle>
              <CardDescription>Movimientos importados desde tu banco.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Descripción</TableHead>
                      <TableHead className="text-right">Monto</TableHead>
                      <TableHead>Estado</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bankTransactions.map((tx) => (
                      <TableRow
                        key={tx.id}
                        onClick={() => handleSelectBankTx(tx.id)}
                        className={`cursor-pointer transition-colors ${selectedBankTxId === tx.id ? 'bg-primary/10' : 'hover:bg-muted/50'}`}
                      >
                        <TableCell className="w-[100px]">{tx.date}</TableCell>
                        <TableCell className="font-medium">{tx.description}</TableCell>
                        <TableCell className={`text-right font-mono ${tx.type === 'credit' ? 'text-green-600' : 'text-red-600'}`}>
                           {formatCurrency(tx.amount)}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800">
                            <FileClock className="mr-1 h-3 w-3" />
                            Pendiente
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                     {bankTransactions.length === 0 && (
                        <TableRow>
                            <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                                No hay movimientos pendientes.
                            </TableCell>
                        </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
          
          {/* Columna Derecha: Transacciones en Contabflow */}
          <Card className="rounded-[5px]">
            <CardHeader>
              <CardTitle>Transacciones en Contabflow</CardTitle>
               <CardDescription>Registros de ingresos y gastos en tu contabilidad.</CardDescription>
            </CardHeader>
            <CardContent>
               <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Descripción</TableHead>
                      <TableHead className="text-right">Monto</TableHead>
                      <TableHead>Estado</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {contabflowTransactions.map((tx) => (
                      <TableRow 
                        key={tx.id}
                        onClick={() => handleSelectContabflowTx(tx.id)}
                        className={`cursor-pointer transition-colors ${selectedContabflowTxId === tx.id ? 'bg-primary/10' : 'hover:bg-muted/50'}`}
                        >
                        <TableCell className="w-[100px]">{tx.date}</TableCell>
                        <TableCell className="font-medium">{tx.description}</TableCell>
                        <TableCell className={`text-right font-mono ${tx.type === 'income' ? 'text-green-600' : 'text-red-600'}`}>
                           {formatCurrency(tx.amount)}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800">
                            <FileClock className="mr-1 h-3 w-3" />
                            Pendiente
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                    {contabflowTransactions.length === 0 && (
                        <TableRow>
                            <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                                No hay registros pendientes.
                            </TableCell>
                        </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Historial de Conciliaciones */}
        {reconciliationHistory.length > 0 && (
            <Card className="mt-6 rounded-[5px]">
                <CardHeader className="flex-row items-center gap-3">
                    <History className="h-6 w-6 text-muted-foreground"/>
                    <div>
                        <CardTitle>Historial de Conciliaciones</CardTitle>
                        <CardDescription>Movimientos que ya han sido emparejados.</CardDescription>
                    </div>
                </CardHeader>
                <CardContent>
                     <div className="overflow-x-auto rounded-md border">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Fecha Conc.</TableHead>
                                    <TableHead>Movimiento Bancario</TableHead>
                                    <TableHead>Registro Contable</TableHead>
                                    <TableHead className="text-right">Monto</TableHead>
                                    <TableHead>Estado</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {reconciliationHistory.map(match => (
                                    <TableRow key={match.id} className="bg-green-50/30">
                                        <TableCell className="text-sm text-muted-foreground">{match.reconciliationDate}</TableCell>
                                        <TableCell>{match.bankTransaction.description}</TableCell>
                                        <TableCell>{match.contabflowTransaction.description}</TableCell>
                                        <TableCell className="text-right font-mono font-semibold">{formatCurrency(match.bankTransaction.amount)}</TableCell>
                                        <TableCell>
                                          <Badge variant="outline" className="border-green-300 bg-green-100 text-green-800">
                                            <CheckCircle className="mr-1 h-3 w-3" />
                                            Conciliado
                                          </Badge>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                </CardContent>
            </Card>
        )}


        {/* Floating Action Bar */}
        {(selectedBankTxId || selectedContabflowTxId) && (
            <div className="fixed bottom-6 right-6 z-50">
                <Card className="rounded-[5px] min-w-96 shadow-2xl animate-in fade-in-0 slide-in-from-bottom-5">
                    <CardHeader className="relative">
                        <CardTitle className="text-xl">Acciones de Conciliación</CardTitle>
                        <Button variant="ghost" size="icon" className="absolute right-2 top-2 h-7 w-7" onClick={closeActionBar}>
                            <X className="h-4 w-4" />
                        </Button>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        {canMatch && selectedBankTx && selectedContabflowTx ? (
                            <div className="space-y-2 text-center">
                                <p className="text-sm text-muted-foreground">¿Conciliar estos dos movimientos?</p>
                                <div className="flex justify-between items-center bg-muted p-2 rounded-md text-sm">
                                    <div className="flex items-center gap-2"><Banknote className="h-4 w-4 text-green-500" /> <span>{selectedBankTx.description}</span></div>
                                    <span className="font-mono">{formatCurrency(selectedBankTx.amount)}</span>
                                </div>
                                <div className="flex justify-between items-center bg-muted p-2 rounded-md text-sm">
                                     <div className="flex items-center gap-2"><ReceiptText className="h-4 w-4 text-blue-500" /> <span>{selectedContabflowTx.description}</span></div>
                                    <span className="font-mono">{formatCurrency(selectedContabflowTx.amount)}</span>
                                </div>
                                 <Button className="w-full mt-2 rounded-[3px]" onClick={handleConfirmMatch}>
                                    <Check className="mr-2 h-4 w-4"/>
                                    Confirmar Conciliación
                                </Button>
                            </div>
                        ) : selectedBankTx ? (
                            <div className="space-y-3">
                                <p className="text-sm font-medium">Movimiento bancario seleccionado:</p>
                                <div className="bg-muted p-2 rounded-md text-sm">{selectedBankTx.description}</div>
                                <div className="grid grid-cols-2 gap-2">
                                <Button variant="outline" className="w-full rounded-[3px]">
                                    <Lightbulb className="mr-2 h-4 w-4"/>
                                    Sugerir
                                </Button>
                                 <Button variant="outline" className="w-full rounded-[3px]">
                                    <Lightbulb className="mr-2 h-4 w-4"/>
                                    Crear
                                </Button>
                                </div>
                            </div>
                        ) : (
                             <p className="text-sm text-center text-muted-foreground p-4">Selecciona un movimiento del banco para empezar.</p>
                        )}
                    </CardContent>
                </Card>
            </div>
        )}

      </main>
    </div>
  );
}