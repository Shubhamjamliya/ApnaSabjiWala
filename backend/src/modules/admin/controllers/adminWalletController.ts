import { Request, Response } from 'express';
import mongoose from 'mongoose';
import Commission from '../../../models/Commission';
import WalletTransaction from '../../../models/WalletTransaction';
import WithdrawRequest from '../../../models/WithdrawRequest';
import Seller from '../../../models/Seller';
import Delivery from '../../../models/Delivery';
import { asyncHandler } from '../../../utils/asyncHandler';
import { approveWithdrawal, rejectWithdrawal, completeWithdrawal } from './adminWithdrawalController';

/**
 * Get Financial Dashboard Stats
 */
/**
 * Get Financial Dashboard Stats
 */
export const getFinancialDashboard = asyncHandler(async (_req: Request, res: Response) => {
    // 1. Total Platform Earnings (GMV - Gross Merchandise Value)
    // Sum of 'total' from Order collection (Successful orders only ideally, but 'Received'/'Pending' etc also count as revenue booked)
    // Excluding Cancelled/Rejected/Returned for net GMV? User didn't specify, but usually GMV excludes cancelled.
    // User said "add 100rs... to total plateform earning" for a new order. So implies all new orders count.
    const totalGMVResult = await mongoose.model('Order').aggregate([
        { $match: { status: { $nin: ["Cancelled", "Cancelled by Seller", "Rejected", "Returned"] } } },
        { $group: { _id: null, total: { $sum: '$total' } } }
    ]);
    const totalGMV = totalGMVResult.length > 0 ? totalGMVResult[0].total : 0;

    // 2. Total Admin Earnings
    // Formula: SellerCommissions + OrderFees (Platform+Shipping) - DeliveryCommissions

    // A. Seller Commissions (The 10% part)
    const sellerCommResult = await Commission.aggregate([
        { $match: { type: 'SELLER', status: { $ne: 'Cancelled' } } },
        { $group: { _id: null, total: { $sum: '$commissionAmount' } } }
    ]);
    const sellerCommissions = sellerCommResult.length > 0 ? sellerCommResult[0].total : 0;

    // B. Delivery Commissions (The part paid to delivery boy)
    const deliveryCommResult = await Commission.aggregate([
        { $match: { type: 'DELIVERY_BOY', status: { $ne: 'Cancelled' } } },
        { $group: { _id: null, total: { $sum: '$commissionAmount' } } }
    ]);
    const deliveryCommissions = deliveryCommResult.length > 0 ? deliveryCommResult[0].total : 0;

    // C. Order Fees (Platform Fee + Shipping Charge)
    const orderFeesResult = await mongoose.model('Order').aggregate([
        { $match: { status: { $nin: ["Cancelled", "Cancelled by Seller", "Rejected", "Returned"] } } },
        { $group: { _id: null, total: { $sum: { $add: ['$platformFee', '$shipping'] } } } }
    ]);
    const orderFees = orderFeesResult.length > 0 ? orderFeesResult[0].total : 0;

    // Calculation: (SellerComm + PlatformFee + Shipping) - DeliveryComm
    // This effectively gives: SellerComm + PlatformFee + (Shipping - DeliveryComm) -> where (Shipping-DeliveryComm) is Base Charge
    const totalAdminEarnings = sellerCommissions + orderFees - deliveryCommissions;

    // Calculate Total Completed Withdrawals (Outflow)
    const withdrawalResult = await WithdrawRequest.aggregate([
        { $match: { status: 'Completed' } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);
    const totalWithdrawals = withdrawalResult.length > 0 ? withdrawalResult[0].total : 0;

    // Current Platform Balance = Total Inflow (GMV) - Total Outflow (Withdrawals)
    const currentAccountBalance = totalGMV - totalWithdrawals;

    // 3. Total Seller Wallet Pending Payouts -> Sum of Seller Balances
    const sellerBalanceResult = await mongoose.model('Seller').aggregate([
        { $match: {} }, // All sellers
        { $group: { _id: null, total: { $sum: '$balance' } } }
    ]);
    const sellerPendingPayouts = sellerBalanceResult.length > 0 ? sellerBalanceResult[0].total : 0;

    // 4. Total Delivery Boy Wallet Pending Payouts -> Sum of Delivery Balances
    const deliveryBalanceResult = await mongoose.model('Delivery').aggregate([
        { $match: {} }, // All delivery boys
        { $group: { _id: null, total: { $sum: '$balance' } } }
    ]);
    const deliveryPendingPayouts = deliveryBalanceResult.length > 0 ? deliveryBalanceResult[0].total : 0;

    return res.status(200).json({
        success: true,
        data: {
            totalGMV,
            currentAccountBalance,
            totalAdminEarnings,
            sellerPendingPayouts,
            deliveryPendingPayouts,
            // Legacy field just in case
            pendingWithdrawalsCount: await WithdrawRequest.countDocuments({ status: 'Pending' })
        }
    });
});

/**
 * Get Admin Earnings (Commissions List)
 */
export const getAdminEarnings = asyncHandler(async (req: Request, res: Response) => {
    const { page = 1, limit = 20, status, dateFrom, dateTo } = req.query;

    const query: any = {};
    if (status) query.status = status;
    if (dateFrom || dateTo) {
        query.createdAt = {};
        if (dateFrom) query.createdAt.$gte = new Date(dateFrom as string);
        if (dateTo) query.createdAt.$lte = new Date(dateTo as string);
    }

    const skip = (Number(page) - 1) * Number(limit);

    const earnings = await Commission.find(query)
        .populate('order', 'orderNumber')
        .populate('seller', 'storeName sellerName')
        .populate('deliveryBoy', 'name mobile')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit));

    const total = await Commission.countDocuments(query);

    // Format data for frontend
    const formattedEarnings = earnings.map(e => {
        let sourceName = 'Unknown';
        if (e.type === 'SELLER' && e.seller) {
            sourceName = (e.seller as any).storeName || (e.seller as any).sellerName;
        } else if (e.type === 'DELIVERY_BOY' && e.deliveryBoy) {
            sourceName = (e.deliveryBoy as any).name;
        }

        return {
            id: e._id,
            source: sourceName,
            sourceType: e.type,
            amount: e.commissionAmount,
            date: e.createdAt,
            status: e.status,
            description: `Order #${(e.order as any)?.orderNumber || 'Unknown'}`,
            orderId: (e.order as any)?._id
        };
    });

    return res.status(200).json({
        success: true,
        data: formattedEarnings,
        pagination: {
            page: Number(page),
            limit: Number(limit),
            total,
            pages: Math.ceil(total / Number(limit))
        }
    });
});

