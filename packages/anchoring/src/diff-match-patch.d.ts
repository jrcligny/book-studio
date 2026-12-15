declare module 'diff-match-patch' {
  export type Diff = [number, string];
  export default class DiffMatchPatch {
    Match_Threshold: number;
    Match_Distance: number;
    diff_main(text1: string, text2: string): Diff[];
    diff_cleanupSemantic(diffs: Diff[]): void;
    diff_xIndex(diffs: Diff[], loc: number): number;
    match_main(text: string, pattern: string, loc: number): number;
  }
}
