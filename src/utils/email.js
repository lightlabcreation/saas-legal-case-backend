const axios = require('axios');
const nodemailer = require('nodemailer');
require('dotenv').config();

/**
 * Sends an email using Brevo (system fallback) or custom SMTP if configured for the agency.
 * 
 * @param {string} to - Recipient email address
 * @param {string} subject - Email subject
 * @param {string} text - Plain text version of the email
 * @param {string} html - HTML version of the email (optional)
 * @param {Array} attachments - Optional attachments array [{ filename: string, content: Buffer }]
 * @returns {Promise<boolean>} True if successful, false otherwise
 */
const sendSystemEmail = async (to, subject, text, html = '', attachments = []) => {

  // Fallback to Brevo API
  const apiKey = process.env.BREVO_API_KEY;

  if (!apiKey || apiKey === 'existing_value') {
    console.warn('⚠️ BREVO_API_KEY not properly configured. Skipping email send to:', to);
    return false;
  }

  const senderName = process.env.BREVO_SENDER_NAME || "Kiaan Technology Pvt Ltd";
  const senderEmail = process.env.BREVO_SENDER_EMAIL || "lightlabcreation@gmail.com";

  try {
    let brevoAttachments = [];
    if (attachments && attachments.length > 0) {
      brevoAttachments = attachments.map(att => ({
        content: att.content.toString('base64'),
        name: att.filename
      }));
    }

    const response = await axios.post(
      'https://api.brevo.com/v3/smtp/email',
      {
        sender: { name: senderName, email: senderEmail },
        to: [{ email: to }],
        subject: subject,
        htmlContent: html || text,
        textContent: text,
        attachment: brevoAttachments.length > 0 ? brevoAttachments : undefined
      },
      {
        headers: {
          'accept': 'application/json',
          'api-key': apiKey,
          'content-type': 'application/json'
        }
      }
    );

    console.log(`✉️ Email sent to ${to} via Brevo [MessageId: ${response.data.messageId}]`);
    return true;
  } catch (error) {
    console.error('❌ Error sending system email via Brevo:', error.response?.data || error.message);
    return false;
  }
};

/**
 * Sends an email using custom SMTP if configured for the agency, falling back to Brevo if unconfigured/failed.
 * 
 * @param {number} agencyId - Required agency ID to load custom SMTP settings
 * @param {string} to - Recipient email address
 * @param {string} subject - Email subject
 * @param {string} text - Plain text version of the email
 * @param {string} html - HTML version of the email (optional)
 * @param {Array} attachments - Optional attachments array
 * @returns {Promise<boolean>} True if successful, false otherwise
 */
const sendTenantEmail = async (agencyId, to, subject, text, html = '', attachments = []) => {
  if (agencyId) {
    try {
      const prisma = require('../config/db');
      const profile = await prisma.companyProfile.findUnique({
        where: { id: parseInt(agencyId, 10) }
      });

      if (
        profile &&
        profile.smtp_enabled &&
        profile.smtp_host &&
        profile.smtp_port &&
        profile.smtp_user &&
        profile.smtp_pass
      ) {
        const { decrypt } = require('./encryption');
        let decryptedPassword;
        try {
          decryptedPassword = decrypt(profile.smtp_pass);
        } catch (e) {
          console.error('❌ Failed to decrypt custom SMTP password for Agency ID:', agencyId);
          throw new Error('Decryption failed'); // trigger fallback
        }

        console.log(`✉️ Using custom SMTP for Agency ID: ${agencyId}`);
        const isSecure = profile.smtp_encryption === 'ssl' || parseInt(profile.smtp_port, 10) === 465;
        
        const transporter = nodemailer.createTransport({
          host: profile.smtp_host,
          port: parseInt(profile.smtp_port, 10),
          secure: isSecure,
          auth: {
            user: profile.smtp_user,
            pass: decryptedPassword
          }
        });

        const fromEmail = profile.smtp_from_email || profile.email || "no-reply@firm.com";
        const fromName = profile.smtp_from_name || profile.company_name || "Legal Firm";

        const mailOptions = {
          from: `"${fromName}" <${fromEmail}>`,
          to,
          subject,
          text,
          html: html || text,
          attachments: attachments.map(att => ({
            filename: att.filename,
            content: att.content
          }))
        };

        const info = await transporter.sendMail(mailOptions);
        console.log(`✉️ Email sent to ${to} via custom SMTP [MessageId: ${info.messageId}]`);
        return true;
      }
    } catch (err) {
      console.error('❌ Failed to send email via custom SMTP, falling back to Brevo:', err.message || err);
    }
  }

  // Fallback to platform if not configured or failed
  console.log(`✉️ Falling back to platform email provider for Agency ID: ${agencyId}`);
  return sendSystemEmail(to, subject, text, html, attachments);
};

module.exports = {
  sendSystemEmail,
  sendTenantEmail,
};
