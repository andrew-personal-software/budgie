const WORDS_PER_MINUTE = 230;
export type Media = { video_id?: string; audio_url?: string; duration_seconds?: number | null; thumbnail_url?: string | null; image_url?: string | null } | null;

/** Reading time for an article, running time for a video or podcast: "3 min", "15 min video", "45 min listen". */
export function lengthLabel(item: { kind: string; word_count: number; media: Media }): string {
  if (item.kind === "video") {
    const s = item.media?.duration_seconds;
    return s ? `${Math.max(1, Math.ceil(s / 60))} min video` : "video";
  }
  if (item.kind === "podcast") {
    const s = item.media?.duration_seconds;
    return s ? `${Math.max(1, Math.ceil(s / 60))} min listen` : "podcast";
  }
  return `${Math.max(1, Math.ceil(item.word_count / WORDS_PER_MINUTE))} min`;
}
