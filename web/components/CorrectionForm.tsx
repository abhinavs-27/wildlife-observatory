"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function CorrectionForm({ encounterId, suggestions, initial }: { initial?: {species:string;count:number;corrected?:boolean;uncertain:boolean}; encounterId: number; suggestions: string[] }) {
  const router = useRouter();
  const [label, setLabel] = useState(initial && !["unknown","pending"].includes(initial.species) ? initial.species : "");
  const [count, setCount] = useState(initial ? String(initial.count) : "");
  const [estimated, setEstimated] = useState(initial?.uncertain ?? true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function send(action: "relabel" | "confirm" | "reject") {
    if (action === "relabel" && !label.trim()) {
      setMessage("Type the species name first.");
      return;
    }
    if (action==="reject" && !window.confirm("Remove this visit from wildlife sightings?")) return;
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

      router.refresh();
    } catch {
      setMessage("Could not reach Wildwood. Refresh before trying again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="correct" onChange={()=>setMessage(null)}
      onSubmit={(e) => {
        e.preventDefault();
        void send("relabel");
      }}
    >
      {message ? <p role="status">{message}</p> : null}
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
      <label htmlFor="animal-count">Animal count</label>
      <div className="counter">
      <button type="button" aria-label="One fewer" className="secondary" disabled={Number(count)<=1} onClick={()=>{setCount(String(Number(count)-1));setMessage(null)}}>−</button>
      <input id="animal-count" type="number" inputMode="numeric" min={1} max={999} step={1}
        placeholder="Optional" value={count} onChange={(e) => setCount(e.target.value)} />
      <button type="button" aria-label="One more" className="secondary" disabled={Number(count)>=999} onClick={()=>{setCount(String(Number(count)+1));setMessage(null)}}>+</button>
      </div>
      <small>This updates the species and count for the entire visit.</small>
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
        {initial && !initial.corrected && initial.species!=="unknown" && initial.species!=="pending" &&
          label===initial.species && count===String(initial.count) &&
          <button type="button" className="secondary" disabled={busy} onClick={() => void send("confirm")}>
          Confirm prediction
        </button>}
        <button type="button" className="danger" disabled={busy} onClick={() => void send("reject")}>
          Not an animal
        </button>
      </div>
    </form>
  );
}
