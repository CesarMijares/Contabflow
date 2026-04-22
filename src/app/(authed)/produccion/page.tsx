'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  Plus,
  Trash2,
  FlaskConical,
  Calculator,
  History,
  Loader2,
  Package2,
  AlertTriangle,
  CheckCircle2,
  Clock3,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { db } from '@/lib/firebase';
import { createAuditRecordClient } from '@/lib/audit-client';
import { postJournalEntry } from '@/services/accounting-service';
import {
  addDoc,
  collection,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore';

type Producto = {
  id: string;
  codigo_principal: string;
  nombre: string;
  precio_unitario: number;
  info_adicional?: string;
  unidad_medida?: string;
};

type Cuenta = {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  acceptsEntries?: boolean;
};

type ProductionLine = {
  id: string;
  productId: string;
  productCode: string;
  productName: string;
  inventoryUnit: string;
  quantity: number;
  unit: string;
  unitCost: number;
  subtotal: number;
};

type ProductionOrder = {
  id: string;
  orderNumber: string;
  productionDate: string;
  finishedProductId: string;
  finishedProductName: string;
  quantityProduced: number;
  productionUnit?: string;
  totalCost: number;
  unitCost: number;
  status: 'Pendiente de contabilizar' | 'Contabilizada' | 'Error';
  accountingMessage?: string;
  linkedJournalEntryId?: string | null;
  batchNumber?: string;
  shift?: string;
  formula?: string;
  notes?: string;
};

const MEASUREMENT_UNITS = [
  'unidad',
  'gramos',
  'kilogramos',
  'libras',
  'mililitros',
  'litros',
  'galones',
] as const;

const SHIFT_OPTIONS = ['Manana', 'Tarde', 'Noche'] as const;

const UNIT_FAMILY_MAP: Record<string, 'weight' | 'volume' | 'count'> = {
  gramos: 'weight',
  kilogramos: 'weight',
  libras: 'weight',
  mililitros: 'volume',
  litros: 'volume',
  galones: 'volume',
  unidad: 'count',
};

const UNIT_BASE_FACTOR: Record<string, number> = {
  gramos: 1,
  kilogramos: 1000,
  libras: 400,
  mililitros: 1,
  litros: 1000,
  galones: 3785.41,
  unidad: 1,
};

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value);

const formatDecimal = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  }).format(value);

const unitAbbreviation = (unit?: string) => {
  const normalized = normalize(unit || 'unidad');

  switch (normalized) {
    case 'gramos':
      return 'g';
    case 'kilogramos':
      return 'kg';
    case 'libras':
      return 'lb';
    case 'mililitros':
      return 'ml';
    case 'litros':
      return 'l';
    case 'galones':
      return 'gal';
    default:
      return 'u';
  }
};

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const createEmptyLine = (): ProductionLine => ({
  id: crypto.randomUUID(),
  productId: '',
  productCode: '',
  productName: '',
  inventoryUnit: 'unidad',
  quantity: 1,
  unit: 'gramos',
  unitCost: 0,
  subtotal: 0,
});

const getUnitFamily = (unit?: string) => {
  const normalizedUnit = normalize(unit || 'unidad');
  return UNIT_FAMILY_MAP[normalizedUnit] || 'count';
};

const getBaseFactor = (unit?: string) => {
  const normalizedUnit = normalize(unit || 'unidad');
  return UNIT_BASE_FACTOR[normalizedUnit] || 1;
};

const convertCostPerUnit = (
  pricePerInventoryUnit: number,
  inventoryUnit?: string,
  targetUnit?: string
) => {
  const sourceUnit = normalize(inventoryUnit || 'unidad');
  const destinationUnit = normalize(targetUnit || sourceUnit);

  if (getUnitFamily(sourceUnit) !== getUnitFamily(destinationUnit)) {
    return null;
  }

  return pricePerInventoryUnit * (getBaseFactor(destinationUnit) / getBaseFactor(sourceUnit));
};

const unitOptionsFor = (inventoryUnit?: string) => {
  const family = getUnitFamily(inventoryUnit);
  return MEASUREMENT_UNITS.filter((unit) => getUnitFamily(unit) === family);
};

