const VERCEL_API_BASE = 'https://api.vercel.com';

function getVercelConfig() {
  const token = String(process.env.VERCEL_API_TOKEN || '').trim();
  const projectId = String(process.env.VERCEL_PROJECT_ID || '').trim();
  const teamId = String(process.env.VERCEL_TEAM_ID || '').trim();
  return { token, projectId, teamId };
}

export function isVercelDomainsConfigured() {
  const { token, projectId } = getVercelConfig();
  return Boolean(token && projectId);
}

function buildTeamQuery(teamId) {
  return teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';
}

async function vercelFetch(path, { method = 'GET', body } = {}) {
  const { token } = getVercelConfig();
  const headers = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  try {
    const res = await fetch(`${VERCEL_API_BASE}${path}`, {
      method,
      headers,
      signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(8000) : undefined,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: { error: { message: err?.message || 'Vercel API request failed' } } };
  }
}

export async function addVercelDomain(domain) {
  const clean = String(domain || '').trim().toLowerCase();
  if (!clean) return { ok: true, configured: isVercelDomainsConfigured(), skipped: true };
  if (!isVercelDomainsConfigured()) {
    return { ok: true, configured: false, skipped: true };
  }
  const { projectId, teamId } = getVercelConfig();
  const tq = buildTeamQuery(teamId);

  const addRes = await vercelFetch(`/v10/projects/${encodeURIComponent(projectId)}/domains${tq}`, {
    method: 'POST',
    body: { name: clean }
  });

  if (addRes.ok) {
    return {
      ok: true,
      configured: true,
      domain: clean,
      verified: Boolean(addRes.data?.verified),
      verification: Array.isArray(addRes.data?.verification) ? addRes.data.verification : []
    };
  }

  // If already exists on this project, read current status; if on another project, report clear error
  if (addRes.status === 409) {
    const infoRes = await vercelFetch(`/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(clean)}${tq}`);
    if (infoRes.ok) {
      return {
        ok: true,
        configured: true,
        domain: clean,
        verified: Boolean(infoRes.data?.verified),
        verification: Array.isArray(infoRes.data?.verification) ? infoRes.data.verification : []
      };
    }
    return {
      ok: false,
      configured: true,
      error: addRes.data?.error?.message || `Domain '${clean}' is already linked to another Vercel project.`
    };
  }

  return {
    ok: false,
    configured: true,
    error: addRes.data?.error?.message || `Failed to register domain '${clean}' on Vercel.`
  };
}

export async function removeVercelDomain(domain) {
  const clean = String(domain || '').trim().toLowerCase();
  if (!clean || !isVercelDomainsConfigured()) {
    return { ok: true, configured: isVercelDomainsConfigured(), skipped: true };
  }
  const { projectId, teamId } = getVercelConfig();
  const tq = buildTeamQuery(teamId);
  const delRes = await vercelFetch(`/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(clean)}${tq}`, {
    method: 'DELETE'
  });
  return { ok: delRes.ok || delRes.status === 404, configured: true };
}

export async function verifyVercelDomain(domain) {
  const clean = String(domain || '').trim().toLowerCase();
  if (!clean) return { ok: false, error: 'No custom domain configured.' };
  if (!isVercelDomainsConfigured()) {
    return { ok: true, configured: false, domain: clean, verified: false, misconfigured: false, verification: [] };
  }
  const { projectId, teamId } = getVercelConfig();
  const tq = buildTeamQuery(teamId);

  let verifyRes = await vercelFetch(`/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(clean)}/verify${tq}`, {
    method: 'POST'
  });

  // If domain wasn't added to Vercel yet, auto-add it first and then verify
  if (verifyRes.status === 404) {
    const added = await addVercelDomain(clean);
    if (!added.ok) return added;
    verifyRes = await vercelFetch(`/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(clean)}/verify${tq}`, {
      method: 'POST'
    });
  }

  const cfgRes = await vercelFetch(`/v6/domains/${encodeURIComponent(clean)}/config${tq}`);

  if (!verifyRes.ok) {
    return {
      ok: false,
      configured: true,
      error: verifyRes.data?.error?.message || `Failed to verify domain '${clean}'.`
    };
  }

  return {
    ok: true,
    configured: true,
    domain: clean,
    verified: Boolean(verifyRes.data?.verified),
    misconfigured: Boolean(cfgRes.ok && cfgRes.data?.misconfigured),
    verification: Array.isArray(verifyRes.data?.verification) ? verifyRes.data.verification : []
  };
}
