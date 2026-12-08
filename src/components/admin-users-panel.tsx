import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Search, Trash2, UserPlus, Users } from "lucide-react";

import { IdentityStatusBadge } from "@/components/status-badge";
import type { RegistrationAccountType } from "@/lib/auth-form-schemas";
import {
  adminManageUsersServerFn,
  PRIMARY_ADMIN_EMAIL,
  type AdminManagedUserRow,
} from "@/lib/server-actions";
import { US_STATES } from "@/lib/us-states";
import type { IdentityStatus } from "@/types/database";

const IDENTITY_STATUSES: readonly IdentityStatus[] = [
  "not_started",
  "pending_review",
  "under_review",
  "needs_resubmission",
  "verified",
  "rejected",
  "escalated",
];

function toIdentityStatus(value: string): IdentityStatus {
  return (IDENTITY_STATUSES as readonly string[]).includes(value)
    ? (value as IdentityStatus)
    : "not_started";
}

export function AdminUsersPanel({
  accessToken,
  currentUserId,
}: {
  accessToken: string;
  currentUserId: string | null;
}) {
  const [users, setUsers] = useState<AdminManagedUserRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");

  // Add-user form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newFullName, setNewFullName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newAccountType, setNewAccountType] = useState<RegistrationAccountType>("buyer");
  const [newStateCode, setNewStateCode] = useState("");
  const [creating, setCreating] = useState(false);

  // Delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await adminManageUsersServerFn({
        data: { accessToken, operation: "list_users" },
      });
      if (data && "error" in data && data.error) {
        setError(String(data.error));
      } else if (data && "users" in data && Array.isArray(data.users)) {
        setUsers(data.users);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load users.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      [u.fullName, u.email, u.accountType, u.stateCode ?? "", ...u.roles]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [users, search]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setCreating(true);
    try {
      const data = await adminManageUsersServerFn({
        data: {
          accessToken,
          operation: "create_user",
          fullName: newFullName,
          email: newEmail,
          password: newPassword,
          accountType: newAccountType,
          stateCode: newStateCode,
        },
      });
      if (data && "error" in data && data.error) {
        setError(String(data.error));
        return;
      }
      setMessage((data && "message" in data && data.message) || "User created.");
      setNewFullName("");
      setNewEmail("");
      setNewPassword("");
      setNewAccountType("buyer");
      setNewStateCode("");
      setShowAddForm(false);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create user.");
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(targetUserId: string) {
    setError("");
    setMessage("");
    setDeletingId(targetUserId);
    try {
      const data = await adminManageUsersServerFn({
        data: { accessToken, operation: "delete_user", targetUserId },
      });
      if (data && "error" in data && data.error) {
        setError(String(data.error));
        return;
      }
      setMessage((data && "message" in data && data.message) || "User removed.");
      setConfirmDeleteId(null);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete user.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Users className="h-5 w-5 text-primary" />
            User Accounts ({users.length})
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            View every registered account, add a Buyer or Seller, or permanently remove an account.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground"
        >
          <UserPlus className="h-4 w-4" />
          {showAddForm ? "Close" : "Add User"}
        </button>
      </div>

      {showAddForm && (
        <form
          onSubmit={handleCreate}
          className="grid gap-3 rounded-xl border border-border bg-surface-soft p-4 md:grid-cols-2"
        >
          <div>
            <label htmlFor="new-user-name" className="mb-1 block text-xs font-semibold">
              Full Legal Name
            </label>
            <input
              id="new-user-name"
              className="form-input"
              value={newFullName}
              onChange={(e) => setNewFullName(e.target.value)}
              maxLength={100}
              required
            />
          </div>
          <div>
            <label htmlFor="new-user-email" className="mb-1 block text-xs font-semibold">
              Email
            </label>
            <input
              id="new-user-email"
              type="email"
              className="form-input"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              maxLength={255}
              required
            />
          </div>
          <div>
            <label htmlFor="new-user-password" className="mb-1 block text-xs font-semibold">
              Temporary Password
            </label>
            <input
              id="new-user-password"
              type="password"
              autoComplete="new-password"
              className="form-input"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={8}
              maxLength={128}
              placeholder="At least 8 characters"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-user-role" className="mb-1 block text-xs font-semibold">
                Role
              </label>
              <select
                id="new-user-role"
                className="form-input"
                value={newAccountType}
                onChange={(e) => setNewAccountType(e.target.value as RegistrationAccountType)}
              >
                <option value="buyer">Buyer</option>
                <option value="seller">Seller</option>
              </select>
            </div>
            <div>
              <label htmlFor="new-user-state" className="mb-1 block text-xs font-semibold">
                US State
              </label>
              <select
                id="new-user-state"
                className="form-input"
                value={newStateCode}
                onChange={(e) => setNewStateCode(e.target.value)}
                required
              >
                <option value="" disabled>
                  Select state
                </option>
                {US_STATES.map((st) => (
                  <option key={st.code} value={st.code}>
                    {`${st.name} (${st.code})`}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-primary px-5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
            >
              {creating ? "Creating..." : "Create Account"}
            </button>
            <span className="ml-3 text-[11px] text-muted-foreground">
              The email is marked verified; share the temporary password with the user securely.
            </span>
          </div>
        </form>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
        <input
          type="search"
          aria-label="Search users"
          className="form-input pl-9"
          placeholder="Search by name, email, role, or US state..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {error && <p className="form-message form-message-error">{error}</p>}
      {message && <p className="form-message form-message-info">{message}</p>}

      {loading ? (
        <div className="h-36 animate-pulse rounded-xl bg-muted" />
      ) : filteredUsers.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No user accounts found.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {filteredUsers.map((u) => {
            const isProtected =
              u.id === currentUserId ||
              u.email.toLowerCase() === PRIMARY_ADMIN_EMAIL ||
              u.roles.includes("super_admin");
            const stateName = US_STATES.find((st) => st.code === u.stateCode)?.name;
            return (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">{u.fullName}</span>
                    <span className="rounded-full bg-surface-blue px-2.5 py-0.5 text-[11px] font-semibold uppercase text-primary">
                      {u.accountType}
                    </span>
                    {u.roles
                      .filter((r) => r === "admin" || r === "super_admin")
                      .map((r) => (
                        <span
                          key={r}
                          className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800"
                        >
                          {r}
                        </span>
                      ))}
                    <IdentityStatusBadge status={toIdentityStatus(u.identityStatus)} />
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {u.email} &middot; State:{" "}
                    {u.stateCode ? `${stateName ?? u.stateCode} (${u.stateCode})` : "Not set"}{" "}
                    &middot; Joined {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : "—"}
                  </p>
                </div>

                {isProtected ? (
                  <span className="text-[11px] font-semibold text-muted-foreground">Protected</span>
                ) : confirmDeleteId === u.id ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                    <span>Permanently delete this account and its files?</span>
                    <button
                      type="button"
                      disabled={deletingId === u.id}
                      onClick={() => handleDelete(u.id)}
                      className="min-h-[34px] rounded-lg bg-red-600 px-3 font-semibold text-white disabled:opacity-60"
                    >
                      {deletingId === u.id ? "Deleting..." : "Confirm Delete"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-[34px] rounded-lg border border-border bg-card px-3 font-semibold text-foreground"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(u.id)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove Account
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
