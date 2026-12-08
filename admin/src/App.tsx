import { useCallback, useEffect, useState } from 'react';
import { AdminLayout, type AdminTab } from './components/AdminLayout';
import { LoginScreen } from './components/LoginScreen';
import { AdminAuthProvider, useAdminAuth } from './context/AdminAuthContext';
import { supabase } from './lib/supabase';
import { CatalogPage } from './pages/CatalogPage';
import { ExpiryWastagePage } from './pages/ExpiryWastagePage';
import { LowStockPage } from './pages/LowStockPage';
import { OrdersDispatchPage } from './pages/OrdersDispatchPage';
import { ProfitReportsPage } from './pages/ProfitReportsPage';
import { RestockPage } from './pages/RestockPage';
import { SmsCenterPage, type SmsDraft } from './pages/SmsCenterPage';

function AdminShell() {
  const { loading, isAdmin } = useAdminAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('dispatch');
  const [restockProductId, setRestockProductId] = useState<string | null>(null);
  const [smsDraft, setSmsDraft] = useState<SmsDraft | null>(null);
  const [badges, setBadges] = useState({
    pendingOrders: 0,
    expiring48h: 0,
    lowStock: 0,
  });

  const refreshBadges = useCallback(async () => {
    if (!isAdmin) return;
    const [ordersRes, expRes, lowRes] = await Promise.all([
      supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .in('order_status', ['placed', 'packing', 'dispatched']),
      supabase.from('v_expiring_batches_48h').select('batch_id', { count: 'exact', head: true }),
      supabase.from('v_low_stock_alerts').select('product_id', { count: 'exact', head: true }),
    ]);

    setBadges({
      pendingOrders: ordersRes.count ?? 0,
      expiring48h: expRes.count ?? 0,
      lowStock: lowRes.count ?? 0,
    });
  }, [isAdmin]);

  useEffect(() => {
    refreshBadges();
  }, [refreshBadges]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Checking admin session...
      </div>
    );
  }

  if (!isAdmin) {
    return <LoginScreen />;
  }

  return (
    <AdminLayout activeTab={activeTab} onSelectTab={setActiveTab} badges={badges}>
      {activeTab === 'dispatch' && <OrdersDispatchPage onDataChanged={refreshBadges} />}
      {activeTab === 'expiry' && (
        <ExpiryWastagePage
          onDataChanged={refreshBadges}
          onSendClearanceSms={(draft) => {
            setSmsDraft(draft);
            setActiveTab('sms');
          }}
        />
      )}
      {activeTab === 'low_stock' && (
        <LowStockPage
          onGoToRestock={(productId) => {
            setRestockProductId(productId);
            setActiveTab('restock');
          }}
        />
      )}
      {activeTab === 'restock' && (
        <RestockPage
          preselectedProductId={restockProductId}
          onDataChanged={refreshBadges}
        />
      )}
      {activeTab === 'catalog' && <CatalogPage onDataChanged={refreshBadges} />}
      {activeTab === 'reports' && <ProfitReportsPage />}
      {activeTab === 'sms' && (
        <SmsCenterPage initialDraft={smsDraft} onClearDraft={() => setSmsDraft(null)} />
      )}
    </AdminLayout>
  );
}

export default function App() {
  return (
    <AdminAuthProvider>
      <AdminShell />
    </AdminAuthProvider>
  );
}
