import { supabase } from '@/lib/supabaseClient';
import type { EventAttachment } from './eventService';

export const ATTACHMENT_BUCKET = 'event-attachments';

export async function getEventAttachments(
  eventId: string
): Promise<EventAttachment[]> {
  const { data, error } = await supabase
    .from('event_attachments')
    .select('*')
    .eq('event_id', eventId)
    .order('created_at', { ascending: true });

  if (error) throw error;

  return data ?? [];
}

export async function uploadEventAttachment(
  eventId: string,
  file: File
): Promise<EventAttachment> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError) throw authError;
  if (!user) throw new Error('User not authenticated');

  if (file.size > 10 * 1024 * 1024) {
    throw new Error('File must be smaller than 10 MB');
  }

  const filePath = `${eventId}/${crypto.randomUUID()}`;

  const { error: uploadError } = await supabase.storage
    .from(ATTACHMENT_BUCKET)
    .upload(filePath, file, {
      contentType: file.type || 'application/octet-stream',
      upsert: false,
    });

  if (uploadError) throw uploadError;

  const { data, error } = await supabase
    .from('event_attachments')
    .insert({
      event_id: eventId,
      file_name: file.name,
      file_path: filePath,
      file_type: file.type,
      file_size: file.size,
      uploaded_by: user.id,
    })
    .select()
    .single();

  if (error) {
    await supabase.storage
      .from(ATTACHMENT_BUCKET)
      .remove([filePath]);

    throw error;
  }

  return data;
}

export async function deleteEventAttachment(
  attachment: EventAttachment
): Promise<void> {
  const { error: storageError } = await supabase.storage
    .from(ATTACHMENT_BUCKET)
    .remove([attachment.file_path]);

  if (storageError) throw storageError;

  const { error } = await supabase
    .from('event_attachments')
    .delete()
    .eq('id', attachment.id);

  if (error) throw error;
}

export async function getAttachmentUrl(
  attachment: EventAttachment
): Promise<string> {
  const { data, error } = await supabase.storage
    .from(ATTACHMENT_BUCKET)
    .createSignedUrl(attachment.file_path, 300, {
      download: attachment.file_name,
    });

  if (error) throw error;

  return data.signedUrl;
}