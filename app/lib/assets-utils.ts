import { createId } from "./docs-utils";
import {
  DEFAULT_CURRENCY,
  formatMoney,
  roundToCurrencyPrecision,
} from "./finance-utils";
import { sanitizeIconValue } from "./icon-utils";

export const ASSETS_STORAGE_KEY = "maa-assets-v1";

export interface AssetProject {
  id: string;
  name: string;
  icon?: string;
  description?: string;
  cover?: string;
  parentId?: string;
  createdAt: string;
  trashedAt?: string;
}

export type AssetGrowthPeriod =
  | "year"
  | "semi"
  | "quarter"
  | "month"
  | "custom";

export const ASSET_GROWTH_PERIODS: readonly {
  id: AssetGrowthPeriod;
  label: string;
  shortLabel: string;
}[] = [
  { id: "year", label: "Per year", shortLabel: "yr" },
  { id: "semi", label: "Semi-annual (6 mo)", shortLabel: "6mo" },
  { id: "quarter", label: "Quarterly (3 mo)", shortLabel: "qtr" },
  { id: "month", label: "Per month", shortLabel: "mo" },
  { id: "custom", label: "Custom (days)", shortLabel: "custom" },
];

export interface AssetAcquisition {
  id: string;
  /** Date of acquisition (YYYY-MM-DD or ISO 8601). */
  date: string;
  /** Number of units acquired (positive) or reduced (negative) on this date. */
  units: number;
  /** Optional unit purchase price for this batch (defaults to asset.value). */
  price?: number;
  note?: string;
}

export type AssetDataRecord = Record<string, unknown>;

export interface AssetItem {
  id: string;
  projectId: string;
  name: string;
  description: string;
  /** Default price for each unit. */
  value: number;
  /** Growth rate percentage per period (positive = growth, negative = depreciation). */
  growthRate?: number;
  /** Compounding period for `growthRate` (defaults to "year"). */
  growthPeriod?: AssetGrowthPeriod;
  /** Period length in days when `growthPeriod === "custom"`. */
  growthCustomDays?: number;
  currency: string;
  /** Flexible key-value metadata (e.g. mileage: number, map: { lat, long }). */
  data: AssetDataRecord;
  /** Array of { id, date, units, price?, note? } acquisition records. */
  acquisitions: AssetAcquisition[];
  createdAt: string;
  updatedAt: string;
}

export interface AssetInput {
  projectId: string;
  name: string;
  description?: string;
  value: number;
  growthRate?: number;
  growthPeriod?: AssetGrowthPeriod;
  growthCustomDays?: number;
  currency?: string;
  data?: AssetDataRecord;
  /** Initial units for the first acquisition record when creating an asset. */
  initialUnits?: number;
  /** Initial acquisition date (defaults to today YYYY-MM-DD). */
  initialDate?: string;
  acquisitions?: AssetAcquisition[];
}

export function todayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function projectDisplayName(
  project?: Pick<AssetProject, "name"> | null
): string {
  const trimmed = project?.name?.trim();
  return trimmed || "Untitled category";
}

export function assetDisplayName(
  asset?: Pick<AssetItem, "name"> | null
): string {
  const trimmed = asset?.name?.trim();
  return trimmed || "Untitled asset";
}

export function normalizeAssetDate(raw: unknown, fallback = todayDateKey()): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return trimmed.slice(0, 10);
}

export function normalizeAssetAcquisition(raw: unknown): AssetAcquisition | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const units =
    typeof obj.units === "number" && Number.isFinite(obj.units)
      ? obj.units
      : Number(obj.units);
  if (!Number.isFinite(units)) return null;
  const id =
    typeof obj.id === "string" && obj.id.trim().length > 0
      ? obj.id.trim()
      : createId();
  const date = normalizeAssetDate(obj.date);
  const rawPrice =
    typeof obj.price === "number" && Number.isFinite(obj.price)
      ? obj.price
      : typeof obj.price === "string" && obj.price.trim() !== ""
        ? Number(obj.price)
        : undefined;
  const price =
    rawPrice !== undefined && Number.isFinite(rawPrice) && rawPrice >= 0
      ? rawPrice
      : undefined;
  const note =
    typeof obj.note === "string" && obj.note.trim().length > 0
      ? obj.note.trim()
      : undefined;
  return {
    id,
    date,
    units,
    ...(price !== undefined ? { price } : {}),
    ...(note ? { note } : {}),
  };
}

