import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  DELIVERY_ZONES,
  UNIT_LABELS,
  formatKes,
  type DeliveryZone,
  type Product,
} from '@nairobi-fruits/shared';
import { useCart } from '../context/CartContext';
import { supabase } from '../lib/supabase';
import { COLORS } from '../theme';

interface StoreScreenProps {
  selectedZone: DeliveryZone;
  onSelectZone: (zone: DeliveryZone) => void;
  onOpenCart: () => void;
}

export function StoreScreen({ selectedZone, onSelectZone, onOpenCart }: StoreScreenProps) {
  const { items: cartItems, subtotal, addItem, setQuantity, getStepForUnit } = useCart();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchProducts = useCallback(async () => {
    setErrorMsg(null);
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (error) {
      setErrorMsg(error.message);
    } else {
      setProducts((data ?? []) as Product[]);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(products.map((p) => p.category))).sort();
    return ['All', ...unique];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catMatch = selectedCategory === 'All' || p.category === selectedCategory;
      const textMatch =
        !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
      return catMatch && textMatch;
    });
  }, [products, selectedCategory, search]);

  const getCartQty = (productId: string) =>
    cartItems.find((i) => i.product.id === productId)?.quantity ?? 0;

  return (
    <View style={styles.container}>
      {/* Delivery Zone Bar */}
      <View style={styles.topBar}>
        <View>
          <Text style={styles.deliverLabel}>DELIVERING TO</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.zoneScroll}>
            {DELIVERY_ZONES.map((zone) => (
              <Pressable
                key={zone}
                onPress={() => onSelectZone(zone)}
                style={[styles.zonePill, selectedZone === zone && styles.zonePillActive]}
              >
                <Ionicons
                  name="location"
                  size={12}
                  color={selectedZone === zone ? '#fff' : COLORS.primaryDark}
                />
                <Text
                  style={[
                    styles.zonePillText,
                    selectedZone === zone && styles.zonePillTextActive,
                  ]}
                >
                  {zone}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </View>

      {/* Search */}
      <View style={styles.searchWrap}>
        <Ionicons name="search" size={18} color={COLORS.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search mangoes, avocados, berries..."
          placeholderTextColor={COLORS.textMuted}
          value={search}
          onChangeText={setSearch}
        />
        {search.length > 0 && (
          <Pressable onPress={() => setSearch('')}>
            <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
          </Pressable>
        )}
      </View>

      {/* Categories */}
      <View style={styles.catContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.catList}
        >
          {categories.map((cat) => (
            <Pressable
              key={cat}
              onPress={() => setSelectedCategory(cat)}
              style={[styles.catChip, selectedCategory === cat && styles.catChipActive]}
            >
              <Text
                style={[styles.catText, selectedCategory === cat && styles.catTextActive]}
              >
                {cat}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.mutedText}>Loading fresh produce...</Text>
        </View>
      ) : errorMsg ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{errorMsg}</Text>
          <Pressable style={styles.retryBtn} onPress={fetchProducts}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={filteredProducts}
          keyExtractor={(item) => item.id}
          numColumns={2}
          columnWrapperStyle={styles.gridRow}
          contentContainerStyle={styles.gridContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                fetchProducts();
              }}
              tintColor={COLORS.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={styles.mutedText}>No fruits match your filter.</Text>
            </View>
          }
          renderItem={({ item }) => {
            const qty = getCartQty(item.id);
            const step = getStepForUnit(item.unit_type);
            const stock = Number(item.total_stock_qty);
            const outOfStock = stock <= 0;
            const lowStock = stock > 0 && stock <= Number(item.low_stock_threshold);

            return (
              <View style={styles.card}>
                <View style={styles.imageWrap}>
                  {item.image_url ? (
                    <Image source={{ uri: item.image_url }} style={styles.image} />
                  ) : (
                    <View style={[styles.image, styles.imagePlaceholder]}>
                      <Ionicons name="leaf" size={32} color={COLORS.primary} />
                    </View>
                  )}
                  {outOfStock ? (
                    <View style={[styles.stockBadge, { backgroundColor: COLORS.danger }]}>
                      <Text style={styles.stockBadgeText}>Sold Out</Text>
                    </View>
                  ) : lowStock ? (
                    <View style={[styles.stockBadge, { backgroundColor: COLORS.accent }]}>
                      <Text style={styles.stockBadgeText}>Few Left</Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.cardBody}>
                  <Text style={styles.catLabel}>{item.category}</Text>
                  <Text style={styles.productName} numberOfLines={2}>
                    {item.name}
                  </Text>
                  <Text style={styles.priceText}>
                    {formatKes(Number(item.current_selling_price))}{' '}
                    <Text style={styles.unitText}>{UNIT_LABELS[item.unit_type]}</Text>
                  </Text>
                  <Text style={styles.stockSub}>
                    {stock} {item.unit_type} available
                  </Text>

                  {outOfStock ? (
                    <View style={styles.disabledBtn}>
                      <Text style={styles.disabledBtnText}>Out of Stock</Text>
                    </View>
                  ) : qty === 0 ? (
                    <Pressable style={styles.addBtn} onPress={() => addItem(item)}>
                      <Ionicons name="add" size={16} color="#fff" />
                      <Text style={styles.addBtnText}>
                        Add {step} {item.unit_type}
                      </Text>
                    </Pressable>
                  ) : (
                    <View style={styles.stepper}>
                      <Pressable
                        style={styles.stepBtn}
                        onPress={() => setQuantity(item.id, qty - step)}
                      >
                        <Ionicons name="remove" size={16} color={COLORS.primaryDark} />
                      </Pressable>
                      <Text style={styles.stepQty}>
                        {qty} {item.unit_type}
                      </Text>
                      <Pressable
                        style={styles.stepBtn}
                        onPress={() => addItem(item, step)}
                        disabled={qty >= stock}
                      >
                        <Ionicons name="add" size={16} color={COLORS.primaryDark} />
                      </Pressable>
                    </View>
                  )}
                </View>
              </View>
            );
          }}
        />
      )}

      {/* Floating Cart Bar */}
      {cartItems.length > 0 && (
        <Pressable style={styles.cartBanner} onPress={onOpenCart}>
          <View style={styles.cartBannerLeft}>
            <View style={styles.cartCountPill}>
              <Text style={styles.cartCountText}>{cartItems.length}</Text>
            </View>
            <Text style={styles.cartBannerTitle}>View Basket</Text>
          </View>
          <Text style={styles.cartBannerTotal}>{formatKes(subtotal)}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  topBar: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  deliverLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: COLORS.textMuted,
    marginBottom: 6,
  },
  zoneScroll: { flexDirection: 'row' },
  zonePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
    marginRight: 8,
  },
  zonePillActive: { backgroundColor: COLORS.primary },
  zonePillText: { fontSize: 12, fontWeight: '700', color: COLORS.primaryDark },
  zonePillTextActive: { color: '#fff' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    marginHorizontal: 16,
    marginTop: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    height: 44,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: COLORS.text },
  catContainer: { marginTop: 10, marginBottom: 4 },
  catList: { paddingHorizontal: 16, gap: 8 },
  catChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  catChipActive: { backgroundColor: COLORS.text, borderColor: COLORS.text },
  catText: { fontSize: 12, fontWeight: '600', color: COLORS.textMuted },
  catTextActive: { color: '#fff' },
  gridContent: { padding: 12, paddingBottom: 92 },
  gridRow: { gap: 12, marginBottom: 12 },
  card: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  imageWrap: { position: 'relative' },
  image: { width: '100%', height: 118, backgroundColor: '#E2E8F0' },
  imagePlaceholder: { alignItems: 'center', justifyContent: 'center' },
  stockBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  stockBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  cardBody: { padding: 10, flex: 1, justifyContent: 'space-between' },
  catLabel: { fontSize: 10, fontWeight: '700', color: COLORS.primary, textTransform: 'uppercase' },
  productName: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 2, minHeight: 36 },
  priceText: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginTop: 4 },
  unitText: { fontSize: 11, fontWeight: '500', color: COLORS.textMuted },
  stockSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2, marginBottom: 8 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: COLORS.primary,
    paddingVertical: 9,
    borderRadius: 10,
  },
  addBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  disabledBtn: {
    backgroundColor: '#E2E8F0',
    paddingVertical: 9,
    borderRadius: 10,
    alignItems: 'center',
  },
  disabledBtnText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600' },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.primaryLight,
    borderRadius: 10,
    padding: 4,
  },
  stepBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepQty: { fontSize: 12, fontWeight: '700', color: COLORS.primaryDark },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  mutedText: { color: COLORS.textMuted, marginTop: 8, fontSize: 14 },
  errorText: { color: COLORS.danger, textAlign: 'center', marginBottom: 12 },
  retryBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryText: { color: '#fff', fontWeight: '700' },
  cartBanner: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 14,
    backgroundColor: COLORS.primaryDark,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  cartBannerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cartCountPill: {
    backgroundColor: COLORS.accent,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  cartCountText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  cartBannerTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  cartBannerTotal: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
