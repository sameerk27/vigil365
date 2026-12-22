import React, { useState, useMemo } from "react";
import { skuName } from "../services/skuNames";
import { Package, UserX, Search, Clock, UserCheck } from "lucide-react";
import { LicenseData, InactiveUsersData, PasswordExpiryData } from "../services/types";
import { fmtDate, expiryChip, seatUse } from "../services/utils";
import { KpiTile, Card, Badge, EmptyState, InlineError, InfoRow, ExportDropdown, SortTh } from "../components/SharedComponents";

/** Rows shown per password-expiry group before the table says what it is hiding. */
const PW_ROW_CAP = 10;

/** The API lists at most this many users per group and counts the list, so a full list means "or more". */
const USER_CAP = 20;
const capped = (n: number, cap = USER_CAP) => (n >= cap ? `${cap}+` : String(n));

type SkuSort = "name" | "purchased" | "consumed" | "available";

export function LicensesPage({ licenses, inactive, passwords }: {
  licenses: LicenseData|null; inactive: InactiveUsersData|null; passwords: PasswordExpiryData|null
}) {
  const [userSearch, setUserSearch] = useState("");
  const [inactiveSort, setInactiveSort] = useState<"days"|"alpha">("days");
  const [showLicensedOnly, setShowLicensedOnly] = useState(false);
  const [skuSearch, setSkuSearch] = useState("");

  const filteredInactive = useMemo(() => {
    let items = inactive?.inactive90 ?? [];
    if (showLicensedOnly) items = items.filter(u=>u.hasLicense);
    if (userSearch) { const q=userSearch.toLowerCase(); items=items.filter(u=>u.upn.toLowerCase().includes(q)||(u.name??'').toLowerCase().includes(q)); }
    if (inactiveSort==="days") items = [...items].sort((a,b)=>b.daysSince-a.daysSince);
    else items = [...items].sort((a,b)=>a.upn.localeCompare(b.upn));
    return items;
  }, [inactive, userSearch, inactiveSort, showLicensedOnly]);

  const [skuSort, setSkuSort] = useState<SkuSort>("purchased");
  const [skuDir, setSkuDir] = useState<"asc"|"desc">("desc");
  const onSkuSort = (col: SkuSort) => {
    if (col === skuSort) setSkuDir(d => d === "asc" ? "desc" : "asc");
    else { setSkuSort(col); setSkuDir(col === "name" ? "asc" : "desc"); }
  };
  const filteredSkus = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    const dir = skuDir === "asc" ? 1 : -1;
    return (licenses?.skus ?? []).filter(s => !q || `${s.name} ${skuName(s.name)}`.toLowerCase().includes(q))
      .sort((a, b) => dir * (skuSort === "name" ? skuName(a.name).localeCompare(skuName(b.name)) : a[skuSort] - b[skuSort]) || a.name.localeCompare(b.name));
  }, [licenses, skuSearch, skuSort, skuDir]);

  // A failed read comes back with zero totals; those must not look like real figures.
  const ready = !!licenses?.configured && !licenses.error;
  const inactiveReady = !!inactive?.configured && !inactive.error;
  const available = (licenses?.skus ?? []).reduce((n, s) => n + s.available, 0);
  const free = licenses?.freeSkus ?? [];
  const inactiveCount = capped(inactive?.inactive90Count ?? 0);
  return (
    <div className="page">
      <div className="kpi-row kpi-row-4">
        <KpiTile label="Total seats" value={ready ? licenses.totalPurchased.toLocaleString("en-GB") : "—"} sub="paid licences only"/>
        <KpiTile label="Assigned" value={ready ? licenses.totalConsumed.toLocaleString("en-GB") : "—"}
          sub={ready && licenses.totalPurchased ? `${Math.round(licenses.totalConsumed / licenses.totalPurchased * 100)}% of seats` : ""}/>
        <KpiTile label="Available" value={ready ? available.toLocaleString("en-GB") : "—"} sub="owned but not assigned"/>
        <KpiTile label="Inactive users" value={inactiveReady ? inactiveCount : "—"} sub="no sign-in for 90 days, or never"
          tone={!inactiveReady ? "neutral" : inactive.inactive90Count ? "warning" : "good"}/>
      </div>

      <Card title="Licence inventory"
        badge={ready ? <Badge label={`${filteredSkus.length} of ${licenses.skus.length}`} tone="neutral"/> : undefined}
        action={ready && licenses.skus.length > 0 ? (
          <div className="copilot-filters">
            <label className="search-box">
              <Search size={14} aria-hidden="true"/>
              <input className="search-input" aria-label="Search licences" value={skuSearch} onChange={e=>setSkuSearch(e.target.value)} placeholder="Licence name"/>
            </label>
            <ExportDropdown header filename="licenses.csv" rows={filteredSkus.map(s=>({ Licence:skuName(s.name), Code:s.name, Owned:s.purchased, Assigned:s.consumed, Available:s.available }))}/>
          </div>
        ) : undefined}>
        {!ready
          ? (licenses?.error
              ? <InlineError title="Licences couldn't be read" perm="Organization.Read.All" message={licenses.error}/>
              : <EmptyState icon={<Package size={28}/>} message={licenses ? "Connect Microsoft Graph in Setup to see licences." : "Licences haven't loaded. Refresh to try again."}/>)
          : licenses.skus.length === 0 ? <EmptyState icon={<Package size={28}/>} message="No paid licences with enabled seats."/>
          : filteredSkus.length === 0 ? <EmptyState message="No licences match this search."/>
          : <div className="tbl-wrap">
              <table className="data-tbl" aria-label="Licence inventory">
                <thead><tr>
                  <SortTh label="Licence" col="name" sortBy={skuSort} sortDir={skuDir} onSort={onSkuSort}/>
                  <SortTh label="Owned" col="purchased" sortBy={skuSort} sortDir={skuDir} onSort={onSkuSort}/>
                  <SortTh label="Assigned" col="consumed" sortBy={skuSort} sortDir={skuDir} onSort={onSkuSort}/>
                  <SortTh label="Available" col="available" sortBy={skuSort} sortDir={skuDir} onSort={onSkuSort}/>
                  <th scope="col">Use</th>
                </tr></thead>
                <tbody>
                  {filteredSkus.map(s => (
                    <tr key={s.name}>
                      <td><span className="al-title">{skuName(s.name)}</span>{skuName(s.name) !== s.name && <div className="al-desc">{s.name}</div>}</td>
                      <td>{s.purchased.toLocaleString("en-GB")}</td>
                      <td>{s.consumed.toLocaleString("en-GB")}</td>
                      <td>{s.available.toLocaleString("en-GB")}</td>
                      <td><Badge {...seatUse({ enabled: s.purchased, consumed: s.consumed })}/></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>}
        {ready && free.length > 0 && (
          <p className="lic-free">Free and trial licences, not counted above: {free.map(f => `${skuName(f.name)} (${f.consumed.toLocaleString("en-GB")} assigned)`).join(", ")}.</p>
        )}
      </Card>

      <div className="ov-more-hdr"><span>More detail</span></div>

        <Card title="Inactive users"
          badge={<Badge label={`${filteredInactive.length} of ${inactiveCount}`} tone={(inactive?.inactive90Count??0)>0?"warning":"good"}/>}
          action={(inactive?.configured && (inactive?.inactive90Count??0)>0) ? (
            <div data-inline-style="inline-8da89a75a7">
              <label className="search-box" data-inline-style="inline-1fc8e3ac15">
                <Search size={14}/>
                <input value={userSearch} onChange={e=>setUserSearch(e.target.value)}
                  placeholder="Search UPN or name…" className="search-input"/>
              </label>
              <select value={inactiveSort} onChange={e=>setInactiveSort(e.target.value as "days"|"alpha")} className="filter-sel" data-inline-style="inline-1c8c76b2ad">
                <option value="days">Sort: Most inactive</option>
                <option value="alpha">Sort: A–Z</option>
              </select>
              <label className="toggle-label">
                <input type="checkbox" checked={showLicensedOnly} onChange={e=>setShowLicensedOnly(e.target.checked)}/>
                Licensed only
              </label>
              <ExportDropdown rows={filteredInactive.map(u=>({ UPN:u.upn, Name:u.name??"", LastSignIn:u.lastSignIn??"Never", DaysSince:u.daysSince, HasLicense:u.hasLicense }))} filename="inactive-users.csv"/>
              {(userSearch||showLicensedOnly)&&<button className="btn-apply" data-inline-style="inline-84a31235d6" onClick={()=>{setUserSearch("");setShowLicensedOnly(false);}}>Clear</button>}
            </div>
          ) : undefined}>
          {!inactiveReady
            ? <EmptyState icon={<UserX size={28}/>} message={!inactive ? "Inactive users haven't loaded. Refresh to try again." : (inactive.error ?? "Requires AuditLog.Read.All + Directory.Read.All")}/>
            : inactive.inactive90Count===0
              ? <EmptyState icon={<UserCheck size={28}/>} message="No user has gone 90 days without signing in."/>
              : <>

                  <div className="alert-list">
                    {filteredInactive.length===0&&<div className="td-empty" data-inline-style="inline-43eb55eaea">No users match the filter.</div>}
                    {filteredInactive.slice(0,15).map((u,i)=>(
                      <div key={i} className="al-item al-item-noclick">
                        <UserX size={14} color="var(--status-warn-icon)"/>
                        <div className="al-body">
                          <div className="al-title">{u.upn}</div>
                          <div className="al-desc">{u.lastSignIn?`Last seen ${fmtDate(u.lastSignIn)}`:"Never signed in"}</div>
                        </div>
                        <div data-inline-style="inline-882e0924c7">
                          {u.hasLicense&&<Badge label="Licensed" tone="warning"/>}
                          <span className={`al-date days-chip ${u.daysSince>90?"over90":""}`}>{u.daysSince>=0?`${u.daysSince}d ago`:"Never"}</span>
                        </div>
                      </div>
                    ))}
                    {filteredInactive.length>15&&<div className="more-link">{filteredInactive.length-15} more — use search to narrow</div>}
                    {inactive.inactive90Count >= USER_CAP && <p className="lic-free">Vigil365 reads the first {USER_CAP} inactive users. There may be more; Microsoft Entra has the full list.</p>}
                  </div>
                </>
          }
        </Card>

      <Card title="Password expiry" badge={<Badge label={passwords?.configured && !passwords.error ? `${capped(passwords.expiringSoonCount)} expiring · ${capped(passwords.expiredCount)} expired` : "Not read"} tone={!passwords?.configured || passwords.error ? "neutral" : passwords.expiringSoonCount+passwords.expiredCount>0?"warning":"good"}/>}
        action={passwords?.configured && passwords.expired.length + passwords.expiringSoon.length > 0 ? <ExportDropdown filename="password-expiry.csv"
          rows={[...passwords.expired, ...passwords.expiringSoon].map(u => ({ UPN:u.upn, Name:u.name??"", DaysUntilExpiry:u.daysUntilExpiry, LastChanged:u.lastChanged??"" }))}/> : undefined}>
        {!passwords?.configured || passwords.error
          ? <EmptyState message={passwords?.error??"Requires User.Read.All permission"}/>
          : <div className="tbl-wrap">
              <p className="rec-intro">Dates assume passwords expire after 90 days. If your organisation uses another period, or passwords never expire, ignore them.</p>
              <table className="data-tbl">
                <thead><tr><th scope="col">User</th><th scope="col">Days Until Expiry</th><th scope="col">Last Changed</th><th scope="col">Status</th></tr></thead>
                <tbody>
                  {passwords.expired.slice(0,PW_ROW_CAP).map((u,i)=>{
                    const c=expiryChip(u.daysUntilExpiry);
                    return (
                    <tr key={`exp-${i}`}>
                      <td><div className="al-title">{u.upn}</div></td>
                      <td><span className={`expiry-chip ${c.cls}`}><Clock size={11}/>{c.label}</span></td>
                      <td className="al-date">{fmtDate(u.lastChanged)}</td>
                      <td><Badge label="Expired" tone="error"/></td>
                    </tr>
                  );})}
                  {passwords.expiringSoon.slice(0,PW_ROW_CAP).map((u,i)=>{
                    const c=expiryChip(u.daysUntilExpiry);
                    return (
                    <tr key={`soon-${i}`}>
                      <td><div className="al-title">{u.upn}</div></td>
                      <td><span className={`expiry-chip ${c.cls}`}><Clock size={11}/>{c.label}</span></td>
                      <td className="al-date">{fmtDate(u.lastChanged)}</td>
                      <td><Badge label={u.daysUntilExpiry<=3?"Critical":"Expiring Soon"} tone={u.daysUntilExpiry<=3?"error":"warning"}/></td>
                    </tr>
                  );})}
                  {/* The card badge states the full counts, so a silently capped
                      table made the two disagree — and it capped the *expired*
                      list, the more urgent one, while showing every
                      expiring-soon row. Cap both, and say what is hidden. */}
                  {(passwords.expired.length>PW_ROW_CAP||passwords.expiringSoon.length>PW_ROW_CAP)&&(
                    <tr><td colSpan={4} className="td-empty">
                      Showing the first {PW_ROW_CAP} of each group
                      {passwords.expired.length>PW_ROW_CAP&&` · ${passwords.expired.length-PW_ROW_CAP} more expired`}
                      {passwords.expiringSoon.length>PW_ROW_CAP&&` · ${passwords.expiringSoon.length-PW_ROW_CAP} more expiring soon`}
                      . Export to see up to {USER_CAP} of each.
                    </td></tr>
                  )}
                  {passwords.expired.length===0&&passwords.expiringSoon.length===0&&(
                    <tr><td colSpan={4} className="td-empty">No passwords expiring in the next 14 days</td></tr>
                  )}
                </tbody>
              </table>
              <div className="info-rows" data-inline-style="inline-f2fecb34dc">
                <InfoRow label="Never-expire accounts" value={capped(passwords.neverExpiresCount, 10)} tone={passwords.neverExpiresCount>=10?"warning":"neutral"}/>
                <InfoRow label="Total users checked" value={passwords.totalUsers}/>
              </div>
            </div>
        }
      </Card>
    </div>
  );
}
