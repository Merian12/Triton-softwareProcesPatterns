import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClubEvent } from '@/services/eventService';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    from: mocks.from,
    rpc: mocks.rpc,
  },
}));

import { getClubs, SupabaseEventRepository } from '@/repositories/supabaseEventRepo';

function createChain(result: { data?: unknown; error?: { message: string } | null; count?: number | null }) {
  const resolved = { data: result.data ?? null, error: result.error ?? null, count: result.count ?? null };
  const chain = {
    select: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    delete: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    order: vi.fn(() => chain),
    maybeSingle: vi.fn(() => Promise.resolve(resolved)),
    single: vi.fn(() => Promise.resolve(resolved)),
    then: (
      onFulfilled?: (value: typeof resolved) => unknown,
      onRejected?: (reason: unknown) => unknown
    ) => Promise.resolve(resolved).then(onFulfilled, onRejected),
  };
  return chain;
}

function createSampleEvent(overrides: Partial<ClubEvent> = {}): ClubEvent {
  return {
    id: 'evt-1',
    clubId: 'club-1',
    name: 'Spring Meet',
    description: 'Annual meet',
    location: 'Ballerup Pool',
    startDate: '2027-05-16',
    endDate: '2027-05-16',
    deadline: '2027-05-10',
    contact: 'coach@triton.dk',
    status: 'published',
    shifts: [
      {
        id: 'shift-1',
        task: 'Timekeeping',
        description: 'Record lap times',
        location: 'Poolside',
        date: '2027-05-16',
        start: '09:00',
        end: '12:00',
        capacity: 4,
        registrations: [],
      },
    ],
    ...overrides,
  };
}

