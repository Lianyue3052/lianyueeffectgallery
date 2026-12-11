/**
 * Editable gallery catalog.
 * Each item:
 * {
 *   id: string,
 *   section: string,
 *   title: string,
 *   effects: string[],
 *   description: string,
 *   media:
 *     | { kind: "upload", type: "image" | "gif" | "video", key: string, poster: string }
 *     | { kind: "embed", platform: "youtube" | "tiktok" | "instagram", url: string, embedUrl: string, poster: string }
 * }
 */

export const SECTIONS = ['Motion Graphics', 'Flow'];

export const EFFECTS_DATA = [
  // ── Motion Graphics (12) ────────────────────────────────────────────────────
  {
    id: 'mg-1',
    section: 'Motion Graphics',
    title: 'Kinetic Type Grid',
    effects: ['S_Shake', 'Posterize Time', 'Motion Tile', 'Optics Compensation'],
    description:
      'High-impact typographic lockups driven by damped Sapphire camera shake on beat markers and stepped 12fps posterize cadence.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/mg-1.mp4',
      poster: '/media/mg-1.jpg',
    },
  },
  {
    id: 'mg-2',
    section: 'Motion Graphics',
    title: '3D Null Camera Pan',
    effects: ['3D Camera', 'Null Object', 'Depth of Field', 'RSMB'],
    description:
      'Multi-plane editorial cards parented to a master 3D null rig with shallow aperture falloff and subtle velocity motion blur.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/mg-2.mp4',
      poster: '/media/mg-2.jpg',
    },
  },
  {
    id: 'mg-3',
    section: 'Motion Graphics',
    title: 'HUD Telemetry Sweep',
    effects: ['Trim Paths', 'S_Glow', 'Repeater', 'Turbulent Displace'],
    description:
      'Precision vector reticles and concentric tracking arcs animated with staggered Trim Paths offsets and tight optical bloom.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/mg-3.mp4',
      poster: '/media/mg-3.jpg',
    },
  },
  {
    id: 'mg-4',
    section: 'Motion Graphics',
    title: 'Chromatic Glitch Cut',
    effects: ['RGB Split', 'Displacement Map', 'S_Shake', 'Noise'],
    description:
      'Aggressive red and cyan channel separation triggered over 3-frame intervals with horizontal scanline displacement.',
    media: {
      kind: 'upload',
      type: 'gif',
      key: '/media/mg-4.gif',
      poster: '/media/mg-4.jpg',
    },
  },
  {
    id: 'mg-5',
    section: 'Motion Graphics',
    title: 'Liquid Mask Wipe',
    effects: ['Turbulent Displace', 'Roughen Edges', 'Set Matte', 'RSMB'],
    description:
      'Organic ink-like matte boundary sculpted using high-complexity turbulent displacement to transition cleanly between high-contrast plates.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/mg-5.mp4',
      poster: '/media/mg-5.jpg',
    },
  },
  {
    id: 'mg-6',
    section: 'Motion Graphics',
    title: 'Isometric Card Stack',
    effects: ['Spring Physics', '3D Camera', 'Drop Shadow', 'Ease & Wizz'],
    description:
      'Cascading UI planes driven by custom overshoot spring expressions so each layer settles with tactile weight.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/mg-6.mp4',
      poster: '/media/mg-6.jpg',
    },
  },
  {
    id: 'mg-7',
    section: 'Motion Graphics',
    title: 'Audio Reactive Bars',
    effects: ['Sound Keys', 'Trim Paths', 'Echo', 'S_Glow'],
    description:
      'Frequency-isolated vertical meter geometry mapped directly from low-mid drum transients with trailing decay curves.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/mg-7.mp4',
      poster: '/media/mg-7.jpg',
    },
  },
  {
    id: 'mg-8',
    section: 'Motion Graphics',
    title: 'Typography Match Cut',
    effects: ['Scale Bounce', 'S_Shake', 'Directional Blur', 'Posterize Time'],
    description:
      'Center-locked headline cuts alternating background polarity every four frames with subtle elastic overshoot.',
    media: {
      kind: 'upload',
      type: 'image',
      key: '/media/mg-8.jpg',
      poster: '/media/mg-8.jpg',
    },
  },
  {
    id: 'es-2',
    section: 'Motion Graphics',
    title: 'CRT Phosphor Scan',
    effects: ['Scanlines', 'RGB Split', 'Optics Compensation', 'Noise'],
    description:
      'Subtle tube curvature, alternating horizontal phosphor rows, and a rolling 60Hz refresh bar over dark footage.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/es-2.mp4',
      poster: '/media/es-2.jpg',
    },
  },
  {
    id: 'es-4',
    section: 'Motion Graphics',
    title: 'Datamosh Frame Bleed',
    effects: ['I-Frame Strip', 'Displacement Map', 'Time Remapping', 'Pixel Motion Blur'],
    description:
      'P-frame motion vectors from the incoming clip dragging the outgoing shot’s macroblocks across the screen.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/es-4.mp4',
      poster: '/media/es-4.jpg',
    },
  },
  {
    id: 'es-6',
    section: 'Motion Graphics',
    title: 'Editorial Split Screen',
    effects: ['Dynamic Grid', 'Set Matte', 'Transform', 'RSMB'],
    description:
      'Architectural multi-panel framing with animated gutter proportions and crisp matte boundaries.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/es-6.mp4',
      poster: '/media/es-6.jpg',
    },
  },
  {
    id: 'es-8',
    section: 'Motion Graphics',
    title: 'VFX Breakdown Reel',
    effects: ['S_Shake', 'Twixtor', 'Halation', 'RSMB'],
    description:
      'Vertical edit study hosted via TikTok embed, combining velocity ramping with 16mm halation grading.',
    media: {
      kind: 'embed',
      platform: 'tiktok',
      url: 'https://www.tiktok.com/@tiktok/video/7106594312292453675',
      embedUrl: 'https://www.tiktok.com/player/v1/7106594312292453675?loop=1&controls=1',
      poster: '/media/es-8.jpg',
    },
  },

  // ── Flow (12) ───────────────────────────────────────────────────────────────
  {
    id: 'fl-1',
    section: 'Flow',
    title: 'Velocity Speed Ramp',
    effects: ['Twixtor', 'Time Remapping', 'RSMB', 'S_Shake'],
    description:
      'Steep bezier speed curve ramping from 400% entry momentum down to 18% optical-flow slow motion right on the downbeat.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/fl-1.mp4',
      poster: '/media/fl-1.jpg',
    },
  },
  {
    id: 'fl-2',
    section: 'Flow',
    title: 'Whip Pan Transition',
    effects: ['Directional Blur', 'Motion Tile', 'Optics Compensation', 'Transform'],
    description:
      'Fast lateral camera whip bridged with mirrored Motion Tile edges and 180-degree directional streak blur.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/fl-2.mp4',
      poster: '/media/fl-2.jpg',
    },
  },
  {
    id: 'fl-3',
    section: 'Flow',
    title: 'Optical Flow Morph',
    effects: ['Optical Flow', 'Pixel Motion Blur', 'Liquify', 'Cross Dissolve'],
    description:
      'Seamless frame-interpolated morph between two matching silhouettes using optical vector warping over a 6-frame overlap.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/fl-3.mp4',
      poster: '/media/fl-3.jpg',
    },
  },
  {
    id: 'fl-4',
    section: 'Flow',
    title: 'Zoom Through Portal',
    effects: ['Optics Compensation', 'CC Radial Blur', 'RSMB', 'Null Object'],
    description:
      'Continuous Z-axis push through nested frame boundaries accentuated with reverse lens distortion at peak velocity.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/fl-4.mp4',
      poster: '/media/fl-4.jpg',
    },
  },
  {
    id: 'fl-5',
    section: 'Flow',
    title: 'Beat Sync J-Cut',
    effects: ['Time Remapping', 'Echo', 'S_Flicker', 'Twixtor'],
    description:
      'Rhythmic micro-stutter cut synced to percussive transients with subtle luminance flicker on every frame snap.',
    media: {
      kind: 'upload',
      type: 'gif',
      key: '/media/fl-5.gif',
      poster: '/media/fl-5.jpg',
    },
  },
  {
    id: 'fl-6',
    section: 'Flow',
    title: 'Orbital Spin Match',
    effects: ['Motion Tile', 'Transform', 'Directional Blur', 'Ease & Wizz'],
    description:
      'Continuous 180-degree rotational match cut hiding the edit seam beneath rotational shutter blur and mirrored framing.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/fl-6.mp4',
      poster: '/media/fl-6.jpg',
    },
  },
  {
    id: 'fl-7',
    section: 'Flow',
    title: 'Parallax Depth Slide',
    effects: ['3D Layering', '3D Camera', 'Depth of Field', 'RSMB'],
    description:
      'Rotoscoped foreground pillars gliding faster than the distant horizon plate to amplify spatial depth during lateral pans.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/fl-7.mp4',
      poster: '/media/fl-7.jpg',
    },
  },
  {
    id: 'fl-8',
    section: 'Flow',
    title: 'RSMB Drift Glide',
    effects: ['RSMB', 'Twixtor', 'S_Glow', 'Transform'],
    description:
      'Silky synthesized shutter trails generated by ReelSmart Motion Blur over smooth S-curve positional keyframes.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/fl-8.mp4',
      poster: '/media/fl-8.jpg',
    },
  },
  {
    id: 'es-1',
    section: 'Flow',
    title: '16mm Halation Grade',
    effects: ['Halation', 'Film Grain', 'Lumetri Color', 'S_Glow'],
    description:
      'Warm red-orange photochemical edge bloom around specular highlights paired with lifted toe blacks and organic 16mm grain.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/es-1.mp4',
      poster: '/media/es-1.jpg',
    },
  },
  {
    id: 'es-3',
    section: 'Flow',
    title: 'Analog Tape Dropout',
    effects: ['VHS Tracking', 'Turbulent Displace', 'Posterize Time', 'Noise'],
    description:
      'Head-switching noise bands along the lower frame edge, soft chroma smear, and gentle horizontal tape jitter.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/es-3.mp4',
      poster: '/media/es-3.jpg',
    },
  },
  {
    id: 'es-5',
    section: 'Flow',
    title: 'Tungsten Film Burn',
    effects: ['Light Leak', 'Halation', 'Film Grain', 'S_Flicker'],
    description:
      'Screen-blended amber and crimson reel-end light leaks sweeping gently across low-key monochrome plates.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/es-5.mp4',
      poster: '/media/es-5.jpg',
    },
  },
  {
    id: 'es-7',
    section: 'Flow',
    title: 'Monochrome Grain Study',
    effects: ['35mm Grain', 'Halation', 'Posterize Time', 'Vignette'],
    description:
      'High-contrast silver-halide tone curve with fine animated emulsion grain and gentle edge falloff.',
    media: {
      kind: 'upload',
      type: 'video',
      key: '/media/es-7.mp4',
      poster: '/media/es-7.jpg',
    },
  },
];

export default EFFECTS_DATA;
