/**
 * The Creator DS task forms, section by section and field by field in DS order, with the DS labels (docs/DS_COMPARISON.md, section 19).
 * `col` fields are task columns; `ds` fields are the DS-only ones the server keeps in task.ds_extra (lib/domain/taskForms.js lists
 * the same keys: keep the two in step). `ro` fields are worked out by the app and shown read-only.
 */
import { TASK_KINDS } from './taskKinds';
import type { TaskType } from './taskKinds';

export type FieldKind = 'text' | 'textarea' | 'date' | 'number' | 'select' | 'person' | 'check' | 'yesno' | 'signs' | 'signgroup' | 'url';

/** Values the app works out, shown read-only. */
export type ReadOnlyKey =
	| 'stage' | 'completed_at' | 'booked_hours' | 'labour_cost' | 'attachments' | 'job' | 'job_link' | 'created'
	| 'team_leader' | 'team_members' | 'assigned_to' | 'edit_record' | 'view_record' | 'variance' | 'quoted_hours_ia' | 'booked_hours_ia' | 'labour_cost_ia';

export type FormField =
	| { label: string; source: 'col' | 'ds'; key: string; kind: FieldKind; options?: string[]; noBlank?: boolean; required?: boolean; max?: number; hint?: string }
	| { label: string; source: 'ro'; key: ReadOnlyKey; hint?: string };

export interface FormSectionDef { title: string; fields: FormField[] }

const COST_TYPES = ['Fab', 'Parent'];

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
				{ label: 'Stage', source: 'ro', key: 'stage', hint: 'Changed with the stage buttons on the task page.' },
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
				{ label: 'Team Leader', source: 'ro', key: 'team_leader', hint: 'Set in "Manage this task".' },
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
};
