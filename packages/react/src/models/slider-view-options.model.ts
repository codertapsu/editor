/** What an image slider's bar (SliderView) says, what its buttons do, and whether they may. */
export interface SliderViewOptions {
  /** Its words in the editor's language, read as it is drawn and again on each language change. */
  words: () => {
    previous: string;
    next: string;
    /** The count a screen reader hears ("Slide 2 of 5"), with its {{ current }} and {{ total }}. */
    count: string;
    /** "Add picture slide", the name of the button that shows `addPictureShort`. */
    addPicture: string;
    addPictureShort: string;
    changePicture: string;
    deletePicture: string;
    deleteSlide: string;
    /** The ⋯ button's name: it opens the slider's row in the dock. */
    options: string;
  };
  /** What its buttons do with the slide in view: given the slider's position and the slide's place in it. */
  actions: () => {
    addPicture: (carouselPos: number, index: number) => void;
    changePicture: (carouselPos: number, index: number) => void;
    deleteSlide: (carouselPos: number, index: number) => void;
    options: (carouselPos: number, index: number) => void;
  };
  /** Whether its slides may be changed now: the profile has sliders, and schema 2 may be written. */
  offer: () => boolean;
  /**
   * Whether pictures may be picked now: the host has an upload service to
   * send them to (EditorHost.upload). Without one the bar has no "Add
   * picture" and no "Change picture"; a slide may still be deleted. Read as
   * the bar is drawn, and again on each tap.
   */
  pictures: () => boolean;
}
