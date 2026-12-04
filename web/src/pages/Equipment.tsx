import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Plus } from 'lucide-react';
import { useChemicals, useEquipment, useEquipmentHistory, useLocations, useMe, usePeople, useRegisterWrite } from '../api/queries';
import type { ChemicalItem, EquipmentItem, WorkshopLocation } from '../api/types';
import { Chip } from '../components/Chip';
import { Dialog } from '../components/Dialog';
import { useConfirm } from '../components/Messages';
import { useToast } from '../components/toast';
import { Card, PageHeader, fmtDate } from '../components/ui';
import { ListToolbar, ListToolbarButtons, PanelSection } from '../components/ListToolbar';
import type { ActiveChip } from '../components/ListToolbar';
import { GridStatusBar, ResizableGrid, RowHeightPicker, gridWidths, useGridLayout } from '../components/GridKit';
import type { GridColumn, GridLayout } from '../components/GridKit';

type Tab = 'equipment' | 'chemicals' | 'locations';
const TABS: { id: Tab; label: string }[] = [
	{ id: 'equipment', label: 'Equipment' },
	{ id: 'chemicals', label: 'Chemicals' },
	{ id: 'locations', label: 'Workshop locations' },
];

type EqView = 'all' | 'service' | 'off' | 'overdue';
const EQ_VIEWS: { key: EqView; label: string }[] = [
	{ key: 'all', label: 'All' },
	{ key: 'service', label: 'In service' },
	{ key: 'off', label: 'Off hire' },
	{ key: 'overdue', label: 'Overdue' },
];
/** The search and filter values of the equipment list. The panel edits a draft; Search applies it. */
interface EqFilter { view: EqView; text: string; kind: string }
const EQ_EMPTY: EqFilter = { view: 'all', text: '', kind: '' };
type EqQuery = ReturnType<typeof useEquipment>;

const EQ_COLUMNS: GridColumn<EquipmentItem>[] = [
	{ key: 'code', label: 'Code', width: 110, cell: (e) => <span className="num">{e.code}</span> },
	{ key: 'name', label: 'Name', width: 260, cell: (e) => (
		<>
			<strong>{e.name}</strong>
			{e.type && <div className="muted">{e.type}</div>}
		</>
	) },
	{ key: 'location', label: 'Location', width: 170, cell: (e) => e.locationName ?? '-' },
	{ key: 'status', label: 'Status', width: 150, cell: (e) => <Chip status={e.status} /> },
	{ key: 'last', label: 'Last checked', width: 140, cell: (e) => fmtDate(e.lastChecked) },
	{ key: 'every', label: 'Every', width: 110, right: true, cell: (e) => (e.frequencyDays ? `${e.frequencyDays} days` : '-') },
	{ key: 'next', label: 'Next check', width: 220, cell: (e) => (
		<>
			{fmtDate(e.nextDue)}
			{e.overdue && <span className="chip chip-red" style={{ marginLeft: 8 }}>{e.daysOverdue} days overdue</span>}
		</>
	) },
];
const EQ_ACTION_WIDTH = 230; // "Checked today" and Edit
const EQ_WIDTHS = gridWidths([...EQ_COLUMNS, { key: 'action', width: EQ_ACTION_WIDTH }]);

const CHEM_COLUMNS: GridColumn<ChemicalItem>[] = [
	{ key: 'name', label: 'Name', width: 260, cell: (c) => <strong>{c.name}</strong> },
	{ key: 'location', label: 'Location', width: 180, cell: (c) => c.locationName ?? '-' },
	{ key: 'supplier', label: 'Supplier', width: 180, cell: (c) => c.supplier || '-' },
	{ key: 'stock', label: 'Stock', width: 120, right: true, cell: (c) => (c.stock !== null && c.stock !== undefined ? `${c.stock}${c.unit ? ' ' + c.unit : ''}` : '-') },
	{ key: 'hazard', label: 'Hazard class', width: 170, cell: (c) => c.hazardClass || '-' },
	{ key: 'sds', label: 'Safety data sheet', width: 260, cell: (c) => (
		<>
			{c.sdsMissing ? <span className="chip chip-red">SDS missing</span> : <a href={c.sdsUrl} target="_blank" rel="noopener noreferrer">Open SDS</a>}
			{c.reviewDue && <span className="chip chip-amber" style={{ marginLeft: 8 }}>Review due</span>}
		</>
	) },
];
const CHEM_WIDTHS = gridWidths([...CHEM_COLUMNS, { key: 'edit', width: 90 }]);

