/* ==========================================================================
   M Studio — product content
   Single source of truth for tools, plans, comparison rows, FAQ and info sheets.
   ========================================================================== */
(function () {
  'use strict';

  const barHeights = [28, 52, 78, 44, 92, 64, 38, 86, 56, 100, 48, 72, 34, 90, 60, 42, 82, 54, 96, 46, 68, 36, 88, 58, 76, 40, 94, 50, 70, 32, 84, 62, 45, 98, 55, 74];

  function wave(className, count, seedOffset) {
    let out = '';
    for (let i = 0; i < count; i += 1) {
      const h = barHeights[(i + (seedOffset || 0)) % barHeights.length];
      out += '<i style="--h:' + h + '%"></i>';
    }
    return '<span class="' + className + '" aria-hidden="true">' + out + '</span>';
  }

  function track(key, name, color, layer, clips) {
    return { key: key, name: name, color: color, layer: layer || null, clips: clips };
  }

  const tools = [
    {
      id: 'auto',
      num: '01',
      name: 'Auto Edit',
      kicker: 'Rough cut in one pass',
      pro: false,
      preview: true,
      tab: 'Auto Edit',
      short: 'A watchable first pass before your coffee cools.',
      description: 'Point M Studio at your footage. It finds the keepers, tightens the pauses, and lays b-roll, titles, and a music bed on separate tracks. You get a rough cut — not a render.',
      bullets: ['Scene detection and keeper selection', 'Cuts, b-roll, titles, and music on separate layers', 'Every edit stays trimmable and undoable'],
      meta: ['6 scenes, 4 cuts from a 14-minute take', 'Lays 4 editable layers · about 40 seconds'],
      insertedTag: 'CUT ON THE BEAT',
      undoLabel: 'Auto Edit pass',
      img: 'assets/img/frame-city.jpg',
      alt: 'New York City street framed by tall buildings',
      bgPos: 'center 55%',
      layers: [
        { key: 'title', html: '<div class="fr-layer fr-layer--left"><div class="fr-kicker">A WEEKEND EDIT</div><div class="fr-title">NEW YORK<br><em>in 48 hours</em></div></div>' },
        { key: 'broll', html: '<div class="fr-pip"><img src="assets/img/frame-street.jpg" alt=""><span>B-ROLL · 00:04</span></div>' },
        { key: 'stamp', html: '<div class="fr-stamp">EP. 01</div>' }
      ],
      tracks: [
        track('V3', 'TITLE', 'orange', 'title', [{ s: 2, w: 31, l: 'TITLE · NYC IN 48H' }]),
        track('V2', 'B-ROLL', 'acid', 'broll', [{ s: 36, w: 17, l: 'B-ROLL 01' }, { s: 64, w: 15, l: 'B-ROLL 02' }]),
        track('V1', 'FOOTAGE', 'grey', null, [{ s: 0, w: 38, l: 'A001' }, { s: 40, w: 28, l: 'A002' }, { s: 70, w: 28, l: 'A003' }]),
        track('A1', 'MUSIC', 'cream', null, [{ s: 0, w: 98, l: 'Bed · “Late Bloom”' }])
      ],
      panelNote: 'Cuts the dead weight, lays in b-roll and a title, and leaves every piece on its own track.',
      visual:
        '<div class="tv tv--auto tv--bg-city">' +
          '<div class="tv__shade"></div>' +
          '<div class="tv__kicker">A WEEKEND EDIT</div>' +
          '<div class="tv__title">NEW YORK<br><em>in 48 hours</em></div>' +
          '<div class="tv__pip"><img src="assets/img/frame-street.jpg" alt=""></div>' +
          '<div class="tv__stamp">EP. 01</div>' +
          '<div class="tv__strip">' +
            '<span style="left:2%;width:31%">TITLE</span>' +
            '<span class="is-acid" style="left:36%;width:17%">B-ROLL</span>' +
            '<span class="is-grey" style="left:0%;width:38%">A001</span>' +
            '<span class="is-grey" style="left:40%;width:28%">A002</span>' +
            '<span class="is-cream" style="left:0%;width:98%">MUSIC BED</span>' +
          '</div>' +
        '</div>'
    },
    {
      id: 'silence',
      num: '02',
      name: 'Silence Cut',
      kicker: 'Dead air, gone',
      pro: false,
      preview: true,
      tab: 'Silence Cut',
      short: 'Finds the pauses and ripples them out. You keep the takes.',
      description: 'Silence Cut listens for dead air, marks every pause, and removes it with a ripple delete. The gaps become clean cuts you can nudge, restore, or undo like any other edit.',
      bullets: ['Adjustable threshold and minimum pause length', 'Ripple cuts on footage, dialogue, and linked clips', 'Preview every cut before you commit'],
      meta: ['14.2s removed from a 62-second take', '3 pauses tightened · 0 clips flattened'],
      insertedTag: 'TIGHTENED BY 14s',
      undoLabel: 'Silence Cut',
      img: 'assets/img/frame-creator.jpg',
      alt: 'A photographer sitting on a mountain ridge above a sea of clouds',
      bgPos: 'center 46%',
      layers: [
        { key: 'title', html: '<div class="fr-layer fr-layer--tl"><div class="fr-kicker">SILENCE CUT</div><div class="fr-title fr-title--sm">Keep the<br><em>good takes.</em></div></div>' },
        { key: 'badge', html: '<div class="fr-badge"><span class="fr-badge__num">14.2s</span><span>of dead air removed<br>3 pauses tightened</span></div>' }
      ],
      tracks: [
        track('V2', 'LABEL', 'orange', 'title', [{ s: 2, w: 28, l: 'THE QUIET PART' }]),
        track('V1', 'FOOTAGE', 'grey', null, [{ s: 0, w: 18, l: 'A001' }, { s: 20, w: 15, l: 'A001' }, { s: 37, w: 17, l: 'A001' }, { s: 56, w: 18, l: 'A001' }, { s: 76, w: 22, l: 'A001' }]),
        track('A1', 'DIALOGUE', 'acid', null, [{ s: 0, w: 18, l: 'TAKE 1' }, { s: 20, w: 15, l: '' }, { s: 37, w: 17, l: 'TAKE 1' }, { s: 56, w: 18, l: '' }, { s: 76, w: 22, l: 'TAKE 1' }]),
        track('A2', 'MUSIC', 'cream', null, [{ s: 0, w: 98, l: 'Bed · “Paper Planes”' }])
      ],
      panelNote: 'Marks the pauses, ripples them out, and leaves the cut points editable.',
      visual:
        '<div class="tv tv--silence tv--bg-creator">' +
          '<div class="tv__shade"></div>' +
          '<div class="tv__kicker">SILENCE CUT</div>' +
          '<div class="tv__title tv__title--sm">Keep the<br><em>good takes.</em></div>' +
          '<div class="tv__badge"><b>14.2s</b><span>dead air removed<br>3 pauses tightened</span></div>' +
          '<div class="tv__wave">' +
            '<span class="tv__wave-seg" style="width:26%">' + wave('tv__bars', 14, 0) + '</span>' +
            '<span class="tv__wave-cut">cut</span>' +
            '<span class="tv__wave-seg" style="width:20%">' + wave('tv__bars', 10, 4) + '</span>' +
            '<span class="tv__wave-cut">cut</span>' +
            '<span class="tv__wave-seg" style="width:30%">' + wave('tv__bars', 15, 9) + '</span>' +
          '</div>' +
        '</div>'
    },
    {
      id: 'captions',
      num: '03',
      name: 'Caption Studio',
      kicker: 'Captions that look designed',
      pro: false,
      preview: true,
      tab: 'Captions',
      short: '24 type systems. Word-by-word timing. Real text layers.',
      description: 'Transcribe on-device, pick a caption system, and get animated, word-timed captions on their own layer. Rewrite a line, swap an emphasis color, or retime a word without leaving the timeline.',
      bullets: ['24 caption styles with emphasis and karaoke modes', 'On-device transcription — footage never gets uploaded', 'Edit copy, font, color, and timing after insert'],
      meta: ['24 caption systems · 6 emphasis modes', 'Word-level timing · 99 language packs'],
      insertedTag: 'WORD-BY-WORD',
      undoLabel: 'Caption layer',
      img: 'assets/img/frame-street.jpg',
      alt: 'Woman in a red sweatshirt against a teal wall',
      bgPos: 'center 32%',
      layers: [
        { key: 'title', html: '<div class="fr-layer fr-layer--tl"><div class="fr-kicker">CAPTION STYLE 07</div></div>' },
        { key: 'caption', html: '<div class="fr-caption"><span>I stopped</span> <span class="hl">editing</span> <span>the way I was taught.</span></div>' }
      ],
      tracks: [
        track('V3', 'KICKER', 'orange', 'title', [{ s: 2, w: 22, l: 'STYLE 07' }]),
        track('V2', 'CAPTIONS', 'acid', 'caption', [{ s: 4, w: 23, l: 'I STOPPED' }, { s: 28, w: 20, l: 'EDITING' }, { s: 49, w: 25, l: 'THE WAY I WAS' }, { s: 75, w: 22, l: 'TAUGHT.' }]),
        track('V1', 'FOOTAGE', 'grey', null, [{ s: 0, w: 98, l: 'A001 · TALKING HEAD' }]),
        track('A1', 'MUSIC', 'cream', null, [{ s: 0, w: 98, l: 'Bed · “Low Key”' }])
      ],
      panelNote: 'A word-timed caption layer with a highlight you can recolor or retime.',
      visual:
        '<div class="tv tv--captions tv--bg-street">' +
          '<div class="tv__shade tv__shade--soft"></div>' +
          '<div class="tv__chip">STYLE 07 · WORD-BY-WORD</div>' +
          '<div class="tv__caption">I stopped <mark>editing</mark> the way I was taught.</div>' +
          '<div class="tv__meta-row"><span>24 styles</span><span>6 emphasis modes</span><span>On-device</span></div>' +
        '</div>'
    },
    {
      id: 'hooks',
      num: '04',
      name: 'Hooks',
      kicker: 'Win the first 1.5 seconds',
      pro: false,
      preview: true,
      tab: 'Hooks',
      short: '60+ opening layouts built to stop the thumb.',
      description: 'Choose a hook layout, type your line, and drop it at 0:00. Each hook pairs oversized type with a timed beat, so the opening earns attention before the algorithm asks for it.',
      bullets: ['60+ hook layouts for talking-head and b-roll opens', 'Built-in 3-second timing presets', 'Swap wording, scale, and accent color inline'],
      meta: ['60+ layouts · 12 beat-synced entrances', 'Readable at 320px · safe-zone checked'],
      insertedTag: 'WAIT FOR 0:07',
      undoLabel: 'Hook layer',
      img: 'assets/img/frame-city.jpg',
      alt: 'New York City street at dusk',
      bgPos: 'center 60%',
      layers: [
        { key: 'title', html: '<div class="fr-layer fr-layer--left"><div class="fr-kicker">HOOK 03 · 0:00–0:03</div><div class="fr-hook">NOBODY<br>TOLD ME<br><em>THIS.</em></div></div>' },
        { key: 'stamp', html: '<div class="fr-stamp fr-stamp--hook">wait for 0:07</div>' }
      ],
      tracks: [
        track('V2', 'HOOK', 'orange', 'title', [{ s: 0, w: 24, l: 'NOBODY TOLD ME THIS' }]),
        track('V1', 'FOOTAGE', 'grey', null, [{ s: 0, w: 38, l: 'A001' }, { s: 40, w: 28, l: 'A002' }, { s: 70, w: 28, l: 'A003' }]),
        track('A1', 'MUSIC', 'cream', null, [{ s: 0, w: 98, l: 'Intro hit · 124 BPM' }])
      ],
      panelNote: 'An oversized opening title with a beat-synced entrance and a built-in retention beat.',
      visual:
        '<div class="tv tv--hooks tv--bg-city">' +
          '<div class="tv__shade tv__shade--left"></div>' +
          '<div class="tv__kicker">HOOK 03 · 0:00–0:03</div>' +
          '<div class="tv__hook">NOBODY<br>TOLD ME<br><em>THIS.</em></div>' +
          '<div class="tv__stamp tv__stamp--low">wait for 0:07</div>' +
        '</div>'
    },
    {
      id: 'attention',
      num: '05',
      name: 'High-Attention Scenes',
      kicker: 'Re-engage before they scroll',
      pro: true,
      preview: false,
      tab: '',
      short: 'Pattern interrupts placed where retention usually drops.',
      description: 'M Studio reads your sequence rhythm and suggests where attention slips, then adds editable pattern interrupts: a punch-in, a b-roll flash, a text beat, or a quick reframe on its own layer.',
      bullets: ['Retention markers at likely drop-off points', 'Punch-ins, b-roll flashes, and text beats', 'Every interrupt is a normal keyframe or cut'],
      meta: ['30+ scene recipes · 8 interrupt types', 'Suggestions only — nothing applied without you'],
      insertedTag: 'PATTERN INTERRUPT',
      undoLabel: 'Attention scene',
      img: 'assets/img/frame-street.jpg',
      alt: '',
      bgPos: 'center',
      layers: [],
      tracks: [],
      panelNote: '',
      visual:
        '<div class="tv tv--attention tv--bg-street">' +
          '<div class="tv__shade tv__shade--soft"></div>' +
          '<div class="tv__chip">HIGH-ATTENTION SCENE</div>' +
          '<div class="tv__focus"><i></i><i></i><i></i><i></i><span>+8% PUNCH-IN</span></div>' +
          '<div class="tv__marker"><span class="tv__marker-dot"></span><b>00:07</b> pattern interrupt · b-roll flash</div>' +
          '<div class="tv__marker tv__marker--b"><span class="tv__marker-dot"></span><b>00:11</b> text beat · 6 frames</div>' +
        '</div>'
    },
    {
      id: 'carousels',
      num: '06',
      name: 'Carousels',
      kicker: 'One edit, every aspect ratio',
      pro: true,
      preview: false,
      tab: '',
      short: 'Reframe once. Post it vertical, square, and wide.',
      description: 'Turn one timeline into a 9:16, 1:1, and 16:9 set without rebuilding edits by hand. Safe zones for captions and platform UI come along for the ride, and each version stays editable.',
      bullets: ['9:16, 4:5, 1:1, and 16:9 targets', 'Safe-zone guides for Reels, TikTok, Shorts, and feeds', 'Subject-aware reframing you can override per clip'],
      meta: ['4 aspect targets · 6 platform safe zones', 'Exports as sequences or separate projects'],
      insertedTag: '9:16 · 1:1 · 16:9',
      undoLabel: 'Carousel reframe',
      img: 'assets/img/frame-street.jpg',
      alt: '',
      bgPos: 'center',
      layers: [],
      tracks: [],
      panelNote: '',
      visual:
        '<div class="tv tv--carousels">' +
          '<div class="tv__aspect tv__aspect--916"><img src="assets/img/frame-street.jpg" alt=""><span>9:16 · REELS</span><i></i></div>' +
          '<div class="tv__aspect tv__aspect--11"><img src="assets/img/frame-creator.jpg" alt=""><span>1:1 · FEED</span><i></i></div>' +
          '<div class="tv__aspect tv__aspect--169"><img src="assets/img/frame-city.jpg" alt=""><span>16:9 · YOUTUBE</span><i></i></div>' +
        '</div>'
    },
    {
      id: 'faceless',
      num: '07',
      name: 'Faceless Scenes',
      kicker: 'A visual language for voiceover',
      pro: true,
      preview: false,
      tab: '',
      short: 'Kinetic type, texture, and rhythm — no camera required.',
      description: 'Build a full faceless video from a voiceover or a script. Scene recipes combine kinetic typography, archival textures, shape wipes, and beat-synced cuts, all inserted as editable layers.',
      bullets: ['30+ scene recipes for voiceover-led videos', 'Kinetic type with per-word timing', 'Beat-synced cuts from any audio track'],
      meta: ['30+ recipes · 12 textures · 8 transitions', 'No stock subscription required'],
      insertedTag: 'FACELESS · SCENE 04',
      undoLabel: 'Faceless scene',
      img: '',
      alt: '',
      bgPos: 'center',
      layers: [],
      tracks: [],
      panelNote: '',
      visual:
        '<div class="tv tv--faceless">' +
          '<div class="tv__grid" aria-hidden="true"></div>' +
          '<div class="tv__chip tv__chip--ink">FACELESS SCENE · 04</div>' +
          '<div class="tv__kinetic">THE PART<br>THEY NEVER<br><em>SHOW YOU.</em></div>' +
          '<div class="tv__beat"><span>00:07</span><span class="tv__beat-bars">' + wave('tv__bars', 18, 3) + '</span><span>124 BPM</span></div>' +
        '</div>'
    },
    {
      id: 'motion',
      num: '08',
      name: 'Motion Library',
      kicker: '420+ presets that stay editable',
      pro: true,
      preview: false,
      tab: '',
      short: 'Titles, lower thirds, callouts, and mockups you can still tweak.',
      description: 'A searchable library of motion presets that insert as native layers. Change the copy, font, colors, scale, and timing after insert. No pre-rendered ProRes files, no re-opening After Effects.',
      bullets: ['420+ titles, lower thirds, callouts, and device mockups', 'Live text and color controls in the M Studio panel', 'Favorites and recent presets sync across your devices'],
      meta: ['420+ presets · 18 categories', 'All presets keep live text and color controls'],
      insertedTag: 'PRESET · 042',
      undoLabel: 'Motion preset',
      img: '',
      alt: '',
      bgPos: 'center',
      layers: [],
      tracks: [],
      panelNote: '',
      visual:
        '<div class="tv tv--motion">' +
          '<div class="tv__motion-top"><span class="tv__chip tv__chip--ink">MOTION LIBRARY</span><span class="tv__count">420+ PRESETS</span></div>' +
          '<div class="tv__titlecard"><span>TITLE · 042</span><b>Make the<br>first frame <em>count.</em></b></div>' +
          '<div class="tv__lowerthird"><i></i><div><b>Maya Chen</b><span>Senior Editor · Field Notes</span></div></div>' +
          '<div class="tv__motion-tags"><span>TITLES</span><span>LOWER THIRDS</span><span>CALLOUTS</span><span>MOCKUPS</span></div>' +
        '</div>'
    },
    {
      id: 'transitions',
      num: '09',
      name: 'Transitions',
      kicker: 'Cuts with a point of view',
      pro: false,
      preview: false,
      tab: '',
      short: '180+ transitions, cut to the beat — not to the default.',
      description: 'Whip pans, flash frames, film burns, match cuts, and clean digital wipes. Drop one on a cut or let M Studio place them on beat markers, then tune duration and direction in the panel.',
      bullets: ['180+ transitions across 9 families', 'Beat-synced placement on audio markers', 'Duration and direction editable after insert'],
      meta: ['180+ transitions · 9 families', 'Beat-synced placement · 6–24 frame lengths'],
      insertedTag: 'WHIP PAN · 12F',
      undoLabel: 'Transition',
      img: '',
      alt: '',
      bgPos: 'center',
      layers: [],
      tracks: [],
      panelNote: '',
      visual:
        '<div class="tv tv--transitions">' +
          '<div class="tv__half tv__half--a"><img src="assets/img/frame-city.jpg" alt=""><span>BEFORE · A001</span></div>' +
          '<div class="tv__half tv__half--b"><img src="assets/img/frame-street.jpg" alt=""><span>AFTER · A002</span></div>' +
          '<div class="tv__slash" aria-hidden="true"></div>' +
          '<div class="tv__trans-label"><b>WHIP PAN</b><span>12 frames · left → right</span></div>' +
        '</div>'
    },
    {
      id: 'sfx',
      num: '10',
      name: 'SFX',
      kicker: 'Sound that lands on the frame',
      pro: false,
      preview: true,
      tab: 'SFX',
      short: '240+ whooshes, risers, clicks, and impacts. Auto-ducked.',
      description: 'Search by feel — “tense riser,” “soft click,” “big impact” — and drop sound effects onto their own audio layers. M Studio ducks your music underneath and snaps hits to your cuts.',
      bullets: ['240+ mastered SFX with descriptive tags', 'Automatic music ducking on a separate envelope', 'Snap to cuts, markers, or beat grid'],
      meta: ['240+ SFX · 14 categories · 48 kHz WAV', 'Auto-duck music bed · snap to cut points'],
      insertedTag: 'SOUND ON',
      undoLabel: 'SFX layer',
      img: 'assets/img/frame-creator.jpg',
      alt: 'Photographer on a mountain ridge above the clouds',
      bgPos: 'center 46%',
      layers: [
        { key: 'title', html: '<div class="fr-layer fr-layer--tl"><div class="fr-kicker">SOUND DESIGN</div><div class="fr-title fr-title--sm">Three hits.<br><em>One rhythm.</em></div></div>' },
        { key: 'sfx', html: '<div class="fr-sfx"><span class="fr-sfx__tag fr-sfx__tag--1">whoosh</span><span class="fr-sfx__tag fr-sfx__tag--2">impact</span><span class="fr-sfx__tag fr-sfx__tag--3">riser</span><div class="fr-wave">' + wave('fr-wave__bars', 34, 5) + '</div></div>' }
      ],
      tracks: [
        track('V2', 'LABEL', 'orange', 'title', [{ s: 2, w: 28, l: 'SOUND DESIGN' }]),
        track('V1', 'FOOTAGE', 'grey', null, [{ s: 0, w: 50, l: 'A001' }, { s: 52, w: 46, l: 'A002' }]),
        track('A1', 'MUSIC', 'cream', null, [{ s: 0, w: 98, l: 'Bed · “Open Road”' }]),
        track('A2', 'SFX', 'acid', 'sfx', [{ s: 8, w: 12, l: 'WHOOSH' }, { s: 36, w: 14, l: 'IMPACT' }, { s: 66, w: 22, l: 'RISER' }])
      ],
      panelNote: 'Three effects on an audio layer, snapped to cuts, with the music bed ducked underneath.',
      visual:
        '<div class="tv tv--sfx tv--bg-creator">' +
          '<div class="tv__shade"></div>' +
          '<div class="tv__kicker">SOUND DESIGN</div>' +
          '<div class="tv__title tv__title--sm">Three hits.<br><em>One rhythm.</em></div>' +
          '<div class="tv__sfx-tags"><span style="left:16%;top:32%">whoosh</span><span style="left:52%;top:56%">impact</span><span style="left:76%;top:24%">riser</span></div>' +
          '<div class="tv__sfx-wave">' + wave('tv__bars', 46, 7) + '</div>' +
        '</div>'
    }
  ];

  const plans = [
    {
      id: 'trial',
      name: 'Free Trial',
      kicker: 'Try the whole panel',
      price: 0,
      priceLabel: '$0',
      cadence: 'for 7 days',
      note: 'No card. No auto-charge. Ends by itself.',
      cta: 'Start 7-day trial',
      theme: 'outline',
      features: ['All 10 tools for 7 days', '2 connected devices', 'Unlimited inserts', 'Watermark-free exports', 'No card required']
    },
    {
      id: 'monthly',
      name: 'Monthly',
      kicker: 'Keep it flexible',
      price: 19,
      priceLabel: '$19',
      cadence: 'per month',
      note: 'Billed monthly. Cancel anytime.',
      cta: 'Choose Monthly',
      theme: 'outline',
      features: ['All 10 tools + Pro libraries', '2 connected devices', 'Unlimited inserts & exports', 'Standard support', 'All updates while active']
    },
    {
      id: 'annual',
      name: 'Annual',
      kicker: 'For working editors',
      price: 129,
      priceLabel: '$129',
      cadence: 'per year',
      equivalent: '$10.75 / month · save 43%',
      note: 'Billed once a year. Cancel anytime.',
      cta: 'Choose Annual',
      theme: 'signal',
      featured: true,
      badge: 'Best value',
      features: ['All 10 tools + Pro libraries', '2 connected devices', 'Unlimited inserts & exports', 'Priority support', 'All updates while active']
    },
    {
      id: 'lifetime',
      name: 'Lifetime',
      kicker: 'Pay once, edit forever',
      price: 299,
      priceLabel: '$299',
      cadence: 'one time',
      note: 'One payment. No renewal, ever.',
      cta: 'Get Lifetime',
      theme: 'cream',
      features: ['All 10 tools + Pro libraries', '2 connected devices', 'Unlimited inserts & exports', 'Priority support', 'Every future update included']
    }
  ];

  const compareRows = [
    {
      group: 'Tools & editing',
      rows: [
        { label: 'All 10 tools unlocked', values: [true, true, true, true] },
        { label: 'Caption Studio & 24 caption styles', values: [true, true, true, true] },
        { label: 'Auto Edit, Silence Cut, Hooks, Transitions, SFX', values: [true, true, true, true] },
        { label: 'Pro libraries (High-Attention, Carousels, Faceless, Motion)', values: [true, true, true, true] },
        { label: 'Watermark-free exports', values: [true, true, true, true] },
        { label: 'Daily inserts', values: ['Unlimited', 'Unlimited', 'Unlimited', 'Unlimited'] }
      ]
    },
    {
      group: 'Devices & licenses',
      rows: [
        { label: 'Connected NLE devices', values: ['2', '2', '2', '2'] },
        { label: 'Premiere Pro + After Effects on one machine', values: ['One device', 'One device', 'One device', 'One device'] },
        { label: 'Device code linking & remote revoke', values: [true, true, true, true] }
      ]
    },
    {
      group: 'Billing & support',
      rows: [
        { label: 'Price', values: ['$0 for 7 days', '$19 / month', '$129 / year', '$299 once'] },
        { label: 'Renewal', values: ['None — ends by itself', 'Monthly until canceled', 'Yearly until canceled', 'No renewal'] },
        { label: 'Updates', values: ['Included', 'While active', 'While active', 'Every future update'] },
        { label: 'Support', values: ['Standard', 'Standard', 'Priority', 'Priority'] },
        { label: 'Cancel anytime from the dashboard', values: ['—', true, true, '—'] }
      ]
    }
  ];

  const faqs = [
    {
      q: 'Which versions of Premiere Pro and After Effects does M Studio support?',
      a: 'M Studio requires Premiere Pro 2023 (v23.0) or newer, or After Effects 2023 (v23.0) or newer. It runs on Windows 10/11 (64-bit) and macOS 12 Monterey or later, on both Apple silicon and Intel Macs. You need about 1.2 GB of free disk space and 8 GB of RAM; 16 GB is recommended for 4K timelines and on-device captions.'
    },
    {
      q: 'How do I install the extension?',
      a: 'Download the installer for your platform from this site, quit Premiere Pro and After Effects, then run the installer. Reopen your host and go to Window → Extensions → M Studio. The first launch asks you to sign in or enter a device code from your dashboard. The installer registers the panel for both hosts in one pass.'
    },
    {
      q: 'How do updates work?',
      a: 'Open M Studio and click “Check for updates,” or turn on automatic updates in the panel. Active plans include every update released while the plan is active; Lifetime includes every future update. Updates install alongside your existing presets and never touch your project files.'
    },
    {
      q: 'How many devices can I use?',
      a: 'The Free plan allows 1 connected device. Pro plans — including the 7-day trial — allow 2. Premiere Pro and After Effects on the same machine share one device seat. You can revoke a device at any time from the dashboard; it signs out within seconds when that machine is online, and the seat becomes available immediately.'
    },
    {
      q: 'Does M Studio work offline?',
      a: 'Yes, after activation. Your license is cached locally, so editing, captions, and inserts work without a connection. M Studio re-checks your license online roughly every 14 days, and plan changes or device revocations reach the panel on the next check. Activation, updates, and billing changes need a connection.'
    },
    {
      q: 'Will M Studio overwrite, flatten, or “bake” my timeline?',
      a: 'No. Inserts land on new layers above your footage: titles and captions on video tracks, music and effects on audio tracks. Your source clips stay untouched. Select any layer to change the text, color, scale, timing, or easing, or press Ctrl/Cmd+Z to undo the insert.'
    },
    {
      q: 'How does billing and renewal work?',
      a: 'Monthly is $19 billed every month. Annual is $129 billed once a year (about $10.75 per month). Lifetime is a single $299 payment with no renewal. Monthly and Annual renew automatically until you cancel from the dashboard; canceling stops the next charge and your plan stays active until the end of the period you already paid for. The trial requires no card and never converts into a paid plan on its own.'
    },
    {
      q: 'Which payment methods can I use?',
      a: 'You can pay by credit or debit card (Visa, Mastercard, American Express, Discover), digital wallets (Apple Pay, Google Pay, PayPal), and selected local methods including UPI, iDEAL, Alipay, WeChat Pay, and Pix. Card and wallet payments are processed in USD; local methods show the converted amount on the provider’s page before you confirm.'
    },
    {
      q: 'What happens if I revoke a device, or need a refund?',
      a: 'Revoking a device frees its seat immediately and signs M Studio out on that machine the next time it checks in. Layers you already inserted stay on the timeline, but the panel locks until you link a device again. First purchases are covered by a 14-day money-back guarantee — reply to your receipt and we’ll sort it out.'
    }
  ];

  const info = {
    'release-notes': {
      eyebrow: 'RELEASE NOTES',
      title: 'What changed in M Studio',
      html:
        '<div class="info-entry"><div class="info-entry__head"><strong>v1.8.0</strong><span class="chip chip--acid">Latest</span><span class="mono">Dec 2026</span></div><ul><li>New <b>Carousels</b> tool: reframe one timeline into 9:16, 1:1, and 16:9 with platform safe zones.</li><li>New <b>Faceless Scenes</b> recipes with per-word kinetic type and beat-synced cuts.</li><li>Caption Studio: 6 new caption systems, faster on-device transcription, and a new emphasis curve editor.</li><li>Device linking now finishes in under 5 seconds, with clearer pending and expired states.</li></ul></div>' +
        '<div class="info-entry"><div class="info-entry__head"><strong>v1.7.2</strong><span class="mono">Oct 2026</span></div><ul><li>Silence Cut now respects linked audio clips and offers a pause-length slider from 0.2s to 1.5s.</li><li>Motion Library adds 40 device mockups and a “recently used” row.</li><li>Fixed an undo edge case when inserting SFX over a locked audio track.</li></ul></div>' +
        '<div class="info-entry"><div class="info-entry__head"><strong>v1.7.0</strong><span class="mono">Aug 2026</span></div><ul><li>New <b>High-Attention Scenes</b> with retention markers and editable pattern interrupts.</li><li>Added 60 new transitions and 30 mastered SFX.</li><li>New account dashboard with device management and activation status.</li></ul></div>'
    },
    'system-requirements': {
      eyebrow: 'SYSTEM REQUIREMENTS',
      title: 'What you need to run M Studio',
      html:
        '<div class="info-specs">' +
          '<div><span class="mono">HOSTS</span><b>Premiere Pro 2023 (v23.0)+</b><span>After Effects 2023 (v23.0)+</span></div>' +
          '<div><span class="mono">WINDOWS</span><b>Windows 10 or 11 (64-bit)</b><span>Intel or AMD x64 · 8 GB RAM min, 16 GB recommended</span></div>' +
          '<div><span class="mono">MACOS</span><b>macOS 12 Monterey or later</b><span>Apple silicon or Intel · 8 GB RAM min, 16 GB recommended</span></div>' +
          '<div><span class="mono">STORAGE</span><b>1.2 GB free disk space</b><span>SSD strongly recommended for caption models</span></div>' +
          '<div><span class="mono">DISPLAY</span><b>1440 × 900 or higher</b><span>1920 × 1080 recommended for the panel and timeline</span></div>' +
          '<div><span class="mono">NETWORK</span><b>Required for install & activation</b><span>Offline editing supported; license re-checks every 14 days</span></div>' +
        '</div>' +
        '<p class="info-note">GPU acceleration is not required. Caption transcription runs on-device using a local speech model; no footage leaves your machine.</p>'
    },
    status: {
      eyebrow: 'SYSTEM STATUS',
      title: 'All systems operational',
      html:
        '<div class="status-list">' +
          '<div><span class="status-dot"></span><b>Website & dashboard</b><span class="mono">OPERATIONAL</span></div>' +
          '<div><span class="status-dot"></span><b>Authentication (Supabase)</b><span class="mono">OPERATIONAL</span></div>' +
          '<div><span class="status-dot"></span><b>Licensing & device linking (Cloudflare Workers)</b><span class="mono">OPERATIONAL</span></div>' +
          '<div><span class="status-dot"></span><b>Installer downloads (Cloudflare R2)</b><span class="mono">OPERATIONAL</span></div>' +
          '<div><span class="status-dot"></span><b>Payments & webhooks</b><span class="mono">OPERATIONAL</span></div>' +
        '</div>' +
        '<p class="info-note">Last checked just now. This preview uses the built-in demo adapters; the statuses above describe the reference deployment topology.</p>'
    },
    support: {
      eyebrow: 'SUPPORT',
      title: 'Talk to a human who edits',
      html:
        '<p>Email <a class="text-link" href="mailto:support@mstudio.app">support@mstudio.app</a> with your order email and a short description of what happened. Attach a screenshot of the M Studio panel if you can.</p>' +
        '<div class="info-specs info-specs--two">' +
          '<div><span class="mono">FREE & TRIAL</span><b>Within 2 business days</b><span>Installation, activation, and device help</span></div>' +
          '<div><span class="mono">PRO & LIFETIME</span><b>Priority · within 1 business day</b><span>Timeline, preset, and billing issues</span></div>' +
        '</div>' +
        '<p class="info-note">Before writing, check the FAQ below — activation and device questions are answered there in full.</p>'
    },
    privacy: {
      eyebrow: 'PRIVACY',
      title: 'Privacy, without the fog',
      html:
        '<p>M Studio is a working-name demo product. This page describes how the reference deployment handles data, and it is written to be read.</p>' +
        '<ul class="info-list"><li><b>Account data.</b> Your email, display name, and sign-in provider are stored by Supabase Auth. Passwords are hashed by Supabase and never reach our servers.</li><li><b>Plan and device data.</b> Subscription status, device names, authorization codes, and billing records are stored in our Cloudflare Worker database so the panel can check your license.</li><li><b>Your media.</b> Footage, captions, and project files stay on your machine. Caption transcription runs on-device; M Studio does not upload your clips.</li><li><b>Payments.</b> Card and wallet details are handled by the payment provider. M Studio stores only the last four digits, card brand, amount, and status for your receipts.</li><li><b>Deleting your data.</b> Email support from your account address and we delete your account, devices, and billing metadata within 30 days.</li></ul>'
    },
    terms: {
      eyebrow: 'TERMS OF SERVICE',
      title: 'The deal, in plain words',
      html:
        '<ul class="info-list"><li><b>License.</b> An active plan gives one person the right to use M Studio on the number of devices allowed by that plan. Premiere Pro and After Effects on the same machine share one seat.</li><li><b>Trials.</b> The 7-day trial includes all tools on up to 2 devices. It needs no payment method and ends automatically.</li><li><b>Subscriptions.</b> Monthly and Annual plans renew automatically until canceled. Cancel from the dashboard at any time; access continues to the end of the paid period. Lifetime is a one-time payment with no renewal.</li><li><b>Refunds.</b> First purchases can be refunded within 14 days by replying to the receipt.</li><li><b>Fair use.</b> Don’t share your account, resell codes, or reverse-engineer the licensing service. Revoking devices is self-serve in the dashboard.</li><li><b>Demo notice.</b> This site is a product preview. Checkout and downloads are simulated unless real Supabase and Cloudflare credentials are configured.</li></ul>'
    },
    devices: {
      eyebrow: 'DEVICE LINKING',
      title: 'How device codes work',
      html:
        '<ol class="info-list info-list--numbered"><li>In the dashboard, click <b>Link new NLE device</b>. A one-time code in the format <code>XXXX-XXXX</code> is created and expires after 10 minutes.</li><li>In Premiere Pro or After Effects, open <b>Window → Extensions → M Studio → Account → Link device</b> and enter the code.</li><li>The extension approves the code against the Cloudflare Worker. The dashboard detects approval, adds the device, and fills the seat.</li><li>Each code is single-use and generated from a non-ambiguous alphabet (no 0, O, 1, I, or L). Free allows 1 device; Pro allows 2.</li></ol>' +
        '<p class="info-note">In this preview, the “Simulate approval in Premiere Pro” button plays the extension’s part so you can test the full flow without opening Adobe’s apps.</p>'
    }
  };

  window.MSTUDIO_DATA = {
    tools: tools,
    plans: plans,
    compareRows: compareRows,
    faqs: faqs,
    info: info,
    libraryCounts: [
      { label: 'Motion presets', value: '420+' },
      { label: 'Transitions', value: '180+' },
      { label: 'Sound effects', value: '240+' },
      { label: 'Caption styles', value: '24' }
    ]
  };
})();
