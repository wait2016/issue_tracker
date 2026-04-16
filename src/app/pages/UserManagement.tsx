import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { User, UserRole } from '../types';
import { userApi } from '../services/mockApi';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { ArrowLeft, Pencil } from 'lucide-react';
import { toast } from 'sonner';

interface EditFormState {
  name: string;
  email: string;
  department: string;
  position: string;
  role: UserRole;
  password: string;
}

export const UserManagement: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [users, setUsers] = useState<User[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [form, setForm] = useState<EditFormState>({
    name: '',
    email: '',
    department: '',
    position: '',
    role: 'user',
    password: '',
  });

  const roleLabel = useMemo<Record<UserRole, string>>(() => ({
    admin: '管理员',
    manager: '经理',
    user: '普通用户',
  }), []);

  useEffect(() => {
    if (user?.role === 'admin') {
      loadUsers();
    }
  }, [user]);

  const loadUsers = async () => {
    setIsLoading(true);
    try {
      const list = await userApi.getAll();
      setUsers(list);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '加载用户失败');
    } finally {
      setIsLoading(false);
    }
  };

  const openEditDialog = (target: User) => {
    setEditingUser(target);
    setForm({
      name: target.name,
      email: target.email,
      department: target.department,
      position: target.position,
      role: target.role,
      password: '',
    });
  };

  const closeEditDialog = () => {
    if (isSaving) return;
    setEditingUser(null);
    setForm({
      name: '',
      email: '',
      department: '',
      position: '',
      role: 'user',
      password: '',
    });
  };

  const handleSave = async () => {
    if (!editingUser) return;

    const name = form.name.trim();
    const email = form.email.trim();
    const department = form.department.trim();
    const position = form.position.trim();

    if (!name || !email || !department || !position) {
      toast.error('用户名、邮箱、部门、职位不能为空');
      return;
    }

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(email)) {
      toast.error('邮箱格式不正确');
      return;
    }

    if (form.password && form.password.length < 6) {
      toast.error('密码长度至少6位');
      return;
    }

    setIsSaving(true);
    try {
      await userApi.update(editingUser.id, {
        name,
        email,
        department,
        position,
        role: form.role,
        password: form.password || undefined,
      });
      toast.success('用户信息已更新');
      closeEditDialog();
      await loadUsers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '更新失败');
    } finally {
      setIsSaving(false);
    }
  };

  if (user && user.role !== 'admin') {
    return (
      <div className="min-h-screen bg-gray-50">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <Card>
            <CardHeader>
              <CardTitle>无权限访问</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-gray-600">仅管理员可以编辑用户信息。</p>
              <Button variant="outline" onClick={() => navigate('/')}>
                <ArrowLeft className="w-4 h-4 mr-2" />
                返回首页
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">用户管理</h1>
            <p className="text-sm text-gray-500 mt-1">管理员可编辑用户名、密码、邮箱、部门、职位与角色</p>
          </div>
          <Button variant="outline" onClick={() => navigate('/')}>
            <ArrowLeft className="w-4 h-4 mr-2" />
            返回首页
          </Button>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <Card>
          <CardHeader>
            <CardTitle>用户列表</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <p className="text-gray-500">加载中...</p>
            ) : (
              <div className="overflow-auto border rounded-md">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-3 py-2 text-left">用户名</th>
                      <th className="px-3 py-2 text-left">邮箱</th>
                      <th className="px-3 py-2 text-left">部门</th>
                      <th className="px-3 py-2 text-left">职位</th>
                      <th className="px-3 py-2 text-left">角色</th>
                      <th className="px-3 py-2 text-left">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((item) => (
                      <tr key={item.id} className="border-t">
                        <td className="px-3 py-2">{item.name}</td>
                        <td className="px-3 py-2">{item.email}</td>
                        <td className="px-3 py-2">{item.department}</td>
                        <td className="px-3 py-2">{item.position}</td>
                        <td className="px-3 py-2">{roleLabel[item.role]}</td>
                        <td className="px-3 py-2">
                          <Button size="sm" variant="outline" onClick={() => openEditDialog(item)}>
                            <Pencil className="w-4 h-4 mr-2" />
                            编辑
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={!!editingUser} onOpenChange={(open) => !open && closeEditDialog()}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>编辑用户</DialogTitle>
            <DialogDescription>可修改用户名、邮箱、部门、职位、角色；密码留空表示不修改。</DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>用户名</Label>
              <Input value={form.name} onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>邮箱</Label>
              <Input type="email" value={form.email} onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>部门</Label>
              <Input value={form.department} onChange={(e) => setForm((prev) => ({ ...prev, department: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>职位</Label>
              <Input value={form.position} onChange={(e) => setForm((prev) => ({ ...prev, position: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>角色</Label>
              <Select value={form.role} onValueChange={(value) => setForm((prev) => ({ ...prev, role: value as UserRole }))}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">管理员</SelectItem>
                  <SelectItem value="manager">经理</SelectItem>
                  <SelectItem value="user">普通用户</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>新密码（可选）</Label>
              <Input
                type="password"
                placeholder="留空则不修改"
                value={form.password}
                onChange={(e) => setForm((prev) => ({ ...prev, password: e.target.value }))}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={closeEditDialog} disabled={isSaving}>取消</Button>
            <Button onClick={handleSave} disabled={isSaving}>{isSaving ? '保存中...' : '保存'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};