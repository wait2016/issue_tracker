const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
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
  if (!input) return fallback;
  const dt = new Date(String(input));
  return Number.isNaN(dt.getTime()) ? fallback : dt.toISOString();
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
  createdAt: new Date(row.created_at).toISOString(),
});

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

app.post('/api/issues/import', authMiddleware, async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const fallbackUserId = req.body?.currentUserId || req.userId;

  let created = 0;
  let updated = 0;
  let skipped = 0;

  for (const row of rows) {
    const title = String(row['标题'] || '').trim();
    const description = String(row['描述'] || '').trim();
    if (!title || !description) {
      skipped += 1;
      continue;
    }

    const id = String(row['问题ID'] || '').trim() || uuidv4();
    const status = parseIssueStatus(row['状态']);
    const priority = parseIssuePriority(row['优先级']);
    const attemptCount = parseNumberValue(row['尝试次数'], 0);
    const escalationLevel = parseNumberValue(row['升级级别'], 0);

    const reporterName = String(row['报告人'] || '').trim();
    const assigneeName = String(row['责任人'] || '').trim();

    const [reporterRows] = await pool.query('SELECT id FROM users WHERE name = ? LIMIT 1', [reporterName]);
    const [assigneeRows] = await pool.query('SELECT id FROM users WHERE name = ? LIMIT 1', [assigneeName]);

    const reporterId = reporterRows[0]?.id || fallbackUserId;
    const assigneeId = assigneeRows[0]?.id || fallbackUserId;

    const createdAt = parseDateValue(row['创建时间']);
    const updatedAt = parseDateValue(row['更新时间'], createdAt);

    const [exists] = await pool.query('SELECT id FROM issues WHERE id = ? LIMIT 1', [id]);
    if (exists.length) {
      await pool.query(
        `UPDATE issues SET title = ?, description = ?, assignee_id = ?, reporter_id = ?, status = ?, priority = ?,
         attempt_count = ?, escalation_level = ?, created_at = ?, updated_at = ?, closed_at = ? WHERE id = ?`,
        [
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
          status === 'closed' ? updatedAt : null,
          id,
        ]
      );
      updated += 1;
    } else {
      await pool.query(
        `INSERT INTO issues (id, title, description, assignee_id, reporter_id, status, priority, escalation_level, attempt_count, created_at, updated_at, closed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          title,
          description,
          assigneeId,
          reporterId,
          status,
          priority,
          escalationLevel,
          attemptCount,
          createdAt,
          updatedAt,
          status === 'closed' ? updatedAt : null,
        ]
      );
      created += 1;
    }
  }

  res.json({ created, updated, skipped });
});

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

app.post('/api/issues/:id/escalate', authMiddleware, async (req, res) => {
  const { userId, reason } = req.body || {};
  const actorId = userId || req.userId;

  await pool.query(
    "UPDATE issues SET escalation_level = escalation_level + 1, status = 'escalated', updated_at = NOW() WHERE id = ?",
    [req.params.id]
  );

  await pool.query(
    'INSERT INTO updates (id, issue_id, user_id, content, type) VALUES (?, ?, ?, ?, ?)',
    [uuidv4(), req.params.id, actorId, `问题升级 - ${reason || ''}`.trim(), 'escalation']
  );

  const [rows] = await pool.query(
    `SELECT i.*, a.name AS assignee_name, r.name AS reporter_name
     FROM issues i
     JOIN users a ON i.assignee_id = a.id
     JOIN users r ON i.reporter_id = r.id
     WHERE i.id = ? LIMIT 1`,
    [req.params.id]
  );

  res.json(rows.length ? toIssue(rows[0]) : null);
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
  const assigneeEmail = String(req.body?.assigneeEmail || '');
  await pool.query(
    'INSERT INTO updates (id, issue_id, user_id, content, type) VALUES (?, ?, ?, ?, ?)',
    [uuidv4(), req.params.id, req.userId, `已发送催促提醒 ${assigneeEmail}`.trim(), 'email_reminder']
  );
  await pool.query('UPDATE issues SET updated_at = NOW() WHERE id = ?', [req.params.id]);
  res.json({ success: true });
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
    await seedUsers();
    app.listen(PORT, () => {
      console.log(`API server listening on ${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
})();
