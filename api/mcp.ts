/* AbroBiz remote MCP endpoint for Claude custom connectors. */
/* eslint-disable @typescript-eslint/no-explicit-any */

import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import { hostHeaderValidation, originValidation, toNodeHandler } from '@modelcontextprotocol/node'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  authenticateMcpRequest,
  consumeMcpMediaRateLimit,
  consumeMcpRateLimit,
  getAuthorizedBusiness,
  hasMcpPermission,
  hasMcpScope,
  isAdmin,
  isSalesPerson,
  isSuperAdmin,
  isAllowedMcpHost,
  isAllowedMcpOrigin,
  isUuid,
  listAuthorizedBusinesses,
  McpAuthorizationError,
  McpApprovalRequiredError,
  McpConfigurationError,
  McpRateLimitError,
  recordMcpAudit,
  requireOwnedBusinessWrite,
  textResult,
  validateBusinessSettingsPatch,
  withMcpTimeout,
  type McpPrincipal,
  type McpRequest,
  validateDraftContent,
} from './_mcp.js'
import { decodeMcpMediaBase64, fetchApprovedMcpMedia, MCP_MEDIA_MAX_BYTES, validateMcpMediaSource, type McpMediaKind } from './_mcpMedia.js'

const MAX_BODY = 4_400_000
export const config = { api: { bodyParser: false } }
const serverInfo = { name: 'AbroBiz MCP', version: '1.0.0' }
const dateText = z.string().max(40).optional()
const propertyDetailsSchema = z.object({
  transaction: z.enum(['sale', 'rent']).optional(),
  propertyType: z.string().max(80).optional(),
  bedrooms: z.number().int().min(0).max(50).optional(),
  bathrooms: z.number().min(0).max(50).optional(),
  areaSqm: z.number().min(0).max(1_000_000).optional(),
  floor: z.string().max(120).optional(),
  furnished: z.enum(['furnished', 'semi-furnished', 'unfurnished']).optional(),
  rentPeriod: z.enum(['month', 'week', 'day']).optional(),
  neighborhood: z.string().max(120).optional(),
  amenities: z.array(z.string().min(1).max(60)).max(16).optional(),
  gallery: z.array(z.string().url().max(1000)).max(8).optional(),
  videoUrl: z.string().url().max(1000).nullable().optional(),
}).strict()

function isHttpsUrl(value: string | undefined | null): boolean {
  if (!value) return true
  try { const parsed = new URL(value); return parsed.protocol === 'https:' && !parsed.username && !parsed.password } catch { return false }
}

function validateItemText(value: string | undefined): boolean {
  return value === undefined || (!/[<>]/.test(value) && !Array.from(value).some(char => {
    const code = char.charCodeAt(0)
    return code < 32 && code !== 9 && code !== 10 && code !== 13
  }))
}

function assertPropertyUrls(value: z.infer<typeof propertyDetailsSchema> | undefined) {
  if (!value) return
  if (value.videoUrl && !isHttpsUrl(value.videoUrl)) throw new Error('Property video must use an HTTPS URL.')
  if (value.gallery?.some(url => !isHttpsUrl(url))) throw new Error('Property gallery entries must use HTTPS URLs.')
}

function json(res: any, status: number, body: unknown, headers: Record<string, string> = {}) {
  if (res.headersSent) return
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value)
  if (status === 204) res.end()
  else res.end(JSON.stringify(body))
}

function publicError(error: unknown): string {
  if (error instanceof McpAuthorizationError) return 'You are not authorized to perform this AbroBiz action.'
  if (error instanceof McpRateLimitError) return 'The AbroBiz MCP request limit has been reached. Please try again shortly.'
  if (error instanceof McpConfigurationError) return 'The AbroBiz MCP service is temporarily unavailable.'
  return 'The AbroBiz action could not be completed.'
}

async function audited<T>(
  principal: McpPrincipal,
  req: McpRequest,
  toolName: string,
  businessId: string | undefined,
  action: () => Promise<T>,
): Promise<any> {
  try {
    if (toolName !== 'get_integration_status' && !hasMcpScope(principal, 'mcp:read')) {
      throw new McpAuthorizationError('MCP read scope is required')
    }
    const result = await withMcpTimeout(action())
    await recordMcpAudit(principal, toolName, 'success', req, businessId)
    return textResult(result)
  } catch (error) {
    const outcome = error instanceof McpAuthorizationError ? 'denied' : 'error'
    await recordMcpAudit(principal, toolName, outcome, req, businessId, { reason: publicError(error) })
    return textResult({ error: publicError(error) }, true)
  }
}

async function requireBusiness(principal: McpPrincipal, businessId: string): Promise<any> {
  const business = await getAuthorizedBusiness(principal, businessId)
  if (!business) throw new McpAuthorizationError('Business is not accessible')
  return business
}

async function requireBusinessWrite(principal: McpPrincipal, businessId: string): Promise<any> {
  return requireOwnedBusinessWrite(principal, businessId)
}

async function requireOwnedCategory(principal: McpPrincipal, businessId: string, categoryId: string) {
  await requireBusinessWrite(principal, businessId)
  const { data, error } = await principal.db.from('categories').select('id').eq('id', categoryId).eq('business_id', businessId).maybeSingle()
  if (error || !data) throw new McpAuthorizationError('Catalog category is not owned by this business')
}

async function requireRealEstateBusiness(principal: McpPrincipal, businessId: string) {
  const business = await requireBusinessWrite(principal, businessId)
  const { data: category, error } = business.category_id
    ? await principal.db.from('business_categories').select('slug').eq('id', business.category_id).maybeSingle()
    : { data: null, error: null }
  if (error || category?.slug !== 'real-estate') throw new McpAuthorizationError('Property listing tools are available only for a real-estate business')
  return business
}

