const prisma = require('../../config/db');
const { sendSystemEmail } = require('../../utils/email');

const listTickets = async (user, query = {}) => {
  const { status, search, page = 1, limit = 100 } = query;
  const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
  const take = parseInt(limit, 10);

  const isSuperAdmin = (user.role || '').toLowerCase() === 'super_admin' || 
                       (user.role || '').toLowerCase() === 'superadmin' || 
                       user.email === 'superadmin@case.com' ||
                       user.roles?.some(r => r.role === 'super_admin' || r.role === 'superadmin');

  const where = {};

  if (!isSuperAdmin) {
    where.agency_id = user.agency_id || 1;
  }

  if (status && status !== 'all') {
    where.status = status;
  }

  if (search) {
    const term = search.trim();
    where.OR = [
      { ticket_number: { contains: term } },
      { subject: { contains: term } },
      { category: { contains: term } },
      { agency: { name: { contains: term } } },
      { user: { full_name: { contains: term } } },
      { user: { email: { contains: term } } }
    ];
  }

  const [items, total] = await Promise.all([
    prisma.supportTicket.findMany({
      where,
      skip,
      take,
      orderBy: { created_at: 'desc' },
      include: {
        agency: { select: { id: true, name: true, owner: true, email: true } },
        user: { select: { id: true, full_name: true, email: true, role: true } },
        replies: {
          orderBy: { created_at: 'asc' },
          include: {
            sender: { select: { id: true, full_name: true, email: true, role: true } }
          }
        }
      }
    }),
    prisma.supportTicket.count({ where })
  ]);

  const statsWhere = !isSuperAdmin ? { agency_id: user.agency_id || 1 } : {};
  const [totalCount, openCount, repliedCount, closedCount] = await Promise.all([
    prisma.supportTicket.count({ where: statsWhere }),
    prisma.supportTicket.count({ where: { ...statsWhere, status: 'Open' } }),
    prisma.supportTicket.count({ where: { ...statsWhere, status: 'Replied' } }),
    prisma.supportTicket.count({ where: { ...statsWhere, status: 'Closed' } })
  ]);

  return {
    items,
    total,
    page: parseInt(page, 10),
    limit: take,
    stats: {
      total: totalCount,
      open: openCount,
      replied: repliedCount,
      closed: closedCount
    }
  };
};

const getTicketById = async (id, user) => {
  const isSuperAdmin = (user.role || '').toLowerCase() === 'super_admin' || 
                       (user.role || '').toLowerCase() === 'superadmin' || 
                       user.email === 'superadmin@case.com' ||
                       user.roles?.some(r => r.role === 'super_admin' || r.role === 'superadmin');

  const ticket = await prisma.supportTicket.findUnique({
    where: { id: parseInt(id, 10) },
    include: {
      agency: { select: { id: true, name: true, owner: true, email: true, plan: true } },
      user: { select: { id: true, full_name: true, email: true, role: true } },
      replies: {
        orderBy: { created_at: 'asc' },
        include: {
          sender: { select: { id: true, full_name: true, email: true, role: true } }
        }
      }
    }
  });

  if (!ticket) {
    const error = new Error('Support Ticket not found');
    error.statusCode = 404;
    throw error;
  }

  if (!isSuperAdmin && ticket.agency_id !== user.agency_id) {
    const error = new Error('Access denied to this ticket');
    error.statusCode = 403;
    throw error;
  }

  return ticket;
};

