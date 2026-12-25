import { RADIUS_PRESETS } from '../editor/media.js';
import type { MediaState } from '../models/media-state.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { DockButton, Icon } from './dock-button.js';
import { MEDIA_ALIGNMENTS } from './media-alignments.js';

/** A size the row sets: a preset width, or Full (no size stored). */
export type MediaSizeChoice = 'small' | 'medium' | 'large' | 'full';

interface MediaRowProps {
  media: MediaState;
  /** A note's, where schema 2 may be written: its place, a picture's corners, a video's playback. */
  layout: boolean;
  onSize: (size: MediaSizeChoice) => void;
  /** Sets canonical attribute values on it: one transaction, still selected. */
  onAttrs: (attrs: Readonly<Record<string, unknown>>) => void;
  onAlt: () => void;
  /** Null when no file may be picked (no upload service): there is no Replace then. */
  onReplace: (() => void) | null;
  /** Null when there is no way to open it: no opener in the app, or an address it may not open. */
  onOpen: (() => void) | null;
  onDownload: (() => void) | null;
  /** Shows a picture full screen; null for a video, a file, or a picture with no address it may load. */
  onView: (() => void) | null;
  /** Crops a picture, or draws on it; null where it may not, or there is no way to put the new one in. */
  onEdit: (() => void) | null;
  onDelete: () => void;
  onBack: () => void;
  translate: EditorTranslate;
}

/**
 * A selected picture's, video's or file's own row, in place of the text row.
 * A picture or a video: its size (S, M, L, Full width; the current one
 * pressed), except a carousel's slide, which fills the carousel's shape.
 * In a note from schema 2 (`layout`), where it sits and a picture's corners
 * (Square, 8, 16, 24 px: a stored value off these presses none, and stays
 * until another is chosen), again not for a slide; a video's playback, as
 * the read view plays it. A picture: its description (alt text). Each:
 * replace it (where a file may be picked) and delete it first, in words,
 * then a picture's View, which shows it full screen among the document's
 * pictures, and Crop and draw, then the rest; open or download it last.
 */
