import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { startLocalDatabase } from "./local-db.mjs";

const nodeDir = path.dirname(process.execPath);
const env = { ...process.env, PATH: `${nodeDir}${path.delimiter}${process.env.PATH || ""}` };
const viteBin = path.resolve("node_modules", "vite", "bin", "vite.js");

const children = [];
let database = null;

// Without DATABASE_URL the app runs against the PostgreSQL server bundled with
// the project, so a laptop with no internet still has a real database.
if (!process.env.DATABASE_URL) {
  const started = await startLocalDatabase();
  database = started.instance;
  env.DATABASE_URL = started.url;
  console.log(`[dev] using local PostgreSQL: DATABASE_URL=${started.url}`);
}

function start(name, args) {
  const child = spawn(process.execPath, args, { env, stdio: "inherit" });
  child.on("exit", (code, signal) => {
    if (signal) return;
    if (code && code !== 0) {
      console.error(`[dev] ${name} exited with code ${code}`);
      shutdown(code);
    }
  });
  children.push(child);
  return child;
}

let stopping = false;
async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.killed) child.kill("SIGTERM");
  }
  if (database) await database.stop().catch(() => {});
  setTimeout(() => process.exit(code), 300);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

start("api", [path.resolve("server", "main.js")]);
start("vite", [viteBin, "--host", "0.0.0.0", "--port", "3000"]);
