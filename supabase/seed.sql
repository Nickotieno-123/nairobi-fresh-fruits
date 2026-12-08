-- ============================================================================
-- Seed Data: Nairobi Fresh Fruit Store (Kileleshwa, Kilimani, Lavington)
-- ============================================================================

-- Zone Delivery Fees & Rider Payouts
INSERT INTO public.zone_configs (zone, delivery_fee, rider_payout, is_active) VALUES
    ('Kileleshwa', 150.00, 120.00, true),
    ('Kilimani',   150.00, 120.00, true),
    ('Lavington',  200.00, 150.00, true)
ON CONFLICT (zone) DO UPDATE
    SET delivery_fee = EXCLUDED.delivery_fee,
        rider_payout = EXCLUDED.rider_payout;

-- Sample Suppliers (Wakulima Market, Murang'a, Naivasha, Thika)
INSERT INTO public.suppliers (id, name, phone, produce_specialty, notes) VALUES
    ('11111111-1111-1111-1111-111111111101', 'Kamau Orchards Murang''a', '+254712345601', 'Mangoes, Hass Avocados, Passion Fruit', 'Early morning Tuesday & Friday deliveries'),
    ('11111111-1111-1111-1111-111111111102', 'Naivasha Berry Farms', '+254722345602', 'Strawberries, Blueberries, Punnets', 'Cold-chain crate pickup before 7am'),
    ('11111111-1111-1111-1111-111111111103', 'Thika & Kisii Produce Co.', '+254733345603', 'Sweet Pineapples, Cavendish Bananas, Pawpaw, Watermelon', 'Bulk crates via Wakulima aggregator')
ON CONFLICT (id) DO NOTHING;

-- Sample Fresh Fruit Catalog
INSERT INTO public.products (
    id, supplier_id, name, category, unit_type, default_shelf_life_days,
    image_url, current_selling_price, low_stock_threshold, is_active
) VALUES
    ('22222222-2222-2222-2222-222222222201', '11111111-1111-1111-1111-111111111101', 'Apple Mangoes (Ripe)', 'Tropical', 'kg', 4, 'https://images.unsplash.com/photo-1553279768-865429fa0078?w=600', 220.00, 10.00, true),
    ('22222222-2222-2222-2222-222222222202', '11111111-1111-1111-1111-111111111101', 'Hass Avocados', 'Avocados & Salad', 'piece', 5, 'https://images.unsplash.com/photo-1523049673857-eb18f1d7b578?w=600', 45.00, 20.00, true),
    ('22222222-2222-2222-2222-222222222203', '11111111-1111-1111-1111-111111111102', 'Naivasha Strawberries', 'Berries', 'punnet', 3, 'https://images.unsplash.com/photo-1464965911861-746a04b4bca6?w=600', 320.00, 8.00, true),
    ('22222222-2222-2222-2222-222222222204', '11111111-1111-1111-1111-111111111103', 'Cavendish Bananas', 'Bananas', 'bunch', 4, 'https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?w=600', 180.00, 8.00, true),
    ('22222222-2222-2222-2222-222222222205', '11111111-1111-1111-1111-111111111103', 'Thika Sweet Pineapple', 'Tropical', 'piece', 6, 'https://images.unsplash.com/photo-1550258987-190a2d41a8ba?w=600', 150.00, 10.00, true),
    ('22222222-2222-2222-2222-222222222206', '11111111-1111-1111-1111-111111111101', 'Purple Passion Fruit', 'Citrus & Tart', '500g', 5, 'https://images.unsplash.com/photo-1604495772376-9657f0035eb5?w=600', 160.00, 6.00, true),
    ('22222222-2222-2222-2222-222222222207', '11111111-1111-1111-1111-111111111103', 'Red Solo Pawpaw', 'Melons & Pawpaw', 'piece', 4, 'https://images.unsplash.com/photo-1517282009859-f000ec3b26fe?w=600', 170.00, 6.00, true),
    ('22222222-2222-2222-2222-222222222208', '11111111-1111-1111-1111-111111111103', 'Sweet Watermelon', 'Melons & Pawpaw', 'kg', 7, 'https://images.unsplash.com/photo-1589984662646-e7b2e4962f18?w=600', 85.00, 15.00, true)
ON CONFLICT (id) DO NOTHING;

-- Initial Supplier Purchases (Triggers auto-create inventory_batches & sync total_stock_qty)
-- Includes an expiring-soon batch (1 day left) for immediate 48h clearance dashboard testing!
INSERT INTO public.purchases (supplier_id, product_id, qty_added, unit_buying_price, expiry_date) VALUES
    ('11111111-1111-1111-1111-111111111101', '22222222-2222-2222-2222-222222222201', 12.00, 140.00, CURRENT_DATE + 1),
    ('11111111-1111-1111-1111-111111111101', '22222222-2222-2222-2222-222222222201', 25.00, 145.00, CURRENT_DATE + 4),
    ('11111111-1111-1111-1111-111111111101', '22222222-2222-2222-2222-222222222202', 60.00, 22.00,  CURRENT_DATE + 5),
    ('11111111-1111-1111-1111-111111111102', '22222222-2222-2222-2222-222222222203', 18.00, 210.00, CURRENT_DATE + 2),
    ('11111111-1111-1111-1111-111111111103', '22222222-2222-2222-2222-222222222204', 20.00, 110.00, CURRENT_DATE + 4),
    ('11111111-1111-1111-1111-111111111103', '22222222-2222-2222-2222-222222222205', 24.00, 85.00,  CURRENT_DATE + 6),
    ('11111111-1111-1111-1111-111111111101', '22222222-2222-2222-2222-222222222206', 14.00, 95.00,  CURRENT_DATE + 5),
    ('11111111-1111-1111-1111-111111111103', '22222222-2222-2222-2222-222222222207', 12.00, 100.00, CURRENT_DATE + 4),
    ('11111111-1111-1111-1111-111111111103', '22222222-2222-2222-2222-222222222208', 40.00, 45.00,  CURRENT_DATE + 7);
