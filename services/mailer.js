import nodemailer from 'nodemailer';
import dotenv from 'dotenv';

dotenv.config();

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const RESEND_API_URL = process.env.RESEND_API_URL || 'https://api.resend.com/emails';

const SMTP_HOST = process.env.SMTP_HOST || 'smtp.gmail.com';
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '587', 10);
const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;

const EMAIL_FROM = process.env.EMAIL_FROM || 'Fortress Advisory <info@fortressriskadvisory.com>';
const ADMIN_NOTIFICATION_EMAIL = process.env.CONTACT_NOTIFICATION_EMAIL || process.env.ADMIN_EMAIL || 'info@fortressriskadvisory.com';

const hasSmtpConfig = Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS);
const hasResendConfig = Boolean(RESEND_API_KEY);
const explicitProvider = (process.env.EMAIL_PROVIDER || '').toLowerCase();
const EMAIL_PROVIDER = (explicitProvider === 'smtp' && !hasSmtpConfig && hasResendConfig)
  ? 'resend'
  : (explicitProvider || (hasResendConfig ? 'resend' : 'smtp')).toLowerCase();

let smtpTransporter = null;
if (EMAIL_PROVIDER === 'smtp' && hasSmtpConfig) {
  smtpTransporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
    connectionTimeout: 10000,
    socketTimeout: 10000,
  });
}

