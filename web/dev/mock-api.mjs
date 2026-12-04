// Local mock of the API for UI work, with sample data for every module (see seed.mjs). Zero Catalyst requests: the free plan has a
// small monthly allowance (docs/REQUEST_BUDGET.md). Changes you make live in memory only; restart to get the sample data back.
// Run:  node dev/mock-api.mjs   (port 3100; `npm run dev` proxies /server to it)
// See another role:  MOCK_ROLES=installer node dev/mock-api.mjs   (any of: admin, project_manager, fab_manager, install_coordinator,
//   second_ic, installer, fab_worker, workshop, viewer; or several, comma separated)
import http from 'node:http';
import * as S from './seed.mjs';
import { createRequire } from 'node:module';
// The real email templates (lib/domain/notifications.js), so Admin > Emails lists and previews the emails the server sends.
const N = createRequire(import.meta.url)('../../lib/domain/notifications.js');
// The real completion formula (quoted hours), for the design percentage on the job page.
const C = createRequire(import.meta.url)('../../lib/domain/completion.js');

const { day } = S;
let roles = (process.env.MOCK_ROLES || 'admin').split(',');
let isAdmin = roles.includes('admin');
let isManager = roles.some((r) => ['admin', 'project_manager', 'fab_manager', 'install_coordinator'].includes(r));
const TODAY = day(0);
// who you are in the sample data, by role
const ME_BY_ROLE = { admin: '501', project_manager: '502', fab_manager: '504', install_coordinator: '510', second_ic: '506', installer: '508', fab_worker: '507', workshop: '509', viewer: '501' };
let ME = ME_BY_ROLE[roles[0]] || '501';
/** Dev only: switch role (and person) without a restart, so one job can pass between roles: POST /__mock/role {"roles":"installer","person":"511"}. */
const setRole = (list, person) => { roles = String(list).split(','); isAdmin = roles.includes('admin'); isManager = roles.some((r) => ['admin', 'project_manager', 'fab_manager', 'install_coordinator'].includes(r)); ME = person ? String(person) : ME_BY_ROLE[roles[0]] || '501'; return { roles, person: ME }; };
let nextId = 9000;
const taskMoves = []; // stage moves made in this run, newest last, for the task history
const id = () => String(++nextId);
const now = () => new Date().toISOString();
const fullName = (p) => `${p.first_name} ${p.last_name || ''}`.trim();
const jobById = (i) => S.jobs.find((j) => j.ROWID === String(i));
const taskById = (i) => S.tasks.find((t) => t.ROWID === String(i));

const isOpen = (t) => !['Completed', 'Cancelled', 'Complete - Not Used', 'Approved & Completed'].includes(t.stage);
const isLate = (t) => isOpen(t) && t.required_finish && t.required_finish < TODAY;
/** Same messages as lib/domain/taskRules.js readinessProblem: Scheduled needs a date and a team leader, design Assigned needs a designer. */
/** Stage buttons, plus Close (Completed) for a manager on External Install or Print Only, as lib/domain/taskRules.js stageOptions. */
// The real stage rules (lib/domain/stages.js, taskRules.js), by task type, role and whether I am on the task, as the server.
const STAGES = createRequire(import.meta.url)('../../lib/domain/stages.js');
const RULES = createRequire(import.meta.url)('../../lib/domain/taskRules.js');
const SW = createRequire(import.meta.url)('../../lib/domain/swms.js');
const links = (t) => t.assignees.map(([p, role]) => ({ person_id: p, assignee_role: role }));
const taskStages = (t) => RULES.stageOptions(t, { roles, isAssignee: t.assignees.some(([p]) => p === ME) });
const taskView = (t) => ({ ROWID: t.ROWID, job_id: t.job_id, parent_id: t.parent_id ?? null, parent_or_sub: t.parent_or_sub ?? null, task_type: t.task_type, name: t.name, kind: t.kind, stage: t.stage, quoted_hours: t.quoted_hours, booked_hours: t.booked_hours, scheduled_date: t.scheduled_date, required_finish: t.required_finish, description: t.description, notes: t.notes ?? '', swms_id: t.swms_id, sub_stage: t.sub_stage ?? null, ...Object.fromEntries(TASK_FORM_COLS.map((k) => [k, t[k] ?? null])), ds: t.ds ?? {}, nextStages: taskStages(t) });
// The Creator DS task form (lib/services/tasks.js updateInput): its own columns, and the DS-only fields in ds (task.ds_extra).
const TASK_FORM_COLS = ['pm_id', 'group_description', 'quote_id', 'crm_deal_id', 'workdrive_url', 'workdrive_folder_id', 'sign_group_id', 'cost_type', 'fab_manager_id', 'site_id', 'proposed_hours', 'spec', 'repeat_rule', 'start_at', 'finish_at', 'swms_status'];
const mine = (t) => t.assignees.some(([p]) => p === ME);
const myTasks = () => S.tasks.filter((t) => isOpen(t) && (isManager ? mine(t) || false : mine(t)));

const kpisFor = (jobId) => {
	const out = {};
	for (const type of ['design', 'fabrication', 'install']) {
		const list = S.tasks.filter((t) => t.job_id === jobId && t.task_type === type);
		const done = list.filter((t) => !isOpen(t)).length;
		out[type] = { total: list.length, open: list.length - done, overdue: list.filter(isLate).length, percent: list.length ? Math.round((done / list.length) * 100) : 0 };
	}
	return out;
};

const week = () => { const d = new Date(); const dow = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - dow); return Array.from({ length: 7 }, (_, i) => new Date(d.getTime() + i * 864e5).toISOString().slice(0, 10)); };
const days = week();
const cell = (fab = 0, install = 0, workshop = 0, design = 0, unbilled = 0) => ({ fab, install, workshop, design, other: 0, unbilled, final: fab + install + workshop + design });
const sum = (cells) => cells.reduce((a, c) => ({ fab: a.fab + c.fab, install: a.install + c.install, workshop: a.workshop + c.workshop, design: a.design + c.design, other: 0, unbilled: a.unbilled + c.unbilled, final: a.final + c.final }), cell());
/** Sample pay split per person: each day's hours as a weekday shift (8 h single, 2 h x1.5, the rest x2); one person booked plain hours. */
const payOf = (cells, plain) => { const p = { single: 0, x1_5: 0, x2: 0, noTimes: 0 }; for (const c of cells) { const h = c.fab + c.install + c.workshop + c.design + c.other; if (plain) p.noTimes += h; else { p.single += Math.min(h, 8); p.x1_5 += Math.min(Math.max(h - 8, 0), 2); p.x2 += Math.max(h - 10, 0); } } return p; };
const sumPay = (list) => list.reduce((t, p) => ({ single: t.single + p.single, x1_5: t.x1_5 + p.x1_5, x2: t.x2 + p.x2, noTimes: t.noTimes + p.noTimes }), { single: 0, x1_5: 0, x2: 0, noTimes: 0 });
const hoursRows = () => {
	const rows = [
		['506', { [days[0]]: cell(8), [days[1]]: cell(8.5), [days[2]]: cell(8, 0, 0, 0, 1) }, 62],
		['507', { [days[0]]: cell(7.5), [days[1]]: cell(8), [days[3]]: cell(6) }, 55],
		['508', { [days[0]]: cell(0, 9), [days[1]]: cell(0, 9.5), [days[2]]: cell(0, 4) }, 64],
		['509', { [days[0]]: cell(0, 0, 8), [days[1]]: cell(0, 0, 8) }, 48],
		['512', { [days[1]]: cell(0, 0, 0, 6) }, 70],
	].map(([pid, d, rate]) => { const totals = sum(Object.values(d)); return { personId: pid, name: S.nameOf(pid), days: d, totals, pay: payOf(Object.values(d), pid === '512'), labourCost: Math.round(totals.final * rate * 100) / 100 }; });
	return isManager ? rows : rows.filter((r) => r.personId === ME).map(({ labourCost, ...r }) => r);
};
const hoursReport = () => { const rows = hoursRows(); return { weekStart: days[0], days, rows, totals: sum(rows.map((r) => r.totals)), pay: sumPay(rows.map((r) => r.pay)), truncated: false, period: { start: days[0], end: day(13 - ((new Date().getUTCDay() + 6) % 7)) } }; };

const board = (type) => {
	const stages = type === 'design' ? ['To be Assigned', 'In Progress', 'Manager Review', 'Completed'] : ['Awaiting Scheduling', 'Scheduled', 'In Progress', 'Manager Review', 'On Hold', 'Completed'];
	const list = S.tasks.filter((t) => t.task_type === type && (isManager || mine(t)));
	return { type, truncated: false, columns: stages.map((stage) => { const items = list.filter((t) => t.stage === stage).map((t) => ({ ROWID: t.ROWID, name: t.name, job_id: t.job_id, kind: t.kind, scheduled_date: t.scheduled_date, required_finish: t.required_finish, overdue: !!isLate(t) })); return { stage, items, count: items.length, overdueCount: items.filter((i) => i.overdue).length }; }) };
};

