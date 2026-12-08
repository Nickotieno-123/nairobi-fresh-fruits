import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';
import { normalizeKenyanPhone } from './supabaseAdmin.ts';

export type SmsPurpose =
  | 'new_stock_alert'
  | 'clearance_promo'
  | 'order_update'
  | 'supplier_reorder';

export interface SendSmsResult {
  sentCount: number;
  failedCount: number;
  mode: 'live' | 'sandbox' | 'simulated';
  logs: Array<{ phone: string; status: string; providerMessageId: string | null }>;
}

function formatE164Kenyan(phone: string): string {
  const digits = normalizeKenyanPhone(phone);
  return digits.startsWith('+') ? digits : `+${digits}`;
}

export async function sendAfricasTalkingSms(
  supabase: SupabaseClient,
  params: {
    recipients: string[];
    message: string;
    purpose: SmsPurpose;
  },
): Promise<SendSmsResult> {
  const uniquePhones = Array.from(
    new Set(
      params.recipients
        .map((p) => formatE164Kenyan(p))
        .filter((p) => p.length >= 12),
    ),
  );

  if (uniquePhones.length === 0) {
    return { sentCount: 0, failedCount: 0, mode: 'simulated', logs: [] };
  }

  const apiKey = Deno.env.get('AFRICASTALKING_API_KEY');
  const username = Deno.env.get('AFRICASTALKING_USERNAME') ?? 'sandbox';
  const senderId = Deno.env.get('AFRICASTALKING_SENDER_ID');

  const logResults: Array<{ phone: string; status: string; providerMessageId: string | null }> = [];
  let sentCount = 0;
  let failedCount = 0;
  let mode: 'live' | 'sandbox' | 'simulated' = 'simulated';

  if (apiKey) {
    const isSandbox = username === 'sandbox';
    mode = isSandbox ? 'sandbox' : 'live';
    const endpoint = isSandbox
      ? 'https://api.sandbox.africastalking.com/version1/messaging'
      : 'https://api.africastalking.com/version1/messaging';

    const form = new URLSearchParams({
      username,
      to: uniquePhones.join(','),
      message: params.message,
    });
    if (senderId && !isSandbox) {
      form.set('from', senderId);
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        apiKey,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.SMSMessageData?.Message ?? 'Africa\'s Talking API request failed');
    }

    const atRecipients = (data?.SMSMessageData?.Recipients ?? []) as Array<{
      number: string;
      status: string;
      statusCode: number;
      messageId: string;
    }>;

    const atMap = new Map(atRecipients.map((r) => [r.number, r]));
    for (const phone of uniquePhones) {
      const rec = atMap.get(phone);
      const ok = rec ? rec.statusCode >= 100 && rec.statusCode < 200 : true;
      if (ok) sentCount += 1;
      else failedCount += 1;

      logResults.push({
        phone,
        status: rec?.status ?? 'sent',
        providerMessageId: rec?.messageId ?? null,
      });
    }
  } else {
    // Local dry-run / simulation mode when API key is not configured
    for (const phone of uniquePhones) {
      sentCount += 1;
      logResults.push({
        phone,
        status: 'simulated',
        providerMessageId: `SIM-AT-${crypto.randomUUID().slice(0, 10)}`,
      });
    }
  }

  await supabase.from('sms_logs').insert(
    logResults.map((r) => ({
      recipient_phone: r.phone,
      message_body: params.message,
      purpose: params.purpose,
      status: r.status,
      provider_message_id: r.providerMessageId,
    })),
  );

  return { sentCount, failedCount, mode, logs: logResults };
}

export async function sendOrderStatusSms(
  supabase: SupabaseClient,
  orderId: string,
  status: 'placed' | 'dispatched' | 'delivered',
): Promise<SendSmsResult | null> {
  const { data: order, error } = await supabase
    .from('orders')
    .select('id, delivery_zone, total_amount, payment_method, customer_id, rider_id')
    .eq('id', orderId)
    .single();

  if (error || !order) return null;

  const { data: customer } = await supabase
    .from('users')
    .select('full_name, phone, sms_opt_in, is_deleted')
    .eq('id', order.customer_id)
    .single();

  if (!customer || customer.is_deleted || !customer.phone || customer.phone.startsWith('pending-')) {
    return null;
  }

  const shortId = order.id.slice(0, 8).toUpperCase();
  const firstName = customer.full_name.split(' ')[0] || 'Customer';
  let message = '';

  if (status === 'placed') {
    message = `Jambo ${firstName}! Your Nairobi Fresh Fruits order #${shortId} (${order.delivery_zone}, KES ${Number(order.total_amount).toFixed(0)}) is confirmed. We are packing your freshest fruit batch now.`;
  } else if (status === 'dispatched') {
    let riderInfo = 'our rider';
    if (order.rider_id) {
      const { data: rider } = await supabase
        .from('users')
        .select('full_name, phone')
        .eq('id', order.rider_id)
        .single();
      if (rider) {
        riderInfo = `${rider.full_name} (${rider.phone})`;
      }
    }
    message = `On the way! ${firstName}, order #${shortId} is out for delivery to ${order.delivery_zone} with ${riderInfo}.`;
  } else {
    message = `Asante ${firstName}! Your Nairobi Fresh Fruits order #${shortId} has been delivered. Enjoy your fresh fruits!`;
  }

  return sendAfricasTalkingSms(supabase, {
    recipients: [customer.phone],
    message,
    purpose: 'order_update',
  });
}
