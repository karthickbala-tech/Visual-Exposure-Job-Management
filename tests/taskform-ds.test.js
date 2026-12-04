'use strict';

// The Creator DS task forms: fields with columns of their own, and the DS-only ones kept in task.ds_extra.
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeWorld, rejects } = require('./helpers');
const jobs = require('../lib/services/jobs');
const tasks = require('../lib/services/tasks');
const { mergeExtra } = require('../lib/domain/taskForms');

const PERSON = '105747000000900007';

async function designTask() {
	const w = makeWorld();
	const { job } = await jobs.createJob(w.ctx, { name: 'Pylon' });
	const { task } = await tasks.createTask(w.ctx, job.ROWID, { task_type: 'design', kind: 'Install Plan', name: 'Plan' });
	return { w, task };
}

test('mergeExtra accepts only the fields of the task type, checks each kind, and an empty value removes a field', () => {
	assert.deepEqual(JSON.parse(mergeExtra('design', null, { set_mandatory: true, task_desc_updated: 'Yes', sign_ids: ['1', '1', '2'] }).value), { set_mandatory: true, task_desc_updated: 'Yes', sign_ids: ['1', '2'] });
	assert.match(mergeExtra('design', null, { vehicles: 'Van' }).error, /not a field of the design task form/);
	assert.match(mergeExtra('design', null, { task_desc_updated: 'Maybe' }).error, /Yes or No/);
	assert.match(mergeExtra('design', null, { task_owner_id: 'x' }).error, /person/);
	assert.match(mergeExtra('design', null, { set_mandatory: 'true' }).error, /yes or no/);
	assert.deepEqual(JSON.parse(mergeExtra('design', '{"task_owner_id":"5","set_mandatory":true}', { task_owner_id: '' }).value), { set_mandatory: true });
});

test('a manager saves the design form: columns and DS-only fields; the task comes back with ds', async () => {
	const { w, task } = await designTask();
	const r = await tasks.updateTask(w.ctx, task.ROWID, {
		pm_id: PERSON,
		group_description: 'Front pylon faces',
		quote_id: 'Q-77',
		crm_deal_id: 'D-12',
		workdrive_url: 'https://workdrive.example/folder/1',
		ds_extra: { task_owner_id: PERSON, task_description_old: 'old text', visibility_check: true },
	});
	assert.equal(String(w.db.tasks[0].pm_id), PERSON);
	assert.equal(w.db.tasks[0].quote_id, 'Q-77');
	assert.deepEqual(r.task.ds, { task_owner_id: PERSON, task_description_old: 'old text', visibility_check: true });
	// A later change keeps the rest.
	await tasks.updateTask(w.ctx, task.ROWID, { ds_extra: { visibility_check: false } });
	const got = await tasks.getTask(w.ctx, task.ROWID);
	assert.deepEqual(got.task.ds, { task_owner_id: PERSON, task_description_old: 'old text', visibility_check: false });
});

test('crew cannot change the form fields, and a field of another task type is refused', async () => {
	const { w, task } = await designTask();
	await rejects(tasks.updateTask(w.ctx, task.ROWID, { ds_extra: { vehicles: 'Van' } }), 400);
	w.db.people.push({ ROWID: '105747000000900003', first_name: 'Ian', last_name: 'Installer', is_active: true });
	const crew = w.as(['installer'], '105747000000900003');
	await tasks.addAssignee(w.ctx, task.ROWID, { person_id: '105747000000900003', role: 'member' });
	await rejects(tasks.updateTask(crew, task.ROWID, { ds_extra: { set_mandatory: true } }), 403);
});

test('the form can clear the required finish and the sign group; a sign group of another job is refused', async () => {
	const { w, task } = await designTask();
	w.db.signGroups.push({ ROWID: '105747000000900050', job_id: task.job_id, name: 'Front' }, { ROWID: '105747000000900051', job_id: '1', name: 'Other job' });
	await tasks.updateTask(w.ctx, task.ROWID, { sign_group_id: '105747000000900050', required_finish: '2027-01-10' });
	await rejects(tasks.updateTask(w.ctx, task.ROWID, { sign_group_id: '105747000000900051' }), 400);
	await tasks.updateTask(w.ctx, task.ROWID, { sign_group_id: null, required_finish: null });
	assert.equal(w.db.tasks[0].sign_group_id, null);
	assert.equal(w.db.tasks[0].required_finish, null);
});

test('fabrication form: Fab Manager, DS-only fields, and a spec checked against the new Fab Type', async () => {
	const w = makeWorld();
	const { job } = await jobs.createJob(w.ctx, { name: 'Pylon' });
	const { task } = await tasks.createTask(w.ctx, job.ROWID, { task_type: 'fabrication', kind: 'General', name: 'Cut' });
	const r = await tasks.updateTask(w.ctx, task.ROWID, {
		fab_manager_id: PERSON,
		kind: 'CCV',
		spec: { width_mm: 1200, reverse_cut: 'Yes', vinyl_brand_1: '3M' },
		ds_extra: { start_time: '07:30', management_review: 'Needed', job_start_at: '2027-01-10T07:00', production_date: '2027-01-09' },
	});
	assert.equal(String(w.db.tasks[0].fab_manager_id), PERSON);
	assert.deepEqual(JSON.parse(w.db.tasks[0].spec), { width_mm: 1200, reverse_cut: 'Yes', vinyl_brand_1: '3M' });
	assert.equal(r.task.ds.management_review, 'Needed');
	await rejects(tasks.updateTask(w.ctx, task.ROWID, { ds_extra: { start_time: '7.30am' } }), 400);
	await rejects(tasks.updateTask(w.ctx, task.ROWID, { ds_extra: { ohs_reported: 'Maybe' } }), 400);
	await rejects(tasks.updateTask(w.ctx, task.ROWID, { ds_extra: { vehicles: ['Other'] } }), 400); // an install field
});

test('install form: tools and vehicles from their lists, the location, and quote owner email', async () => {
	const w = makeWorld();
	const { job } = await jobs.createJob(w.ctx, { name: 'Pylon' });
	const { task } = await tasks.createTask(w.ctx, job.ROWID, { task_type: 'install', kind: 'Minor Task', name: 'Fit' });
	w.db.sites.push({ ROWID: '105747000000900060', name: 'Main St' });
	const r = await tasks.updateTask(w.ctx, task.ROWID, {
		site_id: '105747000000900060',
		ds_extra: { vehicles: ['Gordon the Truck', 'Gordon the Truck'], power_tools: ['4.5’ grinder'], quote_owner_email: 'owner@example.com', off_hire_required: 'No' },
	});
	assert.equal(String(w.db.tasks[0].site_id), '105747000000900060');
	assert.deepEqual(r.task.ds.vehicles, ['Gordon the Truck']);
	await rejects(tasks.updateTask(w.ctx, task.ROWID, { ds_extra: { ladders: ['Rope ladder'] } }), 400);
	await rejects(tasks.updateTask(w.ctx, task.ROWID, { ds_extra: { quote_owner_email: 'not an email' } }), 400);
	await rejects(tasks.updateTask(w.ctx, task.ROWID, { site_id: '105747000000900099' }), 404);
});
