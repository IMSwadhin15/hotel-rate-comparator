export interface SearchParams {
  city: string;
  checkIn: string;
  checkOut: string;
}

export interface Hotel {
  hotelId: string;
  name: string;
  price: number;
  supplier: 'A' | 'B';
}

export interface SearchResponse {
  status: 'SUCCESS' | 'NO_HOTELS' | 'ERROR' | 'CANCELLED';
  workflowId?: string;
  hotel?: Hotel;
  message?: string;
}

/**
 * Starts a search and resolves when the workflow finishes.
 * `searchId` is chosen by the client so the search can be cancelled while this request is still pending.
 * Business and server errors come back as `{ status: 'ERROR', message }`; only network failures throw.
 */
export async function searchHotels(
  params: SearchParams,
  searchId: string,
  signal?: AbortSignal,
): Promise<SearchResponse> {
  const res = await fetch('/api/search-hotels', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...params, searchId }),
    signal,
  });
  try {
    return (await res.json()) as SearchResponse;
  } catch {
    return { status: 'ERROR', message: `Server error (HTTP ${res.status}). Is the backend running?` };
  }
}

export async function cancelSearch(searchId: string): Promise<void> {
  await fetch(`/api/search-hotels/${encodeURIComponent(searchId)}/cancel`, { method: 'POST' });
}
