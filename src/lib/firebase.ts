import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getFirestore,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  type Firestore,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  getDownloadURL,
  getStorage,
  ref,
  uploadBytes,
  type FirebaseStorage,
} from 'firebase/storage';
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
    undefined,
  appId:
    (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() ||
    undefined,
};

let app: FirebaseApp | null = null;
export let db: Firestore | null = null;
export let storage: FirebaseStorage | null = null;

if (isFirebaseConfigured) {
  app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  db = getFirestore(app);
  storage = getStorage(app);
}

export const EFFECTS_COLLECTION = 'effects';

export interface FirestoreEffectDoc {
  title: string;
  editorCreator?: string;
  section: string;
  effectsUsed: string[];
  toolsEquipment?: ToolEquipment[];
  description?: string;
  mediaUrl: string;
  mediaType: string;
  platform: string;
  startTime?: number | null;
  endTime?: number | null;
  createdAt?: Timestamp | null;
}

export function docToEffectItem(
  id: string,
  data: FirestoreEffectDoc
): EffectItem {
  const startTime =
    data.startTime !== null &&
    data.startTime !== undefined &&
    Number.isFinite(Number(data.startTime))
      ? Number(data.startTime)
      : undefined;
  const endTime =
    data.endTime !== null &&
    data.endTime !== undefined &&
    Number.isFinite(Number(data.endTime))
      ? Number(data.endTime)
      : undefined;

  const normalizedPlatform = (data.platform || '').toLowerCase();
  const normalizedType = (data.mediaType || '').toLowerCase();
  const mediaUrl = data.mediaUrl || '';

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

  const toolsEquipment: ToolEquipment[] = Array.isArray(data.toolsEquipment)
    ? data.toolsEquipment
        .filter((row) => row && (row.tool || row.details))
        .map((row) => ({
          tool: String(row.tool ?? '').trim(),
          details: String(row.details ?? '').trim(),
        }))
    : [];

  let createdAtIso: string | undefined;
  if (data.createdAt && typeof data.createdAt.toDate === 'function') {
    try {
      createdAtIso = data.createdAt.toDate().toISOString();
    } catch {
      createdAtIso = undefined;
    }
  }

  return {
    id,
    title: data.title || 'Untitled',
    editorCreator: data.editorCreator?.trim() || undefined,
    section: toTitleCase(data.section || 'Motion Graphics'),
    effects: Array.isArray(data.effectsUsed) ? data.effectsUsed : [],
    toolsEquipment: toolsEquipment.length > 0 ? toolsEquipment : undefined,
    description: data.description ?? '',
    media,
    createdAt: createdAtIso,
  };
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
  startTime: number | null;
  endTime: number | null;
} {
  const startTime =
    item.media.startTime !== undefined && Number.isFinite(item.media.startTime)
      ? item.media.startTime
      : null;
  const endTime =
    item.media.endTime !== undefined && Number.isFinite(item.media.endTime)
      ? item.media.endTime
      : null;

  const cleanTools = (item.toolsEquipment ?? [])
    .filter((row) => row.tool.trim() || row.details.trim())
    .map((row) => ({
      tool: row.tool.trim(),
      details: row.details.trim(),
    }));

  if (item.media.kind === 'upload') {
    const isFirebaseStorageUrl = item.media.key.includes('firebasestorage.');
    const isExternalUrl = /^https?:\/\//i.test(item.media.key);
    return {
      title: item.title,
      editorCreator: item.editorCreator?.trim() ?? '',
      section: toTitleCase(item.section),
      effectsUsed: item.effects,
      toolsEquipment: cleanTools,
      description: item.description,
      mediaUrl: item.media.key,
      mediaType: item.media.type,
      platform: isExternalUrl && !isFirebaseStorageUrl ? 'direct' : 'upload',
      startTime,
      endTime,
    };
  }

  return {
    title: item.title,
    editorCreator: item.editorCreator?.trim() ?? '',
    section: toTitleCase(item.section),
    effectsUsed: item.effects,
    toolsEquipment: cleanTools,
    description: item.description,
    mediaUrl: item.media.url,
    mediaType: 'embed',
    platform: item.media.platform,
    startTime,
    endTime,
  };
}

/**
 * Uploads a video/GIF/image file to Firebase Storage at `effect-media/{timestamp}_{filename}`
 * and returns its download URL. If Storage is disabled (e.g., Spark plan without Storage),
 * throws a clear error instructing the user to paste a video/GIF link instead.
 */
export async function uploadMediaToFirebaseStorage(file: File): Promise<string> {
  if (!storage) {
    throw new Error(
      'Firebase Storage is not configured. Please paste a video or GIF link instead.'
    );
  }

  const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storageRef = ref(storage, `effect-media/${Date.now()}_${sanitizedName}`);

  try {
    const snapshot = await uploadBytes(storageRef, file, {
      contentType: file.type || undefined,
    });
    return await getDownloadURL(snapshot.ref);
  } catch {
    throw new Error(
      'File upload is unavailable (Firebase Storage may not be enabled on this plan). Please paste a video or GIF link instead.'
    );
  }
}

export function subscribeToEffectsCollection(
  onData: (items: EffectItem[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  if (!db) {
    return () => {};
  }

  const effectsQuery = query(
    collection(db, EFFECTS_COLLECTION),
    orderBy('createdAt', 'desc')
  );

  return onSnapshot(
    effectsQuery,
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) =>
        docToEffectItem(docSnap.id, docSnap.data() as FirestoreEffectDoc)
      );
      onData(items);
    },
    (error) => {
      onError(error instanceof Error ? error : new Error('Firestore sync failed'));
    }
  );
}

export async function addEffectToFirestore(item: EffectItem): Promise<string> {
  if (!db) {
    throw new Error('Firebase is not configured.');
  }

  const payload = effectItemToFirestorePayload(item);
  const docRef = await addDoc(collection(db, EFFECTS_COLLECTION), {
    ...payload,
    createdAt: serverTimestamp(),
  });
  return docRef.id;
}

export async function updateEffectInFirestore(item: EffectItem): Promise<void> {
  if (!db) {
    throw new Error('Firebase is not configured.');
  }

  const payload = effectItemToFirestorePayload(item);
  await updateDoc(doc(db, EFFECTS_COLLECTION, item.id), payload);
}

export async function deleteEffectFromFirestore(id: string): Promise<void> {
  if (!db) {
    throw new Error('Firebase is not configured.');
  }

  await deleteDoc(doc(db, EFFECTS_COLLECTION, id));
}
