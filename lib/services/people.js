'use strict';

const { personMemo } = require('../caches');

const { ROLES, ROLE_LABELS } = require('../config');
const { projectRow } = require('../authz');
const { AppError, notFound, forbidden, badRequest } = require('../errors');
const { toDbDateTime } = require('../time');
const Profile = require('../domain/profile');
const { withBooleans } = require('../db');
const { z, parse, schemas } = require('../validate');
const { requireGrant } = require('./access');
const { optedOut } = require('../domain/reminders');
const { mergeFields, parseExtra, PERSON_FIELDS } = require('../domain/dsExtra');

const rowId = schemas.rowId;
const BOOLS = ['is_active', 'is_internal', 'mdm_enabled', 'is_deleted'];

const personFields = {
	first_name: z.string().trim().min(1).max(100),
	last_name: z.string().trim().max(100),
	email: z.string().trim().toLowerCase().email().max(100),
	phone: z.string().trim().max(30),
	person_kind: z.enum(['staff', 'subcontractor']),
	job_title: z.string().trim().max(100),
	company_id: rowId,
	roles: z.array(z.enum(ROLES)).max(11),
	hourly_rate: z.number().min(0).max(1000),
	is_active: z.boolean(),
	mdm_enabled: z.boolean(), // "In MDM": the device sync (lib/services/mdmSync.js) only takes devices of these people
	// The DS Employee_Database fields with no column of their own, kept as JSON in person.ds_extra (lib/domain/dsExtra.js PERSON_FIELDS).
	ds_extra: z.record(z.string(), z.any()),
};
/**
 * Person-level "do not contact": no compliance reminder emails to this person (the managers still get theirs). It needs a
 * text column `do_not_contact` on the person table: added in Development on 18 Nov 2026; add it in AU before deploying
 * there. Set this switch to false to turn the feature off (the field is then not accepted or written).
 */
const FEATURES = { personDoNotContact: true };
const fieldsNow = () => (FEATURES.personDoNotContact ? { ...personFields, do_not_contact: z.boolean() } : personFields);
const createInput = () => z.object(fieldsNow()).partial().required({ first_name: true });
const updateInput = () => z.object(fieldsNow()).partial();
const listQuery = schemas.pagination.extend({ active: z.enum(['true', 'false']).optional() });

const present = (actor, row) => {
	const out = projectRow(actor.roles, 'people', withBooleans(row, BOOLS));
	if (FEATURES.personDoNotContact) out.do_not_contact = optedOut(row.do_not_contact);
	else delete out.do_not_contact;
	delete out.ds_extra;
	out.ds = parseExtra(row.ds_extra);
	return out;
};
/** Booleans go to Catalyst as the strings it expects; roles are stored as JSON text. */
const toRow = (input) => {
	const row = { ...input };
	if (row.roles) row.roles = JSON.stringify(row.roles);
	if (row.is_active !== undefined) row.is_active = String(row.is_active);
	if (row.mdm_enabled !== undefined) row.mdm_enabled = String(row.mdm_enabled);
	if (row.do_not_contact !== undefined) row.do_not_contact = row.do_not_contact ? 'true' : '';
	return row;
};

async function listPeople(ctx, rawQuery = {}) {
	requireGrant(ctx.actor, 'people', 'view');
	const q = parse(listQuery, rawQuery);
	const rows = await ctx.repos.people.list({ active: q.active === undefined ? undefined : q.active === 'true', limit: q.limit, offset: q.offset });
	return { items: rows.map((r) => present(ctx.actor, r)), count: rows.length };
}

async function getPerson(ctx, id) {
	requireGrant(ctx.actor, 'people', 'view');
	parse(rowId, id);
	const [row] = await ctx.repos.people.findByIds([id]);
	if (!row) throw notFound('Person not found');
	return { person: present(ctx.actor, row) };
}

async function assertEmailFree(ctx, email, exceptId) {
	if (!email) return;
	const existing = await ctx.repos.people.findByEmail(email);
	if (existing && String(existing.ROWID) !== String(exceptId)) {
		throw new AppError(409, 'email_in_use', 'Someone with this email already exists');
	}
}

async function createPerson(ctx, raw) {
	requireGrant(ctx.actor, 'people', 'create');
	const input = parse(createInput(), raw);
	if (input.ds_extra !== undefined) input.ds_extra = mergedExtra(null, input.ds_extra);
	if (input.roles && input.roles.length && !ctx.actor.roles.includes('admin')) throw forbidden('Only an administrator can give roles');
	checkRate(ctx, input);
	await assertEmailFree(ctx, input.email);
	const row = await ctx.repos.people.insert({ is_internal: 'true', ...toRow({ is_active: true, person_kind: 'staff', ...input }) });
	personMemo.clear();
	return { person: present(ctx.actor, row) };
}

/** Role assignment (FSD 5.14): only an administrator changes roles or the active flag, and nobody can lock themselves out. */
function checkRoleChange(ctx, row, input) {
	if (input.roles === undefined && input.is_active === undefined) return;
	if (!ctx.actor.roles.includes('admin')) throw forbidden('Only an administrator can change roles or switch a person on or off');
	const me = ctx.actor.person && String(ctx.actor.person.ROWID) === String(row.ROWID);
	if (me && input.roles && !input.roles.includes('admin')) throw new AppError(409, 'self_lockout', 'You cannot remove your own administrator role');
	if (me && input.is_active === false) throw new AppError(409, 'self_lockout', 'You cannot switch yourself off');
}

