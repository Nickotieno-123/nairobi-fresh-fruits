import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  BarChart3,
  Calendar,
  CreditCard,
  MapPin,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  DELIVERY_ZONES,
  formatKes,
  type DeliveryZone,
  type Order,
  type OrderItem,
  type PaymentMethod,
  type Product,
  type WastageLog,
} from '@nairobi-fruits/shared';
import { supabase } from '../lib/supabase';

type RangePreset = 'today' | 'week' | 'month' | 'custom';

function toIsoDateLocal(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPresetRange(preset: Exclude<RangePreset, 'custom'>): { start: string; end: string } {
  const now = new Date();
  const end = toIsoDateLocal(now);

  if (preset === 'today') {
    return { start: end, end };
  }
  if (preset === 'week') {
    const startD = new Date(now);
    const dayOfWeek = startD.getDay(); // 0=Sun
    const diffToMon = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    startD.setDate(startD.getDate() - diffToMon);
    return { start: toIsoDateLocal(startD), end };
  }
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  return { start: toIsoDateLocal(monthStart), end };
}

export function ProfitReportsPage() {
  const initialRange = getPresetRange('month');
  const [preset, setPreset] = useState<RangePreset>('month');
  const [startDate, setStartDate] = useState(initialRange.start);
  const [endDate, setEndDate] = useState(initialRange.end);

  const [orders, setOrders] = useState<Order[]>([]);
  const [orderItems, setOrderItems] = useState<OrderItem[]>([]);
  const [wastageLogs, setWastageLogs] = useState<WastageLog[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const applyPreset = (next: Exclude<RangePreset, 'custom'>) => {
    const range = getPresetRange(next);
    setPreset(next);
    setStartDate(range.start);
    setEndDate(range.end);
  };

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);

    const startIso = `${startDate}T00:00:00+03:00`;
    const endIso = `${endDate}T23:59:59.999+03:00`;

    const [ordersRes, wastageRes, prodRes] = await Promise.all([
      supabase
        .from('orders')
        .select('*')
        .gte('created_at', startIso)
        .lte('created_at', endIso)
        .neq('order_status', 'cancelled')
        .neq('order_status', 'payment_failed'),
      supabase
        .from('wastage_logs')
        .select('*')
        .gte('logged_at', startIso)
        .lte('logged_at', endIso),
      supabase.from('products').select('*'),
    ]);

    if (ordersRes.error) setError(ordersRes.error.message);
    if (wastageRes.error) setError(wastageRes.error.message);

    // Filter to recognized revenue orders (paid online OR delivered COD)
    const eligibleOrders = ((ordersRes.data ?? []) as Order[]).filter(
      (o) =>
        o.payment_status === 'paid' ||
        (o.payment_method === 'cod' && o.order_status === 'delivered'),
    );

    setOrders(eligibleOrders);
    setWastageLogs((wastageRes.data ?? []) as WastageLog[]);
    setProducts((prodRes.data ?? []) as Product[]);

    if (eligibleOrders.length > 0) {
      const { data: itemsData } = await supabase
        .from('order_items')
        .select('*')
        .in(
          'order_id',
          eligibleOrders.map((o) => o.id),
        );
      setOrderItems((itemsData ?? []) as OrderItem[]);
    } else {
      setOrderItems([]);
    }

    setLoading(false);
  }, [startDate, endDate]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const productMap = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const metrics = useMemo(() => {
    const grossRevenue = orders.reduce((s, o) => s + Number(o.total_amount), 0);
    const productSubtotal = orders.reduce((s, o) => s + Number(o.subtotal), 0);
    const deliveryFeesCollected = orders.reduce((s, o) => s + Number(o.delivery_fee), 0);
    const totalCogs = orders.reduce((s, o) => s + Number(o.total_cost), 0);
    const totalDeliveryCost = orders.reduce((s, o) => s + Number(o.delivery_cost), 0);
    const orderNetProfit = orders.reduce((s, o) => s + Number(o.net_profit), 0);
    const wastageLoss = wastageLogs.reduce((s, w) => s + Number(w.cost_loss), 0);
    const trueNetProfit = orderNetProfit - wastageLoss;
    const marginPct = grossRevenue > 0 ? (trueNetProfit / grossRevenue) * 100 : 0;

    return {
      orderCount: orders.length,
      grossRevenue,
      productSubtotal,
      deliveryFeesCollected,
      totalCogs,
      totalDeliveryCost,
      wastageLoss,
      trueNetProfit,
      marginPct,
    };
  }, [orders, wastageLogs]);

  const zoneBreakdown = useMemo(() => {
    const map = new Map<
      DeliveryZone,
      { orders: number; revenue: number; profit: number }
    >();
    for (const z of DELIVERY_ZONES) {
      map.set(z, { orders: 0, revenue: 0, profit: 0 });
    }
    for (const o of orders) {
      const curr = map.get(o.delivery_zone) ?? { orders: 0, revenue: 0, profit: 0 };
      curr.orders += 1;
      curr.revenue += Number(o.total_amount);
      curr.profit += Number(o.net_profit);
      map.set(o.delivery_zone, curr);
    }
    return DELIVERY_ZONES.map((zone) => ({
      zone,
      ...(map.get(zone) ?? { orders: 0, revenue: 0, profit: 0 }),
    }));
  }, [orders]);

  const paymentBreakdown = useMemo(() => {
    const methods: PaymentMethod[] = ['mpesa', 'card', 'paypal', 'cod'];
    const labels: Record<PaymentMethod, string> = {
      mpesa: 'M-Pesa STK',
      card: 'Card (Paystack / IntaSend)',
      paypal: 'PayPal',
      cod: 'Cash on Delivery',
    };
    const map = new Map<PaymentMethod, { orders: number; revenue: number }>();
    for (const m of methods) map.set(m, { orders: 0, revenue: 0 });
    for (const o of orders) {
      const curr = map.get(o.payment_method) ?? { orders: 0, revenue: 0 };
      curr.orders += 1;
      curr.revenue += Number(o.total_amount);
      map.set(o.payment_method, curr);
    }
    return methods.map((m) => ({
      method: m,
      label: labels[m],
      ...(map.get(m) ?? { orders: 0, revenue: 0 }),
    }));
  }, [orders]);

  const topFruits = useMemo(() => {
    const agg = new Map<
      string,
      { productId: string; qty: number; revenue: number; cogs: number; profit: number }
    >();
    for (const item of orderItems) {
      const curr = agg.get(item.product_id) ?? {
        productId: item.product_id,
        qty: 0,
        revenue: 0,
        cogs: 0,
        profit: 0,
      };
      const qty = Number(item.quantity);
      const rev = qty * Number(item.unit_selling_price);
      const cost = qty * Number(item.unit_buying_price);
      curr.qty += qty;
      curr.revenue += rev;
      curr.cogs += cost;
      curr.profit += rev - cost;
      agg.set(item.product_id, curr);
    }
    return Array.from(agg.values())
      .sort((a, b) => b.profit - a.profit)
      .slice(0, 8);
  }, [orderItems]);

  const highestWastageFruits = useMemo(() => {
    const agg = new Map<
      string,
      { productId: string; qtySpoiled: number; costLoss: number; incidents: number }
    >();
    for (const w of wastageLogs) {
      const curr = agg.get(w.product_id) ?? {
        productId: w.product_id,
        qtySpoiled: 0,
        costLoss: 0,
        incidents: 0,
      };
      curr.qtySpoiled += Number(w.qty_spoiled);
      curr.costLoss += Number(w.cost_loss);
      curr.incidents += 1;
      agg.set(w.product_id, curr);
    }
    return Array.from(agg.values())
      .sort((a, b) => b.costLoss - a.costLoss)
      .slice(0, 8);
  }, [wastageLogs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Profit &amp; Spoilage Reports</h2>
          <p className="text-sm text-slate-500">
            True net profit calculated from FEFO batch buying prices, rider delivery costs, and
            logged spoilage.
          </p>
        </div>

        {/* Date-Range Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {(['today', 'week', 'month'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => applyPreset(p)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold capitalize transition ${
                preset === p
                  ? 'bg-emerald-700 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {p === 'today' ? 'Today' : p === 'week' ? 'This Week' : 'This Month'}
            </button>
          ))}

          <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-2.5 py-1.5">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setPreset('custom');
                setStartDate(e.target.value);
              }}
              className="text-xs text-slate-700 focus:outline-none"
            />
            <span className="text-xs text-slate-400">–</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setPreset('custom');
                setEndDate(e.target.value);
              }}
              className="text-xs text-slate-700 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Calculating FEFO profit &amp; spoilage report...
        </div>
      ) : (
        <>
          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <KpiCard
              title="Gross Revenue"
              value={formatKes(metrics.grossRevenue)}
              sub={`${metrics.orderCount} settled orders`}
              tone="slate"
            />
            <KpiCard
              title="FEFO Batch COGS"
              value={formatKes(metrics.totalCogs)}
              sub="Actual batch buying cost"
              tone="slate"
            />
            <KpiCard
              title="Rider Delivery Costs"
              value={formatKes(metrics.totalDeliveryCost)}
              sub={`Fees collected: ${formatKes(metrics.deliveryFeesCollected)}`}
              tone="slate"
            />
            <KpiCard
              title="Spoilage / Wastage"
              value={formatKes(metrics.wastageLoss)}
              sub={`${wastageLogs.length} wastage logs`}
              tone="rose"
            />
            <KpiCard
              title="True Net Profit"
              value={formatKes(metrics.trueNetProfit)}
              sub={`Net margin: ${metrics.marginPct.toFixed(1)}%`}
              tone={metrics.trueNetProfit >= 0 ? 'emerald' : 'rose'}
            />
          </div>

          {/* Zone & Payment Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center gap-2 font-bold text-slate-900 mb-4">
                <MapPin className="w-4 h-4 text-emerald-700" />
                Breakdown by Delivery Zone
              </div>
              <div className="space-y-3">
                {zoneBreakdown.map((z) => {
                  const pct =
                    metrics.grossRevenue > 0 ? (z.revenue / metrics.grossRevenue) * 100 : 0;
                  return (
                    <div key={z.zone} className="space-y-1">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-semibold text-slate-800">
                          {z.zone}{' '}
                          <span className="text-xs text-slate-400">({z.orders} orders)</span>
                        </span>
                        <span className="font-bold text-slate-900">
                          {formatKes(z.revenue)}{' '}
                          <span className="text-xs font-semibold text-emerald-700">
                            (Profit {formatKes(z.profit)})
                          </span>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 rounded-full"
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center gap-2 font-bold text-slate-900 mb-4">
                <CreditCard className="w-4 h-4 text-emerald-700" />
                Breakdown by Payment Method
              </div>
              <div className="space-y-3">
                {paymentBreakdown.map((p) => {
                  const pct =
                    metrics.grossRevenue > 0 ? (p.revenue / metrics.grossRevenue) * 100 : 0;
                  return (
                    <div key={p.method} className="space-y-1">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-semibold text-slate-800">
                          {p.label}{' '}
                          <span className="text-xs text-slate-400">({p.orders} orders)</span>
                        </span>
                        <span className="font-bold text-slate-900">{formatKes(p.revenue)}</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-slate-800 rounded-full"
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Top Performers vs Highest Wastage */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2 font-bold text-slate-900">
                <TrendingUp className="w-4 h-4 text-emerald-700" />
                Top-Performing Fruits (Gross Margin)
              </div>
              {topFruits.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  No settled fruit sales in this date range.
                </div>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5">Fruit</th>
                      <th className="px-4 py-2.5">Qty Sold</th>
                      <th className="px-4 py-2.5">Sales</th>
                      <th className="px-4 py-2.5 text-right">Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {topFruits.map((row) => {
                      const prod = productMap.get(row.productId);
                      return (
                        <tr key={row.productId}>
                          <td className="px-4 py-2.5 font-semibold text-slate-900">
                            {prod?.name ?? 'Fruit'}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {row.qty.toFixed(2)} {prod?.unit_type}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">
                            {formatKes(row.revenue)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-emerald-700">
                            {formatKes(row.profit)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-rose-200 shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-rose-200 bg-rose-50/50 flex items-center gap-2 font-bold text-rose-900">
                <TrendingDown className="w-4 h-4 text-rose-600" />
                Highest-Wastage Fruits (Order Less / Smaller Batches)
              </div>
              {highestWastageFruits.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  Zero spoilage logged in this date range.
                </div>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5">Fruit</th>
                      <th className="px-4 py-2.5">Qty Spoiled</th>
                      <th className="px-4 py-2.5">Logs</th>
                      <th className="px-4 py-2.5 text-right">Cost Loss</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {highestWastageFruits.map((row) => {
                      const prod = productMap.get(row.productId);
                      return (
                        <tr key={row.productId}>
                          <td className="px-4 py-2.5 font-semibold text-slate-900">
                            {prod?.name ?? 'Fruit'}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {row.qtySpoiled.toFixed(2)} {prod?.unit_type}
                          </td>
                          <td className="px-4 py-2.5 text-slate-500">{row.incidents}</td>
                          <td className="px-4 py-2.5 text-right font-bold text-rose-700">
                            {formatKes(row.costLoss)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Formula Reference Banner */}
          <div className="p-4 rounded-2xl bg-white border border-slate-200 text-xs text-slate-600 flex items-center gap-2.5">
            {metrics.trueNetProfit >= 0 ? (
              <BarChart3 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertOctagon className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>
              <strong>Accounting Formula:</strong> True Net Profit ({formatKes(metrics.trueNetProfit)}
              ) = Gross Revenue ({formatKes(metrics.grossRevenue)}) − FEFO Batch COGS (
              {formatKes(metrics.totalCogs)}) − Rider Delivery Costs (
              {formatKes(metrics.totalDeliveryCost)}) − Logged Wastage Loss (
              {formatKes(metrics.wastageLoss)}).
            </span>
          </div>
        </>
      )}
    </div>
  );
}

function KpiCard({
  title,
  value,
  sub,
  tone,
}: {
  title: string;
  value: string;
  sub: string;
  tone: 'slate' | 'emerald' | 'rose';
}) {
  const styles =
    tone === 'emerald'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
      : tone === 'rose'
        ? 'bg-rose-50 border-rose-200 text-rose-900'
        : 'bg-white border-slate-200 text-slate-900';

  return (
    <div className={`rounded-2xl border p-4 shadow-sm ${styles}`}>
      <p className="text-xs font-semibold opacity-75">{title}</p>
      <p className="text-xl font-extrabold mt-1">{value}</p>
      <p className="text-[11px] opacity-70 mt-1">{sub}</p>
    </div>
  );
}
