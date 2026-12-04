import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import type { JobTabCounts, SignGroup, IntegrationStatus, MdmSyncResult, CompanyItem, SiteItem, SignItem, Matrix, OutboxItem, CalendarItem, FabVariance, ChemicalItem, DeviceItem, EquipmentChange, EquipmentItem, WorkshopLocation, ChecklistListItem, ChecklistView, ComplianceItem, ComplianceDsPatch, ComplianceType, DashboardData, FileItem, Issue, Job, Person, SwmsView, JobDetailResponse, TaskDetailResponse } from './types';

export interface Me {
	user: { id: string; email: string; firstName: string; lastName: string };
	roles: string[];
	permissions: {
		createJob: boolean;
		editJob: boolean;
		deleteJob: boolean;
		createTask: boolean;
		assignPeople: boolean;
		viewCompanies?: boolean;
		editCompanies?: boolean;
		editSites?: boolean;
		addEquipment?: boolean;
		editEquipment?: boolean;
		manageCompliance?: boolean;
		addOwnCompliance?: boolean;
		manageIssues?: boolean;
		editOwnIssues?: boolean;
		addPeople?: boolean;
		createIssue?: boolean;
		viewAllCompliance?: boolean;
		signSwmsAsPm?: boolean;
	};
	/** The caller's person row (null for an account with no person record). */
	person: ({ ROWID: string } & Record<string, unknown>) | null;
}

/** Signed-in user. A 401 means "not signed in" and is handled by the auth gate, so no retries. */
export const useMe = () =>
	// Fetched once per visit (REQUEST_BUDGET: "useMe is fetched once"); a reload or an invalidation reads it again.
	useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me'), retry: false, staleTime: Infinity });

/** The jobs list: one request serves the rows, the people names, the hours and the numbers on the tabs. */
export const useJobs = (stage?: string, view?: string, who: { pm_id?: string; fab_manager_id?: string } = {}) =>
	useQuery({
		queryKey: ['jobs', stage ?? 'all', view ?? 'all', who.pm_id ?? '', who.fab_manager_id ?? ''],
		queryFn: () =>
			api<{ items: Job[]; count: number; total?: number; truncated?: boolean; counts?: JobTabCounts }>(
				'/jobs' + [stage && `stage=${encodeURIComponent(stage)}`, view && view !== 'all' && `view=${view}`, who.pm_id && `pm_id=${who.pm_id}`, who.fab_manager_id && `fab_manager_id=${who.fab_manager_id}`].filter(Boolean).reduce<string>((s, p, i) => s + (i ? '&' : '?') + p, ''),
			),
		staleTime: 30_000,
	});

export const useJob = (id: string | undefined) =>
	useQuery({
		queryKey: ['job', id],
		queryFn: () => api<JobDetailResponse>(`/jobs/${id}`),
		enabled: !!id,
		staleTime: 30_000,
	});

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export const useCreateTask = (jobId: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: { task_type: string; name: string; kind?: string; scheduled_date?: string; required_finish?: string; quoted_hours?: number; proposed_hours?: number; description?: string; site_id?: string; sign_group_id?: string; cost_type?: 'Fab' | 'Parent'; spec?: Record<string, string | number>; crew?: { person_id: string; role: 'lead' | 'member' }[] }) => api('/jobs/' + jobId + '/tasks', json('POST', input)),
		onSuccess: () => qc.invalidateQueries({ queryKey: ['job', jobId] }),
	});
};

/** Move a task to another stage. Refreshes the job so progress and allowed actions update. */
export const useTransitionTask = (jobId: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (v: { taskId: string; to: string; comment?: string; ohs?: 'Yes' | 'No'; management_review?: boolean }) => {
			const { taskId, ...body } = v;
			return api('/tasks/' + taskId + '/transition', json('POST', body));
		},
		// The task page reads ['task', id]; without it the page kept the old stage after a move. Only queries on screen refetch.
		onSuccess: (_r, v) => {
			qc.invalidateQueries({ queryKey: ['task', v.taskId] });
			qc.invalidateQueries({ queryKey: ['job', jobId] });
			qc.invalidateQueries({ queryKey: ['jobs'] });
			qc.invalidateQueries({ queryKey: ['dash-tasks'] });
		},
	});
};

