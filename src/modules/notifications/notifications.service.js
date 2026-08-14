const prisma = require('../../config/db');

const clearedUsers = new Set();

/**
 * Fetch latest notifications for a user.
 * @param {number} userId - The ID of the authenticated user.
 * @param {number} limit - Number of notifications to fetch.
 */
exports.getNotifications = async (userId, limit = 20) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { roles: true }
  });

  if (!user) return [];

  const userRoles = (user?.roles || []).map(r => String(r.role || r).toLowerCase());
  const isSuperAdmin = userRoles.includes('super_admin') || userRoles.includes('superadmin') || String(user?.role || '').toLowerCase() === 'super_admin' || user?.email === 'superadmin@case.com';

  const whereCondition = { user_id: userId };

  if (isSuperAdmin) {
    whereCondition.NOT = [
      { title: { contains: 'Matter' } },
      { title: { contains: 'Invoice' } },
      { title: { contains: 'Document' } },
      { title: { contains: 'Client' } },
      { title: { contains: 'Lead' } },
      { title: { contains: 'Task' } }
    ];
  }

  let list = await prisma.notification.findMany({
    where: whereCondition,
    take: limit,
    orderBy: { created_at: 'desc' },
  });

  if (list.length === 0 && !clearedUsers.has(userId)) {
    clearedUsers.add(userId);
    try {
      if (isSuperAdmin) {
        // Super Admin platform notifications (Agencies, Subscriptions, Settings)
        const recentAgencies = await prisma.agency.findMany({
          take: 5,
          orderBy: { created_at: 'desc' }
        });

        for (const ag of recentAgencies) {
          await prisma.notification.create({
            data: {
              user_id: userId,
              title: `Agency Registered: ${ag.name}`,
              message: `Law firm agency "${ag.name}" (AGC-${ag.id}) owner: ${ag.owner}. Plan: ${ag.plan || 'Basic'}.`,
              type: 'system',
              reference_id: ag.id,
              is_read: false
            }
          }).catch(() => {});
        }

        const maintenanceSetting = await prisma.setting.findUnique({ where: { key: 'maintenanceMode' } }).catch(() => null);
        if (maintenanceSetting) {
          await prisma.notification.create({
            data: {
              user_id: userId,
              title: `System Maintenance Status`,
              message: maintenanceSetting.value === 'true' 
                ? 'System Maintenance Mode is currently ACTIVE. Non-admin users are locked out.' 
                : 'System Maintenance Mode is INACTIVE. Platform operating normally.',
              type: 'system',
              reference_id: 1,
              is_read: false
            }
          }).catch(() => {});
        }

        list = await prisma.notification.findMany({
          where: whereCondition,
          take: limit,
          orderBy: { created_at: 'desc' },
        });
      } else {
        // Agency-level matter & client notifications for normal users
        const userRole = String(user.role || '').toLowerCase();
        const agencyFilter = user?.agency_id ? { agency_id: user.agency_id } : {};
        let matterWhere = { ...agencyFilter };
        if (userRole === 'client') {
          matterWhere.client = { user_id: userId };
        } else if (userRole === 'lawyer') {
          matterWhere.OR = [
            { assigned_lawyer_id: userId },
            { created_by_user_id: userId }
          ];
        } else if (userRole === 'admin' || userRole === 'agency_admin') {
          matterWhere.agency_id = user.agency_id || undefined;
        }

        const userMatters = await prisma.matter.findMany({
          where: matterWhere,
          take: 4,
          orderBy: { created_at: 'desc' }
        });

        for (const m of userMatters) {
          await prisma.notification.create({
            data: {
              user_id: userId,
              title: `Matter Updated: ${m.title}`,
              message: `Matter #${m.matter_number} (${m.title}) status is ${m.status}.`,
              type: 'system',
              reference_id: m.id,
              is_read: false
            }
          }).catch(() => {});
        }

        let invoiceWhere = {};
        if (userRole === 'client') {
          invoiceWhere.matter = { client: { user_id: userId } };
        } else if (userRole === 'lawyer') {
          invoiceWhere.OR = [
            { matter: { assigned_lawyer_id: userId } },
            { created_by_user_id: userId }
          ];
        } else if (userRole === 'admin' || userRole === 'agency_admin') {
          if (user.agency_id) {
            invoiceWhere.OR = [
              { agency_id: user.agency_id },
              { matter: { agency_id: user.agency_id } }
            ];
          }
        }

        const userInvoices = await prisma.invoice.findMany({
          where: invoiceWhere,
          take: 3,
          orderBy: { created_at: 'desc' }
        });

        for (const inv of userInvoices) {
          await prisma.notification.create({
            data: {
              user_id: userId,
              title: `Invoice ${inv.invoice_number}`,
              message: `Invoice ${inv.invoice_number} is currently ${inv.status} ($${Number(inv.amount || 0).toFixed(2)})`,
              type: 'invoice',
              reference_id: inv.matter_id,
              is_read: false
            }
          }).catch(() => {});
        }

        list = await prisma.notification.findMany({
          where: whereCondition,
          take: limit,
          orderBy: { created_at: 'desc' },
        });
      }
    } catch (err) {
      console.error('Error seeding notifications:', err);
    }
  }

  return list;
};

