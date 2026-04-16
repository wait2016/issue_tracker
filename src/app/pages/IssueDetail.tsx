import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { Issue, Update, ActionPlan, User, IssuePriority } from '../types';
import { 
  issueApi, 
  updateApi, 
  actionPlanApi, 
  aiVerificationApi, 
  escalationApi,
  userApi,
  emailApi
} from '../services/mockApi';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Textarea } from '../components/ui/textarea';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Badge } from '../components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Separator } from '../components/ui/separator';
import { 
  ArrowLeft, 
  Send, 
  Plus, 
  CheckCircle, 
  TrendingUp,
  Mail,
  Loader2,
  CalendarDays,
  Pencil,
  Trash2,
  Save,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { zhCN } from 'date-fns/locale/zh-CN';

export const IssueDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  
  const [issue, setIssue] = useState<Issue | null>(null);
  const [updates, setUpdates] = useState<Update[]>([]);
  const [actionPlans, setActionPlans] = useState<ActionPlan[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [users, setUsers] = useState<User[]>([]);

  const [isEditingIssue, setIsEditingIssue] = useState(false);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingDescription, setEditingDescription] = useState('');
  const [editingPriority, setEditingPriority] = useState<IssuePriority>('medium');
  const [editingAssigneeId, setEditingAssigneeId] = useState('');
  const [isSavingIssue, setIsSavingIssue] = useState(false);
  const [isDeletingIssue, setIsDeletingIssue] = useState(false);
  
  const [newUpdate, setNewUpdate] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  const [showActionPlanForm, setShowActionPlanForm] = useState(false);
  const [newPlanDesc, setNewPlanDesc] = useState('');
  const [newPlanDueDate, setNewPlanDueDate] = useState('');
  
  const [showClosureForm, setShowClosureForm] = useState(false);
  const [closureMeasures, setClosureMeasures] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);

  useEffect(() => {
    if (id) {
      loadIssueData();
    }
  }, [id]);


  const loadIssueData = async () => {
    if (!id) return;
    
    setIsLoading(true);
    try {
      const [issueData, updatesData, plansData] = await Promise.all([
        issueApi.getById(id),
        updateApi.getByIssue(id),
        actionPlanApi.getByIssue(id),
      ]);
      
      setIssue(issueData);
      setUpdates(updatesData);
      setActionPlans(plansData);

      if (issueData) {
        setEditingTitle(issueData.title);
        setEditingDescription(issueData.description);
        setEditingPriority(issueData.priority);
        setEditingAssigneeId(issueData.assigneeId);
      }
    } catch (error) {
      toast.error('加载数据失败');
    } finally {
      setIsLoading(false);
    }
  };

  const loadUsers = async () => {
    try {
      const data = await userApi.getAll();
      setUsers(data);
      return true;
    } catch (error) {
      toast.error('加载用户列表失败，请稍后重试');
      return false;
    }
  };

  const handleAddUpdate = async () => {
    if (!newUpdate.trim() || !id || !user) return;
    
    setIsSubmitting(true);
    try {
      await updateApi.create({
        issueId: id,
        userId: user.id,
        userName: user.name,
        content: newUpdate,
        type: 'comment',
      });
      
      // 增加尝试次数
      if (issue) {
        await issueApi.update(id, {
          attemptCount: issue.attemptCount + 1,
        });
      }
      
      setNewUpdate('');
      toast.success('更新已添加');
      loadIssueData();
    } catch (error) {
      toast.error('添加更新失败');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAddActionPlan = async () => {
    if (!newPlanDesc.trim() || !newPlanDueDate || !id) return;
    
    try {
      await actionPlanApi.create({
        issueId: id,
        description: newPlanDesc,
        dueDate: new Date(newPlanDueDate).toISOString(),
        status: 'pending',
      });
      
      setNewPlanDesc('');
      setNewPlanDueDate('');
      setShowActionPlanForm(false);
      toast.success('行动计划已添加');
      loadIssueData();
    } catch (error) {
      toast.error('添加行动计划失败');
    }
  };

  const handleEscalate = async () => {
    if (!id || !user || !issue) return;
    
    const reason = `超过${issue.attemptCount}次尝试未能解决`;
    
    try {
      await escalationApi.escalateIssue(id, user.id, reason);
      toast.success('问题已升级');
      loadIssueData();
    } catch (error) {
      toast.error('升级失败');
    }
  };

  const handleSendReminder = async () => {
    if (!id) return;

    try {
      const result = await emailApi.sendReminder(id);
      toast.success(`催促邮件已发送至 ${result.assigneeEmail}`);
      await loadIssueData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '发送催促失败');
    }
  };

  const handleClosureVerification = async () => {
    if (!closureMeasures.trim() || !id || !user) return;
    
    setIsVerifying(true);
    try {
      // AI验证
      const verification = await aiVerificationApi.verifyClosureMeasures(id, closureMeasures);
      
      // 保存验证结果
      await aiVerificationApi.saveVerification({
        issueId: id,
        aiVerified: verification.verified,
        verificationNote: verification.note,
        verifiedBy: user.id,
      });
      
      // 添加更新记录
      await updateApi.create({
        issueId: id,
        userId: user.id,
        userName: user.name,
        content: `关闭措施验证：${closureMeasures}\n\nAI验证结果：${verification.note}`,
        type: 'comment',
      });
      
      if (verification.verified) {
        // 更新问题状态为已关闭
        await issueApi.update(id, {
          status: 'closed',
          closedAt: new Date().toISOString(),
        });
        toast.success('问题已关闭');
      } else {
        // 更新为待验证状态
        await issueApi.update(id, {
          status: 'pending_verification',
        });
        toast.warning('AI验证未通过，请补充关闭措施');
      }
      
      setClosureMeasures('');
      setShowClosureForm(false);
      loadIssueData();
    } catch (error) {
      toast.error('验证失败');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleStartEditIssue = async () => {
    if (!issue) return;

    const loaded = users.length > 0 ? true : await loadUsers();
    if (!loaded) return;

    setEditingTitle(issue.title);
    setEditingDescription(issue.description);
    setEditingPriority(issue.priority);
    setEditingAssigneeId(issue.assigneeId);
    setIsEditingIssue(true);
  };

  const handleCancelEditIssue = () => {
    setIsEditingIssue(false);
    if (!issue) return;
    setEditingTitle(issue.title);
    setEditingDescription(issue.description);
    setEditingPriority(issue.priority);
    setEditingAssigneeId(issue.assigneeId);
  };

  const handleSaveIssue = async () => {
    if (!id || !issue) return;
    if (!editingTitle.trim() || !editingDescription.trim() || !editingAssigneeId) {
      toast.error('请完整填写标题、描述和责任人');
      return;
    }

    setIsSavingIssue(true);
    try {
      await issueApi.update(id, {
        title: editingTitle.trim(),
        description: editingDescription.trim(),
        priority: editingPriority,
        assigneeId: editingAssigneeId,
      });

      setIsEditingIssue(false);
      toast.success('问题已更新');
      await loadIssueData();
    } catch (error) {
      toast.error('更新问题失败');
    } finally {
      setIsSavingIssue(false);
    }
  };

  const handleDeleteIssue = async () => {
    if (!id) return;
    const confirmed = window.confirm('确认删除该问题吗？删除后将无法恢复。');
    if (!confirmed) return;

    setIsDeletingIssue(true);
    try {
      await issueApi.remove(id);
      toast.success('问题已删除');
      navigate('/');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '删除问题失败');
    } finally {
      setIsDeletingIssue(false);
    }
  };

  const canUserEdit = user && issue && (user.id === issue.assigneeId || user.id === issue.reporterId || user.role === 'admin' || user.role === 'manager');

  const canSendReminder = !!(user && issue && issue.status !== 'closed' && (
    user.role !== 'user' || user.id === issue.assigneeId || user.id === issue.reporterId
  ));

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-gray-400" />
      </div>
    );
  }

  if (!issue) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Card>
          <CardContent className="p-12 text-center">
            <p className="text-gray-500">问题不存在</p>
            <Button onClick={() => navigate('/')} className="mt-4">
              返回首页
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <Button variant="ghost" onClick={() => navigate('/')}>
            <ArrowLeft className="w-4 h-4 mr-2" />
            返回
          </Button>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Issue Header */}
        <Card className="mb-6">
          <CardHeader>
            <div className="flex items-start justify-between">
              <div>
                <CardTitle className="text-2xl mb-2">{issue.title}</CardTitle>
                <div className="flex gap-2 mb-4">
                  <Badge variant={issue.status === 'closed' ? 'default' : 'outline'}>
                    {issue.status === 'open' && '待处理'}
                    {issue.status === 'in_progress' && '处理中'}
                    {issue.status === 'pending_verification' && '待验证'}
                    {issue.status === 'closed' && '已关闭'}
                    {issue.status === 'escalated' && '已升级'}
                  </Badge>
                  <Badge>
                    {issue.priority === 'low' && '低优先级'}
                    {issue.priority === 'medium' && '中优先级'}
                    {issue.priority === 'high' && '高优先级'}
                    {issue.priority === 'critical' && '紧急'}
                  </Badge>
                  {issue.escalationLevel > 0 && (
                    <Badge variant="destructive">升级级别: {issue.escalationLevel}</Badge>
                  )}
                </div>
              </div>
              
              <div className="flex gap-2 flex-wrap justify-end">
                {canUserEdit && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={isEditingIssue ? handleCancelEditIssue : () => { void handleStartEditIssue(); }}
                      disabled={isSavingIssue || isDeletingIssue}
                    >
                      {isEditingIssue ? <X className="w-4 h-4 mr-2" /> : <Pencil className="w-4 h-4 mr-2" />}
                      {isEditingIssue ? '取消编辑' : '编辑问题'}
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={handleDeleteIssue}
                      disabled={isSavingIssue || isDeletingIssue}
                    >
                      <Trash2 className="w-4 h-4 mr-2" />
                      {isDeletingIssue ? '删除中...' : '删除问题'}
                    </Button>
                  </>
                )}

                {canSendReminder && (
                  <Button variant="outline" size="sm" onClick={handleSendReminder}>
                    <Mail className="w-4 h-4 mr-2" />
                    催促责任人
                  </Button>
                )}

                {user && issue.status !== 'closed' && (
                  <>
                    <Button variant="destructive" size="sm" onClick={handleEscalate}>
                      <TrendingUp className="w-4 h-4 mr-2" />
                      升级问题
                    </Button>
                    {canUserEdit && (
                      <Button variant="default" size="sm" onClick={() => setShowClosureForm(true)}>
                        <CheckCircle className="w-4 h-4 mr-2" />
                        关闭问题
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-gray-700 mb-4">{issue.description}</p>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <span className="text-gray-500">报告人：</span>
                <span className="font-medium ml-2">{issue.reporterName}</span>
              </div>
              <div>
                <span className="text-gray-500">责任人：</span>
                <span className="font-medium ml-2">{issue.assigneeName}</span>
              </div>
              <div>
                <span className="text-gray-500">创建时间：</span>
                <span className="ml-2">
                  {format(new Date(issue.createdAt), 'yyyy-MM-dd HH:mm', { locale: zhCN })}
                </span>
              </div>
              <div>
                <span className="text-gray-500">尝试次数：</span>
                <span className="ml-2">{issue.attemptCount}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {isEditingIssue && (
          <Card className="mb-6 border-blue-200">
            <CardHeader>
              <CardTitle className="text-lg">编辑问题</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div>
                  <Label htmlFor="edit-title">问题标题</Label>
                  <Input
                    id="edit-title"
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    placeholder="请输入问题标题"
                    className="mt-2"
                  />
                </div>

                <div>
                  <Label htmlFor="edit-desc">问题描述</Label>
                  <Textarea
                    id="edit-desc"
                    value={editingDescription}
                    onChange={(e) => setEditingDescription(e.target.value)}
                    rows={5}
                    className="mt-2"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label>优先级</Label>
                    <Select value={editingPriority} onValueChange={(v) => setEditingPriority(v as IssuePriority)}>
                      <SelectTrigger className="mt-2">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="low">低</SelectItem>
                        <SelectItem value="medium">中</SelectItem>
                        <SelectItem value="high">高</SelectItem>
                        <SelectItem value="critical">紧急</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label>责任人</Label>
                    <Select value={editingAssigneeId} onValueChange={setEditingAssigneeId}>
                      <SelectTrigger className="mt-2">
                        <SelectValue placeholder="选择责任人" />
                      </SelectTrigger>
                      <SelectContent>
                        {users.map((u) => (
                          <SelectItem key={u.id} value={u.id}>
                            {u.name} ({u.email})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="flex gap-2">
                  <Button onClick={handleSaveIssue} disabled={isSavingIssue}>
                    <Save className="w-4 h-4 mr-2" />
                    {isSavingIssue ? '保存中...' : '保存更新'}
                  </Button>
                  <Button variant="outline" onClick={handleCancelEditIssue} disabled={isSavingIssue}>
                    取消
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Closure Form */}
        {showClosureForm && (
          <Card className="mb-6 border-green-200">
            <CardHeader>
              <CardTitle className="text-lg">关闭问题 - AI验证</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div>
                  <Label htmlFor="closure">关闭措施描述</Label>
                  <Textarea
                    id="closure"
                    placeholder="请详细描述问题的解决方案、验证步骤和最终结果..."
                    value={closureMeasures}
                    onChange={(e) => setClosureMeasures(e.target.value)}
                    rows={6}
                    className="mt-2"
                  />
                  <p className="text-sm text-gray-500 mt-2">
                    提示：AI将验证您的关闭措施是否详细和完整。请包含：问题根因、解决步骤、验证结果等。
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button 
                    onClick={handleClosureVerification} 
                    disabled={isVerifying || !closureMeasures.trim()}
                  >
                    {isVerifying ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        AI验证中...
                      </>
                    ) : (
                      '提交AI验证'
                    )}
                  </Button>
                  <Button 
                    variant="outline" 
                    onClick={() => setShowClosureForm(false)}
                    disabled={isVerifying}
                  >
                    取消
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Action Plans */}
        <Card className="mb-6">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>行动计划</CardTitle>
              {canUserEdit && !showActionPlanForm && (
                <Button size="sm" onClick={() => setShowActionPlanForm(true)}>
                  <Plus className="w-4 h-4 mr-2" />
                  添加计划
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {showActionPlanForm && (
              <div className="mb-4 p-4 border rounded-lg bg-gray-50">
                <div className="space-y-3">
                  <div>
                    <Label htmlFor="plan-desc">计划描述</Label>
                    <Textarea
                      id="plan-desc"
                      value={newPlanDesc}
                      onChange={(e) => setNewPlanDesc(e.target.value)}
                      placeholder="描述具体的行动计划..."
                      rows={3}
                    />
                  </div>
                  <div>
                    <Label htmlFor="plan-due">截止日期</Label>
                    <Input
                      id="plan-due"
                      type="datetime-local"
                      value={newPlanDueDate}
                      onChange={(e) => setNewPlanDueDate(e.target.value)}
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={handleAddActionPlan}>
                      添加
                    </Button>
                    <Button 
                      size="sm" 
                      variant="outline" 
                      onClick={() => setShowActionPlanForm(false)}
                    >
                      取消
                    </Button>
                  </div>
                </div>
              </div>
            )}
            
            {actionPlans.length === 0 ? (
              <p className="text-gray-500 text-center py-4">暂无行动计划</p>
            ) : (
              <div className="space-y-3">
                {actionPlans.map((plan) => (
                  <div key={plan.id} className="p-3 border rounded-lg">
                    <p className="mb-2">{plan.description}</p>
                    <div className="flex items-center gap-4 text-sm text-gray-500">
                      <span className="flex items-center gap-1">
                        <CalendarDays className="w-4 h-4" />
                        截止: {format(new Date(plan.dueDate), 'yyyy-MM-dd HH:mm', { locale: zhCN })}
                      </span>
                      <Badge variant={plan.status === 'completed' ? 'default' : 'outline'}>
                        {plan.status === 'pending' && '待完成'}
                        {plan.status === 'completed' && '已完成'}
                        {plan.status === 'overdue' && '已逾期'}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Updates */}
        <Card>
          <CardHeader>
            <CardTitle>更新历史</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {updates.map((update, index) => (
                <div key={update.id}>
                  <div className="flex gap-3">
                    <div className="flex-shrink-0 w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-semibold text-sm">
                      {update.userName.charAt(0)}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-medium">{update.userName}</span>
                        <span className="text-sm text-gray-500">
                          {format(new Date(update.timestamp), 'yyyy-MM-dd HH:mm', { locale: zhCN })}
                        </span>
                        {update.type === 'escalation' && (
                          <Badge variant="destructive" className="text-xs">升级</Badge>
                        )}
                        {update.type === 'email_reminder' && (
                          <Badge variant="outline" className="text-xs">邮件</Badge>
                        )}
                      </div>
                      <p className="text-gray-700 whitespace-pre-wrap">{update.content}</p>
                    </div>
                  </div>
                  {index < updates.length - 1 && <Separator className="my-4" />}
                </div>
              ))}
            </div>

            {canUserEdit && issue.status !== 'closed' && (
              <>
                <Separator className="my-6" />
                <div className="space-y-3">
                  <Label htmlFor="new-update">添加更新</Label>
                  <Textarea
                    id="new-update"
                    value={newUpdate}
                    onChange={(e) => setNewUpdate(e.target.value)}
                    placeholder="描述问题的最新进展..."
                    rows={4}
                  />
                  <Button 
                    onClick={handleAddUpdate} 
                    disabled={isSubmitting || !newUpdate.trim()}
                  >
                    <Send className="w-4 h-4 mr-2" />
                    {isSubmitting ? '提交中...' : '提交更新'}
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};