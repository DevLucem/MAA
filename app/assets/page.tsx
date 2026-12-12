import { Suspense } from "react";
import { AssetsDashboard } from "@/app/components/AssetsDashboard";

export default function AssetsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-6 text-sm text-muted sm:px-8 lg:px-12">
          Loading assets…
        </div>
      }
    >
      <AssetsDashboard />
    </Suspense>
  );
}
