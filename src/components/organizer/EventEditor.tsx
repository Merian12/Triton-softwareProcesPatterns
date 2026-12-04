'use client';
import { getClubs } from '@/repositories/supabaseEventRepo';
import { useLanguage } from '@/components/LanguageProvider';
import { useEffect, useRef, useState } from 'react';

import {
  affectedShifts,
  Club,
  ClubEvent,
  FieldErrors,
  Shift,
  validateEvent,
} from '@/services/eventService';

import type { EventAttachment } from '@/services/eventService';

import {
  getEventAttachments,
  deleteEventAttachment,
  getAttachmentUrl,
} from '@/services/attachmentService';

import {
  button,
  card,
  checkbox,
  dateLabel as formatDateLabel,
  input,
  panel,
  primary,
  textarea,
} from '@/components/portalStyles';

type Props = {
  initial: ClubEvent;
  existing: boolean;
  onSave: (event: ClubEvent, files?: File[]) => Promise<void>;
  onDelete: (eventId: string) => Promise<void>;
  onCancel: () => void;
  onDirty: (dirty: boolean) => void;
};

export default function EventEditor({
  initial,
  existing,
  onSave,
  onDelete,
  onCancel,
  onDirty,
}: Props) {
  const { t, locale } = useLanguage();

  const dateLabel = (value: string) =>
    value
      ? formatDateLabel(value, locale)
      : t('Not specified');

  const [event, setEvent] = useState<ClubEvent>(
    () => structuredClone(initial)
  );

  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attachments, setAttachments] = useState<EventAttachment[]>([]);
  const [attachmentsLoading, setAttachmentsLoading] = useState(existing);
  const [uploading, setUploading] = useState(false);
  const [attachmentError, setAttachmentError] = useState('');
  const [attachmentSuccess, setAttachmentSuccess] = useState('');
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  const [clubs, setClubs] = useState<Club[]>([]);
  const [clubsLoading, setClubsLoading] = useState(true);
  const [clubsError, setClubsError] = useState('');

  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!existing) return;

    let active = true;

    async function loadAttachments() {
      try {
        const data = await getEventAttachments(initial.id);
        if (active) {
          setAttachments(data);
          setAttachmentError('');
        }
      } catch (error) {
        if (active) {
          setAttachmentError(
            error instanceof Error
              ? error.message
              : 'Could not load attachments.'
          );
        }
      } finally {
        if (active) {
          setAttachmentsLoading(false);
        }
      }
    }

    void loadAttachments();

    return () => {
      active = false;
    };
  }, [existing, initial.id]);

const dirty =
  JSON.stringify(event) !== JSON.stringify(initial) ||
  pendingFiles.length > 0;

  const affected = affectedShifts(
    existing ? initial : undefined,
    event
  );

  useEffect(() => {
    let active = true;

    async function loadClubs() {
      try {
        const data = await getClubs();

        if (!active) return;

        setClubs(data);

        // Select Triton by default when creating an event.
        if (!existing) {
          const triton = data.find(club =>
            club.name.toLowerCase().includes('triton')
          );

          if (triton) {
            setEvent(previous => ({
              ...previous,
              clubId: previous.clubId || triton.id,
            }));
          }
        }
      } catch (error) {
        if (active) {
          setClubsError(
            error instanceof Error
              ? error.message
              : 'Could not load clubs.'
          );
        }
      } finally {
        if (active) {
          setClubsLoading(false);
        }
      }
    }

    void loadClubs();

    return () => {
      active = false;
    };
  }, [existing]);

  useEffect(() => {
    if (!dirty) return;

    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    window.addEventListener('beforeunload', warn);

    return () =>
      window.removeEventListener('beforeunload', warn);
  }, [dirty]);
function handleFileUpload(files: FileList | null) {
  if (!files || uploading || saving) return;

  setAttachmentError('');
  setAttachmentSuccess('');

  const selectedFiles = Array.from(files);

  const validFiles = selectedFiles.filter(
    file => file.size <= 10 * 1024 * 1024
  );

  if (validFiles.length !== selectedFiles.length) {
    setAttachmentError('Maximum 10 MB per file.');
  }

  if (validFiles.length > 0) {
    setPendingFiles(previous => [
      ...previous,
      ...validFiles,
    ]);

    onDirty(true);
  }
}

