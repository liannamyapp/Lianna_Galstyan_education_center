import "server-only";
import { createHash } from "node:crypto";

/** One-way hash of a visitor's IP, for rate limits and fraud checks without storing the address itself. */
export const hashIp = (ip: string | null) => (ip ? createHash("sha256").update(`alta-chat:${ip}`).digest("hex").slice(0, 32) : null);
