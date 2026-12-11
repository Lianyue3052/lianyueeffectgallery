import { get as idbKeyvalGet } from 'idb-keyval';
import type { EffectItem } from '../types';

function toTitleCase(input: string): string {
  return input
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

const DB_NAME = 'EffectsGalleryDB';
const DB_VERSION = 1;
const STORE_CARDS = 'cards';
const STORE_BLOBS = 'mediaBlobs';
const STORE_META = 'meta';

export interface StoredMediaRecord {
  blob: Blob;
  fileName: string;
  mimeType: string;
}

interface StoredCardRecord extends EffectItem {
  _order: number;
}

interface StoredBlobRecord {
  key: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
  createdAt: number;
}

interface StoredMetaRecord {
  key: string;
  value: unknown;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openEffectsDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_CARDS)) {
        db.createObjectStore(STORE_CARDS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open EffectsGalleryDB'));
    };
  });

  return dbPromise;
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function sanitizeCardItem(
  raw: Partial<EffectItem> & { id: string }
): EffectItem {
  const rawMedia = raw.media as Record<string, unknown> | undefined;
  let media = raw.media!;

  if (rawMedia) {
    const legacyTrim = rawMedia.trim as
      | { start?: number; end?: number }
      | undefined;
    const startTime =
      typeof rawMedia.startTime === 'number'
        ? rawMedia.startTime
        : typeof legacyTrim?.start === 'number'
          ? legacyTrim.start
          : undefined;
    const endTime =
      typeof rawMedia.endTime === 'number'
        ? rawMedia.endTime
        : typeof legacyTrim?.end === 'number'
          ? legacyTrim.end
          : undefined;

    if (rawMedia.kind === 'upload') {
      media = {
        kind: 'upload',
        type: rawMedia.type as 'image' | 'gif' | 'video',
        key: String(rawMedia.key ?? ''),
        poster: String(rawMedia.poster ?? ''),
        ...(rawMedia.fileName ? { fileName: String(rawMedia.fileName) } : {}),
        ...(startTime !== undefined ? { startTime } : {}),
        ...(endTime !== undefined ? { endTime } : {}),
      };
    } else if (rawMedia.kind === 'embed') {
      media = {
        kind: 'embed',
        platform: rawMedia.platform as 'youtube' | 'tiktok' | 'instagram',
        url: String(rawMedia.url ?? ''),
        embedUrl: String(rawMedia.embedUrl ?? ''),
        poster: String(rawMedia.poster ?? ''),
        ...(rawMedia.directVideoUrl
          ? { directVideoUrl: String(rawMedia.directVideoUrl) }
          : {}),
        ...(rawMedia.coverFileName
          ? { coverFileName: String(rawMedia.coverFileName) }
          : {}),
        ...(startTime !== undefined ? { startTime } : {}),
        ...(endTime !== undefined ? { endTime } : {}),
      };
    }
  }

  return {
    id: raw.id,
    section: toTitleCase(raw.section || 'Motion Graphics'),
    title: raw.title || 'Untitled',
    effects: Array.isArray(raw.effects) ? raw.effects : [],
    description: raw.description || '',
    media,
  };
}

function stripOrder(record: StoredCardRecord): EffectItem {
  const { _order: _ignored, ...rest } = record;
  return sanitizeCardItem(rest);
}

/**
 * Hydrates cards from EffectsGalleryDB, seeding default starter cards ONLY
 * on first launch when the database has not been initialized yet.
 */
export async function initAndLoadCards(
  starterCards: EffectItem[]
): Promise<EffectItem[]> {
  const db = await openEffectsDb();
  const readTx = db.transaction([STORE_CARDS, STORE_META], 'readonly');
  const cardsStore = readTx.objectStore(STORE_CARDS);
  const metaStore = readTx.objectStore(STORE_META);

  const [rawCards, initializedMeta] = await Promise.all([
    requestToPromise(cardsStore.getAll()) as Promise<StoredCardRecord[]>,
    requestToPromise(metaStore.get('initialized')) as Promise<
      StoredMetaRecord | undefined
    >,
  ]);

  if (rawCards.length > 0 || initializedMeta?.value === true) {
    return rawCards
      .slice()
      .sort((a, b) => (a._order ?? 0) - (b._order ?? 0))
      .map(stripOrder);
  }

  // First launch: seed starter cards cleanly into IndexedDB
  const seeded = starterCards.map((item) => sanitizeCardItem(item));
  const writeTx = db.transaction([STORE_CARDS, STORE_META], 'readwrite');
  const writeCards = writeTx.objectStore(STORE_CARDS);
  const writeMeta = writeTx.objectStore(STORE_META);

  seeded.forEach((item, index) => {
    const record: StoredCardRecord = { ...item, _order: index };
    writeCards.put(record);
  });
  writeMeta.put({ key: 'initialized', value: true });

  await transactionDone(writeTx);
  return seeded;
}

