# System Requirements Document (SRD)
**Project:** Nairobi Fresh Fruit Delivery Platform (Single-Store, Multi-Zone)  
**Target Zones:** Kileleshwa, Kilimani, Lavington (Nairobi, Kenya)  
**Target Platforms:** iOS (Apple App Store), Android (Google Play Store), Web (Admin & Rider Portal)  
**Document Version:** 1.0 (Phase 0)

---

## 1. Executive Summary & Scope
A single-store, perishability-first fresh fruit e-commerce and delivery platform serving **Kileleshwa, Kilimani, and Lavington** in Nairobi. Unlike generic e-commerce platforms, every stock unit is tracked by **expiry-dated inventory batches** using **FEFO (First Expired, First Out)** fulfillment, automatic 48-hour expiry flagging, wastage cost accounting, true per-order and store-level net profit calculation, and bulk SMS clearance campaigns via **Africa's Talking**.

### Core Deliverables
1. **Customer Mobile App (`/mobile`):** React Native + Expo (TypeScript), built with EAS Build for Google Play & Apple App Store.
2. **Admin & Rider Web Portal (`/admin`):** React + Vite + TypeScript + Tailwind CSS with role-gated Admin and Rider workspaces.
3. **Backend & Database (`/supabase`):** Supabase PostgreSQL (schema, FEFO triggers/RPCs, stock-sync triggers, profit/wastage views, RLS policies) + Supabase Auth + Supabase Edge Functions (M-Pesa/IntaSend/Paystack/PayPal webhooks, Africa's Talking SMS, scheduled expiry scanner).

---

## 2. User Roles & Permissions
| Role | Surface | Core Capabilities |
| :--- | :--- | :--- |
| **Customer** (`customer`) | Mobile App (`/mobile`) | Browse fruits by category/unit, view fresh stock, cart & checkout in Kileleshwa/Kilimani/Lavington, pay via M-Pesa STK Push, Card (Paystack/IntaSend), PayPal, or COD, retry/switch failed payments, track order status, delete account (store compliance). |
| **Admin** (`admin`) | Admin Web Portal (`/admin`) | Log supplier bulk restocks (`purchases` -> `inventory_batches`), update selling prices, monitor 48-hour expiring batches, trigger one-click Discount & Clearance SMS, log spoilage (`wastage_logs`), pack orders (`placed -> packing`), assign riders (`packing -> dispatched`), view Profit & Wastage analytics, send Low-Stock supplier reorder SMS/requests. |
| **Rider** (`rider`) | Rider Web View (`/admin/rider`) | View assigned `dispatched` orders sorted by delivery zone (Kileleshwa, Kilimani, Lavington), view customer phone/address notes, collect COD if applicable, mark orders `delivered`. |
| **Supplier** (`supplier`) | Directory / SMS | Stored in `suppliers` & optionally `users`; receives reorder requests (`sms_logs` purpose `supplier_reorder`). |

---

## 3. Delivery Zones & Pricing Rules
- **Supported Zones (Strict Enum):** `Kileleshwa`, `Kilimani`, `Lavington`.
- **Zone Delivery Fees (Configurable in DB / App Config, initial defaults):**
  - Kileleshwa: KES 150
  - Kilimani: KES 150
  - Lavington: KES 200
- **Supported Fruit Units (`unit_type`):** `kg`, `500g`, `bunch`, `piece`, `punnet`.
- **Fractional Quantities:** Supported via `numeric(10,2)` (e.g., `0.50 kg`, `1.50 kg`, `2.00 punnet`).

---

## 4. End-to-End Business Workflows & State Machines

### 4.1 Supplier & Batch Restock
1. Admin selects a product (and its linked supplier) and logs a purchase in `purchases` (`qty_added`, `unit_buying_price`, optional `expiry_date` defaulting to `CURRENT_DATE + products.default_shelf_life_days`).
2. DB trigger `trg_purchases_create_batch` automatically:
   - Computes `total_cost = qty_added * unit_buying_price`.
   - Inserts a new row into `inventory_batches` with generated `batch_code` (e.g., `BATCH-YYYYMMDD-<seq>`), `qty_initial = qty_added`, `qty_remaining = qty_added`, `received_date = CURRENT_DATE`, `expiry_date`, and initial `status` (`expiring_soon` if `expiry_date <= CURRENT_DATE + 2 days`, else `active`).
3. DB trigger `trg_batches_sync_product_stock` recalculates `products.total_stock_qty` as the sum of `qty_remaining` across all non-expired (`status IN ('active', 'expiring_soon')` and `expiry_date >= CURRENT_DATE`) batches for that product.
4. Admin may optionally update `products.current_selling_price` during restock.

### 4.2 New Stock & Clearance Bulk SMS (Africa's Talking)
- **New Stock Alert:** Admin selects restocked items and sends a targeted SMS to opted-in customers in Kileleshwa, Kilimani, and Lavington (`sms_logs.purpose = 'new_stock_alert'`).
- **48-Hour Clearance Flash Deal:** Batches with `expiry_date <= CURRENT_DATE + INTERVAL '2 days'` and `qty_remaining > 0` are flagged as `expiring_soon`. Admin clicks **"Discount & Send Clearance SMS"** to discount `current_selling_price` and dispatch a clearance promo (`sms_logs.purpose = 'clearance_promo'`).

### 4.3 Customer Checkout & Payment Failure Branch
1. Customer submits checkout with `delivery_zone`, `delivery_address`, `items[]`, and `payment_method` (`mpesa`, `card`, `paypal`, `cod`).
2. Order is initially created in:
   - **Online payments (`mpesa`, `card`, `paypal`):** Created with `order_status = 'placed'` and `payment_status = 'pending'` (stock is validated as available, NOT yet deducted, so failed or abandoned payments never lock FEFO inventory).
   - **COD (`cod`):** Confirmed immediately (`order_status = 'placed'`, `payment_status = 'pending'`) and triggers FEFO stock deduction immediately.
3. **Payment Failure Branch (`Payment Success? = NO`):**
   - If webhook reports failure/timeout or STK Push is cancelled:
     - `payments.status = 'failed'`
     - `orders.payment_status = 'failed'`
     - `orders.order_status = 'payment_failed'`
   - Cart / order items remain intact (saved in `order_items` / draft payload and client cart state).
   - Customer UI immediately displays **"Retry Payment"** (re-initiates STK Push / checkout session for the same `order_id`) or **"Switch Payment Method"** (updates `orders.payment_method` to `mpesa | card | paypal | cod` and executes the new payment path).

### 4.4 Fulfillment Loop & FEFO Deduction (`Payment Success? = YES`)
1. When payment succeeds (`payments.status = 'paid'` -> `orders.payment_status = 'paid'`, `orders.order_status = 'placed'`) OR when COD is confirmed (`payment_method = 'cod'`, `order_status = 'placed'`):
2. Database executes `deduct_inventory_fefo(p_order_id)`:
   - Acquires row locks (`FOR UPDATE`) on `inventory_batches` for each ordered `product_id`, ordered by `expiry_date ASC, received_date ASC, created_at ASC`, filtered to `status IN ('active', 'expiring_soon') AND expiry_date >= CURRENT_DATE AND qty_remaining > 0`.
   - Verifies total healthy stock >= requested quantity (raises insufficient-stock exception if depleted during race condition, triggering refund/alert handling).
   - Iteratively deducts from the earliest-expiring batch first. If an ordered quantity spans 2+ batches, inserts separate `order_items` allocation rows per `batch_id` so each row records the exact `batch_id` and `unit_buying_price`.
   - Sets batch `status = 'depleted'` when `qty_remaining = 0`.
   - Syncs `products.total_stock_qty` and recomputes `orders.total_cost` and `orders.net_profit`.
3. **Fulfillment Status Transitions (Enforced in DB):**
   - `placed` -> `packing` (Admin marks Packing Fruits)
   - `packing` -> `dispatched` (Admin assigns `rider_id`)
   - `dispatched` -> `delivered` (Rider marks Delivered; if `payment_method = 'cod'`, marks `payment_status = 'paid'`)
   - `payment_failed` -> `placed` (via payment retry or switch to COD)
   - `placed` / `payment_failed` -> `cancelled` (if cancelled prior to dispatch; if stock was already deducted, restores `qty_remaining` to the original `batch_id`s).

### 4.5 Profit, Wastage & Low-Stock Loop
- **Per-Order Cost & Profit:**
  - `orders.subtotal` = `SUM(order_items.quantity * order_items.unit_selling_price)`
  - `orders.total_cost` = `SUM(order_items.quantity * order_items.unit_buying_price)` (exact batch COGS)
  - `orders.net_profit` = `(orders.subtotal + orders.delivery_fee) - orders.total_cost - orders.delivery_cost`
- **Wastage Logging (`wastage_logs`):**
  - Admin logs `qty_spoiled` against a `batch_id` with reason (`expired`, `damaged`, `quality_reject`).
  - Trigger automatically computes `cost_loss = qty_spoiled * batch.unit_buying_price`, deducts `qty_spoiled` from `inventory_batches.qty_remaining`, updates batch status (`depleted` or `expired`), and syncs `products.total_stock_qty`.
- **Store Net Profit (Reporting View `v_daily_profit_summary`):**
  - `True Net Profit = SUM(delivered/paid orders.net_profit) - SUM(wastage_logs.cost_loss)`.
- **Low-Stock Alert:**
  - Trigger/View monitors healthy `products.total_stock_qty <= products.low_stock_threshold` where `is_active = true`.
  - Admin Dashboard surfaces a **Low Stock Alert** card with a one-click **"Order More From Supplier"** action linking directly to `products.supplier_id` (pre-filling SMS or WhatsApp/log in `sms_logs` with `purpose = 'supplier_reorder'`).

---

## 5. Non-Functional, Security & Store Compliance Requirements
- **Database Concurrency & Integrity:** Row-level locks (`SELECT ... FOR UPDATE`) inside `deduct_inventory_fefo` prevent overselling the last batch under concurrent checkouts.
- **Row Level Security (RLS):**
  - Customers can only read active products and read/create their own orders, order items, and payments.
  - Customers cannot modify `unit_selling_price`, `payment_status`, `total_cost`, or `net_profit` directly; order totals and FEFO deductions are computed server-side/in-DB.
  - Riders can only view and update `dispatched -> delivered` on orders assigned to `auth.uid()`.
  - Admins have full operational access across inventory, batches, wastage, orders, payments, and SMS logs.
- **Payment Webhook Security:** Edge Functions verify cryptographic signatures (`x-paystack-signature`, IntaSend webhook challenge/signature, PayPal transmission verification, M-Pesa Safaricom/aggregator payload validation) and enforce idempotency on `payments.provider_reference`.
- **App Store & Google Play Compliance (Phase 4 Ready):**
  - In-app **Account Deletion** flow (anonymizes/deletes customer PII while preserving financial audit integrity as required by Apple Guideline 5.1.1(v) & Google Play Data Safety).
  - Hosted **Privacy Policy** & **Terms of Service** URLs.
  - Non-hardcoded production environment separation (`EAS` profiles for `development`, `preview`, `production`).

---

## 6. Monorepo Directory Architecture
```text
nairobi-fresh-fruits/
├── package.json                  # Root workspace scripts & shared tooling
├── .env.example                  # Unified environment variable template
├── README.md                     # Architecture & local dev runbook
├── docs/
│   └── SRD.md                    # System Requirements Document
├── supabase/
│   ├── config.toml               # Supabase local CLI config
│   ├── migrations/
│   │   ├── 202612060001_initial_schema.sql
│   │   ├── 202612060002_fefo_triggers_and_rpcs.sql
│   │   └── 202612060003_rls_and_views.sql
│   ├── seed.sql                  # Nairobi zones, sample suppliers, fruits & initial batches
│   └── functions/                # Edge Functions (payments, webhooks, Africa's Talking SMS, expiry cron)
│       ├── _shared/
│       ├── mpesa-stk-push/
│       ├── payment-webhook/
│       ├── africastalking-sms/
│       └── check-expiring-batches/
├── packages/
│   └── shared/                   # Shared TypeScript types, zone constants, formatters (KES)
├── mobile/                       # Expo React Native Customer App (iOS & Android)
└── admin/                        # Vite + React + Tailwind Admin & Rider Web Portal
```
