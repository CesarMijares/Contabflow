'use server';

import { ai } from '@/ai/genkit';
import { z } from 'genkit';

const PurchaseInvoiceOcrInputSchema = z.object({
  imageDataUri: z.string(),
  fileName: z.string().optional(),
});

const PurchaseInvoiceItemSchema = z.object({
  description: z.string().default(''),
  code: z.string().optional().default(''),
  quantity: z.number().default(0),
  unitPrice: z.number().default(0),
  subtotal: z.number().default(0),
  ivaRate: z.number().default(15),
});

const PurchaseInvoiceOcrOutputSchema = z.object({
  supplierName: z.string().optional().default(''),
  supplierRuc: z.string().optional().default(''),
  documentNumber: z.string().optional().default(''),
  authorizationNumber: z.string().optional().default(''),
  issueDate: z.string().optional().default(''),
  subtotal: z.number().default(0),
  subtotal0: z.number().default(0),
  subtotalIva: z.number().default(0),
  iva: z.number().default(0),
  total: z.number().default(0),
  items: z.array(PurchaseInvoiceItemSchema).default([]),
  confidence: z.number().min(0).max(1).default(0),
  warnings: z.array(z.string()).default([]),
});

export type PurchaseInvoiceOcrOutput = z.infer<typeof PurchaseInvoiceOcrOutputSchema>;

export async function extractPurchaseInvoice(input: z.infer<typeof PurchaseInvoiceOcrInputSchema>) {
  return extractPurchaseInvoiceFlow(input);
}

const extractPurchaseInvoiceFlow = ai.defineFlow(
  {
    name: 'extractPurchaseInvoiceFlow',
    inputSchema: PurchaseInvoiceOcrInputSchema,
    outputSchema: PurchaseInvoiceOcrOutputSchema,
  },
  async (input) => {
    const { output } = await ai.generate({
      prompt: [
        { media: { url: input.imageDataUri } },
        {
          text: `Extrae los datos relevantes de esta factura de compra de Ecuador.

Devuelve solo datos que puedas leer en la imagen. Si un valor no aparece, usa cadena vacia o 0.

Reglas:
- documentNumber debe usar formato 001-001-000000001 si aparece. Maximo 18 caracteres.
- issueDate debe ser yyyy-MM-dd.
- supplierRuc debe ser RUC o identificacion del proveedor, solo numeros si es posible.
- Para items, usa description, quantity, unitPrice, subtotal e ivaRate.
- ivaRate debe ser 0, 12, 15 u otro porcentaje visible.
- subtotalIva corresponde a bases gravadas con IVA.
- subtotal0 corresponde a bases 0%.
- confidence entre 0 y 1 segun claridad de lectura.
- Agrega warnings si hay datos borrosos, totales inconsistentes o items no legibles.

Archivo: ${input.fileName || 'factura'}`,
        },
      ],
      output: { schema: PurchaseInvoiceOcrOutputSchema },
      config: {
        temperature: 0,
      },
    });

    return output!;
  }
);
