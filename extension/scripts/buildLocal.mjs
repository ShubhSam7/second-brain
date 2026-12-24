// Makes a copy in dist/ that talks to a local web app and API instead of the live ones.
// Usage: npm run build:local -- [web address] [API address]
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const [web = "http://127.0.0.1:5174", api = "http://127.0.0.1:43102"] =
  process.argv.slice(2).map((address) => new URL(address).origin);
const root = fileURLToPath(new URL("..", import.meta.url));

await rm(`${root}dist`, { recursive: true, force: true });
await cp(`${root}src`, `${root}dist`, { recursive: true });
const manifest = JSON.parse(
  await readFile(`${root}dist/manifest.json`, "utf8"),
);
manifest.name += " (local test)";
manifest.host_permissions = [`${web}/*`, `${api}/*`];
manifest.content_scripts[0].matches = [`${web}/*`];
await writeFile(`${root}dist/manifest.json`, JSON.stringify(manifest, null, 2));
await writeFile(
  `${root}dist/config.js`,
  `export const WEB_APP = ${JSON.stringify(web)};\nexport const API = ${JSON.stringify(`${api}/api/v1`)};\n`,
);
console.log(`Load ${root}dist as an unpacked extension.`);
