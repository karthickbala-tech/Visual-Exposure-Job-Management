'use strict';

// The job form as in the Creator DS (Jobs): the "Developer Section" and "Not Needed or not visible?" fields.
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeWorld, rejects } = require('./helpers');
const jobs = require('../lib/services/jobs');
const tasks = require('../lib/services/tasks');
const { parseFlags } = require('../lib/domain/taskRules');

const OWNER = '105747000000900007';

test('an administrator sets the DS system fields; the flags live in the flags text and come back as yes/no', async () => {
	const w = makeWorld();
	const { job } = await jobs.createJob(w.ctx, { name: 'Pylon', expected_finish: '2027-01-10', server_path: 'M:\\Pylon' });
	await jobs.updateJob(w.ctx, job.ROWID, {
		set_mandatory: true,
		two_way_sync: true,
		profit_changed: true,
		job_status: 'Inactive',
		job_owner_id: OWNER,
		manufacturing_owner_id: OWNER,
		owner_email: 'owner@ve.test',
	});
	const row = w.db.jobs[0];
	assert.equal(row.job_status, 'Inactive');
	assert.equal(String(row.job_owner_id), OWNER);
	assert.equal(row.owner_email, 'owner@ve.test');
	assert.deepEqual(parseFlags(row.flags), { set_mandatory: true, two_way_sync: true, profit_changed: true });
	assert.equal(row.set_mandatory, undefined, 'no column of its own');

	const view = (await jobs.getJob(w.ctx, job.ROWID)).job;
	assert.equal(view.set_mandatory, true);
	assert.equal(view.close_all_task, false);
	assert.equal(view.job_has_install_tasks, 'No');

	// Clearing one flag keeps the others.
	await jobs.updateJob(w.ctx, job.ROWID, { two_way_sync: false });
	assert.deepEqual(parseFlags(w.db.jobs[0].flags), { set_mandatory: true, two_way_sync: false, profit_changed: true });
});

test('only an administrator may change the DS system fields; a bad email or status is refused', async () => {
	const w = makeWorld();
	const { job } = await jobs.createJob(w.ctx, { name: 'Pylon', expected_finish: '2027-01-10', server_path: 'M:\\Pylon' });
	const pm = w.as(['project_manager'], '105747000000900002');
	await rejects(jobs.updateJob(pm, job.ROWID, { job_owner_id: OWNER }), 403);
	await rejects(jobs.updateJob(pm, job.ROWID, { close_all_task: true }), 403);
	await rejects(jobs.updateJob(w.ctx, job.ROWID, { owner_email: 'not-an-email' }), 400);
	await rejects(jobs.updateJob(w.ctx, job.ROWID, { job_status: 'Closed' }), 400);
	await jobs.updateJob(w.ctx, job.ROWID, { owner_email: '' }); // cleared
});

test('Job Has Install Tasks and Job Has Fab Tasks are worked out from the tasks', async () => {
	const w = makeWorld();
	const { job } = await jobs.createJob(w.ctx, { name: 'Pylon' });
	await tasks.createTask(w.ctx, job.ROWID, { task_type: 'fabrication', kind: 'General', name: 'Cut' });
	const view = (await jobs.getJob(w.ctx, job.ROWID)).job;
	assert.equal(view.job_has_fab_tasks, 'Yes');
	assert.equal(view.job_has_install_tasks, 'No');
});
