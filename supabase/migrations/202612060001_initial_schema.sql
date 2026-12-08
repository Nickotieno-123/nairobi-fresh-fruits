-- ============================================================================
-- Migration 0001: Initial Schema for Nairobi Fresh Fruit Delivery Platform
-- Zones: Kileleshwa, Kilimani, Lavington
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- Domain Enums
-- ----------------------------------------------------------------------------
DO $$ BEGIN
    CREATE TYPE public.user_role AS ENUM ('customer', 'admin', 'supplier', 'rider');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.delivery_zone AS ENUM ('Kileleshwa', 'Kilimani', 'Lavington');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.unit_type AS ENUM ('kg', '500g', 'bunch', 'piece', 'punnet');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.batch_status AS ENUM ('active', 'expiring_soon', 'expired', 'depleted');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.wastage_reason AS ENUM ('expired', 'damaged', 'quality_reject');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.payment_method AS ENUM ('mpesa', 'card', 'paypal', 'cod');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.payment_status AS ENUM ('pending', 'paid', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.order_status AS ENUM (
        'payment_failed',
        'placed',
        'packing',
        'dispatched',
        'delivered',
        'cancelled'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.payment_provider AS ENUM ('intasend', 'paystack', 'paypal', 'cod');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.sms_purpose AS ENUM (
        'new_stock_alert',
        'clearance_promo',
        'order_update',
        'supplier_reorder'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- 1. Users (Customers, Admins, Suppliers, Riders)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name       text NOT NULL,
    phone           text NOT NULL,
    email           text,
    role            public.user_role NOT NULL DEFAULT 'customer',
    delivery_zone   public.delivery_zone,
    address_notes   text,
    sms_opt_in      boolean NOT NULL DEFAULT true,
    is_deleted      boolean NOT NULL DEFAULT false,
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_unique ON public.users (phone) WHERE is_deleted = false;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON public.users (lower(email)) WHERE email IS NOT NULL AND is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_users_role_zone ON public.users (role, delivery_zone);

-- ----------------------------------------------------------------------------
-- 2. Suppliers
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.suppliers (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name                text NOT NULL,
    phone               text NOT NULL,
    produce_specialty   text NOT NULL,
    notes               text,
    created_at          timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 3. Products (Single-store Fresh Fruit Catalog)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    supplier_id             uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
    name                    text NOT NULL,
    category                text NOT NULL,
    unit_type               public.unit_type NOT NULL DEFAULT 'kg',
    default_shelf_life_days integer NOT NULL DEFAULT 5 CHECK (default_shelf_life_days > 0),
    image_url               text,
    current_selling_price   numeric(10,2) NOT NULL CHECK (current_selling_price >= 0),
    total_stock_qty         numeric(10,2) NOT NULL DEFAULT 0.00 CHECK (total_stock_qty >= 0),
    low_stock_threshold     numeric(10,2) NOT NULL DEFAULT 5.00 CHECK (low_stock_threshold >= 0),
    is_active               boolean NOT NULL DEFAULT true,
    created_at              timestamptz NOT NULL DEFAULT now(),
    updated_at              timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_category_active ON public.products (category, is_active);
CREATE INDEX IF NOT EXISTS idx_products_supplier ON public.products (supplier_id);

-- ----------------------------------------------------------------------------
-- 4. Purchases (Supplier Bulk Restocks)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchases (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    supplier_id         uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
    product_id          uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    qty_added           numeric(10,2) NOT NULL CHECK (qty_added > 0),
    unit_buying_price   numeric(10,2) NOT NULL CHECK (unit_buying_price >= 0),
    total_cost          numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (total_cost >= 0),
    expiry_date         date NOT NULL,
    created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_purchases_product ON public.purchases (product_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Inventory Batches (FEFO Perishability Tracking)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_batches (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id          uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    purchase_id         uuid REFERENCES public.purchases(id) ON DELETE SET NULL,
    batch_code          text NOT NULL UNIQUE,
    qty_initial         numeric(10,2) NOT NULL CHECK (qty_initial > 0),
    qty_remaining       numeric(10,2) NOT NULL CHECK (qty_remaining >= 0),
    unit_buying_price   numeric(10,2) NOT NULL CHECK (unit_buying_price >= 0),
    received_date       date NOT NULL DEFAULT CURRENT_DATE,
    expiry_date         date NOT NULL,
    status              public.batch_status NOT NULL DEFAULT 'active',
    created_at          timestamptz NOT NULL DEFAULT now()
);

-- Critical index for FEFO (earliest expiry_date first among active/expiring_soon batches)
CREATE INDEX IF NOT EXISTS idx_batches_fefo
    ON public.inventory_batches (product_id, expiry_date ASC, received_date ASC, created_at ASC)
    WHERE status IN ('active', 'expiring_soon') AND qty_remaining > 0;

-- ----------------------------------------------------------------------------
-- 6. Wastage Logs (Spoilage & Quality Rejects)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wastage_logs (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id  uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    batch_id    uuid NOT NULL REFERENCES public.inventory_batches(id) ON DELETE RESTRICT,
    qty_spoiled numeric(10,2) NOT NULL CHECK (qty_spoiled > 0),
    cost_loss   numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (cost_loss >= 0),
    reason      public.wastage_reason NOT NULL,
    notes       text,
    logged_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wastage_logs_logged_at ON public.wastage_logs (logged_at DESC);
CREATE INDEX IF NOT EXISTS idx_wastage_logs_batch ON public.wastage_logs (batch_id);

-- ----------------------------------------------------------------------------
-- 7. Orders
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id         uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    rider_id            uuid REFERENCES public.users(id) ON DELETE SET NULL,
    delivery_zone       public.delivery_zone NOT NULL,
    delivery_address    text NOT NULL,
    delivery_fee        numeric(10,2) NOT NULL DEFAULT 0.00 CHECK (delivery_fee >= 0),
    delivery_cost       numeric(10,2) NOT NULL DEFAULT 0.00 CHECK (delivery_cost >= 0),
    subtotal            numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (subtotal >= 0),
    total_amount        numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (total_amount >= 0),
    total_cost          numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (total_cost >= 0),
    net_profit          numeric(12,2) NOT NULL DEFAULT 0.00,
    payment_method      public.payment_method NOT NULL,
    payment_status      public.payment_status NOT NULL DEFAULT 'pending',
    order_status        public.order_status NOT NULL DEFAULT 'placed',
    stock_deducted      boolean NOT NULL DEFAULT false,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_customer ON public.orders (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_rider_status ON public.orders (rider_id, order_status);
CREATE INDEX IF NOT EXISTS idx_orders_status_created ON public.orders (order_status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 8. Order Items (batch_id populated on FEFO deduction)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_items (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id            uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    product_id          uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    batch_id            uuid REFERENCES public.inventory_batches(id) ON DELETE RESTRICT,
    quantity            numeric(10,2) NOT NULL CHECK (quantity > 0),
    unit_buying_price   numeric(10,2) NOT NULL DEFAULT 0.00 CHECK (unit_buying_price >= 0),
    unit_selling_price  numeric(10,2) NOT NULL CHECK (unit_selling_price >= 0)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_batch ON public.order_items (batch_id);

-- ----------------------------------------------------------------------------
-- 9. Payments (M-Pesa / IntaSend / Paystack / PayPal / COD)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id            uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    provider            public.payment_provider NOT NULL,
    provider_reference  text,
    amount_kes          numeric(12,2) NOT NULL CHECK (amount_kes >= 0),
    currency            text NOT NULL DEFAULT 'KES',
    raw_webhook_payload jsonb,
    status              public.payment_status NOT NULL DEFAULT 'pending',
    created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_provider_ref
    ON public.payments (provider, provider_reference)
    WHERE provider_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payments_order ON public.payments (order_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 10. SMS Logs (Africa's Talking Bulk & Transactional SMS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sms_logs (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_phone     text NOT NULL,
    message_body        text NOT NULL,
    purpose             public.sms_purpose NOT NULL,
    status              text NOT NULL DEFAULT 'queued',
    provider_message_id text,
    created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sms_logs_purpose_created ON public.sms_logs (purpose, created_at DESC);

-- ----------------------------------------------------------------------------
-- Zone Delivery Fee Configuration Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.zone_configs (
    zone            public.delivery_zone PRIMARY KEY,
    delivery_fee    numeric(10,2) NOT NULL CHECK (delivery_fee >= 0),
    rider_payout    numeric(10,2) NOT NULL CHECK (rider_payout >= 0),
    is_active       boolean NOT NULL DEFAULT true
);
