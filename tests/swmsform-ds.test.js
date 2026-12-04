'use strict';

// The Creator SWMS form: the DS high-risk list (wording, order, two added items) and the Internal Development fields (swms.ds_extra).
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeWorld, rejects } = require('./helpers');
const jobs = require('../lib/services/jobs');
const tasks = require('../lib/services/tasks');
const swms = require('../lib/services/swms');
const D = require('../lib/domain/swms');

async function setup() {
	const w = makeWorld();
	const job = (await jobs.createJob(w.ctx, { name: 'Pylon Refresh' })).job;
	await tasks.createTask(w.ctx, String(job.ROWID), { task_type: 'install', name: 'Fit', kind: 'VE Install' });
	return { w, id: String(w.db.swms[0].ROWID) };
}

test('the high-risk list follows the DS form: its 21 checkboxes first, in DS order', () => {
	const ds = D.HAZARDS.filter((h) => !h.extra);
	assert.equal(ds.length, 21);
	assert.equal(ds[0].label, 'There is a risk of a person falling more than 2m');
	assert.equal(ds[7].key, 'excavation_mechanical');
	assert.equal(ds[16].key, 'tunnel');
	assert.equal(ds[20].label, 'Work involves tilt-up or precast concrete');
	assert.deepEqual(D.HAZARDS.filter((h) => h.extra).map((h) => h.key), ['excavation', 'explosives', 'lifting', 'public_access']);
});

test('a manager saves the SWMS form: DS PCBU fields, the new hazards and the Internal Development flags', async () => {
	const { w, id } = await setup();
	const r = await swms.updateSwms(w.ctx, id, {
		pcbu: { 'Direct Employer (PCBU)': 'Visual Exposure Pty Ltd', 'Contact email (PCBU)': 'safety@example.com' },
		hazards: ['excavation_mechanical', 'tunnel'],
		ds_extra: { redirection_url: 'Install Task', editswms: true },
	});
	assert.equal(r.swms.pcbu['Contact email (PCBU)'], 'safety@example.com');
	assert.deepEqual(r.swms.hazards, ['excavation_mechanical', 'tunnel']);
	assert.ok(r.swms.ppe.includes('Hi-vis vest'));
	assert.deepEqual(r.swms.ds, { redirection_url: 'Install Task', editswms: true });
	const again = await swms.updateSwms(w.ctx, id, { ds_extra: { editswms: false, pmdashboard: true } });
	assert.deepEqual(again.swms.ds, { redirection_url: 'Install Task', editswms: false, pmdashboard: true });
	await rejects(swms.updateSwms(w.ctx, id, { ds_extra: { redirection_url: 'Elsewhere' } }), 400);
	await rejects(swms.updateSwms(w.ctx, id, { ds_extra: { vehicles: ['Van'] } }), 400);
});
