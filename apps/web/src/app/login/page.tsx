'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';
import { ShieldCheck, Sparkles } from 'lucide-react';

const DEMO_ACCOUNTS = [
  { label: 'CRM Admin (Acme)', email: 'admin@acme.clientsphere.demo' },
  { label: 'Sales Manager (Acme)', email: 'manager@acme.clientsphere.demo' },
  { label: 'Sales Rep 1 (NA Team)', email: 'rep1@acme.clientsphere.demo' },
  { label: 'Sales Rep 2 (EMEA Team)', email: 'rep2@acme.clientsphere.demo' },
  { label: 'Marketing User', email: 'marketing@acme.clientsphere.demo' },
  { label: 'Support User', email: 'support@acme.clientsphere.demo' },
  { label: 'Globex Admin (Tenant 2)', email: 'admin@globex.clientsphere.demo' },
];

export default function LoginPage() {
  const router = useRouter();
  const { loginSession, toast } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('admin@acme.clientsphere.demo');
  const [password, setPassword] = useState('Password123!');
  const [orgName, setOrgName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const payload =
        mode === 'login'
          ? { email, password }
          : { organizationName: orgName, email, password, firstName, lastName };
      const data = await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(payload) });
      loginSession(data.accessToken, data.refreshToken, data.user);
      toast(`Welcome, ${data.user.firstName}!`, 'success');
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-slate-950 text-white">
      <div className="hidden lg:flex flex-col justify-between p-12 bg-gradient-to-br from-indigo-950 via-slate-950 to-violet-950 border-r border-slate-800">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center font-bold text-lg">
            CS
          </div>
          <div>
            <div className="text-lg font-bold">ClientSphere</div>
            <div className="text-xs text-indigo-300">Enterprise CRM & Agentic Sales Intelligence</div>
          </div>
        </div>

        <div className="space-y-6 max-w-md">
          <div className="inline-flex items-center gap-2 rounded-full bg-indigo-500/15 border border-indigo-400/30 px-3 py-1 text-xs text-indigo-300">
            <Sparkles className="w-3.5 h-3.5" /> Multi-Tenant Enterprise Architecture
          </div>
          <h2 className="text-4xl font-bold leading-tight">
            Revenue Intelligence, Pipeline Precision, and Governed AI Workflows.
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            Strict tenant isolation, role-based access control across 5 enterprise roles, real-time Kanban pipelines,
            workflow automation with loop prevention, and grounded AI agents with human-in-the-loop approvals.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          Synthetic demo environment — all seeded data is fictional.
        </div>
      </div>

      <div className="flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-xl space-y-6">
          <div>
            <h1 className="text-2xl font-bold">{mode === 'login' ? 'Sign in to ClientSphere' : 'Create Organization'}</h1>
            <p className="text-xs text-slate-500 mt-1">
              {mode === 'login' ? 'Enter your workspace credentials or select a seeded demo role.' : 'Onboard a new isolated tenant workspace.'}
            </p>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1">Organization Name</label>
                  <input required value={orgName} onChange={(e) => setOrgName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">First Name</label>
                    <input required value={firstName} onChange={(e) => setFirstName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Last Name</label>
                    <input required value={lastName} onChange={(e) => setLastName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold mb-1">Work Email</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Password</label>
              <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold py-2.5 text-sm transition-colors"
            >
              {loading ? 'Authenticating...' : mode === 'login' ? 'Sign In' : 'Create Workspace'}
            </button>
          </form>

          <div className="text-center">
            <button
              type="button"
              onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
              className="text-xs font-medium text-indigo-600 hover:underline"
            >
              {mode === 'login' ? 'Need a new organization? Register here' : 'Already have an account? Sign in'}
            </button>
          </div>

          {mode === 'login' && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Quick-Fill Seeded Demo Roles (Password: Password123!)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword('Password123!');
                    }}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:border-indigo-300"
                  >
                    {acc.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
