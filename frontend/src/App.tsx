import { useRef, useState } from 'react';
import { cancelSearch, searchHotels, type SearchParams, type SearchResponse } from './api';
import { ResultCard } from './ResultCard';
import { SearchForm } from './SearchForm';

export function App() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const currentId = useRef<string | null>(null);

  async function handleSearch(params: SearchParams) {
    const searchId = crypto.randomUUID();
    currentId.current = searchId;
    setLoading(true);
    setResult(null);
    let response: SearchResponse;
    try {
      response = await searchHotels(params, searchId);
    } catch {
      response = { status: 'ERROR', message: 'Could not reach the server. Is the backend running?' };
    }
    if (currentId.current !== searchId) return; // a newer search replaced this one
    setResult(response);
    setLoading(false);
  }

  async function handleCancel() {
    const id = currentId.current;
    if (!id) return;
    try {
      await cancelSearch(id); // the pending search request then resolves with status CANCELLED
    } catch {
      currentId.current = null;
      setLoading(false);
      setResult({ status: 'ERROR', message: 'Could not send the cancel request.' });
    }
  }

  return (
    <main>
      <h1>Hotel Rate Comparator</h1>
      <p className="subtitle">Finds the cheapest hotel across two suppliers.</p>
      <SearchForm loading={loading} onSearch={handleSearch} onCancel={handleCancel} />
      {loading && <p className="loading">Searching suppliers…</p>}
      {result && <ResultCard result={result} />}
    </main>
  );
}
