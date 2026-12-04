import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import { useMe, usePeople, useSignGroups, useSigns, useTask } from '../api/queries';
import { useUpdateTask } from '../api/more';
import { num } from '../api/types';
import type { TaskDetailResponse } from '../api/types';
import { Chip } from '../components/Chip';
import { Field, FormPage, FormSection, ReadOnlyField } from '../components/FormKit';
import { NoAccess } from '../components/Guard';
import { useToast } from '../components/toast';
import { fmtDate, fmtDateTime } from '../components/ui';
import { TASK_FORMS } from '../lib/taskForms';
import type { FormField, ReadOnlyKey } from '../lib/taskForms';

type Value = string | boolean | string[];
type TaskRow = TaskDetailResponse['task'] & Record<string, unknown>;
const DONE = ['Completed', 'Approved & Completed', 'Cancelled', 'Complete - Not Used'];
const idOf = (f: FormField) => `${f.source}:${f.key}`;
const d10 = (v: unknown) => (v ? String(v).slice(0, 10) : '');

/** The starting value of an editable field, from the task's columns or its DS-only fields. */
function initial(f: FormField, task: TaskRow): Value {
	if (f.source === 'ro') return '';
	const raw = f.source === 'ds' ? (task.ds ?? {})[f.key] : task[f.key];
	if (f.kind === 'check') return raw === true;
	if (f.kind === 'signs') return Array.isArray(raw) ? raw.map(String) : [];
	if (f.kind === 'date') return d10(raw);
	if (f.kind === 'number') return raw === null || raw === undefined || raw === '' ? '' : String(num(raw as string | number));
	return raw === null || raw === undefined ? '' : String(raw);
}

/** The Creator form of one task (Design Task, Fabrication Job, Install Job): every DS field in DS order, in the VE style. */
export function TaskForm() {
	const { id } = useParams();
	const q = useTask(id);
	const me = useMe();
	if (q.isPending || me.isPending) return <p role="status">Loading task…</p>;
	if (q.error instanceof ApiError && q.error.status === 404) return <h1 className="page-title">Task not found</h1>;
	if (q.isError) return <p role="alert">Could not load this task.</p>;
	// Managers only (task edit for all), as the server: crew may change only the notes, on the task page.
	if (!me.data?.permissions.assignPeople) return <NoAccess what="editing the task form" />;
	const sections = TASK_FORMS[q.data.task.task_type];
	if (!sections) return <p role="status">The {q.data.task.task_type} task form is not built yet. Use the task page.</p>;
	return <TaskFormBody key={q.data.task.ROWID} data={q.data} />;
}

