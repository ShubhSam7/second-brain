/** Open the web app against an isolated, disposable library. Your own database is never used. */
import { PREVIEW_USER, startIsolatedApp } from "./isolatedApp.mjs";

const { base, db, stop } = await startIsolatedApp({
  port: 43102,
  databasePort: 43103,
});
// Enough items to need a second page, with one of each state a card can show.
const samples = [
  ["youtube", "video", "youtube.com", "Understanding ecosystems"],
  ["article", "article", "example.com", "A calmer way to take notes"],
  ["reddit", "social", "reddit.com", "What is worth learning this year?"],
  ["github", "code", "github.com", "A small tool for sorting photos"],
];
const states = ["needs_text", "failed", "unindexed"];
for (let index = 0; index < 130; index++) {
  const [type, category, domain, title] = samples[index % samples.length];
  await db.query(
    `INSERT INTO "Content" (id,title,link,description,type,category,domain,"userId",tags,"processingStatus","createdAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7,'fixture-user',$8,$9,now() - make_interval(days => $10::int))`,
    [
      `sample-${index}`,
      `${title} ${index + 1}`,
      `https://${domain}/sample/${index + 1}`,
      "A sample bookmark for trying the library.",
      type,
      category,
      domain,
      index % 3 ? [] : ["reading", ...(index % 2 ? ["ideas"] : [])],
      states[index] || "ready",
      index,
    ],
  );
}
const { createServer } =
  await import("../../Second_Brain_Frontend/node_modules/vite/dist/node/index.js");
const root = new URL("../../Second_Brain_Frontend/", import.meta.url).pathname;
process.chdir(root);
process.env.VITE_API_BASE_URL = base;
const vite = await createServer({
  root,
  server: { port: 5174, host: "127.0.0.1", strictPort: true },
});
await vite.listen();
console.log(
  `Isolated preview: http://127.0.0.1:5174/signin (${PREVIEW_USER.username} / ${PREVIEW_USER.password}). No user database or external providers.`,
);
process.on("SIGINT", async () => {
  await vite.close();
  await stop();
  process.exit(0);
});