export const useTask = (id: string | undefined) =>
	useQuery({ queryKey: ['task', id], queryFn: () => api<TaskDetailResponse>('/tasks/' + id), enabled: !!id, staleTime: 15_000 });

export const useTaskChecklists = (taskId: string | undefined) =>
	useQuery({
		queryKey: ['task-checklists', taskId],
		queryFn: () => api<{ items: ChecklistListItem[] }>('/tasks/' + taskId + '/checklists'),
		enabled: !!taskId,
	});

export const useChecklist = (id: string | undefined) =>
	useQuery({ queryKey: ['checklist', id], queryFn: () => api<ChecklistView>('/checklists/' + id), enabled: !!id });

export const useStartChecklist = (taskId: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (phase: 'pre' | 'post') => api<ChecklistView>('/tasks/' + taskId + '/checklists', json('POST', { phase })),
		onSuccess: () => qc.invalidateQueries({ queryKey: ['task-checklists', taskId] }),
	});
};

export const useSaveAnswers = (id: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (answers: Record<string, string | number | null>) =>
			api<ChecklistView>('/checklists/' + id + '/answers', json('PATCH', { answers })),
		onSuccess: (data) => qc.setQueryData(['checklist', id], data),
	});
};

export interface ShiftInput {
	work_date: string;
	start: string;
	end: string;
	break_minutes: number;
	unbilled_hours: number;
}

export const useCompleteChecklist = (id: string, taskId: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (shift: ShiftInput | Record<string, never>) => api<ChecklistView>('/checklists/' + id + '/complete', json('POST', shift)),
		onSuccess: (data) => {
			qc.setQueryData(['checklist', id], data);
			qc.invalidateQueries({ queryKey: ['task-checklists', taskId] });
			qc.invalidateQueries({ queryKey: ['task', taskId] });
		},
	});
};

/** Every issue the person may see, in one request (up to 300); the page filters and counts them in memory. */
export const useIssues = (status?: string) =>
	useQuery({
		queryKey: ['issues', status ?? 'all'],
		queryFn: () => api<{ items: Issue[]; count: number }>('/issues?limit=300' + (status ? '&status=' + encodeURIComponent(status) : '')),
		staleTime: 15_000,
	});

export interface IssueInput {
	subject: string;
	description?: string;
	issue_priority?: string;
	department?: string;
	task_id?: string;
	site_id?: string;
	billboard_site?: string;
	billboard_face?: string;
	review_needed?: string;
}
export const useCreateIssue = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: IssueInput) => api('/issues', json('POST', input)),
		onSuccess: () => qc.invalidateQueries({ queryKey: ['issues'] }),
	});
};

export type IssuePatch = Partial<{ issue_status: string; issue_priority: string; assigned_to_id: string | null; owner_id: string | null; department: string; description: string; next_step: string; work_completed: string; due_date: string | null; billboard_site: string; billboard_face: string; review_needed: string; subject: string; site_id: string | null; ds_extra: Record<string, unknown>; expected: Record<string, unknown> }>;
/** One issue with its DS-only fields (the list leaves them out): the Creator Issues form opens with this. */
export const useIssue = (id: string | undefined) =>
	useQuery({ queryKey: ['issue', id], queryFn: () => api<{ issue: Issue & { ds?: Record<string, unknown> }; nextStatuses: string[] }>('/issues/' + id), enabled: !!id });
export const useUpdateIssue = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (v: { id: string; patch: IssuePatch }) => api('/issues/' + v.id, json('PATCH', v.patch)),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ['issues'] });
			void qc.invalidateQueries({ queryKey: ['issue'] });
			void qc.invalidateQueries({ queryKey: ['issue-history'] });
		},
	});
};
export const useSwms = (id: string | undefined) =>
	useQuery({ queryKey: ['swms', id], queryFn: () => api<{ swms: SwmsView; taskId?: string | null; contacts?: SwmsContacts }>('/swms/' + id), enabled: !!id });
/** DS SWMS contact fields, from the people's records (sent with GET /swms/:id only). */
export interface SwmsContact { name: string; email: string; phone: string }
export interface SwmsContacts { workManager: SwmsContact | null; teamLeader: SwmsContact | null }

