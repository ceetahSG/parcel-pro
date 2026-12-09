"use client";

import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

export interface FilterOption {
  value: string;
  label: string;
}

interface FilterSelectProps {
  id: string;
  label: string;
  value: string;
  options: readonly FilterOption[];
  onChange: (value: string | undefined) => void;
  /** Label for the empty option ("All statuses" …). Defaults to "All". */
  allLabel?: string;
  disabled?: boolean;
}

/**
 * Native select used by every admin list filter. An empty selection maps to
 * `undefined` (the filter is dropped from the URL), never to a bogus value.
 */
export function FilterSelect({
  id,
  label,
  value,
  options,
  onChange,
  allLabel = "All",
  disabled = false,
}: FilterSelectProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value || undefined)}
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </div>
  );
}
