// An agent's drawn picture (boards "Apps9 aqeelOS R5 Agent Pictures", 21 Dec 2026): a line icon on a colour, both picked by a
// person, stored on its identity as pic "<icon>:<colour>". It replaces the 3D emoji ("too dead, it doesn't fit the UI").
// The lists match app/v3/pics.js (the icons) and app/v3/cues.js PALETTE (the colours); scripts/v3-r5-cues.test.mjs checks it.
export const PIC_ICONS=['bird','book-open','bot','brain','briefcase','bug','cat','coffee','compass','crown','dog','feather','fish','flask-conical','flower-2','ghost','headset','heart','leaf','megaphone','moon','palette','panda','rabbit','rat','rocket','shield','shopping-bag','snail','sparkles','squirrel','star','sun','turtle','wallet','zap'];
export const PIC_COLORS=['blue','orange','green','violet','pink','teal','gold','slate'];
// "" clears it; anything else must be one listed icon and one listed colour
export const okPic=v=>{const s=String(v??'');if(!s)return true;const [i,c,...x]=s.split(':');return !x.length&&PIC_ICONS.includes(i)&&PIC_COLORS.includes(c)};
