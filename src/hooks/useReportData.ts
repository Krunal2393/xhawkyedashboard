import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchReport } from '../services/reportApi';
import type { ReportName, ReportResponse } from '../types/report.types';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; response: ReportResponse };

export interface ReportData {
  status: LoadState['status'];
  errorMessage: string | null;
  response: ReportResponse | null;
  /** True while a request is running, including a refresh of data already on screen. */
  isFetching: boolean;
  reload: () => void;
}

// Switching between screens must not refetch: the last response of each report
// is kept for the session and replaced only by Refresh.
const cache = new Map<ReportName, ReportResponse>();

/** Fetches one report once. Sorting, filtering, paging and expanding never come back here. */
export function useReportData(name: ReportName): ReportData {
  const [state, setState] = useState<LoadState>(() => {
    const cached = cache.get(name);
    return cached ? { status: 'ready', response: cached } : { status: 'loading' };
  });
  const [requestToken, setRequestToken] = useState(0);
  const [isFetching, setIsFetching] = useState(false);
  // Guards against React StrictMode running the effect twice in development.
  const issuedToken = useRef(-1);

  useEffect(() => {
    if (issuedToken.current === requestToken) return;
    issuedToken.current = requestToken;
    if (requestToken === 0 && cache.has(name)) return;
    // A refresh keeps the rows on screen (and with them the filters, sort and
    // open rows) until the new ones arrive. The skeleton is only for a first load.
    setState((current) => (current.status === 'ready' ? current : { status: 'loading' }));
    setIsFetching(true);
    fetchReport(name).then(
      (response) => {
        cache.set(name, response);
        if (issuedToken.current !== requestToken) return;
        setState({ status: 'ready', response });
        setIsFetching(false);
      },
      (error: unknown) => {
        if (issuedToken.current !== requestToken) return;
        setState({ status: 'error', message: error instanceof Error ? error.message : 'The report could not be loaded.' });
        setIsFetching(false);
      },
    );
  }, [name, requestToken]);

  const reload = useCallback(() => setRequestToken((token) => token + 1), []);

  return {
    status: state.status,
    errorMessage: state.status === 'error' ? state.message : null,
    response: state.status === 'ready' ? state.response : null,
    isFetching,
    reload,
  };
}
