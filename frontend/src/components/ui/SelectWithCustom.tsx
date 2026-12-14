"use client";

import { useMemo, useState } from "react";
import { Input } from "./Input";

export interface SelectOption {
  label: string;
  value: string;
}

export interface SelectWithCustomProps {
  value: string;
  onChange: (value: string) => void;
  options: (string | SelectOption)[];
  placeholder?: string;
  customPlaceholder?: string;
  customLabel?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  allowEmpty?: boolean;
  name?: string;
}

export function SelectWithCustom({
  value,
  onChange,
  options,
  placeholder,
  customPlaceholder,
  customLabel = "Custom…",
  required = false,
  disabled = false,
  className = "",
  inputClassName = "",
  allowEmpty = true,
  name,
}: SelectWithCustomProps) {
  // Normalize options to { label, value } objects
  const normalizedOptions = useMemo<SelectOption[]>(() => {
    return options.map((opt) => {
      if (typeof opt === "string") {
        return { label: opt, value: opt };
      }
      return opt;
    });
  }, [options]);

  // Check if current value matches one of the presets
  const isMatchingPreset = useMemo(() => {
    return normalizedOptions.some((opt) => opt.value === value);
  }, [normalizedOptions, value]);

  // Determine if in custom mode:
  // If value is non-empty and not in presets -> custom mode.
  // We also track explicit selection of __custom__.
  const [explicitCustom, setExplicitCustom] = useState(() => {
    return Boolean(value && !isMatchingPreset);
  });

  const isCustomMode = explicitCustom || (Boolean(value) && !isMatchingPreset);

  const selectValue = isCustomMode
    ? "__custom__"
    : isMatchingPreset
    ? value
    : "";

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selected = e.target.value;
    if (selected === "__custom__") {
      setExplicitCustom(true);
      // Keep value if already set, or empty to let user type
    } else {
      setExplicitCustom(false);
      onChange(selected);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChange(e.target.value);
  };

  return (
    <div className={`space-y-2 ${className}`}>
      <select
        name={name}
        value={selectValue}
        onChange={handleSelectChange}
        disabled={disabled}
        required={required && !isCustomMode}
        className="flex h-10 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
      >
        {placeholder ? (
          <option value="" disabled={required && !allowEmpty}>
            {placeholder}
          </option>
        ) : allowEmpty ? (
          <option value="">-- Select option --</option>
        ) : null}

        <option value="__custom__">{customLabel}</option>

        {normalizedOptions.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      {isCustomMode && (
        <Input
          value={value}
          onChange={handleInputChange}
          placeholder={customPlaceholder || "Enter custom value..."}
          required={required}
          disabled={disabled}
          className={`text-sm ${inputClassName}`}
        />
      )}
    </div>
  );
}
