'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';

export default function IntegrationsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['integrations'], queryFn: () => apiFetch('/integrations') });

  return (
    <AppShell title="External Integrations & Webhooks">
      {isLoading ? <LoadingSkeleton rows={5} /> : (
        <div className="space-y-6">
          <div className="rounded-2xl border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 px-4 py-3 text-xs text-sky-800 dark:text-sky-200">
            <strong>Sandbox Adapter Notice:</strong> All integrations run against deterministic local sandbox adapters until production third-party credentials are configured.
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(data?.data || []).map((intg: any) => (
              <div key={intg.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
                <div className="flex justify-between items-center">
                  <div className="font-bold text-sm">{intg.name}</div>
                  <StatusBadge status={intg.status} />
                </div>
                <div className="text-xs text-slate-500 uppercase">Type: {intg.provider_type} • Mode: {intg.mode}</div>
                <div className="text-[11px] font-mono bg-slate-50 dark:bg-slate-800 rounded-lg p-2 overflow-x-auto">
                  {JSON.stringify(intg.config)}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-bold">Recent Verified Webhook Events</h2>
            {(data?.recentWebhooks || []).length === 0 ? (
              <p className="text-xs text-slate-400">No webhook events received yet.</p>
            ) : (
              data.recentWebhooks.map((w: any) => (
                <div key={w.id} className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs flex justify-between">
                  <span>{w.source} • {w.event_type} ({w.external_event_id})</span>
                  <StatusBadge status={w.status} />
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
