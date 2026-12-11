export type SectionName = string;

export type UploadMediaType = 'image' | 'gif' | 'video';

export type EmbedPlatform = 'youtube' | 'tiktok' | 'instagram';

export interface MediaCrop {
  zoom: number;
  offsetX: number;
  offsetY: number;
}

export interface MediaTrim {
  start?: number;
  end?: number;
}

export type EffectMedia =
  | {
      kind: 'upload';
      type: UploadMediaType;
      key: string;
      poster: string;
      fileName?: string;
      aspectRatio?: number;
      crop?: MediaCrop;
      trim?: MediaTrim;
    }
  | {
      kind: 'embed';
      platform: EmbedPlatform;
      url: string;
      embedUrl: string;
      poster: string;
      coverFileName?: string;
      aspectRatio?: number;
      crop?: MediaCrop;
      trim?: MediaTrim;
    };

export interface EffectItem {
  id: string;
  section: SectionName;
  title: string;
  effects: string[];
  description: string;
  media: EffectMedia;
}
