import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { Issue, IssueStatus } from '../types';
import { issueApi, emailApi } from '../services/mockApi';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { 
  Plus, 
  AlertTriangle, 
  Clock, 
  CheckCircle, 
  XCircle,
  Mail,
  TrendingUp,
  LogOut,
  Download,
  Upload,
  Users
} from 'lucide-react';
import { toast } from 'sonner';
import { formatDistanceToNow } from 'date-fns';
import { zhCN } from 'date-fns/locale/zh-CN';
import { exportJsonToExcel, readExcelToJson } from '../services/excelExport';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';

export const Dashboard: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [issues, setIssues] = useState<Issue[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'my'>('all');
  const importInputRef = useRef<HTMLInputElement>(null);
  const [isPreviewingImport, setIsPreviewingImport] = useState(false);
  const [isConfirmingImport, setIsConfirmingImport] = useState(false);
  const [showImportPreview, setShowImportPreview] = useState(false);
  const [pendingImportRows, setPendingImportRows] = useState<Record<string, unknown>[]>([]);
  const [importPreview, setImportPreview] = useState<Awaited<ReturnType<typeof issueApi.previewImportByExcelRows>> | null>(null);

  useEffect(() => {
    loadIssues();
  }, [filter, user]);

  const loadIssues = async () => {
    setIsLoading(true);
    try {
      const data = filter === 'my' && user
        ? await issueApi.getByAssignee(user.id)
        : await issueApi.getAll();
      setIssues(data);
    } catch (error) {
      toast.error('加载问题失败');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendReminder = async (issue: Issue) => {
    try {
      const result = await emailApi.sendReminder(issue.id);
      toast.success(`催促邮件已发送至 ${result.assigneeEmail}`);
      loadIssues();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '发送邮件失败');
    }
  };

  const getStatusLabel = (status: IssueStatus) => {
    const labels: Record<IssueStatus, string> = {
      open: '待处理',
      in_progress: '处理中',
      pending_verification: '待验证',
      closed: '已关闭',
      escalated: '已升级',
    };

    return labels[status];
  };

  const getPriorityLabel = (priority: string) => {
    const labels: Record<string, string> = {
      low: '低',
      medium: '中',
      high: '高',
      critical: '紧急',
    };

    return labels[priority] || priority;
  };

  const handleExportIssues = () => {
    if (issues.length === 0) {
      toast.warning('暂无可导出的数据');
      return;
    }

    const rows = issues.map((issue) => ({
      问题ID: issue.id,
      标题: issue.title,
      描述: issue.description,
      状态: getStatusLabel(issue.status),
      优先级: getPriorityLabel(issue.priority),
      报告人: issue.reporterName,
      责任人: issue.assigneeName,
      尝试次数: issue.attemptCount,
      升级级别: issue.escalationLevel,
      创建时间: new Date(issue.createdAt).toLocaleString('zh-CN'),
      更新时间: new Date(issue.updatedAt).toLocaleString('zh-CN'),
    }));

    const dateText = new Date().toISOString().slice(0, 10);
    const scope = filter === 'my' ? '我的问题' : '所有问题';

    try {
      exportJsonToExcel(rows, `问题列表-${scope}-${dateText}.xlsx`, '问题列表');
      toast.success('Excel 导出成功');
    } catch (error) {
      toast.error('Excel 导出失败');
    }
  };

  const handleOpenImportDialog = () => {
    importInputRef.current?.click();
  };

  const handleImportIssues = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    event.target.value = '';
    setIsPreviewingImport(true);

    try {
      const rows = await readExcelToJson<Record<string, unknown>>(file);

      if (rows.length === 0) {
        toast.warning('Excel 中没有可导入的数据');
        return;
      }

      const rowsWithIndex = rows.map((row, index) => ({
        ...row,
        __rowNum: index + 2,
      }));

      const preview = await issueApi.previewImportByExcelRows(rowsWithIndex, user?.id);
      setPendingImportRows(rowsWithIndex);
      setImportPreview(preview);
      setShowImportPreview(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '导入预检失败，请确认模板是否正确');
    } finally {
      setIsPreviewingImport(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview || pendingImportRows.length === 0) return;

    setIsConfirmingImport(true);
    try {
      const result = await issueApi.importByExcelRows(pendingImportRows, user?.id);
      toast.success(`导入完成：新增 ${result.created} 条，更新 ${result.updated} 条，跳过 ${result.skipped} 条`);
      setShowImportPreview(false);
      setImportPreview(null);
      setPendingImportRows([]);
      await loadIssues();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '导入失败');
    } finally {
      setIsConfirmingImport(false);
    }
  };

  const getStatusBadge = (status: IssueStatus) => {
    const variants: Record<IssueStatus, { variant: any; icon: React.ReactNode; label: string }> = {
      open: { variant: 'outline', icon: <Clock className="w-3 h-3" />, label: '待处理' },
      in_progress: { variant: 'default', icon: <Clock className="w-3 h-3" />, label: '处理中' },
      pending_verification: { variant: 'secondary', icon: <AlertTriangle className="w-3 h-3" />, label: '待验证' },
      closed: { variant: 'default', icon: <CheckCircle className="w-3 h-3" />, label: '已关闭' },
      escalated: { variant: 'destructive', icon: <TrendingUp className="w-3 h-3" />, label: '已升级' },
    };

    const config = variants[status];
    return (
      <Badge variant={config.variant} className="flex items-center gap-1">
        {config.icon}
        {config.label}
      </Badge>
    );
  };

  const getPriorityColor = (priority: string) => {
    const colors: Record<string, string> = {
      low: 'bg-gray-100 text-gray-800',
      medium: 'bg-blue-100 text-blue-800',
      high: 'bg-orange-100 text-orange-800',
      critical: 'bg-red-100 text-red-800',
    };
    return colors[priority] || colors.medium;
  };

  const canSendReminder = (issue: Issue) => {
    if (!user || issue.status === 'closed') return false;
    if (user.role !== 'user') return true;
    return user.id === issue.assigneeId || user.id === issue.reporterId;
  };

  const stats = {
    total: issues.length,
    open: issues.filter(i => i.status === 'open' || i.status === 'in_progress').length,
    escalated: issues.filter(i => i.status === 'escalated').length,
    closed: issues.filter(i => i.status === 'closed').length,
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">问题跟踪系统</h1>
              <p className="text-sm text-gray-500 mt-1">欢迎，{user?.name}</p>
            </div>
            <div className="flex items-center gap-3">
              {user?.role === 'admin' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate('/users')}
                >
                  <Users className="w-4 h-4 mr-2" />
                  用户管理
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate('/performance')}
              >
                <TrendingUp className="w-4 h-4 mr-2" />
                绩效评价
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={logout}
              >
                <LogOut className="w-4 h-4 mr-2" />
                退出登录
              </Button>
            </div>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Stats */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
          <Card>
            <CardContent className="pt-6">
              <div className="text-2xl font-bold">{stats.total}</div>
              <p className="text-sm text-gray-500">总问题数</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-2xl font-bold text-blue-600">{stats.open}</div>
              <p className="text-sm text-gray-500">进行中</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-2xl font-bold text-red-600">{stats.escalated}</div>
              <p className="text-sm text-gray-500">已升级</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-2xl font-bold text-green-600">{stats.closed}</div>
              <p className="text-sm text-gray-500">已关闭</p>
            </CardContent>
          </Card>
        </div>

        {/* Actions */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex gap-2">
            <Button
              variant={filter === 'all' ? 'default' : 'outline'}
              onClick={() => setFilter('all')}
            >
              所有问题
            </Button>
            <Button
              variant={filter === 'my' ? 'default' : 'outline'}
              onClick={() => setFilter('my')}
            >
              我的问题
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={handleOpenImportDialog} disabled={isPreviewingImport || isConfirmingImport}>
              <Upload className="w-4 h-4 mr-2" />
              {isPreviewingImport ? '读取中...' : '导入 Excel'}
            </Button>
            <Button variant="outline" onClick={handleExportIssues}>
              <Download className="w-4 h-4 mr-2" />
              导出 Excel
            </Button>
            <Button onClick={() => navigate('/issues/new')}>
              <Plus className="w-4 h-4 mr-2" />
              新建问题
            </Button>
            <input
              ref={importInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={handleImportIssues}
            />
          </div>
        </div>

        {/* Issues List */}
        {isLoading ? (
          <div className="text-center py-12">
            <p className="text-gray-500">加载中...</p>
          </div>
        ) : issues.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <XCircle className="w-12 h-12 mx-auto text-gray-400 mb-4" />
              <p className="text-gray-500">暂无问题</p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {issues.map((issue) => (
              <Card 
                key={issue.id} 
                className="hover:shadow-md transition-shadow cursor-pointer"
                onClick={() => navigate(`/issues/${issue.id}`)}
              >
                <CardContent className="p-6">
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        <h3 className="font-semibold text-lg">{issue.title}</h3>
                        {getStatusBadge(issue.status)}
                        <Badge className={getPriorityColor(issue.priority)}>
                          {issue.priority === 'low' && '低'}
                          {issue.priority === 'medium' && '中'}
                          {issue.priority === 'high' && '高'}
                          {issue.priority === 'critical' && '紧急'}
                        </Badge>
                        {issue.escalationLevel > 0 && (
                          <Badge variant="destructive">
                            升级 ×{issue.escalationLevel}
                          </Badge>
                        )}
                      </div>
                      
                      <p className="text-gray-600 mb-3">{issue.description}</p>
                      
                      <div className="flex items-center gap-4 text-sm text-gray-500">
                        <span>报告人: {issue.reporterName}</span>
                        <span>责任人: {issue.assigneeName}</span>
                        <span>
                          更新于 {formatDistanceToNow(new Date(issue.updatedAt), { 
                            addSuffix: true, 
                            locale: zhCN 
                          })}
                        </span>
                        <span>尝试次数: {issue.attemptCount}</span>
                      </div>
                    </div>
                    
                    {canSendReminder(issue) && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSendReminder(issue);
                        }}
                      >
                        <Mail className="w-4 h-4 mr-2" />
                        催促
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Dialog
        open={showImportPreview}
        onOpenChange={(open) => {
          if (!isConfirmingImport) {
            setShowImportPreview(open);
            if (!open) {
              setImportPreview(null);
              setPendingImportRows([]);
            }
          }
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Excel 导入预检清单</DialogTitle>
            <DialogDescription>
              请先确认本次导入的新增、更新、错误和重复提示，确认后再写入数据库。
            </DialogDescription>
          </DialogHeader>

          {importPreview && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
                <div className="rounded border p-2">总行数：{importPreview.summary.total}</div>
                <div className="rounded border p-2 text-green-700">新增：{importPreview.summary.toCreate}</div>
                <div className="rounded border p-2 text-blue-700">更新：{importPreview.summary.toUpdate}</div>
                <div className="rounded border p-2 text-red-700">错误：{importPreview.summary.errors}</div>
              </div>
              <div className="text-sm text-gray-600">
                重复提示：{importPreview.summary.duplicates}，跳过：{importPreview.summary.toSkip}，可导入：{importPreview.summary.valid}
              </div>

              <div className="max-h-72 overflow-auto border rounded-md">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 sticky top-0">
                    <tr>
                      <th className="text-left px-3 py-2">行号</th>
                      <th className="text-left px-3 py-2">问题ID</th>
                      <th className="text-left px-3 py-2">标题</th>
                      <th className="text-left px-3 py-2">结果</th>
                      <th className="text-left px-3 py-2">提示</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importPreview.checklist.map((item, idx) => (
                      <tr key={`${item.rowNumber}-${item.issueId}-${idx}`} className="border-t align-top">
                        <td className="px-3 py-2">{item.rowNumber}</td>
                        <td className="px-3 py-2">{item.issueId || '-'}</td>
                        <td className="px-3 py-2">{item.title}</td>
                        <td className="px-3 py-2">
                          {item.action === 'create' && <Badge className="bg-green-100 text-green-800">新增</Badge>}
                          {item.action === 'update' && <Badge className="bg-blue-100 text-blue-800">更新</Badge>}
                          {item.action === 'error' && <Badge variant="destructive">错误</Badge>}
                        </td>
                        <td className="px-3 py-2">{item.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setShowImportPreview(false);
                setImportPreview(null);
                setPendingImportRows([]);
              }}
              disabled={isConfirmingImport}
            >
              取消
            </Button>
            <Button
              onClick={handleConfirmImport}
              disabled={isConfirmingImport || !importPreview || importPreview.summary.valid === 0}
            >
              {isConfirmingImport ? '导入中...' : '确认导入并写入数据库'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};