import { useEffect, useState } from 'react';
import { listRecords, onRecordsChanged, isLocked, type ListedRecord } from '../data/repository';
import { vault } from '../data/crypto';
import type { LifeRecord, RecordKind, Settings } from '../shared/types';
import { getSettings, onSettings } from '../shared/settings';
import { getLocalStatus, onLocalStatus, refreshLocalStatus } from '../ai/engine';

/** Live list of records (re-reads on change). */
export function useRecords(kind?: RecordKind): { records: ListedRecord[]; loading: boolean } {
  const [state, setState] = useState<{ records: ListedRecord[]; loading: boolean }>({ records: [], loading: true });
  useEffect(() => {
    let alive = true;
    const load = () => void listRecords(kind).then((records) => alive && setState({ records, loading: false }));
    load();
    const offR = onRecordsChanged(load);
    const offV = vault.onChange(load);
    return () => {
      alive = false;
      offR();
      offV();
    };
  }, [kind]);
  return state;
}

export function useUnlocked<K extends RecordKind>(kind: K): { records: Extract<LifeRecord, { kind: K }>[]; loading: boolean; locked: number } {
  const { records, loading } = useRecords(kind);
  const unlocked = records.filter((r): r is Extract<LifeRecord, { kind: K }> => !isLocked(r));
  return { records: unlocked, loading, locked: records.length - unlocked.length };
}

export function useVaultUnlocked(): boolean {
  const [u, setU] = useState(vault.isUnlocked());
  useEffect(() => vault.onChange(setU), []);
  return u;
}

export function useSettings(): Settings {
  const [s, setS] = useState(getSettings());
  useEffect(() => onSettings(setS), []);
  return s;
}

export function useOnline(): boolean {
  const [o, setO] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setO(true);
    const off = () => setO(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return o;
}

export function useLocalModel() {
  const [s, setS] = useState(getLocalStatus());
  useEffect(() => {
    void refreshLocalStatus(true);
    return onLocalStatus(setS);
  }, []);
  return s;
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | undefined; error: unknown; loading: boolean; reload: () => void } {
  const [state, setState] = useState<{ data: T | undefined; error: unknown; loading: boolean }>({ data: undefined, error: undefined, loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fn().then(
      (data) => alive && setState({ data, error: undefined, loading: false }),
      (error) => alive && setState({ data: undefined, error, loading: false }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { ...state, reload: () => setN((x) => x + 1) };
}
