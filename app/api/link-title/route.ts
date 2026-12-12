import { NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/app/lib/auth-server";

const MAX_HTML_BYTES = 65_536;
const FETCH_TIMEOUT_MS = 4_000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 300;

interface CacheEntry {
  title: string | null;
  expiresAt: number;
}

const titleCache = new Map<string, CacheEntry>();

function isBlockedHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "::" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  // Block IPv4 loopback, private, and link-local ranges
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // Block IPv6 ULA / link-local
  if (
    host.includes(":") &&
    (host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("::ffff:127.") ||
      host.startsWith("::ffff:10.") ||
      host.startsWith("::ffff:192.168."))
  ) {
    return true;
  }

  return false;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function cleanTitle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const decoded = decodeHtmlEntities(raw).replace(/\s+/g, " ").trim();
  if (!decoded) return null;
  return decoded.length > 160 ? `${decoded.slice(0, 159).trimEnd()}…` : decoded;
}

function extractMetaContent(html: string, attrName: string, attrValue: string): string | null {
  const metaTagRe = /<meta\b[^>]*>/gi;
  let match = metaTagRe.exec(html);
  while (match !== null) {
    const tag = match[0];
    const nameMatch = new RegExp(
      `\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
      "i"
    ).exec(tag);
    const matchedVal = (nameMatch?.[1] ?? nameMatch?.[2] ?? nameMatch?.[3] ?? "").toLowerCase();
    if (matchedVal === attrValue) {
      const contentMatch = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
      const val = contentMatch?.[1] ?? contentMatch?.[2] ?? contentMatch?.[3];
      if (val && val.trim()) return val;
    }
    match = metaTagRe.exec(html);
  }
  return null;
}

function extractTitleFromHtml(html: string): string | null {
  const ogTitle = cleanTitle(extractMetaContent(html, "property", "og:title"));
  if (ogTitle) return ogTitle;

  const twitterTitle = cleanTitle(extractMetaContent(html, "name", "twitter:title"));
  if (twitterTitle) return twitterTitle;

  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return cleanTitle(titleMatch?.[1]);
}

function setCachedTitle(url: string, title: string | null) {
  if (titleCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = titleCache.keys().next().value;
    if (firstKey) titleCache.delete(firstKey);
  }
  titleCache.set(url, { title, expiresAt: Date.now() + CACHE_TTL_MS });
}

export async function GET(request: Request) {
  if (!(await requireAuth(request))) return unauthorizedResponse();
  const { searchParams } = new URL(request.url);
  const rawUrl = searchParams.get("url")?.trim() ?? "";

  if (!rawUrl || rawUrl.length > 2048) {
    return NextResponse.json({ title: null }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return NextResponse.json({ title: null }, { status: 400 });
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return NextResponse.json({ title: null }, { status: 400 });
  }

  if (isBlockedHostname(parsed.hostname)) {
    return NextResponse.json({ title: null });
  }

  const cacheKey = parsed.href;
  const cached = titleCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({ title: cached.title });
  }

  try {
    const response = await fetch(parsed.href, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; MAA-LinkPreview/1.0; +https://localhost)",
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
        "Accept-Language": "en-US,en;q=0.8",
      },
    });

    if (!response.ok) {
      setCachedTitle(cacheKey, null);
      return NextResponse.json({ title: null });
    }

    // Check final redirected URL host against SSRF blocklist
    if (response.url) {
      try {
        const finalUrl = new URL(response.url);
        if (
          (finalUrl.protocol !== "http:" && finalUrl.protocol !== "https:") ||
          isBlockedHostname(finalUrl.hostname)
        ) {
          return NextResponse.json({ title: null });
        }
      } catch {
        return NextResponse.json({ title: null });
      }
    }

    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (
      contentType &&
      !contentType.includes("text/html") &&
      !contentType.includes("application/xhtml")
    ) {
      setCachedTitle(cacheKey, null);
      return NextResponse.json({ title: null });
    }

    let html = "";
    if (response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8", { fatal: false });
      let bytesRead = 0;
      try {
        while (bytesRead < MAX_HTML_BYTES) {
          const { done, value } = await reader.read();
          if (done || !value) break;
          bytesRead += value.byteLength;
          html += decoder.decode(value, { stream: true });
          if (/<\/head>/i.test(html)) break;
        }
        html += decoder.decode();
      } finally {
        reader.cancel().catch(() => undefined);
      }
    } else {
      html = (await response.text()).slice(0, MAX_HTML_BYTES);
    }

    const title = extractTitleFromHtml(html);
    setCachedTitle(cacheKey, title);
    return NextResponse.json({ title });
  } catch {
    return NextResponse.json({ title: null });
  }
}
