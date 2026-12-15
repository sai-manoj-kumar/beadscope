"use client";
import * as React from "react";
import { Check } from "lucide-react";
import { Button, IconButton } from "@/components/controls";
import { BrandButton } from "@/components/brand-button";
import { Icon, typeIconName } from "@/components/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { typeColor, typeLabel } from "@/lib/beads-view";
import { BEAD_TYPES, type BeadType } from "@/lib/schema";

const LABEL = "Change type";

/** The line the confirm dialog shows when an epic that has children is turned into another type. */
export function epicLeaveWarning(id: string, childCount: number): string {
  return `${id} will leave the Epics view. Its ${childCount === 1 ? "child keeps its" : `${childCount} children keep their`} parent link, so ${childCount === 1 ? "it stays" : "they stay"} under ${id}.`;
}

/** The type with its icon, in the type's own colour: one row of the chooser. */
function TypeRow({ type, current }: { type: BeadType; current: boolean }) {
  return (
    <>
      <Icon name={typeIconName(type)} size={14} style={{ color: typeColor(type) }} />
      <span className="flex-1 text-left">{typeLabel(type)}</span>
      {current && <Check size={14} aria-hidden />}
    </>
  );
}

/**
 * The "Change type" button for the bead drawer's toolbar, and the chooser it opens: a small menu on
 * desktop, a bottom sheet on phones. It lists every type with the current one marked. Changing an
 * epic that has children asks first, because the bead then leaves the Epics view.
 */
export function ChangeTypeButton({
  id,
  current,
  childCount,
  disabled,
  onChange,
}: {
  id: string;
  current: string;
  /** How many beads sit under this one by a parent-child edge. */
  childCount: number;
  disabled?: boolean;
  onChange: (type: BeadType) => void;
}) {
  const mobile = useIsMobile();
  const [open, setOpen] = React.useState(false);
  // The type being confirmed stays set while the dialog fades out, so its text does not blank.
  const [target, setTarget] = React.useState<BeadType>("task");
  const [confirmOpen, setConfirmOpen] = React.useState(false);

  const pick = (type: BeadType) => {
    // A second tap while the sheet is still fading out must not apply the change twice.
    if (!open) return;
    setOpen(false);
    if (type === current) return;
    if (current === "epic" && childCount > 0) {
      setTarget(type);
      setConfirmOpen(true);
    } else onChange(type);
  };

  const button = (extra?: Omit<React.ComponentProps<"button">, "aria-label">) => (
    <IconButton label={LABEL} title={LABEL} disabled={disabled} {...extra}>
      <Icon name={typeIconName(current)} size={15} />
    </IconButton>
  );

  return (
    <>
      {mobile ? (
        <>
          {button({ onClick: () => setOpen(true) })}
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetContent side="bottom" showCloseButton={false} className="gap-0 rounded-t-2xl p-0">
              <div className="border-b border-border p-[14px_16px]">
                <SheetTitle className="text-section font-semibold">{LABEL}</SheetTitle>
                <SheetDescription className="text-meta text-[var(--text-3)]">
                  {id} is a {typeLabel(current).toLowerCase()} now. Pick its new type.
                </SheetDescription>
              </div>
              <div className="flex max-h-[70dvh] flex-col gap-1 overflow-y-auto p-2">
                {BEAD_TYPES.map((type) => (
                  // A raw button: each type is a whole clickable row (icon, name, check), not a control with its own look.
                  <button
                    key={type}
                    type="button"
                    aria-pressed={type === current}
                    onClick={() => pick(type)}
                    className="flex w-full items-center gap-2 rounded-lg px-3 text-body text-[var(--text)] hover:bg-[var(--surface-2)] aria-pressed:bg-[var(--surface-2)] aria-pressed:font-medium"
                  >
                    <TypeRow type={type} current={type === current} />
                  </button>
                ))}
              </div>
            </SheetContent>
          </Sheet>
        </>
      ) : (
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger render={button()} />
          <DropdownMenuContent align="end" aria-label={LABEL} className="w-[200px]">
            <DropdownMenuLabel>{LABEL}</DropdownMenuLabel>
            {BEAD_TYPES.map((type) => (
              <DropdownMenuItem
                key={type}
                aria-current={type === current ? "true" : undefined}
                onClick={() => pick(type)}
              >
                <TypeRow type={type} current={type === current} />
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="w-[420px] max-w-[100%] gap-0 rounded-2xl border border-border bg-[var(--surface)] p-0 shadow-[var(--shadow-lg)]">
          <div className="border-b border-border p-[17px_20px]">
            <DialogTitle className="text-section font-semibold">
              Change {id} to {typeLabel(target).toLowerCase()}?
            </DialogTitle>
            <DialogDescription className="text-meta text-[var(--text-3)]">
              {epicLeaveWarning(id, childCount)}
            </DialogDescription>
          </div>
          <div className="flex justify-end gap-2 p-[12px_20px]">
            <Button onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <BrandButton
              size="sm"
              icon="check"
              onClick={() => {
                setConfirmOpen(false);
                onChange(target);
              }}
            >
              Change to {typeLabel(target).toLowerCase()}
            </BrandButton>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
