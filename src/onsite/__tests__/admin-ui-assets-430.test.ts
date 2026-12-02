/**
 * #455 (part of #430, #452 choice 12): the "Default assets" section of the admin page. Evidence: the legacy-2026 admin page (the "Default assets" tab:
 * type check, scale-down to the maximum, SVG kept, PNG stays PNG and anything else becomes JPEG 0.85, URL check, saved/cleared messages),
 * RULINGS R-30 (the routes `GET`/`PUT /api/config/assets`, `DELETE /api/config/assets/{key}`), #454 (the server refuses "" as a value, so a key is cleared by `DELETE`).
 * The image functions are plain exports of main.js (#456 reuses them), tested here without a DOM; the canvas step itself is a maintainer's look in a browser.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { boot, disposeAll } from './onsite-harness.js';
import { ODP } from './datasets.js';
import * as ui from '../../admin-ui/main.js';

afterEach(disposeAll);

describe('the image is checked and prepared in the browser', () => {
  it('a non-image is refused with the legacy text; an image type is accepted', () => {
    expect(ui.imageTypeError('application/pdf')).toBe('Please select an image file');
    expect(ui.imageTypeError('')).toBe('Please select an image file');
    for (const t of ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp']) expect(ui.imageTypeError(t)).toBeNull();
  });

  it('the maxima: logo 200x80, partner logo 300x80, footer banner 1920x200', () => {
    expect(ui.ASSET_LIMITS).toEqual({
      logoUrl: { maxWidth: 200, maxHeight: 80 },
      partnerLogoUrl: { maxWidth: 300, maxHeight: 80 },
      footerImageUrl: { maxWidth: 1920, maxHeight: 200 },
    });
  });

  it('a 4000x400 footer is scaled to 1920x192 (the width limits, ratio kept)', () => {
    expect(ui.targetSize('footerImageUrl', 4000, 400)).toEqual({ width: 1920, height: 192 });
  });

  it('a tall logo is limited by its height; a small image is not scaled up', () => {
    expect(ui.targetSize('logoUrl', 400, 400)).toEqual({ width: 80, height: 80 });
    expect(ui.targetSize('partnerLogoUrl', 100, 40)).toEqual({ width: 100, height: 40 });
    expect(ui.targetSize('logoUrl', 200, 80)).toEqual({ width: 200, height: 80 });
  });

  it('SVG is kept as it is, not re-encoded', () => {
    expect(ui.outputFormat('image/svg+xml')).toEqual({ keep: true });
  });

  it('PNG stays PNG; JPEG and anything else becomes JPEG at quality 0.85 (a JPEG source never comes out as PNG)', () => {
    expect(ui.outputFormat('image/png')).toEqual({ keep: false, type: 'image/png', quality: undefined });
    expect(ui.outputFormat('image/jpeg')).toEqual({ keep: false, type: 'image/jpeg', quality: 0.85 });
    expect(ui.outputFormat('image/webp')).toEqual({ keep: false, type: 'image/jpeg', quality: 0.85 });
  });

  it('the size text of a data URI: WxH and the KB of the string; over 100 KB it warns', () => {
    const small = 'data:image/png;base64,' + 'A'.repeat(2048 - 22);
    expect(ui.dataUriSizeText(small, 200, 80)).toEqual({ text: '200x80 (2 KB)', warning: false });
    const big = 'data:image/png;base64,' + 'A'.repeat(150 * 1024);
    expect(ui.dataUriSizeText(big, 1920, 192)).toMatchObject({ text: expect.stringContaining('150 KB'), warning: true });
    expect(ui.dataUriSizeText(small, null, null).text).toBe('vector (2 KB)');
  });

  it('a URL must start with http:// or https://; an empty one is asked for', () => {
    expect(ui.assetUrlError('')).toBe('Please enter a URL');
    expect(ui.assetUrlError('   ')).toBe('Please enter a URL');
    expect(ui.assetUrlError('ftp://x/y.png')).toBe('URL must start with http:// or https://');
    expect(ui.assetUrlError('/local/y.png')).toBe('URL must start with http:// or https://');
    expect(ui.assetUrlError('http://x/y.png')).toBeNull();
    expect(ui.assetUrlError(' https://x/y.png ')).toBeNull();
  });
});

describe('requests and results (R-30)', () => {
  it('loading: GET /api/config/assets', () => {
    expect(ui.assetsLoadRequest()).toEqual({ method: 'GET', path: '/api/config/assets' });
  });

  it('an upload saves at once: PUT /api/config/assets with the one key and the data URI', () => {
    expect(ui.assetSaveRequest('logoUrl', 'data:image/png;base64,AAAA')).toEqual({
      method: 'PUT', path: '/api/config/assets', body: { logoUrl: 'data:image/png;base64,AAAA' },
    });
  });

  it('Clear for a cleared key is the DELETE route, never a PUT of an empty value', () => {
    for (const key of ['logoUrl', 'partnerLogoUrl', 'footerImageUrl']) {
      expect(ui.assetClearRequest(key)).toEqual({ method: 'DELETE', path: `/api/config/assets/${key}` });
    }
  });

  it('the result is shown: "Logo saved (WxH)", "Logo cleared", or the error', () => {
    expect(ui.assetResult('save', 'logoUrl', 200, { success: true, assets: {} }, { width: 200, height: 50 })).toEqual({ ok: true, message: 'Logo saved (200×50)' });
    expect(ui.assetResult('save', 'footerImageUrl', 200, { success: true }, { width: null, height: null }).message).toBe('Footer banner saved (SVG)');
    expect(ui.assetResult('clear', 'partnerLogoUrl', 200, { success: true })).toEqual({ ok: true, message: 'Partner logo cleared' });
    expect(ui.assetResult('save', 'logoUrl', 400, { error: 'logoUrl must be a URL' }, { width: 1, height: 1 })).toEqual({ ok: false, message: 'logoUrl must be a URL' });
    expect(ui.assetResult('clear', 'logoUrl', 500, null).message).toContain('500');
  });
});

describe('the section is on the page served by the on-site process', () => {
  it('"Default assets" is a card between Clients and Logs, with three cards and no tabs', async () => {
    const env = await boot({ startAt: ODP.startAt });
    const html = await (await fetch(`http://127.0.0.1:${env.h.port}/`)).text();
    const at = (s: string) => html.indexOf(s);
    expect(at('Default assets')).toBeGreaterThan(-1);
    expect(at('id="clientsTitle"')).toBeLessThan(at('Default assets'));
    expect(at('Default assets')).toBeLessThan(at('id="logsTitle"'));
    for (const key of ['logoUrl', 'partnerLogoUrl', 'footerImageUrl']) expect(html).toContain(`data-key="${key}"`);
    for (const hint of ['max 200×80', 'max 300×80', 'max 1920×200']) expect(html).toContain(hint);
    expect(html).not.toContain('role="tab"');
  });
});
