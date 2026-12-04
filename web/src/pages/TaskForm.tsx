import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import { useMe, usePeople, useSignGroups, useSigns, useSites, useTask } from '../api/queries';
import { useUpdateTask } from '../api/more';
import { num } from '../api/types';
import type { TaskDetailResponse } from '../api/types';
import { Chip } from '../components/Chip';
import { Field, FormPage, FormSection, ReadOnlyField } from '../components/FormKit';
import { NoAccess } from '../components/Guard';
import { useToast } from '../components/toast';
import { fmtDate, fmtDateTime } from '../components/ui';
import { TASK_FORMS, specMatches } from '../lib/taskForms';
import type { FormField, ReadOnlyKey } from '../lib/taskForms';

type Value = string | boolean | string[];
type TaskRow = TaskDetailResponse['task'] & Record<string, unknown>;
type EditField = Exclude<FormField, { source: 'ro' }>;
const DONE = ['Completed', 'Approved & Completed', 'Cancelled', 'Complete - Not Used'];
const TITLES: Record<string, string> = { design: 'Design Task', fabrication: 'Fabrication Job', install: 'Install Job' };
const UNIT_DAYS: Record<string, number> = { days: 1, weeks: 7, months: 30 };
const idOf = (f: EditField) => `${f.source}:${f.key}`;
const blank = (x: unknown) => x === null || x === undefined || x === '';

function parseJson(text: unknown): Record<string, unknown> {
	try {
		const v = typeof text === 'string' && text ? JSON.parse(text) : text;
		return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
	} catch {
		return {};
	}
}

/** The starting value of an editable field, from the task's columns, its DS-only fields or its fabrication spec. */
function initial(f: EditField, task: TaskRow, spec: Record<string, unknown>): Value {
	const raw = f.source === 'ds' ? (task.ds ?? {})[f.key] : f.source === 'spec' ? spec[f.key] : task[f.key];
	if (f.kind === 'check') return raw === true;
	if (f.kind === 'signs' || f.kind === 'many') return Array.isArray(raw) ? raw.map(String) : [];
	if (f.kind === 'date') return blank(raw) ? '' : String(raw).slice(0, 10);
	if (f.kind === 'datetime') return blank(raw) ? '' : String(raw).slice(0, 16);
	if (f.kind === 'number') return blank(raw) ? '' : String(num(raw as string | number));
	return blank(raw) ? '' : String(raw);
}

/** The value to send for a changed field: an empty choice, date or spec number clears the field. */
function outValue(f: EditField, val: Value): unknown {
	if (f.kind === 'number') return val === '' ? (f.source === 'col' ? 0 : null) : Number(val);
	if (typeof val === 'string') {
		const t = val.trim();
		return t === '' && f.kind !== 'text' && f.kind !== 'textarea' && f.kind !== 'url' ? null : t;
	}
	return val;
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
	if (!TASK_FORMS[q.data.task.task_type]) return <p role="status">There is no form for this task type. Use the task page.</p>;
	return <TaskFormBody key={q.data.task.ROWID} data={q.data} />;
}

