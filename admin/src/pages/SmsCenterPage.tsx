import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Megaphone, RefreshCw, Send, Sparkles } from 'lucide-react';
import {
  DELIVERY_ZONES,
  formatKes,
  type DeliveryZone,
  type ExpiringBatch48h,
  type Product,
  type SmsLog,
  type SmsPurpose,
} from '@nairobi-fruits/shared';
import { supabase } from '../lib/supabase';

export interface SmsDraft {
  purpose: 'new_stock_alert' | 'clearance_promo';
  message: string;
  zone?: 'all' | DeliveryZone;
}

interface SmsCenterPageProps {
  initialDraft?: SmsDraft | null;
  onClearDraft?: () => void;
}

const PURPOSE_BADGE: Record<SmsPurpose, string> = {
  new_stock_alert: 'bg-emerald-100 text-emerald-800',
  clearance_promo: 'bg-amber-100 text-amber-800',
  order_update: 'bg-blue-100 text-blue-800',
  supplier_reorder: 'bg-slate-200 text-slate-700',
};

export function SmsCenterPage({ initialDraft, onClearDraft }: SmsCenterPageProps) {
  const [purpose, setPurpose] = useState<'new_stock_alert' | 'clearance_promo'>(
    initialDraft?.purpose ?? 'new_stock_alert',
  );
  const [zone, setZone] = useState<'all' | DeliveryZone>(initialDraft?.zone ?? 'all');
  const [message, setMessage] = useState(initialDraft?.message ?? '');

  const [recipientCount, setRecipientCount] = useState<number>(0);
  const [products, setProducts] = useState<Product[]>([]);
  const [expiring, setExpiring] = useState<ExpiringBatch48h[]>([]);
  const [logs, setLogs] = useState<SmsLog[]>([]);
  const [logFilter, setLogFilter] = useState<'all' | SmsPurpose>('all');

  const [sending, setSending] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialDraft) {
      setPurpose(initialDraft.purpose);
      setMessage(initialDraft.message);
      if (initialDraft.zone) setZone(initialDraft.zone);
      onClearDraft?.();
    }
  }, [initialDraft, onClearDraft]);

  const loadContext = useCallback(async () => {
    setLoadingLogs(true);
    const [prodRes, expRes, logsRes] = await Promise.all([
      supabase.from('products').select('*').eq('is_active', true).gt('total_stock_qty', 0).order('name'),
      supabase.from('v_expiring_batches_48h').select('*'),
      supabase.from('sms_logs').select('*').order('created_at', { ascending: false }).limit(50),
    ]);

    setProducts((prodRes.data ?? []) as Product[]);
    setExpiring((expRes.data ?? []) as ExpiringBatch48h[]);
    setLogs((logsRes.data ?? []) as SmsLog[]);
    setLoadingLogs(false);
  }, []);

  const loadRecipientCount = useCallback(async () => {
    let query = supabase
      .from('users')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'customer')
      .eq('sms_opt_in', true)
      .eq('is_deleted', false);

    if (zone !== 'all') {
      query = query.eq('delivery_zone', zone);
    }

    const { count } = await query;
    setRecipientCount(count ?? 0);
  }, [zone]);

  useEffect(() => {
    loadContext();
  }, [loadContext]);

  useEffect(() => {
    loadRecipientCount();
  }, [loadRecipientCount]);

  const applyTemplate = (kind: 'new_stock' | 'clearance') => {
    if (kind === 'new_stock') {
      setPurpose('new_stock_alert');
      const featured = products
        .slice(0, 3)
        .map((p) => `${p.name} (${formatKes(Number(p.current_selling_price))}/${p.unit_type})`)
        .join(', ');
      setMessage(
        `FRESH HARVEST IN! ${featured || 'Ripe mangoes, avocados & berries'} just arrived at Nairobi Fresh Fruits. Same-day delivery across ${zone === 'all' ? 'Kileleshwa, Kilimani & Lavington' : zone}!`,
      );
    } else {
      setPurpose('clearance_promo');
      const top = expiring[0];
      setMessage(
        top
          ? `FLASH DEAL! Fresh ${top.product_name} now ${formatKes(Number(top.current_selling_price))}/${top.unit_type} while batch lasts (${top.qty_remaining} ${top.unit_type} left). Order today in Kileleshwa, Kilimani & Lavington!`
          : `48-HOUR CLEARANCE DEAL! Save up to 30% on selected ripe fruits today at Nairobi Fresh Fruits. Limited batch stock!`,
      );
    }
  };

  const handleSendCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    setSending(true);
    setError(null);
    setFeedback(null);

    try {
      const { data, error: fnErr } = await supabase.functions.invoke('send-sms', {
        body: {
          action: 'bulk_campaign',
          purpose,
          zone,
          message: message.trim(),
        },
      });
      if (fnErr || data?.error) {
        throw new Error(fnErr?.message ?? data?.error ?? 'Bulk SMS dispatch failed');
      }

      setFeedback(
        `Dispatched ${data.sentCount} SMS (${data.mode} mode) to opted-in customers in ${
          zone === 'all' ? 'all Nairobi zones' : zone
        }.`,
      );
      await loadContext();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SMS send failed');
    } finally {
      setSending(false);
    }
  };

  const visibleLogs = logs.filter((l) => logFilter === 'all' || l.purpose === logFilter);
  const smsSegments = Math.max(1, Math.ceil(message.length / 160));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Africa&apos;s Talking SMS Center</h2>
          <p className="text-sm text-slate-500">
            Send New Stock Alerts &amp; 48-Hour Expiring Flash Deals to Kileleshwa, Kilimani, and
            Lavington customers.
          </p>
        </div>

        <button
          type="button"
          onClick={loadContext}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh Logs
        </button>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Campaign Composer */}
      <form
        onSubmit={handleSendCampaign}
        className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Megaphone className="w-4 h-4 text-emerald-700" />
            Bulk SMS Campaign Composer
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => applyTemplate('new_stock')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 text-xs font-bold hover:bg-emerald-100"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Fill New Stock Template
            </button>
            <button
              type="button"
              onClick={() => applyTemplate('clearance')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 text-xs font-bold hover:bg-amber-100"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Fill 48h Clearance Template
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Campaign Purpose
            </label>
            <select
              value={purpose}
              onChange={(e) =>
                setPurpose(e.target.value as 'new_stock_alert' | 'clearance_promo')
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
            >
              <option value="new_stock_alert">New Stock Alert</option>
              <option value="clearance_promo">48-Hour Expiring Fruit Flash Deal</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Target Delivery Zone ({recipientCount} opted-in customers)
            </label>
            <select
              value={zone}
              onChange={(e) => setZone(e.target.value as 'all' | DeliveryZone)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
            >
              <option value="all">All Zones (Kileleshwa, Kilimani, Lavington)</option>
              {DELIVERY_ZONES.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-semibold text-slate-700">SMS Message</label>
            <span className="text-[11px] text-slate-500">
              {message.length} chars • {smsSegments} SMS segment{smsSegments > 1 ? 's' : ''}
            </span>
          </div>
          <textarea
            rows={4}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Write your fresh fruit alert or clearance deal..."
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <p className="text-xs text-slate-500">
            Sends via Africa&apos;s Talking to customers with <span className="font-mono">sms_opt_in = true</span>.
          </p>
          <button
            type="submit"
            disabled={sending || !message.trim()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-bold hover:bg-emerald-800 disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            {sending
              ? 'Dispatching SMS...'
              : `Send Bulk SMS (${recipientCount} recipient${recipientCount === 1 ? '' : 's'})`}
          </button>
        </div>
      </form>

      {/* SMS Logs History */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-bold text-slate-900">SMS Delivery History (`sms_logs`)</h3>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                'all',
                'new_stock_alert',
                'clearance_promo',
                'order_update',
                'supplier_reorder',
              ] as const
            ).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setLogFilter(p)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold capitalize ${
                  logFilter === p
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {p.replace(/_/g, ' ')}
              </button>
            ))}
          </div>
        </div>

        {loadingLogs ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading SMS logs...</div>
        ) : visibleLogs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No SMS logs yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Recipient</th>
                  <th className="px-4 py-3">Purpose</th>
                  <th className="px-4 py-3">Message</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Provider ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString('en-KE')}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-800">
                      {log.recipient_phone}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold capitalize ${PURPOSE_BADGE[log.purpose]}`}
                      >
                        {log.purpose.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 max-w-md">
                      {log.message_body}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-slate-700">
                      {log.status}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-400">
                      {log.provider_message_id ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
