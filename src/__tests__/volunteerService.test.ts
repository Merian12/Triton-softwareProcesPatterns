import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Booking, Shift } from '@/services/volunteerTypes';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getUser: mocks.getUser,
    },
    from: mocks.from,
    rpc: mocks.rpc,
  },
}));

import {
  addGuestsToBooking,
  availablePlaces,
  getVolunteerData,
  isRegistered,
  registerForShift,
  registrationClosed,
} from '@/services/volunteerService';

function createShift(overrides: Partial<Shift> = {}): Shift {
  return {
    id: 'shift-1',
    event_id: 'evt-1',
    title: 'Water station',
    description: 'Hand out water',
    location: 'Poolside',
    starts_at: '2099-05-16T08:00:00.000Z',
    ends_at: '2099-05-16T12:00:00.000Z',
    capacity: 5,
    registered_count: 2,
    status: 'open',
    contact: null,
    registration_deadline: '2099-05-10T23:59:00.000Z',
    ...overrides,
  };
}

function createQuery(data: unknown, error: Error | null = null) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    order: vi.fn(() => query),
    then: (
      onFulfilled?: (value: { data: unknown; error: Error | null }) => unknown,
      onRejected?: (reason: unknown) => unknown
    ) => Promise.resolve({ data, error }).then(onFulfilled, onRejected),
  };
  return query;
}

describe('volunteerService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('pure helpers', () => {
    it('evaluates registrationClosed for null, future, and past deadlines', () => {
      expect(registrationClosed(createShift({ registration_deadline: null }))).toBe(false);
      expect(registrationClosed(createShift({ registration_deadline: '2099-01-01T00:00:00.000Z' }))).toBe(false);
      expect(registrationClosed(createShift({ registration_deadline: '2000-01-01T00:00:00.000Z' }))).toBe(true);
    });

    it('calculates availablePlaces across open, closed, past-deadline, unlimited, and full shifts', () => {
      expect(availablePlaces(createShift({ capacity: 5, registered_count: 2 }))).toBe(3);
      expect(availablePlaces(createShift({ capacity: 2, registered_count: 5 }))).toBe(0);
      expect(availablePlaces(createShift({ capacity: null }))).toBeNull();
      expect(availablePlaces(createShift({ status: 'closed' }))).toBe(0);
      expect(availablePlaces(createShift({ registration_deadline: '2000-01-01T00:00:00.000Z' }))).toBe(0);
    });

    it('checks whether a shift is present in bookings', () => {
      const shift = createShift();
      const booking: Booking = {
        id: 'reg-1',
        shift_id: shift.id,
        status: 'registered',
        guests: [],
        event: { id: 'evt-1', title: 'Meet', status: 'published', shifts: [shift] },
        shift,
      };
      expect(isRegistered(shift, [booking])).toBe(true);
      expect(isRegistered(createShift({ id: 'shift-2' }), [booking])).toBe(false);
    });
  });

  describe('getVolunteerData', () => {
    it('returns only published events and joins shifts, active registrations, and guests', async () => {
      const shift = createShift();
      mocks.from.mockImplementation((table: string) => {
        if (table === 'events') {
          return createQuery([
            { id: 'evt-1', title: 'Published Meet', status: 'published' },
            { id: 'evt-2', title: 'Hidden Draft', status: 'draft' },
          ]);
        }
        if (table === 'shifts') return createQuery([shift]);
        if (table === 'registrations') {
          return createQuery([
            { id: 'reg-1', shift_id: 'shift-1', status: 'registered' },
            { id: 'reg-2', shift_id: 'shift-1', status: 'cancelled' },
          ]);
        }
        if (table === 'registration_guests') {
          return createQuery([{ id: 'g-1', registration_id: 'reg-1', full_name: 'Emil' }]);
        }
        return createQuery([]);
      });

      const data = await getVolunteerData('vol-1');
      expect(data.events).toHaveLength(1);
      expect(data.events[0].id).toBe('evt-1');
      expect(data.events[0].shifts).toHaveLength(1);
      expect(data.bookings).toHaveLength(1);
      expect(data.bookings[0].guests).toEqual([{ id: 'g-1', registration_id: 'reg-1', full_name: 'Emil' }]);
    });

    it('throws when loading events fails', async () => {
      mocks.from.mockImplementation((table: string) => {
        if (table === 'events') return createQuery(null, new Error('Events failed'));
        return createQuery([]);
      });

      await expect(getVolunteerData('vol-1')).rejects.toThrow('Events failed');
    });
  });

  describe('registerForShift', () => {
    it('rejects closed, past-deadline, and full shifts before calling auth or RPC', async () => {
      await expect(registerForShift(createShift({ status: 'closed' }), 'vol-1')).rejects.toThrow(
        'This shift is not open.'
      );
      await expect(
        registerForShift(createShift({ registration_deadline: '2000-01-01T00:00:00.000Z' }), 'vol-1')
      ).rejects.toThrow('The registration deadline has passed.');
      await expect(
        registerForShift(createShift({ capacity: 2, registered_count: 2 }), 'vol-1')
      ).rejects.toThrow('This shift has no available places.');
      expect(mocks.getUser).not.toHaveBeenCalled();
    });

    it('rejects when authenticated user does not match volunteerId', async () => {
      mocks.getUser.mockResolvedValue({ data: { user: { id: 'other-user' } }, error: null });

      await expect(registerForShift(createShift(), 'vol-1')).rejects.toThrow(
        'Could not verify volunteer identity.'
      );
      expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it('registers volunteer with guests via RPC when valid', async () => {
      mocks.getUser.mockResolvedValue({ data: { user: { id: 'vol-1' } }, error: null });
      mocks.rpc.mockResolvedValue({ data: 'reg-1', error: null });

      await expect(registerForShift(createShift(), 'vol-1', ['Emil'])).resolves.toBeUndefined();
      expect(mocks.rpc).toHaveBeenCalledWith('register_shift_with_guests', {
        p_shift_id: 'shift-1',
        p_guest_names: ['Emil'],
      });
    });
  });

  describe('addGuestsToBooking', () => {
    it('rejects closed, past-deadline, or mismatched shifts and succeeds when valid', async () => {
      const shift = createShift();
      const booking: Booking = {
        id: 'reg-1',
        shift_id: shift.id,
        status: 'registered',
        guests: [],
        event: { id: 'evt-1', title: 'Meet', status: 'published', shifts: [shift] },
        shift,
      };

      await expect(
        addGuestsToBooking(booking, createShift({ registration_deadline: '2000-01-01T00:00:00.000Z' }), ['Emil'])
      ).rejects.toThrow('The registration deadline has passed.');

      await expect(
        addGuestsToBooking(booking, createShift({ status: 'closed' }), ['Emil'])
      ).rejects.toThrow('This shift is not open.');

      await expect(
        addGuestsToBooking(booking, createShift({ id: 'other-shift' }), ['Emil'])
      ).rejects.toThrow('Registration does not match this shift.');

      mocks.rpc.mockResolvedValue({ data: null, error: null });
      await expect(addGuestsToBooking(booking, shift, ['Emil'])).resolves.toBeUndefined();
      expect(mocks.rpc).toHaveBeenCalledWith('add_registration_guests', {
        p_registration_id: 'reg-1',
        p_guest_names: ['Emil'],
      });
    });
  });
});
