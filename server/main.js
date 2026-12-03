/**
 * Production entry point.
 *
 * The mirrored database must be in place *before* server/db.js opens it, so the
 * restore happens here and the API is imported afterwards.
 */
import { restoreDatabase, durabilityEnabled } from "./durable.js";

const restore = await restoreDatabase();
if (durabilityEnabled && !restore.restored) {
  console.log(`[durable] boot without restore: ${restore.reason || "no remote copy"}`);
}

await import("./index.js");
