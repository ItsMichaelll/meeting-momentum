"use client";

import {
  Children,
  isValidElement,
  lazy,
  Suspense,
  useId,
  useRef,
  useSyncExternalStore,
  type OptionHTMLAttributes,
  type SelectHTMLAttributes,
} from "react";

const DesktopPicker = lazy(() => import("./desktop-picker"));
const desktop = "(hover: hover) and (pointer: fine) and (forced-colors: none)";
const needsDesktopPicker = () =>
  matchMedia(desktop).matches &&
  !CSS.supports("(appearance: base-select) and selector(::picker(select))");
function subscribe(notify: () => void) {
  const media = matchMedia(desktop);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
const nativeOnServer = () => false;

export function PickerField({
  id: providedId,
  label,
  optional,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  optional?: boolean;
}) {
  const generated = useId();
  const id = providedId ?? generated;
  const native = useRef<HTMLSelectElement>(null);
  const fallback = useSyncExternalStore(
    subscribe,
    needsDesktopPicker,
    nativeOnServer,
  );
  const labelledBy = id + "-label";
  const triggerId = id + "-trigger";
  const labelFor = (control: string) => (
    <label id={labelledBy} htmlFor={control}>
      {label}
      {optional && <span className="meeting-optional"> (optional)</span>}
    </label>
  );
  const renderNative = (hidden: boolean) => (
    <select {...props} id={id} ref={native} hidden={hidden}>
      {children}
    </select>
  );
  const nativeField = (
    <>
      {labelFor(id)}
      <span className="picker-control">
        {renderNative(false)}
        <svg
          aria-hidden="true"
          width="12"
          height="8"
          viewBox="0 0 12 8"
          fill="none"
        >
          <path
            d="m1 1.5 5 5 5-5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </>
  );
  if (!fallback) return nativeField;
  const options = Children.toArray(children)
    .filter(isValidElement<OptionHTMLAttributes<HTMLOptionElement>>)
    .map(({ props: item }) => ({
      value: String(item.value ?? item.children),
      label: String(item.children),
      disabled: item.disabled,
    }));
  return (
    <Suspense fallback={nativeField}>
      {labelFor(triggerId)}
      {renderNative(true)}
      <DesktopPicker
        triggerId={triggerId}
        labelledBy={labelledBy}
        describedBy={props["aria-describedby"]}
        invalid={
          props["aria-invalid"] === true || props["aria-invalid"] === "true"
        }
        disabled={props.disabled}
        required={props.required}
        options={options}
        value={String(props.value ?? "")}
        onChange={(value) => {
          const element = native.current;
          if (element && element.value !== value) {
            element.value = value;
            element.dispatchEvent(new Event("change", { bubbles: true }));
          }
        }}
      />
    </Suspense>
  );
}
