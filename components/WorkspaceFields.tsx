import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import s from './WorkspaceFields.module.css';

type FieldProps = { label: string; icon?: ReactNode; note?: string };

export function Field({ label, icon, note, ...props }: FieldProps & ComponentPropsWithoutRef<'input'>) {
  return (
    <label className={s.field}>
      <span>
        {label}
        {props.required && <b aria-hidden="true"> *</b>}
        {note && <small>{note}</small>}
      </span>
      <span className={s.control}>
        {icon}
        <input {...props} />
      </span>
    </label>
  );
}

// The native picker handles keyboard and touch. Its visible value can wrap to a second line.
export function Choice({
  label,
  icon,
  note,
  display,
  children,
  ...props
}: FieldProps & ComponentPropsWithoutRef<'select'> & { display: string }) {
  return (
    <label className={s.field}>
      <span>
        {label}
        {props.required && <b aria-hidden="true"> *</b>}
        {note && <small>{note}</small>}
      </span>
      <span className={s.control}>
        {icon}
        <span className={s.value} aria-hidden="true">
          {display}
        </span>
        <ChevronDown size={17} aria-hidden="true" />
        <select {...props}>{children}</select>
      </span>
    </label>
  );
}
