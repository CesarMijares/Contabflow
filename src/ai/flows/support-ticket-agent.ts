'use server';

import { ai } from '@/ai/genkit';
import { z } from 'genkit';

const SupportTicketAgentInputSchema = z.object({
  ticketId: z.string(),
  moduleLabel: z.string(),
  description: z.string(),
  priority: z.string(),
  status: z.string(),
  companyName: z.string().optional().default(''),
  reporterRoleContext: z.string().optional().default(''),
  elapsedMinutes: z.number().optional().default(0),
  responseSlaMinutes: z.number().optional().default(480),
  resolutionSlaMinutes: z.number().optional().default(4320),
  previousEvents: z.array(z.string()).optional().default([]),
});

const SupportTicketAgentOutputSchema = z.object({
  supportLevel: z.enum(['L1', 'L2', 'L3']).default('L1'),
  category: z.string().default('Soporte general'),
  probableCause: z.string().default('No determinada'),
  customerReply: z.string().default('Estamos revisando tu caso.'),
  technicalDiagnosis: z.string().default(''),
  resolutionPlan: z.array(z.string()).default([]),
  validationChecklist: z.array(z.string()).default([]),
  internalNotes: z.string().default(''),
  recommendedStatus: z.enum(['open', 'in_progress', 'resolved']).default('in_progress'),
  requiresHumanApproval: z.boolean().default(true),
  requiresCodeChange: z.boolean().default(false),
  requiresCustomerAction: z.boolean().default(false),
  confidence: z.number().min(0).max(1).default(0.5),
});

export type SupportTicketAgentOutput = z.infer<typeof SupportTicketAgentOutputSchema>;

function fallbackAnalysis(input: z.infer<typeof SupportTicketAgentInputSchema>): SupportTicketAgentOutput {
  const description = input.description.toLowerCase();
  const isAccess = /login|acceso|sesion|contrase|permiso|403|401/.test(description);
  const isData = /saldo|centavo|cuenta|asiento|reporte|factura|compra|cobro|pago|inventario/.test(description);
  const isHardware = /scanner|impresora|wia|twain|hardware|dispositivo/.test(description);

  const supportLevel = isData ? 'L2' : isHardware ? 'L2' : isAccess ? 'L1' : 'L1';
  const category = isHardware
    ? 'Hardware / scanner local'
    : isData
      ? 'Consistencia de datos contables'
      : isAccess
        ? 'Acceso, permisos o sesion'
        : 'Soporte funcional';

  return {
    supportLevel,
    category,
    probableCause:
      'Analisis preliminar generado sin respuesta del modelo IA. Revisar datos del ticket, permisos, consola y trazabilidad del modulo.',
    customerReply:
      'Recibimos tu ticket y ya iniciamos la revision. Vamos a validar el modulo afectado, la trazabilidad del proceso y los datos relacionados antes de confirmar la solucion.',
    technicalDiagnosis: `Ticket ${input.ticketId} en ${input.moduleLabel}. Prioridad ${input.priority}. SLA de primera respuesta ${input.responseSlaMinutes} minutos.`,
    resolutionPlan: [
      'Reproducir el caso con la empresa y usuario indicados.',
      'Revisar trazabilidad, auditoria y datos relacionados del modulo afectado.',
      'Validar si el error es operativo, de permisos, de datos o de codigo.',
      'Documentar la solucion y marcar el ticket segun corresponda.',
    ],
    validationChecklist: [
      'Confirmar que el usuario pueda repetir el flujo sin error.',
      'Verificar que no queden saldos, estados o documentos inconsistentes.',
      'Confirmar que auditoria y trazabilidad reflejen la correccion.',
    ],
    internalNotes: 'Fallback local: revisar manualmente porque el proveedor IA no respondio o no esta configurado.',
    recommendedStatus: 'in_progress',
    requiresHumanApproval: true,
    requiresCodeChange: isData,
    requiresCustomerAction: isAccess || isHardware,
    confidence: 0.35,
  };
}

export async function analyzeSupportTicket(input: z.infer<typeof SupportTicketAgentInputSchema>) {
  try {
    return await supportTicketAgentFlow(input);
  } catch {
    return fallbackAnalysis(input);
  }
}

const supportTicketAgentFlow = ai.defineFlow(
  {
    name: 'supportTicketAgentFlow',
    inputSchema: SupportTicketAgentInputSchema,
    outputSchema: SupportTicketAgentOutputSchema,
  },
  async (input) => {
    const { output } = await ai.generate({
      prompt: `Eres el agente IA de soporte tecnico de ContabFlow.

Perfil:
- Nivel 1: dudas de uso, acceso, permisos, configuracion simple y orientacion funcional.
- Nivel 2: inconsistencias de datos, flujos contables, facturacion, compras, CxP/CxC, reportes, scanner local y hardware operativo.
- Nivel 3: bugs de backend/frontend, APIs, reglas Firebase, integraciones, datos corruptos o cambios de codigo.

Objetivo:
Atender el ticket dentro del SLA, proponer una respuesta clara para el cliente y una ruta tecnica accionable.
No inventes datos que no aparecen. No prometas que ya se corrigio si solo propones pasos.
Si el caso puede afectar contabilidad, impuestos, pagos, datos o seguridad, exige aprobacion humana.
Si requiere cambio de codigo, marca requiresCodeChange=true y nivel L3.

Ticket:
- ID: ${input.ticketId}
- Empresa: ${input.companyName || 'No especificada'}
- Modulo: ${input.moduleLabel}
- Prioridad: ${input.priority}
- Estado: ${input.status}
- Minutos abiertos: ${input.elapsedMinutes}
- SLA primera respuesta: ${input.responseSlaMinutes} minutos
- SLA solucion: ${input.resolutionSlaMinutes} minutos
- Contexto reportante: ${input.reporterRoleContext || 'No especificado'}
- Descripcion: ${input.description}
- Eventos previos: ${(input.previousEvents || []).join(' | ') || 'Sin eventos previos'}

Devuelve:
1. Nivel L1/L2/L3.
2. Categoria del problema.
3. Causa probable.
4. Respuesta corta para el cliente en español.
5. Diagnostico tecnico.
6. Plan de solucion concreto.
7. Checklist de validacion.
8. Notas internas para soporte.
9. Estado recomendado.
10. Si requiere aprobacion humana, cambio de codigo o accion del cliente.`,
      output: { schema: SupportTicketAgentOutputSchema },
      config: {
        temperature: 0.2,
      },
    });

    return output!;
  }
);