// -----------------------------------------------------------------------------
// Generic Send Email Function (handles SMTP, Resend, and Dev Log fallback)
// -----------------------------------------------------------------------------
export async function sendEmail({ to, subject, html, text }) {
  // 1. Resend API Mode
  if (EMAIL_PROVIDER === 'resend' && hasResendConfig) {
    try {
      const res = await fetch(RESEND_API_URL, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: EMAIL_FROM,
          to: Array.isArray(to) ? to : [to],
          subject,
          html,
          text: text || ''
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Resend error');
      console.log(`[Email Sent via Resend] To: ${to} | Subject: "${subject}"`);
      return { success: true, provider: 'resend', id: data.id };
    } catch (err) {
      console.error('[Resend Error]', err.message);
      return { success: false, error: err.message };
    }
  }

  // 2. SMTP Mode
  if (smtpTransporter) {
    try {
      const info = await smtpTransporter.sendMail({
        from: EMAIL_FROM,
        to,
        subject,
        html,
        text: text || ''
      });
      console.log(`[Email Sent via SMTP] To: ${to} | MessageId: ${info.messageId}`);
      return { success: true, provider: 'smtp', messageId: info.messageId };
    } catch (err) {
      console.error('[SMTP Error]', err.message);
      return { success: false, error: err.message };
    }
  }

  // 3. Development / Test Fallback (Log-Only Mode)
  console.log('------------------------------------------------------------');
  console.log(`[DEV MAILER LOG-ONLY] To: ${to}`);
  console.log(`Subject: ${subject}`);
  console.log('------------------------------------------------------------');
  return { success: true, provider: 'log-only', note: 'Configured SMTP credentials in .env to deliver real emails.' };
}

// -----------------------------------------------------------------------------
// Specific Email Workflows
// -----------------------------------------------------------------------------

// 1. New Contact Submission -> Notify Admin
export async function sendContactNotificationToAdmin(messageData, overrideTo) {
  const { fullName, organisation, email, phone, service, message, date } = messageData;

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
        .card { background: #ffffff; max-width: 600px; margin: 0 auto; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 12px rgba(3,37,67,0.06); }
        .header { background-color: #032543; padding: 28px 32px; color: #ffffff; }
        .header h1 { margin: 0; font-size: 22px; font-weight: 500; letter-spacing: -0.02em; }
        .header p { margin: 6px 0 0; color: #C8A84E; font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em; }
        .body { padding: 32px; }
        .field { margin-bottom: 20px; }
        .label { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; margin-bottom: 4px; }
        .value { font-size: 16px; color: #0f172a; font-weight: 500; }
        .message-box { background: #f1f5f9; padding: 16px 20px; border-left: 4px solid #C8A84E; border-radius: 4px; margin-top: 8px; font-size: 15px; line-height: 1.6; color: #334155; }
        .footer { background: #f8fafc; padding: 20px 32px; border-top: 1px solid #e2e8f0; font-size: 13px; color: #94a3b8; text-align: center; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="header">
          <p>Fortress Advisory Management System</p>
          <h1>New Client Inquiry Received</h1>
        </div>
        <div class="body">
          <div class="field">
            <div class="label">Client Name</div>
            <div class="value">${escapeHtml(fullName)}</div>
          </div>
          <div class="field">
            <div class="label">Organisation</div>
            <div class="value">${escapeHtml(organisation || 'Not Specified')}</div>
          </div>
          <div class="field">
            <div class="label">Email Address</div>
            <div class="value"><a href="mailto:${escapeHtml(email)}" style="color: #032543; text-decoration: underline;">${escapeHtml(email)}</a></div>
          </div>
          ${phone ? `
          <div class="field">
            <div class="label">Phone Number</div>
            <div class="value">${escapeHtml(phone)}</div>
          </div>` : ''}
          ${service ? `
          <div class="field">
            <div class="label">Service of Interest</div>
            <div class="value">${escapeHtml(service)}</div>
          </div>` : ''}
          <div class="field">
            <div class="label">Inquiry Message</div>
            <div class="message-box">${escapeHtml(message).replace(/\n/g, '<br>')}</div>
          </div>
        </div>
        <div class="footer">
          Received on ${escapeHtml(date)} &bull; Manage this inquiry in your Fortress Advisory Admin Portal.
        </div>
      </div>
    </body>
    </html>
  `;

  return sendEmail({
    to: overrideTo || ADMIN_NOTIFICATION_EMAIL,
    subject: `[New Inquiry] ${fullName} - ${organisation || 'Fortress Advisory'}`,
    html,
    text: `New Inquiry from ${fullName} (${email})\nOrganisation: ${organisation || 'N/A'}\nMessage: ${message}`
  });
}

// 2. Client Auto-Responder Acknowledgement
export async function sendContactAcknowledgementToClient({ fullName, email, service }) {
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
        .card { background: #ffffff; max-width: 600px; margin: 0 auto; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 12px rgba(3,37,67,0.06); }
        .header { background-color: #032543; padding: 32px; color: #ffffff; text-align: center; }
        .header h1 { margin: 0; font-size: 24px; font-weight: 500; }
        .header p { margin: 8px 0 0; color: #C8A84E; font-size: 13px; text-transform: uppercase; letter-spacing: 0.08em; }
        .body { padding: 36px 32px; font-size: 16px; line-height: 1.7; color: #334155; }
        .body p { margin-top: 0; }
        .callout { background-color: #f8fafc; border-left: 3px solid #032543; padding: 16px 20px; margin: 24px 0; border-radius: 4px; font-size: 15px; color: #475569; }
        .footer { background: #f8fafc; padding: 24px; border-top: 1px solid #e2e8f0; font-size: 13px; color: #64748b; text-align: center; line-height: 1.5; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="header">
          <p>Safeguarding Integrity &bull; Enabling Ethical Leadership</p>
          <h1>Fortress Advisory</h1>
        </div>
        <div class="body">
          <p>Dear ${escapeHtml(fullName)},</p>
          <p>Thank you for reaching out to Fortress Advisory. We have received your inquiry and appreciate your interest in our advisory services.</p>
          <div class="callout">
            A member of our principal advisory team will carefully review your requirements and follow up with you within one to two business days.
          </div>
          <p>If your matter is urgent or requires confidential preliminary escalation, please feel free to reply directly to this email.</p>
          <p style="margin-bottom: 0;">Warm regards,<br><strong style="color: #032543;">The Fortress Advisory Team</strong></p>
        </div>
        <div class="footer">
          &copy; ${new Date().getFullYear()} Fortress Advisory. All rights reserved.<br>
          Independent Corporate Governance, Ethics & Fraud Risk Advisory.
        </div>
      </div>
    </body>
    </html>
  `;

  return sendEmail({
    to: email,
    subject: 'Thank you for contacting Fortress Advisory',
    html,
    text: `Dear ${fullName},\n\nThank you for contacting Fortress Advisory. We have received your inquiry and our principal advisory team will get in touch shortly.\n\nWarm regards,\nFortress Advisory Team`
  });
}

// 3. Newsletter Welcome Email
export async function sendNewsletterWelcomeEmail(subscriberEmail) {
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; }
        .card { background: #ffffff; max-width: 600px; margin: 0 auto; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; }
        .header { background-color: #032543; padding: 36px 32px; color: #ffffff; text-align: center; }
        .header h1 { margin: 0; font-size: 24px; font-weight: 500; }
        .header p { margin: 8px 0 0; color: #C8A84E; font-size: 13px; text-transform: uppercase; letter-spacing: 0.08em; }
        .body { padding: 36px 32px; font-size: 16px; line-height: 1.7; color: #334155; }
        .footer { background: #f8fafc; padding: 24px; border-top: 1px solid #e2e8f0; font-size: 13px; color: #94a3b8; text-align: center; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="header">
          <p>Fortress Advisory Perspectives</p>
          <h1>Welcome to Executive Insights</h1>
        </div>
        <div class="body">
          <p>Thank you for subscribing to Fortress Advisory's Executive Insights.</p>
          <p>You will receive occasional, curated perspectives on corporate governance, ethics and integrity frameworks, fraud prevention strategies, and responsible leadership across Africa and international jurisdictions.</p>
          <p>We respect your privacy and will never share your email address.</p>
          <p style="margin-bottom: 0;">Sincerely,<br><strong style="color: #032543;">Fortress Advisory</strong></p>
        </div>
        <div class="footer">
          You are receiving this email because you subscribed on fortressriskadvisory.com.<br>
          &copy; ${new Date().getFullYear()} Fortress Advisory. All rights reserved.
        </div>
      </div>
    </body>
    </html>
  `;

  return sendEmail({
    to: subscriberEmail,
    subject: 'Welcome to Fortress Advisory Executive Insights',
    html,
    text: 'Thank you for subscribing to Fortress Advisory Executive Insights.'
  });
}

// 4. Admin Sign-In Email (Security Alert / Portal Access Notice)
export async function sendAdminSignInEmail({ email, adminName = 'Administrator', ip = 'Unknown', userAgent = 'Web Browser', loginUrl = '' }) {
  const timestamp = new Date().toUTCString();
  const portalUrl = loginUrl || process.env.FRONTEND_ADMIN_URL || 'https://fortressriskadvisory.com/admin';

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
        .card { background: #ffffff; max-width: 600px; margin: 0 auto; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; }
        .header { background-color: #032543; padding: 32px; color: #ffffff; }
        .header p { margin: 0 0 8px; color: #C8A84E; font-size: 13px; text-transform: uppercase; letter-spacing: 0.08em; }
        .header h1 { margin: 0; font-size: 22px; font-weight: 500; }
        .body { padding: 32px; font-size: 16px; line-height: 1.65; color: #334155; }
        .meta { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 16px 20px; margin: 20px 0; font-size: 14px; color: #475569; }
        .meta div { margin-bottom: 6px; }
        .meta div:last-child { margin-bottom: 0; }
        .btn { display: inline-block; background-color: #032543; color: #ffffff !important; padding: 12px 24px; border-radius: 9999px; text-decoration: none; font-size: 15px; font-weight: 500; margin-top: 8px; }
        .footer { background: #f8fafc; padding: 20px 32px; border-top: 1px solid #e2e8f0; font-size: 13px; color: #94a3b8; text-align: center; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="header">
          <p>Fortress Advisory Admin Portal</p>
          <h1>Administrator Sign-In Notification</h1>
        </div>
        <div class="body">
          <p style="margin-top: 0;">Hello ${escapeHtml(adminName)},</p>
          <p>A sign-in to the <strong>Fortress Advisory Management Console</strong> was recorded for your administrator account.</p>
          <div class="meta">
            <div><strong>Account:</strong> ${escapeHtml(email)}</div>
            <div><strong>Time (UTC):</strong> ${escapeHtml(timestamp)}</div>
            <div><strong>IP Address:</strong> ${escapeHtml(ip)}</div>
            <div><strong>Device / Browser:</strong> ${escapeHtml(userAgent)}</div>
          </div>
          <p>If this was you, no action is needed. If you did not initiate this sign-in, please open Settings in your Admin Console immediately and change your password.</p>
          <a href="${escapeHtml(portalUrl)}" class="btn">Open Admin Console</a>
        </div>
        <div class="footer">
          &copy; ${new Date().getFullYear()} Fortress Advisory. Automated Security Notification.
        </div>
      </div>
    </body>
    </html>
  `;

  return sendEmail({
    to: email,
    subject: 'Fortress Advisory Admin Sign-In Notification',
    html,
    text: `Hello ${adminName},\n\nA sign-in to the Fortress Advisory Admin Console was recorded for ${email} at ${timestamp} (IP: ${ip}).\nIf this wasn't you, please change your password immediately in Admin Settings.`
  });
}

// 5. Admin Password Changed Security Email
export async function sendPasswordChangedEmail({ email, adminName = 'Administrator' }) {
  const timestamp = new Date().toUTCString();
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
        .card { background: #ffffff; max-width: 600px; margin: 0 auto; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; }
        .header { background-color: #032543; padding: 32px; color: #ffffff; }
        .header p { margin: 0 0 8px; color: #C8A84E; font-size: 13px; text-transform: uppercase; letter-spacing: 0.08em; }
        .header h1 { margin: 0; font-size: 22px; font-weight: 500; }
        .body { padding: 32px; font-size: 16px; line-height: 1.65; color: #334155; }
        .footer { background: #f8fafc; padding: 20px 32px; border-top: 1px solid #e2e8f0; font-size: 13px; color: #94a3b8; text-align: center; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="header">
          <p>Fortress Advisory Security</p>
          <h1>Administrator Password Updated</h1>
        </div>
        <div class="body">
          <p style="margin-top: 0;">Hello ${escapeHtml(adminName)},</p>
          <p>Your Fortress Advisory administrator password for <strong>${escapeHtml(email)}</strong> was successfully updated on ${escapeHtml(timestamp)}.</p>
          <p>If you did not perform this change, please contact your system administrator immediately.</p>
        </div>
        <div class="footer">
          &copy; ${new Date().getFullYear()} Fortress Advisory. All rights reserved.
        </div>
      </div>
    </body>
    </html>
  `;

  return sendEmail({
    to: email,
    subject: 'Fortress Advisory: Administrator Password Changed',
    html,
    text: `Hello ${adminName}, your Fortress Advisory administrator password for ${email} was updated on ${timestamp}.`
  });
}

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
