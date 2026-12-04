'use strict';

/**
 * The Creator DS task forms (Design_Task, Fabrication_Job1, Install_Job) have fields with no column of their own on `task`.
 * They are kept as JSON in `task.ds_extra`, and only the keys listed here for the task's type are accepted (docs/DS_COMPARISON.md, section 19).
 * web/src/lib/taskForms.ts lists the same keys: keep the two in step. Pure: no I/O.
 *
 * The field kinds are those of lib/domain/dsExtra.js.
 */
const { parseExtra, mergeFields } = require('./dsExtra');

const MANAGEMENT = Object.freeze({ one: Object.freeze(['Needed', 'Completed']) });

const VEHICLES = ['Renae the Renault', 'Dylan the D-Max', 'Colin the Crew Cab', 'Gordon the Truck', 'Trevor the Travel Tower', 'Staff Vehicle', 'Other'];
const GENERAL_TOOLS = ['Printed Materials', 'Tool Box', 'SAV Kit', 'Cleaning Kit', 'Haul Rope', 'Level', 'Tek Pack', 'Wall Mounting Pack', 'Socket Set', 'LED Repair Bag', 'VE Key', 'Electrical Key'];
const POWER_TOOLS = ['Cordless Drill', 'Cordless Impact Driver', 'Large Hilti Impact Drill', 'Cordless hammer drill', 'Heat Gun', 'Generator', 'Circular saw', 'Drop saw', 'Jig saw', 'Sabre Saw', '4.5’ grinder', '9’ grinder', 'Extension lead', 'Laser Level'];
const LADDERS = ['20 foot Ladder', '30 foot Ladder', '36 foot Ladder', '4 Step Jumbo', '5 Step Jumbo', 'Platform Ladder - Mini - 3.5m', 'Platform Ladder - Small - 3.8m', 'Platform Ladder - Medium - 4.1m', 'Platform Ladder - Large - 4.4m'];
const SAFETY_TOOLS = ['Hi vis vests', 'Harnesses', 'Abseil gear', 'Abseil rope', 'Tear Way Lanyards', 'Protective eye wear', 'Gloves', 'Ear plugs', 'Hard hats', 'Dust mask', 'Witches hats', 'T-tops', 'Barrier tape', 'Workman sign', 'Stop – go sign'];
const DIGGING_TOOLS = ['Wheel barrow', 'Shovel', 'Spade', 'Pick', 'Crow Bar', 'Star Picket Basher', 'Star Picket Remover', 'Sledge Hammer'];

// Fields all three forms have.
const COMMON = {
	task_description_old: 'text', // DS Task_Description2 ("Task Description OLD")
	sign_ids: 'ids', // DS Signs
	set_mandatory: 'bool', // DS Set_mandatory
	visibility_check: 'bool', // DS Visibility_Check
	task_desc_updated: 'yesno', // DS Task_Desc_Updated
};
// Fields the fabrication and install forms share.
const WORK = {
	file_name: 'text', // DS File_Name
	ve_server_location: 'text', // DS Location_of_files_on_VE_Server
	copy_from_parent: 'bool', // DS Copy_details_from_Parent_Task
	show_other_details: 'bool', // DS Show_Other_Details
	disable_team: 'bool', // DS Disable_the_Team_Leader_and_Member
	quote_owner_email: 'email', // DS Quote_Owner_email / Quoteowneremail
	management_review: MANAGEMENT, // DS Management_Review
};

const EXTRA_FIELDS = Object.freeze({
	design: Object.freeze({ ...COMMON, task_owner_id: 'person' /* DS Task_Owner */ }),
	fabrication: Object.freeze({
		...COMMON,
		...WORK,
		start_time: 'time', // DS Start_Time
		finish_time: 'time', // DS Finish_Time
		maintenance_date: 'date', // DS Maintenance_days
		redirect_page: 'text', // DS Redirect_Page
		team_leader_check: 'yesno', // DS Team_Leader_Check
		ohs_reported: MANAGEMENT, // DS OHS_Reported
		production_date: 'date', // DS Production_Date
		manufacturing_checklist: Object.freeze({ one: ['Manufacturing Job'] }), // DS Manufacturing_Job_Checklist
		ohs_issues: 'yesno', // DS Were_there_any_OH_S_issues_in_completing_the_job
		job_start_at_1: 'datetime', // DS What_was_your_job_start_time1
		issues_to_report: 'text', // DS Are_there_any_issues_for_this_job_that_you_need_to_inform_us_of
		other_notes: 'text', // DS Do_you_have_any_other_notes_on_this_job
		on_site_finish_at: 'datetime', // DS What_was_your_on_site_finish_time
		removed_material_destroy: 'yesno', // DS Removed_Material_Destroy1
		other_notes_1: 'text', // DS Do_you_have_any_other_notes_on_this_job1
		finish_at_answer: 'datetime', // DS What_was_your_finish_time
		job_start_at: 'datetime', // DS What_was_your_job_start_time
	}),
	install: Object.freeze({
		...COMMON,
		...WORK,
		ve_start_time: 'text', // DS VE_Start_Time
		on_site_start_time: 'text', // DS On_Site_Start_Time
		vehicles: Object.freeze({ many: VEHICLES }), // DS Vehicles
		off_hire_required: 'yesno', // DS Equipment_Off_Hire_Required
		off_hire_number: 'text', // DS Off_Hire_Number
		general_tools: Object.freeze({ many: GENERAL_TOOLS }),
		power_tools: Object.freeze({ many: POWER_TOOLS }),
		ladders: Object.freeze({ many: LADDERS }),
		safety_tools: Object.freeze({ many: SAFETY_TOOLS }),
		digging_tools: Object.freeze({ many: DIGGING_TOOLS }),
		other_tools: 'text',
		access_equipment: 'text', // DS Access_Equipment_and_Plant
		supplied_materials: 'text',
		for_testing: 'text',
		rich_text: 'text', // DS Rich_Text
		whs_reported: MANAGEMENT, // DS WHS_Reported
		update_workers: 'bool', // DS Update_Workers
	}),
});

/**
 * Check a change to the DS-only fields of a task of this type and merge it into what is stored.
 * An empty value (null, '' or an empty list) removes the field. Returns { value } (the JSON to store) or { error }.
 */
const mergeExtra = (taskType, storedText, change) => mergeFields(EXTRA_FIELDS[taskType] || {}, `${taskType} task`, storedText, change);

module.exports = { EXTRA_FIELDS, parseExtra, mergeExtra };
