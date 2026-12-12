import crypto from "node:crypto";
import path from "node:path";
import { cookies } from "next/headers";
import { getSqliteDb } from "./sqlite-store";

const SQLITE_FILE = path.join(process.cwd(), "data", "store.sqlite");

export const SESSION_COOKIE_NAME = "maa_session";
export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const LAST_SEEN_THROTTLE_MS = 5 * 60 * 1000;

interface AuthConfigRow {
  password_hash: string | null;
  signing_secret: string;
  updated_at: string;
}

export interface AuthSessionSummary {
  id: string;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string;
  current: boolean;
}

function getDb() {
  return getSqliteDb(SQLITE_FILE);
}

function ensureAuthConfig(): AuthConfigRow {
  const db = getDb();
  const existing = db
    .prepare(
      `SELECT password_hash, signing_secret, updated_at
       FROM auth_config
       WHERE id = 1`
    )
    .get() as AuthConfigRow | undefined;

  if (existing && existing.signing_secret) {
    return existing;
  }

  const secret =
    process.env.MAA_AUTH_SECRET?.trim() || crypto.randomBytes(32).toString("hex");
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO auth_config (id, password_hash, signing_secret, updated_at)
     VALUES (1, NULL, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       signing_secret = COALESCE(NULLIF(auth_config.signing_secret, ''), excluded.signing_secret)`
  ).run(secret, nowIso);

  return db
    .prepare(
      `SELECT password_hash, signing_secret, updated_at
       FROM auth_config
       WHERE id = 1`
    )
    .get() as unknown as AuthConfigRow;
}

function getSigningSecret(): string {
  const envSecret = process.env.MAA_AUTH_SECRET?.trim();
  if (envSecret) return envSecret;
  return ensureAuthConfig().signing_secret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasswordHash(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function isAuthConfigured(): boolean {
  const cfg = ensureAuthConfig();
  return Boolean(cfg.password_hash || process.env.MAA_AUTH_PASSWORD?.trim());
}

export function setStoredPassword(password: string): void {
  const db = getDb();
  ensureAuthConfig();
  const hash = hashPassword(password);
  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE auth_config SET password_hash = ?, updated_at = ? WHERE id = 1`
  ).run(hash, nowIso);
}

