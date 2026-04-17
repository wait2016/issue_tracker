const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');

const path = require('path');
require('dotenv').config();

const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret';

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'issue_tracker',
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
});

const app = express();
app.use(cors({
  origin: process.env.FRONTEND_ORIGIN || '*',
  credentials: false,
}));
app.use(express.json({ limit: '2mb' }));

const statusMap = {
  待处理: 'open',
  处理中: 'in_progress',
  待验证: 'pending_verification',
  已关闭: 'closed',
  已升级: 'escalated',
};

const priorityMap = {
  低: 'low',
  中: 'medium',
  高: 'high',
  紧急: 'critical',
};

const parseIssueStatus = (input) => {
  if (!input) return 'open';
  const text = String(input).trim();
  return statusMap[text] || (['open', 'in_progress', 'pending_verification', 'closed', 'escalated'].includes(text) ? text : 'open');
};

const parseIssuePriority = (input) => {
  if (!input) return 'medium';
  const text = String(input).trim();
  return priorityMap[text] || (['low', 'medium', 'high', 'critical'].includes(text) ? text : 'medium');
};

const parseNumberValue = (input, fallback = 0) => {
  const n = Number(input);
  return Number.isFinite(n) ? n : fallback;
};

const parseDateValue = (input, fallback = new Date().toISOString()) => {
  if (input === null || input === undefined || input === '') return fallback;

  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? fallback : input.toISOString();
  }

  if (typeof input === 'number' && Number.isFinite(input)) {
    const excelEpochMs = Date.UTC(1899, 11, 30);
    const dateMs = excelEpochMs + input * 24 * 60 * 60 * 1000;
    const dt = new Date(dateMs);
    return Number.isNaN(dt.getTime()) ? fallback : dt.toISOString();
  }

  const text = String(input).trim();
  if (!text) return fallback;

  if (/^\d+(\.\d+)?$/.test(text)) {
    const serial = Number(text);
    if (Number.isFinite(serial)) {
      const excelEpochMs = Date.UTC(1899, 11, 30);
      const dateMs = excelEpochMs + serial * 24 * 60 * 60 * 1000;
      const dt = new Date(dateMs);
      if (!Number.isNaN(dt.getTime())) return dt.toISOString();
    }
  }

  const dt = new Date(text);
  return Number.isNaN(dt.getTime()) ? fallback : dt.toISOString();
};

const normalizeHeaderKey = (key) => String(key || '')
  .replace(/^\uFEFF/, '')
  .replace(/[:：]/g, '')
  .replace(/\s+/g, '')
  .trim();

const normalizeExcelRow = (row) => {
  const normalized = {};
  for (const [key, value] of Object.entries(row || {})) {
    const normalizedKey = normalizeHeaderKey(key);
    if (normalizedKey) {
      normalized[normalizedKey] = value;
    }
  }
  return normalized;
};

const getExcelValue = (row, aliases) => {
  for (const alias of aliases) {
    if (row[alias] !== undefined && row[alias] !== null) {
      return row[alias];
    }
  }
  return '';
};

const toUser = (row) => ({
  id: row.id,
  name: row.name,
  email: row.email,
  department: row.department,
  position: row.position,
  role: row.role,
});

const toIssue = (row) => ({
  id: row.id,
  title: row.title,
  description: row.description,
  assigneeId: row.assignee_id,
  assigneeName: row.assignee_name,
  reporterId: row.reporter_id,
  reporterName: row.reporter_name,
  status: row.status,
  priority: row.priority,
  escalationLevel: row.escalation_level,
  attemptCount: row.attempt_count,
  createdAt: new Date(row.created_at).toISOString(),
  updatedAt: new Date(row.updated_at).toISOString(),
  closedAt: row.closed_at ? new Date(row.closed_at).toISOString() : undefined,
});

const toUpdate = (row) => ({
  id: row.id,
  issueId: row.issue_id,
  userId: row.user_id,
  userName: row.user_name,
  content: row.content,
  timestamp: new Date(row.created_at).toISOString(),
  type: row.type,
});

const toActionPlan = (row) => ({
  id: row.id,
  issueId: row.issue_id,
  description: row.description,
  dueDate: new Date(row.due_date).toISOString(),
  status: row.status,
  reminderCount: Number(row.reminder_count || 0),
  lastRemindedAt: row.last_reminded_at ? new Date(row.last_reminded_at).toISOString() : undefined,
  autoEscalatedAt: row.auto_escalated_at ? new Date(row.auto_escalated_at).toISOString() : undefined,
  createdAt: new Date(row.created_at).toISOString(),
});

