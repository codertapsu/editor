/**
 * The tools a surface offers beside writing, behind More options: UI only,
 * as core's ProfileCapabilities says what a surface offers to insert. What a
 * document holds and how it shows are the same on every surface.
 */
export interface ProfileTools {
  /** Version history, where the host keeps versions (EditorHost.history). */
  history: boolean;
}
