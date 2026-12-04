import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthGate } from './auth/AuthGate';
import { ApiError } from './api/client';
import { Shell } from './components/Shell';
import { ThemeProvider } from './components/theme';
import { PrefsProvider } from './components/prefs';
import { Guard } from './components/Guard';
import { ROUTE_ROLES } from './navConfig';
import { Settings } from './pages/Settings';
import { ToastProvider } from './components/toast';
import { MessageProvider } from './components/Messages';
import { Home } from './pages/Home';
import { JobModule } from './components/JobModule';
import { Jobs } from './pages/Jobs';
import { NewJob } from './pages/NewJob';
import { EditJob } from './pages/EditJob';
import { IssueForm } from './pages/IssueForm';
import { NewIssue } from './pages/NewIssue';
import { NewPerson } from './pages/NewPerson';
import { JobDetail } from './pages/JobDetail';
import { TaskDetail } from './pages/TaskDetail';
import { TaskForm } from './pages/TaskForm';
import { ChecklistPage } from './pages/ChecklistPage';
import { Issues } from './pages/Issues';
import { Calendar } from './pages/Calendar';
import { Variance } from './pages/Variance';
import { People } from './pages/People';
import { Compliance } from './pages/Compliance';
import { Equipment } from './pages/Equipment';
import { Devices } from './pages/Devices';
import { Admin } from './pages/Admin';
import { Directory } from './pages/Directory';
import { Placeholder } from './pages/Placeholder';
import { Hours } from './pages/Hours';
import { PersonDetail } from './pages/PersonDetail';
import { TaskBoard } from './pages/TaskBoard';
import { ChecklistReport, SwmsList } from './pages/SwmsList';

const queryClient = new QueryClient({
	// Every request costs the Catalyst plan's small monthly allowance: no refetch on focus or reconnect, and a failed
	// request is retried once, never for a refusal (401, 403, 404, 400), which a retry cannot fix.
	defaultOptions: {
		queries: {
			refetchOnWindowFocus: false,
			refetchOnReconnect: false,
			retry: (count, error) => count < 1 && !(error instanceof ApiError && error.status < 500),
			// Data read in the last 30 seconds is reused when a page opens again, instead of asking the server every time.
			// Saves still refresh what they change straight away (each mutation invalidates its queries).
			staleTime: 30_000,
		},
	},
});

/** The app's routes. Add and edit screens (new job, edit job, raise an issue, add a person) are full pages. */
function AppRoutes() {
	return (
		<Routes>
						<Route element={<Shell />}>
							<Route index element={<Home />} />
							<Route path="jobs" element={<JobModule><Jobs /></JobModule>} />
							<Route path="jobs/new" element={<JobModule><NewJob /></JobModule>} />
							<Route path="jobs/:id/edit" element={<JobModule><EditJob /></JobModule>} />
							<Route path="jobs/:id" element={<JobModule><JobDetail /></JobModule>} />
							<Route path="issues" element={<Issues />} />
							<Route path="issues/new" element={<NewIssue />} />
							<Route path="issues/:id/edit" element={<IssueForm />} />
							<Route path="calendar" element={<Calendar />} />
							<Route path="variance" element={<Guard roles={ROUTE_ROLES.variance}><Variance /></Guard>} />
							<Route path="variance/:jobId" element={<Guard roles={ROUTE_ROLES.variance}><Variance /></Guard>} />
							<Route path="people" element={<Guard roles={ROUTE_ROLES.people}><People /></Guard>} />
							<Route path="people/new" element={<Guard roles={ROUTE_ROLES.people}><NewPerson /></Guard>} />
							<Route path="people/:id" element={<PersonDetail />} />
							<Route path="compliance" element={<Guard roles={ROUTE_ROLES.compliance}><Compliance /></Guard>} />
							<Route path="equipment" element={<Guard roles={ROUTE_ROLES.equipment}><Equipment /></Guard>} />
							<Route path="devices" element={<Guard roles={ROUTE_ROLES.devices}><Devices /></Guard>} />
							<Route path="settings" element={<Settings />} />
							<Route path="admin" element={<Guard roles={ROUTE_ROLES.admin}><Admin /></Guard>} />
							<Route path="directory" element={<Guard roles={ROUTE_ROLES.directory}><Directory /></Guard>} />
							<Route path="tasks" element={<JobModule><TaskBoard /></JobModule>} />
							<Route path="design" element={<Navigate to="/tasks?type=design" replace />} />
							<Route path="fabrication" element={<Navigate to="/tasks" replace />} />
							<Route path="installation" element={<Navigate to="/tasks?type=install" replace />} />
							<Route path="hours" element={<Guard roles={ROUTE_ROLES.hours}><Hours /></Guard>} />
							<Route path="swms" element={<Guard roles={ROUTE_ROLES.swms}><SwmsList /></Guard>} />
							<Route path="reports/checklists" element={<Guard roles={ROUTE_ROLES.checklists}><ChecklistReport /></Guard>} />
							<Route path="tasks/:id" element={<JobModule><TaskDetail /></JobModule>} />
							<Route path="tasks/:id/edit" element={<JobModule><TaskForm /></JobModule>} />
							<Route path="checklists/:id" element={<ChecklistPage />} />
							<Route path="*" element={<Placeholder title="Page not found" />} />
						</Route>
	
		</Routes>
	);
}

/**
 * HashRouter: Catalyst client hosting serves one index.html, so hash URLs
 * (/app/#/jobs) refresh and deep-link without any server rewrite rules.
 */
export default function App() {
	return (
		<ThemeProvider>
		<PrefsProvider>
		<QueryClientProvider client={queryClient}>
			<ToastProvider>
			<MessageProvider>
			<AuthGate>
				<HashRouter>
					<AppRoutes />
				</HashRouter>
			</AuthGate>
			</MessageProvider>
			</ToastProvider>
		</QueryClientProvider>
		</PrefsProvider>
		</ThemeProvider>
	);
}
