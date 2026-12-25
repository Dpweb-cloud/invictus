import { NextRequest } from "next/server";

interface RateLimitEntry {
  count: number;
  resetAt: number;
  violations: number;
  lockedUntil?: number;
}

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_REQUESTS_PER_WINDOW = 5;
const LOCK_DURATION_MS = 60 * 60 * 1000; // 1 hour IP lock after repeated violations
const VIOLATIONS_BEFORE_LOCK = 2;

const ipStore = new Map<string, RateLimitEntry>();

function cleanupExpiredEntries(now: number) {
  if (ipStore.size < 500) return;
  for (const [key, entry] of ipStore.entries()) {
    const lockExpired = !entry.lockedUntil || entry.lockedUntil <= now;
    if (entry.resetAt <= now && lockExpired) {
      ipStore.delete(key);
    }
  }
}

export function getBlockedIpSet(): Set<string> {
  const raw = process.env.BLOCKED_IPS || "";
  return new Set(
    raw
      .split(",")
      .map((ip) => ip.trim())
      .filter(Boolean)
  );
}

export function getClientIp(req: Request | NextRequest): string {
  const headers = req.headers;
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const firstHop = forwarded.split(",")[0]?.trim();
    if (firstHop) return firstHop;
  }

  return "unknown";
}

export function isIpBlocked(ip: string): boolean {
  if (getBlockedIpSet().has(ip)) return true;
  const entry = ipStore.get(ip);
  if (entry?.lockedUntil && entry.lockedUntil > Date.now()) {
    return true;
  }
  return false;
}

export function checkApiRateLimit(ip: string): {
  allowed: boolean;
  status: number;
  retryAfterSeconds: number;
  remaining: number;
  error?: string;
} {
  const now = Date.now();
  cleanupExpiredEntries(now);

  if (getBlockedIpSet().has(ip)) {
    return {
      allowed: false,
      status: 403,
      retryAfterSeconds: 3600,
      remaining: 0,
      error: "Access denied for this IP address.",
    };
  }

  const existing = ipStore.get(ip);

  if (existing?.lockedUntil && existing.lockedUntil > now) {
    const retryAfterSeconds = Math.ceil((existing.lockedUntil - now) / 1000);
    return {
      allowed: false,
      status: 403,
      retryAfterSeconds,
      remaining: 0,
      error: "Too many repeated requests. Your IP is temporarily locked.",
    };
  }

  if (!existing || existing.resetAt <= now) {
    ipStore.set(ip, {
      count: 1,
      resetAt: now + WINDOW_MS,
      violations: existing?.violations || 0,
    });
    return {
      allowed: true,
      status: 200,
      retryAfterSeconds: 0,
      remaining: MAX_REQUESTS_PER_WINDOW - 1,
    };
  }

  if (existing.count >= MAX_REQUESTS_PER_WINDOW) {
    existing.violations += 1;
    if (existing.violations >= VIOLATIONS_BEFORE_LOCK) {
      existing.lockedUntil = now + LOCK_DURATION_MS;
      ipStore.set(ip, existing);
      return {
        allowed: false,
        status: 403,
        retryAfterSeconds: Math.ceil(LOCK_DURATION_MS / 1000),
        remaining: 0,
        error: "Rate limit exceeded repeatedly. IP temporarily blocked for 1 hour.",
      };
    }

    ipStore.set(ip, existing);
    const retryAfterSeconds = Math.ceil((existing.resetAt - now) / 1000);
    return {
      allowed: false,
      status: 429,
      retryAfterSeconds,
      remaining: 0,
      error: "Too many enquiries sent. Please wait before trying again.",
    };
  }

  existing.count += 1;
  ipStore.set(ip, existing);

  return {
    allowed: true,
    status: 200,
    retryAfterSeconds: 0,
    remaining: Math.max(0, MAX_REQUESTS_PER_WINDOW - existing.count),
  };
}

export function lockIpTemporarily(ip: string, durationMs = LOCK_DURATION_MS) {
  const now = Date.now();
  const existing = ipStore.get(ip);
  ipStore.set(ip, {
    count: existing?.count ?? MAX_REQUESTS_PER_WINDOW,
    resetAt: existing?.resetAt ?? now + WINDOW_MS,
    violations: (existing?.violations ?? 0) + VIOLATIONS_BEFORE_LOCK,
    lockedUntil: now + durationMs,
  });
}

export function isSameOriginRequest(req: Request): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (!origin || !host) return true; // Non-browser or same-origin without Origin header
  try {
    const originHost = new URL(origin).host;
    return originHost === host;
  } catch {
    return false;
  }
}

export function isValidEmail(email: string): boolean {
  if (email.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}
