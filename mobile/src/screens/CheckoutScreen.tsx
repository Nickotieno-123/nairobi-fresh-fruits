import React, { useEffect, useState } from 'react';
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
import { Ionicons } from '@expo/vector-icons';
import {
  DEFAULT_ZONE_FEES_KES,
  DELIVERY_ZONES,
  formatKes,
  type DeliveryZone,
  type PaymentMethod,
} from '@nairobi-fruits/shared';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { supabase } from '../lib/supabase';
import { COLORS } from '../theme';

export interface InitiatedPaymentSession {
  orderId: string;
  paymentId?: string;
  paymentMethod: PaymentMethod;
  cardProvider?: 'paystack' | 'intasend';
  phone?: string;
  checkoutUrl?: string | null;
  instructions?: string;
  mode?: 'live' | 'simulation';
}

interface CheckoutScreenProps {
  initialZone: DeliveryZone;
  onBack: () => void;
  onRequireAuth: () => void;
  onPaymentSessionCreated: (session: InitiatedPaymentSession) => void;
  onCodConfirmed: (orderId: string) => void;
}

const PAYMENT_OPTIONS: Array<{
  id: PaymentMethod;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  {
    id: 'mpesa',
    title: 'M-Pesa STK Push',
    subtitle: 'Instant prompt on your Safaricom / Airtel line',
    icon: 'phone-portrait-outline',
  },
  {
    id: 'card',
    title: 'Debit / Credit Card',
    subtitle: 'Visa or Mastercard via Paystack / IntaSend',
    icon: 'card-outline',
  },
  {
    id: 'paypal',
    title: 'PayPal',
    subtitle: 'Pay securely with your PayPal balance or card',
    icon: 'logo-paypal',
  },
  {
    id: 'cod',
    title: 'Cash on Delivery (COD)',
    subtitle: 'Pay rider via cash or M-Pesa upon doorstep delivery',
    icon: 'cash-outline',
  },
];

