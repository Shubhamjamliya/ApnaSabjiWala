import mongoose, { Document, Schema } from "mongoose";

export interface IAppSettings extends Document {
  // App Info
  appName: string;
  appLogo?: string;
  userLogo?: string;
  adminLogo?: string;
  sellerLogo?: string;
  deliveryLogo?: string;
  appFavicon?: string;

  // Contact Info
  contactEmail: string;
  contactPhone: string;
  supportEmail?: string;
  supportPhone?: string;

  // Address
  companyAddress?: string;
  companyCity?: string;
  companyState?: string;
  companyPincode?: string;
  companyCountry?: string;

  // Payment Settings
  paymentMethods: {
    cod: boolean;
    online: boolean;
    wallet: boolean;
    upi: boolean;
  };
  paymentGateways?: {
    razorpay?: {
      enabled: boolean;
      keyId?: string;
      keySecret?: string;
    };
    stripe?: {
      enabled: boolean;
      publishableKey?: string;
      secretKey?: string;
    };
  };

  // SMS Gateway Settings
  smsGateway?: {
    provider: string; // e.g., 'Twilio', 'MSG91', 'TextLocal'
    apiKey?: string;
    apiSecret?: string;
    senderId?: string;
    enabled: boolean;
  };

  // Commission Settings
  globalCommissionRate?: number;


  // Delivery Settings
  estimatedDeliveryTime?: string; // Shown on top of the customer app, e.g. "12-15 mins"
  platformFee?: number;
  deliveryCharges: number;
  freeDeliveryThreshold?: number;
  deliveryConfig?: {
    isDistanceBased: boolean;
    googleMapsKey?: string;
    baseCharge: number;
    baseDistance: number;
    kmRate: number;
    deliveryBoyKmRate?: number;
  };

  // Tax Settings
  gstEnabled: boolean;
  gstRate?: number;

  // App Policies
  appPolicies?: {
    customer?: string;
    seller?: string;
    delivery?: string;
  };

  // App Terms
  appTerms?: {
    customer?: string;
    seller?: string;
    delivery?: string;
  };

  // App Support
  appSupport?: {
    customer?: string;
    seller?: string;
    delivery?: string;
  };

  // Customer FAQ contact actions
  needHelpSettings?: {
    mobileNumber: string;
    email: string;
    whatsappNumber: string;
  };

  // Clickable banner shown above Popular Categories on the customer home page
  homeBanner?: {
    imageUrl: string;
    product: mongoose.Types.ObjectId;
    isActive: boolean;
  };

  // FAQ
  faq?: Array<{
    question: string;
    answer: string;
  }>;

  // Home Sections Configuration
  homeSections?: Array<{
    title: string;
    category?: mongoose.Types.ObjectId;
    subcategory?: mongoose.Types.ObjectId;
    city?: string;
    deliverableArea?: string;
    status: string;
    productSortBy?: string;
    productLimit?: number;
    order: number;
  }>;

  // Feature Flags
  features: {
    sellerRegistration: boolean;
    productApproval: boolean;
    orderTracking: boolean;
    wallet: boolean;
    coupons: boolean;
  };

  // Modules
  modules: {
    locationPopup: boolean;
  };

  // Maintenance Mode
  maintenanceMode: boolean;
  maintenanceMessage?: string;

  // Updated By
  updatedBy?: mongoose.Types.ObjectId;

  // Withdrawal Settings
  minimumWithdrawalAmount?: number;

  // Set once the admin email/password login has been seeded
  adminCredentialsSeeded?: boolean;

  // Referral Settings
  referralSettings?: {
    enabled: boolean;
    referrerCoins: number;
    refereeCoins: number;
    rewardTrigger: "signup" | "first_order_delivered";
    minOrderAmount?: number;
  };

  createdAt: Date;
  updatedAt: Date;
}

// Define the Model type with static methods
interface IAppSettingsModel extends mongoose.Model<IAppSettings> {
  getSettings(): Promise<IAppSettings>;
}

