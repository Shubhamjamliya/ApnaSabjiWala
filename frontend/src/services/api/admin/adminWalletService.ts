import api from "../config";
import { ApiResponse } from "./types";

// TYPES

export interface WalletStats {
  totalGMV: number;
  currentAccountBalance: number;
  totalAdminEarnings: number;
  sellerPendingPayouts: number;
  deliveryPendingPayouts: number;
  pendingWithdrawalsCount?: number;
}

export interface WalletTransaction {
  _id: string; // Mongoose ID
  type: string; // Credit/Debit
  userType: string;
  amount: number;
  description: string;
  status: string;
  userName?: string;
  userId?: string;
  createdAt: string;
  relatedOrder?: { orderNumber: string };
  reference?: string;
}

export interface WithdrawalRequest {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  amount: number;
  requestDate: string;
  status: "Pending" | "Approved" | "Rejected";
  paymentMethod: string;
  accountDetails: string;
  remark?: string;
  transactionReference?: string;
}

export interface AdminEarning {
  id: string;
  source: string;
  amount: number;
  date: string;
  status: string;
  description: string;
}

export interface SellerTransaction {
  id: string;
  amount: number;
  transactionType: string;
  date: string;
  type: string;
  status: string;
  description: string;
}

// API METHODS

/**
 * Get Financial Dashboard Stats
 */
export const getFinancialDashboard = async (): Promise<ApiResponse<WalletStats>> => {
  const response = await api.get<ApiResponse<WalletStats>>("/admin/financial/dashboard");
  return response.data;
};

/**
 * Get Admin Earnings (Commissions)
 */
export const getAdminEarnings = async (
  params?: { page?: number; limit?: number; status?: string; startDate?: string; endDate?: string }
): Promise<ApiResponse<AdminEarning[]>> => {
  const response = await api.get<ApiResponse<AdminEarning[]>>(
    "/admin/wallet/earnings",
    { params }
  );
  return response.data;
};

/**
 * Get Wallet Transactions (Platform Level)
 */
export const getWalletTransactions = async (
  params?: { page?: number; limit?: number; type?: string; status?: string; userType?: string; userId?: string }
): Promise<ApiResponse<WalletTransaction[]>> => {
  const response = await api.get<ApiResponse<WalletTransaction[]>>(
    "/admin/wallet/transactions",
    { params }
  );
  return response.data;
};

/**
 * Get Withdrawal Requests
 */
export const getWithdrawalRequests = async (
  params?: { page?: number; limit?: number; status?: string }
): Promise<ApiResponse<{ requests: WithdrawalRequest[]; pagination: any }>> => {
  const response = await api.get<ApiResponse<{ requests: WithdrawalRequest[]; pagination: any }>>(
    "/admin/wallet/withdrawals",
    { params }
  );
  return response.data;
};

/**
 * Process Withdrawal (Approve/Reject/Complete)
 */
export const processWithdrawal = async (
  data: { requestId: string; action: "Approve" | "Reject" | "Complete"; remark?: string; transactionReference?: string }
): Promise<ApiResponse<any>> => {
  const response = await api.post<ApiResponse<any>>(
    "/admin/wallet/withdrawal/process",
    data
  );
  return response.data;
};

// Legacy / Other Helpers
export const getSellerTransactions = async (
  sellerId: string,
  params?: { page?: number; limit?: number }
): Promise<ApiResponse<any[]>> => {
  const response = await api.get<ApiResponse<any[]>>(
    `/admin/wallet/seller/${sellerId}`,
    { params }
  );
  return response.data;
};

/**
 * Add Fund Transfer to Delivery Boy
 */
export const addDeliveryFundTransfer = async (
  data: { deliveryBoyId: string; amount: number; type: 'Credit' | 'Debit'; description?: string }
): Promise<ApiResponse<any>> => {
  const response = await api.post<ApiResponse<any>>(
    "/admin/wallet/delivery-fund-transfer",
    data
  );
  return response.data;
};

/**
 * Edit a wallet transaction (user balance is adjusted by the difference)
 */
export const updateWalletTransaction = async (
  id: string,
  data: { amount?: number; type?: string; status?: string; description?: string }
): Promise<ApiResponse<{ _id: string; balanceAdjustment: number }>> => {
  const response = await api.put(`/admin/wallet/transactions/${id}`, data);
  return response.data;
};

/**
 * Delete a wallet transaction (its effect on the user balance is reversed)
 */
export const deleteWalletTransaction = async (
  id: string
): Promise<ApiResponse<{ balanceAdjustment: number }>> => {
  const response = await api.delete(`/admin/wallet/transactions/${id}`);
  return response.data;
};

/**
 * Edit an admin earning (commission record)
 */
export const updateAdminEarning = async (
  id: string,
  data: { amount?: number; status?: string }
): Promise<ApiResponse<{ id: string; amount: number; status: string }>> => {
  const response = await api.put(`/admin/wallet/earnings/${id}`, data);
  return response.data;
};

/**
 * Delete an admin earning (commission record)
 */
export const deleteAdminEarning = async (id: string): Promise<ApiResponse<void>> => {
  const response = await api.delete(`/admin/wallet/earnings/${id}`);
  return response.data;
};
