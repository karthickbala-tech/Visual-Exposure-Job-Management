import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Download, Plus } from 'lucide-react';
import { useAddShift, useBookableTasks, useHoursNotFilled, usePayPeriodHours, useWeeklyHours } from '../api/more';
import { useMe } from '../api/queries';
import { useToast } from '../components/toast';
import { useConfirm } from '../components/Messages';
import { Dialog } from '../components/Dialog';
import type { HourCell, HoursReport, HoursRow, PaySplit } from '../api/more';
import { Card, Kpi, PageHeader } from '../components/ui';
import { ListToolbarButtons } from '../components/ListToolbar';
import { GridStatusBar, ResizableGrid, RowHeightPicker, useGridLayout } from '../components/GridKit';
import type { GridColumn, GridLayout } from '../components/GridKit';
import { splitPayHours } from '../lib/payRules';
import { todayIso } from '../lib/dates';

// The DS Employee_Hours labels (docs/DS_COMPARISON.md, section 19.6). Design and Other are app types the DS form did not have.
const COLS: { key: keyof HourCell; label: string }[] = [
	{ key: 'fab', label: 'Fab Hours' },
	{ key: 'install', label: 'Install Hours' },
	{ key: 'workshop', label: 'Workshop Hours' },
	{ key: 'design', label: 'Design Hours' },
	{ key: 'other', label: 'Other Hours' },
	{ key: 'unbilled', label: 'Total Unbilled Hours' },
];
const hrs = (n: number | undefined) => (n ? (Math.round(n * 100) / 100).toString() : '-');
const shift = (iso: string, days: number) => {
	const d = new Date(iso + 'T00:00:00Z');
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
};
const dayLabel = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * The pay split (FSD pay rules): hours at single time, x1.5 and x2, as worked out from each shift's start and end time when it
 * was saved. Hours booked as a plain number have no times, so they cannot be split and are shown apart.
 */
const PAY_COLS: { key: keyof PaySplit; label: string }[] = [
	{ key: 'single', label: 'Single Time (hrs)' },
	{ key: 'x1_5', label: 'Time & Half (hrs)' },
	{ key: 'x2', label: 'Double Time (hrs)' },
	{ key: 'noTimes', label: 'No times' },
];

/** Widths of the columns. Every per-day column shares the `day` width, since their keys change with the period. */
const WIDTHS: Record<string, number> = { single: 150, x1_5: 150, x2: 160, noTimes: 120, day: 120, person: 200, fab: 120, install: 130, workshop: 150, design: 130, other: 130, unbilled: 190, total: 160, final: 170, labour: 140 };
const DAY_WIDTH = 120;

/** The table's columns for this period: the days (a week only), the types (a week shows only Unbilled), the total and the labour cost. */
function columnsFor(days: string[], perDay: boolean, money: boolean): GridColumn<HoursRow>[] {
	const types = perDay ? COLS.filter((c) => c.key === 'unbilled') : COLS; // a week shows the days; the types are in the tiles below
	return [
		{ key: 'person', label: 'Workers', width: WIDTHS.person ?? 200, cell: (r) => <strong>{r.name || 'Person ' + r.personId}</strong> },
		...(perDay ? days.map((d): GridColumn<HoursRow> => ({ key: `day:${d}`, label: dayLabel(d), width: WIDTHS.day, widthKey: 'day', right: true, cell: (r) => hrs(r.days[d] ? sumWorked(r.days[d]) : 0) })) : []),
		...types.map((c): GridColumn<HoursRow> => ({ key: c.key, label: c.label, width: WIDTHS[c.key] ?? DAY_WIDTH, right: true, cell: (r) => hrs(r.totals[c.key]) })),
		...(perDay ? [{ key: 'total', label: 'Total Work Hours', width: WIDTHS.total ?? 110, right: true, cell: (r: HoursRow) => hrs(sumWorked(r.totals)) }] : []),
		{ key: 'final', label: 'Total Billed Hours', width: WIDTHS.final ?? 110, right: true, cell: (r: HoursRow) => hrs(finalOf(r.totals)) },
		...PAY_COLS.map((c): GridColumn<HoursRow> => ({ key: c.key, label: c.label, width: WIDTHS[c.key] ?? DAY_WIDTH, right: true, cell: (r) => hrs(r.pay?.[c.key]) })),
		...(money ? [{ key: 'labour', label: 'Labour cost', width: WIDTHS.labour ?? 140, right: true, cell: (r: HoursRow) => (r.labourCost !== undefined ? `$${r.labourCost.toFixed(2)}` : '-') }] : []),
	];
}

