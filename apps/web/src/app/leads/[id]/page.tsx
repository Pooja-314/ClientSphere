'use client';

import React, { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton, StatusBadge, formatCurrency } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';

export default function LeadDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { toast } = useApp();
  const [note, setNote] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['lead', id],
    queryFn: () => apiFetch(`/leads/${id}`),
  });

  const convertMut = useMutation({
    mutationFn: () => apiFetch(`/leads/${id}/convert`, { method: 'POST', body: JSON.stringify({ createOpportunity: true }) }),
    onSuccess: (res) => {
      toast('Lead converted into Contact, Company & Opportunity!', 'success');
      qc.invalidateQueries({ queryKey: ['lead', id] });
      if (res.data?.opportunityId) router.push(`/opportunities/${res.data.opportunityId}`);
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const statusMut = useMutation({
    mutationFn: (status: string) => apiFetch(`/leads/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: () => {
      toast('Lead status updated', 'success');
      qc.invalidateQueries({ queryKey: ['lead', id] });
    },
  });

  const noteMut = useMutation({
    mutationFn: () => apiFetch(`/leads/${id}/notes`, { method: 'POST', body: JSON.stringify({ content: note }) }),
    onSuccess: () => {
      setNote('');
      toast('Note added', 'success');
      qc.invalidateQueries({ queryKey: ['lead', id] });
    },
  });

  const lead = data?.data;

  return (
    <AppShell title={lead ? `Lead: ${lead.first_name} ${lead.last_name}` : 'Lead Details'}>
      {isLoading || !lead ? (
        <LoadingSkeleton rows={6} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold">{lead.first_name} {lead.last_name}</h2>
                  <p className="text-xs text-slate-500">{lead.job_title} at {lead.company_name || 'Unknown Company'}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={lead.status} />
                  {lead.status !== 'converted' && (
                    <button
                      onClick={() => convertMut.mutate()}
                      disabled={convertMut.isPending}
                      className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-semibold"
                    >
                      Convert to Deal
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div><span className="text-slate-400 block">Email</span><span className="font-medium">{lead.email || '—'}</span></div>
                <div><span className="text-slate-400 block">Phone</span><span className="font-medium">{lead.phone || '—'}</span></div>
                <div><span className="text-slate-400 block">Est. Value</span><span className="font-semibold">{formatCurrency(lead.estimated_value)}</span></div>
                <div><span className="text-slate-400 block">Lead Score</span><span className="font-bold text-indigo-600">{lead.score} / 100</span></div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                {['new', 'contacted', 'qualified', 'nurturing', 'unqualified'].map((st) => (
                  <button
                    key={st}
                    onClick={() => statusMut.mutate(st)}
                    className={`rounded-lg px-3 py-1 text-xs capitalize border ${
                      lead.status === st ? 'bg-indigo-600 text-white border-indigo-600' : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {/* Notes */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <h3 className="text-sm font-bold">Notes & Collaboration</h3>
              <div className="flex gap-2">
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Add a note about this lead..."
                  className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                />
                <button
                  onClick={() => note.trim() && noteMut.mutate()}
                  className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold"
                >
                  Save Note
                </button>
              </div>
              <div className="space-y-2">
                {(data.notes || []).map((n: any) => (
                  <div key={n.id} className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs">
                    <p>{n.content}</p>
                    <p className="text-[10px] text-slate-400 mt-1">{new Date(n.created_at).toLocaleString()}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Explainable Score Factors */}
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-bold mb-3">Explainable Lead Score ({lead.score}/100)</h3>
              <div className="space-y-2">
                {(lead.score_factors || []).map((f: any, i: number) => (
                  <div key={i} className="flex items-center justify-between text-xs rounded-lg bg-slate-50 dark:bg-slate-800 px-3 py-2">
                    <span>{f.reason}</span>
                    <span className="font-bold text-emerald-600">+{f.points}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-bold mb-3">Status History</h3>
              <div className="space-y-2 text-xs">
                {(data.history || []).length === 0 ? (
                  <p className="text-slate-400">No transitions recorded yet.</p>
                ) : (
                  data.history.map((h: any) => (
                    <div key={h.id} className="border-l-2 border-indigo-500 pl-3 py-1">
                      <div className="font-medium">{h.field_name}: {h.old_value} → {h.new_value}</div>
                      <div className="text-[10px] text-slate-400">{new Date(h.created_at).toLocaleString()}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