/**
 * Get All Wallet Transactions (Sellers & Delivery Boys)
 */
export const getWalletTransactions = asyncHandler(async (req: Request, res: Response) => {
    const { page = 1, limit = 20, type, userType, userId, search, startDate, endDate } = req.query;

    const query: any = { status: { $ne: 'Failed' } };
    if (type) query.type = type;
    if (userType) query.userType = userType;
    if (userId && mongoose.Types.ObjectId.isValid(userId as string)) {
        query.userId = userId;
    }

    // Date range filter
    if (startDate || endDate) {
        query.createdAt = {};
        if (startDate) {
            query.createdAt.$gte = new Date(startDate as string);
        }
        if (endDate) {
            const end = new Date(endDate as string);
            end.setHours(23, 59, 59, 999);
            query.createdAt.$lte = end;
        }
    }

    // Search filter
    if (search) {
        query.description = { $regex: search, $options: 'i' };
    }

    // Search handling not fully implemented for cross-collection ref

    const skip = (Number(page) - 1) * Number(limit);

    console.log("Wallet transactions query:", query);
    const transactions = await WalletTransaction.find(query)
        .populate({
            path: 'userId', // This will populate based on refPath 'userType'
            select: 'name firstName lastName storeName sellerName mobile email'
        })
        .populate('relatedOrder', 'orderNumber')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit));

    const total = await WalletTransaction.countDocuments(query);
    console.log(`Found ${transactions.length} transactions out of ${total} total.`);

    // Format transactions to ensure user name is accessible
    const formattedTransactions = transactions.map((t: any) => {
        let userName = 'Unknown';
        if (t.userId) {
            if (t.userType === 'SELLER') {
                userName = t.userId.storeName || t.userId.sellerName;
            } else {
                userName = t.userId.name || t.userId.firstName + ' ' + t.userId.lastName;
            }
        }

        return {
            _id: t._id,
            type: t.type,
            userType: t.userType,
            userName: userName,
            userId: t.userId?._id,
            amount: t.amount,
            description: t.description,
            status: t.status,
            createdAt: t.createdAt,
            reference: t.reference,
            relatedOrder: t.relatedOrder ? { orderNumber: t.relatedOrder.orderNumber } : undefined
        };
    });

    return res.status(200).json({
        success: true,
        data: formattedTransactions,
        pagination: {
            page: Number(page),
            limit: Number(limit),
            total,
            pages: Math.ceil(total / Number(limit))
        }
    });
});

