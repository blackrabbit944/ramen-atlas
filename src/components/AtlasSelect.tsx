import type { ReactNode } from 'react';
import { cn } from '../lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

// Radix reserves the empty string for placeholders; filters use it for "all".
const ALL = '__all__';

export function AtlasSelect({
  label,
  value,
  onValueChange,
  options,
  icon,
  className,
}: {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  options: { value: string; label: string; icon?: ReactNode }[];
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <Select value={value || ALL} onValueChange={(next) => onValueChange(next === ALL ? '' : next)}>
      <SelectTrigger
        aria-label={label}
        className={cn(
          'h-11 min-w-0 max-w-full text-xs [&>[data-slot=select-value]]:min-w-0 [&>[data-slot=select-value]]:flex-1',
          className,
        )}
      >
        {icon}
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start" collisionPadding={12}>
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value || ALL}
            data-value={option.value}
            textValue={option.label}
          >
            {option.icon ? (
              <span className="select-option-label">
                {option.icon}
                <span>{option.label}</span>
              </span>
            ) : (
              option.label
            )}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
