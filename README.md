# Nairobi Fresh Fruits — Delivery Platform

Single-store fresh fruit delivery platform serving **Kileleshwa, Kilimani, and Lavington (Nairobi, Kenya)**, built for Google Play, Apple App Store, and Web (Admin & Rider Portal).

## Monorepo Layout
- `mobile/`: Customer React Native + Expo (TypeScript) mobile app (EAS Build ready)
- `admin/`: Admin & Rider Web Portal (React + Vite + TypeScript + Tailwind CSS)
- `supabase/`: PostgreSQL migrations (FEFO engine, triggers, RLS, analytics views), seed data, and Edge Functions
- `packages/shared/`: Shared TypeScript types, zone constants, and KES formatters
- `docs/SRD.md`: System Requirements Document (SRD)

## Phased Build Status
- [x] **Phase 0:** SRD, PostgreSQL schema + FEFO/profit/wastage triggers + RLS, and monorepo scaffolding
- [ ] **Phase 1:** Customer Fruit Store App + M-Pesa/Card/PayPal/COD + Payment Retry/Switch flow
- [ ] **Phase 2:** Admin Inventory & Batch Expiry Manager + Fulfillment (`placed -> packing -> dispatched -> delivered`) + Low-Stock Reorder
- [ ] **Phase 3:** Profit & Spoilage Reports Dashboard + Africa's Talking Bulk & Order SMS
- [ ] **Phase 4:** Rider delivery screen + Apple App Store & Google Play release prep

## Quick Start (Once Node.js & Supabase CLI are installed)
1. Copy `.env.example` to `.env` and fill in your Supabase, Payment, and Africa's Talking keys.
2. Run `npm install` at the repository root.
3. Start local Supabase (`npm run supabase:start`) and apply migrations + seed (`npm run supabase:reset`).
4. Run Admin portal (`npm run dev:admin`) or Mobile app (`npm run dev:mobile`).
