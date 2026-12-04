'use strict';

const { AppError, forbidden, notFound } = require('../errors');
const { z, parse, schemas } = require('../validate');
const { mergeFields, parseExtra, SWMS_FIELDS } = require('../domain/dsExtra');
const { STATUS, SIGNED_OFF, nextSwmsNumber, checkAdvance, checkSign, mergePpe, HAZARD_KEYS, HAZARDS, PPE_ITEMS, PPE_FOR, autoPpe } = require('../domain/swms');
const { toDbDateTime } = require('../time');
const { requireGrant, taskAccess } = require('./access');
const { assertNotChanged } = require('../domain/concurrency');
const { readSettings } = require('./appSettings');

const rowId = schemas.rowId;
const MAX_JSON = 9000; // column limit is 10,000 characters

const updateInput = z
	.object({
		pcbu: z.record(z.string(), z.string().max(500)),
		site_address: z.string().max(2000),
		work_activity: z.string().trim().max(9000), // DS Work Activity: what the work is, in words
		ppe: z.array(z.string().trim().min(1).max(60)).max(40),
		hazards: z.array(z.enum(HAZARD_KEYS)).max(30),
		swms_tasks: z.array(z.object({ task: z.string().trim().min(1).max(500), responsible: z.string().trim().max(200).optional() })).max(40),
		work_manager_id: rowId.nullable(),
		ds_extra: z.record(z.string(), z.any()), // the DS Internal Development section (lib/domain/dsExtra.js SWMS_FIELDS)
	})
	.partial()
	.extend({ expected: z.record(z.string(), z.any()).optional() }); // the values the form first showed, for the concurrency check
// Signing is a declaration in the signer's own words: they tick it and type their full name (SW-2).
const signInput = z.object({ as: z.enum(['pm', 'tl']), typed_name: z.string().trim().min(2, 'Type your full name').max(100), declaration: z.literal(true, { errorMap: () => ({ message: 'Tick the declaration to sign' }) }) });
const declareInput = z.object({ typed_name: z.string().trim().min(2).max(100).optional() }).optional();

const { parseJson } = require('../json');
const actorId = (ctx) => (ctx.actor.person ? String(ctx.actor.person.ROWID) : null);
const personName = (p) => (p ? `${p.first_name || ''} ${p.last_name || ''}`.trim() : null);

function view(row) {
	return {
		id: String(row.ROWID),
		number: row.swms_number || '',
		jobId: String(row.job_id),
		status: row.swms_status,
		pcbu: parseJson(row.pcbu, {}),
		siteAddress: row.site_address || '',
		workActivity: row.work_activity || '',
		ppe: parseJson(row.ppe, []),
		hazards: parseJson(row.hazards, []),
		tasks: parseJson(row.swms_tasks, []),
		declarations: parseJson(row.declarations, []),
		signoff: parseJson(row.signoff, {}),
		workManagerId: row.work_manager_id ? String(row.work_manager_id) : null,
		ds: parseExtra(row.ds_extra),
	};
}

/** Create the SWMS for a new install task and link it (SW-1). */
async function createForTask(ctx, task, job) {
	const settings = await readSettings(ctx.repos); // the company (PCBU) details to start from
	const row = await ctx.repos.swms.insert({
		job_id: job.ROWID,
		swms_status: STATUS.CREATED,
		swms_number: nextSwmsNumber(await ctx.repos.swms.lastNumber()),
		pcbu: JSON.stringify(settings.pcbu_defaults || {}),
		site_address: '',
		ppe: '[]',
		swms_tasks: '[]',
		declarations: '[]',
		signoff: '{}',
		work_manager_id: job.pm_id || undefined,
	});
	await ctx.repos.tasks.update({ ROWID: task.ROWID, swms_id: row.ROWID });
	return row;
}

/** Load a SWMS plus the install task that owns it, checking the caller may see it. */
async function load(ctx, id, verb) {
	parse(rowId, id);
	const row = await ctx.repos.swms.findById(id);
	if (!row) throw notFound('SWMS not found');
	const task = await ctx.repos.tasks.findBySwms(row.ROWID);
	if (task) {
		const access = await taskAccess(ctx, task, verb === 'view' ? 'view' : 'edit');
		return { row, task, ...access };
	}
	const grant = requireGrant(ctx.actor, 'swms', verb);
	if (grant.scope !== 'all') throw notFound('SWMS not found');
	return { row, task: null, grant, isAssignee: false, assigneeLinks: [] };
}

