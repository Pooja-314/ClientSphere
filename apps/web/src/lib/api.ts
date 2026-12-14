export const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

export interface UserProfile {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  email: string;
  firstName: string;
  lastName: string;
  title?: string | null;
  roleCode: 'sales_rep' | 'sales_manager' | 'marketing_user' | 'support_user' | 'crm_admin';
  roleName: string;
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('cs_access_token');
}

export function setAuthSession(accessToken: string, refreshToken: string, user: UserProfile) {
  localStorage.setItem('cs_access_token', accessToken);
  localStorage.setItem('cs_refresh_token', refreshToken);
  localStorage.setItem('cs_user', JSON.stringify(user));
}

export function clearAuthSession() {
  localStorage.removeItem('cs_access_token');
  localStorage.removeItem('cs_refresh_token');
  localStorage.removeItem('cs_user');
}

export function getStoredUser(): UserProfile | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem('cs_user');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });

  if (res.status === 401 && typeof window !== 'undefined') {
    const refresh = localStorage.getItem('cs_refresh_token');
    if (refresh && !path.includes('/auth/')) {
      const refRes = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: refresh }),
      });
      if (refRes.ok) {
        const refData = await refRes.json();
        localStorage.setItem('cs_access_token', refData.accessToken);
        localStorage.setItem('cs_refresh_token', refData.refreshToken);
        headers.Authorization = `Bearer ${refData.accessToken}`;
        const retry = await fetch(`${API_BASE}${path}`, { ...options, headers });
        if (!retry.ok) {
          const err = await retry.json().catch(() => ({}));
          throw new Error(err?.error?.message || `Request failed (${retry.status})`);
        }
        return retry.json();
      }
      clearAuthSession();
    }
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `API Error (${res.status})`);
  }
  return res.json();
}