/** Location columns: how many equipment items and chemicals are kept there, and Edit for managers. */
function locColumns(counts: { eq: Map<string, number>; chem: Map<string, number> | null }, onEdit: ((l: WorkshopLocation) => void) | null): GridColumn<WorkshopLocation>[] {
	return [
		{ key: 'name', label: 'Name', width: 300, cell: (l) => (
			<>
				<strong>{l.name}</strong>
				{l.description && <div className="muted">{l.description}</div>}
			</>
		) },
		{ key: 'supervisor', label: 'Area supervisor', width: 220, cell: (l) => l.supervisorName ?? '-' },
		{ key: 'eqCount', label: 'Equipment', width: 120, right: true, cell: (l) => counts.eq.get(l.id) ?? 0 },
		{ key: 'chemCount', label: 'Chemicals', width: 120, right: true, cell: (l) => (counts.chem ? counts.chem.get(l.id) ?? 0 : '…') },
		...(onEdit ? [{ key: 'edit', label: 'Actions', width: 90, cell: (l: WorkshopLocation) => <button type="button" className="btn btn-ghost btn-sm" onClick={() => onEdit(l)} aria-label={`Edit ${l.name}`}>Edit</button> }] : []),
	];
}
const LOC_WIDTHS = gridWidths(locColumns({ eq: new Map(), chem: new Map() }, () => undefined));
/** How many rows sit in each location. */
const countBy = (rows: { locationId: string | null }[]) => {
	const m = new Map<string, number>();
	for (const r of rows) if (r.locationId) m.set(r.locationId, (m.get(r.locationId) ?? 0) + 1);
	return m;
};

