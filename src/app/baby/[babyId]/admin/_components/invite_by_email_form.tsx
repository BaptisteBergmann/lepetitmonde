"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { logger } from "@/utils/logger";
import { Loader2, Mail } from "lucide-react";
import { sendInvite } from "@utils/actions/invite";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import RoleChoice, { type InviteRole } from "./role_choice";

export default function InviteByEmailForm({ babyId }: { babyId: string }) {
  const t = useTranslations("admin");
  const tRoles = useTranslations("admin.invitations");
  const [role, setRole] = useState<InviteRole>("viewer");
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (formData: FormData) => {
    setIsPending(true);
    setError(null);
    try {
      await sendInvite(formData);
      const roleLabel = tRoles(role === "contributor" ? "roleContributor" : "roleViewer").toLowerCase();
      toast.success(tRoles("emailSentAs", { role: roleLabel }));
    } catch (err) {
      logger.child({ function: "InviteByEmailForm.handleSubmit", babyId }).error(err, "Error sending invitation");
      setError(err instanceof Error && err.message ? err.message : tRoles("sendError"));
    } finally {
      setIsPending(false);
    }
  };

  return (
    <form action={handleSubmit} className="space-y-3.5">
      <input type="hidden" name="babyId" value={babyId} />
      <RoleChoice value={role} onValueChange={setRole} name="role" disabled={isPending} />
      <div className="flex flex-col gap-1.5">
        <Input
          name="email"
          type="email"
          autoComplete="off"
          placeholder={t("invitePlaceholder")}
          required
          className="w-full bg-input/40"
        />
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={isPending} className="w-full rounded-2xl cursor-pointer gap-2">
        {isPending ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <Mail className="h-4 w-4" />}
        <span>{t("sendInvite")}</span>
      </Button>
    </form>
  );
}