function TaskFormBody({ data }: { data: TaskDetailResponse }) {
	const task = data.task as TaskRow;
	const sections = TASK_FORMS[task.task_type] ?? [];
	const editable = sections.flatMap((s) => s.fields).filter((f): f is EditField => f.source !== 'ro');
	const spec = parseJson(task.spec);
	const people = usePeople(true);
	const signs = useSigns(task.job_id);
	const groups = useSignGroups(task.job_id);
	const sites = useSites(task.task_type === 'install');
	const save = useUpdateTask(task.ROWID);
	const navigate = useNavigate();
	const { notify } = useToast();
	const start = () => Object.fromEntries(editable.map((f) => [idOf(f), initial(f, task, spec)]));
	const [v, setV] = useState<Record<string, Value>>(start);
	const [seen] = useState(start);
	const set = (k: string, value: Value) => setV((s) => ({ ...s, [k]: value }));
	const locked = DONE.includes(task.stage);
	const kindNow = String(v['col:kind'] ?? task.kind ?? '');
	const visible = sections.filter((s) => task.task_type !== 'fabrication' || specMatches(s.spec, kindNow));

	const staff = (people.data?.items ?? []).filter((p) => p.is_active !== false);
	const site = (sites.data?.items ?? []).find((s) => s.id === v['col:site_id']);
	const leads = data.assignees.filter((a) => a.role === 'lead').map((a) => a.name ?? 'Unknown');
	const members = data.assignees.filter((a) => a.role !== 'lead').map((a) => a.name ?? 'Unknown');
	const hours = (x: unknown) => (blank(x) ? '-' : `${num(x as string | number)} h`);
	const cost = (x: unknown) => (blank(x) ? '-' : `$${num(x as string | number).toFixed(2)}`);
	const text = (x: unknown) => (blank(x) ? '-' : String(x));
	const repeat = parseJson(task.repeat_rule);
	const every = Number(repeat.every) || 0;
	const unit = String(repeat.unit ?? '');
	const fabManager = staff.find((p) => p.ROWID === task.fab_manager_id);
	const readOnly: Record<ReadOnlyKey, ReactNode> = {
		stage: <Chip status={task.stage} />,
		sub_stage: text(task.sub_stage),
		swms_status: text(task.swms_status),
		completed_at: task.completed_at ? fmtDateTime(String(task.completed_at)) : '-',
		booked_hours: hours(task.booked_hours),
		labour_cost: cost(task.labour_cost),
		attachments: <Link to={'/tasks/' + task.ROWID}>Photos and files on the task page</Link>,
		job: <Link to={'/jobs/' + task.job_id}>Open the job</Link>,
		job_link: <Link to={'/jobs/' + task.job_id}>{'/jobs/' + task.job_id}</Link>,
		created: task.CREATEDTIME ? fmtDate(String(task.CREATEDTIME)) : '-',
		team_leader: leads.join(', ') || '-',
		team_members: members.join(', ') || '-',
		assigned_to: data.assignees.map((a) => a.name ?? 'Unknown').join(', ') || '-',
		edit_record: <Link to={'/tasks/' + task.ROWID + '/edit'}>Edit the task</Link>,
		view_record: <Link to={'/tasks/' + task.ROWID}>Open the task</Link>,
		variance: text(task.variance),
		quoted_hours_ia: hours(task.quoted_hours),
		booked_hours_ia: hours(task.booked_hours),
		labour_cost_ia: cost(task.labour_cost),
		parent_or_sub: text(task.parent_or_sub),
		parent_task: task.parent_id ? <Link to={'/tasks/' + task.parent_id}>Open the parent task</Link> : '-',
		start_at: task.start_at ? fmtDateTime(String(task.start_at)) : '-',
		finish_at: task.finish_at ? fmtDateTime(String(task.finish_at)) : '-',
		repeat_on: every ? 'Yes' : 'No',
		repeat_every: every ? String(every) : '-',
		repeat_unit: unit ? unit[0].toUpperCase() + unit.slice(1) : '-',
		repeat_days: every && UNIT_DAYS[unit] ? String(every * UNIT_DAYS[unit]) : '-',
		hours_by_rate: <Link to="/hours">Hours page</Link>,
		deal_link: text(task.crm_deal_id),
		fab_manager_email: fabManager?.email ? <a href={'mailto:' + fabManager.email}>{fabManager.email}</a> : '-',
		equipment: <Link to="/equipment">Equipment register</Link>,
		site_contact: text(site?.contactName),
		site_street: text(site?.street),
		site_suburb: text(site?.suburb),
		site_state: text(site?.state),
		site_postcode: text(site?.postCode),
		maps: site?.address ? <a href={'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(site.address)} target="_blank" rel="noreferrer">Open in maps</a> : '-',
		swms_link: task.swms_id ? <Link to={'/tasks/' + task.ROWID}>SWMS on the task page</Link> : '-',
	};
	// Labour cost comes back only for finance roles; those fields are left out for everyone else, as on the job form.
	const shown = (f: FormField) => !(f.source === 'ro' && ['labour_cost', 'labour_cost_ia'].includes(f.key) && task.labour_cost === undefined);

	const nameMissing = !String(v['col:name'] ?? '').trim();
	const badNumber = editable.find((f) => f.kind === 'number' && v[idOf(f)] !== '' && !(Number(v[idOf(f)]) >= 0 && Number(v[idOf(f)]) <= 100000));
	const badEmail = editable.find((f) => f.kind === 'email' && v[idOf(f)] !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v[idOf(f)]).trim()));
	const problem = locked
		? `A task that is ${task.stage} cannot be edited. Reopen it first.`
		: nameMissing
			? 'Task Name is required.'
			: badNumber
				? `${badNumber.label} must be a number of 0 or more.`
				: badEmail
					? `${badEmail.label} must be an email address.`
					: '';

	const submit = () => {
		const body: Record<string, unknown> = {};
		const extra: Record<string, unknown> = {};
		const specOut: Record<string, unknown> = {};
		const expected: Record<string, unknown> = {};
		const kindChanged = v['col:kind'] !== seen['col:kind'];
		const inView = new Set(visible.flatMap((s) => s.fields).filter((f): f is EditField => f.source !== 'ro').map(idOf));
		for (const f of editable) {
			const k = idOf(f);
			if (!inView.has(k)) continue;
			const changed = JSON.stringify(v[k]) !== JSON.stringify(seen[k]);
			// A new Fab Type starts the spec again on the server, so every filled spec field of the new type is sent.
			if (!changed && !(f.source === 'spec' && kindChanged && v[k] !== '')) continue;
			const out = outValue(f, v[k]);
			if (f.source === 'ds') extra[f.key] = out;
			else if (f.source === 'spec') specOut[f.key] = out;
			else if (!(f.key in body)) {
				body[f.key] = out;
				expected[f.key] = task[f.key] ?? null;
			}
		}
		if (Object.keys(extra).length) body.ds_extra = extra;
		if (Object.keys(specOut).length) body.spec = specOut;
		if (!Object.keys(body).length) return navigate('/tasks/' + task.ROWID);
		if (Object.keys(expected).length) body.expected = expected;
		save.mutate(body, {
			onSuccess: () => {
				notify('Task saved');
				navigate('/tasks/' + task.ROWID);
			},
			onError: (e) => notify(e instanceof Error ? e.message : 'Could not save the task', 'error'),
		});
	};

	const checks = (f: EditField, k: string, list: { id: string; name: string }[], empty: string) => {
		const chosen = Array.isArray(v[k]) ? (v[k] as string[]) : [];
		return (
			<div id={'tf-' + f.key} role="group" aria-label={f.label} className="check-list">
				{list.length === 0 && <span className="muted">{empty}</span>}
				{list.map((o) => (
					<label key={o.id} className="check">
						<input type="checkbox" disabled={locked} checked={chosen.includes(o.id)} onChange={(e) => set(k, e.target.checked ? [...chosen, o.id] : chosen.filter((x) => x !== o.id))} /> {o.name}
					</label>
				))}
			</div>
		);
	};

	const input = (f: EditField) => {
		const k = idOf(f);
		const val = String(v[k] ?? '');
		const common = { id: 'tf-' + f.key, disabled: locked, value: val, onChange: (e: { target: { value: string } }) => set(k, e.target.value) };
		const choose = (opts: { value: string; name: string }[], loading = false) => (
			<select {...common}>
				{!(f.noBlank && val) && <option value="">{loading ? 'Loading…' : 'Not set'}</option>}
				{opts.map((o) => <option key={o.value} value={o.value}>{o.name}</option>)}
			</select>
		);
		switch (f.kind) {
			case 'textarea':
				return <textarea rows={4} maxLength={f.max} {...common} />;
			case 'date':
				return <input type="date" {...common} />;
			case 'datetime':
				return <input type="datetime-local" {...common} />;
			case 'time':
				return <input type="time" {...common} />;
			case 'email':
				return <input type="email" maxLength={f.max} {...common} />;
			case 'number':
				return <input type="number" min={0} step="any" inputMode="decimal" {...common} />;
			case 'url':
				return <input type="url" maxLength={f.max} {...common} />;
			case 'select':
				return choose((f.options ?? []).map((o) => ({ value: o, name: o })));
			case 'yesno':
				return choose(['Yes', 'No'].map((o) => ({ value: o, name: o })));
			case 'person':
				return choose(staff.map((p) => ({ value: p.ROWID, name: `${p.first_name} ${p.last_name ?? ''}`.trim() })), people.isPending);
			case 'site':
				return choose((sites.data?.items ?? []).map((s) => ({ value: s.id, name: s.name })), sites.isPending);
			case 'signgroup':
				return choose((groups.data?.items ?? []).map((g) => ({ value: g.id, name: g.name })), groups.isPending);
			case 'signs':
				return checks(f, k, signs.data?.items ?? [], signs.isPending ? 'Loading…' : 'This job has no signs.');
			case 'many':
				return checks(f, k, (f.options ?? []).map((o) => ({ id: o, name: o })), '');
			default:
				return <input maxLength={f.max} {...common} />;
		}
	};

	return (
		<FormPage
			eyebrow="Task form"
			title={TITLES[task.task_type] ?? 'Task'}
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
			{visible.map((s) => (
				<FormSection key={s.title} title={s.title}>
					{s.fields.filter(shown).map((f, i) =>
						f.source === 'ro' ? (
							<ReadOnlyField key={f.label + i} label={f.label} value={readOnly[f.key]} hint={f.hint} />
						) : f.kind === 'check' ? (
							<label key={f.label + i} className="check">
								<input type="checkbox" disabled={locked} checked={v[idOf(f)] === true} onChange={(e) => set(idOf(f), e.target.checked)} /> {f.label}
							</label>
						) : (
							<Field key={f.label + i} label={f.label} required={f.required} hint={f.hint} htmlFor={f.kind === 'signs' || f.kind === 'many' ? undefined : 'tf-' + f.key} wide={['textarea', 'signs', 'many'].includes(f.kind)}>
								{input(f)}
							</Field>
						),
					)}
				</FormSection>
			))}
		</FormPage>
	);
}
