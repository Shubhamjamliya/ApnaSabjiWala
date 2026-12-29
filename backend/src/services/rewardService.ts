import Customer from "../models/Customer";
import Referral from "../models/Referral";
import CoinTransaction from "../models/CoinTransaction";
import Order from "../models/Order";
import RewardRule from "../models/RewardRule";
import { distributeCommissions } from "./commissionService";

/** Coins for a delivered order when no active reward rule covers its amount. */
const DEFAULT_ORDER_COINS = 1;

const MAX_PAYOUT_ATTEMPTS = 3;

/**
 * Award the coins for a delivered order. The matching reward rule decides the amount.
 * Each order is rewarded once, however many times it is marked as delivered.
 */
export const awardOrderCoins = async (orderId: string) => {
  try {
    const order = await Order.findById(orderId).select("customer total orderNumber");
    if (!order?.customer) return;

    const rule = await RewardRule.findOne({
      minAmount: { $lte: order.total },
      maxAmount: { $gte: order.total },
      isActive: true,
    });
    const coins = rule?.coins ?? DEFAULT_ORDER_COINS;

    const result = await CoinTransaction.updateOne(
      { orderId: order._id, customer: order.customer, type: "Earned" },
      { $setOnInsert: { amount: coins, description: `Earned from order #${order.orderNumber}` } },
      { upsert: true }
    );
    if (result.upsertedCount > 0) {
      await Customer.updateOne({ _id: order.customer }, { $inc: { rewardCoins: coins } });
    }
  } catch (error) {
    console.error("Error awarding order coins:", error);
  }
};

export const fulfillPendingReferral = async (customerId: string) => {
  try {
    const pendingReferral = await Referral.findOne({
      referee: customerId,
      status: "Pending",
    });

    if (!pendingReferral) return;

    const [referee, referrer] = await Promise.all([
      Customer.findById(customerId),
      Customer.findById(pendingReferral.referrer),
    ]);

    if (referee && referrer) {
      referee.rewardCoins = (referee.rewardCoins || 0) + pendingReferral.refereeCoins;
      referrer.rewardCoins = (referrer.rewardCoins || 0) + pendingReferral.referrerCoins;

      pendingReferral.status = "Completed";
      pendingReferral.completedAt = new Date();

      await Promise.all([
        referee.save(),
        referrer.save(),
        pendingReferral.save(),
        CoinTransaction.create({
          customer: referee._id,
          type: "Earned",
          amount: pendingReferral.refereeCoins,
          description: `Referral Welcome Reward on First Order (Code: ${pendingReferral.referralCode})`,
        }),
        CoinTransaction.create({
          customer: referrer._id,
          type: "Earned",
          amount: pendingReferral.referrerCoins,
          description: `Referral Reward for ${referee.name || "friend"}'s First Order`,
        }),
      ]);
      console.log(`Fulfilled referral reward for customer ${customerId}`);
    }
  } catch (error) {
    console.error("Error fulfilling pending referral:", error);
  }
};

/**
 * Everything that has to be paid out once an order is saved as Delivered.
 * Safe to call more than once for the same order.
 */
export const settleDeliveredOrder = async (orderId: string, customerId?: string) => {
  // A payout is all-or-nothing and is not attempted again later, so retry temporary database conflicts
  for (let attempt = 1; attempt <= MAX_PAYOUT_ATTEMPTS; attempt++) {
    const result = await distributeCommissions(orderId);
    if (result.success) break;
    console.error(
      `Payout attempt ${attempt}/${MAX_PAYOUT_ATTEMPTS} failed for order ${orderId}: ${result.message}`
    );
  }
  await awardOrderCoins(orderId);
  if (customerId) await fulfillPendingReferral(customerId);
};
