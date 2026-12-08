import { corsHeaders } from '../_shared/cors.ts';
import {
  createServiceClient,
  getAuthenticatedUser,
  normalizeKenyanPhone,
} from '../_shared/supabaseAdmin.ts';

Deno.serve(async (req) => {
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

    const { orderId, phone } = (await req.json()) as { orderId: string; phone?: string };
    const supabase = createServiceClient();

    const { data: order, error } = await supabase
      .from('orders')
      .select('id, customer_id, total_amount, payment_status')
      .eq('id', orderId)
      .single();

    if (error || !order || order.customer_id !== user.id) {
      return new Response(JSON.stringify({ error: 'Order not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const msisdn = normalizeKenyanPhone(phone ?? user.phone ?? '');
    const providerReference = `NFF-MPESA-${crypto.randomUUID().slice(0, 12)}`;
    const intaSendSecret = Deno.env.get('INTASEND_SECRET_KEY');
    let finalRef = providerReference;
    let mode: 'live' | 'simulation' = 'simulation';

    if (intaSendSecret) {
      const res = await fetch('https://payment.intasend.com/api/v1/payment/mpesa-stk-push/', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${intaSendSecret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: Number(order.total_amount),
          phone_number: msisdn,
          api_ref: order.id,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.errors?.[0]?.detail ?? 'M-Pesa STK Push failed');
      }
      finalRef = payload?.invoice?.invoice_id ?? providerReference;
      mode = 'live';
    }

    const { data: payment, error: payErr } = await supabase
      .from('payments')
      .insert({
        order_id: order.id,
        provider: 'intasend',
        provider_reference: finalRef,
        amount_kes: Number(order.total_amount),
        currency: 'KES',
        status: 'pending',
      })
      .select()
      .single();

    if (payErr) throw payErr;

    return new Response(
      JSON.stringify({
        paymentId: payment.id,
        provider: 'intasend',
        providerReference: finalRef,
        mode,
        instructions: `M-Pesa STK Push sent to +${msisdn}`,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'M-Pesa STK error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