const createTicket = async (user, data) => {
  const { subject, category, description, attachments } = data;

  if (!subject || !description) {
    const error = new Error('Subject and Description are required');
    error.statusCode = 400;
    throw error;
  }

  const count = await prisma.supportTicket.count();
  const ticket_number = `TCK-${1001 + count}`;

  const ticket = await prisma.supportTicket.create({
    data: {
      ticket_number,
      agency_id: user.agency_id || 1,
      user_id: user.id,
      subject,
      category: category || 'General',
      description,
      attachments: attachments ? (typeof attachments === 'string' ? JSON.parse(attachments) : attachments) : null,
      status: 'Open'
    },
    include: {
      agency: true,
      user: true
    }
  });

  // 1. Send confirmation email to ticket creator / agency admin
  const creatorEmail = ticket.user?.email || ticket.agency?.email;
  if (creatorEmail) {
    const userHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
        <div style="background: #4F46E5; padding: 24px; text-align: center; color: white;">
          <h2 style="margin: 0; font-size: 22px; font-weight: 700;">Support Ticket Registered</h2>
          <p style="margin: 4px 0 0 0; opacity: 0.9; font-size: 14px;">Ticket #${ticket.ticket_number}</p>
        </div>
        <div style="padding: 24px; color: #374151; font-size: 15px; line-height: 1.6;">
          <p>Hello <strong>${ticket.user?.full_name || ticket.agency?.name || 'Valued User'}</strong>,</p>
          <p>Your support ticket has been successfully registered. Our team will review your query and get back to you shortly.</p>
          
          <div style="background: #F9FAFB; border: 1px solid #F3F4F6; border-radius: 8px; padding: 16px; margin: 20px 0;">
            <p style="margin: 0 0 8px 0;"><strong>Ticket ID:</strong> #${ticket.ticket_number}</p>
            <p style="margin: 0 0 8px 0;"><strong>Category:</strong> ${ticket.category || 'General'}</p>
            <p style="margin: 0 0 8px 0;"><strong>Status:</strong> <span style="background: #E0E7FF; color: #3730A3; padding: 2px 8px; border-radius: 4px; font-size: 12px; font-weight: 600;">${ticket.status}</span></p>
            <p style="margin: 0 0 8px 0;"><strong>Subject:</strong> ${ticket.subject}</p>
            <p style="margin: 8px 0 0 0; color: #4B5563;"><strong>Description:</strong><br/>${ticket.description}</p>
          </div>
          
          <p style="color: #6B7280; font-size: 13px;">You can view updates or reply directly from your portal's Support Ticket section.</p>
        </div>
        <div style="background: #F9FAFB; padding: 16px; text-align: center; border-top: 1px solid #E5E7EB; color: #9CA3AF; font-size: 12px;">
          © Kiaan Technology Pvt Ltd • Legal Management SaaS Platform
        </div>
      </div>
    `;
    sendSystemEmail(creatorEmail, `[Support Ticket #${ticket.ticket_number}] Registered: ${ticket.subject}`, `Your support ticket #${ticket.ticket_number} has been registered.`, userHtml).catch(err => console.error("Error sending user ticket email:", err));
  }

  // 2. Send notification email to Super Admin
  const superAdminEmail = process.env.SUPERADMIN_EMAIL || 'support@kiaantechnology.com';
  if (superAdminEmail) {
    const adminHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
        <div style="background: #1E1B4B; padding: 24px; text-align: center; color: white;">
          <h2 style="margin: 0; font-size: 22px; font-weight: 700;">New Support Ticket Alert</h2>
          <p style="margin: 4px 0 0 0; opacity: 0.9; font-size: 14px;">Ticket #${ticket.ticket_number}</p>
        </div>
        <div style="padding: 24px; color: #374151; font-size: 15px; line-height: 1.6;">
          <p>Hello <strong>Super Admin</strong>,</p>
          <p>A new support ticket has been submitted by an agency admin/user.</p>
          
          <div style="background: #F9FAFB; border: 1px solid #F3F4F6; border-radius: 8px; padding: 16px; margin: 20px 0;">
            <p style="margin: 0 0 8px 0;"><strong>Ticket Number:</strong> #${ticket.ticket_number}</p>
            <p style="margin: 0 0 8px 0;"><strong>Agency:</strong> ${ticket.agency?.name || 'N/A'}</p>
            <p style="margin: 0 0 8px 0;"><strong>User:</strong> ${ticket.user?.full_name || 'N/A'} (${ticket.user?.email || 'N/A'})</p>
            <p style="margin: 0 0 8px 0;"><strong>Subject:</strong> ${ticket.subject}</p>
            <p style="margin: 0 0 8px 0;"><strong>Category:</strong> ${ticket.category}</p>
            <p style="margin: 8px 0 0 0; color: #4B5563;"><strong>Description:</strong><br/>${ticket.description}</p>
          </div>
          
          <p>Please log in to Super Admin Portal to manage and respond to this ticket.</p>
        </div>
        <div style="background: #F9FAFB; padding: 16px; text-align: center; border-top: 1px solid #E5E7EB; color: #9CA3AF; font-size: 12px;">
          © Kiaan Technology Pvt Ltd • Super Admin Support System
        </div>
      </div>
    `;
    sendSystemEmail(superAdminEmail, `[NEW TICKET #${ticket.ticket_number}] ${ticket.subject} - ${ticket.agency?.name || 'Agency'}`, `New support ticket #${ticket.ticket_number} created`, adminHtml).catch(err => console.error("Error sending superadmin ticket email:", err));
  }

  return ticket;
};

const addReply = async (id, user, data) => {
  const { message, attachments } = data;
  if (!message || !message.trim()) {
    const error = new Error('Reply message is required');
    error.statusCode = 400;
    throw error;
  }

  const isSuperAdmin = (user.role || '').toLowerCase() === 'super_admin' || 
                       (user.role || '').toLowerCase() === 'superadmin' || 
                       user.email === 'superadmin@case.com' ||
                       user.roles?.some(r => r.role === 'super_admin' || r.role === 'superadmin');

  const ticket = await getTicketById(id, user);

  const replyRole = isSuperAdmin ? 'super_admin' : 'admin';
  const newStatus = isSuperAdmin ? 'Replied' : 'Open';

  const reply = await prisma.supportTicketReply.create({
    data: {
      ticket_id: ticket.id,
      sender_id: user.id,
      sender_role: replyRole,
      message,
      attachments: attachments ? (typeof attachments === 'string' ? JSON.parse(attachments) : attachments) : null
    },
    include: {
      sender: { select: { id: true, full_name: true, email: true, role: true } }
    }
  });

  await prisma.supportTicket.update({
    where: { id: ticket.id },
    data: {
      status: newStatus,
      updated_at: new Date()
    }
  });

  if (isSuperAdmin && ticket.user_id) {
    await prisma.notification.create({
      data: {
        user_id: ticket.user_id,
        type: 'SYSTEM',
        title: `Reply on Ticket #${ticket.ticket_number}`,
        message: `Super Admin replied: "${message.substring(0, 80)}${message.length > 80 ? '...' : ''}"`,
        is_read: false
      }
    }).catch(() => {});
  }

  // EMAIL NOTIFICATIONS FOR REPLIES
  const superAdminEmail = process.env.SUPERADMIN_EMAIL || 'support@kiaantechnology.com';
  const targetEmail = isSuperAdmin 
    ? (ticket.user?.email || ticket.agency?.email)
    : superAdminEmail;

  if (targetEmail) {
    const senderTitle = isSuperAdmin ? 'Super Admin Support Team' : `${user.full_name || 'Agency Admin'} (${ticket.agency?.name || 'Agency'})`;
    const recipientTitle = isSuperAdmin ? (ticket.user?.full_name || ticket.agency?.name || 'User') : 'Super Admin';
    
    const replyHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
        <div style="background: #4F46E5; padding: 24px; text-align: center; color: white;">
          <h2 style="margin: 0; font-size: 22px; font-weight: 700;">New Reply on Ticket #${ticket.ticket_number}</h2>
          <p style="margin: 4px 0 0 0; opacity: 0.9; font-size: 14px;">Status: ${newStatus}</p>
        </div>
        <div style="padding: 24px; color: #374151; font-size: 15px; line-height: 1.6;">
          <p>Hello <strong>${recipientTitle}</strong>,</p>
          <p>A new reply has been added to support ticket <strong>#${ticket.ticket_number}</strong> by <strong>${senderTitle}</strong>.</p>
          
          <div style="background: #EEF2FF; border-left: 4px solid #4F46E5; padding: 16px; border-radius: 4px; margin: 20px 0;">
            <p style="margin: 0 0 4px 0; font-weight: 700; color: #312E81; font-size: 13px;">${senderTitle} wrote:</p>
            <p style="margin: 0; color: #1E1B4B; white-space: pre-wrap;">${message}</p>
          </div>
          
          <div style="background: #F9FAFB; border: 1px solid #F3F4F6; border-radius: 8px; padding: 12px; font-size: 13px; color: #6B7280;">
            <p style="margin: 0 0 4px 0;"><strong>Ticket Subject:</strong> ${ticket.subject}</p>
            <p style="margin: 0;"><strong>Updated Status:</strong> ${newStatus}</p>
          </div>
          
          <p style="margin-top: 20px;">Please check your dashboard portal for full conversation history.</p>
        </div>
        <div style="background: #F9FAFB; padding: 16px; text-align: center; border-top: 1px solid #E5E7EB; color: #9CA3AF; font-size: 12px;">
          © Kiaan Technology Pvt Ltd • Support Management System
        </div>
      </div>
    `;

    sendSystemEmail(
      targetEmail, 
      `[Support Ticket #${ticket.ticket_number}] New Reply: ${ticket.subject}`, 
      `New reply on ticket #${ticket.ticket_number}: ${message}`, 
      replyHtml
    ).catch(err => console.error("Error sending reply email:", err));
  }

  return reply;
};

const updateStatus = async (id, user, status) => {
  const validStatuses = ['Open', 'Replied', 'Closed'];
  if (!validStatuses.includes(status)) {
    const error = new Error('Invalid ticket status. Must be Open, Replied, or Closed.');
    error.statusCode = 400;
    throw error;
  }

  const ticket = await getTicketById(id, user);

  const updated = await prisma.supportTicket.update({
    where: { id: ticket.id },
    data: { status }
  });

  if (status === 'Closed' && ticket.user_id) {
    await prisma.notification.create({
      data: {
        user_id: ticket.user_id,
        type: 'SYSTEM',
        title: `Ticket #${ticket.ticket_number} Closed`,
        message: `Your support ticket #${ticket.ticket_number} (${ticket.subject}) has been resolved and closed by Super Admin.`,
        is_read: false
      }
    }).catch(() => {});
  }

  // EMAIL NOTIFICATION FOR TICKET STATUS UPDATE (Open, Replied, Closed / Resolved)
  const targetEmail = ticket.user?.email || ticket.agency?.email;
  if (targetEmail) {
    const statusColor = status === 'Closed' ? '#10B981' : (status === 'Replied' ? '#3B82F6' : '#F59E0B');
    const statusText = status === 'Closed' ? 'CLOSED / RESOLVED' : status.toUpperCase();

    const statusHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
        <div style="background: ${statusColor}; padding: 24px; text-align: center; color: white;">
          <h2 style="margin: 0; font-size: 22px; font-weight: 700;">Ticket Status Updated</h2>
          <p style="margin: 4px 0 0 0; opacity: 0.9; font-size: 14px;">Ticket #${ticket.ticket_number}</p>
        </div>
        <div style="padding: 24px; color: #374151; font-size: 15px; line-height: 1.6;">
          <p>Hello <strong>${ticket.user?.full_name || ticket.agency?.name || 'User'}</strong>,</p>
          <p>The status of your support ticket <strong>#${ticket.ticket_number} (${ticket.subject})</strong> has been updated to:</p>
          
          <div style="text-align: center; margin: 24px 0;">
            <span style="background: ${statusColor}; color: white; padding: 8px 20px; border-radius: 20px; font-weight: 700; font-size: 16px; display: inline-block;">
              ${statusText}
            </span>
          </div>

          ${status === 'Closed' ? '<p style="color: #059669; font-weight: 600;">Your ticket has been marked as resolved and closed by Super Admin. Thank you for contacting Kiaan Technology Support!</p>' : '<p>Your ticket is now active under state: <strong>' + status + '</strong>.</p>'}
          
          <div style="background: #F9FAFB; border: 1px solid #F3F4F6; border-radius: 8px; padding: 12px; font-size: 13px; color: #6B7280; margin-top: 20px;">
            <p style="margin: 0 0 4px 0;"><strong>Ticket Number:</strong> #${ticket.ticket_number}</p>
            <p style="margin: 0;"><strong>Subject:</strong> ${ticket.subject}</p>
          </div>
        </div>
        <div style="background: #F9FAFB; padding: 16px; text-align: center; border-top: 1px solid #E5E7EB; color: #9CA3AF; font-size: 12px;">
          © Kiaan Technology Pvt Ltd • Support Management System
        </div>
      </div>
    `;

    sendSystemEmail(
      targetEmail, 
      `[Support Ticket #${ticket.ticket_number}] Status Updated to ${statusText}`, 
      `Support ticket #${ticket.ticket_number} status updated to ${statusText}`, 
      statusHtml
    ).catch(err => console.error("Error sending status update email:", err));
  }

  return updated;
};

module.exports = {
  listTickets,
  getTicketById,
  createTicket,
  addReply,
  updateStatus
};

