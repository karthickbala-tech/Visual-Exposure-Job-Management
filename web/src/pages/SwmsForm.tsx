import { useState } from 'react';
import { Link } from 'react-router-dom';
import { pdfUrl, useSwmsOptions } from '../api/more';
import { usePeople } from '../api/queries';
import type { SwmsContacts } from '../api/queries';
import type { SwmsView } from '../api/types';
import { Chip } from '../components/Chip';
import { Field, FormSection, ReadOnlyField } from '../components/FormKit';
import { fmtDateTime } from '../components/ui';
import { editDiff } from '../lib/editDiff';
import { DS_PPE, PCBU_FIELDS, SWMS_FLAGS } from '../lib/swmsForm';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const when = (at?: string) => (at ? fmtDateTime(at) : '-');
const mail = (x?: string) => (x ? <a href={'mailto:' + x}>{x}</a> : '-');
const tel = (x?: string) => (x ? <a href={'tel:' + x.replace(/\s/g, '')}>{x}</a> : '-');

/**
 * The Creator SWMS form, section by section in DS order (docs/DS_COMPARISON.md, section 19.5). Ticking high-risk work ticks the
 * PPE it needs; PPE already saved only ever grows. Signing stays on the panel's buttons.
 */
export function SwmsForm({ s, swmsId, taskId, contacts, busy, onSave, onCancel }: {
	s: SwmsView;
	swmsId: string;
	taskId: string | null;
	contacts?: SwmsContacts;
	busy: boolean;
	onSave: (body: Record<string, unknown>) => void;
	onCancel: () => void;
}) {
	const opts = useSwmsOptions();
	const people = usePeople(true);
	const startPcbu = () => Object.fromEntries(PCBU_FIELDS.map((f) => [f.key, s.pcbu[f.key] ?? (f.from ? s.pcbu[f.from] ?? '' : '')]));
	const [pcbu, setPcbu] = useState<Record<string, string>>(startPcbu);
	const [manager, setManager] = useState(s.workManagerId ?? '');
	const [address, setAddress] = useState(s.siteAddress);
	const [activity, setActivity] = useState(s.workActivity ?? '');
	const [hazards, setHazards] = useState<string[]>(s.hazards ?? []);
	const [ppe, setPpe] = useState<string[]>(s.ppe);
	const [steps, setSteps] = useState(s.tasks.map((t) => t.task).join('\n'));
	const [flags, setFlags] = useState<Record<string, unknown>>(s.ds ?? {});
	const [seen] = useState<Record<string, unknown>>(() => ({
		work_manager_id: s.workManagerId ?? null,
		site_address: s.siteAddress,
		work_activity: s.workActivity ?? '',
		hazards: s.hazards ?? [],
		ppe: s.ppe,
		swms_tasks: s.tasks,
	}));
	const locked = new Set(s.ppe); // PPE already saved only ever grows
	const toggleHazard = (key: string, on: boolean) => {
		setHazards(on ? [...hazards, key] : hazards.filter((h) => h !== key));
		if (on && opts.data) setPpe((cur) => [...new Set([...cur, ...(opts.data.ppeFor[key] ?? [])])]);
	};
	const missing = PCBU_FIELDS.find((f) => f.required && !pcbu[f.key]?.trim());
	const badMail = PCBU_FIELDS.find((f) => f.type === 'email' && pcbu[f.key]?.trim() && !EMAIL.test(pcbu[f.key].trim()));
	const problem = missing ? `${missing.key} is required.` : badMail ? `${badMail.key} must be an email address.` : '';

	if (opts.isPending) return <p role="status" className="muted">Loading the form…</p>;
	if (opts.isError) return <p role="alert">Could not load the SWMS form.</p>;
	const dsHazards = opts.data.hazards.filter((h) => !(h as { extra?: boolean }).extra);
	const extraHazards = opts.data.hazards.filter((h) => (h as { extra?: boolean }).extra);
	const extraPpe = opts.data.ppe.filter((p) => !DS_PPE.some((d) => d.item === p));
	const staff = (people.data?.items ?? []).filter((p) => p.is_active !== false);
	const tick = (label: string, checked: boolean, onChange: (on: boolean) => void, disabled = false) => (
		<label key={label} className="check"><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> {label}</label>
	);
	const pcbuInput = (key: string) => {
		const f = PCBU_FIELDS.find((x) => x.key === key)!;
		const id = 'sw-' + PCBU_FIELDS.indexOf(f);
		return (
			<Field key={key} label={key} required={f.required} htmlFor={id}>
				<input id={id} type={f.type ?? 'text'} maxLength={500} value={pcbu[key] ?? ''} onChange={(e) => setPcbu({ ...pcbu, [key]: e.target.value })} />
			</Field>
		);
	};

	return (
		<form
			className="swms-edit"
			onSubmit={(e) => {
				e.preventDefault();
				if (problem) return;
				const cleanPcbu = { ...s.pcbu, ...Object.fromEntries(Object.entries(pcbu).map(([k, x]) => [k, x.trim()])) };
				// Only what changed is sent, with the values first shown, so a save never overwrites someone else's change unseen.
				const changes = editDiff(seen, {
					work_manager_id: manager || null,
					site_address: address,
					work_activity: activity.trim(),
					hazards,
					ppe,
					swms_tasks: steps.split('\n').map((l) => l.trim()).filter(Boolean).map((task) => ({ task })),
				}) ?? {};
				const extra = Object.fromEntries(Object.entries(flags).filter(([k, x]) => x !== ((s.ds ?? {})[k] ?? (typeof x === 'boolean' ? false : ''))).map(([k, x]) => [k, x === '' || x === false ? null : x]));
				// The server keeps the PCBU record whole, so it is sent whole when any of its fields changed.
				const pcbuChanged = JSON.stringify(cleanPcbu) !== JSON.stringify({ ...s.pcbu, ...startPcbu() });
				const body: Record<string, unknown> = { ...changes, ...(pcbuChanged ? { pcbu: cleanPcbu } : {}), ...(Object.keys(extra).length ? { ds_extra: extra } : {}) };
				if (Object.keys(body).filter((k) => k !== 'expected').length) onSave(body);
				else onCancel();
			}}
		>
			<FormSection title="SWMS Prepared by">
				<Field label="Work Manager" htmlFor="sw-manager">
					<select id="sw-manager" value={manager} onChange={(e) => setManager(e.target.value)}>
						<option value="">{people.isPending ? 'Loading…' : 'The project manager of the job'}</option>
						{staff.map((p) => <option key={p.ROWID} value={p.ROWID}>{`${p.first_name} ${p.last_name ?? ''}`.trim()}</option>)}
					</select>
				</Field>
				<ReadOnlyField label="Date" value={when(s.signoff.pm?.at)} />
				<ReadOnlyField label="Contact email (Manager)" value={mail(contacts?.workManager?.email)} />
				<ReadOnlyField label="Signature" value={s.signoff.pm?.name ?? '-'} hint="Signed with the Sign as project manager button." />
				<ReadOnlyField label="Contact Phone (Manager)" value={tel(contacts?.workManager?.phone)} />
			</FormSection>

			<FormSection title="Works Supervisor (Team Leader)">
				<ReadOnlyField label="Person for ensuring compliance (Team Leader)" value={contacts?.teamLeader?.name || '-'} hint='The team leader of the task (Manage this task).' />
				<ReadOnlyField label="Team Leader Name" value={s.signoff.tl?.name ?? '-'} />
				<ReadOnlyField label="Team Leader Email" value={mail(contacts?.teamLeader?.email)} />
				<ReadOnlyField label="Date" value={when(s.signoff.tl?.at)} />
				<ReadOnlyField label="Team Leader Phone" value={tel(contacts?.teamLeader?.phone)} />
				<ReadOnlyField label="Signature (Team Leader Acceptance at Job Briefing)" value={s.signoff.tl?.name ?? '-'} />
			</FormSection>

			<FormSection title="Declaration">
				<ReadOnlyField label="Declaration" wide value={s.declarations.length ? s.declarations.map((d) => `${d.name ?? 'Unknown'} (${when(d.at)})`).join('; ') : 'None yet'} hint="Each crew member adds their own with Add my declaration." />
			</FormSection>

			<FormSection title="Job Details">
				{pcbuInput('Direct Employer (PCBU)')}
				{pcbuInput('Direct Employers Company Name')}
				{pcbuInput('Principal Contractor (If not Visual Exposure)')}
				<Field label="Address Line 1" htmlFor="sw-address" wide>
					<input id="sw-address" value={address} maxLength={2000} onChange={(e) => setAddress(e.target.value)} />
				</Field>
				<ReadOnlyField label="SWMS Status" value={<Chip status={s.status} />} />
				{pcbuInput('Contact email (PCBU)')}
				{pcbuInput('Contact email (Company)')}
				{pcbuInput('Contact Email (PC)')}
				<ReadOnlyField label="SWMS Number" value={s.number || '-'} />
				<ReadOnlyField label="SWMS Type" value="Install Task" />
				<ReadOnlyField label="Install Task Details" value={taskId ? <Link to={'/tasks/' + taskId}>Open the install task</Link> : '-'} />
				<ReadOnlyField label="Install Sub Task Details" value="-" hint="Subtasks share the parent task's SWMS." />
				<ReadOnlyField label="Fabrication Task Details" value="-" hint="Fabrication tasks have no SWMS in the app." />
				{pcbuInput('Contact Phone (PCBU)')}
				{pcbuInput('Contact Phone (Company)')}
				{pcbuInput('Contact Phone (PC)')}
				<ReadOnlyField label="Project Details" value={<Link to={'/jobs/' + s.jobId}>Open the job</Link>} />
				<Field label="Work Activity" htmlFor="sw-activity" wide>
					<textarea id="sw-activity" rows={3} value={activity} maxLength={9000} onChange={(e) => setActivity(e.target.value)} />
				</Field>
				<ReadOnlyField label="Auto Number" value={s.number || '-'} />
			</FormSection>

			<FormSection title="High Risk Contruction Work">
				<div className="check-grid" style={{ gridColumn: '1 / -1' }}>
					{dsHazards.map((h) => tick(h.label, hazards.includes(h.key), (on) => toggleHazard(h.key, on)))}
				</div>
				{extraHazards.length > 0 && (
					<div className="check-grid" style={{ gridColumn: '1 / -1' }}>
						<span className="form-field__hint" style={{ gridColumn: '1 / -1' }}>Not on the Creator form; kept for statements that ticked them.</span>
						{extraHazards.map((h) => tick(h.label, hazards.includes(h.key), (on) => toggleHazard(h.key, on)))}
					</div>
				)}
			</FormSection>

			<FormSection title="PPE Required">
				<div className="check-grid" style={{ gridColumn: '1 / -1' }}>
					{DS_PPE.map((p) => tick(p.label, ppe.includes(p.item), (on) => setPpe(on ? [...ppe, p.item] : ppe.filter((x) => x !== p.item)), locked.has(p.item)))}
					{extraPpe.map((p) => tick(p, ppe.includes(p), (on) => setPpe(on ? [...ppe, p] : ppe.filter((x) => x !== p)), locked.has(p)))}
				</div>
				<Field label="Job Tasks and Control Measures" htmlFor="sw-steps" wide hint="One work step per line.">
					<textarea id="sw-steps" rows={4} value={steps} onChange={(e) => setSteps(e.target.value)} />
				</Field>
			</FormSection>

			<FormSection title="Internal Development">
				<ReadOnlyField label="SWMS PDF" value={<a href={pdfUrl(`/swms/${swmsId}/pdf`)} target="_blank" rel="noreferrer">Open the PDF</a>} />
				<ReadOnlyField label="Edit Record" value={taskId ? <Link to={'/tasks/' + taskId}>On the task page</Link> : '-'} />
				<ReadOnlyField label="View Record" value={taskId ? <Link to={'/tasks/' + taskId}>On the task page</Link> : '-'} />
				<ReadOnlyField label="Signature1 Image" value={s.signoff.pm?.name ?? '-'} hint="The app keeps the typed signature." />
				<Field label="Redirection URL" htmlFor="sw-redirect">
					<select id="sw-redirect" value={String(flags.redirection_url ?? '')} onChange={(e) => setFlags({ ...flags, redirection_url: e.target.value })}>
						<option value="">Not set</option>
						<option>Install Task</option>
					</select>
				</Field>
				{SWMS_FLAGS.map((f) => tick(f.label, flags[f.key] === true, (on) => setFlags({ ...flags, [f.key]: on })))}
			</FormSection>

			{problem && <p role="alert">{problem}</p>}
			<div className="actions">
				<button className="btn" disabled={busy || !!problem}>Save SWMS</button>
				<button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
			</div>
		</form>
	);
}
