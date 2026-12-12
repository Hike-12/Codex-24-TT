import { Zap } from "lucide-react";
import { clamp, fullStamina, smashCost } from "@/lib/gameRef";

export function StaminaBar({ value }: { value: number }) {
  const ready = Math.floor(value / smashCost);
  const label = ready ? `${ready} smash${ready === 1 ? "" : "es"} ready` :
    value === 0 ? "Two regular returns to recharge" : "One regular return to recharge";
  return (
    <div className="stamina" role="meter" aria-label="Stamina" aria-valuemin={0}
      aria-valuemax={fullStamina} aria-valuenow={value} aria-valuetext={label} data-empty={!ready}>
      <Zap aria-hidden="true" />Stamina
      <div className="charges" aria-hidden="true">
        {[0, smashCost].map(start => <span key={start}>
          <i style={{ width: clamp((value - start) / smashCost, 0, 1) * 100 + "%" }} />
        </span>)}
      </div>
      <b>{ready}/{fullStamina / smashCost}</b>
    </div>
  );
}
