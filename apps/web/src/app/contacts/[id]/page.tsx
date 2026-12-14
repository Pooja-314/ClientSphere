'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton, formatCurrency } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';

export default function ContactDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { toast } = useApp();
  const [companyId, setCompanyId] = useState('');
  const [role, setRole] = useState('Board Advisor');

  const { data, isLoading } = useQuery({ queryKey: ['contact', id], queryFn: () => apiFetch(`/contacts/${id}`) });
  const { data: companiesData } = useQuery({ queryKey: ['companies'], queryFn: () => apiFetch('/companies') });

  const linkMut = useMutation({
    mutationFn: () => apiFetch(`/contacts/${id}/companies`, { method: 'POST', body: JSON.stringify({ companyId, relationshipRole: role }) }),
    onSuccess: () => {
      toast('Company relationship added', 'success');
      qc.invalidateQueries({ queryKey: ['contact', id] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const c = data?.data;

  return (
    <AppShell title={c ? `Contact: ${c.first_name} ${c.last_name}` : 'Contact Profile'}>
      {isLoading || !c ? <LoadingSkeleton rows={5} /> : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <h2 className="text-xl font-bold">{c.first_name} {c.last_name}</h2>
              <p className="text-xs text-slate-500 mt-1">{c.job_title} • {c.email} • {c.phone}</p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <h3 className="text-sm font-bold">Associated Companies (Many-to-Many)</h3>
              <div className="space-y-2">
                {(data.companies || []).map((co: any) => (
                  <div key={co.id} className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-800 px-4 py-3 text-xs">
                    <div>
                      <Link href={`/companies/${co.id}`} className="font-semibold text-indigo-600 hover:underline">{co.name}</Link>
                      <span className="ml-2 text-slate-500">({co.relationship_role})</span>
                    </div>
                    {co.is_primary && <span className="rounded-full bg-emerald-100 text-emerald-700 px-2 py-0.5 text-[10px] font-semibold">Primary</span>}
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs">
                  <option value="">Select company to associate...</option>
                  {(companiesData?.data || []).map((co: any) => (
                    <option key={co.id} value={co.id}>{co.name}</option>
                  ))}
                </select>
                <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Role at company" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
                <button onClick={() => companyId && linkMut.mutate()} className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">Link Company</button>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-bold">Related Opportunities</h3>
            {(data.opportunities || []).map((o: any) => (
              <Link key={o.id} href={`/opportunities/${o.id}`} className="block rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs hover:ring-1 ring-indigo-400">
                <div className="font-semibold">{o.name}</div>
                <div className="text-slate-500 mt-0.5">{formatCurrency(o.amount)} • {o.probability}%</div>
              </Link>
            ))}
          </div>
        </div>
      )}
    </AppShell>
  );
}
