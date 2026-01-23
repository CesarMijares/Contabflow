'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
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
import { Plus, Trash2, FlaskConical, Calculator, History } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';

const availableRawMaterials = [
  { id: 'prod_rm_01', name: 'Flor de Jamaica', cost: 10.50, unit: 'kg' },
  { id: 'prod_rm_02', name: 'Hoja de Boldo', cost: 8.20, unit: 'kg' },
  { id: 'prod_rm_03', name: 'Sábila (gel)', cost: 5.00, unit: 'litro' },
  { id: 'prod_rm_04', name: 'Hoja de Ortiga', cost: 9.00, unit: 'kg' },
  { id: 'prod_rm_05', name: 'Hoja de Stevia', cost: 15.00, unit: 'kg' },
  { id: 'prod_rm_06', name: 'Diente de León (Taraxaco)', cost: 7.50, unit: 'kg' },
  { id: 'prod_rm_07', name: 'Semilla de Chía', cost: 6.00, unit: 'kg' },
  { id: 'prod_rm_08', name: 'Semilla de Linaza', cost: 5.50, unit: 'kg' },
  { id: 'prod_rm_09', name: 'Agua Filtrada', cost: 0.20, unit: 'litro' },
  { id: 'prod_rm_10', name: 'Botella 1 Litro', cost: 0.25, unit: 'unidad' },
  { id: 'prod_rm_11', name: 'Botella 500 ml', cost: 0.18, unit: 'unidad' },
];

const finishedProducts = [
  { id: 'prod_ft_01', name: 'Agua de Infusión de Jamaica' },
  { id: 'prod_ft_02', name: 'Agua de Infusión de Boldo' },
];

type Ingredient = {
  id: number;
  materialId: string;
  name: string;
  quantity: number;
  unit: string;
  cost: number;
  subtotal: number;
};

type ProductionOrder = {
  id: string;
  productName: string;
  quantityProduced: number;
  totalCost: number;
  productionDate: string;
};

