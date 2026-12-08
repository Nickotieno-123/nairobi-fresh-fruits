import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, PackagePlus, PhoneCall, X } from 'lucide-react';
import { formatKes, type LowStockAlert } from '@nairobi-fruits/shared';
import { supabase } from '../lib/supabase';

interface LowStockPageProps {
  onGoToRestock: (productId: string) => void;
}

export function LowStockPage({ onGoToRestock }: LowStockPageProps) {
  const [alerts, setAlerts] = useState<LowStockAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Reorder modal
  const [reorderItem, setReorderItem] = useState<LowStockAlert | null>(null);
  const [reorderQty, setReorderQty] = useState('20');
  const [reorderMsg, setReorderMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [loggedMsg, setLoggedMsg] = useState<string | null>(null);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase.from('v_low_stock_alerts').select('*');
    if (err) setError(err.message);
    setAlerts((data ?? []) as LowStockAlert[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  const openReorderModal = (alert: LowStockAlert) => {
    const suggested = Math.max(10, Math.ceil(Number(alert.low_stock_threshold) * 2));
    setReorderItem(alert);
    setReorderQty(String(suggested));
    setReorderMsg(
      `Habari ${alert.supplier_name}, Nairobi Fresh Fruits would like to order ${suggested} ${alert.unit_type} of ${alert.product_name} for delivery tomorrow morning. Please confirm availability & price.`,
    );
    setCopied(false);
    setLoggedMsg(null);
  };

  const handleQtyChange = (val: string) => {
    setReorderQty(val);
    if (reorderItem) {
      setReorderMsg(
        `Habari ${reorderItem.supplier_name}, Nairobi Fresh Fruits would like to order ${val || '0'} ${reorderItem.unit_type} of ${reorderItem.product_name} for delivery tomorrow morning. Please confirm availability & price.`,
      );
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(reorderMsg);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleLogReorder = async () => {
    if (!reorderItem) return;
    setError(null);
    const { data, error: fnErr } = await supabase.functions.invoke('send-sms', {
      body: {
        action: 'single',
        phone: reorderItem.supplier_phone,
        message: reorderMsg,
        purpose: 'supplier_reorder',
      },
    });
    if (fnErr || data?.error) {
      setError(fnErr?.message ?? data?.error ?? 'Failed to send reorder SMS');
    } else {
      setLoggedMsg(
        `Reorder SMS (${data.mode}) sent to ${reorderItem.supplier_name} (${reorderItem.supplier_phone}).`,
      );
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Low-Stock Reorder Alerts</h2>
        <p className="text-sm text-slate-500">
          Triggered whenever healthy (non-expired) stock drops at or below the threshold.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Checking stock levels...
        </div>
      ) : alerts.length === 0 ? (
        <div className="bg-white rounded-2xl border border-emerald-200 p-8 text-center text-sm text-emerald-800">
          All active fruits currently have healthy stock above their reorder thresholds.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {alerts.map((a) => (
            <div
              key={a.product_id}
              className="bg-white rounded-2xl border border-rose-200 p-5 shadow-sm flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 text-xs font-bold mb-2">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Low Healthy Stock
                    </span>
                    <h3 className="text-lg font-bold text-slate-900">{a.product_name}</h3>
                    <p className="text-xs text-slate-500">
                      {a.category} • {formatKes(Number(a.current_selling_price))}/{a.unit_type}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-extrabold text-rose-600">
                      {a.total_stock_qty} {a.unit_type}
                    </div>
                    <div className="text-xs text-slate-500">
                      Min threshold: {a.low_stock_threshold}
                    </div>
                  </div>
                </div>

                <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                  <div className="font-bold text-slate-800">Supplier: {a.supplier_name}</div>
                  <div className="font-mono text-emerald-700 mt-0.5">{a.supplier_phone}</div>
                  <div className="text-slate-500 mt-0.5">{a.produce_specialty}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openReorderModal(a)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  Order More From Supplier
                </button>
                <button
                  type="button"
                  onClick={() => onGoToRestock(a.product_id)}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50"
                >
                  <PackagePlus className="w-3.5 h-3.5" />
                  Log Restock
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Reorder Modal */}
      {reorderItem && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                Reorder {reorderItem.product_name}
              </h3>
              <button
                type="button"
                onClick={() => setReorderItem(null)}
                className="p-1 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm">
              <div className="font-bold text-emerald-950">{reorderItem.supplier_name}</div>
              <a
                href={`tel:${reorderItem.supplier_phone}`}
                className="font-mono text-emerald-700 underline text-xs"
              >
                {reorderItem.supplier_phone} (Tap to Call)
              </a>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reorder Quantity ({reorderItem.unit_type})
              </label>
              <input
                type="number"
                step="0.5"
                min="1"
                value={reorderQty}
                onChange={(e) => handleQtyChange(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Pre-filled Supplier Message
              </label>
              <textarea
                rows={4}
                value={reorderMsg}
                onChange={(e) => setReorderMsg(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            {loggedMsg && (
              <div className="p-2.5 rounded-xl bg-emerald-50 text-xs text-emerald-800">
                {loggedMsg}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied!' : 'Copy Message'}
              </button>
              <button
                type="button"
                onClick={handleLogReorder}
                className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
              >
                Queue Reorder SMS Log
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
