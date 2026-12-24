/**
 * The ONE data source of the position grid.
 *
 * The UI only ever imports `fetchPositions` from this file. To go live:
 *   1. set VITE_USE_MOCK_API=false
 *   2. set VITE_POSITION_API_URL to the real endpoint
 * Nothing else changes — grouping and calculations run on whatever array
 * this function resolves with.
 */
import type { ApiRecord } from '../types/position.types';
import { fetchMockPositions } from './mockPositionApi';

const USE_MOCK = import.meta.env.VITE_USE_MOCK_API !== 'false';
const API_URL: string | undefined = import.meta.env.VITE_POSITION_API_URL;

export const POSITION_API_SOURCE: 'mock' | 'live' = USE_MOCK ? 'mock' : 'live';

let callCount = 0;

/** Number of requests issued this session. Shown in the UI to prove expansion never refetches. */
export function getPositionApiCallCount(): number {
  return callCount;
}

async function fetchLivePositions(): Promise<ApiRecord[]> {
  if (!API_URL) {
    throw new Error('VITE_POSITION_API_URL is not configured.');
  }
  const response = await fetch(API_URL, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`Position service responded with HTTP ${response.status}.`);
  }
  const body: unknown = await response.json();
  const records = Array.isArray(body) ? body : (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(records)) {
    throw new Error('Position service returned an unexpected response shape.');
  }
  return records as ApiRecord[];
}

export function fetchPositions(): Promise<ApiRecord[]> {
  callCount += 1;
  return USE_MOCK ? fetchMockPositions() : fetchLivePositions();
}
