// Display only. These offers have no checkout IDs or payment actions.
export function UpcomingPlans() {
  return (
    <section aria-label="Coming soon" className="my-7 rounded-2xl border border-blue-100 bg-blue-50 p-5 text-left text-slate-900 sm:p-7">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold tracking-tight">Two new monthly plans</h2>
        <span className="rounded-full bg-blue-700 px-3 py-1 text-xs font-semibold text-white">Coming soon</span>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {[[149, '250'], [299, '1,000']].map(([price, limit]) => (
          <div key={price} className="rounded-xl border border-blue-100 bg-white p-4">
            <strong className="text-2xl font-bold">₹{price}</strong> / month
            <div className="mt-1 text-sm text-slate-700">Up to {limit} active customers</div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm text-slate-700">The new two-plan lineup is coming soon. Business Scale already offers 1,000 customers for ₹299. Your subscription stays the same.</p>
    </section>
  );
}
