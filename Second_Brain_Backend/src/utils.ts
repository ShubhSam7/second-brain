import { randomBytes } from "node:crypto";

/** An unguessable code for public library links. */
export const shareCode = () => randomBytes(16).toString("base64url");
