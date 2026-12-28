// Load environment variables first
import { config } from "dotenv";
config();

import express, { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import cors from "cors";
import type { Prisma } from "@prisma/client";
import prisma from "./db.js";
import { JWT_SECRET, PORT } from "./config.js";
import { auth } from "./middleware.js";
import { shareCode } from "./utils.js";
import {
  signupSchema,
  signinSchema,
  changePasswordSchema,
  createContentSchema,
  contentIdSchema,
  shareLinkSchema,
  contentFilterSchema,
  searchQuerySchema,
  updateContentSchema,
} from "./validation.js";
import {
  createBookmark,
  findSavedCopy,
  lacksText,
  libraryFields,
  presentBookmark,
  replaceText,
  retryBookmark,
} from "./services/bookmarks.js";
import { clearAttempts, withinLimits } from "./services/rateLimit.js";
import { searchLibrary } from "./services/search.js";

// Extend Express Request type to include userId from auth middleware
declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

const app = express();
// Vercel sets the client address itself, so it can be trusted there and nowhere else.
app.set("trust proxy", Boolean(process.env.VERCEL));

// Middleware
app.use(cors());
app.use(express.json({ limit: "512kb" }));

/** Explain what the user can fix. Log everything else and keep its details on the server. */
function sendError(res: Response, error: any, message: string): void {
  if (error?.name === "ZodError") {
    res.status(400).json({
      success: false,
      message: error.errors[0]?.message || "Validation error",
      errors: error.errors,
    });
    return;
  }
  const known: Record<string, [number, string]> = {
    P2002: [409, "That already exists"],
    P2003: [400, "User authentication error. Please sign in again."],
    P2025: [404, "Resource not found"],
  };
  const [status, text] = known[error?.code] || [500, message];
  if (status === 500 || error?.code === "P2003")
    console.error(`[API] ${message}`, {
      kind: error?.name,
      code: error?.code,
      detail: error?.message,
    });
  res.status(status).json({ success: false, message: text });
}

// Each save uses paid reading, summary and indexing services.
const saveLimits = (userId: string) => [
  { key: `save-hour:${userId}`, max: 60, seconds: 3600 },
  { key: `save-day:${userId}`, max: 300, seconds: 86_400 },
];

// Health check endpoint
app.get("/health", (req, res) => {
  res.json({ status: "ok", message: "Second Brain API is running" });
});

// ============= AUTHENTICATION ENDPOINTS =============

app.post("/api/v1/signup", async (req, res) => {
  try {
    // Validate input with Zod
    const validatedData = signupSchema.parse(req.body);
    const { username, password } = validatedData;
    const limits = [{ key: `signup:${req.ip}`, max: 10, seconds: 3600 }];
    if (!(await withinLimits(res, "sign-up attempts", limits))) return;

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { username },
    });

    if (existingUser) {
      res.status(409).json({
        success: false,
        message: "Username already exists",
      });
      return;
    }

    // Hash password with bcrypt
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create new user
    await prisma.user.create({
      data: {
        username,
        password: hashedPassword,
      },
    });

    res.status(201).json({
      success: true,
      message: "User created successfully",
    });
  } catch (e) {
    sendError(res, e, "Something went wrong. Please try again.");
  }
});

app.post("/api/v1/signin", async (req, res) => {
  try {
    // Validate input with Zod
    const validatedData = signinSchema.parse(req.body);
    const { username, password } = validatedData;
    // Counted per address, so a stranger cannot lock someone else out of their account.
    const account = `signin:${req.ip}:${username}`;
    const limits = [
      { key: account, max: 10, seconds: 900 },
      { key: `signin:${req.ip}`, max: 60, seconds: 900 },
    ];
    if (!(await withinLimits(res, "sign-in attempts", limits))) return;

    // Find user
    const user = await prisma.user.findUnique({
      where: { username },
    });

    if (!user) {
      res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
      return;
    }

    // Compare password with bcrypt
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
      return;
    }

    await clearAttempts(account);

    // Generate JWT token
    const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: "7d" });

    res.json({
      success: true,
      message: "Signed in successfully",
      token: token,
      username: user.username,
    });
  } catch (e) {
    sendError(res, e, "Something went wrong. Please try again.");
  }
});

app.put("/api/v1/password", auth, async (req, res) => {
  try {
    const userId = req.userId!;
    const { currentPassword, newPassword } = changePasswordSchema.parse(
      req.body,
    );
    const attempts = `password:${userId}`;
    const limits = [{ key: attempts, max: 10, seconds: 900 }];
    if (!(await withinLimits(res, "password attempts", limits))) return;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      res.status(404).json({ success: false, message: "Account not found" });
      return;
    }
    // Not 401: the web app treats that as an ended session and signs out.
    if (!(await bcrypt.compare(currentPassword, user.password))) {
      res.status(400).json({
        success: false,
        message: "Your current password is not correct",
      });
      return;
    }

    await prisma.user.update({
      where: { id: userId },
      data: { password: await bcrypt.hash(newPassword, 10) },
    });
    await clearAttempts(attempts);

    res.json({ success: true, message: "Password changed" });
  } catch (e) {
    sendError(res, e, "Something went wrong. Please try again.");
  }
});

