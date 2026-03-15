'use client'

import Link from 'next/link'
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
} from '@/components/ui/sidebar'

import {
  LayoutDashboard,
  Building2,
  CreditCard,
  Scale,
  FileText,
  Users,
  Settings,
} from 'lucide-react'

export function MainSidebar() {
  return (
    <Sidebar collapsible="icon">

      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-2 text-lg font-semibold">
          Contabflow
        </div>
      </SidebarHeader>

      <SidebarContent>

        <SidebarMenu>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Dashboard">
              <Link href="/dashboard">
                <LayoutDashboard />
                <span>Dashboard</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Empresas">
              <Link href="/empresas">
                <Building2 />
                <span>Empresas</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Bancos">
              <Link href="/bancos">
                <CreditCard />
                <span>Bancos</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Contabilidad">
              <Link href="/contabilidad">
                <Scale />
                <span>Contabilidad</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Facturación">
              <Link href="/facturacion">
                <FileText />
                <span>Facturación</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Usuarios">
              <Link href="/usuarios">
                <Users />
                <span>Usuarios</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Configuración">
              <Link href="/settings">
                <Settings />
                <span>Configuración</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

        </SidebarMenu>

      </SidebarContent>

    </Sidebar>
  )
}