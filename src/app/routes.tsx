import React from 'react';
import { createBrowserRouter, Navigate } from 'react-router';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { Dashboard } from './pages/Dashboard';
import { IssueDetail } from './pages/IssueDetail';
import { NewIssue } from './pages/NewIssue';
import { Performance } from './pages/Performance';
import { UserManagement } from './pages/UserManagement';
import { ProtectedRoute } from './components/ProtectedRoute';

export const router = createBrowserRouter([
  {
    path: '/login',
    element: <Login />,
  },
  {
    path: '/register',
    element: <Register />,
  },
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <Dashboard />
      </ProtectedRoute>
    ),
  },
  {
    path: '/issues/new',
    element: (
      <ProtectedRoute>
        <NewIssue />
      </ProtectedRoute>
    ),
  },
  {
    path: '/issues/:id',
    element: (
      <ProtectedRoute>
        <IssueDetail />
      </ProtectedRoute>
    ),
  },
  {
    path: '/performance',
    element: (
      <ProtectedRoute>
        <Performance />
      </ProtectedRoute>
    ),
  },
  {
    path: '/users',
    element: (
      <ProtectedRoute>
        <UserManagement />
      </ProtectedRoute>
    ),
  },
  {
    path: '*',
    element: <Navigate to="/" replace />,
  },
]);