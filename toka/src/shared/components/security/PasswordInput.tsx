import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { clsx } from "clsx";

interface PasswordInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  leftIcon?: React.ReactNode;
  inputClassName?: string;
  containerClassName?: string;
  visible?: boolean;
  onVisibleChange?: (visible: boolean) => void;
}

export function PasswordInput({
  leftIcon,
  className,
  inputClassName,
  containerClassName,
  visible,
  onVisibleChange,
  ...props
}: PasswordInputProps) {
  const [internalVisible, setInternalVisible] = useState(false);
  const isVisible = visible ?? internalVisible;

  const toggle = () => {
    const next = !isVisible;
    if (onVisibleChange) {
      onVisibleChange(next);
    } else {
      setInternalVisible(next);
    }
  };

  return (
    <div className={clsx("relative", containerClassName)}>
      {leftIcon ? (
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
          {leftIcon}
        </span>
      ) : null}
      <input
        {...props}
        type={isVisible ? "text" : "password"}
        className={clsx(
          "w-full pr-10 py-2.5 bg-card border border-border rounded-xl text-sm text-foreground focus:ring-2 focus:ring-primary-500/30 focus:border-primary-500 outline-none transition-all placeholder:text-muted-foreground",
          leftIcon ? "pl-10" : "px-3",
          className,
          inputClassName,
        )}
      />
      <button
        type="button"
        aria-label={isVisible ? "Ocultar senha" : "Mostrar senha"}
        aria-pressed={isVisible}
        onClick={toggle}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
      >
        {isVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}