/**
 * Inserts a new card at the front or updates an existing card in EffectsGalleryDB.
 */
export async function saveCardToDb(
  item: EffectItem,
  isEditing: boolean
): Promise<void> {
  const db = await openEffectsDb();
  const clean = sanitizeCardItem(item);

  const readTx = db.transaction(STORE_CARDS, 'readonly');
  const all = (await requestToPromise(
    readTx.objectStore(STORE_CARDS).getAll()
  )) as StoredCardRecord[];

  let order: number;
  if (isEditing) {
    const existing = all.find((c) => c.id === clean.id);
    order = existing?._order ?? 0;
  } else {
    const minOrder = all.reduce(
      (min, c) => Math.min(min, c._order ?? 0),
      0
    );
    order = minOrder - 1;
  }

  const writeTx = db.transaction([STORE_CARDS, STORE_META], 'readwrite');
  writeTx.objectStore(STORE_CARDS).put({ ...clean, _order: order });
  writeTx.objectStore(STORE_META).put({ key: 'initialized', value: true });
  await transactionDone(writeTx);
}

/**
 * Deletes a card from EffectsGalleryDB and cleans up orphaned local Blob records.
 */
export async function deleteCardFromDb(id: string): Promise<void> {
  const db = await openEffectsDb();
  const readTx = db.transaction(STORE_CARDS, 'readonly');
  const all = (await requestToPromise(
    readTx.objectStore(STORE_CARDS).getAll()
  )) as StoredCardRecord[];

  const target = all.find((c) => c.id === id);
  const remaining = all.filter((c) => c.id !== id);

  const referencedKeys = new Set<string>();
  for (const card of remaining) {
    if (card.media.kind === 'upload' && card.media.key.startsWith('idb:')) {
      referencedKeys.add(card.media.key);
    }
    if (card.media.poster.startsWith('idb:')) {
      referencedKeys.add(card.media.poster);
    }
  }

  const keysToDelete: string[] = [];
  if (target) {
    if (
      target.media.kind === 'upload' &&
      target.media.key.startsWith('idb:') &&
      !referencedKeys.has(target.media.key)
    ) {
      keysToDelete.push(target.media.key);
    }
    if (
      target.media.poster.startsWith('idb:') &&
      !referencedKeys.has(target.media.poster)
    ) {
      keysToDelete.push(target.media.poster);
    }
  }

  const writeTx = db.transaction(
    [STORE_CARDS, STORE_BLOBS, STORE_META],
    'readwrite'
  );
  writeTx.objectStore(STORE_CARDS).delete(id);
  const blobsStore = writeTx.objectStore(STORE_BLOBS);
  for (const key of keysToDelete) {
    blobsStore.delete(key);
  }
  writeTx.objectStore(STORE_META).put({ key: 'initialized', value: true });
  await transactionDone(writeTx);
}

/**
 * Stores a full uploaded video/image/GIF Blob directly inside EffectsGalleryDB.
 */
export async function saveMediaBlobToDb(
  key: string,
  file: File | Blob,
  fileName?: string,
  mimeType?: string
): Promise<void> {
  const db = await openEffectsDb();
  const tx = db.transaction(STORE_BLOBS, 'readwrite');
  const record: StoredBlobRecord = {
    key,
    blob: file,
    fileName: fileName ?? (file instanceof File ? file.name : key),
    mimeType: mimeType ?? file.type ?? 'application/octet-stream',
    createdAt: Date.now(),
  };
  tx.objectStore(STORE_BLOBS).put(record);
  await transactionDone(tx);
}

/**
 * Retrieves an uploaded Blob record from EffectsGalleryDB (with fallback to legacy idb-keyval).
 */
