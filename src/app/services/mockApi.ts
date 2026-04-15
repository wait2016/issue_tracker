// 模拟API服务 - 在实际应用中，这些将连接到MySQL后端

import { 
  User, 
  Issue, 
  Update, 
  ActionPlan, 
  ClosureVerification,
  UserPerformance,
  IssueStatus,
  UpdateType
} from '../types';

// 模拟数据存储
let users: User[] = [
  { id: '1', name: '张三', email: 'zhang@example.com', department: '运维部', position: '系统管理员', role: 'admin', password: '123456' },
  { id: '2', name: '李四', email: 'li@example.com', department: '生产管理部', position: '部门经理', role: 'manager', password: '123456' },
  { id: '3', name: '王五', email: 'wang@example.com', department: '设备保障部', position: '工程师', role: 'user', password: '123456' },
  { id: '4', name: '赵六', email: 'zhao@example.com', department: '质量部', position: '质检员', role: 'user', password: '123456' },
];

let issues: Issue[] = [
  {
    id: '1',
    title: '生产线设备故障',
    description: 'A线第3号设备出现异常噪音，需要立即检修',
    assigneeId: '3',
    assigneeName: '王五',
    reporterId: '2',
    reporterName: '李四',
    status: 'in_progress',
    priority: 'high',
    createdAt: '2026-03-10T08:30:00Z',
    updatedAt: '2026-03-15T14:20:00Z',
    escalationLevel: 0,
    attemptCount: 1,
  },
  {
    id: '2',
    title: '质量检测不合格',
    description: '批次#2024-03-001的产品质量检测不合格，需要分析原因并制定改进措施',
    assigneeId: '4',
    assigneeName: '赵六',
    reporterId: '1',
    reporterName: '张三',
    status: 'escalated',
    priority: 'critical',
    createdAt: '2026-03-01T09:00:00Z',
    updatedAt: '2026-03-18T10:30:00Z',
    escalationLevel: 2,
    attemptCount: 3,
  },
];

let updates: Update[] = [
  {
    id: '1',
    issueId: '1',
    userId: '3',
    userName: '王五',
    content: '已联系维修团队，预计今天下午完成检修',
    timestamp: '2026-03-15T14:20:00Z',
    type: 'comment',
  },
  {
    id: '2',
    issueId: '2',
    userId: '4',
    userName: '赵六',
    content: '初步分析显示是原材料问题',
    timestamp: '2026-03-05T11:00:00Z',
    type: 'comment',
  },
  {
    id: '3',
    issueId: '2',
    userId: '1',
    userName: '张三',
    content: '问题升级 - 超过2次未能解决',
    timestamp: '2026-03-18T10:30:00Z',
    type: 'escalation',
  },
];

let actionPlans: ActionPlan[] = [
  {
    id: '1',
    issueId: '1',
    description: '联系设备供应商进行专业检修',
    dueDate: '2026-03-20T17:00:00Z',
    status: 'pending',
    createdAt: '2026-03-15T14:20:00Z',
  },
  {
    id: '2',
    issueId: '2',
    description: '更换供应商并重新生产',
    dueDate: '2026-03-25T17:00:00Z',
    status: 'pending',
    createdAt: '2026-03-18T10:30:00Z',
  },
];

let closureVerifications: ClosureVerification[] = [];

// 模拟延迟
const delay = (ms: number = 500) => new Promise(resolve => setTimeout(resolve, ms));

// Auth API
export const authApi = {
  login: async (account: string, password: string): Promise<User | null> => {
    await delay();
    const normalizedAccount = account.trim().toLowerCase();
    const user = users.find(
      u =>
        (u.email.toLowerCase() === normalizedAccount || u.name === account.trim()) &&
        u.password === password
    );
    if (user) {
      const { password, ...userWithoutPassword } = user;
      return userWithoutPassword;
    }
    return null;
  },

  register: async (payload: {
    name: string;
    password: string;
    department: string;
    position: string;
  }): Promise<{ success: boolean; message: string; user?: User }> => {
    await delay();

    const name = payload.name.trim();
    const existing = users.find(u => u.name === name);

    if (existing) {
      return { success: false, message: '用户名已存在' };
    }

    const emailAlias = `${name.toLowerCase()}@local.test`;
    const newUser: User = {
      id: Date.now().toString(),
      name,
      email: emailAlias,
      department: payload.department.trim(),
      position: payload.position.trim(),
      role: 'user',
      password: payload.password,
    };

    users.push(newUser);

    const { password, ...safeUser } = newUser;
    return {
      success: true,
      message: '注册成功，请登录',
      user: safeUser,
    };
  },
  
  getCurrentUser: async (userId: string): Promise<User | null> => {
    await delay();
    const user = users.find(u => u.id === userId);
    if (user) {
      const { password, ...userWithoutPassword } = user;
      return userWithoutPassword;
    }
    return null;
  },
};

