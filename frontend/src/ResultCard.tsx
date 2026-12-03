import type { SearchResponse } from './api';

export function ResultCard({ result }: { result: SearchResponse }) {
  switch (result.status) {
    case 'SUCCESS': {
      const h = result.hotel;
      if (!h) return <div className="card error">Unexpected response from the server.</div>;
      return (
        <div className="card success">
          <h2>{h.name}</h2>
          <p className="price">${h.price.toFixed(2)}</p>
          <p>Supplier {h.supplier}</p>
        </div>
      );
    }
    case 'NO_HOTELS':
      return <div className="card">{result.message ?? 'No hotels found'}</div>;
    case 'CANCELLED':
      return <div className="card">{result.message ?? 'Search cancelled'}</div>;
    default:
      return <div className="card error">{result.message ?? 'Something went wrong. Please try again.'}</div>;
  }
}
