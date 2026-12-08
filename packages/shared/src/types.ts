export type UserRole = 'customer' | 'admin' | 'supplier' | 'rider';

export type DeliveryZone = 'Kileleshwa' | 'Kilimani' | 'Lavington';

export type UnitType = 'kg' | '500g' | 'bunch' | 'piece' | 'punnet';

export type BatchStatus = 'active' | 'expiring_soon' | 'expired' | 'depleted';

export type WastageReason = 'expired' | 'damaged' | 'quality_reject';

export type PaymentMethod = 'mpesa' | 'card' | 'paypal' | 'cod';

export type PaymentStatus = 'pending' | 'paid' | 'failed';

export type OrderStatus =
  | 'payment_failed'
  | 'placed'
  | 'packing'
  | 'dispatched'
  | 'delivered'
  | 'cancelled';

export type PaymentProvider = 'intasend' | 'paystack' | 'paypal' | 'cod';

export type SmsPurpose =
  | 'new_stock_alert'
  | 'clearance_promo'
  | 'order_update'
  | 'supplier_reorder';

export interface UserProfile {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  role: UserRole;
  delivery_zone: DeliveryZone | null;
  address_notes: string | null;
  sms_opt_in: boolean;
  is_deleted: boolean;
  loyalty_points: number;
  created_at: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  produce_specialty: string;
  notes: string | null;
  created_at: string;
}

export interface Product {
  id: string;
  supplier_id: string;
  name: string;
  category: string;
  unit_type: UnitType;
  default_shelf_life_days: number;
  image_url: string | null;
  current_selling_price: number;
  total_stock_qty: number;
  low_stock_threshold: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface InventoryBatch {
  id: string;
  product_id: string;
  purchase_id: string | null;
  batch_code: string;
  qty_initial: number;
  qty_remaining: number;
  unit_buying_price: number;
  received_date: string;
  expiry_date: string;
  status: BatchStatus;
  created_at: string;
}

export interface Order {
  id: string;
  customer_id: string;
  rider_id: string | null;
  delivery_zone: DeliveryZone;
  delivery_address: string;
  delivery_fee: number;
  delivery_cost: number;
  subtotal: number;
  total_amount: number;
  total_cost: number;
  net_profit: number;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  order_status: OrderStatus;
  stock_deducted: boolean;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  batch_id: string | null;
  quantity: number;
  unit_buying_price: number;
  unit_selling_price: number;
}

export interface WastageLog {
  id: string;
  product_id: string;
  batch_id: string;
  qty_spoiled: number;
  cost_loss: number;
  reason: WastageReason;
  notes: string | null;
  logged_at: string;
}

export interface Purchase {
  id: string;
  supplier_id: string;
  product_id: string;
  qty_added: number;
  unit_buying_price: number;
  total_cost: number;
  expiry_date: string;
  created_at: string;
}

export interface SmsLog {
  id: string;
  recipient_phone: string;
  message_body: string;
  purpose: SmsPurpose;
  status: string;
  provider_message_id: string | null;
  created_at: string;
}

export interface ExpiringBatch48h {
  batch_id: string;
  batch_code: string;
  product_id: string;
  product_name: string;
  category: string;
  unit_type: UnitType;
  current_selling_price: number;
  qty_initial: number;
  qty_remaining: number;
  unit_buying_price: number;
  stock_value_at_cost: number;
  received_date: string;
  expiry_date: string;
  days_until_expiry: number;
  status: BatchStatus;
}

export interface LowStockAlert {
  product_id: string;
  product_name: string;
  category: string;
  unit_type: UnitType;
  total_stock_qty: number;
  low_stock_threshold: number;
  current_selling_price: number;
  supplier_id: string;
  supplier_name: string;
  supplier_phone: string;
  produce_specialty: string;
}

export interface DailyProfitSummary {
  report_date: string;
  order_count: number;
  gross_product_revenue: number;
  delivery_fees_collected: number;
  total_revenue: number;
  total_cogs: number;
  total_delivery_cost: number;
  order_net_profit: number;
  total_qty_spoiled: number;
  total_wastage_loss: number;
  net_profit_after_wastage: number;
}
