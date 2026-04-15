# MySQL后端集成指南

本应用目前使用模拟数据和前端状态管理。要连接到真实的MySQL数据库，需要按照以下步骤操作：

## 1. 数据库设计

### MySQL表结构

```sql
-- 用户表
CREATE TABLE users (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'manager', 'user') NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 问题表
CREATE TABLE issues (
  id VARCHAR(36) PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  assignee_id VARCHAR(36) NOT NULL,
  reporter_id VARCHAR(36) NOT NULL,
  status ENUM('open', 'in_progress', 'pending_verification', 'closed', 'escalated') NOT NULL,
  priority ENUM('low', 'medium', 'high', 'critical') NOT NULL,
  escalation_level INT DEFAULT 0,
  attempt_count INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  closed_at TIMESTAMP NULL,
  FOREIGN KEY (assignee_id) REFERENCES users(id),
  FOREIGN KEY (reporter_id) REFERENCES users(id),
  INDEX idx_assignee (assignee_id),
  INDEX idx_status (status),
  INDEX idx_updated_at (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 更新记录表
CREATE TABLE updates (
  id VARCHAR(36) PRIMARY KEY,
  issue_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  content TEXT NOT NULL,
  type ENUM('comment', 'status_change', 'assignment', 'escalation', 'email_reminder') NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (issue_id) REFERENCES issues(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX idx_issue (issue_id),
  INDEX idx_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 行动计划表
CREATE TABLE action_plans (
  id VARCHAR(36) PRIMARY KEY,
  issue_id VARCHAR(36) NOT NULL,
  description TEXT NOT NULL,
  due_date TIMESTAMP NOT NULL,
  status ENUM('pending', 'completed', 'overdue') NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (issue_id) REFERENCES issues(id) ON DELETE CASCADE,
  INDEX idx_issue (issue_id),
  INDEX idx_due_date (due_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 关闭验证表
CREATE TABLE closure_verifications (
  id VARCHAR(36) PRIMARY KEY,
  issue_id VARCHAR(36) NOT NULL,
  ai_verified BOOLEAN NOT NULL,
  verification_note TEXT NOT NULL,
  verified_by VARCHAR(36) NOT NULL,
  verified_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (issue_id) REFERENCES issues(id) ON DELETE CASCADE,
  FOREIGN KEY (verified_by) REFERENCES users(id),
  INDEX idx_issue (issue_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 邮件日志表
CREATE TABLE email_logs (
  id VARCHAR(36) PRIMARY KEY,
  issue_id VARCHAR(36) NOT NULL,
  recipient_email VARCHAR(255) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  status ENUM('sent', 'failed') NOT NULL,
  FOREIGN KEY (issue_id) REFERENCES issues(id) ON DELETE CASCADE,
  INDEX idx_issue (issue_id),
  INDEX idx_sent_at (sent_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

## 2. 后端API实现

### 推荐技术栈
- **Node.js + Express**: 轻量级API服务器
- **mysql2**: MySQL连接库
- **JWT**: 用户认证
- **bcrypt**: 密码加密
- **nodemailer**: 发送邮件
- **OpenAI API**: AI验证功能

### API端点示例

```javascript
// server.js
const express = require('express');
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const app = express();
app.use(express.json());

// MySQL连接池
const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
});

// 认证中间件
const authMiddleware = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = decoded.userId;
    next();
  } catch (error) {
    res.status(401).json({ error: 'Invalid token' });
  }
};

// 登录
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  const [users] = await pool.query(
    'SELECT * FROM users WHERE email = ?',
    [email]
  );
  
  if (users.length === 0) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  
  const user = users[0];
  const valid = await bcrypt.compare(password, user.password_hash);
  
  if (!valid) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  
  const token = jwt.sign({ userId: user.id }, process.env.JWT_SECRET);
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

// 获取所有问题
app.get('/api/issues', authMiddleware, async (req, res) => {
  const [issues] = await pool.query(`
    SELECT 
      i.*,
      u1.name as assignee_name,
      u2.name as reporter_name
    FROM issues i
    JOIN users u1 ON i.assignee_id = u1.id
    JOIN users u2 ON i.reporter_id = u2.id
    ORDER BY i.updated_at DESC
  `);
  res.json(issues);
});

// 创建问题
app.post('/api/issues', authMiddleware, async (req, res) => {
  const { title, description, assigneeId, priority } = req.body;
  const id = generateUUID();
  
  await pool.query(
    `INSERT INTO issues (id, title, description, assignee_id, reporter_id, status, priority, escalation_level, attempt_count)
     VALUES (?, ?, ?, ?, ?, 'open', ?, 0, 0)`,
    [id, title, description, assigneeId, req.userId, priority]
  );
  
  const [issue] = await pool.query('SELECT * FROM issues WHERE id = ?', [id]);
  res.json(issue[0]);
});