function TaskFormBody({ data }: { data: TaskDetailResponse }) {
	const task = data.task as TaskRow;
	const sections = TASK_FORMS[task.task_type] ?? [];
	const fields = sections.flatMap((s) => s.fields);
	const people = usePeople(true);
	const signs = useSigns(task.job_id);
	const groups = useSignGroups(task.job_id);
	const save = useUpdateTask(task.ROWID);
	const navigate = useNavigate();
	const { notify } = useToast();
	const start = () => Object.fromEntries(fields.filter((f) => f.source !== 'ro').map((f) => [idOf(f), initial(f, task)]));
	const [v, setV] = useState<Record<string, Value>>(start);
	const [seen] = useState(start);
	const set = (k: string, value: Value) => setV((s) => ({ ...s, [k]: value }));
	const locked = DONE.includes(task.stage);

	const staff = (people.data?.items ?? []).filter((p) => p.is_active !== false);
	const leads = data.assignees.filter((a) => a.role === 'lead').map((a) => a.name ?? 'Unknown');
	const members = data.assignees.filter((a) => a.role !== 'lead').map((a) => a.name ?? 'Unknown');
	const hours = (x: unknown) => (x === null || x === undefined || x === '' ? '-' : `${num(x as string | number)} h`);
	const cost = (x: unknown) => (x === null || x === undefined || x === '' ? '-' : `$${num(x as string | number).toFixed(2)}`);
	const readOnly: Record<ReadOnlyKey, ReactNode> = {
		stage: <Chip status={task.stage} />,
		completed_at: task.completed_at ? fmtDateTime(String(task.completed_at)) : '-',
		booked_hours: hours(task.booked_hours),
		labour_cost: cost(task.labour_cost),
		attachments: <Link to={'/tasks/' + task.ROWID + '#files'}>Photos and files on the task page</Link>,
		job: <Link to={'/jobs/' + task.job_id}>Open the job</Link>,
		job_link: <Link to={'/jobs/' + task.job_id}>{'/jobs/' + task.job_id}</Link>,
		created: task.CREATEDTIME ? fmtDate(String(task.CREATEDTIME)) : '-',
		team_leader: leads.join(', ') || '-',
		team_members: members.join(', ') || '-',
		assigned_to: data.assignees.map((a) => a.name ?? 'Unknown').join(', ') || '-',
		edit_record: <Link to={'/tasks/' + task.ROWID + '/edit'}>Edit the task</Link>,
		view_record: <Link to={'/tasks/' + task.ROWID}>Open the task</Link>,
		variance: task.variance === null || task.variance === undefined ? '-' : String(task.variance),
		quoted_hours_ia: hours(task.quoted_hours),
		booked_hours_ia: hours(task.booked_hours),
		labour_cost_ia: cost(task.labour_cost),
	};
	// Labour cost comes back only for finance roles; the field is left out for everyone else, as on the job form.
	const shown = (f: FormField) => !(f.source === 'ro' && ['labour_cost', 'labour_cost_ia', 'variance'].includes(f.key) && task[f.key === 'variance' ? 'variance' : 'labour_cost'] === undefined);

	const nameMissing = !String(v['col:name'] ?? '').trim();
	const quoted = String(v['col:quoted_hours'] ?? '');
	const quotedBad = quoted !== '' && !(Number(quoted) >= 0 && Number(quoted) <= 10000);
	const problem = locked ? `A task that is ${task.stage} cannot be edited. Reopen it first.` : nameMissing ? 'Task Name is required.' : quotedBad ? 'Quoted Hours must be a number from 0 to 10000.' : '';

	const submit = () => {
		const body: Record<string, unknown> = {};
		const extra: Record<string, unknown> = {};
		const expected: Record<string, unknown> = {};
		for (const f of fields) {
			if (f.source === 'ro') continue;
			const k = idOf(f);
			if (JSON.stringify(v[k]) === JSON.stringify(seen[k])) continue;
			let out: unknown = v[k];
			if (f.kind === 'number') out = v[k] === '' ? 0 : Number(v[k]);
			else if (f.kind === 'date') out = v[k] === '' ? null : v[k];
			else if (f.kind === 'person' || f.kind === 'select' || f.kind === 'signgroup' || f.kind === 'yesno') out = v[k] === '' ? null : v[k];
			else if (typeof out === 'string') out = out.trim();
			if (f.source === 'ds') extra[f.key] = out;
			else {
				body[f.key] = out;
				expected[f.key] = task[f.key] ?? null;
			}
		}
		if (Object.keys(extra).length) body.ds_extra = extra;
		if (!Object.keys(body).length) return navigate('/tasks/' + task.ROWID);
		if (Object.keys(expected).length) body.expected = expected;
		save.mutate(body, {
			onSuccess: () => { notify('Task saved'); navigate('/tasks/' + task.ROWID); },
			onError: (e) => notify(e instanceof Error ? e.message : 'Could not save the task', 'error'),
		});
	};

	const input = (f: Exclude<FormField, { source: 'ro' }>) => {
		const k = idOf(f);
		const id = 'tf-' + f.key;
		const val = v[k];
		const dis = locked;
		switch (f.kind) {
			case 'textarea':
				return <textarea id={id} rows={4} maxLength={f.max} disabled={dis} value={String(val)} onChange={(e) => set(k, e.target.value)} />;
			case 'date':
				return <input id={id} type="date" disabled={dis} value={String(val)} onChange={(e) => set(k, e.target.value)} />;
			case 'number':
				return <input id={id} type="number" min={0} step="0.25" inputMode="decimal" disabled={dis} value={String(val)} onChange={(e) => set(k, e.target.value)} />;
			case 'url':
				return <input id={id} type="url" maxLength={f.max} disabled={dis} value={String(val)} onChange={(e) => set(k, e.target.value)} />;
			case 'select':
			case 'yesno':
				return (
					<select id={id} disabled={dis} value={String(val)} onChange={(e) => set(k, e.target.value)}>
						{!(f.noBlank && val) && <option value="">Not set</option>}
						{(f.kind === 'yesno' ? ['Yes', 'No'] : f.options ?? []).map((o) => <option key={o}>{o}</option>)}
					</select>
				);
			case 'person':
				return (
					<select id={id} disabled={dis} value={String(val)} onChange={(e) => set(k, e.target.value)}>
						<option value="">Not set</option>
						{staff.map((p) => <option key={p.ROWID} value={p.ROWID}>{`${p.first_name} ${p.last_name ?? ''}`.trim()}</option>)}
					</select>
				);
			case 'signgroup':
				return (
					<select id={id} disabled={dis} value={String(val)} onChange={(e) => set(k, e.target.value)}>
						<option value="">{groups.isPending ? 'Loading…' : 'Not set'}</option>
						{(groups.data?.items ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
					</select>
				);
			case 'signs': {
				const chosen = Array.isArray(val) ? val : [];
				const list = signs.data?.items ?? [];
				return (
					<div id={id} role="group" aria-label={f.label} className="check-list">
						{signs.isPending && <span className="muted">Loading…</span>}
						{!signs.isPending && list.length === 0 && <span className="muted">This job has no signs.</span>}
						{list.map((s) => (
							<label key={s.id} className="check">
								<input type="checkbox" disabled={dis} checked={chosen.includes(s.id)} onChange={(e) => set(k, e.target.checked ? [...chosen, s.id] : chosen.filter((x) => x !== s.id))} /> {s.name}
							</label>
						))}
					</div>
				);
			}
			default:
				return <input id={id} maxLength={f.max} disabled={dis} value={String(val)} onChange={(e) => set(k, e.target.value)} />;
		}
	};

	return (
		<FormPage
			eyebrow={task.job_id ? 'Task form' : undefined}
			title={({ design: 'Design Task', fabrication: 'Fabrication Job', install: 'Install Job' } as Record<string, string>)[task.task_type] ?? 'Task'}
			subtitle={`${task.name}. Fields marked * are required. Greyed fields are worked out by the app.`}
			backTo={'/tasks/' + task.ROWID}
			backLabel="Back to the task"
			submitLabel="Update"
			onSubmit={submit}
			onReset={() => setV(seen)}
			busy={save.isPending}
			canSubmit={!problem}
			error={problem || null}
		>
			{sections.map((s) => (
				<FormSection key={s.title} title={s.title}>
					{s.fields.filter(shown).map((f, i) =>
						f.source === 'ro' ? (
							<ReadOnlyField key={f.label + i} label={f.label} value={readOnly[f.key]} hint={f.hint} />
						) : f.kind === 'check' ? (
							<label key={f.key} className="check"><input type="checkbox" disabled={locked} checked={v[idOf(f)] === true} onChange={(e) => set(idOf(f), e.target.checked)} /> {f.label}</label>
						) : (
							<Field key={f.key} label={f.label} required={f.required} hint={f.hint} htmlFor={f.kind === 'signs' ? undefined : 'tf-' + f.key} wide={f.kind === 'textarea' || f.kind === 'signs'}>
								{input(f)}
							</Field>
						),
					)}
				</FormSection>
			))}
		</FormPage>
	);
}
