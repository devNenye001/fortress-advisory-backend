import {
  getSubscribers,
  addSubscriber as dbAddSubscriber,
  removeSubscriber as dbRemoveSubscriber,
  getAdminSettings
} from '../db.js';
import {
  sendNewsletterWelcomeEmail,
  sendEmail
} from '../services/mailer.js';

// Public: Subscribe to newsletter
export async function subscribe(req, res) {
  try {
    const { email } = req.body;

    if (!email || !email.includes('@') || !email.includes('.')) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address.'
      });
    }

    const { subscriber, isNew } = await dbAddSubscriber(email);

    if (isNew) {
      const settings = await getAdminSettings().catch(() => ({}));
      if (settings.sendNewsletterWelcome !== false) {
        sendNewsletterWelcomeEmail(subscriber.email).catch(err => {
          console.error('[Background Welcome Email Error]', err.message);
        });
      }
    }

    return res.status(200).json({
      success: true,
      message: isNew
        ? 'Thank you for subscribing to Fortress Advisory Executive Insights!'
        : 'You are already subscribed to Fortress Advisory updates.',
      data: subscriber
    });
  } catch (err) {
    console.error('subscribe error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to complete subscription. Please try again.'
    });
  }
}

// Public: Unsubscribe from newsletter
export async function unsubscribe(req, res) {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Email address is required.' });
    }

    await dbRemoveSubscriber(email);
    return res.status(200).json({
      success: true,
      message: 'You have been successfully unsubscribed from Fortress Advisory insights.'
    });
  } catch (err) {
    console.error('unsubscribe error:', err);
    return res.status(500).json({ success: false, message: 'Failed to process unsubscribe.' });
  }
}

// Admin: Get all subscribers
export async function getAllSubscribers(req, res) {
  try {
    const { search } = req.query;
    const subscribers = await getSubscribers({ search });
    return res.status(200).json({
      success: true,
      count: subscribers.length,
      data: subscribers
    });
  } catch (err) {
    console.error('getAllSubscribers error:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve subscribers.' });
  }
}