// ============= CONTENT ENDPOINTS =============

app.post(
  "/api/v1/content",
  auth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const userId = req.userId!;
      const input = createContentSchema.parse(req.body);

      const saved = await findSavedCopy(userId, input.link);
      // Text for a saved link that could not be read before completes that bookmark.
      const completes = saved && input.sourceText && lacksText(saved);
      if (saved && !completes) {
        res.json({
          success: true,
          alreadySaved: true,
          message: "Already saved",
          content: presentBookmark(saved),
        });
        return;
      }
      if (!(await withinLimits(res, "saves", saveLimits(userId)))) return;

      if (completes) {
        const content = await replaceText(saved, {
          sourceText: input.sourceText!,
          contentSource: input.contentSource,
          thumbnail: input.thumbnail,
          title:
            saved.title === new URL(saved.link).hostname
              ? input.title
              : undefined,
        });
        res.json({
          success: true,
          alreadySaved: true,
          message: "Already saved. Its text has been added.",
          content: presentBookmark(content),
        });
        return;
      }
      const { content, created } = await createBookmark(userId, input);
      res.status(created ? 201 : 200).json({
        success: true,
        alreadySaved: !created,
        message: created ? "Saved" : "Already saved",
        content: presentBookmark(content),
      });
    } catch (e) {
      sendError(res, e, "Failed to add content");
    }
  },
);

app.get(
  "/api/v1/content",
  auth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      // Parse query parameters
      const filters = contentFilterSchema.parse(req.query);
      const {
        type,
        category,
        tag,
        from,
        ids,
        sort,
        limit = 100,
        offset = 0,
      } = filters;

      const where: Prisma.ContentWhereInput = {
        userId: req.userId!,
        type,
        category,
        tags: tag ? { has: tag } : undefined,
        createdAt: from ? { gte: new Date(from) } : undefined,
        id: ids ? { in: ids } : undefined,
      };
      const order = {
        recent: { createdAt: "desc" },
        oldest: { createdAt: "asc" },
        title: { title: "asc" },
      } as const;

      // Fetch content with pagination
      const [content, total] = await Promise.all([
        prisma.content.findMany({
          where,
          select: libraryFields,
          // The id settles ties, so no item is skipped between pages.
          orderBy: [order[sort], { id: "asc" }],
          skip: offset,
          take: limit,
        }),
        prisma.content.count({ where }),
      ]);

      res.json({
        success: true,
        content: content.map(presentBookmark),
        pagination: {
          total,
          limit,
          offset,
          hasMore: offset + limit < total,
        },
      });
    } catch (e) {
      sendError(res, e, "Failed to fetch content");
    }
  },
);

app.patch(
  "/api/v1/content/:contentId",
  auth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const userId = req.userId!;
      const { title, tags, sourceText } = updateContentSchema.parse(req.body);
      const existing = await prisma.content.findFirst({
        where: { id: req.params.contentId, userId },
      });
      if (!existing) {
        res.status(404).json({ success: false, message: "Bookmark not found" });
        return;
      }
      if (!sourceText) {
        const content = await prisma.content.update({
          where: { id: existing.id },
          data: { title, tags },
        });
        res.json({
          success: true,
          content: presentBookmark(content),
          message: "Changes saved",
        });
        return;
      }
      if (!(await withinLimits(res, "saves", saveLimits(userId)))) return;
      const content = await replaceText(existing, { title, tags, sourceText });
      res.json({
        success: true,
        content: presentBookmark(content),
        message: "Text saved. The summary is being updated.",
      });
    } catch (e) {
      sendError(res, e, "Could not update this bookmark. Please try again.");
    }
  },
);

app.post(
  "/api/v1/content/:contentId/retry",
  auth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const userId = req.userId!;
      const existing = await prisma.content.findFirst({
        where: { id: req.params.contentId, userId },
      });
      if (!existing) {
        res.status(404).json({ success: false, message: "Bookmark not found" });
        return;
      }
      if (!(await withinLimits(res, "saves", saveLimits(userId)))) return;
      const content = await retryBookmark(existing);
      if (!content) {
        res.status(409).json({
          success: false,
          message: "This bookmark does not need another try",
        });
        return;
      }
      res.json({
        success: true,
        content: presentBookmark(content),
        message: "Trying again",
      });
    } catch (e) {
      sendError(res, e, "Could not try again. Please wait a moment.");
    }
  },
);

app.delete(
  "/api/v1/content",
  auth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      // Validate input
      const validatedData = contentIdSchema.parse(req.body);
      const { contentId } = validatedData;

      // Delete content (only if it belongs to the user)
      const result = await prisma.content.deleteMany({
        where: {
          id: contentId,
          userId: req.userId!,
        },
      });

      if (result.count === 0) {
        res.status(404).json({
          success: false,
          message: "Content not found or unauthorized",
        });
        return;
      }

      res.json({
        success: true,
        message: "Content deleted successfully",
      });
    } catch (e) {
      sendError(res, e, "Failed to delete content");
    }
  },
);