/**
 * Mark a specific notification as read.
 */
exports.markAsRead = async (notificationId, userId) => {
  return await prisma.notification.update({
    where: { 
      id: parseInt(notificationId),
      user_id: userId 
    },
    data: { is_read: true },
  });
};

/**
 * Mark all notifications for a user as read.
 */
exports.markAllAsRead = async (userId) => {
  return await prisma.notification.updateMany({
    where: { user_id: userId, is_read: false },
    data: { is_read: true },
  });
};

/**
 * Get unread notification count.
 */
exports.getUnreadCount = async (userId) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { roles: true }
  });

  const userRoles = (user?.roles || []).map(r => String(r.role || r).toLowerCase());
  const isSuperAdmin = userRoles.includes('super_admin') || userRoles.includes('superadmin') || String(user?.role || '').toLowerCase() === 'super_admin' || user?.email === 'superadmin@case.com';

  const whereCondition = { user_id: userId, is_read: false };
  if (isSuperAdmin) {
    whereCondition.NOT = [
      { title: { contains: 'Matter' } },
      { title: { contains: 'Invoice' } },
      { title: { contains: 'Document' } },
      { title: { contains: 'Client' } },
      { title: { contains: 'Lead' } },
      { title: { contains: 'Task' } }
    ];
  }

  const count = await prisma.notification.count({
    where: whereCondition,
  });
  return { unread_count: count };
};

/**
 * Delete all notifications for a user.
 */
exports.deleteAllNotifications = async (userId) => {
  clearedUsers.add(userId);
  return await prisma.notification.deleteMany({
    where: { user_id: userId },
  });
};

/**
 * Delete a specific notification.
 */
exports.deleteNotification = async (notificationId, userId) => {
  clearedUsers.add(userId);
  return await prisma.notification.delete({
    where: { 
      id: parseInt(notificationId),
      user_id: userId 
    },
  });
};

/**
 * Internal helper to create notifications from system events.
 */
exports.createNotification = async (data) => {
  try {
    if (data?.user_id) {
      clearedUsers.delete(data.user_id);
    }
    return await prisma.notification.create({ data });
  } catch (err) {
    console.error('Failed to create notification:', err);
    return null;
  }
};

/**
 * Helper to log activity AND generate real-time notifications for all matter/agency stakeholders.
 */
exports.logActivityAndNotify = async ({ matter_id, entity_type, entity_id, action, description, actor_user_id }) => {
  try {
    const activity = await prisma.activity.create({
      data: {
        matter_id: matter_id ? parseInt(matter_id, 10) : null,
        entity_type: entity_type || 'system',
        entity_id: entity_id ? parseInt(entity_id, 10) : 0,
        action: action || 'created',
        description: description || '',
        actor_user_id: actor_user_id ? parseInt(actor_user_id, 10) : null
      }
    });

    const recipients = new Set();
    if (actor_user_id) recipients.add(parseInt(actor_user_id, 10));

    if (matter_id) {
      const matter = await prisma.matter.findUnique({
        where: { id: parseInt(matter_id, 10) },
        include: { client: true }
      });
      if (matter) {
        if (matter.assigned_lawyer_id) recipients.add(matter.assigned_lawyer_id);
        if (matter.created_by_user_id) recipients.add(matter.created_by_user_id);
        if (matter.client?.user_id) recipients.add(matter.client.user_id);
      }
    }

    let type = 'system';
    if (['document', 'folder'].includes(entity_type)) type = 'document';
    else if (['task', 'calendar', 'deadline'].includes(entity_type)) type = 'deadline';
    else if (['client', 'lead'].includes(entity_type)) type = 'client';
    else if (['invoice', 'payment'].includes(entity_type)) type = 'invoice';

    const formattedEntity = (entity_type || 'System').charAt(0).toUpperCase() + (entity_type || 'system').slice(1);
    const formattedAction = (action || 'activity').charAt(0).toUpperCase() + (action || 'activity').slice(1);
    const title = `${formattedEntity} ${formattedAction}`;

    for (const uid of recipients) {
      // Check if recipient is Super Admin. Super Admin should NOT receive agency operational notifications (Matters, Documents, Clients, Invoices)
      const recipientUser = await prisma.user.findUnique({
        where: { id: uid },
        include: { roles: true }
      });
      const rRoles = (recipientUser?.roles || []).map(r => String(r.role || r).toLowerCase());
      const isRecipientSuperAdmin = rRoles.includes('super_admin') || rRoles.includes('superadmin') || String(recipientUser?.role || '').toLowerCase() === 'super_admin' || recipientUser?.email === 'superadmin@case.com';

      if (!isRecipientSuperAdmin) {
        await exports.createNotification({
          user_id: uid,
          title,
          message: description || `${formattedEntity} ${action}`,
          type,
          reference_id: matter_id || entity_id,
          is_read: false
        });
      }
    }

    return activity;
  } catch (err) {
    console.error('Failed to log activity and notify:', err);
    return null;
  }
};

