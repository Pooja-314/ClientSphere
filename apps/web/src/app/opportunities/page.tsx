'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton, StatusBadge, formatCurrency } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';
import { Plus } from 'lucide-react';

export default function OpportunitiesPage() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', amount: '85000', expectedCloseDate: '2027-02-28', forecastCategory: 'pipeline' });

  const { data, isLoading } = useQuery({ queryKey: ['opportunities'], queryFn: () => apiFetch('/opportunities') });

  const createMut = useMutation({
    mutationFn: () => apiFetch('/opportunities', { method: 'POST', body: JSON.stringify({ ...form, amount: Number(form.amount) }) }),
    onSuccess: () => {
      toast('Opportunity created', 'success');
      setShowCreate(false);
      qc.invalidateQueries({ queryKey: ['opportunities'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  return (
    <AppShell title="Opportunities">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <Link href="/pipeline" className="rounded-xl border border-indigo-200 dark:border-indigo-800 px-3 py-2 text-xs font-semibold text-indigo-600">
            Switch to Kanban View
          </Link>
          <button onClick={() => setShowCreate((s) => !s)} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">
            <Plus className="w-4 h-4" /> New Opportunity
          </button>
        </div>

        {showCreate && (
          <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 md:grid-cols-5 gap-3">
            <input required placeholder="Opportunity Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="md:col-span-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <input type="number" required placeholder="Amount ($)" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <input type="date" value={form.expectedCloseDate} onChange={(e) => setForm({ ...form, expectedCloseDate: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <button type="submit" className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">Create</button>
          </form>
        )}

        {isLoading ? <LoadingSkeleton rows={6} /> : (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/50 text-left text-slate-500">
                <tr>
                  <th className="px-4 py-3">Opportunity</th>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Probability</th>
                  <th className="px-4 py-3">Forecast</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data?.data || []).map((o: any) => (
                  <tr key={o.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <Link href={`/opportunities/${o.id}`} className="font-semibold text-indigo-600 hover:underline">{o.name}</Link>
                      <div className="text-slate-400">{o.pipeline_name}</div>
                    </td>
                    <td className="px-4 py-3">{o.company_name || '—'}</td>
                    <td className="px-4 py-3"><StatusBadge status={o.stage_name} /></td>
                    <td className="px-4 py-3 font-bold">{formatCurrency(o.amount)}</td>
                    <td className="px-4 py-3">{o.probability}%</td>
                    <td className="px-4 py-3 capitalize">{(o.forecast_category || '').replace(/_/g, ' ')}</td>
                    <td className="px-4 py-3"><StatusBadge status={o.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
