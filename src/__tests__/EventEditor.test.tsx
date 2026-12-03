import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import EventEditor from '@/components/organizer/EventEditor';
import type { ClubEvent } from '@/services/eventService';

vi.mock('@/repositories/supabaseEventRepo', () => ({
  getClubs: vi.fn().mockResolvedValue([
    { id: 'test-club-id', name: 'Triton Swim Ballerup' },
  ]),
}));

vi.mock('@/services/attachmentService', () => ({
  getEventAttachments: vi.fn().mockResolvedValue([]),
  deleteEventAttachment: vi.fn().mockResolvedValue(undefined),
  getAttachmentUrl: vi.fn().mockResolvedValue('https://example.com/file.pdf'),
}));

function createDraft(overrides: Partial<ClubEvent> = {}): ClubEvent {
  return {
    id: 'e-new',
    clubId: 'test-club-id',
    name: '',
    description: '',
    location: '',
    startDate: '',
    endDate: '',
    deadline: '',
    contact: '',
    status: 'draft',
    shifts: [],
    ...overrides,
  };
}

describe('EventEditor', () => {
  it('blocks advancing from step 1 when required event fields are missing', async () => {
    render(
      <EventEditor
        initial={createDraft()}
        existing={false}
        onSave={vi.fn()}
        onDelete={vi.fn()}
        onCancel={vi.fn()}
        onDirty={vi.fn()}
      />
    );

    const continueButton = screen.getByRole('button', { name: 'Continue' });
    await waitFor(() => expect(continueButton).toBeEnabled());
    fireEvent.click(continueButton);

    expect(screen.getByRole('alert')).toHaveTextContent('Fix the highlighted fields to continue.');
    expect(screen.getByText('Enter the event name.')).toBeInTheDocument();
  });

  it('adds and removes shifts on step 2 and publishes once valid', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onDirty = vi.fn();
    const initial = createDraft({
      name: 'Spring Swim Meet',
      location: 'Ballerup Pool',
      description: 'Club swim meet',
      startDate: '2027-05-16',
      endDate: '2027-05-16',
      deadline: '2027-05-10',
      contact: 'coach@triton.dk',
    });

    render(
      <EventEditor
        initial={initial}
        existing={false}
        onSave={onSave}
        onDelete={vi.fn()}
        onCancel={vi.fn()}
        onDirty={onDirty}
      />
    );

    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('heading', { name: 'Plan shifts' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText('Add at least one shift before publishing.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Add shift' }));
    expect(onDirty).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole('button', { name: '+ Add shift' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove shift 2' }));

    fireEvent.change(screen.getByLabelText('Task name'), { target: { value: 'Timekeeping' } });
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '09:00' } });
    fireEvent.change(screen.getByLabelText('End time'), { target: { value: '12:00' } });
    fireEvent.change(screen.getByLabelText('Volunteers needed'), { target: { value: '4' } });

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('heading', { name: 'Review before saving' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Publish event' }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Spring Swim Meet',
          status: 'published',
          shifts: [expect.objectContaining({ task: 'Timekeeping', capacity: 4 })],
        }),
        []
      );
    });
  });

  it('surfaces an error alert when onSave throws', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('Could not reach database.'));
    const initial = createDraft({
      name: 'Autumn Cup',
      location: 'Ballerup Pool',
      description: 'Autumn competition',
      startDate: '2027-09-12',
      endDate: '2027-09-12',
      deadline: '2027-09-01',
      contact: 'coach@triton.dk',
      shifts: [
        {
          id: 's1',
          task: 'Setup',
          location: 'Poolside',
          date: '2027-09-12',
          start: '08:00',
          end: '10:00',
          capacity: 2,
          registrations: [],
        },
      ],
    });

    render(
      <EventEditor
        initial={initial}
        existing={false}
        onSave={onSave}
        onDelete={vi.fn()}
        onCancel={vi.fn()}
        onDirty={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish event' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach database.');
  });

  it('requires confirmation before deleting an existing event and surfaces delete errors', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const onDelete = vi.fn().mockRejectedValueOnce(new Error('Delete failed')).mockResolvedValueOnce(undefined);
    const initial = createDraft({
      id: 'evt-delete',
      name: 'Old Event',
      status: 'published',
    });

    const { rerender } = render(
      <EventEditor
        initial={initial}
        existing={false}
        onSave={vi.fn()}
        onDelete={onDelete}
        onCancel={vi.fn()}
        onDirty={vi.fn()}
      />
    );
    expect(screen.queryByRole('button', { name: 'Delete event' })).not.toBeInTheDocument();

    rerender(
      <EventEditor
        initial={initial}
        existing={true}
        onSave={vi.fn()}
        onDelete={onDelete}
        onCancel={vi.fn()}
        onDirty={vi.fn()}
      />
    );

    const deleteButton = screen.getByRole('button', { name: 'Delete event' });
    fireEvent.click(deleteButton);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(deleteButton);
    expect(await screen.findByRole('alert')).toHaveTextContent('Delete failed');
    expect(onDelete).toHaveBeenCalledWith('evt-delete');

    fireEvent.click(deleteButton);
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(2));
    confirm.mockRestore();
  });
});
