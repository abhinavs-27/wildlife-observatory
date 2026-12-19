"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function CorrectionForm({ encounterId, suggestions }: { encounterId: number; suggestions: string[] }) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [count, setCount] = useState("");
  const [estimated, setEstimated] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function send(action: "relabel" | "confirm" | "reject") {
    if (action === "relabel" && !label.trim()) {
      setMessage("Type the species name first.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/corrections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          target_type: "encounter", target_id: encounterId, action,
          ...(action === "relabel" ? {
            label: label.trim(), animal_count: count ? Number(count) : null, estimated,
          } : {}),
        }),
      });
      if (!res.ok) {
        setMessage(`Couldn't save the correction (${res.status}).`);
        return;
      }
      setMessage(action === "relabel" ? (estimated ? "Estimate saved for review." : "Correction saved.")
        : action === "confirm" ? "Prediction confirmed." : "Marked as not an animal.");
      setLabel("");
      setCount("");
      setEstimated(true);
      router.refresh();
    } catch {
      setMessage("Could not reach Wildwood. Refresh before trying again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="correct"
      onSubmit={(e) => {
        e.preventDefault();
        void send("relabel");
      }}
    >
      <label htmlFor="species-input">Species</label>
      <div className="row">
        <input
          id="species-input"
          type="text"
          list="species-suggestions"
          placeholder="e.g. eastern gray squirrel"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <datalist id="species-suggestions">
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </div>
      <button type="button" className="secondary" disabled={busy} onClick={() => {
        setLabel("unconfirmed canid");
        setEstimated(true);
        setCount("");
        setMessage("Fox or coyote unclear. Save the estimate to record an unconfirmed canid.");
      }}>Unsure between fox and coyote?</button>
      <label htmlFor="animal-count">Animal count</label>
      <input id="animal-count" type="number" inputMode="numeric" min={1} max={999} step={1}
        placeholder="Optional" value={count} onChange={(e) => setCount(e.target.value)} />
      <p className="muted">This replaces the species list for the whole visit. For mixed species, review the clips first.</p>
      <label>
        <input type="checkbox" style={{ width: "auto" }} checked={estimated}
          onChange={(e) => setEstimated(e.target.checked)} /> Estimate only · needs review
      </label>
      <div className="row">
        <button type="submit" disabled={busy}>
          {estimated ? "Save estimate" : "Save correction"}
        </button>
      </div>
      <div className="row">
        <button type="button" className="secondary" disabled={busy} onClick={() => void send("confirm")}>
          Confirm prediction
        </button>
        <button type="button" className="danger" disabled={busy} onClick={() => void send("reject")}>
          Not an animal
        </button>
      </div>
      {message ? <p role="status">{message}</p> : null}
    </form>
  );
}
