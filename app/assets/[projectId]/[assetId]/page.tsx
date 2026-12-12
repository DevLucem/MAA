import { Suspense } from "react";
import { AssetDetailView } from "@/app/components/AssetDetailView";

export default function AssetDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-6 text-sm text-muted sm:px-8 lg:px-12">
          Loading asset…
        </div>
      }
    >
      <AssetDetailView />
    </Suspense>
  );
}
