const instantMessagesService = require('./instantMessages.service');
const { getOnlineUserIds } = require('../../config/socket');

exports.getContacts = async (req, res, next) => {
  try {
    const contacts = await instantMessagesService.getContacts(req.user);
    res.json({ success: true, data: contacts });
  } catch (err) {
    next(err);
  }
};

exports.getOnlineUsers = (req, res, next) => {
  try {
    const onlineIds = getOnlineUserIds();
    res.json({ success: true, data: onlineIds });
  } catch (err) {
    next(err);
  }
};

exports.getHistory = async (req, res, next) => {
  try {
    const { contactId } = req.params;
    const messages = await instantMessagesService.getHistory(req.user, contactId);
    res.json({ success: true, data: messages });
  } catch (err) {
    next(err);
  }
};

exports.sendMessage = async (req, res, next) => {
  try {
    const { recipientId, text, matterId } = req.body;
    const message = await instantMessagesService.sendMessage(req.user, { recipientId, text, matterId });
    res.json({ success: true, data: message });
  } catch (err) {
    next(err);
  }
};
