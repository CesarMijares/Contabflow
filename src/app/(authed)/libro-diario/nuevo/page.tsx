'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Book,
  Calendar as CalendarIcon,
  Plus,
  X,
  FileCheck2,
  AlertCircle,
  Info,
  TriangleAlert,
  ChevronsUpDown,
  Check,
  Loader2,
} from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Calendar } from '@/components/ui/calendar';
import { useState, useMemo } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { cn } from '@/lib/utils';
import { Separator } from '@/components/ui/separator';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useAuth } from '@/contexts/auth-context';
import { postJournalEntry } from '@/services/accounting-service';
import { useRouter } from 'next/navigation';
import { useToast } from '@/hooks/use-toast';


type Partida = {
  id: number;
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
  detalle: string;
};

// This should be fetched from Firestore in a real app
const cuentasDisponibles = [
  { value: '1101', label: '1101 - Caja' },
  { value: '1102', label: '1102 - Bancos' },
  { value: '4101', label: '4101 - Ingresos por Ventas' },
  { value: '2102', label: '2102 - IVA por Pagar' },
  { value: '1201', label: '1201 - Inventario' },
  { value: '5101', label: '5101 - Costo de Ventas' },
];


export default function NuevoAsientoPage() {
  const router = useRouter();
  const { userProfile } = useAuth();
  const { toast } = useToast();
  
  const [date, setDate] = useState<Date | undefined>(new Date());
  const [descripcion, setDescripcion] = useState('');
  const [referencia, setReferencia] = useState('');
  const [openComboboxId, setOpenComboboxId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [partidas, setPartidas] = useState<Partida[]>([
    { id: 1, accountId: '', accountCode: '', accountName: '', debe: 0, haber: 0, detalle: '' },
    { id: 2, accountId: '', accountCode: '', accountName: '', debe: 0, haber: 0, detalle: '' },
  ]);

  const handlePartidaChange = (
    id: number,
    field: keyof Partida,
    value: string
  ) => {
    setPartidas(
      partidas.map((p) => {
        if (p.id === id) {
          if (field === 'debe' || field === 'haber') {
            return { ...p, [field]: parseFloat(value) || 0 };
          }
          if (field === 'accountId') {
            const selectedCuenta = cuentasDisponibles.find(c => c.value === value);
            return { 
                ...p, 
                accountId: selectedCuenta?.value || '', 
                accountCode: selectedCuenta?.value || '', 
                accountName: selectedCuenta?.label.split(' - ')[1] || ''
            };
          }
          return { ...p, [field]: value };
        }
        return p;
      })
    );
  };

  const agregarPartida = () => {
    setPartidas([
      ...partidas,
      { id: Date.now(), accountId: '', accountCode: '', accountName: '', debe: 0, haber: 0, detalle: '' },
    ]);
  };

  const eliminarPartida = (id: number) => {
    setPartidas(partidas.filter((p) => p.id !== id));
  };

  const formatCurrency = (value: number) => {
    return `$${value.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  const { totalDebe, totalHaber, diferencia } = useMemo(() => {
    const totalDebe = partidas.reduce((sum, p) => sum + p.debe, 0);
    const totalHaber = partidas.reduce((sum, p) => sum + p.haber, 0);
    const diferencia = totalDebe - totalHaber;
    return { totalDebe, totalHaber, diferencia };
  }, [partidas]);

  const isBalanced = Math.abs(diferencia) < 0.001 && totalDebe > 0;
  
  const handleSave = async () => {
    if (!isBalanced || !date || !descripcion || !userProfile?.activeCompanyId) {
        toast({
            variant: "destructive",
            title: "Datos incompletos o incorrectos",
            description: "Asegúrate de que el asiento esté balanceado y todos los campos obligatorios estén completos.",
        });
        return;
    }
    
    setIsLoading(true);

    const entryData = {
        companyId: userProfile.activeCompanyId,
        date: format(date, 'yyyy-MM-dd'),
        description: descripcion,
        reference: {
            module: 'manual',
            operationId: referencia || `manual-${Date.now()}`
        },
        lines: partidas
            .filter(p => p.accountId) // Filter out empty lines
            .map(p => ({
                accountId: p.accountId,
                accountCode: p.accountCode,
                accountName: p.accountName,
                debe: p.debe,
                haber: p.haber,
            }))
    };

    try {
        await postJournalEntry(entryData);
        toast({
            title: "Asiento Contabilizado",
            description: "La transacción ha sido registrada en el libro diario.",
        });
        router.push('/libro-diario');
    } catch(error: any) {
        toast({
            variant: "destructive",
            title: "Error al guardar",
            description: error.message || "No se pudo guardar el asiento contable.",
        });
    } finally {
        setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full flex-col bg-muted/40">
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-headline text-3xl font-bold">
              Nuevo Asiento Contable
            </h1>
            <p className="text-muted-foreground">
              Registra las transacciones en el libro diario
            </p>
          </div>
          <Button variant="ghost" asChild>
            <Link href="/libro-diario">
              <X className="mr-2 h-4 w-4" />
              Cancelar
            </Link>
          </Button>
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center gap-3">
            <Book className="h-6 w-6" />
            <CardTitle className="font-headline text-xl">
              Información General
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="fecha">Fecha *</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant={'outline'}
                      className={cn(
                        'w-full justify-start text-left font-normal',
                        !date && 'text-muted-foreground'
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {date ? (
                        format(date, 'PPP', { locale: es })
                      ) : (
                        <span>Elige una fecha</span>
                      )}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0">
                    <Calendar
                      mode="single"
                      selected={date}
                      onSelect={setDate}
                      initialFocus
                      locale={es}
                    />
                  </PopoverContent>
                </Popover>
              </div>
              <div className="space-y-2">
                <Label htmlFor="numero_asiento">Número de Asiento</Label>
                <Input
                  id="numero_asiento"
                  placeholder="Se genera automáticamente"
                  disabled
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="descripcion">Descripción *</Label>
                <Textarea
                  id="descripcion"
                  placeholder="Descripción del asiento contable"
                  className="min-h-[100px]"
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="referencia">Referencia</Label>
                <Input 
                  id="referencia" 
                  placeholder="Ej: FAC-001, CHQ-123"
                  value={referencia}
                  onChange={(e) => setReferencia(e.target.value)}
                />
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="font-headline text-xl">
                Partidas Contables
              </CardTitle>
              <Button variant="link" onClick={agregarPartida} className="pr-0">
                <Plus className="mr-2 h-4 w-4" />
                Agregar partida
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            {partidas.map((partida, index) => (
              <div
                key={partida.id}
                className="relative rounded-lg border bg-background p-4"
              >
                {index > 1 && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="absolute -right-3 -top-3 h-7 w-7 rounded-full bg-muted text-muted-foreground hover:bg-destructive hover:text-destructive-foreground"
                    onClick={() => eliminarPartida(partida.id)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2 md:col-span-2">
                    <Label>Cuenta Contable *</Label>
                    <Popover open={openComboboxId === partida.id} onOpenChange={(isOpen) => setOpenComboboxId(isOpen ? partida.id : null)}>
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          role="combobox"
                          aria-expanded={openComboboxId === partida.id}
                          className="w-full justify-between font-normal"
                        >
                          {partida.accountId
                            ? cuentasDisponibles.find((c) => c.value === partida.accountId)?.label
                            : "Seleccionar cuenta..."}
                          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-[--radix-popover-trigger-width] p-0">
                        <Command>
                          <CommandInput placeholder="Buscar cuenta..." />
                          <CommandList>
                            <CommandEmpty>No se encontró la cuenta.</CommandEmpty>
                            <CommandGroup>
                              {cuentasDisponibles.map((cuenta) => (
                                <CommandItem
                                  key={cuenta.value}
                                  value={cuenta.value}
                                  onSelect={(currentValue) => {
                                    handlePartidaChange(partida.id, 'accountId', currentValue);
                                    setOpenComboboxId(null);
                                  }}
                                >
                                  <Check
                                    className={cn(
                                      "mr-2 h-4 w-4",
                                      partida.accountId === cuenta.value ? "opacity-100" : "opacity-0"
                                    )}
                                  />
                                  {cuenta.label}
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                  </div>
                  <div className="space-y-2">
                    <Label>Debe</Label>
                    <Input
                      type="number"
                      placeholder="0.00"
                      value={partida.debe === 0 ? '' : partida.debe}
                      onChange={(e) =>
                        handlePartidaChange(partida.id, 'debe', e.target.value)
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Haber</Label>
                    <Input
                      type="number"
                      placeholder="0.00"
                      value={partida.haber === 0 ? '' : partida.haber}
                      onChange={(e) =>
                        handlePartidaChange(partida.id, 'haber', e.target.value)
                      }
                    />
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <Label>Detalle (opcional)</Label>
                    <Textarea placeholder="Descripción adicional de la partida" value={partida.detalle} onChange={(e) => handlePartidaChange(partida.id, 'detalle', e.target.value)} />
                  </div>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-headline text-xl">Resumen</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total Debe:</span>
                <span className="font-medium">{formatCurrency(totalDebe)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total Haber:</span>
                <span className="font-medium">{formatCurrency(totalHaber)}</span>
              </div>
              <Separator className="my-2" />
              <div className="flex justify-between font-semibold">
                <span>Diferencia:</span>
                <span
                  className={cn(
                    diferencia === 0
                      ? 'text-green-600'
                      : 'text-destructive'
                  )}
                >
                  {formatCurrency(diferencia)}
                </span>
              </div>
            </div>

            {diferencia === 0 ? (
              <Alert className="border-green-300 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300">
                <AlertCircle className="h-4 w-4 text-green-600" />
                <AlertTitle className="font-semibold">
                  Asiento Balanceado
                </AlertTitle>
                <AlertDescription>
                  El debe y haber están equilibrados.
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="destructive">
                <TriangleAlert className="h-4 w-4" />
                <AlertTitle className="font-semibold">
                  Asiento Desbalanceado
                </AlertTitle>
                <AlertDescription>
                  La suma del debe y el haber no coinciden.
                </AlertDescription>
              </Alert>
            )}

            <div className="space-y-3">
              <Button
                size="lg"
                className="w-full bg-[#1e61f0] hover:bg-[#1e61f0]/90 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!isBalanced || isLoading}
                onClick={handleSave}
              >
                {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                <FileCheck2 className="mr-2 h-4 w-4" />
                Guardar Asiento
              </Button>
            </div>

            <Alert
              variant="default"
              className="border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
            >
              <Info className="h-4 w-4 text-blue-600" />
              <AlertTitle className="font-semibold">
                Principio de Partida Doble
              </AlertTitle>
              <AlertDescription>
                Todo asiento debe tener al menos una cuenta en el debe y una en
                el haber, y ambos totales deben ser iguales.
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
