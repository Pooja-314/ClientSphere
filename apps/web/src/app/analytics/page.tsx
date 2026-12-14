'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppShell } from '@/components/AppShell';
import { KpiCard, LoadingSkeleton, formatCurrency } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';

export default function AnalyticsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['dashboard'], queryFn: () => apiFetch('/analytics/dashboard') });

  return (
    <AppShell title="Sales Analytics & Velocity">
      {isLoading || !data ? <LoadingSkeleton rows={6} /> : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <KpiCard label="Sales Velocity (Daily)" value={formatCurrency(data.kpis.salesVelocityDaily)} sub={data.assumptions.salesVelocityFormula} accent="indigo" />
            <KpiCard label="Lead-to-Qualified Rate" value={`${data.kpis.conversionRate}%`} sub={`${data.kpis.qualifiedLeads} qualified of ${data.kpis.totalLeads}`} accent="emerald" />
            <KpiCard label="Average Deal Size" value={formatCurrency(data.kpis.averageDealSize)} sub={`Win Rate: ${data.kpis.winRatePercent}%`} accent="sky" />
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h2 className="text-sm font-bold mb-4">Representative Pipeline vs Won Revenue</h2>
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.repPerformance}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#33415522" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: any) => formatCurrency(v)} />
                  <Bar dataKey="won_revenue" name="Won Revenue" fill="#10b981" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="open_pipeline" name="Open Pipeline" fill="#6366f1" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
