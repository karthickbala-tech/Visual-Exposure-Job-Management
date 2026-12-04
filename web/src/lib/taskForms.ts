/**
 * The Creator DS task forms, section by section and field by field in DS order, with the DS labels (docs/DS_COMPARISON.md, section 19).
 * `col` fields are task columns; `ds` fields are the DS-only ones the server keeps in task.ds_extra (lib/domain/taskForms.js lists
 * the same keys and choice lists: keep the two in step); `spec` fields are the fabrication spec (lib/domain/fab.js).
 * `ro` fields are worked out by the app and shown read-only. The DS "plaintext" notes (Non_Team_Leader, Team_Leader) hold no data and are left out.
 */
import { TASK_KINDS } from './taskKinds';
import type { TaskType } from './taskKinds';

export type FieldKind =
	| 'text' | 'textarea' | 'date' | 'datetime' | 'time' | 'email' | 'number' | 'select' | 'many' | 'person' | 'site' | 'check' | 'yesno' | 'signs' | 'signgroup' | 'url';

/** Values the app works out, shown read-only. */
export type ReadOnlyKey =
	| 'stage' | 'sub_stage' | 'swms_status' | 'completed_at' | 'booked_hours' | 'labour_cost' | 'attachments' | 'job' | 'job_link' | 'created'
	| 'team_leader' | 'team_members' | 'assigned_to' | 'edit_record' | 'view_record' | 'variance' | 'quoted_hours_ia' | 'booked_hours_ia' | 'labour_cost_ia'
	| 'parent_or_sub' | 'parent_task' | 'start_at' | 'finish_at' | 'repeat_on' | 'repeat_every' | 'repeat_unit' | 'repeat_days' | 'hours_by_rate'
	| 'deal_link' | 'fab_manager_email' | 'equipment' | 'site_contact' | 'site_street' | 'site_suburb' | 'site_state' | 'site_postcode' | 'maps' | 'swms_link';

export type FormField =
	| { label: string; source: 'col' | 'ds' | 'spec'; key: string; kind: FieldKind; options?: string[]; noBlank?: boolean; required?: boolean; max?: number; hint?: string }
	| { label: string; source: 'ro'; key: ReadOnlyKey; hint?: string };

/** `spec`: the section is shown only for fabrication tasks of that Fab Type (CNC covers CNC Laser and CNC Router). */
export interface FormSectionDef { title: string; spec?: 'CCV' | 'CNC' | 'CLB'; fields: FormField[] }

export const specMatches = (spec: FormSectionDef['spec'], kind: string) => !spec || (spec === 'CNC' ? /^CNC/.test(kind) : kind === spec);

const COST_TYPES = ['Fab', 'Parent'];
const MANAGEMENT = ['Needed', 'Completed'];
const FAB_TYPES = ['CCV', 'CNC Laser', 'CNC Router', 'CLB', 'General', 'Metal', 'Paint', 'LED', 'Pack', 'Workshop', 'Maintenance'];
const VEHICLES = ['Renae the Renault', 'Dylan the D-Max', 'Colin the Crew Cab', 'Gordon the Truck', 'Trevor the Travel Tower', 'Staff Vehicle', 'Other'];
const GENERAL_TOOLS = ['Printed Materials', 'Tool Box', 'SAV Kit', 'Cleaning Kit', 'Haul Rope', 'Level', 'Tek Pack', 'Wall Mounting Pack', 'Socket Set', 'LED Repair Bag', 'VE Key', 'Electrical Key'];
const POWER_TOOLS = ['Cordless Drill', 'Cordless Impact Driver', 'Large Hilti Impact Drill', 'Cordless hammer drill', 'Heat Gun', 'Generator', 'Circular saw', 'Drop saw', 'Jig saw', 'Sabre Saw', '4.5’ grinder', '9’ grinder', 'Extension lead', 'Laser Level'];
const LADDERS = ['20 foot Ladder', '30 foot Ladder', '36 foot Ladder', '4 Step Jumbo', '5 Step Jumbo', 'Platform Ladder - Mini - 3.5m', 'Platform Ladder - Small - 3.8m', 'Platform Ladder - Medium - 4.1m', 'Platform Ladder - Large - 4.4m'];
const SAFETY_TOOLS = ['Hi vis vests', 'Harnesses', 'Abseil gear', 'Abseil rope', 'Tear Way Lanyards', 'Protective eye wear', 'Gloves', 'Ear plugs', 'Hard hats', 'Dust mask', 'Witches hats', 'T-tops', 'Barrier tape', 'Workman sign', 'Stop – go sign'];
const DIGGING_TOOLS = ['Wheel barrow', 'Shovel', 'Spade', 'Pick', 'Crow Bar', 'Star Picket Basher', 'Star Picket Remover', 'Sledge Hammer'];

