'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton, StatusBadge, formatCurrency } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';

export default function CompanyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading } = useQuery({ queryKey: ['company', id], queryFn: () => apiFetch(`/companies/${id}`) });
  const co = data?.data;

  return (
    <AppShell title={co ? `Company: ${co.name}` : 'Company Profile'}>
      {isLoading || !co ? <LoadingSkeleton rows={5} /> : (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h2 className="text-xl font-bold">{co.name}</h2>
            <p className="text-xs text-slate-500 mt-1">{co.industry} • {co.revenue_range || ''} • {co.employee_count || 0} employees • {co.website}</p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="text-sm font-bold">Associated Contacts ({data.contacts.length})</h3>
              {data.contacts.map((c: any) => (
                <Link key={c.id} href={`/contacts/${c.id}`} className="block rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs">
                  <div className="font-semibold">{c.first_name} {c.last_name} <span className="text-indigo-500">({c.relationship_role})</span></div>
                  <div className="text-slate-400">{c.email}</div>
                </Link>
              ))}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="text-sm font-bold">Associated Opportunities ({data.opportunities.length})</h3>
              {data.opportunities.map((o: any) => (
                <Link key={o.id} href={`/opportunities/${o.id}`} className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs">
                  <div>
                    <div className="font-semibold">{o.name}</div>
                    <div className="text-slate-400">{o.stage_name}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold">{formatCurrency(o.amount)}</div>
                    <StatusBadge status={o.status} />
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