export function normalizeAssetData(raw: unknown): AssetDataRecord {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: AssetDataRecord = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim();
    if (!key) continue;
    if (v !== undefined) {
      result[key] = v;
    }
  }
  return result;
}

export function normalizeAssetProject(raw: unknown): AssetProject | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== "string" || !obj.id.trim()) return null;
  const now = new Date().toISOString();
  const icon = sanitizeIconValue(obj.icon);
  const description =
    typeof obj.description === "string" && obj.description.trim().length > 0
      ? obj.description
      : undefined;
  const cover =
    typeof obj.cover === "string" && obj.cover.trim().length > 0
      ? obj.cover.trim()
      : undefined;
  const parentId =
    typeof obj.parentId === "string" && obj.parentId.trim().length > 0
      ? obj.parentId.trim()
      : undefined;
  const trashedAt =
    typeof obj.trashedAt === "string" && obj.trashedAt.trim().length > 0
      ? obj.trashedAt
      : undefined;

  return {
    id: obj.id.trim(),
    name: typeof obj.name === "string" ? obj.name : "",
    ...(icon ? { icon } : {}),
    ...(description ? { description } : {}),
    ...(cover ? { cover } : {}),
    ...(parentId && parentId !== obj.id.trim() ? { parentId } : {}),
    createdAt:
      typeof obj.createdAt === "string" && obj.createdAt.trim()
        ? obj.createdAt
        : now,
    ...(trashedAt ? { trashedAt } : {}),
  };
}

export function normalizeAssetItem(raw: unknown): AssetItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== "string" || !obj.id.trim()) return null;
  if (typeof obj.projectId !== "string" || !obj.projectId.trim()) return null;

  const now = new Date().toISOString();
  const valueNum =
    typeof obj.value === "number" && Number.isFinite(obj.value)
      ? obj.value
      : Number(obj.value);
  const value = Number.isFinite(valueNum) && valueNum >= 0 ? valueNum : 0;
  const currency =
    typeof obj.currency === "string" && obj.currency.trim()
      ? obj.currency.trim().toUpperCase()
      : DEFAULT_CURRENCY;

  const rawAcq = Array.isArray(obj.acquisitions) ? obj.acquisitions : [];
  const acquisitions = rawAcq
    .map(normalizeAssetAcquisition)
    .filter((item): item is AssetAcquisition => item !== null);

  const rawGrowth =
    typeof obj.growthRate === "number" && Number.isFinite(obj.growthRate)
      ? obj.growthRate
      : typeof obj.growthRate === "string" && obj.growthRate.trim() !== ""
        ? Number(obj.growthRate)
        : undefined;
  const growthRate =
    rawGrowth !== undefined && Number.isFinite(rawGrowth) && rawGrowth !== 0
      ? rawGrowth
      : undefined;
  const growthPeriod: AssetGrowthPeriod | undefined =
    obj.growthPeriod === "year" ||
    obj.growthPeriod === "semi" ||
    obj.growthPeriod === "quarter" ||
    obj.growthPeriod === "month" ||
    obj.growthPeriod === "custom"
      ? obj.growthPeriod
      : undefined;
  const rawCustomDays =
    typeof obj.growthCustomDays === "number" &&
    Number.isFinite(obj.growthCustomDays)
      ? obj.growthCustomDays
      : typeof obj.growthCustomDays === "string" &&
          obj.growthCustomDays.trim() !== ""
        ? Number(obj.growthCustomDays)
        : undefined;
  const growthCustomDays =
    growthPeriod === "custom" &&
    rawCustomDays !== undefined &&
    Number.isFinite(rawCustomDays) &&
    rawCustomDays >= 1
      ? Math.round(rawCustomDays)
      : undefined;

  return {
    id: obj.id.trim(),
    projectId: obj.projectId.trim(),
    name: typeof obj.name === "string" ? obj.name : "",
    description: typeof obj.description === "string" ? obj.description : "",
    value,
    ...(growthRate !== undefined ? { growthRate } : {}),
    ...(growthPeriod ? { growthPeriod } : {}),
    ...(growthCustomDays !== undefined ? { growthCustomDays } : {}),
    currency,
    data: normalizeAssetData(obj.data),
    acquisitions,
    createdAt:
      typeof obj.createdAt === "string" && obj.createdAt.trim()
        ? obj.createdAt
        : now,
    updatedAt:
      typeof obj.updatedAt === "string" && obj.updatedAt.trim()
        ? obj.updatedAt
        : now,
  };
}

