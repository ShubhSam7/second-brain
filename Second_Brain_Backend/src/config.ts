import dotenv from "dotenv";

dotenv.config();

const secret = process.env.JWT_SECRET?.trim();
// A built-in default would let anyone who has read this code sign in as any user.
if (!secret)
  throw new Error(
    "JWT_SECRET is not set. Add a long random value to the environment, for example from: openssl rand -hex 32",
  );
if (secret.length < 32)
  console.warn(
    "[Config] JWT_SECRET is short. Replace it with at least 32 random characters; users will need to sign in again.",
  );

export const JWT_SECRET = secret;
export const PORT = process.env.PORT || 3000;