// Admin: Remove subscriber
export async function deleteSubscriber(req, res) {
  try {
    const { id } = req.params;
    const deleted = await dbRemoveSubscriber(id);

    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Subscriber not found.'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Subscriber removed successfully.'
    });
  } catch (err) {
    console.error('deleteSubscriber error:', err);
    return res.status(500).json({ success: false, message: 'Failed to remove subscriber.' });
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function buildNewsletterHtml({ subject, headline, lead, ctaText, ctaLink, htmlContent }) {
  return htmlContent || `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
        .container { max-width: 620px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; }
        .hero { background-color: #032543; padding: 40px 32px; color: #ffffff; }
        .tag { color: #C8A84E; font-size: 13px; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 600; margin: 0 0 10px; }
        .title { font-size: 26px; font-weight: 500; margin: 0; line-height: 1.3; }
        .content { padding: 36px 32px; font-size: 16px; line-height: 1.7; color: #334155; }
        .btn-wrap { margin-top: 32px; }
        .btn { display: inline-block; background-color: #032543; color: #ffffff !important; padding: 14px 28px; border-radius: 9999px; text-decoration: none; font-size: 15px; font-weight: 500; }
        .footer { background: #f8fafc; padding: 24px 32px; border-top: 1px solid #e2e8f0; font-size: 13px; color: #94a3b8; line-height: 1.6; text-align: center; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="hero">
          <div class="tag">Fortress Advisory &bull; Executive Insights</div>
          <h1 class="title">${headline || subject}</h1>
        </div>
        <div class="content">
          <p>${(lead || '').replace(/\n/g, '<br>')}</p>
          ${ctaText ? `
          <div class="btn-wrap">
            <a href="${ctaLink || 'https://fortressriskadvisory.com'}" class="btn">${ctaText} &rarr;</a>
          </div>` : ''}
        </div>
        <div class="footer">
          Sent to Fortress Advisory subscribers &bull; Safeguarding Integrity &bull; Enabling Ethical Leadership<br>
          &copy; ${new Date().getFullYear()} Fortress Advisory. All rights reserved.
        </div>
      </div>
    </body>
    </html>
  `;
}

// Admin: Send test newsletter to a single recipient
export async function sendTestNewsletter(req, res) {
  try {
    const { testEmail, subject, headline, lead, ctaText, ctaLink, htmlContent } = req.body;
    const recipient = (testEmail || req.admin?.email || '').trim();

    if (!recipient || !recipient.includes('@')) {
      return res.status(400).json({
        success: false,
        message: 'A valid recipient email address is required for a test send.'
      });
    }

    if (!subject || (!headline && !htmlContent)) {
      return res.status(400).json({
        success: false,
        message: 'Subject and content/headline are required.'
      });
    }

    const emailHtml = buildNewsletterHtml({ subject, headline, lead, ctaText, ctaLink, htmlContent });
    const result = await sendEmail({
      to: recipient,
      subject: `[Test] ${subject}`,
      html: emailHtml,
      text: `${headline || subject}\n\n${lead || ''}`
    });

    if (!result?.success) {
      return res.status(502).json({
        success: false,
        message: `Email delivery failed: ${result?.error || 'Mailer error'}`
      });
    }

    return res.status(200).json({
      success: true,
      message: `Test newsletter sent to ${recipient} via ${result.provider || 'mailer'}.`,
      provider: result.provider
    });
  } catch (err) {
    console.error('sendTestNewsletter error:', err);
    return res.status(500).json({ success: false, message: 'Failed to send test newsletter.' });
  }
}

// Admin: Broadcast newsletter to subscribers
export async function broadcastNewsletter(req, res) {
  try {
    const { subject, headline, lead, ctaText, ctaLink, htmlContent } = req.body;

    if (!subject || (!headline && !htmlContent)) {
      return res.status(400).json({
        success: false,
        message: 'Subject and content/headline are required to broadcast a newsletter.'
      });
    }

    const subscribers = await getSubscribers();
    const activeSubscribers = subscribers.filter(s => s.status === 'Active');

    if (activeSubscribers.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No active subscribers found to broadcast to.'
      });
    }

    const emailHtml = buildNewsletterHtml({ subject, headline, lead, ctaText, ctaLink, htmlContent });

    let sentCount = 0;
    let failedCount = 0;
    let lastProvider = 'mailer';
    const failures = [];

    for (let i = 0; i < activeSubscribers.length; i++) {
      const sub = activeSubscribers[i];
      try {
        const result = await sendEmail({
          to: sub.email,
          subject,
          html: emailHtml,
          text: `${headline || subject}\n\n${lead || ''}`
        });
        if (result?.provider) lastProvider = result.provider;
        if (result?.success) {
          sentCount++;
        } else {
          failedCount++;
          failures.push({ email: sub.email, error: result?.error || 'Unknown delivery failure' });
        }
      } catch (e) {
        failedCount++;
        failures.push({ email: sub.email, error: e.message });
        console.error(`Failed to send newsletter to ${sub.email}:`, e.message);
      }

      // Respect Resend 2 req/sec default rate limit between consecutive sends
      if (i < activeSubscribers.length - 1) {
        await sleep(550);
      }
    }

    if (sentCount === 0 && failedCount > 0) {
      return res.status(502).json({
        success: false,
        message: `Broadcast failed for all ${failedCount} subscriber(s): ${failures[0]?.error || 'Email provider error'}`,
        recipientCount: 0,
        failedCount,
        failures
      });
    }

    return res.status(200).json({
      success: true,
      message: failedCount > 0
        ? `Sent to ${sentCount} subscriber(s) (${failedCount} failed) via ${lastProvider}.`
        : `Newsletter broadcast sent to ${sentCount} subscriber(s) via ${lastProvider}.`,
      recipientCount: sentCount,
      failedCount,
      provider: lastProvider
    });
  } catch (err) {
    console.error('broadcastNewsletter error:', err);
    return res.status(500).json({ success: false, message: 'Failed to broadcast newsletter.' });
  }
}
