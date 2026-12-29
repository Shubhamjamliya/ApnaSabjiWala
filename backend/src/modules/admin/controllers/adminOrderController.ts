import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/asyncHandler";
import Order from "../../../models/Order";
import OrderItem from "../../../models/OrderItem";
import Delivery from "../../../models/Delivery";
import DeliveryAssignment from "../../../models/DeliveryAssignment";
import Return from "../../../models/Return";
import { notifySellersOfOrderUpdate } from "../../../services/sellerNotificationService";
import { Server as SocketIOServer } from "socket.io";
import { findDeliveryBoysNearSellerLocations } from "../../../services/orderNotificationService";
import { attachPaymentMode } from "../../../services/orderPaymentModeService";
import CodPayment from "../../../models/CodPayment";

/**
 * Get online delivery boys whose latest location is within a seller's radius.
 */
export const getAvailableDeliveryBoysForOrder = asyncHandler(
  async (req: Request, res: Response) => {
    const order = await Order.findById(req.params.id).populate({
      path: "items",
      select: "seller",
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    const nearbyIds = await findDeliveryBoysNearSellerLocations(order, false);
    const deliveryBoys = await Delivery.find({
      _id: { $in: nearbyIds },
      status: "Active",
      isOnline: true,
    }).select("name mobile city available isOnline");

    const byId = new Map(deliveryBoys.map((boy) => [boy._id.toString(), boy]));
    const sortedDeliveryBoys = nearbyIds
      .map((deliveryBoyId) => byId.get(deliveryBoyId.toString()))
      .filter(Boolean);

    return res.status(200).json({
      success: true,
      message: "Online delivery boys within seller radius fetched successfully",
      data: sortedDeliveryBoys,
    });
  },
);

/**
 * Get all orders with filters
 */
export const getAllOrders = asyncHandler(
  async (req: Request, res: Response) => {
    const {
      page = 1,
      limit = 10,
      status,
      paymentStatus,
      seller,
      dateFrom,
      dateTo,
      search,
    } = req.query;

    const query: any = {};

    if (status) query.status = status;
    if (paymentStatus) query.paymentStatus = paymentStatus;
    if (dateFrom || dateTo) {
      query.orderDate = {};
      if (dateFrom) query.orderDate.$gte = new Date(dateFrom as string);
      if (dateTo) query.orderDate.$lte = new Date(dateTo as string);
    }
    if (search) {
      query.$or = [
        { orderNumber: { $regex: search as string, $options: "i" } },
        { customerName: { $regex: search as string, $options: "i" } },
        { customerEmail: { $regex: search as string, $options: "i" } },
        { customerPhone: { $regex: search as string, $options: "i" } },
      ];
    }

    // If seller filter, need to check order items
    if (seller) {
      const orderItems = await OrderItem.find({ seller }).distinct("order");
      query._id = { $in: orderItems };
    }

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);

    const [orders, total] = await Promise.all([
      Order.find(query)
        .populate("customer", "name email phone")
        .populate("deliveryBoy", "name mobile")
        .populate("items")
        .sort({ orderDate: -1 })
        .skip(skip)
        .limit(parseInt(limit as string)),
      Order.countDocuments(query),
    ]);

    return res.status(200).json({
      success: true,
      message: "Orders fetched successfully",
      data: await attachPaymentMode(orders),
      pagination: {
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        total,
        pages: Math.ceil(total / parseInt(limit as string)),
      },
    });
  }
);

/**
 * Get order by ID
 */
export const getOrderById = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    const order = await Order.findById(id)
      .populate("customer", "name email phone")
      .populate("deliveryBoy", "name mobile email")
      .populate({
        path: "items",
        populate: [
          {
            path: "product",
            select: "productName mainImage",
          },
          {
            path: "seller",
            select: "sellerName storeName",
          },
        ],
      })
      .populate("cancelledBy", "firstName lastName");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    const [orderWithMode] = await attachPaymentMode([order]);

    return res.status(200).json({
      success: true,
      message: "Order fetched successfully",
      data: orderWithMode,
    });
  }
);