/**
 * Process Withdrawal Wrapper (to match frontend service expectation)
 */
export const processWithdrawalWrapper = asyncHandler(async (req: Request, res: Response) => {
    const { requestId, action, remark, transactionReference } = req.body;

    if (!requestId || !action) {
        return res.status(400).json({
            success: false,
            message: 'Request ID and action are required'
        });
    }

    // Mock the params for the existing controllers
    req.params.id = requestId;

    if (action === 'Approve') {
        return approveWithdrawal(req, res);
    } else if (action === 'Reject') {
        req.body.remarks = remark; // Map 'remark' to 'remarks'
        return rejectWithdrawal(req, res);
    } else if (action === 'Complete') {
        if (!transactionReference) {
            return res.status(400).json({
                success: false,
                message: 'Transaction reference is required for completion'
            });
        }
        req.body.transactionReference = transactionReference;
        return completeWithdrawal(req, res);
    } else {
        return res.status(400).json({
            success: false,
            message: 'Invalid action. Must be "Approve", "Reject", or "Complete"'
        });
    }
});

/**
 * Add Fund Transfer to Seller
 */
export const addSellerFundTransfer = asyncHandler(async (req: Request, res: Response) => {
    const { sellerId, amount, type, description } = req.body;

    if (!sellerId || !amount || !type) {
        return res.status(400).json({
            success: false,
            message: 'Seller ID, amount and transfer type are required'
        });
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const seller = await mongoose.model('Seller').findById(sellerId).session(session);
        if (!seller) {
            await session.abortTransaction();
            session.endSession();
            return res.status(404).json({
                success: false,
                message: 'Seller not found'
            });
        }

        // 1. Update Seller Balance Logic
        if (type === 'Credit') {
            seller.balance += Number(amount);
        } else if (type === 'Debit') {
            // Check if sufficient balance
            if (seller.balance < amount) {
                await session.abortTransaction();
                session.endSession();
                return res.status(400).json({
                    success: false,
                    message: 'Insufficient seller balance for debit'
                });
            }
            seller.balance -= Number(amount);
        }

        // 2. Create Wallet Transaction
        const transaction = await WalletTransaction.create([{
            userId: sellerId,
            userType: 'SELLER',
            amount: Number(amount),
            type: type, // 'Credit' or 'Debit'
            description: description || `Admin Manual Transfer`,
            status: 'Completed',
            reference: `MANUAL-${Date.now()}`
        }], { session });

        await seller.save({ session });

        await session.commitTransaction();
        session.endSession();

        return res.status(201).json({
            success: true,
            message: 'Fund transfer successful',
            data: transaction[0]
        });
    } catch (error: any) {
        await session.abortTransaction();
        session.endSession();
        console.error('Error in fund transfer:', error);
        return res.status(500).json({
            success: false,
            message: 'Error processing fund transfer',
            error: error.message
        });
    }
});

/**
 * Add Fund Transfer to Delivery Boy
 */
export const addDeliveryFundTransfer = asyncHandler(async (req: Request, res: Response) => {
    const { deliveryBoyId, amount, type, description } = req.body;

    if (!deliveryBoyId || !amount || !type) {
        return res.status(400).json({
            success: false,
            message: 'Delivery boy ID, amount and transfer type are required'
        });
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const deliveryBoy = await mongoose.model('Delivery').findById(deliveryBoyId).session(session);
        if (!deliveryBoy) {
            await session.abortTransaction();
            session.endSession();
            return res.status(404).json({
                success: false,
                message: 'Delivery boy not found'
            });
        }

        // 1. Update Delivery Boy Balance Logic
        if (type === 'Credit') {
            deliveryBoy.balance += Number(amount);
        } else if (type === 'Debit') {
            // Check if sufficient balance
            if (deliveryBoy.balance < amount) {
                await session.abortTransaction();
                session.endSession();
                return res.status(400).json({
                    success: false,
                    message: 'Insufficient delivery boy balance for debit'
                });
            }
            deliveryBoy.balance -= Number(amount);
        }

        // 2. Create Wallet Transaction
        const transaction = await WalletTransaction.create([{
            userId: deliveryBoyId,
            userType: 'DELIVERY_BOY',
            amount: Number(amount),
            type: type, // 'Credit' or 'Debit'
            description: description || `Admin Manual Transfer`,
            status: 'Completed',
            reference: `MANUAL-DB-${Date.now()}`
        }], { session });

        await deliveryBoy.save({ session });

        await session.commitTransaction();
        session.endSession();

        return res.status(201).json({
            success: true,
            message: 'Fund transfer successful',
            data: transaction[0]
        });
    } catch (error: any) {
        await session.abortTransaction();
        session.endSession();
        console.error('Error in fund transfer:', error);
        return res.status(500).json({
            success: false,
            message: 'Error processing fund transfer',
            error: error.message
        });
    }
});


