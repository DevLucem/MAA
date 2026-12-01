import { Suspense } from "react";
import { FinanceDashboard } from "@/app/components/FinanceDashboard";

export default function FinancePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-6 text-sm text-muted sm:px-8 lg:px-12">
          Loading finances…
        </div>
      }
    >
      <FinanceDashboard />
    </Suspense>
  );
}