/** Equipment register, chemicals with safety data sheet (SDS) links, and workshop locations. */
export function Equipment() {
	const me = useMe();
	const canWrite = !!me.data?.permissions.addEquipment; // add: managers and second IC; the server decides for real
	const canEdit = canWrite || !!me.data?.permissions.editEquipment; // edit and mark checked: also workshop (Creator)
	const [tab, setTab] = useState<Tab>('equipment');
	const eq = useEquipment();
	const eqGrid = useGridLayout('ve.grid.equipment', EQ_WIDTHS);
	const chemGrid = useGridLayout('ve.grid.chemicals', CHEM_WIDTHS);
	const locGrid = useGridLayout('ve.grid.locations', LOC_WIDTHS);
	const [panelOpen, setPanelOpen] = useState(false);
	const [applied, setApplied] = useState<EqFilter>(EQ_EMPTY);
	const [draft, setDraft] = useState<EqFilter>(EQ_EMPTY);

	const items = useMemo(() => eq.data?.items ?? [], [eq.data]);
	const counts = { all: items.length, service: items.filter((e) => e.status === 'In service').length, off: items.filter((e) => e.status === 'Off hire').length, overdue: items.filter((e) => e.overdue).length };
	const types = [...new Set(items.map((e) => e.type).filter(Boolean))];
	const needle = applied.text.trim().toLowerCase();
	const shown = items.filter((e) => (applied.view === 'all' || (applied.view === 'service' && e.status === 'In service') || (applied.view === 'off' && e.status === 'Off hire') || (applied.view === 'overdue' && e.overdue)) && (!applied.kind || e.type === applied.kind) && (!needle || `${e.code} ${e.name} ${e.locationName ?? ''}`.toLowerCase().includes(needle)));

	const onEquipment = tab === 'equipment';
	const grid = tab === 'equipment' ? eqGrid : tab === 'chemicals' ? chemGrid : locGrid;
	const searchActive = onEquipment && (applied.view !== 'all' || !!needle || !!applied.kind);
	const openPanel = () => { setDraft(applied); setPanelOpen(true); };
	const applyPanel = () => { setApplied(draft); setPanelOpen(false); };
	const clearDraft = () => setDraft(EQ_EMPTY);
	const clearAll = () => setApplied(EQ_EMPTY);
	const chips: ActiveChip[] = onEquipment ? [
		...(applied.view !== 'all' ? [{ key: 'view', label: `View: ${EQ_VIEWS.find((v) => v.key === applied.view)?.label ?? applied.view}`, onRemove: () => setApplied({ ...applied, view: 'all' }) }] : []),
		...(needle ? [{ key: 'q', label: `Search "${applied.text.trim()}"`, onRemove: () => setApplied({ ...applied, text: '' }) }] : []),
		...(applied.kind ? [{ key: 'kind', label: `Type: ${applied.kind}`, onRemove: () => setApplied({ ...applied, kind: '' }) }] : []),
	] : [];

	const toolbar = (
		<ListToolbar
			label="Equipment list"
			searchOpen={panelOpen}
			panelTitle="Search equipment"
			onPanelClose={() => setPanelOpen(false)}
			onPanelApply={onEquipment ? applyPanel : undefined}
			onPanelClear={clearDraft}
			panelBody={onEquipment ? (
				<>
					<PanelSection title="Show" summary={EQ_VIEWS.find((v) => v.key === draft.view)?.label} defaultOpen>
						<div className="lt-views" role="radiogroup" aria-label="Views">
							{EQ_VIEWS.map((v) => (
								<button key={v.key} type="button" role="radio" aria-checked={draft.view === v.key} className={'lt-view' + (draft.view === v.key ? ' is-on' : '')} onClick={() => setDraft({ ...draft, view: v.key })}>
									<span>{v.label}</span>
									<span className="lt-count num">{counts[v.key]}</span>
								</button>
							))}
						</div>
					</PanelSection>
					<div className="lt-form">
						<span className="toolbar__label">Search in</span>
						<input type="search" aria-label="Search equipment" placeholder="Code, name or location" value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') applyPanel(); }} />
					</div>
					{types.length > 1 && (
						<div className="lt-form">
							<span className="toolbar__label">Type</span>
							<select aria-label="Type" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
								<option value="">All types</option>
								{types.map((t) => <option key={t}>{t}</option>)}
							</select>
						</div>
					)}
				</>
			) : (
				<p className="muted">This list has no search or filters.</p>
			)}
			chips={chips}
			onClearAll={onEquipment ? clearAll : undefined}
		/>
	);

	return (
		<>
			<PageHeader eyebrow="Assets" title="Equipment" subtitle="Equipment checks, chemicals and where things are kept.">
				<ListToolbarButtons
					searchOpen={panelOpen}
					onSearchOpen={openPanel}
					searchActive={searchActive}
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
			</PageHeader>
			<div className="inline-form" role="tablist" aria-label="Register">
				{TABS.map((t) => (
					<button key={t.id} role="tab" aria-selected={tab === t.id} className={'btn' + (tab === t.id ? '' : ' btn-ghost')} onClick={() => setTab(t.id)}>
						{t.label}
					</button>
				))}
			</div>
			{tab === 'equipment' && <EquipmentTab canWrite={canWrite} canEdit={canEdit} list={eq} items={items} shown={shown} grid={eqGrid} toolbar={toolbar} />}
			{tab === 'chemicals' && <ChemicalsTab canWrite={canWrite} canEdit={canEdit} grid={chemGrid} toolbar={toolbar} />}
			{tab === 'locations' && <LocationsTab canWrite={canWrite} canEdit={canEdit} canDelete={(me.data?.roles ?? []).includes('admin')} grid={locGrid} toolbar={toolbar} equipment={items} />}
		</>
	);
}

function State({ q, empty }: { q: { isPending: boolean; isError: boolean; data?: { items: unknown[] } }; empty: string }) {
	if (q.isPending) return <p role="status" className="table-empty">Loading…</p>;
	if (q.isError) return <p role="alert">Could not load this list.</p>;
	if (q.data && q.data.items.length === 0) return <p className="table-empty">{empty}</p>;
	return null;
}

