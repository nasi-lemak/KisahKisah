// End-to-end test harness: each test file gets its own production server on a free port,
// with a fresh database and upload folder, plus local stand-ins for TMDB and S3.
// Needs a production build first (`npm run build`). Run with `npm run test:e2e`.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import http from "node:http";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const FIXTURES = path.join(ROOT, "e2e", "fixtures");
export const fixture = (name) => path.join(FIXTURES, name);
const { chromium } = require("playwright");

export function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

/** Start `next start` with a fresh database. Returns { base, port, dbPath, sql, stop }. */
export async function startServer({ env = {}, port } = {}) {
  port ??= await freePort();
  const dir = mkdtempSync(path.join(os.tmpdir(), "kisah-e2e-"));
  const dbPath = path.join(dir, "kisah.db");
  const nextBin = require.resolve("next/dist/bin/next", { paths: [ROOT] });
  const proc = spawn(process.execPath, [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: "production", DATABASE_PATH: dbPath, UPLOAD_DIR: path.join(dir, "uploads"), NEXT_TELEMETRY_DISABLED: "1", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  proc.stdout.on("data", (d) => (log += d));
  proc.stderr.on("data", (d) => (log += d));
  const base = `http://localhost:${port}`;
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      const r = await fetch(base + "/api/health");
      if (r.status === 200) break;
    } catch {}
    if (proc.exitCode !== null || Date.now() > deadline) throw new Error(`server did not start:\n${log.slice(-2000)}`);
    await new Promise((r) => setTimeout(r, 250));
  }
  await fetch(base + "/"); // creates and seeds the database
  const sql = (q, ...p) => {
    const d = new DatabaseSync(dbPath);
    try { return d.prepare(q)[/^\s*(select|with)/i.test(q) ? "all" : "run"](...p); } finally { d.close(); }
  };
  return {
    base, port, dbPath, sql, log: () => log,
    async stop() {
      proc.kill();
      await new Promise((r) => (proc.exitCode !== null ? r() : proc.once("exit", r)));
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** One browser per test file; pages collect uncaught errors and console errors (404s and blocked images ignored). */
export async function openBrowser() {
  const browser = await chromium.launch();
  const errors = [];
  const page = async (base, opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 1000 }, ...opts });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => m.type() === "error" && !/404|403|ERR_|image\.tmdb|Failed to load resource/.test(m.text()) && errors.push(m.text()));
    p.on("dialog", (d) => d.accept());
    p.base = base;
    p.go = async (u) => { const r = await p.goto(base + u); await p.waitForLoadState("networkidle"); return r; };
    p.login = async (username, password = "kisah123") => {
      await p.go("/login");
      await p.fill("#username", username);
      await p.fill("#password", password);
      await Promise.all([p.waitForURL((url) => !url.pathname.startsWith("/login") || url.pathname.startsWith("/login/verify")), p.press("#password", "Enter")]);
    };
    p.toast = (text) => p.waitForSelector(`.toast-in:has-text("${text}")`, { timeout: 15000 });
    return p;
  };
  return { browser, page, errors, close: () => browser.close() };
}

export const today = () => new Date().toISOString().slice(0, 10);
export const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

/** A tiny TMDB stand-in: search, find by IMDb id, movie details. Accepts api_key=test-key. */
export async function startTmdbMock() {
  const movie = JSON.parse(readFileSync(path.join(ROOT, "tests", "fixtures", "tmdb-movie.json"), "utf8"));
  const wailing = {
    id: 293670, imdb_id: "tt5215952", title: "The Wailing", original_title: "곡성", release_date: "2016-05-12", runtime: 156,
    overview: "A stranger arrives in a little village and soon after a mysterious sickness starts spreading.", poster_path: "/wailing.jpg",
    genres: [{ name: "Horror" }, { name: "Mystery" }, { name: "Thriller" }], origin_country: ["KR"], production_countries: [{ iso_3166_1: "KR" }],
    credits: { cast: [{ name: "Kwak Do-won" }, { name: "Hwang Jung-min" }, { name: "Jun Kunimura" }], crew: [{ job: "Director", name: "Na Hong-jin" }] },
  };
  const movies = { [movie.id]: movie, [wailing.id]: wailing };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const send = (code, o) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (u.searchParams.get("api_key") !== "test-key") return send(401, {});
    if (u.pathname === "/search/multi") {
      const q = (u.searchParams.get("query") || "").toLowerCase();
      return send(200, { results: Object.values(movies).filter((m) => m.title.toLowerCase().includes(q) || m.original_title.includes(q))
        .map((m) => ({ id: m.id, media_type: "movie", title: m.title, original_title: m.original_title, release_date: m.release_date, poster_path: m.poster_path, overview: m.overview, origin_country: m.origin_country })) });
    }
    const fm = u.pathname.match(/^\/find\/(tt\d+)$/);
    if (fm) return send(200, { movie_results: Object.values(movies).filter((m) => m.imdb_id === fm[1]).map((m) => ({ id: m.id })), tv_results: [] });
    const mm = u.pathname.match(/^\/movie\/(\d+)$/);
    if (mm && movies[mm[1]]) return send(200, movies[mm[1]]);
    send(404, {});
  });
  const port = await freePort();
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return { base: `http://127.0.0.1:${port}`, env: { TMDB_API_KEY: "test-key", TMDB_API_BASE: `http://127.0.0.1:${port}` }, close: () => new Promise((r) => server.close(r)) };
}

/** A tiny S3 stand-in: path-style PUT/GET/HEAD, checks the SigV4 header shape and payload hash. */
export async function startS3Mock() {
  const store = new Map();
  const calls = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      calls.push(`${req.method} ${req.url}`);
      const auth = req.headers.authorization || "";
      if (!/^AWS4-HMAC-SHA256 Credential=test-id\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=[a-z0-9;-]+, Signature=[a-f0-9]{64}$/.test(auth)) { res.writeHead(403); return res.end(); }
      if (req.method === "PUT") {
        if (createHash("sha256").update(body).digest("hex") !== req.headers["x-amz-content-sha256"]) { res.writeHead(400); return res.end(); }
        store.set(req.url, body); res.writeHead(200); return res.end();
      }
      const b = store.get(req.url);
      if (!b) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "content-length": b.length }); res.end(req.method === "HEAD" ? undefined : b);
    });
  });
  const port = await freePort();
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return {
    calls, store,
    env: { STORAGE: "s3", S3_BUCKET: "kisah", S3_ENDPOINT: `http://127.0.0.1:${port}`, S3_ACCESS_KEY_ID: "test-id", S3_SECRET_ACCESS_KEY: "test-secret" },
    close: () => new Promise((r) => server.close(r)),
  };
}
