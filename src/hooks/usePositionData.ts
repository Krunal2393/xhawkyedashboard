import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchPositions, getPositionApiCallCount } from '../services/positionApi';
import type { ApiRecord, ProcessedPositionData } from '../types/position.types';
import { processPositionData } from '../utils/positionDataProcessor';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; records: ApiRecord[] };

export interface PositionData {
  status: LoadState['status'];
  errorMessage: string | null;
  data: ProcessedPositionData | null;
  processingMs: number;
  apiCallCount: number;
  reload: () => void;
}

/**
 * Fetches the single API response once and derives the hierarchy from it once.
 * Expanding rows, sorting, filtering and paging never come back through here.
 */
export function usePositionData(): PositionData {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [requestToken, setRequestToken] = useState(0);
  // Guards against React StrictMode running the effect twice in development.
  const issuedToken = useRef(-1);

  useEffect(() => {
    if (issuedToken.current === requestToken) return;
    issuedToken.current = requestToken;
    setState({ status: 'loading' });
    fetchPositions().then(
      (records) => {
        if (issuedToken.current === requestToken) setState({ status: 'ready', records });
      },
      (error: unknown) => {
        if (issuedToken.current !== requestToken) return;
        const message = error instanceof Error ? error.message : 'The position data could not be loaded.';
        setState({ status: 'error', message });
      },
    );
  }, [requestToken]);

  const records = state.status === 'ready' ? state.records : null;

  // Recomputed only when a new response arrives.
  const processed = useMemo(() => {
    if (!records) return null;
    const startedAt = performance.now();
    const data = processPositionData(records);
    return { data, processingMs: performance.now() - startedAt };
  }, [records]);

  const reload = useCallback(() => setRequestToken((token) => token + 1), []);

  return {
    status: state.status,
    errorMessage: state.status === 'error' ? state.message : null,
    data: processed?.data ?? null,
    processingMs: processed?.processingMs ?? 0,
    apiCallCount: getPositionApiCallCount(),
    reload,
  };
}
