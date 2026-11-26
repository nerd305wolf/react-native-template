import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { useEffect, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { alertFeed } from '../services/alertFeed';
import { incidentApi } from '../services/incidentApi';
import type { Incident, LiveAlertEvent, SeverityFilter } from '../types/incident';

export const BOOKMARKS_STORAGE_KEY = 'incident_queue:bookmarks';
let bookmarkWriteQueue = Promise.resolve();

interface QueueState {
  incidents: Incident[]; bookmarkedIds: string[]; query: string; severity: SeverityFilter;
  bookmarkedOnly: boolean; isLoading: boolean; liveAlertCount: number; now: number;
  lastSyncedAt: number; expandedId: string | null; notes: Record<string, string>;
  actionError: string | null; pendingAcks: string[];
  setQuery: (query: string) => void; setSeverity: (severity: SeverityFilter) => void;
  setBookmarkedOnly: (value: boolean) => void; setExpandedId: (id: string | null) => void;
  setNote: (id: string, note: string) => void; toggleBookmark: (id: string) => Promise<void>;
  acknowledge: (id: string) => Promise<void>; refresh: () => void;
}

export const useQueue = create<QueueState>((set, get) => ({
  incidents: incidentApi.getSeedIncidents(), bookmarkedIds: [], query: '', severity: 'ALL',
  bookmarkedOnly: false, isLoading: false, liveAlertCount: 0, now: Date.now(), lastSyncedAt: Date.now(),
  expandedId: null, notes: {}, actionError: null, pendingAcks: [],
  setQuery: (query) => set({ query }), setSeverity: (severity) => set({ severity }),
  setBookmarkedOnly: (bookmarkedOnly) => set({ bookmarkedOnly }), setExpandedId: (expandedId) => set({ expandedId }),
  setNote: (id, note) => set((state) => ({ notes: { ...state.notes, [id]: note } })),
  toggleBookmark: async (id) => {
    const current = get().bookmarkedIds;
    const next = current.includes(id) ? current.filter((saved) => saved !== id) : [...current, id];
    set({ bookmarkedIds: next });
    bookmarkWriteQueue = bookmarkWriteQueue.then(() => AsyncStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(next)));
    try { await bookmarkWriteQueue; }
    catch { /* Keep the optimistic in-memory value; a later toggle writes the latest list. */ }
  },
  acknowledge: async (id) => {
    if (get().pendingAcks.includes(id)) return;
    const before = get().incidents.find((item) => item.id === id);
    if (!before || before.status !== 'OPEN') return;
    set((state) => ({ pendingAcks: [...state.pendingAcks, id], actionError: null,
      incidents: state.incidents.map((item) => item.id === id ? { ...item, status: 'ACK' } : item) }));
    try {
      await incidentApi.acknowledgeIncident(id);
    } catch (error) {
      set((state) => ({ incidents: state.incidents.map((item) => item.id === id ? { ...item, status: 'OPEN' } : item),
        actionError: error instanceof Error ? error.message : 'Unable to acknowledge incident.' }));
    } finally {
      set((state) => ({ pendingAcks: state.pendingAcks.filter((pending) => pending !== id) }));
    }
  },
  refresh: () => { void refreshIncidents(get, set); },
}));

type StoreGet = typeof useQueue.getState;
type StoreSet = typeof useQueue.setState;
let searchController: AbortController | null = null;
let searchSequence = 0;
async function refreshIncidents(get: StoreGet, set: StoreSet) {
  searchController?.abort();
  const controller = new AbortController(); searchController = controller;
  const sequence = ++searchSequence; const query = get().query;
  set({ isLoading: true });
  try {
    const results = await incidentApi.searchIncidents(query, { signal: controller.signal });
    if (sequence !== searchSequence) return;
    const latest = get().incidents;
    set({ incidents: results.map((item) => { const prior = latest.find((old) => old.id === item.id); return prior ? { ...item, status: prior.status } : item; }), lastSyncedAt: Date.now() });
  } catch (error) { if (!(error instanceof Error && error.name === 'AbortError')) throw error; }
  finally { if (sequence === searchSequence) set({ isLoading: false }); }
}

function applyAlert(event: LiveAlertEvent) {
  useQueue.setState((state) => ({ liveAlertCount: state.liveAlertCount + 1,
    incidents: state.incidents.map((item) => item.id === event.incidentId ? { ...item, alertCount: item.alertCount + (event.deltaAlerts ?? 1), status: event.status ?? item.status, summary: event.summary ?? item.summary, updatedAt: event.timestamp } : item) }));
}

export function QueueProvider({ children }: { children: ReactNode }) {
  const query = useQueue((state) => state.query);
  useEffect(() => {
    let mounted = true;
    void AsyncStorage.getItem(BOOKMARKS_STORAGE_KEY).then((raw) => {
      if (!mounted || !raw) return;
      try { const value: unknown = JSON.parse(raw); if (Array.isArray(value) && value.every((id) => typeof id === 'string')) useQueue.setState({ bookmarkedIds: value }); } catch { /* Ignore malformed persisted data. */ }
    }).catch(() => undefined);
    const timer = setInterval(() => useQueue.setState({ now: Date.now() }), 1000);
    const unsubscribe = alertFeed.subscribe(applyAlert); alertFeed.start();
    const appState = AppState.addEventListener('change', (next) => { if (next === 'active') useQueue.getState().refresh(); });
    return () => { mounted = false; clearInterval(timer); unsubscribe(); appState.remove(); searchController?.abort(); alertFeed.stop(); };
  }, []);
  useEffect(() => { void refreshIncidents(useQueue.getState, useQueue.setState); }, [query]);
  return <>{children}</>;
}
