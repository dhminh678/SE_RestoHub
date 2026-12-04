import { useEffect, useState } from 'react';
import type { MenuImageUpload, Role, Session, User } from './types';

export type { Role, Session, User };
export const apiOrigin = (import.meta.env?.VITE_API_URL as string | undefined)?.replace(/\/$/,'') ?? '';

export function getSession(): Session | null {
  try { return JSON.parse(sessionStorage.getItem('restohub.session') ?? 'null'); }
  catch { return null; }
}

export async function request<T>(path: string, body?: object, method = body ? 'POST' : 'GET', signal?: AbortSignal): Promise<T> {
  const token = getSession()?.token;
  const response = await fetch(`${apiOrigin}/api${path}`, {
    method, body: body ? JSON.stringify(body) : undefined, signal,
    headers: { ...(body && { 'Content-Type':'application/json' }), ...(token && { Authorization:`Bearer ${token}` }) },
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login') window.dispatchEvent(new Event('restohub.expired'));
    const detail = data?.fields ? Object.values(data.fields).flat().join(' · ') : '';
    throw new Error([data?.error ?? 'Không thể gửi yêu cầu', detail].filter(Boolean).join(' · '));
  }
  return data as T;
}

export async function uploadMenuImage(file: File): Promise<MenuImageUpload> {
  const token = getSession()?.token;
  const form = new FormData();
  form.append('image', file);
  const response = await fetch(`${apiOrigin}/api/menu-images`, {
    method: 'POST',
    body: form,
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('restohub.expired'));
    throw new Error(data?.error ?? 'Không thể tải ảnh lên');
  }
  return data as MenuImageUpload;
}

export function useData<T>(path: string | null, refresh: number) {
  const [result,setResult] = useState<{ path: string; value?: T; error?: string } | null>(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    void request<T>(path,undefined,'GET',controller.signal).then(
      (value) => { if (!controller.signal.aborted) setResult({ path,value }); },
      (error) => { if (!controller.signal.aborted) setResult({ path,error:error.message }); },
    );
    return () => controller.abort();
  },[path,refresh]);
  return result?.path === path ? result : null;
}

export const currency = (amount: string | number | bigint) =>
  new Intl.NumberFormat('vi-VN',{ style:'currency',currency:'VND' }).format(BigInt(amount));
export const dateTime = (value: string) => new Intl.DateTimeFormat('vi-VN',{
  dateStyle:'short',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh',
}).format(new Date(value));