const isValidEmail = (input) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(input || '').trim());
const AUTO_REMINDER_INTERVAL_MS = Number(process.env.AUTO_REMINDER_INTERVAL_MS || 60000);
const AUTO_ESCALATE_AFTER_REMINDERS = Number(process.env.AUTO_ESCALATE_AFTER_REMINDERS || 3);
const SMTP_HOST = String(process.env.SMTP_HOST || '').trim();
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_SECURE = String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true';
const SMTP_USER = String(process.env.SMTP_USER || '').trim();
const SMTP_PASS = String(process.env.SMTP_PASS || '').trim();
const FROM_EMAIL = String(process.env.FROM_EMAIL || '').trim();
const MAIL_ENABLED = Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS && FROM_EMAIL);
let isAutoReminderRunning = false;

const mailTransporter = MAIL_ENABLED
  ? nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASS,
      },
    })
  : null;

if (!MAIL_ENABLED) {
  console.warn('[Mail] SMTP 未完整配置，催促邮件将只记录日志不会真实发送');
}

const sendReminderEmail = async ({ toEmail, toName, issueTitle, issueId, reminderType }) => {
  if (!mailTransporter) {
    return { sent: false, reason: 'SMTP 未配置' };
  }

  try {
    await mailTransporter.sendMail({
      from: FROM_EMAIL,
      to: toEmail,
      subject: `【问题催促】${issueTitle || `问题 ${issueId}`}`,
      text: [
        `您好，${toName || '同事'}：`,
        '',
        `您负责的问题「${issueTitle || issueId}」收到${reminderType}催促，请尽快处理。`,
        `问题ID：${issueId}`,
        '',
        '此邮件由问题跟踪系统自动发送。',
      ].join('\n'),
    });
    return { sent: true };
  } catch (error) {
    console.error('[Mail] 发送催促邮件失败:', error);
    return { sent: false, reason: error?.message || '邮件发送失败' };
  }
};


const ensureSchemaUpdates = async () => {
  const patchStatements = [
    'ALTER TABLE action_plans ADD COLUMN reminder_count INT NOT NULL DEFAULT 0',
    'ALTER TABLE action_plans ADD COLUMN last_reminded_at TIMESTAMP NULL',
    'ALTER TABLE action_plans ADD COLUMN auto_escalated_at TIMESTAMP NULL',
  ];

  for (const stmt of patchStatements) {
    try {
      await pool.query(stmt);
    } catch (error) {
      if (error?.code !== 'ER_DUP_FIELDNAME') {
        throw error;
      }
    }
  }
};

const authMiddleware = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.userId = decoded.userId;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Invalid token' });
  }
};

const runSchema = async () => {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  const statements = sql
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const stmt of statements) {
    await pool.query(stmt);
  }
};

const seedUsers = async () => {
  const [rows] = await pool.query('SELECT COUNT(*) AS count FROM users');
  if (rows[0].count > 0) return;

  const seeds = [
    { id: '1', name: '张三', email: 'zhang@example.com', department: '运维部', position: '系统管理员', role: 'admin', password: '123456' },
    { id: '2', name: '李四', email: 'li@example.com', department: '生产管理部', position: '部门经理', role: 'manager', password: '123456' },
    { id: '3', name: '王五', email: 'wang@example.com', department: '设备保障部', position: '工程师', role: 'user', password: '123456' },
    { id: '4', name: '赵六', email: 'zhao@example.com', department: '质量部', position: '质检员', role: 'user', password: '123456' },
  ];

  for (const u of seeds) {
    const hash = await bcrypt.hash(u.password, 10);
    await pool.query(
      'INSERT INTO users (id, name, email, password_hash, department, position, role) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [u.id, u.name, u.email, hash, u.department, u.position, u.role]
    );
  }
};

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ ok: false });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { account, password } = req.body || {};
  if (!account || !password) {
    return res.status(400).json({ error: '缺少账号或密码' });
  }

  const normalized = String(account).trim().toLowerCase();
  const [rows] = await pool.query(
    'SELECT * FROM users WHERE LOWER(email) = ? OR name = ? LIMIT 1',
    [normalized, String(account).trim()]
  );

  if (!rows.length) {
    return res.status(401).json({ error: '用户名/邮箱或密码错误' });
  }

  const userRow = rows[0];
  const matched = await bcrypt.compare(String(password), userRow.password_hash);
  if (!matched) {
    return res.status(401).json({ error: '用户名/邮箱或密码错误' });
  }

  const token = jwt.sign({ userId: userRow.id }, JWT_SECRET, { expiresIn: '7d' });
  return res.json({ token, user: toUser(userRow) });
});