/** The totals row: one cell per column, in the same order as columnsFor. */
function totalsFor(report: HoursReport, perDay: boolean, money: boolean): ReactNode[] {
	const types = perDay ? COLS.filter((c) => c.key === 'unbilled') : COLS;
	return [
		<strong key="label">Total</strong>,
		...(perDay ? (report.days ?? []).map((d) => hrs(report.rows.reduce((n, r) => n + (r.days[d] ? sumWorked(r.days[d]) : 0), 0))) : []),
		...types.map((c) => hrs(report.totals[c.key])),
		...(perDay ? [hrs(sumWorked(report.totals))] : []),
		hrs(finalOf(report.totals)),
		...PAY_COLS.map((c) => hrs(report.pay?.[c.key])),
		...(money ? [''] : []),
	];
}

function Table({ report, perDay, grid }: { report: HoursReport; perDay: boolean; grid: GridLayout }) {
	const money = report.rows.some((r) => r.labourCost !== undefined);
	if (report.rows.length === 0) return <p className="table-empty">No hours were booked in this period.</p>;
	return (
		<ResizableGrid
			layout={grid}
			label="Hours by person"
			columns={columnsFor(report.days ?? [], perDay, money)}
			rows={report.rows}
			rowKey={(r) => r.personId}
			footer={totalsFor(report, perDay, money)}
		/>
	);
}
const sumWorked = (c: HourCell) => c.fab + c.install + c.workshop + c.design + c.other;
/** Final = hours worked minus unbilled hours. The server sends it; older responses without it are worked out the same way. */
const finalOf = (c: HourCell) => c.final ?? Math.max(0, Math.round((sumWorked(c) - c.unbilled) * 100) / 100);

/** CSV with one line per person: the days (when shown), the types, the total and the final hours. Cells that start like a formula are neutralised. */
function downloadCsv(report: HoursReport, name: string) {
	const cell = (v: string | number) => {
		let t = String(v);
		if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
		return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
	};
	const days = report.days ?? [];
	const head = ['Workers', ...days, ...COLS.map((c) => c.label), 'Total Work Hours', 'Total Billed Hours', ...PAY_COLS.map((c) => c.label)];
	const lines = report.rows.map((r) => [r.name || r.personId, ...days.map((d) => (r.days[d] ? sumWorked(r.days[d]) : 0)), ...COLS.map((c) => r.totals[c.key] ?? 0), sumWorked(r.totals), finalOf(r.totals), ...PAY_COLS.map((c) => r.pay?.[c.key] ?? 0)]);
	const csv = [head, ...lines].map((l) => l.map(cell).join(',')).join('\r\n');
	const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
	const a = document.createElement('a');
	a.href = url;
	a.download = name;
	a.click();
	URL.revokeObjectURL(url);
}

/**
 * Add a past shift: a task, a day, and either hours or a start and end time. Over 14 hours asks to confirm; over 16 is refused
 * (the server enforces it too). With times, the split into single, time and a half and double is shown before saving.
 */
