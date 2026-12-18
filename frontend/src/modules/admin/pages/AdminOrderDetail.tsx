import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useState, useEffect } from 'react';
import {
  getOrderById,
  updateOrderStatus,
  updateOrder,
  deleteOrder,
  getPaymentModeLabel,
  Order,
  OrderItem,
  UpdateOrderData,
} from '../../../services/api/admin/adminOrderService';
import AssignDeliveryBoyModal from '../components/AssignDeliveryBoyModal';
import { useConfirm } from '../components/ConfirmDialog';
import { getDeleteOrderConfirmOptions } from '../components/OrderRowActions';
import OrderPaymentBadge from '../components/OrderPaymentBadge';

interface EditForm {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  landmark: string;
  paymentMethod: 'COD' | 'Online';
  paymentStatus: Order['paymentStatus'];
  shipping: string;
  platformFee: string;
  discount: string;
  tax: string;
  adminNotes: string;
  items: Array<{ _id: string; name: string; quantity: string; unitPrice: string }>;
}

const buildEditForm = (order: Order): EditForm => ({
  customerName: order.customerName || '',
  customerEmail: order.customerEmail || '',
  customerPhone: order.customerPhone || '',
  address: order.deliveryAddress?.address || '',
  city: order.deliveryAddress?.city || '',
  state: order.deliveryAddress?.state || '',
  pincode: order.deliveryAddress?.pincode || '',
  landmark: order.deliveryAddress?.landmark || '',
  paymentMethod: (order.paymentMethod || '').toUpperCase().startsWith('COD') ? 'COD' : 'Online',
  paymentStatus: order.paymentStatus,
  shipping: String(order.shipping ?? 0),
  platformFee: String(order.platformFee ?? 0),
  discount: String(order.discount ?? 0),
  tax: String(order.tax ?? 0),
  adminNotes: order.adminNotes || '',
  items: (Array.isArray(order.items) ? (order.items as Array<string | OrderItem>) : [])
    .filter((item): item is OrderItem => typeof item === 'object')
    .map((item) => ({
      _id: item._id,
      name: item.productName || (typeof item.product === 'object' ? item.product.productName : '') || 'Item',
      quantity: String(item.quantity ?? 0),
      unitPrice: String(item.unitPrice ?? 0),
    })),
});

