import { Request, Response } from "express";
import Order from "../../../models/Order";
import Product from "../../../models/Product";
import OrderItem from "../../../models/OrderItem";
import Customer from "../../../models/Customer";
import Seller from "../../../models/Seller";
import mongoose from "mongoose";
import { calculateDistance } from "../../../utils/locationHelper";
import { notifySellersOfOrderUpdate } from "../../../services/sellerNotificationService";
import { generateDeliveryOtp } from "../../../services/deliveryOtpService";
import AppSettings from "../../../models/AppSettings";
import { isOnlinePaymentEnabled, ONLINE_PAYMENT_DISABLED_MESSAGE } from "../../../utils/paymentSettings";
import { getRoadDistances } from "../../../services/mapService";
import { Server as SocketIOServer } from "socket.io";
import {
    hasEnteredLowStock,
    sendLowStockNotification,
} from "../../../services/lowStockNotificationService";

// Create a new order
export const createOrder = async (req: Request, res: Response) => {
    let session: mongoose.ClientSession | null = null;
    try {
        // Only start session if we are on a replica set (required for transactions)
        // For simplicity in local dev, we check and fallback if it fails
        try {
            session = await mongoose.startSession();
            session.startTransaction();
        } catch (sessionError) {
            console.warn("MongoDB Transactions not supported or failed to start. Proceeding without transaction.");
            session = null;
        }

        const { items, address, paymentMethod, fees } = req.body;
        const userId = req.user!.userId;

        // Log incoming request for debugging
        console.log("DEBUG: Order creation request:", {
            userId,
            itemsCount: items?.length,
            hasAddress: !!address,
            addressLat: address?.latitude,
            addressLng: address?.longitude,
            paymentMethod,
        });

        if (paymentMethod === "Online" && !(await isOnlinePaymentEnabled())) {
            if (session) await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: ONLINE_PAYMENT_DISABLED_MESSAGE,
            });
        }

        if (!Array.isArray(items) || items.length === 0) {
            if (session) await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "Order must have at least one item",
            });
        }

        if (!address) {
            if (session) await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "Delivery address is required",
            });
        }

        // Defense in depth: checkout must also enforce the single-seller cart
        // rule because API clients can bypass the add-to-cart endpoint.
        const requestedProductIds = items.map((item: any) =>
            item?.product?.id || item?.product?._id
        );
        if (requestedProductIds.some((productId: any) =>
            !productId || !mongoose.Types.ObjectId.isValid(String(productId))
        )) {
            if (session) await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "One or more cart items are invalid.",
            });
        }

        const uniqueProductIds = [...new Set(requestedProductIds.map(String))];
        const checkoutProductsQuery = Product.find({
            _id: { $in: uniqueProductIds },
        }).select("seller");
        if (session) checkoutProductsQuery.session(session);
        const checkoutProducts = await checkoutProductsQuery;

        if (checkoutProducts.length !== uniqueProductIds.length) {
            if (session) await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "One or more products are no longer available.",
            });
        }

        const checkoutSellerIds = new Set(
            checkoutProducts.map(product => product.seller.toString())
        );
        if (checkoutSellerIds.size > 1) {
            if (session) await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "Your cart can contain products from only one seller. Please add the products again.",
            });
        }

        // Validate required address fields
        if (!address.city || (typeof address.city === 'string' && address.city.trim() === '')) {
            if (session) await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "City is required in delivery address",
                details: {
                    receivedCity: address.city,
                    addressObject: address
                }
            });
        }

        if (!address.pincode || (typeof address.pincode === 'string' && address.pincode.trim() === '')) {
            if (session) await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "Pincode is required in delivery address",
                details: {
                    receivedPincode: address.pincode,
                    addressObject: address
                }
            });
        }

        // Fetch customer details
        const customer = await Customer.findById(userId);
        if (!customer || customer.status === "Deleted") {
            if (session) await session.abortTransaction();
            return res.status(404).json({
                success: false,
                message: "Customer not found",
            });
        }

        // Validate delivery address location
        // Handle both string and number types, and check for null/undefined (not truthy, since 0 is valid)
        const deliveryLat = address.latitude != null
            ? (typeof address.latitude === 'number' ? address.latitude : parseFloat(address.latitude))
            : null;
        const deliveryLng = address.longitude != null
            ? (typeof address.longitude === 'number' ? address.longitude : parseFloat(address.longitude))
            : null;

        if (deliveryLat == null || deliveryLng == null || isNaN(deliveryLat) || isNaN(deliveryLng)) {
            if (session) await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "Delivery address location (latitude/longitude) is required",
                details: {
                    receivedLatitude: address.latitude,
                    receivedLongitude: address.longitude,
                    parsedLatitude: deliveryLat,
                    parsedLongitude: deliveryLng,
                }
            });
        }

        // Validate coordinates
        if (deliveryLat < -90 || deliveryLat > 90 || deliveryLng < -180 || deliveryLng > 180) {
            if (session) await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: "Invalid delivery address coordinates",
            });
        }

        // Initialize Order first to get an ID
        const newOrder = new Order({
            customer: new mongoose.Types.ObjectId(userId),
            customerName: customer.name,
            customerEmail: customer.email,
            customerPhone: customer.phone,
            deliveryAddress: {
                address: address.address || address.street || 'N/A',
                city: address.city || 'N/A',
                state: address.state || '',
                pincode: address.pincode || '000000',
                landmark: address.landmark || '',
                latitude: deliveryLat,
                longitude: deliveryLng,
            },
            paymentMethod: paymentMethod || 'COD',
            paymentStatus: 'Pending',
            status: paymentMethod === 'Online' ? 'Pending' : 'Received',
            subtotal: 0,
            tax: 0,
            shipping: fees?.deliveryFee || 0,
            platformFee: fees?.platformFee || 0,
            discount: 0,
            total: 0,
            items: []
        });

        let calculatedSubtotal = 0;
        const orderItemIds: mongoose.Types.ObjectId[] = [];
        const sellerIds = new Set<string>(); // Track unique sellers
        const pendingLowStockAlerts: Array<{
            sellerId: string;
            productId: string;
            productName: string;
            previousStock: number;
            currentStock: number;
            variationId?: string;
            variationName?: string;
        }> = [];

        for (const item of items) {
            const productId = item?.product?.id || item?.product?._id;
            if (!productId) {
                throw new Error("Invalid item structure: product ID is missing.");
            }

            const qty = Number(item.quantity) || 0;
            if (qty <= 0) {
                throw new Error("Invalid item quantity.");
            }

            // Extract variation identifier string if passed as string or object
            const rawVar = item.variant || item.variation;
            let variationValue: string | undefined = undefined;
            if (typeof rawVar === 'string') {
                variationValue = rawVar;
            } else if (rawVar && typeof rawVar === 'object') {
                variationValue = rawVar.name || rawVar.value || rawVar.pack || rawVar.title || (rawVar._id ? String(rawVar._id) : undefined);
            }

            // Fetch product first to verify existence and get human-readable product name
            const checkProduct = await Product.findById(productId);
            if (!checkProduct) {
                throw new Error("One of the items in your cart is no longer available.");
            }

            const productName = checkProduct.productName || item?.product?.name || 'Product';

            let product;
            let stockChange: {
                previousStock: number;
                currentStock: number;
                variationId?: string;
                variationName?: string;
            } | null = null;
            if (checkProduct.variations && checkProduct.variations.length > 0) {
                // Product has variations
                let targetVarIdx = -1;
                if (variationValue) {
                    targetVarIdx = checkProduct.variations.findIndex((v: any) =>
                        (v._id && v._id.toString() === variationValue) ||
                        v.name === variationValue ||
                        v.value === variationValue ||
                        v.title === variationValue ||
                        v.pack === variationValue
                    );
                }

                if (targetVarIdx === -1) {
                    targetVarIdx = 0; // Fallback to first variation if unspecified
                }

                const targetVar = checkProduct.variations[targetVarIdx];
                const availableVarStock = Number(targetVar?.stock) || 0;

                if (availableVarStock < qty) {
                    const varLabel = targetVar?.name || targetVar?.value || targetVar?.pack || '';
                    const fullLabel = varLabel && varLabel.toLowerCase() !== 'variation' && varLabel.toLowerCase() !== 'standard' ? ` (${varLabel})` : '';
                    throw new Error(`"${productName}"${fullLabel} is currently out of stock.`);
                }

                // Decrement variation stock atomically
                const incQuery: any = {};
                incQuery[`variations.${targetVarIdx}.stock`] = -qty;
                if (checkProduct.stock >= qty) {
                    incQuery['stock'] = -qty;
                }

                product = session
                    ? await Product.findOneAndUpdate(
                        { _id: productId, [`variations.${targetVarIdx}.stock`]: { $gte: qty } },
                        { $inc: incQuery },
                        { session, new: true }
                    )
                    : await Product.findOneAndUpdate(
                        { _id: productId, [`variations.${targetVarIdx}.stock`]: { $gte: qty } },
                        { $inc: incQuery },
                        { new: true }
                    );

                stockChange = {
                    previousStock: availableVarStock,
                    currentStock: availableVarStock - qty,
                    variationId: targetVar?._id?.toString(),
                    variationName: targetVar?.name || targetVar?.value || targetVar?.title || targetVar?.pack,
                };
            } else {
                // No variations - check top-level stock
                if (checkProduct.stock < qty) {
                    throw new Error(`"${productName}" is currently out of stock.`);
                }

                product = session
                    ? await Product.findOneAndUpdate(
                        { _id: productId, stock: { $gte: qty } },
                        { $inc: { stock: -qty } },
                        { session, new: true }
                    )
                    : await Product.findOneAndUpdate(
                        { _id: productId, stock: { $gte: qty } },
                        { $inc: { stock: -qty } },
                        { new: true }
                    );

                stockChange = {
                    previousStock: Number(checkProduct.stock) || 0,
                    currentStock: (Number(checkProduct.stock) || 0) - qty,
                };
            }

            if (!product) {
                throw new Error(`"${productName}" is currently out of stock or being purchased by another customer.`);
            }

            // Track seller IDs to validate location
            if (product.seller) {
                sellerIds.add(product.seller.toString());

                if (
                    stockChange &&
                    hasEnteredLowStock(
                        stockChange.previousStock,
                        stockChange.currentStock,
                    )
                ) {
                    pendingLowStockAlerts.push({
                        sellerId: product.seller.toString(),
                        productId: product._id.toString(),
                        productName,
                        ...stockChange,
                    });
                }
            }

            // Determine the price based on variation and discounts
            let selectedVariation;
            if (variationValue && product.variations) {
                selectedVariation = product.variations.find((v: any) =>
                    (v._id && v._id.toString() === variationValue) ||
                    v.name === variationValue ||
                    v.value === variationValue ||
                    v.title === variationValue ||
                    v.pack === variationValue
                );
            }
            if (!selectedVariation && product.variations && product.variations.length > 0) {
                // Fallback to first if no variation spec or not found (consistent with stock fallback)
                selectedVariation = product.variations[0];
            }

            const itemPrice = (selectedVariation?.discPrice && selectedVariation.discPrice > 0)
                ? selectedVariation.discPrice
                : (product.discPrice && product.discPrice > 0)
                    ? product.discPrice
                    : (selectedVariation?.price || product.price || 0);
            const itemTotal = itemPrice * qty;
            calculatedSubtotal += itemTotal;

            // Create OrderItem
            const newOrderItemData = {
                order: newOrder._id,
                product: product._id,
                seller: product.seller,
                productName: product.productName,
                productImage: product.mainImage,
                sku: product.sku,
                unitPrice: itemPrice,
                quantity: qty,
                total: itemTotal,
                variation: variationValue,
                status: 'Pending'
            };

            const newOrderItem = new OrderItem(newOrderItemData);
            if (session) {
                await newOrderItem.save({ session });
            } else {
                await newOrderItem.save();
            }
            orderItemIds.push(newOrderItem._id as mongoose.Types.ObjectId);
        }

        // Validate all sellers can deliver to user's location
        if (sellerIds.size > 0) {
            const uniqueSellerIds = Array.from(sellerIds).map(id => new mongoose.Types.ObjectId(id));

            // Find sellers and check if user is within their service radius
            const sellers = await Seller.find({
                _id: { $in: uniqueSellerIds },
                status: "Approved",
                "location.coordinates": { $exists: true, $ne: null },
            });

            if (sellers.length < uniqueSellerIds.length) {
                if (session) await session.abortTransaction();
                return res.status(403).json({
                    success: false,
                    message: "One or more items in your order are from sellers outside your delivery area or currently unavailable.",
                });
            }
            // Check each seller can deliver to user's location
            for (const seller of sellers) {
                if (!seller.location || !seller.location.coordinates) {
                    if (session) await session.abortTransaction();
                    return res.status(403).json({
                        success: false,
                        message: `Seller ${seller.storeName} does not have a valid location. Order cannot be placed.`,
                    });
                }

                const sellerLng = seller.location.coordinates[0];
                const sellerLat = seller.location.coordinates[1];
                const distance = calculateDistance(deliveryLat, deliveryLng, sellerLat, sellerLng);
                const serviceRadius = seller.serviceRadiusKm || 10;

                if (distance > serviceRadius) {
                    if (session) await session.abortTransaction();
                    return res.status(403).json({
                        success: false,
                        message: `Your delivery address is ${distance.toFixed(2)} km away from ${seller.storeName}. They only deliver within ${serviceRadius} km. Please select products from sellers in your area.`,
                    });
                }
            }
        }

        // Apply server-authoritative fees from AppSettings (never trust client amounts)
        const appSettings = await AppSettings.getSettings();
        let platformFee = Number(appSettings?.platformFee) || 0;
        let deliveryFee = Number(fees?.deliveryFee) || 0;
        let deliveryDistanceKm = 0;

        // --- Distance-Based Delivery Charge Calculation ---
        try {
            const settings = appSettings;
            const freeDeliveryThreshold = settings?.freeDeliveryThreshold || 0;

            // Check for Free Delivery eligibility first
            if (freeDeliveryThreshold > 0 && calculatedSubtotal >= freeDeliveryThreshold) {
                deliveryFee = 0;
            }
            // Only recalculate if enabled in settings (and not free delivery)
            else if (settings && settings.deliveryConfig?.isDistanceBased === true) {
                const config = settings.deliveryConfig;

                // Collect seller locations
                const sellerLocations: { lat: number; lng: number }[] = [];
                const uniqueSellerIds = Array.from(sellerIds).map(id => new mongoose.Types.ObjectId(id));
                const sellers = await Seller.find({ _id: { $in: uniqueSellerIds } }).select('location storeName');

                sellers.forEach(seller => {
                    let lat, lng;
                    if (seller.location?.coordinates?.length === 2) {
                        lng = seller.location.coordinates[0];
                        lat = seller.location.coordinates[1];
                    } else if (seller.location?.latitude && seller.location?.longitude) {
                        lat = seller.location.latitude;
                        lng = seller.location.longitude;
                    }

                    if (lat && lng) {
                        sellerLocations.push({ lat, lng });
                    }
                });

                if (sellerLocations.length > 0 && deliveryLat && deliveryLng) {
                    // Get distances (Road or Air based on API Key presence)
                    const distances = await getRoadDistances(
                        sellerLocations,
                        { lat: deliveryLat, lng: deliveryLng },
                        config.googleMapsKey
                    );

                    // Take the maximum distance (furthest seller)
                    deliveryDistanceKm = Math.max(...distances);

                    // Calculate Fee
                    // Formula: BaseCharge + (Max(0, Distance - BaseDistance) * KmRate)
                    const extraKm = Math.max(0, deliveryDistanceKm - config.baseDistance);
                    const calculatedDeliveryFee = config.baseCharge + (extraKm * config.kmRate);

                    // Override the delivery fee
                    deliveryFee = Math.ceil(calculatedDeliveryFee);

                    console.log(`DEBUG: Distance Calculation: MaxDistance=${deliveryDistanceKm}km, Fee=${deliveryFee} (Base: ${config.baseCharge}, Rate: ${config.kmRate}/km)`);
                }
            }
        } catch (calcError) {
            console.error("Error calculating distance-based delivery fee:", calcError);
            // Fallback to provided fee or 0
        }

        const finalTotal = calculatedSubtotal + platformFee + deliveryFee;

        // Update Order with calculated values and items
        newOrder.subtotal = Number(calculatedSubtotal.toFixed(2));
        newOrder.total = Number(finalTotal.toFixed(2));
        newOrder.items = orderItemIds;
        newOrder.shipping = deliveryFee; // Update with calculated fee
        newOrder.deliveryDistanceKm = deliveryDistanceKm; // Store distance for commission calc


        if (session) {
            await newOrder.save({ session });
            await session.commitTransaction();
        } else {
            // Validate before saving to catch errors with details
            const validationError = newOrder.validateSync();
            if (validationError) {
                console.error("DEBUG: Order Validation Error:", validationError.errors);
                throw validationError;
            }
            await newOrder.save();
        }

        await Promise.allSettled(
            pendingLowStockAlerts.map(alert => sendLowStockNotification(alert)),
        );


        // Notify sellers and customer after the order is committed. Push delivery must not
        // depend on a live Socket.IO instance.
        try {
            const io: SocketIOServer = (req.app.get("io") as SocketIOServer);
            const savedOrderResult = await Order.findById(newOrder._id).lean();
            if (savedOrderResult && !Array.isArray(savedOrderResult)) {
                const savedOrder = savedOrderResult;

                if (savedOrder.status !== 'Pending') {
                    const orderItems = await OrderItem.find({ order: savedOrder._id });
                    const orderWithItems = { ...savedOrder, items: orderItems };

                    if (io) {
                        await notifySellersOfOrderUpdate(io, orderWithItems, 'NEW_ORDER');
                    }

                    try {
                        const { sendNewOrderNotification, sendOrderStatusNotification } = await import('../../../services/notificationService');
                        const sellerIdsInOrder = [...new Set(orderItems.map((i: any) => i.seller?.toString()).filter((id: any) => id))];
                        for (const sellerId of sellerIdsInOrder) {
                            await sendNewOrderNotification(sellerId as string, String(savedOrder._id), savedOrder.orderNumber, savedOrder.total);
                        }

                        // Send push notification to customer confirming order placed
                        await sendOrderStatusNotification(
                            (savedOrder as any).orderNumber,
                            String((savedOrder as any)._id),
                            String((savedOrder as any).customer),
                            'Received',
                            (savedOrder as any).total
                        );
                    } catch (pushErr) {
                        console.error("Error sending push notifications for new order:", pushErr);
                    }
                }
            }
        } catch (notificationError) {
            console.error("Error notifying parties for new order:", notificationError);
        }

        return res.status(201).json({
            success: true,
            message: "Order placed successfully",
            data: newOrder,
        });

    } catch (error: any) {
        if (session) {
            try {
                await session.abortTransaction();
            } catch (abortError) {
                console.error("Error aborting transaction:", abortError);
            }
        }

        console.error("DEBUG: Order Creation Error Detail:", {
            message: error.message,
            name: error.name,
            errors: error.errors ? Object.keys(error.errors).map(key => ({
                field: key,
                message: error.errors[key].message,
                value: error.errors[key].value
            })) : undefined,
            stack: error.stack,
            body: req.body
        });

        // Clean user-friendly message without 'Error creating order.' prefix
        let userMessage = error.message || "Unable to place order. Please try again.";
        if (error.name === 'ValidationError') {
            const fields = Object.keys(error.errors || {}).join(', ');
            userMessage = `Please check required fields (${fields}) and try again.`;
        }

        return res.status(400).json({
            success: false,
            message: userMessage,
            error: error.message,
            developerError: {
                message: error.message,
                name: error.name,
                stack: error.stack,
                details: error.errors
            }
        });
    } finally {
        if (session) session.endSession();
    }
};

