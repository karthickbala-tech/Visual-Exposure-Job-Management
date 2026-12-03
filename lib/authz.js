'use strict';

const { ROLES } = require('./config');
const { PM_SIGNERS } = require('./domain/swms');

/**
 * Default permission matrix: role -> resource -> { verbs, scope }. Follows the Creator profiles (Projects.ds, Users_Permissions),
 * narrowed only where the FSD says so (crew own and assigned records, money fields admin only, no people for the viewer).
 *   scope: 'all'      every row
 *          'assigned' only rows linked to the signed-in person
 *          'own'      only rows the person created / is the subject of
 *
 * This is the SEED. At runtime the matrix is read from the `setting` table
 * (key `authz.matrix`) and cached; this default is used until it is set.
 * Anything not listed is denied.
 */
const ALL = ['view', 'create', 'edit', 'delete'];
const RW = ['view', 'create', 'edit'];
const R = ['view'];
const OWN_RW = ['view', 'create', 'edit']; // used with scope 'own': the person's own records only

const DEFAULT_MATRIX = Object.freeze({
	admin: { '*': { verbs: ALL, scope: 'all' } },
	project_manager: {
		hours: { verbs: R, scope: 'all' },
		companies: { verbs: RW, scope: 'all' },
		equipment: { verbs: RW, scope: 'all' },
		devices: { verbs: R, scope: 'all' },
		jobs: { verbs: RW, scope: 'all' },
		tasks: { verbs: RW, scope: 'all' },
		sites: { verbs: RW, scope: 'all' },
		signs: { verbs: RW, scope: 'all' },
		people: { verbs: RW, scope: 'all' },
		issues: { verbs: RW, scope: 'all' },
		swms: { verbs: RW, scope: 'all' },
		compliance: { verbs: RW, scope: 'all' },
	},
	fab_manager: {
		hours: { verbs: R, scope: 'all' },
		companies: { verbs: RW, scope: 'all' },
		equipment: { verbs: RW, scope: 'all' },
		devices: { verbs: R, scope: 'all' },
		jobs: { verbs: RW, scope: 'all' },
		tasks: { verbs: RW, scope: 'all' },
		sites: { verbs: RW, scope: 'all' },
		signs: { verbs: RW, scope: 'all' },
		people: { verbs: RW, scope: 'all' },
		issues: { verbs: RW, scope: 'all' },
		swms: { verbs: RW, scope: 'all' },
		compliance: { verbs: RW, scope: 'all' },
	},
	install_coordinator: {
		hours: { verbs: R, scope: 'all' },
		companies: { verbs: RW, scope: 'all' },
		equipment: { verbs: RW, scope: 'all' },
		devices: { verbs: R, scope: 'all' },
		jobs: { verbs: RW, scope: 'all' },
		tasks: { verbs: RW, scope: 'all' },
		sites: { verbs: RW, scope: 'all' },
		signs: { verbs: RW, scope: 'all' },
		people: { verbs: RW, scope: 'all' },
		issues: { verbs: RW, scope: 'all' },
		swms: { verbs: RW, scope: 'all' },
		compliance: { verbs: RW, scope: 'all' },
	},
	// Creator "2 IC": no Companies and no job create; sites, signs (add), equipment, chemicals, SWMS and issues; own tickets
	// and inductions (My_Tickets, My_Inductions). People and hours stay readable: assigning crew and the IC Dashboard need them.
	second_ic: {
		hours: { verbs: R, scope: 'all' },
		equipment: { verbs: RW, scope: 'all' },
		compliance: { verbs: OWN_RW, scope: 'own' },
		jobs: { verbs: ['view', 'edit'], scope: 'all' },
		tasks: { verbs: RW, scope: 'all' },
		sites: { verbs: RW, scope: 'all' },
		signs: { verbs: ['view', 'create'], scope: 'all' },
		people: { verbs: R, scope: 'all' },
		issues: { verbs: RW, scope: 'all' },
		swms: { verbs: RW, scope: 'all' },
	},
	// The five crew roles share the Creator "Team Leader and Team Member" profile: report and edit their own issues, add and
	// edit their own tickets and inductions, SWMS of their tasks. FSD 2 keeps them to their own and assigned records.
	installer: {
		hours: { verbs: R, scope: 'own' },
		compliance: { verbs: OWN_RW, scope: 'own' },
		jobs: { verbs: R, scope: 'assigned' },
		tasks: { verbs: ['view', 'edit'], scope: 'assigned' },
		issues: { verbs: OWN_RW, scope: 'own' },
		swms: { verbs: ['view', 'edit'], scope: 'assigned' },
	},
	fab_worker: {
		hours: { verbs: R, scope: 'own' },
		equipment: { verbs: R, scope: 'all' },
		compliance: { verbs: OWN_RW, scope: 'own' },
		jobs: { verbs: R, scope: 'assigned' },
		tasks: { verbs: ['view', 'edit'], scope: 'assigned' },
		issues: { verbs: OWN_RW, scope: 'own' },
		swms: { verbs: ['view', 'edit'], scope: 'assigned' },
	},
	workshop: {
		hours: { verbs: R, scope: 'own' },
		equipment: { verbs: ['view', 'edit'], scope: 'all' },
		compliance: { verbs: OWN_RW, scope: 'own' },
		jobs: { verbs: R, scope: 'assigned' },
		tasks: { verbs: ['view', 'edit'], scope: 'assigned' },
		issues: { verbs: OWN_RW, scope: 'own' },
		swms: { verbs: ['view', 'edit'], scope: 'assigned' },
	},
	designer: {
		hours: { verbs: R, scope: 'own' },
		compliance: { verbs: OWN_RW, scope: 'own' },
		jobs: { verbs: R, scope: 'assigned' },
		tasks: { verbs: ['view', 'edit'], scope: 'assigned' },
		issues: { verbs: OWN_RW, scope: 'own' },
		swms: { verbs: ['view', 'edit'], scope: 'assigned' },
	},
	contractor: {
		hours: { verbs: R, scope: 'own' },
		compliance: { verbs: OWN_RW, scope: 'own' },
		jobs: { verbs: R, scope: 'assigned' },
		tasks: { verbs: ['view', 'edit'], scope: 'assigned' },
		issues: { verbs: OWN_RW, scope: 'own' },
		swms: { verbs: ['view', 'edit'], scope: 'assigned' },
	},
	// Creator "Read": every list read only. People stay hidden (FSD 10: mask worker contact data for the viewer).
	viewer: {
		jobs: { verbs: R, scope: 'all' },
		tasks: { verbs: R, scope: 'all' },
		sites: { verbs: R, scope: 'all' },
		signs: { verbs: R, scope: 'all' },
		issues: { verbs: R, scope: 'all' },
		companies: { verbs: R, scope: 'all' },
		equipment: { verbs: R, scope: 'all' },
		swms: { verbs: R, scope: 'all' },
		compliance: { verbs: R, scope: 'all' },
	},
});

