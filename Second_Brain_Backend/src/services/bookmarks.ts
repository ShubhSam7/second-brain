import { waitUntil } from "@vercel/functions";
import type { Content } from "@prisma/client";
import prisma from "../db.js";
import { categorizeLink } from "../linkCategorizer.js";
import {
  embeddingUpdateQuery,
  prepareBookmark,
} from "./bookmarkPreparation.js";
import {
  documentEmbeddingText,
  cleanText,
  fallbackSummary,
  MAX_CONTENT_CHARACTERS,
  selectContext,
} from "./contentText.js";
import { getEmbedding } from "./embeddings.js";
import { linkKey, matchingDomains, stripTracking } from "./links.js";

export type ProcessingStatus =
  | "processing"
  | "ready"
  | "unindexed" // Saved and found by keyword, but not by meaning.
  | "needs_text" // The page could not be read.
  | "failed";
export interface BookmarkInput {
  link: string;
  title?: string;
  type?: string;
  description?: string;
  thumbnail?: string;
  sourceText?: string;
  contentSource?: "provided" | "page";
  tags?: string[];
}

/** Reading, summary and indexing take under a minute; anything longer was cut off. */
const STALE_AFTER_MS = 2 * 60_000;

export const libraryFields = {
  id: true,
  link: true,
  title: true,
  description: true,
  type: true,
  category: true,
  domain: true,
  thumbnail: true,
  createdAt: true,
  updatedAt: true,
  tags: true,
  processingStatus: true,
  processingStartedAt: true,
} as const;

interface ProcessingState {
  processingStatus: string;
  processingStartedAt: Date | null;
}
export function currentStatus(row: ProcessingState): ProcessingStatus {
  const stopped =
    row.processingStatus === "processing" &&
    Date.now() - (row.processingStartedAt?.getTime() ?? 0) > STALE_AFTER_MS;
  return stopped ? "failed" : (row.processingStatus as ProcessingStatus);
}

/** What the owner's own apps receive. Stored page text stays on the server. */
export function presentBookmark<T extends ProcessingState>(row: T) {
  const { processingStartedAt: _started, ...rest } = row;
  const visible = { ...rest, processingStatus: currentStatus(row) };
  delete (visible as Partial<Content>).extractedContent;
  delete (visible as Partial<Content>).contentSource;
  return visible;
}

/** Until a page has been read, its host name stands in for the title. */
const placeholderTitle = (link: string) => new URL(link).hostname;
const storedText = (text: string) =>
  selectContext(cleanText(text), MAX_CONTENT_CHARACTERS);

type Database = Pick<typeof prisma, "content">;
async function findDuplicate(db: Database, userId: string, link: string) {
  const key = linkKey(link);
  const candidates = await db.content.findMany({
    where: {
      userId,
      OR: [
        { domain: { in: matchingDomains(categorizeLink(link).domain) } },
        { domain: null },
      ],
    },
    select: { id: true, link: true },
    orderBy: { createdAt: "asc" },
  });
  const match = candidates.find((row) => {
    try {
      return linkKey(row.link) === key;
    } catch {
      return false; // An old entry can hold an address that is not valid.
    }
  });
  return match ? db.content.findUnique({ where: { id: match.id } }) : null;
}
export const findSavedCopy = (userId: string, link: string) =>
  findDuplicate(prisma, userId, stripTracking(link));

/** An earlier copy is worth completing when its page text was never read. */
export const lacksText = (row: Content) =>
  !row.extractedContent && currentStatus(row) !== "processing";

export async function createBookmark(userId: string, input: BookmarkInput) {
  const link = stripTracking(input.link);
  const { type, category, domain } = categorizeLink(link);
  const text = input.sourceText ? storedText(input.sourceText) : null;
  const startedAt = new Date();
  const result = await prisma.$transaction(async (tx) => {
    // Two saves of one link at the same moment must still create one bookmark.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${userId} ${linkKey(link)}`}, 0))`;
    const existing = await findDuplicate(tx, userId, link);
    if (existing) return { content: existing, created: false };
    const content = await tx.content.create({
      data: {
        userId,
        link,
        type: input.type || type,
        category,
        domain,
        title: input.title || placeholderTitle(link),
        description: input.description || (text && fallbackSummary(text, "")),
        thumbnail: input.thumbnail,
        tags: input.tags || [],
        extractedContent: text,
        contentSource: text ? input.contentSource || "provided" : "link",
        processingStatus: "processing",
        processingStartedAt: startedAt,
      },
    });
    return { content, created: true };
  });
  if (result.created)
    waitUntil(finishProcessing(result.content, input.description));
  return result;
}