/**
 * Update order status
 */
export const updateOrderStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { status, adminNotes } = req.body;

    const validStatuses = [
      "Received",
      "Pending",
      "Processed",
      "Shipped",
      "Out for Delivery",
      "Delivered",
      "Cancelled",
      "Rejected",
      "Returned",
    ];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Must be one of: ${validStatuses.join(", ")}`,
      });
    }

    const updateData: any = { status };
    if (adminNotes) updateData.adminNotes = adminNotes;

    if (status === "Delivered") {
      updateData.deliveredAt = new Date();
    }

    if (status === "Cancelled") {
      updateData.cancelledAt = new Date();
      updateData.cancelledBy = req.user?.userId;
    }

    const order = await Order.findByIdAndUpdate(id, updateData, {
      new: true,
      runValidators: true,
    })
      .populate("customer", "name email phone")
      .populate("deliveryBoy", "name mobile")
      .populate("items");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }


    // Trigger notification to all involved sellers for any status change
    const io: SocketIOServer = req.app.get("io");
    if (io) {
      notifySellersOfOrderUpdate(io, order, "STATUS_UPDATE");
    }

    // Push notification to Customer
    try {
      const { sendOrderStatusNotification } = await import("../../../services/notificationService");
      await sendOrderStatusNotification(
        order.orderNumber,
        order._id.toString(),
        order.customer._id.toString(),
        status,
        order.total
      );
    } catch (pushErr) {
      console.error("Error sending push notification to customer:", pushErr);
    }

    // Distribute commissions if order is delivered
    if (status === "Delivered") {
      const { distributeCommissions } = await import("../../../services/commissionService");
      try {
        await distributeCommissions(id);
      } catch (error) {
        console.error("Error distributing commissions:", error);
      }

      const { addRewardCoin, fulfillPendingReferral } = await import("../../../services/rewardService");
      try {
        await addRewardCoin(order.customer._id.toString());
        await fulfillPendingReferral(order.customer._id.toString());
      } catch (error) {
        console.error("Error adding reward coin or fulfilling referral:", error);
      }
    }

    return res.status(200).json({
      success: true,
      message: "Order status updated successfully",
      data: order,
    });
  }
);

/**
 * Assign delivery boy to order
 */
export const assignDeliveryBoy = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { deliveryBoyId } = req.body;

    if (!deliveryBoyId) {
      return res.status(400).json({
        success: false,
        message: "Delivery boy ID is required",
      });
    }

    const order = await Order.findById(id).populate({
      path: "items",
      select: "seller",
    });
    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    // Verify delivery boy exists, is active and is currently online.
    const deliveryBoy = await Delivery.findById(deliveryBoyId);
    if (!deliveryBoy) {
      return res.status(404).json({
        success: false,
        message: "Delivery boy not found",
      });
    }

    if (deliveryBoy.status !== "Active") {
      return res.status(400).json({
        success: false,
        message: "Delivery boy is not active",
      });
    }

    if (!deliveryBoy.isOnline) {
      return res.status(400).json({
        success: false,
        message: "Delivery boy is currently offline",
      });
    }

    const nearbyIds = await findDeliveryBoysNearSellerLocations(order, false);
    const isWithinSellerRadius = nearbyIds.some(
      (nearbyId) => nearbyId.toString() === deliveryBoyId.toString(),
    );
    if (!isWithinSellerRadius) {
      return res.status(400).json({
        success: false,
        message: "Delivery boy is outside the seller service radius",
      });
    }

    // Update order
    order.deliveryBoy = deliveryBoyId as any;
    order.deliveryBoyStatus = "Assigned";
    order.assignedAt = new Date();
    if (["Received", "Pending", "Accepted"].includes(order.status)) {
      order.status = "Processed";
    }
    await order.save();

    // Create or update delivery assignment
    await DeliveryAssignment.findOneAndUpdate(
      { order: id },
      {
        order: id,
        deliveryBoy: deliveryBoyId,
        assignedAt: new Date(),
        assignedBy: req.user?.userId,
        status: "Assigned",
      },
      { upsert: true, new: true }
    );

    const updatedOrder = await Order.findById(id)
      .populate("customer", "name email phone")
      .populate("deliveryBoy", "name mobile email")
      .populate("items");

    // Notify through the live socket, with FCM as the disconnected/app-closed fallback.
    const io: SocketIOServer = req.app.get("io");
    const roomName = `delivery-${deliveryBoyId}`;
    const assignmentPayload = {
        orderId: order._id,
        orderNumber: order.orderNumber,
        message: `New order #${order.orderNumber} assigned to you!`,
    };
    const hasLiveSocket = Boolean(io?.sockets.adapter.rooms.get(roomName)?.size);

    if (hasLiveSocket) {
      io.to(roomName).emit("order-assigned", assignmentPayload);
    } else {
      const { sendNotification } = await import("../../../services/notificationService");
      await sendNotification(
        "Delivery",
        deliveryBoyId.toString(),
        "New Order Assigned",
        assignmentPayload.message,
        {
          type: "Order",
          link: `/delivery/orders/${order._id}`,
          actionLabel: "View Order",
          priority: "High",
          data: {
            type: "ORDER_ASSIGNED",
            id: order._id.toString(),
            orderNumber: order.orderNumber,
            message: assignmentPayload.message,
          },
        },
      );
    }

    return res.status(200).json({
      success: true,
      message: "Delivery boy assigned successfully",
      data: updatedOrder,
    });
  }
);

