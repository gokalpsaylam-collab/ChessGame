// The sportsmanship rosette before the names of the ten best-rated opponents: gold, silver, bronze.
// Run: node scripts/build-fair-rosette.mjs outdir  -> fair-1.png, fair-2.png, fair-3.png
// (Unity Art/Ui/fair-N.png as they are; the web's public/assets/ui/match/fair-N.webp at 128 px height)

import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] ?? '.';
// hi, light, mid, dark, deep
const T={1:['#fff6c2','#ffd75a','#dfa52c','#9a6a14','#3a240a'],2:['#ffffff','#e6ebf0','#b3bbc6','#747d8a','#23272d'],3:['#ffc9a0','#d57f49','#a3532a','#692f16','#2a1107']};
const P=(r,a)=>(r*Math.cos(a)).toFixed(2)+' '+(r*Math.sin(a)).toFixed(2), TAU=Math.PI*2, U=-Math.PI/2;
function svg(c){
 let o='';
 const n=12; // pleated metal rosette: each pleat a lit and a shaded facet
 for(let i=0;i<n;i++){ const a=U+(i-.5)*TAU/n,m=U+i*TAU/n,b=U+(i+.5)*TAU/n; const lit=(Math.cos(m+Math.PI*.75)+1)/2;
  o+=`<path d="M0 0L${P(86,a)}L${P(97,m)}z" fill="${lit>.5?c[0]:c[1]}"/><path d="M0 0L${P(97,m)}L${P(86,b)}z" fill="${lit>.5?c[2]:c[3]}"/>`; }
 let star=''; for(let i=0;i<5;i++){ const t=U+i*TAU/5,l=t-TAU/10,r=t+TAU/10; star+=`<path d="M0 0L${P(28,l)}L${P(64,t)}z" fill="${i==2?c[1]:c[0]}"/><path d="M0 0L${P(64,t)}L${P(28,r)}z" fill="${i==4||i==0?c[2]:c[3]}"/>`; }
 const outline='M'+[...Array(10)].map((_,i)=>P(i%2?28:64,U+i*TAU/10)).join('L')+'z';
 const rim='M'+[...Array(n*2)].map((_,i)=>P(i%2?86:97,U+i*TAU/n/2)).join('L')+'z';
 const tail=(s)=>`<g transform="scale(${s} 1)"><path d="M-4 40L-58 52L-80 140L-50 124L-30 150L6 60z" fill="url(#rb)" stroke="${c[4]}" stroke-width="7" stroke-linejoin="round"/><path d="M-51 60L-70 127M-2 72L-29 137" stroke="${c[1]}" stroke-width="6" stroke-linecap="round" fill="none"/></g>`;
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256"><defs><linearGradient id="rb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a0c16"/><stop offset=".5" stop-color="#b3222f"/><stop offset="1" stop-color="#6d121c"/></linearGradient><radialGradient id="en" cx=".42" cy=".3" r=".8"><stop offset="0" stop-color="#9c2430"/><stop offset=".6" stop-color="#5a0f18"/><stop offset="1" stop-color="#2c060b"/></radialGradient><linearGradient id="mt" x1=".15" y1="0" x2=".85" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset=".5" stop-color="${c[2]}"/><stop offset="1" stop-color="${c[3]}"/></linearGradient><linearGradient id="mi" x1=".85" y1="1" x2=".15" y2="0"><stop offset="0" stop-color="${c[0]}"/><stop offset=".6" stop-color="${c[2]}"/><stop offset="1" stop-color="${c[3]}"/></linearGradient><filter id="br" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".02 .22" numOctaves="3" seed="4"/><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .9 0 0 0 -.32"/><feComposite in2="SourceGraphic" operator="in"/></filter><filter id="ds" x="-.3" y="-.3" width="1.6" height="1.6"><feDropShadow dx="0" dy="4" stdDeviation="3" flood-color="#120305" flood-opacity=".85"/></filter></defs><g transform="translate(128 104)">${tail(1)}${tail(-1)}<path d="${rim}" fill="${c[4]}" stroke="${c[4]}" stroke-width="9" stroke-linejoin="round"/>${o}<path d="${rim}" filter="url(#br)" fill="#000" opacity=".18"/><circle r="78" fill="url(#mi)" stroke="${c[4]}" stroke-width="2.5"/><circle r="66" fill="${c[4]}"/><circle r="64" fill="url(#en)"/><g filter="url(#ds)"><path d="${outline}" fill="${c[4]}" stroke="${c[4]}" stroke-width="4" stroke-linejoin="round"/>${star}</g></g></svg>`; }
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 256, height: 256 } });
for (const tier of [1, 2, 3]) {
  await page.setContent(`<body style="margin:0;background:transparent">${svg(T[tier])}</body>`);
  await page.screenshot({ path: `${out}/fair-${tier}.png`, omitBackground: true, clip: { x: 26, y: 2, width: 204, height: 254 } });
}
await browser.close();