/** Sign, declare or edit a SWMS. Every action returns the fresh statement, which replaces the cached one. */
export const useSwmsAction = (id: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (v: { path: '' | '/sign' | '/declare' | '/advance'; method: 'PATCH' | 'POST'; body?: unknown }) =>
			api<{ swms: SwmsView }>('/swms/' + id + v.path, json(v.method, v.body)),
		// Actions return the statement only; keep the contacts the first read brought.
		onSuccess: (data) => qc.setQueryData(['swms', id], (old: { contacts?: SwmsContacts } | undefined) => ({ ...old, ...data })),
	});
};

export const useFiles = (entityType: string, entityId: string) =>
	useQuery({
		queryKey: ['files', entityType, entityId],
		queryFn: () => api<{ items: FileItem[] }>('/files?entity_type=' + entityType + '&entity_id=' + entityId),
	});

/**
 * Three steps: ask the server for a short-lived upload link, send the file straight to storage
 * (it never passes through our server), then tell the server it finished.
 */
export const useUploadFile = (entityType: string, entityId: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: async (file: File) => {
			const slot = await api<{ file: FileItem; uploadUrl: string; headers: Record<string, string> }>(
				'/files/upload-url',
				json('POST', { entity_type: entityType, entity_id: entityId, file_name: file.name, mime_type: file.type, size_bytes: file.size }),
			);
			const put = await fetch(slot.uploadUrl, { method: 'PUT', headers: slot.headers, body: file });
			if (!put.ok) throw new Error('The upload did not finish (' + put.status + '). Please try again.');
			return api<{ file: FileItem }>('/files/' + slot.file.id + '/confirm', json('POST'));
		},
		onSuccess: () => qc.invalidateQueries({ queryKey: ['files', entityType, entityId] }),
	});
};

export const getDownloadUrl = (id: string) => api<{ url: string; name: string }>('/files/' + id + '/download-url');

export const useDashboard = () =>
	useQuery({ queryKey: ['dashboard'], queryFn: () => api<DashboardData>('/dashboard'), staleTime: 30_000 });

export const useCalendar = (from: string, to: string) =>
	useQuery({
		queryKey: ['calendar', from, to],
		queryFn: () => api<{ items: CalendarItem[] }>('/calendar?from=' + from + '&to=' + to),
		staleTime: 30_000,
	});

export const useFabVariance = () =>
	useQuery({ queryKey: ['fab-variance'], queryFn: () => api<FabVariance>('/reports/fab-variance'), staleTime: 60_000 });

/** The change history of one equipment item, fetched only while its edit form is open. */
export const useEquipmentHistory = (id: string | null) =>
	useQuery({ queryKey: ['equipment-history', id], queryFn: () => api<{ items: EquipmentChange[] }>('/equipment/' + id + '/history'), enabled: !!id, staleTime: 30_000 });

export const usePeople = (enabled: boolean) =>
	useQuery({ queryKey: ['people'], queryFn: () => api<{ items: Person[] }>('/people?limit=300'), enabled, staleTime: 60_000 });

export const useComplianceTypes = () =>
	useQuery({ queryKey: ['compliance-types'], queryFn: () => api<{ items: ComplianceType[] }>('/compliance/types'), staleTime: 5 * 60_000 });

export const useComplianceItems = (status?: string, enabled = true) =>
	useQuery({
		enabled,
		queryKey: ['compliance', status ?? 'all'],
		queryFn: () => api<{ items: ComplianceItem[] }>('/compliance' + (status ? '?status=' + encodeURIComponent(status) : '')),
		staleTime: 30_000,
	});

export const useUpdateCompliance = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (v: { id: string; reference_no?: string; issue_date?: string | null; expiry_date?: string | null; is_active?: boolean; do_not_contact?: { worker?: boolean; managers?: boolean }; ds_extra?: ComplianceDsPatch }) => {
			const { id, ...patch } = v;
			return api('/compliance/' + id, json('PATCH', patch));
		},
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ['compliance'] });
			void qc.invalidateQueries({ queryKey: ['person-compliance'] });
		},
	});
};

export const useCreateCompliance = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: { person_id?: string; company_id?: string; type_id: string; reference_no?: string; issue_date?: string; expiry_date?: string; ds_extra?: ComplianceDsPatch }) => api('/compliance', json('POST', input)),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ['compliance'] });
			void qc.invalidateQueries({ queryKey: ['person-compliance'] });
		},
	});
};