/**
 * Get orders by status
 */
export const getOrdersByStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const { status } = req.params;
    const { page = 1, limit = 10 } = req.query;

    const validStatuses = [
      "Received",
      "Pending",
      "Processed",
      "Shipped",
      "Out for Delivery",
      "Delivered",
      "Cancelled",
      "Rejected",
      "Returned",
    ];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Must be one of: ${validStatuses.join(", ")}`,
      });
    }

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);

    const [orders, total] = await Promise.all([
      Order.find({ status })
        .populate("customer", "name email phone")
        .populate("deliveryBoy", "name mobile")
        .populate("items")
        .sort({ orderDate: -1 })
        .skip(skip)
        .limit(parseInt(limit as string)),
      Order.countDocuments({ status }),
    ]);

    return res.status(200).json({
      success: true,
      message: `Orders with status ${status} fetched successfully`,
      data: await attachPaymentMode(orders),
      pagination: {
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        total,
        pages: Math.ceil(total / parseInt(limit as string)),
      },
    });
  }
);

/**
 * Get all return requests
 */
export const getReturnRequests = asyncHandler(
  async (req: Request, res: Response) => {
    const {
      page = 1,
      limit = 10,
      search = "",
      status,
      seller,
      dateFrom,
      dateTo,
      sortBy = "createdAt",
      sortOrder = "desc",
    } = req.query;

    const query: any = {};

    // Status filter
    if (status && status !== "all") {
      query.status = status;
    }

    // Date filter
    if (dateFrom || dateTo) {
      query.createdAt = {};
      if (dateFrom) {
        query.createdAt.$gte = new Date(dateFrom as string);
      }
      if (dateTo) {
        query.createdAt.$lte = new Date(dateTo as string);
      }
    }

    // Search filter (complex because we need to search populated fields)
    // For now, simpler implementation - search by order ID or return reason or customer
    if (search) {
      // Find orders matching search first
      const orders = await Order.find({
        orderNumber: { $regex: search as string, $options: "i" },
      }).select("_id");
      const orderIds = orders.map((o) => o._id);

      query.$or = [
        { order: { $in: orderIds } },
        { reason: { $regex: search as string, $options: "i" } },
        { description: { $regex: search as string, $options: "i" } },
      ];
    }

    // Seller filter requires looking up order items
    if (seller && seller !== "all") {
      // Find order items for this seller
      const orderItems = await OrderItem.find({ seller }).select("_id");
      const orderItemIds = orderItems.map((oi) => oi._id);
      query.orderItem = { $in: orderItemIds };
    }

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);
    const sort: any = {};
    sort[sortBy as string] = sortOrder === "asc" ? 1 : -1;

    const [requests, total] = await Promise.all([
      Return.find(query)
        .populate("order", "orderNumber")
        .populate("customer", "name email phone")
        .populate({
          path: "orderItem",
          populate: {
            path: "product",
            select: "productName mainImage",
          },
        })
        .sort(sort)
        .skip(skip)
        .limit(parseInt(limit as string)),
      Return.countDocuments(query),
    ]);

    // Transform logic to match frontend expectations if necessary
    // AdminReturnRequest.tsx expects: _id, orderItemId, userName, productName, variant, price, quantity, total, status, requestedAt
    // It seems flattened. Let's send structured data and let frontend handle it, or flatten it here.
    // The frontend uses "request.orderItemId", "request.userName", "request.productName" etc.
    // This implies a flattened structure.

    const transformedRequests = requests.map((req: any) => ({
      _id: req._id,
      orderId: req.order?._id,
      orderNumber: req.order?.orderNumber,
      orderItemId: req.orderItem?._id, // Frontend displays this
      userId: req.customer?._id,
      userName: req.customer?.name || "Unknown",
      // product info from orderItem
      productId: req.orderItem?.product?._id,
      productName: req.orderItem?.productName || "Unknown Product",
      variant: req.orderItem?.variation,
      price: req.orderItem?.unitPrice || 0,
      quantity: req.quantity,
      total: req.quantity * (req.orderItem?.unitPrice || 0),
      reason: req.reason,
      status: req.status,
      requestedAt: req.createdAt,
      processedAt: req.processedAt,
    }));

    return res.status(200).json({
      success: true,
      message: "Return requests fetched successfully",
      data: transformedRequests,
      pagination: {
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        total,
        pages: Math.ceil(total / parseInt(limit as string)),
      },
    });
  }
);

/**
 * Get return request by ID
 */
export const getReturnRequestById = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    const returnRequest = await Return.findById(id)
      .populate("order")
      .populate("customer", "name email phone")
      .populate({
        path: "orderItem",
        populate: [
          { path: "product", select: "productName mainImage" },
          { path: "seller", select: "sellerName storeName" },
        ],
      })
      .populate("processedBy", "firstName lastName");

    if (!returnRequest) {
      return res.status(404).json({
        success: false,
        message: "Return request not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Return request details fetched successfully",
      data: returnRequest,
    });
  }
);

/**
 * Process return request (Update)
 */
export const processReturnRequest = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { status, rejectionReason, refundAmount, adminNotes } = req.body;

    const validStatuses = ["Approved", "Rejected", "Processing", "Completed"];
    if (status && !validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Must be one of: ${validStatuses.join(", ")}`,
      });
    }

    const returnRequest = await Return.findById(id);
    if (!returnRequest) {
      return res.status(404).json({
        success: false,
        message: "Return request not found",
      });
    }

    const updateData: any = {
      processedBy: req.user?.userId,
      processedAt: new Date(),
    };

    if (status) updateData.status = status;

    // Handle rejection reason (frontend sends 'adminNotes' for rejection reason)
    if (status === "Rejected") {
      if (rejectionReason) updateData.rejectionReason = rejectionReason;
      else if (adminNotes) updateData.rejectionReason = adminNotes;
    }

    if (status === "Approved" && refundAmount) {
      updateData.refundAmount = refundAmount;
    }

    const updatedReturn = await Return.findByIdAndUpdate(id, updateData, {
      new: true,
      runValidators: true,
    })
      .populate("order")
      .populate("orderItem")
      .populate("customer", "name email phone");

    return res.status(200).json({
      success: true,
      message: `Return request ${status ? status.toLowerCase() : "updated"
        } successfully`,
      data: updatedReturn,
    });
  }
);

