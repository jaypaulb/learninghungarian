// Runs INSIDE the umami container, after its first start: docs/runbooks/hal-deploy.md, section 9.
// Replaces Umami's documented first password, creates the website, prints only the website ID.
// Safe to repeat with the same password: it does what is still missing and prints the same ID.
const { NEW_PASSWORD, SITE_HOST } = process.env;
if (!SITE_HOST) throw new Error('SITE_HOST is not set');
if (!NEW_PASSWORD || NEW_PASSWORD.length < 16) throw new Error('NEW_PASSWORD is not set');

async function call(path, { token, body } = {}) {
  const res = await fetch('http://localhost:3000' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}
const signIn = (password) => call('/api/auth/login', { body: { username: 'admin', password } });

const first = await signIn('umami').catch(() => null); // null: the password was replaced before
if (first) await call('/api/me/password', { token: first.token, body: { currentPassword: 'umami', newPassword: NEW_PASSWORD } });
const { token } = await signIn(NEW_PASSWORD);
const { data } = await call('/api/websites', { token });
const site = data.find((s) => s.domain === SITE_HOST) ?? (await call('/api/websites', { token, body: { name: 'Magyarul', domain: SITE_HOST } }));
console.log(site.id);
