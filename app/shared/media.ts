import { z } from 'zod';

const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const host = `${label}(?:\\.${label})*`;
const domain = z
  .string()
  .max(270)
  .regex(new RegExp(`^https://(?:\\*\\.${host}|${host}(?::[0-9]{1,5})?)$`, 'i'))
  .refine((s) => URL.canParse(s));
export const maxCspDomains = 20;
export const cspDomainsSchema = z.array(domain).max(maxCspDomains);
export const markdownMime = 'text/markdown';
export const markdownSource = 'source.md';
export const isMarkdownFile = (name: string, mime?: string) =>
  /\.(?:md|markdown)$/i.test(name) || mime?.split(';', 1)[0].trim().toLowerCase() === markdownMime;
const markdownMedia = z.strictObject({
  csp_domains: cspDomainsSchema,
  format: z.literal('markdown'),
  auto_height: z.literal(true).optional(),
});
export const mediaJsonSchema = z.union([
  z.strictObject({ duration_sec: z.number().nonnegative().nullable() }),
  z.strictObject({ frames: z.int().gt(1) }),
  z.strictObject({ csp_domains: cspDomainsSchema }),
  markdownMedia,
]);
export function isMarkdown(
  meta: z.infer<typeof mediaJsonSchema> | null | undefined,
): meta is z.infer<typeof markdownMedia> {
  return !!meta && 'format' in meta && meta.format === 'markdown';
}
export const mediaContextSchema = z.strictObject({
  time_sec: z.number().nonnegative().optional(),
  frame: z.int().nonnegative().optional(),
});
export function mediaKind(
  item: { kind: string },
  version?: { mime: string; media_json?: z.infer<typeof mediaJsonSchema> | null } | null,
) {
  if (version ? version.mime.startsWith('video/') : item.kind === 'video') return 'video';
  if (version ? version.mime === 'text/html' : item.kind === 'html')
    return isMarkdown(version?.media_json) ? 'markdown' : 'html';
  if (version?.mime === 'image/svg+xml') return 'svg';
  if (version?.media_json && 'frames' in version.media_json) return 'animated';
  return 'image';
}
