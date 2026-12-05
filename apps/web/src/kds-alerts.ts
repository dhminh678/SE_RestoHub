import { useCallback, useEffect, useRef, useState } from 'react';
import type { OrderItem } from './types.js';

export function formatWaitTime(sentAt: string | null, nowMs: number) {
  const sentMs = sentAt ? Date.parse(sentAt) : Number.NaN;
  if (!Number.isFinite(sentMs)) {
    return { label: 'Chưa có giờ gửi', ariaLabel: 'Chưa có giờ gửi', overdue: false };
  }
  const elapsedSec = Math.max(0, Math.floor((nowMs - sentMs) / 1_000));
  const totalMinutes = Math.floor(elapsedSec / 60);
  const seconds = elapsedSec % 60;
  const label = totalMinutes >= 60
    ? `${Math.floor(totalMinutes / 60)}:${String(totalMinutes % 60).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${String(totalMinutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const ariaLabel = totalMinutes >= 60
    ? `Đã chờ ${Math.floor(totalMinutes / 60)} giờ ${totalMinutes % 60} phút ${seconds} giây`
    : `Đã chờ ${totalMinutes} phút ${seconds} giây`;
  return { label, ariaLabel, overdue: elapsedSec >= 600 };
}

type BrowserWindowWithAudio = Window & {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
};

export type KdsAlertController = {
  soundEnabled: boolean;
  pendingScrollOrderId: string | null;
  highlightedOrderId: string | null;
  toggleSound: () => void;
  notifyIncomingOrder: (orderId: string) => void;
  syncQueueSnapshot: (items: OrderItem[]) => void;
  clearPendingScroll: () => void;
  clearHighlight: (orderId?: string) => void;
  reset: () => void;
};

function getAudioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  const win = window as BrowserWindowWithAudio;
  return win.AudioContext ?? win.webkitAudioContext;
}

function ensureAudioContext(ctxRef: { current: AudioContext | null }): AudioContext | null {
  try {
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return null;
    if (!ctxRef.current || ctxRef.current.state === 'closed') {
      ctxRef.current = new AudioCtx();
    }
    if (ctxRef.current.state === 'suspended') {
      void ctxRef.current.resume().catch(() => {});
    }
    return ctxRef.current;
  } catch {
    // Ignore unsupported or restricted Web Audio environments.
    return null;
  }
}

function playOrderChime(ctxRef: { current: AudioContext | null }) {
  try {
    const ctx = ensureAudioContext(ctxRef);
    if (!ctx) return;
    const now = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(880, now);
    oscillator.frequency.setValueAtTime(1174.66, now + 0.12);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.35);
  } catch {
    // Ignore audio playback failures in headless or muted browsers.
  }
}

/**
 * Coordinates KDS new-order audio chimes, deduping, and scroll targets across
 * Socket.IO events, reconnect reloads, and tab switches within a Chef session.
 */
export function useKdsAlerts(): KdsAlertController {
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [pendingScrollOrderId, setPendingScrollOrderId] = useState<string | null>(null);
  const [highlightedOrderId, setHighlightedOrderId] = useState<string | null>(null);
  const soundEnabledRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const knownOrderIdsRef = useRef<Set<string> | null>(null);
  const alertedOrderIdsRef = useRef<Set<string>>(new Set());

  const reset = useCallback(() => {
    soundEnabledRef.current = false;
    setSoundEnabled(false);
    setPendingScrollOrderId(null);
    setHighlightedOrderId(null);
    knownOrderIdsRef.current = null;
    alertedOrderIdsRef.current.clear();
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx && typeof ctx.close === 'function') {
      void ctx.close().catch(() => {});
    }
  }, []);

  useEffect(() => reset, [reset]);

  useEffect(() => {
    if (!highlightedOrderId) return;
    const timer = window.setTimeout(() => setHighlightedOrderId(null), 8_000);
    return () => window.clearTimeout(timer);
  }, [highlightedOrderId]);

  const toggleSound = useCallback(() => {
    const next = !soundEnabledRef.current;
    soundEnabledRef.current = next;
    setSoundEnabled(next);
    if (next) ensureAudioContext(audioCtxRef);
  }, []);

  const triggerForNewOrder = useCallback((orderId: string, playSound: boolean) => {
    if (alertedOrderIdsRef.current.has(orderId)) return false;
    alertedOrderIdsRef.current.add(orderId);
    knownOrderIdsRef.current?.add(orderId);
    if (playSound && soundEnabledRef.current) {
      playOrderChime(audioCtxRef);
    }
    setPendingScrollOrderId(orderId);
    setHighlightedOrderId(orderId);
    return true;
  }, []);

  const notifyIncomingOrder = useCallback((orderId: string) => {
    if (!orderId) return;
    triggerForNewOrder(String(orderId), true);
  }, [triggerForNewOrder]);

  const syncQueueSnapshot = useCallback((items: OrderItem[]) => {
    if (knownOrderIdsRef.current === null) {
      const initialIds = new Set(items.map((item) => item.order_id));
      knownOrderIdsRef.current = initialIds;
      for (const id of initialIds) {
        alertedOrderIdsRef.current.add(id);
      }
      return;
    }

    const groupedByOrder = new Map<string, OrderItem[]>();
    for (const item of items) {
      const group = groupedByOrder.get(item.order_id);
      if (group) group.push(item);
      else groupedByOrder.set(item.order_id, [item]);
    }

    const newlyArrivedQueuedIds: string[] = [];
    for (const [orderId, orderItems] of groupedByOrder) {
      if (knownOrderIdsRef.current.has(orderId)) continue;
      knownOrderIdsRef.current.add(orderId);
      const hasQueuedItem = orderItems.some((item) => item.status === 'QUEUED');
      if (hasQueuedItem && !alertedOrderIdsRef.current.has(orderId)) {
        newlyArrivedQueuedIds.push(orderId);
      } else {
        alertedOrderIdsRef.current.add(orderId);
      }
    }

    if (newlyArrivedQueuedIds.length > 0) {
      let played = false;
      for (const orderId of newlyArrivedQueuedIds) {
        triggerForNewOrder(orderId, !played);
        played = true;
      }
    }
  }, [triggerForNewOrder]);

  const clearPendingScroll = useCallback(() => {
    setPendingScrollOrderId(null);
  }, []);

  const clearHighlight = useCallback((orderId?: string) => {
    setHighlightedOrderId((current) => (!orderId || current === orderId ? null : current));
  }, []);

  return {
    soundEnabled,
    pendingScrollOrderId,
    highlightedOrderId,
    toggleSound,
    notifyIncomingOrder,
    syncQueueSnapshot,
    clearPendingScroll,
    clearHighlight,
    reset,
  };
}
