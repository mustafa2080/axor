import { perInstance } from '../../common/rate-share.js';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CSV_CONTENT_TYPE, csvStream, type CsvValue } from '../../common/csv.js';
import { decodeTimeCursor, encodeTimeCursor } from '../../common/cursor.js';
import { AppError, badRequest, tooManyRequests } from '../../common/errors.js';
import { ok } from '../../common/response.js';
import { createShortCache, type ShortCache } from '../../common/short-cache.js';
import { intParam, parseInput } from '../../common/validation.js';
import type {
  DashboardAdminRepository,
  RenewalsQuery,
} from '../../database/repositories/dashboard-admin.repository.js';
import { subscriptionStatuses, tenantStatuses } from '../../database/schema/index.js';
import { localDateString, parseCalendarDate, parseYearMonth, yearMonthOf } from '../../domain/calendar.js';
import { hasPermission, permissionMatrix, type PlatformPermission } from '../../domain/permissions.js';
import { requirePlatformScope, type PlatformScope } from '../../domain/platform-scope.js';
import { createAuthenticate, rateKeyOf } from '../auth/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import { contactFields, sentFields, staffNoteField } from '../company/contact-schema.js';
import { searchText } from '../list-filters.js';

// The header row is in Arabic: the files are opened by the platform's staff in a spreadsheet
// program. The order of the columns is part of the format; the cells stay codes and ISO dates so a
// file can still be filtered and re-read by a program.
export const COMPANIES_CSV_HEADER = ['معرّف الشركة', 'اسم الشركة', 'حالة الشركة', 'تاريخ الإنشاء', 'بريد التواصل', 'هاتف التواصل', 'المدينة', 'العنوان', 'رقم السجل التجاري', 'عدد الأعضاء'] as const;
export const RENEWALS_CSV_HEADER = ['معرّف الشركة', 'اسم الشركة', 'حالة الشركة', 'النظام', 'الباقة', 'حالة الاشتراك', 'وضع التجديد', 'فئة التجديد', 'وقت الانتهاء (UTC)', 'تاريخ الانتهاء', 'الأيام المتبقية', 'السعر (أصغر وحدة)', 'العملة', 'دورة الفوترة', 'معرّف الاشتراك'] as const;

/** The effective, NON-SECRET configuration the dashboard may show (ADR-0049). Built once at startup. */
export interface PlatformSettingsView {
  environment: string;
  /** IANA zone used for calendar days and month boundaries (ADR-0047). */
  timeZone: string;
  instances: number;
  sharedState: 'memory' | 'database';
  accountEmail: { enabled: boolean; transport: string };
  renewalReminders: { enabled: boolean; leadDays: number[] };
  sessions: { accessTokenTtlSeconds: number; refreshTokenTtlDays: number };
  /** Where the length of a trial comes from: there is no platform-wide trial setting. */
  trials: { source: 'plan_version' };
}

