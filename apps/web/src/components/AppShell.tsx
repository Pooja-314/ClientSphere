'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity, BarChart3, Bell, Bot, Building2, Calendar, CheckSquare, Copy, Database,
  GitBranch, Kanban, LayoutDashboard, LogOut, Mail, Menu, Moon, Phone, Plug,
  Search, Settings, Shield, Sparkles, Sun, TrendingUp, Upload, UserCheck, Users, Workflow,
} from 'lucide-react';
import { useApp } from '@/lib/providers';
import { apiFetch } from '@/lib/api';

const NAV_GROUPS = [
  {
    label: 'Core CRM',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { href: '/leads', label: 'Leads', icon: UserCheck },
      { href: '/contacts', label: 'Contacts', icon: Users },
      { href: '/companies', label: 'Companies', icon: Building2 },
      { href: '/opportunities', label: 'Opportunities', icon: TrendingUp },
      { href: '/pipeline', label: 'Pipeline Kanban', icon: Kanban },
    ],
  },
  {
    label: 'Engagement',
    items: [
      { href: '/activities', label: 'Activities', icon: Activity },
      { href: '/tasks', label: 'Tasks', icon: CheckSquare },
      { href: '/calls', label: 'Calls', icon: Phone },
      { href: '/emails', label: 'Email Activities', icon: Mail },
      { href: '/calendar', label: 'Calendar', icon: Calendar },
    ],
  },
  {
    label: 'Intelligence & AI',
    items: [
      { href: '/forecasting', label: 'Sales Forecasting', icon: TrendingUp },
      { href: '/analytics', label: 'Sales Analytics', icon: BarChart3 },
      { href: '/ai-assistant', label: 'AI Sales Assistant', icon: Bot },
      { href: '/ai-knowledge', label: 'AI Knowledge Search', icon: Sparkles },
      { href: '/ai-monitoring', label: 'AI Eval & Monitoring', icon: Database },
    ],
  },
  {
    label: 'Data & Automation',
    items: [
      { href: '/imports', label: 'Import Center', icon: Upload },
      { href: '/duplicates', label: 'Duplicate Manager', icon: Copy },
      { href: '/automations', label: 'Automation Builder', icon: Workflow },
      { href: '/integrations', label: 'Integrations', icon: Plug },
    ],
  },
  {
    label: 'Governance',
    items: [
      { href: '/teams', label: 'Teams', icon: GitBranch },
      { href: '/users', label: 'Users', icon: Users },
      { href: '/roles', label: 'Roles & Permissions', icon: Shield },
      { href: '/audit-logs', label: 'Audit Logs', icon: Shield },
      { href: '/settings', label: 'System Settings', icon: Settings },
    ],
  },
];

export function AppShell({ title, children }: { title: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, dark, toggleTheme, logoutSession } = useApp();
  const [collapsed, setCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [showNotifs, setShowNotifs] = useState(false);

  useEffect(() => {
    if (!user && pathname !== '/login') {
      const stored = typeof window !== 'undefined' ? localStorage.getItem('cs_access_token') : null;
      if (!stored) router.replace('/login');
    }
  }, [user, pathname, router]);

  useEffect(() => {
    if (!user) return;
    apiFetch('/admin/notifications')
      .then((res) => setNotifications(res.data || []))
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (searchQuery.trim().length < 2) {
      setSearchResults(null);
      return;
    }
    const t = setTimeout(() => {
      apiFetch(`/admin/search?q=${encodeURIComponent(searchQuery)}`)
        .then((res) => setSearchResults(res))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Sidebar */}
      <aside
        className={`${
          collapsed ? 'w-16' : 'w-64'
        } shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col transition-all duration-200`}
      >
        <div className="h-16 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
          {!collapsed && (
            <Link href="/dashboard" className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center text-white font-bold shadow-sm">
                CS
              </div>
              <div>
                <div className="text-sm font-bold tracking-tight">ClientSphere</div>
                <div className="text-[10px] uppercase tracking-wider text-indigo-600 dark:text-indigo-400 font-semibold">
                  Enterprise CRM
                </div>
              </div>
            </Link>
          )}
          <button
            onClick={() => setCollapsed((c) => !c)}
            aria-label="Toggle sidebar"
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!collapsed && (
                <div className="px-2.5 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={item.label}
                      className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-base font-bold truncate">{title}</h1>
            {user && (
              <span className="hidden md:inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                {user.organizationName}
              </span>
            )}
          </div>

          {/* Global Search */}
          <div className="relative flex-1 max-w-md hidden sm:block">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search leads, contacts, companies, deals..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-9 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {searchResults && (
              <div className="absolute top-10 left-0 right-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3 space-y-2 z-50 text-xs">
                {['leads', 'contacts', 'companies', 'opportunities'].map((bucket) =>
                  searchResults[bucket]?.length > 0 ? (
                    <div key={bucket}>
                      <div className="text-[10px] font-bold uppercase text-slate-400 mb-1">{bucket}</div>
                      {searchResults[bucket].map((r: any) => (
                        <Link
                          key={r.id}
                          href={`/${bucket}/${r.id}`}
                          onClick={() => setSearchResults(null)}
                          className="block rounded-lg px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <span className="font-medium">{r.label}</span>
                          {r.sub && <span className="text-slate-400 ml-2">{r.sub}</span>}
                        </Link>
                      ))}
                    </div>
                  ) : null
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="relative">
              <button
                onClick={() => setShowNotifs((s) => !s)}
                aria-label="Notifications"
                className="relative p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-rose-500" />
                )}
              </button>
              {showNotifs && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-3 z-50">
                  <div className="text-xs font-bold mb-2">Notifications ({unreadCount} unread)</div>
                  {notifications.length === 0 ? (
                    <p className="text-xs text-slate-400 py-4 text-center">No notifications yet.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-64 overflow-y-auto">
                      {notifications.slice(0, 8).map((n) => (
                        <div key={n.id} className="rounded-lg bg-slate-50 dark:bg-slate-800 p-2 text-xs">
                          <div className="font-semibold">{n.title}</div>
                          <div className="text-slate-500 dark:text-slate-400">{n.message}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {user && (
              <div className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
                <div className="text-right hidden md:block">
                  <div className="text-xs font-semibold">
                    {user.firstName} {user.lastName}
                  </div>
                  <div className="text-[10px] text-slate-500">{user.roleName}</div>
                </div>
                <button
                  onClick={() => {
                    logoutSession();
                    router.push('/login');
                  }}
                  title="Sign out"
                  className="p-2 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-950 text-slate-500 hover:text-rose-600"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