function handleRemovePendingFile(index: number) {
  const remaining = pendingFiles.filter(
    (_, i) => i !== index
  );

  setPendingFiles(remaining);

  onDirty(
    JSON.stringify(event) !== JSON.stringify(initial) ||
    remaining.length > 0
  );
}

async function handleDeleteAttachment(
  attachment: EventAttachment
) {
  if (uploading) return;

  if (!window.confirm(`Delete ${attachment.file_name}?`)) {
    return;
  }

  setUploading(true);
  setAttachmentError('');
  setAttachmentSuccess('');

  try {
    await deleteEventAttachment(attachment);

    setAttachments(previous =>
      previous.filter(item => item.id !== attachment.id)
    );

    setAttachmentSuccess('File deleted successfully.');
  } catch (error) {
    setAttachmentError(
      (error as Error)?.message || 'Could not delete file.'
    );
  } finally {
    setUploading(false);
  }
}

async function handleDownloadAttachment(
  attachment: EventAttachment
) {
  setAttachmentError('');

  try {
    const url = await getAttachmentUrl(attachment);
    window.location.assign(url);
  } catch (error) {
    setAttachmentError(
      (error as Error)?.message || 'Could not download file.'
    );
  }
}
  function update(next: ClubEvent) {
  setEvent(next);

  onDirty(
    JSON.stringify(next) !== JSON.stringify(initial) ||
    pendingFiles.length > 0
  );

  setAcknowledged(false);
}

  function updateShift(id: string, patch: Partial<Shift>) {
    update({
      ...event,
      shifts: event.shifts.map(s =>
        s.id === id ? { ...s, ...patch } : s
      ),
    });
  }

  function go(next: number) {
    setStep(next);

    setTimeout(() => heading.current?.focus(), 0);
  }

  function checkNext() {
    const all = validateEvent(event, true);

    if (!event.clubId) {
      all.clubId = 'Select a club.';
    }

    const relevant = Object.fromEntries(
      Object.entries(all).filter(([key]) =>
        step === 0
          ? !key.startsWith('shift')
          : key.startsWith('shift')
      )
    );

    setErrors(relevant);

    if (!Object.keys(relevant).length) {
      setFailure('');
      go(step + 1);
    } else {
      setFailure('Fix the highlighted fields to continue.');
    }
  }
  async function handleDeleteEvent(): Promise<void> {
  if (!existing || saving || uploading) return;

  const confirmed = window.confirm(
    `Are you sure you want to permanently delete "${initial.name}"?\n\n` +
    'All associated shifts, volunteer registrations and event posts will be deleted.\n\n' +
    'Unsaved changes will also be lost. This action cannot be undone.'
  );

  if (!confirmed) return;

  setSaving(true);
  setFailure('');

  try {
    await onDelete(initial.id);
  } catch (error) {
    setFailure(
      error instanceof Error
        ? error.message
        : 'Could not delete the event.'
    );
  } finally {
    setSaving(false);
  }
}

  async function save(status: ClubEvent['status']) {
    if (saving) return;

    const next = { ...event, status };

    const validation = validateEvent(
      next,
      status === 'published'
    );

    if (!next.clubId) {
      validation.clubId = 'Select a club.';
    }

    // Supabase requires both event timestamps.
    if (!next.startDate) {
      validation.startDate = 'Choose a start date.';
    }

    if (!next.endDate) {
      validation.endDate = 'Choose an end date.';
    }

    setErrors(validation);

    if (Object.keys(validation).length) {
      setFailure('Fix the highlighted fields before saving.');

      go(
        Object.keys(validation).some(
          key => !key.startsWith('shift')
        )
          ? 0
          : 1
      );

      return;
    }

    if (affected.length && !acknowledged) {
      setFailure(
        'Confirm that you have reviewed the affected registrations.'
      );

      go(2);
      return;
    }

    setSaving(true);
    setFailure('');

    try {
     await onSave(next, pendingFiles);
    } catch (error) {
      setFailure(
        error instanceof Error
          ? error.message
          : 'Could not save. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  }

  function field(
    key: string,
    label: string,
    value: string | number,
    change: (value: string) => void,
    type = 'text'
  ) {
    return (
      <div
        key={key}
        className={
          type === 'textarea' ? 'sm:col-span-2' : ''
        }
      >
        <label
          htmlFor={key}
          className="mb-2 block text-sm"
        >
          {t(label)}
        </label>

        {type === 'textarea' ? (
          <textarea
            id={key}
            rows={4}
            value={value}
            aria-invalid={!!errors[key]}
            aria-describedby={
              errors[key] ? `${key}-error` : undefined
            }
            onChange={e => change(e.target.value)}
            className={textarea}
          />
        ) : (
          <input
            id={key}
            type={type}
            min={type === 'number' ? 1 : undefined}
            step={type === 'number' ? 1 : undefined}
            value={Number.isNaN(value) ? '' : value}
            aria-invalid={!!errors[key]}
            aria-describedby={
              errors[key] ? `${key}-error` : undefined
            }
            onChange={e => change(e.target.value)}
            className={input}
          />
        )}

        {errors[key] && (
          <p
            id={`${key}-error`}
            className="mt-2 text-sm text-red-800"
          >
            {t(errors[key])}
          </p>
        )}
      </div>
    );
  }

  return (
    <form
      className="max-w-3xl"
      noValidate
      onSubmit={e => {
        e.preventDefault();

        if (saving) return;

        if (step < 2) {
          checkNext();
        } else {
          void save('published');
        }
      }}
    >
      <div className="mb-7 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1
            ref={heading}
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight"
          >
            {existing
              ? t('Edit event')
              : t('Create event')}
          </h1>
        </div>

        <button
          type="button"
          className={button}
          onClick={onCancel}
          disabled={saving}
        >
          {t('Close form')}
        </button>
      </div>

      <ol
        aria-label={t('Event setup steps')}
        className="mb-8 flex flex-wrap gap-6 border-b border-neutral-200"
      >
        {['Event details', 'Shifts', 'Review'].map(
          (label, i) => (
            <li
              key={label}
              aria-current={step === i ? 'step' : undefined}
              className={`border-b-2 py-3 text-sm ${
                step === i
                  ? 'border-brand font-semibold'
                  : 'border-transparent text-neutral-600'
              }`}
            >
              {i + 1}. {t(label)}
            </li>
          )
        )}
      </ol>

      {failure && (
        <p
          role="alert"
          className="mb-5 border-b border-neutral-300 py-4 text-red-800"
        >
          {t(failure)}
        </p>
      )}

      <fieldset disabled={saving} className="min-w-0">
        <section className={panel}>
          {step === 0 ? (
            <>
              <h2 className="mb-5 text-lg font-semibold">
                {t('Event details')}
              </h2>

              <div className="grid gap-5 sm:grid-cols-2">

                {/* CLUB DROPDOWN */}
                <div className="sm:col-span-2">
                  <label
                    htmlFor="clubId"
                    className="mb-2 block text-sm"
                  >
                    {t('Club')}
                  </label>

                  <select
                    id="clubId"
                    value={event.clubId ?? ''}
                    disabled={clubsLoading || existing}
                    aria-invalid={!!errors.clubId}
                    aria-describedby={
                      errors.clubId
                        ? 'clubId-error'
                        : undefined
                    }
                    onChange={e =>
                      update({
                        ...event,
                        clubId: e.target.value,
                      })
                    }
                    className={input}
                  >
                    <option value="">
                      {clubsLoading
                        ? t('Loading clubs...')
                        : t('Select a club')}
                    </option>

                    {clubs.map(club => (
                      <option
                        key={club.id}
                        value={club.id}
                      >
                        {club.name}
                      </option>
                    ))}
                  </select>

                  {clubsError && (
                    <p
                      role="alert"
                      className="mt-2 text-sm text-red-800"
                    >
                      {t(clubsError)}
                    </p>
                  )}

                  {errors.clubId && (
                    <p
                      id="clubId-error"
                      className="mt-2 text-sm text-red-800"
                    >
                      {t(errors.clubId)}
                    </p>
                  )}

                  {!clubsLoading &&
                    !clubsError &&
                    clubs.length === 0 && (
                      <p className="mt-2 text-sm text-neutral-600">
                        {t('No clubs available.')}
                      </p>
                    )}
                </div>

                {field(
                  'name',
                  'Name',
                  event.name,
                  name => update({ ...event, name })
                )}

                {field(
                  'location',
                  'Location',
                  event.location,
                  location => update({ ...event, location })
                )}

                {field(
                  'description',
                  'Description',
                  event.description,
                  description =>
                    update({ ...event, description }),
                  'textarea'
                )}
               <div className="sm:col-span-2">
  <label className="mb-2 block text-sm font-medium">
    {t('Attachments')}
  </label>

  <label
    className={`flex flex-col items-center justify-center
      rounded-lg border-2 border-dashed border-neutral-300
      bg-white p-6 text-center transition
      ${
        uploading || saving || attachmentsLoading
          ? 'cursor-not-allowed opacity-50'
          : 'cursor-pointer hover:border-brand hover:bg-neutral-50'
      }`}
  >
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="mb-2 h-7 w-7 text-neutral-500"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.5}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"
      />
    </svg>

    <span className="text-sm font-medium">
      {t('+ Add files')}
    </span>

    <span className="mt-1 text-xs text-neutral-500">
      {t('Maximum 10 MB per file')}
    </span>

    <input
      type="file"
      multiple
      disabled={uploading || saving || attachmentsLoading}
      className="hidden"
      onChange={e => {
        handleFileUpload(e.target.files);
        e.target.value = '';
      }}
    />
  </label>

  {attachmentsLoading && (
    <p className="mt-3 text-sm text-neutral-500">
      {t('Loading attachments...')}
    </p>
  )}

  {/* Files already saved in Supabase */}
  {attachments.length > 0 && (
    <ul className="mt-4 divide-y divide-neutral-200
      rounded-lg border border-neutral-200">

      {attachments.map(attachment => (
        <li
          key={attachment.id}
          className="flex items-center gap-3 p-3"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-6 w-6 shrink-0 text-neutral-500"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.5}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0
              2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6"
            />
          </svg>

          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() =>
                void handleDownloadAttachment(attachment)
              }
              className="max-w-full truncate text-left
                text-sm text-blue-600 hover:underline"
            >
              {attachment.file_name}
            </button>

            <p className="text-xs text-neutral-500">
              {((attachment.file_size ?? 0) / 1024).toFixed(1)} KB
            </p>
          </div>

          <button
            type="button"
            disabled={uploading || saving}
            aria-label={`Delete ${attachment.file_name}`}
            onClick={() =>
              void handleDeleteAttachment(attachment)
            }
            className="shrink-0 rounded-md p-2
              text-[#D7142A] hover:bg-red-50
              disabled:opacity-50"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15
                M10 10v7M14 10v7"
              />
            </svg>
          </button>
        </li>
      ))}
    </ul>
  )}

  {/* Newly selected files */}
  {pendingFiles.length > 0 && (
    <ul className="mt-4 divide-y divide-neutral-200
      rounded-lg border border-neutral-200">

      {pendingFiles.map((file, index) => (
        <li
          key={`${file.name}-${file.lastModified}-${index}`}
          className="flex items-center gap-3 p-3"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-6 w-6 shrink-0 text-neutral-500"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.5}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0
              2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6"
            />
          </svg>

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">
              {file.name}
            </p>

            <p className="text-xs text-neutral-500">
              {(file.size / 1024).toFixed(1)} KB
              {' · '}
              {t('Ready to upload')}
            </p>
          </div>

          <button
            type="button"
            disabled={saving}
            aria-label={`Remove ${file.name}`}
            onClick={() =>
              handleRemovePendingFile(index)
            }
            className="shrink-0 rounded-md p-2
              text-[#D7142A] hover:bg-red-50
              disabled:opacity-50"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15
                M10 10v7M14 10v7"
              />
            </svg>
          </button>
        </li>
      ))}
    </ul>
  )}

  {attachmentError && (
    <p role="alert" className="mt-3 text-sm text-red-700">
      {attachmentError}
    </p>
  )}

  {attachmentSuccess && (
    <p role="status" className="mt-3 text-sm text-green-700">
      {attachmentSuccess}
    </p>
  )}
</div>

                {field(
                  'startDate',
                  'Start date',
                  event.startDate,
                  startDate =>
                    update({ ...event, startDate }),
                  'date'
                )}

                {field(
                  'endDate',
                  'End date',
                  event.endDate,
                  endDate =>
                    update({ ...event, endDate }),
                  'date'
                )}

                {field(
                  'deadline',
                  'Registration deadline',
                  event.deadline,
                  deadline =>
                    update({ ...event, deadline }),
                  'date'
                )}

                {field(
                  'contact',
                  'Contact person',
                  event.contact,
                  contact =>
                    update({ ...event, contact })
                )}
              </div>
            </>
          ) : step === 1 ? (
            <>
              <h2 className="text-lg font-semibold">
                {t('Plan shifts')}
              </h2>

              {errors.shifts && (
                <p role="alert" className="text-red-800">
                  {t(errors.shifts)}
                </p>
              )}

              {event.shifts.map((s, i) => (
                <fieldset
                  key={s.id}
                  className={`my-6 ${card}`}
                >
                  <legend className="px-2 font-semibold">
                    {t('Shift')} {i + 1} ·{' '}
                    {s.registrations.length}{' '}
                    {t('signed up')}
                  </legend>

                  <div className="grid gap-5 sm:grid-cols-2">
                   {field(
  `shift.${s.id}.task`,
  'Task name',
  s.task,
  task => updateShift(s.id, { task })
)}

{field(
  `shift.${s.id}.description`,
  'Instructions',
  s.description ?? '',
  description => updateShift(s.id, { description }),
  'textarea'
)}

                    {field(
                      `shift.${s.id}.location`,
                      'Location',
                      s.location,
                      location =>
                        updateShift(s.id, { location })
                    )}

                    {field(
                      `shift.${s.id}.date`,
                      'Date',
                      s.date,
                      date => updateShift(s.id, { date }),
                      'date'
                    )}

                    {field(
                      `shift.${s.id}.capacity`,
                      'Volunteers needed',
                      s.capacity,
                      value =>
                        updateShift(s.id, {
                          capacity:
                            value === '' ? NaN : Number(value),
                        }),
                      'number'
                    )}

                    {field(
                      `shift.${s.id}.start`,
                      'Start time',
                      s.start,
                      start => updateShift(s.id, { start }),
                      'time'
                    )}

                    {field(
                      `shift.${s.id}.end`,
                      'End time',
                      s.end,
                      end => updateShift(s.id, { end }),
                      'time'
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={s.registrations.length > 0}
                    className={`${button} mt-5`}
                    onClick={() =>
                      update({
                        ...event,
                        shifts: event.shifts.filter(
                          other => other.id !== s.id
                        ),
                      })
                    }
                  >
                    {t('Remove shift')} {i + 1}
                  </button>

                  {s.registrations.length > 0 && (
                    <p className="mt-2 text-sm text-neutral-600">
                      {t('A shift with registrations cannot be removed.')}
                    </p>
                  )}
                </fieldset>
              ))}

              <button
                type="button"
                className={`${button} mt-3`}
                onClick={() =>
                  update({
                    ...event,
                    shifts: [
                      ...event.shifts,
                      {
                        id: crypto.randomUUID(),
                        task: '',
                        description: '',
                        location: event.location,
                        date: event.startDate,
                        start: '',
                        end: '',
                        capacity: 1,
                        registrations: [],
                      },
                    ],
                  })
                }
              >
                {t('+ Add shift')}
              </button>
            </>
          ) : (
            <>
              <h2 className="mb-5 text-lg font-semibold">
                {t('Review before saving')}
              </h2>

              <h3 className="text-lg font-semibold">
                {event.name}
              </h3>

              <p className="mt-2 text-sm text-neutral-600">
                {t('Club:')}{' '}
                {clubs.find(club => club.id === event.clubId)
                  ?.name ?? event.clubId}
              </p>

              <p className="mt-3 whitespace-pre-wrap">
                {event.description}
              </p>

              <p className="mt-4">
                {event.location} · {dateLabel(event.startDate)}
                {' – '}
                {dateLabel(event.endDate)}
              </p>

              <p className="mt-2">
                {t('Registration deadline:')}{' '}
                {dateLabel(event.deadline)}
              </p>

              <p className="mt-2">
                {t('Contact:')} {event.contact}
              </p>

              <ul className="mt-5 divide-y divide-neutral-200">
                {event.shifts.map(s => (
                  <li key={s.id} className="py-4">
                    <strong>{s.task}</strong>
                    {s.description && (
  <p className="mt-2 text-sm whitespace-pre-wrap">
    {s.description}
  </p>
)}

                    <p className="mt-1 text-sm">
                    <a
  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`}
  target="_blank"
  rel="noopener noreferrer"
  className="text-blue-600 underline hover:text-blue-800"
>
  {event.location}
</a>· {dateLabel(s.date)} ·{' '}
                      {s.start}–{s.end}
                    </p>

                    <p className="mt-1 text-sm">
                      {s.registrations.length}{' '}
                      {t('signed up /')}{' '}
                      {s.capacity}{' '}
                      {t('volunteers needed')}
                    </p>
                  </li>
                ))}
              </ul>

              {!event.shifts.length && (
                <p className="mt-4">
                  {t('No shifts yet.')}
                </p>
              )}
            </>
          )}
        </section>

        {affected.length > 0 && (
          <aside className="mt-6 border-l-2 border-brand py-2 pl-5">
            <h2 className="font-semibold">
              {t('Changes affect registrations')}
            </h2>

            <p className="mt-2 text-sm">
              {t('Review the volunteers affected by these changes.')}
            </p>

            <ul className="my-3 list-inside list-disc text-sm">
              {affected.map(s => (
                <li key={s.id}>
                  {s.task}: {s.registrations.length}{' '}
                  {t('registrations')}
                </li>
              ))}
            </ul>

            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={e =>
                  setAcknowledged(e.target.checked)
                }
                className={`mt-1 ${checkbox}`}
              />

              {t('I have reviewed the changes and will inform the affected volunteers.')}
            </label>
          </aside>
        )}

                <div className="mt-6 flex flex-wrap items-center gap-3">
          {existing && (
            <button
              type="button"
              disabled={saving || uploading}
              onClick={() => void handleDeleteEvent()}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-[#D7142A] px-4 py-2 text-sm font-medium text-[#D7142A] transition-colors hover:bg-[#D7142A] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 6h18" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                <line x1="10" x2="10" y1="11" y2="17" />
                <line x1="14" x2="14" y1="11" y2="17" />
              </svg>

              {t('Delete event')}
            </button>
          )}

          {step > 0 && (
            <button
              type="button"
              className={button}
              onClick={() => go(step - 1)}
            >
              {t('Back')}
            </button>
          )}

          {initial.status === 'draft' && (
            <button
              type="button"
              className={button}
              disabled={saving || clubsLoading}
              onClick={() => void save('draft')}
            >
              {t('Save draft')}
            </button>
          )}

          <button
            className={`${primary} sm:ml-auto`}
            type="submit"
            disabled={saving || clubsLoading}
          >
            {saving
              ? t('Please wait...')
              : step < 2
                ? t('Continue')
                : initial.status === 'published'
                  ? t('Save changes')
                  : t('Publish event')}
          </button>
        </div>
      </fieldset>
    </form>
  );
}