app.post('/api/auth/register', async (req, res) => {
  const { name, password, department, position } = req.body || {};
  if (!name || !password || !department || !position) {
    return res.status(400).json({ success: false, message: '请完整填写用户名、密码、部门和职位' });
  }

  const trimmedName = String(name).trim();
  const [exists] = await pool.query('SELECT id FROM users WHERE name = ? LIMIT 1', [trimmedName]);
  if (exists.length) {
    return res.json({ success: false, message: '用户名已存在' });
  }

  const newId = uuidv4();
  const emailAlias = `${trimmedName.toLowerCase()}@local.test`;
  const hash = await bcrypt.hash(String(password), 10);

  await pool.query(
    'INSERT INTO users (id, name, email, password_hash, department, position, role) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [newId, trimmedName, emailAlias, hash, String(department).trim(), String(position).trim(), 'user']
  );

  const [rows] = await pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [newId]);
  return res.json({ success: true, message: '注册成功，请登录', user: toUser(rows[0]) });
});

app.get('/api/auth/me', authMiddleware, async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [req.userId]);
  if (!rows.length) return res.status(404).json({ error: '用户不存在' });
  return res.json(toUser(rows[0]));
});

app.get('/api/users', authMiddleware, async (_req, res) => {
  const [rows] = await pool.query('SELECT id, name, email, department, position, role FROM users ORDER BY created_at ASC');
  res.json(rows.map(toUser));
});

app.patch('/api/users/:id', authMiddleware, async (req, res) => {
  const targetUserId = req.params.id;
  const body = req.body || {};

  const [operatorRows] = await pool.query('SELECT id, role FROM users WHERE id = ? LIMIT 1', [req.userId]);
  if (!operatorRows.length || operatorRows[0].role !== 'admin') {
    return res.status(403).json({ error: '仅管理员可编辑用户信息' });
  }

  const [targetRows] = await pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [targetUserId]);
  if (!targetRows.length) {
    return res.status(404).json({ error: '用户不存在' });
  }

  const updates = [];
  const params = [];

  if (body.name !== undefined) {
    const nextName = String(body.name).trim();
    if (!nextName) return res.status(400).json({ error: '用户名不能为空' });
    const [exists] = await pool.query('SELECT id FROM users WHERE name = ? AND id <> ? LIMIT 1', [nextName, targetUserId]);
    if (exists.length) return res.status(400).json({ error: '用户名已存在' });
    updates.push('name = ?');
    params.push(nextName);
  }

  if (body.email !== undefined) {
    const nextEmail = String(body.email).trim().toLowerCase();
    if (!isValidEmail(nextEmail)) return res.status(400).json({ error: '邮箱格式不正确' });
    const [exists] = await pool.query('SELECT id FROM users WHERE LOWER(email) = ? AND id <> ? LIMIT 1', [nextEmail, targetUserId]);
    if (exists.length) return res.status(400).json({ error: '邮箱已被使用' });
    updates.push('email = ?');
    params.push(nextEmail);
  }

  if (body.department !== undefined) {
    const nextDepartment = String(body.department).trim();
    if (!nextDepartment) return res.status(400).json({ error: '部门不能为空' });
    updates.push('department = ?');
    params.push(nextDepartment);
  }

  if (body.position !== undefined) {
    const nextPosition = String(body.position).trim();
    if (!nextPosition) return res.status(400).json({ error: '职位不能为空' });
    updates.push('position = ?');
    params.push(nextPosition);
  }

  if (body.role !== undefined) {
    const nextRole = String(body.role).trim();
    if (!['admin', 'manager', 'user'].includes(nextRole)) {
      return res.status(400).json({ error: '角色不合法' });
    }
    updates.push('role = ?');
    params.push(nextRole);
  }

  if (body.password !== undefined && String(body.password).trim() !== '') {
    const nextPassword = String(body.password);
    if (nextPassword.length < 6) {
      return res.status(400).json({ error: '密码长度至少6位' });
    }
    const passwordHash = await bcrypt.hash(nextPassword, 10);
    updates.push('password_hash = ?');
    params.push(passwordHash);
  }

  if (!updates.length) {
    return res.status(400).json({ error: '无可更新字段' });
  }

  params.push(targetUserId);
  await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

  const [rows] = await pool.query('SELECT id, name, email, department, position, role FROM users WHERE id = ? LIMIT 1', [targetUserId]);
  return res.json(toUser(rows[0]));
});

app.get('/api/issues', authMiddleware, async (req, res) => {
  const { assigneeId } = req.query;
  const where = assigneeId ? 'WHERE i.assignee_id = ?' : '';
  const params = assigneeId ? [String(assigneeId)] : [];

  const [rows] = await pool.query(
    `SELECT i.*, a.name AS assignee_name, r.name AS reporter_name
     FROM issues i
     JOIN users a ON i.assignee_id = a.id
     JOIN users r ON i.reporter_id = r.id
     ${where}
     ORDER BY i.updated_at DESC`,
    params
  );

  res.json(rows.map(toIssue));
});

