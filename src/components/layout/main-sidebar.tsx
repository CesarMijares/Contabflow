'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarFooter,
} from '@/components/ui/sidebar';

import {
  LayoutDashboard,
  BookOpen,
  FileText,
  Scale,
  Building,
  Users,
  Settings,
} from 'lucide-react';

const menuItems = [
  {
    title: 'Dashboard',
    icon: LayoutDashboard,
    href: '/dashboard',
  },
  {
    title: 'Plan de cuentas',
    icon: BookOpen,
    href: '/plan-cuentas',
  },
  {
    title: 'Libro diario',
    icon: FileText,
    href: '/libro-diario',
  },
  {
    title: 'Balance',
    icon: Scale,
    href: '/balance',
  },
  {
    title: 'Empresas',
    icon: Building,
    href: '/empresas',
  },
  {
    title: 'Usuarios',
    icon: Users,
    href: '/usuarios',
  },
];

export function MainSidebar() {
  const pathname = usePathname();

  return (
    <Sidebar collapsible="icon" className="border-r">

      {/* HEADER */}
      <SidebarHeader className="p-4">
        <div className="text-lg font-bold">
          ContabFlow
        </div>
      </SidebarHeader>

      {/* MENU */}
      <SidebarContent>

        <SidebarMenu>

          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname.startsWith(item.href);

            return (
              <SidebarMenuItem key={item.href}>

                <SidebarMenuButton
                  asChild
                  isActive={isActive}
                >
                  <Link href={item.href}>

                    <Icon className="h-4 w-4" />

                    <span>
                      {item.title}
                    </span>

                  </Link>
                </SidebarMenuButton>

              </SidebarMenuItem>
            );
          })}

        </SidebarMenu>

      </SidebarContent>

      {/* FOOTER */}
      <SidebarFooter className="p-4">

        <SidebarMenu>

          <SidebarMenuItem>
            <SidebarMenuButton asChild>
              <Link href="/settings">
                <Settings className="h-4 w-4" />
                <span>Configuración</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

        </SidebarMenu>

      </SidebarFooter>

    </Sidebar>
  );
}