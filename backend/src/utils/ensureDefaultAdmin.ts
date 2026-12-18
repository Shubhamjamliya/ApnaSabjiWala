import Admin from '../models/Admin';
import AppSettings from '../models/AppSettings';

// Seeded admin panel login (email + password). Can be changed later from Admin > Profile.
const SEED_ADMIN_EMAIL = 'admin@gmail.com';
const SEED_ADMIN_PASSWORD = 'admin@123';

const DEFAULT_ADMIN_MOBILE = process.env.DEFAULT_ADMIN_MOBILE || '9876543210';
const DEFAULT_ADMIN_FIRST = process.env.DEFAULT_ADMIN_FIRST || 'Default';
const DEFAULT_ADMIN_LAST = process.env.DEFAULT_ADMIN_LAST || 'Admin';
const DEFAULT_ADMIN_ROLE = (process.env.DEFAULT_ADMIN_ROLE as 'Super Admin' | 'Admin') || 'Super Admin';

/**
 * Seed the admin login credentials exactly once.
 *
 * A flag in AppSettings records that seeding happened, so if the admin later
 * changes their email or password from the panel, a server restart does not
 * reset them back to the defaults.
 */
export async function ensureDefaultAdmin() {
  const settings = await AppSettings.getSettings();
  if (settings.adminCredentialsSeeded) {
    return null;
  }

  // Reuse the previously seeded OTP admin (same mobile) if it exists, else create one
  let admin = await Admin.findOne({ email: SEED_ADMIN_EMAIL }).select('+password');
  if (!admin) {
    admin = await Admin.findOne({ mobile: DEFAULT_ADMIN_MOBILE }).select('+password');
  }

  if (admin) {
    admin.email = SEED_ADMIN_EMAIL;
    admin.password = SEED_ADMIN_PASSWORD; // hashed by the pre-save hook
    await admin.save();
    console.log(`Admin login seeded on existing admin (email: ${SEED_ADMIN_EMAIL})`);
  } else {
    admin = await Admin.create({
      firstName: DEFAULT_ADMIN_FIRST,
      lastName: DEFAULT_ADMIN_LAST,
      mobile: DEFAULT_ADMIN_MOBILE,
      email: SEED_ADMIN_EMAIL,
      role: DEFAULT_ADMIN_ROLE,
      password: SEED_ADMIN_PASSWORD,
    });
    console.log(`Default admin created (email: ${SEED_ADMIN_EMAIL}, role: ${admin.role})`);
  }

  await AppSettings.updateOne({ _id: settings._id }, { $set: { adminCredentialsSeeded: true } });
  return admin;
}

export default ensureDefaultAdmin;
