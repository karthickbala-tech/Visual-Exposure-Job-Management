'use strict';

const { notFound, forbidden, AppError } = require('../errors');
const { withBooleans } = require('../db');
const { z, parse, schemas } = require('../validate');
const { requireGrant } = require('./access');
const { companyOptedOut } = require('../domain/reminders');
const crmSite = require('../domain/crmSite');

const rowId = schemas.rowId;
/** The Creator company types come first. The older kinds stay valid for companies saved before. */
const COMPANY_KINDS = ['Local - Installer', 'Local - Fabricator', 'Local - Supplier', 'Interstate - Installer', 'Interstate - Full Service', 'subcontractor', 'supplier', 'client', 'internal'];
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/** Rates and billing notes are pay-related, so only managers can see or change them (the owner decided: managers). */
const RATE_ROLES = ['admin', 'project_manager', 'fab_manager', 'install_coordinator'];
const seesRates = (ctx) => (ctx.actor.roles || []).some((r) => RATE_ROLES.includes(r));
const money = z.number().min(0).max(100000).nullable();
/** The Creator company rate fields (AUD), kept as JSON in the company rates column. */
const ratesInput = z.object({ weekday_business: money, weekday_ah: money, saturday_day: money, saturday_night: money, sunday_day: money, sunday_night: money, public_holiday: money, billing_notes: z.string().trim().max(2000) }).partial();

const companyInput = z.object({
	name: z.string().trim().min(1).max(200),
	kind: z.enum(COMPANY_KINDS),
	street: z.string().trim().max(200).optional(),
	suburb: z.string().trim().max(100).optional(),
	state: z.string().trim().max(10).optional(),
	post_code: z.string().trim().max(10).optional(),
	contact_name: z.string().trim().max(200).optional(),
	phone: z.string().trim().max(40).optional(),
	email: z.string().trim().email().max(200).optional().or(z.literal('')),
	notes: z.string().trim().max(2000).optional(),
	is_active: z.boolean().optional(),
	rates: ratesInput.optional(),
	// Do not email this company about its expiring documents (CMP-3). Managers still hear.
	do_not_contact: z.boolean().optional(),
});
/** The four stages of a sign, with the names from the old Creator form. */
const SIGN_STAGES = Object.freeze({
	deal: ['Early Design', 'Client Review', 'Needs Changes', 'Approved'],
	artwork: ['Not a job yet', 'Design Stage', 'Client Review', 'Needs Changes', 'Client Approved', 'Manual Approval'],
	manufacturing: ['Not required', 'RFQ', 'Quoted', 'Approved', 'In Production', 'QC', 'Completed'],
	install: ['Pre Install planning', 'Ready for Scheduling', 'Scheduled', 'Installed - POP not sent', 'Installed - POP sent', 'Completed'],
});

const siteInput = z.object({
	name: z.string().trim().min(1).max(200),
	street: z.string().trim().max(200).optional(),
	suburb: z.string().trim().max(100).optional(),
	state: z.string().trim().max(10).optional(),
	post_code: z.string().trim().max(10).optional(),
	contact_name: z.string().trim().max(200).optional(),
	phone: z.string().trim().max(40).optional(),
	// DS Sites fields. Country and notes have their own columns; the rest live in the contacts JSON.
	country: z.string().trim().max(50).optional(),
	notes: z.string().trim().max(2000).optional(),
	access_notes: z.string().trim().max(2000).optional(),
	business_hours: z.string().trim().max(200).optional(),
	site_code: z.string().trim().max(50).optional(), // DS Site Code; kept in the contacts JSON (no column)
	tenant_business: z.string().trim().max(200).optional(),
	tenant_contact: z.string().trim().max(200).optional(),
	tenant_phone: z.string().trim().max(40).optional(),
	tenant_email: z.string().trim().email().max(200).optional().or(z.literal('')),
	owner_name: z.string().trim().max(200).optional(),
	owner_phone: z.string().trim().max(40).optional(),
	owner_email: z.string().trim().email().max(200).optional().or(z.literal('')),
	check_on_edit: z.boolean().optional(), // DS Check_on_the_on_Edit; kept in the contacts JSON (no column)
	is_active: z.boolean().optional(),
});
const signInput = z.object({
	job_id: rowId,
	name: z.string().trim().min(1).max(200),
	revision: z.string().trim().max(20).optional(),
	qty: z.number().int().min(1).max(100000).optional(),
	medium: z.string().trim().max(100).optional(),
	finishing: z.string().trim().max(100).optional(),
	install_date: date.nullable().optional(),
	sign_number: z.string().trim().max(30).optional(),
	deal_stage: z.enum(SIGN_STAGES.deal).optional(),
	artwork_stage: z.enum(SIGN_STAGES.artwork).optional(),
	manufacturing_stage: z.enum(SIGN_STAGES.manufacturing).optional(),
	install_stage: z.enum(SIGN_STAGES.install).optional(),
});
const listQuery = schemas.pagination;


