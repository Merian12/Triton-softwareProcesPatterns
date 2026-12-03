import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import OrganizerDashboard from '@/components/organizer/OrganizerDashboard';

vi.mock('@/lib/supabaseClient', () => ({ supabase: {} }));

vi.mock('@/repositories/supabaseEventRepo', async () => {
  const { DemoEventRepository } = await import('@/repositories/demoEventRepo');
  return {
    getClubs: vi.fn().mockResolvedValue([
      { id: 'test-club-id', name: 'Triton Swim Ballerup' },
    ]),
    SupabaseEventRepository: class extends DemoEventRepository {},
  };
});

vi.mock('@/services/attachmentService', () => ({
  getEventAttachments: vi.fn().mockResolvedValue([]),
  uploadEventAttachment: vi.fn().mockResolvedValue(undefined),
  deleteEventAttachment: vi.fn().mockResolvedValue(undefined),
  getAttachmentUrl: vi.fn().mockResolvedValue('https://example.com/file.pdf'),
}));

const profile = { id: 'admin', email: 'admin@example.com', role: 'organizer' as const };
describe('Organizer dashboard', () => {
  it('shows registrations, filters full shifts and retains form values between steps', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<OrganizerDashboard profile={profile} onLogout={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Find events' }));
    fireEvent.click(await screen.findByRole('button', { name: 'View shifts for CPH Marathon' }));
    const shifts = screen.getByRole('region', { name: 'Shifts for CPH Marathon' });
    expect(within(shifts).getByText('Baggage and welcome')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Only shifts with available places'));
    expect(within(shifts).queryByText('Baggage and welcome')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit CPH Marathon' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'CPH nyt navn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByLabelText('Volunteers needed', { selector: 'input[id="shift.water.capacity"]' })).toHaveValue(6);
    expect(screen.getByRole('button', { name: 'Remove shift 1' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Name')).toHaveValue('CPH nyt navn');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(screen.getByLabelText('Location', { selector: 'input[id="shift.water.location"]' }), { target: { value: 'Ny vandpost' } });
    expect(screen.getByRole('heading', { name: 'Changes affect registrations' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Confirm');
    fireEvent.click(screen.getByRole('checkbox', { name: /I have reviewed/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Event saved.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'CPH nyt navn' })).toBeInTheDocument();
    expect(screen.getByText('Ny vandpost')).toBeInTheDocument();
    expect(screen.getByText('View volunteers (3)')).toBeInTheDocument();
  });
  it('asks before discarding and saves drafts', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<OrganizerDashboard profile={profile} onLogout={vi.fn()} />);
    const createButton = screen.getByRole('button', { name: /Create event/ });
    await waitFor(() => expect(createButton).toBeEnabled());
    fireEvent.click(createButton);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Nyt klubstævne' } });
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2027-10-01' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2027-10-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close form' }));
    expect(confirm).toHaveBeenCalled();
    expect(screen.getByLabelText('Name')).toHaveValue('Nyt klubstævne');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Draft saved.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Nyt klubstævne' })).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it('deletes an existing event after confirmation and removes it from the list', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<OrganizerDashboard profile={profile} onLogout={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Find events' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Triton club meet' }));

    fireEvent.click(screen.getByRole('button', { name: 'Delete event' }));
    expect(confirm).toHaveBeenCalled();
    expect(await screen.findByText('Event deleted successfully.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Triton club meet' })).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });
});

describe('Organizer navigation and calendar', () => {
  it('reuses the calendar, links every tab and shows one person per volunteer place', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-05-01T12:00:00'));
    try {
      render(<OrganizerDashboard profile={profile} onLogout={vi.fn()} />);
      const navigation = screen.getByRole('navigation', { name: 'Main navigation' });
      expect(within(navigation).getAllByRole('button').map(button => button.textContent)).toEqual(['Overview', 'Find events', 'My shifts', 'Messages']);
      const occupancy = await screen.findByRole('img', { name: 'CPH Marathon volunteer places: 5 of 8 filled' });
      expect(occupancy.querySelectorAll('svg')).toHaveLength(8);
      expect(Array.from(occupancy.querySelectorAll('svg')).filter(icon => icon.classList.contains('fill-[#86efac]'))).toHaveLength(5);
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      const calendar = screen.getByRole('region', { name: 'May 2027 shift calendar' });
      fireEvent.click(within(calendar).getByRole('button', { name: '16 May 2027, 2 shifts' }));
      expect(within(calendar).getByText('Water station')).toBeInTheDocument();
      fireEvent.click(within(calendar).getByRole('button', { name: 'Next month' }));
      expect(screen.getByRole('region', { name: 'June 2027 shift calendar' })).toBeInTheDocument();
      fireEvent.click(within(navigation).getByRole('button', { name: 'My shifts' }));
      expect(screen.getByRole('region', { name: 'Shift management' })).toBeInTheDocument();
      await act(async () => {
        fireEvent.click(within(navigation).getByRole('button', { name: 'Messages' }));
      });
      expect(screen.getByLabelText('Recipient email')).toBeInTheDocument();
      expect(screen.queryByText(/Eksempeldata|lokal demo|Offentliggjort/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