/** The DS-only fields merged into what is stored; a bad key or value is a 400. */
function mergedExtra(storedText, change) {
	const merged = mergeFields(PERSON_FIELDS, 'Employee Database', storedText, change);
	if (merged.error) throw new AppError(400, 'validation_failed', merged.error);
	return merged.value;
}

/** Pay rates are money fields (FSD JOB-9): managers add and edit people (Creator Employee_Database), only admin sets the rate. */
function checkRate(ctx, input) {
	if (input.hourly_rate !== undefined && !ctx.actor.roles.includes('admin')) throw forbidden('Only an administrator can set an hourly rate');
}

async function updatePerson(ctx, id, raw) {
	requireGrant(ctx.actor, 'people', 'edit');
	parse(rowId, id);
	const input = parse(updateInput(), raw);
	const [row] = await ctx.repos.people.findByIds([id]);
	if (!row) throw notFound('Person not found');
	if (input.ds_extra !== undefined) input.ds_extra = mergedExtra(row.ds_extra, input.ds_extra);
	checkRoleChange(ctx, row, input);
	checkRate(ctx, input);
	await assertEmailFree(ctx, input.email, id);
	if (Object.keys(input).length) await ctx.repos.people.update({ ROWID: row.ROWID, ...toRow(input) });
	personMemo.clear();
	return { person: present(ctx.actor, { ...row, ...toRow(input) }) };
}

/** The roles that can be given (for the role picker). */
async function listRoles(ctx) {
	requireGrant(ctx.actor, 'people', 'view');
	return { items: ROLES.map((r) => ({ key: r, label: ROLE_LABELS[r] })) };
}

/** One schema per profile field; an empty value clears the field. */
const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const profileInput = z
	.object(
		Object.fromEntries(
			Object.entries(Profile.FIELDS).map(([key, f]) => {
				const text = f.kind === 'date' ? dateText : f.kind === 'choice' ? z.enum(f.options) : f.kind === 'email' ? z.string().trim().email().max(f.max) : z.string().trim().max(f.max);
				return [key, text.or(z.literal('')).optional()];
			}),
		),
	)
	.strict();

const parseProfile = (text) => {
	try {
		const v = text ? JSON.parse(text) : {};
		return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
	} catch {
		return {};
	}
};

/**
 * A worker's personal details (address, date of birth, sex, personal email, start and cessation dates, skills, emergency contact),
 * kept in the encrypted profile_private column. The raw column is never returned: only the fields the caller's role may see.
 */
async function getProfile(ctx, id) {
	parse(rowId, id);
	const isSelf = !!ctx.actor.person && String(ctx.actor.person.ROWID) === String(id);
	const visible = Profile.viewableFields(ctx.actor.roles, isSelf);
	if (!visible.length) throw forbidden('You cannot see these details');
	const [row] = await ctx.repos.people.findByIds([id]);
	if (!row) throw notFound('Person not found');
	const stored = parseProfile(row.profile_private);
	const editable = Profile.editableFields(ctx.actor.roles).filter((k) => visible.includes(k));
	return {
		personId: String(row.ROWID),
		fields: visible.map((key) => ({ key, label: Profile.FIELDS[key].label, kind: Profile.FIELDS[key].kind, options: Profile.FIELDS[key].options, value: stored[key] ?? '', editable: editable.includes(key) })),
	};
}

async function updateProfile(ctx, id, raw) {
	parse(rowId, id);
	const input = parse(profileInput, raw);
	const allowed = Profile.editableFields(ctx.actor.roles);
	if (!allowed.length) throw forbidden('You cannot change these details');
	const denied = Object.keys(input).filter((k) => !allowed.includes(k));
	if (denied.length) throw forbidden(`You cannot change: ${denied.map((k) => Profile.FIELDS[k].label).join(', ')}`);
	const [row] = await ctx.repos.people.findByIds([id]);
	if (!row) throw notFound('Person not found');
	const merged = parseProfile(row.profile_private);
	for (const [k, v] of Object.entries(input)) {
		if (v === '') delete merged[k];
		else merged[k] = v;
	}
	const text = JSON.stringify(merged);
	if (text.length > 9000) throw badRequest('The details are too long');
	await ctx.repos.people.update({ ROWID: row.ROWID, profile_private: text });
	// The log names the fields that changed, never their values.
	await ctx.repos.activity.insert({
		entity_type: 'person',
		entity_id: row.ROWID,
		activity_type: 'profile_changed',
		actor_id: ctx.actor.person ? ctx.actor.person.ROWID : undefined,
		logged_at: toDbDateTime(ctx.now()),
		to_value: Object.keys(input).join(','),
	});
	return getProfile(ctx, id);
}

module.exports = { FEATURES, listRoles, listPeople, getPerson, createPerson, updatePerson, getProfile, updateProfile };
