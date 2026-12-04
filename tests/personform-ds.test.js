'use strict';

// The Creator Employee_Database form: the DS fields with no column of their own (person.ds_extra, docs/DS_COMPARISON.md, section 19.8).
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeWorld, rejects } = require('./helpers');
const people = require('../lib/services/people');
const P = require('../lib/domain/profile');

test('a manager saves the DS fields of a worker; they come back as ds and the raw column is not sent', async () => {
	const w = makeWorld();
	const pm = w.as(['project_manager'], '105747000000900002');
	const made = await people.createPerson(pm, { first_name: 'Sam', email: 'sam@example.test', ds_extra: { worker_type: 'Employee - FT Installer', prefix: 'Mr.' } });
	const id = String(made.person.ROWID);
	assert.deepEqual(made.person.ds, { worker_type: 'Employee - FT Installer', prefix: 'Mr.' });
	assert.equal(made.person.ds_extra, undefined);
	const u = await people.updatePerson(pm, id, { ds_extra: { prefix: null, trades_person: true, role: 'Trade Staff', zoho_crm_user_id: '1234', check_the_edit: true, worked_app_id: '77' } });
	assert.deepEqual(u.person.ds, { worker_type: 'Employee - FT Installer', trades_person: true, role: 'Trade Staff', zoho_crm_user_id: '1234', check_the_edit: true, worked_app_id: '77' });
	assert.equal((await people.getPerson(pm, id)).person.ds.role, 'Trade Staff');
	await rejects(people.updatePerson(pm, id, { ds_extra: { worker_type: 'Pilot' } }), 400);
	await rejects(people.updatePerson(pm, id, { ds_extra: { hourly_rate: 50 } }), 400);
	await rejects(people.updatePerson(w.as(['viewer']), id, { ds_extra: { role: 'Trade Staff' } }), 403);
});

test('personal details follow the DS order: Personal Address, Sex, Date of Birth, ...', () => {
	assert.deepEqual(P.KEYS.slice(0, 3), ['address', 'sex', 'date_of_birth']);
	assert.equal(P.FIELDS.address.label, 'Personal Address');
});
