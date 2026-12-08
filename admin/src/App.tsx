import { DELIVERY_ZONES } from '@nairobi-fruits/shared';

export default function App() {
  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-xl w-full bg-white rounded-2xl shadow-sm border border-slate-200 p-8">
        <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 mb-3">
          Phase 0 Scaffold
        </span>
        <h1 className="text-2xl font-bold text-slate-900">
          Nairobi Fresh Fruits — Admin &amp; Rider Portal
        </h1>
        <p className="mt-2 text-slate-600 text-sm">
          Serving {DELIVERY_ZONES.join(', ')}. Admin FEFO inventory, 48-hour expiry alerts,
          and Rider delivery views will be built in Phases 2–4.
        </p>
      </div>
    </main>
  );
}
