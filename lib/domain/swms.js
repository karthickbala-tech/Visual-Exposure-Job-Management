'use strict';

/**
 * SWMS (safe work method statement) rules. Pure, no I/O.
 * Source: WORKFLOWS section 8 and FSD SW-1..SW-4, INS-1, INS-4.
 */
const STATUS = Object.freeze({
	CREATED: 'Created',
	PM_SIGNED: 'PM Signed',
	TL_SIGNED: 'TL Signed',
	NOT_REQUIRED: 'Not Required',
	// Set by the project manager after the team leader has signed (DS SWMS_Status: Completed, Closed).
	COMPLETED: 'Completed',
	CLOSED: 'Closed',
});

/** Statuses of a statement that has been signed off, or does not need signing. Such a statement is locked. */
const SIGNED_OFF = Object.freeze([STATUS.TL_SIGNED, STATUS.NOT_REQUIRED, STATUS.COMPLETED, STATUS.CLOSED]);

/** SWMS numbers run SWMS-0001, SWMS-0002 and so on. Pass the highest number in use (or null). */
function nextSwmsNumber(last) {
	const m = String(last || '').match(/^SWMS-(\d+)$/);
	return `SWMS-${String((m ? Number(m[1]) : 0) + 1).padStart(4, '0')}`;
}

/**
 * A project manager moves a fully signed statement on: Team leader signed, then Completed, then Closed.
 * Returns { ok: true, to } or { ok: false, code, reason }.
 */
function checkAdvance(status, { roles = [] } = {}) {
	if (!roles.some((r) => PM_SIGNERS.includes(r))) return { ok: false, code: 'not_allowed', reason: 'Only a project manager can complete or close a SWMS' };
	if (status === STATUS.TL_SIGNED) return { ok: true, to: STATUS.COMPLETED };
	if (status === STATUS.COMPLETED) return { ok: true, to: STATUS.CLOSED };
	return { ok: false, code: 'invalid_state', reason: status === STATUS.CLOSED ? 'Already Closed' : 'The team leader must sign first' };
}

/** Install types that do not get their own SWMS (subtasks follow the parent; external work has none). */
const NO_OWN_SWMS_KINDS = Object.freeze(['VE Subtask', 'Minor Task', 'External Install', 'Print Only']);

const PM_SIGNERS = Object.freeze(['admin', 'project_manager', 'install_coordinator']);

/** Does this task get a SWMS created with it? */
const needsSwms = (taskType, kind) => taskType === 'install' && !NO_OWN_SWMS_KINDS.includes(kind);

/**
 * Can `who` ('pm' or 'tl') sign a SWMS in `status`?
 * Returns { ok: true, to } or { ok: false, code, reason }.
 */
function checkSign(status, who, { roles = [], isLead = false } = {}) {
	if (who === 'pm') {
		if (!roles.some((r) => PM_SIGNERS.includes(r))) return { ok: false, code: 'not_allowed', reason: 'Only a project manager can sign as work manager' };
		if (status !== STATUS.CREATED) return { ok: false, code: 'invalid_state', reason: `Already ${status}` };
		return { ok: true, to: STATUS.PM_SIGNED };
	}
	if (who === 'tl') {
		if (!isLead) return { ok: false, code: 'not_allowed', reason: 'Only the team leader on this task can sign as team leader' };
		if (status !== STATUS.PM_SIGNED) {
			return { ok: false, code: 'invalid_state', reason: status === STATUS.CREATED ? 'The project manager must sign first' : `Already ${status}` };
		}
		return { ok: true, to: STATUS.TL_SIGNED };
	}
	return { ok: false, code: 'invalid_state', reason: 'Unknown signer' };
}


/**
 * High-risk work categories a SWMS can flag: the DS SWMS "High Risk Contruction Work" checkboxes, in DS order with the DS wording
 * (docs/DS_COMPARISON.md, section 19.5), then four the app had before (kept so statements that ticked them still show them).
 * The keys are what is stored; only the labels and the order follow Creator.
 */
