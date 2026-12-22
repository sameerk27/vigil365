import React, { useState, useCallback, useEffect, useMemo } from "react";
import { Search } from "lucide-react";
import { AppRole, Tone } from "../services/types";
import { apiBase, apiFetch, useAuth, isMspMode } from "../services/api";
import { showInstallToast } from "../services/toast";
import { confirmAction } from "../services/confirm";
import { Card, Badge, EmptyState, LoadingSkeleton, InlineError, ExportDropdown, KpiTile, SortTh } from "../components/SharedComponents";
import { relTime, fmtDate, matchesQuery } from "../services/utils";
import { TenantAssignmentPicker } from "../components/TenantAssignmentPicker";
import { ApiTokensCard } from "../components/ApiTokensCard";
import { tenantApi, type ClientTenant } from "../services/tenants";

export interface ManagedUser {
  email: string;
  displayName?: string;
  role: AppRole;
  createdAt: string;
  lastSeenAt: string;
}

export interface AuditRow {
  id: number;
  timestamp: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId?: string;
  details?: string;
  ipAddress?: string;
  userAgent?: string;
  entryHash?: string;
  /** MSP mode: the client the action concerned; null = MSP-level. */
  tenantName?: string | null;
}

interface VerifyResult {
  valid: boolean;
  total: number;
  verified: number;
  legacyUnhashed: number;
  firstBrokenId?: number;
}

type UserSort = "name" | "email" | "role" | "seen";
const ROLE_ORDER: Record<string, number> = { Admin: 0, Analyst: 1, Viewer: 2 };
/** The API returns at most this many log entries, newest first. */
const AUDIT_CAP = 200;
/** Entries shown before "Show more". */
const AUDIT_PAGE = 25;
/** Written by the nightly clean-up. They would bury what people did. */
const ROUTINE_ACTION = "retention.prune";
/** An invited user who hasn't signed in has the earliest possible date as "last seen". */
const neverSeen = (u: ManagedUser) => new Date(u.lastSeenAt).getFullYear() <= 1;

