import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import ClubAccount from '@/components/ClubAccount';
import MyEvents from '@/components/MyEvents';
import ChangePasswordForm from '@/components/ChangePasswordForm';
import ProfileShell, { useSignedInProfile } from '@/components/ProfileShell';
import ProfileDetails from '@/components/ProfileDetails';
import type { UserProfile } from '@/services/authService';

const {
  mockProfile,
  mockHandleLogout,
  mockChangePassword,
  mockGetRegisteredEvents,
  mockCancelRegistration,
} = vi.hoisted(() => ({
  mockProfile: {
    id: 'vol-1',
    email: 'volunteer@example.org',
    role: 'volunteer' as const,
    username: 'Swimmer',
  },
  mockHandleLogout: vi.fn(),
  mockChangePassword: vi.fn(),
  mockGetRegisteredEvents: vi.fn(),
  mockCancelRegistration: vi.fn(),
}));

vi.mock('@/components/RoleGuard', () => ({
  default: ({
    allowedRole,
    children,
  }: {
    allowedRole: string;
    children: (profile: UserProfile, handleLogout: () => Promise<void>) => ReactNode;
  }) => (
    <div data-testid="role-guard" data-allowed-role={allowedRole}>
      {children(mockProfile, mockHandleLogout)}
    </div>
  ),
}));

vi.mock('@/repositories/supabasePasswordRepo', () => ({
  SupabasePasswordRepository: class {
    changePassword = mockChangePassword;
  },
}));