const formatCurrency = (value: number) => {
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export default function ProduccionPage() {
  const router = useRouter();
  const { toast } = useToast();

  const [productionQuantity, setProductionQuantity] = useState(100);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [productionOrders, setProductionOrders] = useState<ProductionOrder[]>([]);


  const handleAddIngredient = () => {
    setIngredients([...ingredients, { id: Date.now(), materialId: '', name: '', quantity: 0, unit: '', cost: 0, subtotal: 0 }]);
  };

  const handleRemoveIngredient = (id: number) => {
    setIngredients(ingredients.filter(i => i.id !== id));
  };
  
  const handleIngredientChange = (id: number, field: keyof Ingredient, value: string | number) => {
    setIngredients(ingredients.map(ing => {
      if (ing.id === id) {
        const newIngredient = { ...ing, [field]: value };
        
        if (field === 'materialId') {
          const material = availableRawMaterials.find(m => m.id === value);
          newIngredient.name = material?.name || '';
          newIngredient.cost = material?.cost || 0;
          newIngredient.unit = material?.unit || '';
        }

        if (field === 'quantity') {
            newIngredient.quantity = typeof value === 'string' ? parseFloat(value) || 0 : value;
        }
        
        newIngredient.subtotal = newIngredient.quantity * newIngredient.cost;
        return newIngredient;
      }
      return ing;
    }));
  };

  const totalCostOfIngredients = ingredients.reduce((acc, ing) => acc + ing.subtotal, 0);
  const costPerUnit = productionQuantity > 0 ? totalCostOfIngredients / productionQuantity : 0;
  
  const handleStartProduction = () => {
    const selectedProduct = finishedProducts.find(p => p.id === selectedProductId);

    if (!selectedProduct || productionQuantity <= 0 || ingredients.length === 0 || totalCostOfIngredients <= 0) {
      toast({
        variant: "destructive",
        title: "Datos incompletos",
        description: "Por favor, selecciona un producto, define la cantidad y añade al menos un ingrediente con costo.",
      });
      return;
    }

    const productionOrderId = `OP-${Date.now().toString().slice(-5)}`;
    const productionDate = new Date();

    const newOrder: ProductionOrder = {
      id: productionOrderId,
      productName: selectedProduct.name,
      quantityProduced: productionQuantity,
      totalCost: totalCostOfIngredients,
      productionDate: format(productionDate, 'yyyy-MM-dd'),
    };

    setProductionOrders(prevOrders => [newOrder, ...prevOrders]);

    toast({
      title: "Producción Iniciada y Contabilizada",
      description: `La Orden ${productionOrderId} y el asiento contable han sido creados.`,
    });

    // Reset form
    setSelectedProductId('');
    setProductionQuantity(100);
    setIngredients([]);
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Órdenes de Producción
            </h1>
            <p className="text-sm text-muted-foreground">
              Calcula los costos y registra la producción de nuevos lotes.
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-8">
          <Card>
            <CardHeader>
              <CardTitle>Crear Orden de Producción</CardTitle>
              <CardDescription>
                Selecciona un producto y define su receta para calcular los costos.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-8 md:grid-cols-2">
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-4">
                   <div className="space-y-2">
                    <Label htmlFor="finished-product">Producto a Producir</Label>
                    <Select value={selectedProductId} onValueChange={setSelectedProductId}>
                      <SelectTrigger id="finished-product">
                        <SelectValue placeholder="Elige un producto..." />
                      </SelectTrigger>
                      <SelectContent>
                        {finishedProducts.map(p => (
                          <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="production-quantity">Cantidad a Producir (Uds)</Label>
                    <Input id="production-quantity" type="number" value={productionQuantity} onChange={e => setProductionQuantity(parseInt(e.target.value) || 0)} />
                  </div>
                </div>

                <Card className="bg-muted/50">
                  <CardHeader className="flex-row items-center justify-between pb-4">
                    <CardTitle className="text-lg">Receta / Materiales</CardTitle>
                    <Button variant="outline" size="sm" onClick={handleAddIngredient}><Plus className="mr-2 h-4 w-4" />Añadir</Button>
                  </CardHeader>
                  <CardContent>
                    <div className="overflow-x-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Materia Prima</TableHead>
                            <TableHead className="w-[150px]">Cantidad</TableHead>
                            <TableHead className="w-[50px]"></TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {ingredients.map(ing => (
                            <TableRow key={ing.id}>
                              <TableCell>
                                <Select value={ing.materialId} onValueChange={(val) => handleIngredientChange(ing.id, 'materialId', val)}>
                                  <SelectTrigger className="h-8">
                                    <SelectValue placeholder="Seleccionar..." />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {availableRawMaterials.map(m => (
                                      <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </TableCell>
                              <TableCell>
                                <div className="flex items-center gap-2">
                                  <Input type="number" value={ing.quantity || ''} onChange={(e) => handleIngredientChange(ing.id, 'quantity', e.target.value)} className="h-8 text-right" placeholder="0" />
                                  <span className="text-xs text-muted-foreground w-12">{ing.unit}</span>
                                </div>
                              </TableCell>
                              <TableCell>
                                <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => handleRemoveIngredient(ing.id)}>
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader className="flex-row items-center gap-3 space-y-0 bg-muted/50">
                    <Calculator className="h-6 w-6"/>
                    <CardTitle className="text-xl">Cálculo de Costos</CardTitle>
                </CardHeader>
                 <CardContent className="pt-6">
                    <div className="space-y-4">
                        {ingredients.map(ing => (
                          ing.subtotal > 0 && (
                            <div key={ing.id} className="flex justify-between text-sm">
                                <div>
                                    <p className="font-medium">{ing.name}</p>
                                    <p className="text-xs text-muted-foreground">
                                        {ing.quantity} {ing.unit} x {formatCurrency(ing.cost)}
                                    </p>
                                </div>
                                <p className="font-mono">{formatCurrency(ing.subtotal)}</p>
                            </div>
                          )
                        ))}
                    </div>
                    <div className="mt-6 border-t pt-4 space-y-4">
                        <div className="flex justify-between font-semibold text-base">
                            <span>Costo Total de Materiales</span>
                            <span className="font-mono">{formatCurrency(totalCostOfIngredients)}</span>
                        </div>
                         <div className="flex justify-between items-center rounded-md border-l-4 border-primary bg-primary/10 p-3">
                            <span className="font-bold text-lg text-primary">Costo por Unidad</span>
                            <span className="font-mono text-2xl font-bold text-primary">{formatCurrency(costPerUnit)}</span>
                        </div>
                    </div>
                 </CardContent>
                 <CardFooter className="flex-col gap-4">
                     <Button size="lg" className="w-full" onClick={handleStartProduction}>
                        <FlaskConical className="mr-2 h-4 w-4" /> Iniciar Producción
                     </Button>
                     <p className="text-xs text-muted-foreground text-center">
                        Al iniciar, se descontará el stock de materias primas y se añadirá el stock del producto terminado.
                     </p>
                 </CardFooter>
              </Card>

            </CardContent>
          </Card>

          {productionOrders.length > 0 && (
             <Card>
              <CardHeader className="flex-row items-center gap-3">
                <History className="h-6 w-6" />
                <CardTitle>Historial de Producción</CardTitle>
              </CardHeader>
              <CardContent>
                 <div className="overflow-x-auto rounded-md border">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Orden ID</TableHead>
                                <TableHead>Fecha</TableHead>
                                <TableHead>Producto Fabricado</TableHead>
                                <TableHead className="text-right">Cantidad</TableHead>
                                <TableHead className="text-right">Costo Total</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {productionOrders.map(order => (
                                <TableRow key={order.id}>
                                    <TableCell className="font-mono text-xs">{order.id}</TableCell>
                                    <TableCell>{order.productionDate}</TableCell>
                                    <TableCell className="font-medium">{order.productName}</TableCell>
                                    <TableCell className="text-right">{order.quantityProduced} uds</TableCell>
                                    <TableCell className="text-right font-mono">{formatCurrency(order.totalCost)}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
              </CardContent>
            </Card>
          )}

        </div>
      </main>
    </div>
  );
}
