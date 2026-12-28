// Runs once INSIDE the umami container, after its first start: docs/runbooks/hal-deploy.md, section 9.
// Replaces Umami's documented first password, creates the website, prints only the website ID.
const base = process.env.UMAMI_BASE ?? 'http://localhost:3000';
const call = async (path, body, token) => {
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
};
if (!process.env.SITE_HOST) throw new Error('SITE_HOST is not set');
const next = process.env.NEW_PASSWORD;
if (!next || next.length < 16) throw new Error('NEW_PASSWORD is not set');
const { token } = await call('/api/auth/login', { username: 'admin', password: 'umami' });
await call('/api/me/password', { currentPassword: 'umami', newPassword: next }, token);
const again = await call('/api/auth/login', { username: 'admin', password: next });
const site = await call('/api/websites', { name: 'Magyarul', domain: process.env.SITE_HOST }, again.token);
console.log(site.id);
