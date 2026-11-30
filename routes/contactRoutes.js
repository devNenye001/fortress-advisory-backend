import express from 'express';
import {
  submitContact,
  getAllMessages,
  updateStatus,
  deleteMessage,
  replyToClient
} from '../controllers/contactController.js';
import { requireAdminAuth } from '../middleware/auth.js';

const router = express.Router();

// Public route: client submits form
router.post('/', submitContact);

// Admin routes
router.get('/messages', requireAdminAuth, getAllMessages);
router.patch('/messages/:id/status', requireAdminAuth, updateStatus);
router.delete('/messages/:id', requireAdminAuth, deleteMessage);
router.post('/messages/:id/reply', requireAdminAuth, replyToClient);

export default router;
