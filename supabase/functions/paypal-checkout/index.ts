import { corsHeaders } from '../_shared/cors.ts';
import { sendOrderStatusSms } from '../_shared/africasTalking.ts';
import { createServiceClient, getAuthenticatedUser } from '../_shared/supabaseAdmin.ts';

type PayPalRequest =
  | {
      action: 'create';
      orderId: string;
    }
  | {
      action: 'capture';
      orderId: string;
      paypalOrderId: string;
    };

async function getPayPalAccessToken(baseUrl: string, clientId: string, clientSecret: string) {
  const authRes = await fetch(`${baseUrl}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  const authData = await authRes.json();
  if (!authRes.ok || !authData.access_token) {
    throw new Error(authData?.error_description ?? 'PayPal OAuth failed');
  }
  return authData.access_token as string;
}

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

    const body = (await req.json()) as PayPalRequest;
    const supabase = createServiceClient();

    const { data: order, error: orderErr } = await supabase
      .from('orders')
      .select('id, customer_id, total_amount, payment_status')
      .eq('id', body.orderId)
      .single();

    if (orderErr || !order) {
      return new Response(JSON.stringify({ error: 'Order not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (order.customer_id !== user.id) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const clientId = Deno.env.get('PAYPAL_CLIENT_ID');
    const clientSecret = Deno.env.get('PAYPAL_CLIENT_SECRET');
    const baseUrl =
      Deno.env.get('PAYPAL_ENV') === 'live'
        ? 'https://api-m.paypal.com'
        : 'https://api-m.sandbox.paypal.com';

    const kesAmount = Number(order.total_amount);
    const rate = Number(Deno.env.get('PAYPAL_KES_PER_USD') ?? 129);
    const usdAmount = Math.max(0.5, Number((kesAmount / rate).toFixed(2)));

    if (body.action === 'create') {
      let paypalOrderId = `SIM-PP-${crypto.randomUUID().slice(0, 12)}`;
      let approvalUrl: string | null = null;
      let mode: 'live' | 'simulation' = 'simulation';

      if (clientId && clientSecret) {
        const token = await getPayPalAccessToken(baseUrl, clientId, clientSecret);
        const res = await fetch(`${baseUrl}/v2/checkout/orders`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            intent: 'CAPTURE',
            purchase_units: [
              {
                custom_id: order.id,
                amount: { currency_code: 'USD', value: usdAmount.toFixed(2) },
              },
            ],
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.message ?? 'PayPal create order failed');
        paypalOrderId = data.id;
        approvalUrl =
          data.links?.find((l: { rel: string; href: string }) => l.rel === 'approve')?.href ?? null;
        mode = 'live';
      }

      const { data: payment, error: payErr } = await supabase
        .from('payments')
        .insert({
          order_id: order.id,
          provider: 'paypal',
          provider_reference: paypalOrderId,
          amount_kes: kesAmount,
          currency: 'USD',
          status: 'pending',
          raw_webhook_payload: {
            stage: 'created',
            conversion: { kesAmount, usdAmount, kesPerUsd: rate },
          },
        })
        .select()
        .single();

      if (payErr) throw payErr;

      return new Response(
        JSON.stringify({
          paymentId: payment.id,
          paypalOrderId,
          approvalUrl,
          kesAmount,
          usdAmount,
          rate,
          mode,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    if (body.action === 'capture') {
      let capturePayload: Record<string, unknown> = {
        simulated: true,
        capturedAt: new Date().toISOString(),
        conversion: { kesAmount, usdAmount, kesPerUsd: rate },
      };
      let captured = true;

      if (clientId && clientSecret && !body.paypalOrderId.startsWith('SIM-PP-')) {
        const token = await getPayPalAccessToken(baseUrl, clientId, clientSecret);
        const res = await fetch(
          `${baseUrl}/v2/checkout/orders/${body.paypalOrderId}/capture`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
          },
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.message ?? 'PayPal capture failed');
        }
        captured = data.status === 'COMPLETED';
        capturePayload = {
          paypalResponse: data,
          conversion: { kesAmount, usdAmount, kesPerUsd: rate },
        };
      }

      const nextStatus = captured ? 'paid' : 'failed';
      await supabase
        .from('payments')
        .update({
          status: nextStatus,
          raw_webhook_payload: capturePayload,
        })
        .eq('order_id', order.id)
        .eq('provider', 'paypal')
        .eq('provider_reference', body.paypalOrderId);

      if (captured) {
        try {
          await sendOrderStatusSms(supabase, order.id, 'placed');
        } catch {
          // Non-fatal SMS error
        }
      }

      return new Response(
        JSON.stringify({ ok: captured, status: nextStatus, usdAmount, rate }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    return new Response(JSON.stringify({ error: 'Invalid PayPal action' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'PayPal checkout error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
