import { connection } from "next/server";
import { readOrSeedServerStore } from "@/app/lib/server-store";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const metaOnly = url.searchParams.get("meta") === "1";

  try {
    const state = await readOrSeedServerStore();
    if (metaOnly) {
      return Response.json(
        {
          version: state.version,
          domainVersions: state.domainVersions,
          updatedAt: state.updatedAt,
        },
        {
          headers: {
            "Cache-Control": "no-store",
          },
        }
      );
    }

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
