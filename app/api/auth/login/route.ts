import {
  buildSessionCookieHeader,
  checkLoginRateLimit,
  clearLoginFailures,
  createAuthSession,
  getLoginClientKey,
  isAuthConfigured,
  recordLoginFailure,
  verifyLoginPassword,
} from "@/app/lib/auth-server";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!isAuthConfigured()) {
    return Response.json(
      { error: "No password configured yet." },
      { status: 400, headers: NO_STORE }
    );
  }

  const clientKey = getLoginClientKey(request);
  const rate = checkLoginRateLimit(clientKey);
  if (!rate.allowed) {
    return Response.json(
      {
        error: `Too many failed attempts. Try again in ${rate.retryAfterSeconds}s.`,
      },
      {
        status: 429,
        headers: {
          ...NO_STORE,
          "Retry-After": String(rate.retryAfterSeconds),
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid request body" },
      { status: 400, headers: NO_STORE }
    );
  }

  const password =
    body &&
    typeof body === "object" &&
    typeof (body as { password?: unknown }).password === "string"
      ? (body as { password: string }).password
      : "";

  if (!password || !verifyLoginPassword(password)) {
    recordLoginFailure(clientKey);
    return Response.json(
      { error: "Incorrect password." },
      { status: 401, headers: NO_STORE }
    );
  }

  clearLoginFailures(clientKey);
  const { cookieValue, expiresAt } = createAuthSession(
    request.headers.get("user-agent")
  );

  return Response.json(
    { ok: true },
    {
      headers: {
        ...NO_STORE,
        "Set-Cookie": buildSessionCookieHeader(cookieValue, expiresAt),
      },
    }
  );
}