function requirePermission(principal: McpPrincipal, permission: string) {
  if (!hasMcpPermission(principal, permission)) throw new McpAuthorizationError('Permission is required')
}

function requireDraftWrite(principal: McpPrincipal) {
  if (isSalesPerson(principal)) throw new McpAuthorizationError('Sales accounts cannot access business content through MCP')
  if (!hasMcpScope(principal, 'mcp:drafts:write')) throw new McpAuthorizationError('Draft write scope is required')
}

function parseDate(value: string | undefined, fallback: Date): string {
  if (!value) return fallback.toISOString()
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) throw new Error('Invalid date')
  return parsed.toISOString()
}

function createMcpServer(principal: McpPrincipal, req: McpRequest): McpServer {
  const server = new McpServer(serverInfo)

  server.registerTool('get_integration_status', {
    title: 'Get AbroBiz integration status',
    description: 'Return authenticated AbroBiz MCP connection status, permissions, granted scopes, and approval boundaries. Never returns the secret token.',
  }, async () => audited(principal, req, 'get_integration_status', undefined, async () => ({
    status: 'connected',
    tokenPrefix: principal.tokenPrefix,
    expiresAt: principal.expiresAt,
    scopes: principal.scopes,
    role: principal.adminRole === 'none' ? principal.role : principal.adminRole,
    approvalBoundary: 'Website and catalog write tools require the explicitly approved mcp:business:write scope and verify business ownership on every call. Account security, roles, billing, payment review, and other owners’ businesses remain unavailable.',
  })))

  server.registerTool('get_my_sales_summary', {
    title: 'Get my sales summary',
    description: 'For an approved Sales Person only: return the count of business websites registered through this Sales Person’s own referral attribution. No customer identities, business details, team data, or AbroBiz-wide statistics are returned.',
  }, async () => audited(principal, req, 'get_my_sales_summary', undefined, async () => {
    if (!isSalesPerson(principal)) throw new McpAuthorizationError('This summary is available only to a Sales Person')
    const { data, error } = await principal.db.rpc('mcp_sales_registered_business_count', { p_user_id: principal.userId })
    if (error || data === null || data === undefined) throw new Error('Sales summary unavailable')
    return { registeredBusinesses: Number(data) || 0 }
  }))

  server.registerTool('get_platform_overview', {
    title: 'Get platform overview',
    description: 'Return bounded platform counts and recent approved revenue for authorized AbroBiz administrators. Owners cannot use this platform-wide tool.',
  }, async () => audited(principal, req, 'get_platform_overview', undefined, async () => {
    requirePermission(principal, 'dashboard.read')
    if (!isAdmin(principal) || !isSuperAdmin(principal)) throw new McpAuthorizationError('Super administrator access is required')
    const [users, businesses, admins, active, trial, pending, revenue] = await Promise.all([
      principal.db.from('profiles').select('id', { count: 'exact', head: true }),
      principal.db.from('businesses').select('id', { count: 'exact', head: true }),
      principal.db.from('profiles').select('id', { count: 'exact', head: true }).in('role', ['admin', 'super_admin']),
      principal.db.from('subscriptions').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      principal.db.from('subscriptions').select('id', { count: 'exact', head: true }).eq('status', 'trial'),
      principal.db.from('payments').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      principal.db.from('payments').select('amount_etb').eq('status', 'approved').limit(10000),
    ])
    const firstError = [users, businesses, admins, active, trial, pending, revenue].find(row => row.error)?.error
    if (firstError) throw new Error('Overview unavailable')
    return {
      asOf: new Date().toISOString(),
      users: users.count ?? 0,
      businesses: businesses.count ?? 0,
      admins: admins.count ?? 0,
      activeSubscriptions: active.count ?? 0,
      trialSubscriptions: trial.count ?? 0,
      pendingPayments: pending.count ?? 0,
      approvedRevenueEtb: (revenue.data ?? []).reduce((total, row: any) => total + Number(row.amount_etb ?? 0), 0),
    }
  }))

  server.registerTool('list_my_businesses', {
    title: 'List authorized businesses',
    description: 'List only businesses the connected AbroBiz account owns or is authorized to manage through its existing administrator or marketing attribution permissions.',
    inputSchema: z.object({ limit: z.number().int().min(1).max(100).optional() }),
  }, async ({ limit }) => audited(principal, req, 'list_my_businesses', undefined, async () => {
    if (isSalesPerson(principal)) throw new McpAuthorizationError('Sales accounts can access only their registered-business count through MCP')
    const rows = await listAuthorizedBusinesses(principal, limit ?? 50)
    return { businesses: rows.map(row => ({ id: row.id, ownerId: row.owner_id, name: row.name, slug: row.slug, categoryId: row.category_id, description: row.description, logoUrl: row.logo_url, coverUrl: row.cover_url, phone: row.phone, email: row.email, address: row.address, templateSlug: row.template_slug, isPublished: row.is_published, isBlocked: row.is_blocked, createdAt: row.created_at, updatedAt: row.updated_at })) }
  }))

  server.registerTool('get_business_details', {
    title: 'Get business details',
    description: 'Read the selected business profile and public-facing configuration after a server-side tenant authorization check.',
    inputSchema: z.object({ business_id: z.string().uuid() }),
  }, async ({ business_id }) => audited(principal, req, 'get_business_details', business_id, async () => {
    const business = await requireBusiness(principal, business_id)
    const { data: category } = business.category_id ? await principal.db.from('business_categories').select('id, slug, label, item_label, category_label').eq('id', business.category_id).maybeSingle() : { data: null }
    return { id: business.id, ownerId: business.owner_id, name: business.name, slug: business.slug, category, description: business.description, aboutContent: business.about_content, galleryUrls: business.gallery_urls ?? [], logoUrl: business.logo_url, coverUrl: business.cover_url, phone: business.phone, email: business.email, address: business.address, mapsUrl: business.maps_url, templateSlug: business.template_slug, languages: business.languages, accentColor: business.accent_color, openingHours: business.opening_hours, social: business.social, seoTitle: business.seo_title, seoDescription: business.seo_description, seoImageUrl: business.seo_image_url, seoIndexingEnabled: business.seo_indexing_enabled, currency: business.currency, timezone: business.timezone, isPublished: business.is_published, isBlocked: business.is_blocked, blockedReason: business.blocked_reason, createdAt: business.created_at, updatedAt: business.updated_at }
  }))

  server.registerTool('update_business_profile', {
    title: 'Update business profile',
    description: 'Update the public profile, branding, contact information, gallery, social links, opening hours, SEO fields, languages, template, and theme for a business owned by the connected account. Requires the explicitly approved mcp:business:write scope. Slug, owner, blocked status, billing, roles, and private records are protected.',
    inputSchema: z.object({
      business_id: z.string().uuid(),
      name: z.string().max(120).optional(),
      description: z.string().max(2000).optional(),
      about_content: z.string().max(5000).optional(),
      phone: z.string().max(40).optional(),
      email: z.string().max(160).optional(),
      address: z.string().max(500).optional(),
      maps_url: z.string().max(500).optional(),
      social: z.record(z.string(), z.string().max(300)).optional(),
      logo_url: z.string().max(1000).optional(),
      cover_url: z.string().max(1000).optional(),
      gallery_urls: z.array(z.string().max(1000)).max(20).optional(),
      accent_color: z.string().max(16).optional(),
      languages: z.array(z.enum(['en', 'am', 'or'])).min(1).max(3).optional(),
      opening_hours: z.record(z.string(), z.unknown()).optional(),
      seo_title: z.string().max(70).optional(),
      seo_description: z.string().max(160).optional(),
      seo_image_url: z.string().max(1000).optional(),
      seo_indexing_enabled: z.boolean().optional(),
      template_slug: z.string().max(100).optional(),
    }).strict(),
  }, async ({ business_id, ...input }) => audited(principal, req, 'update_business_profile', business_id, async () => {
    const business = await requireBusinessWrite(principal, business_id)
    const validated = validateBusinessSettingsPatch(input)
    if (!validated.valid) throw new Error(validated.reason)
    const patch: Record<string, unknown> = { ...validated.patch }
    if (patch.social) patch.social = { ...(business.social ?? {}), ...(patch.social as Record<string, unknown>) }
    if (patch.template_slug !== undefined) {
      const { data: template, error: templateError } = await principal.db.from('templates').select('slug, config').eq('slug', patch.template_slug).eq('is_active', true).maybeSingle()
      if (templateError || !template) throw new Error('That template is not available.')
      const { data: category } = business.category_id ? await principal.db.from('business_categories').select('slug').eq('id', business.category_id).maybeSingle() : { data: null }
      const supported = template.config?.supportedBusinessTypes
      if (Array.isArray(supported) && category?.slug && !supported.includes(category.slug)) throw new Error('That template does not support this business type.')
    }
    if (typeof patch.seo_title === 'string') patch.seo_title_source = patch.seo_title.trim() ? 'owner_customized' : 'automatic'
    if (typeof patch.seo_description === 'string') patch.seo_description_source = patch.seo_description.trim() ? 'owner_customized' : 'automatic'
    if (typeof patch.seo_image_url === 'string') patch.seo_image_source = patch.seo_image_url.trim() ? 'owner_customized' : 'automatic'
    const { data, error } = await principal.db.from('businesses').update(patch).eq('id', business_id).eq('owner_id', principal.userId).select('id, name, description, about_content, phone, email, address, maps_url, social, logo_url, cover_url, gallery_urls, accent_color, languages, opening_hours, template_slug, seo_title, seo_description, seo_image_url, seo_indexing_enabled, updated_at').single()
    if (error || !data) throw new Error('Business profile could not be updated')
    return { business: data, approvalRequired: false }
  }))

  server.registerTool('set_business_publication', {
    title: 'Publish or unpublish my website',
    description: 'Publish or unpublish a business website owned by the connected account. Publishing still requires an active AbroBiz site entitlement and cannot bypass suspension or payment status.',
    inputSchema: z.object({ business_id: z.string().uuid(), is_published: z.boolean() }).strict(),
  }, async ({ business_id, is_published }) => audited(principal, req, 'set_business_publication', business_id, async () => {
    const business = await requireBusinessWrite(principal, business_id)
    if (is_published) {
      if (business.is_blocked) throw new McpAuthorizationError('A blocked website cannot be published')
      const today = new Date().toISOString().slice(0, 10)
      const { data: subscription, error } = await principal.db.from('subscriptions').select('id').eq('business_id', business_id).in('status', ['trial', 'active']).gte('end_date', today).limit(1).maybeSingle()
      if (error || !subscription) throw new McpAuthorizationError('An active plan or trial is required before publishing')
    }
    const { data, error } = await principal.db.from('businesses').update({ is_published }).eq('id', business_id).eq('owner_id', principal.userId).select('id, name, slug, is_published, updated_at').single()
    if (error || !data) throw new Error('Website publication status could not be updated')
    return { business: data }
  }))

  server.registerTool('list_products_or_services', {
    title: 'List products or services',
    description: 'Read the existing catalog categories and items for an authorized business. Prices and availability come from AbroBiz data.',
    inputSchema: z.object({ business_id: z.string().uuid(), limit: z.number().int().min(1).max(100).optional() }),
  }, async ({ business_id, limit }) => audited(principal, req, 'list_products_or_services', business_id, async () => {
    await requireBusiness(principal, business_id)
    const capped = limit ?? 50
    const [categories, items] = await Promise.all([
      principal.db.from('categories').select('id, name, icon, sort_order, is_hidden, translations').eq('business_id', business_id).order('sort_order').limit(capped),
      principal.db.from('items').select('id, category_id, image_url, price, is_available, is_featured, sort_order, translations').eq('business_id', business_id).order('sort_order').limit(capped),
    ])
    if (categories.error || items.error) throw new Error('Catalog unavailable')
    return { categories: categories.data ?? [], items: items.data ?? [] }
  }))

  server.registerTool('create_catalog_category', {
    title: 'Create a menu or catalog category',
    description: 'Create a category for a business owned by the connected account. Use this to group menu items, services, or property listings. Requires mcp:business:write.',
    inputSchema: z.object({ business_id: z.string().uuid(), name: z.string().min(1).max(120), icon: z.string().max(80).optional(), sort_order: z.number().int().min(0).max(10000).optional(), is_hidden: z.boolean().optional(), translations: z.object({ am: z.string().max(120).optional(), or: z.string().max(120).optional() }).strict().optional() }).strict(),
  }, async ({ business_id, name, icon, sort_order, is_hidden, translations }) => audited(principal, req, 'create_catalog_category', business_id, async () => {
    await requireBusinessWrite(principal, business_id)
    if (!validateItemText(name) || !validateItemText(icon) || !validateItemText(translations?.am) || !validateItemText(translations?.or)) throw new Error('Category text contains unsupported characters.')
    const { data, error } = await principal.db.from('categories').insert({ business_id, name: name.trim(), icon: icon ?? '', sort_order: sort_order ?? 0, is_hidden: is_hidden ?? false, translations: translations ?? {} }).select('id, business_id, name, icon, sort_order, is_hidden, translations').single()
    if (error || !data) throw new Error('Catalog category could not be created')
    return { category: data }
  }))

  server.registerTool('update_catalog_category', {
    title: 'Update a menu or catalog category',
    description: 'Edit a category name, translations, visibility, icon, or order. Set is_hidden instead of deleting a category. Requires mcp:business:write.',
    inputSchema: z.object({ business_id: z.string().uuid(), category_id: z.string().uuid(), name: z.string().min(1).max(120).optional(), icon: z.string().max(80).optional(), sort_order: z.number().int().min(0).max(10000).optional(), is_hidden: z.boolean().optional(), translations: z.object({ am: z.string().max(120).optional(), or: z.string().max(120).optional() }).strict().optional() }).strict(),
  }, async ({ business_id, category_id, ...input }) => audited(principal, req, 'update_catalog_category', business_id, async () => {
    await requireOwnedCategory(principal, business_id, category_id)
    if (Object.keys(input).length === 0) throw new Error('No category changes were provided.')
    if (!validateItemText(input.name) || !validateItemText(input.icon) || !validateItemText(input.translations?.am) || !validateItemText(input.translations?.or)) throw new Error('Category text contains unsupported characters.')
    const { data: current, error: readError } = await principal.db.from('categories').select('translations').eq('id', category_id).eq('business_id', business_id).single()
    if (readError || !current) throw new Error('Category could not be loaded')
    const patch: Record<string, unknown> = {}
    if (input.name !== undefined) patch.name = input.name.trim()
    if (input.icon !== undefined) patch.icon = input.icon
    if (input.sort_order !== undefined) patch.sort_order = input.sort_order
    if (input.is_hidden !== undefined) patch.is_hidden = input.is_hidden
    if (input.translations !== undefined) patch.translations = { ...(current.translations ?? {}), ...input.translations }
    const { data, error } = await principal.db.from('categories').update(patch).eq('id', category_id).eq('business_id', business_id).select('id, business_id, name, icon, sort_order, is_hidden, translations').single()
    if (error || !data) throw new Error('Catalog category could not be updated')
    return { category: data }
  }))

  server.registerTool('create_catalog_item', {
    title: 'Create a menu item, service, or product',
    description: 'Create a catalog entry in an owned business category with localized names, description, price, image and visibility. For apartments/homes, use create_property_listing. Requires mcp:business:write.',
    inputSchema: z.object({ business_id: z.string().uuid(), category_id: z.string().uuid(), name: z.string().min(1).max(120), description: z.string().max(2000).optional(), am_name: z.string().min(1).max(120).optional(), am_description: z.string().max(2000).optional(), or_name: z.string().min(1).max(120).optional(), or_description: z.string().max(2000).optional(), price: z.number().min(0).max(1_000_000_000).optional(), image_url: z.string().url().max(1000).optional(), is_available: z.boolean().optional(), is_featured: z.boolean().optional(), sort_order: z.number().int().min(0).max(10000).optional() }).strict(),
  }, async ({ business_id, category_id, name, description, am_name, am_description, or_name, or_description, price, image_url, is_available, is_featured, sort_order }) => audited(principal, req, 'create_catalog_item', business_id, async () => {
    await requireOwnedCategory(principal, business_id, category_id)
    if (![name, description, am_name, am_description, or_name, or_description].every(validateItemText)) throw new Error('Catalog text contains unsupported characters.')
    if (!isHttpsUrl(image_url)) throw new Error('Item image must use HTTPS.')
    const translations = {
      en: { name: name.trim(), description: description ?? '' },
      ...(am_name || am_description ? { am: { name: am_name?.trim() || name.trim(), description: am_description ?? '' } } : {}),
      ...(or_name || or_description ? { or: { name: or_name?.trim() || name.trim(), description: or_description ?? '' } } : {}),
    }
    const { data, error } = await principal.db.from('items').insert({ business_id, category_id, image_url: image_url ?? null, price: price ?? 0, is_available: is_available ?? true, is_featured: is_featured ?? false, sort_order: sort_order ?? 0, translations }).select('id, business_id, category_id, image_url, price, is_available, is_featured, sort_order, translations').single()
    if (error || !data) throw new Error('Catalog item could not be created')
    return { item: data }
  }))

  server.registerTool('create_property_listing', {
    title: 'Create an apartment or property listing',
    description: 'Create a sale or rental listing in a category belonging to your real-estate business, including structured apartment details, listing photos, and a video tour URL. Requires mcp:business:write.',
    inputSchema: z.object({ business_id: z.string().uuid(), category_id: z.string().uuid(), name: z.string().min(1).max(120), description: z.string().max(2000).optional(), price: z.number().min(0).max(1_000_000_000), image_url: z.string().url().max(1000).optional(), is_featured: z.boolean().optional(), sort_order: z.number().int().min(0).max(10000).optional(), property_details: propertyDetailsSchema }).strict(),
  }, async ({ business_id, category_id, name, description, price, image_url, is_featured, sort_order, property_details }) => audited(principal, req, 'create_property_listing', business_id, async () => {
    await requireRealEstateBusiness(principal, business_id)
    await requireOwnedCategory(principal, business_id, category_id)
    if (!validateItemText(name) || !validateItemText(description)) throw new Error('Property text contains unsupported characters.')
    if (!isHttpsUrl(image_url)) throw new Error('Property cover image must use HTTPS.')
    assertPropertyUrls(property_details)
    const property = { ...property_details, transaction: property_details.transaction ?? 'sale' }
    const { data, error } = await principal.db.from('items').insert({ business_id, category_id, image_url: image_url ?? property.gallery?.[0] ?? null, price, is_available: true, is_featured: is_featured ?? false, sort_order: sort_order ?? 0, translations: { en: { name: name.trim(), description: description ?? '' }, property } }).select('id, business_id, category_id, image_url, price, is_available, is_featured, sort_order, translations').single()
    if (error || !data) throw new Error('Property listing could not be created')
    return { listing: data }
  }))

  server.registerTool('update_catalog_item', {
    title: 'Update a menu item, service, or product',
    description: 'Update an owned catalog item. Set is_available=false to hide it without deleting history. Requires mcp:business:write.',
    inputSchema: z.object({ business_id: z.string().uuid(), item_id: z.string().uuid(), category_id: z.string().uuid().optional(), name: z.string().min(1).max(120).optional(), description: z.string().max(2000).optional(), am_name: z.string().min(1).max(120).optional(), am_description: z.string().max(2000).optional(), or_name: z.string().min(1).max(120).optional(), or_description: z.string().max(2000).optional(), price: z.number().min(0).max(1_000_000_000).optional(), image_url: z.string().url().max(1000).nullable().optional(), is_available: z.boolean().optional(), is_featured: z.boolean().optional(), sort_order: z.number().int().min(0).max(10000).optional() }).strict(),
  }, async ({ business_id, item_id, ...input }) => audited(principal, req, 'update_catalog_item', business_id, async () => {
    await requireBusinessWrite(principal, business_id)
    if (input.category_id) await requireOwnedCategory(principal, business_id, input.category_id)
    if (![input.name, input.description, input.am_name, input.am_description, input.or_name, input.or_description].every(validateItemText)) throw new Error('Catalog text contains unsupported characters.')
    if (input.image_url && !isHttpsUrl(input.image_url)) throw new Error('Item image must use HTTPS.')
    const { data: existing, error: existingError } = await principal.db.from('items').select('category_id, translations').eq('id', item_id).eq('business_id', business_id).maybeSingle()
    if (existingError || !existing) throw new McpAuthorizationError('Catalog item is not owned by this business')
    const translations = { ...(existing.translations ?? {}) } as Record<string, any>
    for (const [lang, langName, langDescription] of [['en', input.name, input.description], ['am', input.am_name, input.am_description], ['or', input.or_name, input.or_description]] as const) {
      if (langName !== undefined || langDescription !== undefined) translations[lang] = { ...(translations[lang] ?? {}), ...(langName !== undefined ? { name: langName.trim() } : {}), ...(langDescription !== undefined ? { description: langDescription } : {}) }
    }
    const patch: Record<string, unknown> = { ...(input.category_id !== undefined ? { category_id: input.category_id } : {}), ...(input.image_url !== undefined ? { image_url: input.image_url } : {}), ...(input.price !== undefined ? { price: input.price } : {}), ...(input.is_available !== undefined ? { is_available: input.is_available } : {}), ...(input.is_featured !== undefined ? { is_featured: input.is_featured } : {}), ...(input.sort_order !== undefined ? { sort_order: input.sort_order } : {}) }
    if (input.name !== undefined || input.description !== undefined || input.am_name !== undefined || input.am_description !== undefined || input.or_name !== undefined || input.or_description !== undefined) patch.translations = translations
    if (!Object.keys(patch).length) throw new Error('No item changes were provided.')
    const { data, error } = await principal.db.from('items').update(patch).eq('id', item_id).eq('business_id', business_id).select('id, business_id, category_id, image_url, price, is_available, is_featured, sort_order, translations').single()
    if (error || !data) throw new Error('Catalog item could not be updated')
    return { item: data }
  }))

  server.registerTool('update_property_listing', {
    title: 'Update an apartment or property listing',
    description: 'Update an owned property listing, structured apartment details, cover photo, or video tour. Requires mcp:business:write.',
    inputSchema: z.object({ business_id: z.string().uuid(), item_id: z.string().uuid(), category_id: z.string().uuid().optional(), name: z.string().min(1).max(120).optional(), description: z.string().max(2000).optional(), price: z.number().min(0).max(1_000_000_000).optional(), image_url: z.string().url().max(1000).nullable().optional(), is_available: z.boolean().optional(), is_featured: z.boolean().optional(), property_details: propertyDetailsSchema.partial().optional() }).strict(),
  }, async ({ business_id, item_id, category_id, name, description, price, image_url, is_available, is_featured, property_details }) => audited(principal, req, 'update_property_listing', business_id, async () => {
    await requireRealEstateBusiness(principal, business_id)
    if (category_id) await requireOwnedCategory(principal, business_id, category_id)
    if (!validateItemText(name) || !validateItemText(description)) throw new Error('Property text contains unsupported characters.')
    if (image_url && !isHttpsUrl(image_url)) throw new Error('Property cover image must use HTTPS.')
    assertPropertyUrls(property_details)
    const { data: existing, error: existingError } = await principal.db.from('items').select('translations').eq('id', item_id).eq('business_id', business_id).maybeSingle()
    if (existingError || !existing || !existing.translations?.property) throw new McpAuthorizationError('Property listing is not owned by this business or is not a property listing')
    const translations = { ...(existing.translations ?? {}) } as Record<string, any>
    if (name !== undefined || description !== undefined) translations.en = { ...(translations.en ?? {}), ...(name !== undefined ? { name: name.trim() } : {}), ...(description !== undefined ? { description } : {}) }
    if (property_details) translations.property = { ...(translations.property ?? {}), ...property_details }
    const patch: Record<string, unknown> = { ...(category_id !== undefined ? { category_id } : {}), ...(image_url !== undefined ? { image_url } : {}), ...(price !== undefined ? { price } : {}), ...(is_available !== undefined ? { is_available } : {}), ...(is_featured !== undefined ? { is_featured } : {}) }
    if (name !== undefined || description !== undefined || property_details) patch.translations = translations
    if (!Object.keys(patch).length) throw new Error('No listing changes were provided.')
    const { data, error } = await principal.db.from('items').update(patch).eq('id', item_id).eq('business_id', business_id).select('id, business_id, category_id, image_url, price, is_available, is_featured, sort_order, translations').single()
    if (error || !data) throw new Error('Property listing could not be updated')
    return { listing: data }
  }))

  server.registerTool('archive_catalog_item', {
    title: 'Hide an item or property from the public website',
    description: 'Set an owned catalog item or property listing unavailable without permanently deleting it. Requires mcp:business:write.',
    inputSchema: z.object({ business_id: z.string().uuid(), item_id: z.string().uuid() }).strict(),
  }, async ({ business_id, item_id }) => audited(principal, req, 'archive_catalog_item', business_id, async () => {
    await requireBusinessWrite(principal, business_id)
    const { data, error } = await principal.db.from('items').update({ is_available: false }).eq('id', item_id).eq('business_id', business_id).select('id, is_available').maybeSingle()
    if (error || !data) throw new McpAuthorizationError('Catalog item is not owned by this business')
    return { item: data, permanentlyDeleted: false }
  }))

  server.registerTool('upload_business_media', {
    title: 'Upload an image or video to my business website',
    description: 'Upload a JPEG, PNG, WebP, MP4 or WebM asset to a business owned by the connected account. Provide exactly one of base64_data (up to 3 MiB) or source_url (HTTPS from a host explicitly allowlisted by AbroBiz). Returns a public URL to attach to branding, gallery, catalog, or property video tour. Rate-limited and content-signature checked; requires mcp:business:write.',
    inputSchema: z.object({ business_id: z.string().uuid(), media_kind: z.enum(['image', 'video']), base64_data: z.string().max(Math.ceil(MCP_MEDIA_MAX_BYTES * 4 / 3) + 8).optional(), source_url: z.string().url().max(2048).optional() }).strict().refine(input => Boolean(input.base64_data) !== Boolean(input.source_url), 'Provide exactly one media source.'),
  }, async ({ business_id, media_kind, base64_data, source_url }) => audited(principal, req, 'upload_business_media', business_id, async () => {
    await requireBusinessWrite(principal, business_id)
    await consumeMcpMediaRateLimit(principal)
    const kind = media_kind as McpMediaKind
    const allowedHosts = (process.env.MCP_MEDIA_ALLOWED_HOSTS ?? '').split(',').map(host => host.trim()).filter(Boolean)
    const uploaded = base64_data
      ? decodeMcpMediaBase64(base64_data, kind)
      : await fetchApprovedMcpMedia(validateMcpMediaSource(source_url as string, allowedHosts), kind)
    const filePath = `${business_id}/${randomUUID()}.${uploaded.media.extension}`
    const { error } = await principal.db.storage.from('business-media').upload(filePath, Buffer.from(uploaded.bytes), { contentType: uploaded.media.contentType, cacheControl: '31536000', upsert: false })
    if (error) throw new Error('Media could not be saved to this business website')
    const { data } = principal.db.storage.from('business-media').getPublicUrl(filePath)
    return { publicUrl: data.publicUrl, mediaKind: uploaded.media.kind, contentType: uploaded.media.contentType, sizeBytes: uploaded.bytes.byteLength, path: filePath, attachWith: uploaded.media.kind === 'video' ? 'update_property_listing.property_details.videoUrl' : 'update_catalog_item.image_url or update_business_profile logo/cover/gallery field' }
  }))

  server.registerTool('get_marketing_analytics', {
    title: 'Get marketing analytics',
    description: 'Return bounded referral, payment, conversion, and commission aggregates for one authorized business or all businesses visible to the connected marketing account.',
    inputSchema: z.object({ business_id: z.string().uuid().optional(), from: dateText, to: dateText }),
  }, async ({ business_id, from, to }) => audited(principal, req, 'get_marketing_analytics', business_id, async () => {
    if (isSalesPerson(principal)) throw new McpAuthorizationError('Sales accounts cannot access customer or platform analytics through MCP')
    const end = parseDate(to, new Date())
    const startDate = new Date(); startDate.setDate(startDate.getDate() - 90)
    const start = parseDate(from, startDate)
    if (new Date(start).getTime() > new Date(end).getTime()) throw new Error('Invalid date range')
    const businesses = business_id ? [await requireBusiness(principal, business_id)] : await listAuthorizedBusinesses(principal, 100)
    const businessIds = businesses.map(row => row.id).filter(isUuid)
    const ownerIds = [...new Set(businesses.map(row => row.owner_id).filter(isUuid))]
    if (!businessIds.length || !ownerIds.length) return { from: start, to: end, referredOwners: 0, registeredOwners: 0, paidBusinesses: 0, conversionRate: 0, qualifyingPayments: 0, commissionGeneratedEtb: 0, commissionPendingEtb: 0 }
    const [attributions, payments, ledger] = await Promise.all([
      principal.db.from('marketing_attributions').select('owner_id, sales_person_id, marketing_admin_id, attributed_at').in('owner_id', ownerIds).gte('attributed_at', start).lte('attributed_at', end).limit(10000),
      principal.db.from('payments').select('business_id, amount_etb, status, created_at').in('business_id', businessIds).gte('created_at', start).lte('created_at', end).limit(10000),
      principal.db.from('marketing_commission_ledger').select('amount_etb, status, created_at').in('owner_id', ownerIds).gte('created_at', start).lte('created_at', end).limit(10000),
    ])
    if (attributions.error || payments.error || ledger.error) throw new Error('Marketing analytics unavailable')
    const paidBusinesses = new Set((payments.data ?? []).filter(row => row.status === 'approved').map(row => row.business_id))
    const qualifyingPayments = (payments.data ?? []).filter(row => row.status === 'approved')
    const commissionGenerated = (ledger.data ?? []).filter(row => !['reversed', 'cancelled'].includes(row.status)).reduce((sum, row) => sum + Number(row.amount_etb ?? 0), 0)
    const commissionPending = (ledger.data ?? []).filter(row => ['pending', 'calculated', 'eligible'].includes(row.status)).reduce((sum, row) => sum + Number(row.amount_etb ?? 0), 0)
    return { from: start, to: end, referredOwners: (attributions.data ?? []).filter(row => row.sales_person_id || row.marketing_admin_id).length, registeredOwners: new Set((attributions.data ?? []).map(row => row.owner_id)).size, paidBusinesses: paidBusinesses.size, conversionRate: ownerIds.length ? Math.round((paidBusinesses.size / ownerIds.length) * 10000) / 100 : 0, qualifyingPayments: qualifyingPayments.length, commissionGeneratedEtb: commissionGenerated, commissionPendingEtb: commissionPending }
  }))

  server.registerTool('get_recent_leads', {
    title: 'Get recent leads',
    description: 'Read recent contact-form leads only for an authorized business. Owner, support, and authorized marketing accounts may use this tool; results are bounded and exclude internal secrets.',
    inputSchema: z.object({ business_id: z.string().uuid(), limit: z.number().int().min(1).max(50).optional() }),
  }, async ({ business_id, limit }) => audited(principal, req, 'get_recent_leads', business_id, async () => {
    if (isSalesPerson(principal)) throw new McpAuthorizationError('Sales accounts cannot access customer records through MCP')
    await requireBusiness(principal, business_id)
    const canRead = principal.role === 'owner' || hasMcpPermission(principal, 'support.read') || principal.adminRole === 'marketing_admin' || principal.adminRole === 'sales_person'
    if (!canRead) throw new McpAuthorizationError('Lead access is not enabled for this role')
    const { data, error } = await principal.db.from('contact_messages').select('id, name, email, phone, message, is_read, created_at').eq('business_id', business_id).order('created_at', { ascending: false }).limit(limit ?? 25)
    if (error) throw new Error('Lead data unavailable')
    return { leads: data ?? [] }
  }))

  server.registerTool('list_marketing_drafts', {
    title: 'List marketing drafts',
    description: 'List existing AbroBiz AI website-copy drafts for an authorized business. Drafts are presentation content and remain subject to the owner approval workflow.',
    inputSchema: z.object({ business_id: z.string().uuid(), status: z.enum(['DRAFT', 'APPROVED', 'ARCHIVED']).optional(), limit: z.number().int().min(1).max(50).optional() }),
  }, async ({ business_id, status, limit }) => audited(principal, req, 'list_marketing_drafts', business_id, async () => {
    const business = await requireBusiness(principal, business_id)
    const canRead = business.owner_id === principal.userId || hasMcpPermission(principal, 'templates.manage')
    if (!canRead) throw new McpAuthorizationError('Draft access is limited to the owner or content administrator')
    let query = principal.db.from('ai_website_copy_generations').select('id, business_id, owner_id, language, tone, status, content, source_hash, model, generation_version, created_at, updated_at').eq('business_id', business_id).order('created_at', { ascending: false }).limit(limit ?? 25)
    if (status) query = query.eq('status', status)
    const { data, error } = await query
    if (error) throw new Error('Drafts unavailable')
    return { drafts: data ?? [] }
  }))

  server.registerTool('create_marketing_draft', {
    title: 'Create a marketing draft',
    description: 'Save an owner-authorized, validated marketing copy draft in the existing AbroBiz AI copy table. This never publishes or approves content.',
    inputSchema: z.object({ business_id: z.string().uuid(), language: z.enum(['en', 'am', 'or']), tone: z.enum(['professional', 'premium', 'friendly', 'modern', 'minimal', 'persuasive']), content: z.record(z.string(), z.unknown()) }),
  }, async ({ business_id, language, tone, content }) => audited(principal, req, 'create_marketing_draft', business_id, async () => {
    requireDraftWrite(principal)
    const business = await requireBusiness(principal, business_id)
    if (business.owner_id !== principal.userId) throw new McpAuthorizationError('Only the business owner can create drafts')
    const validated = await validateDraftContent(principal.db, business_id, content)
    if (!validated.valid) throw new Error(validated.reason)
    const { data, error } = await principal.db.from('ai_website_copy_generations').insert({ business_id, owner_id: principal.userId, language, tone, status: 'DRAFT', content: validated.content, source_hash: validated.sourceHash, model: 'claude-mcp', generation_version: 'mcp-1.0.0' }).select('id, business_id, language, tone, status, content, source_hash, model, generation_version, created_at, updated_at').single()
    if (error) throw new Error('Draft could not be saved')
    return { draft: data, approvalRequired: true }
  }))

  server.registerTool('update_marketing_draft', {
    title: 'Update a marketing draft',
    description: 'Replace content in an existing owner-owned DRAFT after validation. Approved or archived content cannot be changed through MCP.',
    inputSchema: z.object({ draft_id: z.string().uuid(), content: z.record(z.string(), z.unknown()) }),
  }, async ({ draft_id, content }) => audited(principal, req, 'update_marketing_draft', undefined, async () => {
    requireDraftWrite(principal)
    const { data: draft, error: draftError } = await principal.db.from('ai_website_copy_generations').select('id, business_id, owner_id, status').eq('id', draft_id).maybeSingle()
    if (draftError || !draft || draft.owner_id !== principal.userId || draft.status !== 'DRAFT') throw new McpAuthorizationError('Only an owner-owned draft can be updated')
    const business = await requireBusiness(principal, draft.business_id)
    if (business.owner_id !== principal.userId) throw new McpAuthorizationError('Business access is not authorized')
    const validated = await validateDraftContent(principal.db, draft.business_id, content)
    if (!validated.valid) throw new Error(validated.reason)
    const { data, error } = await principal.db.from('ai_website_copy_generations').update({ content: validated.content, source_hash: validated.sourceHash, model: 'claude-mcp', generation_version: 'mcp-1.0.0' }).eq('id', draft_id).eq('owner_id', principal.userId).eq('status', 'DRAFT').select('id, business_id, language, tone, status, content, source_hash, model, generation_version, created_at, updated_at').single()
    if (error) throw new Error('Draft could not be updated')
    return { draft: data, approvalRequired: true }
  }))

  return server
}

