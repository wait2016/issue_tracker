import {
  User,
  Issue,
  Update,
  ActionPlan,
  ClosureVerification,
  UserPerformance,
} from '../types';

const API_BASE =
  typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname}:6002/api`
    : '/api';

const TOKEN_KEY = 'token';

const getToken = () => {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(TOKEN_KEY) || '';
};

const setToken = (token: string) => {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(TOKEN_KEY, token);
};

const clearToken = () => {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(TOKEN_KEY);
};

const buildUrl = (path: string) => `${API_BASE}${path}`;

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const token = getToken();
  const headers = new Headers(init?.headers || {});

  if (!headers.has('Content-Type') && init?.body) {
    headers.set('Content-Type', 'application/json');
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(buildUrl(path), {
    ...init,
    headers,
  });

  if (response.status === 401) {
    clearToken();
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem('userId');
    }
  }

  if (!response.ok) {
    let message = '请求失败';
    try {
      const data = await response.json();
      message = data?.error || data?.message || message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return response.json() as Promise<T>;
};

export const authApi = {
  login: async (account: string, password: string): Promise<User | null> => {
    try {
      const data = await request<{ token: string; user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ account, password }),
      });

      setToken(data.token);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('userId', data.user.id);
      }
      return data.user;
    } catch {
      return null;
    }
  },

  register: async (payload: {
    name: string;
    password: string;
    department: string;
    position: string;
  }): Promise<{ success: boolean; message: string; user?: User }> => {
    return request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getCurrentUser: async (_userId: string): Promise<User | null> => {
    try {
      return await request<User>('/auth/me');
    } catch {
      return null;
    }
  },

  logout: () => {
    clearToken();
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem('userId');
    }
  },
};

export const issueApi = {
  getAll: async (): Promise<Issue[]> => {
    return request<Issue[]>('/issues');
  },

  getByAssignee: async (assigneeId: string): Promise<Issue[]> => {
    const q = new URLSearchParams({ assigneeId });
    return request<Issue[]>(`/issues?${q.toString()}`);
  },

  getById: async (id: string): Promise<Issue | null> => {
    return request<Issue | null>(`/issues/${id}`);
  },

  create: async (issue: Omit<Issue, 'id' | 'createdAt' | 'updatedAt'>): Promise<Issue> => {
    return request<Issue>('/issues', {
      method: 'POST',
      body: JSON.stringify(issue),
    });
  },

  update: async (id: string, updates: Partial<Issue>): Promise<Issue | null> => {
    return request<Issue | null>(`/issues/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    });
  },

  importByExcelRows: async (
    rows: Array<Record<string, unknown>>,
    currentUserId?: string
  ): Promise<{ created: number; updated: number; skipped: number }> => {
    return request('/issues/import', {
      method: 'POST',
      body: JSON.stringify({ rows, currentUserId }),
    });
  },
};

export const updateApi = {
  getByIssue: async (issueId: string): Promise<Update[]> => {
    return request<Update[]>(`/issues/${issueId}/updates`);
  },

  create: async (update: Omit<Update, 'id' | 'timestamp'>): Promise<Update> => {
    return request<Update>(`/issues/${update.issueId}/updates`, {
      method: 'POST',
      body: JSON.stringify(update),
    });
  },
};

export const actionPlanApi = {
  getByIssue: async (issueId: string): Promise<ActionPlan[]> => {
    return request<ActionPlan[]>(`/issues/${issueId}/action-plans`);
  },

  create: async (plan: Omit<ActionPlan, 'id' | 'createdAt'>): Promise<ActionPlan> => {
    return request<ActionPlan>(`/issues/${plan.issueId}/action-plans`, {
      method: 'POST',
      body: JSON.stringify(plan),
    });
  },

  update: async (id: string, updates: Partial<ActionPlan>): Promise<ActionPlan | null> => {
    return request<ActionPlan | null>(`/action-plans/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    });
  },
};

export const aiVerificationApi = {
  verifyClosureMeasures: async (
    issueId: string,
    closureMeasures: string
  ): Promise<{ verified: boolean; note: string }> => {
    return request(`/issues/${issueId}/verify-closure`, {
      method: 'POST',
      body: JSON.stringify({ closureMeasures }),
    });
  },

  saveVerification: async (
    verification: Omit<ClosureVerification, 'id' | 'verifiedAt'>
  ): Promise<ClosureVerification> => {
    return request(`/issues/${verification.issueId}/closure-verifications`, {
      method: 'POST',
      body: JSON.stringify(verification),
    });
  },
};

export const emailApi = {
  sendReminder: async (issueId: string, assigneeEmail: string): Promise<boolean> => {
    const result = await request<{ success: boolean }>(`/issues/${issueId}/send-reminder`, {
      method: 'POST',
      body: JSON.stringify({ assigneeEmail }),
    });

    return !!result.success;
  },
};

export const escalationApi = {
  escalateIssue: async (issueId: string, userId: string, reason: string): Promise<Issue | null> => {
    return request<Issue | null>(`/issues/${issueId}/escalate`, {
      method: 'POST',
      body: JSON.stringify({ userId, reason }),
    });
  },
};

export const performanceApi = {
  getUserPerformance: async (userId?: string): Promise<UserPerformance[]> => {
    const qs = userId ? `?${new URLSearchParams({ userId }).toString()}` : '';
    return request<UserPerformance[]>(`/performance${qs}`);
  },
};

export const userApi = {
  getAll: async (): Promise<User[]> => {
    return request<User[]>('/users');
  },
};
