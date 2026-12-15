/**
 * Production entry point.
 *
 * Records live in MySQL (DATABASE_URL). Uploaded files are still mirrored to
 * object storage.
 */
await import("./index.js");