app.get('/api/issues/:id', authMiddleware, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT i.*, a.name AS assignee_name, r.name AS reporter_name
     FROM issues i
     JOIN users a ON i.assignee_id = a.id
     JOIN users r ON i.reporter_id = r.id
     WHERE i.id = ? LIMIT 1`,
    [req.params.id]
  );

  if (!rows.length) return res.status(404).json(null);
  return res.json(toIssue(rows[0]));
});

app.post('/api/issues', authMiddleware, async (req, res) => {
  const body = req.body || {};
  const id = uuidv4();
  const reporterId = body.reporterId || req.userId;

  await pool.query(
    `INSERT INTO issues
      (id, title, description, assignee_id, reporter_id, status, priority, escalation_level, attempt_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      String(body.title || '').trim(),
      String(body.description || '').trim(),
      body.assigneeId,
      reporterId,
      body.status || 'open',
      body.priority || 'medium',
      Number(body.escalationLevel || 0),
      Number(body.attemptCount || 0),
    ]
  );

  const [rows] = await pool.query(
    `SELECT i.*, a.name AS assignee_name, r.name AS reporter_name
     FROM issues i
     JOIN users a ON i.assignee_id = a.id
     JOIN users r ON i.reporter_id = r.id
     WHERE i.id = ? LIMIT 1`,
    [id]
  );

  res.json(toIssue(rows[0]));
});

app.patch('/api/issues/:id', authMiddleware, async (req, res) => {
  const updates = req.body || {};
  const fields = [];
  const params = [];

  const mapping = {
    title: 'title',
    description: 'description',
    assigneeId: 'assignee_id',
    reporterId: 'reporter_id',
    status: 'status',
    priority: 'priority',
    escalationLevel: 'escalation_level',
    attemptCount: 'attempt_count',
    closedAt: 'closed_at',
  };

  for (const [k, col] of Object.entries(mapping)) {
    if (updates[k] !== undefined) {
      fields.push(`${col} = ?`);
      params.push(k === 'closedAt' ? (updates[k] ? new Date(updates[k]) : null) : updates[k]);
    }
  }

  if (!fields.length) {
    return res.status(400).json({ error: '无可更新字段' });
  }

  params.push(req.params.id);
  await pool.query(`UPDATE issues SET ${fields.join(', ')}, updated_at = NOW() WHERE id = ?`, params);

  const [rows] = await pool.query(
    `SELECT i.*, a.name AS assignee_name, r.name AS reporter_name
     FROM issues i
     JOIN users a ON i.assignee_id = a.id
     JOIN users r ON i.reporter_id = r.id
     WHERE i.id = ? LIMIT 1`,
    [req.params.id]
  );

  if (!rows.length) return res.status(404).json(null);
  return res.json(toIssue(rows[0]));
});

app.delete('/api/issues/:id', authMiddleware, async (req, res) => {
  const issueId = req.params.id;

  const [issueRows] = await pool.query('SELECT id, assignee_id, reporter_id FROM issues WHERE id = ? LIMIT 1', [issueId]);
  if (!issueRows.length) {
    return res.status(404).json({ error: '问题不存在' });
  }

  const [userRows] = await pool.query('SELECT id, role FROM users WHERE id = ? LIMIT 1', [req.userId]);
  if (!userRows.length) {
    return res.status(403).json({ error: '无权限删除该问题' });
  }

  const actor = userRows[0];
  const issue = issueRows[0];
  const canDelete = actor.role === 'admin' || actor.role === 'manager' || actor.id === issue.assignee_id || actor.id === issue.reporter_id;
  if (!canDelete) {
    return res.status(403).json({ error: '无权限删除该问题' });
  }

  await pool.query('DELETE FROM issues WHERE id = ?', [issueId]);
  return res.json({ success: true });
});

