const shapes = {
brand:'<path d="M2 16h8c5.7 0 5.7-9 11-9h8m-4.2-4.2L29 7l-4.2 4.2M10 16c5.7 0 5.7 9 11 9h8m-4.2-4.2L29 25l-4.2 4.2"/>',
flask:'<path d="M8 3h8m-6 0v7l-5.7 9a1.3 1.3 0 0 0 1.1 2h13.2a1.3 1.3 0 0 0 1.1-2L14 10V3M7.5 15h9"/>',
layers:'<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
folder:'<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
graduation:'<path d="m2 9 10-5 10 5-10 5L2 9Zm4 3v5q6 5 12 0v-5m4-3v7"/>',
grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
comment:'<path d="M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5 9.2 9.2 0 0 1-3.7-.8L3 21l1.5-5.2a8.4 8.4 0 1 1 16-4.3Z"/>',
route:'<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="7" r="2.2"/><path d="M6 7.5v9m0-1.5c5 0 10-3 11-6"/>',
clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
history:'<path d="M3 10a9 9 0 1 1 1 8M3 4v6h6m3-3v5l3 2"/>',
play:'<path d="m6 3 14 9-14 9z"/>',
chip:'<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="10" y="10" width="4" height="4" rx=".7"/><path d="M9 3v3m6-3v3M9 18v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3"/>',
sliders:'<path d="M3 7h8m4 0h6M3 17h3m4 0h11"/><circle cx="13" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
chev:'<path d="m8 10 4 4 4-4"/>',
graph:'<path d="M5 19v-4m7 4V9m7 10V4"/>',
coins:'<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v5c0 4 16 4 16 0V6M4 11v5c0 4 16 4 16 0v-5"/>',
info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.1"/>',
check:'<path d="m5 12 4 4L19 6"/>'
};
export function icon(name) {
 return '<svg class="icon" aria-hidden="true" viewBox="0 0 '+(name==='brand'?'32 32':'24 24')+'" fill="none" stroke="currentColor" stroke-width="'+(name==='brand'?'1.9':'1.7')+'" stroke-linecap="round" stroke-linejoin="round">'+(shapes[name]||'')+'</svg>';
}
export function paintIcons(root=document){for(const el of root.querySelectorAll('[data-icon]')) el.innerHTML=icon(el.dataset.icon);}
