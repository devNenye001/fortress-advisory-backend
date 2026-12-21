import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { Pool } = pg;
const connectionString = process.env.DATABASE_URL;
const isPostgres = Boolean(connectionString && connectionString.trim() !== '');

let pool = null;

// File-based persistent store fallback
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');
const INITIAL_DATA_FILE = path.join(DATA_DIR, 'initialData.json');

// Memory cache for file-based database
let memoryStore = {
  blogs: [],
  messages: [],
  subscribers: [],
  admins: [],
  settings: null
};

const DEFAULT_SETTINGS = {
  adminDisplayName: 'Monde Sikopo Magolo',
  adminEmail: (process.env.ADMIN_EMAIL || 'mondemag@yahoo.com').toLowerCase(),
  notifyOnSignIn: true,
  contactNotificationEmail: process.env.CONTACT_NOTIFICATION_EMAIL || 'info@fortressriskadvisory.com',
  notifyOnContact: true,
  autoAcknowledgeClient: true,
  sendNewsletterWelcome: true,
  defaultAuthor: 'Fortress Advisory',
  defaultReadTime: '5 min read'
};

function loadFileDatabase() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      memoryStore = JSON.parse(raw);
    } else if (fs.existsSync(INITIAL_DATA_FILE)) {
      const raw = fs.readFileSync(INITIAL_DATA_FILE, 'utf-8');
      memoryStore = JSON.parse(raw);
      persistFileDatabase();
    } else {
      memoryStore = { blogs: [], messages: [], subscribers: [], admins: [] };
      persistFileDatabase();
    }
  } catch (err) {
    console.error('Error loading file-based database:', err);
  }
}

function persistFileDatabase() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DB_FILE, JSON.stringify(memoryStore, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error saving file-based database:', err);
  }
}

