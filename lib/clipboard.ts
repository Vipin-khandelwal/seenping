import { isSafeRedirectUrl } from '@/lib/telemetry';

export function buildEmailPixelHtml(pixelUrl: string): string {
  return `<img src="${pixelUrl}" width="1" height="1" alt="" style="width:1px;height:1px;opacity:0;border:0;display:inline-block;" />`;
}

/**
 * Copies the invisible 1x1 tracking pixel as rich-text HTML (`text/html` + `text/plain`)
 * so pasting (`Ctrl+V` / `Cmd+V`) inside Gmail's compose box embeds the real <img> node
 * instead of raw HTML source text.
 */
export async function copyTrackingPixelToClipboard(pixelUrl: string): Promise<boolean> {
  const cleanUrl = (pixelUrl || '').trim();
  if (!isSafeRedirectUrl(cleanUrl)) return false;

  const pixelHtml = buildEmailPixelHtml(cleanUrl);

  // 1. Primary: Modern Clipboard API with text/html + text/plain ClipboardItem
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      const htmlBlob = new Blob([pixelHtml], { type: 'text/html' });
      const textBlob = new Blob([pixelHtml], { type: 'text/plain' });
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': htmlBlob,
          'text/plain': textBlob,
        }),
      ]);
      return true;
    } catch {
      // Fall through to contentEditable execCommand fallback
    }
  }

  // 2. Graceful Fallback: Off-screen contentEditable DOM node selection + execCommand('copy')
  if (typeof document !== 'undefined' && document.body) {
    const container = document.createElement('div');
    container.contentEditable = 'true';
    container.setAttribute('aria-hidden', 'true');
    container.style.position = 'fixed';
    container.style.left = '-9999px';
    container.style.top = '0';
    container.style.opacity = '0';

    const img = document.createElement('img');
    img.src = cleanUrl;
    img.width = 1;
    img.height = 1;
    img.alt = '';
    img.style.width = '1px';
    img.style.height = '1px';
    img.style.opacity = '0';
    img.style.border = '0';
    img.style.display = 'inline-block';
    container.appendChild(img);

    document.body.appendChild(container);
    const selection = typeof window !== 'undefined' ? window.getSelection() : null;
    const range = document.createRange();

    try {
      range.selectNodeContents(container);
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
      if (document.execCommand('copy')) {
        return true;
      }
    } catch {
      // Fall through to plain-text fallback
    } finally {
      if (selection) {
        selection.removeAllRanges();
      }
      if (container.parentNode) {
        container.parentNode.removeChild(container);
      }
    }
  }

  // 3. Final fallback: plain text clipboard write
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(pixelHtml);
      return true;
    } catch {
      return false;
    }
  }

  return false;
}
