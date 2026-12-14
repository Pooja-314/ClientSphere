'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { KpiCard, LoadingSkeleton, StatusBadge, formatCurrency } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';

export default function ForecastingPage() {
  const { data, isLoading } = useQuery({ queryKey: ['forecast'], queryFn: () => apiFetch('/analytics/forecast') });

  return (
    <AppShell title="Sales Forecasting">
      {isLoading || !data ? <LoadingSkeleton rows={6} /> : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="Actual Closed Revenue" value={formatCurrency(data.summary.actualClosedRevenue)} sub="Verified Closed Won" accent="emerald" />
            <KpiCard label="Weighted Open Pipeline" value={formatCurrency(data.summary.weightedOpenPipeline)} sub="Sum(Amount × Probability)" accent="indigo" />
            <KpiCard label="Baseline Predicted Revenue" value={formatCurrency(data.summary.predictedTotalRevenue)} sub="Probabilistic Estimate" accent="sky" />
            <KpiCard label="Best Case Scenario" value={formatCurrency(data.summary.bestCaseRevenue)} sub={`Conservative: ${formatCurrency(data.summary.conservativeRevenue)}`} accent="amber" />
          </div>

          <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
            <strong>Forecast Transparency:</strong> {data.disclaimer}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/50 text-left text-slate-500">
                <tr>
                  <th className="px-4 py-3">Opportunity</th>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Weighted</th>
                  <th className="px-4 py-3">Close Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.deals.map((d: any) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3 font-semibold">{d.name}</td>
                    <td className="px-4 py-3">{d.company_name || '—'}</td>
                    <td className="px-4 py-3"><StatusBadge status={d.forecast_category} /></td>
                    <td className="px-4 py-3">{d.stage_name} ({d.probability}%)</td>
                    <td className="px-4 py-3 font-medium">{formatCurrency(d.amount)}</td>
                    <td className="px-4 py-3 font-bold text-emerald-600">{formatCurrency(d.amount * (d.probability / 100))}</td>
                    <td className="px-4 py-3 text-slate-500">{d.expected_close_date || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AppShell>
  );
}
