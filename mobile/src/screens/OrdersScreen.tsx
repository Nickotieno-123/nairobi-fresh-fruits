import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { formatKes, type Order, type OrderStatus } from '@nairobi-fruits/shared';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { COLORS } from '../theme';
import type { InitiatedPaymentSession } from './CheckoutScreen';

interface OrdersScreenProps {
  onRequireAuth: () => void;
  onRetryPayment: (session: InitiatedPaymentSession) => void;
}

const STATUS_META: Record<OrderStatus, { label: string; bg: string; fg: string }> = {
  payment_failed: { label: 'Payment Failed', bg: COLORS.dangerLight, fg: COLORS.danger },
  placed: { label: 'Order Placed', bg: COLORS.primaryLight, fg: COLORS.primaryDark },
  packing: { label: 'Packing Fruits', bg: COLORS.warningLight, fg: '#92400E' },
  dispatched: { label: 'Rider Dispatched', bg: '#DBEAFE', fg: '#1D4ED8' },
  delivered: { label: 'Delivered', bg: COLORS.primaryLight, fg: COLORS.primaryDark },
  cancelled: { label: 'Cancelled', bg: '#E2E8F0', fg: COLORS.textMuted },
};

export function OrdersScreen({ onRequireAuth, onRetryPayment }: OrdersScreenProps) {
  const { session } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadOrders = useCallback(async () => {
    if (!session?.user) {
      setLoading(false);
      return;
    }

    const { data } = await supabase
      .from('orders')
      .select('*')
      .eq('customer_id', session.user.id)
      .order('created_at', { ascending: false });

    setOrders((data ?? []) as Order[]);
    setLoading(false);
    setRefreshing(false);
  }, [session?.user]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  if (!session?.user) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Sign in to track your fruit orders</Text>
        <Pressable style={styles.authBtn} onPress={onRequireAuth}>
          <Text style={styles.authBtnText}>Sign In / Create Account</Text>
        </Pressable>
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.list}
      data={orders}
      keyExtractor={(o) => o.id}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            loadOrders();
          }}
        />
      }
      ListEmptyComponent={
        <View style={styles.center}>
          <Text style={styles.muted}>No orders yet. Fresh fruits await!</Text>
        </View>
      }
      renderItem={({ item }) => {
        const meta = STATUS_META[item.order_status];
        const canRecover =
          item.order_status === 'payment_failed' ||
          (item.payment_method !== 'cod' && item.payment_status === 'pending');

        return (
          <View style={styles.card}>
            <View style={styles.cardTop}>
              <Text style={styles.orderId}>Order #{item.id.slice(0, 8).toUpperCase()}</Text>
              <View style={[styles.pill, { backgroundColor: meta.bg }]}>
                <Text style={[styles.pillText, { color: meta.fg }]}>{meta.label}</Text>
              </View>
            </View>

            <Text style={styles.zoneLine}>
              {item.delivery_zone} • {item.delivery_address}
            </Text>
            <View style={styles.bottomRow}>
              <Text style={styles.methodText}>
                {item.payment_method.toUpperCase()} ({item.payment_status})
              </Text>
              <Text style={styles.totalText}>{formatKes(Number(item.total_amount))}</Text>
            </View>

            {canRecover && (
              <Pressable
                style={styles.retryBtn}
                onPress={() =>
                  onRetryPayment({
                    orderId: item.id,
                    paymentMethod: item.payment_method,
                  })
                }
              >
                <Text style={styles.retryBtnText}>Retry or Switch Payment Method</Text>
              </Pressable>
            )}
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  list: { padding: 16, gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  title: { fontSize: 16, fontWeight: '700', color: COLORS.text, textAlign: 'center' },
  muted: { fontSize: 14, color: COLORS.textMuted },
  authBtn: {
    marginTop: 14,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
  },
  authBtnText: { color: '#fff', fontWeight: '700' },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderId: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillText: { fontSize: 11, fontWeight: '700' },
  zoneLine: { fontSize: 13, color: COLORS.textMuted, marginTop: 6 },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
  },
  methodText: { fontSize: 12, fontWeight: '600', color: COLORS.textMuted },
  totalText: { fontSize: 16, fontWeight: '800', color: COLORS.primaryDark },
  retryBtn: {
    marginTop: 12,
    backgroundColor: COLORS.accent,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  retryBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