/**
 * Net effect a wallet transaction has on the user's balance.
 * Completed credits add to the balance; pending/completed debits are deducted
 * up front (withdrawal holds); failed transactions have no effect.
 */
const balanceEffect = (t: { type: string; status: string; amount: number }): number => {
    if (t.type === 'Credit') return t.status === 'Completed' ? t.amount : 0;
    return t.status === 'Failed' ? 0 : -t.amount;
};

const adjustUserBalance = async (userType: string, userId: any, delta: number) => {
    if (!delta || !userId) return;
    const Model: any = userType === 'SELLER' ? Seller : Delivery;
    await Model.findByIdAndUpdate(userId, { $inc: { balance: Math.round(delta * 100) / 100 } });
};

/**
 * Edit a wallet transaction; the user's wallet balance is adjusted by the difference.
 */
export const updateWalletTransaction = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const { amount, type, description, status } = req.body;

    const transaction: any = await WalletTransaction.findById(id);
    if (!transaction) {
        return res.status(404).json({ success: false, message: 'Transaction not found' });
    }

    const next = {
        amount: amount !== undefined ? Number(amount) : transaction.amount,
        type: type !== undefined ? type : transaction.type,
        status: status !== undefined ? status : transaction.status,
    };

    if (!Number.isFinite(next.amount) || next.amount < 0) {
        return res.status(400).json({ success: false, message: 'Amount must be a non-negative number' });
    }
    if (!['Credit', 'Debit'].includes(next.type)) {
        return res.status(400).json({ success: false, message: 'Type must be Credit or Debit' });
    }
    if (!['Completed', 'Pending', 'Failed'].includes(next.status)) {
        return res.status(400).json({ success: false, message: 'Status must be Completed, Pending or Failed' });
    }

    const delta = balanceEffect(next) - balanceEffect(transaction);

    transaction.amount = Math.round(next.amount * 100) / 100;
    transaction.type = next.type;
    transaction.status = next.status;
    if (description !== undefined && String(description).trim()) {
        transaction.description = String(description).trim();
    }
    await transaction.save();
    await adjustUserBalance(transaction.userType, transaction.userId, delta);

    return res.status(200).json({
        success: true,
        message: 'Transaction updated successfully',
        data: { _id: transaction._id, balanceAdjustment: delta },
    });
});

/**
 * Delete a wallet transaction and reverse its effect on the user's balance.
 */
export const deleteWalletTransaction = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const transaction: any = await WalletTransaction.findById(id);
    if (!transaction) {
        return res.status(404).json({ success: false, message: 'Transaction not found' });
    }

    const delta = -balanceEffect(transaction);
    await WalletTransaction.findByIdAndDelete(id);
    await adjustUserBalance(transaction.userType, transaction.userId, delta);

    return res.status(200).json({
        success: true,
        message: 'Transaction deleted successfully',
        data: { balanceAdjustment: delta },
    });
});

/**
 * Edit an admin earning (commission record). Dashboard totals are computed
 * from these records, so they update automatically.
 */
export const updateAdminEarning = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const { amount, status } = req.body;

    const commission = await Commission.findById(id);
    if (!commission) {
        return res.status(404).json({ success: false, message: 'Earning record not found' });
    }

    if (amount !== undefined) {
        const value = Number(amount);
        if (!Number.isFinite(value) || value < 0) {
            return res.status(400).json({ success: false, message: 'Amount must be a non-negative number' });
        }
        commission.commissionAmount = Math.round(value * 100) / 100;
    }
    if (status !== undefined) {
        if (!['Pending', 'Paid', 'Cancelled'].includes(status)) {
            return res.status(400).json({ success: false, message: 'Status must be Pending, Paid or Cancelled' });
        }
        commission.status = status;
    }
    await commission.save();

    return res.status(200).json({
        success: true,
        message: 'Earning updated successfully',
        data: { id: commission._id, amount: commission.commissionAmount, status: commission.status },
    });
});

/**
 * Delete an admin earning (commission record).
 */
export const deleteAdminEarning = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const commission = await Commission.findByIdAndDelete(id);
    if (!commission) {
        return res.status(404).json({ success: false, message: 'Earning record not found' });
    }

    return res.status(200).json({ success: true, message: 'Earning deleted successfully' });
});
