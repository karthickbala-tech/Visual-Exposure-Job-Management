import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import type { ComplianceDs } from './types';

/**
 * Hooks for the later backend batches: hours, boards, SWMS list, reports, dashboards, admin settings, emails and roles.
 * Each reads once and keeps the answer for a while: the plan's monthly request allowance is small (docs/REQUEST_BUDGET.md).
 */
const useGet = <T,>(key: unknown[], path: string, enabled = true, staleTime = 30_000) => useQuery({ queryKey: key, queryFn: () => api<T>(path), enabled, staleTime });
const send = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const qs = (o: Record<string, string | undefined>) => {
	const p = Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`);
	return p.length ? '?' + p.join('&') : '';
};

// ---- hours ----
export interface HourCell { fab: number; install: number; workshop: number; design: number; other: number; unbilled: number; final?: number }
/** Pay split: hours at single time, x1.5 and x2 from shifts with start and end times; plain hours booked with no times apart. */
export interface PaySplit { single: number; x1_5: number; x2: number; noTimes: number }
export interface HoursRow { personId: string; name: string; days: Record<string, HourCell>; totals: HourCell; pay?: PaySplit; labourCost?: number }
export interface HoursReport { rows: HoursRow[]; totals: HourCell; pay?: PaySplit; truncated: boolean; weekStart?: string; days?: string[]; period?: { start: string; end: string }; which?: string }
export const useWeeklyHours = (week?: string, range?: { from: string; to: string }, enabled = true) => useGet<HoursReport>(['hours-week', week ?? '', range?.from ?? '', range?.to ?? ''], '/hours/weekly' + qs({ week, from: range?.from, to: range?.to }), enabled);
/** The tasks the person could book a past shift on: crew get their own, managers everyone's open ones (one request, cached). */
export const useBookableTasks = (enabled: boolean) => useGet<{ items: { ROWID: string; name: string; task_type: string; job_name?: string; stage: string; crew?: { personId: string; name: string | null; role: string }[] }[] }>(['bookable-tasks'], '/tasks?detail=true&limit=120', enabled, 60_000);
export const usePayPeriodHours = (which: 'this' | 'last', enabled: boolean) => useGet<HoursReport>(['hours-period', which], '/hours/pay-period' + qs({ which }), enabled);
export const useHoursNotFilled = () => useGet<{ workshop: number; other: number; total: number }>(['hours-not-filled'], '/hours/not-filled', true, 120_000);
/** Book a past shift on any task the person can edit (the task is chosen when sending). */
export const useAddShift = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (v: { taskId: string; person_id?: string; work_date: string; hours?: number; start_time?: string; end_time?: string; break_minutes?: number; unbilled_hours?: number }) =>
			api(`/tasks/${v.taskId}/hours`, send('POST', { person_id: v.person_id, work_date: v.work_date, hours: v.hours, start_time: v.start_time, end_time: v.end_time, break_minutes: v.break_minutes, unbilled_hours: v.unbilled_hours })),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ['hours-week'] });
			void qc.invalidateQueries({ queryKey: ['hours-period'] });
			void qc.invalidateQueries({ queryKey: ['hours-not-filled'] });
		},
	});
};
export const useAddTime = (taskId: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (v: { work_date: string; hours: number; unbilled_hours?: number; person_id?: string }) => api(`/tasks/${taskId}/hours`, send('POST', v)),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: ['hours-week'] });
			qc.invalidateQueries({ queryKey: ['task', taskId] });
		},
	});
};

// ---- SWMS and checklist reports ----
export interface SwmsListItem { id: string; status: string; jobId: string; jobName: string | null; siteAddress: string; onSite: string | null; progress: { pm: boolean; tl: boolean; crewSigned: number; crewTotal: number }; task: { id: string; name: string; stage: string } | null }
/** The high-risk categories and PPE the SWMS form offers, and which PPE each category ticks. Never changes during a session. */
export const useSwmsOptions = () => useGet<{ hazards: { key: string; label: string }[]; ppe: string[]; ppeFor: Record<string, string[]> }>(['swms-options'], '/swms/options', true, 3_600_000);
export const useSwmsList = (view: string, mine: boolean) => useGet<{ items: SwmsListItem[]; count: number }>(['swms-list', view, mine], '/swms' + qs({ view, mine: mine ? 'true' : undefined }));
export interface ChecklistReportRow { id: string; taskId: string; taskName: string | null; phase: string; status: string; assigneeId: string | null; role: string; hours: number | null }
export const useChecklistReport = (phase: string, status: string) => useGet<{ items: ChecklistReportRow[]; count: number }>(['checklist-report', phase, status], '/reports/checklists' + qs({ phase, status }));

// ---- dashboards and compliance ----
export interface Tile { key: string; label: string; value: number }
export const useRoleDashboard = (role: string | undefined) => useGet<{ role: string; tiles: Tile[] }>(['role-dashboard', role ?? ''], `/dashboards/${role}`, !!role, 60_000);
/** Per kind: expired, expiring today, and expiring (inside each item's reminder window: its type's days, else the Admin setting). */
export interface ComplianceCounts { [kind: string]: { overdue: number; today: number; expiring: number } }
export const useComplianceDashboard = (active: boolean, enabled: boolean) =>
	useGet<{ today: string; counts: ComplianceCounts; workers: { ve: number; other: number } }>(['compliance-dash', active], '/compliance/dashboard' + qs({ active: String(active) }), enabled, 60_000);

// ---- admin: settings, emails, notifications, roles ----
export interface AppSettings {
	workshop_job_id?: string | null;
	pay_period?: { start_date: string; length_days: number } | null;
	issue_routing?: Record<string, { manager_id?: string | null; inform_also?: string[] }> | null;
	expiry_reminder_days?: number[] | null;
	pcbu_defaults?: Record<string, string> | null;
	hours_report_recipients?: string[] | null;
	hours_cutoff_date?: string | null;
}
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => api<{ settings: AppSettings }>('/admin/settings'), staleTime: 60_000 });
export const useSaveSettings = () => {
	const qc = useQueryClient();
	return useMutation({ mutationFn: (v: AppSettings) => api('/admin/settings', send('PUT', v)), onSuccess: () => qc.invalidateQueries({ queryKey: ['settings'] }) });
};
export interface MailTemplate { name: string; label: string; placeholders: string[]; override: { subject?: string; intro?: string; footer?: string } | null }
export const useMailTemplates = () => useGet<{ items: MailTemplate[] }>(['mail-templates'], '/admin/mail-templates', true, 60_000);
export const useSaveTemplate = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (v: { name: string; subject: string | null; intro: string | null; footer: string | null }) => api(`/admin/mail-templates/${v.name}`, send('PUT', { subject: v.subject, intro: v.intro, footer: v.footer })),
		onSuccess: () => qc.invalidateQueries({ queryKey: ['mail-templates'] }),
	});
};
export const previewTemplate = (name: string) => api<{ subject: string; html: string }>(`/admin/mail-templates/${name}/preview`);
export interface NotificationRow { id: string; event: string; status: string; subject: string; recipients: string[]; reason: string | null; at: string | null }
export const useNotifications = (status: string) => useGet<{ items: NotificationRow[] }>(['notifications', status], '/admin/notifications' + qs({ status }));
export const useRetryNotification = () => {
	const qc = useQueryClient();
	return useMutation({ mutationFn: (id: string) => api<{ sent: boolean; reason: string | null }>(`/admin/notifications/${id}/retry`, send('POST')), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
};
export const useRunReport = () => useMutation({ mutationFn: (which: 'weekly-hours' | 'weekly-issues') => api<Record<string, unknown>>(`/admin/reports/${which}`, send('POST')) });
export const useRoles = () => useGet<{ items: { key: string; label: string }[] }>(['roles'], '/roles', true, 600_000);
export interface PersonPatch { first_name?: string; last_name?: string; email?: string; phone?: string; person_kind?: string; job_title?: string; roles?: string[]; hourly_rate?: number; is_active?: boolean; do_not_contact?: boolean; mdm_enabled?: boolean; company_id?: string; ds_extra?: PersonDsPatch }
export const useUpdatePerson = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, ...patch }: { id: string } & PersonPatch) => api(`/people/${id}`, send('PATCH', patch)),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ['people'] });
			void qc.invalidateQueries({ queryKey: ['person'] });
		},
	});
};

/** PDFs open in a new tab: the browser sends the sign-in cookie and the server makes the file on request. */
export const pdfUrl = (path: string) => `${import.meta.env.VITE_API_BASE ?? '/server/api'}${path}`;

// ---- job close, issue history ----
export const useCloseJob = (jobId: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: () => api(`/jobs/${jobId}/close`, send('POST')),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: ['job', jobId] });
			qc.invalidateQueries({ queryKey: ['jobs'] });
		},
	});
};
/** Put a job on hold, resume it, cancel it, or (administrator) reopen it. */
export const useJobStage = (jobId: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (action: 'hold' | 'resume' | 'cancel' | 'reopen') => api(`/jobs/${jobId}/stage`, send('POST', { action })),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: ['job', jobId] });
			qc.invalidateQueries({ queryKey: ['jobs'] });
		},
	});
};
/** Delete (soft) one or more jobs: one request for any number of them. The server refuses jobs with booked hours or unfinished tasks. */
export const useDeleteJobs = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (ids: string[]) => api('/jobs/delete', send('POST', { ids })),
		onSuccess: () => qc.invalidateQueries({ queryKey: ['jobs'] }),
	});
};
// ---- task management (managers) ----
const useTaskWrite = <V,>(taskId: string, fn: (v: V) => Promise<unknown>) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: fn,
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: ['task', taskId] });
			qc.invalidateQueries({ queryKey: ['job'] });
		},
	});
};
export const useUpdateTask = (taskId: string) => useTaskWrite(taskId, (v: Record<string, unknown>) => api(`/tasks/${taskId}`, send('PATCH', v)));
export const useAssign = (taskId: string) => useTaskWrite(taskId, (v: { person_id: string; role: string }) => api(`/tasks/${taskId}/assignees`, send('POST', v)));
export const useUnassign = (taskId: string) => useTaskWrite(taskId, (personId: string) => api(`/tasks/${taskId}/assignees/${personId}`, send('DELETE')));
export const useAddSubtask = (taskId: string) => useTaskWrite(taskId, (v: { name: string }) => api(`/tasks/${taskId}/subtasks`, send('POST', v)));
export const useRate = (taskId: string) => useTaskWrite(taskId, (v: { person_id: string; rating: number; comment?: string }) => api(`/tasks/${taskId}/ratings`, send('POST', v)));
export const useCreateWorkshopTask = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (v: { name: string; scheduled_date?: string; required_finish?: string; repeat?: { every: number; unit: string } | null }) => api<{ task: { ROWID: string } }>('/tasks/workshop', send('POST', v)),
		onSuccess: () => qc.invalidateQueries({ queryKey: ['board'] }),
	});
};

export interface IssueChange { field: string; from: string; to: string }
export const useCrmDeal = () => useMutation({ mutationFn: (id: string) => api<{ created: boolean; dealId: string }>(`/issues/${id}/crm-deal`, send('POST')) });
export const useIssueHistory =(id: string, enabled: boolean) => useGet<{ items: { at: string | null; changes: IssueChange[] }[] }>(['issue-history', id], `/issues/${id}/history`, enabled);

// ---- people ----
/** `ds`: the DS Employee_Database fields kept in person.ds_extra (lib/domain/dsExtra.js PERSON_FIELDS). */
export interface PersonDs { prefix?: string; worker_type?: string; trades_person?: boolean; role?: string; zoho_crm_user_id?: string; check_the_edit?: boolean; worked_app_id?: string }
export type PersonDsPatch = Partial<Record<keyof PersonDs, string | boolean | null>>;
export interface PersonFull { ROWID: string; first_name: string; last_name?: string; email?: string; phone?: string; person_kind?: string; job_title?: string; roles?: string; is_active?: boolean; hourly_rate?: string | number; do_not_contact?: boolean; mdm_enabled?: boolean; company_id?: string | null; ds?: PersonDs }
export const usePerson = (id: string | undefined) => useGet<{ person: PersonFull }>(['person', id ?? ''], `/people/${id}`, !!id, 60_000);
/** The training portal login of a ticket or induction (managers only). The password is only sent by an explicit, logged reveal. */
interface Portal { itemId: string; login: string; hasPassword: boolean }
export const usePortal = (id: string | undefined) => useGet<Portal>(['portal', id ?? ''], `/compliance/${id}/portal`, !!id, 0);
export const useSavePortal = (id: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: { login?: string; password?: string }) => api<Portal>(`/compliance/${id}/portal`, send('PATCH', body)),
		onSuccess: (data) => qc.setQueryData(['portal', id], data),
	});
};
export const useRevealPortal = (id: string) => useMutation({ mutationFn: () => api<{ itemId: string; password: string }>(`/compliance/${id}/portal/reveal`, send('POST')) });

/** Personal details of a worker: the server sends only the fields the signed-in role may see, and marks the ones it may change. */
export interface ProfileField { key: string; label: string; kind: 'text' | 'date' | 'choice' | 'email'; options?: string[]; value: string; editable: boolean }
export const useProfile = (id: string | undefined) => useGet<{ personId: string; fields: ProfileField[] }>(['profile', id ?? ''], `/people/${id}/profile`, !!id, 60_000);
export const useSaveProfile = (id: string | undefined) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: Record<string, string>) => api<{ personId: string; fields: ProfileField[] }>(`/people/${id}/profile`, send('PATCH', body)),
		onSuccess: (data) => qc.setQueryData(['profile', id ?? ''], data),
	});
};
export const useRatings = (id: string | undefined) => useGet<{ items: { taskId: string; rating: number; comment: string; ratedAt: string | null }[]; count: number; average: number | null }>(['ratings', id ?? ''], `/people/${id}/ratings`, !!id, 60_000);
export const usePersonCompliance = (id: string | undefined, enabled = true) => useGet<{ items: { id: string; kind: string; isActive?: boolean; doNotContact?: { worker: boolean; managers: boolean }; ds?: ComplianceDs; typeId?: string | null; typeName: string | null; referenceNo: string; issueDate?: string | null; expiryDate: string | null; daysLeft: number | null; status: string }[] }>(['person-compliance', id ?? ''], `/compliance?person_id=${id}`, !!id && enabled, 60_000);
export const useCreatePerson = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (v: { first_name: string; last_name?: string; email?: string; phone?: string; person_kind?: string; job_title?: string; roles?: string[]; company_id?: string; ds_extra?: PersonDsPatch }) => api<{ person: PersonFull }>('/people', send('POST', v)),
		onSuccess: () => qc.invalidateQueries({ queryKey: ['people'] }),
	});
};

// ---- work lists (design, fabrication, installation) ----
export interface WorkTask {
	ROWID: string;
	job_id: string;
	job_name: string | null;
	parent_id?: string | null;
	task_type: 'design' | 'fabrication' | 'install';
	name: string;
	kind?: string | null;
	stage: string;
	scheduled_date?: string | null;
	required_finish?: string | null;
	quoted_hours?: string | number;
	booked_hours?: string | number;
	swms_id?: string | null;
	swms_status?: string | null;
	/** The sign group, for grouping fabrication lists by sign group (FSD section 12). */
	sign_group_id?: string | null;
	sign_group_name?: string | null;
	crew?: { personId: string; name: string | null; role: string }[];
}
/** One request gives the whole screen: the tasks with job name, crew and SWMS status. Views, counts and search are worked out here. */
export const useWorkTasks = (type: 'design' | 'fabrication' | 'install') => useGet<{ items: WorkTask[]; count: number }>(['work', type], `/tasks?type=${type}&detail=true&limit=120`, true, 30_000);

// ---- manager's "to do now" ----
export interface TodoItem { id: string; tone: 'danger' | 'warn' | 'info'; title: string; detail: string; to: string; action: string }
export const useTodo = () => useGet<{ today: string; total: number; items: TodoItem[] }>(['todo'], '/dashboard/todo', true, 60_000);

// ---- checklist next step (crew) ----
export interface NextStep { phase: 'pre' | 'post' | null; action: 'start' | 'continue' | 'done'; checklistId: string | null; next: { label: string } | null }
export const useNextStep = (taskId: string, enabled: boolean) => useGet<NextStep>(['next-step', taskId], `/tasks/${taskId}/checklist/next`, enabled, 15_000);

// ---- task history ----
export interface TaskHistoryItem { at: string | null; from: string | null; to: string | null; comment: string | null; by: string | null }
export const useTaskHistory = (taskId: string | undefined) => useGet<{ items: TaskHistoryItem[]; count: number }>(['task-history', taskId ?? ''], `/tasks/${taskId}/history`, !!taskId, 30_000);
