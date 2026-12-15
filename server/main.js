/**
 * Production entry point.
 *
 * Records live in PostgreSQL, so there is no local database to restore before
 * the API starts. Uploaded files are still mirrored to object storage.
 */
await import("./index.js");