const EQ_STATUSES = ['In service', 'Off hire', 'Out of service'] as const;
// The DS Equipment_Register fields (docs/DS_COMPARISON.md, section 19.7), then the app's own (check interval, responsible, status, hired).
const EQ_FORM = { is_active: true, name: '', type: '', location_id: '', model: '', serial_number: '', tool_notes: '', entered_by_id: '', purchase_date: '', warranty_expiry: '', frequency_days: '', off_hire_required: false, status: 'In service' as string, responsible_id: '' };

/** The changes made to one item, newest first, inside its edit form (demo E2). */
function EquipmentHistory({ id }: { id: string }) {
	const h = useEquipmentHistory(id);
	if (h.isPending) return <p role="status" className="muted">Loading history…</p>;
	if (h.isError) return <p role="alert">Could not load the history.</p>;
	if (!h.data.items.length) return <p className="muted">No changes recorded yet.</p>;
	return (
		<ul className="plain-list">
			{h.data.items.map((c, i) => (
				<li key={i}>
					<span className="muted">{c.at ? c.at.slice(0, 16) : ''}{c.by ? ` · ${c.by}` : ''}: </span>
					{c.changes.map((x) => `${x.label} ${x.from} → ${x.to}`).join('; ')}
					{c.reason ? <span className="muted"> ({c.reason})</span> : null}
				</li>
			))}
		</ul>
	);
}