// ============= SEMANTIC SEARCH ENDPOINT =============

app.get(
  "/api/v1/brain/search",
  auth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const validated = searchQuerySchema.safeParse(req.query);
      if (!validated.success) {
        res.status(400).json({
          success: false,
          message:
            "Enter a search query of 1–500 characters and a limit of 1–50",
          errors: validated.error.issues,
        });
        return;
      }
      const { q, limit } = validated.data;
      const search = await searchLibrary(req.userId!, q, limit, {
        query: (query) => prisma.$queryRaw(query),
      });
      res.json({
        success: true,
        query: q,
        ...search,
        results: search.results.map(presentBookmark),
      });
    } catch (e) {
      sendError(res, e, "Search failed");
    }
  },
);

// ============= SHARING ENDPOINTS =============

// Declared before "/brain/:shareLink", which would otherwise answer it.
app.get(
  "/api/v1/brain/share",
  auth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const link = await prisma.link.findUnique({
        where: { userId: req.userId! },
      });
      res.json({ success: true, hash: link?.hash ?? null });
    } catch (e) {
      sendError(res, e, "Could not check whether your library is shared");
    }
  },
);

app.post(
  "/api/v1/brain/share",
  auth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const validatedData = shareLinkSchema.parse(req.body);
      const { share } = validatedData;

      if (share) {
        // Check if share link already exists
        const existingLink = await prisma.link.findUnique({
          where: {
            userId: req.userId!,
          },
        });

        if (existingLink) {
          res.json({
            success: true,
            message: "Share link already exists",
            hash: existingLink.hash,
          });
          return;
        }

        // Create new share link
        const hash = shareCode();
        const newLink = await prisma.link.create({
          data: {
            userId: req.userId!,
            hash: hash,
          },
        });

        res.json({
          success: true,
          message: "Share link created successfully",
          hash: newLink.hash,
        });
      } else {
        // Remove share link
        await prisma.link.deleteMany({
          where: {
            userId: req.userId!,
          },
        });

        res.json({
          success: true,
          message: "Share link removed successfully",
        });
      }
    } catch (e) {
      sendError(res, e, "Failed to update share link");
    }
  },
);

app.get("/api/v1/brain/:shareLink", async (req, res) => {
  try {
    const hash = req.params.shareLink;

    // Find link by hash with user and content
    const link = await prisma.link.findUnique({
      where: { hash },
      include: {
        user: {
          select: {
            username: true,
          },
        },
      },
    });

    if (!link) {
      res.status(404).json({
        success: false,
        message: "Invalid share link",
      });
      return;
    }

    // Fetch user's content
    const content = await prisma.content.findMany({
      where: { userId: link.userId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        link: true,
        type: true,
        category: true,
        domain: true,
        title: true,
        description: true,
        thumbnail: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    res.json({
      success: true,
      username: link.user.username,
      content: content,
    });
  } catch (e) {
    sendError(res, e, "Failed to fetch shared brain");
  }
});

// ============= UTILITY ENDPOINTS =============

app.get(
  "/api/v1/content/tags",
  auth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const tags = await prisma.$queryRaw`
        SELECT tag, count(*)::int AS count FROM "Content", unnest(tags) AS tag
        WHERE "userId" = ${req.userId!} GROUP BY tag ORDER BY count DESC, tag LIMIT 100`;
      res.json({ success: true, tags });
    } catch (e) {
      sendError(res, e, "Failed to fetch tags");
    }
  },
);

// Get content grouped by category
app.get(
  "/api/v1/content/categories",
  auth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const categories = await prisma.content.groupBy({
        by: ["category"],
        where: {
          userId: req.userId!,
        },
        _count: {
          category: true,
        },
        orderBy: {
          _count: {
            category: "desc",
          },
        },
      });

      res.json({
        success: true,
        categories: categories.map((cat) => ({
          category: cat.category,
          count: cat._count.category,
        })),
      });
    } catch (e) {
      sendError(res, e, "Failed to fetch categories");
    }
  },
);

// Root endpoint
app.get("/", (req, res) => {
  res.json({
    status: "ok",
    message: "Second Brain Backend is Running!",
    version: "1.0.0",
  });
});

// Malformed or oversized requests; without this Express answers with an HTML error page.
app.use(
  (error: any, _req: Request, res: Response, _next: NextFunction): void => {
    const status =
      error?.status === 413 ? 413 : error?.status < 500 ? 400 : 500;
    if (status === 500) console.error("[API] Unhandled error", error?.name);
    res.status(status).json({
      success: false,
      message:
        status === 413
          ? "That is too much text to save at once"
          : status === 400
            ? "The request could not be read"
            : "Something went wrong. Please try again.",
    });
  },
);

// IMPORTANT: Only listen on port if NOT running on Vercel
// Vercel sets 'process.env.VERCEL' to '1' automatically
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`📝 API: http://localhost:${PORT}/api/v1`);
    console.log(`💓 Health: http://localhost:${PORT}/health`);
  });
}

// CRITICAL: Export the app for Vercel serverless functions
export default app;
