import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCreatePerson, useRoles } from '../api/more';
import { useCompanies, useMe } from '../api/queries';
import { PREFIXES, WORKER_TYPES } from '../lib/personForm';
import { Field, FormPage, FormSection } from '../components/FormKit';
import { useToast } from '../components/toast';
import { roleLabel } from '../lib/roles';
import { NoAccess } from '../components/Guard';

const EMPTY = { prefix: '', first_name: '', last_name: '', company_id: '', person_kind: 'staff', role: '', job_title: '', worker_type: '', email: '', phone: '' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Add a worker or subcontractor contact on its own page, in DS Employee_Database order (docs/DS_COMPARISON.md, section 19.8). */
export function NewPerson() {
	const me = useMe();
	const canAdd = !!me.data?.permissions.createJob;
	const roles = useRoles();
	const create = useCreatePerson();
	const companies = useCompanies(canAdd);
	const navigate = useNavigate();
	const { notify } = useToast();
	const [f, setF] = useState(EMPTY);
	const set = (k: keyof typeof EMPTY, v: string) => setF((s) => ({ ...s, [k]: v }));
	if (me.isSuccess && !canAdd) return <NoAccess what="adding people" />;

	const emailBad = !!f.email && !EMAIL.test(f.email);
	const needRole = f.person_kind === 'staff' && !f.role;
	// Required as in Creator: Employer, Worker Type and VE Email Address.
	const problem = emailBad ? 'Enter a valid email address.' : needRole ? 'Choose a primary role for Visual Exposure staff.' : !f.company_id || !f.worker_type || !f.email.trim() ? 'Fill the fields marked *.' : '';
	// The role reminder waits until a name is typed: shown on an empty form it read as an error before anything was done.
	const shown = emailBad || f.first_name.trim() ? problem : '';

	return (
		<FormPage
			eyebrow="Team"
			title="Add a person"
			subtitle="Fields marked * are required."
			backTo="/people"
			backLabel="All people"
			onSubmit={() =>
				create.mutate(
					{ first_name: f.first_name.trim(), last_name: f.last_name.trim() || undefined, company_id: f.company_id || undefined, email: f.email.trim() || undefined, phone: f.phone.trim() || undefined, person_kind: f.person_kind, job_title: f.job_title.trim() || undefined, roles: f.role ? [f.role] : undefined, ds_extra: { prefix: f.prefix || null, worker_type: f.worker_type || null } },
					{ onSuccess: () => { notify('Person added'); navigate('/people'); }, onError: (e) => notify(e instanceof Error ? e.message : 'Could not add the person', 'error') },
				)
			}
			onReset={() => setF(EMPTY)}
			busy={create.isPending}
			canSubmit={!!f.first_name.trim() && !problem}
			error={shown || null}
		>
			<FormSection title="Person">
				<Field label="Prefix" htmlFor="p-prefix">
					<select id="p-prefix" value={f.prefix} onChange={(e) => set('prefix', e.target.value)}><option value="">None</option>{PREFIXES.map((o) => <option key={o}>{o}</option>)}</select>
				</Field>
				<Field label="First name" required htmlFor="p-first"><input id="p-first" value={f.first_name} required maxLength={100} autoFocus autoComplete="off" onChange={(e) => set('first_name', e.target.value)} /></Field>
				<Field label="Last name" htmlFor="p-last"><input id="p-last" value={f.last_name} maxLength={100} autoComplete="off" onChange={(e) => set('last_name', e.target.value)} /></Field>
				<Field label="Employer" required htmlFor="p-company">
					<select id="p-company" value={f.company_id} required onChange={(e) => set('company_id', e.target.value)}>
						<option value="">Choose…</option>
						{(companies.data?.items ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
					</select>
				</Field>
				<Field label="Staff or subcontractor" htmlFor="p-kind">
					<select id="p-kind" value={f.person_kind} onChange={(e) => set('person_kind', e.target.value)}><option value="staff">Visual Exposure staff</option><option value="subcontractor">Subcontractor</option></select>
				</Field>
				{f.person_kind === 'staff' && (
					<Field label="Primary role" required htmlFor="p-role">
						<select id="p-role" value={f.role} onChange={(e) => set('role', e.target.value)}>
							<option value="">Choose…</option>
							{(roles.data?.items ?? []).filter((r) => r.key !== 'admin').map((r) => <option key={r.key} value={r.key}>{roleLabel(r.key)}</option>)}
						</select>
					</Field>
				)}
				<Field label="Job title" htmlFor="p-title"><input id="p-title" value={f.job_title} maxLength={100} onChange={(e) => set('job_title', e.target.value)} /></Field>
				<Field label="Worker Type" required htmlFor="p-wtype">
					<select id="p-wtype" value={f.worker_type} required onChange={(e) => set('worker_type', e.target.value)}><option value="">Choose…</option>{WORKER_TYPES.map((o) => <option key={o}>{o}</option>)}</select>
				</Field>
			</FormSection>
			<FormSection title="Contact">
				<Field label="Phone Number" htmlFor="p-phone"><input id="p-phone" type="tel" value={f.phone} maxLength={30} autoComplete="off" onChange={(e) => set('phone', e.target.value)} /></Field>
				<Field label="VE Email Address" required htmlFor="p-email"><input id="p-email" type="email" required value={f.email} maxLength={100} autoComplete="off" spellCheck={false} aria-invalid={emailBad} onChange={(e) => set('email', e.target.value)} /></Field>
			</FormSection>
		</FormPage>
	);
}