describe('supabaseEventRepo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getClubs', () => {
    it('returns clubs ordered by name and throws on error', async () => {
      mocks.from
        .mockReturnValueOnce(createChain({ data: [{ id: 'club-1', name: 'Triton Swim Ballerup' }] }))
        .mockReturnValueOnce(createChain({ error: { message: 'Clubs query failed' } }));

      await expect(getClubs()).resolves.toEqual([{ id: 'club-1', name: 'Triton Swim Ballerup' }]);
      await expect(getClubs()).rejects.toThrow('Clubs query failed');
    });
  });

  describe('SupabaseEventRepository.list', () => {
    it('uses organizer names and aggregate staffing for the read-only admin list', async () => {
      const events = createChain({ data: [{
        id: 'evt-1',
        created_by: 'org-1',
        title: 'Spring Meet',
        starts_at: '2027-05-16T08:00:00Z',
        ends_at: '2027-05-16T18:00:00Z',
        status: 'published',
      }] });
      const shifts = createChain({ data: [{
        id: 'shift-1',
        event_id: 'evt-1',
        starts_at: '2027-05-16T08:00:00Z',
        ends_at: '2027-05-16T10:00:00Z',
        capacity: 4,
        registered_count: 3,
      }] });
      mocks.from.mockReturnValueOnce(events).mockReturnValueOnce(shifts);
      mocks.rpc.mockResolvedValue({ data: [
        { id: 'org-1', username: 'meet_coach', email: 'coach@example.com' },
      ] });

      await expect(new SupabaseEventRepository('admin-1', 'admin').list()).resolves.toMatchObject([
        { organizerName: 'meet_coach', shifts: [{ registeredCount: 3, registrations: [] }] },
      ]);
      expect(events.in).toHaveBeenCalledWith('status', ['published']);
      expect(mocks.from.mock.calls).toEqual([['events'], ['shifts']]);
    });

    it('maps events, shifts, and volunteer profiles into ClubEvent objects', async () => {
      mocks.from.mockImplementation((table: string) => {
        if (table === 'events') {
          return createChain({
            data: [
              {
                id: 'evt-1',
                club_id: 'club-1',
                title: 'Spring Meet',
                description: 'Annual meet',
                location: 'Ballerup Pool',
                starts_at: '2027-05-16T08:00:00.000Z',
                ends_at: '2027-05-16T18:00:00.000Z',
                deadline: '2027-05-10',
                contact: 'coach@triton.dk',
                status: 'published',
              },
            ],
          });
        }
        if (table === 'shifts') {
          return createChain({
            data: [
              {
                id: 'shift-1',
                event_id: 'evt-1',
                title: 'Timekeeping',
                description: 'Record lap times',
                location: 'Poolside',
                starts_at: '2027-05-16T07:00:00.000Z',
                ends_at: '2027-05-16T10:00:00.000Z',
                capacity: 4,
              },
            ],
          });
        }
        if (table === 'registrations') {
          return createChain({
            data: [{ id: 'reg-1', shift_id: 'shift-1', volunteer_id: 'vol-1', status: 'registered' }],
          });
        }
        if (table === 'profiles') {
          return createChain({
            data: [{ id: 'vol-1', username: 'swim_alex', email: 'alex@example.com' }],
          });
        }
        return createChain({ data: [] });
      });

      const repo = new SupabaseEventRepository('org-1');
      const events = await repo.list();

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        id: 'evt-1',
        clubId: 'club-1',
        name: 'Spring Meet',
        startDate: '2027-05-16',
        endDate: '2027-05-16',
        status: 'published',
      });
      expect(events[0].shifts[0]).toMatchObject({
        id: 'shift-1',
        task: 'Timekeeping',
        start: '09:00',
        end: '12:00',
        capacity: 4,
        registrations: [{ id: 'reg-1', name: 'swim_alex', email: 'alex@example.com' }],
      });
    });

    it('returns empty array when no events exist and throws on query error', async () => {
      const repo = new SupabaseEventRepository('org-1');

      mocks.from.mockReturnValueOnce(createChain({ data: [] }));
      await expect(repo.list()).resolves.toEqual([]);

      mocks.from.mockReturnValueOnce(createChain({ error: { message: 'Events fetch failed' } }));
      await expect(repo.list()).rejects.toThrow('Events fetch failed');
    });
  });

  describe('SupabaseEventRepository.save', () => {
    it('rejects missing or unavailable clubId', async () => {
      const repo = new SupabaseEventRepository('org-1');

      await expect(repo.save(createSampleEvent({ clubId: '' }))).rejects.toThrow('Please select a club.');

      mocks.from.mockReturnValueOnce(createChain({ data: [{ id: 'other-club', name: 'Other' }] }));
      await expect(repo.save(createSampleEvent({ clubId: 'club-1' }))).rejects.toThrow(
        'The selected club is not available.'
      );
    });

    it('blocks changing the club or reverting a published event to draft', async () => {
      const repo = new SupabaseEventRepository('org-1');

      mocks.from
        .mockReturnValueOnce(createChain({ data: [{ id: 'club-1', name: 'Triton' }] }))
        .mockReturnValueOnce(
          createChain({ data: { id: 'evt-1', club_id: 'club-2', status: 'draft' } })
        );
      await expect(repo.save(createSampleEvent({ clubId: 'club-1' }))).rejects.toThrow(
        'The club of an existing event cannot be changed.'
      );

      mocks.from
        .mockReturnValueOnce(createChain({ data: [{ id: 'club-1', name: 'Triton' }] }))
        .mockReturnValueOnce(
          createChain({ data: { id: 'evt-1', club_id: 'club-1', status: 'published' } })
        );
      await expect(repo.save(createSampleEvent({ status: 'draft' }))).rejects.toThrow(
        'A published event cannot become a draft.'
      );
    });

    it('blocks removing a shift with active registrations or lowering capacity below registered_count', async () => {
      const repo = new SupabaseEventRepository('org-1');

      mocks.from
        .mockReturnValueOnce(createChain({ data: [{ id: 'club-1', name: 'Triton' }] }))
        .mockReturnValueOnce(
          createChain({ data: { id: 'evt-1', club_id: 'club-1', status: 'published' } })
        )
        .mockReturnValueOnce(createChain({ data: [{ id: 'shift-1', registered_count: 2 }] }));
      await expect(repo.save(createSampleEvent({ shifts: [] }))).rejects.toThrow(
        'A shift with registrations cannot be removed.'
      );

      mocks.from
        .mockReturnValueOnce(createChain({ data: [{ id: 'club-1', name: 'Triton' }] }))
        .mockReturnValueOnce(
          createChain({ data: { id: 'evt-1', club_id: 'club-1', status: 'published' } })
        )
        .mockReturnValueOnce(createChain({ data: [{ id: 'shift-1', registered_count: 3 }] }));
      await expect(
        repo.save(
          createSampleEvent({
            shifts: [{ ...createSampleEvent().shifts[0], capacity: 2 }],
          })
        )
      ).rejects.toThrow('Capacity for "Timekeeping" cannot be lower than the registered count.');
    });

    it('inserts a new event, inserts its shifts, and updates final status', async () => {
      const repo = new SupabaseEventRepository('org-1');
      const eventInsertChain = createChain({ data: { id: 'evt-1' } });
      const shiftInsertChain = createChain({ data: { id: 'shift-1' } });
      const statusUpdateChain = createChain({ data: { id: 'evt-1' } });

      mocks.from
        .mockReturnValueOnce(createChain({ data: [{ id: 'club-1', name: 'Triton' }] })) // getClubs
        .mockReturnValueOnce(createChain({ data: null })) // existingEvent
        .mockReturnValueOnce(createChain({ data: [] })) // existingShifts
        .mockReturnValueOnce(eventInsertChain) // insert event
        .mockReturnValueOnce(shiftInsertChain) // insert shift
        .mockReturnValueOnce(statusUpdateChain); // update final status

      await expect(repo.save(createSampleEvent())).resolves.toBeUndefined();
      expect(eventInsertChain.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'evt-1',
          club_id: 'club-1',
          created_by: 'org-1',
          title: 'Spring Meet',
          status: 'draft',
        })
      );
      expect(shiftInsertChain.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'shift-1',
          event_id: 'evt-1',
          supervisor_id: 'org-1',
          title: 'Timekeeping',
          capacity: 4,
        })
      );
      expect(statusUpdateChain.update).toHaveBeenCalledWith({ status: 'published' });
    });
  });

  describe('SupabaseEventRepository.delete', () => {
    it('deletes an event by id and wraps Supabase errors', async () => {
      const repo = new SupabaseEventRepository('org-1');
      const deleteChain = createChain({ data: { id: 'evt-1' } });
      const errorChain = createChain({ error: { message: 'Permission denied' } });

      mocks.from.mockReturnValueOnce(deleteChain).mockReturnValueOnce(errorChain);

      await expect(repo.delete('evt-1')).resolves.toBeUndefined();
      expect(deleteChain.delete).toHaveBeenCalledTimes(1);
      expect(deleteChain.eq).toHaveBeenCalledWith('id', 'evt-1');

      await expect(repo.delete('evt-1')).rejects.toThrow(
        'Could not delete event: Permission denied'
      );
    });
  });
});
