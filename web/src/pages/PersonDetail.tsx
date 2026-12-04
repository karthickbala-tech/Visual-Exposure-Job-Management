import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Plus } from 'lucide-react';
import { usePortal, useRevealPortal, useSavePortal, useProfile, useSaveProfile, useUpdatePerson, usePerson, usePersonCompliance, useRatings } from '../api/more';
import type { PersonFull } from '../api/more';
import { useCompanies, useComplianceTypes, useCreateCompliance, useMe, useSites, useUpdateCompliance } from '../api/queries';
import type { ComplianceDs, ComplianceDsPatch } from '../api/types';
import { DS_ROLES, INDUCTION_NAMES, PREFIXES, ROLE_FLAGS, WORKER_TYPES } from '../lib/personForm';
import { ApiError } from '../api/client';
import { Chip } from '../components/Chip';
import { Dialog } from '../components/Dialog';
import { useToast } from '../components/toast';
import { Card, PageHeader, fmtDate } from '../components/ui';
import { addYears, validityYears } from '../lib/validity';
import { todayIso } from '../lib/dates';
import { roleLabel } from '../lib/roles';
import { NoAccess } from '../components/Guard';
import { ROUTE_ROLES } from '../navConfig';

const parseRoles = (v: unknown): string[] => {
	try {
		const list = typeof v === 'string' ? JSON.parse(v) : v;
		return Array.isArray(list) ? list.map(String) : [];
	} catch {
		return [];
	}
};
const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

/**
 * Edit one worker, in DS Employee_Database order (docs/DS_COMPARISON.md, section 19.8). The hourly rate and the Active tick
 * are for administrators, and roles (the Project Manager, Fabrication Manager and Fabrication 2IC ticks) are given by an
 * administrator elsewhere; the server checks all of that too. Personal details are on their own card, by role.
 */
