const ticketsService = require('./tickets.service');
const { sendResponse } = require('../../utils/response');

const listTickets = async (req, res, next) => {
  try {
    const data = await ticketsService.listTickets(req.user, req.query);
    res.status(200).json(sendResponse(true, 'Tickets fetched successfully', data));
  } catch (err) {
    next(err);
  }
};

const getTicketById = async (req, res, next) => {
  try {
    const data = await ticketsService.getTicketById(req.params.id, req.user);
    res.status(200).json(sendResponse(true, 'Ticket fetched successfully', data));
  } catch (err) {
    next(err);
  }
};

const createTicket = async (req, res, next) => {
  try {
    const data = await ticketsService.createTicket(req.user, req.body);
    res.status(201).json(sendResponse(true, 'Ticket created successfully', data));
  } catch (err) {
    next(err);
  }
};

const addReply = async (req, res, next) => {
  try {
    const data = await ticketsService.addReply(req.params.id, req.user, req.body);
    res.status(200).json(sendResponse(true, 'Reply added successfully', data));
  } catch (err) {
    next(err);
  }
};

const updateStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    const data = await ticketsService.updateStatus(req.params.id, req.user, status);
    res.status(200).json(sendResponse(true, `Ticket status updated to ${status}`, data));
  } catch (err) {
    next(err);
  }
};

const uploadAttachment = async (req, res, next) => {
  try {
    if (!req.file) {
      const error = new Error('No file uploaded');
      error.statusCode = 400;
      throw error;
    }
    const fileUrl = `/uploads/${req.file.filename}`;
    res.status(200).json(sendResponse(true, 'File uploaded successfully', {
      url: fileUrl,
      name: req.file.originalname,
      filename: req.file.filename,
      size: req.file.size
    }));
  } catch (err) {
    next(err);
  }
};

module.exports = {
  listTickets,
  getTicketById,
  createTicket,
  addReply,
  updateStatus,
  uploadAttachment
};