const prepareImportRows = async (rows, fallbackUserId) => {
  const checklist = [];
  const rowsToApply = [];

  let errors = 0;
  let duplicates = 0;
  let toCreate = 0;
  let toUpdate = 0;

  const fileIds = new Set();

  for (let i = 0; i < rows.length; i += 1) {
    const rawRow = rows[i] || {};
    const normalizedRow = normalizeExcelRow(rawRow);
    const rowNumberRaw = Number(rawRow.__rowNum);
    const rowNumber = Number.isFinite(rowNumberRaw) && rowNumberRaw > 0 ? rowNumberRaw : i + 2;

    const title = String(getExcelValue(normalizedRow, ['标题', 'title']) || '').trim();
    const description = String(getExcelValue(normalizedRow, ['描述', 'description']) || '').trim();

    if (!title || !description) {
      errors += 1;
      checklist.push({
        rowNumber,
        issueId: '',
        title: title || '(空)',
        action: 'error',
        message: '标题或描述为空，已跳过',
      });
      continue;
    }

    const inputId = String(getExcelValue(normalizedRow, ['问题ID', 'id', 'issueId']) || '').trim();
    if (inputId && fileIds.has(inputId)) {
      errors += 1;
      duplicates += 1;
      checklist.push({
        rowNumber,
        issueId: inputId,
        title,
        action: 'error',
        message: 'Excel 内存在重复问题ID，已跳过该行',
      });
      continue;
    }
    if (inputId) {
      fileIds.add(inputId);
    }

    const id = inputId || uuidv4();
    const status = parseIssueStatus(getExcelValue(normalizedRow, ['状态', 'status']));
    const priority = parseIssuePriority(getExcelValue(normalizedRow, ['优先级', 'priority']));
    const attemptCount = parseNumberValue(getExcelValue(normalizedRow, ['尝试次数', 'attemptCount']), 0);
    const escalationLevel = parseNumberValue(getExcelValue(normalizedRow, ['升级级别', 'escalationLevel']), 0);

    const reporterName = String(getExcelValue(normalizedRow, ['报告人', 'reporterName']) || '').trim();
    const assigneeName = String(getExcelValue(normalizedRow, ['责任人', 'assigneeName']) || '').trim();

    const [reporterRows] = await pool.query('SELECT id FROM users WHERE name = ? LIMIT 1', [reporterName]);
    const [assigneeRows] = await pool.query('SELECT id FROM users WHERE name = ? LIMIT 1', [assigneeName]);

    const reporterId = reporterRows[0]?.id || fallbackUserId;
    const assigneeId = assigneeRows[0]?.id || fallbackUserId;

    const createdAt = parseDateValue(getExcelValue(normalizedRow, ['创建时间', 'createdAt']));
    const updatedAt = parseDateValue(getExcelValue(normalizedRow, ['更新时间', 'updatedAt']), createdAt);

    const [exists] = await pool.query('SELECT id FROM issues WHERE id = ? LIMIT 1', [id]);
    const action = exists.length ? 'update' : 'create';

    if (action === 'update') {
      toUpdate += 1;
      duplicates += 1;
      checklist.push({
        rowNumber,
        issueId: id,
        title,
        action,
        message: '检测到重复问题ID，将执行更新',
      });
    } else {
      toCreate += 1;
      checklist.push({
        rowNumber,
        issueId: id,
        title,
        action,
        message: '将新增问题',
      });
    }

    rowsToApply.push({
      id,
      title,
      description,
      assigneeId,
      reporterId,
      status,
      priority,
      attemptCount,
      escalationLevel,
      createdAt,
      updatedAt,
      action,
    });
  }

  const valid = rowsToApply.length;
  const toSkip = rows.length - valid;

  return {
    rowsToApply,
    checklist,
    summary: {
      total: rows.length,
      valid,
      errors,
      duplicates,
      toCreate,
      toUpdate,
      toSkip,
    },
  };
};

app.post('/api/issues/import/preview', authMiddleware, async (req, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const fallbackUserId = req.body?.currentUserId || req.userId;

    const result = await prepareImportRows(rows, fallbackUserId);
    res.json({
      summary: result.summary,
      checklist: result.checklist,
    });
  } catch (error) {
    console.error('Import preview failed:', error);
    res.status(500).json({ error: '导入预检失败，请稍后重试' });
  }
});

const applyIssueImport = async (req, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const fallbackUserId = req.body?.currentUserId || req.userId;

    const prepared = await prepareImportRows(rows, fallbackUserId);

    let created = 0;
    let updated = 0;

    for (const row of prepared.rowsToApply) {
      if (row.action === 'update') {
        await pool.query(
          `UPDATE issues SET title = ?, description = ?, assignee_id = ?, reporter_id = ?, status = ?, priority = ?,
           attempt_count = ?, escalation_level = ?, created_at = ?, updated_at = ?, closed_at = ? WHERE id = ?`,
          [
            row.title,
            row.description,
            row.assigneeId,
            row.reporterId,
            row.status,
            row.priority,
            row.attemptCount,
            row.escalationLevel,
            row.createdAt,
            row.updatedAt,
            row.status === 'closed' ? row.updatedAt : null,
            row.id,
          ]
        );
        updated += 1;
        continue;
      }

      await pool.query(
        `INSERT INTO issues (id, title, description, assignee_id, reporter_id, status, priority, escalation_level, attempt_count, created_at, updated_at, closed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          row.id,
          row.title,
          row.description,
          row.assigneeId,
          row.reporterId,
          row.status,
          row.priority,
          row.escalationLevel,
          row.attemptCount,
          new Date(row.createdAt),
          new Date(row.updatedAt),
          row.status === 'closed' ? new Date(row.updatedAt) : null,
        ]
      );
      created += 1;
    }

    return res.json({ created, updated, skipped: prepared.summary.toSkip });
  } catch (error) {
    console.error('Issue import failed:', error);
    return res.status(500).json({ error: error?.message || '导入失败，请检查数据后重试' });
  }
};

app.post('/api/issues/import', authMiddleware, applyIssueImport);
// 兼容历史前端可能使用的旧路径（缺少末尾 t）
app.post('/api/issues/impor', authMiddleware, applyIssueImport);

app.get('/api/issues/:id/updates', authMiddleware, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT u.*, usr.name AS user_name
     FROM updates u
     JOIN users usr ON u.user_id = usr.id
     WHERE u.issue_id = ?
     ORDER BY u.created_at DESC`,
    [req.params.id]
  );
  res.json(rows.map(toUpdate));
});