export default async function handler(req: any, res: any) {
  const request = req as McpRequest
  const hosts = (process.env.MCP_ALLOWED_HOSTS || 'abrobiz.com,www.abrobiz.com').split(',').map(value => value.trim()).filter(Boolean)
  const localHosts = process.env.APP_ENV === 'development' || process.env.NODE_ENV === 'test' ? [...new Set([...hosts, 'localhost', '127.0.0.1'])] : hosts
  const hostGuard = hostHeaderValidation(localHosts)
  const originGuard = originValidation(localHosts)
  if (!isAllowedMcpHost(request)) { hostGuard(request as any, res as any); return }
  if (!hostGuard(request as any, res as any)) return
  if (!isAllowedMcpOrigin(request)) { originGuard(request as any, res as any); return }
  if (!originGuard(request as any, res as any)) return

  if (request.method === 'OPTIONS') {
    const origin = typeof request.headers.origin === 'string' ? request.headers.origin : ''
    json(res, 204, null, { ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}), 'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version, Accept', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS' })
    return
  }

  let principal: McpPrincipal | null
  try {
    principal = await withMcpTimeout(authenticateMcpRequest(request))
    if (!principal) {
      json(res, 401, { error: 'Authentication required' }, {
        'WWW-Authenticate': 'Bearer realm="AbroBiz MCP", resource_metadata="https://abrobiz.com/.well-known/oauth-protected-resource/api/mcp"',
      })
      return
    }
    await withMcpTimeout(consumeMcpRateLimit(principal))
  } catch (error) {
    if (error instanceof McpApprovalRequiredError) {
      json(res, 403, { error: 'MCP access requires super administrator approval', code: 'mcp_access_not_approved' })
      return
    }
    if (error instanceof McpRateLimitError) {
      json(res, 429, { error: 'Request limit reached' }, { 'Retry-After': '60' })
      return
    }
    if (error instanceof McpConfigurationError) {
      json(res, 503, { error: 'MCP service unavailable' })
      return
    }
    json(res, 500, { error: 'MCP service unavailable' })
    return
  }

  const mcpHandler = createMcpHandler(() => createMcpServer(principal as McpPrincipal, request), {
    legacy: 'stateless',
    responseMode: 'json',
    maxRequestBodySize: MAX_BODY,
    onerror: () => console.error('MCP protocol request failed'),
  })
  const nodeHandler = toNodeHandler(mcpHandler, { maxRequestBodySize: MAX_BODY, onerror: () => console.error('MCP adapter request failed') })
  try {
    const parsedBody = request.body
    if (parsedBody !== undefined) await nodeHandler(request as any, res as any, parsedBody)
    else await nodeHandler(request as any, res as any)
  } catch {
    console.error('MCP request handler failed')
    json(res, 500, { error: 'MCP request failed' })
  } finally {
    await mcpHandler.close().catch(() => console.error('MCP handler close failed'))
  }
}