vi.mock('@/repositories/supabaseProfileEventRepo', () => ({
  SupabaseProfileEventRepository: class {
    getRegisteredEvents = mockGetRegisteredEvents;
    cancelRegistration = mockCancelRegistration;
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(cleanup);

describe('ClubAccount', () => {
  it('validates empty input, links a trimmed account with earned credits, and allows removing it', () => {
    render(<ClubAccount club="Triton Swim" creditsPerEvent={25} attendedEventsCount={3} />);

    expect(
      screen.getByText('You earn 25 credits for each event you attend. You can use them at Triton Swim.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Link club account' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a club account number.');

    fireEvent.change(screen.getByLabelText('Club account number'), { target: { value: '  ACC-42  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Link club account' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('ACC-42')).toBeInTheDocument();
    expect(screen.getByText('75 credits')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove club account' }));
    expect(screen.getByLabelText('Club account number')).toHaveValue('');
  });
});

describe('MyEvents', () => {
  it('shows loading placeholders while events are loading', () => {
    render(<MyEvents upcoming={[]} past={[]} loading={true} error={null} onCancel={vi.fn()} />);

    expect(screen.getAllByText('–')).toHaveLength(2);
    expect(screen.getByText('Loading your events…')).toBeInTheDocument();
  });

  it('shows empty states and load error when there are no events', () => {
    render(
      <MyEvents
        upcoming={[]}
        past={[]}
        loading={false}
        error="Database offline"
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load your events: Database offline');
    expect(screen.getByText('You have no upcoming shifts. Browse Find events to sign up.')).toBeInTheDocument();
    expect(screen.getByText('You have not attended any events yet.')).toBeInTheDocument();
  });

  it('renders upcoming and past events, handles cancellation state, and surfaces cancel errors', async () => {
    let resolveCancel!: () => void;
    const onCancel = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveCancel = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error('Cancel failed'))
      .mockRejectedValueOnce('unexpected');

    render(
      <MyEvents
        upcoming={[
          {
            id: 'reg-1',
            name: 'Spring Meet',
            date: '2026-05-10',
            shift: 'Timekeeper',
            location: 'Ballerup Pool',
          },
          {
            id: 'reg-2',
            name: 'Untitled event',
            date: '2026-06-01',
            shift: 'Volunteer shift',
            location: '',
          },
        ]}
        past={[
          {
            id: 'past-1',
            name: 'Winter Cup',
            date: '2026-01-15',
            shift: 'Registration desk',
            location: 'Main Hall',
          },
          {
            id: 'past-2',
            name: 'Untitled event',
            date: '2026-02-01',
            shift: 'Volunteer shift',
            location: '',
          },
        ]}
        loading={false}
        error={null}
        onCancel={onCancel}
      />,
    );

    expect(screen.getByText('Spring Meet')).toBeInTheDocument();
    expect(screen.getByText(/Ballerup Pool/)).toBeInTheDocument();
    expect(screen.getByText('Winter Cup')).toBeInTheDocument();
    expect(screen.getByText(/Main Hall/)).toBeInTheDocument();

    const cancelButtons = screen.getAllByRole('button', { name: 'Cancel registration' });
    fireEvent.click(cancelButtons[0]);

    expect(screen.getByRole('button', { name: 'Cancelling…' })).toBeDisabled();
    expect(cancelButtons[1]).toBeDisabled();
    expect(onCancel).toHaveBeenCalledWith('reg-1');

    resolveCancel();
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Cancel registration' })).toHaveLength(2));

    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel registration' })[0]);
    expect(await screen.findByRole('alert')).toHaveTextContent('Cancel failed');

    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel registration' })[1]);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not cancel your registration.');
  });
});

describe('ChangePasswordForm', () => {
  function renderInShell() {
    return render(
      <ProfileShell>
        <ChangePasswordForm />
      </ProfileShell>,
    );
  }

  it('validates required fields, length, confirmation match, and password difference', () => {
    renderInShell();

    const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Save password' }));

    submit();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your current password.');

    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'oldpass' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: '123' } });
    submit();
    expect(screen.getByRole('alert')).toHaveTextContent('Password must be at least 6 characters.');

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpass1' } });
    fireEvent.change(screen.getByLabelText('Repeat new password'), { target: { value: 'otherpass' } });
    submit();
    expect(screen.getByRole('alert')).toHaveTextContent('Passwords do not match.');

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'oldpass' } });
    fireEvent.change(screen.getByLabelText('Repeat new password'), { target: { value: 'oldpass' } });
    submit();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The new password must be different from the current password.',
    );
    expect(mockChangePassword).not.toHaveBeenCalled();
  });

  it('submits a valid password change, clears inputs, and handles repository errors', async () => {
    let resolveChange!: () => void;
    mockChangePassword
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveChange = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error('Wrong current password'))
      .mockRejectedValueOnce('unknown');

    renderInShell();

    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'oldpass' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpass1' } });
    fireEvent.change(screen.getByLabelText('Repeat new password'), { target: { value: 'newpass1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));

    expect(screen.getByRole('button', { name: 'Saving password...' })).toBeDisabled();
    expect(mockChangePassword).toHaveBeenCalledWith('volunteer@example.org', 'oldpass', 'newpass1');

    resolveChange();
    expect(await screen.findByRole('status')).toHaveTextContent('Your password has been changed.');
    expect(screen.getByLabelText('Current password')).toHaveValue('');
    expect(screen.getByLabelText('New password')).toHaveValue('');
    expect(screen.getByLabelText('Repeat new password')).toHaveValue('');

    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'wrongpass' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpass2' } });
    fireEvent.change(screen.getByLabelText('Repeat new password'), { target: { value: 'newpass2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong current password');

    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not change your password.');
  });
});

describe('ProfileShell', () => {
  it('throws when useSignedInProfile is called outside ProfileShell', () => {
    function OrphanConsumer() {
      useSignedInProfile();
      return null;
    }

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<OrphanConsumer />)).toThrow(
      'useSignedInProfile must be used inside ProfileShell.',
    );
    errorSpy.mockRestore();
  });

  it('renders navigation links, provides profile context, and handles logout success and error', async () => {
    function ProfileReader() {
      const profile = useSignedInProfile();
      return <p data-testid="ctx-email">{profile.email}</p>;
    }

    let resolveLogout!: () => void;
    mockHandleLogout
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveLogout = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error('Network error'));

    render(
      <ProfileShell>
        <ProfileReader />
      </ProfileShell>,
    );

    expect(screen.getByTestId('role-guard')).toHaveAttribute('data-allowed-role', 'volunteer');
    expect(screen.getByTestId('ctx-email')).toHaveTextContent('volunteer@example.org');
    expect(screen.getByRole('link', { name: 'My profile' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Calendar' })).toHaveAttribute('href', '/volunteer-calendar');
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute(
      'href',
      '/volunteer-dashboard?view=Overview',
    );

    fireEvent.click(screen.getByRole('link', { name: /Volunteer\s*Portal/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(screen.getByRole('button', { name: 'Logging out…' })).toBeDisabled();
    resolveLogout();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Log out' })).toBeEnabled());

    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not log out. Please try again.');
  });
});

describe('ProfileDetails', () => {
  const sampleUser = {
    id: 'vol-1',
    name: 'Maja Jensen',
    role: 'volunteer' as const,
    email: 'maja@example.org',
    phone: '+45 12 34 56 78',
    club: 'Triton Swim Ballerup',
  };

  it('loads registered events, cancels an upcoming registration, and renders dropdown sections', async () => {
    mockGetRegisteredEvents.mockResolvedValue({
      upcoming: [
        { id: 'reg-1', name: 'Autumn Gala', date: '2026-10-12', shift: 'Starter', location: 'Pool A' },
      ],
      past: [
        { id: 'past-1', name: 'Summer Meet', date: '2026-06-10', shift: 'Judge' },
        { id: 'past-2', name: 'Spring Meet', date: '2026-04-02', shift: 'Runner' },
      ],
    });
    mockCancelRegistration.mockResolvedValue(undefined);

    render(
      <ProfileShell>
        <ProfileDetails user={sampleUser} creditsPerEvent={10} />
      </ProfileShell>,
    );

    expect(screen.getByText('maja@example.org')).toBeInTheDocument();
    expect(screen.getByText('+45 12 34 56 78')).toBeInTheDocument();
    expect(screen.getByText('Triton Swim Ballerup')).toBeInTheDocument();

    expect(await screen.findByText('Autumn Gala')).toBeInTheDocument();
    expect(mockGetRegisteredEvents).toHaveBeenCalledWith('vol-1');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel registration' }));
    await waitFor(() => expect(screen.queryByText('Autumn Gala')).not.toBeInTheDocument());
    expect(mockCancelRegistration).toHaveBeenCalledWith('vol-1', 'reg-1');

    expect(screen.getByText('Change password')).toBeInTheDocument();
    expect(screen.getByText('Club account')).toBeInTheDocument();
  });

  it('displays an error when loading registered events fails', async () => {
    mockGetRegisteredEvents.mockRejectedValue(new Error('Supabase timeout'));

    render(
      <ProfileShell>
        <ProfileDetails user={sampleUser} creditsPerEvent={10} />
      </ProfileShell>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load your events: Supabase timeout',
    );
  });
});
