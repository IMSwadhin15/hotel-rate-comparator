import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SearchForm } from '../src/SearchForm';

function setup(loading = false) {
  const onSearch = vi.fn();
  const onCancel = vi.fn();
  render(<SearchForm loading={loading} onSearch={onSearch} onCancel={onCancel} />);
  return { onSearch, onCancel, user: userEvent.setup() };
}

describe('SearchForm', () => {
  test('shows validation errors and does not submit an empty form', async () => {
    const { onSearch, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(screen.getByText('City is required.')).toBeInTheDocument();
    expect(screen.getByText('Check-in date is required.')).toBeInTheDocument();
    expect(onSearch).not.toHaveBeenCalled();
  });

  test('rejects check-out that is not after check-in', async () => {
    const { onSearch, user } = setup();
    await user.type(screen.getByLabelText('City'), 'Paris');
    await user.type(screen.getByLabelText('Check-in Date'), '2030-01-12');
    await user.type(screen.getByLabelText('Check-out Date'), '2030-01-10');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(screen.getByText('Check-out must be after check-in.')).toBeInTheDocument();
    expect(onSearch).not.toHaveBeenCalled();
  });

  test('submits trimmed values when the form is valid', async () => {
    const { onSearch, user } = setup();
    await user.type(screen.getByLabelText('City'), '  Paris ');
    await user.type(screen.getByLabelText('Check-in Date'), '2030-01-10');
    await user.type(screen.getByLabelText('Check-out Date'), '2030-01-12');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(onSearch).toHaveBeenCalledWith({ city: 'Paris', checkIn: '2030-01-10', checkOut: '2030-01-12' });
  });

  test('while loading: inputs are disabled and Cancel calls onCancel', async () => {
    const { onCancel, user } = setup(true);
    expect(screen.getByLabelText('City')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
