import { corsHeaders } from '../_shared/cors.ts';
import {
  sendAfricasTalkingSms,
  sendOrderStatusSms,
  type SmsPurpose,
} from '../_shared/africasTalking.ts';
import { createServiceClient, getAuthenticatedUser } from '../_shared/supabaseAdmin.ts';

type SendSmsRequest =
  | {
      action: 'bulk_campaign';
      purpose: 'new_stock_alert' | 'clearance_promo';
      zone: 'all' | 'Kileleshwa' | 'Kilimani' | 'Lavington';
      message: string;
    }
  | {
      action: 'single';
      phone: string;
      message: string;
      purpose?: SmsPurpose;
    }
  | {
      action: 'order_update';
      orderId: string;
      status: 'placed' | 'dispatched' | 'delivered';
    };

export async function handleSendSms(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabase = createServiceClient();
    const { data: caller } = await supabase
      .from('users')
      .select('role')
      .eq('id', user.id)
      .single();

    const body = (await req.json()) as SendSmsRequest;

    if (body.action === 'bulk_campaign') {
      if (caller?.role !== 'admin') {
        return new Response(JSON.stringify({ error: 'Admin access required' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      if (!body.message?.trim()) {
        return new Response(JSON.stringify({ error: 'SMS message body is required' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      let query = supabase
        .from('users')
        .select('phone')
        .eq('role', 'customer')
        .eq('sms_opt_in', true)
        .eq('is_deleted', false);

      if (body.zone !== 'all') {
        query = query.eq('delivery_zone', body.zone);
      }

      const { data: recipients, error: recErr } = await query;
      if (recErr) throw recErr;

      const phones = (recipients ?? [])
        .map((r: { phone: string }) => r.phone)
        .filter((p) => !p.startsWith('pending-'));

      const result = await sendAfricasTalkingSms(supabase, {
        recipients: phones,
        message: body.message.trim(),
        purpose: body.purpose,
      });

      return new Response(JSON.stringify(result), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (body.action === 'single') {
      if (caller?.role !== 'admin') {
        return new Response(JSON.stringify({ error: 'Admin access required' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const result = await sendAfricasTalkingSms(supabase, {
        recipients: [body.phone],
        message: body.message.trim(),
        purpose: body.purpose ?? 'supplier_reorder',
      });

      return new Response(JSON.stringify(result), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (body.action === 'order_update') {
      const { data: order } = await supabase
        .from('orders')
        .select('id, customer_id, rider_id')
        .eq('id', body.orderId)
        .single();

      if (!order) {
        return new Response(JSON.stringify({ error: 'Order not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const allowed =
        caller?.role === 'admin' ||
        (order.customer_id === user.id && body.status === 'placed') ||
        (caller?.role === 'rider' && order.rider_id === user.id && body.status === 'delivered');

      if (!allowed) {
        return new Response(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const result = await sendOrderStatusSms(supabase, body.orderId, body.status);
      return new Response(JSON.stringify({ ok: true, result }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Invalid SMS action' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'SMS send error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}

if (import.meta.main) {
  Deno.serve(handleSendSms);
}
