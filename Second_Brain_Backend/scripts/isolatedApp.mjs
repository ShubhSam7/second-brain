/** The real Express app and Prisma client on a disposable PostgreSQL. External providers are disabled. */
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import bcrypt from "bcrypt";
import pg from "pg";

export const PREVIEW_USER = {
  username: "preview-user",
  password: "preview-password",
};

export async function startIsolatedApp({ port, databasePort }) {
  const db = new PGlite({ extensions: { vector, pg_trgm } });
  await db.exec(`CREATE EXTENSION vector;
CREATE TABLE "User" (id text PRIMARY KEY,username text UNIQUE NOT NULL,password text NOT NULL,"createdAt" timestamp(3) DEFAULT now(),"updatedAt" timestamp(3) DEFAULT now());
CREATE TABLE "Content" (id text PRIMARY KEY,title text NOT NULL,link text NOT NULL,description text,type text NOT NULL DEFAULT 'other',category text NOT NULL DEFAULT 'other',domain text,thumbnail text,"userId" text NOT NULL REFERENCES "User"(id),"createdAt" timestamp(3) DEFAULT now(),"updatedAt" timestamp(3) DEFAULT now(),embedding vector(768),"embeddingGeneratedAt" timestamp(3));
CREATE TABLE "Link" (id text PRIMARY KEY,hash text UNIQUE NOT NULL,"userId" text UNIQUE NOT NULL REFERENCES "User"(id),"createdAt" timestamp(3) DEFAULT now());`);
  await db.exec(
    await readFile(
      new URL("../prisma/search-index.sql", import.meta.url),
      "utf8",
    ),
  );
  for (const [id, username, password] of [
    ["fixture-user", PREVIEW_USER.username, PREVIEW_USER.password],
    ["fixture-other", "other-user", "other-password"],
  ])
    await db.query(
      'INSERT INTO "User" (id,username,password) VALUES ($1,$2,$3)',
      [id, username, await bcrypt.hash(password, 4)],
    );
  const socket = new PGLiteSocketServer({
    db,
    port: databasePort,
    host: "127.0.0.1",
    maxConnections: 10,
  });
  await socket.start();
  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${databasePort}/postgres`;
  process.env.DIRECT_URL = process.env.DATABASE_URL;
  process.env.JWT_SECRET = "isolated-preview-only-not-a-real-secret";
  process.env.VERCEL = "1"; // The app must not open its own port.
  for (const key of [
    "GOOGLE_API_KEY",
    "GEMINI_API_KEY",
    "GROQ_API_KEY",
    "FIRECRAWL_KEY",
  ])
    process.env[key] = "";
  // PGlite has one session, so parallel connections would mix up their statements.
  const { Pool } = pg;
  pg.Pool = class extends Pool {
    constructor(options) {
      super({ ...options, max: 1 });
    }
  };
  const { default: app } = await import("../dist/index.js");
  const { default: prisma } = await import("../dist/db.js");
  const server = app.listen(port, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${port}/api/v1`;
  return {
    db,
    base,
    /** Call the API and return its status and JSON body. */
    async request(path, { token, body, headers, method } = {}) {
      const response = await fetch(base + path, {
        method: method || (body ? "POST" : "GET"),
        body: body && JSON.stringify(body),
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: token } : {}),
          ...headers,
        },
      });
      return { status: response.status, body: await response.json() };
    },
    async stop() {
      await new Promise((resolve) => server.close(resolve));
      await prisma.$disconnect();
      await socket.stop();
      await db.close();
    },
  };
}
