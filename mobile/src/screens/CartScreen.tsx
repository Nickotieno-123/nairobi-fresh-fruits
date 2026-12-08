import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { UNIT_LABELS, formatKes } from '@nairobi-fruits/shared';
import { useCart } from '../context/CartContext';
import { COLORS } from '../theme';

interface CartScreenProps {
  onCheckout: () => void;
  onBrowse: () => void;
}

export function CartScreen({ onCheckout, onBrowse }: CartScreenProps) {
  const { items, subtotal, addItem, setQuantity, removeItem, getStepForUnit } = useCart();

  if (items.length === 0) {
    return (
      <View style={styles.emptyWrap}>
        <Ionicons name="basket-outline" size={56} color={COLORS.textMuted} />
        <Text style={styles.emptyTitle}>Your fruit basket is empty</Text>
        <Text style={styles.emptySub}>
          Add farm-fresh mangoes, avocados, berries, or bananas to get started.
        </Text>
        <Pressable style={styles.browseBtn} onPress={onBrowse}>
          <Text style={styles.browseBtnText}>Browse Fresh Fruits</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.product.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => {
          const step = getStepForUnit(item.product.unit_type);
          const lineTotal = item.quantity * Number(item.product.current_selling_price);
          const maxStock = Number(item.product.total_stock_qty);

          return (
            <View style={styles.row}>
              <View style={styles.rowInfo}>
                <Text style={styles.name}>{item.product.name}</Text>
                <Text style={styles.unitPrice}>
                  {formatKes(Number(item.product.current_selling_price))}{' '}
                  {UNIT_LABELS[item.product.unit_type]}
                </Text>
                <Text style={styles.lineTotal}>{formatKes(lineTotal)}</Text>
              </View>

              <View style={styles.controls}>
                <View style={styles.stepper}>
                  <Pressable
                    style={styles.stepBtn}
                    onPress={() => setQuantity(item.product.id, item.quantity - step)}
                  >
                    <Ionicons name="remove" size={16} color={COLORS.primaryDark} />
                  </Pressable>
                  <Text style={styles.qtyText}>
                    {item.quantity} {item.product.unit_type}
                  </Text>
                  <Pressable
                    style={styles.stepBtn}
                    onPress={() => addItem(item.product, step)}
                    disabled={item.quantity >= maxStock}
                  >
                    <Ionicons name="add" size={16} color={COLORS.primaryDark} />
                  </Pressable>
                </View>

                <Pressable onPress={() => removeItem(item.product.id)} style={styles.trashBtn}>
                  <Ionicons name="trash-outline" size={18} color={COLORS.danger} />
                </Pressable>
              </View>
            </View>
          );
        }}
      />

      <View style={styles.footer}>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Basket Subtotal</Text>
          <Text style={styles.summaryVal}>{formatKes(subtotal)}</Text>
        </View>
        <Text style={styles.feeNote}>
          Delivery fee for Kileleshwa, Kilimani, or Lavington calculated at checkout.
        </Text>
        <Pressable style={styles.checkoutBtn} onPress={onCheckout}>
          <Text style={styles.checkoutText}>Proceed to Checkout</Text>
          <Ionicons name="arrow-forward" size={18} color="#fff" />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  list: { padding: 16, gap: 12 },
  row: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowInfo: { flex: 1, paddingRight: 10 },
  name: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  unitPrice: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  lineTotal: { fontSize: 14, fontWeight: '800', color: COLORS.primaryDark, marginTop: 6 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primaryLight,
    borderRadius: 10,
    padding: 4,
    gap: 8,
  },
  stepBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyText: { fontSize: 12, fontWeight: '700', color: COLORS.primaryDark },
  trashBtn: { padding: 6 },
  footer: {
    backgroundColor: COLORS.surface,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  summaryLabel: { fontSize: 15, fontWeight: '600', color: COLORS.textMuted },
  summaryVal: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  feeNote: { fontSize: 12, color: COLORS.textMuted, marginTop: 4, marginBottom: 14 },
  checkoutBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 15,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  checkoutText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  emptyWrap: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: COLORS.text, marginTop: 12 },
  emptySub: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center', marginTop: 6 },
  browseBtn: {
    marginTop: 18,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
  },
  browseBtnText: { color: '#fff', fontWeight: '700' },
});
