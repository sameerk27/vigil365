import React, { useEffect, useState } from "react";
import { Check, ChevronRight, X } from "lucide-react";
import { apiBase, apiFetch, crossNavigate } from "../services/api";
import { Badge, Card, InlineError } from "./SharedComponents";

type SetupStep = { key: string; label: string; done: boolean; hint: string; page: string };
type SetupStatus = { complete: boolean; completedCount: number; totalCount: number; steps: SetupStep[]; /** Optional permissions that are missing. */ permissionNote?: string | null };

/** The server marks permissions done when no source has failed, which is also true before anything
 *  has been collected. Until a collection finishes, nothing has been checked. */
const readSteps = (steps: SetupStep[]): SetupStep[] => {
  const collected = steps.find(s => s.key === "collection")?.done ?? true;
  return steps.map(s => s.key === "permissions" && s.done && !collected
    ? { ...s, done: false, hint: "Checked when the first collection finishes." } : s);
};

const DISMISS_KEY = "vigil365-setup-checklist-dismissed";

/**
 * First-run onboarding. A fresh install lands on an Overview full of empty
 * cards with no indication of what to do; this turns that into an ordered
 * "do these things" list driven by real backend state (/api/setup/status).
 *
 * Self-hides once every step is done, and can be dismissed early (persisted per
 * browser) so it does not nag an established install — but reappears if a step
 * later regresses, since that is a real problem worth surfacing again.
 *
 * `always` is for the Setup page, where the list is the point: it stays when
 * complete, can't be dismissed, and says so when the status can't be read.
 */
export function SetupChecklist({ refreshKey, always = false }: { refreshKey: number; always?: boolean }) {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === "1");

  useEffect(() => {
    let cancelled = false;
    apiFetch(`${apiBase}/api/setup/status`)
      .then(r => r.ok ? r.json() : Promise.reject())
      .then((d: SetupStatus) => { if (!cancelled) { setStatus(d); setFailed(false); } })
      .catch(() => { if (!cancelled) { setStatus(null); setFailed(true); } });
    return () => { cancelled = true; };
  }, [refreshKey]);

  if (!status) return always && failed
    ? <Card title="Setup checklist"><InlineError title="Couldn't load the checklist" message="Refresh the page to try again. This does not mean setup is incomplete."/></Card>
    : null;
  const steps = readSteps(status.steps);
  const doneCount = steps.filter(s => s.done).length;
  // Overview is for the security figures, so it lists only what is left to do.
  const shown = always ? steps : steps.filter(s => !s.done);

  // Once everything is done, clear any stale dismissal and stop rendering.
  if (status.complete) {
    if (localStorage.getItem(DISMISS_KEY)) localStorage.removeItem(DISMISS_KEY);
    if (!always) return null;
  }

  // Dismissed early, and nothing has regressed since — stay quiet.
  if (dismissed && !always) return null;

  const dismiss = () => { localStorage.setItem(DISMISS_KEY, "1"); setDismissed(true); };

  return (
    <Card title={always ? "Setup checklist" : "Finish setting up Vigil365"}
      badge={<Badge label={`${doneCount} of ${steps.length} complete`} tone={doneCount === steps.length ? "good" : "warning"}/>}
      action={always ? undefined :
        <button type="button" className="setup-dismiss" onClick={dismiss}
          title="Hide this checklist (it returns if a step regresses)" aria-label="Hide setup checklist">
          <X size={14}/>
        </button>
      }>
      <ol className="setup-steps">
        {shown.map(step => (
          <li key={step.key} className={`setup-step ${step.done ? "done" : ""}`}>
            <span className={`setup-tick${step.done ? " done" : ""}`} role="img" aria-label={step.done ? "Done" : "Not done"}>
              {step.done && <Check size={13} strokeWidth={3} aria-hidden="true"/>}
            </span>
            <div className="setup-step-body">
              <span className="setup-step-label">{step.label}</span>
              {!step.done && <span className="setup-step-hint">{step.hint}</span>}
              {step.done && step.key === "permissions" && status.permissionNote && <span className="setup-step-hint">{status.permissionNote}</span>}
            </div>
            {!step.done && (
              <button type="button" className="setup-step-go"
                aria-label={`Go to: ${step.label}`}
                onClick={() => always && step.page === "setup"
                  ? document.getElementById("graph-setup")?.scrollIntoView({ behavior: "smooth" })
                  : crossNavigate({ page: step.page })}>
                Go <ChevronRight size={13}/>
              </button>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}
