import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { formatKes, type Order, type PaymentMethod } from '@nairobi-fruits/shared';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { supabase } from '../lib/supabase';
import { COLORS } from '../theme';
import type { InitiatedPaymentSession } from './CheckoutScreen';

interface PaymentStatusScreenProps {
  sessionInfo: InitiatedPaymentSession;
  onOrderConfirmed: (orderId: string) => void;
  onBackToOrders: () => void;
}

export function PaymentStatusScreen({
  sessionInfo,
  onOrderConfirmed,
  onBackToOrders,
}: PaymentStatusScreenProps) {
  const { profile } = useAuth();
  const { clearCart } = useCart();

  const [order, setOrder] = useState<Order | null>(null);
  const [activeSession, setActiveSession] = useState<InitiatedPaymentSession>(sessionInfo);
  const [phoneInput, setPhoneInput] = useState(sessionInfo.phone ?? profile?.phone ?? '');
  const [busy, setBusy] = useState(false);

  const fetchOrder = useCallback(async () => {
    const { data } = await supabase
      .from('orders')
      .select('*')
      .eq('id', activeSession.orderId)
      .single();

    if (data) {
      const next = data as Order;
      setOrder(next);
      if (next.payment_status === 'paid' || (next.payment_method === 'cod' && next.order_status === 'placed')) {
        clearCart();
      }
    }
  }, [activeSession.orderId, clearCart]);

  useEffect(() => {
    fetchOrder();

    const channel = supabase
      .channel(`order-payment-${activeSession.orderId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'orders',
          filter: `id=eq.${activeSession.orderId}`,
        },
        (payload) => {
          const next = payload.new as Order;
          setOrder(next);
          if (next.payment_status === 'paid') {
            clearCart();
          }
        },
      )
      .subscribe();

    const timer = setInterval(fetchOrder, 5000);
    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, [activeSession.orderId, fetchOrder, clearCart]);

  const handleOpenCheckoutUrl = async () => {
    if (!activeSession.checkoutUrl) return;
    await WebBrowser.openBrowserAsync(activeSession.checkoutUrl);
    fetchOrder();
  };

  const handleSimulateOutcome = async (outcome: 'paid' | 'failed') => {
    if (!activeSession.paymentId) return;
    setBusy(true);
    try {
      const { error } = await supabase.functions.invoke('payment-webhook', {
        body: {
          provider: 'simulation',
          paymentId: activeSession.paymentId,
          outcome,
        },
      });
      if (error) throw error;
      await fetchOrder();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Simulation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRetrySameMethod = async () => {
    if (!order || order.payment_method === 'cod') return;
    setBusy(true);
    try {
      const { data: updated, error: switchErr } = await supabase.rpc('switch_order_payment_method', {
        p_order_id: order.id,
        p_payment_method: order.payment_method,
      });
      if (switchErr) throw switchErr;
      setOrder(updated as Order);

      const { data: payInit, error: fnErr } = await supabase.functions.invoke('initiate-payment', {
        body: {
          orderId: order.id,
          paymentMethod: order.payment_method,
          cardProvider: activeSession.cardProvider ?? 'paystack',
          phone: phoneInput.trim(),
          email: profile?.email ?? undefined,
        },
      });
      if (fnErr || payInit?.error) {
        throw new Error(fnErr?.message ?? payInit?.error ?? 'Retry failed');
      }

      setActiveSession({
        orderId: order.id,
        paymentId: payInit.paymentId,
        paymentMethod: order.payment_method,
        cardProvider: activeSession.cardProvider,
        phone: phoneInput.trim(),
        checkoutUrl: payInit.checkoutUrl,
        instructions: payInit.instructions,
        mode: payInit.mode,
      });
    } catch (err) {
      Alert.alert('Retry failed', err instanceof Error ? err.message : 'Could not retry payment');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchMethod = async (nextMethod: PaymentMethod) => {
    if (!order) return;
    if (nextMethod === 'mpesa' && phoneInput.replace(/\D/g, '').length < 9) {
      Alert.alert('Phone required', 'Enter your M-Pesa phone number first.');
      return;
    }

    setBusy(true);
    try {
      const { data: updated, error: switchErr } = await supabase.rpc('switch_order_payment_method', {
        p_order_id: order.id,
        p_payment_method: nextMethod,
      });
      if (switchErr) throw switchErr;
      setOrder(updated as Order);

      if (nextMethod === 'cod') {
        supabase.functions
          .invoke('send-sms', {
            body: { action: 'order_update', orderId: order.id, status: 'placed' },
          })
          .catch(() => {});
        clearCart();
        onOrderConfirmed(order.id);
        return;
      }

      const { data: payInit, error: fnErr } = await supabase.functions.invoke('initiate-payment', {
        body: {
          orderId: order.id,
          paymentMethod: nextMethod,
          cardProvider: nextMethod === 'card' ? 'paystack' : undefined,
          phone: phoneInput.trim(),
          email: profile?.email ?? undefined,
        },
      });
      if (fnErr || payInit?.error) {
        throw new Error(fnErr?.message ?? payInit?.error ?? 'Payment switch failed');
      }

      setActiveSession({
        orderId: order.id,
        paymentId: payInit.paymentId,
        paymentMethod: nextMethod,
        phone: phoneInput.trim(),
        checkoutUrl: payInit.checkoutUrl,
        instructions: payInit.instructions,
        mode: payInit.mode,
      });
    } catch (err) {
      Alert.alert('Switch failed', err instanceof Error ? err.message : 'Could not switch method');
    } finally {
      setBusy(false);
    }
  };

  const isPaid = order?.payment_status === 'paid';
  const isFailed =
    order?.order_status === 'payment_failed' ||
    order?.payment_status === 'failed' ||
    (!activeSession.paymentId && !isPaid);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {isPaid ? (
        <View style={[styles.statusCard, styles.successCard]}>
          <Ionicons name="checkmark-circle" size={56} color={COLORS.primary} />
          <Text style={styles.statusTitle}>Payment Confirmed!</Text>
          <Text style={styles.statusSub}>
            Your fruits are reserved using FEFO freshness priority and sent for packing in{' '}
            {order?.delivery_zone}.
          </Text>
          <Text style={styles.amount}>{formatKes(Number(order?.total_amount ?? 0))}</Text>
          <Pressable
            style={styles.primaryBtn}
            onPress={() => onOrderConfirmed(activeSession.orderId)}
          >
            <Text style={styles.primaryBtnText}>Track My Order</Text>
          </Pressable>
        </View>
      ) : isFailed ? (
        <View>
          {/* Payment Failure Branch: Order & Items Preserved Intact */}
          <View style={[styles.statusCard, styles.failCard]}>
            <Ionicons name="alert-circle" size={56} color={COLORS.danger} />
            <Text style={[styles.statusTitle, { color: COLORS.danger }]}>
              Payment Failed or Timed Out
            </Text>
            <Text style={styles.statusSub}>
              Don&apos;t worry — your fruit basket and order items are saved intact. Retry your
              payment or switch to another method below.
            </Text>
            <Text style={styles.amount}>{formatKes(Number(order?.total_amount ?? 0))}</Text>
          </View>

          <View style={styles.recoveryBox}>
            <Text style={styles.boxTitle}>Instant Retry</Text>
            {order?.payment_method === 'mpesa' && (
              <TextInput
                style={styles.input}
                placeholder="M-Pesa Phone (e.g. 0712345678)"
                keyboardType="phone-pad"
                value={phoneInput}
                onChangeText={setPhoneInput}
              />
            )}
            <Pressable style={styles.primaryBtn} onPress={handleRetrySameMethod} disabled={busy}>
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryBtnText}>
                  Retry {order?.payment_method.toUpperCase()} Payment
                </Text>
              )}
            </Pressable>

            <Text style={[styles.boxTitle, { marginTop: 18 }]}>Or Switch Payment Method</Text>
            <View style={styles.switchGrid}>
              {(['mpesa', 'card', 'paypal', 'cod'] as PaymentMethod[]).map((m) => (
                <Pressable
                  key={m}
                  style={styles.switchBtn}
                  onPress={() => handleSwitchMethod(m)}
                  disabled={busy}
                >
                  <Text style={styles.switchText}>
                    {m === 'mpesa'
                      ? 'M-Pesa STK'
                      : m === 'card'
                        ? 'Card (Paystack)'
                        : m === 'paypal'
                          ? 'PayPal'
                          : 'Cash on Delivery'}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.statusCard}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.statusTitle}>Awaiting Payment Confirmation</Text>
          <Text style={styles.statusSub}>
            {activeSession.instructions ?? 'Complete the payment prompt to confirm your order.'}
          </Text>
          {order && <Text style={styles.amount}>{formatKes(Number(order.total_amount))}</Text>}

          {activeSession.checkoutUrl && (
            <Pressable style={styles.primaryBtn} onPress={handleOpenCheckoutUrl}>
              <Text style={styles.primaryBtnText}>Open Checkout Window</Text>
            </Pressable>
          )}

          {activeSession.mode === 'simulation' && activeSession.paymentId && (
            <View style={styles.simBox}>
              <Text style={styles.simTitle}>Sandbox Payment Simulator</Text>
              <Text style={styles.simSub}>
                Live merchant keys are not set. Test both flowchart branches:
              </Text>
              <View style={styles.simRow}>
                <Pressable
                  style={[styles.simBtn, { backgroundColor: COLORS.primary }]}
                  onPress={() => handleSimulateOutcome('paid')}
                  disabled={busy}
                >
                  <Text style={styles.simBtnText}>Simulate Success</Text>
                </Pressable>
                <Pressable
                  style={[styles.simBtn, { backgroundColor: COLORS.danger }]}
                  onPress={() => handleSimulateOutcome('failed')}
                  disabled={busy}
                >
                  <Text style={styles.simBtnText}>Simulate Failure</Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>
      )}

      <Pressable style={styles.secondaryBtn} onPress={onBackToOrders}>
        <Text style={styles.secondaryBtnText}>View My Orders</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 16, paddingTop: 24 },
  statusCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  successCard: { borderColor: COLORS.primary, backgroundColor: '#F0FDF4' },
  failCard: { borderColor: COLORS.danger, backgroundColor: '#FEF2F2' },
  statusTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.text,
    marginTop: 12,
    textAlign: 'center',
  },
  statusSub: {
    fontSize: 14,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  amount: { fontSize: 22, fontWeight: '800', color: COLORS.text, marginTop: 14 },
  primaryBtn: {
    marginTop: 16,
    width: '100%',
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  recoveryBox: {
    marginTop: 16,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  boxTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: COLORS.text,
  },
  switchGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  switchBtn: {
    width: '48%',
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
  },
  switchText: { color: COLORS.primaryDark, fontWeight: '700', fontSize: 13 },
  simBox: {
    marginTop: 20,
    width: '100%',
    backgroundColor: COLORS.warningLight,
    borderRadius: 12,
    padding: 12,
  },
  simTitle: { fontSize: 12, fontWeight: '800', color: '#92400E' },
  simSub: { fontSize: 12, color: '#92400E', marginTop: 2, marginBottom: 10 },
  simRow: { flexDirection: 'row', gap: 8 },
  simBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  simBtnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  secondaryBtn: { marginTop: 16, alignItems: 'center', paddingVertical: 12 },
  secondaryBtnText: { color: COLORS.primaryDark, fontWeight: '700', fontSize: 14 },
});
