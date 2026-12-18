import { useState, useEffect } from 'react';
import { getProfile, updateProfile, changePassword, type AdminProfile as AdminProfileType } from '../../../services/api/admin/adminProfileService';
import { useAuth } from '../../../context/AuthContext';
import { getUserData, setUserData } from '../../../services/api/config';
import { sendTestNotification } from '../../../services/pushNotificationService';
import { useToast } from '../../../context/ToastContext';

export default function AdminProfile() {
    const { isAuthenticated } = useAuth();
    const [profile, setProfile] = useState<AdminProfileType | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);
    const [isEditing, setIsEditing] = useState(false);
    const { showToast } = useToast();
    const [testNotifLoading, setTestNotifLoading] = useState(false);
    const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
    const [changingPassword, setChangingPassword] = useState(false);
    const [passwordMessage, setPasswordMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const handleChangePassword = async (e: React.FormEvent) => {
        e.preventDefault();
        setPasswordMessage(null);
        if (passwordForm.newPassword.length < 6) {
            setPasswordMessage({ type: 'error', text: 'New password must be at least 6 characters' });
            return;
        }
        if (passwordForm.newPassword !== passwordForm.confirmPassword) {
            setPasswordMessage({ type: 'error', text: 'New password and confirm password do not match' });
            return;
        }
        setChangingPassword(true);
        try {
            const response = await changePassword(passwordForm.currentPassword, passwordForm.newPassword);
            if (response.success) {
                setPasswordMessage({ type: 'success', text: 'Password changed successfully. Use the new password next time you log in.' });
                setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
            } else {
                setPasswordMessage({ type: 'error', text: response.message || 'Failed to change password' });
            }
        } catch (err: any) {
            setPasswordMessage({ type: 'error', text: err.response?.data?.message || 'Failed to change password' });
        } finally {
            setChangingPassword(false);
        }
    };

    const [formData, setFormData] = useState({
        firstName: '',
        lastName: '',
        email: '',
        mobile: '',
    });

    // Fetch profile on mount
    useEffect(() => {
        if (!isAuthenticated) {
            setLoading(false);
            return;
        }

        const fetchProfile = async () => {
            try {
                setLoading(true);
                setError(null);
                const response = await getProfile();
                if (response.success && response.data) {
                    setProfile(response.data);
                    setFormData({
                        firstName: response.data.firstName,
                        lastName: response.data.lastName,
                        email: response.data.email,
                        mobile: response.data.mobile,
                    });
                }
            } catch (err) {
                console.error('Error fetching profile:', err);
                setError('Failed to load profile. Please try again.');
            } finally {
                setLoading(false);
            }
        };

        fetchProfile();
    }, [isAuthenticated]);

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setFormData((prev) => ({ ...prev, [name]: value }));
    };

    const handleSave = async () => {
        try {
            setSaving(true);
            setError(null);
            setSuccess(null);

            // Validation
            if (!formData.firstName.trim() || !formData.lastName.trim()) {
                setError('First name and last name are required.');
                return;
            }

            if (!formData.email.trim()) {
                setError('Email is required.');
                return;
            }

            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
                setError('Please enter a valid email address.');
                return;
            }

            if (!formData.mobile.trim()) {
                setError('Mobile number is required.');
                return;
            }

            if (!/^[0-9]{10}$/.test(formData.mobile)) {
                setError('Mobile number must be 10 digits.');
                return;
            }

            const response = await updateProfile(formData);
            if (response.success && response.data) {
                setProfile(response.data);
                setSuccess('Profile updated successfully!');
                setIsEditing(false);

                // Update localStorage userData
                const userData = getUserData('admin');
                if (userData) {
                    const updatedData = {
                        ...userData,
                        firstName: response.data.firstName,
                        lastName: response.data.lastName,
                        email: response.data.email,
                        mobile: response.data.mobile,
                    };
                    setUserData(updatedData, 'admin');
                }

                // Clear success message after 3 seconds
                setTimeout(() => setSuccess(null), 3000);
            }
        } catch (err: any) {
            console.error('Error updating profile:', err);
            if (err?.response?.data?.message) {
                setError(err.response.data.message);
            } else {
                setError('Failed to update profile. Please try again.');
            }
        } finally {
            setSaving(false);
        }
    };

    const handleCancel = () => {
        if (profile) {
            setFormData({
                firstName: profile.firstName,
                lastName: profile.lastName,
                email: profile.email,
                mobile: profile.mobile,
            });
        }
        setIsEditing(false);
        setError(null);
        setSuccess(null);
    };

    const handleTestNotification = async () => {
        try {
            setTestNotifLoading(true);
            const result = await sendTestNotification();
            if (result.success) {
                showToast(result.message, 'success');
            } else {
                showToast(result.message, 'error');
            }
        } catch (err: any) {
            showToast('Failed to send test notification', 'error');
        } finally {
            setTestNotifLoading(false);
        }
    };


    if (loading) {
        return (
            <div className="flex items-center justify-center h-screen">
                <div className="text-neutral-600">Loading profile...</div>
            </div>
        );
    }

    if (!profile) {
        return (
            <div className="flex items-center justify-center h-screen">
                <div className="text-red-600">Failed to load profile</div>
            </div>
        );
    }

    return (
        <div className="flex flex-col h-full">
            {/* Header */}
            <div className="bg-white px-4 sm:px-6 py-4 border-b border-neutral-200">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold text-neutral-900">
                            Admin Profile
                        </h1>
                    </div>
                    <div className="text-sm text-neutral-600">
                        <span className="text-blue-600">Home</span> /{' '}
                        <span className="text-neutral-900">Profile</span>
                    </div>
                </div>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-neutral-50">
                <div className="max-w-3xl mx-auto">
                    {/* Success Message */}
                    {success && (
                        <div className="mb-4 p-4 bg-green-100 border border-green-400 text-green-700 rounded">
                            {success}
                        </div>
                    )}

                    {/* Error Message */}
                    {error && (
                        <div className="mb-4 p-4 bg-red-100 border border-red-400 text-red-700 rounded">
                            {error}
                        </div>
                    )}

                    {/* Profile Card */}
                    <div className="bg-white rounded-lg shadow-sm border border-neutral-200 overflow-hidden">
                        {/* Card Header */}
                        <div className="px-6 py-4 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between">
                            <h2 className="text-lg font-semibold text-neutral-900">
                                Profile Information
                            </h2>
                            {!isEditing && (
                                <button
                                    onClick={() => setIsEditing(true)}
                                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded transition-colors"
                                >
                                    Edit Profile
                                </button>
                            )}
                        </div>

                        {/* Card Body */}
                        <div className="p-6">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                {/* First Name */}
                                <div>
                                    <label className="block text-sm font-medium text-neutral-700 mb-2">
                                        First Name
                                    </label>
                                    {isEditing ? (
                                        <input
                                            type="text"
                                            name="firstName"
                                            value={formData.firstName}
                                            onChange={handleInputChange}
                                            className="w-full px-3 py-2 border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                                        />
                                    ) : (
                                        <p className="text-neutral-900 py-2">{profile.firstName}</p>
                                    )}
                                </div>

                                {/* Last Name */}
                                <div>
                                    <label className="block text-sm font-medium text-neutral-700 mb-2">
                                        Last Name
                                    </label>
                                    {isEditing ? (
                                        <input
                                            type="text"
                                            name="lastName"
                                            value={formData.lastName}
                                            onChange={handleInputChange}
                                            className="w-full px-3 py-2 border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                                        />
                                    ) : (
                                        <p className="text-neutral-900 py-2">{profile.lastName}</p>
                                    )}
                                </div>

                                {/* Email */}
                                <div>
                                    <label className="block text-sm font-medium text-neutral-700 mb-2">
                                        Email
                                    </label>
                                    {isEditing ? (
                                        <input
                                            type="email"
                                            name="email"
                                            value={formData.email}
                                            onChange={handleInputChange}
                                            className="w-full px-3 py-2 border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                                        />
                                    ) : (
                                        <p className="text-neutral-900 py-2">{profile.email}</p>
                                    )}
                                </div>

                                {/* Mobile */}
                                <div>
                                    <label className="block text-sm font-medium text-neutral-700 mb-2">
                                        Mobile
                                    </label>
                                    {isEditing ? (
                                        <input
                                            type="text"
                                            name="mobile"
                                            value={formData.mobile}
                                            onChange={handleInputChange}
                                            maxLength={10}
                                            className="w-full px-3 py-2 border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                                        />
                                    ) : (
                                        <p className="text-neutral-900 py-2">{profile.mobile}</p>
                                    )}
                                </div>

                                {/* Role (Read-only) */}
                                <div>
                                    <label className="block text-sm font-medium text-neutral-700 mb-2">
                                        Role
                                    </label>
                                    <p className="text-neutral-900 py-2">
                                        <span className="px-3 py-1 bg-blue-100 text-blue-800 rounded-full text-sm font-medium">
                                            {profile.role}
                                        </span>
                                    </p>
                                </div>

                                {/* Created At */}
                                <div>
                                    <label className="block text-sm font-medium text-neutral-700 mb-2">
                                        Created At
                                    </label>
                                    <p className="text-neutral-900 py-2">
                                        {new Date(profile.createdAt).toLocaleString()}
                                    </p>
                                </div>
                            </div>

                            {/* Test Notification Button */}
                            <div className="mt-8 pt-6 border-t border-neutral-100">
                                <h3 className="text-sm font-medium text-neutral-700 mb-4">Notifications</h3>
                                <button
                                    onClick={handleTestNotification}
                                    disabled={testNotifLoading}
                                    className="flex items-center gap-2 px-4 py-2 border border-blue-600 text-blue-600 hover:bg-blue-50 font-medium rounded transition-colors disabled:opacity-50"
                                >
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                                        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                                    </svg>
                                    {testNotifLoading ? 'Sending Test...' : 'Send Test Notification'}
                                </button>
                                <p className="mt-2 text-xs text-neutral-500">
                                    Click here to verify if push notifications are working on your current device.
                                </p>
                            </div>


                            {/* Action Buttons (Edit Mode) */}
                            {isEditing && (
                                <div className="mt-6 flex items-center gap-3">
                                    <button
                                        onClick={handleSave}
                                        disabled={saving}
                                        className="px-6 py-2 bg-green-600 hover:bg-green-700 text-white font-medium rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        {saving ? 'Saving...' : 'Save Changes'}
                                    </button>
                                    <button
                                        onClick={handleCancel}
                                        disabled={saving}
                                        className="px-6 py-2 bg-neutral-400 hover:bg-neutral-500 text-white font-medium rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        Cancel
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Change Password Card */}
                    <div className="mt-6 bg-white rounded-lg shadow-sm border border-neutral-200 overflow-hidden">
                        <div className="px-6 py-4 border-b border-neutral-200 bg-neutral-50">
                            <h2 className="text-lg font-semibold text-neutral-900">Change Password</h2>
                            <p className="text-xs text-neutral-500 mt-1">
                                Used with your email ({profile.email}) to log in to the admin panel. Change the email in Profile Information above.
                            </p>
                        </div>
                        <form onSubmit={handleChangePassword} className="p-6 space-y-4">
                            {passwordMessage && (
                                <div className={`p-3 rounded text-sm border ${passwordMessage.type === 'success'
                                    ? 'bg-green-100 border-green-400 text-green-700'
                                    : 'bg-red-100 border-red-400 text-red-700'}`}>
                                    {passwordMessage.text}
                                </div>
                            )}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                {([
                                    ['currentPassword', 'Current Password', 'current-password'],
                                    ['newPassword', 'New Password', 'new-password'],
                                    ['confirmPassword', 'Confirm New Password', 'new-password'],
                                ] as const).map(([field, label, autoComplete]) => (
                                    <div key={field}>
                                        <label htmlFor={field} className="block text-sm font-medium text-neutral-700 mb-2">
                                            {label}
                                        </label>
                                        <input
                                            id={field}
                                            type="password"
                                            autoComplete={autoComplete}
                                            value={passwordForm[field]}
                                            onChange={(e) => setPasswordForm({ ...passwordForm, [field]: e.target.value })}
                                            className="w-full px-3 py-2 border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                                            required
                                        />
                                    </div>
                                ))}
                            </div>
                            <button
                                type="submit"
                                disabled={changingPassword}
                                className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {changingPassword ? 'Changing...' : 'Change Password'}
                            </button>
                        </form>
                    </div>
                </div>
            </div>
        </div>
    );
}
