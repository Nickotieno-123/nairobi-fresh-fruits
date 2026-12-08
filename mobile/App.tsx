import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { DeliveryZone } from '@nairobi-fruits/shared';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { CartProvider, useCart } from './src/context/CartContext';
import { isSupabaseConfigured } from './src/lib/supabase';
import { AuthScreen } from './src/screens/AuthScreen';
import { CartScreen } from './src/screens/CartScreen';
import { CheckoutScreen, type InitiatedPaymentSession } from './src/screens/CheckoutScreen';
import { OrdersScreen } from './src/screens/OrdersScreen';
import { PaymentStatusScreen } from './src/screens/PaymentStatusScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { StoreScreen } from './src/screens/StoreScreen';
import { COLORS } from './src/theme';

type TabKey = 'store' | 'cart' | 'orders' | 'profile';
type OverlayRoute =
  | { name: 'none' }
  | { name: 'auth' }
  | { name: 'checkout' }
  | { name: 'payment'; session: InitiatedPaymentSession };

function MainShell() {
  const { profile } = useAuth();
  const { itemCount } = useCart();

  const [tab, setTab] = useState<TabKey>('store');
  const [zone, setZone] = useState<DeliveryZone>('Kilimani');
  const [overlay, setOverlay] = useState<OverlayRoute>({ name: 'none' });

  useEffect(() => {
    if (profile?.delivery_zone) {
      setZone(profile.delivery_zone);
    }
  }, [profile?.delivery_zone]);

  if (overlay.name === 'auth') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <AuthScreen
          onSuccess={() => setOverlay({ name: 'none' })}
          onCancel={() => setOverlay({ name: 'none' })}
        />
      </SafeAreaView>
    );
  }

  if (overlay.name === 'checkout') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <CheckoutScreen
          initialZone={zone}
          onBack={() => setOverlay({ name: 'none' })}
          onRequireAuth={() => setOverlay({ name: 'auth' })}
          onPaymentSessionCreated={(session) =>
            setOverlay({ name: 'payment', session })
          }
          onCodConfirmed={() => {
            setOverlay({ name: 'none' });
            setTab('orders');
          }}
        />
      </SafeAreaView>
    );
  }

  if (overlay.name === 'payment') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <PaymentStatusScreen
          sessionInfo={overlay.session}
          onOrderConfirmed={() => {
            setOverlay({ name: 'none' });
            setTab('orders');
          }}
          onBackToOrders={() => {
            setOverlay({ name: 'none' });
            setTab('orders');
          }}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {!isSupabaseConfigured && (
        <View style={styles.envBanner}>
          <Text style={styles.envBannerText}>
            Set EXPO_PUBLIC_SUPABASE_URL &amp; EXPO_PUBLIC_SUPABASE_ANON_KEY in mobile/.env
          </Text>
        </View>
      )}

      <View style={styles.body}>
        {tab === 'store' && (
          <StoreScreen
            selectedZone={zone}
            onSelectZone={setZone}
            onOpenCart={() => setTab('cart')}
          />
        )}
        {tab === 'cart' && (
          <CartScreen
            onBrowse={() => setTab('store')}
            onCheckout={() => setOverlay({ name: 'checkout' })}
          />
        )}
        {tab === 'orders' && (
          <OrdersScreen
            onRequireAuth={() => setOverlay({ name: 'auth' })}
            onRetryPayment={(session) => setOverlay({ name: 'payment', session })}
          />
        )}
        {tab === 'profile' && (
          <ProfileScreen onRequireAuth={() => setOverlay({ name: 'auth' })} />
        )}
      </View>

      <View style={styles.tabBar}>
        <TabButton
          label="Fruits"
          icon="leaf-outline"
          activeIcon="leaf"
          active={tab === 'store'}
          onPress={() => setTab('store')}
        />
        <TabButton
          label="Basket"
          icon="basket-outline"
          activeIcon="basket"
          active={tab === 'cart'}
          badge={itemCount > 0 ? itemCount : undefined}
          onPress={() => setTab('cart')}
        />
        <TabButton
          label="Orders"
          icon="receipt-outline"
          activeIcon="receipt"
          active={tab === 'orders'}
          onPress={() => setTab('orders')}
        />
        <TabButton
          label="Account"
          icon="person-outline"
          activeIcon="person"
          active={tab === 'profile'}
          onPress={() => setTab('profile')}
        />
      </View>
    </SafeAreaView>
  );
}

function TabButton({
  label,
  icon,
  activeIcon,
  active,
  badge,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  active: boolean;
  badge?: number;
  onPress: () => void;
}) {
  return (
    <Pressable style={styles.tabItem} onPress={onPress}>
      <View style={styles.iconWrap}>
        <Ionicons
          name={active ? activeIcon : icon}
          size={22}
          color={active ? COLORS.primary : COLORS.textMuted}
        />
        {badge !== undefined && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        )}
      </View>
      <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{label}</Text>
    </Pressable>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <CartProvider>
          <StatusBar style="dark" />
          <MainShell />
        </CartProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  body: { flex: 1, backgroundColor: COLORS.bg },
  envBanner: {
    backgroundColor: COLORS.warningLight,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  envBannerText: { fontSize: 11, fontWeight: '600', color: '#92400E', textAlign: 'center' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingVertical: 8,
  },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  iconWrap: { position: 'relative' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -10,
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    minWidth: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  tabLabel: { fontSize: 11, fontWeight: '600', color: COLORS.textMuted, marginTop: 2 },
  tabLabelActive: { color: COLORS.primaryDark },
});