function EquipmentTab({ canWrite, canEdit, list, items, shown, grid, toolbar }: { canWrite: boolean; canEdit: boolean; list: EqQuery; items: EquipmentItem[]; shown: EquipmentItem[]; grid: GridLayout; toolbar: ReactNode }) {
	const locs = useLocations();
	const write = useRegisterWrite(['equipment', 'equipment-history']);
	const { notify } = useToast();
	// null: no form open; 'new': adding; an item: editing it.
	const [open, setOpen] = useState<'new' | EquipmentItem | null>(null);
	const editing = open && open !== 'new' ? open : null;
	const people = usePeople(!!open);
	const [form, setForm] = useState(EQ_FORM);
	const close = () => { setOpen(null); setForm(EQ_FORM); };
	const startEdit = (e: EquipmentItem) => {
		const ds = e.ds ?? {};
		setForm({ is_active: ds.is_active !== false, name: e.name, type: e.type, location_id: e.locationId ?? '', model: ds.model ?? '', serial_number: ds.serial_number ?? '', tool_notes: ds.tool_notes ?? '', entered_by_id: ds.entered_by_id ?? '', purchase_date: ds.purchase_date ?? '', warranty_expiry: ds.warranty_expiry ?? '', frequency_days: e.frequencyDays ? String(e.frequencyDays) : '', off_hire_required: e.offHireRequired, status: e.status, responsible_id: e.responsibleId ?? '' });
		setOpen(e);
	};
	const checked = (id: string) => write.mutate({ method: 'POST', path: `/equipment/${id}/checked` }, { onSuccess: () => notify('Marked as checked today') });
	const columns: GridColumn<EquipmentItem>[] = canEdit
		? [...EQ_COLUMNS, { key: 'action', label: 'Action', width: EQ_ACTION_WIDTH, cell: (e) => (
			// One row, same button size: "Checked today" was a full-size button and Edit a small one, so Edit sat lower.
			<div className="cell-actions">
				{e.status === 'In service' && (
					<button className="btn btn-ghost btn-sm" onClick={() => checked(e.id)} disabled={write.isPending}>
						<Check size={15} aria-hidden="true" /> Checked today
					</button>
				)}
				<button className="btn btn-ghost btn-sm" onClick={() => startEdit(e)} aria-label={`Edit ${e.name}`}>Edit</button>
			</div>
		) }]
		: EQ_COLUMNS;

	return (
		<>
		<Card flush>
			{canWrite && (
				<div className="inline-form">
					{!open && (
						<button className="btn" onClick={() => { setForm(EQ_FORM); setOpen('new'); }}>
							<Plus size={16} aria-hidden="true" /> Add equipment
						</button>
					)}
				</div>
			)}
			{open && (canWrite || (canEdit && open !== 'new')) && (
				<Dialog title={editing ? `Edit ${editing.code}: ${editing.name}` : 'Add equipment'} onClose={close}>
				<form
					className="inline-form"
					onSubmit={(e) => {
						e.preventDefault();
						// The DS fields kept in the item's data: an empty one is cleared (null) on an edit, left out on a new item.
						const dsBody = {
							is_active: form.is_active,
							model: form.model.trim(),
							serial_number: form.serial_number.trim(),
							tool_notes: form.tool_notes.trim(),
							entered_by_id: form.entered_by_id || (editing ? null : undefined),
							purchase_date: form.purchase_date || (editing ? null : undefined),
							warranty_expiry: form.warranty_expiry || (editing ? null : undefined),
						};
						write.mutate(
							editing
								? {
									method: 'PATCH',
									path: '/equipment/' + editing.id,
									body: {
										...dsBody,
										name: form.name,
										type: form.type,
										location_id: form.location_id || null,
										frequency_days: form.frequency_days ? Number(form.frequency_days) : null,
										off_hire_required: form.off_hire_required,
										status: form.status,
										responsible_id: form.responsible_id || null,
									},
								}
								: {
									method: 'POST',
									path: '/equipment',
									body: {
										...dsBody,
										name: form.name,
										type: form.type || undefined,
										location_id: form.location_id || undefined,
										frequency_days: form.frequency_days ? Number(form.frequency_days) : undefined,
										off_hire_required: form.off_hire_required,
										responsible_id: form.responsible_id || undefined,
									},
								},
							{
								onSuccess: () => {
									notify(editing ? 'Equipment saved' : 'Equipment added');
									close();
								},
							},
						);
					}}
				>
					<label className="login__check" style={{ flexBasis: '100%' }}>
						<input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Is Active
					</label>
					<label>
						<span className="toolbar__label">Equipment Name *</span>
						<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={200} />
					</label>
					<label>
						<span className="toolbar__label">Equipment Type</span>
						<input value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} maxLength={100} />
					</label>
					<label>
						<span className="toolbar__label">Workshop Locations</span>
						<select value={form.location_id} onChange={(e) => setForm({ ...form, location_id: e.target.value })} style={{ width: '100%' }}>
							<option value="">None</option>
							{locs.data?.items.map((l) => (
								<option key={l.id} value={l.id}>
									{l.name}
								</option>
							))}
						</select>
					</label>
					<label>
						<span className="toolbar__label">Auto Number</span>
						<input readOnly tabIndex={-1} value={editing ? editing.id : ''} placeholder="Given when saved" />
					</label>
					<label>
						<span className="toolbar__label">Tool Code</span>
						<input readOnly tabIndex={-1} value={editing ? editing.code : ''} placeholder="Given when saved" />
					</label>
					<label>
						<span className="toolbar__label">Model</span>
						<input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} maxLength={200} />
					</label>
					<label>
						<span className="toolbar__label">Serial Number</span>
						<input value={form.serial_number} onChange={(e) => setForm({ ...form, serial_number: e.target.value })} maxLength={200} />
					</label>
					<label style={{ flexBasis: '100%' }}>
						<span className="toolbar__label">Tool Notes</span>
						<textarea rows={3} value={form.tool_notes} onChange={(e) => setForm({ ...form, tool_notes: e.target.value })} maxLength={4000} />
					</label>
					<label>
						<span className="toolbar__label">Entered By</span>
						<select value={form.entered_by_id} onChange={(e) => setForm({ ...form, entered_by_id: e.target.value })} style={{ width: '100%' }}>
							<option value="">Not set</option>
							{(people.data?.items ?? []).filter((p) => p.is_active !== false || p.ROWID === form.entered_by_id).map((p) => (
								<option key={p.ROWID} value={p.ROWID}>{`${p.first_name} ${p.last_name ?? ''}`.trim()}</option>
							))}
						</select>
					</label>
					<label>
						<span className="toolbar__label">Purchase Date</span>
						<input type="date" value={form.purchase_date} onChange={(e) => setForm({ ...form, purchase_date: e.target.value })} />
					</label>
					<label>
						<span className="toolbar__label">Warranty Expiry Date</span>
						<input type="date" value={form.warranty_expiry} onChange={(e) => setForm({ ...form, warranty_expiry: e.target.value })} />
					</label>
					<p className="muted" style={{ flexBasis: '100%', margin: 0 }}>Image: not kept for equipment in the app. Checklist Details: the maintenance checklists, on the Maintenance page.</p>
					<label>
						<span className="toolbar__label">Check every (days)</span>
						<input type="number" min={1} max={3650} value={form.frequency_days} onChange={(e) => setForm({ ...form, frequency_days: e.target.value })} />
					</label>
					<label>
						<span className="toolbar__label">Responsible</span>
						<select value={form.responsible_id} onChange={(e) => setForm({ ...form, responsible_id: e.target.value })} style={{ width: '100%' }}>
							<option value="">Nobody</option>
							{(people.data?.items ?? []).filter((p) => p.is_active !== false || p.ROWID === form.responsible_id).map((p) => (
								<option key={p.ROWID} value={p.ROWID}>{`${p.first_name} ${p.last_name ?? ''}`.trim()}</option>
							))}
						</select>
					</label>
					{editing && (
						<label>
							<span className="toolbar__label">Status</span>
							<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} style={{ width: '100%' }}>
								{EQ_STATUSES.map((s) => <option key={s}>{s}</option>)}
							</select>
						</label>
					)}
					<label className="login__check">
						<input type="checkbox" checked={form.off_hire_required} onChange={(e) => setForm({ ...form, off_hire_required: e.target.checked })} /> Hired (off hire when the job ends)
					</label>
					<button className="btn" disabled={write.isPending}>
						{write.isPending ? 'Saving…' : 'Save'}
					</button>
					<button type="button" className="btn btn-ghost" onClick={close}>
						Cancel
					</button>
					{write.isError && <p role="alert">{write.error.message}</p>}
				</form>
				{editing && (
					<>
						<h3>History</h3>
						<EquipmentHistory id={editing.id} />
					</>
				)}
				</Dialog>
			)}
			<State q={list} empty="No equipment yet." />
			{list.isSuccess && items.length > 0 && toolbar}
			{list.isSuccess && items.length > 0 && shown.length === 0 && <p className="table-empty">Nothing matches.</p>}
			{list.isSuccess && shown.length > 0 && (
				<ResizableGrid layout={grid} label="Equipment register" columns={columns} rows={shown} rowKey={(e) => e.id} />
			)}
			{list.isSuccess && items.length > 0 && <GridStatusBar text={`Showing ${shown.length} of ${items.length}`} />}
		</Card>
		</>
	);
}

