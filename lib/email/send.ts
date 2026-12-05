/**
 * Email sending utility for RenewalDesk
 * Supports multiple providers: Resend, SendGrid, Nodemailer (SMTP)
 * Configure via environment variables
 */

import { getServiceRoleSupabaseClient } from '@/lib/supabase/service-role';
import { EMAIL_TEMPLATES, EmailTemplateData, EmailTemplateKey } from './templates';

export type EmailProvider = 'resend' | 'sendgrid' | 'nodemailer' | 'console';

interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  from?: string;
  replyTo?: string;
}

interface EmailProviderConfig {
  provider: EmailProvider;
  fromEmail: string;
  fromName: string;
  // Resend
  resendApiKey?: string;
  // SendGrid
  sendgridApiKey?: string;
  // Nodemailer/SMTP
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  smtpSecure?: boolean;
}

function getEmailConfig(): EmailProviderConfig {
  const provider = (process.env.EMAIL_PROVIDER as EmailProvider) || 'console';

  return {
    provider,
    fromEmail: process.env.EMAIL_FROM_EMAIL || 'noreply@renewaldesk.chronyx.in',
    fromName: process.env.EMAIL_FROM_NAME || 'RenewalDesk',
    resendApiKey: process.env.RESEND_API_KEY,
    sendgridApiKey: process.env.SENDGRID_API_KEY,
    smtpHost: process.env.SMTP_HOST,
    smtpPort: process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT, 10) : 587,
    smtpUser: process.env.SMTP_USER,
    smtpPass: process.env.SMTP_PASS,
    smtpSecure: process.env.SMTP_SECURE === 'true',
  };
}

