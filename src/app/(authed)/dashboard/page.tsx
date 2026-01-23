'use client';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { RecentTransactions } from './recent-transactions';
import { StatsCards } from './stats-cards';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function DashboardPage() {
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-16 items-center justify-between border-b bg-card px-6 md:justify-start">
        <SidebarTrigger className="md:hidden" />
        <h1 className="font-headline text-2xl font-semibold">Dashboard</h1>
      </header>
      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-8">
          <Card className="border-none shadow-none bg-transparent">
            <CardHeader className="p-0">
              <CardTitle className="font-headline text-3xl font-bold">
                ¿Cómo va mi negocio hoy?
              </CardTitle>
            </CardHeader>
          </Card>

          <StatsCards />
          
          <RecentTransactions />
        </div>
      </main>
    </div>
  );
}
