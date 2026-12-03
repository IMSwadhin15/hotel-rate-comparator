import { useState, type FormEvent } from 'react';
import type { SearchParams } from './api';

interface Props {
  loading: boolean;
  onSearch: (params: SearchParams) => void;
  onCancel: () => void;
}

export function validate(p: SearchParams): string[] {
  const errors: string[] = [];
  if (!p.city.trim()) errors.push('City is required.');
  if (!p.checkIn) errors.push('Check-in date is required.');
  if (!p.checkOut) errors.push('Check-out date is required.');
  if (p.checkIn && p.checkOut && p.checkOut <= p.checkIn) errors.push('Check-out must be after check-in.');
  return errors;
}

export function SearchForm({ loading, onSearch, onCancel }: Props) {
  const [city, setCity] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [errors, setErrors] = useState<string[]>([]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const params = { city: city.trim(), checkIn, checkOut };
    const found = validate(params);
    setErrors(found);
    if (found.length === 0) onSearch(params);
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <label>
        City
        <input value={city} onChange={(e) => setCity(e.target.value)} disabled={loading} placeholder="e.g. Paris" />
      </label>
      <label>
        Check-in Date
        <input type="date" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} disabled={loading} />
      </label>
      <label>
        Check-out Date
        <input type="date" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} disabled={loading} />
      </label>

      {errors.length > 0 && (
        <ul role="alert" className="errors">
          {errors.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}

      <div className="actions">
        <button type="submit" disabled={loading}>
          {loading ? 'Searching…' : 'Search'}
        </button>
        {loading && (
          <button type="button" className="secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
