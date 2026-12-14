'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton, StatusBadge, formatCurrency } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { Sparkles, Users } from 'lucide-react';

export default function OpportunityDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading } = useQuery({ queryKey: ['opportunity', id], queryFn: () => apiFetch(`/opportunities/${id}`) });
  const { data: aiIntel } = useQuery({ queryKey: ['opp-intel', id], queryFn: () => apiFetch(`/ai/opportunities/${id}/intelligence`), enabled: Boolean(id) });

  const o = data?.data;

  return (
    <AppShell title={o ? `Opportunity: ${o.name}` : 'Opportunity Details'}>
      {isLoading || !o ? <LoadingSkeleton rows={6} /> : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-xl font-bold">{o.name}</h2>
                  <p className="text-xs text-slate-500">{o.company_name || 'Account'} • {o.pipeline_name}</p>
                </div>
                <StatusBadge status={o.status} />
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div><span className="text-slate-400 block">Deal Amount</span><span className="font-bold text-base">{formatCurrency(o.amount)}</span></div>
                <div><span className="text-slate-400 block">Weighted Value</span><span className="font-bold text-emerald-600">{formatCurrency(Number(o.amount) * Number(o.probability) / 100)}</span></div>
                <div><span className="text-slate-400 block">Stage</span><span className="font-semibold">{o.stage_name} ({o.probability}%)</span></div>
                <div><span className="text-slate-400 block">Expected Close</span><span className="font-semibold">{o.expected_close_date || 'Not set'}</span></div>
              </div>
            </div>

            {/* Opportunity Team Members */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
              <h3 className="text-sm font-bold flex items-center gap-2"><Users className="w-4 h-4 text-indigo-500" /> Collaborating Opportunity Team ({data.teamMembers.length})</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {data.teamMembers.map((m: any) => (
                  <div key={m.id} className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs flex justify-between items-center">
                    <div>
                      <div className="font-semibold">{m.first_name} {m.last_name}</div>
                      <div className="text-slate-400 capitalize">{m.member_role.replace(/_/g, ' ')}</div>
                    </div>
                    <span className="rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 font-bold">{m.split_percent}% split</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Stage Transition Audit History */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
              <h3 className="text-sm font-bold">Stage Transition History</h3>
              <div className="space-y-2 text-xs">
                {data.stageHistory.map((h: any) => (
                  <div key={h.id} className="border-l-2 border-indigo-500 pl-3 py-1">
                    <div className="font-semibold">{h.from_stage_name ? `${h.from_stage_name} → ` : ''}{h.to_stage_name}</div>
                    <div className="text-slate-400">{h.notes || 'Stage updated'} • {new Date(h.created_at).toLocaleString()}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* AI Opportunity Intelligence */}
          <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-gradient-to-b from-indigo-50/70 to-white dark:from-indigo-950/30 dark:to-slate-900 p-5 space-y-4">
            <h3 className="text-sm font-bold flex items-center gap-2 text-indigo-700 dark:text-indigo-300">
              <Sparkles className="w-4 h-4" /> AI Opportunity Intelligence
            </h3>
            {aiIntel?.data && (
              <div className="space-y-4 text-xs">
                <p className="leading-relaxed">{aiIntel.data.dealSummary}</p>
                <div>
                  <div className="font-bold text-rose-600 mb-1">Risk Indicators</div>
                  <ul className="list-disc pl-4 space-y-1">{aiIntel.data.riskIndicators.map((r: string, i: number) => <li key={i}>{r}</li>)}</ul>
                </div>
                {aiIntel.data.missingInformation.length > 0 && (
                  <div>
                    <div className="font-bold text-amber-600 mb-1">Missing Information</div>
                    <ul className="list-disc pl-4 space-y-1">{aiIntel.data.missingInformation.map((m: string, i: number) => <li key={i}>{m}</li>)}</ul>
                  </div>
                )}
                <div>
                  <div className="font-bold text-emerald-600 mb-1">Suggested Next Actions (AI Recommendation)</div>
                  <ul className="list-disc pl-4 space-y-1">{aiIntel.data.suggestedNextActions.map((a: string, i: number) => <li key={i}>{a}</li>)}</ul>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
