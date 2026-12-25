import type { CarouselAspect } from '@codertapsu/editor-core';
import type { Command } from '@tiptap/pm/state';

import {
  addTextSlide,
  CAROUSEL_SHAPES,
  deleteCarousel,
  deleteSlide,
  moveSlide,
  setCarouselAspect,
} from '../editor/carousel.js';
import { deleting, slideDeleted } from '../editor/deleted.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { DockButton, Icon } from './dock-button.js';

interface CarouselRowProps {
  /** The carousel's shape, whether the slide is a picture, and whether it can move left or right. */
  aspect: CarouselAspect;
  picture: boolean;
  canMoveLeft: boolean;
  canMoveRight: boolean;
  /**
   * Opens the picker for a picture slide after this one (the "+" sheet's
   * upload path); null when no file may be picked (no upload service).
   */
  onAddImage: (() => void) | null;
  /** Opens the picker for another picture in this slide's place (the picture's own Replace); null likewise. */
  onChangeImage: (() => void) | null;
  /** Shows the slide's picture full screen; null for a slide of text, or a picture with no address it may load. */
  onView: (() => void) | null;
  /** Crops the slide's picture, or draws on it; null where it may not. */
  onEdit: (() => void) | null;
  /** Runs one of the carousel's commands, only while the editor takes edits. */
  run: (command: Command) => void;
  onBack: () => void;
  translate: EditorTranslate;
}

/**
 * An image slider's (a carousel's) own row, in place of the text row, its
 * main actions first and in words: ＋ a picture after this slide (from the
 * picker), another picture in its place and the picture full screen (a
 * picture slide), deleting this slide (the slider with its last one), ＋ a
 * slide of text; then moving the slide left or right, the slider's shape,
 * and deleting the whole slider. Each change is one transaction; a picture
 * lands once uploaded. Without an upload service no picture may be picked:
 * neither ＋ a picture nor another picture in its place is there.
 */
export function CarouselRow({
  aspect,
  picture,
  canMoveLeft,
  canMoveRight,
  onAddImage,
  onChangeImage,
  onView,
  onEdit,
  run,
  onBack,
  translate: t,
}: CarouselRowProps) {
  const shapes: Record<CarouselAspect, string> = {
    '1:1': t('rich-editor.carousel-shape-square', 'Square'),
    '4:3': t('rich-editor.carousel-shape-4-3', '4:3'),
    '16:9': t('rich-editor.carousel-shape-16-9', '16:9'),
    auto: t('rich-editor.carousel-shape-auto', "The pictures' own shape"),
  };
  const short: Record<CarouselAspect, string> = { '1:1': '1:1', '4:3': '4:3', '16:9': '16:9', auto: 'Auto' };

  return (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={onBack}>
        <Icon name="arrow_back" />
      </DockButton>
      {onAddImage && (
        <DockButton
          label={t('rich-editor.carousel-add-image', 'Add picture slide')}
          text={t('rich-editor.carousel-add-image-short', 'Add picture')}
          onPress={onAddImage}>
          <Icon name="add" />
        </DockButton>
      )}
      {picture && onChangeImage && (
        <DockButton
          label={t('rich-editor.carousel-change-image', 'Change picture')}
          text={t('rich-editor.carousel-change-image', 'Change picture')}
          onPress={onChangeImage}
        />
      )}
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
      <DockButton
        label={
          picture
            ? t('rich-editor.carousel-delete-image', 'Delete picture')
            : t('rich-editor.carousel-delete-slide', 'Delete slide')
        }
        text={
          picture
            ? t('rich-editor.carousel-delete-image', 'Delete picture')
            : t('rich-editor.carousel-delete-slide', 'Delete slide')
        }
        // The row stays on the slide the delete selects, a slide of text too.
        // The last slide takes the slider with it, and the dock's own fallback
        // brings the text row back, the caret in the line left in its place.
        onPress={() => run(deleting(slideDeleted, deleteSlide))}
      />
      <DockButton
        label={t('rich-editor.carousel-add-text', 'Add text slide')}
        text={t('rich-editor.carousel-add-text-short', 'Text slide')}
        onPress={() => run(addTextSlide)}>
        <Icon name="add" />
      </DockButton>
      <span className="zre-dock__divider" aria-hidden="true" />
      <DockButton
        label={t('rich-editor.carousel-move-left', 'Move slide left')}
        disabled={!canMoveLeft}
        onPress={() => run(moveSlide(-1))}>
        <Icon name="arrow_back_ios_new" />
      </DockButton>
      <DockButton
        label={t('rich-editor.carousel-move-right', 'Move slide right')}
        disabled={!canMoveRight}
        onPress={() => run(moveSlide(1))}>
        <Icon name="arrow_forward_ios" />
      </DockButton>
      <span className="zre-dock__divider" aria-hidden="true" />
      {CAROUSEL_SHAPES.map((shape) => (
        <DockButton
          key={shape}
          label={shapes[shape]}
          text={shape === 'auto' ? t('rich-editor.carousel-shape-auto-short', short[shape]) : short[shape]}
          pressed={aspect === shape}
          onPress={() => run(setCarouselAspect(shape))}
        />
      ))}
      <span className="zre-dock__divider" aria-hidden="true" />
      <DockButton
        label={t('rich-editor.carousel-delete', 'Delete image slider')}
        text={t('rich-editor.carousel-delete', 'Delete image slider')}
        onPress={() => {
          run(deleting('carousel', deleteCarousel));
          onBack();
        }}>
        <Icon name="delete" />
      </DockButton>
    </>
  );
}
