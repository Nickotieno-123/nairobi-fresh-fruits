-- ============================================================================
-- Phase 4: Staff registration, loyalty points, and account anonymization
-- ============================================================================

-- Staff invite configuration. Keep this table inaccessible to client roles;
-- the SECURITY DEFINER registration RPC reads it on their behalf.
CREATE TABLE IF NOT EXISTS public.store_settings (
    key         text PRIMARY KEY,
    value       text NOT NULL,
    updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.store_settings FROM anon, authenticated;

-- Replace this value before production use. Existing configuration is preserved.
INSERT INTO public.store_settings (key, value)
VALUES ('staff_invite_code', 'NAIROBI-FRUITS-2026')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS loyalty_points integer NOT NULL DEFAULT 0;

-- Prevent authenticated clients from editing server-managed fields such as role,
-- loyalty_points, and is_deleted. The profile editor only needs these columns.
REVOKE UPDATE ON TABLE public.users FROM authenticated;
GRANT UPDATE (full_name, phone, delivery_zone, address_notes, sms_opt_in)
    ON TABLE public.users TO authenticated;

CREATE OR REPLACE FUNCTION public.register_staff_account(
    p_full_name text,
    p_phone text,
    p_role text,
    p_invite_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid uuid := auth.uid();
    v_email text;
    v_expected_code text;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF p_role IS NULL OR p_role NOT IN ('admin', 'rider') THEN
        RAISE EXCEPTION 'Invalid role. Must be admin or rider.';
    END IF;
    IF NULLIF(btrim(p_full_name), '') IS NULL
       OR NULLIF(btrim(p_phone), '') IS NULL THEN
        RAISE EXCEPTION 'Full name and phone are required';
    END IF;

    SELECT value INTO v_expected_code
      FROM public.store_settings
     WHERE key = 'staff_invite_code';

    IF v_expected_code IS NULL
       OR btrim(p_invite_code) IS DISTINCT FROM v_expected_code THEN
        RAISE EXCEPTION 'Invalid Store Invite Code';
    END IF;

    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Authenticated account was not found';
    END IF;

    -- Auth signup creates a customer row first; the invite code authorizes
    -- assigning the requested staff role.
    INSERT INTO public.users (id, email, full_name, phone, role)
    VALUES (v_uid, v_email, btrim(p_full_name), btrim(p_phone), p_role::public.user_role)
    ON CONFLICT (id) DO UPDATE
       SET full_name = EXCLUDED.full_name,
           phone = EXCLUDED.phone,
           role = EXCLUDED.role,
           email = EXCLUDED.email;

    RETURN jsonb_build_object('success', true, 'role', p_role);
END;
$$;

REVOKE ALL ON FUNCTION public.register_staff_account(text, text, text, text)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_staff_account(text, text, text, text)
    TO authenticated;

CREATE OR REPLACE FUNCTION public.complete_customer_signup(
    p_full_name text,
    p_phone text,
    p_default_zone text DEFAULT 'Kilimani'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid uuid := auth.uid();
    v_email text;
    v_zone public.delivery_zone;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF NULLIF(btrim(p_full_name), '') IS NULL
       OR NULLIF(btrim(p_phone), '') IS NULL THEN
        RAISE EXCEPTION 'Full name and phone are required';
    END IF;
    IF p_default_zone IS NULL
       OR p_default_zone NOT IN ('Kileleshwa', 'Kilimani', 'Lavington') THEN
        RAISE EXCEPTION 'Invalid delivery zone';
    END IF;
    v_zone := p_default_zone::public.delivery_zone;

    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Authenticated account was not found';
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.users
         WHERE id = v_uid
           AND role <> 'customer'::public.user_role
    ) THEN
        RAISE EXCEPTION 'This account is not a customer account';
    END IF;

    INSERT INTO public.users (id, email, full_name, phone, role, delivery_zone)
    VALUES (v_uid, v_email, btrim(p_full_name), btrim(p_phone),
            'customer'::public.user_role, v_zone)
    ON CONFLICT (id) DO UPDATE
       SET full_name = EXCLUDED.full_name,
           phone = EXCLUDED.phone,
           email = EXCLUDED.email,
           delivery_zone = EXCLUDED.delivery_zone
     WHERE public.users.role = 'customer'::public.user_role
       AND public.users.is_deleted = false;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Customer profile is unavailable';
    END IF;

    RETURN jsonb_build_object('success', true, 'zone', v_zone);
END;
$$;

REVOKE ALL ON FUNCTION public.complete_customer_signup(text, text, text)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_customer_signup(text, text, text)
    TO authenticated;

-- Keep one award per order, even if its status is later changed and restored.
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS loyalty_points_awarded_at timestamptz;

CREATE OR REPLACE FUNCTION public.award_loyalty_points_on_delivery()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_points integer;
BEGIN
    IF NEW.order_status = 'delivered'
       AND OLD.order_status IS DISTINCT FROM 'delivered'
       AND NEW.loyalty_points_awarded_at IS NULL THEN
        v_points := floor(coalesce(NEW.total_amount, 0) / 100)::integer;

        IF v_points > 0 THEN
            UPDATE public.users
               SET loyalty_points = loyalty_points + v_points
             WHERE id = NEW.customer_id
               AND is_deleted = false;
        END IF;

        UPDATE public.orders
           SET loyalty_points_awarded_at = now()
         WHERE id = NEW.id
           AND loyalty_points_awarded_at IS NULL;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_award_loyalty_points ON public.orders;
CREATE TRIGGER trg_award_loyalty_points
    AFTER UPDATE OF order_status ON public.orders
    FOR EACH ROW
    EXECUTE FUNCTION public.award_loyalty_points_on_delivery();

-- The existing project function returns void; drop it before using the supplied
-- JSONB response, and preserve the existing PII anonymization fields.
DROP FUNCTION IF EXISTS public.delete_my_account();

CREATE FUNCTION public.delete_my_account()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid uuid := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    UPDATE public.users
       SET full_name = 'Deleted User',
           phone = 'deleted-' || substr(v_uid::text, 1, 12),
           email = NULL,
           address_notes = NULL,
           sms_opt_in = false,
           loyalty_points = 0,
           is_deleted = true
     WHERE id = v_uid;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'User profile was not found';
    END IF;
    RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;

