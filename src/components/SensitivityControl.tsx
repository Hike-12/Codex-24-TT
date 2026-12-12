import { useId } from "react";
import { sensitivityRange } from "@/lib/swing";

type Props = { value: number; onChange: (value: number) => void };

export function SensitivityControl({ value, onChange }: Props) {
  const id = useId();
  return (
    <div className="sensitivity">
      <label htmlFor={id}>Sensitivity</label>
      <b>{value}%</b>
      <button type="button" disabled={value === 100} onClick={() => onChange(100)}>Reset</button>
      <input id={id} type="range" {...sensitivityRange} value={value} aria-valuetext={value + "%"}
        onChange={event => onChange(event.currentTarget.valueAsNumber)} />
      <span>Full swings</span><span>Light flicks</span>
    </div>
  );
}