export function CheckoutScreen({
  initialZone,
  onBack,
  onRequireAuth,
  onPaymentSessionCreated,
  onCodConfirmed,
}: CheckoutScreenProps) {
  const { session, profile } = useAuth();
  const { items, subtotal, clearCart } = useCart();

  const [zone, setZone] = useState<DeliveryZone>(profile?.delivery_zone ?? initialZone);
  const [zoneFees, setZoneFees] = useState<Record<DeliveryZone, number>>(DEFAULT_ZONE_FEES_KES);
  const [address, setAddress] = useState(profile?.address_notes ?? '');
  const [mpesaPhone, setMpesaPhone] = useState(profile?.phone ?? '');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('mpesa');
  const [cardProvider, setCardProvider] = useState<'paystack' | 'intasend'>('paystack');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    supabase
      .from('zone_configs')
      .select('zone, delivery_fee')
      .eq('is_active', true)
      .then(({ data }) => {
        if (data && data.length > 0) {
          const next = { ...DEFAULT_ZONE_FEES_KES };
          for (const row of data) {
            next[row.zone as DeliveryZone] = Number(row.delivery_fee);
          }
          setZoneFees(next);
        }
      });
  }, []);

  const deliveryFee = zoneFees[zone] ?? 150;
  const totalPayable = subtotal + deliveryFee;

  const handlePlaceOrder = async () => {
    if (!session?.user) {
      onRequireAuth();
      return;
    }

    if (items.length === 0) {
      Alert.alert('Empty basket', 'Please add fruits before checking out.');
      return;
    }

    if (!address.trim()) {
      Alert.alert('Delivery address required', 'Enter your road, court, or apartment details.');
      return;
    }

    if (paymentMethod === 'mpesa' && mpesaPhone.replace(/\D/g, '').length < 9) {
      Alert.alert('M-Pesa number required', 'Enter a valid Kenyan phone number (e.g. 0712345678).');
      return;
    }

    setSubmitting(true);
    try {
      const rpcItems = items.map((i) => ({
        product_id: i.product.id,
        quantity: i.quantity,
      }));

      const { data: orderId, error: orderErr } = await supabase.rpc('create_checkout_order', {
        p_customer_id: session.user.id,
        p_delivery_zone: zone,
        p_delivery_address: address.trim(),
        p_payment_method: paymentMethod,
        p_items: rpcItems,
      });

      if (orderErr || !orderId) {
        throw new Error(orderErr?.message ?? 'Could not create order');
      }

      if (paymentMethod === 'cod') {
        supabase.functions
          .invoke('send-sms', {
            body: { action: 'order_update', orderId, status: 'placed' },
          })
          .catch(() => {});
        clearCart();
        onCodConfirmed(orderId as string);
        return;
      }

      const { data: payInit, error: fnErr } = await supabase.functions.invoke('initiate-payment', {
        body: {
          orderId,
          paymentMethod,
          cardProvider: paymentMethod === 'card' ? cardProvider : undefined,
          phone: mpesaPhone.trim(),
          email: profile?.email ?? session.user.email,
        },
      });

      if (fnErr || payInit?.error) {
        // Order exists with preserved items; let customer retry or switch payment
        onPaymentSessionCreated({
          orderId: orderId as string,
          paymentMethod,
          cardProvider,
          phone: mpesaPhone.trim(),
          instructions: fnErr?.message ?? payInit?.error ?? 'Payment initiation failed.',
        });
        return;
      }

      onPaymentSessionCreated({
        orderId: orderId as string,
        paymentId: payInit.paymentId,
        paymentMethod,
        cardProvider,
        phone: mpesaPhone.trim(),
        checkoutUrl: payInit.checkoutUrl,
        instructions: payInit.instructions,
        mode: payInit.mode,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Checkout error';
      Alert.alert('Checkout failed', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Pressable onPress={onBack} style={styles.backRow}>
        <Ionicons name="arrow-back" size={20} color={COLORS.text} />
        <Text style={styles.backText}>Back to Basket</Text>
      </Pressable>

      <Text style={styles.heading}>Checkout</Text>

      {/* Delivery Zone */}
      <Text style={styles.sectionTitle}>1. Delivery Zone (Nairobi)</Text>
      <View style={styles.zoneRow}>
        {DELIVERY_ZONES.map((z) => (
          <Pressable
            key={z}
            style={[styles.zoneCard, zone === z && styles.zoneCardActive]}
            onPress={() => setZone(z)}
          >
            <Text style={[styles.zoneName, zone === z && styles.zoneNameActive]}>{z}</Text>
            <Text style={styles.zoneFee}>{formatKes(zoneFees[z])}</Text>
          </Pressable>
        ))}
      </View>

      {/* Address */}
      <Text style={styles.sectionTitle}>2. Delivery Address &amp; Gate Notes</Text>
      <TextInput
        style={styles.textArea}
        placeholder="e.g. Ring Road Kilimani, Greenview Apartments, Block C, Apt 12"
        multiline
        numberOfLines={3}
        value={address}
        onChangeText={setAddress}
      />

      {/* Payment Method */}
      <Text style={styles.sectionTitle}>3. Payment Method</Text>
      <View style={styles.payList}>
        {PAYMENT_OPTIONS.map((opt) => {
          const active = paymentMethod === opt.id;
          return (
            <Pressable
              key={opt.id}
              style={[styles.payCard, active && styles.payCardActive]}
              onPress={() => setPaymentMethod(opt.id)}
            >
              <Ionicons
                name={opt.icon}
                size={22}
                color={active ? COLORS.primary : COLORS.textMuted}
              />
              <View style={styles.payInfo}>
                <Text style={[styles.payTitle, active && styles.payTitleActive]}>{opt.title}</Text>
                <Text style={styles.paySub}>{opt.subtitle}</Text>
              </View>
              <Ionicons
                name={active ? 'radio-button-on' : 'radio-button-off'}
                size={20}
                color={active ? COLORS.primary : COLORS.textMuted}
              />
            </Pressable>
          );
        })}
      </View>

      {paymentMethod === 'mpesa' && (
        <View style={styles.subBox}>
          <Text style={styles.subLabel}>M-Pesa Phone Number</Text>
          <TextInput
            style={styles.input}
            placeholder="0712 345 678"
            keyboardType="phone-pad"
            value={mpesaPhone}
            onChangeText={setMpesaPhone}
          />
        </View>
      )}

      {paymentMethod === 'card' && (
        <View style={styles.subBox}>
          <Text style={styles.subLabel}>Card Gateway</Text>
          <View style={styles.gatewayRow}>
            {(['paystack', 'intasend'] as const).map((gw) => (
              <Pressable
                key={gw}
                style={[styles.gwChip, cardProvider === gw && styles.gwChipActive]}
                onPress={() => setCardProvider(gw)}
              >
                <Text style={[styles.gwText, cardProvider === gw && styles.gwTextActive]}>
                  {gw === 'paystack' ? 'Paystack' : 'IntaSend'}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {/* Totals */}
      <View style={styles.totalsCard}>
        <View style={styles.totalLine}>
          <Text style={styles.totalLabel}>Fruits Subtotal ({items.length} items)</Text>
          <Text style={styles.totalVal}>{formatKes(subtotal)}</Text>
        </View>
        <View style={styles.totalLine}>
          <Text style={styles.totalLabel}>{zone} Delivery Fee</Text>
          <Text style={styles.totalVal}>{formatKes(deliveryFee)}</Text>
        </View>
        <View style={[styles.totalLine, styles.grandRow]}>
          <Text style={styles.grandLabel}>Total Payable</Text>
          <Text style={styles.grandVal}>{formatKes(totalPayable)}</Text>
        </View>
      </View>

      <Pressable style={styles.placeBtn} onPress={handlePlaceOrder} disabled={submitting}>
        {submitting ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.placeBtnText}>
            {paymentMethod === 'cod'
              ? `Confirm COD Order (${formatKes(totalPayable)})`
              : `Pay ${formatKes(totalPayable)}`}
          </Text>
        )}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 16, paddingBottom: 36 },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  backText: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  heading: { fontSize: 24, fontWeight: '800', color: COLORS.text, marginBottom: 16 },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.text,
    marginTop: 14,
    marginBottom: 8,
  },
  zoneRow: { flexDirection: 'row', gap: 8 },
  zoneCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
  },
  zoneCardActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryLight },
  zoneName: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  zoneNameActive: { color: COLORS.primaryDark },
  zoneFee: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  textArea: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    minHeight: 74,
    textAlignVertical: 'top',
    color: COLORS.text,
  },
  payList: { gap: 8 },
  payCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  payCardActive: { borderColor: COLORS.primary, backgroundColor: '#F0FDF4' },
  payInfo: { flex: 1 },
  payTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  payTitleActive: { color: COLORS.primaryDark },
  paySub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  subBox: {
    marginTop: 10,
    backgroundColor: COLORS.surface,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  subLabel: { fontSize: 12, fontWeight: '700', color: COLORS.text, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: COLORS.text,
  },
  gatewayRow: { flexDirection: 'row', gap: 8 },
  gwChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  gwChipActive: { backgroundColor: COLORS.primaryLight, borderColor: COLORS.primary },
  gwText: { fontSize: 13, fontWeight: '600', color: COLORS.textMuted },
  gwTextActive: { color: COLORS.primaryDark },
  totalsCard: {
    marginTop: 18,
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  totalLine: { flexDirection: 'row', justifyContent: 'space-between' },
  totalLabel: { fontSize: 13, color: COLORS.textMuted },
  totalVal: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  grandRow: { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 10, marginTop: 4 },
  grandLabel: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  grandVal: { fontSize: 18, fontWeight: '800', color: COLORS.primaryDark },
  placeBtn: {
    marginTop: 18,
    backgroundColor: COLORS.primary,
    paddingVertical: 16,
    borderRadius: 14,
    alignItems: 'center',
  },
  placeBtnText: { color: '#fff', fontSize: 16, fontWeight: '800' },
});