// AI验证API
app.post('/api/issues/:id/verify-closure', authMiddleware, async (req, res) => {
  const { closureMeasures } = req.body;
  
  // 调用OpenAI API进行验证
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const completion = await openai.chat.completions.create({
    model: "gpt-4",
    messages: [{
      role: "system",
      content: "你是一个问题跟踪系统的验证助手。评估关闭措施是否详细、完整。"
    }, {
      role: "user",
      content: `请评估以下关闭措施是否足够详细：\n\n${closureMeasures}`
    }],
  });
  
  // 解析AI响应并返回结果
  res.json({ verified: true, note: completion.choices[0].message.content });
});

// 发送邮件提醒
app.post('/api/issues/:id/send-reminder', authMiddleware, async (req, res) => {
  const { id } = req.params;
  
  // 获取问题和责任人信息
  const [issues] = await pool.query(`
    SELECT i.*, u.email, u.name
    FROM issues i
    JOIN users u ON i.assignee_id = u.id
    WHERE i.id = ?
  `, [id]);
  
  if (issues.length === 0) {
    return res.status(404).json({ error: 'Issue not found' });
  }
  
  const issue = issues[0];
  
  // 使用nodemailer发送邮件
  const nodemailer = require('nodemailer');
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: process.env.SMTP_PORT,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
  
  await transporter.sendMail({
    from: process.env.SMTP_FROM,
    to: issue.email,
    subject: `问题催促提醒：${issue.title}`,
    html: `
      <h2>问题催促提醒</h2>
      <p>您好 ${issue.name}，</p>
      <p>您有一个待处理的问题需要关注：</p>
      <p><strong>${issue.title}</strong></p>
      <p>${issue.description}</p>
      <p>请尽快处理。</p>
    `,
  });
  
  // 记录邮件发送
  await pool.query(
    'INSERT INTO email_logs (id, issue_id, recipient_email, subject, status) VALUES (?, ?, ?, ?, ?)',
    [generateUUID(), id, issue.email, `问题催促提醒：${issue.title}`, 'sent']
  );
  
  res.json({ success: true });
});

app.listen(3000, () => {
  console.log('Server running on port 3000');
});
```

## 3. 前端修改

将 `/src/app/services/mockApi.ts` 中的所有函数改为调用真实的API端点：

```typescript
// 示例：修改issueApi.getAll
export const issueApi = {
  getAll: async (): Promise<Issue[]> => {
    const token = localStorage.getItem('token');
    const response = await fetch('/api/issues', {
      headers: {
        'Authorization': `Bearer ${token}`,
      },
    });
    return response.json();
  },
  // ... 其他方法
};
```

## 4. 环境变量配置

创建 `.env` 文件：

```env
# 数据库配置
DB_HOST=localhost
DB_USER=your_db_user
DB_PASSWORD=your_db_password
DB_NAME=issue_tracker

# JWT密钥
JWT_SECRET=your_jwt_secret_key

# OpenAI API（用于AI验证）
OPENAI_API_KEY=your_openai_api_key

# 邮件服务配置
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_email_password
SMTP_FROM=noreply@yourcompany.com
```

## 5. 定时任务（可选）

使用node-cron设置定时任务，自动发送催促邮件：

```javascript
const cron = require('node-cron');

// 每天早上9点检查超期未处理的问题
cron.schedule('0 9 * * *', async () => {
  const [overdueIssues] = await pool.query(`
    SELECT i.*, u.email, u.name
    FROM issues i
    JOIN users u ON i.assignee_id = u.id
    WHERE i.status IN ('open', 'in_progress')
    AND i.updated_at < DATE_SUB(NOW(), INTERVAL 3 DAY)
  `);
  
  for (const issue of overdueIssues) {
    // 发送催促邮件
    await sendReminderEmail(issue);
  }
});
```

## 6. 部署建议

- **前端**: 部署到Vercel、Netlify或其他静态托管服务
- **后端API**: 部署到AWS、DigitalOcean、Heroku等
- **数据库**: 使用AWS RDS、Google Cloud SQL或自建MySQL服务器
- **配置CORS**: 允许前端域名访问后端API

## 注意事项

1. **安全性**:
   - 所有密码必须使用bcrypt加密存储
   - 使用JWT进行身份验证
   - 配置HTTPS
   - 防止SQL注入（使用参数化查询）

2. **性能优化**:
   - 为常用查询字段添加索引
   - 使用连接池管理数据库连接
   - 实现分页功能

3. **数据备份**:
   - 定期备份MySQL数据库
   - 设置数据恢复策略

4. **监控**:
   - 记录错误日志
   - 监控API性能
   - 设置告警机制
