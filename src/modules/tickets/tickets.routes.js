const express = require('express');
const router = express.Router();
const ticketsController = require('./tickets.controller');
const { protect } = require('../../middlewares/auth.middleware');
const upload = require('../../utils/upload');

router.use(protect);

router.post('/upload-attachment', upload.single('file'), ticketsController.uploadAttachment);
router.get('/', ticketsController.listTickets);
router.post('/', ticketsController.createTicket);
router.get('/:id', ticketsController.getTicketById);
router.post('/:id/reply', ticketsController.addReply);
router.patch('/:id/status', ticketsController.updateStatus);

module.exports = router;
