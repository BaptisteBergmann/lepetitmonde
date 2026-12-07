import { getTranslations } from "next-intl/server";
import { assertPageAccess } from "@/utils/actions/page_settings";
import { getTrackerDay, getTrackerForecast, getTrackerNow } from "@/utils/actions/care_events";
import { logger } from "@/utils/logger";
import { getBaby } from "@/utils/actions/baby";
import { getAuthUser } from "@/utils/supabase/auth";
import { getRequestTimeZone } from "@/utils/care-timezone";
import { parseDayParam, todayInZone, computeDayTotals } from "@/utils/care-time";
import { formatDuration } from "@/utils/care-duration";
import Link from "next/link";
import { cn } from "@/utils/utils";
import { BarChart3 } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Reveal } from "@components/reveal";
import { AddEntryButton } from "./_components/add_entry_button";
import { CareLog } from "./_components/care_log";
import { NowPanel } from "./_components/now_panel";
import { OfflineRuntime } from "./_components/offline_runtime";
import { ForecastCard } from "./_components/forecast_card";
import { DayNav } from "./_components/day_nav";
import { TrackerLive } from "./_components/tracker_live";
import { TzCookie } from "@components/tz_cookie";

export default async function TrackerPage({
  params,
  searchParams,
}: {
  params: Promise<{ babyId: string }>;
  searchParams: Promise<{ day?: string | string[] }>;
}) {
  const { babyId } = await params;
  const { day: dayParam } = await searchParams;
  const t = await getTranslations('tracker');

  const level = await assertPageAccess(babyId, 'tracker');

  const tz = await getRequestTimeZone();
  const now = new Date();
  const today = todayInZone(tz, now);
  const day = parseDayParam(dayParam, tz, now);

  const [events, nowState, forecast, baby, { data: { user } }] = await Promise.all([
    getTrackerDay(babyId, day),
    getTrackerNow(babyId),
    // A failed estimate must not break logging: the card shows a quiet "unavailable" line instead.
    getTrackerForecast(babyId).catch((err) => {
      logger.child({ function: 'TrackerPage', babyId }).warn({ err: err instanceof Error ? err.message : 'unknown' }, 'Forecast unavailable')
      return null
    }),
    getBaby(babyId),
    getAuthUser(),
  ]);
  // The offline quick-log shows the baby's name, so it is saved with the snapshot (getBaby returns [] when unavailable).
  const babyName = Array.isArray(baby) ? t('title') : baby.baby_surname;

  const { feedCount, bottleMl, sleepMs, wetCount, dirtyCount, pumpCount, pumpMl, refluxCount } = computeDayTotals(events, day, now);
  const durationT = (key: 'hm' | 'h' | 'm', values: { h: number; m: number }) => t(`duration.${key}`, values);

  const stats = [
    { id: 'sleep', label: t('summary.sleep'), value: sleepMs > 0 ? formatDuration(sleepMs, durationT) : t('summary.none') },
    { id: 'feeds', label: t('summary.feeds', { count: feedCount }), value: String(feedCount) },
    { id: 'bottles', label: t('summary.bottles'), value: bottleMl > 0 ? t('summary.amount', { amount: bottleMl }) : t('summary.none') },
    // Zero is a real count here (no diaper that day), so no em dash.
    { id: 'diapers', label: t('summary.diapers'), value: t('summary.diapersValue', { wet: wetCount, dirty: dirtyCount }), small: true },
    // Plain counts (0 included, like diapers); pumping adds the total only when amounts were logged.
    { id: 'pumping', label: t('summary.pumping'), value: pumpMl > 0 ? t('summary.pumpingValue', { count: pumpCount, amount: pumpMl }) : String(pumpCount), small: true },
    { id: 'reflux', label: t('summary.reflux'), value: String(refluxCount) },
  ];

  // A contributor edits and deletes only their own entries (stopping a timer stays open to all).
  const ownOnlyUserId = level === 'contributor' && user ? user.id : null;

  const forecastCard = <ForecastCard babyId={babyId} tz={tz} forecast={forecast} />;

  return (
    <div className="text-landing-foreground">
      <TzCookie />
      <TrackerLive babyId={babyId} />
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-16">
        <Reveal className="border-b border-landing-border pb-4 mb-6">
          <div className="flex items-center justify-between gap-3">
            <h1 className="min-w-0 font-display text-2xl font-semibold sm:text-3xl">
              {t('title')}
            </h1>
            {/* Styled Link rather than <Link><Button>, so there's no button nested in an anchor. */}
            <Link
              href={`/baby/${babyId}/tracker/analytics`}
              className={buttonVariants({ variant: 'outline', className: 'h-11 shrink-0 gap-2 rounded-2xl' })}
            >
              <BarChart3 className="size-4" aria-hidden="true" />
              <span className="text-sm font-medium">{t('analytics.link')}</span>
            </Link>
          </div>
          <p className="mt-2 hidden max-w-xl text-sm text-landing-muted sm:block sm:text-base">
            {t('subtitle')}
          </p>
        </Reveal>

        <div className="space-y-8 md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:items-start md:gap-8 md:space-y-0">
          <div className="md:sticky md:top-24">
            {user ? (
              <OfflineRuntime userId={user.id} babyId={babyId} babyName={babyName} state={nowState}>
                <NowPanel babyId={babyId} tz={tz} state={nowState} forecast={forecastCard} ownOnlyUserId={ownOnlyUserId} />
              </OfflineRuntime>
            ) : (
              <NowPanel babyId={babyId} tz={tz} state={nowState} forecast={forecastCard} ownOnlyUserId={ownOnlyUserId} />
            )}
          </div>

          <div className="space-y-8">
            <DayNav babyId={babyId} day={day} today={today} />

            <dl aria-label={t('summary.label')} className="grid grid-cols-2 gap-2">
              {stats.map((stat) => (
                <div key={stat.id} className="flex flex-col-reverse rounded-2xl border border-landing-border bg-landing-surface p-3 text-center">
                  <dd className={cn("font-display font-semibold", stat.small ? "text-base" : "text-xl")}>{stat.value}</dd>
                  <dt className="text-xs text-muted-foreground">{stat.label}</dt>
                </div>
              ))}
            </dl>

            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t('log.heading')}
                </h2>
                <AddEntryButton babyId={babyId} />
              </div>
              <CareLog babyId={babyId} events={events} day={day} tz={tz} isToday={day === today} ownOnlyUserId={ownOnlyUserId} />
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
