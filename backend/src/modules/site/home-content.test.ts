import { describe, expect, it } from 'vitest';
import { BUILTIN_IMAGES, IMAGE_HOSTS, homeContentSchema, isAllowedImageUrl } from './home-content.js';

const photo = 'https://images.unsplash.com/photo-1553413077-190dd305871c?auto=format&fit=crop&w=800&q=70';

function valid() {
  return {
    hero: { title: 'Title', lead: 'Lead', primaryLabel: 'Plans', secondaryLabel: 'Login' },
    scene: { enabled: true, images: [{ url: photo, alt: 'Warehouse' }] },
    steps: { title: 'Steps', items: [{ title: 'One', text: 'First' }] },
    points: { title: 'Why', items: [{ icon: 'shield' as const, title: 'Safe', text: 'Isolated' }] },
    gallery: { title: 'Gallery', items: [{ url: photo, alt: 'Warehouse', caption: 'Warehouse' }] },
    final: { title: 'Ready?', button: 'Start' },
  };
}

describe('built-in images (ADR-0039)', () => {
  it('accepts each built-in path, in the gallery and by itself', () => {
    for (const url of BUILTIN_IMAGES) expect(isAllowedImageUrl(url)).toBe(true);
    const content = valid();
    content.gallery.items = BUILTIN_IMAGES.slice(0, 4).map((url) => ({ url, alt: 'Photo', caption: 'Caption' }));
    expect(homeContentSchema.safeParse(content).success).toBe(true);
  });

  it('rejects every other local or look-alike path', () => {
    for (const url of [
      '/images/gallery/other.jpg',
      '/images/gallery/port-960.jpg?x=1',
      '/images/gallery/port-960.jpg#x',
      '/images/gallery/../../favicon.svg',
      '//images/gallery/port-960.jpg',
      'images/gallery/port-960.jpg',
      ' /images/gallery/port-960.jpg',
      '/images/gallery/port-960.jpg\n',
      '/api/v1/health',
      'https://evil.test/images/gallery/port-960.jpg',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
    ]) {
      expect(isAllowedImageUrl(url), url).toBe(false);
      const content = valid();
      content.gallery.items[0]!.url = url;
      expect(homeContentSchema.safeParse(content).success, url).toBe(false);
    }
  });
});

describe('isAllowedImageUrl', () => {
  it('accepts https links on the allowed hosts only', () => {
    expect(isAllowedImageUrl(photo)).toBe(true);
    for (const host of IMAGE_HOSTS) expect(isAllowedImageUrl(`https://${host}/a.jpg`)).toBe(true);
  });

  it('rejects other hosts, schemes, credentials, ports and look-alike hosts', () => {
    for (const url of [
      'http://images.unsplash.com/a.jpg',
      'https://example.com/a.jpg',
      'https://images.unsplash.com.evil.test/a.jpg',
      'https://evil.test/images.unsplash.com/a.jpg',
      'https://user:pass@images.unsplash.com/a.jpg',
      'https://images.unsplash.com:8443/a.jpg',
      'data:image/png;base64,AAAA',
      'javascript:alert(1)',
      '//images.unsplash.com/a.jpg',
      'not a url',
      '',
    ]) {
      expect(isAllowedImageUrl(url), url).toBe(false);
    }
  });
});

