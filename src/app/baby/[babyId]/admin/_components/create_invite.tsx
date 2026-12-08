"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { generateShortLivedLink } from "@utils/actions/invite";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Link2, Copy, Check, Loader2 } from "lucide-react";
import RoleChoice, { type InviteRole } from "./role_choice";
import { logger } from '@/utils/logger'

export default function CreateInvite({ babyId }: { babyId: string }) {
  const t = useTranslations('admin.createInvite');
  const [link, setLink] = useState<string>("");
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  // The role is baked into the link: it is chosen before generating and read-only after.
  const [role, setRole] = useState<InviteRole>("viewer");
  const [error, setError] = useState<string | null>(null);
  const tRoles = useTranslations('admin.invitations');
  const choiceRef = useRef<HTMLDivElement>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const hadLink = useRef(false);

  // Focus follows the flow: link field once generated, first radio after "New link".
  useEffect(() => {
    if (link) linkInputRef.current?.focus();
    else if (hadLink.current) choiceRef.current?.querySelector<HTMLElement>('[role="radio"]')?.focus();
    hadLink.current = !!link;
  }, [link]);

  const handleGenerate = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const generatedLink = await generateShortLivedLink(babyId, undefined, role);
      if (generatedLink) {
        setLink(generatedLink);
      }
    } catch (err) {
      logger.child({ function: 'CreateInvite.handleGenerate' }).error(err, 'handleGenerate failed');
      // The server message is already translated (for example when no contributor seat is left).
      setError(err instanceof Error && err.message ? err.message : t('generateError'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      logger.child({ function: 'CreateInvite.handleCopy' }).error(err, 'handleCopy failed');
    }
  };

  return (
    <Card className="border-landing-border bg-landing-surface">
      <CardHeader className="pb-3">
        <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
          <Link2 className="h-4.5 w-4.5 text-primary" />
          {t('title')}
        </CardTitle>
        <CardDescription className="text-xs text-landing-muted">
          {t('description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!link ? (
          <>
            <div ref={choiceRef}>
              <RoleChoice value={role} onValueChange={setRole} disabled={isLoading} />
            </div>
            <Button
              onClick={handleGenerate}
              disabled={isLoading}
              className="w-full rounded-2xl cursor-pointer gap-2"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                  <span>{t('generating')}</span>
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4" />
                  <span>{t('generate')}</span>
                </>
              )}
            </Button>
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
          </>
        ) : (
          <>
          <p className="flex items-center gap-2 text-xs text-landing-muted">
            {tRoles('linkFor')}
            <Badge variant="outline">{tRoles(role === 'contributor' ? 'roleContributor' : 'roleViewer')}</Badge>
          </p>
          <div className="flex gap-2 items-center">
            <Input
              ref={linkInputRef}
              value={link}
              readOnly
              className="flex-1 bg-muted/30 select-all"
            />
            <Button
              onClick={handleCopy}
              variant="outline"
              className="rounded-2xl cursor-pointer shrink-0 h-8 w-8 flex items-center justify-center p-0"
              title={t('copyTitle')}
              aria-label={t('copyTitle')}
            >
              {copied ? (
                <Check className="h-4 w-4 text-emerald-500" />
              ) : (
                <Copy className="h-4 w-4 text-muted-foreground" />
              )}
            </Button>
          </div>
          <Button
            variant="outline"
            onClick={() => { setLink(""); setCopied(false); }}
            className="w-full rounded-2xl cursor-pointer"
          >
            {tRoles('newLink')}
          </Button>
          </>
        )}
        {copied && (
          <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
            {t('copied')}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
