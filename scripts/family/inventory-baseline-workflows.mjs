#!/usr/bin/env node
/** Local source inventory only. Never obtains credentials or calls a service. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { requestClientAlias } from './source-request-aliases.mjs';
import { checkedDeclarationVariants } from './source-workflow-declarations.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(root, 'package.json'));
const ts = require('typescript');
const output = path.join(root, 'docs/family-integration/baseline-workflows.json');
assert.ok(process.argv.slice(2).every(arg => arg === '--check'), 'Only --check is supported');
const files = execFileSync('git', ['ls-files', '-z', 'client/src', 'family-backend/src/data/supabase'], {
  cwd: root, encoding: 'utf8',
}).split('\0').filter(n => n && !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(n) && /\.[cm]?[jt]sx?$/.test(n)).sort();
const sha = body => createHash('sha256').update(body).digest('hex');
const sourceDigest = createHash('sha256');
const parsed = new Map();
const line = (sf, n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
function enclosing(n, sf) {
  const names = [];
  for (let p = n.parent; p; p = p.parent) {
    if ((ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p)) && p.name)
      names.unshift(p.name.getText(sf).replace(/^['"]|['"]$/g, ''));
  }
  return names.join('.');
}
function literal(n, sf) {
  if (!n) return null;
  if (ts.isStringLiteralLike(n)) return n.text;
  if (ts.isTemplateExpression(n)) return n.head.text + n.templateSpans.map(s => '${' + s.expression.getText(sf) + '}' + s.literal.text).join('');
  if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)) return literal(n.expression, sf);
  return null;
}
// Resolve only literal/templated const aliases in the caller's lexical scope.
// Mutable values, parameters, provider responses and helper execution stay opaque.
const constantCache = new WeakMap();
function routeLiteral(n, sf, context = n, trail = new Set()) {
  const direct = literal(n, sf);
  if (direct !== null) return direct;
  if (!n || !ts.isIdentifier(n) || trail.size >= 8) return null;
  let constants = constantCache.get(sf);
  if (!constants) {
    constants = [];
    function visit(node) {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && (node.parent.flags & ts.NodeFlags.Const)) {
        let scope = node.parent;
        while (scope && !ts.isBlock(scope) && !ts.isSourceFile(scope)) scope = scope.parent;
        if (scope) constants.push({ node, scope });
      }
      ts.forEachChild(node, visit);
    }
    visit(sf); constantCache.set(sf, constants);
  }
  let parameterScope = null;
  for (let p = context.parent; p; p = p.parent) {
    if (ts.isFunctionLike(p) && p.parameters.some(arg => ts.isIdentifier(arg.name) && arg.name.text === n.text)) {
      parameterScope = p; break;
    }
  }
  const candidates = constants.filter(({ node, scope }) => node.name.text === n.text && scope.pos <= context.pos && scope.end >= context.end && (!parameterScope || scope.pos >= parameterScope.pos));
  candidates.sort((a, b) => (a.scope.end - a.scope.pos) - (b.scope.end - b.scope.pos));
  const entry = candidates[0];
  if (!entry || trail.has(entry.node)) return null;
  return routeLiteral(entry.node.initializer, sf, entry.node, new Set([...trail, entry.node]));
}
const domains = [
  { id: 'bookings', owner: 'B02', groups: /^(accommodationsApi|reservationsApi|familyBookingCreationRepo)$/, modules: /(?:tripReservations|booking|stay|transport)/i,
    acceptance: 'Create/edit/retry/reload an overnight booking and transport with preserved day, place and attachment IDs; verify current Family governance and stale-session refusal.' },
  { id: 'files', owner: 'B03', groups: /^(filesApi|docsyncApi|storageReclaimApi|backupApi)$/, modules: /(?:tripFiles|privateUploads|familyExport|tripCover)/i,
    acceptance: 'Upload/finalize/download the same private bytes, retry uncertain finalization, reject revoked/other-Family access and preserve references through Trash/restore.' },
  { id: 'expenses', owner: 'B04', groups: /^budgetApi$/, modules: /(?:tripExpenses|expense|cost)/i,
    acceptance: 'Save/reload source currency, amount, participant allocation and receipt links; verify rounding, retried commands, concurrent updates and denied actors.' },
  { id: 'trip_lifecycle', owner: 'B05', groups: /^(tripsApi|tripInviteApi)$/, modules: /(?:tripProposals|tripLifecycle|tripCalendar|tripCopy|tripTrash|tripRecovery|^trips\.|tripTravelers|unsplash)/i,
    acceptance: 'Create/copy/archive/trash/restore/reload with stable linked content and operation receipts; test owner/member/refused actor paths and referenced-media safety.' },
  { id: 'collections', owner: 'B06', groups: /^(collectionsApi|collectionToursApi|tagsApi|categoriesApi)$/, modules: /(?:collection|catalogSave|copyFamilyList)/i,
    acceptance: 'Create/edit/delete/reload collection and place/file associations in the intended Family; verify retained retry, denied actors and reference preservation.' },
  { id: 'packing', owner: 'B07', groups: /^(packingApi|todoApi|nestTodoListOps|useTodoList)$/, modules: /(?:packing|todos|tasks)/i,
    acceptance: 'Exercise item/group/bag/category/list and traveler assignment, retry and cold reload with stable IDs; verify concurrent changes, cancellation and denied actors.' },
  { id: 'settings', owner: 'B08', groups: /^(authApi|adminApi|settingsApi|notificationsApi|inAppNotificationsApi|serviceIdentityApi|oauthApi|configApi|helpApi|searchHelp|useAdmin|useAdminUserActions|usePhotoProviderConnections|savePreviewSettings|useGithubReleases)$/, modules: /(?:auth|profile|personAvatar|familyPreferences|familyMap|familySettings|familyNotification|familyRoster|familyPermission|familyPlaceCategor|membership|feature|identity)/i,
    acceptance: 'Save/reload the specific profile/default/Admin/notification form; enforce current-session, Family role and MFA rules and keep unrelated identity/authority fields unchanged.' },
  { id: 'journey', owner: 'B09', groups: /^(journey.*|tripJournalApi|memoriesApi|airtrailApi|dawarichApi|journalAction)$/, modules: /(?:journey|journal|album)/i,
    acceptance: 'Save/reload journal, album and media entries with stable location/date references; test retry, private signed access, membership revocation and reference-safe cleanup.' },
  { id: 'collaboration', owner: 'B10', groups: /^(collabApi|familyCollabRepo|useVacaySettings|useVacayUserPicker|schoolHolidayCatalogApi|fetchSchoolHolidayRegionOptions)$/, modules: /(?:vacay|collab|poll|chat)/i,
    acceptance: 'Create/edit/retry/reload schedule, note, link, chat and poll changes with scoped participants; verify stale membership and notification destination privacy.' },
  { id: 'planner_routes', owner: 'B11', groups: /^(daysApi|dayNotesApi|placesApi|assignmentsApi|toursApi|tour.*|roadtrip.*|familyRouteWaypointsRepo|familyTourEditorRepo|mapsApi|airportsApi|transitApi|windApi|weatherApi|skiRouteApi|horseRoutesApi|paddle.*|ferratasApi|recordedTrackApi|routeUsageApi|wanderer.*|chargingRepo|googleRouteRepo|useDayBoundaries|useAtlas|useAtlasCountryActions|readAtlas.*|isCountryStillMarked|recordPlacePick|saveAssignmentEndDay|fetchRegionOptions|placeContribApi)$/, modules: /(?:tripPlaces|tripDays|dayNotes|airports|calendarFeed|schedule|nativePlan|nativeArrangement|tripLocation|tripVisit|tripTracks|planner|planLocation|visit|route|tour|catalog|explore)/i,
    acceptance: 'Edit/reorder/retry/reload numbered or dated planner entries and routes with stable references; verify timezone/overnight boundaries, permissions and promised export/feed behavior.' },
  { id: 'sharing', owner: 'B05', groups: /^shareApi$/, modules: /never-match-a-backend-module/,
    acceptance: 'Retain intentional sharing refusal until Family authorization, public-media filtering, expiry and revocation are qualified; do not equate a passing read guard with a public share service.' },
  { id: 'governance', owner: 'S04', groups: /never-match-an-API-group/, modules: /(?:capabilities|tripChangeRequests)/i,
    acceptance: 'Reuse the current permission/proposal boundary for each feature: test permitted direct action or draft/review outcome, stable receipts, stale-session denial and other-Family refusal.' },
  { id: 'official_app', owner: 'A02', groups: /^(nativeAuthApi|healthApi|pushApi)$/, modules: /never-match-a-backend-module/,
    acceptance: 'Deferred official-app qualification: verify real JSON capabilities, authenticated sessions/revocation, device registration and private offline state against the actual upgraded candidate.' },
  { id: 'service_integrations', owner: 'R05', groups: /^(assistantApi|aiApi|aiAdminApi|llmRepo|addonsApi|pluginsApi|plugin.*|bookDesignApi)$/, modules: /never-match-a-backend-module/,
    acceptance: 'Trace the visible provider capability and its required Family service/API first; retain explicit unavailability and defer upstream additions until the parked upgrade is resumed.' },
];
function domainFor(row) {
  const group = row.symbol.split('.')[0];
  return domains.find(d => d.groups.test(group)) ?? domains.find(d => d.modules.test(path.basename(row.file))) ?? null;
}
function decorate(row) {
  const domain = domainFor(row);
  return { ...row, surface: row.file.includes('/integrations/family/legacy/') ? 'retained_legacy_adapter' : 'current_source', domain: domain?.id ?? 'needs_source_trace', delivery_owner: domain?.owner ?? 'B01',
    acceptance_path: domain?.id ?? 'Resolve the exact caller, handler and Family contract before authoring or admitting writes.' };
}
const config = ts.readConfigFile(path.join(root, 'client/tsconfig.json'), ts.sys.readFile);
assert.equal(config.error, undefined, 'Client module-resolution config must be readable');
const moduleOptions = ts.parseJsonConfigFileContent(config.config, ts.sys, path.join(root, 'client')).options;
const resolutionCache = ts.createModuleResolutionCache(root, p => p, moduleOptions);
const requests = [], backend = [];
for (const file of files) {
  const source = readFileSync(path.join(root, file), 'utf8'); sourceDigest.update(file + '\0'); sourceDigest.update(source);
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  parsed.set(file, sf);
}
// Bind the already-parsed source snapshots only. No module execution, library
// loading or dependency expansion is needed to distinguish local declarations.
const bindingOptions = { noLib: true, noResolve: true, allowJs: true,
  target: ts.ScriptTarget.Latest, module: ts.ModuleKind.ESNext };
const bindingHost = ts.createCompilerHost(bindingOptions);
bindingHost.getCurrentDirectory = () => root;
bindingHost.getSourceFile = file => parsed.get(path.relative(root, path.resolve(root, file)).split(path.sep).join('/'));
const bindingProgram = ts.createProgram([...parsed.keys()], bindingOptions, bindingHost);
const bindingChecker = bindingProgram.getTypeChecker();
for (const [file, sf] of parsed) {
  const trustedDeclarations = new Set();
  for (const s of sf.statements) if (ts.isImportDeclaration(s) && s.importClause) {
    if (s.importClause.namedBindings && ts.isNamedImports(s.importClause.namedBindings))
      for (const e of s.importClause.namedBindings.elements) {
        const target = ts.isStringLiteral(s.moduleSpecifier) ? moduleTarget(file, s.moduleSpecifier.text) : null;
        if ((e.propertyName?.text ?? e.name.text) === 'apiClient' && target && /\/api\/(?:client|transport)\.ts$/.test(target))
          trustedDeclarations.add(e);
      }
    if (s.importClause.name && ts.isStringLiteral(s.moduleSpecifier)) {
      const target = moduleTarget(file, s.moduleSpecifier.text);
      if (target && /\/api\/(?:client|transport)\.ts$/.test(target)) trustedDeclarations.add(s.importClause);
    }
  }
  if (/\/api\/(?:client|transport)\.ts$/.test(file))
    for (const s of sf.statements) if (ts.isVariableStatement(s))
      for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === 'apiClient') trustedDeclarations.add(d);
  const isRequestClient = requestClientAlias(ts, bindingChecker, trustedDeclarations);
  function visit(n) {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const operation = n.expression.name.text, base = n.expression.expression.getText(sf), name = literal(n.arguments[0], sf);
      if (isRequestClient(n.expression.expression) && /^(get|post|put|patch|delete|head)$/.test(operation))
        requests.push(decorate({ file, line: line(sf, n), symbol: enclosing(n, sf), method: operation.toUpperCase(), route: routeLiteral(n.arguments[0], sf), route_expression: n.arguments[0]?.getText(sf) ?? null }));
      if (file.startsWith('family-backend/') && ['rpc', 'from', 'invoke'].includes(operation))
        backend.push(decorate({ file, line: line(sf, n), symbol: enclosing(n, sf), operation: operation === 'from' && /\.storage$/.test(base) ? 'storage_bucket' : operation, name, expression: n.arguments[0]?.getText(sf) ?? null }));
    }
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'postMultipart')
      requests.push(decorate({ file, line: line(sf, n), symbol: enclosing(n, sf), method: 'POST', route: routeLiteral(n.arguments[0], sf), route_expression: n.arguments[0]?.getText(sf) ?? null, via: 'multipart' }));
    ts.forEachChild(n, visit);
  }
  visit(sf);
}
// Run the existing pure guard in a fixed production-profile scenario. Only its
// environmental imports are replaced; no handler, SDK, HTTP or DB is invoked.
const guardPath = 'client/src/integrations/family/coreHttpsPlannerPackingBoundary.ts';
const guardSource = readFileSync(path.join(root, guardPath), 'utf8');
const subject = 'https://family-inventory.invalid', scopedTrip = '00000000-0000-4000-8000-000000000001';
const compiled = ts.transpileModule(guardSource.replaceAll('import.meta.env.VITE_SUPABASE_URL', JSON.stringify(subject)), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
class Refusal extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
const imports = {
  '@family/backend/supabase/personAvatars': { FAMILY_AVATAR_BUCKET: 'family', SIGNED_URL_EXPIRES_SEC: 300 },
  '@family/backend/supabase/tripCovers': { TRIP_COVER_PATH: /^unused-in-rpc-probes$/, TRIP_COVER_SIGN_SECONDS: 300 },
  './coreHttpsPlannerPackingProfile': { coreHttpsCombinedProfileEnabled: () => true, coreHttpsPlannerPackingProfileEnabled: () => true },
  './corePrimaryProfile': { primaryCoreMode: () => 'write' },
  './errors': { FamilyApiError: Refusal },
  './routePlanningPreview': { hostedRoadtripToursTripId: () => scopedTrip, isHostedMexicoPreview: () => false, routePlanningPreviewTripId: () => null },
};
const exports = {};
vm.runInNewContext(compiled, { exports, require: id => { assert.ok(Object.hasOwn(imports, id), 'Review a new guard import before inventory execution'); return imports[id]; }, URL, Request, window: { location: { origin: 'https://inventory-site.invalid' } } }, { timeout: 1000 });
for (const row of requests) {
  if (!row.route?.startsWith('/')) { row.frontend_gate = 'symbolic_route_requires_trace'; continue; }
  const sample = row.route.replace(/\$\{.*?\}/g, 'inventory-id').split('?')[0];
  try { exports.assertCoreHttpsPlannerPackingRequest({ method: row.method, pathname: sample }); row.frontend_gate = 'passes_frontend_guard_only'; }
  catch (e) { assert.equal(e.code, 'family_core_scope'); row.frontend_gate = 'held_by_production_write_scope'; }
}
// Include names passed through dynamic backend adapters: a source declaration
// is a trace anchor, not proof that a function is installed or callable.
const sqlFiles = execFileSync('git', ['ls-files', '-z', 'supabase/migrations'], { cwd: root, encoding: 'utf8' }).split('\0').filter(n => n.endsWith('.sql')).sort();
const sqlDigest = createHash('sha256'), declarations = new Map();
for (const file of sqlFiles) {
  const source = readFileSync(path.join(root, file), 'utf8'); sqlDigest.update(file + '\0'); sqlDigest.update(source);
  for (const match of source.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:(?:public|family_auth)\.)?([a-z_][a-z0-9_]*)\s*\(/gi))
    declarations.set(match[1], { file, line: source.slice(0, match.index).split('\n').length });
}
const rpcRefs = new Map();
for (const [file, sf] of parsed) if (file.startsWith('family-backend/')) {
  function visit(n) {
    if (ts.isStringLiteralLike(n) && declarations.has(n.text)) {
      const rows = rpcRefs.get(n.text) ?? [];
      rows.push({ file, line: line(sf, n), symbol: enclosing(n, sf) }); rpcRefs.set(n.text, rows);
    }
    ts.forEachChild(n, visit);
  }
  visit(sf);
}
const rpcNames = [...new Set([...rpcRefs.keys(), ...backend.filter(r => r.operation === 'rpc' && r.name).map(r => r.name)])].sort();
const rpcGate = exports.coreHttpsPlannerPackingFetch(async () => true);
const rpcInventory = [];
for (const name of rpcNames) {
  let admission;
  try { await rpcGate(subject + '/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify({ p_trip_id: scopedTrip }) }); admission = 'passes_frontend_guard_only'; }
  catch (e) { assert.equal(e.code, 'family_core_scope'); admission = 'held_by_production_write_scope'; }
  rpcInventory.push({ name, frontend_gate: admission, source_declaration: declarations.get(name) ?? null, references: rpcRefs.get(name) ?? [], schema_installation_verified: false });
}
// References are syntactic call/property references. Do not call these runtime
// reachability or qualified user flows, and do not count API declarations as UI.
const apiDefinition = r => r.file.includes('/api/');
const symbolKey = (file, symbol) => file + '\0' + symbol;
const symbols = new Set(requests.filter(apiDefinition).map(r => symbolKey(r.file, r.symbol)));
const references = new Map();
function moduleTarget(file, specifier) {
  const resolved = ts.resolveModuleName(specifier, path.join(root, file), moduleOptions, ts.sys, resolutionCache).resolvedModule;
  return resolved ? path.relative(root, resolved.resolvedFileName).split(path.sep).join('/') : null;
}
const exportCache = new Map();
function exportedTarget(file, symbol, trail = new Set()) {
  const key = symbolKey(file, symbol);
  if (symbols.has(key)) return { key, file, symbol };
  if (exportCache.has(key)) return exportCache.get(key);
  if (trail.has(key) || trail.size > 16) return null;
  const sf = parsed.get(file);
  if (!sf) return null;
  const [name, ...rest] = symbol.split('.'), found = new Map();
  for (const n of sf.statements) {
    if (!ts.isExportDeclaration(n) || !n.moduleSpecifier || !ts.isStringLiteral(n.moduleSpecifier)) continue;
    const target = moduleTarget(file, n.moduleSpecifier.text);
    if (!target) continue;
    let nextName = name;
    if (n.exportClause) {
      if (!ts.isNamedExports(n.exportClause)) continue;
      const entry = n.exportClause.elements.find(e => e.name.text === name);
      if (!entry) continue;
      nextName = entry.propertyName?.text ?? entry.name.text;
    }
    const result = exportedTarget(target, [nextName, ...rest].join('.'), new Set([...trail, key]));
    if (result) found.set(result.key, result);
  }
  const result = found.size === 1 ? [...found.values()][0] : null;
  exportCache.set(key, result); return result;
}
for (const [file, sf] of parsed) if (!apiDefinition({ file }) && file.startsWith('client/')) {
  const aliases = new Map();
  for (const s of sf.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier) || !s.importClause?.namedBindings) continue;
    const target = moduleTarget(file, s.moduleSpecifier.text);
    if (!target) continue;
    if (!target.includes('/api/')) continue;
    if (ts.isNamedImports(s.importClause.namedBindings)) {
      for (const e of s.importClause.namedBindings.elements)
        aliases.set(e.name.text, { target, name: e.propertyName?.text ?? e.name.text, namespace: false });
    } else if (ts.isNamespaceImport(s.importClause.namedBindings)) {
      aliases.set(s.importClause.namedBindings.name.text, { target, namespace: true });
    }
  }
  function record(parts, n) {
    const entry = aliases.get(parts[0]);
    if (!entry) return;
    const symbol = (entry.namespace ? parts.slice(1) : [entry.name, ...parts.slice(1)]).join('.');
    const resolved = exportedTarget(entry.target, symbol);
    if (resolved) {
      const refs = references.get(resolved.key) ?? [];
      refs.push({ file, line: line(sf, n), import_target: entry.target, declaration_target: resolved.file }); references.set(resolved.key, refs);
    }
  }
  function visit(n) {
    if (ts.isPropertyAccessExpression(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.expression === n))
      record(n.getText(sf).split('.'), n);
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) record([n.expression.text], n.expression);
    ts.forEachChild(n, visit);
  }
  visit(sf);
}
for (const row of requests) if (apiDefinition(row)) {
  const refs = references.get(symbolKey(row.file, row.symbol)) ?? [];
  row.static_reference_count = refs.length; row.static_references = refs.slice(0, 8); row.references_truncated = refs.length > 8;
}
// Regression witnesses for default-import native paths and same-named exports.
assert.ok(requests.some(r => r.file === 'client/src/integrations/family/observedBookingEditor.ts' && r.method === 'GET' && r.route === '/trips/${trip}/family/booking-details/${booking}'));
assert.ok(requests.some(r => r.file === 'client/src/integrations/family/observedBookingEditor.ts' && r.method === 'POST'));
const currentBookingCreate = requests.find(r => r.file === 'client/src/api/client.ts' && r.symbol === 'reservationsApi.create');
const legacyBookingCreate = requests.find(r => r.file === 'client/src/integrations/family/legacy/api/planner.ts' && r.symbol === 'reservationsApi.create');
assert.ok(currentBookingCreate.static_references.some(r => r.file === 'client/src/repo/reservationRepo.ts'));
assert.ok(currentBookingCreate.static_references.every(r => r.import_target === currentBookingCreate.file && !r.file.includes('/legacy/')));
assert.ok(legacyBookingCreate.static_references.some(r => r.file === 'client/src/integrations/family/legacy/store/slices/reservationsSlice.ts'));
assert.ok(legacyBookingCreate.static_references.every(r => r.declaration_target === legacyBookingCreate.file));
const tracePath = 'docs/family-integration/baseline-workflow-traces.json';
const traceBody = readFileSync(path.join(root, tracePath), 'utf8');
const trace = JSON.parse(traceBody);
assert.equal(trace.format, 'family-baseline-workflow-traces-v1');
assert.equal(new Set(trace.workflows.map(w => w.id)).size, trace.workflows.length);
for (const ref of Object.values(trace.source_anchors)) {
  const source = readFileSync(path.join(root, ref.file), 'utf8');
  assert.equal(sha(source), ref.sha256, 'Reviewed trace source changed: ' + ref.file);
  assert.equal(source.slice(0, source.indexOf(ref.anchor)).split('\n').length, ref.line);
  assert.ok(source.includes(ref.anchor), 'Reviewed anchor is missing: ' + ref.file);
}
for (const observation of [trace.local_regression_observation, ...(trace.additional_regression_observations ?? [])]) {
  assert.equal(observation.failed, 0, 'A reviewed regression run must have no failures');
  assert.equal(observation.skipped, 0, 'Skipped fixtures are not qualified regressions');
  assert.equal(observation.suites.reduce((n, suite) => n + suite.passed, 0), observation.passed);
  if (observation.source_commit !== undefined)
    assert.match(observation.source_commit, /^[0-9a-f]{40}$/, 'Historical regression source needs an exact local commit');
  for (const suite of observation.suites) {
    const source = observation.source_commit
      ? execFileSync('git', ['show', observation.source_commit + ':' + suite.file], { cwd: root })
      : readFileSync(path.join(root, suite.file));
    assert.equal(sha(source), suite.sha256, 'Recorded regression fixture changed: ' + suite.file);
  }
}
for (const workflow of trace.workflows) {
  // B01 owns transport helpers and auxiliary declarations outside product domains.
  assert.ok(workflow.owner === 'B01' || domains.some(d => d.owner === workflow.owner), 'Workflow must have a known delivery owner');
  for (const id of [...workflow.UI_anchors, ...workflow.dispatch_anchors, ...(workflow.backend.anchors ?? [])])
    assert.ok(Object.hasOwn(trace.source_anchors, id), 'Unreviewed workflow source anchor');
  assert.ok((workflow.api_variants ?? []).every(v => workflow.api_declarations.includes(v.symbol)), 'Variant must belong to a reviewed API property');
  for (const symbol of workflow.api_declarations) {
    const module = workflow.api_module ?? 'client/src/api/client.ts';
    const rows = requests.filter(r => r.file === module && r.symbol === symbol && r.surface === 'current_source');
    const variants = workflow.api_variants?.filter(v => v.symbol === symbol);
    checkedDeclarationVariants(rows, variants?.length ? variants : undefined);
    for (const row of rows) {
      assert.equal(row.delivery_owner, workflow.owner, 'Reviewed declaration owner must match its domain');
      row.reviewed_workflow_traces = [...(row.reviewed_workflow_traces ?? []), workflow.id];
    }
  }
}
// Reviewed groups must cover each promised declaration exactly once, including
// separate modules; a same-named retained export cannot satisfy this witness.
for (const coverage of trace.declaration_coverage ?? []) {
  const declarations = requests.filter(r => r.file === coverage.module && coverage.groups.includes(r.symbol.split('.')[0]));
  assert.equal(declarations.length, coverage.expected_count, 'Reviewed declaration group changed');
  for (const row of declarations) {
    assert.equal(row.delivery_owner, coverage.owner);
    assert.equal(row.reviewed_workflow_traces?.length, 1, 'Each covered declaration needs exactly one reviewed workflow: ' + row.symbol);
  }
}
// Once the current declaration pass is complete, a new helper/group cannot
// silently bypass the reviewed domain manifests. Raw network calls stay separate.
if (trace.current_source_declarations_complete === true) {
  for (const row of requests.filter(r => r.surface === 'current_source'))
    assert.equal(row.reviewed_workflow_traces?.length, 1, 'Unreviewed current source request: ' + row.file + ':' + row.line);
}
const nativeProtocolGates = [];
for (const protocol of trace.native_protocols) {
  assert.ok(trace.workflows.some(w => w.id === protocol.workflow));
  assert.ok(protocol.anchors.every(id => Object.hasOwn(trace.source_anchors, id)));
  const gates = {};
  for (const method of protocol.methods) {
    try { exports.assertCoreHttpsPlannerPackingRequest({ method, pathname: protocol.route.replace(/:[a-z]+/g, 'inventory-id') }); gates[method] = 'passes_frontend_guard_only'; }
    catch (e) { assert.equal(e.code, 'family_core_scope'); gates[method] = 'held_by_production_write_scope'; }
  }
  const RPCs = [];
  for (const name of protocol.RPCs) {
    let gate;
    try { await rpcGate(subject + '/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify({ p_trip_id: scopedTrip }) }); gate = 'passes_frontend_guard_only'; }
    catch (e) { assert.equal(e.code, 'family_core_scope'); gate = 'held_by_production_write_scope'; }
    RPCs.push({ name, frontend_gate: gate });
  }
  nativeProtocolGates.push({ ...protocol, frontend_gates: gates, RPCs });
}
const count = (rows, key) => Object.fromEntries([...new Set(rows.map(r => r[key]))].sort().map(k => [k, rows.filter(r => r[key] === k).length]));
const reviewedDeclarations = new Set(requests.filter(r => r.reviewed_workflow_traces?.length)
  .map(r => JSON.stringify([r.file, r.line, r.symbol, r.method, r.route_expression, r.via ?? 'api_client'])));
const networkPath = 'docs/family-integration/baseline-network.json';
const networkBody = readFileSync(path.join(root, networkPath), 'utf8');
const network = JSON.parse(networkBody);
assert.equal(network.format, 'family-baseline-network-inventory-v1');
const data = {
  format: 'family-baseline-workflow-inventory-v2', scope: 'B01a–B01c source preparation: request/backend declarations, exact current request workflow traces, frontend-gate scenario, and separate direct-network/runtime-boundary review. Named/default imports, re-exports and literal const paths are traced without executing helpers. No production execution or full-flow acceptance.',
  production_profile_scenario: { profile: 'primary-core-production-v1', mode: 'write', authenticated_source: 'mocked environment only', Mexico_preview: false, roadtrip_trip_scope: 'synthetic exact-match fixture', permissions_verified: false },
  source: { generator: { file: 'scripts/family/inventory-baseline-workflows.mjs', sha256: sha(readFileSync(fileURLToPath(import.meta.url))) }, analyzer_modules: ['scripts/family/source-request-aliases.mjs','scripts/family/source-workflow-declarations.mjs'].map(file => ({file,sha256:sha(readFileSync(path.join(root,file)))})), typescript_version: ts.version, client_and_backend_files: files.length, client_and_backend_digest: sourceDigest.digest('hex'), migration_files: sqlFiles.length, migration_digest: sqlDigest.digest('hex'), guard: { file: guardPath, sha256: sha(guardSource) }, reviewed_workflow_trace: { file: tracePath, sha256: sha(traceBody) } },
  summary: { request_call_sites: requests.length, backend_call_sites: backend.length, referenced_RPC_names: rpcNames.length, surface_call_sites: count(requests, 'surface'), current_source_gates: count(requests.filter(r => r.surface === 'current_source'), 'frontend_gate'), retained_legacy_gates: count(requests.filter(r => r.surface === 'retained_legacy_adapter'), 'frontend_gate'), methods: count(requests, 'method'), request_gates: count(requests, 'frontend_gate'), request_delivery_owners: count(requests, 'delivery_owner'), backend_operations: count(backend, 'operation'), RPC_gates: count(rpcInventory, 'frontend_gate'), declared_actions_with_static_references: requests.filter(r => r.static_reference_count > 0).length },
  domains: domains.map(({ groups, modules, ...d }) => ({ ...d, observed_backend_tables: [...new Set(backend.filter(r => r.domain === d.id && r.operation === 'from' && r.name).map(r => r.name))].sort(), observed_backend_modules: [...new Set(backend.filter(r => r.domain === d.id).map(r => r.file))].sort(), schema_trace_status: 'Observed literal adapter table references only; RPC relation/constraint and per-action verification remain required.', permission_check: 'Live current session, linked Person, active same-Family membership, permitted action/role and required MFA; enforce on the backend, including direct API access.', frontend_handler: 'client/src/integrations/family/applicationHandler.ts', reload_path: 'Re-read the canonical Family state after committed response and cold browser restart; preserve original operation identity after uncertain replies.' })),
  requests, backend_call_sites: backend, backend_RPCs: rpcInventory, reviewed_workflow_traces: { file: tracePath, workflow_groups: trace.workflows.length, API_declarations: reviewedDeclarations.size, native_protocols: nativeProtocolGates, source_anchor_count: Object.keys(trace.source_anchors).length },
  reviewed_direct_network: { file: networkPath, sha256: sha(networkBody), summary: network.summary, qualification: 'Separate syntactic direct-call and source-bound runtime review. Import paths are potential module linkage, not executed functions or accepted product flows.' },
  remaining: ['Implement and qualify the concrete missing support recorded in the B02–B11 workflow traces, starting with booking/transport/stay commands and original-operation recovery.', 'Exercise the real baseline UI and PostgreSQL/Storage/Edge boundaries before feature admission; local source/guard checks do not complete those flows.', 'Retain A02 native-client and R05 upstream-service acceptance as deferred work; SDK internals, dynamic delegates and renderer-generated networking are outside the direct-call count.'],
  limitations: ['A passing frontend guard does not establish a handler, permission, callable database object or working flow.', 'A blocked declaration may have a separately admitted Family-native UI path (notably New Trip and packing).', 'String references to SQL declarations do not prove applied schema state, latest overload identity or runtime callability.', 'Static references resolve actual named and namespace import targets, including explicit/star re-exports and retained legacy modules. They are syntactic source references, not proven bundle reachability; runtime aliases and dynamic object access remain unproven.', 'Retained legacy adapter declarations are counted separately by surface; request call-site counts are not unique features or missing-feature counts. The generic postMultipart transport is not an endpoint.', 'Raw fetch calls are not part of the apiClient/postMultipart request count. The separate direct-network inventory records its exact syntactic scope and excludes aliases, dependency callbacks, SDK/native internals and browser-generated networking.', 'No active release input, staged artifact, security gate, database, Auth, Edge, QA account or deployment is changed by this generator.'],
};
assert.equal(data.summary.request_call_sites, Object.values(data.summary.request_gates).reduce((a, b) => a + b, 0));
assert.ok(requests.every(r => r.delivery_owner && r.acceptance_path));
assert.ok(requests.some(r => r.symbol === 'tripsApi.create' && r.frontend_gate === 'held_by_production_write_scope'));
assert.ok(rpcInventory.some(r => r.name === 'get_my_auth_bootstrap' && r.frontend_gate === 'passes_frontend_guard_only'));
const serialized = JSON.stringify(data, null, 2) + '\n';
if (process.argv.includes('--check')) assert.equal(readFileSync(output, 'utf8'), serialized, 'Regenerate the source inventory after source changes');
else writeFileSync(output, serialized);
console.log(JSON.stringify({ inventory: path.relative(root, output), ...data.summary, check_only: process.argv.includes('--check') }));
