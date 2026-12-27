import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Static guards for the architecture rules of ADR-0045. They read the source the same way
// sql-safety.test.ts does, so a broken rule fails `pnpm test` without a database:
//   1. import direction between the layers;
//   2. a statement on a company-owned table is filtered by the caller's TenantScope, or is on a
//      short, counted list of reviewed staff/system statements;
//   3. company routes cannot reach staff-only repository methods;
//   4. the two scope brands are created in exactly one place each;
//   5. audit rows are written only by the known writers.
// They are deliberately strict and textual: a new exception has to be added here, in review.

const srcDir = import.meta.dirname;

function productionFiles(): string[] {
  return readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter(
      (file) =>
        file.endsWith('.ts') &&
        !file.endsWith('.test.ts') &&
        !file.startsWith('test/') &&
        !file.endsWith('.d.ts'),
    )
    .sort();
}

/** Source without comments, so prose cannot trip or hide a rule. */
function code(file: string): string {
  return readFileSync(path.join(srcDir, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/** Resolved, src-relative targets of every relative import or re-export in a file. */
function importsOf(file: string): string[] {
  const found: string[] = [];
  for (const match of code(file).matchAll(/\bfrom\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1]!));
    found.push(target);
  }
  return found;
}

const layerOf = (file: string): string => file.split('/')[0]!;

describe('layering (ADR-0045)', () => {
  it('finds the production files, so the checks below are not vacuous', () => {
    const files = productionFiles();
    expect(files.length).toBeGreaterThanOrEqual(60);
    for (const layer of ['common', 'config', 'domain', 'database', 'modules']) {
      expect(files.some((file) => layerOf(file) === layer), layer).toBe(true);
    }
  });

  it('common/ imports nothing from the other layers', () => {
    for (const file of productionFiles().filter((f) => layerOf(f) === 'common')) {
      for (const target of importsOf(file)) {
        expect(layerOf(target), `${file} -> ${target}`).toBe('common');
      }
    }
  });

  it('domain/ holds pure rules: it imports only common/, schema types and itself', () => {
    const files = productionFiles().filter((f) => layerOf(f) === 'domain');
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const file of files) {
      for (const target of importsOf(file)) {
        const allowed =
          target.startsWith('domain/') ||
          target.startsWith('common/') ||
          target.startsWith('database/schema/');
        expect(allowed, `${file} -> ${target}`).toBe(true);
      }
      // Pure: no query builder, no driver, no HTTP framework.
      expect(code(file), file).not.toMatch(/from\s+['"](drizzle-orm|mysql2|fastify)/);
    }
  });

  it('database/ never imports a feature module, the app or the server', () => {
    for (const file of productionFiles().filter((f) => layerOf(f) === 'database')) {
      for (const target of importsOf(file)) {
        expect(
          ['database', 'domain', 'common', 'config'],
          `${file} -> ${target}`,
        ).toContain(layerOf(target));
      }
    }
  });

  it('feature modules never import the app or the server, and config/ imports nothing', () => {
    for (const file of productionFiles()) {
      if (layerOf(file) === 'modules') {
        for (const target of importsOf(file)) {
          expect(target, file).not.toMatch(/^(app|server)\.js$/);
        }
      }
      if (layerOf(file) === 'config') expect(importsOf(file), file).toEqual([]);
    }
  });

  it('route files never touch the database directly: no query builder, no schema tables', () => {
    const routes = productionFiles().filter((f) => f.endsWith('.routes.ts'));
    expect(routes.length).toBeGreaterThanOrEqual(10);
    for (const file of routes) {
      const text = code(file);
      expect(text, file).not.toMatch(/from\s+['"]drizzle-orm/);
      // `app.delete(` is a Fastify route (DELETE /admin/media/:id), not a query.
      expect(text, file).not.toMatch(/(?<!\bapp)\.(select|insert|update|delete|execute|transaction)\(/);
      expect(text, file).not.toMatch(/database\/client\.js/);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Tenant filter
// ---------------------------------------------------------------------------------------------

// Tables whose rows belong to one company (they carry tenant_id).
const TENANT_TABLES = [
  'users',
  'subscriptions',
  'subscriptionEvents',
  'trialClaims',
  'auditLogs',
  'supportTickets',
  'supportMessages',
  'announcements',
];

interface Statement {
  file: string;
  line: number;
  verb: string;
  table: string;
  scoped: boolean;
}

/** Every `.from(T)`, `.update(T)`, `.delete(T)`, `.insert(T)` on a company-owned table. */
function tenantStatements(): Statement[] {
  const pattern = new RegExp(
    `\\.(from|update|delete|insert)\\(\\s*(?:schema\\.)?(${TENANT_TABLES.join('|')})\\s*\\)`,
    'g',
  );
  const found: Statement[] = [];
  for (const file of productionFiles()) {
    if (file.startsWith('database/schema/') || file.startsWith('scripts/')) continue;
    const text = code(file);
    for (const match of text.matchAll(pattern)) {
      // The rest of the statement: up to the `;` at this nesting level, or the closing bracket of
      // the expression that contains it.
      let depth = 0;
      let end = match.index + match[0].length;
      for (; end < text.length; end += 1) {
        const char = text[end]!;
        if ('([{'.includes(char)) depth += 1;
        else if (')]}'.includes(char)) {
          depth -= 1;
          if (depth < 0) break;
        } else if (char === ';' && depth === 0) break;
      }
      const statement = text.slice(match.index, end);
      found.push({
        file,
        line: text.slice(0, match.index).split('\n').length,
        verb: match[1]!,
        table: match[2]!,
        // The ONLY accepted proof: the tenant id of the branded scope appears in the statement,
        // as a filter (`eq(t.tenantId, scope.tenantId)`) or as the inserted value.
        scoped: /\bscope\.tenantId\b/.test(statement),
      });
    }
  }
  return found;
}

/**
 * Statements on company-owned tables that do NOT carry `scope.tenantId`, per file, each reviewed.
 * Adding a statement here needs the same review: say why it is safe without the scope.
 */
const UNSCOPED_REVIEWED: Record<string, { count: number; why: string }> = {
  'database/repositories/audit-admin.repository.ts': {
    count: 2,
    why: 'staff audit trail across companies; needs platform:audit:read (route-guard test)',
  },
  'database/repositories/auth-audit-logs.repository.ts': {
    count: 1,
    why: 'auth events before a scope exists; tenant id comes from the loaded user row',
  },
  'database/repositories/catalog-admin.repository.ts': {
    count: 1,
    why: 'audit row of a catalog change: platform-level, tenant_id is null',
  },
  'database/repositories/overview-admin.repository.ts': {
    count: 2,
    why: 'staff aggregates across companies; counts only',
  },
  'database/repositories/site-settings.repository.ts': {
    count: 2,
    why: 'audit rows of a site content change and of an image upload (ADR-0060): platform-level, tenant_id is null',
  },
  'database/repositories/dashboard-admin.repository.ts': {
    count: 14,
    why:
      'the staff dashboard (ADR-0049): aggregates, renewals, one company by the id in the staff ' +
      'route path, search, exports and their audit row. Every public method takes a PlatformScope ' +
      '(pinned below); two raw calendar statements on subscriptions are not counted by this guard',
  },
  'database/repositories/platform-users-admin.repository.ts': {
    count: 9,
    why:
      'platform staff accounts (ADR-0048): every statement on users carries the staff condition ' +
      '(tenant_id IS NULL), pinned below, so no company user is reachable; audit rows are platform-level; ' +
      'the ninth is the re-read of the acting owner on a locked row before a staff account is created (R6-S02)',
  },
  'database/repositories/renewal-reminders.repository.ts': {
    count: 3,
    why: 'the reminder job (ADR-0051): system work across companies, like the expiry job; no route reaches it (a page of ids from the end-date index, the details of those ids, and the owners of the batch)',
  },
  'database/repositories/system-links.repository.ts': {
    count: 2,
    why: 'the signed state reads of a linked system (ADR-0063): one company, or one user of it, by the ids in the path, only if the company subscribes to that system\'s own product',
  },
  'database/repositories/company-profile.repository.ts': {
    count: 0,
    why: 'company repository: every statement must carry the scope',
  },
  'database/repositories/support.repository.ts': {
    count: 1,
    why: 'notices addressed to every company (tenant_id IS NULL), pinned below',
  },
  'database/repositories/support-admin.repository.ts': {
    count: 21,
    why:
      'requests of every company and platform notices, and the staff bell: waiting requests, subscriptions near their end, ' +
      'and the read mark on the staff member\'s own row (ADR-0066). PlatformScope first on every method, pinned below',
  },
  'database/repositories/tenants-admin.repository.ts': {
    count: 5,
    why:
      'a new company\'s owner, and the read that renews the link of an owner still invited (ADR-0066); the ' +
      'audit row of a suspension/reactivation by staff (tenant id is the target company), and the ' +
      'two subscription reads of the staff companies list (ADR-0054): the nearest end date per ' +
      'company and the subscriptions of the page. `list` takes a PlatformScope (pinned below)',
  },
  'database/repositories/members.repository.ts': {
    count: 0,
    why: 'company repository: every statement must carry the scope',
  },
  'database/repositories/subscriptions.repository.ts': {
    count: 17,
    why:
      'shared select helpers that take the filter from the caller (company callers pass ' +
      'eq(subscriptions.tenantId, scope.tenantId), pinned by the next test), the event and audit ' +
      'writers that take the tenant id of the locked row, the expiry job and the admin* methods ' +
      '(PlatformScope only), one of which gives a company a new subscription (ADR-0068)',
  },
  'modules/auth/auth.service.ts': {
    count: 10,
    why:
      'the account itself: looked up by email at sign-in/registration, then keyed by the ' +
      "caller's own user id or by a one-time token (an invited person joining is read and activated " +
      'by the user id of a live invitation, ADR-0066); never by a request-supplied id',
  },
};

describe('tenant filter (ADR-0045)', () => {
  const statements = tenantStatements();

  it('sees the statements, so the guard is not vacuous', () => {
    expect(statements.length).toBeGreaterThanOrEqual(45);
    expect(statements.filter((s) => s.scoped).length).toBeGreaterThanOrEqual(20);
  });

  it('every statement on a company-owned table carries scope.tenantId or is on the reviewed list', () => {
    const unscoped = new Map<string, Statement[]>();
    for (const statement of statements) {
      if (statement.scoped) continue;
      unscoped.set(statement.file, [...(unscoped.get(statement.file) ?? []), statement]);
    }
    const files = new Set([...unscoped.keys(), ...Object.keys(UNSCOPED_REVIEWED)]);
    for (const file of files) {
      const lines = (unscoped.get(file) ?? []).map((s) => `${s.verb}(${s.table}) line ${s.line}`);
      expect(
        lines.length,
        `${file}: unscoped statements on company tables changed. Found: ${lines.join(', ')}. ` +
          'Filter by scope.tenantId, or review and update UNSCOPED_REVIEWED.',
      ).toBe(UNSCOPED_REVIEWED[file]?.count ?? 0);
    }
  });

  it('company methods of the subscriptions repository pass the scope into the shared helpers', () => {
    const text = code('database/repositories/subscriptions.repository.ts');
    // listForTenant and the tenant views helper: the filter handed to the shared select.
    expect(text).toMatch(/selectRows\(db, eq\(subscriptions\.tenantId, scope\.tenantId\)\)/);
    // The company cancel re-reads and updates by id AND company.
    expect(text).toMatch(
      /and\(eq\(subscriptions\.id, row\.sub\.id\), eq\(subscriptions\.tenantId, scope\.tenantId\)\)/,
    );
    // Helpers that take a bare company id are called with the scope's id only.
    for (const file of productionFiles()) {
      for (const match of code(file).matchAll(/\b(loadTenantSubscriptionViews|assertTenantActive)\(([^)]*)\)/g)) {
        if (/^(exec|tx): /.test(match[2]!.trim())) continue; // the declarations themselves
        expect(match[2], `${file}: ${match[1]} must receive scope.tenantId`).toMatch(/scope\.tenantId\s*(,|$)/);
      }
    }
  });

  it('the staff repositories of round 5 are closed to company callers', () => {
    // Every public method of the dashboard repository takes the branded PlatformScope first.
    const dashboard = code('database/repositories/dashboard-admin.repository.ts');
    const methods = [...dashboard.matchAll(/^ {4}(?:async )?(\w+)\(\s*(\w+: [^,)]*)/gm)];
    expect(methods.length).toBeGreaterThanOrEqual(11);
    for (const method of methods) {
      expect(method[2], `dashboard.${method[1]} must take a PlatformScope first`).toMatch(/^_?ctx: PlatformScope\b/);
    }
    // The staff accounts repository: PlatformScope on every method, and the staff condition on
    // every statement that reads or changes users.
    const staff = code('database/repositories/platform-users-admin.repository.ts');
    for (const method of staff.matchAll(/^ {4}(?:async )?(\w+)\(\s*(\w+: [^,)]*)/gm)) {
      expect(method[2], `platformUsers.${method[1]} must take a PlatformScope first`).toMatch(/^_?ctx: PlatformScope\b/);
    }
    expect(staff).toMatch(/const isStaff = and\(isNull\(users\.tenantId\), isNotNull\(users\.platformRole\)\)/);
    const onUsers = [...staff.matchAll(/\.(?:from|update)\(users\)[\s\S]*?\.where\(([^\n]*)/g)];
    expect(onUsers.length).toBe(7);
    for (const statement of onUsers) expect(statement[1]).toMatch(/\bisStaff\b/);
    // The staff companies list reads subscriptions across companies: PlatformScope first.
    expect(code('database/repositories/tenants-admin.repository.ts')).toMatch(
      /async list\(_?ctx: PlatformScope, query: AdminTenantsQuery,/,
    );
    // Requests and notices (ADR-0066): PlatformScope first on every staff method, and the company
    // half reads without its own id only the notices addressed to every company.
    const support = code('database/repositories/support-admin.repository.ts');
    const supportMethods = [...support.matchAll(/^ {4}(?:async )?(\w+)\(\s*(\w+: [^,)]*)/gm)];
    expect(supportMethods.length).toBe(13);
    for (const method of supportMethods) {
      expect(method[2], `supportAdmin.${method[1]} must take a PlatformScope first`).toMatch(/^_?ctx: PlatformScope\b/);
    }
    expect(code('database/repositories/support.repository.ts')).toMatch(
      /const forEveryone = db\s*\.select\(notice\)\s*\.from\(announcements\)\s*\.where\(and\(isNull\(announcements\.tenantId\), live\)\)/,
    );
    expect(code('database/repositories/tenants-admin.repository.ts')).toMatch(/async create\(\s*ctx: PlatformScope,/);
    expect(code('database/repositories/tenants-admin.repository.ts')).toMatch(/async renewOwnerInvitation\(ctx: PlatformScope,/);
    // The reminder job's repository is imported by the server (the job) and nothing else.
    for (const file of productionFiles()) {
      if (file === 'server.ts' || file === 'modules/subscriptions/renewal-reminders.ts') continue;
      expect(importsOf(file), file).not.toContain('database/repositories/renewal-reminders.repository.js');
    }
    // A company's own profile never selects the staff note.
    expect(code('database/repositories/company-profile.repository.ts')).not.toMatch(/staffNote/);
    expect(code('modules/company/company.routes.ts')).not.toMatch(/staffNote/);
  });

  it('no route accepts a company id from request input', () => {
    // A schema field (`tenantId: uuid`) or a read of parsed input (`query.tenantId`).
    const fromInput = /\btenantId:\s*(uuid|z\.)|\b(body|query|params|input)\.tenantId\b/g;
    for (const file of productionFiles().filter((f) => f.endsWith('.routes.ts'))) {
      const hits = code(file).match(fromInput)?.length ?? 0;
      // The reviewed exceptions: the staff audit filter (platform:audit:read), one schema field
      // and its use; and the signed state read of a linked system (ADR-0063), which answers only
      // for companies subscribed to that system's own product (two routes' fields and the hook's bound);
      // and the one company a staff notice is addressed to (platform:announcements:manage, ADR-0066).
      const allowed = { 'modules/admin/support-admin.routes.ts': 2, 'modules/admin/audit-admin.routes.ts': 2, 'modules/systems/integration.routes.ts': 3 }[file] ?? 0;
      expect(hits, `${file}: the company comes from the scope, never from the request`).toBe(allowed);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Staff-only methods and scope brands
// ---------------------------------------------------------------------------------------------

describe('staff and company surfaces stay apart (ADR-0045)', () => {
  const COMPANY_ROUTES = [
    'modules/subscriptions/subscriptions.routes.ts',
    'modules/members/members.routes.ts',
    'modules/company/company.routes.ts',
    'modules/support/support.routes.ts',
  ];

  it('company routes cannot name a staff method or a platform scope', () => {
    for (const file of COMPANY_ROUTES) {
      const text = code(file);
      expect(text, file).not.toMatch(/\.admin[A-Z]\w*\(/);
      expect(text, file).not.toMatch(/\bexpireDue\b/);
      expect(text, file).not.toMatch(/requirePlatformScope|PlatformScope|AdminContext/);
      expect(text, file).toMatch(/requireTenantScope\(/);
    }
    // The subscriptions routes are typed with the company half of the repository only.
    expect(code(COMPANY_ROUTES[0]!)).toMatch(/subscriptions: TenantSubscriptionsPort\b/);
    expect(code(COMPANY_ROUTES[0]!)).not.toMatch(/\bSubscriptionsRepository\b/);
    expect(code('modules/admin/subscriptions-admin.routes.ts')).toMatch(
      /subscriptions: AdminSubscriptionsPort\b/,
    );
  });

  it('staff routes build their context only through requirePlatformScope', () => {
    const staff = productionFiles().filter((f) => f.startsWith('modules/admin/') && f.endsWith('.routes.ts'));
    expect(staff.length).toBe(10);
    for (const file of staff) {
      const text = code(file);
      expect(text, file).toMatch(/requirePlatformScope\(request\.auth\?\.principal, /);
      // No hand-made context object.
      expect(text, file).not.toMatch(/actorUserId:\s*principal\.userId/);
      expect(text, file).not.toMatch(/requireTenantScope/);
    }
  });

  it('each scope brand is created in exactly one place', () => {
    const casts = { tenant: [] as string[], platform: [] as string[] };
    for (const file of productionFiles()) {
      const text = code(file);
      if (/as unknown as TenantScope\b|as TenantScope\b/.test(text)) casts.tenant.push(file);
      if (/as unknown as (PlatformScope|AdminContext)\b|as (PlatformScope|AdminContext)\b/.test(text)) {
        casts.platform.push(file);
      }
    }
    expect(casts.tenant).toEqual(['domain/tenant-scope.ts']);
    expect(casts.platform).toEqual(['domain/platform-scope.ts']);
  });

  it('audit rows are inserted only by the known writers', () => {
    const writers = productionFiles().filter((file) => /\.insert\(\s*auditLogs\s*\)/.test(code(file)));
    expect(writers).toEqual([
      'database/repositories/auth-audit-logs.repository.ts',
      'database/repositories/catalog-admin.repository.ts',
      'database/repositories/company-profile.repository.ts',
      'database/repositories/dashboard-admin.repository.ts',
      'database/repositories/members.repository.ts',
      'database/repositories/platform-users-admin.repository.ts',
      'database/repositories/site-settings.repository.ts',
      'database/repositories/subscriptions.repository.ts',
      'database/repositories/support-admin.repository.ts',
      'database/repositories/support.repository.ts',
      'database/repositories/system-links.repository.ts',
      'database/repositories/tenant-audit-logs.repository.ts',
      'database/repositories/tenants-admin.repository.ts',
    ]);
    // Each writer runs the credential check on the metadata it stores.
    for (const file of writers) {
      expect(code(file), `${file} must call assertSafeMetadata`).toMatch(/assertSafeMetadata\(/);
    }
  });
});
