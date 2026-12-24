// Content types
export type ContentType =
  | "twitter"
  | "instagram"
  | "linkedin"
  | "facebook"
  | "tiktok"
  | "reddit"
  | "youtube"
  | "vimeo"
  | "twitch"
  | "dailymotion"
  | "github"
  | "gitlab"
  | "codepen"
  | "codesandbox"
  | "stackoverflow"
  | "replit"
  | "medium"
  | "dev"
  | "hashnode"
  | "substack"
  | "article"
  | "spotify"
  | "soundcloud"
  | "apple-music"
  | "imgur"
  | "pinterest"
  | "flickr"
  | "image"
  | "google-docs"
  | "notion"
  | "dropbox"
  | "document"
  | "video"
  | "audio"
  | "other";

export type CategoryType =
  | "social"
  | "video"
  | "code"
  | "article"
  | "audio"
  | "image"
  | "document"
  | "other";

/** What is happening to the text and summary of a saved link. */
export type ProcessingStatus =
  | "processing"
  | "ready"
  | "unindexed" // Found by keyword, but not by meaning.
  | "needs_text" // The page could not be read.
  | "failed";

export interface Content {
  id: string;
  link: string;
  type: ContentType;
  category: CategoryType;
  domain?: string;
  title: string;
  description?: string;
  thumbnail?: string;
  tags?: string[];
  processingStatus?: ProcessingStatus;
  userId: string;
  createdAt: string;
  updatedAt: string;
}

export interface User {
  username: string;
  token: string;
}

export interface SignupData {
  username: string;
  password: string;
}

export interface SigninData {
  username: string;
  password: string;
}

export interface CreateContentData {
  link: string;
  title?: string; // Optional - AI will auto-generate if not provided
  type?: ContentType;
  description?: string;
  thumbnail?: string;
  sourceText?: string;
  tags?: string[];
}

export interface UpdateContentData {
  title?: string;
  tags?: string[];
  sourceText?: string;
}

export interface ContentFilters {
  type?: ContentType;
  category?: CategoryType;
  tag?: string;
  /** Only items saved after this moment (ISO date). */
  from?: string;
  sort?: "recent" | "oldest" | "title";
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
  error?: string;
}

export interface ContentResponse {
  success: boolean;
  content: Content[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  };
}

export interface ContentSaveResponse {
  success: boolean;
  content: Content;
  message: string;
  alreadySaved?: boolean;
}
