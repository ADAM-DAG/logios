import { cn } from "@/lib/cn";

/** Scrolling page body with the standard width and gutters. */
export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className={cn("mx-auto max-w-[1120px] px-10 pb-24 pt-9 max-sm:px-4 max-sm:pb-32 max-sm:pt-6", className)}>
        {children}
      </div>
    </div>
  );
}

/** Section heading: title, optional count, optional action on the right. */
export function SectionHeader({
  title,
  count,
  action,
  className,
}: {
  title: string;
  count?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-3 flex h-7 items-center gap-2", className)}>
      <h2 className="text-base font-medium">{title}</h2>
      {count !== undefined && <span className="text-sm tabular-nums text-t3">{count}</span>}
      {action && <div className="ml-auto flex items-center gap-1">{action}</div>}
    </div>
  );
}
