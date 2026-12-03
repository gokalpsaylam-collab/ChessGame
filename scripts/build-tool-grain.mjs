import { createRequire } from 'node:module';
const { chromium } = createRequire('/home/user/chessgame/package.json')('playwright');
// Dock tool grain: a seamless, text-free 256² tile of worn stone / aged metal (fine grain, soft mottling and a few thin
// veins) around mid grey, so it can be laid over any theme colour with `background-blend-mode: overlay` without
// changing its hue. Run: node scripts/build-tool-grain.mjs out.png, then centre it on mid grey and raise the contrast
// (×2.2) while saving as public/assets/ui/match/tool-grain.webp.
const out = process.argv[2];
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
<defs>
 <filter id="mottle" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.018" numOctaves="4" seed="7" stitchTiles="stitch"/>
  <feColorMatrix type="matrix" values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0.7 0 0 0 0"/><feComponentTransfer><feFuncA type="linear" slope="1.4" intercept="-0.3"/></feComponentTransfer></filter>
 <filter id="dark" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="3" seed="21" stitchTiles="stitch"/>
  <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.6 0.95"/></filter>
 <filter id="veins" x="0" y="0" width="100%" height="100%"><feTurbulence type="turbulence" baseFrequency="0.012 0.022" numOctaves="3" seed="3" stitchTiles="stitch"/>
  <feColorMatrix type="matrix" values="0 0 0 0 0.12  0 0 0 0 0.12  0 0 0 0 0.12  -9 0 0 0 1.25"/></filter>
 <filter id="lite" x="0" y="0" width="100%" height="100%"><feTurbulence type="turbulence" baseFrequency="0.02 0.014" numOctaves="2" seed="11" stitchTiles="stitch"/>
  <feColorMatrix type="matrix" values="0 0 0 0 0.9  0 0 0 0 0.9  0 0 0 0 0.9  -11 0 0 0 1.05"/></filter>
 <filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="5" stitchTiles="stitch"/>
  <feColorMatrix type="matrix" values="0.33 0.33 0.33 0 0  0.33 0.33 0.33 0 0  0.33 0.33 0.33 0 0  0 0 0 0 0.35"/></filter>
</defs>
<rect width="256" height="256" fill="#808080"/>
<rect width="256" height="256" filter="url(#mottle)" opacity="0.9"/>
<rect width="256" height="256" filter="url(#dark)" opacity="0.35"/>
<rect width="256" height="256" filter="url(#veins)" opacity="0.55"/>
<rect width="256" height="256" filter="url(#lite)" opacity="0.35"/>
<rect width="256" height="256" filter="url(#grain)"/>
</svg>`;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 256, height: 256 } });
await p.setContent(`<body style="margin:0">${svg}</body>`);
await p.locator('svg').screenshot({ path: out });
await b.close();
