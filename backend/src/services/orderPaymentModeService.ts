import mongoose from "mongoose";
import CodPayment from "../models/CodPayment";

export type OrderPaymentMode = "Online" | "COD" | "COD - Paid Online";

/**
 * Order.paymentMethod stays "COD" even when the customer pays the delivery
 * partner via Razorpay QR, so the real mode is derived from CodPayment records.
 */
const resolvePaymentMode = (
  paymentMethod: string | undefined,
  paidViaQr: boolean
): OrderPaymentMode => {
  const method = (paymentMethod || "").toUpperCase();
  if (method === "COD_QR_UPI" || ((method === "COD" || !method) && paidViaQr)) {
    return "COD - Paid Online";
  }
  if (method === "COD" || !method) return "COD";
  return "Online";
};

/**
 * Adds a `paymentMode` field to each order (plain objects or mongoose docs).
 */
export const attachPaymentMode = async <T extends { _id: any; paymentMethod?: string }>(
  orders: T[]
): Promise<Array<Record<string, any>>> => {
  const codOrderIds = orders
    .filter((o) => {
      const m = (o.paymentMethod || "").toUpperCase();
      return m === "COD" || !m;
    })
    .map((o) => new mongoose.Types.ObjectId(String(o._id)));

  const qrPaidOrderIds = new Set<string>();
  if (codOrderIds.length > 0) {
    const qrPayments = await CodPayment.find({
      order: { $in: codOrderIds },
      collectionMethod: "QR_UPI",
      status: { $in: ["Collected", "Verified"] },
    })
      .select("order")
      .lean();
    qrPayments.forEach((p: any) => qrPaidOrderIds.add(String(p.order)));
  }

  return orders.map((order: any) => {
    const plain = typeof order.toObject === "function" ? order.toObject() : order;
    return {
      ...plain,
      paymentMode: resolvePaymentMode(plain.paymentMethod, qrPaidOrderIds.has(String(plain._id))),
    };
  });
};
