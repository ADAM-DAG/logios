import { cn } from "@/lib/cn";

/**
 * A quiet grey panel on the black page. Use it to group content that belongs
 * together (a list, a chart, a machine) so the page reads as a few clear
 * blocks. Never nest cards, and never put a single number in one.
 */
export function Card({
  children,
  className,
  flush,
  ...rest
}: React.HTMLAttributes<HTMLDivElement> & {
  /** No padding: for lists whose rows run edge to edge. */
  flush?: boolean;
}) {
  return (
    <div className={cn("rounded-xl border border-line bg-card", !flush && "p-5", className)} {...rest}>
      {children}
    </div>
  );
}

/** Title row inside a card: title, optional count, optional action on the right. */
export function CardHeader({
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
    <div className={cn("flex h-6 items-center gap-2", className)}>
      <h2 className="text-base font-medium">{title}</h2>
      {count !== undefined && <span className="text-sm tabular-nums text-t3">{count}</span>}
      {action && <div className="ml-auto flex items-center gap-1">{action}</div>}
    </div>
  );
}
