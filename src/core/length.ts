const WORDS_PER_MINUTE = 230;
export type Media = { video_id?: string; duration_seconds?: number | null; thumbnail_url?: string | null; image_url?: string | null } | null;

/** Reading time for an article, running time for a video: "3 min", "15 min video". */
export function lengthLabel(item: { kind: string; word_count: number; media: Media }): string {
  if (item.kind === "video") {
    const s = item.media?.duration_seconds;
    return s ? `${Math.max(1, Math.ceil(s / 60))} min video` : "video";
  }
  return `${Math.max(1, Math.ceil(item.word_count / WORDS_PER_MINUTE))} min`;
}