/** Replace the text of a saved link. The new text is searchable at once; the summary follows. */
export async function replaceText(
  row: Content,
  input: Pick<
    BookmarkInput,
    "title" | "tags" | "thumbnail" | "contentSource"
  > & {
    sourceText: string;
  },
) {
  const text = storedText(input.sourceText);
  const content = await prisma.$transaction(async (tx) => {
    const updated = await tx.content.update({
      where: { id: row.id },
      data: {
        title: input.title,
        tags: input.tags,
        thumbnail: row.thumbnail || input.thumbnail,
        description: fallbackSummary(text, ""),
        extractedContent: text,
        contentSource: input.contentSource || "provided",
        processingStatus: "processing",
        processingStartedAt: new Date(),
      },
    });
    // The old vector describes the old text.
    await tx.$executeRaw(embeddingUpdateQuery(row.id, null));
    return updated;
  });
  waitUntil(finishProcessing(content));
  return content;
}

export async function retryBookmark(row: Content) {
  const status = currentStatus(row);
  if (status === "ready" || status === "processing") return null;
  // Claim the retry, so a double click cannot start two paid runs.
  const claimed = await prisma.content.updateMany({
    where: {
      id: row.id,
      processingStatus: row.processingStatus,
      processingStartedAt: row.processingStartedAt,
    },
    data: { processingStatus: "processing", processingStartedAt: new Date() },
  });
  if (!claimed.count) return null;
  const content = await prisma.content.findUnique({ where: { id: row.id } });
  if (!content) return null;
  waitUntil(
    status === "unindexed"
      ? finishIndexing(content)
      : finishProcessing(content),
  );
  return content;
}

/** Only the run that started last may write its result. */
const sameRun = (row: Content) => ({
  id: row.id,
  processingStatus: "processing",
  processingStartedAt: row.processingStartedAt,
});

async function markFailed(row: Content, status: ProcessingStatus = "failed") {
  await prisma.content
    .updateMany({ where: sameRun(row), data: { processingStatus: status } })
    .catch(() => {
      /* The time limit in currentStatus still offers a retry. */
    });
}

async function finishProcessing(row: Content, description?: string) {
  try {
    const placeholder = placeholderTitle(row.link);
    const prepared = await prepareBookmark({
      link: row.link,
      title: row.title === placeholder ? undefined : row.title,
      description,
      thumbnail: row.thumbnail || undefined,
      sourceText: row.extractedContent || undefined,
      contentSource: row.contentSource === "page" ? "page" : "provided",
    });
    const status: ProcessingStatus =
      prepared.processing.extraction === "unavailable"
        ? "needs_text"
        : prepared.vector
          ? "ready"
          : "unindexed";
    await prisma.$transaction(async (tx) => {
      const written = await tx.content.updateMany({
        where: sameRun(row),
        data: {
          // A page that cannot be read must not erase an earlier description.
          description:
            (status === "needs_text" && row.description) ||
            prepared.description,
          thumbnail: prepared.thumbnail,
          extractedContent: prepared.extractedContent,
          processingStatus: status,
        },
      });
      if (!written.count) return; // Deleted, or replaced by newer text.
      // Keep a title the user typed while this was running.
      await tx.content.updateMany({
        where: { id: row.id, title: placeholder },
        data: { title: prepared.title },
      });
      await tx.$executeRaw(embeddingUpdateQuery(row.id, prepared.vector));
    });
  } catch (error) {
    console.error("[Processing] Bookmark could not be completed", {
      kind: error instanceof Error ? error.name : "unknown",
    });
    await markFailed(row);
  }
}

async function finishIndexing(row: Content) {
  try {
    const vector = await getEmbedding(
      documentEmbeddingText(row),
      "document",
      row.title,
    );
    await prisma.$transaction(async (tx) => {
      const written = await tx.content.updateMany({
        where: sameRun(row),
        data: { processingStatus: "ready" },
      });
      if (written.count)
        await tx.$executeRaw(embeddingUpdateQuery(row.id, vector));
    });
  } catch {
    console.warn("[Processing] Indexing is still unavailable");
    await markFailed(row, "unindexed");
  }
}
