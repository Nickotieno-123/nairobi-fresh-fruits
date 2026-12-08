import { corsHeaders } from '../_shared/cors.ts';
import { sendOrderStatusSms } from '../_shared/africasTalking.ts';
import { createServiceClient, getAuthenticatedUser } from '../_shared/supabaseAdmin.ts';

async function verifyPaystackSignature(rawBody: string, signature: string | null): Promise<boolean> {
  const secret = Deno.env.get('PAYSTACK_SECRET_KEY');
  if (!secret || !signature) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign'],
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
  const computed = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return computed === signature;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const rawBody = await req.text();
    const payload = JSON.parse(rawBody);
    const supabase = createServiceClient();

    // 1. Authenticated Dev/Staging Simulation Branch (only when provider secrets are unset)
    if (payload?.provider === 'simulation') {
      const hasLiveSecret = Boolean(
        Deno.env.get('INTASEND_SECRET_KEY') && Deno.env.get('PAYSTACK_SECRET_KEY'),
      );
      if (hasLiveSecret && Deno.env.get('ALLOW_PAYMENT_SIMULATION') !== 'true') {
        return new Response(JSON.stringify({ error: 'Simulation disabled in live mode' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const user = await getAuthenticatedUser(req);
      if (!user) {
        return new Response(JSON.stringify({ error: 'Unauthorized simulation request' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const { paymentId, outcome } = payload as {
        paymentId: string;
        outcome: 'paid' | 'failed';
      };

      const { data: existing, error: fetchErr } = await supabase
        .from('payments')
        .select('id, order_id, orders!inner(customer_id)')
        .eq('id', paymentId)
        .single();

      if (fetchErr || !existing) {
        return new Response(JSON.stringify({ error: 'Payment not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const ownerId = (existing.orders as { customer_id: string }).customer_id;
      if (ownerId !== user.id) {
        return new Response(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const { error: updateErr } = await supabase
        .from('payments')
        .update({
          status: outcome,
          raw_webhook_payload: { simulated: true, outcome, at: new Date().toISOString() },
        })
        .eq('id', paymentId);

      if (updateErr) throw updateErr;

      if (outcome === 'paid') {
        try {
          await sendOrderStatusSms(supabase, existing.order_id, 'placed');
        } catch {
          // Non-fatal SMS dispatch failure
        }
      }

      return new Response(JSON.stringify({ ok: true, status: outcome }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 2. Paystack Webhook
    const paystackSig = req.headers.get('x-paystack-signature');
    if (paystackSig) {
      const valid = await verifyPaystackSignature(rawBody, paystackSig);
      if (!valid) {
        return new Response(JSON.stringify({ error: 'Invalid Paystack signature' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const ref = payload?.data?.reference as string | undefined;
      const event = payload?.event as string | undefined;
      if (ref) {
        const status = event === 'charge.success' ? 'paid' : 'failed';
        const { data: updatedPay } = await supabase
          .from('payments')
          .update({ status, raw_webhook_payload: payload })
          .eq('provider', 'paystack')
          .eq('provider_reference', ref)
          .select('order_id')
          .maybeSingle();

        if (status === 'paid' && updatedPay?.order_id) {
          try {
            await sendOrderStatusSms(supabase, updatedPay.order_id, 'placed');
          } catch {
            // Non-fatal SMS dispatch failure
          }
        }
      }

      return new Response(JSON.stringify({ received: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 3. IntaSend Webhook (M-Pesa STK & Card)
    if (payload?.invoice_id || payload?.api_ref) {
      const expectedChallenge = Deno.env.get('INTASEND_WEBHOOK_CHALLENGE');
      if (expectedChallenge && payload?.challenge !== expectedChallenge) {
        return new Response(JSON.stringify({ error: 'Invalid IntaSend challenge' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const state = String(payload?.state ?? '').toUpperCase();
      const status =
        state === 'COMPLETE' ? 'paid' : state === 'FAILED' ? 'failed' : null;

      if (status && payload?.invoice_id) {
        const { data: updatedPay } = await supabase
          .from('payments')
          .update({ status, raw_webhook_payload: payload })
          .eq('provider', 'intasend')
          .eq('provider_reference', payload.invoice_id)
          .select('order_id')
          .maybeSingle();

        if (status === 'paid' && updatedPay?.order_id) {
          try {
            await sendOrderStatusSms(supabase, updatedPay.order_id, 'placed');
          } catch {
            // Non-fatal SMS dispatch failure
          }
        }
      }

      return new Response(JSON.stringify({ received: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 4. PayPal Webhook
    if (payload?.event_type && payload?.resource?.id) {
      const eventType = String(payload.event_type);
      const paypalOrderId =
        payload.resource?.supplementary_data?.related_ids?.order_id ?? payload.resource.id;
      const status =
        eventType === 'PAYMENT.CAPTURE.COMPLETED' || eventType === 'CHECKOUT.ORDER.APPROVED'
          ? 'paid'
          : eventType === 'PAYMENT.CAPTURE.DENIED' || eventType === 'PAYMENT.CAPTURE.DECLINED'
            ? 'failed'
            : null;

      if (status && paypalOrderId) {
        const { data: updatedPay } = await supabase
          .from('payments')
          .update({ status, raw_webhook_payload: payload })
          .eq('provider', 'paypal')
          .eq('provider_reference', paypalOrderId)
          .select('order_id')
          .maybeSingle();

        if (status === 'paid' && updatedPay?.order_id) {
          try {
            await sendOrderStatusSms(supabase, updatedPay.order_id, 'placed');
          } catch {
            // Non-fatal SMS dispatch failure
          }
        }
      }

      return new Response(JSON.stringify({ received: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ ignored: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Webhook processing failed';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
