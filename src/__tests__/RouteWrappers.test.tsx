import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { UserProfile } from '@/services/authService';
import AboutPage from '@/app/about/page';
import ContactPage from '@/app/contact/page';
import FaqPage from '@/app/faq/page';
import HelpPage from '@/app/help/page';
import LoginPage from '@/app/login/page';
import AdminDashboardPage from '@/app/admin-dashboard/page';
import OrganizerDashboardPage from '@/app/organizer-dashboard/page';
import VolunteerDashboardPage from '@/app/volunteer-dashboard/page';
import ProfilePage from '@/app/profile/page';
import VolunteerCalendarPage from '@/app/volunteer-calendar/page';
import RootLayout, { metadata } from '@/app/layout';

const { mockHandleLogout } = vi.hoisted(() => ({
  mockHandleLogout: vi.fn(),
}));

vi.mock('next/font/google', () => ({
  Geist: () => ({ variable: '--font-geist-sans' }),
  Geist_Mono: () => ({ variable: '--font-geist-mono' }),
}));

vi.mock('@/components/InformationPage', () => ({
  default: ({ topic }: { topic: string }) => <div data-testid="info-page" data-topic={topic} />,
}));

vi.mock('@/components/LoginForm', () => ({
  default: () => <div data-testid="login-form" />,
}));

vi.mock('@/components/RoleGuard', () => ({
  default: ({
    allowedRole,
    children,
  }: {
    allowedRole: UserProfile['role'];
    children: (profile: UserProfile, handleLogout: () => Promise<void>) => ReactNode;
  }) => {
    const profile: UserProfile = {
      id: `${allowedRole}-1`,
      email: `${allowedRole}@example.org`,
      role: allowedRole,
      username: `User ${allowedRole}`,
    };
    return (
      <div data-testid="role-guard" data-allowed-role={allowedRole}>
        {children(profile, mockHandleLogout)}
      </div>
    );
  },
}));

vi.mock('@/components/organizer/OrganizerDashboard', () => ({
  default: ({ profile, onLogout }: { profile: UserProfile; onLogout: () => void }) => (
    <div data-testid="organizer-dashboard" data-role={profile.role}>
      <button type="button" onClick={onLogout}>
        Logout
      </button>
    </div>
  ),
}));

vi.mock('@/components/volunteer/VolunteerDashboard', () => ({
  default: ({ profile, onLogout }: { profile: UserProfile; onLogout: () => void }) => (
    <div data-testid="volunteer-dashboard" data-user-id={profile.id}>
      <button type="button" onClick={onLogout}>
        Logout
      </button>
    </div>
  ),
}));

vi.mock('@/components/volunteer/ExpandedCalendar', () => ({
  default: () => <div data-testid="expanded-calendar" />,
}));

vi.mock('@/components/ProfileShell', () => ({
  default: ({ children }: { children: ReactNode }) => <div data-testid="profile-shell">{children}</div>,
}));

vi.mock('@/components/ProfileDetails', () => ({
  default: ({ user, creditsPerEvent }: { user: { name: string }; creditsPerEvent: number }) => (
    <div data-testid="profile-details" data-user={user.name} data-credits={creditsPerEvent} />
  ),
}));

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(cleanup);

describe('Information & auth route wrappers', () => {
  it.each([
    ['about', AboutPage],
    ['contact', ContactPage],
    ['faq', FaqPage],
    ['help', HelpPage],
  ])('renders InformationPage with topic "%s"', (topic, Page) => {
    render(<Page />);
    expect(screen.getByTestId('info-page')).toHaveAttribute('data-topic', topic);
  });

  it('renders LoginForm on /login', () => {
    render(<LoginPage />);
    expect(screen.getByTestId('login-form')).toBeInTheDocument();
  });
});

describe('Dashboard & profile route wrappers', () => {
  it('guards /admin-dashboard for admins and renders OrganizerDashboard', () => {
    render(<AdminDashboardPage />);
    expect(screen.getByTestId('role-guard')).toHaveAttribute('data-allowed-role', 'admin');
    expect(screen.getByTestId('organizer-dashboard')).toHaveAttribute('data-role', 'admin');
  });

  it('guards /organizer-dashboard for organizers and renders OrganizerDashboard', () => {
    render(<OrganizerDashboardPage />);
    expect(screen.getByTestId('role-guard')).toHaveAttribute('data-allowed-role', 'organizer');
    expect(screen.getByTestId('organizer-dashboard')).toHaveAttribute('data-role', 'organizer');
  });

  it('guards /volunteer-dashboard for volunteers and renders VolunteerDashboard', () => {
    render(<VolunteerDashboardPage />);
    expect(screen.getByTestId('role-guard')).toHaveAttribute('data-allowed-role', 'volunteer');
    expect(screen.getByTestId('volunteer-dashboard')).toHaveAttribute('data-user-id', 'volunteer-1');
  });

  it('loads dummy profile data and renders ProfileShell and ProfileDetails on /profile', async () => {
    const element = await ProfilePage();
    render(element);

    expect(screen.getByTestId('profile-shell')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/\S+/);
    const details = screen.getByTestId('profile-details');
    expect(details).toHaveAttribute('data-user');
    expect(Number(details.getAttribute('data-credits'))).toBeGreaterThan(0);
  });
});

describe('VolunteerCalendarPage', () => {
  it('renders volunteer calendar navigation, ExpandedCalendar, and handles logout success and error', async () => {
    let resolveLogout!: () => void;
    mockHandleLogout
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveLogout = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error('Logout failed'));

    render(<VolunteerCalendarPage />);

    expect(screen.getByTestId('role-guard')).toHaveAttribute('data-allowed-role', 'volunteer');
    expect(screen.getByTestId('expanded-calendar')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Calendar' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'My profile' })).toHaveAttribute('href', '/profile');
    expect(screen.getByText('User volunteer')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: /Volunteer\s*Portal/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(screen.getByRole('button', { name: 'Logging out…' })).toBeDisabled();
    resolveLogout();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Log out' })).toBeEnabled());

    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not log out. Please try again.');
  });
});

describe('RootLayout', () => {
  it('exports expected metadata and renders children with the site footer', () => {
    expect(metadata.title).toBe('Volunteerportal');

    const tree = RootLayout({
      children: <main data-testid="layout-child">Hello</main>,
    } as Parameters<typeof RootLayout>[0]);

    expect(tree.props.lang).toBe('en');
    const body = tree.props.children;
    render(<>{body.props.children}</>);
    expect(screen.getByTestId('layout-child')).toHaveTextContent('Hello');
  });
});