const { parseJson } = require('../json');

function presentCompany(row, withRates = false) {
	const r = withBooleans(row, ['is_active']);
	return {
		...(withRates ? { rates: parseJson(r.rates, {}) } : {}),
		id: String(r.ROWID),
		name: r.name,
		kind: r.kind,
		street: r.street || '',
		suburb: r.suburb || '',
		state: r.state || '',
		postCode: r.post_code || '',
		contactName: r.contact_name || '',
		phone: r.phone || '',
		email: r.email || '',
		notes: r.notes || '',
		doNotContact: companyOptedOut(r.do_not_contact),
		isActive: r.is_active !== false,
	};
}

/** A Google Maps search link for an address, so "View in Google Maps" works without a stored link. */
const mapsLink = (text) => (text ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(text) : '');

/** A site row (columns: name, street, suburb, state, post_code, country, maps_url, contacts, crm_site_id, ...) as the screens use it. */
function presentSite(row) {
	const r = withBooleans(row, ['is_active']);
	const c = parseJson(r.contacts, {});
	const address = [r.street, r.suburb, r.state, r.post_code].filter(Boolean).join(', ');
	return {
		id: String(r.ROWID),
		name: r.name,
		street: r.street || '',
		suburb: r.suburb || '',
		state: r.state || '',
		postCode: r.post_code || '',
		address,
		mapUrl: r.maps_url || mapsLink(address),
		crmSiteId: r.crm_site_id || '',
		addedTime: r.CREATEDTIME || null,
		contactName: c.name || '',
		phone: c.phone || '',
		country: r.country || '',
		notes: r.notes || '',
		accessNotes: c.access_notes || '',
		businessHours: c.business_hours || '',
		siteCode: c.site_code || '',
		tenantBusiness: c.tenant_business || '',
		tenantContact: c.tenant_contact || '',
		tenantPhone: c.tenant_phone || '',
		tenantEmail: c.tenant_email || '',
		ownerName: c.owner_name || '',
		ownerPhone: c.owner_phone || '',
		ownerEmail: c.owner_email || '',
		checkOnEdit: c.check_on_edit === true,
		isActive: r.is_active !== false,
	};
}

function presentSign(row) {
	return {
		id: String(row.ROWID),
		jobId: String(row.job_id),
		name: row.name,
		revision: row.revision || '',
		qty: Number(row.qty || 1),
		medium: row.medium || '',
		finishing: row.finishing || '',
		signNumber: row.sign_number || '',
		dealStage: row.deal_stage || '',
		artworkStage: row.artwork_stage || '',
		manufacturingStage: row.manufacturing_stage || '',
		installStage: row.install_stage || '',
		installDate: row.install_date || null,
	};
}

/** Input key -> key in the contacts JSON. The first two were there before; the rest are the DS tenant, owner, access and hours fields. */
const CONTACT_KEYS = { contact_name: 'name', phone: 'phone', access_notes: 'access_notes', business_hours: 'business_hours', site_code: 'site_code', tenant_business: 'tenant_business', tenant_contact: 'tenant_contact', tenant_phone: 'tenant_phone', tenant_email: 'tenant_email', owner_name: 'owner_name', owner_phone: 'owner_phone', owner_email: 'owner_email', check_on_edit: 'check_on_edit' };
/** The contacts JSON for a site. Keeps what is already stored and applies the fields that were given. */
const siteContacts = (i, existing = {}) => {
	const out = { name: '', phone: '', ...existing };
	for (const [k, j] of Object.entries(CONTACT_KEYS)) if (i[k] !== undefined) out[j] = i[k];
	return JSON.stringify(out);
};

