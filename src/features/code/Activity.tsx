import { useMemo, useState } from "react";
import { tokens } from "@/lib/format";
import { useStore } from "@/lib/store";
import { Card, CardHeader, Segmented, Ticker } from "@/ui";
import { SourceNote } from "@/features/home/sources";
import { BarChart, Legend, providerSeries, type BarDatum, type Series } from "@/features/charts";

type Range = "7" | "14";
const RANGES = [
  { value: "7" as const, label: "7 days" },
  { value: "14" as const, label: "14 days" },
];
const STARTED: Series[] = [{ key: "started", name: "Started", color: "rgb(255 255 255 / 0.88)" }];
const count = (n: number) => Math.round(n).toLocaleString("en-US");

/** Tokens per provider and threads started per day, sharing one range toggle. */
export function Activity() {
  const usage = useStore((s) => s.usage);
  const subscriptions = useStore((s) => s.subscriptions);
  const [range, setRange] = useState<Range>("14");
  const [focus, setFocus] = useState<string | null>(null);

  const series = useMemo(
    () => providerSeries(usage.flatMap((d) => Object.keys(d.tokens).filter((k) => d.tokens[k] > 0)), subscriptions),
    [usage, subscriptions],
  );
  const days = useMemo(() => [...usage].sort((a, b) => a.date - b.date).slice(-Number(range)), [usage, range]);
  const tokenData: BarDatum[] = days.map((d) => ({ date: d.date, values: d.tokens }));
  const startedData: BarDatum[] = days.map((d) => ({ date: d.date, values: { started: d.threadsStarted } }));
  const tokenTotal = days.reduce((a, d) => a + Object.values(d.tokens).reduce((x, y) => x + y, 0), 0);
  const startedTotal = days.reduce((a, d) => a + d.threadsStarted, 0);
  const n = Math.max(1, days.length);

  return (
    <Card id="code-activity" role="region" aria-label="Activity" className="scroll-mt-6 @container">
      <CardHeader
        title="Activity"
        action={<Segmented size="sm" items={RANGES} value={range} onChange={setRange} />}
        className="-mr-1 mb-5"
      />
      <SourceNote id="t3" className="-mt-2 mb-5" />
      <div className="grid grid-cols-1 gap-10 @min-[640px]:grid-cols-2 @min-[640px]:gap-12">
        <div className="min-w-0">
          <ChartHead
            title="Tokens"
            figure={<Ticker value={tokenTotal} format={tokens} />}
            rate={`${tokens(tokenTotal / n)} a day`}
            aside={<Legend series={series} focus={focus} onFocus={setFocus} className="justify-end" />}
          />
          <BarChart
            data={tokenData}
            series={series}
            format={tokens}
            focus={focus}
            label={`Tokens per day, last ${range} days, ${tokens(tokenTotal)} in total`}
          />
        </div>
        <div className="min-w-0">
          <ChartHead
            title="Threads started"
            figure={<Ticker value={startedTotal} format={count} />}
            rate={`${count(startedTotal / n)} a day`}
          />
          <BarChart
            data={startedData}
            series={STARTED}
            format={count}
            label={`Threads started per day, last ${range} days, ${startedTotal} in total`}
          />
        </div>
      </div>
    </Card>
  );
}

function ChartHead({
  title,
  figure,
  rate,
  aside,
}: {
  title: string;
  figure: React.ReactNode;
  rate: string;
  aside?: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div className="min-w-0">
        <div className="text-sm text-t2">{title}</div>
        <div className="mt-1 flex items-baseline gap-2 whitespace-nowrap">
          <span className="text-2xl font-medium tracking-tight">{figure}</span>
          <span className="text-sm tabular-nums text-t3">{rate}</span>
        </div>
      </div>
      {aside && <div className="mb-1 min-w-0">{aside}</div>}
    </div>
  );
}
