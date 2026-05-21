import { AlertTriangle, Bot, Layers3, Repeat } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatMoney } from '../_lib/journal-utils';

type JournalSummaryCardsProps = {
  draftsCount: number;
  totalDraftAmount: number;
  templatesCount: number;
  recurringCount: number;
  automaticCount: number;
  errorCount: number;
};

export function JournalSummaryCards({
  draftsCount,
  totalDraftAmount,
  templatesCount,
  recurringCount,
  automaticCount,
  errorCount,
}: JournalSummaryCardsProps) {
  return (
    <div className="grid gap-4 md:grid-cols-5">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">Borradores</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <span className="text-2xl font-bold">{draftsCount}</span>
          <Badge variant="secondary">{formatMoney(totalDraftAmount)}</Badge>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">Plantillas</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <span className="text-2xl font-bold">{templatesCount}</span>
          <Layers3 className="h-5 w-5 text-muted-foreground" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">Recurrentes</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <span className="text-2xl font-bold">{recurringCount}</span>
          <Repeat className="h-5 w-5 text-muted-foreground" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">Automáticos</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <span className="text-2xl font-bold">{automaticCount}</span>
          <Bot className="h-5 w-5 text-muted-foreground" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">Errores detectados</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <span className="text-2xl font-bold text-red-600">{errorCount}</span>
          <AlertTriangle className="h-5 w-5 text-red-600" />
        </CardContent>
      </Card>
    </div>
  );
}
