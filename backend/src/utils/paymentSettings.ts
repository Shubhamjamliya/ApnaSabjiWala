import AppSettings from "../models/AppSettings";

export const ONLINE_PAYMENT_DISABLED_MESSAGE =
  "Online payment is currently unavailable. Please choose Cash on Delivery.";

/** Razorpay stays on unless an admin has explicitly switched it off. */
export const isRazorpayEnabled = (settings: any): boolean =>
  settings?.paymentGateways?.razorpay?.enabled !== false;

export const isOnlinePaymentEnabled = async (): Promise<boolean> =>
  isRazorpayEnabled(await AppSettings.getSettings());
