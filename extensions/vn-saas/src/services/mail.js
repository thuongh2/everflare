import { registerEmailService } from '@evershop/evershop/lib/mail/emailHelper';
import { getSettingSync } from '@evershop/evershop/setting/services';
import nodemailer from 'nodemailer';
import { fail, settings } from '../lib/core.js';
import { credential } from './config.js';

export const mailReady = () => Boolean(credential('smtpHost') && credential('smtpFrom'));
const transport = () => {
  if (!mailReady()) fail(400, 'MAIL_NOT_CONFIGURED', 'Set up the email server first');
  const port = Number(settings().smtpPort) || 587;
  const user = credential('smtpUser');
  // 465 speaks TLS from the start. On the other ports a server that offers TLS must be used with it, except a test server on this machine.
  return nodemailer.createTransport({
    host: credential('smtpHost'),
    port,
    secure: port === 465,
    requireTLS: [587, 2525].includes(port) && !!user,
    ...(user ? { auth: { user, pass: credential('smtpPassword') } } : {}),
    connectionTimeout: 15e3,
    greetingTimeout: 15e3,
    socketTimeout: 30e3
  });
};
const escape = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** Plain text in, a simple readable email out. Addresses become links; nothing in the text can become HTML. */
export function letter(text) {
  const body = escape(text)
    .split(/\n{2,}/)
    .map(
      p =>
        `<p style="margin:0 0 16px">${p.replace(/\n/g, '<br>').replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, u => `<a href="${u}">${u}</a>`)}</p>`
    )
    .join('');
  return `<!doctype html><meta charset="utf-8"><body style="margin:0;padding:24px;font:16px/1.6 Arial,sans-serif;color:#1a1a1a"><div style="max-width:560px;margin:0 auto"><p style="margin:0 0 24px;font-weight:bold">${escape(String(getSettingSync('storeName', '') || ''))}</p>${body}</div>`;
}
export const sendMail = async ({ to, subject, text, html, headers }) =>
  (
    await transport().sendMail({
      from: credential('smtpFrom'),
      to,
      subject: subject.replace(/[\r\n]+/g, ' ').slice(0, 250),
      text,
      html: html ?? letter(text),
      headers
    })
  ).messageId;
export async function testMail(to) {
  try {
    await sendMail({ to, subject: 'Thư thử từ cửa hàng', text: 'Máy chủ email đã hoạt động.' });
  } catch (e) {
    if (e.status) throw e;
    fail(502, 'MAIL_FAILED', String(e.message).slice(0, 300));
  }
  return { to };
}
/** EverShop's own emails (order confirmation, password reset...) go through the same server. */
export function registerMail() {
  registerEmailService({
    sendEmail: ({ from, to, cc, bcc, replyTo, subject, body, text }) =>
      transport().sendMail({ from: from || credential('smtpFrom'), to, cc, bcc, replyTo, subject, html: body, text })
  });
}
