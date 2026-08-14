const prisma = require('../../config/db');

/**
 * Fetch available contacts for real-time messaging based on user role and agency.
 */
exports.getContacts = async (user) => {
  const userId = user.id;
  const agencyId = user.agency_id ? parseInt(user.agency_id, 10) : 1;

  const whereClause = {
    id: { not: userId },
    is_active: true,
    OR: [
      { agency_id: agencyId },
      { agency_id: null }
    ]
  };

  const users = await prisma.user.findMany({
    where: whereClause,
    select: {
      id: true,
      full_name: true,
      email: true,
      role: true,
      agency_id: true
    },
    orderBy: { full_name: 'asc' }
  });

  return users.filter((u) => {
    const email = (u.email || '').toLowerCase();
    const name = (u.full_name || '').toLowerCase();
    if (email.includes('superadmin') || name.includes('super admin') || name.includes('pilbågen') || name.includes('pilbagen')) {
      return false;
    }
    return true;
  });
};

/**
 * Fetch message history between current user and target contact.
 */
exports.getHistory = async (user, contactId, limit = 100) => {
  const currentUserId = user.id;
  const targetId = parseInt(contactId, 10);

  if (!targetId || isNaN(targetId)) {
    return [];
  }

  const currentUserIdStr = String(currentUserId);
  const targetIdStr = String(targetId);

  const messages = await prisma.communication.findMany({
    where: {
      communication_type: 'portal_message',
      OR: [
        { sender_user_id: currentUserId, to: targetIdStr },
        { sender_user_id: targetId, to: currentUserIdStr }
      ]
    },
    take: limit,
    orderBy: { created_at: 'asc' },
    include: {
      sender: { select: { id: true, full_name: true, role: true } }
    }
  });

  return messages;
};

/**
 * Send an instant message via REST API.
 */
exports.sendMessage = async (user, { recipientId, text, matterId }) => {
  if (!text || !text.trim()) {
    throw new Error('Message text is required');
  }

  const targetId = recipientId ? parseInt(recipientId, 10) : null;
  if (!targetId || isNaN(targetId)) {
    throw new Error('Valid recipientId is required');
  }

  const roleStr = String(user.role || '').toLowerCase();
  const validRole = ['admin', 'lawyer', 'client'].includes(roleStr) ? roleStr : 'admin';

  const message = await prisma.communication.create({
    data: {
      sender_user_id: user.id,
      sender_role: validRole,
      to: String(targetId),
      matter_id: matterId ? parseInt(matterId, 10) : null,
      communication_type: 'portal_message',
      message_body: text.trim()
    },
    include: {
      sender: { select: { id: true, full_name: true, role: true } }
    }
  });

  return message;
};