// Equipment, chemicals, workshop locations, devices
const useList = <T,>(key: string, path: string, enabled = true) =>
	useQuery({ queryKey: [key], queryFn: () => api<{ items: T[] }>(path), enabled, staleTime: 30_000 });
export const useEquipment = (enabled = true) => useList<EquipmentItem>('equipment', '/equipment?limit=300', enabled);
export const useChemicals = () => useList<ChemicalItem>('chemicals', '/chemicals?limit=300');
export const useLocations = () => useList<WorkshopLocation>('locations', '/locations');
export const useDevices = (enabled: boolean) => useList<DeviceItem>('devices', '/devices?limit=300', enabled);

/** One mutation helper for the register screens: send, then refresh the lists it affects. */
export const useRegisterWrite = (invalidate: string[]) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ method, path, body }: { method: 'POST' | 'PATCH' | 'DELETE'; path: string; body?: unknown }) => api(path, method === 'DELETE' ? { method } : json(method, body ?? {})),
		onSuccess: () => invalidate.forEach((k) => qc.invalidateQueries({ queryKey: [k] })),
	});
};

// Admin: permission matrix and outbox
export const useAuthz = () =>
	useQuery({ queryKey: ['authz'], queryFn: () => api<{ matrix: Matrix; customised: boolean; version: number }>('/admin/authz') });

export const useSaveAuthz = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (matrix: Matrix) => api('/admin/authz', json('PUT', { matrix })),
		onSuccess: () => qc.invalidateQueries({ queryKey: ['authz'] }),
	});
};

export const useOutbox = (status: string) =>
	useQuery({ queryKey: ['outbox', status], queryFn: () => api<{ items: OutboxItem[] }>('/admin/outbox' + (status ? '?status=' + status : '')) });

export const useRetryOutbox = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => api('/admin/outbox/' + id + '/retry', json('POST')),
		onSuccess: () => qc.invalidateQueries({ queryKey: ['outbox'] }),
	});
};

// Companies, sites, signs
export const useCompanies = (enabled = true) => useList<CompanyItem>('companies', '/companies?limit=300', enabled);
export const useSites = (enabled = true) => useList<SiteItem>('sites', '/sites?limit=300', enabled);
export const useSigns = (jobId: string) =>
	useQuery({ queryKey: ['signs', jobId], queryFn: () => api<{ items: SignItem[] }>('/jobs/' + jobId + '/signs'), enabled: !!jobId, staleTime: 30_000 });

/** Checks the Zoho connections on demand (two small reads at Zoho). Never runs by itself. */
export const useCheckIntegrations = () => useMutation({ mutationFn: () => api<IntegrationStatus>('/admin/integrations') });

// Quotes pulled from the CRM, saved as the job's sign groups
export const useSignGroups = (jobId: string) =>
	useQuery({ queryKey: ['sign-groups', jobId], queryFn: () => api<{ items: SignGroup[] }>('/jobs/' + jobId + '/sign-groups'), enabled: !!jobId, staleTime: 60_000 });

export const useSyncQuotes = (jobId: string) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: () => api<{ found: number; created: number; updated: number; unchanged: number }>('/jobs/' + jobId + '/sync-quotes', json('POST')),
		onSuccess: () => qc.invalidateQueries({ queryKey: ['sign-groups', jobId] }),
	});
};

/** Ask the CRM for newly won deals and make jobs for them (the same thing the hourly job does). */
/** Admins: pull devices and their last locations from ManageEngine MDM now (the scheduled job does the same). */
export const useSyncMdm = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: () => api<MdmSyncResult>('/admin/mdm/sync', json('POST')),
		onSuccess: () => qc.invalidateQueries({ queryKey: ['devices'] }),
	});
};

export const usePullWonDeals = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: () => api<{ ran: boolean; reason?: string; changedDeals?: number; wonDeals?: number; created?: number; alreadyHadJob?: number; failed?: number }>('/admin/crm/pull-won-deals', json('POST')),
		onSuccess: () => qc.invalidateQueries({ queryKey: ['jobs'] }),
	});
};
