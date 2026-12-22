/**
 * Where something chosen from "+" or "/" lands once it is ready, which may
 * be a while later (a chip searched for, a template picked): where the "+"
 * sheet was opened, or the "/query" typed for it, followed through every
 * change made since, typed or a collaborator's (the root's insertRange).
 * `stop` lets go of that once what was chosen is in, or none will be.
 */
export interface InsertPlace {
  range: () => { from: number; to: number };
  stop: () => void;
}
