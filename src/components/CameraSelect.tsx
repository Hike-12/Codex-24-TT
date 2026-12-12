import { Camera, Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { views, type View } from "@/lib/gameRef";

export function CameraSelect({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!(event.target instanceof Element) || root.current?.contains(event.target)) return;
      setOpen(false);
      // Dismissing over the court should not swing the racket.
      if (event.target.closest(".playfield")) event.stopPropagation();
    }
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [open]);

  return (
    <div className="view-select" ref={root} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={event => {
      if (!open || event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }}>
      <button type="button" className="view-trigger" ref={trigger}
        aria-label={"Camera angle, " + view} aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen(value => !value)}>
        <Camera aria-hidden="true" /><span>{view}</span><ChevronDown className="view-chevron" aria-hidden="true" />
      </button>
      <div id={panelId} className="view-options card" hidden={!open} role="group" aria-label="Camera angles">
        {views.map(name => (
          <button type="button" key={name} aria-pressed={view === name} onClick={() => {
            onChange(name);
            setOpen(false);
            trigger.current?.focus();
          }}>
            {name}{view === name && <Check aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  );
}