export function repairAssetProjectHierarchy(
  projects: AssetProject[]
): AssetProject[] {
  const byId = new Map(projects.map((p) => [p.id, p]));
  return projects.map((project) => {
    let parentId = project.parentId;
    if (!parentId || !byId.has(parentId) || parentId === project.id) {
      parentId = undefined;
    } else {
      const seen = new Set<string>([project.id]);
      let cur: string | undefined = parentId;
      while (cur) {
        if (seen.has(cur)) {
          parentId = undefined;
          break;
        }
        seen.add(cur);
        cur = byId.get(cur)?.parentId;
      }
    }
    if (parentId === project.parentId) return project;
    const copy = { ...project };
    if (parentId) copy.parentId = parentId;
    else delete copy.parentId;
    return copy;
  });
}

export function buildAssetProjectTree(projects: AssetProject[]): {
  roots: AssetProject[];
  childrenByParent: Map<string, AssetProject[]>;
  byId: Map<string, AssetProject>;
} {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const roots: AssetProject[] = [];
  const childrenByParent = new Map<string, AssetProject[]>();

  for (const project of projects) {
    const parentId = project.parentId;
    if (parentId && byId.has(parentId) && parentId !== project.id) {
      const list = childrenByParent.get(parentId) ?? [];
      list.push(project);
      childrenByParent.set(parentId, list);
    } else {
      roots.push(project);
    }
  }

  return { roots, childrenByParent, byId };
}

export function collectAssetProjectSubtree(
  projects: AssetProject[],
  rootId: string
): Set<string> {
  const { childrenByParent } = buildAssetProjectTree(projects);
  const result = new Set<string>();
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (result.has(id)) continue;
    result.add(id);
    const children = childrenByParent.get(id) ?? [];
    for (const child of children) {
      stack.push(child.id);
    }
  }
  return result;
}

