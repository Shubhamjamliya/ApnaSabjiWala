import { useState } from "react";
import { Link } from "react-router-dom";
import { deleteOrder } from "../../../services/api/admin/adminOrderService";
import { useConfirm, type ConfirmOptions } from "./ConfirmDialog";

interface OrderRowActionsProps {
  orderId: string;
  orderNumber: string;
  onDeleted: (orderId: string) => void;
}

export const getDeleteOrderConfirmOptions = (orderNumber: string): ConfirmOptions => ({
  title: "Delete order?",
  message: (
    <>
      Order <span className="font-semibold text-neutral-900">#{orderNumber}</span> and all of its items will be
      permanently deleted.
    </>
  ),
  warning:
    "This cannot be undone. Payments, commissions, wallet credits and delivery cash already recorded for this order will NOT be reversed.",
  confirmText: "Yes, delete order",
  variant: "danger",
});

/**
 * Edit + delete buttons shared by all admin order list pages.
 */
export default function OrderRowActions({ orderId, orderNumber, onDeleted }: OrderRowActionsProps) {
  const [deleting, setDeleting] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  const handleDelete = async () => {
    if (!(await confirm(getDeleteOrderConfirmOptions(orderNumber)))) return;
    try {
      setDeleting(true);
      const response = await deleteOrder(orderId);
      if (response.success) {
        onDeleted(orderId);
      } else {
        alert(response.message || "Failed to delete order");
      }
    } catch (err: any) {
      alert(err.response?.data?.message || "Failed to delete order");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Link
        to={`/admin/orders/${orderId}?edit=1`}
        className="bg-blue-600 hover:bg-blue-700 text-white p-2 rounded transition-colors"
        aria-label="Edit order"
        title="Edit order">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
        </svg>
      </Link>
      <button
        onClick={handleDelete}
        disabled={deleting}
        className="bg-red-600 hover:bg-red-700 text-white p-2 rounded transition-colors disabled:opacity-50"
        aria-label="Delete order"
        title="Delete order">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="3 6 5 6 21 6" />
          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
          <path d="M10 11v6M14 11v6" />
          <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
        </svg>
      </button>
      {confirmDialog}
    </>
  );
}
