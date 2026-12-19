import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  buildRatioMetric,
  computeHourlyEarningsAgorot,
  type AnonymousDonationsReport,
  type OwnerHourCategory,
  type OwnerHourEntryDto,
  type OwnerTimeCapacityReport,
  type ReportPeriod,
} from '../../domain/reports/types';
import { buildDateClause } from './report-commercial-service';

function buildWorkDateClause(period: ReportPeriod, params: unknown[]): string {
  const parts: string[] = [];
  if (period.fromDate) {
    parts.push('work_date >= ?');
    params.push(period.fromDate);
  }
  if (period.toDate) {
    parts.push('work_date <= ?');
    params.push(period.toDate);
  }
  return parts.length > 0 ? ` AND ${parts.join(' AND ')}` : '';
}

export function listOwnerHours(
  sqlite: Database.Database,
  period: ReportPeriod,
): OwnerHourEntryDto[] {
  const params: unknown[] = [];
  const where = buildWorkDateClause(period, params);

  const rows = sqlite
    .prepare(
      `SELECT id, work_date, category, duration_minutes, is_volunteer_dev,
        expense_agorot, notes_ar, recorded_by_id, created_at
      FROM owner_hours_entries WHERE 1=1 ${where}
      ORDER BY work_date DESC, created_at DESC`,
    )
    .all(...params) as Array<{
    id: string; work_date: string; category: OwnerHourCategory; duration_minutes: number;
    is_volunteer_dev: number; expense_agorot: number; notes_ar: string | null;
    recorded_by_id: string; created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    workDate: r.work_date,
    category: r.category,
    durationMinutes: r.duration_minutes,
    isVolunteerDev: Boolean(r.is_volunteer_dev),
    expenseAgorot: r.expense_agorot,
    notesAr: r.notes_ar,
    recordedById: r.recorded_by_id,
    createdAt: r.created_at,
  }));
}