const CREW_HINT = 'Set in "Manage this task".';
const RATE_HINT = 'Split by pay rate on the Hours page.';
const STAGE_HINT = 'Changed with the stage buttons on the task page.';

export const TASK_FORMS: Partial<Record<TaskType, FormSectionDef[]>> = {
	// DS Design_Task (45 fields).
	design: [
		{
			title: 'Section',
			fields: [
				{ label: 'Task Name', source: 'col', key: 'name', kind: 'text', required: true, max: 200 },
				{ label: 'Design Type', source: 'col', key: 'kind', kind: 'select', options: TASK_KINDS.design, noBlank: true },
				{ label: 'Task Description', source: 'col', key: 'description', kind: 'textarea', max: 9000 },
				{ label: 'Project Manager', source: 'col', key: 'pm_id', kind: 'person' },
				{ label: 'Stage', source: 'ro', key: 'stage', hint: STAGE_HINT },
				{ label: 'Required Finish', source: 'col', key: 'required_finish', kind: 'date' },
				{ label: 'Completed', source: 'ro', key: 'completed_at' },
				{ label: 'Quoted Hours', source: 'col', key: 'quoted_hours', kind: 'number' },
				{ label: 'Booked Hours', source: 'ro', key: 'booked_hours', hint: 'From the hours booked on the task.' },
				{ label: 'Labour Cost', source: 'ro', key: 'labour_cost' },
				{ label: 'Attachments', source: 'ro', key: 'attachments' },
			],
		},
		{
			title: 'Other Details',
			fields: [
				{ label: 'Folder Location on Server', source: 'col', key: 'workdrive_url', kind: 'url', max: 255 },
				{ label: 'Group Description', source: 'col', key: 'group_description', kind: 'textarea', max: 9000 },
				{ label: 'Folder Location ID', source: 'col', key: 'workdrive_folder_id', kind: 'text', max: 100 },
				{ label: 'Task Description OLD', source: 'ds', key: 'task_description_old', kind: 'textarea', max: 9000 },
				{ label: 'CRM Quote ID', source: 'col', key: 'quote_id', kind: 'text', max: 50 },
				{ label: 'Signs', source: 'ds', key: 'sign_ids', kind: 'signs' },
				{ label: 'Jobs', source: 'ro', key: 'job' },
				{ label: 'Jobs Link', source: 'ro', key: 'job_link' },
				{ label: 'CRM Deal', source: 'col', key: 'crm_deal_id', kind: 'text', max: 50 },
				{ label: 'Sign Group', source: 'col', key: 'sign_group_id', kind: 'signgroup' },
				{ label: 'Cost Type', source: 'col', key: 'cost_type', kind: 'select', options: COST_TYPES },
			],
		},
		{
			title: 'Not Needed?',
			fields: [
				{ label: 'Internal Task Notes', source: 'col', key: 'notes', kind: 'textarea', max: 9000 },
				{ label: 'Quoted Hours - IA', source: 'ro', key: 'quoted_hours_ia' },
				{ label: 'Booked Hours - IA', source: 'ro', key: 'booked_hours_ia' },
				{ label: 'Labour Cost  - IA', source: 'ro', key: 'labour_cost_ia' },
				{ label: 'Team Leader', source: 'ro', key: 'team_leader', hint: CREW_HINT },
				{ label: 'Team Member', source: 'ro', key: 'team_members' },
				{ label: 'Task Owner', source: 'ds', key: 'task_owner_id', kind: 'person' },
				{ label: 'Task Assigned to', source: 'ro', key: 'assigned_to' },
				{ label: 'Attachment Second', source: 'ro', key: 'attachments' },
				{ label: 'Attachment Pdf', source: 'ro', key: 'attachments' },
				{ label: 'Attachment Main', source: 'ro', key: 'attachments' },
				{ label: 'Created', source: 'ro', key: 'created' },
			],
		},
		{
			title: 'Internal Field',
			fields: [
				{ label: 'Set mandatory', source: 'ds', key: 'set_mandatory', kind: 'check' },
				{ label: 'Visibility Check', source: 'ds', key: 'visibility_check', kind: 'check' },
				{ label: 'Variance', source: 'ro', key: 'variance' },
				{ label: 'Edit Record', source: 'ro', key: 'edit_record' },
				{ label: 'View Record', source: 'ro', key: 'view_record' },
				{ label: 'Task Desc Updated', source: 'ds', key: 'task_desc_updated', kind: 'yesno' },
			],
		},
	],

	// DS Fabrication_Job1.
	fabrication: [
		{
			title: 'Section',
			fields: [
				{ label: 'Task Name', source: 'col', key: 'name', kind: 'text', required: true, max: 200 },
				{ label: 'Task Description', source: 'col', key: 'description', kind: 'textarea', max: 9000 },
				{ label: 'Fab Type', source: 'col', key: 'kind', kind: 'select', options: FAB_TYPES, noBlank: true, hint: 'A new Fab Type starts its spec fields again.' },
				{ label: 'Fab Manager', source: 'col', key: 'fab_manager_id', kind: 'person' },
				{ label: 'Team Leader', source: 'ro', key: 'team_leader', hint: CREW_HINT },
				{ label: 'Team Member', source: 'ro', key: 'team_members' },
				{ label: 'Scheduled Date', source: 'col', key: 'scheduled_date', kind: 'date' },
				{ label: 'Quoted Hours', source: 'col', key: 'quoted_hours', kind: 'number' },
				{ label: 'Start Time', source: 'ds', key: 'start_time', kind: 'time' },
				{ label: 'Proposed Hours', source: 'col', key: 'proposed_hours', kind: 'number' },
				{ label: 'Parent or Sub', source: 'ro', key: 'parent_or_sub' },
				{ label: 'Parent Fabrication Task ID', source: 'ro', key: 'parent_task' },
			],
		},
		{
			title: 'Files',
			fields: [
				{ label: 'File Name', source: 'ds', key: 'file_name', kind: 'text', max: 255 },
				{ label: 'Location of files on VE Server', source: 'ds', key: 've_server_location', kind: 'text', max: 255 },
				{ label: 'Copy details from Parent Task', source: 'ds', key: 'copy_from_parent', kind: 'check' },
				{ label: 'Show Other Details', source: 'ds', key: 'show_other_details', kind: 'check' },
			],
		},
		{
			title: 'Other Details',
			fields: [
				{ label: 'Group Description from Quote group', source: 'col', key: 'group_description', kind: 'textarea', max: 9000 },
				{ label: 'Stage', source: 'ro', key: 'stage', hint: STAGE_HINT },
				{ label: 'Sub Stage', source: 'ro', key: 'sub_stage' },
				{ label: 'Cost Type', source: 'col', key: 'cost_type', kind: 'select', options: COST_TYPES },
				{ label: 'Jobs', source: 'ro', key: 'job' },
				{ label: 'Jobs Link', source: 'ro', key: 'job_link' },
				{ label: 'CRM Deal', source: 'col', key: 'crm_deal_id', kind: 'text', max: 50 },
				{ label: 'Signs', source: 'ds', key: 'sign_ids', kind: 'signs' },
				{ label: 'Sign Group', source: 'col', key: 'sign_group_id', kind: 'signgroup' },
				{ label: 'Attachments', source: 'ro', key: 'attachments' },
			],
		},
		{
			title: 'CCV',
			spec: 'CCV',
			fields: [
				{ label: 'Width', source: 'spec', key: 'width_mm', kind: 'number' },
				{ label: 'Height', source: 'spec', key: 'height_mm', kind: 'number' },
				{ label: 'Artwork %', source: 'spec', key: 'artwork_pct', kind: 'text', max: 200 },
				{ label: 'Qty', source: 'spec', key: 'quantity', kind: 'number' },
				{ label: 'Reverse Cut?', source: 'spec', key: 'reverse_cut', kind: 'yesno' },
				{ label: 'Reverse Weed?', source: 'spec', key: 'reverse_weed', kind: 'yesno' },
				{ label: 'Vinyl Brand #1', source: 'spec', key: 'vinyl_brand_1', kind: 'text', max: 200 },
				{ label: 'Vinyl Brand #2', source: 'spec', key: 'vinyl_brand_2', kind: 'text', max: 200 },
				{ label: 'Vinyl Brand #3', source: 'spec', key: 'vinyl_brand_3', kind: 'text', max: 200 },
				{ label: 'Vinyl Colour/Code #1', source: 'spec', key: 'colour_code_1', kind: 'text', max: 200 },
				{ label: 'Vinyl Colour/Code #2', source: 'spec', key: 'colour_code_2', kind: 'text', max: 200 },
				{ label: 'Vinyl Colour/Code #3', source: 'spec', key: 'colour_code_3', kind: 'text', max: 200 },
			],
		},
		{
			title: 'CNC',
			spec: 'CNC',
			fields: [
				{ label: 'Width', source: 'spec', key: 'width_mm', kind: 'number' },
				{ label: 'Height', source: 'spec', key: 'height_mm', kind: 'number' },
				{ label: 'Artwork %', source: 'spec', key: 'artwork_pct', kind: 'text', max: 200 },
				{ label: 'Qty', source: 'spec', key: 'quantity', kind: 'number' },
				{ label: 'Material', source: 'spec', key: 'material', kind: 'text', max: 200 },
				{ label: 'Material Thickness', source: 'spec', key: 'thickness_mm', kind: 'number' },
				{ label: 'Intracut Part - Female', source: 'spec', key: 'intracut_female', kind: 'yesno' },
				{ label: 'Intracut Part - Male', source: 'spec', key: 'intracut_male', kind: 'yesno' },
			],
		},
		{
			title: 'Channel Letter Bender',
			spec: 'CLB',
			fields: [
				{ label: 'Width', source: 'spec', key: 'width_mm', kind: 'number' },
				{ label: 'Height', source: 'spec', key: 'height_mm', kind: 'number' },
				{ label: 'Artwork %', source: 'spec', key: 'artwork_pct', kind: 'text', max: 200 },
				{ label: 'CLB Return Material', source: 'spec', key: 'return_material', kind: 'text', max: 200 },
				{ label: 'Return Height', source: 'spec', key: 'return_height', kind: 'text', max: 200 },
			],
		},
		{
			title: 'Not Visible During edit?',
			fields: [
				{ label: 'Click to view the Deal', source: 'ro', key: 'deal_link' },
				{ label: 'View Report', source: 'ro', key: 'view_record' },
				{ label: 'Start Date Time', source: 'ro', key: 'start_at' },
				{ label: 'Finish Time', source: 'ds', key: 'finish_time', kind: 'time' },
				{ label: 'Finish Date Time', source: 'ro', key: 'finish_at' },
				{ label: 'Workdrive Link', source: 'col', key: 'workdrive_url', kind: 'url', max: 255 },
				{ label: 'Folder Location ID', source: 'col', key: 'workdrive_folder_id', kind: 'text', max: 100 },
				{ label: 'Completed', source: 'ro', key: 'completed_at' },
				{ label: 'Task Desc Updated', source: 'ds', key: 'task_desc_updated', kind: 'yesno' },
				{ label: 'Actual Hours - Single', source: 'ro', key: 'hours_by_rate', hint: RATE_HINT },
				{ label: 'Actual Hours - Time and Half', source: 'ro', key: 'hours_by_rate' },
				{ label: 'Actual Hours - Double', source: 'ro', key: 'hours_by_rate' },
				{ label: 'Total Labour Cost', source: 'ro', key: 'labour_cost' },
				{ label: 'Repeat?', source: 'ro', key: 'repeat_on', hint: 'Workshop tasks only.' },
				{ label: 'Every', source: 'ro', key: 'repeat_every' },
				{ label: 'Every', source: 'ro', key: 'repeat_unit' },
				{ label: 'Days', source: 'ro', key: 'repeat_days' },
			],
		},
		{
			title: 'Internal field',
			fields: [
				{ label: 'CRM Quote ID', source: 'col', key: 'quote_id', kind: 'text', max: 50 },
				{ label: 'Maintenance days', source: 'ds', key: 'maintenance_date', kind: 'date' },
				{ label: 'Redirect Page', source: 'ds', key: 'redirect_page', kind: 'text', max: 255 },
				{ label: 'View Record', source: 'ro', key: 'view_record' },
				{ label: 'Edit Record', source: 'ro', key: 'edit_record' },
				{ label: 'Job Name', source: 'ro', key: 'job' },
				{ label: 'Fab Manger Email', source: 'ro', key: 'fab_manager_email' },
				{ label: 'Quote Owner email', source: 'ds', key: 'quote_owner_email', kind: 'email', max: 255 },
				{ label: 'Equipment Register Edit Record', source: 'ro', key: 'equipment' },
				{ label: 'Disable the Team Leader and Member', source: 'ds', key: 'disable_team', kind: 'check' },
				{ label: 'Set Mandatory', source: 'ds', key: 'set_mandatory', kind: 'check' },
				{ label: 'Visibility Check', source: 'ds', key: 'visibility_check', kind: 'check' },
				{ label: 'Variance', source: 'ro', key: 'variance' },
				{ label: 'Team Leader Check', source: 'ds', key: 'team_leader_check', kind: 'yesno' },
				{ label: 'Management Review', source: 'ds', key: 'management_review', kind: 'select', options: MANAGEMENT },
				{ label: 'OHS Reported', source: 'ds', key: 'ohs_reported', kind: 'select', options: MANAGEMENT },
			],
		},
		{
			title: 'Not Needed?',
			fields: [
				{ label: 'Task Description OLD', source: 'ds', key: 'task_description_old', kind: 'textarea', max: 9000 },
				{ label: 'Actual Hours - Double - IA', source: 'ro', key: 'hours_by_rate' },
				{ label: 'Actual Hours - Single - IA', source: 'ro', key: 'hours_by_rate' },
				{ label: 'Actual Hours - Time and Half  - IA', source: 'ro', key: 'hours_by_rate' },
				{ label: 'Total Labour Cost - IA', source: 'ro', key: 'labour_cost_ia' },
				{ label: 'Production Date', source: 'ds', key: 'production_date', kind: 'date' },
				{ label: 'Manufacturing Job Checklist', source: 'ds', key: 'manufacturing_checklist', kind: 'select', options: ['Manufacturing Job'] },
				{ label: 'Created', source: 'ro', key: 'created' },
				{ label: 'Internal Job Notes', source: 'col', key: 'notes', kind: 'textarea', max: 9000 },
				{ label: 'Attachment Pdf Document', source: 'ro', key: 'attachments' },
				{ label: 'Attachment Main', source: 'ro', key: 'attachments' },
				{ label: 'Attachment Secondary', source: 'ro', key: 'attachments' },
				{ label: 'Required Finish', source: 'col', key: 'required_finish', kind: 'date' },
				{ label: 'Were there any OH&S issues in completing the job?', source: 'ds', key: 'ohs_issues', kind: 'yesno' },
				{ label: 'What was your job start time?', source: 'ds', key: 'job_start_at_1', kind: 'datetime' },
				{ label: 'Are there any issues for this job that you need to inform us of?', source: 'ds', key: 'issues_to_report', kind: 'textarea', max: 9000 },
				{ label: 'Do you have any other notes on this job?', source: 'ds', key: 'other_notes', kind: 'textarea', max: 9000 },
				{ label: 'What was your on site finish time?', source: 'ds', key: 'on_site_finish_at', kind: 'datetime' },
				{ label: 'Removed Material Destroy', source: 'ds', key: 'removed_material_destroy', kind: 'yesno' },
				{ label: 'Have you taken good photos of the completed job?', source: 'ro', key: 'attachments' },
				{ label: 'Do you have any other notes on this job?', source: 'ds', key: 'other_notes_1', kind: 'textarea', max: 9000 },
				{ label: 'What was your finish time?', source: 'ds', key: 'finish_at_answer', kind: 'datetime' },
				{ label: 'What was your job start time?', source: 'ds', key: 'job_start_at', kind: 'datetime' },
				{ label: 'Equipment Register SF', source: 'ro', key: 'equipment' },
			],
		},
	],

	// DS Install_Job.
	install: [
		{
			title: 'Section',
			fields: [
				{ label: 'Task Name', source: 'col', key: 'name', kind: 'text', required: true, max: 200 },
				{ label: 'Task Description', source: 'col', key: 'description', kind: 'textarea', max: 9000 },
				{ label: 'File Name', source: 'ds', key: 'file_name', kind: 'text', max: 255 },
				{ label: 'Location of files on VE Server', source: 'ds', key: 've_server_location', kind: 'text', max: 255 },
				{ label: 'Copy details from Parent Task', source: 'ds', key: 'copy_from_parent', kind: 'check' },
				{ label: 'Show Other Details', source: 'ds', key: 'show_other_details', kind: 'check' },
				{ label: 'Install Date', source: 'col', key: 'scheduled_date', kind: 'date' },
				{ label: 'VE Start Time', source: 'ds', key: 've_start_time', kind: 'text', max: 50 },
				{ label: 'On Site Start Time', source: 'ds', key: 'on_site_start_time', kind: 'text', max: 50 },
				{ label: 'Team Leader', source: 'ro', key: 'team_leader', hint: CREW_HINT },
				{ label: 'Team Member', source: 'ro', key: 'team_members' },
				{ label: 'Vehicle(s)', source: 'ds', key: 'vehicles', kind: 'many', options: VEHICLES },
				{ label: 'Project Manager', source: 'col', key: 'pm_id', kind: 'person' },
				{ label: 'Quoted Man Hours', source: 'col', key: 'quoted_hours', kind: 'number' },
				{ label: 'Expected Job Hours', source: 'col', key: 'proposed_hours', kind: 'number' },
				{ label: 'Equipment Off Hire Required?', source: 'ds', key: 'off_hire_required', kind: 'yesno' },
				{ label: 'Off Hire Number', source: 'ds', key: 'off_hire_number', kind: 'text', max: 100 },
				{ label: 'Install Type', source: 'col', key: 'kind', kind: 'select', options: TASK_KINDS.install, noBlank: true },
				{ label: 'Parent Install Task ID', source: 'ro', key: 'parent_task' },
			],
		},
		{
			title: 'Other Details',
			fields: [
				{ label: 'Description from Quote Group', source: 'col', key: 'group_description', kind: 'textarea', max: 9000 },
				{ label: 'CRM Quote ID', source: 'col', key: 'quote_id', kind: 'text', max: 50 },
				{ label: 'Signs', source: 'ds', key: 'sign_ids', kind: 'signs' },
				{ label: 'Sign Group', source: 'col', key: 'sign_group_id', kind: 'signgroup' },
				{ label: 'Jobs', source: 'ro', key: 'job' },
				{ label: 'Jobs Link', source: 'ro', key: 'job_link' },
				{ label: 'CRM Deal', source: 'col', key: 'crm_deal_id', kind: 'text', max: 50 },
				{ label: 'Stage', source: 'ro', key: 'stage', hint: STAGE_HINT },
				{ label: 'Sub Stages', source: 'ro', key: 'sub_stage' },
				{ label: 'Cost Type', source: 'col', key: 'cost_type', kind: 'select', options: ['Parent', 'Fab'] },
				{ label: 'SWMS Status', source: 'ro', key: 'swms_status' },
			],
		},
		{
			title: 'Location',
			fields: [
				{ label: 'Locations', source: 'col', key: 'site_id', kind: 'site' },
				{ label: 'Site Contact', source: 'ro', key: 'site_contact', hint: 'From the location record.' },
				{ label: 'Street', source: 'ro', key: 'site_street' },
				{ label: 'Suburb', source: 'ro', key: 'site_suburb' },
				{ label: 'State', source: 'ro', key: 'site_state' },
				{ label: 'PostCode', source: 'ro', key: 'site_postcode' },
			],
		},
		{
			title: 'Tools',
			fields: [
				{ label: 'General Tools', source: 'ds', key: 'general_tools', kind: 'many', options: GENERAL_TOOLS },
				{ label: 'Power Tools', source: 'ds', key: 'power_tools', kind: 'many', options: POWER_TOOLS },
				{ label: 'Ladders', source: 'ds', key: 'ladders', kind: 'many', options: LADDERS },
				{ label: 'Safety Tools', source: 'ds', key: 'safety_tools', kind: 'many', options: SAFETY_TOOLS },
				{ label: 'Digging Tools', source: 'ds', key: 'digging_tools', kind: 'many', options: DIGGING_TOOLS },
				{ label: 'Other Tools', source: 'ds', key: 'other_tools', kind: 'textarea', max: 9000 },
				{ label: 'Access Equipment and Plant', source: 'ds', key: 'access_equipment', kind: 'textarea', max: 9000 },
				{ label: 'Supplied Materials', source: 'ds', key: 'supplied_materials', kind: 'textarea', max: 9000 },
				{ label: 'For Testing', source: 'ds', key: 'for_testing', kind: 'textarea', max: 9000 },
				{ label: 'Attachments', source: 'ro', key: 'attachments' },
			],
		},
		{
			title: 'Not visible on Edit??',
			fields: [
				{ label: 'Task Description OLD', source: 'ds', key: 'task_description_old', kind: 'textarea', max: 9000 },
				{ label: 'View in Maps', source: 'ro', key: 'maps' },
				{ label: 'Edit SWMS Record', source: 'ro', key: 'swms_link' },
				{ label: 'Rich Text', source: 'ds', key: 'rich_text', kind: 'textarea', max: 9000 },
				{ label: 'Internal Job Notes', source: 'col', key: 'notes', kind: 'textarea', max: 9000 },
				{ label: 'Task Desc Updated', source: 'ds', key: 'task_desc_updated', kind: 'yesno' },
				{ label: 'SWMS PDF', source: 'ro', key: 'swms_link' },
				{ label: 'Completed', source: 'ro', key: 'completed_at' },
				{ label: 'Created', source: 'ro', key: 'created' },
				{ label: 'Workdrive Link', source: 'col', key: 'workdrive_url', kind: 'url', max: 255 },
				{ label: 'Folder Location ID', source: 'col', key: 'workdrive_folder_id', kind: 'text', max: 100 },
				{ label: 'Booked Hours - Single', source: 'ro', key: 'hours_by_rate', hint: RATE_HINT },
				{ label: 'Booked Hours - Time and Half', source: 'ro', key: 'hours_by_rate' },
				{ label: 'Booked Hours - Double', source: 'ro', key: 'hours_by_rate' },
				{ label: 'Total Labour Cost', source: 'ro', key: 'labour_cost' },
			],
		},
		{
			title: 'Internal Fields',
			fields: [
				{ label: 'Total Labour Cost - IA', source: 'ro', key: 'labour_cost_ia' },
				{ label: 'Booked Hours - Double - IA', source: 'ro', key: 'hours_by_rate' },
				{ label: 'Booked Hours - Time and Half - IA', source: 'ro', key: 'hours_by_rate' },
				{ label: 'Disable the Team Leader and Member', source: 'ds', key: 'disable_team', kind: 'check' },
				{ label: 'Edit Record', source: 'ro', key: 'edit_record' },
				{ label: 'View Record', source: 'ro', key: 'view_record' },
				{ label: 'Set Mandatory', source: 'ds', key: 'set_mandatory', kind: 'check' },
				{ label: 'Variance', source: 'ro', key: 'variance' },
				{ label: 'Visibility Check', source: 'ds', key: 'visibility_check', kind: 'check' },
				{ label: 'Quote owner email', source: 'ds', key: 'quote_owner_email', kind: 'email', max: 255 },
				{ label: 'Management Review', source: 'ds', key: 'management_review', kind: 'select', options: MANAGEMENT },
				{ label: 'WHS Reported', source: 'ds', key: 'whs_reported', kind: 'select', options: MANAGEMENT },
				{ label: 'Update Workers', source: 'ds', key: 'update_workers', kind: 'check' },
			],
		},
	],
};
