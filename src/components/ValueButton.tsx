"use client";
import { useFormStatus } from "react-dom";

/** A submit button whose name/value always reaches the server action
 *  (React form actions don't include the clicked button in FormData).
 *  While the form is sending, every button is disabled and the clicked one says so. */
export function ValueButton({ name, value, children, pendingText, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { name: string; value: string; pendingText?: string }) {
  const { pending, data } = useFormStatus();
  const mine = pending && data?.get(name) === value;
  return (
    <button
      type="submit"
      name={name}
      value={value}
      {...rest}
      disabled={pending || rest.disabled}
      aria-busy={mine || undefined}
      onClick={(e) => {
        const form = e.currentTarget.form;
        if (!form) return;
        // drop values left by an earlier click (e.g. op=translate) so they don't change this submit
        form.querySelectorAll<HTMLInputElement>("input[type=hidden][data-vb]").forEach((i) => i.remove());
        const input = document.createElement("input");
        input.type = "hidden"; input.name = name; input.dataset.vb = name; input.value = value;
        form.appendChild(input);
      }}
    >
      {mine ? (pendingText ?? "…") : children}
    </button>
  );
}
