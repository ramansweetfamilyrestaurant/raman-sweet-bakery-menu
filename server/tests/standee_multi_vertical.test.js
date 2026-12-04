import { test, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { 
  STANDEE_THEMES, 
  STANDEE_FRAMES, 
  resolveQrCenterLogo,
  resolveStandeeSpec,
  buildStandeeCardHtml,
  renderStandeeToCanvas
} from '../../src/utils/standeeTemplates.js';
import { resolveTenantCapabilities } from '../../src/utils/planCapabilities.js';

describe('Standee & Sticker Designer Multi-Vertical Capabilities', () => {
  it('Includes dedicated Hotel Sapphire theme and Cinema Amber theme', () => {
    assert.ok(STANDEE_THEMES.hotel_sapphire, 'hotel_sapphire theme must exist');
    assert.ok(STANDEE_THEMES.cinema_amber, 'cinema_amber theme must exist');

    assert.strictEqual(STANDEE_THEMES.hotel_sapphire.badgeBg, '#1E3A8A');
    assert.strictEqual(STANDEE_THEMES.cinema_amber.badgeBorder, '#F59E0B');
  });

  it('Includes Hotel Tent Card and Cinema Armrest Sticker frames', () => {
    assert.ok(STANDEE_FRAMES.tent_card, 'tent_card frame must exist');
    assert.ok(STANDEE_FRAMES.sticker, 'sticker frame must exist');

    assert.strictEqual(STANDEE_FRAMES.tent_card.name, 'Hotel Tent Card');
    assert.strictEqual(STANDEE_FRAMES.sticker.name, 'Cinema Armrest Sticker');
  });

  it('buildStandeeCardHtml dynamically renders IN-ROOM DINING and hotel instructions for rooms', () => {
    const html = buildStandeeCardHtml({
      space: { spaceType: 'room', spaceNumber: '302', badge: 'ROOM 302' },
      restaurant: { name: 'Grand Palace Resort' },
      themeId: 'hotel_sapphire',
      frameStyle: 'tent_card',
      qrDataUrl: 'data:image/png;base64,mock'
    });

    assert.ok(html.includes('IN-ROOM DINING'), 'Must render IN-ROOM DINING pill');
    assert.ok(html.includes('SCAN TO ORDER'), 'Must render SCAN TO ORDER heading');
    assert.ok(html.includes('Meals, water &amp; room service at your door'), 'Must render English room service subtitle');
    assert.ok(!html.includes('कमरे में खाना मंगाएं'), 'Must omit extra Hindi line on Hotel standee');
    assert.ok(html.includes('Scan QR'), 'Must render Scan QR step');
    assert.ok(html.includes('Room Delivery'), 'Must render Room Delivery step');
  });

  it('buildStandeeCardHtml dynamically renders SCAN & ORDER split layout and seat ticket for cinema seats', () => {
    const html = buildStandeeCardHtml({
      space: { spaceType: 'cinema_seat', spaceNumber: 'E14', badge: 'AUDI 2 • E-14' },
      restaurant: { name: 'Starview Multiplex' },
      themeId: 'cinema_amber',
      frameStyle: 'sticker',
      qrDataUrl: 'data:image/png;base64,mock'
    });

    assert.ok(html.includes('SCAN &amp;'), 'Must render SCAN & ORDER headline');
    assert.ok(html.includes('View Menu'), 'Must render View Menu step');
    assert.ok(html.includes('Order Snacks &amp; Beverages'), 'Must render Order Snacks & Beverages step');
    assert.ok(html.includes('Get Service at Your Seat'), 'Must render Get Service at Your Seat step');
    assert.ok(html.includes('AUDI 2 • E-14'), 'Must render seat badge in ticket');
  });

  it('buildStandeeCardHtml dynamically renders SCAN TO ORDER and table instructions for restaurants', () => {
    const html = buildStandeeCardHtml({
      space: { spaceType: 'table', spaceNumber: '5', badge: 'TABLE 05' },
      restaurant: { name: 'Royal Spice Restaurant' },
      themeId: 'emerald',
      frameStyle: 'acrylic',
      qrDataUrl: 'data:image/png;base64,mock'
    });

    assert.ok(html.includes('SCAN TO ORDER'), 'Must render SCAN TO ORDER pill');
    assert.ok(html.includes('Scan QR'), 'Must render Scan QR step');
    assert.ok(html.includes('Order Food'), 'Must render Order Food step');
  });

  it('buildStandeeCardHtml dynamically renders TAKEAWAY / COUNTER standees for restaurant billing counters', () => {
    const html = buildStandeeCardHtml({
      space: { spaceType: 'counter', spaceNumber: 'COUNTER', badge: 'BILLING COUNTER' },
      restaurant: { name: 'Raman Sweet & Bakery' },
      themeId: 'emerald',
      frameStyle: 'acrylic',
      qrDataUrl: 'data:image/png;base64,mock'
    });

    assert.ok(html.includes('TAKEAWAY / COUNTER'), 'Must render TAKEAWAY / COUNTER pill');
    assert.ok(html.includes('BILLING COUNTER'), 'Must render BILLING COUNTER badge');
    assert.ok(html.includes('पार्सल / काउंटर आर्डर करें'), 'Must render Hindi takeaway counter instruction');
    assert.ok(html.includes('Pick Up'), 'Must render Pick Up step');
  });

  it('Uses distinct Cinema split layout vs Dining/Hotel ribbon layout and respects white-label watermark removal', () => {
    const cinemaHtml = buildStandeeCardHtml({
      space: { spaceType: 'cinema_seat', badge: 'AUDI 1 • A-12' },
      restaurant: { name: 'Starview Multiplex', watermark_removal_enabled: true },
      themeId: 'cinema_amber',
      frameStyle: 'sticker',
      qrDataUrl: 'data:image/png;base64,mock'
    });
    assert.ok(cinemaHtml.includes('cinema-center-split'), 'Cinema must render dedicated split seat layout');
    assert.ok(cinemaHtml.includes('cinema-seat-ticket'), 'Cinema must render bottom seat ticket strip');
    assert.ok(cinemaHtml.includes('Starview Multiplex'), 'Cinema must display theatre brand name');
    assert.ok(!cinemaHtml.includes('Powered by'), 'Enterprise watermark removal hides TouchQR branding on cinema card');

    const hotelHtml = buildStandeeCardHtml({
      space: { spaceType: 'room', badge: 'ROOM NO. 101' },
      restaurant: { name: 'Grand Palace Resort' },
      themeId: 'emerald',
      frameStyle: 'tent_card',
      qrDataUrl: 'data:image/png;base64,mock'
    });
    assert.ok(!hotelHtml.includes('cinema-center-split'), 'Hotel must not use cinema split layout');
    assert.ok(hotelHtml.includes('standee-ribbon-footer'), 'Hotel must include curved ribbon footer when watermark active');
    assert.ok(hotelHtml.includes('IN-ROOM HOSPITALITY &amp; DINING'), 'Hotel default tagline avoids restaurant-only phrasing and 24x7 claims');
    assert.ok(!hotelHtml.includes('24x7'), 'Hotel default copy must never promise 24x7 service');

    const diningHtml = buildStandeeCardHtml({
      space: { spaceType: 'table', badge: 'TABLE NO. 1' },
      restaurant: { name: 'Raman Sweet Bakery', address: 'Motihari', phone: '9876543210' },
      themeId: 'emerald',
      frameStyle: 'acrylic',
      qrDataUrl: 'data:image/png;base64,mock'
    });
    assert.ok(diningHtml.includes('dining-top-pill'), 'Dining must place prominent pill bar above QR plaque');
    assert.ok(diningHtml.includes('ribbon-wave-svg'), 'Dining must render curved wave SVG ribbon footer');
    assert.ok(hotelHtml.includes('ribbon-wave-svg') && hotelHtml.includes('class="scan-pill"'), 'Hotel must place IN-ROOM DINING pill over QR plaque with curved wave ribbon');

    const hotelSpec = resolveStandeeSpec({ space: { spaceType: 'room' }, restaurant: { name: 'Grand Palace', watermark_removal_enabled: true } });
    assert.strictEqual(hotelSpec.isHotel, true);
    assert.strictEqual(hotelSpec.showWatermark, false);
  });

  it('renderStandeeToCanvas executes cleanly across Cinema, Hotel, and Dining without overlap or ReferenceErrors', async () => {
    const prevImage = globalThis.Image;
    globalThis.Image = class {
      constructor() {
        setTimeout(() => this.onload && this.onload(), 1);
      }
      set src(v) {
        this._src = v;
      }
    };
    try {
      const makeCtx = (ops) => ({
        save() {}, restore() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
        quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, setLineDash() {}, fill() {}, stroke() {},
        fillRect() {}, drawImage() {},
        strokeRect(...a) { ops.push(['strokeRect', ...a]); },
        createLinearGradient() { return { addColorStop() {} }; },
        createRadialGradient() { return { addColorStop() {} }; },
        measureText(t) { return { width: String(t).length * 10 }; },
        fillText(t, x, y) { ops.push(['fillText', String(t), Math.round(x), Math.round(y)]); }
      });

      const scenarios = [
        ['cinema_amber', 'sticker', { spaceType: 'cinema_seat', badge: 'SEAT A-12' }, { name: 'Starview Multiplex' }],
        ['hotel_sapphire', 'tent_card', { spaceType: 'room', badge: 'ROOM NO. 101' }, { name: 'Grand Heritage Hotel', address: 'Long Street Address, Jaipur Rajasthan 302001', phone: '9754928347' }],
        ['emerald', 'acrylic', { spaceType: 'table', badge: 'TABLE NO. 1' }, { name: 'Raman Sweet Bakery & Family Restaurant', address: 'Rajabazar Main Road, Motihari, Bihar', phone: '9785790555' }]
      ];

      for (const [themeId, frameStyle, space, restaurant] of scenarios) {
        const ops = [];
        const canvas = { getContext() { return makeCtx(ops); } };
        await renderStandeeToCanvas(canvas, { space, restaurant, themeId, frameStyle, qrDataUrl: 'data:image/png;base64,ok' });
        const lastOp = ops[ops.length - 1];
        assert.strictEqual(lastOp[0], 'strokeRect', `Border must draw last for ${space.spaceType}`);
          const bodyTexts = ops.filter(o => o[0] === 'fillText' && !['TouchQR', 'Powered by', 'Touch', 'QR', 'THANK YOU'].some(k => o[1].includes(k)));
        const maxBodyY = Math.max(...bodyTexts.map(t => t[3]));
        assert.ok(maxBodyY < 1518, `Body/contact text (${maxBodyY}) must never collide into bottom curved arch on ${space.spaceType}`);
      }
    } finally {
      globalThis.Image = prevImage;
    }
  });

  it('Shows Powered by TQ TouchQR by default across all plan tiers until watermark_removal_enabled is toggled ON', () => {
    for (const planTier of ['basic', 'pro', 'enterprise', 'hotel_basic', 'hotel_pro', 'cinema_basic', 'cinema_pro']) {
      const caps = resolveTenantCapabilities({ plan_tier: planTier, business_type: planTier.startsWith('cinema') ? 'cinema_theatre' : planTier.startsWith('hotel') ? 'hotel_resort' : 'restaurant' });
      assert.strictEqual(caps.watermark_removal_enabled, false, `Expected watermark_removal_enabled=false by default on ${planTier}`);

      const spec = resolveStandeeSpec({
        space: { spaceType: planTier.startsWith('cinema') ? 'cinema_seat' : planTier.startsWith('hotel') ? 'room' : 'table', badge: 'A-1' },
        restaurant: { name: 'Demo Spot', watermark_removal_enabled: caps.watermark_removal_enabled },
        themeId: planTier.startsWith('cinema') ? 'cinema_amber' : planTier.startsWith('hotel') ? 'hotel_sapphire' : 'emerald'
      });
      assert.strictEqual(spec.showWatermark, true, `Expected showWatermark=true by default on ${planTier}`);
      const html = buildStandeeCardHtml({
        space: { spaceType: planTier.startsWith('cinema') ? 'cinema_seat' : planTier.startsWith('hotel') ? 'room' : 'table', badge: 'A-1' },
        restaurant: { name: 'Demo Spot', watermark_removal_enabled: caps.watermark_removal_enabled },
        themeId: planTier.startsWith('cinema') ? 'cinema_amber' : planTier.startsWith('hotel') ? 'hotel_sapphire' : 'emerald',
        qrDataUrl: 'data:image/png;base64,ok'
      });
      assert.ok(html.includes('Powered by') && html.includes('Touch') && html.includes('QR'), `Expected Powered by TouchQR HTML on ${planTier}`);
    }

    const vipCaps = resolveTenantCapabilities({ plan_tier: 'cinema_basic', subscription_type: 'ADMIN_GRANTED', is_complimentary: true });
    assert.strictEqual(vipCaps.watermark_removal_enabled, false, 'Complimentary VIP keeps TouchQR watermark visible unless plan enables watermark_removal_enabled');

    const whiteLabelCaps = resolveTenantCapabilities({ plan_tier: 'cinema_pro', watermark_removal_enabled: true });
    assert.strictEqual(whiteLabelCaps.watermark_removal_enabled, true);
  });

  it('Uses uploaded business logo inside QR center across verticals, supports modes, and eliminates non-amber Cinema TQ leak', async () => {
    const uploadedLogo = 'https://pub-demo.r2.dev/restaurants/1/logos/brand.webp';
    for (const [spaceType, themeId] of [['table', 'emerald'], ['room', 'hotel_sapphire'], ['cinema_seat', 'cinema_amber']]) {
      const spec = resolveStandeeSpec({
        space: { spaceType, badge: 'A-1' },
        restaurant: { name: 'Custom Brand', logo: uploadedLogo, watermark_removal_enabled: false },
        themeId
      });
      assert.strictEqual(spec.qrCenterLogo.kind, 'business');
      assert.strictEqual(spec.qrCenterLogo.src, '/api/r2-proxy/restaurants/1/logos/brand.webp');

      const html = buildStandeeCardHtml({
        space: { spaceType, badge: 'A-1' },
        restaurant: { name: 'Custom Brand', logo: uploadedLogo },
        themeId,
        qrDataUrl: 'data:image/png;base64,ok'
      });
      assert.ok(html.includes('qr-center-logo-badge'), `Expected business logo center badge on ${spaceType}`);
      assert.ok(html.includes('/api/r2-proxy/restaurants/1/logos/brand.webp'));
    }

    // Default placeholder logo must NOT override plain QR or Cinema TQ fallback
    const defaultLogoDining = resolveQrCenterLogo({ restaurant: { logo: '/images/default-logo.webp' }, isCinema: false, showWatermark: true });
    assert.strictEqual(defaultLogoDining.kind, 'none');
    assert.strictEqual(defaultLogoDining.hasCustomLogo, false);

    // Non-cinema_amber dark Cinema themes must NOT leak TouchQR badge when white-labeled
    const darkCinemaWlHtml = buildStandeeCardHtml({
      space: { spaceType: 'cinema_seat', badge: 'S1 • SEAT : B-4' },
      restaurant: { name: 'WhiteLabel Cine', watermark_removal_enabled: true },
      themeId: 'sapphire',
      qrDataUrl: 'data:image/png;base64,ok'
    });
    assert.ok(!darkCinemaWlHtml.includes('qr-center-tq-badge'), 'White-labeled non-amber Cinema must not render TQ center badge');

    // Explicit modes ('none' & 'touchqr')
    assert.strictEqual(resolveQrCenterLogo({ restaurant: { logo: uploadedLogo }, showWatermark: true, qrLogoMode: 'none' }).kind, 'none');
    assert.strictEqual(resolveQrCenterLogo({ restaurant: { logo: uploadedLogo }, showWatermark: true, qrLogoMode: 'touchqr' }).kind, 'tq');
    assert.strictEqual(resolveQrCenterLogo({ restaurant: { logo: uploadedLogo }, showWatermark: false, qrLogoMode: 'touchqr' }).kind, 'none');

    // Canvas draw test with business logo dimensions present
    const prevImage = globalThis.Image;
    const drawnSources = [];
    globalThis.Image = class {
      constructor() {
        this.naturalWidth = 240;
        this.naturalHeight = 160;
        setTimeout(() => this.onload && this.onload(), 1);
      }
      set src(v) {
        this._src = v;
      }
      get src() {
        return this._src;
      }
    };
    try {
      const ctx = {
        save() {}, restore() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
        quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, setLineDash() {}, fill() {}, stroke() {},
        clip() {}, fillRect() {}, strokeRect() {},
        drawImage(img) { drawnSources.push(img.src); },
        createLinearGradient() { return { addColorStop() {} }; },
        createRadialGradient() { return { addColorStop() {} }; },
        measureText(t) { return { width: String(t).length * 10 }; },
        fillText() {}
      };
      await renderStandeeToCanvas(
        { getContext() { return ctx; } },
        {
          space: { spaceType: 'table', badge: 'TABLE 5' },
          restaurant: { name: 'Custom Dining', logo: uploadedLogo },
          themeId: 'emerald',
          qrDataUrl: 'data:image/png;base64,qr'
        }
      );
      assert.ok(drawnSources.includes('/api/r2-proxy/restaurants/1/logos/brand.webp'), 'Canvas must draw business logo in QR center');
    } finally {
      globalThis.Image = prevImage;
    }
  });
});