export function verifyLoginPassword(password: string): boolean {
  const cfg = ensureAuthConfig();
  if (cfg.password_hash) {
    return verifyPasswordHash(password, cfg.password_hash);
  }
  const envPass = process.env.MAA_AUTH_PASSWORD?.trim();
  if (!envPass) return false;
  const a = Buffer.from(password, "utf8");
  const b = Buffer.from(envPass, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function signSessionId(sessionId: string): string {
  const secret = getSigningSecret();
  return crypto.createHmac("sha256", secret).update(sessionId).digest("hex");
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function pruneExpiredSessions(): void {
  const db = getDb();
  db.prepare(`DELETE FROM auth_sessions WHERE expires_at <= ?`).run(
    new Date().toISOString()
  );
}

export function createAuthSession(userAgent?: string | null): {
  sessionId: string;
  cookieValue: string;
  expiresAt: Date;
} {
  const db = getDb();
  pruneExpiredSessions();
  const sessionId = crypto.randomUUID();
  const sig = signSessionId(sessionId);
  const cookieValue = `${sessionId}.${sig}`;
  const tokenHash = hashToken(cookieValue);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresAt = new Date(now + SESSION_TTL_MS);

  db.prepare(
    `INSERT INTO auth_sessions (id, token_hash, user_agent, created_at, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    sessionId,
    tokenHash,
    userAgent ? userAgent.slice(0, 240) : null,
    nowIso,
    expiresAt.toISOString(),
    nowIso
  );

  return { sessionId, cookieValue, expiresAt };
}

export function verifySessionCookieValue(
  cookieValue: string | undefined | null
): { sessionId: string } | null {
  if (!cookieValue || typeof cookieValue !== "string") return null;
  const dotIdx = cookieValue.indexOf(".");
  if (dotIdx <= 0) return null;
  const sessionId = cookieValue.slice(0, dotIdx);
  const sig = cookieValue.slice(dotIdx + 1);
  if (!sessionId || !sig) return null;

  const expectedSig = signSessionId(sessionId);
  try {
    const a = Buffer.from(sig, "hex");
    const b = Buffer.from(expectedSig, "hex");
    if (a.length === 0 || a.length !== b.length) return null;
    if (!crypto.timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }

  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, token_hash, expires_at, last_seen_at
       FROM auth_sessions
       WHERE id = ?`
    )
    .get(sessionId) as
    | {
        id: string;
        token_hash: string;
        expires_at: string;
        last_seen_at: string;
      }
    | undefined;

  if (!row) return null;
  const now = Date.now();
  if (Date.parse(row.expires_at) <= now) {
    db.prepare(`DELETE FROM auth_sessions WHERE id = ?`).run(sessionId);
    return null;
  }

  const incomingHash = hashToken(cookieValue);
  try {
    const a = Buffer.from(incomingHash, "hex");
    const b = Buffer.from(row.token_hash, "hex");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }

  if (now - Date.parse(row.last_seen_at) > LAST_SEEN_THROTTLE_MS) {
    db.prepare(`UPDATE auth_sessions SET last_seen_at = ? WHERE id = ?`).run(
      new Date(now).toISOString(),
      sessionId
    );
  }

  return { sessionId };
}

export function parseCookieValueFromHeader(
  cookieHeader: string | null,
  name: string
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

export async function requireAuth(
  request?: Request
): Promise<{ sessionId: string } | null> {
  if (request) {
    const raw = parseCookieValueFromHeader(
      request.headers.get("cookie"),
      SESSION_COOKIE_NAME
    );
    return verifySessionCookieValue(raw);
  }
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionCookieValue(raw);
}

export function unauthorizedResponse(): Response {
  return Response.json(
    { error: "Unauthorized" },
    { status: 401, headers: { "Cache-Control": "no-store" } }
  );
}

export function deleteAuthSession(sessionId: string): void {
  const db = getDb();
  db.prepare(`DELETE FROM auth_sessions WHERE id = ?`).run(sessionId);
}

export function deleteAllOtherSessions(keepSessionId: string): number {
  const db = getDb();
  const result = db
    .prepare(`DELETE FROM auth_sessions WHERE id != ?`)
    .run(keepSessionId);
  return Number(result.changes ?? 0);
}

export function listAuthSessions(currentSessionId: string): AuthSessionSummary[] {
  const db = getDb();
  pruneExpiredSessions();
  const rows = db
    .prepare(
      `SELECT id, user_agent, created_at, expires_at, last_seen_at
       FROM auth_sessions
       ORDER BY last_seen_at DESC`
    )
    .all() as Array<{
    id: string;
    user_agent: string | null;
    created_at: string;
    expires_at: string;
    last_seen_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    userAgent: r.user_agent,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    lastSeenAt: r.last_seen_at,
    current: r.id === currentSessionId,
  }));
}

export function buildSessionCookieHeader(
  cookieValue: string,
  expiresAt: Date
): string {
  const isProd = process.env.NODE_ENV === "production";
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(cookieValue)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Expires=${expiresAt.toUTCString()}`,
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isProd) parts.push("Secure");
  return parts.join("; ");
}

export function buildClearSessionCookieHeader(): string {
  const isProd = process.env.NODE_ENV === "production";
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "Max-Age=0",
  ];
  if (isProd) parts.push("Secure");
  return parts.join("; ");
}

/* ---------- Login Rate Limiter ---------- */

interface RateLimitState {
  failures: number;
  blockedUntil: number;
}

const loginFailures = new Map<string, RateLimitState>();

export function getLoginClientKey(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "local";
}

export function checkLoginRateLimit(key: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const entry = loginFailures.get(key);
  if (!entry) return { allowed: true, retryAfterSeconds: 0 };
  const now = Date.now();
  if (entry.blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((entry.blockedUntil - now) / 1000),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordLoginFailure(key: string): void {
  const entry = loginFailures.get(key) ?? { failures: 0, blockedUntil: 0 };
  const failures = entry.failures + 1;
  let blockedUntil = 0;
  if (failures >= 5) {
    const backoffSeconds = Math.min(60, 5 * 2 ** (failures - 5));
    blockedUntil = Date.now() + backoffSeconds * 1000;
  }
  loginFailures.set(key, { failures, blockedUntil });
}

export function clearLoginFailures(key: string): void {
  loginFailures.delete(key);
}
