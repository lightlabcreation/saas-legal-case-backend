const express = require('express');
const router = express.Router();
const controller = require('./instantMessages.controller');
const { protect } = require('../../middlewares/auth.middleware');

router.use(protect);

router.get('/contacts', controller.getContacts);
router.get('/online-users', controller.getOnlineUsers);
router.get('/history/:contactId', controller.getHistory);
router.post('/send', controller.sendMessage);

module.exports = router;