function ShiftForm({ onClose }: { onClose: () => void }) {
	const tasks = useBookableTasks(true);
	const confirm = useConfirm();
	const add = useAddShift();
	const { notify } = useToast();
	const me = useMe();
	// A manager (task edit for all) can book for anyone on the task's crew; everyone else books their own hours (as the server).
	const forOthers = !!me.data?.permissions.assignPeople;
	const myId = me.data?.person?.ROWID ? String(me.data.person.ROWID) : '';
	const [f, setF] = useState({ taskId: '', personId: '', date: todayIso(), hours: '', unbilled: '', start: '', end: '', brk: '' });
	const crewOf = (taskId: string) => (tasks.data?.items ?? []).find((t) => t.ROWID === taskId)?.crew ?? [];
	const crew = crewOf(f.taskId);
	const h = Number(f.hours);
	const u = f.unbilled ? Number(f.unbilled) : 0;
	// A start and end time replace the hours box; the server splits them into single, time and a half, and double.
	const byTimes = !!f.start && !!f.end;
	const split = byTimes ? splitPayHours(f.date, f.start, f.end, f.brk ? Number(f.brk) : 0) : null;
	const pay = split && !('error' in split) ? split : null;
	const timesProblem = !!f.start !== !!f.end ? 'Give both the start and the end time.' : split && 'error' in split ? split.error : '';
	// Hours worked: the typed hours, or the length of the timed shift less the break.
	const worked = byTimes ? (pay ? pay.total : 0) : h;
	const problem = f.date > todayIso() ? 'Choose a day that has already happened.'
		: !byTimes && !f.hours ? ''
		: !byTimes && h < 0.25 ? 'Enter at least 0.25 hours.'
		: byTimes && !pay ? ''
		: worked > 16 ? 'A shift cannot be longer than 16 hours.'
		: u > worked ? 'Unbilled hours cannot be more than the hours worked.' : '';
	return (
		<Dialog title="Add shift (Staff Timesheet)" onClose={onClose}>
		<form
			className="inline-form"
			onSubmit={async (e) => {
				e.preventDefault();
				if (worked > 14 && !(await confirm({ message: `${worked} hours is a very long shift. Save it anyway?`, confirmLabel: 'Save shift' }))) return;
				add.mutate(
					{ taskId: f.taskId, person_id: forOthers ? f.personId : undefined, work_date: f.date, ...(byTimes ? { start_time: f.start, end_time: f.end, break_minutes: f.brk ? Number(f.brk) : undefined } : { hours: h }), unbilled_hours: u || undefined },
					{ onSuccess: () => { notify('Shift added'); onClose(); }, onError: (er) => notify(er instanceof Error ? er.message : 'Could not add the shift', 'error') },
				);
			}}
		>
			<label style={{ flex: '2 1 260px' }}>
				<span className="toolbar__label">Task *</span>
				<select value={f.taskId} required onChange={(e) => { const c = crewOf(e.target.value); setF({ ...f, taskId: e.target.value, personId: c.some((p) => p.personId === myId) ? myId : c.length === 1 ? c[0].personId : '' }); }}>
					<option value="">{tasks.isPending ? 'Loading…' : 'Choose a task…'}</option>
					{(tasks.data?.items ?? []).filter((t) => !['Completed', 'Approved & Completed', 'Complete - Not Used', 'Cancelled'].includes(t.stage)).map((t) => <option key={t.ROWID} value={t.ROWID}>{(t.job_name ? t.job_name + ': ' : '') + t.name}</option>)}
				</select>
			</label>
			{forOthers && (
				<label style={{ flex: '1 1 180px' }}>
					<span className="toolbar__label">Person *</span>
					<select value={f.personId} required disabled={!f.taskId || crew.length === 0} onChange={(e) => setF({ ...f, personId: e.target.value })}>
						<option value="">{!f.taskId ? 'Choose the task first' : crew.length ? 'Choose a person…' : 'Nobody is on this task'}</option>
						{crew.map((p) => <option key={p.personId} value={p.personId}>{(p.name || 'Unnamed') + (p.role === 'lead' ? ' (team leader)' : '')}</option>)}
					</select>
				</label>
			)}
			<label style={{ flex: '0 1 160px' }}><span className="toolbar__label">Work Date *</span><input type="date" max={todayIso()} value={f.date} required onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
			<label style={{ flex: '0 1 120px' }}><span className="toolbar__label">Start Time</span><input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
			<label style={{ flex: '0 1 120px' }}><span className="toolbar__label">End Time</span><input type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
			<label style={{ flex: '0 1 120px' }}><span className="toolbar__label">Break Minutes</span><input type="number" min="0" max="600" step="5" value={f.brk} onChange={(e) => setF({ ...f, brk: e.target.value })} /></label>
			<label style={{ flex: '0 1 120px' }}><span className="toolbar__label">Single Time (hrs)</span><input readOnly tabIndex={-1} value={pay ? pay.single : ''} placeholder="From the times" /></label>
			<label style={{ flex: '0 1 120px' }}><span className="toolbar__label">Time &amp; Half (hrs)</span><input readOnly tabIndex={-1} value={pay ? pay.x1_5 : ''} placeholder="From the times" /></label>
			<label style={{ flex: '0 1 120px' }}><span className="toolbar__label">Double Time (hrs)</span><input readOnly tabIndex={-1} value={pay ? pay.x2 : ''} placeholder="From the times" /></label>
			<label style={{ flex: '0 1 120px' }}><span className="toolbar__label">Total Hours{byTimes ? '' : ' *'}</span><input type="number" step="0.25" min="0.25" max="16" value={byTimes ? (pay ? String(pay.total) : '') : f.hours} required={!byTimes} disabled={byTimes} onChange={(e) => setF({ ...f, hours: e.target.value })} /></label>
			<label style={{ flex: '0 1 120px' }}><span className="toolbar__label">Unbilled Hours</span><input type="number" step="0.25" min="0" value={f.unbilled} onChange={(e) => setF({ ...f, unbilled: e.target.value })} /></label>
			<button className="btn" disabled={add.isPending || !f.taskId || (forOthers && !f.personId) || (!f.hours && !byTimes) || !!problem || !!timesProblem}>{add.isPending ? 'Saving…' : 'Add shift'}</button>
			<button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
			{add.isError && <p role="alert" style={{ flexBasis: '100%', margin: 0 }}>{add.error instanceof Error ? add.error.message : 'Could not add the shift.'}</p>}
			{pay && !problem && (
				<p className="sr-only" role="status">
					{pay.total} h worked: {pay.single} h single, {pay.x1_5} h time and a half, {pay.x2} h double.
				</p>
			)}
			{(problem || timesProblem) && <p role="alert">{timesProblem || problem}</p>}
		</form>
		</Dialog>
	);
}