const tilesFor = (role) => {
	const open = S.tasks.filter(isOpen);
	const fab = open.filter((t) => t.task_type === 'fabrication');
	const inst = open.filter((t) => t.task_type === 'install' && t.kind !== 'External Install');
	const by = (list, s) => list.filter((t) => t.stage === s).length;
	const my = open.filter(mine);
	const rows = {
		project_manager: [['My open jobs', S.jobs.filter((j) => j.pm_id === ME && !j.stage.startsWith('Completed')).length], ['My open install tasks', my.filter((t) => t.task_type === 'install').length], ['My open design tasks', my.filter((t) => t.task_type === 'design').length], ['All open fab tasks', fab.length]],
		fab_manager: [['Open fab tasks', fab.length], ['Awaiting scheduling', by(fab, 'Awaiting Scheduling')], ['Scheduled', by(fab, 'Scheduled')], ['In progress', by(fab, 'In Progress')], ['Manager review', by(fab, 'Manager Review')], ['Overdue fab tasks', fab.filter(isLate).length]],
		install_coordinator: [['Open install tasks', inst.length], ['Awaiting scheduling', by(inst, 'Awaiting Scheduling')], ['Scheduled', by(inst, 'Scheduled')], ['Overdue install tasks', inst.filter(isLate).length]],
		second_ic: [['My open fab tasks', my.filter((t) => t.task_type === 'fabrication').length], ['My tasks today', my.filter((t) => t.scheduled_date === TODAY).length], ['My hours last week', 41.5]],
		installer: [['My tasks today', my.filter((t) => t.scheduled_date === TODAY).length], ['My open install tasks', my.filter((t) => t.task_type === 'install').length]],
		fab_worker: [['Hours not filled in', 3], ['Hours not filled (workshop)', 1], ['My tasks today', my.filter((t) => t.scheduled_date === TODAY).length], ['My open fab tasks', my.filter((t) => t.task_type === 'fabrication').length]],
		workshop: [['Open workshop tasks', open.filter((t) => t.kind === 'Workshop').length], ['My open tasks', my.length], ['Equipment overdue for checks', S.equipment.filter((e) => e.overdue).length]],
	}[role] || [];
	return rows.map(([label, value], i) => ({ key: ['hours_not_filled', 'hours_not_filled_workshop'][i] && role === 'fab_worker' ? ['hours_not_filled', 'hours_not_filled_workshop'][i] : `${role}_${i}`, label, value }));
};

const issueView = (i) => ({ ...i, nextStatuses: S.issueNext(i.issue_status) });
const issueBoard = () => {
	const departments = ['Install', 'Civic Billboards', 'Workshop', 'Management', 'VT/Digital Screens'];
	const counts = Object.fromEntries(departments.map((d) => { const l = S.issues.filter((i) => i.department === d); const c = (s) => l.filter((i) => i.issue_status === s).length; const sts = ['To Be discussed', 'To Be Quoted', 'Quoted', 'Quote Sent', 'In Progress', 'On Hold', 'Completed']; return [d, { ...Object.fromEntries(sts.map((x) => [x, c(x)])), openTotal: l.filter((i) => i.issue_status !== 'Completed').length }]; }));
	return { departments, counts, truncated: false };
};
const issueHistory = [];

/** compliance_item.meta.ds as lib/services/compliance.js keeps it: a null or empty value clears the key. */
const compDs = (c, b) => { if (b.ds_extra) { c.ds = { ...(c.ds || {}) }; for (const [k, v] of Object.entries(b.ds_extra)) { if (v === null || v === '' || (Array.isArray(v) && !v.length)) delete c.ds[k]; else c.ds[k] = v; } } if (b.is_active !== undefined) c.isActive = b.is_active; return c; };
const complianceView = (c) => {
	const t = S.complianceTypes.find((x) => x.id === c.typeId);
	const daysLeft = c.expiryDate ? Math.round((new Date(c.expiryDate) - new Date(TODAY)) / 864e5) : null;
	const person = c.personId ? S.nameOf(c.personId) : null;
	const company = c.companyId ? S.companies.find((x) => x.id === c.companyId) : null;
	return { isActive: c.isActive !== false, ds: c.ds ?? {}, id: c.id, kind: t ? t.kind : 'ticket', typeId: c.typeId, typeName: t ? t.name : null, personId: c.personId, personName: person, companyId: c.companyId, companyName: company ? company.name : null, referenceNo: c.referenceNo || '', issueDate: c.issueDate || null, expiryDate: c.expiryDate, daysLeft, status: S.complianceStatus(c.expiryDate), doNotContact: c.doNotContact || { worker: false, managers: false } };
};
const complianceDash = () => {
	const counts = {};
	for (const c of S.complianceItems) {
		const v = complianceView(c); if (!v.expiryDate) continue;
		const k = (counts[v.kind] = counts[v.kind] || { overdue: 0, today: 0, expiring: 0 });
		if (v.daysLeft < 0) k.overdue += 1; else if (v.daysLeft === 0) k.today += 1; else if (v.status === 'Expiring') k.expiring += 1; // the same rule as the chip
	}
	return { today: TODAY, activeOnly: true, counts, workers: { ve: S.people.filter((p) => p.is_active && p.person_kind === 'staff').length, other: S.people.filter((p) => p.is_active && p.person_kind !== 'staff').length }, truncated: false };
};

const swmsList = () => S.swms.map((s) => { const t = taskById(s.taskId); const job = jobById(s.jobId); return { id: s.id, status: s.status, jobId: s.jobId, jobName: job ? job.name : null, siteAddress: s.siteAddress, onSite: t ? t.scheduled_date : null, progress: { pm: !!s.signoff.pm, tl: !!s.signoff.tl, crewSigned: s.declarations.length, crewTotal: t ? t.assignees.length : 0 }, task: t ? { id: t.ROWID, name: t.name, stage: t.stage } : null }; });
const swmsView = (s) => ({ id: s.id, jobId: s.jobId, status: s.status, pcbu: s.pcbu, siteAddress: s.siteAddress, workActivity: s.workActivity || '', ppe: s.ppe, hazards: s.hazards || [], tasks: s.tasks, declarations: s.declarations, signoff: s.signoff, workManagerId: s.workManagerId ?? null, ds: s.ds ?? {} });

const checklistView = (c) => {
	const answered = Object.keys(c.answers).length;
	const total = S.checklistDefinition.sections.flatMap((s) => s.questions).filter((q) => !q.showIf).length;
	const next = S.checklistDefinition.sections.flatMap((s) => s.questions).find((q) => !q.showIf && c.answers[q.key] === undefined) || null;
	return { checklist: { id: c.id, taskId: c.taskId, phase: c.phase, status: c.status, role: c.role, hours: c.hours }, definition: S.checklistDefinition, answers: c.answers, progress: { total, answered: Math.min(answered, total), percent: Math.round((Math.min(answered, total) / total) * 100), missing: [], issues: [], canComplete: answered >= total }, next };
};

const templates = Object.keys(N.TEMPLATE_INFO).map((name) => ({ name, label: N.TEMPLATE_INFO[name].label, placeholders: N.placeholdersOf(name), override: null }));
let settings = { workshop_job_id: '1001', pay_period: { start_date: days[0], length_days: 14 }, issue_routing: { Install: { manager_id: '502' } }, expiry_reminder_days: [30, 7, 0], pcbu_defaults: { Name: 'Visual Exposure Pty Ltd', Address: '532 Somerville Road, Sunshine West VIC 3020', Phone: '03 9311 5722' }, hours_report_recipients: ['501', '502'], hours_cutoff_date: null };

const equipmentHistory = [];
const profiles = {}; // personal details saved through PATCH /people/:id/profile
const CHEM_KEYS = { name: 'name', location_id: 'locationId', sds_url: 'sdsUrl', review_date: 'reviewDate', stock: 'stock', unit: 'unit', hazard_class: 'hazardClass', supplier: 'supplier' };
const chemPatch = (c, b) => { for (const [k, v] of Object.entries(CHEM_KEYS)) if (b[k] !== undefined) c[v] = b[k]; c.locationName = c.locationId ? (S.locations.find((l) => l.id === c.locationId) || {}).name || null : null; c.sdsMissing = !c.sdsUrl; return c; };
// The permission matrix is role -> area -> grant, the same built-in defaults as the server (lib/authz.js).
// It was area -> role here before, so the Admin > Permissions role list showed area names ("jobs", "tasks").
const { ROLE_LABELS } = createRequire(import.meta.url)('../../lib/config.js');
const AUTHZ = createRequire(import.meta.url)('../../lib/authz.js');
const ROLLUP = createRequire(import.meta.url)('../../lib/domain/rollup.js');
const JOB_TASK_DONE = ['Completed', 'Approved & Completed', 'Complete - Not Used', 'Cancelled'];
const jobMoves = (job) => (AUTHZ.can(roles, 'jobs', 'edit').allowed ? ROLLUP.jobStageMoves(job.stage, { openTasks: S.tasks.filter((t) => t.job_id === job.ROWID && !JOB_TASK_DONE.includes(t.stage)).length, isAdmin }) : []);
let authz = { matrix: structuredClone(AUTHZ.DEFAULT_MATRIX), customised: false, version: 0 };
// Company-wide dashboard, as the server decides it (lib/services/dashboard.js): jobs and tasks both seen in full. Viewers and second ICs get it too.
const seesAll = roles.some((r) => r === 'admin' || ['jobs', 'tasks'].every((k) => AUTHZ.DEFAULT_MATRIX[r]?.[k]?.scope === 'all'));

