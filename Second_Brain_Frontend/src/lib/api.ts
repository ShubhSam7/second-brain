import axios, { isAxiosError } from "axios";
import type {
  SignupData,
  SigninData,
  CreateContentData,
  UpdateContentData,
  Content,
  ContentSaveResponse,
  ContentResponse,
  ContentFilters,
  TagCount,
} from "./types";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:3000/api/v1";

// Create axios instance with default config
const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

// Request interceptor to add auth token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem("token");
    if (token) {
      config.headers.Authorization = token;
    }
    return config;
  },
  (error) => Promise.reject(error),
);

// Response interceptor to handle errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    // A wrong password is also a 401; the sign-in form shows that one itself.
    const signingIn = ["/signin", "/signup"].includes(error.config?.url);
    if (!signingIn && [401, 403].includes(error.response?.status)) signout();
    return Promise.reject(error);
  },
);

/** The server's explanation when there is one, otherwise the given message. */
export const errorMessage = (error: unknown, fallback: string): string =>
  (isAxiosError<{ message?: string }>(error) &&
    error.response?.data?.message) ||
  fallback;

// ============= AUTHENTICATION =============

/** Tell the browser extension that the signed-in account changed. */
const announceAccount = () =>
  window.dispatchEvent(new Event("second-brain:account"));

export const signup = async (data: SignupData) => {
  const response = await api.post("/signup", data);
  return response.data;
};

export const signin = async (data: SigninData) => {
  const response = await api.post("/signin", data);
  if (response.data.success && response.data.token) {
    localStorage.setItem("token", response.data.token);
    localStorage.setItem("username", response.data.username);
    announceAccount();
  }
  return response.data;
};

export const signout = () => {
  localStorage.removeItem("token");
  localStorage.removeItem("username");
  announceAccount();
  window.location.href = "/signin";
};

export const isAuthenticated = (): boolean => {
  return !!localStorage.getItem("token");
};

export const getCurrentUser = (): string | null => {
  return localStorage.getItem("username");
};

export const changePassword = async (
  currentPassword: string,
  newPassword: string,
): Promise<void> => {
  await api.put("/password", { currentPassword, newPassword });
};

// ============= CONTENT =============

export const createContent = async (
  data: CreateContentData,
): Promise<ContentSaveResponse> => {
  const response = await api.post("/content", data);
  return response.data;
};

export const updateContent = async (
  id: string,
  data: UpdateContentData,
): Promise<ContentSaveResponse> => {
  const response = await api.patch(`/content/${encodeURIComponent(id)}`, data);
  return response.data;
};

export const retryContent = async (
  id: string,
): Promise<ContentSaveResponse> => {
  const response = await api.post(`/content/${encodeURIComponent(id)}/retry`);
  return response.data;
};

export const getContent = async (
  filters?: ContentFilters & { limit?: number; offset?: number },
): Promise<ContentResponse> => {
  const response = await api.get("/content", { params: filters });
  return response.data;
};

export const getContentByIds = async (ids: string[]): Promise<Content[]> => {
  const response = await api.get("/content", { params: { ids: ids.join() } });
  return response.data.content;
};

export const getTags = async (): Promise<TagCount[]> => {
  const response = await api.get("/content/tags");
  return response.data.tags;
};

export const deleteContent = async (
  contentId: string,
): Promise<{ success: boolean; message: string }> => {
  const response = await api.delete("/content", { data: { contentId } });
  return response.data;
};

// ============= SEMANTIC SEARCH =============

export const searchContent = async (
  query: string,
  signal?: AbortSignal,
): Promise<{
  success: boolean;
  query: string;
  matchType?: "semantic" | "keyword" | "hybrid";
  semanticAvailable?: boolean;
  results: Array<
    Content & {
      similarity: number | null;
      score: number;
      matchType: "semantic" | "keyword" | "hybrid";
    }
  >;
}> => {
  const response = await api.get("/brain/search", {
    params: { q: query, limit: 50 },
    signal,
  });
  return response.data;
};

// ============= SHARING =============

/** The code of the public link, or null while the library is private. */
export const getShareHash = async (): Promise<string | null> => {
  const response = await api.get("/brain/share");
  return response.data.hash;
};

export const createShareLink = async (): Promise<{
  success: boolean;
  hash: string;
  message: string;
}> => {
  const response = await api.post("/brain/share", { share: true });
  return response.data;
};

export const removeShareLink = async (): Promise<{
  success: boolean;
  message: string;
}> => {
  const response = await api.post("/brain/share", { share: false });
  return response.data;
};

export const getSharedBrain = async (
  shareLink: string,
): Promise<{ success: boolean; username: string; content: Content[] }> => {
  const response = await axios.get(`${API_BASE_URL}/brain/${shareLink}`);
  return response.data;
};

export default api;
