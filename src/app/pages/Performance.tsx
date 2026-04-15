import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { UserPerformance } from '../types';
import { performanceApi } from '../services/mockApi';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { 
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import { ArrowLeft, TrendingUp, TrendingDown, Award, Download } from 'lucide-react';
import { toast } from 'sonner';
import { exportJsonToExcel } from '../services/excelExport';

export const Performance: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [performances, setPerformances] = useState<UserPerformance[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    loadPerformance();
  }, []);

  const loadPerformance = async () => {
    setIsLoading(true);
    try {
      const data = await performanceApi.getUserPerformance();
      // 按成功率排序
      const sorted = data.sort((a, b) => b.successRate - a.successRate);
      setPerformances(sorted);
    } catch (error) {
      toast.error('加载绩效数据失败');
    } finally {
      setIsLoading(false);
    }
  };

  const getPerformanceLevel = (successRate: number) => {
    if (successRate >= 90) return { label: '优秀', color: 'text-green-600', icon: Award };
    if (successRate >= 70) return { label: '良好', color: 'text-blue-600', icon: TrendingUp };
    if (successRate >= 50) return { label: '一般', color: 'text-yellow-600', icon: TrendingUp };
    return { label: '需改进', color: 'text-red-600', icon: TrendingDown };
  };

  const getRankBadge = (index: number) => {
    if (index === 0) return '🥇';
    if (index === 1) return '🥈';
    if (index === 2) return '🥉';
    return `#${index + 1}`;
  };

  const handleExportPerformance = () => {
    if (performances.length === 0) {
      toast.warning('暂无可导出的绩效数据');
      return;
    }

    const rows = performances.map((perf, index) => ({
      排名: index + 1,
      姓名: perf.userName,
      分配总数: perf.totalAssigned,
      已解决: perf.resolved,
      解决率: `${perf.successRate}%`,
      平均解决时间_天: perf.averageResolutionTime,
      升级次数: perf.escalatedCount,
      评级: getPerformanceLevel(perf.successRate).label,
    }));

    const dateText = new Date().toISOString().slice(0, 10);

    try {
      exportJsonToExcel(rows, `人员绩效-${dateText}.xlsx`, '绩效评价');
      toast.success('绩效 Excel 导出成功');
    } catch (error) {
      toast.error('绩效 Excel 导出失败');
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">人员绩效评价</h1>
              <p className="text-sm text-gray-500 mt-1">基于问题解决情况的综合评价</p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={handleExportPerformance}>
                <Download className="w-4 h-4 mr-2" />
                导出 Excel
              </Button>
              <Button variant="outline" onClick={() => navigate('/')}>
                <ArrowLeft className="w-4 h-4 mr-2" />
                返回
              </Button>
            </div>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">总参与人数</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold text-blue-600">
                {performances.length}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">平均解决率</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold text-green-600">
                {performances.length > 0
                  ? Math.round(
                      performances.reduce((sum, p) => sum + p.successRate, 0) / performances.length
                    )
                  : 0}%
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">平均解决时间</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold text-orange-600">
                {performances.length > 0
                  ? Math.round(
                      performances.reduce((sum, p) => sum + p.averageResolutionTime, 0) /
                        performances.length * 10
                    ) / 10
                  : 0}
                <span className="text-lg ml-1">天</span>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Performance Table */}
        <Card>
          <CardHeader>
            <CardTitle>详细绩效排名</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="text-center py-12">
                <p className="text-gray-500">加载中...</p>
              </div>
            ) : performances.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-gray-500">暂无绩效数据</p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-20">排名</TableHead>
                    <TableHead>姓名</TableHead>
                    <TableHead className="text-right">分配总数</TableHead>
                    <TableHead className="text-right">已解决</TableHead>
                    <TableHead className="text-right">解决率</TableHead>
                    <TableHead className="text-right">平均解决时间</TableHead>
                    <TableHead className="text-right">升级次数</TableHead>
                    <TableHead className="text-right">评级</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {performances.map((perf, index) => {
                    const level = getPerformanceLevel(perf.successRate);
                    const Icon = level.icon;
                    const isCurrentUser = user?.id === perf.userId;
                    
                    return (
                      <TableRow 
                        key={perf.userId}
                        className={isCurrentUser ? 'bg-blue-50' : ''}
                      >
                        <TableCell className="font-medium">
                          <span className="text-lg">{getRankBadge(index)}</span>
                        </TableCell>
                        <TableCell className="font-medium">
                          {perf.userName}
                          {isCurrentUser && (
                            <span className="ml-2 text-xs text-blue-600">(我)</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">{perf.totalAssigned}</TableCell>
                        <TableCell className="text-right text-green-600 font-semibold">
                          {perf.resolved}
                        </TableCell>
                        <TableCell className="text-right">
                          <span className={`font-semibold ${
                            perf.successRate >= 70 ? 'text-green-600' : 
                            perf.successRate >= 50 ? 'text-yellow-600' : 
                            'text-red-600'
                          }`}>
                            {perf.successRate}%
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          {perf.averageResolutionTime > 0 
                            ? `${perf.averageResolutionTime} 天`
                            : '-'}
                        </TableCell>
                        <TableCell className="text-right">
                          {perf.escalatedCount > 0 && (
                            <span className="text-red-600 font-semibold">
                              {perf.escalatedCount}
                            </span>
                          )}
                          {perf.escalatedCount === 0 && (
                            <span className="text-gray-400">0</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className={`flex items-center justify-end gap-1 ${level.color}`}>
                            <Icon className="w-4 h-4" />
                            <span className="font-semibold">{level.label}</span>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {/* Performance Criteria */}
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-lg">评级标准</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
              <div>
                <h4 className="font-semibold mb-2">解决率评级：</h4>
                <ul className="space-y-1 text-gray-600">
                  <li>• 优秀：≥ 90%</li>
                  <li>• 良好：70% - 89%</li>
                  <li>• 一般：50% - 69%</li>
                  <li>• 需改进：&lt; 50%</li>
                </ul>
              </div>
              <div>
                <h4 className="font-semibold mb-2">绩效指标说明：</h4>
                <ul className="space-y-1 text-gray-600">
                  <li>• <strong>分配总数</strong>：分配给该人员的问题总数</li>
                  <li>• <strong>已解决</strong>：成功关闭的问题数量</li>
                  <li>• <strong>解决率</strong>：已解决 / 分配总数 × 100%</li>
                  <li>• <strong>升级次数</strong>：问题被升级的次数（越少越好）</li>
                </ul>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};