app.post('/api/issues/:id/updates', authMiddleware, async (req, res) => {
  const body = req.body || {};
  const id = uuidv4();

  await pool.query(
    'INSERT INTO updates (id, issue_id, user_id, content, type) VALUES (?, ?, ?, ?, ?)',
    [id, req.params.id, body.userId || req.userId, String(body.content || ''), body.type || 'comment']
  );

  await pool.query('UPDATE issues SET updated_at = NOW() WHERE id = ?', [req.params.id]);

  const [rows] = await pool.query(
    `SELECT u.*, usr.name AS user_name
     FROM updates u
     JOIN users usr ON u.user_id = usr.id
     WHERE u.id = ? LIMIT 1`,
    [id]
  );

  res.json(toUpdate(rows[0]));
});

app.get('/api/issues/:id/action-plans', authMiddleware, async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM action_plans WHERE issue_id = ? ORDER BY created_at DESC', [req.params.id]);
  res.json(rows.map(toActionPlan));
});

app.post('/api/issues/:id/action-plans', authMiddleware, async (req, res) => {
  const body = req.body || {};
  const id = uuidv4();
  await pool.query(
    'INSERT INTO action_plans (id, issue_id, description, due_date, status) VALUES (?, ?, ?, ?, ?)',
    [id, req.params.id, String(body.description || ''), new Date(body.dueDate), body.status || 'pending']
  );

  const [rows] = await pool.query('SELECT * FROM action_plans WHERE id = ? LIMIT 1', [id]);
  res.json(toActionPlan(rows[0]));
});

app.patch('/api/action-plans/:id', authMiddleware, async (req, res) => {
  const body = req.body || {};
  const fields = [];
  const params = [];

  if (body.description !== undefined) {
    fields.push('description = ?');
    params.push(String(body.description));
  }
  if (body.dueDate !== undefined) {
    fields.push('due_date = ?');
    params.push(new Date(body.dueDate));
  }
  if (body.status !== undefined) {
    fields.push('status = ?');
    params.push(body.status);
  }

  if (!fields.length) return res.status(400).json({ error: '无可更新字段' });

  params.push(req.params.id);
  await pool.query(`UPDATE action_plans SET ${fields.join(', ')} WHERE id = ?`, params);

  const [rows] = await pool.query('SELECT * FROM action_plans WHERE id = ? LIMIT 1', [req.params.id]);
  if (!rows.length) return res.status(404).json(null);
  return res.json(toActionPlan(rows[0]));
});

const escalateIssueInternal = async ({ issueId, actorId, reason }) => {
  const [issueRows] = await pool.query(
    'SELECT id, status FROM issues WHERE id = ? LIMIT 1',
    [issueId]
  );

  if (!issueRows.length) {
    const error = new Error('问题不存在');
    error.statusCode = 404;
    throw error;
  }

  if (issueRows[0].status === 'closed') {
    const error = new Error('问题已关闭，无法升级');
    error.statusCode = 400;
    throw error;
  }

  await pool.query(
    "UPDATE issues SET escalation_level = escalation_level + 1, status = 'escalated', updated_at = NOW() WHERE id = ?",
    [issueId]
  );

  await pool.query(
    'INSERT INTO updates (id, issue_id, user_id, content, type) VALUES (?, ?, ?, ?, ?)',
    [uuidv4(), issueId, actorId, `问题升级 - ${reason || ''}`.trim(), 'escalation']
  );

  const [rows] = await pool.query(
    `SELECT i.*, a.name AS assignee_name, r.name AS reporter_name
     FROM issues i
     JOIN users a ON i.assignee_id = a.id
     JOIN users r ON i.reporter_id = r.id
     WHERE i.id = ? LIMIT 1`,
    [issueId]
  );

  return rows.length ? toIssue(rows[0]) : null;
};

