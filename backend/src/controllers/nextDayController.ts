import { Request, Response } from "express";
import Product from "../models/Product";
import Category from "../models/Category";
import SubCategory from "../models/SubCategory";
import Customer from "../models/Customer";
import NextDayOrder from "../models/NextDayOrder";
import DeliverySlot from "../models/DeliverySlot";
import Address from "../models/Address";
import { getTomorrowComparePrice, getTomorrowPrice } from "../utils/nextDayPricing";
import { isOnlinePaymentEnabled, ONLINE_PAYMENT_DISABLED_MESSAGE } from "../utils/paymentSettings";

// Hardcoded for now, can be moved to AppSettings later
const CUT_OFF_TIME_HOUR = 21; // 9 PM
const CUT_OFF_TIME_MINUTE = 30; // 30 Minutes

// Cut-off and "tomorrow" are always Indian time, whatever timezone the server runs in
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Read the result with getUTC* methods to get IST clock values
const getIstClock = (): Date => new Date(Date.now() + IST_OFFSET_MS);

const isBookingOpen = (): boolean => {
  const now = getIstClock();
  return (
    now.getUTCHours() * 60 + now.getUTCMinutes() <
    CUT_OFF_TIME_HOUR * 60 + CUT_OFF_TIME_MINUTE
  );
};

// Midnight IST at the start of tomorrow
const getTomorrowDate = (): Date => {
  const now = getIstClock();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - IST_OFFSET_MS
  );
};

// --- CLIENT APIS ---