// The same lists as the server (lib/domain/swms.js): the DS high-risk work in DS order, the PPE and the PPE each one ticks.
const SWMS_OPTIONS = { hazards: SW.HAZARDS, ppe: SW.PPE_ITEMS, ppeFor: SW.PPE_FOR };

// The DS Equipment_Register fields kept in the item's data (lib/services/registers.js EQUIPMENT_DS).
const eqDs = (e, b) => { e.ds = { ...(e.ds || {}) }; for (const k of ['is_active', 'model', 'serial_number', 'tool_notes', 'entered_by_id', 'purchase_date', 'warranty_expiry']) if (b[k] !== undefined) { if (b[k] === null || b[k] === '') delete e.ds[k]; else e.ds[k] = b[k]; } if (e.ds.entered_by_id) e.ds.entered_by_name = S.nameOf(e.ds.entered_by_id); return e; };
const list = (items) => ({ items, count: items.length });
/** Like the server (lib/domain/concurrency.js): refuse an edit when a field it changes was changed by someone else since. */
const same = (a, b) => { const x = a == null ? '' : String(a).trim(); const y = b == null ? '' : String(b).trim(); return x === y || (x !== '' && y !== '' && !isNaN(x) && !isNaN(y) && Number(x) === Number(y)) || (/^\d{4}-\d{2}-\d{2}/.test(x) && /^\d{4}-\d{2}-\d{2}/.test(y) && x.slice(0, 10) === y.slice(0, 10)); };
const notChanged = (obj, body, what) => { const fields = Object.entries(body.expected || {}).filter(([k, v]) => v === null || typeof v !== 'object' ? !same(obj[k], v) : false).map(([k]) => k); if (fields.length) throw Object.assign(new Error(`Someone else changed this ${what} (${fields.join(', ').replace(/_/g, ' ')}) after you opened it. Reload to see their change, then make yours again.`), { status: 409 }); };
const patch = (obj, body, keys) => { for (const k of keys) if (body[k] !== undefined) obj[k] = body[k]; return obj; };
/**
 * Hours booked per trade, and for admins the labour cost (40 an hour, as the task rows use) split by Cost Type,
 * so the job page has the same fields as GET /jobs/:id. Tasks with no Cost Type count as Parent here (sample data only).
 */
const jobTotals = (tasks) => {
	const r2 = (n) => Math.round(n * 100) / 100;
	const out = {};
	for (const [type, key] of [['fabrication', 'fab'], ['install', 'install'], ['design', 'design']]) {
		const own = tasks.filter((t) => t.task_type === type);
		const hrs = (list) => list.reduce((n, t) => n + Number(t.booked_hours || 0), 0);
		out[key + '_hours_booked'] = Math.round(hrs(own) * 10) / 10;
		if (!isAdmin) continue;
		out[key + '_labour_cost'] = r2(hrs(own) * 40);
		out[key + '_labour_cost_parent'] = r2(hrs(own.filter((t) => (t.cost_type || 'Parent') === 'Parent')) * 40);
		out[key + '_labour_cost_fab'] = r2(hrs(own.filter((t) => t.cost_type === 'Fab')) * 40);
	}
	return out;
};
/** Sign fields arrive in API names (snake case) and are kept as the API returns them (camel case). */
const SIGN_KEYS = { name: 'name', revision: 'revision', sign_number: 'signNumber', qty: 'qty', medium: 'medium', finishing: 'finishing', install_date: 'installDate', deal_stage: 'dealStage', artwork_stage: 'artworkStage', manufacturing_stage: 'manufacturingStage', install_stage: 'installStage' };
const signPatch = (s, body) => { for (const [k, v] of Object.entries(SIGN_KEYS)) if (body[k] !== undefined) s[v] = body[k]; return s; };

