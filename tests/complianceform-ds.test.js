'use strict';

// The Creator Workers_Tickets and Workers_Inductions forms: the DS-only fields kept in compliance_item.meta.ds (docs/DS_COMPARISON.md, section 19.9).
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeWorld, rejects } = require('./helpers');
const compliance = require('../lib/services/compliance');

const ME = '105747000000900001';
const ticketType = { ROWID: '105747000001500001', name: 'Working at Heights', compliance_kind: 'ticket', requires_expiry: 'false', reminder_offsets: '[30]' };
const inductionType = { ROWID: '105747000001500002', name: 'Site induction', compliance_kind: 'induction', requires_expiry: 'false', reminder_offsets: '[30]' };

test('a ticket keeps Description and notes and Training Authority; a renewal keeps them and restarts the reminders', async () => {
	const w = makeWorld();
	w.db.ctypes.push({ ...ticketType });
	const { item } = await compliance.createItem(w.ctx, { type_id: ticketType.ROWID, person_id: ME, ds_extra: { description_notes: 'Card in the office', training_authority: 'WorkSafe' } });
	assert.deepEqual(item.ds, { description_notes: 'Card in the office', training_authority: 'WorkSafe' });
	const row = w.db.citems.find((r) => String(r.ROWID) === item.id);
	row.meta = JSON.stringify({ ...JSON.parse(row.meta), lastSent: 30 });
	const u = await compliance.updateItem(w.ctx, item.id, { expiry_date: '2027-06-01', ds_extra: { edit_from_url: true } });
	assert.deepEqual(u.item.ds, { description_notes: 'Card in the office', training_authority: 'WorkSafe', edit_from_url: true });
	assert.equal(JSON.parse(w.db.citems.find((r) => String(r.ROWID) === item.id).meta).lastSent, undefined);
	await rejects(compliance.updateItem(w.ctx, item.id, { ds_extra: { induction_name: 'Crown' } }), 400);
	await rejects(compliance.updateItem(w.ctx, item.id, { ds_extra: { password: 'x' } }), 400);
});

test('an induction keeps Induction Name and Locations; an unknown location is refused', async () => {
	const w = makeWorld();
	w.db.ctypes.push({ ...inductionType });
	w.db.sites.push({ ROWID: '105747000002000001', name: 'Crown Casino' });
	const { item } = await compliance.createItem(w.ctx, { type_id: inductionType.ROWID, person_id: ME, ds_extra: { induction_name: 'Crown', site_ids: ['105747000002000001'] } });
	assert.deepEqual(item.ds, { induction_name: 'Crown', site_ids: ['105747000002000001'] });
	await rejects(compliance.updateItem(w.ctx, item.id, { ds_extra: { site_ids: ['105747000002999999'] } }), 404);
	await rejects(compliance.updateItem(w.ctx, item.id, { ds_extra: { induction_name: 'Elsewhere' } }), 400);
	const cleared = await compliance.updateItem(w.ctx, item.id, { ds_extra: { induction_name: null } });
	assert.deepEqual(cleared.item.ds, { site_ids: ['105747000002000001'] });
});
