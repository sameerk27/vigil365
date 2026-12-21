import React, { Fragment, useState, useEffect, useMemo } from "react";
import { ExternalLink, CheckCircle2, AlertTriangle, ChevronRight, RefreshCw, Search } from "lucide-react";
import { SecurityRecommendation, CaGapFinding } from "../services/types";
import { recApi, caApi } from "../services/api";
import { KpiTile, Card, Badge, EmptyState, LoadingSkeleton, ExportDropdown, SectionNotes, SortTh } from "../components/SharedComponents";
import { sevTone, severityRank } from "../services/utils";

type SortCol = "title" | "category" | "severity" | "affected";

// ─── Findings hub: fold analyzer findings into the recommendation format ──────
// CA gap analysis and SharePoint/OneDrive sharing posture produce the same
// shape of insight (finding + why + remediation). Surfacing them here keeps ONE
// place to answer "what should I fix?", instead of three scattered cards.

function findingToRec(f: CaGapFinding, idx: number, source: "ca" | "sharing"): SecurityRecommendation {
  return {
    id: `${source}-${idx}`,
    category: source === "ca" ? "Conditional Access" : "SharePoint & OneDrive",
    title: f.title,
    severity: f.severity,
    affectedCount: 0,
    whyItMatters: f.detail,
    remediationSteps: [f.recommendation],
    portalBladeName: source === "ca" ? "Entra — Conditional Access" : "SharePoint admin — Sharing",
    portalDeepLink: source === "ca"
      ? "https://entra.microsoft.com/#view/Microsoft_AAD_ConditionalAccess/ConditionalAccessBlade/~/Policies"
      : "https://admin.microsoft.com/sharepoint?page=sharing&modern=true",
  };
}

