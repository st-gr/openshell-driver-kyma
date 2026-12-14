// SPDX-License-Identifier: Apache-2.0
// Addresses of the videos in screencast/videos/catalog.json. A video has no address until it is on YouTube (youtubeId).
export const embedUrl = (id, t = 0) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&start=${Math.floor(t)}`;

// Where docs/teaser.md sends its visitors: the teaser, or the videos until it is published.
export function teaserTarget(catalog) {
  const id = catalog.find((v) => v.id === 'teaser')?.youtubeId;
  return id ? `https://youtu.be/${id}` : '/openshell-driver-kyma/videos';
}
