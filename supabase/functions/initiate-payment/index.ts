import { corsHeaders } from '../_shared/cors.ts';
import {
  createServiceClient,
  getAuthenticatedUser,
  normalizeKenyanPhone,
} from '../_shared/supabaseAdmin.ts';

interface InitiatePaymentRequest {
  orderId: string;
  paymentMethod: 'mpesa' | 'card' | 'paypal';
  cardProvider?: 'paystack' | 'intasend';
  phone?: string;
  email?: string;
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

    const body = (await req.json()) as InitiatePaymentRequest;
    if (!body.orderId || !body.paymentMethod) {
      return new Response(
        JSON.stringify({ error: 'orderId and paymentMethod are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const supabase = createServiceClient();

    // Load order & verify ownership
    const { data: order, error: orderErr } = await supabase
      .from('orders')
      .select('id, customer_id, total_amount, payment_status, order_status')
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

    if (order.payment_status === 'paid') {
      return new Response(
        JSON.stringify({ alreadyPaid: true, orderId: order.id }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const amountKes = Number(order.total_amount);
    const providerReference = `NFF-${body.paymentMethod.toUpperCase()}-${crypto.randomUUID().slice(0, 12)}`;

    // 1. M-Pesa STK Push (via IntaSend)
    if (body.paymentMethod === 'mpesa') {
      const msisdn = normalizeKenyanPhone(body.phone ?? user.phone ?? '');
      if (!msisdn || msisdn.length < 12) {
        return new Response(
          JSON.stringify({ error: 'Valid Kenyan M-Pesa phone number (e.g. 07XXXXXXXX) is required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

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
            amount: amountKes,
            phone_number: msisdn,
            api_ref: order.id,
          }),
        });
        const payload = await res.json();
        if (!res.ok) {
          throw new Error(payload?.errors?.[0]?.detail ?? 'IntaSend STK Push failed');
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
          amount_kes: amountKes,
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
          instructions: `M-Pesa STK Push sent to +${msisdn}. Enter your M-Pesa PIN to complete KES ${amountKes.toFixed(2)}.`,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    // 2. Card (Paystack or IntaSend)
    if (body.paymentMethod === 'card') {
      const cardProvider = body.cardProvider ?? 'paystack';
      const paystackKey = Deno.env.get('PAYSTACK_SECRET_KEY');
      const intaSendPublic = Deno.env.get('INTASEND_PUBLIC_KEY');
      const intaSendSecret = Deno.env.get('INTASEND_SECRET_KEY');
      let checkoutUrl: string | null = null;
      let finalRef = providerReference;
      let mode: 'live' | 'simulation' = 'simulation';

      if (cardProvider === 'paystack' && paystackKey) {
        const res = await fetch('https://api.paystack.co/transaction/initialize', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${paystackKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email: body.email ?? user.email ?? 'customer@freshfruits.ke',
            amount: Math.round(amountKes * 100), // Paystack uses kobo/cents
            currency: 'KES',
            reference: finalRef,
            metadata: { order_id: order.id },
          }),
        });
        const payload = await res.json();
        if (!res.ok || !payload.status) {
          throw new Error(payload?.message ?? 'Paystack initialization failed');
        }
        checkoutUrl = payload.data.authorization_url;
        finalRef = payload.data.reference;
        mode = 'live';
      } else if (cardProvider === 'intasend' && intaSendPublic && intaSendSecret) {
        const res = await fetch('https://payment.intasend.com/api/v1/checkout/', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${intaSendSecret}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            public_key: intaSendPublic,
            amount: amountKes,
            currency: 'KES',
            email: body.email ?? user.email ?? 'customer@freshfruits.ke',
            api_ref: order.id,
            method: 'CARD-PAYMENT',
          }),
        });
        const payload = await res.json();
        if (!res.ok) {
          throw new Error(payload?.detail ?? 'IntaSend card checkout failed');
        }
        checkoutUrl = payload.url;
        finalRef = payload.id ?? finalRef;
        mode = 'live';
      }

      const { data: payment, error: payErr } = await supabase
        .from('payments')
        .insert({
          order_id: order.id,
          provider: cardProvider,
          provider_reference: finalRef,
          amount_kes: amountKes,
          currency: 'KES',
          status: 'pending',
        })
        .select()
        .single();

      if (payErr) throw payErr;

      return new Response(
        JSON.stringify({
          paymentId: payment.id,
          provider: cardProvider,
          providerReference: finalRef,
          checkoutUrl,
          mode,
          instructions: checkoutUrl
            ? 'Complete your card payment in the secure checkout window.'
            : 'Card checkout ready in simulation mode.',
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    // 3. PayPal (converts KES -> USD for PayPal settlement, tracks amount_kes)
    if (body.paymentMethod === 'paypal') {
      const clientId = Deno.env.get('PAYPAL_CLIENT_ID');
      const clientSecret = Deno.env.get('PAYPAL_CLIENT_SECRET');
      const paypalEnv = Deno.env.get('PAYPAL_ENV') === 'live'
        ? 'https://api-m.paypal.com'
        : 'https://api-m.sandbox.paypal.com';

      let approvalUrl: string | null = null;
      let finalRef = providerReference;
      let mode: 'live' | 'simulation' = 'simulation';

      if (clientId && clientSecret) {
        const authRes = await fetch(`${paypalEnv}/v1/oauth2/token`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: 'grant_type=client_credentials',
        });
        const authData = await authRes.json();
        if (!authRes.ok) throw new Error('PayPal auth failed');

        const usdAmount = Math.max(0.5, Number((amountKes / 129).toFixed(2)));
        const orderRes = await fetch(`${paypalEnv}/v2/checkout/orders`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${authData.access_token}`,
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
        const orderData = await orderRes.json();
        if (!orderRes.ok) throw new Error(orderData?.message ?? 'PayPal order creation failed');
        finalRef = orderData.id;
        approvalUrl =
          orderData.links?.find((l: { rel: string; href: string }) => l.rel === 'approve')?.href ??
          null;
        mode = 'live';
      }

      const { data: payment, error: payErr } = await supabase
        .from('payments')
        .insert({
          order_id: order.id,
          provider: 'paypal',
          provider_reference: finalRef,
          amount_kes: amountKes,
          currency: 'USD',
          status: 'pending',
        })
        .select()
        .single();

      if (payErr) throw payErr;

      return new Response(
        JSON.stringify({
          paymentId: payment.id,
          provider: 'paypal',
          providerReference: finalRef,
          checkoutUrl: approvalUrl,
          mode,
          instructions: approvalUrl
            ? 'Approve your PayPal payment to confirm your fruit order.'
            : 'PayPal checkout ready in simulation mode.',
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    return new Response(JSON.stringify({ error: 'Unsupported payment method' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected payment initiation error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