export async function getMediaBlobFromDb(
  key: string
): Promise<StoredMediaRecord | null> {
  try {
    const db = await openEffectsDb();
    const tx = db.transaction(STORE_BLOBS, 'readonly');
    const rec = (await requestToPromise(
      tx.objectStore(STORE_BLOBS).get(key)
    )) as StoredBlobRecord | undefined;

    if (rec?.blob) {
      return {
        blob: rec.blob,
        fileName: rec.fileName || key,
        mimeType: rec.mimeType || rec.blob.type,
      };
    }
  } catch {
    // Fallback below
  }

  try {
    const legacy = await idbKeyvalGet<StoredMediaRecord | Blob>(key);
    if (!legacy) return null;
    if (legacy instanceof Blob) {
      return {
        blob: legacy,
        fileName: key,
        mimeType: legacy.type,
      };
    }
    return legacy;
  } catch {
    return null;
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode blob'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header?.match(/data:([^;]+);/);
  const mimeType = mimeMatch?.[1] || 'application/octet-stream';
  const binary = window.atob(base64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

interface ExportedBlobEntry {
  key: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
}

interface DatabaseBackupPayload {
  database: 'EffectsGalleryDB';
  version: number;
  exportedAt: string;
  cards: EffectItem[];
  blobs?: ExportedBlobEntry[];
}

/**
 * Exports all cards and local media blobs from EffectsGalleryDB as JSON.
 */
export async function exportDatabaseToJson(): Promise<string> {
  const db = await openEffectsDb();
  const tx = db.transaction([STORE_CARDS, STORE_BLOBS], 'readonly');
  const [rawCards, rawBlobs] = await Promise.all([
    requestToPromise(tx.objectStore(STORE_CARDS).getAll()) as Promise<
      StoredCardRecord[]
    >,
    requestToPromise(tx.objectStore(STORE_BLOBS).getAll()) as Promise<
      StoredBlobRecord[]
    >,
  ]);

  const cards = rawCards
    .slice()
    .sort((a, b) => (a._order ?? 0) - (b._order ?? 0))
    .map(stripOrder);

  const blobs: ExportedBlobEntry[] = [];
  for (const rec of rawBlobs) {
    try {
      const dataUrl = await blobToDataUrl(rec.blob);
      blobs.push({
        key: rec.key,
        fileName: rec.fileName,
        mimeType: rec.mimeType,
        dataUrl,
      });
    } catch {
      // Skip individual blob if browser memory limit prevents string conversion
    }
  }

  const payload: DatabaseBackupPayload = {
    database: DB_NAME,
    version: DB_VERSION,
    exportedAt: new Date().toISOString(),
    cards,
    blobs,
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Imports a JSON backup (either full EffectsGalleryDB payload or raw EffectItem[])
 * into EffectsGalleryDB and returns the hydrated card list.
 */
export async function importDatabaseFromJson(
  jsonText: string
): Promise<EffectItem[]> {
  const parsed = JSON.parse(jsonText) as unknown;

  let rawCards: Array<Partial<EffectItem> & { id: string }> = [];
  let rawBlobs: ExportedBlobEntry[] = [];

  if (Array.isArray(parsed)) {
    rawCards = parsed.filter(
      (item): item is Partial<EffectItem> & { id: string } =>
        Boolean(item && typeof item === 'object' && 'id' in item)
    );
  } else if (
    parsed &&
    typeof parsed === 'object' &&
    'cards' in parsed &&
    Array.isArray((parsed as DatabaseBackupPayload).cards)
  ) {
    const payload = parsed as { cards: unknown[]; blobs?: ExportedBlobEntry[] };
    rawCards = payload.cards.filter(
      (item): item is Partial<EffectItem> & { id: string } =>
        Boolean(item && typeof item === 'object' && 'id' in item)
    );
    if (Array.isArray(payload.blobs)) {
      rawBlobs = payload.blobs;
    }
  } else {
    throw new Error('Unrecognised database backup format.');
  }

  const sanitizedCards = rawCards
    .filter((c) => c.media && typeof c.media === 'object')
    .map((c) => sanitizeCardItem(c));

  const db = await openEffectsDb();
  const tx = db.transaction(
    [STORE_CARDS, STORE_BLOBS, STORE_META],
    'readwrite'
  );
  const cardsStore = tx.objectStore(STORE_CARDS);
  const blobsStore = tx.objectStore(STORE_BLOBS);
  const metaStore = tx.objectStore(STORE_META);

  cardsStore.clear();
  sanitizedCards.forEach((card, index) => {
    cardsStore.put({ ...card, _order: index });
  });

  if (rawBlobs.length > 0) {
    blobsStore.clear();
    for (const entry of rawBlobs) {
      if (entry.key && entry.dataUrl?.startsWith('data:')) {
        try {
          const blob = dataUrlToBlob(entry.dataUrl);
          blobsStore.put({
            key: entry.key,
            blob,
            fileName: entry.fileName || entry.key,
            mimeType: entry.mimeType || blob.type,
            createdAt: Date.now(),
          });
        } catch {
          // Ignore malformed blob entry
        }
      }
    }
  }

  metaStore.put({ key: 'initialized', value: true });
  await transactionDone(tx);

  return sanitizedCards;
}
