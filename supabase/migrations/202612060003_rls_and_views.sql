-- ============================================================================
-- Migration 0003: Row Level Security (RLS), Profit/Alert Views & Auth Sync
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Role Helpers
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT role FROM public.users WHERE id = auth.uid() AND is_deleted = false;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(public.current_user_role() = 'admin', false);
$$;

CREATE OR REPLACE FUNCTION public.is_rider()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(public.current_user_role() = 'rider', false);
$$;

-- ----------------------------------------------------------------------------
-- Sync Supabase Auth Signups -> public.users
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.users (id, full_name, phone, email, role, delivery_zone)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', 'Fresh Fruit Customer'),
        COALESCE(NEW.phone, NEW.raw_user_meta_data->>'phone', 'pending-' || substr(NEW.id::text, 1, 8)),
        NEW.email,
        'customer'::public.user_role,
        CASE
            WHEN NEW.raw_user_meta_data->>'delivery_zone' IN ('Kileleshwa', 'Kilimani', 'Lavington')
            THEN (NEW.raw_user_meta_data->>'delivery_zone')::public.delivery_zone
            ELSE NULL
        END
    )
    ON CONFLICT (id) DO UPDATE
        SET email = COALESCE(EXCLUDED.email, public.users.email),
            full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.users.full_name);
    RETURN NEW;
END;
$$;

-- Note: Supabase hosts auth.users; attach trigger when running in Supabase environment
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users') THEN
        DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
        CREATE TRIGGER on_auth_user_created
            AFTER INSERT ON auth.users
            FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- App Store / Google Play Account Deletion Compliance RPC
-- Anonymizes PII while preserving order/financial ledger integrity
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid uuid := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    UPDATE public.users
       SET full_name     = 'Deleted User',
           phone         = 'deleted-' || substr(v_uid::text, 1, 12),
           email         = NULL,
           address_notes = NULL,
           sms_opt_in    = false,
           is_deleted    = true
     WHERE id = v_uid;
END;
$$;

-- ----------------------------------------------------------------------------
-- Operational & Analytics Views
-- ----------------------------------------------------------------------------

-- 1. Batches expiring within 48 hours (Admin Dashboard Alert)
CREATE OR REPLACE VIEW public.v_expiring_batches_48h AS
SELECT
    b.id AS batch_id,
    b.batch_code,
    b.product_id,
    p.name AS product_name,
    p.category,
    p.unit_type,
    p.current_selling_price,
    b.qty_initial,
    b.qty_remaining,
    b.unit_buying_price,
    ROUND(b.qty_remaining * b.unit_buying_price, 2) AS stock_value_at_cost,
    b.received_date,
    b.expiry_date,
    (b.expiry_date - CURRENT_DATE) AS days_until_expiry,
    b.status
FROM public.inventory_batches b
JOIN public.products p ON p.id = b.product_id
WHERE b.qty_remaining > 0
  AND b.expiry_date <= (CURRENT_DATE + 2)
  AND b.status IN ('active', 'expiring_soon', 'expired')
ORDER BY b.expiry_date ASC, b.qty_remaining DESC;

-- 2. Low-Stock Alerts (healthy non-expired total_stock_qty <= low_stock_threshold)
CREATE OR REPLACE VIEW public.v_low_stock_alerts AS
SELECT
    p.id AS product_id,
    p.name AS product_name,
    p.category,
    p.unit_type,
    p.total_stock_qty,
    p.low_stock_threshold,
    p.current_selling_price,
    s.id AS supplier_id,
    s.name AS supplier_name,
    s.phone AS supplier_phone,
    s.produce_specialty
FROM public.products p
JOIN public.suppliers s ON s.id = p.supplier_id
WHERE p.is_active = true
  AND p.total_stock_qty <= p.low_stock_threshold
ORDER BY (p.total_stock_qty - p.low_stock_threshold) ASC;

-- 3. Daily Profit, Revenue, COGS & Wastage Summary
CREATE OR REPLACE VIEW public.v_daily_profit_summary AS
WITH daily_orders AS (
    SELECT
        date_trunc('day', created_at AT TIME ZONE 'Africa/Nairobi')::date AS report_date,
        COUNT(*) AS order_count,
        COALESCE(SUM(subtotal), 0.00) AS gross_product_revenue,
        COALESCE(SUM(delivery_fee), 0.00) AS delivery_fees_collected,
        COALESCE(SUM(total_amount), 0.00) AS total_revenue,
        COALESCE(SUM(total_cost), 0.00) AS total_cogs,
        COALESCE(SUM(delivery_cost), 0.00) AS total_delivery_cost,
        COALESCE(SUM(net_profit), 0.00) AS order_net_profit
    FROM public.orders
    WHERE order_status <> 'cancelled'
      AND (payment_status = 'paid' OR (payment_method = 'cod' AND order_status = 'delivered'))
    GROUP BY 1
),
daily_wastage AS (
    SELECT
        date_trunc('day', logged_at AT TIME ZONE 'Africa/Nairobi')::date AS report_date,
        COALESCE(SUM(qty_spoiled), 0.00) AS total_qty_spoiled,
        COALESCE(SUM(cost_loss), 0.00) AS total_wastage_loss
    FROM public.wastage_logs
    GROUP BY 1
)
SELECT
    COALESCE(o.report_date, w.report_date) AS report_date,
    COALESCE(o.order_count, 0) AS order_count,
    COALESCE(o.gross_product_revenue, 0.00) AS gross_product_revenue,
    COALESCE(o.delivery_fees_collected, 0.00) AS delivery_fees_collected,
    COALESCE(o.total_revenue, 0.00) AS total_revenue,
    COALESCE(o.total_cogs, 0.00) AS total_cogs,
    COALESCE(o.total_delivery_cost, 0.00) AS total_delivery_cost,
    COALESCE(o.order_net_profit, 0.00) AS order_net_profit,
    COALESCE(w.total_qty_spoiled, 0.00) AS total_qty_spoiled,
    COALESCE(w.total_wastage_loss, 0.00) AS total_wastage_loss,
    ROUND(COALESCE(o.order_net_profit, 0.00) - COALESCE(w.total_wastage_loss, 0.00), 2) AS net_profit_after_wastage
