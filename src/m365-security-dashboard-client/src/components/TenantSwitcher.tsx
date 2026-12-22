import React, { useEffect, useState } from "react";
import { Building2, ChevronDown } from "lucide-react";
import { getActiveClientName, getSelectedTenantId, setSelectedTenantId, isMspMode } from "../services/api";
import { loadMyTenants, type MyTenants } from "../services/tenants";

/**
 * Header control that picks which client tenant every API call is scoped to.
 * Renders nothing for a single-tenant install, and a plain name for a user
 * assigned to only one client: the server picks it. Changing the selection reloads the app so no page keeps another tenant's data in state.
 */
export function TenantSwitcher() {
  const [mine, setMine] = useState<MyTenants | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!isMspMode()) return; // single-organisation install: nothing to switch
    loadMyTenants().then(r => {
      if (cancelled || !r.ok) return;
      setMine(r.value);
      // A stale local selection (tenant removed, or access revoked) must not
      // keep sending a header the server will reject.
      const stored = getSelectedTenantId();
      if (stored && !r.value.tenants.some(t => t.id === stored)) {
        setSelectedTenantId(null);
        window.location.reload();
      }
    });
    return () => { cancelled = true; };
  }, []);

  // The chip names the client every number on the page is for, even when there
  // is nothing to switch to (one client, or the list is still loading).
  const canSwitch = isMspMode() && !!mine && mine.tenants.length >= 2;
  const current = getSelectedTenantId() ?? mine?.current ?? "";
  const name = mine?.tenants.find(t => t.id === current)?.name ?? getActiveClientName();
  if (!canSwitch) {
    return name ? (
      <span className="hdr-chip" title="Every number on this page is for this client">
        <Building2 size={15} aria-hidden="true" /><span className="hdr-client">{name}</span>
      </span>
    ) : null;
  }

  return (
    // The real select lies over the chip: native keyboard and screen-reader
    // behaviour with the design's look.
    <label className="hdr-chip hdr-chip-select" title="Every number on this page is for this client">
      <Building2 size={15} aria-hidden="true" />
      <span className="hdr-client" aria-hidden="true">{name ?? "Select a client…"}</span>
      <ChevronDown size={13} className="hdr-chip-caret" aria-hidden="true" />
      <select
        aria-label="Client tenant"
        value={current}
        onChange={e => {
          const id = e.target.value || null;
          setSelectedTenantId(id);
          window.location.reload();
        }}
      >
        {!current && <option value="">Select a client…</option>}
        {mine!.tenants.map(t => (
          <option key={t.id} value={t.id}>
            {t.name}{!t.configured ? " (not connected)" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}
