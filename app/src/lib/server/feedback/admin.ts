const ADMIN_EMAILS = (process.env.ADMIN_EMAILS ?? 'jaypaulb@gmail.com')
  .split(',')
  .map((s) => s.trim().toLowerCase());

export const isAdminEmail = (email: string) => ADMIN_EMAILS.includes(email.toLowerCase());
