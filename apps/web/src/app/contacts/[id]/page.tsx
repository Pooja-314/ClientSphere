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
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState('');

  const { data, isLoading } = useQuery({ queryKey: ['contact', id], queryFn: () => apiFetch(`/contacts/${id}`) });
  const { data: companiesData } = useQuery({ queryKey: ['companies'], queryFn: () => apiFetch('/companies') });

  const linkMut = useMutation({
    mutationFn: () => apiFetch(`/contacts/${id}/companies`, { method: 'POST', body: JSON.stringify({ companyId, relationshipRole: role }) }),
    onSuccess: () => {
      toast('Company relationship added', 'success');
      qc.invalidateQueries({ queryKey: ['contact', id] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const updateTitleMut = useMutation({
    mutationFn: (jobTitle: string) =>
      apiFetch(`/contacts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ jobTitle: jobTitle.trim() || null }),
      }),
    onSuccess: () => {
      toast('Job title updated', 'success');
      setEditingTitle(false);
      qc.invalidateQueries({ queryKey: ['contact', id] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const c = data?.data;
  const contactChannels = c ? [c.email, c.phone].filter(Boolean).join(' • ') : '';

  return (
    <AppShell title={c ? `Contact: ${c.first_name} ${c.last_name}` : 'Contact Profile'}>
      {isLoading || !c ? <LoadingSkeleton rows={5} /> : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold">{c.first_name} {c.last_name}</h2>
                  {!editingTitle ? (
                    <div className="mt-1 flex items-center gap-2 text-xs">
                      {c.job_title ? (
                        <span className="font-medium text-slate-700 dark:text-slate-200">{c.job_title}</span>
                      ) : (
                        <span className="italic text-slate-400">No title set</span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setTitleInput(c.job_title || '');
                          setEditingTitle(true);
                        }}
                        className="text-[11px] font-semibold text-indigo-600 hover:underline"
                      >
                        Edit Job Title
                      </button>
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        updateTitleMut.mutate(titleInput);
                      }}
                      className="mt-2 flex flex-wrap items-center gap-2"
                    >
                      <input
                        aria-label="Job Title"
                        placeholder="Job Title (e.g. VP Engineering)"
                        value={titleInput}
                        onChange={(e) => setTitleInput(e.target.value)}
                        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs w-64"
                      />
                      <button
                        type="submit"
                        disabled={updateTitleMut.isPending}
                        className="rounded-xl bg-indigo-600 text-white px-3 py-1.5 text-xs font-semibold"
                      >
                        Save Title
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingTitle(false)}
                        className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs"
                      >
                        Cancel
                      </button>
                    </form>
                  )}
                  {contactChannels && <p className="text-xs text-slate-500 mt-1">{contactChannels}</p>}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div>
                <h3 className="text-sm font-bold">Associated Companies (Many-to-Many)</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Roles below are specific to each company relationship and independent of the contact&apos;s general job title.
                </p>
              </div>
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
