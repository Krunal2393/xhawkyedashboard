/**
 * Data source of the Main, Underlying, Position and Scenario screens.
 *
 * Each screen makes ONE request: GET /api/<report-name>. The server calls the
 * stored procedure and returns its lines; all roll-ups, sorting, filtering and
 * totals happen in the browser (src/utils/reportProcessors.ts).
 */
import type { ReportName, ReportResponse, ReportRow } from '../types/report.types';

export async function fetchReport(name: ReportName): Promise<ReportResponse> {
  let response: Response;
  try {
    response = await fetch(`/api/${name}`, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error('The report service could not be reached. Check that the API server is running.');
  }
  if (!response.ok) {
    let message = `The report service responded with HTTP ${response.status}.`;
    try {
      const body = (await response.json()) as { message?: unknown };
      if (typeof body.message === 'string') message = body.message;
    } catch {
      // Non-JSON error body: keep the generic message.
    }
    throw new Error(message);
  }
  const body = (await response.json()) as Partial<ReportResponse> | null;
  if (!body || !Array.isArray(body.rows)) {
    throw new Error('The report service returned an unexpected response shape.');
  }
  return {
    generatedAt: typeof body.generatedAt === 'string' ? body.generatedAt : new Date().toISOString(),
    notes: Array.isArray(body.notes) ? body.notes.filter((note): note is string => typeof note === 'string') : [],
    rows: body.rows as ReportRow[],
  };
}
