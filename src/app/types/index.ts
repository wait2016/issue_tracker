// 数据类型定义

export type UserRole = 'admin' | 'manager' | 'user';

export type IssueStatus = 'open' | 'in_progress' | 'pending_verification' | 'closed' | 'escalated';

export type IssuePriority = 'low' | 'medium' | 'high' | 'critical';

export type UpdateType = 'comment' | 'status_change' | 'assignment' | 'escalation' | 'email_reminder';

export interface User {
  id: string;
  name: string;
  email: string;
  department: string;
  position: string;
  role: UserRole;
  password?: string;
}

export interface Issue {
  id: string;
  title: string;
  description: string;
  assigneeId: string;
  assigneeName: string;
  reporterId: string;
  reporterName: string;
  status: IssueStatus;
  priority: IssuePriority;
  createdAt: string;
  updatedAt: string;
  closedAt?: string;
  escalationLevel: number; // 0 = no escalation, increases with failed resolutions
  attemptCount: number; // 尝试解决次数
}

export interface Update {
  id: string;
  issueId: string;
  userId: string;
  userName: string;
  content: string;
  timestamp: string;
  type: UpdateType;
}

export interface ActionPlan {
  id: string;
  issueId: string;
  description: string;
  dueDate: string;
  status: 'pending' | 'completed' | 'overdue';
  createdAt: string;
}

export interface ClosureVerification {
  id: string;
  issueId: string;
  aiVerified: boolean;
  verificationNote: string;
  verifiedAt: string;
  verifiedBy: string;
}

export interface UserPerformance {
  userId: string;
  userName: string;
  totalAssigned: number;
  resolved: number;
  averageResolutionTime: number; // in days
  escalatedCount: number;
  successRate: number; // percentage
}
