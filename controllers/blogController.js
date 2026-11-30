import {
  getBlogs,
  getBlogBySlug,
  getBlogById,
  createBlog as dbCreateBlog,
  updateBlog as dbUpdateBlog,
  deleteBlog as dbDeleteBlog
} from '../db.js';

// Public: Get all published blogs (supports category and search filters)
export async function getPublishedBlogs(req, res) {
  try {
    const { category, search } = req.query;
    const blogs = await getBlogs({ category, search, status: 'Published' });
    return res.status(200).json({
      success: true,
      count: blogs.length,
      data: blogs
    });
  } catch (err) {
    console.error('getPublishedBlogs error:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve blogs.' });
  }
}

// Admin: Get all blogs (Published, Draft, Scheduled)
export async function getAllAdminBlogs(req, res) {
  try {
    const { category, search, status } = req.query;
    const blogs = await getBlogs({ category, search, status });
    return res.status(200).json({
      success: true,
      count: blogs.length,
      data: blogs
    });
  } catch (err) {
    console.error('getAllAdminBlogs error:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve blogs.' });
  }
}

// Public: Get single blog by slug (increments view count)
export async function getSingleBlogBySlug(req, res) {
  try {
    const { slug } = req.params;
    const blog = await getBlogBySlug(slug);

    if (!blog) {
      return res.status(404).json({
        success: false,
        message: 'Blog post not found.'
      });
    }

    return res.status(200).json({
      success: true,
      data: blog
    });
  } catch (err) {
    console.error('getSingleBlogBySlug error:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve blog post.' });
  }
}

// Admin: Create new blog post
export async function createNewBlog(req, res) {
  try {
    const { title, slug, category, date, readTime, excerpt, content, status, image } = req.body;

    if (!title || title.trim() === '') {
      return res.status(400).json({
        success: false,
        message: 'Blog title is required.'
      });
    }

    const created = await dbCreateBlog({
      title,
      slug,
      category,
      date,
      readTime,
      excerpt,
      content,
      status: status || 'Published',
      image: image || '/service5.jpg'
    });

    return res.status(201).json({
      success: true,
      message: 'Blog post created successfully.',
      data: created
    });
  } catch (err) {
    console.error('createNewBlog error:', err);
    return res.status(500).json({ success: false, message: 'Failed to create blog post.' });
  }
}

// Admin: Update blog post
export async function updateExistingBlog(req, res) {
  try {
    const { id } = req.params;
    const updated = await dbUpdateBlog(id, req.body);

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: 'Blog post not found.'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Blog post updated successfully.',
      data: updated
    });
  } catch (err) {
    console.error('updateExistingBlog error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update blog post.' });
  }
}

// Admin: Delete blog post
export async function deleteExistingBlog(req, res) {
  try {
    const { id } = req.params;
    const deleted = await dbDeleteBlog(id);

    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Blog post not found.'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Blog post deleted successfully.'
    });
  } catch (err) {
    console.error('deleteExistingBlog error:', err);
    return res.status(500).json({ success: false, message: 'Failed to delete blog post.' });
  }
}

// Admin: Upload blog image
export async function uploadImage(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No image file uploaded.'
      });
    }

    const imageUrl = `/uploads/${req.file.filename}`;
    return res.status(200).json({
      success: true,
      message: 'Image uploaded successfully.',
      url: imageUrl,
      filename: req.file.filename
    });
  } catch (err) {
    console.error('uploadImage error:', err);
    return res.status(500).json({ success: false, message: 'Failed to upload image.' });
  }
}