/** Fields hidden from everyone except these roles. */
const FINANCIAL_ROLES = Object.freeze(['admin']);
const FINANCIAL_FIELDS = Object.freeze({
	jobs: ['design_cost', 'fab_cost', 'install_cost', 'flags', 'total_purchases', 'stock_purchases'],
	tasks: ['labour_cost', 'variance'],
	people: ['hourly_rate'],
	time: ['labour_cost'],
});

/** Fields never sent to the browser for anyone. */
const NEVER_FIELDS = Object.freeze({
	people: ['profile_private'],
	compliance: ['portal_login'],
});

/**
 * Fields hidden from roles that only report or read (ISS-6). A field is hidden only when EVERY role the person holds hides it,
 * so a manager who is also crew still sees everything. Roles not listed (managers, admin) see all fields.
 */
const CREW_ISSUE_HIDDEN = Object.freeze(['crm_deal_id', 'owner_id', 'assigned_to_id', 'source_kind']);
const HIDDEN_FIELDS_BY_ROLE = Object.freeze({
	issues: Object.freeze({
		installer: CREW_ISSUE_HIDDEN,
		fab_worker: CREW_ISSUE_HIDDEN,
		workshop: CREW_ISSUE_HIDDEN,
		designer: CREW_ISSUE_HIDDEN,
		contractor: CREW_ISSUE_HIDDEN,
		viewer: Object.freeze([...CREW_ISSUE_HIDDEN, 'reported_by_id']),
	}),
});