// Get authenticated customer's orders
export const getMyOrders = async (req: Request, res: Response) => {
    try {
        const userId = req.user!.userId;
        const { status, page = 1, limit = 10 } = req.query;

        const query: any = { customer: userId };

        if (status) {
            query.status = status; // Note: Model field is 'status', not 'orderStatus'
        }

        const skip = (Number(page) - 1) * Number(limit);

        const orders = await Order.find(query)
            .populate({
                path: 'items',
                populate: { path: 'product', select: 'productName mainImage price' }
            })
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(Number(limit));

        const total = await Order.countDocuments(query);

        // Transform orders to match frontend Order type
        const transformedOrders = orders.map(order => {
            const orderObj = order.toObject();
            return {
                ...orderObj,
                id: orderObj._id.toString(),
                totalItems: Array.isArray(orderObj.items) ? orderObj.items.length : 0,
                totalAmount: orderObj.total,
                fees: {
                    platformFee: orderObj.platformFee || 0,
                    deliveryFee: orderObj.shipping || 0
                },
                // Keep original fields for backward compatibility
                subtotal: orderObj.subtotal,
                address: orderObj.deliveryAddress
            };
        });

        return res.status(200).json({
            success: true,
            data: transformedOrders,
            pagination: {
                page: Number(page),
                limit: Number(limit),
                total,
                pages: Math.ceil(total / Number(limit)),
            },
        });
    } catch (error: any) {
        return res.status(500).json({
            success: false,
            message: "Error fetching orders",
            error: error.message,
        });
    }
};

