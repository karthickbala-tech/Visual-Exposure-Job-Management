/**
 * The Creator DS SWMS form (docs/DS_COMPARISON.md, section 19.5): the company (PCBU) fields of "Job Details", kept in swms.pcbu
 * under their DS labels, and the DS PPE checkboxes, mapped onto the PPE names the app stores (lib/domain/swms.js PPE_ITEMS).
 */

/** Job Details fields kept in swms.pcbu. `from`: an older key whose value starts the field when it is empty (the PCBU defaults). */
export const PCBU_FIELDS: { key: string; required?: boolean; type?: 'email' | 'tel'; from?: string }[] = [
	{ key: 'Direct Employer (PCBU)', required: true, from: 'Name' },
	{ key: 'Direct Employers Company Name', required: true, from: 'Name' },
	{ key: 'Principal Contractor (If not Visual Exposure)' },
	{ key: 'Contact email (PCBU)', required: true, type: 'email' },
	{ key: 'Contact email (Company)', type: 'email' },
	{ key: 'Contact Email (PC)', type: 'email' },
	{ key: 'Contact Phone (PCBU)', type: 'tel', from: 'Phone' },
	{ key: 'Contact Phone (Company)', type: 'tel' },
	{ key: 'Contact Phone (PC)', type: 'tel' },
];

/** The DS PPE checkboxes in DS order: DS label, then the stored name. */
export const DS_PPE: { label: string; item: string }[] = [
	{ label: 'Hi Visibility Clothing', item: 'Hi-vis vest' },
	{ label: 'Safety Boots', item: 'Safety boots' },
	{ label: 'Hand Protection', item: 'Gloves' },
	{ label: 'Hearing Protection', item: 'Hearing protection' },
	{ label: 'Safety Glasses', item: 'Safety glasses' },
	{ label: 'Full Face Shield', item: 'Full face shield' },
	{ label: 'Face Mask', item: 'Dust mask or respirator' },
	{ label: 'Breathing Apparatus', item: 'Breathing apparatus' },
	{ label: 'Hard Hat', item: 'Hard hat' },
	{ label: 'Sun Protection', item: 'Sun protection' },
	{ label: 'Fall Arrest Harness', item: 'Harness and fall arrest' },
];

/** The DS "Internal Development" checkboxes, kept in swms.ds_extra (lib/domain/dsExtra.js SWMS_FIELDS). */
export const SWMS_FLAGS: { key: string; label: string }[] = [
	{ key: 'editswms', label: 'editswms' },
	{ key: 'pmdashboard', label: 'pmdashboard' },
	{ key: 'installdashboard', label: 'installdashboard' },
	{ key: 'allinstalltask', label: 'allinstalltask' },
	{ key: 'edit_from_url', label: 'Edit from URL' },
];
