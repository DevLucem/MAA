import {
  buildSessionCookieHeader,
  createAuthSession,
  isAuthConfigured,
  setStoredPassword,
} from "@/app/lib/auth-server";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (isAuthConfigured()) {
    return Response.json(
      { error: "Password is already configured. Please sign in." },
      { status: 409, headers: NO_STORE }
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

  if (password.length < 4) {
    return Response.json(
      { error: "Password must be at least 4 characters." },
      { status: 400, headers: NO_STORE }
    );
  }

  setStoredPassword(password);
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
