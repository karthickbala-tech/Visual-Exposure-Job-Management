import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fmtDate } from './ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { usePeople } from '../api/queries';
import { num } from '../api/types';
import type { Job } from '../api/types';
import { Chip } from './Chip';
import { Field, FormPage, FormSection, ReadOnlyField } from './FormKit';
import { useToast } from './toast';
import { editDiff } from '../lib/editDiff';

const STAGES_AT_START = ['Preparation', 'In Progress', 'On Hold'];
const d10 = (v?: string | null) => (v ?? '').slice(0, 10);
/** Catalyst gives "2026-11-10 14:30:00"; the datetime-local box wants "2026-11-10T14:30". */
const dt16 = (v?: string | null) => (v ? v.replace(' ', 'T').slice(0, 16) : '');
const hrs = (v?: number | null) => (v === null || v === undefined ? '-' : `${num(v)} h`);
const dollars = (v?: number | null) => (v === null || v === undefined ? '-' : `$${num(v).toFixed(2)}`);
const money = (v: unknown) => (v === null || v === undefined || v === '' ? '' : String(num(v as string | number)));

const blank = (job?: Job) => ({
	name: job?.name ?? '',
	stage: job?.stage ?? 'Preparation',
	description: job?.description ?? '',
	required_fab_finish: d10(job?.required_fab_finish),
	expected_finish: d10(job?.expected_finish),
	agreed_fab_finish: d10(job?.agreed_fab_finish),
	pm_id: job?.pm_id ? String(job.pm_id) : '',
	fab_manager_id: job?.fab_manager_id ? String(job.fab_manager_id) : '',
	workdrive_url: job?.workdrive_url ?? '',
	server_path: job?.server_path ?? '',
	total_purchases: money(job?.total_purchases),
	stock_purchases: money(job?.stock_purchases),
	profit_email_at: dt16(job?.profit_email_at),
	closure_email_sent: !!job?.closure_email_sent,
	close_triggered: !!job?.close_triggered,
	crm_deal_id: job?.crm_deal_id ?? '',
	quote_ref: job?.quote_ref ?? '',
	// DS Developer Section and "Not Needed or not visible?" (administrator-only).
	crm_update_sync: !!job?.crm_update_sync,
	fab_profit_email_sent: !!job?.fab_profit_email_sent,
	profit_changed: !!job?.profit_changed,
	set_mandatory: !!job?.set_mandatory,
	two_way_sync: !!job?.two_way_sync,
	close_all_task: !!job?.close_all_task,
	job_status: job?.job_status ?? '',
	job_owner_id: job?.job_owner_id ? String(job.job_owner_id) : '',
	manufacturing_owner_id: job?.manufacturing_owner_id ? String(job.manufacturing_owner_id) : '',
	owner_email: job?.owner_email ?? '',
});
/** The DS yes/no marks the server keeps in the job's flags text. */
const FLAG_KEYS = ['closure_email_sent', 'close_triggered', 'crm_update_sync', 'fab_profit_email_sent', 'profit_changed', 'set_mandatory', 'two_way_sync', 'close_all_task'] as const;
const JOB_STATUSES = ['Active', 'Inactive'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
type FormState = ReturnType<typeof blank>;

/** POST /jobs, or PATCH /jobs/:id when editing; refreshes the lists and the job page. */
const useSaveJob = (jobId?: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: Record<string, unknown>) => api<{ job?: { ROWID: string }; ROWID?: string }>(jobId ? '/jobs/' + jobId : '/jobs', { method: jobId ? 'PATCH' : 'POST', body: JSON.stringify(body) }),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ['jobs'] });
			if (jobId) void qc.invalidateQueries({ queryKey: ['job', jobId] });
		},
	});
};

const Suffix = ({ children, suffix }: { children: ReactNode; suffix: string }) => (
	<div className="input-suffix">
		{children}
		<span aria-hidden="true">{suffix}</span>
	</div>
);

/**
 * The job form, laid out like the old Creator form: three columns (job, dates and progress, people and money), then
 * Relationships. Used to add a job and to edit one. The system fields are for administrators; everyone else sees them greyed.
 */
