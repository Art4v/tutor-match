import { Icon } from "@/components/Icon";

// A native <select> with our own chevron, since browsers draw theirs hard
// against the right edge. `className` / `style` are the matching input's; the
// inline padding overrides its horizontal padding to leave room for the icon.
export function SelectBox({ className = "", style, children, ...props }) {
  return (
    <span className="relative block min-w-0">
      <select
        {...props}
        className={`${className} appearance-none cursor-pointer truncate`}
        style={{ ...style, paddingLeft: 12, paddingRight: 36 }}
      >
        {children}
      </select>
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-slate-500">
        <Icon name="chevron-down" size={16} />
      </span>
    </span>
  );
}
