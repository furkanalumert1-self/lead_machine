import { Skeleton } from "@/components/ui";

/** Shown instantly on navigation (prefetched with the route) while the page's data streams in. */
export default function Loading() {
  return (
    <div className="anim-fade space-y-6" aria-busy="true" aria-label="Yükleniyor">
      <div className="space-y-2"><Skeleton className="h-7 w-64" /><Skeleton className="h-4 w-96 max-w-full" /></div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-[16px]" />)}</div>
      <Skeleton className="h-72 rounded-[16px]" />
      <div className="space-y-2">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-10" />)}</div>
    </div>
  );
}
