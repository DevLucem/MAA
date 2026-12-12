import {
  buildClearSessionCookieHeader,
  deleteAuthSession,
  requireAuth,
} from "@/app/lib/auth-server";

export async function POST(request: Request) {
  const session = await requireAuth(request);
  if (session) {
    deleteAuthSession(session.sessionId);
  }

  return Response.json(
    { ok: true },
    {
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": buildClearSessionCookieHeader(),
      },
    }
  );
}
