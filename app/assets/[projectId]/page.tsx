import { Suspense } from "react";
import { AssetsProjectView } from "@/app/components/AssetsProjectView";

export default function AssetProjectPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-6 text-sm text-muted sm:px-8 lg:px-12">
          Loading category…
        </div>
      }
    >
      <AssetsProjectView />
    </Suspense>
  );
}
