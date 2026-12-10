'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Tables } from '@utils/supabase/database.types'
import { AlbumSummary, AlbumPhotoWithAlbum } from '@utils/actions/albums'
import type { SubmissionItem } from '@utils/actions/photo_submissions'
import { Tabs } from '@base-ui/react/tabs'
import { Button } from '@/components/ui/button'
import { Plus, ImagePlus, Send, Info, Images as ImagesIcon, Check, CheckSquare, Link2 } from 'lucide-react'
import PhotoLightbox from '@/components/photo_lightbox'
import CreateAlbumModal from './create_album_modal'
import AddPhotosModal from './add_photos_modal'
import SendPhotosModal from './send_photos_modal'
import MySubmissions from './my_submissions'
import PhotoInfoModal from './photo_info_modal'
import ShareModal from '@/components/share_modal'
import ShareLinksModal from './share_links_modal'
import { CircleChip, useCircleChipAria } from './circle_chip'
import { SelectionBar } from './selection_bar'
import { usePhotoSelection } from './use_photo_selection'

type Circle = Tables<'circles'>
type Tab = 'photos' | 'albums'

export default function AlbumsView({
  babyId,
  isAdmin,
  circles,
  albums,
  allPhotos,
  userId,
  mySubmissions,
}: {
  babyId: string
  isAdmin: boolean
  circles: Circle[]
  albums: AlbumSummary[]
  allPhotos: AlbumPhotoWithAlbum[]
  userId: string
  // The sender's own pending items. Admins review items instead, so they get none.
  mySubmissions: SubmissionItem[]
}) {
  const t = useTranslations('albums')
  const tA11y = useTranslations('a11y')
  const [tab, setTab] = useState<Tab>('photos')
  const [createOpen, setCreateOpen] = useState(false)
  const [addPhotosOpen, setAddPhotosOpen] = useState(false)
  const [sendOpen, setSendOpen] = useState(false)
  const [infoPhotoId, setInfoPhotoId] = useState<string | null>(null)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [linksOpen, setLinksOpen] = useState(false)
  const selection = usePhotoSelection()
  const tShare = useTranslations('albums.share')
  const tSend = useTranslations('albums.send')
  const tInfo = useTranslations('albums.photoInfoForm')

  // Everyone who can see a photo sees who sent it.
  const lightboxPhotos = useMemo(
    () => allPhotos.map((photo) => ({ ...photo, credit: photo.submittedByName ? tInfo('photoBy', { name: photo.submittedByName }) : null })),
    [allPhotos, tInfo],
  )

  const circleNames = useMemo(() => new Map(circles.flatMap((c) => (c.name ? [[c.id, c.name] as const] : []))), [circles])
  const circleChipAria = useCircleChipAria(circleNames)
  // Circle data is only sent to admins: for anyone else every photo would look admin-only.
  const adminOnlyCount = !isAdmin ? 0 : allPhotos.filter((p) => selection.selectedIds.has(p.id) && p.circleIds.length === 0).length

  const infoPhoto = infoPhotoId ? allPhotos.find((photo) => photo.id === infoPhotoId) ?? null : null

  const sendButton = (className: string) => (
    <Button className={className} onClick={() => setSendOpen(true)}>
      <Send className="h-4 w-4" aria-hidden="true" />
      <span className="whitespace-nowrap">{tSend('button')}</span>
    </Button>
  )

  return (
    <div className="relative space-y-4">
      {!isAdmin && mySubmissions.length > 0 && <MySubmissions babyId={babyId} items={mySubmissions} />}

      <Tabs.Root value={tab} onValueChange={(value) => { selection.cancel(); setTab(value as Tab) }} className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Tabs.List aria-label={t('tabsLabel')} className="isolate inline-flex w-full gap-1 rounded-full bg-muted p-1 sm:w-auto">
            <Tabs.Tab value="photos" className="flex-1 sm:flex-none min-h-11 rounded-full border border-transparent px-4 text-center text-sm leading-tight text-muted-foreground transition-colors cursor-pointer outline-none hover:text-foreground focus-visible:z-10 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 data-[active]:bg-card data-[active]:font-medium data-[active]:text-foreground data-[active]:shadow-sm">
              {t('tabAllPhotos')}
            </Tabs.Tab>
            <Tabs.Tab value="albums" className="flex-1 sm:flex-none min-h-11 rounded-full border border-transparent px-4 text-center text-sm leading-tight text-muted-foreground transition-colors cursor-pointer outline-none hover:text-foreground focus-visible:z-10 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 data-[active]:bg-card data-[active]:font-medium data-[active]:text-foreground data-[active]:shadow-sm">
              {t('tabAlbums')}
            </Tabs.Tab>
          </Tabs.List>

          {isAdmin && (
            <div className="flex flex-wrap gap-2">
              {tab === 'photos' && allPhotos.length > 0 && (
                <Button
                  variant="outline"
                  className="h-11 flex-1 gap-2 rounded-2xl cursor-pointer sm:h-9 sm:flex-none pointer-coarse:min-h-11"
                  onClick={selection.selecting ? selection.cancel : selection.start}
                >
                  <CheckSquare className="h-4 w-4" aria-hidden="true" />
                  <span className="whitespace-nowrap">{selection.selecting ? tShare('cancelSelect') : tShare('selectMode')}</span>
                </Button>
              )}
              <Button variant="outline" className="h-11 flex-1 gap-2 rounded-2xl cursor-pointer sm:h-9 sm:flex-none pointer-coarse:min-h-11" onClick={() => setLinksOpen(true)}>
                <Link2 className="h-4 w-4" aria-hidden="true" />
                <span className="whitespace-nowrap">{tShare('openLinks')}</span>
              </Button>
              <Button variant="outline" className="h-11 flex-1 gap-2 rounded-2xl cursor-pointer sm:h-9 sm:flex-none pointer-coarse:min-h-11" onClick={() => setAddPhotosOpen(true)}>
                <ImagePlus className="h-4 w-4" aria-hidden="true" />
                <span className="whitespace-nowrap">{t('addPhotos')}</span>
              </Button>
              <Button className="h-11 flex-1 gap-2 rounded-2xl cursor-pointer sm:h-9 sm:flex-none pointer-coarse:min-h-11" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span className="whitespace-nowrap">{t('newAlbum')}</span>
              </Button>
            </div>
          )}

          {!isAdmin && sendButton('h-11 flex-1 gap-2 rounded-2xl cursor-pointer sm:h-9 sm:flex-none pointer-coarse:min-h-11')}
        </div>

        <Tabs.Panel value="photos" className="rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/30">
          {allPhotos.length === 0 ? (
            <div className="flex flex-col items-center gap-4 py-12 text-center">
              <p className="text-sm text-landing-muted">{t('emptyPhotos')}</p>
              {isAdmin && (
                <Button variant="outline" className="h-11 gap-2 rounded-2xl cursor-pointer" onClick={() => setAddPhotosOpen(true)}>
                  <ImagePlus className="h-4 w-4" aria-hidden="true" />
                  <span>{t('addPhotos')}</span>
                </Button>
              )}
              {!isAdmin && sendButton('h-11 gap-2 rounded-2xl cursor-pointer')}
            </div>
          ) : (
            <div className={`grid grid-cols-3 sm:grid-cols-4 gap-1.5${selection.selecting ? ' pb-24' : ''}`}>
              {allPhotos.map((photo, index) => (
                <div key={photo.id} className="relative group aspect-square overflow-hidden rounded-xl bg-landing-background">
                  <button
                    onClick={() => (selection.selecting ? selection.toggle(photo.id) : setLightboxIndex(index))}
                    role={selection.selecting ? 'checkbox' : undefined}
                    aria-checked={selection.selecting ? selection.selectedIds.has(photo.id) : undefined}
                    aria-label={selection.selecting && isAdmin
                      ? `${tA11y('photoNOfM', { n: index + 1, total: allPhotos.length })}. ${circleChipAria(photo.circleIds)}.`
                      : tA11y('photoNOfM', { n: index + 1, total: allPhotos.length })}
                    className="absolute inset-0 cursor-pointer outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  >
                    {(photo.thumbnailUrl ?? photo.url) && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={photo.thumbnailUrl ?? photo.url ?? undefined}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover contain-paint"
                      />
                    )}
                    {selection.selecting && (
                      <span
                        aria-hidden="true"
                        className={`absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white ${selection.selectedIds.has(photo.id) ? 'bg-primary text-primary-foreground' : 'bg-black/30'}`}
                      >
                        {selection.selectedIds.has(photo.id) && <Check className="h-3.5 w-3.5" />}
                      </span>
                    )}
                    {selection.selecting && isAdmin && <CircleChip circleIds={photo.circleIds} circleNames={circleNames} />}
                  </button>
                  {isAdmin && !selection.selecting && (
                    <button
                      onClick={() => setInfoPhotoId(photo.id)}
                      title={t('photoInfo')}
                      aria-label={t('photoInfo')}
                      className="absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 transition-opacity cursor-pointer touch-target outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                    >
                      <Info className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Tabs.Panel>

        <Tabs.Panel value="albums" className="rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/30">
          {albums.length === 0 ? (
            <div className="flex flex-col items-center gap-4 py-12 text-center">
              <p className="text-sm text-landing-muted">{t('empty')}</p>
              {isAdmin && (
                <Button className="h-11 gap-2 rounded-2xl cursor-pointer" onClick={() => setCreateOpen(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>{t('newAlbum')}</span>
                </Button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {albums.map((album) => (
                <Link
                  key={album.id}
                  href={`/baby/${babyId}/albums/${album.id}`}
                  className="group rounded-2xl bg-landing-surface border border-landing-border overflow-hidden shadow-sm hover:shadow-md transition-shadow outline-none focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:border-ring"
                >
                  <div className="relative aspect-square bg-landing-background flex items-center justify-center">
                    {album.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={album.coverUrl}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover contain-paint group-hover:scale-[1.02] transition-transform"
                      />
                    ) : (
                      <ImagesIcon className="h-8 w-8 text-landing-muted" />
                    )}
                  </div>
                  <div className="p-3">
                    <p className="text-sm font-semibold text-landing-foreground line-clamp-2 break-words">{album.name}</p>
                    <p className="text-xs text-landing-muted">{t('photoCount', { count: album.photoCount })}</p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Tabs.Panel>
      </Tabs.Root>

      {selection.selecting && (
        <SelectionBar
          count={selection.selectedIds.size}
          adminOnlyCount={adminOnlyCount}
          onCancel={selection.cancel}
          onShare={() => setShareOpen(true)}
        />
      )}

      {shareOpen && (
        <ShareModal
          babyId={babyId}
          target={{ kind: 'photos', photoIds: allPhotos.filter((p) => selection.selectedIds.has(p.id)).map((p) => p.id) }}
          onClose={() => setShareOpen(false)}
          onDone={selection.cancel}
          onShowLinks={() => { setShareOpen(false); setLinksOpen(true) }}
        />
      )}

      {linksOpen && <ShareLinksModal babyId={babyId} onClose={() => setLinksOpen(false)} />}

      {lightboxIndex !== null && (
        <PhotoLightbox
          photos={lightboxPhotos}
          initialIndex={lightboxIndex}
          alt={t('tabAllPhotos')}
          onClose={() => setLightboxIndex(null)}
        />
      )}

      {createOpen && (
        <CreateAlbumModal
          babyId={babyId}
          circles={circles}
          onClose={() => setCreateOpen(false)}
        />
      )}

      {addPhotosOpen && (
        <AddPhotosModal
          babyId={babyId}
          albumId={null}
          onClose={() => setAddPhotosOpen(false)}
        />
      )}

      {sendOpen && (
        <SendPhotosModal
          babyId={babyId}
          userId={userId}
          pendingCount={mySubmissions.length}
          pendingVideoCount={mySubmissions.filter((item) => item.mimeType.startsWith('video/')).length}
          onClose={() => setSendOpen(false)}
        />
      )}

      {infoPhoto && (
        <PhotoInfoModal
          babyId={babyId}
          photo={infoPhoto}
          circleInfo={{ circleIds: infoPhoto.circleIds, circleSource: infoPhoto.circleSource, sourceCircleIds: infoPhoto.sourceCircleIds }}
          currentAlbumId={infoPhoto.albumId}
          albums={albums}
          circles={circles}
          onClose={() => setInfoPhotoId(null)}
        />
      )}
    </div>
  )
}
