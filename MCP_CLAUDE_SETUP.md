# AbroBiz MCP + Claude setup

AbroBiz exposes its tenant-aware Model Context Protocol endpoint at:

```text
https://abrobiz.com/api/mcp
```

It uses the official MCP TypeScript SDK and Streamable HTTP in a Vercel API
route. A new server instance is created for every request.

## OAuth connection

Claude connects with OAuth 2.1 authorization code, S256 PKCE, Dynamic Client
Registration, short-lived access tokens, and rotating refresh tokens.

1. In Claude, open **Settings → Connectors → Add custom connector**.
2. Set the remote MCP URL to `https://abrobiz.com/api/mcp`.
3. Choose **Sign in now**.
4. For OAuth client, choose **Register automatically**.
5. Finish adding the connector and choose **Connect**. Sign in to AbroBiz,
   review the requested permissions, and approve them.
6. Verify with `get_integration_status`, then `list_my_businesses`.

No Supabase URL, project ID, API key, or request header is needed. Vercel
reserves `/.well-known/` and does not allow rewrites there, so discovery
metadata is published as static JSON assets under `public/.well-known/`.
The required discovery URLs are:

- `https://abrobiz.com/.well-known/oauth-authorization-server`
- `https://abrobiz.com/.well-known/oauth-protected-resource/api/mcp`

The consent screen identifies the requesting OAuth client and explains each
scope. User identity and role are verified by AbroBiz. Admin accounts must
complete MFA. Every MCP request still checks current account role, business
ownership/attribution, scopes, and rate limits.

## Security and credential lifecycle

- Access tokens expire after one hour; refresh tokens rotate and expire after
  90 days.
- Only SHA-256 hashes of authorization codes and tokens are stored.
- Account Security lists active MCP credentials and can revoke them. Revocation
  disables the access token and its associated refresh tokens.
- A user can have at most ten active MCP credentials across OAuth and legacy
  manual tokens.
- Supabase service-role credentials remain server-side in Vercel. They are not
  given to Claude or placed in browser storage.
- MCP access for non-super-admin accounts remains locked until a super admin
  approves the account. Existing approval and MFA controls still apply.
- With the separately requested and explicitly consented
  `mcp:business:write` scope, a business owner can edit their public website
  settings, catalog and real-estate listings, upload validated images/videos,
  and publish/unpublish only when their current AbroBiz trial or subscription
  allows it. Every write checks exact business ownership again on the server.
- Staff roles cannot use website-write tools. MCP cannot access account
  security, roles, billing, payment approval, another owner's business, run
  SQL, execute code, make arbitrary HTTP requests, or send campaigns.
- Existing OAuth tokens are not upgraded when the scope is added. Reconnect
  Claude and explicitly approve the website-management scope to grant it.
- Claude's `mcp:tools` scope remains read/tool access. Draft edits and
  website/catalog management require their separate write scopes.

Clients without OAuth support can use a legacy bearer token generated in
**Account security → Claude via AbroBiz MCP → Advanced**. It is shown once and
can be revoked from Account Security.

## Deployment

Apply migrations `0063_mcp_access_tokens_and_audit.sql`,
`0065_mcp_oauth_authorization.sql`, and `0071_mcp_owner_media_bucket.sql` to
the Supabase project. Configure these
server-only Vercel variables:

```text
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVER_ONLY_SERVICE_ROLE_KEY
APP_ENV=production
SITE_URL=https://abrobiz.com
MCP_ALLOWED_HOSTS=abrobiz.com,www.abrobiz.com
MCP_MEDIA_ALLOWED_HOSTS=
```

Uploads accept JPEG, PNG, WebP, MP4, or WebM up to 3 MiB. If `source_url` is
used, its exact hostname must be listed in `MCP_MEDIA_ALLOWED_HOSTS`; redirects,
private IP addresses, unsupported signatures, and oversized responses are
rejected. Base64 uploads do not require a media host allowlist.

