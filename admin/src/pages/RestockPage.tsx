import React, { useCallback, useEffect, useState } from 'react';
import { PackagePlus, CheckCircle2 } from 'lucide-react';
import {
  formatKes,
  type BatchStatus,
  type InventoryBatch,
  type Product,
  type Purchase,
  type Supplier,
} from '@nairobi-fruits/shared';
import { supabase } from '../lib/supabase';

interface RestockPageProps {
  preselectedProductId?: string | null;
  onDataChanged: () => void;
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

const BATCH_BADGE: Record<BatchStatus, string> = {
  active: 'bg-emerald-100 text-emerald-800',
  expiring_soon: 'bg-amber-100 text-amber-800',
  expired: 'bg-rose-100 text-rose-800',
  depleted: 'bg-slate-200 text-slate-600',
};

export function RestockPage({ preselectedProductId, onDataChanged }: RestockPageProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [batches, setBatches] = useState<InventoryBatch[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [batchFilter, setBatchFilter] = useState<'all' | BatchStatus>('all');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Restock form state
  const [productId, setProductId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [qtyAdded, setQtyAdded] = useState('10');
  const [unitBuyingPrice, setUnitBuyingPrice] = useState('');
  const [newSellingPrice, setNewSellingPrice] = useState('');
  const [expiryDate, setExpiryDate] = useState(addDaysIso(5));

  const loadData = useCallback(async () => {
    setLoading(true);
    const [prodRes, supRes, batchRes, purRes] = await Promise.all([
      supabase.from('products').select('*').order('name'),
      supabase.from('suppliers').select('*').order('name'),
      supabase
        .from('inventory_batches')
        .select('*')
        .order('expiry_date', { ascending: true }),
      supabase
        .from('purchases')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(15),
    ]);

    const prods = (prodRes.data ?? []) as Product[];
    setProducts(prods);
    setSuppliers((supRes.data ?? []) as Supplier[]);
    setBatches((batchRes.data ?? []) as InventoryBatch[]);
    setPurchases((purRes.data ?? []) as Purchase[]);

    const initialId = preselectedProductId || prods[0]?.id || '';
    if (initialId) {
      const p = prods.find((item) => item.id === initialId);
      if (p) {
        setProductId((curr) => curr || p.id);
        setSupplierId((curr) => curr || p.supplier_id);
        setNewSellingPrice((curr) => curr || String(p.current_selling_price));
        setExpiryDate(addDaysIso(p.default_shelf_life_days));
      }
    }
    setLoading(false);
  }, [preselectedProductId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (preselectedProductId && products.length > 0) {
      const p = products.find((x) => x.id === preselectedProductId);
      if (p) {
        setProductId(p.id);
        setSupplierId(p.supplier_id);
        setNewSellingPrice(String(p.current_selling_price));
        setExpiryDate(addDaysIso(p.default_shelf_life_days));
      }
    }
  }, [preselectedProductId, products]);

  const handleProductChange = (nextId: string) => {
    setProductId(nextId);
    const p = products.find((x) => x.id === nextId);
    if (p) {
      setSupplierId(p.supplier_id);
      setNewSellingPrice(String(p.current_selling_price));
      setExpiryDate(addDaysIso(p.default_shelf_life_days));
    }
  };

  const productMap = new Map(products.map((p) => [p.id, p]));
  const supplierMap = new Map(suppliers.map((s) => [s.id, s]));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSubmitting(true);

    try {
      const qty = Number(qtyAdded);
      const buying = Number(unitBuyingPrice);
      if (qty <= 0 || buying < 0) {
        throw new Error('Enter valid positive quantity and buying price.');
      }

      const { error: purErr } = await supabase.from('purchases').insert({
        supplier_id: supplierId,
        product_id: productId,
        qty_added: qty,
        unit_buying_price: buying,
        expiry_date: expiryDate,
      });
      if (purErr) throw purErr;

      const selectedProduct = productMap.get(productId);
      if (
        selectedProduct &&
        newSellingPrice &&
        Number(newSellingPrice) !== Number(selectedProduct.current_selling_price)
      ) {
        const { error: priceErr } = await supabase
          .from('products')
          .update({ current_selling_price: Number(newSellingPrice) })
          .eq('id', productId);
        if (priceErr) throw priceErr;
      }

      setMessage(
        `Logged restock of ${qty} ${selectedProduct?.unit_type ?? ''} for ${selectedProduct?.name}. FEFO batch created and product stock synced automatically.`,
      );
      setUnitBuyingPrice('');
      await loadData();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restock failed');
    } finally {
      setSubmitting(false);
    }
  };

  const visibleBatches = batches.filter(
    (b) => batchFilter === 'all' || b.status === batchFilter,
  );

  const selectedProd = productMap.get(productId);
  const estimatedTotalCost = Number(qtyAdded || 0) * Number(unitBuyingPrice || 0);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Supplier Restock &amp; FEFO Batches</h2>
        <p className="text-sm text-slate-500">
          Logging a purchase automatically creates an expiry-tracked batch and updates store stock.
        </p>
      </div>

      {/* Restock Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4"
      >
        <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
          <PackagePlus className="w-4 h-4" />
          Log New Supplier Bulk Delivery
        </div>

        {message && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{message}</span>
          </div>
        )}
        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Fruit SKU</label>
            <select
              required
              value={productId}
              onChange={(e) => handleProductChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.unit_type}) — Stock: {p.total_stock_qty}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier</label>
            <select
              required
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
            >
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Batch Expiry Date (Shelf Life: {selectedProd?.default_shelf_life_days ?? 5}d)
            </label>
            <input
              type="date"
              required
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Qty Added ({selectedProd?.unit_type ?? 'unit'}, decimals OK)
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={qtyAdded}
              onChange={(e) => setQtyAdded(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Unit Buying Price (KES)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              placeholder="e.g. 135.00"
              value={unitBuyingPrice}
              onChange={(e) => setUnitBuyingPrice(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Update Selling Price (KES)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={newSellingPrice}
              onChange={(e) => setNewSellingPrice(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="text-sm text-slate-600">
            Estimated Batch Cost:{' '}
            <span className="font-bold text-slate-900">{formatKes(estimatedTotalCost)}</span>
          </div>
          <button
            type="submit"
            disabled={submitting || !productId}
            className="px-5 py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-50"
          >
            {submitting ? 'Creating Batch...' : 'Log Restock & Create Batch'}
          </button>
        </div>
      </form>

      {/* Active FEFO Batches */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-bold text-slate-900">
            Inventory Batches (Ordered by Earliest Expiry — FEFO)
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'active', 'expiring_soon', 'expired', 'depleted'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setBatchFilter(status)}
                className={`px-3 py-1 rounded-full text-xs font-semibold capitalize ${
                  batchFilter === status
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {status.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading batches...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Batch Code</th>
                  <th className="px-4 py-3">Fruit</th>
                  <th className="px-4 py-3">Remaining / Initial</th>
                  <th className="px-4 py-3">Buying Price</th>
                  <th className="px-4 py-3">Received</th>
                  <th className="px-4 py-3">Expiry Date</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleBatches.map((b) => {
                  const prod = productMap.get(b.product_id);
                  return (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{b.batch_code}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {prod?.name ?? 'Unknown'}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-bold text-slate-900">{b.qty_remaining}</span>{' '}
                        <span className="text-slate-400">
                          / {b.qty_initial} {prod?.unit_type}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {formatKes(Number(b.unit_buying_price))}
                      </td>
                      <td className="px-4 py-3 text-slate-500">{b.received_date}</td>
                      <td className="px-4 py-3 font-medium text-slate-800">{b.expiry_date}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${BATCH_BADGE[b.status]}`}
                        >
                          {b.status.replace('_', ' ')}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent Purchases Ledger */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="font-bold text-slate-900">Recent Supplier Purchases</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Supplier</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Qty</th>
                <th className="px-4 py-3">Unit Cost</th>
                <th className="px-4 py-3">Total Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchases.map((pur) => {
                const prod = productMap.get(pur.product_id);
                const sup = supplierMap.get(pur.supplier_id);
                return (
                  <tr key={pur.id}>
                    <td className="px-4 py-3 text-slate-500">
                      {new Date(pur.created_at).toLocaleDateString('en-KE')}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{sup?.name ?? '—'}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {prod?.name ?? '—'}
                    </td>
                    <td className="px-4 py-3">
                      {pur.qty_added} {prod?.unit_type}
                    </td>
                    <td className="px-4 py-3">{formatKes(Number(pur.unit_buying_price))}</td>
                    <td className="px-4 py-3 font-bold text-slate-900">
                      {formatKes(Number(pur.total_cost))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