/**
 * DS SWMS contact fields (Work Manager and Team Leader name, email and phone), from their person records.
 * One batched read for both people; the PDF reuses it.
 */
async function swmsContacts(ctx, row, assigneeLinks) {
	const lead = (assigneeLinks || []).find((l) => l.assignee_role === 'lead');
	const ids = [row.work_manager_id, lead && lead.person_id].filter(Boolean).map(String);
	if (!ids.length) return { workManager: null, teamLeader: null };
	const people = await ctx.repos.people.findByIds([...new Set(ids)]);
	const contact = (pid) => {
		const p = pid ? people.find((x) => String(x.ROWID) === String(pid)) : null;
		return p ? { name: `${p.first_name || ''} ${p.last_name || ''}`.trim(), email: p.email || '', phone: p.phone || '' } : null;
	};
	return { workManager: contact(row.work_manager_id), teamLeader: contact(lead && lead.person_id) };
}

async function getSwms(ctx, id) {
	requireGrant(ctx.actor, 'swms', 'view');
	const { row, task, assigneeLinks } = await load(ctx, id, 'view');
	return { swms: view(row), taskId: task ? String(task.ROWID) : null, contacts: await swmsContacts(ctx, row, assigneeLinks) };
}

/** Edit the statement. Managers only; PPE can only grow; signed statements are locked. */
async function updateSwms(ctx, id, raw) {
	requireGrant(ctx.actor, 'swms', 'edit');
	const { row, grant } = await load(ctx, id, 'edit');
	if (grant.scope !== 'all') throw forbidden('Only managers can edit a SWMS');
	if (SIGNED_OFF.includes(row.swms_status)) {
		throw new AppError(409, 'swms_locked', `A SWMS that is ${row.swms_status} cannot be edited`);
	}
	const { expected, ...input } = parse(updateInput, raw);
	// Someone else saved one of these fields since this form was opened: refuse rather than overwrite their change.
	if (expected) assertNotChanged(row, expected, 'SWMS');

	const patch = {};
	if (input.pcbu) patch.pcbu = JSON.stringify(input.pcbu);
	if (input.site_address !== undefined) patch.site_address = input.site_address;
	if (input.work_activity !== undefined) patch.work_activity = input.work_activity;
	// PPE only ever grows: what is sent plus what the ticked hazards need (SW-3).
	if (input.ppe || input.hazards) patch.ppe = JSON.stringify(mergePpe(mergePpe(parseJson(row.ppe, []), input.ppe || []), autoPpe(input.hazards || [])));
	if (input.hazards) patch.hazards = JSON.stringify([...new Set(input.hazards)]);
	if (input.swms_tasks) patch.swms_tasks = JSON.stringify(input.swms_tasks);
	if (input.work_manager_id !== undefined) patch.work_manager_id = input.work_manager_id;
	if (input.ds_extra !== undefined) {
		const merged = mergeFields(SWMS_FIELDS, 'SWMS', row.ds_extra, input.ds_extra);
		if (merged.error) throw new AppError(400, 'validation_failed', merged.error);
		patch.ds_extra = merged.value;
	}
	for (const [k, v] of Object.entries(patch)) {
		if (typeof v === 'string' && v.length > MAX_JSON) throw new AppError(413, 'value_too_large', `${k} is too long`);
	}

	if (Object.keys(patch).length) await ctx.repos.swms.update({ ROWID: row.ROWID, ...patch });
	return { swms: view({ ...row, ...patch }) };
}

