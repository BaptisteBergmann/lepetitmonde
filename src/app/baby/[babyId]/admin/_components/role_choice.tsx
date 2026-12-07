"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@utils/utils";

// Admin is never offered: it is granted by promotion on the members list only.
export type InviteRole = "viewer" | "contributor";
const INVITE_ROLES: InviteRole[] = ["viewer", "contributor"];

// Who an invitation is for. Shared by the link generator and the email form so the copy and the
// behavior stay identical. The role is only a request: the server validates it and the seat
// check runs again when the invitation is redeemed.
export default function RoleChoice({
  value,
  onValueChange,
  disabled = false,
  name,
}: {
  value: InviteRole;
  onValueChange: (role: InviteRole) => void;
  disabled?: boolean;
  // When set, a hidden input carries the choice in a native form post.
  name?: string;
}) {
  const t = useTranslations("admin.invitations");
  const tHint = useTranslations("admin.users.roleHint");
  const groupId = useId();
  const labels: Record<InviteRole, string> = {
    viewer: t("roleViewer"),
    contributor: t("roleContributor"),
  };

  return (
    <FieldSet className="gap-2">
      <FieldLegend variant="label" className="mb-0 text-xs font-semibold text-landing-foreground">
        {t("roleQuestion")}
      </FieldLegend>
      <RadioGroup
        value={value}
        onValueChange={(next) => onValueChange(next as InviteRole)}
        disabled={disabled}
        className="gap-2 sm:grid-cols-2"
      >
        {INVITE_ROLES.map((role) => {
          const id = `${groupId}-${role}`;
          return (
            <label
              key={role}
              htmlFor={id}
              // Base UI radios are not native labelable inputs everywhere, so the card forwards the tap.
              onClick={() => { if (!disabled) onValueChange(role); }}
              className={cn(
                "flex min-h-14 w-full cursor-pointer items-start gap-3 rounded-2xl border border-landing-border p-3 transition-colors motion-reduce:transition-none",
                value === role && "border-primary bg-primary/5",
                disabled && "cursor-not-allowed opacity-60",
              )}
            >
              <RadioGroupItem id={id} value={role} className="mt-0.5" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-semibold text-landing-foreground">{labels[role]}</span>
                <span className="text-xs text-landing-muted">{tHint(role)}</span>
              </span>
            </label>
          );
        })}
      </RadioGroup>
      {name && <input type="hidden" name={name} value={value} />}
    </FieldSet>
  );
}