const pickAccount = (
  accounts: Cuenta[],
  matcher: (account: Cuenta) => boolean,
  fallbackType?: string
) => {
  const activeAccounts = accounts.filter(
    (account) => account.isActive && account.acceptsEntries !== false
  );

  const directMatch = activeAccounts.find(matcher);
  if (directMatch) {
    return directMatch;
  }

  if (!fallbackType) {
    return null;
  }

  return activeAccounts.find((account) => account.type === fallbackType) ?? null;
};

export default function ProduccionPage() {
  const { toast } = useToast();
  const { userProfile, user } = useAuth();
  const companyId = userProfile?.activeCompanyId;

  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [productionDate, setProductionDate] = useState(new Date().toISOString().slice(0, 10));
  const [orderNumber, setOrderNumber] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [shift, setShift] = useState<(typeof SHIFT_OPTIONS)[number]>('Manana');
  const [formula, setFormula] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [productionQuantity, setProductionQuantity] = useState(1);
  const [productionUnit, setProductionUnit] =
    useState<(typeof MEASUREMENT_UNITS)[number]>('unidad');
  const [notes, setNotes] = useState('');
  const [products, setProducts] = useState<Producto[]>([]);
  const [accounts, setAccounts] = useState<Cuenta[]>([]);
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [ingredients, setIngredients] = useState<ProductionLine[]>([createEmptyLine()]);

  const loadData = useCallback(async () => {
    if (!companyId) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const [productsSnap, accountsSnap, ordersSnap] = await Promise.all([
        getDocs(query(collection(db, 'companies', companyId, 'productos'), orderBy('nombre'))),
        getDocs(query(collection(db, 'companies', companyId, 'chart_of_accounts'), orderBy('code'))),
        getDocs(query(collection(db, 'companies', companyId, 'production_orders'), orderBy('createdAt', 'desc'))),
      ]);

      const productData = productsSnap.docs.map((docSnap) => ({
        id: docSnap.id,
        codigo_principal: docSnap.data().codigo_principal ?? '',
        nombre: docSnap.data().nombre ?? '',
        precio_unitario: Number(docSnap.data().precio_unitario ?? 0),
        info_adicional: docSnap.data().info_adicional ?? '',
        unidad_medida: docSnap.data().unidad_medida ?? 'unidad',
      }));

      const accountData = accountsSnap.docs.map((docSnap) => ({
        id: docSnap.id,
        code: docSnap.data().code ?? docSnap.id,
        name: docSnap.data().name ?? '',
        type: docSnap.data().type ?? '',
        isActive: docSnap.data().isActive !== false,
        acceptsEntries: docSnap.data().acceptsEntries,
      }));

      const orderData = ordersSnap.docs.map((docSnap) => ({
        id: docSnap.id,
        orderNumber: docSnap.data().orderNumber ?? docSnap.id,
        productionDate: docSnap.data().productionDate ?? new Date().toISOString().slice(0, 10),
        finishedProductId: docSnap.data().finishedProductId ?? '',
        finishedProductName: docSnap.data().finishedProductName ?? '',
        quantityProduced: Number(docSnap.data().quantityProduced ?? 0),
        productionUnit: docSnap.data().productionUnit ?? 'unidad',
        totalCost: Number(docSnap.data().totalCost ?? 0),
        unitCost: Number(docSnap.data().unitCost ?? 0),
        status: (docSnap.data().status ?? 'Pendiente de contabilizar') as ProductionOrder['status'],
        accountingMessage: docSnap.data().accountingMessage ?? '',
        linkedJournalEntryId: docSnap.data().linkedJournalEntryId ?? null,
        batchNumber: docSnap.data().batchNumber ?? '',
        shift: docSnap.data().shift ?? '',
        formula: docSnap.data().formula ?? '',
        notes: docSnap.data().notes ?? '',
      }));

      setProducts(productData);
      setAccounts(accountData);
      setOrders(orderData);
      setOrderNumber(`OP-${String(orderData.length + 1).padStart(5, '0')}`);
    } catch (error) {
      console.error('Error cargando produccion:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudieron cargar productos, cuentas u ordenes de produccion.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [companyId, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const finishedProduct = useMemo(
    () => products.find((product) => product.id === selectedProductId) ?? null,
    [products, selectedProductId]
  );

  useEffect(() => {
    if (!finishedProduct?.unidad_medida) return;
    const normalizedUnit = normalize(finishedProduct.unidad_medida);
    const supportedUnit = MEASUREMENT_UNITS.find((unit) => normalize(unit) === normalizedUnit);
    if (supportedUnit) {
      setProductionUnit(supportedUnit);
    }
  }, [finishedProduct]);

  const validIngredients = useMemo(
    () =>
      ingredients.filter(
        (ingredient) =>
          ingredient.productId &&
          ingredient.quantity > 0 &&
          ingredient.unitCost >= 0 &&
          ingredient.productId !== selectedProductId
      ),
    [ingredients, selectedProductId]
  );

  const totalCost = useMemo(
    () => validIngredients.reduce((sum, ingredient) => sum + ingredient.subtotal, 0),
    [validIngredients]
  );

  const costPerUnit = useMemo(
    () => (productionQuantity > 0 ? totalCost / productionQuantity : 0),
    [productionQuantity, totalCost]
  );

  const summary = useMemo(
    () => ({
      totalOrders: orders.length,
      accounted: orders.filter((order) => order.status === 'Contabilizada').length,
      pending: orders.filter((order) => order.status === 'Pendiente de contabilizar').length,
      totalProduced: orders.reduce((sum, order) => sum + order.quantityProduced, 0),
    }),
    [orders]
  );

  const updateIngredient = (
    lineId: string,
    field: keyof ProductionLine,
    value: string | number
  ) => {
    setIngredients((current) =>
      current.map((line) => {
        if (line.id !== lineId) {
          return line;
        }

        const updated = { ...line, [field]: value } as ProductionLine;

        if (field === 'productId') {
          const selected = products.find((product) => product.id === value);
          const inventoryUnit = selected?.unidad_medida || 'unidad';
          updated.productCode = selected?.codigo_principal ?? '';
          updated.productName = selected?.nombre ?? '';
          updated.inventoryUnit = inventoryUnit;
          updated.unit = unitOptionsFor(inventoryUnit)[0] || 'unidad';
          updated.unitCost =
            convertCostPerUnit(
              Number(selected?.precio_unitario ?? 0),
              inventoryUnit,
              updated.unit
            ) ?? Number(selected?.precio_unitario ?? 0);
        }

        if (field === 'quantity') {
          const parsed = typeof value === 'string' ? Number(value) : value;
          updated.quantity = parsed > 0 ? parsed : 0;
        }

        if (field === 'unit') {
          const selected = products.find((product) => product.id === updated.productId);
          const inventoryUnit = selected?.unidad_medida || updated.inventoryUnit || 'unidad';
          const convertedCost = convertCostPerUnit(
            Number(selected?.precio_unitario ?? 0),
            inventoryUnit,
            String(value)
          );

          if (convertedCost === null) {
            toast({
              variant: 'destructive',
              title: 'Unidad incompatible',
              description:
                'La unidad seleccionada no pertenece a la misma familia de medida del articulo.',
            });
            return line;
          }

          updated.unitCost = convertedCost;
        }

        updated.subtotal = updated.quantity * updated.unitCost;
        return updated;
      })
    );
  };

  const addIngredient = () => {
    setIngredients((current) => [...current, createEmptyLine()]);
  };

  const removeIngredient = (lineId: string) => {
    setIngredients((current) =>
      current.length > 1 ? current.filter((line) => line.id !== lineId) : current
    );
  };

  const resetForm = (nextOrderNumber: string) => {
    setSelectedProductId('');
    setProductionQuantity(1);
    setProductionUnit('unidad');
    setBatchNumber('');
    setShift('Manana');
    setFormula('');
    setNotes('');
    setIngredients([createEmptyLine()]);
    setProductionDate(new Date().toISOString().slice(0, 10));
    setOrderNumber(nextOrderNumber);
  };

  const handleCreateOrder = async () => {
    if (!companyId || !user || !userProfile) {
      toast({
        variant: 'destructive',
        title: 'Empresa no disponible',
        description: 'Debes tener una empresa activa para registrar produccion.',
      });
      return;
    }

    if (!finishedProduct || productionQuantity <= 0 || validIngredients.length === 0 || totalCost <= 0) {
      toast({
        variant: 'destructive',
        title: 'Datos incompletos',
        description:
          'Selecciona el producto terminado, una cantidad valida y al menos un material con costo.',
      });
      return;
    }

    if (!batchNumber.trim()) {
      toast({
        variant: 'destructive',
        title: 'Lote requerido',
        description: 'Debes ingresar un numero de lote para la orden de produccion.',
      });
      return;
    }

    if (!formula.trim()) {
      toast({
        variant: 'destructive',
        title: 'Formula requerida',
        description: 'Debes registrar la formula o referencia tecnica de produccion.',
      });
      return;
    }

    setIsSubmitting(true);

    try {
      const inventoryAccount = pickAccount(
        accounts,
        (account) => normalize(account.name).includes('inventario'),
        'ASSET'
      );

      const productionCreditAccount =
        pickAccount(
          accounts,
          (account) => {
            const name = normalize(account.name);
            return name.includes('materia prima') || name.includes('produccion en proceso');
          },
          undefined
        ) ??
        pickAccount(
          accounts,
          (account) => {
            const name = normalize(account.name);
            return name.includes('ajuste') && name.includes('inventario');
          },
          'EXPENSE'
        );

      let status: ProductionOrder['status'] = 'Pendiente de contabilizar';
      let accountingMessage =
        'La orden se guardo, pero no se encontro una configuracion contable suficiente para contabilizarla automaticamente.';
      let linkedJournalEntryId: string | null = null;

      if (inventoryAccount && productionCreditAccount) {
        const result = await postJournalEntry({
          companyId,
          date: productionDate,
          description: `Produccion ${orderNumber} de ${finishedProduct.nombre}`,
          reference: {
            module: 'produccion',
            operationId: orderNumber,
          },
          lines: [
            {
              accountId: inventoryAccount.id,
              accountCode: inventoryAccount.code,
              accountName: inventoryAccount.name,
              debe: totalCost,
              haber: 0,
            },
            {
              accountId: productionCreditAccount.id,
              accountCode: productionCreditAccount.code,
              accountName: productionCreditAccount.name,
              debe: 0,
              haber: totalCost,
            },
          ],
        });

        status = 'Contabilizada';
        linkedJournalEntryId = result.entryId;
        accountingMessage = `Se genero el asiento contable ${result.entryId}.`;
      }

      await addDoc(collection(db, 'companies', companyId, 'production_orders'), {
        orderNumber,
        productionDate,
        finishedProductId: finishedProduct.id,
        finishedProductName: `${finishedProduct.codigo_principal} - ${finishedProduct.nombre}`,
        quantityProduced: productionQuantity,
        productionUnit,
        totalCost,
        unitCost: costPerUnit,
        batchNumber: batchNumber.trim(),
        shift,
        formula: formula.trim(),
        notes: notes.trim(),
        ingredients: validIngredients.map((ingredient) => ({
          productId: ingredient.productId,
          productCode: ingredient.productCode,
          productName: ingredient.productName,
          inventoryUnit: ingredient.inventoryUnit,
          quantity: ingredient.quantity,
          unit: ingredient.unit,
          unitCost: ingredient.unitCost,
          subtotal: ingredient.subtotal,
        })),
        status,
        accountingMessage,
        linkedJournalEntryId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await createAuditRecordClient({
        firestore: db,
        companyId,
        user,
        profile: userProfile,
        action: 'CREAR',
        module: 'Produccion',
        description: `Registro la orden ${orderNumber} para ${finishedProduct.nombre} por ${formatCurrency(totalCost)} con estado ${status}.`,
      });

      toast({
        title: 'Orden registrada',
        description: accountingMessage,
      });

      const nextOrderNumber = `OP-${String(orders.length + 2).padStart(5, '0')}`;
      resetForm(nextOrderNumber);
      await loadData();
    } catch (error: any) {
      console.error('Error registrando produccion:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo registrar la orden de produccion.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Produccion
            </h1>
            <p className="text-sm text-muted-foreground">
              Registra ordenes reales, calcula costos por conversion de unidades y contabiliza solo cuando el plan de cuentas lo permite.
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-6">
          <div className="grid gap-4 md:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Ordenes</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-between">
                <span className="text-2xl font-bold">{summary.totalOrders}</span>
                <History className="h-5 w-5 text-muted-foreground" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Contabilizadas</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-between">
                <span className="text-2xl font-bold text-green-600">{summary.accounted}</span>
                <CheckCircle2 className="h-5 w-5 text-green-600" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Pendientes</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-between">
                <span className="text-2xl font-bold text-amber-600">{summary.pending}</span>
                <Clock3 className="h-5 w-5 text-amber-600" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Unidades producidas</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-between">
                <span className="text-2xl font-bold">{summary.totalProduced}</span>
                <Package2 className="h-5 w-5 text-muted-foreground" />
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
            <Card>
              <CardHeader>
                <CardTitle>Nueva orden de produccion</CardTitle>
                <CardDescription>
                  Usa productos reales del inventario como producto terminado y como materiales de entrada.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid gap-4 md:grid-cols-4">
                  <div className="space-y-2">
                    <Label htmlFor="order-number">Orden</Label>
                    <Input id="order-number" value={orderNumber} disabled />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="batch-number">Numero de lote</Label>
                    <Input
                      id="batch-number"
                      value={batchNumber}
                      onChange={(event) => setBatchNumber(event.target.value)}
                      placeholder="Ej. LT-2026-001"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="production-date">Fecha</Label>
                    <Input
                      id="production-date"
                      type="date"
                      value={productionDate}
                      onChange={(event) => setProductionDate(event.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="production-quantity">Cantidad producida</Label>
                    <Input
                      id="production-quantity"
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={productionQuantity}
                      onChange={(event) => {
                        const value = Number(event.target.value);
                        setProductionQuantity(value > 0 ? value : 0);
                      }}
                    />
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-[1fr_0.4fr_0.35fr]">
                  <div className="space-y-2">
                    <Label>Producto terminado</Label>
                    <Select value={selectedProductId} onValueChange={setSelectedProductId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecciona un producto del inventario" />
                      </SelectTrigger>
                      <SelectContent>
                        {products.map((product) => (
                          <SelectItem key={product.id} value={product.id}>
                            {product.codigo_principal} - {product.nombre}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Unidad</Label>
                    <Select
                      value={productionUnit}
                      onValueChange={(value) => setProductionUnit(value as (typeof MEASUREMENT_UNITS)[number])}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MEASUREMENT_UNITS.map((unit) => (
                          <SelectItem key={unit} value={unit}>{unit}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Costo unitario estimado</Label>
                    <Input value={formatCurrency(costPerUnit)} disabled />
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Turno</Label>
                    <Select value={shift} onValueChange={(value) => setShift(value as (typeof SHIFT_OPTIONS)[number])}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SHIFT_OPTIONS.map((option) => (
                          <SelectItem key={option} value={option}>{option}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="production-formula">Formula</Label>
                    <Input
                      id="production-formula"
                      value={formula}
                      onChange={(event) => setFormula(event.target.value)}
                      placeholder="Ej. Formula base 12A / Receta estandar"
                    />
                  </div>
                </div>

                <div className="space-y-3 rounded-md border p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="font-medium">Materiales y consumos</p>
                      <p className="text-sm text-muted-foreground">
                        El costo se recalcula desde la unidad base del inventario a la unidad de consumo elegida.
                      </p>
                    </div>
                    <Button variant="outline" size="sm" onClick={addIngredient}>
                      <Plus className="mr-2 h-4 w-4" />
                      Anadir material
                    </Button>
                  </div>

                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="min-w-[280px]">Material</TableHead>
                          <TableHead className="w-[140px]">Cantidad</TableHead>
                          <TableHead className="w-[160px]">Unidad</TableHead>
                          <TableHead className="w-[160px]">Costo unitario</TableHead>
                          <TableHead className="w-[160px]">Subtotal</TableHead>
                          <TableHead className="w-[60px]" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {ingredients.map((ingredient) => {
                          const selectedProduct = products.find((product) => product.id === ingredient.productId);
                          const availableUnits = unitOptionsFor(selectedProduct?.unidad_medida || ingredient.inventoryUnit);
                          const basePrice = Number(selectedProduct?.precio_unitario ?? 0);
                          const breakdown =
                            selectedProduct && ingredient.quantity > 0
                              ? `${formatCurrency(basePrice)}/${unitAbbreviation(
                                  ingredient.inventoryUnit
                                )} -> ${formatCurrency(ingredient.unitCost)}/${unitAbbreviation(
                                  ingredient.unit
                                )} -> ${formatDecimal(ingredient.quantity)} ${unitAbbreviation(
                                  ingredient.unit
                                )} = ${formatCurrency(ingredient.subtotal)}`
                              : null;

                          return (
                            <Fragment key={ingredient.id}>
                              <TableRow key={`${ingredient.id}-controls`} className="align-top">
                                <TableCell className="pb-2">
                                  <Select
                                    value={ingredient.productId}
                                    onValueChange={(value) => updateIngredient(ingredient.id, 'productId', value)}
                                  >
                                    <SelectTrigger className="w-full">
                                      <SelectValue placeholder="Seleccionar material" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {products
                                        .filter((product) => product.id !== selectedProductId)
                                        .map((product) => (
                                          <SelectItem key={product.id} value={product.id}>
                                            {product.codigo_principal} - {product.nombre}
                                          </SelectItem>
                                        ))}
                                    </SelectContent>
                                  </Select>
                                </TableCell>
                                <TableCell className="pb-2 align-middle">
                                  <Input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    value={ingredient.quantity || ''}
                                    onChange={(event) =>
                                      updateIngredient(ingredient.id, 'quantity', event.target.value)
                                    }
                                  />
                                </TableCell>
                                <TableCell className="pb-2 align-middle">
                                  <Select
                                    value={ingredient.unit}
                                    onValueChange={(value) => updateIngredient(ingredient.id, 'unit', value)}
                                  >
                                    <SelectTrigger className="w-full">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {availableUnits.map((unit) => (
                                        <SelectItem key={unit} value={unit}>{unit}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </TableCell>
                                <TableCell className="pb-2 align-middle font-medium">
                                  {formatCurrency(ingredient.unitCost)}
                                </TableCell>
                                <TableCell className="pb-2 align-middle font-medium">
                                  {formatCurrency(ingredient.subtotal)}
                                </TableCell>
                                <TableCell className="pb-2 align-middle">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="text-destructive"
                                    onClick={() => removeIngredient(ingredient.id)}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </TableCell>
                              </TableRow>
                              {(selectedProduct?.unidad_medida || breakdown) ? (
                                <TableRow key={`${ingredient.id}-breakdown`} className="border-b bg-slate-50/40">
                                  <TableCell colSpan={6} className="pt-0">
                                    <div className="space-y-1 px-1 py-2">
                                      {selectedProduct?.unidad_medida ? (
                                        <p className="text-xs text-muted-foreground">
                                          Base inventario: {selectedProduct.unidad_medida} a {formatCurrency(selectedProduct.precio_unitario)}
                                        </p>
                                      ) : null}
                                      {breakdown ? (
                                        <p className="rounded-sm bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-700">
                                          {breakdown}
                                        </p>
                                      ) : null}
                                    </div>
                                  </TableCell>
                                </TableRow>
                              ) : null}
                            </Fragment>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="production-notes">Observaciones</Label>
                  <Textarea
                    id="production-notes"
                    rows={4}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="Detalle del lote, turno, formula o incidencia."
                  />
                </div>
              </CardContent>
            </Card>

            <div className="space-y-6">
              <Card>
                <CardHeader className="flex-row items-center gap-3 space-y-0">
                  <Calculator className="h-6 w-6" />
                  <div>
                    <CardTitle>Resumen de costo</CardTitle>
                    <CardDescription>
                      El costo se calcula desde la unidad base registrada en inventario.
                    </CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="rounded-md border p-4">
                    <div className="flex items-center justify-between text-sm">
                      <span>Producto terminado</span>
                      <span className="font-medium">
                        {finishedProduct
                          ? `${finishedProduct.codigo_principal} - ${finishedProduct.nombre}`
                          : 'Sin seleccionar'}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-sm">
                      <span>Cantidad a producir</span>
                      <span className="font-medium">{productionQuantity || 0} {productionUnit}</span>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-sm">
                      <span>Numero de lote</span>
                      <span className="font-medium">{batchNumber || 'Sin definir'}</span>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-sm">
                      <span>Turno</span>
                      <span className="font-medium">{shift}</span>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-sm">
                      <span>Formula</span>
                      <span className="max-w-[55%] truncate text-right font-medium">{formula || 'Sin definir'}</span>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-sm">
                      <span>Costo total de materiales</span>
                      <span className="font-medium">{formatCurrency(totalCost)}</span>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-sm">
                      <span>Costo unitario estimado</span>
                      <span className="font-medium">{formatCurrency(costPerUnit)}</span>
                    </div>
                    <div className="mt-3 rounded-md bg-slate-50 p-3 text-xs text-slate-600">
                      Regla de conversion de peso usada por la operacion: 1 libra = 400 gramos.
                    </div>
                  </div>

                  <Alert>
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>Contabilizacion automatica</AlertTitle>
                    <AlertDescription>
                      La orden solo se contabiliza si el plan de cuentas tiene una cuenta de inventario y una cuenta de contrapartida para produccion o ajuste. Si no, queda pendiente y registrada igual.
                    </AlertDescription>
                  </Alert>

                  <Button
                    size="lg"
                    className="w-full"
                    onClick={() => void handleCreateOrder()}
                    disabled={isSubmitting || isLoading}
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Registrando...
                      </>
                    ) : (
                      <>
                        <FlaskConical className="mr-2 h-4 w-4" />
                        Registrar orden
                      </>
                    )}
                  </Button>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Estado actual</CardTitle>
                  <CardDescription>
                    El costo unitario de cada insumo se convierte segun su unidad base de inventario.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm text-muted-foreground">
                  <p>1. Usa productos reales de inventario.</p>
                  <p>2. Convierte costo entre libras, gramos, kilos, litros y otras unidades compatibles.</p>
                  <p>3. Guarda ordenes reales en Firestore.</p>
                  <p>4. Contabiliza solo cuando la configuracion contable existe.</p>
                </CardContent>
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader className="flex-row items-center gap-3">
              <History className="h-6 w-6" />
              <div>
                <CardTitle>Historial de produccion</CardTitle>
                <CardDescription>
                  Ordenes registradas con su estado contable real.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="py-10 text-center text-muted-foreground">Cargando ordenes...</div>
              ) : orders.length > 0 ? (
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Orden</TableHead>
                        <TableHead>Fecha</TableHead>
                        <TableHead>Producto</TableHead>
                        <TableHead className="text-right">Cantidad</TableHead>
                        <TableHead className="text-right">Costo total</TableHead>
                        <TableHead className="text-right">Costo unitario</TableHead>
                        <TableHead>Lote</TableHead>
                        <TableHead>Turno</TableHead>
                        <TableHead>Formula</TableHead>
                        <TableHead>Estado</TableHead>
                        <TableHead>Detalle</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {orders.map((order) => (
                        <TableRow key={order.id}>
                          <TableCell className="font-mono text-xs">{order.orderNumber}</TableCell>
                          <TableCell>{order.productionDate}</TableCell>
                          <TableCell className="font-medium">{order.finishedProductName}</TableCell>
                          <TableCell className="text-right">{order.quantityProduced} {order.productionUnit || 'unidad'}</TableCell>
                          <TableCell className="text-right">{formatCurrency(order.totalCost)}</TableCell>
                          <TableCell className="text-right">{formatCurrency(order.unitCost)}</TableCell>
                          <TableCell>{order.batchNumber || '-'}</TableCell>
                          <TableCell>{order.shift || '-'}</TableCell>
                          <TableCell className="max-w-[220px] truncate">{order.formula || '-'}</TableCell>
                          <TableCell>
                            {order.status === 'Contabilizada' ? (
                              <span className="inline-flex rounded-full bg-green-100 px-2 py-1 text-xs font-medium text-green-700">
                                Contabilizada
                              </span>
                            ) : order.status === 'Error' ? (
                              <span className="inline-flex rounded-full bg-red-100 px-2 py-1 text-xs font-medium text-red-700">
                                Error
                              </span>
                            ) : (
                              <span className="inline-flex rounded-full bg-amber-100 px-2 py-1 text-xs font-medium text-amber-700">
                                Pendiente
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="max-w-md text-sm text-muted-foreground">
                            {order.accountingMessage || 'Sin observaciones'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <div className="rounded-md border py-12 text-center text-muted-foreground">
                  No hay ordenes de produccion registradas.
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