const routes = [
	// who am I
	['GET', /^\/me$/, () => { const p = S.people.find((x) => x.ROWID === ME); return { user: { id: '1', email: p.email, firstName: p.first_name, lastName: p.last_name }, roles, permissions: AUTHZ.permissionsFor(roles, { ...AUTHZ.DEFAULT_MATRIX, ...authz.matrix }) /* as the server: a second IC may edit jobs */, person: { ROWID: ME } }; }],
	// jobs
	['GET', /^\/jobs$/, (_, q) => {
		const visible = S.jobs.filter((j) => isManager || S.tasks.some((t) => t.job_id === j.ROWID && mine(t)));
		const done = (j) => j.stage.startsWith('Completed');
		const tab = {
			all: () => true,
			my_open: (j) => j.pm_id === ME && !done(j),
			my_jobs: (j) => j.pm_id === ME || j.fab_manager_id === ME,
			preparation: (j) => j.stage === 'Preparation',
			ongoing: (j) => ['In Progress', 'On Hold'].includes(j.stage),
			completed: done,
		};
		const counts = Object.fromEntries(Object.entries(tab).map(([k, fn]) => [k, visible.filter(fn).length]));
		const needle = (q.get('search') || '').toLowerCase();
		const items = visible.filter((j) => (tab[q.get('view')] || tab.all)(j) && (!q.get('stage') || j.stage === q.get('stage')) && (!q.get('pm_id') || j.pm_id === q.get('pm_id')) && (!q.get('fab_manager_id') || j.fab_manager_id === q.get('fab_manager_id')) && (!needle || j.name.toLowerCase().includes(needle)));
		return {
			items: items.map(({ pm_id, fab_manager_id, ...j }) => {
				const own = S.tasks.filter((t) => t.job_id === j.ROWID);
				const quoted = own.reduce((n, t) => n + Number(t.quoted_hours || 0), 0);
				const booked = own.reduce((n, t) => n + Number(t.booked_hours || 0), 0);
				const risk = [];
				if (quoted > 0 && booked > quoted) risk.push(`Hours ${Math.round(((booked - quoted) / quoted) * 100)}% over quote`);
				if (own.some((t) => t.task_type === 'fabrication' && isLate(t))) risk.push('Fab behind schedule');
				if (own.some((t) => t.task_type === 'install' && isLate(t))) risk.push('Install behind schedule');
				const sumType = (type) => own.filter((t) => t.task_type === type).reduce((n, t) => n + Number(t.booked_hours || 0), 0);
				const rate = isAdmin ? { fab_labour_cost: Math.round(sumType('fabrication') * 38 * 100) / 100, install_labour_cost: Math.round(sumType('install') * 42 * 100) / 100 } : {};
				return { ...j, pm_name: S.nameOf(pm_id), fab_manager_name: S.nameOf(fab_manager_id), quoted_hours: quoted, booked_hours: booked, risk: risk.slice(0, 2), fab_hours_booked: sumType('fabrication'), install_hours_booked: sumType('install'), workdrive_url: j.workdrive_url || (j.ROWID < '1050' ? 'https://workdrive.zoho.com.au/folder/example-' + j.ROWID : ''), job_status: j.job_status || (j.stage === 'Completed - Closed' ? 'Closed' : ''), CREATEDTIME: j.CREATEDTIME || (j.created_date ? j.created_date + ' 09:30:00' : ''), MODIFIEDTIME: j.MODIFIEDTIME || (j.created_date ? j.created_date + ' 16:05:12' : ''), closure_email_sent: j.stage === 'Completed - Closed', ...rate };
			}),
			count: items.length,
			total: items.length,
			counts,
		};
	}],
	['POST', /^\/jobs$/, (_, __, b) => { const j = { ROWID: id(), name: b.name, stage: b.stage || 'Preparation', crm_deal_id: b.crm_deal_id || '', quote_ref: b.quote_ref || '', pm_id: b.pm_id || ME, fab_manager_id: b.fab_manager_id || null, expected_finish: b.expected_finish || null, agreed_fab_finish: b.agreed_fab_finish || null, required_fab_finish: b.required_fab_finish || null, created_date: TODAY, percent_fab: 0, percent_install: 0, percent_job: 0, server_path: b.server_path || '', description: b.description || '' }; S.jobs.unshift(j); return { job: j }; }],
	['GET', /^\/jobs\/(\d+)\/signs$/, (m) => list(S.signs.filter((s) => s.jobId === m[1]))],
	['GET', /^\/jobs\/(\d+)\/sign-groups$/, (m) => list(S.signGroups.filter((s) => s.jobId === m[1]))],
	['POST', /^\/jobs\/(\d+)\/sync-quotes$/, (m) => ({ synced: S.signGroups.filter((s) => s.jobId === m[1]).length, items: S.signGroups.filter((s) => s.jobId === m[1]) })],
	// delete jobs (admin): refused when a job has booked hours or an unfinished task, like the real API
	['POST', /^\/jobs\/delete$/, (_, __, b) => {
		if (!isAdmin) { const e = new Error('Forbidden'); e.status = 403; throw e; }
		const ids = (b.ids || []).map(String);
		const done = ['Completed', 'Approved & Completed', 'Complete - Not Used', 'Cancelled'];
		const bad = ids.map(jobById).filter(Boolean).flatMap((j) => { const own = S.tasks.filter((t) => t.job_id === j.ROWID); const hrs = own.reduce((n, t) => n + (Number(t.booked_hours) || 0), 0); const open = own.filter((t) => !done.includes(t.stage)).length; return hrs > 0 ? [j.name + ' has booked hours'] : open ? [j.name + ' has ' + open + ' unfinished ' + (open === 1 ? 'task' : 'tasks')] : []; });
		if (bad.length) { const e = new Error('Cannot delete: ' + bad.join('; ') + '.'); e.status = 409; throw e; }
		for (const i of ids) { const k = S.jobs.findIndex((j) => j.ROWID === i); if (k >= 0) S.jobs.splice(k, 1); }
		return { deleted: ids };
	}],
	['POST', /^\/jobs\/(\d+)\/stage$/, (m, _, b) => {
		const j = jobById(m[1]);
		const mv = jobMoves(j).find((x) => x.action === b.action);
		if (!mv || !mv.allowed) throw Object.assign(new Error(mv ? mv.reason : 'Not possible for this stage'), { status: 409 });
		j.stage = b.action === 'resume' || b.action === 'reopen' ? ROLLUP.stageAfterRelease(S.tasks.filter((t) => t.job_id === j.ROWID).map((t) => t.stage)) : mv.to;
		return { job: j };
	}],
	['POST', /^\/jobs\/(\d+)\/close$/, (m) => { const j = jobById(m[1]); if (j) j.stage = 'Completed - Closed'; return { job: j }; }],
	['POST', /^\/jobs\/(\d+)\/tasks$/, (m, _, b) => { const crew = (b.crew || []).map((c) => [c.person_id, c.role]); const lead = crew.some(([, r]) => r === 'lead'); const stage = b.task_type === 'design' ? (crew.length ? 'Assigned' : 'To be Assigned') : b.scheduled_date && lead ? 'Scheduled' : 'Awaiting Scheduling'; const t = { ROWID: id(), job_id: m[1], task_type: b.task_type, name: b.name, kind: b.kind || null, stage, scheduled_date: b.scheduled_date || null, required_finish: b.required_finish || null, quoted_hours: b.quoted_hours || 0, booked_hours: 0, description: b.description || '', swms_id: undefined, assignees: crew, site_id: b.site_id || null, sign_group_id: b.sign_group_id || null, cost_type: b.cost_type || null, spec: b.spec ? JSON.stringify(b.spec) : null }; S.tasks.push(t); return { task: taskView(t) }; }],
	['GET', /^\/jobs\/(\d+)$/, (m) => { const job = jobById(m[1]) || S.jobs[0]; const tasks = S.tasks.filter((t) => t.job_id === job.ROWID); const withTeam = (t) => { const v = taskView(t); const names = (role) => t.assignees.filter(([, r]) => (role === 'lead' ? r === 'lead' : r !== 'lead')).map(([p]) => S.nameOf(p)).join(', '); return { ...v, team_leader: names('lead'), team_members: names('member'), swms_status: t.swms_id ? (S.swms.find((s) => s.id === t.swms_id) || {}).status || null : null, labour_cost: isAdmin ? Math.round(Number(t.booked_hours || 0) * 40 * 100) / 100 : undefined }; }; return { job: { ...job, ...jobTotals(tasks), job_has_install_tasks: tasks.some((t) => t.task_type === 'install') ? 'Yes' : 'No', job_has_fab_tasks: tasks.some((t) => t.task_type === 'fabrication') ? 'Yes' : 'No', workdrive_url: job.workdrive_url || (job.ROWID < '1050' ? 'https://workdrive.zoho.com.au/folder/example-' + job.ROWID : ''), closure_email_sent: job.stage === 'Completed - Closed', close_triggered: job.stage === 'Completed - Closed', total_purchases: isAdmin ? 1250 : undefined, stock_purchases: isAdmin ? 300 : undefined }, stageMoves: jobMoves(job), tasks: tasks.map(withTeam), progress: { fab: job.percent_fab, install: job.percent_install, design: C.percentComplete(tasks.filter((t) => t.task_type === 'design')), job: job.percent_job }, locations: [{ id: '1001', name: 'Collins Street Tower', street: '12 Collins St', city: 'Melbourne', address: '12 Collins St, Melbourne, VIC, 3000', mapUrl: 'https://www.google.com/maps/search/?api=1&query=12%20Collins%20St%20Melbourne', crmSiteId: '4590000000771', addedTime: '2026-06-12 15:39:18' }], kpis: kpisFor(job.ROWID) }; }],
	['PATCH', /^\/jobs\/(\d+)$/, (m, _, b) => { const j = jobById(m[1]); notChanged(j, b, 'job'); if (!b.expected_finish && !j.expected_finish) throw Object.assign(new Error('Please fill the mandatory fields: name, expected finish and file location on the VE server'), { status: 400 }); const dsAdmin = ['set_mandatory', 'two_way_sync', 'close_all_task', 'crm_update_sync', 'fab_profit_email_sent', 'profit_changed', 'job_status', 'job_owner_id', 'manufacturing_owner_id', 'owner_email']; if (!isAdmin && dsAdmin.some((k) => b[k] !== undefined)) throw Object.assign(new Error('Only an administrator can change: ' + dsAdmin.filter((k) => b[k] !== undefined).join(', ')), { status: 403 }); /* ADMIN_ONLY, as lib/services/jobs.js */ patch(j, b, ['name', 'description', 'expected_finish', 'agreed_fab_finish', 'required_fab_finish', 'server_path', 'crm_deal_id', 'quote_ref', 'pm_id', 'fab_manager_id', 'workdrive_url', 'profit_email_at', 'total_purchases', 'stock_purchases', ...dsAdmin]); return { job: j }; }],
	// tasks
	['GET', /^\/tasks\/board$/, (_, q) => board(q.get('type') || 'fabrication')],
	['POST', /^\/tasks\/workshop$/, (_, __, b) => { const t = { ROWID: id(), job_id: '1001', task_type: 'fabrication', name: b.name, kind: 'Workshop', stage: 'Awaiting Scheduling', scheduled_date: b.scheduled_date || null, required_finish: null, quoted_hours: 0, booked_hours: 0, description: '', assignees: [] }; S.tasks.push(t); return { task: taskView(t) }; }],
	['GET', /^\/tasks\/(\d+)\/checklist\/next$/, (m) => { const t = taskById(m[1]); const my = S.checklists.filter((c) => c.taskId === m[1] && c.assigneeId === ME); const pre = my.find((c) => c.phase === 'pre'); const post = my.find((c) => c.phase === 'post'); const skip = t && t.kind === 'Workshop'; for (const [phase, c] of skip ? [['post', post]] : [['pre', pre], ['post', post]]) { if (c && c.status === 'Completed') continue; return c ? { phase, action: 'continue', checklistId: c.id, next: checklistView(c).next } : { phase, action: 'start', checklistId: null, next: null }; } return { phase: null, action: 'done', checklistId: null, next: null }; }],
	['GET', /^\/tasks\/(\d+)\/checklists$/, (m) => ({ items: S.checklists.filter((c) => c.taskId === m[1]).map((c) => ({ id: c.id, phase: c.phase, status: c.status, assigneeId: c.assigneeId, role: c.role, hours: c.hours })) })],
	['POST', /^\/tasks\/(\d+)\/checklists$/, (m, _, b) => { const c = { id: id(), taskId: m[1], phase: b.phase, status: 'In Progress', assigneeId: ME, role: 'lead', hours: null, answers: {} }; S.checklists.push(c); return checklistView(c); }],
	['POST', /^\/tasks\/(\d+)\/transition$/, (m, _, b) => { const t = taskById(m[1]); const chk = STAGES.checkTransition(t.task_type, t.stage, b.to, { roles, isAssignee: t.assignees.some(([p]) => p === ME) }); if (!chk.ok) throw Object.assign(new Error(chk.reason), { status: chk.code === 'not_allowed' ? 403 : 409 }); const notReady = RULES.readinessProblem(t, b.to, links(t)); if (t.task_type === 'design' && b.to === 'Approved & Completed' && !(Number(t.booked_hours) > 0)) throw Object.assign(new Error('Book hours on this design task before it can be completed.'), { status: 409 }); /* DES-2, as lib/services/tasks.js */ if (notReady) throw Object.assign(new Error(notReady), { status: 409 }); const reset = (t.stage === 'Scheduled' && b.to === 'Awaiting Scheduling') || (t.stage === 'Assigned' && b.to === 'To be Assigned'); if (!b.comment && (reset || ['Rejected', 'Reopen', 'On Hold', 'Cancelled', 'Complete - Not Used'].includes(b.to))) throw Object.assign(new Error(reset ? 'A comment is required to reset the assignment' : `A comment is required to move a task to "${b.to}"`), { status: 400 }); if (['Cancelled', 'Complete - Not Used'].includes(b.to) || reset) t.assignees = []; if (b.to === 'Cancelled') { t.scheduled_date = null; t.quoted_hours = 0; } taskMoves.push({ taskId: t.ROWID, at: now(), from: t.stage, to: b.to, comment: b.comment || null, by: S.nameOf(ME) }); t.stage = b.to; if (b.to === 'Scheduled' && !t.swms_id && SW.needsSwms(t.task_type, t.kind)) { const sw = { id: id(), jobId: t.job_id, taskId: t.ROWID, status: 'Created', pcbu: { Name: 'Visual Exposure Pty Ltd' }, siteAddress: '', ppe: [], tasks: [], declarations: [], signoff: {} }; S.swms.push(sw); t.swms_id = sw.id; } /* SW-1: an install task gets its SWMS */ const job = jobById(t.job_id); if (job) job.stage = ROLLUP.jobStageFor(job.stage, S.tasks.filter((x) => x.job_id === job.ROWID).map((x) => x.stage)); /* the job rollup, as the server */ return { task: taskView(t) }; }],
	['POST', /^\/tasks\/(\d+)\/assignees$/, (m, _, b) => { const t = taskById(m[1]); t.assignees.push([b.person_id, b.role]); return { ok: true }; }],
	['DELETE', /^\/tasks\/(\d+)\/assignees\/(\d+)$/, (m) => { const t = taskById(m[1]); t.assignees = t.assignees.filter(([p]) => p !== m[2]); return { removed: true }; }],
	['POST', /^\/tasks\/(\d+)\/hours$/, (m, _, b) => { const t = taskById(m[1]); if (!t.assignees.some(([p]) => p === String(b.person_id || ME))) throw Object.assign(new Error('That person is not assigned to this task'), { status: 400 }); /* as lib/services/hours.js addTimeEntry */ t.booked_hours = Number(t.booked_hours || 0) + Number(b.hours || 0); return { entry: { hours: b.hours }, task: { bookedHours: t.booked_hours } }; }],
	['POST', /^\/tasks\/(\d+)\/ratings$/, () => ({ ok: true })],
	['POST', /^\/tasks\/(\d+)\/subtasks$/, (m, _, b) => { const p = taskById(m[1]); const t = { ...p, ROWID: id(), name: b.name, stage: 'Awaiting Scheduling', assignees: [], swms_id: undefined }; S.tasks.push(t); return { task: taskView(t) }; }],
	['GET', /^\/tasks\/(\d+)\/history$/, (m) => { const t = taskById(m[1]); const mine = taskMoves.filter((h) => h.taskId === m[1]).reverse(); const items = mine.length ? mine : [{ at: now(), from: 'Awaiting Scheduling', to: t ? t.stage : 'Scheduled', comment: null, by: S.nameOf(ME) }]; return { items, count: items.length }; }],
	['GET', /^\/tasks\/(\d+)$/, (m) => { const t = taskById(m[1]) || S.tasks[0]; return { task: taskView(t), assignees: t.assignees.map(([p, role], i) => ({ linkId: `${t.ROWID}-${i}`, personId: p, role, name: S.nameOf(p) })), nextStages: taskStages(t) }; }],
	['PATCH', /^\/tasks\/(\d+)$/, (m, _, b) => { const t = taskById(m[1]); notChanged(t, b, 'task'); if (AUTHZ.can(roles, 'tasks', 'edit').scope !== 'all' && Object.keys(b).some((k) => !['notes', 'expected'].includes(k))) throw Object.assign(new Error('You can only edit notes on a task'), { status: 403 }); if (b.spec) { const old = b.kind !== undefined && b.kind !== t.kind ? {} : JSON.parse(t.spec || '{}'); for (const [k, x] of Object.entries(b.spec)) if (x === null || x === '') delete old[k]; else old[k] = x; t.spec = JSON.stringify(old); delete b.spec; } patch(t, b, ['scheduled_date', 'required_finish', 'quoted_hours', 'description', 'name', 'notes', 'kind', ...TASK_FORM_COLS]); if (b.ds_extra) { t.ds = { ...(t.ds || {}) }; for (const [k, v] of Object.entries(b.ds_extra)) if (v === null || v === '' || (Array.isArray(v) && !v.length)) delete t.ds[k]; else t.ds[k] = v; } return { task: taskView(t) }; }],
	['GET', /^\/tasks$/, (_, q) => {
		let l = S.tasks.filter((t) => isManager || mine(t));
		if (q.get('type')) l = l.filter((t) => t.task_type === q.get('type'));
		// The same filters as the server's task list (lib/services/tasks.js listQuery): kind, assignee=me, open.
		if (q.get('kind')) l = l.filter((t) => t.kind === q.get('kind'));
		if (q.get('assignee') === 'me') l = l.filter((t) => t.assignees.some(([p]) => p === ME));
		if (q.get('open') === 'true') l = l.filter((t) => !['Completed', 'Approved & Completed', 'Complete - Not Used', 'Cancelled'].includes(t.stage));
		return list(l.map((t) => (q.get('detail') ? { ...taskView(t), job_name: (jobById(t.job_id) || {}).name || null, sign_group_id: t.sign_group_id || null, sign_group_name: t.sign_group_id ? (S.signGroups.find((g) => g.id === t.sign_group_id) || {}).name || null : null, swms_status: t.swms_id ? (S.swms.find((s) => s.id === t.swms_id) || {}).status || null : null, crew: t.assignees.map(([p, role]) => ({ personId: p, name: S.nameOf(p), role })) } : taskView(t))));
	}],
	// checklists
	['GET', /^\/checklists\/(\d+)$/, (m) => checklistView(S.checklists.find((c) => c.id === m[1]) || S.checklists[0])],
	['PATCH', /^\/checklists\/(\d+)\/answers$/, (m, _, b) => { const c = S.checklists.find((x) => x.id === m[1]); Object.assign(c.answers, b.answers); return checklistView(c); }],
	['POST', /^\/checklists\/(\d+)\/complete$/, (m, _, b) => { const c = S.checklists.find((x) => x.id === m[1]); c.status = 'Completed'; if (b.hours) c.hours = b.hours; const t = taskById(c.taskId); if (t && t.task_type === 'install' && c.role === 'lead') t.sub_stage = c.phase === 'pre' ? 'On Site' : 'Finished On Site'; return checklistView(c); }], // INS-2, as the server
	['GET', /^\/reports\/checklists$/, (_, q) => { let l = S.checklists; if (q.get('phase')) l = l.filter((c) => c.phase === q.get('phase')); if (q.get('status')) l = l.filter((c) => c.status === q.get('status')); return list(l.map((c) => ({ id: c.id, taskId: c.taskId, taskName: (taskById(c.taskId) || {}).name || null, phase: c.phase, status: c.status, assigneeId: c.assigneeId, role: c.role, hours: c.hours }))); }],
	// fabrication variance (booked against quoted hours)
	['GET', /^\/reports\/fab-variance$/, () => {
		const n = (v) => Number(v) || 0;
		const tenth = (v) => Math.round(v * 10) / 10;
		const rows = S.tasks.filter((t) => t.task_type === 'fabrication' && (isManager || mine(t)) && (n(t.quoted_hours) > 0 || n(t.booked_hours) > 0));
		const jobName = (id) => (S.jobs.find((j) => String(j.ROWID) === String(id)) || {}).name || null;
		const items = rows.map((t) => ({ ROWID: t.ROWID, name: t.name, job_id: t.job_id, job_name: jobName(t.job_id), stage: t.stage, quoted: n(t.quoted_hours), booked: n(t.booked_hours), variance: tenth(n(t.booked_hours) - n(t.quoted_hours)) }));
		const by = new Map();
		for (const i of items) {
			const j = by.get(i.job_id) || { job_id: i.job_id, job_name: i.job_name, quoted: 0, booked: 0, variance: 0 };
			j.quoted += i.quoted;
			j.booked += i.booked;
			j.variance = tenth(j.booked - j.quoted);
			by.set(i.job_id, j);
		}
		return { items, jobs: [...by.values()], capped: false };
	}],
	// dashboards and calendar
	['GET', /^\/dashboard$/, () => (seesAll ? { scope: 'all', today: TODAY, myTasks: S.tasks.filter((t) => isOpen(t) && t.scheduled_date).slice(0, 5).map(taskView), jobsByStage: Object.fromEntries(['Preparation', 'In Progress', 'On Hold', 'Completed'].map((s) => [s, S.jobs.filter((j) => j.stage === s).length])), overdueTasks: S.tasks.filter(isLate).length, openIssues: S.issues.filter((i) => ['Open', 'In Progress'].includes(i.issue_status)).length, swmsAwaiting: S.swms.filter((s) => ['Created', 'PM Signed'].includes(s.status)).length } : { scope: 'mine', today: TODAY, myTasks: myTasks().map(taskView) })],
	['GET', /^\/dashboard\/todo$/, () => {
		const items = [];
		const swmsOpen = S.swms.filter((s) => ['Created', 'PM Signed'].includes(s.status));
		if (swmsOpen.length) items.push({ id: 'swms', tone: 'danger', title: `${swmsOpen.length} SWMS are waiting for a signature`, detail: `${swmsOpen.filter((s) => s.status === 'Created').length} not signed yet`, to: '/swms', action: 'Open SWMS' });
		S.tasks.filter((t) => t.stage === 'Manager Review').slice(0, 3).forEach((t) => items.push({ id: 'review-' + t.ROWID, tone: 'warn', title: `Review: ${t.name}`, detail: `${t.task_type} task waiting for approval`, to: '/tasks/' + t.ROWID, action: 'Review' }));
		const late = S.tasks.filter(isLate).length;
		if (late) items.push({ id: 'overdue', tone: 'danger', title: `${late} tasks are past the required finish`, detail: '', to: '/tasks', action: 'Open board' });
		S.issues.filter((i) => i.issue_priority === 'High' && i.issue_status !== 'Completed').slice(0, 3).forEach((i) => items.push({ id: 'issue-' + i.ROWID, tone: 'danger', title: `${i.issue_priority} issue: ${i.subject}`, detail: `${i.department} · ${i.issue_status}`, to: '/issues', action: 'Open issues' }));
		const dash = complianceDash();
		const exp = Object.values(dash.counts).reduce((n, c) => n + c.overdue, 0); const soon = Object.values(dash.counts).reduce((n, c) => n + c.today + c.expiring, 0);
		if (exp) items.push({ id: 'expired', tone: 'danger', title: `${exp} compliance items have expired`, detail: 'Tickets, inductions or company documents', to: '/compliance', action: 'Open compliance' });
		if (soon) items.push({ id: 'soon', tone: 'warn', title: `${soon} compliance items expire soon`, detail: '', to: '/compliance', action: 'Open compliance' });
		S.tasks.filter((t) => t.task_type === 'install' && t.stage === 'Awaiting Scheduling').slice(0, 3).forEach((t) => items.push({ id: 'schedule-' + t.ROWID, tone: 'info', title: `Schedule: ${t.name}`, detail: 'Install task waiting for a date and a crew', to: '/tasks/' + t.ROWID, action: 'Schedule' }));
		const order = { danger: 0, warn: 1, info: 2 };
		items.sort((a, b) => order[a.tone] - order[b.tone]);
		return { today: TODAY, total: items.length, items, generatedAt: now() };
	}],
	['GET', /^\/dashboards\/(\w+)$/, (m) => ({ role: m[1], today: TODAY, tiles: tilesFor(m[1]) })],
	['GET', /^\/calendar$/, (_, q) => { const kind = q.get('kind'); return { items: S.tasks.filter((t) => t.scheduled_date && (isManager || mine(t)) && (!kind || kind === 'all' || (kind === 'install' ? t.task_type === 'install' && t.kind !== 'External Install' : t.task_type === 'fabrication'))).map((t) => ({ ROWID: t.ROWID, job_id: t.job_id, name: t.name, task_type: t.task_type, stage: t.stage, scheduled_date: t.scheduled_date, required_finish: t.required_finish || null, kind: t.kind })) }; }],
	// issues
	['GET', /^\/issues\/board$/, () => issueBoard()],
	['GET', /^\/issues\/(\d+)\/history$/, (m) => ({ items: [{ at: now(), changes: [{ field: 'issue_status', from: 'To Be discussed', to: (S.issues.find((i) => i.ROWID === m[1]) || {}).issue_status || 'To Be discussed' }, { field: 'assigned_to_id', from: '', to: 'Rachel Barnes' }] }, ...issueHistory.filter((h) => h.id === m[1])] })],
	['POST', /^\/issues\/(\d+)\/crm-deal$/, () => ({ created: true, dealId: '4590000000999' })],
	['GET', /^\/issues$/, (_, q) => { let l = S.issues; if (q.get('status')) l = l.filter((i) => i.issue_status === q.get('status')); return list(l.map(issueView)); }],
	['POST', /^\/issues$/, (_, __, b) => { const i = { ROWID: id(), subject: b.subject, department: b.department || 'Management', issue_status: 'To Be discussed', issue_priority: b.issue_priority || 'Medium', description: b.description || '', task_id: b.task_id || '', reported_by_id: ME, CREATEDTIME: now() }; S.issues.unshift(i); return { issue: issueView(i) }; }],
	['GET', /^\/issues\/(\d+)$/, (m) => { const i = S.issues.find((x) => x.ROWID === m[1]); if (!i) throw Object.assign(new Error('Issue not found'), { status: 404 }); return { issue: { ...issueView(i), ds: i.ds ?? {} }, nextStatuses: S.issueNext(i.issue_status) }; }],
	['PATCH', /^\/issues\/(\d+)$/, (m, _, b) => { const i = S.issues.find((x) => x.ROWID === m[1]); notChanged(i, b, 'issue'); if (b.ds_extra) { i.ds = { ...(i.ds || {}) }; for (const [k, x] of Object.entries(b.ds_extra)) if (x === null || x === '') delete i.ds[k]; else i.ds[k] = x; } if (AUTHZ.can(roles, 'issues', 'edit').scope !== 'all' && ['issue_status', 'assigned_to_id', 'owner_id', 'ds_extra'].some((k) => k in b)) throw Object.assign(new Error('Only managers can change the status, assignee or person responsible of an issue'), { status: 403 }); /* MANAGER_FIELDS, as lib/services/issues.js */ const changes = Object.keys(b).filter((k) => k !== 'expected' && k !== 'ds_extra' && (b[k] ?? null) !== (i[k] ?? null)).map((k) => ({ field: k, from: ['assigned_to_id', 'owner_id'].includes(k) && i[k] ? S.nameOf(i[k]) : i[k] ?? '', to: ['assigned_to_id', 'owner_id'].includes(k) && b[k] ? S.nameOf(b[k]) : b[k] ?? '' })); for (const k of Object.keys(b)) if (k !== 'expected' && k !== 'ds_extra') i[k] = b[k]; if (changes.length) issueHistory.push({ id: m[1], at: now(), changes }); return { issue: issueView(i) }; }],
	// swms
	['GET', /^\/swms$/, (_, q) => { let l = swmsList(); const v = q.get('view'); if (v === 'open') l = l.filter((s) => ['Created', 'PM Signed'].includes(s.status)); if (v === 'completed') l = l.filter((s) => ['TL Signed', 'Not Required'].includes(s.status)); return list(l); }],

	['GET', /^\/swms\/(\d+)$/, (m) => { const s = S.swms.find((x) => x.id === m[1]) || S.swms[0]; const t = taskById(s.taskId); const j = t && jobById(t.job_id); const lead = t && t.assignees.find(([, r]) => r === 'lead'); const contact = (pid) => { const p = pid && S.people.find((x) => x.ROWID === String(pid)); return p ? { name: fullName(p), email: p.email || '', phone: p.phone || '' } : null; }; return { swms: swmsView(s), taskId: s.taskId, contacts: { workManager: contact(j && j.pm_id), teamLeader: contact(lead && lead[0]) } }; }], // contacts as lib/services/swms.js swmsContacts
	['PATCH', /^\/swms\/(\d+)$/, (m, _, b) => { const s = S.swms.find((x) => x.id === m[1]); if (b.site_address !== undefined) s.siteAddress = b.site_address; if (b.work_activity !== undefined) s.workActivity = b.work_activity; if (b.hazards) s.hazards = b.hazards; if (b.ppe) s.ppe = [...new Set([...s.ppe, ...b.ppe])]; if (b.swms_tasks) s.tasks = b.swms_tasks; if (b.pcbu) s.pcbu = b.pcbu; if (b.work_manager_id !== undefined) s.workManagerId = b.work_manager_id; if (b.ds_extra) { s.ds = { ...(s.ds || {}) }; for (const [k, x] of Object.entries(b.ds_extra)) if (x === null || x === '') delete s.ds[k]; else s.ds[k] = x; } return { swms: swmsView(s) }; }],
	['GET', /^\/swms\/options$/, () => SWMS_OPTIONS],
	['POST', /^\/swms\/(\d+)\/sign$/, (m, _, b) => { const s = S.swms.find((x) => x.id === m[1]); const who = (b.typed_name || S.nameOf(ME)); if (b.as === 'pm') { s.signoff.pm = { name: who, at: day(0) }; s.status = 'PM Signed'; } else { s.signoff.tl = { name: who, at: day(0) }; s.status = 'TL Signed'; } return { swms: swmsView(s) }; }],
	['POST', /^\/swms\/(\d+)\/declare$/, (m, _, b) => { const s = S.swms.find((x) => x.id === m[1]); s.declarations.push({ personId: ME, name: b.typed_name || S.nameOf(ME), at: day(0) }); return { swms: swmsView(s) }; }],
	// hours
	['GET', /^\/hours\/(weekly|pay-period)$/, () => hoursReport()],
	['GET', /^\/hours\/not-filled$/, () => ({ personId: ME, workshop: 1, other: 2, total: 3 })],
	// people
	['GET', /^\/roles$/, () => ({ items: S.ROLE_KEYS.map((key) => ({ key, label: ROLE_LABELS[key] })) })],
	['GET', /^\/people\/(\d+)\/ratings$/, () => ({ items: [{ taskId: '2007', rating: 5, comment: 'Careful and on time', ratedAt: null }, { taskId: '2008', rating: 4, comment: '', ratedAt: null }, { taskId: '2003', rating: 5, comment: 'Great finish on the frames', ratedAt: null }], count: 3, average: 4.67 })],
	// Personal details by role (lib/services/people.js getProfile): a few of the real fields, all editable for the admin here.
	['GET', /^\/people\/(\d+)\/profile$/, (m) => ({ personId: m[1], fields: [['address', 'Personal Address', 'text'], ['date_of_birth', 'Date of Birth', 'date'], ['personal_email', 'Personal Email Address', 'email']].map(([key, label, kind]) => ({ key, label, kind, value: (profiles[m[1]] || {})[key] ?? '', editable: isAdmin })) })],
	['PATCH', /^\/people\/(\d+)\/profile$/, (m, _, b) => { profiles[m[1]] = { ...(profiles[m[1]] || {}), ...b }; return { personId: m[1], saved: Object.keys(b) }; }],
	['GET', /^\/people\/(\d+)$/, (m) => ({ person: personRow(S.people.find((p) => p.ROWID === m[1]) || S.people[0]) })],
	['PATCH', /^\/people\/(\d+)$/, (m, _, b) => { const p = S.people.find((x) => x.ROWID === m[1]); for (const k of ['first_name', 'last_name', 'email', 'phone', 'person_kind', 'job_title', 'hourly_rate', 'is_active', 'roles', 'do_not_contact', 'mdm_enabled', 'company_id']) if (b[k] !== undefined) p[k] = b[k]; personDs(p, b); return { person: personRow(p) }; }],
	['GET', /^\/people$/, () => list(S.people.map(personRow))],
	['POST', /^\/people$/, (_, __, b) => { const p = { ROWID: id(), first_name: b.first_name, last_name: b.last_name || '', email: b.email || '', phone: b.phone || '', person_kind: b.person_kind || 'staff', job_title: '', roles: b.roles || [], is_active: true, hourly_rate: 0, company_id: b.company_id || null }; S.people.push(personDs(p, b)); return { person: personRow(p) }; }],
	// compliance
	['GET', /^\/compliance\/dashboard$/, () => complianceDash()],
	// The seed's offsets are the type's own days (empty: the Admin setting), as the server's ownOffsets.
	['GET', /^\/compliance\/types$/, () => ({ items: S.complianceTypes.map((t) => ({ ...t, ownOffsets: t.offsets })) })],
	['POST', /^\/compliance\/types$/, (_, __, b) => { if (S.complianceTypes.some((t) => t.name.toLowerCase() === String(b.name).trim().toLowerCase())) throw Object.assign(new Error('A compliance type with this name already exists'), { status: 400 }); const t = { id: id(), kind: b.compliance_kind, name: String(b.name).trim(), requiresExpiry: !!b.requires_expiry, mandatory: !!b.is_mandatory_type, offsets: [...new Set(b.reminder_offsets || [])].sort((x, y) => y - x) }; S.complianceTypes.push(t); return { item: { ...t, ownOffsets: t.offsets } }; }],
	['PATCH', /^\/compliance\/types\/(\d+)$/, (m, _, b) => { const t = S.complianceTypes.find((x) => x.id === m[1]); if (!t) throw Object.assign(new Error('Compliance type not found'), { status: 404 }); if (b.name !== undefined) t.name = String(b.name).trim(); if (b.compliance_kind !== undefined) t.kind = b.compliance_kind; if (b.requires_expiry !== undefined) t.requiresExpiry = b.requires_expiry; if (b.is_mandatory_type !== undefined) t.mandatory = b.is_mandatory_type; if (b.reminder_offsets !== undefined) t.offsets = [...new Set(b.reminder_offsets)].sort((x, y) => y - x); return { item: { ...t, ownOffsets: t.offsets } }; }],
	['POST', /^\/admin\/seed-compliance-types$/, () => ({ added: [], skipped: S.complianceTypes.length, repaired: [] })],
	['PATCH', /^\/compliance\/(\d+)$/, (m, _, b) => { const c = S.complianceItems.find((x) => x.id === m[1]); if (!c) throw Object.assign(new Error('Not found'), { status: 404 }); if (b.issue_date && b.expiry_date && b.expiry_date < b.issue_date) throw Object.assign(new Error('The expiry date is before the issue date'), { status: 400 }); if (b.reference_no !== undefined) c.referenceNo = b.reference_no; if (b.issue_date !== undefined) c.issueDate = b.issue_date; if (b.expiry_date !== undefined) c.expiryDate = b.expiry_date; if (b.do_not_contact) c.doNotContact = { worker: false, managers: false, ...c.doNotContact, ...b.do_not_contact }; compDs(c, b); return { item: complianceView(c) }; }],
	['GET', /^\/compliance$/, (_, q) => { let l = S.complianceItems.map(complianceView); if (q.get('person_id')) l = l.filter((c) => c.personId === q.get('person_id')); if (q.get('company_id')) l = l.filter((c) => c.companyId === q.get('company_id')); if (q.get('status')) l = l.filter((c) => c.status === q.get('status')); if (AUTHZ.can(roles, 'compliance', 'view').scope !== 'all') l = l.filter((c) => c.personId === ME); /* as the server: the viewer reads all */ l.sort((a, b) => (a.expiryDate || '9999').localeCompare(b.expiryDate || '9999')); return list(l); }],
	['POST', /^\/compliance$/, (_, __, b) => { const c = { id: id(), typeId: b.type_id, personId: b.person_id || null, companyId: b.company_id || null, referenceNo: b.reference_no || '', expiryDate: b.expiry_date || null, issueDate: b.issue_date || null }; S.complianceItems.push(compDs(c, b)); return { item: complianceView(c) }; }],
	// directory
	['GET', /^\/companies$/, () => list(S.companies)],
	['PATCH', /^\/companies\/(\d+)$/, (m, _, b) => { const c = S.companies.find((x) => x.id === m[1]); if (!c) throw Object.assign(new Error('Company not found'), { status: 404 }); const keys = { name: 'name', kind: 'kind', state: 'state', contact_name: 'contactName', phone: 'phone', email: 'email', street: 'street', suburb: 'suburb', post_code: 'postCode', notes: 'notes', is_active: 'isActive', do_not_contact: 'doNotContact' }; for (const [k, v] of Object.entries(keys)) if (b[k] !== undefined) c[v] = b[k]; if (b.rates) c.rates = { ...c.rates, ...b.rates }; return { item: c }; }],
	['POST', /^\/companies$/, (_, __, b) => { const c = { id: id(), name: b.name, kind: b.kind || 'subcontractor', state: b.state || '', contactName: b.contact_name || '', phone: b.phone || '', email: b.email || '', notes: b.notes || '', isActive: b.is_active !== false }; S.companies.push(c); return { item: c }; }],
	['GET', /^\/sites$/, () => list(S.sites)],
	// As lib/services/directory.js updateSite: the snake_case fields onto the camelCase site the screens read.
	['PATCH', /^\/sites\/(\d+)$/, (m, _, b) => { const x = S.sites.find((y) => y.id === m[1]); if (!x) throw Object.assign(new Error('Site not found'), { status: 404 }); for (const [k, v] of Object.entries(b)) x[k.replace(/_([a-z])/g, (_m, ch) => ch.toUpperCase())] = v; x.address = [x.street, x.suburb, x.state, x.postCode].filter(Boolean).join(', '); return { item: x }; }],
	['POST', /^\/sites$/, (_, __, b) => { const s = { id: id(), name: b.name, address: [b.street, b.suburb, b.state].filter(Boolean).join(', '), contactName: b.contact_name || '', phone: b.phone || '', siteCode: b.site_code || '', isActive: true }; S.sites.push(s); return { item: s }; }],
	['POST', /^\/signs$/, (_, __, b) => { const s = signPatch({ id: id(), jobId: b.job_id, name: '', revision: 'A', qty: 1, medium: '', finishing: '', installDate: null }, b); S.signs.push(s); return { item: s }; }],
	['PATCH', /^\/signs\/(\d+)$/, (m, _, b) => { const s = S.signs.find((x) => x.id === m[1]); if (!s) throw Object.assign(new Error('Sign not found'), { status: 404 }); return { item: signPatch(s, b) }; }],
	// assets
	['GET', /^\/equipment$/, () => list(S.equipment)],
	// Edit with a history row of each change (the server words them the same way).
	['PATCH', /^\/equipment\/(\d+)$/, (m, _, b) => { const e = S.equipment.find((x) => x.id === m[1]); if (!e) throw Object.assign(new Error('Equipment not found'), { status: 404 }); const locName = (v) => (v ? (S.locations.find((l) => l.id === v) || {}).name || 'Unknown location' : 'None'); const who = (v) => (v ? S.nameOf(v) : 'Nobody'); const fields = [['Name', 'name', 'name', String], ['Type', 'type', 'type', (v) => v || 'None'], ['Location', 'location_id', 'locationId', locName], ['Status', 'status', 'status', String], ['Check every', 'frequency_days', 'frequencyDays', (v) => (v ? v + ' days' : 'Not set')], ['Responsible', 'responsible_id', 'responsibleId', who]]; const changes = []; for (const [label, k, f, fmt] of fields) if (b[k] !== undefined && String(b[k] ?? '') !== String(e[f] ?? '')) { changes.push({ label, from: fmt(e[f]), to: fmt(b[k]) }); e[f] = b[k]; } if (b.off_hire_required !== undefined) e.offHireRequired = b.off_hire_required; eqDs(e, b); e.locationName = e.locationId ? locName(e.locationId) : null; e.responsibleName = e.responsibleId ? who(e.responsibleId) : null; if (changes.length) equipmentHistory.unshift({ id: e.id, at: now(), by: S.nameOf(ME), changes }); return { item: e }; }],
	['GET', /^\/equipment\/(\d+)\/history$/, (m) => { const items = equipmentHistory.filter((h) => h.id === m[1]); return { items, count: items.length }; }],
	['POST', /^\/equipment\/(\d+)\/checked$/, (m) => { const e = S.equipment.find((x) => x.id === m[1]); if (e) { e.lastChecked = TODAY; e.nextDue = e.frequencyDays ? day(e.frequencyDays) : null; e.overdue = false; e.daysOverdue = 0; } return { item: e }; }],
	['POST', /^\/equipment$/, (_, __, b) => { const e = { id: id(), code: b.code || '', name: b.name, type: b.type || '', locationId: b.location_id || null, locationName: null, status: 'In service', offHireRequired: !!b.off_hire_required, frequencyDays: b.frequency_days || null, lastChecked: null, nextDue: null, overdue: false, daysOverdue: 0 }; S.equipment.push(eqDs(e, b)); return { item: e }; }],
	['GET', /^\/chemicals$/, () => list(S.chemicals)],
	// Chemical fields arrive in API names and are kept as the API returns them (as the server's presentChemical).
	['POST', /^\/chemicals$/, (_, __, b) => { const c = chemPatch({ id: id(), code: 'CH-' + String(S.chemicals.length + 1).padStart(2, '0'), name: '', locationId: null, sdsUrl: '', reviewDate: null, stock: null, unit: '', hazardClass: '', supplier: '' }, b); S.chemicals.push(c); return { item: c }; }],
	['PATCH', /^\/chemicals\/(\d+)$/, (m, _, b) => { const c = S.chemicals.find((x) => x.id === m[1]); if (!c) throw Object.assign(new Error('Chemical not found'), { status: 404 }); return { item: chemPatch(c, b) }; }],
	['GET', /^\/locations$/, () => list(S.locations)],
	['POST', /^\/locations$/, (_, __, b) => { const l = { id: id(), name: b.name, description: b.description || '', supervisorId: b.supervisor_id || null, supervisorName: b.supervisor_id ? S.nameOf(b.supervisor_id) : null }; S.locations.push(l); return { item: l }; }],
	['DELETE', /^\/locations\/(\d+)$/, (m) => { const l = S.locations.find((x) => x.id === m[1]); if (!l) throw Object.assign(new Error('Workshop location not found'), { status: 404 }); const n = [...S.equipment, ...S.chemicals].filter((x) => x.locationId === l.id).length; if (n) throw Object.assign(new Error(`${l.name} still has ${n} items. Move them to another location first.`), { status: 409 }); S.locations.splice(S.locations.indexOf(l), 1); return { deleted: true, id: l.id }; }],
	['PATCH', /^\/locations\/(\d+)$/, (m, _, b) => { const l = S.locations.find((x) => x.id === m[1]); if (!l) throw Object.assign(new Error('Workshop location not found'), { status: 404 }); if (b.name !== undefined) l.name = b.name; if (b.description !== undefined) l.description = b.description; if (b.supervisor_id !== undefined) { l.supervisorId = b.supervisor_id; l.supervisorName = b.supervisor_id ? S.nameOf(b.supervisor_id) : null; } return { item: l }; }],
	// The sample devices carry names; the person id is found by name, as the server returns it (EQP-4 workers view).
	['GET', /^\/devices$/, () => list(S.devices.map((d) => ({ ...d, personId: (S.people.find((p) => `${p.first_name} ${p.last_name ?? ''}`.trim() === d.personName) || {}).ROWID || null })))],
	// Uploads: the link points back through the dev server (same origin); the PUT body is ignored.
	['POST', /^\/files\/upload-url$/, (_, __, b) => { const f = { id: id(), entityType: b.entity_type, entityId: b.entity_id, name: b.file_name, mime: b.mime_type, size: b.size_bytes, at: now() }; S.files.push(f); return { file: f, uploadUrl: '/server/api/__upload/' + f.id, headers: {} }; }],
	['POST', /^\/files\/(\d+)\/confirm$/, (m) => ({ file: S.files.find((f) => f.id === m[1]) })],
	['GET', /^\/files$/, (_, q) => list(S.files.filter((f) => f.entityType === q.get('entity_type') && f.entityId === q.get('entity_id')))],
	// admin
	['POST', /^\/admin\/import\/(people|companies)$/, (m, _, b) => { const bad = []; let created = 0; (b.rows || []).forEach((r, i) => { const key = m[1] === 'people' ? r.first_name : r.name; if (!key) bad.push({ row: i + 1, reason: (m[1] === 'people' ? 'first_name' : 'name') + ': Required' }); else created += 1; }); return { created, skipped: bad }; }],
	['GET', /^\/admin\/settings$/, () => ({ settings, workshopJobName: (jobById(settings.workshop_job_id) || {}).name || null })],
	['PUT', /^\/admin\/settings$/, (_, __, b) => { settings = { ...settings, ...b }; return { settings }; }],
	['GET', /^\/admin\/mail-templates$/, () => ({ items: templates })],
	['PUT', /^\/admin\/mail-templates\/(\w+)$/, (m, _, b) => { const t = templates.find((x) => x.name === m[1]); t.override = Object.values(b).some(Boolean) ? b : null; return { template: t }; }],
	['GET', /^\/admin\/mail-templates\/(\w+)\/preview$/, (m) => { const t = templates.find((x) => x.name === m[1]); const info = N.TEMPLATE_INFO[m[1]]; const msg = N.applyOverrides(N.render(m[1], info.sample), t && t.override, m[1], info.sample); return { subject: msg.subject, html: msg.html }; }],
	['GET', /^\/admin\/notifications$/, (_, q) => list(S.notifications.filter((n) => !q.get('status') || n.status === q.get('status')).sort((x, y) => String(y.at).localeCompare(String(x.at))))  /* newest first, as the server (lib/services/notifications.js) */],
	['POST', /^\/admin\/notifications\/\d+\/retry$/, () => ({ sent: true, reason: null })],
	['POST', /^\/admin\/reports\/weekly-(hours|issues)$/, () => ({ ran: true, sent: true })],
	['GET', /^\/admin\/authz$/, () => authz],
	['PUT', /^\/admin\/authz$/, (_, __, b) => { authz = { matrix: { ...structuredClone(AUTHZ.DEFAULT_MATRIX), ...b.matrix }, customised: true, version: authz.version + 1 }; return { version: authz.version, matrix: authz.matrix }; }],
	['GET', /^\/admin\/outbox$/, (_, q) => list(S.outbox.filter((o) => !q.get('status') || o.status === q.get('status')))],
	['POST', /^\/admin\/outbox\/(\d+)\/retry$/, (m) => { const o = S.outbox.find((x) => x.id === m[1]); if (o) { o.status = 'Pending'; o.lastError = ''; } return { ok: true }; }],
	['GET', /^\/admin\/integrations$/, () => ({ crm: { configured: true, ok: true, message: 'Connected.' }, workdrive: { configured: true, ok: true, message: 'Connected.' }, workdriveFolder: { configured: true, ok: true, message: 'Folder found: Visual Exposure Jobs' }, workdriveFolderSet: true , mdm: { configured: true, ok: true, message: 'Connected.' } })],
	['POST', /^\/admin\/crm\/pull-won-deals$/, () => ({ checked: 4, created: 0, skipped: 4 })],
	// Device sync from MDM (lib/services/mdmSync.js): the first run adds a test phone for the signed-in admin, later runs change nothing.
	['POST', /^\/admin\/mdm\/sync$/, () => {
		const me = S.people.find((x) => x.ROWID === ME);
		const name = `${me.first_name} ${me.last_name ?? ''}`.trim();
		const had = S.devices.some((d) => d.id === 'mdm-1');
		if (!had) S.devices.unshift({ id: 'mdm-1', personName: name, model: 'samsung SM-A546E', os: 'Android 14', lat: 13.0827, lng: 80.2707, address: '', lastSeenAt: new Date().toISOString().slice(0, 19).replace('T', ' '), stale: false, mapUrl: 'https://www.openstreetmap.org/?mlat=13.0827&mlon=80.2707#map=15/13.0827/80.2707' });
		return { ran: true, fromMdm: 2, added: had ? 0 : 1, updated: 0, unchanged: had ? 1 : 0, located: 1, notInApp: 1, notInMdm: 0, noUser: 0, noSerial: 0, duplicate: 0, skippedUsers: ['spare.tablet@example.test'] };
	}],
];

