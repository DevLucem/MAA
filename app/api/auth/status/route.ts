import { connection } from "next/server";
import { isAuthConfigured, requireAuth } from "@/app/lib/auth-server";

export async function GET(request: Request) {
  await connection();
  const configured = isAuthConfigured();
  const session = await requireAuth(request);
  return Response.json(
    {
      configured,
      authenticated: Boolean(session),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