// -----------------------------------------------------------------------------
// Database Initialization
// -----------------------------------------------------------------------------
export async function initDb() {
  if (isPostgres) {
    try {
      console.log('Connecting to PostgreSQL database...');
      const hasSsl = process.env.NODE_ENV === 'production' || connectionString.includes('render.com') || connectionString.includes('neon.tech');
      pool = new Pool({
        connectionString,
        ssl: hasSsl ? { rejectUnauthorized: false } : false,
      });

      // Run migrations
      await pool.query(`
        CREATE TABLE IF NOT EXISTS blogs (
          id VARCHAR(100) PRIMARY KEY,
          slug VARCHAR(255) UNIQUE NOT NULL,
          title VARCHAR(500) NOT NULL,
          category VARCHAR(150) NOT NULL,
          date VARCHAR(100) NOT NULL,
          read_time VARCHAR(50) DEFAULT '5 min read',
          excerpt TEXT DEFAULT '',
          content TEXT DEFAULT '',
          status VARCHAR(50) DEFAULT 'Published',
          image VARCHAR(500) DEFAULT '/service5.jpg',
          views INT DEFAULT 0,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS contact_messages (
          id VARCHAR(100) PRIMARY KEY,
          full_name VARCHAR(255) NOT NULL,
          organisation VARCHAR(255) DEFAULT '',
          email VARCHAR(255) NOT NULL,
          phone VARCHAR(100) DEFAULT '',
          service VARCHAR(150) DEFAULT '',
          message TEXT NOT NULL,
          date VARCHAR(100) NOT NULL,
          status VARCHAR(50) DEFAULT 'New',
          created_at TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS newsletter_subscribers (
          id VARCHAR(100) PRIMARY KEY,
          email VARCHAR(255) UNIQUE NOT NULL,
          date VARCHAR(100) NOT NULL,
          status VARCHAR(50) DEFAULT 'Active',
          created_at TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS admins (
          id VARCHAR(100) PRIMARY KEY,
          email VARCHAR(255) UNIQUE NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          display_name VARCHAR(255) DEFAULT 'Administrator',
          created_at TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS admin_settings (
          id VARCHAR(50) PRIMARY KEY,
          data JSONB NOT NULL,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      // Ensure default admin exists in PostgreSQL and sync legacy placeholder admin email
      const defaultEmail = (process.env.ADMIN_EMAIL || 'mondemag@yahoo.com').toLowerCase();
      const adminCount = await pool.query('SELECT COUNT(*) FROM admins');
      if (parseInt(adminCount.rows[0].count) === 0) {
        const defaultPass = process.env.ADMIN_PASSWORD || 'admin123';
        const hash = await bcrypt.hash(defaultPass, 10);
        await pool.query(
          `INSERT INTO admins (id, email, password_hash, display_name) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING`,
          ['admin-1', defaultEmail, hash, DEFAULT_SETTINGS.adminDisplayName]
        );
        console.log('Seeded default admin user in PostgreSQL:', defaultEmail);
      } else {
        await pool.query(
          `UPDATE admins SET email = $1 WHERE id = 'admin-1' AND LOWER(email) IN ('admin@fortressadvisory.com', 'admin@fortressriskadvisory.com')`,
          [defaultEmail]
        );
      }

      // Ensure default settings exist in PostgreSQL
      const settingsCheck = await pool.query('SELECT COUNT(*) FROM admin_settings WHERE id = $1', ['default']);
      if (parseInt(settingsCheck.rows[0].count) === 0) {
        await pool.query(
          `INSERT INTO admin_settings (id, data) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
          ['default', JSON.stringify(DEFAULT_SETTINGS)]
        );
      } else {
        await pool.query(
          `UPDATE admin_settings SET data = jsonb_set(data, '{adminEmail}', to_jsonb($1::text))
           WHERE id = 'default' AND LOWER(data->>'adminEmail') IN ('admin@fortressadvisory.com', 'admin@fortressriskadvisory.com')`,
          [defaultEmail]
        );
      }

      // Seed initial blogs if blogs table is empty
      const blogCount = await pool.query('SELECT COUNT(*) FROM blogs');
      if (parseInt(blogCount.rows[0].count) === 0 && fs.existsSync(INITIAL_DATA_FILE)) {
        const seed = JSON.parse(fs.readFileSync(INITIAL_DATA_FILE, 'utf-8'));
        for (const b of seed.blogs || []) {
          await pool.query(`
            INSERT INTO blogs (id, slug, title, category, date, read_time, excerpt, content, status, image, views)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            ON CONFLICT (id) DO NOTHING
          `, [b.id, b.slug, b.title, b.category, b.date, b.readTime || '5 min read', b.excerpt, b.content || '', b.status || 'Published', b.image || '/service5.jpg', b.views || 0]);
        }
        console.log('PostgreSQL seeded with initial blogs.');
      }

      // Remove legacy dummy messages/subscribers if they were seeded earlier
      await pool.query(`DELETE FROM contact_messages WHERE id IN ('msg-1', 'msg-2', 'msg-3')`);
      await pool.query(`DELETE FROM newsletter_subscribers WHERE id IN ('sub-1', 'sub-2', 'sub-3', 'sub-4')`);

      console.log('PostgreSQL database initialized successfully.');
      return;
    } catch (err) {
      console.warn('PostgreSQL connection failed, falling back to local persistent file database:', err.message);
    }
  }

  // Fallback to local file database
  console.log('Using local persistent file database at:', DB_FILE);
  loadFileDatabase();
  await ensureLocalAdminAndSettings();
}

async function ensureLocalAdminAndSettings() {
  let dirty = false;
  if (!Array.isArray(memoryStore.admins) || memoryStore.admins.length === 0) {
    const defaultEmail = (process.env.ADMIN_EMAIL || 'mondemag@yahoo.com').toLowerCase();
    const defaultPass = process.env.ADMIN_PASSWORD || 'admin123';
    const hash = await bcrypt.hash(defaultPass, 10);
    memoryStore.admins = [{
      id: 'admin-1',
      email: defaultEmail,
      passwordHash: hash,
      displayName: DEFAULT_SETTINGS.adminDisplayName,
      createdAt: new Date().toISOString()
    }];
    dirty = true;
  }
  if (!memoryStore.settings) {
    memoryStore.settings = { ...DEFAULT_SETTINGS };
    dirty = true;
  }
  if (dirty) persistFileDatabase();
}

// -----------------------------------------------------------------------------
// Unified Data Access API
// -----------------------------------------------------------------------------

// Blogs API
export async function getBlogs({ category, search, status } = {}) {
  if (isPostgres && pool) {
    let q = 'SELECT * FROM blogs WHERE 1=1';
    const params = [];
    if (status) {
      params.push(status);
      q += ` AND status = $${params.length}`;
    }
    if (category && category !== 'All') {
      params.push(category);
      q += ` AND category = $${params.length}`;
    }
    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      q += ` AND (LOWER(title) LIKE $${params.length} OR LOWER(excerpt) LIKE $${params.length})`;
    }
    q += ' ORDER BY created_at DESC';
    const res = await pool.query(q, params);
    return res.rows.map(mapBlogRow);
  }

  // Local JSON fallback
  let list = memoryStore.blogs || [];
  if (status) list = list.filter(b => b.status === status);
  if (category && category !== 'All') list = list.filter(b => b.category === category);
  if (search) {
    const s = search.toLowerCase();
    list = list.filter(b => b.title?.toLowerCase().includes(s) || b.excerpt?.toLowerCase().includes(s));
  }
  return list;
}

