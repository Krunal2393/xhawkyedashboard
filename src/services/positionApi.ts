/**
 * The ONE data source of the MWPL ban screen.
 *
 * Live (default): GET /api/mwpl-ban-report — every base position and trade
 * record from the database in a single response (server/index.mjs →
 * Proc_mwplban_detail). In development Vite proxies /api to the API server.
 *
 * Demo data instead of the database:
 *   - add ?mock to the page URL (also ?mock=error, ?mock=empty), or
 *   - build with VITE_USE_MOCK_API=true
 *
 * The UI only ever imports `fetchPositions` from this file; grouping and
 * calculations run on whatever array it resolves with.
 */
import type { ApiRecord } from '../types/position.types';
import { fetchMockPositions } from './mockPositionApi';

const API_URL: string = import.meta.env.VITE_POSITION_API_URL ?? '/api/mwpl-ban-report';

function shouldUseMock(): boolean {
  if (import.meta.env.VITE_USE_MOCK_API === 'true') return true;
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('mock');
}

export const POSITION_API_SOURCE: 'mock' | 'live' = shouldUseMock() ? 'mock' : 'live';

let callCount = 0;

/** Number of requests issued this session. Shown in the UI to prove expansion never refetches. */
export function getPositionApiCallCount(): number {
  return callCount;
}

async function fetchLivePositions(): Promise<ApiRecord[]> {
  let response: Response;
  try {
    response = await fetch(API_URL, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error('The position service could not be reached. Check that the API server is running.');
  }
  if (!response.ok) {
    let message = `The position service responded with HTTP ${response.status}.`;
    try {
      const body = (await response.json()) as { message?: unknown };
      if (typeof body.message === 'string') message = body.message;
    } catch {
      // Non-JSON error body: keep the generic message.
    }
    throw new Error(message);
  }
  const body: unknown = await response.json();
  const records = Array.isArray(body) ? body : (body as { records?: unknown } | null)?.records;
  if (!Array.isArray(records)) {
    throw new Error('The position service returned an unexpected response shape.');
  }
  return records as ApiRecord[];
}

export function fetchPositions(): Promise<ApiRecord[]> {
  callCount += 1;
  return POSITION_API_SOURCE === 'mock' ? fetchMockPositions() : fetchLivePositions();
}
