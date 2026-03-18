'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CreditCard, Users, ShoppingCart, ClipboardList, Wallet,
  Building, Home, ArrowRightLeft, Settings, BarChart3,
  BookCopy, BookOpen, Book, ClipboardPlus, Scale, AreaChart,
  CalendarDays, ReceiptText, Shield, Printer, Package,
  FlaskConical, History, FileMinus,
} from 'lucide-react';
import { Logo } from '../icons/logo';
import { useAuth } from '@/contexts/auth-context';
import { doc } from 'firebase/firestore';
import { useDoc, useFirebase, useMemoFirebase } from '@/firebase';
import { Skeleton } from '../ui/skeleton';

const principalMenu    = [{ href: '/dashboard', label: 'Resumen', icon: Home }];
const contabilidadMenu = [
  { href: '/plan-de-cuentas',      label: 'Plan de Cuentas',         icon: BookCopy },
  { href: '/libro-diario',         label: 'Libro Diario',            icon: BookOpen },
  { href: '/libro-mayor',          label: 'Libro Mayor',             icon: Book },
  { href: '/asientos',             label: 'Asientos',                icon: ClipboardPlus },
  { href: '/balance-comprobacion', label: 'Balance de Comprobación', icon: Scale },
  { href: '/estados-financieros',  label: 'Estados Financieros',     icon: AreaChart },
  { href: '/notas-credito',        label: 'Notas de Crédito',        icon: FileMinus },
  { href: '/periodos',             label: 'Periodos',                icon: CalendarDays },
];
const operacionesMenu = [
  { href: '/clientes',           label: 'Clientes',              icon: Users },
  { href: '/proveedores',        label: 'Proveedores',           icon: ShoppingCart },
  { href: '/inventario',         label: 'Inventario',            icon: Package },
  { href: '/produccion',         label: 'Producción',            icon: FlaskConical },
  { href: '/facturacion',        label: 'Fact. Electrónica',     icon: ClipboardList },
  { href: '/facturacion-fisica', label: 'Fact. Física',          icon: Printer },
  { href: '/tesoreria',          label: 'Tesorería',             icon: Wallet },
  { href: '/conciliacion',       label: 'Conciliación Bancaria', icon: ArrowRightLeft },
];
const reportesMenu      = [{ href: '/reports', label: 'Reportes', icon: BarChart3 }];
const configuracionMenu = [
  { href: '/empresas',             label: 'Empresas',              icon: Building },
  { href: '/usuarios-roles',       label: 'Usuarios y Roles',      icon: Users },
  { href: '/configuracion-fiscal', label: 'Configuración Fiscal',  icon: ReceiptText },
  { href: '/seguridad',            label: 'Seguridad',             icon: Shield },
  { href: '/auditoria',            label: 'Auditoría',             icon: History },
  { href: '/settings',             label: 'Configuración General', icon: Settings },
  { href: '/pricing',              label: 'Planes',                icon: CreditCard },
];

type Company = { id: string; name: string; plan: string };

const getPlanColor = (plan: string) => {
  switch (plan?.toLowerCase()) {
    case 'pro': case 'profesional': return 'from-purple-500 to-pink-500';
    case 'basic': case 'básico':    return 'from-blue-500 to-blue-600';
    default:                        return 'from-gray-400 to-gray-500';
  }
};

function NavItem({ href, label, icon: Icon, active }: {
  href: string; label: string; icon: any; active: boolean;
}) {
  return (
    <Link
      href={href}
      className={`flex items-center gap-3 mx-2 px-3 py-2.5 rounded-lg text-sm transition-all ${
        active
          ? 'bg-gradient-to-r from-blue-50 to-blue-100 text-blue-700 font-semibold shadow-sm'
          : 'text-gray-700 hover:bg-gray-50'
      }`}
    >
      <Icon className="h-5 w-5 shrink-0" />
      <span>{label}</span>
    </Link>
  );
}

function NavGroup({ label, items, pathname }: {
  label: string;
  items: { href: string; label: string; icon: any }[];
  pathname: string;
}) {
  return (
    <div className="mb-1">
      <p className="px-4 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wider">
        {label}
      </p>
      {items.map(item => (
        <NavItem
          key={item.href}
          href={item.href}
          label={item.label}
          icon={item.icon}
          active={label === 'Principal'
            ? pathname === item.href
            : pathname.startsWith(item.href)}
        />
      ))}
    </div>
  );
}

export function MainSidebar({ onClose }: { onClose?: () => void }) {
  const pathname = usePathname();
  const { userProfile } = useAuth();
  const { firestore }   = useFirebase();

  const companyDocRef = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return doc(firestore, 'companies', userProfile.activeCompanyId);
  }, [firestore, userProfile?.activeCompanyId]);

  const { data: company, isLoading } = useDoc<Company>(companyDocRef);

  return (
    <div className="flex h-full flex-col overflow-hidden">

      {/* Header */}
      <div className="flex items-center gap-3 border-b border-gray-100 px-4 py-5 shrink-0">
        <Logo className="h-10 w-10 shrink-0 text-primary" />
        <div className="flex flex-col">
          <h1 className="text-xl font-bold leading-none">
            <span className="text-[#4CAF50]">Contab</span>
            <span className="text-primary">Flow</span>
          </h1>
          <p className="text-xs text-gray-500 font-medium mt-0.5">Contabilidad Automática</p>
        </div>
      </div>

      {/* Badge plan */}
      {!isLoading && company && (
        <div className="px-3 py-3 shrink-0">
          <div className={`bg-gradient-to-r ${getPlanColor(company.plan)} rounded-lg p-2.5`}>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-white/80 font-medium">Plan Actual</p>
                <p className="text-sm font-bold text-white capitalize">{company.plan}</p>
              </div>
              <CreditCard className="h-5 w-5 text-white/80" />
            </div>
          </div>
        </div>
      )}

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto py-2">
        <NavGroup label="Principal"     items={principalMenu}     pathname={pathname} />
        <NavGroup label="Contabilidad"  items={contabilidadMenu}  pathname={pathname} />
        <NavGroup label="Operaciones"   items={operacionesMenu}   pathname={pathname} />
        <NavGroup label="Reportes"      items={reportesMenu}      pathname={pathname} />
        <NavGroup label="Configuración" items={configuracionMenu} pathname={pathname} />
      </nav>

      {/* Footer empresa */}
      <div className="border-t border-gray-100 p-3 shrink-0">
        {isLoading ? (
          <div className="flex items-center gap-3 p-1">
            <Skeleton className="h-9 w-9 rounded-lg shrink-0" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
        ) : company ? (
          <div className="flex items-center gap-3 p-2 rounded-lg bg-gray-50">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-blue-600">
              <Building className="h-4 w-4 text-white" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-gray-900 truncate">{company.name}</p>
              <p className="text-xs text-gray-500 capitalize">Plan {company.plan}</p>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
