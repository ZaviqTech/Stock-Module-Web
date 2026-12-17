'use client';

import React, { useState, useEffect } from 'react';
import { useAuthStore } from '@/store/authStore';
import { useConfigStore } from '@/store/configStore';
import { adminFetch } from '@/app/utils/api';
import {
  Users,
  UserPlus,
  ShieldCheck,
  Eye,
  Edit3,
  Trash2,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  X,
  Lock,
  Loader2,
  Copy,
  Check,
} from 'lucide-react';
import { toast } from 'react-hot-toast';

interface StaffItem {
  id: number;
  name: string;
  email: string;
  username: string;
  role: 'owner' | 'staff';
  permission: 'all' | 'view_only' | 'view_edit';
  created_at: string;
}

export default function StaffManagement() {
  const adminUser = useAuthStore((state) => state.adminUser);
  const apiBaseUrl = useConfigStore((state) => state.apiBaseUrl);

  const [staffList, setStaffList] = useState<StaffItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffItem | null>(null);

  // Form states
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [permission, setPermission] = useState<'view_only' | 'view_edit'>('view_only');
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [storeKey, setStoreKey] = useState<string>(adminUser?.store_key || '');
  const [storeName, setStoreName] = useState<string>(adminUser?.store_name || '');
  const [storeGstin, setStoreGstin] = useState<string>(adminUser?.store_gstin || '');
  const [copiedKey, setCopiedKey] = useState(false);

  // Delete modal state
  const [staffToDelete, setStaffToDelete] = useState<StaffItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const isOwner = adminUser?.role === 'owner';

  const fetchStaff = async () => {
    setIsLoading(true);
    try {
      const res = await adminFetch(`${apiBaseUrl}/admin_panel/staff/`);
      const json = await res.json();
      const payload = json.data !== undefined ? json.data : json;
      const list = payload.results || json.results || [];
      setStaffList(list);
      if (payload.store_key || json.store_key) {
        setStoreKey(payload.store_key || json.store_key);
      }
      if (payload.store_name || json.store_name) {
        setStoreName(payload.store_name || json.store_name);
      }
      if (payload.store_gstin !== undefined || json.store_gstin !== undefined) {
        setStoreGstin(payload.store_gstin ?? json.store_gstin ?? '');
      }
    } catch (e) {
      toast.error('Failed to load staff list.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOwner) {
      fetchStaff();
    }
  }, [isOwner]);

  const handleOpenAdd = () => {
    setEditingStaff(null);
    setName('');
    setEmail('');
    setPassword('');
    setPermission('view_only');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (staff: StaffItem) => {
    setEditingStaff(staff);
    setName(staff.name || staff.email || staff.username);
    setEmail(staff.email || staff.username);
    setPassword('');
    setPermission(staff.permission === 'view_edit' ? 'view_edit' : 'view_only');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleCopyStoreKey = async () => {
    if (!storeKey) return;
    try {
      await navigator.clipboard.writeText(storeKey);
      setCopiedKey(true);
      toast.success('Store key copied!');
      setTimeout(() => setCopiedKey(false), 2000);
    } catch {}
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = password.trim();

    if (!editingStaff && (!cleanEmail || !cleanPass)) {
      setFormError('Please enter email and password.');
      return;
    }

    if (cleanPass && cleanPass.length < 6) {
      setFormError('Password must be at least 6 characters.');
      return;
    }

    setIsSaving(true);
    setFormError(null);

    try {
      const url = editingStaff
        ? `${apiBaseUrl}/admin_panel/staff/${editingStaff.id}/`
        : `${apiBaseUrl}/admin_panel/staff/`;
      const method = editingStaff ? 'PUT' : 'POST';

      const payload: any = {
        name: cleanName || (cleanEmail.includes('@') ? cleanEmail.split('@')[0] : cleanEmail) || (editingStaff ? editingStaff.name : 'Staff'),
        permission,
      };

      if (!editingStaff) {
        payload.email = cleanEmail;
        payload.password = cleanPass;
      } else {
        if (cleanEmail) payload.email = cleanEmail;
        if (cleanPass) payload.password = cleanPass;
      }

      const res = await adminFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      const payloadResp = json.data !== undefined ? json.data : json;

      if (res.ok && (json.success || payloadResp.success)) {
        toast.success(editingStaff ? 'Staff member updated' : 'Staff member created');
        setIsModalOpen(false);
        fetchStaff();
      } else {
        setFormError(payloadResp.error || json.error || 'Failed to save staff member.');
      }
    } catch (e: any) {
      setFormError('Network error while saving staff member.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteStaff = async () => {
    if (!staffToDelete) return;
    setIsDeleting(true);
    try {
      const res = await adminFetch(`${apiBaseUrl}/admin_panel/staff/${staffToDelete.id}/`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(data.message || 'Staff member deleted');
        setStaffToDelete(null);
        fetchStaff();
      } else {
        toast.error(data.error || 'Failed to delete staff member.');
      }
    } catch (e) {
      toast.error('Network error while deleting staff member.');
    } finally {
      setIsDeleting(false);
    }
  };

  if (!isOwner) {
    return (
      <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-sm max-w-lg mx-auto my-12 space-y-4">
        <Lock className="w-10 h-10 text-slate-400 mx-auto" />
        <h3 className="text-base font-bold text-slate-900">Restricted Access</h3>
        <p className="text-xs text-slate-500">
          Only the <strong>Owner</strong> account can access and manage team permissions.
        </p>
      </div>
    );
  }

  return (
    <div className="px-6 md:px-8 pt-2 pb-6 space-y-6 w-full">
      {/* Top Banner Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500 text-slate-950 shadow-xs">
              <Users className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Staff &amp; Access Control
            </h1>
          </div>
          <p className="text-xs text-slate-500">
            Create staff accounts with specific database permissions (View Only or View + Edit)
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenAdd}
          className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl transition-all shadow-sm active:scale-95 cursor-pointer self-start sm:self-auto"
        >
          <UserPlus className="w-4 h-4 text-amber-400" />
          <span>+ Add Staff Member</span>
        </button>
      </div>

      {/* Clean Store Info Bar */}
      {(storeKey || storeName || storeGstin) && (
        <div className="px-4 py-3 bg-white border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6">
            {storeName && (
              <div>
                <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Store Name</div>
                <div className="text-xs font-bold text-slate-900">{storeName}</div>
              </div>
            )}
            {storeGstin && (
              <div>
                <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">GSTIN</div>
                <div className="text-xs font-mono font-semibold text-slate-700">{storeGstin}</div>
              </div>
            )}
            {storeKey && (
              <div>
                <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Store Key</div>
                <div className="text-xs font-mono font-bold text-slate-900 tracking-wider">{storeKey}</div>
              </div>
            )}
          </div>
          {storeKey && (
            <button
              type="button"
              onClick={handleCopyStoreKey}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              {copiedKey ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
              <span>{copiedKey ? 'Copied' : 'Copy Store Key'}</span>
            </button>
          )}
        </div>
      )}

      {/* Staff Accounts Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-12 text-center flex flex-col items-center justify-center space-y-3">
            <Loader2 className="w-6 h-6 animate-spin text-amber-500" />
            <span className="text-xs text-slate-500 font-medium">Loading staff accounts...</span>
          </div>
        ) : staffList.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500 space-y-2">
            <p>No staff accounts created yet.</p>
            <p className="text-slate-400">Click &quot;+ Add Staff Member&quot; to grant team members database access.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="px-5 py-3.5">Name</th>
                  <th className="px-5 py-3.5">Email</th>
                  <th className="px-5 py-3.5">Role</th>
                  <th className="px-5 py-3.5">Permissions</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffList.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50/70 transition-colors">
                    {/* Name */}
                    <td className="px-5 py-3.5 font-bold text-slate-900">
                      {st.name}
                    </td>

                    {/* Email */}
                    <td className="px-5 py-3.5 font-mono text-slate-600 font-semibold">
                      {st.email || st.username}
                    </td>

                    {/* Role */}
                    <td className="px-5 py-3.5">
                      {st.role === 'owner' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/15 text-amber-950 font-bold border border-amber-300 shadow-2xs">
                          <ShieldCheck className="w-3.5 h-3.5 text-amber-700" />
                          <span>Owner</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 font-bold border border-slate-200">
                          <span>Staff</span>
                        </span>
                      )}
                    </td>

                    {/* Permissions */}
                    <td className="px-5 py-3.5">
                      {st.role === 'owner' ? (
                        <span className="inline-flex items-center gap-1 text-slate-700 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5 text-amber-600" />
                          <span>Full Access (Manage Everything)</span>
                        </span>
                      ) : st.permission === 'view_edit' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200 font-semibold">
                          <Edit3 className="w-3.5 h-3.5 text-emerald-700" />
                          <span>View + Edit Products &amp; Images</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-50 text-sky-900 border border-sky-200 font-semibold">
                          <Eye className="w-3.5 h-3.5 text-sky-700" />
                          <span>View Only Products</span>
                        </span>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="px-5 py-3.5 text-right space-x-2">
                      {st.role !== 'owner' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(st)}
                            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                            title="Edit Permissions or Password"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setStaffToDelete(st)}
                            className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Delete Staff Member"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <span className="text-[11px] text-slate-400 italic">Primary Account</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Staff Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-sm w-full border border-slate-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">
                {editingStaff ? `Edit: ${editingStaff.email || editingStaff.username}` : 'Add Staff Member'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveStaff} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Name
                </label>
                <input
                  type="text"
                  placeholder="Staff member name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-amber-500 outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Email
                </label>
                <input
                  required={!editingStaff}
                  type="email"
                  placeholder="staff@store.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-amber-500 outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {editingStaff ? 'New Password (optional)' : 'Password'}
                </label>
                <input
                  required={!editingStaff}
                  type="password"
                  placeholder={editingStaff ? 'Leave blank to keep current' : 'Minimum 6 characters'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-amber-500 outline-none"
                />
              </div>

              {/* Permissions Radio Selection */}
              <div className="space-y-1.5 pt-1">
                <label className="block font-semibold text-slate-700">
                  Permissions
                </label>

                <div className="grid grid-cols-2 gap-2">
                  {/* Option 1: View Only */}
                  <label className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-all ${permission === 'view_only' ? 'bg-sky-50 border-sky-400 text-sky-950 font-bold' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
                    <input
                      type="radio"
                      name="permission_choice"
                      value="view_only"
                      checked={permission === 'view_only'}
                      onChange={() => setPermission('view_only')}
                      className="text-sky-600 focus:ring-sky-500"
                    />
                    <span>View Only</span>
                  </label>

                  {/* Option 2: View + Edit */}
                  <label className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-all ${permission === 'view_edit' ? 'bg-emerald-50 border-emerald-400 text-emerald-950 font-bold' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
                    <input
                      type="radio"
                      name="permission_choice"
                      value="view_edit"
                      checked={permission === 'view_edit'}
                      onChange={() => setPermission('view_edit')}
                      className="text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>View + Edit</span>
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-1.5 bg-slate-900 hover:bg-black text-white rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {staffToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-sm w-full border border-slate-200 shadow-2xl p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Delete Staff Member</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to delete <strong>{staffToDelete.name}</strong> ({staffToDelete.email || staffToDelete.username})? They will immediately lose access to the system.
              </p>
            </div>
            <div className="flex justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStaffToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteStaff}
                disabled={isDeleting}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition-all shadow-md active:scale-95 disabled:opacity-50 flex items-center gap-1.5"
              >
                {isDeleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