function EditWorker({ p, isAdmin, onClose }: { p: PersonFull; isAdmin: boolean; onClose: () => void }) {
	const update = useUpdatePerson();
	const companies = useCompanies();
	const { notify } = useToast();
	const ds = p.ds ?? {};
	const roles = parseRoles(p.roles);
	const [f, setF] = useState({
		prefix: ds.prefix ?? '',
		first_name: p.first_name,
		last_name: p.last_name ?? '',
		company_id: p.company_id ? String(p.company_id) : '',
		person_kind: p.person_kind ?? 'staff',
		job_title: p.job_title ?? '',
		worker_type: ds.worker_type ?? '',
		phone: p.phone ?? '',
		email: p.email ?? '',
		trades_person: ds.trades_person === true,
		hourly_rate: p.hourly_rate !== undefined && p.hourly_rate !== null ? String(p.hourly_rate) : '',
		is_active: p.is_active !== false,
		role: ds.role ?? '',
		zoho_crm_user_id: ds.zoho_crm_user_id ?? '',
		check_the_edit: ds.check_the_edit === true,
		worked_app_id: ds.worked_app_id ?? '',
		mdm_enabled: p.mdm_enabled === true,
		do_not_contact: p.do_not_contact === true,
	});
	const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
	const emailBad = !!f.email && !EMAIL.test(f.email);
	const rate = f.hourly_rate === '' ? undefined : Number(f.hourly_rate);
	const rateBad = rate !== undefined && (!Number.isFinite(rate) || rate < 0);
	const appIdBad = !!f.worked_app_id && !/^\d+$/.test(f.worked_app_id.trim());
	// Required as in Creator: name, Employer, Worker Type, VE Email Address, and (for an administrator) Hourly Rate.
	const missing = !f.first_name.trim() || !f.company_id || !f.worker_type || !f.email.trim() || (isAdmin && rate === undefined);
	return (
		<form
			className="inline-form"
			onSubmit={(e) => {
				e.preventDefault();
				update.mutate(
					{
						id: p.ROWID,
						first_name: f.first_name.trim(),
						last_name: f.last_name.trim(),
						company_id: f.company_id || undefined,
						person_kind: f.person_kind,
						job_title: f.job_title.trim(),
						phone: f.phone.trim(),
						...(f.email.trim() ? { email: f.email.trim() } : {}),
						do_not_contact: f.do_not_contact,
						mdm_enabled: f.mdm_enabled,
						ds_extra: {
							prefix: f.prefix || null,
							worker_type: f.worker_type || null,
							trades_person: f.trades_person,
							role: f.role || null,
							zoho_crm_user_id: f.zoho_crm_user_id.trim() || null,
							check_the_edit: f.check_the_edit,
							worked_app_id: f.worked_app_id.trim() || null,
						},
						...(isAdmin ? { hourly_rate: rate, is_active: f.is_active } : {}),
					},
					{ onSuccess: () => { notify('Worker saved'); onClose(); }, onError: (er) => notify(errText(er), 'error') },
				);
			}}
		>
			{isAdmin && <label className="check" style={{ flexBasis: '100%' }}><input type="checkbox" checked={f.is_active} onChange={(e) => set('is_active', e.target.checked)} /> Active (untick when the worker leaves; records are kept)</label>}
			<label style={{ flex: '0 1 110px' }}>
				<span className="toolbar__label">Prefix</span>
				<select value={f.prefix} onChange={(e) => set('prefix', e.target.value)}><option value="">None</option>{PREFIXES.map((o) => <option key={o}>{o}</option>)}</select>
			</label>
			<label><span className="toolbar__label">First Name *</span><input value={f.first_name} required maxLength={100} onChange={(e) => set('first_name', e.target.value)} /></label>
			<label><span className="toolbar__label">Last Name</span><input value={f.last_name} maxLength={100} onChange={(e) => set('last_name', e.target.value)} /></label>
			<label>
				<span className="toolbar__label">Employer *</span>
				<select value={f.company_id} required onChange={(e) => set('company_id', e.target.value)}>
					<option value="">Choose…</option>
					{(companies.data?.items ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
				</select>
			</label>
			<label style={{ flex: '0 1 190px' }}>
				<span className="toolbar__label">Staff or subcontractor</span>
				<select value={f.person_kind} onChange={(e) => set('person_kind', e.target.value)}><option value="staff">Visual Exposure staff</option><option value="subcontractor">Subcontractor</option></select>
			</label>
			<label><span className="toolbar__label">Job title</span><input value={f.job_title} maxLength={100} onChange={(e) => set('job_title', e.target.value)} /></label>
			<label>
				<span className="toolbar__label">Worker Type *</span>
				<select value={f.worker_type} required onChange={(e) => set('worker_type', e.target.value)}><option value="">Choose…</option>{WORKER_TYPES.map((o) => <option key={o}>{o}</option>)}</select>
			</label>
			<label><span className="toolbar__label">Phone Number</span><input type="tel" value={f.phone} maxLength={30} onChange={(e) => set('phone', e.target.value)} /></label>
			<label><span className="toolbar__label">VE Email Address *</span><input type="email" value={f.email} required maxLength={100} spellCheck={false} aria-invalid={emailBad} onChange={(e) => set('email', e.target.value)} /></label>
			<fieldset style={{ flexBasis: '100%', border: 0, padding: 0, margin: 0, display: 'flex', flexWrap: 'wrap', gap: '4px 16px' }}>
				<legend className="toolbar__label">Manager flags (from the roles an administrator gives)</legend>
				{ROLE_FLAGS.map(([key, label]) => <label key={key} className="check"><input type="checkbox" checked={roles.includes(key)} disabled /> {label}</label>)}
				<label className="check"><input type="checkbox" checked={f.trades_person} onChange={(e) => set('trades_person', e.target.checked)} /> Trades Person</label>
			</fieldset>
			{isAdmin && <label style={{ flex: '0 1 140px' }}><span className="toolbar__label">Hourly Rate ($) *</span><input type="number" min={0} max={1000} step="0.01" value={f.hourly_rate} required aria-invalid={rateBad} onChange={(e) => set('hourly_rate', e.target.value)} /></label>}
			<p className="muted" style={{ flexBasis: '100%', margin: 0 }}>Photo: not kept for people in the app. Personal Address, Sex, Date of Birth, Personal Email, Start and Cessation Date, Skills and Emergency Contact are on the Personal details card.</p>
			<h3 className="toolbar__label" style={{ flexBasis: '100%', margin: '8px 0 0' }}>Internal</h3>
			<label>
				<span className="toolbar__label">Role</span>
				<select value={f.role} onChange={(e) => set('role', e.target.value)}><option value="">None</option>{DS_ROLES.map((o) => <option key={o}>{o}</option>)}</select>
			</label>
			<label><span className="toolbar__label">Zoho CRM User ID</span><input value={f.zoho_crm_user_id} maxLength={100} spellCheck={false} onChange={(e) => set('zoho_crm_user_id', e.target.value)} /></label>
			<label style={{ flex: '0 1 160px' }}><span className="toolbar__label">Worked_App_ID</span><input inputMode="numeric" value={f.worked_app_id} maxLength={30} aria-invalid={appIdBad} onChange={(e) => set('worked_app_id', e.target.value)} /></label>
			<label className="check" style={{ flex: '0 1 auto' }}><input type="checkbox" checked={f.check_the_edit} onChange={(e) => set('check_the_edit', e.target.checked)} /> Check the Edit</label>
			<label className="check" style={{ flex: '0 1 auto' }}><input type="checkbox" checked={f.mdm_enabled} onChange={(e) => set('mdm_enabled', e.target.checked)} /> In MDM (their company phone or tablet is tracked in ManageEngine MDM and shown on Devices)</label>
			<label className="check" style={{ flex: '0 1 auto' }}><input type="checkbox" checked={f.do_not_contact} onChange={(e) => set('do_not_contact', e.target.checked)} /> Do not contact (no compliance reminder emails to this person; managers still get them)</label>
			<button className="btn" disabled={update.isPending || missing || emailBad || rateBad || appIdBad}>{update.isPending ? 'Saving…' : 'Save'}</button>
			<button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
			{emailBad && <p role="alert">Enter a valid email address.</p>}
			{appIdBad && <p role="alert">Worked_App_ID is a number.</p>}
			{missing && !emailBad && <p className="muted" role="status" style={{ flexBasis: '100%', margin: 0 }}>Fill the fields marked * to save (as in Creator).</p>}
		</form>
	);
}

interface RecordRow { id: string; kind: string; typeName: string | null; referenceNo: string; issueDate?: string | null; expiryDate: string | null; doNotContact?: { worker: boolean; managers: boolean }; isActive?: boolean; ds?: ComplianceDs }

/** The DS ticket and induction fields held in a form (docs/DS_COMPARISON.md, section 19.9). */
interface DsDraft { description_notes: string; training_authority: string; induction_name: string; site_ids: string[]; edit_from_url: boolean }
const dsDraft = (ds: ComplianceDs | undefined): DsDraft => ({ description_notes: ds?.description_notes ?? '', training_authority: ds?.training_authority ?? '', induction_name: ds?.induction_name ?? '', site_ids: ds?.site_ids ?? [], edit_from_url: ds?.edit_from_url === true });
/** What is sent: empty clears. Induction Name and Locations only for an induction, Description and notes only for a ticket. */
const dsBody = (kind: string, d: DsDraft): ComplianceDsPatch => ({
	training_authority: d.training_authority.trim() || null,
	edit_from_url: d.edit_from_url,
	...(kind === 'induction' ? { induction_name: d.induction_name || null, site_ids: d.site_ids.length ? d.site_ids : null } : { description_notes: d.description_notes.trim() || null }),
});

/** Induction Name and Locations (inductions), in DS order after the dates. Locations is required in Creator. */
function InductionFields({ d, set }: { d: DsDraft; set: (d: DsDraft) => void }) {
	const sites = useSites();
	return (
		<>
			<label>
				<span className="toolbar__label">Induction Name</span>
				<select value={d.induction_name} onChange={(e) => set({ ...d, induction_name: e.target.value })}><option value="">None</option>{INDUCTION_NAMES.map((o) => <option key={o}>{o}</option>)}</select>
			</label>
			<fieldset style={{ flexBasis: '100%', border: 0, padding: 0, margin: 0 }}>
				<legend className="toolbar__label">Locations *</legend>
				<div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', maxHeight: 160, overflowY: 'auto' }}>
					{(sites.data?.items ?? []).map((s) => (
						<label key={s.id} className="check"><input type="checkbox" checked={d.site_ids.includes(s.id)} onChange={(e) => set({ ...d, site_ids: e.target.checked ? [...d.site_ids, s.id] : d.site_ids.filter((x) => x !== s.id) })} /> {s.name}</label>
					))}
					{sites.isSuccess && !sites.data.items.length && <span className="muted">No locations in the Sites directory yet.</span>}
				</div>
			</fieldset>
		</>
	);
}

/** The training portal login of one ticket or induction. Managers only: hidden when the server refuses. The password is shown only after Show password, which is logged. */
function PortalLogin({ id }: { id: string }) {
	const q = usePortal(id);
	const save = useSavePortal(id);
	const reveal = useRevealPortal(id);
	const { notify } = useToast();
	const [login, setLogin] = useState<string | null>(null);
	const [password, setPassword] = useState('');
	if (!q.data) return null;
	const shownLogin = login ?? q.data.login;
	return (
		<form
			className="inline-form"
			aria-label="Training portal login"
			onSubmit={(e) => {
				e.preventDefault();
				const body: { login?: string; password?: string } = {};
				if (login !== null && login !== q.data?.login) body.login = login;
				if (password) body.password = password;
				if (!Object.keys(body).length) return;
				save.mutate(body, { onSuccess: () => { setLogin(null); setPassword(''); reveal.reset(); notify('Portal login saved'); }, onError: (er) => notify(errText(er), 'error') });
			}}
		>
			<label><span className="toolbar__label">Training portal login</span><input value={shownLogin} maxLength={200} autoComplete="off" onChange={(e) => setLogin(e.target.value)} /></label>
			<label><span className="toolbar__label">Portal password</span><input type="password" value={password} maxLength={200} autoComplete="new-password" placeholder={q.data.hasPassword ? 'Saved (leave blank to keep)' : ''} onChange={(e) => setPassword(e.target.value)} /></label>
			{q.data.hasPassword && (reveal.data ? <output className="muted">Password: {reveal.data.password || '(none)'}</output> : <button type="button" className="btn btn-ghost btn-sm" disabled={reveal.isPending} onClick={() => reveal.mutate(undefined, { onError: (er) => notify(errText(er), 'error') })}>Show password (logged)</button>)}
			<button className="btn" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save login'}</button>
		</form>
	);
}

/** Edit one ticket, induction or document: reference, issue date, expiry, with a button that suggests the expiry. */
function EditRecordForm({ r, onClose }: { r: RecordRow; onClose: () => void }) {
	const update = useUpdateCompliance();
	const { notify } = useToast();
	const [f, setF] = useState({ reference_no: r.referenceNo ?? '', issue_date: (r.issueDate ?? '').slice(0, 10), expiry_date: (r.expiryDate ?? '').slice(0, 10) });
	// DS "Do not contact the worker / manager about this": stops those reminder emails for this record only.
	const [quiet, setQuiet] = useState({ worker: !!r.doNotContact?.worker, managers: !!r.doNotContact?.managers });
	const quietChanged = quiet.worker !== !!r.doNotContact?.worker || quiet.managers !== !!r.doNotContact?.managers;
	const [active, setActive] = useState(r.isActive !== false);
	const [d, setD] = useState(dsDraft(r.ds));
	const induction = r.kind === 'induction';
	const years = validityYears(r.typeName);
	const problem = f.issue_date > todayIso() ? 'The issue date cannot be in the future.' : f.issue_date && f.expiry_date && f.expiry_date <= f.issue_date ? 'The expiry date must be after the issue date.' : induction && !d.site_ids.length ? 'Choose at least one location (required in Creator).' : '';
	return (
		<form
			className="inline-form"
			onSubmit={(e) => {
				e.preventDefault();
				update.mutate(
					{ id: r.id, reference_no: f.reference_no.trim(), issue_date: f.issue_date || null, expiry_date: f.expiry_date || null, ...(quietChanged ? { do_not_contact: quiet } : {}), ...(active !== (r.isActive !== false) ? { is_active: active } : {}), ds_extra: dsBody(r.kind, d) },
					{ onSuccess: () => { notify('Record saved'); onClose(); }, onError: (er) => notify(errText(er), 'error') },
				);
			}}
		>
			{!induction && (
				<label style={{ flex: '0 1 150px' }}>
					<span className="toolbar__label">Active Ticket? *</span>
					<select value={active ? 'Yes' : 'No'} onChange={(e) => setActive(e.target.value === 'Yes')}><option>Yes</option><option>No</option></select>
				</label>
			)}
			<label><span className="toolbar__label">Reference Number</span><input value={f.reference_no} maxLength={100} onChange={(e) => setF({ ...f, reference_no: e.target.value })} /></label>
			<label><span className="toolbar__label">Issue Date</span><input type="date" max={todayIso()} value={f.issue_date} onChange={(e) => setF({ ...f, issue_date: e.target.value })} /></label>
			<label><span className="toolbar__label">Expiry Date</span><input type="date" value={f.expiry_date} onChange={(e) => setF({ ...f, expiry_date: e.target.value })} /></label>
			{years !== null && (
				<button type="button" className="btn btn-ghost btn-sm" disabled={!f.issue_date} title={f.issue_date ? undefined : 'Enter the issue date first'} onClick={() => setF({ ...f, expiry_date: addYears(f.issue_date, years) })}>
					Set expiry {years} {years === 1 ? 'year' : 'years'} after issue
				</button>
			)}
			{induction ? <InductionFields d={d} set={setD} /> : (
				<label style={{ flexBasis: '100%' }}><span className="toolbar__label">Description and notes</span><textarea rows={2} value={d.description_notes} maxLength={4000} onChange={(e) => setD({ ...d, description_notes: e.target.value })} /></label>
			)}
			<label><span className="toolbar__label">Training Authority</span><input value={d.training_authority} maxLength={200} onChange={(e) => setD({ ...d, training_authority: e.target.value })} /></label>
			<p className="muted" style={{ flexBasis: '100%', margin: 0 }}>{induction ? 'Image of card' : 'Image of Ticket/Card'} 1 and 2: on the person's files. Login and Password: the training portal login below.</p>
			<h3 className="toolbar__label" style={{ flexBasis: '100%', margin: '8px 0 0' }}>{induction ? 'Contact Preferences' : 'Mandatory Tickets?'}</h3>
			<label className="check" style={{ flex: '0 1 auto' }}><input type="checkbox" checked={quiet.worker} onChange={(e) => setQuiet({ ...quiet, worker: e.target.checked })} /> Do not contact {induction ? 'worker' : 'Worker'} about this</label>
			<label className="check" style={{ flex: '0 1 auto' }}><input type="checkbox" checked={quiet.managers} onChange={(e) => setQuiet({ ...quiet, managers: e.target.checked })} /> Do not contact Manager about this</label>
			<h3 className="toolbar__label" style={{ flexBasis: '100%', margin: '8px 0 0' }}>Developer Section</h3>
			<label className="check" style={{ flex: '0 1 auto' }}><input type="checkbox" checked={d.edit_from_url} onChange={(e) => setD({ ...d, edit_from_url: e.target.checked })} /> Edit From URL</label>
			<button className="btn" disabled={update.isPending || !!problem}>{update.isPending ? 'Saving…' : 'Save'}</button>
			<button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
			{problem && <p role="alert">{problem}</p>}
		</form>
	);
}

/** The ticket form, then the training portal login under it (shown to managers only). */
function EditRecord(props: { r: RecordRow; onClose: () => void }) {
	return (
		<>
			<EditRecordForm {...props} />
			<PortalLogin id={props.r.id} />
		</>
	);
}

/** Add a ticket or induction to this person: only types they do not have yet are offered. */
function AddRecord({ personId, held, onClose }: { personId: string; held: Set<string>; onClose: () => void }) {
	const types = useComplianceTypes();
	const create = useCreateCompliance();
	const { notify } = useToast();
	const [f, setF] = useState({ type_id: '', reference_no: '', issue_date: '', expiry_date: '' });
	const [d, setD] = useState(dsDraft(undefined));
	const free = (types.data?.items ?? []).filter((t) => t.kind !== 'company_document' && !held.has(t.id));
	const type = free.find((t) => t.id === f.type_id);
	const induction = type?.kind === 'induction';
	const years = validityYears(type?.name);
	const problem = f.issue_date > todayIso() ? 'The issue date cannot be in the future.' : f.issue_date && f.expiry_date && f.expiry_date <= f.issue_date ? 'The expiry date must be after the issue date.' : induction && !d.site_ids.length ? 'Choose at least one location (required in Creator).' : '';
	if (types.isSuccess && free.length === 0) {
		return <Dialog title="Add a ticket or induction" onClose={onClose}><p className="muted">This person already has every ticket and induction type. <button className="btn btn-ghost btn-sm" onClick={onClose}>Close</button></p></Dialog>;
	}
	return (
		<Dialog title="Add a ticket or induction" onClose={onClose}>
		<form
			className="inline-form"
			onSubmit={(e) => {
				e.preventDefault();
				create.mutate(
					{ person_id: personId, type_id: f.type_id, reference_no: f.reference_no.trim() || undefined, issue_date: f.issue_date || undefined, expiry_date: f.expiry_date || undefined, ...(type ? { ds_extra: dsBody(type.kind, d) } : {}) },
					{ onSuccess: () => { notify('Record added'); onClose(); }, onError: (er) => notify(errText(er), 'error') },
				);
			}}
		>
			<label style={{ flex: '2 1 220px' }}>
				<span className="toolbar__label">Ticket or induction *</span>
				<select value={f.type_id} required onChange={(e) => setF({ ...f, type_id: e.target.value })}>
					<option value="">Choose…</option>
					{free.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
				</select>
			</label>
			<label><span className="toolbar__label">Reference Number</span><input value={f.reference_no} maxLength={100} onChange={(e) => setF({ ...f, reference_no: e.target.value })} /></label>
			<label><span className="toolbar__label">Issue Date</span><input type="date" max={todayIso()} value={f.issue_date} onChange={(e) => setF({ ...f, issue_date: e.target.value })} /></label>
			<label><span className="toolbar__label">Expiry Date{type?.requiresExpiry ? ' *' : ''}</span><input type="date" value={f.expiry_date} required={!!type?.requiresExpiry} onChange={(e) => setF({ ...f, expiry_date: e.target.value })} /></label>
			{years !== null && (
				<button type="button" className="btn btn-ghost btn-sm" disabled={!f.issue_date} onClick={() => setF({ ...f, expiry_date: addYears(f.issue_date, years) })}>
					Set expiry {years} {years === 1 ? 'year' : 'years'} after issue
				</button>
			)}
			{type && (induction ? <InductionFields d={d} set={setD} /> : (
				<label style={{ flexBasis: '100%' }}><span className="toolbar__label">Description and notes</span><textarea rows={2} value={d.description_notes} maxLength={4000} onChange={(e) => setD({ ...d, description_notes: e.target.value })} /></label>
			))}
			{type && <label><span className="toolbar__label">Training Authority</span><input value={d.training_authority} maxLength={200} onChange={(e) => setD({ ...d, training_authority: e.target.value })} /></label>}
			<button className="btn" disabled={create.isPending || !f.type_id || !!problem}>{create.isPending ? 'Saving…' : 'Add'}</button>
			<button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
			{problem && <p role="alert">{problem}</p>}
		</form>
		</Dialog>
	);
}

/** One person: contact details, their rating from site managers, and their tickets and inductions. Managers can edit all of it. */
/** Personal details by role: the server decides which fields appear and which can be changed. Hidden when there is nothing to show. */
function ProfileCard({ id }: { id: string }) {
	const q = useProfile(id);
	const save = useSaveProfile(id);
	const { notify } = useToast();
	const [draft, setDraft] = useState<Record<string, string> | null>(null);
	if (!q.data) return null;
	const fields = q.data.fields ?? [];
	if (!fields.length) return null;
	const canChange = fields.some((f) => f.editable);
	const submit = () => {
		const body: Record<string, string> = {};
		for (const f of fields) if (f.editable && draft && (draft[f.key] ?? f.value) !== f.value) body[f.key] = draft[f.key];
		if (!Object.keys(body).length) return setDraft(null);
		save.mutate(body, { onSuccess: () => { setDraft(null); notify('Personal details saved'); }, onError: (e) => notify(e instanceof Error ? e.message : 'Could not save', 'error') });
	};
	return (
		<Card title="Personal details" action={canChange && !draft ? <button className="btn btn-ghost btn-sm" onClick={() => setDraft({})}><Pencil size={14} aria-hidden="true" /> Edit</button> : undefined}>
			{!draft ? (
				<dl className="facts">
					{fields.map((f) => (
						<div key={f.key}><dt>{f.label}</dt><dd>{f.value ? (f.kind === 'date' ? fmtDate(f.value) : f.value) : '-'}</dd></div>
					))}
				</dl>
			) : (
				<form className="inline-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
					{fields.filter((f) => f.editable).map((f) => (
						<label key={f.key}>
							<span className="toolbar__label">{f.label}</span>
							{f.kind === 'choice' ? (
								<select value={draft[f.key] ?? f.value} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}>
									<option value="">Not set</option>
									{(f.options ?? []).map((o) => <option key={o}>{o}</option>)}
								</select>
							) : (
								<input type={f.kind === 'date' ? 'date' : f.kind === 'email' ? 'email' : 'text'} value={draft[f.key] ?? f.value} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} />
							)}
						</label>
					))}
					<button className="btn" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
					<button type="button" className="btn btn-ghost" onClick={() => setDraft(null)}>Cancel</button>
				</form>
			)}
		</Card>
	);
}

export function PersonDetail() {
	const { id } = useParams();
	const q = usePerson(id);
	const ratings = useRatings(id);
	const me = useMe();
	// A second IC may open a person but not their tickets (the server refuses compliance): leave the card out.
	const seesTickets = !!me.data?.roles.some((r) => ROUTE_ROLES.compliance?.includes(r));
	const comp = usePersonCompliance(id, seesTickets);
	const canEdit = !!me.data?.permissions.createJob; // managers; the server decides for real
	const isAdmin = !!me.data?.roles.includes('admin');
	const [editing, setEditing] = useState(false);
	const [adding, setAdding] = useState(false);
	// The Employer name (and the edit's company list): one shared, cached list, only for the managers who may edit.
	const companies = useCompanies(canEdit);
	const [editRow, setEditRow] = useState<string | null>(null);

	if (q.isPending) return <p role="status">Loading…</p>;
	if (q.error instanceof ApiError && q.error.status === 404) return <h1 className="page-title">Person not found</h1>;
	// Crew have no people access (the server says 403): show the No access page, not "Could not load".
	if (q.error instanceof ApiError && q.error.status === 403) return <NoAccess what="other people's details" />;
	if (q.isError) return <p role="alert">Could not load this person.</p>;
	const p = q.data.person;
	const ds = p.ds ?? {};
	const companyName = p.company_id ? (companies.data?.items ?? []).find((c) => c.id === String(p.company_id))?.name ?? null : null;
	const name = `${p.first_name} ${p.last_name ?? ''}`.trim();
	const held = new Set((comp.data?.items ?? []).map((c) => c.typeId).filter(Boolean) as string[]);

	return (
		<>
			<Link className="back-link" to="/people"><ArrowLeft size={16} aria-hidden="true" /> All people</Link>
			<PageHeader eyebrow={p.person_kind === 'subcontractor' ? 'Subcontractor' : 'Staff'} title={name}>
				<Chip status={p.is_active === false ? 'Inactive' : 'Active'} />
				{canEdit && !editing && <button className="btn btn-ghost" onClick={() => setEditing(true)}><Pencil size={14} aria-hidden="true" /> Edit</button>}
			</PageHeader>

			<ProfileCard id={p.ROWID} />

			<Card title="Details" flush={editing}>
				{editing && <EditWorker p={p} isAdmin={isAdmin} onClose={() => setEditing(false)} />}
				{!editing && (
					<dl className="facts">
						{ds.prefix && <div className="fact"><dt>Prefix</dt><dd>{ds.prefix}</dd></div>}
						<div className="fact"><dt>Employer</dt><dd>{companyName ?? '-'}</dd></div>
						<div className="fact"><dt>Job title</dt><dd>{p.job_title || '-'}</dd></div>
						<div className="fact"><dt>Worker Type</dt><dd>{ds.worker_type || '-'}</dd></div>
						<div className="fact"><dt>Phone Number</dt><dd>{p.phone ? <a href={`tel:${p.phone.replace(/\s+/g, '')}`}>{p.phone}</a> : '-'}</dd></div>
						<div className="fact"><dt>VE Email Address</dt><dd>{p.email ? <a href={`mailto:${p.email}`}>{p.email}</a> : '-'}</dd></div>
						<div className="fact"><dt>Trades Person</dt><dd>{ds.trades_person ? 'Yes' : 'No'}</dd></div>
						{p.do_not_contact && <div className="fact"><dt>Contact</dt><dd>Do not contact (no reminder emails)</dd></div>}
						<div className="fact"><dt>In MDM</dt><dd>{p.mdm_enabled ? 'Yes (device tracked)' : 'No'}</dd></div>
						<div className="fact"><dt>Roles</dt><dd>{parseRoles(p.roles).map(roleLabel).join(', ') || '-'}</dd></div>
						{isAdmin && <div className="fact"><dt>Hourly Rate</dt><dd>{p.hourly_rate ? `$${Number(p.hourly_rate).toFixed(2)}` : '-'}</dd></div>}
						{ds.role && <div className="fact"><dt>Role (DS)</dt><dd>{ds.role}</dd></div>}
						{ds.zoho_crm_user_id && <div className="fact"><dt>Zoho CRM User ID</dt><dd>{ds.zoho_crm_user_id}</dd></div>}
						{ds.worked_app_id && <div className="fact"><dt>Worked_App_ID</dt><dd>{ds.worked_app_id}</dd></div>}
						{ds.check_the_edit && <div className="fact"><dt>Check the Edit</dt><dd>Yes</dd></div>}
					</dl>
				)}
			</Card>

			<div className="grid-2">
				<Card title="Employee Rating">
					{ratings.isPending && <p role="status" className="muted">Loading…</p>}
					{ratings.isError && <p role="alert">Could not load ratings.</p>}
					{ratings.isSuccess && ratings.data.count === 0 && <p className="muted">No ratings yet.</p>}
					{ratings.isSuccess && ratings.data.count > 0 && (
						<>
							<p className="lead"><strong className="num" style={{ fontSize: 28 }}>{ratings.data.average}</strong> out of 5, from {ratings.data.count} {ratings.data.count === 1 ? 'task' : 'tasks'}</p>
							<ul className="plain-list" style={{ marginTop: 12 }}>
								{ratings.data.items.slice(0, 8).map((r, i) => (
									<li key={i}>
										<Link className="row-link" to={'/tasks/' + r.taskId}>
											<span role="img" aria-label={`${r.rating} out of 5`} style={{ color: 'var(--brand-strong)', letterSpacing: 2 }}>{stars(r.rating)}</span>
										</Link>{' '}
										{r.comment && <small>{r.comment}</small>}
									</li>
								))}
							</ul>
						</>
					)}
				</Card>

				{seesTickets && <Card title="Tickets and inductions" flush action={canEdit && !adding ? <button className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}><Plus size={14} aria-hidden="true" /> Add</button> : undefined}>
					{adding && canEdit && <AddRecord personId={p.ROWID} held={held} onClose={() => setAdding(false)} />}
					{comp.isPending && <p role="status" className="table-empty">Loading…</p>}
					{comp.isError && <p role="alert">Could not load tickets.</p>}
					{comp.isSuccess && comp.data.items.length === 0 && <p className="table-empty">Nothing recorded.</p>}
					{comp.isSuccess && comp.data.items.length > 0 && (
						<div className="table-wrap">
							<table className="table">
								<caption className="sr-only">Tickets and inductions</caption>
								<thead><tr><th scope="col">Type</th><th scope="col">Issued</th><th scope="col">Expires</th><th scope="col">Status</th>{canEdit && <th scope="col"><span className="sr-only">Update</span></th>}</tr></thead>
								<tbody>
									{comp.data.items.map((c) => (
										<tr key={c.id}>
											<td data-label="Type" className="cell-primary"><strong>{c.typeName ?? 'Record'}</strong>{c.referenceNo && <><br /><small>{c.referenceNo}</small></>}</td>
											<td data-label="Issued">{fmtDate(c.issueDate ?? null)}</td>
											<td data-label="Expires">{fmtDate(c.expiryDate)}</td>
											<td data-label="Status"><Chip status={c.status} /></td>
											{canEdit && <td data-label="Update"><button className="btn btn-ghost btn-sm" aria-expanded={editRow === c.id} onClick={() => setEditRow(editRow === c.id ? null : c.id)}>Update</button></td>}
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)}
					{editRow && comp.isSuccess && (() => {
						const r = comp.data.items.find((c) => c.id === editRow);
						return r ? <EditRecord key={r.id} r={r as RecordRow} onClose={() => setEditRow(null)} /> : null;
					})()}
				</Card>}
			</div>
		</>
	);
}
