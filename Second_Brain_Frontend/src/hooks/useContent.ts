import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteContent,
  errorMessage,
  getContent,
  getContentByIds,
} from "../lib/api";
import type { Content, ContentFilters } from "../lib/types";

const PAGE_SIZE = 60;
const POLL_MS = 3000;

export const useContent = (filters: ContentFilters) => {
  const { type, category, tag, from, sort } = filters;
  const [content, setContent] = useState<Content[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Answers for an earlier filter are ignored.
  const request = useRef(0);

  const load = useCallback(
    async (offset: number) => {
      const current = ++request.current;
      const setBusy = offset ? setLoadingMore : setLoading;
      if (!offset) setLoadingMore(false);
      setBusy(true);
      setError(null);
      try {
        const page = await getContent({
          type,
          category,
          tag,
          from,
          sort,
          offset,
          limit: PAGE_SIZE,
        });
        if (current !== request.current) return;
        setContent((previous) => {
          if (!offset) return page.content;
          // Items saved since the last page shift the list by a few places.
          const known = new Set(previous.map((item) => item.id));
          return [
            ...previous,
            ...page.content.filter((item) => !known.has(item.id)),
          ];
        });
        setTotal(page.pagination.total);
        setHasMore(page.pagination.hasMore);
      } catch (err: unknown) {
        if (current !== request.current) return;
        setError(errorMessage(err, "The server could not be reached"));
      }
      setBusy(false);
    },
    [type, category, tag, from, sort],
  );

  useEffect(() => {
    void load(0);
  }, [load]);

  const updateItem = useCallback((item: Content) => {
    setContent((previous) =>
      previous.map((old) => (old.id === item.id ? { ...old, ...item } : old)),
    );
  }, []);

  const removeItem = useCallback(async (id: string) => {
    await deleteContent(id);
    setContent((previous) => previous.filter((item) => item.id !== id));
    setTotal((previous) => Math.max(0, previous - 1));
  }, []);

  return {
    content,
    total,
    hasMore,
    loading,
    loadingMore,
    error,
    reload: () => load(0),
    loadMore: () => load(content.length),
    updateItem,
    removeItem,
  };
};

/** Check items that are still being read until each one is finished. */
export const useProcessingUpdates = (
  items: Content[],
  onUpdate: (item: Content) => void,
) => {
  const waiting = items
    .filter((item) => item.processingStatus === "processing")
    .slice(0, 100)
    .map((item) => item.id)
    .join();
  useEffect(() => {
    if (!waiting) return;
    let active = true;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const updated = await getContentByIds(waiting.split(","));
        if (active)
          updated
            .filter((item) => item.processingStatus !== "processing")
            .forEach(onUpdate);
      } catch {
        /* The next check tries again. */
      }
    }, POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [waiting, onUpdate]);
};
