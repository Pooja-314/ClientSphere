'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton, formatCurrency } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';
import { Plus } from 'lucide-react';

export default function CompaniesPage() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', domain: '', industry: '', employeeCount: '250', city: '', country: '' });

  const { data, isLoading } = useQuery({ queryKey: ['companies'], queryFn: () => apiFetch('/companies') });

  const createMut = useMutation({
    mutationFn: () => apiFetch('/companies', { method: 'POST', body: JSON.stringify({ ...form, employeeCount: Number(form.employeeCount || 0) }) }),
    onSuccess: () => {
      toast('Company created', 'success');
      setShowCreate(false);
      qc.invalidateQueries({ queryKey: ['companies'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  return (
    <AppShell title="Companies & Accounts">
      <div className="space-y-4">
        <div className="flex justify-end">
          <button onClick={() => setShowCreate((s) => !s)} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">
            <Plus className="w-4 h-4" /> New Company
          </button>
        </div>

        {showCreate && (
          <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 md:grid-cols-6 gap-3">
            <input required placeholder="Company Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <input placeholder="Domain (e.g. acme.io)" value={form.domain} onChange={(e) => setForm({ ...form, domain: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <input placeholder="Industry" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <input type="number" placeholder="Employees" value={form.employeeCount} onChange={(e) => setForm({ ...form, employeeCount: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <button type="submit" className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">Save</button>
          </form>
        )}

        {isLoading ? <LoadingSkeleton rows={6} /> : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {(data?.data || []).map((co: any) => (
              <Link key={co.id} href={`/companies/${co.id}`} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm hover:border-indigo-400 transition-colors">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">{co.name}</h3>
                    <p className="text-xs text-slate-500">{co.industry || 'Enterprise'} • {co.city || co.country || 'Global'}</p>
                  </div>
                  <span className="text-[11px] text-indigo-600 font-semibold">{co.domain}</span>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 text-xs">
                  <div><span className="text-slate-400 block">Contacts</span><span className="font-bold">{co.contact_count}</span></div>
                  <div><span className="text-slate-400 block">Deals</span><span className="font-bold">{co.opportunity_count}</span></div>
                  <div><span className="text-slate-400 block">Open Pipe</span><span className="font-bold text-emerald-600">{formatCurrency(co.open_pipeline_value)}</span></div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