export function getAssetProjectAncestors(
  projects: AssetProject[],
  projectId: string
): AssetProject[] {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const chain: AssetProject[] = [];
  const seen = new Set<string>();
  let cur = byId.get(projectId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.push(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  chain.reverse();
  return chain;
}

export function assetTotalUnits(asset: Pick<AssetItem, "acquisitions">): number {
  return asset.acquisitions.reduce((sum, entry) => sum + entry.units, 0);
}

export function getGrowthPeriodDays(
  period?: AssetGrowthPeriod,
  customDays?: number
): number {
  switch (period) {
    case "month":
      return 365.25 / 12;
    case "quarter":
      return 365.25 / 4;
    case "semi":
      return 365.25 / 2;
    case "custom":
      return typeof customDays === "number" &&
        Number.isFinite(customDays) &&
        customDays >= 1
        ? customDays
        : 365;
    case "year":
    default:
      return 365.25;
  }
}

export function formatGrowthPeriodShort(
  period?: AssetGrowthPeriod,
  customDays?: number
): string {
  if (period === "custom") {
    const days = getGrowthPeriodDays("custom", customDays);
    return `${days}d`;
  }
  const found = ASSET_GROWTH_PERIODS.find((p) => p.id === (period ?? "year"));
  return found?.shortLabel ?? "yr";
}

function parsePlainDateUtcMs(dateStr: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (m) {
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  const parsed = Date.parse(dateStr);
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

export function assetLotGrowthMultiplier(
  lotDate: string,
  asset: Pick<AssetItem, "growthRate" | "growthPeriod" | "growthCustomDays">,
  asOfDate = todayDateKey()
): number {
  const rate =
    typeof asset.growthRate === "number" && Number.isFinite(asset.growthRate)
      ? asset.growthRate
      : 0;
  if (rate === 0) return 1;
  const elapsedMs = parsePlainDateUtcMs(asOfDate) - parsePlainDateUtcMs(lotDate);
  if (elapsedMs <= 0) return 1;
  const elapsedDays = elapsedMs / 86_400_000;
  const periodDays = getGrowthPeriodDays(
    asset.growthPeriod,
    asset.growthCustomDays
  );
  const periods = elapsedDays / periodDays;
  const base = 1 + rate / 100;
  if (base <= 0) return 0;
  return base ** periods;
}

export function assetAcquisitionCurrentWorth(
  acq: Pick<AssetAcquisition, "date" | "units" | "price">,
  asset: Pick<
    AssetItem,
    "value" | "growthRate" | "growthPeriod" | "growthCustomDays"
  >,
  asOfDate = todayDateKey()
): number {
  const unitPrice = acq.price ?? asset.value;
  return (
    acq.units * unitPrice * assetLotGrowthMultiplier(acq.date, asset, asOfDate)
  );
}

export function assetTotalCost(
  asset: Pick<AssetItem, "value" | "acquisitions">
): number {
  return asset.acquisitions.reduce(
    (sum, entry) => sum + entry.units * (entry.price ?? asset.value),
    0
  );
}

export function assetCurrentUnitValue(
  asset: Pick<
    AssetItem,
    "value" | "growthRate" | "growthPeriod" | "growthCustomDays" | "acquisitions"
  >,
  asOfDate = todayDateKey()
): number {
  const totalUnits = assetTotalUnits(asset);
  if (totalUnits !== 0 && asset.acquisitions.length > 0) {
    return assetTotalValue(asset, asOfDate) / totalUnits;
  }
  const rate =
    typeof asset.growthRate === "number" && Number.isFinite(asset.growthRate)
      ? asset.growthRate
      : 0;
  return Math.max(0, asset.value * (1 + rate / 100));
}

export function assetTotalValue(
  asset: Pick<
    AssetItem,
    "value" | "growthRate" | "growthPeriod" | "growthCustomDays" | "acquisitions"
  >,
  asOfDate = todayDateKey()
): number {
  return asset.acquisitions.reduce(
    (sum, entry) => sum + assetAcquisitionCurrentWorth(entry, asset, asOfDate),
    0
  );
}

export interface AssetCurrencySummary {
  currency: string;
  assetCount: number;
  totalUnits: number;
  totalValue: number;
}

export function summarizeAssetsByCurrency(
  assets: AssetItem[]
): AssetCurrencySummary[] {
  const map = new Map<string, AssetCurrencySummary>();
  for (const asset of assets) {
    const currency = asset.currency || DEFAULT_CURRENCY;
    const units = assetTotalUnits(asset);
    const val = assetTotalValue(asset);
    const existing = map.get(currency);
    if (existing) {
      existing.assetCount += 1;
      existing.totalUnits += units;
      existing.totalValue += val;
    } else {
      map.set(currency, {
        currency,
        assetCount: 1,
        totalUnits: units,
        totalValue: val,
      });
    }
  }
  return Array.from(map.values())
    .map((s) => ({
      ...s,
      totalValue: roundToCurrencyPrecision(s.totalValue, s.currency),
    }))
    .sort((a, b) => b.totalValue - a.totalValue);
}

export function formatAssetUnits(units: number): string {
  if (Number.isInteger(units)) return units.toLocaleString();
  return units.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

export function formatAssetValue(amount: number, currency: string): string {
  return formatMoney(roundToCurrencyPrecision(amount, currency), currency);
}

export function formatAssetDate(dateStr: string): string {
  if (!dateStr) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (m) {
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    }
  }
  return dateStr;
}

export function isLocationObject(
  val: unknown
): val is { lat: number; long: number } {
  if (!val || typeof val !== "object" || Array.isArray(val)) return false;
  const obj = val as Record<string, unknown>;
  return typeof obj.lat === "number" && typeof obj.long === "number";
}

export function formatAssetDataValue(val: unknown): string {
  if (val === null || val === undefined) return "—";
  if (typeof val === "number") return val.toLocaleString();
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "string") return val;
  if (isLocationObject(val)) {
    return `${val.lat.toFixed(5)}, ${val.long.toFixed(5)}`;
  }
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}