// Issue API
export const issueApi = {
  getAll: async (): Promise<Issue[]> => {
    await delay();
    // 在真实应用中: SELECT * FROM issues ORDER BY updatedAt DESC
    return [...issues].sort((a, b) => 
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  },
  
  getByAssignee: async (assigneeId: string): Promise<Issue[]> => {
    await delay();
    // 在真实应用中: SELECT * FROM issues WHERE assigneeId = ? ORDER BY updatedAt DESC
    return issues.filter(i => i.assigneeId === assigneeId)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  },
  
  getById: async (id: string): Promise<Issue | null> => {
    await delay();
    // 在真实应用中: SELECT * FROM issues WHERE id = ?
    return issues.find(i => i.id === id) || null;
  },
  
  create: async (issue: Omit<Issue, 'id' | 'createdAt' | 'updatedAt'>): Promise<Issue> => {
    await delay();
    const assignee = users.find(u => u.id === issue.assigneeId);
    const reporter = users.find(u => u.id === issue.reporterId);
    
    const newIssue: Issue = {
      ...issue,
      id: Date.now().toString(),
      assigneeName: assignee?.name || '',
      reporterName: reporter?.name || '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    
    // 在真实应用中: INSERT INTO issues ...
    issues.push(newIssue);
    return newIssue;
  },
  
  update: async (id: string, updates: Partial<Issue>): Promise<Issue | null> => {
    await delay();
    const index = issues.findIndex(i => i.id === id);
    if (index === -1) return null;
    
    // 在真实应用中: UPDATE issues SET ... WHERE id = ?
    issues[index] = {
      ...issues[index],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    
    return issues[index];
  },
};

// Update API
export const updateApi = {
  getByIssue: async (issueId: string): Promise<Update[]> => {
    await delay();
    // 在真实应用中: SELECT * FROM updates WHERE issueId = ? ORDER BY timestamp DESC
    return updates.filter(u => u.issueId === issueId)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  },
  
  create: async (update: Omit<Update, 'id' | 'timestamp'>): Promise<Update> => {
    await delay();
    const user = users.find(u => u.id === update.userId);
    
    const newUpdate: Update = {
      ...update,
      id: Date.now().toString(),
      userName: user?.name || '',
      timestamp: new Date().toISOString(),
    };
    
    // 在真实应用中: INSERT INTO updates ...
    updates.push(newUpdate);
    
    // 更新问题的更新时间
    const issue = issues.find(i => i.id === update.issueId);
    if (issue) {
      issue.updatedAt = newUpdate.timestamp;
    }
    
    return newUpdate;
  },
};

// Action Plan API
export const actionPlanApi = {
  getByIssue: async (issueId: string): Promise<ActionPlan[]> => {
    await delay();
    // 在真实应用中: SELECT * FROM action_plans WHERE issueId = ? ORDER BY createdAt DESC
    return actionPlans.filter(ap => ap.issueId === issueId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },
  
  create: async (plan: Omit<ActionPlan, 'id' | 'createdAt'>): Promise<ActionPlan> => {
    await delay();
    const newPlan: ActionPlan = {
      ...plan,
      id: Date.now().toString(),
      createdAt: new Date().toISOString(),
    };
    
    // 在真实应用中: INSERT INTO action_plans ...
    actionPlans.push(newPlan);
    return newPlan;
  },
  
  update: async (id: string, updates: Partial<ActionPlan>): Promise<ActionPlan | null> => {
    await delay();
    const index = actionPlans.findIndex(ap => ap.id === id);
    if (index === -1) return null;
    
    // 在真实应用中: UPDATE action_plans SET ... WHERE id = ?
    actionPlans[index] = {
      ...actionPlans[index],
      ...updates,
    };
    
    return actionPlans[index];
  },
};

// AI验证API
export const aiVerificationApi = {
  verifyClosureMeasures: async (issueId: string, closureMeasures: string): Promise<{ verified: boolean; note: string }> => {
    await delay(1500); // AI处理需要更长时间
    
    // 在真实应用中: 调用OpenAI或其他AI服务进行验证
    // 这里是模拟逻辑
    const keywords = ['完成', '修复', '解决', '测试通过', '验证', '确认'];
    const hasKeywords = keywords.some(kw => closureMeasures.includes(kw));
    const isLongEnough = closureMeasures.length > 20;
    
    const verified = hasKeywords && isLongEnough;
    
    return {
      verified,
      note: verified 
        ? 'AI验证通过：关闭措施描述详细，包含完整的解决方案和验证步骤。'
        : 'AI验证未通过：关闭措施描述不够详细，建议补充具体的解决步骤和验证结果。',
    };
  },
  
  saveVerification: async (verification: Omit<ClosureVerification, 'id' | 'verifiedAt'>): Promise<ClosureVerification> => {
    await delay();
    const newVerification: ClosureVerification = {
      ...verification,
      id: Date.now().toString(),
      verifiedAt: new Date().toISOString(),
    };
    
    // 在真实应用中: INSERT INTO closure_verifications ...
    closureVerifications.push(newVerification);
    return newVerification;
  },
};

// 邮件API
export const emailApi = {
  sendReminder: async (issueId: string, assigneeEmail: string): Promise<boolean> => {
    await delay();
    
    // 在真实应用中: 调用邮件服务（如SendGrid, AWS SES等）
    console.log(`发送催促邮件到 ${assigneeEmail} 关于问题 #${issueId}`);
    
    // 记录邮件发送
    const issue = issues.find(i => i.id === issueId);
    if (issue) {
      updates.push({
        id: Date.now().toString(),
        issueId,
        userId: 'system',
        userName: '系统',
        content: `已发送催促邮件到 ${assigneeEmail}`,
        timestamp: new Date().toISOString(),
        type: 'email_reminder',
      });
    }
    
    return true;
  },
};

// 升级API
export const escalationApi = {
  escalateIssue: async (issueId: string, userId: string, reason: string): Promise<Issue | null> => {
    await delay();
    
    const issue = issues.find(i => i.id === issueId);
    if (!issue) return null;
    
    // 在真实应用中: 
    // BEGIN TRANSACTION
    // UPDATE issues SET escalationLevel = escalationLevel + 1, status = 'escalated' WHERE id = ?
    // INSERT INTO updates ...
    // COMMIT
    
    issue.escalationLevel += 1;
    issue.status = 'escalated';
    issue.updatedAt = new Date().toISOString();
    
    // 记录升级
    const user = users.find(u => u.id === userId);
    updates.push({
      id: Date.now().toString(),
      issueId,
      userId,
      userName: user?.name || '',
      content: `问题升级（级别 ${issue.escalationLevel}）- ${reason}`,
      timestamp: new Date().toISOString(),
      type: 'escalation',
    });
    
    return issue;
  },
};

// 绩效API
export const performanceApi = {
  getUserPerformance: async (userId?: string): Promise<UserPerformance[]> => {
    await delay();
    
    // 在真实应用中: 复杂的SQL查询统计每个用户的绩效
    const userIds = userId ? [userId] : users.map(u => u.id);
    
    return userIds.map(uid => {
      const user = users.find(u => u.id === uid);
      const userIssues = issues.filter(i => i.assigneeId === uid);
      const totalAssigned = userIssues.length;
      const resolved = userIssues.filter(i => i.status === 'closed').length;
      const escalatedCount = userIssues.filter(i => i.escalationLevel > 0).length;
      
      // 计算平均解决时间
      const resolvedIssues = userIssues.filter(i => i.closedAt);
      const totalTime = resolvedIssues.reduce((sum, issue) => {
        const created = new Date(issue.createdAt).getTime();
        const closed = new Date(issue.closedAt!).getTime();
        return sum + (closed - created);
      }, 0);
      const averageResolutionTime = resolvedIssues.length > 0 
        ? totalTime / resolvedIssues.length / (1000 * 60 * 60 * 24) // 转换为天数
        : 0;
      
      const successRate = totalAssigned > 0 ? (resolved / totalAssigned) * 100 : 0;
      
      return {
        userId: uid,
        userName: user?.name || '',
        totalAssigned,
        resolved,
        averageResolutionTime: Math.round(averageResolutionTime * 10) / 10,
        escalatedCount,
        successRate: Math.round(successRate * 10) / 10,
      };
    });
  },
};

// 用户API
export const userApi = {
  getAll: async (): Promise<User[]> => {
    await delay();
    // 在真实应用中: SELECT id, name, email, role FROM users
    return users.map(({ password, ...user }) => user);
  },
};
