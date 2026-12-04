'use strict';

/**
 * DS-only fields: fields of the Creator forms with no column of their own, kept as JSON in a `ds_extra` text column
 * (task, issue, swms; docs/DS_COMPARISON.md, section 19). Each form lists its keys and their kinds; nothing else is accepted.
 * Pure: no I/O.
 *
 * Field kinds: text (up to 9000 characters), person (a person ROWID), bool, yesno ('Yes' or 'No'), ids (a list of ROWIDs),
 * date (YYYY-MM-DD), datetime (YYYY-MM-DDTHH:MM), time (HH:MM), email, { one: [...] } (one of a list), { many: [...] } (some of a list).
 */
const ROWID = /^\d{1,19}$/;
const PATTERNS = {
	date: [/^\d{4}-\d{2}-\d{2}$/, 'a date (YYYY-MM-DD)'],
	datetime: [/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'a date and time'],
	time: [/^([01]\d|2[0-3]):[0-5]\d$/, 'a time (HH:MM)'],
	email: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'an email address'],
};
const MAX_STORED = 10000; // a Data Store text column

function parseExtra(text) {
	try {
		const v = text ? JSON.parse(text) : {};
		return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
	} catch {
		return {};
	}
}

/** Check one value against its kind: returns { value } or { error }. */
function checkValue(key, kind, raw) {
	if (typeof kind === 'object') {
		if (kind.one) return kind.one.includes(raw) ? { value: raw } : { error: `"${key}" must be one of: ${kind.one.join(', ')}.` };
		if (!Array.isArray(raw) || !raw.every((x) => kind.many.includes(x))) return { error: `"${key}" must be chosen from its list.` };
		return { value: [...new Set(raw)] };
	}
	if (kind === 'text') return typeof raw === 'string' && raw.length <= 9000 ? { value: raw } : { error: `"${key}" must be text of up to 9000 characters.` };
	if (kind === 'person') return ROWID.test(String(raw)) ? { value: String(raw) } : { error: `"${key}" must be a person.` };
	if (kind === 'bool') return typeof raw === 'boolean' ? { value: raw } : { error: `"${key}" must be yes or no.` };
	if (kind === 'yesno') return ['Yes', 'No'].includes(raw) ? { value: raw } : { error: `"${key}" must be Yes or No.` };
	if (kind === 'ids') {
		if (!Array.isArray(raw) || raw.length > 200 || !raw.every((x) => ROWID.test(String(x)))) return { error: `"${key}" must be a list of records.` };
		return { value: [...new Set(raw.map(String))] };
	}
	const [re, what] = PATTERNS[kind];
	return typeof raw === 'string' && raw.length <= 255 && re.test(raw) ? { value: raw } : { error: `"${key}" must be ${what}.` };
}

/**
 * Check a change to the DS-only fields of one form (`fields`: key -> kind) and merge it into what is stored.
 * An empty value (null, '' or an empty list) removes the field. Returns { value } (the JSON to store) or { error }.
 */
function mergeFields(fields, formName, storedText, change) {
	const out = parseExtra(storedText);
	for (const [key, raw] of Object.entries(change || {})) {
		const kind = Object.prototype.hasOwnProperty.call(fields, key) ? fields[key] : undefined;
		if (!kind) return { error: `"${key}" is not a field of the ${formName} form.` };
		if (raw === null || raw === '' || (Array.isArray(raw) && raw.length === 0)) {
			delete out[key];
			continue;
		}
		const checked = checkValue(key, kind, raw);
		if (checked.error) return checked;
		out[key] = checked.value;
	}
	const value = JSON.stringify(out);
	if (value.length > MAX_STORED) return { error: `The ${formName} form holds too much text.` };
	return { value };
}

/** The DS-only fields of the Issues form. */
const ISSUE_FIELDS = Object.freeze({
	report_date: 'date', // DS Date_field ("Date")
	edit_in_management: 'bool', // DS Edit_in_Management
	update_details: 'text', // DS Update_Details
	manager_email: 'email', // DS Manager_Email
	inform_also_1: 'email', // DS Inform_Also_1
	inform_also_2: 'email', // DS Inform_Also_2
});

/** The DS-only fields of the SWMS form (its "Internal Development" section). */
const SWMS_FIELDS = Object.freeze({
	redirection_url: Object.freeze({ one: ['Install Task'] }), // DS Redirection_URL
	editswms: 'bool',
	pmdashboard: 'bool',
	installdashboard: 'bool',
	allinstalltask: 'bool',
	edit_from_url: 'bool', // DS Edit_from_URL
});

/** The DS Employee_Database fields with no column of their own (docs/DS_COMPARISON.md, section 19.8). */
const WORKER_TYPES = Object.freeze(['Employee - FT Installer', 'Employee - Casual Installer', 'Employee - FT Fabricator', 'Employee - Casual Fabricator', 'Employee - Management', 'Subby - Local Installer', 'Subby - Local Fabricator', 'Subby - Local Wet Hire Contractor', 'Subby - Interstate']);
const PERSON_FIELDS = Object.freeze({
	prefix: Object.freeze({ one: ['Mr.', 'Mrs.', 'Ms.'] }), // DS Name prefix
	worker_type: Object.freeze({ one: WORKER_TYPES }), // DS Worker_Type
	trades_person: 'bool', // DS Trades_Person
	role: Object.freeze({ one: ['Project Manager', 'Trade Staff', 'Fab Manager', 'Install Coordinator'] }), // DS Role
	zoho_crm_user_id: 'text', // DS Zoho_CRM_User_ID
	check_the_edit: 'bool', // DS Check_the_Edit
	worked_app_id: 'text', // DS z_w_id ("Worked_App_ID")
});

/**
 * The DS Workers_Tickets and Workers_Inductions fields with no column of their own (docs/DS_COMPARISON.md, section 19.9).
 * Kept in compliance_item.meta under `ds`. Induction Name and Locations are for inductions only.
 */
const INDUCTION_NAMES = Object.freeze(['Crown', 'FED SQUARE', 'JLL', 'Melbourne Museum', 'OCEANA GLASS', 'Vicinity']);
const COMPLIANCE_FIELDS = Object.freeze({
	description_notes: 'text', // DS Description_and_notes (tickets)
	training_authority: 'text', // DS Training_Authority
	induction_name: Object.freeze({ one: INDUCTION_NAMES }), // DS Induction_Name (inductions)
	site_ids: 'ids', // DS Sites_Lookup "Locations" (inductions)
	edit_from_url: 'bool', // DS Developer Section, Edit_From_URL
});
const INDUCTION_ONLY = Object.freeze(['induction_name', 'site_ids']);

module.exports = { parseExtra, checkValue, mergeFields, ISSUE_FIELDS, SWMS_FIELDS, PERSON_FIELDS, WORKER_TYPES, COMPLIANCE_FIELDS, INDUCTION_ONLY, INDUCTION_NAMES };