function ChemicalsTab({ canWrite, canEdit, grid, toolbar }: { canWrite: boolean; canEdit: boolean; grid: GridLayout; toolbar: ReactNode }) {
	const list = useChemicals();
	const locs = useLocations();
	const write = useRegisterWrite(['chemicals']);
	const { notify } = useToast();
	const empty = { name: '', location_id: '', sds_url: '', review_date: '', hazard_class: '', supplier: '', stock: '', unit: '' };
	// null: no form open; 'new': adding; a chemical: editing it.
	const [open, setOpen] = useState<'new' | ChemicalItem | null>(null);
	const editing = open && open !== 'new' ? open : null;
	const [form, setForm] = useState(empty);
	const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
	const close = () => { setOpen(null); setForm(empty); };
	const startEdit = (c: ChemicalItem) => {
		setForm({ name: c.name, location_id: c.locationId ?? '', sds_url: c.sdsUrl, review_date: (c.reviewDate ?? '').slice(0, 10), hazard_class: c.hazardClass, supplier: c.supplier ?? '', stock: c.stock !== null && c.stock !== undefined ? String(c.stock) : '', unit: c.unit });
		setOpen(c);
	};
	const columns: GridColumn<ChemicalItem>[] = canEdit
		? [...CHEM_COLUMNS, { key: 'edit', label: 'Actions', width: 90, cell: (c) => <button type="button" className="btn btn-ghost btn-sm" onClick={() => startEdit(c)} aria-label={`Edit ${c.name}`}>Edit</button> }]
		: CHEM_COLUMNS;

	return (
		<>
		<Card flush>
			{canWrite && !open && (
				<div className="inline-form">
					<button className="btn" onClick={() => { setForm(empty); setOpen('new'); }}>
						<Plus size={16} aria-hidden="true" /> Add chemical
					</button>
				</div>
			)}
			{open && (canWrite || (canEdit && open !== 'new')) && (
				<Dialog title={editing ? `Edit chemical: ${editing.name}` : 'Add chemical'} onClose={close}>
				<form
					className="inline-form"
					onSubmit={(e) => {
						e.preventDefault();
						const stock = form.stock === '' ? null : Number(form.stock);
						write.mutate(
							editing
								? {
									method: 'PATCH',
									path: '/chemicals/' + editing.id,
									body: { name: form.name, location_id: form.location_id || null, sds_url: form.sds_url, review_date: form.review_date || null, hazard_class: form.hazard_class, supplier: form.supplier, stock, unit: form.unit },
								}
								: {
									method: 'POST',
									path: '/chemicals',
									body: { name: form.name, location_id: form.location_id || undefined, sds_url: form.sds_url, review_date: form.review_date || undefined, hazard_class: form.hazard_class || undefined, supplier: form.supplier || undefined, stock: stock ?? undefined, unit: form.unit || undefined },
								},
							{
								onSuccess: () => {
									notify(editing ? 'Chemical saved' : 'Chemical added');
									close();
								},
							},
						);
					}}
				>
					<label>
						<span className="toolbar__label">Name *</span>
						<input value={form.name} onChange={set('name')} required maxLength={200} />
					</label>
					<label>
						<span className="toolbar__label">Location</span>
						<select value={form.location_id} onChange={set('location_id')} style={{ width: '100%' }}>
							<option value="">None</option>
							{locs.data?.items.map((l) => (
								<option key={l.id} value={l.id}>
									{l.name}
								</option>
							))}
						</select>
					</label>
					<label>
						<span className="toolbar__label">SDS link (https://...)</span>
						<input type="url" value={form.sds_url} onChange={set('sds_url')} maxLength={500} pattern="https?://.+" />
					</label>
					<label>
						<span className="toolbar__label">SDS review date</span>
						<input type="date" value={form.review_date} onChange={set('review_date')} />
					</label>
					<label>
						<span className="toolbar__label">Hazard class</span>
						<input value={form.hazard_class} onChange={set('hazard_class')} maxLength={100} />
					</label>
					<label>
						<span className="toolbar__label">Supplier</span>
						<input value={form.supplier} onChange={set('supplier')} maxLength={200} />
					</label>
					<label>
						<span className="toolbar__label">Stock</span>
						<input type="number" min={0} step="any" value={form.stock} onChange={set('stock')} />
					</label>
					<label>
						<span className="toolbar__label">Unit</span>
						<input value={form.unit} onChange={set('unit')} maxLength={20} placeholder="L, kg, cans" />
					</label>
					<button className="btn" disabled={write.isPending}>
						{write.isPending ? 'Saving…' : 'Save'}
					</button>
					<button type="button" className="btn btn-ghost" onClick={close}>
						Cancel
					</button>
					{write.isError && <p role="alert">{write.error.message}</p>}
				</form>
				</Dialog>
			)}
			<State q={list} empty="No chemicals yet." />
			{list.isSuccess && list.data.items.length > 0 && toolbar}
			{list.isSuccess && list.data.items.length > 0 && (
				<ResizableGrid layout={grid} label="Chemical register" columns={columns} rows={list.data.items} rowKey={(c) => c.id} />
			)}
			{list.isSuccess && list.data.items.length > 0 && <GridStatusBar text={`Showing ${list.data.items.length} of ${list.data.items.length}`} />}
		</Card>
		</>
	);
}

function LocationsTab({ canWrite, canEdit, canDelete, grid, toolbar, equipment }: { canWrite: boolean; canEdit: boolean; canDelete: boolean; grid: GridLayout; toolbar: ReactNode; equipment: EquipmentItem[] }) {
	const list = useLocations();
	const chemicals = useChemicals();
	const write = useRegisterWrite(['locations']);
	const { notify } = useToast();
	const confirm = useConfirm();
	// null: no form open; 'new': adding; a location: editing it.
	const [open, setOpen] = useState<'new' | WorkshopLocation | null>(null);
	const [form, setForm] = useState({ name: '', description: '', supervisor_id: '' });
	const editing = open && open !== 'new' ? open : null;
	const people = usePeople(!!open);
	const counts = useMemo(() => ({ eq: countBy(equipment), chem: chemicals.data ? countBy(chemicals.data.items) : null }), [equipment, chemicals.data]);
	const columns = locColumns(counts, canEdit ? (l) => { setForm({ name: l.name, description: l.description ?? '', supervisor_id: l.supervisorId ?? '' }); setOpen(l); } : null);
	const close = () => setOpen(null);
	return (
		<>
		<Card flush>
			{canWrite && !open && (
				<div className="inline-form">
					<button className="btn" onClick={() => { setForm({ name: '', description: '', supervisor_id: '' }); setOpen('new'); }}>
						<Plus size={16} aria-hidden="true" /> Add location
					</button>
				</div>
			)}
			{open && (canWrite || (canEdit && open !== 'new')) && (
				<Dialog title={editing ? `Edit location: ${editing.name}` : 'Add location'} onClose={close}>
				<form
					className="inline-form"
					onSubmit={(e) => {
						e.preventDefault();
						const body = { name: form.name.trim(), description: form.description.trim(), supervisor_id: form.supervisor_id || null };
						write.mutate(editing ? { method: 'PATCH', path: '/locations/' + editing.id, body } : { method: 'POST', path: '/locations', body }, {
							onSuccess: () => { close(); notify(editing ? 'Location saved' : 'Location added'); },
							onError: (er) => notify(er instanceof Error ? er.message : 'Could not save the location', 'error'),
						});
					}}
				>
					<label>
						<span className="toolbar__label">Name *</span>
						<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={200} autoFocus />
					</label>
					<label style={{ flex: '2 1 260px' }}>
						<span className="toolbar__label">Description</span>
						<input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={1000} />
					</label>
					<label>
						<span className="toolbar__label">Area supervisor</span>
						<select value={form.supervisor_id} onChange={(e) => setForm({ ...form, supervisor_id: e.target.value })} style={{ width: '100%' }}>
							<option value="">Nobody</option>
							{(people.data?.items ?? []).filter((p) => p.is_active !== false || p.ROWID === form.supervisor_id).map((p) => (
								<option key={p.ROWID} value={p.ROWID}>{`${p.first_name} ${p.last_name ?? ''}`.trim()}</option>
							))}
						</select>
					</label>
					<button className="btn" disabled={write.isPending || !form.name.trim()}>
						{editing ? (write.isPending ? 'Saving…' : 'Save') : <><Plus size={16} aria-hidden="true" /> Add</>}
					</button>
					<button type="button" className="btn btn-ghost" onClick={close}>Cancel</button>
					{editing && canDelete && (
						<button
							type="button"
							className="btn btn-ghost btn-danger"
							disabled={write.isPending}
							onClick={async () => {
								const inUse = (counts.eq.get(editing.id) ?? 0) + (counts.chem?.get(editing.id) ?? 0);
								if (inUse) return notify(`${editing.name} still has ${inUse} item${inUse === 1 ? '' : 's'}. Move them to another location first.`, 'error');
								if (!(await confirm({ message: `Delete the location ${editing.name}? This cannot be undone.`, confirmLabel: 'Delete location', danger: true }))) return;
								write.mutate({ method: 'DELETE', path: '/locations/' + editing.id }, {
									onSuccess: () => { close(); notify('Location deleted'); },
									onError: (er) => notify(er instanceof Error ? er.message : 'Could not delete the location', 'error'),
								});
							}}
						>
							Delete
						</button>
					)}
				</form>
				</Dialog>
			)}
			<State q={list} empty="No workshop locations yet." />
			{list.isSuccess && list.data.items.length > 0 && toolbar}
			{list.isSuccess && list.data.items.length > 0 && (
				<ResizableGrid layout={grid} label="Workshop locations" columns={columns} rows={list.data.items} rowKey={(l) => l.id} />
			)}
			{list.isSuccess && list.data.items.length > 0 && <GridStatusBar text={`Showing ${list.data.items.length} of ${list.data.items.length}`} />}
		</Card>
		</>
	);
}
