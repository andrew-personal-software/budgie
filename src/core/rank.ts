// Snake-case keys: a candidate minus item_id is the features snapshot stored on each impression (training data).
export type Candidate = {
  item_id: number;
  source_id: number;
  author: string | null;
  word_count: number;
  is_teaser: boolean;
  age_hours: number;
  source_ups: number;
  source_downs: number;
  clicks: number;
  kind: string;
  duration_seconds: number | null;
  tags: string[]; // LLM tags (item_tags), sorted; stored for the learned ranker, not scored yet
};

export const features = ({ item_id: _, ...rest }: Candidate) => rest;

// v1 ranker: source track record + length + recency, each in [0, 1]. v2: videos and podcasts use their duration for length.
export const RANKER_VERSION = "rules-v2";
const SOURCE_WEIGHT = 0.45;
const LENGTH_WEIGHT = 0.35;
const RECENCY_WEIGHT = 0.2;
const LENGTH_MIDPOINT = 600; // words where the length term is 0.5
const VIDEO_MIDPOINT_SECONDS = 600;
const LENGTH_STEEPNESS = 2;
const RECENCY_TAU_HOURS = 72;
const NEUTRAL = 0.5;

export const sourceTerm = (c: Candidate) => (c.source_ups + 1) / (c.source_ups + c.source_downs + 2);

export function lengthTerm(c: Candidate): number {
  if (c.is_teaser) return NEUTRAL;
  let x: number;
  if (c.kind === "video" || c.kind === "podcast") {
    if (!c.duration_seconds) return NEUTRAL;
    x = Math.log(c.duration_seconds / VIDEO_MIDPOINT_SECONDS) * LENGTH_STEEPNESS;
  } else {
    x = Math.log(Math.max(c.word_count, 1) / LENGTH_MIDPOINT) * LENGTH_STEEPNESS;
  }
  return 1 / (1 + Math.exp(-x));
}

export const recencyTerm = (c: Candidate) => Math.exp(-Math.max(c.age_hours, 0) / RECENCY_TAU_HOURS);

export function rulesScore(c: Candidate): number {
  return SOURCE_WEIGHT * sourceTerm(c) + LENGTH_WEIGHT * lengthTerm(c) + RECENCY_WEIGHT * recencyTerm(c);
}
