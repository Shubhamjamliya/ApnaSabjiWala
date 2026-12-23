import { useState } from "react";
import { createPortal } from "react-dom";
import {
  deleteCustomer,
  updateCustomer,
} from "../../../services/api/admin/adminCustomerService";
import { useToast } from "../../../context/ToastContext";

interface EditableCustomer {
  _id: string;
  name: string;
  email?: string;
  phone?: string;
}

interface CustomerActionsProps {
  customer: EditableCustomer;
  onUpdated: (changes: { name: string; email: string; phone: string }) => void;
  onDeleted: () => void;
}

const inputClass =
  "w-full px-3 py-2 text-sm border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-500";

/** Edit and delete buttons (with their dialogs) for one customer row. */
export default function CustomerActions({
  customer,
  onUpdated,
  onDeleted,
}: CustomerActionsProps) {
  const { showToast } = useToast();
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const [form, setForm] = useState({ name: "", email: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const openEdit = () => {
    setForm({
      name: customer.name || "",
      email: customer.email || "",
      phone: customer.phone || "",
    });
    setError("");
    setDialog("edit");
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err: any) {
      setError(err.response?.data?.message || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return setError("Name is required");
    if (!/^[0-9]{10}$/.test(form.phone)) return setError("Phone number must be 10 digits");

    run(async () => {
      const { data } = await updateCustomer(customer._id, form);
      setDialog(null);
      onUpdated({ name: data.name, email: data.email || "", phone: data.phone });
      showToast("User updated successfully", "success");
    });
  };

  const handleDelete = () =>
    run(async () => {
      await deleteCustomer(customer._id);
      setDialog(null);
      showToast("User deleted successfully", "success");
      onDeleted();
    });

  return (
    <>
      <button
        type="button"
        onClick={openEdit}
        className="p-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors"
        title="Edit"
        aria-label={`Edit ${customer.name}`}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
        </svg>
      </button>
      <button
        type="button"
        onClick={() => {
          setError("");
          setDialog("delete");
        }}
        className="p-1.5 bg-red-600 hover:bg-red-700 text-white rounded transition-colors"
        title="Delete"
        aria-label={`Delete ${customer.name}`}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <polyline points="3 6 5 6 21 6"></polyline>
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
        </svg>
      </button>

      {dialog &&
        createPortal(
          <div className="fixed inset-0 z-[9999] bg-black/50 flex items-center justify-center p-4">
            <div role="dialog" aria-modal="true" className="bg-white rounded-lg shadow-xl w-full max-w-md p-6">
              {dialog === "edit" ? (
                <form onSubmit={handleSave} className="space-y-4">
                  <h2 className="text-lg font-semibold text-neutral-900">Edit User</h2>
                  <label className="block text-sm text-neutral-700">
                    Name
                    <input
                      className={`${inputClass} mt-1`}
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                    />
                  </label>
                  <label className="block text-sm text-neutral-700">
                    Phone number
                    <input
                      className={`${inputClass} mt-1`}
                      inputMode="numeric"
                      value={form.phone}
                      onChange={(e) =>
                        setForm({ ...form, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })
                      }
                    />
                    <span className="text-xs text-neutral-500">The user logs in with this number.</span>
                  </label>
                  <label className="block text-sm text-neutral-700">
                    Email
                    <input
                      type="email"
                      className={`${inputClass} mt-1`}
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                    />
                  </label>
                  {error && <p className="text-sm text-red-600">{error}</p>}
                  <div className="flex justify-end gap-2">
                    <button type="button" disabled={busy} onClick={() => setDialog(null)} className="px-4 py-2 text-sm border border-neutral-300 rounded">
                      Cancel
                    </button>
                    <button type="submit" disabled={busy} className="px-4 py-2 text-sm bg-teal-600 hover:bg-teal-700 text-white rounded disabled:opacity-50">
                      {busy ? "Saving..." : "Save"}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  <h2 className="text-lg font-semibold text-neutral-900">Delete User</h2>
                  <p className="text-sm text-neutral-700">
                    Delete <strong>{customer.name}</strong> ({customer.phone})? Their phone number and
                    email will be removed and this cannot be undone. Past orders are kept.
                  </p>
                  {error && <p className="text-sm text-red-600">{error}</p>}
                  <div className="flex justify-end gap-2">
                    <button type="button" disabled={busy} onClick={() => setDialog(null)} className="px-4 py-2 text-sm border border-neutral-300 rounded">
                      Cancel
                    </button>
                    <button type="button" disabled={busy} onClick={handleDelete} className="px-4 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded disabled:opacity-50">
                      {busy ? "Deleting..." : "Delete"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