/** Pick a grant for the first of the user's roles that allows the verb. */
function grantFor(matrix, roles, resource, verb) {
	let best = null;
	for (const role of roles) {
		const table = matrix[role];
		if (!table) continue;
		const g = table[resource] || table['*'];
		if (!g || !g.verbs.includes(verb)) continue;
		// Prefer the widest scope when a user holds several roles.
		if (!best || (g.scope === 'all' && best.scope !== 'all')) best = { ...g, role };
	}
	return best;
}

/** Returns { allowed, scope } for a (roles, resource, verb) check. */
function can(roles, resource, verb, matrix = DEFAULT_MATRIX) {
	const known = (roles || []).filter((r) => ROLES.includes(r));
	const g = grantFor(matrix, known, resource, verb);
	return g ? { allowed: true, scope: g.scope, role: g.role } : { allowed: false, scope: null, role: null };
}

/** Remove fields the actor must not see. Works on one row. */
function projectRow(roles, resource, row) {
	const out = { ...row };
	for (const f of NEVER_FIELDS[resource] || []) delete out[f];
	const seesMoney = (roles || []).some((r) => FINANCIAL_ROLES.includes(r));
	if (!seesMoney) {
		for (const f of FINANCIAL_FIELDS[resource] || []) delete out[f];
	}
	const hiddenByRole = HIDDEN_FIELDS_BY_ROLE[resource];
	if (hiddenByRole) {
		const known = (roles || []).filter((r) => ROLES.includes(r));
		if (known.length && known.every((r) => hiddenByRole[r])) {
			const common = known.map((r) => hiddenByRole[r]).reduce((a, b) => a.filter((f) => b.includes(f)));
			for (const f of common) delete out[f];
		}
	}
	return out;
}

/**
 * What the signed-in user may do, for the UI to show or hide controls.
 * Convenience only: the server re-checks every request.
 */
function permissionsFor(roles, matrix) {
	const allowed = (resource, verb) => can(roles, resource, verb, matrix).allowed;
	const scopeAll = (resource, verb) => can(roles, resource, verb, matrix).scope === 'all';
	return {
		createJob: allowed('jobs', 'create'),
		editJob: allowed('jobs', 'edit'),
		deleteJob: allowed('jobs', 'delete'),
		createTask: allowed('tasks', 'create'),
		assignPeople: scopeAll('tasks', 'edit'),
		// Screens show add and edit controls from these, so they follow Admin > Permissions instead of fixed role lists.
		viewCompanies: allowed('companies', 'view'),
		editCompanies: allowed('companies', 'create'),
		editSites: allowed('sites', 'create'),
		addEquipment: allowed('equipment', 'create'),
		editEquipment: allowed('equipment', 'edit'),
		manageCompliance: scopeAll('compliance', 'create'),
		addOwnCompliance: allowed('compliance', 'create'),
		manageIssues: scopeAll('issues', 'edit'),
		editOwnIssues: allowed('issues', 'edit'),
		addPeople: allowed('people', 'create'),
		createIssue: allowed('issues', 'create'),
		viewAllCompliance: scopeAll('compliance', 'view'),
		// SWMS work-manager signing is a fixed rule (lib/domain/swms.js PM_SIGNERS), not part of the matrix.
		signSwmsAsPm: (roles || []).some((r) => PM_SIGNERS.includes(r)),
	};
}

module.exports = { DEFAULT_MATRIX, can, projectRow, permissionsFor, FINANCIAL_ROLES };
