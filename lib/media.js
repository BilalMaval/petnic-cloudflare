// Product gallery items are stored as plain URLs. What kind of item a URL is
// comes from the URL itself, so no database change is needed:
//   photo        any image address
//   video        a direct video file (.mp4 .webm .mov .m4v), e.g. one uploaded in admin
//   youtube/vimeo a link that is shown in that site's player

const VIDEO_FILE = /\.(mp4|webm|mov|m4v)$/i;
const YOUTUBE_ID = /^[\w-]{11}$/;

export const MAX_VIDEO_MB = 50;

function parse(url) {
  try {
    const u = new URL(String(url).trim());
    return ['http:', 'https:'].includes(u.protocol) ? u : null;
  } catch { return null; }
}

// -> { kind: 'image' | 'video' | 'youtube' | 'vimeo', url, embedUrl?, thumb? }
export function mediaOf(raw) {
  const url = String(raw || '').trim();
  const u = parse(url);
  if (!u) return { kind: 'image', url };
  const host = u.hostname.replace(/^www\./, '').replace(/^m\./, '');

  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    let id = host === 'youtu.be' ? u.pathname.slice(1).split('/')[0] : u.searchParams.get('v');
    if (!id) { const m = /^\/(?:embed|shorts|live|v)\/([\w-]{11})/.exec(u.pathname); id = m?.[1]; }
    if (id && YOUTUBE_ID.test(id)) {
      return { kind: 'youtube', url, embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`, thumb: `https://img.youtube.com/vi/${id}/hqdefault.jpg` };
    }
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = /\/(?:video\/)?(\d{6,12})(?:\/|$)/.exec(u.pathname);
    if (m) return { kind: 'vimeo', url, embedUrl: `https://player.vimeo.com/video/${m[1]}?dnt=1` };
  }
  if (VIDEO_FILE.test(u.pathname)) return { kind: 'video', url };
  return { kind: 'image', url };
}

export const isVideoItem = (raw) => mediaOf(raw).kind !== 'image';

// The product's gallery as a list of items: the main image first, then the extras
// (gallery_urls may be an array, a JSON string or a comma-separated string).
export function buildGallery(product) {
  const source = product?.gallery_urls || product?.gallery_images;
  let extra = [];
  try {
    if (Array.isArray(source)) extra = source;
    else if (typeof source === 'string' && source.trim()) extra = source.trim().startsWith('[') ? JSON.parse(source) : source.split(',');
  } catch { extra = []; }
  const urls = [product?.image_url, ...extra].map((s) => String(s || '').trim()).filter(Boolean);
  return [...new Set(urls)].map(mediaOf);
}