export async function getBlogBySlug(slug) {
  if (isPostgres && pool) {
    const res = await pool.query('SELECT * FROM blogs WHERE slug = $1 LIMIT 1', [slug]);
    if (res.rows.length === 0) return null;
    await pool.query('UPDATE blogs SET views = views + 1 WHERE slug = $1', [slug]);
    const updated = { ...res.rows[0], views: res.rows[0].views + 1 };
    return mapBlogRow(updated);
  }

  const blog = (memoryStore.blogs || []).find(b => b.slug === slug);
  if (blog) {
    blog.views = (blog.views || 0) + 1;
    persistFileDatabase();
    return blog;
  }
  return null;
}

export async function getBlogById(id) {
  if (isPostgres && pool) {
    const res = await pool.query('SELECT * FROM blogs WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? mapBlogRow(res.rows[0]) : null;
  }
  return (memoryStore.blogs || []).find(b => b.id === id) || null;
}

export async function createBlog(data) {
  const id = data.id || 'post-' + Date.now();
  const slug = data.slug || generateSlug(data.title);
  const now = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  const newBlog = {
    id,
    slug,
    title: data.title,
    category: data.category || 'Governance & Compliance',
    date: data.date || now,
    readTime: data.readTime || '5 min read',
    excerpt: data.excerpt || '',
    content: data.content || '',
    status: data.status || 'Published',
    image: data.image || '/service5.jpg',
    views: 0
  };

  if (isPostgres && pool) {
    await pool.query(`
      INSERT INTO blogs (id, slug, title, category, date, read_time, excerpt, content, status, image, views)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    `, [newBlog.id, newBlog.slug, newBlog.title, newBlog.category, newBlog.date, newBlog.readTime, newBlog.excerpt, newBlog.content, newBlog.status, newBlog.image, newBlog.views]);
    return newBlog;
  }

  memoryStore.blogs.unshift(newBlog);
  persistFileDatabase();
  return newBlog;
}

export async function updateBlog(id, data) {
  if (isPostgres && pool) {
    const existing = await getBlogById(id);
    if (!existing) return null;

    const updated = {
      ...existing,
      ...data,
      slug: data.slug || (data.title ? generateSlug(data.title) : existing.slug),
      updated_at: new Date()
    };

    await pool.query(`
      UPDATE blogs 
      SET title = $1, slug = $2, category = $3, excerpt = $4, content = $5, status = $6, image = $7, read_time = $8, updated_at = NOW()
      WHERE id = $9
    `, [updated.title, updated.slug, updated.category, updated.excerpt, updated.content, updated.status, updated.image, updated.readTime, id]);

    return updated;
  }

  const idx = (memoryStore.blogs || []).findIndex(b => b.id === id);
  if (idx === -1) return null;
  const updated = {
    ...memoryStore.blogs[idx],
    ...data,
    slug: data.slug || (data.title ? generateSlug(data.title) : memoryStore.blogs[idx].slug)
  };
  memoryStore.blogs[idx] = updated;
  persistFileDatabase();
  return updated;
}

export async function deleteBlog(id) {
  if (isPostgres && pool) {
    const res = await pool.query('DELETE FROM blogs WHERE id = $1', [id]);
    return res.rowCount > 0;
  }

  const initialLen = (memoryStore.blogs || []).length;
  memoryStore.blogs = memoryStore.blogs.filter(b => b.id !== id);
  const deleted = memoryStore.blogs.length < initialLen;
  if (deleted) persistFileDatabase();
  return deleted;
}

// -----------------------------------------------------------------------------
// Contact Messages API
// -----------------------------------------------------------------------------
export async function getContactMessages({ search, status } = {}) {
  if (isPostgres && pool) {
    let q = 'SELECT * FROM contact_messages WHERE 1=1';
    const params = [];
    if (status && status !== 'All') {
      params.push(status);
      q += ` AND status = $${params.length}`;
    }
    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      q += ` AND (LOWER(full_name) LIKE $${params.length} OR LOWER(email) LIKE $${params.length} OR LOWER(organisation) LIKE $${params.length})`;
    }
    q += ' ORDER BY created_at DESC';
    const res = await pool.query(q, params);
    return res.rows.map(mapMessageRow);
  }

  let list = memoryStore.messages || [];
  if (status && status !== 'All') list = list.filter(m => m.status === status);
  if (search) {
    const s = search.toLowerCase();
    list = list.filter(m => 
      m.fullName?.toLowerCase().includes(s) || 
      m.email?.toLowerCase().includes(s) || 
      m.organisation?.toLowerCase().includes(s)
    );
  }
  return list;
}

