# Second Brain

Save links and notes in one place, then find them by meaning instead of exact words.

**[Try it live](https://second-brain-frontend-rose.vercel.app/)**

[![Second Brain home page](https://raw.githubusercontent.com/ShubhSam7/portfolio/master/public/demo/second-brain.jpg)](https://second-brain-frontend-rose.vercel.app/)

## What it does

- **Saves a link and reads it for you.** The page text is extracted, summarised and categorised.
- **Searches by meaning and by keyword.** If the embedding provider is down, keyword search keeps working.
- **Handles pages it can't read.** For login-walled or restricted posts, you can paste the text or caption yourself.
- **Shares your collection** through a public link.

## How search works

```mermaid
flowchart LR
    Q[Query] --> K[Keyword search<br/>Postgres full-text + trigram]
    Q --> E[Gemini embedding] --> V[Vector search<br/>pgvector, cosine]
    K --> F[Reciprocal rank fusion]
    V --> F
    F --> R[Ranked results]
```

Keyword ranks and cosine similarities are not on the same scale, so the two lists are merged by position rather than raw score. Exact title and URL matches get a boost. The code is in [search.ts](Second_Brain_Backend/src/services/search.ts), with more detail in [SEARCH_IMPROVEMENTS.md](Second_Brain_Backend/SEARCH_IMPROVEMENTS.md).

## Tech stack

| Part | Tools |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS |
| Backend | Express, TypeScript, Prisma, Zod, JWT |
| Database | PostgreSQL (Supabase) with pgvector and pg_trgm |
| AI | Firecrawl (extraction), Groq (summaries), Gemini (embeddings) |

## Run it locally

You need Node 20.19+ and a PostgreSQL database with the `vector` extension available.

**1. Backend**

```sh
cd Second_Brain_Backend
npm ci
cp .env.example .env    # add your database URLs, JWT secret and API keys
```

**2. Database (new, empty database only)**

Run `CREATE EXTENSION IF NOT EXISTS vector;` and `CREATE EXTENSION IF NOT EXISTS pg_trgm;`, then:

```sh
npx prisma db push
```

Prisma creates the two search columns as plain columns, so drop them once and let the next command build the generated versions:

```sql
ALTER TABLE "Content" DROP COLUMN "searchDocument", DROP COLUMN "searchText";
```

```sh
npm run db:search
npm run dev             # http://localhost:3000
```

**3. Frontend** (in a second terminal)

```sh
cd Second_Brain_Frontend
npm ci
cp .env.example .env
npm run dev
```

## Tests

```sh
cd Second_Brain_Backend
npm test
```

The tests cover text extraction, source retrieval, user-provided text and search ranking.
