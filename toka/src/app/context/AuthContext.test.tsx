import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthProvider, useAuth } from './AuthContext';
import * as authService from '../services/auth.service';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useState } from 'react';

// Mock auth service
vi.mock('../services/auth.service', () => ({
  login: vi.fn(),
  logout: vi.fn(),
  getCurrentUser: vi.fn(),
  getUserCompanies: vi.fn(),
  register: vi.fn(),
  switchContext: vi.fn(),
}));

// Mock window.location
const originalLocation = window.location;

const TestComponent = () => {
  const { user, isAuthenticated, login, logout, isLoading } = useAuth();
  const [error, setError] = useState('');

  const handleLogin = async () => {
    try {
      await login('test@example.com', 'password');
    } catch (err) {
      setError('Login Failed');
    }
  };
  
  if (isLoading) return <div>Loading...</div>;

  return (
    <div>
      <div data-testid="auth-status">{isAuthenticated ? 'Authenticated' : 'Not Authenticated'}</div>
      {user && <div data-testid="user-name">{user.fullname || `${user.firstname} ${user.lastname}`}</div>}
      {error && <div data-testid="error-message">{error}</div>}
      <button onClick={handleLogin}>Login</button>
      <button onClick={logout}>Logout</button>
    </div>
  );
};

describe('AuthContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    // Reset window.location mock
    delete (window as any).location;
    (window as any).location = { href: '' };
  });

  afterEach(() => {
    (window as any).location = originalLocation;
  });

  it('provides initial state', async () => {
    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
        expect(screen.getByTestId('auth-status')).toHaveTextContent('Not Authenticated');
    });
  });

  it('logs in successfully', async () => {
    const mockUser = { id: '1', firstname: 'Test', lastname: 'User', fullname: 'Test User', email: 'test@example.com', role: 'admin' };
    const mockResponse = { access_token: 'token', refresh_token: 'refresh' };
    
    vi.mocked(authService.login).mockResolvedValue(mockResponse);
    vi.mocked(authService.getCurrentUser).mockResolvedValue(mockUser as any);
    vi.mocked(authService.getUserCompanies).mockResolvedValue([]);

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    // Wait for loading to finish
    await waitFor(() => expect(screen.queryByText('Loading...')).not.toBeInTheDocument());

    const loginButton = screen.getByText('Login');
    await userEvent.click(loginButton);

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('Authenticated');
      expect(screen.getByTestId('user-name')).toHaveTextContent('Test User');
    });

    expect(localStorage.getItem('token')).toBe('token');
    expect(localStorage.getItem('refreshToken')).toBe('refresh');
  });

  it('handles login failure', async () => {
    vi.mocked(authService.login).mockRejectedValue(new Error('Login failed'));

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.queryByText('Loading...')).not.toBeInTheDocument());

    const loginButton = screen.getByText('Login');
    await userEvent.click(loginButton);

    await waitFor(() => {
      expect(screen.getByTestId('error-message')).toHaveTextContent('Login Failed');
      expect(screen.getByTestId('auth-status')).toHaveTextContent('Not Authenticated');
    });
  });

  it('logs out successfully', async () => {
    // Setup authenticated state via localStorage and mock
    const mockUser = { id: '1', firstname: 'Test', lastname: 'User', fullname: 'Test User', email: 'test@example.com', role: 'admin' };
    localStorage.setItem('token', 'token');
    vi.mocked(authService.getCurrentUser).mockResolvedValue(mockUser as any);
    vi.mocked(authService.getUserCompanies).mockResolvedValue([]);

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('Authenticated');
    });

    const logoutButton = screen.getByText('Logout');
    await userEvent.click(logoutButton);

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('Not Authenticated');
    });
    
    // Check if token is removed (implementation detail of logout)
    // The logout function in AuthContext calls apiLogout but also clears state.
    // However, it might not clear localStorage if apiLogout doesn't do it?
    // In AuthContext.tsx:
    // const logout = () => {
    //   apiLogout();
    //   setUser(null);
    //   setIsAuthenticated(false);
    //   window.location.href = '/login';
    // };
    // And apiLogout in auth.service.ts clears localStorage.
    
    expect(authService.logout).toHaveBeenCalled();
    expect(window.location.href).toBe('/login');
  });
});
