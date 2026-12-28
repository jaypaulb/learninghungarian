/**
 * Every form action (`/account?/delete`; without a name if it is the default one) and endpoint method
 * (`PUT /api/passkeys`; without the method if it is POST) that changes something. Each has a case in
 * origin-check.spec.ts, and src/hooks.server.test.ts fails if a route has one that is not here.
 */
export const STATE_CHANGING = [
  '/api/attempts',
  '/api/review',
  '/api/speech',
  '/api/speak',
  '/api/conversation',
  '/api/conversation/transcribe',
  '/api/tutor',
  '/api/writing',
  '/api/tutor/explain',
  '/api/feedback',
  '/api/progress/merge',
  '/signup',
  '/login',
  '/logout',
  '/forgot',
  '/account?/delete',
  '/account?/confirm',
  '/account?/recoveryCodes',
  '/account?/removePasskey',
  '/login/recovery',
  '/account/password',
  '/api/passkeys',
  'PUT /api/passkeys',
  '/api/passkeys/confirm',
  'PUT /api/passkeys/confirm',
  '/api/passkeys/sign-in',
  'PUT /api/passkeys/sign-in',
  '/admin/feedback?/resolve',
  '/api/placement',
  '/api/can-do',
  '/exams/[examId]/run?/start',
  '/exams/[examId]/run?/finish',
  '/exams/[examId]/run?/begin',
  '/exams/[examId]/run/answer',
  '/exams/[examId]/run/play',
  '/admin/resets?/reset',
  '/admin/resets?/dismiss'
];
