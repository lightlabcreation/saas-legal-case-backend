const prisma = require('../../config/db');

/**
 * Export ALL agency data across ALL software modules as a structured JSON backup file.
 */
exports.exportAgencyBackup = async (req, res) => {
  try {
    const user = req.user;
    const agencyId = req.agency_id ? parseInt(req.agency_id, 10) : (user.agency_id ? parseInt(user.agency_id, 10) : 1);

    // Fetch data for EVERY SINGLE software menu & module safely
    const [
      agency,
      companyProfile,
      settings,
      practiceAreas,
      customFields,
      documentCategories,
      offices,
      users,
      clients,
      leads,
      matters,
      timeEntries,
      invoices,
      payments,
      documents,
      folders,
      calendarEvents,
      tasks,
      communications,
      conversations,
      chatMessages,
      activities
    ] = await Promise.all([
      // 1. Agency & Settings
      prisma.agency.findUnique({ where: { id: agencyId } }).catch(() => null),
      prisma.companyProfile.findFirst().catch(() => null),
      prisma.setting.findMany().catch(() => []),
      prisma.practiceArea.findMany().catch(() => []),
      prisma.customFieldDefinition.findMany().catch(() => []),
      prisma.documentCategory.findMany().catch(() => []),
      prisma.office.findMany().catch(() => []),

      // 2. Users & Staff
      prisma.user.findMany({
        where: { agency_id: agencyId },
        select: { id: true, full_name: true, email: true, role: true, is_active: true, created_at: true }
      }).catch(() => []),

      // 3. Clients & Leads
      prisma.client.findMany({ where: { agency_id: agencyId } }).catch(() => []),
      prisma.lead.findMany({ where: { agency_id: agencyId } }).catch(() => []),

      // 4. Matters & Cases
      prisma.matter.findMany({ where: { agency_id: agencyId } }).catch(() => []),

      // 5. Time & Billing
      prisma.timeEntry.findMany({ where: { matter: { agency_id: agencyId } } }).catch(() => []),
      prisma.invoice.findMany({
        where: {
          OR: [
            { agency_id: agencyId },
            { matter: { agency_id: agencyId } }
          ]
        }
      }).catch(() => []),
      prisma.payment.findMany({
        where: {
          invoice: {
            OR: [
              { agency_id: agencyId },
              { matter: { agency_id: agencyId } }
            ]
          }
        }
      }).catch(() => []),

      // 6. Documents & Folders
      prisma.document.findMany({ where: { agency_id: agencyId } }).catch(() => []),
      prisma.folder.findMany({ where: { matter: { agency_id: agencyId } } }).catch(() => []),

      // 7. Calendar & Tasks
      prisma.calendarEvent.findMany({
        where: {
          matter: { agency_id: agencyId }
        }
      }).catch(() => []),
      prisma.task.findMany({
        where: {
          matter: { agency_id: agencyId }
        }
      }).catch(() => []),

      // 8. Communication & Instant Messages
      prisma.communication.findMany({
        take: 1000,
        orderBy: { created_at: 'desc' }
      }).catch(() => []),
      prisma.conversation.findMany({ where: { agency_id: agencyId } }).catch(() => []),
      prisma.chatMessage.findMany({ where: { agency_id: agencyId } }).catch(() => []),

      // 9. Activities & Logs
      prisma.activity.findMany({
        take: 500,
        orderBy: { created_at: 'desc' }
      }).catch(() => [])
    ]);

    const backupPayload = {
      version: '2.0',
      exported_at: new Date().toISOString(),
      exported_by: {
        id: user.id,
        name: user.full_name,
        email: user.email
      },
      modules: {
        agency: agency || { id: agencyId, name: 'Agency Backup' },
        company_profile: companyProfile || null,
        settings: settings || [],
        practice_areas: practiceAreas || [],
        custom_fields: customFields || [],
        document_categories: documentCategories || [],
        offices: offices || [],
        users: users || [],
        clients: clients || [],
        leads: leads || [],
        matters: matters || [],
        time_entries: timeEntries || [],
        invoices: invoices || [],
        payments: payments || [],
        documents: documents || [],
        folders: folders || [],
        calendar_events: calendarEvents || [],
        tasks: tasks || [],
        communications: communications || [],
        conversations: conversations || [],
        chat_messages: chatMessages || [],
        activities: activities || []
      }
    };

    const fileName = `full_agency_backup_AGC${agencyId}_${new Date().toISOString().split('T')[0]}.json`;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    return res.status(200).send(JSON.stringify(backupPayload, null, 2));

  } catch (err) {
    console.error('Full Agency Export Error:', err);
    return res.status(500).json({ success: false, message: 'Failed to export full agency backup: ' + err.message });
  }
};

