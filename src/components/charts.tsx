"use client";

import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";

const money = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Revenue vs spend vs net over time (daily trend). */
export function TrendChart({
  data,
}: {
  data: { date: string; admob: number; inapp: number; net: number; spend: number }[];
}) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
          <XAxis dataKey="date" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} width={48} />
          <Tooltip formatter={(v: number) => money(v)} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line type="monotone" dataKey="admob" name="AdMob" stroke="#3b6cff" strokeWidth={2} dot={data.length === 1} />
          <Line type="monotone" dataKey="inapp" name="In-app" stroke="#c98500" strokeWidth={2} dot={data.length === 1} />
          <Line type="monotone" dataKey="spend" name="Spend" stroke="#d93025" strokeWidth={2} dot={data.length === 1} />
          <Line type="monotone" dataKey="net" name="Net" stroke="#0f9d58" strokeWidth={2} dot={data.length === 1} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/**
 * An account name under its bar. None is ever left out: when the names would run
 * into each other, every second one is written on a lower line.
 */
function NameTick({
  x,
  y,
  index,
  payload,
  width,
  visibleTicksCount,
  widest,
}: {
  x?: number;
  y?: number;
  index?: number;
  payload?: { value: string };
  width?: number;
  visibleTicksCount?: number;
  /** Letters in the widest two neighbouring names, shared between them. */
  widest: number;
}) {
  const room = (width ?? 0) / (visibleTicksCount || 1);
  const crowded = widest * 5.3 > room; // about 5px a letter at this size
  return (
    <text x={x} y={y} dy={crowded && (index ?? 0) % 2 ? 28 : 12} textAnchor="middle" fontSize={11} fill="#666">
      {payload?.value}
    </text>
  );
}

/** Net by network (bar). */
export function NetworkBarChart({
  data,
}: {
  data: { name: string; net: number }[];
}) {
  const widest = Math.max(
    0,
    ...data.slice(1).map((d, i) => (d.name.length + data[i].name.length) / 2),
  );
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
          <XAxis dataKey="name" interval={0} height={46} tick={<NameTick widest={widest} />} />
          <YAxis tick={{ fontSize: 11 }} width={48} />
          <Tooltip formatter={(v: number) => money(v)} />
          <Bar dataKey="net" name="Net" fill="#3b6cff" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const MONTH_SERIES = [
  { key: "admob", name: "AdMob", color: "#3b6cff" },
  { key: "inapp", name: "In-app", color: "#c98500" },
  { key: "spend", name: "Spend", color: "#d93025" },
  { key: "net", name: "Net", color: "#0f9d58" },
];

/** Months side by side: one group of bars per month. */
export function MonthCompareChart({
  data,
}: {
  data: { label: string; admob: number; inapp: number; spend: number; net: number }[];
}) {
  return (
    <div className="h-80 w-full">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke="#eee" />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} />
          <YAxis tick={{ fontSize: 11 }} width={56} tickFormatter={(v: number) => v.toLocaleString("en-US")} />
          <Tooltip formatter={(v: number) => money(v)} cursor={{ fill: "#f3f4f6" }} />
          <Legend
            wrapperStyle={{ fontSize: 12 }}
            formatter={(name: string) => <span style={{ color: "#4b5563" }}>{name}</span>}
          />
          {MONTH_SERIES.map((s) => (
            <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} maxBarSize={24} radius={[4, 4, 0, 0]} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