const AppSettingsSchema = new Schema<IAppSettings>(
  {
    // Referral Settings
    referralSettings: {
      enabled: { type: Boolean, default: true },
      referrerCoins: { type: Number, default: 10, min: 0 },
      refereeCoins: { type: Number, default: 5, min: 0 },
      rewardTrigger: {
        type: String,
        enum: ["signup", "first_order_delivered"],
        default: "signup",
      },
      minOrderAmount: { type: Number, default: 0 },
    },

    adminCredentialsSeeded: {
      type: Boolean,
      default: false,
    },

    // Withdrawal Settings
    minimumWithdrawalAmount: {
      type: Number,
      default: 100
    },

    // App Info
    appLogo: {
      type: String,
      trim: true,
    },
    userLogo: {
      type: String,
      trim: true,
    },
    adminLogo: {
      type: String,
      trim: true,
    },
    sellerLogo: {
      type: String,
      trim: true,
    },
    deliveryLogo: {
      type: String,
      trim: true,
    },
    appFavicon: {
      type: String,
      trim: true,
    },

    // Contact Info
    contactEmail: {
      type: String,
      required: [true, "Contact email is required"],
      trim: true,
    },
    contactPhone: {
      type: String,
      required: [true, "Contact phone is required"],
      trim: true,
    },
    supportEmail: {
      type: String,
      trim: true,
    },
    supportPhone: {
      type: String,
      trim: true,
    },

    // Address
    companyAddress: {
      type: String,
      trim: true,
    },
    companyCity: {
      type: String,
      trim: true,
    },
    companyState: {
      type: String,
      trim: true,
    },
    companyPincode: {
      type: String,
      trim: true,
    },
    companyCountry: {
      type: String,
      default: "India",
      trim: true,
    },

    // Payment Settings
    paymentMethods: {
      cod: {
        type: Boolean,
        default: true,
      },
      online: {
        type: Boolean,
        default: true,
      },
      wallet: {
        type: Boolean,
        default: true,
      },
      upi: {
        type: Boolean,
        default: true,
      },
    },
    paymentGateways: {
      razorpay: {
        enabled: Boolean,
        keyId: String,
        keySecret: String,
      },
      stripe: {
        enabled: Boolean,
        publishableKey: String,
        secretKey: String,
      },
    },

    // SMS Gateway Settings
    smsGateway: {
      provider: {
        type: String,
        trim: true,
      },
      apiKey: {
        type: String,
        trim: true,
      },
      apiSecret: {
        type: String,
        trim: true,
      },
      senderId: {
        type: String,
        trim: true,
      },
      enabled: {
        type: Boolean,
        default: false,
      },
    },

    // Commission Settings
    globalCommissionRate: {
      type: Number,
      default: 10,
      min: [0, "Commission rate cannot be negative"],
      max: [100, "Commission rate cannot exceed 100%"],
    },


    // Delivery Settings
    estimatedDeliveryTime: {
      type: String,
      trim: true,
      default: "12-15 mins",
      maxlength: [30, "Delivery time text is too long"],
    },
    platformFee: {
      type: Number,
      default: 2,
      min: [0, "Platform fee cannot be negative"],
    },
    deliveryCharges: {
      type: Number,
      default: 0,
      min: [0, "Delivery charges cannot be negative"],
    },
    freeDeliveryThreshold: {
      type: Number,
      min: [0, "Free delivery threshold cannot be negative"],
    },
    deliveryConfig: {
      isDistanceBased: { type: Boolean, default: false },
      googleMapsKey: { type: String, trim: true },
      baseCharge: { type: Number, default: 0 },
      baseDistance: { type: Number, default: 0 },
      kmRate: { type: Number, default: 0 },
      deliveryBoyKmRate: { type: Number, default: 0 },
    },
    // Tax Settings
    gstEnabled: {
      type: Boolean,
      default: false,
    },
    gstRate: {
      type: Number,
      min: [0, "GST rate cannot be negative"],
      max: [100, "GST rate cannot exceed 100%"],
    },

    // App Policies
    appPolicies: {
      customer: { type: String, trim: true },
      seller: { type: String, trim: true },
      delivery: { type: String, trim: true }
    },

    // App Terms
    appTerms: {
      customer: { type: String, trim: true },
      seller: { type: String, trim: true },
      delivery: { type: String, trim: true }
    },

    // App Support
    appSupport: {
      customer: { type: String, trim: true },
      seller: { type: String, trim: true },
      delivery: { type: String, trim: true }
    },

    // Customer FAQ contact actions
    needHelpSettings: {
      mobileNumber: {
        type: String,
        trim: true,
        maxlength: [16, "Mobile number is too long"],
        match: [/^\+?[1-9]\d{6,14}$/, "Enter a valid mobile number with 7 to 15 digits"],
      },
      email: {
        type: String,
        trim: true,
        lowercase: true,
        maxlength: [254, "Email address is too long"],
        match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address"],
      },
      whatsappNumber: {
        type: String,
        trim: true,
        maxlength: [16, "WhatsApp number is too long"],
        match: [/^\+[1-9]\d{7,14}$/, "Enter a valid WhatsApp number including + and country code"],
      },
    },

    // Clickable customer home banner
    homeBanner: {
      imageUrl: {
        type: String,
        trim: true,
        maxlength: [2048, "Banner image URL is too long"],
      },
      product: {
        type: Schema.Types.ObjectId,
        ref: "Product",
      },
      isActive: {
        type: Boolean,
        default: true,
      },
    },

    // FAQ
    faq: [
      {
        question: {
          type: String,
          required: true,
          trim: true,
        },
        answer: {
          type: String,
          required: true,
          trim: true,
        },
      },
    ],

    // Home Sections Configuration
    homeSections: [
      {
        title: String,
        category: {
          type: Schema.Types.ObjectId,
          ref: "Category",
        },
        subcategory: {
          type: Schema.Types.ObjectId,
          ref: "SubCategory",
        },
        city: String,
        deliverableArea: String,
        status: String,
        productSortBy: String,
        productLimit: Number,
        order: {
          type: Number,
          default: 0,
        },
      },
    ],

    // Feature Flags
    features: {
      sellerRegistration: { type: Boolean, default: true },
      productApproval: { type: Boolean, default: true },
      orderTracking: { type: Boolean, default: true },
      wallet: { type: Boolean, default: true },
      coupons: { type: Boolean, default: true },
    },

    // Modules
    modules: {
      locationPopup: { type: Boolean, default: true },
    },

    // Maintenance Mode
    maintenanceMode: {
      type: Boolean,
      default: false,
    },
    maintenanceMessage: {
      type: String,
      trim: true,
    },

    // Updated By
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "Admin",
    },
  },
  {
    timestamps: true,
  },
);

// Ensure only one settings document exists
AppSettingsSchema.statics.getSettings = async function () {
  let settings = await this.findOne();
  if (!settings) {
    settings = await this.create({
      appName: "BarodaMart",
      contactEmail: "contact@barodamart.com",
      contactPhone: "1234567890",
    });
  }
  return settings;
};

// Indexes
AppSettingsSchema.index({ appName: 1 });

const AppSettings = (mongoose.models.AppSettings as IAppSettingsModel) || mongoose.model<IAppSettings, IAppSettingsModel>(
  "AppSettings",
  AppSettingsSchema,
);

export default AppSettings;
