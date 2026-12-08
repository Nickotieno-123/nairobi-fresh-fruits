import React, { useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Boxes,
  Clock,
  Leaf,
  LogOut,
  Menu,
  PackagePlus,
  ShoppingBag,
  X,
} from 'lucide-react';
import { useAdminAuth } from '../context/AdminAuthContext';

export type AdminTab =
  | 'dispatch'
  | 'expiry'
  | 'low_stock'
  | 'restock'
  | 'catalog';

interface AdminLayoutProps {
  activeTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  badges: {
    pendingOrders: number;
    expiring48h: number;
    lowStock: number;
  };
  children: React.ReactNode;
}

export function AdminLayout({
  activeTab,
  onSelectTab,
  badges,
  children,
}: AdminLayoutProps) {
  const { profile, signOut } = useAdminAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeColor?: string;
  }> = [
    {
      id: 'dispatch',
      label: 'Orders & Rider Dispatch',
      icon: ShoppingBag,
      badge: badges.pendingOrders,
      badgeColor: 'bg-emerald-100 text-emerald-800',
    },
    {
      id: 'expiry',
      label: '48h Expiry & Wastage',
      icon: Clock,
      badge: badges.expiring48h,
      badgeColor: 'bg-amber-100 text-amber-800',
    },
    {
      id: 'low_stock',
      label: 'Low-Stock Reorder',
      icon: AlertTriangle,
      badge: badges.lowStock,
      badgeColor: 'bg-rose-100 text-rose-800',
    },
    {
      id: 'restock',
      label: 'Supplier Restock & Batches',
      icon: PackagePlus,
    },
    {
      id: 'catalog',
      label: 'Fruits & Suppliers',
      icon: Boxes,
    },
  ];

  const handleNav = (id: AdminTab) => {
    onSelectTab(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Mobile Header */}
      <header className="lg:hidden bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <Leaf className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">Nairobi Fresh Fruits</p>
            <p className="text-[11px] text-slate-500">Admin Portal</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="p-2 rounded-lg text-slate-600 hover:bg-slate-100"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {/* Sidebar */}
      <aside
        className={`${
          mobileMenuOpen ? 'block' : 'hidden'
        } lg:flex lg:w-72 lg:flex-col bg-white border-r border-slate-200 lg:min-h-screen`}
      >
        <div className="hidden lg:flex items-center gap-3 px-6 py-5 border-b border-slate-100">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <Leaf className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900 leading-tight">
              Nairobi Fresh Fruits
            </h1>
            <p className="text-xs text-slate-500">Kileleshwa • Kilimani • Lavington</p>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition ${
                  active
                    ? 'bg-emerald-700 text-white shadow-sm'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                      active ? 'bg-white/20 text-white' : item.badgeColor
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-3">
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 text-xs text-slate-600">
            <BellRing className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>Phase 3 adds Profit Reports &amp; Africa&apos;s Talking Bulk SMS</span>
          </div>

          <div className="flex items-center justify-between px-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 truncate">{profile?.full_name}</p>
              <p className="text-[11px] text-slate-500 truncate">{profile?.email}</p>
            </div>
            <button
              type="button"
              onClick={signOut}
              title="Sign Out"
              className="p-2 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
    </div>
  );
}
