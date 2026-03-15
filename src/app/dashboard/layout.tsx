'use client';

import { SidebarProvider } from '@/components/ui/sidebar';
import { MainSidebar } from '@/components/layout/main-sidebar';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SidebarProvider>

      <div className="flex min-h-screen w-full">

        {/* SIDEBAR */}
        <MainSidebar />

        {/* CONTENIDO */}
        <main className="flex-1 bg-gray-50">
          {children}
        </main>

      </div>

    </SidebarProvider>
  );
}