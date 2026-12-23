import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/asyncHandler";
import Customer from "../../../models/Customer";
import Order from "../../../models/Order";

/**
 * Get all customers with filters
 */
export const getAllCustomers = asyncHandler(
  async (req: Request, res: Response) => {
    const {
      page = 1,
      limit = 10,
      status,
      search,
      sortBy = "registrationDate",
      sortOrder = "desc",
    } = req.query;

    const query: any = {};

    query.status = status || { $ne: "Deleted" };
    if (search) {
      query.$or = [
        { name: { $regex: search as string, $options: "i" } },
        { email: { $regex: search as string, $options: "i" } },
        { phone: { $regex: search as string, $options: "i" } },
        { refCode: { $regex: search as string, $options: "i" } },
      ];
    }

    const sort: any = {};
    sort[sortBy as string] = sortOrder === "asc" ? 1 : -1;
    if (!sort._id) sort._id = 1; // stable order across pages

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);

    const [customers, total] = await Promise.all([
      Customer.find(query)
        .sort(sort)
        .skip(skip)
        .limit(parseInt(limit as string))
        .lean(),
      Customer.countDocuments(query),
    ]);

    // Dynamically calculate total orders and total spent for each customer
    const stats = await Order.aggregate([
      {
        $match: {
          customer: { $in: customers.map((customer: any) => customer._id) },
          status: { $nin: ["Cancelled", "Cancelled by Seller", "Rejected", "Returned"] },
        },
      },
      {
        $group: {
          _id: "$customer",
          totalOrders: { $sum: 1 },
          totalSpent: { $sum: "$total" },
        },
      },
    ]);
    const statsByCustomer = new Map(stats.map((s: any) => [String(s._id), s]));

    const customersWithStats = customers.map((customer: any) => {
      const customerStats = statsByCustomer.get(String(customer._id));
      return {
        ...customer,
        totalOrders: customerStats?.totalOrders || 0,
        totalSpent: customerStats?.totalSpent || 0,
      };
    });

    return res.status(200).json({
      success: true,
      message: "Customers fetched successfully",
      data: customersWithStats,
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
 * Get customer by ID
 */
export const getCustomerById = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    const customer = await Customer.findById(id);

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: "Customer not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Customer fetched successfully",
      data: customer,
    });
  }
);

/**
 * Update customer status
 */
export const updateCustomerStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { status } = req.body;

    if (!["Active", "Inactive"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be Active or Inactive",
      });
    }

    const customer = await Customer.findByIdAndUpdate(
      id,
      { status },
      { new: true, runValidators: true }
    );

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: "Customer not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Customer status updated successfully",
      data: customer,
    });
  }
);

/**
 * Update customer details (name, email, phone)
 */
export const updateCustomer = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { name, email, phone } = req.body;

    const customer = await Customer.findById(id);
    if (!customer || customer.status === "Deleted") {
      return res.status(404).json({
        success: false,
        message: "Customer not found",
      });
    }

    if (name !== undefined) {
      const newName = String(name).trim();
      if (!newName) {
        return res.status(400).json({ success: false, message: "Name is required" });
      }
      customer.name = newName;
    }

    if (email !== undefined) {
      const newEmail = String(email || "").trim().toLowerCase();
      if (newEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
        return res.status(400).json({ success: false, message: "Enter a valid email address" });
      }
      if (newEmail && (await Customer.exists({ email: newEmail, _id: { $ne: id } }))) {
        return res.status(409).json({
          success: false,
          message: "Email already in use by another customer",
        });
      }
      customer.email = newEmail || undefined;
    }

    if (phone !== undefined) {
      const newPhone = String(phone).trim();
      if (!/^[0-9]{10}$/.test(newPhone)) {
        return res.status(400).json({ success: false, message: "Phone number must be 10 digits" });
      }
      if (await Customer.exists({ phone: newPhone, _id: { $ne: id } })) {
        return res.status(409).json({
          success: false,
          message: "Phone number already in use by another customer",
        });
      }
      // The placeholder email is derived from the phone. Keep it in step so the old
      // number can be registered again without an email clash.
      if (customer.email === `${customer.phone}@barodamart.temp`) {
        customer.email = `${newPhone}@barodamart.temp`;
      }
      customer.phone = newPhone;
    }

    await customer.save();

    return res.status(200).json({
      success: true,
      message: "Customer updated successfully",
      data: customer,
    });
  }
);

/**
 * Delete customer. The record is kept (without contact details) because orders and
 * payments refer to it; the phone and email become free to register again.
 */
export const deleteCustomer = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    // updateOne skips the 10-digit phone validator on purpose
    const result = await Customer.updateOne(
      { _id: id, status: { $ne: "Deleted" } },
      {
        $set: {
          status: "Deleted",
          phone: `deleted_${id}`,
          fcmTokens: [],
          fcmTokenMobile: [],
        },
        $unset: { email: 1 },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Customer not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Customer deleted successfully",
    });
  }
);

/**
 * Get customer orders
 */
export const getCustomerOrders = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { page = 1, limit = 10, status } = req.query;

    const query: any = { customer: id };
    if (status) query.status = status;

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);

    const [orders, total] = await Promise.all([
      Order.find(query)
        .populate("items")
        .populate("deliveryBoy", "name mobile")
        .sort({ orderDate: -1 })
        .skip(skip)
        .limit(parseInt(limit as string)),
      Order.countDocuments(query),
    ]);

    return res.status(200).json({
      success: true,
      message: "Customer orders fetched successfully",
      data: orders,
      pagination: {
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        total,
        pages: Math.ceil(total / parseInt(limit as string)),
      },
    });
  }
);

