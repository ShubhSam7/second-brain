import dotenv from "dotenv";

dotenv.config();

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Add it to your environment or .env file.`);
  return value;
}

export const JWT_SECRET = requireEnv("JWT_SECRET");
export const PORT = process.env.PORT || 3000;