export default function AdminOrderDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>('');
  const [updating, setUpdating] = useState(false);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  // Open edit mode when navigated with ?edit=1 from the order lists
  useEffect(() => {
    if (order && searchParams.get('edit') === '1' && !editForm) {
      setEditForm(buildEditForm(order));
    }
  }, [order, searchParams, editForm]);

  const closeEdit = () => {
    setEditForm(null);
    if (searchParams.get('edit')) {
      searchParams.delete('edit');
      setSearchParams(searchParams, { replace: true });
    }
  };

  const handleSaveEdit = async () => {
    if (!order || !editForm) return;
    const toNumber = (value: string) => Number(value === '' ? 0 : value);
    const payload: UpdateOrderData = {
      customerName: editForm.customerName,
      customerEmail: editForm.customerEmail,
      customerPhone: editForm.customerPhone,
      deliveryAddress: {
        address: editForm.address,
        city: editForm.city,
        state: editForm.state,
        pincode: editForm.pincode,
        landmark: editForm.landmark,
      },
      paymentMethod: editForm.paymentMethod,
      paymentStatus: editForm.paymentStatus,
      shipping: toNumber(editForm.shipping),
      platformFee: toNumber(editForm.platformFee),
      discount: toNumber(editForm.discount),
      tax: toNumber(editForm.tax),
      adminNotes: editForm.adminNotes,
      items: editForm.items.map((item) => ({
        _id: item._id,
        quantity: toNumber(item.quantity),
        unitPrice: toNumber(item.unitPrice),
      })),
    };

    const newTotal = Math.max(
      0,
      (payload.items || []).reduce((sum, item) => sum + (item.unitPrice || 0) * item.quantity, 0) +
        (payload.shipping || 0) +
        (payload.platformFee || 0) +
        (payload.tax || 0) +
        (order.tipAmount || 0) -
        (payload.discount || 0)
    );
    const removedItems = (payload.items || []).filter((item) => item.quantity === 0).length;
    const confirmed = await confirm({
      title: 'Save order changes?',
      message: (
        <>
          Order <span className="font-semibold text-neutral-900">#{order.orderNumber}</span> will be updated.
          <div className="mt-2">
            Total: <span className="font-medium">₹{(order.total || 0).toFixed(2)}</span> →{' '}
            <span className="font-semibold text-neutral-900">₹{newTotal.toFixed(2)}</span>
          </div>
        </>
      ),
      warning: (
        <>
          {removedItems > 0 && <div>{removedItems} item(s) will be permanently removed from this order.</div>}
          <div>Changing prices or payment details does not adjust stock, refunds, commissions or wallets already processed.</div>
        </>
      ),
      confirmText: 'Save changes',
      variant: 'warning',
    });
    if (!confirmed) return;

    setSaving(true);
    try {
      const response = await updateOrder(order._id, payload);
      if (response.success && response.data) {
        setOrder(response.data);
        closeEdit();
        alert('Order updated successfully');
      } else {
        alert(response.message || 'Failed to update order');
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to update order');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!order) return;
    if (!(await confirm(getDeleteOrderConfirmOptions(order.orderNumber)))) return;
    setDeleting(true);
    try {
      const response = await deleteOrder(order._id);
      if (response.success) {
        alert('Order deleted successfully');
        navigate('/admin/orders/all');
      } else {
        alert(response.message || 'Failed to delete order');
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to delete order');
    } finally {
      setDeleting(false);
    }
  };

  // Fetch order detail from API
  useEffect(() => {
    const fetchOrderDetail = async () => {
      if (!id) return;

      setLoading(true);
      setError('');
      try {
        const response = await getOrderById(id);
        if (response.success && response.data) {
          setOrder(response.data);
        } else {
          setError(response.message || 'Failed to fetch order details');
        }
      } catch (err: any) {
        setError(err.response?.data?.message || err.message || 'Failed to fetch order details');
      } finally {
        setLoading(false);
      }
    };

    fetchOrderDetail();
  }, [id]);

  // Handle status update
  const handleStatusUpdate = async (newStatus: string) => {
    if (!order || newStatus === order.status) return;

    const statusWarnings: Record<string, string> = {
      Delivered: 'Marking as Delivered will pay out seller and delivery commissions and give the customer reward coins.',
      Cancelled: 'Cancelling does not automatically refund online payments or restore stock.',
      Rejected: 'Rejecting does not automatically refund online payments or restore stock.',
      Returned: 'Marking as Returned does not automatically refund the customer.',
    };
    const confirmed = await confirm({
      title: 'Change order status?',
      message: (
        <>
          Order <span className="font-semibold text-neutral-900">#{order.orderNumber}</span> will change from{' '}
          <span className="font-medium">{order.status}</span> to{' '}
          <span className="font-semibold text-neutral-900">{newStatus}</span>.
        </>
      ),
      warning: [
        'The customer and sellers will be notified of this change.',
        statusWarnings[newStatus],
      ]
        .filter(Boolean)
        .join(' '),
      confirmText: `Change to ${newStatus}`,
      variant: 'warning',
    });
    if (!confirmed) return;

    setUpdating(true);
    try {
      const response = await updateOrderStatus(order._id, { status: newStatus });
      if (response.success && response.data) {
        setOrder(response.data);
        alert('Order status updated successfully');
      } else {
        alert('Failed to update order status');
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to update order status');
    } finally {
      setUpdating(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="text-neutral-500">Loading order details...</div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h2 className="text-xl font-bold text-neutral-900 mb-4">Error</h2>
          <p className="text-red-600 mb-4">{error}</p>
          <button
            onClick={() => navigate('/admin/orders/all')}
            className="bg-teal-600 hover:bg-teal-700 text-white px-6 py-2 rounded-lg transition-colors"
          >
            Back to Orders
          </button>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h2 className="text-xl font-bold text-neutral-900 mb-4">Order Not Found</h2>
          <button
            onClick={() => navigate('/admin/orders/all')}
            className="bg-teal-600 hover:bg-teal-700 text-white px-6 py-2 rounded-lg transition-colors"
          >
            Back to Orders
          </button>
        </div>
      </div>
    );
  }

  const formatDate = (dateString?: string) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const customer = typeof order.customer === 'object' ? order.customer : null;
  const deliveryBoy = typeof order.deliveryBoy === 'object' ? order.deliveryBoy : null;
  const items = Array.isArray(order.items) ? order.items : [];

  const statusOptions = [
    'Received',
    'Pending',
    'Processed',
    'Shipped',
    'Out for Delivery',
    'Delivered',
    'Cancelled',
    'Rejected',
    'Returned',
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="mb-6">
        <button
          onClick={() => navigate('/admin/orders/all')}
          className="text-teal-600 hover:text-teal-700 mb-4 flex items-center gap-2"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          Back to Orders
        </button>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-neutral-900">Order Details</h1>
            <p className="text-neutral-600 mt-1">Order #{order.orderNumber}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setEditForm(buildEditForm(order))}
              className="px-4 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
            >
              Edit Order
            </button>
            <button
              onClick={handleDelete}
              disabled={deleting}
              className="px-4 py-2 text-sm font-medium bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors disabled:opacity-50"
            >
              {deleting ? 'Deleting...' : 'Delete Order'}
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Order Status */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold mb-4">Order Status</h2>
            <div className="mb-4">
              <label className="block text-sm font-medium text-neutral-700 mb-2">
                Current Status
              </label>
              <select
                value={order.status}
                onChange={(e) => handleStatusUpdate(e.target.value)}
                disabled={updating}
                className="w-full px-3 py-2 border border-neutral-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                {statusOptions.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <span className="text-neutral-600">Order Date:</span>
                <span className="ml-2 font-medium">{formatDate(order.orderDate)}</span>
              </div>
              <div>
                <span className="text-neutral-600">Payment Status:</span>
                <span className="ml-2 font-medium capitalize">{order.paymentStatus}</span>
              </div>
              <div>
                <span className="text-neutral-600">Payment Method:</span>
                <span className="ml-2 font-medium">{getPaymentModeLabel(order)}</span>
              </div>
            </div>
            {order.adminNotes && (
              <p className="mt-3 text-sm text-neutral-600">
                <span className="font-medium">Admin notes:</span> {order.adminNotes}
              </p>
            )}
          </div>

          {/* Order Items */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold mb-4">Order Items</h2>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 px-2">Product</th>
                    <th className="text-right py-2 px-2">Price</th>
                    <th className="text-right py-2 px-2">Qty</th>
                    <th className="text-right py-2 px-2">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item: any, index: number) => {
                    const product = typeof item.product === 'object' ? item.product : null;
                    const seller = typeof item.seller === 'object' ? item.seller : null;
                    return (
                      <tr key={item._id || index} className="border-b">
                        <td className="py-3 px-2">
                          <div>
                            <div className="font-medium">{item.productName || product?.productName || 'N/A'}</div>
                            {seller && (
                              <div className="text-sm text-neutral-500">
                                Seller: {seller.storeName || seller.sellerName}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="text-right py-3 px-2">₹{item.unitPrice?.toFixed(2) || '0.00'}</td>
                        <td className="text-right py-3 px-2">{item.quantity || 0}</td>
                        <td className="text-right py-3 px-2 font-medium">
                          ₹{item.total?.toFixed(2) || '0.00'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Delivery Address */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold mb-4">Delivery Address</h2>
            <div className="text-neutral-700">
              <p className="font-medium">{order.customerName}</p>
              <p>{order.deliveryAddress.address}</p>
              <p>
                {order.deliveryAddress.city}, {order.deliveryAddress.state || ''} -{' '}
                {order.deliveryAddress.pincode}
              </p>
              {order.deliveryAddress.landmark && (
                <p className="text-sm text-neutral-500">Landmark: {order.deliveryAddress.landmark}</p>
              )}
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Customer Info */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold mb-4">Customer Information</h2>
            <div className="space-y-2 text-sm">
              <div>
                <span className="text-neutral-600">Name:</span>
                <span className="ml-2 font-medium">{order.customerName}</span>
              </div>
              <div>
                <span className="text-neutral-600">Email:</span>
                <span className="ml-2 font-medium">{order.customerEmail}</span>
              </div>
              <div>
                <span className="text-neutral-600">Phone:</span>
                <span className="ml-2 font-medium">{order.customerPhone}</span>
              </div>
            </div>
          </div>

          {/* Order Summary */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold mb-4">Order Summary</h2>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-neutral-600">Subtotal:</span>
                <span className="font-medium">₹{order.subtotal?.toFixed(2) || '0.00'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Tax:</span>
                <span className="font-medium">₹{order.tax?.toFixed(2) || '0.00'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Shipping:</span>
                <span className="font-medium">₹{order.shipping?.toFixed(2) || '0.00'}</span>
              </div>
              {!!order.platformFee && (
                <div className="flex justify-between">
                  <span className="text-neutral-600">Platform Fee:</span>
                  <span className="font-medium">₹{order.platformFee.toFixed(2)}</span>
                </div>
              )}
              {order.discount > 0 && (
                <div className="flex justify-between text-red-600">
                  <span>Discount:</span>
                  <span className="font-medium">-₹{order.discount.toFixed(2)}</span>
                </div>
              )}
              <div className="border-t pt-2 mt-2 flex justify-between font-semibold">
                <span>Total:</span>
                <span>₹{order.total?.toFixed(2) || '0.00'}</span>
              </div>
            </div>
          </div>

          {/* Delivery Information */}
          <div className="bg-white rounded-lg shadow p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold">Delivery Information</h2>
              {/* Assign button only appears when seller has accepted the order and order is not terminal/delivered */}
              {order.status &&
                !["Received", "Pending", "Cancelled", "Cancelled by Seller", "Rejected", "Returned", "Delivered"].includes(order.status) && (
                  <button
                    onClick={() => setAssignModalOpen(true)}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                      order.deliveryBoy &&
                      order.deliveryBoyStatus &&
                      order.deliveryBoyStatus !== "Failed"
                        ? "bg-green-100 text-green-700 hover:bg-green-200"
                        : "bg-blue-600 text-white hover:bg-blue-700 shadow-sm"
                    }`}
                  >
                    {order.deliveryBoy &&
                    order.deliveryBoyStatus &&
                    order.deliveryBoyStatus !== "Failed"
                      ? "Re-assign Delivery Boy"
                      : "Assign Delivery Boy"}
                  </button>
                )}
            </div>
            {deliveryBoy ? (
              <div className="space-y-2 text-sm">
                <div>
                  <span className="text-neutral-600">Delivery Boy:</span>
                  <span className="ml-2 font-medium">{deliveryBoy.name}</span>
                </div>
                {deliveryBoy.mobile && (
                  <div>
                    <span className="text-neutral-600">Mobile:</span>
                    <span className="ml-2 font-medium">{deliveryBoy.mobile}</span>
                  </div>
                )}
                {order.deliveryBoyStatus && (
                  <div>
                    <span className="text-neutral-600">Status:</span>
                    <span className="ml-2 font-medium capitalize">{order.deliveryBoyStatus}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-sm text-neutral-500 italic">
                {order.status === "Pending" || order.status === "Received"
                  ? "Waiting for seller to accept the order before delivery assignment."
                  : "No delivery boy assigned yet."}
              </div>
            )}
          </div>

          {/* Payment Information */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold mb-4">Payment Information</h2>
            <div className="space-y-2 text-sm">
              <div className="flex items-center">
                <span className="text-neutral-600 mr-2">Method:</span>
                <OrderPaymentBadge order={order} />
              </div>
              {order.paymentId && (
                <div>
                  <span className="text-neutral-600">Payment ID:</span>
                  <span className="ml-2 font-medium text-xs">{order.paymentId}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Edit Order Modal */}
      {editForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col">
            <div className="p-4 border-b border-neutral-200 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-neutral-900">Edit Order #{order.orderNumber}</h3>
              <button onClick={closeEdit} className="text-neutral-500 hover:text-neutral-700 text-2xl leading-none" type="button">
                &times;
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-6">
              {/* Customer */}
              <section>
                <h4 className="text-sm font-semibold text-neutral-800 mb-2">Customer</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {([
                    ['customerName', 'Name'],
                    ['customerPhone', 'Phone'],
                    ['customerEmail', 'Email'],
                  ] as const).map(([field, label]) => (
                    <label key={field} className="text-xs text-neutral-600">
                      {label}
                      <input
                        type="text"
                        value={editForm[field]}
                        onChange={(e) => setEditForm({ ...editForm, [field]: e.target.value })}
                        className="mt-1 w-full px-3 py-2 border border-neutral-300 rounded text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </label>
                  ))}
                </div>
              </section>

              {/* Address */}
              <section>
                <h4 className="text-sm font-semibold text-neutral-800 mb-2">Delivery Address</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="text-xs text-neutral-600 sm:col-span-2">
                    Address
                    <input
                      type="text"
                      value={editForm.address}
                      onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                      className="mt-1 w-full px-3 py-2 border border-neutral-300 rounded text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </label>
                  {([
                    ['city', 'City'],
                    ['state', 'State'],
                    ['pincode', 'Pincode'],
                    ['landmark', 'Landmark'],
                  ] as const).map(([field, label]) => (
                    <label key={field} className="text-xs text-neutral-600">
                      {label}
                      <input
                        type="text"
                        value={editForm[field]}
                        onChange={(e) => setEditForm({ ...editForm, [field]: e.target.value })}
                        className="mt-1 w-full px-3 py-2 border border-neutral-300 rounded text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </label>
                  ))}
                </div>
              </section>

              {/* Items */}
              <section>
                <h4 className="text-sm font-semibold text-neutral-800 mb-1">Items</h4>
                <p className="text-xs text-neutral-500 mb-2">Set quantity to 0 to remove an item. Totals are recalculated on save.</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-xs text-neutral-500">
                        <th className="text-left py-2 px-2">Product</th>
                        <th className="text-left py-2 px-2 w-28">Unit Price (₹)</th>
                        <th className="text-left py-2 px-2 w-24">Qty</th>
                        <th className="text-right py-2 px-2 w-24">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {editForm.items.map((item, index) => (
                        <tr key={item._id} className="border-b">
                          <td className="py-2 px-2">{item.name}</td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.unitPrice}
                              onChange={(e) => {
                                const items = [...editForm.items];
                                items[index] = { ...item, unitPrice: e.target.value };
                                setEditForm({ ...editForm, items });
                              }}
                              className="w-full px-2 py-1 border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-500"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={item.quantity}
                              onChange={(e) => {
                                const items = [...editForm.items];
                                items[index] = { ...item, quantity: e.target.value };
                                setEditForm({ ...editForm, items });
                              }}
                              className="w-full px-2 py-1 border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-500"
                            />
                          </td>
                          <td className="py-2 px-2 text-right font-medium">
                            ₹{((Number(item.unitPrice) || 0) * (Number(item.quantity) || 0)).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Charges & Payment */}
              <section>
                <h4 className="text-sm font-semibold text-neutral-800 mb-2">Charges & Payment</h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {([
                    ['shipping', 'Delivery Charge (₹)'],
                    ['platformFee', 'Platform Fee (₹)'],
                    ['tax', 'Tax (₹)'],
                    ['discount', 'Discount (₹)'],
                  ] as const).map(([field, label]) => (
                    <label key={field} className="text-xs text-neutral-600">
                      {label}
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={editForm[field]}
                        onChange={(e) => setEditForm({ ...editForm, [field]: e.target.value })}
                        className="mt-1 w-full px-3 py-2 border border-neutral-300 rounded text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </label>
                  ))}
                  <label className="text-xs text-neutral-600 col-span-2">
                    Payment Method
                    <select
                      value={editForm.paymentMethod}
                      onChange={(e) => setEditForm({ ...editForm, paymentMethod: e.target.value as EditForm['paymentMethod'] })}
                      className="mt-1 w-full px-3 py-2 border border-neutral-300 rounded text-sm text-neutral-900 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      <option value="COD">COD</option>
                      <option value="Online">Online</option>
                    </select>
                  </label>
                  <label className="text-xs text-neutral-600 col-span-2">
                    Payment Status
                    <select
                      value={editForm.paymentStatus}
                      onChange={(e) => setEditForm({ ...editForm, paymentStatus: e.target.value as EditForm['paymentStatus'] })}
                      className="mt-1 w-full px-3 py-2 border border-neutral-300 rounded text-sm text-neutral-900 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      {['Pending', 'Paid', 'Failed', 'Refunded'].map((paymentStatus) => (
                        <option key={paymentStatus} value={paymentStatus}>{paymentStatus}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="mt-3 text-sm text-neutral-700">
                  New total:{' '}
                  <span className="font-semibold">
                    ₹{Math.max(
                      0,
                      editForm.items.reduce((sum, item) => sum + (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0), 0) +
                        (Number(editForm.shipping) || 0) +
                        (Number(editForm.platformFee) || 0) +
                        (Number(editForm.tax) || 0) +
                        (order.tipAmount || 0) -
                        (Number(editForm.discount) || 0)
                    ).toFixed(2)}
                  </span>
                </p>
              </section>

              {/* Notes */}
              <section>
                <label className="text-xs text-neutral-600">
                  Admin Notes
                  <textarea
                    rows={2}
                    value={editForm.adminNotes}
                    onChange={(e) => setEditForm({ ...editForm, adminNotes: e.target.value })}
                    className="mt-1 w-full px-3 py-2 border border-neutral-300 rounded text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>
              </section>
            </div>

            <div className="p-4 border-t border-neutral-200 flex justify-end gap-2">
              <button
                onClick={closeEdit}
                className="px-4 py-2 text-sm border border-neutral-300 rounded hover:bg-neutral-50"
                type="button"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveEdit}
                disabled={saving}
                className="px-4 py-2 text-sm bg-teal-600 text-white rounded hover:bg-teal-700 disabled:opacity-50"
                type="button"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDialog}

      {assignModalOpen && order && (
        <AssignDeliveryBoyModal
          isOpen={assignModalOpen}
          onClose={() => setAssignModalOpen(false)}
          orderId={order._id}
          orderNumber={order.orderNumber}
          currentDeliveryBoy={order.deliveryBoy}
          onAssignSuccess={(assignedOrder) => {
            setOrder(assignedOrder);
            setAssignModalOpen(false);
          }}
        />
      )}
    </div>
  );
}

