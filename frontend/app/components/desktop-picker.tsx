"use client";

import "./desktop-picker.css";
import { useCallback, useState } from "react";
import {
  Button,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
} from "react-aria-components";

export type PickerOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export default function DesktopPicker({
  triggerId,
  labelledBy,
  value,
  options,
  onChange,
  disabled,
  required,
  invalid,
  describedBy,
}: {
  triggerId: string;
  labelledBy: string;
  value: string;
  options: PickerOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  const captureDialog = useCallback((button: HTMLButtonElement | null) => {
    setDialog(button?.closest("dialog") ?? null);
  }, []);
  return (
    <Select
      className="desktop-picker"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      value={value}
      onChange={(key) => {
        if (key !== null) onChange(String(key));
      }}
      isDisabled={disabled}
      isRequired={required}
      isInvalid={invalid}
      validationBehavior="aria"
    >
      <Button
        id={triggerId}
        className="desktop-picker-trigger"
        ref={captureDialog}
      >
        <SelectValue className="desktop-picker-value" />
      </Button>
      <Popover
        className="desktop-picker-panel"
        offset={4}
        containerPadding={8}
        boundaryElement={dialog ?? undefined}
        UNSTABLE_portalContainer={dialog ?? undefined}
      >
        <ListBox className="desktop-picker-options">
          {options.map((option) => (
            <ListBoxItem
              className="desktop-picker-option"
              id={option.value}
              key={option.value}
              textValue={option.label}
              isDisabled={option.disabled}
            >
              {({ isSelected }) => (
                <>
                  {option.label}
                  {isSelected && <span aria-hidden="true">✓</span>}
                </>
              )}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  );
}