export function JobForm({ job, isAdmin }: { job?: Job; isAdmin: boolean }) {
	const editing = !!job;
	const people = usePeople(true);
	const save = useSaveJob(job?.ROWID);
	const navigate = useNavigate();
	const { notify } = useToast();
	const [f, setF] = useState<FormState>(blank(job));
	// The job as this form first showed it: an edit sends only what differs, and the server refuses it if someone else changed the same field.
	const [seen] = useState<Record<string, unknown>>(() => ({ ...(job ?? {}) }));
	const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));

	// Labour cost comes back only for finance roles (FINANCIAL_ROLES on the server); hours for everyone.
	const showCost = job?.fab_labour_cost !== undefined;
	/** A DS yes/no mark: administrators tick it, everyone else sees it greyed. */
	const check = (label: string, k: (typeof FLAG_KEYS)[number]) => (
		<label className="check"><input type="checkbox" checked={f[k]} disabled={!isAdmin} onChange={(e) => set(k, e.target.checked)} /> {label}</label>
	);
	const staff = (people.data?.items ?? []).filter((p) => p.is_active !== false);
	const personOptions = staff.map((p) => <option key={p.ROWID} value={p.ROWID}>{`${p.first_name} ${p.last_name ?? ''}`.trim()}</option>);
	const datesProblem =
		f.agreed_fab_finish && f.required_fab_finish && f.agreed_fab_finish > f.required_fab_finish
			? 'The agreed fab finish is after the required fab finish.'
			: f.required_fab_finish && f.expected_finish && f.required_fab_finish > f.expected_finish
				? 'The required fab finish is after the expected job finish.'
				: '';
	const moneyBad = [f.total_purchases, f.stock_purchases].some((v) => v !== '' && !(Number(v) >= 0));
	// The server asks an edited job for these three (JOB-7): say so on the form instead of after Submit.
	const missingOnEdit = editing && (!f.expected_finish || !f.server_path.trim());
	const emailBad = !!f.owner_email.trim() && !EMAIL_RE.test(f.owner_email.trim());
	const problem = datesProblem || (emailBad ? 'Owner Email is not a valid email address.' : '') || (moneyBad ? 'Purchases must be a number of 0 or more.' : '') || (missingOnEdit ? 'An edited job needs its expected finish and its folder location on the VE server.' : '');

	const submit = () => {
		const body: Record<string, unknown> = { name: f.name.trim(), description: f.description.trim() };
		for (const k of ['required_fab_finish', 'expected_finish', 'agreed_fab_finish', 'pm_id', 'fab_manager_id', 'quote_ref'] as const) if (f[k] || editing) body[k] = f[k];
		if (f.server_path.trim() || editing) body.server_path = f.server_path.trim();
		if (!editing && f.stage !== 'Preparation') body.stage = f.stage;
		if (!editing || f.crm_deal_id !== (job?.crm_deal_id ?? '')) if (f.crm_deal_id.trim()) body.crm_deal_id = f.crm_deal_id.trim();
		if (isAdmin) {
			const was = blank(job);
			if (f.workdrive_url.trim() && f.workdrive_url !== was.workdrive_url) body.workdrive_url = f.workdrive_url.trim();
			if (f.profit_email_at && f.profit_email_at !== was.profit_email_at) body.profit_email_at = f.profit_email_at;
			if (f.total_purchases !== '' && f.total_purchases !== was.total_purchases) body.total_purchases = Number(f.total_purchases);
			if (f.stock_purchases !== '' && f.stock_purchases !== was.stock_purchases) body.stock_purchases = Number(f.stock_purchases);
			for (const k of FLAG_KEYS) if (f[k] !== was[k]) body[k] = f[k];
			if (f.job_status && f.job_status !== was.job_status) body.job_status = f.job_status;
			for (const k of ['job_owner_id', 'manufacturing_owner_id'] as const) if (f[k] !== was[k]) body[k] = f[k] || null;
			if (f.owner_email.trim() !== was.owner_email) body.owner_email = f.owner_email.trim();
		}
		const changes = editing ? editDiff(seen, body, [...FLAG_KEYS]) : body;
		if (!changes) return navigate('/jobs/' + job?.ROWID);
		save.mutate(changes, {
			onSuccess: (r) => {
				notify(editing ? 'Job saved' : 'Job created');
				navigate('/jobs/' + (job?.ROWID ?? r.job?.ROWID ?? r.ROWID));
			},
			onError: (e) => notify(e instanceof Error ? e.message : 'Could not save the job', 'error'),
		});
	};

	return (
		<FormPage
			eyebrow="Projects"
			title={editing ? 'Edit Job' : 'Jobs'}
			subtitle="Fields marked * are required. Greyed fields are filled in by the system."
			backTo={editing ? '/jobs/' + job?.ROWID : '/jobs'}
			backLabel={editing ? 'Back to the job' : 'All jobs'}
			submitLabel="Submit"
			onSubmit={submit}
			onReset={() => setF(blank(job))}
			busy={save.isPending}
			canSubmit={!!f.name.trim() && !problem}
			error={problem || null}
		>
			<section className="job-form" aria-label="Job details">
				<div className="job-form__col">
					<Field label="Job Name" required htmlFor="jf-name"><input id="jf-name" value={f.name} required maxLength={200} autoFocus onChange={(e) => set('name', e.target.value)} /></Field>
					{editing ? (
						<ReadOnlyField label="Stage" value={<Chip status={f.stage} />} hint="Worked out from the tasks." />
					) : (
						<Field label="Stage" htmlFor="jf-stage"><select id="jf-stage" value={f.stage} onChange={(e) => set('stage', e.target.value)}>{STAGES_AT_START.map((s) => <option key={s}>{s}</option>)}</select></Field>
					)}
					<Field label="Description" htmlFor="jf-desc"><textarea id="jf-desc" rows={9} maxLength={9000} value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
					{/* FSD section 2: purchases and profit fields are hidden from everyone but the administrator (JOB-9). */}
					{isAdmin && (
						<Field label="Profit Email Schedule Time" htmlFor="jf-profit">
							<input id="jf-profit" type="datetime-local" value={f.profit_email_at} onChange={(e) => set('profit_email_at', e.target.value)} />
						</Field>
					)}
					<label className="check"><input type="checkbox" checked={f.closure_email_sent} disabled={!isAdmin} onChange={(e) => set('closure_email_sent', e.target.checked)} /> Closure Email Sent</label>
					<label className="check"><input type="checkbox" checked={f.close_triggered} disabled={!isAdmin} onChange={(e) => set('close_triggered', e.target.checked)} /> Job Close Triggered</label>
					{showCost && <ReadOnlyField label="Design Labour Cost" value={dollars(job?.design_labour_cost)} />}
				</div>

				<div className="job-form__col">
					<Field label="Required Fab Finish Date" htmlFor="jf-req"><input id="jf-req" type="date" value={f.required_fab_finish} onChange={(e) => set('required_fab_finish', e.target.value)} /></Field>
					<Field label="Expected Job Finish" required={editing} htmlFor="jf-exp"><input id="jf-exp" type="date" value={f.expected_finish} onChange={(e) => set('expected_finish', e.target.value)} /></Field>
					<Field label="Agreed Fab Finish Date" htmlFor="jf-agr"><input id="jf-agr" type="date" value={f.agreed_fab_finish} onChange={(e) => set('agreed_fab_finish', e.target.value)} /></Field>
					<ReadOnlyField label="% Fab Completed" value={<>{num(job?.percent_fab)} %</>} />
					<ReadOnlyField label="% Install Completed" value={<>{num(job?.percent_install)} %</>} />
					<ReadOnlyField label="% Job Completed" value={<>{num(job?.percent_job)} %</>} />
				</div>

				<div className="job-form__col">
					<Field label="Project Manager" htmlFor="jf-pm"><select id="jf-pm" value={f.pm_id} onChange={(e) => set('pm_id', e.target.value)}><option value="">Not set</option>{personOptions}</select></Field>
					<Field label="Fab Manager" htmlFor="jf-fm"><select id="jf-fm" value={f.fab_manager_id} onChange={(e) => set('fab_manager_id', e.target.value)}><option value="">Not set</option>{personOptions}</select></Field>
					<Field label="Workdrive Link" htmlFor="jf-wd" hint={isAdmin ? undefined : 'Created automatically after the job is saved.'}>
						<input id="jf-wd" type="url" value={f.workdrive_url} disabled={!isAdmin} placeholder={isAdmin ? 'https://…' : ''} onChange={(e) => set('workdrive_url', e.target.value)} />
					</Field>
					<Field label="Folder Location on VE Server" required={editing} htmlFor="jf-path"><input id="jf-path" value={f.server_path} maxLength={255} placeholder="M:\Customer\Job name" onChange={(e) => set('server_path', e.target.value)} /></Field>
					{isAdmin && (
						<>
							<Field label="Total Purchases" htmlFor="jf-tp">
								<Suffix suffix="$"><input id="jf-tp" type="number" min={0} step="0.01" inputMode="decimal" value={f.total_purchases} onChange={(e) => set('total_purchases', e.target.value)} /></Suffix>
							</Field>
							<Field label="Stock Purchases" htmlFor="jf-sp">
								<Suffix suffix="$"><input id="jf-sp" type="number" min={0} step="0.01" inputMode="decimal" value={f.stock_purchases} onChange={(e) => set('stock_purchases', e.target.value)} /></Suffix>
							</Field>
						</>
					)}
				</div>
			</section>

			{/* DS "Developer Section": worked out from the tasks (hours; labour cost only for finance roles), plus three email marks. */}
			<FormSection title="Developer Section">
				<ReadOnlyField label="Design Hours Booked" value={hrs(job?.design_hours_booked)} />
				{showCost && <ReadOnlyField label="Design Labour Cost - Parent" value={dollars(job?.design_labour_cost_parent)} />}
				{showCost && <ReadOnlyField label="Design Labour Cost - Fab" value={dollars(job?.design_labour_cost_fab)} />}
				{check('CRM Update Sync', 'crm_update_sync')}
				{check('Fab Profit Email Sent', 'fab_profit_email_sent')}
				{check('Profit Changed', 'profit_changed')}
				<ReadOnlyField label="Fab Hours Booked" value={hrs(job?.fab_hours_booked)} />
				{showCost && <ReadOnlyField label="Fab Labour Cost - Parent" value={dollars(job?.fab_labour_cost_parent)} />}
				{showCost && <ReadOnlyField label="Fab Labour Cost - Fab" value={dollars(job?.fab_labour_cost_fab)} />}
				{showCost && <ReadOnlyField label="Fab Labour Cost" value={dollars(job?.fab_labour_cost)} />}
				<ReadOnlyField label="Install Hours Booked" value={hrs(job?.install_hours_booked)} />
				{showCost && <ReadOnlyField label="Install Labour Cost - Parent" value={dollars(job?.install_labour_cost_parent)} />}
				{showCost && <ReadOnlyField label="Install Labour Cost - Fab" value={dollars(job?.install_labour_cost_fab)} />}
				{showCost && <ReadOnlyField label="Install Labour Cost" value={dollars(job?.install_labour_cost)} />}
			</FormSection>

			<section className="form-section" aria-label="Relationships">
				<h2 className="form-section__title">Relationships</h2>
				<div className="form-fields">
					<Field label="Deal" htmlFor="jf-deal" hint={editing && !isAdmin ? 'Only an administrator can change the deal.' : 'The CRM deal ID.'}>
						<input id="jf-deal" value={f.crm_deal_id} maxLength={50} disabled={editing && !isAdmin} onChange={(e) => set('crm_deal_id', e.target.value)} />
					</Field>
					<Field label="Related Quote" htmlFor="jf-quote"><input id="jf-quote" value={f.quote_ref} maxLength={255} onChange={(e) => set('quote_ref', e.target.value)} /></Field>
				</div>
			</section>

			{/* DS "Not Needed or not visible?", shown as in Creator. Administrators change these; the rest are worked out by the app. */}
			<FormSection title="Not Needed or not visible?">
				{check('Set Mandatory', 'set_mandatory')}
				<Field label="Manufacturing Owner" htmlFor="jf-mo"><select id="jf-mo" value={f.manufacturing_owner_id} disabled={!isAdmin} onChange={(e) => set('manufacturing_owner_id', e.target.value)}><option value="">Not set</option>{personOptions}</select></Field>
				<Field label="Job Status" htmlFor="jf-js"><select id="jf-js" value={f.job_status} disabled={!isAdmin} onChange={(e) => set('job_status', e.target.value)}><option value="">Not set</option>{JOB_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></Field>
				{check('2 Way Sync', 'two_way_sync')}
				{check('Close all Task', 'close_all_task')}
				<Field label="Owner Email" htmlFor="jf-oe"><input id="jf-oe" type="email" value={f.owner_email} maxLength={255} disabled={!isAdmin} onChange={(e) => set('owner_email', e.target.value)} /></Field>
				<Field label="Job Owner" htmlFor="jf-jo"><select id="jf-jo" value={f.job_owner_id} disabled={!isAdmin} onChange={(e) => set('job_owner_id', e.target.value)}><option value="">Not set</option>{personOptions}</select></Field>
				<ReadOnlyField label="View Record" value={editing ? <Link to={'/jobs/' + job?.ROWID}>Open the job</Link> : '-'} />
				<ReadOnlyField label="Folder Location on Server 1" value={job?.crm_deal_id ? 'CRM deal ' + job.crm_deal_id : '-'} />
				<ReadOnlyField label="Job Has Install Tasks" value={job?.job_has_install_tasks ?? '-'} />
				<ReadOnlyField label="Job Has Fab Tasks" value={job?.job_has_fab_tasks ?? '-'} />
				<ReadOnlyField label="Job Created Date" value={job?.created_date ? fmtDate(job.created_date) : '-'} />
				<ReadOnlyField label="Edit Record" value={editing ? <Link to={'/jobs/' + job?.ROWID + '/edit'}>Edit the job</Link> : '-'} />
				<ReadOnlyField label="Job Completed Date" value={job?.completed_date ? fmtDate(job.completed_date) : '-'} />
			</FormSection>
		</FormPage>
	);
}