// Get single order details
export const getOrderById = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const userId = req.user!.userId;

        // Find order and ensure it belongs to the user
        const order = await Order.findOne({ _id: id, customer: userId })
            .populate({
                path: 'items',
                populate: [
                    { path: 'product', select: 'productName mainImage pack manufacturer price' },
                    { path: 'seller', select: 'storeName location phone fssaiLicNo' }
                ]
            })
            .populate('deliveryBoy', 'name mobile profileImage vehicleNumber');

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found",
            });
        }

        // Get customer's permanent delivery OTP
        const customer = await Customer.findById(userId).select('deliveryOtp');
        const deliveryOtp = customer?.deliveryOtp;

        // Transform order to match frontend Order type
        const orderObj = order.toObject();
        const transformedOrder = {
            ...orderObj,
            id: orderObj._id.toString(),
            totalItems: Array.isArray(orderObj.items) ? orderObj.items.length : 0,
            totalAmount: orderObj.total,
            fees: {
                platformFee: orderObj.platformFee || 0,
                deliveryFee: orderObj.shipping || 0
            },
            // Keep original fields for backward compatibility
            subtotal: orderObj.subtotal,
            address: orderObj.deliveryAddress,
            // Include invoice enabled flag
            invoiceEnabled: orderObj.invoiceEnabled || false,
            // Include customer's permanent delivery OTP
            deliveryOtp,
            // Map deliveryBoy to deliveryPartner for frontend
            deliveryPartner: orderObj.deliveryBoy
        };

        return res.status(200).json({
            success: true,
            data: transformedOrder,
        });
    } catch (error: any) {
        return res.status(500).json({
            success: false,
            message: "Error fetching order detail",
            error: error.message,
        });
    }
};

