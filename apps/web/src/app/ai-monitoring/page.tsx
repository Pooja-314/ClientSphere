'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { KpiCard, LoadingSkeleton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';

export default function AiMonitoringPage() {
  const { data, isLoading } = useQuery({ queryKey: ['ai-monitoring'], queryFn: () => apiFetch('/ai/monitoring') });

  return (
    <AppShell title="AI Evaluation, Prompt Versioning & Observability">
      {isLoading || !data ? <LoadingSkeleton rows={6} /> : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="AI Assistant Calls" value={data.metrics.totalCalls} accent="indigo" />
            <KpiCard label="Avg Latency" value={`${data.metrics.avgLatencyMs} ms`} accent="sky" />
            <KpiCard label="Total Usage Cost" value={`$${data.metrics.totalCostUsd}`} sub="Daily budget: $25.00" accent="emerald" />
            <KpiCard label="AI Feature Flag" value={data.metrics.aiEnabled ? 'Enabled' : 'Degraded/Off'} accent="amber" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h2 className="text-sm font-bold">Versioned Prompt Registry</h2>
              {data.promptVersions.map((p: any, i: number) => (
                <div key={i} className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs space-y-1">
                  <div className="flex justify-between items-center">
                    <span className="font-mono font-bold text-indigo-600">{p.prompt_key}@{p.version}</span>
                    <StatusBadge status={p.is_active ? 'active' : 'inactive'} />
                  </div>
                  <div className="text-slate-500">Owner: {p.owner} • {p.change_rationale}</div>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h2 className="text-sm font-bold">Golden Evaluation Runs</h2>
              {data.evaluationRuns.length === 0 ? (
                <p className="text-xs text-slate-400">Run <code>npm run eval:ai</code> to execute the deterministic evaluation harness.</p>
              ) : (
                data.evaluationRuns.map((run: any) => (
                  <div key={run.id} className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs flex justify-between">
                    <div>
                      <div className="font-bold">Dataset v{run.dataset_version} ({run.provider})</div>
                      <div className="text-slate-400">Passed {run.passed_cases}/{run.total_cases} cases</div>
                    </div>
                    <StatusBadge status="completed" />
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
