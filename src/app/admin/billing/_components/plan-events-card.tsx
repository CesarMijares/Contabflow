'use client'

import { CalendarClock } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

type BillingAuditEntry = Record<string, any> & { id: string }

function formatAuditDate(value: any) {
  if (!value) return '-'
  const seconds = value.seconds ?? value._seconds
  const date =
    typeof seconds === 'number'
      ? new Date(seconds * 1000)
      : new Date(String(value))

  if (Number.isNaN(date.getTime())) return '-'

  return date.toLocaleString('es-EC', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatPlanEventAction(action: string) {
  switch (action) {
    case 'PLAN_EXPIRATION_REMINDER':
      return 'Aviso de vencimiento'
    case 'PLAN_EXPIRED':
      return 'Plan vencido'
    default:
      return action
  }
}

type PlanEventsCardProps = {
  planEvents: BillingAuditEntry[]
}

export function PlanEventsCard({ planEvents }: PlanEventsCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Eventos automaticos de plan</CardTitle>
        <CardDescription>
          Avisos de vencimiento y expiraciones generadas por las funciones programadas.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {planEvents.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-10 text-center text-muted-foreground">
            <CalendarClock className="h-8 w-8" />
            <p>No hay eventos automaticos de plan registrados.</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fecha</TableHead>
                <TableHead>Evento</TableHead>
                <TableHead>Empresa</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Dias</TableHead>
                <TableHead>Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {planEvents.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell>{formatAuditDate(entry.createdAt)}</TableCell>
                  <TableCell className="font-medium">
                    {formatPlanEventAction(String(entry.action || ''))}
                  </TableCell>
                  <TableCell>{entry.companyName || entry.companyId || '-'}</TableCell>
                  <TableCell>{entry.plan || '-'}</TableCell>
                  <TableCell>
                    {entry.remainingDays !== undefined && entry.remainingDays !== null
                      ? `${entry.remainingDays} dias`
                      : '-'}
                  </TableCell>
                  <TableCell>{entry.subscriptionStatus || '-'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
