-- ============================================================================
-- Migration 0002: FEFO Inventory Engine, Stock Sync, Profit & Wastage Triggers
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helper: Maintain updated_at
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
    BEFORE UPDATE ON public.products
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
    BEFORE UPDATE ON public.orders
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 1. Inventory Batch Status Normalization (48-hour expiry window)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_batch_status()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.qty_remaining <= 0 THEN
        NEW.qty_remaining := 0.00;
        NEW.status := 'depleted';
    ELSIF NEW.expiry_date < CURRENT_DATE THEN
        NEW.status := 'expired';
    ELSIF NEW.expiry_date <= (CURRENT_DATE + 2) THEN
        -- Within 48 hours of expiry
        NEW.status := 'expiring_soon';
    ELSE
        NEW.status := 'active';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_batches_normalize_status ON public.inventory_batches;
CREATE TRIGGER trg_batches_normalize_status
    BEFORE INSERT OR UPDATE OF qty_remaining, expiry_date ON public.inventory_batches
    FOR EACH ROW EXECUTE FUNCTION public.normalize_batch_status();

-- ----------------------------------------------------------------------------
-- 2. Sync products.total_stock_qty from healthy (non-expired) batches
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_product_total_stock(p_product_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_healthy_qty numeric(10,2);
BEGIN
    SELECT COALESCE(SUM(qty_remaining), 0.00)::numeric(10,2)
      INTO v_healthy_qty
      FROM public.inventory_batches
     WHERE product_id = p_product_id
       AND status IN ('active', 'expiring_soon')
       AND expiry_date >= CURRENT_DATE
       AND qty_remaining > 0;

    UPDATE public.products
       SET total_stock_qty = v_healthy_qty
     WHERE id = p_product_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_batches_sync_product_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM public.sync_product_total_stock(OLD.product_id);
        RETURN OLD;
    END IF;

    PERFORM public.sync_product_total_stock(NEW.product_id);
    IF TG_OP = 'UPDATE' AND OLD.product_id <> NEW.product_id THEN
        PERFORM public.sync_product_total_stock(OLD.product_id);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_batches_sync_stock ON public.inventory_batches;
CREATE TRIGGER trg_batches_sync_stock
    AFTER INSERT OR UPDATE OR DELETE ON public.inventory_batches
    FOR EACH ROW EXECUTE FUNCTION public.trg_batches_sync_product_stock();

-- ----------------------------------------------------------------------------
-- 3. Purchases -> Automatic Inventory Batch Creation
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_purchases_prepare()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_shelf_life integer;
BEGIN
    NEW.total_cost := ROUND(NEW.qty_added * NEW.unit_buying_price, 2);

    IF NEW.expiry_date IS NULL THEN
        SELECT default_shelf_life_days
          INTO v_shelf_life
          FROM public.products
         WHERE id = NEW.product_id;

        NEW.expiry_date := CURRENT_DATE + COALESCE(v_shelf_life, 5);
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_purchases_before_insert ON public.purchases;
CREATE TRIGGER trg_purchases_before_insert
    BEFORE INSERT ON public.purchases
    FOR EACH ROW EXECUTE FUNCTION public.trg_purchases_prepare();

CREATE OR REPLACE FUNCTION public.trg_purchases_create_batch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_batch_code text;
BEGIN
    v_batch_code := 'BATCH-' || to_char(CURRENT_DATE, 'YYYYMMDD') || '-' ||
                    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

    INSERT INTO public.inventory_batches (
        product_id,
        purchase_id,
        batch_code,
        qty_initial,
        qty_remaining,
        unit_buying_price,
        received_date,
        expiry_date
    ) VALUES (
        NEW.product_id,
        NEW.id,
        v_batch_code,
        NEW.qty_added,
        NEW.qty_added,
        NEW.unit_buying_price,
        CURRENT_DATE,
        NEW.expiry_date
    );

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_purchases_after_insert ON public.purchases;
CREATE TRIGGER trg_purchases_after_insert
    AFTER INSERT ON public.purchases
    FOR EACH ROW EXECUTE FUNCTION public.trg_purchases_create_batch();

-- ----------------------------------------------------------------------------
-- 4. Wastage Logs -> Auto-compute cost_loss & Deduct from Batch
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_wastage_prepare()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_batch record;
BEGIN
    SELECT id, product_id, qty_remaining, unit_buying_price
      INTO v_batch
      FROM public.inventory_batches
     WHERE id = NEW.batch_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Inventory batch % not found', NEW.batch_id;
    END IF;

    IF NEW.qty_spoiled > v_batch.qty_remaining THEN
        RAISE EXCEPTION 'Cannot log spoilage (%) greater than remaining batch qty (%)',
            NEW.qty_spoiled, v_batch.qty_remaining;
    END IF;

    NEW.product_id := v_batch.product_id;
    NEW.cost_loss := ROUND(NEW.qty_spoiled * v_batch.unit_buying_price, 2);
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_wastage_before_insert ON public.wastage_logs;
CREATE TRIGGER trg_wastage_before_insert
    BEFORE INSERT ON public.wastage_logs
    FOR EACH ROW EXECUTE FUNCTION public.trg_wastage_prepare();

CREATE OR REPLACE FUNCTION public.trg_wastage_deduct_batch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE public.inventory_batches
       SET qty_remaining = qty_remaining - NEW.qty_spoiled
     WHERE id = NEW.batch_id;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_wastage_after_insert ON public.wastage_logs;
CREATE TRIGGER trg_wastage_after_insert
    AFTER INSERT ON public.wastage_logs
    FOR EACH ROW EXECUTE FUNCTION public.trg_wastage_deduct_batch();

-- ----------------------------------------------------------------------------
-- 5. FEFO Stock Deduction Engine (Idempotent & Concurrency-Safe)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.deduct_inventory_fefo(p_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_order             record;
    v_req               record;
    v_batch             record;
    v_needed            numeric(10,2);
    v_take              numeric(10,2);
    v_total_cogs        numeric(12,2) := 0.00;
    v_subtotal          numeric(12,2) := 0.00;
BEGIN
    SELECT * INTO v_order
      FROM public.orders
     WHERE id = p_order_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order % not found', p_order_id;
    END IF;

    IF auth.uid() IS NOT NULL AND v_order.customer_id <> auth.uid() AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Unauthorized: cannot modify another customer order';
    END IF;

    -- Idempotency guard: never deduct twice
    IF v_order.stock_deducted THEN
        RETURN;
    END IF;

    -- Process each requested product line (unallocated rows have batch_id IS NULL)
    FOR v_req IN
        SELECT product_id,
               SUM(quantity)::numeric(10,2) AS total_qty,
               MAX(unit_selling_price)::numeric(10,2) AS selling_price
          FROM public.order_items
         WHERE order_id = p_order_id
           AND batch_id IS NULL
         GROUP BY product_id
    LOOP
        v_needed := v_req.total_qty;

        -- Lock earliest-expiring healthy batches first (FEFO)
        FOR v_batch IN
            SELECT id, qty_remaining, unit_buying_price
              FROM public.inventory_batches
             WHERE product_id = v_req.product_id
               AND status IN ('active', 'expiring_soon')
               AND expiry_date >= CURRENT_DATE
               AND qty_remaining > 0
             ORDER BY expiry_date ASC, received_date ASC, created_at ASC
               FOR UPDATE
        LOOP
            EXIT WHEN v_needed <= 0;

            v_take := LEAST(v_needed, v_batch.qty_remaining);

            UPDATE public.inventory_batches
               SET qty_remaining = qty_remaining - v_take
             WHERE id = v_batch.id;

            INSERT INTO public.order_items (
                order_id,
                product_id,
                batch_id,
                quantity,
                unit_buying_price,
                unit_selling_price
            ) VALUES (
                p_order_id,
                v_req.product_id,
                v_batch.id,
                v_take,
                v_batch.unit_buying_price,
                v_req.selling_price
            );

            v_needed := v_needed - v_take;
        END LOOP;

        IF v_needed > 0 THEN
            RAISE EXCEPTION 'Insufficient non-expired FEFO stock for product % (short by %)',
                v_req.product_id, v_needed;
        END IF;
    END LOOP;

    -- Remove unallocated placeholder rows now that batch-level rows exist
    DELETE FROM public.order_items
     WHERE order_id = p_order_id
       AND batch_id IS NULL;

    -- Recompute exact subtotal and batch COGS from allocated order_items
    SELECT COALESCE(SUM(quantity * unit_selling_price), 0.00),
           COALESCE(SUM(quantity * unit_buying_price), 0.00)
      INTO v_subtotal, v_total_cogs
      FROM public.order_items
     WHERE order_id = p_order_id;

    UPDATE public.orders
       SET subtotal       = ROUND(v_subtotal, 2),
           total_cost     = ROUND(v_total_cogs, 2),
           total_amount   = ROUND(v_subtotal + delivery_fee, 2),
           net_profit     = ROUND((v_subtotal + delivery_fee) - v_total_cogs - delivery_cost, 2),
           stock_deducted = true
     WHERE id = p_order_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Restore Inventory if an Already-Deducted Order is Cancelled
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.restore_inventory_for_cancelled_order(p_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_item record;
BEGIN
    FOR v_item IN
        SELECT batch_id, quantity
          FROM public.order_items
         WHERE order_id = p_order_id
           AND batch_id IS NOT NULL
    LOOP
        UPDATE public.inventory_batches
           SET qty_remaining = qty_remaining + v_item.quantity
         WHERE id = v_item.batch_id;
    END LOOP;

    UPDATE public.orders
       SET stock_deducted = false
     WHERE id = p_order_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Orders Profit Calculation & Lifecycle Triggers
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_orders_compute_totals()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.total_amount := ROUND(COALESCE(NEW.subtotal, 0) + COALESCE(NEW.delivery_fee, 0), 2);
    NEW.net_profit := ROUND(
        (COALESCE(NEW.subtotal, 0) + COALESCE(NEW.delivery_fee, 0))
        - COALESCE(NEW.total_cost, 0)
        - COALESCE(NEW.delivery_cost, 0),
        2
    );
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_before_write ON public.orders;
CREATE TRIGGER trg_orders_before_write
    BEFORE INSERT OR UPDATE OF subtotal, delivery_fee, total_cost, delivery_cost ON public.orders
    FOR EACH ROW EXECUTE FUNCTION public.trg_orders_compute_totals();

CREATE OR REPLACE FUNCTION public.trg_orders_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- Deduct FEFO stock when paid OR when confirmed COD is placed
    IF NOT NEW.stock_deducted
       AND NEW.order_status IN ('placed', 'packing', 'dispatched', 'delivered')
       AND (NEW.payment_status = 'paid' OR NEW.payment_method = 'cod') THEN
        PERFORM public.deduct_inventory_fefo(NEW.id);
    END IF;

    -- Restore stock on cancellation if stock was already deducted
    IF TG_OP = 'UPDATE'
       AND OLD.stock_deducted = true
       AND NEW.order_status = 'cancelled'
       AND OLD.order_status <> 'cancelled' THEN
        PERFORM public.restore_inventory_for_cancelled_order(NEW.id);
    END IF;

    -- Auto-mark COD order as paid when delivered
    IF TG_OP = 'UPDATE'
       AND NEW.payment_method = 'cod'
       AND NEW.order_status = 'delivered'
       AND NEW.payment_status <> 'paid' THEN
        UPDATE public.orders
           SET payment_status = 'paid'
         WHERE id = NEW.id;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_after_write ON public.orders;
CREATE TRIGGER trg_orders_after_write
    AFTER INSERT OR UPDATE OF payment_status, order_status, payment_method ON public.orders
    FOR EACH ROW EXECUTE FUNCTION public.trg_orders_lifecycle();

-- ----------------------------------------------------------------------------
-- 8. Payments Webhook Sync Trigger (Success -> FEFO, Failure -> payment_failed)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_payments_sync_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.status = 'paid' THEN
        UPDATE public.orders
           SET payment_status = 'paid',
               order_status = CASE
                   WHEN order_status = 'payment_failed' THEN 'placed'::public.order_status
                   ELSE order_status
               END
         WHERE id = NEW.order_id;
    ELSIF NEW.status = 'failed' THEN
        UPDATE public.orders
           SET payment_status = 'failed',
               order_status = CASE
                   WHEN order_status IN ('placed', 'payment_failed') AND stock_deducted = false
                       THEN 'payment_failed'::public.order_status
                   ELSE order_status
               END
         WHERE id = NEW.order_id
           AND payment_status <> 'paid';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payments_after_write ON public.payments;
CREATE TRIGGER trg_payments_after_write
    AFTER INSERT OR UPDATE OF status ON public.payments
    FOR EACH ROW EXECUTE FUNCTION public.trg_payments_sync_order();

-- ----------------------------------------------------------------------------
-- 9. Scheduled / On-Demand Expiry Scanner (48h warning + expired sweep)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.refresh_batch_expiry_statuses()
RETURNS TABLE(expiring_soon_count integer, newly_expired_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_expiring integer := 0;
    v_expired  integer := 0;
BEGIN
    UPDATE public.inventory_batches
       SET status = 'expired'
     WHERE status IN ('active', 'expiring_soon')
       AND expiry_date < CURRENT_DATE
       AND qty_remaining > 0;
    GET DIAGNOSTICS v_expired = ROW_COUNT;

    UPDATE public.inventory_batches
       SET status = 'expiring_soon'
     WHERE status = 'active'
       AND expiry_date >= CURRENT_DATE
       AND expiry_date <= (CURRENT_DATE + 2)
       AND qty_remaining > 0;
    GET DIAGNOSTICS v_expiring = ROW_COUNT;

    RETURN QUERY SELECT v_expiring, v_expired;
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. Checkout & Payment-Retry RPCs (Used by Mobile App & Edge Functions)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_checkout_order(
    p_customer_id      uuid,
    p_delivery_zone    public.delivery_zone,
    p_delivery_address text,
    p_payment_method   public.payment_method,
    p_items            jsonb -- [{"product_id": "uuid", "quantity": 1.5}]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_order_id      uuid;
    v_item          jsonb;
    v_product       record;
    v_qty           numeric(10,2);
    v_subtotal      numeric(12,2) := 0.00;
    v_delivery_fee  numeric(10,2) := 150.00;
    v_rider_payout  numeric(10,2) := 120.00;
BEGIN
    IF auth.uid() IS NOT NULL AND p_customer_id <> auth.uid() AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Unauthorized: cannot create order for another customer';
    END IF;

    IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Cart cannot be empty';
    END IF;

    SELECT delivery_fee, rider_payout
      INTO v_delivery_fee, v_rider_payout
      FROM public.zone_configs
     WHERE zone = p_delivery_zone AND is_active = true;

    v_delivery_fee := COALESCE(v_delivery_fee, 150.00);
    v_rider_payout := COALESCE(v_rider_payout, 120.00);

    INSERT INTO public.orders (
        customer_id,
        delivery_zone,
        delivery_address,
        delivery_fee,
        delivery_cost,
        subtotal,
        payment_method,
        payment_status,
        order_status
    ) VALUES (
        p_customer_id,
        p_delivery_zone,
        p_delivery_address,
        v_delivery_fee,
        v_rider_payout,
        0.00,
        p_payment_method,
        'pending',
        'placed'
    )
    RETURNING id INTO v_order_id;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_qty := (v_item->>'quantity')::numeric(10,2);
        IF v_qty IS NULL OR v_qty <= 0 THEN
            RAISE EXCEPTION 'Invalid item quantity';
        END IF;

        SELECT id, current_selling_price, total_stock_qty, is_active, name
          INTO v_product
          FROM public.products
         WHERE id = (v_item->>'product_id')::uuid;

        IF NOT FOUND OR NOT v_product.is_active THEN
            RAISE EXCEPTION 'Product % is unavailable', v_item->>'product_id';
        END IF;

        IF v_product.total_stock_qty < v_qty THEN
            RAISE EXCEPTION 'Insufficient stock for % (available: %)',
                v_product.name, v_product.total_stock_qty;
        END IF;

        INSERT INTO public.order_items (
            order_id,
            product_id,
            batch_id,
            quantity,
            unit_buying_price,
            unit_selling_price
        ) VALUES (
            v_order_id,
            v_product.id,
            NULL,
            v_qty,
            0.00,
            v_product.current_selling_price
        );

        v_subtotal := v_subtotal + ROUND(v_qty * v_product.current_selling_price, 2);
    END LOOP;

    UPDATE public.orders
       SET subtotal = v_subtotal
     WHERE id = v_order_id;

    -- For COD, confirm immediately and execute FEFO deduction right away
    IF p_payment_method = 'cod' THEN
        PERFORM public.deduct_inventory_fefo(v_order_id);
    END IF;

    RETURN v_order_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.switch_order_payment_method(
    p_order_id       uuid,
    p_payment_method public.payment_method
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_order public.orders;
BEGIN
    SELECT * INTO v_order
      FROM public.orders
     WHERE id = p_order_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order % not found', p_order_id;
    END IF;

    IF auth.uid() IS NOT NULL AND v_order.customer_id <> auth.uid() AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Unauthorized: cannot modify another customer order';
    END IF;

    IF v_order.payment_status = 'paid' THEN
        RAISE EXCEPTION 'Order % is already paid', p_order_id;
    END IF;

    IF v_order.order_status NOT IN ('payment_failed', 'placed') THEN
        RAISE EXCEPTION 'Order % cannot change payment method in status %',
            p_order_id, v_order.order_status;
    END IF;

    UPDATE public.orders
       SET payment_method = p_payment_method,
           payment_status = 'pending',
           order_status   = 'placed'
     WHERE id = p_order_id
     RETURNING * INTO v_order;

    IF p_payment_method = 'cod' AND NOT v_order.stock_deducted THEN
        PERFORM public.deduct_inventory_fefo(p_order_id);
        SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
    END IF;

    RETURN v_order;
END;
$$;
