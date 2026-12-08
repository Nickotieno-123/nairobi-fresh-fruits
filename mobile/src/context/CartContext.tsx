import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Product, UnitType } from '@nairobi-fruits/shared';

const CART_STORAGE_KEY = '@nairobi_fresh_fruits_cart_v1';

export interface CartItem {
  product: Product;
  quantity: number;
}

interface CartContextValue {
  items: CartItem[];
  subtotal: number;
  itemCount: number;
  addItem: (product: Product, delta?: number) => void;
  setQuantity: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
  getStepForUnit: (unitType: UnitType) => number;
}

const CartContext = createContext<CartContextValue | undefined>(undefined);

export function getStepForUnit(unitType: UnitType): number {
  return unitType === 'kg' ? 0.5 : 1;
}

function roundQty(value: number): number {
  return Math.round(value * 100) / 100;
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(CART_STORAGE_KEY)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw) as CartItem[];
          if (Array.isArray(parsed)) setItems(parsed);
        }
      })
      .finally(() => setHydrated(true));
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    AsyncStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items)).catch(() => {});
  }, [items, hydrated]);

  const addItem = useCallback((product: Product, delta?: number) => {
    const step = delta ?? getStepForUnit(product.unit_type);
    setItems((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      const maxStock = Number(product.total_stock_qty);
      if (maxStock <= 0) return prev;

      if (!existing) {
        const initialQty = Math.min(step, maxStock);
        return [...prev, { product, quantity: roundQty(initialQty) }];
      }

      const nextQty = roundQty(Math.min(existing.quantity + step, maxStock));
      if (nextQty <= 0) {
        return prev.filter((i) => i.product.id !== product.id);
      }
      return prev.map((i) =>
        i.product.id === product.id ? { product, quantity: nextQty } : i,
      );
    });
  }, []);

  const setQuantity = useCallback((productId: string, quantity: number) => {
    const rounded = roundQty(quantity);
    setItems((prev) => {
      if (rounded <= 0) {
        return prev.filter((i) => i.product.id !== productId);
      }
      return prev.map((i) => {
        if (i.product.id !== productId) return i;
        const clamped = roundQty(Math.min(rounded, Number(i.product.total_stock_qty)));
        return { ...i, quantity: clamped };
      });
    });
  }, []);

  const removeItem = useCallback((productId: string) => {
    setItems((prev) => prev.filter((i) => i.product.id !== productId));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const subtotal = useMemo(
    () =>
      roundQty(
        items.reduce(
          (sum, item) => sum + item.quantity * Number(item.product.current_selling_price),
          0,
        ),
      ),
    [items],
  );

  const itemCount = useMemo(() => items.length, [items]);

  return (
    <CartContext.Provider
      value={{
        items,
        subtotal,
        itemCount,
        addItem,
        setQuantity,
        removeItem,
        clearCart,
        getStepForUnit,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