async function listCompanies(ctx, rawQuery = {}) {
	requireGrant(ctx.actor, 'companies', 'view');
	const q = parse(listQuery, rawQuery);
	const rows = await ctx.repos.companies.list({ limit: q.limit, offset: q.offset });
	const rates = seesRates(ctx);
	return { items: rows.map((r) => presentCompany(r, rates)) };
}

async function createCompany(ctx, raw) {
	requireGrant(ctx.actor, 'companies', 'create');
	const i = parse(companyInput, raw);
	if (i.rates !== undefined && !seesRates(ctx)) throw forbidden('Only managers can set company rates');
	const row = await ctx.repos.companies.insert({ rates: i.rates ? JSON.stringify(i.rates) : undefined, name: i.name, kind: i.kind, street: i.street, suburb: i.suburb, state: i.state, post_code: i.post_code, contact_name: i.contact_name, phone: i.phone, email: i.email, notes: i.notes, is_active: String(i.is_active !== false), do_not_contact: i.do_not_contact ? '{"company":true}' : '{}' });
	return { item: presentCompany(row, seesRates(ctx)) };
}

async function updateCompany(ctx, id, raw) {
	requireGrant(ctx.actor, 'companies', 'edit');
	parse(rowId, id);
	const i = parse(companyInput.partial(), raw);
	const row = await ctx.repos.companies.findById(id);
	if (!row) throw notFound('Company not found');
	const patch = {};
	for (const k of ['name', 'kind', 'street', 'suburb', 'state', 'post_code', 'notes', 'contact_name', 'phone', 'email']) if (i[k] !== undefined) patch[k] = i[k];
	if (i.is_active !== undefined) patch.is_active = String(i.is_active);
	if (i.do_not_contact !== undefined) patch.do_not_contact = i.do_not_contact ? '{"company":true}' : '{}';
	if (i.rates !== undefined) {
		if (!seesRates(ctx)) throw forbidden('Only managers can set company rates');
		patch.rates = JSON.stringify({ ...parseJson(row.rates, {}), ...i.rates });
	}
	if (Object.keys(patch).length) await ctx.repos.companies.update({ ROWID: row.ROWID, ...patch });
	return { item: presentCompany({ ...row, ...patch }, seesRates(ctx)) };
}

async function listSites(ctx, rawQuery = {}) {
	requireGrant(ctx.actor, 'sites', 'view');
	const q = parse(listQuery, rawQuery);
	const rows = await ctx.repos.sites.list({ limit: q.limit, offset: q.offset });
	return { items: rows.map(presentSite) };
}

async function createSite(ctx, raw) {
	requireGrant(ctx.actor, 'sites', 'create');
	const i = parse(siteInput, raw);
	const row = await ctx.repos.sites.insert({ name: i.name, street: i.street, suburb: i.suburb, state: i.state, post_code: i.post_code, country: i.country || 'Australia', notes: i.notes, contacts: siteContacts(i), is_active: String(i.is_active !== false) });
	return { item: presentSite(row) };
}

async function updateSite(ctx, id, raw) {
	requireGrant(ctx.actor, 'sites', 'edit');
	parse(rowId, id);
	const i = parse(siteInput.partial(), raw);
	const row = await ctx.repos.sites.findById(id);
	if (!row) throw notFound('Site not found');
	const c = parseJson(row.contacts, {});
	const patch = {};
	if (i.name !== undefined) patch.name = i.name;
	if (i.is_active !== undefined) patch.is_active = String(i.is_active);
	for (const k of ['street', 'suburb', 'state', 'post_code']) if (i[k] !== undefined) patch[k] = i[k];
	if (i.country !== undefined) patch.country = i.country;
	if (i.notes !== undefined) patch.notes = i.notes;
	if (Object.keys(CONTACT_KEYS).some((k) => i[k] !== undefined)) patch.contacts = siteContacts(i, c);
	if (Object.keys(patch).length) await ctx.repos.sites.update({ ROWID: row.ROWID, ...patch });
	return { item: presentSite({ ...row, ...patch }) };
}