export function UserManagementPage() {
  const { email: myEmail } = useAuth();
  const [users, setUsers] = useState<ManagedUser[] | null>(null);
  const [userSearch, setUserSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [userSort, setUserSort] = useState<UserSort>("name");
  const [userDir, setUserDir] = useState<"asc" | "desc">("asc");
  const onUserSort = (col: UserSort) => {
    if (col === userSort) setUserDir(d => d === "asc" ? "desc" : "asc");
    else { setUserSort(col); setUserDir(col === "seen" ? "desc" : "asc"); }
  };
  const [tokenCount, setTokenCount] = useState<number | null>(null);
  const [auditSearch, setAuditSearch] = useState("");
  const [auditScope, setAuditScope] = useState<"people" | "all">("people");
  const [auditShown, setAuditShown] = useState(AUDIT_PAGE);
  const shownUsers = useMemo(() => {
    const dir = userDir === "asc" ? 1 : -1;
    const name = (u: ManagedUser) => u.displayName || u.email;
    return (users ?? []).filter(u => (!roleFilter || u.role === roleFilter)
      && matchesQuery(userSearch, u.email, u.displayName))
      .sort((a, b) => dir * (userSort === "role" ? ROLE_ORDER[a.role] - ROLE_ORDER[b.role]
        : userSort === "email" ? a.email.localeCompare(b.email)
        : userSort === "seen" ? new Date(a.lastSeenAt).getTime() - new Date(b.lastSeenAt).getTime()
        : name(a).localeCompare(name(b))) || a.email.localeCompare(b.email));
  }, [users, userSearch, roleFilter, userSort, userDir]);
  const [audit, setAudit] = useState<AuditRow[] | null>(null);
  const shownAudit = useMemo(() => (audit ?? []).filter(a =>
    (auditScope === "all" || a.action !== ROUTINE_ACTION) && matchesQuery(auditSearch, a.actorEmail, a.action, a.targetId, a.targetType, a.details, a.tenantName, a.ipAddress)), [audit, auditSearch, auditScope]);
  // A failed read is not an empty list: "No users yet" / "No activity recorded
  // yet" would tell an Admin that nobody has access, or that nothing happened.
  const [usersError, setUsersError] = useState<string | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [addEmail, setAddEmail] = useState("");
  const [addRole, setAddRole] = useState<AppRole>("Viewer");
  const [addName, setAddName] = useState("");
  const [addInvite, setAddInvite] = useState(false);
  const [adding, setAdding] = useState(false);
  // MSP: which clients each non-Admin may see. Column only appears with >1 tenant.
  const [tenants, setTenants] = useState<ClientTenant[]>([]);
  const [assignments, setAssignments] = useState<Record<string, string[]>>({});

  const load = useCallback(async () => {
    const [t, a] = await Promise.all([tenantApi.list(), tenantApi.assignments()]);
    setTenants(t.ok ? t.value : []);
    setAssignments(a.ok ? a.value : {});
    setUsersError(null);
    try {
      const r = await apiFetch(`${apiBase}/api/admin/users`);
      if (r.ok) setUsers(await r.json()); else setUsersError(`Users request failed (${r.status})`);
    } catch { setUsersError("Could not reach the API"); }
    setAuditError(null);
    try {
      const a = await apiFetch(`${apiBase}/api/admin/audit-log`);
      if (a.ok) setAudit(await a.json()); else setAuditError(`Activity log request failed (${a.status})`);
    } catch { setAuditError("Could not reach the API"); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const changeRole = async (u: ManagedUser, role: AppRole) => {
    if (role === u.role) return;

    // Demoting yourself takes effect immediately and removes the admin UI you
    // would need to undo it. The server already blocks removing the LAST admin,
    // but with other admins present this was a single mis-click on your own row.
    const demotingSelf = u.email === myEmail && u.role === "Admin" && role !== "Admin";
    if (demotingSelf) {
      const ok = await confirmAction({
        title: "Remove your own Admin access?",
        message: `You are about to change your own role to ${role}. Admin controls — user management, API tokens, notification settings — will disappear immediately, and you will need another Admin to restore them.`,
        confirmLabel: `Yes, make me ${role}`,
        danger: true,
      });
      if (!ok) { await load(); return; } // reload to reset the select
    }

    setBusy(u.email);
    try {
      const r = await apiFetch(`${apiBase}/api/admin/users/${encodeURIComponent(u.email)}/role`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role }),
      });
      if (r.ok) { showInstallToast(`${u.email} is now ${role}`); await load(); }
      else { const e = await r.json().catch(() => ({})); showInstallToast(e.error ?? "Could not change role", "error"); }
    } catch { showInstallToast("Could not reach the API. Nothing was changed.", "error"); }
    finally { setBusy(null); }
  };

  const removeUser = async (u: ManagedUser) => {
    const ok = await confirmAction({
      title: `Remove ${u.email}?`,
      message: "They will immediately lose access to Vigil365. Their Microsoft 365 account is not affected, and the audit trail of their past actions is kept.",
      confirmLabel: "Remove access",
      danger: true,
    });
    if (!ok) return;
    setBusy(u.email);
    try {
      const r = await apiFetch(`${apiBase}/api/admin/users/${encodeURIComponent(u.email)}`, { method: "DELETE" });
      if (r.ok) { showInstallToast(`Removed ${u.email}`); await load(); }
      else { const e = await r.json().catch(() => ({})); showInstallToast(e.error ?? "Could not remove user", "error"); }
    } catch { showInstallToast("Could not reach the API. Nothing was changed.", "error"); }
    finally { setBusy(null); }
  };

  const addUser = async () => {
    const email = addEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) { showInstallToast("Enter a valid email address", "error"); return; }
    setAdding(true);
    try {
      const r = await apiFetch(`${apiBase}/api/admin/users`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, role: addRole, displayName: addName.trim() || null, sendInvite: addInvite }),
      });
      if (r.ok) {
        const d = await r.json().catch(() => ({}));
        if (addInvite && d.inviteError) showInstallToast(`Added ${email}, but email failed: ${d.inviteError}`, "error");
        else if (addInvite && d.inviteSent) showInstallToast(`Added ${email} as ${addRole} — invite sent`);
        else showInstallToast(`Added ${email} as ${addRole}`);
        setAddEmail(""); setAddName(""); setAddRole("Viewer"); setAddInvite(false); setShowAdd(false);
        await load();
      } else {
        const e = await r.json().catch(() => ({}));
        showInstallToast(e.error ?? "Could not add user", "error");
      }
    } catch { showInstallToast("Could not reach the API. Nothing was changed.", "error"); }
    finally { setAdding(false); }
  };

  const sendInvite = async (u: ManagedUser) => {
    setBusy(u.email);
    try {
      const r = await apiFetch(`${apiBase}/api/admin/users/${encodeURIComponent(u.email)}/invite`, { method: "POST" });
      if (r.ok) showInstallToast(`Invite email sent to ${u.email}`);
      else { const e = await r.json().catch(() => ({})); showInstallToast(e.error ?? "Could not send invite", "error"); }
    } catch { showInstallToast("Could not reach the API. Nothing was changed.", "error"); }
    finally { setBusy(null); }
  };

  const roleTone = (r: string): Tone => r === "Admin" ? "error" : r === "Analyst" ? "info" : "neutral";

  const [verify, setVerify] = useState<VerifyResult | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [exporting, setExporting] = useState(false);

  const exportAudit = async () => {
    setExporting(true);
    try {
      const r = await apiFetch(`${apiBase}/api/admin/audit-log/export`);
      if (!r.ok) { showInstallToast("Export failed", "error"); return; }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vigil365-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      // The server caps one export and keeps the newest entries; say so rather
      // than let a partial file pass as the whole log.
      const total = r.headers.get("X-Vigil-Export-Total");
      const rows = r.headers.get("X-Vigil-Export-Rows");
      if (total && rows) {
        showInstallToast(`Exported the newest ${Number(rows).toLocaleString()} of ${Number(total).toLocaleString()} entries. Older entries are not in this file.`, "info");
      } else {
        showInstallToast("Audit log exported");
      }
    } catch { showInstallToast("Export failed", "error"); }
    finally { setExporting(false); }
  };

  const verifyChain = async () => {
    setVerifying(true);
    try {
      const r = await apiFetch(`${apiBase}/api/admin/audit-log/verify`);
      if (!r.ok) { showInstallToast("Verification request failed", "error"); return; }
      const d: VerifyResult = await r.json();
      setVerify(d);
      // Severity must match meaning: a broken chain is the single most serious
      // signal this product emits — it must never render as a green success toast.
      showInstallToast(
        d.valid
          ? `Chain intact — ${d.verified} entries verified`
          : `Tampering detected at entry #${d.firstBrokenId}`,
        d.valid ? "success" : "error");
    } catch { showInstallToast("Verification request failed", "error"); }
    finally { setVerifying(false); }
  };

  const known = usersError ? null : users;
  const count = (role: AppRole) => (known ?? []).filter(u => u.role === role).length;

  return (
    <div className="page">
      <div className="kpi-row kpi-row-4">
        <KpiTile label="App users" value={known ? known.length : "—"} sub={!known?.length ? "" : known.some(neverSeen) ? `${known.filter(neverSeen).length} not signed in yet` : undefined}/>
        <KpiTile label="Admins" value={known ? count("Admin") : "—"} tone={known ? "error" : "neutral"}/>
        <KpiTile label="Analysts" value={known ? count("Analyst") : "—"}/>
        <KpiTile label="API tokens" value={tokenCount ?? "—"}/>
      </div>

      <Card title="Vigil365 users &amp; roles"
        badge={users && shownUsers.length !== users.length ? <Badge label={`${shownUsers.length} of ${users.length} users`} tone="neutral"/> : undefined}
        action={
          <div className="copilot-filters">
            <label className="search-box">
              <Search size={14} aria-hidden="true"/>
              <input className="search-input" aria-label="Search users" value={userSearch} onChange={e => setUserSearch(e.target.value)} placeholder="Name or email"/>
            </label>
            <select className="filter-sel" aria-label="Filter users by role" value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
              <option value="">All roles</option>
              <option value="Admin">Admin</option>
              <option value="Analyst">Analyst</option>
              <option value="Viewer">Viewer</option>
            </select>
            <ExportDropdown header filename="users.csv" scopeTotal={users?.length}
              rows={shownUsers.map(u => ({ Name:u.displayName ?? "", Email:u.email, Role:u.role, LastSeen:neverSeen(u) ? "" : u.lastSeenAt, Status:neverSeen(u) ? "Invited" : "Active" }))}/>
            <button className="btn-apply" onClick={() => setShowAdd(s => !s)}>{showAdd ? "Cancel" : "Add user"}</button>
          </div>
        }>
        {showAdd && (
          <div data-inline-style="inline-8b64f26f16">
            <input className="form-input" type="email" placeholder="user@domain.com"
              value={addEmail} onChange={e => setAddEmail(e.target.value)} data-inline-style="inline-b33e69fdee" />
            <input className="form-input" type="text" placeholder="Display name (optional)"
              value={addName} onChange={e => setAddName(e.target.value)} data-inline-style="inline-01a3bb680d" />
            <select className="filter-sel" value={addRole} onChange={e => setAddRole(e.target.value as AppRole)}>
              <option value="Admin">Admin</option>
              <option value="Analyst">Analyst</option>
              <option value="Viewer">Viewer</option>
            </select>
            <label data-inline-style="inline-d413cffa31" title="Sends a sign-in link via the SMTP server configured in Settings">
              <input type="checkbox" checked={addInvite} onChange={e => setAddInvite(e.target.checked)} />
              Send invite email
            </label>
            <button className="btn-apply" disabled={adding} onClick={addUser}>{adding ? "Adding…" : "Add"}</button>
            <button className="btn-export" onClick={() => setShowAdd(false)}>Cancel</button>
          </div>
        )}
        {usersError
          ? <InlineError title="Couldn't load users" message={`${usersError}.`} onRetry={load}/>
          : users === null
          ? <LoadingSkeleton type="table"/>
          : users.length === 0
          ? <EmptyState message="No users yet."/>
          : shownUsers.length === 0
          ? <EmptyState message="No users match these filters. Clear the search or choose All roles."/>
          : (
            <div className="tbl-wrap">
              <table className="data-tbl">
                <thead>
                  <tr>
                    <SortTh label="Name" col="name" sortBy={userSort} sortDir={userDir} onSort={onUserSort}/>
                    <SortTh label="Email" col="email" sortBy={userSort} sortDir={userDir} onSort={onUserSort}/>
                    <SortTh label="Role" col="role" sortBy={userSort} sortDir={userDir} onSort={onUserSort}/>
                    {isMspMode() && tenants.length > 1 && <th scope="col">Clients</th>}
                    <SortTh label="Last seen" col="seen" sortBy={userSort} sortDir={userDir} onSort={onUserSort}/>
                    <th scope="col">Status</th><th scope="col">Actions</th></tr>
                </thead>
                <tbody>
                  {shownUsers.map(u => (
                    <tr key={u.email}>
                      <td data-inline-style="inline-3d9df89ef8">
                        {u.displayName || "—"}
                        {u.email === myEmail && <span data-inline-style="inline-4ac97f251f">(you)</span>}
                      </td>
                      <td className="al-date">{u.email}</td>
                      <td><Badge label={u.role} tone={roleTone(u.role)}/></td>
                      {isMspMode() && tenants.length > 1 && (
                        <td>
                          <TenantAssignmentPicker email={u.email} role={u.role} tenants={tenants}
                            assigned={assignments[u.email] ?? []}
                            onChanged={(email, ids) => setAssignments(a => ({ ...a, [email]: ids }))} />
                        </td>
                      )}
                      <td className="al-date" title={neverSeen(u) ? "Never signed in" : fmtDate(u.lastSeenAt)}>{neverSeen(u) ? "Never" : (relTime(u.lastSeenAt) || fmtDate(u.lastSeenAt))}</td>
                      <td><Badge label={neverSeen(u) ? "Invited" : "Active"} tone={neverSeen(u) ? "info" : "good"}/></td>
                      <td data-inline-style="inline-a0c5370730">
                        <select
                           className="filter-sel" data-inline-style="inline-f236f28555"
                          aria-label={`Role for ${u.email}`} value={u.role} disabled={busy===u.email}
                          onChange={e => changeRole(u, e.target.value as AppRole)}
                        >
                          <option value="Admin">Admin</option>
                          <option value="Analyst">Analyst</option>
                          <option value="Viewer">Viewer</option>
                        </select>
                        <button className="btn-export" data-inline-style="inline-6ba117109b"
                          disabled={busy===u.email} onClick={() => sendInvite(u)}
                          title="Email this user a sign-in link (requires SMTP configured in Settings)">
                          {neverSeen(u) ? "Send invite" : "Resend invite"}
                        </button>
                        {u.email !== myEmail && (
                          <button className="btn-danger" data-inline-style="inline-6ba117109b"
                            disabled={busy===u.email} onClick={() => removeUser(u)} title="Remove user">Remove</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Card>
      <p className="pp-muted pp-note">
        Admins have full access, Analysts work on alerts, and Viewers can only read. Anyone in your organisation who signs in starts as a Viewer.
        Roles belong to Vigil365 and change nothing in Entra ID.
      </p>

      <div className="ov-more-hdr"><span>More detail</span></div>

      <ApiTokensCard onActiveCount={setTokenCount} />

      <Card title="Activity Log"
        badge={verify
          ? <Badge label={verify.valid ? "Chain verified" : "TAMPERED"} tone={verify.valid ? "good" : "error"}/>
          : <Badge label={!audit || auditError ? "—" : shownAudit.length !== audit.length ? `${shownAudit.length} of ${audit.length >= AUDIT_CAP ? "latest " : ""}${audit.length}` : `${audit.length >= AUDIT_CAP ? "latest " : ""}${audit.length} events`} tone="neutral"/>}
        action={
          <div className="copilot-filters">
            <label className="search-box">
              <Search size={14} aria-hidden="true"/>
              <input className="search-input" aria-label="Search the activity log" value={auditSearch} onChange={e => setAuditSearch(e.target.value)} placeholder="Person, action or target"/>
            </label>
            <select className="filter-sel" aria-label="Filter the activity log" value={auditScope} onChange={e => { setAuditScope(e.target.value as "people" | "all"); setAuditShown(AUDIT_PAGE); }}>
              <option value="people">Hide routine clean-up</option>
              <option value="all">All entries</option>
            </select>
            <button className="btn-apply" data-inline-style="inline-84a31235d6"
              disabled={verifying} onClick={verifyChain}
              title="Recompute the SHA-256 hash chain over every entry to prove the log hasn't been edited or truncated">
              {verifying ? "Verifying…" : "Verify integrity"}
            </button>
            <button className="btn-export" disabled={exporting} onClick={exportAudit}
              title="Download the full audit trail as CSV (the export itself is audited)">
              {exporting ? "Exporting…" : "Export CSV"}
            </button>
          </div>
        }>
        <div data-inline-style="inline-03fbcc5593">
          Append-only audit trail of security-relevant actions (sign-ins, user and role changes, settings).
          Entries are hash-chained — each row's hash covers the previous row's, so any tampering is detectable.
          {verify && !verify.valid && (
            <span data-inline-style="inline-7d860f012f">
              {" "}Integrity check failed at entry #{verify.firstBrokenId}. Investigate immediately.
            </span>
          )}
          {verify && verify.valid && verify.legacyUnhashed > 0 && (
            <span> Verified {verify.verified} hashed entries ({verify.legacyUnhashed} predate hashing).</span>
          )}
        </div>
        {auditError
          ? <InlineError title="Couldn't load the activity log" onRetry={load}
              message={`${auditError}. Entries may exist — this does not mean nothing was recorded.`}/>
          : audit === null
          ? <LoadingSkeleton type="table"/>
          : audit.length === 0
          ? <EmptyState message="No activity recorded yet."/>
          : shownAudit.length === 0
          ? <EmptyState message={`No entries match these filters.${audit.length >= AUDIT_CAP ? ` It covers the latest ${AUDIT_CAP}; export the log to look further back.` : ""}`}/>
          : (
            <div className="tbl-wrap">
              <table className="data-tbl">
                <thead>
                  <tr><th scope="col">When</th>{isMspMode() && <th scope="col">Client</th>}<th scope="col">Actor</th><th scope="col">Action</th><th scope="col">Target</th><th scope="col">Details</th><th scope="col">IP</th></tr>
                </thead>
                <tbody>
                  {shownAudit.slice(0, auditShown).map(a => (
                    <tr key={a.id}>
                      <td className="al-date" title={fmtDate(a.timestamp)}>{relTime(a.timestamp) || fmtDate(a.timestamp)}</td>
                      {isMspMode() && <td className="al-date">{a.tenantName ?? "MSP"}</td>}
                      <td className="al-date trunc cell-cap" title={a.actorEmail ?? undefined}>{a.actorEmail}</td>
                      <td><Badge label={a.action} tone="neutral"/></td>
                      <td className="al-date trunc cell-cap" title={a.targetId ?? undefined}>{a.targetId || a.targetType}</td>
                      <td data-inline-style="inline-af7da65b76">{a.details}</td>
                      <td className="al-date" title={a.userAgent || undefined}>{a.ipAddress || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {shownAudit.length > auditShown && (
                <div className="tbl-count">
                  Showing {auditShown} of {shownAudit.length}. <button type="button" className="ov-link" onClick={() => setAuditShown(n => n + AUDIT_PAGE)}>Show more</button>
                </div>
              )}
            </div>
          )}
      </Card>
    </div>
  );
}
