'use strict';

// The Creator Equipment_Register form: the DS fields with no column of their own, kept in the item's data (docs/DS_COMPARISON.md, section 19.7).
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeWorld, rejects } = require('./helpers');
const reg = require('../lib/services/registers');

const ME = '105747000000900001';

test('equipment keeps the DS fields: model, serial number, notes, entered by and the dates', async () => {
	const w = makeWorld();
	const a = await reg.createEquipment(w.ctx, { name: 'Scissor lift', model: 'GS-1930', serial_number: 'SN 42', entered_by_id: ME, purchase_date: '2025-03-01', is_active: true });
	assert.deepEqual(a.item.ds, { is_active: true, model: 'GS-1930', serial_number: 'SN 42', entered_by_id: ME, purchase_date: '2025-03-01', entered_by_name: 'Test User' });
	const u = await reg.updateEquipment(w.ctx, a.item.id, { model: '', tool_notes: 'Battery replaced', warranty_expiry: '2027-03-01', is_active: false });
	assert.equal(u.item.ds.model, undefined);
	assert.equal(u.item.ds.tool_notes, 'Battery replaced');
	assert.equal(u.item.ds.warranty_expiry, '2027-03-01');
	assert.equal(u.item.ds.is_active, false);
	const h = await reg.equipmentHistory(w.ctx, a.item.id);
	const labels = h.items[0].changes.map((c) => c.label);
	for (const l of ['Model', 'Tool Notes', 'Warranty Expiry Date', 'Is Active']) assert.ok(labels.includes(l), l);
	await rejects(reg.updateEquipment(w.ctx, a.item.id, { purchase_date: 'soon' }), 400);
});
