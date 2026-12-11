import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  type Firestore,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  EffectItem,
  EffectMedia,
  EmbedPlatform,
  ToolEquipment,
  UploadMediaType,
} from '../types';
import { parseMediaLink, toTitleCase } from './mediaUtils';

const apiKey = (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim();

export const isFirebaseConfigured = Boolean(apiKey);

const firebaseConfig = {
  apiKey: apiKey || '',
  authDomain:
    (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() ||
    'lianyue-effect-gallery.firebaseapp.com',
  projectId:
    (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() ||
    'lianyue-effect-gallery',
  storageBucket:
    (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() ||
    'lianyue-effect-gallery.firebasestorage.app',
  messagingSenderId:
    (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() ||
    '',
  appId:
    (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() ||
    '',
};

let app: FirebaseApp | null = null;
export let db: Firestore | null = null;

if (isFirebaseConfigured) {
  const existingApps = getApps();
  app = existingApps.length > 0 ? existingApps[0] : initializeApp(firebaseConfig);
  try {
    db = initializeFirestore(app, {
      experimentalForceLongPolling: true,
    });
  } catch {
    db = getFirestore(app);
  }
}

export const EFFECTS_COLLECTION = 'effects';
export const FIRESTORE_CONSOLE_URL =
  'https://console.firebase.google.com/project/lianyue-effect-gallery/firestore';

export const OPEN_FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if true;
    }
  }
}`;

export interface FirestoreSetupErrorInfo {
  code: 'permission-denied' | 'not-found' | 'unavailable';
  message: string;
}

export function extractFirestoreSetupError(
  err: unknown
): FirestoreSetupErrorInfo | null {
  if (!err || typeof err !== 'object') return null;
  const maybeCode =
    'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code.toLowerCase()
      : '';
  const message =
    err instanceof Error
      ? err.message
      : 'message' in err && typeof (err as { message?: unknown }).message === 'string'
        ? (err as { message: string }).message
        : '';
  const lowerMsg = message.toLowerCase();

  if (
    maybeCode.includes('permission-denied') ||
    lowerMsg.includes('permission-denied') ||
    lowerMsg.includes('insufficient permissions')
  ) {
    return {
      code: 'permission-denied',
      message:
        message ||
        'Firestore security rules rejected this request (permission-denied).',
    };
  }

  if (
    maybeCode.includes('not-found') ||
    lowerMsg.includes('not-found') ||
    lowerMsg.includes('does not exist')
  ) {
    return {
      code: 'not-found',
      message:
        message ||
        'Cloud Firestore database was not found for this project (not-found).',
    };
  }

  if (
    maybeCode.includes('unavailable') ||
    lowerMsg.includes('unavailable') ||
    lowerMsg.includes('offline') ||
    lowerMsg.includes('timed out')
  ) {
    return {
      code: 'unavailable',
      message:
        message ||
        'Firestore is currently unavailable or timed out (unavailable).',
    };
  }

  return null;
}

const FIRESTORE_TIMEOUT_MS = 8000;

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs = FIRESTORE_TIMEOUT_MS,
  timeoutMessage = 'Firestore request timed out after 8 seconds. Check your database rules or network connection.'
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      const err = Object.assign(new Error(timeoutMessage), {
        code: 'unavailable',
      });
      reject(err);
    }, timeoutMs);

    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      }
    );
  });
}

export interface FirestoreEffectDoc {
  title?: string;
  editorCreator?: string;
  section?: string;
  effectsUsed?: string[];
  toolsEquipment?: ToolEquipment[];
  description?: string;
  mediaUrl?: string;
  mediaType?: string;
  platform?: string;
  thumbnailUrl?: string;
  directVideoUrl?: string;
  coverFileName?: string;
  startTime?: number | null;
  endTime?: number | null;
  createdAt?: Timestamp | string | number | null;
}

function getTimestampMillis(raw: FirestoreEffectDoc['createdAt']): number {
  if (!raw) return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof raw === 'object' && typeof raw.toMillis === 'function') {
    try {
      return raw.toMillis();
    } catch {
      return 0;
    }
  }
  if (typeof raw === 'object' && typeof raw.toDate === 'function') {
    try {
      return raw.toDate().getTime();
    } catch {
      return 0;
    }
  }
  return 0;
}

export function docToEffectItem(
  id: string,
  data: FirestoreEffectDoc
): EffectItem & { _createdAtMs: number } {
  const rawStart =
    data.startTime !== null &&
    data.startTime !== undefined &&
    Number.isFinite(Number(data.startTime))
      ? Number(data.startTime)
      : 0;
  const rawEnd =
    data.endTime !== null &&
    data.endTime !== undefined &&
    Number.isFinite(Number(data.endTime))
      ? Number(data.endTime)
      : 0;

  const startTime = rawStart > 0 ? rawStart : undefined;
  const endTime = rawEnd > 0 && rawEnd > rawStart ? rawEnd : undefined;

  const normalizedPlatform = (data.platform || '').toLowerCase();
  const normalizedType = (data.mediaType || '').toLowerCase();
  const mediaUrl = data.mediaUrl || '';
  const storedThumb = (data.thumbnailUrl || '').trim();
  const storedDirectVideo = (data.directVideoUrl || '').trim();
  const storedFileName = (data.coverFileName || '').trim();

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
        poster: storedThumb || parsed.poster || '',
        ...(storedDirectVideo ? { directVideoUrl: storedDirectVideo } : {}),
        ...(storedFileName ? { coverFileName: storedFileName } : {}),
        ...(startTime !== undefined ? { startTime } : {}),
        ...(endTime !== undefined ? { endTime } : {}),
      };
    } else {
      const platform = normalizedPlatform as EmbedPlatform;
      const isDirectVideo = /\.(mp4|webm|mov)(\?|$)/i.test(mediaUrl);
      const effectiveDirect =
        storedDirectVideo || (isDirectVideo ? mediaUrl : '');
      media = {
        kind: 'embed',
        platform,
        url: mediaUrl,
        embedUrl: '',
        poster: storedThumb,
        ...(effectiveDirect ? { directVideoUrl: effectiveDirect } : {}),
        ...(storedFileName ? { coverFileName: storedFileName } : {}),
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
      poster: storedThumb || mediaUrl,
      ...(storedFileName ? { fileName: storedFileName } : {}),
      ...(startTime !== undefined ? { startTime } : {}),
      ...(endTime !== undefined ? { endTime } : {}),
    };
  }

  const toolsEquipment: ToolEquipment[] = Array.isArray(data.toolsEquipment)
    ? data.toolsEquipment
        .filter((row) => row && (row.tool || row.details))
        .map((row) => ({
          tool: String(row.tool ?? '').trim(),
          details: String(row.details ?? '').trim(),
        }))
    : [];

  const createdAtMs = getTimestampMillis(data.createdAt);
  const createdAtIso =
    createdAtMs > 0 ? new Date(createdAtMs).toISOString() : undefined;

  return {
    id,
    title: (data.title || '').trim() || 'Untitled',
    editorCreator: data.editorCreator?.trim() || undefined,
    section: toTitleCase(data.section || 'Motion Graphics'),
    effects: Array.isArray(data.effectsUsed)
      ? data.effectsUsed.map((s) => String(s ?? '').trim()).filter(Boolean)
      : [],
    toolsEquipment: toolsEquipment.length > 0 ? toolsEquipment : undefined,
    description: data.description ?? '',
    media,
    createdAt: createdAtIso,
    _createdAtMs: createdAtMs,
  };
}

function sanitizeUrlOrEmpty(value?: string): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed || trimmed.startsWith('blob:')) return '';
  return trimmed;
}

function effectItemToFirestorePayload(item: EffectItem): {
  title: string;
  editorCreator: string;
  section: string;
  effectsUsed: string[];
  toolsEquipment: ToolEquipment[];
  description: string;
  mediaUrl: string;
  mediaType: string;
  platform: string;
  thumbnailUrl: string;
  directVideoUrl: string;
  coverFileName: string;
  startTime: number;
  endTime: number;
} {
  const startTime =
    item.media.startTime !== undefined &&
    Number.isFinite(item.media.startTime) &&
    item.media.startTime > 0
      ? Number(item.media.startTime)
      : 0;
  const endTime =
    item.media.endTime !== undefined &&
    Number.isFinite(item.media.endTime) &&
    item.media.endTime > 0
      ? Number(item.media.endTime)
      : 0;

  const cleanTools = (item.toolsEquipment ?? [])
    .map((row) => ({
      tool: (row?.tool ?? '').trim(),
      details: (row?.details ?? '').trim(),
    }))
    .filter((row) => row.tool || row.details);

  const cleanEffects = (item.effects ?? [])
    .map((eff) => (eff ?? '').trim())
    .filter(Boolean);

  if (item.media.kind === 'upload') {
    const mediaUrl = sanitizeUrlOrEmpty(item.media.key);
    const isExternalUrl = /^https?:\/\//i.test(mediaUrl);
    // Avoid duplicating a huge inline image/GIF data URL inside thumbnailUrl
    const rawPoster = sanitizeUrlOrEmpty(item.media.poster);
    const thumbnailUrl =
      rawPoster && rawPoster !== mediaUrl ? rawPoster : '';

    return {
      title: (item.title ?? '').trim() || 'Untitled',
      editorCreator: (item.editorCreator ?? '').trim(),
      section: toTitleCase(item.section ?? '') || 'Motion Graphics',
      effectsUsed: cleanEffects,
      toolsEquipment: cleanTools,
      description: (item.description ?? '').trim(),
      mediaUrl,
      mediaType: item.media.type || 'video',
      platform: isExternalUrl ? 'direct' : 'upload',
      thumbnailUrl,
      directVideoUrl: '',
      coverFileName: (item.media.fileName ?? '').trim(),
      startTime,
      endTime,
    };
  }

  return {
    title: (item.title ?? '').trim() || 'Untitled',
    editorCreator: (item.editorCreator ?? '').trim(),
    section: toTitleCase(item.section ?? '') || 'Motion Graphics',
    effectsUsed: cleanEffects,
    toolsEquipment: cleanTools,
    description: (item.description ?? '').trim(),
    mediaUrl: sanitizeUrlOrEmpty(item.media.url),
    mediaType: 'embed',
    platform: item.media.platform || 'youtube',
    thumbnailUrl: sanitizeUrlOrEmpty(item.media.poster),
    directVideoUrl: sanitizeUrlOrEmpty(item.media.directVideoUrl),
    coverFileName: (item.media.coverFileName ?? '').trim(),
    startTime,
    endTime,
  };
}

export function subscribeToEffectsCollection(
  onData: (items: EffectItem[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  if (!db) {
    return () => {};
  }

  const effectsRef = collection(db, EFFECTS_COLLECTION);

  return onSnapshot(
    effectsRef,
    (snapshot) => {
      const mapped = snapshot.docs.map((docSnap) =>
        docToEffectItem(
          docSnap.id,
          docSnap.data({ serverTimestamps: 'estimate' }) as FirestoreEffectDoc
        )
      );
      mapped.sort((a, b) => b._createdAtMs - a._createdAtMs);
      const items: EffectItem[] = mapped.map(({ _createdAtMs: _unused, ...rest }) => rest);
      onData(items);
    },
    (error) => {
      onError(error);
    }
  );
}

export async function addEffectToFirestore(item: EffectItem): Promise<string> {
  if (!db) {
    throw new Error('Firebase is not configured.');
  }

  const payload = effectItemToFirestorePayload(item);

  try {
    const docRef = await withTimeout(
      addDoc(collection(db, EFFECTS_COLLECTION), {
        ...payload,
        createdAt: serverTimestamp(),
      }),
      FIRESTORE_TIMEOUT_MS
    );
    return docRef.id;
  } catch (err) {
    throw err instanceof Error
      ? err
      : new Error('Could not save effect to Firestore.');
  } finally {
    // Cleanup hook preserved for explicit try/catch/finally guarantee
  }
}

export async function updateEffectInFirestore(item: EffectItem): Promise<void> {
  if (!db) {
    throw new Error('Firebase is not configured.');
  }

  const payload = effectItemToFirestorePayload(item);

  try {
    await withTimeout(
      updateDoc(doc(db, EFFECTS_COLLECTION, item.id), payload),
      FIRESTORE_TIMEOUT_MS
    );
  } catch (err) {
    throw err instanceof Error
      ? err
      : new Error('Could not update effect in Firestore.');
  } finally {
    // Cleanup hook preserved for explicit try/catch/finally guarantee
  }
}

export async function deleteEffectFromFirestore(id: string): Promise<void> {
  if (!db) {
    throw new Error('Firebase is not configured.');
  }

  try {
    await withTimeout(
      deleteDoc(doc(db, EFFECTS_COLLECTION, id)),
      FIRESTORE_TIMEOUT_MS
    );
  } catch (err) {
    throw err instanceof Error
      ? err
      : new Error('Could not delete effect from Firestore.');
  } finally {
    // Cleanup hook preserved for explicit try/catch/finally guarantee
  }
}