/** Hours: one week at a time (Monday to Sunday), or the pay period. Crew see their own; managers see everyone. */
export function Hours() {
	// ?view=this or ?view=last opens a pay period (the Install Coordinator dashboard's buttons, FSD 5.12 / HRS-3).
	const [params] = useSearchParams();
	const [view, setView] = useState<'week' | 'eight' | 'this' | 'last'>(() => (params.get('view') === 'this' || params.get('view') === 'last' ? (params.get('view') as 'this' | 'last') : 'week'));
	const [adding, setAdding] = useState(false);
	const [week, setWeek] = useState<string | undefined>(undefined);
	const grid = useGridLayout('ve.grid.hours', WIDTHS);
	const eight = useMemo(() => ({ from: shift(todayIso(), -7), to: todayIso() }), []);
	const weekly = useWeeklyHours(view === 'eight' ? undefined : week, view === 'eight' ? eight : undefined, view === 'week' || view === 'eight'); // not in the pay-period views
	const period = usePayPeriodHours(view === 'last' ? 'last' : 'this', view === 'this' || view === 'last');
	const missing = useHoursNotFilled();
	const active = view === 'week' || view === 'eight' ? weekly : period;
	const perDay = view === 'week' || view === 'eight';
	const start = weekly.data?.weekStart;

	return (
		<>
			<PageHeader eyebrow="Time" title="Hours" subtitle="Worked hours by person, taken from the post-job checklists and booked time.">
				<ListToolbarButtons
					viewOptions={(
						<>
							<p className="filter-pop__title">Row height</p>
							<RowHeightPicker value={grid.rows} onChange={grid.setRows} />
							<div className="filter-pop__actions">
								<button type="button" className="btn btn-ghost btn-sm" onClick={grid.reset}>Reset widths</button>
							</div>
						</>
					)}
				/>
				{!adding && <button className="btn" onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> Add a past shift</button>}
			</PageHeader>

			{missing.isSuccess && missing.data.total > 0 && (
				<div className="attention" role="status">
					<strong className="num">{missing.data.total}</strong> Hours not filled in
					<span className="muted">{missing.data.workshop} workshop, {missing.data.other} other past fab tasks</span>
				</div>
			)}

			<Card flush>
				{adding && <ShiftForm onClose={() => setAdding(false)} />}
				<div className="cal-toolbar">
					<div className="segmented" role="group" aria-label="Period">
						<button className={view === 'week' ? 'on' : ''} aria-pressed={view === 'week'} onClick={() => setView('week')}>Week</button>
						<button className={view === 'eight' ? 'on' : ''} aria-pressed={view === 'eight'} onClick={() => setView('eight')}>Last 8 days</button>
						<button className={view === 'this' ? 'on' : ''} aria-pressed={view === 'this'} onClick={() => setView('this')}>This pay period</button>
						<button className={view === 'last' ? 'on' : ''} aria-pressed={view === 'last'} onClick={() => setView('last')}>Last pay period</button>
					</div>
					{view === 'week' && start && (
						<div className="cal-nav">
							<button className="icon-btn" aria-label="Previous week" onClick={() => setWeek(shift(start, -7))}><ChevronLeft size={18} /></button>
							<span className="cal-label">{dayLabel(start)} to {dayLabel(shift(start, 6))}</span>
							<button className="icon-btn" aria-label="Next week" onClick={() => setWeek(shift(start, 7))}><ChevronRight size={18} /></button>
						</div>
					)}
					{view === 'eight' && <span className="cal-label">{dayLabel(eight.from)} to {dayLabel(eight.to)}</span>}
					{(view === 'this' || view === 'last') && period.data?.period && <span className="cal-label">{period.data.period.start} to {period.data.period.end}</span>}
					{active.isSuccess && active.data.rows.length > 0 && (
						<button className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }} onClick={() => downloadCsv(active.data, `hours-${view === 'week' ? start ?? 'week' : view}.csv`)}><Download size={14} aria-hidden="true" /> CSV</button>
					)}
				</div>
				{active.isPending && <p role="status" className="table-empty">Loading hours…</p>}
				{active.isError && <p role="alert">{active.error instanceof Error ? active.error.message : 'Could not load hours.'}</p>}
				{active.isSuccess && <Table report={active.data} perDay={perDay} grid={grid} />}
				{active.isSuccess && perDay && (
					<div className="kpis" style={{ padding: '16px 20px' }}>
						{COLS.filter((c) => c.key !== 'unbilled' && (active.data.totals[c.key] ?? 0) > 0).map((c) => <Kpi key={c.key} label={c.label} value={hrs(active.data.totals[c.key])} />)}
						<Kpi label="Final" note="Worked minus unbilled" value={hrs(finalOf(active.data.totals))} />
					</div>
				)}
				{active.isSuccess && active.data.truncated && <p className="table-empty">Only the first 300 entries are shown. Choose a shorter period.</p>}
				{active.isSuccess && <GridStatusBar text={`Showing ${active.data.rows.length} of ${active.data.rows.length}`} />}
			</Card>
		</>
	);
}
