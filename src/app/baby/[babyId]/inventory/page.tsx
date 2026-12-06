import { getLocale, getTranslations } from "next-intl/server";
import { assertPageAccess } from "@/utils/actions/page_settings";
import { getInventoryItems } from "@/utils/actions/inventory";
import InventoryItemModal from "./_components/inventory_item_modal";
import InventoryList from "./_components/inventory_list";
import { Reveal } from "@components/reveal";
import { compareItemKinds, DEFAULT_ITEM_KINDS } from "@utils/inventory_kind";
import { formatCurrency } from "@utils/formatting";
import { buildItemLinks } from "@utils/affiliate";
import { getAffiliateSettings } from "@utils/affiliate-settings";
import { createClient } from "@utils/supabase/server";
import AffiliateDisclosure from "./_components/affiliate_disclosure";

export default async function InventoryPage({
  params,
}: {
  params: Promise<{ babyId: string }>;
}) {
  const { babyId } = await params;
  const locale = await getLocale();
  const t = await getTranslations('inventory');

  await assertPageAccess(babyId, 'inventory');

  const items = await getInventoryItems(babyId);
  const { active: affiliateActive } = await getAffiliateSettings(await createClient(), babyId);
  const links = buildItemLinks(items, { affiliateActive });

  const totalSpent = items.reduce((sum, item) => sum + (item.price_paid ?? 0), 0);
  // Datalist suggestions for the "Type d'article" field: the built-in
  // defaults plus any custom kind a family has already typed in.
  const kindOptions = Array.from(new Set([...DEFAULT_ITEM_KINDS, ...items.map((item) => item.kind)])).sort(compareItemKinds);
  // Sub-type suggestions (the "size" field) are scoped per kind so picking
  // "Repas" doesn't autocomplete clothing sizes like "0/3 mois".
  const subtypesByKind: Record<string, string[]> = {};
  for (const item of items) {
    if (!item.size) continue;
    const list = subtypesByKind[item.kind] ?? (subtypesByKind[item.kind] = []);
    if (!list.includes(item.size)) list.push(item.size);
  }
  for (const list of Object.values(subtypesByKind)) list.sort();
  const sources = Array.from(
    new Set(items.map((item) => item.purchased_from).filter((source): source is string => Boolean(source)))
  ).sort();

  return (
    <div className="text-landing-foreground">
      <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 sm:py-16">
        <Reveal className="border-b border-landing-border pb-6 mb-8">
          <div className="flex items-center justify-between gap-4">
            {totalSpent > 0 ? (
              <p className="text-sm font-semibold text-landing-foreground">
                {t('totalSpent', { amount: formatCurrency(totalSpent, locale) })}
              </p>
            ) : <div />}
            <div className="flex shrink-0">
              <InventoryItemModal babyId={babyId} items={items} kindOptions={kindOptions} subtypesByKind={subtypesByKind} sources={sources} affiliateActive={affiliateActive} />
            </div>
          </div>
        </Reveal>

        <InventoryList babyId={babyId} items={items} links={links} affiliateActive={affiliateActive} kindOptions={kindOptions} subtypesByKind={subtypesByKind} sources={sources} />
        {Object.values(links).some((link) => link.isAffiliate) && <AffiliateDisclosure />}
      </div>
    </div>
  );
}
