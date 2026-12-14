'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';
import { Search } from 'lucide-react';

export default function AiKnowledgePage() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [query, setQuery] = useState('discount approval policy MEDDPICC');
  const [hits, setHits] = useState<any[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  const { data: docs } = useQuery({ queryKey: ['knowledge-docs'], queryFn: () => apiFetch('/ai/knowledge') });

  const searchMut = useMutation({
    mutationFn: () => apiFetch('/ai/knowledge/search', { method: 'POST', body: JSON.stringify({ query, topK: 5 }) }),
    onSuccess: (res) => setHits(res.data || []),
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const ingestMut = useMutation({
    mutationFn: () => apiFetch('/ai/knowledge', { method: 'POST', body: JSON.stringify({ title, content, sourceType: 'playbook' }) }),
    onSuccess: () => {
      toast('Document chunked, embedded, and indexed', 'success');
      setTitle('');
      setContent('');
      qc.invalidateQueries({ queryKey: ['knowledge-docs'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  return (
    <AppShell title="AI Knowledge Base & Grounded RAG Search">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="text-sm font-bold">Tenant & Role-Aware Semantic Search</h2>
          <div className="flex gap-2">
            <input value={query} onChange={(e) => setQuery(e.target.value)} className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <button onClick={() => searchMut.mutate()} className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">
              <Search className="w-3.5 h-3.5" /> Search
            </button>
          </div>
          <div className="space-y-3">
            {hits.map((h) => (
              <div key={h.chunkId} className="rounded-xl bg-slate-50 dark:bg-slate-800 p-4 text-xs space-y-1">
                <div className="flex justify-between font-bold">
                  <span>{h.title}</span>
                  <span className="text-indigo-600">Score: {h.score}</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300">{h.snippet}</p>
                <div className="text-[10px] text-slate-400">Ref: {h.sourceRef}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          <form onSubmit={(e) => { e.preventDefault(); ingestMut.mutate(); }} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <h2 className="text-sm font-bold">Ingest New Knowledge Document</h2>
            <input required placeholder="Document Title" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <textarea required rows={4} placeholder="Document content (will be chunked & embedded)..." value={content} onChange={(e) => setContent(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent p-3 text-xs" />
            <button type="submit" className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">Index Document</button>
          </form>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
            <h2 className="text-sm font-bold">Authorized Indexed Documents ({docs?.data?.length || 0})</h2>
            {(docs?.data || []).map((d: any) => (
              <div key={d.id} className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs flex justify-between">
                <span className="font-semibold">{d.title}</span>
                <span className="text-slate-400 capitalize">{d.access_scope}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