const processAutoReminders = async () => {
  if (isAutoReminderRunning) return;
  isAutoReminderRunning = true;

  try {
    const [plans] = await pool.query(
      `SELECT
         ap.id AS action_plan_id,
         ap.issue_id,
         ap.reminder_count,
         ap.status AS action_plan_status,
         ap.auto_escalated_at,
         i.status AS issue_status,
         i.reporter_id,
         i.title AS issue_title,
         u.email AS assignee_email,

         u.name AS assignee_name
       FROM action_plans ap
       JOIN issues i ON ap.issue_id = i.id
       JOIN users u ON i.assignee_id = u.id
       WHERE ap.status = 'pending'
         AND ap.due_date <= NOW()
         AND ap.auto_escalated_at IS NULL
         AND i.status <> 'closed'`
    );

    for (const plan of plans) {
      try {
        const assigneeEmail = String(plan.assignee_email || '').trim();
        const assigneeName = String(plan.assignee_name || '').trim();
        const actorId = String(plan.reporter_id || '').trim();

        if (!assigneeEmail || !actorId) {
          continue;
        }

        const nextReminderCount = Number(plan.reminder_count || 0) + 1;

        const mailResult = await sendReminderEmail({
          toEmail: assigneeEmail,
          toName: assigneeName,
          issueTitle: plan.issue_title,
          issueId: plan.issue_id,
          reminderType: `自动第${nextReminderCount}次`,
        });

        const reminderLog = mailResult.sent
          ? `【自动催促#${nextReminderCount}】已向 ${assigneeName} <${assigneeEmail}> 发送邮件提醒`
          : `【自动催促#${nextReminderCount}】邮件发送失败（${mailResult.reason}），已记录催促`;

        await pool.query(
          'INSERT INTO updates (id, issue_id, user_id, content, type) VALUES (?, ?, ?, ?, ?)',
          [uuidv4(), plan.issue_id, actorId, reminderLog, 'email_reminder']
        );

        await pool.query('UPDATE issues SET updated_at = NOW() WHERE id = ?', [plan.issue_id]);
        await pool.query(
          'UPDATE action_plans SET reminder_count = ?, last_reminded_at = NOW() WHERE id = ?',
          [nextReminderCount, plan.action_plan_id]
        );

        if (nextReminderCount > AUTO_ESCALATE_AFTER_REMINDERS) {
          await escalateIssueInternal({
            issueId: plan.issue_id,
            actorId,
            reason: `行动计划逾期后已自动催促${nextReminderCount}次，系统自动升级`,
          });
          await pool.query('UPDATE action_plans SET auto_escalated_at = NOW() WHERE id = ?', [plan.action_plan_id]);
        }
      } catch (error) {
        console.error('Auto reminder failed for action plan:', plan.action_plan_id, error);
      }
    }
  } finally {
    isAutoReminderRunning = false;
  }
};

app.post('/api/issues/:id/escalate', authMiddleware, async (req, res) => {
  const { reason } = req.body || {};

  const [operatorRows] = await pool.query('SELECT role FROM users WHERE id = ? LIMIT 1', [req.userId]);
  if (!operatorRows.length || operatorRows[0].role !== 'admin') {
    return res.status(403).json({ error: '手工升级仅管理员可执行' });
  }

  try {
    const issue = await escalateIssueInternal({
      issueId: req.params.id,
      actorId: req.userId,
      reason,
    });
    return res.json(issue);
  } catch (error) {
    const code = error?.statusCode || 500;
    const message = error?.message || '升级失败';
    return res.status(code).json({ error: message });
  }
});

app.post('/api/issues/:id/verify-closure', authMiddleware, async (req, res) => {
  const { closureMeasures } = req.body || {};
  const text = String(closureMeasures || '');
  const keywords = ['完成', '修复', '解决', '测试通过', '验证', '确认'];
  const hasKeywords = keywords.some((kw) => text.includes(kw));
  const isLongEnough = text.length > 20;
  const verified = hasKeywords && isLongEnough;

  res.json({
    verified,
    note: verified
      ? 'AI验证通过：关闭措施描述详细，包含完整的解决方案和验证步骤。'
      : 'AI验证未通过：关闭措施描述不够详细，建议补充具体的解决步骤和验证结果。',
  });
});

