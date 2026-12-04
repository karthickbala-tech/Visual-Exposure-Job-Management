import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import { useIssue, useMe, usePeople, useSites, useUpdateIssue } from '../api/queries';
import type { IssuePatch } from '../api/queries';
import type { Issue } from '../api/types';
import { Field, FormPage, FormSection, ReadOnlyField } from '../components/FormKit';
import { NoAccess } from '../components/Guard';
import { useToast } from '../components/toast';
import { fmtDate } from '../components/ui';
import { DEPARTMENTS } from '../lib/departments';
import { FilesPanel } from './FilesPanel';
import { IssueHistory } from './Issues';

const PRIORITIES = ['High', 'Medium', 'Low'];
const DIRECTIONS = ['Inbound', 'Outbound', 'Middle Panel'];
const INSTALL_REVIEW = ['Management Review', 'WHS Reported'];
const FAB_REVIEW = ['Management Review', 'OH&S Reported'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Row = Issue & { ds?: Record<string, unknown> };
/** The form's values: the columns, then the DS-only fields of the Hidden section (kept in issue.ds_extra). */
interface Values {
	subject: string; description: string; billboard_site: string; issue_status: string; assigned_to_id: string; department: string; issue_priority: string;
	site_id: string; billboard_face: string; next_step: string; owner_id: string; due_date: string; work_completed: string; review_needed: string;
	report_date: string; edit_in_management: boolean; update_details: string; manager_email: string; inform_also_1: string; inform_also_2: string;
}
const COLUMNS = ['subject', 'description', 'billboard_site', 'issue_status', 'assigned_to_id', 'department', 'issue_priority', 'site_id', 'billboard_face', 'next_step', 'owner_id', 'due_date', 'work_completed', 'review_needed'] as const;
const EXTRA = ['report_date', 'edit_in_management', 'update_details', 'manager_email', 'inform_also_1', 'inform_also_2'] as const;
/** Fields only a manager may change, as the server (lib/services/issues.js MANAGER_FIELDS). */
const MANAGER_ONLY = new Set<string>(['issue_status', 'assigned_to_id', 'owner_id', ...EXTRA]);
const NULLABLE = new Set<string>(['assigned_to_id', 'owner_id', 'due_date', 'site_id']);

function valuesOf(i: Row): Values {
	const ds = i.ds ?? {};
	const s = (x: unknown) => (x === null || x === undefined ? '' : String(x));
	return {
		subject: s(i.subject), description: s(i.description), billboard_site: s(i.billboard_site), issue_status: s(i.issue_status), assigned_to_id: s(i.assigned_to_id),
		department: s(i.department) || 'Management', issue_priority: s(i.issue_priority) || 'Medium', site_id: s(i.site_id), billboard_face: s(i.billboard_face),
		next_step: s(i.next_step), owner_id: s(i.owner_id), due_date: s(i.due_date).slice(0, 10), work_completed: s(i.work_completed), review_needed: s(i.review_needed),
		report_date: s(ds.report_date) || s(i.CREATEDTIME).slice(0, 10), edit_in_management: ds.edit_in_management === true, update_details: s(ds.update_details),
		manager_email: s(ds.manager_email), inform_also_1: s(ds.inform_also_1), inform_also_2: s(ds.inform_also_2),
	};
}

/** The Creator Issues form, section by section in DS order (Issue Report, Images, Management, Hidden). */
export function IssueForm() {
	const { id } = useParams();
	const q = useIssue(id);
	const me = useMe();
	if (q.isPending || me.isPending) return <p role="status">Loading issue…</p>;
	if (q.error instanceof ApiError && q.error.status === 404) return <h1 className="page-title">Issue not found</h1>;
	if (q.isError) return <p role="alert">Could not load this issue.</p>;
	const isManager = !!me.data?.permissions.manageIssues;
	const myId = me.data?.person ? String(me.data.person.ROWID) : '';
	// Creator "My Reported Issues": the reporter edits their own issue; status, assignee, person responsible and the hidden fields stay with managers.
	const own = !!me.data?.permissions.editOwnIssues && !!myId && q.data.issue.reported_by_id === myId;
	if (!isManager && !own) return <NoAccess what="editing this issue" />;
	return <IssueFormBody key={q.data.issue.ROWID} issue={q.data.issue} allowed={[q.data.issue.issue_status, ...q.data.nextStatuses]} isManager={isManager} />;
}

function IssueFormBody({ issue, allowed, isManager }: { issue: Row; allowed: string[]; isManager: boolean }) {
	const people = usePeople(true);
	const sites = useSites();
	const save = useUpdateIssue();
	const navigate = useNavigate();
	const { notify } = useToast();
	const [seen] = useState(() => valuesOf(issue));
	const [v, setV] = useState<Values>(seen);
	const set = <K extends keyof Values>(k: K, value: Values[K]) => setV((s) => ({ ...s, [k]: value }));
	const can = (k: string) => isManager || !MANAGER_ONLY.has(k);

	const staff = (people.data?.items ?? []).filter((p) => p.is_active !== false);
	const nameOf = (pid?: string | null) => {
		const p = (people.data?.items ?? []).find((x) => x.ROWID === pid);
		return p ? `${p.first_name} ${p.last_name ?? ''}`.trim() : pid ? 'Someone' : '-';
	};
	const reporter = (people.data?.items ?? []).find((x) => x.ROWID === issue.reported_by_id);
	const civic = v.department === 'Civic Billboards';
	const closing = v.issue_status === 'Completed';
	const statusChanged = v.issue_status !== seen.issue_status;
	const badEmail = (['manager_email', 'inform_also_1', 'inform_also_2'] as const).find((k) => v[k].trim() && !EMAIL.test(v[k].trim()));
	// The same rules as the server (lib/domain/issues.js updateProblems).
	const problem = !v.subject.trim()
		? 'Issue Subject is required.'
		: !v.description.trim()
			? 'Detailed Description is required.'
			: statusChanged && closing && !v.work_completed.trim()
				? 'Add the Completion Notes before completing the issue.'
				: statusChanged && !closing && (!v.next_step.trim() || !v.due_date)
					? 'A change of status needs the Next Steps/Notes and a Due Date.'
					: civic && (!v.billboard_site.trim() || !v.billboard_face)
						? 'Civic Billboards issues need the Location and the Direction.'
						: badEmail
							? 'Check the email addresses in the Hidden section.'
							: '';

	const submit = () => {
		const patch: Record<string, unknown> = {};
		const expected: Record<string, unknown> = {};
		for (const k of COLUMNS) {
			const now = typeof v[k] === 'string' ? (v[k] as string).trim() : v[k];
			if (now === (typeof seen[k] === 'string' ? (seen[k] as string).trim() : seen[k])) continue;
			patch[k] = NULLABLE.has(k) && now === '' ? null : now;
			expected[k] = (issue as unknown as Record<string, unknown>)[k] ?? null;
		}
		const extra: Record<string, unknown> = {};
		for (const k of EXTRA) {
			if (v[k] === seen[k]) continue;
			extra[k] = typeof v[k] === 'string' ? (v[k] as string).trim() || null : v[k];
		}
		if (Object.keys(extra).length) patch.ds_extra = extra;
		if (!Object.keys(patch).length) return navigate('/issues');
		if (Object.keys(expected).length) patch.expected = expected;
		save.mutate({ id: issue.ROWID, patch: patch as IssuePatch }, {
			onSuccess: () => {
				notify('Issue saved');
				navigate('/issues');
			},
			onError: (e) => notify(e instanceof Error ? e.message : 'Could not save the issue', 'error'),
		});
	};

	const text = (k: keyof Values, label: string, opts: { required?: boolean; max?: number; wide?: boolean; area?: boolean; type?: string } = {}) => (
		<Field label={label} required={opts.required} htmlFor={'is-' + k} wide={opts.wide || opts.area}>
			{opts.area ? (
				<textarea id={'is-' + k} rows={3} maxLength={opts.max ?? 9000} disabled={!can(k)} value={String(v[k])} onChange={(e) => set(k, e.target.value as never)} />
			) : (
				<input id={'is-' + k} type={opts.type ?? 'text'} maxLength={opts.max} disabled={!can(k)} value={String(v[k])} onChange={(e) => set(k, e.target.value as never)} />
			)}
		</Field>
	);
	const choose = (k: keyof Values, label: string, options: { value: string; name: string }[], opts: { required?: boolean; blank?: string } = {}) => (
		<Field label={label} required={opts.required} htmlFor={'is-' + k}>
			<select id={'is-' + k} disabled={!can(k)} value={String(v[k])} onChange={(e) => set(k, e.target.value as never)}>
				{opts.blank !== undefined && <option value="">{opts.blank}</option>}
				{options.map((o) => <option key={o.value} value={o.value}>{o.name}</option>)}
			</select>
		</Field>
	);
	const plain = (xs: readonly string[]) => xs.map((x) => ({ value: x, name: x }));
	const staffOptions = staff.map((p) => ({ value: p.ROWID, name: `${p.first_name} ${p.last_name ?? ''}`.trim() }));
	const taskLink: ReactNode = issue.task_id ? <Link to={'/tasks/' + issue.task_id}>Open the task</Link> : '-';

	return (
		<FormPage
			eyebrow="Safety and quality"
			title="Issues"
			subtitle={`${issue.subject}. Fields marked * are required.${isManager ? '' : ' Greyed fields are changed by a manager.'}`}
			backTo="/issues"
			backLabel="All issues"
			submitLabel="Update"
			onSubmit={submit}
			onReset={() => setV(seen)}
			busy={save.isPending}
			canSubmit={!problem}
			error={problem || null}
		>
			<FormSection title="Issue Report">
				<ReadOnlyField label="Reported By" value={nameOf(issue.reported_by_id)} />
				{text('report_date', 'Date', { type: 'date' })}
				{text('subject', 'Issue Subject', { required: true, max: 255, wide: true })}
				{text('description', 'Detailed Description', { required: true, area: true })}
				{text('billboard_site', 'Location', { required: civic, max: 150 })}
				{choose('issue_status', 'Status', plain(allowed))}
				<ReadOnlyField label="Date Completed" value={issue.completed_at ? fmtDate(issue.completed_at) : '-'} />
				{choose('assigned_to_id', 'Assigned to', staffOptions, { blank: 'Nobody' })}
				{choose('department', 'Department', plain(DEPARTMENTS), { required: true })}
				{choose('issue_priority', 'Priority', plain(PRIORITIES), { required: true })}
				{choose('site_id', 'Locations', (sites.data?.items ?? []).map((s) => ({ value: s.id, name: s.name })), { blank: sites.isPending ? 'Loading…' : 'Not set' })}
				{choose('billboard_face', 'Direction', plain(DIRECTIONS), { required: civic, blank: 'Not set' })}
			</FormSection>
			<FormSection title="Images">
				<div style={{ gridColumn: '1 / -1' }}>
					<FilesPanel entityType="issue" entityId={issue.ROWID} canUpload />
				</div>
			</FormSection>
			<FormSection title="Management">
				{text('next_step', 'Next Steps/Notes', { area: true, required: statusChanged && !closing })}
				{choose('owner_id', 'Person Responsible', staffOptions, { blank: 'Nobody' })}
				{text('due_date', 'Due Date', { type: 'date', required: statusChanged && !closing })}
				{text('work_completed', 'Completion Notes', { area: true, required: statusChanged && closing })}
			</FormSection>
			<FormSection title="Hidden">
				<ReadOnlyField label="Reported Email" value={reporter?.email ? <a href={'mailto:' + reporter.email}>{reporter.email}</a> : '-'} />
				<label className="check"><input type="checkbox" disabled={!can('edit_in_management')} checked={v.edit_in_management} onChange={(e) => set('edit_in_management', e.target.checked)} /> Edit in Management</label>
				<ReadOnlyField label="Deal URL" value={issue.crm_deal_id ? 'CRM deal ' + issue.crm_deal_id : '-'} hint="Create the deal from the issue panel." />
				<ReadOnlyField label="Deal ID" value={issue.crm_deal_id || '-'} />
				{text('update_details', 'Update Details', { area: true })}
				<ReadOnlyField label="Fabrication Task" value={v.department === 'Workshop' ? taskLink : '-'} />
				{text('manager_email', 'Manager Email', { type: 'email', max: 255 })}
				{text('inform_also_1', 'Inform Also 1', { type: 'email', max: 255 })}
				{text('inform_also_2', 'Inform Also 2', { type: 'email', max: 255 })}
				{v.department === 'Install' ? choose('review_needed', 'Install Review For', plain(INSTALL_REVIEW), { blank: 'Not needed' }) : <ReadOnlyField label="Install Review For" value="-" hint="Install issues only." />}
				{v.department === 'Workshop' ? choose('review_needed', 'Fabrication Review For', plain(FAB_REVIEW), { blank: 'Not needed' }) : <ReadOnlyField label="Fabrication Review For" value="-" hint="Workshop issues only." />}
				<ReadOnlyField label="Install Task" value={v.department === 'Install' ? taskLink : '-'} />
				<div style={{ gridColumn: '1 / -1' }}>
					<h3 className="toolbar__label">Issue Management History</h3>
					<IssueHistory id={issue.ROWID} />
				</div>
			</FormSection>
		</FormPage>
	);
}
