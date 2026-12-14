'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';

const SAMPLE_CSV = `first_name,last_name,email,phone,company_name,job_title,source,estimated_value
Elena,Rostova,elena.rostova@aethercloud.io,+1-415-555-0301,AetherCloud Inc,VP of Engineering,demo_request,185000
Devon,Brooks,devon.brooks@finpulse.co,+1-212-555-0302,FinPulse,CTO,referral,240000
Elena,Rostova,elena.rostova@aethercloud.io,+1-415-555-0301,AetherCloud Inc,VP of Engineering,event,185000`;

export default function ImportsPage() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [fileName, setFileName] = useState('enterprise_leads_batch.csv');
  const [preview, setPreview] = useState<any>(null);

  const { data: jobs } = useQuery({ queryKey: ['import-jobs'], queryFn: () => apiFetch('/imports/jobs') });

  const previewMut = useMutation({
    mutationFn: () => apiFetch('/imports/preview', { method: 'POST', body: JSON.stringify({ csvText, fileName }) }),
    onSuccess: (res) => setPreview(res),
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const execMut = useMutation({
    mutationFn: () => apiFetch('/imports/execute', { method: 'POST', body: JSON.stringify({ csvText, fileName }) }),
    onSuccess: (res) => {
      toast(`Import finished: ${res.data.imported_rows} imported, ${res.data.duplicate_rows} duplicates skipped`, 'success');
      qc.invalidateQueries({ queryKey: ['import-jobs'] });
      qc.invalidateQueries({ queryKey: ['leads'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  return (
    <AppShell title="CSV Import Center">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="text-sm font-bold">Lead CSV Upload, Validation & Deduplication</h2>
          <input value={fileName} onChange={(e) => setFileName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
          <textarea rows={7} value={csvText} onChange={(e) => setCsvText(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent p-3 font-mono text-xs" />
          <div className="flex gap-2">
            <button onClick={() => previewMut.mutate()} className="rounded-xl border border-indigo-300 text-indigo-600 px-4 py-2 text-xs font-semibold">Validate & Preview</button>
            <button onClick={() => execMut.mutate()} disabled={execMut.isPending} className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">Execute Idempotent Import</button>
          </div>
          {preview && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs space-y-1">
              <div className="font-bold">Preview: {preview.totalRows} rows detected ({preview.validationErrors.length} validation errors)</div>
              <div className="text-slate-500">Headers: {preview.headers.join(', ')}</div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
          <h2 className="text-sm font-bold">Import History</h2>
          {(jobs?.data || []).map((j: any) => (
            <div key={j.id} className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs flex justify-between items-center">
              <div>
                <div className="font-semibold">{j.file_name}</div>
                <div className="text-slate-400">Imported: {j.imported_rows} • Dupes: {j.duplicate_rows} • Errors: {j.error_rows}</div>
              </div>
              <StatusBadge status={j.status} />
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
