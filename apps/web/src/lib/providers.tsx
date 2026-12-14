'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { clearAuthSession, getStoredUser, setAuthSession, UserProfile } from './api';

interface Toast {
  id: string;
  title: string;
  tone: 'success' | 'error' | 'info';
}

interface AppContextValue {
  user: UserProfile | null;
  dark: boolean;
  toggleTheme: () => void;
  loginSession: (access: string, refresh: string, user: UserProfile) => void;
  logoutSession: () => void;
  toast: (title: string, tone?: 'success' | 'error' | 'info') => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside Providers');
  return ctx;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 15000, retry: 1 } } })
  );
  const [user, setUser] = useState<UserProfile | null>(null);
  const [dark, setDark] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    setUser(getStoredUser());
    const savedTheme = localStorage.getItem('cs_theme');
    if (savedTheme === 'dark') {
      setDark(true);
      document.documentElement.classList.add('dark');
    }
  }, []);

  const toggleTheme = () => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      localStorage.setItem('cs_theme', next ? 'dark' : 'light');
      return next;
    });
  };

  const loginSession = (access: string, refresh: string, u: UserProfile) => {
    setAuthSession(access, refresh, u);
    setUser(u);
  };

  const logoutSession = () => {
    clearAuthSession();
    setUser(null);
    queryClient.clear();
  };

  const toast = (title: string, tone: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, title, tone }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3500);
  };

  return (
    <QueryClientProvider client={queryClient}>
      <AppContext.Provider value={{ user, dark, toggleTheme, loginSession, logoutSession, toast }}>
        {children}
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-xl px-4 py-3 text-sm font-medium shadow-lg border backdrop-blur ${
                t.tone === 'success'
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : t.tone === 'error'
                  ? 'bg-rose-600 text-white border-rose-500'
                  : 'bg-slate-900 text-white border-slate-700'
              }`}
            >
              {t.title}
            </div>
          ))}
        </div>
      </AppContext.Provider>
    </QueryClientProvider>
  );
}
