/**
 * Email templates for RenewalDesk notifications
 * All templates are in English with Indian context
 */

export interface EmailTemplateData {
  businessName: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  serviceName?: string;
  dueDate?: string;
  amount?: number;
  planName?: string;
  planId?: string;
  trialDaysLeft?: number;
  trialExpiresAt?: string;
  invoiceUrl?: string;
  loginUrl?: string;
  supportEmail?: string;
  // Weekly Digest fields
  overdueCount?: number;
  dueTodayCount?: number;
  dueThisWeekCount?: number;
  completedCount?: number;
  revenueCollected?: number;
}

function getBaseSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || 'https://renewaldesk.chronyx.in').replace(/\/$/, '');
}

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export const EMAIL_TEMPLATES = {
  // Trial Notifications
  trialStarted: (data: EmailTemplateData) => {
    const baseUrl = getBaseSiteUrl();
    const dashboardUrl = data.loginUrl || `${baseUrl}/dashboard`;
    const supportEmail = data.supportEmail || 'support@renewaldesk.chronyx.in';
    const supportHref = supportEmail.startsWith('mailto:') ? supportEmail : `mailto:${supportEmail}`;

    return {
      subject: `🎉 Your 14-Day Free Trial Has Started — ${data.businessName}`,
      html: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%); padding: 30px; border-radius: 12px 12px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 24px;">Welcome to RenewalDesk!</h1>
          <p style="color: #bfdbfe; margin: 8px 0 0;">Your 14-day free trial is now active</p>
        </div>
        <div style="background: #f8fafc; padding: 30px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0; border-top: none;">
          <p style="font-size: 16px;">Hi there,</p>
          <p>Your free trial for <strong>${esc(data.businessName)}</strong> has been activated. You now have <strong>14 days</strong> to explore all features with up to <strong>25 active customers</strong> — no credit card required.</p>
          
          <div style="background: white; padding: 20px; border-radius: 8px; border: 1px solid #e2e8f0; margin: 20px 0;">
            <h3 style="margin: 0 0 12px; color: #1e40af;">What's Included in Your Trial:</h3>
            <ul style="margin: 0; padding-left: 20px; color: #374151;">
              <li>Full renewal tracking & due-date engine</li>
              <li>1-click WhatsApp reminders (wa.me links)</li>
              <li>Multi-appliance customer profiles</li>
              <li>CSV/Excel customer import</li>
              <li>Revenue analytics & recovery tracking</li>
              <li>5 lifecycle WhatsApp templates + AI generator</li>
              <li>Interactive hands-on tutorial</li>
            </ul>
          </div>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${esc(dashboardUrl)}" 
               style="background: #2563eb; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; display: inline-block;">
              Open Your Dashboard
            </a>
          </div>

          <p style="color: #6b7280; font-size: 14px;">
            Need help? Check out Settings &rarr; Help &amp; Tutorial or reply to this email — we're here to help you succeed.
          </p>

          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
          <p style="color: #9ca3af; font-size: 12px; text-align: center;">
            RenewalDesk — Built for Indian recurring service businesses<br>
            <a href="${esc(supportHref)}" style="color: #6b7280;">${esc(supportEmail)}</a>
          </p>
        </div>
      </body>
      </html>
    `,
      text: `Welcome to RenewalDesk! Your 14-day free trial for ${data.businessName} has started. You have 14 days to explore all features with up to 25 active customers. Open your dashboard: ${dashboardUrl}`,
    };
  },

  trialExpiringSoon: (data: EmailTemplateData) => {
    const baseUrl = getBaseSiteUrl();
    const pricingUrl = data.loginUrl || `${baseUrl}/pricing`;
    const supportEmail = data.supportEmail || 'support@renewaldesk.chronyx.in';
    const supportHref = supportEmail.startsWith('mailto:') ? supportEmail : `mailto:${supportEmail}`;

    return {
      subject: `⏰ ${data.trialDaysLeft} Days Left in Your RenewalDesk Trial — ${data.businessName}`,
      html: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); padding: 30px; border-radius: 12px 12px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 24px;">Trial Ending Soon</h1>
          <p style="color: #fef3c7; margin: 8px 0 0;">${esc(data.trialDaysLeft)} days remaining</p>
        </div>
        <div style="background: #f8fafc; padding: 30px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0; border-top: none;">
          <p style="font-size: 16px;">Hi there,</p>
          <p>Your 14-day free trial for <strong>${esc(data.businessName)}</strong> expires in <strong>${esc(data.trialDaysLeft)} day${data.trialDaysLeft !== 1 ? 's' : ''}</strong> (on ${esc(data.trialExpiresAt)}).</p>
          
          <div style="background: #fef3c7; padding: 16px; border-radius: 8px; border-left: 4px solid #f59e0b; margin: 20px 0;">
            <p style="margin: 0; color: #92400e;"><strong>What happens when the trial ends:</strong></p>
            <ul style="margin: 8px 0 0; padding-left: 20px; color: #92400e;">
              <li>All your customer data, service history & templates are preserved</li>
              <li>Adding/importing new customers will be paused</li>
              <li>No automatic charges — you choose a plan when ready</li>
            </ul>
          </div>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${esc(pricingUrl)}" 
               style="background: #d97706; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; display: inline-block;">
              Choose Your Plan
            </a>
          </div>

          <p style="color: #6b7280; font-size: 14px;">
            Plans start at just <strong>₹49/month</strong> (Starter) with the <strong>Founding Lifetime</strong> offer at <strong>₹599 one-time</strong> (limited to 25 seats).
          </p>

          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
          <p style="color: #9ca3af; font-size: 12px; text-align: center;">
            RenewalDesk — Built for Indian recurring service businesses<br>
            <a href="${esc(supportHref)}" style="color: #6b7280;">${esc(supportEmail)}</a>
          </p>
        </div>
      </body>
      </html>
    `,
      text: `Your RenewalDesk trial for ${data.businessName} expires in ${data.trialDaysLeft} day(s). All your data is preserved. Choose a plan starting at ₹49/month: ${pricingUrl}`,
    };
  },

  trialExpired: (data: EmailTemplateData) => {
    const baseUrl = getBaseSiteUrl();
    const pricingUrl = data.loginUrl || `${baseUrl}/pricing`;
    const supportEmail = data.supportEmail || 'support@renewaldesk.chronyx.in';
    const supportHref = supportEmail.startsWith('mailto:') ? supportEmail : `mailto:${supportEmail}`;

    return {
      subject: `📋 Your RenewalDesk Trial Has Ended — ${data.businessName}`,
      html: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%); padding: 30px; border-radius: 12px 12px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 24px;">Trial Expired</h1>
          <p style="color: #fecaca; margin: 8px 0 0;">Your 14-day free trial has concluded</p>
        </div>
        <div style="background: #f8fafc; padding: 30px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0; border-top: none;">
          <p style="font-size: 16px;">Hi there,</p>
          <p>Your free trial for <strong>${esc(data.businessName)}</strong> has ended. <strong>All your data is safe and preserved</strong> — customers, service history, templates, and revenue records.</p>
          
          <div style="background: #fef2f2; padding: 16px; border-radius: 8px; border-left: 4px solid #ef4444; margin: 20px 0;">
            <p style="margin: 0; color: #991b1b;"><strong>Current status:</strong></p>
            <ul style="margin: 8px 0 0; padding-left: 20px; color: #991b1b;">
              <li>✅ Read-only access to all existing records</li>
              <li>❌ Cannot add or import new customers</li>
              <li>❌ Cannot create new service schedules</li>
            </ul>
          </div>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${esc(pricingUrl)}" 
               style="background: #dc2626; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; display: inline-block;">
              Upgrade to Continue
            </a>
          </div>

          <p style="color: #6b7280; font-size: 14px;">
            Pick a plan that fits: <strong>Starter ₹49/mo</strong> (25 customers) &rarr; <strong>Large Business ₹399/mo</strong> (2,000 customers) or <strong>Founding Lifetime ₹599 one-time</strong> (100 customers, 25 seats only).
          </p>

          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
          <p style="color: #9ca3af; font-size: 12px; text-align: center;">
            RenewalDesk — Built for Indian recurring service businesses<br>
            <a href="${esc(supportHref)}" style="color: #6b7280;">${esc(supportEmail)}</a>
          </p>
        </div>
      </body>
      </html>
    `,
      text: `Your RenewalDesk trial for ${data.businessName} has expired. All your data is preserved. Upgrade to continue adding customers: ${pricingUrl}`,
    };
  },

  // Billing Notifications
  paymentFailed: (data: EmailTemplateData) => {
    const baseUrl = getBaseSiteUrl();
    const billingUrl = data.loginUrl || `${baseUrl}/billing`;
    const supportEmail = data.supportEmail || 'support@renewaldesk.chronyx.in';
    const supportHref = supportEmail.startsWith('mailto:') ? supportEmail : `mailto:${supportEmail}`;

    return {
      subject: `❌ Payment Failed — ${data.planName || data.planId || 'Subscription'} Plan Renewal for ${data.businessName}`,
      html: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%); padding: 30px; border-radius: 12px 12px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 24px;">Payment Unsuccessful</h1>
          <p style="color: #fecaca; margin: 8px 0 0;">Action required to maintain your subscription</p>
        </div>
        <div style="background: #f8fafc; padding: 30px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0; border-top: none;">
          <p style="font-size: 16px;">Hi there,</p>
          <p>We attempted to charge your payment method for the <strong>${esc(data.planName || data.planId || 'subscription')}</strong> plan renewal for <strong>${esc(data.businessName)}</strong>, but the payment was declined.</p>
          
          <div style="background: #fef2f2; padding: 16px; border-radius: 8px; border-left: 4px solid #ef4444; margin: 20px 0;">
            <p style="margin: 0; color: #991b1b;"><strong>What happens next:</strong></p>
            <ul style="margin: 8px 0 0; padding-left: 20px; color: #991b1b;">
              <li>Razorpay will automatically retry in 24 hours</li>
              <li>Your workspace remains active during retry period</li>
              <li>If all retries fail, subscription will be paused</li>
            </ul>
          </div>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${esc(billingUrl)}" 
               style="background: #dc2626; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; display: inline-block;">
              Update Payment Method
            </a>
          </div>

          <p style="color: #6b7280; font-size: 14px;">
            Common reasons: insufficient funds, expired card, bank security block. Update your payment method or contact your bank to authorize the transaction.
          </p>

          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
          <p style="color: #9ca3af; font-size: 12px; text-align: center;">
            RenewalDesk — Built for Indian recurring service businesses<br>
            <a href="${esc(supportHref)}" style="color: #6b7280;">${esc(supportEmail)}</a>
          </p>
        </div>
      </body>
      </html>
    `,
      text: `Payment failed for your ${data.planName || data.planId || 'subscription'} plan renewal for ${data.businessName}. Update your payment method: ${billingUrl}`,
    };
  },

  paymentSuccess: (data: EmailTemplateData) => {
    const supportEmail = data.supportEmail || 'support@renewaldesk.chronyx.in';
    const supportHref = supportEmail.startsWith('mailto:') ? supportEmail : `mailto:${supportEmail}`;

    return {
      subject: `✅ Payment Confirmed — ${data.planName} Plan for ${data.businessName}`,
      html: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #22c55e 0%, #16a34a 100%); padding: 30px; border-radius: 12px 12px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 24px;">Payment Successful</h1>
          <p style="color: #dcfce7; margin: 8px 0 0;">Your subscription is active</p>
        </div>
        <div style="background: #f8fafc; padding: 30px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0; border-top: none;">
          <p style="font-size: 16px;">Hi there,</p>
          <p>Your payment of <strong>₹${data.amount?.toLocaleString('en-IN')}</strong> for the <strong>${esc(data.planName)}</strong> plan has been confirmed. Your workspace <strong>${esc(data.businessName)}</strong> is now active with <strong>${data.planName === 'Founding Lifetime' ? '100' : 'full plan capacity'}</strong> customer limit.</p>
          
          ${data.invoiceUrl ? `
          <div style="text-align: center; margin: 30px 0;">
            <a href="${esc(data.invoiceUrl)}" 
               style="background: #2563eb; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; display: inline-block;">
              Download Invoice
            </a>
          </div>
          ` : ''}

          <p style="color: #6b7280; font-size: 14px;">
            ${data.planName === 'Founding Lifetime'
              ? 'Thank you for being a founding member! Your one-time payment grants lifetime access with no recurring fees.'
              : 'Next renewal: Your subscription will auto-renew monthly. You can manage or cancel anytime from Billing settings.'}
          </p>

          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
          <p style="color: #9ca3af; font-size: 12px; text-align: center;">
            RenewalDesk — Built for Indian recurring service businesses<br>
            <a href="${esc(supportHref)}" style="color: #6b7280;">${esc(supportEmail)}</a>
          </p>
        </div>
      </body>
      </html>
    `,
      text: `Payment confirmed for ${data.planName} plan (${data.businessName}). Amount: ₹${data.amount?.toLocaleString('en-IN')}. ${data.invoiceUrl ? `Invoice: ${data.invoiceUrl}` : ''}`,
    };
  },

  // Renewal Reminders (for business owner)
  overdueReminder: (data: EmailTemplateData) => {
    const baseUrl = getBaseSiteUrl();
    const dashboardUrl = data.loginUrl || `${baseUrl}/dashboard`;

    return {
      subject: `📋 ${data.customerName} — ${data.serviceName} Overdue (${data.dueDate})`,
      html: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%); padding: 30px; border-radius: 12px 12px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 24px;">Overdue Service</h1>
          <p style="color: #fecaca; margin: 8px 0 0;">${esc(data.businessName)}</p>
        </div>
        <div style="background: #f8fafc; padding: 30px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0; border-top: none;">
          <p style="font-size: 16px;">Hi,</p>
          <p><strong>${esc(data.customerName)}</strong> has an overdue service:</p>
          
          <div style="background: white; padding: 20px; border-radius: 8px; border: 1px solid #e2e8f0; margin: 20px 0;">
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="padding: 8px 0; color: #6b7280; font-size: 14px;">Service</td>
                <td style="padding: 8px 0; font-weight: 600; color: #1f2937;">${esc(data.serviceName)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280; font-size: 14px;">Due Date</td>
                <td style="padding: 8px 0; font-weight: 600; color: #ef4444;">${esc(data.dueDate)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280; font-size: 14px;">Phone</td>
                <td style="padding: 8px 0; color: #1f2937;">${esc(data.customerPhone)}</td>
              </tr>
            </table>
          </div>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${esc(dashboardUrl)}" 
               style="background: #dc2626; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; display: inline-block;">
              Send WhatsApp Reminder
            </a>
          </div>

          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
          <p style="color: #9ca3af; font-size: 12px; text-align: center;">
            RenewalDesk — Built for Indian recurring service businesses
          </p>
        </div>
      </body>
      </html>
    `,
      text: `Overdue: ${data.customerName} — ${data.serviceName} was due on ${data.dueDate}. Send reminder: ${dashboardUrl}`,
    };
  },

  // Weekly Digest
  weeklyDigest: (data: EmailTemplateData) => {
    const baseUrl = getBaseSiteUrl();
    const dashboardUrl = data.loginUrl || `${baseUrl}/dashboard`;
    const overdueCount = data.overdueCount ?? 0;
    const dueTodayCount = data.dueTodayCount ?? 0;
    const dueThisWeekCount = data.dueThisWeekCount ?? 0;
    const completedCount = data.completedCount ?? 0;
    const revenueCollected = data.revenueCollected ?? 0;

    return {
      subject: `📊 Weekly Renewal Summary — ${data.businessName} (${overdueCount} overdue, ${dueTodayCount} due today)`,
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%); padding: 30px; border-radius: 12px 12px 0 0; text-align: center;">
            <h1 style="color: white; margin: 0; font-size: 24px;">Weekly Renewal Summary</h1>
            <p style="color: #bfdbfe; margin: 8px 0 0;">${esc(data.businessName)}</p>
          </div>
          <div style="background: #f8fafc; padding: 30px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0; border-top: none;">
            <p style="font-size: 16px;">Hi there,</p>
            <p>Here's your renewal activity for the past week:</p>
            
            <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin: 24px 0;">
              <div style="background: #fef2f2; padding: 16px; border-radius: 8px; text-align: center; border-left: 4px solid #ef4444;">
                <p style="font-size: 28px; font-weight: 700; color: #ef4444; margin: 0;">${overdueCount}</p>
                <p style="font-size: 12px; color: #991b1b; margin: 4px 0 0;">Overdue</p>
              </div>
              <div style="background: #fffbeb; padding: 16px; border-radius: 8px; text-align: center; border-left: 4px solid #f59e0b;">
                <p style="font-size: 28px; font-weight: 700; color: #f59e0b; margin: 0;">${dueTodayCount}</p>
                <p style="font-size: 12px; color: #92400e; margin: 4px 0 0;">Due Today</p>
              </div>
              <div style="background: #eff6ff; padding: 16px; border-radius: 8px; text-align: center; border-left: 4px solid #3b82f6;">
                <p style="font-size: 28px; font-weight: 700; color: #3b82f6; margin: 0;">${dueThisWeekCount}</p>
                <p style="font-size: 12px; color: #1e40af; margin: 4px 0 0;">Due This Week</p>
              </div>
              <div style="background: #f0fdf4; padding: 16px; border-radius: 8px; text-align: center; border-left: 4px solid #22c55e;">
                <p style="font-size: 28px; font-weight: 700; color: #22c55e; margin: 0;">${completedCount}</p>
                <p style="font-size: 12px; color: #166534; margin: 4px 0 0;">Completed</p>
              </div>
            </div>

            <div style="background: #f0fdf4; padding: 16px; border-radius: 8px; border-left: 4px solid #22c55e; margin: 20px 0;">
              <p style="margin: 0; color: #166534;"><strong>Revenue Collected This Week: ₹${revenueCollected.toLocaleString('en-IN')}</strong></p>
            </div>

            <div style="text-align: center; margin: 30px 0;">
              <a href="${esc(dashboardUrl)}" 
                 style="background: #2563eb; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; display: inline-block;">
                View Dashboard
              </a>
            </div>

            <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
            <p style="color: #9ca3af; font-size: 12px; text-align: center;">
              RenewalDesk — Built for Indian recurring service businesses
            </p>
          </div>
        </body>
        </html>
      `,
      text: `Weekly Summary for ${data.businessName}: ${overdueCount} overdue, ${dueTodayCount} due today, ${dueThisWeekCount} due this week, ${completedCount} completed. Revenue: ₹${revenueCollected.toLocaleString('en-IN')}. Dashboard: ${dashboardUrl}`,
    };
  },
} as const;

export type EmailTemplateKey = keyof typeof EMAIL_TEMPLATES;