/**
 * Export orders to CSV
 */
export const exportOrders = asyncHandler(
  async (req: Request, res: Response) => {
    const { status, dateFrom, dateTo } = req.query;

    const query: any = {};
    if (status) query.status = status;
    if (dateFrom || dateTo) {
      query.orderDate = {};
      if (dateFrom) query.orderDate.$gte = new Date(dateFrom as string);
      if (dateTo) query.orderDate.$lte = new Date(dateTo as string);
    }

    const orders = await Order.find(query)
      .populate("customer", "name email phone")
      .populate("deliveryBoy", "name mobile")
      .sort({ orderDate: -1 })
      .lean();
    const ordersWithMode = await attachPaymentMode(orders);

    // Convert to CSV format
    const csvHeaders = [
      "Order Number",
      "Customer Name",
      "Customer Email",
      "Customer Phone",
      "Order Date",
      "Status",
      "Payment Method",
      "Payment Status",
      "Total Amount",
      "Delivery Address",
      "Delivery Boy",
    ];

    const csvRows = ordersWithMode.map((order: any) => [
      order.orderNumber,
      order.customerName,
      order.customerEmail,
      order.customerPhone,
      order.orderDate.toISOString(),
      order.status,
      order.paymentMode,
      order.paymentStatus,
      order.total.toString(),
      `${order.deliveryAddress.address}, ${order.deliveryAddress.city} - ${order.deliveryAddress.pincode}`,
      order.deliveryBoy ? (order.deliveryBoy as any).name : "Not Assigned",
    ]);

    const csvContent = [
      csvHeaders.join(","),
      ...csvRows.map((row: any[]) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")),
    ].join("\n");

    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=orders_${Date.now()}.csv`
    );
    res.send(csvContent);
  }
);

const ADMIN_EDITABLE_PAYMENT_METHODS = ["COD", "Online"];
const ADMIN_EDITABLE_PAYMENT_STATUSES = ["Pending", "Paid", "Failed", "Refunded"];

const toMoney = (value: unknown, field: string): number => {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`${field} must be a non-negative number`);
  }
  return Math.round(num * 100) / 100;
};

/**
 * Edit order details (customer info, address, payment, charges, notes, items).
 * Status changes go through updateOrderStatus so notifications/commissions fire.
 */
export const updateOrder = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const {
      customerName,
      customerEmail,
      customerPhone,
      deliveryAddress,
      paymentMethod,
      paymentStatus,
      shipping,
      platformFee,
      discount,
      tax,
      adminNotes,
      deliveryInstructions,
      items,
    } = req.body;

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (paymentMethod !== undefined && !ADMIN_EDITABLE_PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: `Payment method must be one of: ${ADMIN_EDITABLE_PAYMENT_METHODS.join(", ")}`,
      });
    }
    if (paymentStatus !== undefined && !ADMIN_EDITABLE_PAYMENT_STATUSES.includes(paymentStatus)) {
      return res.status(400).json({
        success: false,
        message: `Payment status must be one of: ${ADMIN_EDITABLE_PAYMENT_STATUSES.join(", ")}`,
      });
    }

    // Validate item edits up front: [{ _id, quantity, unitPrice }]. Quantity 0 removes the item.
    const itemEdits: Array<{ _id: string; quantity: number; unitPrice?: number }> = [];
    try {
      if (Array.isArray(items)) {
        const orderItemIds = order.items.map((itemId: any) => itemId.toString());
        for (const edit of items) {
          if (!edit?._id || !orderItemIds.includes(String(edit._id))) {
            throw new Error("Invalid order item");
          }
          const quantity = Number(edit.quantity);
          if (!Number.isInteger(quantity) || quantity < 0) {
            throw new Error("Quantity must be a whole number");
          }
          itemEdits.push({
            _id: String(edit._id),
            quantity,
            unitPrice: edit.unitPrice !== undefined ? toMoney(edit.unitPrice, "Unit price") : undefined,
          });
        }
        const removedIds = new Set(itemEdits.filter((e) => e.quantity === 0).map((e) => e._id));
        if (orderItemIds.every((itemId: string) => removedIds.has(itemId))) {
          throw new Error("An order must have at least one item. Delete the order instead.");
        }
      }

      if (shipping !== undefined) order.shipping = toMoney(shipping, "Delivery charge");
      if (platformFee !== undefined) order.platformFee = toMoney(platformFee, "Platform fee");
      if (discount !== undefined) order.discount = toMoney(discount, "Discount");
      if (tax !== undefined) order.tax = toMoney(tax, "Tax");
    } catch (validationError: any) {
      return res.status(400).json({ success: false, message: validationError.message });
    }

    if (customerName !== undefined) order.customerName = String(customerName).trim();
    if (customerEmail !== undefined) order.customerEmail = String(customerEmail).trim();
    if (customerPhone !== undefined) order.customerPhone = String(customerPhone).trim();

    if (deliveryAddress && typeof deliveryAddress === "object") {
      const fields = ["address", "city", "state", "pincode", "landmark"] as const;
      fields.forEach((field) => {
        if (deliveryAddress[field] !== undefined) {
          (order.deliveryAddress as any)[field] = String(deliveryAddress[field]).trim();
        }
      });
      order.markModified("deliveryAddress");
    }

    if (paymentMethod !== undefined) order.paymentMethod = paymentMethod;
    if (paymentStatus !== undefined) order.paymentStatus = paymentStatus;
    if (adminNotes !== undefined) order.adminNotes = String(adminNotes);
    if (deliveryInstructions !== undefined) order.deliveryInstructions = String(deliveryInstructions);

    for (const edit of itemEdits) {
      if (edit.quantity === 0) {
        await OrderItem.findByIdAndDelete(edit._id);
        order.items = order.items.filter((itemId: any) => itemId.toString() !== edit._id) as any;
        continue;
      }
      const orderItem = await OrderItem.findById(edit._id);
      if (!orderItem) continue;
      orderItem.quantity = edit.quantity;
      if (edit.unitPrice !== undefined) orderItem.unitPrice = edit.unitPrice;
      orderItem.total = Math.round(orderItem.unitPrice * orderItem.quantity * 100) / 100;
      await orderItem.save();
    }

    // Recalculate totals from the current items
    const currentItems = await OrderItem.find({ _id: { $in: order.items } }).select("total");
    const subtotal = currentItems.reduce((sum, item) => sum + (item.total || 0), 0);
    order.subtotal = Math.round(subtotal * 100) / 100;
    const total =
      order.subtotal +
      (order.tax || 0) +
      (order.shipping || 0) +
      (order.platformFee || 0) +
      (order.tipAmount || 0) -
      (order.discount || 0);
    order.total = Math.max(0, Math.round(total * 100) / 100);

    await order.save();

    const updatedOrder = await Order.findById(id)
      .populate("customer", "name email phone")
      .populate("deliveryBoy", "name mobile email")
      .populate({
        path: "items",
        populate: [
          { path: "product", select: "productName mainImage" },
          { path: "seller", select: "sellerName storeName" },
        ],
      });

    const [orderWithMode] = await attachPaymentMode([updatedOrder!]);

    return res.status(200).json({
      success: true,
      message: "Order updated successfully",
      data: orderWithMode,
    });
  }
);

/**
 * Permanently delete an order with its items, delivery assignments, returns
 * and unpaid COD payment requests. Financial ledgers (payments, commissions,
 * wallet transactions, delivery cash) are kept for accounting.
 */
export const deleteOrder = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    await Promise.all([
      OrderItem.deleteMany({ order: order._id }),
      DeliveryAssignment.deleteMany({ order: order._id }),
      Return.deleteMany({ order: order._id }),
      CodPayment.deleteMany({ order: order._id, status: { $in: ["Pending", "Failed", "Expired"] } }),
    ]);
    await Order.findByIdAndDelete(order._id);

    console.log(`[Admin] Order ${order.orderNumber} deleted by ${req.user?.userId}`);

    return res.status(200).json({
      success: true,
      message: `Order ${order.orderNumber} deleted successfully`,
    });
  }
);
