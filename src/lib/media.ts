// What the page can preview. Matches the types the server is willing to stream.
const KINDS = {
  image: /\.(png|jpe?g|gif|webp|bmp|avif)$/i,
  video: /\.(mp4|m4v|webm|mov|mkv|3gp)$/i,
  audio: /\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i,
  pdf: /\.pdf$/i,
  text: /\.(txt|log|md|json|xml|csv|yml|yaml|ini|conf|cfg|prop|properties|js|ts|html|htm|css|java|kt|py|sh|gradle|svg|srt|vtt)$/i,
}

export type MediaKind = keyof typeof KINDS

export const mediaKind = (name: string) => (Object.keys(KINDS) as MediaKind[]).find((kind) => KINDS[kind].test(name))