export function RecommendationsPage() {
  const [recommendations, setRecommendations] = useState<SecurityRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [unread, setUnread] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<SortCol>("severity");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const onSort = (col: SortCol) => {
    if (sortBy === col) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortBy(col); setSortDir(col === "affected" ? "desc" : "asc"); }
  };

  const loadData = async () => {
    setLoading(true);
    setError(null);
    // Each source loads independently — a failing analyzer never blanks the hub.
    const [recs, gaps, sharing] = await Promise.all([
      recApi.getRecommendations().catch(() => null),
      caApi.getGaps().catch(() => null),
      caApi.getSharingPosture().catch(() => null),
    ]);
    const merged: SecurityRecommendation[] = [
      ...(recs ?? []),
      ...(gaps?.findings ?? []).map((f, i) => findingToRec(f, i, "ca")),
      ...(sharing?.findings ?? []).map((f, i) => findingToRec(f, i, "sharing")),
    ].sort((a, b) => severityRank(a.severity) - severityRank(b.severity));

    if (recs === null && gaps === null && sharing === null) {
      setError("Could not load recommendations — the API request failed. Refresh to retry.");
    } else {
      setRecommendations(merged);
      // One missing source must not read as "nothing to fix" there.
      setUnread([
        recs === null ? "Recommendations from collected alerts could not be loaded, so this list is incomplete." : "",
        gaps === null || gaps.error ? "The Conditional Access gap analysis could not be read, so its findings are missing." : "",
        sharing === null || sharing.error ? "SharePoint and OneDrive sharing settings could not be read, so their findings are missing." : "",
      ].filter(Boolean));
    }
    setLoading(false);
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    set.add("All");
    recommendations.forEach(r => set.add(r.category));
    return Array.from(set);
  }, [recommendations]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const dir = sortDir === "asc" ? 1 : -1;
    return recommendations.filter(r => (selectedCategory === "All" || r.category === selectedCategory)
      && (!severity || r.severity === severity)
      && (!q || [r.title, r.category, r.whyItMatters].some(v => v.toLowerCase().includes(q))))
      .sort((a, b) => {
        const by = sortBy === "title" ? a.title.localeCompare(b.title)
          : sortBy === "category" ? a.category.localeCompare(b.category)
          : sortBy === "affected" ? a.affectedCount - b.affectedCount
          : severityRank(a.severity) - severityRank(b.severity);
        return by * dir || severityRank(a.severity) - severityRank(b.severity) || b.affectedCount - a.affectedCount;
      });
  }, [recommendations, selectedCategory, severity, search, sortBy, sortDir]);

  const criticalCount = useMemo(() => recommendations.filter(r => r.severity === "critical").length, [recommendations]);
  const highCount = useMemo(() => recommendations.filter(r => r.severity === "high").length, [recommendations]);
  const totalAffected = useMemo(() => recommendations.reduce((acc, r) => acc + r.affectedCount, 0), [recommendations]);

  // Until something has loaded, a zero would read as "nothing to fix".
  const ready = !loading && !error;
  const count = (n: number) => (ready ? n : "—");

  return (
    <div className="page">
      <SectionNotes notes={unread}/>
      <div className="kpi-row kpi-row-4">
        <KpiTile label="Open" value={count(recommendations.length)} sub="recommendations"/>
        <KpiTile label="Critical" value={count(criticalCount)} tone={!ready ? "neutral" : criticalCount > 0 ? "error" : "good"} sub={!ready ? "" : criticalCount > 0 ? "fix these first" : "none open"}/>
        <KpiTile label="High" value={count(highCount)} tone={!ready ? "neutral" : highCount > 0 ? "warning" : "good"} sub={!ready ? "" : highCount > 0 ? "plan these next" : "none open"}/>
        <KpiTile label="Affected" value={count(totalAffected)} sub="users, devices and mailboxes"/>
      </div>

      <Card title="All recommendations"
        badge={<Badge label={`${filtered.length} of ${recommendations.length}`} tone="neutral"/>}
        action={
          <div className="copilot-filters">
            <label className="search-box">
              <Search size={14} aria-hidden="true"/>
              <input className="search-input" aria-label="Search recommendations" value={search} onChange={e => setSearch(e.target.value)} placeholder="Title, category or reason"/>
            </label>
            <select className="filter-sel" aria-label="Filter by severity" value={severity} onChange={e => setSeverity(e.target.value)}>
              <option value="">All severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <ExportDropdown filename="recommendations.csv" scopeTotal={recommendations.length}
              rows={filtered.map(r => ({ Severity:r.severity, Category:r.category, Title:r.title, Affected:r.affectedCount, Why:r.whyItMatters, Fix:r.remediationSteps.join(" "), Portal:r.portalDeepLink }))}/>
            <button className="btn-export" onClick={loadData} disabled={loading}>
              <RefreshCw size={13} className={loading ? "spin" : undefined} /> Refresh
            </button>
          </div>
        }>
        <p className="rec-intro">
          Vigil365 never changes your tenant: you make each fix yourself in Microsoft's own portals.
          Select a recommendation to see why it matters and the steps to fix it.
        </p>
        <div className="rec-cats" role="group" aria-label="Filter by category">
          {categories.map(cat => (
            <button key={cat} type="button" onClick={() => setSelectedCategory(cat)} aria-pressed={selectedCategory === cat}
              className={selectedCategory === cat ? "btn-apply" : "btn-export"}>
              {cat} ({cat === "All" ? recommendations.length : recommendations.filter(r => r.category === cat).length})
            </button>
          ))}
        </div>

        {loading ? (
          <LoadingSkeleton type="table" />
        ) : error ? (
          <EmptyState icon={<AlertTriangle size={28} />} message={error} />
        ) : filtered.length === 0 ? (
          <EmptyState icon={<CheckCircle2 size={28} />} message={search || severity ? "No recommendations match these filters. Clear the search or choose All severities." : unread.length ? "No recommendations from the sources that could be read." : "No recommendations in this category. Your tenant matches the baseline criteria."} />
        ) : (
          <div className="tbl-wrap">
            <table className="data-tbl">
              <thead>
                <tr>
                  <SortTh label="Recommendation" col="title" sortBy={sortBy} sortDir={sortDir} onSort={onSort}/>
                  <SortTh label="Category" col="category" sortBy={sortBy} sortDir={sortDir} onSort={onSort}/>
                  <SortTh label="Severity" col="severity" sortBy={sortBy} sortDir={sortDir} onSort={onSort}/>
                  <SortTh label="Affected" col="affected" sortBy={sortBy} sortDir={sortDir} onSort={onSort}/>
                  <th scope="col">Fix</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(item => {
                  const isExpanded = expandedId === item.id;
                  return (
                    <Fragment key={item.id}>
                      <tr>
                        <td>
                          <button type="button" className="posture-check rec-toggle" aria-expanded={isExpanded} onClick={() => setExpandedId(isExpanded ? null : item.id)}>
                            <ChevronRight size={14} aria-hidden="true" className={isExpanded ? "rec-chev is-open" : "rec-chev"}/>{item.title}
                          </button>
                        </td>
                        <td>{item.category}</td>
                        <td><Badge label={item.severity} tone={sevTone(item.severity)}/></td>
                        <td>{item.affectedCount > 0 ? item.affectedCount : <span className="pp-muted">—</span>}</td>
                        <td className="al-date">
                          <a className="tbl-link" href={item.portalDeepLink} target="_blank" rel="noopener noreferrer" aria-label={`Open ${item.portalBladeName} to fix: ${item.title}`}>
                            Open portal <ExternalLink size={12} aria-hidden="true"/>
                          </a>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="rec-detail">
                          <td colSpan={5}>
                            <div className="rec-detail-grid">
                              <div>
                                <div className="dm-section-hdr">Why this matters</div>
                                <p>{item.whyItMatters}</p>
                              </div>
                              <div>
                                <div className="dm-section-hdr">How to fix it</div>
                                <ol>{item.remediationSteps.map((step, idx) => <li key={idx}>{step}</li>)}</ol>
                                <p className="pp-muted">Where: {item.portalBladeName}</p>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