/**
 * Refresh Delivery OTP
 */
export const refreshDeliveryOtp = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const userId = req.user!.userId;

        const order = await Order.findOne({ _id: id, customer: userId });
        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        if (order.status === 'Delivered') {
            return res.status(400).json({ success: false, message: "Order is already delivered" });
        }

        // Generate and send new OTP
        const result = await generateDeliveryOtp(id);

        // Emit socket event if needed (customer room)
        const io = (req.app as any).get("io");
        if (io) {
            io.to(`order-${id}`).emit('delivery-otp-refreshed', {
                orderId: id,
                deliveryOtp: order.deliveryOtp, // The service saves it to the order
                expiresAt: order.deliveryOtpExpiresAt
            });
        }

        return res.status(200).json(result);
    } catch (error: any) {
        console.error('Error refreshing delivery OTP:', error);
        return res.status(500).json({
            success: false,
            message: "Failed to refresh delivery OTP",
            error: error.message
        });
    }
};

// Cancel Order
export const cancelOrder = async (req: Request, res: Response) => {
    let session: mongoose.ClientSession | null = null;
    try {
        const { id } = req.params;
        const { reason } = req.body;
        const userId = req.user!.userId;

        if (!reason) {
            return res.status(400).json({ success: false, message: "Cancellation reason is required" });
        }

        // Only start session if we are on a replica set (required for transactions)
        try {
            session = await mongoose.startSession();
            session.startTransaction();
        } catch (sessionError) {
            console.warn("MongoDB Transactions not supported or failed to start. Proceeding without transaction.");
            session = null;
        }

        const order = session
            ? await Order.findOne({ _id: id, customer: userId }).session(session)
            : await Order.findOne({ _id: id, customer: userId });

        if (!order) {
            if (session) await session.abortTransaction();
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        if (['Delivered', 'Cancelled', 'Returned', 'Rejected', 'Out for Delivery', 'Shipped'].includes(order.status)) {
            if (session) await session.abortTransaction();
            return res.status(400).json({
                success: false,
                message: `Order cannot be cancelled as it is already ${order.status}`
            });
        }

        // Restore stock
        for (const item of order.items) {
            const orderItem = session
                ? await OrderItem.findById(item).session(session)
                : await OrderItem.findById(item);

            if (orderItem) {
                const product = session
                    ? await Product.findById(orderItem.product).session(session)
                    : await Product.findById(orderItem.product);

                if (product) {
                    // Check if it was a variation
                    if (orderItem.variation) {
                        // Try to find matching variation
                        const variationIndex = product.variations?.findIndex((v: any) =>
                            v.name === orderItem.variation ||
                            v.value === orderItem.variation ||
                            v.title === orderItem.variation ||
                            v.pack === orderItem.variation
                        );

                        if (variationIndex !== undefined && variationIndex !== -1 && product.variations) {
                            product.variations[variationIndex].stock += orderItem.quantity;
                        } else if (product.variations && product.variations.length > 0) {
                            // Fallback to first variation if specific one not found (should be rare)
                            product.variations[0].stock += orderItem.quantity;
                        }
                    }

                    // Helper: also increment main stock if variations are just attributes or if simple product
                    product.stock += orderItem.quantity;
                    if (session) {
                        await product.save({ session });
                    } else {
                        await product.save();
                    }
                }

                orderItem.status = 'Cancelled';
                if (session) {
                    await orderItem.save({ session });
                } else {
                    await orderItem.save();
                }
            }
        }

            order.status = 'Cancelled';
        order.cancellationReason = reason;
        order.cancelledAt = new Date();
        order.cancelledBy = new mongoose.Types.ObjectId(userId); // Use Customer ID as canceller

        if (session) {
            await order.save({ session });
            await session.commitTransaction();
        } else {
            await order.save();
        }

        // Process refund if online order was already paid
        if (order.paymentMethod === 'Online' && order.paymentStatus === 'Paid') {
            try {
                const { processRefund } = await import('../../../services/paymentService');
                await processRefund(order._id.toString(), undefined, reason);
                console.log(`Auto-refund initiated for cancelled order ${order.orderNumber}`);
            } catch (refundError) {
                console.error("Error processing auto-refund for cancelled order:", refundError);
            }
        }

        // Notify
        try {
            const io = (req.app as any).get("io");
            if (io) {
                await notifySellersOfOrderUpdate(io, order, 'ORDER_CANCELLED');

                // Notify delivery boy if assigned
                if (order.deliveryBoy) {
                    // Update delivery status to Failed since order is cancelled
                    // We do this in background to not block response
                    Order.findByIdAndUpdate(order._id, { deliveryBoyStatus: 'Failed' }).exec();

                    // Notify the specific delivery boy
                    const deliveryBoyId = order.deliveryBoy.toString();
                    io.to(`delivery-${deliveryBoyId}`).emit('order-cancelled', {
                        orderId: order._id,
                        orderNumber: order.orderNumber,
                        message: "Order has been cancelled by the customer"
                    });

                    console.log(`Notification sent to delivery boy ${deliveryBoyId} for cancelled order ${order.orderNumber}`);
                }

                // Emit to order room for real-time updates on tracking screen
                io.to(`order-${order._id}`).emit('order-cancelled', {
                    orderId: order._id,
                    status: 'Cancelled',
                    message: "Order has been cancelled"
                });

                // Push Notification to sellers
                try {
                    const { sendNotification } = await import('../../../services/notificationService');
                    const orderAny = order as any;
                    const sellerIdsInOrder = [...new Set(orderAny.items.map((i: any) => i.seller?.toString()).filter((id: any) => id))];
                    for (const sellerId of sellerIdsInOrder) {
                        await sendNotification("Seller", sellerId as string, "Order Cancelled", `${orderAny.customerName} cancelled order #${orderAny.orderNumber}.`, {
                            type: "Order",
                            idempotencyKey: `cancel_${orderAny._id}_${sellerId}`
                        });
                    }

                    // Push to Customer (Confirmation)
                    const { sendOrderStatusNotification } = await import('../../../services/notificationService');
                    await sendOrderStatusNotification(orderAny.orderNumber, orderAny._id.toString(), orderAny.customer.toString(), 'Cancelled', orderAny.total);

                } catch (pushErr) {
                    console.error("Error sending cancellation push:", pushErr);
                }
            }
        } catch (err) {
            console.error("Notification error:", err);
        }

        return res.status(200).json({
            success: true,
            message: "Order cancelled successfully",
            data: {
                id: order._id,
                status: order.status,
                cancelledAt: order.cancelledAt
            }
        });

    } catch (error: any) {
        if (session) {
            try {
                await session.abortTransaction();
            } catch (e) { }
        }
        console.error('Error cancelling order:', error);
        return res.status(500).json({
            success: false,
            message: "Failed to cancel order",
            error: error.message
        });
    } finally {
        if (session) session.endSession();
    }
};

// Update Order Notes (Instructions/Special Requests)
export const updateOrderNotes = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { deliveryInstructions, specialRequests } = req.body;
        const userId = req.user!.userId;

        const order = await Order.findOne({ _id: id, customer: userId });

        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        if (['Delivered', 'Cancelled', 'Returned'].includes(order.status)) {
            return res.status(400).json({
                success: false,
                message: `Cannot update notes for ${order.status} order`
            });
        }

        if (deliveryInstructions !== undefined) order.deliveryInstructions = deliveryInstructions;
        if (specialRequests !== undefined) order.specialRequests = specialRequests;

        await order.save();

        return res.status(200).json({
            success: true,
            message: "Order notes updated",
            data: {
                deliveryInstructions: order.deliveryInstructions,
                specialRequests: order.specialRequests
            }
        });
    } catch (error: any) {
        console.error('Error updating order notes:', error);
        return res.status(500).json({
            success: false,
            message: "Failed to update order notes",
            error: error.message
        });
    }
};
