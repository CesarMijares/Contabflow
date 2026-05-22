'use client'

import { FileSpreadsheet, ShieldCheck, Wallet } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'

type BillingSummaryCardsProps = {
  manualRequestsCount: number
  stripeTransactionsCount: number
  bankMovementsCount: number
}

export function BillingSummaryCards({
  manualRequestsCount,
  stripeTransactionsCount,
  bankMovementsCount,
}: BillingSummaryCardsProps) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Card>
        <CardContent className="flex items-center justify-between p-6">
          <div>
            <p className="text-sm text-muted-foreground">Solicitudes manuales</p>
            <p className="text-2xl font-bold">{manualRequestsCount}</p>
          </div>
          <Wallet className="h-8 w-8 text-primary" />
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex items-center justify-between p-6">
          <div>
            <p className="text-sm text-muted-foreground">Eventos Stripe</p>
            <p className="text-2xl font-bold">{stripeTransactionsCount}</p>
          </div>
          <ShieldCheck className="h-8 w-8 text-emerald-500" />
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex items-center justify-between p-6">
          <div>
            <p className="text-sm text-muted-foreground">Movimientos banco</p>
            <p className="text-2xl font-bold">{bankMovementsCount}</p>
          </div>
          <FileSpreadsheet className="h-8 w-8 text-amber-500" />
        </CardContent>
      </Card>
    </div>
  )
}
