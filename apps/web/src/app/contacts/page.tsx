'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';
import { Plus } from 'lucide-react';

export default function ContactsPage() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', phone: '', jobTitle: '' });

  const { data, isLoading } = useQuery({
    queryKey: ['contacts', search],
    queryFn: () => apiFetch(`/contacts${search ? `?search=${encodeURIComponent(search)}` : ''}`),
  });

  const createMut = useMutation({
    mutationFn: () => apiFetch('/contacts', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: () => {
      toast('Contact created', 'success');
      setShowCreate(false);
      setForm({ firstName: '', lastName: '', email: '', phone: '', jobTitle: '' });
      qc.invalidateQueries({ queryKey: ['contacts'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  return (
    <AppShell title="Contacts Directory">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search contacts..." className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs w-64" />
          <button onClick={() => setShowCreate((s) => !s)} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">
            <Plus className="w-4 h-4" /> New Contact
          </button>
        </div>

        {showCreate && (
          <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 md:grid-cols-6 gap-3">
            <input required placeholder="First Name *" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <input required placeholder="Last Name *" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <input placeholder="Job Title (e.g. VP Engineering)" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <input type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <button type="submit" className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">Save Contact</button>
          </form>
        )}

        {isLoading ? <LoadingSkeleton rows={6} /> : (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/50 text-left text-slate-500">
                <tr>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Job Title</th>
                  <th className="px-4 py-3">Associated Companies (Many-to-Many)</th>
                  <th className="px-4 py-3">Phone</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data?.data || []).map((c: any) => (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <Link href={`/contacts/${c.id}`} className="font-semibold text-indigo-600 hover:underline">
                        {c.first_name} {c.last_name}
                      </Link>
                      <div className="text-slate-400">{c.email || '—'}</div>
                    </td>
                    <td className="px-4 py-3">
                      {c.job_title ? (
                        <span>{c.job_title}</span>
                      ) : (
                        <span className="italic text-slate-400">No title set</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {(c.companies || []).map((co: any) => (
                          <Link key={co.companyId} href={`/companies/${co.companyId}`} className="rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 text-[11px] font-medium">
                            {co.companyName} ({co.relationshipRole})
                          </Link>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{c.phone || '—'}</td>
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