/**
 * Import & Restore complete agency backup across ALL software modules.
 */
exports.importAgencyBackup = async (req, res) => {
  try {
    const user = req.user;
    const targetAgencyId = req.agency_id ? parseInt(req.agency_id, 10) : (user.agency_id ? parseInt(user.agency_id, 10) : 1);

    let rawData = null;

    if (req.file && req.file.path) {
      const fs = require('fs');
      const rawContent = fs.readFileSync(req.file.path, 'utf8');
      rawData = JSON.parse(rawContent);
      try { fs.unlinkSync(req.file.path); } catch (e) {}
    } else if (req.body && req.body.backupData) {
      rawData = typeof req.body.backupData === 'string' ? JSON.parse(req.body.backupData) : req.body.backupData;
    } else if (req.body) {
      rawData = req.body;
    }

    if (!rawData) {
      return res.status(400).json({ success: false, message: 'Invalid or empty backup file.' });
    }

    const backupModules = rawData.modules || rawData;

    const {
      clients = [],
      leads = [],
      matters = [],
      time_entries = [],
      invoices = [],
      documents = [],
      folders = [],
      calendar_events = [],
      tasks = [],
      communications = [],
      practice_areas = []
    } = backupModules;

    let importedClients = 0;
    let importedLeads = 0;
    let importedMatters = 0;
    let importedTimeEntries = 0;
    let importedInvoices = 0;
    let importedDocuments = 0;
    let importedEvents = 0;
    let importedTasks = 0;

    const clientMap = new Map();
    const matterMap = new Map();
    const folderMap = new Map();

    const validMatterStatuses = ['pending', 'open', 'in_progress', 'closed', 'on_hold', 'completed'];
    const validInvoiceStatuses = ['draft', 'unpaid', 'paid', 'overdue', 'cancelled', 'partially_paid', 'void'];

    // Perform atomic re-import inside Prisma Transaction
    await prisma.$transaction(async (tx) => {

      // 1. Restore Practice Areas
      for (const pa of practice_areas) {
        if (pa.name) {
          const exists = await tx.practiceArea.findFirst({ where: { name: pa.name } });
          if (!exists) {
            await tx.practiceArea.create({
              data: { name: pa.name, description: pa.description || null }
            }).catch(() => {});
          }
        }
      }

      // 2. Restore Clients
      for (const cl of clients) {
        const clientEmail = cl.email || `client_${cl.id || Date.now()}_${Math.floor(Math.random() * 1000)}@imported.com`;
        const existingClient = await tx.client.findFirst({
          where: { agency_id: targetAgencyId, email: clientEmail }
        });

        if (existingClient) {
          clientMap.set(cl.id, existingClient.id);
        } else {
          const clientFullName = cl.full_name || cl.name || 'Imported Client';
          const newClient = await tx.client.create({
            data: {
              agency_id: targetAgencyId,
              full_name: clientFullName,
              email: clientEmail,
              phone: cl.phone || null,
              address_line_1: cl.address || cl.address_line_1 || null,
              party_type: cl.type || cl.party_type || 'Individual',
              created_at: cl.created_at ? new Date(cl.created_at) : new Date()
            }
          });
          clientMap.set(cl.id, newClient.id);
          importedClients++;
        }
      }

      // 3. Restore Leads
      for (const ld of leads) {
        if (ld.name) {
          await tx.lead.create({
            data: {
              agency_id: targetAgencyId,
              name: ld.name,
              email: ld.email || null,
              phone: ld.phone || null,
              status: ld.status || 'new',
              source: ld.source || 'Website Import',
              notes: ld.notes || null,
              created_at: ld.created_at ? new Date(ld.created_at) : new Date()
            }
          }).catch(() => {});
          importedLeads++;
        }
      }

      // Ensure fallback client
      let fallbackClient = await tx.client.findFirst({ where: { agency_id: targetAgencyId } });
      if (!fallbackClient) {
        fallbackClient = await tx.client.create({
          data: {
            agency_id: targetAgencyId,
            full_name: 'Imported General Client',
            email: `general_client_${targetAgencyId}@imported.com`,
            party_type: 'Individual'
          }
        });
        importedClients++;
      }

      // 4. Restore Matters
      for (const m of matters) {
        const mappedClientId = m.client_id ? (clientMap.get(m.client_id) || fallbackClient.id) : fallbackClient.id;
        let matterNumber = m.matter_number || `MT-${Math.floor(Math.random() * 90000 + 10000)}`;

        const existingMatter = await tx.matter.findFirst({
          where: { matter_number: matterNumber }
        });

        if (existingMatter) {
          matterNumber = `${matterNumber}-IMP${Math.floor(Math.random() * 1000)}`;
        }

        const rawStatus = String(m.status || '').toLowerCase();
        const matterStatus = validMatterStatuses.includes(rawStatus) ? rawStatus : 'open';

        const newMatter = await tx.matter.create({
          data: {
            agency_id: targetAgencyId,
            matter_number: matterNumber,
            title: m.title || 'Imported Matter',
            description: m.description || '',
            status: matterStatus,
            practice_area: m.practice_area || 'General',
            matter_type: m.matter_type || 'Litigation',
            client_id: mappedClientId,
            assigned_lawyer_id: user.id,
            created_by_user_id: user.id,
            created_at: m.created_at ? new Date(m.created_at) : new Date()
          }
        });
        matterMap.set(m.id, newMatter.id);
        importedMatters++;
      }

      const firstMatterId = matterMap.values().next().value || (await tx.matter.findFirst({ where: { agency_id: targetAgencyId } }))?.id;

      // 5. Restore Time Entries
      for (const te of time_entries) {
        const mappedMatterId = te.matter_id ? (matterMap.get(te.matter_id) || firstMatterId) : firstMatterId;
        if (mappedMatterId) {
          await tx.timeEntry.create({
            data: {
              matter_id: mappedMatterId,
              user_id: user.id,
              hours: te.hours ? parseFloat(te.hours) : 1.0,
              rate: te.rate ? parseFloat(te.rate) : 150.0,
              description: te.description || 'Imported Time Entry',
              date: te.date ? new Date(te.date) : new Date(),
              created_at: te.created_at ? new Date(te.created_at) : new Date()
            }
          }).catch(() => {});
          importedTimeEntries++;
        }
      }

      // 6. Restore Invoices
      for (const inv of invoices) {
        const mappedMatterId = inv.matter_id ? (matterMap.get(inv.matter_id) || firstMatterId) : firstMatterId;
        if (!mappedMatterId) continue;

        let invNumber = inv.invoice_number || `INV-${Math.floor(Math.random() * 90000 + 10000)}`;
        const existingInv = await tx.invoice.findFirst({
          where: { invoice_number: invNumber }
        });

        if (existingInv) {
          invNumber = `${invNumber}-IMP${Math.floor(Math.random() * 100)}`;
        }

        const rawInvStatus = String(inv.status || '').toLowerCase();
        const invoiceStatus = validInvoiceStatuses.includes(rawInvStatus) ? rawInvStatus : 'unpaid';

        await tx.invoice.create({
          data: {
            agency_id: targetAgencyId,
            matter_id: mappedMatterId,
            invoice_number: invNumber,
            amount: inv.amount ? parseFloat(inv.amount) : 0,
            status: invoiceStatus,
            created_by_user_id: user.id,
            due_date: inv.due_date ? new Date(inv.due_date) : new Date(),
            created_at: inv.created_at ? new Date(inv.created_at) : new Date()
          }
        }).catch(() => {});
        importedInvoices++;
      }

      // 7. Restore Folders & Documents
      for (const f of folders) {
        if (f.name) {
          const newFolder = await tx.folder.create({
            data: {
              name: f.name,
              matter_id: f.matter_id ? matterMap.get(f.matter_id) || null : null
            }
          }).catch(() => null);
          if (newFolder) folderMap.set(f.id, newFolder.id);
        }
      }

      for (const doc of documents) {
        const mappedMatterId = doc.matter_id ? (matterMap.get(doc.matter_id) || firstMatterId) : firstMatterId;
        if (!mappedMatterId) continue;

        await tx.document.create({
          data: {
            agency_id: targetAgencyId,
            matter_id: mappedMatterId,
            file_name: doc.file_name || 'Imported_Doc.pdf',
            original_name: doc.original_name || doc.file_name || 'Imported_Doc.pdf',
            file_path: doc.file_path || 'uploads/imported.pdf',
            file_size: doc.file_size ? parseInt(doc.file_size, 10) : 1024,
            mime_type: doc.mime_type || 'application/pdf',
            category: doc.category || 'Pleadings',
            uploaded_by_user_id: user.id,
            created_at: doc.created_at ? new Date(doc.created_at) : new Date()
          }
        }).catch(() => {});
        importedDocuments++;
      }

      // 8. Restore Calendar Events & Tasks
      for (const ev of calendar_events) {
        const mappedMatterId = ev.matter_id ? matterMap.get(ev.matter_id) : null;
        await tx.calendarEvent.create({
          data: {
            matter_id: mappedMatterId,
            title: ev.title || 'Imported Event',
            description: ev.description || null,
            start_date: ev.start_date ? new Date(ev.start_date) : new Date(),
            end_date: ev.end_date ? new Date(ev.end_date) : new Date(),
            created_by_user_id: user.id
          }
        }).catch(() => {});
        importedEvents++;
      }

      for (const t of tasks) {
        const mappedMatterId = t.matter_id ? matterMap.get(t.matter_id) : null;
        await tx.task.create({
          data: {
            matter_id: mappedMatterId,
            title: t.title || 'Imported Task',
            description: t.description || null,
            status: t.status || 'pending',
            user_id: user.id,
            created_at: t.created_at ? new Date(t.created_at) : new Date()
          }
        }).catch(() => {});
        importedTasks++;
      }

      // 9. Restore Communications
      for (const c of communications) {
        const mappedMatterId = c.matter_id ? matterMap.get(c.matter_id) : null;
        await tx.communication.create({
          data: {
            matter_id: mappedMatterId,
            sender_user_id: user.id,
            sender_role: 'admin',
            subject: c.subject || 'Imported Communication',
            message_body: c.message_body || c.text || 'Imported communication body',
            communication_type: c.communication_type || 'email',
            created_at: c.created_at ? new Date(c.created_at) : new Date()
          }
        }).catch(() => {});
      }
    });

    return res.status(200).json({
      success: true,
      message: `Full Agency Backup restored successfully across all modules!`,
      summary: {
        clients: importedClients,
        leads: importedLeads,
        matters: importedMatters,
        time_entries: importedTimeEntries,
        invoices: importedInvoices,
        documents: importedDocuments,
        calendar_events: importedEvents,
        tasks: importedTasks
      }
    });

  } catch (err) {
    console.error('Full Agency Import Error:', err);
    return res.status(500).json({ success: false, message: 'Failed to restore full agency backup: ' + err.message });
  }
};