function personRow(p) { return { ...p, roles: JSON.stringify(p.roles), ds: p.ds ?? {} }; }
/** person.ds_extra as lib/services/people.js keeps it: a null or empty value clears the key. */
const personDs = (p, b) => { if (b.ds_extra) { p.ds = { ...(p.ds || {}) }; for (const [k, v] of Object.entries(b.ds_extra)) { if (v === null || v === '') delete p.ds[k]; else p.ds[k] = v; } } return p; };

const server = http.createServer((req, res) => {
	const url = new URL(req.url, 'http://x');
	const path = url.pathname.replace(/^\/server\/api/, '') || '/';
	const chunks = [];
	req.on('data', (c) => chunks.push(c));
	req.on('end', () => {
		let body = {};
		try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { /* ignore */ }
		const hit = routes.find(([m, re]) => m === req.method && re.test(path));
		const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(status < 400 ? { success: true, data } : { success: false, error: data })); };
		if (req.method === 'POST' && path === '/__mock/role') return send(200, setRole(body.roles || 'admin', body.person));
		if (hit) {
			try { return send(200, hit[2](path.match(hit[1]), url.searchParams, body)); } catch (err) { console.log('mock error on', req.method, path, err.message); return send(err.status || 500, { code: 'mock_error', message: err.message }); }
		}
		if (req.method !== 'GET') return send(200, { ok: true });
		console.log('mock: no route for', req.method, path);
		return send(200, { items: [], count: 0 });
	});
});
server.listen(3100, () => console.log(`Mock API on http://localhost:3100 (roles: ${roles.join(', ')}; you are ${S.nameOf(ME)})`));