export const getNextDaySlots = async (_req: Request, res: Response) => {
  try {
    const bookingOpen = isBookingOpen();
    if (!bookingOpen) {
      return res.json({
        success: false,
        message: "Booking is closed for tomorrow. Please try again tomorrow for next day delivery.",
        bookingClosed: true,
      });
    }

    const tomorrow = getTomorrowDate();
    const nextDay = new Date(tomorrow.getTime() + DAY_MS);

    let slots = await DeliverySlot.find({
      date: { $gte: tomorrow, $lt: nextDay },
      isActive: true,
    }).sort({ startTime: 1 });

    // Fallback: If no slots created by admin for tomorrow, provide default morning slots
    if (slots.length === 0) {
      try {
        const defaultSlotsToCreate = [
          { date: tomorrow, startTime: '07:00 AM', endTime: '09:00 AM', maxCapacity: 20, bookedCount: 0, isActive: true },
          { date: tomorrow, startTime: '09:00 AM', endTime: '11:00 AM', maxCapacity: 20, bookedCount: 0, isActive: true }
        ];
        slots = await DeliverySlot.insertMany(defaultSlotsToCreate);
      } catch (e) {
        // In case multiple concurrent requests try to insert default slots simultaneously
        slots = await DeliverySlot.find({
          date: { $gte: tomorrow, $lt: nextDay },
          isActive: true,
        }).sort({ startTime: 1 });
      }
    }

    // Transform to show availability
    const availableSlots = slots.map((slot) => ({
      _id: slot._id,
      timeRange: slot.timeRange || `${slot.startTime} - ${slot.endTime}`,
      available: (slot.bookedCount || 0) < (slot.maxCapacity || 20),
      maxCapacity: slot.maxCapacity || 20,
      bookedCount: slot.bookedCount || 0,
    }));

    return res.json({
      success: true,
      data: availableSlots,
      bookingClosed: false,
      targetDate: tomorrow,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getNextDayProducts = async (_req: Request, res: Response) => {
  try {
    // Determine category based on query if needed, or return all enabled
    const products = await Product.find({
      "nextDay.enabled": true,
      publish: true, // Should still be published globally? Assuming yes
      status: "Active",
    }).select("productName galleryImages price discPrice compareAtPrice mainImage nextDay variations"); // Select relevant fields

    // Map to simplified structure for frontend card
    const mappedProducts = products.map((p) => {
      const firstVariation = p.variations?.[0];
      const price = getTomorrowPrice(p, firstVariation);
      const stock = p.nextDay?.stock || 0;

      return {
        _id: p._id,
        name: p.productName,
        image: p.mainImage || (p.galleryImages && p.galleryImages[0]) || "",
        price: price,
        originalPrice: getTomorrowComparePrice(p, firstVariation),
        stock: stock,
        maxQuantity: 10, // Default max per user?
      };
    });

    return res.json({
      success: true,
      data: mappedProducts,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getNextDayContent = async (_req: Request, res: Response) => {
  try {
    // 1. Fetch all active root categories
    const categories = await Category.find({ status: "Active", parentId: null })
      .sort({ order: 1 })
      .lean();

    // 2. Fetch all products enabled for next day
    const nextDayProducts = await Product.find({
      "nextDay.enabled": true,
      status: "Active",
      publish: true
    })
      .select("productName price discPrice compareAtPrice mainImage galleryImages stock nextDay unit category subcategory variations variationType pack discount totalAllowedQuantity isReturnable shelfLife marketer")
      .lean();

    // 3. Build hierarchy: Category -> Subcategory -> Products
    const enhancedSections = await Promise.all(categories.map(async (cat: any) => {
      // Find subcategories for this category
      const subcategories = await SubCategory.find({ category: cat._id })
        .sort({ order: 1 })
        .lean();

      // Find products for this category
      const catProducts = nextDayProducts.filter(p => p.category?.toString() === cat._id.toString());

      if (catProducts.length === 0) return null;

      const mappedProducts = catProducts.map(p => {
        const sellingPrice = getTomorrowPrice(p, p.variations?.[0]);
        const mrpPrice = getTomorrowComparePrice(p, p.variations?.[0]);
        // The app prices a card from its variations, so they must carry tomorrow's price
        const variations = (p.variations || []).map((v: any) => ({
          ...v,
          price: getTomorrowComparePrice(p, v),
          discPrice: getTomorrowPrice(p, v),
        }));
        const stock = p.nextDay?.stock !== undefined ? p.nextDay.stock : p.stock;

        return {
          ...p,
          variations,
          _id: p._id,
          id: p._id,
          productName: p.productName,
          name: p.productName,
          image: p.mainImage,
          price: sellingPrice,
          discPrice: sellingPrice,
          compareAtPrice: mrpPrice,
          mrp: mrpPrice,
          originalPrice: mrpPrice,
          stock: stock,
          unit: p.unit || p.pack,
          pack: p.pack || p.unit,
          imageUrl: p.mainImage,
          galleryImages: p.galleryImages || []
        };
      });

      return {
        _id: cat._id,
        id: cat._id,
        title: cat.name,
        name: cat.name,
        displayType: "products",
        products: mappedProducts,
        subcategories: subcategories.map(s => ({
          _id: s._id,
          name: s.name,
          image: s.image
        }))
      };
    }));

    return res.json({
      success: true,
      data: enhancedSections.filter(Boolean),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const placeNextDayOrder = async (req: Request, res: Response) => {
  try {
    if (!isBookingOpen()) {
      return res.status(400).json({ success: false, message: "Booking closed for tomorrow" });
    }

    const { items, slotId, paymentMethod = "COD", expectedTotal } = req.body;
    const customerId = (req as any).user?.userId;

    if (!customerId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: "Cart is empty" });
    }

    if (!["COD", "Online"].includes(paymentMethod)) {
      return res.status(400).json({ success: false, message: "Invalid payment method" });
    }
    if (paymentMethod === "Online" && !(await isOnlinePaymentEnabled())) {
      return res.status(400).json({ success: false, message: ONLINE_PAYMENT_DISABLED_MESSAGE });
    }

    const tomorrow = getTomorrowDate();
    const slot = await DeliverySlot.findOne({
      _id: slotId,
      isActive: true,
      date: { $gte: tomorrow, $lt: new Date(tomorrow.getTime() + DAY_MS) },
    });
    if (!slot) return res.status(400).json({ success: false, message: "Please select a valid delivery slot" });

    if (slot.bookedCount >= slot.maxCapacity) {
      return res.status(400).json({ success: false, message: "Slot is full" });
    }

    // Load customer
    const customer = await Customer.findById(customerId);
    if (!customer || customer.status === "Deleted") {
      return res.status(404).json({ success: false, message: "Customer not found" });
    }

    // Deliver to the default saved address, like checkout does
    const savedAddress = await Address.findOne({ customer: customerId })
      .sort({ isDefault: -1, createdAt: -1 })
      .lean();
    const deliveryAddress: any = savedAddress || customer.location;
    if (!deliveryAddress?.address || !deliveryAddress?.city || !deliveryAddress?.pincode) {
      return res.status(400).json({
        success: false,
        message: "Please add a delivery address before booking for tomorrow",
      });
    }

    let subtotal = 0;
    const orderItems = [];
    const sellers = new Set<string>();

    for (const item of items) {
      const quantity = Number(item.quantity);
      if (!Number.isInteger(quantity) || quantity < 1) {
        return res.status(400).json({ success: false, message: "Invalid item quantity" });
      }

      const product: any = await Product.findOne({
        _id: item.product,
        "nextDay.enabled": true,
        status: "Active",
        publish: true,
      }).lean();
      if (!product) {
        return res.status(400).json({
          success: false,
          message: "An item in your cart is no longer available for tomorrow",
        });
      }

      const variations = product.variations || [];
      const variation = item.variantId
        ? variations.find((v: any) => String(v._id) === String(item.variantId))
        : variations[0];
      if (variations.length > 0 && !variation) {
        return res.status(400).json({
          success: false,
          message: `The selected option of "${product.productName}" is no longer available`,
        });
      }

      // Always price on the server; never trust the amount sent by the app
      const price = getTomorrowPrice(product, variation);
      subtotal += price * quantity;

      const sellerId = product.seller || product.sellerId || (product as any).shopId; // Ensure seller ref is populated correctly later
      if (sellerId) sellers.add(sellerId.toString());

      orderItems.push({
        product: product._id,
        productName: product.productName,
        image: product.mainImage || product.galleryImages?.[0] || "",
        price: price,
        quantity,
        unit: product.unit,
        pack: variation?.value || product.pack,
        seller: sellerId
      });
    }

    // Prices may have changed since the page was loaded
    if (expectedTotal !== undefined && Math.abs(Number(expectedTotal) - subtotal) > 0.01) {
      return res.status(409).json({
        success: false,
        message: "Prices have changed. Please review your items and try again.",
      });
    }

    const timestamp = Date.now().toString();
    const random = Math.floor(Math.random() * 1000).toString().padStart(3, "0");
    const orderNumber = `NDO${timestamp}${random}`;

    const newOrder = new NextDayOrder({
      orderNumber,
      customer: customer._id,
      customerName: customer.name,
      customerPhone: customer.phone,
      address: {
        address: deliveryAddress.address,
        city: deliveryAddress.city,
        pincode: deliveryAddress.pincode,
        latitude: deliveryAddress.latitude,
        longitude: deliveryAddress.longitude
      },
      slot: slot._id,
      deliveryDate: slot.date,
      timeRange: slot.timeRange || `${slot.startTime} - ${slot.endTime}`,
      items: orderItems,
      subtotal: subtotal,
      total: subtotal, // Add delivery charges if needed later
      status: "Pending",
      paymentMethod,
      paymentStatus: "Pending",
      sellers: Array.from(sellers)
    });

    await newOrder.save();

    slot.bookedCount += 1;
    await slot.save();

    return res.json({
      success: true,
      message: "Order placed successfully for tomorrow!",
      orderId: newOrder._id
    });

  } catch (error: any) {
    console.error("placeNextDayOrder error:", error);
    return res.status(500).json({ success: false, message: error.message, stack: error.stack });
  }
};

// Customer's own bookings. Abandoned online payments are left out.
export const getMyNextDayOrders = async (req: Request, res: Response) => {
  try {
    const orders = await NextDayOrder.find({
      customer: (req as any).user?.userId,
      $or: [{ paymentMethod: { $ne: "Online" } }, { paymentStatus: "Paid" }],
    })
      .select("orderNumber items deliveryDate timeRange status total paymentMethod paymentStatus address createdAt")
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    return res.json({ success: true, data: orders });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// --- ADMIN APIS ---

export const createDailySlots = async (req: Request, res: Response) => {
  try {
    const { date, slots } = req.body; // slots: [{ startTime, endTime, maxCapacity }]
    const targetDate = new Date(date);

    const createdSlots = [];
    for (const s of slots) {
      const newSlot = await DeliverySlot.create({
        date: targetDate,
        startTime: s.startTime,
        endTime: s.endTime,
        maxCapacity: s.maxCapacity || 20
      });
      createdSlots.push(newSlot);
    }

    return res.json({ success: true, data: createdSlots });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// --- SELLER APIS ---

export const getSellerNextDayOrders = async (req: Request, res: Response) => {
  try {
    const sellerId = (req as any).user?.userId;
    if (!sellerId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    // Give the seller all next day orders that contain at least one of their products
    const orders = await NextDayOrder.find({ sellers: sellerId })
      .populate("slot", "date startTime endTime")
      .sort({ createdAt: -1 })
      .lean();

    // Map orders to show only relevant items for this seller
    const sellerOrders = orders.map((order: any) => {
      const myItems = order.items.filter((item: any) => item.seller?.toString() === sellerId);
      const mySubtotal = myItems.reduce((acc: number, item: any) => acc + (item.price * item.quantity), 0);

      return {
        _id: order._id,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        address: order.address,
        deliveryDate: order.deliveryDate,
        timeRange: order.timeRange,
        status: order.status,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        createdAt: order.createdAt,
        items: myItems,
        subtotal: mySubtotal
      };
    });

    return res.json({ success: true, data: sellerOrders });
  } catch (error: any) {
    console.error("getSellerNextDayOrders error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getSellerNextDayOrderById = async (req: Request, res: Response) => {
  try {
    const sellerId = (req as any).user?.userId;
    const { id } = req.params;

    if (!sellerId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    // Find the order first by either _id or orderNumber
    let orderQuery;
    const mongoose = (await import("mongoose")).default;
    if (mongoose.Types.ObjectId.isValid(id)) {
      orderQuery = { $or: [{ _id: id }, { orderNumber: id }], sellers: sellerId };
    } else {
      orderQuery = { orderNumber: id, sellers: sellerId };
    }

    const NextDayOrder = (await import("../models/NextDayOrder")).default;
    const orderDoc = await NextDayOrder.findOne(orderQuery)
      .populate("slot", "date startTime endTime")
      .lean();

    if (!orderDoc) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    const order = orderDoc as any;

    // Filter items inside order to only include seller's items
    const myItems = order.items.filter((item: any) => item.seller?.toString() === sellerId);

    // Transform into OrderDetail format
    const transformedOrder = {
      id: order._id,
      invoiceNumber: order.orderNumber,
      orderDate: (order as any).createdAt?.toISOString() || order.deliveryDate,
      deliveryDate: order.deliveryDate,
      timeSlot: order.timeRange || "N/A",
      status: order.status,
      customerName: order.customerName || "N/A",
      customerEmail: "N/A", // Email not collected yet
      customerPhone: order.customerPhone || "N/A",
      deliveryBoyName: "N/A",
      deliveryBoyPhone: "N/A",
      items: myItems.map((item: any, idx: number) => ({
        srNo: String(idx + 1),
        product: item.productName || "Unknown Product",
        soldBy: "N/A",
        unit: item.unit || item.pack || "N/A",
        price: item.price,
        tax: 0,
        taxPercent: 0,
        qty: item.quantity,
        subtotal: item.price * item.quantity
      })),
      subtotal: myItems.reduce((acc: number, item: any) => acc + (item.price * item.quantity), 0),
      tax: 0,
      grandTotal: myItems.reduce((acc: number, item: any) => acc + (item.price * item.quantity), 0),
      paymentMethod: order.paymentMethod || "COD",
      paymentStatus: order.paymentStatus || "Pending",
      deliveryAddress: order.address || {}
    };

    return res.json({ success: true, data: transformedOrder });
  } catch (error: any) {
    console.error("getSellerNextDayOrderById error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const updateSellerNextDayOrderStatus = async (req: Request, res: Response) => {
  try {
    const sellerId = (req as any).user?.userId;
    const { id } = req.params;
    const { status } = req.body;

    if (!sellerId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    // Find the order first by either _id or orderNumber
    let orderQuery;
    const mongoose = (await import("mongoose")).default;
    if (mongoose.Types.ObjectId.isValid(id)) {
      orderQuery = { $or: [{ _id: id }, { orderNumber: id }], sellers: sellerId };
    } else {
      orderQuery = { orderNumber: id, sellers: sellerId };
    }

    const NextDayOrder = (await import("../models/NextDayOrder")).default;
    const order = await NextDayOrder.findOne(orderQuery);

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    order.status = status;
    await order.save();

    return res.json({ success: true, data: { id: order._id, status: order.status } });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

