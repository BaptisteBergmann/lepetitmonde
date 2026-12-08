"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Switch } from "@/components/ui/switch";
import { setAffiliateLinksEnabled } from "@utils/actions/baby";
import { logger } from '@/utils/logger'

export default function AffiliateSettings({ babyId, enabled: initialEnabled }: { babyId: string; enabled: boolean }) {
  const t = useTranslations("admin.affiliate");
  const [enabled, setEnabled] = useState(initialEnabled);
  const [pending, setPending] = useState(false);
  const labelId = useId();
  const helpId = useId();
  const switchId = useId();

  // Optimistic: flip first, revert if the action fails.
  const handleChange = async (next: boolean) => {
    const previous = enabled;
    setEnabled(next);
    setPending(true);
    try {
      await setAffiliateLinksEnabled(babyId, next);
      toast.success(t("saved"));
    } catch (err) {
      logger.child({ function: 'AffiliateSettings.handleChange' }).error(err, 'handleChange failed');
      setEnabled(previous);
      toast.error(t("saveError"));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex min-h-11 items-start justify-between gap-4 px-6 py-2">
      <div className="min-w-0">
        <label id={labelId} htmlFor={switchId} className="block cursor-pointer text-sm font-semibold text-landing-foreground">{t("toggleLabel")}</label>
        <p id={helpId} className="mt-1 text-xs text-landing-muted">{enabled ? t("helpOn") : t("helpOff")}</p>
      </div>
      <Switch
        id={switchId}
        checked={enabled}
        disabled={pending}
        onCheckedChange={handleChange}
        aria-labelledby={labelId}
        aria-describedby={helpId}
      />
    </div>
  );
}
