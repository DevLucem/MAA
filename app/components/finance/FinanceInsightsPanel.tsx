"use client";

import { useId, useMemo, useState } from "react";
import { Icon } from "../../assets/icons";
import {
  type FinanceTransaction,
  formatMoney,
  localDayKey,
  transactionNet,
} from "../../lib/finance-utils";
import { stripMarkdownLinks } from "../../lib/inline-links";

interface BalancePoint {
  tx: FinanceTransaction;
  dateLabel: string;
  net: number;
  balance: number;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year:
      d.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
  });
}

/** Account balance change chart from first transaction + 2 insight summary cards. */
export function FinanceInsightsPanel({
  transactions,
}: {
  transactions: FinanceTransaction[];
}) {
  const gradientId = useId();

  // Order currencies by transaction count (most active first)
  const currencies = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tx of transactions) {
      counts.set(tx.currency, (counts.get(tx.currency) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([code]) => code);
  }, [transactions]);

  const [selectedCurrency, setSelectedCurrency] = useState<string>("");
  const activeCurrency =
    selectedCurrency && currencies.includes(selectedCurrency)
      ? selectedCurrency
      : (currencies[0] ?? "USD");

  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const insights = useMemo(() => {
    const scoped = transactions
      .filter((tx) => tx.currency === activeCurrency)
      .sort(
        (a, b) =>
          a.occurredAt.localeCompare(b.occurredAt) ||
          a.recordedAt.localeCompare(b.recordedAt)
      );

    if (scoped.length === 0) return null;

    const points: BalancePoint[] = [];
    let running = 0;
    let totalIncome = 0;
    let totalOutflow = 0;
    let peakBalance = -Infinity;
    let lowestBalance = Infinity;
    let largestExpense: { tx: FinanceTransaction; amount: number } | null = null;
    let largestIncome: { tx: FinanceTransaction; amount: number } | null = null;
    const spendByTag = new Map<string, number>();
    const activeDays = new Set<string>();

    for (const tx of scoped) {
      const net = transactionNet(tx);
      running += net;
      if (running > peakBalance) peakBalance = running;
      if (running < lowestBalance) lowestBalance = running;
      activeDays.add(localDayKey(tx.occurredAt));

      if (tx.kind === "income") {
        totalIncome += tx.amount;
        if (tx.fee > 0) totalOutflow += tx.fee;
        if (!largestIncome || tx.amount > largestIncome.amount) {
          largestIncome = { tx, amount: tx.amount };
        }
      } else {
        const spent = tx.amount + tx.fee;
        totalOutflow += spent;
        if (!largestExpense || spent > largestExpense.amount) {
          largestExpense = { tx, amount: spent };
        }
        for (const tag of tx.tags) {
          spendByTag.set(tag, (spendByTag.get(tag) ?? 0) + spent);
        }
      }

      points.push({
        tx,
        dateLabel: formatShortDate(tx.occurredAt),
        net,
        balance: running,
      });
    }

    const firstPoint = points[0];
    const latestPoint = points[points.length - 1];
    const changeFromFirst = latestPoint.balance - firstPoint.balance;
    const savingsRate =
      totalIncome > 0
        ? Math.round(((totalIncome - totalOutflow) / totalIncome) * 100)
        : null;
    const avgNet = running / scoped.length;

    let topTag: { tag: string; amount: number } | null = null;
    for (const [tag, amount] of spendByTag.entries()) {
      if (!topTag || amount > topTag.amount) {
        topTag = { tag, amount };
      }
    }

    return {
      points,
      firstPoint,
      latestPoint,
      changeFromFirst,
      totalIncome,
      totalOutflow,
      netFlow: running,
      savingsRate,
      avgNet,
      peakBalance,
      lowestBalance,
      largestExpense,
      largestIncome,
      topTag,
      activeDaysCount: activeDays.size,
      count: scoped.length,
    };
  }, [activeCurrency, transactions]);

  if (!insights) {
    return (
      <section
        aria-label="Finance insights"
        className="rounded-xl border border-dashed border-border bg-surface p-6 text-center"
      >
        <p className="text-sm font-medium text-foreground">No insights yet</p>
        <p className="mt-1 text-xs text-muted">
          Record transactions in this period to see balance history and summaries.
        </p>
      </section>
    );
  }

  const {
    points,
    firstPoint,
    latestPoint,
    changeFromFirst,
    totalIncome,
    totalOutflow,
    netFlow,
    savingsRate,
    avgNet,
    peakBalance,
    lowestBalance,
    largestExpense,
    largestIncome,
    topTag,
    activeDaysCount,
    count,
  } = insights;

  // Build SVG geometry
  const width = 640;
  const height = 168;
  const padX = 12;
  const padTop = 14;
  const padBottom = 14;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  const minVal = Math.min(0, lowestBalance);
  const maxVal = Math.max(0, peakBalance);
  const range = maxVal - minVal || 1;

  const xForIndex = (idx: number) =>
    points.length === 1
      ? padX + innerW / 2
      : padX + (idx / (points.length - 1)) * innerW;
  const yForValue = (val: number) =>
    padTop + innerH - ((val - minVal) / range) * innerH;

  const coords = points.map((p, i) => ({
    x: xForIndex(i),
    y: yForValue(p.balance),
  }));

  const linePath =
    coords.length === 1
      ? `M ${padX} ${coords[0].y} L ${width - padX} ${coords[0].y}`
      : coords
          .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
          .join(" ");

  const baselineY = yForValue(0);
  const areaPath =
    coords.length === 1
      ? `M ${padX} ${coords[0].y} L ${width - padX} ${coords[0].y} L ${width - padX} ${baselineY} L ${padX} ${baselineY} Z`
      : `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`;

  const isPositiveTrend = latestPoint.balance >= 0;
  const strokeColor = isPositiveTrend ? "var(--success)" : "var(--danger)";
  const activePoint =
    hoveredIndex !== null && points[hoveredIndex] ? points[hoveredIndex] : null;

  const totalVolume = totalIncome + totalOutflow;
  const incomePct =
    totalVolume > 0 ? Math.round((totalIncome / totalVolume) * 100) : 0;

  return (
    <section aria-label="Finance insights" className="space-y-4">
      {currencies.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted">Currency:</span>
          {currencies.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => {
                setSelectedCurrency(code);
                setHoveredIndex(null);
              }}
              className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                activeCurrency === code
                  ? "bg-primary/15 text-primary"
                  : "bg-secondary text-muted hover:text-foreground"
              }`}
            >
              {code}
            </button>
          ))}
        </div>
      )}

      {/* Account change from first transaction */}
      <div className="rounded-xl border border-border bg-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Icon name="chart" className="size-4 text-primary" />
              Account change from first transaction
            </h3>
            <p className="mt-0.5 text-xs text-muted">
              {firstPoint.dateLabel} → {latestPoint.dateLabel} · {count}{" "}
              {count === 1 ? "entry" : "entries"}
            </p>
          </div>

          <div className="text-end">
            {activePoint ? (
              <div>
                <p
                  className={`text-sm font-semibold tabular-nums ${
                    activePoint.balance > 0
                      ? "text-success"
                      : activePoint.balance < 0
                        ? "text-danger"
                        : "text-foreground"
                  }`}
                >
                  {formatMoney(activePoint.balance, activeCurrency)}
                </p>
                <p className="text-[11px] text-muted">
                  {activePoint.dateLabel} ·{" "}
                  {stripMarkdownLinks(activePoint.tx.name) || "Untitled"} (
                  <span
                    className={
                      activePoint.net >= 0 ? "text-success" : "text-danger"
                    }
                  >
                    {formatMoney(activePoint.net, activeCurrency, {
                      signed: true,
                    })}
                  </span>
                  )
                </p>
              </div>
            ) : (
              <div>
                <p
                  className={`text-lg font-bold tabular-nums ${
                    changeFromFirst > 0
                      ? "text-success"
                      : changeFromFirst < 0
                        ? "text-danger"
                        : "text-foreground"
                  }`}
                >
                  {formatMoney(changeFromFirst, activeCurrency, {
                    signed: true,
                  })}
                </p>
                <p className="text-[11px] text-muted">
                  Started at{" "}
                  <span
                    className={
                      firstPoint.balance > 0
                        ? "text-success"
                        : firstPoint.balance < 0
                          ? "text-danger"
                          : undefined
                    }
                  >
                    {formatMoney(firstPoint.balance, activeCurrency)}
                  </span>
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="mt-3">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`Account balance progression from ${firstPoint.dateLabel} to ${latestPoint.dateLabel}`}
            onMouseLeave={() => setHoveredIndex(null)}
            className="h-44 w-full overflow-visible"
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
                <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Zero baseline */}
            {minVal < 0 && maxVal > 0 && (
              <line
                x1={padX}
                x2={width - padX}
                y1={baselineY}
                y2={baselineY}
                stroke="var(--border)"
                strokeDasharray="4 4"
                strokeWidth="1"
              />
            )}

            {/* Area & line */}
            <path d={areaPath} fill={`url(#${gradientId})`} />
            <path
              d={linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Interactive data points */}
            {coords.map((c, idx) => {
              const isHovered = hoveredIndex === idx;
              const showDot =
                isHovered ||
                idx === 0 ||
                idx === coords.length - 1 ||
                coords.length <= 24;
              return (
                <g key={points[idx].tx.id}>
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={isHovered ? 4.5 : showDot ? 2.75 : 0}
                    fill={isHovered ? strokeColor : "var(--canvas)"}
                    stroke={strokeColor}
                    strokeWidth="2"
                  />
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={12}
                    fill="transparent"
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIndex(idx)}
                  />
                </g>
              );
            })}
          </svg>

          <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums text-muted">
            <span>
              Low:{" "}
              <span
                className={
                  lowestBalance > 0
                    ? "text-success"
                    : lowestBalance < 0
                      ? "text-danger"
                      : undefined
                }
              >
                {formatMoney(lowestBalance, activeCurrency)}
              </span>
            </span>
            <span>
              Peak:{" "}
              <span
                className={
                  peakBalance > 0
                    ? "text-success"
                    : peakBalance < 0
                      ? "text-danger"
                      : undefined
                }
              >
                {formatMoney(peakBalance, activeCurrency)}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* 2 Insight Summary Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Card 1: Cash Flow & Retention */}
        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold tracking-wide uppercase text-muted">
              Cash flow summary
            </h3>
            {savingsRate !== null && (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                  savingsRate >= 0
                    ? "bg-success/15 text-success"
                    : "bg-danger/15 text-danger"
                }`}
              >
                {savingsRate >= 0 ? `${savingsRate}% saved` : `${Math.abs(savingsRate)}% over`}
              </span>
            )}
          </div>

          <p
            className={`mt-2 text-xl font-bold tabular-nums ${
              netFlow > 0
                ? "text-success"
                : netFlow < 0
                  ? "text-danger"
                  : "text-foreground"
            }`}
          >
            {formatMoney(netFlow, activeCurrency, { signed: true })}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            Avg{" "}
            <span
              className={
                avgNet > 0
                  ? "text-success"
                  : avgNet < 0
                    ? "text-danger"
                    : undefined
              }
            >
              {formatMoney(avgNet, activeCurrency)}
            </span>{" "}
            per transaction across {activeDaysCount}{" "}
            {activeDaysCount === 1 ? "active day" : "active days"}
          </p>

          {/* Income vs Outflow ratio bar */}
          <div className="mt-3">
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-secondary">
              {totalVolume > 0 && (
                <>
                  <div
                    style={{ width: `${incomePct}%` }}
                    className="bg-success transition-all"
                  />
                  <div
                    style={{ width: `${100 - incomePct}%` }}
                    className="bg-danger/80 transition-all"
                  />
                </>
              )}
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-muted">
              <span>In: {formatMoney(totalIncome, activeCurrency)}</span>
              <span>Out: {formatMoney(totalOutflow, activeCurrency)}</span>
            </div>
          </div>
        </div>

        {/* Card 2: Top Activity & Highlights */}
        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold tracking-wide uppercase text-muted">
              Activity highlights
            </h3>
            {topTag && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                Top #{topTag.tag}
              </span>
            )}
          </div>

          <dl className="mt-3 space-y-2.5 text-xs">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0 text-muted">Largest expense</dt>
              <dd className="min-w-0 truncate text-end font-medium text-foreground">
                {largestExpense ? (
                  <>
                    <span className="text-muted">
                      {stripMarkdownLinks(largestExpense.tx.name) || "Untitled"}{" "}
                      ·{" "}
                    </span>
                    <span className="tabular-nums text-danger">
                      {formatMoney(largestExpense.amount, activeCurrency)}
                    </span>
                  </>
                ) : (
                  <span className="text-muted">None</span>
                )}
              </dd>
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0 text-muted">Largest income</dt>
              <dd className="min-w-0 truncate text-end font-medium text-foreground">
                {largestIncome ? (
                  <>
                    <span className="text-muted">
                      {stripMarkdownLinks(largestIncome.tx.name) || "Untitled"}{" "}
                      ·{" "}
                    </span>
                    <span className="tabular-nums text-success">
                      {formatMoney(largestIncome.amount, activeCurrency)}
                    </span>
                  </>
                ) : (
                  <span className="text-muted">None</span>
                )}
              </dd>
            </div>

            <div className="flex items-baseline justify-between gap-3 border-t border-border/70 pt-2">
              <dt className="shrink-0 text-muted">
                {topTag ? "Top spend tag" : "Balance range"}
              </dt>
              <dd className="min-w-0 truncate text-end font-medium tabular-nums text-foreground">
                {topTag ? (
                  `#${topTag.tag} · ${formatMoney(topTag.amount, activeCurrency)}`
                ) : (
                  <>
                    <span
                      className={
                        lowestBalance > 0
                          ? "text-success"
                          : lowestBalance < 0
                            ? "text-danger"
                            : undefined
                      }
                    >
                      {formatMoney(lowestBalance, activeCurrency)}
                    </span>{" "}
                    to{" "}
                    <span
                      className={
                        peakBalance > 0
                          ? "text-success"
                          : peakBalance < 0
                            ? "text-danger"
                            : undefined
                      }
                    >
                      {formatMoney(peakBalance, activeCurrency)}
                    </span>
                  </>
                )}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}
