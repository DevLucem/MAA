import { connection } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/app/lib/auth-server";
import {
  readOrSeedServerStore,
  readServerStoreMeta,
} from "@/app/lib/server-store";

export async function GET(request: Request) {
  await connection();
  if (!(await requireAuth(request))) return unauthorizedResponse();
  const url = new URL(request.url);
  const metaOnly = url.searchParams.get("meta") === "1";

  try {
    if (metaOnly) {
      const meta = await readServerStoreMeta();
      return Response.json(
        {
          version: meta.version,
          domainVersions: meta.domainVersions,
          updatedAt: meta.updatedAt,
        },
        {
          headers: {
            "Cache-Control": "no-store",
          },
        }
      );
    }

    const state = await readOrSeedServerStore();

    return Response.json(state, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load workspace state";
    return Response.json(
      { error: message },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }
}