const HAZARDS = Object.freeze([
	{ key: 'falls', label: 'There is a risk of a person falling more than 2m' },
	{ key: 'mobile_plant', label: 'There is movement of powered mobile plant (EWP, Cranes, Excavators, etc)' },
	{ key: 'electrical', label: 'Work is on or near energised electrical installations or services (Power lines)' },
	{ key: 'hot_works', label: 'Hot works' },
	{ key: 'roads_rail', label: 'Work is on or adjacent to roadways or railways used by road or rail traffic' },
	{ key: 'dust', label: 'Dust producing activities' },
	{ key: 'telecom_tower', label: 'Work near telecommunication towers' },
	{ key: 'excavation_mechanical', label: 'Excavation of a hole or trench using mechanical equipment (Underground Assets)' },
	{ key: 'trench_tunnel', label: 'Work involves a trench or shaft if the excavated depth is more than 1.5m' },
	{ key: 'water', label: 'Work is in, over or adjacent to water or other liquids where there is a risk of drowning' },
	{ key: 'asbestos', label: 'Work involves removal or likely disturbance of asbestos (Note: preparation of an asbestos control plan is taken to be preparation of a SWMS)' },
	{ key: 'hazardous_substances', label: 'Use/Storage/Disposal of Hazardous Substances and Dangerous Goods' },
	{ key: 'extreme_temperature', label: 'Work is in an area where there are artificial extremes of temperature' },
	{ key: 'gas_mains', label: 'Work is on or near pressurised gas distribution mains or piping' },
	{ key: 'flammable_atmosphere', label: 'Work is in an area that may have a contaminated or flammable atmosphere' },
	{ key: 'demolition', label: 'Work involving demolition' },
	{ key: 'tunnel', label: 'Work involving a tunnel' },
	{ key: 'confined_space', label: 'Work involves a confined space' },
	{ key: 'temporary_support', label: 'There are structural alterations that require temporary support to prevent collapse' },
	{ key: 'chemical_lines', label: 'Work is on or near chemical, fuel or refrigerant lines' },
	{ key: 'tilt_precast', label: 'Work involves tilt-up or precast concrete' },
	// Not on the DS form; kept for statements made before.
	{ key: 'excavation', label: 'Excavation deeper than 1.5 metres', extra: true },
	{ key: 'explosives', label: 'Use of explosives', extra: true },
	{ key: 'lifting', label: 'Crane or lifting operations', extra: true },
	{ key: 'public_access', label: 'Work near the public or an occupied area', extra: true },
]);
const HAZARD_KEYS = HAZARDS.map((h) => h.key);

/**
 * Protective equipment (PPE) a SWMS can list, as stored. The DS PPE checkboxes map onto these (web/src/lib/swmsForm.ts);
 * Welding mask or face shield and Long sleeves and pants are not on the DS form.
 */
const PPE_ITEMS = Object.freeze(['Hard hat', 'Hi-vis vest', 'Safety boots', 'Safety glasses', 'Gloves', 'Hearing protection', 'Dust mask or respirator', 'Harness and fall arrest', 'Sun protection', 'Welding mask or face shield', 'Long sleeves and pants', 'Breathing apparatus', 'Full face shield']);

/** Ticking a hazard ticks the PPE it normally needs. Only ever adds: unticking a hazard never removes PPE. */
const PPE_FOR = Object.freeze({
	falls: ['Harness and fall arrest', 'Hard hat', 'Safety boots'],
	telecom_tower: ['Harness and fall arrest', 'Hard hat'],
	demolition: ['Hard hat', 'Dust mask or respirator', 'Safety glasses', 'Hearing protection'],
	asbestos: ['Dust mask or respirator', 'Gloves', 'Long sleeves and pants'],
	confined_space: ['Hard hat', 'Dust mask or respirator'],
	electrical: ['Gloves', 'Safety glasses'],
	roads_rail: ['Hi-vis vest', 'Hard hat', 'Safety boots'],
	mobile_plant: ['Hi-vis vest', 'Hard hat', 'Safety boots'],
	hot_works: ['Welding mask or face shield', 'Gloves', 'Long sleeves and pants', 'Safety glasses'],
	lifting: ['Hard hat', 'Gloves', 'Safety boots'],
	dust: ['Dust mask or respirator', 'Safety glasses'],
	excavation_mechanical: ['Hard hat', 'Hi-vis vest', 'Safety boots'],
	tunnel: ['Hard hat', 'Dust mask or respirator'],
});
const autoPpe = (hazards = []) => [...new Set(hazards.flatMap((h) => PPE_FOR[h] || []))];

/** PPE ticks are only ever added (never removed) by edits and by automatic rules. */
const mergePpe = (existing = [], incoming = []) => [...new Set([...existing, ...incoming])];

/** INS-4: the team leader cannot finish the pre-job checklist until the SWMS is signed (or not needed). */
const allowsPreJobChecklist = (status) => SIGNED_OFF.includes(status);

module.exports = { STATUS, SIGNED_OFF, nextSwmsNumber, checkAdvance, NO_OWN_SWMS_KINDS, PM_SIGNERS, needsSwms, checkSign, mergePpe, allowsPreJobChecklist, HAZARDS, HAZARD_KEYS, PPE_ITEMS, PPE_FOR, autoPpe };
