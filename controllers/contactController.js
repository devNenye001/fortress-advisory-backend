import {
  getContactMessages,
  createContactMessage,
  updateMessageStatus as dbUpdateStatus,
  deleteContactMessage as dbDeleteMessage,
  getAdminSettings
} from '../db.js';
import {
  sendContactNotificationToAdmin,
  sendContactAcknowledgementToClient,
  sendEmail
} from '../services/mailer.js';

// Public: Submit contact form
export async function submitContact(req, res) {
  try {
    const { fullName, organisation, email, phone, service, message } = req.body;

    if (!fullName || !email || !message) {
      return res.status(400).json({
        success: false,
        message: 'Full name, email address, and inquiry message are required.'
      });
    }

    if (!email.includes('@') || !email.includes('.')) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address.'
      });
    }

    // 1. Save to database
    const savedMessage = await createContactMessage({
      fullName,
      organisation,
      email,
      phone,
      service,
      message
    });

    // 2. Dispatch notifications asynchronously based on admin settings
    const settings = await getAdminSettings().catch(() => ({}));
    if (settings.notifyOnContact !== false) {
      sendContactNotificationToAdmin(savedMessage, settings.contactNotificationEmail).catch(err => {
        console.error('[Background Mailer Admin Alert Error]', err.message);
      });
    }

    if (settings.autoAcknowledgeClient !== false) {
      sendContactAcknowledgementToClient(savedMessage).catch(err => {
        console.error('[Background Mailer Client Acknowledgement Error]', err.message);
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Thank you for reaching out. Your inquiry has been received and our team will respond shortly.',
      data: savedMessage
    });
  } catch (err) {
    console.error('submitContact error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to submit contact message. Please try again.'
    });
  }
}

// Admin: Get all contact inquiries
export async function getAllMessages(req, res) {
  try {
    const { search, status } = req.query;
    const messages = await getContactMessages({ search, status });
    return res.status(200).json({
      success: true,
      count: messages.length,
      data: messages
    });
  } catch (err) {
    console.error('getAllMessages error:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve inquiries.' });
  }
}

// Admin: Update inquiry status
export async function updateStatus(req, res) {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const validStatuses = ['New', 'Reviewed', 'Replied', 'Archived'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Status must be one of: ${validStatuses.join(', ')}`
      });
    }

    const updated = await dbUpdateStatus(id, status);
    if (!updated) {
      return res.status(404).json({
        success: false,
        message: 'Inquiry not found.'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Inquiry status updated successfully.',
      data: updated
    });
  } catch (err) {
    console.error('updateStatus error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update status.' });
  }
}

// Admin: Delete inquiry
export async function deleteMessage(req, res) {
  try {
    const { id } = req.params;
    const deleted = await dbDeleteMessage(id);

    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Inquiry not found.'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Inquiry deleted successfully.'
    });
  } catch (err) {
    console.error('deleteMessage error:', err);
    return res.status(500).json({ success: false, message: 'Failed to delete inquiry.' });
  }
}

// Admin: Send email reply directly to client
export async function replyToClient(req, res) {
  try {
    const { id } = req.params;
    const { subject, replyBody, clientEmail, clientName } = req.body;

    if (!replyBody || replyBody.trim() === '') {
      return res.status(400).json({
        success: false,
        message: 'Reply message text is required.'
      });
    }

    const emailSubject = subject || 'Response from Fortress Advisory';

    const html = `
      <!DOCTYPE html>
      <html>
      <body style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f8fafc; padding: 24px; color: #1e293b;">
        <div style="background: #ffffff; max-width: 600px; margin: 0 auto; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden;">
          <div style="background-color: #032543; padding: 28px 32px; color: #ffffff;">
            <p style="margin: 0 0 6px; color: #C8A84E; font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em;">Fortress Advisory</p>
            <h1 style="margin: 0; font-size: 20px; font-weight: 500;">Direct Inquiry Response</h1>
          </div>
          <div style="padding: 32px; font-size: 16px; line-height: 1.7; color: #334155;">
            <p style="margin-top: 0;">Dear ${clientName || 'Client'},</p>
            <div style="margin: 20px 0;">${replyBody.replace(/\n/g, '<br>')}</div>
            <p style="margin-bottom: 0;">Warm regards,<br><strong style="color: #032543;">Fortress Advisory Team</strong></p>
          </div>
          <div style="background: #f8fafc; padding: 20px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8; text-align: center;">
            &copy; ${new Date().getFullYear()} Fortress Advisory. Independent Corporate Governance & Fraud Risk Advisory.
          </div>
        </div>
      </body>
      </html>
    `;

    const sendResult = await sendEmail({
      to: clientEmail,
      subject: emailSubject,
      html,
      text: replyBody
    });

    if (!sendResult?.success) {
      return res.status(502).json({
        success: false,
        message: `Email delivery failed: ${sendResult?.error || 'Mailer error'}`
      });
    }

    // Mark as replied
    await dbUpdateStatus(id, 'Replied');

    return res.status(200).json({
      success: true,
      message: `Reply sent to ${clientEmail} via ${sendResult.provider || 'mailer'}.`,
      provider: sendResult.provider
    });
  } catch (err) {
    console.error('replyToClient error:', err);
    return res.status(500).json({ success: false, message: 'Failed to send reply email.' });
  }
}