export async function createContactMessage(data) {
  const id = 'msg-' + Date.now();
  const date = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  const newMsg = {
    id,
    fullName: data.fullName || '',
    organisation: data.organisation || '',
    email: data.email || '',
    phone: data.phone || '',
    service: data.service || '',
    message: data.message || '',
    date,
    status: 'New'
  };

  if (isPostgres && pool) {
    await pool.query(`
      INSERT INTO contact_messages (id, full_name, organisation, email, phone, service, message, date, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    `, [newMsg.id, newMsg.fullName, newMsg.organisation, newMsg.email, newMsg.phone, newMsg.service, newMsg.message, newMsg.date, newMsg.status]);
    return newMsg;
  }

  if (!memoryStore.messages) memoryStore.messages = [];
  memoryStore.messages.unshift(newMsg);
  persistFileDatabase();
  return newMsg;
}

export async function updateMessageStatus(id, status) {
  if (isPostgres && pool) {
    const res = await pool.query('UPDATE contact_messages SET status = $1 WHERE id = $2 RETURNING *', [status, id]);
    return res.rows[0] ? mapMessageRow(res.rows[0]) : null;
  }

  const msg = (memoryStore.messages || []).find(m => m.id === id);
  if (msg) {
    msg.status = status;
    persistFileDatabase();
    return msg;
  }
  return null;
}

export async function deleteContactMessage(id) {
  if (isPostgres && pool) {
    const res = await pool.query('DELETE FROM contact_messages WHERE id = $1', [id]);
    return res.rowCount > 0;
  }

  const initialLen = (memoryStore.messages || []).length;
  memoryStore.messages = memoryStore.messages.filter(m => m.id !== id);
  const deleted = memoryStore.messages.length < initialLen;
  if (deleted) persistFileDatabase();
  return deleted;
}

// -----------------------------------------------------------------------------
// Newsletter Subscribers API
// -----------------------------------------------------------------------------
export async function getSubscribers({ search } = {}) {
  if (isPostgres && pool) {
    let q = 'SELECT * FROM newsletter_subscribers WHERE 1=1';
    const params = [];
    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      q += ` AND LOWER(email) LIKE $${params.length}`;
    }
    q += ' ORDER BY created_at DESC';
    const res = await pool.query(q, params);
    return res.rows.map(mapSubscriberRow);
  }

  let list = memoryStore.subscribers || [];
  if (search) {
    const s = search.toLowerCase();
    list = list.filter(sub => sub.email?.toLowerCase().includes(s));
  }
  return list;
}

export async function addSubscriber(email) {
  const normalizedEmail = email.trim().toLowerCase();
  const date = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  if (isPostgres && pool) {
    const existing = await pool.query('SELECT * FROM newsletter_subscribers WHERE email = $1', [normalizedEmail]);
    if (existing.rows.length > 0) {
      return { subscriber: mapSubscriberRow(existing.rows[0]), isNew: false };
    }
    const id = 'sub-' + Date.now();
    const res = await pool.query(`
      INSERT INTO newsletter_subscribers (id, email, date, status)
      VALUES ($1, $2, $3, 'Active')
      RETURNING *
    `, [id, normalizedEmail, date]);
    return { subscriber: mapSubscriberRow(res.rows[0]), isNew: true };
  }

  if (!memoryStore.subscribers) memoryStore.subscribers = [];
  const existing = memoryStore.subscribers.find(s => s.email.toLowerCase() === normalizedEmail);
  if (existing) {
    return { subscriber: existing, isNew: false };
  }

  const newSub = {
    id: 'sub-' + Date.now(),
    email: normalizedEmail,
    date,
    status: 'Active'
  };
  memoryStore.subscribers.unshift(newSub);
  persistFileDatabase();
  return { subscriber: newSub, isNew: true };
}

