import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { EffectItem, EffectMedia, EmbedPlatform, UploadMediaType } from '../types';
import { parseMediaLink } from './mediaUtils';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const supabaseAnonKey = (
  import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
)?.trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!)
  : null;

export const EFFECTS_TABLE = 'effects';
export const EFFECT_MEDIA_BUCKET = 'effect-media';

export interface SupabaseEffectRow {
  id: string;
  title: string;
  section: string;
  effects_used: string[] | null;
  description: string | null;
  media_url: string;
  media_type: string;
  platform: string;
  start_time: number | null;
  end_time: number | null;
  created_at: string;
}

function toTitleCase(input: string): string {
  return input
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Converts a Supabase `effects` row into the UI `EffectItem` model.
 */
export function rowToEffectItem(row: SupabaseEffectRow): EffectItem {
  const startTime =
    row.start_time !== null &&
    row.start_time !== undefined &&
    Number.isFinite(Number(row.start_time))
      ? Number(row.start_time)
      : undefined;
  const endTime =
    row.end_time !== null &&
    row.end_time !== undefined &&
    Number.isFinite(Number(row.end_time))
      ? Number(row.end_time)
      : undefined;

  const normalizedPlatform = (row.platform || '').toLowerCase();
  const normalizedType = (row.media_type || '').toLowerCase();
  const mediaUrl = row.media_url || '';

  let media: EffectMedia;

  if (
    normalizedPlatform === 'youtube' ||
    normalizedPlatform === 'tiktok' ||
    normalizedPlatform === 'instagram'
  ) {
    const parsed = parseMediaLink(mediaUrl);
    if (parsed && parsed.kind === 'embed') {
      media = {
        kind: 'embed',
        platform: parsed.platform,
        url: parsed.url,
        embedUrl: parsed.embedUrl,
        poster: parsed.poster,
        ...(startTime !== undefined ? { startTime } : {}),
        ...(endTime !== undefined ? { endTime } : {}),
      };
    } else {
      const platform = normalizedPlatform as EmbedPlatform;
      const isDirectVideo = /\.(mp4|webm|mov)(\?|$)/i.test(mediaUrl);
      media = {
        kind: 'embed',
        platform,
        url: mediaUrl,
        embedUrl: '',
        poster: '',
        ...(isDirectVideo ? { directVideoUrl: mediaUrl } : {}),
        ...(startTime !== undefined ? { startTime } : {}),
        ...(endTime !== undefined ? { endTime } : {}),
      };
    }
  } else {
    const uploadType: UploadMediaType =
      normalizedType === 'gif' || normalizedType === 'image'
        ? normalizedType
        : 'video';
    media = {
      kind: 'upload',
      type: uploadType,
      key: mediaUrl,
      poster: mediaUrl,
      ...(startTime !== undefined ? { startTime } : {}),
      ...(endTime !== undefined ? { endTime } : {}),
    };
  }

  return {
    id: row.id,
    title: row.title || 'Untitled',
    section: toTitleCase(row.section || 'Motion Graphics'),
    effects: Array.isArray(row.effects_used) ? row.effects_used : [],
    description: row.description ?? '',
    media,
    createdAt: row.created_at,
  };
}

/**
 * Converts an `EffectItem` into the Supabase `effects` table payload.
 */
export function effectItemToRowPayload(item: EffectItem): {
  title: string;
  section: string;
  effects_used: string[];
  description: string;
  media_url: string;
  media_type: string;
  platform: string;
  start_time: number | null;
  end_time: number | null;
} {
  const startTime =
    item.media.startTime !== undefined && Number.isFinite(item.media.startTime)
      ? item.media.startTime
      : null;
  const endTime =
    item.media.endTime !== undefined && Number.isFinite(item.media.endTime)
      ? item.media.endTime
      : null;

  if (item.media.kind === 'upload') {
    const isExternalUrl = /^https?:\/\//i.test(item.media.key);
    const isSupabaseUpload =
      supabaseUrl ? item.media.key.startsWith(supabaseUrl) : false;
    return {
      title: item.title,
      section: toTitleCase(item.section),
      effects_used: item.effects,
      description: item.description,
      media_url: item.media.key,
      media_type: item.media.type,
      platform: isExternalUrl && !isSupabaseUpload ? 'direct' : 'upload',
      start_time: startTime,
      end_time: endTime,
    };
  }

  return {
    title: item.title,
    section: toTitleCase(item.section),
    effects_used: item.effects,
    description: item.description,
    media_url: item.media.url,
    media_type: 'embed',
    platform: item.media.platform,
    start_time: startTime,
    end_time: endTime,
  };
}

/**
 * Uploads a video, GIF, or image file to the public `effect-media` Supabase Storage bucket
 * using a unique timestamped filename and returns its public URL.
 */
export async function uploadMediaToSupabaseStorage(
  file: File
): Promise<string> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const uniquePrefix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const storagePath = `${uniquePrefix}-${sanitizedName}`;

  const { data, error } = await supabase.storage
    .from(EFFECT_MEDIA_BUCKET)
    .upload(storagePath, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || undefined,
    });

  if (error || !data) {
    throw new Error(
      error?.message ||
        `Upload to "${EFFECT_MEDIA_BUCKET}" failed. Verify bucket public policies.`
    );
  }

  const { data: publicUrlData } = supabase.storage
    .from(EFFECT_MEDIA_BUCKET)
    .getPublicUrl(data.path);

  return publicUrlData.publicUrl;
}

export async function fetchEffectsFromSupabase(): Promise<EffectItem[]> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const { data, error } = await supabase
    .from(EFFECTS_TABLE)
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  return (data as SupabaseEffectRow[]).map(rowToEffectItem);
}

export async function insertEffectInSupabase(
  item: EffectItem
): Promise<EffectItem> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const payload = effectItemToRowPayload(item);
  const { data, error } = await supabase
    .from(EFFECTS_TABLE)
    .insert(payload)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to save effect to Supabase.');
  }

  return rowToEffectItem(data as SupabaseEffectRow);
}

export async function updateEffectInSupabase(
  item: EffectItem
): Promise<EffectItem> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const payload = effectItemToRowPayload(item);
  const { data, error } = await supabase
    .from(EFFECTS_TABLE)
    .update(payload)
    .eq('id', item.id)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to update effect in Supabase.');
  }

  return rowToEffectItem(data as SupabaseEffectRow);
}

export async function deleteEffectInSupabase(id: string): Promise<void> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const { error } = await supabase.from(EFFECTS_TABLE).delete().eq('id', id);

  if (error) {
    throw new Error(error.message || 'Failed to delete effect from Supabase.');
  }
}