const uuid = z.string().toLowerCase().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid id');
const idParams = z.strictObject({ id: uuid });
const noQuery = z.strictObject({});
const cursor = z.string().min(1).max(200).optional();
const flag = z.enum(['true', 'false']).default('false');
const renewalFilters = {
  within: z.enum(['7', '14', '30', 'all']).default('30'),
  includeOverdue: flag,
  productCode: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]{0,49}$/i, 'Invalid product code')
    .optional(),
  status: z.enum(subscriptionStatuses).optional(),
  /** Company name, by word. */
  q: searchText,
};
const renewalsCursorQuery = z.strictObject({
  ...renewalFilters,
  limit: intParam({ min: 1, max: 100, default: 50 }),
  cursor,
});
const renewalsExportQuery = z.strictObject(renewalFilters);
const companiesExportQuery = z.strictObject({ status: z.enum(tenantStatuses).optional() });
const calendarQuery = z.strictObject({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'Must be YYYY-MM')
    .optional(),
});
const calendarDayQuery = z.strictObject({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD') });
const cursorQuery = z.strictObject({ limit: intParam({ min: 1, max: 100, default: 50 }), cursor });
const searchQuery = z.strictObject({ q: z.string().trim().min(2).max(100) });
// Contact details and the internal note. Strict: name and status are not editable here.
const companyBody = z.strictObject({ ...contactFields, staffNote: staffNoteField });

function filtersOf(query: z.output<typeof renewalsExportQuery>): RenewalsQuery {
  return {
    within: query.within === 'all' ? 'all' : (Number(query.within) as 7 | 14 | 30),
    includeOverdue: query.includeOverdue === 'true',
    ...(query.productCode !== undefined && { productCode: query.productCode.toLowerCase() }),
    ...(query.status !== undefined && { status: query.status }),
    ...(query.q !== undefined && { search: query.q }),
  };
}

const nextCursor = (next: { at: Date; id: string } | null): string | null =>
  next === null ? null : encodeTimeCursor(next);

/**
 * The platform control dashboard for staff (ADR-0049).
 * Reading needs BOTH `platform:tenants:read` and `platform:subscriptions:read` (owner, admin,
 * support); editing a company needs `platform:tenants:manage`, the settings view
 * `platform:settings:read` and the exports `platform:export` (owner, admin). Company users always
 * get 403, and the check runs before the input is looked at. The company is named by `:id` in the
 * path, never by a body or query field.
 */
export function dashboardAdminRoutes(
  auth: AuthService,
  dashboard: DashboardAdminRepository,
  settings: PlatformSettingsView,
  /** A few seconds of memory for the three aggregate reads (ADR-0053). Default: none. */
  cache: ShortCache = createShortCache(0),
) {
  const authenticate = createAuthenticate(auth);

  /**
   * The aggregates are the same for every reader, but an entry is still kept per platform role, so
   * an answer is never handed across permission levels even if a later change makes one of them
   * depend on the role. The permission check has already passed when this runs.
   */
  function cached<T>(request: FastifyRequest, key: string, load: () => Promise<T>): Promise<T> {
    const principal = request.auth?.principal;
    if (principal === undefined || principal.kind !== 'platform') return load();
    return cache.get(`${principal.role}|${key}`, load);
  }

  function contextOf(request: FastifyRequest, permission: PlatformPermission): PlatformScope {
    return requirePlatformScope(request.auth?.principal, permission, request.id);
  }
  /** The dashboard mixes companies and subscriptions, like /admin/overview. */
  function readerOf(request: FastifyRequest): PlatformScope {
    contextOf(request, 'platform:tenants:read');
    return contextOf(request, 'platform:subscriptions:read');
  }

  function sendCsv(
    reply: FastifyReply,
    name: string,
    header: readonly string[],
    result: { total: number; truncated: boolean; rows: AsyncIterable<readonly CsvValue[]> },
  ): FastifyReply {
    // Bytes in large pieces, never one string per line: see `csvStream` (R6-S12).
    const stream = csvStream(header, result.rows);
    // The headers are gone by the time a batch can fail, so the status stays 200 and Fastify cuts
    // the connection (the client sees a broken download, not a short file that looks whole).
    // Recorded as an error with the file name: the audit row already says the export happened.
    stream.once('error', (error: unknown) => {
      reply.log.error({ err: error, file: name }, 'export failed after the headers were sent');
    });
    return reply
      .header('content-type', CSV_CONTENT_TYPE)
      .header('content-disposition', `attachment; filename="${name}"`)
      .header('x-export-total', String(result.total))
      .header('x-export-truncated', result.truncated ? 'true' : 'false')
      .send(stream);
  }

  return async function registerDashboardAdminRoutes(app: FastifyInstance): Promise<void> {
    // Per signed-in user, plus one per-address ceiling for all signed-in groups (ADR-0062).
    app.addHook('onRequest', app.officeCeiling);
    await app.register(rateLimit, {
      max: () => perInstance(120),
      keyGenerator: rateKeyOf(auth),
      timeWindow: '1 minute',
      errorResponseBuilder: (_request, context) => tooManyRequests(Math.ceil(context.ttl / 1000)),
    });
    app.addHook('preHandler', authenticate);
    app.addHook('onSend', async (_request, reply, payload) => {
      void reply.header('cache-control', 'no-store');
      return payload;
    });
    // Exports read a lot and leave the platform: a much smaller allowance than ordinary reads.
    const exportLimit = { config: { rateLimit: { max: () => perInstance(10), timeWindow: '1 minute' } } };
    // The command box fires while the person types, so it gets its own, tighter bucket.
    const searchLimit = { config: { rateLimit: { max: () => perInstance(60), timeWindow: '1 minute' } } };

    app.get('/admin/dashboard', async (request) => {
      const ctx = readerOf(request);
      parseInput(noQuery, request.query);
      return ok(await cached(request, 'dashboard', () => dashboard.dashboard(ctx)));
    });

    app.get('/admin/renewals', async (request) => {
      const ctx = readerOf(request);
      const query = parseInput(renewalsCursorQuery, request.query);
      const page = await dashboard.renewals(ctx, {
        ...filtersOf(query),
        limit: query.limit,
        ...(query.cursor !== undefined && { after: decodeTimeCursor(query.cursor) }),
      });
      return ok(page.items, { limit: query.limit, nextCursor: nextCursor(page.next) });
    });

    app.get('/admin/renewals/calendar', async (request) => {
      const ctx = readerOf(request);
      const query = parseInput(calendarQuery, request.query);
      const month =
        query.month === undefined ? yearMonthOf(new Date(), settings.timeZone) : parseYearMonth(query.month);
      if (month === null) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', [
          { path: 'month', message: 'Must be a real month, YYYY-MM' },
        ]);
      }
      return ok(await cached(request, `calendar|${month.year}-${month.month}`, () => dashboard.calendar(ctx, month)));
    });

    // One day in full, for the day panel of the calendar (the month answer carries five a day).
    app.get('/admin/renewals/calendar/day', async (request) => {
      const ctx = readerOf(request);
      const query = parseInput(calendarDayQuery, request.query);
      const date = parseCalendarDate(query.date);
      if (date === null) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', [
          { path: 'date', message: 'Must be a real day, YYYY-MM-DD' },
        ]);
      }
      return ok(await cached(request, `calendar-day|${query.date}`, () => dashboard.calendarDay(ctx, date)));
    });

    app.get('/admin/renewals/forecast', async (request) => {
      const ctx = readerOf(request);
      parseInput(noQuery, request.query);
      return ok(await cached(request, 'forecast', () => dashboard.forecast(ctx)));
    });

    app.get('/admin/search', searchLimit, async (request) => {
      const ctx = readerOf(request);
      const query = parseInput(searchQuery, request.query);
      const principal = request.auth?.principal;
      return ok(
        await dashboard.search(ctx, query.q, {
          users: principal !== undefined && hasPermission(principal, 'platform:users:read'),
        }),
      );
    });

    app.get('/admin/tenants/:id', async (request) => {
      const ctx = readerOf(request);
      const { id } = parseInput(idParams, request.params);
      parseInput(noQuery, request.query);
      return ok(await dashboard.company(ctx, id.toLowerCase()));
    });

    app.get('/admin/tenants/:id/members', async (request) => {
      contextOf(request, 'platform:tenants:read');
      const ctx = contextOf(request, 'platform:users:read');
      const { id } = parseInput(idParams, request.params);
      const query = parseInput(cursorQuery, request.query);
      const page = await dashboard.companyMembers(ctx, id.toLowerCase(), {
        limit: query.limit,
        ...(query.cursor !== undefined && { after: decodeTimeCursor(query.cursor) }),
      });
      return ok(page.items, { limit: query.limit, nextCursor: nextCursor(page.next) });
    });

    app.get('/admin/tenants/:id/events', async (request) => {
      const ctx = readerOf(request);
      const { id } = parseInput(idParams, request.params);
      const query = parseInput(cursorQuery, request.query);
      const page = await dashboard.companyEvents(ctx, id.toLowerCase(), {
        limit: query.limit,
        ...(query.cursor !== undefined && { before: decodeTimeCursor(query.cursor) }),
      });
      return ok(page.items, { limit: query.limit, nextCursor: nextCursor(page.next) });
    });

    app.patch('/admin/tenants/:id', async (request) => {
      const ctx = contextOf(request, 'platform:tenants:manage');
      const { id } = parseInput(idParams, request.params);
      const patch = sentFields(parseInput(companyBody, request.body));
      if (Object.keys(patch).length === 0) throw badRequest('Nothing to change');
      return ok(await dashboard.updateCompany(ctx, id.toLowerCase(), patch));
    });

    // The real role -> permission table, read-only: what each role can do, for the staff screen.
    app.get('/admin/permissions', async (request) => {
      readerOf(request);
      parseInput(noQuery, request.query);
      return ok(permissionMatrix());
    });

    app.get('/admin/settings', async (request) => {
      contextOf(request, 'platform:settings:read');
      parseInput(noQuery, request.query);
      return ok(settings);
    });

    app.get('/admin/exports/companies.csv', exportLimit, async (request, reply) => {
      const ctx = contextOf(request, 'platform:export');
      const query = parseInput(companiesExportQuery, request.query);
      const result = await dashboard.exportCompanies(ctx, query.status === undefined ? {} : { status: query.status });
      async function* rows(): AsyncGenerator<readonly CsvValue[]> {
        for await (const row of result.rows) {
          yield [
            row.id,
            row.name,
            row.status,
            row.createdAt,
            row.contact.email,
            row.contact.phone,
            row.contact.city,
            row.contact.address,
            row.contact.commercialRegistrationNo,
            row.members,
          ];
        }
      }
      return sendCsv(
        reply,
        'companies.csv',
        COMPANIES_CSV_HEADER,
        { total: result.total, truncated: result.truncated, rows: rows() },
      );
    });

    app.get('/admin/exports/renewals.csv', exportLimit, async (request, reply) => {
      const ctx = contextOf(request, 'platform:export');
      const query = parseInput(renewalsExportQuery, request.query);
      const result = await dashboard.exportRenewals(ctx, filtersOf(query));
      async function* rows(): AsyncGenerator<readonly CsvValue[]> {
        for await (const row of result.rows) {
          yield [
            row.tenantId,
            row.tenantName,
            row.tenantStatus,
            row.productCode,
            row.planCode,
            row.status,
            row.renewal.state,
            row.renewal.band,
            row.renewal.endsAt,
            row.renewal.endsAt === null ? null : localDateString(row.renewal.endsAt, settings.timeZone),
            row.renewal.daysRemaining,
            row.price?.priceMinor ?? null,
            row.price?.currency ?? null,
            row.price?.billingPeriod ?? null,
            row.subscriptionId,
          ];
        }
      }
      return sendCsv(
        reply,
        'renewals.csv',
        RENEWALS_CSV_HEADER,
        { total: result.total, truncated: result.truncated, rows: rows() },
      );
    });
  };
}
