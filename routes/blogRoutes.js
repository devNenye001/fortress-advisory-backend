import express from 'express';
import {
  getPublishedBlogs,
  getAllAdminBlogs,
  getSingleBlogBySlug,
  createNewBlog,
  updateExistingBlog,
  deleteExistingBlog,
  uploadImage
} from '../controllers/blogController.js';
import { requireAdminAuth } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';

const router = express.Router();

// Public routes
router.get('/', getPublishedBlogs);
router.get('/:slug', getSingleBlogBySlug);

// Admin routes (Protected by requireAdminAuth)
router.get('/admin/all', requireAdminAuth, getAllAdminBlogs);
router.post('/admin', requireAdminAuth, createNewBlog);
router.put('/admin/:id', requireAdminAuth, updateExistingBlog);
router.delete('/admin/:id', requireAdminAuth, deleteExistingBlog);
router.post('/admin/upload-image', requireAdminAuth, upload.single('image'), uploadImage);

export default router;
