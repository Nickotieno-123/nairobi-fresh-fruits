import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Megaphone, RefreshCw, Tag, Trash2, X } from 'lucide-react';
import {
  formatKes,
  type ExpiringBatch48h,
  type InventoryBatch,
  type Product,
  type WastageLog,
  type WastageReason,
} from '@nairobi-fruits/shared';
import { supabase } from '../lib/supabase';
import type { SmsDraft } from './SmsCenterPage';

interface ExpiryWastagePageProps {
  onDataChanged: () => void;
  onSendClearanceSms?: (draft: SmsDraft) => void;
}

export function ExpiryWastagePage({ onDataChanged, onSendClearanceSms }: ExpiryWastagePageProps) {
  const [expiring, setExpiring] = useState<ExpiringBatch48h[]>([]);
  const [allBatches, setAllBatches] = useState<InventoryBatch[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [wastageLogs, setWastageLogs] = useState<WastageLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Quick discount modal state
  const [discountTarget, setDiscountTarget] = useState<ExpiringBatch48h | null>(null);
  const [discountedPrice, setDiscountedPrice] = useState('');
  const [clearanceNote, setClearanceNote] = useState('');
  const [savingDiscount, setSavingDiscount] = useState(false);

  // Wastage log modal state
  const [wastageBatchId, setWastageBatchId] = useState<string | null>(null);
  const [qtySpoiled, setQtySpoiled] = useState('');
  const [reason, setReason] = useState<WastageReason>('expired');
  const [notes, setNotes] = useState('');
  const [savingWastage, setSavingWastage] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [expRes, batchRes, prodRes, wasteRes] = await Promise.all([
      supabase.from('v_expiring_batches_48h').select('*'),
      supabase
        .from('inventory_batches')
        .select('*')
        .gt('qty_remaining', 0)
        .order('expiry_date', { ascending: true }),
      supabase.from('products').select('*').order('name'),
      supabase.from('wastage_logs').select('*').order('logged_at', { ascending: false }).limit(20),
    ]);

    if (expRes.error) setError(expRes.error.message);
    setExpiring((expRes.data ?? []) as ExpiringBatch48h[]);
    setAllBatches((batchRes.data ?? []) as InventoryBatch[]);
    setProducts((prodRes.data ?? []) as Product[]);
    setWastageLogs((wasteRes.data ?? []) as WastageLog[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const productMap = new Map(products.map((p) => [p.id, p]));
  const batchMap = new Map(allBatches.map((b) => [b.id, b]));

  const handleScanExpiry = async () => {
    setScanning(true);
    setError(null);
    setBanner(null);
    try {
      const { data, error: fnErr } = await supabase.functions.invoke('check-expiring-batches');
      if (fnErr || data?.error) {
        throw new Error(fnErr?.message ?? data?.error ?? 'Expiry scan failed');
      }
      setBanner(
        `Expiry scan complete: ${data.expiring_soon_count} batch(es) flagged expiring soon, ${data.newly_expired_count} newly expired.`,
      );
      await loadData();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setScanning(false);
    }
  };

  const openDiscountModal = (batch: ExpiringBatch48h) => {
    const suggested = Math.max(10, Math.round(Number(batch.current_selling_price) * 0.75));
    setDiscountTarget(batch);
    setDiscountedPrice(String(suggested));
    setClearanceNote(
      `FLASH DEAL! Fresh ${batch.product_name} now ${formatKes(suggested)}/${batch.unit_type} (was ${formatKes(Number(batch.current_selling_price))}). Order in Kileleshwa, Kilimani & Lavington today!`,
    );
  };

  const buildClearanceDraft = (batch: ExpiringBatch48h, priceKes: number): SmsDraft => ({
    purpose: 'clearance_promo',
    zone: 'all',
    message: `FLASH DEAL! Fresh ${batch.product_name} now ${formatKes(priceKes)}/${batch.unit_type} (was ${formatKes(Number(batch.current_selling_price))}). Only ${batch.qty_remaining} ${batch.unit_type} left! Order in Kileleshwa, Kilimani & Lavington today.`,
  });

  const handleSaveDiscount = async (e: React.FormEvent, launchSms = false) => {
    e.preventDefault();
    if (!discountTarget) return;
    setSavingDiscount(true);
    setError(null);

    try {
      const price = Number(discountedPrice);
      if (price <= 0) throw new Error('Discounted price must be greater than 0');

      const { error: updErr } = await supabase
        .from('products')
        .update({ current_selling_price: price })
        .eq('id', discountTarget.product_id);
      if (updErr) throw updErr;

      const targetBatch = discountTarget;
      const smsMessage = clearanceNote.trim() || buildClearanceDraft(targetBatch, price).message;

      setBanner(
        `Updated ${targetBatch.product_name} selling price to ${formatKes(price)}/${targetBatch.unit_type}.`,
      );
      setDiscountTarget(null);
      await loadData();
      onDataChanged();

      if (launchSms && onSendClearanceSms) {
        onSendClearanceSms({
          purpose: 'clearance_promo',
          zone: 'all',
          message: smsMessage,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update discount price');
    } finally {
      setSavingDiscount(false);
    }
  };

  const openWastageModal = (batchId: string, defaultQty?: number) => {
    setWastageBatchId(batchId);
    setQtySpoiled(defaultQty ? String(defaultQty) : '');
    setReason('expired');
    setNotes('');
  };

  const selectedWastageBatch = wastageBatchId ? batchMap.get(wastageBatchId) : undefined;
  const selectedWastageProduct = selectedWastageBatch
    ? productMap.get(selectedWastageBatch.product_id)
    : undefined;

  const handleLogWastage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWastageBatch) return;
    setSavingWastage(true);
    setError(null);

    try {
      const qty = Number(qtySpoiled);
      if (qty <= 0 || qty > Number(selectedWastageBatch.qty_remaining)) {
        throw new Error(
          `Spoiled quantity must be between 0.01 and ${selectedWastageBatch.qty_remaining}.`,
        );
      }

      const { error: insErr } = await supabase.from('wastage_logs').insert({
        product_id: selectedWastageBatch.product_id,
        batch_id: selectedWastageBatch.id,
        qty_spoiled: qty,
        reason,
        notes: notes.trim() || null,
      });
      if (insErr) throw insErr;

      setBanner(
        `Logged ${qty} ${selectedWastageProduct?.unit_type ?? ''} wastage for ${selectedWastageProduct?.name}. Cost loss and remaining stock updated automatically.`,
      );
      setWastageBatchId(null);
      await loadData();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log wastage');
    } finally {
      setSavingWastage(false);
    }
  };

  const totalWastageLoss = wastageLogs.reduce((acc, w) => acc + Number(w.cost_loss), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">48-Hour Expiry &amp; Wastage Manager</h2>
          <p className="text-sm text-slate-500">
            Discount batches expiring within 48 hours or log spoiled produce to track true net profit.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleScanExpiry}
            disabled={scanning}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Scanning...' : 'Scan Batch Expiry'}
          </button>
          {allBatches.length > 0 && (
            <button
              type="button"
              onClick={() => openWastageModal(allBatches[0].id)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700"
            >
              <Trash2 className="w-4 h-4" />
              Log Wastage
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {banner}
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* 48-Hour Expiring Batches */}
      <div className="bg-white rounded-2xl border border-amber-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 bg-amber-50/70 border-b border-amber-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-amber-900 font-bold">
            <Clock className="w-5 h-5 text-amber-600" />
            <span>Batches Expiring Within 48 Hours ({expiring.length})</span>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Checking batches...</div>
        ) : expiring.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No active batches are expiring within 48 hours.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {expiring.map((b) => {
              const expired = b.days_until_expiry < 0;
              return (
                <div
                  key={b.batch_id}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 text-base">{b.product_name}</span>
                      <span className="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded text-slate-600">
                        {b.batch_code}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                          expired
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {expired
                          ? `Expired ${Math.abs(b.days_until_expiry)}d ago`
                          : b.days_until_expiry === 0
                            ? 'Expires TODAY'
                            : `Expires in ${b.days_until_expiry}d (${b.expiry_date})`}
                      </span>
                    </div>
                    <p className="text-sm text-slate-600 mt-1">
                      Remaining:{' '}
                      <span className="font-semibold text-slate-900">
                        {b.qty_remaining} {b.unit_type}
                      </span>{' '}
                      • Cost at Risk:{' '}
                      <span className="font-semibold text-rose-700">
                        {formatKes(Number(b.stock_value_at_cost))}
                      </span>{' '}
                      • Current Price:{' '}
                      <span className="font-semibold text-slate-900">
                        {formatKes(Number(b.current_selling_price))}/{b.unit_type}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {!expired && (
                      <>
                        <button
                          type="button"
                          onClick={() => openDiscountModal(b)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700"
                        >
                          <Tag className="w-3.5 h-3.5" />
                          Quick Discount Price
                        </button>
                        {onSendClearanceSms && (
                          <button
                            type="button"
                            onClick={() =>
                              onSendClearanceSms(
                                buildClearanceDraft(b, Number(b.current_selling_price)),
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
                          >
                            <Megaphone className="w-3.5 h-3.5" />
                            Send Clearance SMS
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => openWastageModal(b.batch_id, Number(b.qty_remaining))}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-300 text-rose-700 bg-rose-50 text-xs font-bold hover:bg-rose-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Log Wastage
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Wastage Logs History */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-bold text-slate-900">Recent Spoilage &amp; Wastage Logs</h3>
          <span className="text-sm font-bold text-rose-700">
            Recent Loss: {formatKes(totalWastageLoss)}
          </span>
        </div>
        {wastageLogs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No wastage logged yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Logged At</th>
                  <th className="px-4 py-3">Fruit</th>
                  <th className="px-4 py-3">Qty Spoiled</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Cost Loss</th>
                  <th className="px-4 py-3">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {wastageLogs.map((w) => {
                  const prod = productMap.get(w.product_id);
                  return (
                    <tr key={w.id}>
                      <td className="px-4 py-3 text-slate-500">
                        {new Date(w.logged_at).toLocaleString('en-KE')}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {prod?.name ?? '—'}
                      </td>
                      <td className="px-4 py-3">
                        {w.qty_spoiled} {prod?.unit_type}
                      </td>
                      <td className="px-4 py-3 capitalize font-medium text-slate-700">
                        {w.reason.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-3 font-bold text-rose-700">
                        {formatKes(Number(w.cost_loss))}
                      </td>
                      <td className="px-4 py-3 text-slate-500">{w.notes ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Quick Discount Modal */}
      {discountTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-900">
                Quick Clearance Discount — {discountTarget.product_name}
              </h3>
              <button
                type="button"
                onClick={() => setDiscountTarget(null)}
                className="p-1 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDiscount} className="space-y-4">
              <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl">
                Current Price: <strong>{formatKes(Number(discountTarget.current_selling_price))}</strong>{' '}
                • Batch Cost: <strong>{formatKes(Number(discountTarget.unit_buying_price))}</strong>
              </div>

              <div className="flex gap-2">
                {[0.8, 0.7, 0.6].map((factor) => {
                  const pct = Math.round((1 - factor) * 100);
                  const val = Math.round(Number(discountTarget.current_selling_price) * factor);
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setDiscountedPrice(String(val))}
                      className="flex-1 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-bold hover:bg-amber-100"
                    >
                      -{pct}% ({formatKes(val)})
                    </button>
                  );
                })}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  New Selling Price (KES / {discountTarget.unit_type})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={discountedPrice}
                  onChange={(e) => setDiscountedPrice(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
                  <Megaphone className="w-3.5 h-3.5 text-amber-600" />
                  Clearance SMS Message (Africa&apos;s Talking)
                </label>
                <textarea
                  rows={3}
                  value={clearanceNote}
                  onChange={(e) => setClearanceNote(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-700"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDiscountTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingDiscount}
                  className="px-4 py-2 rounded-xl bg-amber-600 text-white text-sm font-semibold hover:bg-amber-700"
                >
                  {savingDiscount ? 'Updating...' : 'Apply Discount Only'}
                </button>
                {onSendClearanceSms && (
                  <button
                    type="button"
                    disabled={savingDiscount}
                    onClick={(e) => handleSaveDiscount(e, true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800"
                  >
                    <Megaphone className="w-4 h-4" />
                    Apply &amp; Send Clearance SMS
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Wastage Modal */}
      {wastageBatchId && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-900">Log Spoiled Produce</h3>
              <button
                type="button"
                onClick={() => setWastageBatchId(null)}
                className="p-1 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleLogWastage} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Batch
                </label>
                <select
                  value={wastageBatchId}
                  onChange={(e) => setWastageBatchId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {allBatches.map((b) => {
                    const p = productMap.get(b.product_id);
                    return (
                      <option key={b.id} value={b.id}>
                        {p?.name} — {b.batch_code} ({b.qty_remaining} {p?.unit_type} left, exp{' '}
                        {b.expiry_date})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Qty Spoiled ({selectedWastageProduct?.unit_type ?? 'unit'})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={selectedWastageBatch?.qty_remaining}
                    required
                    value={qtySpoiled}
                    onChange={(e) => setQtySpoiled(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Reason</label>
                  <select
                    value={reason}
                    onChange={(e) => setReason(e.target.value as WastageReason)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="expired">Expired</option>
                    <option value="damaged">Damaged</option>
                    <option value="quality_reject">Quality Reject</option>
                  </select>
                </div>
              </div>

              {selectedWastageBatch && (
                <div className="p-3 rounded-xl bg-rose-50 text-xs text-rose-800">
                  Estimated Cost Loss:{' '}
                  <strong>
                    {formatKes(
                      Number(qtySpoiled || 0) * Number(selectedWastageBatch.unit_buying_price),
                    )}
                  </strong>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional inspection notes..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setWastageBatchId(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingWastage}
                  className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700"
                >
                  {savingWastage ? 'Logging...' : 'Confirm Wastage'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