export function MediaRow({
  media,
  layout,
  onSize,
  onAttrs,
  onAlt,
  onReplace,
  onOpen,
  onDownload,
  onView,
  onEdit,
  onDelete,
  onBack,
  translate: t,
}: MediaRowProps) {
  const { kind, playback } = media;
  const sizes: { size: MediaSizeChoice; label: string; text: string }[] = [
    { size: 'small', label: t('rich-editor.media-size-small', 'Small'), text: '' },
    { size: 'medium', label: t('rich-editor.media-size-medium', 'Medium'), text: '' },
    { size: 'large', label: t('rich-editor.media-size-large', 'Large'), text: '' },
    {
      size: 'full',
      label: t('rich-editor.media-size-full', 'Full width'),
      text: t('rich-editor.media-size-full-short', 'Full'),
    },
  ];

  return (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={onBack}>
        <Icon name="arrow_back" />
      </DockButton>
      {onReplace && (
        <DockButton
          label={
            kind === 'image'
              ? t('rich-editor.media-replace-image', 'Replace image')
              : kind === 'video'
                ? t('rich-editor.media-replace-video', 'Replace video')
                : t('rich-editor.media-replace-file', 'Replace file')
          }
          text={t('rich-editor.replace-short', 'Replace')}
          onPress={onReplace}>
          <Icon name="swap_horiz" />
        </DockButton>
      )}
      <DockButton
        label={
          kind === 'image'
            ? t('rich-editor.media-delete-image', 'Delete image')
            : kind === 'video'
              ? t('rich-editor.media-delete-video', 'Delete video')
              : t('rich-editor.media-delete-file', 'Delete file')
        }
        text={t('rich-editor.delete-short', 'Delete')}
        onPress={onDelete}>
        <Icon name="delete" />
      </DockButton>
      {onView && (
        <DockButton label={t('rich-editor.media-view-image', 'View picture')} onPress={onView}>
          <Icon name="open_in_full" />
        </DockButton>
      )}
      {onEdit && (
        <DockButton label={t('rich-editor.picture-edit', 'Crop and draw')} onPress={onEdit}>
          <Icon name="crop" />
        </DockButton>
      )}
      <span className="zre-dock__divider" aria-hidden="true" />
      {kind !== 'file' && !media.inCarousel && (
        <>
          {sizes.map(({ size, label, text }) => (
            <DockButton
              key={size}
              label={label}
              text={text || label}
              pressed={media.size === size}
              onPress={() => onSize(size)}
            />
          ))}
          <span className="zre-dock__divider" aria-hidden="true" />
        </>
      )}
      {layout && kind !== 'file' && !media.inCarousel && (
        <>
          {MEDIA_ALIGNMENTS.map(({ value, icon, key, label }) => (
            <DockButton
              key={value}
              label={t(key, label)}
              pressed={(media.align ?? 'left') === value}
              onPress={() => onAttrs({ align: value === 'left' ? null : value })}>
              <Icon name={icon} />
            </DockButton>
          ))}
          <span className="zre-dock__divider" aria-hidden="true" />
        </>
      )}
      {layout && kind === 'image' && !media.inCarousel && (
        <>
          {RADIUS_PRESETS.map((radius) => (
            <DockButton
              key={radius ?? 0}
              label={
                radius === null
                  ? t('rich-editor.media-radius-square', 'Square corners')
                  : t('rich-editor.media-radius', '{{ size }} px corners', { size: radius })
              }
              text={
                radius === null
                  ? t('rich-editor.media-radius-square-short', 'Square')
                  : t('rich-editor.media-radius-short', '{{ size }} px', { size: radius })
              }
              pressed={media.radius === radius}
              onPress={() => onAttrs({ radius })}
            />
          ))}
          <span className="zre-dock__divider" aria-hidden="true" />
        </>
      )}
      {layout && kind === 'video' && (
        <>
          <DockButton
            label={t('rich-editor.video-autoplay', 'Play by itself')}
            pressed={playback.autoplay}
            onPress={() => onAttrs({ autoplay: playback.autoplay ? null : true })}>
            <Icon name="autoplay" />
          </DockButton>
          {/* An autoplaying video starts muted in the read view, whatever is stored. */}
          <DockButton
            label={t('rich-editor.video-muted', 'Mute')}
            pressed={playback.muted || playback.autoplay}
            disabled={playback.autoplay}
            disabledReason={t('rich-editor.video-muted-autoplay', 'A video that plays by itself always starts muted.')}
            onPress={() => onAttrs({ muted: playback.muted ? null : true })}>
            <Icon name="volume_off" />
          </DockButton>
          <DockButton
            label={t('rich-editor.video-loop', 'Loop')}
            pressed={playback.loop}
            onPress={() => onAttrs({ loop: playback.loop ? null : true })}>
            <Icon name="repeat" />
          </DockButton>
          <DockButton
            label={t('rich-editor.video-controls', 'Show controls')}
            pressed={playback.controls}
            onPress={() => onAttrs({ controls: playback.controls ? false : null })}>
            <Icon name="video_settings" />
          </DockButton>
          <span className="zre-dock__divider" aria-hidden="true" />
        </>
      )}
      {kind === 'image' && (
        <DockButton label={t('rich-editor.media-alt', 'Describe image')} active={Boolean(media.alt)} onPress={onAlt}>
          <Icon name="short_text" />
        </DockButton>
      )}
      {kind !== 'file' && onOpen && (
        <DockButton
          label={
            kind === 'image'
              ? t('rich-editor.media-open-image', 'Open image')
              : t('rich-editor.media-open-video', 'Open video')
          }
          onPress={onOpen}>
          <Icon name="open_in_new" />
        </DockButton>
      )}
      {onDownload && (
        <DockButton
          label={
            kind === 'image'
              ? t('rich-editor.media-download-image', 'Download image')
              : kind === 'video'
                ? t('rich-editor.media-download-video', 'Download video')
                : t('rich-editor.media-download-file', 'Download file')
          }
          onPress={onDownload}>
          <Icon name="download" />
        </DockButton>
      )}
    </>
  );
}