async function sendViaResend(
  options: SendEmailOptions,
  config: EmailProviderConfig
): Promise<{ success: boolean; id?: string; error?: string }> {
  if (!config.resendApiKey) {
    return { success: false, error: 'RESEND_API_KEY not configured' };
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${config.fromName} <${config.fromEmail}>`,
        to: Array.isArray(options.to) ? options.to : [options.to],
        subject: options.subject,
        html: options.html,
        text: options.text,
        reply_to: options.replyTo,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      return { success: false, error: data.message || 'Resend API error' };
    }

    return { success: true, id: data.id };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

async function sendViaSendGrid(
  options: SendEmailOptions,
  config: EmailProviderConfig
): Promise<{ success: boolean; id?: string; error?: string }> {
  if (!config.sendgridApiKey) {
    return { success: false, error: 'SENDGRID_API_KEY not configured' };
  }

  try {
    const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.sendgridApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [
          {
            to: Array.isArray(options.to)
              ? options.to.map((email) => ({ email }))
              : [{ email: options.to }],
            subject: options.subject,
          },
        ],
        from: { email: config.fromEmail, name: config.fromName },
        content: [
          { type: 'text/html', value: options.html },
          ...(options.text ? [{ type: 'text/plain', value: options.text }] : []),
        ],
        reply_to: options.replyTo ? { email: options.replyTo } : undefined,
      }),
    });

    if (!response.ok) {
      const data = await response.json();
      return { success: false, error: data.errors?.[0]?.message || 'SendGrid API error' };
    }

    return { success: true, id: response.headers.get('x-message-id') || undefined };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

async function sendViaNodemailer(
  options: SendEmailOptions,
  config: EmailProviderConfig
): Promise<{ success: boolean; id?: string; error?: string }> {
  if (!config.smtpHost || !config.smtpUser || !config.smtpPass) {
    return { success: false, error: 'SMTP credentials not configured' };
  }

  try {
    // Use require for truly dynamic loading - only runs on server
    const nodemailer = require('nodemailer');

    const transporter = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      auth: {
        user: config.smtpUser,
        pass: config.smtpPass,
      },
    });

    const info = await transporter.sendMail({
      from: `${config.fromName} <${config.fromEmail}>`,
      to: Array.isArray(options.to) ? options.to.join(', ') : options.to,
      subject: options.subject,
      html: options.html,
      text: options.text,
      replyTo: options.replyTo,
    });

    return { success: true, id: info.messageId };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

async function sendViaConsole(
  options: SendEmailOptions
): Promise<{ success: boolean; id?: string; error?: string }> {
  // Never log full recipient addresses, phone numbers, or email bodies in server logs
  const recipientCount = Array.isArray(options.to) ? options.to.length : 1;
  console.info(
    `[Email:console] Queued email (${recipientCount} recipient(s), htmlLength=${options.html.length})`
  );
  return { success: true, id: `console-${Date.now()}` };
}

/**
 * Main send email function
 */
export async function sendEmail(
  options: SendEmailOptions
): Promise<{ success: boolean; id?: string; error?: string }> {
  const config = getEmailConfig();

  const emailOptions: SendEmailOptions = {
    ...options,
    from: options.from || `${config.fromName} <${config.fromEmail}>`,
  };

  switch (config.provider) {
    case 'resend':
      return sendViaResend(emailOptions, config);
    case 'sendgrid':
      return sendViaSendGrid(emailOptions, config);
    case 'nodemailer':
      return sendViaNodemailer(emailOptions, config);
    case 'console':
    default:
      return sendViaConsole(emailOptions);
  }
}

/**
 * Send templated email
 */
export async function sendTemplatedEmail(
  templateKey: EmailTemplateKey,
  to: string | string[],
  data: EmailTemplateData,
  options?: { replyTo?: string }
): Promise<{ success: boolean; id?: string; error?: string }> {
  const template = EMAIL_TEMPLATES[templateKey];
  if (!template) {
    return { success: false, error: `Unknown template: ${templateKey}` };
  }

  const { subject, html, text } = template(data);

  return sendEmail({
    to,
    subject,
    html,
    text,
    replyTo: options?.replyTo,
  });
}

/**
 * Checks whether an email with this idempotency dedupeKey was already sent.
 */
export async function hasEmailBeenSent(dedupeKey: string): Promise<boolean> {
  if (!dedupeKey) return false;
  try {
    const supabase = getServiceRoleSupabaseClient();
    const { data, error } = await supabase
      .from('email_logs')
      .select('id')
      .eq('dedupe_key', dedupeKey)
      .eq('status', 'sent')
      .maybeSingle();

    if (error) {
      return false;
    }
    return Boolean(data?.id);
  } catch {
    return false;
  }
}

/**
 * Log email attempt to database for audit trail & idempotency using service_role.
 */
export async function logEmailAttempt(
  businessId: string,
  to: string | string[],
  templateKey: EmailTemplateKey | string,
  result: { success: boolean; id?: string; error?: string },
  dedupeKey?: string
): Promise<void> {
  try {
    const supabase = getServiceRoleSupabaseClient();
    const { error } = await supabase.from('email_logs').insert({
      business_id: businessId,
      recipient: Array.isArray(to) ? to.join(', ') : to,
      template_key: templateKey,
      status: result.success ? 'sent' : 'failed',
      provider_message_id: result.id || null,
      error_message: result.error || null,
      dedupe_key: dedupeKey || null,
      sent_at: new Date().toISOString(),
    });
    if (error && error.code !== '23505') {
      console.error('Failed to insert email log:', error.code);
    }
  } catch (err) {
    console.error('Failed to log email attempt:', err);
  }
}

/**
 * Send templated email with logging and optional idempotency dedupe key.
 */
export async function sendEmailWithLogging(
  businessId: string,
  templateKey: EmailTemplateKey,
  to: string | string[],
  data: EmailTemplateData,
  options?: { replyTo?: string; dedupeKey?: string }
): Promise<{ success: boolean; skipped?: boolean; id?: string; error?: string }> {
  if (options?.dedupeKey && (await hasEmailBeenSent(options.dedupeKey))) {
    return { success: true, skipped: true };
  }
  const result = await sendTemplatedEmail(templateKey, to, data, options);
  await logEmailAttempt(businessId, to, templateKey, result, options?.dedupeKey);
  return result;
}