/**
 * Fill a site's contact details from its CRM site record (DS: the site contact comes from the Zoho site). Only the fields
 * mapped in lib/domain/crmSite.js are read, and an empty CRM field never clears what is stored. Until the map is filled in
 * this does nothing. One CRM read and at most one update.
 * ctx: { actor, repos, zoho }; `fields` is for tests only.
 */
async function refreshSiteFromCrm(ctx, id, fields = crmSite.SITE_CONTACT_FIELDS) {
	requireGrant(ctx.actor, 'sites', 'edit');
	parse(rowId, id);
	const row = await ctx.repos.sites.findById(id);
	if (!row) throw notFound('Site not found');
	if (!crmSite.isMapped(fields)) return { updated: false, reason: 'The CRM site fields are not set up yet.', item: presentSite(row) };
	if (!row.crm_site_id) throw new AppError(409, 'no_crm_site', 'This site is not linked to a CRM site.');
	if (!ctx.zoho || !ctx.zoho.crm) throw new AppError(503, 'not_configured', 'Zoho CRM is not connected (see Admin, Integrations).');
	const record = await ctx.zoho.crm.getRecord(crmSite.CRM_SITE_MODULE, row.crm_site_id);
	if (!record) throw notFound('The CRM site was not found');
	const found = crmSite.contactFromCrmSite(record, fields);
	const current = parseJson(row.contacts, {});
	const changed = Object.keys(found).filter((k) => (current[CONTACT_KEYS[k]] || '') !== found[k]);
	if (!changed.length) return { updated: false, fields: [], item: presentSite(row) };
	const contacts = siteContacts(found, current);
	await ctx.repos.sites.update({ ROWID: row.ROWID, contacts });
	return { updated: true, fields: changed, item: presentSite({ ...row, contacts }) };
}

/** Signs on one job. Crew with 'assigned' scope only see signs of jobs they work on, checked through the job service. */
async function listSigns(ctx, jobId) {
	requireGrant(ctx.actor, 'signs', 'view');
	parse(rowId, jobId);
	const job = await ctx.repos.jobs.findById(jobId);
	if (!job) throw notFound('Job not found');
	const rows = await ctx.repos.signs.listByJob(jobId);
	return { items: rows.map(presentSign) };
}

async function createSign(ctx, raw) {
	requireGrant(ctx.actor, 'signs', 'create');
	const i = parse(signInput, raw);
	if (!(await ctx.repos.jobs.findById(i.job_id))) throw notFound('Job not found');
	const row = await ctx.repos.signs.insert({
		job_id: i.job_id,
		name: i.name,
		revision: i.revision,
		qty: i.qty || 1,
		medium: i.medium,
		finishing: i.finishing,
		install_date: i.install_date || null,
		sign_number: i.sign_number,
		deal_stage: i.deal_stage,
		artwork_stage: i.artwork_stage,
		manufacturing_stage: i.manufacturing_stage,
		install_stage: i.install_stage,
		details: '{}',
	});
	return { item: presentSign(row) };
}

async function updateSign(ctx, id, raw) {
	requireGrant(ctx.actor, 'signs', 'edit');
	parse(rowId, id);
	const i = parse(signInput.omit({ job_id: true }).partial(), raw);
	const row = await ctx.repos.signs.findById(id);
	if (!row) throw notFound('Sign not found');
	if (Object.keys(i).length) await ctx.repos.signs.update({ ROWID: row.ROWID, ...i });
	return { item: presentSign({ ...row, ...i }) };
}

module.exports = { COMPANY_KINDS, SIGN_STAGES, listCompanies, createCompany, updateCompany, listSites, createSite, updateSite, refreshSiteFromCrm, listSigns, createSign, updateSign };