/** Sign as the project manager or as the team leader. Each signing is logged with who and when. */
async function signSwms(ctx, id, raw) {
	requireGrant(ctx.actor, 'swms', 'edit');
	const { as, typed_name: typedName } = parse(signInput, raw);
	const { row, task, assigneeLinks } = await load(ctx, id, 'edit');

	const me = actorId(ctx);
	const isLead = !!me && assigneeLinks.some((l) => String(l.person_id) === me && l.assignee_role === 'lead');
	const check = checkSign(row.swms_status, as, { roles: ctx.actor.roles, isLead });
	if (!check.ok) {
		throw check.code === 'not_allowed' ? forbidden(check.reason) : new AppError(409, 'invalid_state', check.reason);
	}

	const [person] = me ? await ctx.repos.people.findByIds([me]) : [];
	const signoff = parseJson(row.signoff, {});
	signoff[as] = { personId: me, name: typedName, accountName: personName(person), at: toDbDateTime(ctx.now()) };

	await ctx.repos.swms.update({ ROWID: row.ROWID, swms_status: check.to, signoff: JSON.stringify(signoff) });
	await ctx.repos.activity.insert({
		entity_type: 'swms',
		entity_id: row.ROWID,
		activity_type: 'signed',
		actor_id: me || undefined,
		logged_at: toDbDateTime(ctx.now()),
		from_value: row.swms_status,
		to_value: check.to,
	});
	await ctx.publish('swms.signed', { swmsId: String(row.ROWID), taskId: task ? String(task.ROWID) : null, status: check.to });
	return { swms: view({ ...row, swms_status: check.to, signoff: JSON.stringify(signoff) }) };
}

/**
 * A project manager completes, then closes, a statement the team leader has signed (DS SWMS_Status: Completed, Closed).
 * Each call moves it one step on.
 */
async function advanceSwms(ctx, id) {
	requireGrant(ctx.actor, 'swms', 'edit');
	const { row, task } = await load(ctx, id, 'edit');
	const check = checkAdvance(row.swms_status, { roles: ctx.actor.roles });
	if (!check.ok) throw check.code === 'not_allowed' ? forbidden(check.reason) : new AppError(409, 'invalid_state', check.reason);
	await ctx.repos.swms.update({ ROWID: row.ROWID, swms_status: check.to });
	await ctx.repos.activity.insert({
		entity_type: 'swms',
		entity_id: row.ROWID,
		activity_type: 'status',
		actor_id: actorId(ctx) || undefined,
		logged_at: toDbDateTime(ctx.now()),
		from_value: row.swms_status,
		to_value: check.to,
	});
	return { swms: view({ ...row, swms_status: check.to }), taskId: task ? String(task.ROWID) : null };
}

/** A crew member on the task adds their own declaration (SW-3). Safe to repeat. */
async function declare(ctx, id, raw) {
	const typed = parse(declareInput, raw);
	const { row, isAssignee } = await load(ctx, id, 'edit');
	if (!isAssignee) throw forbidden('Only people on this task can add a declaration');
	if (SIGNED_OFF.includes(row.swms_status)) {
		throw new AppError(409, 'swms_locked', `A SWMS that is ${row.swms_status} cannot take new declarations`);
	}
	const me = actorId(ctx);
	const list = parseJson(row.declarations, []);
	if (!list.some((d) => d.personId === me)) {
		const [person] = await ctx.repos.people.findByIds([me]);
		list.push({ personId: me, name: (typed && typed.typed_name) || personName(person), at: toDbDateTime(ctx.now()) });
		await ctx.repos.swms.update({ ROWID: row.ROWID, declarations: JSON.stringify(list) });
	}
	return { swms: view({ ...row, declarations: JSON.stringify(list) }) };
}

/** An install task that is not used no longer needs its SWMS. */
async function markNotRequired(ctx, task) {
	if (!task.swms_id) return;
	const row = await ctx.repos.swms.findById(task.swms_id);
	if (row && row.swms_status === STATUS.CREATED) {
		await ctx.repos.swms.update({ ROWID: row.ROWID, swms_status: STATUS.NOT_REQUIRED });
	}
}

/** The lists the SWMS form offers (high-risk categories, PPE) and which PPE each category ticks, so the form can tick along as you choose. */
async function options(ctx) {
	requireGrant(ctx.actor, 'swms', 'view');
	return { hazards: HAZARDS, ppe: PPE_ITEMS, ppeFor: PPE_FOR };
}

module.exports = { options, createForTask, getSwms, updateSwms, signSwms, advanceSwms, declare, markNotRequired };