export function createOwnerHourEntry(
  sqlite: Database.Database,
  staffUserId: string,
  input: {
    workDate: string;
    category: OwnerHourCategory;
    durationMinutes: number;
    expenseAgorot?: number;
    notesAr?: string;
  },
  now: Date,
): OwnerHourEntryDto {
  const id = `ohr_${crypto.randomUUID().slice(0, 12)}`;
  const isVolunteerDev = input.category === 'volunteer_dev';
  const expenseAgorot = input.expenseAgorot ?? 0;
  const notesAr = input.notesAr?.trim() || null;
  const createdAt = now.toISOString();

  sqlite
    .prepare(
      `INSERT INTO owner_hours_entries (id, work_date, category, duration_minutes, is_volunteer_dev,
        expense_agorot, notes_ar, recorded_by_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, input.workDate, input.category, input.durationMinutes, isVolunteerDev ? 1 : 0, expenseAgorot, notesAr, staffUserId, createdAt);

  return {
    id,
    workDate: input.workDate,
    category: input.category,
    durationMinutes: input.durationMinutes,
    isVolunteerDev,
    expenseAgorot,
    notesAr,
    recordedById: staffUserId,
    createdAt,
  };
}

export function deleteOwnerHourEntry(sqlite: Database.Database, entryId: string): boolean {
  const result = sqlite.prepare(`DELETE FROM owner_hours_entries WHERE id = ?`).run(entryId);
  return result.changes > 0;
}

export function buildOwnerTimeCapacityReport(
  sqlite: Database.Database,
  period: ReportPeriod,
  netFeeRevenueAgorot: number,
  completedOrdersCount: number,
): OwnerTimeCapacityReport {
  const params: unknown[] = [];
  const where = buildWorkDateClause(period, params);

  const catRows = sqlite
    .prepare(
      `SELECT
        category,
        COUNT(*) AS entries_cnt,
        COALESCE(SUM(duration_minutes), 0) AS mins,
        COALESCE(SUM(expense_agorot), 0) AS exp_agorot,
        COALESCE(SUM(CASE WHEN is_volunteer_dev = 1 THEN duration_minutes ELSE 0 END), 0) AS vol_mins
      FROM owner_hours_entries
      WHERE 1=1 ${where}
      GROUP BY category
      ORDER BY mins DESC`,
    )
    .all(...params) as Array<{
    category: OwnerHourCategory;
    entries_cnt: number;
    mins: number;
    exp_agorot: number;
    vol_mins: number;
  }>;

  let entriesCount = 0;
  let ownerMinutes = 0;
  let volunteerDevMinutes = 0;
  let totalExpensesAgorot = 0;

  const byCategory = catRows.map((r) => {
    entriesCount += r.entries_cnt;
    volunteerDevMinutes += r.vol_mins;
    ownerMinutes += r.mins - r.vol_mins;
    totalExpensesAgorot += r.exp_agorot;
    return {
      category: r.category,
      minutes: r.mins,
      hours: Math.round((r.mins / 60) * 100) / 100,
      expenseAgorot: r.exp_agorot,
      entriesCount: r.entries_cnt,
    };
  });

  const operatingIncomeAgorot = netFeeRevenueAgorot - totalExpensesAgorot;

  return {
    entriesCount,
    ownerMinutes,
    ownerHours: Math.round((ownerMinutes / 60) * 100) / 100,
    volunteerDevMinutes,
    volunteerDevHours: Math.round((volunteerDevMinutes / 60) * 100) / 100,
    totalExpensesAgorot,
    netFeeRevenueAgorot,
    operatingIncomeAgorot,
    earningsPerOwnerHourAgorot: computeHourlyEarningsAgorot(operatingIncomeAgorot, ownerMinutes),
    minutesPerCompletedOrder:
      completedOrdersCount > 0 ? Math.round((ownerMinutes / completedOrdersCount) * 10) / 10 : null,
    byCategory,
  };
}

export function buildAnonymousDonationsReport(
  sqlite: Database.Database,
  period: ReportPeriod,
  now: Date = new Date(),
): AnonymousDonationsReport {
  const nowIso = now.toISOString();
  const listParams: unknown[] = [];
  const listWhere = buildDateClause('l.created_at', period, listParams);

  const listRow = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS total_cnt,
        COALESCE(SUM(CASE
          WHEN l.moderation_status = 'active'
            AND l.expires_at > ?
            AND NOT EXISTS (
              SELECT 1 FROM donation_requests dr
              WHERE dr.listing_id = l.id AND dr.status IN ('selected', 'completed')
            )
          THEN 1 ELSE 0
        END), 0) AS active_cnt,
        COUNT(DISTINCT l.seller_id) AS donors_cnt
      FROM listings l
      WHERE l.listing_type = 'donation' ${listWhere}`,
    )
    .get(nowIso, ...listParams) as { total_cnt: number; active_cnt: number; donors_cnt: number };

  const catListRows = sqlite
    .prepare(
      `SELECT l.category, COUNT(*) AS listings_cnt
      FROM listings l
      WHERE l.listing_type = 'donation' ${listWhere}
      GROUP BY l.category
      ORDER BY listings_cnt DESC`,
    )
    .all(...listParams) as Array<{ category: string; listings_cnt: number }>;

  const reqParams: unknown[] = [];
  const reqWhere = buildDateClause('dr.created_at', period, reqParams);

  const reqRow = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS total_cnt,
        COALESCE(SUM(CASE WHEN dr.status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_cnt,
        COALESCE(SUM(CASE WHEN dr.status = 'selected' THEN 1 ELSE 0 END), 0) AS selected_cnt,
        COALESCE(SUM(CASE WHEN dr.status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_cnt,
        COUNT(DISTINCT dr.requester_id) AS unique_requesters
      FROM donation_requests dr
      INNER JOIN listings l ON l.id = dr.listing_id
      WHERE l.listing_type = 'donation' ${reqWhere}`,
    )
    .get(...reqParams) as {
    total_cnt: number;
    pending_cnt: number;
    selected_cnt: number;
    completed_cnt: number;
    unique_requesters: number;
  };

  const completedByCat = sqlite
    .prepare(
      `SELECT l.category, COUNT(*) AS completed_cnt
      FROM donation_requests dr
      INNER JOIN listings l ON l.id = dr.listing_id
      WHERE l.listing_type = 'donation' AND dr.status = 'completed' ${reqWhere}
      GROUP BY l.category`,
    )
    .all(...reqParams) as Array<{ category: string; completed_cnt: number }>;

  const categoryMap = new Map<string, { listingsCount: number; completedCount: number }>();
  for (const c of catListRows) {
    categoryMap.set(c.category, { listingsCount: c.listings_cnt, completedCount: 0 });
  }
  for (const r of completedByCat) {
    const existing = categoryMap.get(r.category);
    if (existing) {
      existing.completedCount = r.completed_cnt;
    } else {
      categoryMap.set(r.category, { listingsCount: 0, completedCount: r.completed_cnt });
    }
  }

  const byCategory = Array.from(categoryMap.entries())
    .map(([category, counts]) => ({
      category,
      listingsCount: counts.listingsCount,
      completedCount: counts.completedCount,
    }))
    .sort(
      (a, b) =>
        b.listingsCount - a.listingsCount ||
        b.completedCount - a.completedCount ||
        a.category.localeCompare(b.category),
    );

  return {
    requestsTableAvailable: true,
    activeDonationListingsCount: listRow.active_cnt,
    totalDonationListingsCount: listRow.total_cnt,
    participatingDonorsCount: listRow.donors_cnt,
    pendingRequestsCount: reqRow.pending_cnt,
    selectedRequestsCount: reqRow.selected_cnt,
    completedDonationsCount: reqRow.completed_cnt,
    uniqueRequestersCount: reqRow.unique_requesters,
    completionRate: buildRatioMetric(reqRow.completed_cnt, reqRow.total_cnt),
    byCategory,
  };
}
