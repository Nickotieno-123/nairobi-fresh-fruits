import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Plus, Search, Store, Apple, X } from 'lucide-react';
import {
  formatKes,
  type Product,
  type Supplier,
  type UnitType,
} from '@nairobi-fruits/shared';
import { supabase } from '../lib/supabase';

const UNIT_TYPES: UnitType[] = ['kg', '500g', 'bunch', 'piece', 'punnet'];

interface CatalogPageProps {
  onDataChanged: () => void;
}

export function CatalogPage({ onDataChanged }: CatalogPageProps) {
  const [subTab, setSubTab] = useState<'products' | 'suppliers'>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Product modal state
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);

  // Supplier modal state
  const [editingSupplier, setEditingSupplier] = useState<Partial<Supplier> | null>(null);
  const [savingSupplier, setSavingSupplier] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [prodRes, supRes] = await Promise.all([
      supabase.from('products').select('*').order('name'),
      supabase.from('suppliers').select('*').order('name'),
    ]);

    if (prodRes.error) setError(prodRes.error.message);
    if (supRes.error) setError(supRes.error.message);

    setProducts((prodRes.data ?? []) as Product[]);
    setSuppliers((supRes.data ?? []) as Supplier[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const supplierMap = new Map(suppliers.map((s) => [s.id, s]));

  const filteredProducts = products.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.category.toLowerCase().includes(search.toLowerCase()),
  );

  const filteredSuppliers = suppliers.filter(
    (s) =>
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.produce_specialty.toLowerCase().includes(search.toLowerCase()),
  );

  const openNewProduct = () => {
    setEditingProduct({
      name: '',
      category: 'Tropical',
      unit_type: 'kg',
      default_shelf_life_days: 5,
      current_selling_price: 150,
      low_stock_threshold: 5,
      supplier_id: suppliers[0]?.id ?? '',
      image_url: '',
      is_active: true,
    });
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setSavingProduct(true);
    setError(null);

    try {
      const payload = {
        name: editingProduct.name?.trim(),
        category: editingProduct.category?.trim(),
        unit_type: editingProduct.unit_type ?? 'kg',
        default_shelf_life_days: Number(editingProduct.default_shelf_life_days ?? 5),
        current_selling_price: Number(editingProduct.current_selling_price ?? 0),
        low_stock_threshold: Number(editingProduct.low_stock_threshold ?? 5),
        supplier_id: editingProduct.supplier_id,
        image_url: editingProduct.image_url?.trim() || null,
        is_active: Boolean(editingProduct.is_active ?? true),
      };

      if (editingProduct.id) {
        const { error: err } = await supabase
          .from('products')
          .update(payload)
          .eq('id', editingProduct.id);
        if (err) throw err;
      } else {
        const { error: err } = await supabase.from('products').insert(payload);
        if (err) throw err;
      }

      setEditingProduct(null);
      await loadData();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSupplier) return;
    setSavingSupplier(true);
    setError(null);

    try {
      const payload = {
        name: editingSupplier.name?.trim(),
        phone: editingSupplier.phone?.trim(),
        produce_specialty: editingSupplier.produce_specialty?.trim(),
        notes: editingSupplier.notes?.trim() || null,
      };

      if (editingSupplier.id) {
        const { error: err } = await supabase
          .from('suppliers')
          .update(payload)
          .eq('id', editingSupplier.id);
        if (err) throw err;
      } else {
        const { error: err } = await supabase.from('suppliers').insert(payload);
        if (err) throw err;
      }

      setEditingSupplier(null);
      await loadData();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save supplier');
    } finally {
      setSavingSupplier(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Fruits &amp; Suppliers</h2>
          <p className="text-sm text-slate-500">
            Manage store SKUs, selling prices, shelf-life defaults, and farm suppliers.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              subTab === 'products'
                ? openNewProduct()
                : setEditingSupplier({ name: '', phone: '+2547', produce_specialty: '', notes: '' })
            }
            disabled={subTab === 'products' && suppliers.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            {subTab === 'products' ? 'Add Fruit SKU' : 'Add Supplier'}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setSubTab('products')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition ${
              subTab === 'products' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Apple className="w-4 h-4" />
            Fruits ({products.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('suppliers')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition ${
              subTab === 'suppliers' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Store className="w-4 h-4" />
            Suppliers ({suppliers.length})
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={subTab === 'products' ? 'Search fruits...' : 'Search suppliers...'}
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading catalog...
        </div>
      ) : subTab === 'products' ? (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Fruit</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Unit / Shelf Life</th>
                  <th className="px-4 py-3">Selling Price</th>
                  <th className="px-4 py-3">Healthy Stock</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((p) => {
                  const low = Number(p.total_stock_qty) <= Number(p.low_stock_threshold);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{p.name}</div>
                        <div className="text-xs text-slate-500">{p.category}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {supplierMap.get(p.supplier_id)?.name ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <span className="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded">
                          {p.unit_type}
                        </span>{' '}
                        • {p.default_shelf_life_days}d
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {formatKes(Number(p.current_selling_price))}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`font-semibold ${low ? 'text-rose-600' : 'text-emerald-700'}`}
                        >
                          {p.total_stock_qty} {p.unit_type}
                        </span>
                        <div className="text-[11px] text-slate-400">
                          Min: {p.low_stock_threshold}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            p.is_active
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {p.is_active ? 'Active' : 'Hidden'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setEditingProduct(p)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredSuppliers.map((s) => (
            <div
              key={s.id}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-bold text-slate-900">{s.name}</h3>
                  <button
                    type="button"
                    onClick={() => setEditingSupplier(s)}
                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-800"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-sm font-mono text-emerald-700 mt-1">{s.phone}</p>
                <p className="text-xs font-semibold text-slate-600 mt-2">{s.produce_specialty}</p>
                {s.notes && <p className="text-xs text-slate-500 mt-2">{s.notes}</p>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Product Modal */}
      {editingProduct && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-900">
                {editingProduct.id ? 'Edit Fruit SKU' : 'Add Fruit SKU'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="p-1 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Fruit Name</label>
                <input
                  required
                  value={editingProduct.name ?? ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                  <input
                    required
                    value={editingProduct.category ?? ''}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, category: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unit Type
                  </label>
                  <select
                    value={editingProduct.unit_type ?? 'kg'}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        unit_type: e.target.value as UnitType,
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {UNIT_TYPES.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Primary Supplier
                </label>
                <select
                  required
                  value={editingProduct.supplier_id ?? ''}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, supplier_id: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Selling Price (KES)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={editingProduct.current_selling_price ?? 0}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        current_selling_price: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Shelf Life (Days)
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={editingProduct.default_shelf_life_days ?? 5}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        default_shelf_life_days: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Low-Stock Min
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={editingProduct.low_stock_threshold ?? 5}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        low_stock_threshold: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Image URL (Optional)
                </label>
                <input
                  value={editingProduct.image_url ?? ''}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, image_url: e.target.value })
                  }
                  placeholder="https://..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={editingProduct.is_active ?? true}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, is_active: e.target.checked })
                  }
                  className="rounded border-slate-300 text-emerald-700"
                />
                Visible in Customer Mobile Store
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-50"
                >
                  {savingProduct ? 'Saving...' : 'Save Fruit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Supplier Modal */}
      {editingSupplier && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-900">
                {editingSupplier.id ? 'Edit Supplier' : 'Add Supplier'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingSupplier(null)}
                className="p-1 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSupplier} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Supplier / Farm Name
                </label>
                <input
                  required
                  value={editingSupplier.name ?? ''}
                  onChange={(e) =>
                    setEditingSupplier({ ...editingSupplier, name: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Phone Number
                </label>
                <input
                  required
                  value={editingSupplier.phone ?? ''}
                  onChange={(e) =>
                    setEditingSupplier({ ...editingSupplier, phone: e.target.value })
                  }
                  placeholder="+254712345678"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Produce Specialty
                </label>
                <input
                  required
                  value={editingSupplier.produce_specialty ?? ''}
                  onChange={(e) =>
                    setEditingSupplier({ ...editingSupplier, produce_specialty: e.target.value })
                  }
                  placeholder="Mangoes, Avocados, Strawberries"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={editingSupplier.notes ?? ''}
                  onChange={(e) =>
                    setEditingSupplier({ ...editingSupplier, notes: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingSupplier(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSupplier}
                  className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-50"
                >
                  {savingSupplier ? 'Saving...' : 'Save Supplier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