FROM daily_orders o
FULL OUTER JOIN daily_wastage w ON o.report_date = w.report_date
ORDER BY report_date DESC;

-- ----------------------------------------------------------------------------
-- Enable RLS Across All Tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wastage_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zone_configs ENABLE ROW LEVEL SECURITY;

-- Users policies
DROP POLICY IF EXISTS users_select_own_or_admin ON public.users;
CREATE POLICY users_select_own_or_admin ON public.users
    FOR SELECT USING (
        id = auth.uid()
        OR public.is_admin()
        OR (
            public.is_rider()
            AND EXISTS (
                SELECT 1
                  FROM public.orders o
                 WHERE o.customer_id = users.id
                   AND o.rider_id = auth.uid()
            )
        )
    );

DROP POLICY IF EXISTS users_update_own_or_admin ON public.users;
CREATE POLICY users_update_own_or_admin ON public.users
    FOR UPDATE USING (id = auth.uid() OR public.is_admin())
    WITH CHECK (
        public.is_admin()
        OR (id = auth.uid() AND role = public.current_user_role())
    );

DROP POLICY IF EXISTS users_insert_admin ON public.users;
CREATE POLICY users_insert_admin ON public.users
    FOR INSERT WITH CHECK (public.is_admin() OR (id = auth.uid() AND role = 'customer'));

-- Zone configs: readable by everyone, writable by admin
DROP POLICY IF EXISTS zone_configs_read_all ON public.zone_configs;
CREATE POLICY zone_configs_read_all ON public.zone_configs
    FOR SELECT USING (true);

DROP POLICY IF EXISTS zone_configs_admin_write ON public.zone_configs;
CREATE POLICY zone_configs_admin_write ON public.zone_configs
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Suppliers: admin only
DROP POLICY IF EXISTS suppliers_admin_all ON public.suppliers;
CREATE POLICY suppliers_admin_all ON public.suppliers
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Products: public read for active products, full admin access
DROP POLICY IF EXISTS products_read_active_or_admin ON public.products;
CREATE POLICY products_read_active_or_admin ON public.products
    FOR SELECT USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS products_admin_write ON public.products;
CREATE POLICY products_admin_write ON public.products
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Purchases, Inventory Batches, Wastage Logs, SMS Logs: admin only
DROP POLICY IF EXISTS purchases_admin_all ON public.purchases;
CREATE POLICY purchases_admin_all ON public.purchases
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS batches_admin_all ON public.inventory_batches;
CREATE POLICY batches_admin_all ON public.inventory_batches
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS wastage_admin_all ON public.wastage_logs;
CREATE POLICY wastage_admin_all ON public.wastage_logs
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS sms_logs_admin_all ON public.sms_logs;
CREATE POLICY sms_logs_admin_all ON public.sms_logs
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Orders: Customer owns theirs, Rider reads/updates assigned orders, Admin full access
DROP POLICY IF EXISTS orders_select_policy ON public.orders;
CREATE POLICY orders_select_policy ON public.orders
    FOR SELECT USING (
        customer_id = auth.uid()
        OR rider_id = auth.uid()
        OR public.is_admin()
    );

DROP POLICY IF EXISTS orders_admin_all ON public.orders;
CREATE POLICY orders_admin_all ON public.orders
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS orders_rider_update_assigned ON public.orders;
CREATE POLICY orders_rider_update_assigned ON public.orders
    FOR UPDATE USING (
        public.is_rider()
        AND rider_id = auth.uid()
        AND order_status = 'dispatched'
    )
    WITH CHECK (
        public.is_rider()
        AND rider_id = auth.uid()
        AND order_status = 'delivered'
    );

-- Order Items: readable by order owner, assigned rider, or admin
DROP POLICY IF EXISTS order_items_select_policy ON public.order_items;
CREATE POLICY order_items_select_policy ON public.order_items
    FOR SELECT USING (
        public.is_admin()
        OR EXISTS (
            SELECT 1 FROM public.orders o
             WHERE o.id = order_items.order_id
               AND (o.customer_id = auth.uid() OR o.rider_id = auth.uid())
        )
    );

DROP POLICY IF EXISTS order_items_admin_all ON public.order_items;
CREATE POLICY order_items_admin_all ON public.order_items
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Payments: readable by order owner or admin; writable by admin / service_role
DROP POLICY IF EXISTS payments_select_policy ON public.payments;
CREATE POLICY payments_select_policy ON public.payments
    FOR SELECT USING (
        public.is_admin()
        OR EXISTS (
            SELECT 1 FROM public.orders o
             WHERE o.id = payments.order_id
               AND o.customer_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS payments_admin_all ON public.payments;
CREATE POLICY payments_admin_all ON public.payments
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- Function Execute Permissions (Lock down internal FEFO RPCs)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.deduct_inventory_fefo(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.restore_inventory_for_cancelled_order(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_product_total_stock(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.refresh_batch_expiry_statuses() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_checkout_order(uuid, public.delivery_zone, text, public.payment_method, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.switch_order_payment_method(uuid, public.payment_method) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;
