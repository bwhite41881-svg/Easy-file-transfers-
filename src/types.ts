export type MediaType = 'image' | 'video';

export interface DropLink {
  id: string;
  slug: string;
  title: string;
  description: string;
  active: boolean;
  createdAt: string;
  uploadCount?: number;
}

export interface UploadRecord {
  id: string;
  dropSlug: string;
  dropTitle: string;
  senderName: string;
  senderNote: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  mediaType: MediaType;
  sizeBytes: number;
  createdAt: string;
  seen: boolean;
  starred: boolean;
}

export interface PublicDropInfo {
  slug: string;
  title: string;
  description: string;
  ownerName: string;
  active: boolean;
  maxFileSizeMb: number;
}

export interface AppStatus {
  isClaimed: boolean;
  ownerName: string;
  isOwner: boolean;
}

export interface OwnerUploadsResponse {
  uploads: UploadRecord[];
  stats: {
    totalCount: number;
    videoCount: number;
    photoCount: number;
    unreadCount: number;
    totalBytes: number;
  };
}

export interface OwnerSettings {
  ownerName: string;
  webhookUrl: string;
}
