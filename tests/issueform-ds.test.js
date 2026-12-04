'use strict';

// The Creator Issues form: subject and location now editable, and the DS-only fields of its Hidden section (issue.ds_extra).
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeWorld, rejects } = require('./helpers');
const issues = require('../lib/services/issues');
const { mergeFields, ISSUE_FIELDS } = require('../lib/domain/dsExtra');

const CREW = '105747000000900001';

test('a manager saves the Issues form: subject, location and the Hidden fields, logged as changes', async () => {
	const w = makeWorld();
	w.db.sites.push({ ROWID: '105747000000900060', name: 'Main St' });
	const { issue } = await issues.createIssue(w.ctx, { subject: 'Bracket missing', description: 'Left side' });
	const r = await issues.updateIssue(w.ctx, issue.ROWID, {
		subject: 'Bracket missing on pylon',
		site_id: '105747000000900060',
		ds_extra: { report_date: '2026-12-01', edit_in_management: true, manager_email: 'pm@example.com' },
	});
	assert.equal(r.issue.subject, 'Bracket missing on pylon');
	assert.deepEqual(r.issue.ds, { report_date: '2026-12-01', edit_in_management: true, manager_email: 'pm@example.com' });
	const got = await issues.getIssue(w.ctx, issue.ROWID);
	assert.equal(got.issue.ds.manager_email, 'pm@example.com');
	const logged = JSON.parse(w.db.activity.filter((a) => a.activity_type === 'updated').pop().payload);
	assert.deepEqual(logged.map((c) => c.label).sort(), ['Hidden fields', 'Issue Subject', 'Location']);
	await rejects(issues.updateIssue(w.ctx, issue.ROWID, { ds_extra: { inform_also_1: 'not an email' } }), 400);
	await rejects(issues.updateIssue(w.ctx, issue.ROWID, { site_id: '105747000000900099' }), 404);
});

test('the reporter edits the subject of their issue but not the Hidden fields', async () => {
	const w = makeWorld();
	w.db.people.push({ ROWID: CREW, first_name: 'Ian', last_name: 'Installer', is_active: true });
	const crew = w.as(['installer'], CREW);
	const { issue } = await issues.createIssue(crew, { subject: 'Loose panel', department: 'Install' });
	await issues.updateIssue(crew, issue.ROWID, { subject: 'Loose panel, west face' });
	await rejects(issues.updateIssue(crew, issue.ROWID, { ds_extra: { edit_in_management: true } }), 403);
});

test('only the Issues form keys are accepted', () => {
	assert.match(mergeFields(ISSUE_FIELDS, 'Issues', null, { vehicles: ['Van'] }).error, /not a field of the Issues form/);
	assert.deepEqual(JSON.parse(mergeFields(ISSUE_FIELDS, 'Issues', '{"update_details":"x"}', { update_details: '' }).value), {});
});
