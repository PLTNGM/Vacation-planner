import { Search } from "lucide-react";
import { forwardRef, type InputHTMLAttributes } from "react";

import { cn } from "@/shared/lib/cn";

export type SearchInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "size">;

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(function SearchInput(
  { className, placeholder = "Поиск", ...props },
  ref,
) {
  return (
    <div className="relative">
      <Search
        aria-hidden
        size={14}
        strokeWidth={1.5}
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
      />
      <input
        ref={ref}
        type="search"
        placeholder={placeholder}
        className={cn(
          "h-9 w-full rounded-control border border-line bg-surface-soft pr-3 pl-9 text-cell text-ink placeholder:text-faint focus:border-accent focus:outline-none",
          className,
        )}
        {...props}
      />
    </div>
  );
});