`SUPABASE_SERVICE_ROLE_KEY` must never have a `VITE_` prefix. Do not place
user access tokens, refresh tokens, or authorization codes in environment
variables, GitHub, or logs.

## Available tools

| Tool | Access | Effect |
| --- | --- | --- |
| `get_integration_status` | Authenticated MCP connection | Read connected role, scopes, and approval boundary |
| `get_platform_overview` | Super administrator | Read bounded platform counts and approved-revenue aggregate |
| `list_my_businesses` | Owner, permitted administrator, or scoped marketing role | List only businesses the account is allowed to manage |
| `get_business_details` | Authorized business | Read profile and public-facing configuration |
| `update_business_profile` | Owner + `mcp:business:write` | Manage public website profile, branding, SEO, theme and template |
| `set_business_publication` | Owner + `mcp:business:write` | Publish/unpublish with a valid plan/trial and no account block |
| `list_products_or_services` | Authorized business | Read current catalog data |
| `create_catalog_category`, `update_catalog_category` | Owner + `mcp:business:write` | Create and edit catalog categories |
| `create_catalog_item`, `update_catalog_item`, `archive_catalog_item` | Owner + `mcp:business:write` | Manage products, menu items and services without hard deletion |
| `create_property_listing`, `update_property_listing` | Real-estate owner + `mcp:business:write` | Create/edit structured apartment listings and video tours |
| `upload_business_media` | Owner + `mcp:business:write` | Upload validated image/video assets; 3 MiB per file, 12 per hour |
| `get_marketing_analytics` | Authorized business/marketing role | Read bounded referral, payment, conversion, and commission summaries |
| `get_recent_leads` | Owner, support, or authorized marketing role | Read bounded contact-form leads |
| `list_marketing_drafts` | Business owner or content administrator | Read existing website-copy drafts |
| `create_marketing_draft` | Owner + `mcp:drafts:write` | Save validated draft content; does not publish |
| `update_marketing_draft` | Owner + `mcp:drafts:write` | Update an owner-owned draft only |

The existing AbroBiz UI remains the approval path for publishing drafts.
Scheduling and social publishing are not exposed because AbroBiz has no
corresponding data model/API that this adapter can safely reuse.

## Local verification

1. Use a disposable Supabase project and ignored local `.env`; never use a
   production service-role key on a shared computer.
2. Apply the OAuth migration through the project's normal migration workflow.
3. Set `MCP_ALLOWED_HOSTS=localhost,127.0.0.1` and `APP_ENV=development` for
   local API testing.
4. Test metadata discovery, registration, PKCE consent, token exchange, refresh,
   access revocation, and tenant isolation with a disposable MCP client.
5. Run:

   ```powershell
   npm run typecheck
   npm test -- --run
   npm run lint
   npm run build
   npm run security:secrets
   ```

Local tests do not prove production DNS, Vercel configuration, or the external
Claude connector flow.

## Production rollout

1. Review and apply `0065_mcp_oauth_authorization.sql` and
   `0071_mcp_owner_media_bucket.sql` to Supabase.
2. Confirm the server-only Vercel variables above, including the canonical
   `SITE_URL=https://abrobiz.com`.
3. Deploy the Vercel build through the normal release process.
4. Add the Claude connector with **Sign in now** and **Register automatically**,
   then sign in to AbroBiz and explicitly approve `mcp:business:write` when
   website management is requested. Reconnect existing Claude connections;
   existing tokens are not widened automatically.
5. Verify `get_integration_status`, account-level revocation, and cross-tenant
   denial. Inspect logs without printing authorization headers or tokens.

No production deployment or Supabase migration is performed by this change.

## Revocation and rollback

- Revoke a connection from Account Security; revocation applies immediately to
  access and refresh tokens.
- If the endpoint must be disabled, block `/api/mcp` at the edge and revoke
  active credentials.
- Roll back the Vercel release normally but keep OAuth/access-token records and
  audit history. Do not drop these tables as part of an application rollback.