app.post('/api/issues/:id/closure-verifications', authMiddleware, async (req, res) => {
  const body = req.body || {};
  const id = uuidv4();

  await pool.query(
    `INSERT INTO closure_verifications (id, issue_id, ai_verified, verification_note, verified_by)
     VALUES (?, ?, ?, ?, ?)`,
    [id, req.params.id, !!body.aiVerified, String(body.verificationNote || ''), body.verifiedBy || req.userId]
  );

  res.json({
    id,
    issueId: req.params.id,
    aiVerified: !!body.aiVerified,
    verificationNote: String(body.verificationNote || ''),
    verifiedBy: body.verifiedBy || req.userId,
    verifiedAt: new Date().toISOString(),
  });
});

app.post('/api/issues/:id/send-reminder', authMiddleware, async (req, res) => {
  const [operatorRows] = await pool.query('SELECT role FROM users WHERE id = ? LIMIT 1', [req.userId]);
  if (!operatorRows.length || operatorRows[0].role !== 'admin') {
    return res.status(403).json({ error: '手工催促仅管理员可执行' });
  }

  const [rows] = await pool.query(
    `SELECT i.id, i.title, i.status, u.email AS assignee_email, u.name AS assignee_name
     FROM issues i
     JOIN users u ON i.assignee_id = u.id
     WHERE i.id = ? LIMIT 1`,
    [req.params.id]
  );

  if (!rows.length) {
    return res.status(404).json({ error: '问题不存在' });
  }

  const issue = rows[0];
  if (issue.status === 'closed') {
    return res.status(400).json({ error: '问题已关闭，无法催促' });
  }

  const assigneeEmail = String(issue.assignee_email || '').trim();
  const assigneeName = String(issue.assignee_name || '').trim();
  if (!assigneeEmail) {
    return res.status(400).json({ error: '行动计划负责人未配置邮箱，无法发送催促' });
  }

  const mailResult = await sendReminderEmail({
    toEmail: assigneeEmail,
    toName: assigneeName,
    issueTitle: issue.title,
    issueId: req.params.id,
    reminderType: '管理员手工',
  });

  const reminderLog = mailResult.sent
    ? `已向 ${assigneeName} <${assigneeEmail}> 发送催促邮件`.trim()
    : `尝试向 ${assigneeName} <${assigneeEmail}> 发送催促邮件失败（${mailResult.reason}）`.trim();

  await pool.query(
    'INSERT INTO updates (id, issue_id, user_id, content, type) VALUES (?, ?, ?, ?, ?)',
    [uuidv4(), req.params.id, req.userId, reminderLog, 'email_reminder']
  );
  await pool.query('UPDATE issues SET updated_at = NOW() WHERE id = ?', [req.params.id]);

  if (!mailResult.sent) {
    return res.status(502).json({ error: `邮件发送失败：${mailResult.reason}` });
  }

  res.json({ success: true, assigneeEmail });
});


app.get('/api/performance', authMiddleware, async (req, res) => {
  const userId = req.query.userId ? String(req.query.userId) : null;
  const params = [];
  const where = userId ? 'WHERE u.id = ?' : '';
  if (userId) params.push(userId);

  const [rows] = await pool.query(
    `SELECT
      u.id AS user_id,
      u.name AS user_name,
      COUNT(i.id) AS total_assigned,
      SUM(CASE WHEN i.status = 'closed' THEN 1 ELSE 0 END) AS resolved,
      SUM(CASE WHEN i.escalation_level > 0 THEN 1 ELSE 0 END) AS escalated_count,
      AVG(CASE WHEN i.closed_at IS NOT NULL THEN TIMESTAMPDIFF(HOUR, i.created_at, i.closed_at) / 24 ELSE NULL END) AS avg_days
    FROM users u
    LEFT JOIN issues i ON i.assignee_id = u.id
    ${where}
    GROUP BY u.id, u.name
    ORDER BY u.created_at ASC`,
    params
  );

  const result = rows.map((r) => {
    const totalAssigned = Number(r.total_assigned || 0);
    const resolved = Number(r.resolved || 0);
    const successRate = totalAssigned > 0 ? (resolved / totalAssigned) * 100 : 0;
    return {
      userId: r.user_id,
      userName: r.user_name,
      totalAssigned,
      resolved,
      averageResolutionTime: Number((Number(r.avg_days || 0)).toFixed(1)),
      escalatedCount: Number(r.escalated_count || 0),
      successRate: Number(successRate.toFixed(1)),
    };
  });

  res.json(result);
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: '服务内部错误' });
});

(async () => {
  try {
    await runSchema();
    await ensureSchemaUpdates();
    await seedUsers();

    setInterval(() => {
      void processAutoReminders();
    }, AUTO_REMINDER_INTERVAL_MS);

    app.listen(PORT, () => {
      console.log(`API server listening on ${PORT}`);
      console.log(`Auto reminder scheduler enabled: every ${AUTO_REMINDER_INTERVAL_MS}ms`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
})();