export async function removeSubscriber(id) {
  if (isPostgres && pool) {
    const res = await pool.query('DELETE FROM newsletter_subscribers WHERE id = $1 OR email = $1', [id]);
    return res.rowCount > 0;
  }

  const initialLen = (memoryStore.subscribers || []).length;
  memoryStore.subscribers = memoryStore.subscribers.filter(s => s.id !== id && s.email !== id);
  const deleted = memoryStore.subscribers.length < initialLen;
  if (deleted) persistFileDatabase();
  return deleted;
}

// -----------------------------------------------------------------------------
// Admin & Settings API
// -----------------------------------------------------------------------------
export async function getAdminByEmail(email) {
  const normalized = email.trim().toLowerCase();
  if (isPostgres && pool) {
    const res = await pool.query('SELECT * FROM admins WHERE LOWER(email) = $1 LIMIT 1', [normalized]);
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      id: row.id,
      email: row.email,
      passwordHash: row.password_hash,
      displayName: row.display_name || 'Administrator'
    };
  }
  return (memoryStore.admins || []).find(a => a.email.toLowerCase() === normalized) || null;
}

export async function getPrimaryAdmin() {
  if (isPostgres && pool) {
    const res = await pool.query('SELECT * FROM admins ORDER BY created_at ASC LIMIT 1');
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      id: row.id,
      email: row.email,
      passwordHash: row.password_hash,
      displayName: row.display_name || 'Administrator'
    };
  }
  return (memoryStore.admins || [])[0] || null;
}

export async function updateAdminPassword(email, newPasswordHash) {
  const normalized = email.trim().toLowerCase();
  if (isPostgres && pool) {
    const res = await pool.query(
      'UPDATE admins SET password_hash = $1 WHERE LOWER(email) = $2 RETURNING id, email',
      [newPasswordHash, normalized]
    );
    return res.rowCount > 0;
  }
  const admin = (memoryStore.admins || []).find(a => a.email.toLowerCase() === normalized);
  if (!admin) return false;
  admin.passwordHash = newPasswordHash;
  persistFileDatabase();
  return true;
}

export async function updateAdminProfile(currentEmail, { newEmail, displayName }) {
  const normalizedCurrent = currentEmail.trim().toLowerCase();
  const normalizedNew = newEmail ? newEmail.trim().toLowerCase() : normalizedCurrent;

  if (isPostgres && pool) {
    const res = await pool.query(
      'UPDATE admins SET email = $1, display_name = COALESCE($2, display_name) WHERE LOWER(email) = $3 RETURNING id, email, display_name',
      [normalizedNew, displayName || null, normalizedCurrent]
    );
    return res.rows[0] || null;
  }

  const admin = (memoryStore.admins || []).find(a => a.email.toLowerCase() === normalizedCurrent);
  if (!admin) return null;
  admin.email = normalizedNew;
  if (displayName) admin.displayName = displayName;
  persistFileDatabase();
  return admin;
}

export async function getAdminSettings() {
  if (isPostgres && pool) {
    try {
      const res = await pool.query('SELECT data FROM admin_settings WHERE id = $1 LIMIT 1', ['default']);
      if (res.rows.length > 0 && res.rows[0].data) {
        return { ...DEFAULT_SETTINGS, ...res.rows[0].data };
      }
    } catch (err) {
      console.warn('Error reading admin_settings:', err.message);
    }
    return { ...DEFAULT_SETTINGS };
  }
  return { ...DEFAULT_SETTINGS, ...(memoryStore.settings || {}) };
}

export async function updateAdminSettings(updates = {}) {
  const current = await getAdminSettings();
  const merged = { ...current, ...updates };

  if (isPostgres && pool) {
    await pool.query(
      `INSERT INTO admin_settings (id, data, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
      ['default', JSON.stringify(merged)]
    );
    return merged;
  }

  memoryStore.settings = merged;
  persistFileDatabase();
  return merged;
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------
function generateSlug(title = '') {
  return title
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function mapBlogRow(row) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    category: row.category,
    date: row.date,
    readTime: row.read_time,
    excerpt: row.excerpt,
    content: row.content,
    status: row.status,
    image: row.image,
    views: row.views || 0,
    createdAt: row.created_at
  };
}

function mapMessageRow(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    organisation: row.organisation,
    email: row.email,
    phone: row.phone,
    service: row.service,
    message: row.message,
    date: row.date,
    status: row.status,
    createdAt: row.created_at
  };
}

function mapSubscriberRow(row) {
  return {
    id: row.id,
    email: row.email,
    date: row.date,
    status: row.status,
    createdAt: row.created_at
  };
}