describe('homeContentSchema', () => {
  it('accepts valid content', () => {
    expect(homeContentSchema.safeParse(valid()).success).toBe(true);
  });

  it('accepts content with and without the hero image and the image sections (ADR-0057)', () => {
    // Saved before the slots existed, or sent by a client that does not know them.
    expect(homeContentSchema.safeParse(valid()).success).toBe(true);
    const full = {
      ...valid(),
      hero: { ...valid().hero, image: { url: '/images/ai/hero-robot-960.jpg', alt: 'Robot' } },
      splits: { items: [{ image: { url: '/images/ai/cloud-960.jpg', alt: 'Cloud' }, title: 'Clear', text: 'Prices first', link: 'plans' }] },
    };
    const parsed = homeContentSchema.safeParse(full);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.splits?.items[0]?.link).toBe('plans');
    expect(homeContentSchema.safeParse({ ...full, splits: { items: [] } }).success).toBe(true);
    // A section without an image is valid: the web app draws its own built-in panel for that link.
    expect(homeContentSchema.safeParse({ ...full, splits: { items: [{ title: 'Clear', text: 'Prices first', link: 'trial' }] } }).success).toBe(true);
  });

  it('rejects a bad hero image, a bad image section, an unknown link and a fourth section', () => {
    const section = { image: { url: '/images/ai/cloud-960.jpg', alt: 'Cloud' }, title: 'Clear', text: 'Prices first', link: 'plans' };
    const cases = [
      { ...valid(), hero: { ...valid().hero, image: { url: 'https://example.com/a.jpg', alt: 'x' } } },
      { ...valid(), hero: { ...valid().hero, image: { url: '/images/ai/other-960.jpg', alt: 'x' } } },
      { ...valid(), hero: { ...valid().hero, image: { url: '/images/ai/hero-robot-960.jpg' } } },
      { ...valid(), splits: { items: [{ ...section, link: 'https://evil.test' }] } },
      { ...valid(), splits: { items: [{ ...section, link: '/app' }] } },
      { ...valid(), splits: { items: [{ ...section, extra: 1 }] } },
      { ...valid(), splits: { items: [{ ...section, title: 'one\ntwo' }] } },
      { ...valid(), splits: { items: [section, section, section, section] } },
      { ...valid(), splits: [] },
    ];
    for (const content of cases) expect(homeContentSchema.safeParse(content).success).toBe(false);
  });

  it('accepts a scene with no images and the scene switched off', () => {
    const content = { ...valid(), scene: { enabled: false, images: [] } };
    expect(homeContentSchema.safeParse(content).success).toBe(true);
  });

  it('rejects an image from a host that is not allowed', () => {
    const content = valid();
    content.gallery.items[0] = { url: 'https://example.com/a.jpg', alt: 'x', caption: 'x' };
    expect(homeContentSchema.safeParse(content).success).toBe(false);
  });

  it('rejects unknown fields, unknown icons and control characters', () => {
    expect(homeContentSchema.safeParse({ ...valid(), extra: 1 }).success).toBe(false);
    const icon = valid();
    (icon.points.items[0] as { icon: string }).icon = 'skull';
    expect(homeContentSchema.safeParse(icon).success).toBe(false);
    const control = valid();
    control.hero.title = 'one\ntwo';
    expect(homeContentSchema.safeParse(control).success).toBe(false);
  });

  it('enforces the size limits', () => {
    const tooMany = valid();
    tooMany.scene.images = Array.from({ length: 4 }, () => ({ url: photo, alt: 'x' }));
    expect(homeContentSchema.safeParse(tooMany).success).toBe(false);
    const empty = valid();
    empty.steps.items = [];
    expect(homeContentSchema.safeParse(empty).success).toBe(false);
    const long = valid();
    long.hero.title = 'x'.repeat(121);
    expect(homeContentSchema.safeParse(long).success).toBe(false);
  });
});

describe('uploaded images (ADR-0060)', () => {
  const id = `${'0123456789abcdef'.repeat(2)}-960x640`;
  it('accepts the 960 copy of an uploaded image on this site', () => {
    expect(isAllowedImageUrl(`/api/v1/media/${id}-960.webp`)).toBe(true);
  });
  it('refuses other widths, other folders, look-alikes and anything after the name', () => {
    for (const url of [
      `/api/v1/media/${id}-480.webp`,
      `/api/v1/media/${id}-960.jpg`,
      `/api/v1/medias/${id}-960.webp`,
      `//evil.test/api/v1/media/${id}-960.webp`,
      `https://evil.test/api/v1/media/${id}-960.webp`,
      `/api/v1/media/${id}-960.webp?x=1`,
      `/api/v1/media/../${id}-960.webp`,
      `/api/v1/media/${'G'.repeat(32)}-960x640-960.webp`,
    ]) {
      expect(isAllowedImageUrl(url), url).toBe(false);
    }
  });
});
