'use strict';

/**
 * The Creator DS task forms (Design_Task, Fabrication_Job1, Install_Job) have fields with no column of their own on `task`.
 * They are kept as JSON in `task.ds_extra`, and only the keys listed here for the task's type are accepted (docs/DS_COMPARISON.md, section 19).
 * Pure: no I/O.
 *
 * Field kinds: text (up to 9000 characters), person (a person ROWID), bool, yesno ('Yes' or 'No'), ids (a list of ROWIDs).
 */
const EXTRA_FIELDS = Object.freeze({
	design: Object.freeze({
		task_owner_id: 'person', // DS Task_Owner
		task_description_old: 'text', // DS Task_Description2 ("Task Description OLD")
		sign_ids: 'ids', // DS Signs
		set_mandatory: 'bool', // DS Set_mandatory
		visibility_check: 'bool', // DS Visibility_Check
		task_desc_updated: 'yesno', // DS Task_Desc_Updated
	}),
	fabrication: Object.freeze({}),
	install: Object.freeze({}),
});

const ROWID = /^\d{1,19}$/;

function parseExtra(text) {
	try {
		const v = text ? JSON.parse(text) : {};
		return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
	} catch {
		return {};
	}
}

/**
 * Check a change to the DS-only fields of a task of this type and merge it into what is stored.
 * An empty value (null, '' or an empty list) removes the field. Returns { value } (the JSON to store) or { error }.
 */
function mergeExtra(taskType, storedText, change) {
	const allowed = EXTRA_FIELDS[taskType] || {};
	const out = parseExtra(storedText);
	for (const [key, raw] of Object.entries(change || {})) {
		const kind = allowed[key];
		if (!kind) return { error: `"${key}" is not a field of the ${taskType} task form.` };
		if (raw === null || raw === '' || (Array.isArray(raw) && raw.length === 0)) {
			delete out[key];
			continue;
		}
		if (kind === 'text') {
			if (typeof raw !== 'string' || raw.length > 9000) return { error: `"${key}" must be text of up to 9000 characters.` };
			out[key] = raw;
		} else if (kind === 'person') {
			if (!ROWID.test(String(raw))) return { error: `"${key}" must be a person.` };
			out[key] = String(raw);
		} else if (kind === 'bool') {
			if (typeof raw !== 'boolean') return { error: `"${key}" must be yes or no.` };
			out[key] = raw;
		} else if (kind === 'yesno') {
			if (!['Yes', 'No'].includes(raw)) return { error: `"${key}" must be Yes or No.` };
			out[key] = raw;
		} else if (kind === 'ids') {
			if (!Array.isArray(raw) || raw.length > 200 || !raw.every((x) => ROWID.test(String(x)))) return { error: `"${key}" must be a list of records.` };
			out[key] = [...new Set(raw.map(String))];
		}
	}
	const value = JSON.stringify(out);
	if (value.length > 10000) return { error: 'The task form holds too much text.' };
	return { value };
}

module.exports = { EXTRA_FIELDS, parseExtra, mergeExtra };
