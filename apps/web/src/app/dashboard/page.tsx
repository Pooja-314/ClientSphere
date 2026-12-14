'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppShell } from '@/components/AppShell';
import { KpiCard, LoadingSkeleton, formatCurrency } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';

const PIE_COLORS = ['#6366f1', '#10b981', '#0ea5e9', '#f59e0b', '#ec4899', '#8b5cf6'];

export default function DashboardPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiFetch('/analytics/dashboard'),
  });

  const k = data?.kpis;

  return (
    <AppShell title="Executive Revenue Dashboard">
      {isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 p-6 text-sm text-rose-600">
          Failed to load dashboard metrics. Ensure API is running.
        </div>
      ) : (
        <div className="space-y-6">
          {/* Primary KPI Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="Open Pipeline Value" value={formatCurrency(k.pipelineValue)} sub={`Weighted: ${formatCurrency(k.weightedPipeline)}`} accent="indigo" />
            <KpiCard label="Won Revenue (Actual)" value={formatCurrency(k.wonRevenue)} sub={`Win Rate: ${k.winRatePercent}%`} accent="emerald" />
            <KpiCard label="Forecasted Revenue (Est.)" value={formatCurrency(k.forecastedRevenue)} sub="Actual + Weighted × 0.92" accent="sky" />
            <KpiCard label="Sales Velocity / Day" value={formatCurrency(k.salesVelocityDaily)} sub={`Avg Deal: ${formatCurrency(k.averageDealSize)}`} accent="amber" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
            <KpiCard label="Total Leads" value={k.totalLeads} sub={`${k.newLeads} new`} accent="indigo" />
            <KpiCard label="Qualified Leads" value={k.qualifiedLeads} sub={`${k.conversionRate}% conv.`} accent="emerald" />
            <KpiCard label="Opportunities" value={k.totalOpportunities} sub={`${k.lostOpportunities} lost`} accent="sky" />
            <KpiCard label="Overdue Tasks" value={k.overdueTasks} accent="rose" />
            <KpiCard label="Upcoming Follow-ups" value={k.upcomingFollowups} accent="amber" />
            <KpiCard label="Win Rate" value={`${k.winRatePercent}%`} accent="emerald" />
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
              <h2 className="text-sm font-bold mb-4">Pipeline Distribution by Stage</h2>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.stageDistribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#33415522" />
                    <XAxis dataKey="stage" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v: any) => formatCurrency(v)} />
                    <Bar dataKey="total_value" name="Total Value" fill="#6366f1" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="weighted_value" name="Weighted Value" fill="#10b981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
              <h2 className="text-sm font-bold mb-4">Revenue Trends (Actual vs Weighted Forecast)</h2>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.revenueTrends}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#33415522" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v: any) => formatCurrency(v)} />
                    <Bar dataKey="actual_revenue" name="Actual Won" fill="#10b981" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="weighted_forecast" name="Weighted Forecast" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
              <h2 className="text-sm font-bold mb-4">Lead Sources Breakdown</h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={data.charts.leadSources} dataKey="count" nameKey="source" cx="50%" cy="50%" outerRadius={90} label>
                      {data.charts.leadSources.map((_: any, i: number) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
              <h2 className="text-sm font-bold mb-4">Sales Representative Performance</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                      <th className="py-2">Representative</th>
                      <th className="py-2">Won Deals</th>
                      <th className="py-2">Won Revenue</th>
                      <th className="py-2">Open Pipeline</th>
                      <th className="py-2">Weighted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.charts.repPerformance.map((r: any) => (
                      <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/60">
                        <td className="py-2.5 font-semibold">{r.name}</td>
                        <td className="py-2.5">{r.won_deals}</td>
                        <td className="py-2.5 text-emerald-600 font-semibold">{formatCurrency(r.won_revenue)}</td>
                        <td className="py-2.5">{formatCurrency(r.open_pipeline)}</td>
                        <td className="py-2.5">{formatCurrency(r.weighted_pipeline)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-400">
            Formula note: {data.assumptions.salesVelocityFormula} | {data.assumptions.disclaimer}
          </p>
        </div>
      )}
    </AppShell>
  );
}
