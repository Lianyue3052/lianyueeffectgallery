export type SectionName = string;

export type UploadMediaType = 'image' | 'gif' | 'video';

export type EmbedPlatform = 'youtube' | 'tiktok' | 'instagram';

export type EffectMedia =
  | {
      kind: 'upload';
      type: UploadMediaType;
      key: string;
      poster: string;
      fileName?: string;
      startTime?: number;
      endTime?: number;
    }
  | {
      kind: 'embed';
      platform: EmbedPlatform;
      url: string;
      embedUrl: string;
      poster: string;
      directVideoUrl?: string;
      coverFileName?: string;
      startTime?: number;
      endTime?: number;
    };

export interface EffectItem {
  id: string;
  section: SectionName;
  title: string;
  effects: string[];
  description: string;
  media: EffectMedia;
  createdAt?: string;
}
