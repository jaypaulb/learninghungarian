import nodemailer from 'nodemailer';
import { afterEach, expect, it, vi } from 'vitest';
import { sendOutcomeEmail } from './outcome';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// nodemailer builds the real message; only the transport is swapped, so nothing leaves the machine.
function captureTransport() {
  const transport = nodemailer.createTransport({ jsonTransport: true });
  const send = vi.spyOn(transport, 'sendMail');
  const create = vi.spyOn(nodemailer, 'createTransport').mockReturnValue(transport as never);
  return { create, send };
}

it('builds the outcome message and hands it to the transport', async () => {
  for (const name of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'MAIL_FROM']) vi.stubEnv(name, '');
  vi.stubEnv('SMTP_PASS', 'not-a-real-password');
  const { create, send } = captureTransport();

  expect(await sendOutcomeEmail('learner@example.com', 'Outcome — kész', 'Köszönjük!')).toEqual({
    sent: true
  });

  expect(create).toHaveBeenCalledWith({
    host: 'nl1-ts4.a2hosting.com',
    port: 465,
    secure: true,
    auth: { user: 'noreply@nyolc.cc', pass: 'not-a-real-password' }
  });
  const info = await send.mock.results[0].value;
  expect(info.envelope).toEqual({ from: 'noreply@nyolc.cc', to: ['learner@example.com'] });
  expect(JSON.parse(info.message)).toMatchObject({
    from: { address: 'noreply@nyolc.cc', name: 'Magyarul' },
    to: [{ address: 'learner@example.com' }],
    subject: 'Outcome — kész',
    text: 'Köszönjük!'
  });
});

it('only logs when SMTP_PASS is not set', async () => {
  vi.stubEnv('SMTP_PASS', '');
  vi.spyOn(console, 'info').mockImplementation(() => {});
  const { create } = captureTransport();

  expect(await sendOutcomeEmail('learner@example.com', 's', 'b')).toEqual({ sent: false });
  expect(create).not.toHaveBeenCalled();
});
