import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventAttachment } from '@/services/eventService';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
  storageUpload: vi.fn(),
  storageRemove: vi.fn(),
  storageCreateSignedUrl: vi.fn(),
}));

vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getUser: mocks.getUser,
    },
    from: mocks.from,
    storage: {
      from: vi.fn(() => ({
        upload: mocks.storageUpload,
        remove: mocks.storageRemove,
        createSignedUrl: mocks.storageCreateSignedUrl,
      })),
    },
  },
}));

import {
  deleteEventAttachment,
  getAttachmentUrl,
  getEventAttachments,
  uploadEventAttachment,
} from '@/services/attachmentService';

const sampleAttachment: EventAttachment = {
  id: 'att-1',
  event_id: 'evt-1',
  file_name: 'briefing.pdf',
  file_path: 'evt-1/uuid-1',
  file_type: 'application/pdf',
  file_size: 1024,
  uploaded_by: 'user-1',
  created_at: '2026-11-30T10:00:00Z',
};

describe('attachmentService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getEventAttachments', () => {
    it('returns attachments ordered by created_at and defaults null to empty array', async () => {
      const order = vi
        .fn()
        .mockResolvedValueOnce({ data: [sampleAttachment], error: null })
        .mockResolvedValueOnce({ data: null, error: null });
      const eq = vi.fn(() => ({ order }));
      const select = vi.fn(() => ({ eq }));
      mocks.from.mockReturnValue({ select });

      await expect(getEventAttachments('evt-1')).resolves.toEqual([sampleAttachment]);
      await expect(getEventAttachments('evt-1')).resolves.toEqual([]);
      expect(mocks.from).toHaveBeenCalledWith('event_attachments');
      expect(eq).toHaveBeenCalledWith('event_id', 'evt-1');
    });

    it('throws when loading attachments fails', async () => {
      const order = vi.fn().mockResolvedValue({ data: null, error: new Error('DB read failed') });
      mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ order }) }) });

      await expect(getEventAttachments('evt-1')).rejects.toThrow('DB read failed');
    });
  });

  describe('uploadEventAttachment', () => {
    it('rejects unauthenticated users', async () => {
      mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
      const file = new File(['hello'], 'briefing.pdf', { type: 'application/pdf' });

      await expect(uploadEventAttachment('evt-1', file)).rejects.toThrow('User not authenticated');
      expect(mocks.storageUpload).not.toHaveBeenCalled();
    });

    it('rejects files larger than 10 MB', async () => {
      mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
      const oversized = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'huge.pdf', {
        type: 'application/pdf',
      });

      await expect(uploadEventAttachment('evt-1', oversized)).rejects.toThrow(
        'File must be smaller than 10 MB'
      );
      expect(mocks.storageUpload).not.toHaveBeenCalled();
    });

    it('uploads to storage and inserts metadata into event_attachments', async () => {
      mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
      mocks.storageUpload.mockResolvedValue({ error: null });

      const single = vi.fn().mockResolvedValue({ data: sampleAttachment, error: null });
      const select = vi.fn(() => ({ single }));
      const insert = vi.fn(() => ({ select }));
      mocks.from.mockReturnValue({ insert });

      const file = new File(['hello'], 'briefing.pdf', { type: 'application/pdf' });
      const result = await uploadEventAttachment('evt-1', file);

      expect(result).toEqual(sampleAttachment);
      expect(mocks.storageUpload).toHaveBeenCalledTimes(1);
      expect(insert).toHaveBeenCalledWith(
        expect.objectContaining({
          event_id: 'evt-1',
          file_name: 'briefing.pdf',
          file_type: 'application/pdf',
          uploaded_by: 'user-1',
        })
      );
    });

    it('removes the uploaded storage file if the database insert fails', async () => {
      mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
      mocks.storageUpload.mockResolvedValue({ error: null });
      mocks.storageRemove.mockResolvedValue({ error: null });

      const single = vi.fn().mockResolvedValue({ data: null, error: new Error('Insert failed') });
      mocks.from.mockReturnValue({ insert: () => ({ select: () => ({ single }) }) });

      const file = new File(['hello'], 'briefing.pdf', { type: 'application/pdf' });

      await expect(uploadEventAttachment('evt-1', file)).rejects.toThrow('Insert failed');
      expect(mocks.storageRemove).toHaveBeenCalledTimes(1);
    });
  });

  describe('deleteEventAttachment', () => {
    it('deletes from storage first and then deletes the database row', async () => {
      mocks.storageRemove.mockResolvedValue({ error: null });
      const eq = vi.fn().mockResolvedValue({ error: null });
      const del = vi.fn(() => ({ eq }));
      mocks.from.mockReturnValue({ delete: del });

      await expect(deleteEventAttachment(sampleAttachment)).resolves.toBeUndefined();
      expect(mocks.storageRemove).toHaveBeenCalledWith([sampleAttachment.file_path]);
      expect(eq).toHaveBeenCalledWith('id', sampleAttachment.id);
    });

    it('stops and throws if storage deletion fails', async () => {
      mocks.storageRemove.mockResolvedValue({ error: new Error('Storage delete failed') });

      await expect(deleteEventAttachment(sampleAttachment)).rejects.toThrow('Storage delete failed');
      expect(mocks.from).not.toHaveBeenCalled();
    });
  });

  describe('getAttachmentUrl', () => {
    it('returns a signed download URL', async () => {
      mocks.storageCreateSignedUrl.mockResolvedValue({
        data: { signedUrl: 'https://storage.example/signed' },
        error: null,
      });

      await expect(getAttachmentUrl(sampleAttachment)).resolves.toBe(
        'https://storage.example/signed'
      );
      expect(mocks.storageCreateSignedUrl).toHaveBeenCalledWith(sampleAttachment.file_path, 300, {
        download: sampleAttachment.file_name,
      });
    });

    it('throws when creating a signed URL fails', async () => {
      mocks.storageCreateSignedUrl.mockResolvedValue({
        data: null,
        error: new Error('Signed URL failed'),
      });

      await expect(getAttachmentUrl(sampleAttachment)).rejects.toThrow('Signed URL failed');
    });
  });
});
