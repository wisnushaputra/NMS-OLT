import type {
  DuplicateDetectionResponse,
  DuplicateFieldType,
  DuplicateGroupRecord,
  DuplicateOnuMember,
  WanInterfaceInfo
} from './types.js';

const PLACEHOLDER_VALUE_RE = /^(?:-|-{2,}|n\/a|na|none|null|unknown|onu-\d+\/\d+\/\d+:\d+|ont-\d+\/\d+\/\d+:\d+)$/i;
const EMAIL_LIKE_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeCollapsedSpaces(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ');
}

function isIgnorableValue(trimmed: string): boolean {
  return !trimmed || PLACEHOLDER_VALUE_RE.test(trimmed);
}

/**
 * Extracts effective PPPoE username from WAN interfaces first, falling back to
 * email-like ONU descriptions (common on ZTE OLTs before WAN IP sync runs).
 */
export function extractEffectivePppoeUsername(
  wanInterfaces: WanInterfaceInfo[] | null | undefined,
  description: string | null | undefined
): string | null {
  if (Array.isArray(wanInterfaces)) {
    for (const wan of wanInterfaces) {
      const candidate = normalizeCollapsedSpaces(wan.username);
      if (!isIgnorableValue(candidate)) {
        return candidate;
      }
    }
  }

  const desc = normalizeCollapsedSpaces(description);
  if (desc && EMAIL_LIKE_RE.test(desc)) {
    return desc;
  }

  return null;
}

function normalizeFieldValue(field: DuplicateFieldType, raw: string | null | undefined): {
  normalized: string;
  display: string;
} | null {
  const collapsed = normalizeCollapsedSpaces(raw);
  if (isIgnorableValue(collapsed)) {
    return null;
  }

  if (field === 'serial_number') {
    const compact = collapsed.replace(/[\s-]+/g, '').toUpperCase();
    if (!compact || isIgnorableValue(compact)) {
      return null;
    }
    return {
      normalized: compact,
      display: collapsed.toUpperCase()
    };
  }

  return {
    normalized: collapsed.toLowerCase(),
    display: collapsed
  };
}

export interface DetectDuplicatesOptions {
  type?: DuplicateFieldType;
  search?: string;
  crossOltOnly?: boolean;
  page?: number;
  pageSize?: number;
}

/**
 * Detects duplicate Nama Customer, Username PPPoE, and SN Modem across all OLTs.
 */
export function detectDuplicates(
  members: DuplicateOnuMember[],
  options: DetectDuplicatesOptions = {}
): DuplicateDetectionResponse {
  const fields: DuplicateFieldType[] = ['serial_number', 'pppoe_username', 'name'];
  const allGroups: DuplicateGroupRecord[] = [];

  for (const field of fields) {
    const buckets = new Map<string, { displayValue: string; items: DuplicateOnuMember[] }>();

    for (const member of members) {
      const rawValue =
        field === 'serial_number'
          ? member.serialNumber
          : field === 'pppoe_username'
            ? member.pppoeUsername
            : member.name;

      const norm = normalizeFieldValue(field, rawValue);
      if (!norm) {
        continue;
      }

      const existing = buckets.get(norm.normalized);
      if (existing) {
        existing.items.push(member);
      } else {
        buckets.set(norm.normalized, {
          displayValue: norm.display,
          items: [member]
        });
      }
    }

    for (const [normalizedValue, bucket] of buckets.entries()) {
      if (bucket.items.length < 2) {
        continue;
      }

      const sortedItems = [...bucket.items].sort(
        (a, b) => a.oltName.localeCompare(b.oltName) || a.onuKey.localeCompare(b.onuKey)
      );
      const oltCount = new Set(sortedItems.map((item) => item.oltId)).size;

      allGroups.push({
        id: `${field}:${normalizedValue}`,
        field,
        normalizedValue,
        displayValue: bucket.displayValue,
        count: sortedItems.length,
        oltCount,
        crossOlt: oltCount > 1,
        items: sortedItems
      });
    }
  }

  allGroups.sort(
    (a, b) =>
      Number(b.crossOlt) - Number(a.crossOlt) ||
      b.count - a.count ||
      a.field.localeCompare(b.field) ||
      a.displayValue.localeCompare(b.displayValue)
  );

  const affectedIds = new Set<number>();
  const byField: Record<DuplicateFieldType, number> = {
    name: 0,
    pppoe_username: 0,
    serial_number: 0
  };
  let crossOltGroups = 0;

  for (const group of allGroups) {
    byField[group.field] += 1;
    if (group.crossOlt) {
      crossOltGroups += 1;
    }
    for (const item of group.items) {
      affectedIds.add(item.id);
    }
  }

  const searchNeedle = options.search?.trim().toLowerCase() ?? '';
  const filteredGroups = allGroups.filter((group) => {
    if (options.type && group.field !== options.type) {
      return false;
    }
    if (options.crossOltOnly && !group.crossOlt) {
      return false;
    }
    if (searchNeedle) {
      const matchesGroup = group.displayValue.toLowerCase().includes(searchNeedle);
      const matchesMember = group.items.some(
        (item) =>
          item.oltName.toLowerCase().includes(searchNeedle) ||
          item.onuKey.toLowerCase().includes(searchNeedle) ||
          (item.name?.toLowerCase().includes(searchNeedle) ?? false) ||
          (item.pppoeUsername?.toLowerCase().includes(searchNeedle) ?? false) ||
          (item.serialNumber?.toLowerCase().includes(searchNeedle) ?? false)
      );
      if (!matchesGroup && !matchesMember) {
        return false;
      }
    }
    return true;
  });

  const pageSize = Math.min(100, Math.max(1, Math.floor(options.pageSize ?? 25)));
  const totalFilteredGroups = filteredGroups.length;
  const totalPages = Math.max(1, Math.ceil(totalFilteredGroups / pageSize));
  const page = Math.min(totalPages, Math.max(1, Math.floor(options.page ?? 1)));
  const pagedGroups = filteredGroups.slice((page - 1) * pageSize, page * pageSize);

  return {
    summary: {
      totalGroups: allGroups.length,
      totalAffectedOnus: affectedIds.size,
      crossOltGroups,
      byField
    },
    groups: pagedGroups,
    page,
    pageSize,
    totalFilteredGroups,
    totalPages
  };
}
