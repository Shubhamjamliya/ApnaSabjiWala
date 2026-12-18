import api, { setAuthToken, setUserData } from '../config';
import { clearAuthSessionWithFCM } from '../../pushNotificationService';

const handleApiError = (error: any) => {
  if (error.response && error.response.data && error.response.data.message) {
    throw new Error(error.response.data.message);
  }
  throw new Error(error.message || 'An unexpected error occurred');
};

export interface LoginResponse {
  success: boolean;
  message: string;
  data: {
    token: string;
    user: {
      id: string;
      firstName: string;
      lastName: string;
      mobile: string;
      email: string;
      role: string;
    };
  };
}

/**
 * Login admin with email and password
 */
export const login = async (email: string, password: string): Promise<LoginResponse> => {
  try {
    const response = await api.post<LoginResponse>('/auth/admin/login', { email, password });

    if (response.data.success && response.data.data.token) {
      setAuthToken(response.data.data.token, 'admin');
      setUserData(response.data.data.user, 'admin');
    }

    return response.data;
  } catch (error) {
    return handleApiError(error);
  }
};

/**
 * Logout admin
 */
export const logout = (): Promise<void> => clearAuthSessionWithFCM('admin');

export interface AdminProfileResponse {
  success: boolean;
  message?: string;
  data: {
    _id: string;
    name: string;
    email: string;
    mobile: string;
    profileImage?: string;
    role: string;
  };
}

/**
 * Get admin profile
 */
export const getAdminProfile = async (): Promise<AdminProfileResponse> => {
  try {
    const response = await api.get<AdminProfileResponse>('/auth/admin/profile');
    return response.data;
  } catch (error) {
    return handleApiError(error);
  }
};

/**
 * Update admin profile
 */
export const updateAdminProfile = async (data: {
  name?: string;
  mobile?: string;
  profileImage?: string;
  currentPassword?: string;
  newPassword?: string;
}): Promise<AdminProfileResponse> => {
  try {
    const response = await api.put<AdminProfileResponse>('/auth/admin/profile', data);
    return response.data;
  } catch (error) {
    return handleApiError(error);
  }
};
