import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, PackageCheck, RefreshCw, Truck, XCircle } from 'lucide-react';
import {
  DELIVERY_ZONES,
  formatKes,
  type DeliveryZone,
  type Order,
  type OrderItem,
  type OrderStatus,
  type UserProfile,
} from '@nairobi-fruits/shared';
import { supabase } from '../lib/supabase';

interface HydratedOrder extends Order {
  customer?: Pick<UserProfile, 'id' | 'full_name' | 'phone'>;
  items: Array<
    OrderItem & {
      product_name?: string;
      unit_type?: string;
      batch_code?: string;
    }
  >;
}

const STATUS_BADGE: Record<OrderStatus, string> = {
  payment_failed: 'bg-rose-100 text-rose-800',
  placed: 'bg-emerald-100 text-emerald-800',
  packing: 'bg-amber-100 text-amber-800',
  dispatched: 'bg-blue-100 text-blue-800',
  delivered: 'bg-slate-200 text-slate-800',
  cancelled: 'bg-slate-100 text-slate-500',
};

interface OrdersDispatchPageProps {
  onDataChanged: () => void;
}

export function OrdersDispatchPage({ onDataChanged }: OrdersDispatchPageProps) {
  const [orders, setOrders] = useState<HydratedOrder[]>([]);
  const [riders, setRiders] = useState<UserProfile[]>([]);
  const [selectedRiders, setSelectedRiders] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<'active' | 'all' | OrderStatus>('active');
  const [zoneFilter, setZoneFilter] = useState<'all' | DeliveryZone>('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);

    const [ordersRes, ridersRes, productsRes, batchesRes] = await Promise.all([
      supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(80),
      supabase.from('users').select('*').eq('role', 'rider').eq('is_deleted', false),
      supabase.from('products').select('id, name, unit_type'),
      supabase.from('inventory_batches').select('id, batch_code'),
    ]);

    if (ordersRes.error) {
      setError(ordersRes.error.message);
      setLoading(false);
      return;
    }

    const rawOrders = (ordersRes.data ?? []) as Order[];
    const riderRows = (ridersRes.data ?? []) as UserProfile[];
    setRiders(riderRows);

    const orderIds = rawOrders.map((o) => o.id);
    const customerIds = Array.from(new Set(rawOrders.map((o) => o.customer_id)));

    const [itemsRes, customersRes] = await Promise.all([
      orderIds.length > 0
        ? supabase.from('order_items').select('*').in('order_id', orderIds)
        : Promise.resolve({ data: [] }),
      customerIds.length > 0
        ? supabase.from('users').select('id, full_name, phone').in('id', customerIds)
        : Promise.resolve({ data: [] }),
    ]);

    const productMap = new Map(
      (productsRes.data ?? []).map((p: { id: string; name: string; unit_type: string }) => [p.id, p]),
    );
    const batchMap = new Map(
      (batchesRes.data ?? []).map((b: { id: string; batch_code: string }) => [b.id, b.batch_code]),
    );
    const customerMap = new Map(
      (customersRes.data ?? []).map((c: Pick<UserProfile, 'id' | 'full_name' | 'phone'>) => [
        c.id,
        c,
      ]),
    );

    const itemsByOrder = new Map<string, HydratedOrder['items']>();
    for (const rawItem of (itemsRes.data ?? []) as OrderItem[]) {
      const prod = productMap.get(rawItem.product_id);
      const list = itemsByOrder.get(rawItem.order_id) ?? [];
      list.push({
        ...rawItem,
        product_name: prod?.name ?? 'Fruit',
        unit_type: prod?.unit_type ?? '',
        batch_code: rawItem.batch_id ? batchMap.get(rawItem.batch_id) : undefined,
      });
      itemsByOrder.set(rawItem.order_id, list);
    }

    const hydrated: HydratedOrder[] = rawOrders.map((o) => ({
      ...o,
      customer: customerMap.get(o.customer_id),
      items: itemsByOrder.get(o.id) ?? [],
    }));

    setOrders(hydrated);
    setSelectedRiders((prev) => {
      const next = { ...prev };
      for (const o of rawOrders) {
        if (!next[o.id]) {
          next[o.id] = o.rider_id ?? riderRows[0]?.id ?? '';
        }
      }
      return next;
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    loadOrders();

    const channel = supabase
      .channel('admin-orders-board')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        loadOrders();
        onDataChanged();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadOrders, onDataChanged]);

  const updateOrderStatus = async (
    orderId: string,
    nextStatus: OrderStatus,
    riderId?: string | null,
  ) => {
    setBusyId(orderId);
    setError(null);
    try {
      const patch: Partial<Order> = { order_status: nextStatus };
      if (riderId !== undefined) patch.rider_id = riderId;

      const { error: updErr } = await supabase.from('orders').update(patch).eq('id', orderId);
      if (updErr) throw updErr;

      // Automated Transactional SMS on dispatch & delivery
      if (nextStatus === 'dispatched' || nextStatus === 'delivered') {
        supabase.functions
          .invoke('send-sms', {
            body: { action: 'order_update', orderId, status: nextStatus },
          })
          .catch(() => {});
      }

      await loadOrders();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelOrder = async (order: HydratedOrder) => {
    const confirmMsg = order.stock_deducted
      ? 'Cancel this order? Allocated FEFO batch stock will be restored automatically.'
      : 'Cancel this unpaid order?';
    if (!window.confirm(confirmMsg)) return;
    await updateOrderStatus(order.id, 'cancelled');
  };

  const filteredOrders = orders.filter((o) => {
    const zoneMatch = zoneFilter === 'all' || o.delivery_zone === zoneFilter;
    const statusMatch =
      statusFilter === 'all'
        ? true
        : statusFilter === 'active'
          ? ['placed', 'packing', 'dispatched'].includes(o.order_status)
          : o.order_status === statusFilter;
    return zoneMatch && statusMatch;
  });

  const riderNameMap = new Map(riders.map((r) => [r.id, r.full_name]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Orders &amp; Rider Dispatch</h2>
          <p className="text-sm text-slate-500">
            FEFO-allocated fulfillment queue: Placed → Packing → Dispatched → Delivered.
          </p>
        </div>

        <button
          type="button"
          onClick={loadOrders}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh Queue
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['active', 'Active Queue'],
              ['placed', 'Placed'],
              ['packing', 'Packing'],
              ['dispatched', 'Dispatched'],
              ['delivered', 'Delivered'],
              ['payment_failed', 'Payment Failed'],
              ['all', 'All'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold ${
                statusFilter === val
                  ? 'bg-emerald-700 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          value={zoneFilter}
          onChange={(e) => setZoneFilter(e.target.value as 'all' | DeliveryZone)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
        >
          <option value="all">All Nairobi Zones</option>
          {DELIVERY_ZONES.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading orders...
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          No orders match this filter.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const busy = busyId === order.id;
            const awaitingOnlinePayment =
              order.payment_method !== 'cod' && order.payment_status !== 'paid';

            return (
              <div
                key={order.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">
                        #{order.id.slice(0, 8).toUpperCase()}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${STATUS_BADGE[order.order_status]}`}
                      >
                        {order.order_status.replace('_', ' ')}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                        {order.delivery_zone}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          order.payment_status === 'paid'
                            ? 'bg-emerald-100 text-emerald-800'
                            : order.payment_status === 'failed'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {order.payment_method.toUpperCase()} • {order.payment_status}
                      </span>
                    </div>

                    <p className="text-sm text-slate-700 mt-1.5">
                      <strong>{order.customer?.full_name ?? 'Customer'}</strong> (
                      {order.customer?.phone ?? '—'}) • {order.delivery_address}
                    </p>
                  </div>

                  <div className="text-left lg:text-right text-xs space-y-0.5">
                    <div className="text-base font-extrabold text-slate-900">
                      {formatKes(Number(order.total_amount))}
                    </div>
                    <div className="text-slate-500">
                      COGS: {formatKes(Number(order.total_cost))} • Net Profit:{' '}
                      <span className="font-bold text-emerald-700">
                        {formatKes(Number(order.net_profit))}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Items & FEFO Batch Allocations */}
                <div className="bg-slate-50 rounded-xl p-3 text-xs space-y-1">
                  {order.items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2">
                      <span className="text-slate-800">
                        <strong>
                          {item.quantity} {item.unit_type}
                        </strong>{' '}
                        {item.product_name}
                        {item.batch_code ? (
                          <span className="ml-2 font-mono text-[11px] bg-white border border-slate-200 px-1.5 py-0.5 rounded text-emerald-800">
                            FEFO: {item.batch_code}
                          </span>
                        ) : (
                          <span className="ml-2 text-[11px] text-amber-700">(unallocated)</span>
                        )}
                      </span>
                      <span className="font-semibold text-slate-700">
                        {formatKes(Number(item.quantity) * Number(item.unit_selling_price))}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="text-xs text-slate-500">
                    {order.rider_id
                      ? `Assigned Rider: ${riderNameMap.get(order.rider_id) ?? order.rider_id}`
                      : 'No rider assigned yet'}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {order.order_status === 'placed' && !awaitingOnlinePayment && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateOrderStatus(order.id, 'packing')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 disabled:opacity-50"
                      >
                        <PackageCheck className="w-4 h-4" />
                        Mark Packing Fruits
                      </button>
                    )}

                    {order.order_status === 'packing' && (
                      <div className="flex items-center gap-2">
                        <select
                          value={selectedRiders[order.id] ?? ''}
                          onChange={(e) =>
                            setSelectedRiders((prev) => ({ ...prev, [order.id]: e.target.value }))
                          }
                          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                        >
                          <option value="">Select Rider...</option>
                          {riders.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.full_name} ({r.phone})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={busy || !selectedRiders[order.id]}
                          onClick={() =>
                            updateOrderStatus(
                              order.id,
                              'dispatched',
                              selectedRiders[order.id],
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 disabled:opacity-50"
                        >
                          <Truck className="w-4 h-4" />
                          Assign &amp; Dispatch
                        </button>
                      </div>
                    )}

                    {order.order_status === 'dispatched' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateOrderStatus(order.id, 'delivered')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Mark Delivered
                      </button>
                    )}

                    {['payment_failed', 'placed', 'packing'].includes(order.order_status) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleCancelOrder(order)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-300 text-rose-700 text-xs font-bold hover:bg-rose-50 disabled:opacity-50"
                      >
                        <XCircle className="w-4 h-4" />
                        Cancel Order
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
