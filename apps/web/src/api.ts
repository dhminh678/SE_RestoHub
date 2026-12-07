import { useEffect, useState } from 'react';
import type { MenuImageUpload, Role, Session, User } from './types';

export type { Role, Session, User };
export const apiOrigin = (import.meta.env?.VITE_API_URL as string | undefined)?.replace(/\/$/,'') ?? '';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); this.name = 'ApiError'; }
}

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
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    if (response.status === 401 && path !== '/auth/login') window.dispatchEvent(new Event('restohub.expired'));
    const detail = data?.fields ? Object.values(data.fields).flat().join(' · ') : '';
    throw new ApiError([data?.error ?? 'Không thể gửi yêu cầu', detail].filter(Boolean).join(' · '), response.status);
  }
  return await response.json() as T;
}

async function uploadImage(path: string, file: File): Promise<MenuImageUpload> {
  const token = getSession()?.token;
  const form = new FormData();
  form.append('image', file);
  const response = await fetch(`${apiOrigin}/api${path}`, {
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

export function uploadMenuImage(file: File): Promise<MenuImageUpload> {
  return uploadImage('/menu-images', file);
}

export function uploadIngredientImage(file: File): Promise<MenuImageUpload> {
  return uploadImage('/ingredient-images', file);
}

export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const token = getSession()?.token;
  const response = await fetch(`${apiOrigin}/api${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('restohub.expired'));
    const data = await response.json().catch(() => null);
    throw new Error(data?.error ?? 'Không thể tải tệp báo cáo');
  }
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackName;
  const blobUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(blobUrl);
}

export function useData<T>(path: string | null, refresh: number) {
  const [result,setResult] = useState<{ path: string; value?: T; error?: string; loading: boolean } | null>(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    setResult((previous) => previous?.path === path
      ? { path, value: previous.value, loading: true }
      : { path, loading: true });
    void request<T>(path,undefined,'GET',controller.signal).then(
      (value) => { if (!controller.signal.aborted) setResult({ path,value,loading:false }); },
      (error) => { if (!controller.signal.aborted) setResult((previous) => ({
        path, value: previous?.path === path ? previous.value : undefined, error: error.message, loading: false,
      })); },
    );
    return () => controller.abort();
  },[path,refresh]);
  return result?.path === path ? result : null;
}

export const currency = (amount: string | number | bigint) =>
  new Intl.NumberFormat('vi-VN',{ style:'currency',currency:'VND' }).format(BigInt(amount));
export { dateTime } from './date-time';
