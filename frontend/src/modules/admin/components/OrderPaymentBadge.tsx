import {
  getPaymentModeBadgeClass,
  getPaymentModeLabel,
  type Order,
} from "../../../services/api/admin/adminOrderService";

interface OrderPaymentBadgeProps {
  order: Pick<Order, "paymentMethod" | "paymentMode" | "paymentStatus">;
}

export default function OrderPaymentBadge({ order }: OrderPaymentBadgeProps) {
  const label = getPaymentModeLabel(order);
  return (
    <div className="flex flex-col gap-0.5">
      <span
        className={`inline-flex w-fit items-center px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${getPaymentModeBadgeClass(label)}`}>
        {label}
      </span>
      {order.paymentStatus && (
        <span className="text-[11px] text-neutral-500">{order.paymentStatus}</span>
      )}
    </div>
  );
}
